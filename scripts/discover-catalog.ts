import { eq, inArray, ne } from "drizzle-orm";
import { closeDbPool, getDb } from "../src/db";
import { entries, entryDetails, metricSnapshots, syncRuns } from "../src/db/schema";
import {
  buildAutoEntryMaterial,
  CATEGORY_QUOTAS,
  generateSafeSlug,
  isOfficialOwner,
  passesAdmissionGate,
  planQuotaReconciliation,
  type DiscoveryCandidate,
  type ExistingCatalogRow,
} from "../src/lib/catalog-rules";
import {
  loadBlocklistConfig,
  loadSeedConfigs,
  loadYamlCatalog,
} from "../src/lib/content-loader";
import {
  computeCategoryPopularityRef,
  normalizeRepoKey,
} from "../src/lib/scoring";
import { fetchSkillsShIndex } from "../src/lib/telemetry";
import type { CurationTier, EntryKind, UpstreamOrigin } from "../src/lib/types";

interface GithubSearchItem {
  full_name?: string;
  name?: string;
  html_url?: string;
  description?: string | null;
  stargazers_count?: number;
  created_at?: string | null;
  pushed_at?: string | null;
  archived?: boolean;
  fork?: boolean;
  topics?: string[];
}

interface McpRegistryRow {
  server?: {
    name?: string;
    title?: string;
    description?: string;
    repository?: { url?: string; source?: string };
    packages?: Array<{
      registryType?: string;
      identifier?: string;
      transport?: { type?: string };
    }>;
    remotes?: Array<{ type?: string; url?: string }>;
  };
  _meta?: {
    "io.modelcontextprotocol.registry/official"?: {
      status?: string;
      isLatest?: boolean;
      updatedAt?: string;
    };
  };
}

export interface DiscoveryRunOptions {
  bootstrap?: boolean;
  bootstrapIfEmpty?: boolean;
  dryRun?: boolean;
  closePoolWhenDone?: boolean;
}

export interface DiscoveryRunSummary {
  status: "success" | "partial" | "failed";
  discoveredRaw: number;
  acceptedCount: number;
  upsertedCount: number;
  archivedCount: number;
  errors: Array<{ target: string; message: string }>;
}

const FETCH_TIMEOUT_MS = 15_000;

async function fetchJson<T>(
  url: string,
  headers: Record<string, string> = {}
): Promise<{ ok: boolean; status: number; data?: T }> {
  const res = await fetch(url, {
    headers: {
      "User-Agent": "specrank-catalog-discover/2.0",
      ...headers,
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    return { ok: false, status: res.status };
  }
  const data = (await res.json()) as T;
  return { ok: true, status: res.status, data };
}

function buildGithubHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "specrank-catalog-discover/2.0",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

/**
 * 清理 GitHub 仓库展示名（将 mcp-server-cloudflare 等转成可读标题）
 */
function formatReadableName(rawName: string): string {
  const trimmed = rawName.trim();
  if (!trimmed) return "Developer Tool";
  if (/[A-Z\s]/.test(trimmed)) return trimmed;
  return trimmed
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => {
      if (part.toLowerCase() === "mcp") return "MCP";
      if (part.toLowerCase() === "ai") return "AI";
      if (part.toLowerCase() === "cli") return "CLI";
      if (part.toLowerCase() === "sql") return "SQL";
      if (part.toLowerCase() === "db") return "DB";
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join(" ");
}

/**
 * 源 1：从官方 MCP Registry (v0.1/servers) 拉取开发类最新 MCP 元数据
 */
async function discoverFromMcpRegistry(
  bootstrap: boolean,
  errors: Array<{ target: string; message: string }>
): Promise<Map<string, Partial<DiscoveryCandidate>>> {
  const map = new Map<string, Partial<DiscoveryCandidate>>();
  const queries = bootstrap
    ? [
        "github",
        "postgres",
        "database",
        "docker",
        "kubernetes",
        "playwright",
        "browser",
        "cloudflare",
        "sentry",
        "aws",
        "redis",
        "mongo",
        "code",
        "git",
        "linear",
        "figma",
        "stripe",
        "terraform",
      ]
    : ["github", "postgres", "docker", "playwright", "code", "database"];

  for (const term of queries) {
    try {
      const url = `https://registry.modelcontextprotocol.io/v0.1/servers?version=latest&limit=60&search=${encodeURIComponent(term)}`;
      const res = await fetchJson<{ servers?: McpRegistryRow[] }>(url);
      if (!res.ok || !res.data?.servers) {
        errors.push({
          target: `mcp_registry:${term}`,
          message: `HTTP ${res.status}`,
        });
        continue;
      }

      for (const item of res.data.servers) {
        const srv = item.server;
        const meta = item._meta?.["io.modelcontextprotocol.registry/official"];
        if (!srv || meta?.status !== "active" || meta?.isLatest === false) {
          continue;
        }
        const repoUrl = srv.repository?.url?.trim();
        if (!repoUrl || !repoUrl.startsWith("https://github.com/")) {
          continue;
        }
        const repoKey = normalizeRepoKey(repoUrl);
        if (!repoKey.includes("/")) continue;

        let installCmd: string | undefined;
        let transport: string | undefined;
        const npmPkg = srv.packages?.find((p) => p.registryType === "npm");
        const pypiPkg = srv.packages?.find((p) => p.registryType === "pypi");
        const ociPkg = srv.packages?.find((p) => p.registryType === "oci");
        if (npmPkg?.identifier) {
          installCmd = `npx -y ${npmPkg.identifier}`;
          transport = npmPkg.transport?.type ?? "stdio";
        } else if (pypiPkg?.identifier) {
          installCmd = `uvx ${pypiPkg.identifier}`;
          transport = pypiPkg.transport?.type ?? "stdio";
        } else if (ociPkg?.identifier) {
          installCmd = `docker run -i --rm ${ociPkg.identifier}`;
          transport = "stdio (Docker)";
        } else if (srv.remotes?.[0]?.url) {
          installCmd = `npx mcp-remote ${srv.remotes[0].url}`;
          transport = srv.remotes[0].type ?? "Streamable HTTP";
        }

        if (!map.has(repoKey)) {
          map.set(repoKey, {
            kind: "mcp",
            name: srv.title?.trim() || formatReadableName(repoKey.split("/")[1] ?? srv.name ?? ""),
            repoKey,
            repoUrl: `https://github.com/${repoKey}`,
            description: srv.description?.trim() ?? "",
            installCmd,
            transport,
            upstreamOrigin: "mcp_registry",
          });
        }
      }
    } catch (err) {
      errors.push({
        target: `mcp_registry:${term}`,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return map;
}

/**
 * 源 2：通过 GitHub Search API 批量拉取高星研发 MCP / Skill / Workflow 仓库
 * 单次请求可返回最多 100 条完整元数据（Stars / pushed_at / topics / description），极省配额
 */
async function discoverFromGithubSearch(
  token: string | undefined,
  registryHints: Map<string, Partial<DiscoveryCandidate>>,
  errors: Array<{ target: string; message: string }>
): Promise<DiscoveryCandidate[]> {
  const headers = buildGithubHeaders(token);
  const queries: Array<{
    kind: EntryKind;
    q: string;
    origin: UpstreamOrigin;
    perPage: number;
  }> = [
    {
      kind: "mcp",
      q: '"mcp server" stars:>=150 archived:false fork:false',
      origin: "github",
      perPage: 100,
    },
    {
      kind: "mcp",
      q: "topic:mcp-server stars:>=150 archived:false fork:false",
      origin: "github",
      perPage: 100,
    },
    {
      kind: "skill",
      q: "topic:agent-skills stars:>=200 archived:false fork:false",
      origin: "skills_sh",
      perPage: 80,
    },
    {
      kind: "skill",
      q: '"claude code" skill OR "SKILL.md" stars:>=200 archived:false fork:false',
      origin: "skills_sh",
      perPage: 80,
    },
    {
      kind: "skill",
      q: "topic:claude-skills OR topic:claude-code-skills stars:>=150 archived:false fork:false",
      origin: "skills_sh",
      perPage: 80,
    },
    {
      kind: "workflow",
      q: "topic:agentic-workflow stars:>=500 archived:false fork:false",
      origin: "github",
      perPage: 40,
    },
    {
      kind: "workflow",
      q: "claude-code workflow stars:>=500 archived:false fork:false",
      origin: "github",
      perPage: 40,
    },
    {
      kind: "workflow",
      q: "spec-driven development stars:>=500 archived:false fork:false",
      origin: "github",
      perPage: 40,
    },
  ];

  const results: DiscoveryCandidate[] = [];

  for (const spec of queries) {
    try {
      const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(spec.q)}&sort=stars&order=desc&per_page=${spec.perPage}`;
      const res = await fetchJson<{ items?: GithubSearchItem[] }>(url, headers);
      if (!res.ok || !res.data?.items) {
        errors.push({
          target: `github_search:${spec.kind}`,
          message: `HTTP ${res.status}`,
        });
        // 若触发匿名速率限制则礼貌停止后续搜索，不覆盖现榜
        if (res.status === 403 || res.status === 429) {
          break;
        }
        continue;
      }

      for (const repo of res.data.items) {
        if (!repo.full_name || !repo.html_url) continue;
        const repoKey = normalizeRepoKey(repo.full_name);
        const registryHint = spec.kind === "mcp" ? registryHints.get(repoKey) : undefined;

        results.push({
          kind: spec.kind,
          name:
            registryHint?.name ||
            formatReadableName(repo.name ?? repoKey.split("/")[1] ?? repoKey),
          repoKey,
          repoUrl: repo.html_url,
          description:
            registryHint?.description ||
            repo.description?.trim() ||
            `${repo.full_name} open-source ${spec.kind} repository.`,
          installCmd: registryHint?.installCmd,
          transport: registryHint?.transport,
          topics: repo.topics ?? [],
          stars: Number(repo.stargazers_count ?? 0),
          commits30d: 12,
          createdAt: repo.created_at ? new Date(repo.created_at) : null,
          pushedAt: repo.pushed_at ? new Date(repo.pushed_at) : null,
          archived: Boolean(repo.archived),
          fork: Boolean(repo.fork),
          upstreamOrigin: registryHint ? "mcp_registry" : spec.origin,
        });
      }
    } catch (err) {
      errors.push({
        target: `github_search:${spec.kind}`,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return results;
}

/**
 * 源 3：加载人工直通种子清单 content/seeds.yaml，并用 GitHub API 补齐实时 Star 与活跃时间
 */
async function discoverFromSeeds(
  token: string | undefined,
  registryHints: Map<string, Partial<DiscoveryCandidate>>,
  existingStarsMap: Map<string, GithubSearchItem>,
  errors: Array<{ target: string; message: string }>
): Promise<DiscoveryCandidate[]> {
  const seeds = loadSeedConfigs();
  const headers = buildGithubHeaders(token);
  const candidates: DiscoveryCandidate[] = [];
  let rateLimited = false;

  for (const seed of seeds) {
    const repoKey = normalizeRepoKey(seed.repoUrl);
    const registryHint = registryHints.get(repoKey);
    let stars = 1200;
    let pushedAt: Date | null = new Date();
    let description = seed.summaryZh ?? registryHint?.description ?? "";
    let topics: string[] = [];
    let archived = false;

    const cachedSearch = existingStarsMap.get(repoKey);
    if (cachedSearch) {
      stars = Number(cachedSearch.stargazers_count ?? stars);
      pushedAt = cachedSearch.pushed_at ? new Date(cachedSearch.pushed_at) : pushedAt;
      description = cachedSearch.description?.trim() || description;
      topics = cachedSearch.topics ?? [];
      archived = Boolean(cachedSearch.archived);
    } else if (
      seed.repoUrl.startsWith("https://github.com/") &&
      repoKey.includes("/") &&
      !rateLimited
    ) {
      try {
        const res = await fetchJson<GithubSearchItem>(
          `https://api.github.com/repos/${repoKey}`,
          headers
        );
        if (res.ok && res.data) {
          stars = Number(res.data.stargazers_count ?? stars);
          pushedAt = res.data.pushed_at ? new Date(res.data.pushed_at) : pushedAt;
          description = res.data.description?.trim() || description;
          topics = res.data.topics ?? [];
          archived = Boolean(res.data.archived);
        } else if (res.status === 403 || res.status === 429) {
          rateLimited = true;
          errors.push({
            target: `seed_gh_ratelimit:${repoKey}`,
            message: `HTTP ${res.status} (using seed defaults)`,
          });
        }
      } catch (err) {
        errors.push({
          target: `seed:${repoKey}`,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }

    candidates.push({
      slug: seed.slug,
      kind: seed.kind,
      name:
        seed.name ??
        registryHint?.name ??
        formatReadableName(repoKey.split("/")[1] ?? repoKey),
      repoKey,
      repoUrl: seed.repoUrl,
      description: description || `${seed.name ?? repoKey} developer ${seed.kind}.`,
      summaryZh: seed.summaryZh,
      scenario: seed.scenario,
      installCmd: seed.installCmd ?? registryHint?.installCmd,
      transport: registryHint?.transport,
      clients: seed.clients,
      topics,
      stars,
      commits30d: 16,
      pushedAt,
      archived,
      fork: false,
      upstreamOrigin: registryHint ? "mcp_registry" : "seed",
      isSeed: true,
    });
  }

  return candidates;
}

/**
 * 源 4：直接从 skills.sh 热门/飙升/总榜拉取真实高安装量开发者 Skill 仓库
 */
async function discoverFromSkillsSh(
  token: string | undefined,
  existingStarsMap: Map<string, GithubSearchItem>,
  errors: Array<{ target: string; message: string }>
): Promise<DiscoveryCandidate[]> {
  const index = await fetchSkillsShIndex({
    allTimePages: 2,
    trendingPages: 2,
    hotPages: 2,
  });
  const headers = buildGithubHeaders(token);
  const candidates: DiscoveryCandidate[] = [];
  let rateLimited = false;
  let ghDetailFetches = 0;

  // 按仓库聚合，每个仓库取安装量最高的代表技能，优先按安装量降序处理前 60 个仓库
  const repoTopList = Array.from(index.bySource.entries())
    .map(([source, items]) => ({ source, top: items[0] }))
    .filter(({ source, top }) => source.includes("/") && top && top.installs >= 1000)
    .sort((a, b) => b.top.installs - a.top.installs)
    .slice(0, 60);

  for (const { source, top } of repoTopList) {
    let stars = 0;
    let createdAt: Date | null = null;
    let pushedAt: Date | null = new Date();
    let description = "";
    let topics: string[] = [];
    let archived = false;

    const cached = existingStarsMap.get(source);
    if (cached) {
      stars = Number(cached.stargazers_count ?? 0);
      createdAt = cached.created_at ? new Date(cached.created_at) : null;
      pushedAt = cached.pushed_at ? new Date(cached.pushed_at) : pushedAt;
      description = cached.description?.trim() || "";
      topics = cached.topics ?? [];
      archived = Boolean(cached.archived);
    } else if (!rateLimited && ghDetailFetches < 35) {
      ghDetailFetches += 1;
      try {
        const res = await fetchJson<GithubSearchItem>(
          `https://api.github.com/repos/${source}`,
          headers
        );
        if (res.ok && res.data) {
          stars = Number(res.data.stargazers_count ?? 0);
          createdAt = res.data.created_at ? new Date(res.data.created_at) : null;
          pushedAt = res.data.pushed_at ? new Date(res.data.pushed_at) : pushedAt;
          description = res.data.description?.trim() || "";
          topics = res.data.topics ?? [];
          archived = Boolean(res.data.archived);
        } else if (res.status === 403 || res.status === 429) {
          rateLimited = true;
        }
      } catch (err) {
        errors.push({
          target: `skills_sh_repo:${source}`,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }

    candidates.push({
      kind: "skill",
      name: formatReadableName(top.name || source.split("/")[1] || source),
      repoKey: source,
      repoUrl: `https://github.com/${source}`,
      description: description || `${top.name} agent skill from ${source}.`,
      installCmd: `npx skills add ${source}`,
      topics,
      stars,
      installsCount: top.installs,
      commits30d: 12,
      createdAt,
      pushedAt,
      archived,
      fork: false,
      upstreamOrigin: "skills_sh",
      isOfficialOverride: Boolean(top.isOfficial) || isOfficialOwner(source),
    });
  }

  return candidates;
}

/**
 * 执行完整多源自动发现、去噪过滤与 230 条配额同步（MCP 100 / Skill 100 / Workflow 30）
 */
export async function runCatalogDiscovery(
  options: DiscoveryRunOptions = {}
): Promise<DiscoveryRunSummary> {
  let bootstrap = Boolean(options.bootstrap);
  const bootstrapIfEmpty = Boolean(options.bootstrapIfEmpty);
  const dryRun = Boolean(options.dryRun);
  const closePoolWhenDone = options.closePoolWhenDone ?? true;
  const startedAt = new Date();
  const errors: Array<{ target: string; message: string }> = [];
  const token = process.env.GITHUB_TOKEN?.trim();
  const blocklist = loadBlocklistConfig();

  // NOTE: --bootstrap-if-empty 用于部署前钩子：仅当生产库尚处冷启动期（有效条目 < 25）时执行一次全量灌库，后续发布直接秒级跳过
  if (bootstrapIfEmpty && !dryRun) {
    const checkDb = getDb();
    if (!checkDb) {
      throw new Error("未配置 DATABASE_URL，无法检查冷启动状态");
    }
    const existingActive = await checkDb
      .select({ id: entries.id })
      .from(entries)
      .where(eq(entries.status, "active"));
    if (existingActive.length >= 25) {
      process.stdout.write(
        `[catalog:discover] 库内已有 ${existingActive.length} 条有效条目，跳过冷启动灌库。\n`
      );
      if (closePoolWhenDone) {
        await closeDbPool();
      }
      return {
        status: "success",
        discoveredRaw: 0,
        acceptedCount: 0,
        upsertedCount: 0,
        archivedCount: 0,
        errors: [],
      };
    }
    bootstrap = true;
  }

  // 1. 拉取官方 MCP Registry 提示 + GitHub 批量检索 + 人工种子清单
  const registryHints = await discoverFromMcpRegistry(bootstrap, errors);
  const searchCandidates = await discoverFromGithubSearch(
    token,
    registryHints,
    errors
  );

  // 复用搜索结果中已经拿到的仓库 Stars，减少种子清单额外请求数
  const searchLookup = new Map<string, GithubSearchItem>();
  for (const c of searchCandidates) {
    searchLookup.set(normalizeRepoKey(c.repoKey), {
      full_name: c.repoKey,
      stargazers_count: c.stars,
      pushed_at: c.pushedAt ? c.pushedAt.toISOString() : null,
      description: c.description,
      topics: c.topics,
      archived: c.archived,
    });
  }

  const seedCandidates = await discoverFromSeeds(
    token,
    registryHints,
    searchLookup,
    errors
  );
  const skillsShCandidates = await discoverFromSkillsSh(
    token,
    searchLookup,
    errors
  );

  // 将 Registry 里发现的官方组织 MCP 也纳入候选（即使未在 GitHub Search 前 100 出现）
  const officialRegistryCandidates: DiscoveryCandidate[] = [];
  for (const [repoKey, hint] of registryHints.entries()) {
    if (!isOfficialOwner(repoKey)) continue;
    if (searchLookup.has(repoKey)) continue;
    officialRegistryCandidates.push({
      kind: "mcp",
      name: hint.name ?? formatReadableName(repoKey.split("/")[1] ?? repoKey),
      repoKey,
      repoUrl: hint.repoUrl ?? `https://github.com/${repoKey}`,
      description: hint.description ?? "",
      installCmd: hint.installCmd,
      transport: hint.transport,
      stars: 600,
      commits30d: 10,
      pushedAt: new Date(),
      archived: false,
      fork: false,
      upstreamOrigin: "mcp_registry",
      isOfficialOverride: true,
    });
  }

  // 合并去重：优先级 seed > skills.sh 真实下载榜 > GitHub Search > officialRegistry
  const mergedMap = new Map<string, DiscoveryCandidate>();
  for (const cand of [
    ...seedCandidates,
    ...skillsShCandidates,
    ...searchCandidates,
    ...officialRegistryCandidates,
  ]) {
    const key = normalizeRepoKey(cand.repoKey);
    if (!mergedMap.has(key)) {
      mergedMap.set(key, { ...cand, repoKey: key });
    }
  }
  const allRaw = Array.from(mergedMap.values());

  // 2. 应用纯规则准入门槛（研发去噪 + 黑名单 + 官方直通 + 社区门槛）
  const accepted: DiscoveryCandidate[] = [];
  for (const cand of allRaw) {
    const verdict = passesAdmissionGate(cand, blocklist);
    if (verdict.accepted) {
      accepted.push(cand);
    }
  }

  // 熔断保护：若非 dry-run 且所有源合计零命中，直接中止绝不修改数据库
  if (accepted.length === 0) {
    return {
      status: "failed",
      discoveredRaw: allRaw.length,
      acceptedCount: 0,
      upsertedCount: 0,
      archivedCount: 0,
      errors: [
        ...errors,
        { target: "circuit_breaker", message: "全部数据源未产出达标候选，触发熔断中止" },
      ],
    };
  }

  // 按分类计算参考热度值用于归一化打分
  const popRefByKind = new Map<EntryKind, number>();
  for (const kind of ["mcp", "skill", "workflow"] as const) {
    const counts = accepted
      .filter((c) => c.kind === kind)
      .map((c) => Math.max(c.stars, c.installsCount ?? 0));
    popRefByKind.set(kind, computeCategoryPopularityRef(counts));
  }

  if (dryRun) {
    const yamlEntries = loadYamlCatalog().entries;
    const mockExisting: ExistingCatalogRow[] = yamlEntries.map((e) => ({
      id: e.id,
      slug: e.slug,
      kind: e.kind,
      repoKey: e.repoKey,
      curationTier: "reviewed",
      status: e.status,
      overallScore: e.overallScore,
    }));
    const usedSlugs = new Set(mockExisting.map((r) => r.slug));
    const prepared = accepted.map((cand) => {
      const slug =
        cand.slug && !usedSlugs.has(cand.slug)
          ? cand.slug
          : generateSafeSlug(cand.name || cand.repoKey, cand.kind, usedSlugs);
      usedSlugs.add(slug);
      return {
        ...buildAutoEntryMaterial(cand, slug, popRefByKind.get(cand.kind)),
        isSeed: cand.isSeed,
      };
    });
    const plan = planQuotaReconciliation(mockExisting, prepared, { bootstrap });
    const mcpCount = plan.toUpsert.filter((i) => i.kind === "mcp").length;
    const skillCount = plan.toUpsert.filter((i) => i.kind === "skill").length;
    const wfCount = plan.toUpsert.filter((i) => i.kind === "workflow").length;
    process.stdout.write(
      `[catalog:discover] dry-run 完成：原始=${allRaw.length}, 达标=${accepted.length}, 计划新增=${plan.toUpsert.length} (MCP=${mcpCount} + 精编7/${CATEGORY_QUOTAS.mcp}, Skill=${skillCount} + 精编5/${CATEGORY_QUOTAS.skill}, Workflow=${wfCount} + 精编4/${CATEGORY_QUOTAS.workflow})\n`
    );
    for (const kind of ["workflow", "mcp", "skill"] as const) {
      const sample = plan.toUpsert
        .filter((i) => i.kind === kind)
        .slice(0, 6)
        .map((i) => `${i.repoKey}(${i.popularityCount})`)
        .join(", ");
      process.stdout.write(`  [${kind} 样例] ${sample}\n`);
    }
    return {
      status: errors.length === 0 ? "success" : "partial",
      discoveredRaw: allRaw.length,
      acceptedCount: accepted.length,
      upsertedCount: plan.toUpsert.length,
      archivedCount: plan.toArchiveIds.length,
      errors,
    };
  }

  const db = getDb();
  if (!db) {
    throw new Error("未配置 DATABASE_URL，无法写入自动发现条目（本地验证请加 --dry-run）");
  }

  try {
    const dbRows = await db
      .select({
        id: entries.id,
        slug: entries.slug,
        kind: entries.kind,
        repoKey: entries.repoKey,
        curationTier: entries.curationTier,
        status: entries.status,
        overallScore: entries.overallScore,
      })
      .from(entries)
      .where(ne(entries.status, "draft"));

    const existingRows: ExistingCatalogRow[] = dbRows.map((r) => ({
      id: r.id,
      slug: r.slug,
      kind: r.kind,
      repoKey: normalizeRepoKey(r.repoKey),
      curationTier: r.curationTier === "auto" ? ("auto" as CurationTier) : "reviewed",
      status: r.status,
      overallScore: Number(r.overallScore),
    }));

    const existingByKey = new Map(existingRows.map((r) => [r.repoKey, r]));
    const usedSlugs = new Set(existingRows.map((r) => r.slug));

    const prepared = accepted.map((cand) => {
      const existing = existingByKey.get(normalizeRepoKey(cand.repoKey));
      const slug =
        existing?.slug ??
        (cand.slug && !usedSlugs.has(cand.slug)
          ? cand.slug
          : generateSafeSlug(cand.name || cand.repoKey, cand.kind, usedSlugs));
      usedSlugs.add(slug);
      return {
        ...buildAutoEntryMaterial(cand, slug, popRefByKind.get(cand.kind)),
        createdAt: cand.createdAt ?? null,
        pushedAt: cand.pushedAt,
        githubStars: cand.stars,
        installsCount: cand.installsCount ?? null,
        commits30d: cand.commits30d,
        isSeed: cand.isSeed,
      };
    });

    const plan = planQuotaReconciliation(existingRows, prepared, { bootstrap });
    const todayUtc = startedAt.toISOString().slice(0, 10);
    let upsertedCount = 0;

    // 写入达标的新增或更新 auto 条目
    for (const item of plan.toUpsert) {
      try {
        const existing = existingByKey.get(item.repoKey);
        if (existing?.curationTier === "reviewed") continue;

        const [saved] = await db
          .insert(entries)
          .values({
            slug: item.slug,
            kind: item.kind,
            name: item.name,
            repoKey: item.repoKey,
            repoUrl: item.repoUrl,
            scenario: item.scenario,
            sourceType: item.sourceType,
            summaryZh: item.summaryZh,
            clients: item.clients,
            commands: item.commands,
            securityNoteZh: item.securityNoteZh,
            overallScore: item.overallScore.toFixed(2),
            reviewScore: null,
            popularityCount: item.popularityCount,
            popularityUnit: item.installsCount ? "installs" : "stars",
            githubStars: item.githubStars > 0 ? item.githubStars : null,
            trend7d: null,
            sparkline7d: [item.popularityCount],
            status: "active",
            curationTier: "auto",
            isOfficial: item.isOfficial,
            upstreamOrigin: item.upstreamOrigin,
            i18n: {
              en: {
                name: item.name,
                summary: item.summaryEn,
                securityNote: item.securityNoteEn,
              },
            },
            repoCreatedAt: item.createdAt,
            repoPushedAt: item.pushedAt,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: entries.repoKey,
            set: {
              // 仅刷新动态客观元数据，避免覆盖已经通过双语提炼写入的摘要/命令及 metrics:sync 写入的下载量口径
              name: item.name,
              repoUrl: item.repoUrl,
              scenario: item.scenario,
              sourceType: item.sourceType,
              status: "active",
              isOfficial: item.isOfficial,
              upstreamOrigin: item.upstreamOrigin,
              ...(item.githubStars > 0 ? { githubStars: item.githubStars } : {}),
              ...(item.createdAt ? { repoCreatedAt: item.createdAt } : {}),
              repoPushedAt: item.pushedAt,
              updatedAt: new Date(),
            },
          })
          .returning({ id: entries.id });

        await db
          .insert(entryDetails)
          .values({
            entryId: saved.id,
            verdictZh: item.verdictZh,
            prosZh: item.prosZh,
            pitfallsZh: item.pitfallsZh,
            specPayloadZh: item.specPayloadZh,
            i18n: {
              en: {
                verdict: item.verdictEn,
              },
            },
            updatedAt: new Date(),
          })
          // 已有详情保留不覆盖，防止冲掉 AI 提炼后的双语结构化详情
          .onConflictDoNothing();

        await db
          .insert(metricSnapshots)
          .values({
            entryId: saved.id,
            snapshotDate: todayUtc,
            githubStars: item.githubStars > 0 ? item.githubStars : null,
            installsCount: item.installsCount,
            commits30d: item.commits30d,
            rawPopularity: item.popularityCount,
          })
          .onConflictDoNothing();

        upsertedCount += 1;
      } catch (err) {
        errors.push({
          target: item.repoKey,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // 被满额末尾替换顶出的 auto 条目软下架为 archived（保留详情页 URL 供 SEO 访问）
    if (plan.toArchiveIds.length > 0) {
      await db
        .update(entries)
        .set({ status: "archived", updatedAt: new Date() })
        .where(inArray(entries.id, plan.toArchiveIds));
    }

    // 同步执行黑名单下架，防止拉黑条目滞留在主榜
    const blockedKeys = blocklist.blockedRepoKeys.map((k) => normalizeRepoKey(k));
    if (blockedKeys.length > 0) {
      await db
        .update(entries)
        .set({ status: "archived", updatedAt: new Date() })
        .where(inArray(entries.repoKey, blockedKeys));
    }

    const status: "success" | "partial" | "failed" =
      errors.length === 0
        ? "success"
        : upsertedCount > 0
          ? "partial"
          : "failed";

    await db.insert(syncRuns).values({
      source: bootstrap ? "catalog_bootstrap" : "catalog_discover",
      status,
      updatedCount: upsertedCount,
      errorSummary: errors,
      startedAt,
      finishedAt: new Date(),
    });

    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
    const secret = process.env.REVALIDATE_SECRET?.trim();
    if (siteUrl && secret && (upsertedCount > 0 || plan.toArchiveIds.length > 0)) {
      await fetch(`${siteUrl.replace(/\/$/, "")}/api/revalidate`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secret}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ tags: ["leaderboard"] }),
      }).catch(() => {});
    }

    process.stdout.write(
      `[catalog:discover] 模式=${bootstrap ? "bootstrap" : "incremental"}, 状态=${status}, 达标=${accepted.length}, 写入=${upsertedCount}, 替换归档=${plan.toArchiveIds.length}, 熔断跳过=${plan.skippedByCap}, 门槛跳过=${plan.skippedByMargin}, 异常=${errors.length}\n`
    );

    return {
      status,
      discoveredRaw: allRaw.length,
      acceptedCount: accepted.length,
      upsertedCount,
      archivedCount: plan.toArchiveIds.length,
      errors,
    };
  } finally {
    if (closePoolWhenDone) {
      await closeDbPool();
    }
  }
}

// 仅当脚本作为 CLI 主入口运行时直接执行，被 sync-metrics.ts 导入时不自动触发
const isDirectEntry =
  typeof process !== "undefined" &&
  process.argv[1]?.endsWith("discover-catalog.ts");

if (isDirectEntry) {
  const bootstrap = process.argv.includes("--bootstrap");
  const bootstrapIfEmpty = process.argv.includes("--bootstrap-if-empty");
  const dryRun = process.argv.includes("--dry-run");
  runCatalogDiscovery({
    bootstrap,
    bootstrapIfEmpty,
    dryRun,
    closePoolWhenDone: true,
  }).catch((error) => {
    process.stderr.write(`[catalog:discover] 异常退出: ${String(error)}\n`);
    process.exit(1);
  });
}

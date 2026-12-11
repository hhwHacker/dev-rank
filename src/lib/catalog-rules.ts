// NOTE: 纯函数规则引擎——负责开发领域去噪、官方组织识别、研发场景自动归类、准入门槛校验与 230 条动态配额替换

import { calculateOverallScore, normalizeRepoKey } from "@/lib/scoring";
import type {
  CurationTier,
  EntryCommands,
  EntryKind,
  EntrySpecPayload,
  EntryStatus,
  UpstreamOrigin,
} from "@/lib/types";
import type { BlocklistConfig } from "@/lib/validators";

export const CATEGORY_QUOTAS: Record<EntryKind, number> = {
  mcp: 100,
  skill: 100,
  workflow: 30,
};

export const ADMISSION_RULES = {
  PER_RUN_NEW_CAP: 15,
  EVICTION_SCORE_MARGIN: 2,
  MCP_MIN_STARS: 150,
  MCP_MIN_NPM_MONTHLY: 2_000,
  MCP_MAX_INACTIVE_DAYS: 180,
  SKILL_MIN_STARS: 200,
  SKILL_MIN_INSTALLS: 500,
  SKILL_MAX_INACTIVE_DAYS: 270,
  WORKFLOW_MIN_STARS: 500,
  WORKFLOW_MAX_INACTIVE_DAYS: 180,
  AUTO_EVICT_INACTIVE_DAYS: 365,
  NEW_LISTING_DAYS: 7,
} as const;

// 知名第一方开发者平台官方 GitHub 组织白名单（小写）
export const OFFICIAL_GITHUB_ORGS: ReadonlySet<string> = new Set([
  "modelcontextprotocol",
  "github",
  "microsoft",
  "anthropics",
  "cursor",
  "vercel",
  "vercel-labs",
  "google",
  "googlechrome",
  "chromedevtools",
  "cloudflare",
  "stripe",
  "getsentry",
  "sentry",
  "supabase",
  "supabase-community",
  "neondatabase-labs",
  "neondatabase",
  "docker",
  "hashicorp",
  "redis",
  "railwayapp",
  "linear",
  "figma",
  "upstash",
  "aws",
  "awslabs",
  "pulumi",
  "prisma",
  "drizzle-team",
  "mongodb-js",
  "mongodb",
  "grafana",
  "datadog",
  "elastic",
  "atlassian",
  "gitlab-org",
  "jetbrains",
  "openai",
  "expo",
  "remotion-dev",
  "planetscale",
  "turso",
  "cockroachdb",
  "dbt-labs",
  "playwright",
  "vitest-dev",
  "nextjs",
  "tailwindlabs",
  "shadcn-ui",
  "langchain-ai",
  "qdrant",
  "weaviate",
  "pinecone-io",
  "clickhouse",
  "duckdb",
  "apache",
  "cncf",
  "kubernetes-sigs",
]);

// 明确的泛办公/娱乐/生活/营销/非单品列表噪声关键词，命中即剔除
const NON_DEV_NOISE_PATTERNS: ReadonlyArray<RegExp> = [
  /\b(weather|forecast|spotify|apple\s*music|playlist|lyrics|recipe|cooking|restaurant|hotel|flight|travel|booking|airbnb|uber)\b/i,
  /\b(horoscope|tarot|astrology|dating|tinder|meme|joke|trivia|minecraft|pokemon|chess|anime|manga|novel)\b/i,
  /\b(crypto\s*trading|forex|binance|coinbase|polymarket|stock\s*pick|portfolio\s*tracker|betting|casino)\b/i,
  /\b(tiktok|instagram|twitter|xiaohongshu|wechat\s*article|copywriting|blog\s*writer|email\s*marketing|cold\s*outreach|resume\s*builder|cv\s*writer)\b/i,
  /\b(job\s*search|job\s*finder|video\s*editor|video[-_\s]*generation|avatar[-_\s]*video|image[-_\s]*generation|speech\s*recognition|public\s*opinion|scan-to-bim|leaked\s*system\s*prompts)\b/i,
  /(小红书|公众号排版|短视频带货|算命|占卜|天气预报|点外卖|股票荐股|炒币|舆情监控)/,
];

// 软件研发强相关信号关键词
const DEV_SIGNAL_PATTERNS: ReadonlyArray<RegExp> = [
  /\b(dev|developer|coding|code|programming|software|engineer|engineering|ide|editor|cli|terminal|shell)\b/i,
  /\b(git|github|gitlab|bitbucket|pr|pull\s*request|issue|linear|jira|commit|diff|review)\b/i,
  /\b(sql|postgres|postgresql|mysql|sqlite|mariadb|redis|mongo|mongodb|prisma|drizzle|supabase|neon|clickhouse|duckdb|database|db|schema|migration)\b/i,
  /\b(test|testing|e2e|playwright|puppeteer|selenium|cypress|vitest|jest|pytest|debug|debugging|devtools|profiler|trace|sentry|grafana|prometheus|log|observability)\b/i,
  /\b(docker|kubernetes|k8s|terraform|helm|aws|gcp|azure|cloudflare|vercel|railway|netlify|ci\/cd|devops|deploy|infra|container)\b/i,
  /\b(react|nextjs|next\.js|vue|nuxt|svelte|angular|tailwind|css|html|web|frontend|backend|fullstack|api|rest|graphql|grpc|sdk|docs|documentation|openapi|swagger)\b/i,
  /\b(typescript|javascript|python|golang|rust|java|kotlin|swift|csharp|cpp|lsp|ast|lint|eslint|biome|refactor|architecture|monorepo|webpack|vite|pnpm|npm|uvx)\b/i,
  /\b(spec|specs|prd|tdd|workflow|agentic|subagent|claude\s*code|cursor|codex|windsurf|skill|skills|mcp|security|audit|vulnerability|semgrep|sast)\b/i,
  /(开发|研发|编程|代码|前端|后端|全栈|数据库|测试|调试|排障|重构|部署|运维|工作流|规范|安全审计|文档)/,
];

export interface DiscoveryCandidate {
  slug?: string;
  kind: EntryKind;
  name: string;
  repoKey: string;
  repoUrl: string;
  description: string;
  summaryZh?: string;
  scenario?: string;
  installCmd?: string;
  transport?: string;
  authType?: string;
  permissionLevel?: string;
  clients?: string[];
  topics?: string[];
  stars: number;
  npmMonthlyDownloads?: number;
  installsCount?: number;
  commits30d: number;
  createdAt?: Date | null;
  pushedAt: Date | null;
  archived: boolean;
  fork?: boolean;
  upstreamOrigin: UpstreamOrigin;
  isSeed?: boolean;
  isOfficialOverride?: boolean;
}

export interface ExistingCatalogRow {
  id: string;
  slug: string;
  kind: EntryKind;
  repoKey: string;
  curationTier: CurationTier;
  status: EntryStatus;
  overallScore: number;
}

export interface QuotaPlanResult<T extends { repoKey: string; kind: EntryKind }> {
  toUpsert: T[];
  toArchiveIds: string[];
  skippedByCap: number;
  skippedByMargin: number;
}

/**
 * 判断仓库是否属于官方开发者组织维护
 */
export function isOfficialOwner(repoKey: string): boolean {
  const clean = normalizeRepoKey(repoKey).split("#")[0];
  const owner = clean.split("/")[0]?.toLowerCase() ?? "";
  return OFFICIAL_GITHUB_ORGS.has(owner);
}

/**
 * 基于纯规则判断候选项目是否属于软件研发相关领域，过滤泛办公/娱乐/营销噪声
 */
export function isDeveloperRelevant(text: string): boolean {
  const sample = text.trim();
  if (!sample) return false;
  if (NON_DEV_NOISE_PATTERNS.some((re) => re.test(sample))) {
    return false;
  }
  return DEV_SIGNAL_PATTERNS.some((re) => re.test(sample));
}

/**
 * 将候选工具自动归入 SpecRank 既有 8 大研发场景之一，保持前端筛选与双语词典完全一致
 */
export function inferScenario(text: string, kind: EntryKind): string {
  const lower = text.toLowerCase();
  if (kind === "workflow") {
    return "全流程研发";
  }
  if (
    /\b(postgres|postgresql|mysql|sqlite|redis|mongo|mongodb|supabase|neon|prisma|drizzle|clickhouse|duckdb|sql|database|schema)\b/.test(
      lower
    )
  ) {
    return "数据库";
  }
  if (
    /\b(playwright|puppeteer|devtools|selenium|cypress|vitest|jest|pytest|sentry|grafana|debug|test|testing|e2e|security|audit|trace|lcp|profiler)\b/.test(
      lower
    )
  ) {
    return "测试与调试";
  }
  if (
    /\b(react|next\.?js|vue|nuxt|svelte|tailwind|css|ui|ux|design|figma|frontend|expo|react\s*native|remotion)\b/.test(
      lower
    )
  ) {
    return "前端工程";
  }
  // 注意：避免匹配泛词 "server"（几乎所有 MCP 简介都含 MCP server），仅匹配明确后端/服务端/API/云基础设施信号
  if (
    /\b(backend|back-end|microservice|microservices|rest\s*api|restful|graphql|grpc|openapi|swagger|webhook|golang|rust|java|spring|spring\s*boot|kotlin|fastapi|django|flask|nestjs|express|hono|elysia|trpc|oauth|jwt|stripe|payment|kafka|rabbitmq|nats|celery|protobuf|serverless|cloudflare|railway|docker|kubernetes|k8s|openshift|helm|terraform|aws|gcp|azure|devops|ci\/cd|nginx|envoy|container|containers|api\s*gateway|mcp\s*gateway)\b/.test(
      lower
    ) ||
    /(后端|服务端|微服务|接口开发|鉴权|支付|消息队列|容器|云服务|边缘部署|基础设施)/.test(
      text
    )
  ) {
    return "后端工程";
  }
  if (
    /\b(docs|documentation|context7|search|crawl|firecrawl|tavily|fetch|registry)\b/.test(
      lower
    )
  ) {
    return "文档查询";
  }
  if (
    /\b(github|gitlab|linear|jira|git|pull\s*request|issue|slack|review)\b/.test(
      lower
    )
  ) {
    return "代码协作";
  }
  if (
    /\b(lsp|ast|refactor|vercel|architecture|monorepo|codebase|static\s*analysis)\b/.test(
      lower
    )
  ) {
    return "架构重构";
  }
  return "代码协作";
}

/**
 * 为自动发现条目生成稳定、合法的 kebab-case slug
 */
export function generateSafeSlug(
  input: string,
  kind: EntryKind,
  usedSlugs: ReadonlySet<string>
): string {
  const base = input
    .toLowerCase()
    .replace(/^https?:\/\/[^/]+\//, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 56);

  const fallback = base || `${kind}-tool`;
  if (!usedSlugs.has(fallback)) {
    return fallback;
  }
  const withKind = fallback.endsWith(`-${kind}`)
    ? fallback
    : `${fallback}-${kind}`;
  if (!usedSlugs.has(withKind)) {
    return withKind;
  }
  let suffix = 2;
  while (usedSlugs.has(`${withKind}-${suffix}`)) {
    suffix += 1;
  }
  return `${withKind}-${suffix}`;
}

/**
 * 校验候选条目是否通过 V2 分级准入门槛（含黑名单、开发相关性、官方直通与社区活跃门槛）
 */
export function passesAdmissionGate(
  candidate: DiscoveryCandidate,
  blocklist: BlocklistConfig,
  now: Date = new Date()
): { accepted: boolean; reason?: string } {
  const normalizedKey = normalizeRepoKey(candidate.repoKey);
  const blockedKeys = new Set(
    blocklist.blockedRepoKeys.map((k) => normalizeRepoKey(k))
  );
  const blockedSlugs = new Set(
    blocklist.blockedSlugs.map((s) => s.trim().toLowerCase())
  );

  if (
    blockedKeys.has(normalizedKey) ||
    (candidate.slug && blockedSlugs.has(candidate.slug.toLowerCase()))
  ) {
    return { accepted: false, reason: "blocklisted" };
  }

  // 人工种子清单 content/seeds.yaml 绕过社区 Star 门槛直通上榜
  if (candidate.isSeed) {
    return { accepted: true };
  }

  if (candidate.archived || candidate.fork) {
    return { accepted: false, reason: "archived_or_fork" };
  }

  // 排除纯导航列表仓（awesome-*）与纯构建 SDK 仓库，避免与可安装单品混淆
  const repoLeaf = normalizedKey.split("/")[1] ?? "";
  if (repoLeaf.startsWith("awesome-")) {
    return { accepted: false, reason: "awesome_list_repo" };
  }

  const combinedText = [
    candidate.name,
    candidate.repoKey,
    candidate.description,
    candidate.summaryZh ?? "",
    ...(candidate.topics ?? []),
  ].join(" ");

  if (!isDeveloperRelevant(combinedText)) {
    return { accepted: false, reason: "not_dev_relevant" };
  }

  const isOfficial =
    candidate.isOfficialOverride ?? isOfficialOwner(normalizedKey);
  const inactiveDays = candidate.pushedAt
    ? Math.floor(
        (now.getTime() - candidate.pushedAt.getTime()) / (1000 * 60 * 60 * 24)
      )
    : 0;

  if (isOfficial) {
    if (candidate.pushedAt && inactiveDays > ADMISSION_RULES.AUTO_EVICT_INACTIVE_DAYS) {
      return { accepted: false, reason: "official_stale" };
    }
    return { accepted: true };
  }

  if (candidate.kind === "mcp") {
    const meetsPop =
      candidate.stars >= ADMISSION_RULES.MCP_MIN_STARS ||
      (candidate.npmMonthlyDownloads ?? 0) >= ADMISSION_RULES.MCP_MIN_NPM_MONTHLY;
    if (!meetsPop) return { accepted: false, reason: "mcp_low_traction" };
    if (
      candidate.pushedAt &&
      inactiveDays > ADMISSION_RULES.MCP_MAX_INACTIVE_DAYS
    ) {
      return { accepted: false, reason: "mcp_inactive" };
    }
    return { accepted: true };
  }

  if (candidate.kind === "skill") {
    const meetsPop =
      (candidate.installsCount ?? 0) >= ADMISSION_RULES.SKILL_MIN_INSTALLS ||
      candidate.stars >= ADMISSION_RULES.SKILL_MIN_STARS;
    if (!meetsPop) return { accepted: false, reason: "skill_low_traction" };
    if (
      candidate.pushedAt &&
      inactiveDays > ADMISSION_RULES.SKILL_MAX_INACTIVE_DAYS
    ) {
      return { accepted: false, reason: "skill_inactive" };
    }
    return { accepted: true };
  }

  // workflow 社区门槛：Star >= 500 且近 180 天活跃
  if (candidate.stars < ADMISSION_RULES.WORKFLOW_MIN_STARS) {
    return { accepted: false, reason: "workflow_low_stars" };
  }
  if (
    candidate.pushedAt &&
    inactiveDays > ADMISSION_RULES.WORKFLOW_MAX_INACTIVE_DAYS
  ) {
    return { accepted: false, reason: "workflow_inactive" };
  }
  return { accepted: true };
}

/**
 * 推导自动收录条目的默认安全提示、安装命令与差异化结构化详情（零 LLM 依赖）
 */
export function buildAutoEntryMaterial(
  candidate: DiscoveryCandidate,
  slug: string,
  popularityReference?: number
): {
  slug: string;
  kind: EntryKind;
  name: string;
  repoKey: string;
  repoUrl: string;
  scenario: string;
  sourceType: string;
  summaryZh: string;
  summaryEn: string;
  clients: string[];
  commands: EntryCommands;
  securityNoteZh: string;
  securityNoteEn: string;
  overallScore: number;
  popularityCount: number;
  isOfficial: boolean;
  upstreamOrigin: UpstreamOrigin;
  verdictZh: string;
  verdictEn: string;
  prosZh: string[];
  pitfallsZh: string[];
  specPayloadZh: EntrySpecPayload;
} {
  const normalizedKey = normalizeRepoKey(candidate.repoKey);
  const isOfficial =
    candidate.isOfficialOverride ?? isOfficialOwner(normalizedKey);
  const combinedText = `${candidate.name} ${candidate.description} ${(candidate.topics ?? []).join(" ")}`;
  const scenario =
    candidate.scenario ?? inferScenario(combinedText, candidate.kind);
  const cleanDesc =
    candidate.description.trim() ||
    `${candidate.name} (${normalizedKey}) developer tool.`;
  const summaryZh = candidate.summaryZh?.trim() || cleanDesc;
  const clients =
    candidate.clients && candidate.clients.length > 0
      ? candidate.clients
      : ["Claude Code", "Cursor", "Codex"];

  const defaultCli =
    candidate.installCmd?.trim() ||
    (candidate.kind === "skill"
      ? `npx skills add ${normalizedKey.split("#")[0]}`
      : candidate.kind === "workflow"
        ? `git clone ${candidate.repoUrl}`
        : `npx -y ${normalizedKey.split("/")[1] ?? slug}`);

  const commands: EntryCommands = {
    cli: defaultCli,
    cursor: defaultCli,
  };

  const popularityCount = Math.max(
    candidate.stars,
    candidate.installsCount ?? 0,
    Math.round((candidate.npmMonthlyDownloads ?? 0) / 10)
  );
  const overallScore = calculateOverallScore({
    reviewScore: null,
    popularityCount,
    popularityReference,
    commits30d: candidate.commits30d,
    trend7d: null,
    archived: candidate.archived,
  });

  const sourceType = isOfficial
    ? "官方维护"
    : candidate.upstreamOrigin === "mcp_registry"
      ? "MCP Registry"
      : candidate.upstreamOrigin === "skills_sh"
        ? "skills.sh"
        : "开源社区";

  const securityNoteZh =
    scenario === "数据库"
      ? "数据库类扩展请务必先绑定只读凭据或在测试库验证，切勿直接暴露生产写权限。"
      : isOfficial
        ? "官方维护仓库，建议通过官方包名安装并按最小权限原则配置环境变量或 Token。"
        : "由规则引擎自动从公开开源生态同步收录，启用前请核对上游仓库代码与权限声明。";

  const securityNoteEn =
    scenario === "数据库"
      ? "Always start with read-only database credentials or a staging branch before enabling write access."
      : isOfficial
        ? "Maintained by an official platform organization. Follow least-privilege scopes for API tokens."
        : "Auto-indexed from public open-source ecosystems. Review upstream repository permissions before running locally.";

  let specPayloadZh: EntrySpecPayload;
  if (candidate.kind === "mcp") {
    specPayloadZh = {
      kind: "mcp",
      transport: candidate.transport ?? "stdio / Remote",
      authType: candidate.authType ?? "详见上游仓库 README",
      permissionLevel:
        candidate.permissionLevel ??
        (scenario === "数据库" ? "建议只读模式" : "按配置凭据作用域控制"),
      capabilities: [
        {
          tool: `${slug} tools`,
          desc: summaryZh,
        },
      ],
      usageExamples: [
        `请使用 ${candidate.name} 检查当前项目的相关上下文并给出可执行建议。`,
      ],
    };
  } else if (candidate.kind === "skill") {
    specPayloadZh = {
      kind: "skill",
      tokenFootprint: "轻量级（按需加载）",
      triggerMode: "按研发场景自动或显式触发",
      rules: [
        `遵循 ${candidate.name} 上游 SKILL.md 中定义的工程规范与检查步骤。`,
      ],
      beforeAfter: {
        before: "依赖模型通用默认习惯，容易忽略特定框架或工程边界约束。",
        after: `启用 ${candidate.name} 后，按仓库沉淀的标准化规范与检查流程执行。`,
      },
    };
  } else {
    specPayloadZh = {
      kind: "workflow",
      includedCount: "开源工作流框架",
      audience: "使用 AI 编码代理的中大型研发任务开发者",
      adoptionCost: "中（参考仓库 README 初始化）",
      stepChain: ["Plan / Spec", "Implement", "Verify & Review"],
      philosophy: summaryZh,
      whenToUse: ["需要结构化拆分任务、避免长会话上下文跑偏的研发特性"],
      whenNotToUse: ["几行代码的简单文案或样式微调"],
      phases: [
        {
          step: "01",
          name: "初始化与规划",
          trigger: "新需求或复杂重构启动前",
          goal: "安装工作流框架并在仓库内生成规格或任务清单。",
          promptExample: `按照 ${candidate.name} 的标准工作流拆分当前需求并输出计划。`,
          branchNote: "确认规格边界后再进入编码实现阶段。",
          installCmd: defaultCli,
          linkedSlugs: [],
          pitfall: "首次使用建议先在一个独立特性分支试跑整套流程。",
        },
        {
          step: "02",
          name: "分步实现与校验",
          trigger: "计划确认后逐项执行",
          goal: "按框架约束逐个完成实现、测试验证与代码评审。",
          promptExample: "按任务清单逐步实现并运行测试，附真实命令输出后汇总结果。",
          branchNote: "测试不通过则停留在当前步骤排查根因。",
          installCmd: defaultCli,
          linkedSlugs: [],
          pitfall: "避免同时叠加多套互相冲突的全局工作流框架。",
        },
      ],
      glossary: [
        {
          term: candidate.name,
          desc: summaryZh,
        },
      ],
    };
  }

  return {
    slug,
    kind: candidate.kind,
    name: candidate.name,
    repoKey: normalizedKey,
    repoUrl: candidate.repoUrl,
    scenario,
    sourceType,
    summaryZh,
    summaryEn: cleanDesc,
    clients,
    commands,
    securityNoteZh,
    securityNoteEn,
    overallScore,
    popularityCount,
    isOfficial,
    upstreamOrigin: candidate.upstreamOrigin,
    verdictZh: summaryZh,
    verdictEn: cleanDesc,
    prosZh: [
      isOfficial
        ? "由官方平台团队维护，版本迭代与兼容性更有保障"
        : "开源社区活跃度高，符合软件研发高频使用场景",
    ],
    pitfallsZh: [
      "当前为自动同步收录条目（待人工深度实测），欢迎通过右上角「推荐收录」补充你的真实使用体验与避坑点",
    ],
    specPayloadZh,
  };
}

/**
 * 纯函数配额与末尾替换规划器：
 * - 人工精编条目（reviewed）永不被自动条目覆盖或淘汰
 * - 已存在的 auto 条目直接更新指标，不计入单次新增限额
 * - 新 auto 条目受单次最多 15 条熔断保护（bootstrap 模式不限）
 * - 当分类 active 数量达到配额上限（MCP 100 / Skill 100 / Workflow 30）时，
 *   新条目综合分须超过当前自动层榜尾 >= 2 分才顶替，被顶出条目转 archived
 */
export function planQuotaReconciliation<
  T extends { repoKey: string; kind: EntryKind; overallScore: number; isSeed?: boolean },
>(
  existingRows: ExistingCatalogRow[],
  incomingCandidates: T[],
  options: { bootstrap?: boolean } = {}
): QuotaPlanResult<T> {
  const existingByRepoKey = new Map<string, ExistingCatalogRow>();
  for (const row of existingRows) {
    existingByRepoKey.set(normalizeRepoKey(row.repoKey), row);
  }

  // 按分类拆分：待更新已有 auto 条目 vs 全新待准入候选
  const toUpsert: T[] = [];
  const toArchiveIds: string[] = [];
  let skippedByCap = 0;
  let skippedByMargin = 0;

  const newByKind: Record<EntryKind, T[]> = {
    mcp: [],
    skill: [],
    workflow: [],
  };
  const seenIncoming = new Set<string>();

  for (const cand of incomingCandidates) {
    const key = normalizeRepoKey(cand.repoKey);
    if (seenIncoming.has(key)) continue;
    seenIncoming.add(key);

    const existing = existingByRepoKey.get(key);
    if (existing) {
      // 精编条目受严格保护，自动发现绝不覆盖
      if (existing.curationTier === "reviewed") {
        continue;
      }
      // 已在库中的 auto 条目直接刷新元数据（若曾被 archived 且再次达标，则按新候选走配额评审）
      if (existing.status === "active") {
        toUpsert.push(cand);
        continue;
      }
    }

    newByKind[cand.kind].push(cand);
  }

  for (const kind of ["mcp", "skill", "workflow"] as const) {
    const quota = CATEGORY_QUOTAS[kind];
    const activeInKind = existingRows.filter(
      (r) => r.kind === kind && r.status === "active"
    );
    const activeAutoPool = activeInKind
      .filter((r) => r.curationTier === "auto")
      .map((r) => ({
        id: r.id,
        repoKey: normalizeRepoKey(r.repoKey),
        score: r.overallScore,
        isNew: false,
        protectedSeed: false,
      }))
      .sort((a, b) => a.score - b.score);

    let currentActiveCount = activeInKind.length;
    let addedThisRun = 0;

    // 种子直通条目优先保底，其余按综合分降序竞争配额
    const rankedNew = [...newByKind[kind]].sort((a, b) => {
      if (Boolean(a.isSeed) !== Boolean(b.isSeed)) {
        return a.isSeed ? -1 : 1;
      }
      return b.overallScore - a.overallScore;
    });

    for (const cand of rankedNew) {
      if (
        !options.bootstrap &&
        !cand.isSeed &&
        addedThisRun >= ADMISSION_RULES.PER_RUN_NEW_CAP
      ) {
        skippedByCap += 1;
        continue;
      }

      if (currentActiveCount < quota) {
        toUpsert.push(cand);
        activeAutoPool.push({
          id: `new:${cand.repoKey}`,
          repoKey: normalizeRepoKey(cand.repoKey),
          score: cand.overallScore,
          isNew: true,
          protectedSeed: Boolean(cand.isSeed),
        });
        activeAutoPool.sort((a, b) => a.score - b.score);
        currentActiveCount += 1;
        addedThisRun += 1;
        continue;
      }

      // 分类已满：仅从非种子保护的 auto 榜尾中寻找可替换条目，且须高出 >= 2 分
      const evictIdx = activeAutoPool.findIndex((item) => !item.protectedSeed);
      if (evictIdx === -1) {
        skippedByMargin += 1;
        continue;
      }
      const lowestAuto = activeAutoPool[evictIdx];

      const beatsMargin =
        cand.isSeed ||
        cand.overallScore >= lowestAuto.score + ADMISSION_RULES.EVICTION_SCORE_MARGIN;
      if (!beatsMargin) {
        skippedByMargin += 1;
        continue;
      }

      activeAutoPool.splice(evictIdx, 1);
      if (lowestAuto.isNew) {
        // 若被顶替的是本轮刚入选的候选，从 toUpsert 同步移除，确保最终总数严格不超过配额
        const removeIdx = toUpsert.findIndex(
          (item) => normalizeRepoKey(item.repoKey) === lowestAuto.repoKey
        );
        if (removeIdx !== -1) {
          toUpsert.splice(removeIdx, 1);
        }
      } else {
        toArchiveIds.push(lowestAuto.id);
      }

      toUpsert.push(cand);
      activeAutoPool.push({
        id: `new:${cand.repoKey}`,
        repoKey: normalizeRepoKey(cand.repoKey),
        score: cand.overallScore,
        isNew: true,
        protectedSeed: Boolean(cand.isSeed),
      });
      activeAutoPool.sort((a, b) => a.score - b.score);
      addedThisRun += 1;
    }
  }

  return {
    toUpsert,
    toArchiveIds,
    skippedByCap,
    skippedByMargin,
  };
}

/**
 * 判断条目是否处于最近 7 天「新收录」窗口
 */
export function isWithinNewListingWindow(
  createdAt: Date | null,
  now: Date = new Date()
): boolean {
  if (!createdAt) return false;
  const diffMs = now.getTime() - createdAt.getTime();
  return diffMs >= 0 && diffMs <= ADMISSION_RULES.NEW_LISTING_DAYS * 24 * 60 * 60 * 1000;
}

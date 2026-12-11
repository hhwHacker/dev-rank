import { normalizeRepoKey } from "@/lib/scoring";
import type { EntryCommands, EntryKind, RepoSkillItem } from "@/lib/types";

export interface SkillsShItem {
  source: string;
  skillId: string;
  name: string;
  installs: number;
  weeklyInstalls?: number[];
  isOfficial?: boolean;
}

export interface SkillsShHotItem {
  source: string;
  skillId: string;
  name: string;
  installs: number;
  installsYesterday: number;
  change: number;
  isOfficial?: boolean;
}

export interface SkillsShIndex {
  byExactKey: Map<string, SkillsShItem>;
  bySource: Map<string, SkillsShItem[]>;
  hotByExactKey: Map<string, SkillsShHotItem>;
  hotBySource: Map<string, SkillsShHotItem[]>;
  trendingItems: SkillsShItem[];
  allTimeItems: SkillsShItem[];
  hotItems: SkillsShHotItem[];
}

export interface SkillsShResolvedMetric {
  skillId: string;
  installsCount: number;
  delta7d: number | null;
  trend7d: number | null;
  sparkline7d: number[];
  isOfficial: boolean;
  isHotToday: boolean;
}

export interface NpmDownloadMetrics {
  packageName: string;
  weeklyDownloads: number;
  prevWeeklyDownloads: number | null;
  delta7d: number | null;
  trend7d: number | null;
  sparkline7d: number[];
}

const IGNORED_NPX_EXECUTABLES = new Set([
  "skills",
  "tsx",
  "tsc",
  "ts-node",
  "next",
  "vite",
  "vitest",
  "eslint",
  "prettier",
  "drizzle-kit",
  "create-next-app",
  "degit",
  "tiged",
  "git",
  "node",
  "npm",
  "pnpm",
  "yarn",
  "bunx",
  "uvx",
  "pipx",
  "docker",
  "claude",
]);

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * 清理 npm 包名末尾版本号（保留 @scope/pkg 的前缀 @，仅去掉 @latest / @1.2.3）
 */
function stripNpmTag(rawToken: string): string {
  const cleaned = rawToken.replace(/^['"`]+|['"`,;]+$/g, "").trim();
  if (!cleaned) return "";
  if (cleaned.startsWith("@")) {
    const slashIdx = cleaned.indexOf("/");
    if (slashIdx === -1) return "";
    const afterSlash = cleaned.slice(slashIdx + 1);
    const tagIdx = afterSlash.indexOf("@");
    const pkgLeaf = tagIdx === -1 ? afterSlash : afterSlash.slice(0, tagIdx);
    return `${cleaned.slice(0, slashIdx)}/${pkgLeaf}`;
  }
  const tagIdx = cleaned.indexOf("@");
  return tagIdx === -1 ? cleaned : cleaned.slice(0, tagIdx);
}

function isValidNpmPackageName(pkg: string): boolean {
  if (!pkg || pkg.length < 2 || pkg.length > 120) return false;
  if (pkg.startsWith("-") || pkg.includes("://") || pkg.includes("\\")) {
    return false;
  }
  if (IGNORED_NPX_EXECUTABLES.has(pkg.toLowerCase())) return false;
  // 合法 npm 包名：普通包或 @scope/name
  return /^(?:@[a-z0-9._-]+\/)?[a-z0-9][a-z0-9._-]*$/i.test(pkg);
}

function extractNpmFromText(text: string): string | null {
  if (!text) return null;

  // 1. 匹配 npx [-y|--yes|-p|--package] <pkg>
  const npxMatches = text.matchAll(
    /\b(?:npx|pnpx|bunx)\s+(?:(?:-y|--yes|--quiet|-q)\s+)*(?:(?:-p|--package)\s+)?([^\s"'`\\]+)/gi
  );
  for (const m of npxMatches) {
    const candidate = stripNpmTag(m[1] ?? "");
    if (isValidNpmPackageName(candidate)) return candidate;
  }

  // 2. 匹配 npm install / i [-g] <pkg>
  const npmMatches = text.matchAll(
    /\bnpm\s+(?:i|install)\s+(?:(?:-g|--global|-D|--save-dev)\s+)*([^\s"'`\\]+)/gi
  );
  for (const m of npmMatches) {
    const candidate = stripNpmTag(m[1] ?? "");
    if (isValidNpmPackageName(candidate)) return candidate;
  }

  // 3. 匹配 MCP JSON 配置中 "args": ["-y", "@scope/pkg"]
  const jsonArgsMatch = text.match(/"args"\s*:\s*\[([^\]]+)\]/);
  if (jsonArgsMatch) {
    const tokens = Array.from(jsonArgsMatch[1].matchAll(/"([^"]+)"/g)).map(
      (m) => m[1]
    );
    for (const token of tokens) {
      if (token.startsWith("-") || token === "add") continue;
      const candidate = stripNpmTag(token);
      if (isValidNpmPackageName(candidate)) return candidate;
    }
  }

  return null;
}

/**
 * 从 MCP 条目的多端安装命令中提取真实的 npm 包名（自动排除 npx skills add）
 */
export function extractNpmPackageName(commands: EntryCommands): string | null {
  const sources = [commands.cli, commands.json, commands.cursor, commands.claude];
  for (const src of sources) {
    if (!src) continue;
    const found = extractNpmFromText(src);
    if (found) return found;
  }
  return null;
}

/**
 * 从 Skill 命令或 slug 中提取具体的 --skill 标识，用于精准匹配多技能仓库
 */
export function extractRequestedSkillId(
  commands: EntryCommands,
  slug: string
): string {
  const combined = [commands.cli, commands.cursor, commands.claude]
    .filter(Boolean)
    .join(" ");
  const flagMatch = combined.match(/--skill(?:=|\s+)([a-z0-9._-]+)/i);
  if (flagMatch?.[1]) {
    return flagMatch[1].toLowerCase();
  }
  return slug.toLowerCase();
}

/**
 * 基于 npm downloads/range/last-month 日序列计算近 7 天真实下载量、周环比增速与 7 日折线
 */
export function computeNpmWeeklyMetrics(
  packageName: string,
  dailyRows: Array<{ day: string; downloads: number }>
): NpmDownloadMetrics | null {
  if (!Array.isArray(dailyRows) || dailyRows.length < 7) return null;

  const sorted = [...dailyRows].sort((a, b) => a.day.localeCompare(b.day));
  const last7 = sorted.slice(-7);
  const weeklyDownloads = last7.reduce(
    (sum, item) => sum + Math.max(0, Math.round(item.downloads || 0)),
    0
  );

  // 忽略几乎无人下载的占位/冷门同名包，避免盖掉高星 GitHub 仓库热度
  if (weeklyDownloads < 50) return null;

  const sparkline7d = last7.map((item) =>
    Math.max(0, Math.round(item.downloads || 0))
  );

  const prev7 = sorted.length >= 14 ? sorted.slice(-14, -7) : [];
  if (prev7.length < 7) {
    return {
      packageName,
      weeklyDownloads,
      prevWeeklyDownloads: null,
      delta7d: null,
      trend7d: null,
      sparkline7d,
    };
  }

  const prevWeeklyDownloads = prev7.reduce(
    (sum, item) => sum + Math.max(0, Math.round(item.downloads || 0)),
    0
  );
  if (prevWeeklyDownloads <= 0) {
    return {
      packageName,
      weeklyDownloads,
      prevWeeklyDownloads,
      delta7d: weeklyDownloads,
      trend7d: null,
      sparkline7d,
    };
  }

  const delta7d = weeklyDownloads - prevWeeklyDownloads;
  const trend7d = clamp(
    round1((delta7d / prevWeeklyDownloads) * 100),
    -99,
    999
  );

  return {
    packageName,
    weeklyDownloads,
    prevWeeklyDownloads,
    delta7d,
    trend7d,
    sparkline7d,
  };
}

/**
 * 请求 npm 官方公开下载统计接口（免鉴权）
 */
export async function fetchNpmDownloadStats(
  packageName: string
): Promise<NpmDownloadMetrics | null> {
  try {
    const encoded = encodeURIComponent(packageName);
    const res = await fetch(
      `https://api.npmjs.org/downloads/range/last-month/${encoded}`,
      {
        headers: {
          Accept: "application/json",
          "User-Agent": "SpecRank-Telemetry/2.0",
        },
        signal: AbortSignal.timeout(10_000),
      }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      downloads?: Array<{ day: string; downloads: number }>;
    };
    return computeNpmWeeklyMetrics(packageName, json.downloads ?? []);
  } catch {
    return null;
  }
}

/**
 * 基于单条 skills.sh 记录计算累计安装量、近 7 日新增安装量与增速百分比
 */
export function computeSkillsShMetrics(
  item: SkillsShItem,
  hotMatch?: SkillsShHotItem
): SkillsShResolvedMetric {
  const installsCount = Math.max(0, Math.round(item.installs || 0));
  const weekly = Array.isArray(item.weeklyInstalls)
    ? item.weeklyInstalls.map((n) => Math.max(0, Math.round(Number(n) || 0)))
    : [];

  let delta7d: number | null = null;
  let trend7d: number | null = null;
  let sparkline7d: number[] = [];

  if (weekly.length >= 2) {
    const latestWeek = weekly[weekly.length - 1];
    delta7d = latestWeek;
    const priorCumulative = Math.max(0, installsCount - latestWeek);
    if (priorCumulative >= 50) {
      trend7d = clamp(round1((latestWeek / priorCumulative) * 100), -99, 999);
    } else if (weekly[weekly.length - 2] > 0) {
      const prevWeek = weekly[weekly.length - 2];
      trend7d = clamp(
        round1(((latestWeek - prevWeek) / prevWeek) * 100),
        -99,
        999
      );
    }
    sparkline7d = weekly.slice(-7);
  } else if (hotMatch && hotMatch.change > 0 && hotMatch.installsYesterday >= 10) {
    // 若未进入 all-time 前 600 但进入今日 Hot 飙升榜，用今日相对昨日真实增幅提供实时爆发信号
    trend7d = clamp(
      round1((hotMatch.change / hotMatch.installsYesterday) * 100),
      0,
      999
    );
    delta7d = hotMatch.change;
  }

  return {
    skillId: item.skillId,
    installsCount,
    delta7d,
    trend7d,
    sparkline7d,
    isOfficial: Boolean(item.isOfficial || hotMatch?.isOfficial),
    isHotToday: Boolean(hotMatch && hotMatch.change > 0),
  };
}

/**
 * 拉取 skills.sh 公开排行榜接口（all-time + trending + hot），构建本地内存索引
 */
export async function fetchSkillsShIndex(
  options: { allTimePages?: number; trendingPages?: number; hotPages?: number } = {}
): Promise<SkillsShIndex> {
  const allTimePages = options.allTimePages ?? 3;
  const trendingPages = options.trendingPages ?? 2;
  const hotPages = options.hotPages ?? 2;

  const byExactKey = new Map<string, SkillsShItem>();
  const bySource = new Map<string, SkillsShItem[]>();
  const hotByExactKey = new Map<string, SkillsShHotItem>();
  const hotBySource = new Map<string, SkillsShHotItem[]>();
  const allTimeItems: SkillsShItem[] = [];
  const trendingItems: SkillsShItem[] = [];
  const hotItems: SkillsShHotItem[] = [];

  const registerItem = (item: SkillsShItem, targetList: SkillsShItem[]) => {
    const source = normalizeRepoKey(item.source);
    const skillId = (item.skillId || item.name || "").trim().toLowerCase();
    if (!source || !skillId) return;

    const normalized: SkillsShItem = {
      ...item,
      source,
      skillId,
      installs: Math.max(0, Math.round(Number(item.installs) || 0)),
    };
    targetList.push(normalized);

    const exactKey = `${source}/${skillId}`;
    const prev = byExactKey.get(exactKey);
    // 优先保留带 weeklyInstalls 历史曲线的 all-time 记录
    if (
      !prev ||
      (!prev.weeklyInstalls?.length && normalized.weeklyInstalls?.length) ||
      (prev.weeklyInstalls?.length === normalized.weeklyInstalls?.length &&
        normalized.installs > prev.installs)
    ) {
      byExactKey.set(exactKey, normalized);
    }
  };

  for (let page = 0; page < allTimePages; page += 1) {
    try {
      const res = await fetch(`https://skills.sh/api/skills/all-time/${page}`, {
        headers: {
          Accept: "application/json",
          "User-Agent": "SpecRank-Telemetry/2.0",
        },
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) break;
      const json = (await res.json()) as {
        skills?: SkillsShItem[];
        hasMore?: boolean;
      };
      for (const s of json.skills ?? []) {
        registerItem(s, allTimeItems);
      }
      if (!json.hasMore) break;
    } catch {
      break;
    }
  }

  for (let page = 0; page < trendingPages; page += 1) {
    try {
      const res = await fetch(`https://skills.sh/api/skills/trending/${page}`, {
        headers: {
          Accept: "application/json",
          "User-Agent": "SpecRank-Telemetry/2.0",
        },
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) break;
      const json = (await res.json()) as {
        skills?: SkillsShItem[];
        hasMore?: boolean;
      };
      for (const s of json.skills ?? []) {
        registerItem(s, trendingItems);
      }
      if (!json.hasMore) break;
    } catch {
      break;
    }
  }

  for (let page = 0; page < hotPages; page += 1) {
    try {
      const res = await fetch(`https://skills.sh/api/skills/hot/${page}`, {
        headers: {
          Accept: "application/json",
          "User-Agent": "SpecRank-Telemetry/2.0",
        },
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) break;
      const json = (await res.json()) as {
        skills?: SkillsShHotItem[];
        hasMore?: boolean;
      };
      for (const s of json.skills ?? []) {
        const source = normalizeRepoKey(s.source);
        const skillId = (s.skillId || s.name || "").trim().toLowerCase();
        if (!source || !skillId) continue;
        const normalized: SkillsShHotItem = { ...s, source, skillId };
        hotItems.push(normalized);
        hotByExactKey.set(`${source}/${skillId}`, normalized);
        const list = hotBySource.get(source) ?? [];
        list.push(normalized);
        hotBySource.set(source, list);
      }
      if (!json.hasMore) break;
    } catch {
      break;
    }
  }

  for (const item of byExactKey.values()) {
    const list = bySource.get(item.source) ?? [];
    list.push(item);
    bySource.set(item.source, list);
  }
  for (const list of bySource.values()) {
    list.sort((a, b) => b.installs - a.installs);
  }
  for (const list of hotBySource.values()) {
    list.sort((a, b) => b.change - a.change);
  }

  return {
    byExactKey,
    bySource,
    hotByExactKey,
    hotBySource,
    trendingItems,
    allTimeItems,
    hotItems,
  };
}

/**
 * 当某 Skill 仓库未进入 skills.sh 前 600 榜单时，通过官方搜索接口精准补查当前安装量
 */
async function searchSkillsShBySource(
  source: string,
  searchCache: Map<string, SkillsShItem[]>
): Promise<SkillsShItem[]> {
  if (searchCache.has(source)) {
    return searchCache.get(source) ?? [];
  }
  try {
    const res = await fetch(
      `https://skills.sh/api/search?q=${encodeURIComponent(source)}`,
      {
        headers: {
          Accept: "application/json",
          "User-Agent": "SpecRank-Telemetry/2.0",
        },
        signal: AbortSignal.timeout(10_000),
      }
    );
    if (!res.ok) {
      searchCache.set(source, []);
      return [];
    }
    const json = (await res.json()) as { skills?: SkillsShItem[] };
    const matched = (json.skills ?? [])
      .map((s) => ({
        ...s,
        source: normalizeRepoKey(s.source),
        skillId: (s.skillId || s.name || "").trim().toLowerCase(),
        installs: Math.max(0, Math.round(Number(s.installs) || 0)),
      }))
      .filter((s) => s.source === source)
      .sort((a, b) => b.installs - a.installs);
    searchCache.set(source, matched);
    return matched;
  } catch {
    searchCache.set(source, []);
    return [];
  }
}

function pickBestSkillMatch(
  candidates: SkillsShItem[],
  requestedSkillId: string,
  kind: EntryKind
): SkillsShItem | null {
  if (candidates.length === 0) return null;
  if (kind === "workflow") {
    // 整套工作流仓库取最高安装量核心技能作为代表热度
    return candidates[0];
  }

  const exact = candidates.find((c) => c.skillId === requestedSkillId);
  if (exact) return exact;

  // 支持前缀/后缀对齐，例如 react-best-practices 匹配 vercel-react-best-practices
  const suffix = candidates.find(
    (c) =>
      c.skillId.endsWith(`-${requestedSkillId}`) ||
      requestedSkillId.endsWith(`-${c.skillId}`) ||
      c.name.toLowerCase() === requestedSkillId
  );
  if (suffix) return suffix;

  // 若整个仓库仅主打单一核心技能（按最高安装项兜底）
  return candidates[0];
}

/**
 * 为数据库中的 Skill 或技能型 Workflow 匹配真实的 skills.sh 安装量与周增速
 */
export async function lookupSkillsShMetric(
  entry: {
    kind: EntryKind;
    slug: string;
    repoUrl: string;
    repoKey: string;
    commands: EntryCommands;
  },
  index: SkillsShIndex,
  searchCache: Map<string, SkillsShItem[]>
): Promise<SkillsShResolvedMetric | null> {
  if (entry.kind === "mcp") return null;

  const baseRepo = normalizeRepoKey(
    entry.repoUrl.startsWith("https://github.com/")
      ? entry.repoUrl
      : entry.repoKey.split("#")[0]
  );
  if (!baseRepo.includes("/")) return null;

  const requestedSkillId = extractRequestedSkillId(entry.commands, entry.slug);
  let candidates = index.bySource.get(baseRepo) ?? [];

  // 先尝试内存索引精准匹配；若未命中且为 skill（或已知技能包工作流）则回退实时搜索
  let matched = pickBestSkillMatch(candidates, requestedSkillId, entry.kind);
  const needsSearchFallback =
    entry.kind === "skill" &&
    (!matched ||
      (matched.skillId !== requestedSkillId &&
        !matched.skillId.endsWith(`-${requestedSkillId}`)));

  if (needsSearchFallback) {
    const searched = await searchSkillsShBySource(baseRepo, searchCache);
    if (searched.length > 0) {
      candidates = searched;
      matched = pickBestSkillMatch(candidates, requestedSkillId, entry.kind);
    }
  }

  if (!matched || matched.installs <= 0) return null;

  // 如果搜索结果命中了某个 skillId，看看 all-time 索引里是否刚好有其 weeklyInstalls
  const exactInIndex = index.byExactKey.get(`${matched.source}/${matched.skillId}`);
  const enrichedItem = exactInIndex?.weeklyInstalls?.length
    ? { ...matched, weeklyInstalls: exactInIndex.weeklyInstalls }
    : matched;
  const hotMatch =
    index.hotByExactKey.get(`${matched.source}/${matched.skillId}`) ??
    index.hotBySource.get(baseRepo)?.[0];

  return computeSkillsShMetrics(enrichedItem, hotMatch);
}

export interface RepoSkillSourceMeta {
  sourceUrl: string;
  descriptionEn?: string;
}

/**
 * 清理上游 SKILL.md 或 skills.sh 抽取到的英文描述，压缩换行并去除尾部仓库后缀噪声
 */
function cleanSkillDescription(raw: string): string | undefined {
  const collapsed = raw
    .replace(/\r\n/g, "\n")
    .replace(/\s+/g, " ")
    .replace(/\s*\([a-z0-9_-]{2,24}\)\s*$/i, "")
    .trim();
  if (collapsed.length < 8) return undefined;
  return collapsed.length > 260 ? `${collapsed.slice(0, 257).trim()}...` : collapsed;
}

/**
 * 解析 SKILL.md 顶部 YAML Frontmatter 中的 name 与 description（兼容单行引号、多行块标量 |/> 与正文首段兜底）
 */
export function parseSkillFrontmatter(markdown: string): {
  name?: string;
  description?: string;
} {
  if (!markdown) return {};
  const normalized = markdown.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  let name: string | undefined;
  let description: string | undefined;
  let body = normalized;

  const fmMatch = normalized.match(/^---\s*\n([\s\S]*?)\n---(?:\s*\n|$)/);
  if (fmMatch) {
    const fmLines = fmMatch[1].split("\n");
    body = normalized.slice(fmMatch[0].length);

    for (let i = 0; i < fmLines.length; i += 1) {
      const line = fmLines[i];
      const kv = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
      if (!kv) continue;
      const key = kv[1].toLowerCase();
      let value = kv[2].trim();

      // 处理 YAML 多行块标量（|、|-、>、>-）
      if (/^[|>][-+]?$/.test(value)) {
        const blockLines: string[] = [];
        for (let j = i + 1; j < fmLines.length; j += 1) {
          const nextLine = fmLines[j];
          if (/^\s+/.test(nextLine) || nextLine.trim() === "") {
            blockLines.push(nextLine.trim());
            i = j;
          } else {
            break;
          }
        }
        value = blockLines.filter(Boolean).join(" ");
      } else if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1).replace(/\\"/g, '"').replace(/\\n/g, " ");
      } else if (value === "") {
        // 兼容无块符号但下一行缩进续写的情况
        const indented: string[] = [];
        for (let j = i + 1; j < fmLines.length; j += 1) {
          const nextLine = fmLines[j];
          if (/^\s+[^\s-]/.test(nextLine)) {
            indented.push(nextLine.trim());
            i = j;
          } else {
            break;
          }
        }
        value = indented.join(" ");
      }

      if (key === "name" && value) {
        name = value.trim().toLowerCase();
      } else if (key === "description" && value) {
        description = cleanSkillDescription(value);
      }
    }
  }

  // 若 frontmatter 无 description，从正文首段非标题说明兜底抽取
  if (!description) {
    const paragraphs = body
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(
        (p) =>
          p.length >= 16 &&
          !p.startsWith("#") &&
          !p.startsWith("```") &&
          !p.startsWith("|") &&
          !p.startsWith("<")
      );
    if (paragraphs[0]) {
      const plain = paragraphs[0]
        .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
        .replace(/[*_`]/g, "");
      description = cleanSkillDescription(plain);
    }
  }

  return { name, description };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x2F;/g, "/");
}

/**
 * 从 skills.sh 详情页 HTML 提取 meta description，用于补齐已从 GitHub 主分支更名/归档的 Skill 备注
 */
export function extractHtmlMetaDescription(html: string): string | undefined {
  if (!html) return undefined;
  const match =
    html.match(
      /<meta\s+[^>]*name=["']description["'][^>]*content=["']([^"']+)["']/i
    ) ??
    html.match(
      /<meta\s+[^>]*content=["']([^"']+)["'][^>]*name=["']description["']/i
    );
  if (!match?.[1]) return undefined;
  const decoded = decodeHtmlEntities(match[1]);
  // 排除 skills.sh 通用站点描述兜底
  if (/discover and install agent skills|the open agent skills/i.test(decoded)) {
    return undefined;
  }
  return cleanSkillDescription(decoded);
}

/**
 * 扫描单个 GitHub 仓库的递归目录树并并发拉取所有 SKILL.md，建立 skillId -> 源码链接与英文原备注索引
 */
export async function fetchRepoSkillMetadataMap(
  ownerRepo: string,
  githubToken?: string,
  repoMetaCache?: Map<string, Map<string, RepoSkillSourceMeta>>
): Promise<Map<string, RepoSkillSourceMeta>> {
  const normalized = normalizeRepoKey(ownerRepo);
  if (repoMetaCache?.has(normalized)) {
    return repoMetaCache.get(normalized) ?? new Map();
  }

  const result = new Map<string, RepoSkillSourceMeta>();
  if (!normalized.includes("/")) {
    repoMetaCache?.set(normalized, result);
    return result;
  }

  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "SpecRank-Telemetry/2.2",
  };
  if (githubToken) {
    headers.Authorization = `Bearer ${githubToken}`;
  }

  try {
    const repoRes = await fetch(`https://api.github.com/repos/${normalized}`, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (!repoRes.ok) {
      repoMetaCache?.set(normalized, result);
      return result;
    }
    const repoJson = (await repoRes.json()) as { default_branch?: string };
    const branch = repoJson.default_branch?.trim() || "main";

    const treeRes = await fetch(
      `https://api.github.com/repos/${normalized}/git/trees/${encodeURIComponent(
        branch
      )}?recursive=1`,
      {
        headers,
        signal: AbortSignal.timeout(12_000),
      }
    );
    if (!treeRes.ok) {
      repoMetaCache?.set(normalized, result);
      return result;
    }
    const treeJson = (await treeRes.json()) as {
      tree?: Array<{ path?: string; type?: string }>;
    };
    const skillPaths = (treeJson.tree ?? [])
      .filter(
        (node) =>
          node.type === "blob" &&
          typeof node.path === "string" &&
          /(?:^|\/)SKILL\.md$/i.test(node.path)
      )
      .map((node) => node.path as string)
      .slice(0, 120);

    const repoLeaf = normalized.split("/")[1]?.toLowerCase() ?? "";
    const batchSize = 10;

    for (let i = 0; i < skillPaths.length; i += batchSize) {
      const chunk = skillPaths.slice(i, i + batchSize);
      await Promise.all(
        chunk.map(async (filePath) => {
          const encodedPath = filePath
            .split("/")
            .map((seg) => encodeURIComponent(seg))
            .join("/");
          const sourceUrl = `https://github.com/${normalized}/blob/${encodeURIComponent(
            branch
          )}/${encodedPath}`;
          let parsed: { name?: string; description?: string } = {};

          try {
            const rawRes = await fetch(
              `https://raw.githubusercontent.com/${normalized}/${encodeURIComponent(
                branch
              )}/${encodedPath}`,
              {
                headers: { "User-Agent": "SpecRank-Telemetry/2.2" },
                signal: AbortSignal.timeout(8_000),
              }
            );
            if (rawRes.ok) {
              const text = await rawRes.text();
              parsed = parseSkillFrontmatter(text.slice(0, 4096));
            }
          } catch {
            // 单文件拉取失败时仍保留 GitHub 直链
          }

          const meta: RepoSkillSourceMeta = {
            sourceUrl,
            ...(parsed.description ? { descriptionEn: parsed.description } : {}),
          };

          const segments = filePath.split("/");
          const parentDir =
            segments.length >= 2
              ? segments[segments.length - 2].toLowerCase()
              : repoLeaf;

          const candidateKeys = new Set<string>();
          if (parsed.name) candidateKeys.add(parsed.name.toLowerCase());
          if (parentDir) candidateKeys.add(parentDir);

          for (const key of candidateKeys) {
            if (!result.has(key)) {
              result.set(key, meta);
            }
          }
        })
      );
    }
  } catch {
    // 目录树抓取失败不影响主清单写入
  }

  repoMetaCache?.set(normalized, result);
  return result;
}

async function fetchSkillsShPageDescription(
  source: string,
  skillId: string
): Promise<string | undefined> {
  try {
    const res = await fetch(
      `https://skills.sh/${source}/${encodeURIComponent(skillId)}`,
      {
        headers: {
          Accept: "text/html",
          "User-Agent": "SpecRank-Telemetry/2.2",
        },
        signal: AbortSignal.timeout(8_000),
      }
    );
    if (!res.ok) return undefined;
    const html = await res.text();
    return extractHtmlMetaDescription(html.slice(0, 12_000));
  } catch {
    return undefined;
  }
}

/**
 * 从命令中优先提取 npx skills add <owner/repo> 目标仓库，用于为工作流精准拉取归属 Skill 清单
 */
export function extractSkillsShRepoFromCommands(
  commands: EntryCommands
): string | null {
  const sources = [commands.cli, commands.cursor, commands.claude];
  for (const src of sources) {
    if (!src) continue;
    const match = src.match(
      /\bnpx\s+skills(?:\S*)\s+add\s+([a-z0-9._-]+\/[a-z0-9._-]+)/i
    );
    if (match?.[1]) {
      return normalizeRepoKey(match[1]);
    }
  }
  return null;
}

/**
 * 自动从 skills.sh 与上游 GitHub 仓库拉取工作流完整 Skill 清单（含源码直链、skills.sh 详情链与原始备注，并保留已有中文译文）
 */
export async function fetchWorkflowRepoSkills(
  entry: {
    kind: EntryKind;
    repoUrl: string;
    repoKey: string;
    sourceType: string;
    commands: EntryCommands;
    repoSkills?: RepoSkillItem[];
  },
  searchCache: Map<string, SkillsShItem[]>,
  options: {
    githubToken?: string;
    repoMetaCache?: Map<string, Map<string, RepoSkillSourceMeta>>;
  } = {}
): Promise<RepoSkillItem[]> {
  if (entry.kind !== "workflow") return [];
  // 编辑部跨仓库实测组合不绑定单一上游仓库清单，避免误列出无关技能
  if (entry.sourceType === "编辑部实测组合") return [];

  const cmdRepo = extractSkillsShRepoFromCommands(entry.commands);
  const urlRepo = entry.repoUrl.startsWith("https://github.com/")
    ? normalizeRepoKey(entry.repoUrl)
    : normalizeRepoKey(entry.repoKey.split("#")[0]);
  const targetRepo = cmdRepo || urlRepo;
  if (!targetRepo.includes("/")) return [];

  const matched = await searchSkillsShBySource(targetRepo, searchCache);
  if (matched.length === 0) return [];

  const existingById = new Map<string, RepoSkillItem>();
  for (const prev of entry.repoSkills ?? []) {
    if (prev.skillId) {
      existingById.set(prev.skillId.toLowerCase(), prev);
    }
  }

  // 拉取上游 GitHub SKILL.md 文件树与 frontmatter，提供精准源码链接与原始英文备注
  const repoMetaMap = await fetchRepoSkillMetadataMap(
    targetRepo,
    options.githubToken,
    options.repoMetaCache
  );

  const dedup = new Map<string, RepoSkillItem>();
  for (const item of matched) {
    if (!item.skillId || dedup.has(item.skillId)) continue;
    const key = item.skillId.toLowerCase();
    const prev = existingById.get(key);
    const meta =
      repoMetaMap.get(key) ?? repoMetaMap.get((item.name || "").toLowerCase());
    const skillsShUrl = `https://skills.sh/${targetRepo}/${encodeURIComponent(
      item.skillId
    )}`;
    const sourceUrl = meta?.sourceUrl ?? prev?.sourceUrl ?? skillsShUrl;
    const descriptionEn = prev?.descriptionEn?.trim()
      ? prev.descriptionEn.trim()
      : meta?.descriptionEn;

    dedup.set(item.skillId, {
      skillId: item.skillId,
      name: item.name || item.skillId,
      installs: Math.max(0, Math.round(item.installs || 0)),
      installCmd: `npx skills add ${targetRepo} --skill ${item.skillId}`,
      sourceUrl,
      skillsShUrl,
      ...(prev?.descriptionZh?.trim()
        ? { descriptionZh: prev.descriptionZh.trim() }
        : {}),
      ...(descriptionEn ? { descriptionEn } : {}),
    });
  }

  const ordered = Array.from(dedup.values())
    .sort((a, b) => b.installs - a.installs)
    .slice(0, 100);

  // 对尚未命中 GitHub SKILL.md 且缺少英文原备注的历史/更名 Skill，并发从 skills.sh 详情页补齐 meta description
  const missingDesc = ordered.filter((item) => !item.descriptionEn);
  const fallbackBatch = 6;
  for (let i = 0; i < missingDesc.length; i += fallbackBatch) {
    const chunk = missingDesc.slice(i, i + fallbackBatch);
    await Promise.all(
      chunk.map(async (item) => {
        const desc = await fetchSkillsShPageDescription(targetRepo, item.skillId);
        if (desc) {
          item.descriptionEn = desc;
        }
      })
    );
  }

  return ordered;
}

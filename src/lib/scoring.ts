// NOTE: 混合榜单评分与 7 天趋势纯函数模块，保持无副作用以便全覆盖单测与权重调优

export const SCORE_WEIGHTS = {
  REVIEWED_REVIEW: 0.55,
  REVIEWED_POPULARITY: 0.3,
  REVIEWED_ACTIVITY: 0.15,
  UNREVIEWED_POPULARITY: 0.65,
  UNREVIEWED_ACTIVITY: 0.35,
  UNREVIEWED_CAP: 80,
  ARCHIVED_MULTIPLIER: 0.7,
  DEFAULT_POPULARITY_REF: 50_000,
} as const;

export interface OverallScoreInput {
  reviewScore: number | null;
  popularityCount: number;
  popularityReference?: number;
  commits30d: number;
  trend7d: number | null;
  archived?: boolean;
}

export interface DailySnapshotPoint {
  snapshotDate: string;
  rawPopularity: number;
}

export interface TrendResult {
  trend7d: number | null;
  delta7d: number | null;
  sparkline7d: number[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/**
 * 对数归一化热度分（0~100）：防止个别几十万 Star 的老牌仓库永久碾压新锐高质工具
 */
export function normalizePopularityScore(
  popularityCount: number,
  reference: number = SCORE_WEIGHTS.DEFAULT_POPULARITY_REF
): number {
  const safePop = Math.max(0, popularityCount);
  const safeRef = Math.max(1000, reference);
  const raw = (Math.log(1 + safePop) / Math.log(1 + safeRef)) * 100;
  return roundTo(clamp(raw, 0, 100), 2);
}

/**
 * 综合近 30 天提交活跃度（60%）与 7 天增速（40%）计算活跃趋势分（0~100）
 */
export function computeActivityScore(
  commits30d: number,
  trend7d: number | null
): number {
  // 30 天内 20 次以上提交即视为高度活跃满分，避免刷无意义小提交刷分
  const commitPart = clamp((Math.max(0, commits30d) / 20) * 100, 0, 100);
  // 未满 7 天的新条目给予中性 55 分，既不惩罚新上榜也不虚抬排名
  const trendPart =
    trend7d === null ? 55 : clamp(((trend7d + 10) / 45) * 100, 0, 100);
  return roundTo(commitPart * 0.6 + trendPart * 0.4, 2);
}

/**
 * 计算混合综合评分（0~100）
 * - 已实测：55% 实测分 + 30% 客观热度分 + 15% 活跃趋势分
 * - 未实测：65% 客观热度分 + 35% 活跃趋势分，并封顶 80 分保证实测精选优先
 * - 已归档仓库统一乘以 0.7 降权因子
 */
export function calculateOverallScore(input: OverallScoreInput): number {
  const popScore = normalizePopularityScore(
    input.popularityCount,
    input.popularityReference ?? SCORE_WEIGHTS.DEFAULT_POPULARITY_REF
  );
  const actScore = computeActivityScore(input.commits30d, input.trend7d);

  let combined: number;
  if (input.reviewScore !== null && Number.isFinite(input.reviewScore)) {
    const normalizedReview = clamp(input.reviewScore * 10, 0, 100);
    combined =
      normalizedReview * SCORE_WEIGHTS.REVIEWED_REVIEW +
      popScore * SCORE_WEIGHTS.REVIEWED_POPULARITY +
      actScore * SCORE_WEIGHTS.REVIEWED_ACTIVITY;
  } else {
    combined = Math.min(
      SCORE_WEIGHTS.UNREVIEWED_CAP,
      popScore * SCORE_WEIGHTS.UNREVIEWED_POPULARITY +
        actScore * SCORE_WEIGHTS.UNREVIEWED_ACTIVITY
    );
  }

  if (input.archived) {
    combined *= SCORE_WEIGHTS.ARCHIVED_MULTIPLIER;
  }

  return roundTo(clamp(combined, 0, 100), 1);
}

/**
 * 基于历史每日快照计算 7 天增速百分比与近 7 点走势数组
 * 边界处理：快照不足 7 天或基数为 0 时返回 trend7d = null，前端展示「新收录」
 */
export function computeTrendFromSnapshots(
  snapshots: DailySnapshotPoint[]
): TrendResult {
  if (snapshots.length === 0) {
    return { trend7d: null, delta7d: null, sparkline7d: [] };
  }

  const ordered = [...snapshots].sort((a, b) =>
    a.snapshotDate.localeCompare(b.snapshotDate)
  );
  const recent7 = ordered.slice(-7);
  const sparkline7d = recent7.map((item) => Math.max(0, item.rawPopularity));

  if (recent7.length < 7) {
    return { trend7d: null, delta7d: null, sparkline7d };
  }

  const baseline = recent7[0].rawPopularity;
  const latest = recent7[recent7.length - 1].rawPopularity;
  if (baseline <= 0) {
    return { trend7d: null, delta7d: null, sparkline7d };
  }

  const delta7d = Math.round(latest - baseline);
  const pct = (delta7d / baseline) * 100;
  return {
    trend7d: roundTo(pct, 1),
    delta7d,
    sparkline7d,
  };
}

/**
 * 计算同分类 95 分位热度参考值，作为归一化基准并设置最低保底值
 */
export function computeCategoryPopularityRef(counts: number[]): number {
  if (counts.length === 0) return SCORE_WEIGHTS.DEFAULT_POPULARITY_REF;
  const sorted = [...counts].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
  return Math.max(SCORE_WEIGHTS.DEFAULT_POPULARITY_REF, sorted[idx]);
}

/**
 * 将原始热度数字格式化为紧凑可读展示（如 1792293 -> 1.79M, 54200 -> 54.2k）
 */
export function formatPopularityCount(count: number): string {
  const safe = Math.max(0, Math.round(count));
  if (safe >= 1_000_000) {
    return `${(safe / 1_000_000).toFixed(2)}M`;
  }
  if (safe >= 1000) {
    return `${(safe / 1000).toFixed(1)}k`;
  }
  return String(safe);
}

/**
 * 判断仓库是否属于「新晋黑马」（近 90 天内新建且达到显著热度门槛）
 */
export function isBreakoutProject(
  repoCreatedAt: string | Date | null | undefined,
  popularityCount: number,
  popularityUnit: "installs" | "npm_weekly" | "stars",
  now: Date = new Date()
): boolean {
  if (!repoCreatedAt) return false;
  const createdMs =
    repoCreatedAt instanceof Date
      ? repoCreatedAt.getTime()
      : Date.parse(repoCreatedAt);
  if (!Number.isFinite(createdMs)) return false;

  const ageDays = (now.getTime() - createdMs) / (1000 * 60 * 60 * 24);
  if (ageDays < 0 || ageDays > 90) return false;

  if (popularityUnit === "npm_weekly") return popularityCount >= 2_000;
  if (popularityUnit === "installs") return popularityCount >= 1_000;
  return popularityCount >= 300;
}

/**
 * 标准化仓库去重键：支持传入 GitHub URL 或 owner/repo 字符串
 */
export function normalizeRepoKey(repoInput: string): string {
  const trimmed = repoInput.trim();
  try {
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
      const parsed = new URL(trimmed);
      const parts = parsed.pathname.split("/").filter(Boolean);
      if (parts.length >= 2) {
        return `${parts[0]}/${parts[1].replace(/\.git$/i, "")}`.toLowerCase();
      }
    }
  } catch {
    // 非 URL 时回退到原始 owner/repo 字符串清洗
  }
  return trimmed.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "").toLowerCase();
}

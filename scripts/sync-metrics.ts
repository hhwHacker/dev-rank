import { desc, eq, ne } from "drizzle-orm";
import { closeDbPool, getDb } from "../src/db";
import { entries, metricSnapshots, syncRuns } from "../src/db/schema";
import {
  calculateOverallScore,
  computeCategoryPopularityRef,
  computeTrendFromSnapshots,
  normalizeRepoKey,
} from "../src/lib/scoring";
import type { EntryKind } from "../src/lib/types";

interface GithubRepoMetrics {
  stars: number;
  archived: boolean;
  pushedAt: Date | null;
  commits30d: number;
  notFound: boolean;
}

/**
 * 带简单指数退避的只读 fetch 封装，防止上游网络瞬时抖动导致整批同步失败
 */
async function fetchWithRetry(
  url: string,
  headers: Record<string, string>,
  retries = 2
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(12_000),
      });
      if (response.status >= 500 && attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * 2 ** attempt));
        continue;
      }
      return response;
    } catch (error) {
      lastError = error;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * 2 ** attempt));
      }
    }
  }
  throw lastError;
}

/**
 * 拉取单个 GitHub 仓库 Star、归档状态与近 30 天提交活跃度
 */
async function fetchGithubMetrics(
  ownerRepo: string,
  token?: string
): Promise<GithubRepoMetrics> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "devrank-metrics-cron/1.0",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const repoRes = await fetchWithRetry(
    `https://api.github.com/repos/${ownerRepo}`,
    headers
  );

  if (repoRes.status === 404) {
    return {
      stars: 0,
      archived: true,
      pushedAt: null,
      commits30d: 0,
      notFound: true,
    };
  }
  if (!repoRes.ok) {
    throw new Error(`GitHub API ${repoRes.status} for ${ownerRepo}`);
  }

  const repoJson = (await repoRes.json()) as {
    stargazers_count?: number;
    archived?: boolean;
    pushed_at?: string;
  };

  const sinceIso = new Date(
    Date.now() - 30 * 24 * 60 * 60 * 1000
  ).toISOString();
  let commits30d = 0;
  try {
    const commitRes = await fetchWithRetry(
      `https://api.github.com/repos/${ownerRepo}/commits?since=${encodeURIComponent(
        sinceIso
      )}&per_page=30`,
      headers,
      1
    );
    if (commitRes.ok) {
      const commits = (await commitRes.json()) as unknown[];
      commits30d = Array.isArray(commits) ? commits.length : 0;
    }
  } catch {
    // 提交数获取失败不影响主指标落库
  }

  return {
    stars: Number(repoJson.stargazers_count ?? 0),
    archived: Boolean(repoJson.archived),
    pushedAt: repoJson.pushed_at ? new Date(repoJson.pushed_at) : null,
    commits30d,
    notFound: false,
  };
}

/**
 * Railway Cron 每日 T+1 指标同步脚本：
 * - 严格读写分离：只更新 metric_snapshots、popularity_count、trend_7d、sparkline_7d、overall_score 与归档标记
 * - 绝不覆盖人工精编文案、工作流分阶段手册与 review_score
 * - 单条抓取失败自动隔离并保留最近有效快照
 */
async function main(): Promise<void> {
  const db = getDb();
  if (!db) {
    throw new Error("未配置 DATABASE_URL，无法执行定时指标同步");
  }

  const startedAt = new Date();
  const todayUtc = startedAt.toISOString().slice(0, 10);
  const githubToken = process.env.GITHUB_TOKEN?.trim();
  const errors: Array<{ target: string; message: string }> = [];
  const githubCache = new Map<string, GithubRepoMetrics>();
  let updatedCount = 0;

  try {
    const allEntries = await db
      .select()
      .from(entries)
      .where(ne(entries.status, "draft"));

    // 先按分类预计算 95 分位热度参考值
    const popRefByKind = new Map<EntryKind, number>();
    for (const kind of ["workflow", "mcp", "skill"] as const) {
      const counts = allEntries
        .filter((e) => e.kind === kind)
        .map((e) => e.popularityCount);
      popRefByKind.set(kind, computeCategoryPopularityRef(counts));
    }

    for (const entry of allEntries) {
      // 跳过非 GitHub 仓库链接（如外部官方文档页），保留原指标不报错
      if (!entry.repoUrl.startsWith("https://github.com/")) {
        continue;
      }

      // NOTE: 优先从 repoUrl 提取真实上游 GitHub owner/repo，避免组合工作流的自定义 repoKey 误判为 404
      const baseRepo = normalizeRepoKey(entry.repoUrl);
      if (!baseRepo.includes("/")) {
        continue;
      }

      try {
        let gh = githubCache.get(baseRepo);
        if (!gh) {
          gh = await fetchGithubMetrics(baseRepo, githubToken);
          githubCache.set(baseRepo, gh);
        }

        // 避免覆盖更高的既有安装量基数，取 GitHub Star 与既有热度的合理较大值
        const nextPopularity = gh.notFound
          ? entry.popularityCount
          : Math.max(gh.stars, entry.popularityCount);

        await db
          .insert(metricSnapshots)
          .values({
            entryId: entry.id,
            snapshotDate: todayUtc,
            githubStars: gh.stars,
            commits30d: gh.commits30d,
            rawPopularity: nextPopularity,
          })
          .onConflictDoUpdate({
            target: [metricSnapshots.entryId, metricSnapshots.snapshotDate],
            set: {
              githubStars: gh.stars,
              commits30d: gh.commits30d,
              rawPopularity: nextPopularity,
            },
          });

        const recentSnaps = await db
          .select({
            snapshotDate: metricSnapshots.snapshotDate,
            rawPopularity: metricSnapshots.rawPopularity,
          })
          .from(metricSnapshots)
          .where(eq(metricSnapshots.entryId, entry.id))
          .orderBy(desc(metricSnapshots.snapshotDate))
          .limit(7);

        const trend = computeTrendFromSnapshots(recentSnaps);
        // NOTE: 快照尚未累积满 7 天时保留基线增速与走势点，待连续运行满 7 天后自动切换为实测增速
        const effectiveTrend7d =
          trend.trend7d !== null
            ? trend.trend7d
            : entry.trend7d !== null
              ? Number(entry.trend7d)
              : null;
        const isArchived = gh.archived || gh.notFound;
        const overallScore = calculateOverallScore({
          reviewScore:
            entry.reviewScore !== null ? Number(entry.reviewScore) : null,
          popularityCount: nextPopularity,
          popularityReference: popRefByKind.get(entry.kind),
          commits30d: gh.commits30d,
          trend7d: effectiveTrend7d,
          archived: isArchived,
        });

        await db
          .update(entries)
          .set({
            popularityCount: nextPopularity,
            trend7d:
              effectiveTrend7d !== null ? effectiveTrend7d.toFixed(2) : null,
            sparkline7d:
              trend.sparkline7d.length >= 2
                ? trend.sparkline7d
                : entry.sparkline7d,
            overallScore: overallScore.toFixed(2),
            status: isArchived ? "archived" : entry.status,
            repoPushedAt: gh.pushedAt ?? entry.repoPushedAt,
            updatedAt: new Date(),
          })
          .where(eq(entries.id, entry.id));

        updatedCount += 1;
      } catch (err) {
        // 单条异常只记录日志，不覆盖既有有效快照与榜单评分
        errors.push({
          target: entry.slug,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }

    const status =
      errors.length === 0
        ? "success"
        : updatedCount > 0
          ? "partial"
          : "failed";

    await db.insert(syncRuns).values({
      source: "github",
      status,
      updatedCount,
      errorSummary: errors,
      startedAt,
      finishedAt: new Date(),
    });

    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
    const secret = process.env.REVALIDATE_SECRET?.trim();
    if (siteUrl && secret && updatedCount > 0) {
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
      `[metrics:sync] 状态=${status}, 更新=${updatedCount}, 失败=${errors.length}\n`
    );
  } finally {
    await closeDbPool();
  }
}

main().catch((error) => {
  process.stderr.write(`[metrics:sync] 同步异常退出: ${String(error)}\n`);
  process.exit(1);
});

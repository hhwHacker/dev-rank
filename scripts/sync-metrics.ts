import { desc, eq, ne } from "drizzle-orm";
import { closeDbPool, getDb } from "../src/db";
import { entries, metricSnapshots, syncRuns } from "../src/db/schema";
import { ADMISSION_RULES } from "../src/lib/catalog-rules";
import {
  calculateOverallScore,
  computeCategoryPopularityRef,
  computeTrendFromSnapshots,
  normalizeRepoKey,
} from "../src/lib/scoring";
import type { EntryKind } from "../src/lib/types";
import { runCatalogDiscovery } from "./discover-catalog";
import { runAutoEnrichment } from "./enrich-entries";

interface GithubRepoMetrics {
  stars: number;
  archived: boolean;
  pushedAt: Date | null;
  commits30d: number;
  notFound: boolean;
  rateLimited?: boolean;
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
    "User-Agent": "specrank-metrics-cron/2.0",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const repoRes = await fetchWithRetry(
    `https://api.github.com/repos/${ownerRepo}`,
    headers
  );

  if (repoRes.status === 403 || repoRes.status === 429) {
    return {
      stars: 0,
      archived: false,
      pushedAt: null,
      commits30d: 0,
      notFound: false,
      rateLimited: true,
    };
  }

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

  // NOTE: 无 GITHUB_TOKEN 时跳过额外 commits 接口，将配额留给主仓库 Stars 同步
  let commits30d = 8;
  if (token) {
    const sinceIso = new Date(
      Date.now() - 30 * 24 * 60 * 60 * 1000
    ).toISOString();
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
 * Railway Cron 统一入口（每日 02:00 UTC）：
 * 1. 每周一、周四（或传入 --discover）自动先执行一轮新工具增量发现（受 230 条配额与单次 15 条熔断约束）
 * 2. 每日全量刷新存量条目热度快照、7 天趋势与综合评分（严格读写分离，绝不覆盖人工精编文案与 review_score）
 * 3. 自动归档 404 / archived / 超过 365 天无提交的 auto 条目；reviewed 精编条目永不自动淘汰
 */
async function main(): Promise<void> {
  const db = getDb();
  if (!db) {
    throw new Error("未配置 DATABASE_URL，无法执行定时指标同步");
  }

  const startedAt = new Date();
  const utcDay = startedAt.getUTCDay();
  const forceDiscover = process.argv.includes("--discover");
  const isDiscoveryDay = utcDay === 1 || utcDay === 4;

  try {
    if (forceDiscover || isDiscoveryDay) {
      process.stdout.write(
        `[metrics:sync] 触发增量发现（UTC 星期 ${utcDay}, force=${forceDiscover}）\n`
      );
      await runCatalogDiscovery({
        bootstrap: false,
        dryRun: false,
        closePoolWhenDone: false,
      }).catch((err) => {
        process.stderr.write(
          `[metrics:sync] 增量发现异常（跳过并继续存量指标同步）: ${String(err)}\n`
        );
      });
    }

    const todayUtc = startedAt.toISOString().slice(0, 10);
    const githubToken = process.env.GITHUB_TOKEN?.trim();
    const errors: Array<{ target: string; message: string }> = [];
    const githubCache = new Map<string, GithubRepoMetrics>();
    let updatedCount = 0;
    let archivedStaleCount = 0;
    let rateLimited = false;

    const allEntries = await db
      .select()
      .from(entries)
      .where(ne(entries.status, "draft"));

    // 优先刷新深度实测与高分条目，确保即便匿名配额耗尽也先更新头部榜单
    const sortedEntries = [...allEntries].sort((a, b) => {
      if (a.curationTier !== b.curationTier) {
        return a.curationTier === "reviewed" ? -1 : 1;
      }
      return Number(b.overallScore) - Number(a.overallScore);
    });

    const popRefByKind = new Map<EntryKind, number>();
    for (const kind of ["workflow", "mcp", "skill"] as const) {
      const counts = sortedEntries
        .filter((e) => e.kind === kind && e.status === "active")
        .map((e) => e.popularityCount);
      popRefByKind.set(kind, computeCategoryPopularityRef(counts));
    }

    for (const entry of sortedEntries) {
      if (rateLimited) break;
      if (entry.curationTier === "auto" && entry.status === "archived") {
        continue;
      }
      if (!entry.repoUrl.startsWith("https://github.com/")) {
        continue;
      }

      const baseRepo = normalizeRepoKey(entry.repoUrl);
      if (!baseRepo.includes("/")) {
        continue;
      }

      try {
        let gh = githubCache.get(baseRepo);
        if (!gh) {
          gh = await fetchGithubMetrics(baseRepo, githubToken);
          if (gh.rateLimited) {
            rateLimited = true;
            errors.push({
              target: "github_rate_limit",
              message:
                "触发 GitHub API 速率限制，已提前终止本轮剩余请求并保留既有快照",
            });
            break;
          }
          githubCache.set(baseRepo, gh);
        }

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
        const effectiveTrend7d =
          trend.trend7d !== null
            ? trend.trend7d
            : entry.trend7d !== null
              ? Number(entry.trend7d)
              : null;

        const pushedAt = gh.pushedAt ?? entry.repoPushedAt;
        const inactiveDays = pushedAt
          ? Math.floor(
              (startedAt.getTime() - pushedAt.getTime()) / (1000 * 60 * 60 * 24)
            )
          : 0;
        const autoExpired =
          entry.curationTier === "auto" &&
          (gh.archived ||
            gh.notFound ||
            inactiveDays > ADMISSION_RULES.AUTO_EVICT_INACTIVE_DAYS);
        const isArchived = gh.archived || gh.notFound || autoExpired;

        const overallScore = calculateOverallScore({
          reviewScore:
            entry.curationTier === "reviewed" && entry.reviewScore !== null
              ? Number(entry.reviewScore)
              : null,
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
            repoPushedAt: pushedAt,
            updatedAt: new Date(),
          })
          .where(eq(entries.id, entry.id));

        if (autoExpired) {
          archivedStaleCount += 1;
        }
        updatedCount += 1;
      } catch (err) {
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
      `[metrics:sync] 状态=${status}, 更新=${updatedCount}, 失活归档=${archivedStaleCount}, 异常=${errors.length}\n`
    );

    // 指标同步完成后，自动为尚未双语提炼的 auto 条目补齐上游文档与中英双语结构化详情（幂等，已提炼条目自动跳过）
    const enrichLimit = Number.parseInt(
      process.env.ENRICH_BATCH_LIMIT ?? "200",
      10
    );
    await runAutoEnrichment({
      limit: Number.isFinite(enrichLimit) && enrichLimit > 0 ? enrichLimit : 200,
      dryRun: false,
      closePoolWhenDone: false,
    }).catch((err) => {
      process.stderr.write(
        `[metrics:sync] 双语文档提炼异常（不影响已完成的热度同步）: ${String(err)}\n`
      );
    });
  } finally {
    await closeDbPool();
  }
}

main().catch((error) => {
  process.stderr.write(`[metrics:sync] 同步异常退出: ${String(error)}\n`);
  process.exit(1);
});

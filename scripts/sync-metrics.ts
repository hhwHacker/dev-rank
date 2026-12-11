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
import {
  extractNpmPackageName,
  fetchNpmDownloadStats,
  fetchSkillsShIndex,
  fetchWorkflowRepoSkills,
  lookupSkillsShMetric,
  type NpmDownloadMetrics,
  type RepoSkillSourceMeta,
  type SkillsShItem,
} from "../src/lib/telemetry";
import type { PopularityUnit, RepoSkillItem } from "../src/lib/types";
import { runCatalogDiscovery } from "./discover-catalog";
import { runAutoEnrichment } from "./enrich-entries";

interface GithubRepoMetrics {
  stars: number;
  archived: boolean;
  createdAt: Date | null;
  pushedAt: Date | null;
  commits30d: number;
  notFound: boolean;
  rateLimited?: boolean;
}

interface PendingEntryUpdate {
  entry: typeof entries.$inferSelect;
  popularityUnit: PopularityUnit;
  nextPopularity: number;
  githubStars: number | null;
  installsForSnap: number | null;
  delta7d: number | null;
  trend7d: number | null;
  sparkline7d: number[];
  commits30d: number;
  repoSkills?: RepoSkillItem[];
  createdAt: Date | null;
  pushedAt: Date | null;
  isArchived: boolean;
  autoExpired: boolean;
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
 * 拉取单个 GitHub 仓库 Star、创建时间、活跃时间、归档状态与近 30 天提交活跃度
 */
async function fetchGithubMetrics(
  ownerRepo: string,
  token?: string
): Promise<GithubRepoMetrics> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "specrank-metrics-cron/2.1",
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
      createdAt: null,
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
      createdAt: null,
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
    created_at?: string;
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
    createdAt: repoJson.created_at ? new Date(repoJson.created_at) : null,
    pushedAt: repoJson.pushed_at ? new Date(repoJson.pushed_at) : null,
    commits30d,
    notFound: false,
  };
}

/**
 * Railway Cron 统一入口（每日 02:00 UTC）：
 * 1. 每周一、周四（或传入 --discover）自动执行一轮多源增量发现（MCP Registry + GitHub + skills.sh + seeds）
 * 2. 分轨采集真实下载/安装量与 GitHub Star：
 *    - Skill / 技能型工作流：优先同步 skills.sh 真实安装量 + 8 周历史曲线 / 今日 Hot 飙升
 *    - npm MCP：同步 api.npmjs.org 30 天真实下载序列，直接产出近 7 天周下载量、周环比增速与 7 日折线
 *    - 其余仓库：纯按 GitHub Stars 独立快照追踪，彻底消除 Math.max 导致增速归零的问题
 * 3. 按口径（installs / npm_weekly / stars）分别计算 95 分位归一化基准，保证跨口径综合评分公平
 */
async function main(): Promise<void> {
  const db = getDb();
  if (!db) {
    throw new Error("未配置 DATABASE_URL，无法执行定时指标同步");
  }

  const startedAt = new Date();
  const utcDay = startedAt.getUTCDay();
  const forceDiscover = process.argv.includes("--discover");
  const skipEnrich = process.argv.includes("--skip-enrich");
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
    const skillsSearchCache = new Map<string, SkillsShItem[]>();
    const repoMetaCache = new Map<string, Map<string, RepoSkillSourceMeta>>();
    const npmCache = new Map<string, NpmDownloadMetrics | null>();
    let updatedCount = 0;
    let archivedStaleCount = 0;
    let skillsMatchedCount = 0;
    let npmMatchedCount = 0;
    let rateLimited = false;

    // 1. 一次性预拉取 skills.sh 公开排行榜索引（all-time 600 + trending 400 + hot 400）
    const skillsShIndex = await fetchSkillsShIndex({
      allTimePages: 3,
      trendingPages: 2,
      hotPages: 2,
    });
    process.stdout.write(
      `[metrics:sync] skills.sh 索引加载完成：唯一技能=${skillsShIndex.byExactKey.size}, 覆盖仓库=${skillsShIndex.bySource.size}, 今日Hot=${skillsShIndex.hotItems.length}\n`
    );

    const allEntries = await db
      .select()
      .from(entries)
      .where(ne(entries.status, "draft"));

    // 优先刷新深度实测与高分条目，确保即便配额受限也优先更新头部榜单
    const sortedEntries = [...allEntries].sort((a, b) => {
      if (a.curationTier !== b.curationTier) {
        return a.curationTier === "reviewed" ? -1 : 1;
      }
      return Number(b.overallScore) - Number(a.overallScore);
    });

    const pendingUpdates: PendingEntryUpdate[] = [];

    for (const entry of sortedEntries) {
      if (rateLimited) break;
      if (entry.curationTier === "auto" && entry.status === "archived") {
        continue;
      }

      const isGithubRepo = entry.repoUrl.startsWith("https://github.com/");
      const baseRepo = isGithubRepo ? normalizeRepoKey(entry.repoUrl) : "";

      try {
        let gh: GithubRepoMetrics = {
          stars: entry.githubStars ?? 0,
          archived: entry.status === "archived",
          createdAt: entry.repoCreatedAt ?? null,
          pushedAt: entry.repoPushedAt ?? null,
          commits30d: 8,
          notFound: false,
        };

        if (isGithubRepo && baseRepo.includes("/")) {
          const cached = githubCache.get(baseRepo);
          if (cached) {
            gh = cached;
          } else {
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
        }

        // 2. 按条目类型分轨采集真实下载/安装量，并为工作流同步仓库完整 Skill 清单
        const skillsMetric =
          entry.kind !== "mcp"
            ? await lookupSkillsShMetric(entry, skillsShIndex, skillsSearchCache)
            : null;
        const repoSkills =
          entry.kind === "workflow"
            ? await fetchWorkflowRepoSkills(entry, skillsSearchCache, {
                githubToken,
                repoMetaCache,
              })
            : undefined;

        let npmMetric: NpmDownloadMetrics | null = null;
        if (entry.kind === "mcp") {
          const pkgName = extractNpmPackageName(entry.commands);
          if (pkgName) {
            if (npmCache.has(pkgName)) {
              npmMetric = npmCache.get(pkgName) ?? null;
            } else {
              npmMetric = await fetchNpmDownloadStats(pkgName);
              npmCache.set(pkgName, npmMetric);
            }
          }
        }

        let popularityUnit: PopularityUnit = "stars";
        let nextPopularity = gh.notFound ? entry.popularityCount : gh.stars;
        let installsForSnap: number | null = null;
        let directTrend7d: number | null = null;
        let directDelta7d: number | null = null;
        let directSparkline7d: number[] = [];

        if (skillsMetric && skillsMetric.installsCount > 0) {
          popularityUnit = "installs";
          nextPopularity = skillsMetric.installsCount;
          installsForSnap = skillsMetric.installsCount;
          directTrend7d = skillsMetric.trend7d;
          directDelta7d = skillsMetric.delta7d;
          directSparkline7d = skillsMetric.sparkline7d;
          skillsMatchedCount += 1;
        } else if (npmMetric && npmMetric.weeklyDownloads >= 50) {
          popularityUnit = "npm_weekly";
          nextPopularity = npmMetric.weeklyDownloads;
          installsForSnap = npmMetric.weeklyDownloads;
          directTrend7d = npmMetric.trend7d;
          directDelta7d = npmMetric.delta7d;
          directSparkline7d = npmMetric.sparkline7d;
          npmMatchedCount += 1;
        } else {
          popularityUnit = "stars";
          // 纯 GitHub 仓直接跟随真实 Star，绝不用 Math.max 锁死历史高值导致趋势失真
          nextPopularity = gh.notFound ? entry.popularityCount : gh.stars;
        }

        const githubStarsVal = gh.notFound
          ? entry.githubStars
          : isGithubRepo
            ? gh.stars
            : entry.githubStars;

        // 写入当日分轨快照：github_stars 与 installs_count 严格分列
        await db
          .insert(metricSnapshots)
          .values({
            entryId: entry.id,
            snapshotDate: todayUtc,
            githubStars: githubStarsVal,
            installsCount: installsForSnap,
            commits30d: gh.commits30d,
            rawPopularity: nextPopularity,
          })
          .onConflictDoUpdate({
            target: [metricSnapshots.entryId, metricSnapshots.snapshotDate],
            set: {
              githubStars: githubStarsVal,
              installsCount: installsForSnap,
              commits30d: gh.commits30d,
              rawPopularity: nextPopularity,
            },
          });

        // 当上游未提供现成周曲线时，严格按对应分轨列（installs_count 或 github_stars）读取近 7 天快照计算真实增速
        const recentSnaps = await db
          .select({
            snapshotDate: metricSnapshots.snapshotDate,
            githubStars: metricSnapshots.githubStars,
            installsCount: metricSnapshots.installsCount,
            rawPopularity: metricSnapshots.rawPopularity,
          })
          .from(metricSnapshots)
          .where(eq(metricSnapshots.entryId, entry.id))
          .orderBy(desc(metricSnapshots.snapshotDate))
          .limit(7);

        const trackPoints = recentSnaps
          .map((snap) => ({
            snapshotDate: snap.snapshotDate,
            rawPopularity:
              popularityUnit === "stars"
                ? (snap.githubStars ?? snap.rawPopularity)
                : (snap.installsCount ?? 0),
          }))
          .filter((p) => p.rawPopularity > 0);

        const snapTrend = computeTrendFromSnapshots(trackPoints);

        // 优先级：上游官方实时周期曲线（skills.sh 8周 / npm 30天） > 本地 7 日分轨快照 > reviewed 既有种子趋势
        const effectiveTrend7d =
          directTrend7d !== null
            ? directTrend7d
            : snapTrend.trend7d !== null
              ? snapTrend.trend7d
              : entry.curationTier === "reviewed" && entry.trend7d !== null
                ? Number(entry.trend7d)
                : null;

        const effectiveDelta7d =
          directDelta7d !== null
            ? directDelta7d
            : snapTrend.delta7d !== null
              ? snapTrend.delta7d
              : null;

        const effectiveSparkline7d =
          directSparkline7d.length >= 2
            ? directSparkline7d
            : snapTrend.sparkline7d.length >= 2
              ? snapTrend.sparkline7d
              : entry.sparkline7d;

        const createdAt = gh.createdAt ?? entry.repoCreatedAt ?? null;
        const pushedAt = gh.pushedAt ?? entry.repoPushedAt ?? null;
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

        pendingUpdates.push({
          entry,
          popularityUnit,
          nextPopularity,
          githubStars: githubStarsVal,
          installsForSnap,
          delta7d: effectiveDelta7d,
          trend7d: effectiveTrend7d,
          sparkline7d: effectiveSparkline7d,
          commits30d: gh.commits30d,
          repoSkills,
          createdAt,
          pushedAt,
          isArchived,
          autoExpired,
        });
      } catch (err) {
        errors.push({
          target: entry.slug,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // 3. 按热度口径（installs / npm_weekly / stars）分别计算 95 分位归一化参考值，避免百万级 npm 周下载压低非 npm Star 仓得分
    const popRefByUnit = new Map<PopularityUnit, number>();
    for (const unit of ["installs", "npm_weekly", "stars"] as const) {
      const counts = pendingUpdates
        .filter((u) => !u.isArchived && u.popularityUnit === unit)
        .map((u) => u.nextPopularity);
      popRefByUnit.set(unit, computeCategoryPopularityRef(counts));
    }

    for (const item of pendingUpdates) {
      const overallScore = calculateOverallScore({
        reviewScore:
          item.entry.curationTier === "reviewed" && item.entry.reviewScore !== null
            ? Number(item.entry.reviewScore)
            : null,
        popularityCount: item.nextPopularity,
        popularityReference: popRefByUnit.get(item.popularityUnit),
        commits30d: item.commits30d,
        trend7d: item.trend7d,
        archived: item.isArchived,
      });

      await db
        .update(entries)
        .set({
          popularityCount: item.nextPopularity,
          popularityUnit: item.popularityUnit,
          githubStars: item.githubStars,
          delta7d: item.delta7d,
          trend7d: item.trend7d !== null ? item.trend7d.toFixed(2) : null,
          sparkline7d: item.sparkline7d,
          overallScore: overallScore.toFixed(2),
          status: item.isArchived ? "archived" : item.entry.status,
          ...(item.repoSkills && item.repoSkills.length > 0
            ? { repoSkills: item.repoSkills }
            : {}),
          repoCreatedAt: item.createdAt,
          repoPushedAt: item.pushedAt,
          updatedAt: new Date(),
        })
        .where(eq(entries.id, item.entry.id));

      if (item.autoExpired) {
        archivedStaleCount += 1;
      }
      updatedCount += 1;
    }

    const status =
      errors.length === 0
        ? "success"
        : updatedCount > 0
          ? "partial"
          : "failed";

    await db.insert(syncRuns).values({
      source: "github+skills+npm",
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
      `[metrics:sync] 状态=${status}, 更新=${updatedCount} (skills.sh=${skillsMatchedCount}, npm=${npmMatchedCount}), 失活归档=${archivedStaleCount}, 异常=${errors.length}\n`
    );

    if (!skipEnrich) {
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
    }
  } finally {
    await closeDbPool();
  }
}

main().catch((error) => {
  process.stderr.write(`[metrics:sync] 同步异常退出: ${String(error)}\n`);
  process.exit(1);
});

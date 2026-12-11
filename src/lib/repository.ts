import { desc, eq, ne } from "drizzle-orm";
import { unstable_cache } from "next/cache";
import { getDb } from "@/db";
import { entries, entryDetails, entryRelations } from "@/db/schema";
import { LEADERBOARD_CACHE_TAG } from "@/lib/cache-tags";
import { isWithinNewListingWindow } from "@/lib/catalog-rules";
import { loadYamlCatalog } from "@/lib/content-loader";
import type {
  CatalogEntry,
  CurationTier,
  EntryKind,
  PopularityUnit,
  UpstreamOrigin,
} from "@/lib/types";

function parsePopularityUnit(
  raw: string | null | undefined,
  kind: EntryKind
): PopularityUnit {
  if (raw === "installs" || raw === "npm_weekly" || raw === "stars") {
    return raw;
  }
  return kind === "skill" ? "installs" : "stars";
}

export { LEADERBOARD_CACHE_TAG, entryCacheTag } from "@/lib/cache-tags";

function formatRelativeDaysZh(pushedAt: Date | null): string {
  if (!pushedAt) return "近期更新";
  const diffDays = Math.max(
    1,
    Math.round((Date.now() - pushedAt.getTime()) / (1000 * 60 * 60 * 24))
  );
  if (diffDays <= 14) return `${diffDays} 天前更新`;
  if (diffDays <= 60) return `${Math.round(diffDays / 7)} 周前更新`;
  return `${Math.round(diffDays / 30)} 个月前更新`;
}

async function fetchCatalogFromDatabase(): Promise<CatalogEntry[] | null> {
  const db = getDb();
  if (!db) return null;

  try {
    const rows = await db
      .select({
        entry: entries,
        detail: entryDetails,
      })
      .from(entries)
      .innerJoin(entryDetails, eq(entries.id, entryDetails.entryId))
      .where(ne(entries.status, "draft"))
      .orderBy(desc(entries.overallScore), desc(entries.popularityCount));

    if (rows.length === 0) {
      return null;
    }

    const relations = await db.select().from(entryRelations);
    const idToEntry = new Map(rows.map((r) => [r.entry.id, r.entry]));

    const pairedMap = new Map<string, string[]>();
    const relatedWorkflowMap = new Map<string, string[]>();

    for (const rel of relations) {
      const source = idToEntry.get(rel.sourceEntryId);
      const target = idToEntry.get(rel.targetEntryId);
      if (!source || !target) continue;

      if (rel.relationType === "paired_with") {
        const list = pairedMap.get(source.id) ?? [];
        if (!list.includes(target.slug)) list.push(target.slug);
        pairedMap.set(source.id, list);
      } else if (rel.relationType === "workflow_step_tool") {
        const wfList = relatedWorkflowMap.get(target.id) ?? [];
        if (!wfList.includes(source.slug)) wfList.push(source.slug);
        relatedWorkflowMap.set(target.id, wfList);
      }
    }

    return rows.map(({ entry, detail }) => ({
      id: entry.id,
      slug: entry.slug,
      kind: entry.kind,
      name: entry.name,
      repoKey: entry.repoKey,
      repoUrl: entry.repoUrl,
      scenario: entry.scenario,
      sourceType: entry.sourceType,
      summaryZh: entry.summaryZh,
      clients: entry.clients,
      commands: entry.commands,
      securityNoteZh: entry.securityNoteZh,
      overallScore: Number(entry.overallScore),
      reviewScore: entry.reviewScore !== null ? Number(entry.reviewScore) : null,
      popularityCount: entry.popularityCount,
      popularityUnit: parsePopularityUnit(entry.popularityUnit, entry.kind),
      githubStars: entry.githubStars ?? null,
      delta7d: entry.delta7d ?? null,
      trend7d: entry.trend7d !== null ? Number(entry.trend7d) : null,
      sparkline7d: entry.sparkline7d ?? [],
      status: entry.status,
      curationTier:
        entry.curationTier === "auto" ? ("auto" as CurationTier) : "reviewed",
      isOfficial: Boolean(entry.isOfficial),
      upstreamOrigin: (entry.upstreamOrigin || "yaml") as UpstreamOrigin,
      isNewListing:
        entry.curationTier === "auto" &&
        isWithinNewListingWindow(entry.createdAt),
      i18n: entry.i18n ?? {},
      updatedLabelZh: formatRelativeDaysZh(entry.repoPushedAt),
      repoCreatedAt: entry.repoCreatedAt ? entry.repoCreatedAt.toISOString() : null,
      repoPushedAt: entry.repoPushedAt ? entry.repoPushedAt.toISOString() : null,
      createdAt: entry.createdAt ? entry.createdAt.toISOString() : null,
      updatedAt: entry.updatedAt ? entry.updatedAt.toISOString() : null,
      detail: {
        verdictZh: detail.verdictZh,
        prosZh: detail.prosZh,
        pitfallsZh: detail.pitfallsZh,
        specPayloadZh: detail.specPayloadZh,
        i18n: detail.i18n ?? {},
      },
      pairedSlugs: pairedMap.get(entry.id) ?? [],
      relatedWorkflowSlugs: relatedWorkflowMap.get(entry.id) ?? [],
      repoSkills: Array.isArray(entry.repoSkills) ? entry.repoSkills : [],
    }));
  } catch (error) {
    // NOTE: 数据库临时不可用或表尚未初始化时降级回退至 YAML，保证站点可读不白屏
    console.warn("[repository] PG query failed, falling back to YAML catalog:", error);
    return null;
  }
}

const listCachedDbCatalog = unstable_cache(
  async (): Promise<CatalogEntry[] | null> => fetchCatalogFromDatabase(),
  ["devrank-catalog-pg"],
  {
    revalidate: 3600,
    tags: [LEADERBOARD_CACHE_TAG],
  }
);

/**
 * 统一榜单查询入口：
 * - 配置 DATABASE_URL 时走带标签缓存的 PostgreSQL 查询（1 小时重验证 + /api/revalidate 按需失效）
 * - 未配置数据库时直接读取最新 YAML，避免构建缓存残留旧文件内容
 */
export async function listCatalogEntries(): Promise<CatalogEntry[]> {
  if (process.env.DATABASE_URL?.trim()) {
    const fromDb = await listCachedDbCatalog();
    if (fromDb && fromDb.length > 0) {
      return fromDb;
    }
  }
  return loadYamlCatalog().entries.filter((entry) => entry.status !== "draft");
}

/**
 * 按类型与 slug 查询单个条目，供三类独立详情页使用
 */
export async function getCatalogEntryByKindAndSlug(
  kind: EntryKind,
  slug: string
): Promise<CatalogEntry | null> {
  const all = await listCatalogEntries();
  return all.find((item) => item.kind === kind && item.slug === slug) ?? null;
}

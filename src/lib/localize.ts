import { getMessages } from "@/lib/i18n";
import { formatPopularityCount } from "@/lib/scoring";
import type {
  CatalogEntry,
  Locale,
  LocalizedCatalogEntry,
} from "@/lib/types";

const SOURCE_TYPE_EN_MAP: Record<string, string> = {
  官方维护: "Official",
  社区标杆: "Community Standard",
  社区精选: "Community Pick",
  编辑部实测组合: "Editorial Stack",
  开源社区: "Open Source",
  "MCP Registry": "MCP Registry",
  "skills.sh": "skills.sh",
};

const UPDATED_LABEL_EN_MAP: Record<string, string> = {
  "1 天前更新": "Updated 1d ago",
  "2 天前更新": "Updated 2d ago",
  "3 天前更新": "Updated 3d ago",
  "4 天前更新": "Updated 4d ago",
  "5 天前更新": "Updated 5d ago",
  "6 天前更新": "Updated 6d ago",
  近期更新: "Recently updated",
};

/**
 * 将数据库/YAML 条目按目标语言映射为页面可直接消费的视图对象
 * 关键设计：英文视图下若某条目尚未补充完整英文长文，自动平滑回退中文并标记提示，避免空白或报错
 */
export function localizeEntry(
  entry: CatalogEntry,
  locale: Locale
): LocalizedCatalogEntry {
  const messages = getMessages(locale);
  const scenarioMap = messages.scenarios as Record<string, string>;
  const scenarioLabel = scenarioMap[entry.scenario] ?? entry.scenario;

  if (locale === "zh") {
    return {
      id: entry.id,
      slug: entry.slug,
      kind: entry.kind,
      name: entry.name,
      repoKey: entry.repoKey,
      repoUrl: entry.repoUrl,
      scenario: entry.scenario,
      scenarioLabel,
      sourceType: entry.sourceType,
      summary: entry.summaryZh,
      clients: entry.clients,
      commands: entry.commands,
      securityNote: entry.securityNoteZh,
      overallScore: entry.overallScore,
      reviewScore: entry.reviewScore,
      popularityCount: entry.popularityCount,
      popularityLabel: formatPopularityCount(entry.popularityCount),
      trend7d: entry.trend7d,
      sparkline7d: entry.sparkline7d,
      status: entry.status,
      curationTier: entry.curationTier,
      isOfficial: entry.isOfficial,
      upstreamOrigin: entry.upstreamOrigin,
      isNewListing: entry.isNewListing,
      updatedLabel: entry.updatedLabelZh,
      verdict: entry.detail.verdictZh,
      pros: entry.detail.prosZh,
      pitfalls: entry.detail.pitfallsZh,
      specPayload: entry.detail.specPayloadZh,
      pairedSlugs: entry.pairedSlugs,
      relatedWorkflowSlugs: entry.relatedWorkflowSlugs,
      isDetailFallbackToZh: false,
    };
  }

  const enMain = entry.i18n.en;
  const enDetail = entry.detail.i18n.en;

  const hasFullEnDetail = Boolean(
    enDetail?.verdict &&
      enDetail?.pros?.length &&
      enDetail?.pitfalls?.length &&
      enDetail?.specPayload
  );

  return {
    id: entry.id,
    slug: entry.slug,
    kind: entry.kind,
    name: enMain?.name ?? entry.name,
    repoKey: entry.repoKey,
    repoUrl: entry.repoUrl,
    scenario: entry.scenario,
    scenarioLabel,
    sourceType:
      enMain?.sourceType ?? SOURCE_TYPE_EN_MAP[entry.sourceType] ?? entry.sourceType,
    summary: enMain?.summary ?? entry.summaryZh,
    clients: entry.clients,
    commands: entry.commands,
    securityNote: enMain?.securityNote ?? entry.securityNoteZh,
    overallScore: entry.overallScore,
    reviewScore: entry.reviewScore,
    popularityCount: entry.popularityCount,
    popularityLabel: formatPopularityCount(entry.popularityCount),
    trend7d: entry.trend7d,
    sparkline7d: entry.sparkline7d,
    status: entry.status,
    curationTier: entry.curationTier,
    isOfficial: entry.isOfficial,
    upstreamOrigin: entry.upstreamOrigin,
    isNewListing: entry.isNewListing,
    updatedLabel:
      UPDATED_LABEL_EN_MAP[entry.updatedLabelZh] ?? "Recently updated",
    verdict: enDetail?.verdict ?? entry.detail.verdictZh,
    pros: enDetail?.pros ?? entry.detail.prosZh,
    pitfalls: enDetail?.pitfalls ?? entry.detail.pitfallsZh,
    specPayload: enDetail?.specPayload ?? entry.detail.specPayloadZh,
    pairedSlugs: entry.pairedSlugs,
    relatedWorkflowSlugs: entry.relatedWorkflowSlugs,
    isDetailFallbackToZh: !hasFullEnDetail,
  };
}

import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { HomePageView } from "@/components/home-page-view";
import { JsonLdScript } from "@/components/json-ld-script";
import { formatMessage, getMessages, resolveLocale } from "@/lib/i18n";
import { localizeEntry } from "@/lib/localize";
import { listCatalogEntries } from "@/lib/repository";
import { buildHomeJsonLd, buildPageMetadata } from "@/lib/seo";
import type { CatalogEntry, LeaderboardEntryItem, Locale } from "@/lib/types";

// NOTE: 首页实时读取带 1 小时内存标签缓存（leaderboard）的生产库，避免 Railway 构建期无法连内网 PG 导致烤死旧静态 HTML
export const dynamic = "force-dynamic";

function buildLeaderboardItems(
  rawEntries: CatalogEntry[],
  locale: Locale
): LeaderboardEntryItem[] {
  const messages = getMessages(locale);

  return rawEntries.map((item) => {
    const localized = localizeEntry(item, locale);
    const base: LeaderboardEntryItem = {
      slug: localized.slug,
      kind: localized.kind,
      name: localized.name,
      repoKey: localized.repoKey,
      scenario: localized.scenario,
      scenarioLabel: localized.scenarioLabel,
      sourceType: localized.sourceType,
      summary: localized.summary,
      overallScore: localized.overallScore,
      reviewScore: localized.reviewScore,
      popularityCount: localized.popularityCount,
      popularityUnit: localized.popularityUnit,
      popularityLabel: localized.popularityLabel,
      popularityDisplay: localized.popularityDisplay,
      githubStars: localized.githubStars,
      githubStarsLabel: localized.githubStarsLabel,
      delta7d: localized.delta7d,
      delta7dLabel: localized.delta7dLabel,
      trend7d: localized.trend7d,
      sparkline7d: localized.sparkline7d,
      status: localized.status,
      curationTier: localized.curationTier,
      isOfficial: localized.isOfficial,
      isNewListing: localized.isNewListing,
      isBreakout: localized.isBreakout,
      repoCreatedAt: localized.repoCreatedAt,
    };
    if (localized.specPayload.kind === "workflow") {
      // 有实时同步仓库子 Skill 清单时，卡片规模标签与详情页保持一致，避免展示过期手工文案
      const liveIncludedCount =
        item.repoSkills.length > 0
          ? formatMessage(messages.detail.workflow.liveScaleSummary, {
              phases: localized.specPayload.phases.length,
              count: item.repoSkills.length,
            })
          : localized.specPayload.includedCount;
      base.workflowCard = {
        includedCount: liveIncludedCount,
        audience: localized.specPayload.audience,
        stepChain: localized.specPayload.stepChain,
        cliCommand: localized.commands.cli,
      };
    }
    return base;
  });
}

export async function generateMetadata(props: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await props.params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  const messages = getMessages(locale);

  return buildPageMetadata({
    locale,
    title: messages.site.title,
    description: messages.site.description,
    zhPath: "/",
    enPath: "/en",
    ogType: "website",
  });
}

export default async function HomePage(props: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await props.params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);

  const rawEntries = await listCatalogEntries();
  // 主榜仅展示有效条目（以及保留带警示标记的人工精编已归档条目），并裁掉详情长文以瘦身首页 RSC 载荷
  const activeEntries = rawEntries.filter(
    (item) => !(item.status === "archived" && item.curationTier === "auto")
  );
  const entriesByLocale: Record<Locale, LeaderboardEntryItem[]> = {
    zh: buildLeaderboardItems(activeEntries, "zh"),
    en: buildLeaderboardItems(activeEntries, "en"),
  };
  const jsonLd = buildHomeJsonLd(
    locale,
    getMessages(locale),
    entriesByLocale[locale]
  );

  return (
    <>
      <JsonLdScript data={jsonLd} />
      <HomePageView entriesByLocale={entriesByLocale} />
    </>
  );
}

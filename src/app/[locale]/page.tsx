import { Suspense } from "react";
import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { LeaderboardClient } from "@/components/leaderboard-client";
import {
  formatMessage,
  getMessages,
  resolveLocale,
} from "@/lib/i18n";
import { localizeEntry } from "@/lib/localize";
import { listCatalogEntries } from "@/lib/repository";
import type { LeaderboardEntryItem } from "@/lib/types";

// NOTE: 首页实时读取带 1 小时内存标签缓存（leaderboard）的生产库，避免 Railway 构建期无法连内网 PG 导致烤死旧静态 HTML
export const dynamic = "force-dynamic";

export async function generateMetadata(props: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await props.params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  const messages = getMessages(locale);
  const siteUrl = (
    process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"
  ).replace(/\/$/, "");
  const canonicalUrl = locale === "en" ? `${siteUrl}/en` : `${siteUrl}/`;
  const ogImageUrl = `${siteUrl}/opengraph-image`;

  return {
    title: messages.site.title,
    description: messages.site.description,
    alternates: {
      canonical: canonicalUrl,
      languages: {
        "zh-CN": `${siteUrl}/`,
        en: `${siteUrl}/en`,
      },
    },
    openGraph: {
      type: "website",
      siteName: "SpecRank",
      url: canonicalUrl,
      title: messages.site.title,
      description: messages.site.description,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: "SpecRank · Developer AI Coding Leaderboard",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: messages.site.title,
      description: messages.site.description,
      images: [ogImageUrl],
    },
  };
}

export default async function HomePage(props: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await props.params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  const messages = getMessages(locale);
  const rawEntries = await listCatalogEntries();
  // 主榜仅展示有效条目（以及保留带警示标记的人工精编已归档条目），并裁掉详情长文以瘦身首页 RSC 载荷
  const visibleEntries: LeaderboardEntryItem[] = rawEntries
    .filter((item) => !(item.status === "archived" && item.curationTier === "auto"))
    .map((item) => {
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
        base.workflowCard = {
          includedCount: localized.specPayload.includedCount,
          audience: localized.specPayload.audience,
          stepChain: localized.specPayload.stepChain,
          cliCommand: localized.commands.cli,
        };
      }
      return base;
    });

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 pb-16">
      <section className="pb-5 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-[28px] font-semibold tracking-tight leading-tight text-[var(--foreground)]">
            {messages.site.homeHeading}
          </h1>
          <p className="mt-1.5 text-sm text-[var(--muted-foreground)] max-w-2xl">
            {messages.site.homeSubtitle}
          </p>
        </div>
        <div className="text-[13px] text-[var(--muted-foreground)] tabular-nums shrink-0">
          {formatMessage(messages.site.syncMeta, { count: visibleEntries.length })}
        </div>
      </section>

      <Suspense
        fallback={
          <div className="surface-panel p-8 text-sm text-[var(--muted-foreground)]">
            {messages.site.loading}
          </div>
        }
      >
        <LeaderboardClient
          locale={locale}
          messages={messages}
          entries={visibleEntries}
        />
      </Suspense>

      <section className="mt-12 pt-6 border-t border-[var(--border)] grid grid-cols-1 md:grid-cols-3 gap-6 text-sm">
        <div>
          <h2 className="text-sm font-semibold text-[var(--foreground)]">
            {messages.footer.scoringTitle}
          </h2>
          <p className="mt-1.5 text-[13px] text-[var(--muted-foreground)] leading-relaxed">
            {messages.footer.scoringBody}
          </p>
        </div>
        <div>
          <h2 className="text-sm font-semibold text-[var(--foreground)]">
            {messages.footer.separationTitle}
          </h2>
          <p className="mt-1.5 text-[13px] text-[var(--muted-foreground)] leading-relaxed">
            {messages.footer.separationBody}
          </p>
        </div>
        <div>
          <h2 className="text-sm font-semibold text-[var(--foreground)]">
            {messages.footer.securityTitle}
          </h2>
          <p className="mt-1.5 text-[13px] text-[var(--muted-foreground)] leading-relaxed">
            {messages.footer.securityBody}
          </p>
        </div>
      </section>
    </main>
  );
}

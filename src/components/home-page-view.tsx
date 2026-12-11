"use client";

import { Suspense } from "react";
import {
  useAppLocale,
  useSyncDocumentTitle,
} from "@/components/app-locale-provider";
import { LeaderboardClient } from "@/components/leaderboard-client";
import { formatMessage } from "@/lib/i18n";
import type { LeaderboardEntryItem, Locale } from "@/lib/types";

interface HomePageViewProps {
  entriesByLocale: Record<Locale, LeaderboardEntryItem[]>;
}

/**
 * 榜单首页客户端视图包装器：响应顶部零延迟双语切换，单帧同步 Hero、榜单列表与页脚文案
 */
export function HomePageView({ entriesByLocale }: HomePageViewProps) {
  const { locale, messages } = useAppLocale();
  const visibleEntries = entriesByLocale[locale];

  useSyncDocumentTitle(messages.site.title);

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
          {formatMessage(messages.site.syncMeta, {
            count: visibleEntries.length,
          })}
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

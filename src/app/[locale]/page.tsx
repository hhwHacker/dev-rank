import { Suspense } from "react";
import type { Metadata } from "next";
import { LeaderboardClient } from "@/components/leaderboard-client";
import {
  formatMessage,
  getMessages,
  resolveLocale,
} from "@/lib/i18n";
import { localizeEntry } from "@/lib/localize";
import { listCatalogEntries } from "@/lib/repository";

export async function generateMetadata(props: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await props.params;
  const locale = resolveLocale(rawLocale);
  const messages = getMessages(locale);
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

  return {
    title: messages.site.title,
    description: messages.site.description,
    alternates: {
      canonical: locale === "en" ? `${siteUrl}/en` : `${siteUrl}/`,
      languages: {
        "zh-CN": `${siteUrl}/`,
        en: `${siteUrl}/en`,
      },
    },
  };
}

export default async function HomePage(props: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await props.params;
  const locale = resolveLocale(rawLocale);
  const messages = getMessages(locale);
  const rawEntries = await listCatalogEntries();
  const entries = rawEntries.map((item) => localizeEntry(item, locale));

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 pb-16">
      <section className="pb-5 flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-[28px] font-extrabold tracking-tight leading-tight text-[#181715]">
            {messages.site.homeHeading}
          </h1>
          <p className="mt-1.5 text-sm text-[#5a554c] max-w-2xl">
            {messages.site.homeSubtitle}
          </p>
        </div>
        <div className="text-[13px] font-medium text-[#5a554c] tabular-nums shrink-0">
          {formatMessage(messages.site.syncMeta, { count: entries.length })}
        </div>
      </section>

      <Suspense
        fallback={
          <div className="ink-panel p-8 text-sm text-[#5a554c]">
            {locale === "zh" ? "正在加载榜单..." : "Loading leaderboard..."}
          </div>
        }
      >
        <LeaderboardClient
          locale={locale}
          messages={messages}
          entries={entries}
        />
      </Suspense>

      <section className="mt-12 pt-6 border-t-[1.5px] border-[#181715] grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-xl border-[1.5px] border-[#181715] bg-[#fffdf8] p-4">
          <h2 className="text-sm font-extrabold text-[#181715]">
            {messages.footer.scoringTitle}
          </h2>
          <p className="mt-1.5 text-[13px] text-[#5a554c] leading-relaxed">
            {messages.footer.scoringBody}
          </p>
        </div>
        <div className="rounded-xl border-[1.5px] border-[#181715] bg-[#fffdf8] p-4">
          <h2 className="text-sm font-extrabold text-[#181715]">
            {messages.footer.separationTitle}
          </h2>
          <p className="mt-1.5 text-[13px] text-[#5a554c] leading-relaxed">
            {messages.footer.separationBody}
          </p>
        </div>
        <div className="rounded-xl border-[1.5px] border-[#181715] bg-[#fffdf8] p-4">
          <h2 className="text-sm font-extrabold text-[#181715]">
            {messages.footer.securityTitle}
          </h2>
          <p className="mt-1.5 text-[13px] text-[#5a554c] leading-relaxed">
            {messages.footer.securityBody}
          </p>
        </div>
      </section>
    </main>
  );
}

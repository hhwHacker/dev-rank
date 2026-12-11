import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { WorkflowDetailView } from "@/components/workflow-detail-view";
import { buildBilingualDetailBundle } from "@/lib/detail-bilingual";
import {
  buildEntryDetailPath,
  getMessages,
  resolveLocale,
} from "@/lib/i18n";
import { localizeEntry } from "@/lib/localize";
import {
  getCatalogEntryByKindAndSlug,
  listCatalogEntries,
} from "@/lib/repository";

// NOTE: 详情页与首页一致使用 force-dynamic + 底层 1 小时 leaderboard 内存缓存，避免 Railway 构建期连不上内网 PG 而烤死旧 YAML 静态 HTML
export const dynamic = "force-dynamic";

export async function generateMetadata(props: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale, slug } = await props.params;
  const locale = resolveLocale(rawLocale);
  const entry = await getCatalogEntryByKindAndSlug("workflow", slug);
  if (!entry) return {};

  const localized = localizeEntry(entry, locale);
  const messages = getMessages(locale);
  const siteUrl = (
    process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"
  ).replace(/\/$/, "");
  const canonicalUrl = `${siteUrl}${buildEntryDetailPath(locale, "workflow", slug)}`;
  const ogImageUrl = `${siteUrl}/opengraph-image`;
  const title = `${localized.name} · ${messages.site.title}`;

  return {
    title,
    description: localized.summary,
    alternates: {
      canonical: canonicalUrl,
      languages: {
        "zh-CN": `${siteUrl}${buildEntryDetailPath("zh", "workflow", slug)}`,
        en: `${siteUrl}${buildEntryDetailPath("en", "workflow", slug)}`,
      },
    },
    openGraph: {
      type: "article",
      siteName: "SpecRank",
      url: canonicalUrl,
      title,
      description: localized.summary,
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
      title,
      description: localized.summary,
      images: [ogImageUrl],
    },
  };
}

export default async function WorkflowDetailPage(props: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale: rawLocale, slug } = await props.params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  const allEntries = await listCatalogEntries();
  const current = allEntries.find(
    (item) => item.kind === "workflow" && item.slug === slug
  );
  if (!current) {
    notFound();
  }

  const bundle = buildBilingualDetailBundle(allEntries, current);

  return (
    <WorkflowDetailView
      entryByLocale={bundle.entryByLocale}
      linkedByLocale={bundle.linkedByLocale}
      repoSkillCount={bundle.repoSkillCount}
      topRepoSkillIds={bundle.topRepoSkillIds}
    />
  );
}

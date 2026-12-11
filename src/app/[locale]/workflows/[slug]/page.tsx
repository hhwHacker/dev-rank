import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { JsonLdScript } from "@/components/json-ld-script";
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
import { buildDetailJsonLd, buildPageMetadata } from "@/lib/seo";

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

  return buildPageMetadata({
    locale,
    title: `${localized.name} · ${messages.site.title}`,
    description: localized.summary,
    zhPath: buildEntryDetailPath("zh", "workflow", slug),
    enPath: buildEntryDetailPath("en", "workflow", slug),
    ogType: "article",
  });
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
  const jsonLd = buildDetailJsonLd(
    locale,
    getMessages(locale),
    bundle.entryByLocale[locale],
    {
      repoPushedAt: current.repoPushedAt,
      updatedAt: current.updatedAt,
      createdAt: current.createdAt,
    }
  );

  return (
    <>
      <JsonLdScript data={jsonLd} />
      <WorkflowDetailView
        entryByLocale={bundle.entryByLocale}
        linkedByLocale={bundle.linkedByLocale}
        repoSkillCount={bundle.repoSkillCount}
        topRepoSkillIds={bundle.topRepoSkillIds}
      />
    </>
  );
}

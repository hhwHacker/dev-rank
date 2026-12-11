import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { WorkflowDetailView } from "@/components/workflow-detail-view";
import {
  buildEntryDetailPath,
  getMessages,
  resolveLocale,
  SUPPORTED_LOCALES,
} from "@/lib/i18n";
import { localizeEntry } from "@/lib/localize";
import {
  getCatalogEntryByKindAndSlug,
  listCatalogEntries,
} from "@/lib/repository";

// 每小时增量重验证，避免部署后构建期静态 HTML 长期滞后于数据库实时双语与关联数据
export const revalidate = 3600;

export async function generateStaticParams() {
  const entries = await listCatalogEntries();
  const workflows = entries.filter((e) => e.kind === "workflow");
  return SUPPORTED_LOCALES.flatMap((locale) =>
    workflows.map((wf) => ({ locale, slug: wf.slug }))
  );
}

export async function generateMetadata(props: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale, slug } = await props.params;
  const locale = resolveLocale(rawLocale);
  const entry = await getCatalogEntryByKindAndSlug("workflow", slug);
  if (!entry) return {};

  const localized = localizeEntry(entry, locale);
  const messages = getMessages(locale);
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

  return {
    title: `${localized.name} · ${messages.site.title}`,
    description: localized.summary,
    alternates: {
      canonical: `${siteUrl}${buildEntryDetailPath(locale, "workflow", slug)}`,
      languages: {
        "zh-CN": `${siteUrl}${buildEntryDetailPath("zh", "workflow", slug)}`,
        en: `${siteUrl}${buildEntryDetailPath("en", "workflow", slug)}`,
      },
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
  const localizedAll = allEntries.map((item) => localizeEntry(item, locale));
  const lookupBySlug = new Map(localizedAll.map((item) => [item.slug, item]));

  const current = lookupBySlug.get(slug);
  if (!current || current.kind !== "workflow") {
    notFound();
  }

  return (
    <WorkflowDetailView
      locale={locale}
      messages={getMessages(locale)}
      entry={current}
      lookupBySlug={lookupBySlug}
    />
  );
}

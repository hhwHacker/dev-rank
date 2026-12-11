import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { WorkflowSkillsPageView } from "@/components/workflow-skills-page-view";
import {
  buildWorkflowSkillsPath,
  formatMessage,
  getMessages,
  resolveLocale,
} from "@/lib/i18n";
import { localizeEntry } from "@/lib/localize";
import {
  getCatalogEntryByKindAndSlug,
  listCatalogEntries,
} from "@/lib/repository";

// NOTE: 独立工作流 Skill 目录页实时消费带 1 小时 leaderboard 标签缓存的生产数据，确保与定时同步保持一致
export const dynamic = "force-dynamic";

export async function generateMetadata(props: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale, slug } = await props.params;
  const locale = resolveLocale(rawLocale);
  const entry = await getCatalogEntryByKindAndSlug("workflow", slug);
  if (!entry || entry.repoSkills.length === 0) return {};

  const localized = localizeEntry(entry, locale);
  const messages = getMessages(locale);
  const wfMsg = messages.detail.workflow;
  const siteUrl = (
    process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"
  ).replace(/\/$/, "");
  const canonicalUrl = `${siteUrl}${buildWorkflowSkillsPath(locale, slug)}`;
  const ogImageUrl = `${siteUrl}/opengraph-image`;
  const title = formatMessage(wfMsg.skillsPageMetaTitle, {
    name: localized.name,
    count: localized.repoSkills.length,
    siteTitle: messages.site.title,
  });
  const description = formatMessage(wfMsg.skillsPageMetaDescription, {
    name: localized.name,
    count: localized.repoSkills.length,
    repo: localized.repoKey,
  });

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
      languages: {
        "zh-CN": `${siteUrl}${buildWorkflowSkillsPath("zh", slug)}`,
        en: `${siteUrl}${buildWorkflowSkillsPath("en", slug)}`,
      },
    },
    openGraph: {
      type: "article",
      siteName: "SpecRank",
      url: canonicalUrl,
      title,
      description,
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
      description,
      images: [ogImageUrl],
    },
  };
}

export default async function WorkflowSkillsPage(props: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale: rawLocale, slug } = await props.params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);

  const allEntries = await listCatalogEntries();
  const current = allEntries.find(
    (item) => item.kind === "workflow" && item.slug === slug
  );
  if (!current || current.repoSkills.length === 0) {
    notFound();
  }

  const zhEntry = localizeEntry(current, "zh");
  const enEntry = localizeEntry(current, "en");
  const skillSlugSet = new Set(
    allEntries
      .filter((item) => item.kind === "skill")
      .map((item) => item.slug.toLowerCase())
  );
  const detailSlugsBySkillId: Record<string, string> = {};
  for (const rs of current.repoSkills) {
    const key = rs.skillId.toLowerCase();
    if (skillSlugSet.has(key)) {
      const matched = allEntries.find(
        (item) => item.kind === "skill" && item.slug.toLowerCase() === key
      );
      if (matched) {
        detailSlugsBySkillId[key] = matched.slug;
      }
    }
  }

  return (
    <WorkflowSkillsPageView
      slug={current.slug}
      repoKey={current.repoKey}
      repoUrl={current.repoUrl}
      cliCommand={current.commands.cli}
      headerByLocale={{
        zh: { name: zhEntry.name, summary: zhEntry.summary },
        en: { name: enEntry.name, summary: enEntry.summary },
      }}
      repoSkills={current.repoSkills}
      detailSlugsBySkillId={detailSlugsBySkillId}
    />
  );
}

import type { Metadata } from "next";
import {
  buildEntryDetailPath,
  buildLocalePath,
  buildWorkflowSkillsPath,
  type Messages,
} from "@/lib/i18n";
import type {
  CatalogEntry,
  Locale,
  LocalizedCatalogEntry,
} from "@/lib/types";

const OG_IMAGE_ALT = "SpecRank · Developer AI Coding Leaderboard";

export function getSiteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(
    /\/$/,
    ""
  );
}

/**
 * 统一构造 canonical 与中英双语 hreflang（与 next-intl HTTP Link 头严格保持一致：zh / en / x-default）
 */
export function buildSeoAlternates(
  locale: Locale,
  zhPath: string,
  enPath: string,
  siteUrl = getSiteUrl()
): NonNullable<Metadata["alternates"]> {
  const zhUrl = `${siteUrl}${zhPath}`;
  const enUrl = `${siteUrl}${enPath}`;

  return {
    canonical: locale === "en" ? enUrl : zhUrl,
    languages: {
      zh: zhUrl,
      en: enUrl,
      "x-default": zhUrl,
    },
  };
}

/**
 * 生成统一标准的页面 Metadata（含 robots、canonical、hreflang + x-default、OpenGraph 与 Twitter 卡片）
 */
export function buildPageMetadata(options: {
  locale: Locale;
  title: string;
  description: string;
  zhPath: string;
  enPath: string;
  ogType: "website" | "article";
  siteUrl?: string;
}): Metadata {
  const siteUrl = options.siteUrl ?? getSiteUrl();
  const canonicalUrl =
    options.locale === "en"
      ? `${siteUrl}${options.enPath}`
      : `${siteUrl}${options.zhPath}`;
  const ogImageUrl = `${siteUrl}/opengraph-image`;

  return {
    title: options.title,
    description: options.description,
    alternates: buildSeoAlternates(
      options.locale,
      options.zhPath,
      options.enPath,
      siteUrl
    ),
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        "max-snippet": -1,
        "max-image-preview": "large",
      },
    },
    openGraph: {
      type: options.ogType,
      siteName: "SpecRank",
      locale: options.locale === "en" ? "en_US" : "zh_CN",
      url: canonicalUrl,
      title: options.title,
      description: options.description,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: OG_IMAGE_ALT,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: options.title,
      description: options.description,
      images: [ogImageUrl],
    },
  };
}

/**
 * 安全序列化 JSON-LD，转义 < 避免内联 script 提前闭合风险
 */
export function serializeJsonLd(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

function toIsoDate(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

/**
 * 解析条目的真实最近更新时间（用于 Sitemap lastmod 与结构化数据 dateModified）
 */
export function resolveEntryLastModified(entry: {
  repoPushedAt?: string | null;
  updatedAt?: string | null;
  createdAt?: string | null;
}): Date {
  const candidates = [entry.repoPushedAt, entry.updatedAt, entry.createdAt];
  for (const raw of candidates) {
    if (!raw) continue;
    const ms = Date.parse(raw);
    if (Number.isFinite(ms) && ms > 0) {
      return new Date(ms);
    }
  }
  return new Date("2026-12-01T00:00:00.000Z");
}

/**
 * 首页 JSON-LD（WebSite + Organization + Top 20 榜单 ItemList）
 */
export function buildHomeJsonLd(
  locale: Locale,
  messages: Messages,
  topEntries: Array<{
    slug: string;
    kind: CatalogEntry["kind"];
    name: string;
  }>,
  siteUrl = getSiteUrl()
): Record<string, unknown> {
  const pagePath = buildLocalePath(locale);
  const pageUrl = `${siteUrl}${pagePath}`;
  const inLanguage = locale === "en" ? "en" : "zh-CN";

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${siteUrl}/#website`,
        name: "SpecRank",
        url: pageUrl,
        inLanguage,
        description: messages.site.description,
        potentialAction: {
          "@type": "SearchAction",
          target: {
            "@type": "EntryPoint",
            urlTemplate: `${pageUrl}?q={search_term_string}`,
          },
          "query-input": "required name=search_term_string",
        },
      },
      {
        "@type": "ItemList",
        name: messages.site.homeHeading,
        url: pageUrl,
        numberOfItems: topEntries.length,
        itemListElement: topEntries.slice(0, 20).map((item, idx) => ({
          "@type": "ListItem",
          position: idx + 1,
          name: item.name,
          url: `${siteUrl}${buildEntryDetailPath(locale, item.kind, item.slug)}`,
        })),
      },
    ],
  };
}

/**
 * 三类详情页 JSON-LD（BreadcrumbList + 对应 SoftwareApplication / TechArticle）
 */
export function buildDetailJsonLd(
  locale: Locale,
  messages: Messages,
  entry: LocalizedCatalogEntry,
  metaDates: { repoPushedAt?: string | null; updatedAt?: string | null; createdAt?: string | null },
  siteUrl = getSiteUrl()
): Record<string, unknown> {
  const homeUrl = `${siteUrl}${buildLocalePath(locale)}`;
  const categoryUrl = `${homeUrl}?tab=${entry.kind}`;
  const pageUrl = `${siteUrl}${buildEntryDetailPath(locale, entry.kind, entry.slug)}`;
  const inLanguage = locale === "en" ? "en" : "zh-CN";
  const dateModified =
    toIsoDate(metaDates.repoPushedAt) ??
    toIsoDate(metaDates.updatedAt) ??
    toIsoDate(metaDates.createdAt);

  const breadcrumb = {
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: messages.detail.breadcrumbHome,
        item: homeUrl,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: messages.kinds[entry.kind],
        item: categoryUrl,
      },
      {
        "@type": "ListItem",
        position: 3,
        name: entry.name,
        item: pageUrl,
      },
    ],
  };

  const mainEntity =
    entry.kind === "workflow"
      ? {
          "@type": "TechArticle",
          headline: entry.name,
          description: entry.summary,
          url: pageUrl,
          inLanguage,
          image: `${siteUrl}/opengraph-image`,
          ...(dateModified ? { dateModified } : {}),
          about: {
            "@type": "SoftwareSourceCode",
            name: entry.name,
            codeRepository: entry.repoUrl,
          },
          publisher: {
            "@type": "Organization",
            name: "SpecRank",
            url: siteUrl,
          },
        }
      : {
          "@type": "SoftwareApplication",
          name: entry.name,
          description: entry.summary,
          url: pageUrl,
          inLanguage,
          applicationCategory: "DeveloperApplication",
          operatingSystem: "Cross-platform",
          sameAs: entry.repoUrl,
          ...(dateModified ? { dateModified } : {}),
          offers: {
            "@type": "Offer",
            price: "0",
            priceCurrency: "USD",
          },
        };

  return {
    "@context": "https://schema.org",
    "@graph": [breadcrumb, mainEntity],
  };
}

/**
 * 工作流完整 Skill 目录页 JSON-LD（4 级 BreadcrumbList + CollectionPage / ItemList）
 */
export function buildWorkflowSkillsJsonLd(
  locale: Locale,
  messages: Messages,
  entry: LocalizedCatalogEntry,
  siteUrl = getSiteUrl()
): Record<string, unknown> {
  const homeUrl = `${siteUrl}${buildLocalePath(locale)}`;
  const workflowTabUrl = `${homeUrl}?tab=workflow`;
  const workflowUrl = `${siteUrl}${buildEntryDetailPath(locale, "workflow", entry.slug)}`;
  const pageUrl = `${siteUrl}${buildWorkflowSkillsPath(locale, entry.slug)}`;
  const inLanguage = locale === "en" ? "en" : "zh-CN";
  const wfMsg = messages.detail.workflow;

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: messages.detail.breadcrumbHome,
            item: homeUrl,
          },
          {
            "@type": "ListItem",
            position: 2,
            name: messages.kinds.workflow,
            item: workflowTabUrl,
          },
          {
            "@type": "ListItem",
            position: 3,
            name: entry.name,
            item: workflowUrl,
          },
          {
            "@type": "ListItem",
            position: 4,
            name: wfMsg.skillsPageBreadcrumbCurrent,
            item: pageUrl,
          },
        ],
      },
      {
        "@type": "CollectionPage",
        name: `${entry.name} · ${wfMsg.skillsPageBreadcrumbCurrent}`,
        description: entry.summary,
        url: pageUrl,
        inLanguage,
        mainEntity: {
          "@type": "ItemList",
          numberOfItems: entry.repoSkills.length,
          itemListElement: entry.repoSkills.slice(0, 20).map((skill, idx) => ({
            "@type": "ListItem",
            position: idx + 1,
            name: skill.skillId,
            ...(locale === "en"
              ? skill.descriptionEn
                ? { description: skill.descriptionEn }
                : {}
              : skill.descriptionZh || skill.descriptionEn
                ? { description: skill.descriptionZh || skill.descriptionEn }
                : {}),
            url: skill.sourceUrl || skill.skillsShUrl || entry.repoUrl,
          })),
        },
      },
    ],
  };
}

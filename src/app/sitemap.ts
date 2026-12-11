import type { MetadataRoute } from "next";
import { buildEntryDetailPath, buildWorkflowSkillsPath } from "@/lib/i18n";
import { listCatalogEntries } from "@/lib/repository";
import { getSiteUrl, resolveEntryLastModified } from "@/lib/seo";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = getSiteUrl();
  const allEntries = await listCatalogEntries();
  const entries = allEntries.filter(
    (item) => !(item.status === "archived" && item.curationTier === "auto")
  );

  // 首页 lastModified 取全部活跃条目中真实的最近更新时间，避免每次请求生成虚假的当前时间戳
  let latestEntryDate = new Date("2026-12-01T00:00:00.000Z");
  const entryModMap = new Map<string, Date>();
  for (const entry of entries) {
    const modDate = resolveEntryLastModified(entry);
    entryModMap.set(entry.slug, modDate);
    if (modDate.getTime() > latestEntryDate.getTime()) {
      latestEntryDate = modDate;
    }
  }

  const zhHome = `${siteUrl}/`;
  const enHome = `${siteUrl}/en`;
  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: zhHome,
      lastModified: latestEntryDate,
      changeFrequency: "daily",
      priority: 1,
      alternates: { languages: { zh: zhHome, en: enHome } },
    },
    {
      url: enHome,
      lastModified: latestEntryDate,
      changeFrequency: "daily",
      priority: 0.9,
      alternates: { languages: { zh: zhHome, en: enHome } },
    },
  ];

  const detailRoutes: MetadataRoute.Sitemap = entries.flatMap((entry) => {
    const lastModified = entryModMap.get(entry.slug) ?? latestEntryDate;
    const zhDetailUrl = `${siteUrl}${buildEntryDetailPath("zh", entry.kind, entry.slug)}`;
    const enDetailUrl = `${siteUrl}${buildEntryDetailPath("en", entry.kind, entry.slug)}`;
    const detailAlternates = { languages: { zh: zhDetailUrl, en: enDetailUrl } };

    const baseRoutes: MetadataRoute.Sitemap = [
      {
        url: zhDetailUrl,
        lastModified,
        changeFrequency: "weekly",
        priority: entry.kind === "workflow" ? 0.9 : 0.8,
        alternates: detailAlternates,
      },
      {
        url: enDetailUrl,
        lastModified,
        changeFrequency: "weekly",
        priority: entry.kind === "workflow" ? 0.85 : 0.75,
        alternates: detailAlternates,
      },
    ];

    if (entry.kind === "workflow" && entry.repoSkills.length > 0) {
      const zhSkillsUrl = `${siteUrl}${buildWorkflowSkillsPath("zh", entry.slug)}`;
      const enSkillsUrl = `${siteUrl}${buildWorkflowSkillsPath("en", entry.slug)}`;
      const skillsAlternates = { languages: { zh: zhSkillsUrl, en: enSkillsUrl } };
      baseRoutes.push(
        {
          url: zhSkillsUrl,
          lastModified,
          changeFrequency: "weekly",
          priority: 0.8,
          alternates: skillsAlternates,
        },
        {
          url: enSkillsUrl,
          lastModified,
          changeFrequency: "weekly",
          priority: 0.75,
          alternates: skillsAlternates,
        }
      );
    }

    return baseRoutes;
  });

  return [...staticRoutes, ...detailRoutes];
}

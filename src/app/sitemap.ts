import type { MetadataRoute } from "next";
import { buildEntryDetailPath } from "@/lib/i18n";
import { listCatalogEntries } from "@/lib/repository";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = (
    process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"
  ).replace(/\/$/, "");
  const entries = await listCatalogEntries();
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${siteUrl}/`, lastModified: now, changeFrequency: "daily", priority: 1 },
    { url: `${siteUrl}/en`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
  ];

  const detailRoutes: MetadataRoute.Sitemap = entries.flatMap((entry) => [
    {
      url: `${siteUrl}${buildEntryDetailPath("zh", entry.kind, entry.slug)}`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: entry.kind === "workflow" ? 0.9 : 0.8,
    },
    {
      url: `${siteUrl}${buildEntryDetailPath("en", entry.kind, entry.slug)}`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: entry.kind === "workflow" ? 0.85 : 0.75,
    },
  ]);

  return [...staticRoutes, ...detailRoutes];
}

import { describe, expect, it } from "vitest";
import { loadYamlCatalog } from "@/lib/content-loader";
import { getMessages } from "@/lib/i18n";
import { findCjkPaths } from "@/lib/i18n-integrity";
import { localizeEntry } from "@/lib/localize";
import {
  buildDetailJsonLd,
  buildHomeJsonLd,
  buildSeoAlternates,
  buildWorkflowSkillsJsonLd,
  resolveEntryLastModified,
  serializeJsonLd,
} from "@/lib/seo";

describe("技术 SEO：hreflang 规范、真实 lastmod 与 JSON-LD 结构化数据", () => {
  it("canonical 与 hreflang 统一输出 zh / en / x-default，与 HTTP Link 响应头严格一致", () => {
    const zhAlt = buildSeoAlternates(
      "zh",
      "/workflows/gstack",
      "/en/workflows/gstack",
      "https://spec.dshai.net"
    );
    expect(zhAlt.canonical).toBe("https://spec.dshai.net/workflows/gstack");
    expect(zhAlt.languages).toEqual({
      zh: "https://spec.dshai.net/workflows/gstack",
      en: "https://spec.dshai.net/en/workflows/gstack",
      "x-default": "https://spec.dshai.net/workflows/gstack",
    });

    const enAlt = buildSeoAlternates(
      "en",
      "/",
      "/en",
      "https://spec.dshai.net"
    );
    expect(enAlt.canonical).toBe("https://spec.dshai.net/en");
    expect(enAlt.languages?.["x-default"]).toBe("https://spec.dshai.net/");
  });

  it("优先使用真实上游推送或数据库更新时间，避免 Sitemap lastmod 失真", () => {
    const pushed = resolveEntryLastModified({
      repoPushedAt: "2026-12-08T10:00:00.000Z",
      updatedAt: "2026-12-10T10:00:00.000Z",
      createdAt: "2026-11-01T00:00:00.000Z",
    });
    expect(pushed.toISOString()).toBe("2026-12-08T10:00:00.000Z");

    const updatedOnly = resolveEntryLastModified({
      repoPushedAt: null,
      updatedAt: "2026-12-10T10:00:00.000Z",
    });
    expect(updatedOnly.toISOString()).toBe("2026-12-10T10:00:00.000Z");
  });

  it("首页、详情页与工作流目录页 JSON-LD 合法可解析，且英文视图无汉字泄漏并转义 script 边界符", () => {
    const { entries } = loadYamlCatalog();
    const gstack = entries.find((e) => e.slug === "gstack");
    expect(gstack).toBeDefined();

    const enHome = buildHomeJsonLd(
      "en",
      getMessages("en"),
      entries.slice(0, 5).map((e) => {
        const loc = localizeEntry(e, "en");
        return { slug: loc.slug, kind: loc.kind, name: loc.name };
      }),
      "https://spec.dshai.net"
    );
    expect(findCjkPaths(enHome)).toEqual([]);

    const enGstack = {
      ...localizeEntry(gstack!, "en"),
      repoSkills: [
        {
          skillId: "design-review",
          name: "design-review",
          installs: 780,
          installCmd: "npx skills add garrytan/gstack --skill design-review",
          sourceUrl:
            "https://github.com/garrytan/gstack/blob/main/design-review/SKILL.md",
          descriptionZh: "设计视角审计",
          descriptionEn: "Design-focused QA audit for visual hierarchy.",
        },
      ],
    };

    const enDetail = buildDetailJsonLd(
      "en",
      getMessages("en"),
      enGstack,
      { repoPushedAt: "2026-12-10T00:00:00.000Z" },
      "https://spec.dshai.net"
    );
    expect(findCjkPaths(enDetail)).toEqual([]);

    const enSkillsDir = buildWorkflowSkillsJsonLd(
      "en",
      getMessages("en"),
      enGstack,
      "https://spec.dshai.net"
    );
    expect(findCjkPaths(enSkillsDir)).toEqual([]);

    const serialized = serializeJsonLd({
      name: "Safe </script><script>alert(1)</script>",
    });
    expect(serialized).not.toContain("</script>");
    expect(serialized).toContain("\\u003c/script>");
  });
});

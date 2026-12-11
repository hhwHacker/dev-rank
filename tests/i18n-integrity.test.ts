import { describe, expect, it } from "vitest";
import zhMessages from "../messages/zh.json";
import enMessages from "../messages/en.json";
import { loadYamlCatalog } from "@/lib/content-loader";
import { buildSwitchedPathname, stripLocalePrefix } from "@/lib/i18n";
import {
  auditEntryEnglishCompleteness,
  auditMessagesParity,
  findCjkPaths,
} from "@/lib/i18n-integrity";
import { formatUpdatedLabelEn, localizeEntry } from "@/lib/localize";
import type { CatalogEntry } from "@/lib/types";

describe("多语言完整性与防退化门禁", () => {
  it("messages/zh.json 与 messages/en.json 键结构、占位符 100% 对称且英文无残留汉字", () => {
    const issues = auditMessagesParity(
      zhMessages as Record<string, unknown>,
      enMessages as Record<string, unknown>
    );
    expect(issues).toEqual([]);
  });

  it("全部已发布精编 YAML 均具备完整英文 specPayload 且无残留中文字符", () => {
    const { rawItems } = loadYamlCatalog();
    const published = rawItems.filter((item) => item.status !== "draft");
    expect(published.length).toBeGreaterThanOrEqual(18);

    const allIssues: string[] = [];
    for (const item of published) {
      const issues = auditEntryEnglishCompleteness(item);
      for (const issue of issues) {
        allIssues.push(`[${item.slug}] ${issue}`);
      }
    }
    expect(allIssues).toEqual([]);
  });

  it("英文相对更新时间动态覆盖 1 天、9 天、2 周与 3 个月场景", () => {
    expect(formatUpdatedLabelEn(null, "1 天前更新")).toBe("Updated 1d ago");
    expect(formatUpdatedLabelEn(null, "9 天前更新")).toBe("Updated 9d ago");
    expect(formatUpdatedLabelEn(null, "2 周前更新")).toBe("Updated 2w ago");
    expect(formatUpdatedLabelEn(null, "3 个月前更新")).toBe("Updated 3mo ago");

    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
    expect(formatUpdatedLabelEn(tenDaysAgo, "近期更新")).toBe("Updated 10d ago");
  });

  it("未完成提炼的自动收录条目在英文视图下使用纯英文兜底，不混入中文占位句", () => {
    const autoSample: CatalogEntry = {
      id: "auto-1",
      slug: "sample-auto-mcp",
      kind: "mcp",
      name: "Sample Auto MCP",
      repoKey: "acme/sample-auto-mcp",
      repoUrl: "https://github.com/acme/sample-auto-mcp",
      scenario: "后端工程",
      sourceType: "MCP Registry",
      summaryZh: "自动收录的中文摘要",
      clients: ["Claude Code", "Cursor"],
      commands: { cli: "npx -y @acme/sample-auto-mcp" },
      securityNoteZh: "只读建议",
      overallScore: 76,
      reviewScore: null,
      popularityCount: 820,
      popularityUnit: "stars",
      githubStars: 820,
      delta7d: null,
      trend7d: null,
      sparkline7d: [70, 76],
      status: "active",
      curationTier: "auto",
      isOfficial: false,
      upstreamOrigin: "mcp_registry",
      isNewListing: true,
      updatedLabelZh: "9 天前更新",
      repoCreatedAt: null,
      repoPushedAt: null,
      createdAt: new Date().toISOString(),
      i18n: {
        en: {
          summary: "Auto-indexed MCP server for backend API inspection.",
        },
      },
      detail: {
        verdictZh: "中文兜底说明",
        prosZh: ["中文提效点"],
        pitfallsZh: ["当前为自动同步收录条目"],
        specPayloadZh: {
          kind: "mcp",
          transport: "stdio",
          authType: "按仓库文档配置",
          permissionLevel: "只读",
          capabilities: [{ tool: "inspect", desc: "中文能力说明" }],
          usageExamples: ["中文提问示例"],
        },
        i18n: {},
      },
      pairedSlugs: [],
      relatedWorkflowSlugs: [],
      repoSkills: [],
    };

    const enView = localizeEntry(autoSample, "en");
    expect(enView.updatedLabel).toBe("Updated 9d ago");
    expect(enView.isDetailFallbackToZh).toBe(false);
    expect(
      findCjkPaths({
        summary: enView.summary,
        securityNote: enView.securityNote,
        verdict: enView.verdict,
        pros: enView.pros,
        pitfalls: enView.pitfalls,
        specPayload: enView.specPayload,
      })
    ).toEqual([]);
  });

  it("零请求语言瞬切路径函数能准确去除 /en /zh 前缀并生成规范化目标路径", () => {
    expect(stripLocalePrefix("/")).toBe("/");
    expect(stripLocalePrefix("/en")).toBe("/");
    expect(stripLocalePrefix("/zh")).toBe("/");
    expect(stripLocalePrefix("/en/workflows/gstack/skills")).toBe(
      "/workflows/gstack/skills"
    );
    expect(stripLocalePrefix("/zh/skills/ponytail")).toBe("/skills/ponytail");

    expect(buildSwitchedPathname("/", "en")).toBe("/en");
    expect(buildSwitchedPathname("/en", "zh")).toBe("/");
    expect(buildSwitchedPathname("/workflows/gstack/skills", "en")).toBe(
      "/en/workflows/gstack/skills"
    );
    expect(buildSwitchedPathname("/en/workflows/gstack/skills", "zh")).toBe(
      "/workflows/gstack/skills"
    );
  });
});

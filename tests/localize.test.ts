import { describe, expect, it } from "vitest";
import { buildEntryDetailPath, buildLocalePath, formatMessage } from "@/lib/i18n";
import { localizeEntry } from "@/lib/localize";
import type { CatalogEntry } from "@/lib/types";

const SAMPLE_ENTRY: CatalogEntry = {
  id: "1",
  slug: "context7-mcp",
  kind: "mcp",
  name: "Context7 MCP",
  repoKey: "upstash/context7",
  repoUrl: "https://github.com/upstash/context7",
  scenario: "文档查询",
  sourceType: "官方维护",
  summaryZh: "实时拉取最新版框架文档",
  clients: ["Claude Code", "Cursor"],
  commands: { cli: "claude mcp add context7 -- npx -y @upstash/context7-mcp" },
  securityNoteZh: "只读安全",
  overallScore: 96,
  reviewScore: 9.6,
  popularityCount: 54200,
  popularityUnit: "stars",
  githubStars: 54200,
  delta7d: null,
  trend7d: 18.4,
  sparkline7d: [58, 62, 66, 71, 78, 86, 94],
  status: "active",
  curationTier: "reviewed",
  isOfficial: true,
  upstreamOrigin: "yaml",
  isNewListing: false,
  updatedLabelZh: "2 天前更新",
  repoCreatedAt: null,
  repoPushedAt: null,
  createdAt: null,
  i18n: {
    en: {
      summary: "Fetch up-to-date framework docs directly into agent context.",
    },
  },
  detail: {
    verdictZh: "全栈开发第一必装 MCP",
    prosZh: ["版本精准"],
    pitfallsZh: ["私有库查不到"],
    specPayloadZh: {
      kind: "mcp",
      transport: "stdio",
      authType: "免鉴权",
      permissionLevel: "只读",
      capabilities: [{ tool: "query-docs", desc: "查文档" }],
      usageExamples: ["查 Next.js 16 缓存 API"],
    },
    i18n: {},
  },
  pairedSlugs: [],
  relatedWorkflowSlugs: [],
  repoSkills: [],
};

describe("localize 与 i18n 双语回退逻辑", () => {
  it("中文路径无前缀，英文路径统一带 /en 前缀", () => {
    expect(buildLocalePath("zh", "/")).toBe("/");
    expect(buildLocalePath("en", "/")).toBe("/en");
    expect(buildEntryDetailPath("zh", "workflow", "matt-pocock-skills")).toBe(
      "/workflows/matt-pocock-skills"
    );
    expect(buildEntryDetailPath("en", "mcp", "context7-mcp")).toBe(
      "/en/mcps/context7-mcp"
    );
    expect(formatMessage("共 {count} 条", { count: 16 })).toBe("共 16 条");
  });

  it("英文视图下缺失详情翻译时平滑回退中文并设置回退标记", () => {
    const enView = localizeEntry(SAMPLE_ENTRY, "en");
    expect(enView.summary).toBe(
      "Fetch up-to-date framework docs directly into agent context."
    );
    expect(enView.scenarioLabel).toBe("Docs & Context");
    expect(enView.sourceType).toBe("Official");
    expect(enView.verdict).toBe("全栈开发第一必装 MCP");
    expect(enView.isDetailFallbackToZh).toBe(true);
  });

  it("中文视图直接输出中文内容且不触发回退提示", () => {
    const zhView = localizeEntry(SAMPLE_ENTRY, "zh");
    expect(zhView.summary).toBe("实时拉取最新版框架文档");
    expect(zhView.isDetailFallbackToZh).toBe(false);
  });
});

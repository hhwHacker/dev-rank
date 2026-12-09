import { describe, expect, it } from "vitest";
import {
  contentEntryYamlSchema,
  submissionInputSchema,
} from "@/lib/validators";

describe("validators Zod 契约校验", () => {
  it("拒绝非 https 协议或填充蜜罐字段的轻投稿请求", () => {
    const httpRejected = submissionInputSchema.safeParse({
      kind: "MCP",
      scenario: "文档查询",
      repoUrl: "http://example.com/repo",
      reason: "这是一个测试理由超过六个字",
    });
    expect(httpRejected.success).toBe(false);

    const botRejected = submissionInputSchema.safeParse({
      kind: "Skill",
      scenario: "前端工程",
      repoUrl: "https://github.com/owner/repo",
      reason: "这是一个测试理由超过六个字",
      website: "https://spam.bot",
    });
    expect(botRejected.success).toBe(false);

    const valid = submissionInputSchema.safeParse({
      kind: "Workflow",
      scenario: "全流程研发",
      repoUrl: "https://github.com/mattpocock/skills",
      reason: "非常好用的需求澄清与分阶段交付工作流",
    });
    expect(valid.success).toBe(true);
  });

  it("校验内容 YAML 中条目 kind 与 specPayloadZh.kind 必须一致", () => {
    const mismatch = contentEntryYamlSchema.safeParse({
      slug: "demo-mcp",
      kind: "mcp",
      name: "Demo MCP",
      repoKey: "owner/demo",
      repoUrl: "https://github.com/owner/demo",
      scenario: "文档查询",
      sourceType: "官方维护",
      summaryZh: "摘要",
      clients: ["Claude Code"],
      commands: { cli: "npx demo" },
      securityNoteZh: "安全",
      seedMetrics: { popularityCount: 1000 },
      detail: {
        verdictZh: "总评",
        prosZh: ["优点"],
        pitfallsZh: ["注意点"],
        specPayloadZh: {
          kind: "skill",
          tokenFootprint: "轻量",
          triggerMode: "自动",
          rules: ["规则一"],
          beforeAfter: { before: "前", after: "后" },
        },
      },
    });
    expect(mismatch.success).toBe(false);
  });
});

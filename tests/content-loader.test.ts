import { describe, expect, it } from "vitest";
import { loadYamlCatalog } from "@/lib/content-loader";

describe("content-loader YAML 精选内容完整性校验", () => {
  it("全部精编工作流、MCP 与 Skill 均通过 Zod 与交叉引用校验", () => {
    const { entries } = loadYamlCatalog();
    expect(entries.length).toBeGreaterThanOrEqual(24);
    expect(entries.filter((e) => e.kind === "workflow").length).toBe(6);
    expect(entries.filter((e) => e.kind === "mcp").length).toBe(7);
    expect(entries.filter((e) => e.kind === "skill").length).toBeGreaterThanOrEqual(11);

    for (const entry of entries) {
      expect(entry.overallScore).toBeGreaterThan(0);
      expect(entry.overallScore).toBeLessThanOrEqual(100);
      expect(entry.detail.specPayloadZh.kind).toBe(entry.kind);

      // 回归校验：防止 YAML 中未加引号的 " #" 被误解析为注释而截断提示词引号
      if (entry.detail.specPayloadZh.kind === "workflow") {
        for (const phase of entry.detail.specPayloadZh.phases) {
          if (phase.promptExample.startsWith("「")) {
            expect(phase.promptExample.endsWith("」")).toBe(true);
          }
        }
      }
      if (entry.detail.specPayloadZh.kind === "mcp") {
        for (const ex of entry.detail.specPayloadZh.usageExamples) {
          if (ex.startsWith("「")) {
            expect(ex.endsWith("」")).toBe(true);
          }
        }
      }
    }
  });
});

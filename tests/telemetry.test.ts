import { describe, expect, it } from "vitest";
import { formatDelta7dLabel, formatPopularityDisplay } from "@/lib/localize";
import { formatPopularityCount, isBreakoutProject } from "@/lib/scoring";
import {
  computeNpmWeeklyMetrics,
  computeSkillsShMetrics,
  extractHtmlMetaDescription,
  extractNpmPackageName,
  extractRequestedSkillId,
  extractSkillsShRepoFromCommands,
  parseSkillFrontmatter,
} from "@/lib/telemetry";

describe("telemetry 多源真实下载量与黑马识别模块", () => {
  it("准确从 MCP 安装命令与 JSON 提取 npm 包名，并自动忽略 skills CLI", () => {
    expect(
      extractNpmPackageName({
        cli: "claude mcp add context7 -- npx -y @upstash/context7-mcp",
      })
    ).toBe("@upstash/context7-mcp");

    expect(
      extractNpmPackageName({
        cli: "npx @playwright/mcp@latest",
      })
    ).toBe("@playwright/mcp");

    expect(
      extractNpmPackageName({
        cli: "npx chrome-devtools-mcp@latest",
      })
    ).toBe("chrome-devtools-mcp");

    expect(
      extractNpmPackageName({
        cli: "docker run foo/bar",
        json: '{"mcpServers":{"pg":{"command":"npx","args":["-y","@modelcontextprotocol/server-postgres","postgres://..."]}}}',
      })
    ).toBe("@modelcontextprotocol/server-postgres");

    expect(
      extractNpmPackageName({
        cli: "npx skills add dietrichgebert/ponytail",
      })
    ).toBeNull();
  });

  it("准确提取 --skill 标识并在未指定时回退到 slug", () => {
    expect(
      extractRequestedSkillId(
        { cli: "npx skills add obra/superpowers --skill systematic-debugging" },
        "fallback"
      )
    ).toBe("systematic-debugging");
    expect(
      extractRequestedSkillId(
        { cli: "npx skills add dietrichgebert/ponytail" },
        "ponytail"
      )
    ).toBe("ponytail");
    expect(
      extractSkillsShRepoFromCommands({
        cli: "npx skills add mattpocock/skills",
      })
    ).toBe("mattpocock/skills");
    expect(
      extractSkillsShRepoFromCommands({
        cli: "/add-plugin pstack",
        claude: "npx skills add backnotprop/pstack",
      })
    ).toBe("backnotprop/pstack");
  });

  it("根据 npm 30 天日下载序列计算近 7 天周下载量、周环比增速与折线", () => {
    const days = [
      ...Array.from({ length: 7 }, (_, i) => ({
        day: `2026-11-${String(26 + i).padStart(2, "0")}`,
        downloads: 1000,
      })),
      ...Array.from({ length: 7 }, (_, i) => ({
        day: `2026-12-${String(3 + i).padStart(2, "0")}`,
        downloads: 1250,
      })),
    ];

    const stats = computeNpmWeeklyMetrics("@upstash/context7-mcp", days);
    expect(stats).not.toBeNull();
    expect(stats?.weeklyDownloads).toBe(8750);
    expect(stats?.prevWeeklyDownloads).toBe(7000);
    expect(stats?.delta7d).toBe(1750);
    expect(stats?.trend7d).toBe(25);
    expect(stats?.sparkline7d).toHaveLength(7);

    // 低于 50/周 的冷门包忽略，避免覆盖高星 GitHub 仓库热度
    const tiny = computeNpmWeeklyMetrics(
      "tiny-pkg",
      Array.from({ length: 14 }, (_, i) => ({
        day: `2026-12-${String(i + 1).padStart(2, "0")}`,
        downloads: 3,
      }))
    );
    expect(tiny).toBeNull();
  });

  it("基于 skills.sh 8 周周安装曲线或今日 Hot 飙升精准计算真实增速", () => {
    const steady = computeSkillsShMetrics({
      source: "vercel-labs/agent-browser",
      skillId: "agent-browser",
      name: "agent-browser",
      installs: 200_000,
      weeklyInstalls: [10_000, 12_000, 15_000, 18_000, 20_000, 22_000, 25_000, 40_000],
      isOfficial: true,
    });
    expect(steady.installsCount).toBe(200_000);
    expect(steady.delta7d).toBe(40_000);
    // 40_000 / (200_000 - 40_000) = 25%
    expect(steady.trend7d).toBe(25);
    expect(steady.sparkline7d).toHaveLength(7);

    const hotOnly = computeSkillsShMetrics(
      {
        source: "acme/new-skill",
        skillId: "new-skill",
        name: "new-skill",
        installs: 3_500,
      },
      {
        source: "acme/new-skill",
        skillId: "new-skill",
        name: "new-skill",
        installs: 90,
        installsYesterday: 30,
        change: 60,
      }
    );
    expect(hotOnly.isHotToday).toBe(true);
    expect(hotOnly.delta7d).toBe(60);
    expect(hotOnly.trend7d).toBe(200);
  });

  it("准确识别近 90 天内高热新晋黑马，并按双语口径格式化展示文案", () => {
    const now = new Date("2026-12-11T00:00:00Z");
    expect(isBreakoutProject("2026-11-01T00:00:00Z", 1200, "stars", now)).toBe(
      true
    );
    expect(isBreakoutProject("2025-01-01T00:00:00Z", 50000, "stars", now)).toBe(
      false
    );
    expect(isBreakoutProject("2026-11-20T00:00:00Z", 120, "stars", now)).toBe(
      false
    );

    expect(formatPopularityCount(1_792_293)).toBe("1.79M");
    expect(formatPopularityDisplay(1_792_293, "npm_weekly", "zh")).toBe(
      "1.79M/周 npm"
    );
    expect(formatPopularityDisplay(1_792_293, "npm_weekly", "en")).toBe(
      "1.79M/wk npm"
    );
    expect(formatPopularityDisplay(165_090, "installs", "zh")).toBe(
      "165.1k 安装"
    );
    expect(formatDelta7dLabel(12_400, "installs", "zh")).toBe("+12.4k 安装/7日");
    expect(formatDelta7dLabel(1_800, "stars", "en")).toBe("+1.8k ★/7d");
    expect(formatDelta7dLabel(-500, "npm_weekly", "zh")).toBeNull();
  });

  it("准确解析 SKILL.md YAML frontmatter（单行引号、多行块标量与正文兜底）及 skills.sh meta 描述", () => {
    const quoted = parseSkillFrontmatter(`---
name: gstack
description: "Picks the right gstack skill: planning, review, QA, shipping. (gstack)"
---
# gstack`);
    expect(quoted.name).toBe("gstack");
    expect(quoted.description).toBe(
      "Picks the right gstack skill: planning, review, QA, shipping."
    );

    const multiline = parseSkillFrontmatter(`---
name: Design-Review
description: >-
  Audit live pages for visual hierarchy,
  spacing rhythm, and responsive polish.
---
Body`);
    expect(multiline.name).toBe("design-review");
    expect(multiline.description).toBe(
      "Audit live pages for visual hierarchy, spacing rhythm, and responsive polish."
    );

    const bodyFallback = parseSkillFrontmatter(`# Custom Skill

Automates database migration rollback verification before production deploy.`);
    expect(bodyFallback.description).toBe(
      "Automates database migration rollback verification before production deploy."
    );

    expect(
      extractHtmlMetaDescription(
        '<head><meta name="description" content="Resolve git merge &amp; rebase conflicts safely."></head>'
      )
    ).toBe("Resolve git merge & rebase conflicts safely.");
    expect(
      extractHtmlMetaDescription(
        '<meta name="description" content="Discover and install agent skills for coding agents.">'
      )
    ).toBeUndefined();
  });
});

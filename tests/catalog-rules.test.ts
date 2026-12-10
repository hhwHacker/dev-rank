import { describe, expect, it } from "vitest";
import {
  CATEGORY_QUOTAS,
  generateSafeSlug,
  inferScenario,
  isDeveloperRelevant,
  isOfficialOwner,
  passesAdmissionGate,
  planQuotaReconciliation,
  type DiscoveryCandidate,
  type ExistingCatalogRow,
} from "@/lib/catalog-rules";
import { loadBlocklistConfig, loadSeedConfigs } from "@/lib/content-loader";

function makeCandidate(
  overrides: Partial<DiscoveryCandidate> = {}
): DiscoveryCandidate {
  return {
    kind: "mcp",
    name: "Sample Postgres MCP",
    repoKey: "acme/postgres-mcp",
    repoUrl: "https://github.com/acme/postgres-mcp",
    description: "Read-only PostgreSQL schema inspection and SQL EXPLAIN tool",
    stars: 320,
    commits30d: 14,
    pushedAt: new Date(),
    archived: false,
    fork: false,
    upstreamOrigin: "github",
    ...overrides,
  };
}

describe("catalog-rules 去噪与分级准入规则", () => {
  it("识别官方开发者组织并过滤非开发噪声", () => {
    expect(isOfficialOwner("cloudflare/mcp-server-cloudflare")).toBe(true);
    expect(isOfficialOwner("GoogleChrome/modern-web-guidance")).toBe(true);
    expect(isOfficialOwner("random-user/my-mcp")).toBe(false);

    expect(isDeveloperRelevant("PostgreSQL MCP server for SQL query analysis")).toBe(
      true
    );
    expect(isDeveloperRelevant("US weather forecast and air conditioner prices")).toBe(
      false
    );
    expect(isDeveloperRelevant("小红书爆款营销文案自动生成器")).toBe(false);
  });

  it("自动将开发工具映射至既有 8 大研发场景", () => {
    expect(inferScenario("Neon Serverless Postgres MCP", "mcp")).toBe("数据库");
    expect(inferScenario("Playwright E2E browser testing", "mcp")).toBe("测试与调试");
    expect(inferScenario("React and Tailwind UI skill", "skill")).toBe("前端工程");
    expect(inferScenario("FastAPI and OpenAPI microservice skill", "skill")).toBe(
      "后端工程"
    );
    expect(inferScenario("Kubernetes and Docker container MCP server", "mcp")).toBe(
      "后端工程"
    );
    expect(inferScenario("Firecrawl documentation search MCP server", "mcp")).toBe(
      "文档查询"
    );
    expect(inferScenario("OpenSpec spec-driven agent framework", "workflow")).toBe(
      "全流程研发"
    );
  });

  it("严格执行黑名单、种子直通、官方免 Star 与社区阈值", () => {
    const emptyBlock = { blockedRepoKeys: [], blockedSlugs: [] };

    // 命中黑名单直接拦截
    expect(
      passesAdmissionGate(makeCandidate(), {
        blockedRepoKeys: ["acme/postgres-mcp"],
        blockedSlugs: [],
      }).accepted
    ).toBe(false);

    // 社区 MCP 低于 150 Star 且无高 npm 下载被拦截
    expect(
      passesAdmissionGate(makeCandidate({ stars: 40 }), emptyBlock).accepted
    ).toBe(false);

    // 官方组织即使新仓低 Star 依然放行
    expect(
      passesAdmissionGate(
        makeCandidate({
          repoKey: "cloudflare/new-dev-mcp",
          stars: 20,
        }),
        emptyBlock
      ).accepted
    ).toBe(true);

    // 人工种子清单绕过社区阈值直通
    expect(
      passesAdmissionGate(
        makeCandidate({ stars: 10, isSeed: true }),
        emptyBlock
      ).accepted
    ).toBe(true);

    // 社区工作流要求 Star >= 500
    expect(
      passesAdmissionGate(
        makeCandidate({
          kind: "workflow",
          name: "Spec Driven Flow",
          description: "Spec-driven Claude Code workflow",
          stars: 350,
        }),
        emptyBlock
      ).accepted
    ).toBe(false);
    expect(
      passesAdmissionGate(
        makeCandidate({
          kind: "workflow",
          name: "Spec Driven Flow",
          description: "Spec-driven Claude Code workflow",
          stars: 680,
        }),
        emptyBlock
      ).accepted
    ).toBe(true);
  });

  it("遵守 100/100/30 容量上限、精编永不淘汰、单次 15 条熔断与 >=2 分替换边界", () => {
    expect(CATEGORY_QUOTAS).toEqual({ mcp: 100, skill: 100, workflow: 30 });

    // 构造已满 30 条工作流（4 条 reviewed + 26 条 auto，最低 auto 为 60 分）
    const existing: ExistingCatalogRow[] = [
      ...Array.from({ length: 4 }, (_, i) => ({
        id: `rev-${i}`,
        slug: `rev-wf-${i}`,
        kind: "workflow" as const,
        repoKey: `org/rev-wf-${i}`,
        curationTier: "reviewed" as const,
        status: "active" as const,
        overallScore: 50,
      })),
      ...Array.from({ length: 26 }, (_, i) => ({
        id: `auto-${i}`,
        slug: `auto-wf-${i}`,
        kind: "workflow" as const,
        repoKey: `org/auto-wf-${i}`,
        curationTier: "auto" as const,
        status: "active" as const,
        overallScore: 60 + i * 0.5,
      })),
    ];

    // 仅高出 1.5 分（< 2 分）不应触发替换
    const weakPlan = planQuotaReconciliation(existing, [
      { repoKey: "org/new-weak", kind: "workflow", overallScore: 61.5 },
    ]);
    expect(weakPlan.toUpsert).toHaveLength(0);
    expect(weakPlan.toArchiveIds).toHaveLength(0);

    // 高出 2.5 分（>= 2 分）应顶替最低 auto（auto-0），绝不触碰分数更低的 reviewed
    const strongPlan = planQuotaReconciliation(existing, [
      { repoKey: "org/new-strong", kind: "workflow", overallScore: 62.5 },
      { repoKey: "org/rev-wf-0", kind: "workflow", overallScore: 79 },
    ]);
    expect(strongPlan.toUpsert.map((x) => x.repoKey)).toEqual(["org/new-strong"]);
    expect(strongPlan.toArchiveIds).toEqual(["auto-0"]);

    // 日常增量运行受单次 15 条熔断保护；bootstrap 模式允许一次灌满
    const batch = Array.from({ length: 25 }, (_, i) => ({
      repoKey: `org/skill-${i}`,
      kind: "skill" as const,
      overallScore: 78 - i * 0.1,
    }));
    const incrementalPlan = planQuotaReconciliation([], batch, { bootstrap: false });
    expect(incrementalPlan.toUpsert).toHaveLength(15);
    expect(incrementalPlan.skippedByCap).toBe(10);

    const bootstrapPlan = planQuotaReconciliation([], batch, { bootstrap: true });
    expect(bootstrapPlan.toUpsert).toHaveLength(25);
  });

  it("生成无冲突 slug 并校验仓库 seeds.yaml 与 blocklist.yaml 契约", () => {
    const used = new Set(["context7-mcp"]);
    expect(generateSafeSlug("Context7 MCP", "mcp", used)).toBe("context7-mcp-2");
    expect(loadSeedConfigs().length).toBeGreaterThanOrEqual(20);
    expect(loadBlocklistConfig().blockedRepoKeys.length).toBeGreaterThan(0);
  });
});

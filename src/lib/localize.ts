import { getMessages } from "@/lib/i18n";
import { formatPopularityCount, isBreakoutProject } from "@/lib/scoring";
import type {
  CatalogEntry,
  EntrySpecPayload,
  Locale,
  LocalizedCatalogEntry,
  PopularityUnit,
} from "@/lib/types";

/**
 * 按口径拼接紧凑可读的热度文案（安装量 / npm 周下载 / GitHub Stars）
 */
export function formatPopularityDisplay(
  count: number,
  unit: PopularityUnit,
  locale: Locale
): string {
  const num = formatPopularityCount(count);
  if (unit === "installs") {
    return locale === "en" ? `${num} installs` : `${num} 安装`;
  }
  if (unit === "npm_weekly") {
    return locale === "en" ? `${num}/wk npm` : `${num}/周 npm`;
  }
  return `${num} ★`;
}

/**
 * 格式化近 7 日正向绝对增量标签（如 +12.4k 安装/7日、+1.8k ★/7日）
 */
export function formatDelta7dLabel(
  delta7d: number | null,
  unit: PopularityUnit,
  locale: Locale
): string | null {
  if (delta7d === null || !Number.isFinite(delta7d) || delta7d <= 0) {
    return null;
  }
  const num = formatPopularityCount(delta7d);
  if (unit === "installs") {
    return locale === "en" ? `+${num} / 7d` : `+${num} 安装/7日`;
  }
  if (unit === "npm_weekly") {
    return locale === "en" ? `+${num} npm/7d` : `+${num} npm/7日`;
  }
  return locale === "en" ? `+${num} ★/7d` : `+${num} ★/7日`;
}

const SOURCE_TYPE_EN_MAP: Record<string, string> = {
  官方维护: "Official",
  社区标杆: "Community Standard",
  社区精选: "Community Pick",
  编辑部实测组合: "Editorial Stack",
  开源社区: "Open Source",
  "MCP Registry": "MCP Registry",
  "skills.sh": "skills.sh",
};

/**
 * 动态格式化英文更新时间，彻底避免硬编码字典仅覆盖 1~6 天的问题
 */
export function formatUpdatedLabelEn(
  repoPushedAt: string | null,
  updatedLabelZh: string
): string {
  if (repoPushedAt) {
    const pushedMs = Date.parse(repoPushedAt);
    if (Number.isFinite(pushedMs)) {
      const diffDays = Math.max(
        1,
        Math.round((Date.now() - pushedMs) / (1000 * 60 * 60 * 24))
      );
      if (diffDays <= 14) return `Updated ${diffDays}d ago`;
      if (diffDays <= 60) return `Updated ${Math.round(diffDays / 7)}w ago`;
      return `Updated ${Math.round(diffDays / 30)}mo ago`;
    }
  }

  const dayMatch = updatedLabelZh.match(/(\d+)\s*天前/);
  if (dayMatch) return `Updated ${dayMatch[1]}d ago`;

  const weekMatch = updatedLabelZh.match(/(\d+)\s*周前/);
  if (weekMatch) return `Updated ${weekMatch[1]}w ago`;

  const monthMatch = updatedLabelZh.match(/(\d+)\s*个月前/);
  if (monthMatch) return `Updated ${monthMatch[1]}mo ago`;

  return "Recently updated";
}

/**
 * 为尚未完成 Gemini 提炼的自动收录条目生成纯英文结构化兜底，防止英文视图混入中文占位句
 */
function buildAutoEnglishSpecFallback(entry: CatalogEntry): EntrySpecPayload {
  const repoLeaf = entry.repoKey.split("/")[1] ?? entry.slug;
  if (entry.kind === "mcp") {
    return {
      kind: "mcp",
      transport:
        entry.detail.specPayloadZh.kind === "mcp" &&
        /^[A-Za-z0-9\s/().-]+$/.test(entry.detail.specPayloadZh.transport)
          ? entry.detail.specPayloadZh.transport
          : "stdio / HTTP",
      authType: "Refer to upstream repository docs",
      permissionLevel: "Start with read-only or least-privilege credentials",
      capabilities: [
        {
          tool: repoLeaf,
          desc: "Upstream tool definitions are being distilled from repository documentation. Open the source repo for full schema details.",
        },
      ],
      usageExamples: [
        `Connect ${entry.name} via MCP and inspect its available tools on a non-production project first.`,
      ],
    };
  }

  if (entry.kind === "skill") {
    return {
      kind: "skill",
      tokenFootprint: "Lightweight (loaded on demand)",
      triggerMode: "Triggered by matching engineering tasks or explicit command",
      rules: [
        "Detailed SKILL.md rules are queued for automated distillation; inspect the upstream repository for full prompt instructions.",
      ],
      beforeAfter: {
        before:
          "Without this skill, the AI coding assistant relies on generic defaults without repository-specific workflow guardrails.",
        after:
          "With this skill installed, the assistant follows the upstream SKILL.md conventions directly inside supported coding clients.",
      },
    };
  }

  return {
    kind: "workflow",
    includedCount: "Multi-step workflow",
    audience: "Software engineering teams adopting agentic workflows",
    adoptionCost: "Medium (follow upstream quickstart)",
    stepChain: ["Plan", "Implement", "Verify"],
    philosophy:
      entry.i18n.en?.summary ??
      "Structured multi-step AI engineering workflow indexed from open-source repositories.",
    whenToUse: [
      "Repeatable engineering tasks that benefit from structured multi-step agent execution",
    ],
    whenNotToUse: [
      "One-line typo fixes or urgent hotfixes that need immediate manual edits",
    ],
    phases: [
      {
        step: "01",
        name: "Setup & Context Sync",
        trigger: "Before starting feature work",
        goal: "Install the upstream workflow definitions and align project context.",
        promptExample: `Follow the ${entry.name} workflow instructions in this repository to plan our next change.`,
        branchNote: "Proceed to implementation once the plan is reviewed.",
        installCmd: entry.commands.cli,
        linkedSlugs: [],
        pitfall:
          "Review upstream repository docs and verify commands before enabling across a team.",
      },
      {
        step: "02",
        name: "Execute & Verify",
        trigger: "During implementation and pre-merge checks",
        goal: "Run structured coding and verification steps defined by the workflow.",
        promptExample: "Run verification checks and summarize all modified files before finishing.",
        branchNote: "Loop back to planning if requirements or constraints change.",
        installCmd: entry.commands.cli,
        linkedSlugs: [],
        pitfall: "Keep changes scoped so diffs stay easy to audit.",
      },
    ],
    glossary: [
      {
        term: entry.name,
        desc: "Auto-indexed developer workflow pending full editorial review.",
      },
    ],
  };
}

/**
 * 将数据库/YAML 条目按目标语言映射为页面可直接消费的视图对象
 * 关键设计：英文视图下优先消费完整英文结构化内容；自动收录未提炼条目使用纯英文兜底，避免混入中文占位句
 */
export function localizeEntry(
  entry: CatalogEntry,
  locale: Locale
): LocalizedCatalogEntry {
  const messages = getMessages(locale);
  const scenarioMap = messages.scenarios as Record<string, string>;
  const scenarioLabel = scenarioMap[entry.scenario] ?? entry.scenario;

  const popularityLabel = formatPopularityCount(entry.popularityCount);
  const popularityDisplay = formatPopularityDisplay(
    entry.popularityCount,
    entry.popularityUnit,
    locale
  );
  const githubStarsLabel =
    entry.githubStars !== null && entry.githubStars > 0
      ? `${formatPopularityCount(entry.githubStars)} ★`
      : null;
  const delta7dLabel = formatDelta7dLabel(
    entry.delta7d,
    entry.popularityUnit,
    locale
  );
  const isBreakout = isBreakoutProject(
    entry.repoCreatedAt,
    entry.popularityCount,
    entry.popularityUnit
  );

  if (locale === "zh") {
    return {
      id: entry.id,
      slug: entry.slug,
      kind: entry.kind,
      name: entry.name,
      repoKey: entry.repoKey,
      repoUrl: entry.repoUrl,
      scenario: entry.scenario,
      scenarioLabel,
      sourceType: entry.sourceType,
      summary: entry.summaryZh,
      clients: entry.clients,
      commands: entry.commands,
      securityNote: entry.securityNoteZh,
      overallScore: entry.overallScore,
      reviewScore: entry.reviewScore,
      popularityCount: entry.popularityCount,
      popularityUnit: entry.popularityUnit,
      popularityLabel,
      popularityDisplay,
      githubStars: entry.githubStars,
      githubStarsLabel,
      delta7d: entry.delta7d,
      delta7dLabel,
      trend7d: entry.trend7d,
      sparkline7d: entry.sparkline7d,
      status: entry.status,
      curationTier: entry.curationTier,
      isOfficial: entry.isOfficial,
      upstreamOrigin: entry.upstreamOrigin,
      isNewListing: entry.isNewListing,
      isBreakout,
      repoCreatedAt: entry.repoCreatedAt,
      updatedLabel: entry.updatedLabelZh,
      verdict: entry.detail.verdictZh,
      pros: entry.detail.prosZh,
      pitfalls: entry.detail.pitfallsZh,
      specPayload: entry.detail.specPayloadZh,
      pairedSlugs: entry.pairedSlugs,
      relatedWorkflowSlugs: entry.relatedWorkflowSlugs,
      repoSkills: entry.repoSkills,
      isDetailFallbackToZh: false,
    };
  }

  const enMain = entry.i18n.en;
  const enDetail = entry.detail.i18n.en;

  const hasFullEnDetail = Boolean(
    enDetail?.verdict &&
      enDetail?.pros?.length &&
      enDetail?.pitfalls?.length &&
      enDetail?.specPayload
  );

  const isUnenrichedAuto = entry.curationTier === "auto" && !hasFullEnDetail;
  const fallbackAutoPros = [
    entry.isOfficial
      ? "Maintained by the official platform team with reliable release cadence."
      : "High open-source community traction tailored to software engineering workflows.",
  ];
  const fallbackAutoPitfalls = [
    "Auto-indexed listing pending hands-on editorial testing. Share production notes via Submit Pick.",
  ];

  return {
    id: entry.id,
    slug: entry.slug,
    kind: entry.kind,
    name: enMain?.name ?? entry.name,
    repoKey: entry.repoKey,
    repoUrl: entry.repoUrl,
    scenario: entry.scenario,
    scenarioLabel,
    sourceType:
      enMain?.sourceType ?? SOURCE_TYPE_EN_MAP[entry.sourceType] ?? entry.sourceType,
    summary: enMain?.summary ?? entry.summaryZh,
    clients: entry.clients,
    commands: entry.commands,
    securityNote:
      enMain?.securityNote ??
      (isUnenrichedAuto
        ? "Inspect the upstream repository and verify permissions before enabling in production workspaces."
        : entry.securityNoteZh),
    overallScore: entry.overallScore,
    reviewScore: entry.reviewScore,
    popularityCount: entry.popularityCount,
    popularityUnit: entry.popularityUnit,
    popularityLabel,
    popularityDisplay,
    githubStars: entry.githubStars,
    githubStarsLabel,
    delta7d: entry.delta7d,
    delta7dLabel,
    trend7d: entry.trend7d,
    sparkline7d: entry.sparkline7d,
    status: entry.status,
    curationTier: entry.curationTier,
    isOfficial: entry.isOfficial,
    upstreamOrigin: entry.upstreamOrigin,
    isNewListing: entry.isNewListing,
    isBreakout,
    repoCreatedAt: entry.repoCreatedAt,
    updatedLabel: formatUpdatedLabelEn(entry.repoPushedAt, entry.updatedLabelZh),
    verdict:
      enDetail?.verdict ??
      (isUnenrichedAuto
        ? enMain?.summary ?? entry.detail.verdictZh
        : entry.detail.verdictZh),
    pros:
      enDetail?.pros?.length
        ? enDetail.pros
        : isUnenrichedAuto
          ? fallbackAutoPros
          : entry.detail.prosZh,
    pitfalls:
      enDetail?.pitfalls?.length
        ? enDetail.pitfalls
        : isUnenrichedAuto
          ? fallbackAutoPitfalls
          : entry.detail.pitfallsZh,
    specPayload:
      enDetail?.specPayload ??
      (isUnenrichedAuto
        ? buildAutoEnglishSpecFallback(entry)
        : entry.detail.specPayloadZh),
    pairedSlugs: entry.pairedSlugs,
    relatedWorkflowSlugs: entry.relatedWorkflowSlugs,
    repoSkills: entry.repoSkills,
    isDetailFallbackToZh: !hasFullEnDetail && !isUnenrichedAuto,
  };
}

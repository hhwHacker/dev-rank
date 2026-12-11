// NOTE: 核心领域类型定义，供数据库层、YAML 内容同步与前后端页面共享

export type Locale = "zh" | "en";

export type EntryKind = "workflow" | "mcp" | "skill";

export type EntryStatus = "active" | "archived" | "draft";

export type CurationTier = "reviewed" | "auto";

export type PopularityUnit = "installs" | "npm_weekly" | "stars";

export type UpstreamOrigin =
  | "yaml"
  | "mcp_registry"
  | "github"
  | "skills_sh"
  | "seed";

export type RelationType = "workflow_step_tool" | "paired_with";

export type ReviewStatus = "pending" | "accepted" | "rejected";

export type SyncRunStatus = "success" | "partial" | "failed";

export interface EntryCommands {
  cli: string;
  cursor?: string;
  claude?: string;
  json?: string;
}

export interface RepoSkillItem {
  skillId: string;
  name: string;
  installs: number;
  installCmd: string;
  // 原文件直链（优先精确到 GitHub 对应 SKILL.md，若已更名归档则回退至 skills.sh 详情页）
  sourceUrl?: string;
  // skills.sh 专属详情页直链（始终可用）
  skillsShUrl?: string;
  // 中文一句作用备注（简体中文）
  descriptionZh?: string;
  // 英文一句作用备注（纯英文）
  descriptionEn?: string;
}

export interface WorkflowPhase {
  step: string;
  name: string;
  trigger: string;
  goal: string;
  promptExample: string;
  branchNote: string;
  installCmd: string;
  linkedSlugs: string[];
  pitfall: string;
}

export interface GlossaryItem {
  term: string;
  desc: string;
}

export interface WorkflowSpecPayload {
  kind: "workflow";
  includedCount: string;
  audience: string;
  adoptionCost: string;
  stepChain: string[];
  philosophy: string;
  whenToUse: string[];
  whenNotToUse: string[];
  phases: WorkflowPhase[];
  glossary: GlossaryItem[];
}

export interface McpCapability {
  tool: string;
  desc: string;
}

export interface McpSpecPayload {
  kind: "mcp";
  transport: string;
  authType: string;
  permissionLevel: string;
  capabilities: McpCapability[];
  usageExamples: string[];
}

export type SkillBeforeAfterVisualKind = "code" | "terminal" | "ui-layout";

export interface SkillBeforeAfter {
  before: string;
  after: string;
  // 同一对照实验使用的真实 Prompt（用户可一键复制试跑）
  prompt?: string;
  // 一句话核心收益标签（置顶高亮）
  impactSummary?: string;
  // 真实产出展示形式：精简代码 Diff / 终端验证日志 / 迷你界面骨架示意
  visualKind?: SkillBeforeAfterVisualKind;
  beforeSnippet?: string;
  afterSnippet?: string;
  beforePoints?: string[];
  afterPoints?: string[];
}

export interface SkillSpecPayload {
  kind: "skill";
  tokenFootprint: string;
  triggerMode: string;
  rules: string[];
  beforeAfter: SkillBeforeAfter;
}

export type EntrySpecPayload =
  | WorkflowSpecPayload
  | McpSpecPayload
  | SkillSpecPayload;

export interface EntryI18nFields {
  name?: string;
  summary?: string;
  securityNote?: string;
  sourceType?: string;
}

export interface EntryDetailI18nFields {
  verdict?: string;
  pros?: string[];
  pitfalls?: string[];
  specPayload?: EntrySpecPayload;
  // 中文源内容指纹，用于 content:translate 增量检测是否需要重译
  sourceHash?: string;
  // 人工精校锁：设为 true 后增量翻译脚本将跳过覆盖本条目英文内容
  manualLocked?: boolean;
}

export interface CatalogEntry {
  id: string;
  slug: string;
  kind: EntryKind;
  name: string;
  repoKey: string;
  repoUrl: string;
  scenario: string;
  sourceType: string;
  summaryZh: string;
  clients: string[];
  commands: EntryCommands;
  securityNoteZh: string;
  overallScore: number;
  reviewScore: number | null;
  popularityCount: number;
  popularityUnit: PopularityUnit;
  githubStars: number | null;
  delta7d: number | null;
  trend7d: number | null;
  sparkline7d: number[];
  status: EntryStatus;
  curationTier: CurationTier;
  isOfficial: boolean;
  upstreamOrigin: UpstreamOrigin;
  isNewListing: boolean;
  i18n: { en?: EntryI18nFields };
  updatedLabelZh: string;
  repoCreatedAt: string | null;
  repoPushedAt: string | null;
  createdAt: string | null;
  updatedAt?: string | null;
  detail: {
    verdictZh: string;
    prosZh: string[];
    pitfallsZh: string[];
    specPayloadZh: EntrySpecPayload;
    i18n: { en?: EntryDetailI18nFields };
  };
  pairedSlugs: string[];
  relatedWorkflowSlugs: string[];
  repoSkills: RepoSkillItem[];
}

export interface LocalizedCatalogEntry {
  id: string;
  slug: string;
  kind: EntryKind;
  name: string;
  repoKey: string;
  repoUrl: string;
  scenario: string;
  scenarioLabel: string;
  sourceType: string;
  summary: string;
  clients: string[];
  commands: EntryCommands;
  securityNote: string;
  overallScore: number;
  reviewScore: number | null;
  popularityCount: number;
  popularityUnit: PopularityUnit;
  popularityLabel: string;
  popularityDisplay: string;
  githubStars: number | null;
  githubStarsLabel: string | null;
  delta7d: number | null;
  delta7dLabel: string | null;
  trend7d: number | null;
  sparkline7d: number[];
  status: EntryStatus;
  curationTier: CurationTier;
  isOfficial: boolean;
  upstreamOrigin: UpstreamOrigin;
  isNewListing: boolean;
  isBreakout: boolean;
  repoCreatedAt: string | null;
  updatedLabel: string;
  verdict: string;
  pros: string[];
  pitfalls: string[];
  specPayload: EntrySpecPayload;
  pairedSlugs: string[];
  relatedWorkflowSlugs: string[];
  repoSkills: RepoSkillItem[];
  isDetailFallbackToZh: boolean;
}

export interface WorkflowCardSummary {
  includedCount: string;
  audience: string;
  stepChain: string[];
  cliCommand: string;
}

/**
 * 首页榜单轻量投影类型：仅包含表格与工作流卡片展示所需字段，避免把 196 条的详情长文传到首页 RSC 载荷
 */
export interface LeaderboardEntryItem {
  slug: string;
  kind: EntryKind;
  name: string;
  repoKey: string;
  scenario: string;
  scenarioLabel: string;
  sourceType: string;
  summary: string;
  overallScore: number;
  reviewScore: number | null;
  popularityCount: number;
  popularityUnit: PopularityUnit;
  popularityLabel: string;
  popularityDisplay: string;
  githubStars: number | null;
  githubStarsLabel: string | null;
  delta7d: number | null;
  delta7dLabel: string | null;
  trend7d: number | null;
  sparkline7d: number[];
  status: EntryStatus;
  curationTier: CurationTier;
  isOfficial: boolean;
  isNewListing: boolean;
  isBreakout: boolean;
  repoCreatedAt: string | null;
  workflowCard?: WorkflowCardSummary;
}

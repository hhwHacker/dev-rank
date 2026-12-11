import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type {
  EntryCommands,
  EntryDetailI18nFields,
  EntryI18nFields,
  EntrySpecPayload,
  RepoSkillItem,
} from "@/lib/types";

// NOTE: 枚举类型集中在数据库层，确保 workflow / mcp / skill 一级分类与状态值严格受约束
export const entryKindEnum = pgEnum("entry_kind", ["workflow", "mcp", "skill"]);

export const entryStatusEnum = pgEnum("entry_status", [
  "active",
  "archived",
  "draft",
]);

export const relationTypeEnum = pgEnum("relation_type", [
  "workflow_step_tool",
  "paired_with",
]);

export const reviewStatusEnum = pgEnum("review_status", [
  "pending",
  "accepted",
  "rejected",
]);

export const syncRunStatusEnum = pgEnum("sync_run_status", [
  "success",
  "partial",
  "failed",
]);

/**
 * 核心条目主表：统一承载工作流、MCP 与 Skill 榜单列表所需的热字段
 */
export const entries = pgTable(
  "entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: text("slug").notNull(),
    kind: entryKindEnum("kind").notNull(),
    name: text("name").notNull(),
    // 标准化小写 owner/repo，作为自动抓取与内容同步的跨源去重键
    repoKey: text("repo_key").notNull(),
    repoUrl: text("repo_url").notNull(),
    scenario: text("scenario").notNull(),
    sourceType: text("source_type").notNull(),
    summaryZh: text("summary_zh").notNull(),
    clients: jsonb("clients").$type<string[]>().notNull(),
    commands: jsonb("commands").$type<EntryCommands>().notNull(),
    securityNoteZh: text("security_note_zh").notNull(),
    overallScore: numeric("overall_score", { precision: 5, scale: 2 }).notNull(),
    reviewScore: numeric("review_score", { precision: 3, scale: 1 }),
    popularityCount: integer("popularity_count").notNull().default(0),
    // 主热度指标口径：skills.sh 累计安装量 / npm 近 7 日下载量 / GitHub Stars
    popularityUnit: text("popularity_unit").notNull().default("stars"),
    // 独立存储 GitHub Stars，避免安装量/下载量与 Star 混写覆盖导致增速冻结
    githubStars: integer("github_stars"),
    // 近 7 日主热度绝对增量（如周新增安装量、npm 周下载变化量或 7 日新增 Star）
    delta7d: integer("delta_7d"),
    trend7d: numeric("trend_7d", { precision: 6, scale: 2 }),
    sparkline7d: jsonb("sparkline_7d").$type<number[]>().notNull().default([]),
    status: entryStatusEnum("status").notNull().default("active"),
    // NOTE: reviewed 为人工精编（永不被自动脚本覆盖/淘汰），auto 为规则引擎自动扩库（封顶 80 分）
    curationTier: text("curation_tier").notNull().default("reviewed"),
    isOfficial: boolean("is_official").notNull().default(false),
    upstreamOrigin: text("upstream_origin").notNull().default("yaml"),
    // 英文扩展字段，缺失时前端自动优雅回退至中文内容
    i18n: jsonb("i18n")
      .$type<{ en?: EntryI18nFields }>()
      .notNull()
      .default({}),
    // 工作流仓库包含的完整 Skill 清单（由 metrics:sync 自动从 skills.sh 同步，零手工维护）
    repoSkills: jsonb("repo_skills")
      .$type<RepoSkillItem[]>()
      .notNull()
      .default([]),
    repoCreatedAt: timestamp("repo_created_at", { withTimezone: true }),
    repoPushedAt: timestamp("repo_pushed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("entries_slug_uidx").on(table.slug),
    uniqueIndex("entries_repo_key_uidx").on(table.repoKey),
    index("entries_kind_status_score_idx").on(
      table.kind,
      table.status,
      table.overallScore
    ),
    index("entries_scenario_idx").on(table.scenario),
  ]
);

/**
 * 1:1 差异化详情表：通过结构化 JSONB 承载三类不同详情页，避免主表出现大量稀疏空列
 */
export const entryDetails = pgTable("entry_details", {
  entryId: uuid("entry_id")
    .primaryKey()
    .references(() => entries.id, { onDelete: "cascade" }),
  verdictZh: text("verdict_zh").notNull(),
  prosZh: jsonb("pros_zh").$type<string[]>().notNull(),
  pitfallsZh: jsonb("pitfalls_zh").$type<string[]>().notNull(),
  specPayloadZh: jsonb("spec_payload_zh").$type<EntrySpecPayload>().notNull(),
  i18n: jsonb("i18n")
    .$type<{ en?: EntryDetailI18nFields }>()
    .notNull()
    .default({}),
  // 记录自动收录条目已完成上游文档抓取与双语结构化提炼的时间，避免重复调用模型
  aiEnrichedAt: timestamp("ai_enriched_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/**
 * 条目关联表：描述工作流某步骤配套工具，以及单品之间的互补搭配
 */
export const entryRelations = pgTable(
  "entry_relations",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    sourceEntryId: uuid("source_entry_id")
      .notNull()
      .references(() => entries.id, { onDelete: "cascade" }),
    targetEntryId: uuid("target_entry_id")
      .notNull()
      .references(() => entries.id, { onDelete: "cascade" }),
    relationType: relationTypeEnum("relation_type").notNull(),
    // 仅 workflow_step_tool 时填充步骤号（如 "01"）；普通搭配为空串便于联合唯一约束生效
    stepCode: text("step_code").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (table) => [
    uniqueIndex("entry_relations_unique_uidx").on(
      table.sourceEntryId,
      table.targetEntryId,
      table.relationType,
      table.stepCode
    ),
    index("entry_relations_target_idx").on(table.targetEntryId),
  ]
);

/**
 * 每日热度快照表：按 (entry_id, snapshot_date) 唯一约束，保证定时同步幂等重跑
 */
export const metricSnapshots = pgTable(
  "metric_snapshots",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    entryId: uuid("entry_id")
      .notNull()
      .references(() => entries.id, { onDelete: "cascade" }),
    snapshotDate: date("snapshot_date").notNull(),
    githubStars: integer("github_stars"),
    installsCount: integer("installs_count"),
    commits30d: integer("commits_30d"),
    rawPopularity: integer("raw_popularity").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("metric_snapshots_entry_date_uidx").on(
      table.entryId,
      table.snapshotDate
    ),
    index("metric_snapshots_date_idx").on(table.snapshotDate),
  ]
);

/**
 * 免登录轻投稿表：只存脱敏 IP 哈希用于限流，不采集个人隐私信息
 */
export const submissions = pgTable(
  "submissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    kind: text("kind").notNull(),
    scenario: text("scenario").notNull(),
    repoUrl: text("repo_url").notNull(),
    reason: text("reason").notNull(),
    submitterIpHash: text("submitter_ip_hash").notNull(),
    reviewStatus: reviewStatusEnum("review_status")
      .notNull()
      .default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("submissions_ip_created_idx").on(
      table.submitterIpHash,
      table.createdAt
    ),
    index("submissions_status_idx").on(table.reviewStatus),
  ]
);

/**
 * 同步任务审计日志表：记录 Railway Cron 或内容同步的执行状态与异常摘要
 */
export const syncRuns = pgTable(
  "sync_runs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    source: text("source").notNull(),
    status: syncRunStatusEnum("status").notNull(),
    updatedCount: integer("updated_count").notNull().default(0),
    errorSummary: jsonb("error_summary")
      .$type<Array<{ target: string; message: string }>>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [index("sync_runs_source_started_idx").on(table.source, table.startedAt)]
);

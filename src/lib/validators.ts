import { z } from "zod";

const httpsUrlSchema = z
  .string()
  .trim()
  .url("请输入合法的链接地址")
  .refine((val) => {
    try {
      return new URL(val).protocol === "https:";
    } catch {
      return false;
    }
  }, "仅支持 https:// 开头的公开仓库链接");

const commandsSchema = z.object({
  cli: z.string().min(1),
  cursor: z.string().optional(),
  claude: z.string().optional(),
  json: z.string().optional(),
});

const workflowPhaseSchema = z.object({
  step: z.string().min(1),
  name: z.string().min(1),
  trigger: z.string().min(1),
  goal: z.string().min(1),
  promptExample: z.string().min(1),
  branchNote: z.string().min(1),
  installCmd: z.string().min(1),
  linkedSlugs: z.array(z.string()).default([]),
  pitfall: z.string().min(1),
});

const glossaryItemSchema = z.object({
  term: z.string().min(1),
  desc: z.string().min(1),
});

export const workflowSpecPayloadSchema = z.object({
  kind: z.literal("workflow"),
  includedCount: z.string().min(1),
  audience: z.string().min(1),
  adoptionCost: z.string().min(1),
  stepChain: z.array(z.string().min(1)).min(2),
  philosophy: z.string().min(1),
  whenToUse: z.array(z.string().min(1)).min(1),
  whenNotToUse: z.array(z.string().min(1)).min(1),
  phases: z.array(workflowPhaseSchema).min(2),
  glossary: z.array(glossaryItemSchema).min(1),
});

export const mcpSpecPayloadSchema = z.object({
  kind: z.literal("mcp"),
  transport: z.string().min(1),
  authType: z.string().min(1),
  permissionLevel: z.string().min(1),
  capabilities: z
    .array(
      z.object({
        tool: z.string().min(1),
        desc: z.string().min(1),
      })
    )
    .min(1),
  usageExamples: z.array(z.string().min(1)).min(1),
});

export const skillSpecPayloadSchema = z.object({
  kind: z.literal("skill"),
  tokenFootprint: z.string().min(1),
  triggerMode: z.string().min(1),
  rules: z.array(z.string().min(1)).min(1),
  beforeAfter: z.object({
    before: z.string().min(1),
    after: z.string().min(1),
    prompt: z.string().min(1).optional(),
    impactSummary: z.string().min(1).optional(),
    visualKind: z.enum(["code", "terminal", "ui-layout"]).optional(),
    beforeSnippet: z.string().min(1).optional(),
    afterSnippet: z.string().min(1).optional(),
    beforePoints: z.array(z.string().min(1)).optional(),
    afterPoints: z.array(z.string().min(1)).optional(),
  }),
});

export const entrySpecPayloadSchema = z.discriminatedUnion("kind", [
  workflowSpecPayloadSchema,
  mcpSpecPayloadSchema,
  skillSpecPayloadSchema,
]);

const entryI18nEnSchema = z
  .object({
    name: z.string().min(1).optional(),
    summary: z.string().min(1).optional(),
    securityNote: z.string().min(1).optional(),
    sourceType: z.string().min(1).optional(),
  })
  .optional();

const entryDetailI18nEnSchema = z
  .object({
    verdict: z.string().min(1).optional(),
    pros: z.array(z.string().min(1)).optional(),
    pitfalls: z.array(z.string().min(1)).optional(),
    specPayload: entrySpecPayloadSchema.optional(),
    sourceHash: z.string().min(6).max(64).optional(),
    manualLocked: z.boolean().optional(),
  })
  .optional();

/**
 * 仓库内 content/{workflows,mcps,skills}/*.yaml 文件的严格校验契约
 */
export const contentEntryYamlSchema = z
  .object({
    slug: z
      .string()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "slug 必须为 kebab-case 格式"),
    kind: z.enum(["workflow", "mcp", "skill"]),
    name: z.string().min(1),
    repoKey: z.string().min(3),
    repoUrl: httpsUrlSchema,
    scenario: z.string().min(1),
    sourceType: z.string().min(1),
    summaryZh: z.string().min(1),
    clients: z.array(z.string().min(1)).min(1),
    commands: commandsSchema,
    securityNoteZh: z.string().min(1),
    reviewScore: z.number().min(0).max(10).nullable().optional(),
    // 初始种子热度指标，用于首次入库与本地无数据库回退；正式同步后由 Cron 快照覆盖
    seedMetrics: z.object({
      popularityCount: z.number().int().nonnegative(),
      commits30d: z.number().int().nonnegative().default(12),
      trend7d: z.number().nullable().default(null),
      sparkline7d: z.array(z.number()).default([]),
      updatedLabelZh: z.string().default("近期更新"),
    }),
    status: z.enum(["active", "archived", "draft"]).default("active"),
    pairedSlugs: z.array(z.string()).default([]),
    relatedWorkflowSlugs: z.array(z.string()).default([]),
    detail: z.object({
      verdictZh: z.string().min(1),
      prosZh: z.array(z.string().min(1)).min(1),
      pitfallsZh: z.array(z.string().min(1)).min(1),
      specPayloadZh: entrySpecPayloadSchema,
      i18n: z
        .object({
          en: entryDetailI18nEnSchema,
        })
        .default({}),
    }),
    i18n: z
      .object({
        en: entryI18nEnSchema,
      })
      .default({}),
  })
  .superRefine((data, ctx) => {
    if (data.detail.specPayloadZh.kind !== data.kind) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `detail.specPayloadZh.kind (${data.detail.specPayloadZh.kind}) 与条目 kind (${data.kind}) 不一致`,
        path: ["detail", "specPayloadZh", "kind"],
      });
    }
    const enSpec = data.detail.i18n.en?.specPayload;
    if (enSpec && enSpec.kind !== data.kind) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `detail.i18n.en.specPayload.kind 与条目 kind 不一致`,
        path: ["detail", "i18n", "en", "specPayload", "kind"],
      });
    }
  });

export type ContentEntryYaml = z.infer<typeof contentEntryYamlSchema>;

/**
 * 免登录轻投稿接口 POST /api/submissions 的入参校验
 */
export const submissionInputSchema = z.object({
  kind: z.enum(["Workflow", "Skill", "MCP", "纠错"]),
  scenario: z.string().trim().min(1).max(40),
  repoUrl: httpsUrlSchema.refine((val) => val.length <= 300, "链接长度不能超过 300 字符"),
  reason: z
    .string()
    .trim()
    .min(6, "请至少填写 6 个字的使用感受或避坑说明")
    .max(1000, "说明长度不能超过 1000 字符"),
  // 隐藏蜜罐字段：正常用户留空，若被机器人自动填充则直接静默拒绝
  website: z.string().max(0).optional().default(""),
});

export type SubmissionInput = z.infer<typeof submissionInputSchema>;

/**
 * 人工快速直通种子清单 content/seeds.yaml 校验契约
 */
export const seedEntrySchema = z.object({
  repoUrl: httpsUrlSchema,
  kind: z.enum(["workflow", "mcp", "skill"]),
  slug: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .optional(),
  name: z.string().min(1).optional(),
  scenario: z.string().min(1).optional(),
  installCmd: z.string().min(1).optional(),
  summaryZh: z.string().min(1).optional(),
  clients: z.array(z.string().min(1)).optional(),
});

export const seedsFileSchema = z.object({
  seeds: z.array(seedEntrySchema).default([]),
});

export type SeedEntryConfig = z.infer<typeof seedEntrySchema>;

/**
 * 永久屏蔽黑名单 content/blocklist.yaml 校验契约
 */
export const blocklistFileSchema = z.object({
  blockedRepoKeys: z.array(z.string().min(1)).default([]),
  blockedSlugs: z.array(z.string().min(1)).default([]),
});

export type BlocklistConfig = z.infer<typeof blocklistFileSchema>;

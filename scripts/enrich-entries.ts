import { GoogleGenAI } from "@google/genai";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { closeDbPool, getDb } from "../src/db";
import { entries, entryDetails, syncRuns } from "../src/db/schema";
import { findCjkPaths } from "../src/lib/i18n-integrity";
import { normalizeRepoKey } from "../src/lib/scoring";
import type {
  EntryCommands,
  EntryKind,
  EntrySpecPayload,
  RepoSkillItem,
  SkillBeforeAfter,
  SkillSpecPayload,
} from "../src/lib/types";
import {
  mcpSpecPayloadSchema,
  skillSpecPayloadSchema,
  workflowSpecPayloadSchema,
} from "../src/lib/validators";

// NOTE: 遵循 gemini-api-dev 规范，使用最新低成本高吞吐模型 gemini-3.5-flash-lite 与 Interactions API
const ENRICH_MODEL = process.env.GEMINI_ENRICH_MODEL?.trim() || "gemini-3.5-flash-lite";
const DEFAULT_BATCH_LIMIT = 40;
const MAX_DOC_CHARS = 8500;
const CONCURRENCY = 2;

interface UpstreamDocsBundle {
  ownerRepo: string;
  description: string;
  topics: string[];
  language: string;
  license: string;
  readme: string;
  skillDoc: string;
}

export interface EnrichRunSummary {
  status: "success" | "partial" | "failed";
  queuedCount: number;
  enrichedCount: number;
  skippedCount: number;
  errors: Array<{ target: string; message: string }>;
}

const baseEnrichOutputSchema = z.object({
  summaryZh: z.string().min(8).max(240),
  summaryEn: z.string().min(12).max(280),
  verdictZh: z.string().min(16).max(600),
  verdictEn: z.string().min(20).max(700),
  prosZh: z.array(z.string().min(4)).min(2).max(5),
  prosEn: z.array(z.string().min(6)).min(2).max(5),
  pitfallsZh: z.array(z.string().min(4)).min(1).max(4),
  pitfallsEn: z.array(z.string().min(6)).min(1).max(4),
  securityNoteZh: z.string().min(8).max(300),
  securityNoteEn: z.string().min(10).max(360),
  cliCommand: z.string().max(260).optional().default(""),
});

const skillEnrichSchema = baseEnrichOutputSchema.extend({
  specPayloadZh: skillSpecPayloadSchema,
  specPayloadEn: skillSpecPayloadSchema,
});

const mcpEnrichSchema = baseEnrichOutputSchema.extend({
  specPayloadZh: mcpSpecPayloadSchema,
  specPayloadEn: mcpSpecPayloadSchema,
});

const workflowEnrichSchema = baseEnrichOutputSchema.extend({
  specPayloadZh: workflowSpecPayloadSchema,
  specPayloadEn: workflowSpecPayloadSchema,
});

type EnrichedPayload =
  | z.infer<typeof skillEnrichSchema>
  | z.infer<typeof mcpEnrichSchema>
  | z.infer<typeof workflowEnrichSchema>;

function buildGithubHeaders(token?: string, raw = false): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
    "User-Agent": "specrank-doc-enricher/2.0",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

/**
 * 清理 Markdown 中的徽章图片、HTML 表格装饰与超长 base64 噪声，保留高密度工程文档
 */
function cleanMarkdownNoise(raw: string, maxChars: number): string {
  return raw
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
    .replace(/<img[^>]*>/gi, "")
    .replace(/<picture[\s\S]*?<\/picture>/gi, "")
    .replace(/<svg[\s\S]*?<\/svg>/gi, "")
    .replace(/data:image\/[^)\s"']+/gi, "")
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, maxChars);
}

/**
 * 拉取上游 GitHub 仓库真实元数据、README.md，以及 Skill 专属 SKILL.md
 */
export async function fetchUpstreamDocs(
  repoUrl: string,
  kind: EntryKind,
  token?: string
): Promise<UpstreamDocsBundle | null> {
  const ownerRepo = normalizeRepoKey(repoUrl);
  if (!ownerRepo.includes("/")) return null;

  const jsonHeaders = buildGithubHeaders(token, false);
  const rawHeaders = buildGithubHeaders(token, true);

  let description = "";
  let topics: string[] = [];
  let language = "";
  let license = "";
  let defaultBranch = "main";

  try {
    const repoRes = await fetch(`https://api.github.com/repos/${ownerRepo}`, {
      headers: jsonHeaders,
      signal: AbortSignal.timeout(12_000),
    });
    if (repoRes.ok) {
      const repoJson = (await repoRes.json()) as {
        description?: string | null;
        topics?: string[];
        language?: string | null;
        license?: { spdx_id?: string | null; name?: string | null } | null;
        default_branch?: string | null;
      };
      description = repoJson.description?.trim() ?? "";
      topics = Array.isArray(repoJson.topics) ? repoJson.topics : [];
      language = repoJson.language?.trim() ?? "";
      license = repoJson.license?.spdx_id?.trim() || repoJson.license?.name?.trim() || "";
      defaultBranch = repoJson.default_branch?.trim() || "main";
    }
  } catch {
    // 仓库元信息拉取失败时继续尝试读 README
  }

  let readme = "";
  try {
    const readmeRes = await fetch(`https://api.github.com/repos/${ownerRepo}/readme`, {
      headers: rawHeaders,
      signal: AbortSignal.timeout(12_000),
    });
    if (readmeRes.ok) {
      readme = cleanMarkdownNoise(await readmeRes.text(), 5500);
    }
  } catch {
    // 忽略 README 读取异常
  }

  let skillDoc = "";
  if (kind === "skill") {
    const candidatePaths = ["SKILL.md", "skill.md"];
    for (const p of candidatePaths) {
      try {
        const res = await fetch(
          `https://api.github.com/repos/${ownerRepo}/contents/${encodeURIComponent(p)}`,
          {
            headers: rawHeaders,
            signal: AbortSignal.timeout(10_000),
          }
        );
        if (res.ok) {
          skillDoc = cleanMarkdownNoise(await res.text(), 4500);
          break;
        }
      } catch {
        // 继续探测下一路径
      }
    }

    // 根目录无 SKILL.md 时扫描仓库文件树，提取首个 SKILL.md 内容
    if (!skillDoc) {
      try {
        const treeRes = await fetch(
          `https://api.github.com/repos/${ownerRepo}/git/trees/${encodeURIComponent(
            defaultBranch
          )}?recursive=1`,
          {
            headers: jsonHeaders,
            signal: AbortSignal.timeout(10_000),
          }
        );
        if (treeRes.ok) {
          const treeJson = (await treeRes.json()) as {
            tree?: Array<{ path?: string; type?: string }>;
          };
          const firstSkillPath = treeJson.tree?.find(
            (n) =>
              n.type === "blob" &&
              typeof n.path === "string" &&
              /(^|\/)SKILL\.md$/i.test(n.path)
          )?.path;
          if (firstSkillPath) {
            const fileRes = await fetch(
              `https://api.github.com/repos/${ownerRepo}/contents/${firstSkillPath
                .split("/")
                .map(encodeURIComponent)
                .join("/")}`,
              {
                headers: rawHeaders,
                signal: AbortSignal.timeout(10_000),
              }
            );
            if (fileRes.ok) {
              skillDoc = cleanMarkdownNoise(await fileRes.text(), 4500);
            }
          }
        }
      } catch {
        // 忽略文件树探测异常
      }
    }
  }

  return {
    ownerRepo,
    description,
    topics,
    language,
    license,
    readme,
    skillDoc,
  };
}

function buildJsonSchemaForKind(kind: EntryKind): Record<string, unknown> {
  const commonProps = {
    summaryZh: { type: "string", description: "1 concise Chinese sentence (25-65 chars) explaining what it does and its core value." },
    summaryEn: { type: "string", description: "1 concise English sentence (50-150 chars) explaining what it does and its core value." },
    verdictZh: { type: "string", description: "2-3 concise Chinese sentences grounded in the repo docs explaining the problem solved and mechanism." },
    verdictEn: { type: "string", description: "2-3 concise English sentences grounded in the repo docs explaining the problem solved and mechanism." },
    prosZh: { type: "array", items: { type: "string" }, description: "3-4 concrete Chinese strengths/features from the docs." },
    prosEn: { type: "array", items: { type: "string" }, description: "3-4 concrete English strengths/features from the docs." },
    pitfallsZh: { type: "array", items: { type: "string" }, description: "2-3 honest Chinese caveats, prerequisites, or limitations from the docs." },
    pitfallsEn: { type: "array", items: { type: "string" }, description: "2-3 honest English caveats, prerequisites, or limitations from the docs." },
    securityNoteZh: { type: "string", description: "1 concise Chinese security/permission note grounded in docs." },
    securityNoteEn: { type: "string", description: "1 concise English security/permission note grounded in docs." },
    cliCommand: { type: "string", description: "Exact single-line install/run command explicitly found in docs (e.g. npx/uvx/docker/npm), or empty string if unsure." },
  };

  let specSchema: Record<string, unknown>;
  if (kind === "skill") {
    specSchema = {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["skill"] },
        tokenFootprint: { type: "string" },
        triggerMode: { type: "string" },
        rules: { type: "array", items: { type: "string" } },
        beforeAfter: {
          type: "object",
          properties: {
            before: { type: "string" },
            after: { type: "string" },
            prompt: { type: "string" },
            impactSummary: { type: "string" },
            visualKind: { type: "string", enum: ["code", "terminal", "ui-layout"] },
            beforeSnippet: { type: "string" },
            afterSnippet: { type: "string" },
            beforePoints: { type: "array", items: { type: "string" } },
            afterPoints: { type: "array", items: { type: "string" } },
          },
          required: ["before", "after"],
        },
      },
      required: ["kind", "tokenFootprint", "triggerMode", "rules", "beforeAfter"],
    };
  } else if (kind === "mcp") {
    specSchema = {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["mcp"] },
        transport: { type: "string" },
        authType: { type: "string" },
        permissionLevel: { type: "string" },
        capabilities: {
          type: "array",
          items: {
            type: "object",
            properties: {
              tool: { type: "string" },
              desc: { type: "string" },
            },
            required: ["tool", "desc"],
          },
        },
        usageExamples: { type: "array", items: { type: "string" } },
      },
      required: ["kind", "transport", "authType", "permissionLevel", "capabilities", "usageExamples"],
    };
  } else {
    specSchema = {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["workflow"] },
        includedCount: { type: "string" },
        audience: { type: "string" },
        adoptionCost: { type: "string" },
        stepChain: { type: "array", items: { type: "string" } },
        philosophy: { type: "string" },
        whenToUse: { type: "array", items: { type: "string" } },
        whenNotToUse: { type: "array", items: { type: "string" } },
        phases: {
          type: "array",
          items: {
            type: "object",
            properties: {
              step: { type: "string" },
              name: { type: "string" },
              trigger: { type: "string" },
              goal: { type: "string" },
              promptExample: { type: "string" },
              branchNote: { type: "string" },
              installCmd: { type: "string" },
              linkedSlugs: { type: "array", items: { type: "string" } },
              pitfall: { type: "string" },
            },
            required: [
              "step",
              "name",
              "trigger",
              "goal",
              "promptExample",
              "branchNote",
              "installCmd",
              "linkedSlugs",
              "pitfall",
            ],
          },
        },
        glossary: {
          type: "array",
          items: {
            type: "object",
            properties: {
              term: { type: "string" },
              desc: { type: "string" },
            },
            required: ["term", "desc"],
          },
        },
      },
      required: [
        "kind",
        "includedCount",
        "audience",
        "adoptionCost",
        "stepChain",
        "philosophy",
        "whenToUse",
        "whenNotToUse",
        "phases",
        "glossary",
      ],
    };
  }

  return {
    type: "object",
    properties: {
      ...commonProps,
      specPayloadZh: specSchema,
      specPayloadEn: specSchema,
    },
    required: [
      ...Object.keys(commonProps),
      "specPayloadZh",
      "specPayloadEn",
    ],
  };
}

function buildEnrichmentPrompt(
  entry: {
    name: string;
    kind: EntryKind;
    repoKey: string;
    repoUrl: string;
    existingCli: string;
    existingSummary: string;
  },
  docs: UpstreamDocsBundle
): string {
  const combinedDocs = [
    docs.skillDoc ? `=== SKILL.md ===\n${docs.skillDoc}` : "",
    docs.readme ? `=== README.md ===\n${docs.readme}` : "",
  ]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, MAX_DOC_CHARS);

  const kindGuidance =
    entry.kind === "skill"
      ? `For skill specPayloadZh / specPayloadEn:
- tokenFootprint: concise size/structure note (e.g. "轻量单文件 SKILL.md（含 lite/full/ultra 三档）" / "Lightweight single SKILL.md (lite/full/ultra levels)").
- triggerMode: actual trigger conditions, slash commands, or scenarios from SKILL.md/README.
- rules: 3-5 concrete engineering rules or behaviors enforced by this skill (specific, NOT generic boilerplate).
- beforeAfter: realistic concrete contrast of coding agent behavior without vs with this skill, including a shared test \`prompt\`, concise \`impactSummary\` badge, \`visualKind\` ("code" | "terminal" | "ui-layout"), concise 3-5 line \`beforeSnippet\` / \`afterSnippet\`, and 2 concise \`beforePoints\` / \`afterPoints\`.`
      : entry.kind === "mcp"
        ? `For mcp specPayloadZh / specPayloadEn:
- transport: exact transport(s) mentioned (e.g. stdio / Streamable HTTP / SSE).
- authType: exact API key / env var / OAuth requirement from docs (or "无需鉴权" / "No auth required").
- permissionLevel: real read-only / read-write / local execution scope.
- capabilities: 3-6 real MCP tools or core capabilities from docs ({ tool, desc }).
- usageExamples: 2-3 realistic developer prompts using this MCP.`
        : `For workflow specPayloadZh / specPayloadEn:
- includedCount, audience, adoptionCost: grounded summary.
- stepChain: 3-6 concise phase names in order.
- philosophy: 2-3 sentences on the workflow's engineering philosophy.
- whenToUse (2-3 items) and whenNotToUse (1-2 items).
- phases: 3-4 concrete sequential phases (step "01", "02", ..., linkedSlugs: [], installCmd using real repo CLI or "${entry.existingCli}").
- glossary: 2-3 key concepts from the repo.`;

  return `You are a senior software engineer curating SpecRank (a developer AI coding leaderboard).
Distill the upstream GitHub repository below into accurate, concise, developer-grade BILINGUAL (Simplified Chinese + English) structured JSON.

Strict rules:
1. Ground EVERY statement strictly in the repository metadata and documentation below. NEVER invent non-existent tools, commands, or fake benchmark numbers.
2. Zero marketing fluff or generic placeholders ("high community activity", "follows upstream SKILL.md", etc.). Be concrete and technical.
3. Simplified Chinese fields (*Zh) must be natural, idiomatic Chinese engineering prose (keep technical identifiers/commands in English). English fields (*En) must be idiomatic concise English.
4. For cliCommand: ONLY return a real single-line command explicitly shown in the docs (e.g. npx / uvx / npm / docker / claude mcp add / git clone). If none is clearly shown, return "".
5. ${kindGuidance}

Repository Metadata:
- Name: ${entry.name}
- Kind: ${entry.kind}
- Repo: ${entry.repoKey} (${entry.repoUrl})
- Existing CLI fallback: ${entry.existingCli}
- GitHub Description: ${docs.description || entry.existingSummary}
- Topics: ${docs.topics.join(", ") || "none"}
- Language: ${docs.language || "unknown"}
- License: ${docs.license || "unknown"}

Upstream Documentation:
${combinedDocs || "(No README/SKILL.md content available; rely strictly on metadata above without fabricating details.)"}`;
}

function isRateLimitError(err: unknown): boolean {
  const text = String(err ?? "");
  return /\b429\b|RESOURCE_EXHAUSTED|rate limit|quota/i.test(text);
}

/**
 * 调用 Gemini 3.5 Flash-Lite 一次性产出中英双语结构化详情，含 429/5xx 退避重试与 Zod 强校验
 */
async function distillBilingualEntry(
  ai: GoogleGenAI,
  entry: {
    name: string;
    kind: EntryKind;
    repoKey: string;
    repoUrl: string;
    existingCli: string;
    existingSummary: string;
  },
  docs: UpstreamDocsBundle
): Promise<{ data?: EnrichedPayload; rateLimited?: boolean; error?: string }> {
  const schema = buildJsonSchemaForKind(entry.kind);
  const prompt = buildEnrichmentPrompt(entry, docs);
  const validator =
    entry.kind === "skill"
      ? skillEnrichSchema
      : entry.kind === "mcp"
        ? mcpEnrichSchema
        : workflowEnrichSchema;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await ai.interactions.create({
        model: ENRICH_MODEL,
        input: prompt,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema,
        },
      });

      const rawText = response.output_text?.trim();
      if (!rawText) {
        throw new Error("empty_model_output");
      }

      const parsedJson: unknown = JSON.parse(rawText);
      const checked = validator.safeParse(parsedJson);
      if (!checked.success) {
        const issue = checked.error.issues
          .slice(0, 3)
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; ");
        throw new Error(`zod_validation_failed: ${issue}`);
      }

      return { data: checked.data };
    } catch (err) {
      if (isRateLimitError(err)) {
        if (attempt < 2) {
          const waitMs = (attempt + 1) * 12_000;
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
        return { rateLimited: true, error: String(err).slice(0, 220) };
      }
      if (attempt < 1) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      return { error: err instanceof Error ? err.message : String(err) };
    }
  }

  return { error: "retries_exhausted" };
}

function pickSafeCliCommand(
  extracted: string | undefined,
  existing: EntryCommands
): EntryCommands {
  const clean = (extracted ?? "").trim().split("\n")[0]?.trim() ?? "";
  const isSafe =
    clean.length >= 6 &&
    clean.length <= 220 &&
    /^(npx|uvx|npm|pnpm|yarn|bunx|docker|claude|git|pip|brew|cargo|go)\b/i.test(
      clean
    ) &&
    !/[;`|]|\brm\s+-rf\b|\bcurl\b.*\|\s*(sh|bash)/i.test(clean);

  if (!isSafe) return existing;
  return {
    ...existing,
    cli: clean,
    cursor: existing.cursor === existing.cli ? clean : existing.cursor,
  };
}

async function triggerRevalidate(): Promise<void> {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const secret = process.env.REVALIDATE_SECRET?.trim();
  if (!siteUrl || !secret) return;

  await fetch(`${siteUrl.replace(/\/$/, "")}/api/revalidate`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ tags: ["leaderboard"] }),
  }).catch(() => {});
}

/**
 * 批量抓取上游真实文档并提炼中英双语结构化详情：
 * - 仅处理 curation_tier = 'auto'、status = 'active' 且 ai_enriched_at IS NULL 的条目（精编永不触碰）
 * - 支持断点续传、控速退避与分批刷新线上缓存
 */
export async function runAutoEnrichment(
  options: {
    limit?: number;
    dryRun?: boolean;
    closePoolWhenDone?: boolean;
    onlySlugs?: string[];
  } = {}
): Promise<EnrichRunSummary> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const githubToken = process.env.GITHUB_TOKEN?.trim();
  const limit = options.limit ?? DEFAULT_BATCH_LIMIT;
  const dryRun = options.dryRun ?? false;
  const closePoolWhenDone = options.closePoolWhenDone ?? true;

  if (!apiKey) {
    process.stdout.write("[catalog:enrich] 未配置 GEMINI_API_KEY，跳过双语文档提炼。\n");
    return {
      status: "success",
      queuedCount: 0,
      enrichedCount: 0,
      skippedCount: 0,
      errors: [],
    };
  }

  const db = getDb();
  if (!db) {
    throw new Error("未配置 DATABASE_URL，无法执行双语详情补齐");
  }

  const startedAt = new Date();
  const ai = new GoogleGenAI({ apiKey });
  const errors: Array<{ target: string; message: string }> = [];
  let enrichedCount = 0;
  let skippedCount = 0;
  let rateLimitedAbort = false;

  try {
    const conditions = [
      eq(entries.curationTier, "auto"),
      eq(entries.status, "active"),
    ];
    if (options.onlySlugs && options.onlySlugs.length > 0) {
      conditions.push(inArray(entries.slug, options.onlySlugs));
    } else {
      conditions.push(isNull(entryDetails.aiEnrichedAt));
    }

    const targets = await db
      .select({
        id: entries.id,
        slug: entries.slug,
        kind: entries.kind,
        name: entries.name,
        repoKey: entries.repoKey,
        repoUrl: entries.repoUrl,
        summaryZh: entries.summaryZh,
        commands: entries.commands,
        i18n: entries.i18n,
        overallScore: entries.overallScore,
        popularityCount: entries.popularityCount,
      })
      .from(entries)
      .innerJoin(entryDetails, eq(entries.id, entryDetails.entryId))
      .where(and(...conditions))
      .orderBy(desc(entries.overallScore), desc(entries.popularityCount))
      .limit(limit);

    process.stdout.write(
      `[catalog:enrich] 待提炼条目 ${targets.length} 条（model=${ENRICH_MODEL}, limit=${limit}, dryRun=${dryRun}）\n`
    );

    if (targets.length === 0) {
      await enrichWorkflowRepoSkillDescriptions({
        dryRun,
        onlySlugs: options.onlySlugs,
        closePoolWhenDone: false,
      });
      await upgradeAutoSkillBeforeAfter({
        limit,
        dryRun,
        onlySlugs: options.onlySlugs,
        closePoolWhenDone: false,
      });
      return {
        status: "success",
        queuedCount: 0,
        enrichedCount: 0,
        skippedCount: 0,
        errors: [],
      };
    }

    // 按小批次温和并发推进，兼顾吞吐与免费层 RPM 限制
    for (let i = 0; i < targets.length; i += CONCURRENCY) {
      if (rateLimitedAbort) break;
      const chunk = targets.slice(i, i + CONCURRENCY);

      await Promise.all(
        chunk.map(async (row) => {
          if (rateLimitedAbort) return;

          const docs = await fetchUpstreamDocs(row.repoUrl, row.kind, githubToken);
          if (!docs) {
            skippedCount += 1;
            return;
          }

          const result = await distillBilingualEntry(
            ai,
            {
              name: row.name,
              kind: row.kind,
              repoKey: row.repoKey,
              repoUrl: row.repoUrl,
              existingCli: row.commands.cli,
              existingSummary: row.summaryZh,
            },
            docs
          );

          if (result.rateLimited) {
            rateLimitedAbort = true;
            errors.push({
              target: row.slug,
              message: `rate_limited: ${result.error ?? "429"}`,
            });
            return;
          }

          if (!result.data) {
            errors.push({
              target: row.slug,
              message: result.error ?? "unknown_error",
            });
            return;
          }

          const enriched = result.data;
          if (dryRun) {
            process.stdout.write(
              `[dry-run] ${row.slug} (${row.kind}): zh="${enriched.summaryZh}" | en="${enriched.summaryEn}"\n`
            );
            enrichedCount += 1;
            return;
          }

          const nextCommands = pickSafeCliCommand(
            enriched.cliCommand,
            row.commands
          );
          const prevEn = row.i18n?.en ?? {};

          await db
            .update(entries)
            .set({
              summaryZh: enriched.summaryZh,
              securityNoteZh: enriched.securityNoteZh,
              commands: nextCommands,
              i18n: {
                ...row.i18n,
                en: {
                  ...prevEn,
                  name: prevEn.name ?? row.name,
                  summary: enriched.summaryEn,
                  securityNote: enriched.securityNoteEn,
                },
              },
              updatedAt: new Date(),
            })
            .where(eq(entries.id, row.id));

          await db
            .update(entryDetails)
            .set({
              verdictZh: enriched.verdictZh,
              prosZh: enriched.prosZh,
              pitfallsZh: enriched.pitfallsZh,
              specPayloadZh: enriched.specPayloadZh as EntrySpecPayload,
              i18n: {
                en: {
                  verdict: enriched.verdictEn,
                  pros: enriched.prosEn,
                  pitfalls: enriched.pitfallsEn,
                  specPayload: enriched.specPayloadEn as EntrySpecPayload,
                },
              },
              aiEnrichedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(eq(entryDetails.entryId, row.id));

          enrichedCount += 1;
        })
      );

      // 每完成 20 条即时刷新一次线上缓存并输出进度
      if (!dryRun && enrichedCount > 0 && enrichedCount % 20 < CONCURRENCY) {
        process.stdout.write(
          `[catalog:enrich] 进度 ${Math.min(i + CONCURRENCY, targets.length)}/${targets.length}（已写入 ${enrichedCount} 条，异常 ${errors.length} 条）\n`
        );
        await triggerRevalidate();
      }

      if (i + CONCURRENCY < targets.length && !rateLimitedAbort) {
        await new Promise((r) => setTimeout(r, 500));
      }
    }

    const status: "success" | "partial" | "failed" =
      errors.length === 0
        ? "success"
        : enrichedCount > 0
          ? "partial"
          : "failed";

    if (!dryRun) {
      await db.insert(syncRuns).values({
        source: "ai_enrich",
        status,
        updatedCount: enrichedCount,
        errorSummary: errors.slice(0, 50),
        startedAt,
        finishedAt: new Date(),
      });
      if (enrichedCount > 0) {
        await triggerRevalidate();
      }
    }

    process.stdout.write(
      `[catalog:enrich] 完成：状态=${status}, 队列=${targets.length}, 成功=${enrichedCount}, 跳过=${skippedCount}, 异常=${errors.length}\n`
    );

    if (!rateLimitedAbort) {
      await enrichWorkflowRepoSkillDescriptions({
        dryRun,
        onlySlugs: options.onlySlugs,
        closePoolWhenDone: false,
      });
      await upgradeAutoSkillBeforeAfter({
        limit,
        dryRun,
        onlySlugs: options.onlySlugs,
        closePoolWhenDone: false,
      });
    }

    return {
      status,
      queuedCount: targets.length,
      enrichedCount,
      skippedCount,
      errors,
    };
  } finally {
    if (closePoolWhenDone) {
      await closeDbPool();
    }
  }
}

const skillBeforeAfterUpgradeItemSchema = z.object({
  prompt: z.string().min(6).max(220),
  impactSummary: z.string().min(4).max(80),
  visualKind: z.enum(["code", "terminal", "ui-layout"]),
  beforeSnippet: z.string().max(480).optional().default(""),
  afterSnippet: z.string().max(480).optional().default(""),
  beforePoints: z.array(z.string().min(4).max(160)).min(2).max(3),
  afterPoints: z.array(z.string().min(4).max(160)).min(2).max(3),
});

const skillBeforeAfterUpgradeSchema = z.object({
  zh: skillBeforeAfterUpgradeItemSchema,
  en: skillBeforeAfterUpgradeItemSchema,
});

const SKILL_UPGRADE_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    zh: {
      type: "object",
      properties: {
        prompt: { type: "string" },
        impactSummary: { type: "string" },
        visualKind: { type: "string", enum: ["code", "terminal", "ui-layout"] },
        beforeSnippet: { type: "string" },
        afterSnippet: { type: "string" },
        beforePoints: { type: "array", items: { type: "string" } },
        afterPoints: { type: "array", items: { type: "string" } },
      },
      required: [
        "prompt",
        "impactSummary",
        "visualKind",
        "beforeSnippet",
        "afterSnippet",
        "beforePoints",
        "afterPoints",
      ],
    },
    en: {
      type: "object",
      properties: {
        prompt: { type: "string" },
        impactSummary: { type: "string" },
        visualKind: { type: "string", enum: ["code", "terminal", "ui-layout"] },
        beforeSnippet: { type: "string" },
        afterSnippet: { type: "string" },
        beforePoints: { type: "array", items: { type: "string" } },
        afterPoints: { type: "array", items: { type: "string" } },
      },
      required: [
        "prompt",
        "impactSummary",
        "visualKind",
        "beforeSnippet",
        "afterSnippet",
        "beforePoints",
        "afterPoints",
      ],
    },
  },
  required: ["zh", "en"],
};

async function generateSkillBeforeAfterUpgrade(
  ai: GoogleGenAI,
  skill: {
    name: string;
    repoKey: string;
    scenario: string;
    summaryZh: string;
    verdictZh: string;
    cli: string;
    rulesZh: string[];
    beforeZh: string;
    afterZh: string;
  }
): Promise<{
  data?: z.infer<typeof skillBeforeAfterUpgradeSchema>;
  rateLimited?: boolean;
  error?: string;
}> {
  const prompt = `You are a senior software engineer upgrading the "Before vs After" showcase on SpecRank for a developer Agent Skill.
Generate a concrete, grounded BILINGUAL (Simplified Chinese \`zh\` + pure English \`en\`) contrast based STRICTLY on the skill's real rules and description below.

Rules:
1. \`prompt\`: One concrete developer task prompt (1 sentence) where this skill makes an immediate difference.
2. \`impactSummary\`: Ultra-concise core value badge (Chinese 10-22 chars like "一次定位根因 · 零拍脑袋兜底"; English 20-55 chars like "Eliminates stale APIs · Renders cleanly first try").
3. \`visualKind\`:
   - Use "ui-layout" ONLY if this skill is specifically about page visual design / UI layout / anti-slop frontend aesthetics. When "ui-layout", return empty strings "" for beforeSnippet and afterSnippet.
   - Use "code" for framework/library/coding/refactoring/API skills (provide 3-5 line concise realistic code contrast in beforeSnippet & afterSnippet).
   - Use "terminal" for CLI/testing/debugging/planning/git/deployment/review workflow skills (provide 3-5 line realistic terminal/agent command contrast using prefixes like "$ ", "FAIL:", "✓ ", "- ", "+ ").
   - Keep \`zh.visualKind\` and \`en.visualKind\` identical.
4. \`beforePoints\` & \`afterPoints\`: Exactly 2 sharp, concrete bullet points each.
5. \`en\` MUST contain ZERO Chinese (CJK) characters anywhere (including comments inside snippets).

Skill context:
- Name: ${skill.name}
- Repo: ${skill.repoKey}
- Scenario: ${skill.scenario}
- CLI: ${skill.cli}
- Summary: ${skill.summaryZh}
- Verdict: ${skill.verdictZh}
- Rules:
${skill.rulesZh.map((r, i) => `  ${i + 1}. ${r}`).join("\n")}
- Existing before: ${skill.beforeZh}
- Existing after: ${skill.afterZh}`;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await ai.interactions.create({
        model: ENRICH_MODEL,
        input: prompt,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: SKILL_UPGRADE_JSON_SCHEMA,
        },
      });
      const rawText = response.output_text?.trim();
      if (!rawText) throw new Error("empty_model_output");

      const parsed = skillBeforeAfterUpgradeSchema.parse(JSON.parse(rawText));
      // 强制对齐 visualKind 并确保英文块零中文残留
      parsed.en.visualKind = parsed.zh.visualKind;
      const cjkLeaks = findCjkPaths(parsed.en);
      if (cjkLeaks.length > 0) {
        throw new Error(`en_cjk_leak: ${cjkLeaks.join(",")}`);
      }
      return { data: parsed };
    } catch (err) {
      if (isRateLimitError(err)) {
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, (attempt + 1) * 12_000));
          continue;
        }
        return { rateLimited: true, error: String(err).slice(0, 220) };
      }
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      return { error: err instanceof Error ? err.message : String(err) };
    }
  }

  return { error: "retries_exhausted" };
}

/**
 * 轻量存量 Skill 实测对照回刷通道：
 * 扫描所有缺少 prompt / 代码视觉对照的自动收录 Skill，基于库内已有规则与结论直接补齐中英双语对照（零 GitHub 配额消耗，幂等跳过已完成项）
 */
export async function upgradeAutoSkillBeforeAfter(
  options: {
    limit?: number;
    dryRun?: boolean;
    onlySlugs?: string[];
    closePoolWhenDone?: boolean;
  } = {}
): Promise<EnrichRunSummary> {
  const limit = options.limit ?? 120;
  const dryRun = Boolean(options.dryRun);
  const closePoolWhenDone = options.closePoolWhenDone ?? true;
  const startedAt = new Date();
  const errors: Array<{ target: string; message: string }> = [];

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return {
      status: "success",
      queuedCount: 0,
      enrichedCount: 0,
      skippedCount: 0,
      errors: [],
    };
  }

  const db = getDb();
  if (!db) {
    throw new Error("未配置 DATABASE_URL，无法执行存量 Skill 对照升级");
  }

  const ai = new GoogleGenAI({ apiKey });
  let upgradedCount = 0;
  let rateLimitedAbort = false;

  try {
    const conditions = [
      eq(entries.curationTier, "auto"),
      eq(entries.status, "active"),
      eq(entries.kind, "skill"),
    ];
    if (options.onlySlugs && options.onlySlugs.length > 0) {
      conditions.push(inArray(entries.slug, options.onlySlugs));
    }

    const candidates = await db
      .select({
        id: entries.id,
        slug: entries.slug,
        name: entries.name,
        repoKey: entries.repoKey,
        scenario: entries.scenario,
        summaryZh: entries.summaryZh,
        commands: entries.commands,
        verdictZh: entryDetails.verdictZh,
        specPayloadZh: entryDetails.specPayloadZh,
        detailI18n: entryDetails.i18n,
      })
      .from(entries)
      .innerJoin(entryDetails, eq(entries.id, entryDetails.entryId))
      .where(and(...conditions))
      .orderBy(desc(entries.popularityCount), desc(entries.overallScore));

    const targets = candidates
      .filter((row) => {
        if (row.specPayloadZh.kind !== "skill") return false;
        const zhPrompt = row.specPayloadZh.beforeAfter?.prompt?.trim();
        const enSpec = row.detailI18n?.en?.specPayload;
        const enPrompt =
          enSpec?.kind === "skill" ? enSpec.beforeAfter?.prompt?.trim() : "";
        return !zhPrompt || !enPrompt;
      })
      .slice(0, limit);

    process.stdout.write(
      `[skill:demo-upgrade] 待补齐实测对照卡的自动收录 Skill：${targets.length} 条（dryRun=${dryRun}）\n`
    );

    if (targets.length === 0) {
      return {
        status: "success",
        queuedCount: 0,
        enrichedCount: 0,
        skippedCount: 0,
        errors: [],
      };
    }

    const batchSize = 3;
    for (let i = 0; i < targets.length; i += batchSize) {
      if (rateLimitedAbort) break;
      const chunk = targets.slice(i, i + batchSize);

      await Promise.all(
        chunk.map(async (row) => {
          if (rateLimitedAbort) return;
          const zhSpec = row.specPayloadZh as SkillSpecPayload;

          const res = await generateSkillBeforeAfterUpgrade(ai, {
            name: row.name,
            repoKey: row.repoKey,
            scenario: row.scenario,
            summaryZh: row.summaryZh,
            verdictZh: row.verdictZh,
            cli: row.commands.cli,
            rulesZh: zhSpec.rules,
            beforeZh: zhSpec.beforeAfter.before,
            afterZh: zhSpec.beforeAfter.after,
          });

          if (res.rateLimited) {
            rateLimitedAbort = true;
            errors.push({
              target: row.slug,
              message: `rate_limited: ${res.error ?? "429"}`,
            });
            return;
          }
          if (!res.data) {
            errors.push({
              target: row.slug,
              message: res.error ?? "upgrade_failed",
            });
            return;
          }

          const { zh, en } = res.data;
          const mergeBeforeAfter = (
            existing: SkillBeforeAfter,
            patch: z.infer<typeof skillBeforeAfterUpgradeItemSchema>
          ): SkillBeforeAfter => ({
            ...existing,
            prompt: patch.prompt,
            impactSummary: patch.impactSummary,
            visualKind: patch.visualKind,
            ...(patch.visualKind !== "ui-layout" && patch.beforeSnippet.trim()
              ? { beforeSnippet: patch.beforeSnippet.trim() }
              : {}),
            ...(patch.visualKind !== "ui-layout" && patch.afterSnippet.trim()
              ? { afterSnippet: patch.afterSnippet.trim() }
              : {}),
            beforePoints: patch.beforePoints,
            afterPoints: patch.afterPoints,
          });

          if (dryRun) {
            process.stdout.write(
              `[dry-run] ${row.slug}: kind=${zh.visualKind} | impact="${zh.impactSummary}"\n`
            );
            upgradedCount += 1;
            return;
          }

          const nextZhSpec: SkillSpecPayload = {
            ...zhSpec,
            beforeAfter: mergeBeforeAfter(zhSpec.beforeAfter, zh),
          };

          const prevEnDetail = row.detailI18n?.en;
          const prevEnSpec =
            prevEnDetail?.specPayload?.kind === "skill"
              ? prevEnDetail.specPayload
              : null;

          const nextEnDetail = prevEnDetail
            ? {
                ...prevEnDetail,
                ...(prevEnSpec
                  ? {
                      specPayload: {
                        ...prevEnSpec,
                        beforeAfter: mergeBeforeAfter(prevEnSpec.beforeAfter, en),
                      } as EntrySpecPayload,
                    }
                  : {}),
              }
            : undefined;

          await db
            .update(entryDetails)
            .set({
              specPayloadZh: nextZhSpec,
              ...(nextEnDetail ? { i18n: { en: nextEnDetail } } : {}),
              updatedAt: new Date(),
            })
            .where(eq(entryDetails.entryId, row.id));

          upgradedCount += 1;
        })
      );

      if (!dryRun && upgradedCount > 0 && upgradedCount % 20 < batchSize) {
        process.stdout.write(
          `[skill:demo-upgrade] 进度 ${Math.min(i + batchSize, targets.length)}/${targets.length}（已升级 ${upgradedCount} 条，异常 ${errors.length} 条）\n`
        );
        await triggerRevalidate();
      }

      if (i + batchSize < targets.length && !rateLimitedAbort) {
        await new Promise((r) => setTimeout(r, 350));
      }
    }

    const status: "success" | "partial" | "failed" =
      errors.length === 0
        ? "success"
        : upgradedCount > 0
          ? "partial"
          : "failed";

    if (!dryRun) {
      await db.insert(syncRuns).values({
        source: "skill_demo_upgrade",
        status,
        updatedCount: upgradedCount,
        errorSummary: errors.slice(0, 50),
        startedAt,
        finishedAt: new Date(),
      });
      if (upgradedCount > 0) {
        await triggerRevalidate();
      }
    }

    process.stdout.write(
      `[skill:demo-upgrade] 完成：状态=${status}, 队列=${targets.length}, 已升级=${upgradedCount}, 异常=${errors.length}\n`
    );

    return {
      status,
      queuedCount: targets.length,
      enrichedCount: upgradedCount,
      skippedCount: 0,
      errors,
    };
  } finally {
    if (closePoolWhenDone) {
      await closeDbPool();
    }
  }
}

const repoSkillRemarksOutputSchema = z.object({
  items: z.array(
    z.object({
      skillId: z.string().min(1),
      zh: z.string().min(4).max(110),
      en: z.string().min(8).max(160),
    })
  ),
});

const REPO_SKILL_REMARKS_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          skillId: { type: "string" },
          zh: { type: "string" },
          en: { type: "string" },
        },
        required: ["skillId", "zh", "en"],
      },
    },
  },
  required: ["items"],
};

async function translateRepoSkillBatch(
  ai: GoogleGenAI,
  workflow: { name: string; repoKey: string },
  batch: Array<{ skillId: string; rawDescription?: string }>
): Promise<{
  map?: Map<string, { zh: string; en: string }>;
  rateLimited?: boolean;
  error?: string;
}> {
  const inputList = batch
    .map(
      (item, idx) =>
        `${idx + 1}. skillId="${item.skillId}" | rawDescription=${JSON.stringify(
          item.rawDescription ?? ""
        )}`
    )
    .join("\n");

  const prompt = `You are a senior developer editor writing concise bilingual remarks for Agent Skills inside the "${workflow.name}" (${workflow.repoKey}) workflow repository on SpecRank.

For EVERY skillId listed below, produce:
- \`skillId\`: exact matching skillId from the input.
- \`zh\`: one crisp Simplified Chinese sentence (14-48 chars) explaining what this skill does and when a developer triggers it. Ground strictly in rawDescription when provided; keep technical terms (PR, TDD, QA, API, SQL, MCP, CSS, Git) in English.
- \`en\`: one crisp pure-English sentence (30-110 chars) summarizing what it does, stripped of boilerplate like "(gstack)" or "Use for: ...". MUST contain ZERO Chinese (CJK) characters.

Return ALL ${batch.length} items in the exact same order.

Skills:
${inputList}`;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await ai.interactions.create({
        model: ENRICH_MODEL,
        input: prompt,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: REPO_SKILL_REMARKS_JSON_SCHEMA,
        },
      });
      const rawText = response.output_text?.trim();
      if (!rawText) throw new Error("empty_model_output");

      const parsed = repoSkillRemarksOutputSchema.parse(JSON.parse(rawText));
      const map = new Map<string, { zh: string; en: string }>();
      for (const row of parsed.items) {
        const key = row.skillId.trim().toLowerCase();
        const zh = row.zh.trim();
        const en = row.en.trim();
        if (!key || !zh || !en) continue;
        if (findCjkPaths(en).length > 0) continue;
        map.set(key, { zh, en });
      }
      if (map.size === 0) throw new Error("no_valid_translated_items");
      return { map };
    } catch (err) {
      if (isRateLimitError(err)) {
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, (attempt + 1) * 12_000));
          continue;
        }
        return { rateLimited: true, error: String(err).slice(0, 220) };
      }
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      return { error: err instanceof Error ? err.message : String(err) };
    }
  }

  return { error: "retries_exhausted" };
}

/**
 * 批量为工作流仓库完整 Skill 清单补齐中英双语一句作用备注（幂等增量：已具备双语备注的 Skill 自动跳过）
 */
export async function enrichWorkflowRepoSkillDescriptions(
  options: {
    dryRun?: boolean;
    onlySlugs?: string[];
    closePoolWhenDone?: boolean;
  } = {}
): Promise<EnrichRunSummary> {
  const dryRun = Boolean(options.dryRun);
  const closePoolWhenDone = options.closePoolWhenDone ?? true;
  const startedAt = new Date();
  const errors: Array<{ target: string; message: string }> = [];

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return {
      status: "success",
      queuedCount: 0,
      enrichedCount: 0,
      skippedCount: 0,
      errors: [],
    };
  }

  const db = getDb();
  if (!db) {
    throw new Error("未配置 DATABASE_URL，无法执行工作流子 Skill 双语备注补齐");
  }

  const ai = new GoogleGenAI({ apiKey });
  let updatedWorkflows = 0;
  let updatedSkillsTotal = 0;
  let rateLimitedAbort = false;

  try {
    const conditions = [
      eq(entries.kind, "workflow"),
      eq(entries.status, "active"),
    ];
    if (options.onlySlugs && options.onlySlugs.length > 0) {
      conditions.push(inArray(entries.slug, options.onlySlugs));
    }

    const workflows = await db
      .select({
        id: entries.id,
        slug: entries.slug,
        name: entries.name,
        repoKey: entries.repoKey,
        repoSkills: entries.repoSkills,
      })
      .from(entries)
      .where(and(...conditions))
      .orderBy(desc(entries.overallScore));

    const targets = workflows.filter((wf) =>
      (wf.repoSkills ?? []).some(
        (s) =>
          !s.descriptionZh?.trim() ||
          !s.descriptionEn?.trim() ||
          findCjkPaths(s.descriptionEn).length > 0
      )
    );

    process.stdout.write(
      `[workflow:repo-skills-i18n] 待补齐子 Skill 备注的工作流：${targets.length} 个（dryRun=${dryRun}）\n`
    );

    if (targets.length === 0) {
      return {
        status: "success",
        queuedCount: 0,
        enrichedCount: 0,
        skippedCount: 0,
        errors: [],
      };
    }

    for (const wf of targets) {
      if (rateLimitedAbort) break;
      const list: RepoSkillItem[] = (wf.repoSkills ?? []).map((item) => ({
        ...item,
      }));
      const pending = list.filter(
        (s) =>
          !s.descriptionZh?.trim() ||
          !s.descriptionEn?.trim() ||
          findCjkPaths(s.descriptionEn).length > 0
      );

      let wfUpdatedSkills = 0;
      const chunkSize = 30;

      for (let i = 0; i < pending.length; i += chunkSize) {
        if (rateLimitedAbort) break;
        const batch = pending.slice(i, i + chunkSize).map((s) => ({
          skillId: s.skillId,
          rawDescription: s.descriptionEn,
        }));

        const res = await translateRepoSkillBatch(
          ai,
          { name: wf.name, repoKey: wf.repoKey },
          batch
        );

        if (res.rateLimited) {
          rateLimitedAbort = true;
          errors.push({
            target: wf.slug,
            message: `rate_limited: ${res.error ?? "429"}`,
          });
          break;
        }
        if (!res.map) {
          errors.push({
            target: wf.slug,
            message: res.error ?? "batch_translate_failed",
          });
          continue;
        }

        for (const item of list) {
          const hit = res.map.get(item.skillId.toLowerCase());
          if (!hit) continue;
          item.descriptionZh = hit.zh;
          item.descriptionEn = hit.en;
          wfUpdatedSkills += 1;
        }
      }

      if (wfUpdatedSkills > 0) {
        if (dryRun) {
          const sample = list[0];
          process.stdout.write(
            `[dry-run] ${wf.slug}: 翻译 ${wfUpdatedSkills}/${list.length} 个 Skill（示例 ${sample?.skillId}: ${sample?.descriptionZh}）\n`
          );
        } else {
          await db
            .update(entries)
            .set({
              repoSkills: list,
              updatedAt: new Date(),
            })
            .where(eq(entries.id, wf.id));
        }
        updatedWorkflows += 1;
        updatedSkillsTotal += wfUpdatedSkills;
      }
    }

    const status: "success" | "partial" | "failed" =
      errors.length === 0
        ? "success"
        : updatedWorkflows > 0
          ? "partial"
          : "failed";

    if (!dryRun && updatedWorkflows > 0) {
      await db.insert(syncRuns).values({
        source: "workflow_repo_skills_i18n",
        status,
        updatedCount: updatedSkillsTotal,
        errorSummary: errors.slice(0, 50),
        startedAt,
        finishedAt: new Date(),
      });
      await triggerRevalidate();
    }

    process.stdout.write(
      `[workflow:repo-skills-i18n] 完成：状态=${status}, 工作流=${updatedWorkflows}/${targets.length}, 补齐子 Skill 备注=${updatedSkillsTotal} 条, 异常=${errors.length}\n`
    );

    return {
      status,
      queuedCount: targets.length,
      enrichedCount: updatedWorkflows,
      skippedCount: 0,
      errors,
    };
  } finally {
    if (closePoolWhenDone) {
      await closeDbPool();
    }
  }
}

const isDirectEntry =
  typeof process !== "undefined" &&
  process.argv[1]?.endsWith("enrich-entries.ts");

if (isDirectEntry) {
  const dryRun = process.argv.includes("--dry-run");
  const upgradeSkillDemosOnly = process.argv.includes("--upgrade-skill-demos");
  const enrichRepoSkillsOnly = process.argv.includes("--enrich-repo-skills");
  const limitIdx = process.argv.indexOf("--limit");
  const limitArg =
    limitIdx !== -1 ? Number.parseInt(process.argv[limitIdx + 1] ?? "", 10) : NaN;
  const slugIdx = process.argv.indexOf("--slug");
  const onlySlugs =
    slugIdx !== -1 && process.argv[slugIdx + 1]
      ? process.argv[slugIdx + 1].split(",").map((s) => s.trim()).filter(Boolean)
      : undefined;

  const runner = enrichRepoSkillsOnly
    ? enrichWorkflowRepoSkillDescriptions
    : upgradeSkillDemosOnly
      ? upgradeAutoSkillBeforeAfter
      : runAutoEnrichment;

  runner({
    limit: Number.isFinite(limitArg) && limitArg > 0 ? limitArg : 200,
    dryRun,
    onlySlugs,
    closePoolWhenDone: true,
  }).catch((error) => {
    process.stderr.write(`[catalog:enrich] 异常退出: ${String(error)}\n`);
    process.exit(1);
  });
}

import fs from "node:fs";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";
import { parse, stringify } from "yaml";
import { z } from "zod";
import {
  auditEntryEnglishCompleteness,
  computeYamlSourceHash,
  containsCjk,
  findCjkPaths,
} from "../src/lib/i18n-integrity";
import {
  contentEntryYamlSchema,
  mcpSpecPayloadSchema,
  skillSpecPayloadSchema,
  workflowSpecPayloadSchema,
  type ContentEntryYaml,
} from "../src/lib/validators";
import type { EntryKind, EntrySpecPayload } from "../src/lib/types";

const TRANSLATE_MODEL = "gemini-3.5-flash-lite";
const KIND_FOLDERS: ReadonlyArray<{ folder: string; expectedKind: EntryKind }> = [
  { folder: "workflows", expectedKind: "workflow" },
  { folder: "mcps", expectedKind: "mcp" },
  { folder: "skills", expectedKind: "skill" },
];

const translatedEnvelopeSchema = z.object({
  name: z.string().min(1),
  summary: z.string().min(1),
  securityNote: z.string().min(1),
  verdict: z.string().min(1),
  pros: z.array(z.string().min(1)).min(1),
  pitfalls: z.array(z.string().min(1)).min(1),
  specPayload: z.discriminatedUnion("kind", [
    workflowSpecPayloadSchema,
    mcpSpecPayloadSchema,
    skillSpecPayloadSchema,
  ]),
});

type TranslatedEnvelope = z.infer<typeof translatedEnvelopeSchema>;

function buildTranslationJsonSchema(kind: EntryKind): Record<string, unknown> {
  let specSchema: Record<string, unknown>;
  if (kind === "workflow") {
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
      required: [
        "kind",
        "transport",
        "authType",
        "permissionLevel",
        "capabilities",
        "usageExamples",
      ],
    };
  } else {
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
  }

  return {
    type: "object",
    properties: {
      name: { type: "string" },
      summary: { type: "string" },
      securityNote: { type: "string" },
      verdict: { type: "string" },
      pros: { type: "array", items: { type: "string" } },
      pitfalls: { type: "array", items: { type: "string" } },
      specPayload: specSchema,
    },
    required: [
      "name",
      "summary",
      "securityNote",
      "verdict",
      "pros",
      "pitfalls",
      "specPayload",
    ],
  };
}

/**
 * 严格保留不可翻译的代码标识符（命令、slug、工具名、步骤序号），杜绝大模型意外改写技术符号
 */
function preserveTechnicalInvariants(
  zhSpec: EntrySpecPayload,
  enSpec: EntrySpecPayload
): EntrySpecPayload {
  if (zhSpec.kind === "workflow" && enSpec.kind === "workflow") {
    if (enSpec.phases.length !== zhSpec.phases.length) {
      throw new Error(
        `Workflow phase count mismatch: expected ${zhSpec.phases.length}, got ${enSpec.phases.length}`
      );
    }
    if (enSpec.glossary.length !== zhSpec.glossary.length) {
      throw new Error(
        `Workflow glossary count mismatch: expected ${zhSpec.glossary.length}, got ${enSpec.glossary.length}`
      );
    }
    return {
      ...enSpec,
      kind: "workflow",
      phases: enSpec.phases.map((phase, idx) => ({
        ...phase,
        step: zhSpec.phases[idx].step,
        installCmd: zhSpec.phases[idx].installCmd,
        linkedSlugs: zhSpec.phases[idx].linkedSlugs,
      })),
    };
  }

  if (zhSpec.kind === "mcp" && enSpec.kind === "mcp") {
    if (enSpec.capabilities.length !== zhSpec.capabilities.length) {
      throw new Error(
        `MCP capability count mismatch: expected ${zhSpec.capabilities.length}, got ${enSpec.capabilities.length}`
      );
    }
    return {
      ...enSpec,
      kind: "mcp",
      capabilities: enSpec.capabilities.map((cap, idx) => ({
        ...cap,
        // MCP 工具名若原本不含中文则原样锁定，避免被翻译改名
        tool: containsCjk(zhSpec.capabilities[idx].tool)
          ? cap.tool
          : zhSpec.capabilities[idx].tool,
      })),
    };
  }

  if (zhSpec.kind === "skill" && enSpec.kind === "skill") {
    if (enSpec.rules.length !== zhSpec.rules.length) {
      throw new Error(
        `Skill rule count mismatch: expected ${zhSpec.rules.length}, got ${enSpec.rules.length}`
      );
    }
    return {
      ...enSpec,
      kind: "skill",
      beforeAfter: {
        ...enSpec.beforeAfter,
        // 锁定视觉展示类型与中文源一致，防止大模型意外改写枚举
        ...(zhSpec.beforeAfter.visualKind
          ? { visualKind: zhSpec.beforeAfter.visualKind }
          : {}),
      },
    };
  }

  throw new Error(`Kind mismatch between source (${zhSpec.kind}) and translated (${enSpec.kind})`);
}

async function translateEntryWithGemini(
  ai: GoogleGenAI,
  item: ContentEntryYaml
): Promise<TranslatedEnvelope> {
  const schema = buildTranslationJsonSchema(item.kind);
  const sourceJson = JSON.stringify(
    {
      slug: item.slug,
      kind: item.kind,
      repoKey: item.repoKey,
      name: item.name,
      summaryZh: item.summaryZh,
      securityNoteZh: item.securityNoteZh,
      verdictZh: item.detail.verdictZh,
      prosZh: item.detail.prosZh,
      pitfallsZh: item.detail.pitfallsZh,
      specPayloadZh: item.detail.specPayloadZh,
    },
    null,
    2
  );

  const prompt = `You are a principal developer documentation editor translating SpecRank (an AI coding workflow, MCP, and Agent Skill leaderboard) from Simplified Chinese into crisp, idiomatic, native-sounding technical English.

Strict rules:
1. Output 100% pure English prose. ZERO Chinese characters (CJK) are allowed anywhere in the output.
2. Preserve ALL CLI commands, slash commands, flags, file names, environment variables, MCP tool names, skill identifiers, repo keys, and linkedSlugs EXACTLY verbatim (e.g., \`npx skills add ...\`, \`/pstack:plan\`, \`grill-with-docs\`, \`SKILL.md\`, \`CLAUDE.md\`, \`verify-before-completion\`).
3. Keep array lengths identical to the Chinese source:
   - Workflow: exact same number of \`phases\`, \`glossary\`, \`stepChain\`, \`whenToUse\`, \`whenNotToUse\`.
   - MCP: exact same number of \`capabilities\` and \`usageExamples\`.
   - Skill: exact same number of \`rules\`, and if \`beforeAfter\` includes \`prompt\`, \`impactSummary\`, \`visualKind\`, \`beforeSnippet\`, \`afterSnippet\`, \`beforePoints\`, \`afterPoints\`, translate ALL of them accurately into English while keeping code syntax, CLI commands, and identifiers intact (translate only code comments/messages inside snippets so ZERO Chinese characters remain).
4. Tone: concise, sharp, engineering-first (like Stripe / Vercel / Linear docs). No marketing fluff.
5. For \`name\`: if the Chinese title appends a Chinese subtitle (e.g., "gstack 研发团队工作流"), use a natural concise English title (e.g., "gstack Engineering Team Workflow"). If it's already an English identifier (e.g., "Context7 MCP", "systematic-debugging"), keep it verbatim.

Source Chinese YAML content:
${sourceJson}`;

  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await ai.interactions.create({
        model: TRANSLATE_MODEL,
        input:
          attempt === 0
            ? prompt
            : `${prompt}\n\nIMPORTANT RETRY NOTE: Previous output failed validation (${String(lastError)}). Double-check array counts and ensure ZERO Chinese characters remain anywhere.`,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema,
        },
      });

      const rawText = response.output_text?.trim();
      if (!rawText) {
        throw new Error("Empty response from Gemini Interactions API");
      }

      const rawJson = JSON.parse(rawText) as unknown;
      const parsed = translatedEnvelopeSchema.parse(rawJson);
      const safeSpec = preserveTechnicalInvariants(
        item.detail.specPayloadZh,
        parsed.specPayload
      );
      const merged: TranslatedEnvelope = { ...parsed, specPayload: safeSpec };

      const cjkLeaks = findCjkPaths(merged);
      if (cjkLeaks.length > 0) {
        throw new Error(`Leftover CJK characters detected at: ${cjkLeaks.join(", ")}`);
      }
      return merged;
    } catch (err) {
      lastError = err;
      const waitMs = 1500 * (attempt + 1);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(`Translation failed for ${item.slug}: ${String(lastError)}`);
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const force = args.includes("--force");
  const onlyArg = args.find((a) => a.startsWith("--only="));
  const onlySet = onlyArg
    ? new Set(
        onlyArg
          .slice("--only=".length)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      )
    : null;

  const filesToInspect: Array<{ fullPath: string; relPath: string }> = [];
  for (const { folder } of KIND_FOLDERS) {
    const dir = path.join(process.cwd(), "content", folder);
    if (!fs.existsSync(dir)) continue;
    for (const fileName of fs.readdirSync(dir).sort()) {
      if (!fileName.endsWith(".yaml") && !fileName.endsWith(".yml")) continue;
      filesToInspect.push({
        fullPath: path.join(dir, fileName),
        relPath: `content/${folder}/${fileName}`,
      });
    }
  }

  const pending: Array<{
    fullPath: string;
    relPath: string;
    item: ContentEntryYaml;
    sourceHash: string;
    reason: string;
  }> = [];

  for (const file of filesToInspect) {
    const parsedRaw = parse(fs.readFileSync(file.fullPath, "utf8"));
    const item = contentEntryYamlSchema.parse(parsedRaw);
    if (onlySet && !onlySet.has(item.slug)) continue;

    const sourceHash = computeYamlSourceHash(item);
    const existingEn = item.detail.i18n.en;
    if (existingEn?.manualLocked && !force) {
      process.stdout.write(`[skip:locked] ${item.slug}\n`);
      continue;
    }

    const issues = auditEntryEnglishCompleteness(item);
    const hasPreviousHash = Boolean(existingEn?.sourceHash);
    const hashChanged = existingEn?.sourceHash !== sourceHash;

    if (!force && issues.length === 0 && !hashChanged) {
      process.stdout.write(`[skip:fresh]  ${item.slug} (${sourceHash})\n`);
      continue;
    }

    const reason = force
      ? "force"
      : issues.length > 0
        ? `incomplete(${issues[0]})`
        : !hasPreviousHash
          ? "stamp_hash_only"
          : "sourceHash_changed";
    pending.push({ ...file, item, sourceHash, reason });
  }

  process.stdout.write(
    `[content:translate] 扫描 ${filesToInspect.length} 条精编 YAML，待翻译/补全 ${pending.length} 条。\n`
  );

  if (dryRun || pending.length === 0) {
    for (const p of pending) {
      process.stdout.write(`  - ${p.item.slug} (${p.relPath}) -> ${p.reason}\n`);
    }
    return;
  }

  const needsGemini = pending.some((job) => job.reason !== "stamp_hash_only");
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (needsGemini && !apiKey) {
    throw new Error(
      "未设置 GEMINI_API_KEY 环境变量，无法执行自动补译（仅查看待翻译清单请加 --dry-run）"
    );
  }

  const ai = apiKey ? new GoogleGenAI({ apiKey }) : null;
  let updatedCount = 0;

  for (const job of pending) {
    // 已有完整手写英文但首次接入指纹机制时，保留原英文稿仅写入 sourceHash
    if (job.reason === "stamp_hash_only" && job.item.detail.i18n.en) {
      const stamped: ContentEntryYaml = {
        ...job.item,
        detail: {
          ...job.item.detail,
          i18n: {
            ...job.item.detail.i18n,
            en: {
              ...job.item.detail.i18n.en,
              sourceHash: job.sourceHash,
            },
          },
        },
      };
      const validated = contentEntryYamlSchema.parse(stamped);
      fs.writeFileSync(
        job.fullPath,
        stringify(validated, {
          lineWidth: 0,
          defaultStringType: "PLAIN",
          defaultKeyType: "PLAIN",
        }),
        "utf8"
      );
      updatedCount += 1;
      process.stdout.write(
        `[stamp] ${job.relPath} (保留已有英文稿并写入 sourceHash=${job.sourceHash})\n`
      );
      continue;
    }

    process.stdout.write(
      `[translate] 开始翻译 ${job.item.slug} (${job.item.kind}, ${job.reason})...\n`
    );
    const translated = await translateEntryWithGemini(ai!, job.item);

    // 默认保留已有精校的顶层英文摘要/优缺点（若完整且非 --force），仅补齐缺失部分与 specPayload
    const prevMainEn = job.item.i18n.en;
    const prevDetailEn = job.item.detail.i18n.en;
    const keepPrevMain = !force && prevMainEn && findCjkPaths(prevMainEn).length === 0;
    const keepPrevDetailMeta =
      !force &&
      prevDetailEn?.verdict &&
      prevDetailEn?.pros?.length &&
      prevDetailEn?.pitfalls?.length &&
      findCjkPaths({
        verdict: prevDetailEn.verdict,
        pros: prevDetailEn.pros,
        pitfalls: prevDetailEn.pitfalls,
      }).length === 0;

    const nextYamlObj: ContentEntryYaml = {
      ...job.item,
      i18n: {
        ...job.item.i18n,
        en: {
          ...(keepPrevMain ? prevMainEn : {}),
          name:
            (keepPrevMain && prevMainEn?.name) ||
            (containsCjk(job.item.name) ? translated.name : job.item.name),
          summary: (keepPrevMain && prevMainEn?.summary) || translated.summary,
          securityNote:
            (keepPrevMain && prevMainEn?.securityNote) ||
            translated.securityNote,
          ...(prevMainEn?.sourceType ? { sourceType: prevMainEn.sourceType } : {}),
        },
      },
      detail: {
        ...job.item.detail,
        i18n: {
          ...job.item.detail.i18n,
          en: {
            verdict:
              (keepPrevDetailMeta && prevDetailEn?.verdict) ||
              translated.verdict,
            pros:
              (keepPrevDetailMeta && prevDetailEn?.pros) || translated.pros,
            pitfalls:
              (keepPrevDetailMeta && prevDetailEn?.pitfalls) ||
              translated.pitfalls,
            specPayload: translated.specPayload,
            sourceHash: job.sourceHash,
            ...(prevDetailEn?.manualLocked ? { manualLocked: true } : {}),
          },
        },
      },
    };

    // 写盘前执行双重门禁校验：Schema 校验 + 英文完整度/零中文泄漏校验
    const validated = contentEntryYamlSchema.parse(nextYamlObj);
    const postIssues = auditEntryEnglishCompleteness(validated);
    if (postIssues.length > 0) {
      throw new Error(
        `翻译后门禁校验失败 (${job.item.slug}): ${postIssues.join("; ")}`
      );
    }

    const serialized = stringify(validated, {
      lineWidth: 0,
      defaultStringType: "PLAIN",
      defaultKeyType: "PLAIN",
    });
    fs.writeFileSync(job.fullPath, serialized, "utf8");
    updatedCount += 1;
    process.stdout.write(
      `[done] ${job.relPath} (sourceHash=${job.sourceHash})\n`
    );
  }

  process.stdout.write(
    `[content:translate] 全部完成：已更新 ${updatedCount} / ${pending.length} 条精编 YAML。\n`
  );
}

main().catch((err) => {
  console.error("[content:translate] failed:", err);
  process.exit(1);
});

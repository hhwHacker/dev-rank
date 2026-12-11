import crypto from "node:crypto";
import type { ContentEntryYaml } from "@/lib/validators";

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

/**
 * 检测字符串中是否包含意外残留的中文汉字
 */
export function containsCjk(value: string): boolean {
  return CJK_RE.test(value);
}

/**
 * 递归规范化对象键序，确保相同中文源内容始终生成一致的 SHA-256 指纹
 */
function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(
      ([a], [b]) => a.localeCompare(b)
    );
    return Object.fromEntries(entries.map(([k, v]) => [k, canonicalize(v)]));
  }
  return value;
}

/**
 * 计算精编 YAML 中文源字段的稳定内容指纹（16 位 hex），供 content:translate 做增量重译判断
 */
export function computeYamlSourceHash(item: ContentEntryYaml): string {
  const sourceSlice = {
    name: item.name,
    summaryZh: item.summaryZh,
    securityNoteZh: item.securityNoteZh,
    verdictZh: item.detail.verdictZh,
    prosZh: item.detail.prosZh,
    pitfallsZh: item.detail.pitfallsZh,
    specPayloadZh: item.detail.specPayloadZh,
  };
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(canonicalize(sourceSlice)))
    .digest("hex")
    .slice(0, 16);
}

/**
 * 递归收集对象中所有包含中文汉字的字段路径（用于门禁拦截英文块中的残留中文）
 */
export function findCjkPaths(value: unknown, prefix = ""): string[] {
  if (typeof value === "string") {
    return containsCjk(value) ? [prefix || "(root)"] : [];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, index) =>
      findCjkPaths(item, `${prefix}[${index}]`)
    );
  }
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).flatMap(
      ([key, val]) => findCjkPaths(val, prefix ? `${prefix}.${key}` : key)
    );
  }
  return [];
}

/**
 * 校验单条精编 YAML 的英文翻译完整度与纯净度（无缺漏字段、无残留中文、结构对齐）
 */
export function auditEntryEnglishCompleteness(
  item: ContentEntryYaml
): string[] {
  const issues: string[] = [];
  const enMain = item.i18n.en;
  const enDetail = item.detail.i18n.en;

  if (!enMain?.summary?.trim()) {
    issues.push("缺少 i18n.en.summary");
  }
  if (!enMain?.securityNote?.trim()) {
    issues.push("缺少 i18n.en.securityNote");
  }
  if (!enDetail?.verdict?.trim()) {
    issues.push("缺少 detail.i18n.en.verdict");
  }
  if (!enDetail?.pros?.length) {
    issues.push("缺少 detail.i18n.en.pros");
  }
  if (!enDetail?.pitfalls?.length) {
    issues.push("缺少 detail.i18n.en.pitfalls");
  }
  if (!enDetail?.specPayload) {
    issues.push("缺少 detail.i18n.en.specPayload");
  } else {
    // 校验结构化明细与中文源长度一致，防止漏译工作流步骤或 MCP 工具
    const zhSpec = item.detail.specPayloadZh;
    const enSpec = enDetail.specPayload;
    if (zhSpec.kind === "workflow" && enSpec.kind === "workflow") {
      if (enSpec.phases.length !== zhSpec.phases.length) {
        issues.push(
          `英文工作流阶段数 (${enSpec.phases.length}) 与中文 (${zhSpec.phases.length}) 不一致`
        );
      }
      if (enSpec.glossary.length !== zhSpec.glossary.length) {
        issues.push(
          `英文词典条目数 (${enSpec.glossary.length}) 与中文 (${zhSpec.glossary.length}) 不一致`
        );
      }
    } else if (zhSpec.kind === "mcp" && enSpec.kind === "mcp") {
      if (enSpec.capabilities.length !== zhSpec.capabilities.length) {
        issues.push(
          `英文 MCP 能力条目数 (${enSpec.capabilities.length}) 与中文 (${zhSpec.capabilities.length}) 不一致`
        );
      }
    } else if (zhSpec.kind === "skill" && enSpec.kind === "skill") {
      if (enSpec.rules.length !== zhSpec.rules.length) {
        issues.push(
          `英文 Skill 规则条数 (${enSpec.rules.length}) 与中文 (${zhSpec.rules.length}) 不一致`
        );
      }
    }
  }

  for (const leakPath of findCjkPaths(enMain, "i18n.en")) {
    issues.push(`英文字段残留中文字符: ${leakPath}`);
  }
  for (const leakPath of findCjkPaths(enDetail, "detail.i18n.en")) {
    issues.push(`英文详情字段残留中文字符: ${leakPath}`);
  }

  return issues;
}

function extractPlaceholders(template: string): string[] {
  return Array.from(template.matchAll(/\{(\w+)\}/g))
    .map((m) => m[1])
    .sort();
}

/**
 * 递归校验两份 UI 多语言字典（zh.json / en.json）的键结构与占位符 100% 对称
 */
export function auditMessagesParity(
  zhDict: Record<string, unknown>,
  enDict: Record<string, unknown>,
  prefix = ""
): string[] {
  const issues: string[] = [];
  const allKeys = new Set([...Object.keys(zhDict), ...Object.keys(enDict)]);

  for (const key of Array.from(allKeys).sort()) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    const zhVal = zhDict[key];
    const enVal = enDict[key];

    if (zhVal === undefined) {
      issues.push(`messages/zh.json 缺少键: ${fullKey}`);
      continue;
    }
    if (enVal === undefined) {
      issues.push(`messages/en.json 缺少键: ${fullKey}`);
      continue;
    }

    const zhIsObj = Boolean(zhVal && typeof zhVal === "object" && !Array.isArray(zhVal));
    const enIsObj = Boolean(enVal && typeof enVal === "object" && !Array.isArray(enVal));
    if (zhIsObj !== enIsObj) {
      issues.push(`键类型不匹配: ${fullKey}`);
      continue;
    }

    if (zhIsObj && enIsObj) {
      issues.push(
        ...auditMessagesParity(
          zhVal as Record<string, unknown>,
          enVal as Record<string, unknown>,
          fullKey
        )
      );
    } else if (typeof zhVal === "string" && typeof enVal === "string") {
      const zhVars = extractPlaceholders(zhVal).join(",");
      const enVars = extractPlaceholders(enVal).join(",");
      if (zhVars !== enVars) {
        issues.push(`占位符不一致 (${fullKey}): zh=[${zhVars}] vs en=[${enVars}]`);
      }
      // 允许语言切换标签本身（如 nav.langZh = "中文"）保留汉字，其余英文文案禁止残留中文
      if (fullKey !== "nav.langZh" && containsCjk(enVal)) {
        issues.push(`messages/en.json 残留中文字符: ${fullKey}`);
      }
    }
  }

  return issues;
}

import zhMessages from "../../messages/zh.json";
import enMessages from "../../messages/en.json";
import { routing } from "@/i18n/routing";
import type { EntryKind, Locale } from "@/lib/types";

export const SUPPORTED_LOCALES: readonly Locale[] = routing.locales;
export const DEFAULT_LOCALE: Locale = routing.defaultLocale;
export const LOCALE_COOKIE_NAME = "NEXT_LOCALE";

// 榜单与投稿共用的标准研发场景列表（前端工程后紧跟后端工程）
export const SCENARIO_KEYS = [
  "全流程研发",
  "前端工程",
  "后端工程",
  "测试与调试",
  "代码协作",
  "架构重构",
  "数据库",
  "文档查询",
] as const;

export type Messages = typeof zhMessages;

export function isValidLocale(input: string | undefined): input is Locale {
  return input === "zh" || input === "en";
}

export function resolveLocale(input: string | undefined): Locale {
  return isValidLocale(input) ? input : DEFAULT_LOCALE;
}

export function getMessages(locale: Locale): Messages {
  return locale === "en" ? enMessages : zhMessages;
}

/**
 * 简单占位符插值，如 formatMessage("共 {count} 条", { count: 16 })
 */
export function formatMessage(
  template: string,
  params: Record<string, string | number>
): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    params[key] !== undefined ? String(params[key]) : `{${key}}`
  );
}

/**
 * 构造面向用户的干净链接：中文走根路径（无 /zh 前缀），英文统一走 /en 前缀
 */
export function buildLocalePath(locale: Locale, subPath = ""): string {
  const normalized = subPath.startsWith("/") ? subPath : subPath ? `/${subPath}` : "";
  if (locale === "zh") {
    return normalized || "/";
  }
  return normalized === "/" || !normalized ? "/en" : `/en${normalized}`;
}

/**
 * 根据条目类型生成专属详情页路径
 */
export function buildEntryDetailPath(
  locale: Locale,
  kind: EntryKind,
  slug: string
): string {
  const segment =
    kind === "workflow" ? "workflows" : kind === "mcp" ? "mcps" : "skills";
  return buildLocalePath(locale, `/${segment}/${slug}`);
}

/**
 * 去除路径前缀 /en 或 /zh，还原规范化无语言前缀的基础路径（如 /en/workflows/gstack -> /workflows/gstack）
 */
export function stripLocalePrefix(pathname: string): string {
  const clean = pathname.trim() || "/";
  if (clean === "/en" || clean === "/zh") {
    return "/";
  }
  if (clean.startsWith("/en/")) {
    return clean.slice(3) || "/";
  }
  if (clean.startsWith("/zh/")) {
    return clean.slice(3) || "/";
  }
  return clean.startsWith("/") ? clean : `/${clean}`;
}

/**
 * 构造语言切换后的目标路径（保留原始业务路径，中文走无前缀，英文走 /en 前缀）
 */
export function buildSwitchedPathname(
  currentPathname: string,
  nextLocale: Locale
): string {
  const basePath = stripLocalePrefix(currentPathname);
  return buildLocalePath(nextLocale, basePath);
}

/**
 * 构造工作流完整 Skill 清单独立子页面路径（如 /workflows/gstack/skills）
 */
export function buildWorkflowSkillsPath(locale: Locale, slug: string): string {
  return buildLocalePath(locale, `/workflows/${slug}/skills`);
}

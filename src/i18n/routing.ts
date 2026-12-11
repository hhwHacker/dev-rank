import { defineRouting } from "next-intl/routing";

/**
 * SpecRank 双语路由配置：
 * - 中文作为默认语言走干净根路径（/、/workflows/...），英文统一使用 /en 前缀
 * - 开启 localeDetection：优先读取 NEXT_LOCALE Cookie，首次访问按浏览器 Accept-Language 自动分流
 */
export const routing = defineRouting({
  locales: ["zh", "en"],
  defaultLocale: "zh",
  localePrefix: "as-needed",
  localeDetection: true,
});

export type AppLocale = (typeof routing.locales)[number];

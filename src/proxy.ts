import type { NextRequest } from "next/server";
import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

const humanIntlMiddleware = createMiddleware(routing);

// 对搜索引擎爬虫与社交卡片抓取器关闭 Accept-Language 自动重定向，严格按请求 URL 直出 200，避免中文根路径被 307 跳走
const crawlerIntlMiddleware = createMiddleware({
  ...routing,
  localeDetection: false,
});

const KNOWN_CRAWLER_UA =
  /googlebot|google-inspectiontool|bingbot|applebot|duckduckbot|baiduspider|yandexbot|slurp|sogou|bytespider|oai-searchbot|chatgpt-user|gptbot|perplexitybot|claude-searchbot|claudebot|facebookexternalhit|twitterbot|linkedinbot|slackbot|discordbot|telegrambot|whatsapp|ahrefsbot|semrushbot|screaming frog/i;

/**
 * Next.js 16 路由代理（基于 next-intl）：
 * - 人类访问：中文走根路径、英文走 /en，优先读取 NEXT_LOCALE Cookie，首次无 Cookie 按浏览器语言分流
 * - 爬虫访问：严格按 URL 语种直出 200（保留 /zh -> / 规范化去重与 HTTP Link hreflang 头），确保国际 SEO 抓取稳定
 */
export default function proxy(request: NextRequest) {
  const userAgent = request.headers.get("user-agent") ?? "";
  if (KNOWN_CRAWLER_UA.test(userAgent)) {
    return crawlerIntlMiddleware(request);
  }
  return humanIntlMiddleware(request);
}

export const config = {
  matcher: [
    // 排除 API、内部静态资源、Next.js 元数据图像路由及带扩展名静态文件
    "/((?!api|_next|_vercel|icon$|icon/|apple-icon|opengraph-image|twitter-image|sitemap\\.xml|robots\\.txt|.*\\..*).*)",
  ],
};

import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

/**
 * Next.js 16 路由代理（基于 next-intl）：
 * - 中文走干净根路径（/、/workflows/...），英文统一走 /en 前缀
 * - 自动读取并维护 NEXT_LOCALE Cookie，首次无 Cookie 访问按浏览器 Accept-Language 分流
 * - 访问 /zh 前缀时自动规范化重定向回无前缀路径，避免 SEO 重复收录
 */
export default createMiddleware(routing);

export const config = {
  matcher: [
    // 排除 API、内部静态资源、Next.js 元数据图像路由及带扩展名静态文件
    "/((?!api|_next|_vercel|icon$|icon/|apple-icon|opengraph-image|twitter-image|sitemap\\.xml|robots\\.txt|.*\\..*).*)",
  ],
};

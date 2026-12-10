import { NextRequest, NextResponse } from "next/server";

const PUBLIC_FILE_RE = /\.(?:ico|png|jpg|jpeg|svg|webp|txt|xml|json|css|js|map)$/i;

/**
 * Next.js 16 路由代理：
 * - 中文作为默认语言使用干净根路径（/、/workflows/...），内部无感重写至 /zh/...
 * - 英文显式保留 /en 前缀（/en、/en/workflows/...）
 * - 手动访问 /zh 前缀时 308 规范化重定向回无前缀路径，避免 SEO 重复收录
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api") ||
    pathname === "/sitemap.xml" ||
    pathname === "/robots.txt" ||
    pathname.startsWith("/icon") ||
    pathname.startsWith("/apple-icon") ||
    pathname.startsWith("/opengraph-image") ||
    pathname.startsWith("/twitter-image") ||
    PUBLIC_FILE_RE.test(pathname)
  ) {
    return NextResponse.next();
  }

  if (pathname === "/en" || pathname.startsWith("/en/")) {
    return NextResponse.next();
  }

  if (pathname === "/zh" || pathname.startsWith("/zh/")) {
    const stripped = pathname.replace(/^\/zh/, "") || "/";
    return NextResponse.redirect(
      new URL(`${stripped}${search}`, request.url),
      308
    );
  }

  const rewriteUrl = request.nextUrl.clone();
  rewriteUrl.pathname = pathname === "/" ? "/zh" : `/zh${pathname}`;
  return NextResponse.rewrite(rewriteUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};

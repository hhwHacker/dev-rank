import Link from "next/link";
import "./globals.css";

/**
 * 兜底根级 404（仅在请求未命中 [locale] 段时触发）
 */
export default function RootNotFoundPage() {
  return (
    <html lang="en">
      <body className="antialiased">
        <main className="min-h-screen bg-[var(--background)] text-[var(--foreground)] flex items-center justify-center px-4">
          <div className="surface-panel max-w-md w-full p-8 text-center">
            <span className="step-badge tabular-nums">404</span>
            <h1 className="mt-4 text-xl font-semibold text-[var(--foreground)]">
              Page Not Found / 页面未找到
            </h1>
            <p className="mt-2 text-sm text-[var(--muted-foreground)]">
              This workflow, MCP, or Skill link may have moved or is not yet indexed.
            </p>
            <div className="mt-6 flex items-center justify-center gap-3">
              <Link href="/" className="primary-btn">
                返回中文榜单
              </Link>
              <Link href="/en" className="secondary-btn">
                English Board
              </Link>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}

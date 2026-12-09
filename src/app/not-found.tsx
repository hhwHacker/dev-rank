import Link from "next/link";

export default function NotFoundPage() {
  return (
    <main className="min-h-screen bg-[var(--background)] text-[var(--foreground)] flex items-center justify-center px-4">
      <div className="surface-panel max-w-md w-full p-8 text-center">
        <span className="step-badge tabular-nums">404</span>
        <h1 className="mt-4 text-xl font-semibold text-[var(--foreground)]">
          未找到对应榜单条目
        </h1>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">
          该工作流、MCP 或 Skill 链接可能已迁移或尚未收录。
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
  );
}

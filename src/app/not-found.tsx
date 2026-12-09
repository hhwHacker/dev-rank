import Link from "next/link";

export default function NotFoundPage() {
  return (
    <main className="min-h-screen bg-[#faf7f0] text-[#181715] flex items-center justify-center px-4">
      <div className="ink-panel max-w-md w-full p-8 text-center">
        <span className="step-badge tabular-nums">404</span>
        <h1 className="mt-4 text-xl font-extrabold text-[#181715]">
          未找到对应榜单条目
        </h1>
        <p className="mt-2 text-sm text-[#5a554c]">
          该工作流、MCP 或 Skill 链接可能已迁移或尚未收录。
        </p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <Link href="/" className="orange-btn">
            返回中文榜单
          </Link>
          <Link href="/en" className="ink-btn">
            English Board
          </Link>
        </div>
      </div>
    </main>
  );
}

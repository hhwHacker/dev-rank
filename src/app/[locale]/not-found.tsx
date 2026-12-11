import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

/**
 * 语言感知的 404 页面：自动跟随当前中文 / 英文路由展示对应文案并返回对应语言首页
 */
export default function LocalizedNotFoundPage() {
  const t = useTranslations("notFound");

  return (
    <main className="min-h-[calc(100vh-56px)] flex items-center justify-center px-4">
      <div className="surface-panel max-w-md w-full p-8 text-center">
        <span className="step-badge tabular-nums">404</span>
        <h1 className="mt-4 text-xl font-semibold text-[var(--foreground)]">
          {t("title")}
        </h1>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">
          {t("description")}
        </p>
        <div className="mt-6 flex items-center justify-center">
          <Link href="/" className="primary-btn">
            {t("backHome")}
          </Link>
        </div>
      </div>
    </main>
  );
}

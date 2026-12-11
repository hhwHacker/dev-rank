"use client";

import { useAppLocale } from "@/components/app-locale-provider";

/**
 * 顶部零延迟双语切换组件：
 * - 点击后 0ms 瞬切全站 UI、正文与地址栏 URL，不触发任何网络请求或重定向
 * - 自动同步写入 NEXT_LOCALE Cookie 与 <html lang>，刷新或分享链接均保持一致
 */
export function LocaleSwitcher() {
  const { locale, messages, setLocale } = useAppLocale();

  return (
    <div
      className="seg-group items-center shrink-0"
      role="group"
      aria-label={messages.nav.switchLanguageLabel}
    >
      <span
        className="inline-flex items-center justify-center pl-1.5 pr-1 text-[var(--muted-foreground)]"
        aria-hidden="true"
      >
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
          <circle
            cx="8"
            cy="8"
            r="6.25"
            stroke="currentColor"
            strokeWidth="1.35"
          />
          <path
            d="M1.95 8H14.05M8 1.75C9.65 3.45 10.5 5.6 10.5 8C10.5 10.4 9.65 12.55 8 14.25C6.35 12.55 5.5 10.4 5.5 8C5.5 5.6 6.35 3.45 8 1.75Z"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <button
        type="button"
        aria-pressed={locale === "zh"}
        onClick={() => setLocale("zh")}
        className="seg-btn"
      >
        {messages.nav.langZh}
      </button>
      <button
        type="button"
        aria-pressed={locale === "en"}
        onClick={() => setLocale("en")}
        className="seg-btn"
      >
        {messages.nav.langEn}
      </button>
    </div>
  );
}

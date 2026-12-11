"use client";

import { useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { usePathname, useRouter } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";

/**
 * 基于 next-intl 的顶部双语切换组件：
 * - 使用按钮触发 router.replace(..., { locale })，避免隐藏 _rsc 预取请求干扰首页零请求切 Tab
 * - 切换时保留当前路径与全部筛选查询参数（tab / scenario / q / page）
 * - 由 next-intl 自动同步 NEXT_LOCALE Cookie，刷新或下次访问持久记住语言偏好
 */
export function LocaleSwitcher() {
  const locale = useLocale() as AppLocale;
  const t = useTranslations("nav");
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  function handleSelect(nextLocale: AppLocale) {
    if (nextLocale === locale || isPending) return;

    // 优先读取 window.location.search，确保通过 history.replaceState 写入的筛选参数也完整带入新语言页
    const liveSearch =
      typeof window !== "undefined"
        ? window.location.search
        : searchParams.toString()
          ? `?${searchParams.toString()}`
          : "";
    const targetHref = liveSearch ? `${pathname}${liveSearch}` : pathname;

    startTransition(() => {
      router.replace(targetHref, { locale: nextLocale });
    });
  }

  return (
    <div
      className={`seg-group items-center shrink-0 transition-opacity ${
        isPending ? "opacity-65" : ""
      }`}
      role="group"
      aria-label={t("switchLanguageLabel")}
      aria-busy={isPending}
    >
      <span
        className="inline-flex items-center justify-center pl-1.5 pr-1 text-[var(--muted-foreground)]"
        aria-hidden="true"
      >
        <svg
          width="13"
          height="13"
          viewBox="0 0 16 16"
          fill="none"
          className={isPending ? "animate-spin" : undefined}
        >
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
        disabled={isPending}
        aria-pressed={locale === "zh"}
        onClick={() => handleSelect("zh")}
        className="seg-btn"
      >
        {t("langZh")}
      </button>
      <button
        type="button"
        disabled={isPending}
        aria-pressed={locale === "en"}
        onClick={() => handleSelect("en")}
        className="seg-btn"
      >
        {t("langEn")}
      </button>
    </div>
  );
}

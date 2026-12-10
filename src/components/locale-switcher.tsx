"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { LOCALE_COOKIE_NAME } from "@/lib/i18n";
import type { Locale } from "@/lib/types";

interface LocaleSwitcherProps {
  locale: Locale;
  ariaLabel: string;
}

/**
 * 顶部中/英双语切换组件：
 * - 切换时保留当前详情页路径与筛选查询参数
 * - 同步更新 <html lang> 与偏好 Cookie，确保无障碍与语言记忆一致
 */
export function LocaleSwitcher({ locale, ariaLabel }: LocaleSwitcherProps) {
  const pathname = usePathname() || "/";
  const searchParams = useSearchParams();

  useEffect(() => {
    document.documentElement.lang = locale === "en" ? "en" : "zh-CN";
  }, [locale]);

  const stripLocalePrefix = (path: string): string => {
    if (path === "/en" || path === "/zh") return "/";
    if (path.startsWith("/en/")) return path.slice(3);
    if (path.startsWith("/zh/")) return path.slice(3);
    return path;
  };

  const basePath = stripLocalePrefix(pathname);
  const query = searchParams.toString();
  const suffix = query ? `?${query}` : "";

  const zhHref = `${basePath}${suffix}`;
  const enHref = `${basePath === "/" ? "/en" : `/en${basePath}`}${suffix}`;

  const persistPreference = (nextLocale: Locale) => {
    document.cookie = `${LOCALE_COOKIE_NAME}=${nextLocale}; path=/; max-age=31536000; SameSite=Lax`;
  };

  return (
    <div className="seg-group shrink-0" role="group" aria-label={ariaLabel}>
      <Link
        href={zhHref}
        prefetch={false}
        aria-current={locale === "zh" ? "true" : undefined}
        onClick={() => persistPreference("zh")}
        className="seg-btn"
      >
        中
      </Link>
      <Link
        href={enHref}
        prefetch={false}
        aria-current={locale === "en" ? "true" : undefined}
        onClick={() => persistPreference("en")}
        className="seg-btn"
      >
        EN
      </Link>
    </div>
  );
}

"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { buildLocalePath, type Messages } from "@/lib/i18n";
import type { Locale } from "@/lib/types";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { SubmitDialog } from "@/components/submit-dialog";
import { ThemeToggle } from "@/components/theme-toggle";

interface SiteHeaderProps {
  locale: Locale;
  messages: Messages;
}

/**
 * 第一版单行毛玻璃顶栏：趋势徽标 + 品牌名 + 四大分类导航 + 主题切换 + 中英切换 + 推荐收录
 */
export function SiteHeader({ locale, messages }: SiteHeaderProps) {
  const [openSignal, setOpenSignal] = useState(0);

  return (
    <>
      <header className="site-header">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-6 min-w-0">
            <Link
              href={buildLocalePath(locale, "/")}
              className="flex items-center gap-2.5 text-[var(--foreground)] no-underline shrink-0"
            >
              <svg
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <rect
                  x="2"
                  y="2"
                  width="20"
                  height="20"
                  rx="6"
                  fill="var(--primary)"
                  fillOpacity="0.14"
                  stroke="var(--primary)"
                  strokeWidth="1.6"
                />
                <path
                  d="M7.5 15.5L10.5 12L13 14L16.5 8.5"
                  stroke="var(--primary)"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="16.5" cy="8.5" r="1.6" fill="var(--primary)" />
              </svg>
              <span className="text-base font-semibold tracking-tight">
                DevRank
              </span>
            </Link>

            <nav
              className="hidden md:flex items-center gap-5 text-[13px] font-medium text-[var(--muted-foreground)] shrink-0"
              aria-label={messages.tabs.ariaLabel}
            >
              <Link
                href={buildLocalePath(locale, "/")}
                className="hover:text-[var(--foreground)] transition-colors no-underline text-inherit"
              >
                {messages.nav.all}
              </Link>
              <Link
                href={`${buildLocalePath(locale, "/")}?tab=rising`}
                className="hover:text-[var(--foreground)] transition-colors no-underline text-inherit"
              >
                {messages.nav.rising}
              </Link>
              <Link
                href={`${buildLocalePath(locale, "/")}?tab=skill`}
                className="hover:text-[var(--foreground)] transition-colors no-underline text-inherit"
              >
                {messages.nav.skill}
              </Link>
              <Link
                href={`${buildLocalePath(locale, "/")}?tab=mcp`}
                className="hover:text-[var(--foreground)] transition-colors no-underline text-inherit"
              >
                {messages.nav.mcp}
              </Link>
              <Link
                href={`${buildLocalePath(locale, "/")}?tab=workflow`}
                className="hover:text-[var(--foreground)] transition-colors no-underline text-inherit"
              >
                {messages.nav.workflow}
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle
              switchToDarkLabel={messages.nav.switchToDark}
              switchToLightLabel={messages.nav.switchToLight}
            />

            <Suspense
              fallback={
                <span className="seg-group text-xs px-2 py-1 text-[var(--muted-foreground)]">
                  {locale === "zh" ? "中 / EN" : "EN / 中"}
                </span>
              }
            >
              <LocaleSwitcher
                locale={locale}
                ariaLabel={messages.nav.switchLanguageLabel}
              />
            </Suspense>

            <button
              type="button"
              onClick={() => setOpenSignal((n) => n + 1)}
              className="primary-btn shrink-0"
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
                className="hidden sm:inline"
              >
                <path
                  d="M8 3.25V12.75M3.25 8H12.75"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                />
              </svg>
              {messages.site.submitButton}
            </button>
          </div>
        </div>
      </header>

      <SubmitDialog messages={messages} openSignal={openSignal} />
    </>
  );
}

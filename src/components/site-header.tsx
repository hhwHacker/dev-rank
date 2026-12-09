"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { buildLocalePath, type Messages } from "@/lib/i18n";
import type { Locale } from "@/lib/types";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { SubmitDialog } from "@/components/submit-dialog";

interface SiteHeaderProps {
  locale: Locale;
  messages: Messages;
}

/**
 * 顶部单行出版物抬头导航：品牌标题 + 延伸黑线 + 四大分类入口 + 中英切换组件 + 橙色斜纹 + 推荐收录
 */
export function SiteHeader({ locale, messages }: SiteHeaderProps) {
  const [openSignal, setOpenSignal] = useState(0);

  return (
    <>
      <header className="editorial-header">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-14 flex items-center gap-2.5 sm:gap-4">
          <Link
            href={buildLocalePath(locale, "/")}
            className="text-[15px] font-extrabold tracking-tight text-[#181715] no-underline shrink-0"
          >
            <span className="sm:hidden">DevRank</span>
            <span className="hidden sm:inline">{messages.site.brand}</span>
          </Link>

          <div className="header-rule hidden sm:block" aria-hidden="true" />

          <nav
            className="hidden md:flex items-center gap-5 text-[13px] font-semibold text-[#5a554c] shrink-0"
            aria-label={messages.tabs.ariaLabel}
          >
            <Link
              href={buildLocalePath(locale, "/")}
              className="hover:text-[#181715] no-underline text-inherit"
            >
              {messages.nav.all}
            </Link>
            <Link
              href={`${buildLocalePath(locale, "/")}?tab=skill`}
              className="hover:text-[#181715] no-underline text-inherit"
            >
              {messages.nav.skill}
            </Link>
            <Link
              href={`${buildLocalePath(locale, "/")}?tab=mcp`}
              className="hover:text-[#181715] no-underline text-inherit"
            >
              {messages.nav.mcp}
            </Link>
            <Link
              href={`${buildLocalePath(locale, "/")}?tab=workflow`}
              className="hover:text-[#181715] no-underline text-inherit"
            >
              {messages.nav.workflow}
            </Link>
          </nav>

          {/* 参考设计标识：三条倾斜活力橙斜杠 /// */}
          <svg
            width="32"
            height="13"
            viewBox="0 0 36 14"
            fill="none"
            aria-hidden="true"
            className="hidden lg:block shrink-0"
          >
            <path d="M5 13L11 1H15.5L9.5 13H5Z" fill="#e86a22" />
            <path d="M15 13L21 1H25.5L19.5 13H15Z" fill="#e86a22" />
            <path d="M25 13L31 1H35.5L29.5 13H25Z" fill="#e86a22" />
          </svg>

          <div className="ml-auto sm:ml-0 flex items-center gap-2.5 shrink-0">
            <Suspense
              fallback={
                <span className="seg-group text-xs px-2 py-1 text-[#5a554c]">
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
              className="orange-btn shrink-0"
            >
              {messages.site.submitButton}
            </button>
          </div>
        </div>
      </header>

      <SubmitDialog messages={messages} openSignal={openSignal} />
    </>
  );
}

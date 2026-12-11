"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAppLocale } from "@/components/app-locale-provider";
import { BrandMark } from "@/components/brand-mark";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { SubmitDialog } from "@/components/submit-dialog";
import { ThemeToggle } from "@/components/theme-toggle";
import { buildLocalePath, stripLocalePrefix } from "@/lib/i18n";

/**
 * 极简单行毛玻璃顶栏：品牌徽标 + 主题切换 + 零延迟双语切换 + 推荐收录
 */
export function SiteHeader() {
  const { locale, messages } = useAppLocale();
  const [openSignal, setOpenSignal] = useState(0);
  const pathname = usePathname() || "/";
  const homePath = buildLocalePath(locale, "/");
  const isOnHome = stripLocalePrefix(pathname) === "/";

  // 已在首页时点击品牌标用 history.pushState 零网络请求回到综合榜顶部，避免触发 force-dynamic 服务端往返
  function handleLogoClick(event: React.MouseEvent<HTMLAnchorElement>) {
    if (
      !isOnHome ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    ) {
      return;
    }
    event.preventDefault();
    window.history.pushState(window.history.state, "", homePath);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <>
      <header className="site-header">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <Link
            href={homePath}
            prefetch={false}
            onClick={handleLogoClick}
            className="flex items-center gap-2.5 text-[var(--foreground)] no-underline shrink-0"
          >
            <BrandMark size={24} />
            <span className="text-base font-semibold tracking-tight">
              SpecRank
            </span>
          </Link>

          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle
              switchToDarkLabel={messages.nav.switchToDark}
              switchToLightLabel={messages.nav.switchToLight}
            />

            <LocaleSwitcher />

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

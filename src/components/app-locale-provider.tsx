"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  buildSwitchedPathname,
  getMessages,
  LOCALE_COOKIE_NAME,
  type Messages,
} from "@/lib/i18n";
import type { Locale } from "@/lib/types";

interface AppLocaleContextValue {
  locale: Locale;
  messages: Messages;
  setLocale: (nextLocale: Locale) => void;
}

const AppLocaleContext = createContext<AppLocaleContextValue | null>(null);

interface AppLocaleProviderProps {
  initialLocale: Locale;
  children: ReactNode;
}

/**
 * 双轨混合多语言上下文（SSR 保 SEO + 客户端 0ms 零请求瞬切）：
 * - 首次访问由服务端按路由直出对应语言 HTML（/ 为中文，/en 为英文）
 * - 站内点击切换语言时直接切换 React 状态，同步更新 NEXT_LOCALE Cookie、地址栏 URL 与 <html lang>，无需跨洋 RSC 往返
 */
export function AppLocaleProvider({
  initialLocale,
  children,
}: AppLocaleProviderProps) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);

  // 真实路由跳转到另一语言时，保持客户端上下文与服务端新路由同步
  useEffect(() => {
    setLocaleState(initialLocale);
  }, [initialLocale]);

  // 浏览器前进/后退时按地址栏路径还原对应语言，避免视图与 URL 错位
  useEffect(() => {
    const handlePopState = () => {
      const path = window.location.pathname;
      const fromUrl: Locale =
        path === "/en" || path.startsWith("/en/") ? "en" : "zh";
      setLocaleState(fromUrl);
      document.documentElement.lang = fromUrl === "en" ? "en" : "zh-CN";
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const setLocale = useCallback(
    (nextLocale: Locale) => {
      if (nextLocale === locale) return;

      setLocaleState(nextLocale);

      if (typeof document !== "undefined") {
        document.cookie = `${LOCALE_COOKIE_NAME}=${nextLocale}; Path=/; Max-Age=31536000; SameSite=Lax`;
        document.documentElement.lang = nextLocale === "en" ? "en" : "zh-CN";
      }

      if (typeof window !== "undefined") {
        const nextPathname = buildSwitchedPathname(
          window.location.pathname,
          nextLocale
        );
        const nextUrl = `${nextPathname}${window.location.search}${window.location.hash}`;
        const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
        if (nextUrl !== currentUrl) {
          window.history.replaceState(window.history.state, "", nextUrl);
        }
      }
    },
    [locale]
  );

  const value = useMemo<AppLocaleContextValue>(
    () => ({
      locale,
      messages: getMessages(locale),
      setLocale,
    }),
    [locale, setLocale]
  );

  return (
    <AppLocaleContext.Provider value={value}>
      {children}
    </AppLocaleContext.Provider>
  );
}

export function useAppLocale(): AppLocaleContextValue {
  const ctx = useContext(AppLocaleContext);
  if (!ctx) {
    throw new Error("useAppLocale must be used within AppLocaleProvider");
  }
  return ctx;
}

/**
 * 语言瞬切时同步更新浏览器标签页标题，确保地址栏、正文与标题三者一致
 */
export function useSyncDocumentTitle(title: string): void {
  useEffect(() => {
    if (typeof document !== "undefined" && title) {
      document.title = title;
    }
  }, [title]);
}

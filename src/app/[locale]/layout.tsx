import type { Metadata } from "next";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import "../globals.css";
import { AppLocaleProvider } from "@/components/app-locale-provider";
import { SiteHeader } from "@/components/site-header";
import { routing } from "@/i18n/routing";
import { getMessages } from "@/lib/i18n";

export function generateMetadata(): Metadata {
  const siteUrl = (
    process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"
  ).replace(/\/$/, "");
  const ogImageUrl = `${siteUrl}/opengraph-image`;

  return {
    metadataBase: new URL(siteUrl),
    openGraph: {
      siteName: "SpecRank",
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: "SpecRank · Developer AI Coding Leaderboard",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      images: [ogImageUrl],
    },
  };
}

// NOTE: 仅用于首屏渲染前同步已保存的主题偏好，避免明暗切换闪烁（FOUC）
const THEME_INIT_SCRIPT = `try{var s=localStorage.getItem("color-scheme");if(s==="light"||s==="dark"){var m=document.querySelector('meta[name="color-scheme"]');if(m)m.content=s;}}catch(e){}`;

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  // 向 next-intl 注册当前请求语言，确保静态预渲染与服务端组件共享同一 locale
  setRequestLocale(locale);
  const messages = getMessages(locale);

  return (
    <html lang={locale === "en" ? "en" : "zh-CN"} suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="antialiased">
        <NextIntlClientProvider locale={locale} messages={messages}>
          <AppLocaleProvider initialLocale={locale}>
            <div className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
              <SiteHeader />
              {children}
            </div>
          </AppLocaleProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { SiteHeader } from "@/components/site-header";
import {
  getMessages,
  isValidLocale,
  SUPPORTED_LOCALES,
} from "@/lib/i18n";

export function generateStaticParams() {
  return SUPPORTED_LOCALES.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isValidLocale(locale)) {
    notFound();
  }

  const messages = getMessages(locale);

  return (
    <div className="min-h-screen bg-[#faf7f0] text-[#181715]">
      <SiteHeader locale={locale} messages={messages} />
      {children}
    </div>
  );
}

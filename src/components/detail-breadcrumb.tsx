import Link from "next/link";
import { buildLocalePath, type Messages } from "@/lib/i18n";
import type { EntryKind, Locale } from "@/lib/types";

interface DetailBreadcrumbProps {
  locale: Locale;
  messages: Messages;
  kind: EntryKind;
  itemName: string;
  isFallbackToZh: boolean;
}

/**
 * 详情页顶部返回与面包屑导航，并在英文版内容回退中文时展示轻提示
 */
export function DetailBreadcrumb({
  locale,
  messages,
  kind,
  itemName,
  isFallbackToZh,
}: DetailBreadcrumbProps) {
  const homeHref = buildLocalePath(locale, "/");
  const categoryHref = `${homeHref}?tab=${kind}`;
  const categoryLabel = messages.kinds[kind];

  return (
    <div className="pb-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href={categoryHref} className="secondary-btn">
          {messages.detail.backToBoard}
        </Link>

        <nav
          aria-label="Breadcrumb"
          className="text-xs font-medium text-[var(--muted-foreground)]"
        >
          <Link
            href={homeHref}
            className="text-inherit hover:text-[var(--foreground)] no-underline"
          >
            {messages.detail.breadcrumbHome}
          </Link>
          <span className="mx-1.5">/</span>
          <Link
            href={categoryHref}
            className="text-inherit hover:text-[var(--foreground)] no-underline"
          >
            {categoryLabel}
          </Link>
          <span className="mx-1.5">/</span>
          <span className="text-[var(--foreground)] font-semibold">
            {itemName}
          </span>
        </nav>
      </div>

      {locale === "en" && isFallbackToZh && messages.detail.fallbackNotice && (
        <div className="rounded-lg border border-[var(--warning-border)] bg-[var(--warning-soft)] px-3.5 py-2 text-xs text-[var(--warning)]">
          {messages.detail.fallbackNotice}
        </div>
      )}
    </div>
  );
}

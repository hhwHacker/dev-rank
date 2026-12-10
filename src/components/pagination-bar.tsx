"use client";

interface PaginationBarProps {
  currentPage: number;
  totalPages: number;
  summaryText: string;
  ariaLabel: string;
  prevLabel: string;
  nextLabel: string;
  onPageChange: (nextPage: number) => void;
}

/**
 * 生成带省略号的紧凑页码序列（始终展示首尾页与当前页邻近页，避免窄屏换行）
 */
function buildPageTokens(
  currentPage: number,
  totalPages: number
): Array<number | "ellipsis"> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const pages = new Set<number>([
    1,
    totalPages,
    currentPage - 1,
    currentPage,
    currentPage + 1,
  ]);
  if (currentPage <= 3) {
    pages.add(2);
    pages.add(3);
    pages.add(4);
  }
  if (currentPage >= totalPages - 2) {
    pages.add(totalPages - 1);
    pages.add(totalPages - 2);
    pages.add(totalPages - 3);
  }

  const sorted = Array.from(pages)
    .filter((p) => p >= 1 && p <= totalPages)
    .sort((a, b) => a - b);

  const tokens: Array<number | "ellipsis"> = [];
  for (let i = 0; i < sorted.length; i += 1) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) {
      tokens.push("ellipsis");
    }
    tokens.push(sorted[i]);
  }
  return tokens;
}

/**
 * 极简无障碍数字分页栏：支持上下页、页码跳转与紧凑省略号折叠
 */
export function PaginationBar({
  currentPage,
  totalPages,
  summaryText,
  ariaLabel,
  prevLabel,
  nextLabel,
  onPageChange,
}: PaginationBarProps) {
  if (totalPages <= 1) {
    return null;
  }

  const tokens = buildPageTokens(currentPage, totalPages);

  return (
    <div className="mt-5 flex flex-col sm:flex-row items-center justify-between gap-3">
      <div className="text-xs text-[var(--muted-foreground)] tabular-nums">
        {summaryText}
      </div>

      <nav
        aria-label={ariaLabel}
        className="flex flex-wrap items-center justify-center gap-1.5"
      >
        <button
          type="button"
          className="page-btn"
          disabled={currentPage <= 1}
          onClick={() => onPageChange(currentPage - 1)}
        >
          {prevLabel}
        </button>

        {tokens.map((token, idx) =>
          token === "ellipsis" ? (
            <span
              key={`ellipsis-${idx}`}
              className="px-1 text-xs text-[var(--muted-foreground)] select-none"
              aria-hidden="true"
            >
              …
            </span>
          ) : (
            <button
              key={token}
              type="button"
              className="page-btn tabular-nums"
              aria-current={token === currentPage ? "page" : undefined}
              onClick={() => onPageChange(token)}
            >
              {token}
            </button>
          )
        )}

        <button
          type="button"
          className="page-btn"
          disabled={currentPage >= totalPages}
          onClick={() => onPageChange(currentPage + 1)}
        >
          {nextLabel}
        </button>
      </nav>
    </div>
  );
}

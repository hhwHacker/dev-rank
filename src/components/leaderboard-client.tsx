"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  buildEntryDetailPath,
  buildLocalePath,
  formatMessage,
  SCENARIO_KEYS,
  type Messages,
} from "@/lib/i18n";
import { formatPopularityCount } from "@/lib/scoring";
import type { LeaderboardEntryItem, Locale } from "@/lib/types";
import { CopyButton } from "@/components/copy-button";
import { PaginationBar } from "@/components/pagination-bar";
import { Sparkline } from "@/components/sparkline";

type BoardView = "all" | "skill" | "mcp" | "workflow";
type SortView = "recommended" | "rising" | "downloads" | "breakout";
type SortField = "overallScore" | "reviewScore" | "popularityCount" | "trend7d";
type SortDir = "ascending" | "descending";

interface LeaderboardClientProps {
  locale: Locale;
  messages: Messages;
  entries: LeaderboardEntryItem[];
}

const VALID_VIEWS: ReadonlySet<string> = new Set([
  "all",
  "skill",
  "mcp",
  "workflow",
]);
const VALID_SORT_VIEWS: ReadonlySet<string> = new Set([
  "recommended",
  "rising",
  "downloads",
  "breakout",
]);

const PAGE_SIZE = 20;
// 7 日飙升优先展示具备真实体量（>= 1000 安装/周下载/Star）的高增长项目，避免极低基数噪声霸榜
const RISING_MAINSTREAM_MIN_POP = 1000;

function parseBoardStateFromParams(searchParams: URLSearchParams): {
  view: BoardView;
  sortView: SortView;
} {
  const rawTab = searchParams.get("tab");
  const rawSort = searchParams.get("sort");
  const rawSub = searchParams.get("sub");

  // 向下兼容旧版 ?tab=rising 书签链接，自动映射到「综合榜 + 7 日飙升 / 下载量 Top / 新晋黑马」
  if (rawTab === "rising") {
    const rawKind = searchParams.get("kind");
    const mappedView: BoardView =
      rawKind && VALID_VIEWS.has(rawKind) ? (rawKind as BoardView) : "all";
    const mappedSort: SortView =
      rawSub === "top"
        ? "downloads"
        : rawSub === "breakout"
          ? "breakout"
          : "rising";
    return { view: mappedView, sortView: mappedSort };
  }

  const view: BoardView =
    rawTab && VALID_VIEWS.has(rawTab) ? (rawTab as BoardView) : "all";
  const sortView: SortView =
    rawSort && VALID_SORT_VIEWS.has(rawSort)
      ? (rawSort as SortView)
      : "recommended";
  return { view, sortView };
}

function parsePage(raw: string | null): number {
  const parsed = Number.parseInt(raw ?? "1", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

/**
 * 统一的榜单视角排序器：供表格页（综合榜 / Skill / MCP）与工作流卡片页共用
 */
function compareBySortField(
  a: LeaderboardEntryItem,
  b: LeaderboardEntryItem,
  field: SortField,
  sortDir: SortDir
): number {
  const factor = sortDir === "ascending" ? 1 : -1;

  if (field === "trend7d") {
    const aHasPosTrend = a.trend7d !== null && a.trend7d > 0;
    const bHasPosTrend = b.trend7d !== null && b.trend7d > 0;
    const aMainstream =
      aHasPosTrend && a.popularityCount >= RISING_MAINSTREAM_MIN_POP;
    const bMainstream =
      bHasPosTrend && b.popularityCount >= RISING_MAINSTREAM_MIN_POP;

    // 降序浏览「7 日飙升」时，具备真实体量（>= 1k）的高增长项目排在低基数样本之前
    if (sortDir === "descending" && aMainstream !== bMainstream) {
      return aMainstream ? -1 : 1;
    }

    const aTrend = a.trend7d ?? -999;
    const bTrend = b.trend7d ?? -999;
    if (aTrend !== bTrend) return factor * (aTrend - bTrend);

    const aDelta = a.delta7d ?? -1;
    const bDelta = b.delta7d ?? -1;
    if (aDelta !== bDelta) return bDelta - aDelta;
    return b.popularityCount - a.popularityCount;
  }

  if (field === "overallScore") {
    if (a.overallScore !== b.overallScore) {
      return factor * (a.overallScore - b.overallScore);
    }
    return b.popularityCount - a.popularityCount;
  }

  if (field === "reviewScore") {
    if ((a.reviewScore ?? -1) !== (b.reviewScore ?? -1)) {
      return factor * ((a.reviewScore ?? -1) - (b.reviewScore ?? -1));
    }
    return b.popularityCount - a.popularityCount;
  }

  // popularityCount（下载 / 安装量）
  if (a.popularityCount !== b.popularityCount) {
    return factor * (a.popularityCount - b.popularityCount);
  }
  return (b.delta7d ?? -1) - (a.delta7d ?? -1);
}

/**
 * 榜单主交互组件（极简第一版风格 · 分类与排序正交解耦）：
 * - 一级四大纯内容分类：综合榜 / Skill / MCP / 工作流
 * - 全站通用排序视角条：综合推荐 / 7 日飙升 / 下载量 Top / 新晋黑马（所有 Tab 一键切换）
 * - 纯前端本地状态 + window.history 零网络请求同步 URL，实现毫秒级切 Tab、切视角、筛选、搜索与分页
 */
export function LeaderboardClient({
  locale,
  messages,
  entries,
}: LeaderboardClientProps) {
  const router = useRouter();
  const boardBasePath = buildLocalePath(locale, "/");
  const searchParams = useSearchParams();
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const initial = parseBoardStateFromParams(searchParams);
  const [view, setView] = useState<BoardView>(initial.view);
  const [sortView, setSortView] = useState<SortView>(initial.sortView);
  const [scenario, setScenario] = useState<string>(
    () => searchParams.get("scenario") ?? "all"
  );
  const [requestedPage, setRequestedPage] = useState<number>(() =>
    parsePage(searchParams.get("page"))
  );
  const [query, setQuery] = useState<string>(() => searchParams.get("q") ?? "");
  const [manualSortField, setManualSortField] = useState<SortField | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>("descending");
  const [sortAnnouncement, setSortAnnouncement] = useState("");

  // 记录本组件最近写入的查询串，用于区分自身写入回声与外部 URL 变更（如顶栏导航或浏览器前进/后退）
  const lastWrittenQsRef = useRef<string>(searchParams.toString());

  useEffect(() => {
    const currentQs = searchParams.toString();
    const liveQs =
      typeof window !== "undefined"
        ? window.location.search.replace(/^\?/, "")
        : currentQs;
    if (currentQs !== liveQs || currentQs === lastWrittenQsRef.current) {
      return;
    }
    lastWrittenQsRef.current = currentQs;
    const parsed = parseBoardStateFromParams(searchParams);
    setView(parsed.view);
    setSortView(parsed.sortView);
    setManualSortField(null);
    setSortDir("descending");
    setScenario(searchParams.get("scenario") ?? "all");
    setRequestedPage(parsePage(searchParams.get("page")));
    setQuery(searchParams.get("q") ?? "");
  }, [searchParams]);

  function updateParams(
    patch: {
      tab?: BoardView | null;
      sort?: SortView | null;
      scenario?: string | null;
      q?: string | null;
      page?: number | null;
    },
    options: { resetPage?: boolean; historyMode?: "push" | "replace" } = {}
  ) {
    const nextView: BoardView =
      patch.tab !== undefined ? (patch.tab ?? "all") : view;
    const nextSortView: SortView =
      patch.sort !== undefined ? (patch.sort ?? "recommended") : sortView;
    const nextScenario: string =
      patch.scenario !== undefined ? (patch.scenario ?? "all") : scenario;
    const nextQueryTrimmed: string =
      patch.q !== undefined ? (patch.q ?? "").trim() : query.trim();
    const shouldResetPage =
      options.resetPage !== false && patch.page === undefined;
    const nextPage: number = shouldResetPage
      ? 1
      : patch.page !== undefined
        ? (patch.page ?? 1)
        : requestedPage;

    // 同步更新本地 React 状态，点击即刻渲染（0ms），不等待任何网络或路由过渡
    setView(nextView);
    setSortView(nextSortView);
    setScenario(nextScenario);
    setRequestedPage(nextPage);

    const next = new URLSearchParams();
    if (nextView !== "all") next.set("tab", nextView);
    if (nextSortView !== "recommended") next.set("sort", nextSortView);
    if (nextScenario !== "all") next.set("scenario", nextScenario);
    if (nextQueryTrimmed) next.set("q", nextQueryTrimmed);
    if (nextPage > 1) next.set("page", String(nextPage));

    const qs = next.toString();
    if (qs === lastWrittenQsRef.current) return;
    lastWrittenQsRef.current = qs;

    const targetUrl = qs ? `${boardBasePath}?${qs}` : boardBasePath;
    if (options.historyMode === "push") {
      window.history.pushState(window.history.state, "", targetUrl);
    } else {
      window.history.replaceState(window.history.state, "", targetUrl);
    }
  }

  // 持有最新回调引用，确保全局 "/" 快捷键仅注册一次，不随每次渲染重复解绑绑定
  const shortcutRef = useRef({ view, updateParams });
  shortcutRef.current = { view, updateParams };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (
        event.key === "/" &&
        tag !== "INPUT" &&
        tag !== "TEXTAREA" &&
        tag !== "SELECT"
      ) {
        event.preventDefault();
        if (shortcutRef.current.view === "workflow") {
          shortcutRef.current.updateParams({ tab: "all" });
        }
        window.setTimeout(() => searchInputRef.current?.focus(), 0);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function handlePageChange(nextPage: number) {
    updateParams(
      { page: nextPage },
      { resetPage: false, historyMode: "push" }
    );
    document.getElementById("board")?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }

  function handleSelectSortView(nextSort: SortView) {
    setManualSortField(null);
    setSortDir("descending");
    updateParams({ sort: nextSort }, { historyMode: "push" });
  }

  const counts = useMemo(
    () => ({
      all: entries.length,
      skill: entries.filter((e) => e.kind === "skill").length,
      mcp: entries.filter((e) => e.kind === "mcp").length,
      workflow: entries.filter((e) => e.kind === "workflow").length,
    }),
    [entries]
  );

  const defaultFieldForSortView: SortField =
    sortView === "rising"
      ? "trend7d"
      : sortView === "downloads" || sortView === "breakout"
        ? "popularityCount"
        : "overallScore";
  const effectiveSortField: SortField =
    manualSortField ?? defaultFieldForSortView;

  const filteredTableRows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = entries.filter((item) => {
      if (view === "skill" && item.kind !== "skill") return false;
      if (view === "mcp" && item.kind !== "mcp") return false;
      if (sortView === "breakout" && !item.isBreakout) return false;
      if (scenario !== "all" && item.scenario !== scenario) return false;
      if (needle) {
        const hay = `${item.name} ${item.repoKey} ${item.scenario} ${item.scenarioLabel} ${item.summary} ${item.sourceType}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) =>
      compareBySortField(a, b, effectiveSortField, sortDir)
    );
  }, [entries, view, sortView, scenario, query, effectiveSortField, sortDir]);

  const tableTotalPages = Math.max(
    1,
    Math.ceil(filteredTableRows.length / PAGE_SIZE)
  );
  const tablePage = Math.min(requestedPage, tableTotalPages);
  const tableOffset = (tablePage - 1) * PAGE_SIZE;

  const visibleTableRows = useMemo(
    () => filteredTableRows.slice(tableOffset, tableOffset + PAGE_SIZE),
    [filteredTableRows, tableOffset]
  );

  const workflowItems = useMemo(() => {
    const list = entries.filter((item) => {
      if (item.kind !== "workflow") return false;
      if (sortView === "breakout" && !item.isBreakout) return false;
      return true;
    });
    return [...list].sort((a, b) =>
      compareBySortField(a, b, defaultFieldForSortView, "descending")
    );
  }, [entries, sortView, defaultFieldForSortView]);

  const workflowTotalPages = Math.max(
    1,
    Math.ceil(workflowItems.length / PAGE_SIZE)
  );
  const workflowPage = Math.min(requestedPage, workflowTotalPages);
  const workflowOffset = (workflowPage - 1) * PAGE_SIZE;
  const visibleWorkflowItems = useMemo(
    () => workflowItems.slice(workflowOffset, workflowOffset + PAGE_SIZE),
    [workflowItems, workflowOffset]
  );

  function toggleSort(field: SortField, label: string) {
    const nextDir: SortDir =
      effectiveSortField === field && sortDir === "descending"
        ? "ascending"
        : "descending";
    setManualSortField(field);
    setSortDir(nextDir);
    if (requestedPage > 1) {
      updateParams({ page: 1 }, { resetPage: false });
    }
    setSortAnnouncement(
      formatMessage(messages.table.sortedAnnouncement, {
        col: label,
        dir: nextDir === "ascending" ? messages.table.asc : messages.table.desc,
      })
    );
  }

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const order: BoardView[] = ["all", "skill", "mcp", "workflow"];
    const currentIdx = order.indexOf(view);
    let nextIdx = -1;
    if (event.key === "ArrowRight") nextIdx = (currentIdx + 1) % order.length;
    if (event.key === "ArrowLeft")
      nextIdx = (currentIdx - 1 + order.length) % order.length;
    if (event.key === "Home") nextIdx = 0;
    if (event.key === "End") nextIdx = order.length - 1;
    if (nextIdx !== -1) {
      event.preventDefault();
      updateParams({ tab: order[nextIdx] }, { historyMode: "push" });
    }
  }

  const scenarioLabels = messages.scenarios as Record<string, string>;
  const hasFilters = Boolean(
    query.trim() || scenario !== "all" || sortView !== "recommended"
  );

  const tabsMeta: Array<{
    id: BoardView;
    label: string;
    count: number;
  }> = [
    { id: "all", label: messages.tabs.all, count: counts.all },
    { id: "skill", label: messages.tabs.skill, count: counts.skill },
    { id: "mcp", label: messages.tabs.mcp, count: counts.mcp },
    { id: "workflow", label: messages.tabs.workflow, count: counts.workflow },
  ];

  const sortViewOptions: ReadonlyArray<{ id: SortView; label: string }> = [
    { id: "recommended", label: messages.sortBar.recommended },
    { id: "rising", label: messages.sortBar.rising },
    { id: "downloads", label: messages.sortBar.downloads },
    { id: "breakout", label: messages.sortBar.breakout },
  ];

  return (
    <section id="board" aria-label={messages.tabs.ariaLabel} className="scroll-mt-16">
      {/* 一级四大纯内容分类（类型与排序维度彻底解耦） */}
      <div
        className="tab-strip"
        role="tablist"
        aria-label={messages.tabs.ariaLabel}
        onKeyDown={handleTabKeyDown}
      >
        {tabsMeta.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            className="tab-btn"
            aria-selected={view === tab.id}
            onClick={() => {
              setManualSortField(null);
              setSortDir("descending");
              updateParams({ tab: tab.id }, { historyMode: "push" });
            }}
          >
            {tab.label}{" "}
            <span className="ml-1 text-xs font-medium tabular-nums text-[var(--muted-foreground)]">
              {tab.count}
            </span>
          </button>
        ))}
      </div>

      {/* Panel 1: 综合榜 / Skill / MCP 统一排行表 */}
      <div
        role="tabpanel"
        aria-labelledby={`tab-${view === "workflow" ? "all" : view}`}
        hidden={view === "workflow"}
      >
        {view !== "workflow" && (
        <div className="pt-4">
          {/* 通用排序视角 + 搜索 + 场景筛选单行工具条 */}
          <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 pb-4">
            <div
              className="seg-group self-start shrink-0"
              role="group"
              aria-label={messages.sortBar.ariaLabel}
            >
              {sortViewOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={sortView === opt.id}
                  onClick={() => handleSelectSortView(opt.id)}
                  className="seg-btn"
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 min-w-0">
              <div className="relative flex-1 min-w-0">
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--subtle-foreground)] pointer-events-none"
                >
                  <circle
                    cx="7.25"
                    cy="7.25"
                    r="4.75"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  />
                  <path
                    d="M10.75 10.75L14 14"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
                <input
                  ref={searchInputRef}
                  type="search"
                  value={query}
                  onChange={(e) => {
                    const val = e.target.value;
                    setQuery(val);
                    updateParams({ q: val.trim() || null });
                  }}
                  placeholder={messages.filters.searchPlaceholder}
                  aria-label={messages.filters.searchAria}
                  className="control-input w-full pl-9 pr-3 py-1.5"
                />
              </div>

              <select
                value={scenario}
                onChange={(e) => updateParams({ scenario: e.target.value })}
                aria-label={messages.filters.scenarioAria}
                className="control-input px-2.5 py-1.5 shrink-0"
              >
                <option value="all">{messages.filters.allScenarios}</option>
                {SCENARIO_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {scenarioLabels[key] ?? key}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pb-2.5 text-[13px] text-[var(--muted-foreground)]">
            <div className="tabular-nums">
              {sortView === "breakout"
                ? `${formatMessage(messages.filters.resultSummary, {
                    count: filteredTableRows.length,
                  })} · ${messages.sortBar.breakoutHint}`
                : formatMessage(messages.filters.resultSummary, {
                    count: filteredTableRows.length,
                  })}
            </div>
            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setManualSortField(null);
                  setSortDir("descending");
                  updateParams({
                    q: null,
                    scenario: null,
                    sort: "recommended",
                  });
                }}
                className="text-[var(--link)] font-medium hover:underline bg-transparent border-0 cursor-pointer text-[13px] p-0 shrink-0"
              >
                {messages.filters.reset}
              </button>
            )}
          </div>

          <div role="status" className="sr-only">
            {sortAnnouncement}
          </div>

          {visibleTableRows.length > 0 ? (
            <>
              <div
                tabIndex={0}
                role="region"
                aria-labelledby="rankingTableCaption"
                className="table-region"
              >
                <table className="rank-table">
                  <caption id="rankingTableCaption" className="sr-only">
                    {messages.table.caption}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col" className="w-[56px] text-center">
                        {messages.table.rank}
                      </th>
                      <th scope="col">{messages.table.item}</th>
                      <th
                        scope="col"
                        aria-sort={
                          effectiveSortField === "overallScore" ? sortDir : undefined
                        }
                        className="w-[112px]"
                      >
                        <button
                          type="button"
                          className="sort-btn"
                          aria-description={messages.table.sortable}
                          onClick={() =>
                            toggleSort("overallScore", messages.table.overallScore)
                          }
                        >
                          {messages.table.overallScore}
                          <span className="sort-icon" aria-hidden="true">
                            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                              <path
                                d="M6 2.5V9.5M6 9.5L3 6.5M6 9.5L9 6.5"
                                stroke="currentColor"
                                strokeWidth="1.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          </span>
                        </button>
                      </th>
                      <th
                        scope="col"
                        aria-sort={
                          effectiveSortField === "reviewScore" ? sortDir : undefined
                        }
                        className="w-[100px]"
                      >
                        <button
                          type="button"
                          className="sort-btn"
                          aria-description={messages.table.sortable}
                          onClick={() =>
                            toggleSort("reviewScore", messages.table.reviewScore)
                          }
                        >
                          {messages.table.reviewScore}
                          <span className="sort-icon" aria-hidden="true">
                            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                              <path
                                d="M6 2.5V9.5M6 9.5L3 6.5M6 9.5L9 6.5"
                                stroke="currentColor"
                                strokeWidth="1.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          </span>
                        </button>
                      </th>
                      <th
                        scope="col"
                        aria-sort={
                          effectiveSortField === "popularityCount" ||
                          effectiveSortField === "trend7d"
                            ? sortDir
                            : undefined
                        }
                        className="w-[148px]"
                      >
                        <button
                          type="button"
                          className="sort-btn"
                          aria-description={messages.table.sortable}
                          onClick={() =>
                            toggleSort(
                              sortView === "rising" && manualSortField !== "popularityCount"
                                ? "trend7d"
                                : "popularityCount",
                              messages.table.trend
                            )
                          }
                        >
                          {messages.table.trend}
                          <span className="sort-icon" aria-hidden="true">
                            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                              <path
                                d="M6 2.5V9.5M6 9.5L3 6.5M6 9.5L9 6.5"
                                stroke="currentColor"
                                strokeWidth="1.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          </span>
                        </button>
                      </th>
                      <th scope="col" className="w-[84px] text-center">
                        {messages.table.sparkline}
                      </th>
                      <th scope="col" className="w-[104px] text-right">
                        {messages.table.action}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleTableRows.map((item, idx) => {
                      const rank = tableOffset + idx + 1;
                      const detailHref = buildEntryDetailPath(
                        locale,
                        item.kind,
                        item.slug
                      );
                      const isWf = item.kind === "workflow";
                      const kindText = messages.kinds[item.kind];

                      return (
                        <tr
                          key={item.slug}
                          onClick={() => router.push(detailHref)}
                        >
                          <td className="cell-rank text-center">
                            <span
                              className={`font-semibold tabular-nums ${
                                rank <= 3
                                  ? "text-[var(--primary)]"
                                  : "text-[var(--muted-foreground)]"
                              }`}
                            >
                              #{rank}
                            </span>
                          </td>
                          <th scope="row">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span
                                  className={`mobile-rank-prefix font-semibold tabular-nums ${
                                    rank <= 3
                                      ? "text-[var(--primary)]"
                                      : "text-[var(--muted-foreground)]"
                                  }`}
                                >
                                  #{rank}
                                </span>
                                <Link
                                  href={detailHref}
                                  prefetch={false}
                                  onClick={(e) => e.stopPropagation()}
                                  className="font-semibold text-[14px] text-[var(--foreground)] hover:text-[var(--primary)] no-underline transition-colors"
                                >
                                  {item.name}
                                </Link>
                                <span
                                  className={`text-xs font-medium ${
                                    isWf
                                      ? "text-[var(--primary)]"
                                      : "text-[var(--muted-foreground)]"
                                  }`}
                                >
                                  {kindText}
                                </span>
                                {item.isOfficial && (
                                  <span className="badge-official">
                                    {messages.table.officialTag}
                                  </span>
                                )}
                                {item.isBreakout && (
                                  <span className="badge-breakout">
                                    {messages.table.breakoutTag}
                                  </span>
                                )}
                                <span className="text-xs text-[var(--subtle-foreground)]">
                                  {item.scenarioLabel}
                                </span>
                                {item.status === "archived" && (
                                  <span className="text-xs font-medium text-[var(--warning)]">
                                    {messages.table.archivedTag}
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 font-mono text-xs text-[var(--subtle-foreground)] truncate">
                                {item.repoKey} · {item.sourceType}
                                {item.popularityUnit !== "stars" &&
                                item.githubStarsLabel
                                  ? ` · ${item.githubStarsLabel}`
                                  : ""}
                              </div>
                              <p className="mt-1 text-[13px] text-[var(--muted-foreground)] line-clamp-1">
                                {item.summary}
                              </p>
                            </div>
                          </th>
                          <td data-label={messages.table.overallScore}>
                            <div className="flex items-center gap-2">
                              <span className="font-semibold tabular-nums text-[var(--foreground)] w-7">
                                {Math.round(item.overallScore)}
                              </span>
                              <div className="score-track" aria-hidden="true">
                                <div
                                  className="score-fill"
                                  style={{
                                    width: `${Math.min(100, Math.round(item.overallScore))}%`,
                                  }}
                                />
                              </div>
                            </div>
                          </td>
                          <td data-label={messages.table.reviewScore}>
                            {item.curationTier === "reviewed" &&
                            item.reviewScore !== null ? (
                              <span className="badge-reviewed tabular-nums">
                                ★ {item.reviewScore.toFixed(1)}
                              </span>
                            ) : (
                              <span className="badge-auto">
                                {messages.table.untested}
                              </span>
                            )}
                          </td>
                          <td data-label={messages.table.trend}>
                            <div className="min-w-0">
                              <div className="text-[13px] font-semibold tabular-nums text-[var(--foreground)] whitespace-nowrap">
                                {item.popularityDisplay}
                              </div>
                              {item.trend7d !== null ? (
                                <div
                                  className={`text-xs font-medium tabular-nums whitespace-nowrap ${
                                    item.trend7d >= 0
                                      ? "text-[var(--success)]"
                                      : "text-[var(--muted-foreground)]"
                                  }`}
                                >
                                  {item.trend7d >= 0 ? "+" : ""}
                                  {item.trend7d.toFixed(1)}%{" "}
                                  {messages.table.trend7dSuffix}
                                  {item.delta7d !== null && item.delta7d > 0
                                    ? ` · +${formatPopularityCount(item.delta7d)}`
                                    : ""}
                                </div>
                              ) : item.delta7dLabel ? (
                                <div className="text-xs font-medium tabular-nums text-[var(--success)] whitespace-nowrap">
                                  {item.delta7dLabel}
                                </div>
                              ) : (
                                <div className="text-xs text-[var(--muted-foreground)]">
                                  {messages.table.newListing}
                                </div>
                              )}
                            </div>
                          </td>
                          <td
                            data-label={messages.table.sparkline}
                            className="text-center"
                          >
                            <div className="inline-flex items-center justify-center">
                              <Sparkline points={item.sparkline7d} />
                            </div>
                          </td>
                          <td data-label={messages.table.action} className="text-right">
                            <Link
                              href={detailHref}
                              prefetch={false}
                              onClick={(e) => e.stopPropagation()}
                              className="primary-btn"
                            >
                              {messages.table.viewDetail}
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <PaginationBar
                currentPage={tablePage}
                totalPages={tableTotalPages}
                summaryText={formatMessage(messages.table.paginationSummary, {
                  page: tablePage,
                  totalPages: tableTotalPages,
                  total: filteredTableRows.length,
                })}
                ariaLabel={messages.table.paginationAria}
                prevLabel={messages.table.prevPage}
                nextLabel={messages.table.nextPage}
                onPageChange={handlePageChange}
              />
            </>
          ) : (
            <div className="mt-4 py-12 text-center surface-panel">
              <p className="text-sm font-medium text-[var(--foreground)]">
                {messages.filters.emptyTitle}
              </p>
              <p className="mt-1 text-[13px] text-[var(--muted-foreground)]">
                {messages.filters.emptyHint}
              </p>
            </div>
          )}
        </div>
        )}
      </div>

      {/* Panel 2: 独立「工作流」分类页（同步支持通用排序视角与下载/安装量展示） */}
      <div
        role="tabpanel"
        aria-labelledby="tab-workflow"
        hidden={view !== "workflow"}
      >
        {view === "workflow" && (
        <div className="pt-5">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 pb-4">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-[var(--foreground)]">
                {messages.workflowTab.heading}
              </h2>
              <p className="mt-1 text-[13px] text-[var(--muted-foreground)] max-w-2xl">
                {messages.workflowTab.subtitle}
              </p>
            </div>
            <div
              className="seg-group self-start md:self-auto shrink-0"
              role="group"
              aria-label={messages.sortBar.ariaLabel}
            >
              {sortViewOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={sortView === opt.id}
                  onClick={() => handleSelectSortView(opt.id)}
                  className="seg-btn"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {visibleWorkflowItems.length > 0 ? (
          <>
          <div className="space-y-4">
            {visibleWorkflowItems.map((wf, index) => {
              const rank = workflowOffset + index + 1;
              const card = wf.workflowCard;
              const detailHref = buildEntryDetailPath(locale, "workflow", wf.slug);

              return (
                <article key={wf.slug} className="surface-card p-5">
                  <div className="flex flex-col md:flex-row md:items-stretch justify-between gap-5">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="step-badge tabular-nums">
                          #{rank}
                        </span>
                        <Link
                          href={detailHref}
                          prefetch={false}
                          className="text-base font-semibold text-[var(--foreground)] hover:text-[var(--primary)] no-underline transition-colors"
                        >
                          {wf.name}
                        </Link>
                        {wf.curationTier === "reviewed" && wf.reviewScore !== null ? (
                          <span className="badge-reviewed tabular-nums">
                            ★ {wf.reviewScore.toFixed(1)} {messages.table.reviewedTag}
                          </span>
                        ) : (
                          <span className="badge-auto">
                            {messages.table.untested}
                          </span>
                        )}
                        {wf.isOfficial && (
                          <span className="badge-official">
                            {messages.table.officialTag}
                          </span>
                        )}
                        {wf.isBreakout && (
                          <span className="badge-breakout">
                            {messages.table.breakoutTag}
                          </span>
                        )}
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--muted-foreground)]">
                        <span className="font-mono text-[var(--subtle-foreground)]">
                          {wf.repoKey}
                        </span>
                        {card?.includedCount && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-[var(--foreground)]">
                              {card.includedCount}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{wf.sourceType}</span>
                        {wf.popularityUnit !== "stars" && wf.githubStarsLabel && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              {wf.githubStarsLabel}
                            </span>
                          </>
                        )}
                      </div>

                      {card?.audience && (
                        <div className="mt-1 text-xs text-[var(--subtle-foreground)] leading-relaxed">
                          {messages.workflowTab.audiencePrefix}
                          {card.audience}
                        </div>
                      )}

                      <p className="mt-2.5 text-sm text-[var(--foreground)] leading-relaxed">
                        {wf.summary}
                      </p>

                      {card && card.stepChain.length > 0 && (
                        <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
                          {card.stepChain.map((step, sIdx) => (
                            <span
                              key={`${wf.slug}-step-${sIdx}`}
                              className="inline-flex items-center gap-1.5"
                            >
                              <span className="font-mono text-xs font-medium text-[var(--foreground)] bg-[var(--content)] border border-[var(--border)] rounded-md px-2 py-0.5">
                                {step}
                              </span>
                              {sIdx < card.stepChain.length - 1 && (
                                <span
                                  className="text-[var(--subtle-foreground)] text-xs"
                                  aria-hidden="true"
                                >
                                  →
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="shrink-0 flex flex-row md:flex-col justify-between md:items-end gap-3 pt-3 md:pt-0 border-t md:border-t-0 border-[var(--border)]">
                      <div className="flex md:flex-col md:items-end gap-4 md:gap-1">
                        <div className="text-right whitespace-nowrap">
                          <span className="text-2xl font-semibold tabular-nums text-[var(--primary)]">
                            {Math.round(wf.overallScore)}
                          </span>
                          <span className="text-xs text-[var(--muted-foreground)]">
                            {" "}
                            {messages.workflowTab.scoreLabel}
                          </span>
                        </div>
                        <div className="text-[13px] font-semibold tabular-nums text-[var(--foreground)] whitespace-nowrap">
                          {wf.popularityDisplay}
                        </div>
                        <div className="text-xs tabular-nums whitespace-nowrap">
                          {wf.trend7d !== null ? (
                            <span
                              className={`font-medium ${
                                wf.trend7d >= 0
                                  ? "text-[var(--success)]"
                                  : "text-[var(--muted-foreground)]"
                              }`}
                            >
                              {wf.trend7d >= 0 ? "+" : ""}
                              {wf.trend7d.toFixed(1)}%{" "}
                              {messages.table.trend7dSuffix}
                              {wf.delta7d !== null && wf.delta7d > 0
                                ? ` · +${formatPopularityCount(wf.delta7d)}`
                                : ""}
                            </span>
                          ) : wf.delta7dLabel ? (
                            <span className="text-[var(--success)] font-medium">
                              {wf.delta7dLabel}
                            </span>
                          ) : (
                            <span className="text-[var(--muted-foreground)]">
                              {messages.table.newListing}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap sm:flex-nowrap items-center justify-end gap-2">
                        {card?.cliCommand && (
                          <CopyButton
                            text={card.cliCommand}
                            label={messages.workflowTab.copyCmd}
                            copiedLabel={messages.submit.copiedToast}
                          />
                        )}
                        <Link
                          href={detailHref}
                          prefetch={false}
                          className="primary-btn"
                        >
                          {messages.workflowTab.viewDetail}
                        </Link>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          <PaginationBar
            currentPage={workflowPage}
            totalPages={workflowTotalPages}
            summaryText={formatMessage(messages.table.paginationSummary, {
              page: workflowPage,
              totalPages: workflowTotalPages,
              total: workflowItems.length,
            })}
            ariaLabel={messages.table.paginationAria}
            prevLabel={messages.table.prevPage}
            nextLabel={messages.table.nextPage}
            onPageChange={handlePageChange}
          />
          </>
          ) : (
            <div className="mt-4 py-12 text-center surface-panel">
              <p className="text-sm font-medium text-[var(--foreground)]">
                {messages.filters.emptyTitle}
              </p>
              <p className="mt-1 text-[13px] text-[var(--muted-foreground)]">
                {messages.filters.emptyHint}
              </p>
            </div>
          )}
        </div>
        )}
      </div>
    </section>
  );
}

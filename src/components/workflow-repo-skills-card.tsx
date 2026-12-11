"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CopyButton } from "@/components/copy-button";
import { PaginationBar } from "@/components/pagination-bar";
import { formatMessage, type Messages } from "@/lib/i18n";
import { formatPopularityCount } from "@/lib/scoring";
import type { Locale, RepoSkillItem } from "@/lib/types";

interface WorkflowRepoSkillsCardProps {
  locale: Locale;
  repoUrl: string;
  skills: RepoSkillItem[];
  detailPathBySkillId: Record<string, string>;
  messages: Messages;
  pageSize?: number;
}

const DEFAULT_PAGE_SIZE = 20;

/**
 * 解析每个子 Skill 的最佳外部原链接及来源标签（优先精确到 GitHub SKILL.md，其次 skills.sh 详情页）
 */
function resolveSourceLink(
  skill: RepoSkillItem,
  repoUrl: string
): { href: string; isGithub: boolean } {
  const candidate =
    skill.sourceUrl?.trim() || skill.skillsShUrl?.trim() || repoUrl;
  const isGithub = /^https:\/\/github\.com\//i.test(candidate);
  return { href: candidate, isGithub };
}

/**
 * 工作流完整 Skill 清单（全宽响应式分页目录表）：
 * - 独立铺满工作流详情页底部整宽，避免挤占左侧双栏并消除右侧留白
 * - 每行展示排名、Skill 名称（站内详情/原文件直达）、中英双语一句备注、安装量、原链接与一键复制单装命令
 * - 支持按名称或作用备注即时检索与无障碍数字分页（每页 15 条）
 */
export function WorkflowRepoSkillsCard({
  locale,
  repoUrl,
  skills,
  detailPathBySkillId,
  messages,
  pageSize = DEFAULT_PAGE_SIZE,
}: WorkflowRepoSkillsCardProps) {
  const [filterText, setFilterText] = useState("");
  const [page, setPage] = useState(1);
  const sectionRef = useRef<HTMLElement | null>(null);
  const wfMsg = messages.detail.workflow;

  const indexedSkills = useMemo(
    () =>
      skills.map((skill, idx) => ({
        skill,
        rankNum: idx + 1,
      })),
    [skills]
  );

  const filtered = useMemo(() => {
    const needle = filterText.trim().toLowerCase();
    if (!needle) return indexedSkills;
    return indexedSkills.filter(({ skill }) => {
      const remark =
        locale === "en"
          ? skill.descriptionEn ?? ""
          : `${skill.descriptionZh ?? ""} ${skill.descriptionEn ?? ""}`;
      return (
        skill.skillId.toLowerCase().includes(needle) ||
        skill.name.toLowerCase().includes(needle) ||
        remark.toLowerCase().includes(needle)
      );
    });
  }, [indexedSkills, filterText, locale]);

  if (skills.length === 0) return null;

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const pageItems = filtered.slice(startIdx, startIdx + pageSize);
  const rangeStart = filtered.length === 0 ? 0 : startIdx + 1;
  const rangeEnd = Math.min(startIdx + pageSize, filtered.length);

  const handleFilterChange = (nextValue: string) => {
    setFilterText(nextValue);
    setPage(1);
  };

  const handlePageChange = (nextPage: number) => {
    const clamped = Math.min(Math.max(1, nextPage), totalPages);
    setPage(clamped);
    sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  return (
    <section
      ref={sectionRef}
      className="surface-panel p-5 sm:p-6"
      aria-labelledby="workflow-repo-skills-heading"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2
            id="workflow-repo-skills-heading"
            className="text-base font-semibold text-[var(--foreground)] m-0"
          >
            {formatMessage(wfMsg.repoSkillsHeading, { count: skills.length })}
          </h2>
          <p className="mt-1 text-xs text-[var(--muted-foreground)] m-0">
            {wfMsg.repoSkillsSubtitle}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <input
            type="search"
            value={filterText}
            onChange={(e) => handleFilterChange(e.target.value)}
            placeholder={wfMsg.repoSkillsFilterPlaceholder}
            aria-label={wfMsg.repoSkillsFilterAria}
            className="control-input px-3 py-1.5 text-xs w-full sm:w-64"
          />
        </div>
      </div>

      {pageItems.length > 0 ? (
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="workflow-repo-skills-heading"
          className="table-region mt-4"
        >
          <table className="rank-table">
            <caption className="sr-only">
              {formatMessage(wfMsg.repoSkillsHeading, { count: skills.length })}
            </caption>
            <colgroup>
              <col className="w-14" />
              <col className="w-[24%]" />
              <col />
              <col className="w-24" />
              <col className="w-48" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col" className="text-center">
                  {wfMsg.repoColRank}
                </th>
                <th scope="col">{wfMsg.repoColSkill}</th>
                <th scope="col">{wfMsg.repoColRemark}</th>
                <th scope="col" className="text-right">
                  {wfMsg.repoColInstalls}
                </th>
                <th scope="col" className="text-right">
                  {wfMsg.repoColActions}
                </th>
              </tr>
            </thead>
            <tbody>
              {pageItems.map(({ skill, rankNum }) => {
                const detailHref =
                  detailPathBySkillId[skill.skillId.toLowerCase()];
                const source = resolveSourceLink(skill, repoUrl);
                const remarkText =
                  locale === "en"
                    ? skill.descriptionEn?.trim() || wfMsg.repoSkillsNoRemark
                    : skill.descriptionZh?.trim() ||
                      skill.descriptionEn?.trim() ||
                      wfMsg.repoSkillsNoRemark;

                return (
                  <tr key={skill.skillId} className="!cursor-default">
                    <td className="cell-rank text-center tabular-nums">
                      <span
                        className={
                          rankNum <= 3
                            ? "text-xs font-semibold text-[var(--primary)]"
                            : "text-xs font-medium text-[var(--subtle-foreground)]"
                        }
                      >
                        #{rankNum}
                      </span>
                    </td>

                    <th scope="row" className="text-left">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="mobile-rank-prefix text-xs font-semibold tabular-nums text-[var(--primary)]">
                          #{rankNum}
                        </span>
                        {detailHref ? (
                          <Link
                            href={detailHref}
                            prefetch={false}
                            className="font-mono text-[13px] font-semibold text-[var(--link)] hover:underline break-all"
                          >
                            {skill.skillId}
                          </Link>
                        ) : (
                          <a
                            href={source.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-mono text-[13px] font-semibold text-[var(--foreground)] hover:text-[var(--link)] hover:underline break-all"
                          >
                            {skill.skillId}
                          </a>
                        )}
                        {detailHref && (
                          <span className="badge-reviewed !text-[11px] !py-0 !px-1.5">
                            {wfMsg.repoInSpecRankBadge}
                          </span>
                        )}
                      </div>
                    </th>

                    <td
                      data-label={wfMsg.repoColRemark}
                      className="text-[13px] text-[var(--muted-foreground)] leading-relaxed"
                    >
                      <span className="block max-w-prose">{remarkText}</span>
                    </td>

                    <td
                      data-label={wfMsg.repoColInstalls}
                      className="text-right tabular-nums text-[13px] font-medium text-[var(--foreground)] whitespace-nowrap"
                    >
                      {skill.installs > 0
                        ? formatPopularityCount(skill.installs)
                        : "—"}
                    </td>

                    <td
                      data-label={wfMsg.repoColActions}
                      className="text-right whitespace-nowrap"
                    >
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <a
                          href={source.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={source.href}
                          className="inline-flex items-center gap-1 rounded-[7px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-xs font-medium text-[var(--muted-foreground)] hover:border-[var(--primary)] hover:text-[var(--primary)] hover:bg-[var(--primary-soft)] transition-colors no-underline"
                        >
                          {source.isGithub
                            ? wfMsg.repoOpenGithub
                            : wfMsg.repoOpenSkillsSh}{" "}
                          ↗
                        </a>
                        <CopyButton
                          text={skill.installCmd}
                          label={wfMsg.copySingleSkill}
                          copiedLabel={messages.submit.copiedToast}
                          className="!py-1 !px-2.5 !text-xs"
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="mt-4 py-8 text-center text-xs text-[var(--muted-foreground)] rounded-xl border border-dashed border-[var(--border)]">
          {wfMsg.repoSkillsEmpty}
        </div>
      )}

      <PaginationBar
        currentPage={safePage}
        totalPages={totalPages}
        summaryText={formatMessage(wfMsg.repoSkillsPageSummary, {
          start: rangeStart,
          end: rangeEnd,
          total: filtered.length,
        })}
        ariaLabel={wfMsg.repoSkillsPaginationAria}
        prevLabel={messages.table.prevPage}
        nextLabel={messages.table.nextPage}
        onPageChange={handlePageChange}
      />
    </section>
  );
}

"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CopyButton } from "@/components/copy-button";
import { formatMessage, type Messages } from "@/lib/i18n";
import { formatPopularityCount } from "@/lib/scoring";
import type { RepoSkillItem } from "@/lib/types";

interface WorkflowRepoSkillsCardProps {
  skills: RepoSkillItem[];
  detailPathBySkillId: Record<string, string>;
  messages: Messages;
}

const DEFAULT_VISIBLE_COUNT = 10;

/**
 * 工作流完整 Skill 清单卡片：
 * - 数据由 metrics:sync 自动从 skills.sh 同步，彻底避免手工列表过时
 * - 默认展示 Top 10 最高安装量 Skill，支持按名搜索与一键展开全部 / 复制单步安装命令
 */
export function WorkflowRepoSkillsCard({
  skills,
  detailPathBySkillId,
  messages,
}: WorkflowRepoSkillsCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [filterText, setFilterText] = useState("");
  const wfMsg = messages.detail.workflow;

  const filtered = useMemo(() => {
    const needle = filterText.trim().toLowerCase();
    if (!needle) return skills;
    return skills.filter(
      (s) =>
        s.skillId.toLowerCase().includes(needle) ||
        s.name.toLowerCase().includes(needle)
    );
  }, [skills, filterText]);

  if (skills.length === 0) return null;

  const isFiltering = filterText.trim().length > 0;
  const visible =
    expanded || isFiltering
      ? filtered
      : filtered.slice(0, DEFAULT_VISIBLE_COUNT);
  const canToggle = !isFiltering && filtered.length > DEFAULT_VISIBLE_COUNT;

  return (
    <section className="surface-panel p-5 sm:p-6">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-[var(--foreground)] m-0">
            {formatMessage(wfMsg.repoSkillsHeading, { count: skills.length })}
          </h2>
          <p className="mt-1 text-xs text-[var(--muted-foreground)] m-0">
            {wfMsg.repoSkillsSubtitle}
          </p>
        </div>

        {skills.length > DEFAULT_VISIBLE_COUNT && (
          <input
            type="search"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder={wfMsg.repoSkillsFilterPlaceholder}
            aria-label={wfMsg.repoSkillsFilterAria}
            className="control-input px-2.5 py-1 text-xs sm:w-52 shrink-0"
          />
        )}
      </div>

      {visible.length > 0 ? (
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {visible.map((skill, idx) => {
            const detailHref = detailPathBySkillId[skill.skillId.toLowerCase()];
            const rankNum = isFiltering
              ? skills.findIndex((s) => s.skillId === skill.skillId) + 1
              : idx + 1;

            return (
              <div
                key={skill.skillId}
                className="rounded-xl border border-[var(--card-border)] bg-[var(--content)] px-3 py-2.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[11px] font-medium tabular-nums text-[var(--subtle-foreground)] shrink-0">
                      #{rankNum}
                    </span>
                    {detailHref ? (
                      <Link
                        href={detailHref}
                        prefetch={false}
                        className="font-mono text-[13px] font-semibold text-[var(--link)] hover:underline truncate"
                      >
                        {skill.skillId} ↗
                      </Link>
                    ) : (
                      <span
                        className="font-mono text-[13px] font-medium text-[var(--foreground)] truncate"
                        title={skill.skillId}
                      >
                        {skill.skillId}
                      </span>
                    )}
                  </div>
                  {skill.installs > 0 && (
                    <div className="mt-0.5 text-[11px] text-[var(--muted-foreground)] tabular-nums">
                      {formatPopularityCount(skill.installs)}{" "}
                      {wfMsg.installsSuffix}
                    </div>
                  )}
                </div>

                <CopyButton
                  text={skill.installCmd}
                  label={wfMsg.copySingleSkill}
                  copiedLabel={messages.submit.copiedToast}
                  className="shrink-0 !py-1 !px-2.5 !text-xs"
                />
              </div>
            );
          })}
        </div>
      ) : (
        <div className="mt-4 py-6 text-center text-xs text-[var(--muted-foreground)] rounded-xl border border-dashed border-[var(--border)]">
          {wfMsg.repoSkillsEmpty}
        </div>
      )}

      {canToggle && (
        <div className="mt-4 flex justify-center">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="secondary-btn"
          >
            {expanded
              ? `${formatMessage(wfMsg.collapseSkills, {
                  count: DEFAULT_VISIBLE_COUNT,
                })} ▴`
              : `${formatMessage(wfMsg.expandAllSkills, {
                  count: filtered.length,
                })} ▾`}
          </button>
        </div>
      )}
    </section>
  );
}

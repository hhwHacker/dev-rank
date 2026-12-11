"use client";

import { useMemo } from "react";
import Link from "next/link";
import {
  useAppLocale,
  useSyncDocumentTitle,
} from "@/components/app-locale-provider";
import { CopyButton } from "@/components/copy-button";
import { WorkflowRepoSkillsCard } from "@/components/workflow-repo-skills-card";
import {
  buildEntryDetailPath,
  buildLocalePath,
  buildWorkflowSkillsPath,
  formatMessage,
} from "@/lib/i18n";
import type { Locale, RepoSkillItem } from "@/lib/types";

export interface WorkflowSkillsHeaderInfo {
  name: string;
  summary: string;
}

interface WorkflowSkillsPageViewProps {
  slug: string;
  repoKey: string;
  repoUrl: string;
  cliCommand: string;
  headerByLocale: Record<Locale, WorkflowSkillsHeaderInfo>;
  repoSkills: RepoSkillItem[];
  detailSlugsBySkillId: Record<string, string>;
}

/**
 * 工作流完整 Skill 清单独立目录页：
 * - 首屏直接呈现全宽 5 列分页表格（作用备注、安装量、源码直链、单装命令复制）
 * - 支持顶部 0ms 中英瞬切（共用同一份 repoSkills 数组，零重复传输、零网络往返）
 */
export function WorkflowSkillsPageView({
  slug,
  repoKey,
  repoUrl,
  cliCommand,
  headerByLocale,
  repoSkills,
  detailSlugsBySkillId,
}: WorkflowSkillsPageViewProps) {
  const { locale, messages } = useAppLocale();
  const wfMsg = messages.detail.workflow;
  const header = headerByLocale[locale];
  const homeHref = buildLocalePath(locale);
  const workflowTabHref = `${homeHref}?tab=workflow`;
  const workflowDetailHref = buildEntryDetailPath(locale, "workflow", slug);

  useSyncDocumentTitle(
    formatMessage(wfMsg.skillsPageMetaTitle, {
      name: header.name,
      count: repoSkills.length,
      siteTitle: messages.site.title,
    })
  );

  const detailPathBySkillId = useMemo(() => {
    const map: Record<string, string> = {};
    for (const [skillKey, targetSlug] of Object.entries(detailSlugsBySkillId)) {
      map[skillKey] = buildEntryDetailPath(locale, "skill", targetSlug);
    }
    return map;
  }, [detailSlugsBySkillId, locale]);

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-16">
      {/* 顶部返回与四级面包屑 */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted-foreground)]">
        <Link href={workflowDetailHref} className="secondary-btn">
          {wfMsg.backToWorkflow}
        </Link>

        <nav
          aria-label={wfMsg.skillsBreadcrumbAria}
          className="flex flex-wrap items-center gap-1.5"
        >
          <Link href={homeHref} className="hover:text-[var(--foreground)]">
            {messages.detail.breadcrumbHome}
          </Link>
          <span aria-hidden="true">/</span>
          <Link
            href={workflowTabHref}
            className="hover:text-[var(--foreground)]"
          >
            {messages.kinds.workflow}
          </Link>
          <span aria-hidden="true">/</span>
          <Link
            href={workflowDetailHref}
            className="hover:text-[var(--foreground)]"
          >
            {header.name}
          </Link>
          <span aria-hidden="true">/</span>
          <span
            aria-current="page"
            className="text-[var(--foreground)] font-medium"
          >
            {wfMsg.skillsPageBreadcrumbCurrent}
          </span>
        </nav>
      </div>

      {/* 紧凑顶部工作流上下文头 */}
      <section className="surface-panel p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[var(--primary)] bg-[var(--primary-soft)] border border-[var(--primary-border)] rounded-md px-2 py-0.5">
                {wfMsg.skillsPageBadge}
              </span>
              <span className="text-xs text-[var(--muted-foreground)] tabular-nums">
                {formatMessage(wfMsg.skillsPageCountTag, {
                  count: repoSkills.length,
                })}
              </span>
              <span className="text-xs text-[var(--muted-foreground)]">·</span>
              <a
                href={repoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-xs text-[var(--link)] hover:underline"
              >
                {repoKey} ↗
              </a>
            </div>
            <h1 className="mt-2 text-xl sm:text-2xl font-semibold tracking-tight text-[var(--foreground)]">
              {formatMessage(wfMsg.skillsPageHeading, { name: header.name })}
            </h1>
            <p className="mt-1.5 text-sm text-[var(--muted-foreground)] max-w-3xl m-0">
              {header.summary}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <CopyButton
              text={cliCommand}
              label={messages.detail.copyFullWorkflow}
              copiedLabel={messages.submit.copiedToast}
              variant="primary"
            />
            <a
              href={repoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="secondary-btn"
            >
              {messages.detail.openRepo} ↗
            </a>
          </div>
        </div>
      </section>

      {/* 首屏直出整宽分页目录表 */}
      <div
        className="mt-5"
        data-workflow-skills-url={buildWorkflowSkillsPath(locale, slug)}
      >
        <WorkflowRepoSkillsCard
          locale={locale}
          repoUrl={repoUrl}
          skills={repoSkills}
          detailPathBySkillId={detailPathBySkillId}
          messages={messages}
          pageSize={20}
        />
      </div>
    </main>
  );
}

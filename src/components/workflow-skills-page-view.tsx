import Link from "next/link";
import { CopyButton } from "@/components/copy-button";
import { WorkflowRepoSkillsCard } from "@/components/workflow-repo-skills-card";
import {
  buildEntryDetailPath,
  buildLocalePath,
  buildWorkflowSkillsPath,
  formatMessage,
  type Messages,
} from "@/lib/i18n";
import type { Locale, LocalizedCatalogEntry } from "@/lib/types";

interface WorkflowSkillsPageViewProps {
  locale: Locale;
  messages: Messages;
  entry: LocalizedCatalogEntry;
  lookupBySlug: Map<string, LocalizedCatalogEntry>;
}

/**
 * 工作流完整 Skill 清单独立目录页：
 * - 首屏直接呈现全宽 5 列分页表格（作用备注、安装量、源码直链、单装命令复制）
 * - 顶部提供清晰面包屑与一键返回工作流主链路实战手册入口
 */
export function WorkflowSkillsPageView({
  locale,
  messages,
  entry,
  lookupBySlug,
}: WorkflowSkillsPageViewProps) {
  const wfMsg = messages.detail.workflow;
  const homeHref = buildLocalePath(locale);
  const workflowTabHref = `${homeHref}?tab=workflow`;
  const workflowDetailHref = buildEntryDetailPath(locale, "workflow", entry.slug);

  const detailPathBySkillId: Record<string, string> = {};
  for (const rs of entry.repoSkills) {
    const key = rs.skillId.toLowerCase();
    const matched = lookupBySlug.get(key);
    if (matched && matched.kind === "skill") {
      detailPathBySkillId[key] = buildEntryDetailPath(locale, "skill", matched.slug);
    }
  }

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
            {entry.name}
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
                  count: entry.repoSkills.length,
                })}
              </span>
              <span className="text-xs text-[var(--muted-foreground)]">·</span>
              <a
                href={entry.repoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-xs text-[var(--link)] hover:underline"
              >
                {entry.repoKey} ↗
              </a>
            </div>
            <h1 className="mt-2 text-xl sm:text-2xl font-semibold tracking-tight text-[var(--foreground)]">
              {formatMessage(wfMsg.skillsPageHeading, { name: entry.name })}
            </h1>
            <p className="mt-1.5 text-sm text-[var(--muted-foreground)] max-w-3xl m-0">
              {entry.summary}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <CopyButton
              text={entry.commands.cli}
              label={messages.detail.copyFullWorkflow}
              copiedLabel={messages.submit.copiedToast}
              variant="primary"
            />
            <a
              href={entry.repoUrl}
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
      <div className="mt-5" data-workflow-skills-url={buildWorkflowSkillsPath(locale, entry.slug)}>
        <WorkflowRepoSkillsCard
          locale={locale}
          repoUrl={entry.repoUrl}
          skills={entry.repoSkills}
          detailPathBySkillId={detailPathBySkillId}
          messages={messages}
          pageSize={20}
        />
      </div>
    </main>
  );
}

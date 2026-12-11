"use client";

import Link from "next/link";
import {
  useAppLocale,
  useSyncDocumentTitle,
} from "@/components/app-locale-provider";
import { CommandSwitcher } from "@/components/command-switcher";
import { CopyButton } from "@/components/copy-button";
import { DetailBreadcrumb } from "@/components/detail-breadcrumb";
import { Sparkline } from "@/components/sparkline";
import type { LinkedEntryRef } from "@/lib/detail-bilingual";
import {
  buildEntryDetailPath,
  buildWorkflowSkillsPath,
  formatMessage,
} from "@/lib/i18n";
import type {
  Locale,
  LocalizedCatalogEntry,
  WorkflowSpecPayload,
} from "@/lib/types";

interface WorkflowDetailViewProps {
  entryByLocale: Record<Locale, LocalizedCatalogEntry>;
  linkedByLocale: Record<Locale, Record<string, LinkedEntryRef>>;
  repoSkillCount: number;
  topRepoSkillIds: string[];
}

/**
 * 工作流专属详尽详情页：支持顶部零延迟中英瞬切，包含核心思路、适用边界、分阶段实战手册、词典与多端整套安装
 */
export function WorkflowDetailView({
  entryByLocale,
  linkedByLocale,
  repoSkillCount,
  topRepoSkillIds,
}: WorkflowDetailViewProps) {
  const { locale, messages } = useAppLocale();
  const entry = entryByLocale[locale];
  const linkedMap = linkedByLocale[locale];
  const spec = entry.specPayload as WorkflowSpecPayload;
  const wfMsg = messages.detail.workflow;
  const hasRepoSkills = repoSkillCount > 0;
  const skillsPageHref = buildWorkflowSkillsPath(locale, entry.slug);
  const topSkillPreview = topRepoSkillIds.join(" · ");

  useSyncDocumentTitle(`${entry.name} · ${messages.site.title}`);

  const scaleBadgeText = hasRepoSkills
    ? formatMessage(wfMsg.liveScaleSummary, {
        phases: spec.phases.length,
        count: repoSkillCount,
      })
    : spec.includedCount;

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-16">
      <DetailBreadcrumb
        locale={locale}
        messages={messages}
        kind="workflow"
        itemName={entry.name}
        isFallbackToZh={entry.isDetailFallbackToZh}
      />

      {/* 顶部核心信息卡片 */}
      <section className="surface-panel p-6">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[var(--primary)] bg-[var(--primary-soft)] border border-[var(--primary-border)] rounded-md px-2 py-0.5">
                {wfMsg.badge}
              </span>
              {entry.curationTier === "reviewed" ? (
                <span className="badge-reviewed">
                  {messages.detail.reviewedBadge}
                </span>
              ) : (
                <span className="badge-auto">{messages.table.untested}</span>
              )}
              {entry.isOfficial && (
                <span className="badge-official">
                  {messages.detail.officialBadge}
                </span>
              )}
              {entry.isBreakout && (
                <span className="badge-breakout">
                  {messages.table.breakoutTag}
                </span>
              )}
              <span className="text-xs text-[var(--muted-foreground)]">
                {scaleBadgeText} · {entry.sourceType} · {entry.updatedLabel}
              </span>
            </div>
            <h1 className="mt-2.5 text-2xl sm:text-[28px] font-semibold tracking-tight text-[var(--foreground)]">
              {entry.name}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs text-[var(--muted-foreground)]">
              <a
                href={entry.repoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[var(--link)] hover:underline font-medium"
              >
                {entry.repoKey} ↗
              </a>
              <span>·</span>
              <span>
                {wfMsg.audience}
                {spec.audience}
              </span>
            </div>
            <p className="mt-3 text-sm text-[var(--foreground)] leading-relaxed max-w-3xl">
              {entry.verdict}
            </p>

            {hasRepoSkills && (
              <div className="mt-4 pt-3.5 border-t border-[var(--card-border)] flex flex-wrap items-center gap-x-3 gap-y-2">
                <Link
                  href={skillsPageHref}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--primary-border)] bg-[var(--primary-soft)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--primary)] hover:bg-[var(--primary)] hover:text-[var(--primary-foreground)] transition-colors no-underline"
                >
                  {formatMessage(wfMsg.viewAllRepoSkillsCta, {
                    count: repoSkillCount,
                  })}{" "}
                  →
                </Link>
                <span className="text-xs text-[var(--muted-foreground)]">
                  {formatMessage(wfMsg.viewAllRepoSkillsHint, {
                    preview: topSkillPreview,
                  })}
                </span>
              </div>
            )}
          </div>

          <div className="lg:w-72 shrink-0 rounded-xl border border-[var(--border)] bg-[var(--content)] p-4 space-y-3">
            <div className="grid grid-cols-3 gap-2 text-center pb-3 border-b border-[var(--border)]">
              <div>
                <div className="text-xs text-[var(--muted-foreground)]">
                  {messages.detail.overallScore}
                </div>
                <div className="mt-0.5 text-xl font-semibold tabular-nums text-[var(--primary)]">
                  {Math.round(entry.overallScore)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--muted-foreground)]">
                  {messages.detail.reviewScore}
                </div>
                {entry.reviewScore !== null ? (
                  <div className="mt-0.5 text-xl font-semibold tabular-nums text-[var(--foreground)]">
                    {entry.reviewScore.toFixed(1)}
                  </div>
                ) : (
                  <div className="mt-1.5 text-xs font-medium text-[var(--muted-foreground)] whitespace-nowrap">
                    {messages.detail.unratedShort}
                  </div>
                )}
              </div>
              <div>
                <div className="text-xs text-[var(--muted-foreground)] whitespace-nowrap">
                  {entry.popularityUnit === "installs"
                    ? messages.detail.installs
                    : entry.popularityUnit === "npm_weekly"
                      ? messages.detail.weeklyDownloads
                      : messages.detail.githubStars}
                </div>
                <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--foreground)]">
                  {entry.popularityLabel}
                </div>
              </div>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--muted-foreground)]">
                {messages.detail.trend7d}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 font-medium tabular-nums ${
                  entry.trend7d !== null && entry.trend7d < 0
                    ? "text-[var(--muted-foreground)]"
                    : "text-[var(--success)]"
                }`}
              >
                {entry.trend7d !== null
                  ? `${entry.trend7d >= 0 ? "+" : ""}${entry.trend7d.toFixed(1)}%`
                  : messages.table.newListing}
                <Sparkline points={entry.sparkline7d} />
              </span>
            </div>
            {entry.delta7dLabel && (
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--muted-foreground)]">
                  {messages.detail.delta7d}
                </span>
                <span className="font-medium tabular-nums text-[var(--success)]">
                  {entry.delta7dLabel}
                </span>
              </div>
            )}
            {entry.popularityUnit !== "stars" && entry.githubStarsLabel && (
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--muted-foreground)]">
                  {messages.detail.githubStars}
                </span>
                <span className="font-medium tabular-nums text-[var(--foreground)]">
                  {entry.githubStarsLabel}
                </span>
              </div>
            )}
            <div className="text-xs text-[var(--muted-foreground)]">
              {wfMsg.adoptionCost}
              {spec.adoptionCost}
            </div>
            <div className="text-xs text-[var(--muted-foreground)]">
              {messages.detail.compatibleClients}
              {entry.clients.join(" · ")}
            </div>
            <CopyButton
              text={entry.commands.cli}
              label={messages.detail.copyFullWorkflow}
              copiedLabel={messages.submit.copiedToast}
              variant="primary"
              className="w-full"
            />
          </div>
        </div>
      </section>

      {/* 主体双栏 */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          <section className="surface-panel p-5">
            <h2 className="text-base font-semibold text-[var(--foreground)]">
              {wfMsg.philosophy}
            </h2>
            <p className="mt-2 text-sm text-[var(--foreground)] leading-relaxed">
              {spec.philosophy}
            </p>

            <div className="mt-4 pt-4 border-t border-[var(--border)] grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <h3 className="text-xs font-semibold text-[var(--success)]">
                  {wfMsg.whenToUse}
                </h3>
                <ul className="mt-1.5 space-y-1.5 pl-4 text-[13px] text-[var(--foreground)]">
                  {spec.whenToUse.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="text-xs font-semibold text-[var(--warning)]">
                  {wfMsg.whenNotToUse}
                </h3>
                <ul className="mt-1.5 space-y-1.5 pl-4 text-[13px] text-[var(--foreground)]">
                  {spec.whenNotToUse.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          <section>
            <div className="pb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold text-[var(--foreground)]">
                {formatMessage(wfMsg.phasesHeading, {
                  count: spec.phases.length,
                })}
              </h2>
              <span className="text-xs text-[var(--muted-foreground)]">
                {wfMsg.phasesHint}
              </span>
            </div>

            <div className="step-timeline">
              {spec.phases.map((phase) => {
                const linkedItems = phase.linkedSlugs
                  .map((s) => linkedMap[s])
                  .filter((v): v is LinkedEntryRef => Boolean(v));

                return (
                  <article
                    key={phase.step}
                    className="relative pl-11 pb-5 last:pb-0"
                  >
                    <div className="step-badge tabular-nums absolute left-0 top-0 z-10">
                      {phase.step}
                    </div>
                    <div className="surface-panel p-5">
                      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 pb-3 border-b border-[var(--card-border)]">
                        <h3 className="text-base font-semibold text-[var(--foreground)]">
                          {phase.name}
                        </h3>
                        <span className="text-xs font-medium text-[var(--primary)]">
                          {wfMsg.triggerPrefix}
                          {phase.trigger}
                        </span>
                      </div>

                      <p className="mt-3 text-sm text-[var(--foreground)] leading-relaxed">
                        {phase.goal}
                      </p>

                      <div className="mt-3 rounded-lg bg-[var(--content)] border border-[var(--border)] p-3 text-[13px]">
                        <div className="text-xs font-medium text-[var(--muted-foreground)] mb-1">
                          {wfMsg.promptExample}
                        </div>
                        <div className="text-[var(--foreground)]">
                          {phase.promptExample}
                        </div>
                      </div>

                      <div className="mt-2.5 text-[13px] text-[var(--muted-foreground)]">
                        <span className="font-medium text-[var(--foreground)]">
                          {wfMsg.branchPrefix}
                        </span>
                        {phase.branchNote}
                      </div>

                      <div className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--content)] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                        <code className="font-mono text-xs text-[var(--foreground)] break-all">
                          {phase.installCmd}
                        </code>
                        <CopyButton
                          text={phase.installCmd}
                          label={messages.detail.copyStepCmd}
                          copiedLabel={messages.submit.copiedToast}
                          className="shrink-0"
                        />
                      </div>

                      <div className="mt-3 flex flex-col gap-3 pt-3 border-t border-[var(--card-border)]">
                        <div className="text-xs text-[var(--muted-foreground)] leading-relaxed">
                          <span className="font-medium text-[var(--warning)]">
                            {wfMsg.pitfallPrefix}
                          </span>
                          {phase.pitfall}
                        </div>

                        {linkedItems.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {linkedItems.map((li) => (
                              <Link
                                key={li.slug}
                                href={buildEntryDetailPath(
                                  locale,
                                  li.kind,
                                  li.slug
                                )}
                                className="secondary-btn"
                              >
                                {li.name} · {messages.kinds[li.kind]}
                              </Link>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {hasRepoSkills && (
              <div className="mt-5 surface-panel px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[var(--foreground)]">
                    {formatMessage(wfMsg.repoSkillsCalloutTitle, {
                      count: repoSkillCount,
                    })}
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--muted-foreground)] m-0">
                    {wfMsg.repoSkillsCalloutDesc}
                  </p>
                </div>
                <Link href={skillsPageHref} className="primary-btn shrink-0">
                  {formatMessage(wfMsg.viewAllRepoSkillsCta, {
                    count: repoSkillCount,
                  })}{" "}
                  →
                </Link>
              </div>
            )}
          </section>
        </div>

        <aside className="lg:col-span-4 space-y-5">
          <CommandSwitcher
            heading={wfMsg.installHeading}
            copyLabel={messages.detail.copyCurrentCmd}
            copiedLabel={messages.submit.copiedToast}
            fullWidthCopy
            tabs={[
              { key: "cli", label: wfMsg.tabCli, code: entry.commands.cli },
              {
                key: "cursor",
                label: wfMsg.tabCursor,
                code: entry.commands.cursor ?? "",
              },
              {
                key: "claude",
                label: wfMsg.tabSubset,
                code: entry.commands.claude ?? "",
              },
            ]}
          />

          <section className="surface-panel p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-[var(--success)]">
                {messages.detail.prosWorkflow}
              </h2>
              <ul className="mt-2 space-y-1.5 pl-4 text-[13px] text-[var(--foreground)]">
                {entry.pros.map((p, idx) => (
                  <li key={idx}>{p}</li>
                ))}
              </ul>
            </div>
            <div className="pt-3 border-t border-[var(--border)]">
              <h2 className="text-sm font-semibold text-[var(--warning)]">
                {messages.detail.pitfallsWorkflow}
              </h2>
              <ul className="mt-2 space-y-1.5 pl-4 text-[13px] text-[var(--foreground)]">
                {entry.pitfalls.map((p, idx) => (
                  <li key={idx}>{p}</li>
                ))}
              </ul>
            </div>
          </section>

          <section className="surface-panel p-5">
            <h2 className="text-sm font-semibold text-[var(--foreground)]">
              {wfMsg.glossaryHeading}
            </h2>
            <dl className="mt-3 space-y-2.5 m-0">
              {spec.glossary.map((item, idx) => (
                <div
                  key={idx}
                  className="pb-2.5 last:pb-0 border-b last:border-b-0 border-[var(--card-border)]"
                >
                  <dt className="text-[13px] font-semibold text-[var(--foreground)]">
                    {item.term}
                  </dt>
                  <dd className="m-0 mt-0.5 text-xs text-[var(--muted-foreground)] leading-relaxed">
                    {item.desc}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="rounded-xl border border-[var(--warning-border)] bg-[var(--warning-soft)] p-4 text-[13px]">
            <h2 className="text-sm font-semibold text-[var(--foreground)]">
              {messages.detail.security}
            </h2>
            <p className="mt-1 text-xs text-[var(--muted-foreground)] leading-relaxed m-0">
              {entry.securityNote}
            </p>
          </section>
        </aside>
      </div>

      {entry.curationTier === "auto" && (
        <footer className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--content)] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 text-xs text-[var(--muted-foreground)] leading-relaxed">
            <strong className="text-[var(--foreground)] font-medium">
              {messages.detail.autoBannerTitle}：
            </strong>
            {messages.detail.autoBannerBody}
          </div>
          <a
            href={entry.repoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="secondary-btn shrink-0"
          >
            {messages.detail.openRepo} ↗
          </a>
        </footer>
      )}
    </main>
  );
}

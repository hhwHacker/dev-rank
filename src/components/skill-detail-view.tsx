import Link from "next/link";
import { CommandSwitcher } from "@/components/command-switcher";
import { CopyButton } from "@/components/copy-button";
import { DetailBreadcrumb } from "@/components/detail-breadcrumb";
import { Sparkline } from "@/components/sparkline";
import { buildEntryDetailPath, type Messages } from "@/lib/i18n";
import type {
  Locale,
  LocalizedCatalogEntry,
  SkillSpecPayload,
} from "@/lib/types";

interface SkillDetailViewProps {
  locale: Locale;
  messages: Messages;
  entry: LocalizedCatalogEntry;
  lookupBySlug: Map<string, LocalizedCatalogEntry>;
}

/**
 * Agent Skill 专属独立详情页：上下文体量/触发时机、多端 CLI 安装、装前 vs 装后实测对比与核心规则拆解
 */
export function SkillDetailView({
  locale,
  messages,
  entry,
  lookupBySlug,
}: SkillDetailViewProps) {
  const spec = entry.specPayload as SkillSpecPayload;
  const skillMsg = messages.detail.skill;

  const relatedWorkflows = entry.relatedWorkflowSlugs
    .map((s) => lookupBySlug.get(s))
    .filter((v): v is LocalizedCatalogEntry => Boolean(v));
  const pairedItems = entry.pairedSlugs
    .map((s) => lookupBySlug.get(s))
    .filter((v): v is LocalizedCatalogEntry => Boolean(v));

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-16">
      <DetailBreadcrumb
        locale={locale}
        messages={messages}
        kind="skill"
        itemName={entry.name}
        isFallbackToZh={entry.isDetailFallbackToZh}
      />

      <section className="surface-panel p-6">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[var(--foreground)] bg-[var(--content)] border border-[var(--border)] rounded-md px-2 py-0.5">
                {skillMsg.badge}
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
                {entry.scenarioLabel} · {entry.sourceType} · {entry.updatedLabel}
              </span>
            </div>
            <h1 className="mt-2.5 text-2xl sm:text-[28px] font-semibold tracking-tight text-[var(--foreground)]">
              {entry.name}
            </h1>
            <div className="mt-1 font-mono text-xs">
              <a
                href={entry.repoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[var(--link)] hover:underline font-medium"
              >
                {entry.repoKey} ↗
              </a>
            </div>
            <p className="mt-3 text-sm text-[var(--foreground)] leading-relaxed max-w-3xl">
              {entry.summary}
            </p>

            <div className="mt-4 pt-3 border-t border-[var(--border)] grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-[var(--muted-foreground)] block">
                  {skillMsg.tokenFootprint}
                </span>
                <strong className="text-[var(--foreground)] font-semibold text-[13px]">
                  {spec.tokenFootprint}
                </strong>
              </div>
              <div>
                <span className="text-[var(--muted-foreground)] block">
                  {skillMsg.triggerMode}
                </span>
                <strong className="text-[var(--foreground)] font-semibold text-[13px]">
                  {spec.triggerMode}
                </strong>
              </div>
            </div>
          </div>

          <div className="lg:w-64 shrink-0 rounded-xl border border-[var(--border)] bg-[var(--content)] p-4 space-y-3">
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
            <CopyButton
              text={entry.commands.cli}
              label={messages.detail.copyDefaultSkill}
              copiedLabel={messages.submit.copiedToast}
              variant="primary"
              className="w-full"
            />
          </div>
        </div>
      </section>

      {/* 主体 8:4 双栏：左侧首屏直接呈现 Skill 详细讲解、核心生效规则与装前装后对比，右侧集中放安装命令与实测要点 */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-5">
          <section className="surface-panel p-5 sm:p-6">
            <h2 className="text-base font-semibold text-[var(--foreground)]">
              {skillMsg.guideHeading}
            </h2>
            <p className="mt-2.5 text-sm text-[var(--foreground)] leading-relaxed">
              {entry.verdict}
            </p>

            <div className="mt-5 pt-4 border-t border-[var(--border)]">
              <h3 className="text-sm font-semibold text-[var(--foreground)]">
                {skillMsg.rulesHeading}
              </h3>
              <ol className="mt-3 space-y-2.5 list-none p-0 m-0">
                {spec.rules.map((rule, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-3 rounded-xl border border-[var(--card-border)] bg-[var(--content)] px-3.5 py-2.5"
                  >
                    <span className="step-badge shrink-0 tabular-nums">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <span className="text-[13px] text-[var(--foreground)] leading-relaxed pt-0.5">
                      {rule}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          </section>

          <section className="surface-panel p-5 sm:p-6">
            <h2 className="text-base font-semibold text-[var(--foreground)]">
              {skillMsg.beforeAfterHeading}
            </h2>
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] p-4">
                <div className="text-xs font-semibold text-[var(--danger)]">
                  {skillMsg.beforeLabel}
                </div>
                <p className="mt-1.5 text-[13px] text-[var(--foreground)] leading-relaxed m-0">
                  {spec.beforeAfter.before}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--success-border)] bg-[var(--success-soft)] p-4">
                <div className="text-xs font-semibold text-[var(--success)]">
                  {skillMsg.afterLabel}
                </div>
                <p className="mt-1.5 text-[13px] text-[var(--foreground)] leading-relaxed m-0">
                  {spec.beforeAfter.after}
                </p>
              </div>
            </div>
          </section>

          <section className="surface-panel p-5 sm:p-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <h2 className="text-sm font-semibold text-[var(--success)]">
                  {messages.detail.prosSkill}
                </h2>
                <ul className="mt-2.5 space-y-1.5 pl-4 text-[13px] text-[var(--foreground)] leading-relaxed">
                  {entry.pros.map((p, idx) => (
                    <li key={idx}>{p}</li>
                  ))}
                </ul>
              </div>
              <div className="pt-4 md:pt-0 border-t md:border-t-0 md:border-l border-[var(--border)] md:pl-5">
                <h2 className="text-sm font-semibold text-[var(--warning)]">
                  {messages.detail.pitfalls}
                </h2>
                <ul className="mt-2.5 space-y-1.5 pl-4 text-[13px] text-[var(--foreground)] leading-relaxed">
                  {entry.pitfalls.map((p, idx) => (
                    <li key={idx}>{p}</li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        </div>

        <aside className="lg:col-span-4 space-y-5">
          <CommandSwitcher
            heading={skillMsg.installHeading}
            copyLabel={messages.detail.copyCurrentCmd}
            copiedLabel={messages.submit.copiedToast}
            footerNote={`${messages.detail.compatibleClients}${entry.clients.join(" · ")}`}
            fullWidthCopy
            tabs={[
              { key: "cli", label: skillMsg.tabCli, code: entry.commands.cli },
              {
                key: "cursor",
                label: skillMsg.tabCursor,
                code: entry.commands.cursor ?? "",
              },
              {
                key: "claude",
                label: skillMsg.tabClaude,
                code: entry.commands.claude ?? "",
              },
            ]}
          />

          {relatedWorkflows.length > 0 && (
            <section className="surface-panel p-5">
              <h2 className="text-sm font-semibold text-[var(--foreground)]">
                {messages.detail.relatedWorkflowsSkill}
              </h2>
              <div className="mt-2.5 space-y-2">
                {relatedWorkflows.map((wf) => (
                  <Link
                    key={wf.slug}
                    href={buildEntryDetailPath(locale, "workflow", wf.slug)}
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--content)] hover:border-[var(--primary)] hover:bg-[var(--primary-soft)] px-3.5 py-2.5 no-underline flex items-center justify-between gap-2 transition-colors"
                  >
                    <span className="text-[13px] font-medium text-[var(--foreground)]">
                      {wf.name}
                    </span>
                    <span className="text-xs font-medium text-[var(--primary)] shrink-0">
                      {messages.table.viewDetail} →
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {pairedItems.length > 0 && (
            <section className="surface-panel p-5">
              <h2 className="text-sm font-semibold text-[var(--foreground)]">
                {messages.detail.pairedItems}
              </h2>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {pairedItems.map((p) => (
                  <Link
                    key={p.slug}
                    href={buildEntryDetailPath(locale, p.kind, p.slug)}
                    className="secondary-btn"
                  >
                    {p.name} · {messages.kinds[p.kind]}
                  </Link>
                ))}
              </div>
            </section>
          )}

          <section className="rounded-xl border border-[var(--warning-border)] bg-[var(--warning-soft)] p-4">
            <h2 className="text-sm font-semibold text-[var(--foreground)]">
              {messages.detail.security}
            </h2>
            <p className="mt-1 text-[13px] text-[var(--muted-foreground)] leading-relaxed m-0">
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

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

      <section className="ink-panel p-6 bg-[#fdf4e8]">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-xs font-extrabold text-[#181715] bg-[#fffdf8] border-[1.5px] border-[#181715] rounded-md px-2 py-0.5">
                {skillMsg.badge}
              </span>
              <span className="text-xs font-bold text-[#5a554c]">
                {entry.scenarioLabel} · {entry.sourceType} · {entry.updatedLabel}
              </span>
            </div>
            <h1 className="mt-2.5 text-2xl sm:text-[28px] font-extrabold tracking-tight text-[#181715]">
              {entry.name}
            </h1>
            <div className="mt-1 font-mono text-xs">
              <a
                href={entry.repoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#c95514] hover:underline font-semibold"
              >
                {entry.repoKey} ↗
              </a>
            </div>
            <p className="mt-3 text-sm text-[#181715] leading-relaxed max-w-3xl">
              {entry.verdict}
            </p>

            <div className="mt-4 pt-3 border-t border-[#e5d5be] grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-[#5a554c] block">
                  {skillMsg.tokenFootprint}
                </span>
                <strong className="text-[#181715] text-[13px]">
                  {spec.tokenFootprint}
                </strong>
              </div>
              <div>
                <span className="text-[#5a554c] block">
                  {skillMsg.triggerMode}
                </span>
                <strong className="text-[#181715] text-[13px]">
                  {spec.triggerMode}
                </strong>
              </div>
            </div>
          </div>

          <div className="lg:w-64 shrink-0 rounded-xl border-[1.5px] border-[#181715] bg-[#fffdf8] p-4 space-y-3">
            <div className="grid grid-cols-3 gap-2 text-center pb-3 border-b border-[#e5ddd0]">
              <div>
                <div className="text-xs text-[#5a554c]">
                  {messages.detail.overallScore}
                </div>
                <div className="mt-0.5 text-xl font-extrabold tabular-nums text-[#e86a22]">
                  {Math.round(entry.overallScore)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#5a554c]">
                  {messages.detail.reviewScore}
                </div>
                <div className="mt-0.5 text-xl font-extrabold tabular-nums text-[#181715]">
                  {entry.reviewScore !== null
                    ? entry.reviewScore.toFixed(1)
                    : messages.table.untested}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#5a554c]">
                  {messages.detail.installs}
                </div>
                <div className="mt-0.5 text-base font-extrabold tabular-nums text-[#181715]">
                  {entry.popularityLabel}
                </div>
              </div>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#5a554c]">{messages.detail.trend7d}</span>
              <span className="inline-flex items-center gap-1.5 font-bold text-[#1f7a4c] tabular-nums">
                {entry.trend7d !== null
                  ? `+${entry.trend7d.toFixed(1)}%`
                  : messages.table.newListing}
                <Sparkline points={entry.sparkline7d} />
              </span>
            </div>
            <CopyButton
              text={entry.commands.cli}
              label={messages.detail.copyDefaultSkill}
              copiedLabel={messages.submit.copiedToast}
              variant="orange"
              className="w-full"
            />
          </div>
        </div>
      </section>

      <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-5">
          <CommandSwitcher
            heading={skillMsg.installHeading}
            copyLabel={messages.detail.copyCommand}
            copiedLabel={messages.submit.copiedToast}
            footerNote={`${messages.detail.compatibleClients}${entry.clients.join(" · ")}`}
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

          <section className="ink-panel p-5">
            <h2 className="text-base font-extrabold text-[#181715]">
              {skillMsg.beforeAfterHeading}
            </h2>
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="rounded-xl border border-[#e3c7b8] bg-[#fff5f0] p-4">
                <div className="text-xs font-extrabold text-[#b45309]">
                  {skillMsg.beforeLabel}
                </div>
                <p className="mt-1.5 text-[13px] text-[#181715] leading-relaxed m-0">
                  {spec.beforeAfter.before}
                </p>
              </div>
              <div className="rounded-xl border-[1.5px] border-[#181715] bg-[#f3fbf6] p-4">
                <div className="text-xs font-extrabold text-[#1f7a4c]">
                  {skillMsg.afterLabel}
                </div>
                <p className="mt-1.5 text-[13px] text-[#181715] leading-relaxed m-0">
                  {spec.beforeAfter.after}
                </p>
              </div>
            </div>
          </section>

          <section className="ink-panel p-5">
            <h2 className="text-base font-extrabold text-[#181715]">
              {skillMsg.rulesHeading}
            </h2>
            <ol className="mt-3 space-y-2 pl-5 text-[13px] text-[#181715] leading-relaxed">
              {spec.rules.map((rule, idx) => (
                <li key={idx}>{rule}</li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="lg:col-span-5 space-y-5">
          <section className="ink-panel p-5 space-y-4">
            <div>
              <h2 className="text-sm font-extrabold text-[#1f7a4c]">
                {messages.detail.prosSkill}
              </h2>
              <ul className="mt-2 space-y-1.5 pl-4 text-[13px] text-[#181715]">
                {entry.pros.map((p, idx) => (
                  <li key={idx}>{p}</li>
                ))}
              </ul>
            </div>
            <div className="pt-3 border-t border-[#e5ddd0]">
              <h2 className="text-sm font-extrabold text-[#b45309]">
                {messages.detail.pitfalls}
              </h2>
              <ul className="mt-2 space-y-1.5 pl-4 text-[13px] text-[#181715]">
                {entry.pitfalls.map((p, idx) => (
                  <li key={idx}>{p}</li>
                ))}
              </ul>
            </div>
          </section>

          <section className="rounded-xl border-[1.5px] border-[#181715] bg-[#fff5eb] p-4">
            <h2 className="text-sm font-extrabold text-[#181715]">
              {messages.detail.security}
            </h2>
            <p className="mt-1 text-[13px] text-[#5a554c] leading-relaxed m-0">
              {entry.securityNote}
            </p>
          </section>

          {relatedWorkflows.length > 0 && (
            <section className="ink-panel p-5">
              <h2 className="text-sm font-extrabold text-[#181715]">
                {messages.detail.relatedWorkflowsSkill}
              </h2>
              <div className="mt-2.5 space-y-2">
                {relatedWorkflows.map((wf) => (
                  <Link
                    key={wf.slug}
                    href={buildEntryDetailPath(locale, "workflow", wf.slug)}
                    className="w-full rounded-xl border-[1.5px] border-[#181715] bg-[#fdf4e8] hover:bg-[#ffecd6] px-3.5 py-2.5 no-underline flex items-center justify-between gap-2"
                  >
                    <span className="text-[13px] font-bold text-[#181715]">
                      {wf.name}
                    </span>
                    <span className="text-xs font-extrabold text-[#e86a22] shrink-0">
                      {messages.table.viewDetail} →
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {pairedItems.length > 0 && (
            <section className="ink-panel p-5">
              <h2 className="text-sm font-extrabold text-[#181715]">
                {messages.detail.pairedItems}
              </h2>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {pairedItems.map((p) => (
                  <Link
                    key={p.slug}
                    href={buildEntryDetailPath(locale, p.kind, p.slug)}
                    className="ink-btn"
                  >
                    {p.name} · {messages.kinds[p.kind]}
                  </Link>
                ))}
              </div>
            </section>
          )}
        </aside>
      </div>
    </main>
  );
}

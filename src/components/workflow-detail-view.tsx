import Link from "next/link";
import { CommandSwitcher } from "@/components/command-switcher";
import { CopyButton } from "@/components/copy-button";
import { DetailBreadcrumb } from "@/components/detail-breadcrumb";
import {
  buildEntryDetailPath,
  formatMessage,
  type Messages,
} from "@/lib/i18n";
import type {
  Locale,
  LocalizedCatalogEntry,
  WorkflowSpecPayload,
} from "@/lib/types";

interface WorkflowDetailViewProps {
  locale: Locale;
  messages: Messages;
  entry: LocalizedCatalogEntry;
  lookupBySlug: Map<string, LocalizedCatalogEntry>;
}

/**
 * 工作流专属详尽详情页：核心思路、适用边界、分阶段实战手册（含提示词示例、分支流转、单步命令与避坑）、词典与多端整套安装
 */
export function WorkflowDetailView({
  locale,
  messages,
  entry,
  lookupBySlug,
}: WorkflowDetailViewProps) {
  const spec = entry.specPayload as WorkflowSpecPayload;
  const wfMsg = messages.detail.workflow;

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
      <section className="ink-panel p-6 bg-[#fdf4e8]">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-xs font-extrabold text-white bg-[#e86a22] border border-[#181715] rounded-md px-2 py-0.5">
                {wfMsg.badge}
              </span>
              <span className="text-xs font-bold text-[#5a554c]">
                {spec.includedCount} · {entry.sourceType} · {entry.updatedLabel}
              </span>
            </div>
            <h1 className="mt-2.5 text-2xl sm:text-[28px] font-extrabold tracking-tight text-[#181715]">
              {entry.name}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs text-[#5a554c]">
              <a
                href={entry.repoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#c95514] hover:underline font-semibold"
              >
                {entry.repoKey} ↗
              </a>
              <span>·</span>
              <span>
                {wfMsg.audience}
                {spec.audience}
              </span>
            </div>
            <p className="mt-3 text-sm text-[#181715] leading-relaxed max-w-3xl">
              {entry.verdict}
            </p>
          </div>

          <div className="lg:w-72 shrink-0 rounded-xl border-[1.5px] border-[#181715] bg-[#fffdf8] p-4 space-y-3">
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
                  {messages.detail.trend7dGrowth}
                </div>
                <div className="mt-0.5 text-base font-extrabold tabular-nums text-[#1f7a4c]">
                  {entry.trend7d !== null
                    ? `+${entry.trend7d.toFixed(1)}%`
                    : messages.table.newListing}
                </div>
              </div>
            </div>
            <div className="text-xs text-[#5a554c]">
              {wfMsg.adoptionCost}
              {spec.adoptionCost}
            </div>
            <div className="text-xs text-[#5a554c]">
              {messages.detail.compatibleClients}
              {entry.clients.join(" · ")}
            </div>
            <CopyButton
              text={entry.commands.cli}
              label={messages.detail.copyFullWorkflow}
              copiedLabel={messages.submit.copiedToast}
              variant="orange"
              className="w-full"
            />
          </div>
        </div>
      </section>

      {/* 主体双栏 */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          <section className="ink-panel p-5">
            <h2 className="text-base font-extrabold text-[#181715]">
              {wfMsg.philosophy}
            </h2>
            <p className="mt-2 text-sm text-[#181715] leading-relaxed">
              {spec.philosophy}
            </p>

            <div className="mt-4 pt-4 border-t border-[#e5ddd0] grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <h3 className="text-xs font-extrabold text-[#1f7a4c]">
                  {wfMsg.whenToUse}
                </h3>
                <ul className="mt-1.5 space-y-1.5 pl-4 text-[13px] text-[#181715]">
                  {spec.whenToUse.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="text-xs font-extrabold text-[#b45309]">
                  {wfMsg.whenNotToUse}
                </h3>
                <ul className="mt-1.5 space-y-1.5 pl-4 text-[13px] text-[#181715]">
                  {spec.whenNotToUse.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          <section>
            <div className="pb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-extrabold text-[#181715]">
                {formatMessage(wfMsg.phasesHeading, {
                  count: spec.phases.length,
                })}
              </h2>
              <span className="text-xs text-[#5a554c]">{wfMsg.phasesHint}</span>
            </div>

            <div className="step-timeline">
              {spec.phases.map((phase) => {
                const linkedItems = phase.linkedSlugs
                  .map((s) => lookupBySlug.get(s))
                  .filter((v): v is LocalizedCatalogEntry => Boolean(v));

                return (
                  <article
                    key={phase.step}
                    className="relative pl-12 pb-6 last:pb-0"
                  >
                    <div className="step-badge tabular-nums absolute left-0 top-0 z-10">
                      {phase.step}
                    </div>
                    <div className="ink-panel p-5">
                      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 pb-3 border-b border-[#e5ddd0]">
                        <h3 className="text-base font-extrabold text-[#181715]">
                          {phase.name}
                        </h3>
                        <span className="text-xs font-semibold text-[#c95514]">
                          {wfMsg.triggerPrefix}
                          {phase.trigger}
                        </span>
                      </div>

                      <p className="mt-3 text-sm text-[#181715] leading-relaxed">
                        {phase.goal}
                      </p>

                      <div className="mt-3 rounded-xl bg-[#faf7f0] border border-[#dfd5c5] p-3 text-[13px]">
                        <div className="text-xs font-bold text-[#5a554c] mb-1">
                          {wfMsg.promptExample}
                        </div>
                        <div className="text-[#181715] font-medium">
                          {phase.promptExample}
                        </div>
                      </div>

                      <div className="mt-2.5 text-[13px] text-[#5a554c]">
                        <span className="font-bold text-[#181715]">
                          {wfMsg.branchPrefix}
                        </span>
                        {phase.branchNote}
                      </div>

                      <div className="mt-3 rounded-xl border-[1.5px] border-[#181715] bg-[#fffdf8] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                        <code className="font-mono text-xs text-[#181715] break-all">
                          {phase.installCmd}
                        </code>
                        <CopyButton
                          text={phase.installCmd}
                          label={messages.detail.copyStepCmd}
                          copiedLabel={messages.submit.copiedToast}
                          className="shrink-0"
                        />
                      </div>

                      <div className="mt-3 flex flex-col gap-3 pt-3 border-t border-[#e5ddd0]">
                        <div className="text-xs text-[#5a554c] leading-relaxed">
                          <span className="font-bold text-[#b45309]">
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
                                className="ink-btn"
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

          <section className="ink-panel p-5 space-y-4">
            <div>
              <h2 className="text-sm font-extrabold text-[#1f7a4c]">
                {messages.detail.prosWorkflow}
              </h2>
              <ul className="mt-2 space-y-1.5 pl-4 text-[13px] text-[#181715]">
                {entry.pros.map((p, idx) => (
                  <li key={idx}>{p}</li>
                ))}
              </ul>
            </div>
            <div className="pt-3 border-t border-[#e5ddd0]">
              <h2 className="text-sm font-extrabold text-[#b45309]">
                {messages.detail.pitfallsWorkflow}
              </h2>
              <ul className="mt-2 space-y-1.5 pl-4 text-[13px] text-[#181715]">
                {entry.pitfalls.map((p, idx) => (
                  <li key={idx}>{p}</li>
                ))}
              </ul>
            </div>
          </section>

          <section className="ink-panel p-5">
            <h2 className="text-sm font-extrabold text-[#181715]">
              {wfMsg.glossaryHeading}
            </h2>
            <dl className="mt-3 space-y-2.5 m-0">
              {spec.glossary.map((item, idx) => (
                <div
                  key={idx}
                  className="pb-2.5 last:pb-0 border-b last:border-b-0 border-[#e5ddd0]"
                >
                  <dt className="text-[13px] font-extrabold text-[#181715]">
                    {item.term}
                  </dt>
                  <dd className="m-0 mt-0.5 text-xs text-[#5a554c] leading-relaxed">
                    {item.desc}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="rounded-xl border-[1.5px] border-[#181715] bg-[#fff5eb] p-4 text-[13px]">
            <h2 className="text-sm font-extrabold text-[#181715]">
              {messages.detail.security}
            </h2>
            <p className="mt-1 text-xs text-[#5a554c] leading-relaxed m-0">
              {entry.securityNote}
            </p>
          </section>
        </aside>
      </div>
    </main>
  );
}

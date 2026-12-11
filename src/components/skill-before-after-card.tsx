import { CopyButton } from "@/components/copy-button";
import type { Messages } from "@/lib/i18n";
import type { SkillBeforeAfter } from "@/lib/types";

interface SkillBeforeAfterCardProps {
  beforeAfter: SkillBeforeAfter;
  messages: Messages;
}

/**
 * 渲染轻量代码/终端实测片段，对常见 diff 行（- / +）、命令（$）与注释做语义着色
 */
function SnippetPreview({
  snippet,
  label,
  tone,
}: {
  snippet: string;
  label: string;
  tone: "before" | "after";
}) {
  const lines = snippet.split("\n");
  return (
    <div className="mt-2.5 rounded-lg border border-[var(--border)] bg-[var(--card)] overflow-hidden">
      <div className="flex items-center justify-between px-2.5 py-1 border-b border-[var(--card-border)] bg-[var(--content)] text-[11px] font-medium text-[var(--muted-foreground)]">
        <span>{label}</span>
        <span className="flex items-center gap-1" aria-hidden="true">
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              tone === "before" ? "bg-[var(--danger)]" : "bg-[var(--success)]"
            }`}
          />
          <span className="w-1.5 h-1.5 rounded-full bg-[var(--border)]" />
          <span className="w-1.5 h-1.5 rounded-full bg-[var(--border)]" />
        </span>
      </div>
      <pre className="m-0 p-2.5 text-[11.5px] leading-relaxed font-mono overflow-x-auto whitespace-pre">
        {lines.map((line, i) => {
          const trimmed = line.trimStart();
          let cls = "text-[var(--foreground)]";
          if (
            trimmed.startsWith("- ") ||
            trimmed.startsWith("FAIL") ||
            trimmed.startsWith("ERR") ||
            trimmed.startsWith("✗")
          ) {
            cls = "text-[var(--danger)]";
          } else if (
            trimmed.startsWith("+ ") ||
            trimmed.startsWith("PASS") ||
            trimmed.startsWith("✓") ||
            trimmed.includes("exit 0")
          ) {
            cls = "text-[var(--success)]";
          } else if (trimmed.startsWith("$ ") || trimmed.startsWith("> ")) {
            cls = "text-[var(--primary)] font-semibold";
          } else if (trimmed.startsWith("//") || trimmed.startsWith("# ")) {
            cls = "text-[var(--muted-foreground)]";
          }
          return (
            <div key={i} className={cls}>
              {line || " "}
            </div>
          );
        })}
      </pre>
    </div>
  );
}

/**
 * 为前端视觉类 Skill（如 frontend-design）渲染迷你首屏骨架对照示意图，肉眼 1 秒看出布局差异
 */
function UiLayoutWireframe({
  variant,
  messages,
}: {
  variant: "before" | "after";
  messages: Messages;
}) {
  const skillMsg = messages.detail.skill;

  if (variant === "before") {
    return (
      <div
        className="mt-2.5 rounded-lg border border-[var(--border)] bg-[#141320] p-2.5 text-[10px] select-none"
        aria-hidden="true"
      >
        {/* 典型廉价暗色紫蓝模板：巨大渐变标语 + 4 个假 KPI 卡片把正文挤出首屏 */}
        <div className="rounded-md bg-gradient-to-r from-[#5b21b6] via-[#7c3aed] to-[#2563eb] px-2.5 py-3 text-center text-white">
          <div className="font-semibold tracking-tight text-[11px]">
            {skillMsg.uiBadBanner}
          </div>
          <div className="mt-1.5 inline-block rounded-full bg-white/20 px-2.5 py-0.5 text-[9px]">
            Get Started →
          </div>
        </div>
        <div className="mt-2 grid grid-cols-4 gap-1.5">
          {["99.9%", "10k+", "24/7", "#1 AI"].map((stat) => (
            <div
              key={stat}
              className="rounded border border-white/10 bg-white/5 py-1.5 text-center text-white/75 font-mono text-[9px]"
            >
              {stat}
            </div>
          ))}
        </div>
        <div className="mt-2 rounded border border-dashed border-white/15 py-1 text-center text-white/50 text-[9.5px]">
          {skillMsg.uiBadPushed}
        </div>
      </div>
    );
  }

  return (
    <div
      className="mt-2.5 rounded-lg border border-[var(--border)] bg-[var(--card)] p-2.5 text-[10px] select-none"
      aria-hidden="true"
    >
      {/* 清晰内容优先布局：单行导航 + 分类 Tab + 首屏直出核心数据表 */}
      <div className="flex items-center justify-between pb-1.5 border-b border-[var(--border)]">
        <span className="font-semibold text-[var(--foreground)] text-[10.5px]">
          {skillMsg.uiGoodNav}
        </span>
        <span className="rounded bg-[var(--primary)] px-1.5 py-0.5 text-[8.5px] font-medium text-[var(--primary-foreground)]">
          Filter
        </span>
      </div>
      <div className="mt-1.5 space-y-1">
        {[
          { rank: "#1", width: "w-20", score: "97" },
          { rank: "#2", width: "w-24", score: "95" },
          { rank: "#3", width: "w-16", score: "94" },
        ].map((row) => (
          <div
            key={row.rank}
            className="flex items-center justify-between rounded bg-[var(--content)] px-2 py-1 border border-[var(--card-border)]"
          >
            <div className="flex items-center gap-1.5">
              <span className="font-mono font-semibold text-[var(--primary)] text-[9.5px]">
                {row.rank}
              </span>
              <span className={`h-2 rounded-sm bg-[var(--foreground)]/20 ${row.width}`} />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="font-mono font-semibold text-[var(--foreground)] text-[9.5px]">
                {row.score}
              </span>
              <span className="h-2.5 w-7 rounded-sm bg-[var(--primary)]/85" />
            </div>
          </div>
        ))}
      </div>
      <div className="mt-1.5 text-center text-[9.5px] font-medium text-[var(--success)]">
        ✓ {skillMsg.uiGoodBoard}
      </div>
    </div>
  );
}

/**
 * Skill 同一任务实测对照卡片：
 * - 顶部高亮「核心效果」标签 + 可一键复制试跑的同一测试 Prompt
 * - 左右对比展示真实代码/终端输出或迷你 UI 骨架 + 逐条 ✕/✓ 拆解
 * - 向下兼容仅有 before/after 文本的自动收录条目
 */
export function SkillBeforeAfterCard({
  beforeAfter,
  messages,
}: SkillBeforeAfterCardProps) {
  const skillMsg = messages.detail.skill;
  const beforePoints = beforeAfter.beforePoints?.length
    ? beforeAfter.beforePoints
    : [beforeAfter.before];
  const afterPoints = beforeAfter.afterPoints?.length
    ? beforeAfter.afterPoints
    : [beforeAfter.after];
  const snippetLabel =
    beforeAfter.visualKind === "terminal"
      ? skillMsg.snippetTerminalLabel
      : skillMsg.snippetCodeLabel;

  return (
    <section className="surface-panel p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-[var(--foreground)] m-0">
          {skillMsg.beforeAfterHeading}
        </h2>
        {beforeAfter.impactSummary && (
          <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--success-border)] bg-[var(--success-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--success)]">
            <span aria-hidden="true">✓</span>
            <span>
              {skillMsg.impactPrefix}
              {beforeAfter.impactSummary}
            </span>
          </span>
        )}
      </div>

      {beforeAfter.prompt && (
        <div className="mt-3.5 rounded-xl border border-[var(--border)] bg-[var(--content)] px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-[var(--muted-foreground)]">
              {skillMsg.promptLabel}
            </div>
            <div className="mt-0.5 text-[13px] font-medium text-[var(--foreground)] leading-snug">
              <span
                className="font-mono text-[var(--primary)] font-semibold mr-1.5"
                aria-hidden="true"
              >
                &gt;
              </span>
              {beforeAfter.prompt}
            </div>
          </div>
          <CopyButton
            text={beforeAfter.prompt}
            label={skillMsg.copyPrompt}
            copiedLabel={messages.submit.copiedToast}
            className="self-start sm:self-center shrink-0"
          />
        </div>
      )}

      <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] p-4 flex flex-col">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--danger)]">
            <span aria-hidden="true">✕</span>
            <span>{skillMsg.beforeLabel}</span>
          </div>

          {beforeAfter.visualKind === "ui-layout" ? (
            <UiLayoutWireframe variant="before" messages={messages} />
          ) : beforeAfter.beforeSnippet ? (
            <SnippetPreview
              snippet={beforeAfter.beforeSnippet}
              label={snippetLabel}
              tone="before"
            />
          ) : null}

          <ul className="mt-3 space-y-1.5 list-none p-0 m-0 text-[13px] text-[var(--foreground)] leading-relaxed">
            {beforePoints.map((point, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span
                  className="text-[var(--danger)] font-semibold shrink-0 mt-0.5 text-xs"
                  aria-hidden="true"
                >
                  ✕
                </span>
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-[var(--success-border)] bg-[var(--success-soft)] p-4 flex flex-col">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--success)]">
            <span aria-hidden="true">✓</span>
            <span>{skillMsg.afterLabel}</span>
          </div>

          {beforeAfter.visualKind === "ui-layout" ? (
            <UiLayoutWireframe variant="after" messages={messages} />
          ) : beforeAfter.afterSnippet ? (
            <SnippetPreview
              snippet={beforeAfter.afterSnippet}
              label={snippetLabel}
              tone="after"
            />
          ) : null}

          <ul className="mt-3 space-y-1.5 list-none p-0 m-0 text-[13px] text-[var(--foreground)] leading-relaxed">
            {afterPoints.map((point, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span
                  className="text-[var(--success)] font-semibold shrink-0 mt-0.5 text-xs"
                  aria-hidden="true"
                >
                  ✓
                </span>
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

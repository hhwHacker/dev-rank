"use client";

import { useEffect, useRef, useState } from "react";
import type { Messages } from "@/lib/i18n";

interface SubmitDialogProps {
  messages: Messages;
  openSignal: number;
}

const SCENARIO_KEYS = [
  "全流程研发",
  "前端工程",
  "测试与调试",
  "代码协作",
  "架构重构",
  "数据库",
  "文档查询",
] as const;

/**
 * 免登录轻投稿弹窗：
 * - 基于原生 <dialog closedby="any"> + showModal()
 * - 内置不支持 closedby 浏览器的遮罩点击回退与蜜罐防刷字段
 */
export function SubmitDialog({ messages, openSignal }: SubmitDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (openSignal > 0 && dialogRef.current && !dialogRef.current.open) {
      setFeedback(null);
      dialogRef.current.showModal();
    }
  }, [openSignal]);

  // 为尚未支持 closedby="any" 的浏览器提供点击遮罩关闭回退
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg || "closedBy" in HTMLDialogElement.prototype) return;

    const onBackdropClick = (event: MouseEvent) => {
      if (event.target !== dlg) return;
      const rect = dlg.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) dlg.close();
    };

    dlg.addEventListener("click", onBackdropClick);
    return () => dlg.removeEventListener("click", onBackdropClick);
  }, []);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    setSubmitting(true);
    setFeedback(null);

    try {
      const response = await fetch("/api/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: String(formData.get("kind") ?? "Workflow"),
          scenario: String(formData.get("scenario") ?? "全流程研发"),
          repoUrl: String(formData.get("repoUrl") ?? ""),
          reason: String(formData.get("reason") ?? ""),
          website: String(formData.get("website") ?? ""),
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        message?: string;
      };

      if (!response.ok) {
        setFeedback({
          type: "error",
          text: data.message ?? messages.submit.errorFallback,
        });
        return;
      }

      form.reset();
      setFeedback({ type: "ok", text: messages.submit.successToast });
      window.setTimeout(() => {
        dialogRef.current?.close();
      }, 1100);
    } catch {
      setFeedback({ type: "error", text: messages.submit.errorFallback });
    } finally {
      setSubmitting(false);
    }
  }

  const scenarioLabels = messages.scenarios as Record<string, string>;

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as Record<string, string>)}
      className="proto-dialog"
      aria-labelledby="submitDialogTitle"
    >
      <div className="p-6">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-[var(--border)]">
          <div>
            <h2
              id="submitDialogTitle"
              className="text-base font-semibold text-[var(--foreground)]"
            >
              {messages.submit.title}
            </h2>
            <p className="mt-1 text-[13px] text-[var(--muted-foreground)]">
              {messages.submit.subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label={messages.submit.cancel}
            className="p-1.5 rounded-lg text-[var(--muted-foreground)] hover:text-[var(--foreground)] bg-transparent border-0 cursor-pointer"
          >
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
              <path
                d="M4.5 4.5L13.5 13.5M13.5 4.5L4.5 13.5"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          {/* 隐藏蜜罐字段，拦截自动填表垃圾机器人 */}
          <input
            type="text"
            name="website"
            tabIndex={-1}
            autoComplete="off"
            className="hidden"
            aria-hidden="true"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-[13px] font-medium text-[var(--foreground)] mb-1">
                {messages.submit.kindLabel}
              </span>
              <select name="kind" className="control-input w-full px-3 py-1.5">
                <option value="Workflow">{messages.kinds.workflow}</option>
                <option value="Skill">{messages.kinds.skill}</option>
                <option value="MCP">{messages.kinds.mcp}</option>
                <option value="纠错">纠错 / Fix</option>
              </select>
            </label>

            <label className="block">
              <span className="block text-[13px] font-medium text-[var(--foreground)] mb-1">
                {messages.submit.scenarioLabel}
              </span>
              <select name="scenario" className="control-input w-full px-3 py-1.5">
                {SCENARIO_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {scenarioLabels[key] ?? key}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block">
            <span className="block text-[13px] font-medium text-[var(--foreground)] mb-1">
              {messages.submit.repoLabel}
            </span>
            <input
              name="repoUrl"
              type="url"
              required
              placeholder="https://github.com/owner/repo"
              className="control-input w-full px-3 py-1.5 font-mono"
            />
          </label>

          <label className="block">
            <span className="block text-[13px] font-medium text-[var(--foreground)] mb-1">
              {messages.submit.reasonLabel}
            </span>
            <textarea
              name="reason"
              rows={3}
              required
              minLength={6}
              maxLength={1000}
              placeholder={messages.submit.reasonPlaceholder}
              className="control-input w-full px-3 py-2 resize-y"
            />
          </label>

          {feedback && (
            <div
              role="status"
              className={`rounded-lg px-3 py-2 text-[13px] font-medium border ${
                feedback.type === "ok"
                  ? "bg-[var(--success-soft)] border-[var(--success-border)] text-[var(--success)]"
                  : "bg-[var(--danger-soft)] border-[var(--danger-border)] text-[var(--danger)]"
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="secondary-btn"
            >
              {messages.submit.cancel}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="primary-btn disabled:opacity-60"
            >
              {submitting ? messages.submit.submitting : messages.submit.confirm}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}

"use client";

import { useState } from "react";
import { CopyButton } from "@/components/copy-button";

export interface CommandTabItem {
  key: string;
  label: string;
  code: string;
}

interface CommandSwitcherProps {
  heading: string;
  tabs: CommandTabItem[];
  copyLabel: string;
  copiedLabel: string;
  footerNote?: string;
  fullWidthCopy?: boolean;
}

/**
 * 多客户端安装 / 配置切换器（支持 CLI / Cursor / Claude Code / MCP JSON）
 */
export function CommandSwitcher({
  heading,
  tabs,
  copyLabel,
  copiedLabel,
  footerNote,
  fullWidthCopy = false,
}: CommandSwitcherProps) {
  const validTabs = tabs.filter((t) => Boolean(t.code?.trim()));
  const [activeKey, setActiveKey] = useState(validTabs[0]?.key ?? "");
  const activeTab =
    validTabs.find((t) => t.key === activeKey) ?? validTabs[0];

  if (!activeTab) return null;

  return (
    <section className="surface-panel p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 className="text-base font-semibold text-[var(--foreground)]">
          {heading}
        </h2>
        {validTabs.length > 1 && (
          <div className="seg-group" role="group" aria-label={heading}>
            {validTabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                className="seg-btn"
                aria-pressed={tab.key === activeTab.key}
                onClick={() => setActiveKey(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {fullWidthCopy ? (
        <>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--content)] p-3">
            <pre className="m-0 font-mono text-xs text-[var(--foreground)] overflow-x-auto whitespace-pre-wrap break-all leading-relaxed">
              {activeTab.code}
            </pre>
          </div>
          <CopyButton
            text={activeTab.code}
            label={copyLabel}
            copiedLabel={copiedLabel}
            className="w-full mt-2.5"
          />
        </>
      ) : (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--content)] p-3.5 flex items-start justify-between gap-3">
          <pre className="m-0 font-mono text-xs text-[var(--foreground)] overflow-x-auto whitespace-pre-wrap break-all leading-relaxed flex-1">
            {activeTab.code}
          </pre>
          <CopyButton
            text={activeTab.code}
            label={copyLabel}
            copiedLabel={copiedLabel}
            className="shrink-0"
          />
        </div>
      )}

      {footerNote && (
        <div className="mt-2.5 text-xs text-[var(--muted-foreground)]">
          {footerNote}
        </div>
      )}
    </section>
  );
}

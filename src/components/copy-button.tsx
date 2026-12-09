"use client";

import { useState } from "react";

interface CopyButtonProps {
  text: string;
  label: string;
  copiedLabel?: string;
  variant?: "secondary" | "primary";
  className?: string;
}

/**
 * 轻量一键复制按钮：使用原生 Clipboard API 并内置短时“已复制”反馈态
 */
export function CopyButton({
  text,
  label,
  copiedLabel,
  variant = "secondary",
  className = "",
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy(event: React.MouseEvent<HTMLButtonElement>) {
    event.stopPropagation();
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const area = document.createElement("textarea");
        area.value = text;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        area.remove();
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  const baseClass = variant === "primary" ? "primary-btn" : "secondary-btn";
  return (
    <button
      type="button"
      onClick={handleCopy}
      className={`${baseClass} ${className}`.trim()}
    >
      {copied ? (copiedLabel ?? "✓") : label}
    </button>
  );
}

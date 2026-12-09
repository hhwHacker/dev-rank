"use client";

import { useEffect } from "react";

interface ThemeToggleProps {
  switchToDarkLabel: string;
  switchToLightLabel: string;
}

const STORAGE_KEY = "color-scheme";

function getMetaTag(): HTMLMetaElement | null {
  return document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
}

function getSystemScheme(): "light" | "dark" {
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function getStoredScheme(): "light" | "dark" | null {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    return val === "light" || val === "dark" ? val : null;
  } catch {
    return null;
  }
}

/**
 * 极简双态明暗主题切换器：
 * - 默认跟随系统配色，点击切换为当前可见主题的反向主题
 * - 当再次切回与系统一致的主题时清除本地覆盖，恢复自动跟随系统
 * - 图标与无障碍文案显隐由 CSS 选择器驱动，避免 SSR 水合闪烁
 */
export function ThemeToggle({
  switchToDarkLabel,
  switchToLightLabel,
}: ThemeToggleProps) {
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return;
      const meta = getMetaTag();
      if (!meta) return;
      meta.content =
        event.newValue === "light" || event.newValue === "dark"
          ? event.newValue
          : "light dark";
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  function handleToggle() {
    const meta = getMetaTag();
    const system = getSystemScheme();
    const current = getStoredScheme() ?? system;
    const target: "light" | "dark" = current === "dark" ? "light" : "dark";

    try {
      if (target === system) {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, target);
      }
    } catch {
      // 浏览器禁用了存储时依然即时生效，不抛出控制台异常
    }

    if (meta) {
      meta.content = target === system ? "light dark" : target;
    }
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      className="theme-toggle-btn"
    >
      {/* 浅色状态下展示月亮图标（提示可切换至深色） */}
      <span className="theme-show-in-light inline-flex items-center justify-center">
        <svg
          width="15"
          height="15"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M13.5 9.8A5.7 5.7 0 0 1 6.2 2.5a5.8 5.8 0 1 0 7.3 7.3Z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="sr-only">{switchToDarkLabel}</span>
      </span>

      {/* 深色状态下展示太阳图标（提示可切换至浅色） */}
      <span className="theme-show-in-dark inline-flex items-center justify-center">
        <svg
          width="15"
          height="15"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <circle
            cx="8"
            cy="8"
            r="3"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <path
            d="M8 1.5V3M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.05 1.05M11.55 11.55l1.05 1.05M12.6 3.4l-1.05 1.05M4.45 11.55 3.4 12.6"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
        <span className="sr-only">{switchToLightLabel}</span>
      </span>
    </button>
  );
}

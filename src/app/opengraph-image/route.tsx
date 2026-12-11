import { ImageResponse } from "next/og";

const OG_SIZE = {
  width: 1200,
  height: 630,
};

/**
 * 全站社交分享 OpenGraph 卡片（1200×630 PNG，以普通 Route Handler 暴露避免无 root layout 时自动注入 localhost:8080 元数据）
 */
export function GET() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "68px 76px",
          background: "#FAFAFA",
          color: "#111827",
          fontFamily: "sans-serif",
          border: "1px solid #E4E7EC",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <svg width="64" height="64" viewBox="0 0 32 32" fill="none">
            <rect width="32" height="32" rx="8" fill="#2563EB" />
            <path
              d="M7.5 11.5L12.5 16L7.5 20.5"
              stroke="#FFFFFF"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <rect
              x="15"
              y="17"
              width="2.6"
              height="6"
              rx="1.2"
              fill="#FFFFFF"
              fillOpacity="0.65"
            />
            <rect
              x="19"
              y="13.5"
              width="2.6"
              height="9.5"
              rx="1.2"
              fill="#FFFFFF"
              fillOpacity="0.85"
            />
            <rect x="23" y="9" width="2.6" height="14" rx="1.2" fill="#FFFFFF" />
          </svg>
          <span
            style={{
              fontSize: 38,
              fontWeight: 700,
              letterSpacing: "-0.02em",
              color: "#111827",
            }}
          >
            SpecRank
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div
            style={{
              fontSize: 62,
              fontWeight: 700,
              lineHeight: 1.12,
              letterSpacing: "-0.03em",
              color: "#111827",
            }}
          >
            Developer AI Coding Leaderboard
          </div>
          <div
            style={{
              fontSize: 28,
              lineHeight: 1.4,
              color: "#525866",
            }}
          >
            Curated Workflows, Agent Skills & MCP Servers ranked by live traction and hands-on engineering verdicts.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            paddingTop: 28,
            borderTop: "2px solid #E4E7EC",
          }}
        >
          <div style={{ display: "flex", gap: 14 }}>
            {["Workflows", "Agent Skills", "MCP Servers"].map((tag) => (
              <div
                key={tag}
                style={{
                  display: "flex",
                  padding: "10px 18px",
                  borderRadius: 10,
                  background: "rgba(37, 99, 235, 0.08)",
                  border: "1px solid rgba(37, 99, 235, 0.24)",
                  color: "#2563EB",
                  fontSize: 22,
                  fontWeight: 600,
                }}
              >
                {tag}
              </div>
            ))}
          </div>
          <div style={{ fontSize: 22, color: "#6B7280", fontWeight: 500 }}>
            Daily Sync · skills.sh / GitHub / MCP Registry
          </div>
        </div>
      </div>
    ),
    {
      ...OG_SIZE,
      headers: {
        "Cache-Control": "public, max-age=86400, s-maxage=86400",
      },
    }
  );
}

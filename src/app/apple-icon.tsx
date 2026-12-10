import { ImageResponse } from "next/og";

export const size = {
  width: 180,
  height: 180,
};
export const contentType = "image/png";

/**
 * Apple Touch Icon（180×180 PNG，方案 A 阶梯终端）
 */
export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#2563EB",
          borderRadius: 42,
        }}
      >
        <svg width="144" height="144" viewBox="0 0 32 32" fill="none">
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
      </div>
    ),
    { ...size }
  );
}

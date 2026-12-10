interface BrandMarkProps {
  size?: number;
  className?: string;
}

/**
 * SpecRank 品牌图标（方案 A · 阶梯终端）：
 * 左侧终端提示符 ">" 结合右侧三级上升榜单柱，在 16px Favicon 至 64px 品牌标尺寸下均保持清晰辨识度
 */
export function BrandMark({ size = 24, className }: BrandMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect width="32" height="32" rx="8" fill="var(--primary)" />
      <path
        d="M7.5 11.5L12.5 16L7.5 20.5"
        stroke="#FFFFFF"
        strokeWidth="2.55"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="15" y="17" width="2.6" height="6" rx="1.2" fill="#FFFFFF" fillOpacity="0.62" />
      <rect x="19" y="13.5" width="2.6" height="9.5" rx="1.2" fill="#FFFFFF" fillOpacity="0.82" />
      <rect x="23" y="9" width="2.6" height="14" rx="1.2" fill="#FFFFFF" />
    </svg>
  );
}

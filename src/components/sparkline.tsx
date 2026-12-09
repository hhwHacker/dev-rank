interface SparklineProps {
  points: number[];
}

/**
 * 紧凑 7 天热度走势折线图（内联 SVG，活力橙主色）
 */
export function Sparkline({ points }: SparklineProps) {
  if (!points || points.length < 2) {
    return null;
  }

  const width = 54;
  const height = 20;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = Math.max(max - min, 1);

  const coords = points
    .map((val, idx) => {
      const x = (idx / (points.length - 1)) * (width - 4) + 2;
      const y = height - 3 - ((val - min) / span) * (height - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <polyline
        points={coords}
        stroke="#e86a22"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

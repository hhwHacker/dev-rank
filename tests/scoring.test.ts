import { describe, expect, it } from "vitest";
import {
  calculateOverallScore,
  computeCategoryPopularityRef,
  computeTrendFromSnapshots,
  formatPopularityCount,
  normalizePopularityScore,
  normalizeRepoKey,
} from "@/lib/scoring";

describe("scoring 混合榜单评分模块", () => {
  it("对数归一化能抑制超大仓库碾压并限制在 0~100 区间", () => {
    const low = normalizePopularityScore(500, 50_000);
    const mid = normalizePopularityScore(25_000, 50_000);
    const high = normalizePopularityScore(50_000, 50_000);
    const huge = normalizePopularityScore(500_000, 50_000);

    expect(low).toBeGreaterThan(50);
    expect(mid).toBeGreaterThan(low);
    expect(high).toBe(100);
    expect(huge).toBe(100);
    expect(normalizePopularityScore(-10)).toBe(0);
  });

  it("已实测条目按 55/30/15 混合加权，高实测分可稳居前列", () => {
    const reviewed = calculateOverallScore({
      reviewScore: 9.6,
      popularityCount: 45_000,
      commits30d: 18,
      trend7d: 20,
    });
    expect(reviewed).toBeGreaterThanOrEqual(92);
    expect(reviewed).toBeLessThanOrEqual(100);
  });

  it("未实测候选条目最高封顶 80 分，确保实测精选优先展示", () => {
    const unreviewed = calculateOverallScore({
      reviewScore: null,
      popularityCount: 200_000,
      commits30d: 50,
      trend7d: 40,
    });
    expect(unreviewed).toBe(80);
  });

  it("已归档仓库乘以 0.7 降权因子", () => {
    const active = calculateOverallScore({
      reviewScore: 9.0,
      popularityCount: 30_000,
      commits30d: 10,
      trend7d: 10,
      archived: false,
    });
    const archived = calculateOverallScore({
      reviewScore: 9.0,
      popularityCount: 30_000,
      commits30d: 10,
      trend7d: 10,
      archived: true,
    });
    expect(archived).toBeCloseTo(active * 0.7, 0);
  });

  it("快照不足 7 天或基数为 0 时返回 null 趋势，避免失真涨幅", () => {
    const shortHistory = computeTrendFromSnapshots([
      { snapshotDate: "2026-12-07", rawPopularity: 1000 },
      { snapshotDate: "2026-12-08", rawPopularity: 1200 },
    ]);
    expect(shortHistory.trend7d).toBeNull();
    expect(shortHistory.sparkline7d).toEqual([1000, 1200]);

    const zeroBase = computeTrendFromSnapshots(
      Array.from({ length: 7 }, (_, i) => ({
        snapshotDate: `2026-12-0${i + 1}`,
        rawPopularity: i === 0 ? 0 : i * 100,
      }))
    );
    expect(zeroBase.trend7d).toBeNull();
  });

  it("满 7 天有效快照按日期排序并准确计算 7 日增速", () => {
    const result = computeTrendFromSnapshots([
      { snapshotDate: "2026-12-07", rawPopularity: 1200 },
      { snapshotDate: "2026-12-01", rawPopularity: 1000 },
      { snapshotDate: "2026-12-02", rawPopularity: 1020 },
      { snapshotDate: "2026-12-03", rawPopularity: 1050 },
      { snapshotDate: "2026-12-04", rawPopularity: 1090 },
      { snapshotDate: "2026-12-05", rawPopularity: 1120 },
      { snapshotDate: "2026-12-06", rawPopularity: 1160 },
    ]);
    expect(result.trend7d).toBe(20);
    expect(result.sparkline7d).toHaveLength(7);
    expect(result.sparkline7d[0]).toBe(1000);
    expect(result.sparkline7d[6]).toBe(1200);
  });

  it("正确格式化热度与标准化仓库唯一去重键", () => {
    expect(formatPopularityCount(54200)).toBe("54.2k");
    expect(formatPopularityCount(850)).toBe("850");
    expect(computeCategoryPopularityRef([1000, 5000])).toBe(50_000);
    expect(normalizeRepoKey("https://github.com/Upstash/Context7.git")).toBe(
      "upstash/context7"
    );
    expect(normalizeRepoKey("  Obra/Superpowers/ ")).toBe("obra/superpowers");
  });
});

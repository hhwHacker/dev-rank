// NOTE: 缓存标签常量独立拆分，避免 /api/revalidate 路由意外引入数据库或文件系统依赖

export const LEADERBOARD_CACHE_TAG = "leaderboard";

export function entryCacheTag(slug: string): string {
  return `entry:${slug}`;
}

import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "@/db/schema";

export type AppDatabase = NodePgDatabase<typeof schema>;

// NOTE: 复用全局连接池避免 Next.js 开发态热重载反复新建 PG 连接
const globalForDb = globalThis as unknown as {
  devRankPgPool?: Pool;
  devRankDrizzle?: AppDatabase;
};

/**
 * 获取 Drizzle 数据库实例；未配置 DATABASE_URL 时返回 null，便于本地预览和静态构建平滑回退
 */
export function getDb(): AppDatabase | null {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    return null;
  }

  if (!globalForDb.devRankDrizzle) {
    const pool =
      globalForDb.devRankPgPool ??
      new Pool({
        connectionString: databaseUrl,
        max: 10,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 5_000,
      });

    globalForDb.devRankPgPool = pool;
    globalForDb.devRankDrizzle = drizzle(pool, { schema });
  }

  return globalForDb.devRankDrizzle;
}

/**
 * 关闭底层连接池，供独立 CLI 同步脚本（sync-content / sync-metrics）退出前调用
 */
export async function closeDbPool(): Promise<void> {
  if (globalForDb.devRankPgPool) {
    await globalForDb.devRankPgPool.end();
    globalForDb.devRankPgPool = undefined;
    globalForDb.devRankDrizzle = undefined;
  }
}

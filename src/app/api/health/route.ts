import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";

/**
 * 健康检查端点：供 Railway 部署探活与数据库连接状态核查
 */
export async function GET() {
  const db = getDb();
  let databaseStatus: "connected" | "fallback_yaml" | "error" = "fallback_yaml";

  if (db) {
    try {
      await db.execute(sql`SELECT 1`);
      databaseStatus = "connected";
    } catch {
      databaseStatus = "error";
      return NextResponse.json(
        {
          status: "degraded",
          database: databaseStatus,
          timestamp: new Date().toISOString(),
        },
        { status: 503 }
      );
    }
  }

  return NextResponse.json({
    status: "ok",
    database: databaseStatus,
    timestamp: new Date().toISOString(),
  });
}

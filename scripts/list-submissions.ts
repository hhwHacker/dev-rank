import { desc, eq } from "drizzle-orm";
import { closeDbPool, getDb } from "../src/db";
import { submissions } from "../src/db/schema";

/**
 * 轻量命令行工具：查看用户通过「推荐收录」提交的待审核投稿队列
 * 用法：pnpm submissions:list [--all]
 */
async function main(): Promise<void> {
  const showAll = process.argv.includes("--all");
  const db = getDb();
  if (!db) {
    throw new Error("未配置 DATABASE_URL，无法读取投稿队列");
  }

  try {
    const query = db
      .select()
      .from(submissions)
      .orderBy(desc(submissions.createdAt))
      .limit(50);

    const rows = showAll
      ? await query
      : await db
          .select()
          .from(submissions)
          .where(eq(submissions.reviewStatus, "pending"))
          .orderBy(desc(submissions.createdAt))
          .limit(50);

    if (rows.length === 0) {
      process.stdout.write("[submissions:list] 当前没有待审核的用户投稿。\n");
      return;
    }

    process.stdout.write(
      `[submissions:list] 共 ${rows.length} 条记录（${showAll ? "全部状态" : "仅 pending"}）：\n\n`
    );
    for (const row of rows) {
      const dateStr = row.createdAt.toISOString().slice(0, 16).replace("T", " ");
      process.stdout.write(
        `- [${row.reviewStatus}] (${row.kind} / ${row.scenario}) ${row.repoUrl}\n  说明: ${row.reason}\n  时间: ${dateStr} UTC | ID: ${row.id}\n\n`
      );
    }
  } finally {
    await closeDbPool();
  }
}

main().catch((err) => {
  process.stderr.write(`[submissions:list] 查询失败: ${String(err)}\n`);
  process.exit(1);
});

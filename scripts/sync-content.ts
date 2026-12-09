import { eq, sql } from "drizzle-orm";
import { closeDbPool, getDb } from "../src/db";
import {
  entries,
  entryDetails,
  entryRelations,
  metricSnapshots,
  syncRuns,
} from "../src/db/schema";
import { loadYamlCatalog } from "../src/lib/content-loader";

/**
 * 幂等内容同步脚本：
 * - --dry-run：仅校验仓库内全部 YAML 文件结构与交叉引用，不连接数据库
 * - 默认模式：将精编内容幂等写入 PostgreSQL，并保留已有客观指标不被覆盖
 */
async function main(): Promise<void> {
  const isDryRun = process.argv.includes("--dry-run");
  const { rawItems, entries: catalogEntries } = loadYamlCatalog();

  process.stdout.write(
    `[content:sync] 已校验 ${catalogEntries.length} 条精选内容（Workflow: ${
      catalogEntries.filter((e) => e.kind === "workflow").length
    }, MCP: ${catalogEntries.filter((e) => e.kind === "mcp").length}, Skill: ${
      catalogEntries.filter((e) => e.kind === "skill").length
    }）\n`
  );

  if (isDryRun) {
    process.stdout.write("[content:sync] dry-run 校验全部通过。\n");
    return;
  }

  const db = getDb();
  if (!db) {
    throw new Error("未配置 DATABASE_URL，无法执行数据库写入（本地校验请加 --dry-run）");
  }

  const startedAt = new Date();
  const errors: Array<{ target: string; message: string }> = [];
  const slugToId = new Map<string, string>();
  const todayUtc = new Date().toISOString().slice(0, 10);

  try {
    for (const item of catalogEntries) {
      try {
        const [upserted] = await db
          .insert(entries)
          .values({
            slug: item.slug,
            kind: item.kind,
            name: item.name,
            repoKey: item.repoKey,
            repoUrl: item.repoUrl,
            scenario: item.scenario,
            sourceType: item.sourceType,
            summaryZh: item.summaryZh,
            clients: item.clients,
            commands: item.commands,
            securityNoteZh: item.securityNoteZh,
            overallScore: item.overallScore.toFixed(2),
            reviewScore:
              item.reviewScore !== null ? item.reviewScore.toFixed(1) : null,
            popularityCount: item.popularityCount,
            trend7d: item.trend7d !== null ? item.trend7d.toFixed(2) : null,
            sparkline7d: item.sparkline7d,
            status: item.status,
            i18n: item.i18n,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: entries.slug,
            set: {
              // 人工精编字段与实测评分以仓库 YAML 为准；线上已同步的 popularity/trend 保留不倒退
              kind: item.kind,
              name: item.name,
              repoKey: item.repoKey,
              repoUrl: item.repoUrl,
              scenario: item.scenario,
              sourceType: item.sourceType,
              summaryZh: item.summaryZh,
              clients: item.clients,
              commands: item.commands,
              securityNoteZh: item.securityNoteZh,
              reviewScore:
                item.reviewScore !== null ? item.reviewScore.toFixed(1) : null,
              status: item.status,
              i18n: item.i18n,
              updatedAt: new Date(),
            },
          })
          .returning({ id: entries.id });

        slugToId.set(item.slug, upserted.id);

        await db
          .insert(entryDetails)
          .values({
            entryId: upserted.id,
            verdictZh: item.detail.verdictZh,
            prosZh: item.detail.prosZh,
            pitfallsZh: item.detail.pitfallsZh,
            specPayloadZh: item.detail.specPayloadZh,
            i18n: item.detail.i18n,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: entryDetails.entryId,
            set: {
              verdictZh: item.detail.verdictZh,
              prosZh: item.detail.prosZh,
              pitfallsZh: item.detail.pitfallsZh,
              specPayloadZh: item.detail.specPayloadZh,
              i18n: item.detail.i18n,
              updatedAt: new Date(),
            },
          });

        // 首次同步写入当天种子快照（已存在时跳过，保证幂等）
        const rawSeed = rawItems.find((r) => r.slug === item.slug);
        await db
          .insert(metricSnapshots)
          .values({
            entryId: upserted.id,
            snapshotDate: todayUtc,
            githubStars: item.popularityCount,
            commits30d: rawSeed?.seedMetrics.commits30d ?? 12,
            rawPopularity: item.popularityCount,
          })
          .onConflictDoNothing();
      } catch (err) {
        errors.push({
          target: item.slug,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // 重建关联关系（按源条目局部刷新，保持幂等且清除过时关联）
    for (const item of catalogEntries) {
      const sourceId = slugToId.get(item.slug);
      if (!sourceId) continue;

      await db
        .delete(entryRelations)
        .where(eq(entryRelations.sourceEntryId, sourceId));

      const relationRows: Array<typeof entryRelations.$inferInsert> = [];

      item.pairedSlugs.forEach((targetSlug, idx) => {
        const targetId = slugToId.get(targetSlug);
        if (targetId && targetId !== sourceId) {
          relationRows.push({
            sourceEntryId: sourceId,
            targetEntryId: targetId,
            relationType: "paired_with",
            stepCode: "",
            sortOrder: idx,
          });
        }
      });

      if (item.detail.specPayloadZh.kind === "workflow") {
        item.detail.specPayloadZh.phases.forEach((phase) => {
          phase.linkedSlugs.forEach((targetSlug, idx) => {
            const targetId = slugToId.get(targetSlug);
            if (targetId && targetId !== sourceId) {
              relationRows.push({
                sourceEntryId: sourceId,
                targetEntryId: targetId,
                relationType: "workflow_step_tool",
                stepCode: phase.step,
                sortOrder: idx,
              });
            }
          });
        });
      }

      if (relationRows.length > 0) {
        await db
          .insert(entryRelations)
          .values(relationRows)
          .onConflictDoNothing();
      }
    }

    await db.insert(syncRuns).values({
      source: "content_sync",
      status: errors.length === 0 ? "success" : "partial",
      updatedCount: slugToId.size,
      errorSummary: errors,
      startedAt,
      finishedAt: new Date(),
    });

    await triggerRevalidateIfConfigured();
    process.stdout.write(
      `[content:sync] 完成入库 ${slugToId.size} 条，错误 ${errors.length} 条。\n`
    );
  } finally {
    await closeDbPool();
  }
}

async function triggerRevalidateIfConfigured(): Promise<void> {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const secret = process.env.REVALIDATE_SECRET?.trim();
  if (!siteUrl || !secret) return;

  try {
    const res = await fetch(`${siteUrl.replace(/\/$/, "")}/api/revalidate`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ tags: ["leaderboard"] }),
    });
    if (!res.ok) {
      process.stderr.write(
        `[content:sync] 触发缓存刷新返回状态 ${res.status}\n`
      );
    }
  } catch (err) {
    process.stderr.write(
      `[content:sync] 触发缓存刷新异常（忽略，依赖定时重验证）: ${String(err)}\n`
    );
  }
}

// 避免 tsx 直接编译时因未使用 sql 报错
void sql;

main().catch((error) => {
  process.stderr.write(`[content:sync] 同步失败: ${String(error)}\n`);
  process.exit(1);
});

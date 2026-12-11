import { eq, inArray, or } from "drizzle-orm";
import { closeDbPool, getDb } from "../src/db";
import {
  entries,
  entryDetails,
  entryRelations,
  metricSnapshots,
  syncRuns,
} from "../src/db/schema";
import {
  loadBlocklistConfig,
  loadSeedConfigs,
  loadYamlCatalog,
} from "../src/lib/content-loader";
import { auditEntryEnglishCompleteness } from "../src/lib/i18n-integrity";
import { inferScenario } from "../src/lib/catalog-rules";
import { calculateOverallScore, normalizeRepoKey } from "../src/lib/scoring";

/**
 * 幂等内容同步脚本：
 * - --dry-run：仅校验仓库内全部 YAML、seeds.yaml 与 blocklist.yaml 契约与交叉引用，不连接数据库
 * - 默认模式：将精编内容幂等写入 PostgreSQL；若同 repoKey 曾被自动收录，则原地升级为 reviewed 并完整保留历史快照
 */
async function main(): Promise<void> {
  const isDryRun = process.argv.includes("--dry-run");
  const { rawItems, entries: catalogEntries } = loadYamlCatalog();
  const seeds = loadSeedConfigs();
  const blocklist = loadBlocklistConfig();

  process.stdout.write(
    `[content:sync] 已校验 ${catalogEntries.length} 条精选内容（Workflow: ${
      catalogEntries.filter((e) => e.kind === "workflow").length
    }, MCP: ${catalogEntries.filter((e) => e.kind === "mcp").length}, Skill: ${
      catalogEntries.filter((e) => e.kind === "skill").length
    }），直通种子 ${seeds.length} 条，黑名单 ${blocklist.blockedRepoKeys.length + blocklist.blockedSlugs.length} 条\n`
  );

  if (isDryRun) {
    const i18nFailures: string[] = [];
    for (const raw of rawItems) {
      if (raw.status === "draft") continue;
      for (const issue of auditEntryEnglishCompleteness(raw)) {
        i18nFailures.push(`[${raw.slug}] ${issue}`);
      }
    }
    if (i18nFailures.length > 0) {
      throw new Error(
        `英文翻译完整度校验未通过（请先执行 pnpm content:translate 补全）:\n- ${i18nFailures.join("\n- ")}`
      );
    }
    process.stdout.write("[content:sync] dry-run 校验与双语完整度门禁全部通过。\n");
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
        // 先按 slug 或标准化 repoKey 查是否已有记录（支持将 auto 条目原地升级为 reviewed 并保留 UUID 与历史快照）
        const [existing] = await db
          .select({
            id: entries.id,
            curationTier: entries.curationTier,
            popularityCount: entries.popularityCount,
            trend7d: entries.trend7d,
            sparkline7d: entries.sparkline7d,
          })
          .from(entries)
          .where(
            or(eq(entries.slug, item.slug), eq(entries.repoKey, item.repoKey))
          )
          .limit(1);

        const rawSeed = rawItems.find((r) => r.slug === item.slug);
        let entryId: string;
        if (existing) {
          const isUpgradingFromAuto = existing.curationTier !== "reviewed";
          const upgradedPop = Math.max(
            existing.popularityCount,
            item.popularityCount
          );
          const upgradedTrend =
            existing.trend7d !== null ? Number(existing.trend7d) : item.trend7d;
          const upgradedSparkline =
            Array.isArray(existing.sparkline7d) && existing.sparkline7d.length >= 2
              ? existing.sparkline7d
              : item.sparkline7d;
          const upgradedOverall = calculateOverallScore({
            reviewScore: item.reviewScore,
            popularityCount: upgradedPop,
            commits30d: rawSeed?.seedMetrics.commits30d ?? 12,
            trend7d: upgradedTrend,
            archived: item.status === "archived",
          });

          await db
            .update(entries)
            .set({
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
              reviewScore:
                item.reviewScore !== null ? item.reviewScore.toFixed(1) : null,
              // 若是由 auto 原地升级为 reviewed，立即解除 80 分封顶并重算综合分与趋势基线
              ...(isUpgradingFromAuto
                ? {
                    overallScore: upgradedOverall.toFixed(2),
                    popularityCount: upgradedPop,
                    trend7d:
                      upgradedTrend !== null ? upgradedTrend.toFixed(2) : null,
                    sparkline7d: upgradedSparkline,
                  }
                : {}),
              status: item.status,
              curationTier: "reviewed",
              isOfficial: item.isOfficial,
              upstreamOrigin: "yaml",
              i18n: item.i18n,
              updatedAt: new Date(),
            })
            .where(eq(entries.id, existing.id));
          entryId = existing.id;
        } else {
          const [inserted] = await db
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
              popularityUnit: item.popularityUnit,
              trend7d: item.trend7d !== null ? item.trend7d.toFixed(2) : null,
              sparkline7d: item.sparkline7d,
              status: item.status,
              curationTier: "reviewed",
              isOfficial: item.isOfficial,
              upstreamOrigin: "yaml",
              i18n: item.i18n,
              updatedAt: new Date(),
            })
            .returning({ id: entries.id });
          entryId = inserted.id;
        }

        slugToId.set(item.slug, entryId);

        await db
          .insert(entryDetails)
          .values({
            entryId,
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
        await db
          .insert(metricSnapshots)
          .values({
            entryId,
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

    // 应用黑名单：命中的 repoKey 或 slug 立即标记 archived 从主榜下架
    const blockedKeys = blocklist.blockedRepoKeys.map((k) => normalizeRepoKey(k));
    if (blockedKeys.length > 0) {
      await db
        .update(entries)
        .set({ status: "archived", updatedAt: new Date() })
        .where(inArray(entries.repoKey, blockedKeys));
    }
    const blockedSlugs = blocklist.blockedSlugs.map((s) => s.trim().toLowerCase());
    if (blockedSlugs.length > 0) {
      await db
        .update(entries)
        .set({ status: "archived", updatedAt: new Date() })
        .where(inArray(entries.slug, blockedSlugs));
    }

    // 幂等重算存量 auto 条目的研发场景：优先遵循 seeds.yaml 人工指定场景，其余按最新 inferScenario 规则归类
    const seedScenarioByKey = new Map<string, string>();
    for (const seed of seeds) {
      if (seed.scenario) {
        seedScenarioByKey.set(normalizeRepoKey(seed.repoUrl), seed.scenario);
      }
    }
    const autoRows = await db
      .select({
        id: entries.id,
        kind: entries.kind,
        name: entries.name,
        repoKey: entries.repoKey,
        scenario: entries.scenario,
        summaryZh: entries.summaryZh,
        i18n: entries.i18n,
      })
      .from(entries)
      .where(eq(entries.curationTier, "auto"));

    let reclassifiedCount = 0;
    for (const row of autoRows) {
      const normalizedKey = normalizeRepoKey(row.repoKey);
      const enSummary =
        (row.i18n as { en?: { summary?: string } } | null)?.en?.summary ?? "";
      const nextScenario =
        seedScenarioByKey.get(normalizedKey) ??
        inferScenario(
          `${row.name} ${row.repoKey} ${row.summaryZh} ${enSummary}`,
          row.kind
        );
      if (nextScenario !== row.scenario) {
        await db
          .update(entries)
          .set({ scenario: nextScenario, updatedAt: new Date() })
          .where(eq(entries.id, row.id));
        reclassifiedCount += 1;
      }
    }
    if (reclassifiedCount > 0) {
      process.stdout.write(
        `[content:sync] 已按最新场景规则重算存量自动条目：更新 ${reclassifiedCount} 条。\n`
      );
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

main().catch((error) => {
  process.stderr.write(`[content:sync] 同步失败: ${String(error)}\n`);
  process.exit(1);
});

import fs from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { isOfficialOwner } from "@/lib/catalog-rules";
import {
  calculateOverallScore,
  computeCategoryPopularityRef,
  normalizeRepoKey,
} from "@/lib/scoring";
import type { CatalogEntry, EntryKind } from "@/lib/types";
import {
  blocklistFileSchema,
  contentEntryYamlSchema,
  seedsFileSchema,
  type BlocklistConfig,
  type ContentEntryYaml,
  type SeedEntryConfig,
} from "@/lib/validators";

const KIND_FOLDERS: ReadonlyArray<{ folder: string; expectedKind: EntryKind }> = [
  { folder: "workflows", expectedKind: "workflow" },
  { folder: "mcps", expectedKind: "mcp" },
  { folder: "skills", expectedKind: "skill" },
];

export interface LoadedYamlBundle {
  rawItems: ContentEntryYaml[];
  entries: CatalogEntry[];
}

/**
 * 读取并严格校验仓库 content/{workflows,mcps,skills}/*.yaml 全部精编文件
 * 包含：Zod 结构校验、slug/repoKey 唯一性校验、跨条目引用完整性校验与混合评分计算
 */
export function loadYamlCatalog(): LoadedYamlBundle {
  const rawItems: ContentEntryYaml[] = [];
  const slugSet = new Set<string>();
  const repoKeySet = new Set<string>();

  for (const { folder, expectedKind } of KIND_FOLDERS) {
    // 使用以 process.cwd()/content 开头的静态子目录前缀，避免 Turbopack 追踪无关项目文件
    const dir = path.join(process.cwd(), "content", folder);
    if (!fs.existsSync(dir)) {
      continue;
    }

    const files = fs
      .readdirSync(dir)
      .filter((name) => name.endsWith(".yaml") || name.endsWith(".yml"))
      .sort();

    for (const fileName of files) {
      const fullPath = path.join(process.cwd(), "content", folder, fileName);
      const rawText = fs.readFileSync(fullPath, "utf8");
      const parsedYaml = parse(rawText);
      const result = contentEntryYamlSchema.safeParse(parsedYaml);

      if (!result.success) {
        const issues = result.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; ");
        throw new Error(`YAML 校验失败 (${folder}/${fileName}): ${issues}`);
      }

      const item = result.data;
      if (item.kind !== expectedKind) {
        throw new Error(
          `目录与类型不匹配 (${folder}/${fileName}): 期望 kind=${expectedKind}, 实际为 ${item.kind}`
        );
      }

      const normalizedRepoKey = normalizeRepoKey(item.repoKey);
      if (slugSet.has(item.slug)) {
        throw new Error(`重复 slug: ${item.slug} (${folder}/${fileName})`);
      }
      if (repoKeySet.has(normalizedRepoKey)) {
        throw new Error(
          `重复 repoKey: ${normalizedRepoKey} (${folder}/${fileName})`
        );
      }

      slugSet.add(item.slug);
      repoKeySet.add(normalizedRepoKey);
      rawItems.push({ ...item, repoKey: normalizedRepoKey });
    }
  }

  // 校验工作流阶段引用与单品互补引用全部指向真实存在条目，杜绝死链
  for (const item of rawItems) {
    for (const slug of item.pairedSlugs) {
      if (!slugSet.has(slug)) {
        throw new Error(`条目 ${item.slug} 的 pairedSlugs 引用了不存在的 slug: ${slug}`);
      }
    }
    for (const slug of item.relatedWorkflowSlugs) {
      if (!slugSet.has(slug)) {
        throw new Error(
          `条目 ${item.slug} 的 relatedWorkflowSlugs 引用了不存在的 slug: ${slug}`
        );
      }
    }
    if (item.detail.specPayloadZh.kind === "workflow") {
      for (const phase of item.detail.specPayloadZh.phases) {
        for (const slug of phase.linkedSlugs) {
          if (!slugSet.has(slug)) {
            throw new Error(
              `工作流 ${item.slug} 第 ${phase.step} 步引用了不存在的 slug: ${slug}`
            );
          }
        }
      }
    }
  }

  // 按分类计算 95 分位热度基准，保证同分类归一化口径一致
  const popRefByKind = new Map<EntryKind, number>();
  for (const kind of ["workflow", "mcp", "skill"] as const) {
    const counts = rawItems
      .filter((i) => i.kind === kind)
      .map((i) => i.seedMetrics.popularityCount);
    popRefByKind.set(kind, computeCategoryPopularityRef(counts));
  }

  const entries: CatalogEntry[] = rawItems.map((item) => {
    const overallScore = calculateOverallScore({
      reviewScore: item.reviewScore ?? null,
      popularityCount: item.seedMetrics.popularityCount,
      popularityReference: popRefByKind.get(item.kind),
      commits30d: item.seedMetrics.commits30d,
      trend7d: item.seedMetrics.trend7d,
      archived: item.status === "archived",
    });

    return {
      id: `yaml:${item.slug}`,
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
      overallScore,
      reviewScore: item.reviewScore ?? null,
      popularityCount: item.seedMetrics.popularityCount,
      popularityUnit: item.kind === "skill" ? "installs" : "stars",
      githubStars: item.kind === "skill" ? null : item.seedMetrics.popularityCount,
      delta7d: null,
      trend7d: item.seedMetrics.trend7d,
      sparkline7d: item.seedMetrics.sparkline7d,
      status: item.status,
      curationTier: "reviewed",
      isOfficial:
        item.sourceType === "官方维护" || isOfficialOwner(item.repoKey),
      upstreamOrigin: "yaml",
      isNewListing: false,
      i18n: item.i18n,
      updatedLabelZh: item.seedMetrics.updatedLabelZh,
      repoCreatedAt: null,
      repoPushedAt: null,
      createdAt: null,
      detail: {
        verdictZh: item.detail.verdictZh,
        prosZh: item.detail.prosZh,
        pitfallsZh: item.detail.pitfallsZh,
        specPayloadZh: item.detail.specPayloadZh,
        i18n: item.detail.i18n,
      },
      pairedSlugs: item.pairedSlugs,
      relatedWorkflowSlugs: item.relatedWorkflowSlugs,
      repoSkills: [],
    };
  });

  entries.sort((a, b) => b.overallScore - a.overallScore);
  return { rawItems, entries };
}

/**
 * 读取人工快速直通清单 content/seeds.yaml
 */
export function loadSeedConfigs(): SeedEntryConfig[] {
  const seedsPath = path.join(process.cwd(), "content", "seeds.yaml");
  if (!fs.existsSync(seedsPath)) {
    return [];
  }
  const raw = parse(fs.readFileSync(seedsPath, "utf8")) ?? {};
  const parsed = seedsFileSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      `content/seeds.yaml 校验失败: ${parsed.error.issues.map((i) => i.message).join("; ")}`
    );
  }
  return parsed.data.seeds;
}

/**
 * 读取永久屏蔽黑名单 content/blocklist.yaml
 */
export function loadBlocklistConfig(): BlocklistConfig {
  const blockPath = path.join(process.cwd(), "content", "blocklist.yaml");
  if (!fs.existsSync(blockPath)) {
    return { blockedRepoKeys: [], blockedSlugs: [] };
  }
  const raw = parse(fs.readFileSync(blockPath, "utf8")) ?? {};
  const parsed = blocklistFileSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      `content/blocklist.yaml 校验失败: ${parsed.error.issues.map((i) => i.message).join("; ")}`
    );
  }
  return parsed.data;
}

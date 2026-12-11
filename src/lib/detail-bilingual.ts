import { localizeEntry } from "@/lib/localize";
import type {
  CatalogEntry,
  EntryKind,
  Locale,
  LocalizedCatalogEntry,
} from "@/lib/types";

export interface LinkedEntryRef {
  slug: string;
  kind: EntryKind;
  name: string;
}

export interface BilingualDetailBundle {
  entryByLocale: Record<Locale, LocalizedCatalogEntry>;
  linkedByLocale: Record<Locale, Record<string, LinkedEntryRef>>;
  repoSkillCount: number;
  topRepoSkillIds: string[];
}

/**
 * 为详情页一次性构造轻量双语载荷：
 * - 仅包含当前条目的 zh/en 视图与真正被引用到的关联条目（2~8 条）
 * - 裁掉详情页不再直接渲染的完整 repoSkills 列表（仅留总数与前 3 个预览），显著瘦身 HTML 与 RSC 体积
 */
export function buildBilingualDetailBundle(
  allEntries: CatalogEntry[],
  current: CatalogEntry
): BilingualDetailBundle {
  const bySlug = new Map(allEntries.map((item) => [item.slug, item]));
  const referencedSlugs = new Set<string>([
    ...current.pairedSlugs,
    ...current.relatedWorkflowSlugs,
  ]);

  if (current.detail.specPayloadZh.kind === "workflow") {
    for (const phase of current.detail.specPayloadZh.phases) {
      for (const s of phase.linkedSlugs) {
        referencedSlugs.add(s);
      }
    }
  }
  const enSpec = current.detail.i18n.en?.specPayload;
  if (enSpec?.kind === "workflow") {
    for (const phase of enSpec.phases) {
      for (const s of phase.linkedSlugs) {
        referencedSlugs.add(s);
      }
    }
  }

  const buildLinkedMap = (locale: Locale): Record<string, LinkedEntryRef> => {
    const record: Record<string, LinkedEntryRef> = {};
    for (const slug of referencedSlugs) {
      const target = bySlug.get(slug);
      if (!target) continue;
      const localized = localizeEntry(target, locale);
      record[slug] = {
        slug: localized.slug,
        kind: localized.kind,
        name: localized.name,
      };
    }
    return record;
  };

  const repoSkillCount = current.repoSkills.length;
  const topRepoSkillIds = current.repoSkills
    .slice(0, 3)
    .map((item) => item.skillId);

  const zhEntry: LocalizedCatalogEntry = {
    ...localizeEntry(current, "zh"),
    repoSkills: [],
  };
  const enEntry: LocalizedCatalogEntry = {
    ...localizeEntry(current, "en"),
    repoSkills: [],
  };

  return {
    entryByLocale: { zh: zhEntry, en: enEntry },
    linkedByLocale: {
      zh: buildLinkedMap("zh"),
      en: buildLinkedMap("en"),
    },
    repoSkillCount,
    topRepoSkillIds,
  };
}

import type { Category, ChangeHistoryEntry, Drug, DrugFull } from '../types/pharmacology';
import { getCategoryPath } from './categoriesTree';

export interface OtherCategoryCopyInfo {
  drugId: string;
  categoryId: string | null;
  pathLabel: string;
  brandName: string;
  genericName: string;
  strength: string;
  dosageForm: string;
  /** True when pointing to the SAME single drug record linked via linkedCategoryIds or a continuous category linkGroupId. False for legacy independent copies. */
  isLinkedSameRecord?: boolean;
  /** True when this category is the drug's primary categoryId. */
  isPrimaryCategory?: boolean;
  /** True when this category appears because it shares a continuous linkGroupId with one of the drug's direct categories. */
  isFromCategoryLink?: boolean;
  /** Continuous link group ID if the category belongs to one. */
  linkGroupId?: string;
}

export interface CategoryLinkDiffEntry {
  category: Category;
  pathLabel: string;
  missingDrugs: DrugFull[];
}

export interface LegacyLinkedCategoryGroupAudit {
  groupKey: string;
  groupId: string | null;
  status: 'active_synced' | 'legacy_exact' | 'legacy_needs_review';
  categories: Category[];
  categoryPaths: Array<{ category: Category; pathLabel: string }>;
  additionsByCategory: CategoryLinkDiffEntry[];
  totalMissingCount: number;
  sharedDrugsCount: number;
  reasonAr: string;
}

const linkGroupCache = new WeakMap<
  Category[],
  {
    byGroup: Map<string, Category[]>;
    byCatId: Map<string, Category>;
  }
>();

function getLinkCaches(categories: Category[]): {
  byGroup: Map<string, Category[]>;
  byCatId: Map<string, Category>;
} {
  let cached = linkGroupCache.get(categories);
  if (!cached) {
    const byGroup = new Map<string, Category[]>();
    const byCatId = new Map<string, Category>();
    for (let i = 0; i < categories.length; i++) {
      const cat = categories[i];
      if (!cat || !cat.id) continue;
      byCatId.set(cat.id, cat);
      const gid = (cat.linkGroupId || '').trim();
      if (!gid) continue;
      let list = byGroup.get(gid);
      if (!list) {
        list = [cat];
        byGroup.set(gid, list);
      } else {
        list.push(cat);
      }
    }
    cached = { byGroup, byCatId };
    linkGroupCache.set(categories, cached);
  }
  return cached;
}

/**
 * Formats a human-readable hierarchical category path such as:
 * "CNS – مضادات الذهان" or "الجهاز الهضمي – مضادات القيء".
 */
export function buildCategoryPathLabel(
  categoryId: string | null | undefined,
  categories: Category[],
  separator = ' – '
): string {
  if (!categoryId) return 'غير مصنف';
  const path = getCategoryPath(categoryId, categories);
  if (path.length === 0) return 'غير مصنف';
  return (
    path
      .map((c) => (c.nameAr || c.nameEn || '').trim())
      .filter(Boolean)
      .join(separator) || 'غير مصنف'
  );
}

/**
 * Returns the category's continuous linkGroupId if it belongs to a group with >= 2 categories.
 */
export function getCategoryLinkGroupId(
  categoryId: string | null | undefined,
  categories: Category[]
): string | null {
  const id = (categoryId || '').trim();
  if (!id || !Array.isArray(categories) || categories.length === 0) return null;
  const { byCatId, byGroup } = getLinkCaches(categories);
  const cat = byCatId.get(id);
  const gid = (cat?.linkGroupId || '').trim();
  if (!gid) return null;
  const members = byGroup.get(gid);
  return members && members.length >= 2 ? gid : null;
}

/**
 * Returns all categories sharing the same continuous linkGroupId as `categoryId`.
 * By default excludes `categoryId` itself.
 */
export function getLinkedSiblingCategories(
  categoryId: string | null | undefined,
  categories: Category[],
  includeSelf = false
): Category[] {
  const id = (categoryId || '').trim();
  if (!id || !Array.isArray(categories) || categories.length === 0) return [];
  const { byCatId, byGroup } = getLinkCaches(categories);
  const cat = byCatId.get(id);
  const gid = (cat?.linkGroupId || '').trim();
  if (!gid) return includeSelf && cat ? [cat] : [];
  const members = byGroup.get(gid) || [];
  if (members.length < 2) return includeSelf && cat ? [cat] : [];
  return includeSelf ? [...members] : members.filter((c) => c.id !== id);
}

/**
 * Returns all category IDs in the same continuous link group as `categoryId` (always includes `categoryId`).
 */
export function getLinkedGroupCategoryIds(
  categoryId: string | null | undefined,
  categories: Category[]
): string[] {
  const id = (categoryId || '').trim();
  if (!id) return [];
  const siblings = getLinkedSiblingCategories(id, categories, true);
  if (siblings.length === 0) return [id];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of siblings) {
    if (!seen.has(c.id)) {
      seen.add(c.id);
      out.push(c.id);
    }
  }
  if (!seen.has(id)) out.unshift(id);
  return out;
}

/**
 * Normalizes and deduplicates secondary linked category IDs, excluding empty values
 * and excluding the drug's primary categoryId so primary and secondary remain disjoint.
 */
export function normalizeLinkedCategoryIds(
  primaryCategoryId: string | null | undefined,
  rawLinkedIds: unknown
): string[] {
  if (!Array.isArray(rawLinkedIds) || rawLinkedIds.length === 0) return [];
  const primary = (primaryCategoryId || '').trim();
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of rawLinkedIds) {
    if (typeof item !== 'string') continue;
    const id = item.trim();
    if (!id || id === primary || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= 100) break;
  }
  return out;
}

/**
 * Returns DIRECT category IDs stored on a drug record (`categoryId` first, followed by
 * deduplicated `linkedCategoryIds`), WITHOUT expanding category-level `linkGroupId`.
 */
export function getAllDrugCategoryIds(
  drug: Pick<Drug, 'categoryId' | 'linkedCategoryIds'>
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const primary = (drug.categoryId || '').trim();
  if (primary) {
    seen.add(primary);
    result.push(primary);
  }
  if (Array.isArray(drug.linkedCategoryIds)) {
    for (const raw of drug.linkedCategoryIds) {
      if (typeof raw !== 'string') continue;
      const id = raw.trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

/**
 * Returns ALL effective category IDs where a drug appears:
 * direct categories (`categoryId` + `linkedCategoryIds`) EXPANDED across any
 * continuous category `linkGroupId` groups. Zero duplication, deduplicated, loop-free.
 */
export function getEffectiveDrugCategoryIds(
  drug: Pick<Drug, 'categoryId' | 'linkedCategoryIds'>,
  categories?: Category[]
): string[] {
  const directIds = getAllDrugCategoryIds(drug);
  if (directIds.length === 0 || !Array.isArray(categories) || categories.length === 0) {
    return directIds;
  }
  const { byCatId, byGroup } = getLinkCaches(categories);
  const seen = new Set<string>();
  const result: string[] = [];
  const visitedGroups = new Set<string>();

  for (const cid of directIds) {
    if (!seen.has(cid)) {
      seen.add(cid);
      result.push(cid);
    }
    const cat = byCatId.get(cid);
    const gid = (cat?.linkGroupId || '').trim();
    if (!gid || visitedGroups.has(gid)) continue;
    visitedGroups.add(gid);
    const groupMembers = byGroup.get(gid);
    if (!groupMembers || groupMembers.length < 2) continue;
    for (const member of groupMembers) {
      if (!seen.has(member.id)) {
        seen.add(member.id);
        result.push(member.id);
      }
    }
  }
  return result;
}

/**
 * Returns true when a drug belongs to the given category either directly
 * (`categoryId` / `linkedCategoryIds`) OR via a continuous category `linkGroupId`.
 */
export function isDrugInCategory(
  drug: Pick<Drug, 'categoryId' | 'linkedCategoryIds'>,
  categoryId: string | null | undefined,
  categories?: Category[]
): boolean {
  const target = (categoryId || '').trim();
  if (!target) {
    return getAllDrugCategoryIds(drug).length === 0;
  }
  if ((drug.categoryId || '').trim() === target) return true;
  if (Array.isArray(drug.linkedCategoryIds) && drug.linkedCategoryIds.includes(target)) {
    return true;
  }
  if (Array.isArray(categories) && categories.length > 0) {
    const groupIds = getLinkedGroupCategoryIds(target, categories);
    if (groupIds.length > 1) {
      const primary = (drug.categoryId || '').trim();
      for (const gidMember of groupIds) {
        if (gidMember === primary) return true;
        if (Array.isArray(drug.linkedCategoryIds) && drug.linkedCategoryIds.includes(gidMember)) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Returns true when a drug belongs to ANY category inside the given Set
 * (expanding through continuous category `linkGroupId` when `categories` is provided).
 */
export function isDrugInCategorySet(
  drug: Pick<Drug, 'categoryId' | 'linkedCategoryIds'>,
  categoryIds: Set<string>,
  categories?: Category[]
): boolean {
  if (categoryIds.size === 0) return false;
  if (!Array.isArray(categories) || categories.length === 0) {
    const primary = (drug.categoryId || '').trim();
    if (primary && categoryIds.has(primary)) return true;
    if (Array.isArray(drug.linkedCategoryIds)) {
      for (const id of drug.linkedCategoryIds) {
        if (id && categoryIds.has(id)) return true;
      }
    }
    return false;
  }
  const effectiveIds = getEffectiveDrugCategoryIds(drug, categories);
  for (let i = 0; i < effectiveIds.length; i++) {
    if (categoryIds.has(effectiveIds[i])) return true;
  }
  return false;
}

/**
 * Returns true when the target category differs from the matched drug's current category.
 */
export function isDifferentCategory(
  categoryA: string | null | undefined,
  categoryB: string | null | undefined
): boolean {
  return (categoryA || null) !== (categoryB || null);
}

/**
 * Returns all OTHER categories where this drug appears:
 * 1. Direct categories linked on THIS single drug record (`categoryId` + `linkedCategoryIds`).
 * 2. Continuous sibling categories sharing a `linkGroupId` with any of the drug's direct categories.
 * 3. Legacy independent copies sharing the same `categoryGroupId` (until merged manually).
 *
 * Strictly excludes `currentCategoryId` (defaults to `drug.categoryId` when omitted).
 */
export function getOtherCategoryCopies(
  drug: Pick<Drug, 'id' | 'categoryId' | 'categoryGroupId' | 'linkedCategoryIds'> &
    Partial<Pick<Drug, 'brandName' | 'genericName' | 'strength' | 'dosageForm'>>,
  allDrugs: DrugFull[],
  categories: Category[],
  currentCategoryId?: string | null
): OtherCategoryCopyInfo[] {
  const activeCat =
    currentCategoryId !== undefined ? currentCategoryId || null : drug.categoryId || null;
  const result: OtherCategoryCopyInfo[] = [];
  const seenCategoryKeys = new Set<string>();
  const existingCatIds =
    categories.length > 0 ? new Set(categories.map((c) => c.id)) : null;
  const directCatSet = new Set(getAllDrugCategoryIds(drug));

  // 1. Direct + continuously linked categories on THIS single record (zero duplication)
  const effectiveCategoryIds = getEffectiveDrugCategoryIds(drug, categories);
  const activeCatLinkGroup = activeCat ? getCategoryLinkGroupId(activeCat, categories) : null;
  const primaryCat = (drug.categoryId || '').trim() || null;
  for (const catId of effectiveCategoryIds) {
    if (catId === activeCat) continue;
    if (existingCatIds && !existingCatIds.has(catId)) continue;
    seenCategoryKeys.add(catId);
    const activeLinkGroup = getCategoryLinkGroupId(catId, categories);
    const sharesGroupWithActive = Boolean(
      activeLinkGroup && activeCatLinkGroup && activeLinkGroup === activeCatLinkGroup
    );
    const isFromCategoryLink =
      sharesGroupWithActive || (Boolean(activeLinkGroup) && !directCatSet.has(catId));
    result.push({
      drugId: drug.id,
      categoryId: catId,
      pathLabel: buildCategoryPathLabel(catId, categories),
      brandName: drug.brandName || '',
      genericName: drug.genericName || '',
      strength: drug.strength || '',
      dosageForm: drug.dosageForm || '',
      isLinkedSameRecord: true,
      isPrimaryCategory: catId === primaryCat,
      isFromCategoryLink,
      ...(activeLinkGroup ? { linkGroupId: activeLinkGroup } : {}),
    });
  }

  // 2. Legacy independent copies sharing categoryGroupId (for backward compatibility)
  const groupId = (drug.categoryGroupId || '').trim();
  if (groupId && allDrugs && allDrugs.length >= 2) {
    const seenDrugIds = new Set<string>([drug.id]);
    for (const other of allDrugs) {
      if (!other || seenDrugIds.has(other.id)) continue;
      if ((other.categoryGroupId || '').trim() !== groupId) continue;
      seenDrugIds.add(other.id);
      const otherCatIds = getEffectiveDrugCategoryIds(other, categories);
      const candidateCats = otherCatIds.length > 0 ? otherCatIds : [null];
      for (const otherCat of candidateCats) {
        if (otherCat === activeCat) continue;
        const catKey = otherCat || '__UNASSIGNED__';
        if (seenCategoryKeys.has(catKey)) continue;
        if (otherCat && existingCatIds && !existingCatIds.has(otherCat)) continue;
        seenCategoryKeys.add(catKey);
        result.push({
          drugId: other.id,
          categoryId: otherCat,
          pathLabel: buildCategoryPathLabel(otherCat, categories),
          brandName: other.brandName || '',
          genericName: other.genericName || '',
          strength: other.strength || '',
          dosageForm: other.dosageForm || '',
          isLinkedSameRecord: false,
          isPrimaryCategory: otherCat === (other.categoryId || null),
          isFromCategoryLink: false,
        });
      }
    }
  }

  result.sort((a, b) => a.pathLabel.localeCompare(b.pathLabel, 'ar'));
  return result;
}

/**
 * Fast O(N) lookup map returning count of other categories per drugId
 * (combining direct `linkedCategoryIds`, continuous category `linkGroupId`, and legacy `categoryGroupId` peers).
 * Used by search result cards so rendering stays O(1) per card.
 */
export function buildOtherCategoryCopyCountMap(
  drugs: DrugFull[],
  categories?: Category[]
): Map<string, number> {
  const counts = new Map<string, number>();
  const byGroup = new Map<string, DrugFull[]>();

  for (const d of drugs) {
    const gid = (d.categoryGroupId || '').trim();
    if (gid) {
      const arr = byGroup.get(gid);
      if (arr) arr.push(d);
      else byGroup.set(gid, [d]);
    }
  }

  for (const d of drugs) {
    const ownCats = new Set(getEffectiveDrugCategoryIds(d, categories));
    const currentCat = d.categoryId || null;
    const otherCatKeys = new Set<string>();
    for (const c of ownCats) {
      if (c !== currentCat) otherCatKeys.add(c);
    }
    const gid = (d.categoryGroupId || '').trim();
    if (gid) {
      const group = byGroup.get(gid);
      if (group && group.length >= 2) {
        for (const peer of group) {
          if (peer.id === d.id) continue;
          const peerCats = getEffectiveDrugCategoryIds(peer, categories);
          if (peerCats.length === 0) {
            if (currentCat !== null) otherCatKeys.add('__UNASSIGNED__');
          } else {
            for (const c of peerCats) {
              if (c !== currentCat) otherCatKeys.add(c);
            }
          }
        }
      }
    }
    if (otherCatKeys.size > 0) {
      counts.set(d.id, otherCatKeys.size);
    }
  }

  return counts;
}

/**
 * Returns the set of categoryIds that already contain this drug (directly linked,
 * continuously linked via `linkGroupId`, OR via a legacy copy sharing `categoryGroupId`).
 */
export function getOccupiedCategoryIdsForDrug(
  sourceDrug: Pick<Drug, 'id' | 'categoryId' | 'categoryGroupId' | 'linkedCategoryIds'>,
  allDrugs: DrugFull[],
  categories?: Category[]
): Set<string | null> {
  const occupied = new Set<string | null>();
  const ownCats = getEffectiveDrugCategoryIds(sourceDrug, categories);
  if (ownCats.length === 0) {
    occupied.add(null);
  } else {
    for (const cid of ownCats) occupied.add(cid);
  }

  const groupId = (sourceDrug.categoryGroupId || '').trim();
  if (!groupId) return occupied;

  for (const d of allDrugs) {
    if ((d.categoryGroupId || '').trim() === groupId) {
      const peerCats = getEffectiveDrugCategoryIds(d, categories);
      if (peerCats.length === 0) occupied.add(null);
      else for (const cid of peerCats) occupied.add(cid);
    }
  }
  return occupied;
}

/**
 * Computes the exact preview of drugs that will be added to each category when linking
 * two existing categories (merging their link groups if either is already linked).
 * Never mutates or deletes any data.
 */
export function previewCategoryLinkDiff(
  sourceCategoryId: string,
  targetCategoryId: string,
  categories: Category[],
  drugs: DrugFull[]
): {
  combinedCategories: Category[];
  additionsByCategory: CategoryLinkDiffEntry[];
  totalMissingCount: number;
  alreadySameGroup: boolean;
} {
  const sourceGroup = getCategoryLinkGroupId(sourceCategoryId, categories);
  const targetGroup = getCategoryLinkGroupId(targetCategoryId, categories);
  const alreadySameGroup = Boolean(sourceGroup && targetGroup && sourceGroup === targetGroup);

  const memberIds = new Set<string>([
    ...getLinkedGroupCategoryIds(sourceCategoryId, categories),
    ...getLinkedGroupCategoryIds(targetCategoryId, categories),
  ]);
  const { byCatId } = getLinkCaches(categories);
  const combinedCategories = Array.from(memberIds)
    .map((id) => byCatId.get(id))
    .filter((c): c is Category => Boolean(c));

  if (alreadySameGroup || combinedCategories.length < 2) {
    return {
      combinedCategories,
      additionsByCategory: [],
      totalMissingCount: 0,
      alreadySameGroup,
    };
  }

  // Union of ALL drugs currently visible in ANY of the categories in the combined group
  const drugsByCat = new Map<string, Set<string>>();
  const unionDrugMap = new Map<string, DrugFull>();
  for (const cat of combinedCategories) {
    drugsByCat.set(cat.id, new Set());
  }

  for (const d of drugs) {
    const eff = getEffectiveDrugCategoryIds(d, categories);
    let inAny = false;
    for (const cid of eff) {
      if (memberIds.has(cid)) {
        drugsByCat.get(cid)!.add(d.id);
        inAny = true;
      }
    }
    if (inAny) {
      unionDrugMap.set(d.id, d);
    }
  }

  const additionsByCategory: CategoryLinkDiffEntry[] = [];
  let totalMissingCount = 0;
  for (const cat of combinedCategories) {
    const existingSet = drugsByCat.get(cat.id)!;
    const missingDrugs: DrugFull[] = [];
    for (const [drugId, drugObj] of unionDrugMap.entries()) {
      if (!existingSet.has(drugId)) {
        missingDrugs.push(drugObj);
      }
    }
    if (missingDrugs.length > 0) {
      missingDrugs.sort((a, b) =>
        (a.genericName || a.brandName || '').localeCompare(b.genericName || b.brandName || '', 'ar')
      );
      additionsByCategory.push({
        category: cat,
        pathLabel: buildCategoryPathLabel(cat.id, categories),
        missingDrugs,
      });
      totalMissingCount += missingDrugs.length;
    }
  }

  return {
    combinedCategories,
    additionsByCategory,
    totalMissingCount,
    alreadySameGroup: false,
  };
}

function normalizeCatNameForAudit(value?: string | null): string {
  return (value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي');
}

function categoriesShareSameName(a: Category, b: Category): boolean {
  const arA = normalizeCatNameForAudit(a.nameAr);
  const arB = normalizeCatNameForAudit(b.nameAr);
  const enA = normalizeCatNameForAudit(a.nameEn);
  const enB = normalizeCatNameForAudit(b.nameEn);
  if (arA && arB && arA === arB) return true;
  if (enA && enB && enA === enB) return true;
  return false;
}

/**
 * Scans existing categories for:
 * 1. Already active continuous link groups (`linkGroupId` shared by >= 2 categories).
 * 2. Legacy snapshot-linked category pairs created BEFORE continuous linking existed
 *    (detected safely via `changeHistory` `entityType: 'category', action: 'link'` entries
 *    OR matching normalized names that share drugs via `linkedCategoryIds` / `categoryGroupId`).
 *
 * Strictly read-only — never mutates or deletes any data.
 */
export function scanExistingLinkedCategories(
  categories: Category[],
  drugs: DrugFull[],
  history: ChangeHistoryEntry[] = []
): LegacyLinkedCategoryGroupAudit[] {
  if (!Array.isArray(categories) || categories.length < 2) return [];
  const { byGroup, byCatId } = getLinkCaches(categories);
  const audits: LegacyLinkedCategoryGroupAudit[] = [];

  // Map direct drug membership per category (without expanding linkGroupId yet)
  const directDrugsByCat = new Map<string, Set<string>>();
  const drugById = new Map<string, DrugFull>();
  for (const d of drugs) {
    drugById.set(d.id, d);
    const ids = getAllDrugCategoryIds(d);
    for (const cid of ids) {
      let set = directDrugsByCat.get(cid);
      if (!set) {
        set = new Set();
        directDrugsByCat.set(cid, set);
      }
      set.add(d.id);
    }
  }

  // 1. Active groups already using linkGroupId
  const alreadyInActiveGroup = new Set<string>();
  for (const [gid, members] of byGroup.entries()) {
    if (members.length < 2) continue;
    for (const m of members) alreadyInActiveGroup.add(m.id);
    const union = new Set<string>();
    for (const m of members) {
      const s = directDrugsByCat.get(m.id);
      if (s) for (const id of s) union.add(id);
    }
    audits.push({
      groupKey: `active:${gid}`,
      groupId: gid,
      status: 'active_synced',
      categories: members,
      categoryPaths: members.map((c) => ({
        category: c,
        pathLabel: buildCategoryPathLabel(c.id, categories),
      })),
      additionsByCategory: [],
      totalMissingCount: 0,
      sharedDrugsCount: union.size,
      reasonAr: 'مرتبطة بشكل مستمر وتلقائي بالفعل.',
    });
  }

  // 2. Gather high-confidence candidate pairs created by legacy snapshot linking
  const historyLinkedIds = new Set<string>();
  for (const h of history) {
    if (h.entityType === 'category' && h.action === 'link' && byCatId.has(h.entityId)) {
      historyLinkedIds.add(h.entityId);
    }
  }

  // Build graph of candidate unlinked category pairs sharing drugs via linkedCategoryIds
  const sharedPairCounts = new Map<string, number>();
  const recordSharedPair = (a: string, b: string) => {
    if (a === b) return;
    if (alreadyInActiveGroup.has(a) && alreadyInActiveGroup.has(b)) {
      const catA = byCatId.get(a);
      const catB = byCatId.get(b);
      if (catA?.linkGroupId && catA.linkGroupId === catB?.linkGroupId) return;
    }
    const key = a < b ? `${a}||${b}` : `${b}||${a}`;
    sharedPairCounts.set(key, (sharedPairCounts.get(key) || 0) + 1);
  };

  for (const d of drugs) {
    const ownCats = getAllDrugCategoryIds(d).filter((cid) => byCatId.has(cid));
    if (ownCats.length < 2) continue;
    for (let i = 0; i < ownCats.length; i++) {
      for (let j = i + 1; j < ownCats.length; j++) {
        recordSharedPair(ownCats[i], ownCats[j]);
      }
    }
  }

  // Union-Find ONLY over high-confidence legacy snapshot pairs
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    if (!parent.has(x)) parent.set(x, x);
    let root = x;
    while (parent.get(root) !== root) root = parent.get(root)!;
    let cur = x;
    while (parent.get(cur) !== root) {
      const nxt = parent.get(cur)!;
      parent.set(cur, root);
      cur = nxt;
    }
    return root;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  const pairedReasons = new Map<string, Set<string>>();
  const addReason = (root: string, reason: string) => {
    let set = pairedReasons.get(root);
    if (!set) {
      set = new Set();
      pairedReasons.set(root, set);
    }
    set.add(reason);
  };

  for (const [pairKey, sharedCount] of sharedPairCounts.entries()) {
    const [idA, idB] = pairKey.split('||');
    const catA = byCatId.get(idA);
    const catB = byCatId.get(idB);
    if (!catA || !catB) continue;
    const sameName = categoriesShareSameName(catA, catB);
    const fromHistory = historyLinkedIds.has(idA) || historyLinkedIds.has(idB);
    // Avoid falsely grouping unrelated categories that just share a single manually linked drug
    if (!sameName && !fromHistory) continue;
    if (!sameName && fromHistory && sharedCount < 1) continue;
    // Skip if both already share the exact same active linkGroupId
    if (catA.linkGroupId && catA.linkGroupId === catB.linkGroupId) continue;

    union(idA, idB);
    const reason = fromHistory
      ? 'تم اكتشاف رابط سابق من سجل «ربط بتصنيف»'
      : 'تصنيفان متطابقان بالاسم يتشاركان نفس الأدوية المرتبطة';
    addReason(find(idA), reason);
  }

  // Build final legacy components
  const components = new Map<string, Category[]>();
  for (const id of parent.keys()) {
    const r = find(id);
    const cat = byCatId.get(id);
    if (!cat) continue;
    let list = components.get(r);
    if (!list) {
      list = [cat];
      components.set(r, list);
    } else {
      list.push(cat);
    }
  }

  for (const members of components.values()) {
    if (members.length < 2) continue;
    // Skip if every member already shares the exact same linkGroupId
    const firstGid = (members[0].linkGroupId || '').trim();
    if (firstGid && members.every((m) => (m.linkGroupId || '').trim() === firstGid)) continue;

    const unionDrugIds = new Set<string>();
    const existingByCat = new Map<string, Set<string>>();
    for (const m of members) {
      const s = new Set<string>();
      const direct = directDrugsByCat.get(m.id);
      if (direct) {
        for (const id of direct) {
          s.add(id);
          unionDrugIds.add(id);
        }
      }
      // Also include any drug already visible via existing linkGroupId
      const existingGroupMembers = getLinkedSiblingCategories(m.id, categories, false);
      for (const sib of existingGroupMembers) {
        const sibDirect = directDrugsByCat.get(sib.id);
        if (sibDirect) {
          for (const id of sibDirect) {
            s.add(id);
            unionDrugIds.add(id);
          }
        }
      }
      existingByCat.set(m.id, s);
    }

    const additionsByCategory: CategoryLinkDiffEntry[] = [];
    let totalMissingCount = 0;
    for (const m of members) {
      const hasSet = existingByCat.get(m.id)!;
      const missingDrugs: DrugFull[] = [];
      for (const did of unionDrugIds) {
        if (!hasSet.has(did)) {
          const obj = drugById.get(did);
          if (obj) missingDrugs.push(obj);
        }
      }
      if (missingDrugs.length > 0) {
        missingDrugs.sort((a, b) =>
          (a.genericName || a.brandName || '').localeCompare(b.genericName || b.brandName || '', 'ar')
        );
        additionsByCategory.push({
          category: m,
          pathLabel: buildCategoryPathLabel(m.id, categories),
          missingDrugs,
        });
        totalMissingCount += missingDrugs.length;
      }
    }

    const sortedIds = members
      .map((m) => m.id)
      .sort()
      .join('|');
    const existingGid =
      members.map((m) => (m.linkGroupId || '').trim()).find(Boolean) || null;
    const reasons = pairedReasons.get(find(members[0].id));
    audits.push({
      groupKey: `legacy:${sortedIds}`,
      groupId: existingGid,
      status: totalMissingCount === 0 ? 'legacy_exact' : 'legacy_needs_review',
      categories: members,
      categoryPaths: members.map((c) => ({
        category: c,
        pathLabel: buildCategoryPathLabel(c.id, categories),
      })),
      additionsByCategory,
      totalMissingCount,
      sharedDrugsCount: unionDrugIds.size,
      reasonAr:
        (reasons && Array.from(reasons)[0]) ||
        'تصنيفان مرتبطان سابقاً يحتاجان تفعيل التحديث المستمر.',
    });
  }

  return audits;
}

export interface UnlinkCategorySnapshotResult {
  unlinked: boolean;
  remainingSiblingIds: string[];
  updatedCategories: Array<{ before: Category; after: Category }>;
  updatedDrugs: Array<{ before: DrugFull; after: DrugFull }>;
}

/**
 * Pure planner for safely unlinking `targetCategoryId` from its continuous `linkGroupId`.
 *
 * Guarantees:
 * - Zero drug, image, note, or category deletion.
 * - Zero drug duplication (single `Drug.id` preserved).
 * - ALL drugs currently visible in the group at unlink time remain visible in BOTH
 *   `targetCategoryId` and the remaining sibling categories via explicit `linkedCategoryIds`.
 * - ONLY future automatic syncing between `targetCategoryId` and the remaining group stops.
 * - If 2+ siblings remain, their mutual `linkGroupId` stays completely untouched.
 * - If only 1 sibling remains, its singleton `linkGroupId` is cleared.
 */
export function computeUnlinkCategorySnapshot<T extends Pick<DrugFull, 'id' | 'categoryId' | 'linkedCategoryIds'>>(
  targetCategoryId: string,
  categories: Category[],
  drugs: T[],
  now: string
): {
  unlinked: boolean;
  remainingSiblingIds: string[];
  updatedCategories: Array<{ before: Category; after: Category }>;
  updatedDrugs: Array<{ before: T; after: T }>;
} {
  const target = categories.find((c) => c.id === targetCategoryId);
  const gid = (target?.linkGroupId || '').trim();
  if (!target || !gid) {
    return {
      unlinked: false,
      remainingSiblingIds: [],
      updatedCategories: [],
      updatedDrugs: [],
    };
  }

  const siblings = getLinkedSiblingCategories(targetCategoryId, categories, false);
  const groupMemberIds = new Set<string>([target.id, ...siblings.map((s) => s.id)]);
  const remainingSiblingIds = siblings.map((s) => s.id);

  const updatedCategories: Array<{ before: Category; after: Category }> = [];
  const cleanedTarget: Category = { ...target, updatedAt: now };
  delete cleanedTarget.linkGroupId;
  updatedCategories.push({ before: { ...target }, after: cleanedTarget });

  if (siblings.length === 1) {
    const cleanedSibling: Category = { ...siblings[0], updatedAt: now };
    delete cleanedSibling.linkGroupId;
    updatedCategories.push({ before: { ...siblings[0] }, after: cleanedSibling });
  }

  // Materialize current visibility onto each drug record already present in this link group
  // so no existing drug disappears when `linkGroupId` is removed.
  const updatedDrugs: Array<{ before: T; after: T }> = [];
  for (const drug of drugs) {
    const directIds = getAllDrugCategoryIds(drug);
    if (directIds.length === 0) continue;
    const isInGroup = directIds.some((cid) => groupMemberIds.has(cid));
    if (!isInGroup) continue;

    const primaryCat = (drug.categoryId || '').trim() || null;
    const existingLinked = Array.isArray(drug.linkedCategoryIds)
      ? drug.linkedCategoryIds
          .map((cid) => (typeof cid === 'string' ? cid.trim() : ''))
          .filter(Boolean)
      : [];
    const nextLinkedSet = new Set<string>(existingLinked);

    // Ensure the drug remains explicitly visible in every category that belonged to this group right now
    let changed = false;
    for (const memberId of groupMemberIds) {
      if (memberId === primaryCat) continue;
      if (!nextLinkedSet.has(memberId)) {
        nextLinkedSet.add(memberId);
        changed = true;
      }
    }

    if (changed) {
      updatedDrugs.push({
        before: { ...drug },
        after: {
          ...drug,
          linkedCategoryIds: Array.from(nextLinkedSet),
        },
      });
    }
  }

  return {
    unlinked: true,
    remainingSiblingIds: siblings.length <= 1 ? [] : remainingSiblingIds,
    updatedCategories,
    updatedDrugs,
  };
}

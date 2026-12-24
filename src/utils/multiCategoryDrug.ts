import type { Category, Drug, DrugFull } from '../types/pharmacology';
import { getCategoryPath } from './categoriesTree';

export interface OtherCategoryCopyInfo {
  drugId: string;
  categoryId: string | null;
  pathLabel: string;
  brandName: string;
  genericName: string;
  strength: string;
  dosageForm: string;
  /** True when pointing to the SAME single drug record linked via linkedCategoryIds. False for legacy independent copies. */
  isLinkedSameRecord?: boolean;
  /** True when this category is the drug's primary categoryId. */
  isPrimaryCategory?: boolean;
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
  return path.map((c) => (c.nameAr || c.nameEn || '').trim()).filter(Boolean).join(separator) || 'غير مصنف';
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
 * Returns ALL category IDs to which a drug belongs (primary categoryId first, followed by
 * deduplicated secondary linkedCategoryIds). Returns [] if unassigned.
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
 * Returns true when a drug belongs to the given category either as its primary category
 * or via a secondary linkedCategoryIds entry.
 */
export function isDrugInCategory(
  drug: Pick<Drug, 'categoryId' | 'linkedCategoryIds'>,
  categoryId: string | null | undefined
): boolean {
  const target = (categoryId || '').trim();
  if (!target) {
    return getAllDrugCategoryIds(drug).length === 0;
  }
  if ((drug.categoryId || '').trim() === target) return true;
  return Array.isArray(drug.linkedCategoryIds) && drug.linkedCategoryIds.includes(target);
}

/**
 * Returns true when a drug belongs to ANY category inside the given Set.
 */
export function isDrugInCategorySet(
  drug: Pick<Drug, 'categoryId' | 'linkedCategoryIds'>,
  categoryIds: Set<string>
): boolean {
  if (categoryIds.size === 0) return false;
  const primary = (drug.categoryId || '').trim();
  if (primary && categoryIds.has(primary)) return true;
  if (Array.isArray(drug.linkedCategoryIds)) {
    for (const id of drug.linkedCategoryIds) {
      if (id && categoryIds.has(id)) return true;
    }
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
 * 1. Direct secondary/primary categories linked on the SAME single drug record (`linkedCategoryIds`).
 * 2. Legacy independent copies sharing the same `categoryGroupId` (until merged manually).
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

  // 1. Direct linked categories on THIS single record (zero duplication)
  const ownCategoryIds = getAllDrugCategoryIds(drug);
  const primaryCat = (drug.categoryId || '').trim() || null;
  for (const catId of ownCategoryIds) {
    if (catId === activeCat) continue;
    if (existingCatIds && !existingCatIds.has(catId)) continue;
    seenCategoryKeys.add(catId);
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
      const otherCatIds = getAllDrugCategoryIds(other);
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
        });
      }
    }
  }

  result.sort((a, b) => a.pathLabel.localeCompare(b.pathLabel, 'ar'));
  return result;
}

/**
 * Fast O(N) lookup map returning count of other categories per drugId
 * (combining direct `linkedCategoryIds` + legacy `categoryGroupId` peers).
 * Used by search result cards so rendering stays O(1) per card.
 */
export function buildOtherCategoryCopyCountMap(drugs: DrugFull[]): Map<string, number> {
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
    const ownCats = new Set(getAllDrugCategoryIds(d));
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
          const peerCats = getAllDrugCategoryIds(peer);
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
 * Returns the set of categoryIds that already contain this drug (either directly linked
 * on the same record OR via a legacy copy sharing `categoryGroupId`).
 */
export function getOccupiedCategoryIdsForDrug(
  sourceDrug: Pick<Drug, 'id' | 'categoryId' | 'categoryGroupId' | 'linkedCategoryIds'>,
  allDrugs: DrugFull[]
): Set<string | null> {
  const occupied = new Set<string | null>();
  const ownCats = getAllDrugCategoryIds(sourceDrug);
  if (ownCats.length === 0) {
    occupied.add(null);
  } else {
    for (const cid of ownCats) occupied.add(cid);
  }

  const groupId = (sourceDrug.categoryGroupId || '').trim();
  if (!groupId) return occupied;

  for (const d of allDrugs) {
    if ((d.categoryGroupId || '').trim() === groupId) {
      const peerCats = getAllDrugCategoryIds(d);
      if (peerCats.length === 0) occupied.add(null);
      else for (const cid of peerCats) occupied.add(cid);
    }
  }
  return occupied;
}


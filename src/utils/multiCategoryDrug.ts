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
 * Returns true when the target category differs from the matched drug's current category.
 */
export function isDifferentCategory(
  categoryA: string | null | undefined,
  categoryB: string | null | undefined
): boolean {
  return (categoryA || null) !== (categoryB || null);
}

/**
 * Returns all independent copies of the same drug that live in OTHER categories.
 * Strictly excludes the current drug itself AND excludes any record in the exact same category.
 * Linked strictly via the internal immutable reference `categoryGroupId` so modifying
 * names, strengths, notes, or clinical text inside one copy never breaks the reference.
 */
export function getOtherCategoryCopies(
  drug: Pick<Drug, 'id' | 'categoryId' | 'categoryGroupId'>,
  allDrugs: DrugFull[],
  categories: Category[]
): OtherCategoryCopyInfo[] {
  const groupId = (drug.categoryGroupId || '').trim();
  if (!groupId || !allDrugs || allDrugs.length < 2) return [];

  const currentCat = drug.categoryId || null;
  const result: OtherCategoryCopyInfo[] = [];
  const seenDrugIds = new Set<string>([drug.id]);

  for (const other of allDrugs) {
    if (!other || seenDrugIds.has(other.id)) continue;
    if ((other.categoryGroupId || '').trim() !== groupId) continue;
    const otherCat = other.categoryId || null;
    if (otherCat === currentCat) continue;
    seenDrugIds.add(other.id);

    result.push({
      drugId: other.id,
      categoryId: otherCat,
      pathLabel: buildCategoryPathLabel(otherCat, categories),
      brandName: other.brandName || '',
      genericName: other.genericName || '',
      strength: other.strength || '',
      dosageForm: other.dosageForm || '',
    });
  }

  result.sort((a, b) => a.pathLabel.localeCompare(b.pathLabel, 'ar'));
  return result;
}

/**
 * Fast O(N) lookup map returning count of other-category copies per drugId.
 * Used by search result cards so rendering stays O(1) per card.
 */
export function buildOtherCategoryCopyCountMap(drugs: DrugFull[]): Map<string, number> {
  const counts = new Map<string, number>();
  const byGroup = new Map<string, DrugFull[]>();

  for (const d of drugs) {
    const gid = (d.categoryGroupId || '').trim();
    if (!gid) continue;
    const arr = byGroup.get(gid);
    if (arr) arr.push(d);
    else byGroup.set(gid, [d]);
  }

  for (const group of byGroup.values()) {
    if (group.length < 2) continue;
    for (const d of group) {
      const cat = d.categoryId || null;
      let otherCount = 0;
      for (const peer of group) {
        if (peer.id !== d.id && (peer.categoryId || null) !== cat) {
          otherCount++;
        }
      }
      if (otherCount > 0) {
        counts.set(d.id, otherCount);
      }
    }
  }

  return counts;
}

/**
 * Returns the set of categoryIds that already contain a copy belonging to the same drug group
 * (including the drug's own category).
 */
export function getOccupiedCategoryIdsForDrug(
  sourceDrug: Pick<Drug, 'id' | 'categoryId' | 'categoryGroupId'>,
  allDrugs: DrugFull[]
): Set<string | null> {
  const occupied = new Set<string | null>([sourceDrug.categoryId || null]);
  const groupId = (sourceDrug.categoryGroupId || '').trim();
  if (!groupId) return occupied;

  for (const d of allDrugs) {
    if ((d.categoryGroupId || '').trim() === groupId) {
      occupied.add(d.categoryId || null);
    }
  }
  return occupied;
}

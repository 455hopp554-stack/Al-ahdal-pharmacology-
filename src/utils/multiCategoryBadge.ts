import type { Category, Drug, DrugFull } from '../types/pharmacology';
import {
  buildCategoryPathLabel,
  getLinkedSiblingCategories,
  getOtherCategoryCopies,
} from './multiCategoryDrug';

export interface MultiCategoryStarEntry {
  key: string;
  categoryId: string | null;
  drugId?: string;
  pathLabel: string;
  isCurrent: boolean;
  isPrimaryCategory?: boolean;
  isLegacyCopy?: boolean;
}

export interface MultiCategoryBadgeData {
  activeCategoryId: string | null;
  currentEntry: MultiCategoryStarEntry | null;
  otherEntries: MultiCategoryStarEntry[];
  totalCount: number;
}

/**
 * Resolves verified multi-category membership for a SINGLE drug record (plus any
 * legacy `categoryGroupId` peers). Returns `null` unless the drug genuinely belongs
 * to **at least 2 distinct, valid categories**.
 *
 * Strictly independent of category-level `linkGroupId` links.
 */
export function getDrugMultiCategoryBadgeData(
  drug: Pick<Drug, 'id' | 'categoryId' | 'categoryGroupId' | 'linkedCategoryIds'> &
    Partial<Pick<Drug, 'brandName' | 'genericName' | 'strength' | 'dosageForm'>>,
  allDrugs: DrugFull[],
  categories: Category[],
  currentCategoryId?: string | null
): MultiCategoryBadgeData | null {
  if (!drug) return null;

  const existingCatIds =
    categories.length > 0 ? new Set(categories.map((c) => c.id)) : null;

  const rawActiveCat =
    currentCategoryId !== undefined ? currentCategoryId || null : drug.categoryId || null;

  const isActiveCatValid =
    rawActiveCat !== null && (!existingCatIds || existingCatIds.has(rawActiveCat));

  const otherCopies = getOtherCategoryCopies(drug, allDrugs, categories, rawActiveCat);
  if (otherCopies.length === 0) return null;

  // Deduplicate strictly by category key (never treat duplicate entries in same category as another category)
  const seenKeys = new Set<string>();
  const otherEntries: MultiCategoryStarEntry[] = [];

  for (const copy of otherCopies) {
    // Only include real existing categories (or explicit unassigned legacy copy if a valid active category exists)
    if (copy.categoryId !== null && existingCatIds && !existingCatIds.has(copy.categoryId)) {
      continue;
    }
    const key = copy.categoryId || '__UNASSIGNED__';
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    otherEntries.push({
      key,
      categoryId: copy.categoryId,
      drugId: copy.drugId,
      pathLabel: copy.pathLabel,
      isCurrent: false,
      isPrimaryCategory: Boolean(copy.isPrimaryCategory),
      isLegacyCopy: copy.isLinkedSameRecord === false,
    });
  }

  if (otherEntries.length === 0) return null;

  const activeKey = rawActiveCat || '__UNASSIGNED__';
  const currentEntry: MultiCategoryStarEntry | null = isActiveCatValid
    ? {
        key: activeKey,
        categoryId: rawActiveCat,
        drugId: drug.id,
        pathLabel: buildCategoryPathLabel(rawActiveCat, categories),
        isCurrent: true,
        isPrimaryCategory: rawActiveCat === (drug.categoryId || null),
      }
    : null;

  // If the current category is missing/deleted, count only valid distinct categories from otherEntries.
  // Require strictly >= 2 valid distinct categories before showing the blue star.
  const totalCount = (currentEntry ? 1 : 0) + otherEntries.length;
  if (totalCount < 2) return null;

  // If current category wasn't valid (e.g., deleted category), promote nothing silently—
  // still show the verified unique categories cleanly.
  return {
    activeCategoryId: currentEntry ? rawActiveCat : null,
    currentEntry,
    otherEntries,
    totalCount,
  };
}

/**
 * Resolves verified multi-category linking for a CATEGORY/GROUP (`linkGroupId`).
 * Returns `null` unless at least 2 distinct categories share the same `linkGroupId`.
 *
 * Strictly independent of individual drug `linkedCategoryIds`.
 */
export function getCategoryMultiCategoryBadgeData(
  categoryId: string | null | undefined,
  categories: Category[]
): MultiCategoryBadgeData | null {
  const id = (categoryId || '').trim();
  if (!id || !Array.isArray(categories) || categories.length < 2) return null;

  const siblings = getLinkedSiblingCategories(id, categories, false);
  if (siblings.length === 0) return null;

  const seen = new Set<string>([id]);
  const otherEntries: MultiCategoryStarEntry[] = [];
  for (const sib of siblings) {
    if (!sib || !sib.id || seen.has(sib.id)) continue;
    seen.add(sib.id);
    otherEntries.push({
      key: sib.id,
      categoryId: sib.id,
      pathLabel: buildCategoryPathLabel(sib.id, categories),
      isCurrent: false,
    });
  }

  if (otherEntries.length === 0) return null;

  otherEntries.sort((a, b) => a.pathLabel.localeCompare(b.pathLabel, 'ar'));

  const currentEntry: MultiCategoryStarEntry = {
    key: id,
    categoryId: id,
    pathLabel: buildCategoryPathLabel(id, categories),
    isCurrent: true,
  };

  return {
    activeCategoryId: id,
    currentEntry,
    otherEntries,
    totalCount: 1 + otherEntries.length,
  };
}

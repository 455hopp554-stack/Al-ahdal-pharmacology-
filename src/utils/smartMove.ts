import type { Category, Drug } from '../types/pharmacology';
import { getAllDrugCategoryIds, normalizeLinkedCategoryIds } from './multiCategoryDrug';

/**
 * Pure, cycle-safe BFS collector for all descendant category IDs under `categoryId`.
 * Does NOT include `categoryId` itself.
 */
export function collectDescendantCategoryIds(
  categoryId: string,
  allCategories: Category[]
): Set<string> {
  const result = new Set<string>();
  const startId = (categoryId || '').trim();
  if (!startId) return result;

  const childrenByParent = new Map<string, string[]>();
  for (const cat of allCategories) {
    if (!cat || !cat.id) continue;
    const pid = (cat.parentId || '').trim();
    if (!pid) continue;
    let list = childrenByParent.get(pid);
    if (!list) {
      list = [cat.id];
      childrenByParent.set(pid, list);
    } else {
      list.push(cat.id);
    }
  }

  const queue: string[] = [startId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    const children = childrenByParent.get(current);
    if (!children) continue;
    for (const childId of children) {
      if (childId === startId || result.has(childId)) continue;
      result.add(childId);
      queue.push(childId);
    }
  }
  return result;
}

export type SmartMoveMode = 'category-only' | 'category-with-drugs' | 'drugs-only';

export interface DrugCategoryUpdatePlan {
  drugId: string;
  drugLabel: string;
  prevCategoryId: string | null;
  prevLinkedCategoryIds: string[];
  nextCategoryId: string | null;
  nextLinkedCategoryIds: string[];
  keptOtherCategoryIds: string[];
}

export interface CategoryOnlyMovePlan {
  valid: boolean;
  error?: string;
  sourceCategoryId: string;
  originalParentId: string | null;
  targetParentId: string | null;
  movedSubtreeIds: string[];
  drugUpdates: DrugCategoryUpdatePlan[];
}

export interface DrugsOnlyMovePlan {
  valid: boolean;
  error?: string;
  sourceCategoryId: string;
  targetCategoryId: string;
  drugUpdates: DrugCategoryUpdatePlan[];
  alreadyInTargetDrugIds: string[];
  notInSourceDrugIds: string[];
}

export function getCategoryDisplayLabel(
  cat: Pick<Category, 'nameAr' | 'nameEn'> | null | undefined
): string {
  if (!cat) return 'غير مصنف';
  const ar = (cat.nameAr || '').trim();
  const en = (cat.nameEn || '').trim();
  if (en && ar && ar.toLowerCase() !== en.toLowerCase()) {
    return `${en} — ${ar}`;
  }
  return ar || en || 'تصنيف';
}

export function getDrugMoveDisplayLabel(
  drug: Pick<Drug, 'genericName' | 'brandName'>
): string {
  const generic = (drug.genericName || '').trim();
  const brand = (drug.brandName || '').trim();
  return generic || brand || 'دواء بدون اسم';
}

/**
 * Validates whether a category can be moved under `targetParentId` without
 * creating a cycle (cannot move into itself or any of its descendants).
 */
export function validateCategoryMoveTarget(
  sourceCategoryId: string,
  targetParentId: string | null,
  categories: Category[]
): { valid: boolean; error?: string; forbiddenIds: Set<string> } {
  const sourceId = (sourceCategoryId || '').trim();
  const forbiddenIds = new Set<string>();
  if (!sourceId) {
    return { valid: false, error: 'التصنيف المصدر غير محدد.', forbiddenIds };
  }

  const byId = new Map<string, Category>();
  for (const c of categories) {
    if (c && c.id) byId.set(c.id, c);
  }
  if (!byId.has(sourceId)) {
    return { valid: false, error: 'التصنيف غير موجود.', forbiddenIds };
  }

  const descendants = collectDescendantCategoryIds(sourceId, categories);
  for (const d of descendants) forbiddenIds.add(d);
  forbiddenIds.add(sourceId);

  const target = targetParentId ? targetParentId.trim() : null;
  if (target === sourceId) {
    return { valid: false, error: 'لا يمكن نقل التصنيف داخل نفسه.', forbiddenIds };
  }
  if (target && descendants.has(target)) {
    return {
      valid: false,
      error: 'لا يمكن نقل التصنيف داخل أحد تصنيفاته الفرعية منعاً لحدوث حلقة في الشجرة.',
      forbiddenIds,
    };
  }
  if (target && !byId.has(target)) {
    return { valid: false, error: 'التصنيف المستهدف غير موجود.', forbiddenIds };
  }

  return { valid: true, forbiddenIds };
}

/**
 * Computes an atomic plan for **Option 1: Move Category Only (نقل التصنيف فقط)**.
 *
 * - Moves `sourceCategory` (and its subcategory structure intact) to `targetParentId`.
 * - Detaches drugs from `sourceCategory` and its descendants so NO drugs move with the category structure.
 * - Keeps those drugs at `originalParentId` (or unassigned `null` if `sourceCategory` was a root category
 *   and the drug has no other link outside the moved subtree).
 * - Strictly preserves every drug's links to categories OUTSIDE the moved subtree.
 * - Never deletes or duplicates any drug record, image, attachment, or barcode.
 */
export function planMoveCategoryOnly(
  sourceCategoryId: string,
  targetParentId: string | null,
  categories: Category[],
  drugs: Array<Pick<Drug, 'id' | 'categoryId' | 'linkedCategoryIds' | 'genericName' | 'brandName'>>
): CategoryOnlyMovePlan {
  const sourceId = (sourceCategoryId || '').trim();
  const target = targetParentId ? targetParentId.trim() : null;

  const check = validateCategoryMoveTarget(sourceId, target, categories);
  if (!check.valid) {
    return {
      valid: false,
      error: check.error,
      sourceCategoryId: sourceId,
      originalParentId: null,
      targetParentId: target,
      movedSubtreeIds: [],
      drugUpdates: [],
    };
  }

  const sourceCat = categories.find((c) => c.id === sourceId)!;
  const originalParentId = sourceCat.parentId ? sourceCat.parentId.trim() : null;
  const subtreeSet = check.forbiddenIds; // includes sourceId + all descendants
  const movedSubtreeIds = Array.from(subtreeSet);

  const drugUpdates: DrugCategoryUpdatePlan[] = [];

  for (const drug of drugs) {
    if (!drug || !drug.id) continue;
    const directCats = getAllDrugCategoryIds(drug);
    const touchesSubtree = directCats.some((cid) => subtreeSet.has(cid));
    if (!touchesSubtree) continue;

    const keptOutsideCats = directCats.filter((cid) => !subtreeSet.has(cid));

    // Preserve the drug in its original parent location (if one exists and isn't already linked)
    let nextPrimary: string | null = null;
    const nextPool: string[] = [];

    const prevPrimary = (drug.categoryId || '').trim() || null;
    const primaryKept = prevPrimary && !subtreeSet.has(prevPrimary);

    if (primaryKept) {
      nextPrimary = prevPrimary;
      for (const cid of keptOutsideCats) {
        if (cid !== nextPrimary) nextPool.push(cid);
      }
      if (originalParentId && originalParentId !== nextPrimary && !nextPool.includes(originalParentId)) {
        nextPool.push(originalParentId);
      }
    } else if (originalParentId) {
      // Original parent stays as primary when the drug's old primary moved away
      nextPrimary = originalParentId;
      for (const cid of keptOutsideCats) {
        if (cid !== nextPrimary) nextPool.push(cid);
      }
    } else if (keptOutsideCats.length > 0) {
      // Moved category was a root category: promote the first remaining external linked category
      nextPrimary = keptOutsideCats[0];
      for (let i = 1; i < keptOutsideCats.length; i++) {
        nextPool.push(keptOutsideCats[i]);
      }
    } else {
      // Moved category was root and drug has no other categories: keep drug safely as unassigned
      nextPrimary = null;
    }

    const nextLinked = normalizeLinkedCategoryIds(nextPrimary, nextPool);
    const prevLinked = normalizeLinkedCategoryIds(prevPrimary, drug.linkedCategoryIds);

    const changed =
      prevPrimary !== nextPrimary ||
      prevLinked.length !== nextLinked.length ||
      prevLinked.some((id, idx) => id !== nextLinked[idx]);

    if (!changed) continue;

    drugUpdates.push({
      drugId: drug.id,
      drugLabel: getDrugMoveDisplayLabel(drug),
      prevCategoryId: prevPrimary,
      prevLinkedCategoryIds: prevLinked,
      nextCategoryId: nextPrimary,
      nextLinkedCategoryIds: nextLinked,
      keptOtherCategoryIds: keptOutsideCats,
    });
  }

  return {
    valid: true,
    sourceCategoryId: sourceId,
    originalParentId,
    targetParentId: target,
    movedSubtreeIds,
    drugUpdates,
  };
}

/**
 * Computes an atomic plan for **Option 3: Move Selected Drugs Only (نقل الأدوية فقط)**.
 *
 * - Strictly touches ONLY drugs explicitly included in `selectedDrugIds`.
 * - Removes relation to `sourceCategoryId` ONLY and adds relation to `targetCategoryId`.
 * - Preserves ALL other category links on every drug.
 * - If a drug already exists in `targetCategoryId`, skips it (zero duplication, no silent unlink).
 * - Never deletes or duplicates any drug record, image, attachment, or barcode.
 */
export function planMoveDrugsOnly(
  sourceCategoryId: string,
  targetCategoryId: string,
  selectedDrugIds: string[],
  categories: Category[],
  drugs: Array<Pick<Drug, 'id' | 'categoryId' | 'linkedCategoryIds' | 'genericName' | 'brandName'>>,
  options?: { includeSubcategories?: boolean }
): DrugsOnlyMovePlan {
  const sourceId = (sourceCategoryId || '').trim();
  const targetId = (targetCategoryId || '').trim();
  const includeSubcategories = Boolean(options?.includeSubcategories);

  if (!sourceId || !targetId) {
    return {
      valid: false,
      error: 'يرجى تحديد التصنيف المصدر والتصنيف المستهدف.',
      sourceCategoryId: sourceId,
      targetCategoryId: targetId,
      drugUpdates: [],
      alreadyInTargetDrugIds: [],
      notInSourceDrugIds: [],
    };
  }

  if (sourceId === targetId) {
    return {
      valid: false,
      error: 'لا يمكن نقل الأدوية إلى نفس التصنيف الحالي.',
      sourceCategoryId: sourceId,
      targetCategoryId: targetId,
      drugUpdates: [],
      alreadyInTargetDrugIds: [],
      notInSourceDrugIds: [],
    };
  }

  const catIds = new Set(categories.map((c) => c.id));
  if (!catIds.has(sourceId)) {
    return {
      valid: false,
      error: 'التصنيف المصدر غير موجود.',
      sourceCategoryId: sourceId,
      targetCategoryId: targetId,
      drugUpdates: [],
      alreadyInTargetDrugIds: [],
      notInSourceDrugIds: [],
    };
  }
  if (!catIds.has(targetId)) {
    return {
      valid: false,
      error: 'التصنيف المستهدف غير موجود.',
      sourceCategoryId: sourceId,
      targetCategoryId: targetId,
      drugUpdates: [],
      alreadyInTargetDrugIds: [],
      notInSourceDrugIds: [],
    };
  }

  const uniqueSelected = Array.from(
    new Set(
      selectedDrugIds
        .map((id) => (typeof id === 'string' ? id.trim() : ''))
        .filter(Boolean)
    )
  );

  if (uniqueSelected.length === 0) {
    return {
      valid: false,
      error: 'يرجى تحديد دواء واحد على الأقل للنقل.',
      sourceCategoryId: sourceId,
      targetCategoryId: targetId,
      drugUpdates: [],
      alreadyInTargetDrugIds: [],
      notInSourceDrugIds: [],
    };
  }

  const descendants = includeSubcategories
    ? collectDescendantCategoryIds(sourceId, categories)
    : new Set<string>();

  const drugById = new Map(drugs.map((d) => [d.id, d]));
  const drugUpdates: DrugCategoryUpdatePlan[] = [];
  const alreadyInTargetDrugIds: string[] = [];
  const notInSourceDrugIds: string[] = [];

  for (const drugId of uniqueSelected) {
    const drug = drugById.get(drugId);
    if (!drug) {
      notInSourceDrugIds.push(drugId);
      continue;
    }

    const directCats = getAllDrugCategoryIds(drug);
    // Prefer removing ONLY `sourceId` when the drug is directly linked there.
    // Otherwise (when viewing subcategories), remove only matched descendant category IDs in scope.
    const removeIds = directCats.includes(sourceId)
      ? [sourceId]
      : includeSubcategories
        ? directCats.filter((cid) => descendants.has(cid) && cid !== targetId)
        : [];

    if (removeIds.length === 0) {
      notInSourceDrugIds.push(drugId);
      continue;
    }

    if (directCats.includes(targetId)) {
      alreadyInTargetDrugIds.push(drugId);
      continue;
    }

    const removeSet = new Set(removeIds);
    const prevPrimary = (drug.categoryId || '').trim() || null;
    const prevLinked = normalizeLinkedCategoryIds(prevPrimary, drug.linkedCategoryIds);
    const otherCats = directCats.filter((cid) => !removeSet.has(cid));

    let nextPrimary: string | null;
    let nextPool: string[];

    if (prevPrimary && removeSet.has(prevPrimary)) {
      // Source was the primary category: replace cleanly with target, keep all secondary links
      nextPrimary = targetId;
      nextPool = [...otherCats];
    } else {
      // Source was a secondary link: keep existing primary intact, replace source with target in linked list
      nextPrimary = prevPrimary;
      nextPool = [...otherCats.filter((cid) => cid !== prevPrimary), targetId];
    }

    const nextLinked = normalizeLinkedCategoryIds(nextPrimary, nextPool);

    drugUpdates.push({
      drugId: drug.id,
      drugLabel: getDrugMoveDisplayLabel(drug),
      prevCategoryId: prevPrimary,
      prevLinkedCategoryIds: prevLinked,
      nextCategoryId: nextPrimary,
      nextLinkedCategoryIds: nextLinked,
      keptOtherCategoryIds: otherCats,
    });
  }

  return {
    valid: true,
    sourceCategoryId: sourceId,
    targetCategoryId: targetId,
    drugUpdates,
    alreadyInTargetDrugIds,
    notInSourceDrugIds,
  };
}

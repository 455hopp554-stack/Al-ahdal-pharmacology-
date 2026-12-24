import type { Category } from '../types/pharmacology';
import { compareCategoriesByOrder } from './categoriesTree';
import { normalizeCategorySearchText } from './cloneCategorySearch';

/**
 * Collects the source category itself plus all descendants in strict top-down
 * parent-before-child order, preserving sibling order at every depth.
 */
export function collectOrderedCategorySubtree(
  sourceCategoryId: string,
  allCategories: Category[]
): Category[] {
  const byId = new Map<string, Category>();
  const childrenMap = new Map<string, Category[]>();

  for (const cat of allCategories) {
    byId.set(cat.id, cat);
    const parentKey = cat.parentId || '';
    if (parentKey) {
      const list = childrenMap.get(parentKey);
      if (list) list.push(cat);
      else childrenMap.set(parentKey, [cat]);
    }
  }

  const root = byId.get(sourceCategoryId);
  if (!root) return [];

  for (const list of childrenMap.values()) {
    list.sort(compareCategoriesByOrder);
  }

  const ordered: Category[] = [];
  const visited = new Set<string>();
  const queue: Category[] = [root];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current.id)) continue;
    visited.add(current.id);
    ordered.push(current);

    const kids = childrenMap.get(current.id);
    if (kids) {
      for (const kid of kids) {
        if (!visited.has(kid.id)) {
          queue.push(kid);
        }
      }
    }
  }

  return ordered;
}

/**
 * Returns the set of category IDs that MUST be blocked as copy destinations:
 * the source category itself and every descendant category at any depth.
 */
export function getForbiddenDestinationCategoryIds(
  sourceCategoryId: string,
  allCategories: Category[]
): Set<string> {
  const subtree = collectOrderedCategorySubtree(sourceCategoryId, allCategories);
  return new Set(subtree.map((c) => c.id));
}

/**
 * Returns an existing sibling directly inside `targetParentId` whose normalized
 * Arabic or English name matches the proposed copy name, or null if no conflict.
 */
export function findSiblingNameConflict(
  targetParentId: string | null,
  candidateNameAr: string,
  candidateNameEn: string,
  allCategories: Category[]
): Category | null {
  const parentKey = targetParentId || null;
  const normAr = normalizeCategorySearchText(candidateNameAr);
  const normEn = normalizeCategorySearchText(candidateNameEn);
  if (!normAr && !normEn) return null;

  for (const cat of allCategories) {
    if ((cat.parentId || null) !== parentKey) continue;
    const catAr = normalizeCategorySearchText(cat.nameAr || '');
    const catEn = normalizeCategorySearchText(cat.nameEn || '');
    if (normAr && catAr && normAr === catAr) return cat;
    if (normEn && catEn && normEn === catEn) return cat;
  }

  return null;
}

/**
 * Generates clean non-stacking default names for a copied category when a user
 * chooses to rename on conflict (e.g. "المضادات" -> "المضادات (نسخة)").
 */
export function buildSuggestedCopyNames(
  sourceCategory: Pick<Category, 'nameAr' | 'nameEn'>,
  targetParentId: string | null,
  allCategories: Category[]
): { nameAr: string; nameEn: string } {
  const baseAr = (sourceCategory.nameAr || '').trim();
  const baseEn = (sourceCategory.nameEn || '').trim();

  const stripSuffixAr = (v: string) => v.replace(/\s*\(نسخة(?:\s+\d+)?\)\s*$/u, '').trim();
  const stripSuffixEn = (v: string) => v.replace(/\s*\(copy(?:\s+\d+)?\)\s*$/i, '').trim();

  const cleanAr = stripSuffixAr(baseAr);
  const cleanEn = stripSuffixEn(baseEn);

  for (let n = 1; n <= 99; n++) {
    const suffixAr = n === 1 ? ' (نسخة)' : ` (نسخة ${n})`;
    const suffixEn = n === 1 ? ' (Copy)' : ` (Copy ${n})`;
    const candidateAr = cleanAr ? `${cleanAr}${suffixAr}` : '';
    const candidateEn = cleanEn ? `${cleanEn}${suffixEn}` : '';
    if (!findSiblingNameConflict(targetParentId, candidateAr, candidateEn, allCategories)) {
      return { nameAr: candidateAr, nameEn: candidateEn };
    }
  }

  return {
    nameAr: cleanAr ? `${cleanAr} (نسخة ${Date.now().toString().slice(-3)})` : '',
    nameEn: cleanEn ? `${cleanEn} (Copy ${Date.now().toString().slice(-3)})` : '',
  };
}

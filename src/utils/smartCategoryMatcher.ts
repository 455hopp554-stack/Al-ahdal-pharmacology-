import type { Category } from '../types/pharmacology';
import type { SmartCategorySuggestion } from '../types/smartEntry';
import { getCategoryPath } from './categoriesTree';

export interface SerializedCategoryOption {
  id: string;
  nameAr: string;
  nameEn: string;
  pathAr: string;
  pathEn: string;
  depth: number;
}

export function normalizeCategoryToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function serializeCategoriesForAi(categories: Category[]): SerializedCategoryOption[] {
  return categories.map((cat) => {
    const path = getCategoryPath(cat.id, categories);
    return {
      id: cat.id,
      nameAr: cat.nameAr,
      nameEn: cat.nameEn,
      pathAr: path.map((p) => p.nameAr).filter(Boolean).join(' > '),
      pathEn: path.map((p) => p.nameEn).filter(Boolean).join(' > '),
      depth: Math.max(0, path.length - 1),
    };
  });
}

export function findCategoryByNormalizedName(
  categories: Category[],
  parentId: string | null,
  nameAr: string,
  nameEn = ''
): Category | undefined {
  const targetAr = normalizeCategoryToken(nameAr);
  const targetEn = normalizeCategoryToken(nameEn);
  return categories.find((cat) => {
    if ((cat.parentId || null) !== (parentId || null)) return false;
    const catAr = normalizeCategoryToken(cat.nameAr);
    const catEn = normalizeCategoryToken(cat.nameEn);
    if (targetAr && catAr && catAr === targetAr) return true;
    if (targetEn && catEn && catEn === targetEn) return true;
    return false;
  });
}

export function resolveSuggestedCategoryMatch(
  categories: Category[],
  suggestion: SmartCategorySuggestion | null | undefined,
  clinicalHints: {
    indications?: string;
    mechanismOfAction?: string;
    genericName?: string;
    ingredients?: string[];
  }
): SmartCategorySuggestion | null {
  if (!suggestion && categories.length === 0) return null;

  const base: SmartCategorySuggestion = {
    matchedCategoryId: suggestion?.matchedCategoryId || null,
    matchedCategoryPath: suggestion?.matchedCategoryPath || '',
    suggestedMainAr: suggestion?.suggestedMainAr || '',
    suggestedMainEn: suggestion?.suggestedMainEn || '',
    suggestedSubAr: suggestion?.suggestedSubAr || '',
    suggestedSubEn: suggestion?.suggestedSubEn || '',
    suggestedNestedAr: suggestion?.suggestedNestedAr || '',
    suggestedNestedEn: suggestion?.suggestedNestedEn || '',
    reason: suggestion?.reason || '',
  };

  // Validate AI-provided matchedCategoryId actually exists in categories
  if (base.matchedCategoryId) {
    const found = categories.find((c) => c.id === base.matchedCategoryId);
    if (found) {
      const path = getCategoryPath(found.id, categories);
      base.matchedCategoryPath = path.map((p) => p.nameAr || p.nameEn).join(' ← ');
      return base;
    }
    base.matchedCategoryId = null;
    base.matchedCategoryPath = '';
  }

  if (categories.length === 0) {
    return base.suggestedMainAr || base.suggestedMainEn ? base : null;
  }

  // Deterministic matching across existing tree against suggested names or clinical hints
  const serialized = serializeCategoriesForAi(categories);
  const candidatePhrases = [
    base.suggestedNestedAr,
    base.suggestedNestedEn,
    base.suggestedSubAr,
    base.suggestedSubEn,
    base.suggestedMainAr,
    base.suggestedMainEn,
  ]
    .map(normalizeCategoryToken)
    .filter((t) => t.length >= 3);

  // Check exact / strong inclusion against existing hierarchy
  let bestOpt: SerializedCategoryOption | null = null;
  let bestScore = 0;

  const clinicalHay = normalizeCategoryToken(
    [
      clinicalHints.indications,
      clinicalHints.mechanismOfAction,
      clinicalHints.genericName,
      ...(clinicalHints.ingredients || []),
    ]
      .filter(Boolean)
      .join(' ')
  );

  for (const opt of serialized) {
    const nameArNorm = normalizeCategoryToken(opt.nameAr);
    const nameEnNorm = normalizeCategoryToken(opt.nameEn);
    let score = 0;

    for (let i = 0; i < candidatePhrases.length; i++) {
      const p = candidatePhrases[i];
      const specificityBoost = Math.max(0, 2 - Math.floor(i / 2)) * 5;
      if ((nameArNorm && nameArNorm === p) || (nameEnNorm && nameEnNorm === p)) {
        score += 40 + specificityBoost + opt.depth * 3;
      } else if (
        (nameArNorm && p.length >= 4 && (nameArNorm.includes(p) || p.includes(nameArNorm))) ||
        (nameEnNorm && p.length >= 4 && (nameEnNorm.includes(p) || p.includes(nameEnNorm)))
      ) {
        score += 22 + specificityBoost + opt.depth * 2;
      }
    }

    if (clinicalHay) {
      if (nameArNorm.length >= 4 && clinicalHay.includes(nameArNorm)) {
        score += 14 + opt.depth * 2;
      }
      if (nameEnNorm.length >= 4 && clinicalHay.includes(nameEnNorm)) {
        score += 14 + opt.depth * 2;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestOpt = opt;
    }
  }

  if (bestOpt && bestScore >= 22) {
    const path = getCategoryPath(bestOpt.id, categories);
    base.matchedCategoryId = bestOpt.id;
    base.matchedCategoryPath = path.map((p) => p.nameAr || p.nameEn).join(' ← ');
    if (!base.reason) {
      base.reason = `تمت مطابقة الدواء مع التصنيف الموجود "${base.matchedCategoryPath}".`;
    }
  }

  return base;
}

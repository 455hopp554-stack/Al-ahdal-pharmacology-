import type { Category } from '../types/pharmacology';
import { getCategoryPath } from './categoriesTree';
import { buildCategoryPathLabel } from './multiCategoryDrug';

export interface HighlightSegment {
  text: string;
  highlighted: boolean;
}

export interface CloneCategorySearchItem {
  categoryId: string;
  category: Category;
  /** Original Arabic/display path label (exact DB text, never mutated) */
  pathLabel: string;
  /** Leaf category Arabic name (exact DB text) */
  leafNameAr: string;
  /** Leaf category English name (exact DB text) */
  leafNameEn: string;
  /** Original English path label when any category in the path has nameEn */
  pathLabelEn: string;
  /** Original position in the flat tree list (preserves DB order on empty query / ties) */
  originalIndex: number;
  /** Precomputed normalized strings for fast zero-allocation live filtering */
  normPathLabel: string;
  normLeafAr: string;
  normLeafEn: string;
  normPathEn: string;
  normCombined: string;
}

export interface RankedCloneCategoryItem {
  item: CloneCategorySearchItem;
  score: number;
  pathSegments: HighlightSegment[];
  enPathSegments: HighlightSegment[];
}

const ARABIC_DIACRITIC_RE = /[\u064B-\u065F\u0670\u06D6-\u06ED]/;
const TATWEEL_CHAR = '\u0640';

/**
 * Normalizes a single character for tolerant Arabic + English matching.
 * Returns null for diacritics/tatweel that should be ignored in matching.
 */
function normalizeChar(ch: string): string | null {
  if (ch === TATWEEL_CHAR || ARABIC_DIACRITIC_RE.test(ch)) {
    return null;
  }
  switch (ch) {
    case 'أ':
    case 'إ':
    case 'آ':
    case 'ٱ':
      return 'ا';
    case 'ى':
      return 'ي';
    case 'ة':
      return 'ه';
    case 'ؤ':
      return 'و';
    case 'ئ':
      return 'ي';
    default:
      return ch.toLowerCase();
  }
}

/**
 * Normalizes text for Arabic/English tolerant search (hamza/alif, yaa/alif maqsura,
 * taa marbuta/haa, diacritics, tatweel, whitespace, case).
 */
export function normalizeCategorySearchText(input: string): string {
  if (!input) return '';
  let out = '';
  let prevSpace = true;
  for (let i = 0; i < input.length; i++) {
    const raw = input[i];
    if (/\s/.test(raw)) {
      if (!prevSpace) {
        out += ' ';
        prevSpace = true;
      }
      continue;
    }
    const norm = normalizeChar(raw);
    if (norm !== null) {
      out += norm;
      prevSpace = false;
    }
  }
  return out.trim();
}

/**
 * Builds a normalized string together with exact [start, end) character indices
 * mapping back into the original un-normalized text so highlighting preserves
 * original Arabic letters, hamzas, taa marbuta, and diacritics.
 */
function buildNormalizedIndexMap(original: string): {
  norm: string;
  starts: number[];
  ends: number[];
} {
  let norm = '';
  const starts: number[] = [];
  const ends: number[] = [];

  for (let i = 0; i < original.length; i++) {
    const ch = original[i];
    const mapped = normalizeChar(ch);
    if (mapped === null) {
      // Extend the end of the previous kept character so trailing tashkeel stays inside highlight
      if (ends.length > 0 && ch !== TATWEEL_CHAR) {
        ends[ends.length - 1] = i + 1;
      }
      continue;
    }
    for (let k = 0; k < mapped.length; k++) {
      norm += mapped[k];
      starts.push(i);
      ends.push(i + 1);
    }
  }

  return { norm, starts, ends };
}

/**
 * Splits a search query into unique normalized non-empty tokens.
 */
export function tokenizeCategoryQuery(query: string): string[] {
  const normalized = normalizeCategorySearchText(query);
  if (!normalized) return [];
  const parts = normalized.split(' ').filter(Boolean);
  return Array.from(new Set(parts));
}

/**
 * Produces merged highlight segments for `original` matching ALL occurrences of
 * the given normalized query tokens. Safe for direct React rendering (no HTML injection).
 */
export function buildHighlightSegments(
  original: string,
  tokens: string[]
): HighlightSegment[] {
  if (!original) return [];
  if (tokens.length === 0) return [{ text: original, highlighted: false }];

  const { norm, starts, ends } = buildNormalizedIndexMap(original);
  if (!norm) return [{ text: original, highlighted: false }];

  const ranges: Array<[number, number]> = [];
  for (const token of tokens) {
    if (!token) continue;
    let from = 0;
    while (from <= norm.length - token.length) {
      const idx = norm.indexOf(token, from);
      if (idx === -1) break;
      const origStart = starts[idx];
      const origEnd = ends[idx + token.length - 1];
      if (origEnd > origStart) {
        ranges.push([origStart, origEnd]);
      }
      from = idx + Math.max(1, token.length);
    }
  }

  if (ranges.length === 0) {
    return [{ text: original, highlighted: false }];
  }

  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [ranges[0]];
  for (let i = 1; i < ranges.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = ranges[i];
    if (curr[0] <= prev[1]) {
      prev[1] = Math.max(prev[1], curr[1]);
    } else {
      merged.push([curr[0], curr[1]]);
    }
  }

  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) {
      segments.push({ text: original.slice(cursor, start), highlighted: false });
    }
    segments.push({ text: original.slice(start, end), highlighted: true });
    cursor = end;
  }
  if (cursor < original.length) {
    segments.push({ text: original.slice(cursor), highlighted: false });
  }
  return segments;
}

/**
 * Precomputes searchable category entries once per category list change
 * so live typing performs pure in-memory scans with zero DB calls.
 */
export function buildCloneCategorySearchItems(
  availableCategories: Array<{ category: Category }>,
  allCategories: Category[]
): CloneCategorySearchItem[] {
  return availableCategories.map(({ category }, originalIndex) => {
    const path = getCategoryPath(category.id, allCategories);
    const pathLabel = buildCategoryPathLabel(category.id, allCategories);
    const hasAnyEn = path.some((c) => Boolean((c.nameEn || '').trim()));
    const pathLabelEn = hasAnyEn
      ? path
          .map((c) => (c.nameEn || c.nameAr || '').trim())
          .filter(Boolean)
          .join(' – ')
      : '';
    const leafNameAr = (category.nameAr || '').trim();
    const leafNameEn = (category.nameEn || '').trim();

    const normPathLabel = normalizeCategorySearchText(pathLabel);
    const normLeafAr = normalizeCategorySearchText(leafNameAr);
    const normLeafEn = normalizeCategorySearchText(leafNameEn);
    const normPathEn = normalizeCategorySearchText(pathLabelEn);
    const normCombined = [normPathLabel, normPathEn].filter(Boolean).join(' ');

    return {
      categoryId: category.id,
      category,
      pathLabel,
      leafNameAr,
      leafNameEn,
      pathLabelEn,
      originalIndex,
      normPathLabel,
      normLeafAr,
      normLeafEn,
      normPathEn,
      normCombined,
    };
  });
}

function scoreFieldMatch(normField: string, token: string, weight: number): number {
  if (!normField) return 0;
  if (normField === token) return weight * 4;
  if (normField.startsWith(token)) return weight * 3;
  const words = normField.split(/[\s–—\-/()]+/).filter(Boolean);
  for (const w of words) {
    if (w === token) return weight * 3.5;
    if (w.startsWith(token)) return weight * 2.5;
  }
  if (normField.includes(token)) return weight;
  return 0;
}

/**
 * Filters and ranks category items by relevance.
 * - Empty query preserves exact original DB order with no highlight segments.
 * - Non-empty query matches ALL tokens across Arabic and English labels,
 *   places the closest matches first, and returns exact yellow-highlight segments.
 */
export function filterAndRankCloneCategories(
  items: CloneCategorySearchItem[],
  query: string
): RankedCloneCategoryItem[] {
  const normalizedQuery = normalizeCategorySearchText(query);
  if (!normalizedQuery) {
    return items.map((item) => ({
      item,
      score: 0,
      pathSegments: [{ text: item.pathLabel, highlighted: false }],
      enPathSegments: item.pathLabelEn
        ? [{ text: item.pathLabelEn, highlighted: false }]
        : [],
    }));
  }

  const tokens = tokenizeCategoryQuery(query);
  const matches: RankedCloneCategoryItem[] = [];

  for (const item of items) {
    // Every query token must match somewhere in the Arabic or English category path
    let allTokensMatch = true;
    for (const token of tokens) {
      if (!item.normCombined.includes(token)) {
        allTokensMatch = false;
        break;
      }
    }
    if (!allTokensMatch) continue;

    let score = 0;

    // Whole-query proximity boost
    if (item.normLeafAr === normalizedQuery || item.normLeafEn === normalizedQuery) {
      score += 1000;
    } else if (
      item.normPathLabel === normalizedQuery ||
      item.normPathEn === normalizedQuery
    ) {
      score += 900;
    } else if (
      item.normLeafAr.startsWith(normalizedQuery) ||
      item.normLeafEn.startsWith(normalizedQuery)
    ) {
      score += 700;
    } else if (
      scoreFieldMatch(item.normLeafAr, normalizedQuery, 100) >= 250 ||
      scoreFieldMatch(item.normLeafEn, normalizedQuery, 100) >= 250
    ) {
      score += 550;
    } else if (
      item.normLeafAr.includes(normalizedQuery) ||
      item.normLeafEn.includes(normalizedQuery)
    ) {
      score += 450;
    } else if (
      item.normPathLabel.startsWith(normalizedQuery) ||
      item.normPathEn.startsWith(normalizedQuery)
    ) {
      score += 350;
    } else if (
      item.normPathLabel.includes(normalizedQuery) ||
      item.normPathEn.includes(normalizedQuery)
    ) {
      score += 250;
    }

    // Per-token scoring for multi-word queries
    for (const token of tokens) {
      score += Math.max(
        scoreFieldMatch(item.normLeafAr, token, 35),
        scoreFieldMatch(item.normLeafEn, token, 35),
        scoreFieldMatch(item.normPathLabel, token, 18),
        scoreFieldMatch(item.normPathEn, token, 18)
      );
    }

    // Gentle tie-breaker favoring shorter leaf names
    const leafLen = (item.normLeafAr || item.normLeafEn || item.normPathLabel).length;
    score -= Math.min(20, leafLen * 0.15);

    matches.push({
      item,
      score,
      pathSegments: buildHighlightSegments(item.pathLabel, tokens),
      enPathSegments: item.pathLabelEn
        ? buildHighlightSegments(item.pathLabelEn, tokens)
        : [],
    });
  }

  matches.sort((a, b) => {
    if (Math.abs(b.score - a.score) > 0.001) {
      return b.score - a.score;
    }
    return a.item.originalIndex - b.item.originalIndex;
  });

  return matches;
}

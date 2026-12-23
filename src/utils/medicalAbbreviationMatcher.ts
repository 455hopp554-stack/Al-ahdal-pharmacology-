import type {
  MedicalAbbreviationAiExtractedItem,
  MedicalAbbreviationRecord,
} from '../types/pharmacology';
import {
  buildHighlightSegments,
  normalizeCategorySearchText,
  tokenizeCategoryQuery,
  type HighlightSegment,
} from './cloneCategorySearch';

export function normalizeAbbreviationText(input: string): string {
  return normalizeCategorySearchText(input || '');
}

/**
 * Strips punctuation dots/spaces strictly for abbreviation identity keys
 * (e.g. "B.P." and "BP" normalize to "bp").
 */
export function normalizeAbbreviationCode(input: string): string {
  return normalizeAbbreviationText(input)
    .replace(/[.\-_/\\()[\]]+/g, '')
    .replace(/\s+/g, '')
    .trim();
}

/**
 * Builds a deduplication key combining BOTH abbreviation AND meaning.
 * This ensures an abbreviation repeated with a DIFFERENT medical meaning
 * (e.g. MS -> Multiple Sclerosis vs. MS -> Morphine Sulfate) is NEVER blocked or deleted!
 */
export function buildAbbreviationPairKey(params: {
  abbrEn: string;
  abbrAr?: string;
  meaningEn: string;
  meaningAr?: string;
}): string {
  const codePart =
    normalizeAbbreviationCode(params.abbrEn) || normalizeAbbreviationText(params.abbrAr || '');
  const meaningPart =
    normalizeAbbreviationText(params.meaningEn) || normalizeAbbreviationText(params.meaningAr || '');
  return `${codePart}||${meaningPart}`;
}

/**
 * Finds an existing duplicate record ONLY when BOTH the abbreviation AND its meaning match.
 */
export function findDuplicateAbbreviationRecord(
  existing: MedicalAbbreviationRecord[],
  candidate: {
    abbrEn: string;
    abbrAr?: string;
    meaningEn: string;
    meaningAr?: string;
  },
  excludeId?: string
): MedicalAbbreviationRecord | null {
  const targetKey = buildAbbreviationPairKey(candidate);
  const candCode = normalizeAbbreviationCode(candidate.abbrEn);
  const candMeaningEn = normalizeAbbreviationText(candidate.meaningEn);
  const candMeaningAr = normalizeAbbreviationText(candidate.meaningAr || '');

  if (!candCode && !normalizeAbbreviationText(candidate.abbrAr || '')) return null;

  for (const rec of existing) {
    if (excludeId && rec.id === excludeId) continue;
    if (rec.pairKey === targetKey) return rec;
    const recCode = normalizeAbbreviationCode(rec.abbrEn);
    const recMeaningEn = normalizeAbbreviationText(rec.meaningEn);
    const recMeaningAr = normalizeAbbreviationText(rec.meaningAr || '');
    if (
      candCode &&
      recCode === candCode &&
      ((candMeaningEn && recMeaningEn === candMeaningEn) ||
        (!candMeaningEn && !recMeaningEn && candMeaningAr && recMeaningAr === candMeaningAr))
    ) {
      return rec;
    }
  }
  return null;
}

export interface MedicalAbbreviationSearchResult {
  record: MedicalAbbreviationRecord;
  abbrEnSegments: HighlightSegment[];
  abbrArSegments: HighlightSegment[];
  meaningEnSegments: HighlightSegment[];
  meaningArSegments: HighlightSegment[];
  score: number;
}

/**
 * Live search across abbrEn, abbrAr, meaningEn, and meaningAr starting from the very first letter.
 * Returns yellow-highlight segments matching partial words in all four fields.
 */
export function searchMedicalAbbreviations(
  records: MedicalAbbreviationRecord[],
  query: string
): MedicalAbbreviationSearchResult[] {
  const normQ = normalizeAbbreviationText(query);
  const tokens = tokenizeCategoryQuery(query);

  if (!normQ || tokens.length === 0) {
    return records.map((record) => ({
      record,
      abbrEnSegments: [{ text: record.abbrEn, highlighted: false }],
      abbrArSegments: record.abbrAr ? [{ text: record.abbrAr, highlighted: false }] : [],
      meaningEnSegments: [{ text: record.meaningEn, highlighted: false }],
      meaningArSegments: record.meaningAr ? [{ text: record.meaningAr, highlighted: false }] : [],
      score: 0,
    }));
  }

  const out: MedicalAbbreviationSearchResult[] = [];
  for (const record of records) {
    const nEn = normalizeAbbreviationText(record.abbrEn);
    const nAr = normalizeAbbreviationText(record.abbrAr || '');
    const mEn = normalizeAbbreviationText(record.meaningEn);
    const mAr = normalizeAbbreviationText(record.meaningAr || '');
    const combined = [nEn, nAr, mEn, mAr].filter(Boolean).join(' ');

    if (!tokens.every((t) => combined.includes(t))) continue;

    let score = 0;
    if (nEn === normQ || nAr === normQ) score += 1000;
    else if (nEn.startsWith(normQ) || nAr.startsWith(normQ)) score += 750;
    else if (mEn.startsWith(normQ) || mAr.startsWith(normQ)) score += 600;
    else if (nEn.includes(normQ) || nAr.includes(normQ)) score += 450;
    else score += 250;

    out.push({
      record,
      abbrEnSegments: buildHighlightSegments(record.abbrEn, tokens),
      abbrArSegments: record.abbrAr ? buildHighlightSegments(record.abbrAr, tokens) : [],
      meaningEnSegments: buildHighlightSegments(record.meaningEn, tokens),
      meaningArSegments: record.meaningAr ? buildHighlightSegments(record.meaningAr, tokens) : [],
      score,
    });
  }

  out.sort((a, b) => {
    if (Math.abs(b.score - a.score) > 0.001) return b.score - a.score;
    return (a.record.abbrEn || '').localeCompare(b.record.abbrEn || '');
  });

  return out;
}

/**
 * Pure client-side sanitizer mirroring server/medicalAbbreviationsAi.ts.
 * Preserves duplicate abbreviations whenever their medical meanings differ!
 */
export function sanitizeExtractedAbbreviationItems(
  rawItems: unknown
): MedicalAbbreviationAiExtractedItem[] {
  if (!Array.isArray(rawItems)) return [];
  const out: MedicalAbbreviationAiExtractedItem[] = [];
  const seenKeys = new Set<string>();

  for (const raw of rawItems.slice(0, 150)) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const abbrEn = typeof obj.abbrEn === 'string' ? obj.abbrEn.trim().slice(0, 80) : '';
    const abbrAr = typeof obj.abbrAr === 'string' ? obj.abbrAr.trim().slice(0, 80) : '';
    const meaningEn = typeof obj.meaningEn === 'string' ? obj.meaningEn.trim().slice(0, 300) : '';
    const meaningAr = typeof obj.meaningAr === 'string' ? obj.meaningAr.trim().slice(0, 320) : '';
    const sourceExcerpt =
      typeof obj.sourceExcerpt === 'string' ? obj.sourceExcerpt.trim().slice(0, 400) : '';
    const rawReason =
      typeof obj.reviewReason === 'string' ? obj.reviewReason.trim().slice(0, 300) : '';

    if (!abbrEn && !abbrAr && !meaningEn && !meaningAr) continue;

    const dedupeKey = buildAbbreviationPairKey({ abbrEn, abbrAr, meaningEn, meaningAr });
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const confidence: 'high' | 'medium' | 'low' =
      obj.confidence === 'high' || obj.confidence === 'medium' || obj.confidence === 'low'
        ? obj.confidence
        : 'low';

    let needsReview = Boolean(obj.needsReview) || confidence !== 'high';
    const reasons: string[] = [];
    if (rawReason) reasons.push(rawReason);

    if (!abbrEn && !abbrAr) {
      needsReview = true;
      reasons.push('الاختصار غير واضح في المصدر ويحتاج مراجعة.');
    }
    if (!meaningEn && !meaningAr) {
      needsReview = true;
      reasons.push('المعنى الكامل غير واضح في المصدر — لم يتم التخمين ويجب المراجعة.');
    }
    if (!meaningAr && meaningEn) {
      needsReview = true;
      if (!reasons.some((r) => r.includes('ترجمة'))) {
        reasons.push('يُرجى إضافة أو مراجعة الترجمة العربية للمعنى.');
      }
    }

    out.push({
      abbrEn,
      abbrAr,
      meaningEn,
      meaningAr,
      confidence,
      needsReview,
      reviewReason: Array.from(new Set(reasons)).join(' • '),
      sourceExcerpt,
    });
  }

  return out;
}

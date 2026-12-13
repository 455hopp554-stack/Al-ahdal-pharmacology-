import type { Drug, DrugFull } from '../types/pharmacology';
import { barcodesMatch, parseGS1Barcode } from './gs1Parser';

export type DuplicateMatchLevel = 'exact-barcode' | 'exact-identity' | 'probable-name';

export interface DuplicateDrugMatch<T extends Drug = DrugFull> {
  drug: T;
  level: DuplicateMatchLevel;
  reason: string;
  score: number;
}

export interface DuplicateDrugCandidate {
  id?: string;
  barcode?: string;
  barcodes?: Array<{ code: string }>;
  brandName?: string;
  genericName?: string;
  strength?: string;
  dosageForm?: string;
  manufacturer?: string;
}

const DOSAGE_FORM_SYNONYMS: Array<[string, string[]]> = [
  ['tablet', ['tablet', 'tablets', 'tab', 'tabs', 'film coated tablet', 'coated tablet', 'اقراص', 'قرص', 'حبوب', 'حبه', 'اقراص مغلفه', 'قرص مغلف', 'اقراص ممتده المفعول']],
  ['capsule', ['capsule', 'capsules', 'cap', 'caps', 'كبسوله', 'كبسولات']],
  ['syrup', ['syrup', 'شراب']],
  ['suspension', ['suspension', 'oral suspension', 'معلق', 'شراب معلق']],
  ['drops', ['drops', 'drop', 'eye drops', 'ear drops', 'nasal drops', 'قطره', 'قطرات', 'نقط']],
  ['injection', ['injection', 'ampoule', 'ampoules', 'vial', 'vials', 'iv', 'im', 'حقنه', 'حقن', 'امبول', 'امبوله', 'فيال']],
  ['cream', ['cream', 'كريم']],
  ['ointment', ['ointment', 'مرهم']],
  ['gel', ['gel', 'جل']],
  ['spray', ['spray', 'nasal spray', 'بخاخ', 'بخاخه']],
  ['suppository', ['suppository', 'suppositories', 'تحاميل', 'تحميله', 'لبوس', 'قمع']],
  ['inhaler', ['inhaler', 'بخاخ استنشاق', 'استنشاق']],
  ['powder', ['powder', 'sachet', 'sachets', 'بودره', 'مسحوق', 'اكيا', 'اكياس', 'كيس']],
  ['solution', ['solution', 'محلول']],
];

const DOSAGE_FORM_MAP = new Map<string, string>();
for (const [canonical, aliases] of DOSAGE_FORM_SYNONYMS) {
  for (const alias of aliases) {
    DOSAGE_FORM_MAP.set(alias, canonical);
  }
}

export function normalizeComparableText(value?: string | null): string {
  if (!value) return '';
  return value
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s.+/-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeStrengthToken(value?: string | null): string {
  const norm = normalizeComparableText(value);
  if (!norm) return '';
  return norm
    .replace(/\s+/g, '')
    .replace(/ملغ|مجم/g, 'mg')
    .replace(/ميكروغرام|مكجم/g, 'mcg')
    .replace(/غرام|جم/g, 'g')
    .replace(/مل/g, 'ml');
}

export function normalizeDosageFormToken(value?: string | null): string {
  const norm = normalizeComparableText(value);
  if (!norm) return '';
  const direct = DOSAGE_FORM_MAP.get(norm);
  if (direct) return direct;
  for (const [canonical, aliases] of DOSAGE_FORM_SYNONYMS) {
    if (aliases.some((alias) => norm.includes(alias))) {
      return canonical;
    }
  }
  return norm;
}

export function buildCompactBrandStrengthKey(
  brandName?: string | null,
  strength?: string | null
): string {
  const brand = normalizeComparableText(brandName).replace(/[\s\-_/]+/g, '');
  const str = normalizeStrengthToken(strength).replace(/[\s\-_/]+/g, '');
  if (!brand) return '';
  if (!str) return brand;
  return brand.includes(str) ? brand : `${brand}${str}`;
}

function normalizeGenericComparable(value?: string | null): string {
  return normalizeComparableText(value)
    .replace(/\s*\+\s*/g, '+')
    .replace(/\s*\/\s*/g, '+');
}

export function findDuplicateDrugMatch<T extends Drug & { barcodes?: Array<{ code: string }> }>(
  candidate: DuplicateDrugCandidate,
  existingDrugs: T[],
  excludeDrugId?: string
): DuplicateDrugMatch<T> | null {
  const effectiveExclude = excludeDrugId || candidate.id;

  // 1. Exact barcode match across primary and all secondary/legacy barcodes (strongest deterministic identity)
  const candidateCodes: string[] = [];
  if (candidate.barcode?.trim()) candidateCodes.push(candidate.barcode.trim());
  if (Array.isArray(candidate.barcodes)) {
    for (const b of candidate.barcodes) {
      if (b?.code?.trim()) candidateCodes.push(b.code.trim());
    }
  }
  for (const rawCode of candidateCodes) {
    const parsedBarcode = parseGS1Barcode(rawCode);
    if (!parsedBarcode.primaryCode) continue;
    const byBarcode = existingDrugs.find(
      (d) =>
        d.id !== effectiveExclude &&
        ((d.barcode && barcodesMatch(d.barcode, parsedBarcode)) ||
          (Array.isArray(d.barcodes) && d.barcodes.some((b) => b.code && barcodesMatch(b.code, parsedBarcode))))
    );
    if (byBarcode) {
      return {
        drug: byBarcode,
        level: 'exact-barcode',
        reason: `رقم الباركود (${parsedBarcode.primaryCode}) مطابق لدواء مسجل مسبقاً`,
        score: 100,
      };
    }
  }

  const candBrand = normalizeComparableText(candidate.brandName);
  const candGeneric = normalizeGenericComparable(candidate.genericName);
  const candStrength = normalizeStrengthToken(candidate.strength);
  const candForm = normalizeDosageFormToken(candidate.dosageForm);
  const candBrandStrength = buildCompactBrandStrengthKey(candidate.brandName, candidate.strength);

  if (!candBrand && !candGeneric) {
    return null;
  }

  let bestMatch: DuplicateDrugMatch<T> | null = null;

  for (const d of existingDrugs) {
    if (d.id === effectiveExclude) continue;

    const dBrand = normalizeComparableText(d.brandName);
    const dGeneric = normalizeGenericComparable(d.genericName);
    const dStrength = normalizeStrengthToken(d.strength);
    const dForm = normalizeDosageFormToken(d.dosageForm);
    const dBrandStrength = buildCompactBrandStrengthKey(d.brandName, d.strength);

    // Check dosage form conflict: tablet vs syrup are separate presentations
    const formConflict = Boolean(candForm && dForm && candForm !== dForm);
    if (formConflict) continue;

    // Check explicit strength conflict when both have strengths
    const brandPlusStrengthExact = Boolean(
      candBrandStrength &&
        dBrandStrength &&
        candBrandStrength === dBrandStrength &&
        candBrand &&
        dBrand
    );
    const strengthConflict = Boolean(
      candStrength && dStrength && candStrength !== dStrength && !brandPlusStrengthExact
    );
    if (strengthConflict) continue;

    const brandExact = Boolean(candBrand && dBrand && candBrand === dBrand);
    const genericExact = Boolean(candGeneric && dGeneric && candGeneric === dGeneric);
    const strengthExact = Boolean(candStrength && dStrength && candStrength === dStrength);
    const bothMissingStrength = !candStrength && !dStrength;
    const formExact = Boolean(candForm && dForm && candForm === dForm);

    if (brandPlusStrengthExact && (genericExact || !candGeneric || !dGeneric)) {
      const candidateMatch: DuplicateDrugMatch<T> = {
        drug: d,
        level: 'exact-identity',
        reason: formExact
          ? 'تطابق تام في الاسم التجاري والتركيز والشكل الدوائي مع دواء مسجل مسبقاً'
          : 'تطابق في الاسم التجاري والتركيز مع دواء مسجل مسبقاً',
        score: formExact ? 98 : 95,
      };
      if (!bestMatch || candidateMatch.score > bestMatch.score) {
        bestMatch = candidateMatch;
      }
      continue;
    }

    if (brandExact && (strengthExact || bothMissingStrength) && (genericExact || !candGeneric || !dGeneric)) {
      const candidateMatch: DuplicateDrugMatch<T> = {
        drug: d,
        level: 'exact-identity',
        reason: strengthExact
          ? 'تطابق الاسم التجاري والتركيز مع دواء مسجل مسبقاً'
          : 'تطابق الاسم التجاري والعلمي مع دواء مسجل مسبقاً',
        score: genericExact && strengthExact ? 97 : 92,
      };
      if (!bestMatch || candidateMatch.score > bestMatch.score) {
        bestMatch = candidateMatch;
      }
      continue;
    }

    if (brandExact && (Boolean(candStrength) !== Boolean(dStrength))) {
      const candidateMatch: DuplicateDrugMatch<T> = {
        drug: d,
        level: 'probable-name',
        reason: 'الاسم التجاري مسجل مسبقاً — يرجى التحقق من التركيز لتفادي التكرار',
        score: 82,
      };
      if (!bestMatch || candidateMatch.score > bestMatch.score) {
        bestMatch = candidateMatch;
      }
      continue;
    }

    // If user hasn't typed a distinct brandName yet (or brand names match), match by generic + strength
    if ((!candBrand || !dBrand || brandExact) && genericExact && (strengthExact || (formExact && bothMissingStrength))) {
      const candidateMatch: DuplicateDrugMatch<T> = {
        drug: d,
        level: !candBrand && !dBrand && strengthExact ? 'exact-identity' : 'probable-name',
        reason: 'المادة العلمية والتركيز مسجلان مسبقاً في الموسوعة',
        score: !candBrand && !dBrand ? 90 : 78,
      };
      if (!bestMatch || candidateMatch.score > bestMatch.score) {
        bestMatch = candidateMatch;
      }
    }
  }

  return bestMatch;
}

export interface DuplicateDrugGroup {
  key: string;
  primary: DrugFull;
  duplicates: DrugFull[];
  reason: string;
}

function scoreDrugCompleteness(drug: DrugFull): number {
  let score = 0;
  const textFields: Array<keyof DrugFull> = [
    'brandName',
    'genericName',
    'barcode',
    'strength',
    'dosageForm',
    'dosage',
    'indications',
    'mechanismOfAction',
    'contraindications',
    'sideEffects',
    'manufacturer',
    'categoryId',
    'adultDose',
    'warningsAndPrecautions',
  ];
  for (const k of textFields) {
    const val = drug[k];
    if (typeof val === 'string' && val.trim()) score += 2;
  }
  score += drug.images.length * 4;
  score += drug.ingredients.length * 2;
  score += drug.interactions.length;
  return score;
}

export function findExistingDuplicateDrugGroups(drugs: DrugFull[]): DuplicateDrugGroup[] {
  const groups: DuplicateDrugGroup[] = [];
  const consumed = new Set<string>();

  for (let i = 0; i < drugs.length; i++) {
    const base = drugs[i];
    if (consumed.has(base.id)) continue;

    const cluster: DrugFull[] = [base];
    let clusterReason = '';

    for (let j = i + 1; j < drugs.length; j++) {
      const other = drugs[j];
      if (consumed.has(other.id)) continue;

      const match = findDuplicateDrugMatch(
        {
          barcode: other.barcode,
          barcodes: other.barcodes,
          brandName: other.brandName,
          genericName: other.genericName,
          strength: other.strength,
          dosageForm: other.dosageForm,
          manufacturer: other.manufacturer,
        },
        [base]
      );

      if (match && (match.level === 'exact-barcode' || match.level === 'exact-identity')) {
        cluster.push(other);
        if (!clusterReason) clusterReason = match.reason;
      }
    }

    if (cluster.length > 1) {
      // Keep the most complete (and on tie, oldest createdAt) as primary
      const sorted = [...cluster].sort((a, b) => {
        const scoreDiff = scoreDrugCompleteness(b) - scoreDrugCompleteness(a);
        if (scoreDiff !== 0) return scoreDiff;
        return (a.createdAt || '').localeCompare(b.createdAt || '');
      });
      for (const item of sorted) {
        consumed.add(item.id);
      }
      groups.push({
        key: sorted[0].id,
        primary: sorted[0],
        duplicates: sorted.slice(1),
        reason: clusterReason || 'سجل مكرر لنفس الدواء',
      });
    }
  }

  return groups;
}

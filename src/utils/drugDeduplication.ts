import type { Drug, DrugFull } from '../types/pharmacology';
import {
  evaluateDrugConflict,
  extractBarcodeVariants,
  extractCanonicalIngredients,
  getCandidateBarcodes,
  normalizeBaseText,
  normalizeBrandName,
  normalizeDosageForm,
  normalizeStrength,
  type ConflictDrugInput,
  type ConflictTierStatus,
  type DrugConflictEvaluationResult,
  type PharmacologicalRelation,
} from '../../shared/drugConflictEngine';

export {
  evaluateDrugConflict,
  RELATION_LABELS_AR,
  normalizeBaseText,
  normalizeBrandName,
  normalizeDosageForm,
  normalizeRoute,
  normalizeStrength,
  compareStrengths,
  compareBrands,
  extractCanonicalIngredients,
  compareIngredientCompositions,
  extractBarcodeVariants,
  getCandidateBarcodes,
  barcodesOverlap,
  type ConflictTierStatus,
  type PharmacologicalRelation,
  type ConflictCandidateIngredient,
  type ConflictDrugInput,
  type ConflictComparisonRow,
  type PackagingImageMatchAdvisory,
  type EvaluatedMatchItem,
  type DrugConflictEvaluationResult,
} from '../../shared/drugConflictEngine';

export type DuplicateMatchLevel = 'exact-barcode' | 'exact-identity' | 'probable-name';

export interface DuplicateDrugMatch<T extends Drug = DrugFull> {
  drug: T;
  level: DuplicateMatchLevel;
  reason: string;
  score: number;
  tier?: ConflictTierStatus;
  relation?: PharmacologicalRelation;
  evaluation?: DrugConflictEvaluationResult<T>;
}

export interface DuplicateDrugCandidate extends ConflictDrugInput {
  id?: string;
  barcode?: string;
  barcodes?: Array<{ code: string }>;
  brandName?: string;
  genericName?: string;
  strength?: string;
  dosageForm?: string;
  administration?: string;
  manufacturer?: string;
  fullComposition?: string;
}

export function normalizeComparableText(value?: string | null): string {
  return normalizeBaseText(value);
}

export function normalizeStrengthToken(value?: string | null): string {
  return normalizeStrength(value).signature;
}

export function normalizeDosageFormToken(value?: string | null): string {
  return normalizeDosageForm(value).canonical;
}

export function buildCompactBrandStrengthKey(
  brandName?: string | null,
  strength?: string | null
): string {
  const brand = normalizeBrandName(brandName, strength).strippedStrength.replace(/[\s\-_/]+/g, '');
  const str = normalizeStrength(strength).signature.replace(/[\s\-_/+]+/g, '');
  if (!brand) return '';
  if (!str) return brand;
  return brand.includes(str) ? brand : `${brand}${str}`;
}

export function findDuplicateDrugMatch<
  T extends Drug & {
    barcodes?: Array<{ code: string }>;
    ingredients?: Array<{ name: string; strength: string }>;
  },
>(
  candidate: DuplicateDrugCandidate,
  existingDrugs: T[],
  excludeDrugId?: string
): DuplicateDrugMatch<T> | null {
  const evaluation = evaluateDrugConflict<T>(candidate, existingDrugs, {
    excludeDrugId,
  });

  if (evaluation.status === 'confirmed_duplicate' && evaluation.matchedDrug) {
    return {
      drug: evaluation.matchedDrug,
      level: evaluation.relation === 'barcode_conflict' ? 'exact-barcode' : 'exact-identity',
      reason: evaluation.reasonAr,
      score: evaluation.matchScore,
      tier: evaluation.status,
      relation: evaluation.relation,
      evaluation,
    };
  }

  if (evaluation.status === 'needs_review' && evaluation.matchedDrug) {
    return {
      drug: evaluation.matchedDrug,
      level: 'probable-name',
      reason: evaluation.reasonAr,
      score: evaluation.matchScore,
      tier: evaluation.status,
      relation: evaluation.relation,
      evaluation,
    };
  }

  return null;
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
    'administration',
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
  score += (drug.images || []).length * 4;
  score += (drug.ingredients || []).length * 2;
  score += (drug.interactions || []).length;
  return score;
}

export function findExistingDuplicateDrugGroups(
  drugs: DrugFull[],
  options: { includeCrossCategory?: boolean } = {}
): DuplicateDrugGroup[] {
  if (drugs.length < 2) return [];
  const includeCrossCategory = Boolean(options.includeCrossCategory);

  // Build lossless candidate buckets matching every condition that can ever produce `confirmed_duplicate`:
  // (1) overlapping barcode variants, (2) identical canonical active ingredient set,
  // (3) identical un-ingrediented brand keys.
  const buckets = new Map<string, number[]>();
  const drugKeys: string[][] = new Array(drugs.length);

  const addBucket = (key: string, idx: number, list: string[]) => {
    list.push(key);
    let arr = buckets.get(key);
    if (!arr) {
      arr = [idx];
      buckets.set(key, arr);
    } else {
      arr.push(idx);
    }
  };

  for (let i = 0; i < drugs.length; i++) {
    const d = drugs[i];
    const keys: string[] = [];

    for (const bc of getCandidateBarcodes(d)) {
      for (const variant of extractBarcodeVariants(bc)) {
        addBucket(`bc:${variant}`, i, keys);
      }
    }

    const ings = extractCanonicalIngredients(d);
    if (ings.length > 0) {
      addBucket(`ing:${ings.join('\0')}`, i, keys);
    } else {
      const brand = normalizeBrandName(d.brandName, d.strength);
      if (brand.base) addBucket(`br_b:${brand.base}`, i, keys);
      if (brand.canonicalSynonym) addBucket(`br_s:${brand.canonicalSynonym}`, i, keys);
      if (brand.strippedStrength) addBucket(`br_t:${brand.strippedStrength}`, i, keys);
      if (brand.phonetic) addBucket(`br_p:${brand.phonetic}`, i, keys);
    }

    drugKeys[i] = keys;
  }

  const groups: DuplicateDrugGroup[] = [];
  const consumed = new Set<string>();

  for (let i = 0; i < drugs.length; i++) {
    const base = drugs[i];
    if (consumed.has(base.id)) continue;

    // Collect unique candidate indices j > i sharing at least one index key
    const candidateIdxSet = new Set<number>();
    for (const key of drugKeys[i]) {
      const bucket = buckets.get(key);
      if (!bucket || bucket.length < 2) continue;
      for (const j of bucket) {
        if (j > i && !consumed.has(drugs[j].id)) {
          candidateIdxSet.add(j);
        }
      }
    }

    if (candidateIdxSet.size === 0) continue;

    const sortedCandidateIndices = Array.from(candidateIdxSet).sort((a, b) => a - b);
    const cluster: DrugFull[] = [base];
    let clusterReason = '';

    for (const j of sortedCandidateIndices) {
      const other = drugs[j];
      if (consumed.has(other.id)) continue;

      if (!includeCrossCategory) {
        // Legacy default: only flag duplicates inside the same category
        const baseCat = base.categoryId || null;
        const otherCat = other.categoryId || null;
        if (baseCat !== otherCat) continue;
      }

      const evaluation = evaluateDrugConflict(other, [base]);
      if (evaluation.status === 'confirmed_duplicate') {
        cluster.push(other);
        if (!clusterReason) clusterReason = evaluation.reasonAr;
      }
    }

    if (cluster.length > 1) {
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

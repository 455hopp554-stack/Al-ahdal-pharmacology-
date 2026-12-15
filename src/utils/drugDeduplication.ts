import type { Drug, DrugFull } from '../types/pharmacology';
import {
  evaluateDrugConflict,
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

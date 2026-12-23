import type {
  AntidoteAiExtractedItem,
  AntidoteRecord,
  Category,
  DrugFull,
} from '../types/pharmacology';
import {
  buildHighlightSegments,
  normalizeCategorySearchText,
  tokenizeCategoryQuery,
  type HighlightSegment,
} from './cloneCategorySearch';
import { buildCategoryPathLabel } from './multiCategoryDrug';

/**
 * Normalizes Arabic & English drug/antidote labels for tolerant comparison
 * without mutating the original displayed names.
 */
export function normalizeAntidoteText(input: string): string {
  return normalizeCategorySearchText(input || '');
}

/**
 * Strips common dosage/formulation suffixes ONLY for matching pending names
 * against catalog entries (e.g. "Paracetamol 500 mg tablets" -> "paracetamol").
 */
export function normalizeDrugNameForMatching(input: string): string {
  const base = normalizeAntidoteText(input);
  if (!base) return '';
  const stripped = base
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:mg|mcg|ug|g|gm|ml|l|iu|units?|meq|%)\b/gi, ' ')
    .replace(
      /\b(?:tablets?|tabs?|capsules?|caps?|syrup|suspension|solution|injection|inj|iv|im|vial|ampoule|amp|drops|cream|ointment|gel|oral|patch|suppository|supp|er|sr|xr|cr|hcl|hydrochloride|sodium|potassium|sulfate|sulphate|maleate|tartrate|acetate|bp|usp)\b/gi,
      ' '
    )
    .replace(/[()[\]{},.;:+/\\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped || base;
}

/**
 * Builds a deterministic deduplication key for a (drug, antidote) pair.
 * Prevents adding the exact same drug + antidote twice.
 */
export function buildAntidotePairKey(params: {
  drugId?: string | null;
  drugName: string;
  antidoteName: string;
}): string {
  const normAntidote = normalizeAntidoteText(params.antidoteName);
  const drugPart = params.drugId
    ? `id:${params.drugId.trim()}`
    : `name:${normalizeDrugNameForMatching(params.drugName) || normalizeAntidoteText(params.drugName)}`;
  return `${drugPart}||${normAntidote}`;
}

/**
 * Checks whether an equivalent (drug, antidote) relation already exists.
 * Also catches same normalized drug name + antidote when one record is linked
 * and the other is still pending.
 */
export function findDuplicateAntidoteRecord(
  existing: AntidoteRecord[],
  candidate: {
    drugId?: string | null;
    drugName: string;
    antidoteName: string;
  },
  excludeId?: string
): AntidoteRecord | null {
  const normAntidote = normalizeAntidoteText(candidate.antidoteName);
  if (!normAntidote) return null;
  const candidateKey = buildAntidotePairKey(candidate);
  const candidateNameNorm = normalizeDrugNameForMatching(candidate.drugName);

  for (const rec of existing) {
    if (excludeId && rec.id === excludeId) continue;
    const recAntidoteNorm = normalizeAntidoteText(rec.antidoteName);
    if (recAntidoteNorm !== normAntidote) continue;

    if (rec.pairKey === candidateKey) return rec;
    if (candidate.drugId && rec.drugId && candidate.drugId === rec.drugId) return rec;
    if (
      candidateNameNorm &&
      normalizeDrugNameForMatching(rec.drugName) === candidateNameNorm &&
      (!candidate.drugId || !rec.drugId || candidate.drugId === rec.drugId)
    ) {
      return rec;
    }
  }
  return null;
}

export interface AntidoteDrugSearchMatch {
  drug: DrugFull;
  brandSegments: HighlightSegment[];
  genericSegments: HighlightSegment[];
  categoryPath: string;
  matchedIngredient?: string;
  score: number;
}

/**
 * Fast live search across ALL drugs in ALL category branches by brand name,
 * generic name, or active ingredient name, returning yellow-highlight segments.
 */
export function searchDrugsForAntidote(
  drugs: DrugFull[],
  categories: Category[],
  query: string,
  limit = 16
): AntidoteDrugSearchMatch[] {
  const normalizedQuery = normalizeAntidoteText(query);
  if (!normalizedQuery) return [];
  const tokens = tokenizeCategoryQuery(query);
  if (tokens.length === 0) return [];

  const categoryPathCache = new Map<string, string>();
  const getCatPath = (categoryId: string | null): string => {
    if (!categoryId) return 'بدون تصنيف';
    const hit = categoryPathCache.get(categoryId);
    if (hit !== undefined) return hit;
    const built = buildCategoryPathLabel(categoryId, categories) || 'بدون تصنيف';
    categoryPathCache.set(categoryId, built);
    return built;
  };

  const results: AntidoteDrugSearchMatch[] = [];

  for (const drug of drugs) {
    const brand = (drug.brandName || '').trim();
    const generic = (drug.genericName || '').trim();
    const normBrand = normalizeAntidoteText(brand);
    const normGeneric = normalizeAntidoteText(generic);
    const ingNames = (drug.ingredients || []).map((i) => (i.name || '').trim()).filter(Boolean);
    const normIngs = ingNames.map((n) => normalizeAntidoteText(n));
    const combined = [normBrand, normGeneric, ...normIngs].filter(Boolean).join(' ');

    if (!tokens.every((t) => combined.includes(t))) {
      continue;
    }

    let score = 0;
    if (normGeneric === normalizedQuery || normBrand === normalizedQuery) {
      score += 1000;
    } else if (normGeneric.startsWith(normalizedQuery) || normBrand.startsWith(normalizedQuery)) {
      score += 750;
    } else if (normGeneric.includes(normalizedQuery) || normBrand.includes(normalizedQuery)) {
      score += 500;
    } else {
      score += 250;
    }

    let matchedIngredient: string | undefined;
    for (let i = 0; i < normIngs.length; i++) {
      if (normIngs[i] === normalizedQuery) {
        score += 400;
        matchedIngredient = ingNames[i];
        break;
      }
      if (normIngs[i].startsWith(normalizedQuery)) {
        score += 220;
        matchedIngredient = ingNames[i];
        break;
      }
      if (normIngs[i].includes(normalizedQuery)) {
        score += 120;
        if (!matchedIngredient) matchedIngredient = ingNames[i];
      }
    }

    // Prefer entries with shorter names when tied
    score -= Math.min(20, (brand.length + generic.length) * 0.08);

    results.push({
      drug,
      brandSegments: buildHighlightSegments(brand || generic, tokens),
      genericSegments: generic ? buildHighlightSegments(generic, tokens) : [],
      categoryPath: getCatPath(drug.categoryId),
      matchedIngredient,
      score,
    });
  }

  results.sort((a, b) => {
    if (Math.abs(b.score - a.score) > 0.001) return b.score - a.score;
    const aName = (a.drug.genericName || a.drug.brandName || '').toLowerCase();
    const bName = (b.drug.genericName || b.drug.brandName || '').toLowerCase();
    return aName.localeCompare(bName);
  });

  return results.slice(0, limit);
}

/**
 * Finds exact normalized matches for a raw drug name (used during AI preview matching
 * and pending-link auto-reconciliation). Never guesses fuzzy partial words so we
 * don't accidentally link the wrong drug.
 */
export function findMatchingDrugsByName(drugs: DrugFull[], rawDrugName: string): DrugFull[] {
  const exactNorm = normalizeAntidoteText(rawDrugName);
  const coreNorm = normalizeDrugNameForMatching(rawDrugName);
  if (!exactNorm && !coreNorm) return [];

  // Phase 1: exact normalized match on brand, generic, or single active ingredient
  const exactHits: DrugFull[] = [];
  const exactSeen = new Set<string>();
  for (const drug of drugs) {
    const b = normalizeAntidoteText(drug.brandName || '');
    const g = normalizeAntidoteText(drug.genericName || '');
    const singleIng =
      drug.ingredients && drug.ingredients.length === 1
        ? normalizeAntidoteText(drug.ingredients[0].name || '')
        : '';

    if (
      (b && b === exactNorm) ||
      (g && g === exactNorm) ||
      (singleIng && singleIng === exactNorm)
    ) {
      if (!exactSeen.has(drug.id)) {
        exactSeen.add(drug.id);
        exactHits.push(drug);
      }
    }
  }
  if (exactHits.length > 0) return exactHits;

  // Phase 2: dosage-stripped core name match (e.g. "Haloperidol 5 mg" -> "haloperidol")
  const candidateNorms = new Set<string>();
  if (coreNorm && coreNorm.length >= 3) candidateNorms.add(coreNorm);

  // Phase 2b: parenthetical or slash aliases (e.g. "Paracetamol (Acetaminophen)" -> ["paracetamol", "acetaminophen"])
  if (/[()/]/.test(rawDrugName)) {
    const pieces = rawDrugName
      .split(/[()/]+/)
      .map((p) => normalizeDrugNameForMatching(p))
      .filter((p) => p.length >= 3);
    for (const p of pieces) candidateNorms.add(p);
  }

  if (candidateNorms.size === 0) return [];
  const coreHits: DrugFull[] = [];
  const coreSeen = new Set<string>();
  for (const drug of drugs) {
    const b = normalizeDrugNameForMatching(drug.brandName || '');
    const g = normalizeDrugNameForMatching(drug.genericName || '');
    const singleIng =
      drug.ingredients && drug.ingredients.length === 1
        ? normalizeDrugNameForMatching(drug.ingredients[0].name || '')
        : '';
    if (
      (b && candidateNorms.has(b)) ||
      (g && candidateNorms.has(g)) ||
      (singleIng && candidateNorms.has(singleIng))
    ) {
      if (!coreSeen.has(drug.id)) {
        coreSeen.add(drug.id);
        coreHits.push(drug);
      }
    }
  }
  return coreHits;
}

export interface PendingReconcileResult {
  updates: AntidoteRecord[];
  autoLinkedCount: number;
  newlyAmbiguousCount: number;
}

/**
 * Inspects ONLY pending/ambiguous unlinked antidote records against current drugs:
 * - 1 confirmed match -> auto-links using drug.id
 * - >=2 possible matches -> marks 'ambiguous' with candidateDrugIds for user choice
 * - 0 matches -> remains 'pending'
 */
export function reconcilePendingAntidotes(
  records: AntidoteRecord[],
  drugs: DrugFull[],
  nowIso = new Date().toISOString()
): PendingReconcileResult {
  const updates: AntidoteRecord[] = [];
  let autoLinkedCount = 0;
  let newlyAmbiguousCount = 0;

  if (drugs.length === 0 || records.length === 0) {
    return { updates, autoLinkedCount, newlyAmbiguousCount };
  }

  for (const rec of records) {
    if (rec.drugId || (rec.linkStatus !== 'pending' && rec.linkStatus !== 'ambiguous')) {
      continue;
    }

    const matches = findMatchingDrugsByName(drugs, rec.drugName);
    if (matches.length === 1) {
      const target = matches[0];
      const next: AntidoteRecord = {
        ...rec,
        drugId: target.id,
        drugGenericName: target.genericName || rec.drugGenericName,
        linkStatus: 'linked',
        candidateDrugIds: undefined,
        pairKey: buildAntidotePairKey({
          drugId: target.id,
          drugName: rec.drugName,
          antidoteName: rec.antidoteName,
        }),
        updatedAt: nowIso,
      };
      updates.push(next);
      autoLinkedCount += 1;
    } else if (matches.length >= 2) {
      const nextIds = matches.map((m) => m.id).sort();
      const prevIds = [...(rec.candidateDrugIds || [])].sort();
      const changed =
        rec.linkStatus !== 'ambiguous' ||
        prevIds.length !== nextIds.length ||
        prevIds.some((id, idx) => id !== nextIds[idx]);
      if (changed) {
        if (rec.linkStatus !== 'ambiguous') newlyAmbiguousCount += 1;
        updates.push({
          ...rec,
          linkStatus: 'ambiguous',
          candidateDrugIds: nextIds,
          updatedAt: nowIso,
        });
      }
    } else if (rec.linkStatus === 'ambiguous') {
      // Previously ambiguous candidates no longer exist — safely revert to pending without losing data
      updates.push({
        ...rec,
        linkStatus: 'pending',
        candidateDrugIds: undefined,
        updatedAt: nowIso,
      });
    }
  }

  return { updates, autoLinkedCount, newlyAmbiguousCount };
}

const SUPPORTIVE_ONLY_RE =
  /\b(?:supportive(?:\s+care|\s+treatment|\s+therapy)?|symptomatic(?:\s+care|\s+treatment)?|iv\s+fluids?|airway\s+management|mechanical\s+ventilation|oxygen\s+therapy|monitoring\s+only|gastric\s+lavage|no\s+specific\s+antidote|none|unknown)\b|(?:علاج\s*داعم|رعاية\s*داعمة|علاج\s*عرضي|سوائل\s*وريدية|تأمين\s*مجرى\s*الهواء|أكسجين\s*فقط|مراقبة\s*فقط|لا\s*يوجد\s*ترياق\s*محدد|غير\s*معروف|غسيل\s*معدة)/i;

const MISSING_ANTIDOTE_RE =
  /^(?:|—|-|\?|n\/a|na|none|unknown|not\s*specified|غير\s*محدد|غير\s*معروف|لا\s*يوجد)$/i;

/**
 * Enforces strict clinical safety rules on AI-extracted antidote pairs:
 * - Never guesses missing antidotes.
 * - Never treats supportive poisoning management as a confirmed specific antidote.
 * - Flags uncertain / blurry / missing / supportive-only pairs as needsReview=true.
 */
export function sanitizeExtractedAntidoteItems(rawItems: unknown): AntidoteAiExtractedItem[] {
  if (!Array.isArray(rawItems)) return [];
  const out: AntidoteAiExtractedItem[] = [];
  const seenKeys = new Set<string>();

  for (const raw of rawItems.slice(0, 80)) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const drugName = typeof obj.drugName === 'string' ? obj.drugName.trim().slice(0, 220) : '';
    const rawAntidote =
      typeof obj.antidoteName === 'string' ? obj.antidoteName.trim().slice(0, 260) : '';
    const sourceExcerpt =
      typeof obj.sourceExcerpt === 'string' ? obj.sourceExcerpt.trim().slice(0, 500) : '';
    const rawReason =
      typeof obj.reviewReason === 'string' ? obj.reviewReason.trim().slice(0, 300) : '';

    if (!drugName && !rawAntidote) continue;

    const dedupeKey = `${normalizeAntidoteText(drugName)}||${normalizeAntidoteText(rawAntidote)}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const confidence: 'high' | 'medium' | 'low' =
      obj.confidence === 'high' || obj.confidence === 'medium' || obj.confidence === 'low'
        ? obj.confidence
        : 'low';

    const missingAntidote = !rawAntidote || MISSING_ANTIDOTE_RE.test(rawAntidote);
    const isSupportiveOnly =
      Boolean(obj.isSupportiveOnly) ||
      (rawAntidote.length > 0 && SUPPORTIVE_ONLY_RE.test(rawAntidote));

    let needsReview = Boolean(obj.needsReview) || confidence !== 'high';
    const reasons: string[] = [];
    if (rawReason) reasons.push(rawReason);

    if (!drugName) {
      needsReview = true;
      if (!reasons.some((r) => r.includes('الدواء'))) {
        reasons.push('اسم الدواء غير واضح في المصدر ويحتاج مراجعة يدوية.');
      }
    }
    if (missingAntidote) {
      needsReview = true;
      if (!reasons.some((r) => r.includes('ترياق') || r.includes('مفقود'))) {
        reasons.push('لم يظهر ترياق محدد في المصدر — لم يتم التخمين ويجب المراجعة.');
      }
    }
    if (isSupportiveOnly) {
      needsReview = true;
      if (!reasons.some((r) => r.includes('داعم'))) {
        reasons.push('العبارة تشير إلى علاج داعم/عرضي وليس ترياقاً نوعياً محدداً.');
      }
    }
    if (confidence === 'low' && reasons.length === 0) {
      reasons.push('جودة القراءة أو وضوح العلاقة منخفض — يرجى التحقق قبل الحفظ.');
    }

    out.push({
      drugName,
      antidoteName: missingAntidote ? '' : rawAntidote,
      confidence,
      isSupportiveOnly,
      needsReview,
      reviewReason: reasons.join(' • '),
      sourceExcerpt,
    });
  }

  return out;
}

/**
 * Resolves the display title for a drug side of an antidote record.
 * When linked to an existing drug record in Pharmacology, prefers live drug metadata
 * if available while keeping the saved label as fallback.
 */
export function resolveAntidoteDrugDisplay(
  rec: AntidoteRecord,
  drugById: Map<string, DrugFull>
): {
  primaryName: string;
  secondaryName: string;
  linkedDrug: DrugFull | null;
} {
  const linkedDrug = rec.drugId ? drugById.get(rec.drugId) || null : null;
  if (linkedDrug) {
    const brand = (linkedDrug.brandName || '').trim();
    const generic = (linkedDrug.genericName || '').trim();
    return {
      primaryName: brand || generic || rec.drugName,
      secondaryName: brand && generic && brand.toLowerCase() !== generic.toLowerCase() ? generic : '',
      linkedDrug,
    };
  }
  return {
    primaryName: rec.drugName,
    secondaryName: rec.drugGenericName && rec.drugGenericName.toLowerCase() !== rec.drugName.toLowerCase()
      ? rec.drugGenericName
      : '',
    linkedDrug: null,
  };
}

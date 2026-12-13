import { normalizeText } from '../db/database';
import type {
  AlternativeCandidate,
  AlternativeLink,
  AlternativeMatchType,
  DrugFull,
} from '../types/pharmacology';

function normalizeStrength(val: string): string {
  return val.trim().toLowerCase().replace(/\s+/g, '');
}

function normalizeToken(val: string): string {
  return val.trim().toLowerCase().replace(/\s+/g, ' ');
}

export interface AlternativeSourceDraft {
  id?: string;
  ingredients: Array<{ name: string; strength?: string }>;
  strength: string;
  dosageForm: string;
  administration: string;
  genericName?: string;
}

export function findAlternativeCandidates(
  source: AlternativeSourceDraft,
  allDrugs: DrugFull[],
  existingLinkedIds: Set<string>
): AlternativeCandidate[] {
  const sourceIngredients = source.ingredients
    .map((i) => normalizeToken(i.name))
    .filter(Boolean);

  // Also allow fallback token from genericName if ingredients array is empty
  if (sourceIngredients.length === 0 && source.genericName?.trim()) {
    const parts = source.genericName
      .split(/[+,/&]/)
      .map((p) => normalizeToken(p))
      .filter(Boolean);
    sourceIngredients.push(...parts);
  }

  if (sourceIngredients.length === 0) return [];

  const srcStrength = normalizeStrength(source.strength);
  const srcForm = normalizeToken(source.dosageForm);
  const srcRoute = normalizeToken(source.administration);

  const candidates: AlternativeCandidate[] = [];

  for (const candidate of allDrugs) {
    if (source.id && candidate.id === source.id) continue;

    const candIngredients = candidate.ingredients
      .map((i) => normalizeToken(i.name))
      .filter(Boolean);

    if (candIngredients.length === 0 && candidate.genericName.trim()) {
      const parts = candidate.genericName
        .split(/[+,/&]/)
        .map((p) => normalizeToken(p))
        .filter(Boolean);
      candIngredients.push(...parts);
    }

    if (candIngredients.length === 0) continue;

    const shared: string[] = [];
    for (const sIng of sourceIngredients) {
      const matched = candIngredients.find(
        (cIng) => cIng === sIng || (cIng.length >= 4 && sIng.length >= 4 && (cIng.includes(sIng) || sIng.includes(cIng)))
      );
      if (matched) {
        shared.push(matched);
      }
    }

    if (shared.length === 0) continue;

    const candStrength = normalizeStrength(candidate.strength);
    const candForm = normalizeToken(candidate.dosageForm);
    const candRoute = normalizeToken(candidate.administration);

    const strengthMatch: AlternativeCandidate['strengthMatch'] =
      !srcStrength || !candStrength
        ? 'unknown'
        : srcStrength === candStrength
          ? 'same'
          : 'different';

    const formMatch: AlternativeCandidate['formMatch'] =
      !srcForm || !candForm
        ? 'unknown'
        : srcForm === candForm
          ? 'same'
          : 'different';

    const routeMatch: AlternativeCandidate['routeMatch'] =
      !srcRoute || !candRoute
        ? 'unknown'
        : srcRoute === candRoute
          ? 'same'
          : 'different';

    let matchType: AlternativeMatchType = 'exact';
    if (strengthMatch === 'different') {
      matchType = 'strength_diff';
    } else if (formMatch === 'different') {
      matchType = 'form_diff';
    } else if (routeMatch === 'different') {
      matchType = 'route_diff';
    }

    let score = shared.length * 40;
    if (shared.length === sourceIngredients.length && shared.length === candIngredients.length) {
      score += 30;
    }
    if (strengthMatch === 'same') score += 20;
    if (formMatch === 'same') score += 15;
    if (routeMatch === 'same') score += 10;

    candidates.push({
      drug: candidate,
      sharedIngredients: Array.from(new Set(shared)),
      strengthMatch,
      formMatch,
      routeMatch,
      matchType,
      score,
      isLinked: existingLinkedIds.has(candidate.id),
    });
  }

  return candidates.sort((a, b) => b.score - a.score);
}

export function getLinkedAlternativesForDrug(
  drugId: string,
  allAlternatives: AlternativeLink[],
  allDrugs: DrugFull[]
): Array<{ link: AlternativeLink; drug: DrugFull }> {
  const drugMap = new Map(allDrugs.map((d) => [d.id, d]));
  const seen = new Set<string>();
  const results: Array<{ link: AlternativeLink; drug: DrugFull }> = [];

  for (const link of allAlternatives) {
    let partnerId: string | null = null;
    if (link.drugId === drugId) partnerId = link.alternativeDrugId;
    else if (link.alternativeDrugId === drugId) partnerId = link.drugId;

    if (partnerId && !seen.has(partnerId)) {
      const partner = drugMap.get(partnerId);
      if (partner) {
        seen.add(partnerId);
        results.push({ link, drug: partner });
      }
    }
  }

  return results;
}

export function describeAlternativeDifferences(
  baseDrug: Pick<DrugFull, 'strength' | 'dosageForm' | 'administration'>,
  altDrug: Pick<DrugFull, 'strength' | 'dosageForm' | 'administration'>
): string[] {
  const notes: string[] = [];
  const s1 = normalizeStrength(baseDrug.strength);
  const s2 = normalizeStrength(altDrug.strength);
  if (s1 && s2) {
    if (s1 === s2) notes.push('نفس التركيز');
    else notes.push(`اختلاف التركيز (${altDrug.strength} مقابل ${baseDrug.strength})`);
  } else if (altDrug.strength) {
    notes.push(`التركيز: ${altDrug.strength}`);
  }

  const f1 = normalizeText(baseDrug.dosageForm);
  const f2 = normalizeText(altDrug.dosageForm);
  if (f1 && f2) {
    if (f1 === f2) notes.push('نفس الشكل الدوائي');
    else notes.push(`اختلاف الشكل الدوائي (${altDrug.dosageForm} مقابل ${baseDrug.dosageForm})`);
  } else if (altDrug.dosageForm) {
    notes.push(`الشكل: ${altDrug.dosageForm}`);
  }

  const r1 = normalizeText(baseDrug.administration);
  const r2 = normalizeText(altDrug.administration);
  if (r1 && r2 && r1 !== r2) {
    notes.push(`طريق الإعطاء: ${altDrug.administration}`);
  }

  return notes;
}

const ARABIC_INDIC_DIGITS: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

export function toAsciiDigits(input: string): string {
  return input.replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_INDIC_DIGITS[ch] ?? ch);
}

/**
 * Extracts a numeric price for sorting cheapest -> highest.
 * Returns null if empty or non-numeric so unpriced items always sort after priced ones.
 */
export function parseDrugNumericPrice(priceRaw: string | undefined | null): number | null {
  if (!priceRaw) return null;
  const ascii = toAsciiDigits(String(priceRaw)).trim();
  if (!ascii) return null;

  // Match first number token (supports commas & decimal point)
  const match = ascii.match(/\d[\d,]*(\.\d+)?/);
  if (!match) return null;

  let token = match[0];
  // If formatted like "12,50" (single comma with 1-2 trailing digits, no dot), treat comma as decimal
  if (!token.includes('.') && /^[\d]+,\d{1,2}$/.test(token)) {
    token = token.replace(',', '.');
  } else {
    token = token.replace(/,/g, '');
  }

  const parsed = Number.parseFloat(token);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

export function normalizeStrengthKey(val: string): string {
  return toAsciiDigits(val)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');
}

export function getDrugStrengthDisplay(drug: DrugFull): { key: string; label: string } {
  const direct = drug.strength.trim();
  if (direct) {
    return {
      key: normalizeStrengthKey(direct),
      label: direct,
    };
  }
  const fromIngs = drug.ingredients
    .map((i) => `${i.strength || ''}${i.unit ? ` ${i.unit}` : ''}`.trim())
    .filter(Boolean)
    .join(' + ');
  if (fromIngs) {
    return {
      key: normalizeStrengthKey(fromIngs),
      label: fromIngs,
    };
  }
  return {
    key: '__unspecified__',
    label: 'تركيز غير محدد',
  };
}

export function getDrugIngredientSignature(drug: DrugFull): {
  key: string;
  label: string;
  tokens: string[];
} {
  const tokensFromIngs = drug.ingredients
    .map((i) => normalizeToken(i.name))
    .filter(Boolean);

  const tokensFromGeneric = drug.genericName.trim()
    ? drug.genericName
        .split(/[+,/&]/)
        .map((p) => normalizeToken(p))
        .filter(Boolean)
    : [];

  const tokens = tokensFromIngs.length > 0 ? tokensFromIngs : tokensFromGeneric;
  const uniqueSorted = Array.from(new Set(tokens)).sort();

  const label =
    drug.ingredients.length > 0
      ? drug.ingredients.map((i) => i.name.trim()).filter(Boolean).join(' + ')
      : drug.genericName.trim() || 'غير محدد';

  return {
    key: uniqueSorted.join(' + '),
    label,
    tokens: uniqueSorted,
  };
}

export function compareDrugsByCheapestPrice(a: DrugFull, b: DrugFull): number {
  const pa = parseDrugNumericPrice(a.price);
  const pb = parseDrugNumericPrice(b.price);
  if (pa !== null && pb !== null) {
    if (pa !== pb) return pa - pb;
    return (a.brandName || a.genericName).localeCompare(b.brandName || b.genericName, 'ar');
  }
  if (pa !== null) return -1;
  if (pb !== null) return 1;
  return (a.brandName || a.genericName).localeCompare(b.brandName || b.genericName, 'ar');
}

export interface PricedAlternativeGroup {
  groupKey: string;
  ingredientKey: string;
  ingredientLabel: string;
  strengthKey: string;
  strengthLabel: string;
  drugs: DrugFull[];
  cheapestPrice: number | null;
  highestPrice: number | null;
}

export function groupDrugsByIngredientAndStrength(
  drugs: DrugFull[]
): PricedAlternativeGroup[] {
  const map = new Map<string, PricedAlternativeGroup>();

  for (const drug of drugs) {
    const ing = getDrugIngredientSignature(drug);
    if (!ing.key) continue;
    const str = getDrugStrengthDisplay(drug);
    const groupKey = `${ing.key}__${str.key}`;

    const existing = map.get(groupKey);
    if (existing) {
      existing.drugs.push(drug);
    } else {
      map.set(groupKey, {
        groupKey,
        ingredientKey: ing.key,
        ingredientLabel: ing.label,
        strengthKey: str.key,
        strengthLabel: str.label,
        drugs: [drug],
        cheapestPrice: null,
        highestPrice: null,
      });
    }
  }

  const groups = Array.from(map.values());
  for (const g of groups) {
    g.drugs.sort(compareDrugsByCheapestPrice);
    const priced = g.drugs
      .map((d) => parseDrugNumericPrice(d.price))
      .filter((p): p is number => p !== null);
    g.cheapestPrice = priced.length > 0 ? Math.min(...priced) : null;
    g.highestPrice = priced.length > 0 ? Math.max(...priced) : null;
  }

  return groups.sort((a, b) => {
    if (b.drugs.length !== a.drugs.length) return b.drugs.length - a.drugs.length;
    return a.ingredientLabel.localeCompare(b.ingredientLabel);
  });
}


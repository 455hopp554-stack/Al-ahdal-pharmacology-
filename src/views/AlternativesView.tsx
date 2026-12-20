import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownWideNarrow,
  BadgeCheck,
  CheckCircle2,
  FileText,
  GitCompareArrows,
  Link2,
  Pill,
  Repeat,
  Search,
  Sparkles,
  Tag,
  Unlink,
  X,
} from 'lucide-react';
import type { AlternativeLink, Category, DrugFull } from '../types/pharmacology';
import { linkAlternatives, normalizeText, unlinkAlternatives } from '../db/database';
import { getScopedLocalStorageKey } from '../utils/storageScope';
import { barcodesMatch, parseGS1Barcode } from '../utils/gs1Parser';
import {
  areDosageFormsEquivalent,
  compareDrugsByCheapestPrice,
  evaluateAlternativePair,
  findAlternativeCandidates,
  getClinicalStatusBadgeClasses,
  getDrugIngredientSignature,
  getDrugStrengthDisplay,
  getLinkedAlternativesForDrug,
  groupDrugsByIngredientAndStrength,
  normalizeStrengthKey,
  parseDrugNumericPrice,
  type AlternativeEvaluationResult,
  type PricedAlternativeGroup,
} from '../utils/alternativesEngine';
import { getCategoryPath } from '../utils/categoriesTree';
import { matchesBilingualQuery } from '../utils/bilingualSearch';
import { BlobImage } from '../components/BlobImage';
import { VoiceSearchButton } from '../components/VoiceSearchButton';

const ALTERNATIVES_STATE_KEY = 'pharmacology_alternatives_state_v1';

interface AlternativesViewProps {
  drugs: DrugFull[];
  categories: Category[];
  alternatives: AlternativeLink[];
  compareIds: string[];
  initialDrugId?: string | null;
  onOpenDrug: (drugId: string) => void;
  onOpenFullSheet?: (drugId: string) => void;
  onToggleCompare: (drugId: string) => void;
  onDataChanged: () => Promise<void>;
}

interface PersistedAlternativesState {
  query: string;
  selectedStrengthKey: string;
  sameFormOnly: boolean;
  referenceDrugId: string;
}

function loadSavedAlternativesState(): PersistedAlternativesState {
  try {
    const raw = localStorage.getItem(getScopedLocalStorageKey(ALTERNATIVES_STATE_KEY));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedAlternativesState>;
      return {
        query: typeof parsed.query === 'string' ? parsed.query : '',
        selectedStrengthKey:
          typeof parsed.selectedStrengthKey === 'string' ? parsed.selectedStrengthKey : 'all',
        sameFormOnly: Boolean(parsed.sameFormOnly),
        referenceDrugId: typeof parsed.referenceDrugId === 'string' ? parsed.referenceDrugId : '',
      };
    }
  } catch {
    // Ignore storage errors
  }
  return {
    query: '',
    selectedStrengthKey: 'all',
    sameFormOnly: false,
    referenceDrugId: '',
  };
}

export const AlternativesView: React.FC<AlternativesViewProps> = ({
  drugs,
  categories,
  alternatives,
  compareIds,
  initialDrugId,
  onOpenDrug,
  onOpenFullSheet,
  onToggleCompare,
  onDataChanged,
}) => {
  const [savedInitial] = useState<PersistedAlternativesState>(() => loadSavedAlternativesState());
  const initialRefDrug = useMemo(
    () => (initialDrugId ? drugs.find((d) => d.id === initialDrugId) || null : null),
    [initialDrugId, drugs]
  );

  const [query, setQuery] = useState<string>(() => {
    if (initialRefDrug) {
      return (
        initialRefDrug.genericName ||
        initialRefDrug.ingredients.map((i) => i.name).filter(Boolean).join(' + ') ||
        initialRefDrug.brandName
      );
    }
    return savedInitial.query;
  });

  const [selectedStrengthKey, setSelectedStrengthKey] = useState<string>(() => {
    if (initialRefDrug) {
      return getDrugStrengthDisplay(initialRefDrug).key;
    }
    return savedInitial.selectedStrengthKey || 'all';
  });

  const [referenceDrugId, setReferenceDrugId] = useState<string>(() => {
    if (initialRefDrug) return initialRefDrug.id;
    return savedInitial.referenceDrugId || '';
  });

  const [sameFormOnly, setSameFormOnly] = useState<boolean>(() => savedInitial.sameFormOnly);
  const [linkingBusyId, setLinkingBusyId] = useState<string | null>(null);
  const [batchLinkingKey, setBatchLinkingKey] = useState<string | null>(null);

  useEffect(() => {
    if (!initialDrugId) return;
    const found = drugs.find((d) => d.id === initialDrugId);
    if (!found) return;
    const genericOrIng =
      found.genericName.trim() ||
      found.ingredients.map((i) => i.name).filter(Boolean).join(' + ') ||
      found.brandName;
    setReferenceDrugId(found.id);
    setQuery(genericOrIng);
    setSelectedStrengthKey(getDrugStrengthDisplay(found).key);
  }, [initialDrugId, drugs]);

  useEffect(() => {
    try {
      const payload: PersistedAlternativesState = {
        query,
        selectedStrengthKey,
        sameFormOnly,
        referenceDrugId,
      };
      localStorage.setItem(
        getScopedLocalStorageKey(ALTERNATIVES_STATE_KEY),
        JSON.stringify(payload)
      );
    } catch {
      // Ignore storage errors
    }
  }, [query, selectedStrengthKey, sameFormOnly, referenceDrugId]);

  const referenceDrug = useMemo(
    () => (referenceDrugId ? drugs.find((d) => d.id === referenceDrugId) || null : null),
    [referenceDrugId, drugs]
  );

  const referenceLinkedSet = useMemo(() => {
    if (!referenceDrug) return new Set<string>();
    const linked = getLinkedAlternativesForDrug(referenceDrug.id, alternatives, drugs);
    return new Set(linked.map((x) => x.drug.id));
  }, [referenceDrug, alternatives, drugs]);

  // All generic names & active ingredients quick suggestions
  const uniqueGenericSuggestions = useMemo(() => {
    const map = new Map<string, { label: string; count: number }>();
    for (const d of drugs) {
      const sig = getDrugIngredientSignature(d);
      if (!sig.key) continue;
      const existing = map.get(sig.key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(sig.key, { label: sig.label, count: 1 });
      }
    }
    return Array.from(map.entries())
      .map(([key, val]) => ({ key, ...val }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }, [drugs]);

  // Clinical evaluation map when a reference drug is selected (uses exact same engine as Section 6)
  const referenceEvalMap = useMemo(() => {
    const map = new Map<string, AlternativeEvaluationResult>();
    if (!referenceDrug) return map;
    const evaluated = findAlternativeCandidates(referenceDrug, drugs, referenceLinkedSet);
    for (const item of evaluated) {
      map.set(item.drug.id, evaluateAlternativePair(referenceDrug, item.drug));
    }
    return map;
  }, [referenceDrug, drugs, referenceLinkedSet]);

  // Matched drugs strictly by active ingredient / generic name + scientific synonyms (plus optional brand/barcode lookup)
  const { ingredientMatchedDrugs, brandMatchedSource } = useMemo(() => {
    if (referenceDrug) {
      const evaluated = findAlternativeCandidates(referenceDrug, drugs, referenceLinkedSet);
      const matched = [referenceDrug, ...evaluated.map((c) => c.drug)];
      return { ingredientMatchedDrugs: matched, brandMatchedSource: null as DrugFull | null };
    }

    const rawQ = query.trim();
    if (!rawQ) {
      return { ingredientMatchedDrugs: [] as DrugFull[], brandMatchedSource: null as DrugFull | null };
    }

    const normQ = normalizeText(rawQ);
    // Split out optional strength numeric part if user typed or spoke e.g. "Amoxicillin 500"
    const qParts = normQ.split(/\s+/).filter(Boolean);
    const alphaParts = qParts.filter((p) => /[a-z\u0600-\u06FF]/i.test(p) && !/^\d+(mg|mcg|g|ml|iu|%)?$/i.test(p));
    const ingredientQuery = alphaParts.length > 0 ? alphaParts.join(' ') : normQ;

    // Normalize user query through the same synonym/salt engine so "Acetaminophen" finds "Paracetamol"
    const querySig = getDrugIngredientSignature({
      genericName: ingredientQuery,
      ingredients: [],
    } as unknown as DrugFull);
    const queryTokenSet = new Set(querySig.tokens);

    const directMatches = drugs.filter((d) => {
      const sig = getDrugIngredientSignature(d);
      // Direct canonical synonym match
      if (queryTokenSet.size > 0 && sig.tokens.some((t) => queryTokenSet.has(t))) {
        return true;
      }
      const searchableGeneric = [d.genericName, ...sig.tokens].join(' ');
      return matchesBilingualQuery(searchableGeneric, ingredientQuery);
    });

    if (directMatches.length > 0) {
      return { ingredientMatchedDrugs: directMatches, brandMatchedSource: null as DrugFull | null };
    }

    // Fallback: if user typed or spoke a Brand Name or Barcode (primary or secondary), find that drug's active ingredient!
    const parsedBarcodeQ = parseGS1Barcode(rawQ);
    const brandHit = drugs.find(
      (d) =>
        matchesBilingualQuery(d.brandName, normQ) ||
        (d.barcode && (normalizeText(d.barcode) === normQ || barcodesMatch(d.barcode, parsedBarcodeQ))) ||
        (d.barcodes &&
          d.barcodes.some(
            (bc) => bc.code && (normalizeText(bc.code) === normQ || barcodesMatch(bc.code, parsedBarcodeQ))
          ))
    );
    if (!brandHit) {
      return { ingredientMatchedDrugs: [] as DrugFull[], brandMatchedSource: null as DrugFull | null };
    }
    const evaluatedFromBrand = findAlternativeCandidates(brandHit, drugs, new Set());
    const matchesByBrandIngredient = [brandHit, ...evaluatedFromBrand.map((c) => c.drug)];
    return { ingredientMatchedDrugs: matchesByBrandIngredient, brandMatchedSource: brandHit };
  }, [drugs, query, referenceDrug, referenceLinkedSet]);

  // Auto-extract strength filter if user typed a strength token inside query (e.g. "amoxicillin 500")
  const inlineTypedStrengthToken = useMemo(() => {
    if (referenceDrug) return '';
    const tokens = normalizeText(query).split(/\s+/);
    const hit = tokens.find((t) => /^\d+(\.\d+)?(mg|mcg|g|ml|iu|%)?$/i.test(t));
    return hit ? normalizeStrengthKey(hit) : '';
  }, [query, referenceDrug]);

  // All available strengths within the matched active ingredient set
  const availableStrengths = useMemo(() => {
    const map = new Map<string, { key: string; label: string; count: number }>();
    for (const d of ingredientMatchedDrugs) {
      const str = getDrugStrengthDisplay(d);
      const existing = map.get(str.key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(str.key, { key: str.key, label: str.label, count: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }, [ingredientMatchedDrugs]);

  // Effective strength filter key (enforce active ingredient + strength matching)
  const effectiveStrengthKey = useMemo(() => {
    if (selectedStrengthKey !== 'all') {
      const stillValid = availableStrengths.some((s) => s.key === selectedStrengthKey);
      if (stillValid) return selectedStrengthKey;
    }
    if (inlineTypedStrengthToken) {
      const matchingStrength = availableStrengths.find((s) =>
        s.key.includes(inlineTypedStrengthToken)
      );
      if (matchingStrength) return matchingStrength.key;
    }
    if (availableStrengths.length === 1) {
      return availableStrengths[0].key;
    }
    return 'all';
  }, [selectedStrengthKey, availableStrengths, inlineTypedStrengthToken]);

  // Filtered drugs obeying BOTH Active Ingredient AND Strength (plus canonical Dosage Form when toggled)
  const filteredMatchedDrugs = useMemo(() => {
    return ingredientMatchedDrugs.filter((d) => {
      if (effectiveStrengthKey !== 'all') {
        if (getDrugStrengthDisplay(d).key !== effectiveStrengthKey) return false;
      }
      if (sameFormOnly && referenceDrug && referenceDrug.dosageForm.trim()) {
        if (d.id !== referenceDrug.id && !areDosageFormsEquivalent(d.dosageForm, referenceDrug.dosageForm)) {
          return false;
        }
      }
      return true;
    });
  }, [ingredientMatchedDrugs, effectiveStrengthKey, sameFormOnly, referenceDrug]);

  // Group strictly by (Active Ingredient + converted Strength).
  // When referenceDrug is selected: sort exact equivalents FIRST, then review/differences, and cheapest -> highest within each tier!
  const resultGroups = useMemo<PricedAlternativeGroup[]>(() => {
    const groups = groupDrugsByIngredientAndStrength(filteredMatchedDrugs);
    if (referenceDrug) {
      const getTierScore = (d: DrugFull): number => {
        if (d.id === referenceDrug.id) return 2000;
        const ev = referenceEvalMap.get(d.id);
        if (!ev) return 0;
        switch (ev.clinicalStatus) {
          case 'exact_equivalent':
            return 2000;
          case 'needs_pharmacist_review':
            return 1500;
          case 'same_ingredient_form_diff':
            return 1200;
          case 'release_diff':
            return 1050;
          case 'route_diff':
            return 900;
          case 'same_ingredient_strength_diff':
            return 800;
          case 'combination_diff':
            return 400;
          default:
            return 0;
        }
      };

      for (const g of groups) {
        g.drugs.sort((a, b) => {
          const ta = getTierScore(a);
          const tb = getTierScore(b);
          if (tb !== ta) return tb - ta;
          return compareDrugsByCheapestPrice(a, b);
        });
        // Recompute cheapest price strictly among exact equivalents (plus referenceDrug) if any exist
        const compatiblePriced = g.drugs
          .filter((d) => d.id === referenceDrug.id || referenceEvalMap.get(d.id)?.clinicalStatus === 'exact_equivalent')
          .map((d) => parseDrugNumericPrice(d.price))
          .filter((p): p is number => p !== null);
        if (compatiblePriced.length > 0) {
          g.cheapestPrice = Math.min(...compatiblePriced);
          g.highestPrice = Math.max(...compatiblePriced);
        }
      }
    }

    return groups.sort((a, b) => {
      if (referenceDrug) {
        const aExact = a.drugs.some((d) => d.id === referenceDrug.id || referenceEvalMap.get(d.id)?.clinicalStatus === 'exact_equivalent');
        const bExact = b.drugs.some((d) => d.id === referenceDrug.id || referenceEvalMap.get(d.id)?.clinicalStatus === 'exact_equivalent');
        if (aExact !== bExact) return aExact ? -1 : 1;
      }
      if (a.cheapestPrice !== null && b.cheapestPrice !== null && a.drugs.length === b.drugs.length) {
        return a.cheapestPrice - b.cheapestPrice;
      }
      return b.drugs.length - a.drugs.length;
    });
  }, [filteredMatchedDrugs, referenceDrug, referenceEvalMap]);

  // Catalog groups when search is empty (grouped by active ingredient + strength)
  const catalogGroups = useMemo<PricedAlternativeGroup[]>(() => {
    return groupDrugsByIngredientAndStrength(drugs);
  }, [drugs]);

  const multiAltCatalogGroups = useMemo(
    () => catalogGroups.filter((g) => g.drugs.length >= 2),
    [catalogGroups]
  );

  const handleSelectReferenceDrug = (drug: DrugFull) => {
    const sig = getDrugIngredientSignature(drug);
    const str = getDrugStrengthDisplay(drug);
    setReferenceDrugId(drug.id);
    setQuery(drug.genericName.trim() || sig.label || drug.brandName);
    setSelectedStrengthKey(str.key);
  };

  const handleSelectCatalogGroup = (group: PricedAlternativeGroup) => {
    setReferenceDrugId('');
    setQuery(group.ingredientLabel);
    setSelectedStrengthKey(group.strengthKey);
  };

  const handleToggleLink = async (targetDrug: DrugFull) => {
    if (!referenceDrug || referenceDrug.id === targetDrug.id || linkingBusyId) return;
    setLinkingBusyId(targetDrug.id);
    try {
      const isLinked = referenceLinkedSet.has(targetDrug.id);
      if (isLinked) {
        await unlinkAlternatives(referenceDrug.id, targetDrug.id);
      } else {
        const evaluation = evaluateAlternativePair(referenceDrug, targetDrug);
        await linkAlternatives(referenceDrug.id, targetDrug.id, evaluation.matchType);
      }
      await onDataChanged();
    } finally {
      setLinkingBusyId(null);
    }
  };

  // Safety rule: batch linking only auto-links clinically exact equivalents (never auto-approves items needing pharmacist review)
  const handleLinkAllInGroup = async (group: PricedAlternativeGroup) => {
    if (!referenceDrug || batchLinkingKey) return;
    setBatchLinkingKey(group.groupKey);
    try {
      for (const d of group.drugs) {
        if (d.id === referenceDrug.id || referenceLinkedSet.has(d.id)) continue;
        const evaluation = evaluateAlternativePair(referenceDrug, d);
        if (evaluation.clinicalStatus !== 'exact_equivalent') continue;
        await linkAlternatives(referenceDrug.id, d.id, evaluation.matchType);
      }
      await onDataChanged();
    } finally {
      setBatchLinkingKey(null);
    }
  };

  const handleClearSearch = () => {
    setReferenceDrugId('');
    setQuery('');
    setSelectedStrengthKey('all');
    setSameFormOnly(false);
  };

  const hasActiveSearch = Boolean(referenceDrug || query.trim());

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center text-emerald-700 dark:text-emerald-300">
              <Repeat className="w-5 h-5" />
            </div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
              البدائل الدوائية والأرخص سعراً
            </h1>
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            ابحث بالاسم العلمي أو المادة الفعالة مع مطابقة التركيز لعرض جميع البدائل مرتبة تلقائياً من الأقل سعراً إلى الأعلى
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
            مجموعات بدائل متوفرة:{' '}
            <strong className="font-mono text-emerald-700 dark:text-emerald-400">
              {multiAltCatalogGroups.length}
            </strong>
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
            روابط معتمدة:{' '}
            <strong className="font-mono text-sky-700 dark:text-sky-400">
              {alternatives.length}
            </strong>
          </div>
        </div>
      </div>

      {/* Search & Strength Filter Panel */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* Search by Generic / Active Ingredient */}
          <div className="lg:col-span-7 space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
              البحث بالاسم العلمي أو المادة الفعالة (Generic / Active Ingredient)
            </label>
            <div className="relative flex items-center">
              <Search className="w-4 h-4 text-slate-400 absolute right-3.5 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => {
                  setReferenceDrugId('');
                  setQuery(e.target.value);
                  setSelectedStrengthKey('all');
                }}
                placeholder="مثال: Paracetamol أو Indapamide أو بالصوت..."
                className="w-full pr-10 pl-24 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <div className="absolute left-2 flex items-center gap-0.5">
                {hasActiveSearch && (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    title="مسح البحث"
                    aria-label="مسح البحث"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
                <VoiceSearchButton
                  onTranscript={(text) => {
                    setReferenceDrugId('');
                    setQuery(text);
                    setSelectedStrengthKey('all');
                  }}
                />
              </div>
            </div>
          </div>

          {/* Optional Reference Drug Selector */}
          <div className="lg:col-span-5 space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
              أو اختر دواءً مرجعياً لعرض بدائله وربطها
            </label>
            <select
              value={referenceDrugId}
              onChange={(e) => {
                const id = e.target.value;
                if (!id) {
                  setReferenceDrugId('');
                  return;
                }
                const found = drugs.find((d) => d.id === id);
                if (found) handleSelectReferenceDrug(found);
              }}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="">— كل الأدوية حسب الاسم العلمي —</option>
              {drugs
                .slice()
                .sort((a, b) =>
                  (a.brandName || a.genericName).localeCompare(b.brandName || b.genericName, 'ar')
                )
                .map((d) => {
                  const str = getDrugStrengthDisplay(d);
                  return (
                    <option key={d.id} value={d.id}>
                      {d.brandName || d.genericName}
                      {d.genericName ? ` (${d.genericName})` : ''}
                      {str.key !== '__unspecified__' ? ` · ${str.label}` : ''}
                      {d.price ? ` · ${d.price} ${d.currency}` : ''}
                    </option>
                  );
                })}
            </select>
          </div>
        </div>

        {/* Brand Fallback Notice */}
        {brandMatchedSource && (
          <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/35 border border-sky-200 dark:border-sky-800 text-xs text-sky-900 dark:text-sky-200 flex flex-wrap items-center justify-between gap-2">
            <span>
              تم التعرف على الاسم التجاري{' '}
              <strong>{brandMatchedSource.brandName}</strong> وعرض بدائله المطابقة للمادة الفعالة:{' '}
              <strong dir="ltr">{getDrugIngredientSignature(brandMatchedSource).label}</strong>
            </span>
            <button
              type="button"
              onClick={() => handleSelectReferenceDrug(brandMatchedSource)}
              className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold"
            >
              تثبيت كدواء مرجعي ومقارنة السعر
            </button>
          </div>
        )}

        {/* Active Reference Drug Summary */}
        {referenceDrug && (
          <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="space-y-1 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white font-bold text-[11px]">
                  الدواء المرجعي
                </span>
                <span className="font-bold text-sm text-slate-900 dark:text-white">
                  {referenceDrug.brandName || referenceDrug.genericName}
                </span>
                {referenceDrug.price && (
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">
                    ({referenceDrug.price} {referenceDrug.currency})
                  </span>
                )}
              </div>
              <div className="text-slate-600 dark:text-slate-300 flex flex-wrap gap-x-3 gap-y-1">
                <span>
                  المادة الفعالة:{' '}
                  <strong dir="ltr">{getDrugIngredientSignature(referenceDrug).label}</strong>
                </span>
                <span>
                  التركيز: <strong className="font-mono">{getDrugStrengthDisplay(referenceDrug).label}</strong>
                </span>
                {referenceDrug.dosageForm && <span>الشكل: {referenceDrug.dosageForm}</span>}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {referenceDrug.dosageForm.trim() && (
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sameFormOnly}
                    onChange={(e) => setSameFormOnly(e.target.checked)}
                    className="accent-emerald-600"
                  />
                  <span>نفس الشكل الدوائي ({referenceDrug.dosageForm})</span>
                </label>
              )}
              <button
                type="button"
                onClick={() => onOpenDrug(referenceDrug.id)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50"
              >
                فتح البطاقة
              </button>
            </div>
          </div>
        )}

        {/* Strength Filter Chips (Enforces Active Ingredient + Strength matching) */}
        {hasActiveSearch && availableStrengths.length > 0 && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                تصفية حسب التركيز (الشرط: مطابقة المادة الفعالة + التركيز):
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">
                <ArrowDownWideNarrow className="w-3.5 h-3.5" />
                <span>الترتيب: من الأرخص إلى الأعلى سعراً</span>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {availableStrengths.length > 1 && (
                <button
                  type="button"
                  onClick={() => setSelectedStrengthKey('all')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                    effectiveStrengthKey === 'all'
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-emerald-500'
                  }`}
                >
                  كل التراكيز مفصولة ({ingredientMatchedDrugs.length})
                </button>
              )}
              {availableStrengths.map((str) => {
                const isSelected = effectiveStrengthKey === str.key;
                return (
                  <button
                    key={str.key}
                    type="button"
                    onClick={() => setSelectedStrengthKey(str.key)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                      isSelected
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-emerald-500'
                    }`}
                  >
                    <span className="font-mono">{str.label}</span>
                    <span className="mr-1.5 opacity-80">({str.count})</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Quick Generic Name Chips */}
        {uniqueGenericSuggestions.length > 0 && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              اختيار سريع بالاسم العلمي / المادة الفعالة:
            </div>
            <div className="flex flex-wrap gap-1.5">
              {uniqueGenericSuggestions.slice(0, 14).map((item) => {
                const active =
                  normalizeText(query) === normalizeText(item.label) && !referenceDrug;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setReferenceDrugId('');
                      setQuery(item.label);
                      setSelectedStrengthKey('all');
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs border transition-colors ${
                      active
                        ? 'bg-sky-600 border-sky-600 text-white font-semibold'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-sky-400'
                    }`}
                    dir="ltr"
                  >
                    {item.label}{' '}
                    <span className="opacity-70 font-mono text-[10px]">({item.count})</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Results Area */}
      {drugs.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2">
          <Pill className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-base font-bold text-slate-900 dark:text-white">
            لا توجد أدوية مسجلة بعد
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            أضف الأدوية مع الاسم العلمي والتركيز والسعر لتظهر البدائل مرتبة من الأرخص إلى الأعلى.
          </p>
        </div>
      ) : hasActiveSearch ? (
        resultGroups.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2">
            <Search className="w-8 h-8 text-slate-400 mx-auto" />
            <div className="text-base font-bold text-slate-900 dark:text-white">
              لا توجد بدائل مطابقة للبحث الحالي
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              تحقق من كتابة الاسم العلمي أو المادة الفعالة أو جرب اختيار تركيز آخر.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {resultGroups.map((group) => {
              const refPrice = referenceDrug ? parseDrugNumericPrice(referenceDrug.price) : null;
              const unlinkedExactCountInGroup = referenceDrug
                ? group.drugs.filter(
                    (d) =>
                      d.id !== referenceDrug.id &&
                      !referenceLinkedSet.has(d.id) &&
                      referenceEvalMap.get(d.id)?.clinicalStatus === 'exact_equivalent'
                  ).length
                : 0;

              return (
                <section
                  key={group.groupKey}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
                >
                  {/* Group Header: Active Ingredient + Strength */}
                  <div className="px-4 sm:px-5 py-3.5 bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                          المادة الفعالة:
                        </span>
                        <span
                          className="text-sm sm:text-base font-bold text-slate-900 dark:text-white"
                          dir="ltr"
                        >
                          {group.ingredientLabel}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-lg bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-xs font-bold font-mono text-sky-800 dark:text-sky-300">
                          التركيز: {group.strengthLabel}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          {group.drugs.length} {group.drugs.length === 1 ? 'صنف' : 'بدائل'}
                        </span>
                      </div>
                      {group.cheapestPrice !== null && (
                        <div className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                          أقل سعر مسجل{referenceDrug ? ' بين المطابقات الدوائية' : ''}:{' '}
                          <strong className="font-mono">{group.cheapestPrice}</strong>
                          {group.highestPrice !== null && group.highestPrice > group.cheapestPrice && (
                            <span className="text-slate-500 dark:text-slate-400 mr-2">
                              (تصل الوفورات حتى{' '}
                              <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                                {(group.highestPrice - group.cheapestPrice).toFixed(2).replace(/\.00$/, '')}
                              </strong>
                              )
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {referenceDrug && unlinkedExactCountInGroup > 0 && (
                      <button
                        type="button"
                        disabled={batchLinkingKey === group.groupKey}
                        onClick={() => void handleLinkAllInGroup(group)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        <span>
                          {batchLinkingKey === group.groupKey
                            ? 'جاري الربط...'
                            : `ربط المطابقات الدوائية فقط (${unlinkedExactCountInGroup})`}
                        </span>
                      </button>
                    )}
                  </div>

                  {/* Sorted Alternatives List (Exact first, then Cheapest -> Highest) */}
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {group.drugs.map((drug, idx) => {
                      const numPrice = parseDrugNumericPrice(drug.price);
                      const isRef = referenceDrug?.id === drug.id;
                      const clinicalEval = referenceDrug && !isRef ? referenceEvalMap.get(drug.id) || null : null;
                      const isExactOrRef =
                        !referenceDrug || isRef || clinicalEval?.clinicalStatus === 'exact_equivalent';
                      const isCheapest =
                        isExactOrRef &&
                        numPrice !== null &&
                        group.cheapestPrice !== null &&
                        numPrice === group.cheapestPrice;
                      const isLinked = referenceDrug ? referenceLinkedSet.has(drug.id) : false;
                      const isCompared = compareIds.includes(drug.id);
                      const catPath = getCategoryPath(drug.categoryId, categories);
                      const primaryImage =
                        drug.images.find((i) => i.isPrimary) || drug.images[0] || null;
                      const savingsVsRef =
                        refPrice !== null && numPrice !== null && !isRef
                          ? refPrice - numPrice
                          : null;

                      return (
                        <div
                          key={drug.id}
                          className={`p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-colors ${
                            isCheapest
                              ? 'bg-emerald-50/40 dark:bg-emerald-950/15'
                              : isRef
                                ? 'bg-sky-50/40 dark:bg-sky-950/15'
                                : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                          }`}
                        >
                          {/* Left: Rank + Image + Drug Info */}
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            {/* Price Rank Badge */}
                            <div
                              className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs font-bold font-mono shrink-0 mt-0.5 ${
                                isCheapest
                                  ? 'bg-emerald-600 text-white shadow-sm'
                                  : numPrice !== null
                                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                                    : 'bg-slate-100 dark:bg-slate-800/60 text-slate-400'
                              }`}
                              title={numPrice !== null ? `الترتيب بالسعر: ${idx + 1}` : 'السعر غير مسجل'}
                            >
                              #{idx + 1}
                            </div>

                            {/* Thumbnail */}
                            <button
                              type="button"
                              onClick={() => onOpenDrug(drug.id)}
                              className="w-14 h-14 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 overflow-hidden shrink-0 flex items-center justify-center"
                            >
                              {primaryImage ? (
                                <BlobImage
                                  blob={primaryImage.blob}
                                  alt={drug.brandName || drug.genericName}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <Pill className="w-5 h-5 text-slate-400" />
                              )}
                            </button>

                            {/* Drug Identity & Details */}
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => onOpenDrug(drug.id)}
                                  className="text-right font-bold text-base text-slate-900 dark:text-white hover:text-sky-600 dark:hover:text-sky-400"
                                >
                                  <span
                                    className={
                                      drug.isMarketAvailable
                                        ? 'inline-block rounded bg-yellow-200 dark:bg-yellow-400/35 text-slate-950 dark:text-yellow-100 px-1.5 py-0.5'
                                        : undefined
                                    }
                                  >
                                    {drug.brandName || drug.genericName}
                                  </span>
                                </button>

                                {isCheapest && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold">
                                    <Tag className="w-3 h-3" />
                                    <span>الأرخص سعراً</span>
                                  </span>
                                )}

                                {isRef && (
                                  <span className="px-2 py-0.5 rounded-lg bg-sky-600 text-white text-[11px] font-bold">
                                    الدواء المرجعي
                                  </span>
                                )}

                                {isLinked && !isRef && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold">
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>مرتبط كبديل</span>
                                  </span>
                                )}

                                {clinicalEval && (
                                  <span
                                    className={`px-2 py-0.5 rounded-lg border text-[11px] font-bold ${getClinicalStatusBadgeClasses(
                                      clinicalEval.clinicalStatus
                                    )}`}
                                  >
                                    {clinicalEval.clinicalStatusLabelAr}
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`text-xs font-medium rounded ${
                                    drug.isMarketAvailable
                                      ? 'bg-yellow-200 dark:bg-yellow-400/35 text-slate-950 dark:text-yellow-100 px-2 py-0.5 font-semibold'
                                      : 'text-sky-700 dark:text-sky-400'
                                  }`}
                                  dir="ltr"
                                  style={{ textAlign: 'right' }}
                                >
                                  {drug.genericName || group.ingredientLabel}
                                </span>
                                {drug.isMarketAvailable && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-yellow-100 dark:bg-yellow-500/25 border border-yellow-400 dark:border-yellow-500/60 text-amber-900 dark:text-yellow-200 text-[11px] font-bold">
                                    <BadgeCheck className="w-3 h-3 text-amber-700 dark:text-yellow-300" />
                                    <span>متوفر في السوق</span>
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                                {drug.strength && (
                                  <span>
                                    التركيز:{' '}
                                    <strong className="font-mono text-slate-800 dark:text-slate-200">
                                      {drug.strength}
                                    </strong>
                                  </span>
                                )}
                                {drug.dosageForm && <span>الشكل: {drug.dosageForm}</span>}
                                {drug.packSize && <span>العبوة: {drug.packSize}</span>}
                                {drug.manufacturer && <span>الشركة: {drug.manufacturer}</span>}
                                {drug.countryOfOrigin && <span>المنشأ: {drug.countryOfOrigin}</span>}
                                {catPath.length > 0 && (
                                  <span
                                    dir="auto"
                                    className="text-slate-500 whitespace-normal break-words [overflow-wrap:anywhere]"
                                  >
                                    التصنيف: {catPath.map((c) => c.nameAr).join(' › ')}
                                  </span>
                                )}
                              </div>

                              {clinicalEval && (
                                <div className="space-y-1 pt-1 text-[11px]">
                                  {clinicalEval.candidateSummary && (
                                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-slate-600 dark:text-slate-400">
                                      <span>
                                        الشكل المحلل:{' '}
                                        <strong className="text-slate-800 dark:text-slate-200">
                                          {clinicalEval.candidateSummary.resolvedFormLabelAr}
                                        </strong>
                                      </span>
                                      <span>
                                        طريق الإعطاء:{' '}
                                        <strong className="text-slate-800 dark:text-slate-200">
                                          {clinicalEval.candidateSummary.resolvedRouteLabelAr}
                                        </strong>
                                      </span>
                                      <span>
                                        التحرر:{' '}
                                        <strong className="text-slate-800 dark:text-slate-200">
                                          {clinicalEval.candidateSummary.releaseLabelAr}
                                        </strong>
                                      </span>
                                    </div>
                                  )}
                                  {clinicalEval.differencesAr.length > 0 && (
                                    <div className="font-medium text-amber-800 dark:text-amber-300">
                                      الاختلافات: {clinicalEval.differencesAr.join(' · ')}
                                    </div>
                                  )}
                                  {clinicalEval.missingDataAr.length > 0 && (
                                    <div className="font-medium text-rose-700 dark:text-rose-300">
                                      بيانات ناقصة تحتاج مراجعة: {clinicalEval.missingDataAr.join(' · ')}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Right: Price Display + Actions */}
                          <div className="flex flex-row md:flex-col items-center md:items-end justify-between gap-3 shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-slate-100 dark:border-slate-800">
                            <div className="text-right md:text-left">
                              {numPrice !== null ? (
                                <div className="space-y-0.5">
                                  <div
                                    className={`text-lg font-bold font-mono tabular-nums ${
                                      isCheapest
                                        ? 'text-emerald-700 dark:text-emerald-400'
                                        : 'text-slate-900 dark:text-white'
                                    }`}
                                  >
                                    {drug.price}{' '}
                                    <span className="text-xs font-sans font-semibold">
                                      {drug.currency}
                                    </span>
                                  </div>
                                  {savingsVsRef !== null && savingsVsRef > 0 && (
                                    <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                      أرخص بـ{' '}
                                      <span className="font-mono">
                                        {savingsVsRef.toFixed(2).replace(/\.00$/, '')}
                                      </span>{' '}
                                      {drug.currency}
                                    </div>
                                  )}
                                  {savingsVsRef !== null && savingsVsRef < 0 && (
                                    <div className="text-[11px] text-rose-600 dark:text-rose-400">
                                      أعلى بـ{' '}
                                      <span className="font-mono">
                                        {Math.abs(savingsVsRef).toFixed(2).replace(/\.00$/, '')}
                                      </span>{' '}
                                      {drug.currency}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-xs font-medium text-slate-400 dark:text-slate-500">
                                  السعر غير مسجل
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              {referenceDrug && !isRef && (
                                <button
                                  type="button"
                                  disabled={linkingBusyId === drug.id}
                                  onClick={() => void handleToggleLink(drug)}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                                      isLinked
                                        ? 'border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                                        : clinicalEval?.requiresPharmacistReview
                                          ? 'border-amber-500/60 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 hover:bg-amber-100'
                                          : 'border-emerald-600/40 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100'
                                    }`}
                                  >
                                    {isLinked ? (
                                      <>
                                        <Unlink className="w-3.5 h-3.5" />
                                        <span>إلغاء الربط</span>
                                      </>
                                    ) : (
                                      <>
                                        <Link2 className="w-3.5 h-3.5" />
                                        <span>
                                          {clinicalEval?.requiresPharmacistReview
                                            ? 'مراجعة وربط'
                                            : 'ربط كبديل'}
                                        </span>
                                      </>
                                    )}
                                </button>
                              )}

                              {!referenceDrug && (
                                <button
                                  type="button"
                                  onClick={() => handleSelectReferenceDrug(drug)}
                                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                                  title="اعتماد هذا الدواء كمرجع لربط ومقارنة البدائل"
                                >
                                  كمرجع
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => onToggleCompare(drug.id)}
                                className={`p-1.5 rounded-lg border text-xs transition-colors ${
                                  isCompared
                                    ? 'bg-sky-600 border-sky-600 text-white'
                                    : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:text-sky-600'
                                }`}
                                title="إضافة للمقارنة"
                              >
                                <GitCompareArrows className="w-3.5 h-3.5" />
                              </button>

                              {onOpenFullSheet && (
                                <button
                                  type="button"
                                  onClick={() => onOpenFullSheet(drug.id)}
                                  className="p-1.5 rounded-lg border border-sky-200 dark:border-sky-800/70 bg-sky-50/80 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100"
                                  title="عرض الورقة الكاملة"
                                >
                                  <FileText className="w-3.5 h-3.5" />
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => onOpenDrug(drug.id)}
                                className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
                              >
                                التفاصيل
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )
      ) : (
        /* Empty Search View: Catalog grouped by (Active Ingredient + Strength) */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-600" />
                <span>المواد الفعالة والتراكيز المسجلة (مرتبة حسب توفر البدائل)</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                اضغط على أي مادة فعالة وتركيز لعرض جميع البدائل مرتبة من الأقل سعراً إلى الأعلى
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {catalogGroups.map((group) => {
              const cheapestDrug = group.drugs[0];
              const hasMultiple = group.drugs.length >= 2;
              return (
                <button
                  key={group.groupKey}
                  type="button"
                  onClick={() => handleSelectCatalogGroup(group)}
                  className={`text-right p-4 rounded-2xl border transition-colors flex flex-col justify-between gap-3 ${
                    hasMultiple
                      ? 'bg-white dark:bg-slate-900 border-emerald-200 dark:border-emerald-800/70 hover:border-emerald-500'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-sky-500'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className="font-bold text-sm text-slate-900 dark:text-white"
                        dir="ltr"
                      >
                        {group.ingredientLabel}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-lg text-[11px] font-bold font-mono shrink-0 ${
                          hasMultiple
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {group.drugs.length} {group.drugs.length === 1 ? 'صنف' : 'بدائل'}
                      </span>
                    </div>
                    <div className="text-xs font-mono text-sky-700 dark:text-sky-400 font-semibold">
                      التركيز: {group.strengthLabel}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {group.drugs.map((d) => d.brandName || d.genericName).join(' · ')}
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                    {group.cheapestPrice !== null ? (
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        الأرخص: {cheapestDrug.brandName || cheapestDrug.genericName} (
                        <span className="font-mono">
                          {cheapestDrug.price} {cheapestDrug.currency}
                        </span>
                        )
                      </span>
                    ) : (
                      <span className="text-slate-400">الأسعار غير مسجلة</span>
                    )}
                    <span className="text-sky-700 dark:text-sky-400 font-semibold shrink-0">
                      عرض البدائل ←
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

import { ThinkingLevel, type GoogleGenAI } from '@google/genai';
import {
  assertZeroSpendAllowed,
  callOpenAiTextJson,
  isProviderConfigured,
  markGeminiExternalFailure,
  markGeminiExternalSuccess,
  routeFreeAiTextJson,
  type AiEnginePreference,
  type AiExecutionMeta,
} from './freeAiRouter.ts';
import {
  autoTranslateDrugFieldsBatch,
  sanitizeEnglishIdentityField,
  type AutoTranslationBatchMeta,
} from './googleCloudTranslator.ts';

export interface GenericResearchCategoryOption {
  id: string;
  nameAr?: string;
  nameEn?: string;
  pathAr?: string;
  pathEn?: string;
  depth?: number;
}

export interface GenericExternalSourceRef {
  sourceName: string;
  sourceType: 'FDA' | 'DailyMed' | 'EMA' | 'NHS' | 'MedlinePlus' | 'Book' | 'Guideline' | 'Other';
  publicationTitle: string;
  url: string;
  publishedDate: string;
  supportedSections: string[];
}

export interface GenericResearchFormulation {
  saltOrVariant: string;
  dosageForm: string;
  strength: string;
  route: string;
  dosingNote: string;
  brands: string[];
  sourceName?: string;
}

export interface GenericInternationalBrand {
  brandName: string;
  country: string;
  manufacturer: string;
  dosageForm?: string;
  strength?: string;
  sourceName?: string;
}

export interface GenericSourceAuditEntry {
  id: string;
  name: string;
  category: 'official_api' | 'literature' | 'regulatory_web' | 'restricted_db';
  status: 'success' | 'empty' | 'error' | 'restricted';
  recordCount: number;
  url?: string;
  noteAr: string;
}

export interface GenericReferenceDiscrepancy {
  topic: string;
  summaryAr: string;
  detailsBySource: Array<{
    sourceName: string;
    statementAr: string;
    url?: string;
  }>;
}

export interface GenericPriceReference {
  countryOrMarket: string;
  priceText: string;
  currency: string;
  isOfficial: boolean;
  sourceName: string;
  sourceUrl?: string;
  updatedAt?: string;
}

export interface GenericRecommendedAlternative {
  genericName: string;
  brandExample?: string;
  strength: string;
  dosageForm: string;
  matchType: 'exact_ingredient_form_strength' | 'same_ingredient_variant';
  noteAr: string;
}

export interface GenericSfdaLookupInput {
  barcode?: string;
  ean13?: string;
  brandName?: string;
  genericName?: string;
  strength?: string;
  dosageForm?: string;
  manufacturer?: string;
}

export interface GenericSfdaLookupResult {
  status: 'official_found' | 'commercial_found' | 'not_found' | 'error';
  priceType?: 'official' | 'published_retail' | 'distributor' | 'none';
  barcode: string;
  officialPrice: string | null;
  recommendedPrice?: string | null;
  currency: string;
  message: string;
  sourceName: string;
  sourceUrl: string;
  updatedAt: string;
  lastCheckedAt: string;
  registrationNumber: string;
  product: {
    brandName: string;
    genericName: string;
    activeIngredients: Array<{ name: string; strength: string; unit?: string }>;
    strength: string;
    dosageForm: string;
    packSize: string;
    manufacturer: string;
    countryOfOrigin: string;
  } | null;
  pharmacyPrices: Array<{
    pharmacyName: string;
    price: string;
    currency: string;
    url: string;
  }>;
  sources: GenericExternalSourceRef[];
}

export interface GenericProductImageCandidate {
  id: string;
  url: string;
  proxyUrl: string;
  category: 'carton_front' | 'carton_back' | 'blister' | 'bottle' | 'tablet' | 'leaflet' | 'other';
  title: string;
  sourceName: string;
  sourceUrl: string;
}

export interface GenericResearchDependencies {
  primaryModelId: string;
  fallbackModelId: string;
  getAiClient: () => GoogleGenAI | null;
  generateWithModelFallback: <T>(
    runner: (modelId: string) => Promise<T>,
    options?: { timeoutMs?: number; maxAttempts?: number }
  ) => Promise<T>;
  lookupSfdaOfficialPrice: (params: GenericSfdaLookupInput) => Promise<GenericSfdaLookupResult>;
  fetchDailyMedMedia: (
    drugNameOrSetId: string,
    options?: { isSetId?: boolean; maxImages?: number }
  ) => Promise<{
    setId: string;
    title: string;
    publishedDate: string;
    images: GenericProductImageCandidate[];
  }>;
  fetchRxNormAndMedlinePlus: (drugName: string) => Promise<{
    source: GenericExternalSourceRef | null;
    summary: string;
  }>;
  fetchPubMedReferences: (drugName: string) => Promise<GenericExternalSourceRef[]>;
  sanitizeHttpUrl: (rawUrl: string) => string;
  inferSourceType: (url: string, name: string) => GenericExternalSourceRef['sourceType'];
  parseJsonBlock: <T>(text: string | undefined) => T | null;
}

export interface GenericResearchResultPayload {
  status: 'ok';
  queriedGenericName: string;
  canonicalEnglishName: string;
  normalizedVariants: string[];
  brandName: string;
  genericName: string;
  activeIngredients: Array<{ name: string; strength: string; unit?: string; percentage?: string }>;
  fullComposition: string;
  excipients: string;
  strength: string;
  dosageForm: string;
  packSize: string;
  administration: string;
  dosage: string;
  adultDose: string;
  pediatricDose: string;
  weightBasedDose: string;
  geriatricDose: string;
  renalDose: string;
  hepaticDose: string;
  dosingFrequency: string;
  treatmentDuration: string;
  maxDose: string;
  administrationInstructions: string;
  overdoseManagement: string;
  mechanismOfAction: string;
  pharmacodynamics: string;
  pharmacokinetics: string;
  indications: string;
  contraindications: string;
  warningsAndPrecautions: string;
  sideEffects: string;
  adverseReactions: string;
  pregnancy: string;
  lactation: string;
  pediatricUse: string;
  geriatricUse: string;
  renalImpairment: string;
  hepaticImpairment: string;
  overdose: string;
  monitoringParameters: string;
  interactions: Array<{
    interactingSubstance: string;
    severity: 'major' | 'moderate' | 'minor' | 'info';
    description: string;
    mechanism?: string;
    effect?: string;
    recommendation?: string;
    sourceName?: string;
    sourceUrl?: string;
  }>;
  foodInteractions: string;
  manufacturer: string;
  marketingCompany: string;
  countryOfOrigin: string;
  registrationNumber: string;
  price: string;
  currency: string;
  pharmacistNotes: string;
  categorySuggestion: {
    matchedCategoryId: string | null;
    matchedCategoryPath: string;
    suggestedMainAr: string;
    suggestedMainEn: string;
    suggestedSubAr: string;
    suggestedSubEn: string;
    suggestedNestedAr: string;
    suggestedNestedEn: string;
    reason: string;
  } | null;
  suggestedAlternativesNote: string;
  formulations: GenericResearchFormulation[];
  internationalBrands: GenericInternationalBrand[];
  discrepancies: GenericReferenceDiscrepancy[];
  sourceAudit: GenericSourceAuditEntry[];
  priceReferences: GenericPriceReference[];
  recommendedAlternatives: GenericRecommendedAlternative[];
  confirmedFields: string[];
  fieldsNeedingReview: string[];
  externalSources: GenericExternalSourceRef[];
  englishSections: Record<string, string>;
  sfdaPriceMeta: GenericSfdaLookupResult | null;
  suggestedImages: GenericProductImageCandidate[];
  aiProviderMeta: AiExecutionMeta | null;
  translationMeta?: AutoTranslationBatchMeta | null;
  confidence: 'high' | 'medium' | 'low';
  confidenceScore: number;
  confidenceReason: string;
  researchedAt: string;
}

const INN_TO_USAN_MAP: Record<string, string> = {
  paracetamol: 'acetaminophen',
  salbutamol: 'albuterol',
  adrenaline: 'epinephrine',
  noradrenaline: 'norepinephrine',
  frusemide: 'furosemide',
  lignocaine: 'lidocaine',
  glibenclamide: 'glyburide',
  pethidine: 'meperidine',
  aminophylline: 'theophylline',
  bendrofluazide: 'bendroflumethiazide',
  ciclosporin: 'cyclosporine',
  oestradiol: 'estradiol',
  sulphamethoxazole: 'sulfamethoxazole',
};

function cleanQueryText(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

function toUsanAlias(term: string): string {
  const base = term
    .replace(/\b(hcl|hydrochloride|sodium|potassium|calcium|maleate|tartrate|succinate|fumarate|mesylate|trihydrate|monohydrate|bp|usp)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const lower = base.toLowerCase();
  return INN_TO_USAN_MAP[lower] || base;
}

function formatFdaDate(raw: string | undefined): string {
  if (!raw || raw.length < 8) return '';
  return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
}

async function resolveCanonicalGenericTerms(
  rawInput: string,
  _deps: GenericResearchDependencies,
  enginePreference?: AiEnginePreference,
  preferredModelId?: string | 'auto'
): Promise<{
  canonicalEnglish: string;
  searchTerms: string[];
  saltHint: string;
}> {
  const cleaned = cleanQueryText(rawInput);
  const hasArabic = /[\u0600-\u06FF]/.test(cleaned);
  if (!hasArabic) {
    const usan = toUsanAlias(cleaned);
    const terms = Array.from(new Set([cleaned, usan].filter((t) => t.length >= 2)));
    return {
      canonicalEnglish: cleaned,
      searchTerms: terms,
      saltHint: '',
    };
  }

  try {
    const routed = await routeFreeAiTextJson<{
      canonicalEnglish?: string;
      usanAlias?: string;
      saltHint?: string;
    }>({
      systemPrompt:
        'Convert an Arabic or mixed drug generic name into its exact international nonproprietary name (INN) and USAN alias in JSON.',
      userPrompt: `Input drug generic name: "${cleaned}"\nReturn ONLY JSON: {"canonicalEnglish": "", "usanAlias": "", "saltHint": ""}`,
      enginePreference: enginePreference === 'combined' ? 'auto' : enginePreference,
      taskComplexity: 'fast',
      preferredModelId,
      geminiCaller: async (geminiClient, modelId) => {
        const res = await geminiClient.models.generateContent({
          model: modelId,
          contents: `Input drug generic name: "${cleaned}"\nReturn ONLY JSON: {"canonicalEnglish": "", "usanAlias": "", "saltHint": ""}`,
          config: {
            responseMimeType: 'application/json',
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          },
        });
        return res.text;
      },
      timeoutMs: 10_000,
    });
    const eng = cleanQueryText(routed.data?.canonicalEnglish || '');
    const usan = cleanQueryText(routed.data?.usanAlias || toUsanAlias(eng || cleaned));
    const terms = Array.from(new Set([eng, usan, cleaned].filter((t) => t.length >= 2)));
    return {
      canonicalEnglish: eng || cleaned,
      searchTerms: terms.length > 0 ? terms : [cleaned],
      saltHint: cleanQueryText(routed.data?.saltHint || ''),
    };
  } catch {
    return {
      canonicalEnglish: cleaned,
      searchTerms: [cleaned],
      saltHint: '',
    };
  }
}

interface OpenFdaLabelSummary {
  totalFound: number;
  labels: Array<{
    setId: string;
    effectiveDate: string;
    url: string;
    brandNames: string[];
    genericNames: string[];
    substances: string[];
    dosageForms: string[];
    routes: string[];
    manufacturers: string[];
    howSupplied: string;
    inactiveIngredients: string;
    boxedWarning: string;
    indications: string;
    dosage: string;
    contraindications: string;
    warnings: string;
    adverse: string;
    interactions: string;
    mechanism: string;
    pharmacodynamics: string;
    pharmacokinetics: string;
    pregnancy: string;
    lactation: string;
    pediatricUse: string;
    geriatricUse: string;
    specificPopulations: string;
    overdosage: string;
  }>;
  status: 'success' | 'empty' | 'error';
  errorNote: string;
}

async function queryOpenFdaAllLabels(searchTerms: string[]): Promise<OpenFdaLabelSummary> {
  for (const term of searchTerms) {
    const safe = term.replace(/["\\]/g, ' ').trim();
    if (safe.length < 2) continue;
    const expr = `openfda.generic_name:"${safe}" OR openfda.substance_name:"${safe}"`;
    const url = `https://api.fda.gov/drug/label.json?search=${encodeURIComponent(expr)}&limit=8`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
      if (res.status === 404) continue;
      if (!res.ok) {
        return {
          totalFound: 0,
          labels: [],
          status: 'error',
          errorNote: `HTTP ${res.status}`,
        };
      }
      const data = (await res.json()) as {
        meta?: { results?: { total?: number } };
        results?: Array<Record<string, unknown> & {
          set_id?: string;
          effective_time?: string;
          openfda?: {
            brand_name?: string[];
            generic_name?: string[];
            substance_name?: string[];
            dosage_form?: string[];
            route?: string[];
            manufacturer_name?: string[];
          };
          how_supplied?: string[];
          inactive_ingredient?: string[];
          boxed_warning?: string[];
          indications_and_usage?: string[];
          dosage_and_administration?: string[];
          contraindications?: string[];
          warnings_and_cautions?: string[];
          warnings?: string[];
          adverse_reactions?: string[];
          drug_interactions?: string[];
          clinical_pharmacology?: string[];
          mechanism_of_action?: string[];
          pharmacodynamics?: string[];
          pharmacokinetics?: string[];
          pregnancy?: string[];
          nursing_mothers?: string[];
          pediatric_use?: string[];
          geriatric_use?: string[];
          use_in_specific_populations?: string[];
          overdosage?: string[];
        }>;
      };
      const items = data.results || [];
      if (items.length === 0) continue;
      const isSingleQuery = !/\b(and|with)\b|[+/&,]/i.test(safe);
      const sortedItems = isSingleQuery
        ? [...items].sort((a, b) => {
            const aSubs = a.openfda?.substance_name?.length || 99;
            const bSubs = b.openfda?.substance_name?.length || 99;
            if ((aSubs === 1) !== (bSubs === 1)) return aSubs === 1 ? -1 : 1;
            const aExact = (a.openfda?.generic_name || []).some((g) => g.toLowerCase() === safe.toLowerCase());
            const bExact = (b.openfda?.generic_name || []).some((g) => g.toLowerCase() === safe.toLowerCase());
            if (aExact !== bExact) return aExact ? -1 : 1;
            return 0;
          })
        : items;
      return {
        totalFound: data.meta?.results?.total || sortedItems.length,
        status: 'success',
        errorNote: '',
        labels: sortedItems.map((item) => {
          const setId = item.set_id || '';
          return {
            setId,
            effectiveDate: formatFdaDate(item.effective_time),
            url: setId
              ? `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(setId)}`
              : 'https://labels.fda.gov/',
            brandNames: item.openfda?.brand_name || [],
            genericNames: item.openfda?.generic_name || [],
            substances: item.openfda?.substance_name || [],
            dosageForms: item.openfda?.dosage_form || [],
            routes: item.openfda?.route || [],
            manufacturers: item.openfda?.manufacturer_name || [],
            howSupplied: (item.how_supplied || []).join('\n').slice(0, 600),
            inactiveIngredients: (item.inactive_ingredient || []).join('\n').slice(0, 800),
            boxedWarning: (item.boxed_warning || []).join('\n').slice(0, 900),
            indications: (item.indications_and_usage || []).join('\n').slice(0, 1600),
            dosage: (item.dosage_and_administration || []).join('\n').slice(0, 2200),
            contraindications: (item.contraindications || []).join('\n').slice(0, 1200),
            warnings: [
              ...(item.boxed_warning || []),
              ...(item.warnings_and_cautions || item.warnings || []),
            ]
              .join('\n')
              .slice(0, 1500),
            adverse: (item.adverse_reactions || []).join('\n').slice(0, 1500),
            interactions: (item.drug_interactions || []).join('\n').slice(0, 1600),
            mechanism: (item.mechanism_of_action || item.clinical_pharmacology || [])
              .join('\n')
              .slice(0, 1400),
            pharmacodynamics: (item.pharmacodynamics || []).join('\n').slice(0, 900),
            pharmacokinetics: (item.pharmacokinetics || []).join('\n').slice(0, 1200),
            pregnancy: (item.pregnancy || []).join('\n').slice(0, 900),
            lactation: (item.nursing_mothers || []).join('\n').slice(0, 900),
            pediatricUse: (item.pediatric_use || []).join('\n').slice(0, 900),
            geriatricUse: (item.geriatric_use || []).join('\n').slice(0, 900),
            specificPopulations: (item.use_in_specific_populations || []).join('\n').slice(0, 1100),
            overdosage: (item.overdosage || []).join('\n').slice(0, 900),
          };
        }),
      };
    } catch (err) {
      return {
        totalFound: 0,
        labels: [],
        status: 'error',
        errorNote: err instanceof Error ? err.message.slice(0, 80) : 'timeout',
      };
    }
  }
  return { totalFound: 0, labels: [], status: 'empty', errorNote: '' };
}

interface OpenFdaNdcSummary {
  status: 'success' | 'empty' | 'error';
  totalFound: number;
  variants: Array<{
    genericName: string;
    brandName: string;
    dosageForm: string;
    route: string;
    labeler: string;
    activeIngredients: Array<{ name: string; strength: string }>;
  }>;
  errorNote: string;
}

async function queryOpenFdaNdcDirectory(searchTerms: string[]): Promise<OpenFdaNdcSummary> {
  for (const term of searchTerms) {
    const safe = term.replace(/["\\]/g, ' ').trim();
    if (safe.length < 2) continue;
    const expr = `generic_name:"${safe}" OR active_ingredients.name:"${safe}"`;
    const url = `https://api.fda.gov/drug/ndc.json?search=${encodeURIComponent(expr)}&limit=30`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
      if (res.status === 404) continue;
      if (!res.ok) {
        return { status: 'error', totalFound: 0, variants: [], errorNote: `HTTP ${res.status}` };
      }
      const data = (await res.json()) as {
        meta?: { results?: { total?: number } };
        results?: Array<{
          generic_name?: string;
          brand_name?: string;
          brand_name_base?: string;
          dosage_form?: string;
          route?: string[];
          labeler_name?: string;
          active_ingredients?: Array<{ name?: string; strength?: string }>;
        }>;
      };
      const items = data.results || [];
      if (items.length === 0) continue;
      const isSingleQuery = !/\b(and|with)\b|[+/&,]/i.test(safe);
      const sortedItems = isSingleQuery
        ? [...items].sort((a, b) => {
            const aLen = (a.active_ingredients || []).length || 99;
            const bLen = (b.active_ingredients || []).length || 99;
            if ((aLen === 1) !== (bLen === 1)) return aLen === 1 ? -1 : 1;
            return 0;
          })
        : items;
      const seen = new Set<string>();
      const variants: OpenFdaNdcSummary['variants'] = [];
      for (const r of sortedItems) {
        const ingList = (r.active_ingredients || [])
          .filter((i) => i.name)
          .map((i) => ({ name: String(i.name || ''), strength: String(i.strength || '') }));
        const sig = `${r.generic_name || ''}|${r.brand_name || ''}|${r.dosage_form || ''}|${ingList
          .map((i) => `${i.name}:${i.strength}`)
          .join(',')}`;
        if (seen.has(sig)) continue;
        seen.add(sig);
        variants.push({
          genericName: r.generic_name || '',
          brandName: r.brand_name || r.brand_name_base || '',
          dosageForm: r.dosage_form || '',
          route: (r.route || []).join(', '),
          labeler: r.labeler_name || '',
          activeIngredients: ingList,
        });
      }
      return {
        status: 'success',
        totalFound: data.meta?.results?.total || items.length,
        variants: variants.slice(0, 25),
        errorNote: '',
      };
    } catch (err) {
      return {
        status: 'error',
        totalFound: 0,
        variants: [],
        errorNote: err instanceof Error ? err.message.slice(0, 80) : 'timeout',
      };
    }
  }
  return { status: 'empty', totalFound: 0, variants: [], errorNote: '' };
}

interface RxNormSummary {
  status: 'success' | 'empty' | 'error';
  rxcui: string;
  saltsAndForms: string[];
  brandNames: string[];
  clinicalDrugs: string[];
  url: string;
  errorNote: string;
}

async function queryRxNormComprehensive(searchTerms: string[]): Promise<RxNormSummary> {
  for (const term of searchTerms) {
    const safe = term.trim();
    if (safe.length < 2) continue;
    try {
      const rxcuiRes = await fetch(
        `https://rxnav.nlm.nih.gov/REST/rxcui.json?name=${encodeURIComponent(safe)}`,
        { signal: AbortSignal.timeout(6000) }
      );
      if (!rxcuiRes.ok) continue;
      const rxcuiJson = (await rxcuiRes.json()) as { idGroup?: { rxnormId?: string[] } };
      const rxcui = rxcuiJson.idGroup?.rxnormId?.[0] || '';
      if (!rxcui) continue;

      const relRes = await fetch(
        `https://rxnav.nlm.nih.gov/REST/rxcui/${encodeURIComponent(rxcui)}/allrelated.json`,
        { signal: AbortSignal.timeout(6500) }
      );
      const saltsAndForms: string[] = [];
      const brandNames: string[] = [];
      const clinicalDrugs: string[] = [];

      if (relRes.ok) {
        const relJson = (await relRes.json()) as {
          allRelatedGroup?: {
            conceptGroup?: Array<{
              tty?: string;
              conceptProperties?: Array<{ name?: string }>;
            }>;
          };
        };
        for (const grp of relJson.allRelatedGroup?.conceptGroup || []) {
          const names = (grp.conceptProperties || [])
            .map((p) => p.name?.trim() || '')
            .filter(Boolean);
          if (grp.tty === 'PIN' || grp.tty === 'IN' || grp.tty === 'MIN') {
            saltsAndForms.push(...names);
          } else if (grp.tty === 'BN') {
            brandNames.push(...names);
          } else if (grp.tty === 'SCD' || grp.tty === 'SBD' || grp.tty === 'DF') {
            clinicalDrugs.push(...names);
          }
        }
      }

      return {
        status: 'success',
        rxcui,
        saltsAndForms: Array.from(new Set(saltsAndForms)).slice(0, 15),
        brandNames: Array.from(new Set(brandNames)).slice(0, 25),
        clinicalDrugs: Array.from(new Set(clinicalDrugs)).slice(0, 25),
        url: `https://rxnav.nlm.nih.gov/REST/rxcui/${encodeURIComponent(rxcui)}/allrelated.json`,
        errorNote: '',
      };
    } catch (err) {
      return {
        status: 'error',
        rxcui: '',
        saltsAndForms: [],
        brandNames: [],
        clinicalDrugs: [],
        url: 'https://rxnav.nlm.nih.gov/',
        errorNote: err instanceof Error ? err.message.slice(0, 80) : 'timeout',
      };
    }
  }
  return {
    status: 'empty',
    rxcui: '',
    saltsAndForms: [],
    brandNames: [],
    clinicalDrugs: [],
    url: 'https://rxnav.nlm.nih.gov/',
    errorNote: '',
  };
}

interface WebGroundingSummary {
  status: 'success' | 'empty' | 'error';
  summaryText: string;
  groundingSources: GenericExternalSourceRef[];
  errorNote: string;
}

async function queryGeminiWebGrounding(
  genericQuery: string,
  canonicalEnglish: string,
  deps: GenericResearchDependencies
): Promise<WebGroundingSummary> {
  const ai = deps.getAiClient();
  if (!ai) {
    return {
      status: 'error',
      summaryText: '',
      groundingSources: [],
      errorNote: 'Gemini client unavailable',
    };
  }

  const prompt = `
Perform comprehensive global clinical pharmacology research on the generic medication:
Query: "${genericQuery}"
Canonical INN/USAN: "${canonicalEnglish}"

Search authoritative international drug references (FDA, EMA SmPC, WHO EML/ATC, DailyMed, MedlinePlus, DrugBank, NHS/NICE, SFDA, manufacturers' leaflets) and extract ONLY verified, grounded facts covering:
1. All salts, esters, hydrates, isomers, and chemical variants of "${canonicalEnglish}" (and whether salts have different dosing or release kinetics).
2. All standard strengths/concentrations and dosage forms (tablets, capsules, ER/SR, syrup/suspension, IV/IM injection, topical, etc.) and HOW dosing differs by concentration/form/salt.
3. International brand names across major markets (Saudi Arabia/GCC, Egypt, Jordan, USA, UK/Europe) with country and manufacturer name where documented.
4. Food, beverage, and meal-timing interactions (e.g. take with food, empty stomach, avoid grapefruit/alcohol/dairy/tyramine).
5. Reference prices where reliably published by official/verified pricing sources (specify country, currency, source, date; leave blank if unverified).
6. Important discrepancies or differences between major regulatory references (e.g., FDA vs EMA max daily doses, pediatric age cutoffs, pregnancy recommendations, salt dosing).
7. Clinically equivalent or closely matching alternative drugs (same active ingredient + strength + dosage form, or exact therapeutic equivalents).

Return a dense, structured factual research digest in English/Arabic with clear sections. Never invent URLs or unavailable data.
`.trim();

  try {
    const response = await deps.generateWithModelFallback(
      async (modelId) => {
        assertZeroSpendAllowed('gemini', modelId);
        const started = Date.now();
        try {
          const out = await ai.models.generateContent({
            model: modelId,
            contents: prompt,
            config: {
              tools: [{ googleSearch: {} }],
              thinkingConfig: {
                thinkingLevel:
                  modelId === deps.fallbackModelId ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
              },
            },
          });
          markGeminiExternalSuccess(modelId, Date.now() - started);
          return out;
        } catch (err) {
          markGeminiExternalFailure(err);
          throw err;
        }
      },
      { timeoutMs: 28_000, maxAttempts: 1 }
    );

    const groundingChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const groundingSources: GenericExternalSourceRef[] = [];
    const seenUrls = new Set<string>();
    for (const chunk of groundingChunks) {
      const uri = deps.sanitizeHttpUrl(chunk.web?.uri || '');
      if (!uri || seenUrls.has(uri)) continue;
      seenUrls.add(uri);
      const title = chunk.web?.title?.trim() || 'مرجع ويب دوائي موثوق';
      groundingSources.push({
        sourceName: title,
        sourceType: deps.inferSourceType(uri, title),
        publicationTitle: title,
        url: uri,
        publishedDate: '',
        supportedSections: ['بحث الويب المباشر والمصادر العالمية'],
      });
    }

    const summaryText = (response.text || '').trim();
    return {
      status: summaryText || groundingSources.length > 0 ? 'success' : 'empty',
      summaryText: summaryText.slice(0, 7500),
      groundingSources: groundingSources.slice(0, 12),
      errorNote: '',
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err || '');
    const lower = rawMsg.toLowerCase();
    const friendlyNote =
      lower.includes('429') || lower.includes('quota') || lower.includes('resource_exhausted')
        ? 'تم بلوغ حد الحصة المجانية المؤقت لمحرك البحث الشبكي؛ تم الاعتماد على المصادر الدوائية المباشرة.'
        : lower.includes('timeout')
          ? 'انتهت مهلة البحث الشبكي الحي؛ تم الاعتماد على المصادر الدوائية المباشرة.'
          : 'تعذر الوصول مؤقتاً لمحرك البحث الشبكي الحي.';
    return {
      status: 'error',
      summaryText: '',
      groundingSources: [],
      errorNote: friendlyNote,
    };
  }
}

interface OpenAiPharmacologyRefSummary {
  status: 'success' | 'empty' | 'error';
  summaryText: string;
  modelId: string;
  errorNote: string;
}

async function queryOpenAiPharmacologyReference(
  genericQuery: string,
  canonicalEnglish: string
): Promise<OpenAiPharmacologyRefSummary> {
  if (!isProviderConfigured('openai')) {
    return {
      status: 'empty',
      summaryText: '',
      modelId: '',
      errorNote: 'OPENAI_API_KEY غير مضاف في الخادم',
    };
  }

  const prompt = `
Provide a concise, strictly factual clinical pharmacology cross-check for generic medication "${canonicalEnglish}" (user query: "${genericQuery}").
Cover ONLY well-established reference facts (FDA, EMA SmPC, WHO EML/ATC, BNF, Saudi SFDA markets):
1. Known chemical salts/esters/hydrates and whether dosing/release differs.
2. Major international commercial brand names across Saudi Arabia/GCC, Egypt, Jordan, USA, UK/Europe with known manufacturer where established.
3. Standard strengths and dosage forms with dosing nuances across formulations.
4. Clinically important food/beverage/meal-timing interactions.
5. Known FDA vs EMA vs WHO clinical discrepancies (e.g., max daily dose, pediatric cutoffs, renal thresholds, pregnancy classification).
6. High-value pharmacist clinical pearls & therapeutic equivalents.

Return ONLY valid JSON:
{
  "saltsAndVariants": ["..."],
  "internationalBrandsSummary": "...",
  "formulationsSummary": "...",
  "foodInteractionsSummary": "...",
  "referenceDiscrepancies": "...",
  "clinicalPearls": "..."
}
`.trim();

  try {
    const res = await callOpenAiTextJson<{
      saltsAndVariants?: string[];
      internationalBrandsSummary?: string;
      formulationsSummary?: string;
      foodInteractionsSummary?: string;
      referenceDiscrepancies?: string;
      clinicalPearls?: string;
    }>({
      systemPrompt:
        'You are a senior clinical pharmacology reference verifier. Output concise, accurate facts in strict JSON without inventing registration numbers or prices.',
      userPrompt: prompt,
      timeoutMs: 20_000,
    });
    const d = res.data || {};
    const parts = [
      Array.isArray(d.saltsAndVariants) && d.saltsAndVariants.length > 0
        ? `Salts/Variants: ${d.saltsAndVariants.join(', ')}`
        : '',
      d.internationalBrandsSummary ? `International Brands: ${d.internationalBrandsSummary}` : '',
      d.formulationsSummary ? `Formulations & Dosing: ${d.formulationsSummary}` : '',
      d.foodInteractionsSummary ? `Food Interactions: ${d.foodInteractionsSummary}` : '',
      d.referenceDiscrepancies ? `Reference Discrepancies: ${d.referenceDiscrepancies}` : '',
      d.clinicalPearls ? `Clinical Pearls: ${d.clinicalPearls}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    return {
      status: parts ? 'success' : 'empty',
      summaryText: parts.slice(0, 4500),
      modelId: res.modelId,
      errorNote: '',
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err || '');
    const lower = rawMsg.toLowerCase();
    const friendly =
      lower.includes('insufficient_quota') || lower.includes('402')
        ? 'رصيد OpenAI API غير متوفر أو مستنفد — تم التحويل للمصادر الرسمية والمجانية.'
        : lower.includes('429') || lower.includes('rate limit')
          ? 'تم بلوغ حد الطلبات المؤقت في OpenAI API.'
          : 'تعذر إتمام المراجعة المرجعية عبر ChatGPT مؤقتاً.';
    return {
      status: 'error',
      summaryText: '',
      modelId: '',
      errorNote: friendly,
    };
  }
}

export async function runComprehensiveGenericDrugResearch(
  params: {
    genericName: string;
    existingCategories?: GenericResearchCategoryOption[];
    enginePreference?: AiEnginePreference;
    preferredModelId?: string | 'auto';
  },
  deps: GenericResearchDependencies
): Promise<GenericResearchResultPayload> {
  const rawQuery = cleanQueryText(params.genericName || '');
  const existingCategories = Array.isArray(params.existingCategories)
    ? params.existingCategories.slice(0, 100)
    : [];
  const enginePreference: AiEnginePreference = params.enginePreference || 'auto';
  const preferredModelId = params.preferredModelId;
  const useOpenAiReference =
    (enginePreference === 'chatgpt' || enginePreference === 'combined') &&
    isProviderConfigured('openai');

  const resolved = await resolveCanonicalGenericTerms(
    rawQuery,
    deps,
    enginePreference,
    preferredModelId
  );
  const primarySearchName = resolved.canonicalEnglish || rawQuery;

  // Execute all real API queries + Web Search Grounding (+ optional ChatGPT cross-check) in parallel
  const [
    fdaLabelsSettled,
    fdaNdcSettled,
    rxNormSettled,
    dailyMedSettled,
    medlineSettled,
    pubmedSettled,
    sfdaSettled,
    webGroundingSettled,
    openAiRefSettled,
  ] = await Promise.allSettled([
    queryOpenFdaAllLabels(resolved.searchTerms),
    queryOpenFdaNdcDirectory(resolved.searchTerms),
    queryRxNormComprehensive(resolved.searchTerms),
    deps.fetchDailyMedMedia(primarySearchName, { maxImages: 4 }),
    deps.fetchRxNormAndMedlinePlus(primarySearchName),
    deps.fetchPubMedReferences(primarySearchName),
    deps.lookupSfdaOfficialPrice({ genericName: primarySearchName }),
    queryGeminiWebGrounding(rawQuery, primarySearchName, deps),
    useOpenAiReference
      ? queryOpenAiPharmacologyReference(rawQuery, primarySearchName)
      : Promise.resolve<OpenAiPharmacologyRefSummary>({
          status: 'empty',
          summaryText: '',
          modelId: '',
          errorNote: '',
        }),
  ]);

  const fdaLabels: OpenFdaLabelSummary =
    fdaLabelsSettled.status === 'fulfilled'
      ? fdaLabelsSettled.value
      : { totalFound: 0, labels: [], status: 'error', errorNote: 'Request failed' };

  const fdaNdc: OpenFdaNdcSummary =
    fdaNdcSettled.status === 'fulfilled'
      ? fdaNdcSettled.value
      : { status: 'error', totalFound: 0, variants: [], errorNote: 'Request failed' };

  const rxNorm: RxNormSummary =
    rxNormSettled.status === 'fulfilled'
      ? rxNormSettled.value
      : {
          status: 'error',
          rxcui: '',
          saltsAndForms: [],
          brandNames: [],
          clinicalDrugs: [],
          url: 'https://rxnav.nlm.nih.gov/',
          errorNote: 'Request failed',
        };

  const dailyMed =
    dailyMedSettled.status === 'fulfilled'
      ? dailyMedSettled.value
      : { setId: '', title: '', publishedDate: '', images: [] };

  const medline =
    medlineSettled.status === 'fulfilled'
      ? medlineSettled.value
      : { source: null, summary: '' };

  const pubmedRefs =
    pubmedSettled.status === 'fulfilled' ? pubmedSettled.value : [];

  const sfdaMeta =
    sfdaSettled.status === 'fulfilled' ? sfdaSettled.value : null;

  const webGrounding: WebGroundingSummary =
    webGroundingSettled.status === 'fulfilled'
      ? webGroundingSettled.value
      : { status: 'error', summaryText: '', groundingSources: [], errorNote: 'Request failed' };

  const openAiRef: OpenAiPharmacologyRefSummary =
    openAiRefSettled.status === 'fulfilled'
      ? openAiRefSettled.value
      : { status: 'error', summaryText: '', modelId: '', errorNote: 'Request failed' };

  // Build transparent Source Audit (reporting honestly what was accessed vs restricted)
  const sourceAudit: GenericSourceAuditEntry[] = [
    {
      id: 'openfda-label',
      name: 'U.S. OpenFDA Drug Labels',
      category: 'official_api',
      status: fdaLabels.status,
      recordCount: fdaLabels.labels.length,
      url: fdaLabels.labels[0]?.url || 'https://open.fda.gov/apis/drug/label/',
      noteAr:
        fdaLabels.status === 'success'
          ? `تم جلب ${fdaLabels.labels.length} نشرة رسمية (إجمالي مطابق: ${fdaLabels.totalFound})`
          : fdaLabels.status === 'error'
            ? `تعذر الاتصال مؤقتاً (${fdaLabels.errorNote})`
            : 'لم يُعثر على نشرات مطابقة في OpenFDA',
    },
    {
      id: 'openfda-ndc',
      name: 'OpenFDA NDC (الأملاح والأشكال والتركيزات)',
      category: 'official_api',
      status: fdaNdc.status,
      recordCount: fdaNdc.variants.length,
      url: 'https://open.fda.gov/apis/drug/ndc/',
      noteAr:
        fdaNdc.status === 'success'
          ? `تم استخراج ${fdaNdc.variants.length} صيغة/تركيز/اسم تجاري مسجل`
          : fdaNdc.status === 'error'
            ? `تعذر الاتصال مؤقتاً (${fdaNdc.errorNote})`
            : 'لا توجد سجلات NDC مطابقة',
    },
    {
      id: 'rxnorm',
      name: 'NIH RxNorm (الأملاح والأسماء التجارية)',
      category: 'official_api',
      status: rxNorm.status,
      recordCount: rxNorm.brandNames.length + rxNorm.saltsAndForms.length + rxNorm.clinicalDrugs.length,
      url: rxNorm.url,
      noteAr:
        rxNorm.status === 'success'
          ? `RxCUI ${rxNorm.rxcui}: ${rxNorm.saltsAndForms.length} صيغة/ملح · ${rxNorm.brandNames.length} اسم تجاري · ${rxNorm.clinicalDrugs.length} تركيبة`
          : rxNorm.status === 'error'
            ? `تعذر الاتصال (${rxNorm.errorNote})`
            : 'لم يُعثر على معرف RxCUI مباشر',
    },
    {
      id: 'dailymed',
      name: 'NIH DailyMed (SPL)',
      category: 'official_api',
      status: dailyMed.setId ? 'success' : 'empty',
      recordCount: dailyMed.setId ? 1 + dailyMed.images.length : 0,
      url: dailyMed.setId
        ? `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(dailyMed.setId)}`
        : 'https://dailymed.nlm.nih.gov/',
      noteAr: dailyMed.setId
        ? `تم توثيق ملف SPL${dailyMed.publishedDate ? ` (${dailyMed.publishedDate})` : ''}`
        : 'لم تتوفر وثيقة SPL مباشرة',
    },
    {
      id: 'medlineplus',
      name: 'NIH MedlinePlus Connect',
      category: 'official_api',
      status: medline.source || medline.summary ? 'success' : 'empty',
      recordCount: medline.source ? 1 : 0,
      url: medline.source?.url || 'https://medlineplus.gov/druginformation.html',
      noteAr: medline.source ? 'تم استرجاع ملخص سريري وإرشادات المريض' : 'لا يوجد رابط MedlinePlus مباشر لهذا المصطلح',
    },
    {
      id: 'pubmed',
      name: 'NCBI PubMed (أبحاث محكمة)',
      category: 'literature',
      status: pubmedRefs.length > 0 ? 'success' : 'empty',
      recordCount: pubmedRefs.length,
      url: pubmedRefs[0]?.url || 'https://pubmed.ncbi.nlm.nih.gov/',
      noteAr:
        pubmedRefs.length > 0
          ? `تم جلب ${pubmedRefs.length} دراسة/مرجع علمي محكم`
          : 'لم تُرجع نتائج PubMed مباشرة بالعنوان',
    },
    {
      id: 'sfda',
      name: 'الهيئة العامة للغذاء والدواء السعودية (SFDA)',
      category: 'regulatory_web',
      status: sfdaMeta?.status === 'official_found' || sfdaMeta?.product ? 'success' : 'empty',
      recordCount: sfdaMeta?.status === 'official_found' ? 1 : 0,
      url: sfdaMeta?.sourceUrl || 'https://www.sfda.gov.sa/',
      noteAr:
        sfdaMeta?.status === 'official_found'
          ? `تم العثور على سعر/تسجيل رسمي (${sfdaMeta.officialPrice} ${sfdaMeta.currency})`
          : sfdaMeta?.pharmacyPrices?.length
            ? `لم يثبت سعر SFDA رسمي مباشر (توفرت ${sfdaMeta.pharmacyPrices.length} إشارة مرجعية)`
            : 'لم يتم العثور على تسعير رسمي مطابق للاسم العام وحده (يختلف السعر حسب التركيز والشركة)',
    },
    {
      id: 'web-grounding',
      name: 'محرك البحث الطبي العالمي (EMA / WHO / DrugBank / NHS)',
      category: 'regulatory_web',
      status: webGrounding.status,
      recordCount: webGrounding.groundingSources.length,
      url: webGrounding.groundingSources[0]?.url || 'https://www.ema.europa.eu/',
      noteAr:
        webGrounding.status === 'success'
          ? `تم جمع ${webGrounding.groundingSources.length} رابطاً مرجعياً مباشراً عبر البحث الحي`
          : `تعذر إتمام البحث الشبكي (${webGrounding.errorNote || 'لا توجد نتائج'})`,
    },
    ...(enginePreference === 'chatgpt' || enginePreference === 'combined'
      ? [
          {
            id: 'openai-reference',
            name: 'ChatGPT / OpenAI (مراجعة دوائية ومقارنة الأسماء التجارية)',
            category: 'regulatory_web' as const,
            status:
              openAiRef.status === 'success'
                ? ('success' as const)
                : openAiRef.status === 'error'
                  ? ('error' as const)
                  : ('empty' as const),
            recordCount: openAiRef.status === 'success' ? 1 : 0,
            url: 'https://platform.openai.com/',
            noteAr:
              openAiRef.status === 'success'
                ? `تم التحقق والمقارنة الدوائية عبر نموذج OpenAI (${openAiRef.modelId})`
                : openAiRef.errorNote || 'مفتاح OPENAI_API_KEY غير مفعّل — تم الاعتماد على Gemini والمصادر الرسمية.',
          },
        ]
      : []),
    {
      id: 'restricted-monographs',
      name: 'قواعد بيانات مدفوعة/مغلقة (Martindale / البوابات المحمية لـ BNF الكامل)',
      category: 'restricted_db',
      status: 'restricted',
      recordCount: 0,
      noteAr:
        'لا يمكن الوصول المباشر إليها تقنياً لكونها مصادر باشتراك/محمية؛ تم الاكتفاء بالمصادر المفتوحة والملخصات الموثقة فقط.',
    },
  ];

  // Compile externalSources cleanly without fabricating links
  const externalSources: GenericExternalSourceRef[] = [];
  const seenUrls = new Set<string>();
  const pushSource = (src: GenericExternalSourceRef | null | undefined) => {
    if (!src) return;
    const clean = deps.sanitizeHttpUrl(src.url || '');
    if (!clean || seenUrls.has(clean)) return;
    seenUrls.add(clean);
    externalSources.push({ ...src, url: clean });
  };

  for (const lbl of fdaLabels.labels.slice(0, 3)) {
    pushSource({
      sourceName: `U.S. FDA / DailyMed${lbl.brandNames[0] ? ` (${lbl.brandNames[0]})` : ''}`,
      sourceType: deps.inferSourceType(lbl.url, 'FDA DailyMed'),
      publicationTitle: `${lbl.genericNames[0] || primarySearchName} — Official Prescribing Information`,
      url: lbl.url,
      publishedDate: lbl.effectiveDate,
      supportedSections: [
        'الجرعات والأشكال الدوائية',
        'الاستخدامات والموانع',
        'التحذيرات والتداخلات',
        'الحركية الدوائية',
      ],
    });
  }
  pushSource(medline.source);
  for (const pm of pubmedRefs) pushSource(pm);
  if (sfdaMeta?.sourceUrl) {
    pushSource({
      sourceName: sfdaMeta.sourceName || 'SFDA',
      sourceType: 'Other',
      publicationTitle: `SFDA Registry — ${primarySearchName}`,
      url: sfdaMeta.sourceUrl,
      publishedDate: sfdaMeta.updatedAt || '',
      supportedSections: ['التسجيل والتسعير السعودي (SFDA)'],
    });
  }
  for (const ws of webGrounding.groundingSources) pushSource(ws);

  const primaryLabel = fdaLabels.labels[0] || null;
  const englishSections: Record<string, string> = {};
  if (primaryLabel) {
    const putEn = (k: string, v: string) => {
      if (v.trim()) englishSections[k] = v.trim();
    };
    putEn('indications', primaryLabel.indications);
    putEn('dosage', primaryLabel.dosage);
    putEn('contraindications', primaryLabel.contraindications);
    putEn('warningsAndPrecautions', primaryLabel.warnings);
    putEn('adverseReactions', primaryLabel.adverse);
    putEn('interactions', primaryLabel.interactions);
    putEn('mechanismOfAction', primaryLabel.mechanism);
    putEn('pharmacodynamics', primaryLabel.pharmacodynamics);
    putEn('pharmacokinetics', primaryLabel.pharmacokinetics);
    putEn('pregnancy', primaryLabel.pregnancy);
    putEn('lactation', primaryLabel.lactation);
    putEn('pediatricUse', primaryLabel.pediatricUse);
    putEn('geriatricUse', primaryLabel.geriatricUse);
    putEn('overdose', primaryLabel.overdosage);
    if (primaryLabel.boxedWarning) putEn('boxedWarning', primaryLabel.boxedWarning);
  }

  // Build compact evidence packet for AI Arabic synthesis
  const fdaLabelsSummaryText = fdaLabels.labels
    .slice(0, 4)
    .map(
      (l, idx) => `
[FDA LABEL #${idx + 1} | Effective: ${l.effectiveDate || 'n/a'} | URL: ${l.url}]
Brand(s): ${l.brandNames.join(', ')}
Generic(s): ${l.genericNames.join(', ')}
Substances/Salts: ${l.substances.join(', ')}
Dosage Forms: ${l.dosageForms.join(', ')} | Routes: ${l.routes.join(', ')}
Manufacturers: ${l.manufacturers.join(', ')}
How Supplied: ${l.howSupplied}
Inactive Ingredients: ${l.inactiveIngredients}
Boxed Warning: ${l.boxedWarning}
Indications: ${l.indications}
Dosage & Admin: ${l.dosage}
Contraindications: ${l.contraindications}
Warnings: ${l.warnings}
Adverse: ${l.adverse}
Interactions: ${l.interactions}
Mechanism: ${l.mechanism}
Pharmacodynamics: ${l.pharmacodynamics}
Pharmacokinetics: ${l.pharmacokinetics}
Pregnancy: ${l.pregnancy} | Lactation: ${l.lactation}
Pediatric: ${l.pediatricUse} | Geriatric: ${l.geriatricUse}
Specific Populations: ${l.specificPopulations}
Overdose: ${l.overdosage}`
    )
    .join('\n');

  const ndcSummaryText = fdaNdc.variants
    .slice(0, 20)
    .map(
      (v) =>
        `- ${v.genericName} | Brand: ${v.brandName || 'Generic'} | Form: ${v.dosageForm} | Route: ${v.route} | Labeler: ${v.labeler} | Active: ${v.activeIngredients
          .map((i) => `${i.name} ${i.strength}`)
          .join(' + ')}`
    )
    .join('\n');

  const categoriesContext =
    existingCategories.length > 0
      ? `EXISTING PHARMACOLOGY CATEGORIES IN USER DATABASE:\n${existingCategories
          .map(
            (c) =>
              `- id="${c.id}" | pathAr="${c.pathAr || c.nameAr || ''}" | pathEn="${c.pathEn || c.nameEn || ''}"`
          )
          .join('\n')}`
      : 'No existing categories in user database yet.';

  const synthesisPrompt = `
You are a senior clinical pharmacology research synthesizer helping a pharmacist populate a complete, reliable Drug Profile via Comprehensive Generic Name Search.

USER QUERIED GENERIC NAME: "${rawQuery}"
CANONICAL ENGLISH NAME: "${primarySearchName}"

=== EVIDENCE COLLECTED FROM REAL AUTHORITATIVE SOURCES ===
[1] OPENFDA DRUG LABELS (${fdaLabels.labels.length} retrieved):
${fdaLabelsSummaryText || 'No OpenFDA labels returned.'}

[2] OPENFDA NDC VARIANTS / SALTS / FORMS / STRENGTHS (${fdaNdc.variants.length} unique variants):
${ndcSummaryText || 'No OpenFDA NDC records returned.'}

[3] NIH RXNORM CONCEPT DATA:
- Salts / Ingredients (PIN/IN): ${rxNorm.saltsAndForms.join(', ') || 'none'}
- US Brand Names (BN): ${rxNorm.brandNames.join(', ') || 'none'}
- Clinical Drug Forms/Strengths (SCD/SBD): ${rxNorm.clinicalDrugs.join(' ; ') || 'none'}

[4] NIH MEDLINEPLUS SUMMARY:
${medline.summary || 'Not available'}

[5] SFDA LOOKUP:
${sfdaMeta ? JSON.stringify({ status: sfdaMeta.status, officialPrice: sfdaMeta.officialPrice, currency: sfdaMeta.currency, updatedAt: sfdaMeta.updatedAt, registrationNumber: sfdaMeta.registrationNumber, product: sfdaMeta.product, pharmacyPrices: sfdaMeta.pharmacyPrices }) : 'Not available'}

[6] LIVE WEB RESEARCH DIGEST (EMA, WHO, DrugBank, International Brands, Food Interactions, Discrepancies):
${webGrounding.summaryText || 'Live web grounding digest unavailable.'}

${openAiRef.summaryText ? `[6B] CHATGPT (OPENAI ${openAiRef.modelId}) CROSS-CHECK DIGEST:\n${openAiRef.summaryText}\n` : ''}
[7] ${categoriesContext}

=== STRICT SCIENTIFIC & PHARMACY SAFETY RULES ===
1. LANGUAGE & IDENTITY EXCEPTION:
   - "genericName" MUST be STRICT ENGLISH ONLY (e.g. "Amoxicillin" or "Amoxicillin / Clavulanic Acid"). NEVER include Arabic words in "genericName".
   - "brandName" MUST be STRICT ENGLISH ONLY using the exact primary/originator English trade name (e.g. "Amoxil" or "Augmentin"). NEVER include Arabic words like "متعدد" in "brandName".
   - Write ALL OTHER clinical descriptions, classifications, forms, routes, administration notes, warnings, side effects, interactions, countries, and pharmacist notes in clear, precise **Arabic** medical terminology, keeping exact numeric doses/units intact and preserving key receptor/enzyme/salt terms in English in parentheses only where clinically clarifying.
2. NEVER ASSUME ONE DOSE FROM GENERIC NAME ALONE: Clearly explain dosing differences across strengths, salts (if any), and dosage forms (e.g., oral tablet vs ER vs IV vs pediatric suspension) in "dosage", "adultDose", "pediatricDose", AND in the structured "formulations" array.
3. PRESERVE REFERENCE DISCREPANCIES: If FDA, EMA, WHO, or other sources differ (e.g., max dose, pediatric age cutoff, pregnancy advice, salt equivalence), explicitly document the conflict in "discrepancies[]" instead of inventing a single unified answer.
4. NEVER FABRICATE: Do not invent prices, manufacturers, registration numbers, or source URLs. Leave missing single-product fields empty "" if uncertain (full international brands go in "internationalBrands[]").
5. ALL 20 PHARMACOLOGY DOMAINS: Cover genericName (+ normalizedVariants/salts), internationalBrands (with country & manufacturer), activeIngredients & fullComposition & excipients, formulations (strengths/forms/salts), pharmacological classification (categorySuggestion), mechanismOfAction (+ pharmacodynamics), indications, dosing/administration (all dose fields + differences by concentration/form), contraindications, warningsAndPrecautions, sideEffects & adverseReactions, drug interactions, foodInteractions, pregnancy & lactation, pediatricUse & geriatricUse (+ renal/hepatic), pharmacokinetics, manufacturers, priceReferences (only when reliably verified & dated), recommendedAlternatives (sharing active ingredient + strength + dosage form), and confirmedFields vs fieldsNeedingReview.

Output ONLY a single valid JSON object (no markdown fences):
{
  "genericName": "STRICT ENGLISH ONLY canonical generic name (e.g. Amoxicillin)",
  "normalizedVariants": ["list of salts/esters/hydrates/variants found e.g. Amoxicillin trihydrate, Amoxicillin sodium"],
  "brandName": "STRICT ENGLISH ONLY originator/primary brand name (e.g. Amoxil)",
  "activeIngredients": [{ "name": "English active ingredient name", "strength": "common representative strength or empty", "unit": "mg/g/ml or empty", "percentage": "" }],
  "fullComposition": "Arabic summary of active ingredient(s), salts, and formulation variants",
  "excipients": "Arabic list of common inactive excipients noted in official labels ONLY if found, else empty",
  "strength": "Arabic/numeric summary of all available clinical strengths e.g. 250 ملغ، 500 ملغ، 875 ملغ، 125 ملغ/5 مل",
  "dosageForm": "Arabic summary of all available dosage forms e.g. أقراص، كبسولات، معلق فموي، حقن وريدية",
  "packSize": "Arabic common pack sizes if documented, else empty",
  "administration": "Routes of administration in Arabic (فموي / وريدي / عضلي ...)",
  "dosage": "Comprehensive Arabic summary explaining dosing differences across concentrations, salts, and dosage forms",
  "adultDose": "Arabic adult dose stratified by indication & strength/form",
  "pediatricDose": "Arabic pediatric dose stratified by age/weight & formulation",
  "weightBasedDose": "Arabic mg/kg/day dosing if applicable",
  "geriatricDose": "Arabic geriatric adjustment if applicable",
  "renalDose": "Arabic renal dosing adjustments (CrCl/eGFR)",
  "hepaticDose": "Arabic hepatic dosing adjustments",
  "dosingFrequency": "Arabic dosing intervals across formulations",
  "treatmentDuration": "Arabic typical treatment duration by indication",
  "maxDose": "Arabic maximum daily dose (noting differences if immediate vs extended release)",
  "administrationInstructions": "Arabic administration instructions INCLUDING food/timing instructions",
  "overdoseManagement": "Arabic overdose management",
  "mechanismOfAction": "Arabic mechanism of action",
  "pharmacodynamics": "Arabic pharmacodynamics",
  "pharmacokinetics": "Arabic pharmacokinetics (ADME, bioavailability, half-life, protein binding, excretion)",
  "indications": "Arabic approved therapeutic indications",
  "contraindications": "Arabic contraindications",
  "warningsAndPrecautions": "Arabic key warnings, boxed warnings, and precautions",
  "sideEffects": "Arabic common side effects",
  "adverseReactions": "Arabic serious/rare adverse reactions",
  "pregnancy": "Arabic pregnancy safety guidance (FDA/EMA)",
  "lactation": "Arabic breastfeeding/lactation guidance",
  "pediatricUse": "Arabic pediatric use notes",
  "geriatricUse": "Arabic geriatric use notes",
  "renalImpairment": "Arabic use in renal impairment",
  "hepaticImpairment": "Arabic use in hepatic impairment",
  "overdose": "Arabic toxicity/overdose presentation",
  "monitoringParameters": "Arabic lab/clinical monitoring parameters",
  "foodInteractions": "Arabic detailed food, beverage, alcohol, and meal-timing interactions",
  "interactions": [
    {
      "interactingSubstance": "English drug/class name",
      "severity": "major|moderate|minor|info",
      "mechanism": "Arabic mechanism",
      "effect": "Arabic clinical effect",
      "recommendation": "Arabic pharmacist guidance",
      "description": "Arabic concise summary"
    }
  ],
  "manufacturer": "Primary/originator manufacturer (e.g. GSK) if documented, else concise list",
  "marketingCompany": "Marketing authorization holder if documented, else empty",
  "countryOfOrigin": "Origin country if clearly documented, else empty",
  "registrationNumber": "Verified SFDA/official registration number ONLY if present in data, else empty",
  "price": "Verified numeric official price ONLY if present in SFDA/verified data, else empty",
  "currency": "SAR or verified currency ONLY if price provided, else empty",
  "pharmacistNotes": "Arabic key clinical pearls for dispensing pharmacist",
  "categorySuggestion": {
    "matchedCategoryId": "exact id from EXISTING PHARMACOLOGY CATEGORIES or null",
    "matchedCategoryPath": "pathAr or empty",
    "suggestedMainAr": "",
    "suggestedMainEn": "",
    "suggestedSubAr": "",
    "suggestedSubEn": "",
    "suggestedNestedAr": "",
    "suggestedNestedEn": "",
    "reason": "Arabic rationale for pharmacological classification"
  },
  "suggestedAlternativesNote": "Arabic note on bioequivalent & same-ingredient/strength/form alternatives",
  "formulations": [
    {
      "saltOrVariant": "e.g. Amoxicillin trihydrate",
      "dosageForm": "Arabic & English e.g. كبسولات / Capsules",
      "strength": "e.g. 500 mg",
      "route": "فموي / Oral",
      "dosingNote": "Arabic specific dosing note for this form/strength",
      "brands": ["Brand1", "Brand2"]
    }
  ],
  "internationalBrands": [
    {
      "brandName": "Trade name",
      "country": "Country in Arabic (e.g. السعودية، مصر، الأردن، الولايات المتحدة، بريطانيا)",
      "manufacturer": "Manufacturer name or غير محدد",
      "dosageForm": "Optional form",
      "strength": "Optional strength",
      "sourceName": "Source where brand was documented"
    }
  ],
  "discrepancies": [
    {
      "topic": "Arabic topic where references differ",
      "summaryAr": "Arabic summary of the clinical difference",
      "detailsBySource": [
        { "sourceName": "FDA / DailyMed", "statementAr": "..." },
        { "sourceName": "EMA / NHS", "statementAr": "..." }
      ]
    }
  ],
  "priceReferences": [
    {
      "countryOrMarket": "e.g. السعودية (SFDA)",
      "priceText": "e.g. 18.50",
      "currency": "SAR",
      "isOfficial": true,
      "sourceName": "Source name",
      "updatedAt": "YYYY-MM-DD or empty"
    }
  ],
  "recommendedAlternatives": [
    {
      "genericName": "Same active ingredient or salt variant",
      "brandExample": "Example brand if documented",
      "strength": "Matching strength",
      "dosageForm": "Matching dosage form",
      "matchType": "exact_ingredient_form_strength|same_ingredient_variant",
      "noteAr": "Arabic pharmacist comparison note"
    }
  ],
  "confirmedFields": ["list of field keys strongly backed by retrieved official sources"],
  "fieldsNeedingReview": ["list of field keys needing pharmacist verification or differing by product/region"],
  "confidence": "high|medium|low",
  "confidenceScore": 85,
  "confidenceReason": "Arabic explanation of evidence coverage & what needs pharmacist review"
}
`.trim();

  type RawSynthesis = Partial<GenericResearchResultPayload>;
  let parsed: RawSynthesis | null = null;
  let aiMeta: AiExecutionMeta | null = null;

  try {
    const routed = await routeFreeAiTextJson<RawSynthesis>({
      systemPrompt:
        'You are a senior clinical pharmacology research synthesizer. Output ONLY valid JSON strictly grounded in the retrieved official drug evidence without fabricating any data.',
      userPrompt: synthesisPrompt,
      enginePreference,
      taskComplexity: 'complex',
      preferredModelId,
      mergeCombinedResults: (primary, secondary) => {
        const mergeUniqueByKey = <Item>(
          a: Item[] | undefined,
          b: Item[] | undefined,
          keyFn: (item: Item) => string
        ): Item[] => {
          const out: Item[] = [];
          const seen = new Set<string>();
          for (const item of [...(a || []), ...(b || [])]) {
            if (!item) continue;
            const k = keyFn(item).toLowerCase().trim();
            if (!k || seen.has(k)) continue;
            seen.add(k);
            out.push(item);
          }
          return out;
        };

        const mergedBrands = mergeUniqueByKey(
          primary.internationalBrands,
          secondary.internationalBrands,
          (b) => `${b.brandName}|${b.country}`
        );
        const mergedForms = mergeUniqueByKey(
          primary.formulations,
          secondary.formulations,
          (f) => `${f.saltOrVariant}|${f.dosageForm}|${f.strength}`
        );
        const mergedInteractions = mergeUniqueByKey(
          primary.interactions,
          secondary.interactions,
          (x) => x.interactingSubstance
        );
        const mergedDiscrepancies = mergeUniqueByKey(
          primary.discrepancies,
          secondary.discrepancies,
          (d) => d.topic
        );
        const mergedAlts = mergeUniqueByKey(
          primary.recommendedAlternatives,
          secondary.recommendedAlternatives,
          (a) => `${a.genericName}|${a.brandExample || ''}|${a.strength}`
        );
        const mergedVariants = Array.from(
          new Set([
            ...(primary.normalizedVariants || []),
            ...(secondary.normalizedVariants || []),
          ])
        );
        const mergedConfirmed = Array.from(
          new Set([
            ...(primary.confirmedFields || []),
            ...(secondary.confirmedFields || []),
          ])
        );
        const mergedReview = Array.from(
          new Set([
            ...(primary.fieldsNeedingReview || []),
            ...(secondary.fieldsNeedingReview || []),
          ])
        );

        const pickStr = (a?: string, b?: string) => {
          const ca = (a || '').trim();
          const cb = (b || '').trim();
          if (!ca) return cb;
          if (!cb) return ca;
          return ca;
        };

        return {
          data: {
            ...secondary,
            ...primary,
            genericName: pickStr(primary.genericName, secondary.genericName),
            brandName: pickStr(primary.brandName, secondary.brandName),
            fullComposition: pickStr(primary.fullComposition, secondary.fullComposition),
            excipients: pickStr(primary.excipients, secondary.excipients),
            dosage: pickStr(primary.dosage, secondary.dosage),
            adultDose: pickStr(primary.adultDose, secondary.adultDose),
            pediatricDose: pickStr(primary.pediatricDose, secondary.pediatricDose),
            indications: pickStr(primary.indications, secondary.indications),
            contraindications: pickStr(primary.contraindications, secondary.contraindications),
            warningsAndPrecautions: pickStr(primary.warningsAndPrecautions, secondary.warningsAndPrecautions),
            sideEffects: pickStr(primary.sideEffects, secondary.sideEffects),
            adverseReactions: pickStr(primary.adverseReactions, secondary.adverseReactions),
            mechanismOfAction: pickStr(primary.mechanismOfAction, secondary.mechanismOfAction),
            pharmacokinetics: pickStr(primary.pharmacokinetics, secondary.pharmacokinetics),
            foodInteractions: pickStr(primary.foodInteractions, secondary.foodInteractions),
            pharmacistNotes: pickStr(primary.pharmacistNotes, secondary.pharmacistNotes),
            suggestedAlternativesNote: pickStr(
              primary.suggestedAlternativesNote,
              secondary.suggestedAlternativesNote
            ),
            normalizedVariants: mergedVariants,
            formulations: mergedForms,
            internationalBrands: mergedBrands,
            interactions: mergedInteractions,
            discrepancies: mergedDiscrepancies,
            recommendedAlternatives: mergedAlts,
            confirmedFields: mergedConfirmed,
            fieldsNeedingReview: mergedReview,
          },
          comparisonNoteAr: `تمت مقارنة ودمج النتائج بين المحركين (${mergedForms.length} صيغة/تركيز، ${mergedBrands.length} اسماً تجارياً دولياً، و${mergedInteractions.length} تداخلاً دوائياً) مع الإحالة للمصادر الأولية المرفقة.`,
        };
      },
      geminiCaller: async (geminiClient, modelId) => {
        const response = await geminiClient.models.generateContent({
          model: modelId,
          contents: synthesisPrompt,
          config: {
            responseMimeType: 'application/json',
            thinkingConfig: {
              thinkingLevel:
                modelId === deps.fallbackModelId ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
            },
          },
        });
        return response.text;
      },
      timeoutMs: 36_000,
    });
    parsed = routed.data;
    aiMeta = routed.meta;
  } catch (err) {
    console.warn(
      '[Generic Research AI Synthesis Warning]:',
      err instanceof Error ? err.message.slice(0, 180) : String(err)
    );
  }

  // Deterministic fallback fields from OpenFDA / RxNorm / SFDA if AI synthesis failed or left gaps
  const fallbackBrands = Array.from(
    new Set([
      ...fdaLabels.labels.flatMap((l) => l.brandNames),
      ...rxNorm.brandNames,
      ...fdaNdc.variants.map((v) => v.brandName).filter(Boolean),
    ])
  ).slice(0, 20);

  const fallbackForms = Array.from(
    new Set([
      ...fdaLabels.labels.flatMap((l) => l.dosageForms),
      ...fdaNdc.variants.map((v) => v.dosageForm).filter(Boolean),
    ])
  ).slice(0, 10);

  const fallbackManufacturers = Array.from(
    new Set([
      ...fdaLabels.labels.flatMap((l) => l.manufacturers),
      ...fdaNdc.variants.map((v) => v.labeler).filter(Boolean),
    ])
  ).slice(0, 8);

  const fallbackFormulationsFromNdc: GenericResearchFormulation[] = [];
  const seenNdcKey = new Set<string>();
  for (const v of fdaNdc.variants) {
    const strengthStr = v.activeIngredients.map((i) => i.strength).filter(Boolean).join(' / ');
    const key = `${v.genericName}|${v.dosageForm}|${strengthStr}`.toLowerCase();
    if (seenNdcKey.has(key)) continue;
    seenNdcKey.add(key);
    fallbackFormulationsFromNdc.push({
      saltOrVariant: v.genericName || primarySearchName,
      dosageForm: v.dosageForm || 'غير محدد',
      strength: strengthStr || 'تركيز متعدد',
      route: v.route || '',
      dosingNote: 'راجع نشرة المستحضر المحدد قبل صرف الجرعة.',
      brands: v.brandName ? [v.brandName] : [],
      sourceName: 'OpenFDA NDC',
    });
    if (fallbackFormulationsFromNdc.length >= 12) break;
  }

  const validSeverity = new Set(['major', 'moderate', 'minor', 'info']);
  const primarySrc = externalSources[0];
  const interactions = (Array.isArray(parsed?.interactions) ? parsed.interactions : [])
    .filter((i) => i && i.interactingSubstance && (i.description || i.effect || i.mechanism))
    .slice(0, 12)
    .map((i) => ({
      interactingSubstance: String(i.interactingSubstance).trim(),
      severity: (validSeverity.has(String(i.severity))
        ? i.severity
        : 'moderate') as 'major' | 'moderate' | 'minor' | 'info',
      description:
        String(i.description || '').trim() ||
        [i.mechanism, i.effect, i.recommendation].filter(Boolean).join(' — '),
      mechanism: i.mechanism ? String(i.mechanism).trim() : undefined,
      effect: i.effect ? String(i.effect).trim() : undefined,
      recommendation: i.recommendation ? String(i.recommendation).trim() : undefined,
      sourceName: primarySrc?.sourceName || 'مصادر دوائية موثوقة',
      sourceUrl: primarySrc?.url || '',
    }));

  const foodInteractionsText = String(parsed?.foodInteractions || '').trim();
  const baseAdminInstructions = String(parsed?.administrationInstructions || '').trim();
  const mergedAdminInstructions =
    foodInteractionsText && !baseAdminInstructions.includes(foodInteractionsText.slice(0, 30))
      ? [baseAdminInstructions, `التداخلات الغذائية والطعام: ${foodInteractionsText}`]
          .filter(Boolean)
          .join('\n')
      : baseAdminInstructions || (foodInteractionsText ? `التداخلات الغذائية والطعام: ${foodInteractionsText}` : '');

  const cleanIngredients =
    Array.isArray(parsed?.activeIngredients) && parsed.activeIngredients.length > 0
      ? parsed.activeIngredients
          .filter((i) => i?.name?.trim())
          .map((i) => ({
            name: String(i.name).trim(),
            strength: String(i.strength || '').trim(),
            unit: i.unit ? String(i.unit).trim() : undefined,
            percentage: i.percentage ? String(i.percentage).trim() : undefined,
          }))
      : [{ name: primarySearchName, strength: '' }];

  const officialSfdaPrice =
    sfdaMeta?.status === 'official_found' && sfdaMeta.officialPrice ? sfdaMeta.officialPrice : '';
  const priceRefs: GenericPriceReference[] = Array.isArray(parsed?.priceReferences)
    ? parsed.priceReferences
        .filter((p) => p?.priceText && p?.countryOrMarket)
        .map((p) => ({
          countryOrMarket: String(p.countryOrMarket).trim(),
          priceText: String(p.priceText).trim(),
          currency: String(p.currency || '').trim(),
          isOfficial: Boolean(p.isOfficial),
          sourceName: String(p.sourceName || '').trim() || 'مرجع تسعير',
          sourceUrl: p.sourceUrl ? deps.sanitizeHttpUrl(p.sourceUrl) : undefined,
          updatedAt: p.updatedAt ? String(p.updatedAt).trim() : undefined,
        }))
    : [];

  if (officialSfdaPrice && !priceRefs.some((p) => p.isOfficial && p.currency === 'SAR')) {
    priceRefs.unshift({
      countryOrMarket: 'السعودية (SFDA)',
      priceText: officialSfdaPrice,
      currency: sfdaMeta?.currency || 'SAR',
      isOfficial: true,
      sourceName: sfdaMeta?.sourceName || 'SFDA',
      sourceUrl: sfdaMeta?.sourceUrl || undefined,
      updatedAt: sfdaMeta?.updatedAt || undefined,
    });
  }
  if (sfdaMeta?.pharmacyPrices?.length) {
    for (const pp of sfdaMeta.pharmacyPrices.slice(0, 2)) {
      priceRefs.push({
        countryOrMarket: `السعودية (${pp.pharmacyName})`,
        priceText: pp.price,
        currency: pp.currency || 'SAR',
        isOfficial: false,
        sourceName: `${pp.pharmacyName} (سعر صيدلية غير رسمي)`,
        sourceUrl: pp.url || undefined,
      });
    }
  }

  const formulations: GenericResearchFormulation[] =
    Array.isArray(parsed?.formulations) && parsed.formulations.length > 0
      ? parsed.formulations
          .filter((f) => f && (f.dosageForm || f.strength || f.saltOrVariant))
          .slice(0, 20)
          .map((f) => ({
            saltOrVariant: String(f.saltOrVariant || primarySearchName).trim(),
            dosageForm: String(f.dosageForm || '').trim(),
            strength: String(f.strength || '').trim(),
            route: String(f.route || '').trim(),
            dosingNote: String(f.dosingNote || '').trim(),
            brands: Array.isArray(f.brands) ? f.brands.map((b) => String(b).trim()).filter(Boolean) : [],
            sourceName: f.sourceName ? String(f.sourceName).trim() : undefined,
          }))
      : fallbackFormulationsFromNdc;

  const internationalBrands: GenericInternationalBrand[] =
    Array.isArray(parsed?.internationalBrands) && parsed.internationalBrands.length > 0
      ? parsed.internationalBrands
          .filter((b) => b?.brandName?.trim())
          .slice(0, 30)
          .map((b) => ({
            brandName: String(b.brandName).trim(),
            country: String(b.country || 'غير محدد').trim(),
            manufacturer: String(b.manufacturer || 'غير محدد').trim(),
            dosageForm: b.dosageForm ? String(b.dosageForm).trim() : undefined,
            strength: b.strength ? String(b.strength).trim() : undefined,
            sourceName: b.sourceName ? String(b.sourceName).trim() : undefined,
          }))
      : fallbackBrands.map((b) => ({
          brandName: b,
          country: 'الولايات المتحدة / دولي',
          manufacturer: fallbackManufacturers[0] || 'غير محدد',
          sourceName: 'OpenFDA / RxNorm',
        }));

  const discrepancies: GenericReferenceDiscrepancy[] = Array.isArray(parsed?.discrepancies)
    ? parsed.discrepancies
        .filter((d) => d?.topic && d?.summaryAr)
        .slice(0, 8)
        .map((d) => ({
          topic: String(d.topic).trim(),
          summaryAr: String(d.summaryAr).trim(),
          detailsBySource: Array.isArray(d.detailsBySource)
            ? d.detailsBySource
                .filter((x) => x?.sourceName && x?.statementAr)
                .map((x) => ({
                  sourceName: String(x.sourceName).trim(),
                  statementAr: String(x.statementAr).trim(),
                  url: x.url ? deps.sanitizeHttpUrl(x.url) : undefined,
                }))
            : [],
        }))
    : [];

  const recommendedAlternatives: GenericRecommendedAlternative[] = Array.isArray(
    parsed?.recommendedAlternatives
  )
    ? parsed.recommendedAlternatives
        .filter((a) => a?.genericName)
        .slice(0, 12)
        .map((a) => ({
          genericName: String(a.genericName).trim(),
          brandExample: a.brandExample ? String(a.brandExample).trim() : undefined,
          strength: String(a.strength || '').trim(),
          dosageForm: String(a.dosageForm || '').trim(),
          matchType:
            a.matchType === 'exact_ingredient_form_strength'
              ? 'exact_ingredient_form_strength'
              : 'same_ingredient_variant',
          noteAr: String(a.noteAr || '').trim(),
        }))
    : [];

  const confirmedSet = new Set<string>(
    Array.isArray(parsed?.confirmedFields) ? parsed.confirmedFields.map(String) : []
  );
  const reviewSet = new Set<string>(
    Array.isArray(parsed?.fieldsNeedingReview) ? parsed.fieldsNeedingReview.map(String) : []
  );
  // Generic search always requires reviewing brand/price/dosage specifics before saving one product
  reviewSet.add('dosage');
  reviewSet.add('brandName');
  if (!officialSfdaPrice) reviewSet.add('price');
  if (!String(parsed?.registrationNumber || sfdaMeta?.registrationNumber || '').trim()) {
    reviewSet.add('registrationNumber');
  }

  const succeededApiCount = sourceAudit.filter((s) => s.status === 'success').length;
  const computedConfidence: 'high' | 'medium' | 'low' =
    parsed?.confidence === 'high' || parsed?.confidence === 'medium' || parsed?.confidence === 'low'
      ? parsed.confidence
      : succeededApiCount >= 4
        ? 'high'
        : succeededApiCount >= 2
          ? 'medium'
          : 'low';

  const rawScore = Number(parsed?.confidenceScore) || (succeededApiCount >= 4 ? 86 : succeededApiCount >= 2 ? 70 : 48);
  const confidenceScore = Math.max(10, Math.min(98, Math.round(rawScore)));

  const cleanGenericName = sanitizeEnglishIdentityField(
    parsed?.genericName || primarySearchName,
    primarySearchName
  );
  const cleanBrandName = sanitizeEnglishIdentityField(
    parsed?.brandName || fallbackBrands[0] || '',
    fallbackBrands[0] || ''
  );

  // Build candidate dictionary for automatic medical Arabic translation of any remaining English fields
  // (NEVER sends genericName, brandName, barcode, registrationNumber, price, currency)
  const rawFieldsToTranslate: Record<string, string | undefined> = {
    fullComposition: String(parsed?.fullComposition || '').trim() || cleanIngredients.map((i) => i.name).join(' + '),
    excipients: String(parsed?.excipients || primaryLabel?.inactiveIngredients || '').trim(),
    strength: String(parsed?.strength || '').trim(),
    dosageForm: String(parsed?.dosageForm || fallbackForms.join('، ') || '').trim(),
    packSize: String(parsed?.packSize || sfdaMeta?.product?.packSize || '').trim(),
    administration: String(parsed?.administration || primaryLabel?.routes.join('، ') || '').trim(),
    dosage: String(parsed?.dosage || primaryLabel?.dosage?.slice(0, 750) || '').trim(),
    adultDose: String(parsed?.adultDose || '').trim(),
    pediatricDose: String(parsed?.pediatricDose || '').trim(),
    weightBasedDose: String(parsed?.weightBasedDose || '').trim(),
    geriatricDose: String(parsed?.geriatricDose || '').trim(),
    renalDose: String(parsed?.renalDose || '').trim(),
    hepaticDose: String(parsed?.hepaticDose || '').trim(),
    dosingFrequency: String(parsed?.dosingFrequency || '').trim(),
    treatmentDuration: String(parsed?.treatmentDuration || '').trim(),
    maxDose: String(parsed?.maxDose || '').trim(),
    administrationInstructions: mergedAdminInstructions,
    overdoseManagement: String(parsed?.overdoseManagement || '').trim(),
    mechanismOfAction: String(parsed?.mechanismOfAction || primaryLabel?.mechanism?.slice(0, 700) || '').trim(),
    pharmacodynamics: String(parsed?.pharmacodynamics || primaryLabel?.pharmacodynamics?.slice(0, 600) || '').trim(),
    pharmacokinetics: String(parsed?.pharmacokinetics || primaryLabel?.pharmacokinetics?.slice(0, 700) || '').trim(),
    indications: String(parsed?.indications || primaryLabel?.indications?.slice(0, 700) || '').trim(),
    contraindications: String(parsed?.contraindications || primaryLabel?.contraindications?.slice(0, 700) || '').trim(),
    warningsAndPrecautions: String(parsed?.warningsAndPrecautions || primaryLabel?.warnings?.slice(0, 700) || '').trim(),
    sideEffects: String(parsed?.sideEffects || '').trim(),
    adverseReactions: String(parsed?.adverseReactions || primaryLabel?.adverse?.slice(0, 700) || '').trim(),
    pregnancy: String(parsed?.pregnancy || primaryLabel?.pregnancy?.slice(0, 600) || '').trim(),
    lactation: String(parsed?.lactation || primaryLabel?.lactation?.slice(0, 600) || '').trim(),
    pediatricUse: String(parsed?.pediatricUse || primaryLabel?.pediatricUse?.slice(0, 600) || '').trim(),
    geriatricUse: String(parsed?.geriatricUse || primaryLabel?.geriatricUse?.slice(0, 600) || '').trim(),
    renalImpairment: String(parsed?.renalImpairment || '').trim(),
    hepaticImpairment: String(parsed?.hepaticImpairment || '').trim(),
    overdose: String(parsed?.overdose || primaryLabel?.overdosage?.slice(0, 600) || '').trim(),
    monitoringParameters: String(parsed?.monitoringParameters || '').trim(),
    foodInteractions: foodInteractionsText,
    countryOfOrigin: String(parsed?.countryOfOrigin || sfdaMeta?.product?.countryOfOrigin || '').trim(),
    pharmacistNotes: String(parsed?.pharmacistNotes || '').trim(),
    suggestedAlternativesNote: String(parsed?.suggestedAlternativesNote || '').trim(),
    cat_matchedPath: parsed?.categorySuggestion?.matchedCategoryPath || '',
    cat_mainAr: parsed?.categorySuggestion?.suggestedMainAr || '',
    cat_subAr: parsed?.categorySuggestion?.suggestedSubAr || '',
    cat_nestedAr: parsed?.categorySuggestion?.suggestedNestedAr || '',
    cat_reason: parsed?.categorySuggestion?.reason || '',
  };

  formulations.forEach((f, idx) => {
    rawFieldsToTranslate[`form_df_${idx}`] = f.dosageForm;
    rawFieldsToTranslate[`form_rt_${idx}`] = f.route;
    rawFieldsToTranslate[`form_dn_${idx}`] = f.dosingNote;
  });
  internationalBrands.forEach((b, idx) => {
    rawFieldsToTranslate[`ib_co_${idx}`] = b.country;
    if (b.dosageForm) rawFieldsToTranslate[`ib_df_${idx}`] = b.dosageForm;
  });
  interactions.forEach((ix, idx) => {
    rawFieldsToTranslate[`ix_desc_${idx}`] = ix.description;
    if (ix.mechanism) rawFieldsToTranslate[`ix_mech_${idx}`] = ix.mechanism;
    if (ix.effect) rawFieldsToTranslate[`ix_eff_${idx}`] = ix.effect;
    if (ix.recommendation) rawFieldsToTranslate[`ix_rec_${idx}`] = ix.recommendation;
  });
  recommendedAlternatives.forEach((alt, idx) => {
    if (alt.dosageForm) rawFieldsToTranslate[`alt_df_${idx}`] = alt.dosageForm;
    if (alt.noteAr) rawFieldsToTranslate[`alt_note_${idx}`] = alt.noteAr;
  });

  const trBatch = await autoTranslateDrugFieldsBatch({
    fields: rawFieldsToTranslate,
    protectedTerms: [
      cleanGenericName,
      cleanBrandName,
      primarySearchName,
      ...cleanIngredients.map((i) => i.name),
    ],
    shortMetadataKeys: [
      'dosageForm',
      'administration',
      'packSize',
      'countryOfOrigin',
      'cat_mainAr',
      'cat_subAr',
      'cat_nestedAr',
      ...formulations.flatMap((_, idx) => [`form_df_${idx}`, `form_rt_${idx}`]),
      ...internationalBrands.flatMap((_, idx) => [`ib_co_${idx}`, `ib_df_${idx}`]),
      ...recommendedAlternatives.map((_, idx) => `alt_df_${idx}`),
    ],
  });

  const tr = trBatch.translated;
  const pickTr = (key: string, orig = '') => tr[key] ?? orig;

  const translatedCategorySuggestion = parsed?.categorySuggestion
    ? {
        ...parsed.categorySuggestion,
        matchedCategoryPath: pickTr('cat_matchedPath', parsed.categorySuggestion.matchedCategoryPath || ''),
        suggestedMainAr: pickTr('cat_mainAr', parsed.categorySuggestion.suggestedMainAr || ''),
        suggestedSubAr: pickTr('cat_subAr', parsed.categorySuggestion.suggestedSubAr || ''),
        suggestedNestedAr: pickTr('cat_nestedAr', parsed.categorySuggestion.suggestedNestedAr || ''),
        reason: pickTr('cat_reason', parsed.categorySuggestion.reason || ''),
      }
    : null;

  const translatedFormulations = formulations.map((f, idx) => ({
    ...f,
    dosageForm: pickTr(`form_df_${idx}`, f.dosageForm),
    route: pickTr(`form_rt_${idx}`, f.route),
    dosingNote: pickTr(`form_dn_${idx}`, f.dosingNote),
    brands: f.brands.map((b) => sanitizeEnglishIdentityField(b, b) || b),
  }));

  const translatedInternationalBrands = internationalBrands.map((b, idx) => ({
    ...b,
    brandName: sanitizeEnglishIdentityField(b.brandName, b.brandName) || b.brandName,
    country: pickTr(`ib_co_${idx}`, b.country),
    dosageForm: b.dosageForm ? pickTr(`ib_df_${idx}`, b.dosageForm) : undefined,
  }));

  const translatedInteractions = interactions.map((ix, idx) => ({
    ...ix,
    description: pickTr(`ix_desc_${idx}`, ix.description),
    mechanism: ix.mechanism ? pickTr(`ix_mech_${idx}`, ix.mechanism) : undefined,
    effect: ix.effect ? pickTr(`ix_eff_${idx}`, ix.effect) : undefined,
    recommendation: ix.recommendation ? pickTr(`ix_rec_${idx}`, ix.recommendation) : undefined,
  }));

  const translatedAlternatives = recommendedAlternatives.map((alt, idx) => ({
    ...alt,
    genericName: sanitizeEnglishIdentityField(alt.genericName, alt.genericName) || alt.genericName,
    brandExample: alt.brandExample
      ? sanitizeEnglishIdentityField(alt.brandExample, alt.brandExample) || alt.brandExample
      : undefined,
    dosageForm: pickTr(`alt_df_${idx}`, alt.dosageForm),
    noteAr: pickTr(`alt_note_${idx}`, alt.noteAr),
  }));

  return {
    status: 'ok',
    queriedGenericName: rawQuery,
    canonicalEnglishName: sanitizeEnglishIdentityField(primarySearchName, primarySearchName) || primarySearchName,
    normalizedVariants: Array.isArray(parsed?.normalizedVariants)
      ? parsed.normalizedVariants.map((x) => String(x).trim()).filter(Boolean)
      : rxNorm.saltsAndForms.slice(0, 8),
    brandName: cleanBrandName,
    genericName: cleanGenericName,
    activeIngredients: cleanIngredients,
    fullComposition: pickTr('fullComposition', rawFieldsToTranslate.fullComposition || ''),
    excipients: pickTr('excipients', rawFieldsToTranslate.excipients || ''),
    strength: pickTr('strength', rawFieldsToTranslate.strength || ''),
    dosageForm: pickTr('dosageForm', rawFieldsToTranslate.dosageForm || ''),
    packSize: pickTr('packSize', rawFieldsToTranslate.packSize || ''),
    administration: pickTr('administration', rawFieldsToTranslate.administration || ''),
    dosage: pickTr('dosage', rawFieldsToTranslate.dosage || ''),
    adultDose: pickTr('adultDose', rawFieldsToTranslate.adultDose || ''),
    pediatricDose: pickTr('pediatricDose', rawFieldsToTranslate.pediatricDose || ''),
    weightBasedDose: pickTr('weightBasedDose', rawFieldsToTranslate.weightBasedDose || ''),
    geriatricDose: pickTr('geriatricDose', rawFieldsToTranslate.geriatricDose || ''),
    renalDose: pickTr('renalDose', rawFieldsToTranslate.renalDose || ''),
    hepaticDose: pickTr('hepaticDose', rawFieldsToTranslate.hepaticDose || ''),
    dosingFrequency: pickTr('dosingFrequency', rawFieldsToTranslate.dosingFrequency || ''),
    treatmentDuration: pickTr('treatmentDuration', rawFieldsToTranslate.treatmentDuration || ''),
    maxDose: pickTr('maxDose', rawFieldsToTranslate.maxDose || ''),
    administrationInstructions: pickTr(
      'administrationInstructions',
      rawFieldsToTranslate.administrationInstructions || ''
    ),
    overdoseManagement: pickTr('overdoseManagement', rawFieldsToTranslate.overdoseManagement || ''),
    mechanismOfAction: pickTr('mechanismOfAction', rawFieldsToTranslate.mechanismOfAction || ''),
    pharmacodynamics: pickTr('pharmacodynamics', rawFieldsToTranslate.pharmacodynamics || ''),
    pharmacokinetics: pickTr('pharmacokinetics', rawFieldsToTranslate.pharmacokinetics || ''),
    indications: pickTr('indications', rawFieldsToTranslate.indications || ''),
    contraindications: pickTr('contraindications', rawFieldsToTranslate.contraindications || ''),
    warningsAndPrecautions: pickTr(
      'warningsAndPrecautions',
      rawFieldsToTranslate.warningsAndPrecautions || ''
    ),
    sideEffects: pickTr('sideEffects', rawFieldsToTranslate.sideEffects || ''),
    adverseReactions: pickTr('adverseReactions', rawFieldsToTranslate.adverseReactions || ''),
    pregnancy: pickTr('pregnancy', rawFieldsToTranslate.pregnancy || ''),
    lactation: pickTr('lactation', rawFieldsToTranslate.lactation || ''),
    pediatricUse: pickTr('pediatricUse', rawFieldsToTranslate.pediatricUse || ''),
    geriatricUse: pickTr('geriatricUse', rawFieldsToTranslate.geriatricUse || ''),
    renalImpairment: pickTr('renalImpairment', rawFieldsToTranslate.renalImpairment || ''),
    hepaticImpairment: pickTr('hepaticImpairment', rawFieldsToTranslate.hepaticImpairment || ''),
    overdose: pickTr('overdose', rawFieldsToTranslate.overdose || ''),
    monitoringParameters: pickTr(
      'monitoringParameters',
      rawFieldsToTranslate.monitoringParameters || ''
    ),
    interactions: translatedInteractions,
    foodInteractions: pickTr('foodInteractions', foodInteractionsText),
    manufacturer: String(parsed?.manufacturer || fallbackManufacturers.slice(0, 3).join(' / ') || '').trim(),
    marketingCompany: String(parsed?.marketingCompany || '').trim(),
    countryOfOrigin: pickTr('countryOfOrigin', rawFieldsToTranslate.countryOfOrigin || ''),
    registrationNumber: String(parsed?.registrationNumber || sfdaMeta?.registrationNumber || '').trim(),
    price: String(parsed?.price || officialSfdaPrice || '').trim(),
    currency: String(parsed?.currency || (officialSfdaPrice ? sfdaMeta?.currency || 'SAR' : '')).trim(),
    pharmacistNotes: pickTr('pharmacistNotes', rawFieldsToTranslate.pharmacistNotes || ''),
    categorySuggestion: translatedCategorySuggestion,
    suggestedAlternativesNote: pickTr(
      'suggestedAlternativesNote',
      rawFieldsToTranslate.suggestedAlternativesNote || ''
    ),
    formulations: translatedFormulations,
    internationalBrands: translatedInternationalBrands,
    discrepancies,
    sourceAudit,
    priceReferences: priceRefs,
    recommendedAlternatives: translatedAlternatives,
    confirmedFields: Array.from(confirmedSet),
    fieldsNeedingReview: Array.from(reviewSet),
    externalSources,
    englishSections,
    sfdaPriceMeta: sfdaMeta,
    suggestedImages: dailyMed.images || [],
    aiProviderMeta: aiMeta,
    translationMeta: trBatch.meta,
    confidence: computedConfidence,
    confidenceScore,
    confidenceReason:
      String(parsed?.confidenceReason || '').trim() ||
      `تم البحث عبر ${succeededApiCount} مصدر دوائي موثق (${externalSources.length} رابطاً مرجعياً). يُرجى اختيار الصيغة/التركيز والاسم التجاري المناسب قبل الحفظ.`,
    researchedAt: new Date().toISOString(),
  };
}

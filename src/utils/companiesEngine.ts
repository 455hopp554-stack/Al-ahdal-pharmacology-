import type { Category, DrugBatch, DrugFull } from '../types/pharmacology';
import { getCategoryPath } from './categoriesTree';
import type { CompanyUserDecisions } from './companyDecisionsStorage';

export type CompanyRole = 'manufacturer' | 'marketing' | 'distributor';
export type CompanyRoleFilter = 'all' | CompanyRole;
export type CompanySortMode = 'alpha' | 'count_desc' | 'country';
export type CompanyDrugSortMode = 'brand' | 'generic' | 'newest' | 'price_asc' | 'price_desc';

export interface CompanyRoleDrugCounts {
  manufacturer: number;
  marketing: number;
  distributor: number;
}

export interface PharmaceuticalCompanySummary {
  /** Stable deterministic Company ID (e.g., cmp_1a2b3c4d) */
  companyId: string;
  /** Canonical normalized key */
  key: string;
  /** Unified best display name selected deterministically */
  displayName: string;
  /** Original official name (primary spelling before user merges) */
  officialName: string;
  /** Distinct original spellings stored in drugs/batches unified under this company */
  rawVariants: string[];
  /** Alternative names excluding the primary display name */
  aliases: string[];
  /** Cross-script bilingual search tokens (Arabic <-> English) */
  crossScriptHints: string[];
  /** Roles observed in REAL stored data (never invented) */
  roles: CompanyRole[];
  /** Unique drugs grouped by role */
  drugsByRole: Record<CompanyRole, DrugFull[]>;
  /** Counts per role */
  roleCounts: CompanyRoleDrugCounts;
  /** Deduplicated union of drugs across ALL roles & ALL categories */
  drugs: DrugFull[];
  /** Total unique drugs across all roles */
  drugCount: number;
  /** Unique non-empty countries of origin observed in the company's drugs */
  countries: string[];
  /** Distinct assigned category IDs spanned */
  categoryIds: string[];
  /** Number of distinct assigned categories */
  categoryCount: number;
  /** Number of drugs with at least one saved image */
  imagesCount: number;
  /** Whether exact-identical spelling variants were auto-unified */
  autoUnified: boolean;
  /** Whether user-approved merges are currently applied to this company */
  userMergedRuleIds: string[];
}

export interface SimilarCompanyPair {
  id: string;
  keyA: string;
  nameA: string;
  countA: number;
  countriesA: string[];
  rolesA: CompanyRole[];
  keyB: string;
  nameB: string;
  countB: number;
  countriesB: string[];
  rolesB: CompanyRole[];
  reason: 'punctuation_or_spacing' | 'legal_suffix' | 'word_order' | 'cross_script' | 'high_similarity';
  confidence: 'high' | 'medium';
  countryStatus: 'match' | 'conflict' | 'unknown';
  reasonLabelAr: string;
}

export interface CompaniesIndex {
  companies: PharmaceuticalCompanySummary[];
  companyMap: Map<string, PharmaceuticalCompanySummary>;
  /** Total unique drugs scanned */
  totalScannedDrugs: number;
  /** Total unique drugs linked to at least one company role */
  totalLinkedDrugs: number;
  /** Drugs with no recognized manufacturer/marketing/distributor */
  unassignedDrugCount: number;
  /** Count of raw company keys before exact + approved unification */
  rawKeysCount: number;
  /** Companies that had >=2 exact identical spelling variants auto-unified */
  autoUnifiedCompaniesCount: number;
  /** Total alias spelling variants linked under unified companies */
  linkedAliasesCount: number;
  /** Count of user-approved merge rules currently active */
  userMergedPairsCount: number;
  /** Potential matches pending pharmacist review (excluding rejected/merged) */
  similarPairs: SimilarCompanyPair[];
  /** Total role counts across active companies */
  totalsByRole: CompanyRoleDrugCounts;
}

const ARABIC_DIACRITICS_RE = /[\u064B-\u065F\u0670\u0640]/g;
const ZERO_WIDTH_RE = /[\u200B-\u200F\uFEFF]/g;
const TRAILING_PUNCT_RE = /[\s.,;،؛:/\\\-_]+$/g;
const LEADING_PUNCT_RE = /^[\s.,;،؛:/\\\-_]+/g;

/**
 * Curated bilingual cross-script reference dictionary used strictly for:
 * (1) Fast Arabic <-> English smart search
 * (2) Flagging potential matches for HUMAN review (never blind auto-merging!)
 */
const BILINGUAL_PHARMA_EQUIVALENTS: Array<{ group: string; terms: string[] }> = [
  { group: 'pfizer', terms: ['pfizer', 'فايزر'] },
  { group: 'novartis', terms: ['novartis', 'نوفارتس', 'نوفارتيس'] },
  { group: 'sanofi', terms: ['sanofi', 'سانوفي'] },
  { group: 'gsk', terms: ['gsk', 'glaxosmithkline', 'glaxo smith kline', 'جلاكسو', 'جلاكسو سميث كلاين'] },
  { group: 'astrazeneca', terms: ['astrazeneca', 'astra zeneca', 'أسترازينيكا', 'استرازينيكا'] },
  { group: 'roche', terms: ['roche', 'روش'] },
  { group: 'merck', terms: ['merck', 'ميرك'] },
  { group: 'msd', terms: ['msd', 'merck sharp & dohme', 'merck sharp and dohme'] },
  { group: 'bayer', terms: ['bayer', 'باير'] },
  { group: 'abbott', terms: ['abbott', 'أبوت', 'ابوت'] },
  { group: 'jnj', terms: ['j&j', 'johnson & johnson', 'johnson and johnson', 'جونسون'] },
  { group: 'bms', terms: ['bms', 'bristol myers squibb', 'bristol-myers squibb'] },
  { group: 'eli lilly', terms: ['eli lilly', 'lilly', 'إيلي ليلي', 'ايلي ليلي'] },
  { group: 'boehringer', terms: ['boehringer ingelheim', 'boehringer', 'بويرنجر'] },
  { group: 'spimaco', terms: ['spimaco', 'addwaeih', 'سبيماكو', 'الدوائية'] },
  { group: 'tabuk', terms: ['tabuk', 'تبوك الدوائية', 'تبوك'] },
  { group: 'julphar', terms: ['julphar', 'جلفار'] },
  { group: 'jpi', terms: ['jpi', 'jamjoom', 'jamjoom pharma', 'جمجوم فارما', 'جمجوم'] },
  { group: 'hikma', terms: ['hikma', 'الحكمة'] },
  { group: 'al jazeera', terms: ['al jazeera pharmaceutical', 'al jazeera pharma', 'الجزيرة للصناعات الدوائية'] },
  { group: 'sandoz', terms: ['sandoz', 'ساندوز'] },
  { group: 'servier', terms: ['servier', 'سيرفييه'] },
  { group: 'menarini', terms: ['menarini', 'ميناريني'] },
  { group: 'takeda', terms: ['takeda', 'تاكيدا'] },
  { group: 'novo nordisk', terms: ['novo nordisk', 'نوفو نورديسك'] },
  { group: 'teva', terms: ['teva', 'تيفا'] },
  { group: 'haleon', terms: ['haleon', 'هاليون'] },
  { group: 'amgen', terms: ['amgen', 'أمجين', 'امجين'] },
  { group: 'gilead', terms: ['gilead', 'جيلياد'] },
  { group: 'saja', terms: ['saja', 'ساجا'] },
  { group: 'avalon', terms: ['avalon', 'avalon pharma', 'أفالون', 'افالون'] },
  { group: 'riyadh pharma', terms: ['riyadh pharma', 'الرياض فارما', 'دواء الرياض'] },
  { group: 'spimaco_full', terms: ['saudi pharmaceutical industries', 'الشركة السعودية للصناعات الدوائية'] },
];

const CORPORATE_STOPWORDS_EN_RE =
  /\b(the|co|company|corp|corporation|inc|incorporated|ltd|limited|llc|plc|sa|s\.a|ag|gmbh|bv|nv|spa|s\.p\.a|pharma|pharmaceutical|pharmaceuticals|laboratories|laboratory|labs|lab|industries|industry|medical|healthcare|health|group|holding|holdings|international|intl)\b/gi;
const CORPORATE_STOPWORDS_AR_RE =
  /(شركة|مؤسسة|مصنع|للأدوية|للدواء|لصناعة الأدوية|الدوائية|الأدوية|الصناعات الدوائية|المحدودة|القابضة|العالمية|المساهمة)/g;

/** Deterministic FNV-1a 32-bit hash for stable Company IDs (`cmp_<hex>`). */
export function generateStableCompanyId(canonicalKey: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < canonicalKey.length; i++) {
    hash ^= canonicalKey.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const unsigned = hash >>> 0;
  return `cmp_${unsigned.toString(36)}`;
}

/**
 * Strict, exact-safe normalization key for grouping ONLY truly identical
 * company spellings (case, whitespace, trailing punctuation, Arabic tatweel/diacritics).
 * Never merges distinct companies merely because they share a word or suffix.
 */
export function normalizeManufacturerExactKey(raw: string): string {
  if (!raw) return '';
  let s = raw
    .replace(ZERO_WIDTH_RE, '')
    .replace(ARABIC_DIACRITICS_RE, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\s*&\s*/g, ' & ')
    .replace(/\s+/g, ' ')
    .trim();

  s = s.replace(LEADING_PUNCT_RE, '').replace(TRAILING_PUNCT_RE, '').trim();
  if (!s) return '';
  return s.toLowerCase();
}

function normalizeArabicOrthography(raw: string): string {
  return raw
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي');
}

function buildCompactKey(raw: string): string {
  return normalizeArabicOrthography(normalizeManufacturerExactKey(raw)).replace(
    /[\s.,;،؛'"`()[\]{}\-_/\\&]/g,
    ''
  );
}

function buildReviewSkeleton(raw: string): string {
  const exact = normalizeManufacturerExactKey(raw);
  if (!exact) return '';
  return normalizeArabicOrthography(
    exact
      .replace(/[.,;،؛'"`()[\]{}\-_/\\]/g, ' ')
      .replace(CORPORATE_STOPWORDS_EN_RE, ' ')
      .replace(CORPORATE_STOPWORDS_AR_RE, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

function buildSortedTokenKey(skeleton: string): string {
  const tokens = skeleton.split(' ').filter((t) => t.length >= 2);
  if (tokens.length < 2) return '';
  return tokens.sort().join(' ');
}

function findBilingualGroupsForName(raw: string): Set<string> {
  const exact = normalizeArabicOrthography(normalizeManufacturerExactKey(raw));
  const skeleton = buildReviewSkeleton(raw);
  const matched = new Set<string>();
  if (!exact) return matched;

  for (const entry of BILINGUAL_PHARMA_EQUIVALENTS) {
    for (const term of entry.terms) {
      const normTerm = normalizeArabicOrthography(normalizeManufacturerExactKey(term));
      if (!normTerm) continue;
      if (exact === normTerm || skeleton === normTerm) {
        matched.add(entry.group);
        break;
      }
      // Strict token match only (avoid matching short codes like "jpi" inside unrelated words)
      const tokens = skeleton.split(' ');
      if (normTerm.length >= 3 && tokens.includes(normTerm)) {
        matched.add(entry.group);
        break;
      }
    }
  }
  return matched;
}

function getCrossScriptHintsForVariants(variants: string[]): string[] {
  const hints = new Set<string>();
  for (const variant of variants) {
    const groups = findBilingualGroupsForName(variant);
    for (const g of groups) {
      const entry = BILINGUAL_PHARMA_EQUIVALENTS.find((e) => e.group === g);
      if (entry) {
        for (const t of entry.terms) hints.add(t);
      }
    }
  }
  return Array.from(hints);
}

function diceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 3 || b.length < 3) return 0;

  const bigramsA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) || 0) + 1);
  }

  let matches = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const count = bigramsA.get(bg) || 0;
    if (count > 0) {
      matches++;
      bigramsA.set(bg, count - 1);
    }
  }

  return (2 * matches) / (a.length - 1 + (b.length - 1));
}

function levenshteinBounded(a: string, b: string, maxDist = 2): number {
  if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    let rowMin = dp[0];
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
      if (dp[j] < rowMin) rowMin = dp[j];
    }
    if (rowMin > maxDist) return maxDist + 1;
  }
  return dp[b.length];
}

function choosePreferredDisplayName(variantCounts: Map<string, number>): string {
  let best = '';
  let bestScore = -1;

  for (const [variant, count] of variantCounts.entries()) {
    const cleaned = variant.replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;
    const hasUpper = /[A-Z]/.test(cleaned);
    const hasLower = /[a-z]/.test(cleaned);
    const mixedCaseBonus = hasUpper && hasLower ? 0.5 : hasUpper ? 0.25 : 0;
    const score = count * 10 + mixedCaseBonus;
    if (score > bestScore || (score === bestScore && cleaned.localeCompare(best, ['ar', 'en']) < 0)) {
      bestScore = score;
      best = cleaned;
    }
  }

  return best;
}

export function formatArabicDrugCount(count: number): string {
  if (count === 0) return 'لا توجد أدوية';
  if (count === 1) return 'دواء واحد';
  if (count === 2) return 'دواءان';
  if (count >= 3 && count <= 10) return `${count} أدوية`;
  return `${count} دواء`;
}

export function formatCompanyRoleAr(role: CompanyRole): string {
  switch (role) {
    case 'manufacturer':
      return 'مصنّعة';
    case 'marketing':
      return 'مسوّقة';
    case 'distributor':
      return 'موزّعة';
  }
}

export function formatCompanyRoleCountAr(role: CompanyRole): string {
  switch (role) {
    case 'manufacturer':
      return 'شركة مصنّعة';
    case 'marketing':
      return 'شركة مسوّقة';
    case 'distributor':
      return 'شركة موزّعة / مورّدة';
  }
}

function parseNumericPrice(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^\d.,]/g, '').replace(/,/g, '.');
  if (!cleaned) return null;
  const val = Number(cleaned);
  return Number.isFinite(val) && val >= 0 ? val : null;
}

function compareCountryStatus(
  countriesA: string[],
  countriesB: string[]
): SimilarCompanyPair['countryStatus'] {
  if (countriesA.length === 0 || countriesB.length === 0) return 'unknown';
  const normA = new Set(countriesA.map((c) => normalizeArabicOrthography(c.toLowerCase().trim())));
  for (const cb of countriesB) {
    if (normA.has(normalizeArabicOrthography(cb.toLowerCase().trim()))) return 'match';
  }
  return 'conflict';
}

/**
 * Union-Find resolver for user-approved merges (keeps chains consistent cleanly).
 */
function buildMergeResolver(decisions?: CompanyUserDecisions): {
  resolve: (key: string) => string;
  ruleIdsByTarget: Map<string, string[]>;
} {
  const parent = new Map<string, string>();
  const ruleIdsByTarget = new Map<string, string[]>();

  const find = (x: string): string => {
    let root = x;
    while (parent.has(root) && parent.get(root) !== root) {
      root = parent.get(root)!;
    }
    let cur = x;
    while (parent.has(cur) && parent.get(cur) !== root) {
      const next = parent.get(cur)!;
      parent.set(cur, root);
      cur = next;
    }
    return root;
  };

  if (decisions && decisions.merges.length > 0) {
    for (const rule of decisions.merges) {
      const targetRoot = find(rule.primaryKey);
      const sourceRoot = find(rule.mergedKey);
      if (targetRoot !== sourceRoot) {
        parent.set(sourceRoot, targetRoot);
      }
      const list = ruleIdsByTarget.get(targetRoot) || [];
      list.push(rule.id);
      ruleIdsByTarget.set(targetRoot, list);
    }
  }

  return {
    resolve: (key: string) => find(key),
    ruleIdsByTarget,
  };
}

/**
 * Carefully detects pairs of distinct company keys that might represent
 * the same real company — strictly for manual pharmacist review (never auto-merged).
 */
export function detectSimilarCompanyPairs(
  companies: PharmaceuticalCompanySummary[],
  rejectedPairIds: Set<string>,
  maxPairs = 40
): SimilarCompanyPair[] {
  if (companies.length < 2) return [];

  const candidates = companies.length > 300 ? companies.slice(0, 300) : companies;
  const meta = candidates.map((c) => {
    const skeleton = buildReviewSkeleton(c.displayName);
    return {
      company: c,
      skeleton,
      sortedTokens: buildSortedTokenKey(skeleton),
      compact: buildCompactKey(c.displayName),
      bilingualGroups: findBilingualGroupsForName(c.displayName),
    };
  });

  const pairs: SimilarCompanyPair[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < meta.length; i++) {
    const a = meta[i];
    for (let j = i + 1; j < meta.length; j++) {
      const b = meta[j];
      const pairId =
        a.company.key < b.company.key
          ? `${a.company.key}||${b.company.key}`
          : `${b.company.key}||${a.company.key}`;
      if (seen.has(pairId) || rejectedPairIds.has(pairId)) continue;

      let reason: SimilarCompanyPair['reason'] | null = null;
      let confidence: SimilarCompanyPair['confidence'] = 'medium';
      let reasonLabelAr = '';

      const sharesBilingualGroup =
        a.bilingualGroups.size > 0 &&
        b.bilingualGroups.size > 0 &&
        Array.from(a.bilingualGroups).some((g) => b.bilingualGroups.has(g));

      if (a.compact && b.compact && a.compact === b.compact) {
        reason = 'punctuation_or_spacing';
        confidence = 'high';
        reasonLabelAr = 'اختلاف مسافات أو علامات ترقيم فقط';
      } else if (a.skeleton && b.skeleton && a.skeleton.length >= 3 && a.skeleton === b.skeleton) {
        reason = 'legal_suffix';
        confidence = 'high';
        reasonLabelAr = 'اختلاف لاحقة قانونية (Ltd / Inc / GmbH / Pharma)';
      } else if (a.sortedTokens && b.sortedTokens && a.sortedTokens === b.sortedTokens) {
        reason = 'word_order';
        confidence = 'high';
        reasonLabelAr = 'اختلاف ترتيب الكلمات في الاسم';
      } else if (sharesBilingualGroup) {
        reason = 'cross_script';
        confidence = 'high';
        reasonLabelAr = 'تطابق معروف بين الاسم العربي والإنجليزي أو الاختصار';
      } else if (
        a.skeleton.length >= 5 &&
        b.skeleton.length >= 5 &&
        (diceSimilarity(a.skeleton, b.skeleton) >= 0.86 ||
          (a.skeleton.length >= 6 &&
            b.skeleton.length >= 6 &&
            levenshteinBounded(a.skeleton, b.skeleton, 2) <= 2))
      ) {
        reason = 'high_similarity';
        confidence = 'medium';
        reasonLabelAr = 'تشابه إملائي مرتفع — يُنصح بالتحقق قبل الدمج';
      }

      if (reason) {
        seen.add(pairId);
        const countryStatus = compareCountryStatus(a.company.countries, b.company.countries);
        // Downgrade confidence if countries explicitly conflict
        if (countryStatus === 'conflict') {
          confidence = 'medium';
        }
        pairs.push({
          id: pairId,
          keyA: a.company.key,
          nameA: a.company.displayName,
          countA: a.company.drugCount,
          countriesA: a.company.countries,
          rolesA: a.company.roles,
          keyB: b.company.key,
          nameB: b.company.displayName,
          countB: b.company.drugCount,
          countriesB: b.company.countries,
          rolesB: b.company.roles,
          reason,
          confidence,
          countryStatus,
          reasonLabelAr,
        });
      }
    }
  }

  // Sort high confidence & matching countries first for fast pharmacist review
  pairs.sort((p1, p2) => {
    const score = (p: SimilarCompanyPair) =>
      (p.confidence === 'high' ? 10 : 0) +
      (p.countryStatus === 'match' ? 5 : p.countryStatus === 'unknown' ? 2 : 0);
    return score(p2) - score(p1);
  });

  return pairs.slice(0, maxPairs);
}

/**
 * Discovers and aggregates ALL real pharmaceutical companies from the existing
 * drug & linked batch records across ALL categories and ALL roles:
 *   - `drug.manufacturer`     -> manufacturer (مصنّعة)
 *   - `drug.marketingCompany` -> marketing    (مسوّقة)
 *   - `batch.supplier`        -> distributor  (موزّعة / مورّدة, linked via batch.drugId)
 *
 * Strictly read-only with respect to drug records: zero mutation, zero duplication.
 */
export function buildCompaniesIndex(
  drugs: DrugFull[],
  options?: {
    batches?: DrugBatch[];
    decisions?: CompanyUserDecisions;
  }
): CompaniesIndex {
  const batches = options?.batches || [];
  const decisions = options?.decisions;
  const { resolve, ruleIdsByTarget } = buildMergeResolver(decisions);

  const drugsById = new Map<string, DrugFull>();
  for (let i = 0; i < drugs.length; i++) {
    const d = drugs[i];
    if (!drugsById.has(d.id)) {
      drugsById.set(d.id, d);
    }
  }

  const rawKeys = new Set<string>();
  const buckets = new Map<
    string,
    {
      variantCounts: Map<string, number>;
      primaryVariantCounts: Map<string, number>;
      drugsByRole: Record<CompanyRole, Map<string, DrugFull>>;
      allDrugsById: Map<string, DrugFull>;
      countries: Set<string>;
      categoryIds: Set<string>;
      imagesCount: number;
      exactRawKeys: Set<string>;
    }
  >();

  const ensureBucket = (targetKey: string) => {
    let bucket = buckets.get(targetKey);
    if (!bucket) {
      bucket = {
        variantCounts: new Map<string, number>(),
        primaryVariantCounts: new Map<string, number>(),
        drugsByRole: {
          manufacturer: new Map<string, DrugFull>(),
          marketing: new Map<string, DrugFull>(),
          distributor: new Map<string, DrugFull>(),
        },
        allDrugsById: new Map<string, DrugFull>(),
        countries: new Set<string>(),
        categoryIds: new Set<string>(),
        imagesCount: 0,
        exactRawKeys: new Set<string>(),
      };
      buckets.set(targetKey, bucket);
    }
    return bucket;
  };

  const attachDrugCompany = (drug: DrugFull, rawName: string, role: CompanyRole) => {
    const trimmed = rawName.trim();
    const exactKey = normalizeManufacturerExactKey(trimmed);
    if (!exactKey) return false;
    rawKeys.add(exactKey);

    const targetKey = resolve(exactKey);
    const bucket = ensureBucket(targetKey);
    bucket.exactRawKeys.add(exactKey);

    const cleanedVariant = trimmed.replace(/\s+/g, ' ').trim();
    bucket.variantCounts.set(cleanedVariant, (bucket.variantCounts.get(cleanedVariant) || 0) + 1);
    if (exactKey === targetKey) {
      bucket.primaryVariantCounts.set(
        cleanedVariant,
        (bucket.primaryVariantCounts.get(cleanedVariant) || 0) + 1
      );
    }

    bucket.drugsByRole[role].set(drug.id, drug);

    if (!bucket.allDrugsById.has(drug.id)) {
      bucket.allDrugsById.set(drug.id, drug);
      // Use drug's countryOfOrigin for manufacturer role (or fallback if no manufacturer country exists)
      const country = (drug.countryOfOrigin || '').trim();
      if (country && role === 'manufacturer') {
        bucket.countries.add(country);
      }
      if (drug.categoryId) bucket.categoryIds.add(drug.categoryId);
      if (Array.isArray(drug.images) && drug.images.length > 0) {
        bucket.imagesCount += 1;
      }
    } else if (role === 'manufacturer') {
      const country = (drug.countryOfOrigin || '').trim();
      if (country) bucket.countries.add(country);
    }

    return true;
  };

  const linkedDrugIds = new Set<string>();

  for (const drug of drugsById.values()) {
    let linked = false;
    if (drug.manufacturer && drug.manufacturer.trim()) {
      if (attachDrugCompany(drug, drug.manufacturer, 'manufacturer')) linked = true;
    }
    if (drug.marketingCompany && drug.marketingCompany.trim()) {
      if (attachDrugCompany(drug, drug.marketingCompany, 'marketing')) linked = true;
    }
    if (linked) linkedDrugIds.add(drug.id);
  }

  // Discover real distributors/suppliers strictly from batches linked to existing drugs
  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i];
    if (!batch.drugId || !batch.supplier || !batch.supplier.trim()) continue;
    const drug = drugsById.get(batch.drugId);
    if (!drug) continue;
    if (attachDrugCompany(drug, batch.supplier, 'distributor')) {
      linkedDrugIds.add(drug.id);
    }
  }

  const companies: PharmaceuticalCompanySummary[] = [];
  const companyMap = new Map<string, PharmaceuticalCompanySummary>();
  let autoUnifiedCompaniesCount = 0;
  let linkedAliasesCount = 0;
  let activeUserMergedRuleIds = new Set<string>();

  const totalsByRole: CompanyRoleDrugCounts = {
    manufacturer: 0,
    marketing: 0,
    distributor: 0,
  };

  for (const [key, bucket] of buckets.entries()) {
    const companyDrugs = Array.from(bucket.allDrugsById.values());
    if (companyDrugs.length === 0) continue;

    const roles: CompanyRole[] = [];
    if (bucket.drugsByRole.manufacturer.size > 0) {
      roles.push('manufacturer');
      totalsByRole.manufacturer += 1;
    }
    if (bucket.drugsByRole.marketing.size > 0) {
      roles.push('marketing');
      totalsByRole.marketing += 1;
    }
    if (bucket.drugsByRole.distributor.size > 0) {
      roles.push('distributor');
      totalsByRole.distributor += 1;
    }

    const officialName =
      bucket.primaryVariantCounts.size > 0
        ? choosePreferredDisplayName(bucket.primaryVariantCounts)
        : choosePreferredDisplayName(bucket.variantCounts);

    const displayName = officialName || choosePreferredDisplayName(bucket.variantCounts);
    const rawVariants = Array.from(bucket.variantCounts.keys()).sort((a, b) =>
      a.localeCompare(b, ['ar', 'en'], { sensitivity: 'base' })
    );
    const aliases = rawVariants.filter((v) => v !== displayName);
    const ruleIds = (ruleIdsByTarget.get(key) || []).slice();
    for (const rid of ruleIds) activeUserMergedRuleIds.add(rid);

    const autoUnified = rawVariants.length > 1 && ruleIds.length === 0;
    if (autoUnified) autoUnifiedCompaniesCount += 1;
    linkedAliasesCount += aliases.length;

    const summary: PharmaceuticalCompanySummary = {
      companyId: generateStableCompanyId(key),
      key,
      displayName,
      officialName,
      rawVariants,
      aliases,
      crossScriptHints: getCrossScriptHintsForVariants(rawVariants),
      roles,
      drugsByRole: {
        manufacturer: Array.from(bucket.drugsByRole.manufacturer.values()),
        marketing: Array.from(bucket.drugsByRole.marketing.values()),
        distributor: Array.from(bucket.drugsByRole.distributor.values()),
      },
      roleCounts: {
        manufacturer: bucket.drugsByRole.manufacturer.size,
        marketing: bucket.drugsByRole.marketing.size,
        distributor: bucket.drugsByRole.distributor.size,
      },
      drugs: companyDrugs,
      drugCount: companyDrugs.length,
      countries: Array.from(bucket.countries).sort((a, b) =>
        a.localeCompare(b, ['ar', 'en'], { sensitivity: 'base' })
      ),
      categoryIds: Array.from(bucket.categoryIds),
      categoryCount: bucket.categoryIds.size,
      imagesCount: bucket.imagesCount,
      autoUnified,
      userMergedRuleIds: ruleIds,
    };

    companies.push(summary);
    companyMap.set(key, summary);
  }

  companies.sort((a, b) =>
    a.displayName.localeCompare(b.displayName, ['ar', 'en'], { sensitivity: 'base' })
  );

  const rejectedSet = new Set((decisions?.rejectedPairIds || []).map((r) => r.pairId));
  const similarPairs = detectSimilarCompanyPairs(companies, rejectedSet);

  return {
    companies,
    companyMap,
    totalScannedDrugs: drugsById.size,
    totalLinkedDrugs: linkedDrugIds.size,
    unassignedDrugCount: Math.max(0, drugsById.size - linkedDrugIds.size),
    rawKeysCount: rawKeys.size,
    autoUnifiedCompaniesCount,
    linkedAliasesCount,
    userMergedPairsCount: activeUserMergedRuleIds.size,
    similarPairs,
    totalsByRole,
  };
}

export function filterAndSortCompanies(
  companies: PharmaceuticalCompanySummary[],
  query: string,
  sortMode: CompanySortMode,
  roleFilter: CompanyRoleFilter = 'all'
): PharmaceuticalCompanySummary[] {
  const q = normalizeArabicOrthography(query.trim().toLowerCase());

  const filtered = companies.filter((c) => {
    if (roleFilter !== 'all' && !c.roles.includes(roleFilter)) return false;
    if (!q) return true;
    if (normalizeArabicOrthography(c.displayName.toLowerCase()).includes(q)) return true;
    if (c.companyId.toLowerCase().includes(q)) return true;
    if (c.key.includes(q)) return true;
    if (c.rawVariants.some((v) => normalizeArabicOrthography(v.toLowerCase()).includes(q))) return true;
    if (c.crossScriptHints.some((h) => normalizeArabicOrthography(h.toLowerCase()).includes(q))) return true;
    if (c.countries.some((country) => normalizeArabicOrthography(country.toLowerCase()).includes(q))) return true;
    return false;
  });

  const getEffectiveCount = (c: PharmaceuticalCompanySummary) =>
    roleFilter === 'all' ? c.drugCount : c.roleCounts[roleFilter];

  filtered.sort((a, b) => {
    if (sortMode === 'count_desc') {
      const diff = getEffectiveCount(b) - getEffectiveCount(a);
      if (diff !== 0) return diff;
    } else if (sortMode === 'country') {
      const ca = a.countries[0] || '\uffff';
      const cb = b.countries[0] || '\uffff';
      const cmp = ca.localeCompare(cb, ['ar', 'en'], { sensitivity: 'base' });
      if (cmp !== 0) return cmp;
    }
    return a.displayName.localeCompare(b.displayName, ['ar', 'en'], { sensitivity: 'base' });
  });

  return filtered;
}

export function getCompanyDrugCategoryLabel(
  categoryId: string | null,
  categories: Category[]
): string {
  if (!categoryId) return '';
  const path = getCategoryPath(categoryId, categories);
  if (path.length === 0) return '';
  const leaf = path[path.length - 1];
  return leaf.nameAr || leaf.nameEn || '';
}

export function filterAndSortCompanyDrugs(
  drugs: DrugFull[],
  categories: Category[],
  query: string,
  sortMode: CompanyDrugSortMode
): DrugFull[] {
  const q = normalizeArabicOrthography(query.trim().toLowerCase());
  const filtered = q
    ? drugs.filter((d) => {
        if (normalizeArabicOrthography((d.brandName || '').toLowerCase()).includes(q)) return true;
        if (normalizeArabicOrthography((d.genericName || '').toLowerCase()).includes(q)) return true;
        if ((d.strength || '').toLowerCase().includes(q)) return true;
        if ((d.dosageForm || '').toLowerCase().includes(q)) return true;
        if ((d.barcode || '').toLowerCase().includes(q)) return true;
        if (d.barcodes?.some((bc) => bc.code.toLowerCase().includes(q))) return true;
        const catLabel = getCompanyDrugCategoryLabel(d.categoryId, categories);
        if (catLabel && normalizeArabicOrthography(catLabel.toLowerCase()).includes(q)) return true;
        return false;
      })
    : drugs.slice();

  filtered.sort((a, b) => {
    switch (sortMode) {
      case 'generic': {
        const ga = (a.genericName || a.brandName || '').trim();
        const gb = (b.genericName || b.brandName || '').trim();
        return ga.localeCompare(gb, ['ar', 'en'], { sensitivity: 'base' });
      }
      case 'newest': {
        const ta = a.updatedAt || a.createdAt || '';
        const tb = b.updatedAt || b.createdAt || '';
        return tb.localeCompare(ta);
      }
      case 'price_asc': {
        const pa = parseNumericPrice(a.price);
        const pb = parseNumericPrice(b.price);
        if (pa === null && pb === null) {
          return (a.brandName || '').localeCompare(b.brandName || '', ['ar', 'en'], { sensitivity: 'base' });
        }
        if (pa === null) return 1;
        if (pb === null) return -1;
        return pa - pb;
      }
      case 'price_desc': {
        const pa = parseNumericPrice(a.price);
        const pb = parseNumericPrice(b.price);
        if (pa === null && pb === null) {
          return (a.brandName || '').localeCompare(b.brandName || '', ['ar', 'en'], { sensitivity: 'base' });
        }
        if (pa === null) return 1;
        if (pb === null) return -1;
        return pb - pa;
      }
      case 'brand':
      default: {
        const ba = (a.brandName || a.genericName || '').trim();
        const bb = (b.brandName || b.genericName || '').trim();
        return ba.localeCompare(bb, ['ar', 'en'], { sensitivity: 'base' });
      }
    }
  });

  return filtered;
}

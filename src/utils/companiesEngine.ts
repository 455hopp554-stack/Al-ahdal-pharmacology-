import type { Category, DrugBatch, DrugFull } from '../types/pharmacology';
import { getCategoryPath } from './categoriesTree';
import {
  makeCanonicalPairId,
  type CompanyUserDecisions,
} from './companyDecisionsStorage';

export type CompanyRole = 'manufacturer' | 'marketing' | 'distributor';
export type CompanyRoleFilter = 'all' | CompanyRole;
export type CompanySortMode = 'alpha' | 'count_desc' | 'country';
export type CompanyDrugSortMode = 'brand' | 'generic' | 'newest' | 'price_asc' | 'price_desc';

export interface CompanyRoleDrugCounts {
  manufacturer: number;
  marketing: number;
  distributor: number;
}

export interface CompanyCountryCount {
  country: string;
  count: number;
}

export interface AutoUnifiedVariantPair {
  pairId: string;
  keyA: string;
  keyB: string;
  nameA: string;
  nameB: string;
  source: 'bilingual_dictionary' | 'manual_alias' | 'exact_norm';
}

export interface PharmaceuticalCompanySummary {
  /** Stable deterministic Company ID (e.g., cmp_1a2b3c4d) */
  companyId: string;
  /** Canonical normalized key */
  key: string;
  /** Unified best display name selected deterministically */
  displayName: string;
  /** English display name extracted from records, curated bilingual dictionary, or user override */
  nameEn: string;
  /** Arabic display name extracted from records, curated bilingual dictionary, or user override */
  nameAr: string;
  /** Original official name (primary spelling before user merges) */
  officialName: string;
  /** Distinct original spellings stored in drugs unified under this company (never mutated in drugs) */
  rawVariants: string[];
  /** Custom manual aliases added by the pharmacist */
  customAliases: string[];
  /** Alternative names excluding the primary display name */
  aliases: string[];
  /** Cross-script bilingual search tokens (Arabic <-> English) */
  crossScriptHints: string[];
  /** Matched curated bilingual identity group ID (if any) */
  bilingualGroupId: string | null;
  /** Roles observed (always includes 'manufacturer' in the manufacturer directory) */
  roles: CompanyRole[];
  /** Unique drugs grouped by role */
  drugsByRole: Record<CompanyRole, DrugFull[]>;
  /** Counts per role */
  roleCounts: CompanyRoleDrugCounts;
  /** Deduplicated union of drugs manufactured by this company across ALL categories */
  drugs: DrugFull[];
  /** Total unique drugs manufactured by this company */
  drugCount: number;
  /** Unique non-empty countries of origin observed in the company's drugs (never guessed) */
  countries: string[];
  /** Country breakdown with drug counts (preserves exact stored country labels) */
  countryCounts: CompanyCountryCount[];
  /** True when the company's drugs list more than one distinct country of origin */
  hasMultipleCountries: boolean;
  /** Distinct assigned category IDs spanned */
  categoryIds: string[];
  /** Number of distinct assigned categories */
  categoryCount: number;
  /** Number of drugs with at least one saved image */
  imagesCount: number;
  /** Whether exact-identical or curated bilingual spelling variants were auto-unified */
  autoUnified: boolean;
  /** Auto-unified pairs inside this company so the user can unlink any pair if desired */
  autoUnifiedPairs: AutoUnifiedVariantPair[];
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
  /** Total unique drugs linked to a manufacturer company */
  totalLinkedDrugs: number;
  /** Drugs with no manufacturer recorded */
  unassignedDrugCount: number;
  /** Drugs that have a marketingCompany recorded (kept inside drug files only) */
  marketingOnlyDrugsCount: number;
  /** Drugs that have a packagingCompany recorded (kept inside drug files only) */
  packagingOnlyDrugsCount: number;
  /** Count of raw manufacturer keys before exact + bilingual + approved unification */
  rawKeysCount: number;
  /** Companies that had >=2 spelling/language variants auto-unified */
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
const ARABIC_CHAR_RE = /[\u0600-\u06FF]/;
const LATIN_CHAR_RE = /[A-Za-z]/;

export interface BilingualPharmaEntry {
  group: string;
  canonicalEn: string;
  canonicalAr: string;
  terms: string[];
}

/**
 * Curated unambiguous Arabic <-> English company identity dictionary.
 * Strictly curated so distinct companies (e.g., Merck vs MSD) are NEVER falsely merged.
 * Automatically unifies exact/skeleton matches between Arabic and English names into ONE identity
 * unless the pharmacist explicitly splits them via rejectedPairIds.
 */
const BILINGUAL_PHARMA_EQUIVALENTS: BilingualPharmaEntry[] = [
  { group: 'pfizer', canonicalEn: 'Pfizer', canonicalAr: 'فايزر', terms: ['pfizer', 'فايزر', 'شركة فايزر'] },
  { group: 'novartis', canonicalEn: 'Novartis', canonicalAr: 'نوفارتس', terms: ['novartis', 'نوفارتس', 'نوفارتيس'] },
  { group: 'sanofi', canonicalEn: 'Sanofi', canonicalAr: 'سانوفي', terms: ['sanofi', 'sanofi aventis', 'sanofi-aventis', 'سانوفي', 'سانوفي افينتس', 'سانوفي أفينتس'] },
  { group: 'gsk', canonicalEn: 'GlaxoSmithKline (GSK)', canonicalAr: 'جلاكسو سميث كلاين', terms: ['gsk', 'glaxosmithkline', 'glaxo smith kline', 'جلاكسو', 'جلاكسو سميث كلاين', 'غلاكسو سميث كلاين', 'جلاكسوسميثكلاين'] },
  { group: 'astrazeneca', canonicalEn: 'AstraZeneca', canonicalAr: 'أسترازينيكا', terms: ['astrazeneca', 'astra zeneca', 'أسترازينيكا', 'استرازينيكا'] },
  { group: 'roche', canonicalEn: 'Roche', canonicalAr: 'روش', terms: ['roche', 'hoffmann la roche', 'f hoffmann la roche', 'روش', 'هوفمان لاروش'] },
  { group: 'merck', canonicalEn: 'Merck KGaA', canonicalAr: 'ميرك', terms: ['merck', 'merck kgaa', 'merck serono', 'ميرك', 'ميرك سيرونو'] },
  { group: 'msd', canonicalEn: 'MSD (Merck Sharp & Dohme)', canonicalAr: 'إم إس دي', terms: ['msd', 'merck sharp dohme', 'merck sharp & dohme', 'merck sharp and dohme', 'إم إس دي', 'ام اس دي'] },
  { group: 'bayer', canonicalEn: 'Bayer', canonicalAr: 'باير', terms: ['bayer', 'باير'] },
  { group: 'abbott', canonicalEn: 'Abbott', canonicalAr: 'أبوت', terms: ['abbott', 'أبوت', 'ابوت'] },
  { group: 'abbvie', canonicalEn: 'AbbVie', canonicalAr: 'آبفي', terms: ['abbvie', 'آبفي', 'ابفي', 'أبفي'] },
  { group: 'jnj', canonicalEn: 'Johnson & Johnson', canonicalAr: 'جونسون آند جونسون', terms: ['j&j', 'johnson & johnson', 'johnson and johnson', 'جونسون آند جونسون', 'جونسون اند جونسون', 'جونسون'] },
  { group: 'janssen', canonicalEn: 'Janssen', canonicalAr: 'يانسن', terms: ['janssen', 'janssen cilag', 'janssen-cilag', 'يانسن', 'جانسن', 'يانسن سيلاج'] },
  { group: 'bms', canonicalEn: 'Bristol Myers Squibb', canonicalAr: 'بريستول مايرز سكويب', terms: ['bms', 'bristol myers squibb', 'bristol-myers squibb', 'بريستول مايرز سكويب', 'بريستول مايرز'] },
  { group: 'eli lilly', canonicalEn: 'Eli Lilly', canonicalAr: 'إيلي ليلي', terms: ['eli lilly', 'lilly', 'إيلي ليلي', 'ايلي ليلي', 'ليلي'] },
  {
    group: 'boehringer',
    canonicalEn: 'Boehringer Ingelheim',
    canonicalAr: 'بورينجر إنجلهايم',
    terms: [
      'boehringer ingelheim',
      'boehringer-ingelheim',
      'boehringer',
      'بورينجر إنجلهايم',
      'بورينجر انجلهايم',
      'بويرنجر إنجلهايم',
      'بويرنجر انجلهايم',
      'بويرينجر إنجلهايم',
      'بويرينجر انجلهايم',
      'بويرنجر',
      'بورينجر',
    ],
  },
  { group: 'spimaco', canonicalEn: 'SPIMACO Addwaeih', canonicalAr: 'سبيماكو الدوائية', terms: ['spimaco', 'spimaco addwaeih', 'addwaeih', 'saudi pharmaceutical industries', 'سبيماكو', 'سبيماكو الدوائية', 'الشركة السعودية للصناعات الدوائية'] },
  { group: 'tabuk', canonicalEn: 'Tabuk Pharmaceuticals', canonicalAr: 'تبوك الدوائية', terms: ['tabuk', 'tabuk pharma', 'tabuk pharmaceuticals', 'tabuk pharmaceutical', 'تبوك الدوائية', 'تبوك'] },
  { group: 'julphar', canonicalEn: 'Julphar', canonicalAr: 'جلفار', terms: ['julphar', 'gulf pharmaceutical industries', 'جلفار', 'الخليج للصناعات الدوائية'] },
  { group: 'jpi', canonicalEn: 'Jamjoom Pharma', canonicalAr: 'جمجوم فارما', terms: ['jamjoom', 'jamjoom pharma', 'jamjoom pharmaceuticals', 'جمجوم فارما', 'جمجوم'] },
  { group: 'hikma', canonicalEn: 'Hikma Pharmaceuticals', canonicalAr: 'أدوية الحكمة', terms: ['hikma', 'al hikma', 'al-hikma', 'hikma pharma', 'hikma pharmaceuticals', 'الحكمة', 'أدوية الحكمة', 'ادوية الحكمة'] },
  { group: 'al jazeera', canonicalEn: 'Al Jazeera Pharmaceutical', canonicalAr: 'الجزيرة للصناعات الدوائية', terms: ['al jazeera pharmaceutical', 'al jazeera pharma', 'jazeera pharma', 'الجزيرة للصناعات الدوائية', 'الجزيرة فارما'] },
  { group: 'sandoz', canonicalEn: 'Sandoz', canonicalAr: 'ساندوز', terms: ['sandoz', 'ساندوز'] },
  { group: 'servier', canonicalEn: 'Servier', canonicalAr: 'سيرفييه', terms: ['servier', 'سيرفييه', 'سيرفير'] },
  { group: 'menarini', canonicalEn: 'Menarini', canonicalAr: 'ميناريني', terms: ['menarini', 'ميناريني'] },
  { group: 'takeda', canonicalEn: 'Takeda', canonicalAr: 'تاكيدا', terms: ['takeda', 'تاكيدا'] },
  { group: 'novo nordisk', canonicalEn: 'Novo Nordisk', canonicalAr: 'نوفو نورديسك', terms: ['novo nordisk', 'نوفو نورديسك'] },
  { group: 'teva', canonicalEn: 'Teva', canonicalAr: 'تيفا', terms: ['teva', 'تيفا'] },
  { group: 'haleon', canonicalEn: 'Haleon', canonicalAr: 'هاليون', terms: ['haleon', 'هاليون'] },
  { group: 'amgen', canonicalEn: 'Amgen', canonicalAr: 'أمجين', terms: ['amgen', 'أمجين', 'امجين'] },
  { group: 'gilead', canonicalEn: 'Gilead Sciences', canonicalAr: 'جيلياد', terms: ['gilead', 'gilead sciences', 'جيلياد'] },
  { group: 'saja', canonicalEn: 'SAJA Pharmaceuticals', canonicalAr: 'ساجا الدوائية', terms: ['saja', 'saja pharma', 'saja pharmaceuticals', 'ساجا', 'ساجا الدوائية'] },
  { group: 'avalon', canonicalEn: 'Avalon Pharma', canonicalAr: 'أفالون فارما', terms: ['avalon', 'avalon pharma', 'أفالون', 'افالون', 'أفالون فارما', 'افالون فارما'] },
  { group: 'riyadh pharma', canonicalEn: 'Riyadh Pharma', canonicalAr: 'الرياض فارما', terms: ['riyadh pharma', 'الرياض فارما', 'دواء الرياض'] },
  { group: 'dar al dawa', canonicalEn: 'Dar Al Dawa', canonicalAr: 'دار الدواء', terms: ['dar al dawa', 'dad', 'دار الدواء'] },
  { group: 'eva pharma', canonicalEn: 'Eva Pharma', canonicalAr: 'إيفا فارما', terms: ['eva pharma', 'إيفا فارما', 'ايفا فارما'] },
  { group: 'eipico', canonicalEn: 'EIPICO', canonicalAr: 'إيبيكو', terms: ['eipico', 'إيبيكو', 'ايبيكو'] },
  { group: 'pharco', canonicalEn: 'Pharco Pharmaceuticals', canonicalAr: 'فاركو للأدوية', terms: ['pharco', 'pharco pharmaceuticals', 'فاركو', 'فاركو للأدوية'] },
  { group: 'amoun', canonicalEn: 'Amoun Pharmaceutical', canonicalAr: 'آمون للأدوية', terms: ['amoun', 'amoun pharmaceutical', 'آمون', 'امون', 'أمون للأدوية'] },
  { group: 'sedico', canonicalEn: 'SEDICO', canonicalAr: 'سيديكو', terms: ['sedico', 'سيديكو'] },
  { group: 'rameda', canonicalEn: 'Rameda', canonicalAr: 'راميدا', terms: ['rameda', 'راميدا'] },
  { group: 'organon', canonicalEn: 'Organon', canonicalAr: 'أورجانون', terms: ['organon', 'أورجانون', 'اورجانون'] },
  { group: 'viatris', canonicalEn: 'Viatris', canonicalAr: 'فياتريس', terms: ['viatris', 'فياتريس'] },
  { group: 'mylan', canonicalEn: 'Mylan', canonicalAr: 'مايلان', terms: ['mylan', 'مايلان'] },
  { group: 'alcon', canonicalEn: 'Alcon', canonicalAr: 'ألكون', terms: ['alcon', 'ألكون', 'الكون'] },
  { group: 'chiesi', canonicalEn: 'Chiesi', canonicalAr: 'كيسي', terms: ['chiesi', 'كيسي', 'تشيسي'] },
  { group: 'ferring', canonicalEn: 'Ferring', canonicalAr: 'فيرينج', terms: ['ferring', 'فيرينج', 'فيرينغ'] },
  { group: 'lundbeck', canonicalEn: 'Lundbeck', canonicalAr: 'لوندبيك', terms: ['lundbeck', 'لوندبيك'] },
  { group: 'ipsen', canonicalEn: 'Ipsen', canonicalAr: 'إبسن', terms: ['ipsen', 'إبسن', 'ابسن'] },
  { group: 'ucb', canonicalEn: 'UCB', canonicalAr: 'يو سي بي', terms: ['ucb', 'يو سي بي'] },
  { group: 'allergan', canonicalEn: 'Allergan', canonicalAr: 'أليرجان', terms: ['allergan', 'أليرجان', 'اليرجان'] },
  { group: 'daiichi sankyo', canonicalEn: 'Daiichi Sankyo', canonicalAr: 'دايتشي سانكيو', terms: ['daiichi sankyo', 'دايتشي سانكيو'] },
  { group: 'astellas', canonicalEn: 'Astellas', canonicalAr: 'أستيلاس', terms: ['astellas', 'أستيلاس', 'استيلاس'] },
  { group: 'otsuka', canonicalEn: 'Otsuka', canonicalAr: 'أوتسوكا', terms: ['otsuka', 'أوتسوكا', 'اوتسوكا'] },
  { group: 'eisai', canonicalEn: 'Eisai', canonicalAr: 'إيساي', terms: ['eisai', 'إيساي', 'ايساي'] },
  { group: 'stada', canonicalEn: 'STADA', canonicalAr: 'ستادا', terms: ['stada', 'ستادا'] },
  { group: 'krka', canonicalEn: 'KRKA', canonicalAr: 'كركا', terms: ['krka', 'كركا'] },
  { group: 'zentiva', canonicalEn: 'Zentiva', canonicalAr: 'زينتيفا', terms: ['zentiva', 'زينتيفا'] },
  { group: 'gedeon richter', canonicalEn: 'Gedeon Richter', canonicalAr: 'جيديون ريختر', terms: ['gedeon richter', 'جيديون ريختر'] },
  { group: 'sun pharma', canonicalEn: 'Sun Pharma', canonicalAr: 'صن فارما', terms: ['sun pharma', 'صن فارما'] },
  { group: 'cipla', canonicalEn: 'Cipla', canonicalAr: 'سيبلا', terms: ['cipla', 'سيبلا'] },
  { group: 'jpm', canonicalEn: 'Jordanian Pharmaceutical Manufacturing (JPM)', canonicalAr: 'الأردنية لإنتاج الأدوية', terms: ['jpm', 'jordanian pharmaceutical manufacturing', 'الأردنية لإنتاج الأدوية'] },
  { group: 'ms pharma', canonicalEn: 'MS Pharma', canonicalAr: 'إم إس فارما', terms: ['ms pharma', 'إم إس فارما', 'ام اس فارما'] },
  { group: 'biogen', canonicalEn: 'Biogen', canonicalAr: 'بيوجين', terms: ['biogen', 'بيوجين'] },
];

const BILINGUAL_BY_GROUP = new Map<string, BilingualPharmaEntry>(
  BILINGUAL_PHARMA_EQUIVALENTS.map((e) => [e.group, e])
);

const CORPORATE_STOPWORDS_EN_RE =
  /\b(the|co|company|corp|corporation|inc|incorporated|ltd|limited|llc|plc|sa|s\.a|ag|gmbh|kgaa|bv|nv|spa|s\.p\.a|pharma|pharmaceutical|pharmaceuticals|laboratories|laboratory|labs|lab|industries|industry|medical|healthcare|health|sciences|group|holding|holdings|international|intl)\b/gi;
const CORPORATE_STOPWORDS_AR_RE =
  /(شركة|مؤسسة|مصنع|للأدوية|للدواء|لصناعة الأدوية|لإنتاج الأدوية|الدوائية|الأدوية|الصناعات الدوائية|المحدودة|القابضة|العالمية|المساهمة)/g;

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

function normalizeCountryKey(raw: string): string {
  return normalizeArabicOrthography(normalizeManufacturerExactKey(raw));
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

function isArabicName(s: string): boolean {
  return ARABIC_CHAR_RE.test(s);
}

function isLatinName(s: string): boolean {
  return LATIN_CHAR_RE.test(s);
}

/**
 * Matches a raw company name to an unambiguous curated bilingual identity entry.
 * Returns null if no unambiguous match exists (never guesses or merges distinct brands).
 */
export function findBilingualIdentityForName(raw: string): BilingualPharmaEntry | null {
  const exact = normalizeArabicOrthography(normalizeManufacturerExactKey(raw));
  const skeleton = buildReviewSkeleton(raw);
  if (!exact) return null;

  // First pass: exact equality or skeleton equality (highest precision — avoids Merck vs MSD clash)
  for (const entry of BILINGUAL_PHARMA_EQUIVALENTS) {
    for (const term of entry.terms) {
      const normTerm = normalizeArabicOrthography(normalizeManufacturerExactKey(term));
      if (!normTerm) continue;
      if (exact === normTerm || skeleton === normTerm) {
        return entry;
      }
    }
  }

  // Second pass: multi-word canonical phrase match inside longer corporate legal name
  // e.g. "Boehringer Ingelheim Pharma GmbH & Co. KG" -> boehringer
  //      "MSD Sharp & Dohme" -> msd
  const paddedExact = ` ${exact.replace(/[.,;،؛'"`()[\]{}\-_/\\]/g, ' ').replace(/\s+/g, ' ').trim()} `;
  for (const entry of BILINGUAL_PHARMA_EQUIVALENTS) {
    for (const term of entry.terms) {
      const normTerm = normalizeArabicOrthography(normalizeManufacturerExactKey(term));
      const wordCount = normTerm.split(' ').filter(Boolean).length;
      if (wordCount >= 2 && paddedExact.includes(` ${normTerm} `)) {
        return entry;
      }
    }
  }

  return null;
}

function findBilingualGroupsForName(raw: string): Set<string> {
  const exact = normalizeArabicOrthography(normalizeManufacturerExactKey(raw));
  const skeleton = buildReviewSkeleton(raw);
  const matched = new Set<string>();
  if (!exact) return matched;

  const idEntry = findBilingualIdentityForName(raw);
  if (idEntry) {
    matched.add(idEntry.group);
    return matched;
  }

  for (const entry of BILINGUAL_PHARMA_EQUIVALENTS) {
    for (const term of entry.terms) {
      const normTerm = normalizeArabicOrthography(normalizeManufacturerExactKey(term));
      if (!normTerm) continue;
      const tokens = skeleton.split(' ');
      if (normTerm.length >= 4 && tokens.includes(normTerm)) {
        matched.add(entry.group);
        break;
      }
    }
  }
  return matched;
}

function getCrossScriptHintsForVariants(variants: string[], groupId: string | null): string[] {
  const hints = new Set<string>();
  if (groupId) {
    const entry = BILINGUAL_BY_GROUP.get(groupId);
    if (entry) {
      hints.add(entry.canonicalEn);
      hints.add(entry.canonicalAr);
      for (const t of entry.terms) hints.add(t);
    }
  }
  for (const variant of variants) {
    const groups = findBilingualGroupsForName(variant);
    for (const g of groups) {
      const entry = BILINGUAL_BY_GROUP.get(g);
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

function choosePreferredDisplayName(
  variantCounts: Map<string, number>,
  predicate?: (s: string) => boolean
): string {
  let best = '';
  let bestScore = -1;

  for (const [variant, count] of variantCounts.entries()) {
    const cleaned = variant.replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;
    if (predicate && !predicate(cleaned)) continue;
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
  const normA = new Set(countriesA.map(normalizeCountryKey));
  for (const cb of countriesB) {
    if (normA.has(normalizeCountryKey(cb))) return 'match';
  }
  return 'conflict';
}

interface UnifiedKeyResolver {
  resolve: (rawExactKey: string, rawName: string) => string;
  ruleIdsByTarget: Map<string, string[]>;
  autoPairsByTarget: Map<string, AutoUnifiedVariantPair[]>;
  bilingualGroupByTarget: Map<string, string>;
}

/**
 * Builds the Company Identity & Alias Mapping resolver:
 * 1. Applies manual pharmacist merges (`decisions.merges`)
 * 2. Applies manual custom alias links (`decisions.profileOverrides[k].customAliases`)
 * 3. Auto-unifies exact-normalized variants AND unambiguous curated Arabic/English equivalents
 *    (e.g., Boehringer Ingelheim <-> بورينجر إنجلهايم), EXCEPT when explicitly split via `rejectedPairIds`!
 */
function buildUnifiedIdentityResolver(
  rawManufacturerNames: Map<string, string>,
  decisions?: CompanyUserDecisions
): UnifiedKeyResolver {
  const rejectedSet = new Set((decisions?.rejectedPairIds || []).map((r) => r.pairId));
  const parent = new Map<string, string>();
  const ruleIdsByTarget = new Map<string, string[]>();
  const autoPairsByTarget = new Map<string, AutoUnifiedVariantPair[]>();
  const bilingualGroupByTarget = new Map<string, string>();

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

  const unionInto = (targetKey: string, sourceKey: string) => {
    const rTarget = find(targetKey);
    const rSource = find(sourceKey);
    if (rTarget !== rSource) {
      parent.set(rSource, rTarget);
    }
    return rTarget;
  };

  // Helper to check if two keys were explicitly separated by the pharmacist
  const isPairRejected = (a: string, b: string) => rejectedSet.has(makeCanonicalPairId(a, b));

  // Step 1: Index manual custom aliases from profileOverrides
  const aliasToTarget = new Map<string, string>();
  if (decisions?.profileOverrides) {
    for (const [targetKey, override] of Object.entries(decisions.profileOverrides)) {
      for (const alias of override.customAliases || []) {
        const ak = normalizeManufacturerExactKey(alias);
        if (ak && ak !== targetKey) {
          aliasToTarget.set(ak, targetKey);
        }
        const aCompact = normalizeArabicOrthography(ak);
        if (aCompact && aCompact !== targetKey) {
          aliasToTarget.set(aCompact, targetKey);
        }
      }
    }
  }

  // Step 2: Apply user-approved manual merges
  if (decisions && decisions.merges.length > 0) {
    for (const rule of decisions.merges) {
      const root = unionInto(rule.primaryKey, rule.mergedKey);
      const list = ruleIdsByTarget.get(root) || [];
      list.push(rule.id);
      ruleIdsByTarget.set(root, list);
    }
  }

  // Step 3: Auto-unify exact Arabic-orthography equivalents & manual custom alias hits
  const orthographyAnchor = new Map<string, string>();
  for (const [rawExactKey, rawName] of rawManufacturerNames.entries()) {
    // Check manual alias mapping
    const orthKey = normalizeArabicOrthography(rawExactKey);
    const manualTarget = aliasToTarget.get(rawExactKey) || aliasToTarget.get(orthKey);
    if (manualTarget && manualTarget !== rawExactKey && !isPairRejected(manualTarget, rawExactKey)) {
      const root = unionInto(manualTarget, rawExactKey);
      const list = autoPairsByTarget.get(root) || [];
      const pairId = makeCanonicalPairId(manualTarget, rawExactKey);
      if (!list.some((p) => p.pairId === pairId)) {
        list.push({
          pairId,
          keyA: manualTarget,
          keyB: rawExactKey,
          nameA: rawManufacturerNames.get(manualTarget) || manualTarget,
          nameB: rawName,
          source: 'manual_alias',
        });
        autoPairsByTarget.set(root, list);
      }
      continue;
    }

    // Exact Arabic orthography match (e.g., أسترازينيكا == استرازينيكا)
    if (orthographyAnchor.has(orthKey)) {
      const anchor = orthographyAnchor.get(orthKey)!;
      if (anchor !== rawExactKey && !isPairRejected(anchor, rawExactKey)) {
        const root = unionInto(anchor, rawExactKey);
        const list = autoPairsByTarget.get(root) || [];
        const pairId = makeCanonicalPairId(anchor, rawExactKey);
        if (!list.some((p) => p.pairId === pairId)) {
          list.push({
            pairId,
            keyA: anchor,
            keyB: rawExactKey,
            nameA: rawManufacturerNames.get(anchor) || anchor,
            nameB: rawName,
            source: 'exact_norm',
          });
          autoPairsByTarget.set(root, list);
        }
      }
    } else {
      orthographyAnchor.set(orthKey, rawExactKey);
    }
  }

  // Step 4: Auto-unify unambiguous curated bilingual identities (Boehringer Ingelheim <-> بورينجر إنجلهايم)
  const bilingualAnchor = new Map<string, string>();
  const keyToGroup = new Map<string, BilingualPharmaEntry>();

  // Deterministic ordering: prefer Latin exact key as anchor when available
  const sortedEntries = Array.from(rawManufacturerNames.entries()).sort((a, b) => {
    const aLatin = isLatinName(a[1]) ? 0 : 1;
    const bLatin = isLatinName(b[1]) ? 0 : 1;
    if (aLatin !== bLatin) return aLatin - bLatin;
    return a[0].localeCompare(b[0]);
  });

  for (const [rawExactKey, rawName] of sortedEntries) {
    const entry = findBilingualIdentityForName(rawName);
    if (!entry) continue;
    keyToGroup.set(rawExactKey, entry);

    if (!bilingualAnchor.has(entry.group)) {
      bilingualAnchor.set(entry.group, rawExactKey);
    } else {
      const anchorKey = bilingualAnchor.get(entry.group)!;
      if (anchorKey === rawExactKey) continue;
      if (isPairRejected(anchorKey, rawExactKey)) continue;

      const rootAnchor = find(anchorKey);
      const rootCurrent = find(rawExactKey);
      if (rootAnchor !== rootCurrent && !isPairRejected(rootAnchor, rootCurrent)) {
        const mergedRoot = unionInto(rootAnchor, rootCurrent);
        const list = autoPairsByTarget.get(mergedRoot) || [];
        const pairId = makeCanonicalPairId(anchorKey, rawExactKey);
        if (!list.some((p) => p.pairId === pairId)) {
          list.push({
            pairId,
            keyA: anchorKey,
            keyB: rawExactKey,
            nameA: rawManufacturerNames.get(anchorKey) || anchorKey,
            nameB: rawName,
            source: 'bilingual_dictionary',
          });
          autoPairsByTarget.set(mergedRoot, list);
        }
      }
    }
  }

  // Re-index ruleIds, autoPairs, and bilingualGroup onto their final Union-Find roots
  const finalRuleIds = new Map<string, string[]>();
  for (const [k, ids] of ruleIdsByTarget.entries()) {
    const r = find(k);
    const prev = finalRuleIds.get(r) || [];
    for (const id of ids) {
      if (!prev.includes(id)) prev.push(id);
    }
    finalRuleIds.set(r, prev);
  }

  const finalAutoPairs = new Map<string, AutoUnifiedVariantPair[]>();
  for (const [k, pairs] of autoPairsByTarget.entries()) {
    const r = find(k);
    const prev = finalAutoPairs.get(r) || [];
    for (const p of pairs) {
      if (!prev.some((x) => x.pairId === p.pairId)) prev.push(p);
    }
    finalAutoPairs.set(r, prev);
  }

  for (const [k, entry] of keyToGroup.entries()) {
    const r = find(k);
    if (!bilingualGroupByTarget.has(r)) {
      bilingualGroupByTarget.set(r, entry.group);
    }
  }

  return {
    resolve: (rawExactKey: string) => find(rawExactKey),
    ruleIdsByTarget: finalRuleIds,
    autoPairsByTarget: finalAutoPairs,
    bilingualGroupByTarget,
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
      const pairId = makeCanonicalPairId(a.company.key, b.company.key);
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
        reasonLabelAr = 'تطابق محتمل بين الاسم العربي والإنجليزي أو الاختصار';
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

  pairs.sort((p1, p2) => {
    const score = (p: SimilarCompanyPair) =>
      (p.confidence === 'high' ? 10 : 0) +
      (p.countryStatus === 'match' ? 5 : p.countryStatus === 'unknown' ? 2 : 0);
    return score(p2) - score(p1);
  });

  return pairs.slice(0, maxPairs);
}

/**
 * Lightweight count of unified manufacturer companies (matches CompaniesView icons count 1:1).
 * Excludes marketingCompany, packagingCompany, and batch.supplier.
 */
export function countUniqueManufacturerCompanies(
  drugs: Array<Pick<DrugFull, 'id' | 'manufacturer'>>,
  decisions?: CompanyUserDecisions
): number {
  const rawManufacturerNames = new Map<string, string>();
  const seenIds = new Set<string>();
  for (let i = 0; i < drugs.length; i++) {
    const d = drugs[i];
    if (seenIds.has(d.id)) continue;
    seenIds.add(d.id);
    const trimmed = (d.manufacturer || '').trim();
    if (!trimmed) continue;
    const key = normalizeManufacturerExactKey(trimmed);
    if (key && !rawManufacturerNames.has(key)) {
      rawManufacturerNames.set(key, trimmed.replace(/\s+/g, ' ').trim());
    }
  }
  if (rawManufacturerNames.size === 0) return 0;
  const resolver = buildUnifiedIdentityResolver(rawManufacturerNames, decisions);
  const roots = new Set<string>();
  for (const [k, rawName] of rawManufacturerNames.entries()) {
    roots.add(resolver.resolve(k, rawName));
  }
  return roots.size;
}

/**
 * Discovers and aggregates ALL real pharmaceutical MANUFACTURING companies from existing
 * drug records across ALL categories.
 *
 * STRICT ROLE SEPARATION:
 *   - `drug.manufacturer`     -> Creates & groups company icons in this directory.
 *   - `drug.marketingCompany` -> NEVER creates a standalone icon (shown inside drug file as مسوّقة).
 *   - `drug.packagingCompany` -> NEVER creates a standalone icon (shown inside drug file as مغلّفة).
 *   - `batch.supplier`        -> NEVER creates a standalone icon.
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
  const decisions = options?.decisions;

  const drugsById = new Map<string, DrugFull>();
  const rawManufacturerNames = new Map<string, string>();
  let marketingOnlyDrugsCount = 0;
  let packagingOnlyDrugsCount = 0;

  for (let i = 0; i < drugs.length; i++) {
    const d = drugs[i];
    if (drugsById.has(d.id)) continue;
    drugsById.set(d.id, d);

    const mfg = (d.manufacturer || '').trim();
    if (mfg) {
      const exactKey = normalizeManufacturerExactKey(mfg);
      if (exactKey && !rawManufacturerNames.has(exactKey)) {
        rawManufacturerNames.set(exactKey, mfg.replace(/\s+/g, ' ').trim());
      }
    } else {
      if ((d.marketingCompany || '').trim()) marketingOnlyDrugsCount += 1;
      if ((d.packagingCompany || '').trim()) packagingOnlyDrugsCount += 1;
    }
  }

  const resolver = buildUnifiedIdentityResolver(rawManufacturerNames, decisions);
  const linkedDrugIds = new Set<string>();

  const buckets = new Map<
    string,
    {
      variantCounts: Map<string, number>;
      primaryVariantCounts: Map<string, number>;
      allDrugsById: Map<string, DrugFull>;
      countryBuckets: Map<string, { labels: Map<string, number>; total: number }>;
      categoryIds: Set<string>;
      imagesCount: number;
    }
  >();

  const ensureBucket = (targetKey: string) => {
    let bucket = buckets.get(targetKey);
    if (!bucket) {
      bucket = {
        variantCounts: new Map<string, number>(),
        primaryVariantCounts: new Map<string, number>(),
        allDrugsById: new Map<string, DrugFull>(),
        countryBuckets: new Map<string, { labels: Map<string, number>; total: number }>(),
        categoryIds: new Set<string>(),
        imagesCount: 0,
      };
      buckets.set(targetKey, bucket);
    }
    return bucket;
  };

  for (const drug of drugsById.values()) {
    const trimmed = (drug.manufacturer || '').trim();
    if (!trimmed) continue;
    const exactKey = normalizeManufacturerExactKey(trimmed);
    if (!exactKey) continue;

    const cleanedVariant = trimmed.replace(/\s+/g, ' ').trim();
    const targetKey = resolver.resolve(exactKey, cleanedVariant);
    const bucket = ensureBucket(targetKey);

    bucket.variantCounts.set(cleanedVariant, (bucket.variantCounts.get(cleanedVariant) || 0) + 1);
    if (exactKey === targetKey) {
      bucket.primaryVariantCounts.set(
        cleanedVariant,
        (bucket.primaryVariantCounts.get(cleanedVariant) || 0) + 1
      );
    }

    if (!bucket.allDrugsById.has(drug.id)) {
      bucket.allDrugsById.set(drug.id, drug);
      linkedDrugIds.add(drug.id);

      const rawCountry = (drug.countryOfOrigin || '').trim();
      if (rawCountry) {
        const cKey = normalizeCountryKey(rawCountry);
        let cBucket = bucket.countryBuckets.get(cKey);
        if (!cBucket) {
          cBucket = { labels: new Map<string, number>(), total: 0 };
          bucket.countryBuckets.set(cKey, cBucket);
        }
        cBucket.labels.set(rawCountry, (cBucket.labels.get(rawCountry) || 0) + 1);
        cBucket.total += 1;
      }

      if (drug.categoryId) bucket.categoryIds.add(drug.categoryId);
      if (Array.isArray(drug.images) && drug.images.length > 0) {
        bucket.imagesCount += 1;
      }
    }
  }

  const companies: PharmaceuticalCompanySummary[] = [];
  const companyMap = new Map<string, PharmaceuticalCompanySummary>();
  let autoUnifiedCompaniesCount = 0;
  let linkedAliasesCount = 0;
  const activeUserMergedRuleIds = new Set<string>();

  for (const [key, bucket] of buckets.entries()) {
    const companyDrugs = Array.from(bucket.allDrugsById.values());
    if (companyDrugs.length === 0) continue;

    const override = decisions?.profileOverrides?.[key];
    const bilingualGroupId = resolver.bilingualGroupByTarget.get(key) || null;
    const bilingualEntry = bilingualGroupId ? BILINGUAL_BY_GROUP.get(bilingualGroupId) || null : null;

    const officialName =
      bucket.primaryVariantCounts.size > 0
        ? choosePreferredDisplayName(bucket.primaryVariantCounts)
        : choosePreferredDisplayName(bucket.variantCounts);

    const detectedEn =
      choosePreferredDisplayName(bucket.variantCounts, isLatinName) ||
      bilingualEntry?.canonicalEn ||
      '';
    const detectedAr =
      choosePreferredDisplayName(bucket.variantCounts, isArabicName) ||
      bilingualEntry?.canonicalAr ||
      '';

    const nameEn = (override?.nameEn || '').trim() || detectedEn;
    const nameAr = (override?.nameAr || '').trim() || detectedAr;
    const displayName = nameEn || nameAr || officialName;

    const rawVariants = Array.from(bucket.variantCounts.keys()).sort((a, b) =>
      a.localeCompare(b, ['ar', 'en'], { sensitivity: 'base' })
    );
    const customAliases = (override?.customAliases || []).slice();
    const aliasesSet = new Set<string>(rawVariants.filter((v) => v !== displayName));
    for (const ca of customAliases) {
      if (ca !== displayName) aliasesSet.add(ca);
    }
    const aliases = Array.from(aliasesSet).sort((a, b) =>
      a.localeCompare(b, ['ar', 'en'], { sensitivity: 'base' })
    );

    const ruleIds = (resolver.ruleIdsByTarget.get(key) || []).slice();
    for (const rid of ruleIds) activeUserMergedRuleIds.add(rid);
    const autoUnifiedPairs = (resolver.autoPairsByTarget.get(key) || []).slice();

    const autoUnified = rawVariants.length > 1 || autoUnifiedPairs.length > 0;
    if (autoUnified) autoUnifiedCompaniesCount += 1;
    linkedAliasesCount += aliases.length;

    const countryCounts: CompanyCountryCount[] = Array.from(bucket.countryBuckets.values())
      .map((cb) => ({
        country: choosePreferredDisplayName(cb.labels),
        count: cb.total,
      }))
      .filter((x) => Boolean(x.country))
      .sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        return a.country.localeCompare(b.country, ['ar', 'en'], { sensitivity: 'base' });
      });

    const countries = countryCounts.map((cc) => cc.country);

    const summary: PharmaceuticalCompanySummary = {
      companyId: generateStableCompanyId(key),
      key,
      displayName,
      nameEn,
      nameAr,
      officialName,
      rawVariants,
      customAliases,
      aliases,
      crossScriptHints: getCrossScriptHintsForVariants(rawVariants, bilingualGroupId),
      bilingualGroupId,
      roles: ['manufacturer'],
      drugsByRole: {
        manufacturer: companyDrugs,
        marketing: [],
        distributor: [],
      },
      roleCounts: {
        manufacturer: companyDrugs.length,
        marketing: 0,
        distributor: 0,
      },
      drugs: companyDrugs,
      drugCount: companyDrugs.length,
      countries,
      countryCounts,
      hasMultipleCountries: countryCounts.length > 1,
      categoryIds: Array.from(bucket.categoryIds),
      categoryCount: bucket.categoryIds.size,
      imagesCount: bucket.imagesCount,
      autoUnified,
      autoUnifiedPairs,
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
    marketingOnlyDrugsCount,
    packagingOnlyDrugsCount,
    rawKeysCount: rawManufacturerNames.size,
    autoUnifiedCompaniesCount,
    linkedAliasesCount,
    userMergedPairsCount: activeUserMergedRuleIds.size,
    similarPairs,
    totalsByRole: {
      manufacturer: companies.length,
      marketing: 0,
      distributor: 0,
    },
  };
}

export function filterAndSortCompanies(
  companies: PharmaceuticalCompanySummary[],
  query: string,
  sortMode: CompanySortMode,
  _roleFilter: CompanyRoleFilter = 'all'
): PharmaceuticalCompanySummary[] {
  const q = normalizeArabicOrthography(query.trim().toLowerCase());

  const filtered = companies.filter((c) => {
    if (!q) return true;
    if (normalizeArabicOrthography(c.displayName.toLowerCase()).includes(q)) return true;
    if (c.nameEn && normalizeArabicOrthography(c.nameEn.toLowerCase()).includes(q)) return true;
    if (c.nameAr && normalizeArabicOrthography(c.nameAr.toLowerCase()).includes(q)) return true;
    if (c.companyId.toLowerCase().includes(q)) return true;
    if (c.key.includes(q)) return true;
    if (c.rawVariants.some((v) => normalizeArabicOrthography(v.toLowerCase()).includes(q))) return true;
    if (c.customAliases.some((v) => normalizeArabicOrthography(v.toLowerCase()).includes(q))) return true;
    if (c.crossScriptHints.some((h) => normalizeArabicOrthography(h.toLowerCase()).includes(q))) return true;
    if (c.countries.some((country) => normalizeArabicOrthography(country.toLowerCase()).includes(q))) return true;
    return false;
  });

  filtered.sort((a, b) => {
    if (sortMode === 'count_desc') {
      const diff = b.drugCount - a.drugCount;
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
  return path.map((p) => p.nameAr || p.nameEn).filter(Boolean).join(' – ');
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
        if ((d.countryOfOrigin || '').trim() && normalizeArabicOrthography(d.countryOfOrigin.toLowerCase()).includes(q)) return true;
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

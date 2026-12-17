import dns from 'dns/promises';
import net from 'net';
import { GoogleGenAI } from '@google/genai';
import {
  CENTRAL_GEMINI_ACTIVE_MODELS,
  CENTRAL_GEMINI_PRIMARY_MODEL,
} from './aiModelCatalog.ts';
import type { CountryPriceSourceId } from '../shared/countryMarkets.ts';
import {
  getGeminiFreeClient,
  markGeminiExternalFailure,
  markGeminiExternalSuccess,
  routeFreeAiTextJson,
  type AiExecutionMeta,
} from './freeAiRouter.ts';

export type PriceSourceKind = 'official' | 'published_retail' | 'distributor' | 'none';
export type PriceLookupStatus =
  | 'official_found'
  | 'commercial_found'
  | 'not_found'
  | 'error';

export type PriceSearchSourceId = CountryPriceSourceId;
export type SaudiPriceSourceId = 'sfda' | 'nahdi' | 'aldawaa' | 'lemon' | 'united' | 'google' | 'all';

export const PRICE_SOURCE_LABELS_AR: Record<SaudiPriceSourceId, string> = {
  sfda: 'هيئة الغذاء والدواء السعودية (SFDA)',
  nahdi: 'صيدلية النهدي (Nahdi)',
  aldawaa: 'صيدلية الدواء (Al-Dawaa)',
  lemon: 'صيدلية ليمون (Lemon)',
  united: 'صيدليات المتحدة (United Pharmacy)',
  google: 'محرك بحث Google',
  all: 'البحث الشامل من جميع المصادر السابقة',
};

export interface SfdaPriceSearchInput {
  countryCode?: string;
  barcode?: string;
  ean13?: string;
  brandName?: string;
  genericName?: string;
  strength?: string;
  dosageForm?: string;
  packSize?: string;
  manufacturer?: string;
  registrationNumber?: string;
  sourceMode?: PriceSearchSourceId;
  includeCommercialComparison?: boolean;
}

export interface AllowedPriceOffer {
  sourceId?: PriceSearchSourceId;
  countryCode?: string;
  pharmacyName: string;
  price: string;
  originalPrice?: string;
  discountPrice?: string;
  hasDiscount?: boolean;
  currency: string;
  priceUnitMode?: 'pack' | 'unit' | 'unknown';
  unitPrice?: string;
  packTotalPrice?: string;
  url: string;
  priceType: 'official' | 'published_retail' | 'distributor';
  matchedBrandName?: string;
  matchedStrength?: string;
  matchedDosageForm?: string;
  matchedPackSize?: string;
  matchedManufacturer?: string;
  updatedAt?: string;
  fetchedAt?: string;
}

export interface PriceSourceAuditItem {
  id: string;
  nameAr: string;
  status: 'matched' | 'not_found' | 'error' | 'skipped';
  noteAr: string;
  url?: string;
}

export interface MatchedPriceSpecs {
  brandName: string;
  genericName: string;
  strength: string;
  dosageForm: string;
  packSize: string;
  manufacturer: string;
  registrationNumber?: string;
  authorizationStatus?: string;
  marketingStatus?: string;
}

export interface SfdaPriceLookupResultPayload {
  countryCode?: string;
  status: PriceLookupStatus;
  priceType: PriceSourceKind;
  selectedSource: PriceSearchSourceId;
  barcode: string;
  officialPrice: string | null;
  recommendedPrice: string | null;
  originalPrice?: string | null;
  discountPrice?: string | null;
  hasDiscount?: boolean;
  priceUnitMode?: 'pack' | 'unit' | 'unknown';
  unitPrice?: string | null;
  packTotalPrice?: string | null;
  currency: string;
  message: string;
  failureReason?: string;
  sourceName: string;
  sourceUrl: string;
  updatedAt: string;
  lastCheckedAt: string;
  registrationNumber: string;
  matchedSpecs: MatchedPriceSpecs | null;
  product: {
    brandName: string;
    genericName: string;
    activeIngredients: Array<{ name: string; strength: string; unit?: string; percentage?: string }>;
    strength: string;
    dosageForm: string;
    packSize: string;
    manufacturer: string;
    countryOfOrigin: string;
  } | null;
  pharmacyPrices: AllowedPriceOffer[];
  checkedSources: PriceSourceAuditItem[];
  aiEngineUsed?: string;
  sources: Array<{
    sourceName: string;
    sourceType: 'FDA' | 'DailyMed' | 'EMA' | 'NHS' | 'MedlinePlus' | 'Book' | 'Guideline' | 'Other';
    publicationTitle: string;
    url: string;
    publishedDate: string;
    supportedSections: string[];
  }>;
}

const SFDA_BASE = 'https://www.sfda.gov.sa';
const SFDA_LIST_URL = `${SFDA_BASE}/en/drugs-list`;

export const BROWSER_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9,ar;q=0.8',
  Accept: 'text/html,application/xhtml+xml,application/json,*/*',
};

export function sanitizeHttpUrl(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

function isPrivateIpAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((p) => Number.isNaN(p))) return true;
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    return (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80') ||
      lower.includes('::ffff:127.') ||
      lower.includes('::ffff:10.') ||
      lower.includes('::ffff:192.168.') ||
      lower.includes('::ffff:169.254.')
    );
  }
  return true;
}

export async function assertSafeExternalFetchUrl(rawUrl: string): Promise<string | null> {
  const clean = sanitizeHttpUrl(rawUrl);
  if (!clean) return null;
  try {
    const parsed = new URL(clean);
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.localhost')
    ) {
      return null;
    }
    if (net.isIP(host)) {
      return isPrivateIpAddress(host) ? null : clean;
    }
    const resolved = await dns.lookup(host, { all: true }).catch(() => []);
    if (resolved.length === 0) return null;
    if (resolved.some((addr) => isPrivateIpAddress(addr.address))) {
      return null;
    }
    return clean;
  } catch {
    return null;
  }
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num) || 32));
}

export function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
}

export function formatPriceNumber(raw: string | number | null | undefined, decimals = 2): string | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).replace(/,/g, '').replace(/[^\d.]/g, '').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0 || num > 100_000) return null;
  if (decimals === 3) {
    return num.toFixed(3);
  }
  return num.toFixed(2).replace(/\.00$/, '');
}

const USAN_INN_MAP: Record<string, string[]> = {
  acetaminophen: ['paracetamol'],
  paracetamol: ['acetaminophen'],
  albuterol: ['salbutamol'],
  salbutamol: ['albuterol'],
  epinephrine: ['adrenaline'],
  adrenaline: ['epinephrine'],
  norepinephrine: ['noradrenaline'],
  frusemide: ['furosemide'],
  furosemide: ['frusemide'],
  amoxicillin: ['amoxycillin'],
  clavulanate: ['clavulanic acid'],
  'clavulanic acid': ['clavulanate'],
  omeprazole: ['omeprazole'],
};

const ARABIC_TO_ENGLISH_DRUG_HINTS: Array<[RegExp, string]> = [
  [/بانادول|بنادول/i, 'Panadol'],
  [/باراسيتامول/i, 'Paracetamol'],
  [/اوجمنتين|أوجمنتين|أوغمنتين/i, 'Augmentin'],
  [/اموكسيسيلين|أموكسيسيلين/i, 'Amoxicillin'],
  [/بروفين|إيبوبروفين|ايبوبروفين/i, 'Ibuprofen'],
  [/كونكور/i, 'Concor'],
  [/جلوكوفاج|غلوكوفاج/i, 'Glucophage'],
  [/ميتفورمين/i, 'Metformin'],
  [/ليبيتور/i, 'Lipitor'],
  [/اتورفاستاتين|أتورفاستاتين/i, 'Atorvastatin'],
  [/نيكسيوم/i, 'Nexium'],
  [/اوميبرازول|أوميبرازول/i, 'Omeprazole'],
  [/ايزوميبرازول|إيزوميبرازول/i, 'Esomeprazole'],
  [/فنتولين|فينتولين/i, 'Ventolin'],
  [/سالبوتامول/i, 'Salbutamol'],
  [/فولتارين/i, 'Voltaren'],
  [/زيرتك/i, 'Zyrtec'],
  [/ادفيل|أدفيل/i, 'Advil'],
  [/اسبرين|أسبرين/i, 'Aspirin'],
  [/كلافيوكس|كلافوكس/i, 'Klavox'],
  [/ميجاموكس|ميغاموكس/i, 'Megamox'],
  [/زيثروماكس/i, 'Zithromax'],
  [/ازيثرومايسين|أزيثرومايسين/i, 'Azithromycin'],
  [/سيبروفلوكساسين|سيبروباي/i, 'Ciprofloxacin'],
  [/لوسارتان/i, 'Losartan'],
  [/املوديبين|أملوديبين/i, 'Amlodipine'],
];

function extractArabicHintEnglish(text: string): string {
  for (const [rx, en] of ARABIC_TO_ENGLISH_DRUG_HINTS) {
    if (rx.test(text)) return en;
  }
  return '';
}

function getFormFamily(rawForm: string): string {
  const f = (rawForm || '').toLowerCase();
  if (!f) return '';
  if (/tablet|tabs?|caplet|film-coated|chewable|effervescent|orally\s*disintegrating|قرص|أقراص|اقراص|كابليت|فوار/.test(f)) {
    return 'tablet';
  }
  if (/capsule|caps?|كبسول/.test(f)) return 'capsule';
  if (/suspension|syrup|elixir|oral\s*solution|oral\s*liquid|شراب|معلق|سائل/.test(f)) {
    return 'liquid_oral';
  }
  if (/drop|قطر|نقط/.test(f)) return 'drops';
  if (/injection|vial|ampoule|infusion|solution\s*for\s*injection|powder\s*for\s*injection|حقن|أمبول|امبول|فيال|إبرة|ابرة|وريد/.test(f)) {
    return 'injection';
  }
  if (/cream|ointment|gel|lotion|cleanser|serum|wash|topical|كريم|مرهم|جل|لوشن|دهان|غسول/.test(f)) return 'topical';
  if (/spray|nasal|inhaler|nebulizer|بخاخ|استنشاق|رذاذ/.test(f)) return 'inhalation_spray';
  if (/suppository|pessary|تحاميل|تحميل|لبوس/.test(f)) return 'suppository';
  if (/sachet|powder|granules|أكياس|اكياس|بودر/.test(f)) return 'sachet';
  return '';
}

interface ParsedStrengthNumbers {
  numbers: number[];
  sumMgEquivalent: number | null;
}

function parseStrengthInfo(raw: string): ParsedStrengthNumbers {
  const s = (raw || '').toLowerCase().replace(/,/g, ' ');
  if (!s) return { numbers: [], sumMgEquivalent: null };
  const matches = [...s.matchAll(/(\d+(?:\.\d+)?)\s*(mg|mcg|ug|g|gm|iu|ml|%)?/gi)];
  const numbers: number[] = [];
  let sum = 0;
  let hasMass = false;
  for (const m of matches) {
    let val = Number(m[1]);
    if (!Number.isFinite(val) || val <= 0) continue;
    const unit = (m[2] || '').toLowerCase();
    if (unit === 'ml' && val <= 10 && numbers.length >= 1) continue;
    if (unit === 'g' || unit === 'gm') {
      val = val * 1000;
      hasMass = true;
    } else if (unit === 'mg') {
      hasMass = true;
    }
    numbers.push(val);
    if (val >= 1) sum += val;
  }
  return {
    numbers,
    sumMgEquivalent: numbers.length > 0 && (hasMass || sum > 0) ? sum : null,
  };
}

export function strengthsCompatible(requestedRaw: string, candidateRaw: string): {
  compatible: boolean;
  exact: boolean;
} {
  const req = parseStrengthInfo(requestedRaw);
  const cand = parseStrengthInfo(candidateRaw);
  if (req.numbers.length === 0 || cand.numbers.length === 0) {
    return { compatible: true, exact: false };
  }
  const candSet = new Set(cand.numbers);
  const exactOverlap = req.numbers.some((n) => candSet.has(n));
  const sumMatch =
    req.sumMgEquivalent !== null &&
    cand.sumMgEquivalent !== null &&
    Math.abs(req.sumMgEquivalent - cand.sumMgEquivalent) < 1;
  const reqPrimaryToCandSum =
    req.numbers.length === 1 &&
    cand.sumMgEquivalent !== null &&
    Math.abs(req.numbers[0] - cand.sumMgEquivalent) < 1;
  const candPrimaryToReqSum =
    cand.numbers.length === 1 &&
    req.sumMgEquivalent !== null &&
    Math.abs(cand.numbers[0] - req.sumMgEquivalent) < 1;

  if (exactOverlap || sumMatch || reqPrimaryToCandSum || candPrimaryToReqSum) {
    return { compatible: true, exact: true };
  }
  return { compatible: false, exact: false };
}

export function extractPackNumbers(raw: string): number[] {
  if (!raw) return [];
  return [...raw.matchAll(/(\d+(?:\.\d+)?)/g)]
    .map((m) => Number(m[1]))
    .filter((n) => Number.isFinite(n) && n > 0);
}

export function extractPackDescriptorFromTitle(title: string): string {
  const m = title.match(
    /(\d+\s*(?:tablets?|tabs?|capsules?|caps?|caplets?|pcs|pieces|sachets?|ampoules?|vials?|suppositor(?:y|ies)|ml|g|l|قرص|أقراص|كبسولة|كبسولات|مل))/i
  );
  return m ? m[1].trim() : '';
}

export function extractStrengthDescriptorFromTitle(title: string): string {
  const m = title.match(/(\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?\s*(?:mg|g|gm|mcg|iu|%))/i);
  return m ? m[1].trim() : '';
}

function cleanQueryToken(raw: string): string {
  return (raw || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^\p{L}\p{N}\s\-+]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildEnglishBrandSearchCandidates(brandName: string): string[] {
  const out: string[] = [];
  const add = (val: string) => {
    const v = val.trim();
    if (v && v.length >= 2 && !out.some((x) => x.toLowerCase() === v.toLowerCase())) {
      out.push(v);
    }
  };
  const asciiOnly = cleanQueryToken(brandName.replace(/[\u0600-\u06FF]+/g, ' '));
  if (asciiOnly) {
    const withoutDose = asciiOnly
      .replace(/\b\d+(?:\.\d+)?\s*(mg|g|mcg|ml|iu|%)\b/gi, ' ')
      .replace(/\b(tablets?|tabs?|capsules?|caps?|syrup|suspension|drops?|cream|gel|ointment|injection|ampoules?|vials?|extra|advance|plus|forte|duo|sr|xr|er|cr)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    add(asciiOnly);
    if (withoutDose && withoutDose !== asciiOnly) add(withoutDose);
    const firstWord = (withoutDose || asciiOnly).split(/\s+/)[0];
    if (firstWord && firstWord.length >= 3) add(firstWord);
  }
  const arabicHint = extractArabicHintEnglish(brandName);
  if (arabicHint) add(arabicHint);
  return out.slice(0, 4);
}

export function buildEnglishScientificSearchCandidates(genericName: string): string[] {
  const out: string[] = [];
  const add = (val: string) => {
    const v = val.trim();
    if (v && v.length >= 2 && !out.some((x) => x.toLowerCase() === v.toLowerCase())) {
      out.push(v);
    }
  };
  const asciiOnly = cleanQueryToken(genericName.replace(/[\u0600-\u06FF]+/g, ' '));
  if (asciiOnly) {
    const cleaned = asciiOnly
      .replace(/\b\d+(?:\.\d+)?\s*(mg|g|mcg|ml|iu|%)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const parts = cleaned.split(/\s*(?:\+|\/|,|\band\b)\s*/i).filter((p) => p.length >= 3);
    if (parts.length > 0) {
      add(parts[0]);
      const lowerFirst = parts[0].toLowerCase();
      for (const alt of USAN_INN_MAP[lowerFirst] || []) {
        add(alt);
      }
    }
    if (cleaned) {
      const lowerFull = cleaned.toLowerCase();
      for (const [k, alts] of Object.entries(USAN_INN_MAP)) {
        if (lowerFull.includes(k)) {
          for (const alt of alts) add(alt);
        }
      }
      add(cleaned);
    }
  }
  const arabicHint = extractArabicHintEnglish(genericName);
  if (arabicHint) add(arabicHint);
  return out.slice(0, 4);
}

export function scoreRetailProductMatch(
  candidateTitle: string,
  input: SfdaPriceSearchInput
): { score: number; rejected: boolean } {
  const title = (candidateTitle || '').toLowerCase();
  if (!title) return { score: -999, rejected: true };

  // Avoid multi-pack bundles / value sets unless user specifically asked for bundle/set/pack of X
  if (
    /\bbundle\b|\broutine\b|\bvalue\s*pack\b|\btwin\s*pack\b|\bpack\s*of\s*\d+|\bset\s*of\b|\+\s*free\b|\b1\s*\+\s*1\b/i.test(
      title
    ) &&
    !/bundle|set|twin|عرض|عبوتين/i.test(`${input.packSize || ''} ${input.brandName || ''}`)
  ) {
    return { score: -500, rejected: true };
  }

  // Reject single-strip / per-tablet mentions when full box pack expected
  if (/\bper\s*tablet\b|\bsingle\s*strip\b|\b1\s*strip\b|\bشريط\s*واحد\b/i.test(title)) {
    return { score: -400, rejected: true };
  }

  let score = 0;
  const brandCands = buildEnglishBrandSearchCandidates(input.brandName || '');
  const sciCands = buildEnglishScientificSearchCandidates(input.genericName || '');

  let matchedName = false;
  if (brandCands.length > 0) {
    const primary = brandCands[0].toLowerCase();
    const core = (brandCands[1] || primary).toLowerCase();
    if (title.includes(primary)) {
      score += 80;
      matchedName = true;
    } else if (core && title.includes(core)) {
      score += 55;
      matchedName = true;
    }

    // Penalize variant mismatches like Extra vs Advance vs Night vs Cold
    const variantWords = [
      'extra',
      'night',
      'sinus',
      'cold',
      'flu',
      'actifast',
      'advance',
      'plus',
      'forte',
      'duo',
      'extend',
      'soluble',
      'kids',
      'baby',
      'junior',
      'sr',
      'xr',
    ];
    for (const vw of variantWords) {
      const inReq = primary.includes(vw) || (input.brandName || '').toLowerCase().includes(vw);
      const inTitle = title.includes(vw);
      if (inReq && inTitle) score += 20;
      else if (!inReq && inTitle) score -= 28;
      else if (inReq && !inTitle) score -= 24;
    }
  }

  if (sciCands.length > 0) {
    if (sciCands.some((sc) => title.includes(sc.toLowerCase()))) {
      score += 50;
      matchedName = true;
    }
  }

  if (!matchedName) {
    return { score: -300, rejected: true };
  }

  // Strength check against title if both sides carry strength numbers
  if (input.strength) {
    const titleStr = extractStrengthDescriptorFromTitle(candidateTitle);
    if (titleStr) {
      const check = strengthsCompatible(input.strength, titleStr);
      if (!check.compatible) return { score: -400, rejected: true };
      if (check.exact) score += 55;
    }
  }

  // Dosage form family check
  if (input.dosageForm) {
    const reqFam = getFormFamily(input.dosageForm);
    const candFam = getFormFamily(candidateTitle);
    if (reqFam && candFam) {
      if (reqFam === candFam) score += 40;
      else return { score: -350, rejected: true };
    }
  }

  // Pack size numeric check (e.g., 24 Tablets vs 48 Tablets, 100ml vs 236ml)
  if (input.packSize) {
    const reqPacks = extractPackNumbers(input.packSize);
    const titlePackText = extractPackDescriptorFromTitle(candidateTitle);
    const candPacks = extractPackNumbers(titlePackText);
    if (reqPacks.length > 0 && candPacks.length > 0) {
      const matches = reqPacks.some((n) => candPacks.includes(n));
      if (matches) score += 55;
      else score -= 65;
    }
  }

  return { score, rejected: score < 30 };
}

interface SfdaRowCandidate {
  scientificName: string;
  tradeName: string;
  strength: string;
  dosageForm: string;
  price: string;
  detailsPath: string;
  registerNumber: string;
  sourceSearchUrl: string;
  strengthUnit?: string;
  routeOfAdministration?: string;
  size?: string;
  sizeUnit?: string;
  packageType?: string;
  packageSize?: string;
  manufacturers?: string;
  marketingCompany?: string;
  countryOfMarketingCompany?: string;
  agents?: string;
  authorizationStatus?: string;
  marketingStatus?: string;
  packDescription?: string;
  score: number;
}

function parseSfdaListHtml(html: string, searchUrl: string): SfdaRowCandidate[] {
  const tbodyMatch = html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
  if (!tbodyMatch) return [];
  const tbody = tbodyMatch[1];
  const rows: SfdaRowCandidate[] = [];
  const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let trMatch: RegExpExecArray | null;
  while ((trMatch = trRegex.exec(tbody)) !== null) {
    const tds = [...trMatch[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)];
    if (tds.length < 5) continue;
    const scientificName = stripTags(tds[0][1]);
    const tradeName = stripTags(tds[1][1]);
    const strength = stripTags(tds[2][1]);
    const dosageForm = stripTags(tds[3][1]);
    const rawPrice = stripTags(tds[4][1]);
    const price = formatPriceNumber(rawPrice) || '';
    const hrefMatch = tds[5]?.[1]?.match(/href="([^"]+)"/i);
    const detailsPath = hrefMatch ? decodeHtmlEntities(hrefMatch[1]) : '';
    const idMatch = detailsPath.match(/[?&]id=([^&]+)/i);
    const registerNumber = idMatch ? decodeURIComponent(idMatch[1]) : '';
    if (!tradeName && !scientificName) continue;
    rows.push({
      scientificName,
      tradeName,
      strength,
      dosageForm,
      price,
      detailsPath,
      registerNumber,
      sourceSearchUrl: searchUrl,
      score: 0,
    });
  }
  return rows;
}

async function fetchSfdaDetailsRow(row: SfdaRowCandidate): Promise<SfdaRowCandidate> {
  if (!row.detailsPath) return row;
  try {
    const cleanPath = row.detailsPath.startsWith('http')
      ? row.detailsPath
      : `${SFDA_BASE}${row.detailsPath.startsWith('/') ? '' : '/'}${row.detailsPath}`;
    const joiner = cleanPath.includes('?') ? '&' : '?';
    const ajaxUrl = cleanPath.includes('_wrapper_format=drupal_ajax')
      ? cleanPath
      : `${cleanPath}${joiner}_wrapper_format=drupal_ajax`;

    const res = await fetch(ajaxUrl, {
      headers: {
        ...BROWSER_HEADERS,
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json, text/javascript, */*',
      },
      signal: AbortSignal.timeout(8500),
    });
    if (!res.ok) return row;
    const commands = (await res.json().catch(() => null)) as Array<{
      command?: string;
      data?: string;
    }> | null;
    if (!Array.isArray(commands)) return row;
    const insertCmd = commands.find((c) => c.command === 'insert' && typeof c.data === 'string');
    if (!insertCmd?.data) return row;

    const map = new Map<string, string>();
    const rowRegex = /<tr[^>]*>\s*<th[^>]*>([\s\S]*?)<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<\/tr>/gi;
    let m: RegExpExecArray | null;
    while ((m = rowRegex.exec(insertCmd.data)) !== null) {
      const k = stripTags(m[1]).toLowerCase();
      const v = stripTags(m[2]);
      if (k) map.set(k, v);
    }

    const regNo = map.get('register number') || row.registerNumber;
    const strengthVal = map.get('strength') || row.strength;
    const strengthUnit = map.get('strength unit') || '';
    const pkgSize = map.get('package size') || '';
    const pkgType = map.get('package type') || '';
    const sizeVal = map.get('size') || '';
    const sizeUnit = map.get('size unit') || '';
    const detailPrice = formatPriceNumber(map.get('price')) || row.price;

    const packParts: string[] = [];
    if (pkgSize) packParts.push(pkgSize);
    if (pkgType) packParts.push(pkgType);
    if (sizeVal) packParts.push(`${sizeVal}${sizeUnit ? ` ${sizeUnit}` : ''}`);

    return {
      ...row,
      registerNumber: regNo,
      tradeName: map.get('trade name') || row.tradeName,
      scientificName: map.get('scientific name') || row.scientificName,
      strength: strengthVal,
      strengthUnit,
      dosageForm: map.get('dosage form') || row.dosageForm,
      routeOfAdministration: map.get('route of administration') || '',
      size: sizeVal,
      sizeUnit,
      packageType: pkgType,
      packageSize: pkgSize,
      packDescription: packParts.join(' · '),
      manufacturers: map.get('manufacturers') || '',
      marketingCompany: map.get('marketing company') || '',
      countryOfMarketingCompany: map.get('country of marketing company') || '',
      agents: map.get('agents') || '',
      authorizationStatus: map.get('authorization status') || '',
      marketingStatus: map.get('marketing status') || '',
      price: detailPrice,
    };
  } catch {
    return row;
  }
}

function scoreSfdaCandidate(
  row: SfdaRowCandidate,
  input: SfdaPriceSearchInput
): { score: number; rejected: boolean; rejectReason: string } {
  let score = 0;
  const reqBrand = (input.brandName || '').trim().toLowerCase();
  const reqGeneric = (input.genericName || '').trim().toLowerCase();
  const reqStrength = (input.strength || '').trim();
  const reqForm = (input.dosageForm || '').trim();
  const reqPack = (input.packSize || '').trim();
  const reqReg = (input.registrationNumber || '').trim();
  const reqMfg = (input.manufacturer || '').trim().toLowerCase();

  const rowTrade = row.tradeName.toLowerCase();
  const rowSci = row.scientificName.toLowerCase();
  const rowStrength = `${row.strength} ${row.strengthUnit || ''}`.trim();

  if (reqReg && row.registerNumber) {
    if (row.registerNumber.toLowerCase() === reqReg.toLowerCase()) {
      score += 200;
    } else {
      score -= 40;
    }
  }

  if (!row.price) {
    return { score: -999, rejected: true, rejectReason: 'السجل لا يتضمن سعراً معتمداً' };
  }

  const brandCandidates = buildEnglishBrandSearchCandidates(reqBrand);
  if (brandCandidates.length > 0) {
    const primaryBrand = brandCandidates[0].toLowerCase();
    const coreBrand = (brandCandidates[1] || primaryBrand).toLowerCase();
    if (rowTrade === primaryBrand) {
      score += 90;
    } else if (rowTrade.includes(primaryBrand)) {
      score += 70;
    } else if (coreBrand && rowTrade.includes(coreBrand)) {
      score += 48;
      const diffWords = ['extra', 'night', 'sinus', 'cold', 'flu', 'plus', 'forte', 'duo', 'extend', 'soluble', 'kids', 'baby', 'junior', 'sr', 'xr'];
      for (const dw of diffWords) {
        const inReq = primaryBrand.includes(dw);
        const inRow = rowTrade.includes(dw);
        if (inReq && inRow) score += 18;
        else if (!inReq && inRow) score -= 22;
        else if (inReq && !inRow) score -= 18;
      }
    } else if (!reqGeneric) {
      score -= 30;
    }
  }

  const sciCandidates = buildEnglishScientificSearchCandidates(reqGeneric);
  if (sciCandidates.length > 0) {
    const matchedSci = sciCandidates.some((sc) => rowSci.includes(sc.toLowerCase()));
    if (matchedSci) {
      score += 55;
      const reqIsCombo = /[+,&]| and /i.test(reqGeneric);
      const rowIsCombo = /[,+]/.test(rowSci);
      if (!reqIsCombo && rowIsCombo) {
        score -= 35;
      } else if (reqIsCombo && rowIsCombo) {
        score += 20;
      }
    } else if (reqGeneric && !brandCandidates.some((b) => rowTrade.includes(b.toLowerCase()))) {
      return { score: -500, rejected: true, rejectReason: 'الاسم العلمي غير مطابق' };
    }
  }

  if (reqStrength) {
    const strCheck = strengthsCompatible(reqStrength, rowStrength || row.tradeName);
    if (!strCheck.compatible) {
      return { score: -400, rejected: true, rejectReason: 'اختلاف التركيز عن المطلوب' };
    }
    if (strCheck.exact) score += 60;
  }

  if (reqForm) {
    const reqFam = getFormFamily(reqForm);
    const rowFam = getFormFamily(row.dosageForm || row.tradeName);
    if (reqFam && rowFam) {
      if (reqFam === rowFam) score += 45;
      else {
        return { score: -350, rejected: true, rejectReason: 'اختلاف الشكل الصيدلاني عن المطلوب' };
      }
    }
  }

  if (reqPack && (row.packageSize || row.size)) {
    const reqPackNums = extractPackNumbers(reqPack);
    const rowPackNum = Number(row.packageSize || 0);
    const rowSizeNum = Number(row.size || 0);
    if (reqPackNums.length > 0 && (rowPackNum > 0 || rowSizeNum > 0)) {
      const matchesPack = reqPackNums.some(
        (n) => (rowPackNum > 0 && n === rowPackNum) || (rowSizeNum > 0 && n === rowSizeNum)
      );
      if (matchesPack) {
        score += 55;
      } else {
        score -= 70;
      }
    }
  }

  if (reqMfg && row.manufacturers) {
    const tokens = reqMfg.split(/[\s,()]+/).filter((t) => t.length >= 3);
    if (tokens.some((t) => row.manufacturers!.toLowerCase().includes(t))) {
      score += 25;
    }
  }

  if (row.authorizationStatus && !/valid/i.test(row.authorizationStatus)) score -= 45;
  if (row.marketingStatus && /marketed/i.test(row.marketingStatus)) score += 15;

  return { score, rejected: score < 25, rejectReason: score < 25 ? 'درجة التطابق منخفضة' : '' };
}

async function resolveArabicNamesToEnglish(
  brandName: string,
  genericName: string
): Promise<{ brandEn: string; genericEn: string }> {
  const hasArabic = /[\u0600-\u06FF]/.test(`${brandName} ${genericName}`);
  if (!hasArabic) return { brandEn: '', genericEn: '' };

  const hintBrand = extractArabicHintEnglish(brandName);
  const hintGeneric = extractArabicHintEnglish(genericName);
  if (hintBrand || hintGeneric) {
    return { brandEn: hintBrand, genericEn: hintGeneric };
  }

  const ai = getGeminiFreeClient();
  if (!ai) {
    try {
      const routed = await routeFreeAiTextJson<{ brandEn?: string; genericEn?: string }>({
        taskComplexity: 'fast',
        systemPrompt: 'Translate Arabic medication trade/generic names to exact English INN/Brand names. Return JSON only.',
        userPrompt: `Brand: "${brandName}"\nGeneric: "${genericName}"\nOutput JSON: {"brandEn":"","genericEn":""}`,
        timeoutMs: 8000,
      });
      return {
        brandEn: cleanQueryToken(routed.data?.brandEn || ''),
        genericEn: cleanQueryToken(routed.data?.genericEn || ''),
      };
    } catch {
      return { brandEn: '', genericEn: '' };
    }
  }

  const t0 = Date.now();
  try {
    const res = await ai.models.generateContent({
      model: CENTRAL_GEMINI_PRIMARY_MODEL,
      contents: `Return JSON with English pharmaceutical names for drug registry lookup:\nBrand: "${brandName}"\nGeneric: "${genericName}"\n{"brandEn":"","genericEn":""}`,
      config: {
        responseMimeType: 'application/json',
      },
    });
    markGeminiExternalSuccess(CENTRAL_GEMINI_PRIMARY_MODEL, Date.now() - t0);
    const parsed = JSON.parse((res.text || '{}').replace(/```json|```/gi, '').trim()) as {
      brandEn?: string;
      genericEn?: string;
    };
    return {
      brandEn: cleanQueryToken(parsed.brandEn || ''),
      genericEn: cleanQueryToken(parsed.genericEn || ''),
    };
  } catch (err) {
    markGeminiExternalFailure(err);
    return { brandEn: '', genericEn: '' };
  }
}

async function resolveBarcodeIdentityIfNeeded(
  barcode: string,
  ean13: string
): Promise<{ brandName?: string; genericName?: string; strength?: string; dosageForm?: string; registrationNumber?: string }> {
  const code = (barcode || ean13).trim();
  if (!code) return {};

  try {
    const digits = code.replace(/\D/g, '');
    if (digits.length >= 8) {
      const ndc10 = digits.length >= 11 ? digits.slice(1, 11) : digits;
      const formattedNdc =
        ndc10.length === 10 ? `${ndc10.slice(0, 5)}-${ndc10.slice(5, 9)}-${ndc10.slice(9)}` : ndc10;
      const res = await fetch(
        `https://api.fda.gov/drug/label.json?search=openfda.package_ndc:"${encodeURIComponent(formattedNdc)}"+OR+openfda.upc:"${encodeURIComponent(digits)}"&limit=1`,
        { signal: AbortSignal.timeout(5000) }
      );
      if (res.ok) {
        const json = (await res.json()) as {
          results?: Array<{ openfda?: { brand_name?: string[]; generic_name?: string[]; dosage_form?: string[] } }>;
        };
        const r = json.results?.[0]?.openfda;
        if (r?.brand_name?.[0] || r?.generic_name?.[0]) {
          return {
            brandName: r.brand_name?.[0] || '',
            genericName: r.generic_name?.[0] || '',
            dosageForm: r.dosage_form?.[0] || '',
          };
        }
      }
    }
  } catch {
    // ignore
  }

  const ai = getGeminiFreeClient();
  if (ai) {
    const t0 = Date.now();
    try {
      const res = await ai.models.generateContent({
        model: CENTRAL_GEMINI_PRIMARY_MODEL,
        contents: `Identify the exact medication product for barcode / GTIN "${code}" (check SFDA Saudi Drug Registry or GS1).\nReturn JSON ONLY: {"brandName":"","genericName":"","strength":"","dosageForm":"","registrationNumber":""}`,
        config: {
          tools: [{ googleSearch: {} }],
        },
      });
      markGeminiExternalSuccess(CENTRAL_GEMINI_PRIMARY_MODEL, Date.now() - t0);
      const raw = (res.text || '').replace(/```json|```/gi, '').trim();
      const match = raw.match(/\{[\s\S]*\}/);
      if (match) {
        const p = JSON.parse(match[0]) as {
          brandName?: string;
          genericName?: string;
          strength?: string;
          dosageForm?: string;
          registrationNumber?: string;
        };
        return {
          brandName: (p.brandName || '').trim(),
          genericName: (p.genericName || '').trim(),
          strength: (p.strength || '').trim(),
          dosageForm: (p.dosageForm || '').trim(),
          registrationNumber: (p.registrationNumber || '').trim(),
        };
      }
    } catch (err) {
      markGeminiExternalFailure(err);
    }
  }
  return {};
}

export async function normalizeSearchInputToEnglish(
  input: SfdaPriceSearchInput
): Promise<SfdaPriceSearchInput> {
  let effectiveInput = { ...input };
  const arabicResolved = await resolveArabicNamesToEnglish(
    input.brandName || '',
    input.genericName || ''
  );
  if (arabicResolved.brandEn && !/[a-zA-Z]/.test(effectiveInput.brandName || '')) {
    effectiveInput.brandName = arabicResolved.brandEn;
  }
  if (arabicResolved.genericEn && !/[a-zA-Z]/.test(effectiveInput.genericName || '')) {
    effectiveInput.genericName = arabicResolved.genericEn;
  }

  if (
    (input.barcode || input.ean13) &&
    !effectiveInput.brandName &&
    !effectiveInput.genericName &&
    !effectiveInput.registrationNumber
  ) {
    const idResolved = await resolveBarcodeIdentityIfNeeded(
      input.barcode || '',
      input.ean13 || ''
    );
    effectiveInput = {
      ...effectiveInput,
      brandName: idResolved.brandName || effectiveInput.brandName,
      genericName: idResolved.genericName || effectiveInput.genericName,
      strength: effectiveInput.strength || idResolved.strength,
      dosageForm: effectiveInput.dosageForm || idResolved.dosageForm,
      registrationNumber: effectiveInput.registrationNumber || idResolved.registrationNumber,
    };
  }
  return effectiveInput;
}

async function querySfdaDrugsListEndpoint(
  queryParams: Record<string, string>
): Promise<{ rows: SfdaRowCandidate[]; url: string; ok: boolean; errorReason?: string }> {
  const sp = new URLSearchParams(queryParams);
  const url = `${SFDA_LIST_URL}?${sp.toString()}`;
  try {
    const res = await fetch(url, {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(11_000),
    });
    if (!res.ok) {
      return {
        rows: [],
        url,
        ok: false,
        errorReason: `استجاب موقع هيئة الغذاء والدواء بالحالة HTTP ${res.status}`,
      };
    }
    const html = await res.text();
    const rows = parseSfdaListHtml(html, url);
    return { rows, url, ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      rows: [],
      url,
      ok: false,
      errorReason: /timeout|abort/i.test(msg)
        ? 'انتهت مهلة الاتصال بموقع هيئة الغذاء والدواء السعودية (SFDA).'
        : `تعذر الاتصال بموقع هيئة الغذاء والدواء السعودية: ${msg.slice(0, 120)}`,
    };
  }
}

async function searchSfdaOfficialDirect(effectiveInput: SfdaPriceSearchInput): Promise<{
  bestMatch: SfdaRowCandidate | null;
  topMatches: SfdaRowCandidate[];
  searchUrls: string[];
  connected: boolean;
  errorReason: string;
  candidateCount: number;
}> {
  const queries: Array<Record<string, string>> = [];
  if (effectiveInput.registrationNumber?.trim()) {
    queries.push({ RegNo: effectiveInput.registrationNumber.trim() });
  }
  for (const b of buildEnglishBrandSearchCandidates(effectiveInput.brandName || '').slice(0, 2)) {
    queries.push({ TradeName: b });
  }
  for (const g of buildEnglishScientificSearchCandidates(effectiveInput.genericName || '').slice(0, 2)) {
    queries.push({ ScientificName: g });
  }

  if (queries.length === 0) {
    return {
      bestMatch: null,
      topMatches: [],
      searchUrls: [],
      connected: true,
      errorReason: 'تعذر استخراج اسم إنجليزي أو رقم تسجيل للبحث في سجل SFDA.',
      candidateCount: 0,
    };
  }

  const batchResults = await Promise.all(queries.slice(0, 3).map((q) => querySfdaDrugsListEndpoint(q)));
  let anyConnected = batchResults.some((r) => r.ok);
  let lastError = batchResults.find((r) => !r.ok)?.errorReason || '';
  const searchUrls = batchResults.map((r) => r.url);

  const seenRows = new Map<string, SfdaRowCandidate>();
  for (const r of batchResults) {
    for (const row of r.rows) {
      const key = `${row.registerNumber || row.tradeName}|${row.strength}|${row.dosageForm}`;
      if (!seenRows.has(key)) seenRows.set(key, row);
    }
  }

  if (seenRows.size === 0 && queries.length > 3) {
    const extra = await Promise.all(queries.slice(3).map((q) => querySfdaDrugsListEndpoint(q)));
    anyConnected = anyConnected || extra.some((r) => r.ok);
    if (!lastError) lastError = extra.find((r) => !r.ok)?.errorReason || '';
    for (const r of extra) {
      searchUrls.push(r.url);
      for (const row of r.rows) {
        const key = `${row.registerNumber || row.tradeName}|${row.strength}|${row.dosageForm}`;
        if (!seenRows.has(key)) seenRows.set(key, row);
      }
    }
  }

  const allCandidates = Array.from(seenRows.values());
  if (allCandidates.length === 0) {
    return {
      bestMatch: null,
      topMatches: [],
      searchUrls,
      connected: anyConnected,
      errorReason: anyConnected
        ? 'لم يُعثر على سجل مطابق في قائمة الأدوية الرسمية لـ SFDA.'
        : lastError || 'تعذر الاتصال بموقع هيئة الغذاء والدواء السعودية.',
      candidateCount: 0,
    };
  }

  const preScored = allCandidates
    .map((row) => {
      const s = scoreSfdaCandidate(row, effectiveInput);
      return { row: { ...row, score: s.score }, rejected: s.rejected };
    })
    .filter((item) => !item.rejected)
    .sort((a, b) => b.row.score - a.row.score)
    .slice(0, 5)
    .map((x) => x.row);

  if (preScored.length === 0) {
    return {
      bestMatch: null,
      topMatches: [],
      searchUrls,
      connected: anyConnected,
      errorReason: 'وُجدت سجلات في SFDA لكنها لا تطابق التركيز أو الشكل الصيدلاني المطلوب.',
      candidateCount: allCandidates.length,
    };
  }

  const detailed = await Promise.all(preScored.map((c) => fetchSfdaDetailsRow(c)));
  const finalScored = detailed
    .map((row) => {
      const s = scoreSfdaCandidate(row, effectiveInput);
      return { ...row, score: s.score, rejected: s.rejected };
    })
    .filter((r) => !r.rejected)
    .sort((a, b) => b.score - a.score);

  return {
    bestMatch: finalScored[0] || null,
    topMatches: finalScored.slice(0, 3),
    searchUrls,
    connected: anyConnected,
    errorReason: finalScored[0] ? '' : 'لم تتطابق تفاصيل العبوة أو التركيز مع سجلات SFDA.',
    candidateCount: allCandidates.length,
  };
}

export function buildSearchTermsForRetail(input: SfdaPriceSearchInput): string[] {
  const brand = cleanQueryToken(input.brandName || '');
  const sci = cleanQueryToken(input.genericName || '');
  const dose = (input.strength || '').trim();
  const pack = (input.packSize || '').trim();
  const queries: string[] = [];

  if (brand) {
    queries.push([brand, dose, pack].filter(Boolean).join(' ').trim());
    if (dose || pack) queries.push(brand);
  }
  if (sci && sci.toLowerCase() !== brand.toLowerCase()) {
    queries.push([sci, dose].filter(Boolean).join(' ').trim());
  }
  return Array.from(new Set(queries.filter((q) => q.length >= 2))).slice(0, 2);
}

// ---------- Adapter 2: Nahdi Pharmacy (www.nahdionline.com) ----------
async function fetchNahdiOffers(
  input: SfdaPriceSearchInput,
  checkedAt: string
): Promise<{
  offers: AllowedPriceOffer[];
  audit: PriceSourceAuditItem;
}> {
  const queries = buildSearchTermsForRetail(input);
  if (queries.length === 0) {
    return {
      offers: [],
      audit: {
        id: 'nahdi',
        nameAr: PRICE_SOURCE_LABELS_AR.nahdi,
        status: 'skipped',
        noteAr: 'لا يوجد اسم تجاري أو علمي كافٍ للبحث في صيدلية النهدي.',
      },
    };
  }

  const allScored: Array<{ offer: AllowedPriceOffer; score: number }> = [];
  const seenKeys = new Set<string>();
  let anyConnected = false;
  let lastHttpStatus = 0;

  for (const q of queries) {
    const searchUrl = `https://www.nahdionline.com/en-sa/search?query=${encodeURIComponent(q)}`;
    try {
      const res = await fetch(searchUrl, {
        headers: BROWSER_HEADERS,
        signal: AbortSignal.timeout(10_000),
      });
      lastHttpStatus = res.status;
      if (!res.ok) continue;
      anyConnected = true;
      const html = await res.text();

      // Map sku -> canonical public PDP URL from rendered anchors
      const skuToUrl = new Map<string, string>();
      for (const m of html.matchAll(/href="(\/en-sa\/[^"]*\/pdp\/([A-Za-z0-9_-]+))"/gi)) {
        if (!skuToUrl.has(m[2])) {
          skuToUrl.set(m[2], `https://www.nahdionline.com${m[1]}`);
        }
      }

      // Extract embedded Next.js SSR Algolia hit payloads
      const combinedText = html.replace(/\\"/g, '"').replace(/\\u0026/g, '&');
      const hitRegex =
        /\{"sku":"([^"]+)","objectID":"[^"]*","OBJECTID":"[^"]*","name":"([^"]+)","image_url":"[^"]*","url":"([^"]+)","price":\{"SAR":\{([^}]+)\}\}/g;

      for (const m of combinedText.matchAll(hitRegex)) {
        const sku = m[1];
        const title = decodeHtmlEntities(m[2]).trim();
        const rawUrl = m[3];
        const priceObjStr = m[4];

        const currentMatch = priceObjStr.match(/"default":([\d.]+)/);
        const origMatch = priceObjStr.match(/"default_original_formated":"([\d.,]+)/);
        const finalPrice = formatPriceNumber(currentMatch?.[1]);
        if (!finalPrice) continue;
        const parsedOrig = origMatch ? formatPriceNumber(origMatch[1]) : null;
        const hasDiscount =
          Boolean(parsedOrig) && Number(parsedOrig) > Number(finalPrice) + 0.01;

        const canonicalUrl =
          skuToUrl.get(sku) ||
          (rawUrl.startsWith('/en-sa/')
            ? `https://www.nahdionline.com${rawUrl}`
            : rawUrl.startsWith('/')
              ? `https://www.nahdionline.com/en-sa${rawUrl}`
              : searchUrl);

        const matchScore = scoreRetailProductMatch(title, input);
        if (matchScore.rejected) continue;

        const key = `${sku}|${finalPrice}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);

        allScored.push({
          score: matchScore.score,
          offer: {
            sourceId: 'nahdi',
            pharmacyName: PRICE_SOURCE_LABELS_AR.nahdi,
            price: finalPrice,
            ...(hasDiscount && parsedOrig
              ? { originalPrice: parsedOrig, discountPrice: finalPrice, hasDiscount: true }
              : { hasDiscount: false }),
            currency: 'SAR',
            url: sanitizeHttpUrl(canonicalUrl) || searchUrl,
            priceType: 'published_retail',
            matchedBrandName: title,
            matchedStrength: extractStrengthDescriptorFromTitle(title) || input.strength || '',
            matchedDosageForm: input.dosageForm || '',
            matchedPackSize: extractPackDescriptorFromTitle(title) || input.packSize || '',
            updatedAt: checkedAt.slice(0, 10),
            fetchedAt: checkedAt,
          },
        });
      }
      if (allScored.length >= 2) break;
    } catch {
      // try next query
    }
  }

  allScored.sort((a, b) => b.score - a.score);
  const offers = allScored.slice(0, 3).map((x) => x.offer);

  return {
    offers,
    audit: {
      id: 'nahdi',
      nameAr: PRICE_SOURCE_LABELS_AR.nahdi,
      status: offers.length > 0 ? 'matched' : anyConnected ? 'not_found' : 'error',
      noteAr:
        offers.length > 0
          ? `تم العثور على ${offers.length} نتيجة مطابقة في صيدلية النهدي (بأقل هامش خطأ في التركيز والعبوة).`
          : anyConnected
            ? 'تم فحص صيدلية النهدي ولم يُعثر على منتج يطابق الدواء والتركيز وحجم العبوة.'
            : `تعذر الوصول إلى صيدلية النهدي (${lastHttpStatus ? `HTTP ${lastHttpStatus}` : 'خطأ شبكة'}).`,
      url: `https://www.nahdionline.com/en-sa/search?query=${encodeURIComponent(queries[0])}`,
    },
  };
}

// ---------- Adapter 3: Al-Dawaa Pharmacy (www.al-dawaa.com) ----------
async function fetchAldawaaOffers(
  input: SfdaPriceSearchInput,
  checkedAt: string
): Promise<{
  offers: AllowedPriceOffer[];
  audit: PriceSourceAuditItem;
}> {
  const queries = buildSearchTermsForRetail(input);
  if (queries.length === 0) {
    return {
      offers: [],
      audit: {
        id: 'aldawaa',
        nameAr: PRICE_SOURCE_LABELS_AR.aldawaa,
        status: 'skipped',
        noteAr: 'لا يوجد اسم تجاري أو علمي كافٍ للبحث في صيدلية الدواء.',
      },
    };
  }

  const allScored: Array<{ offer: AllowedPriceOffer; score: number }> = [];
  const seenKeys = new Set<string>();
  let anyConnected = false;
  let lastHttpStatus = 0;

  for (const q of queries) {
    const searchUrl = `https://www.al-dawaa.com/en/search?q=${encodeURIComponent(q)}`;
    try {
      const res = await fetch(searchUrl, {
        headers: BROWSER_HEADERS,
        signal: AbortSignal.timeout(10_000),
      });
      lastHttpStatus = res.status;
      if (!res.ok) continue;
      anyConnected = true;
      const html = await res.text();

      const articles = [...html.matchAll(/<article data-testid="product-card"[\s\S]*?<\/article>/gi)];
      for (const art of articles.slice(0, 24)) {
        const block = art[0];
        const linkMatch = block.match(
          /<a[^>]+data-testid="product-card-name-link"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i
        );
        if (!linkMatch) continue;
        const href = linkMatch[1];
        const title = stripTags(linkMatch[2]).replace(/\u200e/g, '').replace(/\s+/g, ' ').trim();
        const productUrl = href.startsWith('http')
          ? href
          : `https://www.al-dawaa.com${href.startsWith('/') ? '' : '/'}${href}`;

        // Primary price
        const priceBlock = block.match(/data-testid="product-card-price"[\s\S]{0,400}/i)?.[0] || block;
        const curPriceText =
          priceBlock.match(/<span class="sr-only">\s*SAR[\s\u00a0]*([\d.,]+)/i)?.[1] ||
          stripTags(priceBlock).match(/([\d.,]+)/)?.[1];
        const finalPrice = formatPriceNumber(curPriceText);
        if (!finalPrice) continue;

        // Check for strikethrough / old price in the card
        const oldPriceMatch =
          block.match(/line-through[^>]*>[\s\S]{0,160}?(?:SAR[\s\u00a0]*)?([\d.,]+)/i)?.[1] ||
          block.match(/data-testid="product-card-old-price"[\s\S]{0,160}?([\d.,]+)/i)?.[1];
        const parsedOrig = oldPriceMatch ? formatPriceNumber(oldPriceMatch) : null;
        const hasDiscount =
          Boolean(parsedOrig) && Number(parsedOrig) > Number(finalPrice) + 0.01;

        const matchScore = scoreRetailProductMatch(title, input);
        if (matchScore.rejected) continue;

        const key = `${productUrl}|${finalPrice}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);

        allScored.push({
          score: matchScore.score,
          offer: {
            sourceId: 'aldawaa',
            pharmacyName: PRICE_SOURCE_LABELS_AR.aldawaa,
            price: finalPrice,
            ...(hasDiscount && parsedOrig
              ? { originalPrice: parsedOrig, discountPrice: finalPrice, hasDiscount: true }
              : { hasDiscount: false }),
            currency: 'SAR',
            url: sanitizeHttpUrl(productUrl) || searchUrl,
            priceType: 'published_retail',
            matchedBrandName: title,
            matchedStrength: extractStrengthDescriptorFromTitle(title) || input.strength || '',
            matchedDosageForm: input.dosageForm || '',
            matchedPackSize: extractPackDescriptorFromTitle(title) || input.packSize || '',
            updatedAt: checkedAt.slice(0, 10),
            fetchedAt: checkedAt,
          },
        });
      }

      if (allScored.length >= 2) break;
    } catch {
      // try next query
    }
  }

  allScored.sort((a, b) => b.score - a.score);
  const offers = allScored.slice(0, 3).map((x) => x.offer);

  return {
    offers,
    audit: {
      id: 'aldawaa',
      nameAr: PRICE_SOURCE_LABELS_AR.aldawaa,
      status: offers.length > 0 ? 'matched' : anyConnected ? 'not_found' : 'error',
      noteAr:
        offers.length > 0
          ? `تم العثور على ${offers.length} نتيجة مطابقة في صيدلية الدواء.`
          : anyConnected
            ? 'تم فحص صيدلية الدواء ولم يُعثر على منتج مطابق للتركيز وحجم العبوة.'
            : `تعذر الوصول إلى صيدلية الدواء (${lastHttpStatus ? `HTTP ${lastHttpStatus}` : 'خطأ شبكة'}).`,
      url: `https://www.al-dawaa.com/en/search?q=${encodeURIComponent(queries[0])}`,
    },
  };
}

// ---------- Helpers for Google Search / Grounding / Cloudflare Stores ----------
function decodeBingRedirectUrl(href: string): string {
  try {
    const parsed = new URL(href);
    if (parsed.hostname.includes('bing.com') && parsed.pathname.startsWith('/ck/')) {
      const u = parsed.searchParams.get('u');
      if (u && u.startsWith('a1')) {
        const b64 = u.slice(2).replace(/-/g, '+').replace(/_/g, '/');
        const decoded = Buffer.from(b64, 'base64').toString('utf8');
        return sanitizeHttpUrl(decoded) || href;
      }
    }
    return sanitizeHttpUrl(href);
  } catch {
    return '';
  }
}

async function resolveGroundingRedirectUrl(url: string): Promise<string> {
  const clean = sanitizeHttpUrl(url);
  if (!clean) return '';
  if (!clean.includes('vertexaisearch.cloud.google.com/grounding-api-redirect')) {
    return clean;
  }
  try {
    const res = await fetch(clean, {
      method: 'HEAD',
      redirect: 'manual',
      signal: AbortSignal.timeout(4000),
    });
    const loc = res.headers.get('location') || '';
    const resolved = sanitizeHttpUrl(loc);
    if (resolved) return resolved;
  } catch {
    // ignore
  }
  return clean;
}

function inferStoreLabelFromHost(host: string): string {
  const h = host.toLowerCase();
  if (h.includes('nahdi')) return PRICE_SOURCE_LABELS_AR.nahdi;
  if (h.includes('al-dawaa') || h.includes('aldawaa')) return PRICE_SOURCE_LABELS_AR.aldawaa;
  if (h.includes('lemon.sa')) return PRICE_SOURCE_LABELS_AR.lemon;
  if (h.includes('unitedpharmacy')) return PRICE_SOURCE_LABELS_AR.united;
  if (h.includes('sfda.gov.sa')) return PRICE_SOURCE_LABELS_AR.sfda;
  if (h.includes('amazon.sa')) return 'Amazon.sa (صيدلية ومنتجات مرخصة)';
  if (h.includes('whites')) return 'صيدلية وايتس (Whites)';
  if (h.includes('boots')) return 'صيدلية بوتس (Boots)';
  return host.replace(/^www\./, '');
}

async function fetchPagePriceSignals(url: string): Promise<{
  url: string;
  host: string;
  title: string;
  jsonLdPrices: Array<{ name: string; price: string; currency: string }>;
  textSnippet: string;
} | null> {
  const safeUrl = await assertSafeExternalFetchUrl(url);
  if (!safeUrl) return null;
  try {
    const res = await fetch(safeUrl, {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    if (!ctype.includes('text/html') && !ctype.includes('application/xhtml')) return null;
    const html = (await res.text()).slice(0, 420_000);
    if (/Just a moment\.\.\.|cf-browser-verification|Checking your browser/i.test(html)) {
      return null;
    }
    const title = stripTags(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').slice(0, 180);

    const jsonLdPrices: Array<{ name: string; price: string; currency: string }> = [];
    const ldMatches = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
    for (const m of ldMatches.slice(0, 6)) {
      try {
        const data = JSON.parse(m[1].trim());
        const stack = Array.isArray(data) ? data : [data];
        for (const node of stack) {
          if (!node || typeof node !== 'object') continue;
          const offers = (node as Record<string, unknown>).offers;
          const offerList = Array.isArray(offers) ? offers : offers ? [offers] : [];
          for (const off of offerList) {
            if (!off || typeof off !== 'object') continue;
            const o = off as Record<string, unknown>;
            const price = formatPriceNumber((o.price ?? o.lowPrice) as string | number);
            const cur = String(o.priceCurrency || 'SAR').trim().toUpperCase();
            if (price && (cur === 'SAR' || cur === 'SR')) {
              jsonLdPrices.push({
                name: String((node as Record<string, unknown>).name || title).slice(0, 180),
                price,
                currency: 'SAR',
              });
            }
          }
        }
      } catch {
        // ignore invalid JSON-LD
      }
    }

    const bodyText = stripTags(
      html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    ).slice(0, 2600);

    return {
      url: safeUrl,
      host: new URL(safeUrl).hostname.toLowerCase(),
      title,
      jsonLdPrices,
      textSnippet: bodyText,
    };
  } catch {
    return null;
  }
}

// ---------- Adapter 4 & 5: Lemon & United Pharmacy ----------
async function fetchDomainSpecificPharmacyOffers(params: {
  sourceId: 'lemon' | 'united';
  domainHost: string;
  directSearchUrl: string;
  sourceLabelAr: string;
  input: SfdaPriceSearchInput;
  checkedAt: string;
}): Promise<{
  offers: AllowedPriceOffer[];
  audit: PriceSourceAuditItem;
  aiEngineUsed: string;
}> {
  const { sourceId, domainHost, directSearchUrl, sourceLabelAr, input, checkedAt } = params;
  const queries = buildSearchTermsForRetail(input);
  if (queries.length === 0) {
    return {
      offers: [],
      audit: {
        id: sourceId,
        nameAr: sourceLabelAr,
        status: 'skipped',
        noteAr: `لا يوجد اسم كافٍ للبحث في ${sourceLabelAr}.`,
      },
      aiEngineUsed: '',
    };
  }

  let cloudflareBlocked = false;
  // Stage A: Try direct storefront page (in case IP / store allows direct HTML fetch)
  try {
    const res = await fetch(directSearchUrl, {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(7000),
    });
    if (res.status === 403 || res.status === 503) {
      cloudflareBlocked = true;
    } else if (res.ok) {
      const html = await res.text();
      if (/Just a moment\.\.\.|cf-browser-verification/i.test(html)) {
        cloudflareBlocked = true;
      } else {
        // Direct parse JSON-LD or product cards if direct storefront responded
        const ldPrices = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
        const parsedOffers: AllowedPriceOffer[] = [];
        for (const m of ldPrices) {
          try {
            const parsed = JSON.parse(m[1].trim());
            const items = Array.isArray(parsed) ? parsed : parsed?.itemListElement || [parsed];
            for (const item of items) {
              const pName = String(item?.name || item?.item?.name || '').trim();
              const pUrl = sanitizeHttpUrl(String(item?.url || item?.item?.url || '')) || directSearchUrl;
              const pPrice = formatPriceNumber(item?.offers?.price ?? item?.item?.offers?.price);
              if (!pName || !pPrice) continue;
              const sc = scoreRetailProductMatch(pName, input);
              if (sc.rejected) continue;
              parsedOffers.push({
                sourceId,
                pharmacyName: sourceLabelAr,
                price: pPrice,
                currency: 'SAR',
                url: pUrl,
                priceType: 'published_retail',
                matchedBrandName: pName,
                matchedStrength: extractStrengthDescriptorFromTitle(pName) || input.strength || '',
                matchedDosageForm: input.dosageForm || '',
                matchedPackSize: extractPackDescriptorFromTitle(pName) || input.packSize || '',
                updatedAt: checkedAt.slice(0, 10),
                fetchedAt: checkedAt,
              });
            }
          } catch {
            // ignore
          }
        }
        if (parsedOffers.length > 0) {
          return {
            offers: parsedOffers.slice(0, 3),
            audit: {
              id: sourceId,
              nameAr: sourceLabelAr,
              status: 'matched',
              noteAr: `تم العثور على ${parsedOffers.length} سعر مباشر من ${sourceLabelAr}.`,
              url: directSearchUrl,
            },
            aiEngineUsed: '',
          };
        }
      }
    }
  } catch {
    // fallback to search check
  }

  // Stage B: Domain-scoped web verification (Gemini Google Search Grounding + Bing SA)
  let aiEngineUsed = '';
  const candidateUrls: string[] = [];
  const groundedOffers: AllowedPriceOffer[] = [];

  const ai = getGeminiFreeClient();
  if (ai) {
    const t0 = Date.now();
    try {
      const res = await Promise.race([
        ai.models.generateContent({
          model: CENTRAL_GEMINI_PRIMARY_MODEL,
          contents: `Search site:${domainHost} for the exact Saudi medication:
Brand: ${input.brandName || ''}
Generic: ${input.genericName || ''}
Strength: ${input.strength || ''}
Dosage Form: ${input.dosageForm || ''}
Pack Size: ${input.packSize || ''}

Return ONLY verified prices published on ${domainHost} (with originalPrice before discount if a discount exists, and discountPrice/price after discount). Never invent prices or include other pharmacies.
Return JSON ONLY:
{"offers":[{"title":"","price":"","originalPrice":"","currency":"SAR","url":"","matchedStrength":"","matchedPackSize":""}]}`,
          config: { tools: [{ googleSearch: {} }] },
        }),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 10_000)),
      ]);
      markGeminiExternalSuccess(CENTRAL_GEMINI_PRIMARY_MODEL, Date.now() - t0);
      aiEngineUsed = `Gemini Google Search (${CENTRAL_GEMINI_PRIMARY_MODEL})`;

      const chunks = res.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      for (const ch of chunks.slice(0, 6)) {
        const resolved = await resolveGroundingRedirectUrl(ch.web?.uri || '');
        if (resolved && resolved.toLowerCase().includes(domainHost)) {
          candidateUrls.push(resolved);
        }
      }

      const rawJson = (res.text || '').replace(/```json|```/gi, '').trim().match(/\{[\s\S]*\}/)?.[0];
      if (rawJson) {
        const parsed = JSON.parse(rawJson) as {
          offers?: Array<{
            title?: string;
            price?: string | number;
            originalPrice?: string | number;
            currency?: string;
            url?: string;
            matchedStrength?: string;
            matchedPackSize?: string;
          }>;
        };
        for (const item of parsed.offers || []) {
          const itemUrl = sanitizeHttpUrl(item.url || '') || candidateUrls[0] || '';
          if (!itemUrl.toLowerCase().includes(domainHost)) continue;
          const p = formatPriceNumber(item.price);
          if (!p) continue;
          const origP = formatPriceNumber(item.originalPrice);
          const hasDiscount = Boolean(origP) && Number(origP) > Number(p) + 0.01;
          const title = (item.title || input.brandName || input.genericName || '').trim();
          const sc = scoreRetailProductMatch(title, input);
          if (sc.rejected && input.brandName) continue;
          groundedOffers.push({
            sourceId,
            pharmacyName: sourceLabelAr,
            price: p,
            ...(hasDiscount && origP
              ? { originalPrice: origP, discountPrice: p, hasDiscount: true }
              : { hasDiscount: false }),
            currency: 'SAR',
            url: itemUrl,
            priceType: 'published_retail',
            matchedBrandName: title,
            matchedStrength: (item.matchedStrength || input.strength || '').trim(),
            matchedDosageForm: input.dosageForm || '',
            matchedPackSize: (item.matchedPackSize || input.packSize || '').trim(),
            updatedAt: checkedAt.slice(0, 10),
            fetchedAt: checkedAt,
          });
        }
      }
    } catch (err) {
      markGeminiExternalFailure(err);
    }
  }

  // Try Bing SA strictly filtered to domainHost and actually fetch reachable pages
  if (groundedOffers.length === 0) {
    try {
      const q = `site:${domainHost} ${queries[0]}`;
      const bRes = await fetch(
        `https://www.bing.com/search?q=${encodeURIComponent(q)}&cc=SA`,
        { headers: BROWSER_HEADERS, signal: AbortSignal.timeout(7000) }
      );
      if (bRes.ok) {
        const html = await bRes.text();
        for (const item of html.matchAll(/<li class="b_algo"[\s\S]*?<\/li>/gi)) {
          const href = item[0].match(/<a[^>]+href="(https?:\/\/[^"]+)"/i)?.[1];
          if (!href) continue;
          const decoded = decodeBingRedirectUrl(decodeHtmlEntities(href));
          if (decoded && decoded.toLowerCase().includes(domainHost)) {
            candidateUrls.push(decoded);
          }
        }
      }
    } catch {
      // ignore
    }

    for (const u of Array.from(new Set(candidateUrls)).slice(0, 2)) {
      const pageSig = await fetchPagePriceSignals(u);
      if (pageSig && pageSig.jsonLdPrices.length > 0) {
        for (const jp of pageSig.jsonLdPrices) {
          const sc = scoreRetailProductMatch(jp.name, input);
          if (!sc.rejected) {
            groundedOffers.push({
              sourceId,
              pharmacyName: sourceLabelAr,
              price: jp.price,
              currency: 'SAR',
              url: pageSig.url,
              priceType: 'published_retail',
              matchedBrandName: jp.name,
              matchedStrength: extractStrengthDescriptorFromTitle(jp.name) || input.strength || '',
              matchedDosageForm: input.dosageForm || '',
              matchedPackSize: extractPackDescriptorFromTitle(jp.name) || input.packSize || '',
              updatedAt: checkedAt.slice(0, 10),
              fetchedAt: checkedAt,
            });
          }
        }
      }
    }
  }

  return {
    offers: groundedOffers.slice(0, 3),
    audit: {
      id: sourceId,
      nameAr: sourceLabelAr,
      status: groundedOffers.length > 0 ? 'matched' : cloudflareBlocked ? 'error' : 'not_found',
      noteAr:
        groundedOffers.length > 0
          ? `تم العثور على ${groundedOffers.length} سعر منشور في ${sourceLabelAr}.`
          : cloudflareBlocked
            ? `موقع ${sourceLabelAr} محمي بحماية Cloudflare (HTTP 403) وتعذر التحقق المباشر من سعر المنتج عبر الخادم حالياً.`
            : `لم يُعثر على نتيجة مطابقة مؤكدة في ${sourceLabelAr}.`,
      url: directSearchUrl,
    },
    aiEngineUsed,
  };
}

// ---------- Adapter 6: Google Search Web Lookup (Visits Actual Product Pages Only) ----------
async function fetchGoogleWebOffers(
  input: SfdaPriceSearchInput,
  checkedAt: string
): Promise<{
  offers: AllowedPriceOffer[];
  webSources: SfdaPriceLookupResultPayload['sources'];
  audit: PriceSourceAuditItem;
  aiEngineUsed: string;
}> {
  const ai = getGeminiFreeClient();
  const collectedOffers: AllowedPriceOffer[] = [];
  const webSources: SfdaPriceLookupResultPayload['sources'] = [];
  const seenUrls = new Set<string>();
  const aiEnginesUsed: string[] = [];

  const identityLines = [
    input.brandName ? `Brand Name: ${input.brandName}` : '',
    input.genericName ? `Generic/Scientific Name: ${input.genericName}` : '',
    input.strength ? `Strength: ${input.strength}` : '',
    input.dosageForm ? `Dosage Form: ${input.dosageForm}` : '',
    input.packSize ? `Pack Size / Count: ${input.packSize}` : '',
    input.manufacturer ? `Manufacturer: ${input.manufacturer}` : '',
    input.barcode ? `Barcode/GTIN: ${input.barcode}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const queryParts = [
    input.brandName || input.genericName || '',
    input.strength || '',
    input.dosageForm || '',
    'SAR سعر صيدلية السعودية',
  ]
    .filter(Boolean)
    .join(' ');

  const bingPromise = (async () => {
    if (!queryParts.trim()) return [];
    try {
      const res = await fetch(
        `https://www.bing.com/search?q=${encodeURIComponent(queryParts)}&cc=SA`,
        { headers: BROWSER_HEADERS, signal: AbortSignal.timeout(7000) }
      );
      if (!res.ok) return [];
      const html = await res.text();
      const out: Array<{ url: string; title: string; snippet: string }> = [];
      for (const item of [...html.matchAll(/<li class="b_algo"[\s\S]*?<\/li>/gi)].slice(0, 10)) {
        const aMatch = item[0].match(/<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
        if (!aMatch) continue;
        const decodedUrl = decodeBingRedirectUrl(decodeHtmlEntities(aMatch[1]));
        const title = stripTags(aMatch[2]);
        const snippet = stripTags(item[0]);
        if (!decodedUrl || /google\.[a-z.]+|bing\.com|accounts\.google/i.test(decodedUrl)) continue;
        if (/wikipedia\.org|drugs\.com|medlineplus\.gov/i.test(decodedUrl) && !/SAR|ريال/i.test(snippet)) {
          continue;
        }
        out.push({ url: decodedUrl, title, snippet: snippet.slice(0, 400) });
        if (out.length >= 5) break;
      }
      return out;
    } catch {
      return [];
    }
  })();

  const geminiPromise = (async () => {
    if (!ai) return { urls: [] as Array<{ url: string; title: string }> };
    for (const modelId of CENTRAL_GEMINI_ACTIVE_MODELS) {
      const t0 = Date.now();
      try {
        const res = await Promise.race([
          ai.models.generateContent({
            model: modelId,
            contents: `Search Google for real Saudi pharmacy or distributor product pages (including nahdionline.com, al-dawaa.com, lemon.sa, unitedpharmacy.sa, amazon.sa, whites, or SFDA) for:
${identityLines}

Return ONLY real product page URLs found in search results so we can open and verify them.
JSON ONLY: {"candidatePages":[{"title":"","url":""}]}`,
            config: { tools: [{ googleSearch: {} }] },
          }),
          new Promise<never>((_, rej) =>
            setTimeout(() => rej(new Error(`timeout ${modelId}`)), 11_000)
          ),
        ]);
        markGeminiExternalSuccess(modelId, Date.now() - t0);
        aiEnginesUsed.push(`Gemini Google Search (${modelId})`);

        const urls: Array<{ url: string; title: string }> = [];
        const chunks = res.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
        for (const ch of chunks.slice(0, 8)) {
          const resolved = await resolveGroundingRedirectUrl(ch.web?.uri || '');
          if (resolved && !resolved.includes('vertexaisearch.cloud.google.com')) {
            urls.push({ url: resolved, title: (ch.web?.title || '').trim() });
          }
        }
        const raw = (res.text || '').replace(/```json|```/gi, '').trim();
        const jsonStr = raw.match(/\{[\s\S]*\}/)?.[0];
        if (jsonStr) {
          const parsed = JSON.parse(jsonStr) as {
            candidatePages?: Array<{ title?: string; url?: string }>;
          };
          for (const cp of parsed.candidatePages || []) {
            const u = sanitizeHttpUrl(cp.url || '');
            if (u && !u.includes('vertexaisearch.cloud.google.com')) {
              urls.push({ url: u, title: (cp.title || '').trim() });
            }
          }
        }
        return { urls };
      } catch (err) {
        markGeminiExternalFailure(err);
      }
    }
    return { urls: [] as Array<{ url: string; title: string }> };
  })();

  const [bingPages, geminiOut] = await Promise.all([bingPromise, geminiPromise]);

  const candidateUrls: string[] = [];
  for (const item of [...geminiOut.urls, ...bingPages]) {
    const clean = sanitizeHttpUrl(item.url);
    if (!clean || seenUrls.has(clean)) continue;
    seenUrls.add(clean);
    candidateUrls.push(clean);
    webSources.push({
      sourceName: item.title || inferStoreLabelFromHost(new URL(clean).hostname),
      sourceType: 'Other',
      publicationTitle: item.title || clean,
      url: clean,
      publishedDate: checkedAt.slice(0, 10),
      supportedSections: ['صفحات نتائج البحث عن السعر (Google)'],
    });
  }

  // CRITICAL: Actually open the candidate pages and verify product + price from real page content (NEVER guess from snippets)
  if (candidateUrls.length > 0) {
    const fetchedPages = (
      await Promise.all(candidateUrls.slice(0, 4).map((u) => fetchPagePriceSignals(u)))
    ).filter((x): x is NonNullable<typeof x> => Boolean(x));

    for (const fp of fetchedPages) {
      for (const jp of fp.jsonLdPrices) {
        const sc = scoreRetailProductMatch(jp.name, input);
        if (!sc.rejected) {
          collectedOffers.push({
            sourceId: 'google',
            pharmacyName: `${inferStoreLabelFromHost(fp.host)} (عبر Google)`,
            price: jp.price,
            currency: 'SAR',
            url: fp.url,
            priceType: 'published_retail',
            matchedBrandName: jp.name,
            matchedStrength: extractStrengthDescriptorFromTitle(jp.name) || input.strength || '',
            matchedDosageForm: input.dosageForm || '',
            matchedPackSize: extractPackDescriptorFromTitle(jp.name) || input.packSize || '',
            updatedAt: checkedAt.slice(0, 10),
            fetchedAt: checkedAt,
          });
        }
      }
    }

    if (collectedOffers.length === 0 && fetchedPages.length > 0) {
      const pageEvidence = fetchedPages
        .map(
          (p, i) =>
            `[Page ${i + 1}] URL: ${p.url}\nTitle: ${p.title}\nJSON-LD Offers: ${JSON.stringify(
              p.jsonLdPrices
            )}\nExcerpt: ${p.textSnippet.slice(0, 1200)}`
        )
        .join('\n\n');

      try {
        const aiVerify = await routeFreeAiTextJson<{
          verifiedOffers?: Array<{
            pharmacyName?: string;
            price?: string | number;
            originalPrice?: string | number;
            currency?: string;
            url?: string;
            priceType?: string;
            matchedBrandName?: string;
            matchedStrength?: string;
            matchedDosageForm?: string;
            matchedPackSize?: string;
          }>;
        }>({
          taskComplexity: 'standard',
          enginePreference: 'auto',
          systemPrompt:
            'Extract ONLY real SAR drug prices that appear explicitly inside the fetched web page text or JSON-LD provided. Never invent or infer from memory. Verify strength, dosage form, and full pack size.',
          userPrompt: `Requested Medication:\n${identityLines}\n\nFetched Web Pages:\n${pageEvidence}\n\nReturn JSON ONLY:\n{"verifiedOffers":[{"pharmacyName":"","price":"","originalPrice":"","currency":"SAR","url":"","priceType":"published_retail","matchedBrandName":"","matchedStrength":"","matchedDosageForm":"","matchedPackSize":""}]}`,
          timeoutMs: 14_000,
        });
        if (aiVerify.meta?.providerName) {
          aiEnginesUsed.push(`${aiVerify.meta.providerName} (${aiVerify.meta.modelId})`);
        }
        for (const off of aiVerify.data?.verifiedOffers || []) {
          const url = sanitizeHttpUrl(off.url || '');
          const matchedPage = fetchedPages.find((fp) => fp.url === url);
          if (!matchedPage) continue;
          const pName = (off.pharmacyName || inferStoreLabelFromHost(matchedPage.host)).trim();
          const price = formatPriceNumber(off.price);
          if (!price) continue;
          const origPrice = formatPriceNumber(off.originalPrice);
          const hasDiscount = Boolean(origPrice) && Number(origPrice) > Number(price) + 0.01;
          if (input.strength && off.matchedStrength) {
            if (!strengthsCompatible(input.strength, off.matchedStrength).compatible) continue;
          }
          collectedOffers.push({
            sourceId: 'google',
            pharmacyName: pName.includes('Google') ? pName : `${pName} (عبر Google)`,
            price,
            ...(hasDiscount && origPrice
              ? { originalPrice: origPrice, discountPrice: price, hasDiscount: true }
              : { hasDiscount: false }),
            currency: 'SAR',
            url: matchedPage.url,
            priceType: off.priceType === 'distributor' ? 'distributor' : 'published_retail',
            matchedBrandName: (off.matchedBrandName || matchedPage.title).trim(),
            matchedStrength: (off.matchedStrength || input.strength || '').trim(),
            matchedDosageForm: (off.matchedDosageForm || input.dosageForm || '').trim(),
            matchedPackSize: (off.matchedPackSize || input.packSize || '').trim(),
            updatedAt: checkedAt.slice(0, 10),
            fetchedAt: checkedAt,
          });
        }
      } catch {
        // AI extraction skipped cleanly if unavailable
      }
    }
  }

  return {
    offers: collectedOffers.slice(0, 4),
    webSources,
    audit: {
      id: 'google',
      nameAr: PRICE_SOURCE_LABELS_AR.google,
      status: collectedOffers.length > 0 ? 'matched' : candidateUrls.length > 0 ? 'not_found' : 'error',
      noteAr:
        collectedOffers.length > 0
          ? `تم فتح ${candidateUrls.length} صفحة منتج والتحقق من ${collectedOffers.length} سعر منشور عبر Google.`
          : candidateUrls.length > 0
            ? `تم فحص صفحات النتائج عبر Google لكن لم يتأكد سعر صيدلي مطابق للتركيز وحجم العبوة.`
            : 'تعذر الوصول إلى نتائج صفحات منتجات موثوقة عبر بحث Google حالياً.',
    },
    aiEngineUsed: aiEnginesUsed.join(' + '),
  };
}

function sfdaRowToOffer(row: SfdaRowCandidate, checkedAt: string): AllowedPriceOffer {
  const strengthFormatted = row.strengthUnit
    ? `${row.strength} ${row.strengthUnit}`
    : row.strength;
  const packFormatted =
    row.packDescription ||
    [row.packageSize, row.packageType, row.size ? `${row.size}${row.sizeUnit ? ` ${row.sizeUnit}` : ''}` : '']
      .filter(Boolean)
      .join(' · ');
  const officialUrl = row.registerNumber
    ? `${SFDA_LIST_URL}?RegNo=${encodeURIComponent(row.registerNumber)}`
    : row.sourceSearchUrl || SFDA_LIST_URL;

  return {
    sourceId: 'sfda',
    pharmacyName: PRICE_SOURCE_LABELS_AR.sfda,
    price: row.price,
    hasDiscount: false,
    currency: 'SAR',
    url: officialUrl,
    priceType: 'official',
    matchedBrandName: row.tradeName,
    matchedStrength: strengthFormatted,
    matchedDosageForm: row.dosageForm,
    matchedPackSize: packFormatted,
    updatedAt: checkedAt.slice(0, 10),
    fetchedAt: checkedAt,
  };
}

export function deduplicatePriceOffers(offers: AllowedPriceOffer[]): AllowedPriceOffer[] {
  const map = new Map<string, AllowedPriceOffer>();
  for (const off of offers) {
    const cleanUrl = off.url.toLowerCase().replace(/\/+$/, '');
    const key = `${off.sourceId || off.pharmacyName}|${cleanUrl}|${off.price}|${off.matchedPackSize || ''}`;
    if (!map.has(key)) {
      map.set(key, off);
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    if (a.priceType === 'official' && b.priceType !== 'official') return -1;
    if (b.priceType === 'official' && a.priceType !== 'official') return 1;
    return Number(a.price) - Number(b.price);
  });
}

export async function runComprehensivePriceLookup(
  input: SfdaPriceSearchInput
): Promise<SfdaPriceLookupResultPayload> {
  const checkedAt = new Date().toISOString();
  const barcode = (input.barcode || '').trim().slice(0, 128);
  const ean13 = (input.ean13 || '').trim().slice(0, 32);
  const sourceMode: SaudiPriceSourceId =
    input.sourceMode &&
    (['sfda', 'nahdi', 'aldawaa', 'lemon', 'united', 'google', 'all'] as const).includes(
      input.sourceMode as SaudiPriceSourceId
    )
      ? (input.sourceMode as SaudiPriceSourceId)
      : 'sfda';

  if (
    !barcode &&
    !ean13 &&
    !input.brandName?.trim() &&
    !input.genericName?.trim() &&
    !input.registrationNumber?.trim()
  ) {
    return {
      countryCode: 'SA',
      status: 'error',
      priceType: 'none',
      selectedSource: sourceMode,
      barcode,
      officialPrice: null,
      recommendedPrice: null,
      currency: 'SAR',
      message: 'يرجى إدخال الاسم التجاري أو العلمي أو رقم التسجيل أو الباركود قبل البحث عن السعر.',
      failureReason: 'MISSING_QUERY',
      sourceName: PRICE_SOURCE_LABELS_AR[sourceMode],
      sourceUrl: SFDA_LIST_URL,
      updatedAt: '',
      lastCheckedAt: checkedAt,
      registrationNumber: '',
      matchedSpecs: null,
      product: null,
      pharmacyPrices: [],
      checkedSources: [],
      sources: [],
    };
  }

  const effectiveInput = await normalizeSearchInputToEnglish(input);
  const checkedSources: PriceSourceAuditItem[] = [];
  let allOffers: AllowedPriceOffer[] = [];
  const allWebSources: SfdaPriceLookupResultPayload['sources'] = [];
  const aiEngines: string[] = [];
  let sfdaWinner: SfdaRowCandidate | null = null;
  let sfdaErrorReason = '';
  let sfdaPrimaryUrl = SFDA_LIST_URL;
  let anySourceErrored = false;

  const runSfdaTask = async () => {
    const res = await searchSfdaOfficialDirect(effectiveInput);
    sfdaWinner = res.bestMatch;
    sfdaErrorReason = res.errorReason;
    sfdaPrimaryUrl = res.searchUrls[0] || SFDA_LIST_URL;
    if (res.topMatches.length > 0) {
      for (const m of res.topMatches) {
        allOffers.push(sfdaRowToOffer(m, checkedAt));
      }
      checkedSources.push({
        id: 'sfda_official',
        nameAr: PRICE_SOURCE_LABELS_AR.sfda,
        status: 'matched',
        noteAr: `تمت مطابقة ${res.topMatches.length} سجل رسمي في SFDA (${res.bestMatch?.tradeName || ''} · ${res.bestMatch?.price || ''} SAR).`,
        url: sfdaPrimaryUrl,
      });
    } else {
      if (!res.connected) anySourceErrored = true;
      checkedSources.push({
        id: 'sfda_official',
        nameAr: PRICE_SOURCE_LABELS_AR.sfda,
        status: res.connected ? 'not_found' : 'error',
        noteAr: res.errorReason || 'لم يُعثر على سجل مطابق في SFDA.',
        url: sfdaPrimaryUrl,
      });
    }
  };

  const runNahdiTask = async () => {
    const r = await fetchNahdiOffers(effectiveInput, checkedAt);
    allOffers.push(...r.offers);
    checkedSources.push(r.audit);
    if (r.audit.status === 'error') anySourceErrored = true;
  };

  const runAldawaaTask = async () => {
    const r = await fetchAldawaaOffers(effectiveInput, checkedAt);
    allOffers.push(...r.offers);
    checkedSources.push(r.audit);
    if (r.audit.status === 'error') anySourceErrored = true;
  };

  const runLemonTask = async () => {
    const q = encodeURIComponent(buildSearchTermsForRetail(effectiveInput)[0] || effectiveInput.brandName || effectiveInput.genericName || '');
    const r = await fetchDomainSpecificPharmacyOffers({
      sourceId: 'lemon',
      domainHost: 'lemon.sa',
      directSearchUrl: `https://lemon.sa/en/catalogsearch/result/?q=${q}`,
      sourceLabelAr: PRICE_SOURCE_LABELS_AR.lemon,
      input: effectiveInput,
      checkedAt,
    });
    allOffers.push(...r.offers);
    checkedSources.push(r.audit);
    if (r.aiEngineUsed) aiEngines.push(r.aiEngineUsed);
    if (r.audit.status === 'error') anySourceErrored = true;
  };

  const runUnitedTask = async () => {
    const q = encodeURIComponent(buildSearchTermsForRetail(effectiveInput)[0] || effectiveInput.brandName || effectiveInput.genericName || '');
    const r = await fetchDomainSpecificPharmacyOffers({
      sourceId: 'united',
      domainHost: 'unitedpharmacy.sa',
      directSearchUrl: `https://www.unitedpharmacy.sa/en/catalogsearch/result/?q=${q}`,
      sourceLabelAr: PRICE_SOURCE_LABELS_AR.united,
      input: effectiveInput,
      checkedAt,
    });
    allOffers.push(...r.offers);
    checkedSources.push(r.audit);
    if (r.aiEngineUsed) aiEngines.push(r.aiEngineUsed);
    if (r.audit.status === 'error') anySourceErrored = true;
  };

  const runGoogleTask = async () => {
    const r = await fetchGoogleWebOffers(effectiveInput, checkedAt);
    allOffers.push(...r.offers);
    allWebSources.push(...r.webSources);
    checkedSources.push(r.audit);
    if (r.aiEngineUsed) aiEngines.push(r.aiEngineUsed);
    if (r.audit.status === 'error') anySourceErrored = true;
  };

  if (sourceMode === 'sfda') {
    await runSfdaTask();
  } else if (sourceMode === 'nahdi') {
    await runNahdiTask();
  } else if (sourceMode === 'aldawaa') {
    await runAldawaaTask();
  } else if (sourceMode === 'lemon') {
    await runLemonTask();
  } else if (sourceMode === 'united') {
    await runUnitedTask();
  } else if (sourceMode === 'google') {
    await runGoogleTask();
  } else {
    // 'all': Comprehensive parallel lookup across ALL 6 sources
    await Promise.allSettled([
      runSfdaTask(),
      runNahdiTask(),
      runAldawaaTask(),
      runLemonTask(),
      runUnitedTask(),
      runGoogleTask(),
    ]);
  }

  allOffers = deduplicatePriceOffers(allOffers);
  const officialWinner = sfdaWinner as SfdaRowCandidate | null;

  if (officialWinner && officialWinner.price) {
    const m = officialWinner;
    const strengthFormatted = m.strengthUnit
      ? `${m.strength} ${m.strengthUnit}`
      : m.strength;
    const packFormatted =
      m.packDescription ||
      [m.packageSize, m.packageType, m.size ? `${m.size}${m.sizeUnit ? ` ${m.sizeUnit}` : ''}` : '']
        .filter(Boolean)
        .join(' · ');

    const officialSearchUrl = m.registerNumber
      ? `${SFDA_LIST_URL}?RegNo=${encodeURIComponent(m.registerNumber)}`
      : m.sourceSearchUrl || sfdaPrimaryUrl;

    return {
      countryCode: 'SA',
      status: 'official_found',
      priceType: 'official',
      selectedSource: sourceMode,
      barcode,
      officialPrice: m.price,
      recommendedPrice: m.price,
      originalPrice: null,
      discountPrice: null,
      hasDiscount: false,
      priceUnitMode: 'pack',
      currency: 'SAR',
      message:
        sourceMode === 'all'
          ? `تم جمع الأسعار للمقارنة (${allOffers.length} نتيجة، وتشمل السعر الرسمي المعتمد في SFDA: ${m.price} ر.س)`
          : `تم التحقق من السعر الرسمي المعتمد في هيئة الغذاء والدواء (SFDA): ${m.price} ر.س`,
      sourceName: PRICE_SOURCE_LABELS_AR.sfda,
      sourceUrl: officialSearchUrl,
      updatedAt: checkedAt.slice(0, 10),
      lastCheckedAt: checkedAt,
      registrationNumber: m.registerNumber,
      matchedSpecs: {
        brandName: m.tradeName,
        genericName: m.scientificName,
        strength: strengthFormatted,
        dosageForm: m.dosageForm,
        packSize: packFormatted,
        manufacturer: m.manufacturers || m.marketingCompany || '',
        registrationNumber: m.registerNumber,
        authorizationStatus: m.authorizationStatus || '',
        marketingStatus: m.marketingStatus || '',
      },
      product: {
        brandName: m.tradeName,
        genericName: m.scientificName,
        activeIngredients: m.scientificName
          ? [{ name: m.scientificName, strength: m.strength, unit: m.strengthUnit || '' }]
          : [],
        strength: strengthFormatted,
        dosageForm: m.dosageForm,
        packSize: packFormatted,
        manufacturer: m.manufacturers || m.marketingCompany || '',
        countryOfOrigin: m.countryOfMarketingCompany || '',
      },
      pharmacyPrices: allOffers,
      checkedSources,
      aiEngineUsed: aiEngines.filter(Boolean).join(' + '),
      sources: [
        {
          sourceName: PRICE_SOURCE_LABELS_AR.sfda,
          sourceType: 'Other',
          publicationTitle: `${m.tradeName} (${m.registerNumber || 'SFDA Drug List'})`,
          url: officialSearchUrl,
          publishedDate: checkedAt.slice(0, 10),
          supportedSections: ['السعر الرسمي المعتمد وبيانات التسجيل الدوائي'],
        },
        ...allWebSources,
      ],
    };
  }

  if (allOffers.length > 0) {
    const primaryOffer = allOffers[0];
    return {
      countryCode: 'SA',
      status: 'commercial_found',
      priceType: primaryOffer.priceType,
      selectedSource: sourceMode,
      barcode,
      officialPrice: null,
      recommendedPrice: primaryOffer.price,
      originalPrice: primaryOffer.originalPrice || null,
      discountPrice: primaryOffer.discountPrice || null,
      hasDiscount: Boolean(primaryOffer.hasDiscount),
      priceUnitMode: 'pack',
      currency: 'SAR',
      message:
        sourceMode === 'all'
          ? `تم العثور على ${allOffers.length} سعر للمقارنة من المصادر المحددة (أولها ${primaryOffer.pharmacyName}: ${primaryOffer.price} ر.س)`
          : `تم العثور على سعر في ${primaryOffer.pharmacyName}: ${primaryOffer.price} ر.س${primaryOffer.hasDiscount && primaryOffer.originalPrice ? ` (بدلاً من ${primaryOffer.originalPrice} ر.س قبل الخصم)` : ''}`,
      sourceName: primaryOffer.pharmacyName,
      sourceUrl: primaryOffer.url,
      updatedAt: primaryOffer.updatedAt || checkedAt.slice(0, 10),
      lastCheckedAt: checkedAt,
      registrationNumber: effectiveInput.registrationNumber || '',
      matchedSpecs: {
        brandName: primaryOffer.matchedBrandName || effectiveInput.brandName || '',
        genericName: effectiveInput.genericName || '',
        strength: primaryOffer.matchedStrength || effectiveInput.strength || '',
        dosageForm: primaryOffer.matchedDosageForm || effectiveInput.dosageForm || '',
        packSize: primaryOffer.matchedPackSize || effectiveInput.packSize || '',
        manufacturer: effectiveInput.manufacturer || '',
      },
      product: null,
      pharmacyPrices: allOffers,
      checkedSources,
      aiEngineUsed: aiEngines.filter(Boolean).join(' + '),
      sources: allWebSources,
    };
  }

  const auditFailedNote = checkedSources.find((s) => s.status === 'error')?.noteAr || sfdaErrorReason;
  return {
    countryCode: 'SA',
    status: anySourceErrored ? 'error' : 'not_found',
    priceType: 'none',
    selectedSource: sourceMode,
    barcode,
    officialPrice: null,
    recommendedPrice: null,
    currency: 'SAR',
    message: `لم يتم العثور على سعر مطابق من مصدر: ${PRICE_SOURCE_LABELS_AR[sourceMode]}`,
    failureReason:
      auditFailedNote ||
      `لم يُعثر على منتج مطابق للتركيز والشكل الصيدلاني وحجم العبوة في ${PRICE_SOURCE_LABELS_AR[sourceMode]}.`,
    sourceName: PRICE_SOURCE_LABELS_AR[sourceMode],
    sourceUrl: sfdaPrimaryUrl,
    updatedAt: '',
    lastCheckedAt: checkedAt,
    registrationNumber: '',
    matchedSpecs: null,
    product: null,
    pharmacyPrices: [],
    checkedSources,
    aiEngineUsed: aiEngines.filter(Boolean).join(' + '),
    sources: allWebSources,
  };
}

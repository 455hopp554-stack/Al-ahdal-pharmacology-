import { getSyncMeta, setSyncMeta } from '../db/database';
import type {
  DrugOfficialPriceMeta,
  ExternalSourceRef,
  PharmacyPriceRef,
  PriceHistoryRecord,
  PriceSearchSourceId,
  PriceSourceAuditItem,
  PriceSourceKind,
  SfdaPriceLookupResult,
} from '../types/smartEntry';
import {
  CLIENT_GEMINI_MODEL,
  ClientGeminiError,
  isClientGeminiConfigured,
  queryOpenFdaByBarcode,
  runGeminiGroundedSearch,
  sanitizeHttpUrl,
} from './clientGeminiAi';
import { parseGS1Barcode } from './gs1Parser';

const SFDA_META_PREFIX = 'drug_sfda_meta_';
const BILINGUAL_EN_PREFIX = 'drug_leaflet_en_';

const SOURCE_LABELS: Record<PriceSearchSourceId, { nameAr: string; domainHint: string }> = {
  sfda: {
    nameAr: 'الهيئة العامة للغذاء والدواء السعودية (SFDA)',
    domainHint: 'sfda.gov.sa Saudi Drug List official price SAR registration',
  },
  nahdi: {
    nameAr: 'صيدلية النهدي (Nahdi Online)',
    domainHint: 'nahdionline.com price SAR',
  },
  aldawaa: {
    nameAr: 'صيدلية الدواء (Al-Dawaa)',
    domainHint: 'al-dawaa.com price SAR',
  },
  lemon: {
    nameAr: 'صيدلية ليمون (Lemon Pharmacy)',
    domainHint: 'lemon.sa OR lemonpharmacy.com price SAR',
  },
  united: {
    nameAr: 'صيدليات المتحدة (United Pharmacy)',
    domainHint: 'unitedpharmacy.sa price SAR',
  },
  google: {
    nameAr: 'محرك البحث الطبي والتجاري الموثق',
    domainHint: 'Saudi pharmacy official retail price SAR',
  },
  all: {
    nameAr: 'البحث الشامل (SFDA + الصيدليات السعودية)',
    domainHint: 'sfda.gov.sa OR nahdionline.com OR al-dawaa.com OR lemon.sa OR unitedpharmacy.sa price SAR',
  },
};

export async function lookupSfdaPriceByBarcodeOrDrug(params: {
  barcode?: string;
  brandName?: string;
  genericName?: string;
  strength?: string;
  dosageForm?: string;
  packSize?: string;
  manufacturer?: string;
  registrationNumber?: string;
  source?: PriceSearchSourceId;
  includeCommercialComparison?: boolean;
  forceRefresh?: boolean;
  signal?: AbortSignal;
}): Promise<SfdaPriceLookupResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('أنت غير متصل بالإنترنت حالياً. يتطلب التحقق من الأسعار اتصالاً بالشبكة.');
  }

  const parsedGs1 = params.barcode ? parseGS1Barcode(params.barcode) : null;
  const primaryBarcode = parsedGs1?.primaryCode || params.barcode?.trim() || '';
  const ean13 = parsedGs1?.ean13Equivalent || '';
  const sourceMode: PriceSearchSourceId = params.source || 'sfda';

  const brandName = params.brandName?.trim() || '';
  const genericName = params.genericName?.trim() || '';
  const strength = params.strength?.trim() || '';
  const dosageForm = params.dosageForm?.trim() || '';
  const packSize = params.packSize?.trim() || '';
  const manufacturer = params.manufacturer?.trim() || '';
  const registrationNumber = params.registrationNumber?.trim() || '';

  const nowIso = new Date().toISOString();
  const checkedSources: PriceSourceAuditItem[] = [];
  const fdaMatch = primaryBarcode
    ? (await queryOpenFdaByBarcode(primaryBarcode)) ||
      (ean13 && ean13 !== primaryBarcode ? await queryOpenFdaByBarcode(ean13) : null)
    : null;

  const effectiveBrand = brandName || fdaMatch?.brandName || '';
  const effectiveGeneric = genericName || fdaMatch?.genericName || '';

  if (!isClientGeminiConfigured()) {
    const reason =
      'مفتاح VITE_GEMINI_API_KEY غير مضبوط في الواجهة الأمامية (Frontend)، لذلك تعذر البحث الشبكي المباشر عن الأسعار.';
    return {
      status: 'error',
      priceType: 'none',
      selectedSource: sourceMode,
      barcode: primaryBarcode,
      officialPrice: null,
      recommendedPrice: null,
      originalPrice: null,
      discountPrice: null,
      hasDiscount: false,
      currency: 'SAR',
      message: 'تعذر البحث عن السعر: مفتاح Gemini غير مضبوط.',
      failureReason: reason,
      sourceName: SOURCE_LABELS[sourceMode].nameAr,
      sourceUrl: 'https://www.sfda.gov.sa/en/drugs-list',
      updatedAt: '',
      lastCheckedAt: nowIso,
      registrationNumber,
      matchedSpecs: null,
      product: fdaMatch
        ? {
            brandName: fdaMatch.brandName,
            genericName: fdaMatch.genericName,
            activeIngredients: fdaMatch.activeIngredients,
            strength,
            dosageForm: fdaMatch.dosageForm,
            packSize,
            manufacturer: fdaMatch.manufacturer,
            countryOfOrigin: '',
          }
        : null,
      pharmacyPrices: [],
      checkedSources: [
        {
          id: sourceMode,
          nameAr: SOURCE_LABELS[sourceMode].nameAr,
          status: 'error',
          noteAr: reason,
          url: 'https://www.sfda.gov.sa/en/drugs-list',
        },
      ],
      aiEngineUsed: `Google Gemini (${CLIENT_GEMINI_MODEL})`,
      sources: [],
    };
  }

  const queryParts = [
    primaryBarcode ? `GTIN/Barcode "${primaryBarcode}"` : '',
    effectiveBrand ? `Brand "${effectiveBrand}"` : '',
    effectiveGeneric ? `Generic "${effectiveGeneric}"` : '',
    strength ? `Strength "${strength}"` : '',
    dosageForm ? `Form "${dosageForm}"` : '',
    packSize ? `Pack "${packSize}"` : '',
    manufacturer ? `Manufacturer "${manufacturer}"` : '',
    registrationNumber ? `SFDA Reg "${registrationNumber}"` : '',
  ]
    .filter(Boolean)
    .join(', ');

  const sourceScopeHint =
    sourceMode === 'sfda'
      ? 'Check ONLY official Saudi Food & Drug Authority (SFDA / sfda.gov.sa) registered price & registration number in SAR.'
      : sourceMode === 'all'
        ? 'Check official SFDA (sfda.gov.sa) registered price AND verified Saudi pharmacy prices (Nahdi nahdionline.com, Al-Dawaa al-dawaa.com, Lemon lemon.sa, United Pharmacy unitedpharmacy.sa).'
        : `Prioritize "${SOURCE_LABELS[sourceMode].nameAr}" (${SOURCE_LABELS[sourceMode].domainHint})${params.includeCommercialComparison ? ' and compare with SFDA official tariff if available' : ''}.`;

  const searchPrompt = `
You are a strict Saudi pharmaceutical price & registry verification researcher.
Search live web sources via Google Search for the exact Saudi market pricing of:
${queryParts || 'Unknown product'}

Search Target Scope: ${sourceScopeHint}

CRITICAL VERIFICATION & ACCURACY RULES:
1. NEVER invent, estimate, or guess any price, discount, or registration number!
2. Distinguish strictly between:
   - "official": Official Saudi SFDA registered tariff price (sfda.gov.sa / official Saudi drug list). Set "officialFound": true ONLY if verified from SFDA or authoritative Saudi registry for matching strength & pack size.
   - "published_retail": Published retail selling price on an authentic Saudi pharmacy store (Nahdi, Al-Dawaa, Lemon, United Pharmacy, etc.). Set "officialFound": false and list retail prices in "pharmacyPrices".
3. Match strength, dosage form, and pack size carefully. If price differs by pack size, note it clearly in "matchedSpecs.packSize" and "message".
4. All prices must be clean numeric strings (e.g. "24.50") in SAR unless otherwise explicitly stated.

Output ONLY a valid JSON object (no markdown fences):
{
  "officialFound": true/false,
  "officialPrice": "numeric string or null",
  "recommendedPrice": "numeric string or null",
  "originalPrice": "numeric string or null",
  "discountPrice": "numeric string or null",
  "hasDiscount": false,
  "currency": "SAR",
  "registrationNumber": "SFDA reg number if verified or empty",
  "sourceName": "Exact verified source name",
  "sourceUrl": "https://...",
  "updatedAt": "YYYY-MM-DD or empty",
  "message": "Clear Arabic summary of found pricing or reason not found",
  "matchedSpecs": {
    "brandName": "",
    "genericName": "",
    "strength": "",
    "dosageForm": "",
    "packSize": "",
    "manufacturer": "",
    "registrationNumber": ""
  },
  "pharmacyPrices": [
    {
      "sourceId": "nahdi|aldawaa|lemon|united|sfda|google",
      "pharmacyName": "Store / Registry name",
      "price": "numeric price",
      "originalPrice": "",
      "discountPrice": "",
      "hasDiscount": false,
      "currency": "SAR",
      "url": "https://...",
      "priceType": "official|published_retail",
      "matchedBrandName": "",
      "matchedStrength": "",
      "matchedDosageForm": "",
      "matchedPackSize": ""
    }
  ]
}
`.trim();

  interface RawPricePayload {
    officialFound?: boolean;
    officialPrice?: string | null;
    recommendedPrice?: string | null;
    originalPrice?: string | null;
    discountPrice?: string | null;
    hasDiscount?: boolean;
    currency?: string;
    registrationNumber?: string;
    sourceName?: string;
    sourceUrl?: string;
    updatedAt?: string;
    message?: string;
    matchedSpecs?: {
      brandName?: string;
      genericName?: string;
      strength?: string;
      dosageForm?: string;
      packSize?: string;
      manufacturer?: string;
      registrationNumber?: string;
    } | null;
    pharmacyPrices?: Array<{
      sourceId?: PriceSearchSourceId;
      pharmacyName?: string;
      price?: string;
      originalPrice?: string;
      discountPrice?: string;
      hasDiscount?: boolean;
      currency?: string;
      url?: string;
      priceType?: 'official' | 'published_retail' | 'distributor';
      matchedBrandName?: string;
      matchedStrength?: string;
      matchedDosageForm?: string;
      matchedPackSize?: string;
    }>;
  }

  try {
    const grounded = await runGeminiGroundedSearch<RawPricePayload>({
      prompt: searchPrompt,
      timeoutMs: 32_000,
      signal: params.signal,
      operationName: `sfdaPriceLookup:${sourceMode}`,
      sectionLabel: 'السعر والتسجيل الدوائي',
    });

    const data = grounded.data;
    const groundingSources: ExternalSourceRef[] = [...grounded.groundingSources];
    const cleanNum = (v: unknown): string | null => {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) return String(v);
      if (typeof v !== 'string') return null;
      const m = v.replace(/,/g, '').match(/\d+(?:\.\d{1,2})?/);
      return m?.[0] ? m[0] : null;
    };

    const officialPrice = data?.officialFound ? cleanNum(data.officialPrice) : null;
    const pharmacyPrices: PharmacyPriceRef[] = (
      Array.isArray(data?.pharmacyPrices) ? data!.pharmacyPrices! : []
    ).reduce<PharmacyPriceRef[]>((acc, pp) => {
      const p = cleanNum(pp?.price);
      if (!p || !pp?.pharmacyName) return acc;
      acc.push({
        ...(pp.sourceId ? { sourceId: pp.sourceId } : {}),
        pharmacyName: String(pp.pharmacyName).trim(),
        price: p,
        originalPrice: cleanNum(pp.originalPrice) || undefined,
        discountPrice: cleanNum(pp.discountPrice) || undefined,
        hasDiscount: Boolean(pp.hasDiscount),
        currency: String(pp.currency || data?.currency || 'SAR').trim(),
        url: sanitizeHttpUrl(pp.url || '') || groundingSources[0]?.url || '',
        priceType: pp.priceType || 'published_retail',
        matchedBrandName: pp.matchedBrandName || undefined,
        matchedStrength: pp.matchedStrength || undefined,
        matchedDosageForm: pp.matchedDosageForm || undefined,
        matchedPackSize: pp.matchedPackSize || undefined,
      });
      return acc;
    }, []);

    const firstRetailPrice = pharmacyPrices[0]?.price || cleanNum(data?.recommendedPrice);
    const hasOfficial = Boolean(officialPrice);
    const hasCommercial = !hasOfficial && Boolean(firstRetailPrice);

    const status: SfdaPriceLookupResult['status'] = hasOfficial
      ? 'official_found'
      : hasCommercial
        ? 'commercial_found'
        : 'not_found';

    const priceType: PriceSourceKind = hasOfficial
      ? 'official'
      : hasCommercial
        ? 'published_retail'
        : 'none';

    const primaryUrl =
      sanitizeHttpUrl(data?.sourceUrl || '') ||
      pharmacyPrices[0]?.url ||
      groundingSources[0]?.url ||
      'https://www.sfda.gov.sa/en/drugs-list';

    checkedSources.push({
      id: sourceMode,
      nameAr: SOURCE_LABELS[sourceMode].nameAr,
      status: status === 'not_found' ? 'not_found' : 'matched',
      noteAr:
        data?.message?.trim() ||
        (hasOfficial
          ? `تم العثور على سعر رسمي: ${officialPrice} ${data?.currency || 'SAR'}`
          : hasCommercial
            ? `تم العثور على سعر بيع منشور: ${firstRetailPrice} ${data?.currency || 'SAR'}`
            : 'لم يُعثر على تسعير مطابق بالمواصفات المحددة.'),
      url: primaryUrl,
    });

    const specs = data?.matchedSpecs;

    return {
      status,
      priceType,
      selectedSource: sourceMode,
      barcode: primaryBarcode,
      officialPrice,
      recommendedPrice: officialPrice || firstRetailPrice || null,
      originalPrice: cleanNum(data?.originalPrice),
      discountPrice: cleanNum(data?.discountPrice),
      hasDiscount: Boolean(data?.hasDiscount),
      currency: String(data?.currency || 'SAR').trim() || 'SAR',
      message:
        data?.message?.trim() ||
        (status === 'official_found'
          ? 'تم التحقق من السعر الرسمي (SFDA).'
          : status === 'commercial_found'
            ? 'تم العثور على سعر بيع منشور من صيدلية موثوقة.'
            : 'لم يتم العثور على سعر مطابق موثوق في المصادر المفحوصة.'),
      failureReason: '',
      sourceName:
        String(data?.sourceName || '').trim() ||
        pharmacyPrices[0]?.pharmacyName ||
        SOURCE_LABELS[sourceMode].nameAr,
      sourceUrl: primaryUrl,
      updatedAt: String(data?.updatedAt || '').trim(),
      lastCheckedAt: nowIso,
      registrationNumber: String(data?.registrationNumber || registrationNumber || '').trim(),
      matchedSpecs: specs
        ? {
            brandName: String(specs.brandName || effectiveBrand),
            genericName: String(specs.genericName || effectiveGeneric),
            strength: String(specs.strength || strength),
            dosageForm: String(specs.dosageForm || dosageForm),
            packSize: String(specs.packSize || packSize),
            manufacturer: String(specs.manufacturer || manufacturer),
            registrationNumber: String(specs.registrationNumber || data?.registrationNumber || ''),
          }
        : null,
      product:
        fdaMatch || effectiveBrand || effectiveGeneric
          ? {
              brandName: specs?.brandName || effectiveBrand,
              genericName: specs?.genericName || effectiveGeneric,
              activeIngredients: fdaMatch?.activeIngredients || [],
              strength: specs?.strength || strength,
              dosageForm: specs?.dosageForm || dosageForm || fdaMatch?.dosageForm || '',
              packSize: specs?.packSize || packSize,
              manufacturer: specs?.manufacturer || manufacturer || fdaMatch?.manufacturer || '',
              countryOfOrigin: '',
            }
          : null,
      pharmacyPrices,
      checkedSources,
      aiEngineUsed: `Google Gemini (${CLIENT_GEMINI_MODEL})`,
      sources: groundingSources,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError' && params.signal?.aborted) {
      throw err;
    }
    const techReason =
      err instanceof ClientGeminiError
        ? err.technicalDetails
        : err instanceof Error
          ? err.message
          : String(err);
    const userMsg =
      err instanceof ClientGeminiError
        ? err.message
        : 'تعذر إتمام البحث عن السعر عبر Gemini المباشر.';
    return {
      status: 'error',
      priceType: 'none',
      selectedSource: sourceMode,
      barcode: primaryBarcode,
      officialPrice: null,
      recommendedPrice: null,
      originalPrice: null,
      discountPrice: null,
      hasDiscount: false,
      currency: 'SAR',
      message: userMsg,
      failureReason: techReason,
      sourceName: SOURCE_LABELS[sourceMode].nameAr,
      sourceUrl: 'https://www.sfda.gov.sa/en/drugs-list',
      updatedAt: '',
      lastCheckedAt: nowIso,
      registrationNumber,
      matchedSpecs: null,
      product: null,
      pharmacyPrices: [],
      checkedSources: [
        {
          id: sourceMode,
          nameAr: SOURCE_LABELS[sourceMode].nameAr,
          status: 'error',
          noteAr: userMsg,
          url: 'https://www.sfda.gov.sa/en/drugs-list',
        },
      ],
      aiEngineUsed: `Google Gemini (${CLIENT_GEMINI_MODEL})`,
      sources: [],
    };
  }
}

export function sfdaResultToMeta(
  result: SfdaPriceLookupResult,
  previousMeta?: DrugOfficialPriceMeta | null
): DrugOfficialPriceMeta {
  return {
    officialPrice: result.officialPrice,
    recommendedPrice: result.recommendedPrice ?? result.officialPrice,
    originalPrice: result.originalPrice ?? null,
    discountPrice: result.discountPrice ?? null,
    hasDiscount: Boolean(result.hasDiscount),
    selectedSource: result.selectedSource || 'sfda',
    priceType: result.priceType,
    currency: result.currency || 'SAR',
    status: result.status,
    message: result.message,
    failureReason: result.failureReason || '',
    sourceName: result.sourceName,
    sourceUrl: result.sourceUrl,
    updatedAt: result.updatedAt,
    lastCheckedAt: result.lastCheckedAt,
    registrationNumber: result.registrationNumber || previousMeta?.registrationNumber || '',
    barcode: result.barcode || previousMeta?.barcode || '',
    matchedSpecs: result.matchedSpecs || null,
    pharmacyPrices: result.pharmacyPrices,
    checkedSources: result.checkedSources || [],
    aiEngineUsed: result.aiEngineUsed || '',
    priceHistory: previousMeta?.priceHistory || [],
    pendingOfficialPrice: null,
    pendingOriginalPrice: null,
    pendingDiscountPrice: null,
    pendingPriceType: undefined,
    pendingSourceName: undefined,
    pendingSourceUrl: undefined,
    pendingUpdatedAt: '',
    manualOverride: false,
  };
}

export function appendPriceHistoryEntry(
  meta: DrugOfficialPriceMeta,
  entry: Omit<PriceHistoryRecord, 'id'>
): DrugOfficialPriceMeta {
  const existing = Array.isArray(meta.priceHistory) ? meta.priceHistory : [];
  const latest = existing[0];
  if (
    latest &&
    latest.newPrice === entry.newPrice &&
    latest.previousPrice === entry.previousPrice &&
    latest.sourceName === entry.sourceName &&
    (latest.originalPrice || '') === (entry.originalPrice || '')
  ) {
    return meta;
  }
  const nextRecord: PriceHistoryRecord = {
    ...entry,
    approvedAt: entry.approvedAt || new Date().toISOString(),
    id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
  };
  return {
    ...meta,
    priceHistory: [nextRecord, ...existing].slice(0, 25),
  };
}

export function formatPriceTypeLabelAr(kind?: PriceSourceKind): string {
  if (kind === 'official') return 'سعر رسمي معتمد (SFDA)';
  if (kind === 'published_retail') return 'سعر بيع منشور (صيدلية/متجر موثوق)';
  if (kind === 'distributor') return 'سعر موزع/مورد معتمد';
  return 'غير محدد';
}

export async function getDrugSfdaMeta(drugId: string): Promise<DrugOfficialPriceMeta | null> {
  if (!drugId) return null;
  return getSyncMeta<DrugOfficialPriceMeta>(`${SFDA_META_PREFIX}${drugId}`);
}

export async function saveDrugSfdaMeta(
  drugId: string,
  meta: DrugOfficialPriceMeta | null | undefined
): Promise<void> {
  if (!drugId || !meta) return;
  await setSyncMeta(`${SFDA_META_PREFIX}${drugId}`, meta);
}

export async function getDrugEnglishSections(
  drugId: string
): Promise<Record<string, string> | null> {
  if (!drugId) return null;
  return getSyncMeta<Record<string, string>>(`${BILINGUAL_EN_PREFIX}${drugId}`);
}

export async function saveDrugEnglishSections(
  drugId: string,
  sections: Record<string, string> | null | undefined
): Promise<void> {
  if (!drugId || !sections || Object.keys(sections).length === 0) return;
  await setSyncMeta(`${BILINGUAL_EN_PREFIX}${drugId}`, sections);
}

export function isSfdaMetaStale(meta: DrugOfficialPriceMeta | null, maxAgeHours = 72): boolean {
  if (!meta?.lastCheckedAt) return true;
  const checkedMs = Date.parse(meta.lastCheckedAt);
  if (!Number.isFinite(checkedMs)) return true;
  return Date.now() - checkedMs > maxAgeHours * 60 * 60 * 1000;
}

export function evaluateSafePriceApplication(params: {
  currentPrice: string | number | null | undefined;
  sfdaResult: SfdaPriceLookupResult;
  previousMeta?: DrugOfficialPriceMeta | null;
  autoApplyOfficialChange?: boolean;
  manualApprovalOnly?: boolean;
}): {
  action: 'auto_fill' | 'confirm_update' | 'unchanged' | 'not_found' | 'error';
  nextMeta: DrugOfficialPriceMeta;
  officialPriceStr: string | null;
  candidatePriceStr: string | null;
  candidatePriceType: PriceSourceKind;
} {
  let baseMeta = sfdaResultToMeta(params.sfdaResult, params.previousMeta);

  if (params.sfdaResult.status === 'error') {
    return {
      action: 'error',
      nextMeta: baseMeta,
      officialPriceStr: null,
      candidatePriceStr: null,
      candidatePriceType: 'none',
    };
  }

  const candidateRaw =
    params.sfdaResult.status === 'official_found'
      ? params.sfdaResult.officialPrice
      : params.sfdaResult.status === 'commercial_found'
        ? params.sfdaResult.recommendedPrice || params.sfdaResult.officialPrice
        : null;

  if (!candidateRaw || params.sfdaResult.status === 'not_found') {
    return {
      action: 'not_found',
      nextMeta: baseMeta,
      officialPriceStr: null,
      candidatePriceStr: null,
      candidatePriceType: 'none',
    };
  }

  const candidateNum = Number(candidateRaw);
  const candidateClean =
    Number.isFinite(candidateNum) && candidateNum > 0
      ? candidateNum.toFixed(2).replace(/\.00$/, '')
      : candidateRaw;

  const isOfficial = params.sfdaResult.status === 'official_found';
  const candidatePriceType: PriceSourceKind = isOfficial
    ? 'official'
    : params.sfdaResult.priceType || 'published_retail';

  const hasCurrent =
    params.currentPrice !== null &&
    params.currentPrice !== undefined &&
    String(params.currentPrice).trim() !== '';
  const currentStr = hasCurrent ? String(params.currentPrice).trim() : '';
  const currentNum = hasCurrent ? Number(currentStr) : NaN;

  const specsSummary = params.sfdaResult.matchedSpecs
    ? [
        params.sfdaResult.matchedSpecs.strength,
        params.sfdaResult.matchedSpecs.dosageForm,
        params.sfdaResult.matchedSpecs.packSize,
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  if (params.manualApprovalOnly) {
    return {
      action: 'confirm_update',
      nextMeta: {
        ...baseMeta,
        pendingOfficialPrice: candidateClean,
        pendingOriginalPrice: params.sfdaResult.originalPrice || null,
        pendingDiscountPrice: params.sfdaResult.discountPrice || null,
        pendingPriceType: candidatePriceType,
        pendingSourceName: params.sfdaResult.sourceName,
        pendingSourceUrl: params.sfdaResult.sourceUrl,
        pendingUpdatedAt: params.sfdaResult.updatedAt || params.sfdaResult.lastCheckedAt,
        manualOverride: true,
      },
      officialPriceStr: isOfficial ? candidateClean : null,
      candidatePriceStr: candidateClean,
      candidatePriceType,
    };
  }

  if (!hasCurrent || !Number.isFinite(currentNum) || currentNum <= 0) {
    baseMeta = appendPriceHistoryEntry(baseMeta, {
      previousPrice: currentStr || '—',
      newPrice: candidateClean,
      originalPrice: params.sfdaResult.originalPrice || undefined,
      currency: params.sfdaResult.currency || 'SAR',
      priceType: candidatePriceType,
      sourceName: params.sfdaResult.sourceName,
      sourceUrl: params.sfdaResult.sourceUrl,
      updatedAt: params.sfdaResult.updatedAt || params.sfdaResult.lastCheckedAt,
      approvedAt: new Date().toISOString(),
      matchedSpecsSummary: specsSummary,
    });
    return {
      action: 'auto_fill',
      nextMeta: { ...baseMeta, manualOverride: false },
      officialPriceStr: isOfficial ? candidateClean : null,
      candidatePriceStr: candidateClean,
      candidatePriceType,
    };
  }

  if (Math.abs(currentNum - candidateNum) < 0.01) {
    return {
      action: 'unchanged',
      nextMeta: { ...baseMeta, manualOverride: false },
      officialPriceStr: isOfficial ? candidateClean : null,
      candidatePriceStr: candidateClean,
      candidatePriceType,
    };
  }

  if (isOfficial && params.autoApplyOfficialChange) {
    baseMeta = appendPriceHistoryEntry(baseMeta, {
      previousPrice: currentStr,
      newPrice: candidateClean,
      originalPrice: params.sfdaResult.originalPrice || undefined,
      currency: params.sfdaResult.currency || 'SAR',
      priceType: 'official',
      sourceName: params.sfdaResult.sourceName,
      sourceUrl: params.sfdaResult.sourceUrl,
      updatedAt: params.sfdaResult.updatedAt || params.sfdaResult.lastCheckedAt,
      approvedAt: new Date().toISOString(),
      matchedSpecsSummary: specsSummary,
    });
    return {
      action: 'auto_fill',
      nextMeta: { ...baseMeta, manualOverride: false },
      officialPriceStr: candidateClean,
      candidatePriceStr: candidateClean,
      candidatePriceType: 'official',
    };
  }

  return {
    action: 'confirm_update',
    nextMeta: {
      ...baseMeta,
      pendingOfficialPrice: candidateClean,
      pendingOriginalPrice: params.sfdaResult.originalPrice || null,
      pendingDiscountPrice: params.sfdaResult.discountPrice || null,
      pendingPriceType: candidatePriceType,
      pendingSourceName: params.sfdaResult.sourceName,
      pendingSourceUrl: params.sfdaResult.sourceUrl,
      pendingUpdatedAt: params.sfdaResult.updatedAt || params.sfdaResult.lastCheckedAt,
      manualOverride: true,
    },
    officialPriceStr: isOfficial ? candidateClean : null,
    candidatePriceStr: candidateClean,
    candidatePriceType,
  };
}

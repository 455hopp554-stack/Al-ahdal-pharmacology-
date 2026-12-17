import {
  getCountryMarketByCode,
  getDefaultPriceSourceForCountry,
  isValidSourceForCountry,
  normalizeCountryCode,
} from '../../shared/countryMarkets';
import { getSyncMeta, setSyncMeta } from '../db/database';
import type {
  DrugOfficialPriceMeta,
  PriceHistoryRecord,
  PriceSearchSourceId,
  PriceSourceKind,
  SfdaPriceLookupResult,
} from '../types/smartEntry';
import { getActiveCountryMarketSettings } from './countryMarketSettings';
import { parseGS1Barcode } from './gs1Parser';

const SFDA_META_PREFIX = 'drug_sfda_meta_';
const BILINGUAL_EN_PREFIX = 'drug_leaflet_en_';
const CLIENT_LOOKUP_CACHE_TTL_MS = 3 * 60 * 60 * 1000;
const clientLookupCache = new Map<string, { value: SfdaPriceLookupResult; cachedAt: number }>();

function formatCandidatePriceByCurrency(raw: string | number, currency: string): string {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return String(raw);
  const cur = (currency || 'SAR').toUpperCase();
  if (cur === 'KWD' || cur === 'JOD' || cur === 'BHD' || cur === 'OMR') {
    return num.toFixed(3);
  }
  if (num < 1) {
    return num.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
  }
  return num.toFixed(2).replace(/\.00$/, '');
}

export function clearClientPriceLookupCache(): void {
  clientLookupCache.clear();
}

export async function lookupSfdaPriceByBarcodeOrDrug(params: {
  countryCode?: string;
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

  const countryCode = normalizeCountryCode(
    params.countryCode || getActiveCountryMarketSettings().countryCode
  );
  const countryInfo = getCountryMarketByCode(countryCode);

  const parsedGs1 = params.barcode ? parseGS1Barcode(params.barcode) : null;
  const primaryBarcode = parsedGs1?.primaryCode || params.barcode?.trim() || '';
  const ean13 = parsedGs1?.ean13Equivalent || '';

  const sourceMode: PriceSearchSourceId =
    params.source && isValidSourceForCountry(params.source, countryCode)
      ? params.source
      : getDefaultPriceSourceForCountry(countryCode);

  const cacheKey = [
    countryCode,
    primaryBarcode,
    ean13,
    (params.brandName || '').trim().toLowerCase(),
    (params.genericName || '').trim().toLowerCase(),
    (params.strength || '').trim().toLowerCase(),
    (params.dosageForm || '').trim().toLowerCase(),
    (params.packSize || '').trim().toLowerCase(),
    (params.registrationNumber || '').trim().toLowerCase(),
    sourceMode,
    params.includeCommercialComparison ?? true ? '1' : '0',
  ].join('|');

  if (!params.forceRefresh) {
    const cached = clientLookupCache.get(cacheKey);
    if (cached && Date.now() - cached.cachedAt < CLIENT_LOOKUP_CACHE_TTL_MS) {
      return cached.value;
    }
  }

  const res = await fetch('/api/sfda/price-lookup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      countryCode,
      barcode: primaryBarcode,
      ean13,
      brandName: params.brandName?.trim() || '',
      genericName: params.genericName?.trim() || '',
      strength: params.strength?.trim() || '',
      dosageForm: params.dosageForm?.trim() || '',
      packSize: params.packSize?.trim() || '',
      manufacturer: params.manufacturer?.trim() || '',
      registrationNumber: params.registrationNumber?.trim() || '',
      source: sourceMode,
      sourceMode,
      includeCommercialComparison: params.includeCommercialComparison ?? true,
      forceRefresh: params.forceRefresh ?? false,
    }),
  });

  const payload = (await res.json().catch(() => ({}))) as Partial<SfdaPriceLookupResult> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(payload.error || 'تعذر الاتصال بخدمة البحث عن الأسعار.');
  }

  const normalizedStatus: SfdaPriceLookupResult['status'] =
    payload.status === 'official_found' ||
    payload.status === 'commercial_found' ||
    payload.status === 'error'
      ? payload.status
      : 'not_found';

  const normalizedPriceType: PriceSourceKind =
    payload.priceType === 'official' ||
    payload.priceType === 'published_retail' ||
    payload.priceType === 'distributor'
      ? payload.priceType
      : normalizedStatus === 'official_found'
        ? 'official'
        : 'none';

  const normalizedResult: SfdaPriceLookupResult = {
    countryCode: payload.countryCode || countryCode,
    status: normalizedStatus,
    priceType: normalizedPriceType,
    selectedSource: payload.selectedSource || sourceMode,
    barcode: payload.barcode || primaryBarcode,
    officialPrice: payload.officialPrice || null,
    recommendedPrice: payload.recommendedPrice || payload.officialPrice || null,
    originalPrice: payload.originalPrice || null,
    discountPrice: payload.discountPrice || null,
    hasDiscount: Boolean(payload.hasDiscount),
    priceUnitMode: payload.priceUnitMode || 'pack',
    unitPrice: payload.unitPrice || null,
    packTotalPrice: payload.packTotalPrice || null,
    currency: payload.currency || countryInfo.currency,
    message:
      payload.message ||
      (normalizedStatus === 'official_found'
        ? `تم التحقق من السعر الرسمي (${countryInfo.nameAr}).`
        : normalizedStatus === 'commercial_found'
          ? `تم العثور على سعر بيع منشور موثوق في ${countryInfo.nameAr}.`
          : `لم يتم العثور على سعر موثوق في ${countryInfo.nameAr}`),
    failureReason: payload.failureReason || '',
    sourceName:
      payload.sourceName ||
      (countryCode === 'SA'
        ? 'الهيئة العامة للغذاء والدواء السعودية (SFDA)'
        : countryInfo.nameAr),
    sourceUrl: payload.sourceUrl || '',
    updatedAt: payload.updatedAt || '',
    lastCheckedAt: payload.lastCheckedAt || new Date().toISOString(),
    registrationNumber: payload.registrationNumber || '',
    matchedSpecs: payload.matchedSpecs || null,
    product: payload.product || null,
    pharmacyPrices: Array.isArray(payload.pharmacyPrices) ? payload.pharmacyPrices : [],
    checkedSources: Array.isArray(payload.checkedSources) ? payload.checkedSources : [],
    aiEngineUsed: payload.aiEngineUsed || '',
    sources: Array.isArray(payload.sources) ? payload.sources : [],
  };

  if (normalizedResult.status !== 'error') {
    if (clientLookupCache.size > 250) {
      const oldestKey = clientLookupCache.keys().next().value;
      if (oldestKey) clientLookupCache.delete(oldestKey);
    }
    clientLookupCache.set(cacheKey, { value: normalizedResult, cachedAt: Date.now() });
  }

  return normalizedResult;
}

export function sfdaResultToMeta(
  result: SfdaPriceLookupResult,
  previousMeta?: DrugOfficialPriceMeta | null
): DrugOfficialPriceMeta {
  const countryCode = normalizeCountryCode(
    result.countryCode || previousMeta?.countryCode || getActiveCountryMarketSettings().countryCode
  );
  const countryInfo = getCountryMarketByCode(countryCode);
  return {
    countryCode,
    officialPrice: result.officialPrice,
    recommendedPrice: result.recommendedPrice ?? result.officialPrice,
    originalPrice: result.originalPrice ?? null,
    discountPrice: result.discountPrice ?? null,
    hasDiscount: Boolean(result.hasDiscount),
    priceUnitMode: result.priceUnitMode || 'pack',
    unitPrice: result.unitPrice ?? null,
    packTotalPrice: result.packTotalPrice ?? null,
    selectedSource: result.selectedSource || getDefaultPriceSourceForCountry(countryCode),
    priceType: result.priceType,
    currency: result.currency || countryInfo.currency,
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
    pendingCurrency: undefined,
    pendingCountryCode: undefined,
    pendingPriceUnitMode: undefined,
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
    latest.currency === entry.currency &&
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
    priceHistory: [nextRecord, ...existing].slice(0, 30),
  };
}

export function formatPriceTypeLabelAr(kind?: PriceSourceKind, countryCode?: string): string {
  const code = countryCode ? normalizeCountryCode(countryCode) : 'SA';
  if (kind === 'official') {
    return code === 'SA' ? 'سعر رسمي معتمد (SFDA)' : 'تسعيرة رسمية / قاعدة دولة معتمدة';
  }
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

/**
 * Evaluates a multi-source price lookup against the current drug price cleanly:
 * - Never erases an existing price on failure / not_found.
 * - Keeps original saved currency when rejecting / failing, and detects currency changes cleanly.
 * - When manualApprovalOnly=true (single-drug manual refresh), NEVER auto-applies; always puts found price in confirm_update review state.
 * - Preserves full priceHistory inside DrugOfficialPriceMeta.
 */
export function evaluateSafePriceApplication(params: {
  currentPrice: string | number | null | undefined;
  currentCurrency?: string | null;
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

  const resultCountry = normalizeCountryCode(
    params.sfdaResult.countryCode || getActiveCountryMarketSettings().countryCode
  );
  const resultCurrency =
    params.sfdaResult.currency || getCountryMarketByCode(resultCountry).currency;
  const candidateNum = Number(candidateRaw);
  const candidateClean = formatCandidatePriceByCurrency(candidateRaw, resultCurrency);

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
  const prevCurrency = (params.currentCurrency || params.previousMeta?.currency || '').trim().toUpperCase();
  const sameCurrency = !prevCurrency || prevCurrency === resultCurrency.toUpperCase();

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
        pendingCurrency: resultCurrency,
        pendingCountryCode: resultCountry,
        pendingPriceUnitMode: params.sfdaResult.priceUnitMode || 'pack',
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

  // Batch / automated lookup paths
  if (!hasCurrent || !Number.isFinite(currentNum) || currentNum <= 0) {
    baseMeta = appendPriceHistoryEntry(baseMeta, {
      previousPrice: currentStr || '—',
      previousCurrency: prevCurrency || undefined,
      newPrice: candidateClean,
      originalPrice: params.sfdaResult.originalPrice || undefined,
      currency: resultCurrency,
      countryCode: resultCountry,
      priceType: candidatePriceType,
      priceUnitMode: params.sfdaResult.priceUnitMode || 'pack',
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

  if (sameCurrency && Math.abs(currentNum - candidateNum) < 0.0005) {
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
      previousCurrency: prevCurrency || undefined,
      newPrice: candidateClean,
      originalPrice: params.sfdaResult.originalPrice || undefined,
      currency: resultCurrency,
      countryCode: resultCountry,
      priceType: 'official',
      priceUnitMode: params.sfdaResult.priceUnitMode || 'pack',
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
      pendingCurrency: resultCurrency,
      pendingCountryCode: resultCountry,
      pendingPriceUnitMode: params.sfdaResult.priceUnitMode || 'pack',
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

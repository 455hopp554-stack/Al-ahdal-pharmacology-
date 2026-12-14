import { getSyncMeta, setSyncMeta } from '../db/database';
import type {
  DrugOfficialPriceMeta,
  PriceHistoryRecord,
  PriceSearchSourceId,
  PriceSourceKind,
  SfdaPriceLookupResult,
} from '../types/smartEntry';
import { parseGS1Barcode } from './gs1Parser';

const SFDA_META_PREFIX = 'drug_sfda_meta_';
const BILINGUAL_EN_PREFIX = 'drug_leaflet_en_';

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

  const res = await fetch('/api/sfda/price-lookup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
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

  return {
    status: normalizedStatus,
    priceType: normalizedPriceType,
    selectedSource: payload.selectedSource || sourceMode,
    barcode: payload.barcode || primaryBarcode,
    officialPrice: payload.officialPrice || null,
    recommendedPrice: payload.recommendedPrice || payload.officialPrice || null,
    originalPrice: payload.originalPrice || null,
    discountPrice: payload.discountPrice || null,
    hasDiscount: Boolean(payload.hasDiscount),
    currency: payload.currency || 'SAR',
    message:
      payload.message ||
      (normalizedStatus === 'official_found'
        ? 'تم التحقق من السعر الرسمي (SFDA).'
        : normalizedStatus === 'commercial_found'
          ? 'تم العثور على سعر بيع منشور موثوق.'
          : 'لم يتم العثور على سعر موثوق'),
    failureReason: payload.failureReason || '',
    sourceName: payload.sourceName || 'الهيئة العامة للغذاء والدواء السعودية (SFDA)',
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

/**
 * Evaluates a multi-source price lookup against the current drug price cleanly:
 * - Never erases an existing price on failure / not_found.
 * - When manualApprovalOnly=true (single-drug manual refresh), NEVER auto-applies; always puts found price in confirm_update review state.
 * - Preserves full priceHistory inside DrugOfficialPriceMeta.
 */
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

  // Manual interactive price search ALWAYS enters review state — never auto-saves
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

  // Batch / automated lookup paths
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

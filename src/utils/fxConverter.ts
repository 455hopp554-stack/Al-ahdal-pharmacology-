import { useEffect, useState } from 'react';
import { getActiveCountryMarketSettings } from './countryMarketSettings';

export interface FxRateResponsePayload {
  available: boolean;
  base: string;
  target: string;
  rate?: number;
  sourceName: string;
  rateDate?: string;
  fetchedAt?: string;
  reason?: string;
}

export interface TransparentPriceConversion {
  available: boolean;
  originalAmount: number;
  originalCurrency: string;
  convertedAmount?: number;
  convertedAmountStr?: string;
  targetCurrency: string;
  rate?: number;
  sourceName: string;
  rateDate?: string;
  reason?: string;
}

const FX_STORAGE_KEY = 'pharma_fx_rates_cache_v1';
const FX_TTL_MS = 6 * 60 * 60 * 1000;

interface CachedFxEntry extends FxRateResponsePayload {
  expiresAt: number;
}

const memoryCache = new Map<string, CachedFxEntry>();
const inflightRequests = new Map<string, Promise<FxRateResponsePayload>>();

function makePairKey(base: string, target: string): string {
  return `${base.toUpperCase()}->${target.toUpperCase()}`;
}

export function normalizeCurrencyCode(raw?: string | null): string {
  const clean = (raw || '').trim();
  if (!clean) return 'SAR';
  const upper = clean.toUpperCase();
  const aliasMap: Record<string, string> = {
    'ر.س': 'SAR',
    'ريال': 'SAR',
    'ريال سعودي': 'SAR',
    'SR': 'SAR',
    'د.إ': 'AED',
    'درهم': 'AED',
    'ج.م': 'EGP',
    'جنيه': 'EGP',
    'د.ك': 'KWD',
    'د.أ': 'JOD',
    'ر.ق': 'QAR',
    'د.ب': 'BHD',
    'ر.ع': 'OMR',
    '$': 'USD',
    '€': 'EUR',
    '£': 'GBP',
  };
  return aliasMap[clean] || aliasMap[upper] || (upper.length === 3 ? upper : 'SAR');
}

function loadFromLocalStorage(key: string): CachedFxEntry | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(FX_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, CachedFxEntry>;
    const hit = map[key];
    if (!hit || hit.expiresAt < Date.now()) return null;
    return hit;
  } catch {
    return null;
  }
}

function saveToLocalStorage(key: string, entry: CachedFxEntry): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(FX_STORAGE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, CachedFxEntry>) : {};
    const keys = Object.keys(map);
    if (keys.length > 40) {
      delete map[keys[0]];
    }
    map[key] = entry;
    window.localStorage.setItem(FX_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage limits
  }
}

export async function fetchTransparentFxRate(
  rawBase: string,
  rawTarget: string
): Promise<FxRateResponsePayload> {
  const base = normalizeCurrencyCode(rawBase);
  const target = normalizeCurrencyCode(rawTarget);
  if (base === target) {
    return {
      available: true,
      base,
      target,
      rate: 1,
      sourceName: 'نفس العملة',
      rateDate: new Date().toISOString().slice(0, 10),
    };
  }

  const key = makePairKey(base, target);
  const memHit = memoryCache.get(key);
  if (memHit && memHit.expiresAt > Date.now()) {
    return memHit;
  }
  const lsHit = loadFromLocalStorage(key);
  if (lsHit) {
    memoryCache.set(key, lsHit);
    return lsHit;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      available: false,
      base,
      target,
      sourceName: 'ExchangeRate-API',
      reason: 'لا يتوفر اتصال بالإنترنت ولا توجد نشرة صرف مخزنة لهذه العملة.',
    };
  }

  const existingPromise = inflightRequests.get(key);
  if (existingPromise) return existingPromise;

  const promise = (async () => {
    try {
      const res = await fetch(
        `/api/market/fx-rates?base=${encodeURIComponent(base)}&target=${encodeURIComponent(target)}`,
        { signal: AbortSignal.timeout(7000) }
      );
      if (!res.ok) {
        return {
          available: false,
          base,
          target,
          sourceName: 'ExchangeRate-API',
          reason: `تعذر جلب سعر الصرف (HTTP ${res.status}).`,
        };
      }
      const data = (await res.json()) as FxRateResponsePayload;
      if (data.available && typeof data.rate === 'number' && data.rate > 0) {
        const entry: CachedFxEntry = {
          ...data,
          expiresAt: Date.now() + FX_TTL_MS,
        };
        memoryCache.set(key, entry);
        saveToLocalStorage(key, entry);
      }
      return data;
    } catch {
      return {
        available: false,
        base,
        target,
        sourceName: 'ExchangeRate-API',
        reason: 'تعذر الوصول إلى خدمة أسعار الصرف حالياً.',
      };
    } finally {
      inflightRequests.delete(key);
    }
  })();

  inflightRequests.set(key, promise);
  return promise;
}

export async function convertPriceTransparently(
  rawPrice: string | number,
  rawOriginalCurrency: string,
  rawTargetCurrency: string
): Promise<TransparentPriceConversion | null> {
  const num = Number(String(rawPrice).replace(/[^\d.]/g, ''));
  if (!Number.isFinite(num) || num <= 0) return null;

  const originalCurrency = normalizeCurrencyCode(rawOriginalCurrency);
  const targetCurrency = normalizeCurrencyCode(rawTargetCurrency);
  if (originalCurrency === targetCurrency) return null;

  const fx = await fetchTransparentFxRate(originalCurrency, targetCurrency);
  if (!fx.available || !fx.rate) {
    return {
      available: false,
      originalAmount: num,
      originalCurrency,
      targetCurrency,
      sourceName: fx.sourceName,
      reason: fx.reason,
    };
  }

  const converted = num * fx.rate;
  const decimals = targetCurrency === 'KWD' || targetCurrency === 'BHD' || targetCurrency === 'OMR' || targetCurrency === 'JOD' ? 3 : 2;
  return {
    available: true,
    originalAmount: num,
    originalCurrency,
    convertedAmount: converted,
    convertedAmountStr: converted.toFixed(decimals),
    targetCurrency,
    rate: fx.rate,
    sourceName: fx.sourceName,
    rateDate: fx.rateDate,
  };
}

export function useTransparentConvertedPrice(
  price: string | undefined,
  storedCurrency: string | undefined,
  targetCurrency: string | undefined,
  enabled?: boolean
): TransparentPriceConversion | null {
  const shouldEnable =
    enabled !== undefined
      ? enabled
      : getActiveCountryMarketSettings().showConvertedEquivalent;
  const [result, setResult] = useState<TransparentPriceConversion | null>(null);

  useEffect(() => {
    if (!shouldEnable || !price || !targetCurrency) {
      setResult(null);
      return;
    }
    const base = normalizeCurrencyCode(storedCurrency);
    const target = normalizeCurrencyCode(targetCurrency);
    if (base === target) {
      setResult(null);
      return;
    }
    let cancelled = false;
    void convertPriceTransparently(price, base, target).then((conv) => {
      if (!cancelled) setResult(conv);
    });
    return () => {
      cancelled = true;
    };
  }, [shouldEnable, price, storedCurrency, targetCurrency]);

  return result;
}

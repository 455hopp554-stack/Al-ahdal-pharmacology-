import { getSyncMeta, setSyncMeta } from '../db/database';
import {
  DEFAULT_COUNTRY_CODE,
  getCountryMarketByCode,
  getDefaultPriceSourceForCountry,
  isValidSourceForCountry,
  normalizeCountryCode,
  type CountryMarketInfo,
  type CountryPriceSourceId,
} from '../../shared/countryMarkets';

export type PriceUpdateScheduleFrequency = 'off' | 'daily' | 'weekly';
export type PriceUpdateScheduleTarget = 'missing_only' | 'all';

export interface CountryMarketSettings {
  countryCode: string;
  preferredSource: CountryPriceSourceId;
  scheduleFrequency: PriceUpdateScheduleFrequency;
  scheduleTarget: PriceUpdateScheduleTarget;
  lastScheduledRunAt: string | null;
  lastScheduledSummaryAr?: string | null;
  showConvertedEquivalent: boolean;
  countryConfirmedByUser: boolean;
  updatedAt: string;
}

const STORAGE_PREFIX = 'pharma_country_market_v1::';
const SYNC_META_PREFIX = 'local_country_market_settings_v1::';
const ACTIVE_SCOPE_KEY = 'pharma_country_market_active_scope_v1';

let activeScope = 'local_device';
let cachedSettings: CountryMarketSettings | null = null;
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const cb of listeners) {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  }
}

export function buildDefaultCountryMarketSettings(countryCode = DEFAULT_COUNTRY_CODE): CountryMarketSettings {
  const code = normalizeCountryCode(countryCode);
  return {
    countryCode: code,
    preferredSource: getDefaultPriceSourceForCountry(code),
    scheduleFrequency: 'off',
    scheduleTarget: 'missing_only',
    lastScheduledRunAt: null,
    lastScheduledSummaryAr: null,
    showConvertedEquivalent: false,
    countryConfirmedByUser: false,
    updatedAt: new Date().toISOString(),
  };
}

function sanitizeSettings(raw: unknown): CountryMarketSettings {
  if (!raw || typeof raw !== 'object') {
    return buildDefaultCountryMarketSettings(DEFAULT_COUNTRY_CODE);
  }
  const obj = raw as Record<string, unknown>;
  const code = normalizeCountryCode(typeof obj.countryCode === 'string' ? obj.countryCode : DEFAULT_COUNTRY_CODE);
  const rawSource = typeof obj.preferredSource === 'string' ? obj.preferredSource : '';
  const preferredSource = isValidSourceForCountry(rawSource, code)
    ? rawSource
    : getDefaultPriceSourceForCountry(code);
  const freq =
    obj.scheduleFrequency === 'daily' || obj.scheduleFrequency === 'weekly'
      ? obj.scheduleFrequency
      : 'off';
  const target = obj.scheduleTarget === 'all' ? 'all' : 'missing_only';
  return {
    countryCode: code,
    preferredSource,
    scheduleFrequency: freq,
    scheduleTarget: target,
    lastScheduledRunAt:
      typeof obj.lastScheduledRunAt === 'string' && obj.lastScheduledRunAt.trim()
        ? obj.lastScheduledRunAt
        : null,
    lastScheduledSummaryAr:
      typeof obj.lastScheduledSummaryAr === 'string' ? obj.lastScheduledSummaryAr : null,
    showConvertedEquivalent: Boolean(obj.showConvertedEquivalent),
    countryConfirmedByUser: Boolean(obj.countryConfirmedByUser),
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt
        : new Date().toISOString(),
  };
}

function getStorageKey(scope = activeScope): string {
  return `${STORAGE_PREFIX}${scope || 'local_device'}`;
}

function getSyncMetaKey(scope = activeScope): string {
  return `${SYNC_META_PREFIX}${scope || 'local_device'}`;
}

function readFromLocalStorage(scope = activeScope): CountryMarketSettings | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(getStorageKey(scope));
    if (!raw) return null;
    return sanitizeSettings(JSON.parse(raw));
  } catch {
    return null;
  }
}

function writeToLocalStorage(settings: CountryMarketSettings, scope = activeScope): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getStorageKey(scope), JSON.stringify(settings));
    window.localStorage.setItem(ACTIVE_SCOPE_KEY, scope);
  } catch {
    // ignore storage quota errors
  }
}

export function setCountryMarketUserScope(userScope?: string | null): CountryMarketSettings {
  const nextScope = (userScope || '').trim() || 'local_device';
  if (nextScope !== activeScope) {
    activeScope = nextScope;
    cachedSettings = readFromLocalStorage(activeScope) || buildDefaultCountryMarketSettings(DEFAULT_COUNTRY_CODE);
    notifyListeners();
  } else if (!cachedSettings) {
    cachedSettings = readFromLocalStorage(activeScope) || buildDefaultCountryMarketSettings(DEFAULT_COUNTRY_CODE);
  }
  return cachedSettings;
}

export async function hydrateCountryMarketSettings(
  userScope?: string | null
): Promise<CountryMarketSettings> {
  const scope = (userScope || '').trim() || 'local_device';
  activeScope = scope;

  const lsSettings = readFromLocalStorage(scope);
  let dbSettings: CountryMarketSettings | null = null;
  try {
    const metaVal = await getSyncMeta<unknown>(getSyncMetaKey(scope));
    if (metaVal) {
      dbSettings = sanitizeSettings(metaVal);
    }
  } catch {
    // IndexedDB unavailable in non-browser tests
  }

  let chosen: CountryMarketSettings;
  if (lsSettings && dbSettings) {
    chosen =
      Date.parse(dbSettings.updatedAt) > Date.parse(lsSettings.updatedAt)
        ? dbSettings
        : lsSettings;
  } else {
    chosen = lsSettings || dbSettings || buildDefaultCountryMarketSettings(DEFAULT_COUNTRY_CODE);
  }

  cachedSettings = chosen;
  writeToLocalStorage(chosen, scope);
  notifyListeners();
  return chosen;
}

export function getActiveCountryMarketSettings(): CountryMarketSettings {
  if (cachedSettings) return cachedSettings;
  if (typeof window !== 'undefined') {
    const savedScope = window.localStorage.getItem(ACTIVE_SCOPE_KEY);
    if (savedScope && savedScope.trim()) {
      activeScope = savedScope.trim();
    }
  }
  cachedSettings =
    readFromLocalStorage(activeScope) || buildDefaultCountryMarketSettings(DEFAULT_COUNTRY_CODE);
  return cachedSettings;
}

export function getActiveCountryMarket(): CountryMarketInfo {
  return getCountryMarketByCode(getActiveCountryMarketSettings().countryCode);
}

export async function saveCountryMarketSettings(
  patch: Partial<CountryMarketSettings>
): Promise<CountryMarketSettings> {
  const current = getActiveCountryMarketSettings();
  const nextCode =
    patch.countryCode !== undefined
      ? normalizeCountryCode(patch.countryCode)
      : current.countryCode;

  let nextPreferredSource =
    patch.preferredSource !== undefined ? patch.preferredSource : current.preferredSource;
  if (patch.countryCode !== undefined && patch.countryCode !== current.countryCode) {
    if (
      patch.preferredSource === undefined ||
      !isValidSourceForCountry(nextPreferredSource, nextCode)
    ) {
      nextPreferredSource = getDefaultPriceSourceForCountry(nextCode);
    }
  } else if (!isValidSourceForCountry(nextPreferredSource, nextCode)) {
    nextPreferredSource = getDefaultPriceSourceForCountry(nextCode);
  }

  const next = sanitizeSettings({
    ...current,
    ...patch,
    countryCode: nextCode,
    preferredSource: nextPreferredSource,
    updatedAt: new Date().toISOString(),
  });

  cachedSettings = next;
  writeToLocalStorage(next, activeScope);
  try {
    await setSyncMeta(getSyncMetaKey(activeScope), next);
  } catch {
    // Non-fatal in restricted/test environments
  }
  notifyListeners();
  return next;
}

export function subscribeCountryMarketSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isScheduledPriceUpdateDue(
  settings: CountryMarketSettings,
  nowMs = Date.now()
): boolean {
  if (settings.scheduleFrequency === 'off') return false;
  if (!settings.lastScheduledRunAt) return true;
  const lastMs = Date.parse(settings.lastScheduledRunAt);
  if (!Number.isFinite(lastMs)) return true;
  const intervalMs =
    settings.scheduleFrequency === 'daily'
      ? 24 * 60 * 60 * 1000
      : 7 * 24 * 60 * 60 * 1000;
  return nowMs - lastMs >= intervalMs;
}

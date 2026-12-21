import { getScopedLocalStorageKey } from './storageScope';

export interface CompanyMergeRule {
  id: string;
  /** Canonical company key that acts as the unified target */
  primaryKey: string;
  /** Canonical company key merged into primaryKey */
  mergedKey: string;
  /** Display names captured at the time of approval (for readable Undo log) */
  primaryName: string;
  mergedName: string;
  /** Timestamp ISO */
  createdAt: string;
}

export interface RejectedCompanyPair {
  pairId: string;
  nameA: string;
  nameB: string;
  rejectedAt: string;
}

export interface HistoricalCompanyRecord {
  companyId: string;
  key: string;
  displayName: string;
  nameEn?: string;
  nameAr?: string;
  aliases: string[];
  countries: string[];
  roles: Array<'manufacturer' | 'marketing' | 'distributor'>;
  lastSeenAt: string;
}

export interface CompanyProfileOverride {
  /** Preferred English display name chosen by the pharmacist (never mutates drug records) */
  nameEn?: string;
  /** Preferred Arabic display name chosen by the pharmacist (never mutates drug records) */
  nameAr?: string;
  /** Manual alias names linked to this company identity (Arabic or English) */
  customAliases?: string[];
  updatedAt: string;
}

export interface CompanyUserDecisions {
  version: 1;
  merges: CompanyMergeRule[];
  rejectedPairIds: RejectedCompanyPair[];
  /** Optional pharmacist-defined bilingual display names and manual alias mappings */
  profileOverrides: Record<string, CompanyProfileOverride>;
  /** Preserves historical metadata if a company temporarily drops to 0 drugs */
  history: Record<string, HistoricalCompanyRecord>;
  updatedAt: string;
}

const BASE_DECISIONS_STORAGE_KEY = 'pharmacology_company_decisions_v1';

export function makeCanonicalPairId(keyA: string, keyB: string): string {
  return keyA < keyB ? `${keyA}||${keyB}` : `${keyB}||${keyA}`;
}

export function createEmptyCompanyDecisions(): CompanyUserDecisions {
  return {
    version: 1,
    merges: [],
    rejectedPairIds: [],
    profileOverrides: {},
    history: {},
    updatedAt: '',
  };
}

/**
 * Loads user-scoped company merge/reject decisions and identity overrides strictly isolated by UID.
 * Never shares decisions between different Firebase accounts or guest mode.
 */
export function loadCompanyDecisions(scopeUid?: string | null): CompanyUserDecisions {
  if (typeof window === 'undefined') return createEmptyCompanyDecisions();
  try {
    const storageKey = getScopedLocalStorageKey(BASE_DECISIONS_STORAGE_KEY, scopeUid);
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return createEmptyCompanyDecisions();
    const parsed = JSON.parse(raw) as Partial<CompanyUserDecisions>;
    if (!parsed || typeof parsed !== 'object') return createEmptyCompanyDecisions();
    const rawOverrides =
      parsed.profileOverrides &&
      typeof parsed.profileOverrides === 'object' &&
      !Array.isArray(parsed.profileOverrides)
        ? parsed.profileOverrides
        : {};
    const cleanOverrides: Record<string, CompanyProfileOverride> = {};
    for (const [k, v] of Object.entries(rawOverrides)) {
      if (!v || typeof v !== 'object') continue;
      cleanOverrides[k] = {
        ...(typeof v.nameEn === 'string' && v.nameEn.trim() ? { nameEn: v.nameEn.trim() } : {}),
        ...(typeof v.nameAr === 'string' && v.nameAr.trim() ? { nameAr: v.nameAr.trim() } : {}),
        ...(Array.isArray(v.customAliases)
          ? {
              customAliases: Array.from(
                new Set(
                  v.customAliases
                    .filter((a): a is string => typeof a === 'string')
                    .map((a) => a.trim())
                    .filter(Boolean)
                )
              ),
            }
          : {}),
        updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt : '',
      };
    }

    return {
      version: 1,
      merges: Array.isArray(parsed.merges)
        ? parsed.merges.filter(
            (m): m is CompanyMergeRule =>
              Boolean(
                m &&
                  typeof m.primaryKey === 'string' &&
                  typeof m.mergedKey === 'string' &&
                  m.primaryKey !== m.mergedKey
              )
          )
        : [],
      rejectedPairIds: Array.isArray(parsed.rejectedPairIds)
        ? parsed.rejectedPairIds.filter(
            (r): r is RejectedCompanyPair => Boolean(r && typeof r.pairId === 'string')
          )
        : [],
      profileOverrides: cleanOverrides,
      history:
        parsed.history && typeof parsed.history === 'object' && !Array.isArray(parsed.history)
          ? parsed.history
          : {},
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return createEmptyCompanyDecisions();
  }
}

export const COMPANY_DECISIONS_CHANGED_EVENT = 'pharmacology-company-decisions-changed';

export function saveCompanyDecisions(
  decisions: CompanyUserDecisions,
  scopeUid?: string | null
): void {
  if (typeof window === 'undefined') return;
  try {
    const storageKey = getScopedLocalStorageKey(BASE_DECISIONS_STORAGE_KEY, scopeUid);
    const payload: CompanyUserDecisions = {
      ...decisions,
      version: 1,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(storageKey, JSON.stringify(payload));
    window.dispatchEvent(new Event(COMPANY_DECISIONS_CHANGED_EVENT));
  } catch {
    // Ignore storage quota errors gracefully — app continues operating offline
  }
}

export function addCompanyMergeRule(
  current: CompanyUserDecisions,
  rule: Omit<CompanyMergeRule, 'id' | 'createdAt'>
): CompanyUserDecisions {
  if (!rule.primaryKey || !rule.mergedKey || rule.primaryKey === rule.mergedKey) {
    return current;
  }
  const pairId = makeCanonicalPairId(rule.primaryKey, rule.mergedKey);

  // Avoid duplicate merge rules for the same pair
  const filteredMerges = current.merges.filter(
    (m) =>
      !(
        (m.primaryKey === rule.primaryKey && m.mergedKey === rule.mergedKey) ||
        (m.primaryKey === rule.mergedKey && m.mergedKey === rule.primaryKey)
      )
  );

  // Also remove from rejected list if user later changed their mind
  const filteredRejected = current.rejectedPairIds.filter((r) => r.pairId !== pairId);

  return {
    ...current,
    merges: [
      ...filteredMerges,
      {
        ...rule,
        id: `mrg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        createdAt: new Date().toISOString(),
      },
    ],
    rejectedPairIds: filteredRejected,
    updatedAt: new Date().toISOString(),
  };
}

export function removeCompanyMergeRule(
  current: CompanyUserDecisions,
  ruleId: string
): CompanyUserDecisions {
  return {
    ...current,
    merges: current.merges.filter((m) => m.id !== ruleId),
    updatedAt: new Date().toISOString(),
  };
}

export function addRejectedCompanyPair(
  current: CompanyUserDecisions,
  pair: Omit<RejectedCompanyPair, 'rejectedAt'>
): CompanyUserDecisions {
  if (current.rejectedPairIds.some((r) => r.pairId === pair.pairId)) return current;
  return {
    ...current,
    rejectedPairIds: [
      ...current.rejectedPairIds,
      {
        ...pair,
        rejectedAt: new Date().toISOString(),
      },
    ],
    updatedAt: new Date().toISOString(),
  };
}

export function removeRejectedCompanyPair(
  current: CompanyUserDecisions,
  pairId: string
): CompanyUserDecisions {
  return {
    ...current,
    rejectedPairIds: current.rejectedPairIds.filter((r) => r.pairId !== pairId),
    updatedAt: new Date().toISOString(),
  };
}

export function upsertCompanyProfileOverride(
  current: CompanyUserDecisions,
  companyKey: string,
  patch: {
    nameEn?: string;
    nameAr?: string;
    customAliases?: string[];
  }
): CompanyUserDecisions {
  if (!companyKey) return current;
  const existing = current.profileOverrides[companyKey];
  const nextEn = patch.nameEn !== undefined ? patch.nameEn.trim() : existing?.nameEn || '';
  const nextAr = patch.nameAr !== undefined ? patch.nameAr.trim() : existing?.nameAr || '';
  const nextAliases =
    patch.customAliases !== undefined
      ? Array.from(new Set(patch.customAliases.map((a) => a.trim()).filter(Boolean)))
      : existing?.customAliases || [];

  const nextOverrides = { ...current.profileOverrides };
  if (!nextEn && !nextAr && nextAliases.length === 0) {
    delete nextOverrides[companyKey];
  } else {
    nextOverrides[companyKey] = {
      ...(nextEn ? { nameEn: nextEn } : {}),
      ...(nextAr ? { nameAr: nextAr } : {}),
      ...(nextAliases.length > 0 ? { customAliases: nextAliases } : {}),
      updatedAt: new Date().toISOString(),
    };
  }

  return {
    ...current,
    profileOverrides: nextOverrides,
    updatedAt: new Date().toISOString(),
  };
}

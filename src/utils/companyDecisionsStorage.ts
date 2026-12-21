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
  aliases: string[];
  countries: string[];
  roles: Array<'manufacturer' | 'marketing' | 'distributor'>;
  lastSeenAt: string;
}

export interface CompanyUserDecisions {
  version: 1;
  merges: CompanyMergeRule[];
  rejectedPairIds: RejectedCompanyPair[];
  /** Preserves historical metadata if a company temporarily drops to 0 drugs */
  history: Record<string, HistoricalCompanyRecord>;
  updatedAt: string;
}

const BASE_DECISIONS_STORAGE_KEY = 'pharmacology_company_decisions_v1';

export function createEmptyCompanyDecisions(): CompanyUserDecisions {
  return {
    version: 1,
    merges: [],
    rejectedPairIds: [],
    history: {},
    updatedAt: '',
  };
}

/**
 * Loads user-scoped company merge/reject decisions strictly isolated by UID.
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
    return {
      version: 1,
      merges: Array.isArray(parsed.merges)
        ? parsed.merges.filter(
            (m): m is CompanyMergeRule =>
              Boolean(m && typeof m.primaryKey === 'string' && typeof m.mergedKey === 'string' && m.primaryKey !== m.mergedKey)
          )
        : [],
      rejectedPairIds: Array.isArray(parsed.rejectedPairIds)
        ? parsed.rejectedPairIds.filter(
            (r): r is RejectedCompanyPair => Boolean(r && typeof r.pairId === 'string')
          )
        : [],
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
  const pairId =
    rule.primaryKey < rule.mergedKey
      ? `${rule.primaryKey}||${rule.mergedKey}`
      : `${rule.mergedKey}||${rule.primaryKey}`;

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

import { getSyncMeta, normalizeText, setSyncMeta } from '../db/database';
import { getScopedLocalStorageKey } from './storageScope';
import type {
  AiInteractionResearchResponse,
  ClinicalInteractionSeverity,
  InteractionCitationSource,
  InteractionEvidenceStatus,
} from '../../shared/interactionTypes';

const AI_RESEARCH_CACHE_KEY = 'pharma_ai_interactions_cache_v1';
const AUDIT_META_SYNC_KEY = 'local_interaction_audit_meta_v1';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_LOCAL_CACHE_ENTRIES = 45;

export interface InteractionEditLogItem {
  at: string;
  action: 'created' | 'updated' | 'source_added' | 'reviewed';
  summary: string;
  previousSeverity?: string;
}

export interface InteractionExtendedAuditMeta {
  key: string; // e.g. "rule:<id>" or "drugInt:<id>"
  origin: 'local' | 'ai_external' | 'multi_source_verified';
  evidenceStatus?: InteractionEvidenceStatus;
  evidenceLevelAr?: string;
  possibleComplications?: string;
  canCombineGuidance?: string;
  monitoringAndDoseGuidance?: string;
  warningSigns?: string;
  linkedDrugIds?: string[];
  linkedDrugNames?: string[];
  sources: InteractionCitationSource[];
  addedAt: string;
  lastCheckedAt?: string;
  editHistory: InteractionEditLogItem[];
}

// Client-side synonym equivalence groups so local DB lookups match spelling variants & INN/USAN
const SYNONYM_GROUPS: string[][] = [
  ['paracetamol', 'acetaminophen', 'apap', 'باراسيتامول', 'اسيتامينوفين'],
  ['salbutamol', 'albuterol', 'سالبيوتامول'],
  ['adrenaline', 'epinephrine', 'ادرينالين', 'ابينفرين'],
  ['noradrenaline', 'norepinephrine'],
  ['frusemide', 'furosemide', 'فيوروسيميد', 'لازيكس'],
  ['lignocaine', 'lidocaine', 'ليدوكائين'],
  ['glibenclamide', 'glyburide', 'جليبنكلاميد'],
  ['pethidine', 'meperidine'],
  ['aspirin', 'acetylsalicylic acid', 'asa', 'اسبرين'],
  ['ciclosporin', 'cyclosporine'],
  ['rifampicin', 'rifampin'],
  ['amoxycillin', 'amoxicillin', 'اموكسيسيلين'],
  ['warfarin', 'وارفارين'],
  ['ibuprofen', 'ايبوبروفين', 'بروفين'],
  ['clopidogrel', 'كلوبيدوجريل'],
  ['omeprazole', 'اوميبرازول'],
  ['metformin', 'ميتفورمين'],
  ['atorvastatin', 'اتورفاستاتين'],
  ['clarithromycin', 'كلاريثروميسين'],
  ['fluconazole', 'فلوكونازول'],
  ['lisinopril', 'ليسينوبريل'],
  ['spironolactone', 'سبيرونولاكتون'],
];

const SYNONYM_LOOKUP = new Map<string, string[]>();
for (const group of SYNONYM_GROUPS) {
  const normalizedGroup = group.map((g) => normalizeText(g)).filter(Boolean);
  for (const term of normalizedGroup) {
    SYNONYM_LOOKUP.set(term, normalizedGroup);
  }
}

export function expandSubstanceAliases(raw: string): string[] {
  const clean = normalizeText(raw)
    .replace(/\b(hcl|hydrochloride|sodium|potassium|calcium|maleate|tartrate|mesylate|besylate|sulfate|fumarate|succinate|acetate|phosphate|nitrate|bp|usp)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const rawNorm = normalizeText(raw);
  const out = new Set<string>([rawNorm, clean].filter(Boolean));
  const hit = SYNONYM_LOOKUP.get(clean) || SYNONYM_LOOKUP.get(rawNorm);
  if (hit) {
    hit.forEach((h) => out.add(h));
  }
  return Array.from(out);
}

export function substancesOrAliasesMatch(rawA: string, rawB: string): boolean {
  const aList = expandSubstanceAliases(rawA);
  const bList = expandSubstanceAliases(rawB);
  for (const a of aList) {
    for (const b of bList) {
      if (!a || !b) continue;
      if (a === b) return true;
      if (a.length >= 4 && b.includes(a)) return true;
      if (b.length >= 4 && a.includes(b)) return true;
    }
  }
  return false;
}

function makeResearchCacheKey(substances: string[]): string {
  return substances
    .map((s) => {
      const aliases = expandSubstanceAliases(s);
      return aliases[0] || normalizeText(s);
    })
    .filter(Boolean)
    .sort()
    .join('|');
}

interface StoredCacheMap {
  [key: string]: {
    cachedAt: number;
    data: AiInteractionResearchResponse;
  };
}

export function getCachedInteractionResearch(
  substances: string[]
): AiInteractionResearchResponse | null {
  if (typeof window === 'undefined' || substances.length < 2) return null;
  try {
    const raw = window.localStorage.getItem(getScopedLocalStorageKey(AI_RESEARCH_CACHE_KEY));
    if (!raw) return null;
    const map = JSON.parse(raw) as StoredCacheMap;
    const key = makeResearchCacheKey(substances);
    const hit = map[key];
    if (!hit || Date.now() - hit.cachedAt > CACHE_TTL_MS) return null;
    return { ...hit.data, fromCache: true };
  } catch {
    return null;
  }
}

export function saveCachedInteractionResearch(
  substances: string[],
  data: AiInteractionResearchResponse
): void {
  if (typeof window === 'undefined' || substances.length < 2) return;
  try {
    const cacheKey = getScopedLocalStorageKey(AI_RESEARCH_CACHE_KEY);
    const raw = window.localStorage.getItem(cacheKey);
    const map: StoredCacheMap = raw ? (JSON.parse(raw) as StoredCacheMap) : {};
    const keys = Object.keys(map);
    if (keys.length >= MAX_LOCAL_CACHE_ENTRIES) {
      keys.sort((a, b) => (map[a]?.cachedAt || 0) - (map[b]?.cachedAt || 0));
      delete map[keys[0]];
    }
    const key = makeResearchCacheKey(substances);
    map[key] = { cachedAt: Date.now(), data };
    window.localStorage.setItem(cacheKey, JSON.stringify(map));
  } catch {
    // ignore storage quota limits
  }
}

export async function runExternalInteractionResearch(params: {
  substances: string[];
  forceRefresh?: boolean;
  signal?: AbortSignal;
}): Promise<AiInteractionResearchResponse> {
  const unique = Array.from(
    new Map(
      params.substances
        .map((s) => s.trim())
        .filter((s) => s.length >= 2)
        .map((s) => [normalizeText(s), s])
    ).values()
  ).slice(0, 8);

  if (unique.length < 2) {
    throw new Error('يرجى إدخال دواءين أو مادتين علميتين على الأقل قبل البحث.');
  }

  if (!params.forceRefresh) {
    const localHit = getCachedInteractionResearch(unique);
    if (localHit) return localHit;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error(
      'أنت غير متصل بالإنترنت حالياً؛ يستمر الفاحص في فحص التداخلات المحفوظة محلياً، ويتطلب البحث الخارجي بالذكاء الاصطناعي اتصالاً بالشبكة.'
    );
  }

  const res = await fetch('/api/interactions/research', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      substances: unique,
      forceRefresh: Boolean(params.forceRefresh),
    }),
  });

  const payload = (await res.json().catch(() => ({}))) as Partial<AiInteractionResearchResponse> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(payload.error || 'تعذر إتمام البحث العلمي الخارجي عن التداخلات.');
  }

  const result = payload as AiInteractionResearchResponse;
  if (result.aiUsed || (result.pairwiseInteractions && result.pairwiseInteractions.length > 0)) {
    saveCachedInteractionResearch(unique, result);
  }
  return result;
}

export async function loadInteractionAuditMetaMap(): Promise<
  Record<string, InteractionExtendedAuditMeta>
> {
  try {
    const data = await getSyncMeta<Record<string, InteractionExtendedAuditMeta>>(AUDIT_META_SYNC_KEY);
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

export async function saveInteractionAuditMeta(
  key: string,
  update: Omit<InteractionExtendedAuditMeta, 'key' | 'editHistory'> & {
    editEntry?: InteractionEditLogItem;
  }
): Promise<Record<string, InteractionExtendedAuditMeta>> {
  const current = await loadInteractionAuditMetaMap();
  const prev = current[key];
  const mergedSourcesMap = new Map<string, InteractionCitationSource>();
  for (const s of [...(prev?.sources || []), ...(update.sources || [])]) {
    if (s.url) mergedSourcesMap.set(s.url, s);
  }
  const nextHistory = update.editEntry
    ? [update.editEntry, ...(prev?.editHistory || [])].slice(0, 20)
    : prev?.editHistory || [];

  const nextMap: Record<string, InteractionExtendedAuditMeta> = {
    ...current,
    [key]: {
      key,
      origin: update.origin,
      evidenceStatus: update.evidenceStatus || prev?.evidenceStatus,
      evidenceLevelAr: update.evidenceLevelAr || prev?.evidenceLevelAr,
      possibleComplications: update.possibleComplications || prev?.possibleComplications,
      canCombineGuidance: update.canCombineGuidance || prev?.canCombineGuidance,
      monitoringAndDoseGuidance:
        update.monitoringAndDoseGuidance || prev?.monitoringAndDoseGuidance,
      warningSigns: update.warningSigns || prev?.warningSigns,
      linkedDrugIds: Array.from(
        new Set([...(prev?.linkedDrugIds || []), ...(update.linkedDrugIds || [])])
      ),
      linkedDrugNames: Array.from(
        new Set([...(prev?.linkedDrugNames || []), ...(update.linkedDrugNames || [])])
      ),
      sources: Array.from(mergedSourcesMap.values()),
      addedAt: prev?.addedAt || update.addedAt || new Date().toISOString(),
      lastCheckedAt: update.lastCheckedAt || new Date().toISOString(),
      editHistory: nextHistory,
    },
  };
  await setSyncMeta(AUDIT_META_SYNC_KEY, nextMap);
  return nextMap;
}

export function severityRankOrder(sev: ClinicalInteractionSeverity | string): number {
  if (sev === 'major') return 0;
  if (sev === 'moderate') return 1;
  if (sev === 'minor') return 2;
  return 3;
}

export type CatalogProviderId = 'gemini';

export type AiTaskComplexity = 'fast' | 'standard' | 'complex';
export type ModelTierSpeed = 'fast' | 'balanced' | 'complex';

export interface CuratedAiModelEntry {
  modelId: string;
  providerId: CatalogProviderId;
  providerNameAr: string;
  labelAr: string;
  family: string;
  tier: ModelTierSpeed;
  supportsVision: boolean;
  supportsJsonMode: boolean;
  isFreeTier: boolean;
  bestForAr: string;
  verificationStatus: 'verified_active' | 'discovered_live';
  priorityRank: number;
}

// Blocked paid-only and deprecated Gemini models
export const DEPRECATED_OR_BLOCKED_MODELS = new Set<string>([
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-4-argon',
  'gemini-3-pro-image',
  'gemini-nano-banana-2.1',
  'gemini-3.1-flash-lite-image',
  'gemini-omni-1.2-flash',
  'genie-4',
  'lyria-3-clip-preview',
  'lyria-3-pro-preview',
  'gemini-2.5-pro',
  'gemini-1.5-pro',
  'gemini-1.5-flash',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-2.0-flash-thinking',
]);

export const CURATED_AI_MODELS: readonly CuratedAiModelEntry[] = [
  {
    modelId: 'gemini-4-hydrogen',
    providerId: 'gemini',
    providerNameAr: 'Google Gemini (VITE_GEMINI_API_KEY)',
    labelAr: 'Gemini 4 Hydrogen — التحليل السريري والرؤية المتقدمة',
    family: 'Gemini 4',
    tier: 'complex',
    supportsVision: true,
    supportsJsonMode: true,
    isFreeTier: true,
    bestForAr: 'تحليل العبوات والملفات والبحث الدوائي الشامل والمهام المعقدة',
    verificationStatus: 'verified_active',
    priorityRank: 1,
  },
  {
    modelId: 'gemini-3.1-flash-lite',
    providerId: 'gemini',
    providerNameAr: 'Google Gemini (VITE_GEMINI_API_KEY)',
    labelAr: 'Gemini 3.1 Flash-Lite — الاستجابة السريعة والترجمة الفورية',
    family: 'Gemini 3.1',
    tier: 'fast',
    supportsVision: true,
    supportsJsonMode: true,
    isFreeTier: true,
    bestForAr: 'المهام السريعة والترجمة الطبية واستكمال الحقول والرد البديل',
    verificationStatus: 'verified_active',
    priorityRank: 2,
  },
];

export function isModelDeprecatedOrBlocked(modelId: string): boolean {
  const clean = (modelId || '').trim().toLowerCase();
  if (!clean) return false;
  if (DEPRECATED_OR_BLOCKED_MODELS.has(clean)) return true;
  if (
    clean.startsWith('gemini-1.5-') ||
    clean.startsWith('gemini-2.0-') ||
    clean.startsWith('gemini-2.5-pro')
  ) {
    return true;
  }
  return false;
}

export function findCuratedModel(modelId?: string | null): CuratedAiModelEntry | null {
  if (!modelId || modelId === 'auto') return null;
  const clean = modelId.trim();
  return CURATED_AI_MODELS.find((m) => m.modelId === clean) || null;
}

export function getAllowedModelSetForProvider(providerId: CatalogProviderId): Set<string> {
  return new Set(
    CURATED_AI_MODELS.filter((m) => m.providerId === providerId).map((m) => m.modelId)
  );
}

export function getModelsForTask(options: {
  providerId: CatalogProviderId;
  needsVision: boolean;
  taskComplexity: AiTaskComplexity;
  preferredModelId?: string | 'auto';
}): string[] {
  const entries = CURATED_AI_MODELS.filter(
    (m) =>
      m.providerId === options.providerId &&
      (!options.needsVision || m.supportsVision) &&
      !isModelDeprecatedOrBlocked(m.modelId)
  );

  const sorted = [...entries].sort((a, b) => {
    if (options.taskComplexity === 'fast') {
      const score = (t: ModelTierSpeed) => (t === 'fast' ? 0 : t === 'balanced' ? 1 : 2);
      const d = score(a.tier) - score(b.tier);
      if (d !== 0) return d;
    } else if (options.taskComplexity === 'complex') {
      const score = (t: ModelTierSpeed) => (t === 'complex' ? 0 : t === 'balanced' ? 1 : 2);
      const d = score(a.tier) - score(b.tier);
      if (d !== 0) return d;
    }
    return a.priorityRank - b.priorityRank;
  });

  const orderedIds = sorted.map((e) => e.modelId);

  if (options.preferredModelId && options.preferredModelId !== 'auto') {
    const chosen = options.preferredModelId.trim();
    const chosenEntry = findCuratedModel(chosen);
    if (
      chosenEntry &&
      chosenEntry.providerId === options.providerId &&
      (!options.needsVision || chosenEntry.supportsVision) &&
      !isModelDeprecatedOrBlocked(chosen)
    ) {
      return [chosen, ...orderedIds.filter((id) => id !== chosen)];
    }
  }

  return orderedIds;
}

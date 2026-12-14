import { ThinkingLevel } from '@google/genai';

export type CatalogProviderId = 'gemini';

export type AiTaskComplexity = 'fast' | 'standard' | 'complex';
export type ModelTierSpeed = 'fast' | 'balanced' | 'complex';

/**
 * Single centralized Gemini model configuration for the entire backend.
 * Update CENTRAL_GEMINI_PRIMARY_MODEL here to switch all endpoints & engines together.
 */
export const CENTRAL_GEMINI_PRIMARY_MODEL = 'gemini-3.5-flash-lite' as const;
export const CENTRAL_GEMINI_FALLBACK_MODEL = 'gemini-3.1-flash-lite' as const;
export const CENTRAL_GEMINI_ACTIVE_MODELS = [
  CENTRAL_GEMINI_PRIMARY_MODEL,
  CENTRAL_GEMINI_FALLBACK_MODEL,
] as const;

export const GEMINI_API_KEY_ENV_LABEL = 'GEMINI_API_KEY' as const;

export const GEMINI_HTTP_OPTIONS = {
  headers: { 'User-Agent': 'aistudio-build' },
} as const;

export function getCentralThinkingLevel(
  _modelId?: string,
  complexity: AiTaskComplexity = 'standard'
): ThinkingLevel {
  return complexity === 'complex' ? ThinkingLevel.LOW : ThinkingLevel.MINIMAL;
}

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

// Blocked paid-only and deprecated/retired Gemini models (never allowlisted)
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
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-1.5-pro',
  'gemini-1.5-flash',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-2.0-flash-thinking',
]);

export const CURATED_AI_MODELS: readonly CuratedAiModelEntry[] = [
  {
    modelId: CENTRAL_GEMINI_PRIMARY_MODEL,
    providerId: 'gemini',
    providerNameAr: 'Google Gemini (خادم التطبيق الآمن)',
    labelAr: 'Gemini 3.5 Flash-Lite — النموذج الأساسي المعتمد (Vision + تحليل سريري)',
    family: 'Gemini 3.5',
    tier: 'balanced',
    supportsVision: true,
    supportsJsonMode: true,
    isFreeTier: true,
    bestForAr: 'تحليل صور العبوات والملفات والبحث الدوائي السريري والترجمة الطبية',
    verificationStatus: 'verified_active',
    priorityRank: 1,
  },
  {
    modelId: CENTRAL_GEMINI_FALLBACK_MODEL,
    providerId: 'gemini',
    providerNameAr: 'Google Gemini (خادم التطبيق الآمن)',
    labelAr: 'Gemini 3.1 Flash-Lite — نموذج بديل سريع للخطة المجانية',
    family: 'Gemini 3.1',
    tier: 'fast',
    supportsVision: true,
    supportsJsonMode: true,
    isFreeTier: true,
    bestForAr: 'الاستجابة السريعة والنسخ الاحتياطي التلقائي عند ضغط الطلبات',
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
    clean.startsWith('gemini-2.5-')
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

  // Always prioritize verified primary model (gemini-3.5-flash-lite) first
  const sorted = [...entries].sort((a, b) => a.priorityRank - b.priorityRank);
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

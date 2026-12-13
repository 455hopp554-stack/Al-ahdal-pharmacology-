import { GoogleGenAI } from '@google/genai';
import {
  CURATED_AI_MODELS,
  discoverCloudflareActiveModels,
  discoverGroqActiveModels,
  findCuratedModel,
  getAllowedModelSetForProvider,
  getModelsForTask,
  isModelDeprecatedOrBlocked,
  isOpenRouterFreeModelId,
  registerDiscoveredFreeModel,
  type AiTaskComplexity,
  type CatalogProviderId,
} from './aiModelCatalog.ts';

export type { AiTaskComplexity } from './aiModelCatalog.ts';

export type FreeProviderId =
  | 'gemini'
  | 'openai'
  | 'groq'
  | 'openrouter'
  | 'cloudflare'
  | 'cerebras'
  | 'huggingface';

export type AiEnginePreference = 'auto' | 'gemini' | 'chatgpt' | 'combined';

export type ProviderHealthStatus =
  | 'ready'
  | 'rate_limited'
  | 'quota_exhausted'
  | 'not_configured'
  | 'auth_error'
  | 'error';

export type RoutingStrategy =
  | 'auto'
  | 'gemini_first'
  | 'openai_first'
  | 'groq_first'
  | 'openrouter_first'
  | 'cloudflare_first';

export interface AiModelCatalogItem {
  modelId: string;
  providerId: FreeProviderId;
  providerNameAr: string;
  labelAr: string;
  family: string;
  tier: 'fast' | 'balanced' | 'complex';
  supportsVision: boolean;
  isFreeTier: boolean;
  configured: boolean;
  status: ProviderHealthStatus;
  lastLatencyMs: number | null;
  bestForAr: string;
  verificationStatus: 'verified_active' | 'discovered_live';
}

export interface ProviderQuotaInfo {
  scope: 'free_tier' | 'daily_exhausted' | 'per_minute' | 'api_credits' | 'unknown';
  remainingRequests: string | null;
  limitRequests: string | null;
  remainingTokens: string | null;
  limitTokens: string | null;
  resetAt: string | null;
  noteAr: string;
}

export interface ProviderStatusSummary {
  id: FreeProviderId;
  nameAr: string;
  nameEn: string;
  envVarName: string;
  configured: boolean;
  status: ProviderHealthStatus;
  activeModel: string;
  visionModel: string | null;
  fallbackModels: string[];
  supportsVision: boolean;
  supportsSearchGrounding: boolean;
  isFreeTier: boolean;
  billingTierAr: string;
  freeTierBadge: string;
  cooldownRemainingSeconds: number;
  quota: ProviderQuotaInfo;
  lastLatencyMs: number | null;
  lastCheckedAt: string | null;
  lastUsedAt: string | null;
  successCount: number;
  failoverCount: number;
  lastError: string;
}

export interface AiExecutionTraceItem {
  providerId: FreeProviderId;
  providerName: string;
  modelId: string;
  outcome: 'success' | 'failed' | 'skipped';
  reason?: string;
  latencyMs?: number;
}

export interface AiEngineRunSummary {
  providerId: FreeProviderId;
  providerName: string;
  modelId: string;
  latencyMs: number;
  isFreeTier: boolean;
}

export interface AiExecutionMeta {
  providerId: FreeProviderId;
  providerName: string;
  modelId: string;
  latencyMs: number;
  isFreeTier: boolean;
  estimatedSpendSar: number | null;
  spendLimitSar: 0;
  failoverOccurred: boolean;
  failoverNoteAr?: string;
  enginePreferenceUsed?: AiEnginePreference;
  taskComplexity?: AiTaskComplexity;
  enginesUsed?: AiEngineRunSummary[];
  combinedComparisonNoteAr?: string;
  evidenceVerificationNoteAr?: string;
  attempts: AiExecutionTraceItem[];
}

export interface FreeAiRouterSnapshot {
  spendLimitSar: 0;
  estimatedSpendSar: 0;
  paidProvidersBlocked: boolean;
  blockedPaidAttempts: number;
  routingStrategy: RoutingStrategy;
  preferredProvider: FreeProviderId | 'auto';
  preferredModelId: string | 'auto';
  defaultEnginePreference: AiEnginePreference;
  openRouterFreeCatalogCount: number;
  modelsCatalog: AiModelCatalogItem[];
  anyProviderConfigured: boolean;
  activePrimaryProvider: FreeProviderId | null;
  providers: ProviderStatusSummary[];
  updatedAt: string;
}

export const SPEND_LIMIT_SAR = 0 as const;

export const EVIDENCE_VERIFICATION_NOTE_AR =
  'تنبيه التحقق الطبي: اتفاق محركين أو أكثر في الصياغة لا يُعدّ تأكيداً سريرياً مستقلاً ما لم تدعمه مصادر طبية موثقة (OpenFDA / DailyMed / RxNorm / PubMed / SFDA).';

export const OPENAI_TEXT_MODELS = ['gpt-4.1-nano', 'gpt-4o-mini', 'gpt-4.1-mini'] as const;
export const OPENAI_VISION_MODELS = ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4.1-nano'] as const;
export const OPENAI_ALLOWED_MODELS = new Set<string>([
  ...OPENAI_TEXT_MODELS,
  ...OPENAI_VISION_MODELS,
]);

export const FREE_GEMINI_MODELS = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;

// Explicitly forbidden paid-only Gemini models & deprecated models
const FORBIDDEN_PAID_GEMINI_MODELS = new Set([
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

const FREE_GROQ_VISION_MODELS = [
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'qwen/qwen3.8-27b',
] as const;

const FREE_GROQ_TEXT_MODELS = [
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'qwen/qwen3.8-27b',
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
] as const;

const FREE_OPENROUTER_FALLBACK_VISION = [
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free',
  'nvidia/nemotron-3.5-super-vl:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  'openrouter/free',
] as const;

const FREE_OPENROUTER_FALLBACK_TEXT = [
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'nvidia/nemotron-3.5-lightning:free',
  'liquid/lfm-3-1.7b:free',
  'openrouter/free',
] as const;

const FREE_CLOUDFLARE_VISION_MODELS = [
  '@cf/meta/llama-4-scout-17b-16e-instruct',
  '@cf/qwen/qwen3.8-27b',
] as const;

const FREE_CLOUDFLARE_TEXT_MODELS = [
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  '@cf/qwen/qwen3.8-27b',
  '@cf/deepseek-ai/deepseek-v4.1-flash-1017',
  '@cf/deepseek-ai/deepseek-v4-pro-0813',
  '@cf/deepseek-ai/deepseek-r1-distill-qwen-32b',
  '@cf/meta/llama-3.1-8b-instruct-fp8',
] as const;

const FREE_CEREBRAS_TEXT_MODELS = ['llama-3.3-70b', 'qwen-3-32b', 'llama3.1-8b'] as const;

const FREE_HF_VISION_MODELS = [
  'Qwen/Qwen2.5-VL-7B-Instruct',
  'meta-llama/Llama-3.2-11B-Vision-Instruct',
] as const;

const FREE_HF_TEXT_MODELS = [
  'Qwen/Qwen2.5-72B-Instruct',
  'meta-llama/Llama-3.3-70B-Instruct',
] as const;

interface InternalProviderState {
  id: FreeProviderId;
  nameAr: string;
  nameEn: string;
  envVarName: string;
  activeModel: string;
  visionModel: string | null;
  fallbackModels: string[];
  supportsVision: boolean;
  supportsSearchGrounding: boolean;
  isFreeTier: boolean;
  billingTierAr: string;
  freeTierBadge: string;
  status: ProviderHealthStatus;
  cooldownUntil: number;
  quota: ProviderQuotaInfo;
  lastLatencyMs: number | null;
  lastCheckedAt: string | null;
  lastUsedAt: string | null;
  successCount: number;
  failoverCount: number;
  lastError: string;
}

const providerStates: Record<FreeProviderId, InternalProviderState> = {
  gemini: {
    id: 'gemini',
    nameAr: 'Google Gemini (الخطة المجانية)',
    nameEn: 'Google Gemini Free Tier',
    envVarName: 'GEMINI_API_KEY',
    activeModel: FREE_GEMINI_MODELS[0],
    visionModel: FREE_GEMINI_MODELS[0],
    fallbackModels: [...FREE_GEMINI_MODELS],
    supportsVision: true,
    supportsSearchGrounding: true,
    isFreeTier: true,
    billingTierAr: 'مجاني 100% ضمن حصة Google AI Studio المجانية',
    freeTierBadge: 'مجاني 100% · الحد الأقصى 0 ريال',
    status: 'ready',
    cooldownUntil: 0,
    quota: {
      scope: 'free_tier',
      remainingRequests: null,
      limitRequests: null,
      remainingTokens: null,
      limitTokens: null,
      resetAt: null,
      noteAr: 'الخطة المجانية من Google AI Studio (الحد اليومي والدقيقي يُدار تلقائياً)',
    },
    lastLatencyMs: null,
    lastCheckedAt: null,
    lastUsedAt: null,
    successCount: 0,
    failoverCount: 0,
    lastError: '',
  },
  openai: {
    id: 'openai',
    nameAr: 'ChatGPT (OpenAI API)',
    nameEn: 'OpenAI ChatGPT API',
    envVarName: 'OPENAI_API_KEY',
    activeModel: OPENAI_TEXT_MODELS[0],
    visionModel: OPENAI_VISION_MODELS[0],
    fallbackModels: [...OPENAI_TEXT_MODELS],
    supportsVision: true,
    supportsSearchGrounding: false,
    isFreeTier: false,
    billingTierAr:
      'منصة OpenAI API (تستخدم الأرصدة الترحيبية/المجانية المؤهلة إن وُجدت بحسابك أو رصيد الدفع حسب الاستخدام — منفصلة عن اشتراك ChatGPT المجاني/Plus)',
    freeTierBadge: 'OpenAI API · رصيد تجريبي/مدفوع',
    status: 'ready',
    cooldownUntil: 0,
    quota: {
      scope: 'api_credits',
      remainingRequests: null,
      limitRequests: null,
      remainingTokens: null,
      limitTokens: null,
      resetAt: null,
      noteAr:
        'يستخدم نماذج OpenAI الاقتصادية (gpt-4.1-nano / gpt-4o-mini). يتطلب مفتاح OPENAI_API_KEY في الخادم ورصيد API متاحاً، ومع عدم توفره ينتقل النظام تلقائياً لـ Gemini.',
    },
    lastLatencyMs: null,
    lastCheckedAt: null,
    lastUsedAt: null,
    successCount: 0,
    failoverCount: 0,
    lastError: '',
  },
  groq: {
    id: 'groq',
    nameAr: 'Groq Cloud (الخطة المجانية)',
    nameEn: 'Groq Free Tier',
    envVarName: 'GROQ_API_KEY',
    activeModel: FREE_GROQ_TEXT_MODELS[0],
    visionModel: FREE_GROQ_VISION_MODELS[0],
    fallbackModels: [...FREE_GROQ_TEXT_MODELS, ...FREE_GROQ_VISION_MODELS],
    supportsVision: true,
    supportsSearchGrounding: false,
    isFreeTier: true,
    billingTierAr: 'مجاني 100% ضمن خطة Groq المجانية',
    freeTierBadge: 'مجاني 100% · الحد الأقصى 0 ريال',
    status: 'ready',
    cooldownUntil: 0,
    quota: {
      scope: 'free_tier',
      remainingRequests: null,
      limitRequests: null,
      remainingTokens: null,
      limitTokens: null,
      resetAt: null,
      noteAr: 'خطة Groq المجانية (دعم الرؤية والنصوص بسرعة فائقة دون بطاقة بنكية)',
    },
    lastLatencyMs: null,
    lastCheckedAt: null,
    lastUsedAt: null,
    successCount: 0,
    failoverCount: 0,
    lastError: '',
  },
  openrouter: {
    id: 'openrouter',
    nameAr: 'OpenRouter (نماذج :free و openrouter/free)',
    nameEn: 'OpenRouter Free Models (:free & openrouter/free)',
    envVarName: 'OPENROUTER_API_KEY',
    activeModel: FREE_OPENROUTER_FALLBACK_TEXT[0],
    visionModel: FREE_OPENROUTER_FALLBACK_VISION[0],
    fallbackModels: [...FREE_OPENROUTER_FALLBACK_TEXT],
    supportsVision: true,
    supportsSearchGrounding: false,
    isFreeTier: true,
    billingTierAr: 'مجاني 100% (نماذج :free و openrouter/free بسعر 0$ فقط)',
    freeTierBadge: 'مجاني 100% · الحد الأقصى 0 ريال',
    status: 'ready',
    cooldownUntil: 0,
    quota: {
      scope: 'free_tier',
      remainingRequests: null,
      limitRequests: null,
      remainingTokens: null,
      limitTokens: null,
      resetAt: null,
      noteAr:
        'يدعم Gemma 4 وNemotron وLFM المجانية بالإضافة إلى التوجيه التلقائي openrouter/free بسعر 0$ فقط مع حظر أي نموذج مدفوع.',
    },
    lastLatencyMs: null,
    lastCheckedAt: null,
    lastUsedAt: null,
    successCount: 0,
    failoverCount: 0,
    lastError: '',
  },
  cloudflare: {
    id: 'cloudflare',
    nameAr: 'Cloudflare Workers AI (Llama / Qwen / DeepSeek)',
    nameEn: 'Cloudflare Workers AI',
    envVarName: 'CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN',
    activeModel: FREE_CLOUDFLARE_TEXT_MODELS[0],
    visionModel: FREE_CLOUDFLARE_VISION_MODELS[0],
    fallbackModels: [...FREE_CLOUDFLARE_TEXT_MODELS, ...FREE_CLOUDFLARE_VISION_MODELS],
    supportsVision: true,
    supportsSearchGrounding: false,
    isFreeTier: true,
    billingTierAr:
      'مجاني حتى 10,000 Neurons يومياً على خطة Workers Free (ملاحظة: الخطط المدفوعة تحاسب على الاستهلاك الزائد)',
    freeTierBadge: 'مجاني · 10,000 Neurons/يوم',
    status: 'ready',
    cooldownUntil: 0,
    quota: {
      scope: 'free_tier',
      remainingRequests: null,
      limitRequests: '10,000 Neurons/day',
      remainingTokens: null,
      limitTokens: null,
      resetAt: null,
      noteAr:
        'يضم نماذج Llama 3.3 وLlama 4 Scout وQwen 3.8 وDeepSeek V4. يتطلب CLOUDFLARE_ACCOUNT_ID وCLOUDFLARE_API_TOKEN في الخادم.',
    },
    lastLatencyMs: null,
    lastCheckedAt: null,
    lastUsedAt: null,
    successCount: 0,
    failoverCount: 0,
    lastError: '',
  },
  cerebras: {
    id: 'cerebras',
    nameAr: 'Cerebras Cloud (الخطة المجانية)',
    nameEn: 'Cerebras Free Tier',
    envVarName: 'CEREBRAS_API_KEY',
    activeModel: FREE_CEREBRAS_TEXT_MODELS[0],
    visionModel: null,
    fallbackModels: [...FREE_CEREBRAS_TEXT_MODELS],
    supportsVision: false,
    supportsSearchGrounding: false,
    isFreeTier: true,
    billingTierAr: 'مجاني 100% ضمن خطة Cerebras المجانية',
    freeTierBadge: 'مجاني 100% · الحد الأقصى 0 ريال',
    status: 'ready',
    cooldownUntil: 0,
    quota: {
      scope: 'free_tier',
      remainingRequests: null,
      limitRequests: null,
      remainingTokens: null,
      limitTokens: null,
      resetAt: null,
      noteAr: 'خطة Cerebras المجانية للتحليل السريري والترجمة الدوائية دون بطاقة',
    },
    lastLatencyMs: null,
    lastCheckedAt: null,
    lastUsedAt: null,
    successCount: 0,
    failoverCount: 0,
    lastError: '',
  },
  huggingface: {
    id: 'huggingface',
    nameAr: 'Hugging Face Router (الخطة المجانية)',
    nameEn: 'Hugging Face Free Tier',
    envVarName: 'HUGGINGFACE_API_KEY',
    activeModel: FREE_HF_TEXT_MODELS[0],
    visionModel: FREE_HF_VISION_MODELS[0],
    fallbackModels: [...FREE_HF_TEXT_MODELS, ...FREE_HF_VISION_MODELS],
    supportsVision: true,
    supportsSearchGrounding: false,
    isFreeTier: true,
    billingTierAr: 'مجاني 100% عبر حصة Hugging Face Inference المجانية',
    freeTierBadge: 'مجاني 100% · الحد الأقصى 0 ريال',
    status: 'ready',
    cooldownUntil: 0,
    quota: {
      scope: 'free_tier',
      remainingRequests: null,
      limitRequests: null,
      remainingTokens: null,
      limitTokens: null,
      resetAt: null,
      noteAr: 'حصة الاستدلال المجانية عبر Hugging Face Inference Router',
    },
    lastLatencyMs: null,
    lastCheckedAt: null,
    lastUsedAt: null,
    successCount: 0,
    failoverCount: 0,
    lastError: '',
  },
};

let routingStrategy: RoutingStrategy = 'auto';
let preferredProvider: FreeProviderId | 'auto' = 'auto';
let preferredModelId: string | 'auto' = 'auto';
let defaultEnginePreference: AiEnginePreference = 'auto';
let blockedPaidAttempts = 0;
let lastGroqDiscoveryAt = 0;
let lastCloudflareDiscoveryAt = 0;
let cachedGroqDiscoveredModels: string[] = [];
let cachedCloudflareDiscoveredModels: string[] = [];

interface OpenRouterFreeCatalog {
  fetchedAt: number;
  allFreeIds: Set<string>;
  visionModels: string[];
  textModels: string[];
}

let openRouterCatalogCache: OpenRouterFreeCatalog | null = null;
const OPENROUTER_CATALOG_TTL_MS = 15 * 60 * 1000;

export function sanitizeSecretError(rawMessage: string): string {
  return rawMessage
    .replace(/key=[^&\s"']+/gi, 'key=[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/AIza[0-9A-Za-z_-]{16,}/g, '[REDACTED]')
    .replace(/gsk_[0-9A-Za-z_-]{12,}/g, '[REDACTED]')
    .replace(/sk-or-[0-9A-Za-z_-]{12,}/g, '[REDACTED]')
    .replace(/csk-[0-9A-Za-z_-]{12,}/g, '[REDACTED]')
    .replace(/hf_[0-9A-Za-z_-]{12,}/g, '[REDACTED]')
    .replace(/sk-[0-9A-Za-z_-]{16,}/g, '[REDACTED]')
    .slice(0, 1000);
}

export function getCloudflareAccountId(): string {
  const placeholderSet = new Set(['MY_CLOUDFLARE_ACCOUNT_ID', 'YOUR_ACCOUNT_ID']);
  const raw = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  if (!raw || placeholderSet.has(raw)) return '';
  return raw;
}

export function getProviderApiKey(providerId: FreeProviderId): string {
  const placeholderSet = new Set([
    'MY_GEMINI_API_KEY',
    'MY_OPENAI_API_KEY',
    'MY_GROQ_API_KEY',
    'MY_OPENROUTER_API_KEY',
    'MY_CLOUDFLARE_API_TOKEN',
    'MY_CEREBRAS_API_KEY',
    'MY_HUGGINGFACE_API_KEY',
  ]);
  let raw = '';
  switch (providerId) {
    case 'gemini':
      raw = process.env.GEMINI_API_KEY || '';
      break;
    case 'openai':
      raw = process.env.OPENAI_API_KEY || '';
      break;
    case 'groq':
      raw = process.env.GROQ_API_KEY || '';
      break;
    case 'openrouter':
      raw = process.env.OPENROUTER_API_KEY || '';
      break;
    case 'cloudflare':
      raw = process.env.CLOUDFLARE_API_TOKEN || process.env.CLOUDFLARE_API_KEY || '';
      break;
    case 'cerebras':
      raw = process.env.CEREBRAS_API_KEY || '';
      break;
    case 'huggingface':
      raw = process.env.HUGGINGFACE_API_KEY || process.env.HF_TOKEN || '';
      break;
  }
  const clean = raw.trim();
  if (!clean || placeholderSet.has(clean)) return '';
  return clean;
}

export function isProviderConfigured(providerId: FreeProviderId): boolean {
  if (providerId === 'cloudflare') {
    return Boolean(getCloudflareAccountId() && getProviderApiKey('cloudflare'));
  }
  return Boolean(getProviderApiKey(providerId));
}

export function getGeminiFreeClient(): GoogleGenAI | null {
  const apiKey = getProviderApiKey('gemini');
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// Strict Model Allowlist & Free-Tier Guard: blocks deprecated/unapproved paid models while allowing curated & verified active models
export function assertZeroSpendAllowed(providerId: FreeProviderId | string, modelId: string): void {
  if (SPEND_LIMIT_SAR !== 0) {
    blockedPaidAttempts++;
    throw new Error('PAID_MODEL_BLOCKED: Spend limit must strictly remain 0 SAR.');
  }
  if (providerId === 'anthropic' || providerId === 'cohere-paid') {
    blockedPaidAttempts++;
    throw new Error(`PAID_PROVIDER_BLOCKED: Paid provider "${providerId}" is disabled.`);
  }
  if (isModelDeprecatedOrBlocked(modelId)) {
    blockedPaidAttempts++;
    throw new Error(`DEPRECATED_OR_PAID_MODEL_BLOCKED: Model "${modelId}" is disabled.`);
  }
  if (providerId === 'openai') {
    if (!isProviderConfigured('openai')) {
      throw new Error('OPENAI_NOT_CONFIGURED: OPENAI_API_KEY is not set on server.');
    }
    if (!OPENAI_ALLOWED_MODELS.has(modelId)) {
      blockedPaidAttempts++;
      throw new Error(
        `PAID_MODEL_BLOCKED: OpenAI model "${modelId}" is outside the entry-tier allowlist (gpt-4.1-nano / gpt-4o-mini / gpt-4.1-mini).`
      );
    }
    return;
  }
  if (providerId === 'gemini') {
    if (
      FORBIDDEN_PAID_GEMINI_MODELS.has(modelId) ||
      !(FREE_GEMINI_MODELS as readonly string[]).includes(modelId)
    ) {
      blockedPaidAttempts++;
      throw new Error(`PAID_MODEL_BLOCKED: Gemini model "${modelId}" is not on the free-tier allowlist.`);
    }
    return;
  }
  if (providerId === 'openrouter') {
    if (!isOpenRouterFreeModelId(modelId)) {
      blockedPaidAttempts++;
      throw new Error(`PAID_MODEL_BLOCKED: OpenRouter model "${modelId}" is not a ":free" or "openrouter/free" model.`);
    }
    if (openRouterCatalogCache && openRouterCatalogCache.allFreeIds.size > 0) {
      if (!openRouterCatalogCache.allFreeIds.has(modelId)) {
        const knownFree =
          modelId === 'openrouter/free' ||
          (FREE_OPENROUTER_FALLBACK_TEXT as readonly string[]).includes(modelId) ||
          (FREE_OPENROUTER_FALLBACK_VISION as readonly string[]).includes(modelId) ||
          getAllowedModelSetForProvider('openrouter').has(modelId);
        if (!knownFree) {
          blockedPaidAttempts++;
          throw new Error(`PAID_MODEL_BLOCKED: OpenRouter model "${modelId}" is not verified free ($0).`);
        }
      }
    }
    return;
  }
  if (providerId === 'groq') {
    const allowed = new Set<string>([
      ...FREE_GROQ_TEXT_MODELS,
      ...FREE_GROQ_VISION_MODELS,
      ...getAllowedModelSetForProvider('groq'),
    ]);
    if (!allowed.has(modelId)) {
      blockedPaidAttempts++;
      throw new Error(`PAID_MODEL_BLOCKED: Groq model "${modelId}" is not on the free-tier allowlist.`);
    }
    return;
  }
  if (providerId === 'cloudflare') {
    const allowed = new Set<string>([
      ...FREE_CLOUDFLARE_TEXT_MODELS,
      ...FREE_CLOUDFLARE_VISION_MODELS,
      ...getAllowedModelSetForProvider('cloudflare'),
    ]);
    if (!allowed.has(modelId)) {
      blockedPaidAttempts++;
      throw new Error(`PAID_MODEL_BLOCKED: Cloudflare model "${modelId}" is not on the Workers AI allowlist.`);
    }
    return;
  }
  if (providerId === 'cerebras') {
    const allowed = new Set<string>([...FREE_CEREBRAS_TEXT_MODELS]);
    if (!allowed.has(modelId)) {
      blockedPaidAttempts++;
      throw new Error(`PAID_MODEL_BLOCKED: Cerebras model "${modelId}" is not on the free-tier allowlist.`);
    }
    return;
  }
  if (providerId === 'huggingface') {
    const allowed = new Set<string>([...FREE_HF_TEXT_MODELS, ...FREE_HF_VISION_MODELS]);
    if (!allowed.has(modelId)) {
      blockedPaidAttempts++;
      throw new Error(`PAID_MODEL_BLOCKED: Hugging Face model "${modelId}" is not on the free-tier allowlist.`);
    }
    return;
  }
  blockedPaidAttempts++;
  throw new Error(`PAID_PROVIDER_BLOCKED: Unknown provider "${providerId}" rejected by zero-spend guard.`);
}

export async function refreshOpenRouterFreeCatalog(force = false): Promise<OpenRouterFreeCatalog> {
  if (
    !force &&
    openRouterCatalogCache &&
    Date.now() - openRouterCatalogCache.fetchedAt < OPENROUTER_CATALOG_TTL_MS
  ) {
    return openRouterCatalogCache;
  }

  try {
    const res = await fetch('https://openrouter.ai/api/v1/models', {
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      data?: Array<{
        id?: string;
        pricing?: { prompt?: string; completion?: string; image?: string };
        architecture?: { input_modalities?: string[] };
      }>;
    };

    const freeItems = (json.data || []).filter((m) => {
      const id = String(m.id || '').trim();
      if (!isOpenRouterFreeModelId(id)) return false;
      const promptPrice = Number(m.pricing?.prompt ?? 0);
      const compPrice = Number(m.pricing?.completion ?? 0);
      const imgPrice = Number(m.pricing?.image ?? 0);
      return promptPrice === 0 && compPrice === 0 && imgPrice === 0;
    });

    const rankModel = (id: string): number => {
      const lower = id.toLowerCase();
      if (lower.includes('gemma-4-31b')) return 100;
      if (lower.includes('gemma-4-26b')) return 96;
      if (lower === 'openrouter/free') return 94;
      if (lower.includes('nemotron-3-ultra')) return 92;
      if (lower.includes('llama-3.3-70b')) return 90;
      if (lower.includes('nemotron-3.5-super-vl')) return 88;
      if (lower.includes('nemotron-3.5-lightning')) return 86;
      if (lower.includes('nemotron-3-nano-omni')) return 84;
      if (lower.includes('deepseek')) return 82;
      if (lower.includes('qwen')) return 80;
      if (lower.includes('lfm')) return 76;
      return 50;
    };

    for (const m of freeItems) {
      const id = String(m.id || '').trim();
      if (/gemma|nemotron|lfm|llama|qwen|deepseek|openrouter\/free/i.test(id)) {
        registerDiscoveredFreeModel({
          providerId: 'openrouter',
          modelId: id,
          supportsVision: (m.architecture?.input_modalities || []).includes('image'),
          family: /gemma/i.test(id)
            ? 'Gemma'
            : /nemotron/i.test(id)
              ? 'Nemotron'
              : /lfm/i.test(id)
                ? 'LFM'
                : /openrouter\/free/i.test(id)
                  ? 'Auto Router'
                  : 'OpenRouter Free',
        });
      }
    }

    const allFreeIds = new Set(freeItems.map((m) => String(m.id)));
    allFreeIds.add('openrouter/free');
    const visionModels = freeItems
      .filter((m) => (m.architecture?.input_modalities || []).includes('image'))
      .map((m) => String(m.id))
      .sort((a, b) => rankModel(b) - rankModel(a));
    const textModels = freeItems
      .filter((m) => !/image-gen|diffusion/i.test(String(m.id)))
      .map((m) => String(m.id))
      .sort((a, b) => rankModel(b) - rankModel(a));

    openRouterCatalogCache = {
      fetchedAt: Date.now(),
      allFreeIds,
      visionModels:
        visionModels.length > 0 ? visionModels : [...FREE_OPENROUTER_FALLBACK_VISION],
      textModels: textModels.length > 0 ? textModels : [...FREE_OPENROUTER_FALLBACK_TEXT],
    };

    if (openRouterCatalogCache.textModels[0]) {
      providerStates.openrouter.activeModel = openRouterCatalogCache.textModels[0];
    }
    if (openRouterCatalogCache.visionModels[0]) {
      providerStates.openrouter.visionModel = openRouterCatalogCache.visionModels[0];
    }
    providerStates.openrouter.fallbackModels = openRouterCatalogCache.textModels.slice(0, 8);
    return openRouterCatalogCache;
  } catch {
    const fallback: OpenRouterFreeCatalog = openRouterCatalogCache || {
      fetchedAt: Date.now() - OPENROUTER_CATALOG_TTL_MS + 60_000,
      allFreeIds: new Set([...FREE_OPENROUTER_FALLBACK_VISION, ...FREE_OPENROUTER_FALLBACK_TEXT]),
      visionModels: [...FREE_OPENROUTER_FALLBACK_VISION],
      textModels: [...FREE_OPENROUTER_FALLBACK_TEXT],
    };
    openRouterCatalogCache = fallback;
    return fallback;
  }
}

export async function refreshOpenRouterKeyQuota(): Promise<void> {
  const key = getProviderApiKey('openrouter');
  if (!key) return;
  try {
    const res = await fetch('https://openrouter.ai/api/v1/key', {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return;
    const json = (await res.json()) as {
      data?: {
        is_free_tier?: boolean;
        limit?: number | null;
        limit_remaining?: number | null;
        usage?: number;
        usage_daily?: number;
      };
    };
    const d = json.data;
    if (!d) return;
    const st = providerStates.openrouter;
    st.quota = {
      scope: 'free_tier',
      remainingRequests:
        d.limit_remaining !== null && d.limit_remaining !== undefined
          ? String(d.limit_remaining)
          : st.quota.remainingRequests,
      limitRequests:
        d.limit !== null && d.limit !== undefined ? String(d.limit) : st.quota.limitRequests,
      remainingTokens: st.quota.remainingTokens,
      limitTokens: st.quota.limitTokens,
      resetAt: st.quota.resetAt,
      noteAr:
        d.is_free_tier === false
          ? 'تم فرض استخدام نماذج :free المجانية فقط (حد الإنفاق 0 ريال)'
          : `خطة OpenRouter المجانية نشطة${typeof d.usage_daily === 'number' ? ` · استخدام اليوم: ${d.usage_daily}` : ''}`,
    };
  } catch {
    // ignore optional key lookup failure
  }
}

function updateRateLimitHeaders(providerId: FreeProviderId, headers: Headers): void {
  const st = providerStates[providerId];
  const remReq =
    headers.get('x-ratelimit-remaining-requests') ||
    headers.get('x-ratelimit-remaining-requests-day') ||
    headers.get('x-ratelimit-remaining');
  const limReq =
    headers.get('x-ratelimit-limit-requests') ||
    headers.get('x-ratelimit-limit-requests-day') ||
    headers.get('x-ratelimit-limit');
  const remTok =
    headers.get('x-ratelimit-remaining-tokens') ||
    headers.get('x-ratelimit-remaining-tokens-minute');
  const limTok =
    headers.get('x-ratelimit-limit-tokens') ||
    headers.get('x-ratelimit-limit-tokens-minute');
  const resetReq =
    headers.get('x-ratelimit-reset-requests') ||
    headers.get('x-ratelimit-reset-tokens') ||
    headers.get('x-ratelimit-reset') ||
    headers.get('retry-after');

  if (remReq || limReq || remTok || limTok || resetReq) {
    st.quota = {
      ...st.quota,
      remainingRequests: remReq ?? st.quota.remainingRequests,
      limitRequests: limReq ?? st.quota.limitRequests,
      remainingTokens: remTok ?? st.quota.remainingTokens,
      limitTokens: limTok ?? st.quota.limitTokens,
      resetAt: resetReq ?? st.quota.resetAt,
      noteAr:
        providerId === 'openai' && (remReq || remTok)
          ? `OpenAI API نشط${remReq ? ` · الطلبات المتبقية بالدقيقة: ${remReq}${limReq ? `/${limReq}` : ''}` : ''}${remTok ? ` · التوكنز المتبقية: ${remTok}` : ''}`
          : st.quota.noteAr,
    };
  }
}

export function extractGeminiErrorDetails(rawMessage: string): {
  httpCode: number | null;
  apiStatus: string;
  quotaMetric: string;
  quotaId: string;
  quotaLimit: string;
  retryAfterSeconds: number | null;
  quotaScope: 'daily_exhausted' | 'per_minute' | 'unknown';
  sanitizedReason: string;
} {
  const sanitizedReason = sanitizeSecretError(rawMessage).slice(0, 2000);
  let httpCode: number | null = null;
  let apiStatus = '';
  let quotaMetric = '';
  let quotaId = '';
  let quotaLimit = '';
  let retryAfterSeconds: number | null = null;

  try {
    const startIdx = sanitizedReason.indexOf('{');
    if (startIdx >= 0) {
      const parsed = JSON.parse(sanitizedReason.slice(startIdx)) as {
        error?: {
          code?: number;
          status?: string;
          details?: Array<{
            retryDelay?: string;
            violations?: Array<{
              quotaMetric?: string;
              quotaId?: string;
              quotaValue?: string;
            }>;
          }>;
        };
      };
      httpCode = parsed?.error?.code ?? null;
      apiStatus = parsed?.error?.status || '';
      for (const d of parsed?.error?.details || []) {
        if (d.retryDelay) {
          const secMatch = String(d.retryDelay).match(/(\d+(?:\.\d+)?)s/i);
          if (secMatch) {
            retryAfterSeconds = Math.max(1, Math.ceil(Number(secMatch[1])));
          }
        }
        if (Array.isArray(d.violations) && d.violations[0]) {
          quotaMetric = d.violations[0].quotaMetric || quotaMetric;
          quotaId = d.violations[0].quotaId || quotaId;
          quotaLimit = d.violations[0].quotaValue || quotaLimit;
        }
      }
    }
  } catch {
    // fallback regex parsing below
  }

  const lower = sanitizedReason.toLowerCase();
  if (!retryAfterSeconds) {
    const retryMatch = sanitizedReason.match(/retry in (\d+(?:\.\d+)?)s/i);
    if (retryMatch) {
      retryAfterSeconds = Math.max(1, Math.ceil(Number(retryMatch[1])));
    }
  }
  if (!quotaLimit) {
    const limitMatch = sanitizedReason.match(/limit:\s*(\d+)/i);
    if (limitMatch) quotaLimit = limitMatch[1];
  }

  let quotaScope: 'daily_exhausted' | 'per_minute' | 'unknown' = 'unknown';
  if (
    quotaId.toLowerCase().includes('perday') ||
    lower.includes('perday') ||
    lower.includes('daily') ||
    (lower.includes('free_tier') && retryAfterSeconds !== null && retryAfterSeconds > 120) ||
    (!quotaId.toLowerCase().includes('perminute') &&
      !lower.includes('perminute') &&
      (lower.includes('exceeded your current quota') ||
        lower.includes('plan and billing') ||
        lower.includes('billing details')))
  ) {
    quotaScope = 'daily_exhausted';
  } else if (
    quotaId.toLowerCase().includes('perminute') ||
    lower.includes('perminute') ||
    (retryAfterSeconds !== null && retryAfterSeconds <= 120)
  ) {
    quotaScope = 'per_minute';
  }

  return {
    httpCode,
    apiStatus,
    quotaMetric,
    quotaId,
    quotaLimit,
    retryAfterSeconds,
    quotaScope,
    sanitizedReason,
  };
}

function recordProviderFailure(
  providerId: FreeProviderId,
  err: unknown,
  httpStatus?: number,
  retryAfterSec?: number | null
): void {
  const st = providerStates[providerId];
  const msg = sanitizeSecretError(err instanceof Error ? err.message : String(err || 'Unknown error'));
  const lower = msg.toLowerCase();
  st.lastCheckedAt = new Date().toISOString();
  st.lastError = msg.slice(0, 260);
  st.failoverCount += 1;

  if (providerId === 'gemini') {
    const details = extractGeminiErrorDetails(msg);
    if (
      details.httpCode === 429 ||
      lower.includes('429') ||
      lower.includes('resource_exhausted') ||
      lower.includes('quota')
    ) {
      const isDaily = details.quotaScope === 'daily_exhausted';
      st.status = isDaily ? 'quota_exhausted' : 'rate_limited';
      const coolSec = isDaily
        ? Math.min(3600, Math.max(600, details.retryAfterSeconds ?? 900))
        : Math.min(180, Math.max(20, details.retryAfterSeconds ?? 45));
      st.cooldownUntil = Date.now() + coolSec * 1000;
      st.quota = {
        ...st.quota,
        scope: isDaily ? 'daily_exhausted' : 'per_minute',
        limitRequests: details.quotaLimit || st.quota.limitRequests,
        remainingRequests: '0',
        noteAr: isDaily
          ? 'انتهت الحصة المجانية الحالية مؤقتاً — تم التبديل التلقائي لمحرك بديل'
          : 'تجاوز مؤقت لحد الطلبات في الدقيقة — التبديل التلقائي فعّال',
      };
      return;
    }
  }

  if (providerId === 'openai') {
    if (
      httpStatus === 401 ||
      httpStatus === 403 ||
      lower.includes('incorrect api key') ||
      lower.includes('invalid_api_key') ||
      lower.includes('unauthorized')
    ) {
      st.status = 'auth_error';
      st.cooldownUntil = Date.now() + 120_000;
      st.quota = {
        ...st.quota,
        noteAr:
          'مفتاح OPENAI_API_KEY غير صالح أو مرفوض من الخادم — تم التبديل التلقائي إلى Gemini والمحركات المجانية.',
      };
      return;
    }

    if (
      httpStatus === 402 ||
      lower.includes('insufficient_quota') ||
      lower.includes('exceeded your current quota') ||
      lower.includes('billing') ||
      lower.includes('credit balance')
    ) {
      st.status = 'quota_exhausted';
      st.cooldownUntil = Date.now() + 900_000;
      st.quota = {
        ...st.quota,
        scope: 'api_credits',
        remainingRequests: '0',
        noteAr:
          'رصيد OpenAI API غير متوفر أو مستنفد (insufficient_quota). تذكير: اشتراك ChatGPT المجاني أو Plus منفصل عن منصة API. تم التحويل التلقائي إلى Gemini.',
      };
      return;
    }

    if (httpStatus === 429 || lower.includes('429') || lower.includes('rate limit')) {
      st.status = 'rate_limited';
      const coolSec = retryAfterSec ? Math.min(300, Math.max(20, retryAfterSec)) : 45;
      st.cooldownUntil = Date.now() + coolSec * 1000;
      st.quota = {
        ...st.quota,
        scope: 'per_minute',
        remainingRequests: '0',
        noteAr: 'تم بلوغ حد الطلبات المؤقت في OpenAI API — تم التبديل التلقائي إلى Gemini.',
      };
      return;
    }
  }

  if (httpStatus === 401 || httpStatus === 403 || lower.includes('api key') || lower.includes('unauthorized')) {
    st.status = 'auth_error';
    st.cooldownUntil = Date.now() + 120_000;
    return;
  }

  if (httpStatus === 429 || httpStatus === 402 || lower.includes('429') || lower.includes('rate limit') || lower.includes('quota')) {
    const isDaily = lower.includes('day') || lower.includes('daily') || (retryAfterSec ?? 0) > 180;
    st.status = isDaily ? 'quota_exhausted' : 'rate_limited';
    const coolSec = retryAfterSec ? Math.min(1800, Math.max(20, retryAfterSec)) : isDaily ? 900 : 45;
    st.cooldownUntil = Date.now() + coolSec * 1000;
    st.quota = {
      ...st.quota,
      scope: isDaily ? 'daily_exhausted' : 'per_minute',
      remainingRequests: '0',
      noteAr: isDaily
        ? 'انتهت الحصة المجانية الحالية مؤقتاً — تم التحويل للمزود الاحتياطي'
        : 'تم بلوغ الحد المؤقت للطلبات — تم التحويل تلقائياً لمزود بديل',
    };
    return;
  }

  st.status = 'error';
  st.cooldownUntil = Date.now() + 20_000;
}

function recordProviderSuccess(providerId: FreeProviderId, modelId: string, latencyMs: number): void {
  const st = providerStates[providerId];
  st.status = 'ready';
  st.cooldownUntil = 0;
  st.activeModel = modelId;
  st.lastLatencyMs = latencyMs;
  st.lastCheckedAt = new Date().toISOString();
  st.lastUsedAt = st.lastCheckedAt;
  st.successCount += 1;
  st.lastError = '';
}

function parseJsonStrict<T>(text: string | undefined): T | null {
  if (!text) return null;
  const trimmed = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      try {
        return JSON.parse(fenced[1].trim()) as T;
      } catch {
        // continue
      }
    }
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

interface OpenAiCompatCallOptions {
  providerId: 'openai' | 'groq' | 'openrouter' | 'cloudflare' | 'cerebras' | 'huggingface';
  endpoint: string;
  apiKey: string;
  modelId: string;
  messages: unknown[];
  timeoutMs: number;
  jsonMode?: boolean;
  extraHeaders?: Record<string, string>;
}

async function callOpenAiCompatibleJson<T>(opts: OpenAiCompatCallOptions): Promise<{ data: T; latencyMs: number }> {
  assertZeroSpendAllowed(opts.providerId, opts.modelId);
  const startedAt = Date.now();

  const body: Record<string, unknown> = {
    model: opts.modelId,
    temperature: 0.15,
    messages: opts.messages,
  };
  if (opts.jsonMode !== false) {
    body.response_format = { type: 'json_object' };
  }

  let res = await fetch(opts.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${opts.apiKey}`,
      ...(opts.extraHeaders || {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(opts.timeoutMs),
  });

  // Some models reject response_format: json_object — retry cleanly without it once
  if (res.status === 400 && opts.jsonMode !== false) {
    const errText = await res.text().catch(() => '');
    if (
      opts.providerId === 'cloudflare' ||
      /response_format|json_object|unsupported|invalid.*input|schema/i.test(errText)
    ) {
      delete body.response_format;
      res = await fetch(opts.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${opts.apiKey}`,
          ...(opts.extraHeaders || {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(opts.timeoutMs),
      });
    } else {
      throw Object.assign(new Error(`HTTP 400: ${errText.slice(0, 300)}`), { httpStatus: 400 });
    }
  }

  updateRateLimitHeaders(opts.providerId, res.headers);

  if (!res.ok) {
    const retryHeader = res.headers.get('retry-after');
    const retrySec = retryHeader && Number.isFinite(Number(retryHeader)) ? Math.ceil(Number(retryHeader)) : null;
    const errTxt = await res.text().catch(() => `HTTP ${res.status}`);
    let errCode = '';
    try {
      const errParsed = JSON.parse(errTxt) as { error?: { code?: string; type?: string } };
      errCode = String(errParsed?.error?.code || errParsed?.error?.type || '');
    } catch {
      // plain text error body
    }
    throw Object.assign(
      new Error(`HTTP ${res.status}${errCode ? ` (${errCode})` : ''}: ${errTxt.slice(0, 400)}`),
      {
        httpStatus: res.status,
        retryAfterSeconds: retrySec,
        errorCode: errCode,
      }
    );
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
  };
  const rawContent = json.choices?.[0]?.message?.content;
  const contentText = Array.isArray(rawContent)
    ? rawContent.map((c) => c.text || '').join('\n')
    : String(rawContent || '');

  const parsed = parseJsonStrict<T>(contentText);
  if (!parsed) {
    throw new Error(`INVALID_JSON_RESPONSE from ${opts.providerId}:${opts.modelId}`);
  }
  const latencyMs = Date.now() - startedAt;
  recordProviderSuccess(opts.providerId, opts.modelId, latencyMs);
  return { data: parsed, latencyMs };
}

function getOrderedProviders(
  needsVision: boolean,
  enginePreference?: AiEnginePreference,
  options?: { excludeProviders?: FreeProviderId[]; preferredModelId?: string | 'auto' }
): FreeProviderId[] {
  const effectivePref = enginePreference || defaultEnginePreference;
  const exclude = new Set<FreeProviderId>(options?.excludeProviders || []);
  const requestedModelId =
    options?.preferredModelId && options.preferredModelId !== 'auto'
      ? options.preferredModelId
      : preferredModelId !== 'auto'
        ? preferredModelId
        : undefined;
  const requestedModelMeta = requestedModelId ? findCuratedModel(requestedModelId) : null;

  const baseOrder: FreeProviderId[] = (() => {
    if (effectivePref === 'chatgpt') {
      return ['openai', 'gemini', 'groq', 'cloudflare', 'openrouter', 'cerebras', 'huggingface'];
    }
    if (effectivePref === 'gemini') {
      return ['gemini', 'groq', 'cloudflare', 'openrouter', 'cerebras', 'huggingface', 'openai'];
    }
    if (preferredProvider !== 'auto') {
      const rest: FreeProviderId[] = [
        'gemini',
        'groq',
        'cloudflare',
        'openrouter',
        'cerebras',
        'huggingface',
        'openai',
      ].filter((id): id is FreeProviderId => id !== preferredProvider);
      return [preferredProvider, ...rest];
    }
    switch (routingStrategy) {
      case 'openai_first':
        return ['openai', 'gemini', 'groq', 'cloudflare', 'openrouter', 'cerebras', 'huggingface'];
      case 'groq_first':
        return ['groq', 'gemini', 'cloudflare', 'openrouter', 'cerebras', 'huggingface', 'openai'];
      case 'cloudflare_first':
        return ['cloudflare', 'gemini', 'groq', 'openrouter', 'cerebras', 'huggingface', 'openai'];
      case 'openrouter_first':
        return ['openrouter', 'gemini', 'groq', 'cloudflare', 'cerebras', 'huggingface', 'openai'];
      case 'gemini_first':
      case 'auto':
      default:
        return ['gemini', 'groq', 'cloudflare', 'openrouter', 'cerebras', 'huggingface', 'openai'];
    }
  })();

  let ordered = baseOrder;
  if (
    requestedModelMeta &&
    (!needsVision || requestedModelMeta.supportsVision) &&
    !exclude.has(requestedModelMeta.providerId as FreeProviderId) &&
    isProviderConfigured(requestedModelMeta.providerId as FreeProviderId)
  ) {
    const pid = requestedModelMeta.providerId as FreeProviderId;
    ordered = [pid, ...baseOrder.filter((id) => id !== pid)];
  }

  const configured = ordered.filter((id) => {
    if (exclude.has(id)) return false;
    if (!isProviderConfigured(id)) return false;
    if (needsVision && !providerStates[id].supportsVision) return false;
    return true;
  });

  // Sort ready providers before cooled-down ones while preserving relative priority
  const now = Date.now();
  const readyFirst = configured.filter((id) => providerStates[id].cooldownUntil <= now);
  const coolingLater = configured.filter((id) => providerStates[id].cooldownUntil > now);
  return [...readyFirst, ...coolingLater];
}

function mergeCombinedObjectsGeneric<T>(primary: T, secondary: T): T {
  if (!primary || typeof primary !== 'object') return secondary;
  if (!secondary || typeof secondary !== 'object') return primary;
  if (Array.isArray(primary) || Array.isArray(secondary)) return primary;

  const out: Record<string, unknown> = { ...(primary as Record<string, unknown>) };
  const sec = secondary as Record<string, unknown>;

  for (const [key, secVal] of Object.entries(sec)) {
    const priVal = out[key];
    if (Array.isArray(priVal) && Array.isArray(secVal)) {
      const seen = new Set(priVal.map((item) => JSON.stringify(item)));
      const merged = [...priVal];
      for (const item of secVal) {
        const sig = JSON.stringify(item);
        if (!seen.has(sig)) {
          seen.add(sig);
          merged.push(item);
        }
      }
      out[key] = merged;
    } else if (typeof priVal === 'string' && typeof secVal === 'string') {
      if (!priVal.trim() && secVal.trim()) {
        out[key] = secVal;
      } else if (
        secVal.trim() &&
        priVal.trim() &&
        secVal.length > priVal.length * 1.45 &&
        !priVal.includes(secVal.slice(0, 30)) &&
        [
          'indications',
          'contraindications',
          'warningsAndPrecautions',
          'sideEffects',
          'adverseReactions',
          'mechanismOfAction',
          'pharmacokinetics',
          'dosage',
          'foodInteractions',
          'pharmacistNotes',
          'suggestedAlternativesNote',
        ].includes(key)
      ) {
        out[key] = `${priVal.trim()}\n• [تكميل مرجعي إضافي]: ${secVal.trim()}`;
      }
    } else if ((priVal === null || priVal === undefined) && secVal !== undefined) {
      out[key] = secVal;
    }
  }
  return out as T;
}

export async function callOpenAiTextJson<T>(options: {
  systemPrompt: string;
  userPrompt: string;
  timeoutMs?: number;
  models?: readonly string[];
}): Promise<{ data: T; modelId: string; latencyMs: number }> {
  const apiKey = getProviderApiKey('openai');
  if (!apiKey) {
    throw new Error('OPENAI_NOT_CONFIGURED: OPENAI_API_KEY is missing.');
  }
  const timeoutMs = options.timeoutMs ?? 24_000;
  const models = options.models || OPENAI_TEXT_MODELS;
  let lastErr: unknown = null;

  for (const modelId of models) {
    try {
      const res = await callOpenAiCompatibleJson<T>({
        providerId: 'openai',
        endpoint: 'https://api.openai.com/v1/chat/completions',
        apiKey,
        modelId,
        messages: [
          { role: 'system', content: `${options.systemPrompt}\nReturn ONLY valid JSON.` },
          { role: 'user', content: options.userPrompt },
        ],
        timeoutMs,
      });
      return { data: res.data, modelId, latencyMs: res.latencyMs };
    } catch (err) {
      lastErr = err;
      const eObj = err as { httpStatus?: number; retryAfterSeconds?: number | null };
      recordProviderFailure('openai', err, eObj.httpStatus, eObj.retryAfterSeconds);
      if (eObj.httpStatus === 401 || eObj.httpStatus === 403 || eObj.httpStatus === 402) {
        break;
      }
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('insufficient_quota')) break;
    }
  }
  throw lastErr || new Error('OPENAI_UNAVAILABLE');
}

export async function routeFreeAiTextJson<T>(options: {
  systemPrompt: string;
  userPrompt: string;
  geminiCaller?: (ai: GoogleGenAI, modelId: string) => Promise<string | undefined>;
  timeoutMs?: number;
  enginePreference?: AiEnginePreference;
  taskComplexity?: AiTaskComplexity;
  preferredModelId?: string | 'auto';
  excludeProviders?: FreeProviderId[];
  mergeCombinedResults?: (primary: T, secondary: T) => { data: T; comparisonNoteAr?: string };
}): Promise<{ data: T; meta: AiExecutionMeta }> {
  const timeoutMs = options.timeoutMs ?? 24_000;
  const effectivePref = options.enginePreference || defaultEnginePreference;
  const taskComplexity: AiTaskComplexity = options.taskComplexity || 'standard';
  const effectiveModelPref = options.preferredModelId || preferredModelId;

  if (effectivePref === 'combined' && !(options.excludeProviders && options.excludeProviders.length > 0)) {
    const startedCombined = Date.now();
    const openaiConfigured = isProviderConfigured('openai');
    const secondaryFreeCandidates = (
      ['groq', 'cloudflare', 'openrouter', 'cerebras', 'huggingface'] as FreeProviderId[]
    ).filter((id) => isProviderConfigured(id));

    // Preserve Gemini + ChatGPT combined behavior when OpenAI is configured, OR pair Gemini with best configured free secondary engine (max 2 engines).
    if (openaiConfigured || secondaryFreeCandidates.length > 0) {
      const excludeFromPrimary: FreeProviderId[] = openaiConfigured
        ? ['openai']
        : [secondaryFreeCandidates[0]];

      const primaryPromise = routeFreeAiTextJson<T>({
        ...options,
        enginePreference: 'gemini',
        excludeProviders: excludeFromPrimary,
      });

      const secondaryPromise = openaiConfigured
        ? callOpenAiTextJson<T>({
            systemPrompt: options.systemPrompt,
            userPrompt: options.userPrompt,
            timeoutMs,
            models: getModelsForTask({
              providerId: 'openai',
              needsVision: false,
              taskComplexity,
              preferredModelId: effectiveModelPref,
            }),
          }).then((oRes) => ({
            data: oRes.data,
            meta: {
              providerId: 'openai' as FreeProviderId,
              providerName: providerStates.openai.nameAr,
              modelId: oRes.modelId,
              latencyMs: oRes.latencyMs,
              isFreeTier: false,
              estimatedSpendSar: null,
              spendLimitSar: 0 as const,
              failoverOccurred: false,
              attempts: [
                {
                  providerId: 'openai' as FreeProviderId,
                  providerName: providerStates.openai.nameAr,
                  modelId: oRes.modelId,
                  outcome: 'success' as const,
                  latencyMs: oRes.latencyMs,
                },
              ],
            } satisfies AiExecutionMeta,
          }))
        : routeFreeAiTextJson<T>({
            ...options,
            enginePreference: 'auto',
            excludeProviders: ['gemini', 'openai'],
            preferredModelId: 'auto',
          });

      const [primarySettled, secondarySettled] = await Promise.allSettled([
        primaryPromise,
        secondaryPromise,
      ]);

      if (primarySettled.status === 'fulfilled' && secondarySettled.status === 'fulfilled') {
        const pRes = primarySettled.value;
        const sRes = secondarySettled.value;
        const customMerged = options.mergeCombinedResults
          ? options.mergeCombinedResults(pRes.data, sRes.data)
          : {
              data: mergeCombinedObjectsGeneric(pRes.data, sRes.data),
              comparisonNoteAr: `تم الدمج والمقارنة بين ${pRes.meta.providerName} (${pRes.meta.modelId}) و${sRes.meta.providerName} (${sRes.meta.modelId}).`,
            };
        const enginesUsed: AiEngineRunSummary[] = [
          {
            providerId: pRes.meta.providerId,
            providerName: pRes.meta.providerName,
            modelId: pRes.meta.modelId,
            latencyMs: pRes.meta.latencyMs,
            isFreeTier: pRes.meta.isFreeTier,
          },
          {
            providerId: sRes.meta.providerId,
            providerName: sRes.meta.providerName,
            modelId: sRes.meta.modelId,
            latencyMs: sRes.meta.latencyMs,
            isFreeTier: sRes.meta.isFreeTier,
          },
        ];
        const allFree = pRes.meta.isFreeTier && sRes.meta.isFreeTier;
        return {
          data: customMerged.data,
          meta: {
            providerId: pRes.meta.providerId,
            providerName: `${pRes.meta.providerName} + ${sRes.meta.providerName}`,
            modelId: `${pRes.meta.modelId} + ${sRes.meta.modelId}`,
            latencyMs: Date.now() - startedCombined,
            isFreeTier: allFree,
            estimatedSpendSar: allFree ? 0 : null,
            spendLimitSar: 0,
            failoverOccurred: pRes.meta.failoverOccurred,
            failoverNoteAr: pRes.meta.failoverNoteAr,
            enginePreferenceUsed: 'combined',
            taskComplexity,
            enginesUsed,
            combinedComparisonNoteAr:
              customMerged.comparisonNoteAr ||
              `تم تنفيذ البحث المشترك ومقارنة النتائج بين ${pRes.meta.providerName} و${sRes.meta.providerName}.`,
            evidenceVerificationNoteAr: EVIDENCE_VERIFICATION_NOTE_AR,
            attempts: [...pRes.meta.attempts, ...sRes.meta.attempts],
          },
        };
      }

      if (primarySettled.status === 'fulfilled') {
        const pRes = primarySettled.value;
        const secErrReason = sanitizeSecretError(
          secondarySettled.status === 'rejected'
            ? secondarySettled.reason instanceof Error
              ? secondarySettled.reason.message
              : String(secondarySettled.reason)
            : 'تعذر الاتصال'
        ).slice(0, 140);
        return {
          data: pRes.data,
          meta: {
            ...pRes.meta,
            failoverOccurred: true,
            failoverNoteAr: `البحث المشترك: تعذر إشراك المحرك الثانوي (${secErrReason})، وتم إكمال التحليل عبر ${pRes.meta.providerName}.`,
            enginePreferenceUsed: 'combined',
            taskComplexity,
            enginesUsed: [
              {
                providerId: pRes.meta.providerId,
                providerName: pRes.meta.providerName,
                modelId: pRes.meta.modelId,
                latencyMs: pRes.meta.latencyMs,
                isFreeTier: pRes.meta.isFreeTier,
              },
            ],
            combinedComparisonNoteAr: `تعذر إشراك المحرك الثانوي (${secErrReason}) — أُكملت النتائج تلقائياً عبر ${pRes.meta.providerName}.`,
            evidenceVerificationNoteAr: EVIDENCE_VERIFICATION_NOTE_AR,
            attempts: pRes.meta.attempts,
          },
        };
      }

      if (secondarySettled.status === 'fulfilled') {
        const sRes = secondarySettled.value;
        return {
          data: sRes.data,
          meta: {
            ...sRes.meta,
            failoverOccurred: true,
            failoverNoteAr: `تعذر الوصول للمحرك الأساسي مؤقتاً؛ أُكمل البحث عبر ${sRes.meta.providerName} (${sRes.meta.modelId}).`,
            enginePreferenceUsed: 'combined',
            taskComplexity,
            enginesUsed: [
              {
                providerId: sRes.meta.providerId,
                providerName: sRes.meta.providerName,
                modelId: sRes.meta.modelId,
                latencyMs: sRes.meta.latencyMs,
                isFreeTier: sRes.meta.isFreeTier,
              },
            ],
            combinedComparisonNoteAr: `اكتمل التحليل عبر ${sRes.meta.providerName} (${sRes.meta.modelId}) بعد تعذر المحرك الأساسي مؤقتاً.`,
            evidenceVerificationNoteAr: EVIDENCE_VERIFICATION_NOTE_AR,
          },
        };
      }

      throw primarySettled.reason || secondarySettled.reason || new Error('ALL_AI_ENGINES_UNAVAILABLE');
    }
  }

  const order = getOrderedProviders(false, effectivePref, {
    excludeProviders: options.excludeProviders,
    preferredModelId: effectiveModelPref,
  });
  const attempts: AiExecutionTraceItem[] = [];
  let lastError: unknown = null;
  let chatgptUnavailableNote = '';

  if (effectivePref === 'chatgpt' && !isProviderConfigured('openai')) {
    chatgptUnavailableNote =
      'مفتاح OPENAI_API_KEY غير مفعّل في الخادم — تم التبديل تلقائياً إلى المحرك المجاني المتاح.';
    attempts.push({
      providerId: 'openai',
      providerName: providerStates.openai.nameAr,
      modelId: providerStates.openai.activeModel,
      outcome: 'skipped',
      reason: 'OPENAI_API_KEY غير مضاف في الخادم',
    });
  }

  if (order.length === 0) {
    throw Object.assign(
      new Error('لا يوجد أي محرك ذكاء اصطناعي مهيأ حالياً في إعدادات الخادم.'),
      { code: 'AI_NOT_CONFIGURED', statusCode: 503 }
    );
  }

  for (const pid of order) {
    const st = providerStates[pid];
    if (pid === 'openai') {
      const apiKey = getProviderApiKey('openai');
      if (!apiKey) continue;
      const models = getModelsForTask({
        providerId: 'openai',
        needsVision: false,
        taskComplexity,
        preferredModelId: effectiveModelPref,
      });
      for (const modelId of models) {
        const startedAt = Date.now();
        try {
          const res = await callOpenAiCompatibleJson<T>({
            providerId: 'openai',
            endpoint: 'https://api.openai.com/v1/chat/completions',
            apiKey,
            modelId,
            messages: [
              { role: 'system', content: `${options.systemPrompt}\nReturn ONLY valid JSON.` },
              { role: 'user', content: options.userPrompt },
            ],
            timeoutMs,
          });
          attempts.push({
            providerId: 'openai',
            providerName: st.nameAr,
            modelId,
            outcome: 'success',
            latencyMs: res.latencyMs,
          });
          return {
            data: res.data,
            meta: {
              providerId: 'openai',
              providerName: st.nameAr,
              modelId,
              latencyMs: res.latencyMs,
              isFreeTier: false,
              estimatedSpendSar: null,
              spendLimitSar: 0,
              failoverOccurred: attempts.some((a) => a.outcome !== 'success'),
              enginePreferenceUsed: effectivePref,
              taskComplexity,
              evidenceVerificationNoteAr: EVIDENCE_VERIFICATION_NOTE_AR,
              enginesUsed: [
                {
                  providerId: 'openai',
                  providerName: st.nameAr,
                  modelId,
                  latencyMs: res.latencyMs,
                  isFreeTier: false,
                },
              ],
              attempts,
            },
          };
        } catch (err) {
          lastError = err;
          const eObj = err as { httpStatus?: number; retryAfterSeconds?: number | null };
          recordProviderFailure('openai', err, eObj.httpStatus, eObj.retryAfterSeconds);
          attempts.push({
            providerId: 'openai',
            providerName: st.nameAr,
            modelId,
            outcome: 'failed',
            reason: sanitizeSecretError(err instanceof Error ? err.message : String(err)).slice(0, 140),
            latencyMs: Date.now() - startedAt,
          });
          if (eObj.httpStatus === 401 || eObj.httpStatus === 403 || eObj.httpStatus === 402) break;
          const lowMsg = err instanceof Error ? err.message.toLowerCase() : '';
          if (lowMsg.includes('insufficient_quota')) break;
        }
      }
      if (effectivePref === 'chatgpt') {
        chatgptUnavailableNote =
          st.status === 'quota_exhausted'
            ? 'رصيد OpenAI API غير متوفر أو مستنفد — تم التحويل التلقائي إلى محرك مجاني.'
            : 'تعذر استخدام ChatGPT حالياً — تم التحويل تلقائياً إلى محرك بديل.';
      }
      continue;
    }

    if (pid === 'gemini') {
      const ai = getGeminiFreeClient();
      if (!ai) continue;
      const models = getModelsForTask({
        providerId: 'gemini',
        needsVision: false,
        taskComplexity,
        preferredModelId: effectiveModelPref,
      });
      for (const modelId of models) {
        const startedAt = Date.now();
        try {
          assertZeroSpendAllowed('gemini', modelId);
          const rawText = options.geminiCaller
            ? await Promise.race([
                options.geminiCaller(ai, modelId),
                new Promise<never>((_, rej) =>
                  setTimeout(() => rej(new Error('AI_TIMEOUT: Gemini timed out')), timeoutMs)
                ),
              ])
            : (
                await Promise.race([
                  ai.models.generateContent({
                    model: modelId,
                    contents: options.userPrompt,
                    config: {
                      systemInstruction: options.systemPrompt,
                      responseMimeType: 'application/json',
                    },
                  }),
                  new Promise<never>((_, rej) =>
                    setTimeout(() => rej(new Error('AI_TIMEOUT: Gemini timed out')), timeoutMs)
                  ),
                ])
              ).text;

          const parsed = parseJsonStrict<T>(rawText);
          if (!parsed) throw new Error(`INVALID_JSON_RESPONSE from gemini:${modelId}`);
          const latencyMs = Date.now() - startedAt;
          recordProviderSuccess('gemini', modelId, latencyMs);
          attempts.push({
            providerId: 'gemini',
            providerName: st.nameAr,
            modelId,
            outcome: 'success',
            latencyMs,
          });
          return {
            data: parsed,
            meta: {
              providerId: 'gemini',
              providerName: st.nameAr,
              modelId,
              latencyMs,
              isFreeTier: true,
              estimatedSpendSar: 0,
              spendLimitSar: 0,
              failoverOccurred: attempts.some((a) => a.outcome !== 'success'),
              failoverNoteAr: chatgptUnavailableNote || undefined,
              enginePreferenceUsed: effectivePref,
              taskComplexity,
              evidenceVerificationNoteAr: EVIDENCE_VERIFICATION_NOTE_AR,
              attempts,
            },
          };
        } catch (err) {
          lastError = err;
          const latencyMs = Date.now() - startedAt;
          recordProviderFailure('gemini', err);
          attempts.push({
            providerId: 'gemini',
            providerName: st.nameAr,
            modelId,
            outcome: 'failed',
            reason: sanitizeSecretError(err instanceof Error ? err.message : String(err)).slice(0, 140),
            latencyMs,
          });
        }
      }
      continue;
    }

    if (pid === 'groq') {
      const apiKey = getProviderApiKey('groq');
      if (!apiKey) continue;
      const models = getModelsForTask({
        providerId: 'groq',
        needsVision: false,
        taskComplexity,
        preferredModelId: effectiveModelPref,
        dynamicList: cachedGroqDiscoveredModels,
        limit: 4,
      });
      for (const modelId of models) {
        const startedAt = Date.now();
        try {
          const res = await callOpenAiCompatibleJson<T>({
            providerId: 'groq',
            endpoint: 'https://api.groq.com/openai/v1/chat/completions',
            apiKey,
            modelId,
            messages: [
              { role: 'system', content: `${options.systemPrompt}\nReturn ONLY valid JSON.` },
              { role: 'user', content: options.userPrompt },
            ],
            timeoutMs,
          });
          attempts.push({
            providerId: 'groq',
            providerName: st.nameAr,
            modelId,
            outcome: 'success',
            latencyMs: res.latencyMs,
          });
          return {
            data: res.data,
            meta: {
              providerId: 'groq',
              providerName: st.nameAr,
              modelId,
              latencyMs: res.latencyMs,
              isFreeTier: true,
              estimatedSpendSar: 0,
              spendLimitSar: 0,
              failoverOccurred: attempts.some((a) => a.outcome !== 'success'),
              failoverNoteAr: chatgptUnavailableNote || undefined,
              enginePreferenceUsed: effectivePref,
              taskComplexity,
              evidenceVerificationNoteAr: EVIDENCE_VERIFICATION_NOTE_AR,
              attempts,
            },
          };
        } catch (err) {
          lastError = err;
          const eObj = err as { httpStatus?: number; retryAfterSeconds?: number | null };
          recordProviderFailure('groq', err, eObj.httpStatus, eObj.retryAfterSeconds);
          attempts.push({
            providerId: 'groq',
            providerName: st.nameAr,
            modelId,
            outcome: 'failed',
            reason: sanitizeSecretError(err instanceof Error ? err.message : String(err)).slice(0, 140),
            latencyMs: Date.now() - startedAt,
          });
          if (eObj.httpStatus === 401 || eObj.httpStatus === 403) break;
        }
      }
      continue;
    }

    if (pid === 'cloudflare') {
      const accountId = getCloudflareAccountId();
      const apiToken = getProviderApiKey('cloudflare');
      if (!accountId || !apiToken) continue;
      const models = getModelsForTask({
        providerId: 'cloudflare',
        needsVision: false,
        taskComplexity,
        preferredModelId: effectiveModelPref,
        dynamicList: cachedCloudflareDiscoveredModels,
        limit: 4,
      });
      for (const modelId of models) {
        const startedAt = Date.now();
        try {
          const res = await callOpenAiCompatibleJson<T>({
            providerId: 'cloudflare',
            endpoint: `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/v1/chat/completions`,
            apiKey: apiToken,
            modelId,
            messages: [
              { role: 'system', content: `${options.systemPrompt}\nReturn ONLY valid JSON without markdown.` },
              { role: 'user', content: options.userPrompt },
            ],
            timeoutMs,
            jsonMode: false,
          });
          attempts.push({
            providerId: 'cloudflare',
            providerName: st.nameAr,
            modelId,
            outcome: 'success',
            latencyMs: res.latencyMs,
          });
          return {
            data: res.data,
            meta: {
              providerId: 'cloudflare',
              providerName: st.nameAr,
              modelId,
              latencyMs: res.latencyMs,
              isFreeTier: true,
              estimatedSpendSar: 0,
              spendLimitSar: 0,
              failoverOccurred: attempts.some((a) => a.outcome !== 'success'),
              failoverNoteAr: chatgptUnavailableNote || undefined,
              enginePreferenceUsed: effectivePref,
              taskComplexity,
              evidenceVerificationNoteAr: EVIDENCE_VERIFICATION_NOTE_AR,
              attempts,
            },
          };
        } catch (err) {
          lastError = err;
          const eObj = err as { httpStatus?: number; retryAfterSeconds?: number | null };
          recordProviderFailure('cloudflare', err, eObj.httpStatus, eObj.retryAfterSeconds);
          attempts.push({
            providerId: 'cloudflare',
            providerName: st.nameAr,
            modelId,
            outcome: 'failed',
            reason: sanitizeSecretError(err instanceof Error ? err.message : String(err)).slice(0, 140),
            latencyMs: Date.now() - startedAt,
          });
          if (eObj.httpStatus === 401 || eObj.httpStatus === 403) break;
        }
      }
      continue;
    }

    if (pid === 'openrouter') {
      const apiKey = getProviderApiKey('openrouter');
      if (!apiKey) continue;
      const catalog = await refreshOpenRouterFreeCatalog();
      const models = getModelsForTask({
        providerId: 'openrouter',
        needsVision: false,
        taskComplexity,
        preferredModelId: effectiveModelPref,
        dynamicList: catalog.textModels,
        limit: 4,
      });
      for (const modelId of models) {
        const startedAt = Date.now();
        try {
          const res = await callOpenAiCompatibleJson<T>({
            providerId: 'openrouter',
            endpoint: 'https://openrouter.ai/api/v1/chat/completions',
            apiKey,
            modelId,
            messages: [
              { role: 'system', content: `${options.systemPrompt}\nReturn ONLY valid JSON.` },
              { role: 'user', content: options.userPrompt },
            ],
            timeoutMs,
            extraHeaders: {
              'HTTP-Referer': process.env.APP_URL || 'https://pharmacology.app',
              'X-Title': 'Pharmacology Drug Encyclopedia',
            },
          });
          attempts.push({
            providerId: 'openrouter',
            providerName: st.nameAr,
            modelId,
            outcome: 'success',
            latencyMs: res.latencyMs,
          });
          return {
            data: res.data,
            meta: {
              providerId: 'openrouter',
              providerName: st.nameAr,
              modelId,
              latencyMs: res.latencyMs,
              isFreeTier: true,
              estimatedSpendSar: 0,
              spendLimitSar: 0,
              failoverOccurred: attempts.some((a) => a.outcome !== 'success'),
              failoverNoteAr: chatgptUnavailableNote || undefined,
              enginePreferenceUsed: effectivePref,
              taskComplexity,
              evidenceVerificationNoteAr: EVIDENCE_VERIFICATION_NOTE_AR,
              attempts,
            },
          };
        } catch (err) {
          lastError = err;
          const eObj = err as { httpStatus?: number; retryAfterSeconds?: number | null };
          recordProviderFailure('openrouter', err, eObj.httpStatus, eObj.retryAfterSeconds);
          attempts.push({
            providerId: 'openrouter',
            providerName: st.nameAr,
            modelId,
            outcome: 'failed',
            reason: sanitizeSecretError(err instanceof Error ? err.message : String(err)).slice(0, 140),
            latencyMs: Date.now() - startedAt,
          });
          if (eObj.httpStatus === 401 || eObj.httpStatus === 403) break;
        }
      }
      continue;
    }

    if (pid === 'cerebras') {
      const apiKey = getProviderApiKey('cerebras');
      if (!apiKey) continue;
      const models = getModelsForTask({
        providerId: 'cerebras',
        needsVision: false,
        taskComplexity,
        preferredModelId: effectiveModelPref,
        limit: 3,
      });
      for (const modelId of models) {
        const startedAt = Date.now();
        try {
          const res = await callOpenAiCompatibleJson<T>({
            providerId: 'cerebras',
            endpoint: 'https://api.cerebras.ai/v1/chat/completions',
            apiKey,
            modelId,
            messages: [
              { role: 'system', content: `${options.systemPrompt}\nReturn ONLY valid JSON.` },
              { role: 'user', content: options.userPrompt },
            ],
            timeoutMs,
          });
          attempts.push({
            providerId: 'cerebras',
            providerName: st.nameAr,
            modelId,
            outcome: 'success',
            latencyMs: res.latencyMs,
          });
          return {
            data: res.data,
            meta: {
              providerId: 'cerebras',
              providerName: st.nameAr,
              modelId,
              latencyMs: res.latencyMs,
              isFreeTier: true,
              estimatedSpendSar: 0,
              spendLimitSar: 0,
              failoverOccurred: attempts.some((a) => a.outcome !== 'success'),
              failoverNoteAr: chatgptUnavailableNote || undefined,
              enginePreferenceUsed: effectivePref,
              taskComplexity,
              evidenceVerificationNoteAr: EVIDENCE_VERIFICATION_NOTE_AR,
              attempts,
            },
          };
        } catch (err) {
          lastError = err;
          const eObj = err as { httpStatus?: number; retryAfterSeconds?: number | null };
          recordProviderFailure('cerebras', err, eObj.httpStatus, eObj.retryAfterSeconds);
          attempts.push({
            providerId: 'cerebras',
            providerName: st.nameAr,
            modelId,
            outcome: 'failed',
            reason: sanitizeSecretError(err instanceof Error ? err.message : String(err)).slice(0, 140),
            latencyMs: Date.now() - startedAt,
          });
          if (eObj.httpStatus === 401 || eObj.httpStatus === 403) break;
        }
      }
      continue;
    }

    if (pid === 'huggingface') {
      const apiKey = getProviderApiKey('huggingface');
      if (!apiKey) continue;
      const models = getModelsForTask({
        providerId: 'huggingface',
        needsVision: false,
        taskComplexity,
        preferredModelId: effectiveModelPref,
        limit: 2,
      });
      for (const modelId of models) {
        const startedAt = Date.now();
        try {
          const res = await callOpenAiCompatibleJson<T>({
            providerId: 'huggingface',
            endpoint: 'https://router.huggingface.co/v1/chat/completions',
            apiKey,
            modelId,
            messages: [
              { role: 'system', content: `${options.systemPrompt}\nReturn ONLY valid JSON.` },
              { role: 'user', content: options.userPrompt },
            ],
            timeoutMs,
            jsonMode: false,
          });
          attempts.push({
            providerId: 'huggingface',
            providerName: st.nameAr,
            modelId,
            outcome: 'success',
            latencyMs: res.latencyMs,
          });
          return {
            data: res.data,
            meta: {
              providerId: 'huggingface',
              providerName: st.nameAr,
              modelId,
              latencyMs: res.latencyMs,
              isFreeTier: true,
              estimatedSpendSar: 0,
              spendLimitSar: 0,
              failoverOccurred: attempts.some((a) => a.outcome !== 'success'),
              failoverNoteAr: chatgptUnavailableNote || undefined,
              enginePreferenceUsed: effectivePref,
              taskComplexity,
              evidenceVerificationNoteAr: EVIDENCE_VERIFICATION_NOTE_AR,
              attempts,
            },
          };
        } catch (err) {
          lastError = err;
          const eObj = err as { httpStatus?: number; retryAfterSeconds?: number | null };
          recordProviderFailure('huggingface', err, eObj.httpStatus, eObj.retryAfterSeconds);
          attempts.push({
            providerId: 'huggingface',
            providerName: st.nameAr,
            modelId,
            outcome: 'failed',
            reason: sanitizeSecretError(err instanceof Error ? err.message : String(err)).slice(0, 140),
            latencyMs: Date.now() - startedAt,
          });
          if (eObj.httpStatus === 401 || eObj.httpStatus === 403) break;
        }
      }
    }
  }

  throw lastError || new Error('ALL_FREE_PROVIDERS_UNAVAILABLE');
}

async function callOpenAiDedicatedVisionJson<T>(options: {
  openAiVisionContent: unknown[];
  systemPrompt: string;
  timeoutMs: number;
}): Promise<{ data: T; modelId: string; latencyMs: number }> {
  const apiKey = getProviderApiKey('openai');
  if (!apiKey) {
    throw new Error('OPENAI_NOT_CONFIGURED: OPENAI_API_KEY is missing.');
  }
  let lastErr: unknown = null;
  for (const modelId of OPENAI_VISION_MODELS) {
    try {
      const res = await callOpenAiCompatibleJson<T>({
        providerId: 'openai',
        endpoint: 'https://api.openai.com/v1/chat/completions',
        apiKey,
        modelId,
        messages: [
          { role: 'system', content: `${options.systemPrompt}\nReturn ONLY valid JSON.` },
          { role: 'user', content: options.openAiVisionContent },
        ],
        timeoutMs: options.timeoutMs,
      });
      return { data: res.data, modelId, latencyMs: res.latencyMs };
    } catch (err) {
      lastErr = err;
      const eObj = err as { httpStatus?: number; retryAfterSeconds?: number | null };
      recordProviderFailure('openai', err, eObj.httpStatus, eObj.retryAfterSeconds);
      if (eObj.httpStatus === 401 || eObj.httpStatus === 403 || eObj.httpStatus === 402) break;
      const lowMsg = err instanceof Error ? err.message.toLowerCase() : '';
      if (lowMsg.includes('insufficient_quota')) break;
    }
  }
  throw lastErr || new Error('OPENAI_VISION_UNAVAILABLE');
}

export async function routeFreeAiVisionJson<T>(options: {
  images: Array<{ mimeType: string; dataBase64: string; label?: string }>;
  systemPrompt: string;
  userPrompt: string;
  geminiCaller: (ai: GoogleGenAI, modelId: string) => Promise<string | undefined>;
  timeoutMs?: number;
  enginePreference?: AiEnginePreference;
  taskComplexity?: AiTaskComplexity;
  preferredModelId?: string | 'auto';
  excludeProviders?: FreeProviderId[];
  mergeCombinedResults?: (primary: T, secondary: T) => { data: T; comparisonNoteAr?: string };
}): Promise<{ data: T; meta: AiExecutionMeta }> {
  const timeoutMs = options.timeoutMs ?? 38_000;
  const effectivePref = options.enginePreference || defaultEnginePreference;
  const taskComplexity: AiTaskComplexity = options.taskComplexity || 'standard';
  const effectiveModelPref = options.preferredModelId || preferredModelId;

  const openAiVisionContent = [
    { type: 'text', text: options.userPrompt },
    ...options.images.slice(0, 5).map((img, i) => ({
      type: 'image_url',
      image_url: {
        url: `data:${img.mimeType};base64,${img.dataBase64}`,
        detail: i === 0 ? 'high' : 'auto',
      },
    })),
  ];

  if (effectivePref === 'combined' && !(options.excludeProviders && options.excludeProviders.length > 0)) {
    const startedCombined = Date.now();
    const openaiConfigured = isProviderConfigured('openai');
    const secondaryVisionCandidates = (
      ['groq', 'cloudflare', 'openrouter', 'huggingface'] as FreeProviderId[]
    ).filter((id) => isProviderConfigured(id) && providerStates[id].supportsVision);

    if (openaiConfigured || secondaryVisionCandidates.length > 0) {
      const excludePrimary: FreeProviderId[] = openaiConfigured
        ? ['openai']
        : [secondaryVisionCandidates[0]];

      const primaryPromise = routeFreeAiVisionJson<T>({
        ...options,
        enginePreference: 'gemini',
        excludeProviders: excludePrimary,
      });
      const secondaryPromise = openaiConfigured
        ? callOpenAiDedicatedVisionJson<T>({
            openAiVisionContent,
            systemPrompt: options.systemPrompt,
            timeoutMs,
          }).then((oRes) => ({
            data: oRes.data,
            meta: {
              providerId: 'openai' as FreeProviderId,
              providerName: providerStates.openai.nameAr,
              modelId: oRes.modelId,
              latencyMs: oRes.latencyMs,
              isFreeTier: false,
              estimatedSpendSar: null,
              spendLimitSar: 0 as const,
              failoverOccurred: false,
              attempts: [
                {
                  providerId: 'openai' as FreeProviderId,
                  providerName: providerStates.openai.nameAr,
                  modelId: oRes.modelId,
                  outcome: 'success' as const,
                  latencyMs: oRes.latencyMs,
                },
              ],
            } satisfies AiExecutionMeta,
          }))
        : routeFreeAiVisionJson<T>({
            ...options,
            enginePreference: 'auto',
            excludeProviders: ['gemini', 'openai'],
            preferredModelId: 'auto',
          });

      const [primarySettled, secondarySettled] = await Promise.allSettled([
        primaryPromise,
        secondaryPromise,
      ]);

      if (primarySettled.status === 'fulfilled' && secondarySettled.status === 'fulfilled') {
        const pRes = primarySettled.value;
        const sRes = secondarySettled.value;
        const customMerged = options.mergeCombinedResults
          ? options.mergeCombinedResults(pRes.data, sRes.data)
          : {
              data: mergeCombinedObjectsGeneric(pRes.data, sRes.data),
              comparisonNoteAr: `تمت مطابقة قراءة العبوة بين ${pRes.meta.providerName} (${pRes.meta.modelId}) و${sRes.meta.providerName} (${sRes.meta.modelId}).`,
            };
        const allFree = pRes.meta.isFreeTier && sRes.meta.isFreeTier;
        return {
          data: customMerged.data,
          meta: {
            providerId: pRes.meta.providerId,
            providerName: `${pRes.meta.providerName} + ${sRes.meta.providerName}`,
            modelId: `${pRes.meta.modelId} + ${sRes.meta.modelId}`,
            latencyMs: Date.now() - startedCombined,
            isFreeTier: allFree,
            estimatedSpendSar: allFree ? 0 : null,
            spendLimitSar: 0,
            failoverOccurred: pRes.meta.failoverOccurred,
            failoverNoteAr: pRes.meta.failoverNoteAr,
            enginePreferenceUsed: 'combined',
            taskComplexity,
            enginesUsed: [
              {
                providerId: pRes.meta.providerId,
                providerName: pRes.meta.providerName,
                modelId: pRes.meta.modelId,
                latencyMs: pRes.meta.latencyMs,
                isFreeTier: pRes.meta.isFreeTier,
              },
              {
                providerId: sRes.meta.providerId,
                providerName: sRes.meta.providerName,
                modelId: sRes.meta.modelId,
                latencyMs: sRes.meta.latencyMs,
                isFreeTier: sRes.meta.isFreeTier,
              },
            ],
            combinedComparisonNoteAr: customMerged.comparisonNoteAr,
            evidenceVerificationNoteAr: EVIDENCE_VERIFICATION_NOTE_AR,
            attempts: [...pRes.meta.attempts, ...sRes.meta.attempts],
          },
        };
      }

      if (primarySettled.status === 'fulfilled') {
        const pRes = primarySettled.value;
        const secErrReason = sanitizeSecretError(
          secondarySettled.status === 'rejected'
            ? secondarySettled.reason instanceof Error
              ? secondarySettled.reason.message
              : String(secondarySettled.reason)
            : 'تعذر الاتصال'
        ).slice(0, 140);
        return {
          data: pRes.data,
          meta: {
            ...pRes.meta,
            failoverOccurred: true,
            failoverNoteAr: `قراءة الصور بالوضع المشترك: اعتمدت على ${pRes.meta.providerName} (${secErrReason}).`,
            enginePreferenceUsed: 'combined',
            taskComplexity,
            evidenceVerificationNoteAr: EVIDENCE_VERIFICATION_NOTE_AR,
          },
        };
      }

      if (secondarySettled.status === 'fulfilled') {
        const sRes = secondarySettled.value;
        return {
          data: sRes.data,
          meta: {
            ...sRes.meta,
            failoverOccurred: true,
            failoverNoteAr: `اكتملت قراءة الصور عبر ${sRes.meta.providerName} (${sRes.meta.modelId}) بعد تعذر محرك الرؤية الأساسي مؤقتاً.`,
            enginePreferenceUsed: 'combined',
            taskComplexity,
            enginesUsed: [
              {
                providerId: sRes.meta.providerId,
                providerName: sRes.meta.providerName,
                modelId: sRes.meta.modelId,
                latencyMs: sRes.meta.latencyMs,
                isFreeTier: sRes.meta.isFreeTier,
              },
            ],
            evidenceVerificationNoteAr: EVIDENCE_VERIFICATION_NOTE_AR,
          },
        };
      }

      throw primarySettled.reason || secondarySettled.reason || new Error('ALL_VISION_PROVIDERS_UNAVAILABLE');
    }
  }

  const order = getOrderedProviders(true, effectivePref, {
    excludeProviders: options.excludeProviders,
    preferredModelId: effectiveModelPref,
  });
  const attempts: AiExecutionTraceItem[] = [];
  let lastError: unknown = null;
  let chatgptUnavailableNote = '';

  if (effectivePref === 'chatgpt' && !isProviderConfigured('openai')) {
    chatgptUnavailableNote =
      'مفتاح OPENAI_API_KEY غير مفعّل في الخادم — تم التبديل تلقائياً لمحرك الرؤية المجاني المتاح.';
    attempts.push({
      providerId: 'openai',
      providerName: providerStates.openai.nameAr,
      modelId: providerStates.openai.visionModel || OPENAI_VISION_MODELS[0],
      outcome: 'skipped',
      reason: 'OPENAI_API_KEY غير مضاف في الخادم',
    });
  }

  if (order.length === 0) {
    throw Object.assign(
      new Error('لا يوجد أي محرك رؤية مهيأ حالياً في إعدادات الخادم.'),
      { code: 'AI_NOT_CONFIGURED', statusCode: 503 }
    );
  }

  for (const pid of order) {
    const st = providerStates[pid];

    if (pid === 'openai') {
      const apiKey = getProviderApiKey('openai');
      if (!apiKey) continue;
      const models = getModelsForTask({
        providerId: 'openai',
        needsVision: true,
        taskComplexity,
        preferredModelId: effectiveModelPref,
      });
      for (const modelId of models) {
        const startedAt = Date.now();
        try {
          const res = await callOpenAiCompatibleJson<T>({
            providerId: 'openai',
            endpoint: 'https://api.openai.com/v1/chat/completions',
            apiKey,
            modelId,
            messages: [
              { role: 'system', content: `${options.systemPrompt}\nReturn ONLY valid JSON.` },
              { role: 'user', content: openAiVisionContent },
            ],
            timeoutMs,
          });
          attempts.push({
            providerId: 'openai',
            providerName: st.nameAr,
            modelId,
            outcome: 'success',
            latencyMs: res.latencyMs,
          });
          return {
            data: res.data,
            meta: {
              providerId: 'openai',
              providerName: st.nameAr,
              modelId,
              latencyMs: res.latencyMs,
              isFreeTier: false,
              estimatedSpendSar: null,
              spendLimitSar: 0,
              failoverOccurred: attempts.some((a) => a.outcome !== 'success'),
              enginePreferenceUsed: effectivePref,
              taskComplexity,
              evidenceVerificationNoteAr: EVIDENCE_VERIFICATION_NOTE_AR,
              enginesUsed: [
                {
                  providerId: 'openai',
                  providerName: st.nameAr,
                  modelId,
                  latencyMs: res.latencyMs,
                  isFreeTier: false,
                },
              ],
              attempts,
            },
          };
        } catch (err) {
          lastError = err;
          const eObj = err as { httpStatus?: number; retryAfterSeconds?: number | null };
          recordProviderFailure('openai', err, eObj.httpStatus, eObj.retryAfterSeconds);
          attempts.push({
            providerId: 'openai',
            providerName: st.nameAr,
            modelId,
            outcome: 'failed',
            reason: sanitizeSecretError(err instanceof Error ? err.message : String(err)).slice(0, 140),
            latencyMs: Date.now() - startedAt,
          });
          if (eObj.httpStatus === 401 || eObj.httpStatus === 403 || eObj.httpStatus === 402) break;
          const lowMsg = err instanceof Error ? err.message.toLowerCase() : '';
          if (lowMsg.includes('insufficient_quota')) break;
        }
      }
      if (effectivePref === 'chatgpt') {
        chatgptUnavailableNote =
          st.status === 'quota_exhausted'
            ? 'رصيد OpenAI API غير متوفر أو مستنفد — تم التبديل التلقائي لمحرك رؤية مجاني.'
            : 'تعذر استخدام ChatGPT Vision حالياً — تم التحويل تلقائياً لمحرك بديل.';
      }
      continue;
    }

    if (pid === 'gemini') {
      const ai = getGeminiFreeClient();
      if (!ai) continue;
      const models = getModelsForTask({
        providerId: 'gemini',
        needsVision: true,
        taskComplexity,
        preferredModelId: effectiveModelPref,
      });
      for (const modelId of models) {
        const startedAt = Date.now();
        try {
          assertZeroSpendAllowed('gemini', modelId);
          const rawText = await Promise.race([
            options.geminiCaller(ai, modelId),
            new Promise<never>((_, rej) =>
              setTimeout(() => rej(new Error('AI_TIMEOUT: Gemini vision timed out')), timeoutMs)
            ),
          ]);
          const parsed = parseJsonStrict<T>(rawText);
          if (!parsed) throw new Error(`INVALID_JSON_RESPONSE from gemini:${modelId}`);
          const latencyMs = Date.now() - startedAt;
          recordProviderSuccess('gemini', modelId, latencyMs);
          attempts.push({
            providerId: 'gemini',
            providerName: st.nameAr,
            modelId,
            outcome: 'success',
            latencyMs,
          });
          return {
            data: parsed,
            meta: {
              providerId: 'gemini',
              providerName: st.nameAr,
              modelId,
              latencyMs,
              isFreeTier: true,
              estimatedSpendSar: 0,
              spendLimitSar: 0,
              failoverOccurred: attempts.some((a) => a.outcome !== 'success'),
              failoverNoteAr: chatgptUnavailableNote || undefined,
              enginePreferenceUsed: effectivePref,
              taskComplexity,
              evidenceVerificationNoteAr: EVIDENCE_VERIFICATION_NOTE_AR,
              attempts,
            },
          };
        } catch (err) {
          lastError = err;
          recordProviderFailure('gemini', err);
          attempts.push({
            providerId: 'gemini',
            providerName: st.nameAr,
            modelId,
            outcome: 'failed',
            reason: sanitizeSecretError(err instanceof Error ? err.message : String(err)).slice(0, 140),
            latencyMs: Date.now() - startedAt,
          });
        }
      }
      continue;
    }

    if (pid === 'groq') {
      const apiKey = getProviderApiKey('groq');
      if (!apiKey) continue;
      const models = getModelsForTask({
        providerId: 'groq',
        needsVision: true,
        taskComplexity,
        preferredModelId: effectiveModelPref,
        limit: 3,
      });
      for (const modelId of models) {
        const startedAt = Date.now();
        try {
          const res = await callOpenAiCompatibleJson<T>({
            providerId: 'groq',
            endpoint: 'https://api.groq.com/openai/v1/chat/completions',
            apiKey,
            modelId,
            messages: [
              { role: 'system', content: `${options.systemPrompt}\nReturn ONLY valid JSON.` },
              { role: 'user', content: openAiVisionContent },
            ],
            timeoutMs,
          });
          attempts.push({
            providerId: 'groq',
            providerName: st.nameAr,
            modelId,
            outcome: 'success',
            latencyMs: res.latencyMs,
          });
          return {
            data: res.data,
            meta: {
              providerId: 'groq',
              providerName: st.nameAr,
              modelId,
              latencyMs: res.latencyMs,
              isFreeTier: true,
              estimatedSpendSar: 0,
              spendLimitSar: 0,
              failoverOccurred: attempts.some((a) => a.outcome !== 'success'),
              failoverNoteAr: chatgptUnavailableNote || undefined,
              enginePreferenceUsed: effectivePref,
              taskComplexity,
              evidenceVerificationNoteAr: EVIDENCE_VERIFICATION_NOTE_AR,
              attempts,
            },
          };
        } catch (err) {
          lastError = err;
          const eObj = err as { httpStatus?: number; retryAfterSeconds?: number | null };
          recordProviderFailure('groq', err, eObj.httpStatus, eObj.retryAfterSeconds);
          attempts.push({
            providerId: 'groq',
            providerName: st.nameAr,
            modelId,
            outcome: 'failed',
            reason: sanitizeSecretError(err instanceof Error ? err.message : String(err)).slice(0, 140),
            latencyMs: Date.now() - startedAt,
          });
          if (eObj.httpStatus === 401 || eObj.httpStatus === 403) break;
        }
      }
      continue;
    }

    if (pid === 'cloudflare') {
      const accountId = getCloudflareAccountId();
      const apiToken = getProviderApiKey('cloudflare');
      if (!accountId || !apiToken) continue;
      const models = getModelsForTask({
        providerId: 'cloudflare',
        needsVision: true,
        taskComplexity,
        preferredModelId: effectiveModelPref,
        limit: 3,
      });
      for (const modelId of models) {
        const startedAt = Date.now();
        try {
          const res = await callOpenAiCompatibleJson<T>({
            providerId: 'cloudflare',
            endpoint: `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/v1/chat/completions`,
            apiKey: apiToken,
            modelId,
            messages: [
              { role: 'system', content: `${options.systemPrompt}\nReturn ONLY valid JSON without markdown.` },
              { role: 'user', content: openAiVisionContent },
            ],
            timeoutMs,
            jsonMode: false,
          });
          attempts.push({
            providerId: 'cloudflare',
            providerName: st.nameAr,
            modelId,
            outcome: 'success',
            latencyMs: res.latencyMs,
          });
          return {
            data: res.data,
            meta: {
              providerId: 'cloudflare',
              providerName: st.nameAr,
              modelId,
              latencyMs: res.latencyMs,
              isFreeTier: true,
              estimatedSpendSar: 0,
              spendLimitSar: 0,
              failoverOccurred: attempts.some((a) => a.outcome !== 'success'),
              failoverNoteAr: chatgptUnavailableNote || undefined,
              enginePreferenceUsed: effectivePref,
              taskComplexity,
              evidenceVerificationNoteAr: EVIDENCE_VERIFICATION_NOTE_AR,
              attempts,
            },
          };
        } catch (err) {
          lastError = err;
          const eObj = err as { httpStatus?: number; retryAfterSeconds?: number | null };
          recordProviderFailure('cloudflare', err, eObj.httpStatus, eObj.retryAfterSeconds);
          attempts.push({
            providerId: 'cloudflare',
            providerName: st.nameAr,
            modelId,
            outcome: 'failed',
            reason: sanitizeSecretError(err instanceof Error ? err.message : String(err)).slice(0, 140),
            latencyMs: Date.now() - startedAt,
          });
          if (eObj.httpStatus === 401 || eObj.httpStatus === 403) break;
        }
      }
      continue;
    }

    if (pid === 'openrouter') {
      const apiKey = getProviderApiKey('openrouter');
      if (!apiKey) continue;
      const catalog = await refreshOpenRouterFreeCatalog();
      const models = getModelsForTask({
        providerId: 'openrouter',
        needsVision: true,
        taskComplexity,
        preferredModelId: effectiveModelPref,
        dynamicList: catalog.visionModels,
        limit: 4,
      });
      for (const modelId of models) {
        const startedAt = Date.now();
        try {
          const res = await callOpenAiCompatibleJson<T>({
            providerId: 'openrouter',
            endpoint: 'https://openrouter.ai/api/v1/chat/completions',
            apiKey,
            modelId,
            messages: [
              { role: 'system', content: `${options.systemPrompt}\nReturn ONLY valid JSON.` },
              { role: 'user', content: openAiVisionContent },
            ],
            timeoutMs,
            extraHeaders: {
              'HTTP-Referer': process.env.APP_URL || 'https://pharmacology.app',
              'X-Title': 'Pharmacology Drug Encyclopedia',
            },
          });
          attempts.push({
            providerId: 'openrouter',
            providerName: st.nameAr,
            modelId,
            outcome: 'success',
            latencyMs: res.latencyMs,
          });
          return {
            data: res.data,
            meta: {
              providerId: 'openrouter',
              providerName: st.nameAr,
              modelId,
              latencyMs: res.latencyMs,
              isFreeTier: true,
              estimatedSpendSar: 0,
              spendLimitSar: 0,
              failoverOccurred: attempts.some((a) => a.outcome !== 'success'),
              failoverNoteAr: chatgptUnavailableNote || undefined,
              enginePreferenceUsed: effectivePref,
              taskComplexity,
              evidenceVerificationNoteAr: EVIDENCE_VERIFICATION_NOTE_AR,
              attempts,
            },
          };
        } catch (err) {
          lastError = err;
          const eObj = err as { httpStatus?: number; retryAfterSeconds?: number | null };
          recordProviderFailure('openrouter', err, eObj.httpStatus, eObj.retryAfterSeconds);
          attempts.push({
            providerId: 'openrouter',
            providerName: st.nameAr,
            modelId,
            outcome: 'failed',
            reason: sanitizeSecretError(err instanceof Error ? err.message : String(err)).slice(0, 140),
            latencyMs: Date.now() - startedAt,
          });
          if (eObj.httpStatus === 401 || eObj.httpStatus === 403) break;
        }
      }
      continue;
    }

    if (pid === 'huggingface') {
      const apiKey = getProviderApiKey('huggingface');
      if (!apiKey) continue;
      const models = getModelsForTask({
        providerId: 'huggingface',
        needsVision: true,
        taskComplexity,
        preferredModelId: effectiveModelPref,
        limit: 2,
      });
      for (const modelId of models) {
        const startedAt = Date.now();
        try {
          const res = await callOpenAiCompatibleJson<T>({
            providerId: 'huggingface',
            endpoint: 'https://router.huggingface.co/v1/chat/completions',
            apiKey,
            modelId,
            messages: [
              { role: 'system', content: `${options.systemPrompt}\nReturn ONLY valid JSON.` },
              { role: 'user', content: openAiVisionContent },
            ],
            timeoutMs,
            jsonMode: false,
          });
          attempts.push({
            providerId: 'huggingface',
            providerName: st.nameAr,
            modelId,
            outcome: 'success',
            latencyMs: res.latencyMs,
          });
          return {
            data: res.data,
            meta: {
              providerId: 'huggingface',
              providerName: st.nameAr,
              modelId,
              latencyMs: res.latencyMs,
              isFreeTier: true,
              estimatedSpendSar: 0,
              spendLimitSar: 0,
              failoverOccurred: attempts.some((a) => a.outcome !== 'success'),
              failoverNoteAr: chatgptUnavailableNote || undefined,
              enginePreferenceUsed: effectivePref,
              taskComplexity,
              evidenceVerificationNoteAr: EVIDENCE_VERIFICATION_NOTE_AR,
              attempts,
            },
          };
        } catch (err) {
          lastError = err;
          const eObj = err as { httpStatus?: number; retryAfterSeconds?: number | null };
          recordProviderFailure('huggingface', err, eObj.httpStatus, eObj.retryAfterSeconds);
          attempts.push({
            providerId: 'huggingface',
            providerName: st.nameAr,
            modelId,
            outcome: 'failed',
            reason: sanitizeSecretError(err instanceof Error ? err.message : String(err)).slice(0, 140),
            latencyMs: Date.now() - startedAt,
          });
          if (eObj.httpStatus === 401 || eObj.httpStatus === 403) break;
        }
      }
    }
  }

  throw lastError || new Error('ALL_FREE_VISION_PROVIDERS_UNAVAILABLE');
}

export async function testSingleFreeProvider(providerId: FreeProviderId): Promise<{
  ok: boolean;
  provider: ProviderStatusSummary;
  sampleDrug?: string;
  latencyMs: number;
  messageAr: string;
}> {
  if (!isProviderConfigured(providerId)) {
    return {
      ok: false,
      provider: getProviderSummary(providerId),
      latencyMs: 0,
      messageAr: `المزود غير مفعّل بعد — يرجى إضافة ${providerStates[providerId].envVarName} في متغيرات الخادم (Settings > Secrets).`,
    };
  }

  const testPrompt =
    'Return ONLY valid JSON: {"ok":true,"drug":"Paracetamol","class":"Analgesic and Antipyretic"}.';
  const startedAt = Date.now();

  try {
    if (providerId === 'gemini') {
      const ai = getGeminiFreeClient();
      if (!ai) throw new Error('GEMINI_API_KEY missing');
      let lastGeminiErr: unknown = null;
      for (const modelId of FREE_GEMINI_MODELS) {
        try {
          assertZeroSpendAllowed('gemini', modelId);
          const res = await Promise.race([
            ai.models.generateContent({
              model: modelId,
              contents: testPrompt,
              config: { responseMimeType: 'application/json' },
            }),
            new Promise<never>((_, rej) =>
              setTimeout(() => rej(new Error('AI_TIMEOUT: Test timed out')), 14_000)
            ),
          ]);
          const parsed = parseJsonStrict<{ drug?: string }>(res.text);
          const latencyMs = Date.now() - startedAt;
          recordProviderSuccess('gemini', modelId, latencyMs);
          return {
            ok: true,
            provider: getProviderSummary('gemini'),
            sampleDrug: parsed?.drug || 'Paracetamol',
            latencyMs,
            messageAr: `متصل بنجاح ضمن الحصة المجانية (${modelId}) خلال ${latencyMs} مللي ثانية.`,
          };
        } catch (err) {
          lastGeminiErr = err;
          recordProviderFailure('gemini', err);
        }
      }
      throw lastGeminiErr;
    }

    if (providerId === 'openai') {
      const apiKey = getProviderApiKey('openai');
      if (!apiKey) throw new Error('OPENAI_API_KEY missing');
      let lastOpenAiErr: unknown = null;
      for (const modelId of OPENAI_TEXT_MODELS) {
        try {
          const res = await callOpenAiCompatibleJson<{ drug?: string }>({
            providerId: 'openai',
            endpoint: 'https://api.openai.com/v1/chat/completions',
            apiKey,
            modelId,
            messages: [{ role: 'user', content: testPrompt }],
            timeoutMs: 14_000,
          });
          return {
            ok: true,
            provider: getProviderSummary('openai'),
            sampleDrug: res.data?.drug || 'Paracetamol',
            latencyMs: res.latencyMs,
            messageAr: `متصل بنجاح عبر ChatGPT / OpenAI (${modelId}) خلال ${res.latencyMs} مللي ثانية.`,
          };
        } catch (err) {
          lastOpenAiErr = err;
          const eObj = err as { httpStatus?: number; retryAfterSeconds?: number | null };
          recordProviderFailure('openai', err, eObj.httpStatus, eObj.retryAfterSeconds);
          if (eObj.httpStatus === 401 || eObj.httpStatus === 403 || eObj.httpStatus === 402) break;
          const lowMsg = err instanceof Error ? err.message.toLowerCase() : '';
          if (lowMsg.includes('insufficient_quota')) break;
        }
      }
      throw lastOpenAiErr;
    }

    if (providerId === 'groq') {
      const apiKey = getProviderApiKey('groq');
      const modelId = FREE_GROQ_TEXT_MODELS[0];
      const res = await callOpenAiCompatibleJson<{ drug?: string }>({
        providerId: 'groq',
        endpoint: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey,
        modelId,
        messages: [{ role: 'user', content: testPrompt }],
        timeoutMs: 14_000,
      });
      return {
        ok: true,
        provider: getProviderSummary('groq'),
        sampleDrug: res.data?.drug || 'Paracetamol',
        latencyMs: res.latencyMs,
        messageAr: `متصل بنجاح عبر Groq المجاني (${modelId}) خلال ${res.latencyMs} مللي ثانية.`,
      };
    }

    if (providerId === 'openrouter') {
      const apiKey = getProviderApiKey('openrouter');
      const catalog = await refreshOpenRouterFreeCatalog(true);
      await refreshOpenRouterKeyQuota();
      const modelId = catalog.textModels[0] || FREE_OPENROUTER_FALLBACK_TEXT[0];
      const res = await callOpenAiCompatibleJson<{ drug?: string }>({
        providerId: 'openrouter',
        endpoint: 'https://openrouter.ai/api/v1/chat/completions',
        apiKey,
        modelId,
        messages: [{ role: 'user', content: testPrompt }],
        timeoutMs: 16_000,
        extraHeaders: {
          'HTTP-Referer': process.env.APP_URL || 'https://pharmacology.app',
          'X-Title': 'Pharmacology Drug Encyclopedia',
        },
      });
      return {
        ok: true,
        provider: getProviderSummary('openrouter'),
        sampleDrug: res.data?.drug || 'Paracetamol',
        latencyMs: res.latencyMs,
        messageAr: `متصل بنجاح بنموذج مجاني (${modelId}) خلال ${res.latencyMs} مللي ثانية.`,
      };
    }

    if (providerId === 'cloudflare') {
      const accountId = getCloudflareAccountId();
      const apiToken = getProviderApiKey('cloudflare');
      const modelId = '@cf/meta/llama-3.1-8b-instruct-fp8';
      const res = await callOpenAiCompatibleJson<{ drug?: string }>({
        providerId: 'cloudflare',
        endpoint: `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/v1/chat/completions`,
        apiKey: apiToken,
        modelId,
        messages: [{ role: 'user', content: testPrompt }],
        timeoutMs: 16_000,
        jsonMode: false,
      });
      return {
        ok: true,
        provider: getProviderSummary('cloudflare'),
        sampleDrug: res.data?.drug || 'Paracetamol',
        latencyMs: res.latencyMs,
        messageAr: `متصل بنجاح عبر Cloudflare Workers AI (${modelId}) خلال ${res.latencyMs} مللي ثانية.`,
      };
    }

    if (providerId === 'cerebras') {
      const apiKey = getProviderApiKey('cerebras');
      const modelId = FREE_CEREBRAS_TEXT_MODELS[0];
      const res = await callOpenAiCompatibleJson<{ drug?: string }>({
        providerId: 'cerebras',
        endpoint: 'https://api.cerebras.ai/v1/chat/completions',
        apiKey,
        modelId,
        messages: [{ role: 'user', content: testPrompt }],
        timeoutMs: 14_000,
      });
      return {
        ok: true,
        provider: getProviderSummary('cerebras'),
        sampleDrug: res.data?.drug || 'Paracetamol',
        latencyMs: res.latencyMs,
        messageAr: `متصل بنجاح عبر Cerebras المجاني (${modelId}) خلال ${res.latencyMs} مللي ثانية.`,
      };
    }

    if (providerId === 'huggingface') {
      const apiKey = getProviderApiKey('huggingface');
      const modelId = FREE_HF_TEXT_MODELS[0];
      const res = await callOpenAiCompatibleJson<{ drug?: string }>({
        providerId: 'huggingface',
        endpoint: 'https://router.huggingface.co/v1/chat/completions',
        apiKey,
        modelId,
        messages: [{ role: 'user', content: testPrompt }],
        timeoutMs: 16_000,
        jsonMode: false,
      });
      return {
        ok: true,
        provider: getProviderSummary('huggingface'),
        sampleDrug: res.data?.drug || 'Paracetamol',
        latencyMs: res.latencyMs,
        messageAr: `متصل بنجاح عبر Hugging Face المجاني (${modelId}) خلال ${res.latencyMs} مللي ثانية.`,
      };
    }

    throw new Error('Unknown provider');
  } catch (err) {
    const eObj = err as { httpStatus?: number; retryAfterSeconds?: number | null };
    if (providerId !== 'gemini') {
      recordProviderFailure(providerId, err, eObj.httpStatus, eObj.retryAfterSeconds);
    }
    const summary = getProviderSummary(providerId);
    return {
      ok: false,
      provider: summary,
      latencyMs: Date.now() - startedAt,
      messageAr:
        summary.status === 'quota_exhausted'
          ? providerId === 'openai'
            ? 'رصيد OpenAI API غير متوفر أو مستنفد (insufficient_quota). يُرجى مراجعة رصيد API في OpenAI Platform؛ سيحوّل النظام الطلبات تلقائياً إلى Gemini.'
            : 'انتهت الحصة المجانية لهذا المزود مؤقتاً — سيحوّل النظام الطلبات تلقائياً للمزود البديل.'
          : summary.status === 'rate_limited'
            ? 'تم تجاوز حد الطلبات المؤقت لهذا المزود — الانتقال التلقائي مفعّل.'
            : summary.status === 'auth_error'
              ? `مفتاح ${summary.envVarName} غير صالح أو مرفوض من الخادم.`
              : `تعذر الاتصال حالياً: ${summary.lastError}`,
    };
  }
}

export function setRoutingPreferences(opts: {
  routingStrategy?: RoutingStrategy;
  preferredProvider?: FreeProviderId | 'auto';
  preferredModelId?: string | 'auto';
  defaultEnginePreference?: AiEnginePreference;
}): void {
  if (
    opts.routingStrategy &&
    ['auto', 'gemini_first', 'openai_first', 'groq_first', 'openrouter_first', 'cloudflare_first'].includes(
      opts.routingStrategy
    )
  ) {
    routingStrategy = opts.routingStrategy;
  }
  if (
    opts.preferredProvider &&
    ['auto', 'gemini', 'openai', 'groq', 'openrouter', 'cloudflare', 'cerebras', 'huggingface'].includes(
      opts.preferredProvider
    )
  ) {
    preferredProvider = opts.preferredProvider;
  }
  if (typeof opts.preferredModelId === 'string') {
    const clean = opts.preferredModelId.trim().slice(0, 120);
    if (clean === 'auto') {
      preferredModelId = 'auto';
    } else if (findCuratedModel(clean)) {
      preferredModelId = clean;
    }
  }
  if (
    opts.defaultEnginePreference &&
    ['auto', 'gemini', 'chatgpt', 'combined'].includes(opts.defaultEnginePreference)
  ) {
    defaultEnginePreference = opts.defaultEnginePreference;
  }
}

export function getProviderSummary(id: FreeProviderId): ProviderStatusSummary {
  const st = providerStates[id];
  const configured = isProviderConfigured(id);
  const now = Date.now();
  const cooldownRemainingSeconds =
    st.cooldownUntil > now ? Math.ceil((st.cooldownUntil - now) / 1000) : 0;

  let status: ProviderHealthStatus = st.status;
  if (!configured) {
    status = 'not_configured';
  } else if (cooldownRemainingSeconds === 0 && (status === 'rate_limited' || status === 'quota_exhausted')) {
    status = 'ready';
    st.status = 'ready';
    st.cooldownUntil = 0;
  }

  return {
    id: st.id,
    nameAr: st.nameAr,
    nameEn: st.nameEn,
    envVarName: st.envVarName,
    configured,
    status,
    activeModel: st.activeModel,
    visionModel: st.visionModel,
    fallbackModels: st.fallbackModels,
    supportsVision: st.supportsVision,
    supportsSearchGrounding: st.supportsSearchGrounding,
    isFreeTier: st.isFreeTier,
    billingTierAr: st.billingTierAr,
    freeTierBadge: st.freeTierBadge,
    cooldownRemainingSeconds,
    quota: st.quota,
    lastLatencyMs: st.lastLatencyMs,
    lastCheckedAt: st.lastCheckedAt,
    lastUsedAt: st.lastUsedAt,
    successCount: st.successCount,
    failoverCount: st.failoverCount,
    lastError: st.lastError,
  };
}

export async function getFreeAiRouterSnapshot(refreshCatalog = false): Promise<FreeAiRouterSnapshot> {
  const discoveryPromises: Promise<unknown>[] = [];
  if (refreshCatalog) {
    discoveryPromises.push(refreshOpenRouterFreeCatalog(false), refreshOpenRouterKeyQuota());
  } else if (!openRouterCatalogCache) {
    void refreshOpenRouterFreeCatalog(false);
  }

  const now = Date.now();
  const groqKey = getProviderApiKey('groq');
  if (groqKey && (refreshCatalog || now - lastGroqDiscoveryAt > OPENROUTER_CATALOG_TTL_MS)) {
    lastGroqDiscoveryAt = now;
    discoveryPromises.push(
      discoverGroqActiveModels(groqKey).then((list) => {
        if (list.length > 0) cachedGroqDiscoveredModels = list;
      })
    );
  }

  const cfAcc = getCloudflareAccountId();
  const cfTok = getProviderApiKey('cloudflare');
  if (cfAcc && cfTok && (refreshCatalog || now - lastCloudflareDiscoveryAt > OPENROUTER_CATALOG_TTL_MS)) {
    lastCloudflareDiscoveryAt = now;
    discoveryPromises.push(
      discoverCloudflareActiveModels(cfAcc, cfTok).then((list) => {
        if (list.length > 0) cachedCloudflareDiscoveredModels = list;
      })
    );
  }

  if (discoveryPromises.length > 0) {
    await Promise.allSettled(discoveryPromises);
  }

  const ordered = getOrderedProviders(false);
  const providerIds: FreeProviderId[] = [
    'gemini',
    'groq',
    'openrouter',
    'cloudflare',
    'openai',
    'cerebras',
    'huggingface',
  ];
  const summaries = providerIds.map((id) => getProviderSummary(id));
  const summaryMap = new Map<FreeProviderId, ProviderStatusSummary>(summaries.map((s) => [s.id, s]));

  const modelsCatalog: AiModelCatalogItem[] = CURATED_AI_MODELS.filter(
    (m) => !isModelDeprecatedOrBlocked(m.modelId)
  ).map((m) => {
    const pSum = summaryMap.get(m.providerId as FreeProviderId);
    return {
      modelId: m.modelId,
      providerId: m.providerId as FreeProviderId,
      providerNameAr: m.providerNameAr,
      labelAr: m.labelAr,
      family: m.family,
      tier: m.tier,
      supportsVision: m.supportsVision,
      isFreeTier: m.isFreeTier,
      configured: Boolean(pSum?.configured),
      status: pSum?.status || 'not_configured',
      lastLatencyMs: pSum?.lastLatencyMs ?? null,
      bestForAr: m.bestForAr,
      verificationStatus: m.verificationStatus,
    };
  });

  return {
    spendLimitSar: 0,
    estimatedSpendSar: 0,
    paidProvidersBlocked: true,
    blockedPaidAttempts,
    routingStrategy,
    preferredProvider,
    preferredModelId,
    defaultEnginePreference,
    openRouterFreeCatalogCount:
      openRouterCatalogCache?.allFreeIds.size ?? FREE_OPENROUTER_FALLBACK_TEXT.length,
    modelsCatalog,
    anyProviderConfigured: summaries.some((p) => p.configured),
    activePrimaryProvider: ordered[0] ?? null,
    providers: summaries,
    updatedAt: new Date().toISOString(),
  };
}

export function markGeminiExternalFailure(err: unknown): void {
  recordProviderFailure('gemini', err);
}

export function markGeminiExternalSuccess(modelId: string, latencyMs: number): void {
  recordProviderSuccess('gemini', modelId, latencyMs);
}

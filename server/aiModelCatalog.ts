export type CatalogProviderId =
  | 'gemini'
  | 'openai'
  | 'groq'
  | 'openrouter'
  | 'cloudflare'
  | 'cerebras'
  | 'huggingface';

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
  verificationStatus: 'verified_active' | 'discovered_live';
  bestForAr: string;
  fastPriority: number;
  standardPriority: number;
  complexPriority: number;
}

/**
 * Models that MUST NEVER be used because they are deprecated, removed, or paid-only.
 */
export const DEPRECATED_OR_BLOCKED_MODELS = new Set<string>([
  // Deprecated / prohibited Gemini models & paid Gemini models
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-pro',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-2.0-flash-thinking',
  'gemini-2.5-pro',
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
  // Deprecated Groq models
  'qwen/qwen3-32b',
  'meta-llama/llama-4-maverick-17b-128e-instruct',
  // Removed OpenRouter preview model
  'baidu/ernie-5.5-flash-preview:free',
  // Deprecated Cloudflare models
  '@cf/meta/llama-3.2-3b-instruct',
  '@cf/qwen/qwen3-30b-a3b-fp8',
  '@cf/qwen/qwq-32b',
]);

export const CURATED_AI_MODELS: readonly CuratedAiModelEntry[] = [
  // 1. Google Gemini API (Free Tier)
  {
    modelId: 'gemini-4-hydrogen',
    providerId: 'gemini',
    providerNameAr: 'Google Gemini (مجاني)',
    labelAr: 'Gemini 4 Hydrogen — متوازن ورؤية',
    family: 'Gemini',
    tier: 'balanced',
    supportsVision: true,
    supportsJsonMode: true,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'تحليل صور العبوات والأبحاث السريرية والترجمة الدوائية',
    fastPriority: 70,
    standardPriority: 100,
    complexPriority: 100,
  },
  {
    modelId: 'gemini-3.1-flash-lite',
    providerId: 'gemini',
    providerNameAr: 'Google Gemini (مجاني)',
    labelAr: 'Gemini 3.1 Flash Lite — سريع وخفيف',
    family: 'Gemini',
    tier: 'fast',
    supportsVision: true,
    supportsJsonMode: true,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'المهام السريعة واستخراج المصطلحات وكشف الحدود',
    fastPriority: 100,
    standardPriority: 82,
    complexPriority: 70,
  },

  // 2. Groq Cloud (Free Tier — GPT-OSS, Qwen, Llama)
  {
    modelId: 'openai/gpt-oss-120b',
    providerId: 'groq',
    providerNameAr: 'Groq Cloud (مجاني)',
    labelAr: 'Groq · GPT-OSS 120B (استنتاج عميق)',
    family: 'GPT-OSS',
    tier: 'complex',
    supportsVision: false,
    supportsJsonMode: true,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'التوليف الدوائي العميق ومقارنة المراجع والتداخلات',
    fastPriority: 65,
    standardPriority: 96,
    complexPriority: 100,
  },
  {
    modelId: 'openai/gpt-oss-20b',
    providerId: 'groq',
    providerNameAr: 'Groq Cloud (مجاني)',
    labelAr: 'Groq · GPT-OSS 20B (سريع جداً)',
    family: 'GPT-OSS',
    tier: 'fast',
    supportsVision: false,
    supportsJsonMode: true,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'استخراج JSON السريع والأسماء العلمية والمرادفات',
    fastPriority: 100,
    standardPriority: 85,
    complexPriority: 70,
  },
  {
    modelId: 'qwen/qwen3.8-27b',
    providerId: 'groq',
    providerNameAr: 'Groq Cloud (مجاني)',
    labelAr: 'Groq · Qwen 3.8 27B (رؤية + نصوص)',
    family: 'Qwen',
    tier: 'balanced',
    supportsVision: true,
    supportsJsonMode: true,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'فهم النصوص العربية والطبية وقراءة العبوات',
    fastPriority: 78,
    standardPriority: 94,
    complexPriority: 94,
  },
  {
    modelId: 'llama-3.3-70b-versatile',
    providerId: 'groq',
    providerNameAr: 'Groq Cloud (مجاني)',
    labelAr: 'Groq · Llama 3.3 70B Versatile',
    family: 'Llama',
    tier: 'balanced',
    supportsVision: false,
    supportsJsonMode: true,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'تنظيم الحقول السريرية والنشرات الدوائية بسرعة عالية',
    fastPriority: 80,
    standardPriority: 92,
    complexPriority: 92,
  },
  {
    modelId: 'meta-llama/llama-4-scout-17b-16e-instruct',
    providerId: 'groq',
    providerNameAr: 'Groq Cloud (مجاني)',
    labelAr: 'Groq · Llama 4 Scout 17B (رؤية)',
    family: 'Llama 4',
    tier: 'balanced',
    supportsVision: true,
    supportsJsonMode: true,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'قراءة صور عبوات الأدوية والباركود والنصوص المطبوعة',
    fastPriority: 82,
    standardPriority: 98,
    complexPriority: 90,
  },
  {
    modelId: 'llama-3.1-8b-instant',
    providerId: 'groq',
    providerNameAr: 'Groq Cloud (مجاني)',
    labelAr: 'Groq · Llama 3.1 8B Instant',
    family: 'Llama',
    tier: 'fast',
    supportsVision: false,
    supportsJsonMode: true,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'المهام الفورية القصيرة والتنسيق السريع',
    fastPriority: 95,
    standardPriority: 70,
    complexPriority: 55,
  },

  // 3. OpenRouter (:free & openrouter/free — $0.00 Only)
  {
    modelId: 'openrouter/free',
    providerId: 'openrouter',
    providerNameAr: 'OpenRouter (مجاني $0)',
    labelAr: 'OpenRouter · التوجيه التلقائي المجاني (openrouter/free)',
    family: 'Auto Router',
    tier: 'balanced',
    supportsVision: true,
    supportsJsonMode: true,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'اختيار أفضل نموذج مجاني متاح لحظياً بسعر 0$',
    fastPriority: 90,
    standardPriority: 92,
    complexPriority: 88,
  },
  {
    modelId: 'google/gemma-4-31b-it:free',
    providerId: 'openrouter',
    providerNameAr: 'OpenRouter (مجاني $0)',
    labelAr: 'OpenRouter · Gemma 4 31B (:free)',
    family: 'Gemma',
    tier: 'complex',
    supportsVision: true,
    supportsJsonMode: true,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'التحليل السريري المفصل والصور الدوائية مجاناً',
    fastPriority: 75,
    standardPriority: 100,
    complexPriority: 100,
  },
  {
    modelId: 'google/gemma-4-26b-a4b-it:free',
    providerId: 'openrouter',
    providerNameAr: 'OpenRouter (مجاني $0)',
    labelAr: 'OpenRouter · Gemma 4 26B A4B (:free)',
    family: 'Gemma',
    tier: 'balanced',
    supportsVision: true,
    supportsJsonMode: true,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'سرعة عالية مع دعم الرؤية وتنظيم الجداول الدوائية',
    fastPriority: 88,
    standardPriority: 95,
    complexPriority: 90,
  },
  {
    modelId: 'nvidia/nemotron-3-ultra-550b-a55b:free',
    providerId: 'openrouter',
    providerNameAr: 'OpenRouter (مجاني $0)',
    labelAr: 'OpenRouter · Nemotron 3 Ultra 550B (:free)',
    family: 'Nemotron',
    tier: 'complex',
    supportsVision: false,
    supportsJsonMode: true,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'الاستنتاج الطبي العميق وتلخيص التداخلات المعقدة',
    fastPriority: 55,
    standardPriority: 86,
    complexPriority: 98,
  },
  {
    modelId: 'nvidia/nemotron-3.5-super-vl:free',
    providerId: 'openrouter',
    providerNameAr: 'OpenRouter (مجاني $0)',
    labelAr: 'OpenRouter · Nemotron 3.5 Super VL (:free)',
    family: 'Nemotron',
    tier: 'balanced',
    supportsVision: true,
    supportsJsonMode: true,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'قراءة صور العبوات والبيانات المصورة',
    fastPriority: 72,
    standardPriority: 88,
    complexPriority: 86,
  },
  {
    modelId: 'nvidia/nemotron-3.5-lightning:free',
    providerId: 'openrouter',
    providerNameAr: 'OpenRouter (مجاني $0)',
    labelAr: 'OpenRouter · Nemotron 3.5 Lightning (:free)',
    family: 'Nemotron',
    tier: 'fast',
    supportsVision: false,
    supportsJsonMode: true,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'المهام السريعة وتوحيد المصطلحات العلمية',
    fastPriority: 96,
    standardPriority: 80,
    complexPriority: 72,
  },
  {
    modelId: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
    providerId: 'openrouter',
    providerNameAr: 'OpenRouter (مجاني $0)',
    labelAr: 'OpenRouter · Nemotron 3 Nano Omni 30B (:free)',
    family: 'Nemotron',
    tier: 'balanced',
    supportsVision: true,
    supportsJsonMode: true,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'الاستدلال متعدد الوسائط للنصوص والصور',
    fastPriority: 80,
    standardPriority: 84,
    complexPriority: 84,
  },
  {
    modelId: 'liquid/lfm-3-1.7b:free',
    providerId: 'openrouter',
    providerNameAr: 'OpenRouter (مجاني $0)',
    labelAr: 'OpenRouter · Liquid LFM-3 1.7B (:free)',
    family: 'LFM',
    tier: 'fast',
    supportsVision: false,
    supportsJsonMode: true,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'المهام الخفيفة الفورية واستخراج الأسماء الأولية',
    fastPriority: 94,
    standardPriority: 65,
    complexPriority: 50,
  },

  // 4. Cloudflare Workers AI (Free plan: 10,000 Neurons/day)
  {
    modelId: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    providerId: 'cloudflare',
    providerNameAr: 'Cloudflare Workers AI',
    labelAr: 'Cloudflare · Llama 3.3 70B FP8 Fast',
    family: 'Llama',
    tier: 'balanced',
    supportsVision: false,
    supportsJsonMode: false,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'تحليل النشرات الدوائية والترجمة العربية بسرعة عالية',
    fastPriority: 75,
    standardPriority: 100,
    complexPriority: 94,
  },
  {
    modelId: '@cf/qwen/qwen3.8-27b',
    providerId: 'cloudflare',
    providerNameAr: 'Cloudflare Workers AI',
    labelAr: 'Cloudflare · Qwen 3.8 27B (رؤية + نصوص)',
    family: 'Qwen',
    tier: 'balanced',
    supportsVision: true,
    supportsJsonMode: false,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'استنتاج عميق وقراءة الصور والنصوص الدوائية',
    fastPriority: 78,
    standardPriority: 95,
    complexPriority: 96,
  },
  {
    modelId: '@cf/deepseek-ai/deepseek-v4.1-flash-1017',
    providerId: 'cloudflare',
    providerNameAr: 'Cloudflare Workers AI',
    labelAr: 'Cloudflare · DeepSeek V4.1 Flash',
    family: 'DeepSeek',
    tier: 'complex',
    supportsVision: false,
    supportsJsonMode: false,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'الاستدلال الطبي العميق ومقارنة البيانات المرجعية',
    fastPriority: 72,
    standardPriority: 93,
    complexPriority: 100,
  },
  {
    modelId: '@cf/deepseek-ai/deepseek-v4-pro-0813',
    providerId: 'cloudflare',
    providerNameAr: 'Cloudflare Workers AI',
    labelAr: 'Cloudflare · DeepSeek V4 Pro',
    family: 'DeepSeek',
    tier: 'complex',
    supportsVision: false,
    supportsJsonMode: false,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'توليف المراجع السريرية والحركية الدوائية',
    fastPriority: 60,
    standardPriority: 88,
    complexPriority: 97,
  },
  {
    modelId: '@cf/deepseek-ai/deepseek-r1-distill-qwen-32b',
    providerId: 'cloudflare',
    providerNameAr: 'Cloudflare Workers AI',
    labelAr: 'Cloudflare · DeepSeek R1 Distill Qwen 32B',
    family: 'DeepSeek',
    tier: 'complex',
    supportsVision: false,
    supportsJsonMode: false,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'الاستنتاج المنطقي لموانع الاستخدام والجرعات الحرجة',
    fastPriority: 58,
    standardPriority: 84,
    complexPriority: 91,
  },
  {
    modelId: '@cf/meta/llama-4-scout-17b-16e-instruct',
    providerId: 'cloudflare',
    providerNameAr: 'Cloudflare Workers AI',
    labelAr: 'Cloudflare · Llama 4 Scout 17B (رؤية)',
    family: 'Llama 4',
    tier: 'balanced',
    supportsVision: true,
    supportsJsonMode: false,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'تحليل صور العبوات والباركود على حافة Cloudflare',
    fastPriority: 84,
    standardPriority: 98,
    complexPriority: 88,
  },
  {
    modelId: '@cf/meta/llama-3.1-8b-instruct-fp8',
    providerId: 'cloudflare',
    providerNameAr: 'Cloudflare Workers AI',
    labelAr: 'Cloudflare · Llama 3.1 8B FP8 Fast',
    family: 'Llama',
    tier: 'fast',
    supportsVision: false,
    supportsJsonMode: false,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'الاستجابات السريعة واستهلاك أقل لحصة Neurons اليومية',
    fastPriority: 100,
    standardPriority: 74,
    complexPriority: 60,
  },

  // 5. OpenAI ChatGPT API (Preserved)
  {
    modelId: 'gpt-4.1-nano',
    providerId: 'openai',
    providerNameAr: 'ChatGPT (OpenAI API)',
    labelAr: 'OpenAI · GPT-4.1 Nano',
    family: 'ChatGPT',
    tier: 'fast',
    supportsVision: true,
    supportsJsonMode: true,
    isFreeTier: false,
    verificationStatus: 'verified_active',
    bestForAr: 'أسرع وأوفر نموذج من OpenAI للمهام السريعة',
    fastPriority: 100,
    standardPriority: 92,
    complexPriority: 82,
  },
  {
    modelId: 'gpt-4o-mini',
    providerId: 'openai',
    providerNameAr: 'ChatGPT (OpenAI API)',
    labelAr: 'OpenAI · GPT-4o Mini (رؤية + نصوص)',
    family: 'ChatGPT',
    tier: 'balanced',
    supportsVision: true,
    supportsJsonMode: true,
    isFreeTier: false,
    verificationStatus: 'verified_active',
    bestForAr: 'تحليل الصور والبيانات السريرية بدقة متوازنة',
    fastPriority: 82,
    standardPriority: 100,
    complexPriority: 94,
  },
  {
    modelId: 'gpt-4.1-mini',
    providerId: 'openai',
    providerNameAr: 'ChatGPT (OpenAI API)',
    labelAr: 'OpenAI · GPT-4.1 Mini',
    family: 'ChatGPT',
    tier: 'complex',
    supportsVision: true,
    supportsJsonMode: true,
    isFreeTier: false,
    verificationStatus: 'verified_active',
    bestForAr: 'التحليل الطبي المفصل عبر OpenAI API',
    fastPriority: 74,
    standardPriority: 95,
    complexPriority: 100,
  },

  // 6. Cerebras Cloud (Preserved)
  {
    modelId: 'llama-3.3-70b',
    providerId: 'cerebras',
    providerNameAr: 'Cerebras Cloud (مجاني)',
    labelAr: 'Cerebras · Llama 3.3 70B',
    family: 'Llama',
    tier: 'balanced',
    supportsVision: false,
    supportsJsonMode: true,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'استجابة نصية فائقة السرعة للبيانات السريرية',
    fastPriority: 82,
    standardPriority: 100,
    complexPriority: 98,
  },
  {
    modelId: 'qwen-3-32b',
    providerId: 'cerebras',
    providerNameAr: 'Cerebras Cloud (مجاني)',
    labelAr: 'Cerebras · Qwen 3 32B',
    family: 'Qwen',
    tier: 'balanced',
    supportsVision: false,
    supportsJsonMode: true,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'معالجة عربية وإنجليزية دقيقة',
    fastPriority: 84,
    standardPriority: 92,
    complexPriority: 90,
  },
  {
    modelId: 'llama3.1-8b',
    providerId: 'cerebras',
    providerNameAr: 'Cerebras Cloud (مجاني)',
    labelAr: 'Cerebras · Llama 3.1 8B',
    family: 'Llama',
    tier: 'fast',
    supportsVision: false,
    supportsJsonMode: true,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'المهام النصية السريعة جداً',
    fastPriority: 100,
    standardPriority: 75,
    complexPriority: 60,
  },

  // 7. Hugging Face Router (Preserved)
  {
    modelId: 'Qwen/Qwen2.5-72B-Instruct',
    providerId: 'huggingface',
    providerNameAr: 'Hugging Face (مجاني)',
    labelAr: 'Hugging Face · Qwen 2.5 72B Instruct',
    family: 'Qwen',
    tier: 'complex',
    supportsVision: false,
    supportsJsonMode: false,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'محرك احتياطي قوي للترجمة والتحليل السريري',
    fastPriority: 70,
    standardPriority: 95,
    complexPriority: 100,
  },
  {
    modelId: 'meta-llama/Llama-3.3-70B-Instruct',
    providerId: 'huggingface',
    providerNameAr: 'Hugging Face (مجاني)',
    labelAr: 'Hugging Face · Llama 3.3 70B Instruct',
    family: 'Llama',
    tier: 'balanced',
    supportsVision: false,
    supportsJsonMode: false,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'تنظيم المعلومات الدوائية بالعربية والإنجليزية',
    fastPriority: 75,
    standardPriority: 90,
    complexPriority: 92,
  },
  {
    modelId: 'Qwen/Qwen2.5-VL-7B-Instruct',
    providerId: 'huggingface',
    providerNameAr: 'Hugging Face (مجاني)',
    labelAr: 'Hugging Face · Qwen 2.5 VL 7B (رؤية)',
    family: 'Qwen VL',
    tier: 'balanced',
    supportsVision: true,
    supportsJsonMode: false,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'قراءة احتياطية لصور العبوات الدوائية',
    fastPriority: 85,
    standardPriority: 95,
    complexPriority: 90,
  },
  {
    modelId: 'meta-llama/Llama-3.2-11B-Vision-Instruct',
    providerId: 'huggingface',
    providerNameAr: 'Hugging Face (مجاني)',
    labelAr: 'Hugging Face · Llama 3.2 11B Vision (رؤية)',
    family: 'Llama Vision',
    tier: 'balanced',
    supportsVision: true,
    supportsJsonMode: false,
    isFreeTier: true,
    verificationStatus: 'verified_active',
    bestForAr: 'بديل رؤية احتياطي لتحليل الملصقات',
    fastPriority: 80,
    standardPriority: 88,
    complexPriority: 84,
  },
] as const;

const curatedById = new Map<string, CuratedAiModelEntry>(
  CURATED_AI_MODELS.map((m) => [`${m.providerId}:${m.modelId}`, m])
);

const dynamicDiscoveredModels = new Map<string, CuratedAiModelEntry>();

export function isModelDeprecatedOrBlocked(modelId: string): boolean {
  const clean = modelId.trim();
  if (!clean) return true;
  if (DEPRECATED_OR_BLOCKED_MODELS.has(clean)) return true;
  if (/^gemini-(1\.5|2\.0)-/i.test(clean)) return true;
  return false;
}

export function isOpenRouterFreeModelId(modelId: string): boolean {
  const clean = modelId.trim();
  if (!clean || isModelDeprecatedOrBlocked(clean)) return false;
  return clean === 'openrouter/free' || clean.endsWith(':free');
}

export function findCuratedModel(modelId?: string | null): CuratedAiModelEntry | null {
  const clean = String(modelId || '').trim();
  if (!clean || clean === 'auto' || isModelDeprecatedOrBlocked(clean)) return null;
  for (const m of CURATED_AI_MODELS) {
    if (m.modelId === clean) return m;
  }
  for (const m of dynamicDiscoveredModels.values()) {
    if (m.modelId === clean) return m;
  }
  return null;
}

export function registerDiscoveredFreeModel(entry: {
  providerId: CatalogProviderId;
  modelId: string;
  supportsVision?: boolean;
  family?: string;
}): void {
  const clean = entry.modelId.trim();
  if (!clean || isModelDeprecatedOrBlocked(clean)) return;
  if (entry.providerId === 'openrouter' && !isOpenRouterFreeModelId(clean)) return;
  const key = `${entry.providerId}:${clean}`;
  if (curatedById.has(key) || dynamicDiscoveredModels.has(key)) return;

  const providerNameMap: Record<CatalogProviderId, string> = {
    gemini: 'Google Gemini (مجاني)',
    openai: 'ChatGPT (OpenAI API)',
    groq: 'Groq Cloud (مجاني)',
    openrouter: 'OpenRouter (مجاني $0)',
    cloudflare: 'Cloudflare Workers AI',
    cerebras: 'Cerebras Cloud (مجاني)',
    huggingface: 'Hugging Face (مجاني)',
  };

  dynamicDiscoveredModels.set(key, {
    modelId: clean,
    providerId: entry.providerId,
    providerNameAr: providerNameMap[entry.providerId],
    labelAr: `${entry.providerId.toUpperCase()} · ${clean}`,
    family: entry.family || 'Discovered',
    tier: /flash|instant|8b|1\.7b|20b|nano|lightning/i.test(clean)
      ? 'fast'
      : /120b|550b|ultra|pro|70b|72b|v4/i.test(clean)
        ? 'complex'
        : 'balanced',
    supportsVision: Boolean(entry.supportsVision),
    supportsJsonMode: entry.providerId !== 'cloudflare' && entry.providerId !== 'huggingface',
    isFreeTier: entry.providerId !== 'openai',
    verificationStatus: 'discovered_live',
    bestForAr: 'نموذج مكتشف تلقائياً من فهرس المزود النشط',
    fastPriority: 55,
    standardPriority: 60,
    complexPriority: 60,
  });
}

export function getAllowedModelSetForProvider(providerId: CatalogProviderId): Set<string> {
  const set = new Set<string>();
  for (const m of CURATED_AI_MODELS) {
    if (m.providerId === providerId && !isModelDeprecatedOrBlocked(m.modelId)) {
      set.add(m.modelId);
    }
  }
  for (const m of dynamicDiscoveredModels.values()) {
    if (m.providerId === providerId && !isModelDeprecatedOrBlocked(m.modelId)) {
      set.add(m.modelId);
    }
  }
  return set;
}

export function getModelsForTask(options: {
  providerId: CatalogProviderId;
  needsVision: boolean;
  taskComplexity?: AiTaskComplexity;
  preferredModelId?: string | 'auto' | null;
  dynamicList?: string[];
  limit?: number;
}): string[] {
  const complexity: AiTaskComplexity = options.taskComplexity || 'standard';
  const baseCandidates = CURATED_AI_MODELS.filter(
    (m) =>
      m.providerId === options.providerId &&
      (!options.needsVision || m.supportsVision) &&
      !isModelDeprecatedOrBlocked(m.modelId)
  );

  const scored = [...baseCandidates].sort((a, b) => {
    const scoreA =
      complexity === 'fast'
        ? a.fastPriority
        : complexity === 'complex'
          ? a.complexPriority
          : a.standardPriority;
    const scoreB =
      complexity === 'fast'
        ? b.fastPriority
        : complexity === 'complex'
          ? b.complexPriority
          : b.standardPriority;
    return scoreB - scoreA;
  });

  const orderedIds: string[] = scored.map((m) => m.modelId);

  if (options.dynamicList && options.dynamicList.length > 0) {
    for (const dynId of options.dynamicList) {
      if (isModelDeprecatedOrBlocked(dynId)) continue;
      if (options.providerId === 'openrouter' && !isOpenRouterFreeModelId(dynId)) continue;
      if (!orderedIds.includes(dynId)) {
        orderedIds.push(dynId);
      }
    }
  }

  const pref = String(options.preferredModelId || '').trim();
  if (pref && pref !== 'auto' && !isModelDeprecatedOrBlocked(pref)) {
    const allowed = getAllowedModelSetForProvider(options.providerId);
    if (allowed.has(pref)) {
      const idx = orderedIds.indexOf(pref);
      if (idx > 0) {
        orderedIds.splice(idx, 1);
      }
      if (idx !== 0) {
        orderedIds.unshift(pref);
      }
    }
  }

  const maxCount = options.limit ?? 4;
  return orderedIds.slice(0, maxCount);
}

export async function discoverGroqActiveModels(apiKey: string): Promise<string[]> {
  if (!apiKey) return [];
  try {
    const res = await fetch('https://api.groq.com/openai/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { data?: Array<{ id?: string; active?: boolean }> };
    const found: string[] = [];
    for (const item of json.data || []) {
      const id = String(item.id || '').trim();
      if (!id || item.active === false || isModelDeprecatedOrBlocked(id)) continue;
      if (/whisper|tts|guard|playai|orpheus/i.test(id)) continue;
      if (/gpt-oss|qwen|llama-3\.3|llama-4|llama-3\.1/i.test(id)) {
        found.push(id);
        registerDiscoveredFreeModel({
          providerId: 'groq',
          modelId: id,
          supportsVision: /scout|qwen3\.8|vision/i.test(id),
          family: /gpt-oss/i.test(id)
            ? 'GPT-OSS'
            : /qwen/i.test(id)
              ? 'Qwen'
              : 'Llama',
        });
      }
    }
    return found;
  } catch {
    return [];
  }
}

export async function discoverCloudflareActiveModels(
  accountId: string,
  apiToken: string
): Promise<string[]> {
  if (!accountId || !apiToken) return [];
  try {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/models/search?task=Text%20Generation&per_page=50`,
      {
        headers: { Authorization: `Bearer ${apiToken}` },
        signal: AbortSignal.timeout(5500),
      }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as {
      result?: Array<{ name?: string; task?: { name?: string } }>;
    };
    const found: string[] = [];
    for (const item of json.result || []) {
      const name = String(item.name || '').trim();
      if (!name || !name.startsWith('@cf/') || isModelDeprecatedOrBlocked(name)) continue;
      if (/llama-3\.3|llama-4|llama-3\.1|qwen3\.8|deepseek/i.test(name)) {
        found.push(name);
        registerDiscoveredFreeModel({
          providerId: 'cloudflare',
          modelId: name,
          supportsVision: /llama-4-scout|qwen3\.8/i.test(name),
          family: /deepseek/i.test(name)
            ? 'DeepSeek'
            : /qwen/i.test(name)
              ? 'Qwen'
              : 'Llama',
        });
      }
    }
    return found;
  } catch {
    return [];
  }
}

import { detectMedicalLanguage, stripRichHtmlToPlainText } from './offlineMedicalTranslator';
import { getScopedLocalStorageKey } from './storageScope';

export type ChatGptProviderStatus =
  | 'ready'
  | 'rate_limited'
  | 'quota_exhausted'
  | 'not_configured'
  | 'auth_error'
  | 'error'
  | 'offline';

export interface ChatGptStatusResult {
  configured: boolean;
  available: boolean;
  status: ChatGptProviderStatus;
  model: string;
  cooldownRemainingSeconds: number;
  lastCheckedAt: string | null;
  lastUsedAt: string | null;
  lastLatencyMs: number | null;
  messageAr: string;
}

export interface GoogleCloudTranslationQuotaInfo {
  configured: boolean;
  available: boolean;
  status: ChatGptProviderStatus;
  monthlyLimitChars: number;
  monthlyUsedChars: number;
  remainingChars: number;
  monthKey: string;
  cooldownRemainingSeconds: number;
  cacheHits: number;
  cacheSize: number;
  quotaSourceNoteAr: string;
  messageAr: string;
}

export interface TranslationQuotaSnapshot {
  googleCloudConfigured: boolean;
  googleCloudStatus: ChatGptProviderStatus;
  monthlyLimitChars: number;
  monthlyUsedChars: number;
  remainingChars: number;
  monthKey: string;
  cacheHits: number;
}

export interface FreeAiTranslationConfigSummary {
  configuredCount: number;
  readyCount: number;
  primaryEngineId?: string;
  primaryEngineNameAr?: string;
  googleCloud?: GoogleCloudTranslationQuotaInfo;
  providers: Array<{
    id: string;
    nameAr: string;
    configured: boolean;
    status: ChatGptProviderStatus;
    activeModel: string;
    cooldownRemainingSeconds: number;
  }>;
  messageAr: string;
}

export interface ChatGptDrugContextPayload {
  brandName?: string;
  genericName?: string;
  strength?: string;
  dosageForm?: string;
  manufacturer?: string;
  activeIngredients?: string[];
}

export interface ChatGptTranslationApiResponse {
  translatedText: string;
  sourceLang: 'en' | 'ar';
  targetLang: 'en' | 'ar';
  mode: 'chatgpt';
  modelId: string;
  sourceLabel: string;
  latencyMs: number;
  formattingSummaryAr: string;
  clinicalAmbiguityNoteAr: string;
  preservedNumbersCheck: {
    totalSourceTokens: number;
    missingTokens: string[];
  };
}

export interface FreeAiTranslationApiResponse {
  translatedText: string;
  sourceLang: 'en' | 'ar';
  targetLang: 'en' | 'ar';
  mode: 'free_ai';
  providerId: string;
  providerName: string;
  modelId: string;
  sourceLabel: string;
  latencyMs: number;
  isFreeTier: true;
  estimatedSpendSar: 0;
  failoverOccurred: boolean;
  cached?: boolean;
  clientCached?: boolean;
  formattingSummaryAr: string;
  clinicalAmbiguityNoteAr: string;
  preservedNumbersCheck: {
    totalSourceTokens: number;
    missingTokens: string[];
  };
  quotaSnapshot?: TranslationQuotaSnapshot;
}

export class ChatGptClientError extends Error {
  code: string;
  providerStatus: ChatGptProviderStatus;

  constructor(code: string, message: string, providerStatus: ChatGptProviderStatus) {
    super(message);
    this.name = 'ChatGptClientError';
    this.code = code;
    this.providerStatus = providerStatus;
  }
}

const CLIENT_TRANSLATION_CACHE_KEY = 'pharmacology_tr_cache_v1';
const MAX_CLIENT_TRANSLATION_CACHE_ENTRIES = 120;

interface ClientTranslationCacheEntry {
  key: string;
  translatedText: string;
  sourceLang: 'en' | 'ar';
  targetLang: 'en' | 'ar';
  providerId: string;
  providerName: string;
  modelId: string;
  sourceLabel: string;
  formattingSummaryAr: string;
  clinicalAmbiguityNoteAr: string;
  cachedAt: string;
}

function buildClientTranslationCacheKey(
  fieldKey: string,
  sourceLang: 'en' | 'ar',
  targetLang: 'en' | 'ar',
  plainText: string
): string {
  const normalized = plainText.replace(/\s+/g, ' ').trim();
  const group = fieldKey.toLowerCase().includes('dos')
    ? 'dosing'
    : fieldKey.toLowerCase().includes('indicat')
      ? 'indication'
      : fieldKey.toLowerCase().includes('contra') || fieldKey.toLowerCase().includes('warn')
        ? 'warning'
        : 'general';
  // Lightweight deterministic FNV-1a hash + length
  let h = 0x811c9dc5;
  const input = `${sourceLang}->${targetLang}|${group}|${normalized}`;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${sourceLang}_${targetLang}_${group}_${(h >>> 0).toString(16)}_${normalized.length}`;
}

function readClientTranslationCache(key: string): ClientTranslationCacheEntry | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(getScopedLocalStorageKey(CLIENT_TRANSLATION_CACHE_KEY));
    if (!raw) return null;
    const list = JSON.parse(raw) as ClientTranslationCacheEntry[];
    if (!Array.isArray(list)) return null;
    const hit = list.find((e) => e && e.key === key && typeof e.translatedText === 'string');
    return hit || null;
  } catch {
    return null;
  }
}

function writeClientTranslationCache(entry: ClientTranslationCacheEntry): void {
  if (typeof window === 'undefined') return;
  try {
    const scopedKey = getScopedLocalStorageKey(CLIENT_TRANSLATION_CACHE_KEY);
    const raw = localStorage.getItem(scopedKey);
    const list = raw ? (JSON.parse(raw) as ClientTranslationCacheEntry[]) : [];
    const filtered = (Array.isArray(list) ? list : []).filter((e) => e && e.key !== entry.key);
    filtered.push(entry);
    const trimmed = filtered.slice(-MAX_CLIENT_TRANSLATION_CACHE_ENTRIES);
    localStorage.setItem(scopedKey, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

export function verifyPreservedNumbersClient(
  sourceText: string,
  translatedText: string
): { totalSourceTokens: number; missingTokens: string[] } {
  const sourceNums = sourceText.match(/\d+(?:[.,]\d+)?/g) || [];
  const uniqueNums = Array.from(new Set(sourceNums)).slice(0, 30);
  const normalizedTarget = translatedText.replace(/[٠-٩]/g, (d) =>
    String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))
  );
  const missingTokens = uniqueNums.filter((n) => !normalizedTarget.includes(n));
  return {
    totalSourceTokens: uniqueNums.length,
    missingTokens,
  };
}

export async function fetchFreeAiTranslationConfig(): Promise<FreeAiTranslationConfigSummary> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      configuredCount: 0,
      readyCount: 0,
      providers: [],
      messageAr:
        'الجهاز غير متصل بالإنترنت حالياً — يمكنك استخدام «الترجمة المحلية (دون إنترنت)».',
    };
  }
  const res = await fetch('/api/translate/free-ai/config', {
    method: 'GET',
    cache: 'no-store',
  });
  return (await res.json()) as FreeAiTranslationConfigSummary;
}

export async function requestFreeAiMedicalTranslation(input: {
  fieldKey: string;
  fieldLabel: string;
  text: string;
  direction: 'auto' | 'en-to-ar' | 'ar-to-en';
  drugContext?: ChatGptDrugContextPayload;
}): Promise<FreeAiTranslationApiResponse> {
  const plainText = stripRichHtmlToPlainText(input.text).trim();
  const detected = detectMedicalLanguage(plainText);
  const resolvedSource: 'en' | 'ar' =
    input.direction === 'en-to-ar'
      ? 'en'
      : input.direction === 'ar-to-en'
        ? 'ar'
        : detected;
  const resolvedTarget: 'en' | 'ar' = resolvedSource === 'en' ? 'ar' : 'en';
  const cacheKey = buildClientTranslationCacheKey(
    input.fieldKey,
    resolvedSource,
    resolvedTarget,
    plainText
  );

  // Check client cache FIRST so repeated clicks cost 0 network & 0 Google Cloud quota
  const localHit = readClientTranslationCache(cacheKey);
  if (localHit && localHit.translatedText.trim()) {
    return {
      translatedText: localHit.translatedText,
      sourceLang: localHit.sourceLang,
      targetLang: localHit.targetLang,
      mode: 'free_ai',
      providerId: localHit.providerId,
      providerName: localHit.providerName,
      modelId: localHit.modelId,
      sourceLabel: `${localHit.sourceLabel} (مخزن محلياً)`,
      latencyMs: 1,
      isFreeTier: true,
      estimatedSpendSar: 0,
      failoverOccurred: false,
      cached: true,
      clientCached: true,
      formattingSummaryAr: localHit.formattingSummaryAr,
      clinicalAmbiguityNoteAr: localHit.clinicalAmbiguityNoteAr,
      preservedNumbersCheck: verifyPreservedNumbersClient(plainText, localHit.translatedText),
    };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new ChatGptClientError(
      'OFFLINE',
      'الجهاز غير متصل بالإنترنت حالياً، لذلك تعذرت الترجمة التلقائية. يمكنك استخدام «الترجمة المحلية (دون إنترنت)» داخل التطبيق.',
      'offline'
    );
  }

  let res: Response;
  try {
    res = await fetch('/api/translate/free-ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  } catch {
    throw new ChatGptClientError(
      'NETWORK_ERROR',
      'تعذر الوصول إلى خادم الترجمة المجانية حالياً. يمكنك استخدام «الترجمة المحلية (دون إنترنت)» داخل التطبيق.',
      'offline'
    );
  }

  let json: Record<string, unknown> = {};
  try {
    json = (await res.json()) as Record<string, unknown>;
  } catch {
    // non-JSON response
  }

  if (!res.ok) {
    const code = typeof json.code === 'string' ? json.code : `HTTP_${res.status}`;
    const message =
      typeof json.error === 'string' && json.error
        ? json.error
        : 'تعذر إتمام الترجمة التلقائية المجانية حالياً. لم يتم حفظ أي تغيير.';
    const providerStatus: ChatGptProviderStatus =
      (json.providerStatus as ChatGptProviderStatus) ||
      (code === 'FREE_AI_NOT_CONFIGURED'
        ? 'not_configured'
        : code === 'FREE_QUOTA_EXHAUSTED'
          ? 'quota_exhausted'
          : code === 'FREE_RATE_LIMITED'
            ? 'rate_limited'
            : 'error');
    throw new ChatGptClientError(code, message, providerStatus);
  }

  if (typeof json.translatedText !== 'string' || !json.translatedText.trim()) {
    throw new ChatGptClientError(
      'EMPTY_TRANSLATION',
      'لم يُعد المحرك المجاني نصاً مترجماً صالحاً. لم يتم حفظ أي تغيير.',
      'error'
    );
  }

  const parsed = json as unknown as FreeAiTranslationApiResponse;
  writeClientTranslationCache({
    key: cacheKey,
    translatedText: parsed.translatedText,
    sourceLang: parsed.sourceLang,
    targetLang: parsed.targetLang,
    providerId: parsed.providerId,
    providerName: parsed.providerName,
    modelId: parsed.modelId,
    sourceLabel: parsed.sourceLabel,
    formattingSummaryAr: parsed.formattingSummaryAr || '',
    clinicalAmbiguityNoteAr: parsed.clinicalAmbiguityNoteAr || '',
    cachedAt: new Date().toISOString(),
  });

  return parsed;
}

export async function fetchChatGptTranslationStatus(
  probe = false
): Promise<ChatGptStatusResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      configured: false,
      available: false,
      status: 'offline',
      model: 'gpt-4o-mini',
      cooldownRemainingSeconds: 0,
      lastCheckedAt: new Date().toISOString(),
      lastUsedAt: null,
      lastLatencyMs: null,
      messageAr:
        'الجهاز غير متصل بالإنترنت حالياً — يمكنك استخدام الترجمة المحلية دون إنترنت كخيار بديل.',
    };
  }

  try {
    const res = await fetch(`/api/translate/chatgpt/status${probe ? '?probe=true' : ''}`, {
      method: 'GET',
      cache: 'no-store',
    });
    const data = (await res.json()) as Partial<ChatGptStatusResult>;
    return {
      configured: Boolean(data.configured),
      available: Boolean(data.available),
      status: (data.status as ChatGptProviderStatus) || 'error',
      model: data.model || 'gpt-4o-mini',
      cooldownRemainingSeconds: Number(data.cooldownRemainingSeconds || 0),
      lastCheckedAt: data.lastCheckedAt || null,
      lastUsedAt: data.lastUsedAt || null,
      lastLatencyMs: typeof data.lastLatencyMs === 'number' ? data.lastLatencyMs : null,
      messageAr: data.messageAr || 'تعذر قراءة حالة الخدمة.',
    };
  } catch {
    return {
      configured: false,
      available: false,
      status: 'offline',
      model: 'gpt-4o-mini',
      cooldownRemainingSeconds: 0,
      lastCheckedAt: new Date().toISOString(),
      lastUsedAt: null,
      lastLatencyMs: null,
      messageAr:
        'تعذر الاتصال بخادم التطبيق. تحقق من الاتصال أو استخدم الترجمة المحلية دون إنترنت.',
    };
  }
}

export async function requestChatGptMedicalTranslation(input: {
  fieldKey: string;
  fieldLabel: string;
  text: string;
  direction: 'auto' | 'en-to-ar' | 'ar-to-en';
  drugContext?: ChatGptDrugContextPayload;
}): Promise<ChatGptTranslationApiResponse> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new ChatGptClientError(
      'OFFLINE',
      'لا يوجد اتصال بالإنترنت حالياً. يمكنك استخدام الترجمة المحلية دون إنترنت.',
      'offline'
    );
  }

  let res: Response;
  try {
    res = await fetch('/api/translate/chatgpt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  } catch {
    throw new ChatGptClientError(
      'NETWORK_ERROR',
      'تعذر الوصول إلى الخادم. تحقق من اتصال الإنترنت وأعد المحاولة.',
      'offline'
    );
  }

  let json: Record<string, unknown> = {};
  try {
    json = (await res.json()) as Record<string, unknown>;
  } catch {
    // non-JSON response
  }

  if (!res.ok) {
    const code = typeof json.code === 'string' ? json.code : `HTTP_${res.status}`;
    const message =
      typeof json.error === 'string' && json.error
        ? json.error
        : 'تعذر إتمام الترجمة حالياً. لم يتم حفظ أي تغيير.';
    const providerStatus: ChatGptProviderStatus =
      (json.providerStatus as ChatGptProviderStatus) || 'error';
    throw new ChatGptClientError(code, message, providerStatus);
  }

  if (typeof json.translatedText !== 'string' || !json.translatedText.trim()) {
    throw new ChatGptClientError(
      'EMPTY_TRANSLATION',
      'لم يعد الخادم نصاً مترجماً صالحاً. لم يتم حفظ أي تغيير.',
      'error'
    );
  }

  return json as unknown as ChatGptTranslationApiResponse;
}

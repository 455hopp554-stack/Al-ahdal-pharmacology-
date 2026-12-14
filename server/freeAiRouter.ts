import { GoogleGenAI } from '@google/genai';
import {
  CURATED_AI_MODELS,
  findCuratedModel,
  getModelsForTask,
  isModelDeprecatedOrBlocked,
  type AiTaskComplexity,
} from './aiModelCatalog.ts';

export type { AiTaskComplexity } from './aiModelCatalog.ts';

export type FreeProviderId = 'gemini';

export type AiEnginePreference = 'auto' | 'gemini';

export type ProviderHealthStatus =
  | 'ready'
  | 'rate_limited'
  | 'quota_exhausted'
  | 'not_configured'
  | 'auth_error'
  | 'error';

export type RoutingStrategy = 'auto' | 'gemini_first';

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
  'تنبيه التحقق الطبي: يُعتمد التحقق السريري عبر المصادر الموثوقة (OpenFDA / DailyMed / RxNorm / PubMed / SFDA) بمساعدة Google Gemini.';

export const FREE_GEMINI_MODELS = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;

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
    nameAr: 'Google Gemini (VITE_GEMINI_API_KEY)',
    nameEn: 'Google Gemini API',
    envVarName: 'VITE_GEMINI_API_KEY',
    activeModel: FREE_GEMINI_MODELS[0],
    visionModel: FREE_GEMINI_MODELS[0],
    fallbackModels: [...FREE_GEMINI_MODELS],
    supportsVision: true,
    supportsSearchGrounding: true,
    isFreeTier: true,
    billingTierAr: 'يعمل حصرياً بمفتاح VITE_GEMINI_API_KEY (نماذج Gemini المجانية)',
    freeTierBadge: 'VITE_GEMINI_API_KEY · الخطة المجانية',
    status: 'ready',
    cooldownUntil: 0,
    quota: {
      scope: 'free_tier',
      remainingRequests: null,
      limitRequests: null,
      remainingTokens: null,
      limitTokens: null,
      resetAt: null,
      noteAr: 'يعتمد حصرياً على Google Gemini عبر VITE_GEMINI_API_KEY مع التبديل الذكي بين gemini-4-hydrogen وgemini-3.1-flash-lite.',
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
let preferredProvider: FreeProviderId | 'auto' = 'gemini';
let preferredModelId: string | 'auto' = 'auto';
let defaultEnginePreference: AiEnginePreference = 'auto';
let blockedPaidAttempts = 0;

export function sanitizeSecretError(rawMessage: string): string {
  return rawMessage
    .replace(/key=[^&\s"']+/gi, 'key=[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/AIza[0-9A-Za-z_-]{16,}/g, '[REDACTED]')
    .replace(/sk-[0-9A-Za-z_-]{16,}/g, '[REDACTED]')
    .slice(0, 1000);
}

export function getProviderApiKey(providerId: FreeProviderId = 'gemini'): string {
  if (providerId !== 'gemini') return '';
  const placeholderSet = new Set([
    'MY_GEMINI_API_KEY',
    'MY_VITE_GEMINI_API_KEY',
    'YOUR_GEMINI_API_KEY',
  ]);
  const candidates = [process.env.VITE_GEMINI_API_KEY, process.env.GEMINI_API_KEY];
  for (const raw of candidates) {
    const clean = (raw || '').trim();
    if (clean && !placeholderSet.has(clean)) {
      return clean;
    }
  }
  return '';
}

export function isProviderConfigured(providerId: FreeProviderId = 'gemini'): boolean {
  return providerId === 'gemini' && Boolean(getProviderApiKey('gemini'));
}

export function getGeminiFreeClient(): GoogleGenAI | null {
  const apiKey = getProviderApiKey('gemini');
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export function assertZeroSpendAllowed(providerId: FreeProviderId | string, modelId: string): void {
  if (providerId !== 'gemini') {
    blockedPaidAttempts++;
    throw new Error(`PROVIDER_DISABLED: Only Google Gemini via VITE_GEMINI_API_KEY is enabled.`);
  }
  if (isModelDeprecatedOrBlocked(modelId)) {
    blockedPaidAttempts++;
    throw new Error(`DEPRECATED_OR_PAID_MODEL_BLOCKED: Model "${modelId}" is disabled.`);
  }
  if (
    FORBIDDEN_PAID_GEMINI_MODELS.has(modelId) ||
    !(FREE_GEMINI_MODELS as readonly string[]).includes(modelId)
  ) {
    blockedPaidAttempts++;
    throw new Error(`PAID_MODEL_BLOCKED: Gemini model "${modelId}" is not on the free-tier allowlist.`);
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

  const details = extractGeminiErrorDetails(msg);
  if (
    details.httpCode === 429 ||
    httpStatus === 429 ||
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota')
  ) {
    const isDaily = details.quotaScope === 'daily_exhausted';
    st.status = isDaily ? 'quota_exhausted' : 'rate_limited';
    const coolSec = isDaily
      ? Math.min(3600, Math.max(600, details.retryAfterSeconds ?? retryAfterSec ?? 900))
      : Math.min(180, Math.max(20, details.retryAfterSeconds ?? retryAfterSec ?? 45));
    st.cooldownUntil = Date.now() + coolSec * 1000;
    st.quota = {
      ...st.quota,
      scope: isDaily ? 'daily_exhausted' : 'per_minute',
      limitRequests: details.quotaLimit || st.quota.limitRequests,
      remainingRequests: '0',
      noteAr: isDaily
        ? 'انتهت الحصة المجانية الحالية لمفتاح VITE_GEMINI_API_KEY مؤقتاً.'
        : 'تجاوز مؤقت لحد الطلبات في الدقيقة لمحرك Google Gemini.',
    };
    return;
  }

  if (
    httpStatus === 401 ||
    httpStatus === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthorized')
  ) {
    st.status = 'auth_error';
    st.cooldownUntil = Date.now() + 120_000;
    st.quota = {
      ...st.quota,
      noteAr: 'مفتاح VITE_GEMINI_API_KEY غير صالح أو مرفوض من خادم Google Gemini.',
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

export async function routeFreeAiTextJson<T>(options: {
  systemPrompt: string;
  userPrompt: string;
  geminiCaller?: (ai: GoogleGenAI, modelId: string) => Promise<string | undefined>;
  timeoutMs?: number;
  enginePreference?: AiEnginePreference | string;
  taskComplexity?: AiTaskComplexity;
  preferredModelId?: string | 'auto';
  excludeProviders?: FreeProviderId[];
  mergeCombinedResults?: (primary: T, secondary: T) => { data: T; comparisonNoteAr?: string };
}): Promise<{ data: T; meta: AiExecutionMeta }> {
  const timeoutMs = options.timeoutMs ?? 28_000;
  const effectivePref: AiEnginePreference =
    options.enginePreference === 'gemini' ? 'gemini' : defaultEnginePreference;
  const taskComplexity: AiTaskComplexity = options.taskComplexity || 'standard';
  const effectiveModelPref = options.preferredModelId || preferredModelId;

  const ai = getGeminiFreeClient();
  if (!ai) {
    throw Object.assign(
      new Error('مفتاح VITE_GEMINI_API_KEY غير مفعّل حالياً في إعدادات الخادم (Settings > Secrets).'),
      { code: 'AI_NOT_CONFIGURED', statusCode: 503 }
    );
  }

  const st = providerStates.gemini;
  const models = getModelsForTask({
    providerId: 'gemini',
    needsVision: false,
    taskComplexity,
    preferredModelId: effectiveModelPref,
  });

  const attempts: AiExecutionTraceItem[] = [];
  let lastError: unknown = null;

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
          enginePreferenceUsed: effectivePref,
          taskComplexity,
          evidenceVerificationNoteAr: EVIDENCE_VERIFICATION_NOTE_AR,
          enginesUsed: [
            {
              providerId: 'gemini',
              providerName: st.nameAr,
              modelId,
              latencyMs,
              isFreeTier: true,
            },
          ],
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

  throw lastError || new Error('GEMINI_UNAVAILABLE');
}

export async function routeFreeAiVisionJson<T>(options: {
  images: Array<{ mimeType: string; dataBase64: string; label?: string }>;
  systemPrompt: string;
  userPrompt: string;
  geminiCaller: (ai: GoogleGenAI, modelId: string) => Promise<string | undefined>;
  timeoutMs?: number;
  enginePreference?: AiEnginePreference | string;
  taskComplexity?: AiTaskComplexity;
  preferredModelId?: string | 'auto';
  excludeProviders?: FreeProviderId[];
  mergeCombinedResults?: (primary: T, secondary: T) => { data: T; comparisonNoteAr?: string };
}): Promise<{ data: T; meta: AiExecutionMeta }> {
  const timeoutMs = options.timeoutMs ?? 38_000;
  const effectivePref: AiEnginePreference =
    options.enginePreference === 'gemini' ? 'gemini' : defaultEnginePreference;
  const taskComplexity: AiTaskComplexity = options.taskComplexity || 'standard';
  const effectiveModelPref = options.preferredModelId || preferredModelId;

  const ai = getGeminiFreeClient();
  if (!ai) {
    throw Object.assign(
      new Error('مفتاح VITE_GEMINI_API_KEY غير مفعّل حالياً في إعدادات الخادم (Settings > Secrets).'),
      { code: 'AI_NOT_CONFIGURED', statusCode: 503 }
    );
  }

  const st = providerStates.gemini;
  const models = getModelsForTask({
    providerId: 'gemini',
    needsVision: true,
    taskComplexity,
    preferredModelId: effectiveModelPref,
  });

  const attempts: AiExecutionTraceItem[] = [];
  let lastError: unknown = null;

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
          enginePreferenceUsed: effectivePref,
          taskComplexity,
          evidenceVerificationNoteAr: EVIDENCE_VERIFICATION_NOTE_AR,
          enginesUsed: [
            {
              providerId: 'gemini',
              providerName: st.nameAr,
              modelId,
              latencyMs,
              isFreeTier: true,
            },
          ],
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

  throw lastError || new Error('GEMINI_VISION_UNAVAILABLE');
}

export async function testSingleFreeProvider(providerId: FreeProviderId = 'gemini'): Promise<{
  ok: boolean;
  provider: ProviderStatusSummary;
  sampleDrug?: string;
  latencyMs: number;
  messageAr: string;
}> {
  if (providerId !== 'gemini' || !isProviderConfigured('gemini')) {
    return {
      ok: false,
      provider: getProviderSummary('gemini'),
      latencyMs: 0,
      messageAr: 'مفتاح VITE_GEMINI_API_KEY غير مفعّل بعد في متغيرات الخادم (Settings > Secrets).',
    };
  }

  const testPrompt =
    'Return ONLY valid JSON: {"ok":true,"drug":"Paracetamol","class":"Analgesic and Antipyretic"}.';
  const startedAt = Date.now();

  try {
    const ai = getGeminiFreeClient();
    if (!ai) throw new Error('VITE_GEMINI_API_KEY missing');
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
          messageAr: `متصل بنجاح عبر Google Gemini (${modelId}) باستخدام VITE_GEMINI_API_KEY خلال ${latencyMs} مللي ثانية.`,
        };
      } catch (err) {
        lastGeminiErr = err;
        recordProviderFailure('gemini', err);
      }
    }
    throw lastGeminiErr;
  } catch {
    const summary = getProviderSummary('gemini');
    return {
      ok: false,
      provider: summary,
      latencyMs: Date.now() - startedAt,
      messageAr:
        summary.status === 'quota_exhausted'
          ? 'انتهت الحصة المجانية الحالية لمفتاح VITE_GEMINI_API_KEY مؤقتاً.'
          : summary.status === 'rate_limited'
            ? 'تم تجاوز حد الطلبات المؤقت لمحرك Google Gemini — يرجى الانتظار قليلاً ثم المحاولة.'
            : summary.status === 'auth_error'
              ? 'مفتاح VITE_GEMINI_API_KEY غير صالح أو مرفوض من الخادم.'
              : `تعذر الاتصال بـ Google Gemini حالياً: ${summary.lastError}`,
    };
  }
}

export function setRoutingPreferences(opts: {
  routingStrategy?: RoutingStrategy | string;
  preferredProvider?: FreeProviderId | 'auto' | string;
  preferredModelId?: string | 'auto';
  defaultEnginePreference?: AiEnginePreference | string;
}): void {
  if (opts.routingStrategy === 'auto' || opts.routingStrategy === 'gemini_first') {
    routingStrategy = opts.routingStrategy;
  } else if (typeof opts.routingStrategy === 'string') {
    routingStrategy = 'auto';
  }

  if (opts.preferredProvider === 'auto' || opts.preferredProvider === 'gemini') {
    preferredProvider = opts.preferredProvider;
  } else if (typeof opts.preferredProvider === 'string') {
    preferredProvider = 'gemini';
  }

  if (typeof opts.preferredModelId === 'string') {
    const clean = opts.preferredModelId.trim().slice(0, 120);
    if (clean === 'auto') {
      preferredModelId = 'auto';
    } else if (findCuratedModel(clean)) {
      preferredModelId = clean;
    }
  }

  if (opts.defaultEnginePreference === 'auto' || opts.defaultEnginePreference === 'gemini') {
    defaultEnginePreference = opts.defaultEnginePreference;
  } else if (typeof opts.defaultEnginePreference === 'string') {
    defaultEnginePreference = 'auto';
  }
}

export function getProviderSummary(id: FreeProviderId = 'gemini'): ProviderStatusSummary {
  const st = providerStates[id] || providerStates.gemini;
  const configured = isProviderConfigured('gemini');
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

export async function getFreeAiRouterSnapshot(_refreshCatalog = false): Promise<FreeAiRouterSnapshot> {
  const geminiSummary = getProviderSummary('gemini');

  const modelsCatalog: AiModelCatalogItem[] = CURATED_AI_MODELS.filter(
    (m) => !isModelDeprecatedOrBlocked(m.modelId)
  ).map((m) => ({
    modelId: m.modelId,
    providerId: 'gemini',
    providerNameAr: m.providerNameAr,
    labelAr: m.labelAr,
    family: m.family,
    tier: m.tier,
    supportsVision: m.supportsVision,
    isFreeTier: m.isFreeTier,
    configured: geminiSummary.configured,
    status: geminiSummary.status,
    lastLatencyMs: geminiSummary.lastLatencyMs,
    bestForAr: m.bestForAr,
    verificationStatus: m.verificationStatus,
  }));

  return {
    spendLimitSar: 0,
    estimatedSpendSar: 0,
    paidProvidersBlocked: true,
    blockedPaidAttempts,
    routingStrategy,
    preferredProvider,
    preferredModelId,
    defaultEnginePreference,
    openRouterFreeCatalogCount: 0,
    modelsCatalog,
    anyProviderConfigured: geminiSummary.configured,
    activePrimaryProvider: geminiSummary.configured ? 'gemini' : null,
    providers: [geminiSummary],
    updatedAt: new Date().toISOString(),
  };
}

export function markGeminiExternalFailure(err: unknown): void {
  recordProviderFailure('gemini', err);
}

export function markGeminiExternalSuccess(modelId: string, latencyMs: number): void {
  recordProviderSuccess('gemini', modelId, latencyMs);
}

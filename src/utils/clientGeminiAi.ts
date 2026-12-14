import { GoogleGenAI, type Schema } from '@google/genai';
import type { ReferenceSourceType } from '../types/pharmacology';
import type {
  AiEnginePreference,
  AiExecutionMeta,
  ExternalSourceRef,
  FetchedProductImageCandidate,
  FreeAiRouterSnapshot,
  ProviderHealthStatus,
  ProviderStatusSummary,
  RoutingStrategy,
  SingleProviderTestResult,
  SmartDraftIngredient,
} from '../types/smartEntry';

export const CLIENT_GEMINI_MODEL = 'gemini-2.5-flash' as const;

const GEMINI_DIAG_STORAGE_KEY = 'pharma_gemini_client_diag_v1';

export type GeminiQuotaScope = 'daily_exhausted' | 'per_minute' | 'unknown';

export interface ClientGeminiDiagnostics {
  status: ProviderHealthStatus;
  lastError: string;
  lastCheckedAt: string | null;
  lastUsedAt: string | null;
  lastLatencyMs: number | null;
  successCount: number;
  failoverCount: number;
  routingStrategy: RoutingStrategy;
  defaultEnginePreference: AiEnginePreference;
  preferredModelId: string;
  cooldownUntilMs: number;
}

export interface GeminiErrorParsedDetails {
  httpStatus: number;
  apiStatus: string;
  code: string;
  providerStatus: ProviderHealthStatus;
  quotaScope: GeminiQuotaScope;
  quotaId: string;
  quotaLimit: string;
  retryAfterSeconds: number | null;
  userMessageAr: string;
  technicalDetails: string;
}

export class ClientGeminiError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly apiStatus: string;
  readonly retryAfterSeconds: number | null;
  readonly quotaScope: GeminiQuotaScope;
  readonly quotaId: string;
  readonly quotaLimit: string;
  readonly providerStatus: ProviderHealthStatus;
  readonly technicalDetails: string;

  constructor(
    message: string,
    details: {
      code?: string;
      httpStatus?: number;
      apiStatus?: string;
      retryAfterSeconds?: number | null;
      quotaScope?: GeminiQuotaScope;
      quotaId?: string;
      quotaLimit?: string;
      providerStatus?: ProviderHealthStatus;
      technicalDetails?: string;
    } = {}
  ) {
    super(message);
    this.name = 'ClientGeminiError';
    this.code = details.code || 'GEMINI_CLIENT_ERROR';
    this.httpStatus = details.httpStatus ?? 500;
    this.apiStatus = details.apiStatus || '';
    this.retryAfterSeconds = details.retryAfterSeconds ?? null;
    this.quotaScope = details.quotaScope || 'unknown';
    this.quotaId = details.quotaId || '';
    this.quotaLimit = details.quotaLimit || '';
    this.providerStatus = details.providerStatus || 'error';
    this.technicalDetails = details.technicalDetails || message;
  }
}

export function getClientGeminiApiKey(): string {
  const raw = (import.meta.env.VITE_GEMINI_API_KEY as string | undefined) ?? '';
  return raw.trim();
}

export function isClientGeminiConfigured(): boolean {
  const key = getClientGeminiApiKey();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY' && key !== 'undefined' && key !== 'null');
}

export function redactGeminiSecret(text: string): string {
  if (!text) return '';
  let out = String(text);
  const key = getClientGeminiApiKey();
  if (key && key.length >= 6) {
    out = out.split(key).join('***REDACTED_VITE_GEMINI_API_KEY***');
  }
  out = out.replace(/AIza[0-9A-Za-z_-]{20,}/g, 'AIza***REDACTED***');
  return out;
}

function loadDiagnostics(): ClientGeminiDiagnostics {
  const fallback: ClientGeminiDiagnostics = {
    status: isClientGeminiConfigured() ? 'ready' : 'not_configured',
    lastError: isClientGeminiConfigured()
      ? ''
      : 'VITE_GEMINI_API_KEY is missing or set to placeholder value in frontend environment.',
    lastCheckedAt: null,
    lastUsedAt: null,
    lastLatencyMs: null,
    successCount: 0,
    failoverCount: 0,
    routingStrategy: 'gemini_first',
    defaultEnginePreference: 'gemini',
    preferredModelId: CLIENT_GEMINI_MODEL,
    cooldownUntilMs: 0,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(GEMINI_DIAG_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ClientGeminiDiagnostics>;
    const configured = isClientGeminiConfigured();
    return {
      ...fallback,
      ...parsed,
      status: configured
        ? parsed.status && parsed.status !== 'not_configured'
          ? parsed.status
          : 'ready'
        : 'not_configured',
      preferredModelId: CLIENT_GEMINI_MODEL,
    };
  } catch {
    return fallback;
  }
}

function saveDiagnostics(diag: ClientGeminiDiagnostics): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(GEMINI_DIAG_STORAGE_KEY, JSON.stringify(diag));
  } catch {
    // ignore storage quota errors
  }
}

function defaultQuotaInfo(status: ProviderHealthStatus, configured: boolean) {
  return {
    scope:
      status === 'quota_exhausted'
        ? ('daily_exhausted' as const)
        : status === 'rate_limited'
          ? ('per_minute' as const)
          : ('free_tier' as const),
    remainingRequests: null,
    limitRequests: 'حسب حصة مفتاح Gemini المرتبط بالمشروع',
    remainingTokens: null,
    limitTokens: null,
    resetAt: null,
    noteAr: !configured
      ? 'أضف VITE_GEMINI_API_KEY في إعدادات Vercel ثم أعد النشر ليُدمج المفتاح في المتصفح.'
      : 'اتصال مباشر من المتصفح عبر @google/genai (نموذج gemini-2.5-flash).',
  };
}

export function buildProviderSummaryFromDiagnostics(
  diag: ClientGeminiDiagnostics
): ProviderStatusSummary {
  const configured = isClientGeminiConfigured();
  const now = Date.now();
  const cooldownRemainingSeconds =
    diag.cooldownUntilMs > now ? Math.ceil((diag.cooldownUntilMs - now) / 1000) : 0;

  let effectiveStatus: ProviderHealthStatus = configured ? diag.status : 'not_configured';
  if (configured && cooldownRemainingSeconds === 0 && (effectiveStatus === 'rate_limited')) {
    effectiveStatus = 'ready';
  }

  return {
    id: 'gemini',
    nameAr: 'Google Gemini (متصفح مباشر)',
    nameEn: 'Google Gemini (@google/genai Frontend)',
    envVarName: 'import.meta.env.VITE_GEMINI_API_KEY',
    configured,
    status: effectiveStatus,
    activeModel: CLIENT_GEMINI_MODEL,
    visionModel: CLIENT_GEMINI_MODEL,
    fallbackModels: [],
    supportsVision: true,
    supportsSearchGrounding: true,
    isFreeTier: true,
    billingTierAr: 'اتصال مباشر من المتصفح · gemini-2.5-flash',
    freeTierBadge: 'Frontend Direct',
    cooldownRemainingSeconds,
    quota: defaultQuotaInfo(effectiveStatus, configured),
    lastLatencyMs: diag.lastLatencyMs,
    lastCheckedAt: diag.lastCheckedAt,
    lastUsedAt: diag.lastUsedAt,
    successCount: diag.successCount,
    failoverCount: diag.failoverCount,
    lastError: configured
      ? diag.lastError
      : diag.lastError ||
        'VITE_GEMINI_API_KEY غير مضبوط (أو لا يزال على القيمة الافتراضية MY_GEMINI_API_KEY).',
  };
}

export function getClientGeminiStatusSnapshot(): FreeAiRouterSnapshot {
  const diag = loadDiagnostics();
  const summary = buildProviderSummaryFromDiagnostics(diag);
  return {
    spendLimitSar: 0,
    estimatedSpendSar: 0,
    paidProvidersBlocked: true,
    blockedPaidAttempts: 0,
    routingStrategy: 'gemini_first',
    preferredProvider: 'gemini',
    preferredModelId: CLIENT_GEMINI_MODEL,
    defaultEnginePreference: 'gemini',
    openRouterFreeCatalogCount: 0,
    modelsCatalog: [
      {
        modelId: CLIENT_GEMINI_MODEL,
        providerId: 'gemini',
        providerNameAr: 'Google Gemini (مباشر من المتصفح)',
        labelAr: 'Gemini 2.5 Flash (النصوص، الصور، البحث الموثق)',
        family: 'Gemini 2.5',
        tier: 'balanced',
        supportsVision: true,
        isFreeTier: true,
        configured: summary.configured,
        status: summary.status,
        lastLatencyMs: summary.lastLatencyMs,
        bestForAr: 'القراءة البصرية للعبوات والمستندات، البحث الطبي، والترجمة السريرية المباشرة',
        verificationStatus: 'verified_active',
      },
    ],
    anyProviderConfigured: summary.configured,
    activePrimaryProvider: summary.configured ? 'gemini' : null,
    providers: [summary],
    updatedAt: new Date().toISOString(),
  };
}

export function updateClientGeminiRoutingSettings(opts: {
  routingStrategy?: RoutingStrategy;
  preferredModelId?: string | 'auto';
  defaultEnginePreference?: AiEnginePreference;
}): FreeAiRouterSnapshot {
  const diag = loadDiagnostics();
  diag.routingStrategy = opts.routingStrategy || 'gemini_first';
  diag.defaultEnginePreference = opts.defaultEnginePreference || 'gemini';
  diag.preferredModelId = CLIENT_GEMINI_MODEL;
  saveDiagnostics(diag);
  return getClientGeminiStatusSnapshot();
}

export function extractGeminiErrorDetails(
  err: unknown,
  context?: { operation?: string }
): GeminiErrorParsedDetails {
  const errObj = (err && typeof err === 'object' ? err : {}) as Record<string, unknown>;
  const errName = err instanceof Error ? err.name : typeof errObj.name === 'string' ? errObj.name : 'Error';
  const rawMsg =
    err instanceof Error
      ? err.message
      : typeof errObj.message === 'string'
        ? errObj.message
        : String(err ?? 'Unknown error');
  const redactedMsg = redactGeminiSecret(rawMsg);

  let nestedError: Record<string, unknown> | null = null;
  if (errObj.error && typeof errObj.error === 'object') {
    nestedError = errObj.error as Record<string, unknown>;
  } else {
    const jsonMatch = redactedMsg.match(/\{[\s\S]*\}/);
    if (jsonMatch?.[0]) {
      try {
        const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
        if (parsed.error && typeof parsed.error === 'object') {
          nestedError = parsed.error as Record<string, unknown>;
        } else {
          nestedError = parsed;
        }
      } catch {
        // ignore JSON parse failure
      }
    }
  }

  let httpStatus = 500;
  const candidateStatus =
    typeof errObj.status === 'number'
      ? errObj.status
      : typeof errObj.httpStatus === 'number'
        ? errObj.httpStatus
        : typeof nestedError?.code === 'number'
          ? nestedError.code
          : NaN;
  if (Number.isFinite(candidateStatus) && candidateStatus > 0) {
    httpStatus = candidateStatus;
  } else {
    const statusMatch = redactedMsg.match(/\b(400|401|403|404|408|429|500|502|503|504)\b/);
    if (statusMatch) {
      httpStatus = Number(statusMatch[1]);
    }
  }

  const apiStatus =
    (typeof errObj.apiStatus === 'string' && errObj.apiStatus) ||
    (typeof nestedError?.status === 'string' && nestedError.status) ||
    '';

  const nestedMsg = typeof nestedError?.message === 'string' ? redactGeminiSecret(nestedError.message) : '';
  const combinedHay = `${errName} ${httpStatus} ${apiStatus} ${redactedMsg} ${nestedMsg}`.toLowerCase();

  let retryAfterSeconds: number | null = null;
  if (typeof errObj.retryAfterSeconds === 'number' && Number.isFinite(errObj.retryAfterSeconds)) {
    retryAfterSeconds = Math.ceil(errObj.retryAfterSeconds);
  } else {
    const retryMatch =
      redactedMsg.match(/retry\s*in\s*(\d+(?:\.\d+)?)\s*s/i) ||
      redactedMsg.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
    if (retryMatch?.[1]) {
      retryAfterSeconds = Math.max(1, Math.ceil(Number(retryMatch[1])));
    }
  }

  const quotaIdMatch = redactedMsg.match(/quotaId["':\s]+([A-Za-z0-9._-]+)/i);
  const quotaLimitMatch = redactedMsg.match(/limit["':\s]+(\d+)/i);
  const quotaId = quotaIdMatch?.[1] || '';
  const quotaLimit = quotaLimitMatch?.[1] || '';

  let code = typeof errObj.code === 'string' ? errObj.code : 'GEMINI_REQUEST_FAILED';
  let providerStatus: ProviderHealthStatus = 'error';
  let quotaScope: GeminiQuotaScope = 'unknown';
  let userMessageAr = 'تعذر إتمام الطلب عبر Gemini (gemini-2.5-flash).';

  if (errName === 'AbortError' || combinedHay.includes('abort')) {
    if (combinedHay.includes('timeout') || code === 'AI_TIMEOUT') {
      code = 'AI_TIMEOUT';
      httpStatus = 504;
      userMessageAr = 'انتهت مهلة الاتصال بـ Gemini (gemini-2.5-flash).';
    } else {
      code = 'ABORTED';
      userMessageAr = 'تم إلغاء الطلب.';
    }
  } else if (
    combinedHay.includes('not_configured') ||
    combinedHay.includes('api key must be set') ||
    combinedHay.includes('vite_gemini_api_key')
  ) {
    code = 'AI_NOT_CONFIGURED';
    httpStatus = 503;
    providerStatus = 'not_configured';
    userMessageAr =
      'مفتاح VITE_GEMINI_API_KEY غير مضبوط في الواجهة الأمامية (Frontend). أضفه في إعدادات البيئة بـ Vercel ثم أعد النشر.';
  } else if (
    httpStatus === 401 ||
    httpStatus === 403 ||
    combinedHay.includes('api_key_invalid') ||
    combinedHay.includes('api key not valid') ||
    combinedHay.includes('permission_denied') ||
    combinedHay.includes('unauthenticated') ||
    combinedHay.includes('referer') ||
    combinedHay.includes('referrer')
  ) {
    code = combinedHay.includes('referer') || combinedHay.includes('referrer')
      ? 'API_KEY_REFERRER_BLOCKED'
      : 'GEMINI_AUTH_ERROR';
    if (httpStatus === 500) httpStatus = 403;
    providerStatus = 'auth_error';
    userMessageAr =
      code === 'API_KEY_REFERRER_BLOCKED'
        ? 'تم رفض المفتاح بسبب قيود نطاق الموقع (HTTP Referrer) في Google Cloud / AI Studio.'
        : 'مفتاح VITE_GEMINI_API_KEY غير صالح أو تم رفضه من Google Gemini.';
  } else if (httpStatus === 429 || combinedHay.includes('resource_exhausted') || combinedHay.includes('quota')) {
    const isDaily =
      combinedHay.includes('perday') ||
      combinedHay.includes('daily') ||
      quotaId.toLowerCase().includes('perday') ||
      (quotaLimit === '0');
    code = isDaily ? 'GEMINI_DAILY_QUOTA_EXHAUSTED' : 'GEMINI_RATE_LIMITED';
    httpStatus = 429;
    quotaScope = isDaily ? 'daily_exhausted' : 'per_minute';
    providerStatus = isDaily ? 'quota_exhausted' : 'rate_limited';
    userMessageAr = isDaily
      ? 'تم استهلاك الحصة اليومية لمفتاح Gemini (429 RESOURCE_EXHAUSTED).'
      : `تم تجاوز حد الطلبات المؤقت في Gemini (${retryAfterSeconds ? `${retryAfterSeconds} ث` : '429'}).`;
  } else if (
    combinedHay.includes('failed to fetch') ||
    combinedHay.includes('networkerror') ||
    combinedHay.includes('network error') ||
    combinedHay.includes('err_internet_disconnected')
  ) {
    code = 'NETWORK_ERROR';
    httpStatus = 0;
    userMessageAr = 'تعذر الاتصال المباشر بخوادم Google Gemini (تحقق من الإنترنت أو حظر الشبكة/CORS).';
  } else if (httpStatus === 400 || combinedHay.includes('invalid_argument')) {
    code = 'GEMINI_INVALID_ARGUMENT';
    userMessageAr = 'رفض Gemini صيغة الطلب أو إحدى المعاملات (400 INVALID_ARGUMENT).';
  } else if (httpStatus === 404 || combinedHay.includes('not_found')) {
    code = 'GEMINI_MODEL_NOT_FOUND';
    userMessageAr = `النموذج ${CLIENT_GEMINI_MODEL} غير متاح لهذا المفتاح (404 NOT_FOUND).`;
  }

  let stackOrCause = '';
  if (err instanceof Error && err.cause) {
    stackOrCause = redactGeminiSecret(
      err.cause instanceof Error ? err.cause.message : JSON.stringify(err.cause)
    );
  }

  const lines = [
    `Engine: @google/genai (Frontend Direct)`,
    `Model: ${CLIENT_GEMINI_MODEL}`,
    `Env Key: ${isClientGeminiConfigured() ? `Configured (len=${getClientGeminiApiKey().length})` : 'NOT CONFIGURED'}`,
    context?.operation ? `Operation: ${context.operation}` : '',
    `Error Type: ${errName}`,
    `Code: ${code}`,
    `HTTP Status: ${httpStatus}`,
    apiStatus ? `API Status: ${apiStatus}` : '',
    retryAfterSeconds ? `Retry After: ${retryAfterSeconds}s` : '',
    quotaId ? `Quota ID: ${quotaId}${quotaLimit ? ` (limit=${quotaLimit})` : ''}` : '',
    `Message: ${nestedMsg && nestedMsg !== redactedMsg ? `${nestedMsg} | Raw: ${redactedMsg}` : redactedMsg}`,
    stackOrCause ? `Cause: ${stackOrCause}` : '',
    `Timestamp: ${new Date().toISOString()}`,
  ].filter(Boolean);

  return {
    httpStatus,
    apiStatus,
    code,
    providerStatus,
    quotaScope,
    quotaId,
    quotaLimit,
    retryAfterSeconds,
    userMessageAr,
    technicalDetails: lines.join('\n'),
  };
}

function recordGeminiSuccess(latencyMs: number): void {
  const diag = loadDiagnostics();
  diag.status = 'ready';
  diag.lastError = '';
  diag.lastCheckedAt = new Date().toISOString();
  diag.lastUsedAt = diag.lastCheckedAt;
  diag.lastLatencyMs = Math.max(1, Math.round(latencyMs));
  diag.successCount += 1;
  diag.cooldownUntilMs = 0;
  saveDiagnostics(diag);
}

function recordGeminiFailure(parsed: GeminiErrorParsedDetails): void {
  const diag = loadDiagnostics();
  diag.status = parsed.providerStatus;
  diag.lastError = parsed.technicalDetails;
  diag.lastCheckedAt = new Date().toISOString();
  diag.failoverCount += 1;
  if (parsed.providerStatus === 'rate_limited') {
    const coolSec = parsed.retryAfterSeconds ? Math.min(90, parsed.retryAfterSeconds) : 20;
    diag.cooldownUntilMs = Date.now() + coolSec * 1000;
  }
  saveDiagnostics(diag);
}

function getBrowserGeminiClient(operation?: string): GoogleGenAI {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const err = new ClientGeminiError(
      'الجهاز غير متصل بالإنترنت حالياً.',
      {
        code: 'OFFLINE',
        httpStatus: 0,
        providerStatus: 'error',
        technicalDetails: `Engine: @google/genai (Frontend Direct)\nModel: ${CLIENT_GEMINI_MODEL}\nOperation: ${operation || 'generateContent'}\nError: navigator.onLine === false (Offline)`,
      }
    );
    throw err;
  }
  const apiKey = getClientGeminiApiKey();
  if (!isClientGeminiConfigured()) {
    const details = extractGeminiErrorDetails(
      new Error('VITE_GEMINI_API_KEY is not configured in frontend build environment.'),
      { operation }
    );
    recordGeminiFailure(details);
    throw new ClientGeminiError(details.userMessageAr, details);
  }
  return new GoogleGenAI({ apiKey });
}

async function runWithTimeoutAndSignal<T>(
  runner: () => Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<T> {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      const err = new DOMException('Request timeout', 'AbortError');
      (err as unknown as { code?: string }).code = 'AI_TIMEOUT';
      reject(err);
    }, timeoutMs);

    const onAbort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    runner()
      .then((res) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        resolve(res);
      })
      .catch((err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      });
  });
}

function buildMeta(latencyMs: number, modeLabel = 'Google Gemini (متصفح مباشر)'): AiExecutionMeta {
  return {
    providerId: 'gemini',
    providerName: modeLabel,
    modelId: CLIENT_GEMINI_MODEL,
    latencyMs,
    isFreeTier: true,
    estimatedSpendSar: 0,
    spendLimitSar: 0,
    failoverOccurred: false,
    enginePreferenceUsed: 'gemini',
    attempts: [
      {
        providerId: 'gemini',
        providerName: modeLabel,
        modelId: CLIENT_GEMINI_MODEL,
        outcome: 'success',
        latencyMs,
      },
    ],
  };
}

export async function runGeminiTextJson<T>(options: {
  systemPrompt?: string;
  userPrompt: string;
  responseSchema?: Schema;
  timeoutMs?: number;
  signal?: AbortSignal;
  operationName?: string;
}): Promise<{ data: T; rawText: string; meta: AiExecutionMeta }> {
  const operation = options.operationName || 'runGeminiTextJson';
  const ai = getBrowserGeminiClient(operation);
  const started = Date.now();
  try {
    const response = await runWithTimeoutAndSignal(
      () =>
        ai.models.generateContent({
          model: CLIENT_GEMINI_MODEL,
          contents: options.userPrompt,
          config: {
            ...(options.systemPrompt ? { systemInstruction: options.systemPrompt } : {}),
            responseMimeType: 'application/json',
            ...(options.responseSchema ? { responseSchema: options.responseSchema } : {}),
          },
        }),
      options.timeoutMs ?? 45_000,
      options.signal
    );

    const rawText = response.text || '';
    const parsed = parseJsonBlock<T>(rawText);
    if (!parsed) {
      throw new ClientGeminiError('لم يُعد Gemini استجابة JSON صالحة.', {
        code: 'INVALID_AI_RESPONSE',
        httpStatus: 502,
        providerStatus: 'error',
        technicalDetails: `Engine: @google/genai\nModel: ${CLIENT_GEMINI_MODEL}\nOperation: ${operation}\nError: Invalid/Empty JSON output\nRaw snippet: ${rawText.slice(0, 400)}`,
      });
    }
    const latency = Date.now() - started;
    recordGeminiSuccess(latency);
    return {
      data: parsed,
      rawText,
      meta: buildMeta(latency),
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError' && options.signal?.aborted) {
      throw err;
    }
    if (err instanceof ClientGeminiError) {
      recordGeminiFailure({
        httpStatus: err.httpStatus,
        apiStatus: err.apiStatus,
        code: err.code,
        providerStatus: err.providerStatus,
        quotaScope: err.quotaScope,
        quotaId: err.quotaId,
        quotaLimit: err.quotaLimit,
        retryAfterSeconds: err.retryAfterSeconds,
        userMessageAr: err.message,
        technicalDetails: err.technicalDetails,
      });
      throw err;
    }
    const parsedErr = extractGeminiErrorDetails(err, { operation });
    recordGeminiFailure(parsedErr);
    throw new ClientGeminiError(parsedErr.userMessageAr, parsedErr);
  }
}

export async function runGeminiVisionJson<T>(options: {
  images: Array<{ mimeType: string; dataBase64: string }>;
  systemPrompt?: string;
  userPrompt: string;
  responseSchema?: Schema;
  timeoutMs?: number;
  signal?: AbortSignal;
  operationName?: string;
}): Promise<{ data: T; rawText: string; meta: AiExecutionMeta }> {
  const operation = options.operationName || 'runGeminiVisionJson';
  const ai = getBrowserGeminiClient(operation);
  const started = Date.now();
  try {
    const parts = [
      ...options.images.map((im) => ({
        inlineData: {
          mimeType: im.mimeType || 'image/jpeg',
          data: im.dataBase64.replace(/^data:[^;]+;base64,/i, ''),
        },
      })),
      { text: options.userPrompt },
    ];

    const response = await runWithTimeoutAndSignal(
      () =>
        ai.models.generateContent({
          model: CLIENT_GEMINI_MODEL,
          contents: { parts },
          config: {
            ...(options.systemPrompt ? { systemInstruction: options.systemPrompt } : {}),
            responseMimeType: 'application/json',
            ...(options.responseSchema ? { responseSchema: options.responseSchema } : {}),
          },
        }),
      options.timeoutMs ?? 55_000,
      options.signal
    );

    const rawText = response.text || '';
    const parsed = parseJsonBlock<T>(rawText);
    if (!parsed) {
      throw new ClientGeminiError('لم يُعد Gemini استجابة JSON صالحة لتحليل الصورة.', {
        code: 'INVALID_AI_RESPONSE',
        httpStatus: 502,
        providerStatus: 'error',
        technicalDetails: `Engine: @google/genai\nModel: ${CLIENT_GEMINI_MODEL}\nOperation: ${operation}\nError: Invalid/Empty JSON output\nRaw snippet: ${rawText.slice(0, 400)}`,
      });
    }
    const latency = Date.now() - started;
    recordGeminiSuccess(latency);
    return {
      data: parsed,
      rawText,
      meta: buildMeta(latency),
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError' && options.signal?.aborted) {
      throw err;
    }
    if (err instanceof ClientGeminiError) {
      recordGeminiFailure({
        httpStatus: err.httpStatus,
        apiStatus: err.apiStatus,
        code: err.code,
        providerStatus: err.providerStatus,
        quotaScope: err.quotaScope,
        quotaId: err.quotaId,
        quotaLimit: err.quotaLimit,
        retryAfterSeconds: err.retryAfterSeconds,
        userMessageAr: err.message,
        technicalDetails: err.technicalDetails,
      });
      throw err;
    }
    const parsedErr = extractGeminiErrorDetails(err, { operation });
    recordGeminiFailure(parsedErr);
    throw new ClientGeminiError(parsedErr.userMessageAr, parsedErr);
  }
}

export async function runGeminiGroundedSearch<T>(options: {
  prompt: string;
  parseAsJson?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
  operationName?: string;
  sectionLabel?: string;
}): Promise<{
  data: T | null;
  text: string;
  groundingSources: ExternalSourceRef[];
  meta: AiExecutionMeta;
}> {
  const operation = options.operationName || 'runGeminiGroundedSearch';
  const ai = getBrowserGeminiClient(operation);
  const started = Date.now();
  try {
    const response = await runWithTimeoutAndSignal(
      () =>
        ai.models.generateContent({
          model: CLIENT_GEMINI_MODEL,
          contents: options.prompt,
          config: {
            tools: [{ googleSearch: {} }],
          },
        }),
      options.timeoutMs ?? 32_000,
      options.signal
    );

    const text = response.text || '';
    const chunks =
      (
        response.candidates?.[0]?.groundingMetadata as
          | { groundingChunks?: Array<{ web?: { uri?: string; title?: string } }> }
          | undefined
      )?.groundingChunks || [];
    const seen = new Set<string>();
    const groundingSources: ExternalSourceRef[] = [];
    for (const ch of chunks) {
      const uri = sanitizeHttpUrl(ch?.web?.uri || '');
      if (!uri || seen.has(uri)) continue;
      seen.add(uri);
      const title = ch?.web?.title?.trim() || 'مصدر موثق عبر Google Search';
      groundingSources.push({
        sourceName: title,
        sourceType: inferSourceType(uri, title),
        publicationTitle: title,
        url: uri,
        publishedDate: '',
        supportedSections: [options.sectionLabel || 'بحث الويب الموثق'],
      });
    }

    const parsed = options.parseAsJson === false ? null : parseJsonBlock<T>(text);
    const latency = Date.now() - started;
    recordGeminiSuccess(latency);
    return {
      data: parsed,
      text,
      groundingSources,
      meta: buildMeta(latency, 'Google Gemini (بحث الويب المباشر)'),
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError' && options.signal?.aborted) {
      throw err;
    }
    if (err instanceof ClientGeminiError) {
      recordGeminiFailure({
        httpStatus: err.httpStatus,
        apiStatus: err.apiStatus,
        code: err.code,
        providerStatus: err.providerStatus,
        quotaScope: err.quotaScope,
        quotaId: err.quotaId,
        quotaLimit: err.quotaLimit,
        retryAfterSeconds: err.retryAfterSeconds,
        userMessageAr: err.message,
        technicalDetails: err.technicalDetails,
      });
      throw err;
    }
    const parsedErr = extractGeminiErrorDetails(err, { operation });
    recordGeminiFailure(parsedErr);
    throw new ClientGeminiError(parsedErr.userMessageAr, parsedErr);
  }
}

export async function testClientGeminiConnection(): Promise<SingleProviderTestResult> {
  const started = Date.now();
  try {
    const res = await runGeminiTextJson<{ status?: string; sampleDrug?: string }>({
      userPrompt: 'Return ONLY valid JSON: {"status":"ok","sampleDrug":"Paracetamol"}',
      timeoutMs: 18_000,
      operationName: 'testClientGeminiConnection',
    });
    const snapshot = getClientGeminiStatusSnapshot();
    const provider = snapshot.providers[0];
    return {
      ok: true,
      provider,
      sampleDrug: res.data?.sampleDrug || 'Paracetamol',
      latencyMs: res.meta.latencyMs,
      messageAr: `الاتصال المباشر ناجح عبر ${CLIENT_GEMINI_MODEL} من المتصفح (${res.meta.latencyMs} مللي ثانية).`,
      snapshot,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - started);
    const details =
      err instanceof ClientGeminiError
        ? {
            httpStatus: err.httpStatus,
            apiStatus: err.apiStatus,
            code: err.code,
            providerStatus: err.providerStatus,
            quotaScope: err.quotaScope,
            quotaId: err.quotaId,
            quotaLimit: err.quotaLimit,
            retryAfterSeconds: err.retryAfterSeconds,
            userMessageAr: err.message,
            technicalDetails: err.technicalDetails,
          }
        : extractGeminiErrorDetails(err, { operation: 'testClientGeminiConnection' });
    recordGeminiFailure(details);
    const snapshot = getClientGeminiStatusSnapshot();
    const provider = snapshot.providers[0];
    return {
      ok: false,
      provider,
      latencyMs,
      messageAr: details.userMessageAr,
      technicalError: details.technicalDetails,
      snapshot,
    };
  }
}

// ---------- Shared Utilities & Browser Public Medical APIs ----------

export function createBrowserUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function hashStringFnv1a(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

export function sanitizeHttpUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function inferSourceType(url: string, name: string): ReferenceSourceType {
  const hay = `${url} ${name}`.toLowerCase();
  if (hay.includes('dailymed.nlm.nih.gov')) return 'DailyMed';
  if (hay.includes('fda.gov')) return 'FDA';
  if (hay.includes('ema.europa.eu')) return 'EMA';
  if (hay.includes('nhs.uk')) return 'NHS';
  if (hay.includes('medlineplus.gov')) return 'MedlinePlus';
  if (hay.includes('who.int') || hay.includes('nice.org.uk')) return 'Guideline';
  return 'Other';
}

export function parseJsonBlock<T>(text: string | undefined): T | null {
  if (!text) return null;
  const trimmed = text.trim();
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

export function sanitizeEnglishIdentityField(raw: unknown, fallback = ''): string {
  const strip = (val: unknown): string => {
    const s = typeof val === 'string' ? val.trim() : '';
    if (!s) return '';
    const cleaned = s
      .replace(/\([^)]*[\u0600-\u06FF][^)]*\)/g, ' ')
      .replace(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+/g, ' ')
      .replace(/[،؛؟]/g, ' ')
      .replace(/(?:^|\s)[/\\|+,;-]+\s*$/g, '')
      .replace(/^\s*[/\\|+,;-]+(?:\s|$)/g, '')
      .replace(/\s*\/\s*\/\s*/g, ' / ')
      .replace(/\s{2,}/g, ' ')
      .trim()
      .slice(0, 500);
    return /[A-Za-z]/.test(cleaned) ? cleaned : '';
  };
  return strip(raw) || strip(fallback) || '';
}

const INN_TO_USAN_MAP: Record<string, string> = {
  paracetamol: 'acetaminophen',
  salbutamol: 'albuterol',
  adrenaline: 'epinephrine',
  noradrenaline: 'norepinephrine',
  frusemide: 'furosemide',
  lignocaine: 'lidocaine',
  glibenclamide: 'glyburide',
  pethidine: 'meperidine',
  aminophylline: 'theophylline',
  bendrofluazide: 'bendroflumethiazide',
  ciclosporin: 'cyclosporine',
  oestradiol: 'estradiol',
  sulphamethoxazole: 'sulfamethoxazole',
  'clavulanic acid': 'clavulanate potassium',
};

export function normalizeUsanTerm(raw: string): string {
  const cleaned = raw
    .replace(/\b(hcl|hydrochloride|sodium|potassium|calcium|maleate|tartrate|succinate|fumarate|mesylate|trihydrate|monohydrate|bp|usp)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const lower = cleaned.toLowerCase();
  return INN_TO_USAN_MAP[lower] || cleaned;
}

export function formatFdaDate(raw: string | undefined): string {
  if (!raw || raw.length < 8) return '';
  return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
}

export interface ClientOpenFdaMatch {
  brandName: string;
  genericName: string;
  activeIngredients: SmartDraftIngredient[];
  dosageForm: string;
  route: string;
  manufacturer: string;
  inactiveIngredientsRaw: string;
  howSuppliedRaw: string;
  setId: string;
  effectiveDate: string;
  url: string;
  boxedWarningRaw: string;
  indicationsRaw: string;
  dosageRaw: string;
  contraindicationsRaw: string;
  warningsRaw: string;
  adverseRaw: string;
  interactionsRaw: string;
  mechanismRaw: string;
  pharmacodynamicsRaw: string;
  pharmacokineticsRaw: string;
  pregnancyRaw: string;
  lactationRaw: string;
  pediatricUseRaw: string;
  geriatricUseRaw: string;
  specificPopulationsRaw: string;
  overdosageRaw: string;
}

export function buildEnglishSectionsFromFda(
  fdaMatch: ClientOpenFdaMatch | null
): Record<string, string> {
  if (!fdaMatch) return {};
  const map: Record<string, string> = {};
  const put = (key: string, val: string) => {
    const trimmed = val.trim();
    if (trimmed) map[key] = trimmed;
  };
  put('indications', fdaMatch.indicationsRaw);
  put('dosage', fdaMatch.dosageRaw);
  put('contraindications', fdaMatch.contraindicationsRaw);
  put('warningsAndPrecautions', fdaMatch.warningsRaw);
  put('adverseReactions', fdaMatch.adverseRaw);
  put('interactions', fdaMatch.interactionsRaw);
  put('mechanismOfAction', fdaMatch.mechanismRaw);
  put('pharmacodynamics', fdaMatch.pharmacodynamicsRaw);
  put('pharmacokinetics', fdaMatch.pharmacokineticsRaw);
  put('pregnancy', fdaMatch.pregnancyRaw);
  put('lactation', fdaMatch.lactationRaw);
  put('pediatricUse', fdaMatch.pediatricUseRaw);
  put('geriatricUse', fdaMatch.geriatricUseRaw);
  put('overdose', fdaMatch.overdosageRaw);
  if (fdaMatch.boxedWarningRaw.trim()) {
    put('boxedWarning', fdaMatch.boxedWarningRaw);
  }
  return map;
}

async function fetchWithTimeout(url: string, timeoutMs = 6000): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

async function fetchAndParseOpenFda(
  url: string,
  options?: { exactIngredientCount?: number; dosageFormHint?: string }
): Promise<ClientOpenFdaMatch | null> {
  try {
    const res = await fetchWithTimeout(url, 6000);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      results?: Array<{
        set_id?: string;
        effective_time?: string;
        openfda?: {
          brand_name?: string[];
          generic_name?: string[];
          substance_name?: string[];
          dosage_form?: string[];
          route?: string[];
          manufacturer_name?: string[];
        };
        inactive_ingredient?: string[];
        how_supplied?: string[];
        indications_and_usage?: string[];
        dosage_and_administration?: string[];
        contraindications?: string[];
        warnings_and_cautions?: string[];
        warnings?: string[];
        boxed_warning?: string[];
        adverse_reactions?: string[];
        drug_interactions?: string[];
        clinical_pharmacology?: string[];
        mechanism_of_action?: string[];
        pharmacodynamics?: string[];
        pharmacokinetics?: string[];
        pregnancy?: string[];
        nursing_mothers?: string[];
        pediatric_use?: string[];
        geriatric_use?: string[];
        use_in_specific_populations?: string[];
        overdosage?: string[];
      }>;
    };

    const results = data.results || [];
    if (results.length === 0) return null;

    let candidates = results;
    if (options?.exactIngredientCount) {
      candidates = results.filter(
        (r) => (r.openfda?.substance_name?.length || 0) === options.exactIngredientCount
      );
      if (candidates.length === 0) return null;
    }

    const hint = (options?.dosageFormHint || '').toLowerCase();
    const wantsSolidOral = /tablet|caplet|capsule|pill|قرص|أقراص|كبسول/.test(hint);
    const wantsLiquid = /syrup|liquid|suspension|solution|drops|شراب|معلق/.test(hint);
    const item =
      candidates.find((r) => {
        const df = (r.openfda?.dosage_form?.[0] || '').toLowerCase();
        if (wantsSolidOral) return /tablet|capsule|caplet/.test(df);
        if (wantsLiquid) return /liquid|solution|suspension|syrup/.test(df);
        return true;
      }) || candidates[0];

    if (!item) return null;
    const setId = item.set_id || '';
    const substances = item.openfda?.substance_name || [];
    const activeIngredients: SmartDraftIngredient[] = substances.slice(0, 6).map((s) => ({
      name: s,
      strength: '',
    }));

    return {
      brandName: item.openfda?.brand_name?.[0] || '',
      genericName: item.openfda?.generic_name?.[0] || '',
      activeIngredients,
      dosageForm: item.openfda?.dosage_form?.[0] || '',
      route: item.openfda?.route?.[0] || '',
      manufacturer: item.openfda?.manufacturer_name?.[0] || '',
      inactiveIngredientsRaw: (item.inactive_ingredient || []).join('\n').slice(0, 1200),
      howSuppliedRaw: (item.how_supplied || []).join('\n').slice(0, 800),
      setId,
      effectiveDate: formatFdaDate(item.effective_time),
      url: setId
        ? `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(setId)}`
        : 'https://labels.fda.gov/',
      boxedWarningRaw: (item.boxed_warning || []).join('\n').slice(0, 1500),
      indicationsRaw: (item.indications_and_usage || []).join('\n').slice(0, 2600),
      dosageRaw: (item.dosage_and_administration || []).join('\n').slice(0, 3200),
      contraindicationsRaw: (item.contraindications || []).join('\n').slice(0, 2000),
      warningsRaw: [
        ...(item.boxed_warning || []),
        ...(item.warnings_and_cautions || item.warnings || []),
      ]
        .join('\n')
        .slice(0, 2600),
      adverseRaw: (item.adverse_reactions || []).join('\n').slice(0, 2400),
      interactionsRaw: (item.drug_interactions || []).join('\n').slice(0, 2600),
      mechanismRaw: (item.mechanism_of_action || item.clinical_pharmacology || [])
        .join('\n')
        .slice(0, 2000),
      pharmacodynamicsRaw: (item.pharmacodynamics || []).join('\n').slice(0, 1400),
      pharmacokineticsRaw: (item.pharmacokinetics || []).join('\n').slice(0, 1800),
      pregnancyRaw: (item.pregnancy || []).join('\n').slice(0, 1400),
      lactationRaw: (item.nursing_mothers || []).join('\n').slice(0, 1400),
      pediatricUseRaw: (item.pediatric_use || []).join('\n').slice(0, 1400),
      geriatricUseRaw: (item.geriatric_use || []).join('\n').slice(0, 1400),
      specificPopulationsRaw: (item.use_in_specific_populations || []).join('\n').slice(0, 1800),
      overdosageRaw: (item.overdosage || []).join('\n').slice(0, 1400),
    };
  } catch {
    return null;
  }
}

export async function queryOpenFdaByBarcode(
  barcode: string
): Promise<ClientOpenFdaMatch | null> {
  const digits = barcode.replace(/\D/g, '');
  if (!digits) return null;

  const candidates = new Set<string>([digits]);
  if (digits.length === 13 && digits.startsWith('0')) {
    candidates.add(digits.slice(1));
  }
  if (digits.length === 14 && digits.startsWith('0')) {
    candidates.add(digits.slice(1));
    if (digits.startsWith('00')) candidates.add(digits.slice(2));
  }

  for (const code of candidates) {
    const encoded = encodeURIComponent(`openfda.upc:"${code}"`);
    const url = `https://api.fda.gov/drug/label.json?search=${encoded}&limit=1`;
    const match = await fetchAndParseOpenFda(url);
    if (match) return match;
  }
  return null;
}

export async function queryOpenFdaByIngredients(
  ingredients: SmartDraftIngredient[],
  dosageFormHint = ''
): Promise<ClientOpenFdaMatch | null> {
  const names = ingredients
    .map((i) => normalizeUsanTerm(i.name || ''))
    .filter((n) => n.length >= 3);
  if (names.length < 2) return null;
  const expr = names
    .slice(0, 3)
    .map((n) => `openfda.substance_name:"${n.replace(/["\\]/g, ' ')}"`)
    .join(' AND ');
  const url = `https://api.fda.gov/drug/label.json?search=${encodeURIComponent(expr)}&limit=8`;
  return fetchAndParseOpenFda(url, {
    exactIngredientCount: names.length,
    dosageFormHint,
  });
}

export async function queryOpenFdaByName(
  query: string,
  dosageFormHint = ''
): Promise<ClientOpenFdaMatch | null> {
  const cleaned = normalizeUsanTerm(query.replace(/["\\]/g, ' ').trim());
  if (!cleaned || cleaned.length < 2) return null;
  const encoded = encodeURIComponent(
    `openfda.generic_name:"${cleaned}" OR openfda.brand_name:"${cleaned}" OR openfda.substance_name:"${cleaned}"`
  );
  const url = `https://api.fda.gov/drug/label.json?search=${encoded}&limit=5`;
  return fetchAndParseOpenFda(url, { dosageFormHint });
}

export interface ClientOpenFdaLabelItem {
  setId: string;
  effectiveDate: string;
  url: string;
  brandNames: string[];
  genericNames: string[];
  substances: string[];
  dosageForms: string[];
  routes: string[];
  manufacturers: string[];
  howSupplied: string;
  inactiveIngredients: string;
  boxedWarning: string;
  indications: string;
  dosage: string;
  contraindications: string;
  warnings: string;
  adverse: string;
  interactions: string;
  mechanism: string;
  pharmacodynamics: string;
  pharmacokinetics: string;
  pregnancy: string;
  lactation: string;
  pediatricUse: string;
  geriatricUse: string;
  specificPopulations: string;
  overdosage: string;
}

export interface ClientOpenFdaLabelSummary {
  totalFound: number;
  labels: ClientOpenFdaLabelItem[];
  status: 'success' | 'empty' | 'error';
  errorNote: string;
}

export async function queryOpenFdaAllLabels(
  searchTerms: string[]
): Promise<ClientOpenFdaLabelSummary> {
  for (const term of searchTerms) {
    const safe = term.replace(/["\\]/g, ' ').trim();
    if (safe.length < 2) continue;
    const expr = `openfda.generic_name:"${safe}" OR openfda.substance_name:"${safe}"`;
    const url = `https://api.fda.gov/drug/label.json?search=${encodeURIComponent(expr)}&limit=8`;
    try {
      const res = await fetchWithTimeout(url, 7000);
      if (res.status === 404) continue;
      if (!res.ok) {
        return { totalFound: 0, labels: [], status: 'error', errorNote: `HTTP ${res.status}` };
      }
      const data = (await res.json()) as {
        meta?: { results?: { total?: number } };
        results?: Array<{
          set_id?: string;
          effective_time?: string;
          openfda?: {
            brand_name?: string[];
            generic_name?: string[];
            substance_name?: string[];
            dosage_form?: string[];
            route?: string[];
            manufacturer_name?: string[];
          };
          how_supplied?: string[];
          inactive_ingredient?: string[];
          boxed_warning?: string[];
          indications_and_usage?: string[];
          dosage_and_administration?: string[];
          contraindications?: string[];
          warnings_and_cautions?: string[];
          warnings?: string[];
          adverse_reactions?: string[];
          drug_interactions?: string[];
          clinical_pharmacology?: string[];
          mechanism_of_action?: string[];
          pharmacodynamics?: string[];
          pharmacokinetics?: string[];
          pregnancy?: string[];
          nursing_mothers?: string[];
          pediatric_use?: string[];
          geriatric_use?: string[];
          use_in_specific_populations?: string[];
          overdosage?: string[];
        }>;
      };
      const items = data.results || [];
      if (items.length === 0) continue;
      const isSingleQuery = !/\b(and|with)\b|[+/&,]/i.test(safe);
      const sortedItems = isSingleQuery
        ? [...items].sort((a, b) => {
            const aSubs = a.openfda?.substance_name?.length || 99;
            const bSubs = b.openfda?.substance_name?.length || 99;
            if ((aSubs === 1) !== (bSubs === 1)) return aSubs === 1 ? -1 : 1;
            const aExact = (a.openfda?.generic_name || []).some(
              (g) => g.toLowerCase() === safe.toLowerCase()
            );
            const bExact = (b.openfda?.generic_name || []).some(
              (g) => g.toLowerCase() === safe.toLowerCase()
            );
            if (aExact !== bExact) return aExact ? -1 : 1;
            return 0;
          })
        : items;

      return {
        totalFound: data.meta?.results?.total || sortedItems.length,
        status: 'success',
        errorNote: '',
        labels: sortedItems.map((item) => {
          const setId = item.set_id || '';
          return {
            setId,
            effectiveDate: formatFdaDate(item.effective_time),
            url: setId
              ? `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(setId)}`
              : 'https://labels.fda.gov/',
            brandNames: item.openfda?.brand_name || [],
            genericNames: item.openfda?.generic_name || [],
            substances: item.openfda?.substance_name || [],
            dosageForms: item.openfda?.dosage_form || [],
            routes: item.openfda?.route || [],
            manufacturers: item.openfda?.manufacturer_name || [],
            howSupplied: (item.how_supplied || []).join('\n').slice(0, 600),
            inactiveIngredients: (item.inactive_ingredient || []).join('\n').slice(0, 800),
            boxedWarning: (item.boxed_warning || []).join('\n').slice(0, 900),
            indications: (item.indications_and_usage || []).join('\n').slice(0, 1600),
            dosage: (item.dosage_and_administration || []).join('\n').slice(0, 2200),
            contraindications: (item.contraindications || []).join('\n').slice(0, 1200),
            warnings: [
              ...(item.boxed_warning || []),
              ...(item.warnings_and_cautions || item.warnings || []),
            ]
              .join('\n')
              .slice(0, 1500),
            adverse: (item.adverse_reactions || []).join('\n').slice(0, 1500),
            interactions: (item.drug_interactions || []).join('\n').slice(0, 1600),
            mechanism: (item.mechanism_of_action || item.clinical_pharmacology || [])
              .join('\n')
              .slice(0, 1400),
            pharmacodynamics: (item.pharmacodynamics || []).join('\n').slice(0, 900),
            pharmacokinetics: (item.pharmacokinetics || []).join('\n').slice(0, 1200),
            pregnancy: (item.pregnancy || []).join('\n').slice(0, 900),
            lactation: (item.nursing_mothers || []).join('\n').slice(0, 900),
            pediatricUse: (item.pediatric_use || []).join('\n').slice(0, 900),
            geriatricUse: (item.geriatric_use || []).join('\n').slice(0, 900),
            specificPopulations: (item.use_in_specific_populations || []).join('\n').slice(0, 1100),
            overdosage: (item.overdosage || []).join('\n').slice(0, 900),
          };
        }),
      };
    } catch (err) {
      return {
        totalFound: 0,
        labels: [],
        status: 'error',
        errorNote: err instanceof Error ? err.message.slice(0, 80) : 'timeout',
      };
    }
  }
  return { totalFound: 0, labels: [], status: 'empty', errorNote: '' };
}

export interface ClientOpenFdaNdcSummary {
  status: 'success' | 'empty' | 'error';
  totalFound: number;
  variants: Array<{
    genericName: string;
    brandName: string;
    dosageForm: string;
    route: string;
    labeler: string;
    activeIngredients: Array<{ name: string; strength: string }>;
  }>;
  errorNote: string;
}

export async function queryOpenFdaNdcDirectory(
  searchTerms: string[]
): Promise<ClientOpenFdaNdcSummary> {
  for (const term of searchTerms) {
    const safe = term.replace(/["\\]/g, ' ').trim();
    if (safe.length < 2) continue;
    const expr = `generic_name:"${safe}" OR active_ingredients.name:"${safe}"`;
    const url = `https://api.fda.gov/drug/ndc.json?search=${encodeURIComponent(expr)}&limit=30`;
    try {
      const res = await fetchWithTimeout(url, 7000);
      if (res.status === 404) continue;
      if (!res.ok) {
        return { status: 'error', totalFound: 0, variants: [], errorNote: `HTTP ${res.status}` };
      }
      const data = (await res.json()) as {
        meta?: { results?: { total?: number } };
        results?: Array<{
          generic_name?: string;
          brand_name?: string;
          brand_name_base?: string;
          dosage_form?: string;
          route?: string[];
          labeler_name?: string;
          active_ingredients?: Array<{ name?: string; strength?: string }>;
        }>;
      };
      const items = data.results || [];
      if (items.length === 0) continue;
      const isSingleQuery = !/\b(and|with)\b|[+/&,]/i.test(safe);
      const sortedItems = isSingleQuery
        ? [...items].sort((a, b) => {
            const aLen = (a.active_ingredients || []).length || 99;
            const bLen = (b.active_ingredients || []).length || 99;
            if ((aLen === 1) !== (bLen === 1)) return aLen === 1 ? -1 : 1;
            return 0;
          })
        : items;
      const seen = new Set<string>();
      const variants: ClientOpenFdaNdcSummary['variants'] = [];
      for (const r of sortedItems) {
        const ingList = (r.active_ingredients || [])
          .filter((i) => i.name)
          .map((i) => ({ name: String(i.name || ''), strength: String(i.strength || '') }));
        const sig = `${r.generic_name || ''}|${r.brand_name || ''}|${r.dosage_form || ''}|${ingList
          .map((i) => `${i.name}:${i.strength}`)
          .join(',')}`;
        if (seen.has(sig)) continue;
        seen.add(sig);
        variants.push({
          genericName: r.generic_name || '',
          brandName: r.brand_name || r.brand_name_base || '',
          dosageForm: r.dosage_form || '',
          route: (r.route || []).join(', '),
          labeler: r.labeler_name || '',
          activeIngredients: ingList,
        });
      }
      return {
        status: 'success',
        totalFound: data.meta?.results?.total || items.length,
        variants: variants.slice(0, 25),
        errorNote: '',
      };
    } catch (err) {
      return {
        status: 'error',
        totalFound: 0,
        variants: [],
        errorNote: err instanceof Error ? err.message.slice(0, 80) : 'timeout',
      };
    }
  }
  return { status: 'empty', totalFound: 0, variants: [], errorNote: '' };
}

export interface ClientRxNormSummary {
  status: 'success' | 'empty' | 'error';
  rxcui: string;
  saltsAndForms: string[];
  brandNames: string[];
  clinicalDrugs: string[];
  url: string;
  errorNote: string;
}

export async function queryRxNormComprehensive(
  searchTerms: string[]
): Promise<ClientRxNormSummary> {
  for (const term of searchTerms) {
    const cleaned = term.trim();
    if (cleaned.length < 2) continue;
    try {
      const rxRes = await fetchWithTimeout(
        `https://rxnav.nlm.nih.gov/REST/rxcui.json?name=${encodeURIComponent(cleaned)}`,
        5500
      );
      if (!rxRes.ok) continue;
      const rxJson = (await rxRes.json()) as { idGroup?: { rxnormId?: string[] } };
      const rxcui = rxJson.idGroup?.rxnormId?.[0];
      if (!rxcui) continue;

      const relRes = await fetchWithTimeout(
        `https://rxnav.nlm.nih.gov/REST/rxcui/${encodeURIComponent(rxcui)}/allrelated.json`,
        5500
      );
      const salts = new Set<string>();
      const brands = new Set<string>();
      const clinical = new Set<string>();
      if (relRes.ok) {
        const relJson = (await relRes.json()) as {
          allRelatedGroup?: {
            conceptGroup?: Array<{
              tty?: string;
              conceptProperties?: Array<{ name?: string }>;
            }>;
          };
        };
        for (const grp of relJson.allRelatedGroup?.conceptGroup || []) {
          const props = grp.conceptProperties || [];
          if (grp.tty === 'PIN' || grp.tty === 'IN' || grp.tty === 'MIN') {
            for (const p of props) if (p.name) salts.add(p.name);
          } else if (grp.tty === 'BN') {
            for (const p of props) if (p.name) brands.add(p.name);
          } else if (grp.tty === 'SCD' || grp.tty === 'SBD') {
            for (const p of props.slice(0, 15)) if (p.name) clinical.add(p.name);
          }
        }
      }
      return {
        status: 'success',
        rxcui,
        saltsAndForms: Array.from(salts).slice(0, 12),
        brandNames: Array.from(brands).slice(0, 20),
        clinicalDrugs: Array.from(clinical).slice(0, 20),
        url: `https://mor.nlm.nih.gov/RxNav/search?searchBy=RXCUI&searchTerm=${encodeURIComponent(rxcui)}`,
        errorNote: '',
      };
    } catch (err) {
      return {
        status: 'error',
        rxcui: '',
        saltsAndForms: [],
        brandNames: [],
        clinicalDrugs: [],
        url: 'https://rxnav.nlm.nih.gov/',
        errorNote: err instanceof Error ? err.message.slice(0, 80) : 'timeout',
      };
    }
  }
  return {
    status: 'empty',
    rxcui: '',
    saltsAndForms: [],
    brandNames: [],
    clinicalDrugs: [],
    url: 'https://rxnav.nlm.nih.gov/',
    errorNote: '',
  };
}

export async function fetchDailyMedMediaClient(
  drugNameOrSetId: string,
  options?: { isSetId?: boolean; maxImages?: number }
): Promise<{
  setId: string;
  title: string;
  publishedDate: string;
  images: FetchedProductImageCandidate[];
}> {
  const maxImages = options?.maxImages ?? 6;
  const cleaned = drugNameOrSetId.trim();
  if (!cleaned) return { setId: '', title: '', publishedDate: '', images: [] };

  try {
    let setId = options?.isSetId ? cleaned : '';
    let title = '';
    let publishedDate = '';

    if (!setId) {
      const searchUrl = `https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json?drug_name=${encodeURIComponent(cleaned)}&pagesize=3`;
      const sRes = await fetchWithTimeout(searchUrl, 5000);
      if (!sRes.ok) return { setId: '', title: '', publishedDate: '', images: [] };
      const sJson = (await sRes.json()) as {
        data?: Array<{ setid?: string; title?: string; published_date?: string }>;
      };
      const first = sJson.data?.[0];
      if (!first?.setid) return { setId: '', title: '', publishedDate: '', images: [] };
      setId = first.setid;
      title = first.title || '';
      publishedDate = first.published_date || '';
    }

    const mediaUrl = `https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/${encodeURIComponent(setId)}/media.json`;
    const mRes = await fetchWithTimeout(mediaUrl, 5000);
    if (!mRes.ok) return { setId, title, publishedDate, images: [] };
    const mJson = (await mRes.json()) as {
      data?: { media?: Array<{ name?: string; url?: string; mime_type?: string }> };
    };
    const mediaList = mJson.data?.media || [];
    const images: FetchedProductImageCandidate[] = [];
    for (const item of mediaList) {
      if (!item.url) continue;
      const mime = (item.mime_type || '').toLowerCase();
      if (mime && !mime.startsWith('image/')) continue;
      if (/\.(svg|gif|xml|pdf)$/i.test(item.url)) continue;
      const cleanUrl = sanitizeHttpUrl(item.url);
      if (!cleanUrl) continue;
      const nameLower = `${item.name || ''} ${cleanUrl}`.toLowerCase();
      if (/logo|icon|symbol|badge|watermark/.test(nameLower)) continue;
      let category: FetchedProductImageCandidate['category'] = 'carton_front';
      if (/tablet|capsule|pill|tab|cap/.test(nameLower)) category = 'tablet';
      else if (/blister|strip/.test(nameLower)) category = 'blister';
      else if (/bottle|vial|syrup/.test(nameLower)) category = 'bottle';
      else if (/back|panel|fact/.test(nameLower)) category = 'carton_back';

      images.push({
        id: `dm-${setId.slice(0, 8)}-${images.length}`,
        url: cleanUrl,
        proxyUrl: cleanUrl,
        category,
        title: item.name || title || `DailyMed Packaging (${cleaned})`,
        sourceName: 'NIH DailyMed Official SPL',
        sourceUrl: `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(setId)}`,
      });
      if (images.length >= maxImages) break;
    }
    return { setId, title, publishedDate, images };
  } catch {
    return { setId: '', title: '', publishedDate: '', images: [] };
  }
}

export async function fetchWikimediaDrugImagesClient(
  query: string
): Promise<FetchedProductImageCandidate[]> {
  const cleaned = query.trim();
  if (!cleaned || cleaned.length < 3) return [];
  try {
    const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
      `${cleaned} tablet OR box OR medication OR blister`
    )}&gsrnamespace=6&gsrlimit=6&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=800&format=json&origin=*`;
    const res = await fetchWithTimeout(apiUrl, 5000);
    if (!res.ok) return [];
    const data = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            title?: string;
            imageinfo?: Array<{
              url?: string;
              thumburl?: string;
              mime?: string;
              width?: number;
            }>;
          }
        >;
      };
    };
    const pages = Object.values(data.query?.pages || {});
    const out: FetchedProductImageCandidate[] = [];
    for (const p of pages) {
      const info = p.imageinfo?.[0];
      const imgUrl = sanitizeHttpUrl(info?.thumburl || info?.url || '');
      const mime = (info?.mime || '').toLowerCase();
      if (!imgUrl) continue;
      if ((mime && !mime.startsWith('image/')) || mime === 'image/svg+xml') continue;
      if ((info?.width || 0) > 0 && (info?.width || 0) < 180) continue;
      const tLower = `${p.title || ''}`.toLowerCase();
      if (/structure|skeletal|formula|molecule|2d\.svg|ball-and-stick/.test(tLower)) continue;
      out.push({
        id: `wiki-${out.length}`,
        url: imgUrl,
        proxyUrl: imgUrl,
        category: /blister/.test(tLower)
          ? 'blister'
          : /bottle|vial/.test(tLower)
            ? 'bottle'
            : /tablet|pill|capsule/.test(tLower)
              ? 'tablet'
              : 'carton_front',
        title: (p.title || cleaned).replace(/^File:/i, ''),
        sourceName: 'Wikimedia Commons',
        sourceUrl: imgUrl,
      });
      if (out.length >= 4) break;
    }
    return out;
  } catch {
    return [];
  }
}

export async function fetchRxNormAndMedlinePlusClient(drugName: string): Promise<{
  source: ExternalSourceRef | null;
  summary: string;
}> {
  const cleaned = normalizeUsanTerm(drugName).trim();
  if (!cleaned || cleaned.length < 2) return { source: null, summary: '' };
  try {
    const rxRes = await fetchWithTimeout(
      `https://rxnav.nlm.nih.gov/REST/rxcui.json?name=${encodeURIComponent(cleaned)}`,
      4500
    );
    if (!rxRes.ok) return { source: null, summary: '' };
    const rxJson = (await rxRes.json()) as { idGroup?: { rxnormId?: string[] } };
    const rxcui = rxJson.idGroup?.rxnormId?.[0];
    if (!rxcui) return { source: null, summary: '' };

    const mpUrl = `https://connect.medlineplus.gov/service?mainSearchCriteria.v.cs=2.16.840.1.113883.6.88&mainSearchCriteria.v.c=${encodeURIComponent(rxcui)}&knowledgeResponseType=application/json`;
    const mpRes = await fetchWithTimeout(mpUrl, 4500);
    if (!mpRes.ok) return { source: null, summary: '' };
    const mpJson = (await mpRes.json()) as {
      feed?: {
        entry?: Array<{
          title?: { _value?: string };
          link?: Array<{ href?: string }>;
          summary?: { _value?: string };
          updated?: { _value?: string };
        }>;
      };
    };
    const entry = mpJson.feed?.entry?.[0];
    const link = sanitizeHttpUrl(entry?.link?.[0]?.href || '');
    const rawSummary = (entry?.summary?._value || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!link) return { source: null, summary: rawSummary.slice(0, 600) };
    return {
      source: {
        sourceName: 'MedlinePlus (NIH)',
        sourceType: 'MedlinePlus',
        publicationTitle: entry?.title?._value || `${cleaned} — MedlinePlus Drug Information`,
        url: link,
        publishedDate: (entry?.updated?._value || '').slice(0, 10),
        supportedSections: ['ملخص سريري ومعلومات المريض'],
      },
      summary: rawSummary.slice(0, 800),
    };
  } catch {
    return { source: null, summary: '' };
  }
}

export async function fetchPubMedReferencesClient(
  drugName: string
): Promise<ExternalSourceRef[]> {
  const cleaned = normalizeUsanTerm(drugName).trim();
  if (!cleaned || cleaned.length < 3) return [];
  try {
    const term = `${cleaned}[Title] AND (pharmacology[MeSH Terms] OR clinical OR dosage OR safety)`;
    const esearchUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&sort=relevance&retmax=2&term=${encodeURIComponent(term)}`;
    const sRes = await fetchWithTimeout(esearchUrl, 4500);
    if (!sRes.ok) return [];
    const sJson = (await sRes.json()) as { esearchresult?: { idlist?: string[] } };
    const ids = sJson.esearchresult?.idlist || [];
    if (ids.length === 0) return [];

    const sumUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${encodeURIComponent(ids.join(','))}`;
    const sumRes = await fetchWithTimeout(sumUrl, 4500);
    if (!sumRes.ok) return [];
    const sumJson = (await sumRes.json()) as {
      result?: Record<string, { uid?: string; title?: string; pubdate?: string; source?: string }>;
    };
    const refs: ExternalSourceRef[] = [];
    for (const id of ids) {
      const item = sumJson.result?.[id];
      if (!item?.title) continue;
      refs.push({
        sourceName: `PubMed (${item.source || 'NCBI'})`,
        sourceType: 'Other',
        publicationTitle: item.title.replace(/\s+/g, ' ').trim(),
        url: `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(id)}/`,
        publishedDate: (item.pubdate || '').slice(0, 12),
        supportedSections: ['أبحاث ومراجع علمية محكّمة (PubMed)'],
      });
    }
    return refs;
  } catch {
    return [];
  }
}

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getProviderSummary,
  isProviderConfigured,
  routeFreeAiTextJson,
  sanitizeSecretError,
  type FreeProviderId,
  type ProviderHealthStatus,
} from './freeAiRouter.ts';

export const GOOGLE_CLOUD_MONTHLY_FREE_CHAR_LIMIT = 500_000 as const;

const QUOTA_LEDGER_PATH = path.join(os.tmpdir(), 'pharmacology_gct_quota_v1.json');
const TRANSLATION_CACHE_PATH = path.join(os.tmpdir(), 'pharmacology_tr_cache_v1.json');
const MAX_CACHE_ENTRIES = 1200;

export interface GoogleCloudTranslationStatus {
  configured: boolean;
  available: boolean;
  status: ProviderHealthStatus;
  monthlyLimitChars: number;
  monthlyUsedChars: number;
  remainingChars: number;
  monthKey: string;
  cooldownRemainingSeconds: number;
  cacheHits: number;
  cacheSize: number;
  quotaSourceNoteAr: string;
  messageAr: string;
  lastError: string;
}

export interface TranslationQuotaSnapshot {
  googleCloudConfigured: boolean;
  googleCloudStatus: ProviderHealthStatus;
  monthlyLimitChars: number;
  monthlyUsedChars: number;
  remainingChars: number;
  monthKey: string;
  cacheHits: number;
}

export interface AutoTranslationBatchMeta {
  engineUsed: string;
  engineNameAr: string;
  translatedFieldCount: number;
  cacheHits: number;
  remainingMonthlyChars: number | null;
  monthlyLimitChars: number | null;
}

interface QuotaLedgerState {
  monthKey: string;
  usedChars: number;
  monthlyExhausted: boolean;
  lastUpdatedAt: string;
}

interface CachedTranslationRecord {
  translatedText: string;
  providerId: string;
  providerName: string;
  modelId: string;
  sourceLabel: string;
  formattingSummaryAr: string;
  clinicalAmbiguityNoteAr: string;
  cachedAt: string;
}

const IDENTITY_ENGLISH_FIELDS = new Set<string>([
  'genericName',
  'brandName',
  'canonicalEnglishName',
  'barcode',
  'registrationNumber',
  'price',
  'currency',
]);

const FREE_AI_FAILOVER_PROVIDERS: readonly FreeProviderId[] = [
  'gemini',
  'groq',
  'openrouter',
  'cloudflare',
  'cerebras',
  'huggingface',
];

function getUtcMonthKey(): string {
  const d = new Date();
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function readCleanSecret(name: string): string {
  const val = (process.env[name] || '').trim();
  if (
    !val ||
    val === 'undefined' ||
    val === 'null' ||
    val.startsWith('MY_') ||
    val.includes('YOUR_') ||
    val.length < 10
  ) {
    return '';
  }
  return val;
}

export function getGoogleCloudTranslateApiKey(): string {
  return (
    readCleanSecret('GOOGLE_CLOUD_TRANSLATE_API_KEY') ||
    readCleanSecret('GOOGLE_TRANSLATE_API_KEY') ||
    readCleanSecret('GOOGLE_CLOUD_API_KEY')
  );
}

// Persistent monthly quota ledger (capped strictly at 500,000 chars/month)
let quotaState: QuotaLedgerState = loadQuotaLedger();
let gctCooldownUntil = 0;
let gctStatus: ProviderHealthStatus = getGoogleCloudTranslateApiKey() ? 'ready' : 'not_configured';
let gctLastError = '';
let totalCacheHits = 0;

function loadQuotaLedger(): QuotaLedgerState {
  const currentMonth = getUtcMonthKey();
  try {
    if (fs.existsSync(QUOTA_LEDGER_PATH)) {
      const raw = JSON.parse(fs.readFileSync(QUOTA_LEDGER_PATH, 'utf8')) as Partial<QuotaLedgerState>;
      if (raw && raw.monthKey === currentMonth && typeof raw.usedChars === 'number') {
        const used = Math.max(0, Math.min(GOOGLE_CLOUD_MONTHLY_FREE_CHAR_LIMIT, Math.floor(raw.usedChars)));
        return {
          monthKey: currentMonth,
          usedChars: used,
          monthlyExhausted: Boolean(raw.monthlyExhausted) || used >= GOOGLE_CLOUD_MONTHLY_FREE_CHAR_LIMIT,
          lastUpdatedAt: typeof raw.lastUpdatedAt === 'string' ? raw.lastUpdatedAt : new Date().toISOString(),
        };
      }
    }
  } catch {
    // Ignore corrupt temp state and reset cleanly for month
  }
  return {
    monthKey: currentMonth,
    usedChars: 0,
    monthlyExhausted: false,
    lastUpdatedAt: new Date().toISOString(),
  };
}

function ensureCurrentMonthQuota(): QuotaLedgerState {
  const currentMonth = getUtcMonthKey();
  if (quotaState.monthKey !== currentMonth) {
    quotaState = {
      monthKey: currentMonth,
      usedChars: 0,
      monthlyExhausted: false,
      lastUpdatedAt: new Date().toISOString(),
    };
    gctStatus = getGoogleCloudTranslateApiKey() ? 'ready' : 'not_configured';
    gctCooldownUntil = 0;
    gctLastError = '';
    persistQuotaLedger();
  }
  return quotaState;
}

function persistQuotaLedger(): void {
  try {
    fs.writeFileSync(QUOTA_LEDGER_PATH, JSON.stringify(quotaState), 'utf8');
  } catch {
    // Ignore read-only fs if unavailable
  }
}

function recordGoogleCloudCharsUsed(charCount: number): void {
  const state = ensureCurrentMonthQuota();
  state.usedChars = Math.min(GOOGLE_CLOUD_MONTHLY_FREE_CHAR_LIMIT, state.usedChars + Math.max(0, charCount));
  if (state.usedChars >= GOOGLE_CLOUD_MONTHLY_FREE_CHAR_LIMIT) {
    state.monthlyExhausted = true;
    gctStatus = 'quota_exhausted';
  }
  state.lastUpdatedAt = new Date().toISOString();
  persistQuotaLedger();
}

// Persistent LRU translation cache (zero duplicate consumption across drugs/requests)
const translationCache = new Map<string, CachedTranslationRecord>();
let cacheLoaded = false;

function ensureCacheLoaded(): void {
  if (cacheLoaded) return;
  cacheLoaded = true;
  try {
    if (fs.existsSync(TRANSLATION_CACHE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(TRANSLATION_CACHE_PATH, 'utf8')) as Array<
        [string, CachedTranslationRecord]
      >;
      if (Array.isArray(parsed)) {
        for (const entry of parsed.slice(-MAX_CACHE_ENTRIES)) {
          if (
            Array.isArray(entry) &&
            typeof entry[0] === 'string' &&
            entry[1] &&
            typeof entry[1].translatedText === 'string'
          ) {
            translationCache.set(entry[0], entry[1]);
          }
        }
      }
    }
  } catch {
    // Ignore cache file read issues
  }
}

let cachePersistTimer: NodeJS.Timeout | null = null;
function schedulePersistCache(): void {
  if (cachePersistTimer) return;
  cachePersistTimer = setTimeout(() => {
    cachePersistTimer = null;
    try {
      const entries = Array.from(translationCache.entries()).slice(-MAX_CACHE_ENTRIES);
      fs.writeFileSync(TRANSLATION_CACHE_PATH, JSON.stringify(entries), 'utf8');
    } catch {
      // Non-critical
    }
  }, 1500);
}

function normalizeCacheFieldGroup(fieldKey: string): string {
  const k = fieldKey.toLowerCase();
  if (k.includes('dosage') || k.includes('dose') || k.includes('administration')) return 'dosing';
  if (k.includes('indication')) return 'indication';
  if (k.includes('contraindication') || k.includes('warning') || k.includes('precaution')) return 'warning';
  if (k.includes('sideeffect') || k.includes('adverse')) return 'adverse';
  if (k.includes('interaction')) return 'interaction';
  if (k.includes('mechanism') || k.includes('pharmacok') || k.includes('pharmacod')) return 'pharma';
  return 'general';
}

function buildTranslationCacheKey(
  text: string,
  sourceLang: 'en' | 'ar',
  targetLang: 'en' | 'ar',
  fieldKey: string
): string {
  const normalizedText = text.replace(/\s+/g, ' ').trim();
  const group = normalizeCacheFieldGroup(fieldKey);
  return crypto
    .createHash('sha256')
    .update(`${sourceLang}->${targetLang}|${group}|${normalizedText}`)
    .digest('hex');
}

function getCachedTranslation(
  text: string,
  sourceLang: 'en' | 'ar',
  targetLang: 'en' | 'ar',
  fieldKey: string
): CachedTranslationRecord | null {
  ensureCacheLoaded();
  const key = buildTranslationCacheKey(text, sourceLang, targetLang, fieldKey);
  const hit = translationCache.get(key);
  if (!hit) return null;
  // Refresh LRU position
  translationCache.delete(key);
  translationCache.set(key, hit);
  totalCacheHits += 1;
  return hit;
}

function setCachedTranslation(
  text: string,
  sourceLang: 'en' | 'ar',
  targetLang: 'en' | 'ar',
  fieldKey: string,
  rec: CachedTranslationRecord
): void {
  ensureCacheLoaded();
  const key = buildTranslationCacheKey(text, sourceLang, targetLang, fieldKey);
  if (translationCache.has(key)) {
    translationCache.delete(key);
  }
  translationCache.set(key, rec);
  while (translationCache.size > MAX_CACHE_ENTRIES) {
    const oldest = translationCache.keys().next().value;
    if (!oldest) break;
    translationCache.delete(oldest);
  }
  schedulePersistCache();
}

export function getGoogleCloudTranslationStatus(): GoogleCloudTranslationStatus {
  const apiKey = getGoogleCloudTranslateApiKey();
  const state = ensureCurrentMonthQuota();
  const remaining = Math.max(0, GOOGLE_CLOUD_MONTHLY_FREE_CHAR_LIMIT - state.usedChars);
  const now = Date.now();
  const cooldownRemainingSeconds = gctCooldownUntil > now ? Math.ceil((gctCooldownUntil - now) / 1000) : 0;

  let status: ProviderHealthStatus;
  if (!apiKey) {
    status = 'not_configured';
  } else if (state.monthlyExhausted || remaining <= 0) {
    status = 'quota_exhausted';
  } else if (gctStatus === 'auth_error') {
    status = 'auth_error';
  } else if (gctStatus === 'quota_exhausted') {
    status = 'quota_exhausted';
  } else if (cooldownRemainingSeconds > 0 && gctStatus === 'rate_limited') {
    status = 'rate_limited';
  } else {
    status = 'ready';
  }

  let messageAr = '';
  if (!apiKey) {
    messageAr =
      'مفتاح Google Cloud Translation غير مضاف بالخادم حالياً — يعمل النظام تلقائياً بالمحركات المجانية البديلة (Gemini وغيرها) بتكلفة 0 ريال.';
  } else if (status === 'quota_exhausted') {
    messageAr = `اكتملت الحصة المجانية الشهرية لـ Google Cloud Translation (${GOOGLE_CLOUD_MONTHLY_FREE_CHAR_LIMIT.toLocaleString('en-US')} حرف/شهر) — تم التحويل التلقائي لمحرك Gemini والمحركات المجانية دون أي خصم مدفوع.`;
  } else if (status === 'auth_error') {
    messageAr =
      'مفتاح Google Cloud Translation مرفوض أو غير مفعّل لخدمة Cloud Translation API — يعمل النظام بالمحركات المجانية البديلة.';
  } else if (status === 'rate_limited') {
    messageAr = `حد مؤقت في Google Cloud Translation (${cooldownRemainingSeconds}ث) — التحويل التلقائي لمحرك Gemini متاح.`;
  } else {
    messageAr = `Google Cloud Translation نشط (المتبقي هذا الشهر: ${remaining.toLocaleString('en-US')} / ${GOOGLE_CLOUD_MONTHLY_FREE_CHAR_LIMIT.toLocaleString('en-US')} حرف مجاني).`;
  }

  return {
    configured: Boolean(apiKey),
    available: status === 'ready',
    status,
    monthlyLimitChars: GOOGLE_CLOUD_MONTHLY_FREE_CHAR_LIMIT,
    monthlyUsedChars: state.usedChars,
    remainingChars: remaining,
    monthKey: state.monthKey,
    cooldownRemainingSeconds,
    cacheHits: totalCacheHits,
    cacheSize: translationCache.size,
    quotaSourceNoteAr:
      'يُحتسب الرصيد المتبقي عبر عدّاد الاستهلاك الشهري المحلي للخادم (الحد المجاني الرسمي: 500,000 حرف/شهر، ويُحظر أي استهلاك مدفوع تلقائياً عند الوصول للحد).',
    messageAr,
    lastError: gctLastError,
  };
}

export function getTranslationQuotaSnapshot(): TranslationQuotaSnapshot {
  const g = getGoogleCloudTranslationStatus();
  return {
    googleCloudConfigured: g.configured,
    googleCloudStatus: g.status,
    monthlyLimitChars: g.monthlyLimitChars,
    monthlyUsedChars: g.monthlyUsedChars,
    remainingChars: g.remainingChars,
    monthKey: g.monthKey,
    cacheHits: g.cacheHits,
  };
}

/**
 * Ensures genericName / brandName strictly retain ONLY original English/Latin pharmaceutical spelling
 * and never contain translated Arabic text or Arabic qualifiers (such as "متعدد").
 */
export function sanitizeEnglishIdentityField(raw: unknown, fallbackEnglish = ''): string {
  const str = typeof raw === 'string' ? raw.trim() : '';
  const fallback = typeof fallbackEnglish === 'string' ? fallbackEnglish.trim() : '';

  const stripArabicParts = (input: string): string => {
    // Remove Arabic parenthetical blocks like "(أموكسيسيلين)" or "(أو متعدد)"
    let cleaned = input.replace(/\([^)]*[\u0600-\u06FF][^)]*\)/g, ' ');
    // Remove Arabic script sequences and Arabic punctuation marks
    cleaned = cleaned.replace(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+/g, ' ');
    cleaned = cleaned.replace(/[،؛؟]/g, ' ');
    // Clean dangling separators like "Amoxil / " or " / Augmentin" or "- + -"
    cleaned = cleaned
      .replace(/(?:^|\s)[\/\\|+,;-]+\s*$/g, '')
      .replace(/^\s*[\/\\|+,;-]+(?:\s|$)/g, '')
      .replace(/\s*\/\s*\/\s*/g, ' / ')
      .replace(/\s{2,}/g, ' ')
      .trim();
    // Require at least one ASCII Latin letter to be considered a valid English drug name
    return /[A-Za-z]/.test(cleaned) ? cleaned : '';
  };

  const primaryClean = stripArabicParts(str);
  if (primaryClean) return primaryClean;
  const fallbackClean = stripArabicParts(fallback);
  return fallbackClean;
}

export function isStrictlyEnglishIdentityField(fieldKey: string): boolean {
  return IDENTITY_ENGLISH_FIELDS.has(fieldKey);
}

/**
 * Detects whether a clinical or packaging field contains untranslated English prose/labels
 * that should be translated to Arabic, while avoiding burning quota on pure numeric doses like "500 mg".
 */
export function needsArabicTranslation(text: string): boolean {
  const trimmed = (text || '').trim();
  if (!trimmed || trimmed.length < 2) return false;

  // Skip URLs or pure codes/numbers + pharmaceutical units (e.g. "500 mg", "125 mg/5 mL", "20%")
  if (/^https?:\/\//i.test(trimmed)) return false;
  if (
    /^[\d.,\s/%+\-–()]+(?:mg|mcg|ug|µg|g|kg|ml|mL|l|L|iu|IU|meq|mEq|mmol|hrs?|h)?(?:\s*\/\s*[\d.,\s]*(?:mg|ml|mL|l|L|g|hr|h))?[\d.,\s/%+\-–()]*$/i.test(
      trimmed
    )
  ) {
    return false;
  }

  const arMatches = trimmed.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g) || [];
  const enMatches = trimmed.match(/[A-Za-z]/g) || [];
  if (enMatches.length === 0) return false;

  // If zero Arabic characters and at least 2 English letters -> definitely needs translation
  if (arMatches.length === 0 && enMatches.length >= 2) return true;

  // Mixed raw FDA fallback text (mostly English with very little Arabic)
  if (enMatches.length >= 30 && arMatches.length / (arMatches.length + enMatches.length) < 0.22) {
    return true;
  }

  return false;
}

// Offline/last-resort deterministic normalization for common short FDA packaging/route terms (never used for long prose)
const SHORT_FDA_METADATA_TERMS: ReadonlyArray<[RegExp, string]> = [
  [/\bFILM[- ]?COATED TABLETS?\b/gi, 'أقراص مغلفة بالفيلم'],
  [/\bEXTENDED[- ]?RELEASE TABLETS?\b/gi, 'أقراص ممتدة المفعول'],
  [/\bSUSTAINED[- ]?RELEASE TABLETS?\b/gi, 'أقراص طويلة المفعول'],
  [/\bCHEWABLE TABLETS?\b/gi, 'أقراص للمضغ'],
  [/\bEFFERVESCENT TABLETS?\b/gi, 'أقراص فوارة'],
  [/\bDISPERSIBLE TABLETS?\b/gi, 'أقراص قابلة للتشتت'],
  [/\bTABLETS?,?\s*FILM[- ]?COATED\b/gi, 'أقراص مغلفة بالفيلم'],
  [/\bTABLETS?\b/gi, 'أقراص'],
  [/\bSOFT GELATIN CAPSULES?\b/gi, 'كبسولات جيلاتينية رخوة'],
  [/\bCAPSULES?\b/gi, 'كبسولات'],
  [/\bORAL SUSPENSION\b/gi, 'معلق فموي'],
  [/\bORAL SOLUTION\b/gi, 'محلول فموي'],
  [/\bSUSPENSION\b/gi, 'معلق'],
  [/\bSOLUTION\b/gi, 'محلول'],
  [/\bSYRUP\b/gi, 'شراب'],
  [/\bINJECTION\b/gi, 'حقن'],
  [/\bINTRAVENOUS\b/gi, 'عن طريق الوريد (IV)'],
  [/\bINTRAMUSCULAR\b/gi, 'عن طريق العضل (IM)'],
  [/\bSUBCUTANEOUS\b/gi, 'تحت الجلد (SC)'],
  [/\bORAL\b/gi, 'عن طريق الفم'],
  [/\bTOPICAL\b/gi, 'موضعي'],
  [/\bCREAM\b/gi, 'كريم'],
  [/\bOINTMENT\b/gi, 'مرهم'],
  [/\bGEL\b/gi, 'جل'],
  [/\bEYE DROPS?\b/gi, 'قطرات للعين'],
  [/\bOPHTHALMIC\b/gi, 'للاستخدام العيني'],
  [/\bNASAL SPRAY\b/gi, 'بخاخ للأنف'],
  [/\bINHALATION\b/gi, 'للاستنشاق'],
  [/\bSUPPOSITOR(?:Y|IES)\b/gi, 'تحاميل'],
  [/\bPOWDER FOR ORAL SUSPENSION\b/gi, 'مسحوق لتحضير معلق فموي'],
  [/\bVIALS?\b/gi, 'قارورة (فيال)'],
  [/\bAMPOULES?\b/gi, 'أمبولات'],
  [/\bBLISTER\b/gi, 'شريط'],
  [/\bBOTTLE\b/gi, 'عبوة / زجاجة'],
  [/\bUNITED STATES\b|\bUSA\b/gi, 'الولايات المتحدة'],
  [/\bSAUDI ARABIA\b|\bKSA\b/gi, 'المملكة العربية السعودية'],
  [/\bGERMANY\b/gi, 'ألمانيا'],
  [/\bSWITZERLAND\b/gi, 'سويسرا'],
  [/\bUNITED KINGDOM\b|\bUK\b/gi, 'المملكة المتحدة'],
  [/\bFRANCE\b/gi, 'فرنسا'],
  [/\bJORDAN\b/gi, 'الأردن'],
  [/\bEGYPT\b/gi, 'مصر'],
  [/\bINDIA\b/gi, 'الهند'],
];

function translateShortMetadataDeterministically(text: string): string {
  let out = text.trim();
  for (const [pattern, ar] of SHORT_FDA_METADATA_TERMS) {
    out = out.replace(pattern, ar);
  }
  return out;
}

function decodeHtmlEntitiesBasic(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

function protectTermsInText(
  text: string,
  protectedTerms: string[]
): { masked: string; tokens: Array<{ marker: string; original: string }> } {
  const uniqueTerms = Array.from(
    new Set(
      protectedTerms
        .map((t) => sanitizeEnglishIdentityField(t))
        .filter((t) => t.length >= 4 && !/^\d+$/.test(t))
    )
  )
    .sort((a, b) => b.length - a.length)
    .slice(0, 10);

  let masked = text;
  const tokens: Array<{ marker: string; original: string }> = [];

  for (let i = 0; i < uniqueTerms.length; i++) {
    const term = uniqueTerms[i];
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`\\b${escaped}\\b`, 'gi');
    if (regex.test(masked)) {
      const marker = `PHARM_KEEP_${i}_TOKEN`;
      masked = masked.replace(regex, (matched) => {
        tokens.push({ marker, original: matched });
        return marker;
      });
    }
  }
  return { masked, tokens };
}

function restoreProtectedTerms(
  text: string,
  tokens: Array<{ marker: string; original: string }>
): string {
  let out = text;
  const seen = new Map<string, string>();
  for (const t of tokens) {
    if (!seen.has(t.marker)) seen.set(t.marker, t.original);
  }
  for (const [marker, original] of seen.entries()) {
    out = out.replace(new RegExp(marker.replace(/_/g, '[_\\s]*'), 'gi'), original);
  }
  return out;
}

/**
 * Calls Google Cloud Translation API v2 with strict 500,000 chars/month cap enforcement.
 * Supports batching multiple texts in one HTTP call cleanly.
 */
async function callGoogleCloudTranslateBatch(options: {
  texts: string[];
  sourceLang: 'en' | 'ar';
  targetLang: 'en' | 'ar';
  protectedTerms?: string[];
  timeoutMs?: number;
}): Promise<{ translatedTexts: string[]; charsBilled: number; latencyMs: number }> {
  const apiKey = getGoogleCloudTranslateApiKey();
  if (!apiKey) {
    throw Object.assign(new Error('GOOGLE_CLOUD_NOT_CONFIGURED'), {
      code: 'GOOGLE_CLOUD_NOT_CONFIGURED',
    });
  }

  const state = ensureCurrentMonthQuota();
  const totalRequestedChars = options.texts.reduce((acc, t) => acc + t.length, 0);
  const remaining = GOOGLE_CLOUD_MONTHLY_FREE_CHAR_LIMIT - state.usedChars;

  if (state.monthlyExhausted || remaining < totalRequestedChars || remaining <= 0) {
    state.monthlyExhausted = true;
    gctStatus = 'quota_exhausted';
    persistQuotaLedger();
    throw Object.assign(
      new Error('GOOGLE_CLOUD_FREE_TIER_LIMIT_REACHED'),
      { code: 'QUOTA_EXHAUSTED' }
    );
  }

  if (gctCooldownUntil > Date.now()) {
    throw Object.assign(new Error('GOOGLE_CLOUD_COOLDOWN'), { code: 'RATE_LIMITED' });
  }

  const protectedList = (options.protectedTerms || []).filter(Boolean);
  const prepared = options.texts.map((t) => protectTermsInText(t, protectedList));

  const startedAt = Date.now();
  const url = `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      q: prepared.map((p) => p.masked),
      source: options.sourceLang,
      target: options.targetLang,
      format: 'text',
    }),
    signal: AbortSignal.timeout(options.timeoutMs ?? 12_000),
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    const safeMsg = sanitizeSecretError(errBody).slice(0, 220);
    gctLastError = safeMsg;
    const lower = safeMsg.toLowerCase();

    if (res.status === 401 || (res.status === 403 && lower.includes('api key'))) {
      gctStatus = 'auth_error';
      throw Object.assign(new Error(`Google Cloud Translation Auth Error: ${safeMsg}`), {
        code: 'AUTH_ERROR',
        httpStatus: res.status,
      });
    }
    if (
      res.status === 429 ||
      res.status === 403 ||
      lower.includes('quota') ||
      lower.includes('limit') ||
      lower.includes('billing')
    ) {
      if (lower.includes('daily') || lower.includes('monthly') || lower.includes('billing')) {
        gctStatus = 'quota_exhausted';
        gctCooldownUntil = Date.now() + 30 * 60 * 1000;
      } else {
        gctStatus = 'rate_limited';
        gctCooldownUntil = Date.now() + 90 * 1000;
      }
      throw Object.assign(new Error(`Google Cloud Translation Quota/Limit: ${safeMsg}`), {
        code: 'QUOTA_EXHAUSTED',
        httpStatus: res.status,
      });
    }

    gctStatus = 'error';
    throw Object.assign(new Error(`Google Cloud Translation HTTP ${res.status}: ${safeMsg}`), {
      code: 'UPSTREAM_ERROR',
      httpStatus: res.status,
    });
  }

  const json = (await res.json()) as {
    data?: {
      translations?: Array<{ translatedText?: string }>;
    };
  };

  const rows = json.data?.translations || [];
  if (rows.length !== options.texts.length) {
    throw Object.assign(new Error('Google Cloud Translation returned mismatched array length'), {
      code: 'UPSTREAM_ERROR',
    });
  }

  recordGoogleCloudCharsUsed(totalRequestedChars);
  gctStatus = quotaState.monthlyExhausted ? 'quota_exhausted' : 'ready';
  gctLastError = '';

  const translatedTexts = rows.map((row, idx) => {
    const decoded = decodeHtmlEntitiesBasic(String(row.translatedText || ''));
    return restoreProtectedTerms(decoded, prepared[idx].tokens).trim();
  });

  return {
    translatedTexts,
    charsBilled: totalRequestedChars,
    latencyMs: Date.now() - startedAt,
  };
}

export async function translateSingleFieldViaAutoRouter(options: {
  fieldKey: string;
  fieldLabel: string;
  rawText: string;
  sourceLang: 'en' | 'ar';
  targetLang: 'en' | 'ar';
  protectedTerms?: string[];
  buildAiPromptParts: () => { systemPrompt: string; userPrompt: string };
}): Promise<{
  translatedText: string;
  providerId: string;
  providerName: string;
  modelId: string;
  sourceLabel: string;
  latencyMs: number;
  failoverOccurred: boolean;
  cached: boolean;
  formattingSummaryAr: string;
  clinicalAmbiguityNoteAr: string;
  quotaSnapshot: TranslationQuotaSnapshot;
}> {
  const { fieldKey, rawText, sourceLang, targetLang } = options;

  // 1. Check normalized translation cache FIRST (0 quota, 0 latency)
  const cached = getCachedTranslation(rawText, sourceLang, targetLang, fieldKey);
  if (cached) {
    return {
      translatedText: cached.translatedText,
      providerId: cached.providerId,
      providerName: cached.providerName,
      modelId: cached.modelId,
      sourceLabel: `${cached.sourceLabel} (مخزن مؤقتاً)`,
      latencyMs: 1,
      failoverOccurred: false,
      cached: true,
      formattingSummaryAr: cached.formattingSummaryAr,
      clinicalAmbiguityNoteAr: cached.clinicalAmbiguityNoteAr,
      quotaSnapshot: getTranslationQuotaSnapshot(),
    };
  }

  let gctFailoverReason = false;

  // 2. Primary Engine: Google Cloud Translation API (500,000 free chars/month)
  const gctStatusNow = getGoogleCloudTranslationStatus();
  if (gctStatusNow.available && rawText.length <= 12_000) {
    try {
      const gctRes = await callGoogleCloudTranslateBatch({
        texts: [rawText],
        sourceLang,
        targetLang,
        protectedTerms: options.protectedTerms,
      });
      const outText = gctRes.translatedTexts[0] || '';
      if (outText) {
        const snap = getTranslationQuotaSnapshot();
        const rec: CachedTranslationRecord = {
          translatedText: outText,
          providerId: 'google_cloud',
          providerName: 'Google Cloud Translation (مجاني - 500,000 حرف/شهر)',
          modelId: 'google-cloud-translate-v2',
          sourceLabel: 'Google Cloud Translation (مجاني)',
          formattingSummaryAr: 'ترجمة آلية مباشرة عبر Google Cloud Translation مع حماية الأسماء الدوائية والأرقام.',
          clinicalAmbiguityNoteAr: '',
          cachedAt: new Date().toISOString(),
        };
        setCachedTranslation(rawText, sourceLang, targetLang, fieldKey, rec);
        return {
          ...rec,
          latencyMs: gctRes.latencyMs,
          failoverOccurred: false,
          cached: false,
          quotaSnapshot: snap,
        };
      }
    } catch {
      gctFailoverReason = true;
    }
  } else if (gctStatusNow.configured) {
    gctFailoverReason = true;
  }

  // 3. Assistant / Failover Engine: Gemini Free Tier -> Other Free Providers (NEVER OpenAI / paid billing)
  const configuredFree = FREE_AI_FAILOVER_PROVIDERS.filter((pid) => isProviderConfigured(pid));
  if (configuredFree.length === 0) {
    const errCode =
      gctStatusNow.status === 'quota_exhausted' ? 'FREE_QUOTA_EXHAUSTED' : 'FREE_AI_NOT_CONFIGURED';
    const msg =
      gctStatusNow.status === 'quota_exhausted'
        ? 'اكتملت الحصة المجانية الشهرية لـ Google Cloud Translation (500,000 حرف) ولا يتوفر محرك مجاني احتياطي مُعد حالياً. لن يتم إجراء أي خصم مدفوع — يمكنك استخدام «الترجمة المحلية (دون إنترنت)».'
        : 'لا يوجد محرك ترجمة مجاني مُعدّ على الخادم حالياً (Google Cloud Translation أو Gemini). يمكنك استخدام «الترجمة المحلية (دون إنترنت)» الآن.';
    throw Object.assign(new Error(msg), {
      code: errCode,
      httpStatus: errCode === 'FREE_QUOTA_EXHAUSTED' ? 429 : 503,
      providerStatus: errCode === 'FREE_QUOTA_EXHAUSTED' ? 'quota_exhausted' : 'not_configured',
    });
  }

  const { systemPrompt, userPrompt } = options.buildAiPromptParts();
  const routed = await routeFreeAiTextJson<{
    translatedText?: string;
    formattingSummaryAr?: string;
    clinicalAmbiguityNoteAr?: string;
  }>({
    systemPrompt,
    userPrompt,
    timeoutMs: 28_000,
    enginePreference: 'gemini',
    excludeProviders: ['openai'],
    taskComplexity: rawText.length > 900 ? 'complex' : 'standard',
  });

  const translatedText =
    typeof routed.data?.translatedText === 'string' ? routed.data.translatedText.trim() : '';
  if (!translatedText) {
    throw Object.assign(new Error('EMPTY_FREE_AI_RESPONSE'), {
      code: 'EMPTY_FREE_AI_RESPONSE',
      httpStatus: 502,
      providerStatus: 'error',
    });
  }

  const formattingSummaryAr =
    typeof routed.data?.formattingSummaryAr === 'string'
      ? routed.data.formattingSummaryAr.trim().slice(0, 300)
      : '';
  const clinicalAmbiguityNoteAr =
    typeof routed.data?.clinicalAmbiguityNoteAr === 'string'
      ? routed.data.clinicalAmbiguityNoteAr.trim().slice(0, 500)
      : '';

  const rec: CachedTranslationRecord = {
    translatedText,
    providerId: routed.meta.providerId,
    providerName: routed.meta.providerName,
    modelId: routed.meta.modelId,
    sourceLabel: `ترجمة مجانية (${routed.meta.providerName} · ${routed.meta.modelId})`,
    formattingSummaryAr,
    clinicalAmbiguityNoteAr,
    cachedAt: new Date().toISOString(),
  };
  setCachedTranslation(rawText, sourceLang, targetLang, fieldKey, rec);

  return {
    ...rec,
    latencyMs: routed.meta.latencyMs,
    failoverOccurred: gctFailoverReason || routed.meta.failoverOccurred,
    cached: false,
    quotaSnapshot: getTranslationQuotaSnapshot(),
  };
}

/**
 * Automatically translates non-Arabic English clinical/category/packaging fields during a NEW drug fetch
 * (Smart Entry search, barcode scan, image OCR, retry-missing-fields) using:
 * Cache -> Google Cloud Translation (500k free/month) -> Gemini/Free AI Batch -> Safe short metadata fallback.
 * Strictly NEVER translates genericName or brandName.
 */
export async function autoTranslateDrugFieldsBatch(options: {
  fields: Record<string, string | undefined>;
  protectedTerms?: string[];
  shortMetadataKeys?: string[];
}): Promise<{
  translated: Record<string, string>;
  meta: AutoTranslationBatchMeta;
}> {
  const shortKeysSet = new Set(
    options.shortMetadataKeys || ['dosageForm', 'administration', 'packSize', 'countryOfOrigin']
  );

  const pendingEntries: Array<{ key: string; text: string }> = [];
  const resultMap: Record<string, string> = {};
  let cacheHits = 0;

  for (const [key, rawVal] of Object.entries(options.fields)) {
    if (isStrictlyEnglishIdentityField(key)) continue;
    const text = typeof rawVal === 'string' ? rawVal.trim() : '';
    if (!text) continue;
    if (!needsArabicTranslation(text)) {
      resultMap[key] = text;
      continue;
    }

    const cached = getCachedTranslation(text, 'en', 'ar', key);
    if (cached) {
      resultMap[key] = cached.translatedText;
      cacheHits += 1;
    } else {
      pendingEntries.push({ key, text });
    }
  }

  if (pendingEntries.length === 0) {
    const snap = getTranslationQuotaSnapshot();
    return {
      translated: resultMap,
      meta: {
        engineUsed: cacheHits > 0 ? 'cache' : 'native_arabic',
        engineNameAr: cacheHits > 0 ? 'الذاكرة المخبأة (بدون استهلاك حصة)' : 'عربي أصيل',
        translatedFieldCount: cacheHits,
        cacheHits,
        remainingMonthlyChars: snap.googleCloudConfigured ? snap.remainingChars : null,
        monthlyLimitChars: snap.googleCloudConfigured ? snap.monthlyLimitChars : null,
      },
    };
  }

  let engineUsed = 'none';
  let engineNameAr = 'بدون ترجمة آلية';
  let translatedFieldCount = cacheHits;
  let remainingPending = [...pendingEntries];

  // Step 1: Google Cloud Translation (single batched HTTP call up to 40 entries)
  const gctStatusNow = getGoogleCloudTranslationStatus();
  if (gctStatusNow.available && remainingPending.length > 0) {
    try {
      const batchTexts = remainingPending.slice(0, 45).map((e) => e.text.slice(0, 2500));
      const gctOut = await callGoogleCloudTranslateBatch({
        texts: batchTexts,
        sourceLang: 'en',
        targetLang: 'ar',
        protectedTerms: options.protectedTerms,
        timeoutMs: 14_000,
      });

      const nextRemaining: typeof remainingPending = [];
      for (let i = 0; i < remainingPending.length; i++) {
        const entry = remainingPending[i];
        const tr = i < gctOut.translatedTexts.length ? gctOut.translatedTexts[i] : '';
        if (tr) {
          resultMap[entry.key] = tr;
          translatedFieldCount += 1;
          setCachedTranslation(entry.text, 'en', 'ar', entry.key, {
            translatedText: tr,
            providerId: 'google_cloud',
            providerName: 'Google Cloud Translation (مجاني)',
            modelId: 'google-cloud-translate-v2',
            sourceLabel: 'Google Cloud Translation (مجاني)',
            formattingSummaryAr: '',
            clinicalAmbiguityNoteAr: '',
            cachedAt: new Date().toISOString(),
          });
        } else {
          nextRemaining.push(entry);
        }
      }
      remainingPending = nextRemaining;
      engineUsed = 'google_cloud';
      engineNameAr = 'Google Cloud Translation (مجاني)';
    } catch {
      // Fail over seamlessly to Gemini / Free AI batch
    }
  }

  // Step 2: Failover to Gemini + Free AI single JSON batch if Google Cloud was unconfigured or hit cap
  if (remainingPending.length > 0) {
    const anyFreeConfigured = FREE_AI_FAILOVER_PROVIDERS.some((pid) => isProviderConfigured(pid));
    if (anyFreeConfigured) {
      try {
        const payloadObj: Record<string, string> = {};
        for (const item of remainingPending.slice(0, 32)) {
          payloadObj[item.key] = item.text.slice(0, 1400);
        }

        const protectedList = (options.protectedTerms || [])
          .map((t) => sanitizeEnglishIdentityField(t))
          .filter(Boolean)
          .slice(0, 6);

        const routed = await routeFreeAiTextJson<Record<string, string>>({
          systemPrompt:
            'You are an expert clinical pharmacist & medical translator. Translate all JSON string values from English into clear, formal Clinical Arabic, preserving every numeric dose, concentration, unit, and standard drug/enzyme/salt English name verbatim.',
          userPrompt: `
Translate the JSON dictionary values below into accurate professional Arabic medical text (matching key names).
CRITICAL RULES:
- Keep ALL numeric values, percentages, concentrations, and units (mg, mcg, mL, IU, %, hrs) exact.
${protectedList.length > 0 ? `- Preserve these drug/ingredient English names accurately: ${protectedList.join(', ')}` : ''}
- Never add facts or notes not in the original text.
- Format multi-item clinical text clearly with numbered points or bullets where helpful.

Input JSON:
${JSON.stringify(payloadObj)}

Return ONLY valid JSON with the exact same keys and translated Arabic values.
`.trim(),
          enginePreference: 'gemini',
          excludeProviders: ['openai'],
          taskComplexity: 'standard',
          timeoutMs: 20_000,
        });

        const trData = routed.data || {};
        const stillPending: typeof remainingPending = [];
        for (const item of remainingPending) {
          const val = typeof trData[item.key] === 'string' ? trData[item.key].trim() : '';
          if (val) {
            resultMap[item.key] = val;
            translatedFieldCount += 1;
            setCachedTranslation(item.text, 'en', 'ar', item.key, {
              translatedText: val,
              providerId: routed.meta.providerId,
              providerName: routed.meta.providerName,
              modelId: routed.meta.modelId,
              sourceLabel: `ترجمة مجانية (${routed.meta.providerName})`,
              formattingSummaryAr: '',
              clinicalAmbiguityNoteAr: '',
              cachedAt: new Date().toISOString(),
            });
          } else {
            stillPending.push(item);
          }
        }
        remainingPending = stillPending;
        engineUsed = engineUsed === 'google_cloud' ? `${engineUsed}+${routed.meta.providerId}` : routed.meta.providerId;
        engineNameAr =
          engineUsed.includes('google_cloud')
            ? `Google Cloud Translation + ${routed.meta.providerName}`
            : routed.meta.providerName;
      } catch {
        // Continue to deterministic short-metadata safety check
      }
    }
  }

  // Step 3: For remaining short FDA uppercase metadata only (e.g. "CAPSULE", "ORAL"), convert cleanly;
  // leave long clinical excerpts intact rather than generating partial fake translations.
  for (const item of remainingPending) {
    if (shortKeysSet.has(item.key) || item.text.length <= 60) {
      const converted = translateShortMetadataDeterministically(item.text);
      resultMap[item.key] = converted;
      if (converted !== item.text) {
        translatedFieldCount += 1;
      }
    } else {
      resultMap[item.key] = item.text;
    }
  }

  const finalSnap = getTranslationQuotaSnapshot();
  return {
    translated: resultMap,
    meta: {
      engineUsed,
      engineNameAr,
      translatedFieldCount,
      cacheHits,
      remainingMonthlyChars: finalSnap.googleCloudConfigured ? finalSnap.remainingChars : null,
      monthlyLimitChars: finalSnap.googleCloudConfigured ? finalSnap.monthlyLimitChars : null,
    },
  };
}

export function getFreeTranslationProvidersSummaryList(): Array<{
  id: FreeProviderId;
  nameAr: string;
  configured: boolean;
  status: ProviderHealthStatus;
  activeModel: string;
  cooldownRemainingSeconds: number;
}> {
  return FREE_AI_FAILOVER_PROVIDERS.map((id) => {
    const sum = getProviderSummary(id);
    return {
      id,
      nameAr: sum.nameAr,
      configured: sum.configured,
      status: sum.status,
      activeModel: sum.activeModel,
      cooldownRemainingSeconds: sum.cooldownRemainingSeconds,
    };
  });
}

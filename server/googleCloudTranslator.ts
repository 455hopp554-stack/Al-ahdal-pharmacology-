import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getProviderSummary,
  isProviderConfigured,
  routeFreeAiTextJson,
  type FreeProviderId,
  type ProviderHealthStatus,
} from './freeAiRouter.ts';

export const GOOGLE_CLOUD_MONTHLY_FREE_CHAR_LIMIT = 500_000 as const;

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

const GEMINI_ONLY_PROVIDERS: readonly FreeProviderId[] = ['gemini'];

function getUtcMonthKey(): string {
  const d = new Date();
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

let totalCacheHits = 0;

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
  const geminiSummary = getProviderSummary('gemini');
  return {
    configured: false,
    available: false,
    status: 'not_configured',
    monthlyLimitChars: GOOGLE_CLOUD_MONTHLY_FREE_CHAR_LIMIT,
    monthlyUsedChars: 0,
    remainingChars: GOOGLE_CLOUD_MONTHLY_FREE_CHAR_LIMIT,
    monthKey: getUtcMonthKey(),
    cooldownRemainingSeconds: geminiSummary.cooldownRemainingSeconds,
    cacheHits: totalCacheHits,
    cacheSize: translationCache.size,
    quotaSourceNoteAr: 'تعمل الترجمة السحابية حصرياً عبر Google Gemini باستخدام مفتاح VITE_GEMINI_API_KEY.',
    messageAr: geminiSummary.configured
      ? 'تعمل الترجمة السحابية عبر Google Gemini (VITE_GEMINI_API_KEY) فقط.'
      : 'مفتاح VITE_GEMINI_API_KEY غير مفعّل في الخادم — تتوفر الترجمة المحلية دون إنترنت.',
    lastError: geminiSummary.lastError,
  };
}

export function getTranslationQuotaSnapshot(): TranslationQuotaSnapshot {
  const g = getGoogleCloudTranslationStatus();
  return {
    googleCloudConfigured: false,
    googleCloudStatus: g.status,
    monthlyLimitChars: g.monthlyLimitChars,
    monthlyUsedChars: 0,
    remainingChars: g.remainingChars,
    monthKey: g.monthKey,
    cacheHits: g.cacheHits,
  };
}

/**
 * Ensures genericName / brandName strictly retain ONLY original English/Latin pharmaceutical spelling
 * and never contain translated Arabic text or Arabic qualifiers.
 */
export function sanitizeEnglishIdentityField(raw: unknown, fallbackEnglish = ''): string {
  const str = typeof raw === 'string' ? raw.trim() : '';
  const fallback = typeof fallbackEnglish === 'string' ? fallbackEnglish.trim() : '';

  const stripArabicParts = (input: string): string => {
    let cleaned = input.replace(/\([^)]*[\u0600-\u06FF][^)]*\)/g, ' ');
    cleaned = cleaned.replace(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+/g, ' ');
    cleaned = cleaned.replace(/[،؛؟]/g, ' ');
    cleaned = cleaned
      .replace(/(?:^|\s)[\/\\|+,;-]+\s*$/g, '')
      .replace(/^\s*[\/\\|+,;-]+(?:\s|$)/g, '')
      .replace(/\s*\/\s*\/\s*/g, ' / ')
      .replace(/\s{2,}/g, ' ')
      .trim();
    return /[A-Za-z]/.test(cleaned) ? cleaned : '';
  };

  const primaryClean = stripArabicParts(str);
  if (primaryClean) return primaryClean;
  return stripArabicParts(fallback);
}

export function isStrictlyEnglishIdentityField(fieldKey: string): boolean {
  return IDENTITY_ENGLISH_FIELDS.has(fieldKey);
}

export function needsArabicTranslation(text: string): boolean {
  const trimmed = (text || '').trim();
  if (!trimmed || trimmed.length < 2) return false;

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

  if (arMatches.length === 0 && enMatches.length >= 2) return true;

  if (enMatches.length >= 30 && arMatches.length / (arMatches.length + enMatches.length) < 0.22) {
    return true;
  }

  return false;
}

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

  if (!isProviderConfigured('gemini')) {
    throw Object.assign(
      new Error(
        'مفتاح VITE_GEMINI_API_KEY غير مفعّل على الخادم حالياً. يمكنك استخدام «الترجمة المحلية (دون إنترنت)» الآن.'
      ),
      {
        code: 'FREE_AI_NOT_CONFIGURED',
        httpStatus: 503,
        providerStatus: 'not_configured',
      }
    );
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
    sourceLabel: `Google Gemini (${routed.meta.modelId})`,
    formattingSummaryAr,
    clinicalAmbiguityNoteAr,
    cachedAt: new Date().toISOString(),
  };
  setCachedTranslation(rawText, sourceLang, targetLang, fieldKey, rec);

  return {
    ...rec,
    latencyMs: routed.meta.latencyMs,
    failoverOccurred: routed.meta.failoverOccurred,
    cached: false,
    quotaSnapshot: getTranslationQuotaSnapshot(),
  };
}

/**
 * Automatically translates non-Arabic English clinical/category/packaging fields during a NEW drug fetch
 * using Cache -> Google Gemini (VITE_GEMINI_API_KEY) -> Safe short metadata fallback.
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
    return {
      translated: resultMap,
      meta: {
        engineUsed: cacheHits > 0 ? 'cache' : 'native_arabic',
        engineNameAr: cacheHits > 0 ? 'الذاكرة المخبأة (بدون استهلاك حصة)' : 'عربي أصيل',
        translatedFieldCount: cacheHits,
        cacheHits,
        remainingMonthlyChars: null,
        monthlyLimitChars: null,
      },
    };
  }

  let engineUsed = 'none';
  let engineNameAr = 'بدون ترجمة آلية';
  let translatedFieldCount = cacheHits;
  let remainingPending = [...pendingEntries];

  if (remainingPending.length > 0 && isProviderConfigured('gemini')) {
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
            sourceLabel: `Google Gemini (${routed.meta.modelId})`,
            formattingSummaryAr: '',
            clinicalAmbiguityNoteAr: '',
            cachedAt: new Date().toISOString(),
          });
        } else {
          stillPending.push(item);
        }
      }
      remainingPending = stillPending;
      engineUsed = routed.meta.providerId;
      engineNameAr = routed.meta.providerName;
    } catch {
      // Fall back to deterministic short-metadata handling below
    }
  }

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

  return {
    translated: resultMap,
    meta: {
      engineUsed,
      engineNameAr,
      translatedFieldCount,
      cacheHits,
      remainingMonthlyChars: null,
      monthlyLimitChars: null,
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
  return GEMINI_ONLY_PROVIDERS.map((id) => {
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

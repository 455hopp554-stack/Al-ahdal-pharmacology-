import 'dotenv/config';
import crypto from 'crypto';
import express, { type Express, type Request, type Response } from 'express';
import zlib from 'zlib';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  CENTRAL_GEMINI_FALLBACK_MODEL,
  CENTRAL_GEMINI_PRIMARY_MODEL,
  getCentralThinkingLevel,
} from './aiModelCatalog.ts';

import dns from 'dns/promises';
import net from 'net';
import {
  assertZeroSpendAllowed,
  getFreeAiRouterSnapshot,
  getGeminiFreeClient,
  markGeminiExternalFailure,
  markGeminiExternalSuccess,
  routeFreeAiTextJson,
  routeFreeAiVisionJson,
  setRoutingPreferences,
  SPEND_LIMIT_SAR,
  testSingleFreeProvider,
  type AiEnginePreference,
  type AiExecutionMeta,
  type FreeProviderId,
  type RoutingStrategy,
} from './freeAiRouter.ts';

function parseEnginePreference(raw: unknown): AiEnginePreference {
  return raw === 'gemini' ? 'gemini' : 'auto';
}

function parsePreferredModelId(raw: unknown): string | 'auto' | undefined {
  if (typeof raw !== 'string') return undefined;
  const clean = raw.trim().slice(0, 120);
  return clean || undefined;
}
import {
  runComprehensiveGenericDrugResearch,
  type GenericResearchCategoryOption,
} from './genericDrugResearch.ts';
import {
  analyzeDocumentOrPaste,
  completeDrugProfileWithSources,
  type DocumentPageImageInput,
  type ImportExistingCategoryInput,
} from './smartImportAndCompletion.ts';
import {
  analyzeGeneralPharmacologySource,
  type GpExistingSectionRef,
  type GpExistingTopicRef,
} from './generalPharmacologyAi.ts';
import {
  extractAntidotesFromSource,
  type AntidoteImageInput,
} from './antidotesAi.ts';
import {
  extractMedicalAbbreviationsFromSource,
  type MedicalAbbreviationImageInput,
} from './medicalAbbreviationsAi.ts';
import {
  getCountryMarketByCode,
  getDefaultPriceSourceForCountry,
  isValidSourceForCountry,
  normalizeCountryCode,
} from '../shared/countryMarkets.ts';
import {
  runComprehensivePriceLookup,
  type AllowedPriceOffer,
  type MatchedPriceSpecs,
  type PriceLookupStatus,
  type PriceSearchSourceId,
  type PriceSourceAuditItem,
  type PriceSourceKind,
} from './sfdaPriceEngine.ts';
import { lookupLiveFxRate, runCountryPriceLookup } from './countryPriceAdapters.ts';
import {
  ChatGptTranslationServiceError,
  getChatGptTranslationStatus,
  getFreeAiTranslationConfig,
  translateMedicalFieldWithChatGpt,
  translateMedicalFieldWithFreeAi,
  type ChatGptTranslationDrugContext,
} from './chatgptTranslator.ts';
import {
  autoTranslateDrugFieldsBatch,
  sanitizeEnglishIdentityField,
  type AutoTranslationBatchMeta,
} from './googleCloudTranslator.ts';
import {
  appendServerConflictAudit,
  listServerConflictAudits,
  releaseServerIntakeLock,
  resolveServerConflictAudit,
  runPackagingImageComparison,
  runServerDuplicateCheck,
} from './drugConflictServer.ts';
import { runAiDrugInteractionResearch } from './drugInteractionsAi.ts';
import {
  extractBearerToken,
  verifyFirebaseIdToken,
  type VerifiedFirebaseToken,
} from './firebaseTokenVerifier.ts';

type AuthedRequest = Request & { verifiedUser?: VerifiedFirebaseToken };

async function requireVerifiedFirebaseUser(
  req: AuthedRequest,
  res: Response,
  next: express.NextFunction
): Promise<void> {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    res.status(401).json({
      error: 'يجب تسجيل الدخول بحساب Google موثق للوصول إلى سجل التعارضات وأقفال الإدخال.',
      code: 'AUTH_REQUIRED',
    });
    return;
  }
  try {
    req.verifiedUser = await verifyFirebaseIdToken(token);
    next();
  } catch {
    res.status(401).json({
      error: 'انتهت صلاحية جلسة التحقق أو الرمز غير صالح. يرجى إعادة تسجيل الدخول.',
      code: 'INVALID_ID_TOKEN',
    });
  }
}

const PRIMARY_MODEL_ID = CENTRAL_GEMINI_PRIMARY_MODEL;
const FALLBACK_MODEL_ID = CENTRAL_GEMINI_FALLBACK_MODEL;
const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGES = 12;
const MAX_BASE64_LENGTH = 8 * 1024 * 1024; // ~6MB binary per image
const AI_REQUEST_TIMEOUT_MS = 45_000;
const CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_CACHE_ENTRIES = 60;

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

const imageAnalysisCache = new Map<string, CacheEntry<unknown>>();
const barcodeAnalysisCache = new Map<string, CacheEntry<unknown>>();
const sfdaPriceCache = new Map<string, CacheEntry<unknown>>();
const fdaLeafletCache = new Map<string, CacheEntry<unknown>>();
const drugImageSearchCache = new Map<string, CacheEntry<unknown>>();
const genericResearchCache = new Map<string, CacheEntry<unknown>>();
const inflightImageAnalyses = new Map<string, Promise<unknown>>();
const inflightBarcodeAnalyses = new Map<string, Promise<unknown>>();
const inflightSfdaLookups = new Map<string, Promise<unknown>>();
const inflightGenericResearch = new Map<string, Promise<unknown>>();

function getCachedValue<T>(cache: Map<string, CacheEntry<T>>, key: string): T | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function setCachedValue<T>(cache: Map<string, CacheEntry<T>>, key: string, value: T): void {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

type ConfidenceLevel = 'high' | 'medium' | 'low';
type ClarityStatus = 'clear' | 'partial' | 'unclear';
type ReferenceSourceType =
  | 'FDA'
  | 'DailyMed'
  | 'EMA'
  | 'NHS'
  | 'MedlinePlus'
  | 'Book'
  | 'Guideline'
  | 'Other';

interface ImageInput {
  mimeType: string;
  dataBase64: string;
  label?: string;
}

interface ExistingCategoryOption {
  id: string;
  nameAr?: string;
  nameEn?: string;
  pathAr?: string;
  pathEn?: string;
  depth?: number;
}

interface ExtractedIngredient {
  name: string;
  strength: string;
  unit?: string;
  percentage?: string;
}

interface ExtractedInteraction {
  interactingSubstance: string;
  severity: 'major' | 'moderate' | 'minor' | 'info';
  description: string;
  mechanism?: string;
  effect?: string;
  recommendation?: string;
  sourceName?: string;
  sourceUrl?: string;
}

interface DetectedImageCategoryItem {
  index: number;
  category:
    | 'carton_front'
    | 'carton_back'
    | 'side_right'
    | 'side_left'
    | 'blister'
    | 'tablet'
    | 'bottle'
    | 'leaflet'
    | 'barcode_image'
    | 'other';
}

interface PackagingExtraction {
  isDrugPackage: boolean;
  clarity: ClarityStatus;
  clarityIssue: string;
  confidence: ConfidenceLevel;
  confidenceScore: number;
  confidenceReason: string;
  brandName: string;
  genericName: string;
  activeIngredients: ExtractedIngredient[];
  fullComposition: string;
  excipients: string;
  packSize: string;
  strength: string;
  dosageForm: string;
  administration: string;
  manufacturer: string;
  marketingCompany: string;
  countryOfOrigin: string;
  registrationNumber: string;
  barcode: string;
  price: string;
  currency: string;
  packageNotes: string;
  leafletDosageHint: string;
  leafletIndicationsHint: string;
  leafletWarningsHint: string;
  detectedImageCategories: DetectedImageCategoryItem[];
  uncertainFields: string[];
}

interface ExternalSourceRef {
  sourceName: string;
  sourceType: ReferenceSourceType;
  publicationTitle: string;
  url: string;
  publishedDate: string;
  supportedSections: string[];
}

interface CategorySuggestionPayload {
  matchedCategoryId: string | null;
  matchedCategoryPath: string;
  suggestedMainAr: string;
  suggestedMainEn: string;
  suggestedSubAr: string;
  suggestedSubEn: string;
  suggestedNestedAr: string;
  suggestedNestedEn: string;
  reason: string;
}

type PharmacyPriceRef = AllowedPriceOffer;

interface SfdaPriceLookupPayload {
  countryCode?: string;
  status: PriceLookupStatus;
  priceType: PriceSourceKind;
  selectedSource?: PriceSearchSourceId;
  barcode: string;
  officialPrice: string | null;
  recommendedPrice: string | null;
  originalPrice?: string | null;
  discountPrice?: string | null;
  hasDiscount?: boolean;
  priceUnitMode?: 'pack' | 'unit' | 'unknown';
  unitPrice?: string | null;
  packTotalPrice?: string | null;
  currency: string;
  message: string;
  failureReason?: string;
  sourceName: string;
  sourceUrl: string;
  updatedAt: string;
  lastCheckedAt: string;
  registrationNumber: string;
  matchedSpecs?: MatchedPriceSpecs | null;
  product: {
    brandName: string;
    genericName: string;
    activeIngredients: ExtractedIngredient[];
    strength: string;
    dosageForm: string;
    packSize: string;
    manufacturer: string;
    countryOfOrigin: string;
  } | null;
  pharmacyPrices: PharmacyPriceRef[];
  checkedSources?: PriceSourceAuditItem[];
  aiEngineUsed?: string;
  sources: ExternalSourceRef[];
}

interface ProductImageCandidate {
  id: string;
  url: string;
  proxyUrl: string;
  category:
    | 'carton_front'
    | 'carton_back'
    | 'blister'
    | 'bottle'
    | 'tablet'
    | 'leaflet'
    | 'other';
  title: string;
  sourceName: string;
  sourceUrl: string;
}

interface ClinicalEnrichment {
  clinicalOrigin: 'external' | 'ai_suggested';
  genericName?: string;
  excipients?: string;
  dosage?: string;
  adultDose?: string;
  pediatricDose?: string;
  weightBasedDose?: string;
  geriatricDose?: string;
  renalDose?: string;
  hepaticDose?: string;
  dosingFrequency?: string;
  treatmentDuration?: string;
  maxDose?: string;
  administration?: string;
  administrationInstructions?: string;
  overdoseManagement?: string;
  mechanismOfAction?: string;
  pharmacodynamics?: string;
  pharmacokinetics?: string;
  indications?: string;
  contraindications?: string;
  warningsAndPrecautions?: string;
  sideEffects?: string;
  adverseReactions?: string;
  pregnancy?: string;
  lactation?: string;
  pediatricUse?: string;
  geriatricUse?: string;
  renalImpairment?: string;
  hepaticImpairment?: string;
  overdose?: string;
  monitoringParameters?: string;
  interactions?: ExtractedInteraction[];
  categorySuggestion?: CategorySuggestionPayload | null;
  suggestedAlternativesNote?: string;
  englishSections?: Record<string, string>;
  sources: ExternalSourceRef[];
  fieldsNeedingReview: string[];
  aiMeta?: AiExecutionMeta | null;
  translationMeta?: AutoTranslationBatchMeta | null;
}

interface OpenFdaMatch {
  brandName: string;
  genericName: string;
  activeIngredients: ExtractedIngredient[];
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

function getAiClient(): GoogleGenAI | null {
  return getGeminiFreeClient();
}

function normalizeImageMime(mime: string): string {
  const clean = mime.trim().toLowerCase().split(';')[0];
  if (clean === 'image/jpg' || clean === 'image/pjpeg') return 'image/jpeg';
  return clean;
}

function extractGeminiErrorDetails(rawMessage: string): {
  httpCode: number | null;
  apiStatus: string;
  quotaMetric: string;
  quotaId: string;
  quotaLimit: string;
  retryAfterSeconds: number | null;
  quotaScope: 'daily_exhausted' | 'per_minute' | 'unknown';
  sanitizedReason: string;
} {
  const sanitizedReason = rawMessage
    .replace(/key=[^&\s"']+/gi, 'key=[REDACTED]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED]')
    .slice(0, 2000);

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
          message?: string;
          details?: Array<{
            '@type'?: string;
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
    if (limitMatch) {
      quotaLimit = limitMatch[1];
    }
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

function getRetryDelayMsForError(err: unknown, attempt: number): number | null {
  const msg = err instanceof Error ? err.message : String(err || '');
  const lower = msg.toLowerCase();
  const details = extractGeminiErrorDetails(msg);

  // Never retry a daily exhausted quota on the same model — fail over immediately
  if (details.quotaScope === 'daily_exhausted') {
    return null;
  }

  // Respect Retry-After / retryDelay on short per-minute rate limits
  if (details.httpCode === 429 || lower.includes('429') || lower.includes('resource_exhausted')) {
    if (details.retryAfterSeconds && details.retryAfterSeconds <= 12) {
      return details.retryAfterSeconds * 1000 + Math.round(Math.random() * 350);
    }
    if (details.retryAfterSeconds && details.retryAfterSeconds > 12) {
      return null;
    }
    return Math.min(8000, 1200 * Math.pow(2, attempt - 1));
  }

  if (
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('temporarily') ||
    lower.includes('timeout') ||
    lower.includes('econnreset') ||
    lower.includes('fetch failed')
  ) {
    return 900 * Math.pow(2, attempt - 1);
  }

  return null;
}

async function runWithTimeoutAndRetry<T>(
  operation: () => Promise<T>,
  options: { timeoutMs?: number; maxAttempts?: number } = {}
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? AI_REQUEST_TIMEOUT_MS;
  const maxAttempts = options.maxAttempts ?? 3;
  let lastErr: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const result = await Promise.race([
        operation(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('AI_TIMEOUT: Upstream AI request timed out')), timeoutMs)
        ),
      ]);
      return result;
    } catch (err) {
      lastErr = err;
      const delayMs = attempt < maxAttempts ? getRetryDelayMsForError(err, attempt) : null;
      if (delayMs !== null) {
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

function shouldFallbackToLiteModel(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  const details = extractGeminiErrorDetails(msg);
  const lower = msg.toLowerCase();
  return (
    details.httpCode === 429 ||
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('503') ||
    lower.includes('unavailable')
  );
}

let primaryModelCooldownUntil = 0;

function markPrimaryCooldownIfExhausted(err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err || '');
  const details = extractGeminiErrorDetails(msg);
  if (details.quotaScope === 'daily_exhausted') {
    // Avoid hammering an exhausted primary model on every sub-call for 10 minutes
    primaryModelCooldownUntil = Date.now() + 10 * 60 * 1000;
  } else if (details.httpCode === 429 && details.retryAfterSeconds) {
    primaryModelCooldownUntil =
      Date.now() + Math.min(120, Math.max(15, details.retryAfterSeconds)) * 1000;
  }
}

async function generateWithModelFallback<T>(
  runner: (modelId: string) => Promise<T>,
  options: { timeoutMs?: number; maxAttempts?: number } = {}
): Promise<T> {
  const fallbackAttempts = Math.min(2, options.maxAttempts ?? 2);

  const runChecked = async (modelId: string): Promise<T> => {
    assertZeroSpendAllowed('gemini', modelId);
    const startedAt = Date.now();
    try {
      const res = await runner(modelId);
      markGeminiExternalSuccess(modelId, Date.now() - startedAt);
      return res;
    } catch (err) {
      markGeminiExternalFailure(err);
      throw err;
    }
  };

  if (Date.now() < primaryModelCooldownUntil) {
    return await runWithTimeoutAndRetry(() => runChecked(FALLBACK_MODEL_ID), {
      timeoutMs: options.timeoutMs ?? AI_REQUEST_TIMEOUT_MS,
      maxAttempts: fallbackAttempts,
    });
  }

  try {
    return await runWithTimeoutAndRetry(() => runChecked(PRIMARY_MODEL_ID), options);
  } catch (primaryErr) {
    if (!shouldFallbackToLiteModel(primaryErr)) {
      throw primaryErr;
    }
    markPrimaryCooldownIfExhausted(primaryErr);
    console.warn(
      `[Pharmacology AI Fallback]: ${PRIMARY_MODEL_ID} hit quota/load limit; falling back to ${FALLBACK_MODEL_ID}`
    );
    try {
      return await runWithTimeoutAndRetry(() => runChecked(FALLBACK_MODEL_ID), {
        timeoutMs: options.timeoutMs ?? AI_REQUEST_TIMEOUT_MS,
        maxAttempts: fallbackAttempts,
      });
    } catch (fallbackErr) {
      const fbDetails = extractGeminiErrorDetails(
        fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr)
      );
      if (fbDetails.httpCode === 404 || fbDetails.sanitizedReason.includes('404')) {
        throw primaryErr;
      }
      throw fallbackErr;
    }
  }
}

function sanitizeHttpUrl(rawUrl: string): string {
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

function isPrivateOrBlockedIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '').toLowerCase();
  if (clean === '::1' || clean === '::' || clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) {
    return true;
  }
  const v4 = net.isIPv4(clean) ? clean.split('.').map(Number) : null;
  if (!v4 || v4.length !== 4) {
    return net.isIP(clean) !== 0 ? true : false;
  }
  const [a, b] = v4;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

async function assertSafeExternalImageUrl(rawUrl: string): Promise<URL | null> {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.localhost')
    ) {
      return null;
    }
    if (net.isIP(host)) {
      if (isPrivateOrBlockedIp(host)) return null;
      return parsed;
    }
    const resolved = await dns.lookup(host, { all: true }).catch(() => []);
    if (resolved.length === 0) return null;
    if (resolved.some((r) => isPrivateOrBlockedIp(r.address))) return null;
    return parsed;
  } catch {
    return null;
  }
}

function inferSourceType(url: string, name: string): ReferenceSourceType {
  const hay = `${url} ${name}`.toLowerCase();
  if (hay.includes('dailymed.nlm.nih.gov')) return 'DailyMed';
  if (hay.includes('fda.gov')) return 'FDA';
  if (hay.includes('ema.europa.eu')) return 'EMA';
  if (hay.includes('nhs.uk')) return 'NHS';
  if (hay.includes('medlineplus.gov')) return 'MedlinePlus';
  if (hay.includes('who.int') || hay.includes('nice.org.uk')) return 'Guideline';
  return 'Other';
}

function formatFdaDate(raw: string | undefined): string {
  if (!raw || raw.length < 8) return '';
  return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
}

function parseJsonBlock<T>(text: string | undefined): T | null {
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

const INN_TO_USAN: Record<string, string> = {
  paracetamol: 'acetaminophen',
  salbutamol: 'albuterol',
  adrenaline: 'epinephrine',
  noradrenaline: 'norepinephrine',
  frusemide: 'furosemide',
  lignocaine: 'lidocaine',
  glibenclamide: 'glyburide',
  pethidine: 'meperidine',
  aminophylline: 'theophylline',
  chlorpheniramine: 'chlorpheniramine',
  'clavulanic acid': 'clavulanate potassium',
};

function normalizeUsanTerm(raw: string): string {
  const cleaned = raw.replace(/\b(hcl|hydrochloride|sodium|potassium|bp|usp)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  const lower = cleaned.toLowerCase();
  return INN_TO_USAN[lower] || cleaned;
}

async function queryOpenFdaByIngredients(
  ingredients: ExtractedIngredient[],
  dosageFormHint = ''
): Promise<OpenFdaMatch | null> {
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

async function queryOpenFdaByName(
  query: string,
  dosageFormHint = ''
): Promise<OpenFdaMatch | null> {
  const cleaned = normalizeUsanTerm(query.replace(/["\\]/g, ' ').trim());
  if (!cleaned || cleaned.length < 2) return null;

  const encoded = encodeURIComponent(
    `openfda.generic_name:"${cleaned}" OR openfda.brand_name:"${cleaned}" OR openfda.substance_name:"${cleaned}"`
  );
  const url = `https://api.fda.gov/drug/label.json?search=${encoded}&limit=5`;
  return fetchAndParseOpenFda(url, { dosageFormHint });
}

async function queryOpenFdaByBarcode(barcode: string): Promise<OpenFdaMatch | null> {
  const digits = barcode.replace(/\D/g, '');
  if (!digits) return null;

  const candidates = new Set<string>([digits]);
  if (digits.length === 13 && digits.startsWith('0')) {
    candidates.add(digits.slice(1)); // UPC-A 12 digits
  }
  if (digits.length === 14 && digits.startsWith('0')) {
    candidates.add(digits.slice(1));
    if (digits.startsWith('00')) {
      candidates.add(digits.slice(2));
    }
  }

  for (const code of candidates) {
    const encoded = encodeURIComponent(`openfda.upc:"${code}"`);
    const url = `https://api.fda.gov/drug/label.json?search=${encoded}&limit=1`;
    const match = await fetchAndParseOpenFda(url);
    if (match) return match;
  }
  return null;
}

async function fetchAndParseOpenFda(
  url: string,
  options?: { exactIngredientCount?: number; dosageFormHint?: string }
): Promise<OpenFdaMatch | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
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
        active_ingredient?: string[];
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
    const activeIngredients: ExtractedIngredient[] = substances.slice(0, 6).map((s) => ({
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

function buildEnglishSectionsFromFda(fdaMatch: OpenFdaMatch | null): Record<string, string> {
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

async function fetchDailyMedMedia(
  drugNameOrSetId: string,
  options?: { isSetId?: boolean; maxImages?: number }
): Promise<{
  setId: string;
  title: string;
  publishedDate: string;
  images: ProductImageCandidate[];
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
      const sRes = await fetch(searchUrl, { signal: AbortSignal.timeout(5000) });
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
    const mRes = await fetch(mediaUrl, { signal: AbortSignal.timeout(5000) });
    if (!mRes.ok) return { setId, title, publishedDate, images: [] };
    const mJson = (await mRes.json()) as {
      data?: {
        media?: Array<{ name?: string; url?: string; mime_type?: string }>;
      };
    };
    const mediaList = mJson.data?.media || [];
    const images: ProductImageCandidate[] = [];
    for (const item of mediaList) {
      if (!item.url) continue;
      const mime = (item.mime_type || '').toLowerCase();
      if (mime && !mime.startsWith('image/')) continue;
      if (/\.(svg|gif|xml|pdf)$/i.test(item.url)) continue;
      const cleanUrl = sanitizeHttpUrl(item.url);
      if (!cleanUrl) continue;
      const nameLower = `${item.name || ''} ${cleanUrl}`.toLowerCase();
      // Skip tiny icon/logo assets often embedded in SPL XML
      if (/logo|icon|symbol|badge|watermark/.test(nameLower)) continue;
      let category: ProductImageCandidate['category'] = 'carton_front';
      if (/tablet|capsule|pill|tab|cap/.test(nameLower)) category = 'tablet';
      else if (/blister|strip/.test(nameLower)) category = 'blister';
      else if (/bottle|vial|syrup/.test(nameLower)) category = 'bottle';
      else if (/back|panel|fact/.test(nameLower)) category = 'carton_back';

      images.push({
        id: `dm-${setId.slice(0, 8)}-${images.length}`,
        url: cleanUrl,
        proxyUrl: `/api/images/proxy?url=${encodeURIComponent(cleanUrl)}`,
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

async function fetchRxNormAndMedlinePlus(drugName: string): Promise<{
  source: ExternalSourceRef | null;
  summary: string;
}> {
  const cleaned = normalizeUsanTerm(drugName).trim();
  if (!cleaned || cleaned.length < 2) return { source: null, summary: '' };
  try {
    const rxRes = await fetch(
      `https://rxnav.nlm.nih.gov/REST/rxcui.json?name=${encodeURIComponent(cleaned)}`,
      { signal: AbortSignal.timeout(4500) }
    );
    if (!rxRes.ok) return { source: null, summary: '' };
    const rxJson = (await rxRes.json()) as { idGroup?: { rxnormId?: string[] } };
    const rxcui = rxJson.idGroup?.rxnormId?.[0];
    if (!rxcui) return { source: null, summary: '' };

    const mpUrl = `https://connect.medlineplus.gov/service?mainSearchCriteria.v.cs=2.16.840.1.113883.6.88&mainSearchCriteria.v.c=${encodeURIComponent(rxcui)}&knowledgeResponseType=application/json`;
    const mpRes = await fetch(mpUrl, { signal: AbortSignal.timeout(4500) });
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
    const rawSummary = (entry?.summary?._value || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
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

async function fetchPubMedReferences(drugName: string): Promise<ExternalSourceRef[]> {
  const cleaned = normalizeUsanTerm(drugName).trim();
  if (!cleaned || cleaned.length < 3) return [];
  try {
    const term = `${cleaned}[Title] AND (pharmacology[MeSH Terms] OR clinical OR dosage OR safety)`;
    const esearchUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&sort=relevance&retmax=2&term=${encodeURIComponent(term)}`;
    const sRes = await fetch(esearchUrl, { signal: AbortSignal.timeout(4500) });
    if (!sRes.ok) return [];
    const sJson = (await sRes.json()) as { esearchresult?: { idlist?: string[] } };
    const ids = sJson.esearchresult?.idlist || [];
    if (ids.length === 0) return [];

    const sumUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${encodeURIComponent(ids.join(','))}`;
    const sumRes = await fetch(sumUrl, { signal: AbortSignal.timeout(4500) });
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

async function fetchWikimediaDrugImages(query: string): Promise<ProductImageCandidate[]> {
  const cleaned = query.trim();
  if (!cleaned || cleaned.length < 3) return [];
  try {
    const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
      `${cleaned} tablet OR box OR medication OR blister`
    )}&gsrnamespace=6&gsrlimit=6&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=800&format=json&origin=*`;
    const res = await fetch(apiUrl, { signal: AbortSignal.timeout(5000) });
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
              height?: number;
            }>;
          }
        >;
      };
    };
    const pages = Object.values(data.query?.pages || {});
    const out: ProductImageCandidate[] = [];
    for (const p of pages) {
      const info = p.imageinfo?.[0];
      const imgUrl = sanitizeHttpUrl(info?.thumburl || info?.url || '');
      const mime = (info?.mime || '').toLowerCase();
      if (!imgUrl) continue;
      if (mime && !mime.startsWith('image/') || mime === 'image/svg+xml') continue;
      if ((info?.width || 0) > 0 && (info?.width || 0) < 180) continue;
      const tLower = `${p.title || ''}`.toLowerCase();
      if (/structure|skeletal|formula|molecule|2d\.svg|ball-and-stick/.test(tLower)) continue;
      out.push({
        id: `wiki-${out.length}`,
        url: imgUrl,
        proxyUrl: `/api/images/proxy?url=${encodeURIComponent(imgUrl)}`,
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

function normalizePriceSearchSourceId(
  raw: unknown,
  countryCode = 'SA'
): PriceSearchSourceId {
  const normalizedCountry = normalizeCountryCode(countryCode);
  if (typeof raw === 'string' && isValidSourceForCountry(raw, normalizedCountry)) {
    return raw;
  }
  return getDefaultPriceSourceForCountry(normalizedCountry);
}

async function lookupSfdaOfficialPrice(params: {
  countryCode?: string;
  barcode?: string;
  ean13?: string;
  brandName?: string;
  genericName?: string;
  strength?: string;
  dosageForm?: string;
  packSize?: string;
  manufacturer?: string;
  registrationNumber?: string;
  sourceMode?: PriceSearchSourceId;
  includeCommercialComparison?: boolean;
  forceRefresh?: boolean;
}): Promise<SfdaPriceLookupPayload> {
  const countryCode = normalizeCountryCode(params.countryCode || 'SA');
  const countryInfo = getCountryMarketByCode(countryCode);
  const barcode = (params.barcode || '').trim().slice(0, 128);
  const ean13 = (params.ean13 || '').trim().slice(0, 32);
  const brandName = (params.brandName || '').trim().slice(0, 120);
  const genericName = (params.genericName || '').trim().slice(0, 120);
  const strength = (params.strength || '').trim().slice(0, 60);
  const dosageForm = (params.dosageForm || '').trim().slice(0, 60);
  const packSize = (params.packSize || '').trim().slice(0, 80);
  const manufacturer = (params.manufacturer || '').trim().slice(0, 100);
  const registrationNumber = (params.registrationNumber || '').trim().slice(0, 80);
  const sourceMode = normalizePriceSearchSourceId(params.sourceMode, countryCode);
  const includeCommercialComparison = Boolean(params.includeCommercialComparison);

  const cacheKey = [
    `country=${countryCode}`,
    barcode,
    ean13,
    brandName.toLowerCase(),
    genericName.toLowerCase(),
    strength.toLowerCase(),
    dosageForm.toLowerCase(),
    packSize.toLowerCase(),
    registrationNumber.toLowerCase(),
    `src=${sourceMode}`,
    includeCommercialComparison ? 'cmp1' : 'cmp0',
  ].join('|');

  if (!params.forceRefresh) {
    const cached = getCachedValue(sfdaPriceCache, cacheKey) as SfdaPriceLookupPayload | null;
    if (cached) return cached;
  }

  let inflight = inflightSfdaLookups.get(cacheKey) as Promise<SfdaPriceLookupPayload> | undefined;
  if (!inflight) {
    inflight = (async (): Promise<SfdaPriceLookupPayload> => {
      try {
        const lookupArgs = {
          countryCode,
          barcode,
          ean13,
          brandName,
          genericName,
          strength,
          dosageForm,
          packSize,
          manufacturer,
          registrationNumber,
          sourceMode,
          includeCommercialComparison,
        };
        const result =
          countryCode === 'SA'
            ? await runComprehensivePriceLookup(lookupArgs)
            : await runCountryPriceLookup(lookupArgs);
        if (result.status !== 'error') {
          setCachedValue(sfdaPriceCache, cacheKey, result);
        }
        return result;
      } catch (err) {
        const msg = err instanceof Error ? err.message.slice(0, 180) : String(err);
        console.warn('[Market Price Lookup Warning]:', msg);
        return {
          countryCode,
          status: 'error',
          priceType: 'none',
          selectedSource: sourceMode,
          barcode,
          officialPrice: null,
          recommendedPrice: null,
          originalPrice: null,
          discountPrice: null,
          hasDiscount: false,
          priceUnitMode: 'unknown',
          currency: countryInfo.currency,
          message: 'تعذر إتمام البحث عن السعر حالياً.',
          failureReason: msg,
          sourceName:
            countryCode === 'SA'
              ? 'الهيئة العامة للغذاء والدواء السعودية (SFDA)'
              : countryInfo.nameAr,
          sourceUrl: countryCode === 'SA' ? 'https://www.sfda.gov.sa/en/drugs-list' : '',
          updatedAt: '',
          lastCheckedAt: new Date().toISOString(),
          registrationNumber,
          matchedSpecs: null,
          product: null,
          pharmacyPrices: [],
          checkedSources: [],
          sources: [],
        };
      } finally {
        inflightSfdaLookups.delete(cacheKey);
      }
    })();
    inflightSfdaLookups.set(cacheKey, inflight);
  }

  return inflight;
}

async function enrichClinicalData(
  ai: GoogleGenAI | null,
  drugNameQuery: string,
  activeIngredients: ExtractedIngredient[],
  fdaMatch: OpenFdaMatch | null,
  options?: {
    existingCategories?: ExistingCategoryOption[];
    leafletContext?: string;
    dosageFormHint?: string;
    medlineSource?: ExternalSourceRef | null;
    medlineSummary?: string;
    pubmedSources?: ExternalSourceRef[];
    enginePreference?: AiEnginePreference;
    preferredModelId?: string | 'auto';
  }
): Promise<ClinicalEnrichment> {
  const ingSummary = activeIngredients
    .map((i) => `${i.name}${i.strength ? ` (${i.strength}${i.unit ? ` ${i.unit}` : ''})` : ''}`)
    .filter(Boolean)
    .join(', ');

  const categoriesList = (options?.existingCategories || []).slice(0, 100);
  const categoriesContext =
    categoriesList.length > 0
      ? `EXISTING PHARMACOLOGY CATEGORIES IN USER DATABASE (choose best matching id if appropriate):\n${categoriesList
          .map(
            (c) =>
              `- id="${c.id}" | pathAr="${c.pathAr || c.nameAr || ''}" | pathEn="${c.pathEn || c.nameEn || ''}"`
          )
          .join('\n')}`
      : 'No existing categories in user database yet.';

  const englishSections = buildEnglishSectionsFromFda(fdaMatch);

  if (!drugNameQuery && !ingSummary) {
    return {
      clinicalOrigin: 'ai_suggested',
      englishSections,
      sources: [],
      fieldsNeedingReview: [
        'mechanismOfAction',
        'indications',
        'contraindications',
        'sideEffects',
        'dosage',
        'adultDose',
        'interactions',
      ],
    };
  }

  // Fetch MedlinePlus & PubMed in parallel if not pre-supplied
  const [medlineRes, pubmedRes] = await Promise.allSettled([
    options?.medlineSource !== undefined
      ? Promise.resolve({
          source: options.medlineSource,
          summary: options.medlineSummary || '',
        })
      : fetchRxNormAndMedlinePlus(drugNameQuery),
    options?.pubmedSources !== undefined
      ? Promise.resolve(options.pubmedSources)
      : fetchPubMedReferences(drugNameQuery),
  ]);

  const medlineData =
    medlineRes.status === 'fulfilled' ? medlineRes.value : { source: null, summary: '' };
  const pubmedRefs = pubmedRes.status === 'fulfilled' ? pubmedRes.value : [];

  const fdaContext = fdaMatch
    ? `
OFFICIAL OPENFDA / DAILYMED LABEL TEXT RETRIEVED (Reference URL: ${fdaMatch.url}, Effective Date: ${fdaMatch.effectiveDate || 'unspecified'}):
- Brand Name: ${fdaMatch.brandName}
- Generic Name: ${fdaMatch.genericName}
- Inactive Ingredients: ${fdaMatch.inactiveIngredientsRaw}
- How Supplied: ${fdaMatch.howSuppliedRaw}
- Boxed Warning: ${fdaMatch.boxedWarningRaw}
- Indications: ${fdaMatch.indicationsRaw}
- Dosage & Administration: ${fdaMatch.dosageRaw}
- Mechanism / Clinical Pharmacology: ${fdaMatch.mechanismRaw}
- Pharmacodynamics: ${fdaMatch.pharmacodynamicsRaw}
- Pharmacokinetics: ${fdaMatch.pharmacokineticsRaw}
- Contraindications: ${fdaMatch.contraindicationsRaw}
- Warnings & Precautions: ${fdaMatch.warningsRaw}
- Adverse Reactions: ${fdaMatch.adverseRaw}
- Drug Interactions: ${fdaMatch.interactionsRaw}
- Pregnancy: ${fdaMatch.pregnancyRaw}
- Lactation: ${fdaMatch.lactationRaw}
- Pediatric Use: ${fdaMatch.pediatricUseRaw}
- Geriatric Use: ${fdaMatch.geriatricUseRaw}
- Specific Populations (Renal/Hepatic): ${fdaMatch.specificPopulationsRaw}
- Overdosage: ${fdaMatch.overdosageRaw}
`
    : `No matching US OpenFDA label was retrieved. ${
        options?.leafletContext
          ? `Leaflet / back packaging notes from photos: ${options.leafletContext}`
          : ''
      }\nProvide standard, conservative reference-level pharmacological monograph information ONLY for well-established clinical facts of "${ingSummary || drugNameQuery}" (which will be marked as AI-suggested needing pharmacist review), and leave any unconfirmed specific numbers empty "".`;

  const medlineContext = medlineData.summary
    ? `\nNIH MEDLINEPLUS CLINICAL SUMMARY:\n${medlineData.summary}\n`
    : '';

  const prompt = `
You are a senior clinical pharmacology reference assistant helping a pharmacist build a complete drug profile.
Target drug query: "${drugNameQuery}"
Active ingredients: "${ingSummary}"
Dosage form: "${options?.dosageFormHint || fdaMatch?.dosageForm || ''}"

${fdaContext}
${medlineContext}
${categoriesContext}

STRICT RULES:
1. NEVER fabricate manufacturer, price, registration numbers, or exact doses if uncertain.
2. When OpenFDA/DailyMed or MedlinePlus label text is provided above, derive dosing, clinical pharmacology, special populations, warnings, and interactions strictly from those sources.
3. For any field where reliable evidence is unavailable or not applicable, return "" (empty string) and include its key in "fieldsNeedingReview".
4. Write clinical explanations in clear, accurate Arabic medical terminology, keeping exact numeric doses/units intact and preserving key scientific receptor/enzyme/salt terms in English in parentheses where helpful for pharmacists.
5. CATEGORY MATCHING:
   - First inspect EXISTING PHARMACOLOGY CATEGORIES above. If one matches the drug's therapeutic class cleanly (prefer deepest matching subcategory), set "matchedCategoryId" to its exact id and "matchedCategoryPath" to its pathAr.
   - If NO existing category fits cleanly, set "matchedCategoryId": null and propose a clean 2-to-3 level hierarchy ("suggestedMainAr"/"suggestedMainEn", "suggestedSubAr"/"suggestedSubEn", optional "suggestedNestedAr"/"suggestedNestedEn") with an Arabic "reason".
6. INTERACTIONS: Extract key clinically significant drug interactions with "interactingSubstance", "severity" ("major"|"moderate"|"minor"|"info"), "mechanism", "effect", "recommendation", and concise Arabic "description".

Output ONLY a single JSON object matching this schema:
{
  "genericName": "STRICT ENGLISH ONLY canonical generic name (e.g. Amoxicillin). NEVER include Arabic text",
  "excipients": "Arabic inactive ingredients list ONLY if present in source/packaging, else empty",
  "dosage": "Arabic concise general dosage summary",
  "adultDose": "Arabic adult dose",
  "pediatricDose": "Arabic pediatric dose or not recommended / empty",
  "weightBasedDose": "Arabic mg/kg dosing if applicable, else empty",
  "geriatricDose": "Arabic geriatric dosing adjustment if specified",
  "renalDose": "Arabic renal impairment dosing adjustment",
  "hepaticDose": "Arabic hepatic impairment dosing adjustment",
  "dosingFrequency": "Arabic dosing schedule/frequency (e.g. كل 12 ساعة)",
  "treatmentDuration": "Arabic typical duration if specified",
  "maxDose": "Arabic maximum daily dose if established",
  "administration": "Arabic route of administration",
  "administrationInstructions": "Arabic administration notes (food, swallowing whole, timing)",
  "overdoseManagement": "Arabic overdose symptoms and emergency management",
  "mechanismOfAction": "Arabic mechanism of action",
  "pharmacodynamics": "Arabic pharmacodynamic effects",
  "pharmacokinetics": "Arabic ADME summary (absorption, distribution, metabolism, excretion, half-life)",
  "indications": "Arabic approved indications",
  "contraindications": "Arabic contraindications",
  "warningsAndPrecautions": "Arabic key warnings and precautions",
  "sideEffects": "Arabic common and important side effects",
  "adverseReactions": "Arabic serious/systemic adverse reactions",
  "pregnancy": "Arabic pregnancy guidance/category",
  "lactation": "Arabic breastfeeding/lactation guidance",
  "pediatricUse": "Arabic pediatric use notes",
  "geriatricUse": "Arabic geriatric use notes",
  "renalImpairment": "Arabic use in renal impairment",
  "hepaticImpairment": "Arabic use in hepatic impairment",
  "overdose": "Arabic toxicity/overdose presentation",
  "monitoringParameters": "Arabic lab/clinical parameters to monitor",
  "interactions": [
    {
      "interactingSubstance": "English substance/class name",
      "severity": "major|moderate|minor|info",
      "mechanism": "Arabic interaction mechanism",
      "effect": "Arabic clinical effect",
      "recommendation": "Arabic pharmacist recommendation",
      "description": "Arabic concise combined summary"
    }
  ],
  "categorySuggestion": {
    "matchedCategoryId": "exact id from list or null",
    "matchedCategoryPath": "path or empty",
    "suggestedMainAr": "التصنيف الرئيسي المقترح",
    "suggestedMainEn": "Main Category",
    "suggestedSubAr": "التصنيف الفرعي المقترح",
    "suggestedSubEn": "Subcategory",
    "suggestedNestedAr": "تصنيف فرعي متداخل إن لزم أو فارغ",
    "suggestedNestedEn": "Nested Subcategory or empty",
    "reason": "Arabic explanation of classification"
  },
  "suggestedAlternativesNote": "Arabic note mentioning standard therapeutic/same-class alternatives if useful",
  "fieldsNeedingReview": ["list of field keys needing pharmacist review or empty"]
}
`.trim();

  type ParsedClinicalPayload = {
    genericName?: string;
    excipients?: string;
    dosage?: string;
    adultDose?: string;
    pediatricDose?: string;
    weightBasedDose?: string;
    geriatricDose?: string;
    renalDose?: string;
    hepaticDose?: string;
    dosingFrequency?: string;
    treatmentDuration?: string;
    maxDose?: string;
    administration?: string;
    administrationInstructions?: string;
    overdoseManagement?: string;
    mechanismOfAction?: string;
    pharmacodynamics?: string;
    pharmacokinetics?: string;
    indications?: string;
    contraindications?: string;
    warningsAndPrecautions?: string;
    sideEffects?: string;
    adverseReactions?: string;
    pregnancy?: string;
    lactation?: string;
    pediatricUse?: string;
    geriatricUse?: string;
    renalImpairment?: string;
    hepaticImpairment?: string;
    overdose?: string;
    monitoringParameters?: string;
    interactions?: Array<{
      interactingSubstance?: string;
      severity?: string;
      mechanism?: string;
      effect?: string;
      recommendation?: string;
      description?: string;
    }>;
    categorySuggestion?: CategorySuggestionPayload | null;
    suggestedAlternativesNote?: string;
    fieldsNeedingReview?: string[];
  };

  let parsed: ParsedClinicalPayload | null = null;
  let aiMeta: AiExecutionMeta | null = null;

  // Route cleanly across free providers (Gemini Free -> Groq Free -> OpenRouter :free -> Cerebras Free -> Hugging Face Free)
  try {
    const routed = await routeFreeAiTextJson<ParsedClinicalPayload>({
      systemPrompt:
        'You are a senior clinical pharmacology reference assistant. Output strictly valid JSON matching the requested schema without fabricating clinical facts.',
      userPrompt: prompt,
      enginePreference: options?.enginePreference,
      taskComplexity: 'complex',
      preferredModelId: options?.preferredModelId,
      geminiCaller: async (geminiClient, modelId) => {
        const response = await geminiClient.models.generateContent({
          model: modelId,
          contents: prompt,
          config: {
            thinkingConfig: {
              thinkingLevel:
                getCentralThinkingLevel(modelId, 'standard'),
            },
            responseMimeType: 'application/json',
          },
        });
        return response.text;
      },
      timeoutMs: 26_000,
    });
    parsed = routed.data;
    aiMeta = routed.meta;
  } catch (routeErr) {
    console.warn(
      '[Pharmacology Free AI Clinical Routing Warning]:',
      routeErr instanceof Error ? routeErr.message.slice(0, 180) : String(routeErr)
    );
  }

  const sources: ExternalSourceRef[] = [];
  const clinicalOrigin: 'external' | 'ai_suggested' =
    fdaMatch || medlineData.source ? 'external' : 'ai_suggested';

  if (fdaMatch) {
    const cleanUrl = sanitizeHttpUrl(fdaMatch.url);
    if (cleanUrl) {
      sources.push({
        sourceName: 'DailyMed / U.S. FDA Label',
        sourceType: inferSourceType(cleanUrl, 'DailyMed FDA'),
        publicationTitle: `${fdaMatch.genericName || fdaMatch.brandName || drugNameQuery} — Official Drug Label`,
        url: cleanUrl,
        publishedDate: fdaMatch.effectiveDate,
        supportedSections: [
          fdaMatch.mechanismRaw ? 'آلية العمل والحركية' : '',
          fdaMatch.indicationsRaw ? 'الاستخدامات' : '',
          fdaMatch.contraindicationsRaw ? 'موانع الاستخدام' : '',
          fdaMatch.warningsRaw ? 'التحذيرات والاحتياطات' : '',
          fdaMatch.adverseRaw ? 'الآثار الجانبية' : '',
          fdaMatch.dosageRaw ? 'الجرعة وطريقة الإعطاء' : '',
          fdaMatch.interactionsRaw ? 'التداخلات الدوائية' : '',
        ].filter(Boolean),
      });
    }
  }
  if (medlineData.source) {
    sources.push(medlineData.source);
  }
  for (const pm of pubmedRefs) {
    if (!sources.some((s) => s.url === pm.url)) {
      sources.push(pm);
    }
  }

  const validSeverity = new Set(['major', 'moderate', 'minor', 'info']);
  const primarySrc = sources[0];
  const interactions: ExtractedInteraction[] = (parsed?.interactions || [])
    .filter((i) => i.interactingSubstance && (i.description || i.effect || i.mechanism))
    .slice(0, 10)
    .map((i) => {
      const mechanism = String(i.mechanism || '').trim();
      const effect = String(i.effect || '').trim();
      const recommendation = String(i.recommendation || '').trim();
      const description =
        String(i.description || '').trim() ||
        [mechanism, effect, recommendation].filter(Boolean).join(' — ');
      return {
        interactingSubstance: String(i.interactingSubstance).trim(),
        severity: validSeverity.has(String(i.severity))
          ? (i.severity as ExtractedInteraction['severity'])
          : 'moderate',
        description,
        mechanism: mechanism || undefined,
        effect: effect || undefined,
        recommendation: recommendation || undefined,
        sourceName: primarySrc?.sourceName || 'تقدير ذكي بانتظار المراجعة',
        sourceUrl: primarySrc?.url || '',
      };
    });

  // Fallback raw FDA excerpts if AI translation was completely unavailable
  const fallbackVal = (aiText: string | undefined, rawFda: string | undefined) =>
    aiText?.trim() || (rawFda ? rawFda.slice(0, 650).trim() : '');

  const reviewSet = new Set<string>(parsed?.fieldsNeedingReview || []);
  const resolvedMechanism = fallbackVal(parsed?.mechanismOfAction, fdaMatch?.mechanismRaw);
  const resolvedIndications = fallbackVal(parsed?.indications, fdaMatch?.indicationsRaw);
  const resolvedContraindications = fallbackVal(parsed?.contraindications, fdaMatch?.contraindicationsRaw);
  const resolvedWarnings = fallbackVal(parsed?.warningsAndPrecautions, fdaMatch?.warningsRaw);
  const resolvedDosage = fallbackVal(parsed?.dosage, fdaMatch?.dosageRaw);
  const resolvedSideEffects = parsed?.sideEffects?.trim() || '';
  const resolvedAdverse = fallbackVal(parsed?.adverseReactions, fdaMatch?.adverseRaw);

  const checkFields: Array<[string, string | undefined]> = [
    ['mechanismOfAction', resolvedMechanism],
    ['indications', resolvedIndications],
    ['contraindications', resolvedContraindications],
    ['sideEffects', resolvedSideEffects || resolvedAdverse],
    ['dosage', resolvedDosage],
    ['adultDose', parsed?.adultDose],
    ['pediatricDose', parsed?.pediatricDose],
  ];
  for (const [k, v] of checkFields) {
    if (!v?.trim()) reviewSet.add(k);
  }
  if (interactions.length === 0) reviewSet.add('interactions');
  if (resolvedDosage.trim()) reviewSet.add('dosage');
  if (clinicalOrigin === 'ai_suggested') {
    for (const [k, v] of checkFields) {
      if (v?.trim()) reviewSet.add(k);
    }
    if (interactions.length > 0) reviewSet.add('interactions');
  }

  const catSug = parsed?.categorySuggestion
    ? {
        matchedCategoryId: parsed.categorySuggestion.matchedCategoryId || null,
        matchedCategoryPath: String(parsed.categorySuggestion.matchedCategoryPath || '').trim(),
        suggestedMainAr: String(parsed.categorySuggestion.suggestedMainAr || '').trim(),
        suggestedMainEn: String(parsed.categorySuggestion.suggestedMainEn || '').trim(),
        suggestedSubAr: String(parsed.categorySuggestion.suggestedSubAr || '').trim(),
        suggestedSubEn: String(parsed.categorySuggestion.suggestedSubEn || '').trim(),
        suggestedNestedAr: String(parsed.categorySuggestion.suggestedNestedAr || '').trim(),
        suggestedNestedEn: String(parsed.categorySuggestion.suggestedNestedEn || '').trim(),
        reason: String(parsed.categorySuggestion.reason || '').trim(),
      }
    : null;

  const cleanGenericName = sanitizeEnglishIdentityField(
    parsed?.genericName?.trim() || fdaMatch?.genericName || '',
    fdaMatch?.genericName || drugNameQuery
  );

  // Auto-translate any remaining English/FDA fallback fields to specialist Clinical Arabic
  // (genericName is strictly protected and NEVER sent to translation APIs)
  const fieldsToTranslate: Record<string, string | undefined> = {
    excipients: parsed?.excipients?.trim() || fdaMatch?.inactiveIngredientsRaw || '',
    dosage: resolvedDosage,
    adultDose: parsed?.adultDose?.trim() || '',
    pediatricDose: parsed?.pediatricDose?.trim() || '',
    weightBasedDose: parsed?.weightBasedDose?.trim() || '',
    geriatricDose: parsed?.geriatricDose?.trim() || '',
    renalDose: parsed?.renalDose?.trim() || '',
    hepaticDose: parsed?.hepaticDose?.trim() || '',
    dosingFrequency: parsed?.dosingFrequency?.trim() || '',
    treatmentDuration: parsed?.treatmentDuration?.trim() || '',
    maxDose: parsed?.maxDose?.trim() || '',
    administration: parsed?.administration?.trim() || fdaMatch?.route || '',
    administrationInstructions: parsed?.administrationInstructions?.trim() || '',
    overdoseManagement: parsed?.overdoseManagement?.trim() || '',
    mechanismOfAction: resolvedMechanism,
    pharmacodynamics: fallbackVal(parsed?.pharmacodynamics, fdaMatch?.pharmacodynamicsRaw),
    pharmacokinetics: fallbackVal(parsed?.pharmacokinetics, fdaMatch?.pharmacokineticsRaw),
    indications: resolvedIndications,
    contraindications: resolvedContraindications,
    warningsAndPrecautions: resolvedWarnings,
    sideEffects: resolvedSideEffects,
    adverseReactions: resolvedAdverse,
    pregnancy: fallbackVal(parsed?.pregnancy, fdaMatch?.pregnancyRaw),
    lactation: fallbackVal(parsed?.lactation, fdaMatch?.lactationRaw),
    pediatricUse: fallbackVal(parsed?.pediatricUse, fdaMatch?.pediatricUseRaw),
    geriatricUse: fallbackVal(parsed?.geriatricUse, fdaMatch?.geriatricUseRaw),
    renalImpairment: parsed?.renalImpairment?.trim() || '',
    hepaticImpairment: parsed?.hepaticImpairment?.trim() || '',
    overdose: fallbackVal(parsed?.overdose, fdaMatch?.overdosageRaw),
    monitoringParameters: parsed?.monitoringParameters?.trim() || '',
    suggestedAlternativesNote: parsed?.suggestedAlternativesNote?.trim() || '',
    cat_matchedPath: catSug?.matchedCategoryPath || '',
    cat_mainAr: catSug?.suggestedMainAr || '',
    cat_subAr: catSug?.suggestedSubAr || '',
    cat_nestedAr: catSug?.suggestedNestedAr || '',
    cat_reason: catSug?.reason || '',
  };

  interactions.forEach((ix, idx) => {
    fieldsToTranslate[`ix_desc_${idx}`] = ix.description;
    if (ix.mechanism) fieldsToTranslate[`ix_mech_${idx}`] = ix.mechanism;
    if (ix.effect) fieldsToTranslate[`ix_eff_${idx}`] = ix.effect;
    if (ix.recommendation) fieldsToTranslate[`ix_rec_${idx}`] = ix.recommendation;
  });

  const trBatch = await autoTranslateDrugFieldsBatch({
    fields: fieldsToTranslate,
    protectedTerms: [
      cleanGenericName,
      fdaMatch?.brandName || '',
      drugNameQuery,
      ...activeIngredients.map((i) => i.name),
    ],
    shortMetadataKeys: ['administration', 'cat_mainAr', 'cat_subAr', 'cat_nestedAr'],
  });
  const tr = trBatch.translated;
  const pickTr = (k: string) => tr[k] ?? fieldsToTranslate[k] ?? '';

  const translatedCategorySuggestion = catSug
    ? {
        ...catSug,
        matchedCategoryPath: pickTr('cat_matchedPath'),
        suggestedMainAr: pickTr('cat_mainAr'),
        suggestedSubAr: pickTr('cat_subAr'),
        suggestedNestedAr: pickTr('cat_nestedAr'),
        reason: pickTr('cat_reason'),
      }
    : null;

  const translatedInteractions = interactions.map((ix, idx) => ({
    ...ix,
    description: tr[`ix_desc_${idx}`] ?? ix.description,
    mechanism: ix.mechanism ? (tr[`ix_mech_${idx}`] ?? ix.mechanism) : undefined,
    effect: ix.effect ? (tr[`ix_eff_${idx}`] ?? ix.effect) : undefined,
    recommendation: ix.recommendation ? (tr[`ix_rec_${idx}`] ?? ix.recommendation) : undefined,
  }));

  return {
    clinicalOrigin,
    genericName: cleanGenericName,
    excipients: pickTr('excipients'),
    dosage: pickTr('dosage'),
    adultDose: pickTr('adultDose'),
    pediatricDose: pickTr('pediatricDose'),
    weightBasedDose: pickTr('weightBasedDose'),
    geriatricDose: pickTr('geriatricDose'),
    renalDose: pickTr('renalDose'),
    hepaticDose: pickTr('hepaticDose'),
    dosingFrequency: pickTr('dosingFrequency'),
    treatmentDuration: pickTr('treatmentDuration'),
    maxDose: pickTr('maxDose'),
    administration: pickTr('administration'),
    administrationInstructions: pickTr('administrationInstructions'),
    overdoseManagement: pickTr('overdoseManagement'),
    mechanismOfAction: pickTr('mechanismOfAction'),
    pharmacodynamics: pickTr('pharmacodynamics'),
    pharmacokinetics: pickTr('pharmacokinetics'),
    indications: pickTr('indications'),
    contraindications: pickTr('contraindications'),
    warningsAndPrecautions: pickTr('warningsAndPrecautions'),
    sideEffects: pickTr('sideEffects'),
    adverseReactions: pickTr('adverseReactions'),
    pregnancy: pickTr('pregnancy'),
    lactation: pickTr('lactation'),
    pediatricUse: pickTr('pediatricUse'),
    geriatricUse: pickTr('geriatricUse'),
    renalImpairment: pickTr('renalImpairment'),
    hepaticImpairment: pickTr('hepaticImpairment'),
    overdose: pickTr('overdose'),
    monitoringParameters: pickTr('monitoringParameters'),
    interactions: translatedInteractions,
    categorySuggestion: translatedCategorySuggestion,
    suggestedAlternativesNote: pickTr('suggestedAlternativesNote'),
    englishSections,
    sources,
    fieldsNeedingReview: Array.from(reviewSet),
    aiMeta,
    translationMeta: trBatch.meta,
  };
}

function handleAiError(err: unknown, res: Response) {
  const rawMessage = err instanceof Error ? err.message : String(err || 'Unknown AI error');
  const details = extractGeminiErrorDetails(rawMessage);
  const { sanitizedReason } = details;
  const lower = sanitizedReason.toLowerCase();

  if (
    details.httpCode === 429 ||
    sanitizedReason.includes('429') ||
    lower.includes('quota') ||
    lower.includes('rate') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota_exceeded')
  ) {
    console.warn('[Pharmacology AI Quota]:', sanitizedReason);
    const retrySec = details.retryAfterSeconds;
    if (retrySec) {
      res.setHeader('Retry-After', String(retrySec));
    }
    const isDaily = details.quotaScope === 'daily_exhausted';
    const limitNote = details.quotaLimit ? ` (الحد المجاني: ${details.quotaLimit} طلباً يومياً)` : '';
    const errorMsg = isDaily
      ? `تم استنفاد الحصة المجانية المتاحة حالياً لمحرك Google Gemini (رمز 429 / ${details.apiStatus || 'RESOURCE_EXHAUSTED'}${limitNote}). يمكنك المحاولة لاحقاً أو المتابعة بالإدخال اليدوي الآن.`
      : retrySec
        ? `تم تجاوز حد الطلبات المؤقت لـ Google Gemini (429 / ${details.apiStatus || 'RESOURCE_EXHAUSTED'}). يمكنك إعادة المحاولة بعد ${retrySec} ثانية.`
        : `تم تجاوز حد الطلبات المؤقت لـ Google Gemini (429 / ${details.apiStatus || 'RESOURCE_EXHAUSTED'}). يرجى الانتظار نحو دقيقة وإعادة المحاولة أو الإدخال يدوياً.`;

    res.status(429).json({
      error: errorMsg,
      code: isDaily ? 'QUOTA_EXHAUSTED_DAILY' : 'RATE_LIMITED',
      httpStatus: 429,
      apiStatus: details.apiStatus || 'RESOURCE_EXHAUSTED',
      quotaScope: details.quotaScope,
      quotaId: details.quotaId,
      quotaMetric: details.quotaMetric,
      quotaLimit: details.quotaLimit,
      retryAfterSeconds: retrySec,
      reason: sanitizedReason,
    });
    return;
  }
  const errCode =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  if (
    errCode === 'AI_NOT_CONFIGURED' ||
    sanitizedReason.includes('GEMINI_API_KEY') ||
    sanitizedReason.includes('API key') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    sanitizedReason.includes('401') ||
    sanitizedReason.includes('403') ||
    lower.includes('permission_denied')
  ) {
    console.warn('[Pharmacology AI Auth]:', sanitizedReason);
    res.status(503).json({
      error: 'مفتاح GEMINI_API_KEY غير مفعّل أو غير صالح في إعدادات الخادم (Environment Variables). يمكنك التحقق من حالة Google Gemini أو المتابعة بالإدخال اليدوي.',
      httpStatus: details.httpCode || 503,
      code: errCode === 'AI_NOT_CONFIGURED' ? 'AI_NOT_CONFIGURED' : 'API_KEY_INVALID',
      reason: sanitizedReason,
    });
    return;
  }
  console.error('[Pharmacology AI Error]:', sanitizedReason);
  if (sanitizedReason.includes('404') || lower.includes('not_found')) {
    res.status(502).json({
      error: `نموذج الذكاء الاصطناعي (${PRIMARY_MODEL_ID}) غير متاح حالياً أو غير مدعوم للمفتاح المستخدم.`,
      code: 'GEMINI_MODEL_NOT_FOUND',
      httpStatus: 404,
      reason: sanitizedReason,
    });
    return;
  }
  if (sanitizedReason.includes('400') || lower.includes('invalid_argument')) {
    res.status(400).json({
      error: 'تعذر قبول صيغة الصورة أو الطلب من خدمة التحليل الذكي. جرّب صورة أخرى واضحة بصيغة JPG أو PNG.',
      code: 'AI_INVALID_ARGUMENT',
      reason: sanitizedReason,
    });
    return;
  }
  if (lower.includes('timeout') || lower.includes('aborted')) {
    res.status(504).json({
      error: 'انتهت مهلة الاتصال بخدمة التحليل الذكي. تحقق من سرعة الإنترنت وأعد المحاولة.',
      code: 'AI_TIMEOUT',
      reason: sanitizedReason,
    });
    return;
  }
  if (sanitizedReason.includes('503') || lower.includes('unavailable') || lower.includes('high demand')) {
    res.status(503).json({
      error: 'خادم الذكاء الاصطناعي يشهد ضغطاً مؤقتاً حالياً. يرجى الضغط على «إعادة المحاولة» بعد لحظات.',
      code: 'AI_SERVICE_BUSY',
      reason: sanitizedReason,
    });
    return;
  }
  res.status(502).json({
    error: 'تعذر تحليل البيانات عبر خدمة الذكاء الاصطناعي حالياً. تم الاحتفاظ ببياناتك وصورك لتتمكن من إعادة المحاولة أو الإدخال يدوياً.',
    code: 'AI_UPSTREAM_ERROR',
    reason: sanitizedReason,
  });
}

const COMPRESSIBLE_CONTENT_TYPE =
  /^(?:text\/|application\/(?:javascript|x-javascript|json|manifest\+json|xml|wasm)|image\/svg\+xml)/i;

function gzipMiddleware(req: Request, res: Response, next: () => void): void {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (
    req.method === 'HEAD' ||
    req.headers.range ||
    !/\bgzip\b/i.test(acceptEncoding)
  ) {
    next();
    return;
  }

  const origWriteHead = res.writeHead.bind(res);
  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);

  let pendingWriteHeadArgs: [number, string | undefined] | null = null;
  let gzipStream: zlib.Gzip | null = null;
  let decided = false;
  let shouldCompress = false;
  let endedCb: (() => void) | null = null;

  const flushPendingWriteHead = () => {
    if (pendingWriteHeadArgs && !res.headersSent) {
      const [code, msg] = pendingWriteHeadArgs;
      pendingWriteHeadArgs = null;
      if (msg !== undefined) {
        origWriteHead(code, msg);
      } else {
        origWriteHead(code);
      }
    }
  };

  const decideCompression = (knownTotalSize: number | null) => {
    if (decided) return;
    decided = true;

    const status = pendingWriteHeadArgs ? pendingWriteHeadArgs[0] : res.statusCode;
    if (status < 200 || status === 204 || status === 304) {
      shouldCompress = false;
      flushPendingWriteHead();
      return;
    }

    if (res.getHeader('content-encoding')) {
      shouldCompress = false;
      flushPendingWriteHead();
      return;
    }

    const contentType = String(res.getHeader('content-type') || '');
    if (!COMPRESSIBLE_CONTENT_TYPE.test(contentType)) {
      shouldCompress = false;
      flushPendingWriteHead();
      return;
    }

    const contentLengthHeader = Number(res.getHeader('content-length') || 0);
    if (contentLengthHeader > 0 && contentLengthHeader < 1024) {
      shouldCompress = false;
      flushPendingWriteHead();
      return;
    }
    if (knownTotalSize !== null && knownTotalSize < 1024) {
      shouldCompress = false;
      flushPendingWriteHead();
      return;
    }

    shouldCompress = true;
    res.removeHeader('content-length');
    res.setHeader('content-encoding', 'gzip');
    res.vary('Accept-Encoding');
    flushPendingWriteHead();

    gzipStream = zlib.createGzip({ level: 6 });
    let waitingForSocketDrain = false;
    let gzipPausedForSocket = false;
    gzipStream.on('data', (compressedChunk: Buffer) => {
      if (!origWrite(compressedChunk)) {
        waitingForSocketDrain = true;
        if (!gzipPausedForSocket && gzipStream) {
          gzipPausedForSocket = true;
          gzipStream.pause();
        }
      }
    });
    gzipStream.on('drain', () => {
      if (!waitingForSocketDrain) {
        res.emit('drain');
      }
    });
    const onSocketDrain = () => {
      waitingForSocketDrain = false;
      if (gzipPausedForSocket && gzipStream) {
        gzipPausedForSocket = false;
        gzipStream.resume();
      }
    };
    res.on('drain', onSocketDrain);
    gzipStream.on('end', () => {
      res.removeListener('drain', onSocketDrain);
      const cb = endedCb;
      endedCb = null;
      if (cb) {
        origEnd(cb);
      } else {
        origEnd();
      }
    });
    gzipStream.on('error', () => {
      res.removeListener('drain', onSocketDrain);
      gzipStream = null;
      const cb = endedCb;
      endedCb = null;
      if (cb) {
        origEnd(cb);
      } else {
        origEnd();
      }
    });
  };

  res.on('close', () => {
    if (gzipStream && !gzipStream.destroyed) {
      gzipStream.destroy();
    }
  });

  const mutableRes = res as unknown as {
    writeHead: (...args: unknown[]) => Response;
    write: (...args: unknown[]) => boolean;
    end: (...args: unknown[]) => Response;
  };

  mutableRes.writeHead = (...args: unknown[]): Response => {
    const statusCode = Number(args[0] ?? 200);
    const arg2 = args[1];
    const arg3 = args[2];
    res.statusCode = statusCode;
    let statusMessage: string | undefined;
    let headersObj: Record<string, string | number | readonly string[]> | undefined;
    if (typeof arg2 === 'string') {
      statusMessage = arg2;
      if (arg3 && typeof arg3 === 'object') {
        headersObj = arg3 as Record<string, string | number | readonly string[]>;
      }
    } else if (arg2 && typeof arg2 === 'object') {
      headersObj = arg2 as Record<string, string | number | readonly string[]>;
    }
    if (headersObj) {
      for (const [k, v] of Object.entries(headersObj)) {
        if (v !== undefined) res.setHeader(k, v);
      }
    }
    if (decided) {
      if (statusMessage !== undefined) {
        return origWriteHead(statusCode, statusMessage);
      }
      return origWriteHead(statusCode);
    }
    pendingWriteHeadArgs = [statusCode, statusMessage];
    return res;
  };

  mutableRes.write = (...args: unknown[]): boolean => {
    const chunk = args[0];
    const encodingOrCb = args[1] as BufferEncoding | ((err?: Error | null) => void) | undefined;
    const cb = args[2] as ((err?: Error | null) => void) | undefined;
    decideCompression(null);
    const encoding = typeof encodingOrCb === 'string' ? encodingOrCb : undefined;
    const callback = typeof encodingOrCb === 'function' ? encodingOrCb : cb;

    if (shouldCompress && gzipStream) {
      if (encoding) {
        return gzipStream.write(chunk as string, encoding, callback);
      }
      return gzipStream.write(chunk as Buffer | string, callback);
    }
    if (encoding) {
      return origWrite(chunk as string, encoding, callback);
    }
    return origWrite(chunk as Buffer | string, callback);
  };

  mutableRes.end = (...args: unknown[]): Response => {
    const chunkOrCb = args[0];
    const encodingOrCb = args[1] as BufferEncoding | (() => void) | undefined;
    const cb = args[2] as (() => void) | undefined;
    let chunk: unknown = undefined;
    let encoding: BufferEncoding | undefined = undefined;
    let callback: (() => void) | undefined = undefined;

    if (typeof chunkOrCb === 'function') {
      callback = chunkOrCb as () => void;
    } else {
      chunk = chunkOrCb;
      if (typeof encodingOrCb === 'function') {
        callback = encodingOrCb;
      } else {
        encoding = encodingOrCb;
        callback = cb;
      }
    }

    if (!decided) {
      let chunkSize = 0;
      if (chunk !== undefined && chunk !== null) {
        chunkSize = Buffer.isBuffer(chunk)
          ? chunk.length
          : Buffer.byteLength(String(chunk), encoding);
      }
      decideCompression(chunkSize);
    }

    if (shouldCompress && gzipStream) {
      if (callback) endedCb = callback;
      if (chunk !== undefined && chunk !== null) {
        if (encoding) {
          gzipStream.end(chunk as string, encoding);
        } else {
          gzipStream.end(chunk as Buffer | string);
        }
      } else {
        gzipStream.end();
      }
      return res;
    }

    if (chunk !== undefined && chunk !== null) {
      if (encoding) {
        return origEnd(chunk as string, encoding, callback);
      }
      return origEnd(chunk as Buffer | string, callback);
    }
    return origEnd(callback);
  };

  next();
}

export function createApiApp(options: { enableCompression?: boolean } = {}): Express {
  const app = express();
  if (options.enableCompression !== false) {
    app.use(gzipMiddleware);
  }
  app.use(express.json({ limit: '25mb' }));
  app.use((err: unknown, _req: Request, res: Response, next: express.NextFunction) => {
    const type =
      err && typeof err === 'object' && 'type' in err ? String((err as { type?: unknown }).type || '') : '';
    const status =
      err && typeof err === 'object' && 'status' in err ? Number((err as { status?: unknown }).status) : 0;
    if (type === 'entity.too.large' || status === 413) {
      res.status(413).json({
        error: 'حجم الصور المرفوعة أكبر من الحد المسموح به للخادم. جرّب رفع صور أقل أو بدقة أقل.',
        code: 'PAYLOAD_TOO_LARGE',
      });
      return;
    }
    next(err);
  });
  app.use('/api', (_req: Request, res: Response, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    next();
  });

  app.get('/api/health', async (_req: Request, res: Response) => {
    const snapshot = await getFreeAiRouterSnapshot(false);
    res.json({
      status: 'ok',
      aiConfigured: snapshot.anyProviderConfigured,
      activePrimaryProvider: snapshot.activePrimaryProvider,
      spendLimitSar: SPEND_LIMIT_SAR,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/ai/providers', async (_req: Request, res: Response) => {
    const snapshot = await getFreeAiRouterSnapshot(true);
    res.json(snapshot);
  });

  app.post('/api/ai/providers/settings', async (req: Request, res: Response) => {
    const body = req.body as {
      routingStrategy?: RoutingStrategy;
      preferredProvider?: FreeProviderId | 'auto';
      preferredModelId?: string | 'auto';
      defaultEnginePreference?: AiEnginePreference;
    };
    setRoutingPreferences({
      routingStrategy: body?.routingStrategy,
      preferredProvider: body?.preferredProvider,
      preferredModelId: body?.preferredModelId,
      defaultEnginePreference: body?.defaultEnginePreference,
    });
    const snapshot = await getFreeAiRouterSnapshot(false);
    res.json(snapshot);
  });

  app.post('/api/ai/providers/test', async (req: Request, res: Response) => {
    const body = req.body as { providerId?: FreeProviderId };
    if (body?.providerId && body.providerId !== 'gemini') {
      res.status(400).json({
        error: 'المزود الوحيد المعتمد في التطبيق هو Google Gemini عبر خادم التطبيق الآمن.',
        code: 'INVALID_PROVIDER_ID',
      });
      return;
    }
    const result = await testSingleFreeProvider('gemini');
    const snapshot = await getFreeAiRouterSnapshot(false);
    res.json({ ...result, snapshot });
  });

  app.post('/api/ai/analyze-drug-images', async (req: Request, res: Response) => {
    const routerSnapshot = await getFreeAiRouterSnapshot(false);
    if (!routerSnapshot.anyProviderConfigured) {
      res.status(503).json({
        error: 'لا يوجد أي محرك ذكاء اصطناعي مجاني مفعّل بعد في إعدادات الخادم. يمكنك المتابعة بالإدخال اليدوي مع الصور التي التقطتها.',
        code: 'AI_NOT_CONFIGURED',
      });
      return;
    }
    const ai = getAiClient();

    const body = req.body as {
      images?: ImageInput[];
      hintBarcode?: string;
      includeClinicalLookup?: boolean;
      existingCategories?: ExistingCategoryOption[];
      enginePreference?: AiEnginePreference;
      preferredModelId?: string | 'auto';
    };
    const enginePreference = parseEnginePreference(body?.enginePreference);
    const preferredModelId = parsePreferredModelId(body?.preferredModelId);

    const images = Array.isArray(body?.images) ? body.images : [];
    if (images.length === 0 || images.length > MAX_IMAGES) {
      res.status(400).json({
        error: `يرجى إرسال صورة واحدة على الأقل وبحد أقصى ${MAX_IMAGES} صور.`,
        code: 'INVALID_IMAGES_COUNT',
      });
      return;
    }

    const parts: Array<
      { text: string } | { inlineData: { mimeType: string; data: string } }
    > = [];
    const normalizedVisionImages: Array<{ mimeType: string; dataBase64: string; label?: string }> = [];

    for (let idx = 0; idx < images.length; idx++) {
      const img = images[idx];
      const normalizedMime = typeof img?.mimeType === 'string' ? normalizeImageMime(img.mimeType) : '';
      const cleanBase64 =
        typeof img?.dataBase64 === 'string'
          ? img.dataBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim()
          : '';
      if (
        !img ||
        !ALLOWED_IMAGE_MIME.has(normalizedMime) ||
        cleanBase64.length < 32 ||
        cleanBase64.length > MAX_BASE64_LENGTH
      ) {
        res.status(400).json({
          error: `الصورة رقم ${idx + 1} غير صالحة أو حجمها يتجاوز الحد المسموح (JPEG/PNG/WEBP).`,
          code: 'INVALID_IMAGE_PAYLOAD',
        });
        return;
      }
      if (img.label) {
        parts.push({ text: `Image #${idx} angle/label: ${String(img.label).slice(0, 60)}` });
      } else {
        parts.push({ text: `Image #${idx}` });
      }
      parts.push({
        inlineData: {
          mimeType: normalizedMime,
          data: cleanBase64,
        },
      });
      normalizedVisionImages.push({
        mimeType: normalizedMime,
        dataBase64: cleanBase64,
        label: img.label ? String(img.label).slice(0, 60) : undefined,
      });
    }

    const hintBarcode =
      typeof body.hintBarcode === 'string' ? body.hintBarcode.trim().slice(0, 128) : '';
    const existingCategories = Array.isArray(body.existingCategories)
      ? body.existingCategories.slice(0, 100)
      : [];

    const visionPrompt = `
You are a pharmaceutical packaging & leaflet OCR and identification specialist.
Examine ALL provided images together (front carton, back carton, right/left sides, blister strip, tablets/capsules, bottle, internal leaflet, barcode closeup) of the SAME medication and extract ONLY facts that are visibly printed or unequivocally legible on the packaging/leaflet.
${hintBarcode ? `Known scanned barcode hint: ${hintBarcode}` : ''}

STRICT ACCURACY & SAFETY RULES:
1. If ALL images are blurry, too dark, out of focus, illegible, or DO NOT depict a pharmaceutical product:
   - Set "clarity": "unclear" (or "isDrugPackage": false).
   - Provide a clear Arabic explanation in "clarityIssue" instructing the user what to retake.
   - Leave unrecognized fields empty "". DO NOT GUESS OR FABRICATE!
2. Do NOT invent strength, generic name, manufacturer, marketing company, registration number, country of origin, price, or barcode if not visibly printed.
3. Combine evidence across ALL angles cleanly (e.g., Brand Name from front carton + Active Ingredients & Excipients & Pack Size from side/back + Barcode + Manufacturer/Marketing Company + Leaflet indications/dosage/warnings).
4. COMBINATION DRUGS CRITICAL RULE: If the product contains 2 or more active ingredients (e.g., Amoxicillin 875 mg + Clavulanic Acid 125 mg, or Paracetamol 500 mg + Diphenhydramine 25 mg), extract EVERY active ingredient as a separate item in "activeIngredients" with "name", "strength" (numeric/text), "unit" (mg, mcg, g, %, IU, mg/5mL), and "percentage" (if printed). Also summarize the full formula in "fullComposition".
5. Extract "excipients" (inactive ingredients) and "packSize" (e.g. "20 Film-Coated Tablets" / "100 mL Bottle") if printed.
6. Extract "marketingCompany" and "registrationNumber" if printed separately from "manufacturer".
7. If an internal patient leaflet or detailed back carton is among the photos, capture readable printed dosage hints in "leafletDosageHint", indications in "leafletIndicationsHint", and warnings in "leafletWarningsHint".
8. For each input image index (0..N-1), classify its angle in "detectedImageCategories" using: "carton_front", "carton_back", "side_right", "side_left", "blister", "tablet", "bottle", "leaflet", "barcode_image", or "other".
9. Put readable storage instructions or additional package notes in "packageNotes", and partially obscured fields in "uncertainFields".
10. LANGUAGE & IDENTITY RULE: Keep "brandName" and "genericName" strictly in their original ENGLISH/Latin spelling (NEVER translate them to Arabic). Translate "dosageForm", "packSize", "administration", "countryOfOrigin", "excipients", "fullComposition", and "packageNotes" into clear Arabic.

Output ONLY a valid JSON object matching this exact structure (use "" for unknown strings and [] for unknown arrays):
{
  "isDrugPackage": true,
  "clarity": "clear|partial|unclear",
  "clarityIssue": "",
  "confidence": "high|medium|low",
  "confidenceScore": 85,
  "confidenceReason": "",
  "brandName": "STRICT ENGLISH ONLY trade name as printed",
  "genericName": "STRICT ENGLISH ONLY generic/scientific name",
  "activeIngredients": [{ "name": "English active ingredient", "strength": "", "unit": "", "percentage": "" }],
  "fullComposition": "Arabic composition summary",
  "excipients": "Arabic excipients list",
  "packSize": "Arabic pack size",
  "strength": "",
  "dosageForm": "Arabic dosage form",
  "administration": "Arabic route",
  "manufacturer": "",
  "marketingCompany": "",
  "countryOfOrigin": "Arabic country name",
  "registrationNumber": "",
  "barcode": "",
  "price": "",
  "currency": "",
  "packageNotes": "Arabic storage/package notes",
  "leafletDosageHint": "",
  "leafletIndicationsHint": "",
  "leafletWarningsHint": "",
  "detectedImageCategories": [{ "index": 0, "category": "carton_front" }],
  "uncertainFields": []
}
`.trim();

    parts.push({ text: visionPrompt });

    const hash = crypto.createHash('sha256');
    for (const part of parts) {
      if ('inlineData' in part) {
        hash.update(part.inlineData.mimeType).update(':').update(part.inlineData.data);
      } else {
        hash.update(part.text);
      }
    }
    hash
      .update('|hint:')
      .update(hintBarcode)
      .update('|clin:')
      .update(String(body.includeClinicalLookup !== false))
      .update('|eng:')
      .update(enginePreference)
      .update('|mdl:')
      .update(preferredModelId || 'auto')
      .update('|cats:')
      .update(existingCategories.map((c) => `${c.id}:${c.pathAr || c.nameAr || ''}`).join(','));
    const cacheKey = hash.digest('hex');

    const cached = getCachedValue(imageAnalysisCache, cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    try {
      let pendingPromise = inflightImageAnalyses.get(cacheKey);
      if (!pendingPromise) {
        pendingPromise = (async () => {
          const visionRouted = await routeFreeAiVisionJson<PackagingExtraction>({
            images: normalizedVisionImages,
            systemPrompt:
              'You are a pharmaceutical packaging & leaflet OCR specialist. Return ONLY strict valid JSON without fabricating unreadable text.',
            userPrompt: visionPrompt,
            enginePreference,
            taskComplexity: 'standard',
            preferredModelId,
            geminiCaller: async (geminiClient, modelId) => {
              const visionResponse = await geminiClient.models.generateContent({
                model: modelId,
                contents: { parts },
                config: {
                  thinkingConfig: {
                    thinkingLevel:
                      getCentralThinkingLevel(modelId, 'standard'),
                  },
                  responseMimeType: 'application/json',
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      isDrugPackage: { type: Type.BOOLEAN },
                      clarity: { type: Type.STRING, enum: ['clear', 'partial', 'unclear'] },
                      clarityIssue: { type: Type.STRING },
                      confidence: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
                      confidenceScore: { type: Type.NUMBER },
                      confidenceReason: { type: Type.STRING },
                      brandName: { type: Type.STRING },
                      genericName: { type: Type.STRING },
                      activeIngredients: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            name: { type: Type.STRING },
                            strength: { type: Type.STRING },
                            unit: { type: Type.STRING },
                            percentage: { type: Type.STRING },
                          },
                          required: ['name', 'strength', 'unit', 'percentage'],
                        },
                      },
                      fullComposition: { type: Type.STRING },
                      excipients: { type: Type.STRING },
                      packSize: { type: Type.STRING },
                      strength: { type: Type.STRING },
                      dosageForm: { type: Type.STRING },
                      administration: { type: Type.STRING },
                      manufacturer: { type: Type.STRING },
                      marketingCompany: { type: Type.STRING },
                      countryOfOrigin: { type: Type.STRING },
                      registrationNumber: { type: Type.STRING },
                      barcode: { type: Type.STRING },
                      price: { type: Type.STRING },
                      currency: { type: Type.STRING },
                      packageNotes: { type: Type.STRING },
                      leafletDosageHint: { type: Type.STRING },
                      leafletIndicationsHint: { type: Type.STRING },
                      leafletWarningsHint: { type: Type.STRING },
                      detectedImageCategories: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            index: { type: Type.NUMBER },
                            category: {
                              type: Type.STRING,
                              enum: [
                                'carton_front',
                                'carton_back',
                                'side_right',
                                'side_left',
                                'blister',
                                'tablet',
                                'bottle',
                                'leaflet',
                                'barcode_image',
                                'other',
                              ],
                            },
                          },
                          required: ['index', 'category'],
                        },
                      },
                      uncertainFields: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                    },
                    required: [
                      'isDrugPackage',
                      'clarity',
                      'clarityIssue',
                      'confidence',
                      'confidenceScore',
                      'confidenceReason',
                      'brandName',
                      'genericName',
                      'activeIngredients',
                      'fullComposition',
                      'excipients',
                      'packSize',
                      'strength',
                      'dosageForm',
                      'administration',
                      'manufacturer',
                      'marketingCompany',
                      'countryOfOrigin',
                      'registrationNumber',
                      'barcode',
                      'price',
                      'currency',
                      'packageNotes',
                      'leafletDosageHint',
                      'leafletIndicationsHint',
                      'leafletWarningsHint',
                      'detectedImageCategories',
                      'uncertainFields',
                    ],
                  },
                },
              });
              return visionResponse.text;
            },
            timeoutMs: 38_000,
          });

          const packaging = visionRouted.data;
          const visionMeta = visionRouted.meta;
          if (!packaging) {
            throw Object.assign(
              new Error('INVALID_AI_RESPONSE: تعذر قراءة استجابة التحليل الذكي للصور. يرجى إعادة المحاولة.'),
              { statusCode: 502, code: 'INVALID_AI_RESPONSE' }
            );
          }

          const rawConfidenceScore = Number(packaging.confidenceScore);
          if (Number.isFinite(rawConfidenceScore)) {
            packaging.confidenceScore =
              rawConfidenceScore > 0 && rawConfidenceScore <= 1
                ? Math.round(rawConfidenceScore * 100)
                : Math.max(0, Math.min(100, Math.round(rawConfidenceScore)));
          } else {
            packaging.confidenceScore = 0;
          }

          if (!packaging.isDrugPackage || packaging.clarity === 'unclear') {
            return {
              status: packaging.isDrugPackage ? 'unclear_image' : 'not_a_drug',
              packaging,
              clinical: null,
            };
          }

          let clinical: ClinicalEnrichment | null = null;
          let sfdaPriceMeta: SfdaPriceLookupPayload | null = null;
          let suggestedImages: ProductImageCandidate[] = [];
          const shouldLookupClinical = body.includeClinicalLookup !== false;
          const searchDrugName =
            packaging.genericName.trim() ||
            packaging.activeIngredients.map((i) => i.name).filter(Boolean).join(' ') ||
            packaging.brandName.trim();

          if (shouldLookupClinical && (searchDrugName || packaging.barcode || hintBarcode)) {
            let fdaMatch: OpenFdaMatch | null = null;
            try {
              const nameCandidates = Array.from(
                new Set(
                  [
                    packaging.genericName.trim(),
                    packaging.activeIngredients[0]?.name?.trim() || '',
                    packaging.brandName.trim(),
                  ].filter(Boolean)
                )
              );
              const [fdaSettled, sfdaSettled, dmSettled, medlineSettled, pubmedSettled] =
                await Promise.allSettled([
                  Promise.all([
                    packaging.barcode ? queryOpenFdaByBarcode(packaging.barcode) : Promise.resolve(null),
                    (packaging.activeIngredients || []).length >= 2
                      ? queryOpenFdaByIngredients(packaging.activeIngredients, packaging.dosageForm)
                      : Promise.resolve(null),
                    ...nameCandidates.map((candidate) =>
                      queryOpenFdaByName(candidate, packaging.dosageForm)
                    ),
                  ]).then((list) => list.find(Boolean) || null),
                  lookupSfdaOfficialPrice({
                    barcode: packaging.barcode || hintBarcode,
                    brandName: packaging.brandName,
                    genericName: packaging.genericName || packaging.activeIngredients[0]?.name || '',
                    strength: packaging.strength,
                    dosageForm: packaging.dosageForm,
                    manufacturer: packaging.manufacturer,
                  }),
                  fetchDailyMedMedia(searchDrugName || packaging.brandName, { maxImages: 4 }),
                  fetchRxNormAndMedlinePlus(searchDrugName),
                  fetchPubMedReferences(searchDrugName),
                ]);

              fdaMatch = fdaSettled.status === 'fulfilled' ? fdaSettled.value : null;
              sfdaPriceMeta = sfdaSettled.status === 'fulfilled' ? sfdaSettled.value : null;
              suggestedImages = dmSettled.status === 'fulfilled' ? dmSettled.value.images : [];
              if (sfdaPriceMeta?.registrationNumber && !packaging.registrationNumber?.trim()) {
                packaging.registrationNumber = sfdaPriceMeta.registrationNumber;
              }
              if (sfdaPriceMeta?.officialPrice && !packaging.price?.trim()) {
                packaging.price = sfdaPriceMeta.officialPrice;
                packaging.currency = sfdaPriceMeta.currency || 'SAR';
              }

              const leafletContext = [
                packaging.leafletIndicationsHint,
                packaging.leafletDosageHint,
                packaging.leafletWarningsHint,
              ]
                .filter(Boolean)
                .join(' | ');

              clinical = await enrichClinicalData(
                ai,
                searchDrugName,
                packaging.activeIngredients || [],
                fdaMatch,
                {
                  existingCategories,
                  leafletContext,
                  dosageFormHint: packaging.dosageForm,
                  medlineSource: medlineSettled.status === 'fulfilled' ? medlineSettled.value.source : null,
                  medlineSummary: medlineSettled.status === 'fulfilled' ? medlineSettled.value.summary : '',
                  pubmedSources: pubmedSettled.status === 'fulfilled' ? pubmedSettled.value : [],
                  enginePreference,
                  preferredModelId,
                }
              );
              if (sfdaPriceMeta?.sources?.length) {
                const seenSrc = new Set(clinical.sources.map((s) => s.url));
                for (const s of sfdaPriceMeta.sources) {
                  if (!seenSrc.has(s.url)) clinical.sources.push(s);
                }
              }
            } catch (clinErr) {
              console.warn(
                '[Pharmacology Clinical Enrichment Skipped]:',
                clinErr instanceof Error ? clinErr.message.slice(0, 200) : String(clinErr)
              );
              clinical = {
                clinicalOrigin: fdaMatch ? 'external' : 'ai_suggested',
                genericName: fdaMatch?.genericName || '',
                administration: fdaMatch?.route || '',
                englishSections: buildEnglishSectionsFromFda(fdaMatch),
                sources: fdaMatch
                  ? [
                      {
                        sourceName: 'DailyMed / U.S. FDA Label',
                        sourceType: 'DailyMed',
                        publicationTitle: `${fdaMatch.genericName || fdaMatch.brandName || searchDrugName} — Official Drug Label`,
                        url: fdaMatch.url,
                        publishedDate: fdaMatch.effectiveDate,
                        supportedSections: ['مرجع FDA مبدئي'],
                      },
                    ]
                  : [],
                fieldsNeedingReview: [
                  'mechanismOfAction',
                  'indications',
                  'contraindications',
                  'sideEffects',
                  'dosage',
                  'adultDose',
                  'interactions',
                ],
              };
            }
          }

          // Preserve strict English-only brandName and genericName; auto-translate packaging descriptors to Arabic
          packaging.brandName = sanitizeEnglishIdentityField(packaging.brandName, packaging.brandName);
          packaging.genericName = sanitizeEnglishIdentityField(
            packaging.genericName || clinical?.genericName || '',
            clinical?.genericName || ''
          );
          const pkgTrBatch = await autoTranslateDrugFieldsBatch({
            fields: {
              dosageForm: packaging.dosageForm,
              packSize: packaging.packSize,
              administration: packaging.administration || clinical?.administration || '',
              countryOfOrigin: packaging.countryOfOrigin,
              excipients: packaging.excipients,
              fullComposition: packaging.fullComposition,
              packageNotes: packaging.packageNotes,
            },
            protectedTerms: [
              packaging.brandName,
              packaging.genericName,
              ...(packaging.activeIngredients || []).map((i) => i.name),
            ],
            shortMetadataKeys: ['dosageForm', 'packSize', 'administration', 'countryOfOrigin'],
          });
          if (pkgTrBatch.translated.dosageForm) packaging.dosageForm = pkgTrBatch.translated.dosageForm;
          if (pkgTrBatch.translated.packSize) packaging.packSize = pkgTrBatch.translated.packSize;
          if (pkgTrBatch.translated.administration) packaging.administration = pkgTrBatch.translated.administration;
          if (pkgTrBatch.translated.countryOfOrigin) packaging.countryOfOrigin = pkgTrBatch.translated.countryOfOrigin;
          if (pkgTrBatch.translated.excipients) packaging.excipients = pkgTrBatch.translated.excipients;
          if (pkgTrBatch.translated.fullComposition) packaging.fullComposition = pkgTrBatch.translated.fullComposition;
          if (pkgTrBatch.translated.packageNotes) packaging.packageNotes = pkgTrBatch.translated.packageNotes;

          return {
            status: 'ok',
            packaging,
            clinical,
            sfdaPriceMeta,
            suggestedImages,
            aiProviderMeta: clinical?.aiMeta || visionMeta,
            visionProviderMeta: visionMeta,
            translationMeta: clinical?.translationMeta || pkgTrBatch.meta,
          };
        })();

        inflightImageAnalyses.set(cacheKey, pendingPromise);
      }

      const payload = await pendingPromise;
      setCachedValue(imageAnalysisCache, cacheKey, payload);
      res.json(payload);
    } catch (err) {
      if (
        err &&
        typeof err === 'object' &&
        'code' in err &&
        (err as { code?: string }).code === 'INVALID_AI_RESPONSE'
      ) {
        res.status(502).json({
          error: 'تعذر قراءة استجابة التحليل الذكي للصور. يرجى إعادة المحاولة.',
          code: 'INVALID_AI_RESPONSE',
        });
        return;
      }
      handleAiError(err, res);
    } finally {
      inflightImageAnalyses.delete(cacheKey);
    }
  });

  app.post('/api/ai/analyze-barcode', async (req: Request, res: Response) => {
    const body = req.body as {
      rawBarcode?: string;
      primaryCode?: string;
      ean13Equivalent?: string;
      existingCategories?: ExistingCategoryOption[];
      enginePreference?: AiEnginePreference;
      preferredModelId?: string | 'auto';
    };
    const enginePreference = parseEnginePreference(body?.enginePreference);
    const preferredModelId = parsePreferredModelId(body?.preferredModelId);

    const existingCategories = Array.isArray(body?.existingCategories)
      ? body.existingCategories.slice(0, 100)
      : [];

    const rawBarcode = typeof body?.rawBarcode === 'string' ? body.rawBarcode.trim().slice(0, 256) : '';
    const primaryCode =
      typeof body?.primaryCode === 'string' && body.primaryCode.trim()
        ? body.primaryCode.trim().slice(0, 128)
        : rawBarcode;
    const ean13 = typeof body?.ean13Equivalent === 'string' ? body.ean13Equivalent.trim().slice(0, 32) : '';

    if (!primaryCode) {
      res.status(400).json({
        error: 'رقم الباركود مطلوب لإجراء البحث.',
        code: 'MISSING_BARCODE',
      });
      return;
    }

    const ai = getAiClient();
    const barcodeCacheKey = `${primaryCode}|${ean13}|${existingCategories.length}|${enginePreference}|${preferredModelId || 'auto'}`;
    const cachedBarcode = getCachedValue(barcodeAnalysisCache, barcodeCacheKey);
    if (cachedBarcode) {
      res.json(cachedBarcode);
      return;
    }

    try {
      let pendingBarcode = inflightBarcodeAnalyses.get(barcodeCacheKey);
      if (!pendingBarcode) {
        pendingBarcode = (async () => {
          // 1. Run authoritative OpenFDA UPC lookup + SFDA Saudi Price/Registry lookup in parallel
          const [fdaPrimaryRes, fdaEanRes, sfdaRes] = await Promise.allSettled([
            queryOpenFdaByBarcode(primaryCode),
            ean13 && ean13 !== primaryCode ? queryOpenFdaByBarcode(ean13) : Promise.resolve(null),
            lookupSfdaOfficialPrice({ barcode: primaryCode, ean13 }),
          ]);

          const fdaMatch =
            (fdaPrimaryRes.status === 'fulfilled' ? fdaPrimaryRes.value : null) ||
            (fdaEanRes.status === 'fulfilled' ? fdaEanRes.value : null);
          const sfdaPriceMeta = sfdaRes.status === 'fulfilled' ? sfdaRes.value : null;

          if (fdaMatch) {
            const nameQ = fdaMatch.genericName || fdaMatch.brandName;
            const [clinSettled, dmSettled] = await Promise.allSettled([
              enrichClinicalData(ai, nameQ, fdaMatch.activeIngredients, fdaMatch, {
                existingCategories,
                dosageFormHint: fdaMatch.dosageForm,
                enginePreference,
                preferredModelId,
              }),
              fetchDailyMedMedia(fdaMatch.setId || nameQ, {
                isSetId: Boolean(fdaMatch.setId),
                maxImages: 4,
              }),
            ]);

            const clinical = clinSettled.status === 'fulfilled' ? clinSettled.value : null;
            const suggestedImages = dmSettled.status === 'fulfilled' ? dmSettled.value.images : [];
            const engBrand = sanitizeEnglishIdentityField(
              fdaMatch.brandName || sfdaPriceMeta?.product?.brandName || '',
              fdaMatch.brandName || sfdaPriceMeta?.product?.brandName || ''
            );
            const engGeneric = sanitizeEnglishIdentityField(
              fdaMatch.genericName || sfdaPriceMeta?.product?.genericName || clinical?.genericName || '',
              fdaMatch.genericName || ''
            );
            const prodTr = await autoTranslateDrugFieldsBatch({
              fields: {
                dosageForm: fdaMatch.dosageForm || sfdaPriceMeta?.product?.dosageForm || '',
                administration: clinical?.administration || fdaMatch.route || '',
                countryOfOrigin: sfdaPriceMeta?.product?.countryOfOrigin || '',
              },
              protectedTerms: [engBrand, engGeneric],
              shortMetadataKeys: ['dosageForm', 'administration', 'countryOfOrigin'],
            });

            return {
              status: 'identified',
              confidence: 'high',
              confidenceScore: 95,
              confidenceReason: 'تم التعرف على الباركود مباشرة من قاعدة بيانات FDA / DailyMed الرسمية.',
              product: {
                brandName: engBrand,
                genericName: engGeneric,
                activeIngredients: fdaMatch.activeIngredients,
                strength: sfdaPriceMeta?.product?.strength || '',
                dosageForm: prodTr.translated.dosageForm || fdaMatch.dosageForm || sfdaPriceMeta?.product?.dosageForm || '',
                administration: prodTr.translated.administration || clinical?.administration || fdaMatch.route,
                manufacturer: fdaMatch.manufacturer || sfdaPriceMeta?.product?.manufacturer || '',
                countryOfOrigin: prodTr.translated.countryOfOrigin || sfdaPriceMeta?.product?.countryOfOrigin || '',
                registrationNumber: sfdaPriceMeta?.registrationNumber || '',
                price: sfdaPriceMeta?.officialPrice || '',
                currency: sfdaPriceMeta?.currency || 'SAR',
                barcode: primaryCode,
              },
              clinical,
              sfdaPriceMeta,
              suggestedImages,
              aiProviderMeta: clinical?.aiMeta || null,
              translationMeta: clinical?.translationMeta || prodTr.meta,
              sources: [
                ...(clinical?.sources || [
                  {
                    sourceName: 'DailyMed / U.S. FDA Label',
                    sourceType: 'DailyMed',
                    publicationTitle: `${fdaMatch.brandName || fdaMatch.genericName} Label`,
                    url: fdaMatch.url,
                    publishedDate: fdaMatch.effectiveDate,
                    supportedSections: ['الهوية الدوائية'],
                  },
                ]),
                ...(sfdaPriceMeta?.sources || []),
              ],
              fieldsNeedingReview: Array.from(
                new Set([
                  ...(sfdaPriceMeta?.officialPrice ? [] : ['price']),
                  'strength',
                  'countryOfOrigin',
                  ...(clinical?.fieldsNeedingReview || [
                    'mechanismOfAction',
                    'indications',
                    'contraindications',
                    'sideEffects',
                    'dosage',
                    'interactions',
                  ]),
                ])
              ),
            };
          }

          // If SFDA search already identified product accurately by barcode, use it directly
          if (sfdaPriceMeta?.product && (sfdaPriceMeta.product.brandName || sfdaPriceMeta.product.genericName)) {
            const p = sfdaPriceMeta.product;
            const drugQuery = p.genericName || p.activeIngredients?.[0]?.name || p.brandName;
            const [clinFda, dmSettled] = await Promise.allSettled([
              drugQuery ? queryOpenFdaByName(drugQuery, p.dosageForm) : Promise.resolve(null),
              drugQuery ? fetchDailyMedMedia(drugQuery, { maxImages: 4 }) : Promise.resolve({ images: [] as ProductImageCandidate[] }),
            ]);
            const fdaByName = clinFda.status === 'fulfilled' ? clinFda.value : null;
            const clinical = drugQuery
              ? await enrichClinicalData(ai, drugQuery, p.activeIngredients || [], fdaByName, {
                  existingCategories,
                  dosageFormHint: p.dosageForm,
                  enginePreference,
                })
              : null;
            const suggestedImages = dmSettled.status === 'fulfilled' ? dmSettled.value.images : [];
            const engBrand = sanitizeEnglishIdentityField(p.brandName, p.brandName);
            const engGeneric = sanitizeEnglishIdentityField(
              p.genericName || clinical?.genericName || '',
              clinical?.genericName || ''
            );
            const prodTr = await autoTranslateDrugFieldsBatch({
              fields: {
                dosageForm: p.dosageForm,
                packSize: p.packSize,
                administration: clinical?.administration || '',
                countryOfOrigin: p.countryOfOrigin,
              },
              protectedTerms: [engBrand, engGeneric],
              shortMetadataKeys: ['dosageForm', 'packSize', 'administration', 'countryOfOrigin'],
            });
            return {
              status: 'identified',
              confidence: sfdaPriceMeta.officialPrice ? 'high' : 'medium',
              confidenceScore: sfdaPriceMeta.officialPrice ? 88 : 74,
              confidenceReason:
                sfdaPriceMeta.officialPrice
                  ? 'تم التعرف على الباركود والسعر الرسمي من سجلات الهيئة العامة للغذاء والدواء السعودية (SFDA).'
                  : 'تم التعرف المبدئي على المنتج عبر الباركود والبحث المرجعي.',
              product: {
                brandName: engBrand,
                genericName: engGeneric,
                activeIngredients: p.activeIngredients || [],
                strength: p.strength,
                dosageForm: prodTr.translated.dosageForm || p.dosageForm,
                packSize: prodTr.translated.packSize || p.packSize,
                administration: prodTr.translated.administration || clinical?.administration || '',
                manufacturer: p.manufacturer,
                countryOfOrigin: prodTr.translated.countryOfOrigin || p.countryOfOrigin,
                registrationNumber: sfdaPriceMeta.registrationNumber,
                price: sfdaPriceMeta.officialPrice || '',
                currency: sfdaPriceMeta.currency || 'SAR',
                barcode: primaryCode,
              },
              clinical,
              sfdaPriceMeta,
              suggestedImages,
              aiProviderMeta: clinical?.aiMeta || null,
              translationMeta: clinical?.translationMeta || prodTr.meta,
              sources: [...(sfdaPriceMeta.sources || []), ...(clinical?.sources || [])],
              fieldsNeedingReview: Array.from(
                new Set([
                  ...(sfdaPriceMeta.officialPrice ? [] : ['price']),
                  ...(clinical?.fieldsNeedingReview || []),
                ])
              ),
            };
          }

          const routerSnap = await getFreeAiRouterSnapshot(false);
          if (!routerSnap.anyProviderConfigured) {
            throw Object.assign(
              new Error(
                'لم يُعثر على الباركود في قاعدة FDA العامة، ولا يوجد أي محرك ذكاء اصطناعي مجاني مفعّل حالياً. يمكنك التصوير بالكاميرا أو الإدخال يدوياً.'
              ),
              { statusCode: 503, code: 'AI_NOT_CONFIGURED' }
            );
          }

          // 2. Ask Gemini with Search Grounding first, automatically failing over to free AI providers if Gemini hits quota/unavailable
          const barcodePrompt = `
You are a pharmaceutical barcode lookup assistant.
Check if the exact barcode / GTIN "${primaryCode}" ${ean13 && ean13 !== primaryCode ? `(or EAN-13 "${ean13}")` : ''} is documented in reliable pharmaceutical product databases, official medicine registries (SFDA, FDA, GS1, MHRA), or manufacturer listings.

STRICT VERIFICATION RULES:
1. NEVER guess a medication name from country prefix alone!
2. If you do NOT find an exact, verifiable match for this exact barcode digits, set "found": false and leave all product fields empty "".
3. Only populate "brandName", "genericName", "activeIngredients", "strength", "dosageForm", "manufacturer", "countryOfOrigin" if directly verified for this exact barcode.
4. Set "confidence": "high" ONLY when an authoritative or direct exact-GTIN match is verified; otherwise "medium" or "low".

Output ONLY a single JSON object:
{
  "found": true/false,
  "confidence": "high|medium|low",
  "confidenceScore": 0-100,
  "confidenceReason": "Arabic explanation of whether an exact barcode match was verified",
  "brandName": "",
  "genericName": "",
  "activeIngredients": [{ "name": "", "strength": "" }],
  "strength": "",
  "dosageForm": "",
  "administration": "",
  "manufacturer": "",
  "countryOfOrigin": "",
  "sourceUrls": ["https://..."]
}
`.trim();

          type BarcodeLookupParsed = {
            found?: boolean;
            confidence?: ConfidenceLevel;
            confidenceScore?: number;
            confidenceReason?: string;
            brandName?: string;
            genericName?: string;
            activeIngredients?: ExtractedIngredient[];
            strength?: string;
            dosageForm?: string;
            administration?: string;
            manufacturer?: string;
            countryOfOrigin?: string;
            sourceUrls?: string[];
          };

          let parsed: BarcodeLookupParsed | null = null;
          let barcodeLookupMeta: AiExecutionMeta | null = null;
          const groundingChunksAll: Array<{ web?: { uri?: string; title?: string } }> = [];

          if (ai && (enginePreference === 'auto' || enginePreference === 'gemini')) {
            try {
              const gStarted = Date.now();
              const lookupResponse = await generateWithModelFallback(
                (modelId) =>
                  ai.models.generateContent({
                    model: modelId,
                    contents: barcodePrompt,
                    config: {
                      tools: [{ googleSearch: {} }],
                      thinkingConfig: {
                        thinkingLevel:
                          getCentralThinkingLevel(modelId, 'standard'),
                      },
                    },
                  }),
                { timeoutMs: 22_000, maxAttempts: 1 }
              );
              parsed = parseJsonBlock<BarcodeLookupParsed>(lookupResponse.text);
              const chunks = lookupResponse.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
              groundingChunksAll.push(...chunks);
              barcodeLookupMeta = {
                providerId: 'gemini',
                providerName: 'Google Gemini (الخطة المجانية + بحث الويب)',
                modelId: PRIMARY_MODEL_ID,
                latencyMs: Date.now() - gStarted,
                isFreeTier: true,
                estimatedSpendSar: 0,
                spendLimitSar: 0,
                failoverOccurred: false,
                enginePreferenceUsed: enginePreference,
                attempts: [
                  {
                    providerId: 'gemini',
                    providerName: 'Google Gemini (الخطة المجانية)',
                    modelId: PRIMARY_MODEL_ID,
                    outcome: 'success',
                    latencyMs: Date.now() - gStarted,
                  },
                ],
              };
            } catch (geminiBarcodeErr) {
              console.warn(
                '[Pharmacology Barcode Search Grounding Failover]:',
                geminiBarcodeErr instanceof Error ? geminiBarcodeErr.message.slice(0, 160) : String(geminiBarcodeErr)
              );
            }
          }

          if (!parsed) {
            const routedBarcode = await routeFreeAiTextJson<BarcodeLookupParsed>({
              systemPrompt:
                'You are a strict pharmaceutical barcode verifier. Return found:false if the exact barcode digits are not reliably known; never fabricate.',
              userPrompt: barcodePrompt,
              enginePreference,
              taskComplexity: 'standard',
              preferredModelId,
              timeoutMs: 24_000,
            });
            parsed = routedBarcode.data;
            barcodeLookupMeta = routedBarcode.meta;
          }

          if (!parsed?.found || (!parsed.brandName?.trim() && !parsed.genericName?.trim())) {
            return {
              status: 'unknown_barcode',
              confidence: 'low',
              confidenceScore: 0,
              confidenceReason:
                parsed?.confidenceReason?.trim() ||
                'لم يتم العثور على سجل موثوق يطابق هذا الباركود بدقة. يُنصح بالانتقال إلى التعرف بصورة العبوة.',
              product: null,
              clinical: null,
              sfdaPriceMeta,
              suggestedImages: [],
              sources: [],
              fieldsNeedingReview: [],
            };
          }

          const groundingSources: ExternalSourceRef[] = [];
          const seenUrls = new Set<string>();
          for (const chunk of groundingChunksAll) {
            const uri = sanitizeHttpUrl(chunk.web?.uri || '');
            if (!uri || seenUrls.has(uri)) continue;
            seenUrls.add(uri);
            const title = chunk.web?.title?.trim() || 'نتيجة التحقق من الباركود';
            groundingSources.push({
              sourceName: title,
              sourceType: inferSourceType(uri, title),
              publicationTitle: title,
              url: uri,
              publishedDate: '',
              supportedSections: ['تطابق الباركود والمنتج'],
            });
          }

          const drugQuery =
            parsed.genericName?.trim() ||
            parsed.activeIngredients?.[0]?.name?.trim() ||
            parsed.brandName?.trim() ||
            '';
          const [clinFdaSettled, sfdaByProductSettled, dmSettled] = await Promise.allSettled([
            drugQuery ? queryOpenFdaByName(drugQuery, parsed.dosageForm || '') : Promise.resolve(null),
            !sfdaPriceMeta?.officialPrice && drugQuery
              ? lookupSfdaOfficialPrice({
                  barcode: primaryCode,
                  brandName: parsed.brandName || '',
                  genericName: parsed.genericName || drugQuery,
                  strength: parsed.strength || '',
                  dosageForm: parsed.dosageForm || '',
                  manufacturer: parsed.manufacturer || '',
                })
              : Promise.resolve(sfdaPriceMeta),
            drugQuery ? fetchDailyMedMedia(drugQuery, { maxImages: 4 }) : Promise.resolve({ images: [] as ProductImageCandidate[] }),
          ]);

          const clinicalFda = clinFdaSettled.status === 'fulfilled' ? clinFdaSettled.value : null;
          const finalSfdaMeta =
            sfdaByProductSettled.status === 'fulfilled' && sfdaByProductSettled.value
              ? sfdaByProductSettled.value
              : sfdaPriceMeta;
          const suggestedImages = dmSettled.status === 'fulfilled' ? dmSettled.value.images : [];

          let clinical: ClinicalEnrichment | null = null;
          if (drugQuery) {
            try {
              clinical = await enrichClinicalData(
                ai,
                drugQuery,
                parsed.activeIngredients || [],
                clinicalFda,
                {
                  existingCategories,
                  dosageFormHint: parsed.dosageForm || '',
                  enginePreference,
                  preferredModelId,
                }
              );
            } catch (clinErr) {
              console.warn(
                '[Pharmacology Barcode Clinical Enrichment Skipped]:',
                clinErr instanceof Error ? clinErr.message.slice(0, 200) : String(clinErr)
              );
            }
          }

          const combinedSources = [...groundingSources];
          for (const s of [...(clinical?.sources || []), ...(finalSfdaMeta?.sources || [])]) {
            if (!seenUrls.has(s.url)) {
              seenUrls.add(s.url);
              combinedSources.push(s);
            }
          }

          const engBrandAi = sanitizeEnglishIdentityField(parsed.brandName, parsed.brandName || '');
          const engGenericAi = sanitizeEnglishIdentityField(
            parsed.genericName?.trim() || clinical?.genericName || '',
            clinical?.genericName || ''
          );
          const aiBarcodeTr = await autoTranslateDrugFieldsBatch({
            fields: {
              dosageForm: parsed.dosageForm?.trim() || '',
              administration: parsed.administration?.trim() || clinical?.administration || '',
              countryOfOrigin: parsed.countryOfOrigin?.trim() || '',
            },
            protectedTerms: [engBrandAi, engGenericAi],
            shortMetadataKeys: ['dosageForm', 'administration', 'countryOfOrigin'],
          });

          return {
            status: 'identified',
            confidence: parsed.confidence || 'medium',
            confidenceScore: Number(parsed.confidenceScore) || 70,
            confidenceReason:
              parsed.confidenceReason?.trim() || 'تم التعرف المبدئي عبر البحث المرجعي للباركود.',
            product: {
              brandName: engBrandAi,
              genericName: engGenericAi,
              activeIngredients: (parsed.activeIngredients || []).filter((i) => i.name?.trim()),
              strength: parsed.strength?.trim() || '',
              dosageForm: aiBarcodeTr.translated.dosageForm || parsed.dosageForm?.trim() || '',
              administration: aiBarcodeTr.translated.administration || parsed.administration?.trim() || clinical?.administration || '',
              manufacturer: parsed.manufacturer?.trim() || '',
              countryOfOrigin: aiBarcodeTr.translated.countryOfOrigin || parsed.countryOfOrigin?.trim() || '',
              registrationNumber: finalSfdaMeta?.registrationNumber || '',
              price: finalSfdaMeta?.officialPrice || '',
              currency: finalSfdaMeta?.currency || 'SAR',
              barcode: primaryCode,
            },
            clinical,
            sfdaPriceMeta: finalSfdaMeta,
            suggestedImages,
            aiProviderMeta: clinical?.aiMeta || barcodeLookupMeta,
            translationMeta: clinical?.translationMeta || aiBarcodeTr.meta,
            sources: combinedSources,
            fieldsNeedingReview: Array.from(
              new Set([
                'brandName',
                'strength',
                ...(finalSfdaMeta?.officialPrice ? [] : ['price']),
                ...(clinical?.fieldsNeedingReview || [
                  'mechanismOfAction',
                  'indications',
                  'contraindications',
                  'sideEffects',
                  'dosage',
                  'interactions',
                ]),
              ])
            ),
          };
        })();
        inflightBarcodeAnalyses.set(barcodeCacheKey, pendingBarcode);
      }

      const payload = await pendingBarcode;
      setCachedValue(barcodeAnalysisCache, barcodeCacheKey, payload);
      res.json(payload);
    } catch (err) {
      if (
        err &&
        typeof err === 'object' &&
        'code' in err &&
        (err as { code?: string }).code === 'AI_NOT_CONFIGURED'
      ) {
        res.status(503).json({
          error:
            err instanceof Error
              ? err.message
              : 'لم يُعثر على الباركود في قاعدة FDA العامة، وخدمة الذكاء الاصطناعي غير مهيأة حالياً.',
          code: 'AI_NOT_CONFIGURED',
        });
        return;
      }
      handleAiError(err, res);
    } finally {
      inflightBarcodeAnalyses.delete(barcodeCacheKey);
    }
  });

  app.post('/api/ai/detect-carton-bounds', async (req: Request, res: Response) => {
    const routerSnap = await getFreeAiRouterSnapshot(false);
    if (!routerSnap.anyProviderConfigured) {
      res.status(503).json({
        error: 'خدمة الذكاء الاصطناعي غير مهيأة حالياً.',
        code: 'AI_NOT_CONFIGURED',
      });
      return;
    }

    const body = req.body as { image?: ImageInput };
    const img = body?.image;
    const normalizedMime = typeof img?.mimeType === 'string' ? normalizeImageMime(img.mimeType) : '';
    const cleanBase64 =
      typeof img?.dataBase64 === 'string'
        ? img.dataBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim()
        : '';

    if (
      !img ||
      !ALLOWED_IMAGE_MIME.has(normalizedMime) ||
      cleanBase64.length < 32 ||
      cleanBase64.length > MAX_BASE64_LENGTH
    ) {
      res.status(400).json({
        error: 'بيانات الصورة غير صالحة.',
        code: 'INVALID_IMAGE_PAYLOAD',
      });
      return;
    }

    const cacheKey = crypto
      .createHash('sha256')
      .update(`${normalizedMime}:${cleanBase64.slice(0, 256)}:${cleanBase64.length}`)
      .digest('hex');
    const cached = getCachedValue(imageAnalysisCache, `carton-quad:${cacheKey}`) as {
      found: boolean;
      objectType: string;
      quad: {
        tl: { x: number; y: number };
        tr: { x: number; y: number };
        br: { x: number; y: number };
        bl: { x: number; y: number };
      } | null;
    } | null;

    if (cached) {
      res.json(cached);
      return;
    }

    try {
      const prompt = `
Locate ONLY the primary foreground medication package in this photo (exclude hands, fingers, desk, table, shelf, shadows, and any background boxes like tissue boxes).
Return normalized coordinates (0.0 to 1.0, where x=0 is left edge, x=1 is right edge, y=0 is top edge, y=1 is bottom edge) for the 4 corners of the MAIN VISIBLE FRONT FACE of the medicine carton box (even if the box is white or light-colored on a light desk — trace the actual physical outer crease/edge of that front face carefully):
- tl: top-left corner of the carton's main front face
- tr: top-right corner of the carton's main front face
- br: bottom-right corner of the carton's main front face
- bl: bottom-left corner of the carton's main front face
Keep ALL of the medication carton's front surface, edges, small text, and logos INSIDE the quadrilateral, while keeping background desk/objects OUTSIDE.
If the object is a bottle, vial, blister pack, or tube rather than a rectangular box, set objectType accordingly and return the tightest upright rectangle around ONLY the medication item.
If no medication packaging is visible, set found=false.

Output ONLY JSON:
{"found":true,"objectType":"carton_box","tl":{"x":0.1,"y":0.1},"tr":{"x":0.9,"y":0.1},"br":{"x":0.9,"y":0.9},"bl":{"x":0.1,"y":0.9}}
`.trim();

      type QuadParsed = {
        found?: boolean;
        objectType?: string;
        tl?: { x?: number; y?: number };
        tr?: { x?: number; y?: number };
        br?: { x?: number; y?: number };
        bl?: { x?: number; y?: number };
      };

      const routedBounds = await routeFreeAiVisionJson<QuadParsed>({
        images: [{ mimeType: normalizedMime, dataBase64: cleanBase64 }],
        systemPrompt: 'Return ONLY normalized bounding coordinates in strict JSON.',
        userPrompt: prompt,
        taskComplexity: 'fast',
        geminiCaller: async (geminiClient, modelId) => {
          const response = await geminiClient.models.generateContent({
            model: modelId,
            contents: {
              parts: [
                { inlineData: { mimeType: normalizedMime, data: cleanBase64 } },
                { text: prompt },
              ],
            },
            config: {
              thinkingConfig: {
                thinkingLevel:
                  getCentralThinkingLevel(modelId, 'standard'),
              },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  found: { type: Type.BOOLEAN },
                  objectType: { type: Type.STRING },
                  tl: {
                    type: Type.OBJECT,
                    properties: {
                      x: { type: Type.NUMBER },
                      y: { type: Type.NUMBER },
                    },
                    required: ['x', 'y'],
                  },
                  tr: {
                    type: Type.OBJECT,
                    properties: {
                      x: { type: Type.NUMBER },
                      y: { type: Type.NUMBER },
                    },
                    required: ['x', 'y'],
                  },
                  br: {
                    type: Type.OBJECT,
                    properties: {
                      x: { type: Type.NUMBER },
                      y: { type: Type.NUMBER },
                    },
                    required: ['x', 'y'],
                  },
                  bl: {
                    type: Type.OBJECT,
                    properties: {
                      x: { type: Type.NUMBER },
                      y: { type: Type.NUMBER },
                    },
                    required: ['x', 'y'],
                  },
                },
                required: ['found', 'objectType', 'tl', 'tr', 'br', 'bl'],
              },
            },
          });
          return response.text;
        },
        timeoutMs: 14_000,
      });

      const parsed = routedBounds.data;

      const clamp01 = (v: unknown, fallback: number) => {
        const n = Number(v);
        if (!Number.isFinite(n)) return fallback;
        return Math.max(0.005, Math.min(0.995, n));
      };

      const isFound = Boolean(parsed?.found);
      const quad =
        isFound && parsed?.tl && parsed?.tr && parsed?.br && parsed?.bl
          ? {
              tl: { x: clamp01(parsed.tl.x, 0.02), y: clamp01(parsed.tl.y, 0.02) },
              tr: { x: clamp01(parsed.tr.x, 0.98), y: clamp01(parsed.tr.y, 0.02) },
              br: { x: clamp01(parsed.br.x, 0.98), y: clamp01(parsed.br.y, 0.98) },
              bl: { x: clamp01(parsed.bl.x, 0.02), y: clamp01(parsed.bl.y, 0.98) },
            }
          : null;

      // Sanity check polygon area and orientation so degenerate quads are discarded
      let validQuad = quad;
      if (quad) {
        const topW = Math.hypot(quad.tr.x - quad.tl.x, quad.tr.y - quad.tl.y);
        const botW = Math.hypot(quad.br.x - quad.bl.x, quad.br.y - quad.bl.y);
        const leftH = Math.hypot(quad.bl.x - quad.tl.x, quad.bl.y - quad.tl.y);
        const rightH = Math.hypot(quad.br.x - quad.tr.x, quad.br.y - quad.tr.y);
        const avgW = (topW + botW) / 2;
        const avgH = (leftH + rightH) / 2;
        if (avgW < 0.12 || avgH < 0.12 || quad.tr.x <= quad.tl.x || quad.bl.y <= quad.tl.y) {
          validQuad = null;
        }
      }

      const resultPayload = {
        found: Boolean(validQuad),
        objectType: String(parsed?.objectType || 'carton_box'),
        quad: validQuad,
      };
      setCachedValue(imageAnalysisCache, `carton-quad:${cacheKey}`, resultPayload);
      res.json(resultPayload);
    } catch (err) {
      handleAiError(err, res);
    }
  });

  // Standalone multi-source & multi-country price lookup
  app.post('/api/sfda/price-lookup', async (req: Request, res: Response) => {
    const body = req.body as {
      countryCode?: string;
      barcode?: string;
      ean13?: string;
      brandName?: string;
      genericName?: string;
      strength?: string;
      dosageForm?: string;
      packSize?: string;
      manufacturer?: string;
      registrationNumber?: string;
      source?: PriceSearchSourceId;
      sourceMode?: PriceSearchSourceId;
      includeCommercialComparison?: boolean;
      forceRefresh?: boolean;
    };

    const countryCode = normalizeCountryCode(
      typeof body?.countryCode === 'string' ? body.countryCode : 'SA'
    );
    const barcode = typeof body?.barcode === 'string' ? body.barcode.trim().slice(0, 128) : '';
    const ean13 = typeof body?.ean13 === 'string' ? body.ean13.trim().slice(0, 32) : '';
    const brandName = typeof body?.brandName === 'string' ? body.brandName.trim().slice(0, 120) : '';
    const genericName =
      typeof body?.genericName === 'string' ? body.genericName.trim().slice(0, 120) : '';
    const strength = typeof body?.strength === 'string' ? body.strength.trim().slice(0, 60) : '';
    const dosageForm = typeof body?.dosageForm === 'string' ? body.dosageForm.trim().slice(0, 60) : '';
    const packSize = typeof body?.packSize === 'string' ? body.packSize.trim().slice(0, 80) : '';
    const manufacturer =
      typeof body?.manufacturer === 'string' ? body.manufacturer.trim().slice(0, 100) : '';
    const registrationNumber =
      typeof body?.registrationNumber === 'string'
        ? body.registrationNumber.trim().slice(0, 80)
        : '';
    const sourceMode = normalizePriceSearchSourceId(body?.sourceMode ?? body?.source, countryCode);

    if (!barcode && !brandName && !genericName && !registrationNumber) {
      res.status(400).json({
        error: 'يرجى إدخال الاسم التجاري أو العلمي أو رقم التسجيل أو الباركود للبحث عن السعر.',
        code: 'MISSING_QUERY',
      });
      return;
    }

    try {
      const [sfdaResult, fdaByBarcode] = await Promise.all([
        lookupSfdaOfficialPrice({
          countryCode,
          barcode,
          ean13,
          brandName,
          genericName,
          strength,
          dosageForm,
          packSize,
          manufacturer,
          registrationNumber,
          sourceMode,
          includeCommercialComparison: body?.includeCommercialComparison !== false,
          forceRefresh: Boolean(body?.forceRefresh),
        }),
        barcode && (countryCode === 'SA' || countryCode === 'US')
          ? queryOpenFdaByBarcode(barcode).then((m) => m || (ean13 ? queryOpenFdaByBarcode(ean13) : null))
          : Promise.resolve(null),
      ]);

      // Enrich missing product identity from OpenFDA barcode match if product metadata was sparse
      if (fdaByBarcode && !sfdaResult.product) {
        sfdaResult.product = {
          brandName: fdaByBarcode.brandName,
          genericName: fdaByBarcode.genericName,
          activeIngredients: fdaByBarcode.activeIngredients,
          strength: '',
          dosageForm: fdaByBarcode.dosageForm,
          packSize: '',
          manufacturer: fdaByBarcode.manufacturer,
          countryOfOrigin: '',
        };
      }
      if (fdaByBarcode) {
        const cleanFdaUrl = sanitizeHttpUrl(fdaByBarcode.url);
        if (cleanFdaUrl && !sfdaResult.sources.some((s) => s.url === cleanFdaUrl)) {
          sfdaResult.sources.push({
            sourceName: 'DailyMed / U.S. FDA Label',
            sourceType: 'DailyMed',
            publicationTitle: `${fdaByBarcode.brandName || fdaByBarcode.genericName} Label`,
            url: cleanFdaUrl,
            publishedDate: fdaByBarcode.effectiveDate,
            supportedSections: ['تطابق الباركود والمنتج'],
          });
        }
      }

      res.json(sfdaResult);
    } catch (err) {
      handleAiError(err, res);
    }
  });

  // Live transparent currency exchange rate endpoint (open.er-api.com)
  app.get('/api/market/fx-rates', async (req: Request, res: Response) => {
    const base = typeof req.query.base === 'string' ? req.query.base.trim().toUpperCase() : '';
    const target = typeof req.query.target === 'string' ? req.query.target.trim().toUpperCase() : '';
    if (!/^[A-Z]{3}$/.test(base) || !/^[A-Z]{3}$/.test(target)) {
      res.status(400).json({
        available: false,
        base,
        target,
        rate: null,
        error: 'يرجى تحديد رمزي العملة الأساس والهدف بصيغة ISO-4217 مثل SAR وEGP.',
      });
      return;
    }
    try {
      const fx = await lookupLiveFxRate(base, target);
      res.json(fx);
    } catch (err) {
      handleAiError(err, res);
    }
  });

  // Targeted retry to fetch ONLY missing fields across official databases + AI without overwriting existing data
  app.post('/api/ai/retry-missing-fields', async (req: Request, res: Response) => {
    const body = req.body as {
      brandName?: string;
      genericName?: string;
      activeIngredients?: ExtractedIngredient[];
      dosageForm?: string;
      strength?: string;
      manufacturer?: string;
      barcode?: string;
      missingFields?: string[];
      existingCategories?: ExistingCategoryOption[];
      enginePreference?: AiEnginePreference;
      preferredModelId?: string | 'auto';
    };
    const enginePreference = parseEnginePreference(body?.enginePreference);
    const preferredModelId = parsePreferredModelId(body?.preferredModelId);

    const brandName = (body?.brandName || '').trim().slice(0, 120);
    const genericName = (body?.genericName || '').trim().slice(0, 120);
    const ingredients = Array.isArray(body?.activeIngredients) ? body.activeIngredients.slice(0, 8) : [];
    const dosageForm = (body?.dosageForm || '').trim().slice(0, 60);
    const strength = (body?.strength || '').trim().slice(0, 60);
    const manufacturer = (body?.manufacturer || '').trim().slice(0, 100);
    const barcode = (body?.barcode || '').trim().slice(0, 128);
    const missingFields = Array.isArray(body?.missingFields) ? body.missingFields.slice(0, 48) : [];
    const existingCategories = Array.isArray(body?.existingCategories)
      ? body.existingCategories.slice(0, 100)
      : [];

    const queryName = genericName || ingredients[0]?.name?.trim() || brandName;
    if (!queryName && !barcode) {
      res.status(400).json({
        error: 'لا توجد هوية دوائية كافية لإعادة المحاولة (مطلوب الاسم أو الباركود).',
        code: 'MISSING_IDENTITY',
      });
      return;
    }

    const ai = getAiClient();
    try {
      const [fdaRes, sfdaRes, medlineRes, pubmedRes] = await Promise.allSettled([
        Promise.all([
          barcode ? queryOpenFdaByBarcode(barcode) : Promise.resolve(null),
          ingredients.length >= 2
            ? queryOpenFdaByIngredients(ingredients, dosageForm)
            : Promise.resolve(null),
          queryName ? queryOpenFdaByName(queryName, dosageForm) : Promise.resolve(null),
        ]).then((list) => list.find(Boolean) || null),
        missingFields.some((f) => ['price', 'registrationNumber', 'manufacturer', 'countryOfOrigin', 'packSize'].includes(f))
          ? lookupSfdaOfficialPrice({
              barcode,
              brandName,
              genericName: queryName,
              strength,
              dosageForm,
              manufacturer,
            })
          : Promise.resolve(null),
        queryName ? fetchRxNormAndMedlinePlus(queryName) : Promise.resolve({ source: null, summary: '' }),
        queryName ? fetchPubMedReferences(queryName) : Promise.resolve([] as ExternalSourceRef[]),
      ]);

      const fdaMatch = fdaRes.status === 'fulfilled' ? fdaRes.value : null;
      const sfdaMeta = sfdaRes.status === 'fulfilled' ? sfdaRes.value : null;
      const medline = medlineRes.status === 'fulfilled' ? medlineRes.value : { source: null, summary: '' };
      const pubmed = pubmedRes.status === 'fulfilled' ? pubmedRes.value : [];

      const clinical = await enrichClinicalData(
        ai,
        queryName || brandName,
        ingredients,
        fdaMatch,
        {
          existingCategories,
          dosageFormHint: dosageForm,
          medlineSource: medline.source,
          medlineSummary: medline.summary,
          pubmedSources: pubmed,
          enginePreference,
          preferredModelId,
        }
      );

      const engRetryBrand = sanitizeEnglishIdentityField(
        sfdaMeta?.product?.brandName || fdaMatch?.brandName || '',
        sfdaMeta?.product?.brandName || fdaMatch?.brandName || ''
      );
      const engRetryGeneric = sanitizeEnglishIdentityField(
        clinical.genericName || sfdaMeta?.product?.genericName || fdaMatch?.genericName || '',
        fdaMatch?.genericName || queryName
      );
      const retryProdTr = await autoTranslateDrugFieldsBatch({
        fields: {
          countryOfOrigin: sfdaMeta?.product?.countryOfOrigin || '',
          packSize: sfdaMeta?.product?.packSize || '',
        },
        protectedTerms: [engRetryBrand, engRetryGeneric],
        shortMetadataKeys: ['countryOfOrigin', 'packSize'],
      });

      res.json({
        status: 'ok',
        brandName: engRetryBrand,
        genericName: engRetryGeneric,
        manufacturer: sfdaMeta?.product?.manufacturer || fdaMatch?.manufacturer || '',
        countryOfOrigin: retryProdTr.translated.countryOfOrigin || sfdaMeta?.product?.countryOfOrigin || '',
        packSize: retryProdTr.translated.packSize || sfdaMeta?.product?.packSize || '',
        registrationNumber: sfdaMeta?.registrationNumber || '',
        sfdaPriceMeta: sfdaMeta,
        clinical,
        aiProviderMeta: clinical.aiMeta || null,
        translationMeta: clinical.translationMeta || retryProdTr.meta,
        sources: [...clinical.sources, ...(sfdaMeta?.sources || [])],
      });
    } catch (err) {
      handleAiError(err, res);
    }
  });

  // Analyze uploaded PDF or Image(s) -> structured categories & drugs for preview approval
  app.post('/api/ai/analyze-document', async (req: Request, res: Response) => {
    const body = req.body as {
      extractedText?: string;
      pageImages?: Array<{ mimeType?: string; dataBase64?: string; label?: string }>;
      fileName?: string;
      existingCategories?: ImportExistingCategoryInput[];
      enginePreference?: AiEnginePreference;
      preferredModelId?: string | 'auto';
    };
    const enginePreference = parseEnginePreference(body?.enginePreference);
    const preferredModelId = parsePreferredModelId(body?.preferredModelId);
    const extractedText = typeof body?.extractedText === 'string' ? body.extractedText : '';
    const pageImages: DocumentPageImageInput[] = Array.isArray(body?.pageImages)
      ? body.pageImages
          .filter((im) => im && typeof im.dataBase64 === 'string' && im.dataBase64.length > 20)
          .slice(0, 6)
          .map((im, i) => ({
            mimeType: typeof im.mimeType === 'string' && im.mimeType.startsWith('image/') ? im.mimeType : 'image/jpeg',
            dataBase64: im.dataBase64!,
            label: typeof im.label === 'string' ? im.label : `page-${i + 1}`,
          }))
      : [];
    const existingCategories = Array.isArray(body?.existingCategories)
      ? body.existingCategories.slice(0, 120)
      : [];
    const fileName = typeof body?.fileName === 'string' ? body.fileName.trim().slice(0, 140) : 'document';

    if (!extractedText.trim() && pageImages.length === 0) {
      res.status(400).json({
        error: 'يرجى رفع ملف PDF أو صورة صالحة للتحليل.',
        code: 'EMPTY_DOCUMENT',
      });
      return;
    }

    try {
      const result = await analyzeDocumentOrPaste({
        sourceKind: 'document',
        fileName,
        rawText: extractedText,
        images: pageImages,
        existingCategories,
        enginePreference,
        preferredModelId,
      });
      res.json(result);
    } catch (err) {
      handleAiError(err, res);
    }
  });

  // Parse long unstructured pasted pharmacology text -> structured categories & drugs
  app.post('/api/ai/parse-pasted-content', async (req: Request, res: Response) => {
    const body = req.body as {
      rawText?: string;
      existingCategories?: ImportExistingCategoryInput[];
      enginePreference?: AiEnginePreference;
      preferredModelId?: string | 'auto';
    };
    const enginePreference = parseEnginePreference(body?.enginePreference);
    const preferredModelId = parsePreferredModelId(body?.preferredModelId);
    const rawText = typeof body?.rawText === 'string' ? body.rawText.trim() : '';
    const existingCategories = Array.isArray(body?.existingCategories)
      ? body.existingCategories.slice(0, 120)
      : [];

    if (rawText.length < 10) {
      res.status(400).json({
        error: 'يرجى لصق نص دوائي أو صيدلاني كافٍ (10 أحرف على الأقل) ليتم تحليله.',
        code: 'EMPTY_PASTE',
      });
      return;
    }

    try {
      const result = await analyzeDocumentOrPaste({
        sourceKind: 'paste',
        rawText,
        existingCategories,
        enginePreference,
        preferredModelId,
      });
      res.json(result);
    } catch (err) {
      handleAiError(err, res);
    }
  });

  // Analyze educational text, book page photos, or PDFs for the standalone General Pharmacology Encyclopedia
  app.post('/api/ai/analyze-general-pharmacology', async (req: Request, res: Response) => {
    const body = req.body as {
      fileName?: string;
      rawText?: string;
      images?: Array<{ mimeType?: string; dataBase64?: string; label?: string }>;
      existingSections?: GpExistingSectionRef[];
      existingTopics?: GpExistingTopicRef[];
      targetSectionId?: string | null;
      targetTopicId?: string | null;
      enginePreference?: AiEnginePreference;
      preferredModelId?: string | 'auto';
    };
    const enginePreference = parseEnginePreference(body?.enginePreference);
    const preferredModelId = parsePreferredModelId(body?.preferredModelId);
    const rawText = typeof body?.rawText === 'string' ? body.rawText : '';
    const images: DocumentPageImageInput[] = Array.isArray(body?.images)
      ? body.images
          .filter((im) => im && typeof im.dataBase64 === 'string' && im.dataBase64.length > 20)
          .slice(0, 6)
          .map((im, i) => ({
            mimeType:
              typeof im.mimeType === 'string' && im.mimeType.startsWith('image/')
                ? im.mimeType
                : 'image/jpeg',
            dataBase64: im.dataBase64!,
            label: typeof im.label === 'string' ? im.label : `page-${i + 1}`,
          }))
      : [];
    const existingSections = Array.isArray(body?.existingSections)
      ? body.existingSections.slice(0, 80)
      : [];
    const existingTopics = Array.isArray(body?.existingTopics)
      ? body.existingTopics.slice(0, 200)
      : [];
    const fileName =
      typeof body?.fileName === 'string' ? body.fileName.trim().slice(0, 140) : 'document';

    if (!rawText.trim() && images.length === 0) {
      res.status(400).json({
        error: 'يرجى لصق نص تعليمي أو رفع صورة/PDF صالح لتحليل محتوى المقدمة.',
        code: 'EMPTY_GP_SOURCE',
      });
      return;
    }

    try {
      const result = await analyzeGeneralPharmacologySource({
        fileName,
        rawText,
        images,
        existingSections,
        existingTopics,
        targetSectionId: typeof body?.targetSectionId === 'string' ? body.targetSectionId : null,
        targetTopicId: typeof body?.targetTopicId === 'string' ? body.targetTopicId : null,
        enginePreference,
        preferredModelId,
      });
      res.json(result);
    } catch (err) {
      handleAiError(err, res);
    }
  });

  // Extract structured (drug -> specific antidote) pairs from pasted text or image(s)
  app.post('/api/ai/extract-antidotes', async (req: Request, res: Response) => {
    const body = req.body as {
      fileName?: string;
      rawText?: string;
      images?: Array<{ mimeType?: string; dataBase64?: string; label?: string }>;
      enginePreference?: AiEnginePreference;
      preferredModelId?: string | 'auto';
    };
    const rawText = typeof body?.rawText === 'string' ? body.rawText : '';
    const images: AntidoteImageInput[] = Array.isArray(body?.images)
      ? body.images
          .filter((im) => im && typeof im.dataBase64 === 'string' && im.dataBase64.length > 20)
          .slice(0, 4)
          .map((im, i) => ({
            mimeType:
              typeof im.mimeType === 'string' && im.mimeType.startsWith('image/')
                ? im.mimeType
                : 'image/jpeg',
            dataBase64: im.dataBase64!,
            label: typeof im.label === 'string' ? im.label : `antidote-${i + 1}`,
          }))
      : [];
    const fileName =
      typeof body?.fileName === 'string' ? body.fileName.trim().slice(0, 120) : undefined;

    if (!rawText.trim() && images.length === 0) {
      res.status(400).json({
        error: 'يرجى لصق نص أو إرفاق صورة لاستخراج الترياقات.',
        code: 'EMPTY_ANTIDOTE_SOURCE',
      });
      return;
    }

    try {
      const result = await extractAntidotesFromSource({
        rawText,
        images,
        fileName,
        enginePreference: parseEnginePreference(body?.enginePreference),
        preferredModelId: parsePreferredModelId(body?.preferredModelId),
      });
      res.json(result);
    } catch (err) {
      handleAiError(err, res);
    }
  });

  // Extract structured medical abbreviations (EN/AR + meanings) from images, PDF/Word/TXT extracts, or pasted text
  app.post('/api/ai/extract-medical-abbreviations', async (req: Request, res: Response) => {
    const body = req.body as {
      fileName?: string;
      rawText?: string;
      images?: Array<{ mimeType?: string; dataBase64?: string; label?: string }>;
      enginePreference?: AiEnginePreference;
      preferredModelId?: string | 'auto';
    };
    const rawText = typeof body?.rawText === 'string' ? body.rawText : '';
    const images: MedicalAbbreviationImageInput[] = Array.isArray(body?.images)
      ? body.images
          .filter((im) => im && typeof im.dataBase64 === 'string' && im.dataBase64.length > 20)
          .slice(0, 6)
          .map((im, i) => ({
            mimeType:
              typeof im.mimeType === 'string' ? im.mimeType : 'image/jpeg',
            dataBase64: im.dataBase64!,
            label: typeof im.label === 'string' ? im.label : `abbr-${i + 1}`,
          }))
      : [];
    const fileName =
      typeof body?.fileName === 'string' ? body.fileName.trim().slice(0, 140) : undefined;

    if (!rawText.trim() && images.length === 0) {
      res.status(400).json({
        error: 'يرجى لصق نص أو إرفاق صورة أو ملف (PDF / Word / TXT) لاستخراج الاختصارات الطبية.',
        code: 'EMPTY_ABBR_SOURCE',
      });
      return;
    }

    try {
      const result = await extractMedicalAbbreviationsFromSource({
        rawText,
        images,
        fileName,
        enginePreference: parseEnginePreference(body?.enginePreference),
        preferredModelId: parsePreferredModelId(body?.preferredModelId),
      });
      res.json(result);
    } catch (err) {
      handleAiError(err, res);
    }
  });

  // Complete ONLY missing fields on an existing/draft drug with verified external sources & strict identity matching
  app.post('/api/ai/complete-drug-profile', async (req: Request, res: Response) => {
    const body = req.body as {
      drug?: {
        brandName?: string;
        genericName?: string;
        ingredients?: ExtractedIngredient[];
        dosageForm?: string;
        strength?: string;
        packSize?: string;
        manufacturer?: string;
        barcode?: string;
      };
      missingFields?: string[];
      existingCategories?: ImportExistingCategoryInput[];
      enginePreference?: AiEnginePreference;
      preferredModelId?: string | 'auto';
    };
    const enginePreference = parseEnginePreference(body?.enginePreference);
    const preferredModelId = parsePreferredModelId(body?.preferredModelId);
    const drug = body?.drug || {};
    const brandName = (drug.brandName || '').trim().slice(0, 200);
    const genericName = (drug.genericName || '').trim().slice(0, 200);
    const ingredients = Array.isArray(drug.ingredients) ? drug.ingredients.slice(0, 10) : [];
    const dosageForm = (drug.dosageForm || '').trim().slice(0, 80);
    const strength = (drug.strength || '').trim().slice(0, 80);
    const manufacturer = (drug.manufacturer || '').trim().slice(0, 120);
    const barcode = (drug.barcode || '').trim().slice(0, 128);
    const missingFields = Array.isArray(body?.missingFields) ? body.missingFields.slice(0, 50) : [];
    const existingCategories = Array.isArray(body?.existingCategories)
      ? body.existingCategories.slice(0, 120)
      : [];

    const queryName = genericName || ingredients[0]?.name?.trim() || brandName;
    if (!queryName && !barcode) {
      res.status(400).json({
        error: 'مطلوب الاسم العلمي أو التجاري أو الباركود لإكمال الحقول الناقصة بدقة.',
        code: 'MISSING_IDENTITY',
      });
      return;
    }
    if (missingFields.length === 0) {
      res.json({
        status: 'ok',
        identitySummaryAr: queryName || barcode,
        identityConfirmed: true,
        suggestions: [],
        sources: [],
        aiProviderMeta: null,
        checkedMissingCount: 0,
        warnings: [],
      });
      return;
    }

    const ai = getAiClient();
    const needsSfda = missingFields.some((f) =>
      ['price', 'registrationNumber', 'manufacturer', 'countryOfOrigin', 'packSize'].includes(f)
    );
    try {
      const [fdaRes, sfdaRes, medlineRes, pubmedRes] = await Promise.allSettled([
        Promise.all([
          barcode ? queryOpenFdaByBarcode(barcode) : Promise.resolve(null),
          ingredients.length >= 2
            ? queryOpenFdaByIngredients(ingredients, dosageForm)
            : Promise.resolve(null),
          queryName ? queryOpenFdaByName(queryName, dosageForm) : Promise.resolve(null),
        ]).then((list) => list.find(Boolean) || null),
        needsSfda
          ? lookupSfdaOfficialPrice({
              barcode,
              brandName,
              genericName: queryName,
              strength,
              dosageForm,
              manufacturer,
            })
          : Promise.resolve(null),
        queryName ? fetchRxNormAndMedlinePlus(queryName) : Promise.resolve({ source: null, summary: '' }),
        queryName ? fetchPubMedReferences(queryName) : Promise.resolve([] as ExternalSourceRef[]),
      ]);

      const fdaMatch = fdaRes.status === 'fulfilled' ? fdaRes.value : null;
      const sfdaMeta = sfdaRes.status === 'fulfilled' ? sfdaRes.value : null;
      const medline = medlineRes.status === 'fulfilled' ? medlineRes.value : { source: null, summary: '' };
      const pubmed = pubmedRes.status === 'fulfilled' ? pubmedRes.value : [];

      const completion = await completeDrugProfileWithSources({
        drug: {
          brandName,
          genericName,
          ingredients,
          dosageForm,
          strength,
          packSize: drug.packSize,
          manufacturer,
          barcode,
        },
        missingFields,
        existingCategories,
        fdaMatch,
        sfdaMeta,
        medline,
        pubmed,
        ai,
        primaryModelId: PRIMARY_MODEL_ID,
        parseJsonBlock,
        sanitizeHttpUrl,
        enginePreference,
        preferredModelId,
      });

      res.json(completion);
    } catch (err) {
      handleAiError(err, res);
    }
  });

  // Comprehensive Multi-Source Generic Name Research endpoint
  app.post('/api/ai/research-generic-drug', async (req: Request, res: Response) => {
    const body = req.body as {
      genericName?: string;
      existingCategories?: GenericResearchCategoryOption[];
      forceRefresh?: boolean;
      enginePreference?: AiEnginePreference;
      preferredModelId?: string | 'auto';
    };
    const enginePreference = parseEnginePreference(body?.enginePreference);
    const preferredModelId = parsePreferredModelId(body?.preferredModelId);

    const rawGeneric =
      typeof body?.genericName === 'string'
        ? body.genericName.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160)
        : '';

    if (rawGeneric.length < 2) {
      res.status(400).json({
        error: 'يرجى إدخال الاسم العلمي للدواء (حرفان على الأقل) لبدء البحث الشامل.',
        code: 'INVALID_GENERIC_NAME',
      });
      return;
    }

    const existingCategories: GenericResearchCategoryOption[] = Array.isArray(body?.existingCategories)
      ? body.existingCategories
          .filter((c) => c && typeof c.id === 'string')
          .slice(0, 100)
          .map((c) => ({
            id: String(c.id).slice(0, 80),
            nameAr: typeof c.nameAr === 'string' ? c.nameAr.slice(0, 120) : undefined,
            nameEn: typeof c.nameEn === 'string' ? c.nameEn.slice(0, 120) : undefined,
            pathAr: typeof c.pathAr === 'string' ? c.pathAr.slice(0, 220) : undefined,
            pathEn: typeof c.pathEn === 'string' ? c.pathEn.slice(0, 220) : undefined,
            depth: typeof c.depth === 'number' ? c.depth : undefined,
          }))
      : [];

    const forceRefresh = Boolean(body?.forceRefresh);
    const cacheKey = `${rawGeneric.toLowerCase()}|cats=${existingCategories.length}|eng=${enginePreference}|mdl=${preferredModelId || 'auto'}`;

    if (!forceRefresh) {
      const cached = getCachedValue(genericResearchCache, cacheKey);
      if (cached) {
        res.json(cached);
        return;
      }
    }

    try {
      let inflight = !forceRefresh ? inflightGenericResearch.get(cacheKey) : undefined;
      if (!inflight) {
        inflight = runComprehensiveGenericDrugResearch(
          {
            genericName: rawGeneric,
            existingCategories,
            enginePreference,
            preferredModelId,
          },
          {
            primaryModelId: PRIMARY_MODEL_ID,
            fallbackModelId: FALLBACK_MODEL_ID,
            getAiClient,
            generateWithModelFallback,
            lookupSfdaOfficialPrice,
            fetchDailyMedMedia,
            fetchRxNormAndMedlinePlus,
            fetchPubMedReferences,
            sanitizeHttpUrl,
            inferSourceType,
            parseJsonBlock,
          }
        )
          .then((result) => {
            setCachedValue(genericResearchCache, cacheKey, result);
            return result;
          })
          .finally(() => {
            inflightGenericResearch.delete(cacheKey);
          });
        inflightGenericResearch.set(cacheKey, inflight);
      }

      const payload = await inflight;
      res.json(payload);
    } catch (err) {
      handleAiError(err, res);
    }
  });

  // Bilingual U.S. FDA / DailyMed official leaflet lookup + Arabic translation
  app.post('/api/fda/leaflet', async (req: Request, res: Response) => {
    const body = req.body as {
      query?: string;
      barcode?: string;
      limit?: number;
      translateToArabic?: boolean;
      enginePreference?: AiEnginePreference;
      preferredModelId?: string | 'auto';
    };
    const enginePreference = parseEnginePreference(body?.enginePreference);
    const preferredModelId = parsePreferredModelId(body?.preferredModelId);
    const query = typeof body?.query === 'string' ? body.query.trim().slice(0, 120) : '';
    const barcode = typeof body?.barcode === 'string' ? body.barcode.trim().slice(0, 128) : '';
    const limit = Math.max(1, Math.min(5, Number(body?.limit || 3)));
    const translateToArabic = body?.translateToArabic !== false;

    if (!query && !barcode) {
      res.status(400).json({
        error: 'يرجى إدخال اسم الدواء أو الباركود للبحث في نشرات FDA.',
        code: 'MISSING_QUERY',
      });
      return;
    }

    const cacheKey = `${query.toLowerCase()}|${barcode}|${limit}|${translateToArabic}|${enginePreference}|${preferredModelId || 'auto'}`;
    const cached = getCachedValue(fdaLeafletCache, cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    try {
      let url = '';
      if (barcode) {
        const digits = barcode.replace(/\D/g, '');
        url = `https://api.fda.gov/drug/label.json?search=${encodeURIComponent(`openfda.upc:"${digits}"`)}&limit=${limit}`;
      } else {
        const normalized = normalizeUsanTerm(query);
        const encoded = encodeURIComponent(
          `openfda.generic_name:"${normalized}" OR openfda.brand_name:"${query}" OR openfda.substance_name:"${normalized}"`
        );
        url = `https://api.fda.gov/drug/label.json?search=${encoded}&limit=${limit}`;
      }

      const fdaRes = await fetch(url, { signal: AbortSignal.timeout(7000) });
      if (fdaRes.status === 404) {
        const emptyPayload = { results: [] };
        setCachedValue(fdaLeafletCache, cacheKey, emptyPayload);
        res.json(emptyPayload);
        return;
      }
      if (!fdaRes.ok) {
        res.status(502).json({
          error: `تعذر الاتصال بقاعدة FDA الرسمية (HTTP ${fdaRes.status})`,
          code: 'FDA_UPSTREAM_ERROR',
        });
        return;
      }

      const rawJson = (await fdaRes.json()) as {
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
          pharmacokinetics?: string[];
          use_in_specific_populations?: string[];
          pregnancy?: string[];
          nursing_mothers?: string[];
          pediatric_use?: string[];
          geriatric_use?: string[];
          overdosage?: string[];
        }>;
      };

      const rawResults = (rawJson.results || []).slice(0, limit);
      const ai = getAiClient();

      const items = await Promise.all(
        rawResults.map(async (item, idx) => {
          const setId = item.set_id || '';
          const brandName = item.openfda?.brand_name?.[0] || '';
          const genericName = item.openfda?.generic_name?.[0] || query;
          const manufacturer = item.openfda?.manufacturer_name?.[0] || 'U.S. FDA';
          const dosageForm = item.openfda?.dosage_form?.[0] || '';
          const route = item.openfda?.route?.[0] || '';
          const effectiveDate = formatFdaDate(item.effective_time);
          const fdaUrl = setId
            ? `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(setId)}`
            : 'https://labels.fda.gov/';

          const englishSections: Record<string, string> = {
            boxedWarning: (item.boxed_warning || []).join('\n\n').slice(0, 2000),
            indications: (item.indications_and_usage || []).join('\n\n').slice(0, 3200),
            dosage: (item.dosage_and_administration || []).join('\n\n').slice(0, 3600),
            contraindications: (item.contraindications || []).join('\n\n').slice(0, 2200),
            warnings: [...(item.warnings_and_cautions || item.warnings || [])]
              .join('\n\n')
              .slice(0, 2800),
            adverseReactions: (item.adverse_reactions || []).join('\n\n').slice(0, 2600),
            interactions: (item.drug_interactions || []).join('\n\n').slice(0, 2800),
            pharmacology: (item.mechanism_of_action || item.clinical_pharmacology || [])
              .join('\n\n')
              .slice(0, 2200),
            pharmacokinetics: (item.pharmacokinetics || []).join('\n\n').slice(0, 1800),
            specialPopulations: [
              ...(item.pregnancy || []),
              ...(item.nursing_mothers || []),
              ...(item.pediatric_use || []),
              ...(item.geriatric_use || []),
              ...(item.use_in_specific_populations || []),
            ]
              .join('\n\n')
              .slice(0, 2400),
            overdosage: (item.overdosage || []).join('\n\n').slice(0, 1400),
          };

          // Translate the primary leaflet (index 0) and shorter summaries cleanly without blowing rate limits
          let arabicSections: Record<string, string> = {};
          if (translateToArabic && idx === 0) {
            const translationPrompt = `
Translate accurately into professional Arabic medical terminology for clinical pharmacists.
Rules:
1. Keep exact numbers, doses, mg/kg values, lab thresholds, and units intact.
2. Keep key receptor/enzyme/drug names in English in parentheses where clinically clarifying.
3. Translate ONLY the provided sections accurately without adding external claims. Empty input = empty output.

Source sections (JSON):
${JSON.stringify({
  boxedWarning: englishSections.boxedWarning.slice(0, 1400),
  indications: englishSections.indications.slice(0, 2200),
  dosage: englishSections.dosage.slice(0, 2400),
  contraindications: englishSections.contraindications.slice(0, 1600),
  warnings: englishSections.warnings.slice(0, 2000),
  adverseReactions: englishSections.adverseReactions.slice(0, 1800),
  interactions: englishSections.interactions.slice(0, 2200),
  pharmacology: englishSections.pharmacology.slice(0, 1600),
  pharmacokinetics: englishSections.pharmacokinetics.slice(0, 1400),
  specialPopulations: englishSections.specialPopulations.slice(0, 1600),
  overdosage: englishSections.overdosage.slice(0, 1000),
})}

Return ONLY valid JSON with identical keys and Arabic clinical text values.
`.trim();

            try {
              const routedTranslation = await routeFreeAiTextJson<Record<string, string>>({
                systemPrompt:
                  'You are a medical translator converting FDA labels into accurate clinical Arabic JSON without inventing numbers or facts.',
                userPrompt: translationPrompt,
                enginePreference,
                taskComplexity: 'complex',
                preferredModelId,
                geminiCaller: async (geminiClient, modelId) => {
                  const trRes = await geminiClient.models.generateContent({
                    model: modelId,
                    contents: translationPrompt,
                    config: {
                      thinkingConfig: {
                        thinkingLevel:
                          getCentralThinkingLevel(modelId, 'standard'),
                      },
                      responseMimeType: 'application/json',
                    },
                  });
                  return trRes.text;
                },
                timeoutMs: 24_000,
              });
              if (routedTranslation.data) {
                arabicSections = routedTranslation.data;
              }
            } catch (trErr) {
              console.warn(
                '[FDA Leaflet Translation Fallback]:',
                trErr instanceof Error ? trErr.message.slice(0, 150) : String(trErr)
              );
            }
          }

          return {
            setId,
            brandName,
            genericName,
            substances: item.openfda?.substance_name || [],
            dosageForm,
            route,
            manufacturer,
            effectiveDate,
            fdaUrl,
            englishSections,
            arabicSections,
          };
        })
      );

      const responsePayload = { results: items };
      setCachedValue(fdaLeafletCache, cacheKey, responsePayload);
      res.json(responsePayload);
    } catch (err) {
      handleAiError(err, res);
    }
  });

  // AI-Powered Clinical Pharmacology Drug Interaction Research (OpenFDA + DailyMed + PubMed + MedlinePlus + Gemini Search Grounding)
  app.post('/api/interactions/research', async (req: Request, res: Response) => {
    const body = req.body as {
      substances?: unknown;
      forceRefresh?: boolean;
    };
    const rawList = Array.isArray(body?.substances) ? body.substances : [];
    const substances = rawList
      .filter((s): s is string => typeof s === 'string')
      .map((s) => s.trim().slice(0, 120))
      .filter((s) => s.length >= 2)
      .slice(0, 8);

    if (substances.length < 2) {
      res.status(400).json({
        error: 'يرجى إدخال مادتين علميتين على الأقل لإجراء البحث السريري عن التداخلات.',
        code: 'INSUFFICIENT_SUBSTANCES',
      });
      return;
    }

    try {
      const result = await runAiDrugInteractionResearch({
        substances,
        forceRefresh: Boolean(body?.forceRefresh),
      });
      res.json(result);
    } catch (err) {
      handleAiError(err, res);
    }
  });

  // Search verified medication product images (DailyMed SPL + Wikimedia Commons + Grounded search)
  app.post('/api/images/drug-search', async (req: Request, res: Response) => {
    const body = req.body as {
      brandName?: string;
      genericName?: string;
      strength?: string;
      dosageForm?: string;
      manufacturer?: string;
      barcode?: string;
    };

    const brandName = (body?.brandName || '').trim().slice(0, 120);
    const genericName = (body?.genericName || '').trim().slice(0, 120);
    const strength = (body?.strength || '').trim().slice(0, 60);
    const dosageForm = (body?.dosageForm || '').trim().slice(0, 60);
    const manufacturer = (body?.manufacturer || '').trim().slice(0, 100);
    const barcode = (body?.barcode || '').trim().slice(0, 128);

    const searchQuery = [brandName || genericName, strength, dosageForm].filter(Boolean).join(' ').trim();
    if (!searchQuery && !barcode) {
      res.status(400).json({
        error: 'يرجى تحديد اسم الدواء أو تركيزه للبحث عن صور المنتج.',
        code: 'MISSING_QUERY',
      });
      return;
    }

    const cacheKey = [brandName, genericName, strength, dosageForm, manufacturer, barcode]
      .join('|')
      .toLowerCase();
    const cached = getCachedValue(drugImageSearchCache, cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    try {
      const [dmBrand, dmGeneric, wikiImages] = await Promise.all([
        brandName ? fetchDailyMedMedia(brandName, { maxImages: 5 }) : Promise.resolve({ images: [] as ProductImageCandidate[] }),
        genericName && genericName.toLowerCase() !== brandName.toLowerCase()
          ? fetchDailyMedMedia(genericName, { maxImages: 4 })
          : Promise.resolve({ images: [] as ProductImageCandidate[] }),
        fetchWikimediaDrugImages(brandName || genericName),
      ]);

      const candidates: ProductImageCandidate[] = [];
      const seenUrls = new Set<string>();
      const pushUnique = (list: ProductImageCandidate[]) => {
        for (const img of list) {
          if (!img.url || seenUrls.has(img.url)) continue;
          seenUrls.add(img.url);
          candidates.push(img);
        }
      };

      pushUnique(dmBrand.images);
      pushUnique(dmGeneric.images);
      pushUnique(wikiImages);

      // If official DailyMed/Wikimedia returned fewer than 2 packaging images, ask grounded Gemini for verified official packaging image URLs
      const ai = getAiClient();
      if (ai && candidates.length < 3) {
        try {
          const imgPrompt = `
Find direct HTTPS image URLs (JPG, PNG, or WEBP) of the REAL commercial pharmaceutical packaging/carton/blister/bottle matching:
- Brand: "${brandName}"
- Generic: "${genericName}"
- Strength: "${strength}"
- Dosage Form: "${dosageForm}"
- Manufacturer: "${manufacturer}"
${barcode ? `- Barcode: "${barcode}"` : ''}

Only return direct image URLs from manufacturer websites, DailyMed, Wikimedia, or verified pharmacy product pages (e.g. nahdionline, al-dawaa). Never return HTML page links or broken/invented URLs.
Output ONLY JSON:
{
  "images": [
    {
      "url": "https://...jpg/png/webp",
      "category": "carton_front|carton_back|blister|bottle|tablet|other",
      "title": "",
      "sourceName": ""
    }
  ]
}
`.trim();
          const gRes = await generateWithModelFallback(
            (modelId) =>
              ai.models.generateContent({
                model: modelId,
                contents: imgPrompt,
                config: {
                  tools: [{ googleSearch: {} }],
                  thinkingConfig: {
                    thinkingLevel: ThinkingLevel.MINIMAL,
                  },
                },
              }),
            { timeoutMs: 14_000, maxAttempts: 1 }
          );
          const parsed = parseJsonBlock<{
            images?: Array<{
              url?: string;
              category?: ProductImageCandidate['category'];
              title?: string;
              sourceName?: string;
            }>;
          }>(gRes.text);

          for (const item of parsed?.images || []) {
            const cleanUrl = sanitizeHttpUrl(item.url || '');
            if (!cleanUrl || seenUrls.has(cleanUrl)) continue;
            if (!/\.(jpe?g|png|webp)(\?.*)?$/i.test(cleanUrl)) continue;
            seenUrls.add(cleanUrl);
            candidates.push({
              id: `web-${candidates.length}`,
              url: cleanUrl,
              proxyUrl: `/api/images/proxy?url=${encodeURIComponent(cleanUrl)}`,
              category: item.category || 'carton_front',
              title: (item.title || searchQuery).slice(0, 120),
              sourceName: (item.sourceName || 'بحث الصور الدوائي الموثق').slice(0, 80),
              sourceUrl: cleanUrl,
            });
            if (candidates.length >= 8) break;
          }
        } catch {
          // Graceful fallback with whatever DailyMed/Wikimedia already found
        }
      }

      const payload = { images: candidates.slice(0, 8) };
      setCachedValue(drugImageSearchCache, cacheKey, payload);
      res.json(payload);
    } catch (err) {
      handleAiError(err, res);
    }
  });

  app.get('/api/translate/free-ai/config', (_req: Request, res: Response) => {
    try {
      const summary = getFreeAiTranslationConfig();
      res.json(summary);
    } catch (err) {
      res.status(500).json({
        configuredCount: 0,
        readyCount: 0,
        providers: [],
        messageAr:
          err instanceof Error
            ? `تعذر قراءة إعدادات المحركات المجانية: ${err.message}`
            : 'تعذر قراءة إعدادات المحركات المجانية.',
      });
    }
  });

  app.post('/api/translate/free-ai', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        fieldKey?: unknown;
        fieldLabel?: unknown;
        text?: unknown;
        direction?: unknown;
        drugContext?: ChatGptTranslationDrugContext;
      };

      const direction =
        body.direction === 'en-to-ar' || body.direction === 'ar-to-en' || body.direction === 'auto'
          ? body.direction
          : 'auto';

      const result = await translateMedicalFieldWithFreeAi({
        fieldKey: typeof body.fieldKey === 'string' ? body.fieldKey : 'generalField',
        fieldLabel: typeof body.fieldLabel === 'string' ? body.fieldLabel : '',
        text: typeof body.text === 'string' ? body.text : '',
        direction,
        drugContext:
          body.drugContext && typeof body.drugContext === 'object' ? body.drugContext : undefined,
      });

      res.json(result);
    } catch (err) {
      if (err instanceof ChatGptTranslationServiceError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
          providerStatus: err.providerStatus,
        });
        return;
      }
      res.status(500).json({
        error: 'حدث خطأ غير متوقع في خادم الترجمة المجانية. لم يتم حفظ أي ترجمة.',
        code: 'FREE_AI_INTERNAL_ERROR',
        providerStatus: 'error',
      });
    }
  });

  app.get('/api/translate/chatgpt/status', async (req: Request, res: Response) => {
    try {
      const probe = req.query.probe === 'true' || req.query.probe === '1';
      const status = await getChatGptTranslationStatus({ probe });
      res.json(status);
    } catch (err) {
      res.status(500).json({
        configured: false,
        available: false,
        status: 'error',
        model: PRIMARY_MODEL_ID,
        cooldownRemainingSeconds: 0,
        lastCheckedAt: new Date().toISOString(),
        lastUsedAt: null,
        lastLatencyMs: null,
        messageAr:
          err instanceof Error
            ? `تعذر فحص حالة خدمة الترجمة (Google Gemini): ${err.message}`
            : 'تعذر فحص حالة خدمة الترجمة (Google Gemini).',
      });
    }
  });

  app.post('/api/translate/chatgpt', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        fieldKey?: unknown;
        fieldLabel?: unknown;
        text?: unknown;
        direction?: unknown;
        drugContext?: ChatGptTranslationDrugContext;
      };

      const direction =
        body.direction === 'en-to-ar' || body.direction === 'ar-to-en' || body.direction === 'auto'
          ? body.direction
          : 'auto';

      const result = await translateMedicalFieldWithChatGpt({
        fieldKey: typeof body.fieldKey === 'string' ? body.fieldKey : 'generalField',
        fieldLabel: typeof body.fieldLabel === 'string' ? body.fieldLabel : '',
        text: typeof body.text === 'string' ? body.text : '',
        direction,
        drugContext:
          body.drugContext && typeof body.drugContext === 'object' ? body.drugContext : undefined,
      });

      res.json(result);
    } catch (err) {
      if (err instanceof ChatGptTranslationServiceError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
          providerStatus: err.providerStatus,
        });
        return;
      }
      res.status(500).json({
        error: 'حدث خطأ غير متوقع في خادم الترجمة عبر Google Gemini. لم يتم حفظ أي ترجمة.',
        code: 'TRANSLATION_INTERNAL_ERROR',
        providerStatus: 'error',
      });
    }
  });

  // SSRF-safe image proxy so browser can inspect & convert verified external images to Blob cleanly
  app.get('/api/images/proxy', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Missing url parameter', code: 'MISSING_URL' });
      return;
    }

    const safeUrl = await assertSafeExternalImageUrl(rawUrl);
    if (!safeUrl) {
      res.status(403).json({ error: 'Blocked or unsafe image URL', code: 'UNSAFE_URL' });
      return;
    }

    try {
      const upstream = await fetch(safeUrl.toString(), {
        headers: {
          'User-Agent': 'PharmacologyApp/1.0 (+https://dailymed.nlm.nih.gov)',
          Accept: 'image/jpeg,image/png,image/webp,image/*;q=0.8',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(8500),
      });

      if (upstream.status >= 300 && upstream.status < 400) {
        const loc = upstream.headers.get('location');
        const nextSafe = loc ? await assertSafeExternalImageUrl(new URL(loc, safeUrl).toString()) : null;
        if (!nextSafe) {
          res.status(403).json({ error: 'Unsafe redirect blocked', code: 'UNSAFE_REDIRECT' });
          return;
        }
        const redirected = await fetch(nextSafe.toString(), {
          headers: { Accept: 'image/*' },
          redirect: 'error',
          signal: AbortSignal.timeout(8500),
        });
        if (!redirected.ok) {
          res.status(502).json({ error: 'Failed to fetch image', code: 'UPSTREAM_ERROR' });
          return;
        }
        const cType = (redirected.headers.get('content-type') || '').toLowerCase().split(';')[0];
        if (!cType.startsWith('image/') || cType === 'image/svg+xml') {
          res.status(415).json({ error: 'Unsupported non-image content', code: 'INVALID_CONTENT_TYPE' });
          return;
        }
        const buf = Buffer.from(await redirected.arrayBuffer());
        if (buf.length === 0 || buf.length > 5 * 1024 * 1024) {
          res.status(413).json({ error: 'Image size out of allowed bounds', code: 'SIZE_LIMIT' });
          return;
        }
        res.setHeader('Content-Type', cType);
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.send(buf);
        return;
      }

      if (!upstream.ok) {
        res.status(502).json({ error: `Upstream HTTP ${upstream.status}`, code: 'UPSTREAM_ERROR' });
        return;
      }

      const contentType = (upstream.headers.get('content-type') || '').toLowerCase().split(';')[0];
      if (!contentType.startsWith('image/') || contentType === 'image/svg+xml') {
        res.status(415).json({ error: 'Response is not a supported raster image', code: 'INVALID_CONTENT_TYPE' });
        return;
      }

      const buffer = Buffer.from(await upstream.arrayBuffer());
      if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
        res.status(413).json({ error: 'Image size exceeds 5MB cap', code: 'SIZE_LIMIT' });
        return;
      }

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buffer);
    } catch {
      res.status(502).json({ error: 'Image proxy request failed', code: 'PROXY_FETCH_FAILED' });
    }
  });

  app.use(['/manifest.webmanifest', '/sw.js', '/dev-sw.js'], (_req: Request, res: Response, next) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    next();
  });

  // ---------- DRUG ANTI-DUPLICATION, CONCURRENCY LOCK & CONFLICT AUDIT APIs ----------

  app.post('/api/drugs/check-duplicate', requireVerifiedFirebaseUser, (req: AuthedRequest, res: Response) => {
    try {
      const verifiedUid = req.verifiedUser!.uid;
      const body = (req.body || {}) as Record<string, unknown>;
      const candidate =
        body.candidate && typeof body.candidate === 'object'
          ? (body.candidate as Record<string, unknown>)
          : {};
      const existingDrugs = Array.isArray(body.existingDrugs)
        ? (body.existingDrugs as Array<Record<string, unknown>>)
        : [];
      const excludeDrugId =
        typeof body.excludeDrugId === 'string' && body.excludeDrugId.trim()
          ? body.excludeDrugId.trim()
          : undefined;
      const barcodeExceptionReason =
        typeof body.barcodeExceptionReason === 'string'
          ? body.barcodeExceptionReason
          : undefined;
      const source = typeof body.source === 'string' ? body.source : 'manual_form';
      const acquireLock = body.acquireLock !== false;
      const existingLockToken =
        typeof body.existingLockToken === 'string' ? body.existingLockToken : undefined;
      const allowOverride = Boolean(body.allowOverride);
      const packagingAdvisories = Array.isArray(body.packagingAdvisories)
        ? body.packagingAdvisories
        : undefined;

      const result = runServerDuplicateCheck({
        ownerUid: verifiedUid,
        candidate,
        existingDrugs,
        excludeDrugId,
        barcodeExceptionReason,
        source,
        acquireLock,
        existingLockToken,
        allowOverride,
        packagingAdvisories,
      });

      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'فشل فحص التكرار على الخادم.';
      res.status(500).json({ error: message, code: 'CONFLICT_CHECK_ERROR' });
    }
  });

  app.post('/api/drugs/release-lock', requireVerifiedFirebaseUser, (req: AuthedRequest, res: Response) => {
    const verifiedUid = req.verifiedUser!.uid;
    const body = (req.body || {}) as Record<string, unknown>;
    const lockToken = typeof body.lockToken === 'string' ? body.lockToken : null;
    const committed = Boolean(body.committed);
    const drugId = typeof body.drugId === 'string' ? body.drugId : undefined;
    const released = releaseServerIntakeLock(verifiedUid, lockToken, committed, drugId);
    res.json({ released });
  });

  app.post('/api/drugs/compare-packaging-images', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const candidateImages = Array.isArray(body.candidateImages) ? body.candidateImages : [];
      const existingCatalog = Array.isArray(body.existingCatalog) ? body.existingCatalog : [];
      const candidateMetadata =
        body.candidateMetadata && typeof body.candidateMetadata === 'object'
          ? body.candidateMetadata
          : undefined;
      const useAiVision = Boolean(body.useAiVision);

      const comparison = await runPackagingImageComparison({
        candidateImages,
        candidateMetadata,
        existingCatalog,
        useAiVision,
      });
      res.json(comparison);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر إجراء مقارنة صور العبوات.';
      res.status(500).json({ error: message, code: 'IMAGE_COMPARE_ERROR' });
    }
  });

  app.get('/api/drugs/conflict-audit', requireVerifiedFirebaseUser, (req: AuthedRequest, res: Response) => {
    const verifiedUid = req.verifiedUser!.uid;
    res.json({ items: listServerConflictAudits(verifiedUid) });
  });

  app.post('/api/drugs/conflict-audit', requireVerifiedFirebaseUser, (req: AuthedRequest, res: Response) => {
    try {
      const verifiedUid = req.verifiedUser!.uid;
      const body = (req.body || {}) as Record<string, unknown>;
      const created = appendServerConflictAudit(verifiedUid, {
        id: typeof body.id === 'string' ? body.id : undefined,
        source: typeof body.source === 'string' ? body.source : 'manual_form',
        conflictStatus:
          body.conflictStatus === 'needs_review' ? 'needs_review' : 'confirmed_duplicate',
        relation: typeof body.relation === 'string' ? body.relation : 'exact_duplicate',
        relationLabelAr:
          typeof body.relationLabelAr === 'string' ? body.relationLabelAr : 'تطابق مؤكد',
        auditStatus:
          body.auditStatus === 'needs_review' ||
          body.auditStatus === 'confirmed_distinct' ||
          body.auditStatus === 'opened_existing' ||
          body.auditStatus === 'cancelled' ||
          body.auditStatus === 'resolved'
            ? body.auditStatus
            : 'blocked',
        matchScore: typeof body.matchScore === 'number' ? body.matchScore : 100,
        reasonAr: typeof body.reasonAr === 'string' ? body.reasonAr : '',
        candidateBrandName:
          typeof body.candidateBrandName === 'string' ? body.candidateBrandName : '',
        candidateGenericName:
          typeof body.candidateGenericName === 'string' ? body.candidateGenericName : '',
        candidateStrength:
          typeof body.candidateStrength === 'string' ? body.candidateStrength : '',
        candidateDosageForm:
          typeof body.candidateDosageForm === 'string' ? body.candidateDosageForm : '',
        candidateAdministration:
          typeof body.candidateAdministration === 'string' ? body.candidateAdministration : '',
        candidateBarcode:
          typeof body.candidateBarcode === 'string' ? body.candidateBarcode : '',
        matchedDrugId: typeof body.matchedDrugId === 'string' ? body.matchedDrugId : null,
        matchedDrugName: typeof body.matchedDrugName === 'string' ? body.matchedDrugName : '',
        matchedDrugGeneric:
          typeof body.matchedDrugGeneric === 'string' ? body.matchedDrugGeneric : '',
        matchedDrugStrength:
          typeof body.matchedDrugStrength === 'string' ? body.matchedDrugStrength : '',
        matchedDrugForm: typeof body.matchedDrugForm === 'string' ? body.matchedDrugForm : '',
        matchedDrugBarcode:
          typeof body.matchedDrugBarcode === 'string' ? body.matchedDrugBarcode : '',
        differencesAr: Array.isArray(body.differencesAr)
          ? body.differencesAr.filter((x): x is string => typeof x === 'string')
          : [],
        similaritiesAr: Array.isArray(body.similaritiesAr)
          ? body.similaritiesAr.filter((x): x is string => typeof x === 'string')
          : [],
        resolutionNote: typeof body.resolutionNote === 'string' ? body.resolutionNote : undefined,
      });
      res.json({ item: created });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر تسجيل التعارض.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/drugs/conflict-audit/resolve', requireVerifiedFirebaseUser, (req: AuthedRequest, res: Response) => {
    const verifiedUid = req.verifiedUser!.uid;
    const body = (req.body || {}) as Record<string, unknown>;
    const id = typeof body.id === 'string' ? body.id : '';
    const auditStatus =
      body.auditStatus === 'confirmed_distinct' ||
      body.auditStatus === 'opened_existing' ||
      body.auditStatus === 'cancelled' ||
      body.auditStatus === 'resolved'
        ? body.auditStatus
        : 'resolved';
    const resolutionNote =
      typeof body.resolutionNote === 'string' ? body.resolutionNote : undefined;
    const updated = resolveServerConflictAudit(verifiedUid, id, auditStatus, resolutionNote);
    if (!updated) {
      res.status(404).json({ error: 'السجل غير موجود أو غير مملوك لهذا الحساب' });
      return;
    }
    res.json({ item: updated });
  });

  return app;
}

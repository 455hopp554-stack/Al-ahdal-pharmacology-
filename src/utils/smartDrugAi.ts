import { Type, type Schema } from '@google/genai';
import type { Category, ImageCategory } from '../types/pharmacology';
import {
  DRUG_FIELD_ARABIC_LABELS,
  type AiEnginePreference,
  type AiExecutionMeta,
  type AutoTranslationMeta,
  type BatchImportKind,
  type ConfidenceLevel,
  type DrugFieldCompletionSuggestion,
  type DrugProfileCompletionResponse,
  type ExternalSourceRef,
  type ExtractedCategoryNode,
  type FetchedProductImageCandidate,
  type FieldOrigin,
  type FieldProvenance,
  type FreeAiRouterSnapshot,
  type FreeProviderId,
  type GenericInternationalBrand,
  type GenericPriceReference,
  type GenericRecommendedAlternative,
  type GenericReferenceDiscrepancy,
  type GenericResearchFormulation,
  type GenericSourceAuditEntry,
  type ImportedDrugCandidate,
  type RoutingStrategy,
  type SfdaPriceLookupResult,
  type SingleProviderTestResult,
  type SmartAnalysisStage,
  type SmartBatchImportAnalysisResult,
  type SmartCapturedImage,
  type SmartCategorySuggestion,
  type SmartDraftIngredient,
  type SmartDraftInteraction,
  type SmartDrugDraft,
  type SmartRecognitionMode,
} from '../types/smartEntry';
import type { ParsedGS1Data } from './gs1Parser';
import {
  resolveSuggestedCategoryMatch,
  serializeCategoriesForAi,
} from './smartCategoryMatcher';
import { lookupSfdaPriceByBarcodeOrDrug, sfdaResultToMeta } from './sfdaPriceTracker';
import {
  buildEnglishSectionsFromFda,
  ClientGeminiError,
  type ClientOpenFdaMatch,
  createBrowserUuid,
  extractGeminiErrorDetails,
  fetchDailyMedMediaClient,
  fetchPubMedReferencesClient,
  fetchRxNormAndMedlinePlusClient,
  fetchWikimediaDrugImagesClient,
  getClientGeminiStatusSnapshot,
  inferSourceType,
  isClientGeminiConfigured,
  normalizeUsanTerm,
  queryOpenFdaAllLabels,
  queryOpenFdaByBarcode,
  queryOpenFdaByIngredients,
  queryOpenFdaByName,
  queryOpenFdaNdcDirectory,
  queryRxNormComprehensive,
  runGeminiGroundedSearch,
  runGeminiTextJson,
  runGeminiVisionJson,
  sanitizeEnglishIdentityField,
  sanitizeHttpUrl,
  testClientGeminiConnection,
  updateClientGeminiRoutingSettings,
} from './clientGeminiAi';
import { autoTranslateDrugFieldsBatchClient } from './chatgptTranslatorClient';

export interface ServerPackagingExtraction {
  isDrugPackage: boolean;
  clarity: 'clear' | 'partial' | 'unclear';
  clarityIssue: string;
  confidence: ConfidenceLevel;
  confidenceScore: number;
  confidenceReason: string;
  brandName: string;
  genericName: string;
  activeIngredients: SmartDraftIngredient[];
  fullComposition?: string;
  excipients?: string;
  packSize?: string;
  strength: string;
  dosageForm: string;
  administration: string;
  manufacturer: string;
  marketingCompany?: string;
  countryOfOrigin: string;
  registrationNumber?: string;
  barcode: string;
  price: string;
  currency: string;
  packageNotes: string;
  leafletDosageHint?: string;
  leafletIndicationsHint?: string;
  leafletWarningsHint?: string;
  detectedImageCategories?: Array<{ index: number; category: ImageCategory }>;
  uncertainFields: string[];
}

export interface ServerClinicalEnrichment {
  clinicalOrigin?: 'external' | 'ai_suggested';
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
  interactions?: SmartDraftInteraction[];
  categorySuggestion?: SmartCategorySuggestion | null;
  suggestedAlternativesNote?: string;
  englishSections?: Record<string, string>;
  sources: ExternalSourceRef[];
  fieldsNeedingReview: string[];
  aiMeta?: AiExecutionMeta | null;
  translationMeta?: AutoTranslationMeta | null;
}

export interface ServerImageAnalysisResponse {
  status: 'ok' | 'unclear_image' | 'not_a_drug';
  packaging: ServerPackagingExtraction;
  clinical: ServerClinicalEnrichment | null;
  sfdaPriceMeta?: SfdaPriceLookupResult | null;
  suggestedImages?: FetchedProductImageCandidate[];
  aiProviderMeta?: AiExecutionMeta | null;
  visionProviderMeta?: AiExecutionMeta | null;
  translationMeta?: AutoTranslationMeta | null;
}

export interface ServerBarcodeAnalysisResponse {
  status: 'identified' | 'unknown_barcode';
  confidence: ConfidenceLevel;
  confidenceScore: number;
  confidenceReason: string;
  product: {
    brandName: string;
    genericName: string;
    activeIngredients: SmartDraftIngredient[];
    strength: string;
    dosageForm: string;
    packSize?: string;
    administration: string;
    manufacturer: string;
    countryOfOrigin: string;
    registrationNumber?: string;
    price?: string;
    currency?: string;
    barcode: string;
  } | null;
  clinical: ServerClinicalEnrichment | null;
  sfdaPriceMeta?: SfdaPriceLookupResult | null;
  suggestedImages?: FetchedProductImageCandidate[];
  aiProviderMeta?: AiExecutionMeta | null;
  translationMeta?: AutoTranslationMeta | null;
  sources: ExternalSourceRef[];
  fieldsNeedingReview: string[];
}

export type SmartImageAnalysisOutcome =
  | { kind: 'ok'; draft: SmartDrugDraft }
  | { kind: 'unclear'; message: string; isDrugPackage: boolean };

export type SmartBarcodeAnalysisOutcome =
  | { kind: 'identified'; draft: SmartDrugDraft }
  | { kind: 'unknown'; message: string; barcode: string };

export type SmartQuotaScope = 'daily_exhausted' | 'per_minute' | 'unknown';

export class SmartAiRequestError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly apiStatus: string;
  readonly retryAfterSeconds: number | null;
  readonly quotaScope: SmartQuotaScope;
  readonly quotaId: string;
  readonly quotaLimit: string;
  readonly technicalDetails: string;

  constructor(
    message: string,
    meta: {
      code?: string;
      httpStatus?: number;
      apiStatus?: string;
      retryAfterSeconds?: number | null;
      quotaScope?: SmartQuotaScope;
      quotaId?: string;
      quotaLimit?: string;
      technicalDetails?: string;
    } = {}
  ) {
    super(message);
    this.name = 'SmartAiRequestError';
    this.code = meta.code || 'AI_REQUEST_ERROR';
    this.httpStatus = meta.httpStatus ?? 500;
    this.apiStatus = meta.apiStatus || '';
    this.retryAfterSeconds = meta.retryAfterSeconds ?? null;
    this.quotaScope = meta.quotaScope || 'unknown';
    this.quotaId = meta.quotaId || '';
    this.quotaLimit = meta.quotaLimit || '';
    this.technicalDetails = meta.technicalDetails || message;
  }
}

function toSmartAiError(err: unknown, operation: string, signal?: AbortSignal): SmartAiRequestError {
  if (err instanceof DOMException && err.name === 'AbortError' && signal?.aborted) {
    throw err;
  }
  if (err instanceof SmartAiRequestError) {
    return err;
  }
  if (err instanceof ClientGeminiError) {
    return new SmartAiRequestError(err.message, {
      code: err.code,
      httpStatus: err.httpStatus,
      apiStatus: err.apiStatus,
      retryAfterSeconds: err.retryAfterSeconds,
      quotaScope: err.quotaScope,
      quotaId: err.quotaId,
      quotaLimit: err.quotaLimit,
      technicalDetails: err.technicalDetails,
    });
  }
  const details = extractGeminiErrorDetails(err, { operation });
  return new SmartAiRequestError(details.userMessageAr, {
    code: details.code,
    httpStatus: details.httpStatus,
    apiStatus: details.apiStatus,
    retryAfterSeconds: details.retryAfterSeconds,
    quotaScope: details.quotaScope,
    quotaId: details.quotaId,
    quotaLimit: details.quotaLimit,
    technicalDetails: details.technicalDetails,
  });
}

function createDraftId(): string {
  return createBrowserUuid();
}

export function buildImageFingerprint(blob: Blob, previewDataUrl = ''): string {
  const head = previewDataUrl.slice(0, 64);
  const tail = previewDataUrl.slice(-64);
  return `${blob.size}:${blob.type}:${head}:${tail}`;
}

export function deduplicateCapturedImages(
  existing: SmartCapturedImage[],
  additions: SmartCapturedImage[]
): SmartCapturedImage[] {
  const seen = new Set(
    existing.map((img) => buildImageFingerprint(img.blob, img.previewDataUrl || ''))
  );
  const result = [...existing];
  for (const img of additions) {
    const fp = buildImageFingerprint(img.blob, img.previewDataUrl || '');
    if (!seen.has(fp)) {
      seen.add(fp);
      result.push(img);
    }
  }
  return result;
}

export function buildClinicalMeta(
  origin: FieldOrigin,
  sources: ExternalSourceRef[],
  needsReview: boolean
): FieldProvenance {
  if (origin === 'external' && sources.length > 0) {
    const primary = sources[0];
    return {
      origin: 'external',
      sourceName: primary?.sourceName || 'مرجع دوائي خارجي',
      sourceUrl: primary?.url,
      sourceDate: primary?.publishedDate,
      needsReview,
    };
  }
  return {
    origin: 'ai_suggested',
    sourceName: 'مقترح بالذكاء الاصطناعي — يحتاج مراجعة الصيدلي',
    needsReview: true,
  };
}

function cleanText(val?: string | null): string {
  return typeof val === 'string' ? val.trim() : '';
}

function cleanBoundedText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function normCat(value: string): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeStrengthLite(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/ملغ|مجم/g, 'mg')
    .replace(/ميكروغرام|مكجم/g, 'mcg')
    .replace(/غرام|جم/g, 'g')
    .replace(/مل/g, 'ml');
}

function sanitizeEnglishIdentity(raw?: string | null, fallback = ''): string {
  return sanitizeEnglishIdentityField(raw, fallback);
}

export function buildSmartDraftFromImageResponse(
  response: ServerImageAnalysisResponse,
  images: SmartCapturedImage[],
  recognitionMode: SmartRecognitionMode,
  hintBarcode = '',
  existingCategories: Category[] = []
): SmartDrugDraft {
  const pkg = response.packaging;
  const clin = response.clinical;
  const externalSources = clin?.sources || [];
  const clinicalOrigin: FieldOrigin =
    clin?.clinicalOrigin === 'external' && externalSources.length > 0
      ? 'external'
      : 'ai_suggested';

  const reviewSet = new Set<string>([
    ...(pkg.uncertainFields || []),
    ...(clin?.fieldsNeedingReview || []),
  ]);
  const fieldSources: Record<string, FieldProvenance> = {};

  const markPackaging = (key: string, value: unknown) => {
    const hasValue = Array.isArray(value)
      ? value.length > 0
      : typeof value === 'string' && value.trim().length > 0;
    if (hasValue) {
      fieldSources[key] = {
        origin: 'packaging',
        sourceName: 'صورة عبوة الدواء',
        needsReview: reviewSet.has(key),
      };
    }
  };

  const markClinical = (key: string, value: unknown) => {
    const hasValue = Array.isArray(value)
      ? value.length > 0
      : typeof value === 'string' && value.trim().length > 0;
    if (hasValue && !fieldSources[key]) {
      const needsRev = clinicalOrigin === 'ai_suggested' || reviewSet.has(key);
      fieldSources[key] = buildClinicalMeta(clinicalOrigin, externalSources, needsRev);
      if (clinicalOrigin === 'ai_suggested') reviewSet.add(key);
    }
  };

  const cleanIngredients: SmartDraftIngredient[] = (pkg.activeIngredients || [])
    .filter((i) => i.name?.trim())
    .map((i) => ({
      name: i.name.trim(),
      strength: cleanText(i.strength),
      unit: cleanText(i.unit) || undefined,
      percentage: cleanText(i.percentage) || undefined,
    }));

  const detectedMap = new Map<number, ImageCategory>();
  for (const det of pkg.detectedImageCategories || []) {
    if (typeof det?.index === 'number' && det.category) {
      detectedMap.set(det.index, det.category);
    }
  }
  const enrichedImages = images.map((img, idx) => {
    const detected = detectedMap.get(idx);
    if (detected && (img.category === 'other' || img.category === 'carton')) {
      return { ...img, category: detected };
    }
    return img;
  });

  const finalBarcode = cleanText(pkg.barcode) || hintBarcode.trim();
  const finalBrand = sanitizeEnglishIdentity(pkg.brandName);
  const pkgGeneric = sanitizeEnglishIdentity(pkg.genericName);
  const finalGeneric = pkgGeneric || sanitizeEnglishIdentity(clin?.genericName);
  const finalFullComposition =
    cleanText(pkg.fullComposition) ||
    cleanIngredients
      .map((i) => [i.name, i.strength, i.unit, i.percentage].filter(Boolean).join(' '))
      .join(' + ');
  const pkgExcipients = cleanText(pkg.excipients);
  const finalExcipients = pkgExcipients || cleanText(clin?.excipients);
  const finalPackSize = cleanText(pkg.packSize);
  const finalDosageForm = cleanText(pkg.dosageForm);
  const finalStrength =
    cleanText(pkg.strength) ||
    cleanIngredients
      .map((i) => [i.strength, i.unit].filter(Boolean).join(' '))
      .filter(Boolean)
      .join(' / ');
  const finalAdmin = cleanText(pkg.administration) || cleanText(clin?.administration);
  const finalManufacturer = cleanText(pkg.manufacturer);
  const finalMarketingCompany = cleanText(pkg.marketingCompany);
  const finalCountry = cleanText(pkg.countryOfOrigin);
  const finalRegNumber = cleanText(pkg.registrationNumber);
  const finalPrice = cleanText(pkg.price);
  const finalCurrency = cleanText(pkg.currency);
  const finalPkgNotes = cleanText(pkg.packageNotes);

  markPackaging('brandName', finalBrand);
  if (pkgGeneric) markPackaging('genericName', pkgGeneric);
  else markClinical('genericName', clin?.genericName);
  markPackaging('ingredients', cleanIngredients);
  if (cleanText(pkg.fullComposition) || cleanIngredients.length > 0) {
    markPackaging('fullComposition', finalFullComposition);
  }
  if (pkgExcipients) markPackaging('excipients', pkgExcipients);
  else markClinical('excipients', clin?.excipients);
  markPackaging('packSize', finalPackSize);
  markPackaging('dosageForm', finalDosageForm);
  markPackaging('strength', finalStrength);
  if (cleanText(pkg.administration)) markPackaging('administration', pkg.administration);
  else markClinical('administration', clin?.administration);
  markPackaging('manufacturer', finalManufacturer);
  markPackaging('marketingCompany', finalMarketingCompany);
  markPackaging('countryOfOrigin', finalCountry);
  markPackaging('registrationNumber', finalRegNumber);
  markPackaging('barcode', finalBarcode);
  markPackaging('price', finalPrice);
  markPackaging('pharmacistNotes', finalPkgNotes);

  const dosage = cleanText(clin?.dosage) || cleanText(pkg.leafletDosageHint);
  const adultDose = cleanText(clin?.adultDose);
  const pediatricDose = cleanText(clin?.pediatricDose);
  const weightBasedDose = cleanText(clin?.weightBasedDose);
  const geriatricDose = cleanText(clin?.geriatricDose);
  const renalDose = cleanText(clin?.renalDose);
  const hepaticDose = cleanText(clin?.hepaticDose);
  const dosingFrequency = cleanText(clin?.dosingFrequency);
  const treatmentDuration = cleanText(clin?.treatmentDuration);
  const maxDose = cleanText(clin?.maxDose);
  const administrationInstructions = cleanText(clin?.administrationInstructions);
  const overdoseManagement = cleanText(clin?.overdoseManagement);

  if (cleanText(pkg.leafletDosageHint) && !cleanText(clin?.dosage)) {
    markPackaging('dosage', pkg.leafletDosageHint);
  } else {
    markClinical('dosage', dosage);
  }
  markClinical('adultDose', adultDose);
  markClinical('pediatricDose', pediatricDose);
  markClinical('weightBasedDose', weightBasedDose);
  markClinical('geriatricDose', geriatricDose);
  markClinical('renalDose', renalDose);
  markClinical('hepaticDose', hepaticDose);
  markClinical('dosingFrequency', dosingFrequency);
  markClinical('treatmentDuration', treatmentDuration);
  markClinical('maxDose', maxDose);
  markClinical('administrationInstructions', administrationInstructions);
  markClinical('overdoseManagement', overdoseManagement);

  const mechanismOfAction = cleanText(clin?.mechanismOfAction);
  const pharmacodynamics = cleanText(clin?.pharmacodynamics);
  const pharmacokinetics = cleanText(clin?.pharmacokinetics);
  const indications = cleanText(clin?.indications) || cleanText(pkg.leafletIndicationsHint);
  const contraindications = cleanText(clin?.contraindications);
  const warningsAndPrecautions =
    cleanText(clin?.warningsAndPrecautions) || cleanText(pkg.leafletWarningsHint);
  const sideEffects = cleanText(clin?.sideEffects);
  const adverseReactions = cleanText(clin?.adverseReactions);
  const pregnancy = cleanText(clin?.pregnancy);
  const lactation = cleanText(clin?.lactation);
  const pediatricUse = cleanText(clin?.pediatricUse);
  const geriatricUse = cleanText(clin?.geriatricUse);
  const renalImpairment = cleanText(clin?.renalImpairment);
  const hepaticImpairment = cleanText(clin?.hepaticImpairment);
  const overdose = cleanText(clin?.overdose);
  const monitoringParameters = cleanText(clin?.monitoringParameters);
  const interactions: SmartDraftInteraction[] = (clin?.interactions || []).filter(
    (x) => x.interactingSubstance?.trim() && (x.description?.trim() || x.effect?.trim())
  );

  markClinical('mechanismOfAction', mechanismOfAction);
  markClinical('pharmacodynamics', pharmacodynamics);
  markClinical('pharmacokinetics', pharmacokinetics);
  if (cleanText(pkg.leafletIndicationsHint) && !cleanText(clin?.indications)) {
    markPackaging('indications', pkg.leafletIndicationsHint);
  } else {
    markClinical('indications', indications);
  }
  markClinical('contraindications', contraindications);
  if (cleanText(pkg.leafletWarningsHint) && !cleanText(clin?.warningsAndPrecautions)) {
    markPackaging('warningsAndPrecautions', pkg.leafletWarningsHint);
  } else {
    markClinical('warningsAndPrecautions', warningsAndPrecautions);
  }
  markClinical('sideEffects', sideEffects);
  markClinical('adverseReactions', adverseReactions);
  markClinical('pregnancy', pregnancy);
  markClinical('lactation', lactation);
  markClinical('pediatricUse', pediatricUse);
  markClinical('geriatricUse', geriatricUse);
  markClinical('renalImpairment', renalImpairment);
  markClinical('hepaticImpairment', hepaticImpairment);
  markClinical('overdose', overdose);
  markClinical('monitoringParameters', monitoringParameters);
  markClinical('interactions', interactions);

  const categorySuggestion = resolveSuggestedCategoryMatch(
    existingCategories,
    clin?.categorySuggestion || null,
    {
      indications,
      mechanismOfAction,
      genericName: finalGeneric,
      ingredients: cleanIngredients.map((i) => i.name),
    }
  );
  if (categorySuggestion?.matchedCategoryId) {
    fieldSources.categoryId = {
      origin: 'ai_suggested',
      sourceName: 'مطابقة آلية مع تصنيفات الموسوعة',
      needsReview: true,
    };
  }

  if (!finalBrand) reviewSet.add('brandName');
  if (!finalGeneric) reviewSet.add('genericName');
  if (cleanIngredients.length === 0) reviewSet.add('ingredients');
  if (!dosage) reviewSet.add('dosage');
  if (!indications) reviewSet.add('indications');

  const rawPkgScore = Number(pkg.confidenceScore) || 0;
  const normalizedPkgScore =
    rawPkgScore > 0 && rawPkgScore <= 1
      ? Math.round(rawPkgScore * 100)
      : Math.max(0, Math.min(100, Math.round(rawPkgScore)));

  const sfdaMeta = response.sfdaPriceMeta ? sfdaResultToMeta(response.sfdaPriceMeta) : null;
  if (sfdaMeta?.officialPrice && !finalPrice && sfdaMeta.status === 'official_found') {
    fieldSources.price = {
      origin: 'external',
      sourceName: sfdaMeta.sourceName,
      sourceUrl: sfdaMeta.sourceUrl,
      sourceDate: sfdaMeta.updatedAt,
      needsReview: false,
    };
  }
  const effectivePrice =
    finalPrice || (sfdaMeta?.status === 'official_found' ? sfdaMeta.officialPrice || '' : '');
  const effectiveCurrency = finalCurrency || (effectivePrice ? sfdaMeta?.currency || 'SAR' : '');
  const effectiveRegNumber = finalRegNumber || cleanText(sfdaMeta?.registrationNumber);

  return {
    id: createDraftId(),
    recognitionMode,
    confidence: pkg.confidence || 'medium',
    confidenceScore: normalizedPkgScore,
    confidenceReason: cleanText(pkg.confidenceReason),
    brandName: finalBrand,
    genericName: finalGeneric,
    ingredients: cleanIngredients,
    fullComposition: finalFullComposition,
    excipients: finalExcipients,
    packSize: finalPackSize,
    dosageForm: finalDosageForm,
    strength: finalStrength,
    dosage,
    adultDose,
    pediatricDose,
    weightBasedDose,
    geriatricDose,
    renalDose,
    hepaticDose,
    dosingFrequency,
    treatmentDuration,
    maxDose,
    administration: finalAdmin,
    administrationInstructions,
    overdoseManagement,
    mechanismOfAction,
    pharmacodynamics,
    pharmacokinetics,
    indications,
    contraindications,
    warningsAndPrecautions,
    sideEffects,
    adverseReactions,
    pregnancy,
    lactation,
    pediatricUse,
    geriatricUse,
    renalImpairment,
    hepaticImpairment,
    overdose,
    monitoringParameters,
    interactions,
    manufacturer: finalManufacturer,
    marketingCompany: finalMarketingCompany,
    countryOfOrigin: finalCountry,
    registrationNumber: effectiveRegNumber,
    price: effectivePrice,
    currency: effectiveCurrency,
    pharmacistNotes: finalPkgNotes,
    barcode: finalBarcode,
    categorySuggestion,
    suggestedAlternativesNote: cleanText(clin?.suggestedAlternativesNote),
    images: enrichedImages,
    fieldSources,
    fieldsNeedingReview: Array.from(reviewSet),
    externalSources,
    englishSections: clin?.englishSections || {},
    sfdaPriceMeta: sfdaMeta,
    suggestedProductImages: response.suggestedImages || [],
    aiMeta: response.aiProviderMeta || clin?.aiMeta || response.visionProviderMeta || null,
    translationMeta: response.translationMeta || clin?.translationMeta || null,
    createdAt: new Date().toISOString(),
  };
}

export function buildSmartDraftFromBarcodeResponse(
  response: ServerBarcodeAnalysisResponse,
  rawBarcode: string,
  existingCategories: Category[] = []
): SmartDrugDraft {
  const product = response.product;
  const clin = response.clinical;
  const externalSources = response.sources || clin?.sources || [];
  const clinicalOrigin: FieldOrigin =
    externalSources.length > 0 ? 'external' : 'ai_suggested';

  const reviewSet = new Set<string>([
    ...(response.fieldsNeedingReview || []),
    ...(clin?.fieldsNeedingReview || []),
  ]);
  const fieldSources: Record<string, FieldProvenance> = {};

  const markClinical = (key: string, value: unknown) => {
    const hasValue = Array.isArray(value)
      ? value.length > 0
      : typeof value === 'string' && value.trim().length > 0;
    if (hasValue) {
      fieldSources[key] = buildClinicalMeta(
        clinicalOrigin,
        externalSources,
        clinicalOrigin === 'ai_suggested' || reviewSet.has(key)
      );
      if (clinicalOrigin === 'ai_suggested') reviewSet.add(key);
    }
  };

  const finalBarcode = product?.barcode?.trim() || rawBarcode.trim();
  fieldSources.barcode = {
    origin: 'packaging',
    sourceName: 'ماسح الباركود',
    needsReview: false,
  };

  const cleanIngredients = (product?.activeIngredients || [])
    .filter((i) => i.name?.trim())
    .map((i) => ({
      name: i.name.trim(),
      strength: cleanText(i.strength),
      unit: cleanText(i.unit) || undefined,
      percentage: cleanText(i.percentage) || undefined,
    }));

  const brandName = sanitizeEnglishIdentity(product?.brandName);
  const genericName =
    sanitizeEnglishIdentity(product?.genericName) || sanitizeEnglishIdentity(clin?.genericName);
  const dosageForm = cleanText(product?.dosageForm);
  const strength = cleanText(product?.strength);
  const administration = cleanText(product?.administration) || cleanText(clin?.administration);
  const manufacturer = cleanText(product?.manufacturer);
  const countryOfOrigin = cleanText(product?.countryOfOrigin);
  const fullComposition = cleanIngredients
    .map((i) => [i.name, i.strength, i.unit, i.percentage].filter(Boolean).join(' '))
    .join(' + ');

  const mechanismOfAction = cleanText(clin?.mechanismOfAction);
  const indications = cleanText(clin?.indications);
  const contraindications = cleanText(clin?.contraindications);
  const sideEffects = cleanText(clin?.sideEffects);
  const dosage = cleanText(clin?.dosage);
  const adultDose = cleanText(clin?.adultDose);
  const pediatricDose = cleanText(clin?.pediatricDose);
  const weightBasedDose = cleanText(clin?.weightBasedDose);
  const geriatricDose = cleanText(clin?.geriatricDose);
  const renalDose = cleanText(clin?.renalDose);
  const hepaticDose = cleanText(clin?.hepaticDose);
  const dosingFrequency = cleanText(clin?.dosingFrequency);
  const treatmentDuration = cleanText(clin?.treatmentDuration);
  const maxDose = cleanText(clin?.maxDose);
  const administrationInstructions = cleanText(clin?.administrationInstructions);
  const overdoseManagement = cleanText(clin?.overdoseManagement);
  const pharmacodynamics = cleanText(clin?.pharmacodynamics);
  const pharmacokinetics = cleanText(clin?.pharmacokinetics);
  const warningsAndPrecautions = cleanText(clin?.warningsAndPrecautions);
  const adverseReactions = cleanText(clin?.adverseReactions);
  const pregnancy = cleanText(clin?.pregnancy);
  const lactation = cleanText(clin?.lactation);
  const pediatricUse = cleanText(clin?.pediatricUse);
  const geriatricUse = cleanText(clin?.geriatricUse);
  const renalImpairment = cleanText(clin?.renalImpairment);
  const hepaticImpairment = cleanText(clin?.hepaticImpairment);
  const overdose = cleanText(clin?.overdose);
  const monitoringParameters = cleanText(clin?.monitoringParameters);
  const excipients = cleanText(clin?.excipients);

  const interactions = (clin?.interactions || []).filter(
    (x) => x.interactingSubstance?.trim() && (x.description?.trim() || x.effect?.trim())
  );

  markClinical('brandName', brandName);
  markClinical('genericName', genericName);
  markClinical('ingredients', cleanIngredients);
  markClinical('fullComposition', fullComposition);
  markClinical('excipients', excipients);
  markClinical('dosageForm', dosageForm);
  markClinical('strength', strength);
  markClinical('administration', administration);
  markClinical('administrationInstructions', administrationInstructions);
  markClinical('manufacturer', manufacturer);
  markClinical('countryOfOrigin', countryOfOrigin);
  markClinical('mechanismOfAction', mechanismOfAction);
  markClinical('pharmacodynamics', pharmacodynamics);
  markClinical('pharmacokinetics', pharmacokinetics);
  markClinical('indications', indications);
  markClinical('contraindications', contraindications);
  markClinical('warningsAndPrecautions', warningsAndPrecautions);
  markClinical('sideEffects', sideEffects);
  markClinical('adverseReactions', adverseReactions);
  markClinical('dosage', dosage);
  markClinical('adultDose', adultDose);
  markClinical('pediatricDose', pediatricDose);
  markClinical('weightBasedDose', weightBasedDose);
  markClinical('geriatricDose', geriatricDose);
  markClinical('renalDose', renalDose);
  markClinical('hepaticDose', hepaticDose);
  markClinical('dosingFrequency', dosingFrequency);
  markClinical('treatmentDuration', treatmentDuration);
  markClinical('maxDose', maxDose);
  markClinical('overdoseManagement', overdoseManagement);
  markClinical('pregnancy', pregnancy);
  markClinical('lactation', lactation);
  markClinical('pediatricUse', pediatricUse);
  markClinical('geriatricUse', geriatricUse);
  markClinical('renalImpairment', renalImpairment);
  markClinical('hepaticImpairment', hepaticImpairment);
  markClinical('overdose', overdose);
  markClinical('monitoringParameters', monitoringParameters);
  markClinical('interactions', interactions);

  const categorySuggestion = resolveSuggestedCategoryMatch(
    existingCategories,
    clin?.categorySuggestion || null,
    {
      indications,
      mechanismOfAction,
      genericName,
      ingredients: cleanIngredients.map((i) => i.name),
    }
  );

  const rawBarcodeScore = Number(response.confidenceScore) || 0;
  const normalizedBarcodeScore =
    rawBarcodeScore > 0 && rawBarcodeScore <= 1
      ? Math.round(rawBarcodeScore * 100)
      : Math.max(0, Math.min(100, Math.round(rawBarcodeScore)));

  const sfdaMeta = response.sfdaPriceMeta ? sfdaResultToMeta(response.sfdaPriceMeta) : null;
  const barcodePrice =
    cleanText(product?.price) ||
    (sfdaMeta?.status === 'official_found' ? sfdaMeta.officialPrice || '' : '');
  const barcodeCurrency =
    cleanText(product?.currency) || (barcodePrice ? sfdaMeta?.currency || 'SAR' : '');
  const barcodeRegNumber =
    cleanText(product?.registrationNumber) || cleanText(sfdaMeta?.registrationNumber);
  if (barcodePrice && sfdaMeta?.status === 'official_found') {
    fieldSources.price = {
      origin: 'external',
      sourceName: sfdaMeta.sourceName,
      sourceUrl: sfdaMeta.sourceUrl,
      sourceDate: sfdaMeta.updatedAt,
      needsReview: false,
    };
  }

  return {
    id: createDraftId(),
    recognitionMode: 'barcode',
    confidence: response.confidence || 'medium',
    confidenceScore: normalizedBarcodeScore,
    confidenceReason: cleanText(response.confidenceReason),
    brandName,
    genericName,
    ingredients: cleanIngredients,
    fullComposition,
    excipients,
    packSize: cleanText(product?.packSize),
    dosageForm,
    strength,
    dosage,
    adultDose,
    pediatricDose,
    weightBasedDose,
    geriatricDose,
    renalDose,
    hepaticDose,
    dosingFrequency,
    treatmentDuration,
    maxDose,
    administration,
    administrationInstructions,
    overdoseManagement,
    mechanismOfAction,
    pharmacodynamics,
    pharmacokinetics,
    indications,
    contraindications,
    warningsAndPrecautions,
    sideEffects,
    adverseReactions,
    pregnancy,
    lactation,
    pediatricUse,
    geriatricUse,
    renalImpairment,
    hepaticImpairment,
    overdose,
    monitoringParameters,
    interactions,
    manufacturer,
    marketingCompany: '',
    countryOfOrigin,
    registrationNumber: barcodeRegNumber,
    price: barcodePrice,
    currency: barcodeCurrency,
    pharmacistNotes: '',
    barcode: finalBarcode,
    categorySuggestion,
    suggestedAlternativesNote: cleanText(clin?.suggestedAlternativesNote),
    images: [],
    fieldSources,
    fieldsNeedingReview: Array.from(reviewSet),
    externalSources,
    englishSections: clin?.englishSections || {},
    sfdaPriceMeta: sfdaMeta,
    suggestedProductImages: response.suggestedImages || [],
    aiMeta: response.aiProviderMeta || clin?.aiMeta || null,
    translationMeta: response.translationMeta || clin?.translationMeta || null,
    createdAt: new Date().toISOString(),
  };
}

const MAX_RAW_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

const SUPPORTED_EXT_RE = /\.(jpe?g|png|webp|heic|heif|bmp|gif)$/i;
const SUPPORTED_MIME_SET = new Set([
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/bmp',
  'image/gif',
]);

export interface LoadedImageAsset {
  blob: Blob;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  previewDataUrl: string;
  width: number;
  height: number;
}

function readBlobAsArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(reader.result);
      } else {
        reject(new Error('تعذر قراءة بيانات ملف الصورة.'));
      }
    };
    reader.onerror = () => reject(new Error('فشلت قراءة ملف الصورة من ذاكرة الجهاز.'));
    reader.readAsArrayBuffer(blob);
  });
}

function sniffImageMimeFromMagic(bytes: Uint8Array): string | null {
  if (bytes.length < 4) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
    return 'image/png';
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif';
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) return 'image/bmp';
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    return 'image/heic';
  }
  return null;
}

function arrayBufferToDataUrl(buffer: ArrayBuffer, mimeType: string): Promise<string> {
  const safeBlob = new Blob([buffer], { type: mimeType });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة'));
    reader.readAsDataURL(safeBlob);
  });
}

function dataUrlToBlob(dataUrl: string, fallbackMime: string): Blob {
  const parts = dataUrl.split(',');
  const mimeMatch = parts[0]?.match(/data:([^;]+);base64/i);
  const mime = mimeMatch?.[1] || fallbackMime;
  const binary = atob(parts[1] || '');
  const len = binary.length;
  const arr = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    arr[i] = binary.charCodeAt(i);
  }
  return new Blob([arr], { type: mime });
}

export async function readAndValidateImageBlob(
  fileOrBlob: Blob,
  fileName = ''
): Promise<LoadedImageAsset> {
  if (!fileOrBlob || fileOrBlob.size === 0) {
    throw new Error('ملف الصورة المختار فارغ أو تالف.');
  }
  if (fileOrBlob.size > MAX_RAW_FILE_BYTES) {
    throw new Error('حجم الصورة كبير جداً (الحد الأقصى 20 ميجابايت). يرجى اختيار صورة أصغر.');
  }

  const buffer = await readBlobAsArrayBuffer(fileOrBlob);
  const headerBytes = new Uint8Array(buffer.slice(0, 16));
  const magicMime = sniffImageMimeFromMagic(headerBytes);
  const rawType = (fileOrBlob.type || '').trim().toLowerCase().split(';')[0];

  const isKnownMime = rawType.startsWith('image/') || SUPPORTED_MIME_SET.has(rawType);
  const isKnownExt = SUPPORTED_EXT_RE.test(fileName);

  if (!magicMime && !isKnownMime && !isKnownExt) {
    throw new Error(
      `الملف "${fileName || 'المختار'}" ليس صورة مدعومة. الصيغ المدعومة: JPG وPNG وWEBP.`
    );
  }

  const effectiveMime =
    magicMime ||
    (rawType === 'image/jpg' || rawType === 'image/pjpeg' ? 'image/jpeg' : rawType) ||
    'image/jpeg';

  const originalDataUrl = await arrayBufferToDataUrl(buffer, effectiveMime);
  if (!originalDataUrl.startsWith('data:image/')) {
    throw new Error('تعذر ترميز الصورة المختارة للقراءة.');
  }

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    const fallbackMime =
      effectiveMime === 'image/png' || effectiveMime === 'image/webp'
        ? effectiveMime
        : 'image/jpeg';
    return {
      blob: new Blob([buffer], { type: fallbackMime }),
      mimeType: fallbackMime,
      previewDataUrl: originalDataUrl,
      width: 0,
      height: 0,
    };
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () =>
      reject(
        new Error(
          effectiveMime === 'image/heic' || effectiveMime === 'image/heif'
            ? 'صيغة HEIC من الهاتف غير مدعومة في هذا المتصفح. يرجى اختيار صورة JPG أو PNG أو التصوير بكاميرا التطبيق.'
            : 'تعذر فتح ملف الصورة. تأكد أن الملف صورة صالحة بصيغة JPG أو PNG أو WEBP.'
        )
      );
    el.src = originalDataUrl;
  });

  const srcWidth = img.naturalWidth || img.width || 0;
  const srcHeight = img.naturalHeight || img.height || 0;
  if (srcWidth === 0 || srcHeight === 0) {
    throw new Error('أبعاد الصورة غير صالحة أو الملف تالف.');
  }

  const maxDim = 1400;
  const needsResize = Math.max(srcWidth, srcHeight) > maxDim;
  const isNativeWebMime =
    effectiveMime === 'image/jpeg' || effectiveMime === 'image/png' || effectiveMime === 'image/webp';
  const isSmallEnough = fileOrBlob.size <= 700 * 1024;

  if (!needsResize && isNativeWebMime && isSmallEnough) {
    const finalMime = effectiveMime as 'image/jpeg' | 'image/png' | 'image/webp';
    return {
      blob: new Blob([buffer], { type: finalMime }),
      mimeType: finalMime,
      previewDataUrl: originalDataUrl,
      width: srcWidth,
      height: srcHeight,
    };
  }

  const scale = Math.min(1, maxDim / Math.max(srcWidth, srcHeight));
  const width = Math.max(1, Math.round(srcWidth * scale));
  const height = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const fallbackMime =
      effectiveMime === 'image/png' || effectiveMime === 'image/webp'
        ? (effectiveMime as 'image/png' | 'image/webp')
        : 'image/jpeg';
    return {
      blob: new Blob([buffer], { type: fallbackMime }),
      mimeType: fallbackMime,
      previewDataUrl: originalDataUrl,
      width: srcWidth,
      height: srcHeight,
    };
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let normalizedDataUrl = canvas.toDataURL('image/jpeg', 0.84);
  let normalizedBlob = dataUrlToBlob(normalizedDataUrl, 'image/jpeg');

  if (normalizedBlob.size > 1.2 * 1024 * 1024) {
    normalizedDataUrl = canvas.toDataURL('image/jpeg', 0.74);
    normalizedBlob = dataUrlToBlob(normalizedDataUrl, 'image/jpeg');
  }

  return {
    blob: normalizedBlob,
    mimeType: 'image/jpeg',
    previewDataUrl: normalizedDataUrl,
    width,
    height,
  };
}

export async function prepareImageForAi(
  img: Pick<SmartCapturedImage, 'blob' | 'mimeType' | 'previewDataUrl'>
): Promise<{ mimeType: string; dataBase64: string }> {
  if (img.previewDataUrl && img.previewDataUrl.startsWith('data:image/')) {
    const commaIdx = img.previewDataUrl.indexOf(',');
    const mimeMatch = img.previewDataUrl.slice(0, commaIdx).match(/data:([^;]+);base64/i);
    const mime = mimeMatch?.[1] || img.mimeType || 'image/jpeg';
    if (
      (mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp') &&
      commaIdx >= 0 &&
      img.previewDataUrl.length < 7 * 1024 * 1024
    ) {
      return {
        mimeType: mime,
        dataBase64: img.previewDataUrl.slice(commaIdx + 1),
      };
    }
  }

  const normalized = await readAndValidateImageBlob(img.blob);
  const commaIdx = normalized.previewDataUrl.indexOf(',');
  return {
    mimeType: normalized.mimeType,
    dataBase64:
      commaIdx >= 0 ? normalized.previewDataUrl.slice(commaIdx + 1) : normalized.previewDataUrl,
  };
}

// ---------- Browser-Direct Clinical Enrichment Helper ----------

const PACKAGING_SCHEMA: Schema = {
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
};

async function enrichClinicalDataDirect(
  drugNameQuery: string,
  activeIngredients: SmartDraftIngredient[],
  fdaMatch: ClientOpenFdaMatch | null,
  options?: {
    categories?: Category[];
    leafletContext?: string;
    dosageFormHint?: string;
    medlineSource?: ExternalSourceRef | null;
    medlineSummary?: string;
    pubmedSources?: ExternalSourceRef[];
    signal?: AbortSignal;
  }
): Promise<ServerClinicalEnrichment> {
  const englishSections = buildEnglishSectionsFromFda(fdaMatch);

  let medlineData = {
    source: options?.medlineSource ?? null,
    summary: options?.medlineSummary ?? '',
  };
  let pubmedRefs: ExternalSourceRef[] = options?.pubmedSources ?? [];
  if (!medlineData.source && !medlineData.summary && pubmedRefs.length === 0) {
    const primaryQuery = drugNameQuery || fdaMatch?.genericName || activeIngredients[0]?.name || '';
    const [mRes, pRes] = await Promise.allSettled([
      fetchRxNormAndMedlinePlusClient(primaryQuery),
      fetchPubMedReferencesClient(primaryQuery),
    ]);
    if (mRes.status === 'fulfilled') medlineData = mRes.value;
    if (pRes.status === 'fulfilled') pubmedRefs = pRes.value;
  }

  const serializedCats = options?.categories ? serializeCategoriesForAi(options.categories) : [];
  const categoriesContext =
    serializedCats.length > 0
      ? `EXISTING PHARMACOLOGY CATEGORIES IN USER DATABASE:\n${serializedCats
          .map(
            (c) =>
              `- id="${c.id}" | pathAr="${c.pathAr}" | pathEn="${c.pathEn}" | depth=${c.depth}`
          )
          .join('\n')}`
      : 'No existing categories in user database yet.';

  const fdaExcerpt = fdaMatch
    ? `
OFFICIAL FDA / DAILYMED DRUG LABEL DATA (${fdaMatch.url}, effective ${fdaMatch.effectiveDate || 'unknown'}):
- FDA Brand: ${fdaMatch.brandName}
- FDA Generic: ${fdaMatch.genericName}
- Dosage Form / Route: ${fdaMatch.dosageForm} / ${fdaMatch.route}
- Inactive Ingredients: ${fdaMatch.inactiveIngredientsRaw || 'Not listed'}
- Indications & Usage: ${fdaMatch.indicationsRaw}
- Dosage & Administration: ${fdaMatch.dosageRaw}
- Contraindications: ${fdaMatch.contraindicationsRaw}
- Warnings & Precautions: ${fdaMatch.warningsRaw}
- Adverse Reactions: ${fdaMatch.adverseRaw}
- Drug Interactions: ${fdaMatch.interactionsRaw}
- Mechanism / Clinical Pharmacology: ${fdaMatch.mechanismRaw}
- Pharmacodynamics: ${fdaMatch.pharmacodynamicsRaw}
- Pharmacokinetics: ${fdaMatch.pharmacokineticsRaw}
- Pregnancy: ${fdaMatch.pregnancyRaw}
- Lactation: ${fdaMatch.lactationRaw}
- Pediatric Use: ${fdaMatch.pediatricUseRaw}
- Geriatric Use: ${fdaMatch.geriatricUseRaw}
- Specific Populations (Renal/Hepatic): ${fdaMatch.specificPopulationsRaw}
- Overdosage: ${fdaMatch.overdosageRaw}
`.trim()
    : 'No exact FDA label match was returned; use established pharmacology references and clearly flag unverified fields in fieldsNeedingReview.';

  const medlineContext = medlineData.summary
    ? `NIH MEDLINEPLUS PATIENT & CLINICAL SUMMARY (${medlineData.source?.url || ''}):\n${medlineData.summary}`
    : '';

  const ingList = activeIngredients
    .map((i) => `${i.name}${i.strength ? ` ${i.strength}${i.unit ? ` ${i.unit}` : ''}` : ''}`)
    .join(' + ');

  const prompt = `
You are a senior clinical pharmacology reference assistant helping a pharmacist complete an accurate drug record in Arabic.

TARGET MEDICATION:
- Identified Name Query: ${drugNameQuery || fdaMatch?.genericName || 'Unknown'}
- Active Ingredients from Packaging: ${ingList || fdaMatch?.activeIngredients.map((a) => a.name).join(' + ') || 'Unknown'}
- Dosage Form Hint: ${options?.dosageFormHint || fdaMatch?.dosageForm || 'Unknown'}
${options?.leafletContext ? `- Package/Leaflet Context: ${options.leafletContext}` : ''}

${fdaExcerpt}

${medlineContext}

${categoriesContext}

INSTRUCTIONS & PHARMACIST SAFETY RULES:
1. STRICT ENGLISH-ONLY SCIENTIFIC NAME: "genericName" MUST BE STRICTLY IN ENGLISH ONLY (e.g. "Amoxicillin" or "Paracetamol / Caffeine"). NEVER include Arabic words in "genericName".
2. Base clinical facts primarily on the FDA/DailyMed and MedlinePlus data above when provided.
3. NEVER invent exact dosage numbers or clinical claims if uncertain — leave blank "" or mark the key in "fieldsNeedingReview".
4. Write clinical explanations in clear, accurate Arabic medical terminology, keeping exact numeric doses/units intact and preserving key scientific terms in parentheses where helpful.
5. CATEGORY MATCHING:
   - First inspect EXISTING PHARMACOLOGY CATEGORIES above. If one fits cleanly (prefer deepest matching subcategory), set "matchedCategoryId" to its exact id and "matchedCategoryPath" to its pathAr.
   - If NO existing category fits cleanly, set "matchedCategoryId": null and propose a clean 2-to-3 level hierarchy.
6. INTERACTIONS: Extract key clinically significant drug interactions with "interactingSubstance", "severity" ("major"|"moderate"|"minor"|"info"), "mechanism", "effect", "recommendation", and concise Arabic "description".

Output ONLY a single valid JSON object (no markdown fences):
{
  "genericName": "STRICT ENGLISH ONLY canonical generic name",
  "excipients": "Arabic inactive ingredients list ONLY if present, else empty",
  "dosage": "Arabic concise general dosage summary",
  "adultDose": "Arabic adult dose",
  "pediatricDose": "Arabic pediatric dose or not recommended / empty",
  "weightBasedDose": "Arabic mg/kg dosing if applicable, else empty",
  "geriatricDose": "Arabic geriatric dosing adjustment",
  "renalDose": "Arabic renal impairment dosing adjustment",
  "hepaticDose": "Arabic hepatic impairment dosing adjustment",
  "dosingFrequency": "Arabic dosing schedule/frequency",
  "treatmentDuration": "Arabic typical duration",
  "maxDose": "Arabic maximum daily dose",
  "administration": "Arabic route of administration",
  "administrationInstructions": "Arabic administration notes",
  "overdoseManagement": "Arabic overdose symptoms and management",
  "mechanismOfAction": "Arabic mechanism of action",
  "pharmacodynamics": "Arabic pharmacodynamic effects",
  "pharmacokinetics": "Arabic ADME summary",
  "indications": "Arabic approved indications",
  "contraindications": "Arabic contraindications",
  "warningsAndPrecautions": "Arabic key warnings and precautions",
  "sideEffects": "Arabic common side effects",
  "adverseReactions": "Arabic serious adverse reactions",
  "pregnancy": "Arabic pregnancy guidance",
  "lactation": "Arabic breastfeeding/lactation guidance",
  "pediatricUse": "Arabic pediatric use notes",
  "geriatricUse": "Arabic geriatric use notes",
  "renalImpairment": "Arabic use in renal impairment",
  "hepaticImpairment": "Arabic use in hepatic impairment",
  "overdose": "Arabic toxicity/overdose presentation",
  "monitoringParameters": "Arabic lab/clinical monitoring parameters",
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
  "suggestedAlternativesNote": "Arabic note mentioning standard therapeutic/same-class alternatives",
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
    categorySuggestion?: SmartCategorySuggestion | null;
    suggestedAlternativesNote?: string;
    fieldsNeedingReview?: string[];
  };

  let parsed: ParsedClinicalPayload | null = null;
  let aiMeta: AiExecutionMeta | null = null;

  const res = await runGeminiTextJson<ParsedClinicalPayload>({
    systemPrompt:
      'You are a senior clinical pharmacology reference assistant. Output strictly valid JSON matching the requested schema without fabricating clinical facts.',
    userPrompt: prompt,
    timeoutMs: 38_000,
    signal: options?.signal,
    operationName: 'enrichClinicalDataDirect',
  });
  parsed = res.data;
  aiMeta = res.meta;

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
  const interactions: SmartDraftInteraction[] = (parsed?.interactions || [])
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
          ? (i.severity as SmartDraftInteraction['severity'])
          : 'moderate',
        description,
        mechanism: mechanism || undefined,
        effect: effect || undefined,
        recommendation: recommendation || undefined,
        sourceName: primarySrc?.sourceName || 'تقدير ذكي بانتظار المراجعة',
        sourceUrl: primarySrc?.url || '',
      };
    });

  const fallbackVal = (aiText: string | undefined, rawFda: string | undefined) =>
    aiText?.trim() || (rawFda ? rawFda.slice(0, 650).trim() : '');

  const reviewSet = new Set<string>(parsed?.fieldsNeedingReview || []);
  const resolvedMechanism = fallbackVal(parsed?.mechanismOfAction, fdaMatch?.mechanismRaw);
  const resolvedIndications = fallbackVal(parsed?.indications, fdaMatch?.indicationsRaw);
  const resolvedContraindications = fallbackVal(
    parsed?.contraindications,
    fdaMatch?.contraindicationsRaw
  );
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

  const catSug: SmartCategorySuggestion | null = parsed?.categorySuggestion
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

  const trBatch = await autoTranslateDrugFieldsBatchClient({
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

// ---------- 1. Image Analysis ----------

export async function analyzeDrugImagesWithAi(
  images: SmartCapturedImage[],
  mode: SmartRecognitionMode,
  options?: {
    hintBarcode?: string;
    includeClinicalLookup?: boolean;
    categories?: Category[];
    enginePreference?: AiEnginePreference;
    preferredModelId?: string | 'auto';
    signal?: AbortSignal;
    onStageChange?: (stage: SmartAnalysisStage) => void;
    onRateLimitWait?: (seconds: number) => void;
  }
): Promise<SmartImageAnalysisOutcome> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new SmartAiRequestError(
      'أنت غير متصل بالإنترنت حالياً. تم الاحتفاظ بالصور المختارة؛ يمكنك إعادة المحاولة عند عودة الاتصال أو المتابعة بالإدخال اليدوي.',
      { code: 'OFFLINE', httpStatus: 0 }
    );
  }

  options?.onStageChange?.('analyzing');

  try {
    const encodedImages = await Promise.all(
      images.map(async (img) => {
        const prepared = await prepareImageForAi(img);
        return {
          mimeType: prepared.mimeType,
          dataBase64: prepared.dataBase64,
        };
      })
    );

    const hintBarcode = (options?.hintBarcode || '').trim().slice(0, 128);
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
4. COMBINATION DRUGS CRITICAL RULE: If the product contains 2 or more active ingredients (e.g., Amoxicillin 875 mg + Clavulanic Acid 125 mg), extract EVERY active ingredient as a separate item in "activeIngredients" with "name", "strength", "unit", and "percentage". Also summarize the full formula in "fullComposition".
5. Extract "excipients" (inactive ingredients) and "packSize" if printed.
6. Extract "marketingCompany" and "registrationNumber" if printed separately from "manufacturer".
7. If an internal patient leaflet or detailed back carton is among the photos, capture readable printed dosage hints in "leafletDosageHint", indications in "leafletIndicationsHint", and warnings in "leafletWarningsHint".
8. For each input image index (0..N-1), classify its angle in "detectedImageCategories" using: "carton_front", "carton_back", "side_right", "side_left", "blister", "tablet", "bottle", "leaflet", "barcode_image", or "other".
9. Put readable storage instructions or additional package notes in "packageNotes", and partially obscured fields in "uncertainFields".
10. LANGUAGE & IDENTITY RULE: Keep "brandName" and "genericName" strictly in their original ENGLISH/Latin spelling (NEVER translate them to Arabic). Translate "dosageForm", "packSize", "administration", "countryOfOrigin", "excipients", "fullComposition", and "packageNotes" into clear Arabic.

Output ONLY a valid JSON object matching the schema.
`.trim();

    const visionRes = await runGeminiVisionJson<ServerPackagingExtraction>({
      images: encodedImages,
      systemPrompt:
        'You are a pharmaceutical packaging & leaflet OCR specialist. Return ONLY strict valid JSON without fabricating unreadable text.',
      userPrompt: visionPrompt,
      responseSchema: PACKAGING_SCHEMA,
      timeoutMs: 55_000,
      signal: options?.signal,
      operationName: 'analyzeDrugImagesWithAi:visionOCR',
    });

    const packaging = visionRes.data;
    const rawConfidenceScore = Number(packaging.confidenceScore);
    if (Number.isFinite(rawConfidenceScore)) {
      packaging.confidenceScore =
        rawConfidenceScore > 0 && rawConfidenceScore <= 1
          ? Math.round(rawConfidenceScore * 100)
          : Math.max(0, Math.min(100, Math.round(rawConfidenceScore)));
    } else {
      packaging.confidenceScore = 0;
    }

    options?.onStageChange?.('extracting');

    if (!packaging.isDrugPackage || packaging.clarity === 'unclear') {
      return {
        kind: 'unclear',
        isDrugPackage: Boolean(packaging.isDrugPackage),
        message:
          packaging.clarityIssue?.trim() ||
          'الصورة غير واضحة أو لا تُظهر عبوة دواء مقروءة. يرجى اختيار صورة أوضح في إضاءة جيدة.',
      };
    }

    let clinical: ServerClinicalEnrichment | null = null;
    let sfdaPriceMeta: SfdaPriceLookupResult | null = null;
    let suggestedImages: FetchedProductImageCandidate[] = [];
    const shouldLookupClinical = options?.includeClinicalLookup !== false;
    const searchDrugName =
      packaging.genericName?.trim() ||
      (packaging.activeIngredients || []).map((i) => i.name).filter(Boolean).join(' ') ||
      packaging.brandName?.trim() ||
      '';

    if (shouldLookupClinical && (searchDrugName || packaging.barcode || hintBarcode)) {
      const nameCandidates = Array.from(
        new Set(
          [
            packaging.genericName?.trim() || '',
            packaging.activeIngredients?.[0]?.name?.trim() || '',
            packaging.brandName?.trim() || '',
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
            ...nameCandidates.map((cand) => queryOpenFdaByName(cand, packaging.dosageForm)),
          ]).then((list) => list.find(Boolean) || null),
          lookupSfdaPriceByBarcodeOrDrug({
            barcode: packaging.barcode || hintBarcode,
            brandName: packaging.brandName,
            genericName: packaging.genericName || packaging.activeIngredients?.[0]?.name || '',
            strength: packaging.strength,
            dosageForm: packaging.dosageForm,
            manufacturer: packaging.manufacturer,
            signal: options?.signal,
          }),
          fetchDailyMedMediaClient(searchDrugName || packaging.brandName, { maxImages: 4 }),
          fetchRxNormAndMedlinePlusClient(searchDrugName),
          fetchPubMedReferencesClient(searchDrugName),
        ]);

      const fdaMatch = fdaSettled.status === 'fulfilled' ? fdaSettled.value : null;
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

      try {
        clinical = await enrichClinicalDataDirect(
          searchDrugName,
          packaging.activeIngredients || [],
          fdaMatch,
          {
            categories: options?.categories,
            leafletContext,
            dosageFormHint: packaging.dosageForm,
            medlineSource: medlineSettled.status === 'fulfilled' ? medlineSettled.value.source : null,
            medlineSummary: medlineSettled.status === 'fulfilled' ? medlineSettled.value.summary : '',
            pubmedSources: pubmedSettled.status === 'fulfilled' ? pubmedSettled.value : [],
            signal: options?.signal,
          }
        );
        if (sfdaPriceMeta?.sources?.length) {
          const seenSrc = new Set(clinical.sources.map((s) => s.url));
          for (const s of sfdaPriceMeta.sources) {
            if (s.url && !seenSrc.has(s.url)) clinical.sources.push(s);
          }
        }
      } catch (clinErr) {
        if (clinErr instanceof DOMException && clinErr.name === 'AbortError' && options?.signal?.aborted) {
          throw clinErr;
        }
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

    packaging.brandName = sanitizeEnglishIdentityField(packaging.brandName, packaging.brandName);
    packaging.genericName = sanitizeEnglishIdentityField(
      packaging.genericName || clinical?.genericName || '',
      clinical?.genericName || ''
    );
    const pkgTrBatch = await autoTranslateDrugFieldsBatchClient({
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
    if (pkgTrBatch.translated.administration)
      packaging.administration = pkgTrBatch.translated.administration;
    if (pkgTrBatch.translated.countryOfOrigin)
      packaging.countryOfOrigin = pkgTrBatch.translated.countryOfOrigin;
    if (pkgTrBatch.translated.excipients) packaging.excipients = pkgTrBatch.translated.excipients;
    if (pkgTrBatch.translated.fullComposition)
      packaging.fullComposition = pkgTrBatch.translated.fullComposition;
    if (pkgTrBatch.translated.packageNotes)
      packaging.packageNotes = pkgTrBatch.translated.packageNotes;

    const response: ServerImageAnalysisResponse = {
      status: 'ok',
      packaging,
      clinical,
      sfdaPriceMeta,
      suggestedImages,
      aiProviderMeta: clinical?.aiMeta || visionRes.meta,
      visionProviderMeta: visionRes.meta,
      translationMeta: clinical?.translationMeta || pkgTrBatch.meta,
    };

    const draft = buildSmartDraftFromImageResponse(
      response,
      images,
      mode,
      options?.hintBarcode || '',
      options?.categories || []
    );

    options?.onStageChange?.('completed');

    return { kind: 'ok', draft };
  } catch (err) {
    throw toSmartAiError(err, 'analyzeDrugImagesWithAi', options?.signal);
  }
}

// ---------- 2. Barcode Analysis ----------

export async function analyzeBarcodeWithAi(
  rawBarcode: string,
  parsedGS1?: ParsedGS1Data,
  options?: {
    categories?: Category[];
    enginePreference?: AiEnginePreference;
    preferredModelId?: string | 'auto';
    signal?: AbortSignal;
    onRateLimitWait?: (seconds: number) => void;
  }
): Promise<SmartBarcodeAnalysisOutcome> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new SmartAiRequestError(
      'أنت غير متصل بالإنترنت حالياً. يمكنك البحث عن الباركود لاحقاً أو المتابعة بالإدخال اليدوي.',
      { code: 'OFFLINE', httpStatus: 0 }
    );
  }

  const primaryCode = parsedGS1?.primaryCode || rawBarcode.trim();
  const ean13 = parsedGS1?.ean13Equivalent || '';
  if (!primaryCode) {
    throw new SmartAiRequestError('رقم الباركود مطلوب لإجراء البحث.', {
      code: 'MISSING_BARCODE',
      httpStatus: 400,
    });
  }

  try {
    const [fdaPrimaryRes, fdaEanRes, sfdaRes] = await Promise.allSettled([
      queryOpenFdaByBarcode(primaryCode),
      ean13 && ean13 !== primaryCode ? queryOpenFdaByBarcode(ean13) : Promise.resolve(null),
      lookupSfdaPriceByBarcodeOrDrug({
        barcode: primaryCode,
        signal: options?.signal,
      }),
    ]);

    const fdaMatch =
      (fdaPrimaryRes.status === 'fulfilled' ? fdaPrimaryRes.value : null) ||
      (fdaEanRes.status === 'fulfilled' ? fdaEanRes.value : null);
    const sfdaPriceMeta = sfdaRes.status === 'fulfilled' ? sfdaRes.value : null;

    if (fdaMatch) {
      const nameQ = fdaMatch.genericName || fdaMatch.brandName;
      const [clinSettled, dmSettled] = await Promise.allSettled([
        enrichClinicalDataDirect(nameQ, fdaMatch.activeIngredients, fdaMatch, {
          categories: options?.categories,
          dosageFormHint: fdaMatch.dosageForm,
          signal: options?.signal,
        }),
        fetchDailyMedMediaClient(fdaMatch.setId || nameQ, {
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
      const prodTr = await autoTranslateDrugFieldsBatchClient({
        fields: {
          dosageForm: fdaMatch.dosageForm || sfdaPriceMeta?.product?.dosageForm || '',
          administration: clinical?.administration || fdaMatch.route || '',
          countryOfOrigin: sfdaPriceMeta?.product?.countryOfOrigin || '',
        },
        protectedTerms: [engBrand, engGeneric],
        shortMetadataKeys: ['dosageForm', 'administration', 'countryOfOrigin'],
      });

      const response: ServerBarcodeAnalysisResponse = {
        status: 'identified',
        confidence: 'high',
        confidenceScore: 95,
        confidenceReason: 'تم التعرف على الباركود مباشرة من قاعدة بيانات FDA / DailyMed الرسمية.',
        product: {
          brandName: engBrand,
          genericName: engGeneric,
          activeIngredients: fdaMatch.activeIngredients,
          strength: sfdaPriceMeta?.product?.strength || '',
          dosageForm:
            prodTr.translated.dosageForm ||
            fdaMatch.dosageForm ||
            sfdaPriceMeta?.product?.dosageForm ||
            '',
          administration:
            prodTr.translated.administration || clinical?.administration || fdaMatch.route,
          manufacturer: fdaMatch.manufacturer || sfdaPriceMeta?.product?.manufacturer || '',
          countryOfOrigin:
            prodTr.translated.countryOfOrigin || sfdaPriceMeta?.product?.countryOfOrigin || '',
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

      return {
        kind: 'identified',
        draft: buildSmartDraftFromBarcodeResponse(
          response,
          primaryCode,
          options?.categories || []
        ),
      };
    }

    if (
      sfdaPriceMeta?.product &&
      (sfdaPriceMeta.product.brandName || sfdaPriceMeta.product.genericName)
    ) {
      const p = sfdaPriceMeta.product;
      const drugQuery = p.genericName || p.activeIngredients?.[0]?.name || p.brandName;
      const [clinFda, dmSettled] = await Promise.allSettled([
        drugQuery ? queryOpenFdaByName(drugQuery, p.dosageForm) : Promise.resolve(null),
        drugQuery
          ? fetchDailyMedMediaClient(drugQuery, { maxImages: 4 })
          : Promise.resolve({ images: [] as FetchedProductImageCandidate[] }),
      ]);
      const fdaByName = clinFda.status === 'fulfilled' ? clinFda.value : null;
      const clinical = drugQuery
        ? await enrichClinicalDataDirect(drugQuery, p.activeIngredients || [], fdaByName, {
            categories: options?.categories,
            dosageFormHint: p.dosageForm,
            signal: options?.signal,
          }).catch(() => null)
        : null;
      const suggestedImages = dmSettled.status === 'fulfilled' ? dmSettled.value.images : [];
      const engBrand = sanitizeEnglishIdentityField(p.brandName, p.brandName);
      const engGeneric = sanitizeEnglishIdentityField(
        p.genericName || clinical?.genericName || '',
        clinical?.genericName || ''
      );
      const prodTr = await autoTranslateDrugFieldsBatchClient({
        fields: {
          dosageForm: p.dosageForm,
          packSize: p.packSize,
          administration: clinical?.administration || '',
          countryOfOrigin: p.countryOfOrigin,
        },
        protectedTerms: [engBrand, engGeneric],
        shortMetadataKeys: ['dosageForm', 'packSize', 'administration', 'countryOfOrigin'],
      });
      const response: ServerBarcodeAnalysisResponse = {
        status: 'identified',
        confidence: sfdaPriceMeta.officialPrice ? 'high' : 'medium',
        confidenceScore: sfdaPriceMeta.officialPrice ? 88 : 74,
        confidenceReason: sfdaPriceMeta.officialPrice
          ? 'تم التعرف على الباركود والسعر الرسمي من سجلات الهيئة العامة للغذاء والدواء السعودية (SFDA).'
          : 'تم التعرف المبدئي على المنتج عبر الباركود والبحث المرجعي.',
        product: {
          brandName: engBrand,
          genericName: engGeneric,
          activeIngredients: p.activeIngredients || [],
          strength: p.strength,
          dosageForm: prodTr.translated.dosageForm || p.dosageForm,
          packSize: prodTr.translated.packSize || p.packSize,
          administration:
            prodTr.translated.administration || clinical?.administration || '',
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

      return {
        kind: 'identified',
        draft: buildSmartDraftFromBarcodeResponse(
          response,
          primaryCode,
          options?.categories || []
        ),
      };
    }

    const barcodePrompt = `
You are a pharmaceutical barcode lookup assistant.
Check if the exact barcode / GTIN "${primaryCode}" ${ean13 && ean13 !== primaryCode ? `(or EAN-13 "${ean13}")` : ''} is documented in reliable pharmaceutical product databases, official medicine registries (SFDA, FDA, GS1, MHRA), or manufacturer listings.

STRICT VERIFICATION RULES:
1. NEVER guess a medication name from country prefix alone!
2. If you do NOT find an exact, verifiable match for this exact barcode digits, set "found": false and leave all product fields empty "".
3. Only populate "brandName", "genericName", "activeIngredients", "strength", "dosageForm", "manufacturer", "countryOfOrigin" if directly verified for this exact barcode.
4. Set "confidence": "high" ONLY when an authoritative or direct exact-GTIN match is verified; otherwise "medium" or "low".

Output ONLY a single JSON object (no markdown fences):
{
  "found": true,
  "confidence": "high|medium|low",
  "confidenceScore": 85,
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
      activeIngredients?: SmartDraftIngredient[];
      strength?: string;
      dosageForm?: string;
      administration?: string;
      manufacturer?: string;
      countryOfOrigin?: string;
      sourceUrls?: string[];
    };

    const grounded = await runGeminiGroundedSearch<BarcodeLookupParsed>({
      prompt: barcodePrompt,
      timeoutMs: 32_000,
      signal: options?.signal,
      operationName: 'analyzeBarcodeWithAi:groundedLookup',
      sectionLabel: 'تطابق الباركود والمنتج',
    });

    const parsed = grounded.data;
    if (!parsed?.found || (!parsed.brandName?.trim() && !parsed.genericName?.trim())) {
      return {
        kind: 'unknown',
        barcode: primaryCode,
        message:
          parsed?.confidenceReason?.trim() ||
          'لم يتم العثور على سجل موثوق يطابق هذا الباركود بدقة. يُنصح بالانتقال إلى التعرف بصورة العبوة.',
      };
    }

    const drugQuery =
      parsed.genericName?.trim() ||
      parsed.activeIngredients?.[0]?.name?.trim() ||
      parsed.brandName?.trim() ||
      '';

    const [clinFdaSettled, sfdaByProductSettled, dmSettled] = await Promise.allSettled([
      drugQuery ? queryOpenFdaByName(drugQuery, parsed.dosageForm || '') : Promise.resolve(null),
      !sfdaPriceMeta?.officialPrice && drugQuery
        ? lookupSfdaPriceByBarcodeOrDrug({
            barcode: primaryCode,
            brandName: parsed.brandName || '',
            genericName: parsed.genericName || drugQuery,
            strength: parsed.strength || '',
            dosageForm: parsed.dosageForm || '',
            manufacturer: parsed.manufacturer || '',
            signal: options?.signal,
          })
        : Promise.resolve(sfdaPriceMeta),
      drugQuery
        ? fetchDailyMedMediaClient(drugQuery, { maxImages: 4 })
        : Promise.resolve({ images: [] as FetchedProductImageCandidate[] }),
    ]);

    const clinicalFda = clinFdaSettled.status === 'fulfilled' ? clinFdaSettled.value : null;
    const finalSfdaMeta =
      sfdaByProductSettled.status === 'fulfilled' && sfdaByProductSettled.value
        ? sfdaByProductSettled.value
        : sfdaPriceMeta;
    const suggestedImages = dmSettled.status === 'fulfilled' ? dmSettled.value.images : [];

    let clinical: ServerClinicalEnrichment | null = null;
    if (drugQuery) {
      clinical = await enrichClinicalDataDirect(
        drugQuery,
        parsed.activeIngredients || [],
        clinicalFda,
        {
          categories: options?.categories,
          dosageFormHint: parsed.dosageForm || '',
          signal: options?.signal,
        }
      ).catch(() => null);
    }

    const combinedSources: ExternalSourceRef[] = [];
    const seenUrls = new Set<string>();
    for (const s of [
      ...grounded.groundingSources,
      ...(clinical?.sources || []),
      ...(finalSfdaMeta?.sources || []),
    ]) {
      if (s.url && !seenUrls.has(s.url)) {
        seenUrls.add(s.url);
        combinedSources.push(s);
      }
    }

    const engBrandAi = sanitizeEnglishIdentityField(parsed.brandName, parsed.brandName || '');
    const engGenericAi = sanitizeEnglishIdentityField(
      parsed.genericName?.trim() || clinical?.genericName || '',
      clinical?.genericName || ''
    );
    const aiBarcodeTr = await autoTranslateDrugFieldsBatchClient({
      fields: {
        dosageForm: parsed.dosageForm?.trim() || '',
        administration: parsed.administration?.trim() || clinical?.administration || '',
        countryOfOrigin: parsed.countryOfOrigin?.trim() || '',
      },
      protectedTerms: [engBrandAi, engGenericAi],
      shortMetadataKeys: ['dosageForm', 'administration', 'countryOfOrigin'],
    });

    const response: ServerBarcodeAnalysisResponse = {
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
        administration:
          aiBarcodeTr.translated.administration ||
          parsed.administration?.trim() ||
          clinical?.administration ||
          '',
        manufacturer: parsed.manufacturer?.trim() || '',
        countryOfOrigin:
          aiBarcodeTr.translated.countryOfOrigin || parsed.countryOfOrigin?.trim() || '',
        registrationNumber: finalSfdaMeta?.registrationNumber || '',
        price: finalSfdaMeta?.officialPrice || '',
        currency: finalSfdaMeta?.currency || 'SAR',
        barcode: primaryCode,
      },
      clinical,
      sfdaPriceMeta: finalSfdaMeta,
      suggestedImages,
      aiProviderMeta: clinical?.aiMeta || grounded.meta,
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

    return {
      kind: 'identified',
      draft: buildSmartDraftFromBarcodeResponse(
        response,
        primaryCode,
        options?.categories || []
      ),
    };
  } catch (err) {
    throw toSmartAiError(err, 'analyzeBarcodeWithAi', options?.signal);
  }
}

// ---------- 3. Retry Missing Fields ----------

export async function retryMissingFieldsWithAi(
  draft: SmartDrugDraft,
  missingFields: string[],
  options?: {
    categories?: Category[];
    enginePreference?: AiEnginePreference;
    preferredModelId?: string | 'auto';
    signal?: AbortSignal;
  }
): Promise<SmartDrugDraft> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new SmartAiRequestError('أنت غير متصل بالإنترنت حالياً.', {
      code: 'OFFLINE',
      httpStatus: 0,
    });
  }

  try {
    const query =
      draft.genericName?.trim() ||
      draft.ingredients?.[0]?.name?.trim() ||
      draft.brandName?.trim() ||
      '';

    const [fdaSettled, sfdaSettled] = await Promise.allSettled([
      draft.barcode
        ? queryOpenFdaByBarcode(draft.barcode).then((m) =>
            m || (query ? queryOpenFdaByName(query, draft.dosageForm) : null)
          )
        : query
          ? queryOpenFdaByName(query, draft.dosageForm)
          : Promise.resolve(null),
      lookupSfdaPriceByBarcodeOrDrug({
        barcode: draft.barcode,
        brandName: draft.brandName,
        genericName: draft.genericName,
        strength: draft.strength,
        dosageForm: draft.dosageForm,
        manufacturer: draft.manufacturer,
        signal: options?.signal,
      }),
    ]);

    const fdaMatch = fdaSettled.status === 'fulfilled' ? fdaSettled.value : null;
    const sfdaPriceMeta = sfdaSettled.status === 'fulfilled' ? sfdaSettled.value : null;
    const targetMissing = missingFields.filter((f) => f && f !== 'images' && f !== 'barcode');

    let clinical: ServerClinicalEnrichment | null = null;
    let extraMeta: {
      brandName?: string;
      manufacturer?: string;
      countryOfOrigin?: string;
      packSize?: string;
      registrationNumber?: string;
    } = {};

    if (query || fdaMatch) {
      clinical = await enrichClinicalDataDirect(
        query || fdaMatch?.genericName || '',
        draft.ingredients || [],
        fdaMatch,
        {
          categories: options?.categories,
          dosageFormHint: draft.dosageForm,
          signal: options?.signal,
        }
      );
      if (targetMissing.some((k) => ['brandName', 'manufacturer', 'countryOfOrigin', 'packSize', 'registrationNumber'].includes(k))) {
        extraMeta = {
          brandName: fdaMatch?.brandName || sfdaPriceMeta?.product?.brandName || '',
          manufacturer: fdaMatch?.manufacturer || sfdaPriceMeta?.product?.manufacturer || '',
          countryOfOrigin: sfdaPriceMeta?.product?.countryOfOrigin || '',
          packSize: sfdaPriceMeta?.product?.packSize || '',
          registrationNumber: sfdaPriceMeta?.registrationNumber || '',
        };
      }
    }

    const next = {
      ...draft,
      fieldSources: { ...draft.fieldSources },
      externalSources: [...draft.externalSources],
      englishSections: { ...(draft.englishSections || {}) },
    };
    const externalSources = [
      ...(clinical?.sources || []),
      ...(sfdaPriceMeta?.sources || []),
    ];
    const origin: FieldOrigin =
      clinical?.clinicalOrigin === 'external' || externalSources.length > 0
        ? 'external'
        : 'ai_suggested';

    const fillIfEmpty = (key: keyof SmartDrugDraft, incoming: string | undefined) => {
      const val =
        key === 'brandName' || key === 'genericName'
          ? sanitizeEnglishIdentity(incoming)
          : cleanText(incoming);
      if (!val) return;
      const current = next[key];
      if (typeof current === 'string' && !current.trim()) {
        (next as Record<string, unknown>)[key] = val;
        next.fieldSources[String(key)] = buildClinicalMeta(
          origin,
          externalSources,
          origin === 'ai_suggested'
        );
      }
    };

    fillIfEmpty('brandName', extraMeta.brandName);
    fillIfEmpty('genericName', clinical?.genericName);
    fillIfEmpty('manufacturer', extraMeta.manufacturer);
    fillIfEmpty('countryOfOrigin', extraMeta.countryOfOrigin);
    fillIfEmpty('packSize', extraMeta.packSize);
    fillIfEmpty('registrationNumber', extraMeta.registrationNumber);

    if (clinical) {
      const stringFields: Array<keyof ServerClinicalEnrichment & keyof SmartDrugDraft> = [
        'excipients',
        'dosage',
        'adultDose',
        'pediatricDose',
        'weightBasedDose',
        'geriatricDose',
        'renalDose',
        'hepaticDose',
        'dosingFrequency',
        'treatmentDuration',
        'maxDose',
        'administration',
        'administrationInstructions',
        'overdoseManagement',
        'mechanismOfAction',
        'pharmacodynamics',
        'pharmacokinetics',
        'indications',
        'contraindications',
        'warningsAndPrecautions',
        'sideEffects',
        'adverseReactions',
        'pregnancy',
        'lactation',
        'pediatricUse',
        'geriatricUse',
        'renalImpairment',
        'hepaticImpairment',
        'overdose',
        'monitoringParameters',
      ];
      for (const k of stringFields) {
        fillIfEmpty(k, clinical[k] as string | undefined);
      }
      if (
        next.interactions.length === 0 &&
        Array.isArray(clinical.interactions) &&
        clinical.interactions.length > 0
      ) {
        next.interactions = clinical.interactions;
        next.fieldSources.interactions = buildClinicalMeta(
          origin,
          externalSources,
          origin === 'ai_suggested'
        );
      }
      if (
        !next.categorySuggestion?.matchedCategoryId &&
        clinical.categorySuggestion &&
        options?.categories
      ) {
        next.categorySuggestion = resolveSuggestedCategoryMatch(
          options.categories,
          clinical.categorySuggestion,
          {
            indications: next.indications,
            mechanismOfAction: next.mechanismOfAction,
            genericName: next.genericName,
            ingredients: next.ingredients.map((i) => i.name),
          }
        );
      }
      if (clinical.englishSections) {
        next.englishSections = { ...clinical.englishSections, ...next.englishSections };
      }
      if (clinical.aiMeta) {
        next.aiMeta = clinical.aiMeta;
      }
      if (clinical.translationMeta) {
        next.translationMeta = clinical.translationMeta;
      }
    }

    if (sfdaPriceMeta) {
      const sfdaMeta = sfdaResultToMeta(sfdaPriceMeta);
      next.sfdaPriceMeta = sfdaMeta;
      if (!next.price.trim() && sfdaMeta.status === 'official_found' && sfdaMeta.officialPrice) {
        next.price = sfdaMeta.officialPrice;
        next.currency = sfdaMeta.currency || 'SAR';
        next.fieldSources.price = {
          origin: 'external',
          sourceName: sfdaMeta.sourceName,
          sourceUrl: sfdaMeta.sourceUrl,
          sourceDate: sfdaMeta.updatedAt,
          needsReview: false,
        };
      }
    }

    const seenUrls = new Set(next.externalSources.map((s) => s.url));
    for (const s of externalSources) {
      if (s.url && !seenUrls.has(s.url)) {
        seenUrls.add(s.url);
        next.externalSources.push(s);
      }
    }

    return next;
  } catch (err) {
    throw toSmartAiError(err, 'retryMissingFieldsWithAi', options?.signal);
  }
}

// ---------- 4. Product Images Lookup (DailyMed + Wikimedia) ----------

export async function downloadProductImageCandidate(
  candidate: FetchedProductImageCandidate
): Promise<SmartCapturedImage | null> {
  try {
    const res = await fetch(candidate.proxyUrl || candidate.url);
    if (!res.ok) return null;
    const rawBlob = await res.blob();
    if (!rawBlob || rawBlob.size === 0) return null;
    const asset = await readAndValidateImageBlob(rawBlob, `${candidate.title || 'product'}.jpg`);
    return {
      id: candidate.id || createDraftId(),
      category: candidate.category || 'carton_front',
      caption: `${candidate.title || 'صورة الدواء'} (${candidate.sourceName})`.slice(0, 120),
      blob: asset.blob,
      mimeType: asset.mimeType,
      previewDataUrl: asset.previewDataUrl,
      fingerprint: buildImageFingerprint(asset.blob, asset.previewDataUrl),
    };
  } catch {
    return null;
  }
}

export async function fetchAutoProductImages(params: {
  brandName?: string;
  genericName?: string;
  strength?: string;
  dosageForm?: string;
  manufacturer?: string;
  barcode?: string;
  candidates?: FetchedProductImageCandidate[];
  limit?: number;
}): Promise<{
  candidates: FetchedProductImageCandidate[];
  captured: SmartCapturedImage[];
}> {
  let candidates = params.candidates || [];
  if (candidates.length === 0) {
    const query = (params.brandName || params.genericName || '').trim();
    const generic = (params.genericName || '').trim();
    const [dmBrand, dmGen, wikiImgs] = await Promise.allSettled([
      query ? fetchDailyMedMediaClient(query, { maxImages: 4 }) : Promise.resolve({ images: [] }),
      generic && generic !== query
        ? fetchDailyMedMediaClient(generic, { maxImages: 3 })
        : Promise.resolve({ images: [] }),
      query ? fetchWikimediaDrugImagesClient(`${query} ${params.strength || ''}`.trim()) : Promise.resolve([]),
    ]);
    const merged: FetchedProductImageCandidate[] = [];
    const seen = new Set<string>();
    const add = (list: FetchedProductImageCandidate[]) => {
      for (const c of list) {
        if (!c?.url || seen.has(c.url)) continue;
        seen.add(c.url);
        merged.push(c);
      }
    };
    if (dmBrand.status === 'fulfilled') add(dmBrand.value.images);
    if (dmGen.status === 'fulfilled') add(dmGen.value.images);
    if (wikiImgs.status === 'fulfilled') add(wikiImgs.value);
    candidates = merged.slice(0, 6);
  }

  const maxDownload = Math.max(1, Math.min(4, params.limit ?? 3));
  const downloaded = await Promise.all(
    candidates.slice(0, maxDownload).map((c) => downloadProductImageCandidate(c))
  );
  const captured = downloaded.filter((x): x is SmartCapturedImage => Boolean(x));
  return { candidates, captured };
}

// ---------- 5. Gemini Client Status / Connection Test ----------

export async function fetchFreeAiProvidersStatus(): Promise<FreeAiRouterSnapshot> {
  return getClientGeminiStatusSnapshot();
}

export async function updateFreeAiRoutingSettings(opts: {
  routingStrategy?: RoutingStrategy;
  preferredProvider?: FreeProviderId | 'auto';
  preferredModelId?: string | 'auto';
  defaultEnginePreference?: AiEnginePreference;
}): Promise<FreeAiRouterSnapshot> {
  return updateClientGeminiRoutingSettings(opts);
}

export async function testSingleAiProvider(
  _providerId: FreeProviderId
): Promise<SingleProviderTestResult> {
  return testClientGeminiConnection();
}

// ---------- 6. Comprehensive Generic Drug Research ----------

export interface ServerGenericResearchResponse {
  status: 'ok';
  queriedGenericName: string;
  canonicalEnglishName: string;
  normalizedVariants: string[];
  brandName: string;
  genericName: string;
  activeIngredients: SmartDraftIngredient[];
  fullComposition: string;
  excipients: string;
  strength: string;
  dosageForm: string;
  packSize: string;
  administration: string;
  dosage: string;
  adultDose: string;
  pediatricDose: string;
  weightBasedDose: string;
  geriatricDose: string;
  renalDose: string;
  hepaticDose: string;
  dosingFrequency: string;
  treatmentDuration: string;
  maxDose: string;
  administrationInstructions: string;
  overdoseManagement: string;
  mechanismOfAction: string;
  pharmacodynamics: string;
  pharmacokinetics: string;
  indications: string;
  contraindications: string;
  warningsAndPrecautions: string;
  sideEffects: string;
  adverseReactions: string;
  pregnancy: string;
  lactation: string;
  pediatricUse: string;
  geriatricUse: string;
  renalImpairment: string;
  hepaticImpairment: string;
  overdose: string;
  monitoringParameters: string;
  interactions: SmartDraftInteraction[];
  foodInteractions: string;
  manufacturer: string;
  marketingCompany: string;
  countryOfOrigin: string;
  registrationNumber: string;
  price: string;
  currency: string;
  pharmacistNotes: string;
  categorySuggestion: SmartCategorySuggestion | null;
  suggestedAlternativesNote: string;
  formulations: GenericResearchFormulation[];
  internationalBrands: GenericInternationalBrand[];
  discrepancies: GenericReferenceDiscrepancy[];
  sourceAudit: GenericSourceAuditEntry[];
  priceReferences: GenericPriceReference[];
  recommendedAlternatives: GenericRecommendedAlternative[];
  confirmedFields: string[];
  fieldsNeedingReview: string[];
  externalSources: ExternalSourceRef[];
  englishSections?: Record<string, string>;
  sfdaPriceMeta?: SfdaPriceLookupResult | null;
  suggestedImages?: FetchedProductImageCandidate[];
  aiProviderMeta?: AiExecutionMeta | null;
  translationMeta?: AutoTranslationMeta | null;
  confidence: ConfidenceLevel;
  confidenceScore: number;
  confidenceReason: string;
  researchedAt: string;
}

export function buildSmartDraftFromGenericResearch(
  response: ServerGenericResearchResponse,
  existingCategories: Category[] = []
): SmartDrugDraft {
  const externalSources = response.externalSources || [];
  const confirmedSet = new Set<string>(response.confirmedFields || []);
  const reviewSet = new Set<string>(response.fieldsNeedingReview || []);
  const hasExternalBacking = externalSources.length > 0;
  const fieldSources: Record<string, FieldProvenance> = {};

  const markField = (key: string, value: unknown) => {
    const hasVal = Array.isArray(value)
      ? value.length > 0
      : typeof value === 'string' && value.trim().length > 0;
    if (!hasVal) return;
    const isConfirmed = hasExternalBacking && confirmedSet.has(key) && !reviewSet.has(key);
    const origin: FieldOrigin = hasExternalBacking ? 'external' : 'ai_suggested';
    const needsReview = !isConfirmed || reviewSet.has(key);
    fieldSources[key] = buildClinicalMeta(origin, externalSources, needsReview);
  };

  const cleanIngredients: SmartDraftIngredient[] = (response.activeIngredients || [])
    .filter((i) => i.name?.trim())
    .map((i) => ({
      name: i.name.trim(),
      strength: cleanText(i.strength),
      unit: cleanText(i.unit) || undefined,
      percentage: cleanText(i.percentage) || undefined,
    }));

  const brandName = sanitizeEnglishIdentity(response.brandName);
  const genericName = sanitizeEnglishIdentity(
    response.genericName,
    sanitizeEnglishIdentity(response.canonicalEnglishName, response.queriedGenericName)
  );
  const fullComposition = cleanText(response.fullComposition);
  const excipients = cleanText(response.excipients);
  const strength = cleanText(response.strength);
  const dosageForm = cleanText(response.dosageForm);
  const packSize = cleanText(response.packSize);
  const administration = cleanText(response.administration);
  const dosage = cleanText(response.dosage);
  const adultDose = cleanText(response.adultDose);
  const pediatricDose = cleanText(response.pediatricDose);
  const weightBasedDose = cleanText(response.weightBasedDose);
  const geriatricDose = cleanText(response.geriatricDose);
  const renalDose = cleanText(response.renalDose);
  const hepaticDose = cleanText(response.hepaticDose);
  const dosingFrequency = cleanText(response.dosingFrequency);
  const treatmentDuration = cleanText(response.treatmentDuration);
  const maxDose = cleanText(response.maxDose);
  const administrationInstructions = cleanText(response.administrationInstructions);
  const overdoseManagement = cleanText(response.overdoseManagement);
  const mechanismOfAction = cleanText(response.mechanismOfAction);
  const pharmacodynamics = cleanText(response.pharmacodynamics);
  const pharmacokinetics = cleanText(response.pharmacokinetics);
  const indications = cleanText(response.indications);
  const contraindications = cleanText(response.contraindications);
  const warningsAndPrecautions = cleanText(response.warningsAndPrecautions);
  const sideEffects = cleanText(response.sideEffects);
  const adverseReactions = cleanText(response.adverseReactions);
  const pregnancy = cleanText(response.pregnancy);
  const lactation = cleanText(response.lactation);
  const pediatricUse = cleanText(response.pediatricUse);
  const geriatricUse = cleanText(response.geriatricUse);
  const renalImpairment = cleanText(response.renalImpairment);
  const hepaticImpairment = cleanText(response.hepaticImpairment);
  const overdose = cleanText(response.overdose);
  const monitoringParameters = cleanText(response.monitoringParameters);
  const interactions: SmartDraftInteraction[] = (response.interactions || []).filter(
    (x) => x.interactingSubstance?.trim() && (x.description?.trim() || x.effect?.trim())
  );
  const manufacturer = cleanText(response.manufacturer);
  const marketingCompany = cleanText(response.marketingCompany);
  const countryOfOrigin = cleanText(response.countryOfOrigin);
  const registrationNumber = cleanText(response.registrationNumber);
  const sfdaMeta = response.sfdaPriceMeta ? sfdaResultToMeta(response.sfdaPriceMeta) : null;
  const price =
    cleanText(response.price) ||
    (sfdaMeta?.status === 'official_found' ? sfdaMeta.officialPrice || '' : '');
  const currency = cleanText(response.currency) || (price ? sfdaMeta?.currency || 'SAR' : '');
  const pharmacistNotes = cleanText(response.pharmacistNotes);

  markField('brandName', brandName);
  markField('genericName', genericName);
  markField('ingredients', cleanIngredients);
  markField('fullComposition', fullComposition);
  markField('excipients', excipients);
  markField('strength', strength);
  markField('dosageForm', dosageForm);
  markField('packSize', packSize);
  markField('administration', administration);
  markField('dosage', dosage);
  markField('adultDose', adultDose);
  markField('pediatricDose', pediatricDose);
  markField('weightBasedDose', weightBasedDose);
  markField('geriatricDose', geriatricDose);
  markField('renalDose', renalDose);
  markField('hepaticDose', hepaticDose);
  markField('dosingFrequency', dosingFrequency);
  markField('treatmentDuration', treatmentDuration);
  markField('maxDose', maxDose);
  markField('administrationInstructions', administrationInstructions);
  markField('overdoseManagement', overdoseManagement);
  markField('mechanismOfAction', mechanismOfAction);
  markField('pharmacodynamics', pharmacodynamics);
  markField('pharmacokinetics', pharmacokinetics);
  markField('indications', indications);
  markField('contraindications', contraindications);
  markField('warningsAndPrecautions', warningsAndPrecautions);
  markField('sideEffects', sideEffects);
  markField('adverseReactions', adverseReactions);
  markField('pregnancy', pregnancy);
  markField('lactation', lactation);
  markField('pediatricUse', pediatricUse);
  markField('geriatricUse', geriatricUse);
  markField('renalImpairment', renalImpairment);
  markField('hepaticImpairment', hepaticImpairment);
  markField('overdose', overdose);
  markField('monitoringParameters', monitoringParameters);
  markField('interactions', interactions);
  markField('manufacturer', manufacturer);
  markField('marketingCompany', marketingCompany);
  markField('countryOfOrigin', countryOfOrigin);
  markField('registrationNumber', registrationNumber);
  markField('pharmacistNotes', pharmacistNotes);

  if (sfdaMeta?.status === 'official_found' && sfdaMeta.officialPrice) {
    fieldSources.price = {
      origin: 'external',
      sourceName: sfdaMeta.sourceName,
      sourceUrl: sfdaMeta.sourceUrl,
      sourceDate: sfdaMeta.updatedAt,
      needsReview: true,
    };
  } else if (price) {
    markField('price', price);
  }

  const categorySuggestion = resolveSuggestedCategoryMatch(
    existingCategories,
    response.categorySuggestion || null,
    {
      indications,
      mechanismOfAction,
      genericName,
      ingredients: cleanIngredients.map((i) => i.name),
    }
  );
  if (categorySuggestion?.matchedCategoryId) {
    fieldSources.categoryId = {
      origin: 'ai_suggested',
      sourceName: 'مطابقة آلية مع تصنيفات الموسوعة',
      needsReview: true,
    };
  }

  return {
    id: createDraftId(),
    recognitionMode: 'generic_search',
    confidence: response.confidence || 'medium',
    confidenceScore: Math.max(0, Math.min(100, Math.round(Number(response.confidenceScore) || 70))),
    confidenceReason: cleanText(response.confidenceReason),
    brandName,
    genericName,
    ingredients: cleanIngredients,
    fullComposition,
    excipients,
    packSize,
    dosageForm,
    strength,
    dosage,
    adultDose,
    pediatricDose,
    weightBasedDose,
    geriatricDose,
    renalDose,
    hepaticDose,
    dosingFrequency,
    treatmentDuration,
    maxDose,
    administration,
    administrationInstructions,
    overdoseManagement,
    mechanismOfAction,
    pharmacodynamics,
    pharmacokinetics,
    indications,
    contraindications,
    warningsAndPrecautions,
    sideEffects,
    adverseReactions,
    pregnancy,
    lactation,
    pediatricUse,
    geriatricUse,
    renalImpairment,
    hepaticImpairment,
    overdose,
    monitoringParameters,
    interactions,
    manufacturer,
    marketingCompany,
    countryOfOrigin,
    registrationNumber,
    price,
    currency,
    pharmacistNotes,
    barcode: '',
    categorySuggestion,
    suggestedAlternativesNote: cleanText(response.suggestedAlternativesNote),
    images: [],
    fieldSources,
    fieldsNeedingReview: Array.from(reviewSet),
    externalSources,
    englishSections: response.englishSections || {},
    sfdaPriceMeta: sfdaMeta,
    suggestedProductImages: response.suggestedImages || [],
    aiMeta: response.aiProviderMeta || null,
    translationMeta: response.translationMeta || null,
    genericResearchMeta: {
      queriedGenericName: response.queriedGenericName,
      canonicalEnglishName: response.canonicalEnglishName,
      normalizedVariants: response.normalizedVariants || [],
      foodInteractions: cleanText(response.foodInteractions),
      formulations: response.formulations || [],
      internationalBrands: response.internationalBrands || [],
      discrepancies: response.discrepancies || [],
      sourceAudit: response.sourceAudit || [],
      priceReferences: response.priceReferences || [],
      recommendedAlternatives: response.recommendedAlternatives || [],
      confirmedFields: response.confirmedFields || [],
      researchedAt: response.researchedAt || new Date().toISOString(),
    },
    createdAt: new Date().toISOString(),
  };
}

const GENERIC_RESEARCH_CACHE = new Map<string, ServerGenericResearchResponse>();

async function resolveCanonicalGenericTermsClient(
  rawQuery: string,
  signal?: AbortSignal
): Promise<{ canonicalEnglish: string; searchTerms: string[] }> {
  const cleaned = rawQuery.replace(/\s+/g, ' ').trim();
  const hasArabic = /[\u0600-\u06FF]/.test(cleaned);
  const directUsan = normalizeUsanTerm(cleaned);

  if (!hasArabic && /^[a-zA-Z0-9\s/+\-.,()]+$/.test(cleaned)) {
    const terms = Array.from(
      new Set(
        [cleaned, directUsan, cleaned.replace(/\s*(and|&|\+|\/)\s*/gi, ' ')]
          .map((t) => t.trim())
          .filter((t) => t.length >= 2)
      )
    );
    return { canonicalEnglish: cleaned, searchTerms: terms };
  }

  try {
    const res = await runGeminiTextJson<{ canonicalEnglish?: string; usanAlias?: string }>({
      systemPrompt: 'Convert medication generic names cleanly to INN/USAN English JSON.',
      userPrompt: `Convert the medication generic name query "${cleaned}" into its standard English INN / USAN generic drug name.
Return ONLY JSON: {"canonicalEnglish":"...", "usanAlias":"..."}`,
      timeoutMs: 10_000,
      signal,
      operationName: 'resolveCanonicalGenericTermsClient',
    });
    const eng = (res.data?.canonicalEnglish || '').trim();
    const usan = (res.data?.usanAlias || normalizeUsanTerm(eng || cleaned)).trim();
    const terms = Array.from(new Set([eng, usan, cleaned].filter((t) => t.length >= 2)));
    return {
      canonicalEnglish: eng || cleaned,
      searchTerms: terms.length > 0 ? terms : [cleaned],
    };
  } catch {
    return { canonicalEnglish: cleaned, searchTerms: [cleaned] };
  }
}

export async function researchGenericDrugWithAi(
  genericName: string,
  options?: {
    categories?: Category[];
    forceRefresh?: boolean;
    enginePreference?: AiEnginePreference;
    preferredModelId?: string | 'auto';
    signal?: AbortSignal;
    onRateLimitWait?: (seconds: number) => void;
  }
): Promise<SmartDrugDraft> {
  const cleaned = genericName.trim();
  if (cleaned.length < 2) {
    throw new SmartAiRequestError(
      'يرجى إدخال الاسم العلمي للدواء (حرفان على الأقل) قبل بدء البحث الشامل.',
      { code: 'INVALID_GENERIC_NAME', httpStatus: 400 }
    );
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new SmartAiRequestError(
      'أنت غير متصل بالإنترنت حالياً. يرجى الاتصال بالإنترنت لإجراء البحث الشامل عن الدواء.',
      { code: 'OFFLINE', httpStatus: 0 }
    );
  }

  const serializedCats = options?.categories ? serializeCategoriesForAi(options.categories) : [];
  const cacheKey = `${cleaned.toLowerCase()}#cats=${serializedCats.length}`;
  if (!options?.forceRefresh) {
    const hit = GENERIC_RESEARCH_CACHE.get(cacheKey);
    if (hit) {
      return buildSmartDraftFromGenericResearch(hit, options?.categories || []);
    }
  }

  try {
    if (!isClientGeminiConfigured()) {
      // Trigger explicit ClientGeminiError with full diagnostic details
      await testClientGeminiConnection().then((res) => {
        if (!res.ok) {
          throw new SmartAiRequestError(res.messageAr, {
            code: res.provider.status === 'not_configured' ? 'AI_NOT_CONFIGURED' : 'GEMINI_AUTH_ERROR',
            httpStatus: 503,
            technicalDetails: res.technicalError || res.messageAr,
          });
        }
      });
    }

    const resolved = await resolveCanonicalGenericTermsClient(cleaned, options?.signal);
    const primarySearchName = resolved.canonicalEnglish || cleaned;

    const groundingPrompt = `
Perform comprehensive global clinical pharmacology research on the generic medication:
Query: "${cleaned}"
Canonical INN/USAN: "${primarySearchName}"

Search authoritative international drug references (FDA, EMA SmPC, WHO EML/ATC, DailyMed, MedlinePlus, DrugBank, NHS/NICE, SFDA) and extract ONLY verified facts covering:
1. All salts, esters, hydrates, isomers, and chemical variants of "${primarySearchName}".
2. Standard strengths/concentrations and dosage forms and HOW dosing differs by concentration/form/salt.
3. International brand names across major markets (Saudi Arabia/GCC, Egypt, Jordan, USA, UK/Europe) with country and manufacturer.
4. Food, beverage, and meal-timing interactions.
5. Verified official reference prices if published.
6. Important discrepancies between FDA, EMA, WHO, or NHS references.
7. Bioequivalent/same-ingredient alternative medications.

Return a dense factual research digest.
`.trim();

    const [
      fdaLabelsSettled,
      fdaNdcSettled,
      rxNormSettled,
      dailyMedSettled,
      medlineSettled,
      pubmedSettled,
      sfdaSettled,
      webGroundingSettled,
    ] = await Promise.allSettled([
      queryOpenFdaAllLabels(resolved.searchTerms),
      queryOpenFdaNdcDirectory(resolved.searchTerms),
      queryRxNormComprehensive(resolved.searchTerms),
      fetchDailyMedMediaClient(primarySearchName, { maxImages: 4 }),
      fetchRxNormAndMedlinePlusClient(primarySearchName),
      fetchPubMedReferencesClient(primarySearchName),
      lookupSfdaPriceByBarcodeOrDrug({ genericName: primarySearchName, signal: options?.signal }),
      runGeminiGroundedSearch<unknown>({
        prompt: groundingPrompt,
        parseAsJson: false,
        timeoutMs: 32_000,
        signal: options?.signal,
        operationName: 'researchGenericDrugWithAi:webGrounding',
        sectionLabel: 'بحث الويب المباشر والمصادر العالمية',
      }),
    ]);

    const fdaLabels =
      fdaLabelsSettled.status === 'fulfilled'
        ? fdaLabelsSettled.value
        : { totalFound: 0, labels: [], status: 'error' as const, errorNote: 'Request failed' };

    const fdaNdc =
      fdaNdcSettled.status === 'fulfilled'
        ? fdaNdcSettled.value
        : { status: 'error' as const, totalFound: 0, variants: [], errorNote: 'Request failed' };

    const rxNorm =
      rxNormSettled.status === 'fulfilled'
        ? rxNormSettled.value
        : {
            status: 'error' as const,
            rxcui: '',
            saltsAndForms: [],
            brandNames: [],
            clinicalDrugs: [],
            url: 'https://rxnav.nlm.nih.gov/',
            errorNote: 'Request failed',
          };

    const dailyMed =
      dailyMedSettled.status === 'fulfilled'
        ? dailyMedSettled.value
        : { setId: '', title: '', publishedDate: '', images: [] };

    const medline =
      medlineSettled.status === 'fulfilled'
        ? medlineSettled.value
        : { source: null, summary: '' };

    const pubmedRefs = pubmedSettled.status === 'fulfilled' ? pubmedSettled.value : [];
    const sfdaMeta = sfdaSettled.status === 'fulfilled' ? sfdaSettled.value : null;

    const webGrounding =
      webGroundingSettled.status === 'fulfilled'
        ? {
            status: (webGroundingSettled.value.text ||
            webGroundingSettled.value.groundingSources.length > 0
              ? 'success'
              : 'empty') as 'success' | 'empty',
            summaryText: webGroundingSettled.value.text.slice(0, 7500),
            groundingSources: webGroundingSettled.value.groundingSources.slice(0, 12),
            errorNote: '',
          }
        : {
            status: 'error' as const,
            summaryText: '',
            groundingSources: [] as ExternalSourceRef[],
            errorNote:
              webGroundingSettled.reason instanceof Error
                ? webGroundingSettled.reason.message
                : 'تعذر البحث الشبكي المباشر',
          };

    const sourceAudit: GenericSourceAuditEntry[] = [
      {
        id: 'openfda-label',
        name: 'U.S. OpenFDA Drug Labels',
        category: 'official_api',
        status: fdaLabels.status,
        recordCount: fdaLabels.labels.length,
        url: fdaLabels.labels[0]?.url || 'https://open.fda.gov/apis/drug/label/',
        noteAr:
          fdaLabels.status === 'success'
            ? `تم جلب ${fdaLabels.labels.length} نشرة رسمية (إجمالي مطابق: ${fdaLabels.totalFound})`
            : fdaLabels.status === 'error'
              ? `تعذر الاتصال مؤقتاً (${fdaLabels.errorNote})`
              : 'لم يُعثر على نشرات مطابقة في OpenFDA',
      },
      {
        id: 'openfda-ndc',
        name: 'OpenFDA NDC (الأملاح والأشكال والتركيزات)',
        category: 'official_api',
        status: fdaNdc.status,
        recordCount: fdaNdc.variants.length,
        url: 'https://open.fda.gov/apis/drug/ndc/',
        noteAr:
          fdaNdc.status === 'success'
            ? `تم استخراج ${fdaNdc.variants.length} صيغة/تركيز/اسم تجاري مسجل`
            : fdaNdc.status === 'error'
              ? `تعذر الاتصال مؤقتاً (${fdaNdc.errorNote})`
              : 'لا توجد سجلات NDC مطابقة',
      },
      {
        id: 'rxnorm',
        name: 'NIH RxNorm (الأملاح والأسماء التجارية)',
        category: 'official_api',
        status: rxNorm.status,
        recordCount:
          rxNorm.brandNames.length + rxNorm.saltsAndForms.length + rxNorm.clinicalDrugs.length,
        url: rxNorm.url,
        noteAr:
          rxNorm.status === 'success'
            ? `RxCUI ${rxNorm.rxcui}: ${rxNorm.saltsAndForms.length} صيغة/ملح · ${rxNorm.brandNames.length} اسم تجاري · ${rxNorm.clinicalDrugs.length} تركيبة`
            : rxNorm.status === 'error'
              ? `تعذر الاتصال (${rxNorm.errorNote})`
              : 'لم يُعثر على معرف RxCUI مباشر',
      },
      {
        id: 'dailymed',
        name: 'NIH DailyMed (SPL)',
        category: 'official_api',
        status: dailyMed.setId ? 'success' : 'empty',
        recordCount: dailyMed.setId ? 1 + dailyMed.images.length : 0,
        url: dailyMed.setId
          ? `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(dailyMed.setId)}`
          : 'https://dailymed.nlm.nih.gov/',
        noteAr: dailyMed.setId
          ? `تم توثيق ملف SPL${dailyMed.publishedDate ? ` (${dailyMed.publishedDate})` : ''}`
          : 'لم تتوفر وثيقة SPL مباشرة',
      },
      {
        id: 'medlineplus',
        name: 'NIH MedlinePlus Connect',
        category: 'official_api',
        status: medline.source || medline.summary ? 'success' : 'empty',
        recordCount: medline.source ? 1 : 0,
        url: medline.source?.url || 'https://medlineplus.gov/druginformation.html',
        noteAr: medline.source
          ? 'تم استرجاع ملخص سريري وإرشادات المريض'
          : 'لا يوجد رابط MedlinePlus مباشر لهذا المصطلح',
      },
      {
        id: 'pubmed',
        name: 'NCBI PubMed (أبحاث محكمة)',
        category: 'literature',
        status: pubmedRefs.length > 0 ? 'success' : 'empty',
        recordCount: pubmedRefs.length,
        url: pubmedRefs[0]?.url || 'https://pubmed.ncbi.nlm.nih.gov/',
        noteAr:
          pubmedRefs.length > 0
            ? `تم جلب ${pubmedRefs.length} دراسة/مرجع علمي محكم`
            : 'لم تُرجع نتائج PubMed مباشرة بالعنوان',
      },
      {
        id: 'sfda',
        name: 'الهيئة العامة للغذاء والدواء السعودية (SFDA)',
        category: 'regulatory_web',
        status:
          sfdaMeta?.status === 'official_found' || sfdaMeta?.product
            ? 'success'
            : sfdaMeta?.status === 'error'
              ? 'error'
              : 'empty',
        recordCount: sfdaMeta?.status === 'official_found' ? 1 : 0,
        url: sfdaMeta?.sourceUrl || 'https://www.sfda.gov.sa/',
        noteAr:
          sfdaMeta?.status === 'official_found'
            ? `تم العثور على سعر/تسجيل رسمي (${sfdaMeta.officialPrice} ${sfdaMeta.currency})`
            : sfdaMeta?.pharmacyPrices?.length
              ? `لم يثبت سعر SFDA رسمي مباشر (توفرت ${sfdaMeta.pharmacyPrices.length} إشارة مرجعية)`
              : sfdaMeta?.status === 'error'
                ? sfdaMeta.message
                : 'لم يتم العثور على تسعير رسمي مطابق للاسم العام وحده',
      },
      {
        id: 'web-grounding',
        name: 'محرك البحث الطبي العالمي (EMA / WHO / DrugBank / NHS)',
        category: 'regulatory_web',
        status: webGrounding.status,
        recordCount: webGrounding.groundingSources.length,
        url: webGrounding.groundingSources[0]?.url || 'https://www.ema.europa.eu/',
        noteAr:
          webGrounding.status === 'success'
            ? `تم جمع ${webGrounding.groundingSources.length} رابطاً مرجعياً مباشراً عبر البحث الحي`
            : `تعذر إتمام البحث الشبكي (${webGrounding.errorNote || 'لا توجد نتائج'})`,
      },
      {
        id: 'restricted-monographs',
        name: 'قواعد بيانات مدفوعة/مغلقة (Martindale / البوابات المحمية لـ BNF الكامل)',
        category: 'restricted_db',
        status: 'restricted',
        recordCount: 0,
        noteAr:
          'لا يمكن الوصول المباشر إليها تقنياً لكونها مصادر باشتراك/محمية؛ تم الاكتفاء بالمصادر المفتوحة والملخصات الموثقة فقط.',
      },
    ];

    const externalSources: ExternalSourceRef[] = [];
    const seenUrls = new Set<string>();
    const pushSource = (src: ExternalSourceRef | null | undefined) => {
      if (!src) return;
      const clean = sanitizeHttpUrl(src.url || '');
      if (!clean || seenUrls.has(clean)) return;
      seenUrls.add(clean);
      externalSources.push({ ...src, url: clean });
    };

    for (const lbl of fdaLabels.labels.slice(0, 3)) {
      pushSource({
        sourceName: `U.S. FDA / DailyMed${lbl.brandNames[0] ? ` (${lbl.brandNames[0]})` : ''}`,
        sourceType: inferSourceType(lbl.url, 'FDA DailyMed'),
        publicationTitle: `${lbl.genericNames[0] || primarySearchName} — Official Prescribing Information`,
        url: lbl.url,
        publishedDate: lbl.effectiveDate,
        supportedSections: [
          'الجرعات والأشكال الدوائية',
          'الاستخدامات والموانع',
          'التحذيرات والتداخلات',
          'الحركية الدوائية',
        ],
      });
    }
    pushSource(medline.source);
    for (const pm of pubmedRefs) pushSource(pm);
    if (sfdaMeta?.sourceUrl && sfdaMeta.status !== 'error') {
      pushSource({
        sourceName: sfdaMeta.sourceName || 'SFDA',
        sourceType: 'Other',
        publicationTitle: `SFDA Registry — ${primarySearchName}`,
        url: sfdaMeta.sourceUrl,
        publishedDate: sfdaMeta.updatedAt || '',
        supportedSections: ['التسجيل والتسعير السعودي (SFDA)'],
      });
    }
    for (const ws of webGrounding.groundingSources) pushSource(ws);

    const primaryLabel = fdaLabels.labels[0] || null;
    const englishSections: Record<string, string> = {};
    if (primaryLabel) {
      const putEn = (k: string, v: string) => {
        if (v.trim()) englishSections[k] = v.trim();
      };
      putEn('indications', primaryLabel.indications);
      putEn('dosage', primaryLabel.dosage);
      putEn('contraindications', primaryLabel.contraindications);
      putEn('warningsAndPrecautions', primaryLabel.warnings);
      putEn('adverseReactions', primaryLabel.adverse);
      putEn('interactions', primaryLabel.interactions);
      putEn('mechanismOfAction', primaryLabel.mechanism);
      putEn('pharmacodynamics', primaryLabel.pharmacodynamics);
      putEn('pharmacokinetics', primaryLabel.pharmacokinetics);
      putEn('pregnancy', primaryLabel.pregnancy);
      putEn('lactation', primaryLabel.lactation);
      putEn('pediatricUse', primaryLabel.pediatricUse);
      putEn('geriatricUse', primaryLabel.geriatricUse);
      putEn('overdose', primaryLabel.overdosage);
      if (primaryLabel.boxedWarning) putEn('boxedWarning', primaryLabel.boxedWarning);
    }

    const fdaLabelsSummaryText = fdaLabels.labels
      .slice(0, 4)
      .map(
        (l, idx) => `
[FDA LABEL #${idx + 1} | Effective: ${l.effectiveDate || 'n/a'} | URL: ${l.url}]
Brand(s): ${l.brandNames.join(', ')}
Generic(s): ${l.genericNames.join(', ')}
Substances/Salts: ${l.substances.join(', ')}
Dosage Forms: ${l.dosageForms.join(', ')} | Routes: ${l.routes.join(', ')}
Manufacturers: ${l.manufacturers.join(', ')}
How Supplied: ${l.howSupplied}
Inactive Ingredients: ${l.inactiveIngredients}
Boxed Warning: ${l.boxedWarning}
Indications: ${l.indications}
Dosage & Admin: ${l.dosage}
Contraindications: ${l.contraindications}
Warnings: ${l.warnings}
Adverse: ${l.adverse}
Interactions: ${l.interactions}
Mechanism: ${l.mechanism}
Pharmacodynamics: ${l.pharmacodynamics}
Pharmacokinetics: ${l.pharmacokinetics}
Pregnancy: ${l.pregnancy} | Lactation: ${l.lactation}
Pediatric: ${l.pediatricUse} | Geriatric: ${l.geriatricUse}
Specific Populations: ${l.specificPopulations}
Overdose: ${l.overdosage}`
      )
      .join('\n');

    const ndcSummaryText = fdaNdc.variants
      .slice(0, 20)
      .map(
        (v) =>
          `- ${v.genericName} | Brand: ${v.brandName || 'Generic'} | Form: ${v.dosageForm} | Route: ${v.route} | Labeler: ${v.labeler} | Active: ${v.activeIngredients
            .map((i) => `${i.name} ${i.strength}`)
            .join(' + ')}`
      )
      .join('\n');

    const categoriesContext =
      serializedCats.length > 0
        ? `EXISTING PHARMACOLOGY CATEGORIES IN USER DATABASE:\n${serializedCats
            .map(
              (c) =>
                `- id="${c.id}" | pathAr="${c.pathAr || c.nameAr || ''}" | pathEn="${c.pathEn || c.nameEn || ''}"`
            )
            .join('\n')}`
        : 'No existing categories in user database yet.';

    const synthesisPrompt = `
You are a senior clinical pharmacology research synthesizer helping a pharmacist populate a complete, reliable Drug Profile via Comprehensive Generic Name Search.

USER QUERIED GENERIC NAME: "${cleaned}"
CANONICAL ENGLISH NAME: "${primarySearchName}"

=== EVIDENCE COLLECTED FROM REAL AUTHORITATIVE SOURCES ===
[1] OPENFDA DRUG LABELS (${fdaLabels.labels.length} retrieved):
${fdaLabelsSummaryText || 'No OpenFDA labels returned.'}

[2] OPENFDA NDC VARIANTS / SALTS / FORMS / STRENGTHS (${fdaNdc.variants.length} unique variants):
${ndcSummaryText || 'No OpenFDA NDC records returned.'}

[3] NIH RXNORM CONCEPT DATA:
- Salts / Ingredients (PIN/IN): ${rxNorm.saltsAndForms.join(', ') || 'none'}
- US Brand Names (BN): ${rxNorm.brandNames.join(', ') || 'none'}
- Clinical Drug Forms/Strengths (SCD/SBD): ${rxNorm.clinicalDrugs.join(' ; ') || 'none'}

[4] NIH MEDLINEPLUS SUMMARY:
${medline.summary || 'Not available'}

[5] SFDA LOOKUP:
${sfdaMeta ? JSON.stringify({ status: sfdaMeta.status, officialPrice: sfdaMeta.officialPrice, currency: sfdaMeta.currency, updatedAt: sfdaMeta.updatedAt, registrationNumber: sfdaMeta.registrationNumber, product: sfdaMeta.product, pharmacyPrices: sfdaMeta.pharmacyPrices }) : 'Not available'}

[6] LIVE WEB RESEARCH DIGEST:
${webGrounding.summaryText || 'Live web grounding digest unavailable.'}

[7] ${categoriesContext}

=== STRICT SCIENTIFIC & PHARMACY SAFETY RULES ===
1. LANGUAGE & IDENTITY EXCEPTION:
   - "genericName" MUST be STRICT ENGLISH ONLY (e.g. "Amoxicillin" or "Amoxicillin / Clavulanic Acid"). NEVER include Arabic words in "genericName".
   - "brandName" MUST be STRICT ENGLISH ONLY using the exact primary/originator English trade name (e.g. "Amoxil" or "Augmentin"). NEVER include Arabic words in "brandName".
   - Write ALL OTHER clinical descriptions, classifications, forms, routes, administration notes, warnings, side effects, interactions, countries, and pharmacist notes in clear, precise **Arabic** medical terminology.
2. NEVER ASSUME ONE DOSE FROM GENERIC NAME ALONE: Clearly explain dosing differences across strengths, salts, and dosage forms in "dosage", "adultDose", "pediatricDose", AND in "formulations[]".
3. PRESERVE REFERENCE DISCREPANCIES in "discrepancies[]".
4. NEVER FABRICATE prices, manufacturers, registration numbers, or source URLs.

Output ONLY a single valid JSON object matching this schema:
{
  "genericName": "STRICT ENGLISH ONLY canonical generic name",
  "normalizedVariants": ["salts/esters/hydrates"],
  "brandName": "STRICT ENGLISH ONLY originator/primary brand name",
  "activeIngredients": [{ "name": "English active ingredient name", "strength": "", "unit": "", "percentage": "" }],
  "fullComposition": "Arabic summary",
  "excipients": "Arabic list of inactive excipients ONLY if found, else empty",
  "strength": "Arabic/numeric summary of strengths",
  "dosageForm": "Arabic summary of available dosage forms",
  "packSize": "",
  "administration": "Routes in Arabic",
  "dosage": "Comprehensive Arabic summary of dosing",
  "adultDose": "Arabic adult dose",
  "pediatricDose": "Arabic pediatric dose",
  "weightBasedDose": "",
  "geriatricDose": "",
  "renalDose": "",
  "hepaticDose": "",
  "dosingFrequency": "",
  "treatmentDuration": "",
  "maxDose": "",
  "administrationInstructions": "Arabic administration & food/timing instructions",
  "overdoseManagement": "",
  "mechanismOfAction": "Arabic mechanism of action",
  "pharmacodynamics": "",
  "pharmacokinetics": "",
  "indications": "Arabic approved therapeutic indications",
  "contraindications": "Arabic contraindications",
  "warningsAndPrecautions": "Arabic key warnings",
  "sideEffects": "Arabic common side effects",
  "adverseReactions": "Arabic serious adverse reactions",
  "pregnancy": "",
  "lactation": "",
  "pediatricUse": "",
  "geriatricUse": "",
  "renalImpairment": "",
  "hepaticImpairment": "",
  "overdose": "",
  "monitoringParameters": "",
  "foodInteractions": "Arabic detailed food/beverage/timing interactions",
  "interactions": [
    {
      "interactingSubstance": "English drug/class name",
      "severity": "major|moderate|minor|info",
      "mechanism": "",
      "effect": "",
      "recommendation": "",
      "description": ""
    }
  ],
  "manufacturer": "",
  "marketingCompany": "",
  "countryOfOrigin": "",
  "registrationNumber": "",
  "price": "",
  "currency": "",
  "pharmacistNotes": "",
  "categorySuggestion": {
    "matchedCategoryId": null,
    "matchedCategoryPath": "",
    "suggestedMainAr": "",
    "suggestedMainEn": "",
    "suggestedSubAr": "",
    "suggestedSubEn": "",
    "suggestedNestedAr": "",
    "suggestedNestedEn": "",
    "reason": ""
  },
  "suggestedAlternativesNote": "",
  "formulations": [
    {
      "saltOrVariant": "",
      "dosageForm": "",
      "strength": "",
      "route": "",
      "dosingNote": "",
      "brands": []
    }
  ],
  "internationalBrands": [
    {
      "brandName": "",
      "country": "",
      "manufacturer": "",
      "dosageForm": "",
      "strength": "",
      "sourceName": ""
    }
  ],
  "discrepancies": [
    {
      "topic": "",
      "summaryAr": "",
      "detailsBySource": [{ "sourceName": "", "statementAr": "" }]
    }
  ],
  "priceReferences": [
    {
      "countryOrMarket": "",
      "priceText": "",
      "currency": "SAR",
      "isOfficial": true,
      "sourceName": "",
      "updatedAt": ""
    }
  ],
  "recommendedAlternatives": [
    {
      "genericName": "",
      "brandExample": "",
      "strength": "",
      "dosageForm": "",
      "matchType": "exact_ingredient_form_strength",
      "noteAr": ""
    }
  ],
  "confirmedFields": [],
  "fieldsNeedingReview": [],
  "confidence": "high|medium|low",
  "confidenceScore": 85,
  "confidenceReason": ""
}
`.trim();

    type RawSynthesis = Partial<ServerGenericResearchResponse>;
    const synthesisRes = await runGeminiTextJson<RawSynthesis>({
      systemPrompt:
        'You are a senior clinical pharmacology research synthesizer. Output ONLY valid JSON strictly grounded in the retrieved official drug evidence without fabricating any data.',
      userPrompt: synthesisPrompt,
      timeoutMs: 55_000,
      signal: options?.signal,
      operationName: 'researchGenericDrugWithAi:synthesis',
    });

    const parsed = synthesisRes.data;
    const aiMeta = synthesisRes.meta;

    const fallbackBrands = Array.from(
      new Set([
        ...fdaLabels.labels.flatMap((l) => l.brandNames),
        ...rxNorm.brandNames,
        ...fdaNdc.variants.map((v) => v.brandName).filter(Boolean),
      ])
    ).slice(0, 20);

    const fallbackForms = Array.from(
      new Set([
        ...fdaLabels.labels.flatMap((l) => l.dosageForms),
        ...fdaNdc.variants.map((v) => v.dosageForm).filter(Boolean),
      ])
    ).slice(0, 10);

    const fallbackManufacturers = Array.from(
      new Set([
        ...fdaLabels.labels.flatMap((l) => l.manufacturers),
        ...fdaNdc.variants.map((v) => v.labeler).filter(Boolean),
      ])
    ).slice(0, 8);

    const fallbackFormulationsFromNdc: GenericResearchFormulation[] = [];
    const seenNdcKey = new Set<string>();
    for (const v of fdaNdc.variants) {
      const strengthStr = v.activeIngredients.map((i) => i.strength).filter(Boolean).join(' / ');
      const key = `${v.genericName}|${v.dosageForm}|${strengthStr}`.toLowerCase();
      if (seenNdcKey.has(key)) continue;
      seenNdcKey.add(key);
      fallbackFormulationsFromNdc.push({
        saltOrVariant: v.genericName || primarySearchName,
        dosageForm: v.dosageForm || 'غير محدد',
        strength: strengthStr || 'تركيز متعدد',
        route: v.route || '',
        dosingNote: 'راجع نشرة المستحضر المحدد قبل صرف الجرعة.',
        brands: v.brandName ? [v.brandName] : [],
        sourceName: 'OpenFDA NDC',
      });
      if (fallbackFormulationsFromNdc.length >= 12) break;
    }

    const validSeverity = new Set(['major', 'moderate', 'minor', 'info']);
    const primarySrc = externalSources[0];
    const interactions: SmartDraftInteraction[] = (
      Array.isArray(parsed?.interactions) ? parsed.interactions : []
    )
      .filter((i) => i && i.interactingSubstance && (i.description || i.effect || i.mechanism))
      .slice(0, 12)
      .map((i) => ({
        interactingSubstance: String(i.interactingSubstance).trim(),
        severity: (validSeverity.has(String(i.severity))
          ? i.severity
          : 'moderate') as 'major' | 'moderate' | 'minor' | 'info',
        description:
          String(i.description || '').trim() ||
          [i.mechanism, i.effect, i.recommendation].filter(Boolean).join(' — '),
        mechanism: i.mechanism ? String(i.mechanism).trim() : undefined,
        effect: i.effect ? String(i.effect).trim() : undefined,
        recommendation: i.recommendation ? String(i.recommendation).trim() : undefined,
        sourceName: primarySrc?.sourceName || 'مصادر دوائية موثوقة',
        sourceUrl: primarySrc?.url || '',
      }));

    const foodInteractionsText = String(parsed?.foodInteractions || '').trim();
    const baseAdminInstructions = String(parsed?.administrationInstructions || '').trim();
    const mergedAdminInstructions =
      foodInteractionsText && !baseAdminInstructions.includes(foodInteractionsText.slice(0, 30))
        ? [baseAdminInstructions, `التداخلات الغذائية والطعام: ${foodInteractionsText}`]
            .filter(Boolean)
            .join('\n')
        : baseAdminInstructions ||
          (foodInteractionsText ? `التداخلات الغذائية والطعام: ${foodInteractionsText}` : '');

    const cleanIngredients: SmartDraftIngredient[] =
      Array.isArray(parsed?.activeIngredients) && parsed.activeIngredients.length > 0
        ? parsed.activeIngredients
            .filter((i) => i?.name?.trim())
            .map((i) => ({
              name: String(i.name).trim(),
              strength: String(i.strength || '').trim(),
              unit: i.unit ? String(i.unit).trim() : undefined,
              percentage: i.percentage ? String(i.percentage).trim() : undefined,
            }))
        : [{ name: primarySearchName, strength: '' }];

    const officialSfdaPrice =
      sfdaMeta?.status === 'official_found' && sfdaMeta.officialPrice ? sfdaMeta.officialPrice : '';
    const priceRefs: GenericPriceReference[] = Array.isArray(parsed?.priceReferences)
      ? parsed.priceReferences
          .filter((p) => p?.priceText && p?.countryOrMarket)
          .map((p) => ({
            countryOrMarket: String(p.countryOrMarket).trim(),
            priceText: String(p.priceText).trim(),
            currency: String(p.currency || '').trim(),
            isOfficial: Boolean(p.isOfficial),
            sourceName: String(p.sourceName || '').trim() || 'مرجع تسعير',
            sourceUrl: p.sourceUrl ? sanitizeHttpUrl(p.sourceUrl) : undefined,
            updatedAt: p.updatedAt ? String(p.updatedAt).trim() : undefined,
          }))
      : [];

    if (officialSfdaPrice && !priceRefs.some((p) => p.isOfficial && p.currency === 'SAR')) {
      priceRefs.unshift({
        countryOrMarket: 'السعودية (SFDA)',
        priceText: officialSfdaPrice,
        currency: sfdaMeta?.currency || 'SAR',
        isOfficial: true,
        sourceName: sfdaMeta?.sourceName || 'SFDA',
        sourceUrl: sfdaMeta?.sourceUrl || undefined,
        updatedAt: sfdaMeta?.updatedAt || undefined,
      });
    }
    if (sfdaMeta?.pharmacyPrices?.length) {
      for (const pp of sfdaMeta.pharmacyPrices.slice(0, 2)) {
        priceRefs.push({
          countryOrMarket: `السعودية (${pp.pharmacyName})`,
          priceText: pp.price,
          currency: pp.currency || 'SAR',
          isOfficial: false,
          sourceName: `${pp.pharmacyName} (سعر صيدلية غير رسمي)`,
          sourceUrl: pp.url || undefined,
        });
      }
    }

    const formulations: GenericResearchFormulation[] =
      Array.isArray(parsed?.formulations) && parsed.formulations.length > 0
        ? parsed.formulations
            .filter((f) => f && (f.dosageForm || f.strength || f.saltOrVariant))
            .slice(0, 20)
            .map((f) => ({
              saltOrVariant: String(f.saltOrVariant || primarySearchName).trim(),
              dosageForm: String(f.dosageForm || '').trim(),
              strength: String(f.strength || '').trim(),
              route: String(f.route || '').trim(),
              dosingNote: String(f.dosingNote || '').trim(),
              brands: Array.isArray(f.brands)
                ? f.brands.map((b) => String(b).trim()).filter(Boolean)
                : [],
              sourceName: f.sourceName ? String(f.sourceName).trim() : undefined,
            }))
        : fallbackFormulationsFromNdc;

    const internationalBrands: GenericInternationalBrand[] =
      Array.isArray(parsed?.internationalBrands) && parsed.internationalBrands.length > 0
        ? parsed.internationalBrands
            .filter((b) => b?.brandName?.trim())
            .slice(0, 30)
            .map((b) => ({
              brandName: String(b.brandName).trim(),
              country: String(b.country || 'غير محدد').trim(),
              manufacturer: String(b.manufacturer || 'غير محدد').trim(),
              dosageForm: b.dosageForm ? String(b.dosageForm).trim() : undefined,
              strength: b.strength ? String(b.strength).trim() : undefined,
              sourceName: b.sourceName ? String(b.sourceName).trim() : undefined,
            }))
        : fallbackBrands.map((b) => ({
            brandName: b,
            country: 'الولايات المتحدة / دولي',
            manufacturer: fallbackManufacturers[0] || 'غير محدد',
            sourceName: 'OpenFDA / RxNorm',
          }));

    const discrepancies: GenericReferenceDiscrepancy[] = Array.isArray(parsed?.discrepancies)
      ? parsed.discrepancies
          .filter((d) => d?.topic && d?.summaryAr)
          .slice(0, 8)
          .map((d) => ({
            topic: String(d.topic).trim(),
            summaryAr: String(d.summaryAr).trim(),
            detailsBySource: Array.isArray(d.detailsBySource)
              ? d.detailsBySource
                  .filter((x) => x?.sourceName && x?.statementAr)
                  .map((x) => ({
                    sourceName: String(x.sourceName).trim(),
                    statementAr: String(x.statementAr).trim(),
                    url: x.url ? sanitizeHttpUrl(x.url) : undefined,
                  }))
              : [],
          }))
      : [];

    const recommendedAlternatives: GenericRecommendedAlternative[] = Array.isArray(
      parsed?.recommendedAlternatives
    )
      ? parsed.recommendedAlternatives
          .filter((a) => a?.genericName)
          .slice(0, 12)
          .map((a) => ({
            genericName: String(a.genericName).trim(),
            brandExample: a.brandExample ? String(a.brandExample).trim() : undefined,
            strength: String(a.strength || '').trim(),
            dosageForm: String(a.dosageForm || '').trim(),
            matchType:
              a.matchType === 'exact_ingredient_form_strength'
                ? 'exact_ingredient_form_strength'
                : 'same_ingredient_variant',
            noteAr: String(a.noteAr || '').trim(),
          }))
      : [];

    const confirmedSet = new Set<string>(
      Array.isArray(parsed?.confirmedFields) ? parsed.confirmedFields.map(String) : []
    );
    const reviewSet = new Set<string>(
      Array.isArray(parsed?.fieldsNeedingReview) ? parsed.fieldsNeedingReview.map(String) : []
    );
    reviewSet.add('dosage');
    reviewSet.add('brandName');
    if (!officialSfdaPrice) reviewSet.add('price');
    if (!String(parsed?.registrationNumber || sfdaMeta?.registrationNumber || '').trim()) {
      reviewSet.add('registrationNumber');
    }

    const succeededApiCount = sourceAudit.filter((s) => s.status === 'success').length;
    const computedConfidence: ConfidenceLevel =
      parsed?.confidence === 'high' || parsed?.confidence === 'medium' || parsed?.confidence === 'low'
        ? parsed.confidence
        : succeededApiCount >= 4
          ? 'high'
          : succeededApiCount >= 2
            ? 'medium'
            : 'low';

    const rawScore =
      Number(parsed?.confidenceScore) ||
      (succeededApiCount >= 4 ? 86 : succeededApiCount >= 2 ? 70 : 48);
    const confidenceScore = Math.max(10, Math.min(98, Math.round(rawScore)));

    const cleanGenericName = sanitizeEnglishIdentityField(
      parsed?.genericName || primarySearchName,
      primarySearchName
    );
    const cleanBrandName = sanitizeEnglishIdentityField(
      parsed?.brandName || fallbackBrands[0] || '',
      fallbackBrands[0] || ''
    );

    const rawFieldsToTranslate: Record<string, string | undefined> = {
      fullComposition:
        String(parsed?.fullComposition || '').trim() ||
        cleanIngredients.map((i) => i.name).join(' + '),
      excipients: String(parsed?.excipients || primaryLabel?.inactiveIngredients || '').trim(),
      strength: String(parsed?.strength || '').trim(),
      dosageForm: String(parsed?.dosageForm || fallbackForms.join('، ') || '').trim(),
      packSize: String(parsed?.packSize || sfdaMeta?.product?.packSize || '').trim(),
      administration: String(
        parsed?.administration || primaryLabel?.routes.join('، ') || ''
      ).trim(),
      dosage: String(parsed?.dosage || primaryLabel?.dosage?.slice(0, 750) || '').trim(),
      adultDose: String(parsed?.adultDose || '').trim(),
      pediatricDose: String(parsed?.pediatricDose || '').trim(),
      weightBasedDose: String(parsed?.weightBasedDose || '').trim(),
      geriatricDose: String(parsed?.geriatricDose || '').trim(),
      renalDose: String(parsed?.renalDose || '').trim(),
      hepaticDose: String(parsed?.hepaticDose || '').trim(),
      dosingFrequency: String(parsed?.dosingFrequency || '').trim(),
      treatmentDuration: String(parsed?.treatmentDuration || '').trim(),
      maxDose: String(parsed?.maxDose || '').trim(),
      administrationInstructions: mergedAdminInstructions,
      overdoseManagement: String(parsed?.overdoseManagement || '').trim(),
      mechanismOfAction: String(
        parsed?.mechanismOfAction || primaryLabel?.mechanism?.slice(0, 700) || ''
      ).trim(),
      pharmacodynamics: String(
        parsed?.pharmacodynamics || primaryLabel?.pharmacodynamics?.slice(0, 600) || ''
      ).trim(),
      pharmacokinetics: String(
        parsed?.pharmacokinetics || primaryLabel?.pharmacokinetics?.slice(0, 700) || ''
      ).trim(),
      indications: String(parsed?.indications || primaryLabel?.indications?.slice(0, 700) || '').trim(),
      contraindications: String(
        parsed?.contraindications || primaryLabel?.contraindications?.slice(0, 700) || ''
      ).trim(),
      warningsAndPrecautions: String(
        parsed?.warningsAndPrecautions || primaryLabel?.warnings?.slice(0, 700) || ''
      ).trim(),
      sideEffects: String(parsed?.sideEffects || '').trim(),
      adverseReactions: String(
        parsed?.adverseReactions || primaryLabel?.adverse?.slice(0, 700) || ''
      ).trim(),
      pregnancy: String(parsed?.pregnancy || primaryLabel?.pregnancy?.slice(0, 600) || '').trim(),
      lactation: String(parsed?.lactation || primaryLabel?.lactation?.slice(0, 600) || '').trim(),
      pediatricUse: String(
        parsed?.pediatricUse || primaryLabel?.pediatricUse?.slice(0, 600) || ''
      ).trim(),
      geriatricUse: String(
        parsed?.geriatricUse || primaryLabel?.geriatricUse?.slice(0, 600) || ''
      ).trim(),
      renalImpairment: String(parsed?.renalImpairment || '').trim(),
      hepaticImpairment: String(parsed?.hepaticImpairment || '').trim(),
      overdose: String(parsed?.overdose || primaryLabel?.overdosage?.slice(0, 600) || '').trim(),
      monitoringParameters: String(parsed?.monitoringParameters || '').trim(),
      foodInteractions: foodInteractionsText,
      countryOfOrigin: String(
        parsed?.countryOfOrigin || sfdaMeta?.product?.countryOfOrigin || ''
      ).trim(),
      pharmacistNotes: String(parsed?.pharmacistNotes || '').trim(),
      suggestedAlternativesNote: String(parsed?.suggestedAlternativesNote || '').trim(),
      cat_matchedPath: parsed?.categorySuggestion?.matchedCategoryPath || '',
      cat_mainAr: parsed?.categorySuggestion?.suggestedMainAr || '',
      cat_subAr: parsed?.categorySuggestion?.suggestedSubAr || '',
      cat_nestedAr: parsed?.categorySuggestion?.suggestedNestedAr || '',
      cat_reason: parsed?.categorySuggestion?.reason || '',
    };

    formulations.forEach((f, idx) => {
      rawFieldsToTranslate[`form_df_${idx}`] = f.dosageForm;
      rawFieldsToTranslate[`form_rt_${idx}`] = f.route;
      rawFieldsToTranslate[`form_dn_${idx}`] = f.dosingNote;
    });
    internationalBrands.forEach((b, idx) => {
      rawFieldsToTranslate[`ib_co_${idx}`] = b.country;
      if (b.dosageForm) rawFieldsToTranslate[`ib_df_${idx}`] = b.dosageForm;
    });
    interactions.forEach((ix, idx) => {
      rawFieldsToTranslate[`ix_desc_${idx}`] = ix.description;
      if (ix.mechanism) rawFieldsToTranslate[`ix_mech_${idx}`] = ix.mechanism;
      if (ix.effect) rawFieldsToTranslate[`ix_eff_${idx}`] = ix.effect;
      if (ix.recommendation) rawFieldsToTranslate[`ix_rec_${idx}`] = ix.recommendation;
    });
    recommendedAlternatives.forEach((alt, idx) => {
      if (alt.dosageForm) rawFieldsToTranslate[`alt_df_${idx}`] = alt.dosageForm;
      if (alt.noteAr) rawFieldsToTranslate[`alt_note_${idx}`] = alt.noteAr;
    });

    const trBatch = await autoTranslateDrugFieldsBatchClient({
      fields: rawFieldsToTranslate,
      protectedTerms: [
        cleanGenericName,
        cleanBrandName,
        primarySearchName,
        ...cleanIngredients.map((i) => i.name),
      ],
      shortMetadataKeys: [
        'dosageForm',
        'administration',
        'packSize',
        'countryOfOrigin',
        'cat_mainAr',
        'cat_subAr',
        'cat_nestedAr',
        ...formulations.flatMap((_, idx) => [`form_df_${idx}`, `form_rt_${idx}`]),
        ...internationalBrands.flatMap((_, idx) => [`ib_co_${idx}`, `ib_df_${idx}`]),
        ...recommendedAlternatives.map((_, idx) => `alt_df_${idx}`),
      ],
    });

    const tr = trBatch.translated;
    const pickTr = (key: string, orig = '') => tr[key] ?? orig;

    const translatedCategorySuggestion: SmartCategorySuggestion | null = parsed?.categorySuggestion
      ? {
          ...parsed.categorySuggestion,
          matchedCategoryPath: pickTr(
            'cat_matchedPath',
            parsed.categorySuggestion.matchedCategoryPath || ''
          ),
          suggestedMainAr: pickTr('cat_mainAr', parsed.categorySuggestion.suggestedMainAr || ''),
          suggestedSubAr: pickTr('cat_subAr', parsed.categorySuggestion.suggestedSubAr || ''),
          suggestedNestedAr: pickTr(
            'cat_nestedAr',
            parsed.categorySuggestion.suggestedNestedAr || ''
          ),
          reason: pickTr('cat_reason', parsed.categorySuggestion.reason || ''),
        }
      : null;

    const translatedFormulations = formulations.map((f, idx) => ({
      ...f,
      dosageForm: pickTr(`form_df_${idx}`, f.dosageForm),
      route: pickTr(`form_rt_${idx}`, f.route),
      dosingNote: pickTr(`form_dn_${idx}`, f.dosingNote),
      brands: f.brands.map((b) => sanitizeEnglishIdentityField(b, b) || b),
    }));

    const translatedInternationalBrands = internationalBrands.map((b, idx) => ({
      ...b,
      brandName: sanitizeEnglishIdentityField(b.brandName, b.brandName) || b.brandName,
      country: pickTr(`ib_co_${idx}`, b.country),
      dosageForm: b.dosageForm ? pickTr(`ib_df_${idx}`, b.dosageForm) : undefined,
    }));

    const translatedInteractions = interactions.map((ix, idx) => ({
      ...ix,
      description: pickTr(`ix_desc_${idx}`, ix.description),
      mechanism: ix.mechanism ? pickTr(`ix_mech_${idx}`, ix.mechanism) : undefined,
      effect: ix.effect ? pickTr(`ix_eff_${idx}`, ix.effect) : undefined,
      recommendation: ix.recommendation
        ? pickTr(`ix_rec_${idx}`, ix.recommendation)
        : undefined,
    }));

    const translatedAlternatives = recommendedAlternatives.map((alt, idx) => ({
      ...alt,
      genericName:
        sanitizeEnglishIdentityField(alt.genericName, alt.genericName) || alt.genericName,
      brandExample: alt.brandExample
        ? sanitizeEnglishIdentityField(alt.brandExample, alt.brandExample) || alt.brandExample
        : undefined,
      dosageForm: pickTr(`alt_df_${idx}`, alt.dosageForm),
      noteAr: pickTr(`alt_note_${idx}`, alt.noteAr),
    }));

    const researchResponse: ServerGenericResearchResponse = {
      status: 'ok',
      queriedGenericName: cleaned,
      canonicalEnglishName:
        sanitizeEnglishIdentityField(primarySearchName, primarySearchName) || primarySearchName,
      normalizedVariants: Array.isArray(parsed?.normalizedVariants)
        ? parsed.normalizedVariants.map((x) => String(x).trim()).filter(Boolean)
        : rxNorm.saltsAndForms.slice(0, 8),
      brandName: cleanBrandName,
      genericName: cleanGenericName,
      activeIngredients: cleanIngredients,
      fullComposition: pickTr('fullComposition', rawFieldsToTranslate.fullComposition || ''),
      excipients: pickTr('excipients', rawFieldsToTranslate.excipients || ''),
      strength: pickTr('strength', rawFieldsToTranslate.strength || ''),
      dosageForm: pickTr('dosageForm', rawFieldsToTranslate.dosageForm || ''),
      packSize: pickTr('packSize', rawFieldsToTranslate.packSize || ''),
      administration: pickTr('administration', rawFieldsToTranslate.administration || ''),
      dosage: pickTr('dosage', rawFieldsToTranslate.dosage || ''),
      adultDose: pickTr('adultDose', rawFieldsToTranslate.adultDose || ''),
      pediatricDose: pickTr('pediatricDose', rawFieldsToTranslate.pediatricDose || ''),
      weightBasedDose: pickTr('weightBasedDose', rawFieldsToTranslate.weightBasedDose || ''),
      geriatricDose: pickTr('geriatricDose', rawFieldsToTranslate.geriatricDose || ''),
      renalDose: pickTr('renalDose', rawFieldsToTranslate.renalDose || ''),
      hepaticDose: pickTr('hepaticDose', rawFieldsToTranslate.hepaticDose || ''),
      dosingFrequency: pickTr('dosingFrequency', rawFieldsToTranslate.dosingFrequency || ''),
      treatmentDuration: pickTr('treatmentDuration', rawFieldsToTranslate.treatmentDuration || ''),
      maxDose: pickTr('maxDose', rawFieldsToTranslate.maxDose || ''),
      administrationInstructions: pickTr(
        'administrationInstructions',
        rawFieldsToTranslate.administrationInstructions || ''
      ),
      overdoseManagement: pickTr('overdoseManagement', rawFieldsToTranslate.overdoseManagement || ''),
      mechanismOfAction: pickTr('mechanismOfAction', rawFieldsToTranslate.mechanismOfAction || ''),
      pharmacodynamics: pickTr('pharmacodynamics', rawFieldsToTranslate.pharmacodynamics || ''),
      pharmacokinetics: pickTr('pharmacokinetics', rawFieldsToTranslate.pharmacokinetics || ''),
      indications: pickTr('indications', rawFieldsToTranslate.indications || ''),
      contraindications: pickTr('contraindications', rawFieldsToTranslate.contraindications || ''),
      warningsAndPrecautions: pickTr(
        'warningsAndPrecautions',
        rawFieldsToTranslate.warningsAndPrecautions || ''
      ),
      sideEffects: pickTr('sideEffects', rawFieldsToTranslate.sideEffects || ''),
      adverseReactions: pickTr('adverseReactions', rawFieldsToTranslate.adverseReactions || ''),
      pregnancy: pickTr('pregnancy', rawFieldsToTranslate.pregnancy || ''),
      lactation: pickTr('lactation', rawFieldsToTranslate.lactation || ''),
      pediatricUse: pickTr('pediatricUse', rawFieldsToTranslate.pediatricUse || ''),
      geriatricUse: pickTr('geriatricUse', rawFieldsToTranslate.geriatricUse || ''),
      renalImpairment: pickTr('renalImpairment', rawFieldsToTranslate.renalImpairment || ''),
      hepaticImpairment: pickTr('hepaticImpairment', rawFieldsToTranslate.hepaticImpairment || ''),
      overdose: pickTr('overdose', rawFieldsToTranslate.overdose || ''),
      monitoringParameters: pickTr(
        'monitoringParameters',
        rawFieldsToTranslate.monitoringParameters || ''
      ),
      interactions: translatedInteractions,
      foodInteractions: pickTr('foodInteractions', foodInteractionsText),
      manufacturer: String(
        parsed?.manufacturer || fallbackManufacturers.slice(0, 3).join(' / ') || ''
      ).trim(),
      marketingCompany: String(parsed?.marketingCompany || '').trim(),
      countryOfOrigin: pickTr('countryOfOrigin', rawFieldsToTranslate.countryOfOrigin || ''),
      registrationNumber: String(
        parsed?.registrationNumber || sfdaMeta?.registrationNumber || ''
      ).trim(),
      price: String(parsed?.price || officialSfdaPrice || '').trim(),
      currency: String(
        parsed?.currency || (officialSfdaPrice ? sfdaMeta?.currency || 'SAR' : '')
      ).trim(),
      pharmacistNotes: pickTr('pharmacistNotes', rawFieldsToTranslate.pharmacistNotes || ''),
      categorySuggestion: translatedCategorySuggestion,
      suggestedAlternativesNote: pickTr(
        'suggestedAlternativesNote',
        rawFieldsToTranslate.suggestedAlternativesNote || ''
      ),
      formulations: translatedFormulations,
      internationalBrands: translatedInternationalBrands,
      discrepancies,
      sourceAudit,
      priceReferences: priceRefs,
      recommendedAlternatives: translatedAlternatives,
      confirmedFields: Array.from(confirmedSet),
      fieldsNeedingReview: Array.from(reviewSet),
      externalSources,
      englishSections,
      sfdaPriceMeta: sfdaMeta,
      suggestedImages: dailyMed.images,
      aiProviderMeta: aiMeta,
      translationMeta: trBatch.meta,
      confidence: computedConfidence,
      confidenceScore,
      confidenceReason:
        String(parsed?.confidenceReason || '').trim() ||
        `تم تجميع البيانات من ${succeededApiCount} مصادر علمية مفتوحة ومعالجتها عبر Gemini.`,
      researchedAt: new Date().toISOString(),
    };

    GENERIC_RESEARCH_CACHE.set(cacheKey, researchResponse);
    return buildSmartDraftFromGenericResearch(researchResponse, options?.categories || []);
  } catch (err) {
    throw toSmartAiError(err, 'researchGenericDrugWithAi', options?.signal);
  }
}

// ---------- 7. Candidate Conversion ----------

export function importedCandidateToSmartDraft(
  candidate: ImportedDrugCandidate,
  mode: SmartRecognitionMode,
  existingCategories: Category[] = [],
  aiMeta?: AiExecutionMeta | null,
  sourceImages: SmartCapturedImage[] = []
): SmartDrugDraft {
  const suggestionFromPath: SmartCategorySuggestion | null =
    candidate.matchedExistingCategoryId || candidate.suggestedCategoryPath.length > 0
      ? {
          matchedCategoryId: candidate.matchedExistingCategoryId || null,
          matchedCategoryPath: candidate.suggestedCategoryPath.join(' ← '),
          suggestedMainAr: candidate.suggestedCategoryPath[0] || '',
          suggestedMainEn: '',
          suggestedSubAr: candidate.suggestedCategoryPath[1] || '',
          suggestedSubEn: '',
          suggestedNestedAr: candidate.suggestedCategoryPath.slice(2).join(' > '),
          suggestedNestedEn: '',
          reason: candidate.categoryReason || 'مستخرج من التحليل الذكي للمستند/النص.',
        }
      : null;

  const categorySuggestion = resolveSuggestedCategoryMatch(
    existingCategories,
    suggestionFromPath,
    {
      indications: candidate.indications,
      mechanismOfAction: candidate.mechanismOfAction,
      genericName: candidate.genericName,
      ingredients: candidate.ingredients.map((i) => i.name),
    }
  );

  const fieldSources: Record<string, FieldProvenance> = {};
  const mark = (k: string, hasVal: boolean) => {
    if (hasVal) {
      fieldSources[k] = {
        origin: 'ai_suggested',
        sourceName:
          mode === 'pdf_document'
            ? 'تحليل مستند PDF / صورة بالذكاء الاصطناعي'
            : 'تحليل النص الملصوق بالذكاء الاصطناعي',
        needsReview: true,
      };
    }
  };

  const brandName = sanitizeEnglishIdentity(candidate.brandName) || cleanText(candidate.brandName);
  const genericName =
    sanitizeEnglishIdentity(candidate.genericName) || cleanText(candidate.genericName);
  mark('brandName', Boolean(brandName));
  mark('genericName', Boolean(genericName));
  mark('dosage', Boolean(candidate.dosage));
  mark('indications', Boolean(candidate.indications));
  mark('mechanismOfAction', Boolean(candidate.mechanismOfAction));
  mark('contraindications', Boolean(candidate.contraindications));
  mark('sideEffects', Boolean(candidate.sideEffects));

  return {
    id: createDraftId(),
    recognitionMode: mode,
    confidence: candidate.confidence || 'medium',
    confidenceScore:
      candidate.confidence === 'high' ? 85 : candidate.confidence === 'low' ? 45 : 70,
    confidenceReason:
      cleanText(candidate.confidenceReason) || 'بيانات مستخرجة بالذكاء الاصطناعي وتنتظر مراجعتك.',
    brandName,
    genericName,
    ingredients: candidate.ingredients || [],
    fullComposition: cleanText(candidate.fullComposition),
    excipients: cleanText(candidate.excipients),
    packSize: cleanText(candidate.packSize),
    dosageForm: cleanText(candidate.dosageForm),
    strength: cleanText(candidate.strength),
    dosage: cleanText(candidate.dosage),
    adultDose: cleanText(candidate.adultDose),
    pediatricDose: cleanText(candidate.pediatricDose),
    weightBasedDose: cleanText(candidate.weightBasedDose),
    geriatricDose: cleanText(candidate.geriatricDose),
    renalDose: cleanText(candidate.renalDose),
    hepaticDose: cleanText(candidate.hepaticDose),
    dosingFrequency: cleanText(candidate.dosingFrequency),
    treatmentDuration: cleanText(candidate.treatmentDuration),
    maxDose: cleanText(candidate.maxDose),
    administration: cleanText(candidate.administration),
    administrationInstructions: cleanText(candidate.administrationInstructions),
    overdoseManagement: cleanText(candidate.overdoseManagement),
    mechanismOfAction: cleanText(candidate.mechanismOfAction),
    pharmacodynamics: cleanText(candidate.pharmacodynamics),
    pharmacokinetics: cleanText(candidate.pharmacokinetics),
    indications: cleanText(candidate.indications),
    contraindications: cleanText(candidate.contraindications),
    warningsAndPrecautions: cleanText(candidate.warningsAndPrecautions),
    sideEffects: cleanText(candidate.sideEffects),
    adverseReactions: cleanText(candidate.adverseReactions),
    pregnancy: cleanText(candidate.pregnancy),
    lactation: cleanText(candidate.lactation),
    pediatricUse: cleanText(candidate.pediatricUse),
    geriatricUse: cleanText(candidate.geriatricUse),
    renalImpairment: cleanText(candidate.renalImpairment),
    hepaticImpairment: cleanText(candidate.hepaticImpairment),
    overdose: cleanText(candidate.overdose),
    monitoringParameters: cleanText(candidate.monitoringParameters),
    interactions: (candidate.interactions || []) as SmartDraftInteraction[],
    manufacturer: cleanText(candidate.manufacturer),
    marketingCompany: cleanText(candidate.marketingCompany),
    countryOfOrigin: cleanText(candidate.countryOfOrigin),
    registrationNumber: cleanText(candidate.registrationNumber),
    price: cleanText(candidate.price),
    currency: cleanText(candidate.currency),
    pharmacistNotes: cleanText(candidate.pharmacistNotes),
    barcode: cleanText(candidate.barcode),
    categorySuggestion,
    suggestedAlternativesNote: '',
    images: sourceImages,
    fieldSources,
    fieldsNeedingReview: candidate.fieldsNeedingReview || [],
    externalSources: [],
    aiMeta: aiMeta || null,
    createdAt: new Date().toISOString(),
  };
}

// ---------- 8. Batch Document & Paste Analysis ----------

interface RawAiBatchResponse {
  kind?: string;
  summaryAr?: string;
  warnings?: string[];
  categories?: Array<{
    tempId?: string;
    nameAr?: string;
    nameEn?: string;
    parentTempId?: string | null;
    pathAr?: string[];
    description?: string;
  }>;
  drugs?: Array<Record<string, unknown>>;
}

function normalizeBatchDocumentResultClient(
  raw: RawAiBatchResponse | null,
  existingCategories: Category[],
  aiMeta: AiExecutionMeta | null,
  usedVisionOcr: boolean,
  extractedFrom: string
): SmartBatchImportAnalysisResult {
  const existingCats = serializeCategoriesForAi(existingCategories);
  const existingById = new Map(existingCats.map((c) => [c.id, c]));
  const existingByNorm = new Map<string, (typeof existingCats)[number]>();
  for (const c of existingCats) {
    const ar = normCat(c.nameAr);
    const en = normCat(c.nameEn);
    if (ar) existingByNorm.set(ar, c);
    if (en) existingByNorm.set(en, c);
  }

  const rawCategories = Array.isArray(raw?.categories) ? raw!.categories! : [];
  const categories: ExtractedCategoryNode[] = [];
  const tempIdSet = new Set<string>();

  for (let i = 0; i < rawCategories.length && i < 40; i++) {
    const c = rawCategories[i];
    const nameAr = cleanBoundedText(c?.nameAr, 240);
    const nameEn = cleanBoundedText(c?.nameEn, 240);
    if (!nameAr && !nameEn) continue;

    const rawId = cleanBoundedText(c?.tempId, 64) || `cat_${i + 1}`;
    const tempId = tempIdSet.has(rawId) ? `${rawId}_${i + 1}` : rawId;
    tempIdSet.add(tempId);

    const pathArRaw = Array.isArray(c?.pathAr)
      ? c.pathAr.map((p) => cleanBoundedText(p, 160)).filter(Boolean).slice(0, 5)
      : [];
    const pathAr = pathArRaw.length > 0 ? pathArRaw : [nameAr || nameEn];

    const matched =
      existingByNorm.get(normCat(nameAr)) || existingByNorm.get(normCat(nameEn)) || null;

    categories.push({
      tempId,
      nameAr: nameAr || nameEn,
      nameEn,
      parentTempId: c?.parentTempId ? cleanBoundedText(c.parentTempId, 64) : null,
      pathAr,
      description: cleanBoundedText(c?.description, 1800),
      matchedExistingId: matched?.id || null,
      selected: true,
    });
  }

  const byTempId = new Map(categories.map((c) => [c.tempId, c]));
  for (const c of categories) {
    if (c.parentTempId && (!byTempId.has(c.parentTempId) || c.parentTempId === c.tempId)) {
      c.parentTempId = null;
    }
  }

  const validSeverity = new Set(['major', 'moderate', 'minor', 'info', 'unknown']);
  const rawDrugs = Array.isArray(raw?.drugs) ? raw!.drugs! : [];
  const drugs: ImportedDrugCandidate[] = [];

  for (let i = 0; i < rawDrugs.length && i < 35; i++) {
    const d = rawDrugs[i] || {};
    const rawBrand = cleanBoundedText(d.brandName, 500);
    const rawGeneric = cleanBoundedText(d.genericName, 500);
    const rawIngredients = Array.isArray(d.ingredients) ? d.ingredients : [];

    const ingredients: SmartDraftIngredient[] = rawIngredients
      .map((item) => {
        const obj = (item || {}) as Record<string, unknown>;
        return {
          name: cleanBoundedText(obj.name, 200),
          strength: cleanBoundedText(obj.strength, 80),
          unit: cleanBoundedText(obj.unit, 40) || undefined,
          percentage: cleanBoundedText(obj.percentage, 40) || undefined,
        };
      })
      .filter((x) => x.name.length > 0)
      .slice(0, 12);

    const genericName =
      sanitizeEnglishIdentityField(rawGeneric) ||
      rawGeneric ||
      (ingredients[0]?.name ? ingredients.map((x) => x.name).join(' / ').slice(0, 480) : '');
    const brandName = sanitizeEnglishIdentityField(rawBrand) || rawBrand;

    if (!brandName && !genericName && ingredients.length === 0) continue;

    const interactions: SmartDraftInteraction[] = (
      Array.isArray(d.interactions) ? d.interactions : []
    )
      .map((ix) => {
        const obj = (ix || {}) as Record<string, unknown>;
        const sub = cleanBoundedText(obj.interactingSubstance, 200);
        const desc = cleanBoundedText(obj.description, 1500);
        if (!sub || !desc) return null;
        const sevRaw = String(obj.severity || 'moderate');
        return {
          interactingSubstance: sub,
          severity: (validSeverity.has(sevRaw) ? sevRaw : 'moderate') as
            | 'major'
            | 'moderate'
            | 'minor'
            | 'info'
            | 'unknown',
          description: desc,
          mechanism: cleanBoundedText(obj.mechanism, 800) || undefined,
          effect: cleanBoundedText(obj.effect, 800) || undefined,
          recommendation: cleanBoundedText(obj.recommendation, 800) || undefined,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .slice(0, 12);

    const suggestedCategoryPath = Array.isArray(d.suggestedCategoryPath)
      ? d.suggestedCategoryPath.map((s) => cleanBoundedText(s, 140)).filter(Boolean).slice(0, 5)
      : [];

    let matchedExistingCategoryId: string | null = null;
    if (
      typeof d.matchedExistingCategoryId === 'string' &&
      existingById.has(d.matchedExistingCategoryId)
    ) {
      matchedExistingCategoryId = d.matchedExistingCategoryId;
    } else if (suggestedCategoryPath.length > 0) {
      for (let idx = suggestedCategoryPath.length - 1; idx >= 0; idx--) {
        const hit = existingByNorm.get(normCat(suggestedCategoryPath[idx]));
        if (hit) {
          matchedExistingCategoryId = hit.id;
          break;
        }
      }
    }

    const matchedCategoryTempId =
      typeof d.matchedCategoryTempId === 'string' && byTempId.has(d.matchedCategoryTempId)
        ? d.matchedCategoryTempId
        : null;

    const confRaw = String(d.confidence || 'medium');
    const confidence: ConfidenceLevel =
      confRaw === 'high' || confRaw === 'low' ? confRaw : 'medium';

    const priceClean = cleanBoundedText(d.price, 60).replace(/[^0-9.]/g, '');

    drugs.push({
      tempId: `drug_${i + 1}_${Date.now().toString(36)}`,
      brandName,
      genericName,
      ingredients,
      fullComposition: cleanBoundedText(d.fullComposition, 2000),
      excipients: cleanBoundedText(d.excipients, 2000),
      packSize: cleanBoundedText(d.packSize, 160),
      dosageForm: cleanBoundedText(d.dosageForm, 160),
      strength: cleanBoundedText(d.strength, 160),
      dosage: cleanBoundedText(d.dosage, 4500),
      adultDose: cleanBoundedText(d.adultDose, 3000),
      pediatricDose: cleanBoundedText(d.pediatricDose, 3000),
      weightBasedDose: cleanBoundedText(d.weightBasedDose, 2000),
      geriatricDose: cleanBoundedText(d.geriatricDose, 2000),
      renalDose: cleanBoundedText(d.renalDose, 2000),
      hepaticDose: cleanBoundedText(d.hepaticDose, 2000),
      dosingFrequency: cleanBoundedText(d.dosingFrequency, 500),
      treatmentDuration: cleanBoundedText(d.treatmentDuration, 500),
      maxDose: cleanBoundedText(d.maxDose, 500),
      administration: cleanBoundedText(d.administration, 1500),
      administrationInstructions: cleanBoundedText(d.administrationInstructions, 2000),
      overdoseManagement: cleanBoundedText(d.overdoseManagement, 3000),
      mechanismOfAction: cleanBoundedText(d.mechanismOfAction, 5000),
      pharmacodynamics: cleanBoundedText(d.pharmacodynamics, 5000),
      pharmacokinetics: cleanBoundedText(d.pharmacokinetics, 5000),
      indications: cleanBoundedText(d.indications, 5000),
      contraindications: cleanBoundedText(d.contraindications, 5000),
      warningsAndPrecautions: cleanBoundedText(d.warningsAndPrecautions, 5000),
      sideEffects: cleanBoundedText(d.sideEffects, 5000),
      adverseReactions: cleanBoundedText(d.adverseReactions, 5000),
      pregnancy: cleanBoundedText(d.pregnancy, 2500),
      lactation: cleanBoundedText(d.lactation, 2500),
      pediatricUse: cleanBoundedText(d.pediatricUse, 2500),
      geriatricUse: cleanBoundedText(d.geriatricUse, 2500),
      renalImpairment: cleanBoundedText(d.renalImpairment, 2500),
      hepaticImpairment: cleanBoundedText(d.hepaticImpairment, 2500),
      overdose: cleanBoundedText(d.overdose, 3000),
      monitoringParameters: cleanBoundedText(d.monitoringParameters, 3000),
      interactions,
      manufacturer: cleanBoundedText(d.manufacturer, 240),
      marketingCompany: cleanBoundedText(d.marketingCompany, 240),
      countryOfOrigin: cleanBoundedText(d.countryOfOrigin, 160),
      registrationNumber: cleanBoundedText(d.registrationNumber, 120),
      price: priceClean,
      currency: priceClean ? cleanBoundedText(d.currency, 16) || 'SAR' : '',
      pharmacistNotes: cleanBoundedText(d.pharmacistNotes, 4000),
      barcode: cleanBoundedText(d.barcode, 120).replace(/\s+/g, ''),
      suggestedCategoryPath,
      matchedCategoryTempId,
      matchedExistingCategoryId,
      categoryReason: cleanBoundedText(d.categoryReason, 400),
      confidence,
      confidenceReason: cleanBoundedText(d.confidenceReason, 400),
      selected: true,
    });
  }

  let kind: BatchImportKind = 'drug_list';
  if (raw?.kind === 'single_drug' && drugs.length === 1 && categories.length <= 1) {
    kind = 'single_drug';
  } else if (raw?.kind === 'category_tree' || (categories.length > 0 && drugs.length === 0)) {
    kind = 'category_tree';
  } else if (drugs.length === 1 && categories.length === 0) {
    kind = 'single_drug';
  }

  const warnings = Array.isArray(raw?.warnings)
    ? raw!.warnings!.map((w) => cleanBoundedText(w, 400)).filter(Boolean).slice(0, 10)
    : [];

  return {
    kind,
    summaryAr:
      cleanBoundedText(raw?.summaryAr, 600) ||
      `تم استخراج ${drugs.length} دواء و${categories.length} تصنيف للمراجعة قبل الاعتماد.`,
    categories,
    drugs,
    warnings,
    aiMeta,
    extractedFrom,
    usedVisionOcr,
  };
}

async function analyzeDocumentOrPasteDirect(params: {
  sourceKind: 'document' | 'paste';
  fileName?: string;
  rawText: string;
  images?: Array<{ mimeType: string; dataBase64: string; label?: string }>;
  existingCategories: Category[];
  signal?: AbortSignal;
}): Promise<SmartBatchImportAnalysisResult> {
  const images = (params.images || [])
    .filter((img) => img && typeof img.dataBase64 === 'string' && img.dataBase64.length > 20)
    .slice(0, 6);
  const rawText = cleanBoundedText(params.rawText, 42_000);

  if (!rawText && images.length === 0) {
    throw new SmartAiRequestError('لا يوجد محتوى نصي أو صفحات صور لتحليلها.', {
      code: 'EMPTY_CONTENT',
      httpStatus: 400,
    });
  }

  const existingCats = serializeCategoriesForAi(params.existingCategories);
  const existingCatLines =
    existingCats.length > 0
      ? existingCats
          .map((c) => `- id="${c.id}" | pathAr="${c.pathAr || c.nameAr}" | pathEn="${c.pathEn || c.nameEn}"`)
          .join('\n')
      : 'None yet.';

  const prompt = `
You are a senior clinical pharmacology archivist & pharmacy data engineer.
Analyze the provided ${params.sourceKind === 'document' ? `document "${params.fileName || 'uploaded file'}" (text and/or scanned page images)` : 'pasted medical/pharmacology text'} and extract clean, structured Pharmacology encyclopedia records.

CRITICAL STRUCTURAL CLASSIFICATION RULES:
1. STRICT SEPARATION BETWEEN CATEGORIES AND DRUGS:
   - "categories": ONLY therapeutic classes, pharmacological groups, organ systems, or hierarchical sections (Main -> Sub -> Sub3 -> Sub4 -> Level5, max depth 5). NEVER put a specific commercial drug or generic formulation into "categories", and NEVER emit a therapeutic class overview inside "drugs".
   - "drugs": ONLY concrete medications / pharmaceutical products / active drug monographs.
2. Determine "kind":
   - "single_drug": 1 specific drug monograph/leaflet/product.
   - "drug_list": multiple drugs.
   - "category_tree": primarily pharmacological classifications/groups (with or without drugs).
3. HIERARCHICAL TREE LINKING:
   - Use "tempId" (e.g. "cat_1", "cat_2") and "parentTempId" (null for root categories) AND "pathAr" array (up to 5 levels).
   - On each drug, set "suggestedCategoryPath" and "matchedCategoryTempId" OR "matchedExistingCategoryId".
4. SCIENTIFIC PRECISION & LANGUAGE:
   - Keep "brandName" and "genericName" in standard clean English spelling.
   - Write clinical explanations and category "nameAr"/"description" in accurate pharmacist Arabic.
   - NEVER fabricate barcodes, prices, registration numbers, or manufacturers that do not appear in the source.
   - Up to max 35 drugs cleanly.

EXISTING DATABASE CATEGORIES:
${existingCatLines}

${rawText ? `EXTRACTED / PASTED CONTENT:\n"""\n${rawText}\n"""` : 'Analyze all attached page images carefully (read tables, headers, hierarchies, and drug details via OCR).'}

Output ONLY a single valid JSON object (no markdown fences):
{
  "kind": "single_drug" | "drug_list" | "category_tree",
  "summaryAr": "ملخص عربي مختصر لما تم استخراجه",
  "warnings": ["أي ملاحظات أو نواقص"],
  "categories": [
    {
      "tempId": "cat_1",
      "nameAr": "اسم التصنيف بالعربية",
      "nameEn": "Category English Name",
      "parentTempId": null,
      "pathAr": ["اسم التصنيف بالعربية"],
      "description": "وصف مختصر للتصنيف"
    }
  ],
  "drugs": [
    {
      "brandName": "Clean English brand name or empty",
      "genericName": "Clean English generic name",
      "ingredients": [{ "name": "Ingredient", "strength": "500", "unit": "mg" }],
      "fullComposition": "",
      "excipients": "",
      "packSize": "",
      "dosageForm": "",
      "strength": "",
      "dosage": "",
      "adultDose": "",
      "pediatricDose": "",
      "weightBasedDose": "",
      "geriatricDose": "",
      "renalDose": "",
      "hepaticDose": "",
      "dosingFrequency": "",
      "treatmentDuration": "",
      "maxDose": "",
      "administration": "",
      "administrationInstructions": "",
      "overdoseManagement": "",
      "mechanismOfAction": "",
      "pharmacodynamics": "",
      "pharmacokinetics": "",
      "indications": "",
      "contraindications": "",
      "warningsAndPrecautions": "",
      "sideEffects": "",
      "adverseReactions": "",
      "pregnancy": "",
      "lactation": "",
      "pediatricUse": "",
      "geriatricUse": "",
      "renalImpairment": "",
      "hepaticImpairment": "",
      "overdose": "",
      "monitoringParameters": "",
      "interactions": [
        {
          "interactingSubstance": "English substance name",
          "severity": "major|moderate|minor|info",
          "description": "Arabic concise description",
          "mechanism": "",
          "effect": "",
          "recommendation": ""
        }
      ],
      "manufacturer": "",
      "marketingCompany": "",
      "countryOfOrigin": "",
      "registrationNumber": "",
      "price": "",
      "currency": "",
      "pharmacistNotes": "",
      "barcode": "",
      "suggestedCategoryPath": ["المجموعة الرئيسية", "المجموعة الفرعية"],
      "matchedCategoryTempId": "cat_1 or null",
      "matchedExistingCategoryId": "exact existing id or null",
      "categoryReason": "سبب التصنيف",
      "confidence": "high|medium|low",
      "confidenceReason": ""
    }
  ]
}
`.trim();

  const systemPrompt =
    'You are an expert pharmacology data extraction engine. Output strictly valid JSON matching the requested schema. Strictly separate pharmacological categories from individual drugs.';

  const res =
    images.length > 0
      ? await runGeminiVisionJson<RawAiBatchResponse>({
          images: images.map((im) => ({
            mimeType: im.mimeType || 'image/jpeg',
            dataBase64: im.dataBase64,
          })),
          systemPrompt,
          userPrompt: prompt,
          timeoutMs: 65_000,
          signal: params.signal,
          operationName: 'analyzeDocumentWithAi:vision',
        })
      : await runGeminiTextJson<RawAiBatchResponse>({
          systemPrompt,
          userPrompt: prompt,
          timeoutMs: 55_000,
          signal: params.signal,
          operationName: `${params.sourceKind === 'document' ? 'analyzeDocumentWithAi' : 'parsePastedContentWithAi'}:text`,
        });

  return normalizeBatchDocumentResultClient(
    res.data,
    params.existingCategories,
    res.meta,
    images.length > 0,
    params.sourceKind === 'document' ? params.fileName || 'مستند' : 'محتوى ملصوق'
  );
}

export async function analyzeDocumentWithAi(params: {
  extractedText: string;
  pageImages: Array<{ mimeType: string; dataBase64: string; label?: string }>;
  fileName: string;
  categories?: Category[];
  enginePreference?: AiEnginePreference;
  preferredModelId?: string | 'auto';
  signal?: AbortSignal;
}): Promise<SmartBatchImportAnalysisResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new SmartAiRequestError(
      'أنت غير متصل بالإنترنت حالياً. يرجى الاتصال بالإنترنت لتحليل الملف بالذكاء الاصطناعي.',
      { code: 'OFFLINE', httpStatus: 0 }
    );
  }
  try {
    return await analyzeDocumentOrPasteDirect({
      sourceKind: 'document',
      fileName: params.fileName,
      rawText: params.extractedText,
      images: params.pageImages,
      existingCategories: params.categories || [],
      signal: params.signal,
    });
  } catch (err) {
    throw toSmartAiError(err, 'analyzeDocumentWithAi', params.signal);
  }
}

export async function parsePastedContentWithAi(params: {
  rawText: string;
  categories?: Category[];
  enginePreference?: AiEnginePreference;
  preferredModelId?: string | 'auto';
  signal?: AbortSignal;
}): Promise<SmartBatchImportAnalysisResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new SmartAiRequestError(
      'أنت غير متصل بالإنترنت حالياً. يرجى الاتصال بالإنترنت لتحليل النص الملصوق.',
      { code: 'OFFLINE', httpStatus: 0 }
    );
  }
  try {
    return await analyzeDocumentOrPasteDirect({
      sourceKind: 'paste',
      rawText: params.rawText,
      existingCategories: params.categories || [],
      signal: params.signal,
    });
  } catch (err) {
    throw toSmartAiError(err, 'parsePastedContentWithAi', params.signal);
  }
}

// ---------- 9. Complete Existing Drug Profile ----------

export async function completeDrugProfileWithAi(params: {
  drug: {
    brandName?: string;
    genericName?: string;
    ingredients?: SmartDraftIngredient[];
    dosageForm?: string;
    strength?: string;
    packSize?: string;
    manufacturer?: string;
    barcode?: string;
  };
  missingFields: string[];
  categories?: Category[];
  enginePreference?: AiEnginePreference;
  preferredModelId?: string | 'auto';
  signal?: AbortSignal;
}): Promise<DrugProfileCompletionResponse> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new SmartAiRequestError(
      'أنت غير متصل بالإنترنت حالياً. يرجى الاتصال بالإنترنت لإكمال ملف الدواء بالذكاء الاصطناعي.',
      { code: 'OFFLINE', httpStatus: 0 }
    );
  }

  const missingSet = new Set(
    (params.missingFields || [])
      .map((f) => String(f || '').trim())
      .filter((f) => f && f !== 'images' && f !== 'barcode')
  );

  if (missingSet.size === 0) {
    return {
      status: 'ok',
      identitySummaryAr: 'جميع الحقول المستهدفة مكتملة بالفعل.',
      identityConfirmed: true,
      suggestions: [],
      sources: [],
      aiProviderMeta: null,
      checkedMissingCount: 0,
      warnings: [],
    };
  }

  try {
    const brandName = cleanBoundedText(params.drug.brandName, 200);
    const genericName = cleanBoundedText(params.drug.genericName, 200);
    const strength = cleanBoundedText(params.drug.strength, 100);
    const dosageForm = cleanBoundedText(params.drug.dosageForm, 100);
    const manufacturer = cleanBoundedText(params.drug.manufacturer, 150);
    const barcode = cleanBoundedText(params.drug.barcode, 128);
    const ingSummary = (params.drug.ingredients || [])
      .map((i) => `${i.name}${i.strength ? ` ${i.strength}${i.unit ? ` ${i.unit}` : ''}` : ''}`)
      .filter(Boolean)
      .join(' + ');

    const queryName = genericName || params.drug.ingredients?.[0]?.name || brandName;
    const identityLabel = [genericName || ingSummary || brandName, strength, dosageForm, manufacturer]
      .filter(Boolean)
      .join(' · ');

    const [fdaSettled, sfdaSettled, medlineSettled, pubmedSettled] = await Promise.allSettled([
      barcode
        ? queryOpenFdaByBarcode(barcode).then((m) =>
            m || (queryName ? queryOpenFdaByName(queryName, dosageForm) : null)
          )
        : queryName
          ? queryOpenFdaByName(queryName, dosageForm)
          : Promise.resolve(null),
      lookupSfdaPriceByBarcodeOrDrug({
        barcode,
        brandName,
        genericName: queryName,
        strength,
        dosageForm,
        manufacturer,
        signal: params.signal,
      }),
      queryName ? fetchRxNormAndMedlinePlusClient(queryName) : Promise.resolve({ source: null, summary: '' }),
      queryName ? fetchPubMedReferencesClient(queryName) : Promise.resolve([]),
    ]);

    const fdaMatch = fdaSettled.status === 'fulfilled' ? fdaSettled.value : null;
    const sfdaMeta = sfdaSettled.status === 'fulfilled' ? sfdaSettled.value : null;
    const medline =
      medlineSettled.status === 'fulfilled' ? medlineSettled.value : { source: null, summary: '' };
    const pubmed = pubmedSettled.status === 'fulfilled' ? pubmedSettled.value : [];

    const sources: ExternalSourceRef[] = [];
    if (fdaMatch?.url) {
      const cleanUrl = sanitizeHttpUrl(fdaMatch.url);
      if (cleanUrl) {
        sources.push({
          sourceName: 'DailyMed / U.S. FDA Label',
          sourceType: 'DailyMed',
          publicationTitle: `${fdaMatch.genericName || fdaMatch.brandName} Label`,
          url: cleanUrl,
          publishedDate: fdaMatch.effectiveDate || '',
          supportedSections: ['الاستخدامات', 'الجرعة', 'الآلية', 'الموانع والتحذيرات'],
        });
      }
    }
    if (sfdaMeta?.sourceUrl && sfdaMeta.status !== 'error') {
      const cleanUrl = sanitizeHttpUrl(sfdaMeta.sourceUrl);
      if (cleanUrl) {
        sources.push({
          sourceName: sfdaMeta.sourceName || 'هيئة الغذاء والدواء SFDA',
          sourceType: 'Other',
          publicationTitle: `${brandName || genericName} — SFDA / Pharmacy Reference`,
          url: cleanUrl,
          publishedDate: sfdaMeta.updatedAt || '',
          supportedSections: ['السعر', 'رقم التسجيل', 'الشركة المصنعة'],
        });
      }
    }
    if (medline.source?.url) {
      sources.push(medline.source);
    }
    for (const pm of pubmed) {
      if (!sources.some((s) => s.url === pm.url)) sources.push(pm);
    }

    const warnings: string[] = [];
    let fdaConflictWarning = '';
    if (fdaMatch) {
      const normInputForm = normCat(dosageForm);
      const normFdaForm = normCat(fdaMatch.dosageForm || '');
      if (
        normInputForm &&
        normFdaForm &&
        !normFdaForm.includes(normInputForm) &&
        !normInputForm.includes(normFdaForm)
      ) {
        fdaConflictWarning = `تنبيه تطابق: الشكل الدوائي في مرجع FDA (${fdaMatch.dosageForm}) قد يختلف عن المسجل (${dosageForm}).`;
        warnings.push(fdaConflictWarning);
      }
    }

    let sfdaConflictWarning = '';
    if (sfdaMeta?.product) {
      const sfdaStr = normalizeStrengthLite(sfdaMeta.product.strength || '');
      const inpStr = normalizeStrengthLite(strength);
      if (sfdaStr && inpStr && sfdaStr !== inpStr) {
        sfdaConflictWarning = `تنبيه تطابق السعر/العبوة: التركيز في نتيجة SFDA (${sfdaMeta.product.strength}) مختلف عن (${strength}).`;
        warnings.push(sfdaConflictWarning);
      }
    }

    const existingCats = serializeCategoriesForAi(params.categories || []);
    const targetKeys = Array.from(missingSet);
    const fdaExcerpt = fdaMatch
      ? `
OFFICIAL FDA/DAILYMED DATA (${fdaMatch.url}):
- Brand: ${fdaMatch.brandName}, Generic: ${fdaMatch.genericName}, Dosage Form: ${fdaMatch.dosageForm}, Route: ${fdaMatch.route}
- Manufacturer: ${fdaMatch.manufacturer}
- Inactive ingredients: ${fdaMatch.inactiveIngredientsRaw}
- How supplied / Pack: ${fdaMatch.howSuppliedRaw}
- Indications: ${fdaMatch.indicationsRaw}
- Dosage & Admin: ${fdaMatch.dosageRaw}
- Mechanism: ${fdaMatch.mechanismRaw}
- Pharmacodynamics: ${fdaMatch.pharmacodynamicsRaw}
- Pharmacokinetics: ${fdaMatch.pharmacokineticsRaw}
- Contraindications: ${fdaMatch.contraindicationsRaw}
- Warnings: ${fdaMatch.warningsRaw}
- Adverse reactions: ${fdaMatch.adverseRaw}
- Interactions: ${fdaMatch.interactionsRaw}
- Pregnancy: ${fdaMatch.pregnancyRaw}
- Lactation: ${fdaMatch.lactationRaw}
- Pediatric Use: ${fdaMatch.pediatricUseRaw}
- Geriatric Use: ${fdaMatch.geriatricUseRaw}
- Renal/Hepatic Specific Populations: ${fdaMatch.specificPopulationsRaw}
- Overdosage: ${fdaMatch.overdosageRaw}`
      : 'No exact FDA label pre-fetched.';

    const sfdaExcerpt =
      sfdaMeta && sfdaMeta.status !== 'error'
        ? `SFDA / PRICE DATA (${sfdaMeta.sourceUrl}): price=${sfdaMeta.officialPrice || ''}, currency=${sfdaMeta.currency}, reg=${sfdaMeta.registrationNumber || ''}, manufacturer=${sfdaMeta.product?.manufacturer || ''}, packSize=${sfdaMeta.product?.packSize || ''}, country=${sfdaMeta.product?.countryOfOrigin || ''}`
        : '';

    const completionPrompt = `
You are a senior clinical pharmacologist completing ONLY the missing fields of an existing drug record.

TARGET DRUG IDENTITY (MUST MATCH STRICTLY — generic name + strength + dosage form + manufacturer if given):
- Brand Name: "${brandName}"
- Generic Name: "${genericName}"
- Active Ingredients: "${ingSummary}"
- Strength: "${strength}"
- Dosage Form: "${dosageForm}"
- Pack Size: "${cleanBoundedText(params.drug.packSize, 80)}"
- Manufacturer: "${manufacturer}"
- Barcode: "${barcode}"

REQUESTED MISSING FIELD KEYS ONLY (DO NOT return keys outside this list):
${JSON.stringify(targetKeys)}

PRE-FETCHED SCIENTIFIC SOURCES:
${fdaExcerpt}
${sfdaExcerpt}
${medline.summary ? `NIH MEDLINEPLUS:\n${medline.summary}` : ''}

STRICT INSTRUCTIONS:
1. Fill ONLY keys present in REQUESTED MISSING FIELD KEYS.
2. Verify identity strictly (generic name + strength + dosage form). If a retrieved figure applies to a different strength or salt, clearly warn in "conflictWarning" and mark confidence "medium".
3. Write clinical explanations in accurate, professional Arabic medical terminology. Keep brandName / genericName in English.
4. For "categoryId", choose ONLY the exact matching id from EXISTING CATEGORIES below if clearly appropriate, otherwise omit it:
${existingCats.slice(0, 80).map((c) => `- id="${c.id}" | ${c.pathAr || c.nameAr} (${c.pathEn || c.nameEn})`).join('\n')}
5. For "ingredients", format proposedValue as JSON string or readable composition list if requested; for "interactions", return concise structured text summary per drug with severity in Arabic.
6. For "price" or "registrationNumber", ONLY propose values confirmed by official SFDA / verified pharmacy / packaging sources — NEVER guess or invent a price!
7. Attach the real "sourceName" and "sourceUrl" for each suggestion.

Output ONLY valid JSON (no markdown fences):
{
  "identityConfirmed": true,
  "warnings": [],
  "items": [
    {
      "fieldKey": "indications",
      "proposedValue": "...",
      "sourceName": "DailyMed / U.S. FDA Label",
      "sourceUrl": "https://...",
      "confidence": "high",
      "conflictWarning": "",
      "noteAr": ""
    }
  ]
}
`.trim();

    type RawCompletionPayload = {
      identityConfirmed?: boolean;
      warnings?: string[];
      items?: Array<{
        fieldKey?: string;
        proposedValue?: unknown;
        sourceName?: string;
        sourceUrl?: string;
        confidence?: string;
        conflictWarning?: string;
        noteAr?: string;
      }>;
    };

    let parsed: RawCompletionPayload | null = null;
    let aiMeta: AiExecutionMeta | null = null;
    const groundingUrls: string[] = [];

    try {
      const grounded = await runGeminiGroundedSearch<RawCompletionPayload>({
        prompt: completionPrompt,
        timeoutMs: 36_000,
        signal: params.signal,
        operationName: 'completeDrugProfileWithAi:grounded',
        sectionLabel: 'استكمال الحقول الناقصة',
      });
      for (const s of grounded.groundingSources) {
        if (s.url) {
          groundingUrls.push(s.url);
          if (!sources.some((x) => x.url === s.url)) sources.push(s);
        }
      }
      if (grounded.data && Array.isArray(grounded.data.items)) {
        parsed = grounded.data;
        aiMeta = grounded.meta;
      }
    } catch (groundErr) {
      if (groundErr instanceof DOMException && groundErr.name === 'AbortError' && params.signal?.aborted) {
        throw groundErr;
      }
      // If grounded search failed (e.g. tool conflict or quota), fall back or rethrow on auth/config errors
      if (
        groundErr instanceof ClientGeminiError &&
        (groundErr.code === 'AI_NOT_CONFIGURED' ||
          groundErr.code === 'GEMINI_AUTH_ERROR' ||
          groundErr.code === 'API_KEY_REFERRER_BLOCKED')
      ) {
        throw groundErr;
      }
    }

    if (!parsed) {
      const textRes = await runGeminiTextJson<RawCompletionPayload>({
        systemPrompt:
          'You are a senior clinical pharmacology assistant completing ONLY missing fields of a drug record strictly from evidence. Output strictly valid JSON.',
        userPrompt: completionPrompt,
        timeoutMs: 38_000,
        signal: params.signal,
        operationName: 'completeDrugProfileWithAi:textJson',
      });
      parsed = textRes.data;
      aiMeta = textRes.meta;
    }

    const rawItems = Array.isArray(parsed?.items) ? parsed!.items! : [];
    const primaryFallbackUrl = sources[0]?.url || groundingUrls[0] || '';
    const primaryFallbackSourceName =
      sources[0]?.sourceName || 'مقترح علمي موثق بالذكاء الاصطناعي';

    const seenFields = new Set<string>();
    const draftSuggestions: DrugFieldCompletionSuggestion[] = [];

    for (const item of rawItems) {
      const fieldKey = cleanBoundedText(item?.fieldKey, 64);
      if (!fieldKey || !missingSet.has(fieldKey) || seenFields.has(fieldKey)) continue;

      let proposedValue = '';
      if (typeof item.proposedValue === 'string') {
        proposedValue = item.proposedValue.trim();
      } else if (
        Array.isArray(item.proposedValue) ||
        (item.proposedValue && typeof item.proposedValue === 'object')
      ) {
        proposedValue = JSON.stringify(item.proposedValue);
      }

      if (!proposedValue) continue;
      if (fieldKey === 'brandName' || fieldKey === 'genericName') {
        proposedValue = sanitizeEnglishIdentityField(proposedValue) || proposedValue.slice(0, 480);
      }
      if (fieldKey === 'price') {
        proposedValue = proposedValue.replace(/[^0-9.]/g, '');
        if (!proposedValue) continue;
      }

      seenFields.add(fieldKey);
      const cleanUrl = sanitizeHttpUrl(item.sourceUrl || '') || primaryFallbackUrl;
      const confRaw = String(item.confidence || 'medium');
      const confidence: ConfidenceLevel =
        confRaw === 'high' || confRaw === 'low' ? confRaw : 'medium';

      const autoConflict = ['price', 'registrationNumber', 'packSize', 'manufacturer'].includes(
        fieldKey
      )
        ? sfdaConflictWarning
        : fdaConflictWarning;

      draftSuggestions.push({
        fieldKey,
        fieldLabelAr: DRUG_FIELD_ARABIC_LABELS[fieldKey] || fieldKey,
        proposedValue: proposedValue.slice(0, 9500),
        sourceName: cleanBoundedText(item.sourceName, 160) || primaryFallbackSourceName,
        sourceUrl: cleanUrl,
        sourceDate: fdaMatch?.effectiveDate || sfdaMeta?.updatedAt || undefined,
        confidence,
        conflictWarning: cleanBoundedText(item.conflictWarning, 400) || autoConflict || undefined,
        noteAr: cleanBoundedText(item.noteAr, 400) || undefined,
      });
    }

    if (missingSet.has('price') && !seenFields.has('price') && sfdaMeta?.officialPrice) {
      draftSuggestions.push({
        fieldKey: 'price',
        fieldLabelAr: DRUG_FIELD_ARABIC_LABELS.price,
        proposedValue: sfdaMeta.officialPrice,
        sourceName: sfdaMeta.sourceName || 'هيئة الغذاء والدواء SFDA',
        sourceUrl: sanitizeHttpUrl(sfdaMeta.sourceUrl || ''),
        sourceDate: sfdaMeta.updatedAt || undefined,
        confidence: sfdaConflictWarning ? 'medium' : 'high',
        conflictWarning: sfdaConflictWarning || undefined,
      });
      seenFields.add('price');
    }
    if (
      missingSet.has('registrationNumber') &&
      !seenFields.has('registrationNumber') &&
      sfdaMeta?.registrationNumber
    ) {
      draftSuggestions.push({
        fieldKey: 'registrationNumber',
        fieldLabelAr: DRUG_FIELD_ARABIC_LABELS.registrationNumber,
        proposedValue: sfdaMeta.registrationNumber,
        sourceName: sfdaMeta.sourceName || 'هيئة الغذاء والدواء SFDA',
        sourceUrl: sanitizeHttpUrl(sfdaMeta.sourceUrl || ''),
        sourceDate: sfdaMeta.updatedAt || undefined,
        confidence: sfdaConflictWarning ? 'medium' : 'high',
        conflictWarning: sfdaConflictWarning || undefined,
      });
      seenFields.add('registrationNumber');
    }

    const nonTranslatedKeys = new Set([
      'brandName',
      'genericName',
      'categoryId',
      'price',
      'registrationNumber',
      'ingredients',
      'interactions',
    ]);
    const toTranslate: Record<string, string> = {};
    for (const sug of draftSuggestions) {
      if (
        !nonTranslatedKeys.has(sug.fieldKey) &&
        /[A-Za-z]{4,}/.test(sug.proposedValue) &&
        !/[\u0600-\u06FF]{4,}/.test(sug.proposedValue)
      ) {
        toTranslate[sug.fieldKey] = sug.proposedValue;
      }
    }
    if (Object.keys(toTranslate).length > 0) {
      try {
        const trRes = await autoTranslateDrugFieldsBatchClient({
          fields: toTranslate,
          protectedTerms: [brandName, genericName],
        });
        for (const sug of draftSuggestions) {
          if (trRes.translated[sug.fieldKey]) {
            sug.proposedValue = trRes.translated[sug.fieldKey];
          }
        }
      } catch {
        // Keep original text if translation fails
      }
    }

    const parsedWarnings = Array.isArray(parsed?.warnings)
      ? parsed!.warnings!.map((w) => cleanBoundedText(w, 400)).filter(Boolean)
      : [];

    return {
      status: 'ok',
      identitySummaryAr: identityLabel || 'ملف الدواء الحالي',
      identityConfirmed: parsed?.identityConfirmed !== false,
      suggestions: draftSuggestions,
      sources,
      aiProviderMeta: aiMeta,
      checkedMissingCount: targetKeys.length,
      warnings: Array.from(new Set([...warnings, ...parsedWarnings])).slice(0, 8),
    };
  } catch (err) {
    throw toSmartAiError(err, 'completeDrugProfileWithAi', params.signal);
  }
}

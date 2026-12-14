import type { Category, ImageCategory } from '../types/pharmacology';
import type {
  AiEnginePreference,
  AiExecutionMeta,
  AutoTranslationMeta,
  ConfidenceLevel,
  DrugProfileCompletionResponse,
  ExternalSourceRef,
  FetchedProductImageCandidate,
  FieldOrigin,
  FieldProvenance,
  FreeAiRouterSnapshot,
  FreeProviderId,
  GenericInternationalBrand,
  GenericPriceReference,
  GenericRecommendedAlternative,
  GenericReferenceDiscrepancy,
  GenericResearchFormulation,
  GenericSourceAuditEntry,
  ImportedDrugCandidate,
  RoutingStrategy,
  SfdaPriceLookupResult,
  SingleProviderTestResult,
  SmartAnalysisStage,
  SmartBatchImportAnalysisResult,
  SmartCapturedImage,
  SmartCategorySuggestion,
  SmartDraftIngredient,
  SmartDraftInteraction,
  SmartDrugDraft,
  SmartRecognitionMode,
} from '../types/smartEntry';
import type { ParsedGS1Data } from './gs1Parser';
import {
  resolveSuggestedCategoryMatch,
  serializeCategoriesForAi,
} from './smartCategoryMatcher';
import { sfdaResultToMeta } from './sfdaPriceTracker';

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
    this.technicalDetails = meta.technicalDetails || '';
  }
}

function createDraftId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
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

function sanitizeEnglishIdentity(raw?: string | null, fallback = ''): string {
  const strip = (val?: string | null) => {
    const s = typeof val === 'string' ? val.trim() : '';
    if (!s) return '';
    const cleaned = s
      .replace(/\([^)]*[\u0600-\u06FF][^)]*\)/g, ' ')
      .replace(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+/g, ' ')
      .replace(/[،؛؟]/g, ' ')
      .replace(/(?:^|\s)[\/\\|+,;-]+\s*$/g, '')
      .replace(/^\s*[\/\\|+,;-]+(?:\s|$)/g, '')
      .replace(/\s*\/\s*\/\s*/g, ' / ')
      .replace(/\s{2,}/g, ' ')
      .trim();
    return /[A-Za-z]/.test(cleaned) ? cleaned : '';
  };
  return strip(raw) || strip(fallback) || '';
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
      .map((i) =>
        [i.name, i.strength, i.unit, i.percentage].filter(Boolean).join(' ')
      )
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

  // Dosage fields (leaflet or external/AI)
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

  // Clinical fields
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
    translationMeta: response.translationMeta || (clin as (ServerClinicalEnrichment & { translationMeta?: AutoTranslationMeta | null }) | null)?.translationMeta || null,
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
  const genericName = sanitizeEnglishIdentity(product?.genericName) || sanitizeEnglishIdentity(clin?.genericName);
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
    translationMeta: response.translationMeta || (clin as (ServerClinicalEnrichment & { translationMeta?: AutoTranslationMeta | null }) | null)?.translationMeta || null,
    createdAt: new Date().toISOString(),
  };
}

const MAX_RAW_FILE_BYTES = 20 * 1024 * 1024; // 20 MB
const AI_FETCH_TIMEOUT_MS = 60_000;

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
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  // WEBP: RIFF....WEBP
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
  // GIF87a / GIF89a
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return 'image/gif';
  }
  // BMP
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return 'image/bmp';
  }
  // HEIC / HEIF / AVIF ftyp box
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
  return blobToDataUrl(safeBlob);
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة'));
    reader.readAsDataURL(blob);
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

  // Read bytes eagerly via FileReader so Android Gallery content:// URI cannot expire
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

  // Decode and normalize on canvas (fixes HEIC/BMP/EXIF rotation/oversized camera shots)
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

  // Keep clean small PNG/WEBP/JPEG untouched when no resize or compression needed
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

function linkAbortSignals(externalSignal?: AbortSignal, timeoutMs = AI_FETCH_TIMEOUT_MS): {
  controller: AbortController;
  didTimeout: () => boolean;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    controller,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

interface AiErrorPayload {
  error?: string;
  code?: string;
  httpStatus?: number;
  apiStatus?: string;
  quotaScope?: SmartQuotaScope;
  quotaId?: string;
  quotaLimit?: string;
  retryAfterSeconds?: number | null;
  reason?: string;
}

function parseRetryAfterHeader(res: Response): number | null {
  const raw = res.headers.get('Retry-After');
  if (!raw) return null;
  const num = Number(raw);
  if (Number.isFinite(num) && num > 0) {
    return Math.ceil(num);
  }
  const dateMs = Date.parse(raw);
  if (Number.isFinite(dateMs)) {
    const diffSec = Math.ceil((dateMs - Date.now()) / 1000);
    return diffSec > 0 ? diffSec : null;
  }
  return null;
}

function buildSmartAiError(res: Response, payload: AiErrorPayload, fallbackMsg: string): SmartAiRequestError {
  const retryHeaderSec = parseRetryAfterHeader(res);
  const retryAfterSeconds =
    typeof payload.retryAfterSeconds === 'number' && payload.retryAfterSeconds > 0
      ? payload.retryAfterSeconds
      : retryHeaderSec;
  const effectiveStatus = payload.httpStatus ?? res.status;
  const effectiveCode = payload.code || `HTTP_${res.status}`;
  const technicalParts = [
    `HTTP Status: ${effectiveStatus}`,
    `Code: ${effectiveCode}`,
    payload.apiStatus ? `API Status: ${payload.apiStatus}` : '',
    payload.reason ? `Reason: ${payload.reason}` : '',
  ].filter(Boolean);

  return new SmartAiRequestError(payload.error || fallbackMsg, {
    code: effectiveCode,
    httpStatus: effectiveStatus,
    apiStatus: payload.apiStatus || '',
    retryAfterSeconds,
    quotaScope: payload.quotaScope || 'unknown',
    quotaId: payload.quotaId || '',
    quotaLimit: payload.quotaLimit || '',
    technicalDetails: technicalParts.join(' | '),
  });
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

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

  const encodedImages = await Promise.all(
    images.map(async (img) => {
      const prepared = await prepareImageForAi(img);
      return {
        mimeType: prepared.mimeType,
        dataBase64: prepared.dataBase64,
        label: img.caption || img.category,
      };
    })
  );

  const requestBody = JSON.stringify({
    images: encodedImages,
    hintBarcode: options?.hintBarcode || '',
    includeClinicalLookup: options?.includeClinicalLookup ?? true,
    existingCategories: options?.categories ? serializeCategoriesForAi(options.categories) : [],
    enginePreference: options?.enginePreference || 'auto',
    preferredModelId: options?.preferredModelId || 'auto',
  });

  const maxAttempts = 2;
  let lastError: SmartAiRequestError | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const { controller, didTimeout, cleanup } = linkAbortSignals(options?.signal, AI_FETCH_TIMEOUT_MS);

    let res: Response;
    try {
      res = await fetch('/api/ai/analyze-drug-images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: requestBody,
      });
    } catch (err) {
      cleanup();
      if (options?.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      if (didTimeout() || (err instanceof DOMException && err.name === 'AbortError')) {
        throw new SmartAiRequestError(
          'انتهت مهلة تحليل الصورة (60 ثانية) بسبب بطء الشبكة أو ضغط الخادم. تم الاحتفاظ بصورك لتتمكن من إعادة المحاولة.',
          { code: 'AI_TIMEOUT', httpStatus: 504 }
        );
      }
      throw new SmartAiRequestError(
        'تعذر الاتصال بخادم التحليل الذكي. تم الاحتفاظ بصورك بأمان لتتمكن من إعادة المحاولة أو الإدخال اليدوي.',
        { code: 'NETWORK_ERROR', httpStatus: 0 }
      );
    }
    cleanup();

    const payload = (await res.json().catch(() => ({}))) as Partial<ServerImageAnalysisResponse> &
      AiErrorPayload;

    if (!res.ok) {
      const errObj = buildSmartAiError(
        res,
        payload,
        'حدث خطأ أثناء تحليل الصور بالذكاء الاصطناعي. يمكنك إعادة المحاولة.'
      );
      lastError = errObj;

      // Safe exponential backoff respecting Retry-After ONLY for short per-minute rate limits
      const isShortRateLimit =
        errObj.httpStatus === 429 &&
        errObj.quotaScope !== 'daily_exhausted' &&
        (errObj.retryAfterSeconds === null || errObj.retryAfterSeconds <= 15);

      if (isShortRateLimit && attempt < maxAttempts) {
        const waitSec = errObj.retryAfterSeconds ?? Math.min(10, 2 * attempt);
        options?.onRateLimitWait?.(waitSec);
        await sleepAbortable(waitSec * 1000 + Math.round(Math.random() * 350), options?.signal);
        continue;
      }

      throw errObj;
    }

    options?.onStageChange?.('extracting');

    if (payload.status === 'unclear_image' || payload.status === 'not_a_drug') {
      return {
        kind: 'unclear',
        isDrugPackage: Boolean(payload.packaging?.isDrugPackage),
        message:
          payload.packaging?.clarityIssue?.trim() ||
          'الصورة غير واضحة أو لا تُظهر عبوة دواء مقروءة. يرجى اختيار صورة أوضح في إضاءة جيدة.',
      };
    }

    const draft = buildSmartDraftFromImageResponse(
      payload as ServerImageAnalysisResponse,
      images,
      mode,
      options?.hintBarcode || '',
      options?.categories || []
    );

    options?.onStageChange?.('completed');

    return {
      kind: 'ok',
      draft,
    };
  }

  throw lastError || new SmartAiRequestError('تعذر إتمام التحليل الذكي حالياً.', { httpStatus: 500 });
}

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
  const requestBody = JSON.stringify({
    rawBarcode,
    primaryCode,
    ean13Equivalent: parsedGS1?.ean13Equivalent || '',
    existingCategories: options?.categories ? serializeCategoriesForAi(options.categories) : [],
    enginePreference: options?.enginePreference || 'auto',
    preferredModelId: options?.preferredModelId || 'auto',
  });

  const maxAttempts = 2;
  let lastError: SmartAiRequestError | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const { controller, didTimeout, cleanup } = linkAbortSignals(options?.signal, AI_FETCH_TIMEOUT_MS);

    let res: Response;
    try {
      res = await fetch('/api/ai/analyze-barcode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: requestBody,
      });
    } catch (err) {
      cleanup();
      if (options?.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      if (didTimeout() || (err instanceof DOMException && err.name === 'AbortError')) {
        throw new SmartAiRequestError(
          'انتهت مهلة التحقق من الباركود. يمكنك إعادة المحاولة أو الانتقال للتعرف بصورة العبوة.',
          { code: 'AI_TIMEOUT', httpStatus: 504 }
        );
      }
      throw new SmartAiRequestError(
        'تعذر الاتصال بخدمة التعرف على الباركود. يمكنك إعادة المحاولة أو الانتقال للتعرف بصورة العبوة أو الإدخال اليدوي.',
        { code: 'NETWORK_ERROR', httpStatus: 0 }
      );
    }
    cleanup();

    const payload = (await res.json().catch(() => ({}))) as Partial<ServerBarcodeAnalysisResponse> &
      AiErrorPayload;

    if (!res.ok) {
      const errObj = buildSmartAiError(
        res,
        payload,
        'تعذر التحقق من الباركود عبر الإنترنت. يمكنك التعرف بصورة العبوة أو الإدخال اليدوي.'
      );
      lastError = errObj;

      const isShortRateLimit =
        errObj.httpStatus === 429 &&
        errObj.quotaScope !== 'daily_exhausted' &&
        (errObj.retryAfterSeconds === null || errObj.retryAfterSeconds <= 15);

      if (isShortRateLimit && attempt < maxAttempts) {
        const waitSec = errObj.retryAfterSeconds ?? Math.min(10, 2 * attempt);
        options?.onRateLimitWait?.(waitSec);
        await sleepAbortable(waitSec * 1000 + Math.round(Math.random() * 350), options?.signal);
        continue;
      }

      throw errObj;
    }

    if (payload.status !== 'identified' || !payload.product) {
      return {
        kind: 'unknown',
        barcode: primaryCode,
        message:
          payload.confidenceReason ||
          'لم يتم التعرف على هذا الباركود تلقائياً في قواعد البيانات الموثوقة. يمكنك الانتقال إلى التعرف بصورة العبوة.',
      };
    }

    return {
      kind: 'identified',
      draft: buildSmartDraftFromBarcodeResponse(
        payload as ServerBarcodeAnalysisResponse,
        primaryCode,
        options?.categories || []
      ),
    };
  }

  throw lastError || new SmartAiRequestError('تعذر التحقق من الباركود حالياً.', { httpStatus: 500 });
}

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

  const res = await fetch('/api/ai/retry-missing-fields', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: options?.signal,
    body: JSON.stringify({
      brandName: draft.brandName,
      genericName: draft.genericName,
      activeIngredients: draft.ingredients,
      dosageForm: draft.dosageForm,
      strength: draft.strength,
      manufacturer: draft.manufacturer,
      barcode: draft.barcode,
      missingFields,
      existingCategories: options?.categories ? serializeCategoriesForAi(options.categories) : [],
      enginePreference: options?.enginePreference || 'auto',
      preferredModelId: options?.preferredModelId || 'auto',
    }),
  });

  const payload = (await res.json().catch(() => ({}))) as {
    brandName?: string;
    genericName?: string;
    manufacturer?: string;
    countryOfOrigin?: string;
    packSize?: string;
    registrationNumber?: string;
    sfdaPriceMeta?: SfdaPriceLookupResult | null;
    clinical?: (ServerClinicalEnrichment & { translationMeta?: AutoTranslationMeta | null }) | null;
    aiProviderMeta?: AiExecutionMeta | null;
    translationMeta?: AutoTranslationMeta | null;
    sources?: ExternalSourceRef[];
    error?: string;
    code?: string;
  };

  if (!res.ok) {
    throw buildSmartAiError(res, payload, 'تعذر إعادة جلب الحقول الناقصة حالياً.');
  }

  const next = {
    ...draft,
    fieldSources: { ...draft.fieldSources },
    externalSources: [...draft.externalSources],
    englishSections: { ...(draft.englishSections || {}) },
  };
  const clin = payload.clinical;
  const externalSources = payload.sources || clin?.sources || [];
  const origin: FieldOrigin =
    clin?.clinicalOrigin === 'external' || externalSources.length > 0 ? 'external' : 'ai_suggested';

  const fillIfEmpty = (key: keyof SmartDrugDraft, incoming: string | undefined) => {
    const val =
      key === 'brandName' || key === 'genericName'
        ? sanitizeEnglishIdentity(incoming)
        : cleanText(incoming);
    if (!val) return;
    const current = next[key];
    if (typeof current === 'string' && !current.trim()) {
      (next as Record<string, unknown>)[key] = val;
      next.fieldSources[String(key)] = buildClinicalMeta(origin, externalSources, origin === 'ai_suggested');
    }
  };

  fillIfEmpty('brandName', payload.brandName);
  fillIfEmpty('genericName', payload.genericName);
  fillIfEmpty('manufacturer', payload.manufacturer);
  fillIfEmpty('countryOfOrigin', payload.countryOfOrigin);
  fillIfEmpty('packSize', payload.packSize);
  fillIfEmpty('registrationNumber', payload.registrationNumber);

  if (clin) {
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
      fillIfEmpty(k, clin[k] as string | undefined);
    }
    if (next.interactions.length === 0 && Array.isArray(clin.interactions) && clin.interactions.length > 0) {
      next.interactions = clin.interactions;
      next.fieldSources.interactions = buildClinicalMeta(origin, externalSources, origin === 'ai_suggested');
    }
    if (!next.categorySuggestion?.matchedCategoryId && clin.categorySuggestion && options?.categories) {
      next.categorySuggestion = resolveSuggestedCategoryMatch(
        options.categories,
        clin.categorySuggestion,
        {
          indications: next.indications,
          mechanismOfAction: next.mechanismOfAction,
          genericName: next.genericName,
          ingredients: next.ingredients.map((i) => i.name),
        }
      );
    }
    if (clin.englishSections) {
      next.englishSections = { ...clin.englishSections, ...next.englishSections };
    }
  }

  if (payload.sfdaPriceMeta) {
    const sfdaMeta = sfdaResultToMeta(payload.sfdaPriceMeta);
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

  if (payload.aiProviderMeta) {
    next.aiMeta = payload.aiProviderMeta;
  }
  if (payload.translationMeta || payload.clinical?.translationMeta) {
    next.translationMeta = payload.translationMeta || payload.clinical?.translationMeta || next.translationMeta;
  }

  return next;
}

export async function downloadProductImageCandidate(
  candidate: FetchedProductImageCandidate
): Promise<SmartCapturedImage | null> {
  try {
    const res = await fetch(candidate.proxyUrl);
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
    const res = await fetch('/api/images/drug-search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brandName: params.brandName || '',
        genericName: params.genericName || '',
        strength: params.strength || '',
        dosageForm: params.dosageForm || '',
        manufacturer: params.manufacturer || '',
        barcode: params.barcode || '',
      }),
    });
    if (res.ok) {
      const json = (await res.json()) as { images?: FetchedProductImageCandidate[] };
      candidates = Array.isArray(json.images) ? json.images : [];
    }
  }

  const maxDownload = Math.max(1, Math.min(4, params.limit ?? 3));
  const downloaded = await Promise.all(
    candidates.slice(0, maxDownload).map((c) => downloadProductImageCandidate(c))
  );
  const captured = downloaded.filter((x): x is SmartCapturedImage => Boolean(x));
  return { candidates, captured };
}

export async function fetchFreeAiProvidersStatus(): Promise<FreeAiRouterSnapshot> {
  const res = await fetch('/api/ai/providers', {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error('تعذر جلب حالة مزودي الذكاء الاصطناعي المجانيين.');
  }
  return (await res.json()) as FreeAiRouterSnapshot;
}

export async function updateFreeAiRoutingSettings(opts: {
  routingStrategy?: RoutingStrategy;
  preferredProvider?: FreeProviderId | 'auto';
  preferredModelId?: string | 'auto';
  defaultEnginePreference?: AiEnginePreference;
}): Promise<FreeAiRouterSnapshot> {
  const res = await fetch('/api/ai/providers/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(opts),
  });
  if (!res.ok) {
    throw new Error('تعذر تحديث إعدادات توزيع المحركات الذكية.');
  }
  return (await res.json()) as FreeAiRouterSnapshot;
}

export async function testSingleAiProvider(
  providerId: FreeProviderId
): Promise<SingleProviderTestResult> {
  const res = await fetch('/api/ai/providers/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ providerId }),
  });
  const json = (await res.json().catch(() => ({}))) as SingleProviderTestResult & {
    error?: string;
    code?: string;
    reason?: string;
  };
  if (!res.ok) {
    throw new SmartAiRequestError(json.error || 'تعذر اختبار المزود المحدد.', {
      httpStatus: res.status,
      code: json.code || `HTTP_${res.status}`,
      technicalDetails: json.reason || `HTTP ${res.status}: ${json.error || 'Provider test failed'}`,
    });
  }
  return json;
}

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

  const maxAttempts = 2;
  let lastError: SmartAiRequestError | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const { controller, didTimeout, cleanup } = linkAbortSignals(options?.signal, 75_000);
    let res: Response;
    try {
      res = await fetch('/api/ai/research-generic-drug', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          genericName: cleaned,
          forceRefresh: Boolean(options?.forceRefresh),
          existingCategories: options?.categories ? serializeCategoriesForAi(options.categories) : [],
          enginePreference: options?.enginePreference || 'auto',
          preferredModelId: options?.preferredModelId || 'auto',
        }),
      });
    } catch (err) {
      cleanup();
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (!didTimeout()) throw err;
        throw new SmartAiRequestError(
          'انتهت مهلة البحث الشامل عن الدواء. يرجى إعادة المحاولة.',
          { code: 'AI_TIMEOUT', httpStatus: 504 }
        );
      }
      throw new SmartAiRequestError(
        'تعذر الاتصال بخدمة البحث الدوائي الشامل. يمكنك إعادة المحاولة.',
        { code: 'NETWORK_ERROR', httpStatus: 0 }
      );
    }
    cleanup();

    const payload = (await res.json().catch(() => ({}))) as Partial<ServerGenericResearchResponse> &
      AiErrorPayload;

    if (!res.ok) {
      const errObj = buildSmartAiError(
        res,
        payload,
        'تعذر إكمال البحث الشامل بالاسم العلمي حالياً.'
      );
      lastError = errObj;

      const isShortRateLimit =
        errObj.httpStatus === 429 &&
        errObj.quotaScope !== 'daily_exhausted' &&
        (errObj.retryAfterSeconds === null || errObj.retryAfterSeconds <= 15);

      if (isShortRateLimit && attempt < maxAttempts) {
        const waitSec = errObj.retryAfterSeconds ?? Math.min(10, 2 * attempt);
        options?.onRateLimitWait?.(waitSec);
        await sleepAbortable(waitSec * 1000 + Math.round(Math.random() * 350), options?.signal);
        continue;
      }

      throw errObj;
    }

    return buildSmartDraftFromGenericResearch(
      payload as ServerGenericResearchResponse,
      options?.categories || []
    );
  }

  throw lastError || new SmartAiRequestError('تعذر إكمال البحث الشامل حالياً.', { httpStatus: 500 });
}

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
  const genericName = sanitizeEnglishIdentity(candidate.genericName) || cleanText(candidate.genericName);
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
    confidenceScore: candidate.confidence === 'high' ? 85 : candidate.confidence === 'low' ? 45 : 70,
    confidenceReason: cleanText(candidate.confidenceReason) || 'بيانات مستخرجة بالذكاء الاصطناعي وتنتظر مراجعتك.',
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

  const { controller, didTimeout, cleanup } = linkAbortSignals(params.signal, 80_000);
  let res: Response;
  try {
    res = await fetch('/api/ai/analyze-document', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        extractedText: params.extractedText,
        pageImages: params.pageImages,
        fileName: params.fileName,
        existingCategories: params.categories ? serializeCategoriesForAi(params.categories) : [],
        enginePreference: params.enginePreference || 'auto',
        preferredModelId: params.preferredModelId || 'auto',
      }),
    });
  } catch (err) {
    cleanup();
    if (params.signal?.aborted && !didTimeout()) {
      throw new DOMException('Aborted', 'AbortError');
    }
    throw new SmartAiRequestError(
      didTimeout()
        ? 'انتهت مهلة تحليل المستند بسبب طول المحتوى أو بطء الشبكة.'
        : 'تعذر الاتصال بخادم تحليل المستندات حالياً.',
      { code: didTimeout() ? 'AI_TIMEOUT' : 'NETWORK_ERROR', httpStatus: didTimeout() ? 504 : 0 }
    );
  }
  cleanup();

  const payload = (await res.json().catch(() => ({}))) as Partial<SmartBatchImportAnalysisResult> &
    AiErrorPayload;
  if (!res.ok) {
    throw buildSmartAiError(res, payload, 'تعذر تحليل الملف بالذكاء الاصطناعي.');
  }

  return {
    kind: payload.kind || 'drug_list',
    summaryAr: payload.summaryAr || '',
    categories: Array.isArray(payload.categories) ? payload.categories : [],
    drugs: Array.isArray(payload.drugs) ? payload.drugs : [],
    warnings: Array.isArray(payload.warnings) ? payload.warnings : [],
    aiMeta: payload.aiMeta || null,
    extractedFrom: params.fileName,
    usedVisionOcr: Boolean(payload.usedVisionOcr),
  };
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

  const { controller, didTimeout, cleanup } = linkAbortSignals(params.signal, 70_000);
  let res: Response;
  try {
    res = await fetch('/api/ai/parse-pasted-content', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        rawText: params.rawText,
        existingCategories: params.categories ? serializeCategoriesForAi(params.categories) : [],
        enginePreference: params.enginePreference || 'auto',
        preferredModelId: params.preferredModelId || 'auto',
      }),
    });
  } catch (err) {
    cleanup();
    if (params.signal?.aborted && !didTimeout()) {
      throw new DOMException('Aborted', 'AbortError');
    }
    throw new SmartAiRequestError(
      didTimeout()
        ? 'انتهت مهلة تحليل النص بسبب طوله أو بطء الشبكة.'
        : 'تعذر الاتصال بخادم تحليل المحتوى حالياً.',
      { code: didTimeout() ? 'AI_TIMEOUT' : 'NETWORK_ERROR', httpStatus: didTimeout() ? 504 : 0 }
    );
  }
  cleanup();

  const payload = (await res.json().catch(() => ({}))) as Partial<SmartBatchImportAnalysisResult> &
    AiErrorPayload;
  if (!res.ok) {
    throw buildSmartAiError(res, payload, 'تعذر تحليل المحتوى الملصوق بالذكاء الاصطناعي.');
  }

  return {
    kind: payload.kind || 'drug_list',
    summaryAr: payload.summaryAr || '',
    categories: Array.isArray(payload.categories) ? payload.categories : [],
    drugs: Array.isArray(payload.drugs) ? payload.drugs : [],
    warnings: Array.isArray(payload.warnings) ? payload.warnings : [],
    aiMeta: payload.aiMeta || null,
    extractedFrom: 'محتوى ملصوق',
  };
}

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

  const { controller, didTimeout, cleanup } = linkAbortSignals(params.signal, 70_000);
  let res: Response;
  try {
    res = await fetch('/api/ai/complete-drug-profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        drug: params.drug,
        missingFields: params.missingFields,
        existingCategories: params.categories ? serializeCategoriesForAi(params.categories) : [],
        enginePreference: params.enginePreference || 'auto',
        preferredModelId: params.preferredModelId || 'auto',
      }),
    });
  } catch (err) {
    cleanup();
    if (params.signal?.aborted && !didTimeout()) {
      throw new DOMException('Aborted', 'AbortError');
    }
    throw new SmartAiRequestError(
      didTimeout()
        ? 'انتهت مهلة البحث في المصادر العلمية.'
        : 'تعذر الاتصال بخادم استكمال بيانات الدواء.',
      { code: didTimeout() ? 'AI_TIMEOUT' : 'NETWORK_ERROR', httpStatus: didTimeout() ? 504 : 0 }
    );
  }
  cleanup();

  const payload = (await res.json().catch(() => ({}))) as Partial<DrugProfileCompletionResponse> &
    AiErrorPayload;
  if (!res.ok) {
    throw buildSmartAiError(res, payload, 'تعذر جلب الحقول الناقصة من المصادر الموثوقة.');
  }

  return {
    status: 'ok',
    identitySummaryAr: payload.identitySummaryAr || '',
    identityConfirmed: payload.identityConfirmed !== false,
    suggestions: Array.isArray(payload.suggestions) ? payload.suggestions : [],
    sources: Array.isArray(payload.sources) ? payload.sources : [],
    aiProviderMeta: payload.aiProviderMeta || null,
    checkedMissingCount: Number(payload.checkedMissingCount ?? params.missingFields.length),
    warnings: Array.isArray(payload.warnings) ? payload.warnings : [],
  };
}


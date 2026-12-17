import type { CountryPriceSourceId } from '../../shared/countryMarkets';
import type {
  DrugInteraction,
  ImageCategory,
  ReferenceSourceType,
} from './pharmacology';

export type SmartRecognitionMode =
  | 'barcode'
  | 'camera'
  | 'gallery'
  | 'generic_search'
  | 'pdf_document'
  | 'paste_content';
export type ConfidenceLevel = 'high' | 'medium' | 'low';
export type FieldOrigin = 'packaging' | 'external' | 'ai_suggested' | 'manual';
export type SmartAnalysisStage =
  | 'selected'
  | 'loading'
  | 'analyzing'
  | 'extracting'
  | 'completed';

export type FreeProviderId = 'gemini';

export type AiEnginePreference = 'auto' | 'gemini';
export type AiTaskComplexity = 'fast' | 'standard' | 'complex';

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

export interface FreeAiRouterSnapshot {
  spendLimitSar: 0;
  estimatedSpendSar: 0;
  paidProvidersBlocked: boolean;
  blockedPaidAttempts: number;
  routingStrategy: RoutingStrategy;
  preferredProvider: FreeProviderId | 'auto';
  preferredModelId?: string | 'auto';
  defaultEnginePreference: AiEnginePreference;
  openRouterFreeCatalogCount: number;
  modelsCatalog?: AiModelCatalogItem[];
  anyProviderConfigured: boolean;
  activePrimaryProvider: FreeProviderId | null;
  providers: ProviderStatusSummary[];
  updatedAt: string;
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

export interface SingleProviderTestResult {
  ok: boolean;
  provider: ProviderStatusSummary;
  sampleDrug?: string;
  latencyMs: number;
  messageAr: string;
  technicalError?: string;
  snapshot?: FreeAiRouterSnapshot;
}

export interface ExternalSourceRef {
  sourceName: string;
  sourceType: ReferenceSourceType;
  publicationTitle: string;
  url: string;
  publishedDate: string;
  supportedSections: string[];
}

export interface FieldProvenance {
  origin: FieldOrigin;
  sourceName?: string;
  sourceUrl?: string;
  sourceDate?: string;
  needsReview?: boolean;
}

export interface SmartCapturedImage {
  id: string;
  category: ImageCategory;
  caption: string;
  blob: Blob;
  mimeType: string;
  previewDataUrl?: string;
  fingerprint?: string;
}

export interface SmartDraftIngredient {
  name: string;
  strength: string;
  unit?: string;
  percentage?: string;
}

export interface SmartDraftInteraction {
  interactingSubstance: string;
  severity: DrugInteraction['severity'];
  description: string;
  mechanism?: string;
  effect?: string;
  recommendation?: string;
  sourceName?: string;
  sourceUrl?: string;
}

export interface SmartCategorySuggestion {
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

export type PriceSourceKind = 'official' | 'published_retail' | 'distributor' | 'none';
export type PriceLookupStatus =
  | 'official_found'
  | 'commercial_found'
  | 'not_found'
  | 'error';

export type PriceSearchSourceId = CountryPriceSourceId;

export interface PriceSourceOption {
  id: PriceSearchSourceId;
  label: string;
  shortLabel: string;
  description: string;
  isOfficial?: boolean;
  verifiedDirect?: boolean;
}

export const PRICE_SOURCE_DROPDOWN_OPTIONS: PriceSourceOption[] = [
  {
    id: 'sfda',
    label: 'هيئة الغذاء والدواء السعودية SFDA',
    shortLabel: 'SFDA الرسمي',
    description: 'التسعيرة الرسمية المسجلة',
  },
  {
    id: 'nahdi',
    label: 'صيدلية النهدي Nahdi',
    shortLabel: 'النهدي',
    description: 'سعر البيع والعرض من متجر النهدي',
  },
  {
    id: 'aldawaa',
    label: 'صيدلية الدواء Al-Dawaa',
    shortLabel: 'الدواء',
    description: 'سعر البيع من صيدلية الدواء',
  },
  {
    id: 'lemon',
    label: 'ليمون Lemon',
    shortLabel: 'ليمون',
    description: 'سعر صيدلية ليمون الإلكتروني',
  },
  {
    id: 'united',
    label: 'صيدليات المتحدة United Pharmacy',
    shortLabel: 'المتحدة',
    description: 'سعر صيدليات المتحدة',
  },
  {
    id: 'google',
    label: 'محرك بحث Google',
    shortLabel: 'Google',
    description: 'بحث ويب مع قراءة صفحات المتاجر الرسمية',
  },
  {
    id: 'all',
    label: 'البحث الشامل من جميع المصادر السابقة',
    shortLabel: 'جميع المصادر',
    description: 'فحص ومقارنة كافة المصادر دفعة واحدة',
  },
];

export interface PharmacyPriceRef {
  sourceId?: PriceSearchSourceId;
  countryCode?: string;
  pharmacyName: string;
  price: string;
  originalPrice?: string;
  discountPrice?: string;
  hasDiscount?: boolean;
  currency: string;
  priceUnitMode?: 'pack' | 'unit' | 'unknown';
  unitPrice?: string;
  packTotalPrice?: string;
  url: string;
  priceType?: 'official' | 'published_retail' | 'distributor';
  matchedBrandName?: string;
  matchedStrength?: string;
  matchedDosageForm?: string;
  matchedPackSize?: string;
  matchedManufacturer?: string;
  updatedAt?: string;
  fetchedAt?: string;
}

export interface PriceSourceAuditItem {
  id: string;
  nameAr: string;
  status: 'matched' | 'not_found' | 'error' | 'skipped';
  noteAr: string;
  url?: string;
}

export interface MatchedPriceSpecs {
  brandName: string;
  genericName: string;
  strength: string;
  dosageForm: string;
  packSize: string;
  manufacturer: string;
  registrationNumber?: string;
  authorizationStatus?: string;
  marketingStatus?: string;
}

export interface PriceHistoryRecord {
  id: string;
  previousPrice: string;
  previousCurrency?: string;
  newPrice: string;
  originalPrice?: string;
  currency: string;
  countryCode?: string;
  priceUnitMode?: 'pack' | 'unit' | 'unknown';
  priceType: PriceSourceKind;
  sourceName: string;
  sourceUrl: string;
  updatedAt: string;
  approvedAt?: string;
  matchedSpecsSummary?: string;
}

export interface DrugOfficialPriceMeta {
  countryCode?: string;
  officialPrice: string | null;
  recommendedPrice?: string | null;
  originalPrice?: string | null;
  discountPrice?: string | null;
  hasDiscount?: boolean;
  priceUnitMode?: 'pack' | 'unit' | 'unknown';
  unitPrice?: string | null;
  packTotalPrice?: string | null;
  selectedSource?: PriceSearchSourceId;
  priceType?: PriceSourceKind;
  currency: string;
  status: PriceLookupStatus;
  message: string;
  failureReason?: string;
  sourceName: string;
  sourceUrl: string;
  updatedAt: string;
  lastCheckedAt: string;
  registrationNumber?: string;
  barcode?: string;
  matchedSpecs?: MatchedPriceSpecs | null;
  pharmacyPrices?: PharmacyPriceRef[];
  checkedSources?: PriceSourceAuditItem[];
  aiEngineUsed?: string;
  priceHistory?: PriceHistoryRecord[];
  pendingOfficialPrice?: string | null;
  pendingOriginalPrice?: string | null;
  pendingDiscountPrice?: string | null;
  pendingCurrency?: string | null;
  pendingCountryCode?: string | null;
  pendingPriceUnitMode?: 'pack' | 'unit' | 'unknown';
  pendingPriceType?: PriceSourceKind;
  pendingSourceName?: string;
  pendingSourceUrl?: string;
  pendingUpdatedAt?: string;
  manualOverride?: boolean;
}

export interface SfdaPriceLookupResult {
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
    activeIngredients: SmartDraftIngredient[];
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

export interface FetchedProductImageCandidate {
  id: string;
  url: string;
  proxyUrl: string;
  category: ImageCategory;
  title: string;
  sourceName: string;
  sourceUrl: string;
}

export interface GenericResearchFormulation {
  saltOrVariant: string;
  dosageForm: string;
  strength: string;
  route: string;
  dosingNote: string;
  brands: string[];
  sourceName?: string;
}

export interface GenericInternationalBrand {
  brandName: string;
  country: string;
  manufacturer: string;
  dosageForm?: string;
  strength?: string;
  sourceName?: string;
}

export interface GenericSourceAuditEntry {
  id: string;
  name: string;
  category: 'official_api' | 'literature' | 'regulatory_web' | 'restricted_db';
  status: 'success' | 'empty' | 'error' | 'restricted';
  recordCount: number;
  url?: string;
  noteAr: string;
}

export interface GenericReferenceDiscrepancy {
  topic: string;
  summaryAr: string;
  detailsBySource: Array<{
    sourceName: string;
    statementAr: string;
    url?: string;
  }>;
}

export interface GenericPriceReference {
  countryOrMarket: string;
  priceText: string;
  currency: string;
  isOfficial: boolean;
  sourceName: string;
  sourceUrl?: string;
  updatedAt?: string;
}

export interface GenericRecommendedAlternative {
  genericName: string;
  brandExample?: string;
  strength: string;
  dosageForm: string;
  matchType: 'exact_ingredient_form_strength' | 'same_ingredient_variant';
  noteAr: string;
}

export interface GenericResearchMeta {
  queriedGenericName: string;
  canonicalEnglishName: string;
  normalizedVariants: string[];
  foodInteractions: string;
  formulations: GenericResearchFormulation[];
  internationalBrands: GenericInternationalBrand[];
  discrepancies: GenericReferenceDiscrepancy[];
  sourceAudit: GenericSourceAuditEntry[];
  priceReferences: GenericPriceReference[];
  recommendedAlternatives: GenericRecommendedAlternative[];
  confirmedFields: string[];
  researchedAt: string;
}

export interface AutoTranslationMeta {
  engineUsed: string;
  engineNameAr: string;
  translatedFieldCount: number;
  cacheHits: number;
  remainingMonthlyChars: number | null;
  monthlyLimitChars: number | null;
}

export interface SmartDrugDraft {
  id: string;
  recognitionMode: SmartRecognitionMode;
  confidence: ConfidenceLevel;
  confidenceScore: number;
  confidenceReason: string;
  brandName: string;
  genericName: string;
  ingredients: SmartDraftIngredient[];
  fullComposition: string;
  excipients: string;
  packSize: string;
  dosageForm: string;
  strength: string;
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
  administration: string;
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
  manufacturer: string;
  marketingCompany: string;
  countryOfOrigin: string;
  registrationNumber: string;
  price: string;
  currency: string;
  pharmacistNotes: string;
  barcode: string;
  categorySuggestion: SmartCategorySuggestion | null;
  suggestedAlternativesNote: string;
  images: SmartCapturedImage[];
  fieldSources: Record<string, FieldProvenance>;
  fieldsNeedingReview: string[];
  externalSources: ExternalSourceRef[];
  englishSections?: Record<string, string>;
  sfdaPriceMeta?: DrugOfficialPriceMeta | null;
  suggestedProductImages?: FetchedProductImageCandidate[];
  aiMeta?: AiExecutionMeta | null;
  translationMeta?: AutoTranslationMeta | null;
  genericResearchMeta?: GenericResearchMeta | null;
  createdAt: string;
}

export const MISSING_FIELD_LABEL = 'غير متوفر – يحتاج مراجعة';

export const DRUG_FIELD_ARABIC_LABELS: Record<string, string> = {
  brandName: 'الاسم التجاري',
  genericName: 'الاسم العلمي',
  categoryId: 'التصنيف الدوائي',
  ingredients: 'المواد الفعالة',
  fullComposition: 'التركيب الكامل',
  excipients: 'المواد المساعدة',
  packSize: 'حجم العبوة',
  dosageForm: 'الشكل الدوائي',
  strength: 'التركيز العام',
  dosage: 'ملخص الجرعة',
  adultDose: 'جرعة البالغين',
  pediatricDose: 'جرعة الأطفال',
  weightBasedDose: 'الجرعة حسب الوزن',
  geriatricDose: 'جرعة كبار السن',
  renalDose: 'جرعة القصور الكلوي',
  hepaticDose: 'جرعة القصور الكبدي',
  dosingFrequency: 'عدد المرات يومياً',
  treatmentDuration: 'مدة العلاج',
  maxDose: 'الحد الأقصى للجرعة',
  administration: 'طريقة الاستخدام',
  administrationInstructions: 'تعليمات الإعطاء',
  overdoseManagement: 'التعامل مع الجرعة الزائدة',
  mechanismOfAction: 'آلية العمل',
  pharmacodynamics: 'الديناميكا الدوائية',
  pharmacokinetics: 'الحركية الدوائية',
  indications: 'الاستخدامات الطبية',
  contraindications: 'موانع الاستخدام',
  warningsAndPrecautions: 'التحذيرات والاحتياطات',
  sideEffects: 'الآثار الجانبية',
  adverseReactions: 'التفاعلات السلبية',
  pregnancy: 'الحمل',
  lactation: 'الرضاعة',
  pediatricUse: 'الاستخدام لدى الأطفال',
  geriatricUse: 'الاستخدام لدى كبار السن',
  renalImpairment: 'مرضى الكلى',
  hepaticImpairment: 'مرضى الكبد',
  overdose: 'الجرعة الزائدة والسمية',
  monitoringParameters: 'المراقبة والفحوصات',
  interactions: 'التداخلات الدوائية',
  manufacturer: 'الشركة المصنعة',
  marketingCompany: 'الشركة المسوقة',
  countryOfOrigin: 'بلد المنشأ',
  registrationNumber: 'رقم التسجيل الدوائي',
  price: 'السعر',
  pharmacistNotes: 'ملاحظات الصيدلي',
  barcode: 'الباركود',
  images: 'صور الدواء',
};

export type BatchImportKind = 'single_drug' | 'drug_list' | 'category_tree';
export type BatchDrugActionMode = 'create' | 'merge_empty' | 'update_suggested' | 'skip';

export interface ExtractedCategoryNode {
  tempId: string;
  nameAr: string;
  nameEn: string;
  parentTempId: string | null;
  pathAr: string[];
  description: string;
  matchedExistingId?: string | null;
  selected?: boolean;
}

export interface ImportedDrugCandidate {
  tempId: string;
  brandName: string;
  genericName: string;
  ingredients: SmartDraftIngredient[];
  fullComposition?: string;
  excipients?: string;
  packSize?: string;
  dosageForm?: string;
  strength?: string;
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
  manufacturer?: string;
  marketingCompany?: string;
  countryOfOrigin?: string;
  registrationNumber?: string;
  price?: string;
  currency?: string;
  pharmacistNotes?: string;
  barcode?: string;
  suggestedCategoryPath: string[];
  matchedCategoryTempId?: string | null;
  matchedExistingCategoryId?: string | null;
  categoryReason?: string;
  confidence: ConfidenceLevel;
  confidenceReason?: string;
  fieldsNeedingReview?: string[];
  selected?: boolean;
  actionMode?: BatchDrugActionMode;
}

export interface SmartBatchImportAnalysisResult {
  kind: BatchImportKind;
  summaryAr: string;
  categories: ExtractedCategoryNode[];
  drugs: ImportedDrugCandidate[];
  warnings: string[];
  aiMeta?: AiExecutionMeta | null;
  extractedFrom?: string;
  pagesProcessed?: number;
  totalPages?: number;
  usedVisionOcr?: boolean;
}

export interface DrugFieldCompletionSuggestion {
  fieldKey: string;
  fieldLabelAr: string;
  proposedValue: string;
  sourceName: string;
  sourceUrl: string;
  sourceDate?: string;
  confidence: ConfidenceLevel;
  conflictWarning?: string;
  noteAr?: string;
}

export interface DrugProfileCompletionResponse {
  status: 'ok';
  identitySummaryAr: string;
  identityConfirmed: boolean;
  suggestions: DrugFieldCompletionSuggestion[];
  sources: ExternalSourceRef[];
  aiProviderMeta?: AiExecutionMeta | null;
  checkedMissingCount: number;
  warnings: string[];
}

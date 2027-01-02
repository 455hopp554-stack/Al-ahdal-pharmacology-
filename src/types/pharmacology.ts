export type ImageCategory =
  | 'carton_front'
  | 'carton_back'
  | 'side_right'
  | 'side_left'
  | 'blister'
  | 'tablet'
  | 'bottle'
  | 'leaflet'
  | 'barcode_image'
  | 'enhanced'
  | 'other'
  | 'carton';

export type InteractionSeverity = 'major' | 'moderate' | 'minor' | 'unknown' | 'info';

export type AlternativeMatchType =
  | 'exact'
  | 'strength_diff'
  | 'form_diff'
  | 'route_diff'
  | 'manual';

export type CategoryMedicalInfoSectionKey =
  | 'symptoms'
  | 'causes'
  | 'diagnosis'
  | 'treatment'
  | 'investigations';

export interface CategoryMedicalInfoSection {
  content: string;
  references?: string;
  updatedAt?: string;
}

export type CategoryMedicalInfo = Partial<
  Record<CategoryMedicalInfoSectionKey, CategoryMedicalInfoSection>
>;

export interface Category {
  id: string;
  nameAr: string;
  nameEn: string;
  description: string;
  icon?: string;
  parentId: string | null;
  order: number;
  // Optional shared group ID linking multiple independent categories so their drug contents stay continuously synced with zero duplication.
  linkGroupId?: string;
  // Optional comprehensive medical information organized into 5 independent pharmacist-authored sections.
  medicalInfo?: CategoryMedicalInfo;
  createdAt: string;
  updatedAt: string;
}

export interface Drug {
  id: string;
  categoryId: string | null;
  genericName: string;
  brandName: string;
  mechanismOfAction: string;
  indications: string;
  contraindications: string;
  sideEffects: string;
  dosageForm: string;
  strength: string;
  dosage: string;
  administration: string;
  manufacturer: string;
  countryOfOrigin: string;
  price: string;
  currency: string;
  pharmacistNotes: string;
  barcode: string;
  // Section 3: Full composition & pack details
  fullComposition?: string;
  excipients?: string;
  packSize?: string;
  // Section 4: Structured dosage & administration
  adultDose?: string;
  pediatricDose?: string;
  weightBasedDose?: string;
  geriatricDose?: string;
  renalDose?: string;
  hepaticDose?: string;
  dosingFrequency?: string;
  treatmentDuration?: string;
  maxDose?: string;
  administrationInstructions?: string;
  overdoseManagement?: string;
  // Section 5: Extended clinical pharmacology
  pharmacodynamics?: string;
  pharmacokinetics?: string;
  warningsAndPrecautions?: string;
  adverseReactions?: string;
  pregnancy?: string;
  lactation?: string;
  pediatricUse?: string;
  geriatricUse?: string;
  renalImpairment?: string;
  hepaticImpairment?: string;
  overdose?: string;
  monitoringParameters?: string;
  // Section 6: Additional commercial & registration details
  marketingCompany?: string;
  packagingCompany?: string;
  registrationNumber?: string;
  // Optional internal reference grouping completely independent legacy copies of the same drug across different categories.
  categoryGroupId?: string;
  // Additional secondary category IDs linked to this single drug record (zero data/image duplication).
  linkedCategoryIds?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ActiveIngredient {
  id: string;
  drugId: string;
  name: string;
  normalizedName: string;
  strength: string;
  unit?: string;
  percentage?: string;
}

export interface DrugImage {
  id: string;
  drugId: string;
  category: ImageCategory;
  caption: string;
  blob: Blob;
  mimeType: string;
  isPrimary: boolean;
  order: number;
  enhancedFromImageId?: string;
  studioPreset?: string;
  createdAt: string;
}

export interface AlternativeLink {
  id: string;
  drugId: string;
  alternativeDrugId: string;
  matchType: AlternativeMatchType;
  notes: string;
  createdAt: string;
}

export interface FavoriteRecord {
  drugId: string;
  createdAt: string;
}

export interface MarketAvailabilityRecord {
  drugId: string;
  createdAt: string;
}

export interface PharmacistNote {
  id: string;
  drugId: string | null;
  title: string;
  content: string;
  category?: string;
  pinned?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface NoteAttachment {
  id: string;
  noteId: string;
  fileName: string;
  mimeType: string;
  size: number;
  blob: Blob;
  createdAt: string;
}

export interface DrugInteraction {
  id: string;
  drugId: string;
  interactingSubstance: string;
  severity: InteractionSeverity;
  description: string;
  mechanism?: string;
  effect?: string;
  recommendation?: string;
  sourceName?: string;
  sourceUrl?: string;
}

export interface InteractionRule {
  id: string;
  substanceA: string;
  normalizedA: string;
  substanceB: string;
  normalizedB: string;
  severity: 'major' | 'moderate' | 'minor' | 'unknown';
  mechanism: string;
  potentialEffect: string;
  recommendation: string;
  referenceName: string;
  referenceUrl: string;
  reviewed: boolean;
  createdAt: string;
  updatedAt: string;
}

export type BatchStatus = 'active' | 'disposed';

export interface DrugBatch {
  id: string;
  drugId: string | null;
  drugName: string;
  batchNumber: string;
  manufacturingDate: string;
  expiryDate: string;
  quantity: number;
  purchasePrice: string;
  sellingPrice: string;
  supplier: string;
  barcode: string;
  notes: string;
  status: BatchStatus;
  disposedAt?: string;
  disposalReason?: string;
  createdAt: string;
  updatedAt: string;
}

export type ReferenceSourceType =
  | 'FDA'
  | 'DailyMed'
  | 'EMA'
  | 'NHS'
  | 'MedlinePlus'
  | 'Book'
  | 'Guideline'
  | 'Other';

export interface MedicalReference {
  id: string;
  drugId: string | null;
  sourceName: string;
  sourceType: ReferenceSourceType;
  publicationTitle: string;
  url: string;
  authorOrPublisher: string;
  publishedDate: string;
  lastReviewedDate: string;
  supportedSection: string;
  pharmacistNotes: string;
  verifiedByPharmacist: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ChangeFieldDiff {
  field: string;
  oldValue: string;
  newValue: string;
}

export interface ChangeHistoryEntry {
  id: string;
  entityType:
    | 'drug'
    | 'category'
    | 'alternative'
    | 'note'
    | 'backup'
    | 'batch'
    | 'reference'
    | 'interaction'
    | 'emergency_sale'
    | 'general_pharmacology';
  entityId: string;
  entityName: string;
  action: 'create' | 'update' | 'delete' | 'link' | 'unlink' | 'restore';
  summary: string;
  changes?: ChangeFieldDiff[];
  timestamp: string;
}

export interface RecentlyViewedRecord {
  drugId: string;
  viewedAt: string;
}

export type BarcodeSymbology = 'EAN_13' | 'EAN_8' | 'UPC_A' | 'CODE_128';

export type DrugBarcodeStatus = 'current' | 'legacy' | 'unused';

export interface DrugBarcode {
  id: string;
  drugId: string;
  code: string;
  symbology: BarcodeSymbology;
  description: string;
  status: DrugBarcodeStatus;
  isPrimary: boolean;
  exceptionReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DrugFull extends Drug {
  ingredients: ActiveIngredient[];
  images: DrugImage[];
  interactions: DrugInteraction[];
  barcodes: DrugBarcode[];
  isFavorite: boolean;
  isMarketAvailable: boolean;
}

export interface AlternativeCandidate {
  drug: DrugFull;
  sharedIngredients: string[];
  strengthMatch: 'same' | 'different' | 'unknown';
  formMatch: 'same' | 'different' | 'unknown';
  routeMatch: 'same' | 'different' | 'unknown';
  matchType: AlternativeMatchType;
  score: number;
  isLinked: boolean;
}

export type AppView =
  | 'home'
  | 'general-pharmacology'
  | 'dashboard'
  | 'categories'
  | 'drugs'
  | 'companies'
  | 'pregnancy-drugs'
  | 'pediatric-drugs'
  | 'alternatives'
  | 'drug-detail'
  | 'drug-form'
  | 'interactions'
  | 'expiry'
  | 'compare'
  | 'references'
  | 'notes'
  | 'favorites'
  | 'history'
  | 'backup'
  | 'antidotes'
  | 'medical-abbreviations'
  | 'emergency-pos'
  | 'emergency-sales-log'
  | 'settings';

export interface DrugSearchFilters {
  query: string;
  categoryId: string | 'all' | 'uncategorized';
  includeSubcategories: boolean;
  dosageForm: string;
  administration: string;
  country: string;
  favoritesOnly: boolean;
  hasAlternativesOnly: boolean;
  hasImagesOnly: boolean;
  marketAvailability: 'all' | 'available' | 'unavailable';
  sortBy: 'newest' | 'brand' | 'generic' | 'price_asc' | 'price_desc';
}

export type DrugTranslationMode = 'free_ai' | 'chatgpt_manual' | 'chatgpt' | 'offline_lexicon';

export interface DrugTranslationVersion {
  versionId: string;
  translatedText: string;
  sourceLang: 'en' | 'ar';
  targetLang: 'en' | 'ar';
  mode: DrugTranslationMode;
  modelId?: string;
  sourceLabel?: string;
  editedManually?: boolean;
  approvedAt: string;
}

export interface DrugFieldTranslation {
  id: string; // `${drugId}__${safeFieldKey}`
  drugId: string;
  fieldKey: string;
  sourceLang: 'en' | 'ar';
  targetLang: 'en' | 'ar';
  originalText: string;
  translatedText: string;
  mode: DrugTranslationMode;
  modelId?: string;
  sourceLabel?: string;
  editedManually?: boolean;
  scope?: 'personal' | 'public';
  publishedByUid?: string;
  publishedByEmail?: string;
  version?: number;
  previousVersions?: DrugTranslationVersion[];
  approvedAt: string;
  createdAt: string;
  updatedAt: string;
}

export type SyncEntityType =
  | 'categories'
  | 'drugs'
  | 'drugBarcodes'
  | 'activeIngredients'
  | 'drugImages'
  | 'alternatives'
  | 'favorites'
  | 'marketAvailability'
  | 'notes'
  | 'noteAttachments'
  | 'drugInteractions'
  | 'drugBatches'
  | 'drugTranslations'
  | 'medicalReferences'
  | 'interactionRules'
  | 'changeHistory'
  | 'recentlyViewed'
  | 'settings'
  | 'emergencySales'
  | 'emergencySaleItems'
  | 'emergencySaleAudits'
  | 'emergencyCatalogItems'
  | 'gpSections'
  | 'gpTopics'
  | 'gpAttachments';

export type SyncQueueAction = 'upsert' | 'delete';

export interface SyncQueueItem {
  id: string;
  entityType: SyncEntityType;
  entityId: string;
  entityKey: string;
  action: SyncQueueAction;
  updatedAt: string;
  baseUpdatedAt?: string | null;
  attempts: number;
  lastError?: string;
}

export interface SyncConflictFieldDiff {
  field: string;
  label: string;
  localValue: string;
  remoteValue: string;
}

export interface SyncConflictRecord {
  id: string;
  entityType: SyncEntityType;
  entityId: string;
  entityKey: string;
  entityLabel: string;
  localData: Record<string, unknown>;
  remoteData: Record<string, unknown>;
  diffs: SyncConflictFieldDiff[];
  localUpdatedAt: string;
  remoteUpdatedAt: string;
  createdAt: string;
}

export interface SyncTombstone {
  key: string;
  entityType: SyncEntityType;
  entityId: string;
  deletedAt: string;
}

export interface SyncMetaRecord {
  key: string;
  value: unknown;
  updatedAt: string;
}

export interface SyncedAppSettings {
  id: 'app';
  theme: 'light' | 'dark';
  compareIds: string[];
  clientUpdatedAt: string;
}

export type SyncVisualState = 'synced' | 'syncing' | 'pending' | 'error';

export type SyncPrecheckStatus = 'pass' | 'fail' | 'warn' | 'pending';

export interface SyncPrecheckItem {
  id: 'auth' | 'uid' | 'email_verified' | 'firestore_rw' | 'media_storage';
  label: string;
  status: SyncPrecheckStatus;
  detail: string;
}

export interface SyncPrecheckReport {
  checkedAt: string;
  canSync: boolean;
  items: SyncPrecheckItem[];
}

export type SyncOnboardingChoice =
  | 'upload_local'
  | 'download_cloud'
  | 'merge_both'
  | 'start_empty';

export interface SyncSummaryStats {
  state: SyncVisualState;
  isOnline: boolean;
  isAuthenticated: boolean;
  userEmail: string | null;
  userUid: string | null;
  emailVerified: boolean;
  matchesApprovedEmail: boolean;
  uploadedCount: number;
  downloadedCount: number;
  syncedImagesCount: number;
  pendingCount: number;
  conflictsCount: number;
  lastSyncAt: string | null;
  lastError: string | null;
  lastErrorCode: string | null;
  lastErrorPath: string | null;
  lastErrorOperation: string | null;
  precheck: SyncPrecheckReport | null;
  // Dual-mode optional sync & Google Auth status fields
  syncEnabled?: boolean;
  syncPaused?: boolean;
  onboardingCompleted?: boolean;
  linkedUid?: string | null;
  linkedEmail?: string | null;
  deviceId?: string | null;
  deviceLabel?: string | null;
  accountMismatch?: boolean;
  authError?: string | null;
  authErrorCode?: string | null;
  richImageSyncError?: string | null;
  needsOnboarding?: boolean;
  redirectInProgress?: boolean;
}

export type EmergencyCatalogStatus = 'in_database' | 'temporary_unknown';
export type EmergencyPriceSource = 'saved' | 'google' | 'manual' | 'unspecified';
export type TitanSyncStatus = 'pending' | 'reviewed' | 'entered_in_titan';
export type EmergencySaleStatus = 'saved' | 'edited' | 'deleted';

export interface EmergencyCatalogItem {
  id: string;
  barcode: string;
  barcodeValid: boolean;
  barcodeSymbology?: BarcodeSymbology;
  barcodeWarning?: string;
  brandName: string;
  genericName: string;
  strength: string;
  dosageForm: string;
  packSize: string;
  unitPrice: number | null;
  priceSource?: EmergencyPriceSource;
  priceSourceNote?: string;
  priceSourceUrl?: string;
  priceCheckedAt?: string;
  notes?: string;
  linkedDrugId?: string | null;
  addedDateLocal: string;
  addedDateDisplay: string;
  addedTimeLocal: string;
  addedTimestampLocal: string;
  addedTimezoneOffset: number;
  addedByUid?: string;
  addedByName: string;
  createdAt: string;
  updatedAt: string;
  deleted?: boolean;
}

export interface EmergencySaleItem {
  id: string;
  saleId: string;
  receiptNumber: string;
  drugId: string | null;
  emergencyCatalogId?: string | null;
  brandName: string;
  hasName?: boolean;
  genericName: string;
  strength: string;
  dosageForm: string;
  packSize: string;
  barcode: string;
  hasBarcode: boolean;
  barcodeValid?: boolean;
  barcodeWarning?: string;
  unitPrice: number | null;
  priceDefined?: boolean;
  priceStatus?: 'defined' | 'unspecified';
  savedReferencePrice?: string;
  quantity: number;
  grossTotal: number | null;
  lineDiscount: number;
  netTotal: number | null;
  catalogStatus: EmergencyCatalogStatus;
  priceSource: EmergencyPriceSource;
  priceSourceNote?: string;
  priceSourceUrl?: string;
  priceCheckedAt?: string;
  itemNotes?: string;
  saleDateLocal: string;
  saleDateDisplay: string;
  saleTimeLocal: string;
  saleTimestampLocal: string;
  saleTimezoneOffset: number;
  titanStatus: TitanSyncStatus;
  titanReviewedAt?: string;
  titanEnteredAt?: string;
  titanUpdatedBy?: string;
  linkedDrugAt?: string;
  createdAt: string;
  updatedAt: string;
  deleted?: boolean;
}

export interface EmergencySale {
  id: string;
  receiptNumber: string;
  saleDateLocal: string;
  saleDateDisplay: string;
  saleTimeLocal: string;
  saleTimestampLocal: string;
  saleTimezoneOffset: number;
  itemCount: number;
  totalUnits: number;
  grossTotal: number | null;
  discountTotal: number;
  netTotal: number | null;
  hasIncompletePrices?: boolean;
  unpricedItemsCount?: number;
  unnamedItemsCount?: number;
  pricedSubtotalGross?: number;
  pricedSubtotalNet?: number;
  currency: string;
  notes: string;
  status: EmergencySaleStatus;
  createdByUid?: string;
  createdByName: string;
  lastEditedByName?: string;
  lastEditReason?: string;
  deletedAt?: string;
  deletedByName?: string;
  deleteReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmergencySaleAuditEntry {
  id: string;
  saleId: string;
  itemId?: string;
  receiptNumber: string;
  action: 'create' | 'edit' | 'delete' | 'titan_status' | 'link_drug' | 'item_note' | 'complete_data';
  summary: string;
  reason?: string;
  actorUid?: string;
  actorName: string;
  changes?: ChangeFieldDiff[];
  timestamp: string;
}

// ---------- Standalone General Pharmacology Encyclopedia (المقدمة) ----------

export interface GpSection {
  id: string;
  titleAr: string;
  titleEn: string;
  description: string;
  icon?: string;
  order: number;
  isSeeded?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GpBilingualTerm {
  id: string;
  termAr: string;
  termEn: string;
  note?: string;
}

export interface GpComparisonTable {
  id: string;
  title: string;
  headers: string[];
  rows: string[][];
}

export type GpMindMapColor = 'sky' | 'emerald' | 'amber' | 'violet' | 'rose' | 'teal';

export interface GpMindMapNode {
  id: string;
  parentId: string | null;
  labelAr: string;
  labelEn?: string;
  note?: string;
  color?: GpMindMapColor;
  order: number;
}

export interface GpReferenceItem {
  id: string;
  title: string;
  source: string;
  url?: string;
  year?: string;
}

export interface GpSourceMeta {
  importedFromAi?: boolean;
  fileName?: string;
  providerName?: string;
  modelId?: string;
  unclearSegments?: string[];
  externalAdditionsCount?: number;
  importedAt?: string;
}

export interface GpTopic {
  id: string;
  sectionId: string;
  titleAr: string;
  titleEn: string;
  order: number;
  englishTerms: GpBilingualTerm[];
  definition: string;
  mechanism: string;
  detailedContent: string;
  keyPoints: string[];
  warnings: string[];
  clinicalExamples: string;
  comparisonTables: GpComparisonTable[];
  mindMapNodes: GpMindMapNode[];
  references: GpReferenceItem[];
  linkedTopicIds: string[];
  sourceMeta?: GpSourceMeta | null;
  isSeeded?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type GpAttachmentKind = 'image' | 'diagram' | 'pdf' | 'other';

export interface GpAttachment {
  id: string;
  topicId: string;
  kind: GpAttachmentKind;
  fileName: string;
  caption: string;
  mimeType: string;
  size: number;
  blob: Blob;
  order: number;
  createdAt: string;
  updatedAt?: string;
}

export type GpTopicViewMode = 'detailed' | 'summary' | 'mindmap';

export interface GpAiExternalAddition {
  id: string;
  titleAr: string;
  contentAr: string;
  targetBlock:
    | 'definition'
    | 'mechanism'
    | 'detailedContent'
    | 'keyPoints'
    | 'warnings'
    | 'clinicalExamples';
  reference: string;
}

export interface GpAiExtractedDraft {
  matchedSectionId: string | null;
  suggestedSectionTitleAr: string;
  suggestedSectionTitleEn: string;
  matchedTopicId: string | null;
  topicTitleAr: string;
  topicTitleEn: string;
  englishTerms: GpBilingualTerm[];
  definitionHtml: string;
  mechanismHtml: string;
  detailedContentHtml: string;
  clinicalExamplesHtml: string;
  keyPoints: string[];
  warnings: string[];
  comparisonTables: GpComparisonTable[];
  mindMapNodes: GpMindMapNode[];
  references: GpReferenceItem[];
  unclearSegments: string[];
  externalAdditions: GpAiExternalAddition[];
  sourceSummaryAr: string;
  extractionNotes: string[];
  aiMeta?: {
    providerId?: string;
    providerName?: string;
    modelId?: string;
    latencyMs?: number;
    failoverOccurred?: boolean;
    failoverNoteAr?: string;
  } | null;
}

export type DrugIntakeSource =
  | 'manual_form'
  | 'smart_ai_image'
  | 'smart_ai_barcode'
  | 'smart_ai_document'
  | 'smart_ai_paste'
  | 'smart_ai_generic'
  | 'batch_import'
  | 'backup_restore'
  | 'barcode_link'
  | 'completion_ai';

export type DrugIntakeAuditStatus =
  | 'blocked'
  | 'needs_review'
  | 'confirmed_distinct'
  | 'opened_existing'
  | 'cancelled'
  | 'resolved';

export interface DrugIntakeConflictRecord {
  id: string;
  source: DrugIntakeSource;
  conflictStatus: 'confirmed_duplicate' | 'needs_review';
  relation: string;
  relationLabelAr: string;
  auditStatus: DrugIntakeAuditStatus;
  matchScore: number;
  reasonAr: string;
  candidateBrandName: string;
  candidateGenericName: string;
  candidateStrength: string;
  candidateDosageForm: string;
  candidateAdministration: string;
  candidateBarcode: string;
  matchedDrugId: string | null;
  matchedDrugName: string;
  matchedDrugGeneric: string;
  matchedDrugStrength: string;
  matchedDrugForm: string;
  matchedDrugBarcode: string;
  differencesAr: string[];
  similaritiesAr: string[];
  resolutionNote?: string;
  resolvedBy?: string;
  createdAt: string;
  updatedAt: string;
}
// ---------- Standalone Antidotes Registry (الترياقات) ----------

export type AntidoteLinkStatus = 'linked' | 'pending' | 'ambiguous';
export type AntidoteReviewStatus = 'approved' | 'needs_review';
export type AntidoteSourceType = 'manual' | 'ai_image' | 'ai_text' | 'ai_mixed';

export interface AntidoteRecord {
  id: string;
  /** References the original Drug.id strictly — never duplicates or copies drug files. */
  drugId: string | null;
  /** Displayed drug name (original or manually entered when drug is not yet in DB). */
  drugName: string;
  /** Optional cached generic name for offline display/search. */
  drugGenericName?: string;
  /** Specific antidote name. */
  antidoteName: string;
  linkStatus: AntidoteLinkStatus;
  /** Candidate drug IDs when multiple matches exist for a pending record. */
  candidateDrugIds?: string[];
  reviewStatus: AntidoteReviewStatus;
  reviewReason?: string;
  isSupportiveOnly?: boolean;
  sourceType: AntidoteSourceType;
  /** Retained original text snippet / full pasted text. */
  sourceText?: string;
  /** Reference to a Blob stored in antidotesDb.sourceImages (shared across pairs from one photo). */
  sourceImageId?: string;
  sourceImageName?: string;
  notes?: string;
  /** Normalized deduplication key preventing identical (drug, antidote) relations. */
  pairKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface AntidoteSourceImageRecord {
  id: string;
  blob: Blob;
  mimeType: string;
  fileName: string;
  createdAt: string;
}

export interface AntidoteAiExtractedItem {
  drugName: string;
  antidoteName: string;
  confidence: 'high' | 'medium' | 'low';
  isSupportiveOnly: boolean;
  needsReview: boolean;
  reviewReason: string;
  sourceExcerpt: string;
}

export interface AntidoteAiExtractResponse {
  items: AntidoteAiExtractedItem[];
  sourceSummaryAr: string;
  warnings: string[];
  modelUsed: string;
}

// ---------- Standalone Medical Abbreviations Registry (الاختصارات الطبية) ----------

export type MedicalAbbreviationSourceType =
  | 'manual'
  | 'ai_image'
  | 'ai_pdf'
  | 'ai_word'
  | 'ai_txt'
  | 'ai_text'
  | 'ai_mixed';

export type MedicalAbbreviationReviewStatus = 'approved' | 'needs_review';

export interface MedicalAbbreviationRecord {
  id: string;
  abbrEn: string;
  abbrAr?: string;
  meaningEn: string;
  meaningAr: string;
  reviewStatus: MedicalAbbreviationReviewStatus;
  reviewReason?: string;
  sourceType: MedicalAbbreviationSourceType;
  sourceFileName?: string;
  sourceText?: string;
  sourceImageId?: string;
  /** Normalized (abbreviation, meaning) key — allows same abbreviation with different meanings. */
  pairKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface MedicalAbbreviationSourceImageRecord {
  id: string;
  blob: Blob;
  mimeType: string;
  fileName: string;
  createdAt: string;
}

export interface MedicalAbbreviationAiExtractedItem {
  abbrEn: string;
  abbrAr: string;
  meaningEn: string;
  meaningAr: string;
  confidence: 'high' | 'medium' | 'low';
  needsReview: boolean;
  reviewReason: string;
  sourceExcerpt: string;
}

export interface MedicalAbbreviationAiExtractResponse {
  items: MedicalAbbreviationAiExtractedItem[];
  sourceSummaryAr: string;
  warnings: string[];
  modelUsed: string;
}


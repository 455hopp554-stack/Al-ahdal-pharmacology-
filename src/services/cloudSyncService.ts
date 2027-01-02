import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  ActiveIngredient,
  AlternativeLink,
  Category,
  ChangeHistoryEntry,
  Drug,
  DrugBarcode,
  DrugBatch,
  DrugFieldTranslation,
  DrugImage,
  DrugInteraction,
  DrugTranslationMode,
  DrugTranslationVersion,
  EmergencyCatalogItem,
  EmergencySale,
  EmergencySaleAuditEntry,
  EmergencySaleItem,
  FavoriteRecord,
  GpAttachment,
  GpAttachmentKind,
  GpBilingualTerm,
  GpComparisonTable,
  GpMindMapNode,
  GpReferenceItem,
  GpSection,
  GpSourceMeta,
  GpTopic,
  InteractionRule,
  MarketAvailabilityRecord,
  MedicalReference,
  NoteAttachment,
  PharmacistNote,
  RecentlyViewedRecord,
  SyncConflictFieldDiff,
  SyncConflictRecord,
  SyncEntityType,
  SyncPrecheckItem,
  SyncPrecheckReport,
  SyncQueueItem,
  SyncSummaryStats,
  SyncVisualState,
  SyncedAppSettings,
} from '../types/pharmacology';
import { DRUG_FIELD_ARABIC_LABELS } from '../types/smartEntry';
import {
  applyRemoteEntityDirect,
  deletePublicDrugFieldTranslationLocal,
  deleteRemoteEntityDirect,
  getAllSyncTombstones,
  getSyncConflicts,
  getSyncMeta,
  getSyncQueueItems,
  makeDrugTranslationId,
  markAllExistingForSync,
  putPublicDrugFieldTranslationLocal,
  putSyncConflict,
  deleteSyncConflict,
  readLocalEntityForSync,
  removeSyncQueueItem,
  setDbOwnerUid,
  setSyncMeta,
  subscribeLocalMutations,
  updateSyncQueueItemError,
  verifyActiveDbOwnership,
} from '../db/database';
import {
  setActiveStorageScope,
  subscribeStorageScopeChange,
} from '../utils/storageScope';
import { setCountryMarketUserScope } from '../utils/countryMarketSettings';
import {
  clearPendingRichImageDeletion,
  getPendingRichImageDeletions,
  getRichImageOriginal,
  isValidRichImageOrigId,
  listAllRichImageOriginals,
  saveRichImageOriginal,
  type SupportedRichImageMime,
} from '../utils/richImageVault';
import {
  CATEGORY_DESC_PREVIEW_LIMIT,
  getCategoryDescPreview,
  joinTextFromSyncChunks,
  splitTextIntoSyncChunks,
} from './syncChunkUtils';
import {
  parseCategoryMedicalInfo,
  serializeCategoryMedicalInfo,
} from '../utils/categoryMedicalInfo';
import {
  auth,
  browserPopupRedirectResolver,
  clearGoogleRedirectPending,
  consumeGoogleRedirectPendingAgeMs,
  db,
  ensureAuthPersistenceReady,
  extractSyncErrorDetails,
  getNextPacificMidnightMs,
  googleProvider,
  handleFirestoreError,
  isQuotaError,
  markGoogleRedirectPending,
  OperationType,
  reloadAndRefreshAuthUser,
  resendVerificationEmailForCurrentUser,
  resolveAuthUserEmail,
  TARGET_SYNC_EMAIL,
  testFirestoreConnection,
  VALID_UID_REGEX,
} from '../firebase/firebaseApp';
import {
  activateSyncPolicyForUid,
  disconnectSyncDevice,
  getSyncPolicy,
  isPharmacySyncActiveForUid,
  isPharmacySyncEnabled,
  pauseSyncPolicy,
  PHARMACY_CLOUD_SYNC_ENABLED,
  resumeSyncPolicyForUid,
  subscribeSyncPolicy,
} from './syncPolicy';
import type { SyncOnboardingChoice } from '../types/pharmacology';

export { PHARMACY_CLOUD_SYNC_ENABLED };

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const MEDIA_CHUNK_CHAR_LIMIT = 360000;
const MAX_CHUNK_COUNT = 40;

const UPLOAD_PRIORITY: SyncEntityType[] = [
  'categories',
  'drugs',
  'drugBarcodes',
  'activeIngredients',
  'drugInteractions',
  'drugTranslations',
  'notes',
  'drugBatches',
  'medicalReferences',
  'interactionRules',
  'alternatives',
  'favorites',
  'marketAvailability',
  'recentlyViewed',
  'drugImages',
  'noteAttachments',
  'changeHistory',
  'emergencySales',
  'emergencySaleItems',
  'emergencySaleAudits',
  'emergencyCatalogItems',
  'gpSections',
  'gpTopics',
  'gpAttachments',
  'settings',
];

const SYNCED_SUBCOLLECTIONS: SyncEntityType[] = [
  'categories',
  'drugs',
  'drugBarcodes',
  'activeIngredients',
  'drugInteractions',
  'drugTranslations',
  'notes',
  'drugBatches',
  'medicalReferences',
  'interactionRules',
  'alternatives',
  'favorites',
  'marketAvailability',
  'recentlyViewed',
  'drugImages',
  'noteAttachments',
  'changeHistory',
  'emergencySales',
  'emergencySaleItems',
  'emergencySaleAudits',
  'emergencyCatalogItems',
  'gpSections',
  'gpTopics',
  'gpAttachments',
  'settings',
];

const FIELD_ARABIC_LABELS: Record<string, string> = {
  ...DRUG_FIELD_ARABIC_LABELS,
  nameAr: 'الاسم بالعربية',
  nameEn: 'الاسم بالإنجليزية',
  description: 'الوصف',
  icon: 'الأيقونة',
  parentId: 'التصنيف الأب',
  order: 'الترتيب',
  title: 'العنوان',
  content: 'المحتوى',
  category: 'التصنيف',
  pinned: 'مثبتة',
  drugId: 'الدواء المرتبط',
  drugName: 'اسم الدواء',
  batchNumber: 'رقم التشغيلة',
  manufacturingDate: 'تاريخ الإنتاج',
  expiryDate: 'تاريخ الانتهاء',
  quantity: 'الكمية',
  purchasePrice: 'سعر الشراء',
  sellingPrice: 'سعر البيع',
  supplier: 'المورد',
  notes: 'الملاحظات',
  status: 'الحالة',
  disposedAt: 'تاريخ الإتلاف',
  disposalReason: 'سبب الإتلاف',
  sourceName: 'اسم المصدر',
  sourceType: 'نوع المصدر',
  publicationTitle: 'عنوان المنشور',
  url: 'الرابط',
  authorOrPublisher: 'المؤلف / الناشر',
  publishedDate: 'تاريخ النشر',
  lastReviewedDate: 'تاريخ المراجعة',
  supportedSection: 'القسم المدعوم',
  verifiedByPharmacist: 'معتمد من الصيدلي',
  substanceA: 'المادة الأولى',
  substanceB: 'المادة الثانية',
  severity: 'الشدة',
  mechanism: 'الآلية',
  potentialEffect: 'التأثير المحتمل',
  recommendation: 'التوصية',
  referenceName: 'اسم المرجع',
  referenceUrl: 'رابط المرجع',
  reviewed: 'تمت المراجعة',
  theme: 'المظهر',
  compareIds: 'قائمة المقارنة',
  fieldKey: 'الحقل المترجم',
  sourceLang: 'لغة المصدر',
  targetLang: 'لغة الهدف',
  originalText: 'النص الأصلي',
  translatedText: 'النص المترجم',
  approvedAt: 'تاريخ اعتماد الترجمة',
  code: 'رقم الباركود',
  symbology: 'نوع الباركود',
  isPrimary: 'الباركود الأساسي',
  exceptionReason: 'مبرر استثناء التكرار',
  receiptNumber: 'رقم الفاتورة',
  unitPrice: 'سعر الوحدة',
  netTotal: 'الصافي',
  titanStatus: 'حالة تيتان',
  catalogStatus: 'حالة قاعدة البيانات',
  priceSource: 'مصدر السعر',
  barcodeValid: 'صلاحية الباركود',
  hasIncompletePrices: 'اكتمال تسعير الفاتورة',
  titleAr: 'العنوان بالعربية',
  titleEn: 'العنوان بالإنجليزية',
  sectionId: 'القسم التعليمي',
  definition: 'التعريف العلمي',
  detailedContent: 'الشرح التفصيلي',
  clinicalExamples: 'الأمثلة السريرية',
  keyPoints: 'أهم النقاط',
  warnings: 'التحذيرات والمحاذير',
  comparisonTables: 'جداول المقارنة',
  mindMapNodes: 'المخطط الذهني',
  englishTerms: 'المصطلحات الإنجليزية',
};

function isValidFirestoreId(id: string | null | undefined): id is string {
  return typeof id === 'string' && SAFE_ID_RE.test(id);
}

function clampStr(value: unknown, maxLen: number): string {
  return String(value ?? '').slice(0, maxLen);
}

function optStr(value: unknown, maxLen: number): string | null {
  if (value === undefined || value === null || value === '') return null;
  return String(value).slice(0, maxLen);
}

function optId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return SAFE_ID_RE.test(trimmed) ? trimmed : null;
}

function normalizeDisplayValue(val: unknown): string {
  if (val === undefined || val === null || val === '') return '—';
  if (Array.isArray(val)) return val.length > 0 ? JSON.stringify(val) : '—';
  if (typeof val === 'object') return JSON.stringify(val);
  if (typeof val === 'boolean') return val ? 'نعم' : 'لا';
  return String(val);
}

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const CONFLICT_CHECKED_TYPES = new Set<SyncEntityType>([
  'categories',
  'drugs',
  'notes',
  'drugBatches',
  'medicalReferences',
  'interactionRules',
  'emergencySales',
  'emergencySaleItems',
  'emergencyCatalogItems',
  'gpSections',
  'gpTopics',
  'settings',
]);

const IGNORED_DIFF_KEYS = new Set([
  'id',
  'ownerId',
  'createdAt',
  'updatedAt',
  'clientUpdatedAt',
  'serverCreatedAt',
  'serverUpdatedAt',
  'deleted',
  'normalizedA',
  'normalizedB',
]);

export function computeEntityFieldDiffs(
  entityType: SyncEntityType,
  localRecord: Record<string, unknown>,
  remoteRecord: Record<string, unknown>
): SyncConflictFieldDiff[] {
  const keys = new Set([
    ...Object.keys(localRecord),
    ...Object.keys(remoteRecord),
  ]);
  const diffs: SyncConflictFieldDiff[] = [];

  for (const key of keys) {
    if (IGNORED_DIFF_KEYS.has(key)) continue;
    const localVal = localRecord[key];
    const remoteVal = remoteRecord[key];
    const localNorm = normalizeDisplayValue(localVal);
    const remoteNorm = normalizeDisplayValue(remoteVal);
    if (localNorm !== remoteNorm) {
      diffs.push({
        field: key,
        label: FIELD_ARABIC_LABELS[key] || `${entityType}.${key}`,
        localValue: localNorm,
        remoteValue: remoteNorm,
      });
    }
  }
  return diffs;
}

export function buildSmartMergedRecord(
  entityType: SyncEntityType,
  localRecord: Record<string, unknown>,
  remoteRecord: Record<string, unknown>
): Record<string, unknown> {
  const now = new Date().toISOString();
  if (entityType === 'settings') {
    const localIds = Array.isArray(localRecord.compareIds) ? (localRecord.compareIds as string[]) : [];
    const remoteIds = Array.isArray(remoteRecord.compareIds) ? (remoteRecord.compareIds as string[]) : [];
    const localTime = String(localRecord.clientUpdatedAt || '');
    const remoteTime = String(remoteRecord.clientUpdatedAt || '');
    return {
      id: 'app',
      theme: localTime >= remoteTime ? localRecord.theme || 'light' : remoteRecord.theme || 'light',
      compareIds: Array.from(new Set([...remoteIds, ...localIds])).slice(0, 50),
      clientUpdatedAt: now,
    };
  }

  const merged: Record<string, unknown> = { ...remoteRecord, ...localRecord };
  const localTime = String(localRecord.updatedAt || '');
  const remoteTime = String(remoteRecord.updatedAt || '');
  const primary = localTime >= remoteTime ? localRecord : remoteRecord;
  const secondary = localTime >= remoteTime ? remoteRecord : localRecord;

  for (const key of new Set([...Object.keys(localRecord), ...Object.keys(remoteRecord)])) {
    if (IGNORED_DIFF_KEYS.has(key)) continue;
    const pVal = primary[key];
    const sVal = secondary[key];
    const pEmpty = pVal === undefined || pVal === null || pVal === '';
    const sEmpty = sVal === undefined || sVal === null || sVal === '';

    if (pEmpty && !sEmpty) {
      merged[key] = sVal;
    } else if (!pEmpty) {
      merged[key] = pVal;
    }
  }

  merged.updatedAt = now;
  return merged;
}

function getEntityDisplayLabel(
  entityType: SyncEntityType,
  record: Record<string, unknown> | null,
  fallbackId: string
): string {
  if (!record) return fallbackId;
  if (entityType === 'drugs') {
    return String(record.brandName || record.genericName || fallbackId);
  }
  if (entityType === 'drugBarcodes') {
    return String(record.code || fallbackId);
  }
  if (entityType === 'categories') {
    return String(record.nameAr || record.nameEn || fallbackId);
  }
  if (entityType === 'notes') {
    return String(record.title || 'ملاحظة');
  }
  if (entityType === 'drugBatches') {
    return `${record.drugName || ''} (${record.batchNumber || fallbackId})`.trim();
  }
  if (entityType === 'drugTranslations') {
    return `ترجمة (${String(record.fieldKey || fallbackId)})`;
  }
  if (entityType === 'medicalReferences') {
    return String(record.sourceName || fallbackId);
  }
  if (entityType === 'interactionRules') {
    return `${record.substanceA || ''} × ${record.substanceB || ''}`.trim() || fallbackId;
  }
  if (entityType === 'emergencySales') {
    return `فاتورة طوارئ ${String(record.receiptNumber || fallbackId)}`;
  }
  if (entityType === 'emergencySaleItems') {
    return `${String(record.brandName || record.barcode || 'صنف طوارئ')} (${String(record.receiptNumber || fallbackId)})`;
  }
  if (entityType === 'emergencySaleAudits') {
    return `تدقيق ${String(record.receiptNumber || fallbackId)}`;
  }
  if (entityType === 'emergencyCatalogItems') {
    return `${String(record.brandName || 'كود طوارئ')} (${String(record.barcode || fallbackId)})`;
  }
  if (entityType === 'gpSections') {
    return String(record.titleAr || record.titleEn || fallbackId);
  }
  if (entityType === 'gpTopics') {
    return String(record.titleAr || record.titleEn || fallbackId);
  }
  if (entityType === 'gpAttachments') {
    return String(record.fileName || fallbackId);
  }
  if (entityType === 'settings') {
    return 'إعدادات التطبيق والمقارنة';
  }
  return fallbackId;
}

async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

function uint8ToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, i + CHUNK);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function getUpdatedTimestamp(entityType: SyncEntityType, docData: Record<string, unknown>): string {
  if (entityType === 'settings') return String(docData.clientUpdatedAt || '');
  if (entityType === 'recentlyViewed') return String(docData.viewedAt || '');
  if (entityType === 'changeHistory' || entityType === 'emergencySaleAudits') {
    return String(docData.timestamp || '');
  }
  return String(docData.updatedAt || docData.createdAt || '');
}

const statsListeners = new Set<(stats: SyncSummaryStats) => void>();
const dataChangedCallbacks = new Set<() => void>();
const remoteSettingsCallbacks = new Set<(settings: SyncedAppSettings) => void>();

const QUOTA_BACKOFF_MS = 15 * 60 * 1000;
const QUOTA_BACKOFF_STORAGE_KEY = 'pharma_firestore_quota_backoff_until';
const VISIBILITY_PULL_COOLDOWN_MS = 5 * 60 * 1000;

function getCollectionLimit(entityType: SyncEntityType): number {
  if (entityType === 'changeHistory' || entityType === 'recentlyViewed' || entityType === 'emergencySaleAudits') {
    return 200;
  }
  return 500;
}

function readPersistedQuotaBackoff(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(QUOTA_BACKOFF_STORAGE_KEY);
    const parsed = raw ? Number(raw) : 0;
    if (!Number.isFinite(parsed) || parsed <= Date.now()) {
      window.localStorage.removeItem(QUOTA_BACKOFF_STORAGE_KEY);
      return 0;
    }
    return parsed;
  } catch {
    return 0;
  }
}

function persistQuotaBackoff(untilMs: number): void {
  if (typeof window === 'undefined') return;
  try {
    if (untilMs > Date.now()) {
      window.localStorage.setItem(QUOTA_BACKOFF_STORAGE_KEY, String(untilMs));
    } else {
      window.localStorage.removeItem(QUOTA_BACKOFF_STORAGE_KEY);
    }
  } catch {
    // ignore storage failures
  }
}

function isQuotaExceededError(err: unknown): boolean {
  if (isQuotaError(err)) return true;
  const details = extractSyncErrorDetails(err);
  const code = (details.code || '').toLowerCase();
  const msg = (details.rawMessage || '').toLowerCase();
  return code.includes('resource-exhausted') || msg.includes('quota');
}

let currentUser: User | null = auth.currentUser;
let initialized = false;
let redirectResultChecked = false;
let syncEpoch = 0;
let syncingInFlight: Promise<void> | null = null;
let queuedDebouncedTimer: number | null = null;
let dataNotifyTimer: number | null = null;
let workspaceEnsuredForUid: string | null = null;
let precheckPassedForUid: string | null = null;
let initialPullCompletedForUid: string | null = null;
let listenersAttachedForUid: string | null = null;
let unsubListeners: Unsubscribe[] = [];
let quotaBackoffUntil = readPersistedQuotaBackoff();
let lastFullCycleAt = 0;
let authErrorState: { message: string | null; code: string | null } = {
  message: null,
  code: null,
};
let richImageSyncErrorState: string | null = null;
let redirectInProgressState = false;

function bumpSyncEpoch(): number {
  syncEpoch += 1;
  return syncEpoch;
}

function isSyncRunStillValid(epoch: number, uid: string): boolean {
  return (
    epoch === syncEpoch &&
    Boolean(auth.currentUser && auth.currentUser.uid === uid) &&
    isPharmacySyncActiveForUid(uid)
  );
}

function cancelPendingSyncTimers(): void {
  if (queuedDebouncedTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(queuedDebouncedTimer);
    queuedDebouncedTimer = null;
  }
}

function isInQuotaBackoff(): boolean {
  if (quotaBackoffUntil > Date.now()) return true;
  const stored = readPersistedQuotaBackoff();
  quotaBackoffUntil = stored;
  return stored > Date.now();
}

function clearQuotaBackoff(): void {
  quotaBackoffUntil = 0;
  persistQuotaBackoff(0);
}

function enterQuotaBackoff(err?: unknown): void {
  const details = err ? extractSyncErrorDetails(err) : null;
  const msg = (details?.rawMessage || '').toLowerCase();
  const isDailyLimit = msg.includes('daily') || msg.includes('per day') || msg.includes('free daily');
  const nextMidnight = isDailyLimit ? getNextPacificMidnightMs() + 5 * 60 * 1000 : 0;
  quotaBackoffUntil = Math.max(Date.now() + QUOTA_BACKOFF_MS, nextMidnight);
  persistQuotaBackoff(quotaBackoffUntil);
  detachRealtimeListeners();
  if (queuedDebouncedTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(queuedDebouncedTimer);
    queuedDebouncedTimer = null;
  }
}

function computeMatchesApprovedEmail(email: string | null | undefined): boolean {
  return Boolean(email && email.toLowerCase() === TARGET_SYNC_EMAIL.toLowerCase());
}

let stats: SyncSummaryStats = {
  state: 'pending',
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  isAuthenticated: Boolean(auth.currentUser),
  userEmail: resolveAuthUserEmail(auth.currentUser),
  userUid: auth.currentUser?.uid || null,
  emailVerified: Boolean(auth.currentUser?.emailVerified),
  matchesApprovedEmail: computeMatchesApprovedEmail(resolveAuthUserEmail(auth.currentUser)),
  lastSyncAt: null,
  uploadedCount: 0,
  downloadedCount: 0,
  syncedImagesCount: 0,
  pendingCount: 0,
  conflictsCount: 0,
  lastError: null,
  lastErrorCode: null,
  lastErrorPath: null,
  lastErrorOperation: null,
  precheck: null,
};

function emitStats(): void {
  const snapshot: SyncSummaryStats = {
    ...stats,
    precheck: stats.precheck
      ? { ...stats.precheck, items: stats.precheck.items.map((item) => ({ ...item })) }
      : null,
  };
  for (const listener of statsListeners) {
    try {
      listener(snapshot);
    } catch {
      // keep isolated
    }
  }
}

function setLastErrorFromUnknown(
  err: unknown,
  context?: { operationType?: OperationType | string; path?: string | null }
): string {
  const details = extractSyncErrorDetails(err, context);
  stats.lastError = details.arabicMessage;
  stats.lastErrorCode = details.code;
  stats.lastErrorPath = details.path;
  stats.lastErrorOperation = details.operationType;
  return details.arabicMessage;
}

function clearLastError(): void {
  stats.lastError = null;
  stats.lastErrorCode = null;
  stats.lastErrorPath = null;
  stats.lastErrorOperation = null;
}

function scheduleUiDataRefresh(): void {
  if (typeof window === 'undefined') return;
  if (dataNotifyTimer !== null) {
    window.clearTimeout(dataNotifyTimer);
  }
  dataNotifyTimer = window.setTimeout(() => {
    dataNotifyTimer = null;
    for (const cb of dataChangedCallbacks) {
      try {
        cb();
      } catch {
        // ignore callback errors
      }
    }
  }, 150);
}

async function refreshCountersAndState(overrideState?: SyncVisualState): Promise<void> {
  const [queue, conflicts, persistedLastSync, persistedStats] = await Promise.all([
    getSyncQueueItems(),
    getSyncConflicts(),
    getSyncMeta<string>('last_sync_at'),
    getSyncMeta<{ uploadedCount: number; downloadedCount: number; syncedImagesCount: number }>(
      'sync_counters'
    ),
  ]);

  const policy = getSyncPolicy();
  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const userUid = currentUser?.uid || null;
  const authed = Boolean(currentUser && currentUser.emailVerified);
  const accountMismatch = Boolean(
    policy.enabled && policy.linkedUid && userUid && policy.linkedUid !== userUid
  );
  const activeForCurrentUser = Boolean(userUid && isPharmacySyncActiveForUid(userUid));
  const needsOnboarding = Boolean(
    currentUser && (!policy.onboardingCompleted || !policy.linkedUid || policy.linkedUid !== userUid)
  );
  // Leave any pre-existing syncQueue rows untouched in IndexedDB (zero deletion)
  // while showing 0 active pending uploads when sync is off or paused.
  const pendingCount = activeForCurrentUser ? queue.length : 0;
  const conflictsCount = conflicts.length;

  let computedState: SyncVisualState = overrideState || 'pending';
  if (!activeForCurrentUser) {
    computedState = overrideState === 'syncing' ? 'syncing' : 'pending';
  } else if (!overrideState) {
    if ((stats.lastError || richImageSyncErrorState) && Boolean(currentUser) && online) {
      computedState = 'error';
    } else if (!authed || !online || pendingCount > 0 || conflictsCount > 0) {
      computedState = 'pending';
    } else if (initialPullCompletedForUid === currentUser?.uid) {
      computedState = 'synced';
    } else {
      computedState = 'pending';
    }
  }

  const resolvedEmail = resolveAuthUserEmail(currentUser);
  stats = {
    ...stats,
    state: computedState,
    isOnline: online,
    isAuthenticated: Boolean(currentUser),
    userEmail: resolvedEmail,
    userUid,
    emailVerified: Boolean(currentUser?.emailVerified),
    matchesApprovedEmail: computeMatchesApprovedEmail(resolvedEmail),
    lastSyncAt: persistedLastSync || stats.lastSyncAt,
    uploadedCount: persistedStats?.uploadedCount ?? stats.uploadedCount,
    downloadedCount: persistedStats?.downloadedCount ?? stats.downloadedCount,
    syncedImagesCount: persistedStats?.syncedImagesCount ?? stats.syncedImagesCount,
    pendingCount,
    conflictsCount,
    syncEnabled: policy.enabled,
    syncPaused: policy.paused,
    onboardingCompleted: policy.onboardingCompleted,
    linkedUid: policy.linkedUid,
    linkedEmail: policy.linkedEmail,
    deviceId: policy.deviceId,
    deviceLabel: policy.deviceLabel,
    accountMismatch,
    needsOnboarding,
    authError: authErrorState.message,
    authErrorCode: authErrorState.code,
    richImageSyncError: richImageSyncErrorState,
    redirectInProgress: redirectInProgressState,
  };
  emitStats();
}

async function bumpPersistedCounter(
  delta: Partial<{ uploadedCount: number; downloadedCount: number; syncedImagesCount: number }>
): Promise<void> {
  const current = (await getSyncMeta<{
    uploadedCount: number;
    downloadedCount: number;
    syncedImagesCount: number;
  }>('sync_counters')) || {
    uploadedCount: 0,
    downloadedCount: 0,
    syncedImagesCount: 0,
  };
  const updated = {
    uploadedCount: current.uploadedCount + (delta.uploadedCount || 0),
    downloadedCount: current.downloadedCount + (delta.downloadedCount || 0),
    syncedImagesCount: current.syncedImagesCount + (delta.syncedImagesCount || 0),
  };
  await setSyncMeta('sync_counters', updated);
  stats.uploadedCount = updated.uploadedCount;
  stats.downloadedCount = updated.downloadedCount;
  stats.syncedImagesCount = updated.syncedImagesCount;
}

async function ensureWorkspaceDocument(user: User, forceVerifyWrite = false): Promise<void> {
  if (!forceVerifyWrite && workspaceEnsuredForUid === user.uid) return;
  const workspacePath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const safeEmail = clampStr(
    user.email && user.email.trim().length >= 3 ? user.email.trim() : TARGET_SYNC_EMAIL,
    254
  );
  const safeDisplayName = optStr(user.displayName, 200);
  const metaKey = `workspace_ensured_${user.uid}`;

  let currentOp: OperationType = OperationType.GET;
  try {
    const snap = await getDoc(userRef);
    const now = new Date().toISOString();
    if (!snap.exists()) {
      currentOp = OperationType.CREATE;
      await setDoc(userRef, {
        uid: user.uid,
        ownerId: user.uid,
        email: safeEmail,
        displayName: safeDisplayName,
        syncRevision: 1,
        clientUpdatedAt: now,
        serverCreatedAt: serverTimestamp(),
        serverUpdatedAt: serverTimestamp(),
      });
    } else {
      const existingData = snap.data() as Record<string, unknown>;
      const existingEmail = typeof existingData.email === 'string' ? existingData.email : '';
      const existingDisplayName =
        typeof existingData.displayName === 'string' ? existingData.displayName : null;
      const needsUpdate =
        forceVerifyWrite ||
        existingEmail !== safeEmail ||
        (existingDisplayName ?? null) !== (safeDisplayName ?? null);

      if (needsUpdate) {
        const rawRev = Number(existingData.syncRevision ?? 0);
        const prevRev = Number.isFinite(rawRev) && rawRev >= 0 ? rawRev : 0;
        const updateFields: Record<string, unknown> = {
          displayName: safeDisplayName,
          syncRevision: prevRev + 1,
          clientUpdatedAt: now,
          serverUpdatedAt: serverTimestamp(),
        };
        if (existingEmail !== safeEmail && safeEmail.length >= 3) {
          updateFields.email = safeEmail;
        }
        currentOp = OperationType.UPDATE;
        await updateDoc(userRef, updateFields);
      }
    }
    workspaceEnsuredForUid = user.uid;
    await setSyncMeta(metaKey, { email: safeEmail, displayName: safeDisplayName });
  } catch (err) {
    if (isQuotaExceededError(err)) {
      enterQuotaBackoff(err);
    }
    handleFirestoreError(err, currentOp, workspacePath);
    const tagged = err as Error & { path?: string; operationType?: string };
    if (tagged && typeof tagged === 'object') {
      tagged.path = workspacePath;
      tagged.operationType = currentOp;
    }
    throw err;
  }
}

function buildCreateDocPayload(
  entityType: SyncEntityType,
  record: Record<string, unknown>,
  uid: string,
  now: string,
  mediaMeta?: { size: number; sha256: string; chunkCount: number }
): Record<string, unknown> {
  switch (entityType) {
    case 'categories': {
      const r = record as unknown as Category;
      const fullDesc = String(r.description || '');
      const fullMedInfo = serializeCategoryMedicalInfo(r.medicalInfo);
      return {
        id: r.id,
        ownerId: uid,
        nameAr: clampStr(r.nameAr, 300),
        nameEn: clampStr(r.nameEn, 300),
        description: getCategoryDescPreview(fullDesc),
        medicalInfo:
          fullMedInfo.length <= CATEGORY_DESC_PREVIEW_LIMIT ? fullMedInfo : '',
        icon: optStr(r.icon, 64),
        parentId: optId(r.parentId),
        linkGroupId: optId(r.linkGroupId),
        order: Number.isFinite(Number(r.order)) ? Math.max(0, Number(r.order)) : 0,
        deleted: false,
        createdAt: clampStr(r.createdAt || now, 64),
        updatedAt: clampStr(r.updatedAt || now, 64),
      };
    }
    case 'drugs': {
      const r = record as unknown as Drug;
      return {
        id: r.id,
        ownerId: uid,
        categoryId: optId(r.categoryId),
        genericName: clampStr(r.genericName, 500),
        brandName: clampStr(r.brandName, 500),
        mechanismOfAction: clampStr(r.mechanismOfAction, 20000),
        indications: clampStr(r.indications, 20000),
        contraindications: clampStr(r.contraindications, 20000),
        sideEffects: clampStr(r.sideEffects, 20000),
        dosageForm: clampStr(r.dosageForm, 500),
        strength: clampStr(r.strength, 500),
        dosage: clampStr(r.dosage, 5000),
        administration: clampStr(r.administration, 1000),
        manufacturer: clampStr(r.manufacturer, 500),
        countryOfOrigin: clampStr(r.countryOfOrigin, 300),
        price: clampStr(r.price, 100),
        currency: clampStr(r.currency, 64),
        pharmacistNotes: clampStr(r.pharmacistNotes, 20000),
        barcode: clampStr(r.barcode, 256),
        fullComposition: clampStr(r.fullComposition, 10000),
        excipients: clampStr(r.excipients, 10000),
        packSize: clampStr(r.packSize, 500),
        adultDose: clampStr(r.adultDose, 10000),
        pediatricDose: clampStr(r.pediatricDose, 10000),
        weightBasedDose: clampStr(r.weightBasedDose, 5000),
        geriatricDose: clampStr(r.geriatricDose, 5000),
        renalDose: clampStr(r.renalDose, 10000),
        hepaticDose: clampStr(r.hepaticDose, 10000),
        dosingFrequency: clampStr(r.dosingFrequency, 1000),
        treatmentDuration: clampStr(r.treatmentDuration, 1000),
        maxDose: clampStr(r.maxDose, 1000),
        administrationInstructions: clampStr(r.administrationInstructions, 10000),
        overdoseManagement: clampStr(r.overdoseManagement, 15000),
        pharmacodynamics: clampStr(r.pharmacodynamics, 20000),
        pharmacokinetics: clampStr(r.pharmacokinetics, 20000),
        warningsAndPrecautions: clampStr(r.warningsAndPrecautions, 20000),
        adverseReactions: clampStr(r.adverseReactions, 20000),
        pregnancy: clampStr(r.pregnancy, 10000),
        lactation: clampStr(r.lactation, 10000),
        pediatricUse: clampStr(r.pediatricUse, 10000),
        geriatricUse: clampStr(r.geriatricUse, 10000),
        renalImpairment: clampStr(r.renalImpairment, 10000),
        hepaticImpairment: clampStr(r.hepaticImpairment, 10000),
        overdose: clampStr(r.overdose, 15000),
        monitoringParameters: clampStr(r.monitoringParameters, 10000),
        marketingCompany: clampStr(r.marketingCompany, 500),
        packagingCompany: clampStr(r.packagingCompany, 500),
        registrationNumber: clampStr(r.registrationNumber, 300),
        categoryGroupId: optId(r.categoryGroupId),
        linkedCategoryIds: Array.isArray(r.linkedCategoryIds)
          ? Array.from(
              new Set(
                r.linkedCategoryIds
                  .map((id) => (typeof id === 'string' ? id.trim() : ''))
                  .filter((id) => id && id !== (optId(r.categoryId) || '') && /^[a-zA-Z0-9_-]{1,128}$/.test(id))
              )
            ).slice(0, 100)
          : [],
        deleted: false,
        createdAt: clampStr(typeof r.createdAt === 'string' && r.createdAt.trim() ? r.createdAt : now, 64),
        updatedAt: clampStr(typeof r.updatedAt === 'string' && r.updatedAt.trim() ? r.updatedAt : now, 64),
      };
    }
    case 'drugBarcodes': {
      const r = record as unknown as DrugBarcode;
      const validSymbologies = new Set(['EAN_13', 'EAN_8', 'UPC_A', 'CODE_128']);
      const validStatuses = new Set(['current', 'legacy', 'unused']);
      return {
        id: r.id,
        ownerId: uid,
        drugId: r.drugId,
        code: clampStr(r.code, 256),
        symbology: validSymbologies.has(r.symbology) ? r.symbology : 'CODE_128',
        description: clampStr(r.description, 300),
        status: validStatuses.has(r.status) ? r.status : 'current',
        isPrimary: Boolean(r.isPrimary),
        exceptionReason: optStr(r.exceptionReason, 500),
        deleted: false,
        createdAt: clampStr(r.createdAt || now, 64),
        updatedAt: clampStr(r.updatedAt || now, 64),
      };
    }
    case 'activeIngredients': {
      const r = record as unknown as ActiveIngredient;
      return {
        id: r.id,
        ownerId: uid,
        drugId: r.drugId,
        name: clampStr(r.name, 500),
        normalizedName: clampStr(r.normalizedName, 500),
        strength: clampStr(r.strength, 200),
        unit: optStr(r.unit, 100),
        percentage: optStr(r.percentage, 100),
        deleted: false,
        updatedAt: clampStr(now, 64),
      };
    }
    case 'drugImages': {
      const r = record as unknown as DrugImage;
      return {
        id: r.id,
        ownerId: uid,
        drugId: r.drugId,
        category: clampStr(r.category || 'other', 64),
        caption: optStr(r.caption, 500),
        mimeType: clampStr(r.mimeType || 'image/jpeg', 128),
        isPrimary: Boolean(r.isPrimary),
        order: Number.isFinite(Number(r.order)) ? Math.max(0, Number(r.order)) : 0,
        size: mediaMeta?.size ?? 0,
        sha256: mediaMeta?.sha256 ?? '',
        chunkCount: mediaMeta?.chunkCount ?? 0,
        enhancedFromImageId: optStr(r.enhancedFromImageId, 128),
        studioPreset: optStr(r.studioPreset, 128),
        deleted: false,
        createdAt: clampStr(r.createdAt || now, 64),
        updatedAt: clampStr(now, 64),
      };
    }
    case 'noteAttachments': {
      const r = record as unknown as NoteAttachment;
      return {
        id: r.id,
        ownerId: uid,
        noteId: r.noteId,
        fileName: clampStr(r.fileName || 'attachment', 500),
        mimeType: clampStr(r.mimeType || 'application/octet-stream', 128),
        size: mediaMeta?.size ?? r.size ?? 0,
        sha256: mediaMeta?.sha256 ?? '',
        chunkCount: mediaMeta?.chunkCount ?? 0,
        deleted: false,
        createdAt: clampStr(r.createdAt || now, 64),
        updatedAt: clampStr(now, 64),
      };
    }
    case 'alternatives': {
      const r = record as unknown as AlternativeLink;
      const validMatches = new Set(['exact', 'strength_diff', 'form_diff', 'route_diff', 'manual']);
      return {
        id: r.id,
        ownerId: uid,
        drugId: r.drugId,
        alternativeDrugId: r.alternativeDrugId,
        matchType: validMatches.has(r.matchType) ? r.matchType : 'manual',
        notes: optStr(r.notes, 2000),
        deleted: false,
        createdAt: clampStr(r.createdAt || now, 64),
        updatedAt: clampStr(now, 64),
      };
    }
    case 'favorites': {
      const r = record as unknown as FavoriteRecord;
      return {
        drugId: r.drugId,
        ownerId: uid,
        deleted: false,
        createdAt: clampStr(r.createdAt || now, 64),
        updatedAt: clampStr(now, 64),
      };
    }
    case 'marketAvailability': {
      const r = record as unknown as MarketAvailabilityRecord;
      return {
        drugId: r.drugId,
        ownerId: uid,
        deleted: false,
        createdAt: clampStr(r.createdAt || now, 64),
        updatedAt: clampStr(now, 64),
      };
    }
    case 'notes': {
      const r = record as unknown as PharmacistNote;
      return {
        id: r.id,
        ownerId: uid,
        drugId: optId(r.drugId),
        title: clampStr(r.title, 500),
        content: clampStr(r.content, 50000),
        category: optStr(r.category, 200),
        pinned: Boolean(r.pinned),
        deleted: false,
        createdAt: clampStr(r.createdAt || now, 64),
        updatedAt: clampStr(r.updatedAt || now, 64),
      };
    }
    case 'drugInteractions': {
      const r = record as unknown as DrugInteraction;
      const validSev = new Set(['major', 'moderate', 'minor', 'unknown', 'info']);
      return {
        id: r.id,
        ownerId: uid,
        drugId: r.drugId,
        interactingSubstance: clampStr(r.interactingSubstance, 500),
        severity: validSev.has(r.severity) ? r.severity : 'unknown',
        description: clampStr(r.description, 10000),
        mechanism: optStr(r.mechanism, 5000),
        effect: optStr(r.effect, 5000),
        recommendation: optStr(r.recommendation, 5000),
        sourceName: optStr(r.sourceName, 500),
        sourceUrl: optStr(r.sourceUrl, 2000),
        deleted: false,
        updatedAt: clampStr(now, 64),
      };
    }
    case 'drugBatches': {
      const r = record as unknown as DrugBatch;
      return {
        id: r.id,
        ownerId: uid,
        drugId: optId(r.drugId),
        drugName: clampStr(r.drugName, 500),
        batchNumber: optStr(r.batchNumber, 200),
        manufacturingDate: optStr(r.manufacturingDate, 64),
        expiryDate: clampStr(r.expiryDate, 64),
        quantity: Number.isFinite(Number(r.quantity)) ? Math.max(0, Number(r.quantity)) : 0,
        purchasePrice: optStr(r.purchasePrice, 100),
        sellingPrice: optStr(r.sellingPrice, 100),
        supplier: optStr(r.supplier, 300),
        barcode: optStr(r.barcode, 256),
        notes: optStr(r.notes, 5000),
        status: r.status === 'disposed' ? 'disposed' : 'active',
        disposedAt: optStr(r.disposedAt, 64),
        disposalReason: optStr(r.disposalReason, 1000),
        deleted: false,
        createdAt: clampStr(r.createdAt || now, 64),
        updatedAt: clampStr(r.updatedAt || now, 64),
      };
    }
    case 'medicalReferences': {
      const r = record as unknown as MedicalReference;
      const validTypes = new Set(['FDA', 'DailyMed', 'EMA', 'NHS', 'MedlinePlus', 'Book', 'Guideline', 'Other']);
      return {
        id: r.id,
        ownerId: uid,
        drugId: optId(r.drugId),
        sourceName: clampStr(r.sourceName, 500),
        sourceType: validTypes.has(r.sourceType) ? r.sourceType : 'Other',
        publicationTitle: optStr(r.publicationTitle, 1000),
        url: optStr(r.url, 2000),
        authorOrPublisher: optStr(r.authorOrPublisher, 500),
        publishedDate: optStr(r.publishedDate, 64),
        lastReviewedDate: optStr(r.lastReviewedDate, 64),
        supportedSection: optStr(r.supportedSection, 500),
        pharmacistNotes: optStr(r.pharmacistNotes, 5000),
        verifiedByPharmacist: Boolean(r.verifiedByPharmacist),
        deleted: false,
        createdAt: clampStr(r.createdAt || now, 64),
        updatedAt: clampStr(r.updatedAt || now, 64),
      };
    }
    case 'interactionRules': {
      const r = record as unknown as InteractionRule;
      const validSev = new Set(['major', 'moderate', 'minor', 'unknown']);
      return {
        id: r.id,
        ownerId: uid,
        substanceA: clampStr(r.substanceA, 500),
        normalizedA: clampStr(r.normalizedA, 500),
        substanceB: clampStr(r.substanceB, 500),
        normalizedB: clampStr(r.normalizedB, 500),
        severity: validSev.has(r.severity) ? r.severity : 'unknown',
        mechanism: optStr(r.mechanism, 5000),
        potentialEffect: optStr(r.potentialEffect, 5000),
        recommendation: optStr(r.recommendation, 5000),
        referenceName: optStr(r.referenceName, 500),
        referenceUrl: optStr(r.referenceUrl, 2000),
        reviewed: Boolean(r.reviewed),
        deleted: false,
        createdAt: clampStr(r.createdAt || now, 64),
        updatedAt: clampStr(r.updatedAt || now, 64),
      };
    }
    case 'changeHistory': {
      const r = record as unknown as ChangeHistoryEntry;
      const validEntityTypes = new Set([
        'drug',
        'category',
        'alternative',
        'note',
        'backup',
        'batch',
        'reference',
        'interaction',
        'emergency_sale',
        'general_pharmacology',
      ]);
      const validActions = new Set(['create', 'update', 'delete', 'link', 'unlink', 'restore']);
      return {
        id: r.id,
        ownerId: uid,
        entityType: validEntityTypes.has(r.entityType) ? r.entityType : 'drug',
        entityId: clampStr(r.entityId, 128),
        entityName: clampStr(r.entityName, 500),
        action: validActions.has(r.action) ? r.action : 'update',
        summary: clampStr(r.summary, 2000),
        changes: Array.isArray(r.changes) ? r.changes.slice(0, 100) : null,
        timestamp: clampStr(r.timestamp || now, 64),
      };
    }
    case 'recentlyViewed': {
      const r = record as unknown as RecentlyViewedRecord;
      return {
        drugId: r.drugId,
        ownerId: uid,
        viewedAt: clampStr(r.viewedAt || now, 64),
        deleted: false,
      };
    }
    case 'drugTranslations': {
      const r = record as unknown as DrugFieldTranslation;
      const safeVersions = sanitizeTranslationPreviousVersions(r.previousVersions);
      const payload: Record<string, unknown> = {
        id: r.id,
        ownerId: uid,
        drugId: r.drugId,
        fieldKey: clampStr(r.fieldKey, 128),
        sourceLang: r.sourceLang === 'ar' ? 'ar' : 'en',
        targetLang: r.targetLang === 'ar' ? 'ar' : 'en',
        originalText: clampStr(r.originalText, 20000),
        translatedText: clampStr(r.translatedText, 20000),
        mode: normalizeSyncTranslationMode(r.mode),
        editedManually: Boolean(r.editedManually),
        version:
          Number.isFinite(Number(r.version)) && Number(r.version) >= 1
            ? Math.min(10000, Math.floor(Number(r.version)))
            : 1,
        previousVersions: safeVersions,
        approvedAt: clampStr(r.approvedAt || now, 64),
        deleted: false,
        createdAt: clampStr(r.createdAt || now, 64),
        updatedAt: clampStr(r.updatedAt || now, 64),
      };
      if (r.modelId) payload.modelId = clampStr(r.modelId, 120);
      if (r.sourceLabel) payload.sourceLabel = clampStr(r.sourceLabel, 200);
      return payload;
    }
    case 'emergencySales': {
      const r = record as unknown as EmergencySale;
      const validStatuses = new Set(['saved', 'edited', 'deleted']);
      const hasIncomplete = Boolean(r.hasIncompletePrices || r.netTotal === null || r.grossTotal === null);
      return {
        id: r.id,
        ownerId: uid,
        receiptNumber: clampStr(r.receiptNumber || r.id, 64),
        saleDateLocal: clampStr(r.saleDateLocal, 32),
        saleDateDisplay: clampStr(r.saleDateDisplay, 32),
        saleTimeLocal: clampStr(r.saleTimeLocal, 32),
        saleTimestampLocal: clampStr(r.saleTimestampLocal, 64),
        saleTimezoneOffset: Number.isFinite(Number(r.saleTimezoneOffset)) ? Math.round(Number(r.saleTimezoneOffset)) : 0,
        itemCount: Math.max(1, Math.min(1000, Math.round(Number(r.itemCount) || 1))),
        totalUnits: Math.max(1, Math.min(100000, Math.round(Number(r.totalUnits) || 1))),
        grossTotal: hasIncomplete || r.grossTotal === null || r.grossTotal === undefined
          ? null
          : Math.max(0, Number(r.grossTotal) || 0),
        discountTotal: Math.max(0, Number(r.discountTotal) || 0),
        netTotal: hasIncomplete || r.netTotal === null || r.netTotal === undefined
          ? null
          : Math.max(0, Number(r.netTotal) || 0),
        hasIncompletePrices: hasIncomplete,
        unpricedItemsCount: Math.max(0, Math.min(1000, Math.round(Number(r.unpricedItemsCount) || 0))),
        unnamedItemsCount: Math.max(0, Math.min(1000, Math.round(Number(r.unnamedItemsCount) || 0))),
        pricedSubtotalGross: Math.max(0, Number(r.pricedSubtotalGross ?? r.grossTotal ?? 0) || 0),
        pricedSubtotalNet: Math.max(0, Number(r.pricedSubtotalNet ?? r.netTotal ?? 0) || 0),
        currency: clampStr(r.currency || 'SAR', 16),
        notes: clampStr(r.notes || '', 3000),
        status: validStatuses.has(r.status) ? r.status : 'saved',
        createdByUid: optStr(r.createdByUid, 128),
        createdByName: clampStr(r.createdByName || 'الصيدلي المحلي', 200),
        lastEditedByName: optStr(r.lastEditedByName, 200),
        lastEditReason: optStr(r.lastEditReason, 500),
        deletedAt: optStr(r.deletedAt, 64),
        deletedByName: optStr(r.deletedByName, 200),
        deleteReason: optStr(r.deleteReason, 500),
        deleted: false,
        createdAt: clampStr(r.createdAt || now, 64),
        updatedAt: clampStr(r.updatedAt || now, 64),
      };
    }
    case 'emergencySaleItems': {
      const r = record as unknown as EmergencySaleItem;
      const validCatalog = new Set(['in_database', 'temporary_unknown']);
      const validPrice = new Set(['saved', 'google', 'manual', 'unspecified']);
      const validTitan = new Set(['pending', 'reviewed', 'entered_in_titan']);
      const priceDefined =
        r.priceDefined !== false &&
        r.priceStatus !== 'unspecified' &&
        r.priceSource !== 'unspecified' &&
        r.unitPrice !== null &&
        r.unitPrice !== undefined &&
        Number.isFinite(Number(r.unitPrice));
      const cleanBrand = clampStr((r.brandName || '').trim() === 'صنف بدون اسم' ? '' : (r.brandName || ''), 300);
      return {
        id: r.id,
        ownerId: uid,
        saleId: r.saleId,
        receiptNumber: clampStr(r.receiptNumber || r.saleId, 64),
        drugId: optId(r.drugId),
        emergencyCatalogId: optId(r.emergencyCatalogId),
        brandName: cleanBrand,
        hasName: Boolean(cleanBrand.trim()),
        genericName: clampStr(r.genericName || '', 300),
        strength: clampStr(r.strength || '', 160),
        dosageForm: clampStr(r.dosageForm || '', 160),
        packSize: clampStr(r.packSize || '', 160),
        barcode: clampStr(r.barcode || '', 256),
        hasBarcode: Boolean(r.hasBarcode),
        barcodeValid: r.barcodeValid !== false,
        barcodeWarning: optStr(r.barcodeWarning, 500),
        unitPrice: priceDefined ? Math.max(0, Number(r.unitPrice) || 0) : null,
        priceDefined,
        priceStatus: priceDefined ? 'defined' : 'unspecified',
        savedReferencePrice: optStr(r.savedReferencePrice, 100),
        quantity: Math.max(1, Math.min(100000, Math.round(Number(r.quantity) || 1))),
        grossTotal: priceDefined ? Math.max(0, Number(r.grossTotal) || 0) : null,
        lineDiscount: Math.max(0, Number(r.lineDiscount) || 0),
        netTotal: priceDefined ? Math.max(0, Number(r.netTotal) || 0) : null,
        catalogStatus: validCatalog.has(r.catalogStatus) ? r.catalogStatus : 'temporary_unknown',
        priceSource: !priceDefined
          ? 'unspecified'
          : validPrice.has(r.priceSource)
            ? r.priceSource
            : 'manual',
        priceSourceNote: optStr(r.priceSourceNote, 500),
        priceSourceUrl: optStr(r.priceSourceUrl, 1000),
        priceCheckedAt: optStr(r.priceCheckedAt, 64),
        itemNotes: optStr(r.itemNotes, 1000),
        saleDateLocal: clampStr(r.saleDateLocal, 32),
        saleDateDisplay: clampStr(r.saleDateDisplay, 32),
        saleTimeLocal: clampStr(r.saleTimeLocal, 32),
        saleTimestampLocal: clampStr(r.saleTimestampLocal, 64),
        saleTimezoneOffset: Number.isFinite(Number(r.saleTimezoneOffset)) ? Math.round(Number(r.saleTimezoneOffset)) : 0,
        titanStatus: validTitan.has(r.titanStatus) ? r.titanStatus : 'pending',
        titanReviewedAt: optStr(r.titanReviewedAt, 64),
        titanEnteredAt: optStr(r.titanEnteredAt, 64),
        titanUpdatedBy: optStr(r.titanUpdatedBy, 200),
        linkedDrugAt: optStr(r.linkedDrugAt, 64),
        deleted: false,
        createdAt: clampStr(r.createdAt || now, 64),
        updatedAt: clampStr(r.updatedAt || now, 64),
      };
    }
    case 'emergencySaleAudits': {
      const r = record as unknown as EmergencySaleAuditEntry;
      const validActions = new Set(['create', 'edit', 'delete', 'titan_status', 'link_drug', 'item_note', 'complete_data']);
      return {
        id: r.id,
        ownerId: uid,
        saleId: r.saleId,
        itemId: optId(r.itemId),
        receiptNumber: clampStr(r.receiptNumber || r.saleId, 64),
        action: validActions.has(r.action) ? r.action : 'create',
        summary: clampStr(r.summary || 'تحديث مبيعات الطوارئ', 3000),
        reason: optStr(r.reason, 500),
        actorUid: optStr(r.actorUid, 128),
        actorName: clampStr(r.actorName || 'الصيدلي المحلي', 200),
        changes: Array.isArray(r.changes) ? r.changes.slice(0, 100) : null,
        timestamp: clampStr(r.timestamp || now, 64),
      };
    }
    case 'emergencyCatalogItems': {
      const r = record as unknown as EmergencyCatalogItem;
      const validPrice = new Set(['saved', 'google', 'manual', 'unspecified']);
      const validSymbologies = new Set(['EAN_13', 'EAN_8', 'UPC_A', 'CODE_128']);
      const hasPrice = r.unitPrice !== null && r.unitPrice !== undefined && Number.isFinite(Number(r.unitPrice));
      return {
        id: r.id,
        ownerId: uid,
        barcode: clampStr(r.barcode || r.id, 256),
        barcodeValid: Boolean(r.barcodeValid),
        barcodeSymbology: r.barcodeSymbology && validSymbologies.has(r.barcodeSymbology) ? r.barcodeSymbology : null,
        barcodeWarning: optStr(r.barcodeWarning, 500),
        brandName: clampStr(r.brandName || '', 300),
        genericName: clampStr(r.genericName || '', 300),
        strength: clampStr(r.strength || '', 160),
        dosageForm: clampStr(r.dosageForm || '', 160),
        packSize: clampStr(r.packSize || '', 160),
        unitPrice: hasPrice ? Math.max(0, Number(r.unitPrice) || 0) : null,
        priceSource: hasPrice
          ? r.priceSource && validPrice.has(r.priceSource)
            ? r.priceSource
            : 'manual'
          : 'unspecified',
        priceSourceNote: optStr(r.priceSourceNote, 500),
        priceSourceUrl: optStr(r.priceSourceUrl, 1000),
        priceCheckedAt: optStr(r.priceCheckedAt, 64),
        notes: optStr(r.notes, 1000),
        linkedDrugId: optId(r.linkedDrugId),
        addedDateLocal: clampStr(r.addedDateLocal, 32),
        addedDateDisplay: clampStr(r.addedDateDisplay, 32),
        addedTimeLocal: clampStr(r.addedTimeLocal, 32),
        addedTimestampLocal: clampStr(r.addedTimestampLocal, 64),
        addedTimezoneOffset: Number.isFinite(Number(r.addedTimezoneOffset)) ? Math.round(Number(r.addedTimezoneOffset)) : 0,
        addedByUid: optStr(r.addedByUid, 128),
        addedByName: clampStr(r.addedByName || 'الصيدلي المحلي', 200),
        deleted: false,
        createdAt: clampStr(r.createdAt || now, 64),
        updatedAt: clampStr(r.updatedAt || now, 64),
      };
    }
    case 'gpSections': {
      const r = record as unknown as GpSection;
      return {
        id: r.id,
        ownerId: uid,
        titleAr: clampStr(r.titleAr, 300),
        titleEn: clampStr(r.titleEn || '', 300),
        description: clampStr(r.description || '', 3000),
        icon: optStr(r.icon, 64),
        order: Number.isFinite(Number(r.order)) ? Math.max(0, Math.min(10000, Math.round(Number(r.order)))) : 0,
        deleted: false,
        createdAt: clampStr(r.createdAt || now, 64),
        updatedAt: clampStr(r.updatedAt || now, 64),
      };
    }
    case 'gpTopics': {
      const r = record as unknown as GpTopic;
      return {
        id: r.id,
        ownerId: uid,
        sectionId: r.sectionId,
        titleAr: clampStr(r.titleAr, 300),
        titleEn: clampStr(r.titleEn || '', 300),
        order: Number.isFinite(Number(r.order)) ? Math.max(0, Math.min(10000, Math.round(Number(r.order)))) : 0,
        definition: optStr(r.definition, 25000),
        mechanism: optStr(r.mechanism, 25000),
        detailedContent: optStr(r.detailedContent, 150000),
        clinicalExamples: optStr(r.clinicalExamples, 25000),
        keyPointsJson: r.keyPoints?.length ? clampStr(JSON.stringify(r.keyPoints), 25000) : null,
        warningsJson: r.warnings?.length ? clampStr(JSON.stringify(r.warnings), 25000) : null,
        englishTermsJson: r.englishTerms?.length ? clampStr(JSON.stringify(r.englishTerms), 20000) : null,
        comparisonTablesJson: r.comparisonTables?.length ? clampStr(JSON.stringify(r.comparisonTables), 80000) : null,
        mindMapNodesJson: r.mindMapNodes?.length ? clampStr(JSON.stringify(r.mindMapNodes), 40000) : null,
        referencesJson: r.references?.length ? clampStr(JSON.stringify(r.references), 20000) : null,
        linkedTopicIdsJson: r.linkedTopicIds?.length ? clampStr(JSON.stringify(r.linkedTopicIds), 10000) : null,
        sourceMetaJson: r.sourceMeta ? clampStr(JSON.stringify(r.sourceMeta), 20000) : null,
        deleted: false,
        createdAt: clampStr(r.createdAt || now, 64),
        updatedAt: clampStr(r.updatedAt || now, 64),
      };
    }
    case 'gpAttachments': {
      const r = record as unknown as GpAttachment;
      const validKinds = new Set(['image', 'diagram', 'pdf']);
      return {
        id: r.id,
        ownerId: uid,
        topicId: r.topicId,
        kind: validKinds.has(r.kind) ? r.kind : 'image',
        fileName: clampStr(r.fileName || 'attachment', 500),
        mimeType: clampStr(r.mimeType || 'application/octet-stream', 128),
        size: mediaMeta?.size ?? r.size ?? 0,
        sha256: mediaMeta?.sha256 ?? '',
        chunkCount: mediaMeta?.chunkCount ?? 0,
        caption: optStr(r.caption, 500),
        order: Number.isFinite(Number(r.order)) ? Math.max(0, Math.min(10000, Math.round(Number(r.order)))) : 0,
        deleted: false,
        createdAt: clampStr(r.createdAt || now, 64),
        updatedAt: clampStr(r.updatedAt || now, 64),
      };
    }
    case 'settings': {
      const r = record as unknown as SyncedAppSettings;
      return {
        id: 'app',
        ownerId: uid,
        theme: r.theme === 'dark' ? 'dark' : 'light',
        compareIds: Array.isArray(r.compareIds) ? r.compareIds.slice(0, 50) : [],
        clientUpdatedAt: clampStr(r.clientUpdatedAt || now, 64),
      };
    }
  }
}

function buildUpdateDocPayload(
  entityType: SyncEntityType,
  createPayload: Record<string, unknown>
): Record<string, unknown> {
  const clone: Record<string, unknown> = { ...createPayload };
  delete clone.id;
  delete clone.ownerId;
  delete clone.createdAt;

  if (entityType === 'drugImages') {
    delete clone.drugId;
  } else if (entityType === 'gpAttachments') {
    delete clone.topicId;
  } else if (entityType === 'alternatives') {
    delete clone.drugId;
    delete clone.alternativeDrugId;
  } else if (entityType === 'favorites') {
    delete clone.drugId;
  } else if (entityType === 'marketAvailability') {
    delete clone.drugId;
  } else if (entityType === 'noteAttachments') {
    delete clone.noteId;
  } else if (entityType === 'recentlyViewed') {
    delete clone.drugId;
  } else if (entityType === 'drugTranslations') {
    delete clone.drugId;
    delete clone.fieldKey;
  } else if (entityType === 'drugBarcodes') {
    delete clone.drugId;
  } else if (entityType === 'emergencySales') {
    delete clone.receiptNumber;
    delete clone.saleDateLocal;
    delete clone.saleDateDisplay;
    delete clone.saleTimeLocal;
    delete clone.saleTimestampLocal;
    delete clone.saleTimezoneOffset;
    delete clone.createdByUid;
    delete clone.createdByName;
  } else if (entityType === 'emergencySaleItems') {
    delete clone.saleId;
    delete clone.receiptNumber;
    delete clone.saleDateLocal;
    delete clone.saleDateDisplay;
    delete clone.saleTimeLocal;
    delete clone.saleTimestampLocal;
    delete clone.saleTimezoneOffset;
  } else if (entityType === 'emergencyCatalogItems') {
    delete clone.barcode;
    delete clone.addedDateLocal;
    delete clone.addedDateDisplay;
    delete clone.addedTimeLocal;
    delete clone.addedTimestampLocal;
    delete clone.addedTimezoneOffset;
    delete clone.addedByUid;
    delete clone.addedByName;
  }

  return clone;
}

const ALLOWED_REMOTE_KEYS_BY_ENTITY: Partial<Record<SyncEntityType, Set<string>>> = {
  categories: new Set([
    'id', 'ownerId', 'nameAr', 'nameEn', 'description', 'fullDescChunkCount',
    'medicalInfo', 'medicalInfoChunkCount', 'icon', 'parentId', 'linkGroupId', 'order',
    'deleted', 'createdAt', 'updatedAt', 'serverCreatedAt', 'serverUpdatedAt',
  ]),
  drugs: new Set([
    'id', 'ownerId', 'categoryId', 'genericName', 'brandName', 'mechanismOfAction',
    'indications', 'contraindications', 'sideEffects', 'dosageForm', 'strength', 'dosage',
    'administration', 'manufacturer', 'countryOfOrigin', 'price', 'currency',
    'pharmacistNotes', 'barcode', 'fullComposition', 'excipients', 'packSize',
    'adultDose', 'pediatricDose', 'weightBasedDose', 'geriatricDose', 'renalDose',
    'hepaticDose', 'dosingFrequency', 'treatmentDuration', 'maxDose',
    'administrationInstructions', 'overdoseManagement', 'pharmacodynamics',
    'pharmacokinetics', 'warningsAndPrecautions', 'adverseReactions', 'pregnancy',
    'lactation', 'pediatricUse', 'geriatricUse', 'renalImpairment', 'hepaticImpairment',
    'overdose', 'monitoringParameters', 'marketingCompany', 'packagingCompany', 'registrationNumber', 'categoryGroupId', 'linkedCategoryIds',
    'deleted', 'createdAt', 'updatedAt', 'serverCreatedAt', 'serverUpdatedAt',
  ]),
  drugBarcodes: new Set([
    'id', 'ownerId', 'drugId', 'code', 'symbology', 'description', 'status', 'isPrimary',
    'exceptionReason', 'deleted', 'createdAt', 'updatedAt', 'serverCreatedAt', 'serverUpdatedAt',
  ]),
  activeIngredients: new Set([
    'id', 'ownerId', 'drugId', 'name', 'normalizedName', 'strength', 'unit', 'percentage',
    'deleted', 'updatedAt', 'serverCreatedAt', 'serverUpdatedAt',
  ]),
  drugImages: new Set([
    'id', 'ownerId', 'drugId', 'category', 'caption', 'mimeType', 'isPrimary', 'order',
    'size', 'sha256', 'chunkCount', 'enhancedFromImageId', 'studioPreset',
    'deleted', 'createdAt', 'updatedAt', 'serverCreatedAt', 'serverUpdatedAt',
  ]),
  alternatives: new Set([
    'id', 'ownerId', 'drugId', 'alternativeDrugId', 'matchType', 'notes',
    'deleted', 'createdAt', 'updatedAt', 'serverCreatedAt', 'serverUpdatedAt',
  ]),
  favorites: new Set([
    'drugId', 'ownerId', 'deleted', 'createdAt', 'updatedAt', 'serverCreatedAt', 'serverUpdatedAt',
  ]),
  marketAvailability: new Set([
    'drugId', 'ownerId', 'deleted', 'createdAt', 'updatedAt', 'serverCreatedAt', 'serverUpdatedAt',
  ]),
  notes: new Set([
    'id', 'ownerId', 'drugId', 'title', 'content', 'category', 'pinned',
    'deleted', 'createdAt', 'updatedAt', 'serverCreatedAt', 'serverUpdatedAt',
  ]),
  noteAttachments: new Set([
    'id', 'ownerId', 'noteId', 'fileName', 'mimeType', 'size', 'sha256', 'chunkCount',
    'deleted', 'createdAt', 'updatedAt', 'serverCreatedAt', 'serverUpdatedAt',
  ]),
  drugInteractions: new Set([
    'id', 'ownerId', 'drugId', 'interactingSubstance', 'severity', 'description',
    'mechanism', 'effect', 'recommendation', 'sourceName', 'sourceUrl',
    'deleted', 'updatedAt', 'serverCreatedAt', 'serverUpdatedAt',
  ]),
  drugBatches: new Set([
    'id', 'ownerId', 'drugId', 'drugName', 'batchNumber', 'manufacturingDate', 'expiryDate',
    'quantity', 'purchasePrice', 'sellingPrice', 'supplier', 'barcode', 'notes', 'status',
    'disposedAt', 'disposalReason', 'deleted', 'createdAt', 'updatedAt', 'serverCreatedAt', 'serverUpdatedAt',
  ]),
  medicalReferences: new Set([
    'id', 'ownerId', 'drugId', 'sourceName', 'sourceType', 'publicationTitle', 'url',
    'authorOrPublisher', 'publishedDate', 'lastReviewedDate', 'supportedSection',
    'pharmacistNotes', 'verifiedByPharmacist', 'deleted', 'createdAt', 'updatedAt',
    'serverCreatedAt', 'serverUpdatedAt',
  ]),
  interactionRules: new Set([
    'id', 'ownerId', 'substanceA', 'normalizedA', 'substanceB', 'normalizedB', 'severity',
    'mechanism', 'potentialEffect', 'recommendation', 'referenceName', 'referenceUrl',
    'reviewed', 'deleted', 'createdAt', 'updatedAt', 'serverCreatedAt', 'serverUpdatedAt',
  ]),
  recentlyViewed: new Set([
    'drugId', 'ownerId', 'viewedAt', 'deleted', 'serverCreatedAt', 'serverUpdatedAt',
  ]),
  drugTranslations: new Set([
    'id', 'ownerId', 'drugId', 'fieldKey', 'sourceLang', 'targetLang', 'originalText',
    'translatedText', 'mode', 'modelId', 'sourceLabel', 'editedManually', 'version',
    'previousVersions', 'approvedAt', 'deleted', 'createdAt', 'updatedAt',
    'serverCreatedAt', 'serverUpdatedAt',
  ]),
  emergencySales: new Set([
    'id', 'ownerId', 'receiptNumber', 'saleDateLocal', 'saleDateDisplay', 'saleTimeLocal',
    'saleTimestampLocal', 'saleTimezoneOffset', 'itemCount', 'totalUnits', 'grossTotal',
    'discountTotal', 'netTotal', 'hasIncompletePrices', 'unpricedItemsCount',
    'unnamedItemsCount', 'pricedSubtotalGross', 'pricedSubtotalNet', 'currency', 'notes',
    'status', 'createdByUid', 'createdByName', 'lastEditedByName', 'lastEditReason',
    'deletedAt', 'deletedByName', 'deleteReason', 'deleted', 'createdAt', 'updatedAt',
    'serverCreatedAt', 'serverUpdatedAt',
  ]),
  emergencySaleItems: new Set([
    'id', 'ownerId', 'saleId', 'receiptNumber', 'drugId', 'emergencyCatalogId', 'brandName',
    'hasName', 'genericName', 'strength', 'dosageForm', 'packSize', 'barcode', 'hasBarcode',
    'barcodeValid', 'barcodeWarning', 'unitPrice', 'priceDefined', 'priceStatus',
    'savedReferencePrice', 'quantity', 'grossTotal', 'lineDiscount', 'netTotal',
    'catalogStatus', 'priceSource', 'priceSourceNote', 'priceSourceUrl', 'priceCheckedAt',
    'itemNotes', 'saleDateLocal', 'saleDateDisplay', 'saleTimeLocal', 'saleTimestampLocal',
    'saleTimezoneOffset', 'titanStatus', 'titanReviewedAt', 'titanEnteredAt',
    'titanUpdatedBy', 'linkedDrugAt', 'deleted', 'createdAt', 'updatedAt',
    'serverCreatedAt', 'serverUpdatedAt',
  ]),
  emergencyCatalogItems: new Set([
    'id', 'ownerId', 'barcode', 'barcodeValid', 'barcodeSymbology', 'barcodeWarning',
    'brandName', 'genericName', 'strength', 'dosageForm', 'packSize', 'unitPrice',
    'priceSource', 'priceSourceNote', 'priceSourceUrl', 'priceCheckedAt', 'notes',
    'linkedDrugId', 'addedDateLocal', 'addedDateDisplay', 'addedTimeLocal',
    'addedTimestampLocal', 'addedTimezoneOffset', 'addedByUid', 'addedByName',
    'deleted', 'createdAt', 'updatedAt', 'serverCreatedAt', 'serverUpdatedAt',
  ]),
  gpSections: new Set([
    'id', 'ownerId', 'titleAr', 'titleEn', 'description', 'icon', 'order',
    'deleted', 'createdAt', 'updatedAt', 'serverCreatedAt', 'serverUpdatedAt',
  ]),
  gpTopics: new Set([
    'id', 'ownerId', 'sectionId', 'titleAr', 'titleEn', 'order', 'definition', 'mechanism',
    'detailedContent', 'clinicalExamples', 'keyPointsJson', 'warningsJson', 'englishTermsJson',
    'comparisonTablesJson', 'mindMapNodesJson', 'referencesJson', 'linkedTopicIdsJson',
    'sourceMetaJson', 'deleted', 'createdAt', 'updatedAt', 'serverCreatedAt', 'serverUpdatedAt',
  ]),
  gpAttachments: new Set([
    'id', 'ownerId', 'topicId', 'kind', 'fileName', 'mimeType', 'size', 'sha256', 'chunkCount',
    'caption', 'order', 'deleted', 'createdAt', 'updatedAt', 'serverCreatedAt', 'serverUpdatedAt',
  ]),
  settings: new Set([
    'id', 'ownerId', 'theme', 'compareIds', 'clientUpdatedAt', 'serverCreatedAt', 'serverUpdatedAt',
  ]),
};

function isFirestoreTimestamp(value: unknown): boolean {
  return (
    value instanceof Timestamp ||
    (typeof value === 'object' &&
      value !== null &&
      typeof (value as { toMillis?: unknown }).toMillis === 'function')
  );
}

function isCompatibleRemoteDoc(
  entityType: SyncEntityType,
  existingData: Record<string, unknown> | null,
  uid: string,
  entityId?: string
): boolean {
  if (!existingData) return false;
  if (existingData.ownerId !== uid) return false;
  if (!isFirestoreTimestamp(existingData.serverCreatedAt)) return false;

  if (entityId) {
    if (
      entityType === 'favorites' ||
      entityType === 'marketAvailability' ||
      entityType === 'recentlyViewed'
    ) {
      if (existingData.drugId !== entityId) return false;
    } else if (existingData.id !== entityId) {
      return false;
    }
  }

  if (
    entityType !== 'settings' &&
    entityType !== 'changeHistory' &&
    entityType !== 'emergencySaleAudits' &&
    typeof existingData.deleted !== 'boolean'
  ) {
    return false;
  }
  if (
    entityType !== 'settings' &&
    entityType !== 'changeHistory' &&
    entityType !== 'emergencySaleAudits' &&
    entityType !== 'activeIngredients' &&
    entityType !== 'drugInteractions' &&
    entityType !== 'recentlyViewed' &&
    (typeof existingData.createdAt !== 'string' || existingData.createdAt.length > 64)
  ) {
    return false;
  }

  const allowedKeys = ALLOWED_REMOTE_KEYS_BY_ENTITY[entityType];
  if (allowedKeys) {
    for (const key of Object.keys(existingData)) {
      if (!allowedKeys.has(key)) {
        return false;
      }
    }
  }
  return true;
}

function arePayloadFieldsEqual(
  updatePayload: Record<string, unknown>,
  existingData: Record<string, unknown>
): boolean {
  for (const [key, nextVal] of Object.entries(updatePayload)) {
    if (key === 'updatedAt' || key === 'clientUpdatedAt' || key === 'viewedAt' || key === 'serverUpdatedAt') {
      continue;
    }
    const prevVal = existingData[key] === undefined ? null : existingData[key];
    const normNext = nextVal === undefined ? null : nextVal;
    if (Array.isArray(prevVal) || Array.isArray(normNext)) {
      if (JSON.stringify(prevVal) !== JSON.stringify(normNext)) return false;
    } else if (prevVal !== normNext) {
      return false;
    }
  }
  return true;
}

async function uploadCategoryDescriptionChunks(
  uid: string,
  categoryId: string,
  fullDescription: string,
  now: string
): Promise<number> {
  if (!isPharmacySyncActiveForUid(uid)) return 0;
  const chunks = splitTextIntoSyncChunks(fullDescription);
  for (let i = 0; i < chunks.length; i++) {
    const chunkId = `${categoryId}_desc__chunk_${i}`;
    const chunkRef = doc(db, 'users', uid, 'mediaChunks', chunkId);
    const snap = await getDoc(chunkRef);
    const existingChunk = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    const compatible =
      existingChunk &&
      existingChunk.ownerId === uid &&
      existingChunk.serverCreatedAt != null &&
      existingChunk.assetId === categoryId &&
      existingChunk.kind === 'category_desc' &&
      existingChunk.chunkIndex === i;

    if (!snap.exists() || !compatible) {
      if (snap.exists()) {
        await deleteDoc(chunkRef);
      }
      await setDoc(chunkRef, {
        id: chunkId,
        ownerId: uid,
        assetId: categoryId,
        kind: 'category_desc',
        chunkIndex: i,
        data: chunks[i],
        deleted: false,
        updatedAt: now,
        serverCreatedAt: serverTimestamp(),
        serverUpdatedAt: serverTimestamp(),
      });
    } else if (existingChunk.data !== chunks[i] || existingChunk.deleted === true) {
      await updateDoc(chunkRef, {
        data: chunks[i],
        deleted: false,
        updatedAt: now,
        serverUpdatedAt: serverTimestamp(),
      });
    }
  }
  return chunks.length;
}

async function downloadCategoryDescriptionChunks(
  uid: string,
  categoryId: string,
  chunkCount: number
): Promise<string | null> {
  if (!isPharmacySyncActiveForUid(uid)) return null;
  if (!Number.isFinite(chunkCount) || chunkCount <= 0) return null;
  const parts: string[] = [];
  for (let i = 0; i < chunkCount; i++) {
    const chunkId = `${categoryId}_desc__chunk_${i}`;
    const chunkSnap = await getDoc(doc(db, 'users', uid, 'mediaChunks', chunkId));
    if (!chunkSnap.exists()) return null;
    const chunkData = chunkSnap.data() as Record<string, unknown>;
    if (chunkData.deleted === true || chunkData.ownerId !== uid) return null;
    parts.push(String(chunkData.data || ''));
  }
  return joinTextFromSyncChunks(parts);
}

async function uploadCategoryMedicalInfoChunks(
  uid: string,
  categoryId: string,
  fullMedicalInfoJson: string,
  now: string
): Promise<number> {
  if (!isPharmacySyncActiveForUid(uid)) return 0;
  const chunks = splitTextIntoSyncChunks(fullMedicalInfoJson);
  for (let i = 0; i < chunks.length; i++) {
    const chunkId = `${categoryId}_med__chunk_${i}`;
    const chunkRef = doc(db, 'users', uid, 'mediaChunks', chunkId);
    const snap = await getDoc(chunkRef);
    const existingChunk = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    const compatible =
      existingChunk &&
      existingChunk.ownerId === uid &&
      existingChunk.serverCreatedAt != null &&
      existingChunk.assetId === categoryId &&
      existingChunk.kind === 'category_med_info' &&
      existingChunk.chunkIndex === i;

    if (!snap.exists() || !compatible) {
      if (snap.exists()) {
        await deleteDoc(chunkRef);
      }
      await setDoc(chunkRef, {
        id: chunkId,
        ownerId: uid,
        assetId: categoryId,
        kind: 'category_med_info',
        chunkIndex: i,
        data: chunks[i],
        deleted: false,
        updatedAt: now,
        serverCreatedAt: serverTimestamp(),
        serverUpdatedAt: serverTimestamp(),
      });
    } else if (existingChunk.data !== chunks[i] || existingChunk.deleted === true) {
      await updateDoc(chunkRef, {
        data: chunks[i],
        deleted: false,
        updatedAt: now,
        serverUpdatedAt: serverTimestamp(),
      });
    }
  }
  return chunks.length;
}

async function downloadCategoryMedicalInfoChunks(
  uid: string,
  categoryId: string,
  chunkCount: number
): Promise<string | null> {
  if (!isPharmacySyncActiveForUid(uid)) return null;
  if (!Number.isFinite(chunkCount) || chunkCount <= 0) return null;
  const parts: string[] = [];
  for (let i = 0; i < chunkCount; i++) {
    const chunkId = `${categoryId}_med__chunk_${i}`;
    const chunkSnap = await getDoc(doc(db, 'users', uid, 'mediaChunks', chunkId));
    if (!chunkSnap.exists()) return null;
    const chunkData = chunkSnap.data() as Record<string, unknown>;
    if (chunkData.deleted === true || chunkData.ownerId !== uid) return null;
    parts.push(String(chunkData.data || ''));
  }
  return joinTextFromSyncChunks(parts);
}

async function uploadMediaChunks(
  uid: string,
  assetId: string,
  kind: 'drug_image' | 'note_attachment' | 'gp_attachment' | 'rich_image',
  blob: Blob,
  now: string,
  precomputed?: { buf: ArrayBuffer; sha256: string }
): Promise<{ size: number; sha256: string; chunkCount: number }> {
  const buf = precomputed?.buf ?? (await blob.arrayBuffer());
  const sha256 = precomputed?.sha256 ?? (await computeSha256Hex(buf));
  const base64 = uint8ToBase64(new Uint8Array(buf));
  const totalChunks = Math.max(1, Math.ceil(base64.length / MEDIA_CHUNK_CHAR_LIMIT));

  if (totalChunks > MAX_CHUNK_COUNT) {
    throw new Error('حجم الصورة يتجاوز الحد الأقصى المسموح به للمزامنة السحابية (10 ميجابايت).');
  }

  for (let i = 0; i < totalChunks; i++) {
    const chunkId = `${assetId}__chunk_${i}`;
    const chunkPath = `users/${uid}/mediaChunks/${chunkId}`;
    const slice = base64.slice(i * MEDIA_CHUNK_CHAR_LIMIT, (i + 1) * MEDIA_CHUNK_CHAR_LIMIT);
    const chunkRef = doc(db, 'users', uid, 'mediaChunks', chunkId);
    let currentOp = OperationType.GET;
    try {
      const snap = await getDoc(chunkRef);
      const existingChunk = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
      const chunkCompatible =
        existingChunk &&
        existingChunk.ownerId === uid &&
        existingChunk.serverCreatedAt != null &&
        existingChunk.assetId === assetId &&
        existingChunk.kind === kind &&
        existingChunk.chunkIndex === i;

      if (!snap.exists() || !chunkCompatible) {
        if (snap.exists()) {
          currentOp = OperationType.DELETE;
          await deleteDoc(chunkRef);
        }
        currentOp = OperationType.CREATE;
        await setDoc(chunkRef, {
          id: chunkId,
          ownerId: uid,
          assetId,
          kind,
          chunkIndex: i,
          data: slice,
          deleted: false,
          updatedAt: now,
          serverCreatedAt: serverTimestamp(),
          serverUpdatedAt: serverTimestamp(),
        });
      } else if (existingChunk.data !== slice || existingChunk.deleted === true) {
        currentOp = OperationType.UPDATE;
        await updateDoc(chunkRef, {
          data: slice,
          deleted: false,
          updatedAt: now,
          serverUpdatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, currentOp, chunkPath);
      const tagged = err as Error & { path?: string; operationType?: string };
      if (tagged && typeof tagged === 'object') {
        tagged.path = tagged.path || chunkPath;
        tagged.operationType = tagged.operationType || currentOp;
      }
      throw err;
    }
  }

  await setSyncMeta(`media_sha_${assetId}`, { sha256, chunkCount: totalChunks, size: blob.size });
  return { size: blob.size, sha256, chunkCount: totalChunks };
}

async function downloadMediaBlob(
  uid: string,
  assetId: string,
  chunkCount: number,
  expectedSha256: string,
  mimeType: string
): Promise<Blob> {
  if (chunkCount <= 0) {
    return new Blob([], { type: mimeType });
  }
  const slices: string[] = [];
  for (let i = 0; i < chunkCount; i++) {
    const chunkId = `${assetId}__chunk_${i}`;
    const chunkRef = doc(db, 'users', uid, 'mediaChunks', chunkId);
    const chunkSnap = await getDoc(chunkRef);
    if (!chunkSnap.exists()) {
      throw new Error(`فقد أحد أجزاء الصورة (${i + 1}/${chunkCount}) أثناء التنزيل من السحابة.`);
    }
    const chunkData = chunkSnap.data();
    if (chunkData.deleted) {
      throw new Error('تم حذف أجزاء الصورة من السحابة.');
    }
    slices.push(String(chunkData.data || ''));
  }

  const base64 = slices.join('');
  const bytes = base64ToUint8(base64);
  if (expectedSha256) {
    const actualSha = await computeSha256Hex(bytes.buffer as ArrayBuffer);
    if (actualSha !== expectedSha256) {
      throw new Error('فشل التحقق من سلامة الصورة بعد التنزيل (عدم تطابق SHA-256).');
    }
  }
  const safeBytes = new Uint8Array(bytes.byteLength);
  safeBytes.set(bytes);
  return new Blob([safeBytes], { type: mimeType || 'image/jpeg' });
}

async function processSingleQueueItem(
  user: User,
  item: SyncQueueItem,
  forceOverwrite = false,
  retriedWorkspaceGate = false,
  forceRecreate = false
): Promise<'uploaded' | 'conflict' | 'skipped'> {
  if (!isValidFirestoreId(item.entityId)) {
    return 'skipped';
  }

  await ensureWorkspaceDocument(user);

  const uid = user.uid;
  const docPath = `users/${uid}/${item.entityType}/${item.entityId}`;
  const ref = doc(db, 'users', uid, item.entityType, item.entityId);
  const now = item.updatedAt || new Date().toISOString();
  let currentOp: OperationType = OperationType.WRITE;
  let lastPayloadForDiag: Record<string, unknown> | null = null;

  try {
    currentOp = OperationType.GET;
    const existingSnap =
      retriedWorkspaceGate || forceRecreate ? await getDocFromServer(ref) : await getDoc(ref);
    const existingData = existingSnap.exists() ? (existingSnap.data() as Record<string, unknown>) : null;
    const remoteCompatible =
      !forceRecreate &&
      isCompatibleRemoteDoc(item.entityType, existingData, uid, item.entityId);

    if (item.action === 'delete') {
      if (!existingSnap.exists()) {
        return 'skipped';
      }
      if (
        item.entityType === 'changeHistory' ||
        item.entityType === 'emergencySaleAudits' ||
        !remoteCompatible ||
        forceRecreate
      ) {
        currentOp = OperationType.DELETE;
        await deleteDoc(ref);
        return 'uploaded';
      }
      if (item.entityType === 'recentlyViewed') {
        if (existingData?.deleted === true) return 'skipped';
        currentOp = OperationType.UPDATE;
        await updateDoc(ref, {
          deleted: true,
          serverUpdatedAt: serverTimestamp(),
        });
        return 'uploaded';
      }
      if (item.entityType === 'settings') {
        return 'skipped';
      }
      if (existingData?.deleted === true) {
        return 'skipped';
      }
      if (item.entityType === 'drugs' && existingData) {
        const normalized = buildUpdateDocPayload(
          'drugs',
          buildCreateDocPayload('drugs', existingData, uid, now)
        );
        normalized.deleted = true;
        normalized.updatedAt = now;
        currentOp = OperationType.UPDATE;
        await updateDoc(ref, {
          ...normalized,
          serverUpdatedAt: serverTimestamp(),
        });
        return 'uploaded';
      }
      currentOp = OperationType.UPDATE;
      await updateDoc(ref, {
        deleted: true,
        updatedAt: now,
        serverUpdatedAt: serverTimestamp(),
      });
      return 'uploaded';
    }

    // Action === 'upsert'
    const localRecord = (await readLocalEntityForSync(
      item.entityType,
      item.entityId
    )) as Record<string, unknown> | null;

    if (!localRecord) {
      return 'skipped';
    }

    // Validate required foreign IDs against Firestore rules (`isValidId`) before sending
    if (
      (item.entityType === 'drugBarcodes' ||
        item.entityType === 'activeIngredients' ||
        item.entityType === 'drugImages' ||
        item.entityType === 'drugInteractions') &&
      !isValidFirestoreId(localRecord.drugId as string)
    ) {
      return 'skipped';
    }
    if (
      (item.entityType === 'emergencySaleItems' || item.entityType === 'emergencySaleAudits') &&
      !isValidFirestoreId(localRecord.saleId as string)
    ) {
      return 'skipped';
    }
    if (
      item.entityType === 'alternatives' &&
      (!isValidFirestoreId(localRecord.drugId as string) ||
        !isValidFirestoreId(localRecord.alternativeDrugId as string))
    ) {
      return 'skipped';
    }
    if (item.entityType === 'noteAttachments' && !isValidFirestoreId(localRecord.noteId as string)) {
      return 'skipped';
    }
    if (item.entityType === 'gpTopics' && !isValidFirestoreId(localRecord.sectionId as string)) {
      return 'skipped';
    }
    if (item.entityType === 'gpAttachments' && !isValidFirestoreId(localRecord.topicId as string)) {
      return 'skipped';
    }

    if (item.entityType === 'changeHistory' || item.entityType === 'emergencySaleAudits') {
      if (existingSnap.exists()) return 'skipped';
      const createPayload = buildCreateDocPayload(item.entityType, localRecord, uid, now);
      currentOp = OperationType.CREATE;
      await setDoc(ref, {
        ...createPayload,
        serverCreatedAt: serverTimestamp(),
        serverUpdatedAt: serverTimestamp(),
      });
      return 'uploaded';
    }

    if (
      !forceOverwrite &&
      existingData &&
      existingData.deleted !== true &&
      CONFLICT_CHECKED_TYPES.has(item.entityType)
    ) {
      const remoteUpdatedAt = getUpdatedTimestamp(item.entityType, existingData);
      if (
        item.baseUpdatedAt !== undefined &&
        item.baseUpdatedAt !== null &&
        remoteUpdatedAt &&
        remoteUpdatedAt > item.baseUpdatedAt
      ) {
        const remoteForDiff =
          item.entityType === 'gpTopics'
            ? mapFirestoreDocToLocal('gpTopics', item.entityId, existingData)
            : existingData;
        const diffs = computeEntityFieldDiffs(item.entityType, localRecord, remoteForDiff);
        if (diffs.length > 0) {
          const conflict: SyncConflictRecord = {
            id: item.entityKey,
            entityType: item.entityType,
            entityId: item.entityId,
            entityKey: item.entityKey,
            entityLabel: getEntityDisplayLabel(item.entityType, localRecord, item.entityId),
            localUpdatedAt: getUpdatedTimestamp(item.entityType, localRecord) || now,
            remoteUpdatedAt,
            localData: localRecord,
            remoteData: remoteForDiff,
            diffs,
            createdAt: new Date().toISOString(),
          };
          await putSyncConflict(conflict);
          return 'conflict';
        }
      } else if (
        item.baseUpdatedAt === null &&
        remoteUpdatedAt &&
        remoteUpdatedAt !== getUpdatedTimestamp(item.entityType, localRecord)
      ) {
        // Initial sync or backup restore collided with different remote version
        const remoteForDiff =
          item.entityType === 'gpTopics'
            ? mapFirestoreDocToLocal('gpTopics', item.entityId, existingData)
            : existingData;
        const diffs = computeEntityFieldDiffs(item.entityType, localRecord, remoteForDiff);
        if (diffs.length > 0) {
          const localTime = getUpdatedTimestamp(item.entityType, localRecord);
          // If backup was restored cleanly or created locally without knowledge of newer remote changes
          if (localTime < remoteUpdatedAt) {
            const conflict: SyncConflictRecord = {
              id: item.entityKey,
              entityType: item.entityType,
              entityId: item.entityId,
              entityKey: item.entityKey,
              entityLabel: getEntityDisplayLabel(item.entityType, localRecord, item.entityId),
              localUpdatedAt: localTime || now,
              remoteUpdatedAt,
              localData: localRecord,
              remoteData: remoteForDiff,
              diffs,
              createdAt: new Date().toISOString(),
            };
            await putSyncConflict(conflict);
            return 'conflict';
          }
        }
      }
    }

    let mediaMeta: { size: number; sha256: string; chunkCount: number } | undefined;
    if (
      item.entityType === 'drugImages' ||
      item.entityType === 'noteAttachments' ||
      item.entityType === 'gpAttachments'
    ) {
      const blob = localRecord.blob as Blob | undefined;
      if (!blob) return 'skipped';
      const buf = await blob.arrayBuffer();
      const sha256 = await computeSha256Hex(buf);
      const existingRemoteSha =
        existingData && existingData.deleted !== true ? String(existingData.sha256 || '') : '';
      const existingChunkCount = Number(existingData?.chunkCount || 0);

      if (remoteCompatible && existingRemoteSha === sha256 && existingChunkCount > 0) {
        mediaMeta = {
          size: Number(existingData?.size ?? blob.size),
          sha256,
          chunkCount: existingChunkCount,
        };
        await setSyncMeta(`media_sha_${item.entityId}`, mediaMeta);
      } else {
        mediaMeta = await uploadMediaChunks(
          uid,
          item.entityId,
          item.entityType === 'drugImages'
            ? 'drug_image'
            : item.entityType === 'gpAttachments'
              ? 'gp_attachment'
              : 'note_attachment',
          blob,
          now,
          { buf, sha256 }
        );
      }
    }

    const createPayload = buildCreateDocPayload(item.entityType, localRecord, uid, now, mediaMeta);
    if (item.entityType === 'categories') {
      const catRec = localRecord as unknown as Category;
      const fullDesc = String(catRec.description || '');
      if (fullDesc.length > CATEGORY_DESC_PREVIEW_LIMIT) {
        const chunkCount = await uploadCategoryDescriptionChunks(uid, item.entityId, fullDesc, now);
        createPayload.fullDescChunkCount = chunkCount;
      } else {
        createPayload.fullDescChunkCount = 0;
      }
      const fullMedInfo = serializeCategoryMedicalInfo(catRec.medicalInfo);
      if (fullMedInfo.length > CATEGORY_DESC_PREVIEW_LIMIT) {
        const medChunkCount = await uploadCategoryMedicalInfoChunks(
          uid,
          item.entityId,
          fullMedInfo,
          now
        );
        createPayload.medicalInfoChunkCount = medChunkCount;
        createPayload.medicalInfo = '';
      } else {
        createPayload.medicalInfoChunkCount = 0;
        createPayload.medicalInfo = fullMedInfo;
      }
    }
    if (
      item.entityType === 'favorites' ||
      item.entityType === 'marketAvailability' ||
      item.entityType === 'recentlyViewed'
    ) {
      createPayload.drugId = item.entityId;
    } else {
      createPayload.id = item.entityId;
    }
    lastPayloadForDiag = createPayload;

    if (!existingSnap.exists() || !remoteCompatible) {
      if (existingSnap.exists()) {
        currentOp = OperationType.DELETE;
        await deleteDoc(ref);
      }
      currentOp = OperationType.CREATE;
      await setDoc(ref, {
        ...createPayload,
        serverCreatedAt: serverTimestamp(),
        serverUpdatedAt: serverTimestamp(),
      });
    } else {
      if (item.entityType === 'drugBatches' && existingData?.status === 'disposed') {
        // Disposed batches are immutable per security rules except soft-delete
        return 'skipped';
      }
      const updatePayload = buildUpdateDocPayload(item.entityType, createPayload);
      lastPayloadForDiag = updatePayload;
      if (existingData?.deleted !== true && arePayloadFieldsEqual(updatePayload, existingData!)) {
        return 'skipped';
      }
      currentOp = OperationType.UPDATE;
      await updateDoc(ref, {
        ...updatePayload,
        serverUpdatedAt: serverTimestamp(),
      });
    }

    return 'uploaded';
  } catch (err) {
    const details = extractSyncErrorDetails(err, { operationType: currentOp, path: docPath });
    if (!retriedWorkspaceGate && details.code === 'permission-denied') {
      workspaceEnsuredForUid = null;
      let refreshedGate = false;
      try {
        await reloadAndRefreshAuthUser(user);
        await ensureWorkspaceDocument(user, true);
        refreshedGate = true;
      } catch {
        // Fall through to structured error handling for the original failure
      }
      if (refreshedGate) {
        return await processSingleQueueItem(user, item, forceOverwrite, true, forceRecreate);
      }
    }
    if (
      retriedWorkspaceGate &&
      !forceRecreate &&
      currentOp === OperationType.UPDATE &&
      details.code === 'permission-denied' &&
      item.entityType !== 'changeHistory' &&
      item.entityType !== 'emergencySaleAudits' &&
      item.entityType !== 'settings'
    ) {
      try {
        const srvSnap = await getDocFromServer(ref);
        const srvData = srvSnap.exists() ? (srvSnap.data() as Record<string, unknown>) : null;
        if (
          srvSnap.exists() &&
          srvData?.ownerId === uid &&
          !(item.entityType === 'drugBatches' && srvData?.status === 'disposed')
        ) {
          return await processSingleQueueItem(user, item, forceOverwrite, true, true);
        }
      } catch {
        // Fall through to structured error handling if server recreate retry fails
      }
    }
    if (isQuotaExceededError(err)) {
      enterQuotaBackoff(err);
    }
    let errorToLog: unknown = err;
    if (retriedWorkspaceGate && details.code === 'permission-denied') {
      try {
        const diagParts: string[] = [];
        try {
          const srvDoc = await getDocFromServer(ref);
          const srvData = srvDoc.exists() ? (srvDoc.data() as Record<string, unknown>) : null;
          const srvOwner = srvData?.ownerId ?? null;
          const allowedSet = ALLOWED_REMOTE_KEYS_BY_ENTITY[item.entityType];
          const extraKeys =
            srvData && allowedSet
              ? Object.keys(srvData).filter((k) => !allowedSet.has(k))
              : [];
          const tsOk = srvData ? isFirestoreTimestamp(srvData.serverCreatedAt) : false;
          diagParts.push(
            `srvDoc=${srvDoc.exists() ? 'exists' : 'absent'}(ownerMatch=${srvOwner === uid},tsOk=${tsOk},extra=[${extraKeys.slice(0, 6).join(';')}])`
          );
        } catch (diagDocErr) {
          diagParts.push(`srvDocErr=${(diagDocErr as { code?: string })?.code || 'err'}`);
        }
        try {
          const wsDoc = await getDocFromServer(doc(db, 'users', uid));
          const wsOwner = wsDoc.exists() ? wsDoc.data()?.ownerId : null;
          diagParts.push(`ws=${wsDoc.exists() ? 'exists' : 'absent'}(ownerMatch=${wsOwner === uid})`);
        } catch (diagWsErr) {
          diagParts.push(`wsErr=${(diagWsErr as { code?: string })?.code || 'err'}`);
        }
        if (lastPayloadForDiag) {
          const entries = Object.entries(lastPayloadForDiag);
          const nullKeys = entries.filter(([, v]) => v === null).map(([k]) => k);
          let longestKey = '';
          let longestChars = 0;
          let longestBytes = 0;
          const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
          for (const [k, v] of entries) {
            if (typeof v === 'string') {
              const bytes = encoder ? encoder.encode(v).length : v.length;
              if (v.length > longestChars || bytes > longestBytes) {
                longestKey = k;
                longestChars = v.length;
                longestBytes = bytes;
              }
            }
          }
          diagParts.push(
            `keys=${entries.length},nulls=${nullKeys.length}(${nullKeys.slice(0, 6).join(';')}),longest=${longestKey}:${longestChars}c/${longestBytes}b`
          );
        }
        if (diagParts.length > 0) {
          const baseMsg = err instanceof Error ? err.message : String(err);
          errorToLog = Object.assign(new Error(`${baseMsg} [diag: ${diagParts.join(' | ')}]`), {
            code: (err as { code?: string })?.code || details.code || undefined,
          });
        }
      } catch {
        // Keep original error untouched if diagnostics fail
      }
    }
    handleFirestoreError(errorToLog, currentOp, docPath);
    const tagged = err as Error & { path?: string; operationType?: string };
    if (tagged && typeof tagged === 'object') {
      tagged.path = tagged.path || docPath;
      tagged.operationType = tagged.operationType || currentOp;
    }
    throw err;
  }
}

async function applyIncomingRemoteDoc(
  user: User,
  entityType: SyncEntityType,
  entityId: string,
  remoteData: Record<string, unknown>,
  queueMap: Map<string, SyncQueueItem>,
  tombstoneMap: Map<string, string>
): Promise<'applied' | 'conflict' | 'skipped'> {
  const entityKey = `${entityType}:${entityId}`;
  const remoteUpdatedAt = getUpdatedTimestamp(entityType, remoteData);
  const isDeleted = remoteData.deleted === true;

  // 1. Check tombstone: if deleted locally MORE recently than remote update, ignore stale remote doc
  const deletedAt = tombstoneMap.get(entityKey);
  if (!isDeleted && deletedAt && (!remoteUpdatedAt || deletedAt >= remoteUpdatedAt)) {
    return 'skipped';
  }

  // 2. Check pending local edit in queue
  const pendingLocal = queueMap.get(entityKey);
  if (pendingLocal) {
    if (
      !isDeleted &&
      pendingLocal.action === 'upsert' &&
      CONFLICT_CHECKED_TYPES.has(entityType) &&
      pendingLocal.baseUpdatedAt !== remoteUpdatedAt
    ) {
      const localRecord = (await readLocalEntityForSync(entityType, entityId)) as Record<
        string,
        unknown
      > | null;
      if (localRecord) {
        const remoteForDiff =
          entityType === 'gpTopics'
            ? mapFirestoreDocToLocal('gpTopics', entityId, remoteData)
            : remoteData;
        const diffs = computeEntityFieldDiffs(entityType, localRecord, remoteForDiff);
        if (diffs.length > 0) {
          await putSyncConflict({
            id: entityKey,
            entityType,
            entityId,
            entityKey,
            entityLabel: getEntityDisplayLabel(entityType, localRecord, entityId),
            localUpdatedAt: getUpdatedTimestamp(entityType, localRecord) || pendingLocal.updatedAt,
            remoteUpdatedAt,
            localData: localRecord,
            remoteData: remoteForDiff,
            diffs,
            createdAt: new Date().toISOString(),
          });
          await removeSyncQueueItem(pendingLocal.id);
          return 'conflict';
        }
      }
    }
    return 'skipped';
  }

  // 3. Apply soft delete
  if (isDeleted) {
    const existingLocal = await readLocalEntityForSync(entityType, entityId);
    if (existingLocal) {
      await deleteRemoteEntityDirect(entityType, entityId);
      return 'applied';
    }
    return 'skipped';
  }

  // 4. Special binary media download + SHA-256 verification
  if (
    entityType === 'drugImages' ||
    entityType === 'noteAttachments' ||
    entityType === 'gpAttachments'
  ) {
    const existingLocal = (await readLocalEntityForSync(entityType, entityId)) as
      | (DrugImage & { size?: number })
      | (NoteAttachment & { size?: number })
      | (GpAttachment & { size?: number })
      | null;
    const cachedMeta = await getSyncMeta<{ sha256: string; chunkCount: number; size: number }>(
      `media_sha_${entityId}`
    );
    const remoteSha = String(remoteData.sha256 || '');
    const remoteChunkCount = Number(remoteData.chunkCount || 0);
    const mimeType = String(remoteData.mimeType || 'image/jpeg');

    let blob: Blob;
    if (existingLocal?.blob && cachedMeta?.sha256 && cachedMeta.sha256 === remoteSha) {
      blob = existingLocal.blob;
    } else {
      blob = await downloadMediaBlob(user.uid, entityId, remoteChunkCount, remoteSha, mimeType);
      await setSyncMeta(`media_sha_${entityId}`, {
        sha256: remoteSha,
        chunkCount: remoteChunkCount,
        size: Number(remoteData.size || blob.size),
      });
    }

    if (entityType === 'drugImages') {
      const imgRecord: DrugImage = {
        id: entityId,
        drugId: String(remoteData.drugId || ''),
        category: (remoteData.category as DrugImage['category']) || 'other',
        caption: String(remoteData.caption || ''),
        blob,
        mimeType,
        isPrimary: Boolean(remoteData.isPrimary),
        order: Number(remoteData.order || 0),
        ...(remoteData.enhancedFromImageId
          ? { enhancedFromImageId: String(remoteData.enhancedFromImageId) }
          : {}),
        ...(remoteData.studioPreset ? { studioPreset: String(remoteData.studioPreset) } : {}),
        createdAt: String(remoteData.createdAt || remoteUpdatedAt || new Date().toISOString()),
      };
      // Skip unnecessary put if metadata & sha unchanged
      if (
        existingLocal &&
        cachedMeta?.sha256 === remoteSha &&
        (existingLocal as DrugImage).category === imgRecord.category &&
        (existingLocal as DrugImage).caption === imgRecord.caption &&
        (existingLocal as DrugImage).isPrimary === imgRecord.isPrimary &&
        (existingLocal as DrugImage).order === imgRecord.order
      ) {
        return 'skipped';
      }
      await applyRemoteEntityDirect('drugImages', imgRecord);
      await bumpPersistedCounter({ syncedImagesCount: 1 });
      return 'applied';
    } else if (entityType === 'gpAttachments') {
      const validKinds = new Set<GpAttachmentKind>(['image', 'diagram', 'pdf']);
      const rawKind = String(remoteData.kind || 'image') as GpAttachmentKind;
      const gpAttRecord: GpAttachment = {
        id: entityId,
        topicId: String(remoteData.topicId || ''),
        kind: validKinds.has(rawKind) ? rawKind : 'image',
        fileName: String(remoteData.fileName || 'attachment'),
        mimeType,
        size: Number(remoteData.size || blob.size),
        blob,
        caption: String(remoteData.caption || ''),
        order: Number(remoteData.order || 0),
        createdAt: String(remoteData.createdAt || remoteUpdatedAt || new Date().toISOString()),
        updatedAt: String(remoteData.updatedAt || remoteUpdatedAt || new Date().toISOString()),
      };
      if (
        existingLocal &&
        cachedMeta?.sha256 === remoteSha &&
        (existingLocal as GpAttachment).caption === gpAttRecord.caption &&
        (existingLocal as GpAttachment).order === gpAttRecord.order
      ) {
        return 'skipped';
      }
      await applyRemoteEntityDirect('gpAttachments', gpAttRecord);
      return 'applied';
    } else {
      const attRecord: NoteAttachment = {
        id: entityId,
        noteId: String(remoteData.noteId || ''),
        fileName: String(remoteData.fileName || 'attachment'),
        mimeType,
        size: Number(remoteData.size || blob.size),
        blob,
        createdAt: String(remoteData.createdAt || remoteUpdatedAt || new Date().toISOString()),
      };
      if (existingLocal && cachedMeta?.sha256 === remoteSha) {
        return 'skipped';
      }
      await applyRemoteEntityDirect('noteAttachments', attRecord);
      return 'applied';
    }
  }

  // 5. Compare timestamp to avoid redundant IndexedDB writes
  const existingLocal = (await readLocalEntityForSync(entityType, entityId)) as Record<
    string,
    unknown
  > | null;

  if (existingLocal) {
    const localUpdatedAt = getUpdatedTimestamp(entityType, existingLocal);
    if (localUpdatedAt && remoteUpdatedAt && localUpdatedAt >= remoteUpdatedAt) {
      return 'skipped';
    }
  }

  // 6. Sanitize Firestore doc into exact local IndexedDB record shape
  const cleanRecord = mapFirestoreDocToLocal(entityType, entityId, remoteData);
  if (entityType === 'categories') {
    const chunkCount = Number(remoteData.fullDescChunkCount || 0);
    if (chunkCount > 0) {
      try {
        const fullDesc = await downloadCategoryDescriptionChunks(user.uid, entityId, chunkCount);
        if (fullDesc !== null) {
          cleanRecord.description = fullDesc;
        }
      } catch {
        // Keep preview description if chunk fetch transiently fails offline
      }
    }
    const medChunkCount = Number(remoteData.medicalInfoChunkCount || 0);
    if (medChunkCount > 0) {
      try {
        const fullMedInfo = await downloadCategoryMedicalInfoChunks(
          user.uid,
          entityId,
          medChunkCount
        );
        if (fullMedInfo !== null) {
          const parsedMed = parseCategoryMedicalInfo(fullMedInfo);
          if (parsedMed) cleanRecord.medicalInfo = parsedMed;
          else delete cleanRecord.medicalInfo;
        } else if (existingLocal && (existingLocal as unknown as Category).medicalInfo) {
          cleanRecord.medicalInfo = (existingLocal as unknown as Category).medicalInfo;
        }
      } catch {
        if (existingLocal && (existingLocal as unknown as Category).medicalInfo) {
          cleanRecord.medicalInfo = (existingLocal as unknown as Category).medicalInfo;
        }
      }
    }
  }
  await applyRemoteEntityDirect(entityType, cleanRecord);

  if (entityType === 'settings') {
    for (const cb of remoteSettingsCallbacks) {
      try {
        cb(cleanRecord as unknown as SyncedAppSettings);
      } catch {
        // ignore
      }
    }
  }

  return 'applied';
}

function mapFirestoreDocToLocal(
  entityType: SyncEntityType,
  entityId: string,
  d: Record<string, unknown>
): Record<string, unknown> {
  if (entityType === 'categories') {
    const parsedMedInfo = parseCategoryMedicalInfo(d.medicalInfo);
    return {
      id: entityId,
      nameAr: String(d.nameAr || ''),
      nameEn: String(d.nameEn || ''),
      description: String(d.description || ''),
      ...(parsedMedInfo ? { medicalInfo: parsedMedInfo } : {}),
      ...(d.icon ? { icon: String(d.icon) } : {}),
      parentId: d.parentId ? String(d.parentId) : null,
      ...(d.linkGroupId ? { linkGroupId: String(d.linkGroupId) } : {}),
      order: Number(d.order || 0),
      createdAt: String(d.createdAt || d.updatedAt || new Date().toISOString()),
      updatedAt: String(d.updatedAt || new Date().toISOString()),
    };
  }
  if (entityType === 'drugs') {
    return {
      id: entityId,
      categoryId: d.categoryId ? String(d.categoryId) : null,
      genericName: String(d.genericName || ''),
      brandName: String(d.brandName || ''),
      mechanismOfAction: String(d.mechanismOfAction || ''),
      indications: String(d.indications || ''),
      contraindications: String(d.contraindications || ''),
      sideEffects: String(d.sideEffects || ''),
      dosageForm: String(d.dosageForm || ''),
      strength: String(d.strength || ''),
      dosage: String(d.dosage || ''),
      administration: String(d.administration || ''),
      manufacturer: String(d.manufacturer || ''),
      countryOfOrigin: String(d.countryOfOrigin || ''),
      price: String(d.price || ''),
      currency: String(d.currency || ''),
      pharmacistNotes: String(d.pharmacistNotes || ''),
      barcode: String(d.barcode || ''),
      ...(d.fullComposition ? { fullComposition: String(d.fullComposition) } : {}),
      ...(d.excipients ? { excipients: String(d.excipients) } : {}),
      ...(d.packSize ? { packSize: String(d.packSize) } : {}),
      ...(d.adultDose ? { adultDose: String(d.adultDose) } : {}),
      ...(d.pediatricDose ? { pediatricDose: String(d.pediatricDose) } : {}),
      ...(d.weightBasedDose ? { weightBasedDose: String(d.weightBasedDose) } : {}),
      ...(d.geriatricDose ? { geriatricDose: String(d.geriatricDose) } : {}),
      ...(d.renalDose ? { renalDose: String(d.renalDose) } : {}),
      ...(d.hepaticDose ? { hepaticDose: String(d.hepaticDose) } : {}),
      ...(d.dosingFrequency ? { dosingFrequency: String(d.dosingFrequency) } : {}),
      ...(d.treatmentDuration ? { treatmentDuration: String(d.treatmentDuration) } : {}),
      ...(d.maxDose ? { maxDose: String(d.maxDose) } : {}),
      ...(d.administrationInstructions
        ? { administrationInstructions: String(d.administrationInstructions) }
        : {}),
      ...(d.overdoseManagement ? { overdoseManagement: String(d.overdoseManagement) } : {}),
      ...(d.pharmacodynamics ? { pharmacodynamics: String(d.pharmacodynamics) } : {}),
      ...(d.pharmacokinetics ? { pharmacokinetics: String(d.pharmacokinetics) } : {}),
      ...(d.warningsAndPrecautions ? { warningsAndPrecautions: String(d.warningsAndPrecautions) } : {}),
      ...(d.adverseReactions ? { adverseReactions: String(d.adverseReactions) } : {}),
      ...(d.pregnancy ? { pregnancy: String(d.pregnancy) } : {}),
      ...(d.lactation ? { lactation: String(d.lactation) } : {}),
      ...(d.pediatricUse ? { pediatricUse: String(d.pediatricUse) } : {}),
      ...(d.geriatricUse ? { geriatricUse: String(d.geriatricUse) } : {}),
      ...(d.renalImpairment ? { renalImpairment: String(d.renalImpairment) } : {}),
      ...(d.hepaticImpairment ? { hepaticImpairment: String(d.hepaticImpairment) } : {}),
      ...(d.overdose ? { overdose: String(d.overdose) } : {}),
      ...(d.monitoringParameters ? { monitoringParameters: String(d.monitoringParameters) } : {}),
      ...(d.marketingCompany ? { marketingCompany: String(d.marketingCompany) } : {}),
      ...(d.packagingCompany ? { packagingCompany: String(d.packagingCompany) } : {}),
      ...(d.registrationNumber ? { registrationNumber: String(d.registrationNumber) } : {}),
      ...(d.categoryGroupId ? { categoryGroupId: String(d.categoryGroupId) } : {}),
      ...(Array.isArray(d.linkedCategoryIds) && d.linkedCategoryIds.length > 0
        ? {
            linkedCategoryIds: Array.from(
              new Set(
                d.linkedCategoryIds
                  .map((id) => (typeof id === 'string' ? id.trim() : ''))
                  .filter((id) => id && id !== String(d.categoryId || '') && /^[a-zA-Z0-9_-]{1,128}$/.test(id))
              )
            ).slice(0, 100),
          }
        : {}),
      createdAt: String(d.createdAt || d.updatedAt || new Date().toISOString()),
      updatedAt: String(d.updatedAt || new Date().toISOString()),
    };
  }
  if (entityType === 'drugBarcodes') {
    const validSymbologies = new Set(['EAN_13', 'EAN_8', 'UPC_A', 'CODE_128']);
    const validStatuses = new Set(['current', 'legacy', 'unused']);
    const rawSym = String(d.symbology || 'CODE_128');
    const rawStatus = String(d.status || 'current');
    return {
      id: entityId,
      drugId: String(d.drugId || ''),
      code: String(d.code || ''),
      symbology: validSymbologies.has(rawSym) ? rawSym : 'CODE_128',
      description: String(d.description || ''),
      status: validStatuses.has(rawStatus) ? rawStatus : 'current',
      isPrimary: Boolean(d.isPrimary),
      ...(d.exceptionReason ? { exceptionReason: String(d.exceptionReason) } : {}),
      createdAt: String(d.createdAt || d.updatedAt || new Date().toISOString()),
      updatedAt: String(d.updatedAt || new Date().toISOString()),
    };
  }
  if (entityType === 'activeIngredients') {
    return {
      id: entityId,
      drugId: String(d.drugId || ''),
      name: String(d.name || ''),
      normalizedName: String(d.normalizedName || ''),
      strength: String(d.strength || ''),
      ...(d.unit ? { unit: String(d.unit) } : {}),
      ...(d.percentage ? { percentage: String(d.percentage) } : {}),
    };
  }
  if (entityType === 'alternatives') {
    return {
      id: entityId,
      drugId: String(d.drugId || ''),
      alternativeDrugId: String(d.alternativeDrugId || ''),
      matchType: String(d.matchType || 'manual'),
      notes: String(d.notes || ''),
      createdAt: String(d.createdAt || new Date().toISOString()),
    };
  }
  if (entityType === 'favorites') {
    return {
      drugId: entityId,
      createdAt: String(d.createdAt || new Date().toISOString()),
    };
  }
  if (entityType === 'marketAvailability') {
    return {
      drugId: entityId,
      createdAt: String(d.createdAt || new Date().toISOString()),
    };
  }
  if (entityType === 'notes') {
    return {
      id: entityId,
      drugId: d.drugId ? String(d.drugId) : null,
      title: String(d.title || ''),
      content: String(d.content || ''),
      ...(d.category ? { category: String(d.category) } : {}),
      pinned: Boolean(d.pinned),
      createdAt: String(d.createdAt || d.updatedAt || new Date().toISOString()),
      updatedAt: String(d.updatedAt || new Date().toISOString()),
    };
  }
  if (entityType === 'drugInteractions') {
    return {
      id: entityId,
      drugId: String(d.drugId || ''),
      interactingSubstance: String(d.interactingSubstance || ''),
      severity: String(d.severity || 'unknown'),
      description: String(d.description || ''),
      ...(d.mechanism ? { mechanism: String(d.mechanism) } : {}),
      ...(d.effect ? { effect: String(d.effect) } : {}),
      ...(d.recommendation ? { recommendation: String(d.recommendation) } : {}),
      ...(d.sourceName ? { sourceName: String(d.sourceName) } : {}),
      ...(d.sourceUrl ? { sourceUrl: String(d.sourceUrl) } : {}),
    };
  }
  if (entityType === 'drugBatches') {
    return {
      id: entityId,
      drugId: d.drugId ? String(d.drugId) : null,
      drugName: String(d.drugName || ''),
      batchNumber: String(d.batchNumber || ''),
      manufacturingDate: String(d.manufacturingDate || ''),
      expiryDate: String(d.expiryDate || ''),
      quantity: Number(d.quantity || 0),
      purchasePrice: String(d.purchasePrice || ''),
      sellingPrice: String(d.sellingPrice || ''),
      supplier: String(d.supplier || ''),
      barcode: String(d.barcode || ''),
      notes: String(d.notes || ''),
      status: d.status === 'disposed' ? 'disposed' : 'active',
      ...(d.disposedAt ? { disposedAt: String(d.disposedAt) } : {}),
      ...(d.disposalReason ? { disposalReason: String(d.disposalReason) } : {}),
      createdAt: String(d.createdAt || d.updatedAt || new Date().toISOString()),
      updatedAt: String(d.updatedAt || new Date().toISOString()),
    };
  }
  if (entityType === 'medicalReferences') {
    return {
      id: entityId,
      drugId: d.drugId ? String(d.drugId) : null,
      sourceName: String(d.sourceName || ''),
      sourceType: String(d.sourceType || 'Other'),
      publicationTitle: String(d.publicationTitle || ''),
      url: String(d.url || ''),
      authorOrPublisher: String(d.authorOrPublisher || ''),
      publishedDate: String(d.publishedDate || ''),
      lastReviewedDate: String(d.lastReviewedDate || ''),
      supportedSection: String(d.supportedSection || 'عام'),
      pharmacistNotes: String(d.pharmacistNotes || ''),
      verifiedByPharmacist: Boolean(d.verifiedByPharmacist),
      createdAt: String(d.createdAt || d.updatedAt || new Date().toISOString()),
      updatedAt: String(d.updatedAt || new Date().toISOString()),
    };
  }
  if (entityType === 'interactionRules') {
    return {
      id: entityId,
      substanceA: String(d.substanceA || ''),
      normalizedA: String(d.normalizedA || ''),
      substanceB: String(d.substanceB || ''),
      normalizedB: String(d.normalizedB || ''),
      severity: String(d.severity || 'unknown'),
      mechanism: String(d.mechanism || ''),
      potentialEffect: String(d.potentialEffect || ''),
      recommendation: String(d.recommendation || ''),
      referenceName: String(d.referenceName || ''),
      referenceUrl: String(d.referenceUrl || ''),
      reviewed: Boolean(d.reviewed),
      createdAt: String(d.createdAt || d.updatedAt || new Date().toISOString()),
      updatedAt: String(d.updatedAt || new Date().toISOString()),
    };
  }
  if (entityType === 'changeHistory') {
    return {
      id: entityId,
      entityType: String(d.entityType || 'drug'),
      entityId: String(d.entityId || ''),
      entityName: String(d.entityName || ''),
      action: String(d.action || 'update'),
      summary: String(d.summary || ''),
      ...(Array.isArray(d.changes) ? { changes: d.changes } : {}),
      timestamp: String(d.timestamp || new Date().toISOString()),
    };
  }
  if (entityType === 'recentlyViewed') {
    return {
      drugId: entityId,
      viewedAt: String(d.viewedAt || new Date().toISOString()),
    };
  }
  if (entityType === 'drugTranslations') {
    return {
      id: entityId,
      drugId: String(d.drugId || ''),
      fieldKey: String(d.fieldKey || ''),
      sourceLang: d.sourceLang === 'ar' ? 'ar' : 'en',
      targetLang: d.targetLang === 'ar' ? 'ar' : 'en',
      originalText: String(d.originalText || ''),
      translatedText: String(d.translatedText || ''),
      mode: normalizeSyncTranslationMode(d.mode),
      ...(d.modelId ? { modelId: String(d.modelId) } : {}),
      ...(d.sourceLabel ? { sourceLabel: String(d.sourceLabel) } : {}),
      ...(d.editedManually !== undefined ? { editedManually: Boolean(d.editedManually) } : {}),
      scope: 'personal',
      ...(Number.isFinite(Number(d.version)) ? { version: Number(d.version) } : {}),
      ...(Array.isArray(d.previousVersions)
        ? { previousVersions: sanitizeTranslationPreviousVersions(d.previousVersions) }
        : {}),
      approvedAt: String(d.approvedAt || d.updatedAt || new Date().toISOString()),
      createdAt: String(d.createdAt || d.updatedAt || new Date().toISOString()),
      updatedAt: String(d.updatedAt || new Date().toISOString()),
    };
  }
  if (entityType === 'emergencySales') {
    const validStatuses = new Set(['saved', 'edited', 'deleted']);
    const rawStatus = String(d.status || 'saved');
    const hasIncomplete = Boolean(d.hasIncompletePrices || d.netTotal === null || d.grossTotal === null);
    return {
      id: entityId,
      receiptNumber: String(d.receiptNumber || entityId),
      saleDateLocal: String(d.saleDateLocal || ''),
      saleDateDisplay: String(d.saleDateDisplay || ''),
      saleTimeLocal: String(d.saleTimeLocal || ''),
      saleTimestampLocal: String(d.saleTimestampLocal || ''),
      saleTimezoneOffset: Number(d.saleTimezoneOffset || 0),
      itemCount: Number(d.itemCount || 1),
      totalUnits: Number(d.totalUnits || 1),
      grossTotal: hasIncomplete || d.grossTotal === null || d.grossTotal === undefined ? null : Number(d.grossTotal),
      discountTotal: Number(d.discountTotal || 0),
      netTotal: hasIncomplete || d.netTotal === null || d.netTotal === undefined ? null : Number(d.netTotal),
      hasIncompletePrices: hasIncomplete,
      unpricedItemsCount: Number(d.unpricedItemsCount || 0),
      unnamedItemsCount: Number(d.unnamedItemsCount || 0),
      pricedSubtotalGross: Number(d.pricedSubtotalGross ?? d.grossTotal ?? 0),
      pricedSubtotalNet: Number(d.pricedSubtotalNet ?? d.netTotal ?? 0),
      currency: String(d.currency || 'SAR'),
      notes: String(d.notes || ''),
      status: validStatuses.has(rawStatus) ? rawStatus : 'saved',
      ...(d.createdByUid ? { createdByUid: String(d.createdByUid) } : {}),
      createdByName: String(d.createdByName || 'الصيدلي المحلي'),
      ...(d.lastEditedByName ? { lastEditedByName: String(d.lastEditedByName) } : {}),
      ...(d.lastEditReason ? { lastEditReason: String(d.lastEditReason) } : {}),
      ...(d.deletedAt ? { deletedAt: String(d.deletedAt) } : {}),
      ...(d.deletedByName ? { deletedByName: String(d.deletedByName) } : {}),
      ...(d.deleteReason ? { deleteReason: String(d.deleteReason) } : {}),
      createdAt: String(d.createdAt || d.updatedAt || new Date().toISOString()),
      updatedAt: String(d.updatedAt || new Date().toISOString()),
    };
  }
  if (entityType === 'emergencySaleItems') {
    const validCatalog = new Set(['in_database', 'temporary_unknown']);
    const validPrice = new Set(['saved', 'google', 'manual', 'unspecified']);
    const validTitan = new Set(['pending', 'reviewed', 'entered_in_titan']);
    const rawCat = String(d.catalogStatus || 'temporary_unknown');
    const rawPrice = String(d.priceSource || 'unspecified');
    const rawTitan = String(d.titanStatus || 'pending');
    const priceDefined =
      d.priceDefined !== false &&
      d.priceStatus !== 'unspecified' &&
      rawPrice !== 'unspecified' &&
      d.unitPrice !== null &&
      d.unitPrice !== undefined &&
      Number.isFinite(Number(d.unitPrice));
    const cleanBrand = String(d.brandName || '');
    return {
      id: entityId,
      saleId: String(d.saleId || ''),
      receiptNumber: String(d.receiptNumber || ''),
      drugId: d.drugId ? String(d.drugId) : null,
      ...(d.emergencyCatalogId ? { emergencyCatalogId: String(d.emergencyCatalogId) } : {}),
      brandName: cleanBrand === 'صنف بدون اسم' ? '' : cleanBrand,
      hasName: Boolean(cleanBrand.trim() && cleanBrand.trim() !== 'صنف بدون اسم'),
      genericName: String(d.genericName || ''),
      strength: String(d.strength || ''),
      dosageForm: String(d.dosageForm || ''),
      packSize: String(d.packSize || ''),
      barcode: String(d.barcode || ''),
      hasBarcode: Boolean(d.hasBarcode),
      barcodeValid: d.barcodeValid !== false,
      ...(d.barcodeWarning ? { barcodeWarning: String(d.barcodeWarning) } : {}),
      unitPrice: priceDefined ? Number(d.unitPrice) : null,
      priceDefined,
      priceStatus: priceDefined ? 'defined' : 'unspecified',
      ...(d.savedReferencePrice ? { savedReferencePrice: String(d.savedReferencePrice) } : {}),
      quantity: Number(d.quantity || 1),
      grossTotal: priceDefined ? Number(d.grossTotal ?? 0) : null,
      lineDiscount: Number(d.lineDiscount || 0),
      netTotal: priceDefined ? Number(d.netTotal ?? 0) : null,
      catalogStatus: validCatalog.has(rawCat) ? rawCat : 'temporary_unknown',
      priceSource: !priceDefined ? 'unspecified' : validPrice.has(rawPrice) ? rawPrice : 'manual',
      ...(d.priceSourceNote ? { priceSourceNote: String(d.priceSourceNote) } : {}),
      ...(d.priceSourceUrl ? { priceSourceUrl: String(d.priceSourceUrl) } : {}),
      ...(d.priceCheckedAt ? { priceCheckedAt: String(d.priceCheckedAt) } : {}),
      ...(d.itemNotes ? { itemNotes: String(d.itemNotes) } : {}),
      saleDateLocal: String(d.saleDateLocal || ''),
      saleDateDisplay: String(d.saleDateDisplay || ''),
      saleTimeLocal: String(d.saleTimeLocal || ''),
      saleTimestampLocal: String(d.saleTimestampLocal || ''),
      saleTimezoneOffset: Number(d.saleTimezoneOffset || 0),
      titanStatus: validTitan.has(rawTitan) ? rawTitan : 'pending',
      ...(d.titanReviewedAt ? { titanReviewedAt: String(d.titanReviewedAt) } : {}),
      ...(d.titanEnteredAt ? { titanEnteredAt: String(d.titanEnteredAt) } : {}),
      ...(d.titanUpdatedBy ? { titanUpdatedBy: String(d.titanUpdatedBy) } : {}),
      ...(d.linkedDrugAt ? { linkedDrugAt: String(d.linkedDrugAt) } : {}),
      createdAt: String(d.createdAt || d.updatedAt || new Date().toISOString()),
      updatedAt: String(d.updatedAt || new Date().toISOString()),
    };
  }
  if (entityType === 'emergencySaleAudits') {
    return {
      id: entityId,
      saleId: String(d.saleId || ''),
      ...(d.itemId ? { itemId: String(d.itemId) } : {}),
      receiptNumber: String(d.receiptNumber || ''),
      action: String(d.action || 'create'),
      summary: String(d.summary || ''),
      ...(d.reason ? { reason: String(d.reason) } : {}),
      ...(d.actorUid ? { actorUid: String(d.actorUid) } : {}),
      actorName: String(d.actorName || 'الصيدلي المحلي'),
      ...(Array.isArray(d.changes) ? { changes: d.changes } : {}),
      timestamp: String(d.timestamp || new Date().toISOString()),
    };
  }
  if (entityType === 'emergencyCatalogItems') {
    const validPrice = new Set(['saved', 'google', 'manual', 'unspecified']);
    const rawPrice = String(d.priceSource || 'unspecified');
    const hasPrice = d.unitPrice !== null && d.unitPrice !== undefined && Number.isFinite(Number(d.unitPrice));
    return {
      id: entityId,
      barcode: String(d.barcode || entityId),
      barcodeValid: Boolean(d.barcodeValid),
      ...(d.barcodeSymbology ? { barcodeSymbology: String(d.barcodeSymbology) } : {}),
      ...(d.barcodeWarning ? { barcodeWarning: String(d.barcodeWarning) } : {}),
      brandName: String(d.brandName || ''),
      genericName: String(d.genericName || ''),
      strength: String(d.strength || ''),
      dosageForm: String(d.dosageForm || ''),
      packSize: String(d.packSize || ''),
      unitPrice: hasPrice ? Number(d.unitPrice) : null,
      priceSource: hasPrice && validPrice.has(rawPrice) ? rawPrice : 'unspecified',
      ...(d.priceSourceNote ? { priceSourceNote: String(d.priceSourceNote) } : {}),
      ...(d.priceSourceUrl ? { priceSourceUrl: String(d.priceSourceUrl) } : {}),
      ...(d.priceCheckedAt ? { priceCheckedAt: String(d.priceCheckedAt) } : {}),
      ...(d.notes ? { notes: String(d.notes) } : {}),
      linkedDrugId: d.linkedDrugId ? String(d.linkedDrugId) : null,
      addedDateLocal: String(d.addedDateLocal || ''),
      addedDateDisplay: String(d.addedDateDisplay || ''),
      addedTimeLocal: String(d.addedTimeLocal || ''),
      addedTimestampLocal: String(d.addedTimestampLocal || ''),
      addedTimezoneOffset: Number(d.addedTimezoneOffset || 0),
      ...(d.addedByUid ? { addedByUid: String(d.addedByUid) } : {}),
      addedByName: String(d.addedByName || 'الصيدلي المحلي'),
      createdAt: String(d.createdAt || d.updatedAt || new Date().toISOString()),
      updatedAt: String(d.updatedAt || new Date().toISOString()),
    };
  }
  if (entityType === 'gpSections') {
    return {
      id: entityId,
      titleAr: String(d.titleAr || ''),
      titleEn: String(d.titleEn || ''),
      description: String(d.description || ''),
      ...(d.icon ? { icon: String(d.icon) } : {}),
      order: Number(d.order || 0),
      createdAt: String(d.createdAt || d.updatedAt || new Date().toISOString()),
      updatedAt: String(d.updatedAt || new Date().toISOString()),
    };
  }
  if (entityType === 'gpTopics') {
    const keyPoints = safeParseJson<string[]>(d.keyPointsJson, []);
    const warnings = safeParseJson<string[]>(d.warningsJson, []);
    const englishTerms = safeParseJson<GpBilingualTerm[]>(d.englishTermsJson, []);
    const comparisonTables = safeParseJson<GpComparisonTable[]>(d.comparisonTablesJson, []);
    const mindMapNodes = safeParseJson<GpMindMapNode[]>(d.mindMapNodesJson, []);
    const references = safeParseJson<GpReferenceItem[]>(d.referencesJson, []);
    const linkedTopicIds = safeParseJson<string[]>(d.linkedTopicIdsJson, []);
    const sourceMeta = safeParseJson<GpSourceMeta | undefined>(d.sourceMetaJson, undefined);
    return {
      id: entityId,
      sectionId: String(d.sectionId || ''),
      titleAr: String(d.titleAr || ''),
      titleEn: String(d.titleEn || ''),
      order: Number(d.order || 0),
      ...(d.definition ? { definition: String(d.definition) } : {}),
      ...(d.mechanism ? { mechanism: String(d.mechanism) } : {}),
      ...(d.detailedContent ? { detailedContent: String(d.detailedContent) } : {}),
      ...(d.clinicalExamples ? { clinicalExamples: String(d.clinicalExamples) } : {}),
      ...(keyPoints.length > 0 ? { keyPoints } : {}),
      ...(warnings.length > 0 ? { warnings } : {}),
      ...(englishTerms.length > 0 ? { englishTerms } : {}),
      ...(comparisonTables.length > 0 ? { comparisonTables } : {}),
      ...(mindMapNodes.length > 0 ? { mindMapNodes } : {}),
      ...(references.length > 0 ? { references } : {}),
      ...(linkedTopicIds.length > 0 ? { linkedTopicIds } : {}),
      ...(sourceMeta ? { sourceMeta } : {}),
      createdAt: String(d.createdAt || d.updatedAt || new Date().toISOString()),
      updatedAt: String(d.updatedAt || new Date().toISOString()),
    };
  }
  // settings
  return {
    id: 'app',
    theme: d.theme === 'dark' ? 'dark' : 'light',
    compareIds: Array.isArray(d.compareIds) ? (d.compareIds as string[]) : [],
    clientUpdatedAt: String(d.clientUpdatedAt || new Date().toISOString()),
  };
}

function detachRealtimeListeners(): void {
  for (const unsub of unsubListeners) {
    try {
      unsub();
    } catch {
      // ignore
    }
  }
  unsubListeners = [];
  listenersAttachedForUid = null;
}

function attachRealtimeListeners(user: User): void {
  if (!isPharmacySyncActiveForUid(user.uid)) {
    detachRealtimeListeners();
    return;
  }
  if (!user.emailVerified || !VALID_UID_REGEX.test(user.uid)) {
    detachRealtimeListeners();
    return;
  }
  if (listenersAttachedForUid === user.uid && unsubListeners.length === SYNCED_SUBCOLLECTIONS.length) {
    return;
  }
  detachRealtimeListeners();

  for (const entityType of SYNCED_SUBCOLLECTIONS) {
    const colPath = `users/${user.uid}/${entityType}`;
    // CRITICAL: Match Firestore security rule (`allow list: if isOwner(userId) && resource.data.ownerId == request.auth.uid`)
    const colQuery = query(
      collection(db, 'users', user.uid, entityType),
      where('ownerId', '==', user.uid),
      limit(getCollectionLimit(entityType))
    );
    const unsub = onSnapshot(
      colQuery,
      async (snap) => {
        // Skip local pending writes echoed immediately before server commit
        if (snap.metadata.hasPendingWrites) return;
        const changes = snap.docChanges();
        if (changes.length === 0) return;

        const [queueItems, tombstones] = await Promise.all([
          getSyncQueueItems(),
          getAllSyncTombstones(),
        ]);
        const queueMap = new Map(queueItems.map((q) => [q.entityKey, q]));
        const tombMap = new Map(tombstones.map((t) => [t.key, t.deletedAt]));

        let appliedAny = false;
        let downloadedDelta = 0;

        for (const change of changes) {
          const docId = change.doc.id;
          if (change.type === 'removed') {
            if (!queueMap.has(`${entityType}:${docId}`)) {
              const local = await readLocalEntityForSync(entityType, docId);
              if (local) {
                await deleteRemoteEntityDirect(entityType, docId);
                appliedAny = true;
              }
            }
            continue;
          }
          try {
            const res = await applyIncomingRemoteDoc(
              user,
              entityType,
              docId,
              change.doc.data() as Record<string, unknown>,
              queueMap,
              tombMap
            );
            if (res === 'applied') {
              appliedAny = true;
              downloadedDelta += 1;
            }
          } catch (err) {
            if (isQuotaExceededError(err)) {
              enterQuotaBackoff(err);
            }
            setLastErrorFromUnknown(err, { operationType: OperationType.GET, path: `${colPath}/${docId}` });
            await refreshCountersAndState('error');
          }
        }

        if (downloadedDelta > 0) {
          await bumpPersistedCounter({ downloadedCount: downloadedDelta });
        }
        if (appliedAny) {
          await setSyncMeta('last_sync_at', new Date().toISOString());
          scheduleUiDataRefresh();
        }
        await refreshCountersAndState();
      },
      (err) => {
        if (isQuotaExceededError(err)) {
          enterQuotaBackoff(err);
        }
        handleFirestoreError(err, OperationType.LIST, colPath);
        setLastErrorFromUnknown(err, { operationType: OperationType.LIST, path: colPath });
        void refreshCountersAndState('error');
      }
    );
    unsubListeners.push(unsub);
  }

  // Shared read-only listener for Super Admin-approved public library translations
  const publicTransQuery = query(collection(db, 'publicDrugTranslations'), limit(500));
  const publicUnsub = onSnapshot(
    publicTransQuery,
    async (snap) => {
      if (snap.metadata.hasPendingWrites) return;
      const changes = snap.docChanges();
      if (changes.length === 0) return;
      let changedAny = false;
      for (const change of changes) {
        const docId = change.doc.id;
        if (change.type === 'removed') {
          await deletePublicDrugFieldTranslationLocal(docId);
          changedAny = true;
          continue;
        }
        const d = change.doc.data() as Record<string, unknown>;
        if (d.deleted === true) {
          await deletePublicDrugFieldTranslationLocal(docId);
          changedAny = true;
          continue;
        }
        await putPublicDrugFieldTranslationLocal(mapPublicTranslationDocToLocal(docId, d));
        changedAny = true;
      }
      if (changedAny) {
        scheduleUiDataRefresh();
      }
    },
    (err) => {
      if (isQuotaExceededError(err)) {
        enterQuotaBackoff(err);
      }
    }
  );
  unsubListeners.push(publicUnsub);

  listenersAttachedForUid = user.uid;
}

export async function runPreSyncChecks(options?: {
  testReadWriteDelete?: boolean;
}): Promise<SyncPrecheckReport> {
  const checkedAt = new Date().toISOString();
  const activeUid = auth.currentUser?.uid || null;
  if (!isPharmacySyncActiveForUid(activeUid) && !options?.testReadWriteDelete) {
    const report: SyncPrecheckReport = {
      checkedAt,
      canSync: false,
      items: [
        {
          id: 'auth',
          label: 'المزامنة السحابية غير مفعلة لهذا الجهاز',
          status: 'warn',
          detail:
            'يعمل التطبيق حالياً في وضع قاعدة البيانات المحلية المستقلة لكل جهاز. لن يتم رفع أو تنزيل أي بيانات صيدلية إلا بعد تفعيل المزامنة يدوياً.',
        },
      ],
    };
    stats.precheck = report;
    return report;
  }
  const items: SyncPrecheckItem[] = [];
  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;

  const authSnap = await reloadAndRefreshAuthUser(auth.currentUser);
  currentUser = authSnap.user;

  if (!authSnap.user) {
    items.push(
      {
        id: 'auth',
        label: 'حالة تسجيل الدخول',
        status: 'fail',
        detail: 'لا توجد جلسة مستخدم مسجلة في Firebase Auth.',
      },
      { id: 'uid', label: 'التحقق من UID', status: 'pending', detail: 'بانتظار تسجيل الدخول.' },
      { id: 'email_verified', label: 'توثيق البريد الإلكتروني', status: 'pending', detail: 'بانتظار تسجيل الدخول.' },
      { id: 'firestore_rw', label: 'صلاحية القراءة والكتابة في Firestore', status: 'pending', detail: 'بانتظار تسجيل الدخول.' },
      { id: 'media_storage', label: 'صلاحية تخزين الصور والوسائط', status: 'pending', detail: 'بانتظار تسجيل الدخول.' }
    );
    const report: SyncPrecheckReport = { checkedAt, canSync: false, items };
    stats.precheck = report;
    return report;
  }

  // 1. Auth check
  items.push({
    id: 'auth',
    label: 'حالة تسجيل الدخول',
    status: authSnap.matchesApprovedEmail ? 'pass' : 'warn',
    detail: authSnap.matchesApprovedEmail
      ? `متصل بالحساب المعتمد: ${authSnap.email}`
      : `متصل بالحساب ${authSnap.email || '—'} (الحساب الموصى به للتطابق بين الأجهزة: ${TARGET_SYNC_EMAIL})`,
  });

  // 2. UID check
  items.push({
    id: 'uid',
    label: 'التحقق من UID',
    status: authSnap.isValidUid ? 'pass' : 'fail',
    detail: authSnap.isValidUid
      ? `UID صالح ومعتمد: ${authSnap.uid}`
      : `معرف المستخدم UID غير صالح (${authSnap.uid || 'فارغ'}).`,
  });

  // 3. Email verification check (both user.emailVerified and ID token claim)
  items.push({
    id: 'email_verified',
    label: 'توثيق البريد الإلكتروني (emailVerified)',
    status: authSnap.emailVerified ? 'pass' : 'fail',
    detail: authSnap.emailVerified
      ? `البريد موثّق بنجاح (${authSnap.email})`
      : `البريد (${authSnap.email || 'الحالي'}) غير موثق بعد (emailVerified = false). أعد إرسال رسالة التوثيق ثم اضغط "تحقق الآن".`,
  });

  if (!authSnap.isValidUid || !authSnap.emailVerified) {
    items.push(
      {
        id: 'firestore_rw',
        label: 'صلاحية القراءة والكتابة في Firestore',
        status: 'pending',
        detail: !authSnap.emailVerified
          ? 'موقوف لحين إتمام توثيق البريد الإلكتروني (قواعد السحابة تشترط email_verified = true).'
          : 'بانتظار صلاحية UID.',
      },
      {
        id: 'media_storage',
        label: 'صلاحية تخزين الصور والوسائط',
        status: 'pending',
        detail: 'موقوف لحين اجتياز فحص الهوية والتوثيق.',
      }
    );
    const report: SyncPrecheckReport = { checkedAt, canSync: false, items };
    stats.precheck = report;
    return report;
  }

  if (!online) {
    items.push(
      {
        id: 'firestore_rw',
        label: 'صلاحية القراءة والكتابة في Firestore',
        status: 'warn',
        detail: 'الجهاز غير متصل بالإنترنت حالياً؛ سيتم الفحص والمزامنة فور عودة الاتصال.',
      },
      {
        id: 'media_storage',
        label: 'صلاحية تخزين الصور والوسائط',
        status: 'warn',
        detail: 'بانتظار اتصال الإنترنت.',
      }
    );
    const report: SyncPrecheckReport = { checkedAt, canSync: false, items };
    stats.precheck = report;
    return report;
  }

  const uid = authSnap.uid!;
  let firestoreOk = false;
  let mediaOk = false;

  if (!options?.testReadWriteDelete && isInQuotaBackoff()) {
    const quotaDetails = extractSyncErrorDetails(
      { code: 'resource-exhausted' },
      { operationType: OperationType.GET, path: `users/${uid}` }
    );
    items.push(
      {
        id: 'firestore_rw',
        label: 'صلاحية القراءة والكتابة في Firestore',
        status: 'fail',
        detail: quotaDetails.arabicMessage,
      },
      {
        id: 'media_storage',
        label: 'صلاحية تخزين الصور والوسائط',
        status: 'warn',
        detail: 'متوقف مؤقتاً لحين تجدد الحصة اليومية في Firestore.',
      }
    );
    const report: SyncPrecheckReport = { checkedAt, canSync: false, items };
    stats.precheck = report;
    return report;
  }

  // 4. Firestore workspace & permission check
  const probeCategoryPath = `users/${uid}/categories`;
  try {
    await ensureWorkspaceDocument(authSnap.user, Boolean(options?.testReadWriteDelete));
    if (options?.testReadWriteDelete) {
      await getDocs(
        query(collection(db, 'users', uid, 'categories'), where('ownerId', '==', uid), limit(1))
      );
    }
    firestoreOk = true;
    items.push({
      id: 'firestore_rw',
      label: 'صلاحية القراءة والكتابة في Firestore',
      status: 'pass',
      detail: `القراءة والكتابة متاحة على users/${uid} والاستعلامات مفلترة بـ ownerId == UID.`,
    });
  } catch (err) {
    const details = extractSyncErrorDetails(err, {
      operationType: OperationType.GET,
      path: probeCategoryPath,
    });
    items.push({
      id: 'firestore_rw',
      label: 'صلاحية القراءة والكتابة في Firestore',
      status: 'fail',
      detail: details.arabicMessage,
    });
  }

  // 5. Media storage permission check (`drugImages` + `mediaChunks` read & optional roundtrip write/read/delete)
  const probeMediaPath = `users/${uid}/mediaChunks`;
  try {
    if (options?.testReadWriteDelete && firestoreOk) {
      await Promise.all([
        getDocs(
          query(collection(db, 'users', uid, 'drugImages'), where('ownerId', '==', uid), limit(1))
        ),
        getDocs(
          query(collection(db, 'users', uid, 'mediaChunks'), where('ownerId', '==', uid), limit(1))
        ),
      ]);

      const probeAssetId = `_sync_probe_${uid.slice(0, 12)}`;
      const probeChunkId = `${probeAssetId}__chunk_0`;
      const probeRef = doc(db, 'users', uid, 'mediaChunks', probeChunkId);
      const now = new Date().toISOString();
      await setDoc(probeRef, {
        id: probeChunkId,
        ownerId: uid,
        assetId: probeAssetId,
        kind: 'drug_image',
        chunkIndex: 0,
        data: 'c3luY19wcm9iZV9vaw==',
        deleted: false,
        updatedAt: now,
        serverCreatedAt: serverTimestamp(),
        serverUpdatedAt: serverTimestamp(),
      });
      const readBack = await getDoc(probeRef);
      if (!readBack.exists()) {
        throw new Error('تعذر التحقق من قراءة جزء الوسائط التجريبي بعد الكتابة.');
      }
      await deleteDoc(probeRef);
    }

    mediaOk = firestoreOk;
    items.push({
      id: 'media_storage',
      label: 'صلاحية تخزين الصور والوسائط',
      status: firestoreOk ? 'pass' : 'pending',
      detail: options?.testReadWriteDelete
        ? 'نجح اختبار القراءة والكتابة والحذف السحابي لصور الأدوية (drugImages + mediaChunks).'
        : 'جاهز لمزامنة drugImages و mediaChunks بنظام التجزئة الآمن SHA-256 (مع قواعد storage.rules محكمة لـ UID).',
    });
  } catch (err) {
    const details = extractSyncErrorDetails(err, {
      operationType: OperationType.WRITE,
      path: probeMediaPath,
    });
    items.push({
      id: 'media_storage',
      label: 'صلاحية تخزين الصور والوسائط',
      status: 'fail',
      detail: details.arabicMessage,
    });
  }

  const report: SyncPrecheckReport = {
    checkedAt,
    canSync: Boolean(authSnap.isValidUid && authSnap.emailVerified && firestoreOk && mediaOk),
    items,
  };
  stats.precheck = report;
  return report;
}

function applyQuotaPausedStats(uid: string | null): void {
  const details = extractSyncErrorDetails(
    { code: 'resource-exhausted' },
    { operationType: OperationType.GET, path: uid ? `users/${uid}` : null }
  );
  stats.lastError = details.arabicMessage;
  stats.lastErrorCode = 'resource-exhausted';
  stats.lastErrorPath = uid ? `users/${uid}` : null;
  stats.lastErrorOperation = OperationType.GET;
}

export async function runFullSyncCycle(options?: {
  forcePull?: boolean;
  bypassQuotaBackoff?: boolean;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !isPharmacySyncActiveForUid(user.uid)) {
    detachRealtimeListeners();
    cancelPendingSyncTimers();
    await refreshCountersAndState('pending');
    return;
  }
  if (syncingInFlight) return syncingInFlight;

  if (!options?.bypassQuotaBackoff && isInQuotaBackoff()) {
    applyQuotaPausedStats(user.uid);
    await refreshCountersAndState('error');
    return;
  }
  if (options?.bypassQuotaBackoff) {
    clearQuotaBackoff();
  }

  const myEpoch = syncEpoch;
  const myUid = user.uid;

  syncingInFlight = (async () => {
    const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
    if (!isSyncRunStillValid(myEpoch, myUid)) {
      await refreshCountersAndState('pending');
      return;
    }

    if (!online) {
      await refreshCountersAndState('pending');
      return;
    }

    stats.state = 'syncing';
    richImageSyncErrorState = null;
    clearLastError();
    emitStats();

    try {
      // Run comprehensive Pre-Sync Checks once per session (or if not yet passed)
      if (precheckPassedForUid !== myUid) {
        const precheck = await runPreSyncChecks({ testReadWriteDelete: false });
        if (!isSyncRunStillValid(myEpoch, myUid)) {
          detachRealtimeListeners();
          await refreshCountersAndState('pending');
          return;
        }
        if (!precheck.canSync) {
          detachRealtimeListeners();
          const failing = precheck.items.find((i) => i.status === 'fail');
          stats.lastError =
            failing?.detail || 'فشل فحص الصلاحيات المسبق للمزامنة السحابية.';
          if (failing?.id === 'email_verified') {
            stats.lastErrorCode = 'email-not-verified';
            stats.lastErrorPath = `users/${myUid}`;
            stats.lastErrorOperation = 'auth.checkEmailVerified';
          } else if (failing?.id === 'uid') {
            stats.lastErrorCode = 'invalid-uid';
            stats.lastErrorPath = null;
            stats.lastErrorOperation = 'auth.validateUid';
          } else if (
            stats.lastError.includes('resource-exhausted') ||
            stats.lastError.includes('Enterprise Free Tier') ||
            stats.lastError.includes('الحد اليومي')
          ) {
            stats.lastErrorCode = 'resource-exhausted';
            stats.lastErrorPath = `users/${myUid}`;
            stats.lastErrorOperation = OperationType.GET;
            enterQuotaBackoff({ code: 'resource-exhausted', message: 'Free daily' });
          } else {
            stats.lastErrorCode = stats.lastErrorCode || 'permission-denied';
          }
          await refreshCountersAndState('error');
          return;
        }
        precheckPassedForUid = myUid;
      }

      const activeUser = auth.currentUser;
      if (!activeUser || !isSyncRunStillValid(myEpoch, myUid)) {
        detachRealtimeListeners();
        await refreshCountersAndState('pending');
        return;
      }
      if (!activeUser.emailVerified || !VALID_UID_REGEX.test(activeUser.uid)) {
        precheckPassedForUid = null;
        await refreshCountersAndState('error');
        return;
      }

      // Hard ownership verification before ANY upload/pull operation
      const ownership = await verifyActiveDbOwnership(activeUser.uid);
      if (!isSyncRunStillValid(myEpoch, myUid)) {
        detachRealtimeListeners();
        await refreshCountersAndState('pending');
        return;
      }
      if (!ownership.ok) {
        detachRealtimeListeners();
        stats.lastError =
          'تم إيقاف المزامنة مؤقتاً لحماية بياناتك: قاعدة البيانات المحلية النشطة لا تطابق ملكية هذا الحساب. يرجى التبديل للحساب الصحيح أو مراجعة الترحيل.';
        stats.lastErrorCode = 'ownership-mismatch';
        stats.lastErrorPath = `users/${activeUser.uid}`;
        stats.lastErrorOperation = OperationType.GET;
        await refreshCountersAndState('error');
        return;
      }
      if (!ownership.recordedOwnerUid) {
        await setDbOwnerUid(activeUser.uid);
      }

      if (!isSyncRunStillValid(myEpoch, myUid)) {
        detachRealtimeListeners();
        await refreshCountersAndState('pending');
        return;
      }

      // Attach filtered listeners ONLY after workspace + permissions pass!
      const hadListeners = listenersAttachedForUid === activeUser.uid;
      attachRealtimeListeners(activeUser);
      if (!hadListeners && initialPullCompletedForUid !== activeUser.uid) {
        initialPullCompletedForUid = activeUser.uid;
      }

      // 1. Upload pending local queue in strict dependency order (never drop failed items!)
      const queue = await getSyncQueueItems();
      const sortedQueue = [...queue].sort((a, b) => {
        const idxA = UPLOAD_PRIORITY.indexOf(a.entityType);
        const idxB = UPLOAD_PRIORITY.indexOf(b.entityType);
        if (idxA !== idxB) return idxA - idxB;
        return a.updatedAt.localeCompare(b.updatedAt);
      });

      let uploadedDelta = 0;
      let syncedImagesDelta = 0;
      let hadQueueFailure = false;

      for (const item of sortedQueue) {
        if (!isSyncRunStillValid(myEpoch, myUid)) {
          detachRealtimeListeners();
          await refreshCountersAndState('pending');
          return;
        }
        try {
          const result = await processSingleQueueItem(activeUser, item, false);
          if (!isSyncRunStillValid(myEpoch, myUid)) {
            detachRealtimeListeners();
            await refreshCountersAndState('pending');
            return;
          }
          if (result === 'uploaded' || result === 'skipped' || result === 'conflict') {
            await removeSyncQueueItem(item.id);
          }
          if (result === 'uploaded') {
            uploadedDelta += 1;
            if (item.entityType === 'drugImages') {
              syncedImagesDelta += 1;
            }
          }
        } catch (err) {
          hadQueueFailure = true;
          const docPath = `users/${activeUser.uid}/${item.entityType}/${item.entityId}`;
          const msg = setLastErrorFromUnknown(err, {
            operationType: OperationType.WRITE,
            path: docPath,
          });
          await updateSyncQueueItemError(item.id, msg);
          if (isQuotaExceededError(err)) {
            enterQuotaBackoff(err);
            break;
          }
        }
      }

      if (uploadedDelta > 0 || syncedImagesDelta > 0) {
        await bumpPersistedCounter({
          uploadedCount: uploadedDelta,
          syncedImagesCount: syncedImagesDelta,
        });
      }

      // 2. Explicit forcePull: bounded getDocs pull across subcollections
      const shouldRunCollectionPull = Boolean(options?.forcePull) && !isInQuotaBackoff();

      if (shouldRunCollectionPull) {
        const [latestQueue, tombstones] = await Promise.all([
          getSyncQueueItems(),
          getAllSyncTombstones(),
        ]);
        const queueMap = new Map(latestQueue.map((q) => [q.entityKey, q]));
        const tombMap = new Map(tombstones.map((t) => [t.key, t.deletedAt]));

        let downloadedDelta = 0;
        let appliedRemoteChanges = false;

        for (const entityType of SYNCED_SUBCOLLECTIONS) {
          if (!isSyncRunStillValid(myEpoch, myUid)) {
            detachRealtimeListeners();
            await refreshCountersAndState('pending');
            return;
          }
          const colPath = `users/${activeUser.uid}/${entityType}`;
          const colQuery = query(
            collection(db, 'users', activeUser.uid, entityType),
            where('ownerId', '==', activeUser.uid),
            limit(getCollectionLimit(entityType))
          );
          let colSnap;
          try {
            colSnap = await getDocs(colQuery);
          } catch (err) {
            if (isQuotaExceededError(err)) {
              enterQuotaBackoff(err);
            }
            handleFirestoreError(err, OperationType.LIST, colPath);
            const tagged = err as Error & { path?: string; operationType?: string };
            if (tagged && typeof tagged === 'object') {
              tagged.path = colPath;
              tagged.operationType = OperationType.LIST;
            }
            throw err;
          }
          for (const docSnap of colSnap.docs) {
            if (!isSyncRunStillValid(myEpoch, myUid)) {
              detachRealtimeListeners();
              await refreshCountersAndState('pending');
              return;
            }
            const res = await applyIncomingRemoteDoc(
              activeUser,
              entityType,
              docSnap.id,
              docSnap.data() as Record<string, unknown>,
              queueMap,
              tombMap
            );
            if (res === 'applied') {
              downloadedDelta += 1;
              appliedRemoteChanges = true;
            }
          }
        }

        try {
          await pullPublicDrugTranslations();
          appliedRemoteChanges = true;
        } catch {
          // Non-fatal if public translations collection is temporarily unavailable
        }

        if (downloadedDelta > 0) {
          await bumpPersistedCounter({ downloadedCount: downloadedDelta });
        }

        if (appliedRemoteChanges) {
          scheduleUiDataRefresh();
        }

        initialPullCompletedForUid = activeUser.uid;
      }

      // 3. Paginated sync of full-resolution richImageVault originals with visible error reporting
      if (!isInQuotaBackoff() && isSyncRunStillValid(myEpoch, myUid)) {
        try {
          const richSyncRes = await syncRichImageVaultForUser(activeUser, myEpoch);
          if (richSyncRes.uploaded > 0 || richSyncRes.downloaded > 0) {
            await bumpPersistedCounter({
              syncedImagesCount: richSyncRes.uploaded + richSyncRes.downloaded,
            });
          }
          if (richSyncRes.errors > 0) {
            richImageSyncErrorState = `تعذرت مزامنة ${richSyncRes.errors} صورة أصلية عالية الدقة. تأكد من الاتصال وحجم الصورة (الحد الأقصى 10 ميجابايت) ثم أعد المحاولة.`;
            hadQueueFailure = true;
          } else {
            richImageSyncErrorState = null;
          }
        } catch (richErr) {
          hadQueueFailure = true;
          const details = extractSyncErrorDetails(richErr, {
            operationType: OperationType.WRITE,
            path: `users/${activeUser.uid}/richImages`,
          });
          richImageSyncErrorState = `فشلت مزامنة الصور الأصلية: ${details.arabicMessage}`;
          setLastErrorFromUnknown(richErr, {
            operationType: OperationType.WRITE,
            path: `users/${activeUser.uid}/richImages`,
          });
        }
      }

      if (!isSyncRunStillValid(myEpoch, myUid)) {
        detachRealtimeListeners();
        await refreshCountersAndState('pending');
        return;
      }

      lastFullCycleAt = Date.now();
      if (!hadQueueFailure) {
        clearLastError();
        await setSyncMeta('last_sync_at', new Date().toISOString());
      }

      await refreshCountersAndState(hadQueueFailure ? 'error' : undefined);
    } catch (err) {
      if (isQuotaExceededError(err)) {
        enterQuotaBackoff(err);
      }
      setLastErrorFromUnknown(err);
      await refreshCountersAndState('error');
    } finally {
      syncingInFlight = null;
    }
  })();

  return syncingInFlight;
}

function scheduleDebouncedSync(delayMs = 2000): void {
  if (!isPharmacySyncEnabled()) return;
  if (typeof window === 'undefined') return;
  if (isInQuotaBackoff()) return;
  if (queuedDebouncedTimer !== null) {
    window.clearTimeout(queuedDebouncedTimer);
  }
  queuedDebouncedTimer = window.setTimeout(() => {
    queuedDebouncedTimer = null;
    if (isPharmacySyncEnabled()) {
      void runFullSyncCycle();
    }
  }, delayMs);
}

export function initCloudSync(): void {
  if (initialized) return;
  initialized = true;

  const initiallyOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
  stats.isOnline = initiallyOnline;

  if (isPharmacySyncEnabled() && initiallyOnline && !isInQuotaBackoff()) {
    void testFirestoreConnection();
  }
  void refreshCountersAndState(initiallyOnline ? undefined : 'pending');

  // React to policy changes immediately (pause/resume/disconnect/enable)
  subscribeSyncPolicy(() => {
    if (!isPharmacySyncEnabled()) {
      bumpSyncEpoch();
      cancelPendingSyncTimers();
      detachRealtimeListeners();
    }
    void refreshCountersAndState();
  });

  // Always subscribe to local mutations; only schedule cloud sync if actively enabled for current UID
  subscribeLocalMutations(() => {
    if (!isPharmacySyncActiveForUid(currentUser?.uid)) return;
    void refreshCountersAndState().then(() => {
      if (typeof navigator === 'undefined' || navigator.onLine) {
        scheduleDebouncedSync(2000);
      }
    });
  });

  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => {
      stats.isOnline = true;
      void refreshCountersAndState().then(() => {
        if (isPharmacySyncActiveForUid(currentUser?.uid) && !isInQuotaBackoff()) {
          void runFullSyncCycle();
        }
      });
    });
    window.addEventListener('offline', () => {
      stats.isOnline = false;
      cancelPendingSyncTimers();
      clearLastError();
      void refreshCountersAndState('pending');
    });
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (isInQuotaBackoff()) return;
      if (!isPharmacySyncActiveForUid(currentUser?.uid)) return;
      void getSyncQueueItems().then((pending) => {
        const stale = Date.now() - lastFullCycleAt >= VISIBILITY_PULL_COOLDOWN_MS;
        if (pending.length > 0 || (stale && listenersAttachedForUid !== currentUser?.uid)) {
          void runFullSyncCycle();
        }
      });
    });
  }

  // Handle Google Auth redirect return immediately (NEVER auto-enables sync!)
  if (!redirectResultChecked && typeof window !== 'undefined') {
    redirectResultChecked = true;
    void ensureAuthPersistenceReady()
      .then(() => getRedirectResult(auth, browserPopupRedirectResolver))
      .then((res) => {
        redirectInProgressState = false;
        const verifiedUser = res?.user && auth.currentUser?.uid === res.user.uid
          ? auth.currentUser
          : res?.user || auth.currentUser || null;
        if (verifiedUser) {
          clearGoogleRedirectPending();
          authErrorState = { message: null, code: null };
          currentUser = verifiedUser;
          const resolvedEmail = resolveAuthUserEmail(verifiedUser);
          stats.isAuthenticated = true;
          stats.userEmail = resolvedEmail;
          stats.userUid = verifiedUser.uid;
          stats.emailVerified = Boolean(verifiedUser.emailVerified);
          stats.matchesApprovedEmail = computeMatchesApprovedEmail(resolvedEmail);
          stats.authError = null;
          stats.authErrorCode = null;
          stats.redirectInProgress = false;
          setActiveStorageScope(verifiedUser.uid);
          setCountryMarketUserScope(verifiedUser.uid);
          emitStats();
          void refreshCountersAndState('pending');
          return;
        }
        const pendingAgeMs = consumeGoogleRedirectPendingAgeMs();
        if (pendingAgeMs !== null) {
          authErrorState = {
            message:
              'اكتملت إعادة التوجيه من Google ولكن المتصفح لم يُعد جلسة Firebase Authentication صالحة (غالباً بسبب حظر أو عزل التخزين بين نطاق firebaseapp.com ونطاق التطبيق في الجوال/PWA). استخدم زر «تسجيل الدخول بحساب Google» الأساسي (النافذة المنبثقة) أو افتح التطبيق في متصفح Chrome/Safari مباشرة.',
            code: 'auth/redirect-session-lost',
          };
          stats.authError = authErrorState.message;
          stats.authErrorCode = authErrorState.code;
          stats.redirectInProgress = false;
          emitStats();
        }
        void refreshCountersAndState('pending');
      })
      .catch((err) => {
        clearGoogleRedirectPending();
        redirectInProgressState = false;
        const details = extractSyncErrorDetails(err, {
          operationType: 'auth.getRedirectResult',
        });
        authErrorState = { message: details.arabicMessage, code: details.code };
        stats.authError = details.arabicMessage;
        stats.authErrorCode = details.code;
        stats.redirectInProgress = false;
        emitStats();
        void refreshCountersAndState('pending');
      });
  }

  onAuthStateChanged(auth, (user) => {
    bumpSyncEpoch();
    cancelPendingSyncTimers();
    detachRealtimeListeners();
    currentUser = user;
    workspaceEnsuredForUid = null;
    precheckPassedForUid = null;
    initialPullCompletedForUid = null;

    if (user) {
      clearGoogleRedirectPending();
      redirectInProgressState = false;
      authErrorState = { message: null, code: null };
    }

    // Strictly isolate local IndexedDB, richImageVault, drafts, and localStorage BEFORE any operation
    const nextScope = user ? user.uid : 'guest';
    setActiveStorageScope(nextScope);
    setCountryMarketUserScope(user ? user.uid : 'local_device');

    const resolvedEmail = resolveAuthUserEmail(user);
    stats.isAuthenticated = Boolean(user);
    stats.userEmail = resolvedEmail;
    stats.userUid = user?.uid || null;
    stats.emailVerified = Boolean(user?.emailVerified);
    stats.matchesApprovedEmail = computeMatchesApprovedEmail(resolvedEmail);
    stats.authError = authErrorState.message;
    stats.authErrorCode = authErrorState.code;
    stats.redirectInProgress = redirectInProgressState;
    stats.precheck = null;
    clearLastError();

    // Emit immediately so SyncStatusModal & header show the real Firebase Auth email with zero IndexedDB delay
    emitStats();

    // CRITICAL: Signing into Google NEVER enables sync!
    // Sync runs ONLY if user previously opted in & completed onboarding for THIS exact UID.
    if (!user || !isPharmacySyncActiveForUid(user.uid)) {
      void refreshCountersAndState('pending');
      return;
    }

    if (isInQuotaBackoff()) {
      applyQuotaPausedStats(user.uid);
      void refreshCountersAndState('error');
    } else if (typeof navigator === 'undefined' || navigator.onLine) {
      void runFullSyncCycle({ forcePull: true });
    } else {
      void refreshCountersAndState('pending');
    }
  });
}

async function syncRichImageVaultForUser(
  user: User,
  epoch: number
): Promise<{
  uploaded: number;
  downloaded: number;
  deleted: number;
  errors: number;
}> {
  const uid = user.uid;
  if (!isSyncRunStillValid(epoch, uid)) {
    return { uploaded: 0, downloaded: 0, deleted: 0, errors: 0 };
  }
  const ownership = await verifyActiveDbOwnership(uid);
  if (!ownership.ok) return { uploaded: 0, downloaded: 0, deleted: 0, errors: 0 };

  const localOriginals = await listAllRichImageOriginals(uid);
  const localById = new Map(localOriginals.map((r) => [r.id, r]));
  let uploaded = 0;
  let downloaded = 0;
  let deleted = 0;
  let errors = 0;

  // Paginated fetch across ALL remote richImages (no silent 200-item truncation!)
  const remoteCol = collection(db, 'users', uid, 'richImages');
  const remoteById = new Map<string, Record<string, unknown>>();
  const remoteShas = new Set<string>();
  const PAGE_SIZE = 200;
  const MAX_PAGES = 20; // up to 4,000 originals safely
  let cursorDoc: QueryDocumentSnapshot | null = null;

  for (let page = 0; page < MAX_PAGES; page++) {
    if (!isSyncRunStillValid(epoch, uid)) {
      return { uploaded, downloaded, deleted, errors };
    }
    const q: Query = cursorDoc
      ? query(
          remoteCol,
          where('ownerId', '==', uid),
          orderBy(documentId()),
          startAfter(cursorDoc),
          limit(PAGE_SIZE)
        )
      : query(
          remoteCol,
          where('ownerId', '==', uid),
          orderBy(documentId()),
          limit(PAGE_SIZE)
        );
    const snap: QuerySnapshot = await getDocs(q);
    for (const d of snap.docs) {
      const data = d.data() as Record<string, unknown>;
      remoteById.set(d.id, data);
      if (data.deleted !== true && typeof data.sha256 === 'string' && data.sha256) {
        remoteShas.add(data.sha256);
      }
    }
    if (snap.docs.length < PAGE_SIZE) break;
    cursorDoc = snap.docs[snap.docs.length - 1];
  }

  // Propagate explicit single-item soft-deletions recorded locally (never bulk delete!)
  const pendingDeletedIds = getPendingRichImageDeletions(uid);
  for (const deletedId of pendingDeletedIds) {
    if (!isSyncRunStillValid(epoch, uid)) {
      return { uploaded, downloaded, deleted, errors };
    }
    const existingRemote = remoteById.get(deletedId);
    if (!existingRemote || existingRemote.deleted === true) {
      clearPendingRichImageDeletion(deletedId, uid);
      continue;
    }
    try {
      await updateDoc(doc(db, 'users', uid, 'richImages', deletedId), {
        deleted: true,
        updatedAt: new Date().toISOString(),
        serverUpdatedAt: serverTimestamp(),
      });
      existingRemote.deleted = true;
      clearPendingRichImageDeletion(deletedId, uid);
      deleted++;
    } catch {
      errors++;
    }
  }

  // Upload local originals missing remotely (deduplicated by ID & SHA-256, zero extra compression)
  for (const rec of localOriginals) {
    if (!isSyncRunStillValid(epoch, uid)) {
      return { uploaded, downloaded, deleted, errors };
    }
    if (!isValidRichImageOrigId(rec.id) || !rec.blob || rec.blob.size === 0) continue;
    const existingRemote = remoteById.get(rec.id);
    if (existingRemote && existingRemote.deleted !== true) continue;

    try {
      const buf = await rec.blob.arrayBuffer();
      const sha256 = await computeSha256Hex(buf);
      if (remoteShas.has(sha256) && existingRemote) continue;

      const now = new Date().toISOString();
      const mediaMeta = await uploadMediaChunks(uid, rec.id, 'rich_image', rec.blob, now, {
        buf,
        sha256,
      });
      const ref = doc(db, 'users', uid, 'richImages', rec.id);
      const payload = {
        id: rec.id,
        ownerId: uid,
        mimeType: rec.mimeType,
        width: Number(rec.width) || 0,
        height: Number(rec.height) || 0,
        sizeBytes: rec.blob.size,
        fileName: rec.fileName ? clampStr(rec.fileName, 300) : null,
        sha256: mediaMeta.sha256,
        chunkCount: mediaMeta.chunkCount,
        deleted: false,
        createdAt: new Date(rec.createdAt || Date.now()).toISOString(),
        updatedAt: now,
      };
      if (!existingRemote) {
        await setDoc(ref, {
          ...payload,
          serverCreatedAt: serverTimestamp(),
          serverUpdatedAt: serverTimestamp(),
        });
      } else {
        const { id: _i, ownerId: _o, createdAt: _c, ...updateFields } = payload;
        await updateDoc(ref, {
          ...updateFields,
          serverUpdatedAt: serverTimestamp(),
        });
      }
      remoteShas.add(sha256);
      uploaded++;
    } catch {
      errors++;
    }
  }

  // Download remote originals missing locally into THIS user's scoped vault only
  for (const [id, data] of remoteById.entries()) {
    if (!isSyncRunStillValid(epoch, uid)) {
      return { uploaded, downloaded, deleted, errors };
    }
    if (data.deleted === true || !isValidRichImageOrigId(id)) continue;
    if (localById.has(id)) continue;
    const existingLocalCheck = await getRichImageOriginal(id, uid);
    if (existingLocalCheck) continue;

    const chunkCount = Number(data.chunkCount || 0);
    const sha256 = String(data.sha256 || '');
    const mimeRaw = String(data.mimeType || 'image/png');
    const mime: SupportedRichImageMime =
      mimeRaw === 'image/jpeg' || mimeRaw === 'image/webp' ? mimeRaw : 'image/png';
    if (chunkCount <= 0) continue;

    try {
      const blob = await downloadMediaBlob(uid, id, chunkCount, sha256, mime);
      const saved = await saveRichImageOriginal(
        {
          id,
          blob,
          mimeType: mime,
          width: Number(data.width) || 0,
          height: Number(data.height) || 0,
          sizeBytes: blob.size,
          fileName: typeof data.fileName === 'string' ? data.fileName : undefined,
          ownerUid: uid,
          createdAt: Date.parse(String(data.createdAt || '')) || Date.now(),
        },
        uid
      );
      if (saved) downloaded++;
    } catch {
      errors++;
    }
  }

  return { uploaded, downloaded, deleted, errors };
}

export function subscribeSyncScopeChanged(
  listener: (nextScope: string, prevScope: string) => void
): () => void {
  return subscribeStorageScopeChange(listener);
}

/**
 * Signs in with Google using `signInWithPopup` by default (required for reliable
 * cross-origin authDomain sessions on AI Studio preview/shared URLs, Vercel, and
 * modern installed PWAs). `signInWithRedirect` is used ONLY when explicitly requested.
 * CRITICAL: Signing in NEVER enables automatic pharmacy cloud sync by itself.
 */
export async function signInWithGoogleForSync(options?: {
  preferRedirect?: boolean;
}): Promise<{
  ok: boolean;
  redirected?: boolean;
  uid?: string | null;
  email?: string | null;
  error?: string;
  code?: string | null;
}> {
  // Ensure `onAuthStateChanged` and `getRedirectResult` are attached even if modal opened early
  initCloudSync();
  cancelPendingSyncTimers();
  detachRealtimeListeners();
  authErrorState = { message: null, code: null };
  clearLastError();
  clearQuotaBackoff();
  await ensureAuthPersistenceReady();

  const useRedirect = Boolean(options?.preferRedirect);
  if (useRedirect) {
    try {
      redirectInProgressState = true;
      markGoogleRedirectPending();
      stats.redirectInProgress = true;
      emitStats();
      await signInWithRedirect(auth, googleProvider, browserPopupRedirectResolver);
      return { ok: true, redirected: true };
    } catch (err) {
      clearGoogleRedirectPending();
      redirectInProgressState = false;
      const details = extractSyncErrorDetails(err, { operationType: 'auth.signInWithRedirect' });
      authErrorState = { message: details.arabicMessage, code: details.code };
      stats.authError = details.arabicMessage;
      stats.authErrorCode = details.code;
      stats.redirectInProgress = false;
      setLastErrorFromUnknown(err, { operationType: 'auth.signInWithRedirect' });
      emitStats();
      await refreshCountersAndState('pending');
      return { ok: false, error: details.arabicMessage, code: details.code };
    }
  }

  try {
    const cred = await signInWithPopup(auth, googleProvider, browserPopupRedirectResolver);
    const verifiedUser =
      cred?.user && auth.currentUser?.uid === cred.user.uid
        ? auth.currentUser
        : cred?.user || auth.currentUser || null;

    if (!verifiedUser || !verifiedUser.uid || !auth.currentUser || auth.currentUser.uid !== verifiedUser.uid) {
      const msg =
        'اكتملت نافذة اختيار حساب Google لكن Firebase Authentication لم يحتفظ بجلسة مستخدم فعّالة. تأكد من السماح بملفات تعريف الارتباط والتخزين المحلي ثم أعد المحاولة.';
      authErrorState = { message: msg, code: 'auth/session-not-persisted' };
      stats.isAuthenticated = false;
      stats.userEmail = null;
      stats.userUid = null;
      stats.emailVerified = false;
      stats.authError = msg;
      stats.authErrorCode = 'auth/session-not-persisted';
      emitStats();
      await refreshCountersAndState('pending');
      return { ok: false, error: msg, code: 'auth/session-not-persisted' };
    }

    clearGoogleRedirectPending();
    redirectInProgressState = false;
    authErrorState = { message: null, code: null };
    currentUser = verifiedUser;
    const resolvedEmail = resolveAuthUserEmail(verifiedUser);

    stats.isAuthenticated = true;
    stats.userEmail = resolvedEmail;
    stats.userUid = verifiedUser.uid;
    stats.emailVerified = Boolean(verifiedUser.emailVerified);
    stats.matchesApprovedEmail = computeMatchesApprovedEmail(resolvedEmail);
    stats.authError = null;
    stats.authErrorCode = null;
    stats.redirectInProgress = false;
    emitStats();

    setActiveStorageScope(verifiedUser.uid);
    setCountryMarketUserScope(verifiedUser.uid);

    if (isPharmacySyncActiveForUid(verifiedUser.uid)) {
      await runFullSyncCycle({ forcePull: true, bypassQuotaBackoff: true });
    } else {
      await refreshCountersAndState('pending');
    }
    return { ok: true, uid: verifiedUser.uid, email: resolvedEmail };
  } catch (err) {
    const details = extractSyncErrorDetails(err, { operationType: 'auth.signInWithPopup' });
    authErrorState = { message: details.arabicMessage, code: details.code };
    stats.authError = details.arabicMessage;
    stats.authErrorCode = details.code;
    setLastErrorFromUnknown(err, { operationType: 'auth.signInWithPopup' });
    emitStats();
    await refreshCountersAndState('pending');
    return { ok: false, error: details.arabicMessage, code: details.code };
  }
}

export async function signOutCloudSync(): Promise<void> {
  bumpSyncEpoch();
  cancelPendingSyncTimers();
  detachRealtimeListeners();
  workspaceEnsuredForUid = null;
  precheckPassedForUid = null;
  initialPullCompletedForUid = null;
  authErrorState = { message: null, code: null };
  richImageSyncErrorState = null;
  clearQuotaBackoff();
  await signOut(auth);
  currentUser = null;
  setActiveStorageScope('guest');
  setCountryMarketUserScope('local_device');
  stats.precheck = null;
  clearLastError();
  await refreshCountersAndState('pending');
}

export async function pauseCloudSync(): Promise<void> {
  bumpSyncEpoch();
  cancelPendingSyncTimers();
  detachRealtimeListeners();
  pauseSyncPolicy();
  await refreshCountersAndState('pending');
}

export async function resumeCloudSync(): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('يرجى تسجيل الدخول بحساب Google أولاً لاستئناف المزامنة.');
  }
  resumeSyncPolicyForUid(user.uid);
  await runFullSyncCycle({ forcePull: true, bypassQuotaBackoff: true });
}

export async function disconnectCloudSyncDevice(): Promise<void> {
  bumpSyncEpoch();
  cancelPendingSyncTimers();
  detachRealtimeListeners();
  workspaceEnsuredForUid = null;
  precheckPassedForUid = null;
  initialPullCompletedForUid = null;
  richImageSyncErrorState = null;
  disconnectSyncDevice();
  clearLastError();
  await refreshCountersAndState('pending');
}

/**
 * Explicit 4-option onboarding executed ONLY after user signs in and explicitly
 * confirms how to handle local vs cloud data. Creates a safety JSON backup snapshot
 * before upload_local / download_cloud / merge_both.
 */
export async function completeSyncOnboarding(
  choice: SyncOnboardingChoice,
  options?: { replaceLocalOnDownload?: boolean }
): Promise<{ ok: boolean; error?: string; backupSaved?: boolean }> {
  const user = auth.currentUser;
  if (!user) {
    return { ok: false, error: 'يرجى تسجيل الدخول بحساب Google أولاً.' };
  }
  if (!user.emailVerified) {
    return {
      ok: false,
      error: 'يرجى توثيق بريدك الإلكتروني أولاً قبل تفعيل المزامنة السحابية.',
    };
  }
  if (!VALID_UID_REGEX.test(user.uid)) {
    return { ok: false, error: 'معرّف الحساب (UID) غير صالح.' };
  }

  const ownership = await verifyActiveDbOwnership(user.uid);
  if (!ownership.ok) {
    return {
      ok: false,
      error:
        'تم إيقاف الربط لحماية البيانات: قاعدة البيانات المحلية النشطة مرتبطة بحساب آخر. لا يمكن دمجها أو رفعها إلى هذا الحساب تلقائياً.',
    };
  }

  let backupSaved = false;
  if (choice !== 'start_empty') {
    try {
      const { exportDatabaseBackup } = await import('../db/backup');
      const snapshot = await exportDatabaseBackup({ uid: user.uid, email: user.email });
      await setSyncMeta(`pre_sync_onboarding_backup_${user.uid}_${Date.now()}`, {
        createdAt: new Date().toISOString(),
        uid: user.uid,
        choice,
        counts: snapshot.counts,
      });
      backupSaved = true;
    } catch {
      // Non-blocking if local metadata quota is tight; local data remains untouched
    }
  }

  if (!ownership.recordedOwnerUid) {
    await setDbOwnerUid(user.uid);
  }

  activateSyncPolicyForUid(user.uid, user.email, choice);
  precheckPassedForUid = null;
  clearQuotaBackoff();
  clearLastError();

  if (choice === 'start_empty') {
    await refreshCountersAndState('pending');
    return { ok: true, backupSaved };
  }

  if (choice === 'upload_local' || choice === 'merge_both') {
    await markAllExistingForSync({
      forceReseed: true,
      expectedOwnerUid: user.uid,
      forceExplicitOnboarding: true,
    });
  }

  if (choice === 'download_cloud' && options?.replaceLocalOnDownload) {
    const { clearAllDatabase } = await import('../db/database');
    await clearAllDatabase();
    await setDbOwnerUid(user.uid);
  }

  await runFullSyncCycle({
    forcePull: choice === 'download_cloud' || choice === 'merge_both',
    bypassQuotaBackoff: true,
  });

  return { ok: true, backupSaved };
}

export async function runPreSyncDiagnostics(testReadWriteDelete = true): Promise<SyncPrecheckReport> {
  clearQuotaBackoff();
  const report = await runPreSyncChecks({ testReadWriteDelete });
  if (report.canSync && auth.currentUser) {
    precheckPassedForUid = auth.currentUser.uid;
  }
  await refreshCountersAndState(report.canSync ? undefined : 'error');
  return report;
}

export async function resendVerificationEmail(): Promise<{
  sent: boolean;
  email: string | null;
  alreadyVerified?: boolean;
  error?: string;
}> {
  const res = await resendVerificationEmailForCurrentUser();
  if (res.alreadyVerified && isPharmacySyncActiveForUid(auth.currentUser?.uid)) {
    await runFullSyncCycle({ bypassQuotaBackoff: true });
  }
  return res;
}

export async function verifyEmailAndRetrySync(): Promise<void> {
  await reloadAndRefreshAuthUser(auth.currentUser);
  currentUser = auth.currentUser;
  if (!isPharmacySyncActiveForUid(currentUser?.uid)) {
    await refreshCountersAndState('pending');
    return;
  }
  precheckPassedForUid = null;
  await runFullSyncCycle({ forcePull: true, bypassQuotaBackoff: true });
}

export async function triggerManualSync(): Promise<void> {
  if (!auth.currentUser || !isPharmacySyncActiveForUid(auth.currentUser.uid)) {
    await refreshCountersAndState('pending');
    return;
  }
  await runFullSyncCycle({ forcePull: true, bypassQuotaBackoff: true });
}

export async function getSyncConflictsList(): Promise<SyncConflictRecord[]> {
  return getSyncConflicts();
}

export async function resolveSyncConflict(
  conflict: SyncConflictRecord,
  choice: 'local' | 'remote' | 'merged'
): Promise<void> {
  const user = auth.currentUser;
  const now = new Date().toISOString();

  if (choice === 'remote') {
    const clean = mapFirestoreDocToLocal(conflict.entityType, conflict.entityId, conflict.remoteData);
    await applyRemoteEntityDirect(conflict.entityType, clean);
    await deleteSyncConflict(conflict.id);
    if (conflict.entityType === 'settings') {
      for (const cb of remoteSettingsCallbacks) {
        cb(clean as unknown as SyncedAppSettings);
      }
    }
    scheduleUiDataRefresh();
    await refreshCountersAndState();
    return;
  }

  const chosenData =
    choice === 'merged'
      ? buildSmartMergedRecord(conflict.entityType, conflict.localData, conflict.remoteData)
      : { ...conflict.localData, [conflict.entityType === 'settings' ? 'clientUpdatedAt' : 'updatedAt']: now };

  await applyRemoteEntityDirect(conflict.entityType, chosenData);
  await deleteSyncConflict(conflict.id);
  if (conflict.entityType === 'settings') {
    for (const cb of remoteSettingsCallbacks) {
      cb(chosenData as unknown as SyncedAppSettings);
    }
  }

  if (user && user.emailVerified && isPharmacySyncActiveForUid(user.uid)) {
    await ensureWorkspaceDocument(user);
    await processSingleQueueItem(
      user,
      {
        id: conflict.entityKey,
        entityType: conflict.entityType,
        entityId: conflict.entityId,
        entityKey: conflict.entityKey,
        action: 'upsert',
        updatedAt: now,
        baseUpdatedAt: conflict.remoteUpdatedAt,
        attempts: 0,
      },
      true
    );
    await setSyncMeta('last_sync_at', new Date().toISOString());
  }

  scheduleUiDataRefresh();
  await refreshCountersAndState();
}

export function getSyncState(): SyncSummaryStats {
  return {
    ...stats,
    precheck: stats.precheck
      ? { ...stats.precheck, items: stats.precheck.items.map((item) => ({ ...item })) }
      : null,
  };
}

export function subscribeSyncState(listener: (stats: SyncSummaryStats) => void): () => void {
  statsListeners.add(listener);
  listener(getSyncState());
  return () => {
    statsListeners.delete(listener);
  };
}

export function subscribeRemoteSyncDataChanged(listener: () => void): () => void {
  dataChangedCallbacks.add(listener);
  return () => {
    dataChangedCallbacks.delete(listener);
  };
}

export function subscribeRemoteSettingsChanged(
  listener: (settings: SyncedAppSettings) => void
): () => void {
  remoteSettingsCallbacks.add(listener);
  return () => {
    remoteSettingsCallbacks.delete(listener);
  };
}

function normalizeSyncTranslationMode(raw: unknown): DrugTranslationMode {
  if (
    raw === 'free_ai' ||
    raw === 'chatgpt_manual' ||
    raw === 'chatgpt' ||
    raw === 'offline_lexicon'
  ) {
    return raw;
  }
  return 'offline_lexicon';
}

function sanitizeTranslationPreviousVersions(raw: unknown): DrugTranslationVersion[] {
  if (!Array.isArray(raw)) return [];
  const out: DrugTranslationVersion[] = [];
  for (const item of raw.slice(0, 10)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const translatedText = typeof obj.translatedText === 'string'
      ? obj.translatedText.slice(0, 18000)
      : '';
    if (!translatedText.trim()) continue;
    out.push({
      versionId: clampStr(String(obj.versionId || `v_${out.length + 1}`), 96),
      translatedText,
      sourceLang: obj.sourceLang === 'ar' ? 'ar' : 'en',
      targetLang: obj.targetLang === 'ar' ? 'ar' : 'en',
      mode: normalizeSyncTranslationMode(obj.mode),
      ...(typeof obj.modelId === 'string' && obj.modelId ? { modelId: clampStr(obj.modelId, 120) } : {}),
      ...(typeof obj.sourceLabel === 'string' && obj.sourceLabel
        ? { sourceLabel: clampStr(obj.sourceLabel, 200) }
        : {}),
      ...(obj.editedManually !== undefined ? { editedManually: Boolean(obj.editedManually) } : {}),
      approvedAt: clampStr(String(obj.approvedAt || new Date().toISOString()), 64),
    });
  }
  return out;
}

function mapPublicTranslationDocToLocal(
  docId: string,
  d: Record<string, unknown>
): DrugFieldTranslation {
  return {
    id: docId,
    drugId: String(d.drugId || ''),
    fieldKey: String(d.fieldKey || ''),
    sourceLang: d.sourceLang === 'ar' ? 'ar' : 'en',
    targetLang: d.targetLang === 'ar' ? 'ar' : 'en',
    originalText: String(d.originalText || ''),
    translatedText: String(d.translatedText || ''),
    mode: normalizeSyncTranslationMode(d.mode),
    ...(d.modelId ? { modelId: String(d.modelId) } : {}),
    ...(d.sourceLabel ? { sourceLabel: String(d.sourceLabel) } : {}),
    ...(d.editedManually !== undefined ? { editedManually: Boolean(d.editedManually) } : {}),
    scope: 'public',
    ...(d.publishedByUid ? { publishedByUid: String(d.publishedByUid) } : {}),
    ...(Number.isFinite(Number(d.version)) ? { version: Number(d.version) } : {}),
    ...(Array.isArray(d.previousVersions)
      ? { previousVersions: sanitizeTranslationPreviousVersions(d.previousVersions) }
      : {}),
    approvedAt: String(d.approvedAt || d.updatedAt || new Date().toISOString()),
    createdAt: String(d.createdAt || d.updatedAt || new Date().toISOString()),
    updatedAt: String(d.updatedAt || new Date().toISOString()),
  };
}

export function isCurrentUserSuperAdmin(): boolean {
  const user = auth.currentUser;
  return Boolean(
    user &&
      user.emailVerified &&
      user.email &&
      user.email.toLowerCase() === TARGET_SYNC_EMAIL.toLowerCase()
  );
}

export async function pullPublicDrugTranslations(): Promise<number> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || isInQuotaBackoff()) return 0;
  const colSnap = await getDocs(query(collection(db, 'publicDrugTranslations'), limit(500)));
  let count = 0;
  for (const docSnap of colSnap.docs) {
    const d = docSnap.data() as Record<string, unknown>;
    if (d.deleted === true) {
      await deletePublicDrugFieldTranslationLocal(docSnap.id);
    } else {
      await putPublicDrugFieldTranslationLocal(mapPublicTranslationDocToLocal(docSnap.id, d));
      count++;
    }
  }
  return count;
}

export async function publishPublicDrugFieldTranslation(input: {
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
}): Promise<DrugFieldTranslation> {
  const user = auth.currentUser;
  if (
    !user ||
    !user.emailVerified ||
    !user.email ||
    user.email.toLowerCase() !== TARGET_SYNC_EMAIL.toLowerCase()
  ) {
    throw new Error(
      `صلاحية اعتماد ونشر الترجمة للمكتبة العامة محصورة بالمسؤول العام (${TARGET_SYNC_EMAIL}) فقط. يمكنك حفظها في حسابك الشخصي.`
    );
  }

  const id = makeDrugTranslationId(input.drugId, input.fieldKey);
  const docRef = doc(db, 'publicDrugTranslations', id);
  const existingSnap = await getDoc(docRef);
  const now = new Date().toISOString();

  let previousVersions: DrugTranslationVersion[] = [];
  let version = 1;
  let createdAt = now;
  let serverCreatedAtField: unknown = serverTimestamp();

  if (existingSnap.exists()) {
    const prev = existingSnap.data() as Record<string, unknown>;
    createdAt = typeof prev.createdAt === 'string' && prev.createdAt ? prev.createdAt : now;
    serverCreatedAtField = prev.serverCreatedAt || serverTimestamp();
    const prevVersions = sanitizeTranslationPreviousVersions(prev.previousVersions);
    const prevVersionNum =
      Number.isFinite(Number(prev.version)) && Number(prev.version) >= 1
        ? Math.floor(Number(prev.version))
        : 1;
    const prevText = typeof prev.translatedText === 'string' ? prev.translatedText : '';
    const changed =
      prev.deleted !== true &&
      prevText.trim().length > 0 &&
      (prevText.trim() !== input.translatedText.trim() ||
        prev.mode !== input.mode ||
        prev.sourceLang !== input.sourceLang ||
        prev.targetLang !== input.targetLang);

    if (changed) {
      const archived: DrugTranslationVersion = {
        versionId: `v${prevVersionNum}_${String(prev.approvedAt || prev.updatedAt || now)}`,
        translatedText: prevText.slice(0, 18000),
        sourceLang: prev.sourceLang === 'ar' ? 'ar' : 'en',
        targetLang: prev.targetLang === 'ar' ? 'ar' : 'en',
        mode: normalizeSyncTranslationMode(prev.mode),
        ...(typeof prev.modelId === 'string' && prev.modelId ? { modelId: prev.modelId } : {}),
        ...(typeof prev.sourceLabel === 'string' && prev.sourceLabel
          ? { sourceLabel: prev.sourceLabel }
          : {}),
        ...(prev.editedManually !== undefined ? { editedManually: Boolean(prev.editedManually) } : {}),
        approvedAt: String(prev.approvedAt || prev.updatedAt || now),
      };
      previousVersions = [archived, ...prevVersions].slice(0, 10);
      version = prevVersionNum + 1;
    } else {
      previousVersions = prevVersions;
      version = prevVersionNum;
    }
  }

  const baseFields: Record<string, unknown> = {
    sourceLang: input.sourceLang,
    targetLang: input.targetLang,
    originalText: clampStr(input.originalText, 20000),
    translatedText: clampStr(input.translatedText, 20000),
    mode: input.mode,
    editedManually: Boolean(input.editedManually),
    version,
    previousVersions,
    approvedAt: now,
    deleted: false,
    updatedAt: now,
    serverUpdatedAt: serverTimestamp(),
  };
  if (input.modelId) baseFields.modelId = clampStr(input.modelId, 120);
  if (input.sourceLabel) baseFields.sourceLabel = clampStr(input.sourceLabel, 200);

  if (existingSnap.exists()) {
    await updateDoc(docRef, baseFields);
  } else {
    await setDoc(docRef, {
      id,
      drugId: input.drugId,
      fieldKey: clampStr(input.fieldKey, 128),
      publishedByUid: user.uid,
      publishedByRole: 'super_admin',
      createdAt,
      serverCreatedAt: serverCreatedAtField,
      ...baseFields,
    });
  }

  const savedLocal: DrugFieldTranslation = {
    id,
    drugId: input.drugId,
    fieldKey: input.fieldKey,
    sourceLang: input.sourceLang,
    targetLang: input.targetLang,
    originalText: input.originalText,
    translatedText: input.translatedText,
    mode: input.mode,
    ...(input.modelId ? { modelId: input.modelId } : {}),
    ...(input.sourceLabel ? { sourceLabel: input.sourceLabel } : {}),
    editedManually: Boolean(input.editedManually),
    scope: 'public',
    publishedByUid: user.uid,
    version,
    previousVersions,
    approvedAt: now,
    createdAt,
    updatedAt: now,
  };
  await putPublicDrugFieldTranslationLocal(savedLocal);
  scheduleUiDataRefresh();
  return savedLocal;
}

export async function deletePublicDrugFieldTranslation(
  drugId: string,
  fieldKey: string
): Promise<void> {
  const user = auth.currentUser;
  if (
    !user ||
    !user.emailVerified ||
    !user.email ||
    user.email.toLowerCase() !== TARGET_SYNC_EMAIL.toLowerCase()
  ) {
    throw new Error(
      `حذف الترجمة العامة محصور بالمسؤول العام (${TARGET_SYNC_EMAIL}) فقط.`
    );
  }
  const id = makeDrugTranslationId(drugId, fieldKey);
  const docRef = doc(db, 'publicDrugTranslations', id);
  const existingSnap = await getDoc(docRef);
  if (existingSnap.exists()) {
    await updateDoc(docRef, {
      deleted: true,
      updatedAt: new Date().toISOString(),
      serverUpdatedAt: serverTimestamp(),
    });
  }
  await deletePublicDrugFieldTranslationLocal(id);
  scheduleUiDataRefresh();
}

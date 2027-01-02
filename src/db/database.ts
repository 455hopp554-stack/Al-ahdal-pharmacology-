import { openDB, type DBSchema, type IDBPDatabase, type StoreNames } from 'idb';
import type {
  ActiveIngredient,
  AlternativeLink,
  AlternativeMatchType,
  BarcodeSymbology,
  Category,
  CategoryMedicalInfoSectionKey,
  ChangeFieldDiff,
  ChangeHistoryEntry,
  Drug,
  DrugBarcode,
  DrugBarcodeStatus,
  DrugBatch,
  DrugFieldTranslation,
  DrugFull,
  DrugImage,
  DrugIntakeAuditStatus,
  DrugIntakeConflictRecord,
  DrugIntakeSource,
  DrugInteraction,
  DrugTranslationMode,
  DrugTranslationVersion,
  EmergencyCatalogItem,
  EmergencyCatalogStatus,
  EmergencyPriceSource,
  EmergencySale,
  EmergencySaleAuditEntry,
  EmergencySaleItem,
  EmergencySaleStatus,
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
  InteractionSeverity,
  MarketAvailabilityRecord,
  MedicalReference,
  NoteAttachment,
  PharmacistNote,
  RecentlyViewedRecord,
  ReferenceSourceType,
  SyncConflictRecord,
  SyncEntityType,
  SyncMetaRecord,
  SyncQueueAction,
  SyncQueueItem,
  SyncTombstone,
  SyncedAppSettings,
  TitanSyncStatus,
} from '../types/pharmacology';
import {
  evaluateDrugConflict,
  type DrugConflictEvaluationResult,
} from '../../shared/drugConflictEngine';
import { barcodesMatch, buildBarcodeIndexCandidates, parseGS1Barcode } from '../utils/gs1Parser';
import {
  inferBarcodeSymbology,
  validateEmergencyBarcode,
  type EmergencyBarcodeValidationResult,
} from '../utils/barcodeGenerator';
import { isUndoSuspended, pushDbUndoEntry, withUndoSuspended } from '../utils/undoManager';
import { hasRichTextContent } from '../utils/richText';
import { compareCategoriesByOrder } from '../utils/categoriesTree';
import {
  computeUnlinkCategorySnapshot,
  getAllDrugCategoryIds,
  getEffectiveDrugCategoryIds,
  getLinkedGroupCategoryIds,
  getLinkedSiblingCategories,
  normalizeLinkedCategoryIds,
  scanExistingLinkedCategories,
} from '../utils/multiCategoryDrug';
import { planMoveCategoryOnly, planMoveDrugsOnly } from '../utils/smartMove';
import { INITIAL_GP_SECTIONS, INITIAL_GP_TOPICS } from '../data/generalPharmacologySeed';
import { formatEnglishMedicalText, formatRichHtmlEnglishText } from '../utils/englishAutoCap';
import {
  BASE_MAIN_DB_NAME,
  getActiveStorageScope,
  getScopedDbName,
  isAuthenticatedStorageScope,
  subscribeStorageScopeChange,
} from '../utils/storageScope';
import { isPharmacySyncEnabled } from '../services/syncPolicy';

export const DB_NAME = BASE_MAIN_DB_NAME;
export const DB_VERSION = 11;
export const DB_OWNER_UID_META_KEY = 'db_owner_uid';

export function getCurrentMainDbName(): string {
  return getScopedDbName(BASE_MAIN_DB_NAME);
}

interface PharmacologyDBSchema extends DBSchema {
  categories: {
    key: string;
    value: Category;
    indexes: { 'by-parentId': string };
  };
  drugs: {
    key: string;
    value: Drug;
    indexes: { 'by-categoryId': string; 'by-barcode': string; 'by-updatedAt': string };
  };
  activeIngredients: {
    key: string;
    value: ActiveIngredient;
    indexes: { 'by-drugId': string; 'by-normalizedName': string };
  };
  drugImages: {
    key: string;
    value: DrugImage;
    indexes: { 'by-drugId': string };
  };
  drugBarcodes: {
    key: string;
    value: DrugBarcode;
    indexes: { 'by-drugId': string; 'by-code': string; 'by-updatedAt': string };
  };
  alternatives: {
    key: string;
    value: AlternativeLink;
    indexes: { 'by-drugId': string; 'by-alternativeDrugId': string };
  };
  favorites: {
    key: string;
    value: FavoriteRecord;
  };
  marketAvailability: {
    key: string;
    value: MarketAvailabilityRecord;
  };
  notes: {
    key: string;
    value: PharmacistNote;
    indexes: { 'by-drugId': string };
  };
  drugInteractions: {
    key: string;
    value: DrugInteraction;
    indexes: { 'by-drugId': string };
  };
  changeHistory: {
    key: string;
    value: ChangeHistoryEntry;
    indexes: { 'by-timestamp': string; 'by-entityId': string };
  };
  recentlyViewed: {
    key: string;
    value: RecentlyViewedRecord;
  };
  drugBatches: {
    key: string;
    value: DrugBatch;
    indexes: { 'by-drugId': string; 'by-expiryDate': string; 'by-status': string };
  };
  medicalReferences: {
    key: string;
    value: MedicalReference;
    indexes: { 'by-drugId': string; 'by-sourceType': string };
  };
  interactionRules: {
    key: string;
    value: InteractionRule;
    indexes: { 'by-normalizedA': string; 'by-normalizedB': string };
  };
  noteAttachments: {
    key: string;
    value: NoteAttachment;
    indexes: { 'by-noteId': string };
  };
  // v3.0 Cloud Sync Additive Stores
  syncQueue: {
    key: string;
    value: SyncQueueItem;
    indexes: { 'by-entityKey': string; 'by-updatedAt': string };
  };
  syncConflicts: {
    key: string;
    value: SyncConflictRecord;
    indexes: { 'by-entityKey': string };
  };
  syncTombstones: {
    key: string;
    value: SyncTombstone;
  };
  syncMeta: {
    key: string;
    value: SyncMetaRecord;
  };
  drugTranslations: {
    key: string;
    value: DrugFieldTranslation;
    indexes: { 'by-drugId': string };
  };
  publicDrugTranslations: {
    key: string;
    value: DrugFieldTranslation;
    indexes: { 'by-drugId': string };
  };
  emergencySales: {
    key: string;
    value: EmergencySale;
    indexes: { 'by-saleDateLocal': string; 'by-updatedAt': string; 'by-receiptNumber': string };
  };
  emergencySaleItems: {
    key: string;
    value: EmergencySaleItem;
    indexes: {
      'by-saleId': string;
      'by-barcode': string;
      'by-titanStatus': string;
      'by-saleDateLocal': string;
      'by-drugId': string;
    };
  };
  emergencySaleAudits: {
    key: string;
    value: EmergencySaleAuditEntry;
    indexes: { 'by-saleId': string; 'by-timestamp': string };
  };
  emergencyCatalogItems: {
    key: string;
    value: EmergencyCatalogItem;
    indexes: { 'by-barcode': string; 'by-updatedAt': string; 'by-addedDateLocal': string };
  };
  gpSections: {
    key: string;
    value: GpSection;
    indexes: { 'by-order': number; 'by-updatedAt': string };
  };
  gpTopics: {
    key: string;
    value: GpTopic;
    indexes: { 'by-sectionId': string; 'by-updatedAt': string };
  };
  gpAttachments: {
    key: string;
    value: GpAttachment;
    indexes: { 'by-topicId': string; 'by-createdAt': string };
  };
  // v11.0 Safe Additive Migration — drug intake deduplication & conflict audit log
  drugIntakeConflicts: {
    key: string;
    value: DrugIntakeConflictRecord;
    indexes: { 'by-createdAt': string; 'by-auditStatus': string; 'by-matchedDrugId': string };
  };
}

let dbPromise: Promise<IDBPDatabase<PharmacologyDBSchema>> | null = null;
let activeDbName: string | null = null;
let activeDbInstance: IDBPDatabase<PharmacologyDBSchema> | null = null;

export function resetDbConnectionForScope(): void {
  if (activeDbInstance) {
    try {
      activeDbInstance.close();
    } catch {
      // ignore close errors during scope transition
    }
    activeDbInstance = null;
  }
  dbPromise = null;
  activeDbName = null;
  CAP_CACHE.clear();
}

subscribeStorageScopeChange(() => {
  resetDbConnectionForScope();
});

// Async FIFO write mutex preventing concurrent/race-condition duplicate saves & barcode writes
let drugWriteMutexChain: Promise<void> = Promise.resolve();

export async function withDrugSaveMutex<T>(operation: () => Promise<T>): Promise<T> {
  let releaseLock!: () => void;
  const previousLock = drugWriteMutexChain;
  drugWriteMutexChain = new Promise<void>((resolve) => {
    releaseLock = resolve;
  });
  await previousLock;
  try {
    return await operation();
  } finally {
    releaseLock();
  }
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

const CAP_CACHE = new Map<string, string>();
const MAX_CAP_CACHE_SIZE = 4000;

export function capitalizeFirstLetter(value: string): string {
  if (!value) return value;
  const cached = CAP_CACHE.get(value);
  if (cached !== undefined) return cached;
  const formatted = formatEnglishMedicalText(value);
  if (CAP_CACHE.size >= MAX_CAP_CACHE_SIZE) {
    CAP_CACHE.clear();
  }
  CAP_CACHE.set(value, formatted);
  return formatted;
}

export async function getDB(): Promise<IDBPDatabase<PharmacologyDBSchema>> {
  const targetDbName = getCurrentMainDbName();
  if (dbPromise && activeDbName && activeDbName !== targetDbName) {
    resetDbConnectionForScope();
  }
  if (!dbPromise) {
    activeDbName = targetDbName;
    const openAttempt = openDB<PharmacologyDBSchema>(targetDbName, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('categories')) {
          const store = db.createObjectStore('categories', { keyPath: 'id' });
          store.createIndex('by-parentId', 'parentId');
        }
        if (!db.objectStoreNames.contains('drugs')) {
          const store = db.createObjectStore('drugs', { keyPath: 'id' });
          store.createIndex('by-categoryId', 'categoryId');
          store.createIndex('by-barcode', 'barcode');
          store.createIndex('by-updatedAt', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('activeIngredients')) {
          const store = db.createObjectStore('activeIngredients', { keyPath: 'id' });
          store.createIndex('by-drugId', 'drugId');
          store.createIndex('by-normalizedName', 'normalizedName');
        }
        if (!db.objectStoreNames.contains('drugImages')) {
          const store = db.createObjectStore('drugImages', { keyPath: 'id' });
          store.createIndex('by-drugId', 'drugId');
        }
        if (!db.objectStoreNames.contains('alternatives')) {
          const store = db.createObjectStore('alternatives', { keyPath: 'id' });
          store.createIndex('by-drugId', 'drugId');
          store.createIndex('by-alternativeDrugId', 'alternativeDrugId');
        }
        if (!db.objectStoreNames.contains('favorites')) {
          db.createObjectStore('favorites', { keyPath: 'drugId' });
        }
        if (!db.objectStoreNames.contains('notes')) {
          const store = db.createObjectStore('notes', { keyPath: 'id' });
          store.createIndex('by-drugId', 'drugId');
        }
        if (!db.objectStoreNames.contains('drugInteractions')) {
          const store = db.createObjectStore('drugInteractions', { keyPath: 'id' });
          store.createIndex('by-drugId', 'drugId');
        }
        if (!db.objectStoreNames.contains('changeHistory')) {
          const store = db.createObjectStore('changeHistory', { keyPath: 'id' });
          store.createIndex('by-timestamp', 'timestamp');
          store.createIndex('by-entityId', 'entityId');
        }
        if (!db.objectStoreNames.contains('recentlyViewed')) {
          db.createObjectStore('recentlyViewed', { keyPath: 'drugId' });
        }
        // v2.0 Safe Additive Migration — existing stores & data remain untouched
        if (!db.objectStoreNames.contains('drugBatches')) {
          const store = db.createObjectStore('drugBatches', { keyPath: 'id' });
          store.createIndex('by-drugId', 'drugId');
          store.createIndex('by-expiryDate', 'expiryDate');
          store.createIndex('by-status', 'status');
        }
        if (!db.objectStoreNames.contains('medicalReferences')) {
          const store = db.createObjectStore('medicalReferences', { keyPath: 'id' });
          store.createIndex('by-drugId', 'drugId');
          store.createIndex('by-sourceType', 'sourceType');
        }
        if (!db.objectStoreNames.contains('interactionRules')) {
          const store = db.createObjectStore('interactionRules', { keyPath: 'id' });
          store.createIndex('by-normalizedA', 'normalizedA');
          store.createIndex('by-normalizedB', 'normalizedB');
        }
        if (!db.objectStoreNames.contains('noteAttachments')) {
          const store = db.createObjectStore('noteAttachments', { keyPath: 'id' });
          store.createIndex('by-noteId', 'noteId');
        }
        // v3.0 Safe Additive Migration — sync & conflict stores added without altering existing data
        if (!db.objectStoreNames.contains('syncQueue')) {
          const store = db.createObjectStore('syncQueue', { keyPath: 'id' });
          store.createIndex('by-entityKey', 'entityKey');
          store.createIndex('by-updatedAt', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('syncConflicts')) {
          const store = db.createObjectStore('syncConflicts', { keyPath: 'id' });
          store.createIndex('by-entityKey', 'entityKey');
        }
        if (!db.objectStoreNames.contains('syncTombstones')) {
          db.createObjectStore('syncTombstones', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('syncMeta')) {
          db.createObjectStore('syncMeta', { keyPath: 'key' });
        }
        // v4.0 Safe Additive Migration — manual market availability store (existing drugs remain unmarked by default)
        if (!db.objectStoreNames.contains('marketAvailability')) {
          db.createObjectStore('marketAvailability', { keyPath: 'drugId' });
        }
        // v5.0 Safe Additive Migration — offline bilingual field translations synced across devices
        if (!db.objectStoreNames.contains('drugTranslations')) {
          const store = db.createObjectStore('drugTranslations', { keyPath: 'id' });
          store.createIndex('by-drugId', 'drugId');
        }
        // v6.0 Safe Additive Migration — cached shared public library translations approved by Super Admin
        if (!db.objectStoreNames.contains('publicDrugTranslations')) {
          const store = db.createObjectStore('publicDrugTranslations', { keyPath: 'id' });
          store.createIndex('by-drugId', 'drugId');
        }
        // v7.0 Safe Additive Migration — multiple barcodes per drug
        if (!db.objectStoreNames.contains('drugBarcodes')) {
          const store = db.createObjectStore('drugBarcodes', { keyPath: 'id' });
          store.createIndex('by-drugId', 'drugId');
          store.createIndex('by-code', 'code');
          store.createIndex('by-updatedAt', 'updatedAt');
        }
        // v8.0 Safe Additive Migration — offline emergency POS sales, items, and audit trail
        if (!db.objectStoreNames.contains('emergencySales')) {
          const store = db.createObjectStore('emergencySales', { keyPath: 'id' });
          store.createIndex('by-saleDateLocal', 'saleDateLocal');
          store.createIndex('by-updatedAt', 'updatedAt');
          store.createIndex('by-receiptNumber', 'receiptNumber');
        }
        if (!db.objectStoreNames.contains('emergencySaleItems')) {
          const store = db.createObjectStore('emergencySaleItems', { keyPath: 'id' });
          store.createIndex('by-saleId', 'saleId');
          store.createIndex('by-barcode', 'barcode');
          store.createIndex('by-titanStatus', 'titanStatus');
          store.createIndex('by-saleDateLocal', 'saleDateLocal');
          store.createIndex('by-drugId', 'drugId');
        }
        if (!db.objectStoreNames.contains('emergencySaleAudits')) {
          const store = db.createObjectStore('emergencySaleAudits', { keyPath: 'id' });
          store.createIndex('by-saleId', 'saleId');
          store.createIndex('by-timestamp', 'timestamp');
        }
        // v9.0 Safe Additive Migration — quick barcode-only emergency coded items catalog
        if (!db.objectStoreNames.contains('emergencyCatalogItems')) {
          const store = db.createObjectStore('emergencyCatalogItems', { keyPath: 'id' });
          store.createIndex('by-barcode', 'barcode');
          store.createIndex('by-updatedAt', 'updatedAt');
          store.createIndex('by-addedDateLocal', 'addedDateLocal');
        }
        // v10.0 Safe Additive Migration — standalone General Pharmacology Educational Encyclopedia
        if (!db.objectStoreNames.contains('gpSections')) {
          const store = db.createObjectStore('gpSections', { keyPath: 'id' });
          store.createIndex('by-order', 'order');
          store.createIndex('by-updatedAt', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('gpTopics')) {
          const store = db.createObjectStore('gpTopics', { keyPath: 'id' });
          store.createIndex('by-sectionId', 'sectionId');
          store.createIndex('by-updatedAt', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('gpAttachments')) {
          const store = db.createObjectStore('gpAttachments', { keyPath: 'id' });
          store.createIndex('by-topicId', 'topicId');
          store.createIndex('by-createdAt', 'createdAt');
        }
        // v11.0 Safe Additive Migration — drug intake deduplication & conflict audit log
        if (!db.objectStoreNames.contains('drugIntakeConflicts')) {
          const store = db.createObjectStore('drugIntakeConflicts', { keyPath: 'id' });
          store.createIndex('by-createdAt', 'createdAt');
          store.createIndex('by-auditStatus', 'auditStatus');
          store.createIndex('by-matchedDrugId', 'matchedDrugId');
        }
      },
      blocked() {
        // Another open window holds an older DB connection; allow it to close and retry cleanly if needed
      },
      blocking(_currentVersion, _blockedVersion, event) {
        try {
          (event.target as IDBDatabase | null)?.close();
        } catch {
          // ignore
        }
        dbPromise = null;
      },
      terminated() {
        dbPromise = null;
      },
    });

    let openTimer: ReturnType<typeof setTimeout> | null = null;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      openTimer = setTimeout(() => {
        dbPromise = null;
        reject(new Error('استغرق فتح قاعدة البيانات المحلية وقتاً طويلاً. يرجى إغلاق التبويبات الأخرى وإعادة المحاولة.'));
      }, 9000);
    });

    dbPromise = Promise.race([openAttempt, timeoutPromise])
      .then((db) => {
        if (openTimer !== null) clearTimeout(openTimer);
        if (activeDbName !== targetDbName) {
          try {
            db.close();
          } catch {
            // ignore
          }
          return getDB();
        }
        activeDbInstance = db;
        return db;
      })
      .catch((err) => {
        if (openTimer !== null) clearTimeout(openTimer);
        if (activeDbName === targetDbName) {
          dbPromise = null;
          activeDbName = null;
          activeDbInstance = null;
        }
        throw err;
      });
  }
  return dbPromise;
}

export async function getDbOwnerUid(): Promise<string | null> {
  const db = await getDB();
  const meta = await db.get('syncMeta', DB_OWNER_UID_META_KEY);
  const val = meta?.value;
  return typeof val === 'string' && val.trim() ? val.trim() : null;
}

export async function setDbOwnerUid(uid: string): Promise<void> {
  const clean = (uid || '').trim();
  if (!clean) return;
  const db = await getDB();
  await db.put('syncMeta', {
    key: DB_OWNER_UID_META_KEY,
    value: clean,
    updatedAt: new Date().toISOString(),
  });
}

/**
 * Verifies that the currently open local DB belongs to the expected authenticated UID.
 * Never deletes or mutates data; returns mismatch info so callers can halt sync safely.
 */
export async function verifyActiveDbOwnership(expectedUid: string): Promise<{
  ok: boolean;
  reason?: 'scope_mismatch' | 'owner_mismatch';
  activeScope: string;
  recordedOwnerUid: string | null;
}> {
  const activeScope = getActiveStorageScope();
  if (!expectedUid || activeScope !== expectedUid) {
    return {
      ok: false,
      reason: 'scope_mismatch',
      activeScope,
      recordedOwnerUid: null,
    };
  }
  const recordedOwnerUid = await getDbOwnerUid();
  if (recordedOwnerUid && recordedOwnerUid !== expectedUid) {
    return {
      ok: false,
      reason: 'owner_mismatch',
      activeScope,
      recordedOwnerUid,
    };
  }
  return {
    ok: true,
    activeScope,
    recordedOwnerUid,
  };
}

/**
 * Opens the legacy un-scoped database WITHOUT creating or upgrading it if absent,
 * strictly for read-only inspection and explicit user-approved migration.
 */
export async function openLegacyDatabaseReadOnly(): Promise<IDBPDatabase<PharmacologyDBSchema> | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    if (typeof indexedDB.databases === 'function') {
      const list = await indexedDB.databases();
      const exists = list.some((info) => info?.name === BASE_MAIN_DB_NAME);
      if (!exists) return null;
    }
    const db = await openDB<PharmacologyDBSchema>(BASE_MAIN_DB_NAME, undefined);
    if (!db.objectStoreNames.contains('drugs') && !db.objectStoreNames.contains('categories')) {
      db.close();
      return null;
    }
    return db;
  } catch {
    return null;
  }
}

export function getMainDbSyncStoreNames(): Array<StoreNames<PharmacologyDBSchema>> {
  return [
    'categories',
    'drugs',
    'activeIngredients',
    'drugImages',
    'drugBarcodes',
    'alternatives',
    'favorites',
    'marketAvailability',
    'notes',
    'drugInteractions',
    'changeHistory',
    'recentlyViewed',
    'drugBatches',
    'medicalReferences',
    'interactionRules',
    'noteAttachments',
    'drugTranslations',
    'emergencySales',
    'emergencySaleItems',
    'emergencySaleAudits',
    'emergencyCatalogItems',
    'gpSections',
    'gpTopics',
    'gpAttachments',
    'drugIntakeConflicts',
  ];
}

const mutationSubscribers = new Set<() => void>();

export function subscribeLocalMutations(listener: () => void): () => void {
  mutationSubscribers.add(listener);
  return () => {
    mutationSubscribers.delete(listener);
  };
}

function notifyMutationSubscribers(): void {
  for (const listener of mutationSubscribers) {
    try {
      listener();
    } catch {
      // keep subscribers isolated
    }
  }
}

function makeEntityKey(entityType: SyncEntityType, entityId: string): string {
  return `${entityType}:${entityId}`;
}

async function queueSyncEntries(
  entries: Array<{
    entityType: SyncEntityType;
    entityId: string;
    action: SyncQueueAction;
    updatedAt: string;
    baseUpdatedAt?: string | null;
  }>,
  notify = true
): Promise<void> {
  if (entries.length === 0) return;
  if (!isPharmacySyncEnabled()) {
    // Keep existing syncQueue/syncTombstones rows untouched (no deletion),
    // stop enqueueing new background cloud sync operations, and preserve local listeners.
    if (notify) {
      notifyMutationSubscribers();
    }
    return;
  }
  const db = await getDB();

  for (const entry of entries) {
    const entityKey = makeEntityKey(entry.entityType, entry.entityId);
    const existingQueued = await db.getAllFromIndex('syncQueue', 'by-entityKey', entityKey);
    const preservedBase =
      existingQueued.length > 0 && existingQueued[0].baseUpdatedAt !== undefined
        ? existingQueued[0].baseUpdatedAt
        : entry.baseUpdatedAt ?? null;

    const tx = db.transaction(['syncQueue', 'syncTombstones'], 'readwrite');
    const queueStore = tx.objectStore('syncQueue');
    const tombStore = tx.objectStore('syncTombstones');

    for (const old of existingQueued) {
      await queueStore.delete(old.id);
    }

    await queueStore.put({
      id: entityKey,
      entityType: entry.entityType,
      entityId: entry.entityId,
      entityKey,
      action: entry.action,
      updatedAt: entry.updatedAt,
      baseUpdatedAt: preservedBase,
      attempts: 0,
    });

    if (entry.action === 'delete') {
      await tombStore.put({
        key: entityKey,
        entityType: entry.entityType,
        entityId: entry.entityId,
        deletedAt: entry.updatedAt,
      });
    } else {
      await tombStore.delete(entityKey);
    }

    await tx.done;
  }

  if (notify) {
    notifyMutationSubscribers();
  }
}

export interface SnapshotData {
  categories: Category[];
  drugs: DrugFull[];
  alternatives: AlternativeLink[];
  favorites: FavoriteRecord[];
  marketAvailability: MarketAvailabilityRecord[];
  notes: PharmacistNote[];
  noteAttachments: NoteAttachment[];
  batches: DrugBatch[];
  references: MedicalReference[];
  interactionRules: InteractionRule[];
  changeHistory: ChangeHistoryEntry[];
  recentlyViewed: RecentlyViewedRecord[];
  emergencySales: EmergencySale[];
  emergencySaleItems: EmergencySaleItem[];
  emergencySaleAudits: EmergencySaleAuditEntry[];
  emergencyCatalogItems: EmergencyCatalogItem[];
  gpSections: GpSection[];
  gpTopics: GpTopic[];
  gpAttachments: GpAttachment[];
}

export interface DeferredSnapshotDetails {
  noteAttachments: NoteAttachment[];
  changeHistory: ChangeHistoryEntry[];
  emergencySaleAudits: EmergencySaleAuditEntry[];
  gpAttachments: GpAttachment[];
}

function assembleDrugFullRecord(
  d: Drug,
  ingredients: ActiveIngredient[],
  images: DrugImage[],
  persistedBarcodesRaw: DrugBarcode[],
  interactions: DrugInteraction[],
  isFavorite: boolean,
  isMarketAvailable: boolean
): DrugFull {
  const persistedBarcodes = persistedBarcodesRaw.slice().sort((a, b) => {
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
    if (a.status !== b.status) {
      if (a.status === 'current') return -1;
      if (b.status === 'current') return 1;
    }
    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });

  const fallbackBarcodeList: DrugBarcode[] =
    persistedBarcodes.length > 0
      ? persistedBarcodes
      : d.barcode && d.barcode.trim()
        ? [
            {
              id: `legacy-primary-${d.id}`,
              drugId: d.id,
              code: d.barcode.trim(),
              symbology: inferBarcodeSymbology(d.barcode.trim()),
              description: 'الباركود الأساسي',
              status: 'current',
              isPrimary: true,
              createdAt: d.createdAt,
              updatedAt: d.updatedAt,
            },
          ]
        : [];

  const activePrimary =
    fallbackBarcodeList.find((b) => b.isPrimary) ||
    fallbackBarcodeList.find((b) => b.status === 'current') ||
    fallbackBarcodeList[0];

  return {
    ...d,
    barcode: d.barcode?.trim() || activePrimary?.code || '',
    brandName: capitalizeFirstLetter(d.brandName || ''),
    genericName: capitalizeFirstLetter(d.genericName || ''),
    ingredients: ingredients.map((ing) => ({
      ...ing,
      name: capitalizeFirstLetter(ing.name || ''),
    })),
    images: images.slice().sort((a, b) => a.order - b.order),
    interactions,
    barcodes: fallbackBarcodeList,
    isFavorite,
    isMarketAvailable,
  };
}

let inFlightFullSnapshotPromise: Promise<SnapshotData> | null = null;
let inFlightCoreSnapshotPromise: Promise<SnapshotData> | null = null;

async function readSnapshotInternal(includeDeferred: boolean): Promise<SnapshotData> {
  const db = await getDB();
  const [
    categories,
    drugs,
    ingredients,
    images,
    drugBarcodes,
    alternatives,
    favorites,
    marketAvailability,
    notes,
    interactions,
    batches,
    references,
    interactionRules,
    recentlyViewed,
    emergencySales,
    emergencySaleItems,
    emergencyCatalogItems,
    gpSections,
    gpTopics,
    noteAttachments,
    changeHistory,
    emergencySaleAudits,
    gpAttachments,
  ] = await Promise.all([
    db.getAll('categories'),
    db.getAll('drugs'),
    db.getAll('activeIngredients'),
    db.getAll('drugImages'),
    db.getAll('drugBarcodes'),
    db.getAll('alternatives'),
    db.getAll('favorites'),
    db.getAll('marketAvailability'),
    db.getAll('notes'),
    db.getAll('drugInteractions'),
    db.getAll('drugBatches'),
    db.getAll('medicalReferences'),
    db.getAll('interactionRules'),
    db.getAll('recentlyViewed'),
    db.getAll('emergencySales'),
    db.getAll('emergencySaleItems'),
    db.getAll('emergencyCatalogItems'),
    db.getAll('gpSections'),
    db.getAll('gpTopics'),
    includeDeferred ? db.getAll('noteAttachments') : Promise.resolve([] as NoteAttachment[]),
    includeDeferred ? db.getAll('changeHistory') : Promise.resolve([] as ChangeHistoryEntry[]),
    includeDeferred ? db.getAll('emergencySaleAudits') : Promise.resolve([] as EmergencySaleAuditEntry[]),
    includeDeferred ? db.getAll('gpAttachments') : Promise.resolve([] as GpAttachment[]),
  ]);

  const favSet = new Set(favorites.map((f) => f.drugId));
  const marketAvailableSet = new Set(marketAvailability.map((m) => m.drugId));
  const ingMap = new Map<string, ActiveIngredient[]>();
  for (const ing of ingredients) {
    const arr = ingMap.get(ing.drugId);
    if (arr) arr.push(ing);
    else ingMap.set(ing.drugId, [ing]);
  }

  const imgMap = new Map<string, DrugImage[]>();
  for (const img of images) {
    const arr = imgMap.get(img.drugId);
    if (arr) arr.push(img);
    else imgMap.set(img.drugId, [img]);
  }

  const barcodeMap = new Map<string, DrugBarcode[]>();
  for (const bc of drugBarcodes) {
    const arr = barcodeMap.get(bc.drugId);
    if (arr) arr.push(bc);
    else barcodeMap.set(bc.drugId, [bc]);
  }

  const interMap = new Map<string, DrugInteraction[]>();
  for (const inter of interactions) {
    const arr = interMap.get(inter.drugId);
    if (arr) arr.push(inter);
    else interMap.set(inter.drugId, [inter]);
  }

  const normalizedCategories: Category[] = categories
    .map((c) => ({
      ...c,
      order: Number.isFinite(Number(c.order)) ? Number(c.order) : 0,
      nameAr: capitalizeFirstLetter(c.nameAr || ''),
      nameEn: capitalizeFirstLetter(c.nameEn || ''),
    }))
    .sort(compareCategoriesByOrder);

  const drugsFull: DrugFull[] = drugs
    .map((d) =>
      assembleDrugFullRecord(
        d,
        ingMap.get(d.id) || [],
        imgMap.get(d.id) || [],
        barcodeMap.get(d.id) || [],
        interMap.get(d.id) || [],
        favSet.has(d.id),
        marketAvailableSet.has(d.id)
      )
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  notes.sort((a, b) => {
    const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
    if (pinDiff !== 0) return pinDiff;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
  batches.sort((a, b) => (a.expiryDate || '9999').localeCompare(b.expiryDate || '9999'));
  references.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  interactionRules.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  if (changeHistory.length > 1) {
    changeHistory.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }
  recentlyViewed.sort((a, b) => b.viewedAt.localeCompare(a.viewedAt));
  const activeEmergencySales = emergencySales
    .filter((s) => s.status !== 'deleted')
    .sort((a, b) => (b.saleTimestampLocal || b.createdAt).localeCompare(a.saleTimestampLocal || a.createdAt));
  const activeSaleIds = new Set(activeEmergencySales.map((s) => s.id));
  const activeEmergencySaleItems = emergencySaleItems
    .filter((item) => !item.deleted && activeSaleIds.has(item.saleId))
    .sort((a, b) => (b.saleTimestampLocal || b.createdAt).localeCompare(a.saleTimestampLocal || a.createdAt));
  if (emergencySaleAudits.length > 1) {
    emergencySaleAudits.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }
  const activeEmergencyCatalogItems = emergencyCatalogItems
    .filter((item) => !item.deleted)
    .sort((a, b) => (b.addedTimestampLocal || b.createdAt).localeCompare(a.addedTimestampLocal || a.createdAt));

  const sortedGpSections = [...gpSections].sort(
    (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || a.createdAt.localeCompare(b.createdAt)
  );
  const sortedGpTopics = [...gpTopics].sort(
    (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || a.createdAt.localeCompare(b.createdAt)
  );
  const sortedGpAttachments =
    gpAttachments.length > 1
      ? [...gpAttachments].sort(
          (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || a.createdAt.localeCompare(b.createdAt)
        )
      : gpAttachments;

  return {
    categories: normalizedCategories,
    drugs: drugsFull,
    alternatives,
    favorites,
    marketAvailability,
    notes,
    noteAttachments,
    batches,
    references,
    interactionRules,
    changeHistory,
    recentlyViewed,
    emergencySales: activeEmergencySales,
    emergencySaleItems: activeEmergencySaleItems,
    emergencySaleAudits,
    emergencyCatalogItems: activeEmergencyCatalogItems,
    gpSections: sortedGpSections,
    gpTopics: sortedGpTopics,
    gpAttachments: sortedGpAttachments,
  };
}

export async function loadCoreSnapshot(): Promise<SnapshotData> {
  if (inFlightCoreSnapshotPromise) return inFlightCoreSnapshotPromise;
  inFlightCoreSnapshotPromise = readSnapshotInternal(false).finally(() => {
    inFlightCoreSnapshotPromise = null;
  });
  return inFlightCoreSnapshotPromise;
}

export async function loadDeferredSnapshotDetails(): Promise<DeferredSnapshotDetails> {
  const db = await getDB();
  const [noteAttachments, changeHistory, emergencySaleAudits, gpAttachments] = await Promise.all([
    db.getAll('noteAttachments'),
    db.getAll('changeHistory'),
    db.getAll('emergencySaleAudits'),
    db.getAll('gpAttachments'),
  ]);
  changeHistory.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  emergencySaleAudits.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  gpAttachments.sort(
    (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || a.createdAt.localeCompare(b.createdAt)
  );
  return {
    noteAttachments,
    changeHistory,
    emergencySaleAudits,
    gpAttachments,
  };
}

export async function loadFullSnapshot(): Promise<SnapshotData> {
  if (inFlightFullSnapshotPromise) return inFlightFullSnapshotPromise;
  inFlightFullSnapshotPromise = readSnapshotInternal(true).finally(() => {
    inFlightFullSnapshotPromise = null;
  });
  return inFlightFullSnapshotPromise;
}

export async function getDrugImageBlobById(imageId: string): Promise<Blob | null> {
  if (!imageId) return null;
  const db = await getDB();
  const row = await db.get('drugImages', imageId);
  return row?.blob || null;
}

export async function loadSingleDrugById(drugId: string): Promise<{
  drug: DrugFull | null;
  alternatives: AlternativeLink[];
}> {
  const db = await getDB();
  const [
    rawDrug,
    ingredients,
    images,
    barcodes,
    interactions,
    favRecord,
    marketRecord,
    altsAsSource,
    altsAsTarget,
  ] = await Promise.all([
    db.get('drugs', drugId),
    db.getAllFromIndex('activeIngredients', 'by-drugId', drugId),
    db.getAllFromIndex('drugImages', 'by-drugId', drugId),
    db.getAllFromIndex('drugBarcodes', 'by-drugId', drugId),
    db.getAllFromIndex('drugInteractions', 'by-drugId', drugId),
    db.get('favorites', drugId),
    db.get('marketAvailability', drugId),
    db.getAllFromIndex('alternatives', 'by-drugId', drugId),
    db.getAllFromIndex('alternatives', 'by-alternativeDrugId', drugId),
  ]);

  const altMap = new Map<string, AlternativeLink>();
  for (const a of altsAsSource) altMap.set(a.id, a);
  for (const a of altsAsTarget) altMap.set(a.id, a);

  return {
    drug: rawDrug
      ? assembleDrugFullRecord(
          rawDrug,
          ingredients,
          images,
          barcodes,
          interactions,
          Boolean(favRecord),
          Boolean(marketRecord)
        )
      : null,
    alternatives: Array.from(altMap.values()),
  };
}

// ---------- CATEGORIES ----------

export async function saveCategory(input: {
  id?: string;
  nameAr: string;
  nameEn?: string;
  description?: string;
  icon?: string;
  parentId: string | null;
}): Promise<Category> {
  const db = await getDB();
  const now = new Date().toISOString();
  const existing = input.id ? await db.get('categories', input.id) : undefined;
  const allCats = await db.getAll('categories');
  const nextSiblingOrder =
    allCats
      .filter((c) => (c.parentId || null) === (input.parentId || null))
      .reduce((max, c) => Math.max(max, Number.isFinite(Number(c.order)) ? Number(c.order) : -1), -1) + 1;

  const category: Category = {
    id: existing?.id || input.id || generateId(),
    nameAr: capitalizeFirstLetter(input.nameAr.trim()),
    nameEn: capitalizeFirstLetter((input.nameEn || '').trim()),
    description: (input.description || '').trim(),
    icon: input.icon || existing?.icon || 'folder',
    parentId: input.parentId,
    order: existing ? existing.order : nextSiblingOrder,
    ...(existing?.linkGroupId ? { linkGroupId: existing.linkGroupId } : {}),
    ...(existing?.medicalInfo ? { medicalInfo: existing.medicalInfo } : {}),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  await db.put('categories', category);

  const historyEntry: ChangeHistoryEntry = {
    id: generateId(),
    entityType: 'category',
    entityId: category.id,
    entityName: category.nameAr || category.nameEn || 'تصنيف',
    action: existing ? 'update' : 'create',
    summary: existing
      ? `تم تعديل التصنيف: ${category.nameAr}`
      : `تمت إضافة تصنيف جديد: ${category.nameAr}`,
    timestamp: now,
  };
  await db.put('changeHistory', historyEntry);

  await queueSyncEntries([
    {
      entityType: 'categories',
      entityId: category.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: existing?.updatedAt || null,
    },
    {
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    },
  ]);

  if (!isUndoSuspended() && existing) {
    const prevSnapshot = { ...existing };
    const nextSnapshot = { ...category };
    const catLabel = existing.nameAr || existing.nameEn || 'التصنيف';
    pushDbUndoEntry({
      label: `تعديل التصنيف "${catLabel}"`,
      undo: async () => {
        const d = await getDB();
        const ts = new Date().toISOString();
        await d.put('categories', prevSnapshot);
        await queueRestoredSyncEntries([
          {
            entityType: 'categories',
            entityId: prevSnapshot.id,
            action: 'upsert',
            updatedAt: ts,
            baseUpdatedAt: nextSnapshot.updatedAt,
          },
        ]);
      },
      redo: async () => {
        const d = await getDB();
        const ts = new Date().toISOString();
        await d.put('categories', nextSnapshot);
        await queueRestoredSyncEntries([
          {
            entityType: 'categories',
            entityId: nextSnapshot.id,
            action: 'upsert',
            updatedAt: ts,
            baseUpdatedAt: prevSnapshot.updatedAt,
          },
        ]);
      },
    });
  }

  return category;
}

/**
 * Updates ONE independent medical information section (symptoms, causes, diagnosis,
 * treatment, or investigations) on a single category record without affecting any other
 * section, category, or drug. Persists offline in IndexedDB, records history, queues cloud
 * sync, and supports undo/redo.
 */
export async function saveCategoryMedicalInfoSection(
  categoryId: string,
  sectionKey: CategoryMedicalInfoSectionKey,
  payload: { content: string; references?: string }
): Promise<Category> {
  const {
    applyMedicalInfoSectionUpdate,
    getMedicalInfoSectionMeta,
  } = await import('../utils/categoryMedicalInfo');

  const db = await getDB();
  const existing = await db.get('categories', categoryId);
  if (!existing) {
    throw new Error('التصنيف غير موجود.');
  }

  const now = new Date().toISOString();
  const nextMedicalInfo = applyMedicalInfoSectionUpdate(
    existing.medicalInfo,
    sectionKey,
    payload.content,
    payload.references || '',
    now
  );

  const updated: Category = {
    ...existing,
    updatedAt: now,
  };
  if (nextMedicalInfo) {
    updated.medicalInfo = nextMedicalInfo;
  } else {
    delete updated.medicalInfo;
  }

  await db.put('categories', updated);

  const sectionMeta = getMedicalInfoSectionMeta(sectionKey);
  const catLabel = existing.nameAr || existing.nameEn || 'التصنيف';
  const hadSection = Boolean(nextMedicalInfo?.[sectionKey]);
  const historyEntry: ChangeHistoryEntry = {
    id: generateId(),
    entityType: 'category',
    entityId: updated.id,
    entityName: catLabel,
    action: 'update',
    summary: hadSection
      ? `تم تحديث قسم «${sectionMeta.labelAr}» في المعلومات الطبية للتصنيف «${catLabel}».`
      : `تم مسح قسم «${sectionMeta.labelAr}» من المعلومات الطبية للتصنيف «${catLabel}».`,
    timestamp: now,
  };
  await db.put('changeHistory', historyEntry);

  await queueSyncEntries([
    {
      entityType: 'categories',
      entityId: updated.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: existing.updatedAt || null,
    },
    {
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    },
  ]);

  if (!isUndoSuspended()) {
    const prevSnapshot: Category = { ...existing };
    const nextSnapshot: Category = { ...updated };
    pushDbUndoEntry({
      label: `تحديث «${sectionMeta.labelAr}» للتصنيف "${catLabel}"`,
      undo: async () => {
        const d = await getDB();
        const ts = new Date().toISOString();
        await d.put('categories', prevSnapshot);
        await queueRestoredSyncEntries([
          {
            entityType: 'categories',
            entityId: prevSnapshot.id,
            action: 'upsert',
            updatedAt: ts,
            baseUpdatedAt: nextSnapshot.updatedAt,
          },
        ]);
      },
      redo: async () => {
        const d = await getDB();
        const ts = new Date().toISOString();
        await d.put('categories', nextSnapshot);
        await queueRestoredSyncEntries([
          {
            entityType: 'categories',
            entityId: nextSnapshot.id,
            action: 'upsert',
            updatedAt: ts,
            baseUpdatedAt: prevSnapshot.updatedAt,
          },
        ]);
      },
    });
  }

  return updated;
}

export function getDescendantCategoryIds(categoryId: string, allCategories: Category[]): Set<string> {
  const result = new Set<string>();
  const queue = [categoryId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const cat of allCategories) {
      if (cat.parentId === current && !result.has(cat.id)) {
        result.add(cat.id);
        queue.push(cat.id);
      }
    }
  }
  return result;
}

export async function moveCategory(categoryId: string, newParentId: string | null): Promise<void> {
  const db = await getDB();
  const allCategories = await db.getAll('categories');
  const target = allCategories.find((c) => c.id === categoryId);
  if (!target) throw new Error('التصنيف غير موجود');

  if (newParentId === categoryId) {
    throw new Error('لا يمكن نقل التصنيف داخل نفسه');
  }
  if (newParentId) {
    const descendants = getDescendantCategoryIds(categoryId, allCategories);
    if (descendants.has(newParentId)) {
      throw new Error('لا يمكن نقل التصنيف داخل أحد تصنيفاته الفرعية');
    }
  }

  const prevParentId = target.parentId;
  const prevUpdatedAt = target.updatedAt;
  const now = new Date().toISOString();
  target.parentId = newParentId;
  target.updatedAt = now;
  await db.put('categories', target);

  const newParent = newParentId ? allCategories.find((c) => c.id === newParentId) : null;
  const historyEntry: ChangeHistoryEntry = {
    id: generateId(),
    entityType: 'category',
    entityId: target.id,
    entityName: target.nameAr,
    action: 'update',
    summary: newParent
      ? `تم نقل التصنيف "${target.nameAr}" إلى "${newParent.nameAr}"`
      : `تم نقل التصنيف "${target.nameAr}" إلى المستوى الرئيسي`,
    timestamp: now,
  };
  await db.put('changeHistory', historyEntry);

  await queueSyncEntries([
    {
      entityType: 'categories',
      entityId: target.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: prevUpdatedAt,
    },
    {
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    },
  ]);

  if (!isUndoSuspended()) {
    const movedCatId = target.id;
    const catLabel = target.nameAr || target.nameEn || 'التصنيف';
    pushDbUndoEntry({
      label: `نقل التصنيف "${catLabel}"`,
      undo: async () => {
        await moveCategory(movedCatId, prevParentId);
      },
      redo: async () => {
        await moveCategory(movedCatId, newParentId);
      },
    });
  }
}

async function applyDrugCategorySnapshotBatch(
  entries: Array<{
    drugId: string;
    categoryId: string | null;
    linkedCategoryIds: string[];
  }>
): Promise<void> {
  if (entries.length === 0) return;
  const db = await getDB();
  const now = new Date().toISOString();
  const syncBatch: Array<{
    entityType: 'drugs';
    entityId: string;
    action: 'upsert';
    updatedAt: string;
    baseUpdatedAt: string | null;
  }> = [];

  const tx = db.transaction('drugs', 'readwrite');
  const store = tx.objectStore('drugs');
  for (const entry of entries) {
    const current = await store.get(entry.drugId);
    if (!current) continue;
    const baseUpdatedAt = current.updatedAt || null;
    const nextLinked = normalizeLinkedCategoryIds(entry.categoryId, entry.linkedCategoryIds);
    const updated: Drug = {
      ...current,
      categoryId: entry.categoryId,
      updatedAt: now,
    };
    if (nextLinked.length > 0) {
      updated.linkedCategoryIds = nextLinked;
    } else {
      delete updated.linkedCategoryIds;
    }
    await store.put(updated);
    syncBatch.push({
      entityType: 'drugs',
      entityId: current.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt,
    });
  }
  await tx.done;

  if (syncBatch.length > 0) {
    await queueSyncEntries(syncBatch);
  }
}

/**
 * Option 1: Move Category Only (نقل التصنيف فقط).
 * Moves `categoryId` (and its subcategory structure intact) to `newParentId`
 * while keeping all drugs attached to `categoryId` / its descendants at the
 * original parent location (or unassigned if it was a root category with no other link).
 * Strictly preserves every drug's links outside the moved subtree, images, attachments, and barcodes.
 */
export async function moveCategoryOnly(
  categoryId: string,
  newParentId: string | null
): Promise<{
  movedCategoryId: string;
  originalParentId: string | null;
  newParentId: string | null;
  retainedDrugsCount: number;
}> {
  return withDrugSaveMutex(async () => {
    const db = await getDB();
    const [allCategories, allDrugs] = await Promise.all([
      db.getAll('categories'),
      db.getAll('drugs'),
    ]);

    const plan = planMoveCategoryOnly(categoryId, newParentId, allCategories, allDrugs);
    if (!plan.valid) {
      throw new Error(plan.error || 'تعذر نقل التصنيف فقط.');
    }

    const target = allCategories.find((c) => c.id === plan.sourceCategoryId)!;
    const prevParentId = target.parentId;
    const prevUpdatedAt = target.updatedAt;
    const now = new Date().toISOString();

    const updatedCategory: Category = {
      ...target,
      parentId: plan.targetParentId,
      updatedAt: now,
    };

    const syncBatch: Array<{
      entityType: 'categories' | 'drugs' | 'changeHistory';
      entityId: string;
      action: 'upsert';
      updatedAt: string;
      baseUpdatedAt: string | null;
    }> = [];

    const tx = db.transaction(['categories', 'drugs', 'changeHistory'], 'readwrite');
    await tx.objectStore('categories').put(updatedCategory);
    syncBatch.push({
      entityType: 'categories',
      entityId: updatedCategory.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: prevUpdatedAt || null,
    });

    const drugsStore = tx.objectStore('drugs');
    const prevSnapshots: Array<{
      drugId: string;
      categoryId: string | null;
      linkedCategoryIds: string[];
    }> = [];
    const nextSnapshots: Array<{
      drugId: string;
      categoryId: string | null;
      linkedCategoryIds: string[];
    }> = [];

    for (const upd of plan.drugUpdates) {
      const existing = await drugsStore.get(upd.drugId);
      if (!existing) continue;
      const baseUpdatedAt = existing.updatedAt || null;
      const updatedDrug: Drug = {
        ...existing,
        categoryId: upd.nextCategoryId,
        updatedAt: now,
      };
      if (upd.nextLinkedCategoryIds.length > 0) {
        updatedDrug.linkedCategoryIds = upd.nextLinkedCategoryIds;
      } else {
        delete updatedDrug.linkedCategoryIds;
      }
      await drugsStore.put(updatedDrug);

      prevSnapshots.push({
        drugId: upd.drugId,
        categoryId: upd.prevCategoryId,
        linkedCategoryIds: upd.prevLinkedCategoryIds,
      });
      nextSnapshots.push({
        drugId: upd.drugId,
        categoryId: upd.nextCategoryId,
        linkedCategoryIds: upd.nextLinkedCategoryIds,
      });

      syncBatch.push({
        entityType: 'drugs',
        entityId: existing.id,
        action: 'upsert',
        updatedAt: now,
        baseUpdatedAt,
      });
    }

    const newParent = plan.targetParentId
      ? allCategories.find((c) => c.id === plan.targetParentId)
      : null;
    const oldParent = plan.originalParentId
      ? allCategories.find((c) => c.id === plan.originalParentId)
      : null;
    const catLabel = target.nameAr || target.nameEn || 'التصنيف';
    const destLabel = newParent ? `«${newParent.nameAr || newParent.nameEn}»` : 'المستوى الرئيسي';
    const retainedSummary =
      plan.drugUpdates.length > 0
        ? oldParent
          ? ` مع بقاء ${plan.drugUpdates.length} دواء في مكانها الأصلي ضمن «${oldParent.nameAr || oldParent.nameEn}»`
          : ` مع بقاء ${plan.drugUpdates.length} دواء محفوظة دون نقل (غير مصنفة أو مرتبطة بتصنيفاتها الأخرى)`
        : '';

    const historyEntry: ChangeHistoryEntry = {
      id: generateId(),
      entityType: 'category',
      entityId: updatedCategory.id,
      entityName: catLabel,
      action: 'update',
      summary: `تم نقل بنية التصنيف «${catLabel}» فقط إلى ${destLabel}${retainedSummary}.`,
      timestamp: now,
    };
    await tx.objectStore('changeHistory').put(historyEntry);
    syncBatch.push({
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    });

    await tx.done;
    await queueSyncEntries(syncBatch);

    if (!isUndoSuspended()) {
      const movedCatId = updatedCategory.id;
      const targetParentAfter = plan.targetParentId;
      pushDbUndoEntry({
        label: `نقل التصنيف "${catLabel}" فقط`,
        undo: async () => {
          await withUndoSuspended(async () => {
            await moveCategory(movedCatId, prevParentId);
            await applyDrugCategorySnapshotBatch(prevSnapshots);
          });
        },
        redo: async () => {
          await withUndoSuspended(async () => {
            await moveCategory(movedCatId, targetParentAfter);
            await applyDrugCategorySnapshotBatch(nextSnapshots);
          });
        },
      });
    }

    return {
      movedCategoryId: updatedCategory.id,
      originalParentId: plan.originalParentId,
      newParentId: plan.targetParentId,
      retainedDrugsCount: plan.drugUpdates.length,
    };
  });
}

/**
 * Option 3: Move Selected Drugs Only (نقل الأدوية فقط).
 * Atomically removes ONLY `sourceCategoryId` from each explicitly selected drug
 * and adds `targetCategoryId`, preserving all other category links, images, attachments, and barcodes.
 * Drugs already in `targetCategoryId` are safely skipped without duplication or silent unlinking.
 */
export async function moveDrugsBetweenCategories(
  sourceCategoryId: string,
  targetCategoryId: string,
  selectedDrugIds: string[],
  options?: { includeSubcategories?: boolean }
): Promise<{
  movedCount: number;
  skippedAlreadyInTargetCount: number;
  movedDrugIds: string[];
  skippedDrugIds: string[];
}> {
  return withDrugSaveMutex(async () => {
    const db = await getDB();
    const [allCategories, allDrugs] = await Promise.all([
      db.getAll('categories'),
      db.getAll('drugs'),
    ]);

    const plan = planMoveDrugsOnly(
      sourceCategoryId,
      targetCategoryId,
      selectedDrugIds,
      allCategories,
      allDrugs,
      options
    );
    if (!plan.valid) {
      throw new Error(plan.error || 'تعذر نقل الأدوية المحددة.');
    }

    if (plan.drugUpdates.length === 0) {
      return {
        movedCount: 0,
        skippedAlreadyInTargetCount: plan.alreadyInTargetDrugIds.length,
        movedDrugIds: [],
        skippedDrugIds: plan.alreadyInTargetDrugIds,
      };
    }

    const now = new Date().toISOString();
    const sourceCat = allCategories.find((c) => c.id === plan.sourceCategoryId);
    const targetCat = allCategories.find((c) => c.id === plan.targetCategoryId);
    const sourceLabel = (sourceCat?.nameAr || sourceCat?.nameEn || plan.sourceCategoryId).trim();
    const targetLabel = (targetCat?.nameAr || targetCat?.nameEn || plan.targetCategoryId).trim();

    const syncBatch: Array<{
      entityType: 'drugs' | 'changeHistory';
      entityId: string;
      action: 'upsert';
      updatedAt: string;
      baseUpdatedAt: string | null;
    }> = [];

    const prevSnapshots: Array<{
      drugId: string;
      categoryId: string | null;
      linkedCategoryIds: string[];
    }> = [];
    const nextSnapshots: Array<{
      drugId: string;
      categoryId: string | null;
      linkedCategoryIds: string[];
    }> = [];

    const tx = db.transaction(['drugs', 'changeHistory'], 'readwrite');
    const drugsStore = tx.objectStore('drugs');
    const historyStore = tx.objectStore('changeHistory');

    const movedDrugIds: string[] = [];

    for (const upd of plan.drugUpdates) {
      const existing = await drugsStore.get(upd.drugId);
      if (!existing) continue;
      const baseUpdatedAt = existing.updatedAt || null;
      const updatedDrug: Drug = {
        ...existing,
        categoryId: upd.nextCategoryId,
        updatedAt: now,
      };
      if (upd.nextLinkedCategoryIds.length > 0) {
        updatedDrug.linkedCategoryIds = upd.nextLinkedCategoryIds;
      } else {
        delete updatedDrug.linkedCategoryIds;
      }
      await drugsStore.put(updatedDrug);

      prevSnapshots.push({
        drugId: upd.drugId,
        categoryId: upd.prevCategoryId,
        linkedCategoryIds: upd.prevLinkedCategoryIds,
      });
      nextSnapshots.push({
        drugId: upd.drugId,
        categoryId: upd.nextCategoryId,
        linkedCategoryIds: upd.nextLinkedCategoryIds,
      });

      const historyEntry: ChangeHistoryEntry = {
        id: generateId(),
        entityType: 'drug',
        entityId: existing.id,
        entityName: upd.drugLabel,
        action: 'update',
        summary: `تم نقل الدواء «${upd.drugLabel}» من «${sourceLabel}» إلى «${targetLabel}» مع الحفاظ على بياناته وصوره وروابطه الأخرى.`,
        timestamp: now,
      };
      await historyStore.put(historyEntry);

      syncBatch.push(
        {
          entityType: 'drugs',
          entityId: existing.id,
          action: 'upsert',
          updatedAt: now,
          baseUpdatedAt,
        },
        {
          entityType: 'changeHistory',
          entityId: historyEntry.id,
          action: 'upsert',
          updatedAt: now,
          baseUpdatedAt: null,
        }
      );
      movedDrugIds.push(existing.id);
    }

    await tx.done;
    await queueSyncEntries(syncBatch);

    if (!isUndoSuspended() && prevSnapshots.length > 0) {
      pushDbUndoEntry({
        label: `نقل ${movedDrugIds.length} دواء إلى "${targetLabel}"`,
        undo: async () => {
          await applyDrugCategorySnapshotBatch(prevSnapshots);
        },
        redo: async () => {
          await applyDrugCategorySnapshotBatch(nextSnapshots);
        },
      });
    }

    return {
      movedCount: movedDrugIds.length,
      skippedAlreadyInTargetCount: plan.alreadyInTargetDrugIds.length,
      movedDrugIds,
      skippedDrugIds: plan.alreadyInTargetDrugIds,
    };
  });
}

export async function reorderCategorySibling(
  categoryId: string,
  direction: 'up' | 'down'
): Promise<boolean> {
  const db = await getDB();
  const allCategories = await db.getAll('categories');
  const target = allCategories.find((c) => c.id === categoryId);
  if (!target) return false;

  const targetParentId = target.parentId || null;
  const siblings = allCategories
    .filter((c) => (c.parentId || null) === targetParentId)
    .sort((a, b) =>
      compareCategoriesByOrder(
        {
          ...a,
          nameAr: capitalizeFirstLetter(a.nameAr || ''),
        },
        {
          ...b,
          nameAr: capitalizeFirstLetter(b.nameAr || ''),
        }
      )
    );

  const currentIndex = siblings.findIndex((c) => c.id === categoryId);
  if (currentIndex === -1) return false;

  const swapIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
  if (swapIndex < 0 || swapIndex >= siblings.length) return false;

  const reordered = [...siblings];
  const [movedItem] = reordered.splice(currentIndex, 1);
  reordered.splice(swapIndex, 0, movedItem);

  const now = new Date().toISOString();
  const previousSnapshots: Array<{ id: string; order: number; updatedAt: string }> = [];
  const nextSnapshots: Array<{ id: string; order: number; updatedAt: string }> = [];
  const updatedRecords: Category[] = [];

  reordered.forEach((cat, idx) => {
    const prevOrder = Number.isFinite(Number(cat.order)) ? Number(cat.order) : -1;
    if (prevOrder !== idx) {
      previousSnapshots.push({
        id: cat.id,
        order: prevOrder >= 0 ? prevOrder : idx,
        updatedAt: cat.updatedAt,
      });
      nextSnapshots.push({
        id: cat.id,
        order: idx,
        updatedAt: now,
      });
      updatedRecords.push({
        ...cat,
        order: idx,
        updatedAt: now,
      });
    }
  });

  if (updatedRecords.length === 0) return false;

  const tx = db.transaction('categories', 'readwrite');
  const store = tx.objectStore('categories');
  for (const rec of updatedRecords) {
    await store.put(rec);
  }
  await tx.done;

  await queueSyncEntries(
    updatedRecords.map((rec, i) => ({
      entityType: 'categories' as const,
      entityId: rec.id,
      action: 'upsert' as const,
      updatedAt: now,
      baseUpdatedAt: previousSnapshots[i]?.updatedAt || null,
    }))
  );

  if (!isUndoSuspended()) {
    const label = target.nameAr || target.nameEn || 'التصنيف';
    const applyOrderSnapshots = async (
      items: Array<{ id: string; order: number; updatedAt: string }>
    ) => {
      const d = await getDB();
      const ts = new Date().toISOString();
      const syncBatch: Array<{
        entityType: 'categories';
        entityId: string;
        action: 'upsert';
        updatedAt: string;
        baseUpdatedAt: string | null;
      }> = [];
      const restoreTx = d.transaction('categories', 'readwrite');
      const restoreStore = restoreTx.objectStore('categories');
      for (const item of items) {
        const current = await restoreStore.get(item.id);
        if (!current) continue;
        const baseUpdatedAt = current.updatedAt || null;
        await restoreStore.put({
          ...current,
          order: item.order,
          updatedAt: ts,
        });
        syncBatch.push({
          entityType: 'categories',
          entityId: current.id,
          action: 'upsert',
          updatedAt: ts,
          baseUpdatedAt,
        });
      }
      await restoreTx.done;
      if (syncBatch.length > 0) {
        await queueSyncEntries(syncBatch);
      }
    };

    pushDbUndoEntry({
      label: `تغيير ترتيب "${label}"`,
      undo: async () => {
        await applyOrderSnapshots(previousSnapshots);
      },
      redo: async () => {
        await applyOrderSnapshots(nextSnapshots);
      },
    });
  }

  return true;
}

export type DeleteCategoryStrategy =
  | { mode: 'move-to-parent' }
  | { mode: 'move-to-category'; targetCategoryId: string | null }
  | { mode: 'delete-all' };

export async function deleteCategorySafely(
  categoryId: string,
  strategy: DeleteCategoryStrategy
): Promise<void> {
  const db = await getDB();
  const allCategories = await db.getAll('categories');
  const category = allCategories.find((c) => c.id === categoryId);
  if (!category) return;

  const now = new Date().toISOString();
  const descendants = getDescendantCategoryIds(categoryId, allCategories);
  const affectedCategoryIds = new Set<string>([categoryId, ...descendants]);

  if (strategy.mode === 'delete-all') {
    const affectedCatsSnapshot = allCategories
      .filter((c) => affectedCategoryIds.has(c.id))
      .map((c) => ({ ...c }));
    const allDrugs = await db.getAll('drugs');
    // Only permanently delete drugs whose ALL categories live inside affectedCategoryIds.
    // Drugs that are ALSO linked to categories outside affectedCategoryIds simply have the
    // deleted category links stripped so they survive intact in their remaining categories!
    const drugsToDelete: Drug[] = [];
    const drugsToStripLinks: Array<{ before: Drug; after: Drug }> = [];
    for (const d of allDrugs) {
      const directCatIds = getAllDrugCategoryIds(d);
      const effectiveCatIds = getEffectiveDrugCategoryIds(d, allCategories);
      if (effectiveCatIds.length === 0) continue;
      const inAffectedDirect = directCatIds.filter((cid) => affectedCategoryIds.has(cid));
      const inAffectedEffective = effectiveCatIds.filter((cid) => affectedCategoryIds.has(cid));
      if (inAffectedEffective.length === 0) continue;
      const outsideAffected = effectiveCatIds.filter((cid) => !affectedCategoryIds.has(cid));
      if (outsideAffected.length === 0) {
        drugsToDelete.push(d);
      } else if (inAffectedDirect.length > 0) {
        const nextPrimary = outsideAffected[0];
        const nextLinked = normalizeLinkedCategoryIds(nextPrimary, outsideAffected.slice(1));
        drugsToStripLinks.push({
          before: { ...d },
          after: {
            ...d,
            categoryId: nextPrimary,
            linkedCategoryIds: nextLinked.length > 0 ? nextLinked : undefined,
            updatedAt: now,
          },
        });
      }
    }
    const drugSnapshots: FullDrugRestoreSnapshot[] = [];
    if (!isUndoSuspended()) {
      for (const d of drugsToDelete) {
        const snap = await captureFullDrugSnapshot(db, d.id);
        if (snap) drugSnapshots.push(snap);
      }
    }

    await withUndoSuspended(async () => {
      for (const d of drugsToDelete) {
        await deleteDrug(d.id, false);
      }
    });
    if (drugsToStripLinks.length > 0) {
      const stripTx = db.transaction('drugs', 'readwrite');
      for (const item of drugsToStripLinks) {
        await stripTx.store.put(item.after);
      }
      await stripTx.done;
      await queueSyncEntries(
        drugsToStripLinks.map((item) => ({
          entityType: 'drugs' as const,
          entityId: item.after.id,
          action: 'upsert' as const,
          updatedAt: now,
          baseUpdatedAt: item.before.updatedAt,
        }))
      );
    }
    const singletonClears: Array<{ before: Category; after: Category }> = [];
    const remainingByGroup = new Map<string, Category[]>();
    for (const c of allCategories) {
      if (affectedCategoryIds.has(c.id)) continue;
      const gid = (c.linkGroupId || '').trim();
      if (!gid) continue;
      const list = remainingByGroup.get(gid) || [];
      list.push(c);
      remainingByGroup.set(gid, list);
    }
    for (const members of remainingByGroup.values()) {
      if (members.length === 1) {
        const cleaned: Category = { ...members[0], updatedAt: now };
        delete cleaned.linkGroupId;
        singletonClears.push({ before: { ...members[0] }, after: cleaned });
      }
    }

    const tx = db.transaction('categories', 'readwrite');
    for (const cid of affectedCategoryIds) {
      await tx.store.delete(cid);
    }
    for (const s of singletonClears) {
      await tx.store.put(s.after);
    }
    await tx.done;

    const historyEntry: ChangeHistoryEntry = {
      id: generateId(),
      entityType: 'category',
      entityId: categoryId,
      entityName: category.nameAr,
      action: 'delete',
      summary: `تم حذف التصنيف "${category.nameAr}" مع ${descendants.size} تصنيف فرعي و ${drugsToDelete.length} دواء`,
      timestamp: now,
    };
    await db.put('changeHistory', historyEntry);

    await queueSyncEntries([
      ...Array.from(affectedCategoryIds).map((cid) => ({
        entityType: 'categories' as const,
        entityId: cid,
        action: 'delete' as const,
        updatedAt: now,
      })),
      ...singletonClears.map((s) => ({
        entityType: 'categories' as const,
        entityId: s.after.id,
        action: 'upsert' as const,
        updatedAt: now,
        baseUpdatedAt: s.before.updatedAt,
      })),
      {
        entityType: 'changeHistory',
        entityId: historyEntry.id,
        action: 'upsert',
        updatedAt: now,
        baseUpdatedAt: null,
      },
    ]);

    if (!isUndoSuspended()) {
      pushDbUndoEntry({
        label: `حذف التصنيف "${category.nameAr || category.nameEn}" (${drugsToDelete.length} دواء)`,
        undo: async () => {
          const d = await getDB();
          const ts = new Date().toISOString();
          const catRestoreTx = d.transaction('categories', 'readwrite');
          for (const catItem of affectedCatsSnapshot) {
            await catRestoreTx.store.put(catItem);
          }
          await catRestoreTx.done;
          await queueRestoredSyncEntries(
            affectedCatsSnapshot.map((catItem) => ({
              entityType: 'categories' as const,
              entityId: catItem.id,
              action: 'upsert' as const,
              updatedAt: ts,
              baseUpdatedAt: null,
            }))
          );
          for (const snap of drugSnapshots) {
            await restoreFullDrugSnapshot(snap);
          }
        },
        redo: async () => {
          await deleteCategorySafely(categoryId, strategy);
        },
      });
    }
    return;
  }

  const targetCatId =
    strategy.mode === 'move-to-parent' ? category.parentId : strategy.targetCategoryId;

  const deletedCategorySnapshot = { ...category };
  const deletedGroupId = (category.linkGroupId || '').trim();
  const singletonAfterMove: Category[] = [];
  if (deletedGroupId) {
    const othersInGroup = allCategories.filter(
      (c) => c.id !== categoryId && (c.linkGroupId || '').trim() === deletedGroupId
    );
    if (othersInGroup.length === 1) {
      const cleaned: Category = { ...othersInGroup[0], updatedAt: now };
      delete cleaned.linkGroupId;
      singletonAfterMove.push(cleaned);
    }
  }
  // Move direct child categories to targetCatId
  const directChildren = allCategories.filter((c) => c.parentId === categoryId);
  const directChildrenBefore = directChildren.map((c) => ({ ...c }));
  const catTx = db.transaction('categories', 'readwrite');
  for (const child of directChildren) {
    await catTx.store.put({
      ...child,
      parentId: targetCatId,
      updatedAt: now,
    });
  }
  for (const single of singletonAfterMove) {
    await catTx.store.put(single);
  }
  await catTx.store.delete(categoryId);
  await catTx.done;

  // Move drugs referencing categoryId (primary OR linkedCategoryIds) safely
  const allDrugsForMove = await db.getAll('drugs');
  const drugsInCat = allDrugsForMove.filter(
    (d) =>
      d.categoryId === categoryId ||
      (Array.isArray(d.linkedCategoryIds) && d.linkedCategoryIds.includes(categoryId))
  );
  const drugsInCatBefore = drugsInCat.map((d) => ({ ...d }));
  if (drugsInCat.length > 0) {
    const drugTx = db.transaction('drugs', 'readwrite');
    for (const d of drugsInCat) {
      const remainingLinked = (d.linkedCategoryIds || []).filter((cid) => cid !== categoryId);
      let nextPrimary: string | null = d.categoryId;
      let nextLinkedPool: string[] = remainingLinked;
      if (d.categoryId === categoryId) {
        if (targetCatId) {
          nextPrimary = targetCatId;
        } else if (remainingLinked.length > 0) {
          nextPrimary = remainingLinked[0];
          nextLinkedPool = remainingLinked.slice(1);
        } else {
          nextPrimary = null;
        }
      } else if (targetCatId) {
        nextLinkedPool = [...remainingLinked, targetCatId];
      }
      const normalizedNextLinked = normalizeLinkedCategoryIds(nextPrimary, nextLinkedPool);
      const updatedRecord: Drug = {
        ...d,
        categoryId: nextPrimary,
        updatedAt: now,
      };
      if (normalizedNextLinked.length > 0) {
        updatedRecord.linkedCategoryIds = normalizedNextLinked;
      } else {
        delete updatedRecord.linkedCategoryIds;
      }
      await drugTx.store.put(updatedRecord);
    }
    await drugTx.done;
  }

  const historyEntry: ChangeHistoryEntry = {
    id: generateId(),
    entityType: 'category',
    entityId: categoryId,
    entityName: category.nameAr,
    action: 'delete',
    summary: `تم حذف التصنيف "${category.nameAr}" مع نقل الأدوية (${drugsInCat.length}) والتصنيفات الفرعية بأمان`,
    timestamp: now,
  };
  await db.put('changeHistory', historyEntry);

  await queueSyncEntries([
    {
      entityType: 'categories',
      entityId: categoryId,
      action: 'delete',
      updatedAt: now,
    },
    ...directChildren.map((child) => ({
      entityType: 'categories' as const,
      entityId: child.id,
      action: 'upsert' as const,
      updatedAt: now,
      baseUpdatedAt: child.updatedAt,
    })),
    ...singletonAfterMove.map((single) => ({
      entityType: 'categories' as const,
      entityId: single.id,
      action: 'upsert' as const,
      updatedAt: now,
    })),
    ...drugsInCat.map((d) => ({
      entityType: 'drugs' as const,
      entityId: d.id,
      action: 'upsert' as const,
      updatedAt: now,
      baseUpdatedAt: d.updatedAt,
    })),
    {
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    },
  ]);

  if (!isUndoSuspended()) {
    pushDbUndoEntry({
      label: `حذف التصنيف "${category.nameAr || category.nameEn}"`,
      undo: async () => {
        const d = await getDB();
        const ts = new Date().toISOString();
        const restoreSync: Array<{
          entityType: SyncEntityType;
          entityId: string;
          action: SyncQueueAction;
          updatedAt: string;
          baseUpdatedAt?: string | null;
        }> = [];
        const cTx = d.transaction('categories', 'readwrite');
        await cTx.store.put(deletedCategorySnapshot);
        restoreSync.push({
          entityType: 'categories',
          entityId: deletedCategorySnapshot.id,
          action: 'upsert',
          updatedAt: ts,
          baseUpdatedAt: null,
        });
        for (const ch of directChildrenBefore) {
          await cTx.store.put({ ...ch, updatedAt: ts });
          restoreSync.push({
            entityType: 'categories',
            entityId: ch.id,
            action: 'upsert',
            updatedAt: ts,
            baseUpdatedAt: null,
          });
        }
        await cTx.done;
        if (drugsInCatBefore.length > 0) {
          const drTx = d.transaction('drugs', 'readwrite');
          for (const dr of drugsInCatBefore) {
            await drTx.store.put({ ...dr, updatedAt: ts });
            restoreSync.push({
              entityType: 'drugs',
              entityId: dr.id,
              action: 'upsert',
              updatedAt: ts,
              baseUpdatedAt: null,
            });
          }
          await drTx.done;
        }
        await queueRestoredSyncEntries(restoreSync);
      },
      redo: async () => {
        await deleteCategorySafely(categoryId, strategy);
      },
    });
  }
}

// ---------- DRUGS ----------

export interface DrugSavePayload {
  id?: string;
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
  fullComposition?: string;
  excipients?: string;
  packSize?: string;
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
  marketingCompany?: string;
  packagingCompany?: string;
  registrationNumber?: string;
  categoryGroupId?: string;
  linkedCategoryIds?: string[];
  ingredients: Array<{
    id?: string;
    name: string;
    strength: string;
    unit?: string;
    percentage?: string;
  }>;
  interactions: Array<{
    id?: string;
    interactingSubstance: string;
    severity: DrugInteraction['severity'];
    description: string;
    mechanism?: string;
    effect?: string;
    recommendation?: string;
    sourceName?: string;
    sourceUrl?: string;
  }>;
  images: Array<{
    id?: string;
    category: DrugImage['category'];
    caption: string;
    blob: Blob;
    mimeType: string;
    isPrimary: boolean;
    order: number;
    enhancedFromImageId?: string;
    studioPreset?: string;
    createdAt?: string;
  }>;
  barcodes?: Array<{
    id?: string;
    code: string;
    symbology?: BarcodeSymbology;
    description?: string;
    status?: DrugBarcodeStatus;
    isPrimary?: boolean;
    exceptionReason?: string;
    createdAt?: string;
  }>;
  barcodeExceptionReason?: string;
  linkedAlternativeIds?: Array<{ drugId: string; matchType: AlternativeMatchType }>;
  // Transient pre-save control flags (never persisted to IndexedDB Drug record)
  allowDuplicateOverride?: boolean;
  allowCrossCategoryDuplicate?: boolean;
  intakeSource?: DrugIntakeSource;
  skipIdentityConflictOnEdit?: boolean;
}

export class DrugConflictError extends Error {
  code: 'BARCODE_CONFLICT' | 'CONFIRMED_DUPLICATE' | 'NEEDS_REVIEW';
  evaluation: DrugConflictEvaluationResult<DrugFull>;
  auditRecordId?: string;

  constructor(
    message: string,
    code: 'BARCODE_CONFLICT' | 'CONFIRMED_DUPLICATE' | 'NEEDS_REVIEW',
    evaluation: DrugConflictEvaluationResult<DrugFull>,
    auditRecordId?: string
  ) {
    super(message);
    this.name = 'DrugConflictError';
    this.code = code;
    this.evaluation = evaluation;
    this.auditRecordId = auditRecordId;
  }
}

const DRUG_FIELD_LABELS: Record<keyof Drug, string> = {
  id: 'المعرف',
  categoryId: 'التصنيف',
  genericName: 'الاسم العلمي',
  brandName: 'الاسم التجاري',
  mechanismOfAction: 'آلية العمل',
  indications: 'الاستخدامات',
  contraindications: 'موانع الاستخدام',
  sideEffects: 'الآثار الجانبية',
  dosageForm: 'الشكل الدوائي',
  strength: 'التركيز',
  dosage: 'الجرعة',
  administration: 'طريقة الاستخدام',
  manufacturer: 'الشركة المصنعة',
  countryOfOrigin: 'بلد المنشأ',
  price: 'السعر',
  currency: 'العملة',
  pharmacistNotes: 'ملاحظات الصيدلي',
  barcode: 'الباركود',
  fullComposition: 'التركيب الكامل',
  excipients: 'المواد المساعدة',
  packSize: 'حجم العبوة',
  adultDose: 'جرعة البالغين',
  pediatricDose: 'جرعة الأطفال',
  weightBasedDose: 'الجرعة حسب الوزن',
  geriatricDose: 'جرعة كبار السن',
  renalDose: 'جرعة القصور الكلوي',
  hepaticDose: 'جرعة القصور الكبدي',
  dosingFrequency: 'عدد المرات يومياً',
  treatmentDuration: 'مدة العلاج',
  maxDose: 'الحد الأقصى للجرعة',
  administrationInstructions: 'تعليمات الإعطاء',
  overdoseManagement: 'التعامل مع الجرعة الزائدة',
  pharmacodynamics: 'الديناميكا الدوائية',
  pharmacokinetics: 'الحركية الدوائية',
  warningsAndPrecautions: 'التحذيرات والاحتياطات',
  adverseReactions: 'التفاعلات السلبية',
  pregnancy: 'الحمل',
  lactation: 'الرضاعة',
  pediatricUse: 'الاستخدام لدى الأطفال',
  geriatricUse: 'الاستخدام لدى كبار السن',
  renalImpairment: 'مرضى الكلى',
  hepaticImpairment: 'مرضى الكبد',
  overdose: 'الجرعة الزائدة',
  monitoringParameters: 'المراقبة والفحوصات',
  marketingCompany: 'الشركة المسوقة',
  packagingCompany: 'الشركة المغلّفة',
  registrationNumber: 'رقم التسجيل الدوائي',
  categoryGroupId: 'معرّف مجموعة النسخ عبر التصنيفات',
  linkedCategoryIds: 'التصنيفات المرتبطة الإضافية',
  createdAt: 'تاريخ الإضافة',
  updatedAt: 'تاريخ التحديث',
};

function normalizePreservedBarcodeString(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const parsed = parseGS1Barcode(trimmed);
  return parsed.isGS1 ? parsed.primaryCode.trim() : trimmed;
}

export async function findDrugByBarcode(
  barcode: string,
  excludeDrugId?: string
): Promise<Drug | undefined> {
  const parsed = parseGS1Barcode(barcode);
  if (!parsed.primaryCode) return undefined;
  const db = await getDB();

  // O(1) indexed lookup across exact and GTIN-14 / EAN-13 / UPC-12 equivalent keys
  const candidates = buildBarcodeIndexCandidates(parsed);
  for (const candidate of candidates) {
    const [indexedDrugs, indexedBarcodes] = await Promise.all([
      db.getAllFromIndex('drugs', 'by-barcode', candidate),
      db.getAllFromIndex('drugBarcodes', 'by-code', candidate),
    ]);
    const fastDirect = indexedDrugs.find((d) => d.id !== excludeDrugId);
    if (fastDirect) return fastDirect;
    for (const bc of indexedBarcodes) {
      if (bc.drugId === excludeDrugId) continue;
      const owner = await db.get('drugs', bc.drugId);
      if (owner) return owner;
    }
  }

  // Rare fallback for unusual whitespace/mixed-case stored records:
  // stream via IndexedDB cursors so we stop at the first match without allocating full arrays.
  const tx = db.transaction(['drugs', 'drugBarcodes'], 'readonly');
  let drugCursor = await tx.objectStore('drugs').openCursor();
  while (drugCursor) {
    const d = drugCursor.value;
    if (d.id !== excludeDrugId && d.barcode && barcodesMatch(d.barcode, parsed)) {
      return d;
    }
    drugCursor = await drugCursor.continue();
  }

  let bcCursor = await tx.objectStore('drugBarcodes').openCursor();
  while (bcCursor) {
    const bc = bcCursor.value;
    if (bc.drugId !== excludeDrugId && bc.code && barcodesMatch(bc.code, parsed)) {
      const owner = await tx.objectStore('drugs').get(bc.drugId);
      if (owner) return owner;
    }
    bcCursor = await bcCursor.continue();
  }

  return undefined;
}

export interface BarcodeConflictInfo {
  type: 'same-drug' | 'other-drug';
  drug: Drug;
  existingBarcode?: DrugBarcode;
}

export async function findBarcodeConflict(
  rawCode: string,
  excludeDrugId?: string,
  excludeBarcodeId?: string,
  options?: { allowedGroupId?: string; targetCategoryId?: string | null }
): Promise<BarcodeConflictInfo | null> {
  const parsed = parseGS1Barcode(rawCode);
  if (!parsed.primaryCode) return null;
  const db = await getDB();

  const isAllowedSiblingCopy = (owner: Drug): boolean => {
    if (!options?.allowedGroupId) return false;
    if (!owner.categoryGroupId || owner.categoryGroupId !== options.allowedGroupId) return false;
    if (options.targetCategoryId === undefined) return false;
    return (owner.categoryId || null) !== (options.targetCategoryId || null);
  };

  // O(1) indexed lookup across exact and GTIN-14 / EAN-13 / UPC-12 equivalent keys
  const candidates = buildBarcodeIndexCandidates(parsed);
  const seenBarcodeIds = new Set<string>();
  const seenDrugIds = new Set<string>();

  for (const candidate of candidates) {
    const [indexedBarcodes, indexedDrugs] = await Promise.all([
      db.getAllFromIndex('drugBarcodes', 'by-code', candidate),
      db.getAllFromIndex('drugs', 'by-barcode', candidate),
    ]);

    for (const bc of indexedBarcodes) {
      if (seenBarcodeIds.has(bc.id)) continue;
      seenBarcodeIds.add(bc.id);
      if (excludeBarcodeId && bc.id === excludeBarcodeId) continue;
      const owner = await db.get('drugs', bc.drugId);
      if (owner) {
        if (owner.id !== excludeDrugId && isAllowedSiblingCopy(owner)) continue;
        return {
          type: owner.id === excludeDrugId ? 'same-drug' : 'other-drug',
          drug: owner,
          existingBarcode: bc,
        };
      }
    }

    for (const d of indexedDrugs) {
      if (seenDrugIds.has(d.id)) continue;
      seenDrugIds.add(d.id);
      if (d.id === excludeDrugId && excludeBarcodeId) continue;
      if (d.id !== excludeDrugId && isAllowedSiblingCopy(d)) continue;
      return {
        type: d.id === excludeDrugId ? 'same-drug' : 'other-drug',
        drug: d,
      };
    }
  }

  // Rare fallback for unusual whitespace/mixed-case stored records:
  // stream via IndexedDB cursors stopping at the first conflict without loading whole stores.
  const tx = db.transaction(['drugs', 'drugBarcodes'], 'readonly');
  let bcCursor = await tx.objectStore('drugBarcodes').openCursor();
  while (bcCursor) {
    const bc = bcCursor.value;
    if (!seenBarcodeIds.has(bc.id) && !(excludeBarcodeId && bc.id === excludeBarcodeId)) {
      if (bc.code && barcodesMatch(bc.code, parsed)) {
        const owner = await tx.objectStore('drugs').get(bc.drugId);
        if (owner) {
          if (!(owner.id !== excludeDrugId && isAllowedSiblingCopy(owner))) {
            return {
              type: owner.id === excludeDrugId ? 'same-drug' : 'other-drug',
              drug: owner,
              existingBarcode: bc,
            };
          }
        }
      }
    }
    bcCursor = await bcCursor.continue();
  }

  let drugCursor = await tx.objectStore('drugs').openCursor();
  while (drugCursor) {
    const d = drugCursor.value;
    if (!seenDrugIds.has(d.id) && d.barcode && barcodesMatch(d.barcode, parsed)) {
      if (!(d.id === excludeDrugId && excludeBarcodeId)) {
        if (!(d.id !== excludeDrugId && isAllowedSiblingCopy(d))) {
          return {
            type: d.id === excludeDrugId ? 'same-drug' : 'other-drug',
            drug: d,
          };
        }
      }
    }
    drugCursor = await drugCursor.continue();
  }

  return null;
}

function sortDrugBarcodes(items: DrugBarcode[]): DrugBarcode[] {
  return [...items].sort((a, b) => {
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
    if (a.status !== b.status) {
      if (a.status === 'current') return -1;
      if (b.status === 'current') return 1;
    }
    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });
}

async function ensureMaterializedPrimaryBarcode(
  db: IDBPDatabase<PharmacologyDBSchema>,
  drug: Drug,
  now: string,
  syncBatch: Array<{
    entityType: SyncEntityType;
    entityId: string;
    action: SyncQueueAction;
    updatedAt: string;
    baseUpdatedAt?: string | null;
  }>
): Promise<DrugBarcode[]> {
  const existingRows = await db.getAllFromIndex('drugBarcodes', 'by-drugId', drug.id);
  if (existingRows.length > 0) {
    return sortDrugBarcodes(existingRows);
  }
  const legacyCode = (drug.barcode || '').trim();
  if (!legacyCode) return [];

  const created: DrugBarcode = {
    id: generateId(),
    drugId: drug.id,
    code: legacyCode,
    symbology: inferBarcodeSymbology(legacyCode),
    description: 'الباركود الأساسي',
    status: 'current',
    isPrimary: true,
    createdAt: drug.createdAt || now,
    updatedAt: now,
  };
  await db.put('drugBarcodes', created);
  syncBatch.push({
    entityType: 'drugBarcodes',
    entityId: created.id,
    action: 'upsert',
    updatedAt: now,
    baseUpdatedAt: null,
  });
  return [created];
}

async function syncPrimaryBarcodeToDrugRecord(
  db: IDBPDatabase<PharmacologyDBSchema>,
  drugId: string,
  now: string,
  syncBatch: Array<{
    entityType: SyncEntityType;
    entityId: string;
    action: SyncQueueAction;
    updatedAt: string;
    baseUpdatedAt?: string | null;
  }>
): Promise<string> {
  const drug = await db.get('drugs', drugId);
  if (!drug) return '';

  const rows = sortDrugBarcodes(await db.getAllFromIndex('drugBarcodes', 'by-drugId', drugId));
  const nextPrimary =
    rows.find((r) => r.isPrimary && r.status === 'current') ||
    rows.find((r) => r.isPrimary) ||
    rows.find((r) => r.status === 'current') ||
    rows[0];

  const nextCode = nextPrimary?.code || '';
  if ((drug.barcode || '').trim() !== nextCode) {
    await db.put('drugs', {
      ...drug,
      barcode: nextCode,
      updatedAt: now,
    });
    syncBatch.push({
      entityType: 'drugs',
      entityId: drug.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: drug.updatedAt,
    });
  }
  return nextCode;
}

export async function getDrugBarcodes(drugId: string): Promise<DrugBarcode[]> {
  if (!drugId) return [];
  const db = await getDB();
  const rows = await db.getAllFromIndex('drugBarcodes', 'by-drugId', drugId);
  if (rows.length > 0) {
    return sortDrugBarcodes(rows);
  }
  const drug = await db.get('drugs', drugId);
  if (drug?.barcode?.trim()) {
    return [
      {
        id: `legacy-primary-${drug.id}`,
        drugId: drug.id,
        code: drug.barcode.trim(),
        symbology: inferBarcodeSymbology(drug.barcode.trim()),
        description: 'الباركود الأساسي',
        status: 'current',
        isPrimary: true,
        createdAt: drug.createdAt,
        updatedAt: drug.updatedAt,
      },
    ];
  }
  return [];
}

export async function addDrugBarcode(input: {
  drugId: string;
  code: string;
  symbology?: BarcodeSymbology;
  description?: string;
  status?: DrugBarcodeStatus;
  isPrimary?: boolean;
  exceptionReason?: string;
}): Promise<DrugBarcode> {
  return withDrugSaveMutex(async () => {
    const db = await getDB();
    const drug = await db.get('drugs', input.drugId);
    if (!drug) throw new Error('لم يتم العثور على الدواء المطلوب ربط الباركود به.');

    const cleanCode = normalizePreservedBarcodeString(input.code);
    if (!cleanCode) throw new Error('يرجى إدخال رقم الباركود أولاً.');

    const conflict = await findBarcodeConflict(cleanCode, drug.id, undefined, {
      allowedGroupId: drug.categoryGroupId,
      targetCategoryId: drug.categoryId,
    });
    if (conflict) {
      if (conflict.type === 'same-drug') {
        throw new Error(`الباركود "${cleanCode}" مضاف مسبقاً لهذا الدواء.`);
      }
      const exc = (input.exceptionReason || '').trim();
      if (!exc) {
        const otherName = conflict.drug.brandName || conflict.drug.genericName || 'دواء آخر';
        await writeDrugIntakeConflictRecord(db, {
          source: 'barcode_link',
          conflictStatus: 'confirmed_duplicate',
          relation: 'barcode_conflict',
          relationLabelAr: 'تعارض باركود مسجل لدواء آخر',
          auditStatus: 'blocked',
          matchScore: 100,
          reasonAr: `محاولة ربط الباركود "${cleanCode}" بالدواء "${drug.brandName || drug.genericName}" بينما هو مسجل مسبقاً للدواء "${otherName}".`,
          candidate: {
            brandName: drug.brandName,
            genericName: drug.genericName,
            strength: drug.strength,
            dosageForm: drug.dosageForm,
            administration: drug.administration,
            barcode: cleanCode,
          },
          matchedDrug: conflict.drug,
          differencesAr: [],
          similaritiesAr: [`تطابق الباركود (${cleanCode})`],
        });
        throw new Error(`الباركود "${cleanCode}" مسجل مسبقاً للدواء "${otherName}" ولا يمكن تكراره.`);
      }
    }

    const now = new Date().toISOString();
  const syncBatch: Array<{
    entityType: SyncEntityType;
    entityId: string;
    action: SyncQueueAction;
    updatedAt: string;
    baseUpdatedAt?: string | null;
  }> = [];

  const existingRows = await ensureMaterializedPrimaryBarcode(db, drug, now, syncBatch);
  const shouldBePrimary = Boolean(input.isPrimary) || existingRows.length === 0;

  if (shouldBePrimary && existingRows.length > 0) {
    const tx = db.transaction('drugBarcodes', 'readwrite');
    for (const row of existingRows) {
      if (row.isPrimary) {
        await tx.store.put({ ...row, isPrimary: false, updatedAt: now });
        syncBatch.push({
          entityType: 'drugBarcodes',
          entityId: row.id,
          action: 'upsert',
          updatedAt: now,
          baseUpdatedAt: row.updatedAt,
        });
      }
    }
    await tx.done;
  }

  const record: DrugBarcode = {
    id: generateId(),
    drugId: drug.id,
    code: cleanCode,
    symbology: input.symbology || inferBarcodeSymbology(cleanCode),
    description: (input.description || '').trim() || (shouldBePrimary ? 'الباركود الأساسي' : 'باركود إضافي'),
    status: input.status || 'current',
    isPrimary: shouldBePrimary,
    ...(input.exceptionReason?.trim() ? { exceptionReason: input.exceptionReason.trim() } : {}),
    createdAt: now,
    updatedAt: now,
  };

  await db.put('drugBarcodes', record);
  syncBatch.push({
    entityType: 'drugBarcodes',
    entityId: record.id,
    action: 'upsert',
    updatedAt: now,
    baseUpdatedAt: null,
  });

  await syncPrimaryBarcodeToDrugRecord(db, drug.id, now, syncBatch);

  const drugDisplayName = drug.brandName || drug.genericName || 'دواء';
  const historyEntry: ChangeHistoryEntry = {
    id: generateId(),
    entityType: 'drug',
    entityId: drug.id,
    entityName: drugDisplayName,
    action: 'update',
    summary: `تمت إضافة باركود (${cleanCode}) للدواء "${drugDisplayName}"${record.description ? ` — ${record.description}` : ''}`,
    changes: [
      {
        field: 'الباركودات المرتبطة',
        oldValue: '—',
        newValue: `${cleanCode} (${record.description})`,
      },
    ],
    timestamp: now,
  };
  await db.put('changeHistory', historyEntry);
  syncBatch.push({
    entityType: 'changeHistory',
    entityId: historyEntry.id,
    action: 'upsert',
    updatedAt: now,
    baseUpdatedAt: null,
  });

    await queueSyncEntries(syncBatch);
    return record;
  });
}

export async function updateDrugBarcode(
  barcodeId: string,
  patch: {
    drugId?: string;
    code?: string;
    symbology?: BarcodeSymbology;
    description?: string;
    status?: DrugBarcodeStatus;
    isPrimary?: boolean;
    exceptionReason?: string;
  }
): Promise<DrugBarcode> {
  return withDrugSaveMutex(async () => {
    const db = await getDB();
    const now = new Date().toISOString();
    const syncBatch: Array<{
      entityType: SyncEntityType;
      entityId: string;
      action: SyncQueueAction;
      updatedAt: string;
      baseUpdatedAt?: string | null;
    }> = [];

    let existing = await db.get('drugBarcodes', barcodeId);
    // Handle synthetic legacy-primary-<drugId> on first direct edit
    if (!existing && barcodeId.startsWith('legacy-primary-')) {
      const legacyDrugId = barcodeId.slice('legacy-primary-'.length);
      const drug = await db.get('drugs', legacyDrugId);
      if (drug) {
        const materialized = await ensureMaterializedPrimaryBarcode(db, drug, now, syncBatch);
        existing = materialized[0];
      }
    }
    if (!existing) throw new Error('لم يتم العثور على سجل الباركود المطلوب تعديله.');

    const drug = await db.get('drugs', existing.drugId);
    const nextCode =
      patch.code !== undefined ? normalizePreservedBarcodeString(patch.code) : existing.code;
    if (!nextCode) throw new Error('لا يمكن ترك رقم الباركود فارغاً.');

    if (nextCode !== existing.code) {
      const conflict = await findBarcodeConflict(nextCode, existing.drugId, existing.id, {
        allowedGroupId: drug?.categoryGroupId,
        targetCategoryId: drug?.categoryId,
      });
      if (conflict) {
        if (conflict.type === 'same-drug') {
          throw new Error(`الباركود "${nextCode}" مسجل مسبقاً لهذا الدواء.`);
        }
        const exc = (patch.exceptionReason ?? existing.exceptionReason ?? '').trim();
        if (!exc) {
          const otherName = conflict.drug.brandName || conflict.drug.genericName || 'دواء آخر';
          await writeDrugIntakeConflictRecord(db, {
            source: 'barcode_link',
            conflictStatus: 'confirmed_duplicate',
            relation: 'barcode_conflict',
            relationLabelAr: 'تعارض باركود مسجل لدواء آخر',
            auditStatus: 'blocked',
            matchScore: 100,
            reasonAr: `محاولة تعديل باركود إلى "${nextCode}" المسجل مسبقاً للدواء "${otherName}".`,
            candidate: {
              brandName: drug?.brandName || '',
              genericName: drug?.genericName || '',
              strength: drug?.strength || '',
              dosageForm: drug?.dosageForm || '',
              administration: drug?.administration || '',
              barcode: nextCode,
            },
            matchedDrug: conflict.drug,
            differencesAr: [],
            similaritiesAr: [`تطابق الباركود (${nextCode})`],
          });
          throw new Error(`الباركود "${nextCode}" مسجل مسبقاً للدواء "${otherName}" ولا يمكن تكراره.`);
        }
      }
    }

  const siblings = await db.getAllFromIndex('drugBarcodes', 'by-drugId', existing.drugId);
  if (patch.isPrimary === true) {
    const tx = db.transaction('drugBarcodes', 'readwrite');
    for (const s of siblings) {
      if (s.id !== existing.id && s.isPrimary) {
        await tx.store.put({ ...s, isPrimary: false, updatedAt: now });
        syncBatch.push({
          entityType: 'drugBarcodes',
          entityId: s.id,
          action: 'upsert',
          updatedAt: now,
          baseUpdatedAt: s.updatedAt,
        });
      }
    }
    await tx.done;
  }

  const nextSymbology =
    patch.symbology ||
    (patch.code !== undefined && patch.code !== existing.code
      ? inferBarcodeSymbology(nextCode)
      : existing.symbology);

  const updated: DrugBarcode = {
    ...existing,
    code: nextCode,
    symbology: nextSymbology,
    description:
      patch.description !== undefined
        ? patch.description.trim() || 'الباركود'
        : existing.description,
    status: patch.status || existing.status,
    isPrimary: patch.isPrimary !== undefined ? patch.isPrimary : existing.isPrimary,
    ...(patch.exceptionReason !== undefined
      ? patch.exceptionReason.trim()
        ? { exceptionReason: patch.exceptionReason.trim() }
        : {}
      : existing.exceptionReason
        ? { exceptionReason: existing.exceptionReason }
        : {}),
    updatedAt: now,
  };

  await db.put('drugBarcodes', updated);
  syncBatch.push({
    entityType: 'drugBarcodes',
    entityId: updated.id,
    action: 'upsert',
    updatedAt: now,
    baseUpdatedAt: existing.updatedAt,
  });

  await syncPrimaryBarcodeToDrugRecord(db, existing.drugId, now, syncBatch);

  if (drug) {
    const drugName = drug.brandName || drug.genericName || 'دواء';
    const historyEntry: ChangeHistoryEntry = {
      id: generateId(),
      entityType: 'drug',
      entityId: drug.id,
      entityName: drugName,
      action: 'update',
      summary: `تم تحديث الباركود (${updated.code}) للدواء "${drugName}"`,
      changes: [
        ...(existing.code !== updated.code
          ? [{ field: 'رقم الباركود', oldValue: existing.code, newValue: updated.code }]
          : []),
        ...(existing.description !== updated.description
          ? [{ field: 'وصف الباركود', oldValue: existing.description, newValue: updated.description }]
          : []),
        ...(existing.status !== updated.status
          ? [{ field: 'حالة الباركود', oldValue: existing.status, newValue: updated.status }]
          : []),
      ],
      timestamp: now,
    };
    await db.put('changeHistory', historyEntry);
    syncBatch.push({
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    });
  }

    await queueSyncEntries(syncBatch);
    return updated;
  });
}

export async function deleteDrugBarcode(barcodeId: string): Promise<void> {
  const db = await getDB();
  const now = new Date().toISOString();
  const syncBatch: Array<{
    entityType: SyncEntityType;
    entityId: string;
    action: SyncQueueAction;
    updatedAt: string;
    baseUpdatedAt?: string | null;
  }> = [];

  if (barcodeId.startsWith('legacy-primary-')) {
    const legacyDrugId = barcodeId.slice('legacy-primary-'.length);
    const drug = await db.get('drugs', legacyDrugId);
    if (!drug) return;
    const oldBarcode = drug.barcode || '';
    await db.put('drugs', { ...drug, barcode: '', updatedAt: now });
    syncBatch.push({
      entityType: 'drugs',
      entityId: drug.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: drug.updatedAt,
    });
    const drugName = drug.brandName || drug.genericName || 'دواء';
    const historyEntry: ChangeHistoryEntry = {
      id: generateId(),
      entityType: 'drug',
      entityId: drug.id,
      entityName: drugName,
      action: 'update',
      summary: `تم حذف الباركود (${oldBarcode}) من الدواء "${drugName}"`,
      timestamp: now,
    };
    await db.put('changeHistory', historyEntry);
    syncBatch.push({
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    });
    await queueSyncEntries(syncBatch);
    return;
  }

  const existing = await db.get('drugBarcodes', barcodeId);
  if (!existing) return;

  await db.delete('drugBarcodes', barcodeId);
  syncBatch.push({
    entityType: 'drugBarcodes',
    entityId: barcodeId,
    action: 'delete',
    updatedAt: now,
    baseUpdatedAt: existing.updatedAt,
  });

  // Ensure another barcode becomes primary if we just deleted primary
  const remaining = sortDrugBarcodes(
    await db.getAllFromIndex('drugBarcodes', 'by-drugId', existing.drugId)
  );
  if (existing.isPrimary && remaining.length > 0 && !remaining.some((r) => r.isPrimary)) {
    const promoted = { ...remaining[0], isPrimary: true, updatedAt: now };
    await db.put('drugBarcodes', promoted);
    syncBatch.push({
      entityType: 'drugBarcodes',
      entityId: promoted.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: remaining[0].updatedAt,
    });
  }

  await syncPrimaryBarcodeToDrugRecord(db, existing.drugId, now, syncBatch);

  const drug = await db.get('drugs', existing.drugId);
  if (drug) {
    const drugName = drug.brandName || drug.genericName || 'دواء';
    const historyEntry: ChangeHistoryEntry = {
      id: generateId(),
      entityType: 'drug',
      entityId: drug.id,
      entityName: drugName,
      action: 'update',
      summary: `تم حذف الباركود (${existing.code}) من الدواء "${drugName}"`,
      changes: [
        {
          field: 'الباركودات المرتبطة',
          oldValue: `${existing.code} (${existing.description})`,
          newValue: 'تم الحذف',
        },
      ],
      timestamp: now,
    };
    await db.put('changeHistory', historyEntry);
    syncBatch.push({
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    });
  }

  await queueSyncEntries(syncBatch);
}

function cleanOptionalText(val?: string): string | undefined {
  const trimmed = (val || '').trim();
  return trimmed ? trimmed : undefined;
}

interface FullDrugRestoreSnapshot {
  drug: Drug;
  ings: ActiveIngredient[];
  imgs: DrugImage[];
  ints: DrugInteraction[];
  barcodes: DrugBarcode[];
  alts: AlternativeLink[];
  notes: PharmacistNote[];
  noteAttachments: NoteAttachment[];
  fav?: FavoriteRecord;
  marketAvail?: MarketAvailabilityRecord;
  rec?: RecentlyViewedRecord;
}

async function captureFullDrugSnapshot(
  db: IDBPDatabase<PharmacologyDBSchema>,
  drugId: string
): Promise<FullDrugRestoreSnapshot | null> {
  const drug = await db.get('drugs', drugId);
  if (!drug) return null;
  const [ings, imgs, ints, barcodes, altA, altB, drugNotes, fav, marketAvail, rec] = await Promise.all([
    db.getAllFromIndex('activeIngredients', 'by-drugId', drugId),
    db.getAllFromIndex('drugImages', 'by-drugId', drugId),
    db.getAllFromIndex('drugInteractions', 'by-drugId', drugId),
    db.getAllFromIndex('drugBarcodes', 'by-drugId', drugId),
    db.getAllFromIndex('alternatives', 'by-drugId', drugId),
    db.getAllFromIndex('alternatives', 'by-alternativeDrugId', drugId),
    db.getAllFromIndex('notes', 'by-drugId', drugId),
    db.get('favorites', drugId),
    db.get('marketAvailability', drugId),
    db.get('recentlyViewed', drugId),
  ]);
  const noteAttachments: NoteAttachment[] = [];
  for (const note of drugNotes) {
    const atts = await db.getAllFromIndex('noteAttachments', 'by-noteId', note.id);
    noteAttachments.push(...atts);
  }
  const altsMap = new Map<string, AlternativeLink>();
  for (const a of [...altA, ...altB]) altsMap.set(a.id, a);
  return {
    drug: { ...drug },
    ings: ings.map((x) => ({ ...x })),
    imgs: imgs.map((x) => ({ ...x })),
    ints: ints.map((x) => ({ ...x })),
    barcodes: barcodes.map((x) => ({ ...x })),
    alts: Array.from(altsMap.values()).map((x) => ({ ...x })),
    notes: drugNotes.map((x) => ({ ...x })),
    noteAttachments: noteAttachments.map((x) => ({ ...x })),
    fav: fav ? { ...fav } : undefined,
    marketAvail: marketAvail ? { ...marketAvail } : undefined,
    rec: rec ? { ...rec } : undefined,
  };
}

async function restoreFullDrugSnapshot(snap: FullDrugRestoreSnapshot): Promise<void> {
  const db = await getDB();
  const now = new Date().toISOString();
  const drugId = snap.drug.id;
  const syncBatch: Array<{
    entityType: SyncEntityType;
    entityId: string;
    action: SyncQueueAction;
    updatedAt: string;
    baseUpdatedAt?: string | null;
  }> = [];

  await db.put('drugs', { ...snap.drug, updatedAt: now });
  syncBatch.push({
    entityType: 'drugs',
    entityId: drugId,
    action: 'upsert',
    updatedAt: now,
    baseUpdatedAt: null,
  });

  if (snap.fav) {
    await db.put('favorites', snap.fav);
    syncBatch.push({ entityType: 'favorites', entityId: drugId, action: 'upsert', updatedAt: now, baseUpdatedAt: null });
  }
  if (snap.marketAvail) {
    await db.put('marketAvailability', snap.marketAvail);
    syncBatch.push({ entityType: 'marketAvailability', entityId: drugId, action: 'upsert', updatedAt: now, baseUpdatedAt: null });
  }
  if (snap.rec) {
    await db.put('recentlyViewed', snap.rec);
    syncBatch.push({ entityType: 'recentlyViewed', entityId: drugId, action: 'upsert', updatedAt: now, baseUpdatedAt: null });
  }

  // Replace activeIngredients cleanly
  const curIngs = await db.getAllFromIndex('activeIngredients', 'by-drugId', drugId);
  const keepIngIds = new Set(snap.ings.map((i) => i.id));
  const ingTx = db.transaction('activeIngredients', 'readwrite');
  for (const cur of curIngs) {
    if (!keepIngIds.has(cur.id)) {
      await ingTx.store.delete(cur.id);
      syncBatch.push({ entityType: 'activeIngredients', entityId: cur.id, action: 'delete', updatedAt: now });
    }
  }
  for (const item of snap.ings) {
    await ingTx.store.put(item);
    syncBatch.push({ entityType: 'activeIngredients', entityId: item.id, action: 'upsert', updatedAt: now, baseUpdatedAt: null });
  }
  await ingTx.done;

  // Replace drugInteractions cleanly
  const curInts = await db.getAllFromIndex('drugInteractions', 'by-drugId', drugId);
  const keepIntIds = new Set(snap.ints.map((i) => i.id));
  const intTx = db.transaction('drugInteractions', 'readwrite');
  for (const cur of curInts) {
    if (!keepIntIds.has(cur.id)) {
      await intTx.store.delete(cur.id);
      syncBatch.push({ entityType: 'drugInteractions', entityId: cur.id, action: 'delete', updatedAt: now });
    }
  }
  for (const item of snap.ints) {
    await intTx.store.put(item);
    syncBatch.push({ entityType: 'drugInteractions', entityId: item.id, action: 'upsert', updatedAt: now, baseUpdatedAt: null });
  }
  await intTx.done;

  // Replace drugImages cleanly
  const curImgs = await db.getAllFromIndex('drugImages', 'by-drugId', drugId);
  const keepImgIds = new Set(snap.imgs.map((i) => i.id));
  const imgTx = db.transaction('drugImages', 'readwrite');
  for (const cur of curImgs) {
    if (!keepImgIds.has(cur.id)) {
      await imgTx.store.delete(cur.id);
      syncBatch.push({ entityType: 'drugImages', entityId: cur.id, action: 'delete', updatedAt: now });
    }
  }
  for (const item of snap.imgs) {
    await imgTx.store.put(item);
    syncBatch.push({ entityType: 'drugImages', entityId: item.id, action: 'upsert', updatedAt: now, baseUpdatedAt: null });
  }
  await imgTx.done;

  // Replace drugBarcodes cleanly
  const curBarcodes = await db.getAllFromIndex('drugBarcodes', 'by-drugId', drugId);
  const keepBarcodeIds = new Set((snap.barcodes || []).map((b) => b.id));
  const bcTx = db.transaction('drugBarcodes', 'readwrite');
  for (const cur of curBarcodes) {
    if (!keepBarcodeIds.has(cur.id)) {
      await bcTx.store.delete(cur.id);
      syncBatch.push({ entityType: 'drugBarcodes', entityId: cur.id, action: 'delete', updatedAt: now });
    }
  }
  for (const item of snap.barcodes || []) {
    await bcTx.store.put(item);
    syncBatch.push({ entityType: 'drugBarcodes', entityId: item.id, action: 'upsert', updatedAt: now, baseUpdatedAt: null });
  }
  await bcTx.done;

  // Replace alternatives linked to drugId cleanly
  const [curAltA, curAltB] = await Promise.all([
    db.getAllFromIndex('alternatives', 'by-drugId', drugId),
    db.getAllFromIndex('alternatives', 'by-alternativeDrugId', drugId),
  ]);
  const keepAltIds = new Set(snap.alts.map((a) => a.id));
  const altTx = db.transaction('alternatives', 'readwrite');
  for (const cur of [...curAltA, ...curAltB]) {
    if (!keepAltIds.has(cur.id)) {
      await altTx.store.delete(cur.id);
      syncBatch.push({ entityType: 'alternatives', entityId: cur.id, action: 'delete', updatedAt: now });
    }
  }
  for (const item of snap.alts) {
    await altTx.store.put(item);
    syncBatch.push({ entityType: 'alternatives', entityId: item.id, action: 'upsert', updatedAt: now, baseUpdatedAt: null });
  }
  await altTx.done;

  // Restore notes & noteAttachments if any
  if (snap.notes.length > 0) {
    const nTx = db.transaction('notes', 'readwrite');
    for (const n of snap.notes) {
      await nTx.store.put(n);
      syncBatch.push({ entityType: 'notes', entityId: n.id, action: 'upsert', updatedAt: now, baseUpdatedAt: null });
    }
    await nTx.done;
  }
  if (snap.noteAttachments.length > 0) {
    const naTx = db.transaction('noteAttachments', 'readwrite');
    for (const att of snap.noteAttachments) {
      await naTx.store.put(att);
      syncBatch.push({ entityType: 'noteAttachments', entityId: att.id, action: 'upsert', updatedAt: now, baseUpdatedAt: null });
    }
    await naTx.done;
  }

  await queueRestoredSyncEntries(syncBatch);
}

async function writeDrugIntakeConflictRecord(
  db: IDBPDatabase<PharmacologyDBSchema>,
  input: {
    source: DrugIntakeSource;
    conflictStatus: 'confirmed_duplicate' | 'needs_review';
    relation: string;
    relationLabelAr: string;
    auditStatus: DrugIntakeAuditStatus;
    matchScore: number;
    reasonAr: string;
    candidate: {
      brandName?: string;
      genericName?: string;
      strength?: string;
      dosageForm?: string;
      administration?: string;
      barcode?: string;
    };
    matchedDrug: Drug | null;
    differencesAr: string[];
    similaritiesAr: string[];
    resolutionNote?: string;
  }
): Promise<string> {
  const now = new Date().toISOString();
  const id = `conflict-${generateId()}`;
  const record: DrugIntakeConflictRecord = {
    id,
    source: input.source,
    conflictStatus: input.conflictStatus,
    relation: input.relation,
    relationLabelAr: input.relationLabelAr,
    auditStatus: input.auditStatus,
    matchScore: input.matchScore,
    reasonAr: input.reasonAr,
    candidateBrandName: (input.candidate.brandName || '').trim(),
    candidateGenericName: (input.candidate.genericName || '').trim(),
    candidateStrength: (input.candidate.strength || '').trim(),
    candidateDosageForm: (input.candidate.dosageForm || '').trim(),
    candidateAdministration: (input.candidate.administration || '').trim(),
    candidateBarcode: (input.candidate.barcode || '').trim(),
    matchedDrugId: input.matchedDrug?.id || null,
    matchedDrugName: input.matchedDrug?.brandName || input.matchedDrug?.genericName || '',
    matchedDrugGeneric: input.matchedDrug?.genericName || '',
    matchedDrugStrength: input.matchedDrug?.strength || '',
    matchedDrugForm: input.matchedDrug?.dosageForm || '',
    matchedDrugBarcode: input.matchedDrug?.barcode || '',
    differencesAr: input.differencesAr,
    similaritiesAr: input.similaritiesAr,
    ...(input.resolutionNote ? { resolutionNote: input.resolutionNote } : {}),
    createdAt: now,
    updatedAt: now,
  };
  await db.put('drugIntakeConflicts', record);
  notifyMutationSubscribers();
  return id;
}

export async function logDrugIntakeConflict(input: {
  source: DrugIntakeSource;
  conflictStatus: 'confirmed_duplicate' | 'needs_review';
  relation: string;
  relationLabelAr: string;
  auditStatus: DrugIntakeAuditStatus;
  matchScore: number;
  reasonAr: string;
  candidate: {
    brandName?: string;
    genericName?: string;
    strength?: string;
    dosageForm?: string;
    administration?: string;
    barcode?: string;
  };
  matchedDrug: Drug | null;
  differencesAr: string[];
  similaritiesAr: string[];
  resolutionNote?: string;
}): Promise<string> {
  const db = await getDB();
  return writeDrugIntakeConflictRecord(db, input);
}

export async function getDrugIntakeConflicts(): Promise<DrugIntakeConflictRecord[]> {
  const db = await getDB();
  const items = await db.getAll('drugIntakeConflicts');
  return items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export async function updateDrugIntakeConflictStatus(
  id: string,
  auditStatus: DrugIntakeAuditStatus,
  resolutionNote?: string
): Promise<void> {
  const db = await getDB();
  const existing = await db.get('drugIntakeConflicts', id);
  if (!existing) return;
  await db.put('drugIntakeConflicts', {
    ...existing,
    auditStatus,
    ...(resolutionNote !== undefined ? { resolutionNote } : {}),
    updatedAt: new Date().toISOString(),
  });
  notifyMutationSubscribers();
}

export async function clearResolvedDrugIntakeConflicts(): Promise<void> {
  const db = await getDB();
  const items = await db.getAll('drugIntakeConflicts');
  const tx = db.transaction('drugIntakeConflicts', 'readwrite');
  for (const item of items) {
    if (item.auditStatus === 'resolved' || item.auditStatus === 'cancelled' || item.auditStatus === 'confirmed_distinct') {
      await tx.store.delete(item.id);
    }
  }
  await tx.done;
  notifyMutationSubscribers();
}

async function assembleConflictSnapshotDrugs(
  db: IDBPDatabase<PharmacologyDBSchema>
): Promise<DrugFull[]> {
  const [drugs, ingredients, barcodes] = await Promise.all([
    db.getAll('drugs'),
    db.getAll('activeIngredients'),
    db.getAll('drugBarcodes'),
  ]);
  const ingsByDrug = new Map<string, ActiveIngredient[]>();
  for (const ing of ingredients) {
    const arr = ingsByDrug.get(ing.drugId);
    if (arr) arr.push(ing);
    else ingsByDrug.set(ing.drugId, [ing]);
  }
  const bcByDrug = new Map<string, DrugBarcode[]>();
  for (const bc of barcodes) {
    const arr = bcByDrug.get(bc.drugId);
    if (arr) arr.push(bc);
    else bcByDrug.set(bc.drugId, [bc]);
  }
  return drugs.map((d) => ({
    ...d,
    ingredients: ingsByDrug.get(d.id) || [],
    barcodes: bcByDrug.get(d.id) || [],
    images: [],
    interactions: [],
    isFavorite: false,
    isMarketAvailable: false,
  }));
}

export async function saveDrug(payload: DrugSavePayload): Promise<string> {
  return withDrugSaveMutex(async () => {
    const db = await getDB();
    const now = new Date().toISOString();
    const isEdit = Boolean(payload.id);
    const drugId = payload.id || generateId();
    const existing = isEdit ? await db.get('drugs', drugId) : undefined;
    const prevDrugSnapshot =
      existing && !isUndoSuspended() ? await captureFullDrugSnapshot(db, drugId) : null;

    const trimmedBarcodeInput = normalizePreservedBarcodeString(payload.barcode || '');

    const effectiveGroupId = (payload.categoryGroupId || existing?.categoryGroupId || '').trim() || undefined;
    const targetCatNorm = payload.categoryId || null;
    const effectiveLinkedCategoryIds = normalizeLinkedCategoryIds(
      targetCatNorm,
      payload.linkedCategoryIds !== undefined
        ? payload.linkedCategoryIds
        : existing?.linkedCategoryIds
    );

    // Guard: prevent moving an existing sibling copy into the exact same category as another copy of the same group
    if (existing && effectiveGroupId && (existing.categoryId || null) !== targetCatNorm) {
      const allDrugsForGroupCheck = await db.getAll('drugs');
      const sameCatSibling = allDrugsForGroupCheck.find(
        (d) =>
          d.id !== drugId &&
          (d.categoryGroupId || '').trim() === effectiveGroupId &&
          (d.categoryId || null) === targetCatNorm
      );
      if (sameCatSibling) {
        const dupName = sameCatSibling.brandName || sameCatSibling.genericName || 'الدواء';
        throw new Error(
          `توجد نسخة أخرى من "${dupName}" داخل نفس التصنيف المحدد بالفعل. اختر تصنيفاً مختلفاً أو عدّل النسخة الموجودة فيه.`
        );
      }
    }

    // Pre-save authoritative conflict & anti-duplication inspection inside write lock
    if (!payload.skipIdentityConflictOnEdit || !existing) {
      const allSnapshotDrugs = await assembleConflictSnapshotDrugs(db);
      const evaluation = evaluateDrugConflict<DrugFull>(
        {
          id: existing ? drugId : undefined,
          brandName: payload.brandName,
          genericName: payload.genericName,
          strength: payload.strength,
          dosageForm: payload.dosageForm,
          administration: payload.administration,
          manufacturer: payload.manufacturer,
          fullComposition: payload.fullComposition,
          barcode: trimmedBarcodeInput,
          barcodes: payload.barcodes,
          ingredients: payload.ingredients,
        },
        allSnapshotDrugs,
        {
          excludeDrugId: existing ? drugId : undefined,
          barcodeExceptionReason: payload.barcodeExceptionReason,
        }
      );

      if (evaluation.status === 'confirmed_duplicate') {
        const matchedCatNorm = evaluation.matchedDrug?.categoryId || null;
        const isCrossCategoryMatch = Boolean(
          evaluation.matchedDrug && matchedCatNorm !== targetCatNorm
        );

        if (!(isCrossCategoryMatch && payload.allowCrossCategoryDuplicate)) {
          const auditId = await writeDrugIntakeConflictRecord(db, {
            source: payload.intakeSource || 'manual_form',
            conflictStatus: 'confirmed_duplicate',
            relation: evaluation.relation,
            relationLabelAr: evaluation.relationLabelAr,
            auditStatus: 'blocked',
            matchScore: evaluation.matchScore,
            reasonAr: evaluation.reasonAr,
            candidate: {
              brandName: payload.brandName,
              genericName: payload.genericName,
              strength: payload.strength,
              dosageForm: payload.dosageForm,
              administration: payload.administration,
              barcode: trimmedBarcodeInput,
            },
            matchedDrug: evaluation.matchedDrug,
            differencesAr: evaluation.differencesAr,
            similaritiesAr: evaluation.similaritiesAr,
          });
          throw new DrugConflictError(
            evaluation.reasonAr,
            evaluation.relation === 'barcode_conflict' ? 'BARCODE_CONFLICT' : 'CONFIRMED_DUPLICATE',
            evaluation,
            auditId
          );
        }
      }

      if (evaluation.status === 'needs_review' && !existing) {
        if (!payload.allowDuplicateOverride) {
          const auditId = await writeDrugIntakeConflictRecord(db, {
            source: payload.intakeSource || 'manual_form',
            conflictStatus: 'needs_review',
            relation: evaluation.relation,
            relationLabelAr: evaluation.relationLabelAr,
            auditStatus: 'needs_review',
            matchScore: evaluation.matchScore,
            reasonAr: evaluation.reasonAr,
            candidate: {
              brandName: payload.brandName,
              genericName: payload.genericName,
              strength: payload.strength,
              dosageForm: payload.dosageForm,
              administration: payload.administration,
              barcode: trimmedBarcodeInput,
            },
            matchedDrug: evaluation.matchedDrug,
            differencesAr: evaluation.differencesAr,
            similaritiesAr: evaluation.similaritiesAr,
          });
          throw new DrugConflictError(evaluation.reasonAr, 'NEEDS_REVIEW', evaluation, auditId);
        } else {
          await writeDrugIntakeConflictRecord(db, {
            source: payload.intakeSource || 'manual_form',
            conflictStatus: 'needs_review',
            relation: evaluation.relation,
            relationLabelAr: evaluation.relationLabelAr,
            auditStatus: 'confirmed_distinct',
            matchScore: evaluation.matchScore,
            reasonAr: evaluation.reasonAr,
            candidate: {
              brandName: payload.brandName,
              genericName: payload.genericName,
              strength: payload.strength,
              dosageForm: payload.dosageForm,
              administration: payload.administration,
              barcode: trimmedBarcodeInput,
            },
            matchedDrug: evaluation.matchedDrug,
            differencesAr: evaluation.differencesAr,
            similaritiesAr: evaluation.similaritiesAr,
            resolutionNote: 'تمت المراجعة اليدوية وتأكيد الحفظ كصنف مستقل.',
          });
        }
      }
    }

  // Prepare normalized multi-barcode items if passed (or build primary from payload.barcode)
  const existingBarcodesInDb = existing
    ? await db.getAllFromIndex('drugBarcodes', 'by-drugId', drugId)
    : [];

  let preparedBarcodes: Array<{
    id: string;
    code: string;
    symbology: BarcodeSymbology;
    description: string;
    status: DrugBarcodeStatus;
    isPrimary: boolean;
    exceptionReason?: string;
    createdAt: string;
  }> = [];

  if (Array.isArray(payload.barcodes)) {
    const seenCodes = new Set<string>();
    for (const item of payload.barcodes) {
      const code = normalizePreservedBarcodeString(item.code || '');
      if (!code) continue;
      if (seenCodes.has(code)) {
        throw new Error(`الباركود "${code}" مكرر داخل قائمة باركودات هذا الدواء.`);
      }
      seenCodes.add(code);
      const conflict = await findBarcodeConflict(code, drugId, undefined, {
        allowedGroupId: effectiveGroupId,
        targetCategoryId: targetCatNorm,
      });
      const exc = (item.exceptionReason || payload.barcodeExceptionReason || '').trim();
      if (conflict && conflict.type === 'other-drug' && !exc) {
        const dupName = conflict.drug.brandName || conflict.drug.genericName || 'دواء آخر';
        throw new Error(`رقم الباركود "${code}" مسجل مسبقاً للدواء "${dupName}" ولا يمكن تكراره.`);
      }
      const existingMatch =
        item.id && !item.id.startsWith('legacy-primary-')
          ? existingBarcodesInDb.find((b) => b.id === item.id)
          : undefined;
      preparedBarcodes.push({
        id: existingMatch?.id || (item.id && !item.id.startsWith('legacy-primary-') ? item.id : generateId()),
        code,
        symbology: item.symbology || inferBarcodeSymbology(code),
        description: (item.description || '').trim() || (item.isPrimary ? 'الباركود الأساسي' : 'باركود إضافي'),
        status: item.status || 'current',
        isPrimary: Boolean(item.isPrimary),
        ...(exc ? { exceptionReason: exc } : {}),
        createdAt: existingMatch?.createdAt || item.createdAt || now,
      });
    }
    if (trimmedBarcodeInput && !seenCodes.has(trimmedBarcodeInput)) {
      const conflict = await findBarcodeConflict(trimmedBarcodeInput, drugId, undefined, {
        allowedGroupId: effectiveGroupId,
        targetCategoryId: targetCatNorm,
      });
      const exc = (payload.barcodeExceptionReason || '').trim();
      if (conflict && conflict.type === 'other-drug' && !exc) {
        const dupName = conflict.drug.brandName || conflict.drug.genericName || 'دواء آخر';
        throw new Error(`رقم الباركود "${trimmedBarcodeInput}" مسجل مسبقاً للدواء "${dupName}" ولا يمكن تكراره.`);
      }
      for (const b of preparedBarcodes) b.isPrimary = false;
      preparedBarcodes.unshift({
        id: generateId(),
        code: trimmedBarcodeInput,
        symbology: inferBarcodeSymbology(trimmedBarcodeInput),
        description: 'الباركود الأساسي',
        status: 'current',
        isPrimary: true,
        ...(exc ? { exceptionReason: exc } : {}),
        createdAt: now,
      });
    }
    if (preparedBarcodes.length > 0 && !preparedBarcodes.some((b) => b.isPrimary)) {
      const firstCurrent = preparedBarcodes.find((b) => b.status === 'current') || preparedBarcodes[0];
      firstCurrent.isPrimary = true;
    }
  } else {
    if (trimmedBarcodeInput) {
      const conflict = await findBarcodeConflict(trimmedBarcodeInput, drugId, undefined, {
        allowedGroupId: effectiveGroupId,
        targetCategoryId: targetCatNorm,
      });
      const exc = (payload.barcodeExceptionReason || '').trim();
      if (conflict && conflict.type === 'other-drug' && !exc) {
        const dupName = conflict.drug.brandName || conflict.drug.genericName || 'دواء آخر';
        throw new Error(`رقم الباركود "${trimmedBarcodeInput}" مسجل مسبقاً للدواء "${dupName}" ولا يمكن تكراره.`);
      }
    }
    // Preserve existing secondary barcodes when saving form without payload.barcodes
    const existingSecondary = existingBarcodesInDb.filter((b) => !b.isPrimary);
    const existingPrimary = existingBarcodesInDb.find((b) => b.isPrimary);
    if (trimmedBarcodeInput) {
      preparedBarcodes = [
        {
          id: existingPrimary?.id || generateId(),
          code: trimmedBarcodeInput,
          symbology: inferBarcodeSymbology(trimmedBarcodeInput),
          description: existingPrimary?.description || 'الباركود الأساسي',
          status: existingPrimary?.status || 'current',
          isPrimary: true,
          ...(payload.barcodeExceptionReason?.trim()
            ? { exceptionReason: payload.barcodeExceptionReason.trim() }
            : existingPrimary?.exceptionReason
              ? { exceptionReason: existingPrimary.exceptionReason }
              : {}),
          createdAt: existingPrimary?.createdAt || now,
        },
        ...existingSecondary.filter((s) => s.code !== trimmedBarcodeInput),
      ];
    } else {
      preparedBarcodes = existingSecondary.map((s, idx) => ({
        ...s,
        isPrimary: idx === 0,
      }));
    }
  }

  const effectivePrimary =
    preparedBarcodes.find((b) => b.isPrimary && b.status === 'current') ||
    preparedBarcodes.find((b) => b.isPrimary) ||
    preparedBarcodes.find((b) => b.status === 'current') ||
    preparedBarcodes[0];
  const trimmedBarcode = effectivePrimary?.code || trimmedBarcodeInput;

  const fmtRichOpt = (v?: string): string | undefined => {
    const cleaned = cleanOptionalText(v);
    return cleaned ? formatRichHtmlEnglishText(cleaned) : undefined;
  };
  const fmtPlainOpt = (v?: string): string | undefined => {
    const cleaned = cleanOptionalText(v);
    return cleaned ? formatEnglishMedicalText(cleaned) : undefined;
  };

  const drugRecord: Drug = {
    id: drugId,
    categoryId: payload.categoryId,
    genericName: formatEnglishMedicalText(payload.genericName.trim()),
    brandName: formatEnglishMedicalText(payload.brandName.trim()),
    mechanismOfAction: formatRichHtmlEnglishText(payload.mechanismOfAction.trim()),
    indications: formatRichHtmlEnglishText(payload.indications.trim()),
    contraindications: formatRichHtmlEnglishText(payload.contraindications.trim()),
    sideEffects: formatRichHtmlEnglishText(payload.sideEffects.trim()),
    dosageForm: formatEnglishMedicalText(payload.dosageForm.trim()),
    strength: formatEnglishMedicalText(payload.strength.trim()),
    dosage: formatRichHtmlEnglishText(payload.dosage.trim()),
    administration: formatRichHtmlEnglishText(payload.administration.trim()),
    manufacturer: formatEnglishMedicalText(payload.manufacturer.trim()),
    countryOfOrigin: formatEnglishMedicalText(payload.countryOfOrigin.trim()),
    price: payload.price.trim(),
    currency: payload.currency.trim(),
    pharmacistNotes: formatRichHtmlEnglishText(payload.pharmacistNotes.trim()),
    barcode: trimmedBarcode,
    fullComposition: fmtRichOpt(payload.fullComposition),
    excipients: fmtRichOpt(payload.excipients),
    packSize: fmtPlainOpt(payload.packSize),
    adultDose: fmtRichOpt(payload.adultDose),
    pediatricDose: fmtRichOpt(payload.pediatricDose),
    weightBasedDose: fmtRichOpt(payload.weightBasedDose),
    geriatricDose: fmtRichOpt(payload.geriatricDose),
    renalDose: fmtRichOpt(payload.renalDose),
    hepaticDose: fmtRichOpt(payload.hepaticDose),
    dosingFrequency: fmtPlainOpt(payload.dosingFrequency),
    treatmentDuration: fmtPlainOpt(payload.treatmentDuration),
    maxDose: fmtPlainOpt(payload.maxDose),
    administrationInstructions: fmtRichOpt(payload.administrationInstructions),
    overdoseManagement: fmtRichOpt(payload.overdoseManagement),
    pharmacodynamics: fmtRichOpt(payload.pharmacodynamics),
    pharmacokinetics: fmtRichOpt(payload.pharmacokinetics),
    warningsAndPrecautions: fmtRichOpt(payload.warningsAndPrecautions),
    adverseReactions: fmtRichOpt(payload.adverseReactions),
    pregnancy: fmtRichOpt(payload.pregnancy),
    lactation: fmtRichOpt(payload.lactation),
    pediatricUse: fmtRichOpt(payload.pediatricUse),
    geriatricUse: fmtRichOpt(payload.geriatricUse),
    renalImpairment: fmtRichOpt(payload.renalImpairment),
    hepaticImpairment: fmtRichOpt(payload.hepaticImpairment),
    overdose: fmtRichOpt(payload.overdose),
    monitoringParameters: fmtRichOpt(payload.monitoringParameters),
    marketingCompany: fmtPlainOpt(payload.marketingCompany),
    packagingCompany: fmtPlainOpt(payload.packagingCompany),
    registrationNumber: cleanOptionalText(payload.registrationNumber),
    ...(effectiveGroupId ? { categoryGroupId: effectiveGroupId } : {}),
    ...(effectiveLinkedCategoryIds.length > 0 ? { linkedCategoryIds: effectiveLinkedCategoryIds } : {}),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  // Compute diff if editing
  const diffs: ChangeFieldDiff[] = [];
  if (existing) {
    const trackedFields: Array<keyof Drug> = [
      'genericName',
      'brandName',
      'categoryId',
      'dosageForm',
      'strength',
      'packSize',
      'dosage',
      'adultDose',
      'pediatricDose',
      'administration',
      'mechanismOfAction',
      'indications',
      'contraindications',
      'warningsAndPrecautions',
      'sideEffects',
      'manufacturer',
      'marketingCompany',
      'packagingCompany',
      'countryOfOrigin',
      'registrationNumber',
      'price',
      'pharmacistNotes',
      'barcode',
    ];
    for (const field of trackedFields) {
      const oldVal = String(existing[field] || '');
      const newVal = String(drugRecord[field] || '');
      if (oldVal !== newVal) {
        diffs.push({
          field: DRUG_FIELD_LABELS[field],
          oldValue: oldVal || '—',
          newValue: newVal || '—',
        });
      }
    }
  }

  await db.put('drugs', drugRecord);

  const syncBatch: Array<{
    entityType: SyncEntityType;
    entityId: string;
    action: SyncQueueAction;
    updatedAt: string;
    baseUpdatedAt?: string | null;
  }> = [
    {
      entityType: 'drugs',
      entityId: drugId,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: existing?.updatedAt || null,
    },
  ];

  // Sync ActiveIngredients
  const oldIngs = await db.getAllFromIndex('activeIngredients', 'by-drugId', drugId);
  const savedIngIds = new Set<string>();
  const ingTx = db.transaction('activeIngredients', 'readwrite');
  for (const old of oldIngs) {
    await ingTx.store.delete(old.id);
  }
  for (const ing of payload.ingredients) {
    if (!ing.name.trim()) continue;
    const ingId = ing.id || generateId();
    savedIngIds.add(ingId);
    const trimmedIngName = capitalizeFirstLetter(ing.name.trim());
    await ingTx.store.put({
      id: ingId,
      drugId,
      name: trimmedIngName,
      normalizedName: normalizeText(trimmedIngName),
      strength: ing.strength.trim(),
      unit: cleanOptionalText(ing.unit),
      percentage: cleanOptionalText(ing.percentage),
    });
    syncBatch.push({
      entityType: 'activeIngredients',
      entityId: ingId,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    });
  }
  await ingTx.done;
  for (const old of oldIngs) {
    if (!savedIngIds.has(old.id)) {
      syncBatch.push({
        entityType: 'activeIngredients',
        entityId: old.id,
        action: 'delete',
        updatedAt: now,
      });
    }
  }

  // Sync DrugInteractions
  const oldInts = await db.getAllFromIndex('drugInteractions', 'by-drugId', drugId);
  const savedIntIds = new Set<string>();
  const intTx = db.transaction('drugInteractions', 'readwrite');
  for (const old of oldInts) {
    await intTx.store.delete(old.id);
  }
  for (const inter of payload.interactions) {
    const desc =
      inter.description.trim() ||
      [inter.mechanism, inter.effect, inter.recommendation].filter(Boolean).join(' — ');
    if (!inter.interactingSubstance.trim() && !desc) continue;
    const intId = inter.id || generateId();
    savedIntIds.add(intId);
    await intTx.store.put({
      id: intId,
      drugId,
      interactingSubstance: inter.interactingSubstance.trim(),
      severity: inter.severity,
      description: desc,
      mechanism: cleanOptionalText(inter.mechanism),
      effect: cleanOptionalText(inter.effect),
      recommendation: cleanOptionalText(inter.recommendation),
      sourceName: cleanOptionalText(inter.sourceName),
      sourceUrl: cleanOptionalText(inter.sourceUrl),
    });
    syncBatch.push({
      entityType: 'drugInteractions',
      entityId: intId,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    });
  }
  await intTx.done;
  for (const old of oldInts) {
    if (!savedIntIds.has(old.id)) {
      syncBatch.push({
        entityType: 'drugInteractions',
        entityId: old.id,
        action: 'delete',
        updatedAt: now,
      });
    }
  }

  // Sync DrugImages
  const oldImgs = await db.getAllFromIndex('drugImages', 'by-drugId', drugId);
  const savedImgIds = new Set<string>();
  const imgTx = db.transaction('drugImages', 'readwrite');
  for (const old of oldImgs) {
    await imgTx.store.delete(old.id);
  }
  const hasPrimary = payload.images.some((img) => img.isPrimary);
  for (let i = 0; i < payload.images.length; i++) {
    const img = payload.images[i];
    const imgId = img.id || generateId();
    savedImgIds.add(imgId);
    await imgTx.store.put({
      id: imgId,
      drugId,
      category: img.category,
      caption: img.caption.trim(),
      blob: img.blob,
      mimeType: img.mimeType || img.blob.type || 'image/jpeg',
      isPrimary: hasPrimary ? img.isPrimary : i === 0,
      order: i,
      ...(img.enhancedFromImageId ? { enhancedFromImageId: img.enhancedFromImageId } : {}),
      ...(img.studioPreset ? { studioPreset: img.studioPreset } : {}),
      createdAt: img.createdAt || now,
    });
    syncBatch.push({
      entityType: 'drugImages',
      entityId: imgId,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    });
  }
  await imgTx.done;
  for (const old of oldImgs) {
    if (!savedImgIds.has(old.id)) {
      syncBatch.push({
        entityType: 'drugImages',
        entityId: old.id,
        action: 'delete',
        updatedAt: now,
      });
    }
  }

  // Sync DrugBarcodes
  const savedBarcodeIds = new Set<string>();
  const bcTx = db.transaction('drugBarcodes', 'readwrite');
  for (const old of existingBarcodesInDb) {
    await bcTx.store.delete(old.id);
  }
  for (const bc of preparedBarcodes) {
    savedBarcodeIds.add(bc.id);
    const oldMatch = existingBarcodesInDb.find((o) => o.id === bc.id);
    await bcTx.store.put({
      id: bc.id,
      drugId,
      code: bc.code,
      symbology: bc.symbology,
      description: bc.description,
      status: bc.status,
      isPrimary: bc.isPrimary,
      ...(bc.exceptionReason ? { exceptionReason: bc.exceptionReason } : {}),
      createdAt: bc.createdAt || now,
      updatedAt: now,
    });
    syncBatch.push({
      entityType: 'drugBarcodes',
      entityId: bc.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: oldMatch?.updatedAt || null,
    });
  }
  await bcTx.done;
  for (const old of existingBarcodesInDb) {
    if (!savedBarcodeIds.has(old.id)) {
      syncBatch.push({
        entityType: 'drugBarcodes',
        entityId: old.id,
        action: 'delete',
        updatedAt: now,
      });
    }
  }

  // Sync Alternatives if provided
  if (payload.linkedAlternativeIds) {
    const existingAsA = await db.getAllFromIndex('alternatives', 'by-drugId', drugId);
    const existingAsB = await db.getAllFromIndex('alternatives', 'by-alternativeDrugId', drugId);
    const currentPartnerIds = new Set<string>([
      ...existingAsA.map((a) => a.alternativeDrugId),
      ...existingAsB.map((b) => b.drugId),
    ]);
    const desiredMap = new Map<string, AlternativeMatchType>(
      payload.linkedAlternativeIds
        .filter((x) => x.drugId !== drugId)
        .map((x) => [x.drugId, x.matchType])
    );

    // Unlink removed ones
    for (const oldPartnerId of currentPartnerIds) {
      if (!desiredMap.has(oldPartnerId)) {
        await unlinkAlternatives(drugId, oldPartnerId, false);
      }
    }
    // Link newly added ones
    for (const [partnerId, matchType] of desiredMap.entries()) {
      if (!currentPartnerIds.has(partnerId)) {
        await linkAlternatives(drugId, partnerId, matchType, '', false);
      }
    }
  }

  const displayName = drugRecord.brandName || drugRecord.genericName || 'دواء';
  const historyEntry: ChangeHistoryEntry = {
    id: generateId(),
    entityType: 'drug',
    entityId: drugId,
    entityName: displayName,
    action: existing ? 'update' : 'create',
    summary: existing
      ? `تم تحديث بيانات الدواء "${displayName}" (${diffs.length} تعديلات)`
      : `تمت إضافة دواء جديد: ${displayName}`,
    changes: diffs.length > 0 ? diffs : undefined,
    timestamp: now,
  };
  await db.put('changeHistory', historyEntry);
  syncBatch.push({
    entityType: 'changeHistory',
    entityId: historyEntry.id,
    action: 'upsert',
    updatedAt: now,
    baseUpdatedAt: null,
  });

  await queueSyncEntries(syncBatch);

    if (prevDrugSnapshot && !isUndoSuspended()) {
      const nextDrugSnapshot = await captureFullDrugSnapshot(db, drugId);
      if (nextDrugSnapshot) {
        pushDbUndoEntry({
          label: `تعديل الدواء "${displayName}"`,
          undo: async () => {
            await restoreFullDrugSnapshot(prevDrugSnapshot);
          },
          redo: async () => {
            await restoreFullDrugSnapshot(nextDrugSnapshot);
          },
        });
      }
    }

    return drugId;
  });
}

/**
 * Links an existing single drug record to one or more additional categories
 * WITHOUT creating any duplicate drug records, images, or attachments.
 */
export async function linkDrugToCategories(
  drugId: string,
  targetCategoryIds: string[]
): Promise<{ linkedCount: number; alreadyLinkedCount: number; categoryIds: string[] }> {
  return withDrugSaveMutex(async () => {
    const db = await getDB();
    const drug = await db.get('drugs', drugId);
    if (!drug) {
      throw new Error('لم يتم العثور على ملف الدواء المطلوب ربطه.');
    }

    const cleanedTargets = Array.from(
      new Set(
        targetCategoryIds
          .map((id) => (typeof id === 'string' ? id.trim() : ''))
          .filter(Boolean)
      )
    );
    if (cleanedTargets.length === 0) {
      throw new Error('يرجى اختيار تصنيف واحد على الأقل للربط.');
    }

    const allCategories = await db.getAll('categories');
    const validCatMap = new Map(allCategories.map((c) => [c.id, c]));
    for (const cid of cleanedTargets) {
      if (!validCatMap.has(cid)) {
        throw new Error('أحد التصنيفات المختارة لم يعد موجوداً.');
      }
    }

    const existingCats = new Set(getAllDrugCategoryIds(drug));
    const newlyAdded = cleanedTargets.filter((cid) => !existingCats.has(cid));
    const alreadyLinkedCount = cleanedTargets.length - newlyAdded.length;

    if (newlyAdded.length === 0) {
      return {
        linkedCount: 0,
        alreadyLinkedCount,
        categoryIds: Array.from(existingCats),
      };
    }

    let nextPrimary = (drug.categoryId || '').trim() || null;
    const pool = [...(drug.linkedCategoryIds || [])];
    for (const cid of newlyAdded) {
      if (!nextPrimary) {
        nextPrimary = cid;
      } else {
        pool.push(cid);
      }
    }
    const nextLinked = normalizeLinkedCategoryIds(nextPrimary, pool);
    const now = new Date().toISOString();
    const updated: Drug = {
      ...drug,
      categoryId: nextPrimary,
      updatedAt: now,
    };
    if (nextLinked.length > 0) {
      updated.linkedCategoryIds = nextLinked;
    } else {
      delete updated.linkedCategoryIds;
    }

    await db.put('drugs', updated);

    const addedNames = newlyAdded
      .map((cid) => {
        const c = validCatMap.get(cid);
        return (c?.nameAr || c?.nameEn || '').trim();
      })
      .filter(Boolean)
      .join('، ');
    const drugLabel = drug.brandName || drug.genericName || 'دواء';
    const historyEntry: ChangeHistoryEntry = {
      id: generateId(),
      entityType: 'drug',
      entityId: drug.id,
      entityName: drugLabel,
      action: 'link',
      summary: `تم ربط الدواء «${drugLabel}» بتصنيفات إضافية (${newlyAdded.length}): ${addedNames || newlyAdded.join('، ')} دون تكرار البيانات أو الصور.`,
      timestamp: now,
    };
    await db.put('changeHistory', historyEntry);

    await queueSyncEntries([
      {
        entityType: 'drugs',
        entityId: drug.id,
        action: 'upsert',
        updatedAt: now,
        baseUpdatedAt: drug.updatedAt,
      },
      {
        entityType: 'changeHistory',
        entityId: historyEntry.id,
        action: 'upsert',
        updatedAt: now,
        baseUpdatedAt: null,
      },
    ]);

    return {
      linkedCount: newlyAdded.length,
      alreadyLinkedCount,
      categoryIds: getAllDrugCategoryIds(updated),
    };
  });
}

/**
 * Unlinks a drug from ONLY the given single categoryId.
 * Strictly independent per-drug & per-category:
 * - NEVER deletes the drug, its images, attachments, or barcodes.
 * - NEVER removes the drug from any other linked category or sibling category.
 * - If removing the primary category, promotes the first remaining linked category to primary.
 * - If removing the last remaining category, leaves the drug unassigned (`categoryId: null`).
 */
export async function unlinkDrugFromCategory(
  drugId: string,
  categoryId: string
): Promise<{
  remainingCategoryIds: string[];
  nextPrimaryCategoryId: string | null;
  removedCategoryIds: string[];
}> {
  return withDrugSaveMutex(async () => {
    const db = await getDB();
    const drug = await db.get('drugs', drugId);
    if (!drug) {
      throw new Error('لم يتم العثور على ملف الدواء.');
    }

    const targetId = (categoryId || '').trim();
    if (!targetId) {
      return {
        remainingCategoryIds: getAllDrugCategoryIds(drug),
        nextPrimaryCategoryId: drug.categoryId || null,
        removedCategoryIds: [],
      };
    }

    const directCats = getAllDrugCategoryIds(drug);
    if (!directCats.includes(targetId)) {
      return {
        remainingCategoryIds: directCats,
        nextPrimaryCategoryId: drug.categoryId || null,
        removedCategoryIds: [],
      };
    }

    const allCategories = await db.getAll('categories');
    const remaining = directCats.filter((cid) => cid !== targetId);
    const nextPrimary = remaining.length > 0 ? remaining[0] : null;
    const nextLinked = normalizeLinkedCategoryIds(nextPrimary, remaining.slice(1));
    const now = new Date().toISOString();

    const updated: Drug = {
      ...drug,
      categoryId: nextPrimary,
      updatedAt: now,
    };
    if (nextLinked.length > 0) {
      updated.linkedCategoryIds = nextLinked;
    } else {
      delete updated.linkedCategoryIds;
    }

    await db.put('drugs', updated);

    const targetCat = allCategories.find((c) => c.id === targetId);
    const catLabel = (targetCat?.nameAr || targetCat?.nameEn || targetId).trim();
    const drugLabel = drug.brandName || drug.genericName || 'دواء';
    const historyEntry: ChangeHistoryEntry = {
      id: generateId(),
      entityType: 'drug',
      entityId: drug.id,
      entityName: drugLabel,
      action: 'unlink',
      summary:
        remaining.length === 0
          ? `تمت إزالة الدواء «${drugLabel}» من تصنيف «${catLabel}» فقط وأصبح غير مصنف دون حذف ملفه أو صوره.`
          : `تمت إزالة الدواء «${drugLabel}» من تصنيف «${catLabel}» فقط مع إبقائه مرتبطاً بـ ${remaining.length} تصنيف آخر.`,
      timestamp: now,
    };
    await db.put('changeHistory', historyEntry);

    await queueSyncEntries([
      {
        entityType: 'drugs',
        entityId: drug.id,
        action: 'upsert',
        updatedAt: now,
        baseUpdatedAt: drug.updatedAt,
      },
      {
        entityType: 'changeHistory',
        entityId: historyEntry.id,
        action: 'upsert',
        updatedAt: now,
        baseUpdatedAt: null,
      },
    ]);

    return {
      remainingCategoryIds: remaining,
      nextPrimaryCategoryId: nextPrimary,
      removedCategoryIds: [targetId],
    };
  });
}

/**
 * Atomically links ONLY the explicitly selected drugIds to a single targetCategoryId.
 * Strictly selective:
 * - Reuses each drug's single original Drug.id (zero drug/image/attachment duplication).
 * - Never touches any drug NOT present in `drugIds`.
 * - Skips drugs already linked to `targetCategoryId`.
 */
export async function linkMultipleDrugsToCategory(
  drugIds: string[],
  targetCategoryId: string
): Promise<{
  linkedCount: number;
  alreadyLinkedCount: number;
  updatedDrugIds: string[];
}> {
  const uniqueDrugIds = Array.from(
    new Set(
      (drugIds || [])
        .map((id) => (typeof id === 'string' ? id.trim() : ''))
        .filter(Boolean)
    )
  );
  const targetId = (targetCategoryId || '').trim();
  if (!targetId) {
    throw new Error('يرجى اختيار التصنيف المستهدف أولاً.');
  }
  if (uniqueDrugIds.length === 0) {
    return { linkedCount: 0, alreadyLinkedCount: 0, updatedDrugIds: [] };
  }

  return withDrugSaveMutex(async () => {
    const db = await getDB();
    const targetCat = await db.get('categories', targetId);
    if (!targetCat) {
      throw new Error('التصنيف المستهدف لم يعد موجوداً.');
    }

    const now = new Date().toISOString();
    const updates: Array<{ before: Drug; after: Drug }> = [];
    let alreadyLinkedCount = 0;

    for (const did of uniqueDrugIds) {
      const drug = await db.get('drugs', did);
      if (!drug) continue;
      const existingCats = getAllDrugCategoryIds(drug);
      if (existingCats.includes(targetId)) {
        alreadyLinkedCount += 1;
        continue;
      }
      const nextPrimary = (drug.categoryId || '').trim() || targetId;
      const nextLinked = normalizeLinkedCategoryIds(
        nextPrimary,
        nextPrimary === targetId
          ? drug.linkedCategoryIds || []
          : [...(drug.linkedCategoryIds || []), targetId]
      );
      const after: Drug = {
        ...drug,
        categoryId: nextPrimary,
        updatedAt: now,
      };
      if (nextLinked.length > 0) {
        after.linkedCategoryIds = nextLinked;
      } else {
        delete after.linkedCategoryIds;
      }
      updates.push({ before: drug, after });
    }

    if (updates.length > 0) {
      const catLabel = (targetCat.nameAr || targetCat.nameEn || targetId).trim();
      const historyEntry: ChangeHistoryEntry = {
        id: generateId(),
        entityType: 'category',
        entityId: targetId,
        entityName: catLabel,
        action: 'link',
        summary: `تم ربط ${updates.length} ${updates.length === 1 ? 'دواء محدد' : 'أدوية محددة'} بتصنيف «${catLabel}» بشكل انتقائي دون تكرار البيانات أو الصور.`,
        timestamp: now,
      };

      const tx = db.transaction(['drugs', 'changeHistory'], 'readwrite');
      for (const u of updates) {
        await tx.objectStore('drugs').put(u.after);
      }
      await tx.objectStore('changeHistory').put(historyEntry);
      await tx.done;

      await queueSyncEntries([
        ...updates.map((u) => ({
          entityType: 'drugs' as const,
          entityId: u.after.id,
          action: 'upsert' as const,
          updatedAt: now,
          baseUpdatedAt: u.before.updatedAt,
        })),
        {
          entityType: 'changeHistory',
          entityId: historyEntry.id,
          action: 'upsert',
          updatedAt: now,
          baseUpdatedAt: null,
        },
      ]);
    }

    return {
      linkedCount: updates.length,
      alreadyLinkedCount,
      updatedDrugIds: updates.map((u) => u.after.id),
    };
  });
}

/**
 * Links two EXISTING independent categories via a shared `linkGroupId` (category metadata only).
 * Does NOT copy, transfer, or auto-sync any drugs between them — drug linking is strictly selective.
 */
export async function linkExistingCategories(
  sourceCategoryId: string,
  targetCategoryId: string
): Promise<{ linkGroupId: string; memberCategoryIds: string[]; updatedCount: number }> {
  return withDrugSaveMutex(async () => {
    const db = await getDB();
    const allCategories = await db.getAll('categories');
    const source = allCategories.find((c) => c.id === sourceCategoryId);
    const target = allCategories.find((c) => c.id === targetCategoryId);
    if (!source || !target) {
      throw new Error('أحد التصنيفين المختارين غير موجود.');
    }
    if (source.id === target.id) {
      throw new Error('لا يمكن ربط التصنيف بنفسه.');
    }

    const srcGroup = (source.linkGroupId || '').trim();
    const dstGroup = (target.linkGroupId || '').trim();
    const canonicalGroupId = srcGroup || dstGroup || `clnk-${generateId()}`;

    const affected = new Set<string>([
      ...getLinkedGroupCategoryIds(source.id, allCategories),
      ...getLinkedGroupCategoryIds(target.id, allCategories),
    ]);
    for (const c of allCategories) {
      const g = (c.linkGroupId || '').trim();
      if ((srcGroup && g === srcGroup) || (dstGroup && g === dstGroup)) {
        affected.add(c.id);
      }
    }

    const now = new Date().toISOString();
    const updates: Array<{ before: Category; after: Category }> = [];
    for (const c of allCategories) {
      if (!affected.has(c.id)) continue;
      if ((c.linkGroupId || '').trim() === canonicalGroupId) continue;
      updates.push({
        before: { ...c },
        after: {
          ...c,
          linkGroupId: canonicalGroupId,
          updatedAt: now,
        },
      });
    }

    if (updates.length > 0) {
      const tx = db.transaction('categories', 'readwrite');
      for (const u of updates) {
        await tx.store.put(u.after);
      }
      await tx.done;

      const srcLabel = (source.nameAr || source.nameEn || source.id).trim();
      const dstLabel = (target.nameAr || target.nameEn || target.id).trim();
      const historyEntry: ChangeHistoryEntry = {
        id: generateId(),
        entityType: 'category',
        entityId: source.id,
        entityName: srcLabel,
        action: 'link',
        summary: `تم ربط بيانات التصنيف «${srcLabel}» و«${dstLabel}» بشكل مستقل عن الأدوية دون نقل أو مزامنة جميع الأدوية تلقائياً.`,
        timestamp: now,
      };
      await db.put('changeHistory', historyEntry);

      await queueSyncEntries([
        ...updates.map((u) => ({
          entityType: 'categories' as const,
          entityId: u.after.id,
          action: 'upsert' as const,
          updatedAt: now,
          baseUpdatedAt: u.before.updatedAt,
        })),
        {
          entityType: 'changeHistory',
          entityId: historyEntry.id,
          action: 'upsert',
          updatedAt: now,
          baseUpdatedAt: null,
        },
      ]);
    }

    return {
      linkGroupId: canonicalGroupId,
      memberCategoryIds: Array.from(affected),
      updatedCount: updates.length,
    };
  });
}

/**
 * Disconnects a single category from its continuous `linkGroupId`.
 * If only one sibling remains in that group, clears the singleton `linkGroupId` on it too.
 * NEVER deletes any drug or image.
 */
export async function unlinkCategoryFromLinkGroup(
  categoryId: string
): Promise<{
  unlinked: boolean;
  remainingSiblingCount: number;
  preservedDrugsCount: number;
  updatedDrugIds: string[];
}> {
  return withDrugSaveMutex(async () => {
    const db = await getDB();
    const [allCategories, allDrugs] = await Promise.all([
      db.getAll('categories'),
      db.getAll('drugs'),
    ]);
    const target = allCategories.find((c) => c.id === categoryId);
    if (!target) {
      return {
        unlinked: false,
        remainingSiblingCount: 0,
        preservedDrugsCount: 0,
        updatedDrugIds: [],
      };
    }

    const now = new Date().toISOString();
    const snapshot = computeUnlinkCategorySnapshot(categoryId, allCategories, allDrugs, now);
    if (!snapshot.unlinked) {
      return {
        unlinked: false,
        remainingSiblingCount: 0,
        preservedDrugsCount: 0,
        updatedDrugIds: [],
      };
    }

    const stampedDrugs = snapshot.updatedDrugs.map((u) => ({
      before: u.before,
      after: {
        ...u.after,
        updatedAt: now,
      },
    }));

    const targetLabel = (target.nameAr || target.nameEn || target.id).trim();
    const preservedCount = stampedDrugs.length;
    const historyEntry: ChangeHistoryEntry = {
      id: generateId(),
      entityType: 'category',
      entityId: target.id,
      entityName: targetLabel,
      action: 'unlink',
      summary: `تم فك ارتباط التصنيف «${targetLabel}» دون حذف أي دواء أو فك أي ارتباط فردي للأدوية المرتبطة بالتصنيفين.`,
      timestamp: now,
    };

    const tx = db.transaction(['categories', 'drugs', 'changeHistory'], 'readwrite');
    for (const u of snapshot.updatedCategories) {
      await tx.objectStore('categories').put(u.after);
    }
    for (const u of stampedDrugs) {
      await tx.objectStore('drugs').put(u.after);
    }
    await tx.objectStore('changeHistory').put(historyEntry);
    await tx.done;

    await queueSyncEntries([
      ...snapshot.updatedCategories.map((u) => ({
        entityType: 'categories' as const,
        entityId: u.after.id,
        action: 'upsert' as const,
        updatedAt: now,
        baseUpdatedAt: u.before.updatedAt,
      })),
      ...stampedDrugs.map((u) => ({
        entityType: 'drugs' as const,
        entityId: u.after.id,
        action: 'upsert' as const,
        updatedAt: now,
        baseUpdatedAt: u.before.updatedAt,
      })),
      {
        entityType: 'changeHistory',
        entityId: historyEntry.id,
        action: 'upsert',
        updatedAt: now,
        baseUpdatedAt: null,
      },
    ]);

    return {
      unlinked: true,
      remainingSiblingCount: snapshot.remainingSiblingIds.length,
      preservedDrugsCount: preservedCount,
      updatedDrugIds: stampedDrugs.map((u) => u.after.id),
    };
  });
}

/**
 * Activates continuous `linkGroupId` on one or more approved legacy linked category groups.
 * NEVER modifies or deletes any drug record, image, or attachment.
 */
export async function activateLegacyCategoryLinks(
  groups: Array<{ categoryIds: string[]; linkGroupId?: string | null }>
): Promise<{ activatedGroupsCount: number; updatedCategoriesCount: number }> {
  return withDrugSaveMutex(async () => {
    const db = await getDB();
    const allCategories = await db.getAll('categories');
    const byId = new Map(allCategories.map((c) => [c.id, c]));
    const now = new Date().toISOString();

    const updatesMap = new Map<string, { before: Category; after: Category }>();
    let activatedGroupsCount = 0;

    for (const grp of groups) {
      const validIds = Array.from(new Set(grp.categoryIds.filter((id) => byId.has(id))));
      if (validIds.length < 2) continue;
      // Preserve an existing group ID from any member if present, else reuse provided or create fresh
      const existingGids = validIds
        .map((id) => (byId.get(id)?.linkGroupId || '').trim())
        .filter(Boolean);
      const canonicalGid =
        existingGids[0] || (grp.linkGroupId || '').trim() || `clnk-${generateId()}`;

      // Include any existing siblings of those group IDs so linking stays transitive
      const expanded = new Set<string>(validIds);
      for (const c of allCategories) {
        const g = (c.linkGroupId || '').trim();
        if (g && existingGids.includes(g)) expanded.add(c.id);
      }

      let groupChanged = false;
      for (const id of expanded) {
        const cat = byId.get(id);
        if (!cat) continue;
        if ((cat.linkGroupId || '').trim() === canonicalGid) continue;
        const prev = updatesMap.get(id);
        const before = prev ? prev.before : { ...cat };
        const after: Category = { ...cat, linkGroupId: canonicalGid, updatedAt: now };
        updatesMap.set(id, { before, after });
        byId.set(id, after);
        groupChanged = true;
      }
      if (groupChanged) activatedGroupsCount += 1;
    }

    const updates = Array.from(updatesMap.values());
    if (updates.length === 0) {
      return { activatedGroupsCount: 0, updatedCategoriesCount: 0 };
    }

    const tx = db.transaction('categories', 'readwrite');
    for (const u of updates) {
      await tx.store.put(u.after);
    }
    await tx.done;

    const historyEntry: ChangeHistoryEntry = {
      id: generateId(),
      entityType: 'category',
      entityId: updates[0].after.id,
      entityName: 'الروابط المستمرة للتصنيفات',
      action: 'link',
      summary: `تم تفعيل التحديث المستمر لـ ${activatedGroupsCount} مجموعة تصنيفات مرتبطة (${updates.length} تصنيف) دون حذف أو تكرار أي دواء.`,
      timestamp: now,
    };
    await db.put('changeHistory', historyEntry);

    await queueSyncEntries([
      ...updates.map((u) => ({
        entityType: 'categories' as const,
        entityId: u.after.id,
        action: 'upsert' as const,
        updatedAt: now,
        baseUpdatedAt: u.before.updatedAt,
      })),
      {
        entityType: 'changeHistory',
        entityId: historyEntry.id,
        action: 'upsert',
        updatedAt: now,
        baseUpdatedAt: null,
      },
    ]);

    return { activatedGroupsCount, updatedCategoriesCount: updates.length };
  });
}

/**
 * Lightweight, safe auto-upgrade for legacy linked category pairs whose drug sets are
 * already 100% IDENTICAL (`legacy_exact`). Pairs with content differences are NEVER
 * modified silently — they are returned for explicit user preview & approval.
 */
export async function autoUpgradeExactLegacyCategoryLinks(): Promise<number> {
  // Disabled intentionally: category-level bulk linkGroupId auto-upgrading must never
  // modify user links automatically. Existing links are surfaced read-only for explicit review.
  return 0;
}

/**
 * Legacy helper: creates a completely independent, full, lossless copy of an existing drug record inside a
 * different category. Retained for backward compatibility; new UI actions use `linkDrugToCategories`.
 */
export async function cloneDrugToCategory(
  sourceDrugId: string,
  targetCategoryId: string | null
): Promise<string> {
  return withDrugSaveMutex(async () => {
    const db = await getDB();
    const source = await db.get('drugs', sourceDrugId);
    if (!source) {
      throw new Error('لم يتم العثور على الدواء الأصلي المراد نسخه.');
    }

    const normalizedTargetCat = targetCategoryId || null;
    if ((source.categoryId || null) === normalizedTargetCat) {
      throw new Error('لا يمكن نسخ الدواء إلى نفس التصنيف الموجود فيه حالياً.');
    }

    const groupId = (source.categoryGroupId || '').trim() || `grp-${generateId()}`;

    // Prevent unintended duplicates inside the target category for the same drug group
    const allDrugs = await db.getAll('drugs');
    const existingInTarget = allDrugs.find(
      (d) =>
        (d.categoryId || null) === normalizedTargetCat &&
        (d.id === source.id ||
          ((d.categoryGroupId || '').trim() && (d.categoryGroupId || '').trim() === groupId))
    );
    if (existingInTarget) {
      const catName = normalizedTargetCat ? (await db.get('categories', normalizedTargetCat))?.nameAr : 'غير مصنف';
      throw new Error(
        `توجد نسخة من هذا الدواء بالفعل داخل تصنيف "${catName || 'المحدد'}".`
      );
    }

    const now = new Date().toISOString();
    const newDrugId = generateId();
    const syncBatch: Array<{
      entityType: SyncEntityType;
      entityId: string;
      action: SyncQueueAction;
      updatedAt: string;
      baseUpdatedAt?: string | null;
    }> = [];

    // Ensure the source drug carries the internal immutable group reference ONLY
    // (zero modification to any clinical text, image, barcode, note, or interaction).
    if (!(source.categoryGroupId || '').trim()) {
      const updatedSource: Drug = {
        ...source,
        categoryGroupId: groupId,
        updatedAt: now,
      };
      await db.put('drugs', updatedSource);
      syncBatch.push({
        entityType: 'drugs',
        entityId: source.id,
        action: 'upsert',
        updatedAt: now,
        baseUpdatedAt: source.updatedAt || null,
      });
    }

    // Read all source sub-records in parallel (raw Blobs are copied losslessly without re-encoding)
    const [
      srcIngs,
      srcImgs,
      srcBarcodes,
      srcInts,
      srcAltA,
      srcAltB,
      srcNotes,
      srcRefs,
      srcTrans,
      srcSfdaMeta,
      srcEnSections,
      targetCatObj,
      sourceCatObj,
    ] = await Promise.all([
      db.getAllFromIndex('activeIngredients', 'by-drugId', source.id),
      db.getAllFromIndex('drugImages', 'by-drugId', source.id),
      db.getAllFromIndex('drugBarcodes', 'by-drugId', source.id),
      db.getAllFromIndex('drugInteractions', 'by-drugId', source.id),
      db.getAllFromIndex('alternatives', 'by-drugId', source.id),
      db.getAllFromIndex('alternatives', 'by-alternativeDrugId', source.id),
      db.getAllFromIndex('notes', 'by-drugId', source.id),
      db.getAllFromIndex('medicalReferences', 'by-drugId', source.id),
      db.getAllFromIndex('drugTranslations', 'by-drugId', source.id),
      db.get('syncMeta', `drug_sfda_meta_${source.id}`),
      db.get('syncMeta', `drug_leaflet_en_${source.id}`),
      normalizedTargetCat ? db.get('categories', normalizedTargetCat) : Promise.resolve(undefined),
      source.categoryId ? db.get('categories', source.categoryId) : Promise.resolve(undefined),
    ]);

    // 1. Standalone full Drug record copy
    const clonedDrug: Drug = {
      ...source,
      id: newDrugId,
      categoryId: normalizedTargetCat,
      categoryGroupId: groupId,
      createdAt: now,
      updatedAt: now,
    };
    await db.put('drugs', clonedDrug);
    syncBatch.push({
      entityType: 'drugs',
      entityId: newDrugId,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    });

    // 2. Active ingredients (fresh IDs)
    if (srcIngs.length > 0) {
      const tx = db.transaction('activeIngredients', 'readwrite');
      for (const ing of srcIngs) {
        const newId = generateId();
        await tx.store.put({
          ...ing,
          id: newId,
          drugId: newDrugId,
        });
        syncBatch.push({
          entityType: 'activeIngredients',
          entityId: newId,
          action: 'upsert',
          updatedAt: now,
          baseUpdatedAt: null,
        });
      }
      await tx.done;
    }

    // 3. Images (lossless Blob clone, remapped enhancedFromImageId)
    if (srcImgs.length > 0) {
      const imageIdMap = new Map<string, string>();
      for (const img of srcImgs) {
        imageIdMap.set(img.id, generateId());
      }
      const tx = db.transaction('drugImages', 'readwrite');
      for (const img of srcImgs) {
        const newImgId = imageIdMap.get(img.id)!;
        const mime = img.mimeType || img.blob.type || 'image/jpeg';
        const clonedBlob = img.blob.slice(0, img.blob.size, mime);
        const mappedEnhancedFrom = img.enhancedFromImageId
          ? imageIdMap.get(img.enhancedFromImageId) || img.enhancedFromImageId
          : undefined;
        await tx.store.put({
          ...img,
          id: newImgId,
          drugId: newDrugId,
          blob: clonedBlob,
          mimeType: mime,
          ...(mappedEnhancedFrom ? { enhancedFromImageId: mappedEnhancedFrom } : {}),
          createdAt: now,
        });
        syncBatch.push({
          entityType: 'drugImages',
          entityId: newImgId,
          action: 'upsert',
          updatedAt: now,
          baseUpdatedAt: null,
        });
      }
      await tx.done;
    }

    // 4. Barcodes (fresh independent IDs, preserving exact codes & primary flag)
    if (srcBarcodes.length > 0) {
      const tx = db.transaction('drugBarcodes', 'readwrite');
      for (const bc of srcBarcodes) {
        const newBcId = generateId();
        await tx.store.put({
          ...bc,
          id: newBcId,
          drugId: newDrugId,
          createdAt: now,
          updatedAt: now,
        });
        syncBatch.push({
          entityType: 'drugBarcodes',
          entityId: newBcId,
          action: 'upsert',
          updatedAt: now,
          baseUpdatedAt: null,
        });
      }
      await tx.done;
    }

    // 5. Drug interactions (fresh independent IDs)
    if (srcInts.length > 0) {
      const tx = db.transaction('drugInteractions', 'readwrite');
      for (const inter of srcInts) {
        const newIntId = generateId();
        await tx.store.put({
          ...inter,
          id: newIntId,
          drugId: newDrugId,
        });
        syncBatch.push({
          entityType: 'drugInteractions',
          entityId: newIntId,
          action: 'upsert',
          updatedAt: now,
          baseUpdatedAt: null,
        });
      }
      await tx.done;
    }

    // 6. Alternatives (fresh independent AlternativeLink entries to same partners, no self-link)
    const partnerMap = new Map<string, AlternativeLink>();
    for (const link of srcAltA) {
      if (link.alternativeDrugId && link.alternativeDrugId !== source.id && link.alternativeDrugId !== newDrugId) {
        if (!partnerMap.has(link.alternativeDrugId)) partnerMap.set(link.alternativeDrugId, link);
      }
    }
    for (const link of srcAltB) {
      if (link.drugId && link.drugId !== source.id && link.drugId !== newDrugId) {
        if (!partnerMap.has(link.drugId)) partnerMap.set(link.drugId, link);
      }
    }
    if (partnerMap.size > 0) {
      const tx = db.transaction('alternatives', 'readwrite');
      for (const [partnerId, srcLink] of partnerMap.entries()) {
        const newLinkId = generateId();
        await tx.store.put({
          id: newLinkId,
          drugId: newDrugId,
          alternativeDrugId: partnerId,
          matchType: srcLink.matchType,
          notes: srcLink.notes,
          createdAt: now,
        });
        syncBatch.push({
          entityType: 'alternatives',
          entityId: newLinkId,
          action: 'upsert',
          updatedAt: now,
          baseUpdatedAt: null,
        });
      }
      await tx.done;
    }

    // 7. Pharmacist notes & note attachments (fresh IDs + lossless Blob clone)
    if (srcNotes.length > 0) {
      const noteAttGroups = await Promise.all(
        srcNotes.map(async (n) => ({
          note: n,
          attachments: await db.getAllFromIndex('noteAttachments', 'by-noteId', n.id),
        }))
      );
      const noteTx = db.transaction('notes', 'readwrite');
      const attTx = db.transaction('noteAttachments', 'readwrite');
      for (const { note, attachments } of noteAttGroups) {
        const newNoteId = generateId();
        await noteTx.store.put({
          ...note,
          id: newNoteId,
          drugId: newDrugId,
          createdAt: now,
          updatedAt: now,
        });
        syncBatch.push({
          entityType: 'notes',
          entityId: newNoteId,
          action: 'upsert',
          updatedAt: now,
          baseUpdatedAt: null,
        });
        for (const att of attachments) {
          const newAttId = generateId();
          const mime = att.mimeType || att.blob.type || 'application/octet-stream';
          await attTx.store.put({
            ...att,
            id: newAttId,
            noteId: newNoteId,
            blob: att.blob.slice(0, att.blob.size, mime),
            mimeType: mime,
            createdAt: now,
          });
          syncBatch.push({
            entityType: 'noteAttachments',
            entityId: newAttId,
            action: 'upsert',
            updatedAt: now,
            baseUpdatedAt: null,
          });
        }
      }
      await noteTx.done;
      await attTx.done;
    }

    // 8. Medical references (fresh independent IDs)
    if (srcRefs.length > 0) {
      const tx = db.transaction('medicalReferences', 'readwrite');
      for (const ref of srcRefs) {
        const newRefId = generateId();
        await tx.store.put({
          ...ref,
          id: newRefId,
          drugId: newDrugId,
          createdAt: now,
          updatedAt: now,
        });
        syncBatch.push({
          entityType: 'medicalReferences',
          entityId: newRefId,
          action: 'upsert',
          updatedAt: now,
          baseUpdatedAt: null,
        });
      }
      await tx.done;
    }

    // 9. Saved field translations (fresh independent IDs)
    if (srcTrans.length > 0) {
      const tx = db.transaction('drugTranslations', 'readwrite');
      for (const tr of srcTrans) {
        const safeFieldKey = (tr.fieldKey || 'field').replace(/[^a-zA-Z0-9_-]/g, '_');
        const newTransId = `${newDrugId}__${safeFieldKey}`;
        await tx.store.put({
          ...tr,
          id: newTransId,
          drugId: newDrugId,
          previousVersions: Array.isArray(tr.previousVersions)
            ? tr.previousVersions.map((v) => ({ ...v }))
            : undefined,
          createdAt: now,
          updatedAt: now,
        });
        syncBatch.push({
          entityType: 'drugTranslations',
          entityId: newTransId,
          action: 'upsert',
          updatedAt: now,
          baseUpdatedAt: null,
        });
      }
      await tx.done;
    }

    // 10. Per-drug local metadata clones (SFDA price history & bilingual leaflet JSON)
    if (srcSfdaMeta?.value) {
      await db.put('syncMeta', {
        key: `drug_sfda_meta_${newDrugId}`,
        value: JSON.parse(JSON.stringify(srcSfdaMeta.value)),
        updatedAt: now,
      });
    }
    if (srcEnSections?.value) {
      await db.put('syncMeta', {
        key: `drug_leaflet_en_${newDrugId}`,
        value: JSON.parse(JSON.stringify(srcEnSections.value)),
        updatedAt: now,
      });
    }

    // 11. Change history record
    const displayName = clonedDrug.brandName || clonedDrug.genericName || 'دواء';
    const srcCatLabel = sourceCatObj?.nameAr || sourceCatObj?.nameEn || 'غير مصنف';
    const dstCatLabel = targetCatObj?.nameAr || targetCatObj?.nameEn || 'غير مصنف';
    const historyEntry: ChangeHistoryEntry = {
      id: generateId(),
      entityType: 'drug',
      entityId: newDrugId,
      entityName: displayName,
      action: 'create',
      summary: `تم إنشاء نسخة كاملة ومستقلة من الدواء "${displayName}" من تصنيف "${srcCatLabel}" إلى "${dstCatLabel}"`,
      timestamp: now,
    };
    await db.put('changeHistory', historyEntry);
    syncBatch.push({
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    });

    await queueSyncEntries(syncBatch);

    if (!isUndoSuspended()) {
      pushDbUndoEntry({
        label: `نسخ الدواء "${displayName}" إلى "${dstCatLabel}"`,
        undo: async () => {
          await deleteDrug(newDrugId, false);
        },
        redo: async () => {
          await cloneDrugToCategory(source.id, normalizedTargetCat);
        },
      });
    }

    return newDrugId;
  });
}

export async function updateDrugPriceOnly(
  drugId: string,
  nextPrice: string,
  nextCurrency?: string,
  options?: {
    sourceName?: string;
    priceType?: 'official' | 'published_retail' | 'distributor' | 'none';
    sourceUrl?: string;
    originalPrice?: string;
    discountPrice?: string;
    approvedAt?: string;
  }
): Promise<void> {
  const db = await getDB();
  const existing = await db.get('drugs', drugId);
  if (!existing) throw new Error('لم يتم العثور على الدواء المطلوب تحديث سعره.');

  const prevSnapshot = !isUndoSuspended() ? await captureFullDrugSnapshot(db, drugId) : null;
  const now = new Date().toISOString();
  const approvedAt = options?.approvedAt || now;
  const cleanedPrice = nextPrice.trim();
  const cleanedCurrency =
    nextCurrency !== undefined ? nextCurrency.trim() : existing.currency;

  const updated: Drug = {
    ...existing,
    price: cleanedPrice,
    currency: cleanedCurrency,
    updatedAt: now,
  };
  await db.put('drugs', updated);

  const displayName = updated.brandName || updated.genericName || 'دواء';
  const kindLabel =
    options?.priceType === 'published_retail'
      ? 'سعر البيع المنشور'
      : options?.priceType === 'distributor'
        ? 'سعر الموزع المعتمد'
        : 'السعر الرسمي';
  const sourceSuffix = options?.sourceName ? ` (${options.sourceName})` : '';

  const historyEntry: ChangeHistoryEntry = {
    id: generateId(),
    entityType: 'drug',
    entityId: drugId,
    entityName: displayName,
    action: 'update',
    summary: `تم اعتماد ${kindLabel} للدواء "${displayName}"${sourceSuffix}`,
    changes: [
      {
        field: DRUG_FIELD_LABELS.price,
        oldValue: existing.price || '—',
        newValue: cleanedPrice || '—',
      },
      ...(options?.originalPrice
        ? [
            {
              field: 'السعر قبل الخصم',
              oldValue: '—',
              newValue: options.originalPrice,
            },
          ]
        : []),
      ...(options?.sourceName
        ? [
            {
              field: 'مصدر السعر',
              oldValue: '—',
              newValue: options.sourceName,
            },
          ]
        : []),
      ...(options?.sourceUrl
        ? [
            {
              field: 'رابط المصدر',
              oldValue: '—',
              newValue: options.sourceUrl,
            },
          ]
        : []),
      {
        field: 'تاريخ الاعتماد',
        oldValue: '—',
        newValue: approvedAt,
      },
    ],
    timestamp: now,
  };
  await db.put('changeHistory', historyEntry);

  await queueSyncEntries([
    {
      entityType: 'drugs',
      entityId: drugId,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: existing.updatedAt,
    },
    {
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    },
  ]);

  if (prevSnapshot && !isUndoSuspended()) {
    const nextSnapshot = await captureFullDrugSnapshot(db, drugId);
    if (nextSnapshot) {
      pushDbUndoEntry({
        label: `تحديث سعر "${displayName}"`,
        undo: async () => {
          await restoreFullDrugSnapshot(prevSnapshot);
        },
        redo: async () => {
          await restoreFullDrugSnapshot(nextSnapshot);
        },
      });
    }
  }
}

export async function addEnhancedDrugImage(
  drugId: string,
  input: {
    blob: Blob;
    mimeType: string;
    caption: string;
    enhancedFromImageId?: string;
    studioPreset?: string;
    setAsPrimary?: boolean;
  }
): Promise<DrugImage> {
  const db = await getDB();
  const now = new Date().toISOString();
  const existingImgs = await db.getAllFromIndex('drugImages', 'by-drugId', drugId);
  const nextOrder = existingImgs.length;
  const imgRecord: DrugImage = {
    id: generateId(),
    drugId,
    category: 'enhanced',
    caption: input.caption.trim() || 'صورة محسّنة عبر استوديو الصور الذكي',
    blob: input.blob,
    mimeType: input.mimeType || input.blob.type || 'image/png',
    isPrimary: Boolean(input.setAsPrimary) || existingImgs.length === 0,
    order: nextOrder,
    ...(input.enhancedFromImageId ? { enhancedFromImageId: input.enhancedFromImageId } : {}),
    ...(input.studioPreset ? { studioPreset: input.studioPreset } : {}),
    createdAt: now,
  };

  const syncBatch: Array<{
    entityType: SyncEntityType;
    entityId: string;
    action: SyncQueueAction;
    updatedAt: string;
    baseUpdatedAt?: string | null;
  }> = [];

  const tx = db.transaction('drugImages', 'readwrite');
  if (imgRecord.isPrimary) {
    for (const old of existingImgs) {
      if (old.isPrimary) {
        await tx.store.put({ ...old, isPrimary: false });
        syncBatch.push({
          entityType: 'drugImages',
          entityId: old.id,
          action: 'upsert',
          updatedAt: now,
        });
      }
    }
  }
  await tx.store.put(imgRecord);
  await tx.done;

  syncBatch.push({
    entityType: 'drugImages',
    entityId: imgRecord.id,
    action: 'upsert',
    updatedAt: now,
    baseUpdatedAt: null,
  });

  const drug = await db.get('drugs', drugId);
  if (drug) {
    const historyEntry: ChangeHistoryEntry = {
      id: generateId(),
      entityType: 'drug',
      entityId: drugId,
      entityName: drug.brandName || drug.genericName || 'دواء',
      action: 'update',
      summary: `تمت إضافة صورة محسّنة عبر الاستوديو للدواء "${drug.brandName || drug.genericName || 'دواء'}"`,
      timestamp: now,
    };
    await db.put('changeHistory', historyEntry);
    syncBatch.push({
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    });
  }

  await queueSyncEntries(syncBatch);
  return imgRecord;
}

export async function deleteDrug(drugId: string, logHistory = true): Promise<void> {
  const db = await getDB();
  const existing = await db.get('drugs', drugId);
  if (!existing) return;

  const undoSnapshot = !isUndoSuspended() ? await captureFullDrugSnapshot(db, drugId) : null;

  const now = new Date().toISOString();
  const [ings, imgs, ints, drugBarcodes, altA, altB, drugNotes, drugTrans, fav, marketAvail, rec] = await Promise.all([
    db.getAllFromIndex('activeIngredients', 'by-drugId', drugId),
    db.getAllFromIndex('drugImages', 'by-drugId', drugId),
    db.getAllFromIndex('drugInteractions', 'by-drugId', drugId),
    db.getAllFromIndex('drugBarcodes', 'by-drugId', drugId),
    db.getAllFromIndex('alternatives', 'by-drugId', drugId),
    db.getAllFromIndex('alternatives', 'by-alternativeDrugId', drugId),
    db.getAllFromIndex('notes', 'by-drugId', drugId),
    db.getAllFromIndex('drugTranslations', 'by-drugId', drugId),
    db.get('favorites', drugId),
    db.get('marketAvailability', drugId),
    db.get('recentlyViewed', drugId),
  ]);

  await db.delete('drugs', drugId);
  await db.delete('favorites', drugId);
  await db.delete('marketAvailability', drugId);
  await db.delete('recentlyViewed', drugId);

  const tx1 = db.transaction('activeIngredients', 'readwrite');
  for (const item of ings) await tx1.store.delete(item.id);
  await tx1.done;

  const tx2 = db.transaction('drugImages', 'readwrite');
  for (const item of imgs) await tx2.store.delete(item.id);
  await tx2.done;

  const tx3 = db.transaction('drugInteractions', 'readwrite');
  for (const item of ints) await tx3.store.delete(item.id);
  await tx3.done;

  if (drugBarcodes.length > 0) {
    const txBc = db.transaction('drugBarcodes', 'readwrite');
    for (const item of drugBarcodes) await txBc.store.delete(item.id);
    await txBc.done;
  }

  const tx4 = db.transaction('alternatives', 'readwrite');
  const allAlts = [...altA, ...altB];
  for (const item of allAlts) await tx4.store.delete(item.id);
  await tx4.done;

  const tx5 = db.transaction('notes', 'readwrite');
  for (const item of drugNotes) {
    await tx5.store.delete(item.id);
  }
  await tx5.done;

  if (drugTrans.length > 0) {
    const txTrans = db.transaction('drugTranslations', 'readwrite');
    for (const item of drugTrans) await txTrans.store.delete(item.id);
    await txTrans.done;
  }

  const deletedAttIds: string[] = [];
  if (drugNotes.length > 0) {
    const attTx = db.transaction('noteAttachments', 'readwrite');
    for (const note of drugNotes) {
      const atts = await db.getAllFromIndex('noteAttachments', 'by-noteId', note.id);
      for (const att of atts) {
        deletedAttIds.push(att.id);
        await attTx.store.delete(att.id);
      }
    }
    await attTx.done;
  }

  const syncBatch: Array<{
    entityType: SyncEntityType;
    entityId: string;
    action: SyncQueueAction;
    updatedAt: string;
    baseUpdatedAt?: string | null;
  }> = [
    { entityType: 'drugs', entityId: drugId, action: 'delete', updatedAt: now },
    ...(fav ? [{ entityType: 'favorites' as const, entityId: drugId, action: 'delete' as const, updatedAt: now }] : []),
    ...(marketAvail ? [{ entityType: 'marketAvailability' as const, entityId: drugId, action: 'delete' as const, updatedAt: now }] : []),
    ...(rec ? [{ entityType: 'recentlyViewed' as const, entityId: drugId, action: 'delete' as const, updatedAt: now }] : []),
    ...ings.map((i) => ({ entityType: 'activeIngredients' as const, entityId: i.id, action: 'delete' as const, updatedAt: now })),
    ...imgs.map((i) => ({ entityType: 'drugImages' as const, entityId: i.id, action: 'delete' as const, updatedAt: now })),
    ...ints.map((i) => ({ entityType: 'drugInteractions' as const, entityId: i.id, action: 'delete' as const, updatedAt: now })),
    ...drugBarcodes.map((b) => ({ entityType: 'drugBarcodes' as const, entityId: b.id, action: 'delete' as const, updatedAt: now })),
    ...allAlts.map((a) => ({ entityType: 'alternatives' as const, entityId: a.id, action: 'delete' as const, updatedAt: now })),
    ...drugNotes.map((n) => ({ entityType: 'notes' as const, entityId: n.id, action: 'delete' as const, updatedAt: now })),
    ...drugTrans.map((t) => ({ entityType: 'drugTranslations' as const, entityId: t.id, action: 'delete' as const, updatedAt: now })),
    ...deletedAttIds.map((attId) => ({ entityType: 'noteAttachments' as const, entityId: attId, action: 'delete' as const, updatedAt: now })),
  ];

  const displayName = existing.brandName || existing.genericName || 'دواء';
  if (logHistory) {
    const historyEntry: ChangeHistoryEntry = {
      id: generateId(),
      entityType: 'drug',
      entityId: drugId,
      entityName: displayName,
      action: 'delete',
      summary: `تم حذف الدواء "${displayName}" من الموسوعة`,
      timestamp: now,
    };
    await db.put('changeHistory', historyEntry);
    syncBatch.push({
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    });
  }

  await queueSyncEntries(syncBatch);

  if (undoSnapshot && !isUndoSuspended()) {
    pushDbUndoEntry({
      label: `حذف الدواء "${displayName}"`,
      undo: async () => {
        await restoreFullDrugSnapshot(undoSnapshot);
      },
      redo: async () => {
        await deleteDrug(drugId, false);
      },
    });
  }
}

// ---------- ALTERNATIVES ----------

export async function linkAlternatives(
  drugIdA: string,
  drugIdB: string,
  matchType: AlternativeMatchType,
  notes = '',
  logHistory = true
): Promise<void> {
  if (drugIdA === drugIdB) return;
  const db = await getDB();
  const existing = await db.getAllFromIndex('alternatives', 'by-drugId', drugIdA);
  const reverse = await db.getAllFromIndex('alternatives', 'by-drugId', drugIdB);

  const hasForward = existing.some((a) => a.alternativeDrugId === drugIdB);
  const hasReverse = reverse.some((a) => a.alternativeDrugId === drugIdA);
  const now = new Date().toISOString();

  const syncBatch: Array<{
    entityType: SyncEntityType;
    entityId: string;
    action: SyncQueueAction;
    updatedAt: string;
    baseUpdatedAt?: string | null;
  }> = [];

  const tx = db.transaction('alternatives', 'readwrite');
  if (!hasForward) {
    const fwdId = generateId();
    await tx.store.put({
      id: fwdId,
      drugId: drugIdA,
      alternativeDrugId: drugIdB,
      matchType,
      notes,
      createdAt: now,
    });
    syncBatch.push({
      entityType: 'alternatives',
      entityId: fwdId,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    });
  }
  if (!hasReverse) {
    const revId = generateId();
    await tx.store.put({
      id: revId,
      drugId: drugIdB,
      alternativeDrugId: drugIdA,
      matchType,
      notes,
      createdAt: now,
    });
    syncBatch.push({
      entityType: 'alternatives',
      entityId: revId,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    });
  }
  await tx.done;

  if (logHistory && (!hasForward || !hasReverse)) {
    const [dA, dB] = await Promise.all([db.get('drugs', drugIdA), db.get('drugs', drugIdB)]);
    const nameA = dA?.brandName || dA?.genericName || drugIdA;
    const nameB = dB?.brandName || dB?.genericName || drugIdB;
    const historyEntry: ChangeHistoryEntry = {
      id: generateId(),
      entityType: 'alternative',
      entityId: drugIdA,
      entityName: `${nameA} ↔ ${nameB}`,
      action: 'link',
      summary: `تم ربط "${nameB}" كبديل للدواء "${nameA}"`,
      timestamp: now,
    };
    await db.put('changeHistory', historyEntry);
    syncBatch.push({
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    });
  }

  await queueSyncEntries(syncBatch);
}

export async function unlinkAlternatives(
  drugIdA: string,
  drugIdB: string,
  logHistory = true
): Promise<void> {
  const db = await getDB();
  const [fromA, fromB] = await Promise.all([
    db.getAllFromIndex('alternatives', 'by-drugId', drugIdA),
    db.getAllFromIndex('alternatives', 'by-drugId', drugIdB),
  ]);

  const toDelete = [
    ...fromA.filter((x) => x.alternativeDrugId === drugIdB),
    ...fromB.filter((x) => x.alternativeDrugId === drugIdA),
  ];

  if (toDelete.length === 0) return;

  const now = new Date().toISOString();
  const tx = db.transaction('alternatives', 'readwrite');
  for (const item of toDelete) {
    await tx.store.delete(item.id);
  }
  await tx.done;

  const syncBatch: Array<{
    entityType: SyncEntityType;
    entityId: string;
    action: SyncQueueAction;
    updatedAt: string;
    baseUpdatedAt?: string | null;
  }> = toDelete.map((item) => ({
    entityType: 'alternatives',
    entityId: item.id,
    action: 'delete',
    updatedAt: now,
  }));

  if (logHistory) {
    const [dA, dB] = await Promise.all([db.get('drugs', drugIdA), db.get('drugs', drugIdB)]);
    const nameA = dA?.brandName || dA?.genericName || drugIdA;
    const nameB = dB?.brandName || dB?.genericName || drugIdB;
    const historyEntry: ChangeHistoryEntry = {
      id: generateId(),
      entityType: 'alternative',
      entityId: drugIdA,
      entityName: `${nameA} ↔ ${nameB}`,
      action: 'unlink',
      summary: `تم إلغاء ربط البديل "${nameB}" عن "${nameA}"`,
      timestamp: now,
    };
    await db.put('changeHistory', historyEntry);
    syncBatch.push({
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    });
  }

  await queueSyncEntries(syncBatch);

  if (!isUndoSuspended() && toDelete.length > 0) {
    const deletedAltsSnapshot = toDelete.map((x) => ({ ...x }));
    pushDbUndoEntry({
      label: 'إلغاء ربط بديل دوائي',
      undo: async () => {
        const d = await getDB();
        const ts = new Date().toISOString();
        const restoreTx = d.transaction('alternatives', 'readwrite');
        for (const item of deletedAltsSnapshot) {
          await restoreTx.store.put(item);
        }
        await restoreTx.done;
        await queueRestoredSyncEntries(
          deletedAltsSnapshot.map((item) => ({
            entityType: 'alternatives' as const,
            entityId: item.id,
            action: 'upsert' as const,
            updatedAt: ts,
            baseUpdatedAt: null,
          }))
        );
      },
      redo: async () => {
        await unlinkAlternatives(drugIdA, drugIdB, false);
      },
    });
  }
}

// ---------- FAVORITES & RECENTLY VIEWED ----------

export async function toggleFavorite(drugId: string): Promise<boolean> {
  const db = await getDB();
  const existing = await db.get('favorites', drugId);
  const now = new Date().toISOString();
  if (existing) {
    await db.delete('favorites', drugId);
    await queueSyncEntries([
      { entityType: 'favorites', entityId: drugId, action: 'delete', updatedAt: now },
    ]);
    return false;
  }
  await db.put('favorites', {
    drugId,
    createdAt: now,
  });
  await queueSyncEntries([
    { entityType: 'favorites', entityId: drugId, action: 'upsert', updatedAt: now, baseUpdatedAt: null },
  ]);
  return true;
}

export async function toggleDrugMarketAvailability(drugId: string): Promise<boolean> {
  const db = await getDB();
  const drug = await db.get('drugs', drugId);
  const existing = await db.get('marketAvailability', drugId);
  const now = new Date().toISOString();
  const nextState = !existing;

  if (existing) {
    await db.delete('marketAvailability', drugId);
    await queueSyncEntries([
      { entityType: 'marketAvailability', entityId: drugId, action: 'delete', updatedAt: now },
    ]);
  } else {
    await db.put('marketAvailability', {
      drugId,
      createdAt: now,
    });
    await queueSyncEntries([
      {
        entityType: 'marketAvailability',
        entityId: drugId,
        action: 'upsert',
        updatedAt: now,
        baseUpdatedAt: null,
      },
    ]);
  }

  if (!isUndoSuspended()) {
    const drugLabel = drug?.brandName || drug?.genericName || 'الدواء';
    pushDbUndoEntry({
      label: nextState
        ? `تحديد "${drugLabel}" كمتوفر في السوق`
        : `إلغاء تحديد توفر "${drugLabel}" في السوق`,
      undo: async () => {
        await setDrugsMarketAvailabilityBulk([drugId], !nextState);
      },
      redo: async () => {
        await setDrugsMarketAvailabilityBulk([drugId], nextState);
      },
    });
  }

  return nextState;
}

export async function setDrugsMarketAvailabilityBulk(
  drugIds: string[],
  available: boolean
): Promise<number> {
  const uniqueIds = Array.from(new Set(drugIds.filter(Boolean)));
  if (uniqueIds.length === 0) return 0;

  const db = await getDB();
  const now = new Date().toISOString();
  const changedIds: string[] = [];

  const tx = db.transaction('marketAvailability', 'readwrite');
  const store = tx.objectStore('marketAvailability');
  for (const id of uniqueIds) {
    const existing = await store.get(id);
    if (available && !existing) {
      await store.put({ drugId: id, createdAt: now });
      changedIds.push(id);
    } else if (!available && existing) {
      await store.delete(id);
      changedIds.push(id);
    }
  }
  await tx.done;

  if (changedIds.length === 0) return 0;

  await queueSyncEntries(
    changedIds.map((id) => ({
      entityType: 'marketAvailability' as const,
      entityId: id,
      action: available ? ('upsert' as const) : ('delete' as const),
      updatedAt: now,
      ...(available ? { baseUpdatedAt: null } : {}),
    }))
  );

  if (!isUndoSuspended()) {
    pushDbUndoEntry({
      label: available
        ? `تحديد ${changedIds.length} دواء كمتوفر في السوق`
        : `إلغاء تحديد توفر ${changedIds.length} دواء في السوق`,
      undo: async () => {
        await setDrugsMarketAvailabilityBulk(changedIds, !available);
      },
      redo: async () => {
        await setDrugsMarketAvailabilityBulk(changedIds, available);
      },
    });
  }

  return changedIds.length;
}

export async function recordDrugView(drugId: string): Promise<void> {
  const db = await getDB();
  const now = new Date().toISOString();
  await db.put('recentlyViewed', {
    drugId,
    viewedAt: now,
  });
  await queueSyncEntries(
    [{ entityType: 'recentlyViewed', entityId: drugId, action: 'upsert', updatedAt: now }],
    false
  );
}

// ---------- NOTES ----------

export async function saveNote(input: {
  id?: string;
  drugId: string | null;
  title: string;
  content: string;
  category?: string;
  pinned?: boolean;
  newAttachments?: Array<{ fileName: string; mimeType: string; size: number; blob: Blob }>;
  removeAttachmentIds?: string[];
}): Promise<PharmacistNote> {
  const db = await getDB();
  const now = new Date().toISOString();
  const existing = input.id ? await db.get('notes', input.id) : undefined;
  const note: PharmacistNote = {
    id: existing?.id || input.id || generateId(),
    drugId: input.drugId,
    title: formatEnglishMedicalText(input.title.trim()),
    content: formatRichHtmlEnglishText(input.content.trim()),
    category: formatEnglishMedicalText((input.category ?? existing?.category ?? 'عامة').trim() || 'عامة'),
    pinned: input.pinned ?? existing?.pinned ?? false,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  await db.put('notes', note);

  const syncBatch: Array<{
    entityType: SyncEntityType;
    entityId: string;
    action: SyncQueueAction;
    updatedAt: string;
    baseUpdatedAt?: string | null;
  }> = [
    {
      entityType: 'notes',
      entityId: note.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: existing?.updatedAt || null,
    },
  ];

  if (input.removeAttachmentIds && input.removeAttachmentIds.length > 0) {
    const delTx = db.transaction('noteAttachments', 'readwrite');
    for (const attId of input.removeAttachmentIds) {
      await delTx.store.delete(attId);
      syncBatch.push({
        entityType: 'noteAttachments',
        entityId: attId,
        action: 'delete',
        updatedAt: now,
      });
    }
    await delTx.done;
  }

  if (input.newAttachments && input.newAttachments.length > 0) {
    const addTx = db.transaction('noteAttachments', 'readwrite');
    for (const att of input.newAttachments) {
      const attId = generateId();
      await addTx.store.put({
        id: attId,
        noteId: note.id,
        fileName: att.fileName,
        mimeType: att.mimeType || att.blob.type || 'application/octet-stream',
        size: att.size || att.blob.size,
        blob: att.blob,
        createdAt: now,
      });
      syncBatch.push({
        entityType: 'noteAttachments',
        entityId: attId,
        action: 'upsert',
        updatedAt: now,
        baseUpdatedAt: null,
      });
    }
    await addTx.done;
  }

  const historyEntry: ChangeHistoryEntry = {
    id: generateId(),
    entityType: 'note',
    entityId: note.id,
    entityName: note.title || 'ملاحظة صيدلانية',
    action: existing ? 'update' : 'create',
    summary: existing
      ? `تم تحديث الملاحظة: ${note.title || 'بدون عنوان'}`
      : `تمت إضافة ملاحظة جديدة: ${note.title || 'بدون عنوان'}`,
    timestamp: now,
  };
  await db.put('changeHistory', historyEntry);
  syncBatch.push({
    entityType: 'changeHistory',
    entityId: historyEntry.id,
    action: 'upsert',
    updatedAt: now,
    baseUpdatedAt: null,
  });

  await queueSyncEntries(syncBatch);

  return note;
}

export async function togglePinNote(noteId: string): Promise<boolean> {
  const db = await getDB();
  const existing = await db.get('notes', noteId);
  if (!existing) return false;
  const nextPinned = !Boolean(existing.pinned);
  const now = new Date().toISOString();
  await db.put('notes', {
    ...existing,
    pinned: nextPinned,
    updatedAt: now,
  });
  await queueSyncEntries([
    {
      entityType: 'notes',
      entityId: noteId,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: existing.updatedAt,
    },
  ]);
  return nextPinned;
}

export async function deleteNote(noteId: string): Promise<void> {
  const db = await getDB();
  const existing = await db.get('notes', noteId);
  const now = new Date().toISOString();
  await db.delete('notes', noteId);
  const atts = await db.getAllFromIndex('noteAttachments', 'by-noteId', noteId);
  if (atts.length > 0) {
    const tx = db.transaction('noteAttachments', 'readwrite');
    for (const att of atts) await tx.store.delete(att.id);
    await tx.done;
  }

  const syncBatch: Array<{
    entityType: SyncEntityType;
    entityId: string;
    action: SyncQueueAction;
    updatedAt: string;
    baseUpdatedAt?: string | null;
  }> = [
    { entityType: 'notes', entityId: noteId, action: 'delete', updatedAt: now },
    ...atts.map((att) => ({
      entityType: 'noteAttachments' as const,
      entityId: att.id,
      action: 'delete' as const,
      updatedAt: now,
    })),
  ];

  if (existing) {
    const historyEntry: ChangeHistoryEntry = {
      id: generateId(),
      entityType: 'note',
      entityId: noteId,
      entityName: existing.title || 'ملاحظة',
      action: 'delete',
      summary: `تم حذف الملاحظة: ${existing.title || 'بدون عنوان'}`,
      timestamp: now,
    };
    await db.put('changeHistory', historyEntry);
    syncBatch.push({
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    });
  }

  await queueSyncEntries(syncBatch);

  if (existing && !isUndoSuspended()) {
    const noteSnap = { ...existing };
    const attsSnap = atts.map((a) => ({ ...a }));
    pushDbUndoEntry({
      label: `حذف الملاحظة "${existing.title || 'بدون عنوان'}"`,
      undo: async () => {
        const d = await getDB();
        const ts = new Date().toISOString();
        await d.put('notes', noteSnap);
        if (attsSnap.length > 0) {
          const attTx = d.transaction('noteAttachments', 'readwrite');
          for (const att of attsSnap) await attTx.store.put(att);
          await attTx.done;
        }
        await queueRestoredSyncEntries([
          { entityType: 'notes', entityId: noteSnap.id, action: 'upsert', updatedAt: ts, baseUpdatedAt: null },
          ...attsSnap.map((att) => ({
            entityType: 'noteAttachments' as const,
            entityId: att.id,
            action: 'upsert' as const,
            updatedAt: ts,
            baseUpdatedAt: null,
          })),
        ]);
      },
      redo: async () => {
        await deleteNote(noteId);
      },
    });
  }
}

// ---------- EXPIRY & BATCHES (v2.0) ----------

export async function saveDrugBatch(input: {
  id?: string;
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
}): Promise<DrugBatch> {
  const db = await getDB();
  const now = new Date().toISOString();
  const existing = input.id ? await db.get('drugBatches', input.id) : undefined;
  const record: DrugBatch = {
    id: existing?.id || input.id || generateId(),
    drugId: input.drugId || null,
    drugName: input.drugName.trim(),
    batchNumber: input.batchNumber.trim(),
    manufacturingDate: input.manufacturingDate.trim(),
    expiryDate: input.expiryDate.trim(),
    quantity: Number.isFinite(input.quantity) ? Math.max(0, input.quantity) : 0,
    purchasePrice: input.purchasePrice.trim(),
    sellingPrice: input.sellingPrice.trim(),
    supplier: input.supplier.trim(),
    barcode: input.barcode.trim(),
    notes: input.notes.trim(),
    status: existing?.status || 'active',
    disposedAt: existing?.disposedAt,
    disposalReason: existing?.disposalReason,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  await db.put('drugBatches', record);

  const historyEntry: ChangeHistoryEntry = {
    id: generateId(),
    entityType: 'batch',
    entityId: record.id,
    entityName: `${record.drugName} (${record.batchNumber || 'بدون تشغيلة'})`,
    action: existing ? 'update' : 'create',
    summary: existing
      ? `تم تحديث تشغيلة "${record.batchNumber}" للدواء "${record.drugName}"`
      : `تمت إضافة تشغيلة "${record.batchNumber}" للدواء "${record.drugName}"`,
    timestamp: now,
  };
  await db.put('changeHistory', historyEntry);

  await queueSyncEntries([
    {
      entityType: 'drugBatches',
      entityId: record.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: existing?.updatedAt || null,
    },
    {
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    },
  ]);

  return record;
}

export async function disposeDrugBatch(batchId: string, reason: string): Promise<void> {
  const db = await getDB();
  const existing = await db.get('drugBatches', batchId);
  if (!existing) return;
  const now = new Date().toISOString();
  await db.put('drugBatches', {
    ...existing,
    status: 'disposed',
    disposedAt: now,
    disposalReason: reason.trim() || 'انتهاء الصلاحية / استبعاد',
    updatedAt: now,
  });
  const historyEntry: ChangeHistoryEntry = {
    id: generateId(),
    entityType: 'batch',
    entityId: batchId,
    entityName: `${existing.drugName} (${existing.batchNumber || 'بدون تشغيلة'})`,
    action: 'update',
    summary: `تم تسجيل إتلاف/استبعاد التشغيلة "${existing.batchNumber}" للدواء "${existing.drugName}"`,
    timestamp: now,
  };
  await db.put('changeHistory', historyEntry);
  await queueSyncEntries([
    {
      entityType: 'drugBatches',
      entityId: batchId,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: existing.updatedAt,
    },
    {
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    },
  ]);
}

export async function deleteDrugBatch(batchId: string): Promise<void> {
  const db = await getDB();
  const existing = await db.get('drugBatches', batchId);
  const now = new Date().toISOString();
  await db.delete('drugBatches', batchId);
  const syncBatch: Array<{
    entityType: SyncEntityType;
    entityId: string;
    action: SyncQueueAction;
    updatedAt: string;
    baseUpdatedAt?: string | null;
  }> = [{ entityType: 'drugBatches', entityId: batchId, action: 'delete', updatedAt: now }];

  if (existing) {
    const historyEntry: ChangeHistoryEntry = {
      id: generateId(),
      entityType: 'batch',
      entityId: batchId,
      entityName: `${existing.drugName} (${existing.batchNumber || 'تشغيلة'})`,
      action: 'delete',
      summary: `تم حذف تشغيلة "${existing.batchNumber}" للدواء "${existing.drugName}"`,
      timestamp: now,
    };
    await db.put('changeHistory', historyEntry);
    syncBatch.push({
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    });
  }
  await queueSyncEntries(syncBatch);

  if (existing && !isUndoSuspended()) {
    const batchSnap = { ...existing };
    pushDbUndoEntry({
      label: `حذف التشغيلة "${existing.batchNumber || existing.drugName}"`,
      undo: async () => {
        const d = await getDB();
        const ts = new Date().toISOString();
        await d.put('drugBatches', batchSnap);
        await queueRestoredSyncEntries([
          { entityType: 'drugBatches', entityId: batchSnap.id, action: 'upsert', updatedAt: ts, baseUpdatedAt: null },
        ]);
      },
      redo: async () => {
        await deleteDrugBatch(batchId);
      },
    });
  }
}

// ---------- MEDICAL REFERENCES (v2.0) ----------

export async function saveMedicalReference(input: {
  id?: string;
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
}): Promise<MedicalReference> {
  const db = await getDB();
  const now = new Date().toISOString();
  const existing = input.id ? await db.get('medicalReferences', input.id) : undefined;
  const record: MedicalReference = {
    id: existing?.id || input.id || generateId(),
    drugId: input.drugId || null,
    sourceName: formatEnglishMedicalText(input.sourceName.trim()),
    sourceType: input.sourceType,
    publicationTitle: formatEnglishMedicalText(input.publicationTitle.trim()),
    url: input.url.trim(),
    authorOrPublisher: formatEnglishMedicalText(input.authorOrPublisher.trim()),
    publishedDate: input.publishedDate.trim(),
    lastReviewedDate: input.lastReviewedDate.trim(),
    supportedSection: formatEnglishMedicalText(input.supportedSection.trim() || 'عام'),
    pharmacistNotes: formatRichHtmlEnglishText(input.pharmacistNotes.trim()),
    verifiedByPharmacist: Boolean(input.verifiedByPharmacist),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  await db.put('medicalReferences', record);

  const historyEntry: ChangeHistoryEntry = {
    id: generateId(),
    entityType: 'reference',
    entityId: record.id,
    entityName: record.sourceName || record.publicationTitle || 'مرجع طبي',
    action: existing ? 'update' : 'create',
    summary: existing
      ? `تم تحديث المرجع الطبي: ${record.sourceName}`
      : `تمت إضافة مرجع طبي: ${record.sourceName}`,
    timestamp: now,
  };
  await db.put('changeHistory', historyEntry);
  await queueSyncEntries([
    {
      entityType: 'medicalReferences',
      entityId: record.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: existing?.updatedAt || null,
    },
    {
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    },
  ]);

  return record;
}

export async function toggleReferenceVerified(refId: string): Promise<boolean> {
  const db = await getDB();
  const existing = await db.get('medicalReferences', refId);
  if (!existing) return false;
  const next = !existing.verifiedByPharmacist;
  const now = new Date().toISOString();
  await db.put('medicalReferences', {
    ...existing,
    verifiedByPharmacist: next,
    lastReviewedDate: next ? now.slice(0, 10) : existing.lastReviewedDate,
    updatedAt: now,
  });
  await queueSyncEntries([
    {
      entityType: 'medicalReferences',
      entityId: refId,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: existing.updatedAt,
    },
  ]);
  return next;
}

export async function deleteMedicalReference(refId: string): Promise<void> {
  const db = await getDB();
  const existing = await db.get('medicalReferences', refId);
  const now = new Date().toISOString();
  await db.delete('medicalReferences', refId);
  const syncBatch: Array<{
    entityType: SyncEntityType;
    entityId: string;
    action: SyncQueueAction;
    updatedAt: string;
    baseUpdatedAt?: string | null;
  }> = [{ entityType: 'medicalReferences', entityId: refId, action: 'delete', updatedAt: now }];

  if (existing) {
    const historyEntry: ChangeHistoryEntry = {
      id: generateId(),
      entityType: 'reference',
      entityId: refId,
      entityName: existing.sourceName || 'مرجع طبي',
      action: 'delete',
      summary: `تم حذف المرجع الطبي: ${existing.sourceName}`,
      timestamp: now,
    };
    await db.put('changeHistory', historyEntry);
    syncBatch.push({
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    });
  }
  await queueSyncEntries(syncBatch);

  if (existing && !isUndoSuspended()) {
    const refSnap = { ...existing };
    pushDbUndoEntry({
      label: `حذف المرجع "${existing.sourceName || 'مرجع طبي'}"`,
      undo: async () => {
        const d = await getDB();
        const ts = new Date().toISOString();
        await d.put('medicalReferences', refSnap);
        await queueRestoredSyncEntries([
          { entityType: 'medicalReferences', entityId: refSnap.id, action: 'upsert', updatedAt: ts, baseUpdatedAt: null },
        ]);
      },
      redo: async () => {
        await deleteMedicalReference(refId);
      },
    });
  }
}

// ---------- INTERACTION RULES (v2.0) ----------

export async function saveInteractionRule(input: {
  id?: string;
  substanceA: string;
  substanceB: string;
  severity: 'major' | 'moderate' | 'minor' | 'unknown';
  mechanism: string;
  potentialEffect: string;
  recommendation: string;
  referenceName: string;
  referenceUrl: string;
  reviewed: boolean;
}): Promise<InteractionRule> {
  const db = await getDB();
  const now = new Date().toISOString();
  const existing = input.id ? await db.get('interactionRules', input.id) : undefined;
  const cleanSubA = formatEnglishMedicalText(input.substanceA.trim());
  const cleanSubB = formatEnglishMedicalText(input.substanceB.trim());
  const record: InteractionRule = {
    id: existing?.id || input.id || generateId(),
    substanceA: cleanSubA,
    normalizedA: normalizeText(cleanSubA),
    substanceB: cleanSubB,
    normalizedB: normalizeText(cleanSubB),
    severity: input.severity,
    mechanism: formatRichHtmlEnglishText(input.mechanism.trim()),
    potentialEffect: formatRichHtmlEnglishText(input.potentialEffect.trim()),
    recommendation: formatRichHtmlEnglishText(input.recommendation.trim()),
    referenceName: formatEnglishMedicalText(input.referenceName.trim()),
    referenceUrl: input.referenceUrl.trim(),
    reviewed: Boolean(input.reviewed),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  await db.put('interactionRules', record);

  const historyEntry: ChangeHistoryEntry = {
    id: generateId(),
    entityType: 'interaction',
    entityId: record.id,
    entityName: `${record.substanceA} × ${record.substanceB}`,
    action: existing ? 'update' : 'create',
    summary: existing
      ? `تم تحديث قاعدة التداخل: ${record.substanceA} × ${record.substanceB}`
      : `تمت إضافة تداخل دوائي للمراجعة: ${record.substanceA} × ${record.substanceB}`,
    timestamp: now,
  };
  await db.put('changeHistory', historyEntry);
  await queueSyncEntries([
    {
      entityType: 'interactionRules',
      entityId: record.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: existing?.updatedAt || null,
    },
    {
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    },
  ]);

  return record;
}

export async function deleteInteractionRule(ruleId: string): Promise<void> {
  const db = await getDB();
  const existing = await db.get('interactionRules', ruleId);
  const now = new Date().toISOString();
  await db.delete('interactionRules', ruleId);
  const syncBatch: Array<{
    entityType: SyncEntityType;
    entityId: string;
    action: SyncQueueAction;
    updatedAt: string;
    baseUpdatedAt?: string | null;
  }> = [{ entityType: 'interactionRules', entityId: ruleId, action: 'delete', updatedAt: now }];

  if (existing) {
    const historyEntry: ChangeHistoryEntry = {
      id: generateId(),
      entityType: 'interaction',
      entityId: ruleId,
      entityName: `${existing.substanceA} × ${existing.substanceB}`,
      action: 'delete',
      summary: `تم حذف قاعدة التداخل: ${existing.substanceA} × ${existing.substanceB}`,
      timestamp: now,
    };
    await db.put('changeHistory', historyEntry);
    syncBatch.push({
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    });
  }
  await queueSyncEntries(syncBatch);

  if (existing && !isUndoSuspended()) {
    const ruleSnap = { ...existing };
    pushDbUndoEntry({
      label: `حذف التداخل "${existing.substanceA} × ${existing.substanceB}"`,
      undo: async () => {
        const d = await getDB();
        const ts = new Date().toISOString();
        await d.put('interactionRules', ruleSnap);
        await queueRestoredSyncEntries([
          { entityType: 'interactionRules', entityId: ruleSnap.id, action: 'upsert', updatedAt: ts, baseUpdatedAt: null },
        ]);
      },
      redo: async () => {
        await deleteInteractionRule(ruleId);
      },
    });
  }
}

export async function upsertDrugInteractionInFile(
  drugId: string,
  input: {
    interactingSubstance: string;
    severity: InteractionSeverity;
    description: string;
    mechanism?: string;
    effect?: string;
    recommendation?: string;
    sourceName?: string;
    sourceUrl?: string;
  },
  options?: {
    allowUpdateExisting?: boolean;
    existingInteractionId?: string;
    matchAliases?: string[];
  }
): Promise<{ status: 'created' | 'updated' | 'already_exists'; interaction: DrugInteraction }> {
  const db = await getDB();
  const drug = await db.get('drugs', drugId);
  if (!drug) {
    throw new Error('لم يتم العثور على ملف الدواء المطلوب.');
  }

  const cleanSubstance = formatEnglishMedicalText(input.interactingSubstance.trim());
  const normTarget = normalizeText(cleanSubstance);
  const aliasNorms = Array.from(
    new Set([
      normTarget,
      ...(options?.matchAliases || []).map((a) => normalizeText(a)).filter(Boolean),
    ])
  ).filter(Boolean);

  const existingList = await db.getAllFromIndex('drugInteractions', 'by-drugId', drugId);
  const duplicateMatch = existingList.find((item) => {
    if (options?.existingInteractionId && item.id === options.existingInteractionId) return true;
    const itemNorm = normalizeText(item.interactingSubstance || '');
    if (!itemNorm) return false;
    return aliasNorms.some(
      (a) =>
        itemNorm === a ||
        (a.length >= 4 && itemNorm.includes(a)) ||
        (itemNorm.length >= 4 && a.includes(itemNorm))
    );
  });

  if (duplicateMatch && !options?.allowUpdateExisting) {
    return { status: 'already_exists', interaction: duplicateMatch };
  }

  const now = new Date().toISOString();
  const id = duplicateMatch?.id || options?.existingInteractionId || generateId();
  const mechanism = formatRichHtmlEnglishText((input.mechanism || '').trim());
  const effect = formatRichHtmlEnglishText((input.effect || '').trim());
  const recommendation = formatRichHtmlEnglishText((input.recommendation || '').trim());
  const description =
    formatRichHtmlEnglishText((input.description || '').trim()) ||
    [mechanism, effect, recommendation].filter(Boolean).join(' — ');

  const record: DrugInteraction = {
    id,
    drugId,
    interactingSubstance: cleanSubstance,
    severity: input.severity,
    description,
    mechanism: cleanOptionalText(mechanism),
    effect: cleanOptionalText(effect),
    recommendation: cleanOptionalText(recommendation),
    sourceName: cleanOptionalText(formatEnglishMedicalText((input.sourceName || '').trim())),
    sourceUrl: cleanOptionalText((input.sourceUrl || '').trim()),
  };

  await db.put('drugInteractions', record);

  const drugLabel = drug.brandName || drug.genericName || 'دواء';
  const historyEntry: ChangeHistoryEntry = {
    id: generateId(),
    entityType: 'interaction',
    entityId: record.id,
    entityName: `${drugLabel} × ${record.interactingSubstance}`,
    action: duplicateMatch ? 'update' : 'create',
    summary: duplicateMatch
      ? `تم تحديث التداخل الدوائي في ملف "${drugLabel}" مع "${record.interactingSubstance}"`
      : `تمت إضافة تداخل دوائي معتمد إلى ملف "${drugLabel}" مع "${record.interactingSubstance}"`,
    timestamp: now,
  };
  await db.put('changeHistory', historyEntry);

  await queueSyncEntries([
    {
      entityType: 'drugInteractions',
      entityId: record.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: duplicateMatch ? now : null,
    },
    {
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    },
  ]);

  return { status: duplicateMatch ? 'updated' : 'created', interaction: record };
}

export async function deleteDrugInteractionFromFile(
  drugId: string,
  interactionId: string
): Promise<void> {
  const db = await getDB();
  const existing = await db.get('drugInteractions', interactionId);
  if (!existing || existing.drugId !== drugId) return;
  const drug = await db.get('drugs', drugId);
  const now = new Date().toISOString();

  await db.delete('drugInteractions', interactionId);
  const historyEntry: ChangeHistoryEntry = {
    id: generateId(),
    entityType: 'interaction',
    entityId: interactionId,
    entityName: `${drug?.brandName || drug?.genericName || 'دواء'} × ${existing.interactingSubstance}`,
    action: 'delete',
    summary: `تم حذف التداخل مع "${existing.interactingSubstance}" من ملف الدواء`,
    timestamp: now,
  };
  await db.put('changeHistory', historyEntry);
  await queueSyncEntries([
    { entityType: 'drugInteractions', entityId: interactionId, action: 'delete', updatedAt: now },
    { entityType: 'changeHistory', entityId: historyEntry.id, action: 'upsert', updatedAt: now, baseUpdatedAt: null },
  ]);
}

export async function clearChangeHistory(): Promise<void> {
  const db = await getDB();
  const items = await db.getAll('changeHistory');
  const now = new Date().toISOString();
  await db.clear('changeHistory');
  await queueSyncEntries(
    items.map((item) => ({
      entityType: 'changeHistory' as const,
      entityId: item.id,
      action: 'delete' as const,
      updatedAt: now,
    }))
  );
}

// ---------- APPROVED OFFLINE MEDICAL FIELD TRANSLATIONS ----------

export function makeDrugTranslationId(drugId: string, fieldKey: string): string {
  const safeDrug = drugId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
  const safeField = fieldKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
  return `${safeDrug}__${safeField}`;
}

export async function getDrugFieldTranslations(
  drugId: string
): Promise<DrugFieldTranslation[]> {
  if (!drugId) return [];
  const db = await getDB();
  return db.getAllFromIndex('drugTranslations', 'by-drugId', drugId);
}

export async function getAllDrugFieldTranslations(): Promise<DrugFieldTranslation[]> {
  const db = await getDB();
  return db.getAll('drugTranslations');
}

function normalizeTranslationMode(mode: unknown): DrugTranslationMode {
  if (
    mode === 'free_ai' ||
    mode === 'chatgpt_manual' ||
    mode === 'chatgpt' ||
    mode === 'offline_lexicon'
  ) {
    return mode;
  }
  return 'offline_lexicon';
}

export async function saveDrugFieldTranslation(input: {
  drugId: string;
  fieldKey: string;
  sourceLang: 'en' | 'ar';
  targetLang: 'en' | 'ar';
  originalText: string;
  translatedText: string;
  mode?: DrugTranslationMode;
  modelId?: string;
  sourceLabel?: string;
  editedManually?: boolean;
}): Promise<DrugFieldTranslation> {
  const db = await getDB();
  const id = makeDrugTranslationId(input.drugId, input.fieldKey);
  const existing = await db.get('drugTranslations', id);
  const now = new Date().toISOString();
  const nextMode: DrugTranslationMode = normalizeTranslationMode(input.mode);

  let nextPreviousVersions: DrugTranslationVersion[] = Array.isArray(existing?.previousVersions)
    ? existing.previousVersions.slice(0, 10)
    : [];
  let nextVersion = existing?.version || 1;

  if (existing && existing.translatedText.trim().length > 0) {
    const changed =
      existing.translatedText.trim() !== input.translatedText.trim() ||
      existing.mode !== nextMode ||
      existing.sourceLang !== input.sourceLang ||
      existing.targetLang !== input.targetLang;
    if (changed) {
      const archivedEntry: DrugTranslationVersion = {
        versionId: `v${existing.version || 1}_${existing.approvedAt || existing.updatedAt || now}`,
        translatedText: existing.translatedText,
        sourceLang: existing.sourceLang,
        targetLang: existing.targetLang,
        mode: normalizeTranslationMode(existing.mode),
        ...(existing.modelId ? { modelId: existing.modelId } : {}),
        ...(existing.sourceLabel ? { sourceLabel: existing.sourceLabel } : {}),
        ...(existing.editedManually !== undefined ? { editedManually: Boolean(existing.editedManually) } : {}),
        approvedAt: existing.approvedAt || existing.updatedAt || now,
      };
      nextPreviousVersions = [archivedEntry, ...nextPreviousVersions].slice(0, 10);
      nextVersion = (existing.version || 1) + 1;
    }
  }

  const record: DrugFieldTranslation = {
    id,
    drugId: input.drugId,
    fieldKey: input.fieldKey,
    sourceLang: input.sourceLang,
    targetLang: input.targetLang,
    originalText: input.originalText,
    translatedText: input.translatedText,
    mode: nextMode,
    ...(input.modelId ? { modelId: input.modelId } : {}),
    ...(input.sourceLabel ? { sourceLabel: input.sourceLabel } : {}),
    editedManually: Boolean(input.editedManually),
    scope: 'personal',
    version: nextVersion,
    previousVersions: nextPreviousVersions,
    approvedAt: now,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  await db.put('drugTranslations', record);
  await queueSyncEntries([
    {
      entityType: 'drugTranslations',
      entityId: id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: existing?.updatedAt || null,
    },
  ]);
  return record;
}

export async function getPublicDrugFieldTranslations(
  drugId: string
): Promise<DrugFieldTranslation[]> {
  if (!drugId) return [];
  const db = await getDB();
  return db.getAllFromIndex('publicDrugTranslations', 'by-drugId', drugId);
}

export async function getAllPublicDrugFieldTranslations(): Promise<DrugFieldTranslation[]> {
  const db = await getDB();
  return db.getAll('publicDrugTranslations');
}

export async function putPublicDrugFieldTranslationLocal(
  record: DrugFieldTranslation
): Promise<void> {
  const db = await getDB();
  await db.put('publicDrugTranslations', {
    ...record,
    scope: 'public',
  });
}

export async function deletePublicDrugFieldTranslationLocal(id: string): Promise<void> {
  if (!id) return;
  const db = await getDB();
  await db.delete('publicDrugTranslations', id);
}

export async function deleteDrugFieldTranslation(id: string): Promise<void> {
  if (!id) return;
  const db = await getDB();
  const existing = await db.get('drugTranslations', id);
  if (!existing) return;
  const now = new Date().toISOString();
  await db.delete('drugTranslations', id);
  await queueSyncEntries([
    {
      entityType: 'drugTranslations',
      entityId: id,
      action: 'delete',
      updatedAt: now,
      baseUpdatedAt: existing.updatedAt || null,
    },
  ]);
}

export async function clearAllDatabase(): Promise<void> {
  const db = await getDB();
  const storeNames = [
    'categories',
    'drugs',
    'drugBarcodes',
    'activeIngredients',
    'drugImages',
    'alternatives',
    'favorites',
    'marketAvailability',
    'notes',
    'noteAttachments',
    'drugInteractions',
    'drugBatches',
    'drugTranslations',
    'publicDrugTranslations',
    'medicalReferences',
    'interactionRules',
    'changeHistory',
    'recentlyViewed',
    'emergencySales',
    'emergencySaleItems',
    'emergencySaleAudits',
    'emergencyCatalogItems',
    'gpSections',
    'gpTopics',
    'gpAttachments',
  ] as const;

  for (const name of storeNames) {
    await db.clear(name);
  }
}

// ---------- CLOUD SYNC HELPERS (v3.0 — INFINITE-LOOP SAFE) ----------

export async function getSyncMeta<T>(key: string): Promise<T | null> {
  const db = await getDB();
  const rec = await db.get('syncMeta', key);
  return rec ? (rec.value as T) : null;
}

export async function setSyncMeta(key: string, value: unknown): Promise<void> {
  const db = await getDB();
  await db.put('syncMeta', {
    key,
    value,
    updatedAt: new Date().toISOString(),
  });
}

export async function saveSyncedSettings(input: {
  theme: 'light' | 'dark';
  compareIds: string[];
}): Promise<SyncedAppSettings> {
  const prev = await getSyncMeta<SyncedAppSettings>('synced_settings');
  const now = new Date().toISOString();
  const record: SyncedAppSettings = {
    id: 'app',
    theme: input.theme,
    compareIds: Array.from(new Set(input.compareIds)),
    clientUpdatedAt: now,
  };
  await setSyncMeta('synced_settings', record);
  await queueSyncEntries([
    {
      entityType: 'settings',
      entityId: 'app',
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: prev?.clientUpdatedAt || null,
    },
  ]);
  return record;
}

export async function getSyncQueueItems(): Promise<SyncQueueItem[]> {
  const db = await getDB();
  const items = await db.getAll('syncQueue');
  return items.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
}

export async function removeSyncQueueItem(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('syncQueue', id);
}

export async function updateSyncQueueItemError(id: string, errMessage: string): Promise<void> {
  const db = await getDB();
  const existing = await db.get('syncQueue', id);
  if (!existing) return;
  await db.put('syncQueue', {
    ...existing,
    attempts: existing.attempts + 1,
    lastError: errMessage,
  });
}

export async function getSyncConflicts(): Promise<SyncConflictRecord[]> {
  const db = await getDB();
  const items = await db.getAll('syncConflicts');
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function putSyncConflict(conflict: SyncConflictRecord): Promise<void> {
  const db = await getDB();
  await db.put('syncConflicts', conflict);
}

export async function deleteSyncConflict(conflictId: string): Promise<void> {
  const db = await getDB();
  await db.delete('syncConflicts', conflictId);
}

export async function getSyncTombstone(entityType: SyncEntityType, entityId: string): Promise<SyncTombstone | undefined> {
  const db = await getDB();
  return db.get('syncTombstones', makeEntityKey(entityType, entityId));
}

export async function getAllSyncTombstones(): Promise<SyncTombstone[]> {
  const db = await getDB();
  return db.getAll('syncTombstones');
}

export async function clearSyncTombstone(entityType: SyncEntityType, entityId: string): Promise<void> {
  const db = await getDB();
  await db.delete('syncTombstones', makeEntityKey(entityType, entityId));
}

export async function queueRestoredSyncEntries(
  entries: Array<{
    entityType: SyncEntityType;
    entityId: string;
    action: SyncQueueAction;
    updatedAt: string;
    baseUpdatedAt?: string | null;
  }>
): Promise<void> {
  await queueSyncEntries(entries, true);
}

export async function mergeAndCleanupDuplicateDrugs(
  groups: Array<{ primaryId: string; duplicateIds: string[]; displayName: string }>
): Promise<{ mergedGroups: number; removedDrugs: number }> {
  if (groups.length === 0) return { mergedGroups: 0, removedDrugs: 0 };
  const db = await getDB();
  const now = new Date().toISOString();
  const syncBatch: Array<{
    entityType: SyncEntityType;
    entityId: string;
    action: SyncQueueAction;
    updatedAt: string;
    baseUpdatedAt?: string | null;
  }> = [];

  let removedDrugs = 0;

  for (const group of groups) {
    const primary = await db.get('drugs', group.primaryId);
    if (!primary) continue;

    const [
      primaryIngs,
      primaryImgs,
      primaryInts,
      primaryAltA,
      primaryAltB,
      primaryFav,
      primaryMarketAvail,
    ] = await Promise.all([
      db.getAllFromIndex('activeIngredients', 'by-drugId', primary.id),
      db.getAllFromIndex('drugImages', 'by-drugId', primary.id),
      db.getAllFromIndex('drugInteractions', 'by-drugId', primary.id),
      db.getAllFromIndex('alternatives', 'by-drugId', primary.id),
      db.getAllFromIndex('alternatives', 'by-alternativeDrugId', primary.id),
      db.get('favorites', primary.id),
      db.get('marketAvailability', primary.id),
    ]);

    const ingKeys = new Set(
      primaryIngs.map((i) => `${normalizeText(i.name)}|${normalizeText(i.strength)}`)
    );
    const imgSigKeys = new Set(
      primaryImgs.map((im) => `${im.blob.size}|${im.category}|${normalizeText(im.caption)}`)
    );
    const hasPrimaryImage = primaryImgs.some((im) => im.isPrimary);
    const intKeys = new Set(
      primaryInts.map((it) => `${normalizeText(it.interactingSubstance)}|${it.severity}`)
    );
    const altPairs = new Set<string>([
      ...primaryAltA.map((a) => `${a.drugId}->${a.alternativeDrugId}`),
      ...primaryAltB.map((a) => `${a.drugId}->${a.alternativeDrugId}`),
    ]);

    let updatedPrimary = { ...primary };
    let primaryChanged = false;

    for (const dupId of group.duplicateIds) {
      if (dupId === primary.id) continue;
      const dup = await db.get('drugs', dupId);
      if (!dup) continue;

      // Preserve ALL unique categories (primary + linkedCategoryIds) from the merged duplicate!
      const mergedCatSet = new Set<string>([
        ...getAllDrugCategoryIds(updatedPrimary),
        ...getAllDrugCategoryIds(dup),
      ]);
      const nextPrimaryCat = updatedPrimary.categoryId || (Array.from(mergedCatSet)[0] ?? null);
      const nextLinkedCats = normalizeLinkedCategoryIds(nextPrimaryCat, Array.from(mergedCatSet));
      const prevLinkedSig = JSON.stringify(normalizeLinkedCategoryIds(updatedPrimary.categoryId, updatedPrimary.linkedCategoryIds));
      const nextLinkedSig = JSON.stringify(nextLinkedCats);
      if (nextPrimaryCat !== updatedPrimary.categoryId || prevLinkedSig !== nextLinkedSig) {
        updatedPrimary.categoryId = nextPrimaryCat;
        if (nextLinkedCats.length > 0) {
          updatedPrimary.linkedCategoryIds = nextLinkedCats;
        } else {
          delete updatedPrimary.linkedCategoryIds;
        }
        primaryChanged = true;
      }

      // Fill missing text metadata on primary from duplicate
      const fillKeys: Array<keyof Drug> = [
        'categoryId',
        'genericName',
        'brandName',
        'barcode',
        'strength',
        'dosageForm',
        'packSize',
        'dosage',
        'indications',
        'mechanismOfAction',
        'contraindications',
        'sideEffects',
        'manufacturer',
        'countryOfOrigin',
        'pharmacistNotes',
        'adultDose',
        'pediatricDose',
        'warningsAndPrecautions',
      ];
      for (const k of fillKeys) {
        const curVal = updatedPrimary[k];
        const dupVal = dup[k];
        if (
          (!curVal || !hasRichTextContent(String(curVal))) &&
          dupVal &&
          hasRichTextContent(String(dupVal))
        ) {
          (updatedPrimary as Record<string, unknown>)[k] = dupVal;
          primaryChanged = true;
        }
      }

      const [ings, imgs, ints, dupBarcodes, altA, altB, notes, batches, refs, transList, fav, marketAvail, rec] = await Promise.all([
        db.getAllFromIndex('activeIngredients', 'by-drugId', dupId),
        db.getAllFromIndex('drugImages', 'by-drugId', dupId),
        db.getAllFromIndex('drugInteractions', 'by-drugId', dupId),
        db.getAllFromIndex('drugBarcodes', 'by-drugId', dupId),
        db.getAllFromIndex('alternatives', 'by-drugId', dupId),
        db.getAllFromIndex('alternatives', 'by-alternativeDrugId', dupId),
        db.getAllFromIndex('notes', 'by-drugId', dupId),
        db.getAllFromIndex('drugBatches', 'by-drugId', dupId),
        db.getAllFromIndex('medicalReferences', 'by-drugId', dupId),
        db.getAllFromIndex('drugTranslations', 'by-drugId', dupId),
        db.get('favorites', dupId),
        db.get('marketAvailability', dupId),
        db.get('recentlyViewed', dupId),
      ]);

      const primaryExistingBarcodes = await db.getAllFromIndex('drugBarcodes', 'by-drugId', primary.id);
      const primaryBarcodeCodeSet = new Set(primaryExistingBarcodes.map((b) => b.code.trim()));
      if (updatedPrimary.barcode?.trim()) primaryBarcodeCodeSet.add(updatedPrimary.barcode.trim());
      for (const bc of dupBarcodes) {
        if (primaryBarcodeCodeSet.has(bc.code.trim())) {
          await db.delete('drugBarcodes', bc.id);
          syncBatch.push({ entityType: 'drugBarcodes', entityId: bc.id, action: 'delete', updatedAt: now });
        } else {
          primaryBarcodeCodeSet.add(bc.code.trim());
          await db.put('drugBarcodes', {
            ...bc,
            drugId: primary.id,
            isPrimary: false,
            updatedAt: now,
          });
          syncBatch.push({ entityType: 'drugBarcodes', entityId: bc.id, action: 'upsert', updatedAt: now });
        }
      }

      for (const ing of ings) {
        const sig = `${normalizeText(ing.name)}|${normalizeText(ing.strength)}`;
        if (ingKeys.has(sig)) {
          await db.delete('activeIngredients', ing.id);
          syncBatch.push({ entityType: 'activeIngredients', entityId: ing.id, action: 'delete', updatedAt: now });
        } else {
          ingKeys.add(sig);
          const moved = { ...ing, drugId: primary.id };
          await db.put('activeIngredients', moved);
          syncBatch.push({ entityType: 'activeIngredients', entityId: ing.id, action: 'upsert', updatedAt: now });
        }
      }

      for (const img of imgs) {
        const sig = `${img.blob.size}|${img.category}|${normalizeText(img.caption)}`;
        if (imgSigKeys.has(sig)) {
          await db.delete('drugImages', img.id);
          syncBatch.push({ entityType: 'drugImages', entityId: img.id, action: 'delete', updatedAt: now });
        } else {
          imgSigKeys.add(sig);
          const moved = { ...img, drugId: primary.id, isPrimary: hasPrimaryImage ? false : img.isPrimary };
          await db.put('drugImages', moved);
          syncBatch.push({ entityType: 'drugImages', entityId: img.id, action: 'upsert', updatedAt: now });
        }
      }

      for (const inter of ints) {
        const sig = `${normalizeText(inter.interactingSubstance)}|${inter.severity}`;
        if (intKeys.has(sig)) {
          await db.delete('drugInteractions', inter.id);
          syncBatch.push({ entityType: 'drugInteractions', entityId: inter.id, action: 'delete', updatedAt: now });
        } else {
          intKeys.add(sig);
          await db.put('drugInteractions', { ...inter, drugId: primary.id });
          syncBatch.push({ entityType: 'drugInteractions', entityId: inter.id, action: 'upsert', updatedAt: now });
        }
      }

      for (const alt of [...altA, ...altB]) {
        const nextDrugId = alt.drugId === dupId ? primary.id : alt.drugId;
        const nextAltId = alt.alternativeDrugId === dupId ? primary.id : alt.alternativeDrugId;
        const pairKey = `${nextDrugId}->${nextAltId}`;
        if (nextDrugId === nextAltId || altPairs.has(pairKey)) {
          await db.delete('alternatives', alt.id);
          syncBatch.push({ entityType: 'alternatives', entityId: alt.id, action: 'delete', updatedAt: now });
        } else {
          altPairs.add(pairKey);
          await db.put('alternatives', { ...alt, drugId: nextDrugId, alternativeDrugId: nextAltId });
          syncBatch.push({ entityType: 'alternatives', entityId: alt.id, action: 'upsert', updatedAt: now });
        }
      }

      for (const note of notes) {
        await db.put('notes', { ...note, drugId: primary.id, updatedAt: now });
        syncBatch.push({ entityType: 'notes', entityId: note.id, action: 'upsert', updatedAt: now });
      }
      for (const batch of batches) {
        await db.put('drugBatches', { ...batch, drugId: primary.id, updatedAt: now });
        syncBatch.push({ entityType: 'drugBatches', entityId: batch.id, action: 'upsert', updatedAt: now });
      }
      for (const ref of refs) {
        await db.put('medicalReferences', { ...ref, drugId: primary.id, updatedAt: now });
        syncBatch.push({ entityType: 'medicalReferences', entityId: ref.id, action: 'upsert', updatedAt: now });
      }
      for (const tr of transList) {
        const targetId = makeDrugTranslationId(primary.id, tr.fieldKey);
        const existingPrimaryTr = await db.get('drugTranslations', targetId);
        await db.delete('drugTranslations', tr.id);
        syncBatch.push({ entityType: 'drugTranslations', entityId: tr.id, action: 'delete', updatedAt: now });
        if (!existingPrimaryTr) {
          await db.put('drugTranslations', { ...tr, id: targetId, drugId: primary.id, updatedAt: now });
          syncBatch.push({ entityType: 'drugTranslations', entityId: targetId, action: 'upsert', updatedAt: now });
        }
      }

      if (fav) {
        await db.delete('favorites', dupId);
        syncBatch.push({ entityType: 'favorites', entityId: dupId, action: 'delete', updatedAt: now });
        if (!primaryFav) {
          await db.put('favorites', { drugId: primary.id, createdAt: fav.createdAt || now });
          syncBatch.push({ entityType: 'favorites', entityId: primary.id, action: 'upsert', updatedAt: now });
        }
      }
      if (marketAvail) {
        await db.delete('marketAvailability', dupId);
        syncBatch.push({ entityType: 'marketAvailability', entityId: dupId, action: 'delete', updatedAt: now });
        if (!primaryMarketAvail) {
          await db.put('marketAvailability', { drugId: primary.id, createdAt: marketAvail.createdAt || now });
          syncBatch.push({ entityType: 'marketAvailability', entityId: primary.id, action: 'upsert', updatedAt: now });
        }
      }
      if (rec) {
        await db.delete('recentlyViewed', dupId);
        syncBatch.push({ entityType: 'recentlyViewed', entityId: dupId, action: 'delete', updatedAt: now });
      }

      await db.delete('drugs', dupId);
      syncBatch.push({ entityType: 'drugs', entityId: dupId, action: 'delete', updatedAt: now });
      removedDrugs++;
    }

    if (primaryChanged) {
      updatedPrimary = { ...updatedPrimary, updatedAt: now };
      await db.put('drugs', updatedPrimary);
      syncBatch.push({
        entityType: 'drugs',
        entityId: primary.id,
        action: 'upsert',
        updatedAt: now,
        baseUpdatedAt: primary.updatedAt,
      });
    }

    const historyEntry: ChangeHistoryEntry = {
      id: generateId(),
      entityType: 'drug',
      entityId: primary.id,
      entityName: group.displayName,
      action: 'update',
      summary: `تم دمج ${group.duplicateIds.length} سجل مكرر في الدواء "${group.displayName}" مع الحفاظ على الصور والبيانات`,
      timestamp: now,
    };
    await db.put('changeHistory', historyEntry);
    syncBatch.push({ entityType: 'changeHistory', entityId: historyEntry.id, action: 'upsert', updatedAt: now });
  }

  await queueSyncEntries(syncBatch, true);
  return { mergedGroups: groups.length, removedDrugs };
}

export async function markBackupRestoredForSync(): Promise<void> {
  await markAllExistingForSync({ forceReseed: true });
}

export async function markAllExistingForSync(options?: {
  onlyIfNotSeededForUid?: string;
  forceReseed?: boolean;
  expectedOwnerUid?: string;
  forceExplicitOnboarding?: boolean;
}): Promise<number> {
  if (!isPharmacySyncEnabled() && !options?.forceExplicitOnboarding) {
    return 0;
  }
  const uid = options?.onlyIfNotSeededForUid || options?.expectedOwnerUid;
  const activeScope = getActiveStorageScope();

  // Hard isolation guard: never seed/queue records into a different user's account
  if (uid) {
    const check = await verifyActiveDbOwnership(uid);
    if (!check.ok) {
      throw new Error(
        `OWNERSHIP_MISMATCH: refused to queue local records for uid=${uid} (activeScope=${check.activeScope}, dbOwner=${check.recordedOwnerUid || 'none'})`
      );
    }
  } else if (isAuthenticatedStorageScope(activeScope)) {
    const check = await verifyActiveDbOwnership(activeScope);
    if (!check.ok) {
      throw new Error(
        `OWNERSHIP_MISMATCH: refused to queue local records under scope=${activeScope} (dbOwner=${check.recordedOwnerUid || 'none'})`
      );
    }
  }

  const db = await getDB();
  if (uid && !options?.forceReseed) {
    const seedKey = `initial_seed_completed_${uid}`;
    const alreadySeeded = await db.get('syncMeta', seedKey);
    if (alreadySeeded?.value === true) {
      return 0;
    }
  }

  // Also refuse automatic first-time seeding if syncMeta contains another UID's seed marker
  if (uid && !options?.forceReseed) {
    const allMeta = await db.getAll('syncMeta');
    const foreignSeed = allMeta.find(
      (m) =>
        typeof m.key === 'string' &&
        m.key.startsWith('initial_seed_completed_') &&
        m.key !== `initial_seed_completed_${uid}` &&
        m.value === true
    );
    if (foreignSeed) {
      throw new Error(
        `OWNERSHIP_MISMATCH: local DB contains seed marker (${foreignSeed.key}) belonging to another account.`
      );
    }
  }

  const now = new Date().toISOString();
  const [
    categories,
    drugs,
    drugBarcodes,
    activeIngredients,
    drugImages,
    alternatives,
    favorites,
    marketAvailability,
    notes,
    noteAttachments,
    drugInteractions,
    drugBatches,
    drugTranslations,
    medicalReferences,
    interactionRules,
    changeHistory,
    recentlyViewed,
    emergencySales,
    emergencySaleItems,
    emergencySaleAudits,
    emergencyCatalogItems,
    gpSections,
    gpTopics,
    gpAttachments,
  ] = await Promise.all([
    db.getAll('categories'),
    db.getAll('drugs'),
    db.getAll('drugBarcodes'),
    db.getAll('activeIngredients'),
    db.getAll('drugImages'),
    db.getAll('alternatives'),
    db.getAll('favorites'),
    db.getAll('marketAvailability'),
    db.getAll('notes'),
    db.getAll('noteAttachments'),
    db.getAll('drugInteractions'),
    db.getAll('drugBatches'),
    db.getAll('drugTranslations'),
    db.getAll('medicalReferences'),
    db.getAll('interactionRules'),
    db.getAll('changeHistory'),
    db.getAll('recentlyViewed'),
    db.getAll('emergencySales'),
    db.getAll('emergencySaleItems'),
    db.getAll('emergencySaleAudits'),
    db.getAll('emergencyCatalogItems'),
    db.getAll('gpSections'),
    db.getAll('gpTopics'),
    db.getAll('gpAttachments'),
  ]);

  const existingQueue = await db.getAll('syncQueue');
  const existingKeys = new Set(existingQueue.map((q) => q.entityKey));
  const batch: Array<{
    entityType: SyncEntityType;
    entityId: string;
    action: SyncQueueAction;
    updatedAt: string;
    baseUpdatedAt?: string | null;
  }> = [];

  const pushIfMissing = (entityType: SyncEntityType, entityId: string, updatedAt: string) => {
    const key = makeEntityKey(entityType, entityId);
    if (!existingKeys.has(key)) {
      batch.push({ entityType, entityId, action: 'upsert', updatedAt, baseUpdatedAt: null });
    }
  };

  for (const x of categories) pushIfMissing('categories', x.id, x.updatedAt || now);
  for (const x of drugs) pushIfMissing('drugs', x.id, x.updatedAt || now);
  for (const x of drugBarcodes) pushIfMissing('drugBarcodes', x.id, x.updatedAt || now);
  for (const x of activeIngredients) pushIfMissing('activeIngredients', x.id, now);
  for (const x of drugImages) pushIfMissing('drugImages', x.id, x.createdAt || now);
  for (const x of alternatives) pushIfMissing('alternatives', x.id, x.createdAt || now);
  for (const x of favorites) pushIfMissing('favorites', x.drugId, x.createdAt || now);
  for (const x of marketAvailability) pushIfMissing('marketAvailability', x.drugId, x.createdAt || now);
  for (const x of notes) pushIfMissing('notes', x.id, x.updatedAt || now);
  for (const x of noteAttachments) pushIfMissing('noteAttachments', x.id, x.createdAt || now);
  for (const x of drugInteractions) pushIfMissing('drugInteractions', x.id, now);
  for (const x of drugBatches) pushIfMissing('drugBatches', x.id, x.updatedAt || now);
  for (const x of drugTranslations) pushIfMissing('drugTranslations', x.id, x.updatedAt || now);
  for (const x of medicalReferences) pushIfMissing('medicalReferences', x.id, x.updatedAt || now);
  for (const x of interactionRules) pushIfMissing('interactionRules', x.id, x.updatedAt || now);
  for (const x of emergencySales) {
    if (x.status !== 'deleted') pushIfMissing('emergencySales', x.id, x.updatedAt || now);
  }
  for (const x of emergencySaleItems) {
    if (!x.deleted) pushIfMissing('emergencySaleItems', x.id, x.updatedAt || now);
  }
  for (const x of emergencySaleAudits) {
    pushIfMissing('emergencySaleAudits', x.id, x.timestamp || now);
  }
  for (const x of emergencyCatalogItems) {
    if (!x.deleted) pushIfMissing('emergencyCatalogItems', x.id, x.updatedAt || now);
  }
  for (const x of gpSections) pushIfMissing('gpSections', x.id, x.updatedAt || now);
  for (const x of gpTopics) pushIfMissing('gpTopics', x.id, x.updatedAt || now);
  for (const x of gpAttachments) pushIfMissing('gpAttachments', x.id, x.updatedAt || x.createdAt || now);

  // Cap audit history and recentlyViewed initial backfill to avoid burning Firestore quota on large histories
  const recentHistory = [...changeHistory]
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, 100);
  for (const x of recentHistory) pushIfMissing('changeHistory', x.id, x.timestamp || now);

  const recentViews = [...recentlyViewed]
    .sort((a, b) => b.viewedAt.localeCompare(a.viewedAt))
    .slice(0, 30);
  for (const x of recentViews) pushIfMissing('recentlyViewed', x.drugId, x.viewedAt || now);

  if (batch.length > 0) {
    await queueSyncEntries(batch, false);
  }

  if (uid) {
    await db.put('syncMeta', {
      key: DB_OWNER_UID_META_KEY,
      value: uid,
      updatedAt: now,
    });
    await db.put('syncMeta', {
      key: `initial_seed_completed_${uid}`,
      value: true,
      updatedAt: now,
    });
  }

  return batch.length;
}

export async function readLocalEntityForSync(
  entityType: SyncEntityType,
  entityId: string
): Promise<unknown | null> {
  const db = await getDB();
  if (entityType === 'settings') {
    return getSyncMeta<SyncedAppSettings>('synced_settings');
  }
  return (await db.get(entityType, entityId)) ?? null;
}

export async function applyRemoteEntityDirect(
  entityType: SyncEntityType,
  record: unknown
): Promise<void> {
  const db = await getDB();
  if (entityType === 'settings') {
    await db.put('syncMeta', {
      key: 'synced_settings',
      value: record,
      updatedAt: new Date().toISOString(),
    });
    return;
  }
  if (entityType === 'categories' && record && typeof record === 'object') {
    const rec = record as Category;
    await db.put('categories', {
      ...rec,
      nameAr: capitalizeFirstLetter(rec.nameAr || ''),
      nameEn: capitalizeFirstLetter(rec.nameEn || ''),
    });
    return;
  }
  if (entityType === 'drugs' && record && typeof record === 'object') {
    const rec = record as Drug;
    await db.put('drugs', {
      ...rec,
      brandName: capitalizeFirstLetter(rec.brandName || ''),
      genericName: capitalizeFirstLetter(rec.genericName || ''),
    });
    return;
  }
  if (entityType === 'activeIngredients' && record && typeof record === 'object') {
    const rec = record as ActiveIngredient;
    await db.put('activeIngredients', {
      ...rec,
      name: capitalizeFirstLetter(rec.name || ''),
    });
    return;
  }
  await db.put(entityType, record as never);
}

export async function deleteRemoteEntityDirect(
  entityType: SyncEntityType,
  entityId: string
): Promise<void> {
  const db = await getDB();
  if (entityType === 'settings') return;
  await db.delete(entityType, entityId);
}

// ---------- EMERGENCY POS SALES & TITAN RECONCILIATION (v8.0 OFFLINE-FIRST) ----------

export interface LocalDeviceTimestamps {
  saleDateLocal: string;
  saleDateDisplay: string;
  saleTimeLocal: string;
  saleTimestampLocal: string;
  saleTimezoneOffset: number;
}

export function formatLocalDeviceTimestamps(date = new Date()): LocalDeviceTimestamps {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');

  // Minutes ahead of UTC (e.g. +180 for AST UTC+3)
  const eastOffsetMin = -date.getTimezoneOffset();
  const sign = eastOffsetMin >= 0 ? '+' : '-';
  const absMin = Math.abs(eastOffsetMin);
  const offH = String(Math.floor(absMin / 60)).padStart(2, '0');
  const offM = String(absMin % 60).padStart(2, '0');

  return {
    saleDateLocal: `${year}-${month}-${day}`,
    saleDateDisplay: `${day}/${month}/${year}`,
    saleTimeLocal: `${hours}:${minutes}:${seconds}`,
    saleTimestampLocal: `${year}-${month}-${day}T${hours}:${minutes}:${seconds}${sign}${offH}:${offM}`,
    saleTimezoneOffset: eastOffsetMin,
  };
}

export function roundMoney2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export function parseEmergencyUnitPrice(raw?: string | number | null): number {
  const optional = parseOptionalEmergencyPrice(raw);
  return optional ?? 0;
}

export function parseOptionalEmergencyPrice(raw?: string | number | null): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? roundMoney2(raw) : null;
  }
  const text = String(raw).trim();
  if (!text) return null;
  const normalized = text
    .replace(/[٠-٩]/g, (ch) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch)))
    .replace(/,/g, '.');
  const match = normalized.match(/(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) && num >= 0 ? roundMoney2(num) : null;
}

export function isEmergencyItemNamed(item: {
  brandName?: string | null;
  hasName?: boolean;
}): boolean {
  const clean = String(item.brandName ?? '').trim();
  if (!clean || clean === 'صنف بدون اسم') return false;
  if (item.hasName === false) return false;
  return true;
}

export function isEmergencyPriceDefined(item: {
  unitPrice?: number | null;
  priceDefined?: boolean;
  priceStatus?: string;
  priceSource?: string;
}): boolean {
  if (item.priceDefined === false) return false;
  if (item.priceStatus === 'unspecified') return false;
  if (item.priceSource === 'unspecified') return false;
  if (item.unitPrice === null || item.unitPrice === undefined) return false;
  return Number.isFinite(Number(item.unitPrice)) && Number(item.unitPrice) >= 0;
}

export function getEmergencyItemDisplayName(item: {
  brandName?: string | null;
  barcode?: string;
  hasBarcode?: boolean;
  hasName?: boolean;
}): string {
  if (isEmergencyItemNamed(item)) {
    return String(item.brandName).trim();
  }
  if (item.barcode && item.barcode.trim()) {
    return `صنف بدون اسم (${item.barcode.trim()})`;
  }
  return 'صنف بدون اسم';
}

export interface EmergencySaleAggregates {
  itemCount: number;
  totalUnits: number;
  pricedSubtotalGross: number;
  pricedSubtotalNet: number;
  discountTotal: number;
  grossTotal: number | null;
  netTotal: number | null;
  hasIncompletePrices: boolean;
  unpricedItemsCount: number;
  unnamedItemsCount: number;
}

export function computeEmergencySaleAggregates(items: EmergencySaleItem[]): EmergencySaleAggregates {
  let pricedSubtotalGross = 0;
  let pricedSubtotalNet = 0;
  let discountTotal = 0;
  let totalUnits = 0;
  let unpricedItemsCount = 0;
  let unnamedItemsCount = 0;

  for (const item of items) {
    totalUnits += Math.max(1, Math.round(Number(item.quantity) || 1));
    if (!isEmergencyItemNamed(item)) {
      unnamedItemsCount += 1;
    }
    if (isEmergencyPriceDefined(item)) {
      const unitP = roundMoney2(Number(item.unitPrice));
      const qty = Math.max(1, Math.round(Number(item.quantity) || 1));
      const g = item.grossTotal !== null && item.grossTotal !== undefined && Number.isFinite(Number(item.grossTotal))
        ? roundMoney2(Number(item.grossTotal))
        : roundMoney2(unitP * qty);
      const disc = roundMoney2(Math.min(g, Math.max(0, Number(item.lineDiscount) || 0)));
      const n = item.netTotal !== null && item.netTotal !== undefined && Number.isFinite(Number(item.netTotal))
        ? roundMoney2(Number(item.netTotal))
        : roundMoney2(g - disc);
      pricedSubtotalGross = roundMoney2(pricedSubtotalGross + g);
      pricedSubtotalNet = roundMoney2(pricedSubtotalNet + n);
      discountTotal = roundMoney2(discountTotal + disc);
    } else {
      unpricedItemsCount += 1;
    }
  }

  const hasIncompletePrices = unpricedItemsCount > 0;
  return {
    itemCount: items.length,
    totalUnits,
    pricedSubtotalGross,
    pricedSubtotalNet,
    discountTotal,
    grossTotal: hasIncompletePrices ? null : pricedSubtotalGross,
    netTotal: hasIncompletePrices ? null : pricedSubtotalNet,
    hasIncompletePrices,
    unpricedItemsCount,
    unnamedItemsCount,
  };
}

export function findDrugMatchByBarcode(
  drugs: DrugFull[],
  rawCode: string
): { drug: DrugFull; matchedBarcode: string } | null {
  const trimmed = rawCode.trim();
  if (!trimmed) return null;
  const parsed = parseGS1Barcode(trimmed);

  // 1. Exact verbatim match first across persisted drugBarcodes and primary barcode (preserves leading zeros)
  for (const drug of drugs) {
    if (drug.barcodes && drug.barcodes.length > 0) {
      const exactBc = drug.barcodes.find((bc) => bc.code.trim() === trimmed);
      if (exactBc) {
        return { drug, matchedBarcode: exactBc.code.trim() };
      }
    }
    if (drug.barcode && drug.barcode.trim() === trimmed) {
      return { drug, matchedBarcode: drug.barcode.trim() };
    }
  }

  // 2. GS1 / normalized primaryCode match fallback
  if (parsed.primaryCode) {
    for (const drug of drugs) {
      if (drug.barcodes && drug.barcodes.length > 0) {
        const matchedBc = drug.barcodes.find((bc) => bc.code && barcodesMatch(bc.code, parsed));
        if (matchedBc) {
          return { drug, matchedBarcode: matchedBc.code.trim() || parsed.primaryCode };
        }
      }
      if (drug.barcode && barcodesMatch(drug.barcode, parsed)) {
        return { drug, matchedBarcode: drug.barcode.trim() || parsed.primaryCode };
      }
    }
  }

  return null;
}

export function findEmergencyCatalogMatchByBarcode(
  catalogItems: EmergencyCatalogItem[],
  rawCode: string
): { catalogItem: EmergencyCatalogItem; matchedBarcode: string } | null {
  const trimmed = rawCode.trim();
  if (!trimmed) return null;
  const active = catalogItems.filter((c) => !c.deleted);

  // 1. Exact verbatim match first (preserves leading zeros)
  const exact = active.find((c) => c.barcode.trim() === trimmed);
  if (exact) {
    return { catalogItem: exact, matchedBarcode: exact.barcode.trim() };
  }

  // 2. GS1 / normalized primaryCode match fallback
  const parsed = parseGS1Barcode(trimmed);
  if (parsed.primaryCode) {
    const gs1Hit = active.find((c) => c.barcode && barcodesMatch(c.barcode, parsed));
    if (gs1Hit) {
      return { catalogItem: gs1Hit, matchedBarcode: gs1Hit.barcode.trim() || parsed.primaryCode };
    }
  }

  return null;
}

export async function saveEmergencyCatalogBarcode(input: {
  barcode: string;
  brandName?: string;
  genericName?: string;
  strength?: string;
  dosageForm?: string;
  packSize?: string;
  unitPrice?: number | null;
  priceSource?: EmergencyPriceSource;
  priceSourceNote?: string;
  priceSourceUrl?: string;
  priceCheckedAt?: string;
  notes?: string;
  linkedDrugId?: string | null;
  drugs?: DrugFull[];
  actorUid?: string;
  actorName?: string;
  deviceDate?: Date;
}): Promise<{
  status: 'created' | 'duplicate_drug' | 'duplicate_catalog';
  catalogItem?: EmergencyCatalogItem;
  matchedDrug?: DrugFull;
  matchedBarcode: string;
  validation: EmergencyBarcodeValidationResult;
}> {
  const trimmedBarcode = String(input.barcode ?? '').trim();
  if (!trimmedBarcode) {
    throw new Error('يجب إدخال رقم الباركود لحفظ الصنف.');
  }

  const db = await getDB();
  const validation = validateEmergencyBarcode(trimmedBarcode);

  // Check duplicate in main Drug Encyclopedia first (from provided list or DB fallback)
  let mainDrugs = input.drugs;
  if (!mainDrugs) {
    const [rawDrugs, rawBarcodes] = await Promise.all([db.getAll('drugs'), db.getAll('drugBarcodes')]);
    const bcMap = new Map<string, DrugBarcode[]>();
    for (const bc of rawBarcodes) {
      const arr = bcMap.get(bc.drugId) || [];
      arr.push(bc);
      bcMap.set(bc.drugId, arr);
    }
    mainDrugs = rawDrugs.map((d) => ({
      ...d,
      ingredients: [],
      images: [],
      interactions: [],
      barcodes: bcMap.get(d.id) || [],
      isFavorite: false,
      isMarketAvailable: false,
    }));
  }

  const drugHit = findDrugMatchByBarcode(mainDrugs, trimmedBarcode);
  if (drugHit) {
    return {
      status: 'duplicate_drug',
      matchedDrug: drugHit.drug,
      matchedBarcode: drugHit.matchedBarcode,
      validation,
    };
  }

  // Check duplicate in Emergency Catalog store directly (authoritative)
  const existingCatalog = await db.getAll('emergencyCatalogItems');
  const catalogHit = findEmergencyCatalogMatchByBarcode(existingCatalog, trimmedBarcode);
  if (catalogHit) {
    return {
      status: 'duplicate_catalog',
      catalogItem: catalogHit.catalogItem,
      matchedBarcode: catalogHit.matchedBarcode,
      validation,
    };
  }

  const nowIso = new Date().toISOString();
  const localTs = formatLocalDeviceTimestamps(input.deviceDate || new Date());
  const actorName = (input.actorName || '').trim() || 'الصيدلي المحلي';
  const cleanBrand = capitalizeFirstLetter((input.brandName || '').trim());
  const parsedPrice = parseOptionalEmergencyPrice(input.unitPrice);

  const record: EmergencyCatalogItem = {
    id: generateId(),
    barcode: trimmedBarcode,
    barcodeValid: validation.valid,
    ...(validation.symbology ? { barcodeSymbology: validation.symbology } : {}),
    ...(validation.warningAr ? { barcodeWarning: validation.warningAr } : {}),
    brandName: cleanBrand,
    genericName: capitalizeFirstLetter((input.genericName || '').trim()),
    strength: (input.strength || '').trim(),
    dosageForm: (input.dosageForm || '').trim(),
    packSize: (input.packSize || '').trim(),
    unitPrice: parsedPrice,
    priceSource: parsedPrice !== null ? (input.priceSource || 'manual') : 'unspecified',
    ...(input.priceSourceNote ? { priceSourceNote: input.priceSourceNote.trim() } : {}),
    ...(input.priceSourceUrl ? { priceSourceUrl: input.priceSourceUrl.trim() } : {}),
    ...(input.priceCheckedAt ? { priceCheckedAt: input.priceCheckedAt } : {}),
    ...(input.notes ? { notes: input.notes.trim() } : {}),
    linkedDrugId: input.linkedDrugId ?? null,
    addedDateLocal: localTs.saleDateLocal,
    addedDateDisplay: localTs.saleDateDisplay,
    addedTimeLocal: localTs.saleTimeLocal,
    addedTimestampLocal: localTs.saleTimestampLocal,
    addedTimezoneOffset: localTs.saleTimezoneOffset,
    ...(input.actorUid ? { addedByUid: input.actorUid } : {}),
    addedByName: actorName,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const historyEntry: ChangeHistoryEntry = {
    id: generateId(),
    entityType: 'emergency_sale',
    entityId: record.id,
    entityName: cleanBrand ? `${cleanBrand} (${trimmedBarcode})` : `كود طوارئ ${trimmedBarcode}`,
    action: 'create',
    summary: `تكويد وحفظ صنف طوارئ بالباركود ${trimmedBarcode}${cleanBrand ? ` — ${cleanBrand}` : ' (بدون اسم)'}${parsedPrice !== null ? ` — ${parsedPrice.toFixed(2)} ر.س` : ' — السعر غير محدد'}`,
    timestamp: nowIso,
  };

  const tx = db.transaction(['emergencyCatalogItems', 'changeHistory'], 'readwrite');
  await tx.objectStore('emergencyCatalogItems').put(record);
  await tx.objectStore('changeHistory').put(historyEntry);
  await tx.done;

  const verified = await db.get('emergencyCatalogItems', record.id);
  if (!verified) {
    throw new Error('تعذر التحقق من حفظ كود الصنف محلياً.');
  }

  await queueSyncEntries([
    {
      entityType: 'emergencyCatalogItems',
      entityId: record.id,
      action: 'upsert',
      updatedAt: nowIso,
      baseUpdatedAt: null,
    },
    {
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: nowIso,
      baseUpdatedAt: null,
    },
  ]);

  return {
    status: 'created',
    catalogItem: record,
    matchedBarcode: trimmedBarcode,
    validation,
  };
}

export async function updateEmergencyCatalogItem(input: {
  id: string;
  brandName?: string;
  genericName?: string;
  strength?: string;
  dosageForm?: string;
  packSize?: string;
  unitPrice?: number | null;
  priceSource?: EmergencyPriceSource;
  priceSourceNote?: string;
  priceSourceUrl?: string;
  notes?: string;
  syncToUncompletedSaleItems?: boolean;
  actorName?: string;
  actorUid?: string;
}): Promise<{ catalogItem: EmergencyCatalogItem; updatedSaleItemsCount: number }> {
  const db = await getDB();
  const existing = await db.get('emergencyCatalogItems', input.id);
  if (!existing || existing.deleted) {
    throw new Error('صنف الطوارئ المطلوب غير موجود.');
  }

  const nowIso = new Date().toISOString();
  const nextBrand =
    input.brandName !== undefined ? capitalizeFirstLetter(input.brandName.trim()) : existing.brandName;
  const nextGeneric =
    input.genericName !== undefined
      ? capitalizeFirstLetter(input.genericName.trim())
      : existing.genericName;
  const nextStrength = input.strength !== undefined ? input.strength.trim() : existing.strength;
  const nextDosageForm = input.dosageForm !== undefined ? input.dosageForm.trim() : existing.dosageForm;
  const nextPackSize = input.packSize !== undefined ? input.packSize.trim() : existing.packSize;
  const nextPrice =
    input.unitPrice !== undefined ? parseOptionalEmergencyPrice(input.unitPrice) : existing.unitPrice;
  const nextNotes = input.notes !== undefined ? input.notes.trim() : existing.notes;
  const nextPriceSource: EmergencyPriceSource =
    nextPrice === null
      ? 'unspecified'
      : input.priceSource && input.priceSource !== 'unspecified'
        ? input.priceSource
        : existing.priceSource && existing.priceSource !== 'unspecified'
          ? existing.priceSource
          : 'manual';

  const updated: EmergencyCatalogItem = {
    ...existing,
    brandName: nextBrand,
    genericName: nextGeneric,
    strength: nextStrength,
    dosageForm: nextDosageForm,
    packSize: nextPackSize,
    unitPrice: nextPrice,
    priceSource: nextPriceSource,
    ...(input.priceSourceNote !== undefined
      ? { priceSourceNote: input.priceSourceNote.trim() || undefined }
      : {}),
    ...(input.priceSourceUrl !== undefined
      ? { priceSourceUrl: input.priceSourceUrl.trim() || undefined }
      : {}),
    ...(nextPrice !== null && input.priceSource === 'google' ? { priceCheckedAt: nowIso } : {}),
    ...(nextNotes ? { notes: nextNotes } : { notes: undefined }),
    updatedAt: nowIso,
  };
  if (!updated.notes) delete updated.notes;
  if (!updated.priceSourceNote) delete updated.priceSourceNote;
  if (!updated.priceSourceUrl) delete updated.priceSourceUrl;

  await db.put('emergencyCatalogItems', updated);
  await queueSyncEntries([
    {
      entityType: 'emergencyCatalogItems',
      entityId: updated.id,
      action: 'upsert',
      updatedAt: nowIso,
      baseUpdatedAt: existing.updatedAt,
    },
  ]);

  let updatedSaleItemsCount = 0;
  if (input.syncToUncompletedSaleItems && existing.barcode.trim()) {
    const allSaleItems = await db.getAllFromIndex('emergencySaleItems', 'by-barcode', existing.barcode.trim());
    const matchingUncompleted = allSaleItems.filter(
      (si) => !si.deleted && (!isEmergencyItemNamed(si) || !isEmergencyPriceDefined(si))
    );
    if (matchingUncompleted.length > 0) {
      const res = await completeEmergencySaleItemsBatch({
        updates: matchingUncompleted.map((si) => ({
          itemId: si.id,
          brandName: !isEmergencyItemNamed(si) && updated.brandName ? updated.brandName : undefined,
          genericName: !si.genericName && updated.genericName ? updated.genericName : undefined,
          strength: !si.strength && updated.strength ? updated.strength : undefined,
          dosageForm: !si.dosageForm && updated.dosageForm ? updated.dosageForm : undefined,
          packSize: !si.packSize && updated.packSize ? updated.packSize : undefined,
          unitPrice: !isEmergencyPriceDefined(si) && updated.unitPrice !== null ? updated.unitPrice : undefined,
          priceSource:
            !isEmergencyPriceDefined(si) && updated.unitPrice !== null
              ? updated.priceSource || 'manual'
              : undefined,
        })),
        actorName: input.actorName,
        actorUid: input.actorUid,
        syncToCatalog: false,
      });
      updatedSaleItemsCount = res.updatedItemsCount;
    }
  }

  return { catalogItem: updated, updatedSaleItemsCount };
}

export async function updateEmergencyCatalogItemsBatch(input: {
  itemIds: string[];
  patch: {
    brandName?: string;
    genericName?: string;
    strength?: string;
    dosageForm?: string;
    packSize?: string;
    unitPrice?: number | null;
    notes?: string;
  };
  syncToUncompletedSaleItems?: boolean;
  actorName?: string;
  actorUid?: string;
}): Promise<{ updatedCatalogCount: number; updatedSaleItemsCount: number }> {
  const uniqueIds = Array.from(new Set(input.itemIds));
  if (uniqueIds.length === 0) return { updatedCatalogCount: 0, updatedSaleItemsCount: 0 };

  let updatedCatalogCount = 0;
  let updatedSaleItemsCount = 0;

  for (const id of uniqueIds) {
    const res = await updateEmergencyCatalogItem({
      id,
      brandName: input.patch.brandName,
      genericName: input.patch.genericName,
      strength: input.patch.strength,
      dosageForm: input.patch.dosageForm,
      packSize: input.patch.packSize,
      unitPrice: input.patch.unitPrice,
      notes: input.patch.notes,
      syncToUncompletedSaleItems: input.syncToUncompletedSaleItems,
      actorName: input.actorName,
      actorUid: input.actorUid,
    });
    updatedCatalogCount += 1;
    updatedSaleItemsCount += res.updatedSaleItemsCount;
  }

  return { updatedCatalogCount, updatedSaleItemsCount };
}

export async function deleteEmergencyCatalogItem(id: string): Promise<void> {
  const db = await getDB();
  const existing = await db.get('emergencyCatalogItems', id);
  if (!existing) return;
  const nowIso = new Date().toISOString();
  await db.delete('emergencyCatalogItems', id);
  await queueSyncEntries([
    {
      entityType: 'emergencyCatalogItems',
      entityId: id,
      action: 'delete',
      updatedAt: nowIso,
      baseUpdatedAt: existing.updatedAt,
    },
  ]);
}

export interface SaveEmergencySaleItemInput {
  drugId: string | null;
  emergencyCatalogId?: string | null;
  brandName?: string;
  genericName?: string;
  strength?: string;
  dosageForm?: string;
  packSize?: string;
  barcode?: string;
  hasBarcode?: boolean;
  unitPrice: number | null;
  savedReferencePrice?: string;
  quantity: number;
  lineDiscount?: number;
  catalogStatus: EmergencyCatalogStatus;
  priceSource: EmergencyPriceSource;
  priceSourceNote?: string;
  priceSourceUrl?: string;
  priceCheckedAt?: string;
  itemNotes?: string;
}

export interface SaveEmergencySaleInput {
  items: SaveEmergencySaleItemInput[];
  notes?: string;
  actorUid?: string;
  actorName?: string;
  deviceDate?: Date;
}

export async function saveEmergencySale(
  input: SaveEmergencySaleInput
): Promise<{ sale: EmergencySale; items: EmergencySaleItem[]; audit: EmergencySaleAuditEntry }> {
  if (!input.items || input.items.length === 0) {
    throw new Error('لا يمكن حفظ عملية بيع فارغة. أضف صنفاً واحداً على الأقل.');
  }

  const db = await getDB();
  const nowIso = new Date().toISOString();
  const localTs = formatLocalDeviceTimestamps(input.deviceDate || new Date());
  const saleId = generateId();
  const actorName = (input.actorName || '').trim() || 'الصيدلي المحلي';

  // Generate sequential daily receipt number (e.g., EMG-20261210-0001)
  const sameDaySales = await db.getAllFromIndex('emergencySales', 'by-saleDateLocal', localTs.saleDateLocal);
  const compactDate = localTs.saleDateLocal.replace(/-/g, '');
  let maxSeq = sameDaySales.length;
  for (const s of sameDaySales) {
    const m = /-(\d+)$/.exec(s.receiptNumber || '');
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  const receiptNumber = `EMG-${compactDate}-${String(maxSeq + 1).padStart(4, '0')}`;

  const builtItems: EmergencySaleItem[] = input.items.map((raw) => {
    const qty = Math.max(1, Math.round(Number(raw.quantity) || 1));
    const parsedPrice = parseOptionalEmergencyPrice(raw.unitPrice);
    const priceDefined = parsedPrice !== null;
    const grossTotal = priceDefined ? roundMoney2(parsedPrice * qty) : null;
    const lineDiscount =
      priceDefined && grossTotal !== null
        ? roundMoney2(Math.min(grossTotal, Math.max(0, Number(raw.lineDiscount) || 0)))
        : 0;
    const netTotal = priceDefined && grossTotal !== null ? roundMoney2(grossTotal - lineDiscount) : null;

    const preservedBarcode = String(raw.barcode ?? '').trim();
    const hasBarcode = raw.hasBarcode !== undefined ? Boolean(raw.hasBarcode) : Boolean(preservedBarcode);
    const barcodeValidation = hasBarcode && preservedBarcode ? validateEmergencyBarcode(preservedBarcode) : null;
    const cleanBrand = capitalizeFirstLetter((raw.brandName || '').trim());
    const hasName = Boolean(cleanBrand && cleanBrand !== 'صنف بدون اسم');
    const resolvedPriceSource: EmergencyPriceSource = !priceDefined
      ? 'unspecified'
      : raw.priceSource === 'unspecified'
        ? 'manual'
        : raw.priceSource;

    return {
      id: generateId(),
      saleId,
      receiptNumber,
      drugId: raw.drugId || null,
      ...(raw.emergencyCatalogId ? { emergencyCatalogId: raw.emergencyCatalogId } : {}),
      brandName: hasName ? cleanBrand : '',
      hasName,
      genericName: capitalizeFirstLetter((raw.genericName || '').trim()),
      strength: (raw.strength || '').trim(),
      dosageForm: (raw.dosageForm || '').trim(),
      packSize: (raw.packSize || '').trim(),
      barcode: hasBarcode ? preservedBarcode : '',
      hasBarcode,
      ...(barcodeValidation
        ? {
            barcodeValid: barcodeValidation.valid,
            ...(barcodeValidation.warningAr ? { barcodeWarning: barcodeValidation.warningAr } : {}),
          }
        : {}),
      unitPrice: parsedPrice,
      priceDefined,
      priceStatus: priceDefined ? 'defined' : 'unspecified',
      ...(raw.savedReferencePrice ? { savedReferencePrice: raw.savedReferencePrice } : {}),
      quantity: qty,
      grossTotal,
      lineDiscount,
      netTotal,
      catalogStatus: raw.catalogStatus,
      priceSource: resolvedPriceSource,
      ...(raw.priceSourceNote ? { priceSourceNote: raw.priceSourceNote.trim() } : {}),
      ...(raw.priceSourceUrl ? { priceSourceUrl: raw.priceSourceUrl.trim() } : {}),
      ...(raw.priceCheckedAt ? { priceCheckedAt: raw.priceCheckedAt } : {}),
      ...(raw.itemNotes ? { itemNotes: raw.itemNotes.trim() } : {}),
      saleDateLocal: localTs.saleDateLocal,
      saleDateDisplay: localTs.saleDateDisplay,
      saleTimeLocal: localTs.saleTimeLocal,
      saleTimestampLocal: localTs.saleTimestampLocal,
      saleTimezoneOffset: localTs.saleTimezoneOffset,
      titanStatus: 'pending',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  });

  const aggs = computeEmergencySaleAggregates(builtItems);

  const sale: EmergencySale = {
    id: saleId,
    receiptNumber,
    saleDateLocal: localTs.saleDateLocal,
    saleDateDisplay: localTs.saleDateDisplay,
    saleTimeLocal: localTs.saleTimeLocal,
    saleTimestampLocal: localTs.saleTimestampLocal,
    saleTimezoneOffset: localTs.saleTimezoneOffset,
    itemCount: aggs.itemCount,
    totalUnits: aggs.totalUnits,
    grossTotal: aggs.grossTotal,
    discountTotal: aggs.discountTotal,
    netTotal: aggs.netTotal,
    hasIncompletePrices: aggs.hasIncompletePrices,
    unpricedItemsCount: aggs.unpricedItemsCount,
    unnamedItemsCount: aggs.unnamedItemsCount,
    pricedSubtotalGross: aggs.pricedSubtotalGross,
    pricedSubtotalNet: aggs.pricedSubtotalNet,
    currency: 'SAR',
    notes: (input.notes || '').trim(),
    status: 'saved',
    ...(input.actorUid ? { createdByUid: input.actorUid } : {}),
    createdByName: actorName,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const netText = aggs.hasIncompletePrices
    ? `الإجمالي غير مكتمل (مسعّر ${aggs.pricedSubtotalNet.toFixed(2)} ر.س — ${aggs.unpricedItemsCount} صنف بدون سعر)`
    : `الصافي ${(aggs.netTotal ?? 0).toFixed(2)} ر.س`;

  const auditEntry: EmergencySaleAuditEntry = {
    id: generateId(),
    saleId: sale.id,
    receiptNumber: sale.receiptNumber,
    action: 'create',
    summary: `تسجيل فاتورة طوارئ (${sale.receiptNumber}) — ${sale.itemCount} صنف / ${sale.totalUnits} وحدة — ${netText}`,
    ...(input.actorUid ? { actorUid: input.actorUid } : {}),
    actorName,
    timestamp: nowIso,
  };

  const historyEntry: ChangeHistoryEntry = {
    id: generateId(),
    entityType: 'emergency_sale',
    entityId: sale.id,
    entityName: `فاتورة طوارئ ${sale.receiptNumber}`,
    action: 'create',
    summary: auditEntry.summary,
    timestamp: nowIso,
  };

  const tx = db.transaction(
    ['emergencySales', 'emergencySaleItems', 'emergencySaleAudits', 'changeHistory'],
    'readwrite'
  );
  await tx.objectStore('emergencySales').put(sale);
  const itemStore = tx.objectStore('emergencySaleItems');
  for (const item of builtItems) {
    await itemStore.put(item);
  }
  await tx.objectStore('emergencySaleAudits').put(auditEntry);
  await tx.objectStore('changeHistory').put(historyEntry);
  await tx.done;

  // Verify persistence in IndexedDB before notifying or confirming success
  const verifiedSale = await db.get('emergencySales', sale.id);
  if (!verifiedSale) {
    throw new Error('تعذر التحقق من حفظ عملية البيع محلياً. يرجى المحاولة مرة أخرى.');
  }

  const syncBatch: Array<{
    entityType: SyncEntityType;
    entityId: string;
    action: SyncQueueAction;
    updatedAt: string;
    baseUpdatedAt?: string | null;
  }> = [
    { entityType: 'emergencySales', entityId: sale.id, action: 'upsert', updatedAt: nowIso, baseUpdatedAt: null },
    ...builtItems.map((it) => ({
      entityType: 'emergencySaleItems' as SyncEntityType,
      entityId: it.id,
      action: 'upsert' as SyncQueueAction,
      updatedAt: nowIso,
      baseUpdatedAt: null,
    })),
    { entityType: 'emergencySaleAudits', entityId: auditEntry.id, action: 'upsert', updatedAt: nowIso, baseUpdatedAt: null },
    { entityType: 'changeHistory', entityId: historyEntry.id, action: 'upsert', updatedAt: nowIso, baseUpdatedAt: null },
  ];

  await queueSyncEntries(syncBatch);
  return { sale, items: builtItems, audit: auditEntry };
}

export async function updateEmergencySaleItemTitanStatus(input: {
  itemId: string;
  nextStatus: TitanSyncStatus;
  actorName?: string;
  actorUid?: string;
  note?: string;
}): Promise<EmergencySaleItem | null> {
  const db = await getDB();
  const existing = await db.get('emergencySaleItems', input.itemId);
  if (!existing || existing.deleted) return null;
  const nowIso = new Date().toISOString();
  const actorName = (input.actorName || '').trim() || 'الصيدلي المحلي';

  const statusLabels: Record<TitanSyncStatus, string> = {
    pending: 'لم يتم إدخاله',
    reviewed: 'تمت مراجعته',
    entered_in_titan: 'تم إدخاله في تيتان',
  };

  const updated: EmergencySaleItem = {
    ...existing,
    titanStatus: input.nextStatus,
    titanUpdatedBy: actorName,
    ...(input.nextStatus === 'reviewed'
      ? { titanReviewedAt: existing.titanReviewedAt || nowIso }
      : {}),
    ...(input.nextStatus === 'entered_in_titan'
      ? {
          titanReviewedAt: existing.titanReviewedAt || nowIso,
          titanEnteredAt: nowIso,
        }
      : {}),
    updatedAt: nowIso,
  };

  const audit: EmergencySaleAuditEntry = {
    id: generateId(),
    saleId: existing.saleId,
    itemId: existing.id,
    receiptNumber: existing.receiptNumber,
    action: 'titan_status',
    summary: `تحديث حالة تيتان للصنف "${getEmergencyItemDisplayName(existing)}" (${existing.receiptNumber}): ${statusLabels[existing.titanStatus]} ← ${statusLabels[input.nextStatus]}`,
    ...(input.note ? { reason: input.note.trim() } : {}),
    ...(input.actorUid ? { actorUid: input.actorUid } : {}),
    actorName,
    changes: [
      {
        field: 'حالة الإدخال في تيتان',
        oldValue: statusLabels[existing.titanStatus],
        newValue: statusLabels[input.nextStatus],
      },
    ],
    timestamp: nowIso,
  };

  await db.put('emergencySaleItems', updated);
  await db.put('emergencySaleAudits', audit);

  await queueSyncEntries([
    {
      entityType: 'emergencySaleItems',
      entityId: updated.id,
      action: 'upsert',
      updatedAt: nowIso,
      baseUpdatedAt: existing.updatedAt,
    },
    {
      entityType: 'emergencySaleAudits',
      entityId: audit.id,
      action: 'upsert',
      updatedAt: nowIso,
      baseUpdatedAt: null,
    },
  ]);

  return updated;
}

export async function bulkUpdateEmergencyTitanStatus(input: {
  itemIds: string[];
  nextStatus: TitanSyncStatus;
  actorName?: string;
  actorUid?: string;
  reason?: string;
}): Promise<number> {
  const uniqueIds = Array.from(new Set(input.itemIds));
  if (uniqueIds.length === 0) return 0;

  const db = await getDB();
  const nowIso = new Date().toISOString();
  const actorName = (input.actorName || '').trim() || 'الصيدلي المحلي';
  const statusLabels: Record<TitanSyncStatus, string> = {
    pending: 'لم يتم إدخاله',
    reviewed: 'تمت مراجعته',
    entered_in_titan: 'تم إدخاله في تيتان',
  };

  const updatedItems: Array<{ item: EmergencySaleItem; baseUpdatedAt: string }> = [];
  for (const id of uniqueIds) {
    const existing = await db.get('emergencySaleItems', id);
    if (!existing || existing.deleted || existing.titanStatus === input.nextStatus) continue;
    updatedItems.push({
      baseUpdatedAt: existing.updatedAt,
      item: {
        ...existing,
        titanStatus: input.nextStatus,
        titanUpdatedBy: actorName,
        ...(input.nextStatus === 'reviewed'
          ? { titanReviewedAt: existing.titanReviewedAt || nowIso }
          : {}),
        ...(input.nextStatus === 'entered_in_titan'
          ? {
              titanReviewedAt: existing.titanReviewedAt || nowIso,
              titanEnteredAt: nowIso,
            }
          : {}),
        updatedAt: nowIso,
      },
    });
  }

  if (updatedItems.length === 0) return 0;

  const first = updatedItems[0].item;
  const audit: EmergencySaleAuditEntry = {
    id: generateId(),
    saleId: first.saleId,
    receiptNumber: updatedItems.length === 1 ? first.receiptNumber : `دفعة (${updatedItems.length} أصناف)`,
    action: 'titan_status',
    summary: `تحديث جماعي لحالة تيتان إلى "${statusLabels[input.nextStatus]}" لعدد ${updatedItems.length} صنف`,
    ...(input.reason ? { reason: input.reason.trim() } : {}),
    ...(input.actorUid ? { actorUid: input.actorUid } : {}),
    actorName,
    timestamp: nowIso,
  };

  const tx = db.transaction(['emergencySaleItems', 'emergencySaleAudits'], 'readwrite');
  const store = tx.objectStore('emergencySaleItems');
  for (const entry of updatedItems) {
    await store.put(entry.item);
  }
  await tx.objectStore('emergencySaleAudits').put(audit);
  await tx.done;

  await queueSyncEntries([
    ...updatedItems.map((u) => ({
      entityType: 'emergencySaleItems' as SyncEntityType,
      entityId: u.item.id,
      action: 'upsert' as SyncQueueAction,
      updatedAt: nowIso,
      baseUpdatedAt: u.baseUpdatedAt,
    })),
    {
      entityType: 'emergencySaleAudits',
      entityId: audit.id,
      action: 'upsert',
      updatedAt: nowIso,
      baseUpdatedAt: null,
    },
  ]);

  return updatedItems.length;
}

export interface EmergencySaleItemCompletionPatch {
  itemId: string;
  brandName?: string;
  genericName?: string;
  strength?: string;
  dosageForm?: string;
  packSize?: string;
  unitPrice?: number | null;
  priceSource?: EmergencyPriceSource;
  priceSourceNote?: string;
  priceSourceUrl?: string;
  itemNotes?: string;
}

export async function completeEmergencySaleItemsBatch(input: {
  updates: EmergencySaleItemCompletionPatch[];
  syncToCatalog?: boolean;
  reason?: string;
  actorName?: string;
  actorUid?: string;
}): Promise<{ updatedItemsCount: number; updatedSalesCount: number }> {
  if (!input.updates || input.updates.length === 0) {
    return { updatedItemsCount: 0, updatedSalesCount: 0 };
  }

  const db = await getDB();
  const nowIso = new Date().toISOString();
  const actorName = (input.actorName || '').trim() || 'الصيدلي المحلي';

  const updatedItems: Array<{ item: EmergencySaleItem; baseUpdatedAt: string }> = [];
  const affectedSaleIds = new Set<string>();

  for (const patch of input.updates) {
    const existing = await db.get('emergencySaleItems', patch.itemId);
    if (!existing || existing.deleted) continue;

    const nextBrand =
      patch.brandName !== undefined
        ? capitalizeFirstLetter(patch.brandName.trim())
        : existing.brandName;
    const nextHasName = Boolean(nextBrand && nextBrand !== 'صنف بدون اسم');
    const nextGeneric =
      patch.genericName !== undefined
        ? capitalizeFirstLetter(patch.genericName.trim())
        : existing.genericName;
    const nextStrength = patch.strength !== undefined ? patch.strength.trim() : existing.strength;
    const nextDosageForm =
      patch.dosageForm !== undefined ? patch.dosageForm.trim() : existing.dosageForm;
    const nextPackSize = patch.packSize !== undefined ? patch.packSize.trim() : existing.packSize;

    const nextUnitPrice =
      patch.unitPrice !== undefined
        ? parseOptionalEmergencyPrice(patch.unitPrice)
        : isEmergencyPriceDefined(existing)
          ? roundMoney2(Number(existing.unitPrice))
          : null;
    const nextPriceDefined = nextUnitPrice !== null;
    const qty = Math.max(1, Math.round(Number(existing.quantity) || 1));
    const nextGross = nextPriceDefined ? roundMoney2(nextUnitPrice * qty) : null;
    const nextDiscount =
      nextPriceDefined && nextGross !== null
        ? roundMoney2(Math.min(nextGross, Math.max(0, Number(existing.lineDiscount) || 0)))
        : 0;
    const nextNet = nextPriceDefined && nextGross !== null ? roundMoney2(nextGross - nextDiscount) : null;

    const nextPriceSource: EmergencyPriceSource = !nextPriceDefined
      ? 'unspecified'
      : patch.priceSource && patch.priceSource !== 'unspecified'
        ? patch.priceSource
        : existing.priceSource !== 'unspecified'
          ? existing.priceSource
          : 'manual';

    const updatedItem: EmergencySaleItem = {
      ...existing,
      brandName: nextHasName ? nextBrand : '',
      hasName: nextHasName,
      genericName: nextGeneric,
      strength: nextStrength,
      dosageForm: nextDosageForm,
      packSize: nextPackSize,
      unitPrice: nextUnitPrice,
      priceDefined: nextPriceDefined,
      priceStatus: nextPriceDefined ? 'defined' : 'unspecified',
      grossTotal: nextGross,
      lineDiscount: nextDiscount,
      netTotal: nextNet,
      priceSource: nextPriceSource,
      ...(patch.priceSourceNote !== undefined
        ? { priceSourceNote: patch.priceSourceNote.trim() || undefined }
        : {}),
      ...(patch.priceSourceUrl !== undefined
        ? { priceSourceUrl: patch.priceSourceUrl.trim() || undefined }
        : {}),
      ...(nextPriceDefined && patch.priceSource === 'google' ? { priceCheckedAt: nowIso } : {}),
      ...(patch.itemNotes !== undefined ? { itemNotes: patch.itemNotes.trim() || undefined } : {}),
      updatedAt: nowIso,
    };
    if (!updatedItem.priceSourceNote) delete updatedItem.priceSourceNote;
    if (!updatedItem.priceSourceUrl) delete updatedItem.priceSourceUrl;
    if (!updatedItem.itemNotes) delete updatedItem.itemNotes;

    updatedItems.push({ item: updatedItem, baseUpdatedAt: existing.updatedAt });
    affectedSaleIds.add(existing.saleId);
  }

  if (updatedItems.length === 0) {
    return { updatedItemsCount: 0, updatedSalesCount: 0 };
  }

  // Persist updated items first so parent sale recomputation sees all updates
  const itemTx = db.transaction(['emergencySaleItems'], 'readwrite');
  const itemStore = itemTx.objectStore('emergencySaleItems');
  for (const entry of updatedItems) {
    await itemStore.put(entry.item);
  }
  await itemTx.done;

  const updatedSales: Array<{ sale: EmergencySale; baseUpdatedAt: string }> = [];
  for (const saleId of affectedSaleIds) {
    const sale = await db.get('emergencySales', saleId);
    if (!sale || sale.status === 'deleted') continue;
    const saleItems = (
      await db.getAllFromIndex('emergencySaleItems', 'by-saleId', saleId)
    ).filter((it) => !it.deleted);
    const aggs = computeEmergencySaleAggregates(saleItems);
    updatedSales.push({
      baseUpdatedAt: sale.updatedAt,
      sale: {
        ...sale,
        itemCount: aggs.itemCount,
        totalUnits: aggs.totalUnits,
        grossTotal: aggs.grossTotal,
        discountTotal: aggs.discountTotal,
        netTotal: aggs.netTotal,
        hasIncompletePrices: aggs.hasIncompletePrices,
        unpricedItemsCount: aggs.unpricedItemsCount,
        unnamedItemsCount: aggs.unnamedItemsCount,
        pricedSubtotalGross: aggs.pricedSubtotalGross,
        pricedSubtotalNet: aggs.pricedSubtotalNet,
        updatedAt: nowIso,
      },
    });
  }

  const firstItem = updatedItems[0].item;
  const audit: EmergencySaleAuditEntry = {
    id: generateId(),
    saleId: firstItem.saleId,
    ...(updatedItems.length === 1 ? { itemId: firstItem.id } : {}),
    receiptNumber:
      updatedItems.length === 1
        ? firstItem.receiptNumber
        : `استكمال (${updatedItems.length} أصناف)`,
    action: 'complete_data',
    summary: `استكمال/تحديث بيانات ${updatedItems.length} صنف في ${updatedSales.length} فاتورة طوارئ`,
    ...(input.reason ? { reason: input.reason.trim() } : {}),
    ...(input.actorUid ? { actorUid: input.actorUid } : {}),
    actorName,
    timestamp: nowIso,
  };

  const syncBatch: Array<{
    entityType: SyncEntityType;
    entityId: string;
    action: SyncQueueAction;
    updatedAt: string;
    baseUpdatedAt?: string | null;
  }> = [
    ...updatedItems.map((u) => ({
      entityType: 'emergencySaleItems' as SyncEntityType,
      entityId: u.item.id,
      action: 'upsert' as SyncQueueAction,
      updatedAt: nowIso,
      baseUpdatedAt: u.baseUpdatedAt,
    })),
    ...updatedSales.map((s) => ({
      entityType: 'emergencySales' as SyncEntityType,
      entityId: s.sale.id,
      action: 'upsert' as SyncQueueAction,
      updatedAt: nowIso,
      baseUpdatedAt: s.baseUpdatedAt,
    })),
    {
      entityType: 'emergencySaleAudits',
      entityId: audit.id,
      action: 'upsert',
      updatedAt: nowIso,
      baseUpdatedAt: null,
    },
  ];

  // Optionally sync completed fields back to EmergencyCatalogItem records with matching barcodes
  if (input.syncToCatalog) {
    const existingCatalog = await db.getAll('emergencyCatalogItems');
    const catalogTx = db.transaction(['emergencyCatalogItems'], 'readwrite');
    for (const u of updatedItems) {
      const code = u.item.barcode.trim();
      if (!u.item.hasBarcode || !code) continue;
      const hit = findEmergencyCatalogMatchByBarcode(existingCatalog, code);
      if (hit) {
        const nextCat: EmergencyCatalogItem = {
          ...hit.catalogItem,
          brandName: u.item.brandName || hit.catalogItem.brandName,
          genericName: u.item.genericName || hit.catalogItem.genericName,
          strength: u.item.strength || hit.catalogItem.strength,
          dosageForm: u.item.dosageForm || hit.catalogItem.dosageForm,
          packSize: u.item.packSize || hit.catalogItem.packSize,
          unitPrice:
            u.item.unitPrice !== null ? u.item.unitPrice : hit.catalogItem.unitPrice,
          priceSource:
            u.item.unitPrice !== null
              ? u.item.priceSource
              : hit.catalogItem.priceSource || 'unspecified',
          updatedAt: nowIso,
        };
        await catalogTx.objectStore('emergencyCatalogItems').put(nextCat);
        const idx = existingCatalog.findIndex((c) => c.id === hit.catalogItem.id);
        if (idx >= 0) existingCatalog[idx] = nextCat;
        syncBatch.push({
          entityType: 'emergencyCatalogItems',
          entityId: nextCat.id,
          action: 'upsert',
          updatedAt: nowIso,
          baseUpdatedAt: hit.catalogItem.updatedAt,
        });
      }
    }
    await catalogTx.done;
  }

  const finalTx = db.transaction(['emergencySales', 'emergencySaleAudits'], 'readwrite');
  for (const s of updatedSales) {
    await finalTx.objectStore('emergencySales').put(s.sale);
  }
  await finalTx.objectStore('emergencySaleAudits').put(audit);
  await finalTx.done;

  await queueSyncEntries(syncBatch);
  return { updatedItemsCount: updatedItems.length, updatedSalesCount: updatedSales.length };
}

export async function updateEmergencySaleProtected(input: {
  saleId: string;
  items: Array<{
    id?: string;
    drugId: string | null;
    emergencyCatalogId?: string | null;
    brandName?: string;
    genericName?: string;
    strength?: string;
    dosageForm?: string;
    packSize?: string;
    barcode?: string;
    hasBarcode?: boolean;
    unitPrice: number | null;
    savedReferencePrice?: string;
    quantity: number;
    lineDiscount?: number;
    catalogStatus: EmergencyCatalogStatus;
    priceSource: EmergencyPriceSource;
    priceSourceNote?: string;
    priceSourceUrl?: string;
    priceCheckedAt?: string;
    itemNotes?: string;
    titanStatus?: TitanSyncStatus;
    titanReviewedAt?: string;
    titanEnteredAt?: string;
    titanUpdatedBy?: string;
  }>;
  notes: string;
  reason: string;
  actorName?: string;
  actorUid?: string;
}): Promise<EmergencySale> {
  const cleanReason = input.reason.trim();
  if (!cleanReason) {
    throw new Error('يجب كتابة سبب واضح قبل تعديل فاتورة الطوارئ المحفوظة.');
  }
  if (!input.items || input.items.length === 0) {
    throw new Error('لا يمكن أن تخلو الفاتورة من الأصناف. إذا أردت الإلغاء استخدم الحذف المحمي.');
  }

  const db = await getDB();
  const existingSale = await db.get('emergencySales', input.saleId);
  if (!existingSale || existingSale.status === 'deleted') {
    throw new Error('الفاتورة المطلوبة غير موجودة أو تم حذفها.');
  }

  const existingItems = (
    await db.getAllFromIndex('emergencySaleItems', 'by-saleId', existingSale.id)
  ).filter((i) => !i.deleted);
  const existingItemMap = new Map(existingItems.map((i) => [i.id, i]));

  const nowIso = new Date().toISOString();
  const actorName = (input.actorName || '').trim() || 'الصيدلي المحلي';

  const nextItems: EmergencySaleItem[] = [];
  const keptIds = new Set<string>();

  for (const raw of input.items) {
    const prev = raw.id ? existingItemMap.get(raw.id) : undefined;
    const itemId = prev ? prev.id : generateId();
    keptIds.add(itemId);
    const qty = Math.max(1, Math.round(Number(raw.quantity) || 1));
    const parsedPrice = parseOptionalEmergencyPrice(raw.unitPrice);
    const priceDefined = parsedPrice !== null;
    const grossTotal = priceDefined ? roundMoney2(parsedPrice * qty) : null;
    const lineDiscount =
      priceDefined && grossTotal !== null
        ? roundMoney2(Math.min(grossTotal, Math.max(0, Number(raw.lineDiscount) || 0)))
        : 0;
    const netTotal = priceDefined && grossTotal !== null ? roundMoney2(grossTotal - lineDiscount) : null;
    const preservedBarcode = String(raw.barcode ?? '').trim();
    const hasBarcode = raw.hasBarcode !== undefined ? Boolean(raw.hasBarcode) : Boolean(preservedBarcode);
    const barcodeValidation = hasBarcode && preservedBarcode ? validateEmergencyBarcode(preservedBarcode) : null;
    const cleanBrand = capitalizeFirstLetter((raw.brandName || '').trim());
    const hasName = Boolean(cleanBrand && cleanBrand !== 'صنف بدون اسم');
    const resolvedPriceSource: EmergencyPriceSource = !priceDefined
      ? 'unspecified'
      : raw.priceSource === 'unspecified'
        ? 'manual'
        : raw.priceSource;

    nextItems.push({
      id: itemId,
      saleId: existingSale.id,
      receiptNumber: existingSale.receiptNumber,
      drugId: raw.drugId ?? prev?.drugId ?? null,
      ...(raw.emergencyCatalogId ?? prev?.emergencyCatalogId
        ? { emergencyCatalogId: raw.emergencyCatalogId ?? prev?.emergencyCatalogId }
        : {}),
      brandName: hasName ? cleanBrand : '',
      hasName,
      genericName: capitalizeFirstLetter((raw.genericName || '').trim()),
      strength: (raw.strength || '').trim(),
      dosageForm: (raw.dosageForm || '').trim(),
      packSize: (raw.packSize || '').trim(),
      barcode: hasBarcode ? preservedBarcode : '',
      hasBarcode,
      ...(barcodeValidation
        ? {
            barcodeValid: barcodeValidation.valid,
            ...(barcodeValidation.warningAr ? { barcodeWarning: barcodeValidation.warningAr } : {}),
          }
        : {}),
      unitPrice: parsedPrice,
      priceDefined,
      priceStatus: priceDefined ? 'defined' : 'unspecified',
      ...(raw.savedReferencePrice ? { savedReferencePrice: raw.savedReferencePrice } : {}),
      quantity: qty,
      grossTotal,
      lineDiscount,
      netTotal,
      catalogStatus: raw.catalogStatus,
      priceSource: resolvedPriceSource,
      ...(raw.priceSourceNote ? { priceSourceNote: raw.priceSourceNote.trim() } : {}),
      ...(raw.priceSourceUrl ? { priceSourceUrl: raw.priceSourceUrl.trim() } : {}),
      ...(raw.priceCheckedAt ? { priceCheckedAt: raw.priceCheckedAt } : {}),
      ...(raw.itemNotes ? { itemNotes: raw.itemNotes.trim() } : {}),
      // Always preserve original local device timestamps
      saleDateLocal: existingSale.saleDateLocal,
      saleDateDisplay: existingSale.saleDateDisplay,
      saleTimeLocal: existingSale.saleTimeLocal,
      saleTimestampLocal: existingSale.saleTimestampLocal,
      saleTimezoneOffset: existingSale.saleTimezoneOffset,
      titanStatus: raw.titanStatus || prev?.titanStatus || 'pending',
      ...(raw.titanReviewedAt || prev?.titanReviewedAt
        ? { titanReviewedAt: raw.titanReviewedAt || prev?.titanReviewedAt }
        : {}),
      ...(raw.titanEnteredAt || prev?.titanEnteredAt
        ? { titanEnteredAt: raw.titanEnteredAt || prev?.titanEnteredAt }
        : {}),
      ...(raw.titanUpdatedBy || prev?.titanUpdatedBy
        ? { titanUpdatedBy: raw.titanUpdatedBy || prev?.titanUpdatedBy }
        : {}),
      ...(prev?.linkedDrugAt ? { linkedDrugAt: prev.linkedDrugAt } : {}),
      createdAt: prev?.createdAt || nowIso,
      updatedAt: nowIso,
    });
  }

  const removedItems = existingItems.filter((old) => !keptIds.has(old.id));
  const aggs = computeEmergencySaleAggregates(nextItems);

  const updatedSale: EmergencySale = {
    ...existingSale,
    itemCount: aggs.itemCount,
    totalUnits: aggs.totalUnits,
    grossTotal: aggs.grossTotal,
    discountTotal: aggs.discountTotal,
    netTotal: aggs.netTotal,
    hasIncompletePrices: aggs.hasIncompletePrices,
    unpricedItemsCount: aggs.unpricedItemsCount,
    unnamedItemsCount: aggs.unnamedItemsCount,
    pricedSubtotalGross: aggs.pricedSubtotalGross,
    pricedSubtotalNet: aggs.pricedSubtotalNet,
    notes: input.notes.trim(),
    status: 'edited',
    lastEditedByName: actorName,
    lastEditReason: cleanReason,
    updatedAt: nowIso,
  };

  const formatSaleNetForDiff = (s: EmergencySale): string =>
    s.hasIncompletePrices || s.netTotal === null
      ? `غير مكتمل (${(s.pricedSubtotalNet ?? 0).toFixed(2)} ر.س مسعّر)`
      : `${s.netTotal.toFixed(2)} ر.س`;

  const diffs: ChangeFieldDiff[] = [];
  if (existingSale.netTotal !== updatedSale.netTotal || existingSale.hasIncompletePrices !== updatedSale.hasIncompletePrices) {
    diffs.push({
      field: 'الصافي',
      oldValue: formatSaleNetForDiff(existingSale),
      newValue: formatSaleNetForDiff(updatedSale),
    });
  }
  if (existingSale.itemCount !== updatedSale.itemCount || existingSale.totalUnits !== updatedSale.totalUnits) {
    diffs.push({
      field: 'الأصناف / الوحدات',
      oldValue: `${existingSale.itemCount} صنف / ${existingSale.totalUnits} وحدة`,
      newValue: `${updatedSale.itemCount} صنف / ${updatedSale.totalUnits} وحدة`,
    });
  }
  if (existingSale.notes !== updatedSale.notes) {
    diffs.push({
      field: 'ملاحظات الفاتورة',
      oldValue: existingSale.notes || '—',
      newValue: updatedSale.notes || '—',
    });
  }

  const audit: EmergencySaleAuditEntry = {
    id: generateId(),
    saleId: updatedSale.id,
    receiptNumber: updatedSale.receiptNumber,
    action: 'edit',
    summary: `تعديل محمي للفاتورة ${updatedSale.receiptNumber} — ${formatSaleNetForDiff(updatedSale)}`,
    reason: cleanReason,
    ...(input.actorUid ? { actorUid: input.actorUid } : {}),
    actorName,
    changes: diffs.length > 0 ? diffs : undefined,
    timestamp: nowIso,
  };

  const historyEntry: ChangeHistoryEntry = {
    id: generateId(),
    entityType: 'emergency_sale',
    entityId: updatedSale.id,
    entityName: `فاتورة طوارئ ${updatedSale.receiptNumber}`,
    action: 'update',
    summary: `${audit.summary} (السبب: ${cleanReason})`,
    changes: diffs.length > 0 ? diffs : undefined,
    timestamp: nowIso,
  };

  const tx = db.transaction(
    ['emergencySales', 'emergencySaleItems', 'emergencySaleAudits', 'changeHistory'],
    'readwrite'
  );
  await tx.objectStore('emergencySales').put(updatedSale);
  const itemStore = tx.objectStore('emergencySaleItems');
  for (const item of nextItems) {
    await itemStore.put(item);
  }
  for (const removed of removedItems) {
    await itemStore.delete(removed.id);
  }
  await tx.objectStore('emergencySaleAudits').put(audit);
  await tx.objectStore('changeHistory').put(historyEntry);
  await tx.done;

  await queueSyncEntries([
    {
      entityType: 'emergencySales',
      entityId: updatedSale.id,
      action: 'upsert',
      updatedAt: nowIso,
      baseUpdatedAt: existingSale.updatedAt,
    },
    ...nextItems.map((it) => ({
      entityType: 'emergencySaleItems' as SyncEntityType,
      entityId: it.id,
      action: 'upsert' as SyncQueueAction,
      updatedAt: nowIso,
      baseUpdatedAt: existingItemMap.get(it.id)?.updatedAt || null,
    })),
    ...removedItems.map((it) => ({
      entityType: 'emergencySaleItems' as SyncEntityType,
      entityId: it.id,
      action: 'delete' as SyncQueueAction,
      updatedAt: nowIso,
      baseUpdatedAt: it.updatedAt,
    })),
    {
      entityType: 'emergencySaleAudits',
      entityId: audit.id,
      action: 'upsert',
      updatedAt: nowIso,
      baseUpdatedAt: null,
    },
    {
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: nowIso,
      baseUpdatedAt: null,
    },
  ]);

  return updatedSale;
}

export async function deleteEmergencySaleProtected(input: {
  saleId: string;
  reason: string;
  actorName?: string;
  actorUid?: string;
}): Promise<void> {
  const cleanReason = input.reason.trim();
  if (!cleanReason) {
    throw new Error('يجب إدخال سبب الحذف لإتمام الحذف المحمي للفاتورة.');
  }

  const db = await getDB();
  const existingSale = await db.get('emergencySales', input.saleId);
  if (!existingSale) return;

  const existingItems = await db.getAllFromIndex('emergencySaleItems', 'by-saleId', existingSale.id);
  const nowIso = new Date().toISOString();
  const actorName = (input.actorName || '').trim() || 'الصيدلي المحلي';

  const itemsSnapshotText = existingItems
    .map(
      (i) =>
        `${getEmergencyItemDisplayName(i)} × ${i.quantity} (${i.netTotal !== null && i.netTotal !== undefined ? `${i.netTotal.toFixed(2)} ر.س` : 'السعر غير محدد'})`
    )
    .join('، ');

  const saleNetText =
    existingSale.hasIncompletePrices || existingSale.netTotal === null
      ? 'الإجمالي غير مكتمل'
      : `صافي ${existingSale.netTotal.toFixed(2)} ر.س`;

  const audit: EmergencySaleAuditEntry = {
    id: generateId(),
    saleId: existingSale.id,
    receiptNumber: existingSale.receiptNumber,
    action: 'delete',
    summary: `حذف محمي للفاتورة ${existingSale.receiptNumber} (بتاريخ ${existingSale.saleDateDisplay} ${existingSale.saleTimeLocal}، ${saleNetText} — الأصناف: ${itemsSnapshotText || '—'})`,
    reason: cleanReason,
    ...(input.actorUid ? { actorUid: input.actorUid } : {}),
    actorName,
    timestamp: nowIso,
  };

  const historyEntry: ChangeHistoryEntry = {
    id: generateId(),
    entityType: 'emergency_sale',
    entityId: existingSale.id,
    entityName: `فاتورة طوارئ ${existingSale.receiptNumber}`,
    action: 'delete',
    summary: `${audit.summary} — السبب: ${cleanReason}`,
    timestamp: nowIso,
  };

  const tx = db.transaction(
    ['emergencySales', 'emergencySaleItems', 'emergencySaleAudits', 'changeHistory'],
    'readwrite'
  );
  await tx.objectStore('emergencySales').delete(existingSale.id);
  const itemStore = tx.objectStore('emergencySaleItems');
  for (const item of existingItems) {
    await itemStore.delete(item.id);
  }
  await tx.objectStore('emergencySaleAudits').put(audit);
  await tx.objectStore('changeHistory').put(historyEntry);
  await tx.done;

  await queueSyncEntries([
    {
      entityType: 'emergencySales',
      entityId: existingSale.id,
      action: 'delete',
      updatedAt: nowIso,
      baseUpdatedAt: existingSale.updatedAt,
    },
    ...existingItems.map((it) => ({
      entityType: 'emergencySaleItems' as SyncEntityType,
      entityId: it.id,
      action: 'delete' as SyncQueueAction,
      updatedAt: nowIso,
      baseUpdatedAt: it.updatedAt,
    })),
    {
      entityType: 'emergencySaleAudits',
      entityId: audit.id,
      action: 'upsert',
      updatedAt: nowIso,
      baseUpdatedAt: null,
    },
    {
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: nowIso,
      baseUpdatedAt: null,
    },
  ]);
}

export async function linkEmergencyItemToDrug(input: {
  itemId: string;
  drug: DrugFull;
  applyToSameBarcode?: boolean;
  actorName?: string;
  actorUid?: string;
}): Promise<number> {
  const db = await getDB();
  const target = await db.get('emergencySaleItems', input.itemId);
  if (!target || target.deleted) return 0;

  const nowIso = new Date().toISOString();
  const actorName = (input.actorName || '').trim() || 'الصيدلي المحلي';

  let candidates: EmergencySaleItem[] = [target];
  if (input.applyToSameBarcode && target.barcode.trim()) {
    const allItems = await db.getAll('emergencySaleItems');
    candidates = allItems.filter(
      (i) =>
        !i.deleted &&
        (i.id === target.id ||
          (i.catalogStatus === 'temporary_unknown' && i.barcode.trim() === target.barcode.trim()))
    );
  }

  const updatedList: Array<{ item: EmergencySaleItem; baseUpdatedAt: string }> = candidates.map((item) => {
    const nextBrand = input.drug.brandName || item.brandName;
    const nextHasName = Boolean(nextBrand && nextBrand.trim() && nextBrand.trim() !== 'صنف بدون اسم');
    return {
      baseUpdatedAt: item.updatedAt,
      item: {
        ...item,
        drugId: input.drug.id,
        brandName: nextHasName ? nextBrand.trim() : '',
        hasName: nextHasName,
        genericName: input.drug.genericName || item.genericName,
        strength: input.drug.strength || item.strength,
        dosageForm: input.drug.dosageForm || item.dosageForm,
        packSize: input.drug.packSize || item.packSize,
        catalogStatus: 'in_database',
        linkedDrugAt: nowIso,
        updatedAt: nowIso,
      },
    };
  });

  const audit: EmergencySaleAuditEntry = {
    id: generateId(),
    saleId: target.saleId,
    itemId: target.id,
    receiptNumber: target.receiptNumber,
    action: 'link_drug',
    summary: `ربط الصنف المؤقت "${getEmergencyItemDisplayName(target)}" بالدواء "${input.drug.brandName}" في قاعدة البيانات (${updatedList.length} سجل)`,
    ...(input.actorUid ? { actorUid: input.actorUid } : {}),
    actorName,
    timestamp: nowIso,
  };

  const tx = db.transaction(['emergencySaleItems', 'emergencySaleAudits'], 'readwrite');
  const store = tx.objectStore('emergencySaleItems');
  for (const entry of updatedList) {
    await store.put(entry.item);
  }
  await tx.objectStore('emergencySaleAudits').put(audit);
  await tx.done;

  await queueSyncEntries([
    ...updatedList.map((u) => ({
      entityType: 'emergencySaleItems' as SyncEntityType,
      entityId: u.item.id,
      action: 'upsert' as SyncQueueAction,
      updatedAt: nowIso,
      baseUpdatedAt: u.baseUpdatedAt,
    })),
    {
      entityType: 'emergencySaleAudits',
      entityId: audit.id,
      action: 'upsert',
      updatedAt: nowIso,
      baseUpdatedAt: null,
    },
  ]);

  return updatedList.length;
}

// ---------- GENERAL PHARMACOLOGY EDUCATIONAL ENCYCLOPEDIA (v10.0 STANDALONE) ----------

let gpSeedPromise: Promise<boolean> | null = null;
let gpSeedCheckedDone = false;

export async function seedInitialGeneralPharmacologyIfNeeded(): Promise<boolean> {
  if (gpSeedCheckedDone) return false;
  if (gpSeedPromise) return gpSeedPromise;
  gpSeedPromise = (async () => {
    const db = await getDB();
    const seedMarker = await db.get('syncMeta', 'gp_seeded_v1');
    const existingCount = await db.count('gpSections');
    if (seedMarker?.value === true || existingCount > 0) {
      if (!seedMarker && existingCount > 0) {
        await db.put('syncMeta', {
          key: 'gp_seeded_v1',
          value: true,
          updatedAt: new Date().toISOString(),
        });
      }
      gpSeedCheckedDone = true;
      return false;
    }

    const now = new Date().toISOString();
    const tx = db.transaction(['gpSections', 'gpTopics', 'syncMeta'], 'readwrite');
    const secStore = tx.objectStore('gpSections');
    const topStore = tx.objectStore('gpTopics');
    for (const sec of INITIAL_GP_SECTIONS) {
      await secStore.put(sec);
    }
    for (const topic of INITIAL_GP_TOPICS) {
      await topStore.put(topic);
    }
    await tx.objectStore('syncMeta').put({
      key: 'gp_seeded_v1',
      value: true,
      updatedAt: now,
    });
    await tx.done;

    await queueSyncEntries(
      [
        ...INITIAL_GP_SECTIONS.map((s) => ({
          entityType: 'gpSections' as SyncEntityType,
          entityId: s.id,
          action: 'upsert' as SyncQueueAction,
          updatedAt: s.updatedAt || now,
          baseUpdatedAt: null,
        })),
        ...INITIAL_GP_TOPICS.map((t) => ({
          entityType: 'gpTopics' as SyncEntityType,
          entityId: t.id,
          action: 'upsert' as SyncQueueAction,
          updatedAt: t.updatedAt || now,
          baseUpdatedAt: null,
        })),
      ],
      false
    );
    return true;
  })().finally(() => {
    gpSeedPromise = null;
  });
  return gpSeedPromise;
}

export async function saveGpSection(input: {
  id?: string;
  titleAr: string;
  titleEn?: string;
  description?: string;
  icon?: string;
  order?: number;
}): Promise<GpSection> {
  const db = await getDB();
  const now = new Date().toISOString();
  const existing = input.id ? await db.get('gpSections', input.id) : undefined;
  const allSections = await db.getAll('gpSections');
  const nextOrder =
    allSections.reduce((max, s) => Math.max(max, Number.isFinite(Number(s.order)) ? Number(s.order) : -1), -1) + 1;

  const section: GpSection = {
    id: existing?.id || input.id || `gpsec-${generateId()}`,
    titleAr: input.titleAr.trim(),
    titleEn: capitalizeFirstLetter((input.titleEn || '').trim()),
    description: (input.description || '').trim(),
    ...(input.icon || existing?.icon ? { icon: input.icon || existing?.icon } : {}),
    order:
      input.order !== undefined && Number.isFinite(Number(input.order))
        ? Math.max(0, Math.round(Number(input.order)))
        : existing
          ? existing.order
          : nextOrder,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  const historyEntry: ChangeHistoryEntry = {
    id: generateId(),
    entityType: 'general_pharmacology',
    entityId: section.id,
    entityName: section.titleAr || section.titleEn || 'قسم مقدمة',
    action: existing ? 'update' : 'create',
    summary: existing
      ? `تم تعديل قسم المقدمة: ${section.titleAr}`
      : `تمت إضافة قسم تعليمي جديد في المقدمة: ${section.titleAr}`,
    timestamp: now,
  };

  const tx = db.transaction(['gpSections', 'changeHistory'], 'readwrite');
  await tx.objectStore('gpSections').put(section);
  await tx.objectStore('changeHistory').put(historyEntry);
  await tx.done;

  await queueSyncEntries([
    {
      entityType: 'gpSections',
      entityId: section.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: existing?.updatedAt || null,
    },
    {
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    },
  ]);

  return section;
}

export async function reorderGpSection(sectionId: string, direction: 'up' | 'down'): Promise<void> {
  const db = await getDB();
  const sections = (await db.getAll('gpSections')).sort(
    (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || a.createdAt.localeCompare(b.createdAt)
  );
  const idx = sections.findIndex((s) => s.id === sectionId);
  if (idx === -1) return;
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= sections.length) return;

  const reordered = [...sections];
  const [moved] = reordered.splice(idx, 1);
  reordered.splice(swapIdx, 0, moved);

  const now = new Date().toISOString();
  const changed: Array<{ next: GpSection; baseUpdatedAt: string }> = [];
  const tx = db.transaction('gpSections', 'readwrite');
  for (let i = 0; i < reordered.length; i++) {
    const item = reordered[i];
    if (item.order !== i) {
      const next: GpSection = { ...item, order: i, updatedAt: now };
      await tx.store.put(next);
      changed.push({ next, baseUpdatedAt: item.updatedAt });
    }
  }
  await tx.done;

  if (changed.length > 0) {
    await queueSyncEntries(
      changed.map((c) => ({
        entityType: 'gpSections',
        entityId: c.next.id,
        action: 'upsert',
        updatedAt: now,
        baseUpdatedAt: c.baseUpdatedAt,
      }))
    );
  }
}

export async function deleteGpSectionSafely(
  input:
    | { sectionId: string; mode: 'move-topics'; targetSectionId: string }
    | { sectionId: string; mode: 'delete-topics' }
): Promise<void> {
  const db = await getDB();
  const section = await db.get('gpSections', input.sectionId);
  if (!section) return;

  const now = new Date().toISOString();
  const topicsInSection = (await db.getAllFromIndex('gpTopics', 'by-sectionId', input.sectionId)).sort(
    (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0)
  );

  const syncEntries: Array<{
    entityType: SyncEntityType;
    entityId: string;
    action: SyncQueueAction;
    updatedAt: string;
    baseUpdatedAt?: string | null;
  }> = [];

  if (input.mode === 'move-topics') {
    if (!input.targetSectionId || input.targetSectionId === input.sectionId) {
      throw new Error('يجب اختيار قسم آخر لنقل الموضوعات إليه.');
    }
    const targetSection = await db.get('gpSections', input.targetSectionId);
    if (!targetSection) {
      throw new Error('القسم المستهدف لنقل الموضوعات غير موجود.');
    }
    const existingTargetTopics = await db.getAllFromIndex('gpTopics', 'by-sectionId', targetSection.id);
    let nextOrder =
      existingTargetTopics.reduce((max, t) => Math.max(max, Number(t.order) || 0), -1) + 1;

    const tx = db.transaction(['gpSections', 'gpTopics', 'changeHistory'], 'readwrite');
    for (const topic of topicsInSection) {
      const updatedTopic: GpTopic = {
        ...topic,
        sectionId: targetSection.id,
        order: nextOrder++,
        updatedAt: now,
      };
      await tx.objectStore('gpTopics').put(updatedTopic);
      syncEntries.push({
        entityType: 'gpTopics',
        entityId: topic.id,
        action: 'upsert',
        updatedAt: now,
        baseUpdatedAt: topic.updatedAt,
      });
    }
    await tx.objectStore('gpSections').delete(section.id);
    const historyEntry: ChangeHistoryEntry = {
      id: generateId(),
      entityType: 'general_pharmacology',
      entityId: section.id,
      entityName: section.titleAr,
      action: 'delete',
      summary: `تم حذف قسم "${section.titleAr}" مع نقل ${topicsInSection.length} موضوع إلى "${targetSection.titleAr}"`,
      timestamp: now,
    };
    await tx.objectStore('changeHistory').put(historyEntry);
    await tx.done;

    syncEntries.push(
      {
        entityType: 'gpSections',
        entityId: section.id,
        action: 'delete',
        updatedAt: now,
        baseUpdatedAt: section.updatedAt,
      },
      {
        entityType: 'changeHistory',
        entityId: historyEntry.id,
        action: 'upsert',
        updatedAt: now,
        baseUpdatedAt: null,
      }
    );
  } else {
    const attachmentLists = await Promise.all(
      topicsInSection.map((t) => db.getAllFromIndex('gpAttachments', 'by-topicId', t.id))
    );
    const attachmentsToDelete = attachmentLists.flat();

    const tx = db.transaction(['gpSections', 'gpTopics', 'gpAttachments', 'changeHistory'], 'readwrite');
    for (const att of attachmentsToDelete) {
      await tx.objectStore('gpAttachments').delete(att.id);
      syncEntries.push({
        entityType: 'gpAttachments',
        entityId: att.id,
        action: 'delete',
        updatedAt: now,
        baseUpdatedAt: att.updatedAt || att.createdAt,
      });
    }
    for (const topic of topicsInSection) {
      await tx.objectStore('gpTopics').delete(topic.id);
      syncEntries.push({
        entityType: 'gpTopics',
        entityId: topic.id,
        action: 'delete',
        updatedAt: now,
        baseUpdatedAt: topic.updatedAt,
      });
    }
    await tx.objectStore('gpSections').delete(section.id);
    const historyEntry: ChangeHistoryEntry = {
      id: generateId(),
      entityType: 'general_pharmacology',
      entityId: section.id,
      entityName: section.titleAr,
      action: 'delete',
      summary: `تم حذف قسم "${section.titleAr}" و${topicsInSection.length} موضوع مرتبط به من المقدمة`,
      timestamp: now,
    };
    await tx.objectStore('changeHistory').put(historyEntry);
    await tx.done;

    syncEntries.push(
      {
        entityType: 'gpSections',
        entityId: section.id,
        action: 'delete',
        updatedAt: now,
        baseUpdatedAt: section.updatedAt,
      },
      {
        entityType: 'changeHistory',
        entityId: historyEntry.id,
        action: 'upsert',
        updatedAt: now,
        baseUpdatedAt: null,
      }
    );
  }

  await queueSyncEntries(syncEntries);
}

export async function saveGpTopic(input: {
  id?: string;
  sectionId: string;
  titleAr: string;
  titleEn?: string;
  order?: number;
  definition?: string;
  mechanism?: string;
  detailedContent?: string;
  keyPoints?: string[];
  warnings?: string[];
  clinicalExamples?: string;
  englishTerms?: GpBilingualTerm[];
  comparisonTables?: GpComparisonTable[];
  mindMapNodes?: GpMindMapNode[];
  references?: GpReferenceItem[];
  linkedTopicIds?: string[];
  sourceMeta?: GpSourceMeta;
}): Promise<GpTopic> {
  const db = await getDB();
  const now = new Date().toISOString();
  const existing = input.id ? await db.get('gpTopics', input.id) : undefined;

  let orderVal = existing?.order ?? 0;
  if (input.order !== undefined && Number.isFinite(Number(input.order))) {
    orderVal = Math.max(0, Math.round(Number(input.order)));
  } else if (!existing || existing.sectionId !== input.sectionId) {
    const siblings = await db.getAllFromIndex('gpTopics', 'by-sectionId', input.sectionId);
    orderVal = siblings.reduce((max, t) => Math.max(max, Number(t.order) || -1), -1) + 1;
  }

  const cleanStrList = (arr?: string[]) =>
    (arr || []).map((s) => formatRichHtmlEnglishText(s.trim())).filter(Boolean);

  const cleanTerms: GpBilingualTerm[] = (input.englishTerms || [])
    .map((t) => ({
      id: t.id || generateId(),
      termAr: formatEnglishMedicalText((t.termAr || '').trim()),
      termEn: formatEnglishMedicalText((t.termEn || '').trim()),
      ...(t.note?.trim() ? { note: formatEnglishMedicalText(t.note.trim()) } : {}),
    }))
    .filter((t) => t.termAr || t.termEn);

  const cleanTables: GpComparisonTable[] = (input.comparisonTables || [])
    .map((tbl) => ({
      id: tbl.id || generateId(),
      title: formatEnglishMedicalText((tbl.title || '').trim()),
      headers: (tbl.headers || []).map((h) => formatEnglishMedicalText(h.trim())),
      rows: (tbl.rows || []).map((row) => row.map((cell) => formatEnglishMedicalText(String(cell ?? '').trim()))),
    }))
    .filter((tbl) => tbl.headers.some(Boolean) || tbl.rows.some((r) => r.some(Boolean)));

  const cleanNodes: GpMindMapNode[] = (input.mindMapNodes || [])
    .map((n, idx) => ({
      id: n.id || generateId(),
      parentId: n.parentId || null,
      labelAr: formatEnglishMedicalText((n.labelAr || '').trim()),
      ...(n.labelEn?.trim() ? { labelEn: formatEnglishMedicalText(n.labelEn.trim()) } : {}),
      ...(n.note?.trim() ? { note: formatEnglishMedicalText(n.note.trim()) } : {}),
      ...(n.color ? { color: n.color } : {}),
      order: Number.isFinite(Number(n.order)) ? Math.round(Number(n.order)) : idx,
    }))
    .filter((n) => n.labelAr || n.labelEn);

  const cleanRefs: GpReferenceItem[] = (input.references || [])
    .map((r) => ({
      id: r.id || generateId(),
      title: formatEnglishMedicalText((r.title || '').trim()),
      source: formatEnglishMedicalText((r.source || '').trim()),
      ...(r.year?.trim() ? { year: r.year.trim() } : {}),
      ...(r.url?.trim() ? { url: r.url.trim() } : {}),
    }))
    .filter((r) => r.title || r.source || r.url);

  const cleanLinkedIds = Array.from(
    new Set((input.linkedTopicIds || []).filter((id) => id && id !== (existing?.id || input.id)))
  );

  const topic: GpTopic = {
    id: existing?.id || input.id || `gptop-${generateId()}`,
    sectionId: input.sectionId,
    titleAr: formatEnglishMedicalText(input.titleAr.trim()),
    titleEn: capitalizeFirstLetter((input.titleEn || '').trim()),
    order: orderVal,
    englishTerms: cleanTerms,
    definition: formatRichHtmlEnglishText((input.definition || '').trim()),
    mechanism: formatRichHtmlEnglishText((input.mechanism || '').trim()),
    detailedContent: formatRichHtmlEnglishText((input.detailedContent || '').trim()),
    keyPoints: cleanStrList(input.keyPoints),
    warnings: cleanStrList(input.warnings),
    clinicalExamples: formatRichHtmlEnglishText((input.clinicalExamples || '').trim()),
    comparisonTables: cleanTables,
    mindMapNodes: cleanNodes,
    references: cleanRefs,
    linkedTopicIds: cleanLinkedIds,
    ...(input.sourceMeta !== undefined
      ? { sourceMeta: input.sourceMeta }
      : existing?.sourceMeta
        ? { sourceMeta: existing.sourceMeta }
        : {}),
    ...(existing?.isSeeded ? { isSeeded: true } : {}),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  const historyEntry: ChangeHistoryEntry = {
    id: generateId(),
    entityType: 'general_pharmacology',
    entityId: topic.id,
    entityName: topic.titleAr || topic.titleEn || 'موضوع تعليمي',
    action: existing ? 'update' : 'create',
    summary: existing
      ? `تم تحديث موضوع المقدمة: ${topic.titleAr}`
      : `تمت إضافة موضوع تعليمي جديد في المقدمة: ${topic.titleAr}`,
    timestamp: now,
  };

  const tx = db.transaction(['gpTopics', 'changeHistory'], 'readwrite');
  await tx.objectStore('gpTopics').put(topic);
  await tx.objectStore('changeHistory').put(historyEntry);
  await tx.done;

  await queueSyncEntries([
    {
      entityType: 'gpTopics',
      entityId: topic.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: existing?.updatedAt || null,
    },
    {
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    },
  ]);

  return topic;
}

export async function reorderGpTopic(topicId: string, direction: 'up' | 'down'): Promise<void> {
  const db = await getDB();
  const target = await db.get('gpTopics', topicId);
  if (!target) return;
  const siblings = (await db.getAllFromIndex('gpTopics', 'by-sectionId', target.sectionId)).sort(
    (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || a.createdAt.localeCompare(b.createdAt)
  );
  const idx = siblings.findIndex((t) => t.id === topicId);
  if (idx === -1) return;
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= siblings.length) return;

  const reordered = [...siblings];
  const [moved] = reordered.splice(idx, 1);
  reordered.splice(swapIdx, 0, moved);

  const now = new Date().toISOString();
  const changed: Array<{ next: GpTopic; baseUpdatedAt: string }> = [];
  const tx = db.transaction('gpTopics', 'readwrite');
  for (let i = 0; i < reordered.length; i++) {
    const item = reordered[i];
    if (item.order !== i) {
      const next: GpTopic = { ...item, order: i, updatedAt: now };
      await tx.store.put(next);
      changed.push({ next, baseUpdatedAt: item.updatedAt });
    }
  }
  await tx.done;

  if (changed.length > 0) {
    await queueSyncEntries(
      changed.map((c) => ({
        entityType: 'gpTopics',
        entityId: c.next.id,
        action: 'upsert',
        updatedAt: now,
        baseUpdatedAt: c.baseUpdatedAt,
      }))
    );
  }
}

export async function moveGpTopicToSection(topicId: string, targetSectionId: string): Promise<GpTopic | null> {
  const db = await getDB();
  const topic = await db.get('gpTopics', topicId);
  if (!topic || topic.sectionId === targetSectionId) return topic ?? null;
  const targetSection = await db.get('gpSections', targetSectionId);
  if (!targetSection) throw new Error('القسم المستهدف غير موجود.');

  const now = new Date().toISOString();
  const targetSiblings = await db.getAllFromIndex('gpTopics', 'by-sectionId', targetSectionId);
  const nextOrder = targetSiblings.reduce((max, t) => Math.max(max, Number(t.order) || -1), -1) + 1;

  const updated: GpTopic = {
    ...topic,
    sectionId: targetSectionId,
    order: nextOrder,
    updatedAt: now,
  };

  const historyEntry: ChangeHistoryEntry = {
    id: generateId(),
    entityType: 'general_pharmacology',
    entityId: updated.id,
    entityName: updated.titleAr,
    action: 'update',
    summary: `تم نقل موضوع "${updated.titleAr}" إلى قسم "${targetSection.titleAr}"`,
    timestamp: now,
  };

  const tx = db.transaction(['gpTopics', 'changeHistory'], 'readwrite');
  await tx.objectStore('gpTopics').put(updated);
  await tx.objectStore('changeHistory').put(historyEntry);
  await tx.done;

  await queueSyncEntries([
    {
      entityType: 'gpTopics',
      entityId: updated.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: topic.updatedAt,
    },
    {
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    },
  ]);

  return updated;
}

export async function deleteGpTopic(topicId: string): Promise<void> {
  const db = await getDB();
  const topic = await db.get('gpTopics', topicId);
  if (!topic) return;

  const attachments = await db.getAllFromIndex('gpAttachments', 'by-topicId', topicId);
  const now = new Date().toISOString();
  const historyEntry: ChangeHistoryEntry = {
    id: generateId(),
    entityType: 'general_pharmacology',
    entityId: topic.id,
    entityName: topic.titleAr,
    action: 'delete',
    summary: `تم حذف موضوع المقدمة: ${topic.titleAr}`,
    timestamp: now,
  };

  const tx = db.transaction(['gpTopics', 'gpAttachments', 'changeHistory'], 'readwrite');
  for (const att of attachments) {
    await tx.objectStore('gpAttachments').delete(att.id);
  }
  await tx.objectStore('gpTopics').delete(topic.id);
  await tx.objectStore('changeHistory').put(historyEntry);
  await tx.done;

  await queueSyncEntries([
    ...attachments.map((att) => ({
      entityType: 'gpAttachments' as SyncEntityType,
      entityId: att.id,
      action: 'delete' as SyncQueueAction,
      updatedAt: now,
      baseUpdatedAt: att.updatedAt || att.createdAt,
    })),
    {
      entityType: 'gpTopics',
      entityId: topic.id,
      action: 'delete',
      updatedAt: now,
      baseUpdatedAt: topic.updatedAt,
    },
    {
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: null,
    },
  ]);
}

export async function saveGpAttachment(input: {
  id?: string;
  topicId: string;
  kind: GpAttachmentKind;
  fileName: string;
  mimeType: string;
  blob: Blob;
  caption?: string;
  order?: number;
}): Promise<GpAttachment> {
  const db = await getDB();
  const now = new Date().toISOString();
  const existing = input.id ? await db.get('gpAttachments', input.id) : undefined;
  const siblings = await db.getAllFromIndex('gpAttachments', 'by-topicId', input.topicId);
  const nextOrder = siblings.reduce((max, a) => Math.max(max, Number(a.order) || -1), -1) + 1;

  const record: GpAttachment = {
    id: existing?.id || input.id || `gpatt-${generateId()}`,
    topicId: input.topicId,
    kind: input.kind,
    fileName: input.fileName || 'attachment',
    mimeType: input.mimeType || input.blob.type || 'application/octet-stream',
    size: input.blob.size,
    blob: input.blob,
    caption: (input.caption || '').trim(),
    order: input.order ?? existing?.order ?? nextOrder,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  await db.put('gpAttachments', record);
  await queueSyncEntries([
    {
      entityType: 'gpAttachments',
      entityId: record.id,
      action: 'upsert',
      updatedAt: now,
      baseUpdatedAt: existing?.updatedAt || null,
    },
  ]);
  return record;
}

export async function deleteGpAttachment(attachmentId: string): Promise<void> {
  const db = await getDB();
  const existing = await db.get('gpAttachments', attachmentId);
  if (!existing) return;
  const now = new Date().toISOString();
  await db.delete('gpAttachments', attachmentId);
  await queueSyncEntries([
    {
      entityType: 'gpAttachments',
      entityId: attachmentId,
      action: 'delete',
      updatedAt: now,
      baseUpdatedAt: existing.updatedAt || existing.createdAt,
    },
  ]);
}


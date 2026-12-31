import type {
  ActiveIngredient,
  AlternativeLink,
  AntidoteRecord,
  AntidoteSourceImageRecord,
  Category,
  ChangeHistoryEntry,
  Drug,
  DrugBarcode,
  DrugBatch,
  DrugFieldTranslation,
  DrugFull,
  DrugImage,
  DrugInteraction,
  EmergencyCatalogItem,
  EmergencySale,
  EmergencySaleAuditEntry,
  EmergencySaleItem,
  FavoriteRecord,
  GpAttachment,
  GpAttachmentKind,
  GpSection,
  GpTopic,
  ImageCategory,
  InteractionRule,
  MarketAvailabilityRecord,
  MedicalAbbreviationRecord,
  MedicalReference,
  NoteAttachment,
  PharmacistNote,
  RecentlyViewedRecord,
  SyncEntityType,
  SyncQueueAction,
} from '../types/pharmacology';
import {
  capitalizeFirstLetter,
  clearAllDatabase,
  generateId,
  getDB,
  getSyncMeta,
  logDrugIntakeConflict,
  makeDrugTranslationId,
  markBackupRestoredForSync,
  queueRestoredSyncEntries,
  setSyncMeta,
  withDrugSaveMutex,
} from './database';
import {
  evaluateDrugConflict,
  normalizeComparableText,
  normalizeStrengthToken,
  type ConflictDrugInput,
} from '../utils/drugDeduplication';
import { barcodesMatch } from '../utils/gs1Parser';
import { findCategoryByNormalizedName } from '../utils/smartCategoryMatcher';
import { stripRichTextFormatting } from '../utils/richText';
import {
  clearRichImageVault,
  listAllRichImageOriginals,
  putRichImageOriginalsBatch,
  type RichImageOriginalRecord,
  type SupportedRichImageMime,
} from '../utils/richImageVault';
import { getActiveStorageScope } from '../utils/storageScope';
import {
  exportAllMedicalAbbreviationsForBackup,
  restoreMedicalAbbreviationsFromBackup,
} from './medicalAbbreviationsDb';
import {
  exportAllAntidotesForBackup,
  listAntidotes,
  restoreAntidotesFromBackup,
} from './antidotesDb';
import { findDuplicateAntidoteRecord } from '../utils/antidoteMatcher';
import { getEffectiveDrugCategoryIds } from '../utils/multiCategoryDrug';

export interface SerializedDrugImage {
  id: string;
  drugId: string;
  category: ImageCategory;
  caption: string;
  dataUrl: string;
  mimeType: string;
  isPrimary: boolean;
  order: number;
  enhancedFromImageId?: string;
  studioPreset?: string;
  createdAt: string;
}

export interface SerializedNoteAttachment {
  id: string;
  noteId: string;
  fileName: string;
  mimeType: string;
  size: number;
  dataUrl: string;
  createdAt: string;
}

export interface SerializedGpAttachment {
  id: string;
  topicId: string;
  kind: GpAttachmentKind;
  fileName: string;
  mimeType: string;
  size: number;
  caption?: string;
  order: number;
  dataUrl: string;
  createdAt: string;
  updatedAt?: string;
}

export interface SerializedRichImageOriginal {
  id: string;
  mimeType: SupportedRichImageMime;
  width: number;
  height: number;
  sizeBytes: number;
  fileName?: string;
  createdAt: number;
  dataUrl: string;
}

export interface SerializedAntidoteSourceImage {
  id: string;
  mimeType: string;
  fileName: string;
  dataUrl: string;
  createdAt: string;
}

export interface BackupOwnerMeta {
  uid: string | null;
  email: string | null;
  scope: string;
}

export interface PharmacologyBackupFile {
  app: 'Pharmacology – Drug Encyclopedia';
  schemaVersion: number;
  exportedAt: string;
  owner?: BackupOwnerMeta;
  counts: {
    categories: number;
    drugs: number;
    drugBarcodes?: number;
    activeIngredients: number;
    drugImages: number;
    richImages?: number;
    alternatives: number;
    favorites: number;
    marketAvailability?: number;
    notes: number;
    noteAttachments?: number;
    drugInteractions: number;
    drugBatches?: number;
    drugTranslations?: number;
    medicalReferences?: number;
    interactionRules?: number;
    changeHistory: number;
    emergencySales?: number;
    emergencySaleItems?: number;
    emergencySaleAudits?: number;
    emergencyCatalogItems?: number;
    gpSections?: number;
    gpTopics?: number;
    gpAttachments?: number;
    medicalAbbreviations?: number;
    antidotes?: number;
    antidoteSourceImages?: number;
  };
  data: {
    categories: Category[];
    drugs: Drug[];
    drugBarcodes?: DrugBarcode[];
    activeIngredients: ActiveIngredient[];
    drugImages: SerializedDrugImage[];
    richImages?: SerializedRichImageOriginal[];
    alternatives: AlternativeLink[];
    favorites: FavoriteRecord[];
    marketAvailability?: MarketAvailabilityRecord[];
    notes: PharmacistNote[];
    noteAttachments?: SerializedNoteAttachment[];
    drugInteractions: DrugInteraction[];
    drugBatches?: DrugBatch[];
    drugTranslations?: DrugFieldTranslation[];
    medicalReferences?: MedicalReference[];
    interactionRules?: InteractionRule[];
    changeHistory: ChangeHistoryEntry[];
    recentlyViewed: RecentlyViewedRecord[];
    emergencySales?: EmergencySale[];
    emergencySaleItems?: EmergencySaleItem[];
    emergencySaleAudits?: EmergencySaleAuditEntry[];
    emergencyCatalogItems?: EmergencyCatalogItem[];
    gpSections?: GpSection[];
    gpTopics?: GpTopic[];
    gpAttachments?: SerializedGpAttachment[];
    medicalAbbreviations?: MedicalAbbreviationRecord[];
    antidotes?: AntidoteRecord[];
    antidoteSourceImages?: SerializedAntidoteSourceImage[];
  };
}

export interface RestoreDatabaseReport {
  mode: 'replace' | 'merge';
  restoredCategories: number;
  skippedCategories: number;
  restoredDrugs: number;
  skippedDrugs: number;
  restoredImages: number;
  skippedImages: number;
  restoredRichImages: number;
  restoredNotes: number;
  skippedNotes: number;
  restoredOther: number;
  skippedOther: number;
  restoredAbbreviations?: number;
  skippedAbbreviations?: number;
  restoredAntidotes?: number;
  skippedAntidotes?: number;
  expectedAntidotes?: number;
  finalAntidotesCount?: number;
  relinkedAntidotes?: number;
  pendingAntidotes?: number;
  restoredAntidoteSourceImages?: number;
  expectedAntidoteSourceImages?: number;
  missingAntidoteSourceImages?: number;
  antidotesWarning?: string;
  verifiedComplete: boolean;
}

export interface BackupMergePreview {
  newCategories: number;
  duplicateCategories: number;
  newDrugs: number;
  duplicateDrugs: number;
  newGpTopics?: number;
  newAntidotes?: number;
  duplicateAntidotes?: number;
  newAbbreviations?: number;
  duplicateAbbreviations?: number;
}

export type BackupInspectionStatus =
  | 'valid'
  | 'valid_needs_migration'
  | 'corrupted'
  | 'not_backup';

export interface BackupInspectionResult {
  status: BackupInspectionStatus;
  backup: PharmacologyBackupFile | null;
  detectedSchemaVersion: number | null;
  detectedAppName: string | null;
  reasonAr?: string;
  migrationNotes: string[];
  warnings: string[];
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to encode image'));
    reader.readAsDataURL(blob);
  });
}

async function dataUrlToBlob(dataUrl: string, fallbackMime = 'image/jpeg'): Promise<Blob> {
  const cleanedUrl = typeof dataUrl === 'string' ? dataUrl.trim() : '';
  if (!cleanedUrl) {
    throw new Error('Empty binary data URL');
  }

  // Decode base64 data URLs directly first so bytes are preserved losslessly on mobile/desktop
  // without CSP issues or whitespace/newline corruption from messaging apps.
  const commaIdx = cleanedUrl.indexOf(',');
  if (cleanedUrl.startsWith('data:') && commaIdx > 0) {
    const header = cleanedUrl.slice(0, commaIdx);
    const body = cleanedUrl.slice(commaIdx + 1);
    const mimeMatch = header.match(/^data:([^;,]+)/i);
    const mime = mimeMatch ? mimeMatch[1].trim() : fallbackMime;
    const isBase64 = /;base64/i.test(header);
    if (isBase64) {
      const normalizedBase64 = body.replace(/\s+/g, '');
      const bstr = atob(normalizedBase64);
      const u8arr = new Uint8Array(bstr.length);
      for (let i = 0; i < bstr.length; i++) {
        u8arr[i] = bstr.charCodeAt(i);
      }
      return new Blob([u8arr], { type: mime || fallbackMime });
    }
    const decoded = decodeURIComponent(body);
    return new Blob([decoded], { type: mime || fallbackMime });
  }

  const res = await fetch(cleanedUrl);
  const blob = await res.blob();
  return blob.type ? blob : new Blob([blob], { type: fallbackMime });
}

export async function exportDatabaseBackup(ownerOverride?: {
  uid?: string | null;
  email?: string | null;
}): Promise<PharmacologyBackupFile> {
  const db = await getDB();
  const activeScope = getActiveStorageScope();
  const ownerMeta: BackupOwnerMeta = {
    uid: ownerOverride?.uid ?? (activeScope !== 'guest' ? activeScope : null),
    email: ownerOverride?.email ?? null,
    scope: activeScope,
  };
  const [
    categories,
    drugs,
    drugBarcodes,
    activeIngredients,
    rawImages,
    alternatives,
    favorites,
    marketAvailability,
    notes,
    rawAttachments,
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
    rawGpAttachments,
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

  const drugImages: SerializedDrugImage[] = await Promise.all(
    rawImages.map(async (img) => ({
      id: img.id,
      drugId: img.drugId,
      category: img.category,
      caption: img.caption,
      dataUrl: await blobToDataUrl(img.blob),
      mimeType: img.mimeType || img.blob.type || 'image/jpeg',
      isPrimary: img.isPrimary,
      order: img.order,
      ...(img.enhancedFromImageId ? { enhancedFromImageId: img.enhancedFromImageId } : {}),
      ...(img.studioPreset ? { studioPreset: img.studioPreset } : {}),
      createdAt: img.createdAt,
    }))
  );

  const noteAttachments: SerializedNoteAttachment[] = await Promise.all(
    rawAttachments.map(async (att) => ({
      id: att.id,
      noteId: att.noteId,
      fileName: att.fileName,
      mimeType: att.mimeType || att.blob.type || 'application/octet-stream',
      size: att.size,
      dataUrl: await blobToDataUrl(att.blob),
      createdAt: att.createdAt,
    }))
  );

  const gpAttachments: SerializedGpAttachment[] = await Promise.all(
    rawGpAttachments.map(async (att) => ({
      id: att.id,
      topicId: att.topicId,
      kind: att.kind,
      fileName: att.fileName,
      mimeType: att.mimeType || att.blob.type || 'application/octet-stream',
      size: att.size,
      ...(att.caption ? { caption: att.caption } : {}),
      order: att.order,
      dataUrl: await blobToDataUrl(att.blob),
      createdAt: att.createdAt,
      updatedAt: att.updatedAt,
    }))
  );

  const rawRichOriginals = await listAllRichImageOriginals();
  const richImages: SerializedRichImageOriginal[] = await Promise.all(
    rawRichOriginals.map(async (orig) => ({
      id: orig.id,
      mimeType: orig.mimeType,
      width: orig.width,
      height: orig.height,
      sizeBytes: orig.sizeBytes,
      ...(orig.fileName ? { fileName: orig.fileName } : {}),
      createdAt: orig.createdAt,
      dataUrl: await blobToDataUrl(orig.blob),
    }))
  );

  const medicalAbbreviations = await exportAllMedicalAbbreviationsForBackup();

  // Export antidotes AND their untouched original source image Blobs.
  // Surface any read failure explicitly so we never silently download a backup missing antidotes.
  const { antidotes: rawAntidotes, sourceImages: rawAntidoteSourceImages } =
    await exportAllAntidotesForBackup();
  const antidoteSourceImages: SerializedAntidoteSourceImage[] = await Promise.all(
    rawAntidoteSourceImages.map(async (img) => ({
      id: img.id,
      mimeType: img.mimeType || img.blob.type || 'image/jpeg',
      fileName: img.fileName || 'antidote-source.jpg',
      dataUrl: await blobToDataUrl(img.blob),
      createdAt: img.createdAt || new Date().toISOString(),
    }))
  );
  if (antidoteSourceImages.length !== rawAntidoteSourceImages.length) {
    throw new Error('فشل تجهيز جميع صور مصادر الترياقات داخل النسخة الاحتياطية.');
  }

  return {
    app: 'Pharmacology – Drug Encyclopedia',
    schemaVersion: 5,
    exportedAt: new Date().toISOString(),
    owner: ownerMeta,
    counts: {
      categories: categories.length,
      drugs: drugs.length,
      drugBarcodes: drugBarcodes.length,
      activeIngredients: activeIngredients.length,
      drugImages: drugImages.length,
      richImages: richImages.length,
      alternatives: alternatives.length,
      favorites: favorites.length,
      marketAvailability: marketAvailability.length,
      notes: notes.length,
      noteAttachments: noteAttachments.length,
      drugInteractions: drugInteractions.length,
      drugBatches: drugBatches.length,
      drugTranslations: drugTranslations.length,
      medicalReferences: medicalReferences.length,
      interactionRules: interactionRules.length,
      changeHistory: changeHistory.length,
      emergencySales: emergencySales.length,
      emergencySaleItems: emergencySaleItems.length,
      emergencySaleAudits: emergencySaleAudits.length,
      emergencyCatalogItems: emergencyCatalogItems.length,
      gpSections: gpSections.length,
      gpTopics: gpTopics.length,
      gpAttachments: gpAttachments.length,
      medicalAbbreviations: medicalAbbreviations.length,
      antidotes: rawAntidotes.length,
      antidoteSourceImages: antidoteSourceImages.length,
    },
    data: {
      categories,
      drugs,
      drugBarcodes,
      activeIngredients,
      drugImages,
      richImages,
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
      medicalAbbreviations,
      antidotes: rawAntidotes,
      antidoteSourceImages,
    },
  };
}

export function downloadJsonBackup(backup: PharmacologyBackupFile): void {
  const jsonStr = JSON.stringify(backup, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const datePart = new Date().toISOString().slice(0, 10);
  const a = document.createElement('a');
  a.href = url;
  a.download = `pharmacology-backup-${datePart}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const CANONICAL_APP_NAME = 'Pharmacology – Drug Encyclopedia';

const LEGACY_DATA_KEY_ALIASES: Record<string, keyof PharmacologyBackupFile['data']> = {
  categories: 'categories',
  drugs: 'drugs',
  drugBarcodes: 'drugBarcodes',
  drug_barcodes: 'drugBarcodes',
  barcodes: 'drugBarcodes',
  activeIngredients: 'activeIngredients',
  active_ingredients: 'activeIngredients',
  ingredients: 'activeIngredients',
  drugImages: 'drugImages',
  drug_images: 'drugImages',
  images: 'drugImages',
  richImages: 'richImages',
  rich_images: 'richImages',
  alternatives: 'alternatives',
  favorites: 'favorites',
  marketAvailability: 'marketAvailability',
  market_availability: 'marketAvailability',
  notes: 'notes',
  pharmacistNotes: 'notes',
  noteAttachments: 'noteAttachments',
  note_attachments: 'noteAttachments',
  drugInteractions: 'drugInteractions',
  drug_interactions: 'drugInteractions',
  interactions: 'drugInteractions',
  drugBatches: 'drugBatches',
  drug_batches: 'drugBatches',
  batches: 'drugBatches',
  drugTranslations: 'drugTranslations',
  drug_translations: 'drugTranslations',
  medicalReferences: 'medicalReferences',
  medical_references: 'medicalReferences',
  references: 'medicalReferences',
  interactionRules: 'interactionRules',
  interaction_rules: 'interactionRules',
  changeHistory: 'changeHistory',
  change_history: 'changeHistory',
  recentlyViewed: 'recentlyViewed',
  recently_viewed: 'recentlyViewed',
  emergencySales: 'emergencySales',
  emergency_sales: 'emergencySales',
  emergencySaleItems: 'emergencySaleItems',
  emergency_sale_items: 'emergencySaleItems',
  emergencySaleAudits: 'emergencySaleAudits',
  emergency_sale_audits: 'emergencySaleAudits',
  emergencyCatalogItems: 'emergencyCatalogItems',
  emergency_catalog_items: 'emergencyCatalogItems',
  gpSections: 'gpSections',
  gp_sections: 'gpSections',
  gpTopics: 'gpTopics',
  gp_topics: 'gpTopics',
  gpAttachments: 'gpAttachments',
  gp_attachments: 'gpAttachments',
  medicalAbbreviations: 'medicalAbbreviations',
  medical_abbreviations: 'medicalAbbreviations',
  abbreviations: 'medicalAbbreviations',
  antidotes: 'antidotes',
  antidoteSourceImages: 'antidoteSourceImages',
  antidote_source_images: 'antidoteSourceImages',
  antidoteImages: 'antidoteSourceImages',
};

function normalizeAppIdentifier(raw: string): string {
  return raw
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, ' ')
    .replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function isRecognizedAppName(raw: string): { recognized: boolean; exact: boolean } {
  const trimmed = raw.trim();
  if (trimmed === CANONICAL_APP_NAME) {
    return { recognized: true, exact: true };
  }
  const norm = normalizeAppIdentifier(raw);
  const exactNorm = normalizeAppIdentifier(CANONICAL_APP_NAME);
  if (norm === exactNorm) {
    return { recognized: true, exact: false };
  }
  if (
    norm.includes('pharmacology') ||
    norm.includes('drug encyclopedia') ||
    norm.includes('الموسوعة الدوائية') ||
    norm.includes('موسوعة pharmacology')
  ) {
    return { recognized: true, exact: false };
  }
  return { recognized: false, exact: false };
}

function parseSchemaVersion(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
  if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(/^v/i, '');
    const num = Number(cleaned);
    if (Number.isFinite(num) && num > 0) return num;
  }
  return null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function sanitizeJsonText(rawText: string): string {
  return rawText
    .replace(/^\uFEFF/, '')
    .replace(/\u0000/g, '')
    .trim();
}

/**
 * Smartly parses, classifies, and safely migrates/normalizes a Pharmacology backup file
 * across mobile/desktop platforms and older/newer schema versions without losing data.
 */
export function inspectAndNormalizeBackup(parsed: unknown): BackupInspectionResult {
  const migrationNotes: string[] = [];
  const warnings: string[] = [];

  if (!isPlainObject(parsed)) {
    return {
      status: 'not_backup',
      backup: null,
      detectedSchemaVersion: null,
      detectedAppName: null,
      reasonAr: 'محتوى الملف ليس كائن JSON صالحاً لنسخة احتياطية.',
      migrationNotes,
      warnings,
    };
  }

  // Unwrap common container envelopes if present (e.g., { backup: {...} }, { payload: {...} })
  let root: Record<string, unknown> = parsed;
  for (const wrapperKey of ['backup', 'payload', 'export', 'snapshot']) {
    if (
      isPlainObject(parsed[wrapperKey]) &&
      !isPlainObject(parsed.data) &&
      !Array.isArray(parsed.drugs)
    ) {
      root = parsed[wrapperKey] as Record<string, unknown>;
      migrationNotes.push(`تم فك غلاف الملف الخارجي (${wrapperKey}) تلقائياً.`);
      break;
    }
  }

  const rawAppName =
    typeof root.app === 'string'
      ? root.app
      : typeof root.appName === 'string'
        ? root.appName
        : typeof root.application === 'string'
          ? root.application
          : typeof parsed.app === 'string'
            ? parsed.app
            : null;
  const appCheck = rawAppName ? isRecognizedAppName(rawAppName) : { recognized: false, exact: false };

  const detectedSchemaVersion = parseSchemaVersion(
    root.schemaVersion ?? root.schema_version ?? root.version ?? root.dbVersion
  );

  // Locate data container (nested `data` or flat top-level legacy object)
  let rawData: Record<string, unknown> | null = null;
  let usedFlatRoot = false;
  if (isPlainObject(root.data)) {
    rawData = root.data;
  } else if (isPlainObject(root.stores)) {
    rawData = root.stores;
    migrationNotes.push('تم تحويل حقل البيانات القديم (stores) إلى الصيغة الموحدة.');
  } else if (Array.isArray(root.categories) || Array.isArray(root.drugs)) {
    rawData = root;
    usedFlatRoot = true;
    migrationNotes.push('تم التعرف على نسخة احتياطية قديمة بصيغة مسطحة وتحويلها تلقائياً.');
  }

  if (!rawData) {
    if (appCheck.recognized) {
      return {
        status: 'corrupted',
        backup: null,
        detectedSchemaVersion,
        detectedAppName: rawAppName,
        reasonAr: 'تم التعرف على الملف كنسخة احتياطية لتطبيق Pharmacology، لكن قسم البيانات (data) مفقود أو تالف.',
        migrationNotes,
        warnings,
      };
    }
    return {
      status: 'not_backup',
      backup: null,
      detectedSchemaVersion,
      detectedAppName: rawAppName,
      reasonAr: 'هذا الملف بصيغة JSON لكنه ليس نسخة احتياطية خاصة بتطبيق Pharmacology.',
      migrationNotes,
      warnings,
    };
  }

  // Check if file is unmistakably a Pharmacology backup even without exact `app` string
  const hasCategoriesField = 'categories' in rawData;
  const hasDrugsField = 'drugs' in rawData;
  const hasKnownExtraKeys = Object.keys(rawData).some((k) => {
    const alias = LEGACY_DATA_KEY_ALIASES[k];
    return Boolean(alias && alias !== 'categories' && alias !== 'drugs');
  });

  if (!appCheck.recognized && !(hasCategoriesField && hasDrugsField) && !(hasDrugsField && hasKnownExtraKeys)) {
    return {
      status: 'not_backup',
      backup: null,
      detectedSchemaVersion,
      detectedAppName: rawAppName,
      reasonAr: 'هذا الملف بصيغة JSON لكنه لا يحتوي على بنية بيانات موسوعة Pharmacology.',
      migrationNotes,
      warnings,
    };
  }

  // Validate core arrays (categories / drugs) — allow missing one if legacy partial export has valid items
  if (hasCategoriesField && rawData.categories !== undefined && rawData.categories !== null && !Array.isArray(rawData.categories)) {
    return {
      status: 'corrupted',
      backup: null,
      detectedSchemaVersion,
      detectedAppName: rawAppName,
      reasonAr: 'حقل التصنيفات (categories) داخل ملف النسخة الاحتياطية تالف أو غير قابل للقراءة.',
      migrationNotes,
      warnings,
    };
  }
  if (hasDrugsField && rawData.drugs !== undefined && rawData.drugs !== null && !Array.isArray(rawData.drugs)) {
    return {
      status: 'corrupted',
      backup: null,
      detectedSchemaVersion,
      detectedAppName: rawAppName,
      reasonAr: 'حقل الأدوية (drugs) داخل ملف النسخة الاحتياطية تالف أو غير قابل للقراءة.',
      migrationNotes,
      warnings,
    };
  }

  if (rawAppName && !appCheck.exact) {
    migrationNotes.push(`تم توحيد معرّف التطبيق من «${rawAppName.trim()}» إلى الصيغة القياسية.`);
  } else if (!rawAppName) {
    migrationNotes.push('الملف لا يحتوي على حقل اسم التطبيق وتم التحقق منه من بنية البيانات.');
  }

  if (detectedSchemaVersion === null) {
    migrationNotes.push('تمت قراءة نسخة احتياطية بدون رقم إصدار صريح وتحويلها بأمان.');
  } else if (detectedSchemaVersion < 5) {
    migrationNotes.push(`تم تحويل نسخة احتياطية من الإصدار الأقدم (v${detectedSchemaVersion}) إلى الإصدار الموحد (v5).`);
  } else if (detectedSchemaVersion > 5) {
    migrationNotes.push(`النسخة من إصدار أحدث (v${detectedSchemaVersion})؛ تمت قراءة الحقول المتوافقة بأمان دون رفض الملف.`);
  }

  // Map canonical & legacy aliased arrays safely (never mutating unknown extra fields)
  const normalizedData: PharmacologyBackupFile['data'] = {
    categories: [],
    drugs: [],
    activeIngredients: [],
    drugImages: [],
    alternatives: [],
    favorites: [],
    notes: [],
    drugInteractions: [],
    changeHistory: [],
    recentlyViewed: [],
  };
  const usedAliasKeys: string[] = [];

  for (const [rawKey, rawValue] of Object.entries(rawData)) {
    if (usedFlatRoot && (rawKey === 'app' || rawKey === 'schemaVersion' || rawKey === 'counts' || rawKey === 'exportedAt' || rawKey === 'owner')) {
      continue;
    }
    const targetKey = LEGACY_DATA_KEY_ALIASES[rawKey];
    if (!targetKey) continue;
    if (!Array.isArray(rawValue)) continue;
    if (rawKey !== targetKey) {
      usedAliasKeys.push(`${rawKey} → ${targetKey}`);
    }
    const existingArr = normalizedData[targetKey];
    if (Array.isArray(existingArr) && existingArr.length > 0 && rawKey !== targetKey) {
      // Canonical key already populated; don't overwrite it with an alias
      continue;
    }
    (normalizedData as Record<string, unknown>)[targetKey] = rawValue;
  }

  if (usedAliasKeys.length > 0) {
    migrationNotes.push(`تم تحويل أسماء حقول قديمة تلقائياً (${usedAliasKeys.join('، ')}).`);
  }

  // Ensure every category and drug object is valid & has stable string IDs (never discard recoverable records)
  let droppedInvalidCategories = 0;
  normalizedData.categories = normalizedData.categories
    .filter((c): c is Category => {
      if (!isPlainObject(c)) {
        droppedInvalidCategories += 1;
        return false;
      }
      return true;
    })
    .map((c) => ({
      ...c,
      id: typeof c.id === 'string' && c.id.trim() ? c.id.trim() : generateId(),
      nameAr: typeof c.nameAr === 'string' ? c.nameAr : (typeof (c as { name?: string }).name === 'string' ? (c as { name?: string }).name! : ''),
      nameEn: typeof c.nameEn === 'string' ? c.nameEn : '',
      parentId: typeof c.parentId === 'string' && c.parentId.trim() ? c.parentId.trim() : null,
      order: typeof c.order === 'number' && Number.isFinite(c.order) ? c.order : 0,
      createdAt: typeof c.createdAt === 'string' && c.createdAt ? c.createdAt : new Date().toISOString(),
      updatedAt: typeof c.updatedAt === 'string' && c.updatedAt ? c.updatedAt : new Date().toISOString(),
    }));

  let droppedInvalidDrugs = 0;
  normalizedData.drugs = normalizedData.drugs
    .filter((d): d is Drug => {
      if (!isPlainObject(d)) {
        droppedInvalidDrugs += 1;
        return false;
      }
      return true;
    })
    .map((d) => ({
      ...d,
      id: typeof d.id === 'string' && d.id.trim() ? d.id.trim() : generateId(),
      brandName: typeof d.brandName === 'string' ? d.brandName : '',
      genericName: typeof d.genericName === 'string' ? d.genericName : '',
      categoryId: typeof d.categoryId === 'string' && d.categoryId.trim() ? d.categoryId.trim() : null,
      createdAt: typeof d.createdAt === 'string' && d.createdAt ? d.createdAt : new Date().toISOString(),
      updatedAt: typeof d.updatedAt === 'string' && d.updatedAt ? d.updatedAt : new Date().toISOString(),
    }));

  if (droppedInvalidCategories > 0) {
    warnings.push(`تم تجاهل ${droppedInvalidCategories} سجل تصنيف غير صالح داخل الملف.`);
  }
  if (droppedInvalidDrugs > 0) {
    warnings.push(`تم تجاهل ${droppedInvalidDrugs} سجل دواء غير صالح داخل الملف.`);
  }

  // Normalize exportedAt safely (mobile locales or missing field should never break preview)
  let exportedAt = new Date().toISOString();
  const rawExportedAt = root.exportedAt ?? root.exported_at ?? root.createdAt ?? root.date;
  if (typeof rawExportedAt === 'string' && !Number.isNaN(Date.parse(rawExportedAt))) {
    exportedAt = new Date(rawExportedAt).toISOString();
  } else if (typeof rawExportedAt === 'number' && Number.isFinite(rawExportedAt)) {
    exportedAt = new Date(rawExportedAt).toISOString();
    migrationNotes.push('تم تحويل تاريخ التصدير الرقمي إلى الصيغة القياسية.');
  } else {
    migrationNotes.push('الملف لا يتضمن تاريخ تصدير واضح؛ تم استخدام التاريخ الحالي للعرض فقط.');
  }

  // Preserve owner metadata safely if present
  let owner: BackupOwnerMeta | undefined;
  if (isPlainObject(root.owner)) {
    owner = {
      uid: typeof root.owner.uid === 'string' ? root.owner.uid : null,
      email: typeof root.owner.email === 'string' ? root.owner.email : null,
      scope: typeof root.owner.scope === 'string' && root.owner.scope ? root.owner.scope : 'guest',
    };
  }

  // Validate declared counts vs actual arrays — warn clearly instead of blindly rejecting
  const rawCounts = isPlainObject(root.counts) ? root.counts : null;
  if (!rawCounts) {
    migrationNotes.push('تم إعادة احتساب ملخص الأعداد تلقائياً من البيانات الفعلية.');
  } else {
    const declaredDrugs = typeof rawCounts.drugs === 'number' ? rawCounts.drugs : null;
    const declaredCats = typeof rawCounts.categories === 'number' ? rawCounts.categories : null;
    if (
      declaredDrugs !== null &&
      declaredDrugs > 0 &&
      normalizedData.drugs.length === 0
    ) {
      return {
        status: 'corrupted',
        backup: null,
        detectedSchemaVersion,
        detectedAppName: rawAppName,
        reasonAr: `الملف ناقص أو تالف: يذكر الملخص وجود ${declaredDrugs} دواء لكن قائمة الأدوية الفعلية فارغة.`,
        migrationNotes,
        warnings,
      };
    }
    if (declaredDrugs !== null && declaredDrugs !== normalizedData.drugs.length) {
      warnings.push(
        `تعارض في عدد الأدوية: مسجل ${declaredDrugs} في الملخص بينما يحتوي الملف فعلياً على ${normalizedData.drugs.length}.`
      );
    }
    if (declaredCats !== null && declaredCats !== normalizedData.categories.length) {
      warnings.push(
        `تعارض في عدد التصنيفات: مسجل ${declaredCats} في الملخص بينما يحتوي الملف فعلياً على ${normalizedData.categories.length}.`
      );
    }
  }

  const normalizedBackup: PharmacologyBackupFile = {
    app: CANONICAL_APP_NAME,
    schemaVersion: detectedSchemaVersion ?? 5,
    exportedAt,
    ...(owner ? { owner } : {}),
    counts: {
      categories: normalizedData.categories.length,
      drugs: normalizedData.drugs.length,
      drugBarcodes: normalizedData.drugBarcodes?.length ?? 0,
      activeIngredients: normalizedData.activeIngredients.length,
      drugImages: normalizedData.drugImages.length,
      richImages: normalizedData.richImages?.length ?? 0,
      alternatives: normalizedData.alternatives.length,
      favorites: normalizedData.favorites.length,
      marketAvailability: normalizedData.marketAvailability?.length ?? 0,
      notes: normalizedData.notes.length,
      noteAttachments: normalizedData.noteAttachments?.length ?? 0,
      drugInteractions: normalizedData.drugInteractions.length,
      drugBatches: normalizedData.drugBatches?.length ?? 0,
      drugTranslations: normalizedData.drugTranslations?.length ?? 0,
      medicalReferences: normalizedData.medicalReferences?.length ?? 0,
      interactionRules: normalizedData.interactionRules?.length ?? 0,
      changeHistory: normalizedData.changeHistory.length,
      emergencySales: normalizedData.emergencySales?.length ?? 0,
      emergencySaleItems: normalizedData.emergencySaleItems?.length ?? 0,
      emergencySaleAudits: normalizedData.emergencySaleAudits?.length ?? 0,
      emergencyCatalogItems: normalizedData.emergencyCatalogItems?.length ?? 0,
      gpSections: normalizedData.gpSections?.length ?? 0,
      gpTopics: normalizedData.gpTopics?.length ?? 0,
      gpAttachments: normalizedData.gpAttachments?.length ?? 0,
      ...(Array.isArray(normalizedData.medicalAbbreviations) || typeof rawCounts?.medicalAbbreviations === 'number'
        ? { medicalAbbreviations: normalizedData.medicalAbbreviations?.length ?? 0 }
        : {}),
      ...(Array.isArray(normalizedData.antidotes) || typeof rawCounts?.antidotes === 'number'
        ? { antidotes: normalizedData.antidotes?.length ?? 0 }
        : {}),
      ...(Array.isArray(normalizedData.antidoteSourceImages) || typeof rawCounts?.antidoteSourceImages === 'number'
        ? { antidoteSourceImages: normalizedData.antidoteSourceImages?.length ?? 0 }
        : {}),
    },
    data: normalizedData,
  };

  // Preserve original declared antidote count ONLY when it disagrees so integrity warning stays visible
  if (
    typeof rawCounts?.antidotes === 'number' &&
    Array.isArray(normalizedData.antidotes) &&
    rawCounts.antidotes !== normalizedData.antidotes.length
  ) {
    normalizedBackup.counts.antidotes = rawCounts.antidotes;
    warnings.push(
      `تعارض في عدد الترياقات: مسجل ${rawCounts.antidotes} في الملخص بينما يحتوي الملف فعلياً على ${normalizedData.antidotes.length}.`
    );
  }
  if (
    typeof rawCounts?.antidoteSourceImages === 'number' &&
    Array.isArray(normalizedData.antidoteSourceImages) &&
    rawCounts.antidoteSourceImages !== normalizedData.antidoteSourceImages.length
  ) {
    normalizedBackup.counts.antidoteSourceImages = rawCounts.antidoteSourceImages;
    warnings.push(
      `تعارض في صور مصادر الترياقات: مسجل ${rawCounts.antidoteSourceImages} في الملخص بينما يحتوي الملف على ${normalizedData.antidoteSourceImages.length}.`
    );
  }

  return {
    status: migrationNotes.length > 0 ? 'valid_needs_migration' : 'valid',
    backup: normalizedBackup,
    detectedSchemaVersion,
    detectedAppName: rawAppName,
    migrationNotes,
    warnings,
  };
}

/**
 * Reads a raw JSON backup text (handling UTF-8 BOM, stray null bytes, and broken/truncated JSON)
 * and classifies it cleanly for the user.
 */
export function parseAndInspectBackupText(rawText: string): BackupInspectionResult {
  const cleaned = sanitizeJsonText(rawText);
  if (!cleaned) {
    return {
      status: 'corrupted',
      backup: null,
      detectedSchemaVersion: null,
      detectedAppName: null,
      reasonAr: 'ملف النسخة الاحتياطية فارغ ولا يحتوي على أي بيانات.',
      migrationNotes: [],
      warnings: [],
    };
  }

  try {
    const parsed = JSON.parse(cleaned);
    return inspectAndNormalizeBackup(parsed);
  } catch {
    const lowerSample = cleaned.slice(0, 4000).toLowerCase();
    const looksLikePharmacology =
      lowerSample.includes('pharmacology') ||
      (lowerSample.includes('"categories"') && lowerSample.includes('"drugs"')) ||
      lowerSample.includes('"drugimages"') ||
      lowerSample.includes('"antidotes"');
    if (looksLikePharmacology) {
      return {
        status: 'corrupted',
        backup: null,
        detectedSchemaVersion: null,
        detectedAppName: null,
        reasonAr:
          'ملف النسخة الاحتياطية تالف أو غير مكتمل (انقطع حفظ JSON أو نقله من الهاتف قبل اكتماله). يرجى إعادة تصدير الملف ونقله بالكامل.',
        migrationNotes: [],
        warnings: [],
      };
    }
    return {
      status: 'not_backup',
      backup: null,
      detectedSchemaVersion: null,
      detectedAppName: null,
      reasonAr: 'تعذر قراءة الملف بصيغة JSON، ولا يبدو أنه ملف نسخة احتياطية لتطبيق Pharmacology.',
      migrationNotes: [],
      warnings: [],
    };
  }
}

export function validateBackupFile(parsed: unknown): parsed is PharmacologyBackupFile {
  const res = inspectAndNormalizeBackup(parsed);
  return res.status === 'valid' || res.status === 'valid_needs_migration';
}

function orderCategoriesTopDown(items: Category[]): Category[] {
  const byId = new Map(items.map((c) => [c.id, c]));
  const depthCache = new Map<string, number>();
  const getDepth = (cat: Category, visited = new Set<string>()): number => {
    if (depthCache.has(cat.id)) return depthCache.get(cat.id)!;
    if (!cat.parentId || !byId.has(cat.parentId) || visited.has(cat.id)) {
      depthCache.set(cat.id, 0);
      return 0;
    }
    visited.add(cat.id);
    const d = 1 + getDepth(byId.get(cat.parentId)!, visited);
    depthCache.set(cat.id, d);
    return d;
  };
  return [...items].sort((a, b) => getDepth(a) - getDepth(b));
}

function isDuplicateDrugForRestore(
  candidate: Drug,
  existingDrugs: Drug[],
  candidateExtras?: {
    ingredients?: ActiveIngredient[];
    barcodes?: DrugBarcode[];
  },
  existingExtrasMap?: Map<
    string,
    { ingredients?: ActiveIngredient[]; barcodes?: DrugBarcode[] }
  >
): { matched: Drug; reasonAr: string; relation: string; relationLabelAr: string; score: number } | undefined {
  const byId = existingDrugs.find((d) => d.id === candidate.id);
  if (byId) {
    return {
      matched: byId,
      reasonAr: 'معرّف الدواء موجود مسبقاً في قاعدة البيانات.',
      relation: 'exact_duplicate',
      relationLabelAr: 'دواء مكرر بالكامل',
      score: 100,
    };
  }

  const candInput: ConflictDrugInput = {
    id: candidate.id,
    brandName: candidate.brandName,
    genericName: candidate.genericName,
    strength: candidate.strength,
    dosageForm: candidate.dosageForm,
    administration: candidate.administration,
    manufacturer: candidate.manufacturer,
    fullComposition: candidate.fullComposition,
    barcode: candidate.barcode,
    barcodes: candidateExtras?.barcodes,
    ingredients: candidateExtras?.ingredients,
  };

  const candidateGroupId = (candidate.categoryGroupId || '').trim();
  const existingInputs: Array<Drug & ConflictDrugInput> = existingDrugs
    .filter((d) => {
      // Allow restoring independent cross-category copies that belong to the same drug group
      if (candidateGroupId && (d.categoryGroupId || '').trim() === candidateGroupId) {
        return (d.categoryId || null) === (candidate.categoryId || null);
      }
      return true;
    })
    .map((d) => {
      const ext = existingExtrasMap?.get(d.id);
      return {
        ...d,
        barcodes: ext?.barcodes,
        ingredients: ext?.ingredients,
      };
    });

  const evaluation = evaluateDrugConflict(candInput, existingInputs);
  if (evaluation.status === 'confirmed_duplicate' && evaluation.matchedDrug) {
    return {
      matched: evaluation.matchedDrug,
      reasonAr: evaluation.reasonAr,
      relation: evaluation.relation,
      relationLabelAr: evaluation.relationLabelAr,
      score: evaluation.matchScore,
    };
  }

  return undefined;
}

export async function previewBackupMerge(
  backup: PharmacologyBackupFile
): Promise<BackupMergePreview> {
  const db = await getDB();
  const [existingCats, existingDrugs, existingIngs, existingBcs, existingGpTopics] = await Promise.all([
    db.getAll('categories'),
    db.getAll('drugs'),
    db.getAll('activeIngredients'),
    db.getAll('drugBarcodes'),
    db.getAll('gpTopics'),
  ]);

  const workingCats: Category[] = [...existingCats];
  const catIdSet = new Set(existingCats.map((c) => c.id));
  const catIdMap = new Map<string, string>();

  let newCategories = 0;
  let duplicateCategories = 0;

  for (const cat of orderCategoriesTopDown(backup.data.categories || [])) {
    const mappedParentId = cat.parentId ? (catIdMap.get(cat.parentId) ?? cat.parentId) : null;
    if (catIdSet.has(cat.id)) {
      catIdMap.set(cat.id, cat.id);
      duplicateCategories++;
      continue;
    }
    const existingByName = findCategoryByNormalizedName(
      workingCats,
      mappedParentId,
      cat.nameAr,
      cat.nameEn
    );
    if (existingByName) {
      catIdMap.set(cat.id, existingByName.id);
      duplicateCategories++;
      continue;
    }
    const added = { ...cat, parentId: mappedParentId };
    workingCats.push(added);
    catIdSet.add(cat.id);
    catIdMap.set(cat.id, cat.id);
    newCategories++;
  }

  const extrasMap = new Map<string, { ingredients: ActiveIngredient[]; barcodes: DrugBarcode[] }>();
  const ensureExtra = (id: string) => {
    let e = extrasMap.get(id);
    if (!e) {
      e = { ingredients: [], barcodes: [] };
      extrasMap.set(id, e);
    }
    return e;
  };
  for (const ing of [...existingIngs, ...(backup.data.activeIngredients || [])]) {
    ensureExtra(ing.drugId).ingredients.push(ing);
  }
  for (const bc of [...existingBcs, ...(backup.data.drugBarcodes || [])]) {
    ensureExtra(bc.drugId).barcodes.push(bc);
  }

  const workingDrugs: Drug[] = [...existingDrugs];
  let newDrugs = 0;
  let duplicateDrugs = 0;

  for (const d of backup.data.drugs || []) {
    const existing = isDuplicateDrugForRestore(d, workingDrugs, extrasMap.get(d.id), extrasMap);
    if (existing) {
      duplicateDrugs++;
      continue;
    }
    workingDrugs.push(d);
    newDrugs++;
  }

  const existingGpIds = new Set(existingGpTopics.map((t) => t.id));
  const existingGpTitles = new Set(existingGpTopics.map((t) => normalizeComparableText(t.titleAr)));
  let newGpTopics = 0;
  for (const gt of backup.data.gpTopics || []) {
    if (!existingGpIds.has(gt.id) && !existingGpTitles.has(normalizeComparableText(gt.titleAr))) {
      newGpTopics++;
    }
  }

  let newAntidotes = 0;
  let duplicateAntidotes = 0;
  if (Array.isArray(backup.data.antidotes) && backup.data.antidotes.length > 0) {
    const existingAntidotes = await listAntidotes().catch((): AntidoteRecord[] => []);
    const workingAntidotes: AntidoteRecord[] = [...existingAntidotes];
    for (const raw of backup.data.antidotes) {
      if (!raw || typeof raw !== 'object') continue;
      const drugName = typeof raw.drugName === 'string' ? raw.drugName.trim() : '';
      const antidoteName = typeof raw.antidoteName === 'string' ? raw.antidoteName.trim() : '';
      if (!drugName && !antidoteName) continue;
      const dup = findDuplicateAntidoteRecord(workingAntidotes, {
        drugId: raw.drugId,
        drugName,
        antidoteName,
      });
      if (dup) {
        duplicateAntidotes++;
        continue;
      }
      workingAntidotes.push(raw);
      newAntidotes++;
    }
  }

  let newAbbreviations = 0;
  let duplicateAbbreviations = 0;
  if (Array.isArray(backup.data.medicalAbbreviations) && backup.data.medicalAbbreviations.length > 0) {
    const existingAbbrs = await exportAllMedicalAbbreviationsForBackup().catch(
      (): MedicalAbbreviationRecord[] => []
    );
    const existingKeys = new Set(
      existingAbbrs.map((a) =>
        `${normalizeComparableText(a.abbrEn)}|${normalizeComparableText(a.meaningEn)}|${normalizeComparableText(a.meaningAr)}`
      )
    );
    for (const raw of backup.data.medicalAbbreviations) {
      if (!raw || typeof raw !== 'object') continue;
      const key = `${normalizeComparableText(raw.abbrEn || '')}|${normalizeComparableText(raw.meaningEn || '')}|${normalizeComparableText(raw.meaningAr || '')}`;
      if (!raw.abbrEn && !raw.abbrAr) continue;
      if (existingKeys.has(key)) {
        duplicateAbbreviations++;
      } else {
        existingKeys.add(key);
        newAbbreviations++;
      }
    }
  }

  return {
    newCategories,
    duplicateCategories,
    newDrugs,
    duplicateDrugs,
    newGpTopics,
    newAntidotes,
    duplicateAntidotes,
    newAbbreviations,
    duplicateAbbreviations,
  };
}

export async function restoreDatabaseBackup(
  backup: PharmacologyBackupFile,
  mode: 'replace' | 'merge',
  options?: { allowCrossAccountTransfer?: boolean; currentUid?: string | null }
): Promise<RestoreDatabaseReport> {
  const activeScope = getActiveStorageScope();
  const currentUid = options?.currentUid ?? (activeScope !== 'guest' ? activeScope : null);
  const backupOwnerUid = backup.owner?.uid || null;

  if (
    backupOwnerUid &&
    currentUid &&
    backupOwnerUid !== currentUid &&
    !options?.allowCrossAccountTransfer
  ) {
    throw new Error(
      `BACKUP_OWNERSHIP_MISMATCH: النسخة الاحتياطية مملوكة لحساب آخر (${backup.owner?.email || backupOwnerUid}). يلزم تأكيد النقل الصريح قبل الاستعادة.`
    );
  }

  return withDrugSaveMutex(async () => {
    const db = await getDB();
    const now = new Date().toISOString();

    const {
      categories = [],
      drugs = [],
      drugBarcodes = [],
      activeIngredients = [],
      drugImages = [],
      richImages = [],
      alternatives = [],
      favorites = [],
      marketAvailability = [],
      notes = [],
      noteAttachments = [],
      drugInteractions = [],
      drugBatches = [],
      drugTranslations = [],
      medicalReferences = [],
      interactionRules = [],
      changeHistory = [],
      recentlyViewed = [],
      emergencySales = [],
      emergencySaleItems = [],
      emergencySaleAudits = [],
      emergencyCatalogItems = [],
      gpSections = [],
      gpTopics = [],
      gpAttachments = [],
    } = backup.data;

    const hasAbbreviationsArray = Array.isArray(backup.data.medicalAbbreviations);
    const hasAntidotesArray = Array.isArray(backup.data.antidotes);
    const rawBackupAntidotes = hasAntidotesArray ? backup.data.antidotes! : [];
    const rawBackupAntidoteImages = Array.isArray(backup.data.antidoteSourceImages)
      ? backup.data.antidoteSourceImages
      : [];
    const shouldRestoreAntidotes = hasAntidotesArray || rawBackupAntidoteImages.length > 0;

    // Step 1: Decode ALL serialized binary images & attachments BEFORE clearing or mutating any DB store.
    // This guarantees lossless byte-for-byte conversion and ensures a bad image cannot wipe existing data.
    let decodedImages: DrugImage[];
    let decodedAttachments: NoteAttachment[];
    let decodedGpAttachments: GpAttachment[];
    let decodedRichOriginals: RichImageOriginalRecord[] = [];
    try {
      decodedImages = await Promise.all(
        drugImages.map(async (img) => ({
          id: img.id,
          drugId: img.drugId,
          category: img.category || 'other',
          caption: img.caption || '',
          blob: await dataUrlToBlob(img.dataUrl, img.mimeType),
          mimeType: img.mimeType || 'image/jpeg',
          isPrimary: Boolean(img.isPrimary),
          order: typeof img.order === 'number' ? img.order : 0,
          ...(img.enhancedFromImageId ? { enhancedFromImageId: img.enhancedFromImageId } : {}),
          ...(img.studioPreset ? { studioPreset: img.studioPreset } : {}),
          createdAt: img.createdAt || now,
        }))
      );

      decodedAttachments = await Promise.all(
        noteAttachments.map(async (att) => ({
          id: att.id,
          noteId: att.noteId,
          fileName: att.fileName || 'attachment',
          mimeType: att.mimeType || 'application/octet-stream',
          size: typeof att.size === 'number' ? att.size : 0,
          blob: await dataUrlToBlob(att.dataUrl, att.mimeType),
          createdAt: att.createdAt || now,
        }))
      );

      decodedGpAttachments = await Promise.all(
        gpAttachments.map(async (att) => ({
          id: att.id,
          topicId: att.topicId,
          kind: att.kind || 'image',
          fileName: att.fileName || 'attachment',
          mimeType: att.mimeType || 'application/octet-stream',
          size: typeof att.size === 'number' ? att.size : 0,
          caption: (att.caption || '').trim(),
          order: typeof att.order === 'number' ? att.order : 0,
          blob: await dataUrlToBlob(att.dataUrl, att.mimeType),
          createdAt: att.createdAt || now,
          updatedAt: att.updatedAt || att.createdAt || now,
        }))
      );

      if (Array.isArray(richImages) && richImages.length > 0) {
        decodedRichOriginals = await Promise.all(
          richImages
            .filter((r) => r && typeof r.id === 'string' && typeof r.dataUrl === 'string')
            .map(async (r) => {
              const blob = await dataUrlToBlob(r.dataUrl, r.mimeType || 'image/png');
              const mime: SupportedRichImageMime =
                r.mimeType === 'image/png' || r.mimeType === 'image/webp'
                  ? r.mimeType
                  : 'image/jpeg';
              return {
                id: r.id,
                blob,
                mimeType: mime,
                width: Number(r.width) || 0,
                height: Number(r.height) || 0,
                sizeBytes: blob.size || Number(r.sizeBytes) || 0,
                ...(r.fileName ? { fileName: r.fileName } : {}),
                ...(currentUid ? { ownerUid: currentUid } : {}),
                createdAt: Number(r.createdAt) || Date.now(),
              };
            })
        );
      }
    } catch (decodeErr) {
      const detail = decodeErr instanceof Error && decodeErr.message ? ` (${decodeErr.message})` : '';
      throw new Error(
        `فشل فك تشفير بعض الصور أو المرفقات داخل ملف النسخة الاحتياطية${detail}. لم يتم تعديل أو حذف أي بيانات حالية على جهازك.`
      );
    }

    const decodedSourceImages: AntidoteSourceImageRecord[] = [];
    let failedAntidoteImageDecodes = 0;
    if (shouldRestoreAntidotes) {
      for (const sImg of rawBackupAntidoteImages) {
        if (!sImg || typeof sImg.id !== 'string' || typeof sImg.dataUrl !== 'string') {
          failedAntidoteImageDecodes += 1;
          continue;
        }
        try {
          const blob = await dataUrlToBlob(sImg.dataUrl, sImg.mimeType || 'image/jpeg');
          decodedSourceImages.push({
            id: sImg.id,
            blob,
            mimeType: sImg.mimeType || blob.type || 'image/jpeg',
            fileName: sImg.fileName || 'antidote-source.jpg',
            createdAt: sImg.createdAt || now,
          });
        } catch {
          failedAntidoteImageDecodes += 1;
        }
      }
    }

    // Step 2: Capture a complete pre-restore snapshot for atomic rollback on any failure.
    const [
      snapCategories,
      snapDrugs,
      snapBarcodes,
      snapIngredients,
      snapImages,
      snapAlternatives,
      snapFavorites,
      snapMarketAvailability,
      snapNotes,
      snapAttachments,
      snapInteractions,
      snapBatches,
      snapTranslations,
      snapPublicTranslations,
      snapReferences,
      snapRules,
      snapHistory,
      snapRecentlyViewed,
      snapEmergencySales,
      snapEmergencySaleItems,
      snapEmergencySaleAudits,
      snapEmergencyCatalogItems,
      snapGpSections,
      snapGpTopics,
      snapGpAttachments,
      snapGpSeededMeta,
      snapRichOriginals,
      snapAbbreviations,
      snapAntidotesPayload,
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
      db.getAll('publicDrugTranslations'),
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
      getSyncMeta<boolean>('gp_seeded_v1').catch(() => null),
      mode === 'replace' || decodedRichOriginals.length > 0
        ? listAllRichImageOriginals()
        : Promise.resolve([] as RichImageOriginalRecord[]),
      hasAbbreviationsArray
        ? exportAllMedicalAbbreviationsForBackup()
        : Promise.resolve([] as MedicalAbbreviationRecord[]),
      shouldRestoreAntidotes
        ? exportAllAntidotesForBackup()
        : Promise.resolve({
            antidotes: [] as AntidoteRecord[],
            sourceImages: [] as AntidoteSourceImageRecord[],
          }),
    ]);

    // Working base arrays: empty in replace mode, pre-restore snapshot in merge mode.
    const curCategories = mode === 'replace' ? [] : snapCategories;
    const curDrugs = mode === 'replace' ? [] : snapDrugs;
    const curBarcodes = mode === 'replace' ? [] : snapBarcodes;
    const curIngredients = mode === 'replace' ? [] : snapIngredients;
    const curImages = mode === 'replace' ? [] : snapImages;
    const curAlternatives = mode === 'replace' ? [] : snapAlternatives;
    const curFavorites = mode === 'replace' ? [] : snapFavorites;
    const curMarketAvailability = mode === 'replace' ? [] : snapMarketAvailability;
    const curNotes = mode === 'replace' ? [] : snapNotes;
    const curAttachments = mode === 'replace' ? [] : snapAttachments;
    const curInteractions = mode === 'replace' ? [] : snapInteractions;
    const curBatches = mode === 'replace' ? [] : snapBatches;
    const curTranslations = mode === 'replace' ? [] : snapTranslations;
    const curReferences = mode === 'replace' ? [] : snapReferences;
    const curRules = mode === 'replace' ? [] : snapRules;
    const curHistory = mode === 'replace' ? [] : snapHistory;
    const curRecentlyViewed = mode === 'replace' ? [] : snapRecentlyViewed;
    const curEmergencySales = mode === 'replace' ? [] : snapEmergencySales;
    const curEmergencySaleItems = mode === 'replace' ? [] : snapEmergencySaleItems;
    const curEmergencySaleAudits = mode === 'replace' ? [] : snapEmergencySaleAudits;
    const curEmergencyCatalogItems = mode === 'replace' ? [] : snapEmergencyCatalogItems;
    const curGpSections = mode === 'replace' ? [] : snapGpSections;
    const curGpTopics = mode === 'replace' ? [] : snapGpTopics;
    const curGpAttachments = mode === 'replace' ? [] : snapGpAttachments;

    const syncAdditions: Array<{
      entityType: SyncEntityType;
      entityId: string;
      action: SyncQueueAction;
      updatedAt: string;
      baseUpdatedAt?: string | null;
    }> = [];
    const pendingConflictLogs: Array<Parameters<typeof logDrugIntakeConflict>[0]> = [];

    // 1. Deduplicate & remap Categories (parents first)
    const workingCategories: Category[] = [...curCategories];
    const catIdSet = new Set(curCategories.map((c) => c.id));
    const catIdMap = new Map<string, string>();
    const linkGroupIdMap = new Map<string, string>();
    const existingLinkGroupIds = new Set(
      curCategories
        .map((c) => (typeof c.linkGroupId === 'string' ? c.linkGroupId.trim() : ''))
        .filter(Boolean)
    );
    const catsToPut: Category[] = [];
    let skippedCategories = 0;

    // Pre-seed linkGroupIdMap for backup categories that match an existing local category with a linkGroupId
    for (const cat of categories) {
      const rawGroup = typeof cat.linkGroupId === 'string' ? cat.linkGroupId.trim() : '';
      if (!rawGroup) continue;
      if (catIdSet.has(cat.id)) {
        const existing = curCategories.find((c) => c.id === cat.id);
        const existingGroup =
          typeof existing?.linkGroupId === 'string' ? existing.linkGroupId.trim() : '';
        if (existingGroup) {
          linkGroupIdMap.set(rawGroup, existingGroup);
        }
      }
    }

    const resolveMergedLinkGroupId = (raw?: string): string | undefined => {
      const trimmed = typeof raw === 'string' ? raw.trim() : '';
      if (!trimmed) return undefined;
      const mapped = linkGroupIdMap.get(trimmed);
      if (mapped) return mapped;
      // Avoid colliding with unrelated local link groups in this account
      const safeId = existingLinkGroupIds.has(trimmed) ? `clnk-${generateId()}` : trimmed;
      linkGroupIdMap.set(trimmed, safeId);
      existingLinkGroupIds.add(safeId);
      return safeId;
    };

    for (const cat of orderCategoriesTopDown(categories)) {
      const mappedParentId = cat.parentId ? (catIdMap.get(cat.parentId) ?? cat.parentId) : null;
      if (catIdSet.has(cat.id)) {
        catIdMap.set(cat.id, cat.id);
        skippedCategories++;
        continue;
      }
      const dupCat = findCategoryByNormalizedName(
        workingCategories,
        mappedParentId,
        cat.nameAr,
        cat.nameEn
      );
      if (dupCat) {
        catIdMap.set(cat.id, dupCat.id);
        const rawGroup = typeof cat.linkGroupId === 'string' ? cat.linkGroupId.trim() : '';
        const dupGroup = typeof dupCat.linkGroupId === 'string' ? dupCat.linkGroupId.trim() : '';
        if (rawGroup && dupGroup && !linkGroupIdMap.has(rawGroup)) {
          linkGroupIdMap.set(rawGroup, dupGroup);
        }
        skippedCategories++;
        continue;
      }
      const mappedLinkGroupId = resolveMergedLinkGroupId(cat.linkGroupId);
      const { linkGroupId: _origLinkGroupId, ...restCat } = cat;
      const cleanCat: Category = {
        ...restCat,
        nameAr: capitalizeFirstLetter(cat.nameAr || ''),
        nameEn: capitalizeFirstLetter(cat.nameEn || ''),
        parentId: mappedParentId,
        ...(mappedLinkGroupId ? { linkGroupId: mappedLinkGroupId } : {}),
      };
      workingCategories.push(cleanCat);
      catIdSet.add(cleanCat.id);
      catIdMap.set(cat.id, cleanCat.id);
      catsToPut.push(cleanCat);
      syncAdditions.push({
        entityType: 'categories',
        entityId: cleanCat.id,
        action: 'upsert',
        updatedAt: cleanCat.updatedAt || now,
        baseUpdatedAt: null,
      });
    }

    // 2. Deduplicate & remap Drugs
    const extrasMap = new Map<string, { ingredients: ActiveIngredient[]; barcodes: DrugBarcode[] }>();
    const ensureExtra = (id: string) => {
      let e = extrasMap.get(id);
      if (!e) {
        e = { ingredients: [], barcodes: [] };
        extrasMap.set(id, e);
      }
      return e;
    };
    for (const ing of [...curIngredients, ...activeIngredients]) {
      ensureExtra(ing.drugId).ingredients.push(ing);
    }
    for (const bc of [...curBarcodes, ...drugBarcodes]) {
      ensureExtra(bc.drugId).barcodes.push(bc);
    }

    const workingDrugs: Drug[] = [...curDrugs];
    const drugIdMap = new Map<string, string>();
    const drugsToPut: Drug[] = [];
    let skippedDrugs = 0;

    for (const d of drugs) {
      const mappedCategoryId = d.categoryId ? (catIdMap.get(d.categoryId) ?? d.categoryId) : null;
      const mappedLinkedIds = Array.isArray(d.linkedCategoryIds)
        ? Array.from(
            new Set(
              d.linkedCategoryIds
                .map((cid) =>
                  typeof cid === 'string' ? (catIdMap.get(cid.trim()) ?? cid.trim()) : ''
                )
                .filter((cid) => cid && cid !== mappedCategoryId)
            )
          )
        : undefined;
      const candidateDrug: Drug = {
        ...d,
        brandName: capitalizeFirstLetter(d.brandName || ''),
        genericName: capitalizeFirstLetter(d.genericName || ''),
        categoryId: mappedCategoryId,
        ...(mappedLinkedIds && mappedLinkedIds.length > 0
          ? { linkedCategoryIds: mappedLinkedIds }
          : {}),
      };
      if (!mappedLinkedIds || mappedLinkedIds.length === 0) {
        delete candidateDrug.linkedCategoryIds;
      }
      const dupInfo = isDuplicateDrugForRestore(
        candidateDrug,
        workingDrugs,
        extrasMap.get(d.id),
        extrasMap
      );
      if (dupInfo) {
        drugIdMap.set(d.id, dupInfo.matched.id);
        skippedDrugs++;
        if (mode === 'merge') {
          pendingConflictLogs.push({
            source: 'backup_restore',
            conflictStatus: 'confirmed_duplicate',
            relation: dupInfo.relation,
            relationLabelAr: dupInfo.relationLabelAr,
            auditStatus: 'blocked',
            matchScore: dupInfo.score,
            reasonAr: dupInfo.reasonAr,
            candidate: {
              brandName: candidateDrug.brandName,
              genericName: candidateDrug.genericName,
              strength: candidateDrug.strength,
              dosageForm: candidateDrug.dosageForm,
              administration: candidateDrug.administration,
              barcode: candidateDrug.barcode,
            },
            matchedDrug: dupInfo.matched,
            differencesAr: [],
            similaritiesAr: [],
            resolutionNote: 'تم تجاوز الدواء المكرر تلقائياً أثناء دمج النسخة الاحتياطية.',
          });
        }
        continue;
      }
      workingDrugs.push(candidateDrug);
      drugIdMap.set(d.id, candidateDrug.id);
      drugsToPut.push(candidateDrug);
      syncAdditions.push({
        entityType: 'drugs',
        entityId: candidateDrug.id,
        action: 'upsert',
        updatedAt: candidateDrug.updatedAt || now,
        baseUpdatedAt: null,
      });
    }

    let restoredOther = 0;
    let skippedOther = 0;

    // 2b. Deduplicate & remap Drug Barcodes (and guard against cross-drug collisions)
    const barcodeIds = new Set(curBarcodes.map((b) => b.id));
    const barcodeSigSet = new Set(curBarcodes.map((b) => `${b.drugId}|${b.code.trim()}`));
    const allBoundBarcodes: Array<{ drugId: string; code: string }> = [
      ...curBarcodes.map((b) => ({ drugId: b.drugId, code: b.code.trim() })),
      ...curDrugs
        .filter((d) => d.barcode?.trim())
        .map((d) => ({ drugId: d.id, code: d.barcode.trim() })),
    ];
    const drugsWithPrimaryBc = new Set(curBarcodes.filter((b) => b.isPrimary).map((b) => b.drugId));
    const barcodesToPut: DrugBarcode[] = [];
    for (const bc of drugBarcodes) {
      const mappedDrugId = drugIdMap.get(bc.drugId) ?? bc.drugId;
      const cleanCode = (bc.code || '').trim();
      if (!cleanCode) continue;
      const sig = `${mappedDrugId}|${cleanCode}`;
      const ownedByOtherDrug = allBoundBarcodes.some(
        (b) => b.drugId !== mappedDrugId && b.code && barcodesMatch(b.code, cleanCode)
      );
      if (barcodeIds.has(bc.id) || barcodeSigSet.has(sig) || ownedByOtherDrug) {
        skippedOther++;
        continue;
      }
      barcodeIds.add(bc.id);
      barcodeSigSet.add(sig);
      allBoundBarcodes.push({ drugId: mappedDrugId, code: cleanCode });
      const shouldBePrimary = Boolean(bc.isPrimary) && !drugsWithPrimaryBc.has(mappedDrugId);
      if (shouldBePrimary) drugsWithPrimaryBc.add(mappedDrugId);
      const cleanBc: DrugBarcode = {
        ...bc,
        drugId: mappedDrugId,
        code: cleanCode,
        isPrimary: shouldBePrimary,
        updatedAt: bc.updatedAt || now,
        createdAt: bc.createdAt || now,
      };
      barcodesToPut.push(cleanBc);
      restoredOther++;
      syncAdditions.push({
        entityType: 'drugBarcodes',
        entityId: cleanBc.id,
        action: 'upsert',
        updatedAt: cleanBc.updatedAt,
        baseUpdatedAt: null,
      });
    }

    // 3. Deduplicate Active Ingredients
    const ingIds = new Set(curIngredients.map((i) => i.id));
    const ingSigSet = new Set(
      curIngredients.map(
        (i) => `${i.drugId}|${normalizeComparableText(i.name)}|${normalizeStrengthToken(i.strength)}`
      )
    );
    const ingsToPut: ActiveIngredient[] = [];
    for (const ing of activeIngredients) {
      const mappedDrugId = drugIdMap.get(ing.drugId) ?? ing.drugId;
      const sig = `${mappedDrugId}|${normalizeComparableText(ing.name)}|${normalizeStrengthToken(ing.strength)}`;
      if (ingIds.has(ing.id) || ingSigSet.has(sig)) {
        skippedOther++;
        continue;
      }
      ingIds.add(ing.id);
      ingSigSet.add(sig);
      const cleanIng: ActiveIngredient = {
        ...ing,
        name: capitalizeFirstLetter(ing.name || ''),
        drugId: mappedDrugId,
      };
      ingsToPut.push(cleanIng);
      restoredOther++;
      syncAdditions.push({
        entityType: 'activeIngredients',
        entityId: cleanIng.id,
        action: 'upsert',
        updatedAt: now,
        baseUpdatedAt: null,
      });
    }

    // 4. Deduplicate Drug Images
    const imgIds = new Set(curImages.map((im) => im.id));
    const imgSigSet = new Set(
      curImages.map(
        (im) => `${im.drugId}|${im.blob.size}|${im.category}|${normalizeComparableText(im.caption)}`
      )
    );
    const drugsWithPrimaryImg = new Set(
      curImages.filter((im) => im.isPrimary).map((im) => im.drugId)
    );
    const imgsToPut: DrugImage[] = [];
    let skippedImages = 0;
    for (const img of decodedImages) {
      const mappedDrugId = drugIdMap.get(img.drugId) ?? img.drugId;
      const sig = `${mappedDrugId}|${img.blob.size}|${img.category}|${normalizeComparableText(img.caption)}`;
      if (imgIds.has(img.id) || imgSigSet.has(sig)) {
        skippedImages++;
        continue;
      }
      imgIds.add(img.id);
      imgSigSet.add(sig);
      const shouldBePrimary = img.isPrimary && !drugsWithPrimaryImg.has(mappedDrugId);
      if (shouldBePrimary) drugsWithPrimaryImg.add(mappedDrugId);
      const cleanImg: DrugImage = {
        ...img,
        drugId: mappedDrugId,
        isPrimary: shouldBePrimary,
      };
      imgsToPut.push(cleanImg);
      syncAdditions.push({
        entityType: 'drugImages',
        entityId: cleanImg.id,
        action: 'upsert',
        updatedAt: cleanImg.createdAt || now,
        baseUpdatedAt: null,
      });
    }

    // 5. Deduplicate Alternatives
    const altIds = new Set(curAlternatives.map((a) => a.id));
    const altPairs = new Set(curAlternatives.map((a) => `${a.drugId}->${a.alternativeDrugId}`));
    const altsToPut: AlternativeLink[] = [];
    for (const alt of alternatives) {
      const mappedDrugId = drugIdMap.get(alt.drugId) ?? alt.drugId;
      const mappedAltId = drugIdMap.get(alt.alternativeDrugId) ?? alt.alternativeDrugId;
      const pairKey = `${mappedDrugId}->${mappedAltId}`;
      if (mappedDrugId === mappedAltId || altIds.has(alt.id) || altPairs.has(pairKey)) {
        skippedOther++;
        continue;
      }
      altIds.add(alt.id);
      altPairs.add(pairKey);
      const cleanAlt: AlternativeLink = {
        ...alt,
        drugId: mappedDrugId,
        alternativeDrugId: mappedAltId,
      };
      altsToPut.push(cleanAlt);
      restoredOther++;
      syncAdditions.push({
        entityType: 'alternatives',
        entityId: cleanAlt.id,
        action: 'upsert',
        updatedAt: cleanAlt.createdAt || now,
        baseUpdatedAt: null,
      });
    }

    // 6. Deduplicate Favorites
    const favDrugIds = new Set(curFavorites.map((f) => f.drugId));
    const favsToPut: FavoriteRecord[] = [];
    for (const fav of favorites) {
      const mappedDrugId = drugIdMap.get(fav.drugId) ?? fav.drugId;
      if (favDrugIds.has(mappedDrugId)) {
        skippedOther++;
        continue;
      }
      favDrugIds.add(mappedDrugId);
      const cleanFav: FavoriteRecord = { ...fav, drugId: mappedDrugId };
      favsToPut.push(cleanFav);
      restoredOther++;
      syncAdditions.push({
        entityType: 'favorites',
        entityId: cleanFav.drugId,
        action: 'upsert',
        updatedAt: cleanFav.createdAt || now,
        baseUpdatedAt: null,
      });
    }

    // 6b. Deduplicate Market Availability markers
    const marketAvailDrugIds = new Set(curMarketAvailability.map((m) => m.drugId));
    const marketAvailToPut: MarketAvailabilityRecord[] = [];
    for (const item of marketAvailability) {
      const mappedDrugId = drugIdMap.get(item.drugId) ?? item.drugId;
      if (marketAvailDrugIds.has(mappedDrugId)) {
        skippedOther++;
        continue;
      }
      marketAvailDrugIds.add(mappedDrugId);
      const cleanMarketAvail: MarketAvailabilityRecord = { ...item, drugId: mappedDrugId };
      marketAvailToPut.push(cleanMarketAvail);
      restoredOther++;
      syncAdditions.push({
        entityType: 'marketAvailability',
        entityId: cleanMarketAvail.drugId,
        action: 'upsert',
        updatedAt: cleanMarketAvail.createdAt || now,
        baseUpdatedAt: null,
      });
    }

    // 6c. Deduplicate Drug Field Translations
    const translationIds = new Set(curTranslations.map((t) => t.id));
    const translationsToPut: DrugFieldTranslation[] = [];
    for (const item of drugTranslations) {
      const mappedDrugId = drugIdMap.get(item.drugId) ?? item.drugId;
      const targetId = makeDrugTranslationId(mappedDrugId, item.fieldKey);
      if (translationIds.has(targetId)) {
        skippedOther++;
        continue;
      }
      translationIds.add(targetId);
      const cleanTrans: DrugFieldTranslation = {
        ...item,
        id: targetId,
        drugId: mappedDrugId,
        mode:
          item.mode === 'free_ai' ||
          item.mode === 'chatgpt_manual' ||
          item.mode === 'chatgpt' ||
          item.mode === 'offline_lexicon'
            ? item.mode
            : 'offline_lexicon',
        previousVersions: Array.isArray(item.previousVersions)
          ? item.previousVersions.slice(0, 10)
          : [],
        createdAt: item.createdAt || now,
        updatedAt: item.updatedAt || now,
      };
      translationsToPut.push(cleanTrans);
      restoredOther++;
      syncAdditions.push({
        entityType: 'drugTranslations',
        entityId: cleanTrans.id,
        action: 'upsert',
        updatedAt: cleanTrans.updatedAt || now,
        baseUpdatedAt: null,
      });
    }

    // 7. Deduplicate Notes & remap Note IDs for attachments
    const noteIds = new Set(curNotes.map((n) => n.id));
    const noteSigMap = new Map<string, string>(
      curNotes.map((n) => [
        `${n.drugId || ''}|${n.category}|${normalizeComparableText(n.title)}|${normalizeComparableText(n.content)}`,
        n.id,
      ])
    );
    const noteIdMap = new Map<string, string>();
    const notesToPut: PharmacistNote[] = [];
    let skippedNotes = 0;

    for (const note of notes) {
      const mappedDrugId = note.drugId ? (drugIdMap.get(note.drugId) ?? note.drugId) : null;
      const sig = `${mappedDrugId || ''}|${note.category}|${normalizeComparableText(note.title)}|${normalizeComparableText(note.content)}`;
      if (noteIds.has(note.id)) {
        noteIdMap.set(note.id, note.id);
        skippedNotes++;
        continue;
      }
      const existingSigId = noteSigMap.get(sig);
      if (existingSigId) {
        noteIdMap.set(note.id, existingSigId);
        skippedNotes++;
        continue;
      }
      noteIds.add(note.id);
      noteSigMap.set(sig, note.id);
      noteIdMap.set(note.id, note.id);
      const cleanNote: PharmacistNote = { ...note, drugId: mappedDrugId };
      notesToPut.push(cleanNote);
      syncAdditions.push({
        entityType: 'notes',
        entityId: cleanNote.id,
        action: 'upsert',
        updatedAt: cleanNote.updatedAt || now,
        baseUpdatedAt: null,
      });
    }

    // 8. Deduplicate Note Attachments
    const attIds = new Set(curAttachments.map((a) => a.id));
    const attSigSet = new Set(
      curAttachments.map((a) => `${a.noteId}|${normalizeComparableText(a.fileName)}|${a.size}`)
    );
    const attsToPut: NoteAttachment[] = [];
    for (const att of decodedAttachments) {
      const mappedNoteId = noteIdMap.get(att.noteId) ?? att.noteId;
      const sig = `${mappedNoteId}|${normalizeComparableText(att.fileName)}|${att.size}`;
      if (attIds.has(att.id) || attSigSet.has(sig)) {
        skippedOther++;
        continue;
      }
      attIds.add(att.id);
      attSigSet.add(sig);
      const cleanAtt: NoteAttachment = { ...att, noteId: mappedNoteId };
      attsToPut.push(cleanAtt);
      restoredOther++;
      syncAdditions.push({
        entityType: 'noteAttachments',
        entityId: cleanAtt.id,
        action: 'upsert',
        updatedAt: cleanAtt.createdAt || now,
        baseUpdatedAt: null,
      });
    }

    // 9. Deduplicate Drug Interactions
    const intIds = new Set(curInteractions.map((it) => it.id));
    const intSigSet = new Set(
      curInteractions.map(
        (it) => `${it.drugId}|${normalizeComparableText(it.interactingSubstance)}|${it.severity}`
      )
    );
    const intsToPut: DrugInteraction[] = [];
    for (const inter of drugInteractions) {
      const mappedDrugId = drugIdMap.get(inter.drugId) ?? inter.drugId;
      const sig = `${mappedDrugId}|${normalizeComparableText(inter.interactingSubstance)}|${inter.severity}`;
      if (intIds.has(inter.id) || intSigSet.has(sig)) {
        skippedOther++;
        continue;
      }
      intIds.add(inter.id);
      intSigSet.add(sig);
      const cleanInt: DrugInteraction = { ...inter, drugId: mappedDrugId };
      intsToPut.push(cleanInt);
      restoredOther++;
      syncAdditions.push({
        entityType: 'drugInteractions',
        entityId: cleanInt.id,
        action: 'upsert',
        updatedAt: now,
        baseUpdatedAt: null,
      });
    }

    // 10. Deduplicate Drug Batches
    const batchIds = new Set(curBatches.map((b) => b.id));
    const batchSigSet = new Set(
      curBatches.map((b) => `${b.drugId}|${normalizeComparableText(b.batchNumber)}|${b.expiryDate}`)
    );
    const batchesToPut: DrugBatch[] = [];
    for (const batch of drugBatches) {
      const mappedDrugId = batch.drugId ? (drugIdMap.get(batch.drugId) ?? batch.drugId) : null;
      const sig = `${mappedDrugId || ''}|${normalizeComparableText(batch.batchNumber)}|${batch.expiryDate}`;
      if (batchIds.has(batch.id) || batchSigSet.has(sig)) {
        skippedOther++;
        continue;
      }
      batchIds.add(batch.id);
      batchSigSet.add(sig);
      const cleanBatch: DrugBatch = { ...batch, drugId: mappedDrugId };
      batchesToPut.push(cleanBatch);
      restoredOther++;
      syncAdditions.push({
        entityType: 'drugBatches',
        entityId: cleanBatch.id,
        action: 'upsert',
        updatedAt: cleanBatch.updatedAt || now,
        baseUpdatedAt: null,
      });
    }

    // 11. Deduplicate Medical References
    const refIds = new Set(curReferences.map((r) => r.id));
    const refSigSet = new Set(
      curReferences.map(
        (r) =>
          `${r.drugId || ''}|${normalizeComparableText(r.sourceName)}|${normalizeComparableText(r.publicationTitle)}|${normalizeComparableText(r.url)}`
      )
    );
    const refsToPut: MedicalReference[] = [];
    for (const ref of medicalReferences) {
      const mappedDrugId = ref.drugId ? (drugIdMap.get(ref.drugId) ?? ref.drugId) : null;
      const sig = `${mappedDrugId || ''}|${normalizeComparableText(ref.sourceName)}|${normalizeComparableText(ref.publicationTitle)}|${normalizeComparableText(ref.url)}`;
      if (refIds.has(ref.id) || refSigSet.has(sig)) {
        skippedOther++;
        continue;
      }
      refIds.add(ref.id);
      refSigSet.add(sig);
      const cleanRef: MedicalReference = { ...ref, drugId: mappedDrugId };
      refsToPut.push(cleanRef);
      restoredOther++;
      syncAdditions.push({
        entityType: 'medicalReferences',
        entityId: cleanRef.id,
        action: 'upsert',
        updatedAt: cleanRef.updatedAt || now,
        baseUpdatedAt: null,
      });
    }

    // 12. Deduplicate Interaction Rules (symmetric A×B)
    const ruleIds = new Set(curRules.map((r) => r.id));
    const rulePairSet = new Set(
      curRules.map((r) => {
        const a = normalizeComparableText(r.substanceA);
        const b = normalizeComparableText(r.substanceB);
        return a <= b ? `${a}::${b}` : `${b}::${a}`;
      })
    );
    const rulesToPut: InteractionRule[] = [];
    for (const rule of interactionRules) {
      const a = normalizeComparableText(rule.substanceA);
      const b = normalizeComparableText(rule.substanceB);
      const pairKey = a <= b ? `${a}::${b}` : `${b}::${a}`;
      if (ruleIds.has(rule.id) || rulePairSet.has(pairKey)) {
        skippedOther++;
        continue;
      }
      ruleIds.add(rule.id);
      rulePairSet.add(pairKey);
      rulesToPut.push(rule);
      restoredOther++;
      syncAdditions.push({
        entityType: 'interactionRules',
        entityId: rule.id,
        action: 'upsert',
        updatedAt: rule.updatedAt || now,
        baseUpdatedAt: null,
      });
    }

    // 13. Deduplicate Change History & Recently Viewed
    const histIds = new Set(curHistory.map((h) => h.id));
    const histToPut: ChangeHistoryEntry[] = [];
    for (const h of changeHistory) {
      if (histIds.has(h.id)) continue;
      histIds.add(h.id);
      histToPut.push(h);
    }

    const recentIds = new Set(curRecentlyViewed.map((r) => r.drugId));
    const recentToPut: RecentlyViewedRecord[] = [];
    for (const rec of recentlyViewed) {
      const mappedDrugId = drugIdMap.get(rec.drugId) ?? rec.drugId;
      if (recentIds.has(mappedDrugId)) continue;
      recentIds.add(mappedDrugId);
      const cleanRec: RecentlyViewedRecord = { ...rec, drugId: mappedDrugId };
      recentToPut.push(cleanRec);
      syncAdditions.push({
        entityType: 'recentlyViewed',
        entityId: cleanRec.drugId,
        action: 'upsert',
        updatedAt: cleanRec.viewedAt || now,
        baseUpdatedAt: null,
      });
    }

    // 14. Deduplicate Emergency Sales, Items & Audits
    const emSaleIds = new Set(curEmergencySales.map((s) => s.id));
    const emSalesToPut: EmergencySale[] = [];
    for (const s of emergencySales) {
      if (emSaleIds.has(s.id)) {
        skippedOther++;
        continue;
      }
      emSaleIds.add(s.id);
      emSalesToPut.push(s);
      restoredOther++;
      if (s.status !== 'deleted') {
        syncAdditions.push({
          entityType: 'emergencySales',
          entityId: s.id,
          action: 'upsert',
          updatedAt: s.updatedAt || now,
          baseUpdatedAt: null,
        });
      }
    }

    const emItemIds = new Set(curEmergencySaleItems.map((i) => i.id));
    const emItemsToPut: EmergencySaleItem[] = [];
    for (const item of emergencySaleItems) {
      if (emItemIds.has(item.id)) {
        skippedOther++;
        continue;
      }
      emItemIds.add(item.id);
      const mappedDrugId = item.drugId ? (drugIdMap.get(item.drugId) ?? item.drugId) : null;
      const cleanItem: EmergencySaleItem = { ...item, drugId: mappedDrugId };
      emItemsToPut.push(cleanItem);
      restoredOther++;
      if (!cleanItem.deleted) {
        syncAdditions.push({
          entityType: 'emergencySaleItems',
          entityId: cleanItem.id,
          action: 'upsert',
          updatedAt: cleanItem.updatedAt || now,
          baseUpdatedAt: null,
        });
      }
    }

    const emAuditIds = new Set(curEmergencySaleAudits.map((a) => a.id));
    const emAuditsToPut: EmergencySaleAuditEntry[] = [];
    for (const a of emergencySaleAudits) {
      if (emAuditIds.has(a.id)) continue;
      emAuditIds.add(a.id);
      emAuditsToPut.push(a);
      syncAdditions.push({
        entityType: 'emergencySaleAudits',
        entityId: a.id,
        action: 'upsert',
        updatedAt: a.timestamp || now,
        baseUpdatedAt: null,
      });
    }

    const emCatalogIds = new Set(curEmergencyCatalogItems.map((c) => c.id));
    const emCatalogBarcodes = new Set(curEmergencyCatalogItems.map((c) => c.barcode.trim()));
    const emCatalogToPut: EmergencyCatalogItem[] = [];
    for (const catItem of emergencyCatalogItems) {
      const cleanCode = (catItem.barcode || '').trim();
      if (!cleanCode) continue;
      if (emCatalogIds.has(catItem.id) || emCatalogBarcodes.has(cleanCode)) {
        skippedOther++;
        continue;
      }
      emCatalogIds.add(catItem.id);
      emCatalogBarcodes.add(cleanCode);
      emCatalogToPut.push({ ...catItem, barcode: cleanCode });
      restoredOther++;
      if (!catItem.deleted) {
        syncAdditions.push({
          entityType: 'emergencyCatalogItems',
          entityId: catItem.id,
          action: 'upsert',
          updatedAt: catItem.updatedAt || now,
          baseUpdatedAt: null,
        });
      }
    }

    // 15. Deduplicate General Pharmacology Encyclopedia (Sections, Topics, Attachments)
    const gpSectionIds = new Set(curGpSections.map((s) => s.id));
    const gpSectionTitleMap = new Map<string, string>(
      curGpSections.map((s) => [normalizeComparableText(s.titleAr), s.id])
    );
    const gpSectionIdMap = new Map<string, string>();
    const gpSectionsToPut: GpSection[] = [];
    for (const sec of gpSections) {
      if (gpSectionIds.has(sec.id)) {
        gpSectionIdMap.set(sec.id, sec.id);
        skippedOther++;
        continue;
      }
      const existingByTitle = gpSectionTitleMap.get(normalizeComparableText(sec.titleAr));
      if (existingByTitle) {
        gpSectionIdMap.set(sec.id, existingByTitle);
        skippedOther++;
        continue;
      }
      gpSectionIds.add(sec.id);
      gpSectionTitleMap.set(normalizeComparableText(sec.titleAr), sec.id);
      gpSectionIdMap.set(sec.id, sec.id);
      gpSectionsToPut.push(sec);
      restoredOther++;
      syncAdditions.push({
        entityType: 'gpSections',
        entityId: sec.id,
        action: 'upsert',
        updatedAt: sec.updatedAt || now,
        baseUpdatedAt: null,
      });
    }

    const gpTopicIds = new Set(curGpTopics.map((t) => t.id));
    const gpTopicSigMap = new Map<string, string>(
      curGpTopics.map((t) => [`${t.sectionId}|${normalizeComparableText(t.titleAr)}`, t.id])
    );
    const gpTopicIdMap = new Map<string, string>();
    const gpTopicsToPut: GpTopic[] = [];
    for (const topic of gpTopics) {
      const mappedSectionId = gpSectionIdMap.get(topic.sectionId) ?? topic.sectionId;
      const sig = `${mappedSectionId}|${normalizeComparableText(topic.titleAr)}`;
      if (gpTopicIds.has(topic.id)) {
        gpTopicIdMap.set(topic.id, topic.id);
        skippedOther++;
        continue;
      }
      const existingBySig = gpTopicSigMap.get(sig);
      if (existingBySig) {
        gpTopicIdMap.set(topic.id, existingBySig);
        skippedOther++;
        continue;
      }
      gpTopicIds.add(topic.id);
      gpTopicSigMap.set(sig, topic.id);
      gpTopicIdMap.set(topic.id, topic.id);
      const cleanTopic: GpTopic = { ...topic, sectionId: mappedSectionId };
      gpTopicsToPut.push(cleanTopic);
      restoredOther++;
      syncAdditions.push({
        entityType: 'gpTopics',
        entityId: cleanTopic.id,
        action: 'upsert',
        updatedAt: cleanTopic.updatedAt || now,
        baseUpdatedAt: null,
      });
    }

    const gpAttIds = new Set(curGpAttachments.map((a) => a.id));
    const gpAttSigSet = new Set(
      curGpAttachments.map((a) => `${a.topicId}|${normalizeComparableText(a.fileName)}|${a.size}`)
    );
    const gpAttsToPut: GpAttachment[] = [];
    for (const att of decodedGpAttachments) {
      const mappedTopicId = gpTopicIdMap.get(att.topicId) ?? att.topicId;
      const sig = `${mappedTopicId}|${normalizeComparableText(att.fileName)}|${att.size}`;
      if (gpAttIds.has(att.id) || gpAttSigSet.has(sig)) {
        skippedOther++;
        continue;
      }
      gpAttIds.add(att.id);
      gpAttSigSet.add(sig);
      const cleanAtt: GpAttachment = { ...att, topicId: mappedTopicId };
      gpAttsToPut.push(cleanAtt);
      restoredOther++;
      syncAdditions.push({
        entityType: 'gpAttachments',
        entityId: cleanAtt.id,
        action: 'upsert',
        updatedAt: cleanAtt.updatedAt || cleanAtt.createdAt || now,
        baseUpdatedAt: null,
      });
    }

    const putBatch = async <T>(
      storeName:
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
        | 'publicDrugTranslations'
        | 'medicalReferences'
        | 'interactionRules'
        | 'changeHistory'
        | 'recentlyViewed'
        | 'emergencySales'
        | 'emergencySaleItems'
        | 'emergencySaleAudits'
        | 'emergencyCatalogItems'
        | 'gpSections'
        | 'gpTopics'
        | 'gpAttachments',
      items: T[]
    ) => {
      if (items.length === 0) return;
      const tx = db.transaction(storeName, 'readwrite');
      for (const item of items) {
        await tx.store.put(item as never);
      }
      await tx.done;
    };

    const touchedStores = {
      main: false,
      gpSeededMeta: false,
      richImages: false,
      abbreviations: false,
      antidotes: false,
    };

    const rollbackAll = async () => {
      if (touchedStores.main) {
        try {
          await clearAllDatabase();
          await putBatch('categories', snapCategories);
          await putBatch('drugs', snapDrugs);
          await putBatch('drugBarcodes', snapBarcodes);
          await putBatch('activeIngredients', snapIngredients);
          await putBatch('drugImages', snapImages);
          await putBatch('alternatives', snapAlternatives);
          await putBatch('favorites', snapFavorites);
          await putBatch('marketAvailability', snapMarketAvailability);
          await putBatch('notes', snapNotes);
          await putBatch('noteAttachments', snapAttachments);
          await putBatch('drugInteractions', snapInteractions);
          await putBatch('drugBatches', snapBatches);
          await putBatch('drugTranslations', snapTranslations);
          await putBatch('publicDrugTranslations', snapPublicTranslations);
          await putBatch('medicalReferences', snapReferences);
          await putBatch('interactionRules', snapRules);
          await putBatch('changeHistory', snapHistory);
          await putBatch('recentlyViewed', snapRecentlyViewed);
          await putBatch('emergencySales', snapEmergencySales);
          await putBatch('emergencySaleItems', snapEmergencySaleItems);
          await putBatch('emergencySaleAudits', snapEmergencySaleAudits);
          await putBatch('emergencyCatalogItems', snapEmergencyCatalogItems);
          await putBatch('gpSections', snapGpSections);
          await putBatch('gpTopics', snapGpTopics);
          await putBatch('gpAttachments', snapGpAttachments);
        } catch {
          // Best-effort rollback continues to secondary stores
        }
      }
      if (touchedStores.gpSeededMeta) {
        try {
          await setSyncMeta('gp_seeded_v1', snapGpSeededMeta ?? false);
        } catch {
          // Best-effort
        }
      }
      if (touchedStores.richImages) {
        try {
          await clearRichImageVault();
          if (snapRichOriginals.length > 0) {
            await putRichImageOriginalsBatch(snapRichOriginals);
          }
        } catch {
          // Best-effort
        }
      }
      if (touchedStores.abbreviations) {
        try {
          await restoreMedicalAbbreviationsFromBackup(snapAbbreviations, 'replace');
        } catch {
          // Best-effort
        }
      }
      if (touchedStores.antidotes) {
        try {
          await restoreAntidotesFromBackup(
            snapAntidotesPayload.antidotes,
            snapAntidotesPayload.sourceImages,
            'replace'
          );
        } catch {
          // Best-effort
        }
      }
    };

    try {
      // Step 3: Commit writes inside rollback-protected block
      touchedStores.main = true;
      if (mode === 'replace') {
        await clearAllDatabase();
        touchedStores.richImages = true;
        await clearRichImageVault();
      }

      await putBatch('categories', catsToPut);
      await putBatch('drugs', drugsToPut);
      await putBatch('drugBarcodes', barcodesToPut);
      await putBatch('activeIngredients', ingsToPut);
      await putBatch('drugImages', imgsToPut);
      await putBatch('alternatives', altsToPut);
      await putBatch('favorites', favsToPut);
      await putBatch('marketAvailability', marketAvailToPut);
      await putBatch('notes', notesToPut);
      await putBatch('noteAttachments', attsToPut);
      await putBatch('drugInteractions', intsToPut);
      await putBatch('drugBatches', batchesToPut);
      await putBatch('drugTranslations', translationsToPut);
      await putBatch('medicalReferences', refsToPut);
      await putBatch('interactionRules', rulesToPut);
      await putBatch('changeHistory', histToPut);
      await putBatch('recentlyViewed', recentToPut);
      await putBatch('emergencySales', emSalesToPut);
      await putBatch('emergencySaleItems', emItemsToPut);
      await putBatch('emergencySaleAudits', emAuditsToPut);
      await putBatch('emergencyCatalogItems', emCatalogToPut);
      await putBatch('gpSections', gpSectionsToPut);
      await putBatch('gpTopics', gpTopicsToPut);
      await putBatch('gpAttachments', gpAttsToPut);

      if (gpSectionsToPut.length > 0 || gpTopicsToPut.length > 0) {
        touchedStores.gpSeededMeta = true;
        await setSyncMeta('gp_seeded_v1', true);
      }

      const restoreHistoryEntry: ChangeHistoryEntry = {
        id: generateId(),
        entityType: 'backup',
        entityId: 'restore',
        entityName: 'استعادة نسخة احتياطية',
        action: 'restore',
        summary:
          mode === 'replace'
            ? `تمت استعادة نسخة احتياطية كاملة دون تكرار (${drugsToPut.length} دواء، ${catsToPut.length} تصنيف، ${gpTopicsToPut.length} موضوع مقدمة)`
            : `تم دمج نسخة احتياطية دون تكرار: أُضيف ${drugsToPut.length} دواء و${catsToPut.length} تصنيف و${gpTopicsToPut.length} موضوع مقدمة، وتُخطي ${skippedDrugs} دواء مكرر`,
        timestamp: now,
      };
      await db.put('changeHistory', restoreHistoryEntry);
      syncAdditions.push({
        entityType: 'changeHistory',
        entityId: restoreHistoryEntry.id,
        action: 'upsert',
        updatedAt: now,
        baseUpdatedAt: null,
      });

      // Restore full-resolution original rich images without recompression
      let restoredRichImages = 0;
      if (decodedRichOriginals.length > 0) {
        touchedStores.richImages = true;
        restoredRichImages = await putRichImageOriginalsBatch(decodedRichOriginals);
      }

      // Verify restore completeness before finalizing secondary stores
      const [finalDrugCount, finalCatCount] = await Promise.all([
        db.count('drugs'),
        db.count('categories'),
      ]);
      const expectedMinDrugs =
        mode === 'replace' ? drugsToPut.length : snapDrugs.length + drugsToPut.length;
      const expectedMinCats =
        mode === 'replace' ? catsToPut.length : snapCategories.length + catsToPut.length;
      const verifiedComplete =
        finalDrugCount >= expectedMinDrugs &&
        finalCatCount >= expectedMinCats &&
        restoredRichImages >= decodedRichOriginals.length;

      if (!verifiedComplete) {
        throw new Error(
          'فشل التحقق من اكتمال استعادة النسخة الاحتياطية (تعارض في عدد السجلات أو الصور الأصلية).'
        );
      }

      // Restore independent medical abbreviations store (never silently swallow errors)
      let restoredAbbreviations = 0;
      let skippedAbbreviations = 0;
      if (hasAbbreviationsArray) {
        touchedStores.abbreviations = true;
        const abbrReport = await restoreMedicalAbbreviationsFromBackup(
          backup.data.medicalAbbreviations!,
          mode
        );
        restoredAbbreviations = abbrReport.restored;
        skippedAbbreviations = abbrReport.skipped;
      }

      // Restore independent antidotes store (records + original source images + drug ID remapping).
      let restoredAntidotes = 0;
      let skippedAntidotes = 0;
      let finalAntidotesCount = 0;
      let relinkedAntidotes = 0;
      let pendingAntidotes = 0;
      let restoredAntidoteSourceImages = 0;
      let missingAntidoteSourceImages = 0;
      let antidotesWarning: string | undefined;

      const expectedAntidotes = Math.max(
        rawBackupAntidotes.length,
        typeof backup.counts?.antidotes === 'number' ? backup.counts.antidotes : 0
      );
      const expectedAntidoteSourceImages = Math.max(
        rawBackupAntidoteImages.length,
        typeof backup.counts?.antidoteSourceImages === 'number'
          ? backup.counts.antidoteSourceImages
          : 0
      );

      if (shouldRestoreAntidotes) {
        touchedStores.antidotes = true;
        const existingAntidotesBefore =
          mode === 'merge' ? snapAntidotesPayload.antidotes.length : 0;
        const validDrugIds = new Set(workingDrugs.map((d) => d.id));
        const antidoteReport = await restoreAntidotesFromBackup(
          rawBackupAntidotes,
          decodedSourceImages,
          mode,
          { drugIdMap, validDrugIds }
        );
        restoredAntidotes = antidoteReport.restored;
        skippedAntidotes = antidoteReport.skipped;
        finalAntidotesCount = antidoteReport.finalCount;
        relinkedAntidotes = antidoteReport.relinkedDrugs;
        pendingAntidotes = antidoteReport.pendingUnlinked;
        restoredAntidoteSourceImages = antidoteReport.restoredSourceImages;
        missingAntidoteSourceImages =
          antidoteReport.missingSourceImages + failedAntidoteImageDecodes;

        const warnings: string[] = [];
        if (
          typeof backup.counts?.antidotes === 'number' &&
          backup.counts.antidotes !== rawBackupAntidotes.length
        ) {
          warnings.push(
            `تعارض داخل ملف النسخة: مسجل ${backup.counts.antidotes} ترياق لكن الملف يحتوي فعلياً على ${rawBackupAntidotes.length}.`
          );
        }
        const expectedMinAntidotes =
          mode === 'replace' ? restoredAntidotes : existingAntidotesBefore + restoredAntidotes;
        if (finalAntidotesCount < expectedMinAntidotes) {
          warnings.push(
            `تم التحقق من وجود ${finalAntidotesCount} ترياق بعد الاستعادة بينما المتوقع ${expectedMinAntidotes}.`
          );
        }
        if (missingAntidoteSourceImages > 0) {
          warnings.push(
            `تعذر استعادة ${missingAntidoteSourceImages} صورة مصدر مرتبطة بالترياقات.`
          );
        }
        if (
          typeof backup.counts?.antidoteSourceImages === 'number' &&
          backup.counts.antidoteSourceImages > rawBackupAntidoteImages.length
        ) {
          warnings.push(
            `صور مصادر الترياقات داخل الملف (${rawBackupAntidoteImages.length}) أقل من العدد المسجل (${backup.counts.antidoteSourceImages}).`
          );
        }
        if (pendingAntidotes > 0) {
          warnings.push(
            `تم حفظ ${pendingAntidotes} ترياق بحالة «قيد الربط» لأن الدواء المرتبط غير موجود بعد في هذا التطبيق.`
          );
        }
        if (warnings.length > 0) {
          antidotesWarning = warnings.join(' ');
        }
      } else if (typeof backup.counts?.antidotes === 'number' && backup.counts.antidotes > 0) {
        antidotesWarning = `تحذير: ملف النسخة يشير إلى وجود ${backup.counts.antidotes} ترياق لكن مصفوفة بيانات الترياقات مفقودة من الملف.`;
      }

      if (mode === 'replace') {
        await markBackupRestoredForSync();
      } else if (syncAdditions.length > 0) {
        await queueRestoredSyncEntries(syncAdditions);
      }

      // Log merge duplicate conflicts only after commit succeeded
      for (const entry of pendingConflictLogs) {
        await logDrugIntakeConflict(entry).catch(() => {});
      }

      return {
        mode,
        restoredCategories: catsToPut.length,
        skippedCategories,
        restoredDrugs: drugsToPut.length,
        skippedDrugs,
        restoredImages: imgsToPut.length,
        skippedImages,
        restoredRichImages,
        restoredNotes: notesToPut.length,
        skippedNotes,
        restoredOther,
        skippedOther,
        restoredAbbreviations,
        skippedAbbreviations,
        restoredAntidotes,
        skippedAntidotes,
        expectedAntidotes,
        finalAntidotesCount,
        relinkedAntidotes,
        pendingAntidotes,
        restoredAntidoteSourceImages,
        expectedAntidoteSourceImages,
        missingAntidoteSourceImages,
        ...(antidotesWarning ? { antidotesWarning } : {}),
        verifiedComplete,
      };
    } catch (err) {
      await rollbackAll();
      const rawMsg = err instanceof Error && err.message ? err.message : '';
      throw new Error(
        rawMsg
          ? `فشلت الاستعادة وتم التراجع تلقائياً للحفاظ على بياناتك السابقة دون أي فقدان أو تلف. السبب: ${rawMsg}`
          : 'فشلت الاستعادة وتم التراجع تلقائياً للحفاظ على بياناتك السابقة دون أي فقدان أو تلف.'
      );
    }
  });
}

function escapeCsvCell(value: string): string {
  const safe = (value || '').replace(/"/g, '""');
  return `"${safe}"`;
}

export function exportDrugsCsv(drugs: DrugFull[], categories: Category[]): void {
  const catMap = new Map(categories.map((c) => [c.id, c.nameAr || c.nameEn]));
  const headers = [
    'الاسم التجاري (Brand Name)',
    'الاسم العلمي (Generic Name)',
    'المواد الفعالة (Active Ingredients)',
    'التركيب الكامل (Full Composition)',
    'المواد المساعدة (Excipients)',
    'حجم العبوة (Pack Size)',
    'التصنيف (Category)',
    'الشكل الدوائي (Dosage Form)',
    'التركيز (Strength)',
    'طريقة الاستخدام (Administration)',
    'الجرعة (Dosage)',
    'جرعة البالغين (Adult Dose)',
    'جرعة الأطفال (Pediatric Dose)',
    'الاستخدامات (Indications)',
    'آلية العمل (Mechanism of Action)',
    'موانع الاستخدام (Contraindications)',
    'التحذيرات والاحتياطات (Warnings)',
    'الآثار الجانبية (Side Effects)',
    'التداخلات الدوائية (Interactions)',
    'الشركة المصنعة (Manufacturer)',
    'الشركة المسوقة (Marketing Company)',
    'رقم التسجيل الدوائي (Registration No)',
    'بلد المنشأ (Country)',
    'السعر (Price)',
    'الباركود (Barcode)',
    'ملاحظات الصيدلي (Pharmacist Notes)',
  ];

  const rows = drugs.map((drug) => {
    const ings = drug.ingredients
      .map((i) =>
        [i.name, [i.strength, i.unit].filter(Boolean).join(' '), i.percentage ? `${i.percentage}` : '']
          .filter(Boolean)
          .join(' ')
      )
      .join(' + ');
    const ints = drug.interactions
      .map(
        (i) =>
          `${i.interactingSubstance}: ${stripRichTextFormatting(i.description || i.effect || '')}`
      )
      .join(' | ');
    return [
      drug.brandName,
      drug.genericName,
      ings,
      stripRichTextFormatting(drug.fullComposition || ''),
      stripRichTextFormatting(drug.excipients || ''),
      drug.packSize || '',
      getEffectiveDrugCategoryIds(drug, categories)
        .map((cid) => catMap.get(cid) || '')
        .filter(Boolean)
        .join(' | '),
      drug.dosageForm,
      drug.strength,
      drug.administration,
      stripRichTextFormatting(drug.dosage),
      stripRichTextFormatting(drug.adultDose || ''),
      stripRichTextFormatting(drug.pediatricDose || ''),
      stripRichTextFormatting(drug.indications),
      stripRichTextFormatting(drug.mechanismOfAction),
      stripRichTextFormatting(drug.contraindications),
      stripRichTextFormatting(drug.warningsAndPrecautions || ''),
      stripRichTextFormatting(drug.sideEffects),
      ints,
      drug.manufacturer,
      drug.marketingCompany || '',
      drug.registrationNumber || '',
      drug.countryOfOrigin,
      drug.price ? `${drug.price} ${drug.currency || ''}`.trim() : '',
      drug.barcodes && drug.barcodes.length > 0
        ? drug.barcodes.map((b) => b.code).filter(Boolean).join(' | ')
        : drug.barcode,
      stripRichTextFormatting(drug.pharmacistNotes),
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  const csvContent = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const datePart = new Date().toISOString().slice(0, 10);
  const a = document.createElement('a');
  a.href = url;
  a.download = `pharmacology-drugs-${datePart}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

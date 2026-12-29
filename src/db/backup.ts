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
  try {
    const res = await fetch(dataUrl);
    return await res.blob();
  } catch {
    const parts = dataUrl.split(',');
    const mimeMatch = parts[0]?.match(/:(.*?);/);
    const mime = mimeMatch ? mimeMatch[1] : fallbackMime;
    const bstr = atob(parts[1] || '');
    const u8arr = new Uint8Array(bstr.length);
    for (let i = 0; i < bstr.length; i++) {
      u8arr[i] = bstr.charCodeAt(i);
    }
    return new Blob([u8arr], { type: mime });
  }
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

  const medicalAbbreviations = await exportAllMedicalAbbreviationsForBackup().catch(
    (): MedicalAbbreviationRecord[] => []
  );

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

export function validateBackupFile(parsed: unknown): parsed is PharmacologyBackupFile {
  if (!parsed || typeof parsed !== 'object') return false;
  const obj = parsed as Record<string, unknown>;
  if (obj.app !== 'Pharmacology – Drug Encyclopedia') return false;
  if (!obj.data || typeof obj.data !== 'object') return false;
  const data = obj.data as Record<string, unknown>;
  return Array.isArray(data.categories) && Array.isArray(data.drugs);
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

  return {
    newCategories,
    duplicateCategories,
    newDrugs,
    duplicateDrugs,
    newGpTopics,
    newAntidotes,
    duplicateAntidotes,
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

  if (mode === 'replace') {
    await clearAllDatabase();
    await clearRichImageVault();
  }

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

  // Convert serialized images & attachments back to Blobs before opening transactions
  const decodedImages: DrugImage[] = await Promise.all(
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

  const decodedAttachments: NoteAttachment[] = await Promise.all(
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

  const decodedGpAttachments: GpAttachment[] = await Promise.all(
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

  // Load current records (empty in replace mode, populated in merge mode)
  const [
    curCategories,
    curDrugs,
    curBarcodes,
    curIngredients,
    curImages,
    curAlternatives,
    curFavorites,
    curMarketAvailability,
    curNotes,
    curAttachments,
    curInteractions,
    curBatches,
    curTranslations,
    curReferences,
    curRules,
    curHistory,
    curRecentlyViewed,
    curEmergencySales,
    curEmergencySaleItems,
    curEmergencySaleAudits,
    curEmergencyCatalogItems,
    curGpSections,
    curGpTopics,
    curGpAttachments,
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

  const syncAdditions: Array<{
    entityType: SyncEntityType;
    entityId: string;
    action: SyncQueueAction;
    updatedAt: string;
    baseUpdatedAt?: string | null;
  }> = [];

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
      const existingGroup = typeof existing?.linkGroupId === 'string' ? existing.linkGroupId.trim() : '';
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
              .map((cid) => (typeof cid === 'string' ? (catIdMap.get(cid.trim()) ?? cid.trim()) : ''))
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
        await logDrugIntakeConflict({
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
    ...curDrugs.filter((d) => d.barcode?.trim()).map((d) => ({ drugId: d.id, code: d.barcode.trim() })),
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
  const altPairs = new Set(
    curAlternatives.map((a) => `${a.drugId}->${a.alternativeDrugId}`)
  );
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

  // Decode and restore full-resolution original rich images without recompression
  let restoredRichImages = 0;
  if (Array.isArray(richImages) && richImages.length > 0) {
    const decodedRichOriginals: RichImageOriginalRecord[] = await Promise.all(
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
    restoredRichImages = await putRichImageOriginalsBatch(decodedRichOriginals);
  }

  if (mode === 'replace') {
    await markBackupRestoredForSync();
  } else if (syncAdditions.length > 0) {
    await queueRestoredSyncEntries(syncAdditions);
  }

  // Verify restore completeness before returning success report
  const [finalDrugCount, finalCatCount] = await Promise.all([
    db.count('drugs'),
    db.count('categories'),
  ]);
  const expectedMinDrugs = mode === 'replace' ? drugsToPut.length : curDrugs.length + drugsToPut.length;
  const expectedMinCats = mode === 'replace' ? catsToPut.length : curCategories.length + catsToPut.length;
  const verifiedComplete =
    finalDrugCount >= expectedMinDrugs &&
    finalCatCount >= expectedMinCats &&
    restoredRichImages >= (Array.isArray(richImages) ? richImages.length : 0);

  if (!verifiedComplete) {
    throw new Error(
      'فشل التحقق من اكتمال استعادة النسخة الاحتياطية (تعارض في عدد السجلات أو الصور الأصلية).'
    );
  }

  // Restore independent medical abbreviations store safely outside the main IndexedDB transaction.
  // Only touch it when the backup actually contains the medicalAbbreviations array (backwards-compatible).
  let restoredAbbreviations = 0;
  let skippedAbbreviations = 0;
  if (Array.isArray(backup.data.medicalAbbreviations)) {
    const abbrReport = await restoreMedicalAbbreviationsFromBackup(
      backup.data.medicalAbbreviations,
      mode
    ).catch(() => ({ restored: 0, skipped: 0 }));
    restoredAbbreviations = abbrReport.restored;
    skippedAbbreviations = abbrReport.skipped;
  }

  // Restore independent antidotes store (records + original source images + drug ID remapping).
  // Verify exact counts and surface a clear warning if the backup file is incomplete or mismatched.
  let restoredAntidotes = 0;
  let skippedAntidotes = 0;
  let expectedAntidotes = 0;
  let finalAntidotesCount = 0;
  let relinkedAntidotes = 0;
  let pendingAntidotes = 0;
  let restoredAntidoteSourceImages = 0;
  let expectedAntidoteSourceImages = 0;
  let missingAntidoteSourceImages = 0;
  let antidotesWarning: string | undefined;

  const hasAntidotesArray = Array.isArray(backup.data.antidotes);
  const rawBackupAntidotes = hasAntidotesArray ? backup.data.antidotes! : [];
  const rawBackupAntidoteImages = Array.isArray(backup.data.antidoteSourceImages)
    ? backup.data.antidoteSourceImages
    : [];
  expectedAntidotes = Math.max(
    rawBackupAntidotes.length,
    typeof backup.counts?.antidotes === 'number' ? backup.counts.antidotes : 0
  );
  expectedAntidoteSourceImages = Math.max(
    rawBackupAntidoteImages.length,
    typeof backup.counts?.antidoteSourceImages === 'number'
      ? backup.counts.antidoteSourceImages
      : 0
  );

  if (hasAntidotesArray || rawBackupAntidoteImages.length > 0) {
    try {
      const existingAntidotesBefore =
        mode === 'merge' ? (await exportAllAntidotesForBackup()).antidotes.length : 0;

      const decodedSourceImages: AntidoteSourceImageRecord[] = [];
      let failedImageDecodes = 0;
      for (const sImg of rawBackupAntidoteImages) {
        if (!sImg || typeof sImg.id !== 'string' || typeof sImg.dataUrl !== 'string') {
          failedImageDecodes += 1;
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
          failedImageDecodes += 1;
        }
      }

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
      missingAntidoteSourceImages = antidoteReport.missingSourceImages + failedImageDecodes;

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
    } catch (err) {
      antidotesWarning =
        err instanceof Error && err.message
          ? `تحذير: تعذر استعادة بيانات الترياقات بالكامل (${err.message}).`
          : 'تحذير: تعذر استعادة بيانات الترياقات بالكامل.';
    }
  } else if (typeof backup.counts?.antidotes === 'number' && backup.counts.antidotes > 0) {
    antidotesWarning = `تحذير: ملف النسخة يشير إلى وجود ${backup.counts.antidotes} ترياق لكن مصفوفة بيانات الترياقات مفقودة من الملف.`;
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

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  AntidoteRecord,
  AntidoteSourceImageRecord,
  DrugFull,
} from '../types/pharmacology';
import {
  buildAntidotePairKey,
  findDuplicateAntidoteRecord,
  reconcilePendingAntidotes,
} from '../utils/antidoteMatcher';
import {
  getScopedDbName,
  subscribeStorageScopeChange,
} from '../utils/storageScope';

const BASE_ANTIDOTES_DB_NAME = 'pharmacology_antidotes_v1';
const DB_VERSION = 1;

export const ANTIDOTES_CHANGED_EVENT = 'pharma:antidotes-changed';

interface AntidotesDBSchema extends DBSchema {
  antidotes: {
    key: string;
    value: AntidoteRecord;
    indexes: {
      'by-drugId': string;
      'by-linkStatus': string;
    };
  };
  sourceImages: {
    key: string;
    value: AntidoteSourceImageRecord;
  };
}

let activeDbName: string | null = null;
let dbPromise: Promise<IDBPDatabase<AntidotesDBSchema>> | null = null;

function notifyAntidotesChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ANTIDOTES_CHANGED_EVENT));
  }
}

export function subscribeAntidotesChange(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => listener();
  window.addEventListener(ANTIDOTES_CHANGED_EVENT, handler);
  return () => window.removeEventListener(ANTIDOTES_CHANGED_EVENT, handler);
}

function resetAntidotesDb(): void {
  const prev = dbPromise;
  dbPromise = null;
  activeDbName = null;
  if (prev) {
    void prev
      .then((db) => db.close())
      .catch(() => {
        // Ignore close errors
      });
  }
  notifyAntidotesChanged();
}

subscribeStorageScopeChange(() => {
  resetAntidotesDb();
});

async function getAntidotesDb(): Promise<IDBPDatabase<AntidotesDBSchema>> {
  const targetDbName = getScopedDbName(BASE_ANTIDOTES_DB_NAME);
  if (activeDbName !== targetDbName) {
    resetAntidotesDb();
  }
  if (!dbPromise) {
    activeDbName = targetDbName;
    dbPromise = openDB<AntidotesDBSchema>(targetDbName, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('antidotes')) {
          const store = db.createObjectStore('antidotes', { keyPath: 'id' });
          store.createIndex('by-drugId', 'drugId', { unique: false });
          store.createIndex('by-linkStatus', 'linkStatus', { unique: false });
        }
        if (!db.objectStoreNames.contains('sourceImages')) {
          db.createObjectStore('sourceImages', { keyPath: 'id' });
        }
      },
    }).catch((err) => {
      dbPromise = null;
      activeDbName = null;
      throw err;
    });
  }
  return dbPromise;
}

export async function listAntidotes(): Promise<AntidoteRecord[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await getAntidotesDb();
  const rows = await db.getAll('antidotes');
  return rows.sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
}

export async function getAntidotesCount(): Promise<number> {
  if (typeof indexedDB === 'undefined') return 0;
  const db = await getAntidotesDb();
  return db.count('antidotes');
}

export async function saveAntidoteSourceImage(
  blob: Blob,
  fileName: string,
  mimeType?: string
): Promise<AntidoteSourceImageRecord> {
  const db = await getAntidotesDb();
  const record: AntidoteSourceImageRecord = {
    id: crypto.randomUUID(),
    blob,
    mimeType: mimeType || blob.type || 'image/jpeg',
    fileName: fileName || 'antidote-source.jpg',
    createdAt: new Date().toISOString(),
  };
  await db.put('sourceImages', record);
  return record;
}

export async function getAntidoteSourceImage(
  imageId: string
): Promise<AntidoteSourceImageRecord | null> {
  if (!imageId || typeof indexedDB === 'undefined') return null;
  const db = await getAntidotesDb();
  return (await db.get('sourceImages', imageId)) || null;
}

export interface CreateAntidoteInput {
  drugId: string | null;
  drugName: string;
  drugGenericName?: string;
  antidoteName: string;
  linkStatus?: AntidoteRecord['linkStatus'];
  candidateDrugIds?: string[];
  reviewStatus?: AntidoteRecord['reviewStatus'];
  reviewReason?: string;
  isSupportiveOnly?: boolean;
  sourceType: AntidoteRecord['sourceType'];
  sourceText?: string;
  sourceImageId?: string;
  sourceImageName?: string;
  notes?: string;
}

export type SaveAntidoteResult =
  | { status: 'saved'; record: AntidoteRecord }
  | { status: 'duplicate'; existing: AntidoteRecord };

export async function createAntidoteRecord(
  input: CreateAntidoteInput
): Promise<SaveAntidoteResult> {
  const db = await getAntidotesDb();
  const existing = await db.getAll('antidotes');
  const dup = findDuplicateAntidoteRecord(existing, {
    drugId: input.drugId,
    drugName: input.drugName,
    antidoteName: input.antidoteName,
  });
  if (dup) {
    return { status: 'duplicate', existing: dup };
  }

  const now = new Date().toISOString();
  const record: AntidoteRecord = {
    id: crypto.randomUUID(),
    drugId: input.drugId || null,
    drugName: input.drugName.trim(),
    drugGenericName: input.drugGenericName?.trim() || undefined,
    antidoteName: input.antidoteName.trim(),
    linkStatus: input.linkStatus || (input.drugId ? 'linked' : 'pending'),
    candidateDrugIds: input.candidateDrugIds,
    reviewStatus: input.reviewStatus || 'approved',
    reviewReason: input.reviewReason?.trim() || undefined,
    isSupportiveOnly: Boolean(input.isSupportiveOnly),
    sourceType: input.sourceType,
    sourceText: input.sourceText?.trim() || undefined,
    sourceImageId: input.sourceImageId || undefined,
    sourceImageName: input.sourceImageName?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
    pairKey: buildAntidotePairKey({
      drugId: input.drugId,
      drugName: input.drugName,
      antidoteName: input.antidoteName,
    }),
    createdAt: now,
    updatedAt: now,
  };

  await db.put('antidotes', record);
  notifyAntidotesChanged();
  return { status: 'saved', record };
}

export async function createAntidotesBatch(
  inputs: CreateAntidoteInput[]
): Promise<{ saved: AntidoteRecord[]; skippedDuplicates: number }> {
  const db = await getAntidotesDb();
  const all = await db.getAll('antidotes');
  const working = [...all];
  const saved: AntidoteRecord[] = [];
  let skippedDuplicates = 0;
  const now = new Date().toISOString();

  const tx = db.transaction('antidotes', 'readwrite');
  for (const input of inputs) {
    const cleanDrugName = input.drugName.trim();
    const cleanAntidote = input.antidoteName.trim();
    if (!cleanDrugName || (!cleanAntidote && !input.reviewStatus)) continue;
    // Allow saving an empty antidote ONLY when flagged needs_review (never silently drop or guess)
    if (!cleanAntidote && input.reviewStatus !== 'needs_review') continue;

    const dup = findDuplicateAntidoteRecord(working, {
      drugId: input.drugId,
      drugName: cleanDrugName,
      antidoteName: cleanAntidote,
    });
    if (dup) {
      skippedDuplicates += 1;
      continue;
    }

    const record: AntidoteRecord = {
      id: crypto.randomUUID(),
      drugId: input.drugId || null,
      drugName: cleanDrugName,
      drugGenericName: input.drugGenericName?.trim() || undefined,
      antidoteName: cleanAntidote,
      linkStatus: input.linkStatus || (input.drugId ? 'linked' : 'pending'),
      candidateDrugIds: input.candidateDrugIds,
      reviewStatus: input.reviewStatus || 'approved',
      reviewReason: input.reviewReason?.trim() || undefined,
      isSupportiveOnly: Boolean(input.isSupportiveOnly),
      sourceType: input.sourceType,
      sourceText: input.sourceText?.trim() || undefined,
      sourceImageId: input.sourceImageId || undefined,
      sourceImageName: input.sourceImageName?.trim() || undefined,
      notes: input.notes?.trim() || undefined,
      pairKey: buildAntidotePairKey({
        drugId: input.drugId,
        drugName: cleanDrugName,
        antidoteName: cleanAntidote,
      }),
      createdAt: now,
      updatedAt: now,
    };

    await tx.store.put(record);
    working.push(record);
    saved.push(record);
  }
  await tx.done;

  if (saved.length > 0) {
    notifyAntidotesChanged();
  }
  return { saved, skippedDuplicates };
}

export async function updateAntidoteRecord(
  id: string,
  patch: Partial<
    Pick<
      AntidoteRecord,
      | 'drugId'
      | 'drugName'
      | 'drugGenericName'
      | 'antidoteName'
      | 'linkStatus'
      | 'candidateDrugIds'
      | 'reviewStatus'
      | 'reviewReason'
      | 'isSupportiveOnly'
      | 'notes'
    >
  >
): Promise<SaveAntidoteResult | { status: 'not_found' }> {
  const db = await getAntidotesDb();
  const existingAll = await db.getAll('antidotes');
  const current = existingAll.find((r) => r.id === id);
  if (!current) return { status: 'not_found' };

  const nextDrugId = patch.drugId !== undefined ? patch.drugId : current.drugId;
  const nextDrugName = patch.drugName !== undefined ? patch.drugName.trim() : current.drugName;
  const nextAntidoteName =
    patch.antidoteName !== undefined ? patch.antidoteName.trim() : current.antidoteName;

  const dup = findDuplicateAntidoteRecord(
    existingAll,
    { drugId: nextDrugId, drugName: nextDrugName, antidoteName: nextAntidoteName },
    id
  );
  if (dup) {
    return { status: 'duplicate', existing: dup };
  }

  const next: AntidoteRecord = {
    ...current,
    ...patch,
    drugId: nextDrugId || null,
    drugName: nextDrugName,
    antidoteName: nextAntidoteName,
    linkStatus: patch.linkStatus || (nextDrugId ? 'linked' : 'pending'),
    candidateDrugIds: nextDrugId ? undefined : patch.candidateDrugIds ?? current.candidateDrugIds,
    pairKey: buildAntidotePairKey({
      drugId: nextDrugId,
      drugName: nextDrugName,
      antidoteName: nextAntidoteName,
    }),
    updatedAt: new Date().toISOString(),
  };

  await db.put('antidotes', next);
  notifyAntidotesChanged();
  return { status: 'saved', record: next };
}

/**
 * Deletes ONLY the antidote record (never touches any drug record!).
 * Cleans up an orphaned source image Blob only when no other antidote references it.
 */
export async function deleteAntidoteRecord(id: string): Promise<void> {
  const db = await getAntidotesDb();
  const target = await db.get('antidotes', id);
  if (!target) return;

  await db.delete('antidotes', id);

  if (target.sourceImageId) {
    const remaining = await db.getAll('antidotes');
    const stillUsed = remaining.some((r) => r.sourceImageId === target.sourceImageId);
    if (!stillUsed) {
      await db.delete('sourceImages', target.sourceImageId).catch(() => {});
    }
  }

  notifyAntidotesChanged();
}

/**
 * Checks pending/ambiguous unlinked antidote records against the current drug list.
 * Runs fast short-circuit when zero pending/ambiguous records exist so we never
 * scan the drug database unnecessarily.
 */
export async function reconcileAndPersistPendingAntidotes(
  drugs: DrugFull[]
): Promise<{ autoLinkedCount: number; newlyAmbiguousCount: number }> {
  if (typeof indexedDB === 'undefined' || drugs.length === 0) {
    return { autoLinkedCount: 0, newlyAmbiguousCount: 0 };
  }
  const db = await getAntidotesDb();
  const pendingRows = await db.getAllFromIndex('antidotes', 'by-linkStatus', 'pending');
  const ambiguousRows = await db.getAllFromIndex('antidotes', 'by-linkStatus', 'ambiguous');
  const candidates = [...pendingRows, ...ambiguousRows];
  if (candidates.length === 0) {
    return { autoLinkedCount: 0, newlyAmbiguousCount: 0 };
  }

  const { updates, autoLinkedCount, newlyAmbiguousCount } = reconcilePendingAntidotes(
    candidates,
    drugs
  );
  if (updates.length > 0) {
    const tx = db.transaction('antidotes', 'readwrite');
    for (const u of updates) {
      await tx.store.put(u);
    }
    await tx.done;
    notifyAntidotesChanged();
  }
  return { autoLinkedCount, newlyAmbiguousCount };
}

export interface AntidotesBackupPayload {
  antidotes: AntidoteRecord[];
  sourceImages: AntidoteSourceImageRecord[];
}

export interface RestoreAntidotesOptions {
  drugIdMap?: Map<string, string>;
  validDrugIds?: Set<string>;
}

export interface RestoreAntidotesResult {
  restored: number;
  skipped: number;
  restoredSourceImages: number;
  missingSourceImages: number;
  relinkedDrugs: number;
  pendingUnlinked: number;
  finalCount: number;
  finalSourceImageCount: number;
}

/**
 * Pure helper (safe to unit-test in Node without IndexedDB) that normalizes a raw
 * backup AntidoteRecord, preserves all fields, remaps drugId/candidateDrugIds and
 * sourceImageId, and guarantees deterministic pairKey reconstruction.
 */
export function normalizeAntidoteForRestore(
  raw: Partial<AntidoteRecord>,
  params: {
    id: string;
    drugIdMap?: Map<string, string>;
    validDrugIds?: Set<string>;
    sourceImageIdMap?: Map<string, string>;
    nowIso?: string;
  }
): {
  record: AntidoteRecord;
  relinked: boolean;
  becamePending: boolean;
} | null {
  if (!raw || typeof raw !== 'object') return null;

  const drugName = typeof raw.drugName === 'string' ? raw.drugName.trim() : '';
  const antidoteName = typeof raw.antidoteName === 'string' ? raw.antidoteName.trim() : '';
  const reviewStatus: AntidoteRecord['reviewStatus'] =
    raw.reviewStatus === 'needs_review' ? 'needs_review' : 'approved';

  // Keep record as long as it has either a drug name or an antidote name
  if (!drugName && !antidoteName) return null;

  const originalDrugId =
    typeof raw.drugId === 'string' && raw.drugId.trim() ? raw.drugId.trim() : null;
  let nextDrugId: string | null = originalDrugId;
  let relinked = false;
  let becamePending = false;

  if (originalDrugId) {
    const mappedId = params.drugIdMap?.get(originalDrugId);
    if (mappedId) {
      nextDrugId = mappedId;
      relinked = true;
    } else if (params.validDrugIds) {
      if (params.validDrugIds.has(originalDrugId)) {
        nextDrugId = originalDrugId;
        relinked = true;
      } else {
        // Drug not present in target DB yet: keep antidote record intact as pending!
        nextDrugId = null;
        becamePending = true;
      }
    }
  }

  let nextCandidateDrugIds: string[] | undefined;
  if (!nextDrugId && Array.isArray(raw.candidateDrugIds) && raw.candidateDrugIds.length > 0) {
    const remapped = Array.from(
      new Set(
        raw.candidateDrugIds
          .filter((cid): cid is string => typeof cid === 'string' && cid.trim().length > 0)
          .map((cid) => params.drugIdMap?.get(cid.trim()) ?? cid.trim())
          .filter((cid) => (params.validDrugIds ? params.validDrugIds.has(cid) : true))
      )
    );
    if (remapped.length > 0) {
      nextCandidateDrugIds = remapped;
    }
  }

  let nextLinkStatus: AntidoteRecord['linkStatus'];
  if (nextDrugId) {
    nextLinkStatus = 'linked';
  } else if (nextCandidateDrugIds && nextCandidateDrugIds.length > 1) {
    nextLinkStatus = 'ambiguous';
  } else if (raw.linkStatus === 'ambiguous' && nextCandidateDrugIds && nextCandidateDrugIds.length > 0) {
    nextLinkStatus = 'ambiguous';
  } else {
    nextLinkStatus = 'pending';
  }

  const rawSourceImageId =
    typeof raw.sourceImageId === 'string' && raw.sourceImageId.trim()
      ? raw.sourceImageId.trim()
      : undefined;
  const nextSourceImageId = rawSourceImageId
    ? params.sourceImageIdMap?.get(rawSourceImageId) ?? rawSourceImageId
    : undefined;

  const validSourceTypes: ReadonlyArray<AntidoteRecord['sourceType']> = [
    'manual',
    'ai_image',
    'ai_text',
    'ai_mixed',
  ];
  const sourceType: AntidoteRecord['sourceType'] =
    raw.sourceType && validSourceTypes.includes(raw.sourceType) ? raw.sourceType : 'manual';

  const now = params.nowIso || new Date().toISOString();
  const createdAt =
    typeof raw.createdAt === 'string' && raw.createdAt.trim() ? raw.createdAt : now;
  const updatedAt =
    typeof raw.updatedAt === 'string' && raw.updatedAt.trim() ? raw.updatedAt : createdAt;

  const record: AntidoteRecord = {
    id: params.id,
    drugId: nextDrugId,
    drugName,
    ...(typeof raw.drugGenericName === 'string' && raw.drugGenericName.trim()
      ? { drugGenericName: raw.drugGenericName.trim() }
      : {}),
    antidoteName,
    linkStatus: nextLinkStatus,
    ...(nextCandidateDrugIds ? { candidateDrugIds: nextCandidateDrugIds } : {}),
    reviewStatus,
    ...(typeof raw.reviewReason === 'string' && raw.reviewReason.trim()
      ? { reviewReason: raw.reviewReason.trim() }
      : {}),
    isSupportiveOnly: Boolean(raw.isSupportiveOnly),
    sourceType,
    ...(typeof raw.sourceText === 'string' && raw.sourceText.trim()
      ? { sourceText: raw.sourceText.trim() }
      : {}),
    ...(nextSourceImageId ? { sourceImageId: nextSourceImageId } : {}),
    ...(typeof raw.sourceImageName === 'string' && raw.sourceImageName.trim()
      ? { sourceImageName: raw.sourceImageName.trim() }
      : {}),
    ...(typeof raw.notes === 'string' && raw.notes.trim() ? { notes: raw.notes.trim() } : {}),
    pairKey: buildAntidotePairKey({
      drugId: nextDrugId,
      drugName,
      antidoteName,
    }),
    createdAt,
    updatedAt,
  };

  return { record, relinked, becamePending };
}

/**
 * Exports all antidote records and their original untouched source image Blobs
 * from the active account-scoped antidotes IndexedDB.
 */
export async function exportAllAntidotesForBackup(): Promise<AntidotesBackupPayload> {
  if (typeof indexedDB === 'undefined') {
    return { antidotes: [], sourceImages: [] };
  }
  const db = await getAntidotesDb();
  const [antidotes, sourceImages] = await Promise.all([
    db.getAll('antidotes'),
    db.getAll('sourceImages'),
  ]);
  // Preserve chronological/updated order deterministically
  antidotes.sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
  return { antidotes, sourceImages };
}

/**
 * Restores antidote records and original source images into the active account-scoped
 * antidotes IndexedDB, remapping drug IDs and preserving full backwards compatibility.
 */
export async function restoreAntidotesFromBackup(
  items: AntidoteRecord[],
  sourceImages: AntidoteSourceImageRecord[],
  mode: 'replace' | 'merge',
  options?: RestoreAntidotesOptions
): Promise<RestoreAntidotesResult> {
  if (typeof indexedDB === 'undefined') {
    return {
      restored: 0,
      skipped: 0,
      restoredSourceImages: 0,
      missingSourceImages: 0,
      relinkedDrugs: 0,
      pendingUnlinked: 0,
      finalCount: 0,
      finalSourceImageCount: 0,
    };
  }

  const db = await getAntidotesDb();
  const nowIso = new Date().toISOString();
  const sourceImageIdMap = new Map<string, string>();
  let restoredSourceImages = 0;

  // 1) Restore original source images first so every antidote's sourceImageId stays valid
  if (mode === 'replace') {
    const imgTx = db.transaction('sourceImages', 'readwrite');
    await imgTx.store.clear();
    const seenImgIds = new Set<string>();
    for (const img of sourceImages) {
      if (!img || !img.blob) continue;
      const origId = (img.id || '').trim() || crypto.randomUUID();
      const targetId = seenImgIds.has(origId) ? crypto.randomUUID() : origId;
      seenImgIds.add(targetId);
      sourceImageIdMap.set(origId, targetId);
      await imgTx.store.put({
        id: targetId,
        blob: img.blob,
        mimeType: img.mimeType || img.blob.type || 'image/jpeg',
        fileName: img.fileName || 'antidote-source.jpg',
        createdAt: img.createdAt || nowIso,
      });
      restoredSourceImages += 1;
    }
    await imgTx.done;
  } else if (sourceImages.length > 0) {
    const existingImages = await db.getAll('sourceImages');
    const existingImgById = new Map(existingImages.map((img) => [img.id, img]));
    const imgTx = db.transaction('sourceImages', 'readwrite');
    for (const img of sourceImages) {
      if (!img || !img.blob) continue;
      const origId = (img.id || '').trim() || crypto.randomUUID();
      const existing = existingImgById.get(origId);
      if (existing) {
        // Same image record already exists (match by fileName + size + createdAt): reuse it
        const sameMeta =
          existing.fileName === img.fileName &&
          existing.createdAt === img.createdAt &&
          existing.blob?.size === img.blob.size;
        if (sameMeta) {
          sourceImageIdMap.set(origId, origId);
          restoredSourceImages += 1;
          continue;
        }
        // Different image colliding on ID: assign new UUID so existing image is never overwritten
        const freshId = crypto.randomUUID();
        sourceImageIdMap.set(origId, freshId);
        await imgTx.store.put({
          id: freshId,
          blob: img.blob,
          mimeType: img.mimeType || img.blob.type || 'image/jpeg',
          fileName: img.fileName || 'antidote-source.jpg',
          createdAt: img.createdAt || nowIso,
        });
        restoredSourceImages += 1;
      } else {
        sourceImageIdMap.set(origId, origId);
        await imgTx.store.put({
          id: origId,
          blob: img.blob,
          mimeType: img.mimeType || img.blob.type || 'image/jpeg',
          fileName: img.fileName || 'antidote-source.jpg',
          createdAt: img.createdAt || nowIso,
        });
        restoredSourceImages += 1;
      }
    }
    await imgTx.done;
  }

  const allSourceImagesAfter = await db.getAll('sourceImages');
  const availableSourceImgIds = new Set(allSourceImagesAfter.map((img) => img.id));

  // 2) Restore antidote records with full field preservation & drug ID remapping
  let restored = 0;
  let skipped = 0;
  let relinkedDrugs = 0;
  let pendingUnlinked = 0;
  const missingSourceImgIds = new Set<string>();

  if (mode === 'replace') {
    const tx = db.transaction('antidotes', 'readwrite');
    await tx.store.clear();
    const seenIds = new Set<string>();
    for (const raw of items) {
      const origId = typeof raw?.id === 'string' && raw.id.trim() ? raw.id.trim() : crypto.randomUUID();
      const targetId = seenIds.has(origId) ? crypto.randomUUID() : origId;
      seenIds.add(targetId);
      const prepared = normalizeAntidoteForRestore(raw, {
        id: targetId,
        drugIdMap: options?.drugIdMap,
        validDrugIds: options?.validDrugIds,
        sourceImageIdMap,
        nowIso,
      });
      if (!prepared) {
        skipped += 1;
        continue;
      }
      if (prepared.record.sourceImageId && !availableSourceImgIds.has(prepared.record.sourceImageId)) {
        missingSourceImgIds.add(prepared.record.sourceImageId);
      }
      if (prepared.relinked) relinkedDrugs += 1;
      if (prepared.becamePending) pendingUnlinked += 1;
      await tx.store.put(prepared.record);
      restored += 1;
    }
    await tx.done;
  } else {
    const existing = await db.getAll('antidotes');
    const working = [...existing];
    const usedIds = new Set(existing.map((r) => r.id));
    const tx = db.transaction('antidotes', 'readwrite');

    for (const raw of items) {
      const origId = typeof raw?.id === 'string' && raw.id.trim() ? raw.id.trim() : crypto.randomUUID();
      const targetId = usedIds.has(origId) ? crypto.randomUUID() : origId;
      const prepared = normalizeAntidoteForRestore(raw, {
        id: targetId,
        drugIdMap: options?.drugIdMap,
        validDrugIds: options?.validDrugIds,
        sourceImageIdMap,
        nowIso,
      });
      if (!prepared) {
        skipped += 1;
        continue;
      }

      const dup = findDuplicateAntidoteRecord(working, {
        drugId: prepared.record.drugId,
        drugName: prepared.record.drugName,
        antidoteName: prepared.record.antidoteName,
      });
      if (dup) {
        // If duplicate exists without a source image/notes but backup has them, enrich safely without overwriting user edits
        let enriched = false;
        const patch: Partial<AntidoteRecord> = {};
        if (!dup.sourceImageId && prepared.record.sourceImageId && availableSourceImgIds.has(prepared.record.sourceImageId)) {
          patch.sourceImageId = prepared.record.sourceImageId;
          patch.sourceImageName = prepared.record.sourceImageName;
          enriched = true;
        }
        if (!dup.notes && prepared.record.notes) {
          patch.notes = prepared.record.notes;
          enriched = true;
        }
        if (!dup.drugGenericName && prepared.record.drugGenericName) {
          patch.drugGenericName = prepared.record.drugGenericName;
          enriched = true;
        }
        if (enriched) {
          await tx.store.put({ ...dup, ...patch });
        }
        skipped += 1;
        continue;
      }

      if (prepared.record.sourceImageId && !availableSourceImgIds.has(prepared.record.sourceImageId)) {
        missingSourceImgIds.add(prepared.record.sourceImageId);
      }
      if (prepared.relinked) relinkedDrugs += 1;
      if (prepared.becamePending) pendingUnlinked += 1;

      await tx.store.put(prepared.record);
      usedIds.add(prepared.record.id);
      working.push(prepared.record);
      restored += 1;
    }
    await tx.done;
  }

  const [finalCount, finalSourceImageCount] = await Promise.all([
    db.count('antidotes'),
    db.count('sourceImages'),
  ]);

  notifyAntidotesChanged();
  return {
    restored,
    skipped,
    restoredSourceImages,
    missingSourceImages: missingSourceImgIds.size,
    relinkedDrugs,
    pendingUnlinked,
    finalCount,
    finalSourceImageCount,
  };
}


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

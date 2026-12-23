import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  MedicalAbbreviationRecord,
  MedicalAbbreviationSourceImageRecord,
} from '../types/pharmacology';
import {
  buildAbbreviationPairKey,
  findDuplicateAbbreviationRecord,
} from '../utils/medicalAbbreviationMatcher';
import {
  getScopedDbName,
  subscribeStorageScopeChange,
} from '../utils/storageScope';

const BASE_ABBR_DB_NAME = 'pharmacology_medical_abbreviations_v1';
const DB_VERSION = 1;

export const MEDICAL_ABBREVIATIONS_CHANGED_EVENT = 'pharma:medical-abbreviations-changed';

interface MedicalAbbreviationsDBSchema extends DBSchema {
  abbreviations: {
    key: string;
    value: MedicalAbbreviationRecord;
    indexes: {
      'by-abbrEn': string;
      'by-reviewStatus': string;
    };
  };
  sourceImages: {
    key: string;
    value: MedicalAbbreviationSourceImageRecord;
  };
}

let activeDbName: string | null = null;
let dbPromise: Promise<IDBPDatabase<MedicalAbbreviationsDBSchema>> | null = null;

function notifyChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(MEDICAL_ABBREVIATIONS_CHANGED_EVENT));
  }
}

export function subscribeMedicalAbbreviationsChange(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => listener();
  window.addEventListener(MEDICAL_ABBREVIATIONS_CHANGED_EVENT, handler);
  return () => window.removeEventListener(MEDICAL_ABBREVIATIONS_CHANGED_EVENT, handler);
}

function resetDb(): void {
  const prev = dbPromise;
  dbPromise = null;
  activeDbName = null;
  if (prev) {
    void prev
      .then((db) => db.close())
      .catch(() => {});
  }
  notifyChanged();
}

subscribeStorageScopeChange(() => {
  resetDb();
});

async function getDb(): Promise<IDBPDatabase<MedicalAbbreviationsDBSchema>> {
  const targetDbName = getScopedDbName(BASE_ABBR_DB_NAME);
  if (activeDbName !== targetDbName) {
    resetDb();
  }
  if (!dbPromise) {
    activeDbName = targetDbName;
    dbPromise = openDB<MedicalAbbreviationsDBSchema>(targetDbName, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('abbreviations')) {
          const store = db.createObjectStore('abbreviations', { keyPath: 'id' });
          store.createIndex('by-abbrEn', 'abbrEn', { unique: false });
          store.createIndex('by-reviewStatus', 'reviewStatus', { unique: false });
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

export async function listMedicalAbbreviations(): Promise<MedicalAbbreviationRecord[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await getDb();
  const rows = await db.getAll('abbreviations');
  return rows.sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
}

export async function getMedicalAbbreviationsCount(): Promise<number> {
  if (typeof indexedDB === 'undefined') return 0;
  const db = await getDb();
  return db.count('abbreviations');
}

export async function saveAbbreviationSourceImage(
  blob: Blob,
  fileName: string,
  mimeType?: string
): Promise<MedicalAbbreviationSourceImageRecord> {
  const db = await getDb();
  const record: MedicalAbbreviationSourceImageRecord = {
    id: crypto.randomUUID(),
    blob,
    mimeType: mimeType || blob.type || 'image/jpeg',
    fileName: fileName || 'abbreviations-source.jpg',
    createdAt: new Date().toISOString(),
  };
  await db.put('sourceImages', record);
  return record;
}

export async function getAbbreviationSourceImage(
  imageId: string
): Promise<MedicalAbbreviationSourceImageRecord | null> {
  if (!imageId || typeof indexedDB === 'undefined') return null;
  const db = await getDb();
  return (await db.get('sourceImages', imageId)) || null;
}

export interface CreateMedicalAbbreviationInput {
  abbrEn: string;
  abbrAr?: string;
  meaningEn: string;
  meaningAr: string;
  reviewStatus?: MedicalAbbreviationRecord['reviewStatus'];
  reviewReason?: string;
  sourceType: MedicalAbbreviationRecord['sourceType'];
  sourceFileName?: string;
  sourceText?: string;
  sourceImageId?: string;
}

export type SaveAbbreviationResult =
  | { status: 'saved'; record: MedicalAbbreviationRecord }
  | { status: 'duplicate'; existing: MedicalAbbreviationRecord };

export async function createMedicalAbbreviation(
  input: CreateMedicalAbbreviationInput
): Promise<SaveAbbreviationResult> {
  const db = await getDb();
  const existing = await db.getAll('abbreviations');
  const dup = findDuplicateAbbreviationRecord(existing, input);
  if (dup) return { status: 'duplicate', existing: dup };

  const now = new Date().toISOString();
  const record: MedicalAbbreviationRecord = {
    id: crypto.randomUUID(),
    abbrEn: input.abbrEn.trim(),
    abbrAr: input.abbrAr?.trim() || undefined,
    meaningEn: input.meaningEn.trim(),
    meaningAr: input.meaningAr.trim(),
    reviewStatus: input.reviewStatus || 'approved',
    reviewReason: input.reviewReason?.trim() || undefined,
    sourceType: input.sourceType,
    sourceFileName: input.sourceFileName?.trim() || undefined,
    sourceText: input.sourceText?.trim() || undefined,
    sourceImageId: input.sourceImageId || undefined,
    pairKey: buildAbbreviationPairKey(input),
    createdAt: now,
    updatedAt: now,
  };

  await db.put('abbreviations', record);
  notifyChanged();
  return { status: 'saved', record };
}

export async function createMedicalAbbreviationsBatch(
  inputs: CreateMedicalAbbreviationInput[]
): Promise<{ saved: MedicalAbbreviationRecord[]; skippedDuplicates: number }> {
  const db = await getDb();
  const all = await db.getAll('abbreviations');
  const working = [...all];
  const saved: MedicalAbbreviationRecord[] = [];
  let skippedDuplicates = 0;
  const now = new Date().toISOString();

  const tx = db.transaction('abbreviations', 'readwrite');
  for (const input of inputs) {
    const abbrEn = input.abbrEn.trim();
    const abbrAr = input.abbrAr?.trim() || '';
    const meaningEn = input.meaningEn.trim();
    const meaningAr = input.meaningAr.trim();
    if (!abbrEn && !abbrAr) continue;
    if (!meaningEn && !meaningAr && input.reviewStatus !== 'needs_review') continue;

    const dup = findDuplicateAbbreviationRecord(working, {
      abbrEn,
      abbrAr,
      meaningEn,
      meaningAr,
    });
    if (dup) {
      skippedDuplicates += 1;
      continue;
    }

    const record: MedicalAbbreviationRecord = {
      id: crypto.randomUUID(),
      abbrEn,
      abbrAr: abbrAr || undefined,
      meaningEn,
      meaningAr,
      reviewStatus: input.reviewStatus || 'approved',
      reviewReason: input.reviewReason?.trim() || undefined,
      sourceType: input.sourceType,
      sourceFileName: input.sourceFileName?.trim() || undefined,
      sourceText: input.sourceText?.trim() || undefined,
      sourceImageId: input.sourceImageId || undefined,
      pairKey: buildAbbreviationPairKey({ abbrEn, abbrAr, meaningEn, meaningAr }),
      createdAt: now,
      updatedAt: now,
    };

    await tx.store.put(record);
    working.push(record);
    saved.push(record);
  }
  await tx.done;

  if (saved.length > 0) notifyChanged();
  return { saved, skippedDuplicates };
}

export async function updateMedicalAbbreviation(
  id: string,
  patch: Partial<
    Pick<
      MedicalAbbreviationRecord,
      'abbrEn' | 'abbrAr' | 'meaningEn' | 'meaningAr' | 'reviewStatus' | 'reviewReason'
    >
  >
): Promise<SaveAbbreviationResult | { status: 'not_found' }> {
  const db = await getDb();
  const all = await db.getAll('abbreviations');
  const current = all.find((r) => r.id === id);
  if (!current) return { status: 'not_found' };

  const nextAbbrEn = patch.abbrEn !== undefined ? patch.abbrEn.trim() : current.abbrEn;
  const nextAbbrAr = patch.abbrAr !== undefined ? patch.abbrAr.trim() || undefined : current.abbrAr;
  const nextMeaningEn = patch.meaningEn !== undefined ? patch.meaningEn.trim() : current.meaningEn;
  const nextMeaningAr = patch.meaningAr !== undefined ? patch.meaningAr.trim() : current.meaningAr;

  const dup = findDuplicateAbbreviationRecord(
    all,
    {
      abbrEn: nextAbbrEn,
      abbrAr: nextAbbrAr,
      meaningEn: nextMeaningEn,
      meaningAr: nextMeaningAr,
    },
    id
  );
  if (dup) return { status: 'duplicate', existing: dup };

  const next: MedicalAbbreviationRecord = {
    ...current,
    ...patch,
    abbrEn: nextAbbrEn,
    abbrAr: nextAbbrAr,
    meaningEn: nextMeaningEn,
    meaningAr: nextMeaningAr,
    pairKey: buildAbbreviationPairKey({
      abbrEn: nextAbbrEn,
      abbrAr: nextAbbrAr,
      meaningEn: nextMeaningEn,
      meaningAr: nextMeaningAr,
    }),
    updatedAt: new Date().toISOString(),
  };

  await db.put('abbreviations', next);
  notifyChanged();
  return { status: 'saved', record: next };
}

export async function deleteMedicalAbbreviation(id: string): Promise<void> {
  const db = await getDb();
  const target = await db.get('abbreviations', id);
  if (!target) return;

  await db.delete('abbreviations', id);

  if (target.sourceImageId) {
    const remaining = await db.getAll('abbreviations');
    const stillUsed = remaining.some((r) => r.sourceImageId === target.sourceImageId);
    if (!stillUsed) {
      await db.delete('sourceImages', target.sourceImageId).catch(() => {});
    }
  }

  notifyChanged();
}

/**
 * Backup & Restore integration helpers.
 * Keeps medical abbreviations safe inside JSON backups without altering main DB schema.
 */
export async function exportAllMedicalAbbreviationsForBackup(): Promise<
  MedicalAbbreviationRecord[]
> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await getDb();
  return db.getAll('abbreviations');
}

export async function restoreMedicalAbbreviationsFromBackup(
  items: MedicalAbbreviationRecord[],
  mode: 'replace' | 'merge'
): Promise<{ restored: number; skipped: number }> {
  if (typeof indexedDB === 'undefined') return { restored: 0, skipped: 0 };
  const db = await getDb();

  if (mode === 'replace') {
    const tx = db.transaction('abbreviations', 'readwrite');
    await tx.store.clear();
    let restored = 0;
    for (const raw of items) {
      if (!raw || typeof raw !== 'object') continue;
      const abbrEn = typeof raw.abbrEn === 'string' ? raw.abbrEn.trim() : '';
      const meaningEn = typeof raw.meaningEn === 'string' ? raw.meaningEn.trim() : '';
      const meaningAr = typeof raw.meaningAr === 'string' ? raw.meaningAr.trim() : '';
      if (!abbrEn && !raw.abbrAr) continue;
      const record: MedicalAbbreviationRecord = {
        ...raw,
        id: raw.id || crypto.randomUUID(),
        abbrEn,
        abbrAr: raw.abbrAr?.trim() || undefined,
        meaningEn,
        meaningAr,
        reviewStatus: raw.reviewStatus === 'needs_review' ? 'needs_review' : 'approved',
        sourceType: raw.sourceType || 'manual',
        pairKey: buildAbbreviationPairKey({
          abbrEn,
          abbrAr: raw.abbrAr,
          meaningEn,
          meaningAr,
        }),
        createdAt: raw.createdAt || new Date().toISOString(),
        updatedAt: raw.updatedAt || new Date().toISOString(),
      };
      await tx.store.put(record);
      restored += 1;
    }
    await tx.done;
    notifyChanged();
    return { restored, skipped: 0 };
  }

  // Merge mode: preserve existing records and add only non-duplicate (abbreviation + meaning) pairs
  const existing = await db.getAll('abbreviations');
  const working = [...existing];
  const tx = db.transaction('abbreviations', 'readwrite');
  let restored = 0;
  let skipped = 0;
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const abbrEn = typeof raw.abbrEn === 'string' ? raw.abbrEn.trim() : '';
    const meaningEn = typeof raw.meaningEn === 'string' ? raw.meaningEn.trim() : '';
    const meaningAr = typeof raw.meaningAr === 'string' ? raw.meaningAr.trim() : '';
    if (!abbrEn && !raw.abbrAr) continue;
    if (
      findDuplicateAbbreviationRecord(working, {
        abbrEn,
        abbrAr: raw.abbrAr,
        meaningEn,
        meaningAr,
      })
    ) {
      skipped += 1;
      continue;
    }
    const idExists = working.some((w) => w.id === raw.id);
    const record: MedicalAbbreviationRecord = {
      ...raw,
      id: raw.id && !idExists ? raw.id : crypto.randomUUID(),
      abbrEn,
      abbrAr: raw.abbrAr?.trim() || undefined,
      meaningEn,
      meaningAr,
      reviewStatus: raw.reviewStatus === 'needs_review' ? 'needs_review' : 'approved',
      sourceType: raw.sourceType || 'manual',
      pairKey: buildAbbreviationPairKey({
        abbrEn,
        abbrAr: raw.abbrAr,
        meaningEn,
        meaningAr,
      }),
      createdAt: raw.createdAt || new Date().toISOString(),
      updatedAt: raw.updatedAt || new Date().toISOString(),
    };
    await tx.store.put(record);
    working.push(record);
    restored += 1;
  }
  await tx.done;
  if (restored > 0) notifyChanged();
  return { restored, skipped };
}

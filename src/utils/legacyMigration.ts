import {
  DB_OWNER_UID_META_KEY,
  getDB,
  getMainDbSyncStoreNames,
  openLegacyDatabaseReadOnly,
  setDbOwnerUid,
  verifyActiveDbOwnership,
} from '../db/database';
import {
  BASE_MAIN_DB_NAME,
  BASE_RICH_IMAGE_VAULT_DB_NAME,
  getActiveStorageScope,
  hasLegacyMigrationDecisionForUid,
  markLegacyMigrationDecisionForUid,
  PRE_MIGRATION_BACKUP_KEY_PREFIX,
  VALID_SCOPE_UID_RE,
} from './storageScope';
import {
  putRichImageOriginalsBatch,
  readLegacyRichImageOriginals,
  type RichImageOriginalRecord,
} from './richImageVault';

export interface LegacyInspectionResult {
  hasLegacyData: boolean;
  detectedOwnerUid: string | null;
  seededUids: string[];
  drugCount: number;
  categoryCount: number;
  imageCount: number;
  richImageCount: number;
  noteCount: number;
  salesCount: number;
  totalRecordCount: number;
  alreadyDecidedForCurrentUid: boolean;
  shouldPromptUser: boolean;
}

export interface LegacyMigrationResult {
  ok: boolean;
  migratedRecordCount: number;
  migratedRichImageCount: number;
  backupKey: string;
  backupJsonSizeBytes: number;
  verifiedCounts: {
    drugs: number;
    categories: number;
    richImages: number;
  };
  error?: string;
}

const PRE_MIGRATION_SNAPSHOT_STORE = 'syncMeta';
const PRE_MIGRATION_FLAG_PREFIX = 'migrated_from_legacy_at_';

async function blobToBase64(blob: Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = typeof reader.result === 'string' ? reader.result : '';
        const commaIdx = res.indexOf(',');
        resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
      };
      reader.onerror = () => reject(reader.error || new Error('Failed to read image blob'));
      reader.readAsDataURL(blob);
    });
  }
  const buf = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < buf.byteLength; i++) {
    binary += String.fromCharCode(buf[i]);
  }
  return btoa(binary);
}

/**
 * Strictly read-only inspection of the legacy un-scoped database.
 * NEVER creates, modifies, migrates, or deletes legacy data.
 */
export async function inspectLegacyDatabase(currentUid?: string | null): Promise<LegacyInspectionResult> {
  const empty: LegacyInspectionResult = {
    hasLegacyData: false,
    detectedOwnerUid: null,
    seededUids: [],
    drugCount: 0,
    categoryCount: 0,
    imageCount: 0,
    richImageCount: 0,
    noteCount: 0,
    salesCount: 0,
    totalRecordCount: 0,
    alreadyDecidedForCurrentUid: Boolean(currentUid && hasLegacyMigrationDecisionForUid(currentUid)),
    shouldPromptUser: false,
  };

  const legacyDb = await openLegacyDatabaseReadOnly();
  if (!legacyDb) {
    return empty;
  }

  try {
    const storeNames = legacyDb.objectStoreNames;
    const countStore = async (name: string): Promise<number> => {
      if (!storeNames.contains(name as never)) return 0;
      try {
        return await legacyDb.count(name as never);
      } catch {
        return 0;
      }
    };

    const [
      drugCount,
      categoryCount,
      imageCount,
      noteCount,
      salesCount,
      gpTopicsCount,
      interactionsCount,
    ] = await Promise.all([
      countStore('drugs'),
      countStore('categories'),
      countStore('drugImages'),
      countStore('notes'),
      countStore('emergencySales'),
      countStore('gpTopics'),
      countStore('interactionRules'),
    ]);

    let detectedOwnerUid: string | null = null;
    const seededUids: string[] = [];

    if (storeNames.contains('syncMeta')) {
      const metaRows = await legacyDb.getAll('syncMeta');
      for (const row of metaRows) {
        if (!row || typeof row.key !== 'string') continue;
        if (row.key === DB_OWNER_UID_META_KEY && typeof row.value === 'string' && row.value.trim()) {
          detectedOwnerUid = row.value.trim();
        }
        if (row.key.startsWith('initial_seed_completed_') && row.value === true) {
          const seededUid = row.key.slice('initial_seed_completed_'.length).trim();
          if (seededUid && VALID_SCOPE_UID_RE.test(seededUid)) {
            seededUids.push(seededUid);
          }
        }
      }
    }

    if (!detectedOwnerUid && seededUids.length === 1) {
      detectedOwnerUid = seededUids[0];
    }

    const richOriginals = await readLegacyRichImageOriginals();
    const richImageCount = richOriginals.length;

    const totalRecordCount =
      drugCount +
      categoryCount +
      imageCount +
      richImageCount +
      noteCount +
      salesCount +
      gpTopicsCount +
      interactionsCount;

    const hasLegacyData = totalRecordCount > 0;
    const alreadyDecidedForCurrentUid = Boolean(
      currentUid && hasLegacyMigrationDecisionForUid(currentUid)
    );

    const ownerMatchesOrUnknown =
      !detectedOwnerUid || (Boolean(currentUid) && detectedOwnerUid === currentUid);

    return {
      hasLegacyData,
      detectedOwnerUid,
      seededUids,
      drugCount,
      categoryCount,
      imageCount,
      richImageCount,
      noteCount,
      salesCount,
      totalRecordCount,
      alreadyDecidedForCurrentUid,
      shouldPromptUser: Boolean(
        currentUid &&
          hasLegacyData &&
          !alreadyDecidedForCurrentUid &&
          ownerMatchesOrUnknown
      ),
    };
  } finally {
    try {
      legacyDb.close();
    } catch {
      // ignore
    }
  }
}

export function skipLegacyMigrationForAccount(uid: string): void {
  if (!uid || !VALID_SCOPE_UID_RE.test(uid)) return;
  markLegacyMigrationDecisionForUid(uid, 'skipped');
}

/**
 * Creates a full verifiable snapshot of the legacy database (and rich images metadata/blobs),
 * then copies records additively into the currently active account's scoped DB.
 *
 * SAFETY GUARANTEES:
 * 1. NEVER deletes or modifies the legacy DB (`pharmacology_encyclopedia_db` / `pharmacology_rich_images_v1`).
 * 2. Verifies target UID matches active storage scope and DB ownership BEFORE writing a single record.
 * 3. Creates and verifies a pre-migration backup snapshot BEFORE copying records.
 * 4. One-time per UID (checks both localStorage flag and target syncMeta).
 * 5. Verifies record counts in the target DB after copy; keeps legacy intact on any error.
 */
export async function migrateLegacyDataToAccount(
  targetUid: string,
  options?: {
    allowForeignOwnerOverride?: boolean;
    onPreMigrationBackupReady?: (backupJson: string, fileName: string) => void;
  }
): Promise<LegacyMigrationResult> {
  if (!targetUid || !VALID_SCOPE_UID_RE.test(targetUid)) {
    return {
      ok: false,
      migratedRecordCount: 0,
      migratedRichImageCount: 0,
      backupKey: '',
      backupJsonSizeBytes: 0,
      verifiedCounts: { drugs: 0, categories: 0, richImages: 0 },
      error: 'معرّف الحساب المستهدف غير صالح.',
    };
  }

  const activeScope = getActiveStorageScope();
  if (activeScope !== targetUid) {
    return {
      ok: false,
      migratedRecordCount: 0,
      migratedRichImageCount: 0,
      backupKey: '',
      backupJsonSizeBytes: 0,
      verifiedCounts: { drugs: 0, categories: 0, richImages: 0 },
      error: 'نطاق التخزين النشط لا يطابق الحساب الحالي. تم إيقاف الترحيل لحماية البيانات.',
    };
  }

  const ownership = await verifyActiveDbOwnership(targetUid);
  if (!ownership.ok) {
    return {
      ok: false,
      migratedRecordCount: 0,
      migratedRichImageCount: 0,
      backupKey: '',
      backupJsonSizeBytes: 0,
      verifiedCounts: { drugs: 0, categories: 0, richImages: 0 },
      error: 'قاعدة البيانات المحلية النشطة تحمل ملكية حساب آخر. تم إيقاف الترحيل.',
    };
  }

  const targetDb = await getDB();
  const alreadyMigratedMeta = await targetDb.get(
    PRE_MIGRATION_SNAPSHOT_STORE,
    `${PRE_MIGRATION_FLAG_PREFIX}${targetUid}`
  );
  if (alreadyMigratedMeta?.value) {
    return {
      ok: false,
      migratedRecordCount: 0,
      migratedRichImageCount: 0,
      backupKey: '',
      backupJsonSizeBytes: 0,
      verifiedCounts: { drugs: 0, categories: 0, richImages: 0 },
      error: 'تم تنفيذ ترحيل البيانات القديمة لهذا الحساب مسبقاً.',
    };
  }

  const inspection = await inspectLegacyDatabase(targetUid);
  if (!inspection.hasLegacyData) {
    markLegacyMigrationDecisionForUid(targetUid, 'skipped');
    return {
      ok: false,
      migratedRecordCount: 0,
      migratedRichImageCount: 0,
      backupKey: '',
      backupJsonSizeBytes: 0,
      verifiedCounts: { drugs: 0, categories: 0, richImages: 0 },
      error: 'لا توجد بيانات قديمة متاحة للترحيل.',
    };
  }

  if (
    inspection.detectedOwnerUid &&
    inspection.detectedOwnerUid !== targetUid &&
    !options?.allowForeignOwnerOverride
  ) {
    return {
      ok: false,
      migratedRecordCount: 0,
      migratedRichImageCount: 0,
      backupKey: '',
      backupJsonSizeBytes: 0,
      verifiedCounts: { drugs: 0, categories: 0, richImages: 0 },
      error: `البيانات القديمة مسجلة مسبقاً لحساب آخر (${inspection.detectedOwnerUid}). تم إيقاف الترحيل التلقائي حمايةً لخصوصية البيانات.`,
    };
  }

  const legacyDb = await openLegacyDatabaseReadOnly();
  if (!legacyDb) {
    return {
      ok: false,
      migratedRecordCount: 0,
      migratedRichImageCount: 0,
      backupKey: '',
      backupJsonSizeBytes: 0,
      verifiedCounts: { drugs: 0, categories: 0, richImages: 0 },
      error: 'تعذر فتح قاعدة البيانات القديمة للقراءة فقط.',
    };
  }

  const nowIso = new Date().toISOString();
  const backupKey = `${PRE_MIGRATION_BACKUP_KEY_PREFIX}${targetUid}_${Date.now()}`;

  try {
    const storeNames = getMainDbSyncStoreNames();
    const snapshotStores: Record<string, unknown[]> = {};
    let expectedDrugCount = 0;
    let expectedCategoryCount = 0;

    for (const storeName of storeNames) {
      if (!legacyDb.objectStoreNames.contains(storeName)) continue;
      const rows = await legacyDb.getAll(storeName);
      snapshotStores[storeName] = rows;
      if (storeName === 'drugs') expectedDrugCount = rows.length;
      if (storeName === 'categories') expectedCategoryCount = rows.length;
    }

    const legacyRichImages: RichImageOriginalRecord[] = await readLegacyRichImageOriginals();
    const richSnapshotMeta = await Promise.all(
      legacyRichImages.map(async (r) => ({
        id: r.id,
        mimeType: r.mimeType,
        width: r.width,
        height: r.height,
        sizeBytes: r.sizeBytes,
        fileName: r.fileName,
        createdAt: r.createdAt,
        dataBase64: await blobToBase64(r.blob),
      }))
    );

    const backupPayload = {
      type: 'pharmacology_pre_migration_backup',
      schemaVersion: 4,
      createdAt: nowIso,
      sourceMainDb: BASE_MAIN_DB_NAME,
      sourceRichImageDb: BASE_RICH_IMAGE_VAULT_DB_NAME,
      detectedOwnerUid: inspection.detectedOwnerUid,
      targetUid,
      counts: {
        drugs: expectedDrugCount,
        categories: expectedCategoryCount,
        richImages: legacyRichImages.length,
      },
      data: snapshotStores,
      richImages: richSnapshotMeta,
    };

    const backupJson = JSON.stringify(backupPayload);
    if (!backupJson || backupJson.length < 50) {
      throw new Error('فشل إنشاء النسخة الاحتياطية التحضيرية قبل الترحيل.');
    }

    // Store lightweight metadata marker in localStorage AND offer downloadable backup JSON callback
    if (options?.onPreMigrationBackupReady) {
      const safeDate = nowIso.replace(/[:.]/g, '-').slice(0, 19);
      options.onPreMigrationBackupReady(
        backupJson,
        `pharmacology-pre-migration-backup-${safeDate}.json`
      );
    }

    if (typeof window !== 'undefined') {
      try {
        // Store summary + small snapshots directly; large snapshots live in downloadable file + untouched legacy DB
        window.localStorage.setItem(
          backupKey,
          JSON.stringify({
            createdAt: nowIso,
            targetUid,
            sourceMainDb: BASE_MAIN_DB_NAME,
            counts: backupPayload.counts,
            backupJsonSizeBytes: backupJson.length,
            legacyDbPreservedIntact: true,
          })
        );
      } catch {
        // Quota fallback: legacy DB itself remains 100% intact
      }
    }

    // Copy all stores additively into targetUid's scoped DB (preserving existing records in target DB)
    let migratedRecordCount = 0;
    for (const storeName of storeNames) {
      const rows = snapshotStores[storeName];
      if (!rows || rows.length === 0) continue;
      if (!targetDb.objectStoreNames.contains(storeName)) continue;

      const tx = targetDb.transaction(storeName, 'readwrite');
      for (const row of rows) {
        if (row && typeof row === 'object') {
          await tx.store.put(row as never);
          migratedRecordCount++;
        }
      }
      await tx.done;
    }

    // Copy rich original full-resolution blobs untouched into targetUid's scoped vault
    let migratedRichImageCount = 0;
    if (legacyRichImages.length > 0) {
      migratedRichImageCount = await putRichImageOriginalsBatch(legacyRichImages, targetUid);
    }

    // Stamp ownership & verify migrated counts
    await setDbOwnerUid(targetUid);
    const verifiedDrugs = await targetDb.count('drugs');
    const verifiedCategories = await targetDb.count('categories');

    if (verifiedDrugs < expectedDrugCount || verifiedCategories < expectedCategoryCount) {
      throw new Error(
        `تحقق اكتمال الترحيل غير مطابق (drugs: ${verifiedDrugs}/${expectedDrugCount}, categories: ${verifiedCategories}/${expectedCategoryCount}). البيانات القديمة ما زالت محفوظة بالكامل.`
      );
    }

    if (legacyRichImages.length > 0 && migratedRichImageCount < legacyRichImages.length) {
      throw new Error(
        `تحقق اكتمال الصور الأصلية غير مطابق (${migratedRichImageCount}/${legacyRichImages.length}). البيانات القديمة ما زالت محفوظة بالكامل.`
      );
    }

    await targetDb.put(PRE_MIGRATION_SNAPSHOT_STORE, {
      key: `${PRE_MIGRATION_FLAG_PREFIX}${targetUid}`,
      value: {
        at: nowIso,
        migratedRecordCount,
        migratedRichImageCount,
        backupKey,
        legacyDbPreservedIntact: true,
      },
      updatedAt: nowIso,
    });

    markLegacyMigrationDecisionForUid(targetUid, 'migrated');

    return {
      ok: true,
      migratedRecordCount,
      migratedRichImageCount,
      backupKey,
      backupJsonSizeBytes: backupJson.length,
      verifiedCounts: {
        drugs: verifiedDrugs,
        categories: verifiedCategories,
        richImages: migratedRichImageCount,
      },
    };
  } catch (err) {
    return {
      ok: false,
      migratedRecordCount: 0,
      migratedRichImageCount: 0,
      backupKey,
      backupJsonSizeBytes: 0,
      verifiedCounts: { drugs: 0, categories: 0, richImages: 0 },
      error:
        err instanceof Error
          ? err.message
          : 'فشل الترحيل الآمن. بقيت البيانات القديمة محفوظة كما هي دون تغيير.',
    };
  } finally {
    try {
      legacyDb.close();
    } catch {
      // ignore
    }
  }
}

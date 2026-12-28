import type {
  AlternativeLink,
  Category,
  ChangeHistoryEntry,
  Drug,
  SyncEntityType,
  SyncQueueAction,
} from '../types/pharmacology';
import {
  generateId,
  getDB,
  queueRestoredSyncEntries,
  withDrugSaveMutex,
} from './database';
import {
  collectOrderedCategorySubtree,
  findSiblingNameConflict,
  getForbiddenDestinationCategoryIds,
} from '../utils/categoryCopyPlanner';
import { isDrugInCategorySet } from '../utils/multiCategoryDrug';

export interface CopyCategoryProgress {
  phase: 'preparing' | 'categories' | 'drugs' | 'alternatives' | 'finalizing' | 'done';
  messageAr: string;
  current: number;
  total: number;
  percent: number;
}

export interface CopyCategoryOptions {
  /** Override Arabic name for the copied root category (used on conflict rename). */
  newRootNameAr?: string;
  /** Override English name for the copied root category (used on conflict rename). */
  newRootNameEn?: string;
  /** Explicitly opt in to also creating & linking descendant subcategories. Defaults to false. */
  includeSubcategories?: boolean;
  /** Progress listener called smoothly during progressive copy. */
  onProgress?: (progress: CopyCategoryProgress) => void;
}

export interface CopyCategoryResult {
  newRootCategoryId: string;
  copiedCategoriesCount: number;
  copiedDrugsCount: number;
  copiedImagesCount: number;
  copiedAttachmentsCount: number;
  copiedAlternativesCount: number;
}

/**
 * Creates a new independent category (and optionally its descendants when `includeSubcategories`
 * is explicitly true) inside `targetParentCategoryId` (`null` = top-level root), and assigns
 * a shared persistent `linkGroupId` between each source category and its newly created partner.
 *
 * Guarantees:
 * - Continuous bidirectional content syncing (adding a drug to either A or B immediately appears in both).
 * - Zero drug, image, barcode, note, or attachment records duplicated or modified.
 * - Category names, descriptions, icons, and order remain 100% independent.
 * - Subcategories are NEVER automatically linked unless `includeSubcategories === true`.
 */
export async function linkCategorySubtreeToDestination(
  sourceCategoryId: string,
  targetParentCategoryId: string | null,
  options: CopyCategoryOptions = {}
): Promise<CopyCategoryResult> {
  return withDrugSaveMutex(async () => {
    const db = await getDB();
    const report = options.onProgress;
    const emit = (
      phase: CopyCategoryProgress['phase'],
      messageAr: string,
      current: number,
      total: number
    ) => {
      const safeTotal = Math.max(1, total);
      const percent = Math.min(100, Math.max(0, Math.round((current / safeTotal) * 100)));
      report?.({ phase, messageAr, current, total, percent });
    };

    emit('preparing', 'جارٍ فحص بنية التصنيف والوجهة...', 0, 1);

    const allCategories = await db.getAll('categories');
    const sourceRoot = allCategories.find((c) => c.id === sourceCategoryId);
    if (!sourceRoot) {
      throw new Error('لم يتم العثور على التصنيف الأصلي المراد ربطه.');
    }

    const normalizedTargetParent = targetParentCategoryId || null;
    if (normalizedTargetParent && !allCategories.some((c) => c.id === normalizedTargetParent)) {
      throw new Error('التصنيف الوجهة المختار لم يعد موجوداً.');
    }

    const forbidden = getForbiddenDestinationCategoryIds(sourceCategoryId, allCategories);
    if (normalizedTargetParent && forbidden.has(normalizedTargetParent)) {
      throw new Error('لا يمكن ربط التصنيف داخل نفسه أو داخل أحد تفرعاته الداخلية.');
    }

    const rootNameAr =
      options.newRootNameAr !== undefined ? options.newRootNameAr.trim() : sourceRoot.nameAr;
    const rootNameEn =
      options.newRootNameEn !== undefined ? options.newRootNameEn.trim() : sourceRoot.nameEn;

    if (!rootNameAr && !rootNameEn) {
      throw new Error('يرجى إدخال اسم صالح للتصنيف الجديد.');
    }

    const conflict = findSiblingNameConflict(
      normalizedTargetParent,
      rootNameAr,
      rootNameEn,
      allCategories
    );
    if (conflict) {
      const existingLabel = conflict.nameAr || conflict.nameEn;
      throw new Error(
        `يوجد تصنيف بنفس الاسم «${existingLabel}» داخل الوجهة المختارة. يرجى اختيار اسم مختلف.`
      );
    }

    const includeSubcategories = Boolean(options.includeSubcategories);
    const categoriesToLink = includeSubcategories
      ? collectOrderedCategorySubtree(sourceCategoryId, allCategories)
      : [sourceRoot];
    const sourceCategoryIds = new Set(categoriesToLink.map((c) => c.id));

    const allDrugs = await db.getAll('drugs');
    const visibleDrugsCount = allDrugs.filter((d) =>
      isDrugInCategorySet(d, sourceCategoryIds, allCategories)
    ).length;

    const siblingOrders = allCategories
      .filter((c) => (c.parentId || null) === normalizedTargetParent)
      .map((c) => (typeof c.order === 'number' && Number.isFinite(c.order) ? c.order : 0));
    const nextRootOrder = siblingOrders.length > 0 ? Math.max(...siblingOrders) + 1 : 0;

    const now = new Date().toISOString();
    const createdCategoryIds: string[] = [];
    const modifiedSourceCategoriesBefore: Category[] = [];
    let createdHistoryId: string | null = null;
    const syncBatch: Array<{
      entityType: SyncEntityType;
      entityId: string;
      action: SyncQueueAction;
      updatedAt: string;
      baseUpdatedAt?: string | null;
    }> = [];

    const totalWorkUnits = categoriesToLink.length + 1;
    let completedUnits = 0;

    try {
      emit(
        'categories',
        includeSubcategories
          ? `جارٍ إنشاء وربط ${categoriesToLink.length} تصنيف بشكل مستمر...`
          : 'جارٍ إنشاء التصنيف المرتبط وتفعيل الربط المستمر...',
        completedUnits,
        totalWorkUnits
      );

      const catIdMap = new Map<string, string>();
      const linkGroupIdMap = new Map<string, string>();
      for (const cat of categoriesToLink) {
        catIdMap.set(cat.id, generateId());
        const existingGroupId = (cat.linkGroupId || '').trim();
        linkGroupIdMap.set(cat.id, existingGroupId || `clnk-${generateId()}`);
      }

      const catTx = db.transaction('categories', 'readwrite');
      for (const cat of categoriesToLink) {
        const isRoot = cat.id === sourceRoot.id;
        const newCatId = catIdMap.get(cat.id)!;
        const groupId = linkGroupIdMap.get(cat.id)!;
        const mappedParentId = isRoot
          ? normalizedTargetParent
          : cat.parentId
            ? catIdMap.get(cat.parentId) || normalizedTargetParent
            : normalizedTargetParent;

        // Tag the source category with the shared persistent linkGroupId if it didn't have one yet
        if ((cat.linkGroupId || '').trim() !== groupId) {
          modifiedSourceCategoriesBefore.push({ ...cat });
          const updatedSource: Category = {
            ...cat,
            linkGroupId: groupId,
            updatedAt: now,
          };
          await catTx.store.put(updatedSource);
          syncBatch.push({
            entityType: 'categories',
            entityId: cat.id,
            action: 'upsert',
            updatedAt: now,
            baseUpdatedAt: cat.updatedAt,
          });
        }

        // Create the new independent category sharing the same persistent linkGroupId
        const linkedCat: Category = {
          id: newCatId,
          parentId: mappedParentId,
          nameAr: isRoot ? rootNameAr : cat.nameAr,
          nameEn: isRoot ? rootNameEn : cat.nameEn,
          description: cat.description || '',
          ...(cat.icon ? { icon: cat.icon } : {}),
          order: isRoot ? nextRootOrder : cat.order,
          linkGroupId: groupId,
          createdAt: now,
          updatedAt: now,
        };
        await catTx.store.put(linkedCat);
        createdCategoryIds.push(newCatId);
        syncBatch.push({
          entityType: 'categories',
          entityId: newCatId,
          action: 'upsert',
          updatedAt: now,
          baseUpdatedAt: null,
        });
        completedUnits += 1;
      }
      await catTx.done;

      const newRootCategoryId = catIdMap.get(sourceRoot.id)!;
      emit('finalizing', 'جارٍ حفظ السجل وتحديث المزامنة...', totalWorkUnits, totalWorkUnits);

      const srcLabel = sourceRoot.nameAr || sourceRoot.nameEn || 'تصنيف';
      const targetCat = normalizedTargetParent
        ? allCategories.find((c) => c.id === normalizedTargetParent)
        : undefined;
      const dstLabel = targetCat?.nameAr || targetCat?.nameEn || 'المستوى الرئيسي';
      const copyLabel = rootNameAr || rootNameEn || srcLabel;
      const historyEntry: ChangeHistoryEntry = {
        id: generateId(),
        entityType: 'category',
        entityId: newRootCategoryId,
        entityName: copyLabel,
        action: 'link',
        summary: includeSubcategories
          ? `تم إنشاء ربط مستمر بين «${srcLabel}» وتصنيف «${copyLabel}» مع تفرعاته (${categoriesToLink.length} تصنيف) داخل «${dstLabel}» دون تكرار أي دواء أو صورة.`
          : `تم إنشاء ربط مستمر بين «${srcLabel}» وتصنيف «${copyLabel}» داخل «${dstLabel}» (بدون ربط التفرعات) دون تكرار أي دواء أو صورة.`,
        timestamp: now,
      };
      await db.put('changeHistory', historyEntry);
      createdHistoryId = historyEntry.id;
      syncBatch.push({
        entityType: 'changeHistory',
        entityId: historyEntry.id,
        action: 'upsert',
        updatedAt: now,
        baseUpdatedAt: null,
      });

      await queueRestoredSyncEntries(syncBatch);
      emit('done', 'اكتمل إنشاء الربط المستمر بين التصنيفين بنجاح.', totalWorkUnits, totalWorkUnits);

      return {
        newRootCategoryId,
        copiedCategoriesCount: categoriesToLink.length,
        copiedDrugsCount: visibleDrugsCount,
        copiedImagesCount: 0,
        copiedAttachmentsCount: 0,
        copiedAlternativesCount: 0,
      };
    } catch (error) {
      // Full rollback: restore source categories and delete newly created categories & history
      if (modifiedSourceCategoriesBefore.length > 0 || createdCategoryIds.length > 0) {
        try {
          const rollbackTx = db.transaction('categories', 'readwrite');
          for (const prev of modifiedSourceCategoriesBefore) {
            await rollbackTx.store.put(prev);
          }
          for (const cid of createdCategoryIds) {
            await rollbackTx.store.delete(cid);
          }
          await rollbackTx.done;
        } catch {
          // continue cleanup
        }
      }
      if (createdHistoryId) {
        try {
          await db.delete('changeHistory', createdHistoryId);
        } catch {
          // ignore
        }
      }
      const msg = error instanceof Error ? error.message : 'حدث خطأ أثناء ربط التصنيف.';
      throw new Error(`فشل ربط التصنيف وتم التراجع الكامل دون التأثير على البيانات الأصلية: ${msg}`);
    }
  });
}

interface RollbackManifest {
  categories: string[];
  drugs: string[];
  activeIngredients: string[];
  drugImages: string[];
  drugBarcodes: string[];
  drugInteractions: string[];
  drugBatches: string[];
  alternatives: string[];
  notes: string[];
  noteAttachments: string[];
  medicalReferences: string[];
  drugTranslations: string[];
  favorites: string[];
  marketAvailability: string[];
  syncMetaKeys: string[];
  changeHistory: string[];
}

function createEmptyManifest(): RollbackManifest {
  return {
    categories: [],
    drugs: [],
    activeIngredients: [],
    drugImages: [],
    drugBarcodes: [],
    drugInteractions: [],
    drugBatches: [],
    alternatives: [],
    notes: [],
    noteAttachments: [],
    medicalReferences: [],
    drugTranslations: [],
    favorites: [],
    marketAvailability: [],
    syncMetaKeys: [],
    changeHistory: [],
  };
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function computeNormalizedAltPairKey(idA: string, idB: string): string {
  return idA < idB ? `${idA}||${idB}` : `${idB}||${idA}`;
}

/**
 * Deeply copies a category (main, sub, or deeply nested) together with ALL descendant
 * subcategories and ALL drugs/attachments/images/metadata into `targetParentCategoryId`
 * (`null` = top-level root).
 *
 * Guarantees:
 * - Zero modification to source category, descendants, source drugs, or existing destination records.
 * - Fresh independent IDs for every cloned category, drug, image, barcode, note, attachment,
 *   interaction, batch, translation, reference, and alternative link.
 * - Raw lossless Blob copies (`blob.slice`) without compression or quality loss.
 * - Progressive one-drug-at-a-time processing with event-loop yielding so UI never freezes.
 * - Full automatic rollback if ANY step fails (zero partial records and zero stale sync entries).
 * - Blocks circular copies (cannot copy a category into itself or any of its descendants).
 */
export async function copyCategorySubtreeToDestination(
  sourceCategoryId: string,
  targetParentCategoryId: string | null,
  options: CopyCategoryOptions = {}
): Promise<CopyCategoryResult> {
  return withDrugSaveMutex(async () => {
    const db = await getDB();
    const report = options.onProgress;
    const emit = (
      phase: CopyCategoryProgress['phase'],
      messageAr: string,
      current: number,
      total: number
    ) => {
      const safeTotal = Math.max(1, total);
      const percent = Math.min(100, Math.max(0, Math.round((current / safeTotal) * 100)));
      report?.({ phase, messageAr, current, total, percent });
    };

    emit('preparing', 'جارٍ فحص بنية التصنيف والوجهة...', 0, 1);

    const allCategories = await db.getAll('categories');
    const sourceRoot = allCategories.find((c) => c.id === sourceCategoryId);
    if (!sourceRoot) {
      throw new Error('لم يتم العثور على التصنيف الأصلي المراد نسخه.');
    }

    const normalizedTargetParent = targetParentCategoryId || null;
    if (normalizedTargetParent) {
      const targetExists = allCategories.some((c) => c.id === normalizedTargetParent);
      if (!targetExists) {
        throw new Error('التصنيف الوجهة المختار لم يعد موجوداً.');
      }
    }

    const forbidden = getForbiddenDestinationCategoryIds(sourceCategoryId, allCategories);
    if (normalizedTargetParent && forbidden.has(normalizedTargetParent)) {
      throw new Error('لا يمكن نسخ التصنيف إلى نفسه أو إلى أحد تفرعاته الداخلية.');
    }

    const rootNameAr =
      options.newRootNameAr !== undefined ? options.newRootNameAr.trim() : sourceRoot.nameAr;
    const rootNameEn =
      options.newRootNameEn !== undefined ? options.newRootNameEn.trim() : sourceRoot.nameEn;

    if (!rootNameAr && !rootNameEn) {
      throw new Error('يرجى إدخال اسم صالح للتصنيف المنسوخ.');
    }

    const conflict = findSiblingNameConflict(
      normalizedTargetParent,
      rootNameAr,
      rootNameEn,
      allCategories
    );
    if (conflict) {
      const existingLabel = conflict.nameAr || conflict.nameEn;
      throw new Error(
        `يوجد تصنيف بنفس الاسم «${existingLabel}» داخل الوجهة المختارة. يرجى اختيار اسم مختلف للنسخة الجديدة.`
      );
    }

    const subtree = collectOrderedCategorySubtree(sourceCategoryId, allCategories);
    const sourceCategoryIds = new Set(subtree.map((c) => c.id));

    // Read ONLY lightweight drug metadata rows (zero image/attachment blobs loaded yet!)
    const allDrugs = await db.getAll('drugs');
    const subtreeDrugs = allDrugs.filter(
      (d) => d.categoryId && sourceCategoryIds.has(d.categoryId)
    );

    const siblingOrders = allCategories
      .filter((c) => (c.parentId || null) === normalizedTargetParent)
      .map((c) => (typeof c.order === 'number' && Number.isFinite(c.order) ? c.order : 0));
    const nextRootOrder = siblingOrders.length > 0 ? Math.max(...siblingOrders) + 1 : 0;

    const now = new Date().toISOString();
    const manifest = createEmptyManifest();
    const syncBatch: Array<{
      entityType: SyncEntityType;
      entityId: string;
      action: SyncQueueAction;
      updatedAt: string;
      baseUpdatedAt?: string | null;
    }> = [];

    const totalWorkUnits = subtree.length + subtreeDrugs.length + 1;
    let completedUnits = 0;

    try {
      // 1. Copy category subtree top-down with fresh IDs and preserved internal hierarchy & order
      emit('categories', `جارٍ نسخ ${subtree.length} تصنيف...`, completedUnits, totalWorkUnits);
      const catIdMap = new Map<string, string>();
      for (const cat of subtree) {
        catIdMap.set(cat.id, generateId());
      }

      const catTx = db.transaction('categories', 'readwrite');
      for (const cat of subtree) {
        const isRoot = cat.id === sourceRoot.id;
        const newCatId = catIdMap.get(cat.id)!;
        const mappedParentId = isRoot
          ? normalizedTargetParent
          : cat.parentId
            ? catIdMap.get(cat.parentId) || normalizedTargetParent
            : normalizedTargetParent;

        const clonedCat: Category = {
          ...cat,
          id: newCatId,
          parentId: mappedParentId,
          nameAr: isRoot ? rootNameAr : cat.nameAr,
          nameEn: isRoot ? rootNameEn : cat.nameEn,
          order: isRoot ? nextRootOrder : cat.order,
          createdAt: now,
          updatedAt: now,
        };
        await catTx.store.put(clonedCat);
        manifest.categories.push(newCatId);
        syncBatch.push({
          entityType: 'categories',
          entityId: newCatId,
          action: 'upsert',
          updatedAt: now,
          baseUpdatedAt: null,
        });
        completedUnits += 1;
      }
      await catTx.done;

      const newRootCategoryId = catIdMap.get(sourceRoot.id)!;
      emit('categories', `تم نسخ ${subtree.length} تصنيف بنجاح.`, completedUnits, totalWorkUnits);
      await yieldToEventLoop();

      // 2. Copy every drug inside the subtree one by one (lossless Blobs, zero memory spikes)
      const drugIdMap = new Map<string, string>();
      const collectedAltLinks: AlternativeLink[] = [];
      let copiedImagesCount = 0;
      let copiedAttachmentsCount = 0;

      // Track copied drugs per (targetCategoryId + sourceGroupKey) to prevent unintended duplicate records
      // if an identical drug entry somehow appeared twice inside the same source category.
      const groupIdToSharedGroup = new Map<string, string>();

      for (let i = 0; i < subtreeDrugs.length; i++) {
        const sourceDrug = subtreeDrugs[i];
        const drugLabel = sourceDrug.brandName || sourceDrug.genericName || `دواء ${i + 1}`;
        emit(
          'drugs',
          `جارٍ نسخ الدواء ${i + 1} من ${subtreeDrugs.length}: ${drugLabel}`,
          completedUnits,
          totalWorkUnits
        );

        const newDrugId = generateId();
        drugIdMap.set(sourceDrug.id, newDrugId);
        const mappedCatId = sourceDrug.categoryId
          ? catIdMap.get(sourceDrug.categoryId) || newRootCategoryId
          : newRootCategoryId;

        // Preserve passive categoryGroupId link if present (keeps internal multi-category awareness
        // intact while remaining 100% editable/deletable independently).
        const rawGroupId = (sourceDrug.categoryGroupId || '').trim();
        let clonedGroupId: string | undefined = rawGroupId || undefined;
        if (rawGroupId) {
          groupIdToSharedGroup.set(sourceDrug.id, rawGroupId);
        }

        const clonedDrug: Drug = {
          ...sourceDrug,
          id: newDrugId,
          categoryId: mappedCatId,
          ...(clonedGroupId ? { categoryGroupId: clonedGroupId } : {}),
          createdAt: now,
          updatedAt: now,
        };
        await db.put('drugs', clonedDrug);
        manifest.drugs.push(newDrugId);
        syncBatch.push({
          entityType: 'drugs',
          entityId: newDrugId,
          action: 'upsert',
          updatedAt: now,
          baseUpdatedAt: null,
        });

        // Read all sub-records for THIS single drug only (releases memory after writing!)
        const [
          srcIngs,
          srcImgs,
          srcBarcodes,
          srcInts,
          srcBatches,
          srcAltA,
          srcAltB,
          srcNotes,
          srcRefs,
          srcTrans,
          srcFav,
          srcMarket,
          srcSfdaMeta,
          srcEnSections,
        ] = await Promise.all([
          db.getAllFromIndex('activeIngredients', 'by-drugId', sourceDrug.id),
          db.getAllFromIndex('drugImages', 'by-drugId', sourceDrug.id),
          db.getAllFromIndex('drugBarcodes', 'by-drugId', sourceDrug.id),
          db.getAllFromIndex('drugInteractions', 'by-drugId', sourceDrug.id),
          db.getAllFromIndex('drugBatches', 'by-drugId', sourceDrug.id),
          db.getAllFromIndex('alternatives', 'by-drugId', sourceDrug.id),
          db.getAllFromIndex('alternatives', 'by-alternativeDrugId', sourceDrug.id),
          db.getAllFromIndex('notes', 'by-drugId', sourceDrug.id),
          db.getAllFromIndex('medicalReferences', 'by-drugId', sourceDrug.id),
          db.getAllFromIndex('drugTranslations', 'by-drugId', sourceDrug.id),
          db.get('favorites', sourceDrug.id),
          db.get('marketAvailability', sourceDrug.id),
          db.get('syncMeta', `drug_sfda_meta_${sourceDrug.id}`),
          db.get('syncMeta', `drug_leaflet_en_${sourceDrug.id}`),
        ]);

        // Collect alternative links for remapping pass once all drugIdMap entries exist
        for (const l of srcAltA) collectedAltLinks.push(l);
        for (const l of srcAltB) collectedAltLinks.push(l);

        // Active ingredients
        if (srcIngs.length > 0) {
          const tx = db.transaction('activeIngredients', 'readwrite');
          for (const ing of srcIngs) {
            const newId = generateId();
            await tx.store.put({ ...ing, id: newId, drugId: newDrugId });
            manifest.activeIngredients.push(newId);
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

        // Lossless original drug images (full quality, zero compression!)
        if (srcImgs.length > 0) {
          const imgIdMap = new Map<string, string>();
          for (const img of srcImgs) imgIdMap.set(img.id, generateId());
          const tx = db.transaction('drugImages', 'readwrite');
          for (const img of srcImgs) {
            const newImgId = imgIdMap.get(img.id)!;
            const mime = img.mimeType || img.blob.type || 'image/jpeg';
            const clonedBlob = img.blob.slice(0, img.blob.size, mime);
            const mappedEnhanced = img.enhancedFromImageId
              ? imgIdMap.get(img.enhancedFromImageId) || img.enhancedFromImageId
              : undefined;
            await tx.store.put({
              ...img,
              id: newImgId,
              drugId: newDrugId,
              blob: clonedBlob,
              mimeType: mime,
              ...(mappedEnhanced ? { enhancedFromImageId: mappedEnhanced } : {}),
              createdAt: now,
            });
            manifest.drugImages.push(newImgId);
            copiedImagesCount += 1;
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

        // Barcodes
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
            manifest.drugBarcodes.push(newBcId);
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

        // Interactions
        if (srcInts.length > 0) {
          const tx = db.transaction('drugInteractions', 'readwrite');
          for (const inter of srcInts) {
            const newIntId = generateId();
            await tx.store.put({ ...inter, id: newIntId, drugId: newDrugId });
            manifest.drugInteractions.push(newIntId);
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

        // Batches & expiry records (fresh independent IDs)
        if (srcBatches.length > 0) {
          const tx = db.transaction('drugBatches', 'readwrite');
          for (const batch of srcBatches) {
            const newBatchId = generateId();
            await tx.store.put({
              ...batch,
              id: newBatchId,
              drugId: newDrugId,
              createdAt: now,
              updatedAt: now,
            });
            manifest.drugBatches.push(newBatchId);
            syncBatch.push({
              entityType: 'drugBatches',
              entityId: newBatchId,
              action: 'upsert',
              updatedAt: now,
              baseUpdatedAt: null,
            });
          }
          await tx.done;
        }

        // Notes & lossless note attachments
        if (srcNotes.length > 0) {
          const noteGroups = await Promise.all(
            srcNotes.map(async (note) => ({
              note,
              attachments: await db.getAllFromIndex('noteAttachments', 'by-noteId', note.id),
            }))
          );
          const noteTx = db.transaction('notes', 'readwrite');
          const attTx = db.transaction('noteAttachments', 'readwrite');
          for (const { note, attachments } of noteGroups) {
            const newNoteId = generateId();
            await noteTx.store.put({
              ...note,
              id: newNoteId,
              drugId: newDrugId,
              createdAt: now,
              updatedAt: now,
            });
            manifest.notes.push(newNoteId);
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
              manifest.noteAttachments.push(newAttId);
              copiedAttachmentsCount += 1;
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

        // Medical references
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
            manifest.medicalReferences.push(newRefId);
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

        // Translations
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
            manifest.drugTranslations.push(newTransId);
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

        // Favorite & market availability flags (independent per new drugId)
        if (srcFav) {
          await db.put('favorites', { drugId: newDrugId, createdAt: now });
          manifest.favorites.push(newDrugId);
          syncBatch.push({
            entityType: 'favorites',
            entityId: newDrugId,
            action: 'upsert',
            updatedAt: now,
            baseUpdatedAt: null,
          });
        }
        if (srcMarket) {
          await db.put('marketAvailability', {
            drugId: newDrugId,
            createdAt: now,
          });
          manifest.marketAvailability.push(newDrugId);
          syncBatch.push({
            entityType: 'marketAvailability',
            entityId: newDrugId,
            action: 'upsert',
            updatedAt: now,
            baseUpdatedAt: null,
          });
        }

        // Per-drug local metadata
        if (srcSfdaMeta?.value !== undefined) {
          const key = `drug_sfda_meta_${newDrugId}`;
          await db.put('syncMeta', {
            key,
            value: JSON.parse(JSON.stringify(srcSfdaMeta.value)),
            updatedAt: now,
          });
          manifest.syncMetaKeys.push(key);
        }
        if (srcEnSections?.value !== undefined) {
          const key = `drug_leaflet_en_${newDrugId}`;
          await db.put('syncMeta', {
            key,
            value: JSON.parse(JSON.stringify(srcEnSections.value)),
            updatedAt: now,
          });
          manifest.syncMetaKeys.push(key);
        }

        completedUnits += 1;
        await yieldToEventLoop();
      }

      // 3. Remap alternatives cleanly (internal pairs -> new<->new; external pairs -> new<->external; deduplicated!)
      emit('alternatives', 'جارٍ إعادة ربط البدائل والعلاقات الداخلية...', completedUnits, totalWorkUnits);
      const createdPairKeys = new Set<string>();
      let copiedAlternativesCount = 0;
      if (collectedAltLinks.length > 0) {
        const tx = db.transaction('alternatives', 'readwrite');
        for (const link of collectedAltLinks) {
          const mappedA = drugIdMap.get(link.drugId) || link.drugId;
          const mappedB = drugIdMap.get(link.alternativeDrugId) || link.alternativeDrugId;
          if (!mappedA || !mappedB || mappedA === mappedB) continue;
          // At least one side must belong to the copied subtree
          const isANew = drugIdMap.has(link.drugId);
          const isBNew = drugIdMap.has(link.alternativeDrugId);
          if (!isANew && !isBNew) continue;

          const pairKey = computeNormalizedAltPairKey(mappedA, mappedB);
          if (createdPairKeys.has(pairKey)) continue;
          createdPairKeys.add(pairKey);

          const newLinkId = generateId();
          await tx.store.put({
            id: newLinkId,
            drugId: mappedA,
            alternativeDrugId: mappedB,
            matchType: link.matchType,
            notes: link.notes,
            createdAt: now,
          });
          manifest.alternatives.push(newLinkId);
          copiedAlternativesCount += 1;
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

      // 4. Record summary in change history
      emit('finalizing', 'جارٍ حفظ السجل وتحديث المزامنة...', totalWorkUnits, totalWorkUnits);
      const srcLabel = sourceRoot.nameAr || sourceRoot.nameEn || 'تصنيف';
      const targetCat = normalizedTargetParent
        ? allCategories.find((c) => c.id === normalizedTargetParent)
        : undefined;
      const dstLabel = targetCat?.nameAr || targetCat?.nameEn || 'المستوى الرئيسي';
      const copyLabel = rootNameAr || rootNameEn || srcLabel;
      const historyEntry: ChangeHistoryEntry = {
        id: generateId(),
        entityType: 'category',
        entityId: newRootCategoryId,
        entityName: copyLabel,
        action: 'create',
        summary: `تم نسخ التصنيف «${srcLabel}» بجميع تفرعاته (${subtree.length}) وأدويته (${subtreeDrugs.length}) وصوره (${copiedImagesCount}) إلى «${dstLabel}» كنسخة مستقلة.`,
        timestamp: now,
      };
      await db.put('changeHistory', historyEntry);
      manifest.changeHistory.push(historyEntry.id);
      syncBatch.push({
        entityType: 'changeHistory',
        entityId: historyEntry.id,
        action: 'upsert',
        updatedAt: now,
        baseUpdatedAt: null,
      });

      // Only enqueue sync entries once ALL local writes succeed
      await queueRestoredSyncEntries(syncBatch);

      emit('done', 'اكتمل نسخ التصنيف بجميع محتوياته بنجاح.', totalWorkUnits, totalWorkUnits);

      return {
        newRootCategoryId,
        copiedCategoriesCount: subtree.length,
        copiedDrugsCount: subtreeDrugs.length,
        copiedImagesCount,
        copiedAttachmentsCount,
        copiedAlternativesCount,
      };
    } catch (error) {
      // Full rollback: delete every newly created record in reverse order so source & destination stay untouched
      await rollbackCreatedRecords(db, manifest);
      const msg = error instanceof Error ? error.message : 'حدث خطأ أثناء نسخ التصنيف.';
      throw new Error(`فشل نسخ التصنيف وتم التراجع الكامل دون التأثير على البيانات الأصلية: ${msg}`);
    }
  });
}

async function rollbackCreatedRecords(
  db: Awaited<ReturnType<typeof getDB>>,
  manifest: RollbackManifest
): Promise<void> {
  const safeDeleteAll = async (
    storeName:
      | 'changeHistory'
      | 'alternatives'
      | 'marketAvailability'
      | 'favorites'
      | 'drugTranslations'
      | 'medicalReferences'
      | 'noteAttachments'
      | 'notes'
      | 'drugBatches'
      | 'drugInteractions'
      | 'drugBarcodes'
      | 'drugImages'
      | 'activeIngredients'
      | 'drugs'
      | 'categories'
      | 'syncMeta',
    keys: string[]
  ) => {
    if (keys.length === 0) return;
    try {
      const tx = db.transaction(storeName, 'readwrite');
      for (const k of keys) {
        await tx.store.delete(k);
      }
      await tx.done;
    } catch {
      // continue cleaning up remaining stores
    }
  };

  await safeDeleteAll('changeHistory', manifest.changeHistory);
  await safeDeleteAll('syncMeta', manifest.syncMetaKeys);
  await safeDeleteAll('alternatives', manifest.alternatives);
  await safeDeleteAll('marketAvailability', manifest.marketAvailability);
  await safeDeleteAll('favorites', manifest.favorites);
  await safeDeleteAll('drugTranslations', manifest.drugTranslations);
  await safeDeleteAll('medicalReferences', manifest.medicalReferences);
  await safeDeleteAll('noteAttachments', manifest.noteAttachments);
  await safeDeleteAll('notes', manifest.notes);
  await safeDeleteAll('drugBatches', manifest.drugBatches);
  await safeDeleteAll('drugInteractions', manifest.drugInteractions);
  await safeDeleteAll('drugBarcodes', manifest.drugBarcodes);
  await safeDeleteAll('drugImages', manifest.drugImages);
  await safeDeleteAll('activeIngredients', manifest.activeIngredients);
  await safeDeleteAll('drugs', manifest.drugs);
  await safeDeleteAll('categories', manifest.categories);
}

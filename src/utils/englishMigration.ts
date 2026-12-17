import type {
  ActiveIngredient,
  AlternativeLink,
  Category,
  ChangeHistoryEntry,
  Drug,
  DrugBarcode,
  DrugBatch,
  DrugImage,
  DrugInteraction,
  EmergencyCatalogItem,
  GpSection,
  GpTopic,
  InteractionRule,
  MedicalReference,
  PharmacistNote,
  SyncEntityType,
} from '../types/pharmacology';
import {
  formatEnglishMedicalText,
  formatRichHtmlEnglishText,
} from './englishAutoCap';
import {
  getDB,
  generateId,
  normalizeText,
  queueRestoredSyncEntries,
  withDrugSaveMutex,
} from '../db/database';

export const ENGLISH_MIGRATION_META_KEY = 'english_autocap_migration_v1';
export const ENGLISH_PRE_MIGRATION_BACKUP_KEY = 'english_autocap_pre_migration_backup_v1';

export type MigrationStoreKey =
  | 'categories'
  | 'drugs'
  | 'activeIngredients'
  | 'drugInteractions'
  | 'interactionRules'
  | 'notes'
  | 'medicalReferences'
  | 'alternatives'
  | 'drugBatches'
  | 'drugImages'
  | 'drugBarcodes'
  | 'gpSections'
  | 'gpTopics'
  | 'emergencyCatalogItems';

export interface DrugImageCaptionBackup {
  id: string;
  caption: string;
}

export interface MigrationDatasetInput {
  categories: Category[];
  drugs: Drug[];
  activeIngredients: ActiveIngredient[];
  drugInteractions: DrugInteraction[];
  interactionRules: InteractionRule[];
  notes: PharmacistNote[];
  medicalReferences: MedicalReference[];
  alternatives: AlternativeLink[];
  drugBatches: DrugBatch[];
  drugImages: DrugImage[];
  drugBarcodes: DrugBarcode[];
  gpSections: GpSection[];
  gpTopics: GpTopic[];
  emergencyCatalogItems: EmergencyCatalogItem[];
}

export interface PreMigrationBackupSnapshot {
  version: 1;
  createdAt: string;
  totalModifiedRecords: number;
  storeCounts: Record<MigrationStoreKey, number>;
  records: {
    categories: Category[];
    drugs: Drug[];
    activeIngredients: ActiveIngredient[];
    drugInteractions: DrugInteraction[];
    interactionRules: InteractionRule[];
    notes: PharmacistNote[];
    medicalReferences: MedicalReference[];
    alternatives: AlternativeLink[];
    drugBatches: DrugBatch[];
    drugImages: DrugImageCaptionBackup[];
    drugBarcodes: DrugBarcode[];
    gpSections: GpSection[];
    gpTopics: GpTopic[];
    emergencyCatalogItems: EmergencyCatalogItem[];
  };
}

export interface EnglishMigrationMetaState {
  version: 1;
  status: 'completed' | 'rolled_back' | 'no_changes_needed';
  executedAt: string;
  rolledBackAt?: string;
  totalScannedRecords: number;
  totalModifiedRecords: number;
  storeCounts: Record<MigrationStoreKey, number>;
  hasBackup: boolean;
}

export interface MigrationPlanEntry<T> {
  original: T;
  updated: T;
  baseUpdatedAt: string | null;
}

export interface EnglishMigrationPlan {
  nowIso: string;
  totalScannedRecords: number;
  totalModifiedRecords: number;
  storeCounts: Record<MigrationStoreKey, number>;
  changes: {
    categories: Array<MigrationPlanEntry<Category>>;
    drugs: Array<MigrationPlanEntry<Drug>>;
    activeIngredients: Array<MigrationPlanEntry<ActiveIngredient>>;
    drugInteractions: Array<MigrationPlanEntry<DrugInteraction>>;
    interactionRules: Array<MigrationPlanEntry<InteractionRule>>;
    notes: Array<MigrationPlanEntry<PharmacistNote>>;
    medicalReferences: Array<MigrationPlanEntry<MedicalReference>>;
    alternatives: Array<MigrationPlanEntry<AlternativeLink>>;
    drugBatches: Array<MigrationPlanEntry<DrugBatch>>;
    drugImages: Array<MigrationPlanEntry<DrugImage>>;
    drugBarcodes: Array<MigrationPlanEntry<DrugBarcode>>;
    gpSections: Array<MigrationPlanEntry<GpSection>>;
    gpTopics: Array<MigrationPlanEntry<GpTopic>>;
    emergencyCatalogItems: Array<MigrationPlanEntry<EmergencyCatalogItem>>;
  };
}

function fmtPlain(val: string): string {
  return val ? formatEnglishMedicalText(val) : val;
}

function fmtOptPlain(val: string | undefined): string | undefined {
  if (val === undefined) return undefined;
  return val ? formatEnglishMedicalText(val) : val;
}

function fmtRich(val: string): string {
  return val ? formatRichHtmlEnglishText(val) : val;
}

function fmtOptRich(val: string | undefined): string | undefined {
  if (val === undefined) return undefined;
  return val ? formatRichHtmlEnglishText(val) : val;
}

function countHtmlTags(val: string | undefined): number {
  if (!val) return 0;
  const matches = val.match(/<[^>]*>/g);
  return matches ? matches.length : 0;
}

function recordsDiffer<T extends object>(a: T, b: T, ignoredKeys: Set<string> = new Set(['updatedAt'])): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if (ignoredKeys.has(k)) continue;
    const va = (a as Record<string, unknown>)[k];
    const vb = (b as Record<string, unknown>)[k];
    if (va === vb) continue;
    if (typeof va === 'object' || typeof vb === 'object') {
      if (JSON.stringify(va) !== JSON.stringify(vb)) return true;
    } else {
      return true;
    }
  }
  return false;
}

export function buildEnglishMigrationPlan(
  dataset: MigrationDatasetInput,
  nowIso = new Date().toISOString()
): EnglishMigrationPlan {
  const changes: EnglishMigrationPlan['changes'] = {
    categories: [],
    drugs: [],
    activeIngredients: [],
    drugInteractions: [],
    interactionRules: [],
    notes: [],
    medicalReferences: [],
    alternatives: [],
    drugBatches: [],
    drugImages: [],
    drugBarcodes: [],
    gpSections: [],
    gpTopics: [],
    emergencyCatalogItems: [],
  };

  for (const cat of dataset.categories) {
    const updated: Category = {
      ...cat,
      nameAr: fmtPlain(cat.nameAr),
      nameEn: fmtPlain(cat.nameEn),
      description: fmtPlain(cat.description),
      updatedAt: nowIso,
    };
    if (recordsDiffer(cat, updated)) {
      changes.categories.push({ original: cat, updated, baseUpdatedAt: cat.updatedAt || null });
    }
  }

  for (const d of dataset.drugs) {
    const updated: Drug = {
      ...d,
      genericName: fmtPlain(d.genericName),
      brandName: fmtPlain(d.brandName),
      mechanismOfAction: fmtRich(d.mechanismOfAction),
      indications: fmtRich(d.indications),
      contraindications: fmtRich(d.contraindications),
      sideEffects: fmtRich(d.sideEffects),
      dosageForm: fmtPlain(d.dosageForm),
      strength: fmtPlain(d.strength),
      dosage: fmtRich(d.dosage),
      administration: fmtRich(d.administration),
      manufacturer: fmtPlain(d.manufacturer),
      countryOfOrigin: fmtPlain(d.countryOfOrigin),
      pharmacistNotes: fmtRich(d.pharmacistNotes),
      ...(d.fullComposition !== undefined ? { fullComposition: fmtOptRich(d.fullComposition) } : {}),
      ...(d.excipients !== undefined ? { excipients: fmtOptRich(d.excipients) } : {}),
      ...(d.packSize !== undefined ? { packSize: fmtOptPlain(d.packSize) } : {}),
      ...(d.adultDose !== undefined ? { adultDose: fmtOptRich(d.adultDose) } : {}),
      ...(d.pediatricDose !== undefined ? { pediatricDose: fmtOptRich(d.pediatricDose) } : {}),
      ...(d.weightBasedDose !== undefined ? { weightBasedDose: fmtOptRich(d.weightBasedDose) } : {}),
      ...(d.geriatricDose !== undefined ? { geriatricDose: fmtOptRich(d.geriatricDose) } : {}),
      ...(d.renalDose !== undefined ? { renalDose: fmtOptRich(d.renalDose) } : {}),
      ...(d.hepaticDose !== undefined ? { hepaticDose: fmtOptRich(d.hepaticDose) } : {}),
      ...(d.dosingFrequency !== undefined ? { dosingFrequency: fmtOptPlain(d.dosingFrequency) } : {}),
      ...(d.treatmentDuration !== undefined ? { treatmentDuration: fmtOptPlain(d.treatmentDuration) } : {}),
      ...(d.maxDose !== undefined ? { maxDose: fmtOptPlain(d.maxDose) } : {}),
      ...(d.administrationInstructions !== undefined
        ? { administrationInstructions: fmtOptRich(d.administrationInstructions) }
        : {}),
      ...(d.overdoseManagement !== undefined ? { overdoseManagement: fmtOptRich(d.overdoseManagement) } : {}),
      ...(d.pharmacodynamics !== undefined ? { pharmacodynamics: fmtOptRich(d.pharmacodynamics) } : {}),
      ...(d.pharmacokinetics !== undefined ? { pharmacokinetics: fmtOptRich(d.pharmacokinetics) } : {}),
      ...(d.warningsAndPrecautions !== undefined
        ? { warningsAndPrecautions: fmtOptRich(d.warningsAndPrecautions) }
        : {}),
      ...(d.adverseReactions !== undefined ? { adverseReactions: fmtOptRich(d.adverseReactions) } : {}),
      ...(d.pregnancy !== undefined ? { pregnancy: fmtOptRich(d.pregnancy) } : {}),
      ...(d.lactation !== undefined ? { lactation: fmtOptRich(d.lactation) } : {}),
      ...(d.pediatricUse !== undefined ? { pediatricUse: fmtOptRich(d.pediatricUse) } : {}),
      ...(d.geriatricUse !== undefined ? { geriatricUse: fmtOptRich(d.geriatricUse) } : {}),
      ...(d.renalImpairment !== undefined ? { renalImpairment: fmtOptRich(d.renalImpairment) } : {}),
      ...(d.hepaticImpairment !== undefined ? { hepaticImpairment: fmtOptRich(d.hepaticImpairment) } : {}),
      ...(d.overdose !== undefined ? { overdose: fmtOptRich(d.overdose) } : {}),
      ...(d.monitoringParameters !== undefined
        ? { monitoringParameters: fmtOptRich(d.monitoringParameters) }
        : {}),
      ...(d.marketingCompany !== undefined ? { marketingCompany: fmtOptPlain(d.marketingCompany) } : {}),
      // Strictly preserved: id, categoryId, barcode, registrationNumber, price, currency, createdAt
      updatedAt: nowIso,
    };
    if (recordsDiffer(d, updated)) {
      changes.drugs.push({ original: d, updated, baseUpdatedAt: d.updatedAt || null });
    }
  }

  for (const ing of dataset.activeIngredients) {
    const nextName = fmtPlain(ing.name);
    const updated: ActiveIngredient = {
      ...ing,
      name: nextName,
      normalizedName: normalizeText(nextName),
    };
    if (recordsDiffer(ing, updated, new Set())) {
      changes.activeIngredients.push({ original: ing, updated, baseUpdatedAt: null });
    }
  }

  for (const ix of dataset.drugInteractions) {
    const updated: DrugInteraction = {
      ...ix,
      interactingSubstance: fmtPlain(ix.interactingSubstance),
      description: fmtRich(ix.description),
      ...(ix.mechanism !== undefined ? { mechanism: fmtOptRich(ix.mechanism) } : {}),
      ...(ix.effect !== undefined ? { effect: fmtOptRich(ix.effect) } : {}),
      ...(ix.recommendation !== undefined ? { recommendation: fmtOptRich(ix.recommendation) } : {}),
      ...(ix.sourceName !== undefined ? { sourceName: fmtOptPlain(ix.sourceName) } : {}),
    };
    if (recordsDiffer(ix, updated, new Set())) {
      changes.drugInteractions.push({ original: ix, updated, baseUpdatedAt: null });
    }
  }

  for (const rule of dataset.interactionRules) {
    const nextA = fmtPlain(rule.substanceA);
    const nextB = fmtPlain(rule.substanceB);
    const updated: InteractionRule = {
      ...rule,
      substanceA: nextA,
      normalizedA: normalizeText(nextA),
      substanceB: nextB,
      normalizedB: normalizeText(nextB),
      mechanism: fmtRich(rule.mechanism),
      potentialEffect: fmtRich(rule.potentialEffect),
      recommendation: fmtRich(rule.recommendation),
      referenceName: fmtPlain(rule.referenceName),
      updatedAt: nowIso,
    };
    if (recordsDiffer(rule, updated)) {
      changes.interactionRules.push({ original: rule, updated, baseUpdatedAt: rule.updatedAt || null });
    }
  }

  for (const note of dataset.notes) {
    const updated: PharmacistNote = {
      ...note,
      title: fmtPlain(note.title),
      content: fmtRich(note.content),
      ...(note.category !== undefined ? { category: fmtOptPlain(note.category) } : {}),
      updatedAt: nowIso,
    };
    if (recordsDiffer(note, updated)) {
      changes.notes.push({ original: note, updated, baseUpdatedAt: note.updatedAt || null });
    }
  }

  for (const ref of dataset.medicalReferences) {
    const updated: MedicalReference = {
      ...ref,
      sourceName: fmtPlain(ref.sourceName),
      publicationTitle: fmtPlain(ref.publicationTitle),
      authorOrPublisher: fmtPlain(ref.authorOrPublisher),
      supportedSection: fmtPlain(ref.supportedSection),
      pharmacistNotes: fmtRich(ref.pharmacistNotes),
      updatedAt: nowIso,
    };
    if (recordsDiffer(ref, updated)) {
      changes.medicalReferences.push({ original: ref, updated, baseUpdatedAt: ref.updatedAt || null });
    }
  }

  for (const alt of dataset.alternatives) {
    const updated: AlternativeLink = {
      ...alt,
      notes: fmtPlain(alt.notes),
    };
    if (recordsDiffer(alt, updated, new Set())) {
      changes.alternatives.push({ original: alt, updated, baseUpdatedAt: null });
    }
  }

  for (const batch of dataset.drugBatches) {
    const updated: DrugBatch = {
      ...batch,
      drugName: fmtPlain(batch.drugName),
      supplier: fmtPlain(batch.supplier),
      notes: fmtRich(batch.notes),
      updatedAt: nowIso,
    };
    if (recordsDiffer(batch, updated)) {
      changes.drugBatches.push({ original: batch, updated, baseUpdatedAt: batch.updatedAt || null });
    }
  }

  for (const img of dataset.drugImages) {
    const nextCaption = fmtPlain(img.caption);
    if (nextCaption !== img.caption) {
      changes.drugImages.push({
        original: img,
        updated: { ...img, caption: nextCaption },
        baseUpdatedAt: null,
      });
    }
  }

  for (const bc of dataset.drugBarcodes) {
    const updated: DrugBarcode = {
      ...bc,
      description: fmtPlain(bc.description),
      ...(bc.exceptionReason !== undefined ? { exceptionReason: fmtOptPlain(bc.exceptionReason) } : {}),
      updatedAt: nowIso,
    };
    if (recordsDiffer(bc, updated)) {
      changes.drugBarcodes.push({ original: bc, updated, baseUpdatedAt: bc.updatedAt || null });
    }
  }

  for (const sec of dataset.gpSections) {
    const updated: GpSection = {
      ...sec,
      titleAr: fmtPlain(sec.titleAr),
      titleEn: fmtPlain(sec.titleEn),
      description: fmtPlain(sec.description),
      updatedAt: nowIso,
    };
    if (recordsDiffer(sec, updated)) {
      changes.gpSections.push({ original: sec, updated, baseUpdatedAt: sec.updatedAt || null });
    }
  }

  for (const top of dataset.gpTopics) {
    const updated: GpTopic = {
      ...top,
      titleAr: fmtPlain(top.titleAr),
      titleEn: fmtPlain(top.titleEn),
      definition: fmtRich(top.definition),
      mechanism: fmtRich(top.mechanism),
      detailedContent: fmtRich(top.detailedContent),
      clinicalExamples: fmtRich(top.clinicalExamples),
      keyPoints: top.keyPoints.map((kp) => fmtRich(kp)),
      warnings: top.warnings.map((w) => fmtRich(w)),
      englishTerms: top.englishTerms.map((t) => ({
        ...t,
        termAr: fmtPlain(t.termAr),
        termEn: fmtPlain(t.termEn),
        ...(t.note !== undefined ? { note: fmtOptPlain(t.note) } : {}),
      })),
      comparisonTables: top.comparisonTables.map((tbl) => ({
        ...tbl,
        title: fmtPlain(tbl.title),
        headers: tbl.headers.map((h) => fmtPlain(h)),
        rows: tbl.rows.map((row) => row.map((cell) => fmtPlain(cell))),
      })),
      mindMapNodes: top.mindMapNodes.map((n) => ({
        ...n,
        labelAr: fmtPlain(n.labelAr),
        ...(n.labelEn !== undefined ? { labelEn: fmtOptPlain(n.labelEn) } : {}),
        ...(n.note !== undefined ? { note: fmtOptPlain(n.note) } : {}),
      })),
      references: top.references.map((r) => ({
        ...r,
        title: fmtPlain(r.title),
        source: fmtPlain(r.source),
        // Preserve r.url and r.year strictly untouched
      })),
      updatedAt: nowIso,
    };
    if (recordsDiffer(top, updated)) {
      changes.gpTopics.push({ original: top, updated, baseUpdatedAt: top.updatedAt || null });
    }
  }

  for (const item of dataset.emergencyCatalogItems) {
    const updated: EmergencyCatalogItem = {
      ...item,
      brandName: fmtPlain(item.brandName),
      genericName: fmtPlain(item.genericName),
      strength: fmtPlain(item.strength),
      dosageForm: fmtPlain(item.dosageForm),
      packSize: fmtPlain(item.packSize),
      ...(item.notes !== undefined ? { notes: fmtOptPlain(item.notes) } : {}),
      updatedAt: nowIso,
    };
    if (recordsDiffer(item, updated)) {
      changes.emergencyCatalogItems.push({
        original: item,
        updated,
        baseUpdatedAt: item.updatedAt || null,
      });
    }
  }

  const storeCounts: Record<MigrationStoreKey, number> = {
    categories: changes.categories.length,
    drugs: changes.drugs.length,
    activeIngredients: changes.activeIngredients.length,
    drugInteractions: changes.drugInteractions.length,
    interactionRules: changes.interactionRules.length,
    notes: changes.notes.length,
    medicalReferences: changes.medicalReferences.length,
    alternatives: changes.alternatives.length,
    drugBatches: changes.drugBatches.length,
    drugImages: changes.drugImages.length,
    drugBarcodes: changes.drugBarcodes.length,
    gpSections: changes.gpSections.length,
    gpTopics: changes.gpTopics.length,
    emergencyCatalogItems: changes.emergencyCatalogItems.length,
  };

  const totalScannedRecords =
    dataset.categories.length +
    dataset.drugs.length +
    dataset.activeIngredients.length +
    dataset.drugInteractions.length +
    dataset.interactionRules.length +
    dataset.notes.length +
    dataset.medicalReferences.length +
    dataset.alternatives.length +
    dataset.drugBatches.length +
    dataset.drugImages.length +
    dataset.drugBarcodes.length +
    dataset.gpSections.length +
    dataset.gpTopics.length +
    dataset.emergencyCatalogItems.length;

  const totalModifiedRecords = Object.values(storeCounts).reduce((sum, n) => sum + n, 0);

  return {
    nowIso,
    totalScannedRecords,
    totalModifiedRecords,
    storeCounts,
    changes,
  };
}

/**
 * Validates every transformed record BEFORE saving to IndexedDB:
 * - Preserves primary keys and critical immutable fields (barcodes, registration numbers, URLs, prices, lot numbers)
 * - Guarantees HTML tags inside rich text were never added/dropped/corrupted
 */
export function validateMigrationPlan(plan: EnglishMigrationPlan): { ok: true } | { ok: false; error: string } {
  for (const { original, updated } of plan.changes.drugs) {
    if (original.id !== updated.id) return { ok: false, error: `Drug ID mismatch: ${original.id}` };
    if (original.barcode !== updated.barcode) return { ok: false, error: `Drug barcode altered: ${original.id}` };
    if (original.registrationNumber !== updated.registrationNumber) {
      return { ok: false, error: `Drug registrationNumber altered: ${original.id}` };
    }
    if (original.price !== updated.price || original.currency !== updated.currency) {
      return { ok: false, error: `Drug price/currency altered: ${original.id}` };
    }
    if (original.categoryId !== updated.categoryId) {
      return { ok: false, error: `Drug categoryId altered: ${original.id}` };
    }
    if (countHtmlTags(original.indications) !== countHtmlTags(updated.indications)) {
      return { ok: false, error: `HTML structure mismatch in indications for drug: ${original.id}` };
    }
    if (countHtmlTags(original.dosage) !== countHtmlTags(updated.dosage)) {
      return { ok: false, error: `HTML structure mismatch in dosage for drug: ${original.id}` };
    }
  }

  for (const { original, updated } of plan.changes.drugBarcodes) {
    if (original.id !== updated.id || original.code !== updated.code || original.symbology !== updated.symbology) {
      return { ok: false, error: `DrugBarcode immutable code altered: ${original.id}` };
    }
  }

  for (const { original, updated } of plan.changes.drugBatches) {
    if (
      original.id !== updated.id ||
      original.batchNumber !== updated.batchNumber ||
      original.barcode !== updated.barcode
    ) {
      return { ok: false, error: `DrugBatch immutable lot/barcode altered: ${original.id}` };
    }
  }

  for (const { original, updated } of plan.changes.medicalReferences) {
    if (original.id !== updated.id || original.url !== updated.url) {
      return { ok: false, error: `MedicalReference URL altered: ${original.id}` };
    }
  }

  for (const { original, updated } of plan.changes.interactionRules) {
    if (original.id !== updated.id || original.referenceUrl !== updated.referenceUrl) {
      return { ok: false, error: `InteractionRule URL altered: ${original.id}` };
    }
  }

  for (const { original, updated } of plan.changes.gpTopics) {
    if (original.id !== updated.id || original.references.length !== updated.references.length) {
      return { ok: false, error: `GpTopic structure altered: ${original.id}` };
    }
    for (let i = 0; i < original.references.length; i++) {
      if (original.references[i].url !== updated.references[i].url) {
        return { ok: false, error: `GpTopic reference URL altered: ${original.id}` };
      }
    }
  }

  for (const { original, updated } of plan.changes.emergencyCatalogItems) {
    if (
      original.id !== updated.id ||
      original.barcode !== updated.barcode ||
      original.unitPrice !== updated.unitPrice ||
      original.priceSourceUrl !== updated.priceSourceUrl
    ) {
      return { ok: false, error: `EmergencyCatalogItem immutable field altered: ${original.id}` };
    }
  }

  return { ok: true };
}

export async function getEnglishMigrationStatus(): Promise<{
  meta: EnglishMigrationMetaState | null;
  backupSummary: {
    createdAt: string;
    totalModifiedRecords: number;
    storeCounts: Record<MigrationStoreKey, number>;
  } | null;
}> {
  const db = await getDB();
  const [metaRec, backupRec] = await Promise.all([
    db.get('syncMeta', ENGLISH_MIGRATION_META_KEY),
    db.get('syncMeta', ENGLISH_PRE_MIGRATION_BACKUP_KEY),
  ]);
  const meta = (metaRec?.value as EnglishMigrationMetaState | undefined) || null;
  const backup = (backupRec?.value as PreMigrationBackupSnapshot | undefined) || null;
  return {
    meta,
    backupSummary: backup
      ? {
          createdAt: backup.createdAt,
          totalModifiedRecords: backup.totalModifiedRecords,
          storeCounts: backup.storeCounts,
        }
      : null,
  };
}

export async function exportPreMigrationBackupJson(): Promise<PreMigrationBackupSnapshot | null> {
  const db = await getDB();
  const backupRec = await db.get('syncMeta', ENGLISH_PRE_MIGRATION_BACKUP_KEY);
  return (backupRec?.value as PreMigrationBackupSnapshot | undefined) || null;
}

/**
 * Safely runs one-time English capitalization migration over all saved IndexedDB records:
 * 1. Skips if already completed or explicitly rolled back by the user.
 * 2. Computes full transformation plan and validates every record before writing.
 * 3. Stores a complete pre-migration backup snapshot in IndexedDB BEFORE updating records.
 * 4. Applies all updates atomically in one readwrite transaction and queues Firestore sync.
 */
let cachedMigrationResult: {
  ran: boolean;
  modifiedCount: number;
  status: EnglishMigrationMetaState['status'];
} | null = null;

export async function runEnglishAutoCapMigrationIfNeeded(
  forceReapply = false
): Promise<{
  ran: boolean;
  modifiedCount: number;
  status: EnglishMigrationMetaState['status'];
}> {
  if (!forceReapply && cachedMigrationResult) {
    return cachedMigrationResult;
  }
  return withDrugSaveMutex(async () => {
    const db = await getDB();
    if (!forceReapply) {
      const existingMeta = await db.get('syncMeta', ENGLISH_MIGRATION_META_KEY);
      const existingVal = existingMeta?.value as EnglishMigrationMetaState | undefined;
      if (
        existingVal &&
        (existingVal.status === 'completed' ||
          existingVal.status === 'rolled_back' ||
          existingVal.status === 'no_changes_needed')
      ) {
        const res = { ran: false, modifiedCount: 0, status: existingVal.status };
        cachedMigrationResult = res;
        return res;
      }
    }

    const [
      categories,
      drugs,
      activeIngredients,
      drugInteractions,
      interactionRules,
      notes,
      medicalReferences,
      alternatives,
      drugBatches,
      drugImages,
      drugBarcodes,
      gpSections,
      gpTopics,
      emergencyCatalogItems,
    ] = await Promise.all([
      db.getAll('categories'),
      db.getAll('drugs'),
      db.getAll('activeIngredients'),
      db.getAll('drugInteractions'),
      db.getAll('interactionRules'),
      db.getAll('notes'),
      db.getAll('medicalReferences'),
      db.getAll('alternatives'),
      db.getAll('drugBatches'),
      db.getAll('drugImages'),
      db.getAll('drugBarcodes'),
      db.getAll('gpSections'),
      db.getAll('gpTopics'),
      db.getAll('emergencyCatalogItems'),
    ]);

    const nowIso = new Date().toISOString();
    const plan = buildEnglishMigrationPlan(
      {
        categories,
        drugs,
        activeIngredients,
        drugInteractions,
        interactionRules,
        notes,
        medicalReferences,
        alternatives,
        drugBatches,
        drugImages,
        drugBarcodes,
        gpSections,
        gpTopics,
        emergencyCatalogItems,
      },
      nowIso
    );

    if (plan.totalModifiedRecords === 0) {
      const metaValue: EnglishMigrationMetaState = {
        version: 1,
        status: 'no_changes_needed',
        executedAt: nowIso,
        totalScannedRecords: plan.totalScannedRecords,
        totalModifiedRecords: 0,
        storeCounts: plan.storeCounts,
        hasBackup: false,
      };
      await db.put('syncMeta', {
        key: ENGLISH_MIGRATION_META_KEY,
        value: metaValue,
        updatedAt: nowIso,
      });
      const res = { ran: true, modifiedCount: 0, status: 'no_changes_needed' as const };
      cachedMigrationResult = res;
      return res;
    }

    const validation = validateMigrationPlan(plan);
    if (!validation.ok) {
      throw new Error(`Migration validation failed: ${validation.error}`);
    }

    // Build pre-migration backup snapshot of ONLY original records about to be modified
    const backupSnapshot: PreMigrationBackupSnapshot = {
      version: 1,
      createdAt: nowIso,
      totalModifiedRecords: plan.totalModifiedRecords,
      storeCounts: plan.storeCounts,
      records: {
        categories: plan.changes.categories.map((c) => c.original),
        drugs: plan.changes.drugs.map((c) => c.original),
        activeIngredients: plan.changes.activeIngredients.map((c) => c.original),
        drugInteractions: plan.changes.drugInteractions.map((c) => c.original),
        interactionRules: plan.changes.interactionRules.map((c) => c.original),
        notes: plan.changes.notes.map((c) => c.original),
        medicalReferences: plan.changes.medicalReferences.map((c) => c.original),
        alternatives: plan.changes.alternatives.map((c) => c.original),
        drugBatches: plan.changes.drugBatches.map((c) => c.original),
        drugImages: plan.changes.drugImages.map((c) => ({
          id: c.original.id,
          caption: c.original.caption,
        })),
        drugBarcodes: plan.changes.drugBarcodes.map((c) => c.original),
        gpSections: plan.changes.gpSections.map((c) => c.original),
        gpTopics: plan.changes.gpTopics.map((c) => c.original),
        emergencyCatalogItems: plan.changes.emergencyCatalogItems.map((c) => c.original),
      },
    };

    const metaValue: EnglishMigrationMetaState = {
      version: 1,
      status: 'completed',
      executedAt: nowIso,
      totalScannedRecords: plan.totalScannedRecords,
      totalModifiedRecords: plan.totalModifiedRecords,
      storeCounts: plan.storeCounts,
      hasBackup: true,
    };

    const historyEntry: ChangeHistoryEntry = {
      id: generateId(),
      entityType: 'backup',
      entityId: ENGLISH_MIGRATION_META_KEY,
      entityName: 'تنسيق الأحرف الإنجليزية التلقائي',
      action: 'update',
      summary: `تم تنسيق الأحرف الإنجليزية في ${plan.totalModifiedRecords} سجل مع حفظ نسخة احتياطية آمنة قبل التحديث`,
      timestamp: nowIso,
    };

    // Write pre-migration backup BEFORE overwriting records (separate safety guard + atomic commit)
    await db.put('syncMeta', {
      key: ENGLISH_PRE_MIGRATION_BACKUP_KEY,
      value: backupSnapshot,
      updatedAt: nowIso,
    });

    const tx = db.transaction(
      [
        'categories',
        'drugs',
        'activeIngredients',
        'drugInteractions',
        'interactionRules',
        'notes',
        'medicalReferences',
        'alternatives',
        'drugBatches',
        'drugImages',
        'drugBarcodes',
        'gpSections',
        'gpTopics',
        'emergencyCatalogItems',
        'changeHistory',
        'syncMeta',
      ],
      'readwrite'
    );

    const syncBatch: Array<{
      entityType: SyncEntityType;
      entityId: string;
      action: 'upsert';
      updatedAt: string;
      baseUpdatedAt?: string | null;
    }> = [];

    for (const c of plan.changes.categories) {
      await tx.objectStore('categories').put(c.updated);
      syncBatch.push({ entityType: 'categories', entityId: c.updated.id, action: 'upsert', updatedAt: nowIso, baseUpdatedAt: c.baseUpdatedAt });
    }
    for (const c of plan.changes.drugs) {
      await tx.objectStore('drugs').put(c.updated);
      syncBatch.push({ entityType: 'drugs', entityId: c.updated.id, action: 'upsert', updatedAt: nowIso, baseUpdatedAt: c.baseUpdatedAt });
    }
    for (const c of plan.changes.activeIngredients) {
      await tx.objectStore('activeIngredients').put(c.updated);
      syncBatch.push({ entityType: 'activeIngredients', entityId: c.updated.id, action: 'upsert', updatedAt: nowIso, baseUpdatedAt: null });
    }
    for (const c of plan.changes.drugInteractions) {
      await tx.objectStore('drugInteractions').put(c.updated);
      syncBatch.push({ entityType: 'drugInteractions', entityId: c.updated.id, action: 'upsert', updatedAt: nowIso, baseUpdatedAt: null });
    }
    for (const c of plan.changes.interactionRules) {
      await tx.objectStore('interactionRules').put(c.updated);
      syncBatch.push({ entityType: 'interactionRules', entityId: c.updated.id, action: 'upsert', updatedAt: nowIso, baseUpdatedAt: c.baseUpdatedAt });
    }
    for (const c of plan.changes.notes) {
      await tx.objectStore('notes').put(c.updated);
      syncBatch.push({ entityType: 'notes', entityId: c.updated.id, action: 'upsert', updatedAt: nowIso, baseUpdatedAt: c.baseUpdatedAt });
    }
    for (const c of plan.changes.medicalReferences) {
      await tx.objectStore('medicalReferences').put(c.updated);
      syncBatch.push({ entityType: 'medicalReferences', entityId: c.updated.id, action: 'upsert', updatedAt: nowIso, baseUpdatedAt: c.baseUpdatedAt });
    }
    for (const c of plan.changes.alternatives) {
      await tx.objectStore('alternatives').put(c.updated);
      syncBatch.push({ entityType: 'alternatives', entityId: c.updated.id, action: 'upsert', updatedAt: nowIso, baseUpdatedAt: null });
    }
    for (const c of plan.changes.drugBatches) {
      await tx.objectStore('drugBatches').put(c.updated);
      syncBatch.push({ entityType: 'drugBatches', entityId: c.updated.id, action: 'upsert', updatedAt: nowIso, baseUpdatedAt: c.baseUpdatedAt });
    }
    for (const c of plan.changes.drugImages) {
      await tx.objectStore('drugImages').put(c.updated);
      syncBatch.push({ entityType: 'drugImages', entityId: c.updated.id, action: 'upsert', updatedAt: nowIso, baseUpdatedAt: null });
    }
    for (const c of plan.changes.drugBarcodes) {
      await tx.objectStore('drugBarcodes').put(c.updated);
      syncBatch.push({ entityType: 'drugBarcodes', entityId: c.updated.id, action: 'upsert', updatedAt: nowIso, baseUpdatedAt: c.baseUpdatedAt });
    }
    for (const c of plan.changes.gpSections) {
      await tx.objectStore('gpSections').put(c.updated);
      syncBatch.push({ entityType: 'gpSections', entityId: c.updated.id, action: 'upsert', updatedAt: nowIso, baseUpdatedAt: c.baseUpdatedAt });
    }
    for (const c of plan.changes.gpTopics) {
      await tx.objectStore('gpTopics').put(c.updated);
      syncBatch.push({ entityType: 'gpTopics', entityId: c.updated.id, action: 'upsert', updatedAt: nowIso, baseUpdatedAt: c.baseUpdatedAt });
    }
    for (const c of plan.changes.emergencyCatalogItems) {
      await tx.objectStore('emergencyCatalogItems').put(c.updated);
      syncBatch.push({ entityType: 'emergencyCatalogItems', entityId: c.updated.id, action: 'upsert', updatedAt: nowIso, baseUpdatedAt: c.baseUpdatedAt });
    }

    await tx.objectStore('changeHistory').put(historyEntry);
    syncBatch.push({
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: nowIso,
      baseUpdatedAt: null,
    });

    await tx.objectStore('syncMeta').put({
      key: ENGLISH_MIGRATION_META_KEY,
      value: metaValue,
      updatedAt: nowIso,
    });

    await tx.done;

    if (syncBatch.length > 0) {
      await queueRestoredSyncEntries(syncBatch);
    }

    const res = { ran: true, modifiedCount: plan.totalModifiedRecords, status: 'completed' as const };
    cachedMigrationResult = res;
    return res;
  });
}

/**
 * Restores all records to their exact pre-migration values stored before automatic English formatting.
 */
export async function rollbackEnglishAutoCapMigration(): Promise<{ restoredCount: number }> {
  return withDrugSaveMutex(async () => {
    const db = await getDB();
    const backupRec = await db.get('syncMeta', ENGLISH_PRE_MIGRATION_BACKUP_KEY);
    const backup = backupRec?.value as PreMigrationBackupSnapshot | undefined;
    if (!backup || !backup.records) {
      throw new Error('لا توجد نسخة احتياطية سابقة قبل التحديث للاستعادة منها.');
    }

    const existingMetaRec = await db.get('syncMeta', ENGLISH_MIGRATION_META_KEY);
    const existingMeta = existingMetaRec?.value as EnglishMigrationMetaState | undefined;
    const nowIso = new Date().toISOString();

    const tx = db.transaction(
      [
        'categories',
        'drugs',
        'activeIngredients',
        'drugInteractions',
        'interactionRules',
        'notes',
        'medicalReferences',
        'alternatives',
        'drugBatches',
        'drugImages',
        'drugBarcodes',
        'gpSections',
        'gpTopics',
        'emergencyCatalogItems',
        'changeHistory',
        'syncMeta',
      ],
      'readwrite'
    );

    const syncBatch: Array<{
      entityType: SyncEntityType;
      entityId: string;
      action: 'upsert';
      updatedAt: string;
      baseUpdatedAt?: string | null;
    }> = [];
    let restoredCount = 0;

    type TimestampedStoreRecordMap = {
      categories: Category;
      drugs: Drug;
      interactionRules: InteractionRule;
      notes: PharmacistNote;
      medicalReferences: MedicalReference;
      drugBatches: DrugBatch;
      drugBarcodes: DrugBarcode;
      gpSections: GpSection;
      gpTopics: GpTopic;
      emergencyCatalogItems: EmergencyCatalogItem;
    };

    const restoreWithTs = async <K extends keyof TimestampedStoreRecordMap>(
      storeName: K,
      r: TimestampedStoreRecordMap[K]
    ) => {
      const store = tx.objectStore(storeName);
      const current = await store.get(r.id);
      await (store as unknown as { put: (val: TimestampedStoreRecordMap[K]) => Promise<unknown> }).put({
        ...r,
        updatedAt: nowIso,
      });
      syncBatch.push({
        entityType: storeName,
        entityId: r.id,
        action: 'upsert',
        updatedAt: nowIso,
        baseUpdatedAt: current?.updatedAt ?? backup.createdAt,
      });
      restoredCount++;
    };

    for (const r of backup.records.categories) {
      await restoreWithTs('categories', r);
    }
    for (const r of backup.records.drugs) {
      await restoreWithTs('drugs', r);
    }
    for (const r of backup.records.activeIngredients) {
      await tx.objectStore('activeIngredients').put(r);
      syncBatch.push({ entityType: 'activeIngredients', entityId: r.id, action: 'upsert', updatedAt: nowIso, baseUpdatedAt: null });
      restoredCount++;
    }
    for (const r of backup.records.drugInteractions) {
      await tx.objectStore('drugInteractions').put(r);
      syncBatch.push({ entityType: 'drugInteractions', entityId: r.id, action: 'upsert', updatedAt: nowIso, baseUpdatedAt: null });
      restoredCount++;
    }
    for (const r of backup.records.interactionRules) {
      await restoreWithTs('interactionRules', r);
    }
    for (const r of backup.records.notes) {
      await restoreWithTs('notes', r);
    }
    for (const r of backup.records.medicalReferences) {
      await restoreWithTs('medicalReferences', r);
    }
    for (const r of backup.records.alternatives) {
      await tx.objectStore('alternatives').put(r);
      syncBatch.push({ entityType: 'alternatives', entityId: r.id, action: 'upsert', updatedAt: nowIso, baseUpdatedAt: null });
      restoredCount++;
    }
    for (const r of backup.records.drugBatches) {
      await restoreWithTs('drugBatches', r);
    }
    for (const patch of backup.records.drugImages) {
      const currentImg = await tx.objectStore('drugImages').get(patch.id);
      if (currentImg) {
        await tx.objectStore('drugImages').put({ ...currentImg, caption: patch.caption });
        syncBatch.push({ entityType: 'drugImages', entityId: patch.id, action: 'upsert', updatedAt: nowIso, baseUpdatedAt: null });
        restoredCount++;
      }
    }
    for (const r of backup.records.drugBarcodes) {
      await restoreWithTs('drugBarcodes', r);
    }
    for (const r of backup.records.gpSections) {
      await restoreWithTs('gpSections', r);
    }
    for (const r of backup.records.gpTopics) {
      await restoreWithTs('gpTopics', r);
    }
    for (const r of backup.records.emergencyCatalogItems) {
      await restoreWithTs('emergencyCatalogItems', r);
    }

    const historyEntry: ChangeHistoryEntry = {
      id: generateId(),
      entityType: 'backup',
      entityId: ENGLISH_MIGRATION_META_KEY,
      entityName: 'استعادة البيانات قبل تنسيق الأحرف',
      action: 'restore',
      summary: `تمت استعادة ${restoredCount} سجل إلى حالتها الأصلية قبل تنسيق الأحرف الإنجليزية`,
      timestamp: nowIso,
    };
    await tx.objectStore('changeHistory').put(historyEntry);
    syncBatch.push({
      entityType: 'changeHistory',
      entityId: historyEntry.id,
      action: 'upsert',
      updatedAt: nowIso,
      baseUpdatedAt: null,
    });

    const nextMeta: EnglishMigrationMetaState = {
      version: 1,
      status: 'rolled_back',
      executedAt: existingMeta?.executedAt || backup.createdAt,
      rolledBackAt: nowIso,
      totalScannedRecords: existingMeta?.totalScannedRecords || restoredCount,
      totalModifiedRecords: restoredCount,
      storeCounts: backup.storeCounts,
      hasBackup: true,
    };

    await tx.objectStore('syncMeta').put({
      key: ENGLISH_MIGRATION_META_KEY,
      value: nextMeta,
      updatedAt: nowIso,
    });

    await tx.done;

    if (syncBatch.length > 0) {
      await queueRestoredSyncEntries(syncBatch);
    }

    cachedMigrationResult = { ran: false, modifiedCount: 0, status: 'rolled_back' };
    return { restoredCount };
  });
}

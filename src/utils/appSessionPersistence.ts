import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  AlternativeMatchType,
  AppView,
  DrugInteraction,
  DrugSearchFilters,
  ImageCategory,
} from '../types/pharmacology';
import type {
  AiEnginePreference,
  FieldProvenance,
  SmartDrugDraft,
  SmartRecognitionMode,
} from '../types/smartEntry';

import {
  BASE_SESSION_DRAFTS_DB_NAME,
  getScopedDbName,
  getScopedLocalStorageKey,
  subscribeStorageScopeChange,
} from './storageScope';

const NAV_STATE_KEY = 'pharmacology_active_location_v1';
const FORM_DRAFT_KEY = 'pharmacology_drug_form_draft_v1';
const SMART_ENTRY_DRAFT_KEY = 'pharmacology_smart_entry_draft_v1';
const EXPANDED_CATEGORIES_KEY = 'pharmacology_categories_expanded_v1';

const VALID_VIEWS = new Set<AppView>([
  'home',
  'general-pharmacology',
  'dashboard',
  'categories',
  'drugs',
  'companies',
  'pregnancy-drugs',
  'pediatric-drugs',
  'alternatives',
  'drug-detail',
  'drug-form',
  'interactions',
  'expiry',
  'compare',
  'references',
  'notes',
  'favorites',
  'history',
  'backup',
  'antidotes',
  'medical-abbreviations',
  'settings',
  'emergency-pos',
  'emergency-sales-log',
]);

export interface PersistedNavState {
  view: AppView;
  selectedCategoryId: string | null;
  activeDrugId: string | null;
  sheetDrugId: string | null;
  editingDrugId: string | null;
  presetCategoryId: string | null;
  presetBarcode: string | null;
  contextDrugId: string | null;
  filters: DrugSearchFilters;
  globalQuery: string;
  smartEntryOpen: boolean;
  smartEntryHasManualInput: boolean;
  scrollY: number;
  savedAt: number;
}

export function loadPersistedNavState(): PersistedNavState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(getScopedLocalStorageKey(NAV_STATE_KEY));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedNavState> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    const view: AppView =
      parsed.view && VALID_VIEWS.has(parsed.view) ? parsed.view : 'home';
    return {
      view,
      selectedCategoryId: typeof parsed.selectedCategoryId === 'string' ? parsed.selectedCategoryId : null,
      activeDrugId: typeof parsed.activeDrugId === 'string' ? parsed.activeDrugId : null,
      sheetDrugId: typeof parsed.sheetDrugId === 'string' ? parsed.sheetDrugId : null,
      editingDrugId: typeof parsed.editingDrugId === 'string' ? parsed.editingDrugId : null,
      presetCategoryId: typeof parsed.presetCategoryId === 'string' ? parsed.presetCategoryId : null,
      presetBarcode: typeof parsed.presetBarcode === 'string' ? parsed.presetBarcode : null,
      contextDrugId: typeof parsed.contextDrugId === 'string' ? parsed.contextDrugId : null,
      filters: parsed.filters && typeof parsed.filters === 'object' ? parsed.filters : ({} as DrugSearchFilters),
      globalQuery: typeof parsed.globalQuery === 'string' ? parsed.globalQuery : '',
      smartEntryOpen: Boolean(parsed.smartEntryOpen),
      smartEntryHasManualInput: Boolean(parsed.smartEntryHasManualInput),
      scrollY: typeof parsed.scrollY === 'number' && Number.isFinite(parsed.scrollY) ? Math.max(0, parsed.scrollY) : 0,
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function savePersistedNavState(state: Omit<PersistedNavState, 'savedAt'>): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: PersistedNavState = {
      ...state,
      savedAt: Date.now(),
    };
    localStorage.setItem(getScopedLocalStorageKey(NAV_STATE_KEY), JSON.stringify(payload));
  } catch {
    // Ignore restricted/full storage environments
  }
}

export interface PersistedDraftIngredient {
  id: string;
  name: string;
  strength: string;
  unit: string;
  percentage: string;
}

export interface PersistedDraftBarcode {
  id: string;
  code: string;
  symbology?: import('../types/pharmacology').BarcodeSymbology;
  description: string;
  status: import('../types/pharmacology').DrugBarcodeStatus;
  isPrimary: boolean;
  exceptionReason?: string;
  createdAt?: string;
}

export interface PersistedDraftInteraction {
  id: string;
  interactingSubstance: string;
  severity: DrugInteraction['severity'];
  description: string;
  mechanism: string;
  effect: string;
  recommendation: string;
  sourceName: string;
  sourceUrl: string;
}

export interface PersistedDrugFormDraft {
  targetKey: string;
  genericName: string;
  brandName: string;
  categoryId: string | null;
  barcode: string;
  barcodesDraft?: PersistedDraftBarcode[];
  barcodeExceptionReason?: string;
  ingredients: PersistedDraftIngredient[];
  fullComposition: string;
  excipients: string;
  packSize: string;
  dosageForm: string;
  strength: string;
  dosage: string;
  administration: string;
  adultDose: string;
  pediatricDose: string;
  weightBasedDose: string;
  geriatricDose: string;
  renalDose: string;
  hepaticDose: string;
  dosingFrequency: string;
  treatmentDuration: string;
  maxDose: string;
  administrationInstructions: string;
  overdoseManagement: string;
  mechanismOfAction: string;
  indications: string;
  contraindications: string;
  sideEffects: string;
  pharmacodynamics: string;
  pharmacokinetics: string;
  warningsAndPrecautions: string;
  adverseReactions: string;
  pregnancy: string;
  lactation: string;
  pediatricUse: string;
  geriatricUse: string;
  renalImpairment: string;
  hepaticImpairment: string;
  overdose: string;
  monitoringParameters: string;
  interactions: PersistedDraftInteraction[];
  manufacturer: string;
  marketingCompany: string;
  packagingCompany?: string;
  countryOfOrigin: string;
  registrationNumber: string;
  price: string;
  currency: string;
  pharmacistNotes: string;
  linkedAlternatives: Array<[string, AlternativeMatchType]>;
  showExtendedDosage: boolean;
  showExtendedClinical: boolean;
  fieldProvenance: Record<string, FieldProvenance>;
  reviewFields: string[];
  saveRefsOnSave: boolean;
  hasCustomImages?: boolean;
  savedAt: number;
}

export function loadDrugFormDraft(targetKey: string): PersistedDrugFormDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(getScopedLocalStorageKey(FORM_DRAFT_KEY));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedDrugFormDraft | null;
    if (!parsed || parsed.targetKey !== targetKey) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveDrugFormDraft(draft: Omit<PersistedDrugFormDraft, 'savedAt'>): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: PersistedDrugFormDraft = {
      ...draft,
      savedAt: Date.now(),
    };
    localStorage.setItem(getScopedLocalStorageKey(FORM_DRAFT_KEY), JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearDrugFormDraft(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(getScopedLocalStorageKey(FORM_DRAFT_KEY));
  } catch {
    // Ignore
  }
}

export type PersistedSmartEntryStep =
  | 'choose'
  | 'photos'
  | 'analyzing'
  | 'duplicate-barcode'
  | 'error-or-unclear'
  | 'preview';

export interface PersistedSmartEntryDraft {
  step: PersistedSmartEntryStep;
  mode: SmartRecognitionMode;
  hintBarcode: string;
  includeClinicalLookup: boolean;
  mergePolicy: 'fill-empty' | 'overwrite';
  enginePreference?: AiEnginePreference;
  preferredModelId?: string | 'auto';
  draft: Omit<SmartDrugDraft, 'images'> | null;
  errorKind?: 'unclear' | 'unknown-barcode' | 'network';
  errorMessage?: string;
  savedAt: number;
}

export function loadSmartEntryDraft(): PersistedSmartEntryDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(getScopedLocalStorageKey(SMART_ENTRY_DRAFT_KEY));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedSmartEntryDraft | null;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveSmartEntryDraft(draft: Omit<PersistedSmartEntryDraft, 'savedAt'>): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: PersistedSmartEntryDraft = {
      ...draft,
      savedAt: Date.now(),
    };
    localStorage.setItem(getScopedLocalStorageKey(SMART_ENTRY_DRAFT_KEY), JSON.stringify(payload));
  } catch {
    // Ignore storage errors
  }
}

export function clearSmartEntryDraft(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(getScopedLocalStorageKey(SMART_ENTRY_DRAFT_KEY));
  } catch {
    // Ignore
  }
}

export function loadExpandedCategoryIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(getScopedLocalStorageKey(EXPANDED_CATEGORIES_KEY));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveExpandedCategoryIds(ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(getScopedLocalStorageKey(EXPANDED_CATEGORIES_KEY), JSON.stringify(ids));
  } catch {
    // Ignore
  }
}

export interface DraftImageBlobRecord {
  id: string;
  category: ImageCategory;
  caption: string;
  blob: Blob;
  mimeType: string;
  isPrimary?: boolean;
  enhancedFromImageId?: string;
  studioPreset?: string;
  createdAt?: string;
  previewDataUrl?: string;
}

interface DraftBlobDBSchema extends DBSchema {
  draftBatches: {
    key: string;
    value: {
      scope: 'form' | 'smart';
      targetKey: string;
      images: DraftImageBlobRecord[];
      updatedAt: number;
    };
  };
}

let activeDraftDbName: string | null = null;
let draftBlobDbPromise: Promise<IDBPDatabase<DraftBlobDBSchema>> | null = null;

export function resetDraftBlobDbForScope(): void {
  const prev = draftBlobDbPromise;
  draftBlobDbPromise = null;
  activeDraftDbName = null;
  if (prev) {
    void prev
      .then((db) => db.close())
      .catch(() => {
        // Ignore close errors
      });
  }
}

subscribeStorageScopeChange(() => {
  resetDraftBlobDbForScope();
});

function getDraftBlobDb(): Promise<IDBPDatabase<DraftBlobDBSchema>> | null {
  if (typeof indexedDB === 'undefined') return null;
  const targetDbName = getScopedDbName(BASE_SESSION_DRAFTS_DB_NAME);
  if (activeDraftDbName !== targetDbName) {
    resetDraftBlobDbForScope();
  }
  if (!draftBlobDbPromise) {
    activeDraftDbName = targetDbName;
    draftBlobDbPromise = openDB<DraftBlobDBSchema>(targetDbName, 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('draftBatches')) {
          db.createObjectStore('draftBatches', { keyPath: 'scope' });
        }
      },
    }).catch((err) => {
      draftBlobDbPromise = null;
      activeDraftDbName = null;
      throw err;
    });
  }
  return draftBlobDbPromise;
}

export async function saveDraftImages(
  scope: 'form' | 'smart',
  targetKey: string,
  images: DraftImageBlobRecord[]
): Promise<void> {
  try {
    const db = await getDraftBlobDb();
    if (!db) return;
    await db.put('draftBatches', {
      scope,
      targetKey,
      images,
      updatedAt: Date.now(),
    });
  } catch {
    // Ignore IndexedDB errors for transient drafts
  }
}

export async function loadDraftImages(
  scope: 'form' | 'smart',
  expectedTargetKey: string
): Promise<DraftImageBlobRecord[] | null> {
  try {
    const db = await getDraftBlobDb();
    if (!db) return null;
    const entry = await db.get('draftBatches', scope);
    if (!entry || entry.targetKey !== expectedTargetKey) return null;
    return Array.isArray(entry.images) ? entry.images : null;
  } catch {
    return null;
  }
}

export async function clearDraftImages(scope: 'form' | 'smart'): Promise<void> {
  try {
    const db = await getDraftBlobDb();
    if (!db) return;
    await db.delete('draftBatches', scope);
  } catch {
    // Ignore
  }
}

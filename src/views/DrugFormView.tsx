import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BellRing,
  Box,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FolderPlus,
  GitCompare,
  GitCompareArrows,
  History,
  ImagePlus,
  Info,
  Link2,
  Loader2,
  Plus,
  Save,
  Search,
  ShieldAlert,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Unlink,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AlternativeLink,
  AlternativeMatchType,
  Category,
  DrugBarcodeStatus,
  DrugFieldTranslation,
  DrugFull,
  DrugImage,
  DrugIntakeSource,
  DrugInteraction,
  ImageCategory,
} from '../types/pharmacology';
import type {
  DrugOfficialPriceMeta,
  ExternalSourceRef,
  FieldProvenance,
  PriceSearchSourceId,
  SmartCapturedImage,
  SmartDrugDraft,
} from '../types/smartEntry';
import { DRUG_FIELD_ARABIC_LABELS, MISSING_FIELD_LABEL } from '../types/smartEntry';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, TARGET_SYNC_EMAIL } from '../firebase/firebaseApp';
import {
  deletePublicDrugFieldTranslationLazy,
  publishPublicDrugFieldTranslationLazy,
} from '../services/cloudSyncLazy';
import {
  capitalizeFirstLetter,
  deleteDrugFieldTranslation,
  DrugConflictError,
  generateId,
  getDrugFieldTranslations,
  getPublicDrugFieldTranslations,
  linkDrugToCategories,
  saveCategory,
  saveDrug,
  saveDrugFieldTranslation,
  saveMedicalReference,
} from '../db/database';
import { useConfirmDelete } from '../components/DoubleConfirmDeleteProvider';
import { barcodesMatch, parseGS1Barcode } from '../utils/gs1Parser';
import {
  buildImageFingerprint,
  fetchAutoProductImages,
  readAndValidateImageBlob,
} from '../utils/smartDrugAi';
import {
  appendPriceHistoryEntry,
  evaluateSafePriceApplication,
  getDrugSfdaMeta,
  lookupSfdaPriceByBarcodeOrDrug,
  saveDrugEnglishSections,
  saveDrugSfdaMeta,
} from '../utils/sfdaPriceTracker';
import {
  SfdaPriceDetailsPanel,
  type PendingPriceAction,
} from '../components/SfdaPriceDetailsPanel';
import { PriceSourceDropdownButton } from '../components/PriceSourceDropdownButton';
import {
  getCountryMarketByCode,
  getDefaultPriceSourceForCountry,
  isValidSourceForCountry,
  normalizeCountryCode,
} from '../../shared/countryMarkets';
import {
  getActiveCountryMarketSettings,
  subscribeCountryMarketSettings,
} from '../utils/countryMarketSettings';
import { evaluateDrugProfileCompleteness } from '../utils/drugProfileCompleteness';
import { findCategoryByNormalizedName } from '../utils/smartCategoryMatcher';
import { findDuplicateDrugMatch } from '../utils/drugDeduplication';
import type { DrugConflictEvaluationResult } from '../../shared/drugConflictEngine';
import {
  recordConflictOutcomeDecision,
  releaseServerIntakeLockClient,
  verifyDrugIntakeBeforeSave,
  type PreSaveVerificationResponse,
} from '../utils/drugConflictClient';
import { DrugConflictModal } from '../components/DrugConflictModal';
import { DrugConflictLogModal } from '../components/DrugConflictLogModal';
import {
  describeAlternativeDifferences,
  findAlternativeCandidates,
  getLinkedAlternativesForDrug,
} from '../utils/alternativesEngine';
import {
  getFiveLevelAncestry,
  getOrderedSubtreeUnderParent,
  splitCategoriesByFiveLevels,
} from '../utils/categoriesTree';
import {
  buildCategoryPathLabel,
  isDifferentCategory,
} from '../utils/multiCategoryDrug';
import { BlobImage } from '../components/BlobImage';
import { CategoryHierarchyBadges } from '../components/CategoryHierarchyBadges';
import { CameraCaptureModal, type CameraCaptureEnhancedPayload } from '../components/CameraCaptureModal';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import { unlockScannerAudio } from '../utils/barcodeAudio';
import { RealBarcodeDisplay } from '../components/RealBarcodeDisplay';
import {
  DrugImageStudioModal,
  type StudioSavePayload,
  type StudioSourceImage,
} from '../components/DrugImageStudioModal';
import { IMAGE_CATEGORY_LABELS, ImageLightboxModal } from '../components/ImageLightboxModal';
import { autoIsolateCartonImage, revokeStudioResultUrls } from '../utils/imageStudioEngine';
import {
  clearDraftImages,
  clearDrugFormDraft,
  loadDraftImages,
  loadDrugFormDraft,
  saveDraftImages,
  saveDrugFormDraft,
  type PersistedDraftBarcode,
} from '../utils/appSessionPersistence';
import {
  DrugImportFromExistingModal,
  type DrugImportSelectionOptions,
} from '../components/DrugImportFromExistingModal';
import {
  notifyUndoStateChanged,
  registerFormUndoBridge,
} from '../utils/undoManager';
import { RichTextEditor } from '../components/RichTextEditor';
import { hasRichTextContent } from '../utils/richText';
import {
  FieldTranslatorControl,
  type ApprovedTranslationPayload,
} from '../components/FieldTranslatorControl';
import {
  DrugAiCompletionModal,
  type ApprovedFieldSuggestion,
} from '../components/DrugAiCompletionModal';
import {
  parseProposedIngredients,
  parseProposedInteractions,
} from '../utils/applyDrugCompletionSuggestions';

interface DrugFormViewProps {
  categories: Category[];
  allDrugs: DrugFull[];
  allAlternatives: AlternativeLink[];
  editingDrug: DrugFull | null;
  presetCategoryId: string | null;
  presetBarcode: string | null;
  smartDraft?: { draft: SmartDrugDraft; mergePolicy: 'fill-empty' | 'overwrite' } | null;
  fallbackImages?: SmartCapturedImage[] | null;
  onClearSmartDraft?: () => void;
  onOpenSmartEntry?: (hasManualInput: boolean) => void;
  onDataChanged?: () => Promise<void>;
  onSaved: (drugId: string) => void;
  onOpenExistingDrug: (drugId: string) => void;
  onCancel: () => void;
}

interface DraftImage {
  id: string;
  category: ImageCategory;
  caption: string;
  blob: Blob;
  mimeType: string;
  isPrimary: boolean;
  enhancedFromImageId?: string;
  studioPreset?: string;
  createdAt: string;
}

interface DraftIngredient {
  id: string;
  name: string;
  strength: string;
  unit: string;
  percentage: string;
}

interface DraftInteraction {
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

const FORM_BARCODE_PRESETS = [
  'الباركود الجديد',
  'الباركود القديم',
  'عبوة بديلة',
  'حجم عبوة مختلف',
  'تغليف جديد',
  'شركة مصنعة مختلفة',
  'إصدار سابق',
];

const FORM_BARCODE_STATUS_LABELS: Record<DrugBarcodeStatus, string> = {
  current: 'حالي',
  legacy: 'قديم',
  unused: 'غير مستخدم',
};

interface FormUndoSnapshot {
  genericName: string;
  brandName: string;
  categoryId: string | null;
  barcode: string;
  barcodesDraft: PersistedDraftBarcode[];
  barcodeExceptionReason: string;
  ingredients: DraftIngredient[];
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
  interactions: DraftInteraction[];
  manufacturer: string;
  marketingCompany: string;
  packagingCompany: string;
  countryOfOrigin: string;
  registrationNumber: string;
  price: string;
  currency: string;
  pharmacistNotes: string;
  images: DraftImage[];
  linkedAltEntries: Array<[string, AlternativeMatchType]>;
  showExtendedDosage: boolean;
  showExtendedClinical: boolean;
  fieldProvenance: Record<string, FieldProvenance>;
  reviewFields: string[];
  saveRefsOnSave: boolean;
  hasCustomImages: boolean;
}

function computeFormSnapshotSignature(s: FormUndoSnapshot): string {
  return JSON.stringify({
    ...s,
    images: s.images.map((im) => ({
      id: im.id,
      category: im.category,
      caption: im.caption,
      isPrimary: im.isPrimary,
      size: im.blob?.size ?? 0,
      studioPreset: im.studioPreset || '',
    })),
  });
}

interface FieldOriginTagProps {
  field: string;
  provenance: Record<string, FieldProvenance>;
  reviewFields: Set<string>;
  showMissingBadge?: boolean;
  isEmpty?: boolean;
}

const FieldOriginTag: React.FC<FieldOriginTagProps> = ({
  field,
  provenance,
  reviewFields,
  showMissingBadge = false,
  isEmpty = false,
}) => {
  const meta = provenance[field];
  const needsReview = reviewFields.has(field) || Boolean(meta?.needsReview);
  const showMissing = showMissingBadge && isEmpty && !meta;
  if (!meta && !needsReview && !showMissing) return null;

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 mr-2 align-middle">
      {meta?.origin === 'packaging' && (
        <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
          {meta.sourceName || 'من صورة العبوة'}
        </span>
      )}
      {meta?.origin === 'external' && (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
          <span>مصدر خارجي: {meta.sourceName || 'مرجع موثوق'}</span>
          {meta.sourceDate && <span className="font-mono opacity-80">({meta.sourceDate})</span>}
          {meta.sourceUrl && (
            <a
              href={meta.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-indigo-900 dark:hover:text-white"
              title="فتح المرجع"
            >
              <ExternalLink className="w-2.5 h-2.5" />
            </a>
          )}
        </span>
      )}
      {meta?.origin === 'ai_suggested' && (
        <span className="px-1.5 py-0.5 rounded-md bg-violet-50 dark:bg-violet-950/50 border border-violet-200 dark:border-violet-800 text-[10px] font-semibold text-violet-700 dark:text-violet-300">
          مقترح بالذكاء الاصطناعي — يحتاج مراجعة
        </span>
      )}
      {needsReview && meta?.origin !== 'ai_suggested' && (
        <span className="px-1.5 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
          يحتاج إلى مراجعة
        </span>
      )}
      {showMissing && (
        <span className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-medium text-slate-600 dark:text-slate-300">
          {MISSING_FIELD_LABEL}
        </span>
      )}
    </span>
  );
};

export const DrugFormView: React.FC<DrugFormViewProps> = ({
  categories,
  allDrugs,
  allAlternatives,
  editingDrug,
  presetCategoryId,
  presetBarcode,
  smartDraft,
  fallbackImages,
  onClearSmartDraft,
  onOpenSmartEntry,
  onDataChanged,
  onSaved,
  onOpenExistingDrug,
  onCancel,
}) => {
  const [genericName, setGenericName] = useState('');
  const [brandName, setBrandName] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(editingDrug?.categoryId ?? presetCategoryId ?? null);
  const [barcode, setBarcode] = useState(editingDrug?.barcode ?? presetBarcode ?? '');
  const [barcodesDraft, setBarcodesDraft] = useState<PersistedDraftBarcode[]>([]);
  const [barcodeExceptionReason, setBarcodeExceptionReason] = useState('');
  const [extraBarcodePanelOpen, setExtraBarcodePanelOpen] = useState(false);
  const [newExtraCode, setNewExtraCode] = useState('');
  const [newExtraDesc, setNewExtraDesc] = useState('الباركود الجديد');
  const [newExtraStatus, setNewExtraStatus] = useState<DrugBarcodeStatus>('current');
  const [extraBarcodeError, setExtraBarcodeError] = useState('');

  const [ingredients, setIngredients] = useState<DraftIngredient[]>([
    { id: generateId(), name: '', strength: '', unit: '', percentage: '' },
  ]);
  const [fullComposition, setFullComposition] = useState('');
  const [excipients, setExcipients] = useState('');
  const [packSize, setPackSize] = useState('');
  const [dosageForm, setDosageForm] = useState('');
  const [strength, setStrength] = useState('');
  const [dosage, setDosage] = useState('');
  const [administration, setAdministration] = useState('');

  // Structured dosage details (§4)
  const [adultDose, setAdultDose] = useState('');
  const [pediatricDose, setPediatricDose] = useState('');
  const [weightBasedDose, setWeightBasedDose] = useState('');
  const [geriatricDose, setGeriatricDose] = useState('');
  const [renalDose, setRenalDose] = useState('');
  const [hepaticDose, setHepaticDose] = useState('');
  const [dosingFrequency, setDosingFrequency] = useState('');
  const { requestDelete } = useConfirmDelete();
  const [treatmentDuration, setTreatmentDuration] = useState('');
  const [maxDose, setMaxDose] = useState('');
  const [administrationInstructions, setAdministrationInstructions] = useState('');
  const [overdoseManagement, setOverdoseManagement] = useState('');

  // Core & Extended clinical pharmacology (§5)
  const [mechanismOfAction, setMechanismOfAction] = useState('');
  const [indications, setIndications] = useState('');
  const [contraindications, setContraindications] = useState('');
  const [sideEffects, setSideEffects] = useState('');
  const [pharmacodynamics, setPharmacodynamics] = useState('');
  const [pharmacokinetics, setPharmacokinetics] = useState('');
  const [warningsAndPrecautions, setWarningsAndPrecautions] = useState('');
  const [adverseReactions, setAdverseReactions] = useState('');
  const [pregnancy, setPregnancy] = useState('');
  const [lactation, setLactation] = useState('');
  const [pediatricUse, setPediatricUse] = useState('');
  const [geriatricUse, setGeriatricUse] = useState('');
  const [renalImpairment, setRenalImpairment] = useState('');
  const [hepaticImpairment, setHepaticImpairment] = useState('');
  const [overdose, setOverdose] = useState('');
  const [monitoringParameters, setMonitoringParameters] = useState('');
  const [interactions, setInteractions] = useState<DraftInteraction[]>([]);

  // Commercial (§6)
  const [manufacturer, setManufacturer] = useState('');
  const [marketingCompany, setMarketingCompany] = useState('');
  const [packagingCompany, setPackagingCompany] = useState('');
  const [countryOfOrigin, setCountryOfOrigin] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState('');
  const [pharmacistNotes, setPharmacistNotes] = useState('');

  const [images, setImages] = useState<DraftImage[]>([]);
  const [linkedAltMap, setLinkedAltMap] = useState<Map<string, AlternativeMatchType>>(new Map());
  const [manualAltSearch, setManualAltSearch] = useState('');

  const [fieldProvenance, setFieldProvenance] = useState<Record<string, FieldProvenance>>({});
  const [reviewFields, setReviewFields] = useState<string[]>([]);
  const [saveRefsOnSave, setSaveRefsOnSave] = useState(true);
  const [sfdaPriceMeta, setSfdaPriceMeta] = useState<DrugOfficialPriceMeta | null>(null);
  const [sfdaPreviewMeta, setSfdaPreviewMeta] = useState<DrugOfficialPriceMeta | null>(null);
  const [activeCountryCode, setActiveCountryCode] = useState<string>(() =>
    normalizeCountryCode(getActiveCountryMarketSettings().countryCode)
  );
  const [selectedPriceSource, setSelectedPriceSource] = useState<PriceSearchSourceId>(() =>
    getActiveCountryMarketSettings().preferredSource
  );
  const [sfdaLookupLoading, setSfdaLookupLoading] = useState(false);
  const [sfdaLookupError, setSfdaLookupError] = useState('');
  const [pendingSfdaPricePrompt, setPendingSfdaPricePrompt] = useState<PendingPriceAction | null>(
    null
  );

  useEffect(
    () =>
      subscribeCountryMarketSettings(() => {
        const next = getActiveCountryMarketSettings();
        const code = normalizeCountryCode(next.countryCode);
        setActiveCountryCode(code);
        setSelectedPriceSource((prev) =>
          isValidSourceForCountry(prev, code) ? prev : next.preferredSource || getDefaultPriceSourceForCountry(code)
        );
      }),
    []
  );
  const [englishSectionsToSave, setEnglishSectionsToSave] = useState<Record<string, string> | null>(
    null
  );
  const [fetchingAutoImages, setFetchingAutoImages] = useState(false);
  const [autoImagesMessage, setAutoImagesMessage] = useState('');
  const appliedDraftIdRef = useRef<string | null>(null);
  const appliedFallbackRef = useRef<boolean>(false);
  const initializedFormKeyRef = useRef<string | null>(null);
  const initializedPresetRef = useRef<string>('');
  const hasHydratedDraftRef = useRef<boolean>(false);
  const hasCustomImagesRef = useRef<boolean>(false);

  const [showExtendedDosage, setShowExtendedDosage] = useState(false);
  const [showExtendedClinical, setShowExtendedClinical] = useState(false);
  const [showCompletenessDetails, setShowCompletenessDetails] = useState(false);
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [categoryActionMessage, setCategoryActionMessage] = useState('');
  const [quickCatMode, setQuickCatMode] = useState<'main' | 'sub' | 'deep' | 'fine' | 'detail' | null>(null);
  const [quickCatNameAr, setQuickCatNameAr] = useState('');
  const [quickCatNameEn, setQuickCatNameEn] = useState('');
  const [quickCatParentId, setQuickCatParentId] = useState<string>('');
  const [quickCatError, setQuickCatError] = useState('');
  const mainCatSelectRef = useRef<HTMLSelectElement | null>(null);
  const subCatSelectRef = useRef<HTMLSelectElement | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [barcodeModalOpen, setBarcodeModalOpen] = useState(false);
  const [barcodeScannerTarget, setBarcodeScannerTarget] = useState<'primary' | 'extra'>('primary');
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [aiCompletionOpen, setAiCompletionOpen] = useState(false);
  const [pendingCompletionRefs, setPendingCompletionRefs] = useState<ExternalSourceRef[]>([]);
  const [importSuccessNotice, setImportSuccessNotice] = useState('');
  const [previewIdx, setPreviewIdx] = useState<number | null>(null);
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioStartIndex, setStudioStartIndex] = useState(0);
  const [isolatingFormImageId, setIsolatingFormImageId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [allowDuplicateSaveOverride, setAllowDuplicateSaveOverride] = useState(false);
  const [dismissedDuplicateKey, setDismissedDuplicateKey] = useState<string | null>(null);
  const [conflictModalOpen, setConflictModalOpen] = useState(false);
  const [conflictVerification, setConflictVerification] = useState<PreSaveVerificationResponse | null>(null);
  const [conflictPreviewEvaluation, setConflictPreviewEvaluation] =
    useState<DrugConflictEvaluationResult<DrugFull> | null>(null);
  const [conflictLogOpen, setConflictLogOpen] = useState(false);
  const [cloningCopy, setCloningCopy] = useState(false);

  const pastSnapshotsRef = useRef<FormUndoSnapshot[]>([]);
  const futureSnapshotsRef = useRef<FormUndoSnapshot[]>([]);
  const currentBaselineRef = useRef<{ sig: string; snap: FormUndoSnapshot } | null>(null);
  const isApplyingUndoRedoRef = useRef<boolean>(false);
  const undoTimerRef = useRef<number | null>(null);

  const [translationsMap, setTranslationsMap] = useState<Record<string, DrugFieldTranslation>>({});
  const [publicTranslationsMap, setPublicTranslationsMap] = useState<
    Record<string, DrugFieldTranslation>
  >({});
  const [pendingDraftTranslations, setPendingDraftTranslations] = useState<
    Record<string, ApprovedTranslationPayload>
  >({});
  const [isSuperAdmin, setIsSuperAdmin] = useState<boolean>(() =>
    Boolean(
      auth.currentUser?.emailVerified &&
        auth.currentUser.email?.toLowerCase() === TARGET_SYNC_EMAIL.toLowerCase()
    )
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setIsSuperAdmin(
        Boolean(
          user?.emailVerified &&
            user.email?.toLowerCase() === TARGET_SYNC_EMAIL.toLowerCase()
        )
      );
    });
    return unsub;
  }, []);

  useEffect(() => {
    let cancelled = false;
    setPendingDraftTranslations({});
    if (!editingDrug?.id) {
      setTranslationsMap({});
      setPublicTranslationsMap({});
      return;
    }
    void Promise.all([
      getDrugFieldTranslations(editingDrug.id),
      getPublicDrugFieldTranslations(editingDrug.id),
    ]).then(([personalItems, publicItems]) => {
      if (cancelled) return;
      const personalMap: Record<string, DrugFieldTranslation> = {};
      for (const item of personalItems) {
        personalMap[item.fieldKey] = item;
      }
      const publicMap: Record<string, DrugFieldTranslation> = {};
      for (const item of publicItems) {
        publicMap[item.fieldKey] = item;
      }
      setTranslationsMap(personalMap);
      setPublicTranslationsMap(publicMap);
    });
    return () => {
      cancelled = true;
    };
  }, [editingDrug?.id]);

  const protectedTranslationTerms = useMemo(
    () =>
      [
        brandName,
        genericName,
        manufacturer,
        marketingCompany,
        packagingCompany,
        ...ingredients.map((ing) => ing.name),
      ].filter((v): v is string => Boolean(v && v.trim())),
    [brandName, genericName, manufacturer, marketingCompany, packagingCompany, ingredients]
  );

  const translationDrugContext = useMemo(
    () => ({
      brandName,
      genericName,
      strength,
      dosageForm,
      manufacturer,
      activeIngredients: ingredients.map((ing) => ing.name).filter(Boolean),
    }),
    [brandName, genericName, strength, dosageForm, manufacturer, ingredients]
  );

  const handleApproveFieldTranslation = async (payload: ApprovedTranslationPayload) => {
    if (editingDrug?.id) {
      const saved = await saveDrugFieldTranslation({
        drugId: editingDrug.id,
        ...payload,
      });
      setTranslationsMap((prev) => ({
        ...prev,
        [saved.fieldKey]: saved,
      }));
      await onDataChanged?.();
    } else {
      const now = new Date().toISOString();
      const draftRecord: DrugFieldTranslation = {
        id: `draft_${payload.fieldKey}`,
        drugId: 'draft',
        fieldKey: payload.fieldKey,
        sourceLang: payload.sourceLang,
        targetLang: payload.targetLang,
        originalText: payload.originalText,
        translatedText: payload.translatedText,
        mode: payload.mode || 'offline_lexicon',
        ...(payload.modelId ? { modelId: payload.modelId } : {}),
        ...(payload.sourceLabel ? { sourceLabel: payload.sourceLabel } : {}),
        editedManually: Boolean(payload.editedManually),
        scope: 'personal',
        approvedAt: now,
        createdAt: now,
        updatedAt: now,
      };
      setPendingDraftTranslations((prev) => ({
        ...prev,
        [payload.fieldKey]: payload,
      }));
      setTranslationsMap((prev) => ({
        ...prev,
        [payload.fieldKey]: draftRecord,
      }));
    }
  };

  const handleDeleteFieldTranslation = async (tr: DrugFieldTranslation) => {
    await requestDelete({
      itemName: tr.fieldKey || 'الترجمة الشخصية',
      itemType: 'ترجمة شخصية لحقل دواء',
      outcomeNote: 'ستُحذف الترجمة المحفوظة فقط مع بقاء النص الأصلي للدواء دون تغيير.',
      recoverable: false,
      onConfirm: async () => {
        if (editingDrug?.id) {
          await deleteDrugFieldTranslation(tr.id);
          setTranslationsMap((prev) => {
            const next = { ...prev };
            delete next[tr.fieldKey];
            return next;
          });
          await onDataChanged?.();
        } else {
          setPendingDraftTranslations((prev) => {
            const next = { ...prev };
            delete next[tr.fieldKey];
            return next;
          });
          setTranslationsMap((prev) => {
            const next = { ...prev };
            delete next[tr.fieldKey];
            return next;
          });
        }
      },
    });
  };

  const handleApprovePublicFieldTranslation = async (payload: ApprovedTranslationPayload) => {
    if (!editingDrug?.id) {
      throw new Error('احفظ بطاقة الدواء أولاً قبل نشر الترجمة للمكتبة العامة.');
    }
    const saved = await publishPublicDrugFieldTranslationLazy({
      drugId: editingDrug.id,
      fieldKey: payload.fieldKey,
      sourceLang: payload.sourceLang,
      targetLang: payload.targetLang,
      originalText: payload.originalText,
      translatedText: payload.translatedText,
      mode: payload.mode || 'offline_lexicon',
      modelId: payload.modelId,
      sourceLabel: payload.sourceLabel,
      editedManually: payload.editedManually,
    });
    setPublicTranslationsMap((prev) => ({
      ...prev,
      [saved.fieldKey]: saved,
    }));
    await onDataChanged?.();
  };

  const handleDeletePublicFieldTranslation = async (tr: DrugFieldTranslation) => {
    if (!editingDrug?.id) return;
    await requestDelete({
      itemName: tr.fieldKey || 'الترجمة العامة',
      itemType: 'ترجمة عامة منشورة',
      impactNote: 'هذه ترجمة عامة قد تظهر لبقية المستخدمين.',
      recoverable: false,
      onConfirm: async () => {
        await deletePublicDrugFieldTranslationLazy(editingDrug.id, tr.fieldKey);
        setPublicTranslationsMap((prev) => {
          const next = { ...prev };
          delete next[tr.fieldKey];
          return next;
        });
        await onDataChanged?.();
      },
    });
  };

  const renderFieldTranslator = (
    fieldKey: string,
    fieldLabel: string,
    originalText: string,
    compact = false
  ) => (
    <FieldTranslatorControl
      fieldKey={fieldKey}
      fieldLabel={fieldLabel}
      originalText={originalText}
      savedTranslation={translationsMap[fieldKey] || null}
      publicTranslation={publicTranslationsMap[fieldKey] || null}
      isSuperAdmin={Boolean(isSuperAdmin && editingDrug?.id)}
      drugContext={translationDrugContext}
      protectedTerms={protectedTranslationTerms}
      compact={compact}
      onApproveTranslation={handleApproveFieldTranslation}
      onDeleteTranslation={handleDeleteFieldTranslation}
      onApprovePublicTranslation={
        isSuperAdmin && editingDrug?.id ? handleApprovePublicFieldTranslation : undefined
      }
      onDeletePublicTranslation={
        isSuperAdmin && editingDrug?.id ? handleDeletePublicFieldTranslation : undefined
      }
    />
  );

  const studioSourceImages = useMemo<StudioSourceImage[]>(
    () =>
      images.map((img, i) => ({
        id: img.id,
        label: img.caption || `صورة ${i + 1}`,
        blob: img.blob,
        existingImageId: img.id,
      })),
    [images]
  );

  const { mainCategories, subCategories, deepCategories, fineCategories, detailCategories } = useMemo(
    () => splitCategoriesByFiveLevels(categories),
    [categories]
  );
  const categoryAncestry = useMemo(
    () => getFiveLevelAncestry(categoryId, categories),
    [categoryId, categories]
  );
  const selectedMainId = categoryAncestry.mainId || '';
  const selectedSubId = categoryAncestry.subId || '';
  const selectedDeepId = categoryAncestry.deepId || '';
  const selectedFineId = categoryAncestry.fineId || '';
  const selectedDetailId = categoryAncestry.detailId || '';

  const filteredSubCategories = useMemo(
    () => (selectedMainId ? subCategories.filter((c) => c.parentId === selectedMainId) : []),
    [subCategories, selectedMainId]
  );
  const filteredDeepCategories = useMemo(
    () => (selectedSubId ? deepCategories.filter((c) => c.parentId === selectedSubId) : []),
    [deepCategories, selectedSubId]
  );
  const filteredFineCategories = useMemo(
    () => (selectedDeepId ? fineCategories.filter((c) => c.parentId === selectedDeepId) : []),
    [fineCategories, selectedDeepId]
  );
  const filteredDetailSubtree = useMemo(
    () => (selectedFineId ? getOrderedSubtreeUnderParent(selectedFineId, categories) : []),
    [selectedFineId, categories]
  );

  const formTargetKey = editingDrug?.id ? `edit:${editingDrug.id}` : 'new';

  useEffect(() => {
    const presetSig = `${presetCategoryId ?? ''}::${presetBarcode ?? ''}`;
    const targetChanged = initializedFormKeyRef.current !== formTargetKey;
    const presetChangedOnNew = !editingDrug && initializedPresetRef.current !== presetSig;

    if (!targetChanged && !presetChangedOnNew) {
      return;
    }

    if (targetChanged) {
      pastSnapshotsRef.current = [];
      futureSnapshotsRef.current = [];
      currentBaselineRef.current = null;
      notifyUndoStateChanged();
    }

    if (appliedDraftIdRef.current && smartDraft?.draft.id === appliedDraftIdRef.current) {
      initializedFormKeyRef.current = formTargetKey;
      initializedPresetRef.current = presetSig;
      hasHydratedDraftRef.current = true;
      return;
    }

    const savedDraft = loadDrugFormDraft(formTargetKey);
    if (savedDraft) {
      initializedFormKeyRef.current = formTargetKey;
      initializedPresetRef.current = presetSig;
      hasCustomImagesRef.current = Boolean(savedDraft.hasCustomImages);

      setGenericName(savedDraft.genericName || '');
      setBrandName(savedDraft.brandName || '');
      setCategoryId(savedDraft.categoryId ?? null);
      setBarcode(savedDraft.barcode || '');
      setBarcodesDraft(savedDraft.barcodesDraft || []);
      setBarcodeExceptionReason(savedDraft.barcodeExceptionReason || '');
      if (savedDraft.barcodesDraft && savedDraft.barcodesDraft.length > 0) {
        setExtraBarcodePanelOpen(true);
      }
      setIngredients(
        savedDraft.ingredients && savedDraft.ingredients.length > 0
          ? savedDraft.ingredients
          : [{ id: generateId(), name: '', strength: '', unit: '', percentage: '' }]
      );
      setFullComposition(savedDraft.fullComposition || '');
      setExcipients(savedDraft.excipients || '');
      setPackSize(savedDraft.packSize || '');
      setDosageForm(savedDraft.dosageForm || '');
      setStrength(savedDraft.strength || '');
      setDosage(savedDraft.dosage || '');
      setAdministration(savedDraft.administration || '');

      setAdultDose(savedDraft.adultDose || '');
      setPediatricDose(savedDraft.pediatricDose || '');
      setWeightBasedDose(savedDraft.weightBasedDose || '');
      setGeriatricDose(savedDraft.geriatricDose || '');
      setRenalDose(savedDraft.renalDose || '');
      setHepaticDose(savedDraft.hepaticDose || '');
      setDosingFrequency(savedDraft.dosingFrequency || '');
      setTreatmentDuration(savedDraft.treatmentDuration || '');
      setMaxDose(savedDraft.maxDose || '');
      setAdministrationInstructions(savedDraft.administrationInstructions || '');
      setOverdoseManagement(savedDraft.overdoseManagement || '');

      setMechanismOfAction(savedDraft.mechanismOfAction || '');
      setIndications(savedDraft.indications || '');
      setContraindications(savedDraft.contraindications || '');
      setSideEffects(savedDraft.sideEffects || '');
      setPharmacodynamics(savedDraft.pharmacodynamics || '');
      setPharmacokinetics(savedDraft.pharmacokinetics || '');
      setWarningsAndPrecautions(savedDraft.warningsAndPrecautions || '');
      setAdverseReactions(savedDraft.adverseReactions || '');
      setPregnancy(savedDraft.pregnancy || '');
      setLactation(savedDraft.lactation || '');
      setPediatricUse(savedDraft.pediatricUse || '');
      setGeriatricUse(savedDraft.geriatricUse || '');
      setRenalImpairment(savedDraft.renalImpairment || '');
      setHepaticImpairment(savedDraft.hepaticImpairment || '');
      setOverdose(savedDraft.overdose || '');
      setMonitoringParameters(savedDraft.monitoringParameters || '');
      setInteractions(savedDraft.interactions || []);

      setManufacturer(savedDraft.manufacturer || '');
      setMarketingCompany(savedDraft.marketingCompany || '');
      setPackagingCompany(savedDraft.packagingCompany || '');
      setCountryOfOrigin(savedDraft.countryOfOrigin || '');
      setRegistrationNumber(savedDraft.registrationNumber || '');
      setPrice(savedDraft.price || '');
      setCurrency(savedDraft.currency || '');
      setPharmacistNotes(savedDraft.pharmacistNotes || '');
      setLinkedAltMap(new Map(savedDraft.linkedAlternatives || []));
      setShowExtendedDosage(Boolean(savedDraft.showExtendedDosage));
      setShowExtendedClinical(Boolean(savedDraft.showExtendedClinical));
      setFieldProvenance(savedDraft.fieldProvenance || {});
      setReviewFields(savedDraft.reviewFields || []);
      setSaveRefsOnSave(savedDraft.saveRefsOnSave ?? true);

      if (editingDrug && !savedDraft.hasCustomImages) {
        setImages(
          editingDrug.images.map((img) => ({
            id: img.id,
            category: img.category,
            caption: img.caption,
            blob: img.blob,
            mimeType: img.mimeType,
            isPrimary: img.isPrimary,
            enhancedFromImageId: img.enhancedFromImageId,
            studioPreset: img.studioPreset,
            createdAt: img.createdAt,
          }))
        );
        hasHydratedDraftRef.current = true;
      } else {
        void loadDraftImages('form', formTargetKey).then((restoredImgs) => {
          if (restoredImgs && restoredImgs.length > 0) {
            setImages(
              restoredImgs.map((img) => ({
                id: img.id,
                category: img.category,
                caption: img.caption,
                blob: img.blob,
                mimeType: img.mimeType,
                isPrimary: Boolean(img.isPrimary),
                enhancedFromImageId: img.enhancedFromImageId,
                studioPreset: img.studioPreset,
                createdAt: img.createdAt || new Date().toISOString(),
              }))
            );
          } else if (editingDrug) {
            setImages(
              editingDrug.images.map((img) => ({
                id: img.id,
                category: img.category,
                caption: img.caption,
                blob: img.blob,
                mimeType: img.mimeType,
                isPrimary: img.isPrimary,
                enhancedFromImageId: img.enhancedFromImageId,
                studioPreset: img.studioPreset,
                createdAt: img.createdAt,
              }))
            );
          }
          currentBaselineRef.current = null;
          hasHydratedDraftRef.current = true;
        });
      }
      return;
    }

    if (!targetChanged && presetChangedOnNew) {
      initializedPresetRef.current = presetSig;
      if (presetCategoryId !== null) setCategoryId(presetCategoryId);
      if (presetBarcode) setBarcode(presetBarcode);
      return;
    }

    initializedFormKeyRef.current = formTargetKey;
    initializedPresetRef.current = presetSig;
    hasCustomImagesRef.current = false;

    if (editingDrug) {
      setGenericName(capitalizeFirstLetter(editingDrug.genericName));
      setBrandName(capitalizeFirstLetter(editingDrug.brandName));
      setCategoryId(editingDrug.categoryId);
      setBarcode(editingDrug.barcode);
      const editPrimaryRow =
        editingDrug.barcodes?.find((b) => b.isPrimary) ||
        editingDrug.barcodes?.find((b) => b.code === editingDrug.barcode) ||
        editingDrug.barcodes?.[0];
      const editExtraRows: PersistedDraftBarcode[] = (editingDrug.barcodes || [])
        .filter((b) => b.id !== editPrimaryRow?.id)
        .map((b) => ({
          id: b.id,
          code: b.code,
          symbology: b.symbology,
          description: b.description || 'باركود إضافي',
          status: b.status || 'current',
          isPrimary: false,
          exceptionReason: b.exceptionReason,
          createdAt: b.createdAt,
        }));
      setBarcodesDraft(editExtraRows);
      setBarcodeExceptionReason(editPrimaryRow?.exceptionReason || '');
      setExtraBarcodePanelOpen(editExtraRows.length > 0);
      setIngredients(
        editingDrug.ingredients.length > 0
          ? editingDrug.ingredients.map((i) => ({
              id: i.id,
              name: capitalizeFirstLetter(i.name),
              strength: i.strength,
              unit: i.unit || '',
              percentage: i.percentage || '',
            }))
          : [{ id: generateId(), name: '', strength: '', unit: '', percentage: '' }]
      );
      setFullComposition(editingDrug.fullComposition || '');
      setExcipients(editingDrug.excipients || '');
      setPackSize(editingDrug.packSize || '');
      setDosageForm(editingDrug.dosageForm);
      setStrength(editingDrug.strength);
      setDosage(editingDrug.dosage);
      setAdministration(editingDrug.administration);

      setAdultDose(editingDrug.adultDose || '');
      setPediatricDose(editingDrug.pediatricDose || '');
      setWeightBasedDose(editingDrug.weightBasedDose || '');
      setGeriatricDose(editingDrug.geriatricDose || '');
      setRenalDose(editingDrug.renalDose || '');
      setHepaticDose(editingDrug.hepaticDose || '');
      setDosingFrequency(editingDrug.dosingFrequency || '');
      setTreatmentDuration(editingDrug.treatmentDuration || '');
      setMaxDose(editingDrug.maxDose || '');
      setAdministrationInstructions(editingDrug.administrationInstructions || '');
      setOverdoseManagement(editingDrug.overdoseManagement || '');

      setMechanismOfAction(editingDrug.mechanismOfAction);
      setIndications(editingDrug.indications);
      setContraindications(editingDrug.contraindications);
      setSideEffects(editingDrug.sideEffects);
      setPharmacodynamics(editingDrug.pharmacodynamics || '');
      setPharmacokinetics(editingDrug.pharmacokinetics || '');
      setWarningsAndPrecautions(editingDrug.warningsAndPrecautions || '');
      setAdverseReactions(editingDrug.adverseReactions || '');
      setPregnancy(editingDrug.pregnancy || '');
      setLactation(editingDrug.lactation || '');
      setPediatricUse(editingDrug.pediatricUse || '');
      setGeriatricUse(editingDrug.geriatricUse || '');
      setRenalImpairment(editingDrug.renalImpairment || '');
      setHepaticImpairment(editingDrug.hepaticImpairment || '');
      setOverdose(editingDrug.overdose || '');
      setMonitoringParameters(editingDrug.monitoringParameters || '');

      setInteractions(
        editingDrug.interactions.map((int) => ({
          id: int.id,
          interactingSubstance: int.interactingSubstance,
          severity: int.severity,
          description: int.description,
          mechanism: int.mechanism || '',
          effect: int.effect || '',
          recommendation: int.recommendation || '',
          sourceName: int.sourceName || '',
          sourceUrl: int.sourceUrl || '',
        }))
      );
      setManufacturer(editingDrug.manufacturer);
      setMarketingCompany(editingDrug.marketingCompany || '');
      setPackagingCompany(editingDrug.packagingCompany || '');
      setCountryOfOrigin(editingDrug.countryOfOrigin);
      setRegistrationNumber(editingDrug.registrationNumber || '');
      setPrice(editingDrug.price);
      setCurrency(editingDrug.currency);
      setPharmacistNotes(editingDrug.pharmacistNotes);
      setImages(
        editingDrug.images.map((img) => ({
          id: img.id,
          category: img.category,
          caption: img.caption,
          blob: img.blob,
          mimeType: img.mimeType,
          isPrimary: img.isPrimary,
          enhancedFromImageId: img.enhancedFromImageId,
          studioPreset: img.studioPreset,
          createdAt: img.createdAt,
        }))
      );

      if (
        editingDrug.adultDose ||
        editingDrug.pediatricDose ||
        editingDrug.renalDose ||
        editingDrug.maxDose
      ) {
        setShowExtendedDosage(true);
      }
      if (
        editingDrug.warningsAndPrecautions ||
        editingDrug.pharmacokinetics ||
        editingDrug.pregnancy
      ) {
        setShowExtendedClinical(true);
      }

      const linked = getLinkedAlternativesForDrug(editingDrug.id, allAlternatives, allDrugs);
      setLinkedAltMap(new Map(linked.map((x) => [x.drug.id, x.link.matchType])));
      void getDrugSfdaMeta(editingDrug.id).then((meta) => {
        if (meta) setSfdaPriceMeta(meta);
      });
      hasHydratedDraftRef.current = true;
    } else if (!smartDraft) {
      setGenericName('');
      setBrandName('');
      setCategoryId(presetCategoryId);
      setBarcode(presetBarcode || '');
      setBarcodesDraft([]);
      setBarcodeExceptionReason('');
      setExtraBarcodePanelOpen(false);
      setIngredients([{ id: generateId(), name: '', strength: '', unit: '', percentage: '' }]);
      setFullComposition('');
      setExcipients('');
      setPackSize('');
      setDosageForm('');
      setStrength('');
      setDosage('');
      setAdministration('');
      setAdultDose('');
      setPediatricDose('');
      setWeightBasedDose('');
      setGeriatricDose('');
      setRenalDose('');
      setHepaticDose('');
      setDosingFrequency('');
      setTreatmentDuration('');
      setMaxDose('');
      setAdministrationInstructions('');
      setOverdoseManagement('');
      setMechanismOfAction('');
      setIndications('');
      setContraindications('');
      setSideEffects('');
      setPharmacodynamics('');
      setPharmacokinetics('');
      setWarningsAndPrecautions('');
      setAdverseReactions('');
      setPregnancy('');
      setLactation('');
      setPediatricUse('');
      setGeriatricUse('');
      setRenalImpairment('');
      setHepaticImpairment('');
      setOverdose('');
      setMonitoringParameters('');
      setInteractions([]);
      setManufacturer('');
      setMarketingCompany('');
      setCountryOfOrigin('');
      setRegistrationNumber('');
      setPrice('');
      setCurrency('');
      setPharmacistNotes('');
      setImages([]);
      setLinkedAltMap(new Map());
      setFieldProvenance({});
      setReviewFields([]);
      setCategoryActionMessage('');
      hasHydratedDraftRef.current = true;
    } else {
      hasHydratedDraftRef.current = true;
    }
  }, [formTargetKey, editingDrug, presetCategoryId, presetBarcode, allAlternatives, allDrugs, smartDraft]);

  useEffect(() => {
    if (!smartDraft) {
      appliedDraftIdRef.current = null;
      return;
    }
    const { draft, mergePolicy } = smartDraft;
    if (appliedDraftIdRef.current === draft.id) return;
    appliedDraftIdRef.current = draft.id;
    commitPendingUndoCheckpoint();

    const shouldSet = (currentVal: string, nextVal: string) =>
      Boolean(nextVal.trim()) && (mergePolicy === 'overwrite' || !currentVal.trim());

    if (shouldSet(brandName, draft.brandName)) setBrandName(capitalizeFirstLetter(draft.brandName));
    if (shouldSet(genericName, draft.genericName)) setGenericName(capitalizeFirstLetter(draft.genericName));
    if (shouldSet(barcode, draft.barcode)) setBarcode(draft.barcode);
    if (
      draft.categorySuggestion?.matchedCategoryId &&
      (mergePolicy === 'overwrite' || !categoryId)
    ) {
      setCategoryId(draft.categorySuggestion.matchedCategoryId);
    }

    if (shouldSet(fullComposition, draft.fullComposition)) setFullComposition(draft.fullComposition);
    if (shouldSet(excipients, draft.excipients)) setExcipients(draft.excipients);
    if (shouldSet(packSize, draft.packSize)) setPackSize(draft.packSize);
    if (shouldSet(dosageForm, draft.dosageForm)) setDosageForm(draft.dosageForm);
    if (shouldSet(strength, draft.strength)) setStrength(draft.strength);
    if (shouldSet(dosage, draft.dosage)) setDosage(draft.dosage);
    if (shouldSet(administration, draft.administration)) setAdministration(draft.administration);

    if (shouldSet(adultDose, draft.adultDose)) setAdultDose(draft.adultDose);
    if (shouldSet(pediatricDose, draft.pediatricDose)) setPediatricDose(draft.pediatricDose);
    if (shouldSet(weightBasedDose, draft.weightBasedDose)) setWeightBasedDose(draft.weightBasedDose);
    if (shouldSet(geriatricDose, draft.geriatricDose)) setGeriatricDose(draft.geriatricDose);
    if (shouldSet(renalDose, draft.renalDose)) setRenalDose(draft.renalDose);
    if (shouldSet(hepaticDose, draft.hepaticDose)) setHepaticDose(draft.hepaticDose);
    if (shouldSet(dosingFrequency, draft.dosingFrequency)) setDosingFrequency(draft.dosingFrequency);
    if (shouldSet(treatmentDuration, draft.treatmentDuration)) setTreatmentDuration(draft.treatmentDuration);
    if (shouldSet(maxDose, draft.maxDose)) setMaxDose(draft.maxDose);
    if (shouldSet(administrationInstructions, draft.administrationInstructions)) {
      setAdministrationInstructions(draft.administrationInstructions);
    }
    if (shouldSet(overdoseManagement, draft.overdoseManagement)) {
      setOverdoseManagement(draft.overdoseManagement);
    }

    if (shouldSet(mechanismOfAction, draft.mechanismOfAction)) {
      setMechanismOfAction(draft.mechanismOfAction);
    }
    if (shouldSet(indications, draft.indications)) setIndications(draft.indications);
    if (shouldSet(contraindications, draft.contraindications)) {
      setContraindications(draft.contraindications);
    }
    if (shouldSet(sideEffects, draft.sideEffects)) setSideEffects(draft.sideEffects);
    if (shouldSet(pharmacodynamics, draft.pharmacodynamics)) setPharmacodynamics(draft.pharmacodynamics);
    if (shouldSet(pharmacokinetics, draft.pharmacokinetics)) setPharmacokinetics(draft.pharmacokinetics);
    if (shouldSet(warningsAndPrecautions, draft.warningsAndPrecautions)) {
      setWarningsAndPrecautions(draft.warningsAndPrecautions);
    }
    if (shouldSet(adverseReactions, draft.adverseReactions)) setAdverseReactions(draft.adverseReactions);
    if (shouldSet(pregnancy, draft.pregnancy)) setPregnancy(draft.pregnancy);
    if (shouldSet(lactation, draft.lactation)) setLactation(draft.lactation);
    if (shouldSet(pediatricUse, draft.pediatricUse)) setPediatricUse(draft.pediatricUse);
    if (shouldSet(geriatricUse, draft.geriatricUse)) setGeriatricUse(draft.geriatricUse);
    if (shouldSet(renalImpairment, draft.renalImpairment)) setRenalImpairment(draft.renalImpairment);
    if (shouldSet(hepaticImpairment, draft.hepaticImpairment)) {
      setHepaticImpairment(draft.hepaticImpairment);
    }
    if (shouldSet(overdose, draft.overdose)) setOverdose(draft.overdose);
    if (shouldSet(monitoringParameters, draft.monitoringParameters)) {
      setMonitoringParameters(draft.monitoringParameters);
    }

    if (shouldSet(manufacturer, draft.manufacturer)) setManufacturer(draft.manufacturer);
    if (shouldSet(marketingCompany, draft.marketingCompany)) setMarketingCompany(draft.marketingCompany);
    if (shouldSet(countryOfOrigin, draft.countryOfOrigin)) {
      setCountryOfOrigin(draft.countryOfOrigin);
    }
    if (shouldSet(registrationNumber, draft.registrationNumber)) {
      setRegistrationNumber(draft.registrationNumber);
    }
    if (shouldSet(price, draft.price)) setPrice(draft.price);
    if (shouldSet(currency, draft.currency)) setCurrency(draft.currency);
    if (shouldSet(pharmacistNotes, draft.pharmacistNotes)) {
      setPharmacistNotes(draft.pharmacistNotes);
    }

    const hasManualIng = ingredients.some((i) => i.name.trim());
    if (draft.ingredients.length > 0 && (mergePolicy === 'overwrite' || !hasManualIng)) {
      setIngredients(
        draft.ingredients.map((i) => ({
          id: generateId(),
          name: capitalizeFirstLetter(i.name),
          strength: i.strength,
          unit: i.unit || '',
          percentage: i.percentage || '',
        }))
      );
    }

    if (draft.interactions.length > 0 && (mergePolicy === 'overwrite' || interactions.length === 0)) {
      setInteractions(
        draft.interactions.map((i) => ({
          id: generateId(),
          interactingSubstance: i.interactingSubstance,
          severity: i.severity,
          description:
            i.description ||
            [i.mechanism, i.effect, i.recommendation].filter(Boolean).join(' — '),
          mechanism: i.mechanism || '',
          effect: i.effect || '',
          recommendation: i.recommendation || '',
          sourceName: i.sourceName || '',
          sourceUrl: i.sourceUrl || '',
        }))
      );
    }

    if (
      draft.adultDose ||
      draft.pediatricDose ||
      draft.renalDose ||
      draft.hepaticDose ||
      draft.maxDose ||
      draft.dosingFrequency
    ) {
      setShowExtendedDosage(true);
    }
    if (
      draft.warningsAndPrecautions ||
      draft.pharmacokinetics ||
      draft.pharmacodynamics ||
      draft.pregnancy ||
      draft.lactation
    ) {
      setShowExtendedClinical(true);
    }

    if (draft.images.length > 0) {
      setImages((prev) => {
        const existingIds = new Set(prev.map((p) => p.id));
        const existingFps = new Set(prev.map((p) => buildImageFingerprint(p.blob)));
        const additions: DraftImage[] = draft.images
          .filter(
            (img) =>
              !existingIds.has(img.id) && !existingFps.has(buildImageFingerprint(img.blob))
          )
          .map((img, idx) => ({
            id: img.id,
            category: img.category,
            caption: img.caption,
            blob: img.blob,
            mimeType: img.mimeType,
            isPrimary: prev.length === 0 && idx === 0,
            createdAt: new Date().toISOString(),
          }));
        return [...prev, ...additions];
      });
    }

    setFieldProvenance(draft.fieldSources);
    setReviewFields(draft.fieldsNeedingReview);
    setSaveRefsOnSave(draft.externalSources.length > 0);
    if (draft.sfdaPriceMeta) {
      setSfdaPriceMeta(draft.sfdaPriceMeta);
      const draftCandidate =
        draft.sfdaPriceMeta.status === 'official_found'
          ? draft.sfdaPriceMeta.officialPrice
          : draft.sfdaPriceMeta.recommendedPrice;
      if (
        draftCandidate &&
        price.trim() &&
        price.trim() !== draftCandidate &&
        mergePolicy === 'fill-empty'
      ) {
        setPendingSfdaPricePrompt({
          price: draftCandidate,
          currency: draft.sfdaPriceMeta.currency || 'SAR',
          priceType: draft.sfdaPriceMeta.priceType || 'official',
          updatedAt: draft.sfdaPriceMeta.updatedAt || '',
          sourceName: draft.sfdaPriceMeta.sourceName,
          sourceUrl: draft.sfdaPriceMeta.sourceUrl,
        });
      }
    }
    if (draft.englishSections && Object.keys(draft.englishSections).length > 0) {
      setEnglishSectionsToSave(draft.englishSections);
    }
    setCategoryActionMessage('');
  }, [smartDraft]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!fallbackImages || fallbackImages.length === 0) {
      appliedFallbackRef.current = false;
      return;
    }
    if (appliedFallbackRef.current) return;
    appliedFallbackRef.current = true;
    hasCustomImagesRef.current = true;
    setImages((prev) => {
      const existingIds = new Set(prev.map((p) => p.id));
      const existingFps = new Set(prev.map((p) => buildImageFingerprint(p.blob)));
      const additions: DraftImage[] = fallbackImages
        .filter(
          (img) =>
            !existingIds.has(img.id) && !existingFps.has(buildImageFingerprint(img.blob))
        )
        .map((img, idx) => ({
          id: img.id,
          category: img.category,
          caption: img.caption,
          blob: img.blob,
          mimeType: img.mimeType,
          isPrimary: prev.length === 0 && idx === 0,
          createdAt: new Date().toISOString(),
        }));
      return [...prev, ...additions];
    });
  }, [fallbackImages]);

  const latestFormDraftRef = useRef<Parameters<typeof saveDrugFormDraft>[0] | null>(null);
  latestFormDraftRef.current = {
    targetKey: formTargetKey,
    genericName,
    brandName,
    categoryId,
    barcode,
    barcodesDraft,
    barcodeExceptionReason,
    ingredients,
    fullComposition,
    excipients,
    packSize,
    dosageForm,
    strength,
    dosage,
    administration,
    adultDose,
    pediatricDose,
    weightBasedDose,
    geriatricDose,
    renalDose,
    hepaticDose,
    dosingFrequency,
    treatmentDuration,
    maxDose,
    administrationInstructions,
    overdoseManagement,
    mechanismOfAction,
    indications,
    contraindications,
    sideEffects,
    pharmacodynamics,
    pharmacokinetics,
    warningsAndPrecautions,
    adverseReactions,
    pregnancy,
    lactation,
    pediatricUse,
    geriatricUse,
    renalImpairment,
    hepaticImpairment,
    overdose,
    monitoringParameters,
    interactions,
    manufacturer,
    marketingCompany,
    packagingCompany,
    countryOfOrigin,
    registrationNumber,
    price,
    currency,
    pharmacistNotes,
    linkedAlternatives: Array.from(linkedAltMap.entries()),
    showExtendedDosage,
    showExtendedClinical,
    fieldProvenance,
    reviewFields,
    saveRefsOnSave,
    hasCustomImages: hasCustomImagesRef.current,
  };

  useEffect(() => {
    if (!hasHydratedDraftRef.current) return;
    const timer = window.setTimeout(() => {
      if (latestFormDraftRef.current) {
        saveDrugFormDraft(latestFormDraftRef.current);
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [
    formTargetKey,
    genericName,
    brandName,
    categoryId,
    barcode,
    barcodesDraft,
    barcodeExceptionReason,
    ingredients,
    fullComposition,
    excipients,
    packSize,
    dosageForm,
    strength,
    dosage,
    administration,
    adultDose,
    pediatricDose,
    weightBasedDose,
    geriatricDose,
    renalDose,
    hepaticDose,
    dosingFrequency,
    treatmentDuration,
    maxDose,
    administrationInstructions,
    overdoseManagement,
    mechanismOfAction,
    indications,
    contraindications,
    sideEffects,
    pharmacodynamics,
    pharmacokinetics,
    warningsAndPrecautions,
    adverseReactions,
    pregnancy,
    lactation,
    pediatricUse,
    geriatricUse,
    renalImpairment,
    hepaticImpairment,
    overdose,
    monitoringParameters,
    interactions,
    manufacturer,
    marketingCompany,
    packagingCompany,
    countryOfOrigin,
    registrationNumber,
    price,
    currency,
    pharmacistNotes,
    linkedAltMap,
    showExtendedDosage,
    showExtendedClinical,
    fieldProvenance,
    reviewFields,
    saveRefsOnSave,
  ]);

  useEffect(() => {
    if (!hasHydratedDraftRef.current) return;
    if (!editingDrug || hasCustomImagesRef.current) {
      void saveDraftImages(
        'form',
        formTargetKey,
        images.map((img) => ({
          id: img.id,
          category: img.category,
          caption: img.caption,
          blob: img.blob,
          mimeType: img.mimeType,
          isPrimary: img.isPrimary,
          enhancedFromImageId: img.enhancedFromImageId,
          studioPreset: img.studioPreset,
          createdAt: img.createdAt,
        }))
      );
    }
  }, [formTargetKey, editingDrug, images]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const flushDraftNow = () => {
      if (hasHydratedDraftRef.current && latestFormDraftRef.current) {
        saveDrugFormDraft(latestFormDraftRef.current);
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flushDraftNow();
    };
    window.addEventListener('pagehide', flushDraftNow);
    window.addEventListener('beforeunload', flushDraftNow);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pagehide', flushDraftNow);
      window.removeEventListener('beforeunload', flushDraftNow);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const buildCurrentUndoSnapshot = (): FormUndoSnapshot => ({
    genericName,
    brandName,
    categoryId,
    barcode,
    barcodesDraft: barcodesDraft.map((b) => ({ ...b })),
    barcodeExceptionReason,
    ingredients: ingredients.map((i) => ({ ...i })),
    fullComposition,
    excipients,
    packSize,
    dosageForm,
    strength,
    dosage,
    administration,
    adultDose,
    pediatricDose,
    weightBasedDose,
    geriatricDose,
    renalDose,
    hepaticDose,
    dosingFrequency,
    treatmentDuration,
    maxDose,
    administrationInstructions,
    overdoseManagement,
    mechanismOfAction,
    indications,
    contraindications,
    sideEffects,
    pharmacodynamics,
    pharmacokinetics,
    warningsAndPrecautions,
    adverseReactions,
    pregnancy,
    lactation,
    pediatricUse,
    geriatricUse,
    renalImpairment,
    hepaticImpairment,
    overdose,
    monitoringParameters,
    interactions: interactions.map((i) => ({ ...i })),
    manufacturer,
    marketingCompany,
    packagingCompany,
    countryOfOrigin,
    registrationNumber,
    price,
    currency,
    pharmacistNotes,
    images: images.map((im) => ({ ...im })),
    linkedAltEntries: Array.from(linkedAltMap.entries()),
    showExtendedDosage,
    showExtendedClinical,
    fieldProvenance: { ...fieldProvenance },
    reviewFields: [...reviewFields],
    saveRefsOnSave,
    hasCustomImages: hasCustomImagesRef.current,
  });

  const latestUndoSnapBuilderRef = useRef<() => FormUndoSnapshot>(buildCurrentUndoSnapshot);
  latestUndoSnapBuilderRef.current = buildCurrentUndoSnapshot;

  const commitPendingUndoCheckpoint = () => {
    if (!hasHydratedDraftRef.current) return;
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    const snap = latestUndoSnapBuilderRef.current();
    const sig = computeFormSnapshotSignature(snap);
    if (!currentBaselineRef.current) {
      currentBaselineRef.current = { sig, snap };
      notifyUndoStateChanged();
      return;
    }
    if (currentBaselineRef.current.sig !== sig) {
      pastSnapshotsRef.current = [
        ...pastSnapshotsRef.current.slice(-39),
        currentBaselineRef.current.snap,
      ];
      currentBaselineRef.current = { sig, snap };
      futureSnapshotsRef.current = [];
      notifyUndoStateChanged();
    }
  };

  const applyUndoSnapshot = (snap: FormUndoSnapshot) => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    isApplyingUndoRedoRef.current = true;
    hasCustomImagesRef.current = snap.hasCustomImages;
    setGenericName(snap.genericName);
    setBrandName(snap.brandName);
    setCategoryId(snap.categoryId);
    setBarcode(snap.barcode);
    setBarcodesDraft((snap.barcodesDraft || []).map((b) => ({ ...b })));
    setBarcodeExceptionReason(snap.barcodeExceptionReason || '');
    setIngredients(snap.ingredients.map((i) => ({ ...i })));
    setFullComposition(snap.fullComposition);
    setExcipients(snap.excipients);
    setPackSize(snap.packSize);
    setDosageForm(snap.dosageForm);
    setStrength(snap.strength);
    setDosage(snap.dosage);
    setAdministration(snap.administration);
    setAdultDose(snap.adultDose);
    setPediatricDose(snap.pediatricDose);
    setWeightBasedDose(snap.weightBasedDose);
    setGeriatricDose(snap.geriatricDose);
    setRenalDose(snap.renalDose);
    setHepaticDose(snap.hepaticDose);
    setDosingFrequency(snap.dosingFrequency);
    setTreatmentDuration(snap.treatmentDuration);
    setMaxDose(snap.maxDose);
    setAdministrationInstructions(snap.administrationInstructions);
    setOverdoseManagement(snap.overdoseManagement);
    setMechanismOfAction(snap.mechanismOfAction);
    setIndications(snap.indications);
    setContraindications(snap.contraindications);
    setSideEffects(snap.sideEffects);
    setPharmacodynamics(snap.pharmacodynamics);
    setPharmacokinetics(snap.pharmacokinetics);
    setWarningsAndPrecautions(snap.warningsAndPrecautions);
    setAdverseReactions(snap.adverseReactions);
    setPregnancy(snap.pregnancy);
    setLactation(snap.lactation);
    setPediatricUse(snap.pediatricUse);
    setGeriatricUse(snap.geriatricUse);
    setRenalImpairment(snap.renalImpairment);
    setHepaticImpairment(snap.hepaticImpairment);
    setOverdose(snap.overdose);
    setMonitoringParameters(snap.monitoringParameters);
    setInteractions(snap.interactions.map((i) => ({ ...i })));
    setManufacturer(snap.manufacturer);
    setMarketingCompany(snap.marketingCompany);
    setPackagingCompany(snap.packagingCompany);
    setCountryOfOrigin(snap.countryOfOrigin);
    setRegistrationNumber(snap.registrationNumber);
    setPrice(snap.price);
    setCurrency(snap.currency);
    setPharmacistNotes(snap.pharmacistNotes);
    setImages(snap.images.map((im) => ({ ...im })));
    setLinkedAltMap(new Map(snap.linkedAltEntries));
    setShowExtendedDosage(snap.showExtendedDosage);
    setShowExtendedClinical(snap.showExtendedClinical);
    setFieldProvenance({ ...snap.fieldProvenance });
    setReviewFields([...snap.reviewFields]);
    setSaveRefsOnSave(snap.saveRefsOnSave);
    currentBaselineRef.current = { sig: computeFormSnapshotSignature(snap), snap };
  };

  const applyUndoSnapshotRef = useRef(applyUndoSnapshot);
  applyUndoSnapshotRef.current = applyUndoSnapshot;

  useEffect(() => {
    const unregister = registerFormUndoBridge({
      canUndo: () => pastSnapshotsRef.current.length > 0,
      canRedo: () => futureSnapshotsRef.current.length > 0,
      getUndoCount: () => pastSnapshotsRef.current.length,
      getRedoCount: () => futureSnapshotsRef.current.length,
      getUndoLabel: () => 'تعديل بيانات الدواء',
      getRedoLabel: () => 'إعادة تعديل بيانات الدواء',
      undo: () => {
        commitPendingUndoCheckpoint();
        const prev = pastSnapshotsRef.current[pastSnapshotsRef.current.length - 1];
        if (!prev) return;
        pastSnapshotsRef.current = pastSnapshotsRef.current.slice(0, -1);
        const curr = latestUndoSnapBuilderRef.current();
        futureSnapshotsRef.current = [...futureSnapshotsRef.current.slice(-39), curr];
        applyUndoSnapshotRef.current(prev);
        notifyUndoStateChanged();
      },
      redo: () => {
        const next = futureSnapshotsRef.current[futureSnapshotsRef.current.length - 1];
        if (!next) return;
        futureSnapshotsRef.current = futureSnapshotsRef.current.slice(0, -1);
        const curr = latestUndoSnapBuilderRef.current();
        pastSnapshotsRef.current = [...pastSnapshotsRef.current.slice(-39), curr];
        applyUndoSnapshotRef.current(next);
        notifyUndoStateChanged();
      },
    });
    return () => {
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
        undoTimerRef.current = null;
      }
      unregister();
    };
  }, []);

  useEffect(() => {
    if (!hasHydratedDraftRef.current) return;
    if (isApplyingUndoRedoRef.current) {
      isApplyingUndoRedoRef.current = false;
      return;
    }
    const snap = buildCurrentUndoSnapshot();
    const sig = computeFormSnapshotSignature(snap);
    if (!currentBaselineRef.current) {
      currentBaselineRef.current = { sig, snap };
      return;
    }
    if (currentBaselineRef.current.sig === sig) return;

    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
    }
    undoTimerRef.current = window.setTimeout(() => {
      undoTimerRef.current = null;
      const latestSnap = latestUndoSnapBuilderRef.current();
      const latestSig = computeFormSnapshotSignature(latestSnap);
      if (currentBaselineRef.current && currentBaselineRef.current.sig !== latestSig) {
        pastSnapshotsRef.current = [
          ...pastSnapshotsRef.current.slice(-39),
          currentBaselineRef.current.snap,
        ];
        currentBaselineRef.current = { sig: latestSig, snap: latestSnap };
        futureSnapshotsRef.current = [];
        notifyUndoStateChanged();
      }
    }, 400);
  }, [
    formTargetKey,
    genericName,
    brandName,
    categoryId,
    barcode,
    barcodesDraft,
    barcodeExceptionReason,
    ingredients,
    fullComposition,
    excipients,
    packSize,
    dosageForm,
    strength,
    dosage,
    administration,
    adultDose,
    pediatricDose,
    weightBasedDose,
    geriatricDose,
    renalDose,
    hepaticDose,
    dosingFrequency,
    treatmentDuration,
    maxDose,
    administrationInstructions,
    overdoseManagement,
    mechanismOfAction,
    indications,
    contraindications,
    sideEffects,
    pharmacodynamics,
    pharmacokinetics,
    warningsAndPrecautions,
    adverseReactions,
    pregnancy,
    lactation,
    pediatricUse,
    geriatricUse,
    renalImpairment,
    hepaticImpairment,
    overdose,
    monitoringParameters,
    interactions,
    manufacturer,
    marketingCompany,
    packagingCompany,
    countryOfOrigin,
    registrationNumber,
    price,
    currency,
    pharmacistNotes,
    images,
    linkedAltMap,
    showExtendedDosage,
    showExtendedClinical,
    fieldProvenance,
    reviewFields,
    saveRefsOnSave,
  ]);

  const handleApproveSuggestedCategory = async () => {
    const sug = smartDraft?.draft.categorySuggestion;
    if (!sug || creatingCategory) return;
    setCreatingCategory(true);
    setCategoryActionMessage('');
    try {
      const workingCats = [...categories];
      let parentId: string | null = null;
      let deepestCat: Category | null = null;

      const levels = [
        { ar: sug.suggestedMainAr, en: sug.suggestedMainEn },
        { ar: sug.suggestedSubAr, en: sug.suggestedSubEn },
        { ar: sug.suggestedNestedAr, en: sug.suggestedNestedEn },
      ].filter((lvl) => (lvl.ar || lvl.en).trim().length > 0);

      for (const lvl of levels) {
        const nameAr = (lvl.ar || lvl.en).trim();
        const nameEn = (lvl.en || '').trim();
        const existing = findCategoryByNormalizedName(workingCats, parentId, nameAr, nameEn);
        if (existing) {
          parentId = existing.id;
          deepestCat = existing;
        } else {
          const created = await saveCategory({
            nameAr,
            nameEn,
            parentId,
            description: sug.reason || '',
          });
          workingCats.push(created);
          parentId = created.id;
          deepestCat = created;
        }
      }

      if (deepestCat) {
        setCategoryId(deepestCat.id);
        await onDataChanged?.();
        setCategoryActionMessage(`تم ربط التصنيف بنجاح: ${deepestCat.nameAr || deepestCat.nameEn}`);
      }
    } finally {
      setCreatingCategory(false);
    }
  };

  const openQuickCategory = (targetMode: 'main' | 'sub' | 'deep' | 'fine' | 'detail') => {
    if (quickCatMode === targetMode) {
      setQuickCatMode(null);
      setQuickCatError('');
      return;
    }
    setQuickCatMode(targetMode);
    setQuickCatNameAr('');
    setQuickCatNameEn('');
    setQuickCatError('');
    setCategoryActionMessage('');
    if (targetMode === 'main') {
      setQuickCatParentId('');
    } else if (targetMode === 'sub') {
      setQuickCatParentId(selectedMainId || mainCategories[0]?.id || '');
    } else if (targetMode === 'deep') {
      setQuickCatParentId(selectedSubId || filteredSubCategories[0]?.id || subCategories[0]?.id || '');
    } else if (targetMode === 'fine') {
      setQuickCatParentId(selectedDeepId || filteredDeepCategories[0]?.id || deepCategories[0]?.id || '');
    } else {
      setQuickCatParentId(
        selectedDetailId || selectedFineId || filteredFineCategories[0]?.id || fineCategories[0]?.id || ''
      );
    }
  };

  const handleSaveQuickCategory = async () => {
    if (!quickCatMode || creatingCategory) return;
    const ar = quickCatNameAr.trim();
    const en = quickCatNameEn.trim();
    if (!ar && !en) {
      setQuickCatError('يرجى كتابة اسم التصنيف بالعربية أو الإنجليزية.');
      return;
    }

    let parentForNew: string | null = null;
    if (quickCatMode === 'sub') {
      parentForNew = quickCatParentId || selectedMainId || null;
      if (!parentForNew) {
        setQuickCatError('اختر التصنيف الرئيسي الذي سيندرج تحته التصنيف الفرعي أولاً.');
        return;
      }
    } else if (quickCatMode === 'deep') {
      parentForNew = quickCatParentId || selectedSubId || null;
      if (!parentForNew) {
        setQuickCatError('اختر التصنيف الفرعي الذي سيندرج تحته التصنيف العميق أولاً.');
        return;
      }
    } else if (quickCatMode === 'fine') {
      parentForNew = quickCatParentId || selectedDeepId || null;
      if (!parentForNew) {
        setQuickCatError('اختر التصنيف العميق الذي سيندرج تحته التصنيف الأدق أولاً.');
        return;
      }
    } else if (quickCatMode === 'detail') {
      parentForNew = quickCatParentId || selectedDetailId || selectedFineId || null;
      if (!parentForNew) {
        setQuickCatError('اختر التصنيف الأدق (أو التصنيف التفصيلي الأب) أولاً.');
        return;
      }
    }

    setQuickCatError('');
    setCreatingCategory(true);
    try {
      const existing = findCategoryByNormalizedName(
        categories,
        parentForNew,
        ar,
        en
      );
      if (existing) {
        setCategoryId(existing.id);
        setCategoryActionMessage(
          `التصنيف محفوظ مسبقاً — تم اختياره وربطه: ${existing.nameEn || existing.nameAr}`
        );
        setQuickCatMode(null);
        setQuickCatNameAr('');
        setQuickCatNameEn('');
        return;
      }

      const created = await saveCategory({
        nameAr: ar,
        nameEn: en,
        parentId: parentForNew,
        icon:
          quickCatMode === 'main'
            ? 'folder'
            : quickCatMode === 'sub'
              ? 'layers'
              : quickCatMode === 'deep'
                ? 'tag'
                : 'bookmark',
      });
      setCategoryId(created.id);
      await onDataChanged?.();
      setCategoryActionMessage(
        `تم حفظ وربط التصنيف الجديد: ${created.nameEn || created.nameAr}`
      );
      setQuickCatMode(null);
      setQuickCatNameAr('');
      setQuickCatNameEn('');
    } catch (err) {
      setQuickCatError(
        err instanceof Error ? err.message : 'تعذر حفظ التصنيف الجديد.'
      );
    } finally {
      setCreatingCategory(false);
    }
  };

  const completeness = useMemo(
    () =>
      evaluateDrugProfileCompleteness({
        brandName,
        genericName,
        barcode,
        categoryId,
        ingredients,
        fullComposition,
        excipients,
        dosageForm,
        strength,
        packSize,
        dosage,
        adultDose,
        pediatricDose,
        weightBasedDose,
        geriatricDose,
        renalDose,
        hepaticDose,
        dosingFrequency,
        treatmentDuration,
        maxDose,
        administration,
        administrationInstructions,
        overdoseManagement,
        indications,
        mechanismOfAction,
        pharmacodynamics,
        pharmacokinetics,
        contraindications,
        warningsAndPrecautions,
        sideEffects,
        adverseReactions,
        pregnancy,
        lactation,
        pediatricUse,
        geriatricUse,
        renalImpairment,
        hepaticImpairment,
        overdose,
        monitoringParameters,
        interactions,
        manufacturer,
        marketingCompany,
        countryOfOrigin,
        registrationNumber,
        price,
        imagesCount: images.length,
      }),
    [
      brandName,
      genericName,
      barcode,
      categoryId,
      ingredients,
      fullComposition,
      excipients,
      dosageForm,
      strength,
      packSize,
      dosage,
      adultDose,
      pediatricDose,
      weightBasedDose,
      geriatricDose,
      renalDose,
      hepaticDose,
      dosingFrequency,
      treatmentDuration,
      maxDose,
      administration,
      administrationInstructions,
      overdoseManagement,
      indications,
      mechanismOfAction,
      pharmacodynamics,
      pharmacokinetics,
      contraindications,
      warningsAndPrecautions,
      sideEffects,
      adverseReactions,
      pregnancy,
      lactation,
      pediatricUse,
      geriatricUse,
      renalImpairment,
      hepaticImpairment,
      overdose,
      monitoringParameters,
      interactions,
      manufacturer,
      marketingCompany,
      countryOfOrigin,
      registrationNumber,
      price,
      images.length,
    ]
  );

  const showMissingFieldTags = Boolean(smartDraft);

  const reviewFieldSet = useMemo(() => new Set(reviewFields), [reviewFields]);
  const hasManualInput = useMemo(() => {
    return Boolean(
      brandName.trim() ||
        genericName.trim() ||
        dosageForm.trim() ||
        strength.trim() ||
        hasRichTextContent(dosage) ||
        hasRichTextContent(indications) ||
        manufacturer.trim() ||
        ingredients.some((i) => i.name.trim())
    );
  }, [
    brandName,
    genericName,
    dosageForm,
    strength,
    dosage,
    indications,
    manufacturer,
    ingredients,
  ]);

  const linkedSet = useMemo(() => new Set(linkedAltMap.keys()), [linkedAltMap]);

  const smartCandidates = useMemo(() => {
    return findAlternativeCandidates(
      {
        id: editingDrug?.id,
        ingredients,
        strength,
        dosageForm,
        administration,
        genericName,
      },
      allDrugs,
      linkedSet
    );
  }, [editingDrug?.id, ingredients, strength, dosageForm, administration, genericName, allDrugs, linkedSet]);

  const manualCandidates = useMemo(() => {
    const q = manualAltSearch.trim().toLowerCase();
    if (!q) return [];
    return allDrugs
      .filter((d) => d.id !== editingDrug?.id)
      .filter((d) => {
        const hay = `${d.brandName} ${d.genericName} ${d.strength} ${d.manufacturer}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 8);
  }, [manualAltSearch, allDrugs, editingDrug?.id]);

  const duplicateBarcodeDrug = useMemo(() => {
    const candidateCodes = [
      barcode.trim(),
      ...barcodesDraft.map((b) => b.code.trim()),
    ].filter(Boolean);
    for (const rawCode of candidateCodes) {
      const parsed = parseGS1Barcode(rawCode);
      if (!parsed.primaryCode) continue;
      const hit = allDrugs.find((d) => {
        if (d.id === editingDrug?.id) return false;
        // Sibling copies sharing categoryGroupId in a DIFFERENT category may legitimately share barcodes
        if (
          editingDrug?.categoryGroupId &&
          d.categoryGroupId &&
          editingDrug.categoryGroupId === d.categoryGroupId &&
          isDifferentCategory(categoryId, d.categoryId)
        ) {
          return false;
        }
        return (
          (d.barcode && barcodesMatch(d.barcode, parsed)) ||
          (Array.isArray(d.barcodes) &&
            d.barcodes.some((bc) => bc.code && barcodesMatch(bc.code, parsed)))
        );
      });
      if (hit) return hit;
    }
    return null;
  }, [barcode, barcodesDraft, allDrugs, editingDrug?.id, editingDrug?.categoryGroupId, categoryId]);

  const rawDuplicateCandidate = useMemo(
    () => ({
      id: editingDrug?.id,
      barcode,
      barcodes: barcodesDraft.map((b) => ({ code: b.code })),
      brandName,
      genericName,
      strength,
      dosageForm,
      administration,
      manufacturer,
      fullComposition,
      ingredients,
    }),
    [
      editingDrug?.id,
      barcode,
      barcodesDraft,
      brandName,
      genericName,
      strength,
      dosageForm,
      administration,
      manufacturer,
      fullComposition,
      ingredients,
    ]
  );

  const deferredDuplicateCandidate = useDeferredValue(rawDuplicateCandidate);

  const duplicateDrugMatch = useMemo(() => {
    return findDuplicateDrugMatch(deferredDuplicateCandidate, allDrugs, editingDrug?.id);
  }, [deferredDuplicateCandidate, allDrugs, editingDrug?.id]);

  const duplicateMatchKey = duplicateDrugMatch
    ? `${duplicateDrugMatch.drug.id}:${duplicateDrugMatch.level}`
    : null;

  const isCrossCategoryDuplicateMatch = Boolean(
    !editingDrug &&
      duplicateDrugMatch &&
      isDifferentCategory(categoryId, duplicateDrugMatch.drug.categoryId) &&
      (duplicateDrugMatch.tier === 'confirmed_duplicate' ||
        duplicateDrugMatch.evaluation?.relation === 'barcode_conflict')
  );

  const isCrossCategoryBarcodeMatch = Boolean(
    !editingDrug &&
      duplicateBarcodeDrug &&
      isDifferentCategory(categoryId, duplicateBarcodeDrug.categoryId)
  );

  useEffect(() => {
    setAllowDuplicateSaveOverride(false);
    setDismissedDuplicateKey(null);
  }, [duplicateMatchKey]);

  const linkedDrugsList = useMemo(() => {
    const map = new Map(allDrugs.map((d) => [d.id, d]));
    return Array.from(linkedAltMap.entries())
      .map(([id, matchType]) => ({ drug: map.get(id), matchType }))
      .filter((x): x is { drug: DrugFull; matchType: AlternativeMatchType } => Boolean(x.drug));
  }, [linkedAltMap, allDrugs]);

  const toggleLinkAlternative = (drugId: string, matchType: AlternativeMatchType) => {
    setLinkedAltMap((prev) => {
      const next = new Map(prev);
      if (next.has(drugId)) next.delete(drugId);
      else next.set(drugId, matchType);
      return next;
    });
  };

  // Image handlers
  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (selectedFiles.length === 0) return;
    const existingFps = new Set(images.map((img) => buildImageFingerprint(img.blob)));
    const added: DraftImage[] = [];
    for (let i = 0; i < selectedFiles.length; i++) {
      const file = selectedFiles[i];
      try {
        const asset = await readAndValidateImageBlob(file, file.name);
        const fp = buildImageFingerprint(asset.blob);
        if (existingFps.has(fp)) continue;
        existingFps.add(fp);
        added.push({
          id: generateId(),
          category: images.length === 0 && added.length === 0 ? 'carton_front' : 'other',
          caption: '',
          blob: asset.blob,
          mimeType: asset.mimeType,
          isPrimary: images.length === 0 && added.length === 0,
          createdAt: new Date().toISOString(),
        });
      } catch {
        // skip unsupported non-image files cleanly
      }
    }
    if (added.length > 0) {
      commitPendingUndoCheckpoint();
      hasCustomImagesRef.current = true;
      setImages((prev) => [...prev, ...added]);
    }
  };

  const handleLookupSfdaPrice = async (source: PriceSearchSourceId = selectedPriceSource) => {
    if (sfdaLookupLoading) return;
    setSelectedPriceSource(source);
    if (
      !barcode.trim() &&
      !brandName.trim() &&
      !genericName.trim() &&
      !registrationNumber.trim()
    ) {
      setSfdaLookupError(
        'يرجى إدخال الباركود أو رقم التسجيل أو اسم الدواء التجاري/العلمي أولاً للبحث عن السعر.'
      );
      return;
    }
    setSfdaLookupLoading(true);
    setSfdaLookupError('');
    setPendingSfdaPricePrompt(null);
    setSfdaPreviewMeta(null);
    try {
      const res = await lookupSfdaPriceByBarcodeOrDrug({
        countryCode: activeCountryCode,
        barcode,
        brandName,
        genericName,
        strength,
        dosageForm,
        packSize,
        manufacturer,
        registrationNumber,
        source,
        includeCommercialComparison: true,
        forceRefresh: true,
      });
      const evaluated = evaluateSafePriceApplication({
        currentPrice: price,
        currentCurrency: currency,
        sfdaResult: res,
        previousMeta: sfdaPriceMeta,
        manualApprovalOnly: true,
      });
      // Preview ONLY — do NOT alter `price` or saved metadata until user explicitly approves
      setSfdaPreviewMeta(evaluated.nextMeta);

      if (evaluated.action === 'error') {
        setSfdaLookupError(res.failureReason || res.message || 'تعذر الاتصال بمصادر الأسعار.');
      } else if (evaluated.action === 'confirm_update' && evaluated.candidatePriceStr) {
        setPendingSfdaPricePrompt({
          price: evaluated.candidatePriceStr,
          originalPrice: res.originalPrice || undefined,
          discountPrice: res.discountPrice || undefined,
          currency: res.currency || getCountryMarketByCode(activeCountryCode).currency,
          countryCode: res.countryCode || activeCountryCode,
          priceUnitMode: res.priceUnitMode || 'pack',
          unitPrice: res.unitPrice || undefined,
          packTotalPrice: res.packTotalPrice || undefined,
          priceType: evaluated.candidatePriceType,
          updatedAt: res.updatedAt || res.lastCheckedAt,
          sourceName: res.sourceName,
          sourceUrl: res.sourceUrl,
        });
      }
    } catch (err) {
      setSfdaLookupError(
        err instanceof Error ? err.message : 'تعذر البحث عن السعر حالياً.'
      );
    } finally {
      setSfdaLookupLoading(false);
    }
  };

  const handleAutoFetchImages = async () => {
    if (fetchingAutoImages) return;
    if (!brandName.trim() && !genericName.trim() && !barcode.trim()) {
      setAutoImagesMessage('أدخل الاسم التجاري أو العلمي أو الباركود أولاً لجلب صور المنتج.');
      return;
    }
    setFetchingAutoImages(true);
    setAutoImagesMessage('');
    try {
      const res = await fetchAutoProductImages({
        brandName,
        genericName,
        strength,
        dosageForm,
        manufacturer,
        barcode,
        candidates: smartDraft?.draft.suggestedProductImages,
        limit: 3,
      });
      if (res.captured.length === 0) {
        setAutoImagesMessage(
          'لم يتم العثور على صور مطابقة موثوقة في DailyMed أو Wikimedia لهذا الدواء.'
        );
        return;
      }
      const existingFps = new Set(images.map((img) => buildImageFingerprint(img.blob)));
      const additions: DraftImage[] = [];
      for (const cap of res.captured) {
        const fp = buildImageFingerprint(cap.blob);
        if (existingFps.has(fp)) continue;
        existingFps.add(fp);
        additions.push({
          id: cap.id || generateId(),
          category: cap.category || 'carton_front',
          caption: cap.caption,
          blob: cap.blob,
          mimeType: cap.mimeType,
          isPrimary: images.length === 0 && additions.length === 0,
          createdAt: new Date().toISOString(),
        });
      }
      if (additions.length === 0) {
        setAutoImagesMessage('الصور الرسمية المكتشفة مضافة بالفعل في المعرض.');
        return;
      }
      commitPendingUndoCheckpoint();
      hasCustomImagesRef.current = true;
      setImages((prev) => [...prev, ...additions]);
      setAutoImagesMessage(`تم جلب ${additions.length} صورة منتج تلقائياً وإضافتها إلى المعرض.`);
    } catch (err) {
      setAutoImagesMessage(
        err instanceof Error ? err.message : 'تعذر جلب صور المنتج تلقائياً.'
      );
    } finally {
      setFetchingAutoImages(false);
    }
  };

  const handleCameraCaptured = (blob: Blob) => {
    commitPendingUndoCheckpoint();
    hasCustomImagesRef.current = true;
    const fp = buildImageFingerprint(blob);
    setImages((prev) => {
      if (prev.some((img) => buildImageFingerprint(img.blob) === fp)) {
        return prev;
      }
      return [
        ...prev,
        {
          id: generateId(),
          category: prev.length === 0 ? 'carton_front' : 'other',
          caption: '',
          blob,
          mimeType: blob.type || 'image/jpeg',
          isPrimary: prev.length === 0,
          createdAt: new Date().toISOString(),
        },
      ];
    });
  };

  const handleCameraEnhancedCaptured = (payload: CameraCaptureEnhancedPayload) => {
    commitPendingUndoCheckpoint();
    hasCustomImagesRef.current = true;
    const modeCaptionMap: Record<CameraCaptureEnhancedPayload['mode'], string> = {
      box3d: 'صورة كرتون 3D معزولة الخلفية',
      cutout: 'كرتون مفرّغ الخلفية (PNG)',
      enhanced: 'صورة استوديو مسطّحة محسّنة',
      original: '',
    };
    const now = new Date().toISOString();
    setImages((prev) => {
      const next = [...prev];
      const origId = payload.originalBlob ? generateId() : undefined;

      if (payload.originalBlob && origId) {
        next.push({
          id: origId,
          category: next.length === 0 ? 'carton_front' : 'other',
          caption: 'الصورة الأصلية من الكاميرا',
          blob: payload.originalBlob,
          mimeType: payload.originalBlob.type || 'image/jpeg',
          isPrimary: next.length === 0 && payload.mode === 'original',
          createdAt: now,
        });
      }

      const mainIsEnhanced = payload.mode !== 'original';
      const makePrimary = prev.length === 0 || mainIsEnhanced;
      const normalizedPrev = makePrimary ? next.map((p) => ({ ...p, isPrimary: false })) : next;

      normalizedPrev.push({
        id: generateId(),
        category: mainIsEnhanced ? 'enhanced' : normalizedPrev.length === 0 ? 'carton_front' : 'other',
        caption: modeCaptionMap[payload.mode],
        blob: payload.blob,
        mimeType: payload.blob.type || 'image/jpeg',
        isPrimary: makePrimary,
        ...(origId ? { enhancedFromImageId: origId } : {}),
        ...(mainIsEnhanced ? { studioPreset: `capture:${payload.mode}` } : {}),
        createdAt: now,
      });

      return normalizedPrev;
    });
  };

  const handleQuickIsolateFormImage = async (targetImg: DraftImage) => {
    if (isolatingFormImageId) return;
    setIsolatingFormImageId(targetImg.id);
    setError('');
    try {
      const res = await autoIsolateCartonImage(targetImg.blob, {
        mode: 'box3d',
        backdrop: 'white',
        useAiBounds: true,
      });
      revokeStudioResultUrls(res.result);
      const now = new Date().toISOString();
      const newId = generateId();
      hasCustomImagesRef.current = true;
      setImages((prev) => {
        const cleared = prev.map((p) => ({ ...p, isPrimary: false }));
        return [
          ...cleared,
          {
            id: newId,
            category: 'enhanced',
            caption: `صورة كرتون 3D معزولة الخلفية${brandName ? ` - ${brandName}` : ''}`,
            blob: res.blob,
            mimeType: res.mimeType,
            isPrimary: true,
            enhancedFromImageId: targetImg.id,
            studioPreset: res.presetSummary,
            createdAt: now,
          },
        ];
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'تعذر عزل خلفية الكرتون وتوليد 3D لهذه الصورة.'
      );
    } finally {
      setIsolatingFormImageId(null);
    }
  };

  const handleStudioSaved = (payload: StudioSavePayload) => {
    commitPendingUndoCheckpoint();
    hasCustomImagesRef.current = true;
    const newId = generateId();
    const now = new Date().toISOString();
    setImages((prev) => {
      const makePrimary = payload.setAsPrimary || prev.length === 0;
      const base = makePrimary ? prev.map((p) => ({ ...p, isPrimary: false })) : prev;
      return [
        ...base,
        {
          id: newId,
          category: 'enhanced',
          caption: payload.caption,
          blob: payload.blob,
          mimeType: payload.mimeType,
          isPrimary: makePrimary,
          enhancedFromImageId: payload.enhancedFromImageId,
          studioPreset: payload.studioPreset,
          createdAt: now,
        },
      ];
    });
  };

  const setPrimaryImage = (id: string) => {
    commitPendingUndoCheckpoint();
    hasCustomImagesRef.current = true;
    setImages((prev) => prev.map((img) => ({ ...img, isPrimary: img.id === id })));
  };

  const moveImage = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= images.length) return;
    commitPendingUndoCheckpoint();
    hasCustomImagesRef.current = true;
    setImages((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const removeImage = (id: string) => {
    const targetImg = images.find((img) => img.id === id);
    const label = targetImg?.caption?.trim() || 'صورة الدواء';
    void requestDelete({
      itemName: label,
      itemType: 'صورة داخل ملف الدواء',
      impactNote: 'تُحذف من المسودة الحالية (ويمكن التراجع من زر التراجع في النموذج قبل الحفظ).',
      recoverable: true,
      onConfirm: () => {
        commitPendingUndoCheckpoint();
        hasCustomImagesRef.current = true;
        setImages((prev) => {
          const filtered = prev.filter((img) => img.id !== id);
          if (filtered.length > 0 && !filtered.some((img) => img.isPrimary)) {
            filtered[0] = { ...filtered[0], isPrimary: true };
          }
          return filtered;
        });
      },
    });
  };

  const handleImportFromExistingDrug = (
    source: DrugFull,
    options: DrugImportSelectionOptions
  ) => {
    commitPendingUndoCheckpoint();
    const { mergePolicy } = options;
    const shouldCopy = (currentVal: string, nextVal?: string) =>
      Boolean((nextVal || '').trim()) && (mergePolicy === 'overwrite' || !currentVal.trim());

    if (options.includeScientificIdentity) {
      if (shouldCopy(genericName, source.genericName)) {
        setGenericName(capitalizeFirstLetter(source.genericName));
      }
      if (source.categoryId && (mergePolicy === 'overwrite' || !categoryId)) {
        setCategoryId(source.categoryId);
      }
      if (shouldCopy(fullComposition, source.fullComposition)) {
        setFullComposition(source.fullComposition || '');
      }
      if (shouldCopy(excipients, source.excipients)) {
        setExcipients(source.excipients || '');
      }
      const hasManualIng = ingredients.some((i) => i.name.trim());
      if (source.ingredients.length > 0 && (mergePolicy === 'overwrite' || !hasManualIng)) {
        setIngredients(
          source.ingredients.map((i) => ({
            id: generateId(),
            name: capitalizeFirstLetter(i.name),
            strength: i.strength,
            unit: i.unit || '',
            percentage: i.percentage || '',
          }))
        );
      }
    }

    if (options.includeDosageDetails) {
      if (shouldCopy(dosageForm, source.dosageForm)) setDosageForm(source.dosageForm);
      if (shouldCopy(administration, source.administration)) setAdministration(source.administration);
      if (shouldCopy(dosage, source.dosage)) setDosage(source.dosage);
      if (shouldCopy(adultDose, source.adultDose)) setAdultDose(source.adultDose || '');
      if (shouldCopy(pediatricDose, source.pediatricDose)) {
        setPediatricDose(source.pediatricDose || '');
      }
      if (shouldCopy(weightBasedDose, source.weightBasedDose)) {
        setWeightBasedDose(source.weightBasedDose || '');
      }
      if (shouldCopy(geriatricDose, source.geriatricDose)) {
        setGeriatricDose(source.geriatricDose || '');
      }
      if (shouldCopy(renalDose, source.renalDose)) setRenalDose(source.renalDose || '');
      if (shouldCopy(hepaticDose, source.hepaticDose)) setHepaticDose(source.hepaticDose || '');
      if (shouldCopy(dosingFrequency, source.dosingFrequency)) {
        setDosingFrequency(source.dosingFrequency || '');
      }
      if (shouldCopy(treatmentDuration, source.treatmentDuration)) {
        setTreatmentDuration(source.treatmentDuration || '');
      }
      if (shouldCopy(maxDose, source.maxDose)) setMaxDose(source.maxDose || '');
      if (shouldCopy(administrationInstructions, source.administrationInstructions)) {
        setAdministrationInstructions(source.administrationInstructions || '');
      }
      if (shouldCopy(overdoseManagement, source.overdoseManagement)) {
        setOverdoseManagement(source.overdoseManagement || '');
      }
      if (
        source.adultDose ||
        source.pediatricDose ||
        source.renalDose ||
        source.hepaticDose ||
        source.maxDose ||
        source.dosingFrequency
      ) {
        setShowExtendedDosage(true);
      }
    }

    if (options.includeClinicalAndInteractions) {
      if (shouldCopy(mechanismOfAction, source.mechanismOfAction)) {
        setMechanismOfAction(source.mechanismOfAction);
      }
      if (shouldCopy(indications, source.indications)) setIndications(source.indications);
      if (shouldCopy(contraindications, source.contraindications)) {
        setContraindications(source.contraindications);
      }
      if (shouldCopy(sideEffects, source.sideEffects)) setSideEffects(source.sideEffects);
      if (shouldCopy(pharmacodynamics, source.pharmacodynamics)) {
        setPharmacodynamics(source.pharmacodynamics || '');
      }
      if (shouldCopy(pharmacokinetics, source.pharmacokinetics)) {
        setPharmacokinetics(source.pharmacokinetics || '');
      }
      if (shouldCopy(warningsAndPrecautions, source.warningsAndPrecautions)) {
        setWarningsAndPrecautions(source.warningsAndPrecautions || '');
      }
      if (shouldCopy(adverseReactions, source.adverseReactions)) {
        setAdverseReactions(source.adverseReactions || '');
      }
      if (shouldCopy(pregnancy, source.pregnancy)) setPregnancy(source.pregnancy || '');
      if (shouldCopy(lactation, source.lactation)) setLactation(source.lactation || '');
      if (shouldCopy(pediatricUse, source.pediatricUse)) {
        setPediatricUse(source.pediatricUse || '');
      }
      if (shouldCopy(geriatricUse, source.geriatricUse)) {
        setGeriatricUse(source.geriatricUse || '');
      }
      if (shouldCopy(renalImpairment, source.renalImpairment)) {
        setRenalImpairment(source.renalImpairment || '');
      }
      if (shouldCopy(hepaticImpairment, source.hepaticImpairment)) {
        setHepaticImpairment(source.hepaticImpairment || '');
      }
      if (shouldCopy(overdose, source.overdose)) setOverdose(source.overdose || '');
      if (shouldCopy(monitoringParameters, source.monitoringParameters)) {
        setMonitoringParameters(source.monitoringParameters || '');
      }
      if (
        source.interactions.length > 0 &&
        (mergePolicy === 'overwrite' || interactions.length === 0)
      ) {
        setInteractions(
          source.interactions.map((i) => ({
            id: generateId(),
            interactingSubstance: i.interactingSubstance,
            severity: i.severity,
            description: i.description,
            mechanism: i.mechanism || '',
            effect: i.effect || '',
            recommendation: i.recommendation || '',
            sourceName: i.sourceName || '',
            sourceUrl: i.sourceUrl || '',
          }))
        );
      }
      if (
        source.warningsAndPrecautions ||
        source.pharmacokinetics ||
        source.pharmacodynamics ||
        source.pregnancy ||
        source.lactation
      ) {
        setShowExtendedClinical(true);
      }
    }

    if (options.includeStrengthAndPack) {
      if (shouldCopy(strength, source.strength)) setStrength(source.strength);
      if (shouldCopy(packSize, source.packSize)) setPackSize(source.packSize || '');
    }

    if (options.includeCommercialInfo) {
      if (shouldCopy(manufacturer, source.manufacturer)) setManufacturer(source.manufacturer);
      if (shouldCopy(marketingCompany, source.marketingCompany)) {
        setMarketingCompany(source.marketingCompany || '');
      }
      if (shouldCopy(packagingCompany, source.packagingCompany)) {
        setPackagingCompany(source.packagingCompany || '');
      }
      if (shouldCopy(countryOfOrigin, source.countryOfOrigin)) {
        setCountryOfOrigin(source.countryOfOrigin);
      }
      if (shouldCopy(price, source.price)) setPrice(source.price);
      if (shouldCopy(currency, source.currency)) setCurrency(source.currency);
    }

    if (options.includeBrandAndNotes) {
      if (shouldCopy(brandName, source.brandName)) {
        setBrandName(capitalizeFirstLetter(source.brandName));
      }
      if (shouldCopy(pharmacistNotes, source.pharmacistNotes)) {
        setPharmacistNotes(source.pharmacistNotes);
      }
    }

    setImportSuccessNotice(
      `تم جلب البيانات من «${source.brandName || source.genericName}» بنجاح — يمكنك تعديل التركيز أو الشركة أو التراجع من السهم بالأعلى.`
    );
  };

  const resolveCurrentIntakeSource = (): DrugIntakeSource => {
    if (!smartDraft) return 'manual_form';
    const rec = smartDraft.draft.recognitionMode;
    if (rec === 'barcode') return 'smart_ai_barcode';
    if (rec === 'pdf_document') return 'smart_ai_document';
    if (rec === 'paste_content') return 'smart_ai_paste';
    if (rec === 'generic_search') return 'smart_ai_generic';
    return 'smart_ai_image';
  };

  const executeSaveDrug = async (
    allowOverrideFlag: boolean,
    activeVerification?: PreSaveVerificationResponse | null
  ) => {
    const intakeSource = resolveCurrentIntakeSource();
    setError('');
    setSaving(true);
    let activeLockToken = activeVerification?.lockToken || null;
    try {
      const existingPrimaryRow =
        editingDrug?.barcodes?.find((b) => b.isPrimary) ||
        editingDrug?.barcodes?.find((b) => b.code === editingDrug.barcode) ||
        editingDrug?.barcodes?.[0];
      const mergedBarcodesPayload = [
        ...(barcode.trim()
          ? [
              {
                id: existingPrimaryRow?.id,
                code: barcode.trim(),
                description: existingPrimaryRow?.description || 'الباركود الأساسي',
                status: existingPrimaryRow?.status || ('current' as DrugBarcodeStatus),
                isPrimary: true,
                ...(barcodeExceptionReason.trim()
                  ? { exceptionReason: barcodeExceptionReason.trim() }
                  : existingPrimaryRow?.exceptionReason
                    ? { exceptionReason: existingPrimaryRow.exceptionReason }
                    : {}),
                createdAt: existingPrimaryRow?.createdAt,
              },
            ]
          : []),
        ...barcodesDraft
          .filter((b) => b.code.trim() && b.code.trim() !== barcode.trim())
          .map((b) => ({
            id: b.id,
            code: b.code.trim(),
            symbology: b.symbology,
            description: b.description.trim() || 'باركود إضافي',
            status: b.status,
            isPrimary: !barcode.trim() && b.isPrimary,
            ...(b.exceptionReason?.trim()
              ? { exceptionReason: b.exceptionReason.trim() }
              : barcodeExceptionReason.trim()
                ? { exceptionReason: barcodeExceptionReason.trim() }
                : {}),
            createdAt: b.createdAt,
          })),
      ];

      // Acquire server concurrency lock if not already held from precheck
      if (!activeLockToken) {
        const lockOnly = await verifyDrugIntakeBeforeSave({
          candidate: {
            id: editingDrug?.id,
            barcode,
            barcodes: barcodesDraft.map((b) => ({ code: b.code })),
            brandName,
            genericName,
            strength,
            dosageForm,
            administration,
            manufacturer,
            fullComposition,
            ingredients,
          },
          existingDrugs: allDrugs,
          excludeDrugId: editingDrug?.id,
          barcodeExceptionReason: isSuperAdmin ? barcodeExceptionReason.trim() : undefined,
          source: intakeSource,
          allowOverride: allowOverrideFlag,
          includeImageCheck: !editingDrug && images.length > 0,
          candidateImages: !editingDrug
            ? images.slice(0, 3).map((img) => ({ mimeType: img.mimeType, blob: img.blob }))
            : undefined,
        });
        activeLockToken = lockOnly.lockToken;
        if (
          !editingDrug &&
          (lockOnly.evaluation.status === 'confirmed_duplicate' || lockOnly.evaluation.isHardBlocked)
        ) {
          await releaseServerIntakeLockClient(activeLockToken, false);
          activeLockToken = null;
          setConflictPreviewEvaluation(null);
          setConflictVerification(lockOnly);
          setConflictModalOpen(true);
          const matchedDrug = lockOnly.evaluation.matchedDrug || lockOnly.evaluation.barcodeConflictDrug;
          if (matchedDrug && isDifferentCategory(categoryId, matchedDrug.categoryId)) {
            setError('');
          } else {
            setError(lockOnly.evaluation.reasonAr);
          }
          window.scrollTo({ top: 0, behavior: 'smooth' });
          return;
        }
        if (!editingDrug && lockOnly.evaluation.status === 'needs_review' && !allowOverrideFlag) {
          setConflictPreviewEvaluation(null);
          setConflictVerification(lockOnly);
          setConflictModalOpen(true);
          return;
        }
      }

      const savedId = await saveDrug({
        id: editingDrug?.id,
        categoryId,
        genericName,
        brandName,
        fullComposition,
        excipients,
        packSize,
        mechanismOfAction,
        pharmacodynamics,
        pharmacokinetics,
        indications,
        contraindications,
        warningsAndPrecautions,
        sideEffects,
        adverseReactions,
        dosageForm,
        strength,
        dosage,
        adultDose,
        pediatricDose,
        weightBasedDose,
        geriatricDose,
        renalDose,
        hepaticDose,
        dosingFrequency,
        treatmentDuration,
        maxDose,
        administration,
        administrationInstructions,
        overdoseManagement,
        pregnancy,
        lactation,
        pediatricUse,
        geriatricUse,
        renalImpairment,
        hepaticImpairment,
        overdose,
        monitoringParameters,
        manufacturer,
        marketingCompany,
        packagingCompany,
        countryOfOrigin,
        registrationNumber,
        price,
        currency,
        pharmacistNotes,
        barcode,
        barcodes: mergedBarcodesPayload,
        barcodeExceptionReason:
          isSuperAdmin && barcodeExceptionReason.trim()
            ? barcodeExceptionReason.trim()
            : undefined,
        ingredients,
        interactions: interactions.map((int) => ({
          ...int,
          description:
            int.description ||
            [int.mechanism, int.effect, int.recommendation].filter(Boolean).join(' — '),
        })),
        images: images.map((img, idx) => ({
          id: img.id,
          category: img.category,
          caption: img.caption,
          blob: img.blob,
          mimeType: img.mimeType,
          isPrimary: img.isPrimary,
          order: idx,
          ...(img.enhancedFromImageId ? { enhancedFromImageId: img.enhancedFromImageId } : {}),
          ...(img.studioPreset ? { studioPreset: img.studioPreset } : {}),
          createdAt: img.createdAt,
        })),
        linkedAlternativeIds: Array.from(linkedAltMap.entries()).map(([drugId, matchType]) => ({
          drugId,
          matchType,
        })),
        intakeSource,
        allowDuplicateOverride: allowOverrideFlag,
        skipIdentityConflictOnEdit: Boolean(editingDrug?.id),
      });

      await releaseServerIntakeLockClient(activeLockToken, true, savedId);
      activeLockToken = null;

      if (smartDraft && saveRefsOnSave && smartDraft.draft.externalSources.length > 0) {
        for (const src of smartDraft.draft.externalSources) {
          await saveMedicalReference({
            drugId: savedId,
            sourceName: src.sourceName,
            sourceType: src.sourceType,
            publicationTitle: src.publicationTitle || src.sourceName,
            url: src.url,
            authorOrPublisher: src.sourceName,
            publishedDate: src.publishedDate || '',
            lastReviewedDate: '',
            supportedSection: src.supportedSections.join('، ') || 'الإدخال الذكي',
            pharmacistNotes: 'تم استرجاعه أثناء الإدخال الذكي بالذكاء الاصطناعي — بانتظار المراجعة.',
            verifiedByPharmacist: false,
          });
        }
      }
      if (pendingCompletionRefs.length > 0) {
        for (const src of pendingCompletionRefs) {
          if (!src.url) continue;
          await saveMedicalReference({
            drugId: savedId,
            sourceName: src.sourceName,
            sourceType: src.sourceType || 'Other',
            publicationTitle: src.publicationTitle || src.sourceName,
            url: src.url,
            authorOrPublisher: src.sourceName,
            publishedDate: src.publishedDate || '',
            lastReviewedDate: new Date().toISOString().slice(0, 10),
            supportedSection: src.supportedSections?.join('، ') || 'استكمال الحقول الناقصة بالذكاء الاصطناعي',
            pharmacistNotes: 'مرجع مضاف بعد اعتماد استكمال الحقول الناقصة.',
            verifiedByPharmacist: true,
          });
        }
      }
      if (sfdaPriceMeta) {
        await saveDrugSfdaMeta(savedId, sfdaPriceMeta);
      }
      if (englishSectionsToSave && Object.keys(englishSectionsToSave).length > 0) {
        await saveDrugEnglishSections(savedId, englishSectionsToSave);
      }
      const pendingTransList = Object.values(pendingDraftTranslations);
      if (pendingTransList.length > 0) {
        for (const tr of pendingTransList) {
          await saveDrugFieldTranslation({
            drugId: savedId,
            ...tr,
          });
        }
      }
      clearDrugFormDraft();
      void clearDraftImages('form');
      onClearSmartDraft?.();
      onSaved(savedId);
    } catch (err) {
      await releaseServerIntakeLockClient(activeLockToken, false);
      if (err instanceof DrugConflictError) {
        setConflictPreviewEvaluation(err.evaluation);
        setConflictVerification(null);
        setConflictModalOpen(true);
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'تعذر حفظ بيانات الدواء');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  };

  const handleCloneMatchedToCategory = async (
    sourceDrugId: string,
    targetCatId: string | null
  ) => {
    if (cloningCopy) return;
    setCloningCopy(true);
    setError('');
    const activeVer = conflictVerification;
    try {
      if (targetCatId) {
        await linkDrugToCategories(sourceDrugId, [targetCatId]);
      }
      if (activeVer) {
        void releaseServerIntakeLockClient(activeVer.lockToken, true, sourceDrugId);
      }
      setConflictModalOpen(false);
      setConflictVerification(null);
      setConflictPreviewEvaluation(null);
      clearDrugFormDraft();
      void clearDraftImages('form');
      onClearSmartDraft?.();
      await onDataChanged?.();
      onSaved(sourceDrugId);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'تعذر ربط الدواء بالتصنيف الجديد.'
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setCloningCopy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!brandName.trim() && !genericName.trim()) {
      setError('يرجى إدخال الاسم التجاري أو الاسم العلمي للدواء على الأقل.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (duplicateBarcodeDrug && !(isSuperAdmin && barcodeExceptionReason.trim())) {
      if (isCrossCategoryBarcodeMatch) {
        setError('');
        setConflictVerification(null);
        setConflictPreviewEvaluation(
          duplicateDrugMatch?.evaluation || {
            status: 'confirmed_duplicate',
            relation: 'barcode_conflict',
            relationLabelAr: 'باركود متطابق في تصنيف آخر',
            matchScore: 100,
            isHardBlocked: true,
            canProceedWithConfirmation: false,
            headlineAr: `الدواء موجود بالفعل في تصنيف آخر`,
            reasonAr: `رقم الباركود مسجل لنفس الدواء في تصنيف آخر. يمكنك نسخ ملف الدواء كاملاً ومستقلاً إلى التصنيف الجديد.`,
            matchedDrug: duplicateBarcodeDrug,
            barcodeConflictDrug: duplicateBarcodeDrug,
            relatedDistinctDrugs: [],
            reviewCandidates: [],
            similaritiesAr: ['تطابق رقم الباركود المسجل'],
            differencesAr: ['التصنيف الدوائي المستهدف مختلف'],
            comparisonRows: [],
          }
        );
        setConflictModalOpen(true);
        return;
      }
      const existingName = duplicateBarcodeDrug.brandName || duplicateBarcodeDrug.genericName;
      setError(`رقم الباركود مسجل مسبقاً للدواء "${existingName}" ولا يمكن تكراره.`);
      if (duplicateDrugMatch?.evaluation) {
        setConflictPreviewEvaluation(duplicateDrugMatch.evaluation);
        setConflictVerification(null);
        setConflictModalOpen(true);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    await executeSaveDrug(allowDuplicateSaveOverride);
  };

  const lightboxImages: DrugImage[] = images.map((img, idx) => ({
    ...img,
    drugId: editingDrug?.id || 'draft',
    order: idx,
  }));

  return (
    <form onSubmit={handleSubmit} className="space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            {editingDrug
              ? `تعديل بيانات الدواء: ${editingDrug.brandName || editingDrug.genericName}`
              : 'إضافة دواء جديد إلى الموسوعة'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            جميع الحقول قابلة للتحرير ويمكن ترك الحقول غير الضرورية فارغة.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setConflictLogOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs sm:text-sm font-semibold"
          >
            <History className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <span>سجل التعارضات</span>
          </button>
          {onOpenSmartEntry && (
            <button
              type="button"
              onClick={() => onOpenSmartEntry(hasManualInput)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-indigo-300 dark:border-indigo-700 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100/80 dark:hover:bg-indigo-900/50 text-xs sm:text-sm font-semibold"
            >
              <Sparkles className="w-4 h-4" />
              <span>الإدخال الذكي بالذكاء الاصطناعي</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              clearDrugFormDraft();
              void clearDraftImages('form');
              onCancel();
            }}
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            إلغاء
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-2 px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>
              {saving
                ? 'جاري الحفظ...'
                : smartDraft
                  ? 'مراجعة وحفظ الدواء'
                  : 'حفظ الدواء'}
            </span>
          </button>
        </div>
      </div>

      {/* Automatic Duplicate Drug Notification Banner */}
      {duplicateDrugMatch && (
        <div
          role={isCrossCategoryDuplicateMatch ? 'note' : 'alert'}
          className={`p-4 rounded-2xl border-2 space-y-2.5 shadow-sm ${
            isCrossCategoryDuplicateMatch
              ? 'bg-sky-50 dark:bg-sky-950/35 border-sky-300 dark:border-sky-700 text-sky-950 dark:text-sky-100'
              : duplicateDrugMatch.tier === 'needs_review'
                ? 'bg-amber-50 dark:bg-amber-950/35 border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-100'
                : 'bg-rose-50 dark:bg-rose-950/35 border-rose-300 dark:border-rose-700 text-rose-950 dark:text-rose-100'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {isCrossCategoryDuplicateMatch ? (
              <Info className="w-5 h-5 shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" />
            ) : (
              <ShieldAlert
                className={`w-5 h-5 shrink-0 mt-0.5 ${
                  duplicateDrugMatch.tier === 'needs_review'
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              />
            )}
            <div className="min-w-0 flex-1 space-y-1 text-xs">
              <div className="font-bold text-sm">
                {isCrossCategoryDuplicateMatch
                  ? 'هذا الدواء موجود مسبقاً في تصنيف آخر — يمكنك إنشاء نسخة مستقلة تماماً'
                  : duplicateDrugMatch.tier === 'confirmed_duplicate'
                    ? 'هذا الدواء موجود مسبقاً في قاعدة البيانات — الحفظ موقوف لمنع التكرار'
                    : 'تشابه يحتاج إلى مراجعة قبل الحفظ'}
              </div>
              {isCrossCategoryDuplicateMatch ? (
                <div className="space-y-1 leading-relaxed">
                  <p>
                    الدواء:{' '}
                    <strong>
                      {duplicateDrugMatch.drug.brandName || duplicateDrugMatch.drug.genericName}
                    </strong>
                    {duplicateDrugMatch.drug.strength ? ` — ${duplicateDrugMatch.drug.strength}` : ''}
                  </p>
                  <p className="text-sky-900 dark:text-sky-200">
                    التصنيف الحالي:{' '}
                    <strong>{buildCategoryPathLabel(duplicateDrugMatch.drug.categoryId, categories)}</strong>
                    {' · '}
                    التصنيف الجديد:{' '}
                    <strong>{buildCategoryPathLabel(categoryId, categories)}</strong>
                  </p>
                </div>
              ) : (
                <p className="leading-relaxed opacity-90">
                  {duplicateDrugMatch.reason} —{' '}
                  <strong>
                    {duplicateDrugMatch.drug.brandName || duplicateDrugMatch.drug.genericName}
                  </strong>
                  {[
                    duplicateDrugMatch.drug.genericName,
                    duplicateDrugMatch.drug.strength,
                    duplicateDrugMatch.drug.dosageForm,
                    duplicateDrugMatch.drug.manufacturer,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                    ? ` (${[
                        duplicateDrugMatch.drug.genericName,
                        duplicateDrugMatch.drug.strength,
                        duplicateDrugMatch.drug.dosageForm,
                        duplicateDrugMatch.drug.manufacturer,
                      ]
                        .filter(Boolean)
                        .join(' · ')})`
                    : ''}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isCrossCategoryDuplicateMatch && (
              <button
                type="button"
                disabled={cloningCopy}
                onClick={() => handleCloneMatchedToCategory(duplicateDrugMatch.drug.id, categoryId)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-xs font-bold"
              >
                {cloningCopy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{cloningCopy ? 'جاري النسخ...' : 'نسخ كامل للتصنيف الجديد'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenExistingDrug(duplicateDrugMatch.drug.id)}
              className={`px-3.5 py-1.5 rounded-lg text-white text-xs font-semibold ${
                isCrossCategoryDuplicateMatch
                  ? 'bg-sky-700/85 hover:bg-sky-800'
                  : duplicateDrugMatch.tier === 'needs_review'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-rose-600 hover:bg-rose-700'
              }`}
            >
              فتح الدواء الموجود
            </button>
            {duplicateDrugMatch.evaluation && (
              <button
                type="button"
                onClick={() => {
                  setConflictVerification(null);
                  setConflictPreviewEvaluation(duplicateDrugMatch.evaluation || null);
                  setConflictModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white/90 dark:bg-slate-900/80 text-slate-800 dark:text-slate-100 text-xs font-semibold hover:bg-white"
              >
                <GitCompare className="w-3.5 h-3.5" />
                <span>مقارنة تفصيلية</span>
              </button>
            )}
            {duplicateDrugMatch.tier === 'needs_review' && allowDuplicateSaveOverride && (
              <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                ✓ تم تأكيد الفروق والحفظ كصنف مستقل
              </span>
            )}
          </div>
        </div>
      )}

      {/* AI Smart Entry Pre-Save Review Banner */}
      {smartDraft && (
        <section className="rounded-2xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/60 dark:bg-indigo-950/25 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  وضع المراجعة الصيدلانية للإدخال الذكي
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-700 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                  درجة الثقة:{' '}
                  {smartDraft.draft.confidence === 'high'
                    ? 'عالية'
                    : smartDraft.draft.confidence === 'medium'
                      ? 'متوسطة'
                      : 'منخفضة'}{' '}
                  ({smartDraft.draft.confidenceScore}%)
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                لم يتم حفظ أي بيانات بعد. راجع الحقول المعبأة وعدّل أو احذف أي معلومة قبل الضغط على «مراجعة وحفظ الدواء».
              </p>
            </div>

            <div className="flex items-center gap-2">
              {onOpenSmartEntry && (
                <button
                  type="button"
                  onClick={() => onOpenSmartEntry(hasManualInput)}
                  className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-700 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50"
                >
                  إعادة المسح / التحليل
                </button>
              )}
              {onClearSmartDraft && (
                <button
                  type="button"
                  onClick={() => {
                    onClearSmartDraft();
                    setFieldProvenance({});
                    setReviewFields([]);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-900"
                >
                  إخفاء العلامات
                </button>
              )}
            </div>
          </div>

          {reviewFields.length > 0 && (
            <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
              <span>
                <strong>حقول تحتاج مراجعة الصيدلي:</strong>{' '}
                {reviewFields.map((f) => DRUG_FIELD_ARABIC_LABELS[f] || f).join(' · ')}
              </span>
            </div>
          )}

          {smartDraft.draft.externalSources.length > 0 && (
            <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-700 dark:text-slate-300">المصادر الخارجية:</span>
                {smartDraft.draft.externalSources.map((src, i) => (
                  <a
                    key={`${src.url}-${i}`}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] text-indigo-700 dark:text-indigo-300 hover:underline"
                  >
                    <span>{src.sourceName}</span>
                    {src.publishedDate && (
                      <span className="font-mono text-slate-400">({src.publishedDate})</span>
                    )}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                ))}
              </div>
              <label className="flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={saveRefsOnSave}
                  onChange={(e) => setSaveRefsOnSave(e.target.checked)}
                  className="accent-indigo-600"
                />
                <span>حفظ المصادر في قسم المراجع الطبية (بانتظار الاعتماد)</span>
              </label>
            </div>
          )}
        </section>
      )}

      {/* Live 8-Domain Completeness Meter */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <div className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <span>مؤشر اكتمال الملف الدوائي (8 محاور)</span>
              <span className="px-2 py-0.5 rounded-lg bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-xs font-mono text-sky-700 dark:text-sky-300">
                {completeness.overallPercent}%
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              مكتمل {completeness.totalFilled} من {completeness.totalFields} حقل — الحقول الناقصة تبقى للمراجعة دون منع الحفظ.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {completeness.allMissingFields.some((k) => k !== 'images' && k !== 'barcode') &&
              Boolean(
                brandName.trim() ||
                  genericName.trim() ||
                  barcode.trim() ||
                  ingredients.some((i) => i.name.trim())
              ) && (
                <button
                  type="button"
                  onClick={() => setAiCompletionOpen(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/45 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-xs font-semibold"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>إكمال الناقص بالذكاء الاصطناعي</span>
                </button>
              )}
            {completeness.allMissingFields.length > 0 && (
              <button
                type="button"
                onClick={() => setShowCompletenessDetails((v) => !v)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <span>
                  {showCompletenessDetails
                    ? 'إخفاء الحقول الناقصة'
                    : `عرض الناقص (${completeness.allMissingFields.length})`}
                </span>
                {showCompletenessDetails ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>
        </div>

        <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
          <div
            className={`h-full transition-all ${
              completeness.overallPercent >= 75
                ? 'bg-emerald-600'
                : completeness.overallPercent >= 40
                  ? 'bg-sky-600'
                  : 'bg-amber-500'
            }`}
            style={{ width: `${completeness.overallPercent}%` }}
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
          {completeness.domains.map((dom) => (
            <div
              key={dom.id}
              className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-[11px] space-y-1"
            >
              <div className="text-slate-600 dark:text-slate-300 font-medium truncate">
                {dom.label}
              </div>
              <div
                className={`font-mono font-bold ${
                  dom.filled === dom.total
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : dom.filled > 0
                      ? 'text-sky-600 dark:text-sky-400'
                      : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {dom.filled}/{dom.total} ({dom.percent}%)
              </div>
            </div>
          ))}
        </div>

        {showCompletenessDetails && completeness.allMissingFields.length > 0 && (
          <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
            <div className="font-bold">الحقول الموسومة بـ «{MISSING_FIELD_LABEL}»:</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {completeness.domains
                .filter((d) => d.missingLabels.length > 0)
                .map((d) => (
                  <div key={d.id} className="text-[11px]">
                    <strong>{d.label}:</strong> {d.missingLabels.join(' · ')}
                  </div>
                ))}
            </div>
          </div>
        )}
      </section>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Section 1: Identity & Category */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
        <h2 className="text-base font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-3">
          1. الهوية الدوائية والتصنيف
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                الاسم التجاري (Brand Name)
                <FieldOriginTag field="brandName" provenance={fieldProvenance} reviewFields={reviewFieldSet} />
              </label>
              {renderFieldTranslator('brandName', 'الاسم التجاري', brandName, true)}
            </div>
            <input
              type="text"
              value={brandName}
              onChange={(e) => setBrandName(e.target.value)}
              placeholder="مثال: Nexium 40 mg"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                الاسم العلمي (Generic Name)
                <FieldOriginTag field="genericName" provenance={fieldProvenance} reviewFields={reviewFieldSet} />
              </label>
              {renderFieldTranslator('genericName', 'الاسم العلمي', genericName, true)}
            </div>
            <input
              type="text"
              dir="ltr"
              value={genericName}
              onChange={(e) => setGenericName(e.target.value)}
              placeholder="e.g. Esomeprazole"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
              التصنيف الدوائي الهرمي (5 مستويات متدرجة: الشامل ← الفرعي ← العميق ← الأدق ← التفصيلي)
              <FieldOriginTag
                field="categoryId"
                provenance={fieldProvenance}
                reviewFields={reviewFieldSet}
                showMissingBadge={showMissingFieldTags}
                isEmpty={!categoryId}
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
              {/* Level 1: Main Category */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-[11px] font-semibold text-sky-700 dark:text-sky-400">
                    1. التصنيف الرئيسي
                  </span>
                  <button
                    type="button"
                    onClick={() => openQuickCategory('main')}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors ${
                      quickCatMode === 'main'
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'border-sky-200 dark:border-sky-800 bg-sky-50/80 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100'
                    }`}
                    title="إضافة تصنيف رئيسي جديد"
                  >
                    <FolderPlus className="w-3 h-3" />
                    <span>جديد</span>
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <select
                    ref={mainCatSelectRef}
                    value={selectedMainId}
                    onChange={(e) => setCategoryId(e.target.value || null)}
                    className="w-full min-w-0 flex-1 px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                  >
                    <option value="">بدون تصنيف محدد</option>
                    {mainCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.nameAr ? `${cat.nameAr}${cat.nameEn ? ` (${cat.nameEn})` : ''}` : cat.nameEn}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => openQuickCategory('main')}
                    className="p-2.5 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/50 shrink-0"
                    title="كتابة وإضافة تصنيف رئيسي جديد"
                    aria-label="إضافة تصنيف رئيسي جديد"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Level 2: Subcategory */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-400">
                    2. التصنيف الفرعي
                  </span>
                  <button
                    type="button"
                    onClick={() => openQuickCategory('sub')}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors ${
                      quickCatMode === 'sub'
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'border-indigo-200 dark:border-indigo-800 bg-indigo-50/80 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100'
                    }`}
                    title="إضافة تصنيف فرعي جديد"
                  >
                    <FolderPlus className="w-3 h-3" />
                    <span>فرعي جديد</span>
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <select
                    ref={subCatSelectRef}
                    value={selectedSubId}
                    disabled={!selectedMainId || filteredSubCategories.length === 0}
                    onChange={(e) => setCategoryId(e.target.value || selectedMainId || null)}
                    className="w-full min-w-0 flex-1 px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50"
                  >
                    <option value="">
                      {!selectedMainId
                        ? 'اختر التصنيف الرئيسي أولاً'
                        : filteredSubCategories.length === 0
                          ? 'لا توجد تصنيفات فرعية لهذا القسم'
                          : 'بدون تصنيف فرعي (الاكتفاء بالرئيسي)'}
                    </option>
                    {filteredSubCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.nameAr ? `${cat.nameAr}${cat.nameEn ? ` (${cat.nameEn})` : ''}` : cat.nameEn}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => openQuickCategory('sub')}
                    className="p-2.5 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 shrink-0"
                    title="كتابة وإضافة تصنيف فرعي جديد"
                    aria-label="إضافة تصنيف فرعي جديد"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Level 3: Deep Category */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-[11px] font-semibold text-teal-700 dark:text-teal-400">
                    3. التصنيف العميق
                  </span>
                  <button
                    type="button"
                    disabled={!selectedSubId && subCategories.length === 0}
                    onClick={() => openQuickCategory('deep')}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors disabled:opacity-40 ${
                      quickCatMode === 'deep'
                        ? 'bg-teal-600 text-white border-teal-600'
                        : 'border-teal-200 dark:border-teal-800 bg-teal-50/80 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 hover:bg-teal-100'
                    }`}
                    title="إضافة تصنيف عميق جديد"
                  >
                    <FolderPlus className="w-3 h-3" />
                    <span>عميق جديد</span>
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <select
                    value={selectedDeepId}
                    disabled={!selectedSubId || filteredDeepCategories.length === 0}
                    onChange={(e) =>
                      setCategoryId(e.target.value || selectedSubId || selectedMainId || null)
                    }
                    className="w-full min-w-0 flex-1 px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:opacity-50"
                  >
                    <option value="">
                      {!selectedSubId
                        ? 'اختر التصنيف الفرعي أولاً'
                        : filteredDeepCategories.length === 0
                          ? 'لا توجد تصنيفات عميقة لهذا الفرع'
                          : 'بدون تصنيف عميق (الاكتفاء بالفرعي)'}
                    </option>
                    {filteredDeepCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.nameAr ? `${cat.nameAr}${cat.nameEn ? ` (${cat.nameEn})` : ''}` : cat.nameEn}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!selectedSubId && subCategories.length === 0}
                    onClick={() => openQuickCategory('deep')}
                    className="p-2.5 rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 shrink-0 disabled:opacity-40"
                    title="كتابة وإضافة تصنيف عميق جديد"
                    aria-label="إضافة تصنيف عميق جديد"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Level 4: Finest Category (Optional) */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-[11px] font-semibold text-violet-700 dark:text-violet-400">
                    4. التصنيف الأدق (اختياري)
                  </span>
                  <button
                    type="button"
                    disabled={!selectedDeepId && deepCategories.length === 0}
                    onClick={() => openQuickCategory('fine')}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors disabled:opacity-40 ${
                      quickCatMode === 'fine'
                        ? 'bg-violet-600 text-white border-violet-600'
                        : 'border-violet-200 dark:border-violet-800 bg-violet-50/80 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 hover:bg-violet-100'
                    }`}
                    title="إضافة تصنيف أدق جديد"
                  >
                    <FolderPlus className="w-3 h-3" />
                    <span>أدق جديد</span>
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <select
                    value={selectedFineId}
                    disabled={!selectedDeepId || filteredFineCategories.length === 0}
                    onChange={(e) =>
                      setCategoryId(
                        e.target.value || selectedDeepId || selectedSubId || selectedMainId || null
                      )
                    }
                    className="w-full min-w-0 flex-1 px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-violet-500 disabled:opacity-50"
                  >
                    <option value="">
                      {!selectedDeepId
                        ? 'اختر التصنيف العميق أولاً'
                        : filteredFineCategories.length === 0
                          ? 'لا توجد تصنيفات دقيقة لهذا العميق'
                          : 'بدون تصنيف أدق (الاكتفاء بالعميق)'}
                    </option>
                    {filteredFineCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.nameAr ? `${cat.nameAr}${cat.nameEn ? ` (${cat.nameEn})` : ''}` : cat.nameEn}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!selectedDeepId && deepCategories.length === 0}
                    onClick={() => openQuickCategory('fine')}
                    className="p-2.5 rounded-xl border border-violet-200 dark:border-violet-800 bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-900/50 shrink-0 disabled:opacity-40"
                    title="كتابة وإضافة تصنيف أدق جديد"
                    aria-label="إضافة تصنيف أدق جديد"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Level 5: Detailed Category (Optional & Supports Multi-Level Subtrees) */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                    5. التصنيف التفصيلي (اختياري)
                  </span>
                  <button
                    type="button"
                    disabled={!selectedFineId && fineCategories.length === 0}
                    onClick={() => openQuickCategory('detail')}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors disabled:opacity-40 ${
                      quickCatMode === 'detail'
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'border-amber-200 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 hover:bg-amber-100'
                    }`}
                    title="إضافة تصنيف تفصيلي جديد"
                  >
                    <FolderPlus className="w-3 h-3" />
                    <span>تفصيلي جديد</span>
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <select
                    value={selectedDetailId}
                    disabled={!selectedFineId || filteredDetailSubtree.length === 0}
                    onChange={(e) =>
                      setCategoryId(
                        e.target.value ||
                          selectedFineId ||
                          selectedDeepId ||
                          selectedSubId ||
                          selectedMainId ||
                          null
                      )
                    }
                    className="w-full min-w-0 flex-1 px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:opacity-50"
                  >
                    <option value="">
                      {!selectedFineId
                        ? 'اختر التصنيف الأدق أولاً'
                        : filteredDetailSubtree.length === 0
                          ? 'لا توجد تصنيفات تفصيلية لهذا القسم'
                          : 'بدون تصنيف تفصيلي (الاكتفاء بالأدق)'}
                    </option>
                    {filteredDetailSubtree.map((item) => (
                      <option key={item.category.id} value={item.category.id}>
                        {'— '.repeat(item.relativeDepth)}
                        {item.category.nameAr
                          ? `${item.category.nameAr}${item.category.nameEn ? ` (${item.category.nameEn})` : ''}`
                          : item.category.nameEn}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!selectedFineId && fineCategories.length === 0}
                    onClick={() => openQuickCategory('detail')}
                    className="p-2.5 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 shrink-0 disabled:opacity-40"
                    title="كتابة وإضافة تصنيف تفصيلي جديد"
                    aria-label="إضافة تصنيف تفصيلي جديد"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Inline Quick Category Creator (for Main / Sub / Deep / Fine / Detail without leaving the form) */}
            {quickCatMode && (
              <div className="mt-3 p-3.5 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/60 dark:bg-slate-950/70 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <FolderPlus className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    <span>
                      {quickCatMode === 'main'
                        ? 'إضافة تصنيف رئيسي جديد'
                        : quickCatMode === 'sub'
                          ? 'إضافة تصنيف فرعي جديد (مندرج تحت الرئيسي)'
                          : quickCatMode === 'deep'
                            ? 'إضافة تصنيف عميق جديد (مندرج تحت الفرعي)'
                            : quickCatMode === 'fine'
                              ? 'إضافة تصنيف أدق جديد (مندرج تحت العميق)'
                              : 'إضافة تصنيف تفصيلي جديد (مندرج تحت الأدق)'}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickCatMode(null);
                      setQuickCatError('');
                    }}
                    className="text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    إغلاق
                  </button>
                </div>

                {quickCatMode === 'sub' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      التصنيف الرئيسي الأب:
                    </label>
                    <select
                      value={quickCatParentId}
                      onChange={(e) => setQuickCatParentId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    >
                      <option value="">اختر التصنيف الرئيسي المحفوظ...</option>
                      {mainCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nameEn && c.nameAr ? `${c.nameEn} — ${c.nameAr}` : c.nameEn || c.nameAr}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {quickCatMode === 'deep' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      التصنيف الفرعي الأب:
                    </label>
                    <select
                      value={quickCatParentId}
                      onChange={(e) => setQuickCatParentId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    >
                      <option value="">اختر التصنيف الفرعي المحفوظ...</option>
                      {(selectedMainId ? filteredSubCategories : subCategories).map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nameEn && c.nameAr ? `${c.nameEn} — ${c.nameAr}` : c.nameEn || c.nameAr}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {quickCatMode === 'fine' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      التصنيف العميق الأب:
                    </label>
                    <select
                      value={quickCatParentId}
                      onChange={(e) => setQuickCatParentId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    >
                      <option value="">اختر التصنيف العميق المحفوظ...</option>
                      {(selectedSubId ? filteredDeepCategories : deepCategories).map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nameEn && c.nameAr ? `${c.nameEn} — ${c.nameAr}` : c.nameEn || c.nameAr}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {quickCatMode === 'detail' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      التصنيف الأدق أو التفصيلي الأب:
                    </label>
                    <select
                      value={quickCatParentId}
                      onChange={(e) => setQuickCatParentId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    >
                      <option value="">اختر التصنيف الأدق المحفوظ...</option>
                      {(selectedDeepId ? filteredFineCategories : fineCategories).map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nameEn && c.nameAr ? `${c.nameEn} — ${c.nameAr}` : c.nameEn || c.nameAr}
                        </option>
                      ))}
                      {(selectedFineId ? filteredDetailSubtree.map((i) => i.category) : detailCategories).map((c) => (
                        <option key={c.id} value={c.id}>
                          ↳ تفصيلي: {c.nameEn && c.nameAr ? `${c.nameEn} — ${c.nameAr}` : c.nameEn || c.nameAr}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                      اسم التصنيف بالإنجليزية (English Classification Name)
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={quickCatNameEn}
                      onChange={(e) => setQuickCatNameEn(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleSaveQuickCategory();
                        }
                      }}
                      placeholder={
                        quickCatMode === 'main'
                          ? 'English Main Category Name...'
                          : quickCatMode === 'sub'
                            ? 'English Subcategory Name...'
                            : quickCatMode === 'deep'
                              ? 'English Deep Category Name...'
                              : quickCatMode === 'fine'
                                ? 'English Finest Category Name...'
                                : 'English Detailed Category Name...'
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-left placeholder:text-left"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                      اسم التصنيف بالعربية (Arabic Classification Name)
                    </label>
                    <input
                      type="text"
                      dir="rtl"
                      value={quickCatNameAr}
                      onChange={(e) => setQuickCatNameAr(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleSaveQuickCategory();
                        }
                      }}
                      placeholder={
                        quickCatMode === 'main'
                          ? 'اكتب اسم التصنيف الرئيسي بالعربية...'
                          : quickCatMode === 'sub'
                            ? 'اكتب اسم التصنيف الفرعي بالعربية...'
                            : quickCatMode === 'deep'
                              ? 'اكتب اسم التصنيف العميق بالعربية...'
                              : quickCatMode === 'fine'
                                ? 'اكتب اسم التصنيف الأدق بالعربية...'
                                : 'اكتب اسم التصنيف التفصيلي بالعربية...'
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    />
                  </div>
                </div>

                {quickCatError && (
                  <div className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                    {quickCatError}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setQuickCatMode(null);
                      setQuickCatError('');
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    disabled={creatingCategory}
                    onClick={() => void handleSaveQuickCategory()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{creatingCategory ? 'جاري الحفظ...' : 'حفظ وربط بالدواء'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Visual Identity Hierarchy Row + Quick Icons for Choose/Add Main & Sub */}
            <div className="mt-2.5 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
              <div className="min-w-0 w-full flex-1">
                {categoryId ? (
                  <CategoryHierarchyBadges categoryId={categoryId} categories={categories} compact />
                ) : (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    اختر من التصنيفات المحفوظة أو أضف تصنيفاً رئيسياً / فرعياً بالأيقونات المجاورة
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => mainCatSelectRef.current?.focus()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title="اختيار من القائمة المحفوظة"
                >
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                  <span>من المحفوظات</span>
                </button>
                <button
                  type="button"
                  onClick={() => openQuickCategory('main')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/50 text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/60"
                  title="كتابة وإضافة تصنيف رئيسي جديد"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  <span>+ رئيسي</span>
                </button>
                <button
                  type="button"
                  onClick={() => openQuickCategory('sub')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-indigo-300 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/50 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60"
                  title="كتابة وإضافة تصنيف فرعي جديد"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  <span>+ فرعي</span>
                </button>
              </div>
            </div>

            {categoryActionMessage && !smartDraft?.draft.categorySuggestion && (
              <div className="mt-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 whitespace-normal break-words [overflow-wrap:anywhere]">
                {categoryActionMessage}
              </div>
            )}

            {smartDraft?.draft.categorySuggestion && (
              <div className="mt-2.5 p-3 rounded-xl border border-sky-200 dark:border-sky-900/60 bg-sky-50/50 dark:bg-sky-950/25 text-xs space-y-2">
                {smartDraft.draft.categorySuggestion.matchedCategoryId ? (
                  <div className="space-y-1">
                    <div
                      dir="auto"
                      className="font-bold text-sky-800 dark:text-sky-300 whitespace-normal break-words [overflow-wrap:anywhere] leading-snug"
                    >
                      مطابق للتصنيف الموجود: {smartDraft.draft.categorySuggestion.matchedCategoryPath}
                    </div>
                    {smartDraft.draft.categorySuggestion.reason && (
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 whitespace-normal break-words">
                        {smartDraft.draft.categorySuggestion.reason}
                      </div>
                    )}
                    {categoryId !== smartDraft.draft.categorySuggestion.matchedCategoryId && (
                      <button
                        type="button"
                        onClick={() =>
                          setCategoryId(smartDraft.draft.categorySuggestion!.matchedCategoryId)
                        }
                        className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-semibold"
                      >
                        تطبيق التصنيف المطابق
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="font-bold text-sky-800 dark:text-sky-300">
                      تصنيف هرمي مقترح (غير موجود بعد في الموسوعة):
                    </div>
                    <div
                      dir="auto"
                      className="font-semibold text-slate-900 dark:text-white whitespace-normal break-words [overflow-wrap:anywhere] leading-snug"
                    >
                      {[
                        smartDraft.draft.categorySuggestion.suggestedMainAr ||
                          smartDraft.draft.categorySuggestion.suggestedMainEn,
                        smartDraft.draft.categorySuggestion.suggestedSubAr ||
                          smartDraft.draft.categorySuggestion.suggestedSubEn,
                        smartDraft.draft.categorySuggestion.suggestedNestedAr ||
                          smartDraft.draft.categorySuggestion.suggestedNestedEn,
                      ]
                        .filter(Boolean)
                        .join(' ← ')}
                    </div>
                    {smartDraft.draft.categorySuggestion.reason && (
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 whitespace-normal break-words">
                        {smartDraft.draft.categorySuggestion.reason}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={creatingCategory}
                        onClick={() => void handleApproveSuggestedCategory()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-semibold disabled:opacity-50"
                      >
                        <FolderPlus className="w-3.5 h-3.5" />
                        <span>
                          {creatingCategory
                            ? 'جاري الإنشاء والربط...'
                            : 'موافقة: إنشاء وربط التصنيف المقترح'}
                        </span>
                      </button>
                      {categoryActionMessage && (
                        <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          {categoryActionMessage}
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="space-y-3">
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              الباركود الأساسي (Barcode)
              <FieldOriginTag field="barcode" provenance={fieldProvenance} reviewFields={reviewFieldSet} />
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                dir="ltr"
                data-no-autocap="true"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="رمز الباركود أو امسحه بالكاميرا..."
                className={`flex-1 px-3.5 py-2.5 rounded-xl border bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono text-sm focus:outline-none focus:ring-2 ${
                  duplicateBarcodeDrug
                    ? 'border-rose-400 dark:border-rose-700 focus:ring-rose-500'
                    : 'border-slate-300 dark:border-slate-700 focus:ring-sky-500'
                }`}
              />
              <button
                type="button"
                onClick={() => {
                  unlockScannerAudio();
                  setBarcodeScannerTarget('primary');
                  setBarcodeModalOpen(true);
                }}
                title="مسح الباركود بالكاميرا"
                className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-xs font-semibold text-sky-700 dark:text-sky-300 shrink-0"
              >
                <Camera className="w-4 h-4" />
                <span>مسح بالكاميرا</span>
              </button>
            </div>

            <RealBarcodeDisplay
              code={barcode}
              showActions
              showSymbologyBadge
              brandName={brandName || genericName || undefined}
              strength={strength}
              dosageForm={dosageForm}
              description="الباركود الأساسي"
              emptyText="لا يوجد باركود مسجل لهذا الدواء"
            />

            {duplicateBarcodeDrug && (
              <div
                className={`p-3 rounded-xl border text-xs space-y-2 ${
                  isCrossCategoryBarcodeMatch
                    ? 'bg-sky-50 dark:bg-sky-950/35 border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-100'
                    : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {isCrossCategoryBarcodeMatch ? (
                      <>
                        الباركود مسجل لنفس الدواء في تصنيف آخر (
                        <strong>{buildCategoryPathLabel(duplicateBarcodeDrug.categoryId, categories)}</strong>
                        ):{' '}
                        <strong>{duplicateBarcodeDrug.brandName || duplicateBarcodeDrug.genericName}</strong>
                      </>
                    ) : (
                      <>
                        الباركود مسجل مسبقاً للدواء:{' '}
                        <strong>{duplicateBarcodeDrug.brandName || duplicateBarcodeDrug.genericName}</strong>
                      </>
                    )}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {isCrossCategoryBarcodeMatch && (
                      <button
                        type="button"
                        disabled={cloningCopy}
                        onClick={() => handleCloneMatchedToCategory(duplicateBarcodeDrug.id, categoryId)}
                        className="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white font-semibold"
                      >
                        نسخ للتصنيف الجديد
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenExistingDrug(duplicateBarcodeDrug.id)}
                      className={`px-2.5 py-1 rounded text-white font-semibold ${
                        isCrossCategoryBarcodeMatch
                          ? 'bg-sky-700 hover:bg-sky-800'
                          : 'bg-rose-600 hover:bg-rose-700'
                      }`}
                    >
                      فتح الدواء
                    </button>
                  </div>
                </div>
                {isSuperAdmin && !isCrossCategoryBarcodeMatch && (
                  <div className="pt-1">
                    <label className="block text-[11px] font-semibold mb-1">
                      استثناء المدير العام — اكتب مبرر تكرار الباركود للمتابعة:
                    </label>
                    <input
                      type="text"
                      value={barcodeExceptionReason}
                      onChange={(e) => setBarcodeExceptionReason(e.target.value)}
                      placeholder="سبب الاستثناء الإداري لتسجيل باركود مشترك..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                )}
              </div>
            )}

            {/* Multi-Barcode Additional Manager inside Form */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  باركودات إضافية للدواء ({barcodesDraft.length})
                </div>
                <button
                  type="button"
                  onClick={() => setExtraBarcodePanelOpen((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-sky-200 dark:border-sky-800 bg-white dark:bg-slate-900 hover:bg-sky-50 text-[11px] font-semibold text-sky-700 dark:text-sky-300"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{extraBarcodePanelOpen ? 'إخفاء القائمة' : 'إضافة باركودات متعددة'}</span>
                </button>
              </div>

              {extraBarcodePanelOpen && (
                <div className="space-y-3 pt-1">
                  {barcodesDraft.length > 0 && (
                    <div className="space-y-2">
                      {barcodesDraft.map((item) => (
                        <div
                          key={item.id}
                          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="flex flex-wrap items-center gap-2.5">
                            <RealBarcodeDisplay
                              code={item.code}
                              compact
                              showActions={false}
                              showSymbologyBadge
                            />
                            <div className="text-xs space-y-0.5">
                              <div dir="ltr" className="font-mono font-bold text-slate-900 dark:text-white">
                                {item.code}
                              </div>
                              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                                {item.description} · {FORM_BARCODE_STATUS_LABELS[item.status]}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                const oldPrimary = barcode.trim();
                                setBarcode(item.code);
                                setBarcodesDraft((prev) => {
                                  const withoutThis = prev.filter((x) => x.id !== item.id);
                                  if (oldPrimary) {
                                    return [
                                      ...withoutThis,
                                      {
                                        id: generateId(),
                                        code: oldPrimary,
                                        description: 'الباركود القديم',
                                        status: 'legacy',
                                        isPrimary: false,
                                      },
                                    ];
                                  }
                                  return withoutThis;
                                });
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-sky-200 dark:border-sky-800 text-[11px] font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-50"
                            >
                              <Star className="w-3 h-3" />
                              تعيين كأساسي
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void requestDelete({
                                  itemName: item.code,
                                  itemType: 'باركود إضافي',
                                  recoverable: true,
                                  onConfirm: () => {
                                    setBarcodesDraft((prev) => prev.filter((x) => x.id !== item.id));
                                  },
                                });
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-rose-200 dark:border-rose-800 text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50"
                            >
                              <Trash2 className="w-3 h-3" />
                              إزالة
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          dir="ltr"
                          data-no-autocap="true"
                          value={newExtraCode}
                          onChange={(e) => {
                            setNewExtraCode(e.target.value);
                            setExtraBarcodeError('');
                          }}
                          placeholder="رقم الباركود الإضافي..."
                          className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono text-slate-900 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            unlockScannerAudio();
                            setBarcodeScannerTarget('extra');
                            setBarcodeModalOpen(true);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          كاميرا
                        </button>
                      </div>
                      <select
                        value={newExtraStatus}
                        onChange={(e) => setNewExtraStatus(e.target.value as DrugBarcodeStatus)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                      >
                        <option value="current">حالي</option>
                        <option value="legacy">قديم (عبوة سابقة)</option>
                        <option value="unused">غير مستخدم</option>
                      </select>
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {FORM_BARCODE_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setNewExtraDesc(preset)}
                          className={`px-2 py-0.5 rounded border text-[10px] ${
                            newExtraDesc === preset
                              ? 'bg-sky-600 border-sky-600 text-white font-semibold'
                              : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={newExtraDesc}
                        onChange={(e) => setNewExtraDesc(e.target.value)}
                        placeholder="وصف الباركود (مثال: تغليف قديم / عبوة 30 قرص)..."
                        className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const clean = newExtraCode.trim();
                          if (!clean) {
                            setExtraBarcodeError('أدخل رقم الباركود الإضافي أولاً.');
                            return;
                          }
                          if (
                            clean === barcode.trim() ||
                            barcodesDraft.some((b) => b.code.trim() === clean)
                          ) {
                            setExtraBarcodeError('هذا الباركود موجود مسبقاً ضمن باركودات هذا الدواء.');
                            return;
                          }
                          setBarcodesDraft((prev) => [
                            ...prev,
                            {
                              id: generateId(),
                              code: clean,
                              description: newExtraDesc.trim() || 'باركود إضافي',
                              status: newExtraStatus,
                              isPrimary: false,
                            },
                          ]);
                          setNewExtraCode('');
                          setExtraBarcodeError('');
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        إضافة للقائمة
                      </button>
                    </div>

                    {extraBarcodeError && (
                      <div className="text-[11px] text-rose-600 dark:text-rose-400">
                        {extraBarcodeError}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Active Ingredients & Formulation */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            2. المواد الفعالة والتركيب والجرعة
          </h2>
          <button
            type="button"
            onClick={() =>
              setIngredients((prev) => [
                ...prev,
                { id: generateId(), name: '', strength: '', unit: '', percentage: '' },
              ])
            }
            className="flex items-center gap-1 text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>إضافة مادة فعالة</span>
          </button>
        </div>

        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
              المواد الفعالة (Active Ingredients) — تُستخدم في اقتراح البدائل الذكية تلقائياً
              <FieldOriginTag
                field="ingredients"
                provenance={fieldProvenance}
                reviewFields={reviewFieldSet}
                showMissingBadge={showMissingFieldTags}
                isEmpty={!ingredients.some((i) => i.name.trim())}
              />
            </label>
            {renderFieldTranslator(
              'ingredients',
              'المواد الفعالة',
              ingredients
                .filter((i) => i.name.trim())
                .map((i) => [i.name, i.strength, i.unit, i.percentage].filter(Boolean).join(' '))
                .join(' + '),
              true
            )}
          </div>
          {ingredients.map((ing, idx) => (
            <div key={ing.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
              <input
                type="text"
                dir="ltr"
                value={ing.name}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setIngredients((prev) =>
                    prev.map((item) =>
                      item.id === ing.id ? { ...item, name: nextVal } : item
                    )
                  );
                }}
                placeholder={`المادة الفعالة #${idx + 1} (e.g. Amoxicillin)`}
                className="sm:col-span-5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
              />
              <input
                type="text"
                dir="ltr"
                value={ing.strength}
                onChange={(e) =>
                  setIngredients((prev) =>
                    prev.map((item) =>
                      item.id === ing.id ? { ...item, strength: e.target.value } : item
                    )
                  )
                }
                placeholder="التركيز (e.g. 875)"
                className="sm:col-span-3 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
              />
              <input
                type="text"
                dir="ltr"
                value={ing.unit}
                onChange={(e) =>
                  setIngredients((prev) =>
                    prev.map((item) =>
                      item.id === ing.id ? { ...item, unit: e.target.value } : item
                    )
                  )
                }
                placeholder="الوحدة (mg/mL)"
                className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
              />
              <div className="sm:col-span-2 flex items-center gap-1.5">
                <input
                  type="text"
                  dir="ltr"
                  value={ing.percentage}
                  onChange={(e) =>
                    setIngredients((prev) =>
                      prev.map((item) =>
                        item.id === ing.id ? { ...item, percentage: e.target.value } : item
                      )
                    )
                  }
                  placeholder="النسبة %"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                />
                {ingredients.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      void requestDelete({
                        itemName: ing.name?.trim() || 'مادة فعالة',
                        itemType: 'مادة فعالة داخل نموذج الدواء',
                        recoverable: true,
                        onConfirm: () => {
                          setIngredients((prev) => prev.filter((item) => item.id !== ing.id));
                        },
                      });
                    }}
                    className="p-2 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 shrink-0"
                    aria-label="حذف المادة الفعالة"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-1">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                الصيغة الكاملة للتركيب (Full Composition)
                <FieldOriginTag
                  field="fullComposition"
                  provenance={fieldProvenance}
                  reviewFields={reviewFieldSet}
                  showMissingBadge={showMissingFieldTags}
                  isEmpty={!hasRichTextContent(fullComposition)}
                />
              </label>
              {renderFieldTranslator('fullComposition', 'الصيغة الكاملة', fullComposition, true)}
            </div>
            <RichTextEditor
              compact
              toolbarMode="auto"
              value={fullComposition}
              onChange={setFullComposition}
              placeholder="مثال: Amoxicillin 875 mg + Clavulanic Acid 125 mg"
              ariaLabel="الصيغة الكاملة للتركيب"
            />
          </div>
          <div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                السواغات (Excipients)
                <FieldOriginTag
                  field="excipients"
                  provenance={fieldProvenance}
                  reviewFields={reviewFieldSet}
                  showMissingBadge={showMissingFieldTags}
                  isEmpty={!hasRichTextContent(excipients)}
                />
              </label>
              {renderFieldTranslator('excipients', 'السواغات', excipients, true)}
            </div>
            <RichTextEditor
              compact
              toolbarMode="auto"
              value={excipients}
              onChange={setExcipients}
              placeholder="المواد غير الفعالة إن توفرت..."
              ariaLabel="السواغات"
            />
          </div>
          <div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                حجم العبوة (Pack Size)
                <FieldOriginTag
                  field="packSize"
                  provenance={fieldProvenance}
                  reviewFields={reviewFieldSet}
                  showMissingBadge={showMissingFieldTags}
                  isEmpty={!packSize.trim()}
                />
              </label>
              {renderFieldTranslator('packSize', 'حجم العبوة', packSize, true)}
            </div>
            <input
              type="text"
              value={packSize}
              onChange={(e) => setPackSize(e.target.value)}
              placeholder="مثال: 14 قرص / 100 مل"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                الشكل الدوائي (Dosage Form)
                <FieldOriginTag field="dosageForm" provenance={fieldProvenance} reviewFields={reviewFieldSet} showMissingBadge={showMissingFieldTags} isEmpty={!dosageForm.trim()} />
              </label>
              {renderFieldTranslator('dosageForm', 'الشكل الدوائي', dosageForm, true)}
            </div>
            <input
              type="text"
              list="dosage-forms-list"
              value={dosageForm}
              onChange={(e) => setDosageForm(e.target.value)}
              placeholder="مثال: أقراص / Tablet"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
            />
            <datalist id="dosage-forms-list">
              <option value="Tablet (أقراص)" />
              <option value="Capsule (كبسولات)" />
              <option value="Syrup (شراب)" />
              <option value="Suspension (معلق)" />
              <option value="Injection / Ampoule (حقن)" />
              <option value="Vial (فيال)" />
              <option value="Cream / Ointment (كريم / مرهم)" />
              <option value="Drops (قطرة)" />
              <option value="Inhaler (بخاخ)" />
              <option value="Suppository (لبوس / تحاميل)" />
              <option value="Sachet (أكياس)" />
            </datalist>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                التركيز العام (Strength)
                <FieldOriginTag field="strength" provenance={fieldProvenance} reviewFields={reviewFieldSet} showMissingBadge={showMissingFieldTags} isEmpty={!strength.trim()} />
              </label>
              {renderFieldTranslator('strength', 'التركيز العام', strength, true)}
            </div>
            <input
              type="text"
              dir="ltr"
              value={strength}
              onChange={(e) => setStrength(e.target.value)}
              placeholder="e.g. 40 mg"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                طريقة الاستخدام (Administration)
                <FieldOriginTag field="administration" provenance={fieldProvenance} reviewFields={reviewFieldSet} showMissingBadge={showMissingFieldTags} isEmpty={!administration.trim()} />
              </label>
              {renderFieldTranslator('administration', 'طريقة الاستخدام', administration, true)}
            </div>
            <input
              type="text"
              list="admin-routes-list"
              value={administration}
              onChange={(e) => setAdministration(e.target.value)}
              placeholder="مثال: فموي (Oral)"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
            />
            <datalist id="admin-routes-list">
              <option value="Oral (فموي)" />
              <option value="Intravenous - IV (وريدي)" />
              <option value="Intramuscular - IM (عضلي)" />
              <option value="Subcutaneous - SC (تحت الجلد)" />
              <option value="Topical (موضعي)" />
              <option value="Inhalation (استنشاق)" />
              <option value="Ophthalmic (عيني)" />
              <option value="Otic (أذني)" />
              <option value="Nasal (أنفي)" />
              <option value="Rectal (شرجي)" />
            </datalist>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                الجرعة العامة (Dosage)
                <FieldOriginTag field="dosage" provenance={fieldProvenance} reviewFields={reviewFieldSet} showMissingBadge={showMissingFieldTags} isEmpty={!hasRichTextContent(dosage)} />
              </label>
              {renderFieldTranslator('dosage', 'الجرعة العامة', dosage, true)}
            </div>
            <RichTextEditor
              compact
              toolbarMode="auto"
              value={dosage}
              onChange={setDosage}
              placeholder="مثال: قرص واحد يومياً قبل الإفطار"
              ariaLabel="الجرعة العامة"
            />
          </div>
        </div>

        {/* Structured Dosage Details Toggle (§4) */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <button
            type="button"
            onClick={() => setShowExtendedDosage((v) => !v)}
            className="flex items-center justify-between w-full text-xs font-bold text-sky-700 dark:text-sky-400 hover:underline"
          >
            <span>تفاصيل الجرعات المنظمة حسب الفئات (البالغين، الأطفال، الكلى، الكبد، الحد الأقصى...)</span>
            {showExtendedDosage ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showExtendedDosage && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 pt-1">
              {[
                { key: 'adultDose', label: 'جرعة البالغين', val: adultDose, set: setAdultDose },
                { key: 'pediatricDose', label: 'جرعة الأطفال', val: pediatricDose, set: setPediatricDose },
                { key: 'weightBasedDose', label: 'الجرعة حسب الوزن (mg/kg)', val: weightBasedDose, set: setWeightBasedDose },
                { key: 'geriatricDose', label: 'جرعة كبار السن', val: geriatricDose, set: setGeriatricDose },
                { key: 'renalDose', label: 'تعديل القصور الكلوي', val: renalDose, set: setRenalDose },
                { key: 'hepaticDose', label: 'تعديل القصور الكبدي', val: hepaticDose, set: setHepaticDose },
                { key: 'dosingFrequency', label: 'التكرار اليومي', val: dosingFrequency, set: setDosingFrequency },
                { key: 'treatmentDuration', label: 'مدة العلاج', val: treatmentDuration, set: setTreatmentDuration },
                { key: 'maxDose', label: 'الحد الأقصى للجرعة', val: maxDose, set: setMaxDose },
              ].map((item) => (
                <div key={item.key}>
                  <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      {item.label}
                      <FieldOriginTag
                        field={item.key}
                        provenance={fieldProvenance}
                        reviewFields={reviewFieldSet}
                        showMissingBadge={showMissingFieldTags}
                        isEmpty={!hasRichTextContent(item.val)}
                      />
                    </label>
                    {renderFieldTranslator(item.key, item.label, item.val, true)}
                  </div>
                  <RichTextEditor
                    compact
                    toolbarMode="auto"
                    value={item.val}
                    onChange={item.set}
                    placeholder={MISSING_FIELD_LABEL}
                    ariaLabel={item.label}
                  />
                </div>
              ))}
              <div className="md:col-span-2 lg:col-span-3 grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      إرشادات الاستخدام (مع/بدون طعام)
                      <FieldOriginTag
                        field="administrationInstructions"
                        provenance={fieldProvenance}
                        reviewFields={reviewFieldSet}
                        showMissingBadge={showMissingFieldTags}
                        isEmpty={!hasRichTextContent(administrationInstructions)}
                      />
                    </label>
                    {renderFieldTranslator(
                      'administrationInstructions',
                      'إرشادات الاستخدام',
                      administrationInstructions,
                      true
                    )}
                  </div>
                  <RichTextEditor
                    rows={2}
                    compact
                    toolbarMode="docked"
                    value={administrationInstructions}
                    onChange={setAdministrationInstructions}
                    placeholder={MISSING_FIELD_LABEL}
                    ariaLabel="إرشادات الاستخدام"
                  />
                </div>
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      تدبير الجرعة الزائدة (Overdose Management)
                      <FieldOriginTag
                        field="overdoseManagement"
                        provenance={fieldProvenance}
                        reviewFields={reviewFieldSet}
                        showMissingBadge={showMissingFieldTags}
                        isEmpty={!hasRichTextContent(overdoseManagement)}
                      />
                    </label>
                    {renderFieldTranslator(
                      'overdoseManagement',
                      'تدبير الجرعة الزائدة',
                      overdoseManagement,
                      true
                    )}
                  </div>
                  <RichTextEditor
                    rows={2}
                    compact
                    toolbarMode="docked"
                    value={overdoseManagement}
                    onChange={setOverdoseManagement}
                    placeholder={MISSING_FIELD_LABEL}
                    ariaLabel="تدبير الجرعة الزائدة"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Section 3: Clinical Pharmacology & Interactions */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            3. المعلومات السريرية والتداخلات الدوائية
          </h2>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            ظلّل أي جزء من النص لتغميقه (B) أو تلوينه وتظليله بالألوان المميزة
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                آلية العمل (Mechanism of Action)
                <FieldOriginTag field="mechanismOfAction" provenance={fieldProvenance} reviewFields={reviewFieldSet} />
              </label>
              {renderFieldTranslator('mechanismOfAction', 'آلية العمل', mechanismOfAction)}
            </div>
            <RichTextEditor
              rows={3}
              toolbarMode="docked"
              value={mechanismOfAction}
              onChange={setMechanismOfAction}
              placeholder="اشرح آلية العمل الدوائية..."
              ariaLabel="آلية العمل"
            />
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                الاستخدامات (Indications)
                <FieldOriginTag field="indications" provenance={fieldProvenance} reviewFields={reviewFieldSet} />
              </label>
              {renderFieldTranslator('indications', 'الاستخدامات', indications)}
            </div>
            <RichTextEditor
              rows={3}
              toolbarMode="docked"
              value={indications}
              onChange={setIndications}
              placeholder="دواعي الاستعمال المعتمدة..."
              ariaLabel="الاستخدامات"
            />
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                موانع الاستخدام (Contraindications)
                <FieldOriginTag field="contraindications" provenance={fieldProvenance} reviewFields={reviewFieldSet} />
              </label>
              {renderFieldTranslator('contraindications', 'موانع الاستخدام', contraindications)}
            </div>
            <RichTextEditor
              rows={3}
              toolbarMode="docked"
              value={contraindications}
              onChange={setContraindications}
              placeholder="الحالات التي يُمنع فيها استخدام الدواء..."
              ariaLabel="موانع الاستخدام"
            />
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                الآثار الجانبية (Side Effects)
                <FieldOriginTag field="sideEffects" provenance={fieldProvenance} reviewFields={reviewFieldSet} />
              </label>
              {renderFieldTranslator('sideEffects', 'الآثار الجانبية', sideEffects)}
            </div>
            <RichTextEditor
              rows={3}
              toolbarMode="docked"
              value={sideEffects}
              onChange={setSideEffects}
              placeholder="الأعراض الجانبية الشائعة أو الهامة..."
              ariaLabel="الآثار الجانبية"
            />
          </div>
        </div>

        {/* Extended Clinical Pharmacology Toggle (§5) */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <button
            type="button"
            onClick={() => setShowExtendedClinical((v) => !v)}
            className="flex items-center justify-between w-full text-xs font-bold text-sky-700 dark:text-sky-400 hover:underline"
          >
            <span>الحقول السريرية المتقدمة (الحركية الدوائية، الحمل والرضاعة، التحذيرات، المراقبة...)</span>
            {showExtendedClinical ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showExtendedClinical && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pt-1">
              {[
                { key: 'warningsAndPrecautions', label: 'التحذيرات والاحتياطات', val: warningsAndPrecautions, set: setWarningsAndPrecautions },
                { key: 'adverseReactions', label: 'التفاعلات الضائرة التفصيلية', val: adverseReactions, set: setAdverseReactions },
                { key: 'pharmacodynamics', label: 'الديناميكية الدوائية (Pharmacodynamics)', val: pharmacodynamics, set: setPharmacodynamics },
                { key: 'pharmacokinetics', label: 'الحركية الدوائية (Pharmacokinetics)', val: pharmacokinetics, set: setPharmacokinetics },
                { key: 'pregnancy', label: 'الحمل (Pregnancy)', val: pregnancy, set: setPregnancy },
                { key: 'lactation', label: 'الرضاعة (Lactation)', val: lactation, set: setLactation },
                { key: 'pediatricUse', label: 'الاستخدام لدى الأطفال', val: pediatricUse, set: setPediatricUse },
                { key: 'geriatricUse', label: 'الاستخدام لدى كبار السن', val: geriatricUse, set: setGeriatricUse },
                { key: 'renalImpairment', label: 'القصور الكلوي (سريرياً)', val: renalImpairment, set: setRenalImpairment },
                { key: 'hepaticImpairment', label: 'القصور الكبدي (سريرياً)', val: hepaticImpairment, set: setHepaticImpairment },
                { key: 'overdose', label: 'أعراض الجرعة الزائدة', val: overdose, set: setOverdose },
                { key: 'monitoringParameters', label: 'معايير المراقبة السريرية', val: monitoringParameters, set: setMonitoringParameters },
              ].map((item) => (
                <div key={item.key}>
                  <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      {item.label}
                      <FieldOriginTag
                        field={item.key}
                        provenance={fieldProvenance}
                        reviewFields={reviewFieldSet}
                        showMissingBadge={showMissingFieldTags}
                        isEmpty={!hasRichTextContent(item.val)}
                      />
                    </label>
                    {renderFieldTranslator(item.key, item.label, item.val, true)}
                  </div>
                  <RichTextEditor
                    rows={2}
                    compact
                    toolbarMode="docked"
                    value={item.val}
                    onChange={item.set}
                    placeholder={MISSING_FIELD_LABEL}
                    ariaLabel={item.label}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Drug Interactions Builder */}
        <div className="pt-2 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                التداخلات الدوائية (Drug Interactions)
                <FieldOriginTag field="interactions" provenance={fieldProvenance} reviewFields={reviewFieldSet} showMissingBadge={showMissingFieldTags} isEmpty={interactions.length === 0} />
              </label>
              {renderFieldTranslator(
                'interactions',
                'التداخلات الدوائية',
                interactions
                  .map((i) =>
                    [i.interactingSubstance, i.description, i.mechanism, i.effect, i.recommendation]
                      .filter(Boolean)
                      .join(' — ')
                  )
                  .join('\n'),
                true
              )}
            </div>
            <button
              type="button"
              onClick={() =>
                setInteractions((prev) => [
                  ...prev,
                  {
                    id: generateId(),
                    interactingSubstance: '',
                    severity: 'moderate',
                    description: '',
                    mechanism: '',
                    effect: '',
                    recommendation: '',
                    sourceName: '',
                    sourceUrl: '',
                  },
                ])
              }
              className="flex items-center gap-1 text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>إضافة تداخل دوائي</span>
            </button>
          </div>

          {interactions.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              لم تتم إضافة تداخلات دوائية بعد. اضغط على "+ إضافة تداخل دوائي" لتوثيق أي تداخل.
            </p>
          ) : (
            <div className="space-y-3">
              {interactions.map((inter) => {
                const interFullText = [
                  inter.interactingSubstance,
                  inter.description,
                  inter.mechanism,
                  inter.effect,
                  inter.recommendation,
                ]
                  .filter(Boolean)
                  .join(' — ');
                return (
                <div
                  key={inter.id}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      بطاقة تداخل: {inter.interactingSubstance || 'جديد'}
                    </span>
                    {renderFieldTranslator(
                      `interaction_${inter.id}`,
                      `تداخل: ${inter.interactingSubstance || 'دوائي'}`,
                      interFullText,
                      true
                    )}
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
                    <input
                      type="text"
                      value={inter.interactingSubstance}
                      onChange={(e) =>
                        setInteractions((prev) =>
                          prev.map((x) =>
                            x.id === inter.id ? { ...x, interactingSubstance: e.target.value } : x
                          )
                        )
                      }
                      placeholder="الدواء أو المادة المتداخلة (مثال: Warfarin)"
                      className="md:col-span-6 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    />
                    <select
                      value={inter.severity}
                      onChange={(e) =>
                        setInteractions((prev) =>
                          prev.map((x) =>
                            x.id === inter.id
                              ? { ...x, severity: e.target.value as DrugInteraction['severity'] }
                              : x
                          )
                        )
                      }
                      className="md:col-span-5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    >
                      <option value="major">تداخل شديد (Major)</option>
                      <option value="moderate">تداخل متوسط (Moderate)</option>
                      <option value="minor">تداخل بسيط (Minor)</option>
                      <option value="unknown">غير محدد (Unknown)</option>
                      <option value="info">ملاحظة تداخل</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        void requestDelete({
                          itemName: inter.interactingSubstance?.trim() || 'تداخل دوائي',
                          itemType: 'تداخل داخل نموذج الدواء',
                          recoverable: true,
                          onConfirm: () => {
                            setInteractions((prev) => prev.filter((x) => x.id !== inter.id));
                          },
                        });
                      }}
                      className="md:col-span-1 p-2 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 justify-self-end"
                      aria-label="حذف التداخل"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <RichTextEditor
                    compact
                    toolbarMode="docked"
                    value={inter.description}
                    onChange={(nextVal) =>
                      setInteractions((prev) =>
                        prev.map((x) =>
                          x.id === inter.id ? { ...x, description: nextVal } : x
                        )
                      )
                    }
                    placeholder="ملخص التداخل الدوائي (يمكنك التغميق والتلوين)..."
                    ariaLabel="ملخص التداخل الدوائي"
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <RichTextEditor
                      compact
                      toolbarMode="auto"
                      value={inter.mechanism}
                      onChange={(nextVal) =>
                        setInteractions((prev) =>
                          prev.map((x) =>
                            x.id === inter.id ? { ...x, mechanism: nextVal } : x
                          )
                        )
                      }
                      placeholder="الآلية (Mechanism)"
                      ariaLabel="آلية التداخل"
                    />
                    <RichTextEditor
                      compact
                      toolbarMode="auto"
                      value={inter.effect}
                      onChange={(nextVal) =>
                        setInteractions((prev) =>
                          prev.map((x) =>
                            x.id === inter.id ? { ...x, effect: nextVal } : x
                          )
                        )
                      }
                      placeholder="الأثر السريري (Clinical Effect)"
                      ariaLabel="الأثر السريري"
                    />
                    <RichTextEditor
                      compact
                      toolbarMode="auto"
                      value={inter.recommendation}
                      onChange={(nextVal) =>
                        setInteractions((prev) =>
                          prev.map((x) =>
                            x.id === inter.id ? { ...x, recommendation: nextVal } : x
                          )
                        )
                      }
                      placeholder="التوصية الصيدلانية (Recommendation)"
                      ariaLabel="التوصية الصيدلانية"
                    />
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Section 4: Commercial & Pharmacist Notes */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
        <h2 className="text-base font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-3">
          4. البيانات التجارية والتسجيل وملاحظات الصيدلي
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                الشركة المصنعة (Manufacturer)
                <FieldOriginTag field="manufacturer" provenance={fieldProvenance} reviewFields={reviewFieldSet} showMissingBadge={showMissingFieldTags} isEmpty={!manufacturer.trim()} />
              </label>
              {renderFieldTranslator('manufacturer', 'الشركة المصنعة', manufacturer, true)}
            </div>
            <input
              type="text"
              value={manufacturer}
              onChange={(e) => setManufacturer(e.target.value)}
              placeholder="اسم الشركة المصنعة"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                الشركة المسوّقة / الوكيل (Marketing Company)
                <FieldOriginTag field="marketingCompany" provenance={fieldProvenance} reviewFields={reviewFieldSet} showMissingBadge={showMissingFieldTags} isEmpty={!marketingCompany.trim()} />
              </label>
              {renderFieldTranslator('marketingCompany', 'الشركة المسوقة', marketingCompany, true)}
            </div>
            <input
              type="text"
              value={marketingCompany}
              onChange={(e) => setMarketingCompany(e.target.value)}
              placeholder="صاحب التسويق / الوكيل إن ظهر على العبوة"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                الشركة المغلّفة (Packaging Company)
                <FieldOriginTag field="packagingCompany" provenance={fieldProvenance} reviewFields={reviewFieldSet} showMissingBadge={false} isEmpty={!packagingCompany.trim()} />
              </label>
              {renderFieldTranslator('packagingCompany', 'الشركة المغلفة', packagingCompany, true)}
            </div>
            <input
              type="text"
              value={packagingCompany}
              onChange={(e) => setPackagingCompany(e.target.value)}
              placeholder="اختياري — تظهر إن كانت مذكورة على العبوة"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                بلد المنشأ (Country of Origin)
                <FieldOriginTag field="countryOfOrigin" provenance={fieldProvenance} reviewFields={reviewFieldSet} showMissingBadge={showMissingFieldTags} isEmpty={!countryOfOrigin.trim()} />
              </label>
              {renderFieldTranslator('countryOfOrigin', 'بلد المنشأ', countryOfOrigin, true)}
            </div>
            <input
              type="text"
              value={countryOfOrigin}
              onChange={(e) => setCountryOfOrigin(e.target.value)}
              placeholder="مثال: ألمانيا، مصر، الأردن..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              رقم التسجيل الدوائي (Registration Number)
              <FieldOriginTag field="registrationNumber" provenance={fieldProvenance} reviewFields={reviewFieldSet} showMissingBadge={showMissingFieldTags} isEmpty={!registrationNumber.trim()} />
            </label>
            <input
              type="text"
              dir="ltr"
              data-no-autocap="true"
              value={registrationNumber}
              onChange={(e) => setRegistrationNumber(e.target.value)}
              placeholder="رقم التسجيل إن ظهر على العبوة"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm"
            />
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                السعر (Price)
                <FieldOriginTag field="price" provenance={fieldProvenance} reviewFields={reviewFieldSet} showMissingBadge={showMissingFieldTags} isEmpty={!price.trim()} />
              </label>
              <PriceSourceDropdownButton
                loading={sfdaLookupLoading}
                selectedSource={selectedPriceSource}
                onSelectSource={(src) => void handleLookupSfdaPrice(src)}
              />
            </div>
            <input
              type="text"
              dir="ltr"
              value={price}
              onChange={(e) => {
                setPrice(e.target.value);
                if (sfdaPriceMeta) {
                  setSfdaPriceMeta({ ...sfdaPriceMeta, manualOverride: true });
                }
              }}
              placeholder="e.g. 120.00"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm"
            />
            <SfdaPriceDetailsPanel
              loading={sfdaLookupLoading}
              selectedSource={selectedPriceSource}
              error={sfdaLookupError}
              currentPrice={price}
              currentCurrency={currency}
              meta={sfdaPreviewMeta || sfdaPriceMeta}
              pendingPrompt={pendingSfdaPricePrompt}
              onAcceptPending={(pending) => {
                commitPendingUndoCheckpoint();
                const prev = price;
                const prevCur = currency;
                const approvedAt = new Date().toISOString();
                const nextCur = pending.currency || getCountryMarketByCode(activeCountryCode).currency;
                setPrice(pending.price);
                setCurrency(nextCur);
                const base = sfdaPreviewMeta || sfdaPriceMeta;
                if (base) {
                  if (!registrationNumber.trim() && base.registrationNumber) {
                    setRegistrationNumber(base.registrationNumber);
                  }
                  const withHist = appendPriceHistoryEntry(base, {
                    previousPrice: prev || '—',
                    previousCurrency: prevCur || undefined,
                    newPrice: pending.price,
                    originalPrice: pending.originalPrice,
                    currency: nextCur,
                    countryCode: pending.countryCode || activeCountryCode,
                    priceUnitMode: pending.priceUnitMode || 'pack',
                    priceType: pending.priceType,
                    sourceName: pending.sourceName,
                    sourceUrl: pending.sourceUrl || base.sourceUrl || '',
                    updatedAt: pending.updatedAt || approvedAt,
                    approvedAt,
                  });
                  setSfdaPriceMeta({
                    ...withHist,
                    countryCode: pending.countryCode || activeCountryCode,
                    currency: nextCur,
                    priceUnitMode: pending.priceUnitMode || withHist.priceUnitMode,
                    officialPrice:
                      pending.priceType === 'official' ? pending.price : withHist.officialPrice,
                    recommendedPrice: pending.price,
                    originalPrice: pending.originalPrice ?? withHist.originalPrice,
                    discountPrice: pending.discountPrice ?? withHist.discountPrice,
                    hasDiscount: Boolean(pending.originalPrice),
                    priceType: pending.priceType,
                    sourceName: pending.sourceName,
                    sourceUrl: pending.sourceUrl || withHist.sourceUrl,
                    manualOverride: false,
                    pendingOfficialPrice: null,
                  });
                }
                setSfdaPreviewMeta(null);
                setPendingSfdaPricePrompt(null);
              }}
              onDismissPending={() => {
                setPendingSfdaPricePrompt(null);
                setSfdaPreviewMeta(null);
              }}
              onApplyAlternativeOffer={(offer) => {
                commitPendingUndoCheckpoint();
                const prev = price;
                const prevCur = currency;
                const approvedAt = new Date().toISOString();
                const nextCur = offer.currency || getCountryMarketByCode(activeCountryCode).currency;
                setPrice(offer.price);
                setCurrency(nextCur);
                const base = sfdaPreviewMeta || sfdaPriceMeta;
                if (base) {
                  const withHist = appendPriceHistoryEntry(base, {
                    previousPrice: prev || '—',
                    previousCurrency: prevCur || undefined,
                    newPrice: offer.price,
                    originalPrice: offer.originalPrice,
                    currency: nextCur,
                    countryCode: offer.countryCode || activeCountryCode,
                    priceUnitMode: offer.priceUnitMode || 'pack',
                    priceType: offer.priceType,
                    sourceName: offer.sourceName,
                    sourceUrl: offer.sourceUrl,
                    updatedAt: offer.fetchedAt || approvedAt,
                    approvedAt,
                  });
                  setSfdaPriceMeta({
                    ...withHist,
                    countryCode: offer.countryCode || activeCountryCode,
                    currency: nextCur,
                    priceUnitMode: offer.priceUnitMode || withHist.priceUnitMode,
                    officialPrice:
                      offer.priceType === 'official' ? offer.price : withHist.officialPrice,
                    recommendedPrice: offer.price,
                    originalPrice: offer.originalPrice ?? null,
                    discountPrice: offer.discountPrice ?? null,
                    hasDiscount: Boolean(offer.originalPrice),
                    priceType: offer.priceType,
                    sourceName: offer.sourceName,
                    sourceUrl: offer.sourceUrl,
                    manualOverride: false,
                    pendingOfficialPrice: null,
                  });
                }
                setSfdaPreviewMeta(null);
                setPendingSfdaPricePrompt(null);
              }}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              العملة (اختياري)
            </label>
            <input
              type="text"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              placeholder="مثال: ر.س / ج.م / USD"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
        </div>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
            <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
              ملاحظات الصيدلي (Pharmacist Notes)
              <FieldOriginTag field="pharmacistNotes" provenance={fieldProvenance} reviewFields={reviewFieldSet} />
            </label>
            {renderFieldTranslator('pharmacistNotes', 'ملاحظات الصيدلي', pharmacistNotes)}
          </div>
          <RichTextEditor
            rows={3}
            toolbarMode="docked"
            value={pharmacistNotes}
            onChange={setPharmacistNotes}
            placeholder="نصائح الصرف للمريض، شروط التخزين، تنبيهات الحمل والرضاعة، أو ملاحظات سريرية خاصة..."
            ariaLabel="ملاحظات الصيدلي"
          />
        </div>
      </section>

      {/* Section 5: Multi-Image Gallery */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              5. معرض صور الدواء ({images.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              أضف عدداً غير محدود من الصور (العلبة، الشريط، الأقراص، العبوة) — تُحفظ فعلياً في قاعدة البيانات
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold cursor-pointer">
              <ImagePlus className="w-4 h-4" />
              <span>اختيار صور من الجهاز</span>
              <input
                type="file"
                accept="image/*,.jpg,.jpeg,.png,.webp"
                multiple
                onChange={(e) => void handleFilesSelected(e)}
                className="sr-only"
              />
            </label>

            <button
              type="button"
              onClick={() => setCameraOpen(true)}
              className="flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold"
            >
              <Camera className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>التقاط بالكاميرا</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setStudioStartIndex(0);
                setStudioOpen(true);
              }}
              className="flex items-center gap-2 px-3.5 py-2 rounded-xl border border-indigo-300 dark:border-indigo-700 bg-indigo-50/80 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-xs font-semibold"
            >
              <Wand2 className="w-4 h-4" />
              <span>استوديو الصور الذكي (3D)</span>
            </button>

            <button
              type="button"
              disabled={fetchingAutoImages}
              onClick={() => void handleAutoFetchImages()}
              className="flex items-center gap-2 px-3.5 py-2 rounded-xl border border-violet-300 dark:border-violet-700 bg-violet-50/80 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-900/60 text-xs font-semibold disabled:opacity-50"
              title="جلب صور المنتج الرسمية تلقائياً من DailyMed وWikimedia"
            >
              {fetchingAutoImages ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>{fetchingAutoImages ? 'جاري جلب الصور...' : 'جلب صور المنتج التلقائية'}</span>
            </button>

            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="flex items-center gap-2 px-3.5 py-2 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-xs font-semibold"
              title="البحث عن دواء آخر وجلب معلوماته بعد تصوير العبوة"
            >
              <Download className="w-4 h-4" />
              <span>جلب بيانات من دواء آخر</span>
            </button>
          </div>
        </div>

        {autoImagesMessage && (
          <div className="p-3 rounded-xl bg-violet-50 dark:bg-violet-950/35 border border-violet-200 dark:border-violet-800 text-xs text-violet-800 dark:text-violet-200 flex items-center justify-between gap-2">
            <span>{autoImagesMessage}</span>
            <button
              type="button"
              onClick={() => setAutoImagesMessage('')}
              className="p-1 rounded hover:bg-violet-200/50 dark:hover:bg-violet-900"
              aria-label="إغلاق"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {importSuccessNotice && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
            <span>{importSuccessNotice}</span>
            <button
              type="button"
              onClick={() => setImportSuccessNotice('')}
              className="p-1 rounded hover:bg-emerald-200/50 dark:hover:bg-emerald-900"
              aria-label="إغلاق"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {images.length === 0 ? (
          <div className="p-8 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500 dark:text-slate-400">
            لم تتم إضافة صور لهذا الدواء بعد. يمكنك اختيار الصور من الهاتف أو الكمبيوتر أو التقاطها مباشرة بالكاميرا.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {images.map((img, idx) => (
              <div
                key={img.id}
                className={`rounded-xl border overflow-hidden flex flex-col ${
                  img.isPrimary
                    ? 'border-sky-500 ring-1 ring-sky-500/30'
                    : 'border-slate-200 dark:border-slate-800'
                } bg-slate-50 dark:bg-slate-950/60`}
              >
                <div className="relative aspect-[4/3] bg-slate-200 dark:bg-slate-800">
                  <BlobImage blob={img.blob} alt={img.caption || IMAGE_CATEGORY_LABELS[img.category]} />
                  <div className="absolute top-2 left-2 flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setStudioStartIndex(idx);
                        setStudioOpen(true);
                      }}
                      className="p-1.5 rounded-lg bg-indigo-600/90 text-white hover:bg-indigo-700"
                      title="تحسين الصورة وتوليد 3D في الاستوديو الذكي"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewIdx(idx)}
                      className="p-1.5 rounded-lg bg-slate-900/75 text-white hover:bg-slate-900"
                      title="تكبير"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeImage(img.id)}
                      className="p-1.5 rounded-lg bg-rose-600/90 text-white hover:bg-rose-700"
                      title="حذف الصورة"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {img.isPrimary && (
                    <div className="absolute top-2 right-2 px-2 py-0.5 rounded bg-sky-600 text-white text-[11px] font-semibold flex items-center gap-1">
                      <Star className="w-3 h-3 fill-current" />
                      <span>رئيسية</span>
                    </div>
                  )}
                </div>

                <div className="p-3 space-y-2.5">
                  <select
                    value={img.category}
                    onChange={(e) =>
                      setImages((prev) =>
                        prev.map((x) =>
                          x.id === img.id
                            ? { ...x, category: e.target.value as ImageCategory }
                            : x
                        )
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  >
                    <option value="carton_front">واجهة العلبة الأمامية</option>
                    <option value="carton_back">ظهر العلبة / التركيب</option>
                    <option value="side_right">الجانب الأيمن</option>
                    <option value="side_left">الجانب الأيسر</option>
                    <option value="blister">صورة الشريط (Blister)</option>
                    <option value="tablet">صورة الأقراص / الكبسولات</option>
                    <option value="bottle">صورة الزجاجة / الأمبول</option>
                    <option value="leaflet">النشرة الداخلية</option>
                    <option value="barcode_image">صورة الباركود</option>
                    <option value="enhanced">صورة محسّنة (الاستوديو الذكي)</option>
                    <option value="carton">صورة العلبة (قديم)</option>
                    <option value="other">صورة إضافية</option>
                  </select>

                  <input
                    type="text"
                    value={img.caption}
                    onChange={(e) =>
                      setImages((prev) =>
                        prev.map((x) => (x.id === img.id ? { ...x, caption: e.target.value } : x))
                      )
                    }
                    placeholder="وصف مختصر للصورة (اختياري)"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  />

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={Boolean(isolatingFormImageId)}
                      onClick={() => void handleQuickIsolateFormImage(img)}
                      className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-[11px] font-semibold disabled:opacity-50"
                    >
                      {isolatingFormImageId === img.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : (
                        <Box className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{isolatingFormImageId === img.id ? 'جاري العزل...' : 'عزل + 3D'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setStudioStartIndex(idx);
                        setStudioOpen(true);
                      }}
                      className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-[11px] font-semibold"
                    >
                      <Wand2 className="w-3.5 h-3.5 shrink-0" />
                      <span>استوديو 3D</span>
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setPrimaryImage(img.id)}
                      disabled={img.isPrimary}
                      className={`px-2.5 py-1 rounded text-[11px] font-medium ${
                        img.isPrimary
                          ? 'text-sky-700 dark:text-sky-400 cursor-default'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                      }`}
                    >
                      {img.isPrimary ? 'الصورة الرئيسية' : 'تعيين كرئيسية'}
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveImage(idx, -1)}
                        disabled={idx === 0}
                        className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30"
                        title="تقديم الترتيب"
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveImage(idx, 1)}
                        disabled={idx === images.length - 1}
                        className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30"
                        title="تأخير الترتيب"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 6: Smart Alternatives System */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <GitCompareArrows className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              6. نظام البدائل الذكي (مراجعة الصيدلي)
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            يبحث التطبيق تلقائياً في الأدوية المسجلة التي تشترك في المادة الفعالة ويعرض المرشحين مع توضيح اختلاف التركيز والشكل الدوائي، ولا يتم اعتماد أي بديل إلا بموافقتك.
          </p>
          {smartDraft?.draft.suggestedAlternativesNote && (
            <div className="mt-2 p-2.5 rounded-lg bg-violet-50/70 dark:bg-violet-950/30 border border-violet-200 dark:border-violet-800 text-xs text-violet-900 dark:text-violet-200">
              <strong>بدائل علمية مقترحة للمراجعة:</strong> {smartDraft.draft.suggestedAlternativesNote}
            </div>
          )}
        </div>

        {/* Currently Linked Alternatives */}
        {linkedDrugsList.length > 0 && (
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              البدائل المعتمدة والمرتبطة حالياً ({linkedDrugsList.length})
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {linkedDrugsList.map(({ drug }) => {
                const diffs = describeAlternativeDifferences(
                  { strength, dosageForm, administration },
                  drug
                );
                return (
                  <div
                    key={drug.id}
                    className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/40 dark:bg-emerald-950/20 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {drug.brandName || drug.genericName}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-300 truncate">
                        {[drug.genericName, drug.strength, drug.dosageForm, drug.manufacturer]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                      {diffs.length > 0 && (
                        <div className="text-[11px] text-emerald-800 dark:text-emerald-300 mt-1">
                          {diffs.join(' · ')}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleLinkAlternative(drug.id, 'manual')}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-medium shrink-0"
                    >
                      <Unlink className="w-3.5 h-3.5" />
                      <span>إلغاء</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Smart Auto-Discovered Candidates */}
        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            مرشحون مقترحون حسب المادة الفعالة ({smartCandidates.length})
          </h3>
          {smartCandidates.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              أدخل المادة الفعالة أعلاه لعرض الأدوية المشتركة في المادة الفعالة من قاعدة بياناتك.
            </p>
          ) : (
            <div className="space-y-2.5">
              {smartCandidates.map((cand) => {
                const diffs = describeAlternativeDifferences(
                  { strength, dosageForm, administration },
                  cand.drug
                );
                return (
                  <div
                    key={cand.drug.id}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900 dark:text-white">
                          {cand.drug.brandName || cand.drug.genericName}
                        </span>
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          ({cand.drug.genericName})
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-300">
                        المادة المشتركة: <strong>{cand.sharedIngredients.join('، ')}</strong>
                        {cand.drug.manufacturer ? ` · ${cand.drug.manufacturer}` : ''}
                        {cand.drug.price
                          ? ` · ${cand.drug.price} ${cand.drug.currency || ''}`.trim()
                          : ''}
                      </div>
                      <div className="text-xs font-medium text-amber-700 dark:text-amber-300">
                        {diffs.join(' · ')}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleLinkAlternative(cand.drug.id, cand.matchType)}
                      className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold shrink-0 transition-colors ${
                        cand.isLinked
                          ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                          : 'border border-sky-600 text-sky-700 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40'
                      }`}
                    >
                      {cand.isLinked ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>مرتبط كبديل</span>
                        </>
                      ) : (
                        <>
                          <Link2 className="w-3.5 h-3.5" />
                          <span>اعتماد كبديل</span>
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Manual Alternative Linking Search */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            ربط بديل يدوياً (ابحث عن أي دواء في الموسوعة لربطه)
          </label>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={manualAltSearch}
              onChange={(e) => setManualAltSearch(e.target.value)}
              placeholder="ابحث بالاسم التجاري أو العلمي لربط بديل يدوياً..."
              className="w-full pr-9 pl-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </div>

          {manualCandidates.length > 0 && (
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
              {manualCandidates.map((d) => {
                const isLinked = linkedAltMap.has(d.id);
                return (
                  <div
                    key={d.id}
                    className="p-3 bg-white dark:bg-slate-900 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {d.brandName || d.genericName}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {[d.genericName, d.strength, d.dosageForm, d.manufacturer]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleLinkAlternative(d.id, 'manual')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 ${
                        isLinked
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-sky-600 hover:text-white'
                      }`}
                    >
                      {isLinked ? 'إلغاء الربط' : 'ربط يدوياً'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Bottom Sticky-free Save Bar */}
      <div className="flex items-center justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          className="px-5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          إلغاء
        </button>
        <button
          type="submit"
          disabled={saving}
          className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          <span>
            {saving
              ? 'جاري الحفظ...'
              : smartDraft
                ? 'مراجعة وحفظ الدواء'
                : 'حفظ بيانات الدواء'}
          </span>
        </button>
      </div>

      <CameraCaptureModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={handleCameraCaptured}
        onCaptureEnhanced={handleCameraEnhancedCaptured}
      />

      <BarcodeScannerModal
        open={barcodeModalOpen}
        mode="assign"
        drugs={allDrugs}
        editingDrugId={editingDrug?.id}
        onClose={() => setBarcodeModalOpen(false)}
        onAssignBarcode={(code) => {
          if (barcodeScannerTarget === 'extra') {
            setExtraBarcodePanelOpen(true);
            setNewExtraCode(code);
            setExtraBarcodeError('');
          } else {
            setBarcode(code);
          }
        }}
        onSelectDrug={onOpenExistingDrug}
      />

      <ImageLightboxModal
        images={lightboxImages}
        initialIndex={previewIdx ?? 0}
        open={previewIdx !== null}
        onClose={() => setPreviewIdx(null)}
      />

      <DrugImageStudioModal
        open={studioOpen}
        drugName={brandName || genericName || undefined}
        initialImages={studioSourceImages}
        initialIndex={studioStartIndex}
        onClose={() => setStudioOpen(false)}
        onSaveEnhanced={handleStudioSaved}
      />

      <DrugImportFromExistingModal
        open={importModalOpen}
        drugs={allDrugs}
        categories={categories}
        excludeDrugId={editingDrug?.id}
        onClose={() => setImportModalOpen(false)}
        onImport={handleImportFromExistingDrug}
      />

      <DrugAiCompletionModal
        open={aiCompletionOpen}
        drug={{
          id: editingDrug?.id,
          brandName,
          genericName,
          barcode,
          categoryId,
          ingredients: ingredients.filter((i) => i.name.trim()),
          fullComposition,
          excipients,
          dosageForm,
          strength,
          packSize,
          dosage,
          adultDose,
          pediatricDose,
          weightBasedDose,
          geriatricDose,
          renalDose,
          hepaticDose,
          dosingFrequency,
          treatmentDuration,
          maxDose,
          administration,
          administrationInstructions,
          overdoseManagement,
          indications,
          mechanismOfAction,
          pharmacodynamics,
          pharmacokinetics,
          contraindications,
          warningsAndPrecautions,
          sideEffects,
          adverseReactions,
          pregnancy,
          lactation,
          pediatricUse,
          geriatricUse,
          renalImpairment,
          hepaticImpairment,
          overdose,
          monitoringParameters,
          interactions,
          manufacturer,
          marketingCompany,
          countryOfOrigin,
          registrationNumber,
          price,
          imagesCount: images.length,
        }}
        categories={categories}
        onClose={() => setAiCompletionOpen(false)}
        onApplySuggestions={async ({ suggestions, sources, addReferences }) => {
          commitPendingUndoCheckpoint();
          const applyStringIfEmpty = (
            currentVal: string,
            setter: (v: string) => void,
            sug?: ApprovedFieldSuggestion
          ) => {
            if (!sug || hasRichTextContent(currentVal) || !sug.value.trim()) return false;
            setter(sug.value.trim());
            return true;
          };

          const sugMap = new Map(suggestions.map((s) => [s.fieldKey, s]));
          const nextProvenance: Record<string, FieldProvenance> = { ...fieldProvenance };
          const nextReview = new Set(reviewFields);

          const markApplied = (fieldKey: string, sug: ApprovedFieldSuggestion) => {
            nextProvenance[fieldKey] = {
              origin: 'external',
              sourceName: sug.sourceName,
              sourceUrl: sug.sourceUrl,
              needsReview: true,
            };
            nextReview.add(fieldKey);
          };

          const stringFieldMap: Array<[string, string, (v: string) => void, boolean?, boolean?]> = [
            ['genericName', genericName, (v) => setGenericName(capitalizeFirstLetter(v))],
            ['brandName', brandName, (v) => setBrandName(capitalizeFirstLetter(v))],
            ['dosageForm', dosageForm, setDosageForm],
            ['strength', strength, setStrength],
            ['packSize', packSize, setPackSize],
            ['fullComposition', fullComposition, setFullComposition],
            ['excipients', excipients, setExcipients],
            ['dosage', dosage, setDosage],
            ['administration', administration, setAdministration],
            ['adultDose', adultDose, setAdultDose, true, false],
            ['pediatricDose', pediatricDose, setPediatricDose, true, false],
            ['weightBasedDose', weightBasedDose, setWeightBasedDose, true, false],
            ['geriatricDose', geriatricDose, setGeriatricDose, true, false],
            ['renalDose', renalDose, setRenalDose, true, false],
            ['hepaticDose', hepaticDose, setHepaticDose, true, false],
            ['dosingFrequency', dosingFrequency, setDosingFrequency, true, false],
            ['treatmentDuration', treatmentDuration, setTreatmentDuration, true, false],
            ['maxDose', maxDose, setMaxDose, true, false],
            ['administrationInstructions', administrationInstructions, setAdministrationInstructions, true, false],
            ['overdoseManagement', overdoseManagement, setOverdoseManagement, true, false],
            ['mechanismOfAction', mechanismOfAction, setMechanismOfAction],
            ['indications', indications, setIndications],
            ['contraindications', contraindications, setContraindications],
            ['sideEffects', sideEffects, setSideEffects],
            ['pharmacodynamics', pharmacodynamics, setPharmacodynamics, false, true],
            ['pharmacokinetics', pharmacokinetics, setPharmacokinetics, false, true],
            ['warningsAndPrecautions', warningsAndPrecautions, setWarningsAndPrecautions, false, true],
            ['adverseReactions', adverseReactions, setAdverseReactions, false, true],
            ['pregnancy', pregnancy, setPregnancy, false, true],
            ['lactation', lactation, setLactation, false, true],
            ['pediatricUse', pediatricUse, setPediatricUse, false, true],
            ['geriatricUse', geriatricUse, setGeriatricUse, false, true],
            ['renalImpairment', renalImpairment, setRenalImpairment, false, true],
            ['hepaticImpairment', hepaticImpairment, setHepaticImpairment, false, true],
            ['overdose', overdose, setOverdose, false, true],
            ['monitoringParameters', monitoringParameters, setMonitoringParameters, false, true],
            ['manufacturer', manufacturer, setManufacturer],
            ['marketingCompany', marketingCompany, setMarketingCompany],
            ['countryOfOrigin', countryOfOrigin, setCountryOfOrigin],
            ['registrationNumber', registrationNumber, setRegistrationNumber],
          ];

          for (const [key, curr, setter, openExtDosage, openExtClin] of stringFieldMap) {
            const sug = sugMap.get(key);
            if (applyStringIfEmpty(curr, setter, sug) && sug) {
              markApplied(key, sug);
              if (openExtDosage) setShowExtendedDosage(true);
              if (openExtClin) setShowExtendedClinical(true);
            }
          }

          const priceSug = sugMap.get('price');
          if (priceSug && !price.trim() && priceSug.value.trim()) {
            setPrice(priceSug.value.trim());
            if (!currency.trim()) {
              setCurrency(getCountryMarketByCode(activeCountryCode).currency);
            }
            markApplied('price', priceSug);
          }

          const catSug = sugMap.get('categoryId');
          if (catSug && !categoryId && catSug.value.trim()) {
            setCategoryId(catSug.value.trim());
            markApplied('categoryId', catSug);
          }

          const ingSug = sugMap.get('ingredients');
          if (ingSug && !ingredients.some((i) => i.name.trim())) {
            const parsedIngs = parseProposedIngredients(ingSug.value).map((i) => ({
              id: i.id,
              name: i.name,
              strength: i.strength,
              unit: i.unit || '',
              percentage: '',
            }));
            if (parsedIngs.length > 0) {
              setIngredients(parsedIngs);
              markApplied('ingredients', ingSug);
            }
          }

          const ixSug = sugMap.get('interactions');
          if (ixSug && interactions.length === 0) {
            const parsedIx = parseProposedInteractions(
              ixSug.value,
              ixSug.sourceName,
              ixSug.sourceUrl
            ).map((ix) => ({
              id: ix.id || generateId(),
              interactingSubstance: ix.interactingSubstance,
              severity: ix.severity,
              description: ix.description,
              mechanism: ix.mechanism || '',
              effect: ix.effect || '',
              recommendation: ix.recommendation || '',
              sourceName: ix.sourceName || ixSug.sourceName,
              sourceUrl: ix.sourceUrl || ixSug.sourceUrl,
            }));
            if (parsedIx.length > 0) {
              setInteractions(parsedIx);
              markApplied('interactions', ixSug);
            }
          }

          setFieldProvenance(nextProvenance);
          setReviewFields(Array.from(nextReview));

          if (addReferences && sources.length > 0) {
            setPendingCompletionRefs((prev) => {
              const seen = new Set(prev.map((p) => p.url));
              const additions = sources.filter((s) => s.url && !seen.has(s.url));
              return [...prev, ...additions];
            });
          }

          setImportSuccessNotice(
            `تم استكمال ${suggestions.length} حقل ناقص بالذكاء الاصطناعي ومراجعتها جاهزة للحفظ.`
          );
        }}
      />

      {duplicateDrugMatch && duplicateMatchKey !== dismissedDuplicateKey && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-4 right-4 left-4 sm:left-auto z-40 sm:max-w-md rounded-2xl border-2 bg-white dark:bg-slate-900 shadow-2xl p-3.5 flex items-start gap-2.5 ${
            isCrossCategoryDuplicateMatch
              ? 'border-sky-300 dark:border-sky-700'
              : duplicateDrugMatch.tier === 'needs_review'
                ? 'border-amber-300 dark:border-amber-700'
                : 'border-rose-300 dark:border-rose-700'
          }`}
        >
          {isCrossCategoryDuplicateMatch ? (
            <Info className="w-5 h-5 shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" />
          ) : (
            <BellRing
              className={`w-5 h-5 shrink-0 mt-0.5 ${
                duplicateDrugMatch.tier === 'needs_review'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            />
          )}
          <div className="min-w-0 flex-1 text-xs space-y-1.5">
            <div
              className={`font-bold ${
                isCrossCategoryDuplicateMatch
                  ? 'text-sky-800 dark:text-sky-300'
                  : duplicateDrugMatch.tier === 'needs_review'
                    ? 'text-amber-800 dark:text-amber-300'
                    : 'text-rose-800 dark:text-rose-300'
              }`}
            >
              {isCrossCategoryDuplicateMatch
                ? 'هذا الدواء موجود في تصنيف آخر'
                : duplicateDrugMatch.tier === 'confirmed_duplicate'
                  ? 'تنبيه: هذا الدواء موجود مسبقاً!'
                  : 'تنبيه: تشابه يحتاج إلى مراجعة'}
            </div>
            <div className="text-slate-700 dark:text-slate-200 truncate">
              {duplicateDrugMatch.drug.brandName || duplicateDrugMatch.drug.genericName}
              {duplicateDrugMatch.drug.strength ? ` — ${duplicateDrugMatch.drug.strength}` : ''}
            </div>
            {isCrossCategoryDuplicateMatch && (
              <div className="text-[11px] text-sky-800 dark:text-sky-300 leading-snug">
                الحالي: {buildCategoryPathLabel(duplicateDrugMatch.drug.categoryId, categories)}
                <br />
                الجديد: {buildCategoryPathLabel(categoryId, categories)}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {isCrossCategoryDuplicateMatch && (
                <button
                  type="button"
                  disabled={cloningCopy}
                  onClick={() => handleCloneMatchedToCategory(duplicateDrugMatch.drug.id, categoryId)}
                  className="px-3 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-[11px] font-bold"
                >
                  {cloningCopy ? 'جاري النسخ...' : 'نسخ كامل للتصنيف الجديد'}
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenExistingDrug(duplicateDrugMatch.drug.id)}
                className={`px-3 py-1 rounded-lg text-white text-[11px] font-semibold ${
                  isCrossCategoryDuplicateMatch
                    ? 'bg-sky-700/85 hover:bg-sky-800'
                    : duplicateDrugMatch.tier === 'needs_review'
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                فتح الدواء الموجود
              </button>
              {duplicateDrugMatch.evaluation && (
                <button
                  type="button"
                  onClick={() => {
                    setConflictVerification(null);
                    setConflictPreviewEvaluation(duplicateDrugMatch.evaluation || null);
                    setConflictModalOpen(true);
                  }}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                >
                  مقارنة تفصيلية
                </button>
              )}
              <button
                type="button"
                onClick={() => setDismissedDuplicateKey(duplicateMatchKey)}
                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300"
              >
                إخفاء التنبيه
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDismissedDuplicateKey(duplicateMatchKey)}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            aria-label="إغلاق التنبيه"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <DrugConflictModal
        isOpen={conflictModalOpen}
        evaluation={conflictVerification?.evaluation || conflictPreviewEvaluation}
        clarityWarningAr={conflictVerification?.clarityWarningAr}
        categories={categories}
        targetCategoryId={categoryId}
        onCloneToCategory={!editingDrug ? handleCloneMatchedToCategory : undefined}
        cloning={cloningCopy}
        confirmingSave={saving}
        onClose={() => {
          const activeVer = conflictVerification;
          setConflictModalOpen(false);
          if (activeVer) {
            void releaseServerIntakeLockClient(activeVer.lockToken, false);
            void recordConflictOutcomeDecision({
              localAuditId: activeVer.localAuditId,
              serverAuditId: activeVer.serverAuditId,
              auditStatus: 'cancelled',
              resolutionNote: 'تم إلغاء الإدخال من نافذة مراجعة التعارض',
            });
            setConflictVerification(null);
          }
          setConflictPreviewEvaluation(null);
        }}
        onOpenExistingDrug={(drugId) => {
          const activeVer = conflictVerification;
          setConflictModalOpen(false);
          if (activeVer) {
            void releaseServerIntakeLockClient(activeVer.lockToken, false);
            void recordConflictOutcomeDecision({
              localAuditId: activeVer.localAuditId,
              serverAuditId: activeVer.serverAuditId,
              auditStatus: 'opened_existing',
              resolutionNote: 'تم فتح الدواء الموجود بدلاً من إضافة سجل مكرر',
            });
            setConflictVerification(null);
          }
          setConflictPreviewEvaluation(null);
          onOpenExistingDrug(drugId);
        }}
        onConfirmProceed={
          (conflictVerification?.evaluation || conflictPreviewEvaluation)?.status === 'needs_review'
            ? () => {
                const activeVer = conflictVerification;
                setAllowDuplicateSaveOverride(true);
                setConflictModalOpen(false);
                if (activeVer) {
                  void recordConflictOutcomeDecision({
                    localAuditId: activeVer.localAuditId,
                    serverAuditId: activeVer.serverAuditId,
                    auditStatus: 'confirmed_distinct',
                    resolutionNote: 'تم تأكيد الاختلافات وحفظ الدواء كصنف مستقل',
                  });
                  setConflictVerification(null);
                  setConflictPreviewEvaluation(null);
                  void executeSaveDrug(true, activeVer);
                } else {
                  setConflictPreviewEvaluation(null);
                }
              }
            : undefined
        }
      />

      <DrugConflictLogModal
        isOpen={conflictLogOpen}
        onClose={() => setConflictLogOpen(false)}
        onOpenExistingDrug={onOpenExistingDrug}
      />
    </form>
  );
};

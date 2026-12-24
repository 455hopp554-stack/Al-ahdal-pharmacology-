import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Barcode,
  BookOpen,
  Box,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Cpu,
  Edit3,
  ExternalLink,
  FileUp,
  FlaskConical,
  GitCompare,
  Globe,
  ImagePlus,
  Languages,
  Loader2,
  PenLine,
  Pill,
  Play,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Utensils,
  Wand2,
  X,
} from 'lucide-react';
import type { Category, DrugFull, ImageCategory } from '../types/pharmacology';
import {
  DRUG_FIELD_ARABIC_LABELS,
  MISSING_FIELD_LABEL,
  type AiEnginePreference,
  type FreeAiRouterSnapshot,
  type FreeProviderId,
  type ProviderHealthStatus,
  type RoutingStrategy,
  type SingleProviderTestResult,
  type SmartAnalysisStage,
  type SmartBatchImportAnalysisResult,
  type SmartCapturedImage,
  type SmartDrugDraft,
  type SmartRecognitionMode,
} from '../types/smartEntry';
import { capitalizeFirstLetter, generateId } from '../db/database';
import { useConfirmDelete } from './DoubleConfirmDeleteProvider';
import { barcodesMatch, type ParsedGS1Data } from '../utils/gs1Parser';
import {
  analyzeBarcodeWithAi,
  analyzeDocumentWithAi,
  analyzeDrugImagesWithAi,
  deduplicateCapturedImages,
  fetchAutoProductImages,
  fetchFreeAiProvidersStatus,
  importedCandidateToSmartDraft,
  parsePastedContentWithAi,
  prepareImageForAi,
  readAndValidateImageBlob,
  researchGenericDrugWithAi,
  retryMissingFieldsWithAi,
  SmartAiRequestError,
  testSingleAiProvider,
  updateFreeAiRoutingSettings,
  type SmartQuotaScope,
} from '../utils/smartDrugAi';
import { extractPdfForAiAnalysis } from '../utils/pdfExtractor';
import { SmartBatchImportReview } from './SmartBatchImportReview';
import { evaluateDrugProfileCompleteness } from '../utils/drugProfileCompleteness';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { unlockScannerAudio } from '../utils/barcodeAudio';
import { CameraCaptureModal, type CameraCaptureEnhancedPayload } from './CameraCaptureModal';
import {
  DrugImageStudioModal,
  type StudioSavePayload,
  type StudioSourceImage,
} from './DrugImageStudioModal';
import { BlobImage } from './BlobImage';
import { IMAGE_CATEGORY_LABELS } from './ImageLightboxModal';
import { autoIsolateCartonImage, revokeStudioResultUrls } from '../utils/imageStudioEngine';
import { findDuplicateDrugMatch } from '../utils/drugDeduplication';
import { comparePackagingImagesWithExisting } from '../utils/drugConflictClient';
import type {
  DrugConflictEvaluationResult,
  PackagingImageMatchAdvisory,
} from '../../shared/drugConflictEngine';
import { DrugConflictModal } from './DrugConflictModal';
import {
  loadDraftImages,
  loadSmartEntryDraft,
  saveDraftImages,
  saveSmartEntryDraft,
} from '../utils/appSessionPersistence';

type ModalStep =
  | 'choose'
  | 'photos'
  | 'paste-input'
  | 'batch-review'
  | 'analyzing'
  | 'duplicate-barcode'
  | 'error-or-unclear'
  | 'preview';

const IMAGE_ANALYSIS_STAGES: Array<{ id: SmartAnalysisStage; label: string }> = [
  { id: 'selected', label: 'تم اختيار الصورة بنجاح' },
  { id: 'loading', label: 'جارٍ تحميل الصورة' },
  { id: 'analyzing', label: 'جارٍ تحليل صورة الدواء بالذكاء الاصطناعي' },
  { id: 'extracting', label: 'جارٍ استخراج المعلومات' },
  { id: 'completed', label: 'اكتمل التحليل، راجع البيانات' },
];

export interface SmartEntryApplyPayload {
  draft: SmartDrugDraft;
  mergePolicy: 'fill-empty' | 'overwrite';
}

interface SmartDrugEntryModalProps {
  open: boolean;
  drugs: DrugFull[];
  categories?: Category[];
  hasExistingManualInput?: boolean;
  initialBarcode?: string | null;
  onClose: () => void;
  onApplyDraft: (payload: SmartEntryApplyPayload) => void;
  onOpenExistingDrug: (drugId: string) => void;
  onFallbackManual: (options?: { barcode?: string; images?: SmartCapturedImage[] }) => void;
  onDataChanged?: () => Promise<void> | void;
}

const CONFIDENCE_STYLES = {
  high: {
    label: 'ثقة عالية',
    badge:
      'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  },
  medium: {
    label: 'ثقة متوسطة — يُنصح بالمراجعة',
    badge:
      'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  },
  low: {
    label: 'ثقة منخفضة — مراجعة دقيقة مطلوبة',
    badge:
      'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800',
  },
};

function formatArabicDuration(totalSeconds: number): string {
  const sec = Math.max(1, Math.round(totalSeconds));
  const hours = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const remSec = sec % 60;
  if (hours > 0) {
    return mins > 0 ? `${hours} ساعة و${mins} دقيقة` : `${hours} ساعة`;
  }
  if (mins > 0) {
    return remSec > 0 ? `${mins} دقيقة و${remSec} ثانية` : `${mins} دقيقة`;
  }
  return `${remSec} ثانية`;
}

function sanitizeSafeHref(rawUrl?: string): string {
  if (!rawUrl) return '';
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

function buildImagesFingerprint(
  imgs: SmartCapturedImage[],
  hintBarcode: string,
  includeClinical: boolean,
  enginePref: AiEnginePreference = 'auto'
): string {
  const imgSig = imgs
    .map(
      (i) =>
        `${i.mimeType}:${i.blob.size}:${(i.previewDataUrl || '').slice(-48)}:${i.category}:${i.caption}`
    )
    .join('|');
  return `${imgSig}#hint=${hintBarcode}#clin=${includeClinical}#eng=${enginePref}`;
}

export const SmartDrugEntryModal: React.FC<SmartDrugEntryModalProps> = ({
  open,
  drugs,
  categories = [],
  hasExistingManualInput = false,
  initialBarcode = null,
  onClose,
  onApplyDraft,
  onOpenExistingDrug,
  onFallbackManual,
  onDataChanged,
}) => {
  const [initialSavedSmart] = useState(() => (open ? loadSmartEntryDraft() : null));
  const [step, setStep] = useState<ModalStep>(() => {
    if (!initialSavedSmart) return 'choose';
    if (initialSavedSmart.step === 'analyzing') {
      return initialSavedSmart.draft ? 'preview' : 'choose';
    }
    return initialSavedSmart.step;
  });
  const [mode, setMode] = useState<SmartRecognitionMode>(
    () => initialSavedSmart?.mode ?? 'camera'
  );
  const { requestDelete } = useConfirmDelete();
  const [images, setImages] = useState<SmartCapturedImage[]>([]);
  const [hintBarcode, setHintBarcode] = useState(() => initialSavedSmart?.hintBarcode ?? '');
  const [lastScannedParsed, setLastScannedParsed] = useState<ParsedGS1Data | null>(null);
  const [includeClinicalLookup, setIncludeClinicalLookup] = useState(
    () => initialSavedSmart?.includeClinicalLookup ?? true
  );
  const [enginePreference, setEnginePreference] = useState<AiEnginePreference>(() =>
    initialSavedSmart?.enginePreference === 'gemini' ? 'gemini' : 'auto'
  );
  const [preferredModelId, setPreferredModelId] = useState<string | 'auto'>(
    () => initialSavedSmart?.preferredModelId ?? 'auto'
  );
  const [analyzingLabel, setAnalyzingLabel] = useState('');
  const [analysisStage, setAnalysisStage] = useState<SmartAnalysisStage>('selected');
  const [loadingImagesNote, setLoadingImagesNote] = useState('');

  const [duplicateDrug, setDuplicateDrug] = useState<DrugFull | null>(null);
  const [errorKind, setErrorKind] = useState<'unclear' | 'unknown-barcode' | 'network'>(
    () => initialSavedSmart?.errorKind ?? 'network'
  );
  const [errorMessage, setErrorMessage] = useState(
    () => initialSavedSmart?.errorMessage ?? ''
  );
  const [errorMeta, setErrorMeta] = useState<{
    code?: string;
    httpStatus?: number;
    apiStatus?: string;
    quotaScope?: SmartQuotaScope;
    quotaLimit?: string;
    retryAfterSeconds?: number | null;
  } | null>(null);
  const [errorTechnical, setErrorTechnical] = useState('');
  const [copiedTechError, setCopiedTechError] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [isRequestBusy, setIsRequestBusy] = useState(false);

  const handleCopyTechnicalError = async (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    try {
      await navigator.clipboard.writeText(clean);
      setCopiedTechError(true);
      setTimeout(() => setCopiedTechError(false), 1800);
    } catch {
      // Fallback ignored on restricted webviews
    }
  };

  const [draft, setDraft] = useState<SmartDrugDraft | null>(() =>
    initialSavedSmart?.draft ? { ...initialSavedSmart.draft, images: [] } : null
  );
  const [mergePolicy, setMergePolicy] = useState<'fill-empty' | 'overwrite'>(
    () => initialSavedSmart?.mergePolicy ?? 'fill-empty'
  );

  const [barcodeScannerOpen, setBarcodeScannerOpen] = useState(false);
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [isolatingImageId, setIsolatingImageId] = useState<string | null>(null);
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioStartIndex, setStudioStartIndex] = useState(0);
  const [retryingMissing, setRetryingMissing] = useState(false);
  const [retryMissingError, setRetryMissingError] = useState('');
  const [fetchingAutoImages, setFetchingAutoImages] = useState(false);
  const [autoImagesMessage, setAutoImagesMessage] = useState('');
  const [previewLang, setPreviewLang] = useState<'ar' | 'en'>('ar');
  const [genericSearchQuery, setGenericSearchQuery] = useState(
    () => initialSavedSmart?.draft?.genericResearchMeta?.queriedGenericName ?? ''
  );
  const [genericReviewFocus, setGenericReviewFocus] = useState<'summary' | 'all'>('all');
  const [providersOpen, setProvidersOpen] = useState(false);
  const [providersSnapshot, setProvidersSnapshot] = useState<FreeAiRouterSnapshot | null>(null);
  const [providersLoading, setProvidersLoading] = useState(false);
  const [providersError, setProvidersError] = useState('');
  const [testingProviderId, setTestingProviderId] = useState<FreeProviderId | null>(null);
  const [providerTestResults, setProviderTestResults] = useState<
    Partial<Record<FreeProviderId, SingleProviderTestResult>>
  >({});
  const [savingRouting, setSavingRouting] = useState(false);
  const [pastedText, setPastedText] = useState('');
  const [batchResult, setBatchResult] = useState<SmartBatchImportAnalysisResult | null>(null);
  const [batchSuccessSummary, setBatchSuccessSummary] = useState('');
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const docPdfInputRef = useRef<HTMLInputElement | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);
  const isBusyRef = useRef(false);
  const draftCacheRef = useRef<Map<string, SmartDrugDraft>>(new Map());
  const wasOpenRef = useRef(false);
  const smartHydratedRef = useRef(false);
  const consumedInitialSavedRef = useRef(false);
  const initialBarcodeTriggeredRef = useRef<string | null>(null);

  const loadProvidersSnapshot = async (showSpinner = false) => {
    if (showSpinner) setProvidersLoading(true);
    setProvidersError('');
    try {
      const snap = await fetchFreeAiProvidersStatus();
      setProvidersSnapshot(snap);
    } catch (err) {
      setProvidersError(
        err instanceof Error ? err.message : 'تعذر تحديث حالة مزودي الذكاء الاصطناعي.'
      );
    } finally {
      if (showSpinner) setProvidersLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    void loadProvidersSnapshot(false);
  }, [open]);

  const handleTestProvider = async (providerId: FreeProviderId) => {
    if (testingProviderId) return;
    setTestingProviderId(providerId);
    setProvidersError('');
    try {
      const result = await testSingleAiProvider(providerId);
      setProviderTestResults((prev) => ({ ...prev, [providerId]: result }));
      if (!result.ok && result.technicalError) {
        setProvidersError(result.technicalError);
      }
      if (result.snapshot) {
        setProvidersSnapshot(result.snapshot);
      } else {
        await loadProvidersSnapshot(false);
      }
    } catch (err) {
      const tech =
        err instanceof SmartAiRequestError
          ? err.technicalDetails
          : err instanceof Error
            ? `${err.name}: ${err.message}`
            : String(err);
      setProvidersError(tech || 'تعذر اختبار المزود المحدد.');
      const fallbackProvider = providersSnapshot?.providers.find((p) => p.id === providerId) ?? {
        id: providerId,
        nameAr: 'Google Gemini (خادم التطبيق الآمن)',
        nameEn: 'Google Gemini Server API',
        envVarName: 'GEMINI_API_KEY',
        configured: false,
        status: 'error' as const,
        activeModel: providersSnapshot?.modelsCatalog?.[0]?.modelId || 'gemini-3.5-flash-lite',
        visionModel: providersSnapshot?.modelsCatalog?.[0]?.modelId || 'gemini-3.5-flash-lite',
        fallbackModels: [],
        supportsVision: true,
        supportsSearchGrounding: true,
        isFreeTier: true,
        billingTierAr: 'يعمل عبر الخادم الآمن',
        freeTierBadge: 'خادم التطبيق الآمن',
        cooldownRemainingSeconds: 0,
        quota: {
          scope: 'unknown' as const,
          remainingRequests: null,
          limitRequests: null,
          remainingTokens: null,
          limitTokens: null,
          resetAt: null,
          noteAr: '',
        },
        lastLatencyMs: null,
        lastCheckedAt: new Date().toISOString(),
        lastUsedAt: null,
        successCount: 0,
        failoverCount: 1,
        lastError: tech,
      };
      setProviderTestResults((prev) => ({
        ...prev,
        [providerId]: {
          ok: false,
          provider: { ...fallbackProvider, status: 'error', lastError: tech },
          latencyMs: 0,
          messageAr: 'تعذر إتمام اختبار الاتصال بـ Gemini.',
          technicalError: tech,
        },
      }));
    } finally {
      setTestingProviderId(null);
    }
  };

  const handleUpdateRouting = async (opts: {
    routingStrategy?: RoutingStrategy;
    preferredProvider?: FreeProviderId | 'auto';
    preferredModelId?: string | 'auto';
    defaultEnginePreference?: AiEnginePreference;
  }) => {
    if (savingRouting) return;
    setSavingRouting(true);
    setProvidersError('');
    try {
      const snap = await updateFreeAiRoutingSettings(opts);
      setProvidersSnapshot(snap);
      if (opts.defaultEnginePreference) {
        setEnginePreference(opts.defaultEnginePreference);
      }
      if (opts.preferredModelId !== undefined) {
        setPreferredModelId(opts.preferredModelId);
      }
    } catch (err) {
      setProvidersError(
        err instanceof Error ? err.message : 'تعذر حفظ أولوية التوزيع.'
      );
    } finally {
      setSavingRouting(false);
    }
  };

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  useEffect(() => {
    if (open) {
      if (!wasOpenRef.current) {
        if (!initialSavedSmart || consumedInitialSavedRef.current) {
          setMergePolicy(hasExistingManualInput ? 'fill-empty' : 'overwrite');
          smartHydratedRef.current = true;
        } else {
          consumedInitialSavedRef.current = true;
          void loadDraftImages('smart', 'active').then((restoredImgs) => {
            if (restoredImgs && restoredImgs.length > 0) {
              const converted: SmartCapturedImage[] = restoredImgs.map((img) => ({
                id: img.id,
                category: img.category,
                caption: img.caption,
                blob: img.blob,
                mimeType: img.mimeType,
                previewDataUrl: img.previewDataUrl,
              }));
              setImages((prev) => (prev.length > 0 ? prev : converted));
              setDraft((prev) =>
                prev && prev.images.length === 0 ? { ...prev, images: converted } : prev
              );
              setStep((prevStep) =>
                prevStep === 'choose' || prevStep === 'analyzing' ? 'photos' : prevStep
              );
            }
            smartHydratedRef.current = true;
          });
        }
      }
      wasOpenRef.current = true;
      return;
    }

    if (wasOpenRef.current) {
      smartHydratedRef.current = false;
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
      isBusyRef.current = false;
      setIsRequestBusy(false);
      setStep('choose');
      setImages([]);
      setHintBarcode('');
      setLastScannedParsed(null);
      setDuplicateDrug(null);
      setErrorMessage('');
      setErrorMeta(null);
      setCooldownSeconds(0);
      setLoadingImagesNote('');
      setAnalysisStage('selected');
      setDraft(null);
      setBarcodeScannerOpen(false);
      setCameraModalOpen(false);
      setIsolatingImageId(null);
      setStudioOpen(false);
      setStudioStartIndex(0);
      setRetryingMissing(false);
      setRetryMissingError('');
      setFetchingAutoImages(false);
      setAutoImagesMessage('');
      setPreviewLang('ar');
      setGenericSearchQuery('');
      setGenericReviewFocus('all');
      setProvidersOpen(false);
      setProvidersError('');
      setPastedText('');
      setBatchResult(null);
      setBatchSuccessSummary('');
      initialBarcodeTriggeredRef.current = null;
      setMergePolicy(hasExistingManualInput ? 'fill-empty' : 'overwrite');
      wasOpenRef.current = false;
    }
  }, [open, hasExistingManualInput, initialSavedSmart]);

  useEffect(() => {
    if (!open || !initialBarcode?.trim()) return;
    const cleanCode = initialBarcode.trim();
    if (initialBarcodeTriggeredRef.current === cleanCode) return;
    initialBarcodeTriggeredRef.current = cleanCode;
    const matched = drugs.find(
      (d) =>
        (d.barcode && (d.barcode.trim() === cleanCode || barcodesMatch(d.barcode, cleanCode))) ||
        (Array.isArray(d.barcodes) &&
          d.barcodes.some(
            (b) => b.code && (b.code.trim() === cleanCode || barcodesMatch(b.code, cleanCode))
          ))
    );
    if (matched) {
      setHintBarcode(cleanCode);
      setDuplicateDrug(matched);
      setStep('duplicate-barcode');
      return;
    }
    void runBarcodeAnalysis(cleanCode);
  }, [open, initialBarcode]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open || !smartHydratedRef.current) return;
    const draftWithoutImages = draft
      ? (() => {
          const { images: _ignored, ...rest } = draft;
          return rest;
        })()
      : null;
    const persistedStep =
      step === 'paste-input' || step === 'batch-review' ? 'choose' : step;
    saveSmartEntryDraft({
      step: persistedStep,
      mode,
      hintBarcode,
      includeClinicalLookup,
      mergePolicy,
      enginePreference,
      preferredModelId,
      draft: draftWithoutImages,
      errorKind,
      errorMessage,
    });
  }, [
    open,
    step,
    mode,
    hintBarcode,
    includeClinicalLookup,
    mergePolicy,
    enginePreference,
    preferredModelId,
    draft,
    errorKind,
    errorMessage,
  ]);

  useEffect(() => {
    if (!open || !smartHydratedRef.current) return;
    void saveDraftImages(
      'smart',
      'active',
      images.map((img) => ({
        id: img.id,
        category: img.category,
        caption: img.caption,
        blob: img.blob,
        mimeType: img.mimeType,
        previewDataUrl: img.previewDataUrl,
      }))
    );
  }, [open, images]);

  useEffect(() => {
    return () => {
      activeAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const prevBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (window.scrollX !== 0) {
      window.scrollTo({ left: 0 });
    }
    return () => {
      document.body.style.overflow = prevBodyOverflow || '';
    };
  }, [open]);

  const [packagingCheckResult, setPackagingCheckResult] = useState<{
    advisories: PackagingImageMatchAdvisory[];
    clarityWarningAr: string | null;
  } | null>(null);
  const [conflictModalOpen, setConflictModalOpen] = useState(false);

  const draftRef = useRef(draft);
  draftRef.current = draft;

  const packagingImagesKey = useMemo(
    () => (draft?.images ? draft.images.map((im) => im.id).join('|') : ''),
    [draft?.images]
  );
  const effectiveCandidateBarcode = draft?.barcode || hintBarcode;

  useEffect(() => {
    const currentDraft = draftRef.current;
    if (!open || step !== 'preview' || !currentDraft || currentDraft.images.length === 0 || drugs.length === 0) {
      setPackagingCheckResult(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const latest = draftRef.current;
      if (!latest || latest.images.length === 0 || cancelled) return;
      void comparePackagingImagesWithExisting({
        candidateImages: latest.images.map((im) => ({
          mimeType: im.mimeType,
          blob: im.blob,
        })),
        candidateMetadata: {
          barcode: latest.barcode || hintBarcode,
          brandName: latest.brandName,
          genericName: latest.genericName,
          strength: latest.strength,
          dosageForm: latest.dosageForm,
          administration: latest.administration,
          manufacturer: latest.manufacturer,
          fullComposition: latest.fullComposition,
          ingredients: latest.ingredients,
        },
        existingDrugs: drugs,
      }).then((res) => {
        if (!cancelled) {
          setPackagingCheckResult(res);
        }
      });
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, step, packagingImagesKey, effectiveCandidateBarcode, hintBarcode, drugs]);

  const previewDuplicateMatch = useMemo(() => {
    if (!draft) return null;
    return findDuplicateDrugMatch(
      {
        barcode: draft.barcode || hintBarcode,
        brandName: draft.brandName,
        genericName: draft.genericName,
        strength: draft.strength,
        dosageForm: draft.dosageForm,
        administration: draft.administration,
        manufacturer: draft.manufacturer,
        fullComposition: draft.fullComposition,
        ingredients: draft.ingredients,
      },
      drugs
    );
  }, [draft, hintBarcode, drugs]);

  const previewEvaluationWithPackaging = useMemo<DrugConflictEvaluationResult<DrugFull> | null>(() => {
    if (!previewDuplicateMatch?.evaluation) return null;
    return {
      ...previewDuplicateMatch.evaluation,
      packagingAdvisories: packagingCheckResult?.advisories || [],
    };
  }, [previewDuplicateMatch, packagingCheckResult]);

  const localAlternativeMatches = useMemo(() => {
    if (!draft || draft.recognitionMode !== 'generic_search') {
      return { exactMatches: [] as DrugFull[], sameIngredientMatches: [] as DrugFull[] };
    }
    const targetTerms = new Set(
      [
        draft.genericName,
        draft.genericResearchMeta?.canonicalEnglishName,
        draft.genericResearchMeta?.queriedGenericName,
        ...(draft.ingredients || []).map((i) => i.name),
      ]
        .map((s) => (s || '').trim().toLowerCase())
        .filter((s) => s.length >= 2)
    );
    if (targetTerms.size === 0) {
      return { exactMatches: [] as DrugFull[], sameIngredientMatches: [] as DrugFull[] };
    }
    const normStrength = (draft.strength || '').trim().toLowerCase();
    const normForm = (draft.dosageForm || '').trim().toLowerCase();

    const exactMatches: DrugFull[] = [];
    const sameIngredientMatches: DrugFull[] = [];

    for (const d of drugs) {
      const drugTerms = [
        d.genericName,
        ...(d.ingredients || []).map((i) => i.name),
      ]
        .map((s) => (s || '').trim().toLowerCase())
        .filter(Boolean);

      const sharesIngredient = drugTerms.some((dt) =>
        Array.from(targetTerms).some((tt) => dt === tt || dt.includes(tt) || tt.includes(dt))
      );
      if (!sharesIngredient) continue;

      const dStrength = (d.strength || '').trim().toLowerCase();
      const dForm = (d.dosageForm || '').trim().toLowerCase();
      const strengthMatch = Boolean(normStrength && dStrength && (normStrength.includes(dStrength) || dStrength.includes(normStrength)));
      const formMatch = Boolean(normForm && dForm && (normForm.includes(dForm) || dForm.includes(normForm)));

      if (strengthMatch && formMatch) {
        exactMatches.push(d);
      } else {
        sameIngredientMatches.push(d);
      }
    }
    return {
      exactMatches: exactMatches.slice(0, 8),
      sameIngredientMatches: sameIngredientMatches.slice(0, 8),
    };
  }, [draft, drugs]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !barcodeScannerOpen &&
        !cameraModalOpen &&
        !studioOpen &&
        !conflictModalOpen
      ) {
        activeAbortRef.current?.abort();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, barcodeScannerOpen, cameraModalOpen, studioOpen, conflictModalOpen, onClose]);

  const [editingPreviewKey, setEditingPreviewKey] = useState<keyof SmartDrugDraft | null>(null);
  const [editingPreviewValue, setEditingPreviewValue] = useState('');

  if (!open) return null;

  const appendImageBlobs = (
    blobs: Array<{
      blob: Blob;
      mimeType?: string;
      previewDataUrl?: string;
      caption?: string;
      category?: ImageCategory;
    }>,
    nextMode: SmartRecognitionMode,
    targetStep: ModalStep = 'photos'
  ): SmartCapturedImage[] => {
    setMode(nextMode);
    const additions: SmartCapturedImage[] = blobs.map((item, idx) => ({
      id: generateId(),
      category: item.category ?? (images.length === 0 && idx === 0 ? 'carton_front' : 'other'),
      caption: item.caption ?? (images.length === 0 && idx === 0 ? 'واجهة العبوة الأمامية' : ''),
      blob: item.blob,
      mimeType: item.mimeType || item.blob.type || 'image/jpeg',
      previewDataUrl: item.previewDataUrl,
    }));
    const merged = deduplicateCapturedImages(images, additions);
    setImages(merged);
    if (targetStep) {
      setStep(targetStep);
    }
    return merged;
  };

  const runImageAnalysis = async (
    currentImages = images,
    overrideMode?: SmartRecognitionMode,
    options?: { forceRefresh?: boolean }
  ) => {
    if (currentImages.length === 0) return;
    if (isBusyRef.current) return;

    const imagesForAi = currentImages.slice(0, 12);
    const effectiveMode = overrideMode || mode;
    const cacheKey = `${buildImagesFingerprint(imagesForAi, hintBarcode, includeClinicalLookup, enginePreference)}#mdl=${preferredModelId}#cats=${categories.length}`;
    if (!options?.forceRefresh) {
      const cachedDraft = draftCacheRef.current.get(cacheKey);
      if (cachedDraft) {
        setDraft({ ...cachedDraft, images: currentImages });
        setErrorMessage('');
        setErrorMeta(null);
        setErrorTechnical('');
        setStep('preview');
        return;
      }
    }

    isBusyRef.current = true;
    setIsRequestBusy(true);
    activeAbortRef.current?.abort();
    const controller = new AbortController();
    activeAbortRef.current = controller;

    setErrorMessage('');
    setErrorMeta(null);
    setErrorTechnical('');
    setAnalysisStage('analyzing');
    setAnalyzingLabel(
      includeClinicalLookup
        ? 'جارٍ تحليل صور الدواء بالذكاء الاصطناعي وبناء الملف الدوائي الكامل...'
        : 'جارٍ تحليل صور الدواء بالذكاء الاصطناعي واستخراج النصوص...'
    );
    setStep('analyzing');

    try {
      const outcome = await analyzeDrugImagesWithAi(imagesForAi, effectiveMode, {
        hintBarcode,
        includeClinicalLookup,
        categories,
        enginePreference,
        preferredModelId,
        signal: controller.signal,
        onStageChange: (stage) => {
          setAnalysisStage(stage);
          if (stage === 'analyzing') {
            setAnalyzingLabel('جارٍ تحليل صور الدواء بالذكاء الاصطناعي...');
          } else if (stage === 'extracting') {
            setAnalyzingLabel('جارٍ استخراج البيانات السريرية والتصنيف والمصادر...');
          } else if (stage === 'completed') {
            setAnalyzingLabel('اكتمل التحليل، راجع البيانات');
          }
        },
        onRateLimitWait: (seconds) => {
          setAnalyzingLabel(
            `الخدمة مشغولة مؤقتاً — ستتم إعادة المحاولة تلقائياً خلال ${seconds} ثوانٍ...`
          );
        },
      });

      if (controller.signal.aborted) return;

      if (outcome.kind === 'unclear') {
        setErrorKind('unclear');
        setErrorMessage(outcome.message);
        setErrorMeta(null);
        setStep('error-or-unclear');
        return;
      }

      const fullDraft: SmartDrugDraft = {
        ...outcome.draft,
        brandName: capitalizeFirstLetter(outcome.draft.brandName || ''),
        genericName: capitalizeFirstLetter(outcome.draft.genericName || ''),
        ingredients: outcome.draft.ingredients.map((i) => ({
          ...i,
          name: capitalizeFirstLetter(i.name || ''),
        })),
        categorySuggestion: outcome.draft.categorySuggestion
          ? {
              ...outcome.draft.categorySuggestion,
              suggestedMainAr: capitalizeFirstLetter(outcome.draft.categorySuggestion.suggestedMainAr || ''),
              suggestedMainEn: capitalizeFirstLetter(outcome.draft.categorySuggestion.suggestedMainEn || ''),
              suggestedSubAr: capitalizeFirstLetter(outcome.draft.categorySuggestion.suggestedSubAr || ''),
              suggestedSubEn: capitalizeFirstLetter(outcome.draft.categorySuggestion.suggestedSubEn || ''),
              suggestedNestedAr: capitalizeFirstLetter(outcome.draft.categorySuggestion.suggestedNestedAr || ''),
              suggestedNestedEn: capitalizeFirstLetter(outcome.draft.categorySuggestion.suggestedNestedEn || ''),
            }
          : null,
        images: currentImages.map((orig, idx) => {
          const aiImg = outcome.draft.images[idx];
          return aiImg ? { ...orig, category: aiImg.category } : orig;
        }),
      };

      draftCacheRef.current.set(cacheKey, fullDraft);
      setCooldownSeconds(0);
      setDraft(fullDraft);
      setStep('preview');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setErrorKind('network');
      if (err instanceof SmartAiRequestError) {
        setErrorMessage(err.message);
        setErrorTechnical(err.technicalDetails || err.message);
        setErrorMeta({
          code: err.code,
          httpStatus: err.httpStatus,
          apiStatus: err.apiStatus,
          quotaScope: err.quotaScope,
          quotaLimit: err.quotaLimit,
          retryAfterSeconds: err.retryAfterSeconds,
        });
        if (err.httpStatus === 429 && err.quotaScope !== 'daily_exhausted') {
          setCooldownSeconds(Math.min(120, Math.max(5, err.retryAfterSeconds ?? 30)));
        }
      } else {
        setErrorMeta(null);
        const msg =
          err instanceof Error
            ? err.message
            : 'تعذر تحليل الصور. تم الاحتفاظ بالصور لتتمكن من إعادة المحاولة.';
        setErrorMessage(msg);
        setErrorTechnical(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
      }
      setStep('error-or-unclear');
    } finally {
      if (activeAbortRef.current === controller) {
        activeAbortRef.current = null;
      }
      isBusyRef.current = false;
      setIsRequestBusy(false);
    }
  };

  const handlePickedFiles = async (
    fileList: File[],
    nextMode: SmartRecognitionMode,
    autoAnalyze: boolean
  ) => {
    if (fileList.length === 0) return;

    const filesToProcess = fileList;
    const baseImages = images;

    setMode(nextMode);
    setErrorMessage('');
    setAnalysisStage('selected');
    setAnalyzingLabel('تم اختيار الصورة بنجاح — جارٍ التحضير للتحميل...');
    setLoadingImagesNote(`تم اختيار ${filesToProcess.length} صورة بنجاح`);
    setStep('analyzing');

    // Brief micro-tick so Stage 1 ("تم اختيار الصورة بنجاح") renders cleanly before FileReader
    await new Promise((resolve) => setTimeout(resolve, 60));

    setAnalysisStage('loading');
    setAnalyzingLabel('جارٍ تحميل الصورة وقراءتها من ذاكرة الجهاز...');

    const loadedAssets: SmartCapturedImage[] = [];
    const loadErrors: string[] = [];

    for (let i = 0; i < filesToProcess.length; i++) {
      const f = filesToProcess[i];
      try {
        const asset = await readAndValidateImageBlob(f, f.name);
        loadedAssets.push({
          id: generateId(),
          category: baseImages.length === 0 && i === 0 ? 'carton_front' : 'other',
          caption: baseImages.length === 0 && i === 0 ? 'واجهة العبوة الأمامية' : '',
          blob: asset.blob,
          mimeType: asset.mimeType,
          previewDataUrl: asset.previewDataUrl,
        });
      } catch (err) {
        loadErrors.push(
          err instanceof Error ? err.message : `تعذر قراءة الصورة "${f.name || i + 1}".`
        );
      }
    }

    setLoadingImagesNote('');

    if (loadedAssets.length === 0) {
      setErrorKind('network');
      setErrorMessage(
        loadErrors[0] ||
          'تعذر قراءة الصورة المختارة. تأكد من أن الملف صورة صالحة بصيغة JPG أو PNG أو WEBP.'
      );
      setStep('error-or-unclear');
      return;
    }

    const updatedImages = deduplicateCapturedImages(baseImages, loadedAssets);
    setImages(updatedImages);

    if (!autoAnalyze) {
      if (loadErrors.length > 0) {
        setErrorMessage(loadErrors[0]);
      }
      setStep('photos');
      return;
    }

    await runImageAnalysis(updatedImages, nextMode);
  };

  const handleGallerySelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (selectedFiles.length === 0) return;
    // If adding extra photos from staging screen ('photos'), let user review/caption or click analyze;
    // from 'choose', 'error-or-unclear', or 'preview' (adding another photo), show preview & analyze automatically!
    const shouldAutoAnalyze = step !== 'photos';
    void handlePickedFiles(selectedFiles, 'gallery', shouldAutoAnalyze);
  };

  const handleNativeCameraSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (selectedFiles.length === 0) return;
    const shouldAutoAnalyze = step !== 'photos';
    void handlePickedFiles(selectedFiles, 'camera', shouldAutoAnalyze);
  };

  const handleCameraCaptured = async (blob: Blob) => {
    try {
      const asset = await readAndValidateImageBlob(blob, 'camera-capture.jpg');
      appendImageBlobs(
        [
          {
            blob: asset.blob,
            mimeType: asset.mimeType,
            previewDataUrl: asset.previewDataUrl,
          },
        ],
        'camera',
        'photos'
      );
    } catch {
      appendImageBlobs([{ blob }], 'camera', 'photos');
    }
  };

  const handleCameraEnhancedCaptured = async (payload: CameraCaptureEnhancedPayload) => {
    const modeCaptionMap: Record<CameraCaptureEnhancedPayload['mode'], string> = {
      box3d: 'صورة كرتون 3D معزولة الخلفية',
      cutout: 'كرتون مفرّغ الخلفية (PNG)',
      enhanced: 'صورة استوديو مسطّحة محسّنة',
      original: images.length === 0 ? 'واجهة العبوة الأمامية' : '',
    };
    const additions: Array<{
      blob: Blob;
      mimeType?: string;
      previewDataUrl?: string;
      caption?: string;
      category?: ImageCategory;
    }> = [];

    if (payload.originalBlob) {
      try {
        const origAsset = await readAndValidateImageBlob(payload.originalBlob, 'camera-original.jpg');
        additions.push({
          blob: origAsset.blob,
          mimeType: origAsset.mimeType,
          previewDataUrl: origAsset.previewDataUrl,
          category: images.length === 0 ? 'carton_front' : 'other',
          caption: 'الصورة الأصلية من الكاميرا',
        });
      } catch {
        additions.push({
          blob: payload.originalBlob,
          category: images.length === 0 ? 'carton_front' : 'other',
          caption: 'الصورة الأصلية من الكاميرا',
        });
      }
    }

    const mainCategory: ImageCategory =
      payload.mode === 'original'
        ? images.length === 0 && additions.length === 0
          ? 'carton_front'
          : 'other'
        : 'enhanced';

    try {
      const asset = await readAndValidateImageBlob(
        payload.blob,
        payload.mode === 'cutout' ? 'carton-cutout.png' : 'carton-3d.jpg'
      );
      additions.push({
        blob: asset.blob,
        mimeType: asset.mimeType,
        previewDataUrl: asset.previewDataUrl,
        category: mainCategory,
        caption: modeCaptionMap[payload.mode],
      });
    } catch {
      additions.push({
        blob: payload.blob,
        mimeType: payload.blob.type || 'image/jpeg',
        category: mainCategory,
        caption: modeCaptionMap[payload.mode],
      });
    }

    appendImageBlobs(additions, 'camera', 'photos');
  };

  const handleQuickIsolateImage = async (targetImg: SmartCapturedImage) => {
    if (isolatingImageId) return;
    setIsolatingImageId(targetImg.id);
    setErrorMessage('');
    try {
      const res = await autoIsolateCartonImage(targetImg.blob, {
        mode: 'box3d',
        backdrop: 'white',
        useAiBounds: true,
      });
      revokeStudioResultUrls(res.result);
      const asset = await readAndValidateImageBlob(res.blob, 'carton-3d.jpg');
      setImages((prev) =>
        prev.map((item) =>
          item.id === targetImg.id
            ? {
                ...item,
                blob: asset.blob,
                mimeType: asset.mimeType,
                previewDataUrl: asset.previewDataUrl,
                category: 'enhanced',
                caption: item.caption || 'صورة كرتون 3D معزولة الخلفية',
              }
            : item
        )
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'تعذر عزل خلفية الكرتون حالياً.'
      );
    } finally {
      setIsolatingImageId(null);
    }
  };

  const handleSmartStudioSaved = async (payload: StudioSavePayload) => {
    const asset = await readAndValidateImageBlob(
      payload.blob,
      payload.mimeType === 'image/png' ? 'studio-cutout.png' : 'studio-3d.jpg'
    );
    const newImg: SmartCapturedImage = {
      id: generateId(),
      category: 'enhanced',
      caption: payload.caption || 'صورة محسّنة (الاستوديو الذكي)',
      blob: asset.blob,
      mimeType: asset.mimeType,
      previewDataUrl: asset.previewDataUrl,
    };
    setImages((prev) => (payload.setAsPrimary ? [newImg, ...prev] : [...prev, newImg]));
  };

  const studioSourceImages: StudioSourceImage[] = images.map((img, i) => ({
    id: img.id,
    label: img.caption || `صورة #${i + 1}`,
    blob: img.blob,
    existingImageId: img.id,
  }));

  const runBarcodeAnalysis = async (barcodeValue: string, parsed?: ParsedGS1Data) => {
    if (isBusyRef.current) return;
    isBusyRef.current = true;
    setIsRequestBusy(true);
    activeAbortRef.current?.abort();
    const controller = new AbortController();
    activeAbortRef.current = controller;

    setMode('barcode');
    setHintBarcode(barcodeValue);
    setLastScannedParsed(parsed || null);
    setErrorMessage('');
    setErrorMeta(null);
    setErrorTechnical('');
    setAnalysisStage('analyzing');
    setAnalyzingLabel(`جاري التحقق من الباركود (${barcodeValue}) في قواعد البيانات الموثوقة...`);
    setStep('analyzing');

    try {
      const outcome = await analyzeBarcodeWithAi(barcodeValue, parsed, {
        categories,
        enginePreference,
        preferredModelId,
        signal: controller.signal,
        onRateLimitWait: (seconds) => {
          setAnalyzingLabel(
            `الخدمة مشغولة مؤقتاً — ستتم إعادة فحص الباركود تلقائياً خلال ${seconds} ثوانٍ...`
          );
        },
      });
      if (controller.signal.aborted) return;

      if (outcome.kind === 'unknown') {
        setErrorKind('unknown-barcode');
        setErrorMessage(outcome.message);
        setErrorMeta(null);
        setStep('error-or-unclear');
        return;
      }

      setCooldownSeconds(0);
      setDraft({
        ...outcome.draft,
        brandName: capitalizeFirstLetter(outcome.draft.brandName || ''),
        genericName: capitalizeFirstLetter(outcome.draft.genericName || ''),
        ingredients: outcome.draft.ingredients.map((i) => ({
          ...i,
          name: capitalizeFirstLetter(i.name || ''),
        })),
      });
      setStep('preview');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setErrorKind('network');
      if (err instanceof SmartAiRequestError) {
        setErrorMessage(err.message);
        setErrorTechnical(err.technicalDetails || err.message);
        setErrorMeta({
          code: err.code,
          httpStatus: err.httpStatus,
          apiStatus: err.apiStatus,
          quotaScope: err.quotaScope,
          quotaLimit: err.quotaLimit,
          retryAfterSeconds: err.retryAfterSeconds,
        });
        if (err.httpStatus === 429 && err.quotaScope !== 'daily_exhausted') {
          setCooldownSeconds(Math.min(120, Math.max(5, err.retryAfterSeconds ?? 30)));
        }
      } else {
        setErrorMeta(null);
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'تعذر التحقق من الباركود حالياً. يمكنك إعادة المحاولة أو التعرف بصورة العبوة.'
        );
        setErrorTechnical(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
      }
      setStep('error-or-unclear');
    } finally {
      if (activeAbortRef.current === controller) {
        activeAbortRef.current = null;
      }
      isBusyRef.current = false;
      setIsRequestBusy(false);
    }
  };

  const handleSmartBarcodeDetected = (
    barcodeValue: string,
    parsed: ParsedGS1Data,
    existingDrug?: DrugFull
  ) => {
    setHintBarcode(barcodeValue);
    setLastScannedParsed(parsed);
    if (existingDrug) {
      setDuplicateDrug(existingDrug);
      setStep('duplicate-barcode');
      return;
    }
    void runBarcodeAnalysis(barcodeValue, parsed);
  };

  const runGenericSearchAnalysis = async (
    queryOverride?: string,
    options?: { forceRefresh?: boolean }
  ) => {
    const query = (queryOverride ?? genericSearchQuery).trim();
    if (query.length < 2) {
      setErrorKind('network');
      setErrorMessage('يرجى إدخال الاسم العلمي للدواء (حرفان على الأقل) لبدء البحث الشامل.');
      setErrorMeta(null);
      setStep('error-or-unclear');
      return;
    }
    if (isBusyRef.current) return;

    const cacheKey = `generic:${query.toLowerCase()}#cats=${categories.length}#eng=${enginePreference}#mdl=${preferredModelId}`;
    if (!options?.forceRefresh) {
      const cached = draftCacheRef.current.get(cacheKey);
      if (cached) {
        setMode('generic_search');
        setDraft(cached);
        setErrorMessage('');
        setErrorMeta(null);
        setErrorTechnical('');
        setStep('preview');
        return;
      }
    }

    isBusyRef.current = true;
    setIsRequestBusy(true);
    activeAbortRef.current?.abort();
    const controller = new AbortController();
    activeAbortRef.current = controller;

    setMode('generic_search');
    setGenericSearchQuery(query);
    setErrorMessage('');
    setErrorMeta(null);
    setErrorTechnical('');
    setAnalysisStage('analyzing');
    setAnalyzingLabel(
      `جارٍ البحث الشامل عن "${query}" عبر قواعد البيانات العالمية وجمع الصيغ والأملاح والأسماء التجارية...`
    );
    setStep('analyzing');

    try {
      const resultDraft = await researchGenericDrugWithAi(query, {
        categories,
        forceRefresh: options?.forceRefresh,
        enginePreference,
        preferredModelId,
        signal: controller.signal,
        onRateLimitWait: (seconds) => {
          setAnalyzingLabel(
            `الخدمة مشغولة مؤقتاً — ستتم إعادة البحث تلقائياً خلال ${seconds} ثوانٍ...`
          );
        },
      });
      if (controller.signal.aborted) return;

      const normalizedDraft: SmartDrugDraft = {
        ...resultDraft,
        brandName: capitalizeFirstLetter(resultDraft.brandName || ''),
        genericName: capitalizeFirstLetter(resultDraft.genericName || ''),
        ingredients: resultDraft.ingredients.map((i) => ({
          ...i,
          name: capitalizeFirstLetter(i.name || ''),
        })),
      };

      draftCacheRef.current.set(cacheKey, normalizedDraft);
      setCooldownSeconds(0);
      setDraft(normalizedDraft);
      setGenericReviewFocus('all');
      setStep('preview');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setErrorKind('network');
      if (err instanceof SmartAiRequestError) {
        setErrorMessage(err.message);
        setErrorTechnical(err.technicalDetails || err.message);
        setErrorMeta({
          code: err.code,
          httpStatus: err.httpStatus,
          apiStatus: err.apiStatus,
          quotaScope: err.quotaScope,
          quotaLimit: err.quotaLimit,
          retryAfterSeconds: err.retryAfterSeconds,
        });
        if (err.httpStatus === 429 && err.quotaScope !== 'daily_exhausted') {
          setCooldownSeconds(Math.min(120, Math.max(5, err.retryAfterSeconds ?? 30)));
        }
      } else {
        setErrorMeta(null);
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'تعذر إكمال البحث الشامل بالاسم العلمي. يمكنك إعادة المحاولة.'
        );
        setErrorTechnical(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
      }
      setStep('error-or-unclear');
    } finally {
      if (activeAbortRef.current === controller) {
        activeAbortRef.current = null;
      }
      isBusyRef.current = false;
      setIsRequestBusy(false);
    }
  };

  const handleDocumentFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0 || isBusyRef.current) return;

    isBusyRef.current = true;
    setIsRequestBusy(true);
    activeAbortRef.current?.abort();
    const controller = new AbortController();
    activeAbortRef.current = controller;

    setMode('pdf_document');
    setErrorMessage('');
    setErrorMeta(null);
    setErrorTechnical('');
    setBatchSuccessSummary('');
    setAnalysisStage('loading');
    setStep('analyzing');

    try {
      const pdfFile = files.find(
        (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)
      );

      let extractedText = '';
      let pageImages: Array<{ mimeType: string; dataBase64: string; label?: string }> = [];
      let fileName = files.map((f) => f.name).join('، ');
      let pagesProcessed: number | undefined;
      let totalPages: number | undefined;

      if (pdfFile) {
        fileName = pdfFile.name || 'document.pdf';
        setAnalyzingLabel(`جارٍ قراءة واستخراج صفحات ملف PDF (${fileName})...`);
        const pdfRes = await extractPdfForAiAnalysis(pdfFile, {
          maxPages: 10,
          onProgress: (cur, tot) => {
            setAnalyzingLabel(`جارٍ استخراج صفحة ${cur} من ${tot} من ملف PDF...`);
          },
        });
        if (controller.signal.aborted) return;
        extractedText = pdfRes.extractedText;
        pageImages = pdfRes.pageImages.map((pi) => ({
          mimeType: pi.mimeType,
          dataBase64: pi.dataBase64,
          label: `pdf-page-${pi.pageNumber}`,
        }));
        pagesProcessed = pdfRes.processedPages;
        totalPages = pdfRes.totalPages;
      } else {
        setAnalyzingLabel(`جارٍ معالجة ${files.length} صورة لتحليل النشرات والجداول والتصنيفات...`);
        for (let i = 0; i < Math.min(files.length, 6); i++) {
          const asset = await readAndValidateImageBlob(files[i], files[i].name);
          const prepared = await prepareImageForAi({
            blob: asset.blob,
            mimeType: asset.mimeType,
            previewDataUrl: asset.previewDataUrl,
          });
          pageImages.push({
            mimeType: prepared.mimeType,
            dataBase64: prepared.dataBase64,
            label: files[i].name || `image-${i + 1}`,
          });
        }
      }

      if (controller.signal.aborted) return;
      setAnalysisStage('analyzing');
      setAnalyzingLabel('جارٍ التحليل الشامل بالذكاء الاصطناعي وفصل التصنيفات عن الأدوية...');

      const outcome = await analyzeDocumentWithAi({
        extractedText,
        pageImages,
        fileName,
        categories,
        enginePreference,
        preferredModelId,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;

      setBatchResult({
        ...outcome,
        pagesProcessed,
        totalPages,
      });
      setStep('batch-review');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setErrorKind('network');
      if (err instanceof SmartAiRequestError) {
        setErrorMessage(err.message);
        setErrorTechnical(err.technicalDetails || err.message);
        setErrorMeta({
          code: err.code,
          httpStatus: err.httpStatus,
          apiStatus: err.apiStatus,
          quotaScope: err.quotaScope,
          quotaLimit: err.quotaLimit,
          retryAfterSeconds: err.retryAfterSeconds,
        });
      } else {
        setErrorMeta(null);
        setErrorMessage(
          err instanceof Error ? err.message : 'تعذر تحليل المستند بالذكاء الاصطناعي.'
        );
        setErrorTechnical(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
      }
      setStep('error-or-unclear');
    } finally {
      if (activeAbortRef.current === controller) activeAbortRef.current = null;
      isBusyRef.current = false;
      setIsRequestBusy(false);
    }
  };

  const runPasteContentAnalysis = async () => {
    const cleaned = pastedText.trim();
    if (cleaned.length < 10 || isBusyRef.current) return;

    isBusyRef.current = true;
    setIsRequestBusy(true);
    activeAbortRef.current?.abort();
    const controller = new AbortController();
    activeAbortRef.current = controller;

    setMode('paste_content');
    setErrorMessage('');
    setErrorMeta(null);
    setErrorTechnical('');
    setBatchSuccessSummary('');
    setAnalysisStage('analyzing');
    setAnalyzingLabel('جارٍ تحليل المحتوى الملصوق وتفكيك التصنيفات والأدوية بالذكاء الاصطناعي...');
    setStep('analyzing');

    try {
      const outcome = await parsePastedContentWithAi({
        rawText: cleaned,
        categories,
        enginePreference,
        preferredModelId,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;

      setBatchResult(outcome);
      setStep('batch-review');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setErrorKind('network');
      if (err instanceof SmartAiRequestError) {
        setErrorMessage(err.message);
        setErrorTechnical(err.technicalDetails || err.message);
        setErrorMeta({
          code: err.code,
          httpStatus: err.httpStatus,
          apiStatus: err.apiStatus,
          quotaScope: err.quotaScope,
          quotaLimit: err.quotaLimit,
          retryAfterSeconds: err.retryAfterSeconds,
        });
      } else {
        setErrorMeta(null);
        setErrorMessage(
          err instanceof Error ? err.message : 'تعذر تحليل النص الملصوق بالذكاء الاصطناعي.'
        );
        setErrorTechnical(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
      }
      setStep('error-or-unclear');
    } finally {
      if (activeAbortRef.current === controller) activeAbortRef.current = null;
      isBusyRef.current = false;
      setIsRequestBusy(false);
    }
  };

  const clearDraftField = (key: keyof SmartDrugDraft) => {
    if (!draft) return;
    if (editingPreviewKey === key) {
      setEditingPreviewKey(null);
      setEditingPreviewValue('');
    }
    setDraft((prev) => {
      if (!prev) return prev;
      const nextSources = { ...prev.fieldSources };
      delete nextSources[key];
      if (key === 'ingredients') {
        return { ...prev, ingredients: [], fieldSources: nextSources };
      }
      if (key === 'interactions') {
        return { ...prev, interactions: [], fieldSources: nextSources };
      }
      if (key === 'categorySuggestion') {
        return { ...prev, categorySuggestion: null, fieldSources: nextSources };
      }
      return { ...prev, [key]: '', fieldSources: nextSources };
    });
  };

  const canInlineEditPreviewField = (key: keyof SmartDrugDraft) =>
    key !== 'ingredients' && key !== 'interactions' && key !== 'categorySuggestion';

  const startPreviewFieldEdit = (key: keyof SmartDrugDraft, currentValue: string) => {
    if (!canInlineEditPreviewField(key)) return;
    setEditingPreviewKey(key);
    setEditingPreviewValue(currentValue);
  };

  const savePreviewFieldEdit = (key: keyof SmartDrugDraft) => {
    if (!draft) return;
    const trimmed = editingPreviewValue.trim();
    setDraft((prev) => {
      if (!prev) return prev;
      if (key === 'price') {
        return { ...prev, price: trimmed };
      }
      return {
        ...prev,
        [key]: trimmed,
        fieldsNeedingReview: prev.fieldsNeedingReview.filter((f) => f !== String(key)),
      };
    });
    setEditingPreviewKey(null);
    setEditingPreviewValue('');
  };

  const handleRetryMissingFields = async () => {
    if (!draft || retryingMissing) return;
    const missing = previewCompleteness?.allMissingFields || [];
    if (missing.length === 0) return;
    setRetryingMissing(true);
    setRetryMissingError('');
    try {
      const updated = await retryMissingFieldsWithAi(draft, missing, {
        categories,
        enginePreference,
        preferredModelId,
      });
      setDraft({ ...updated, images: draft.images });
    } catch (err) {
      setRetryMissingError(
        err instanceof SmartAiRequestError
          ? `${err.message}\n${err.technicalDetails}`
          : err instanceof Error
            ? err.message
            : 'تعذر جلب الحقول الناقصة حالياً من المصادر الخارجية.'
      );
    } finally {
      setRetryingMissing(false);
    }
  };

  const handleFetchSuggestedImages = async () => {
    if (!draft || fetchingAutoImages) return;
    setFetchingAutoImages(true);
    setAutoImagesMessage('');
    try {
      const res = await fetchAutoProductImages({
        brandName: draft.brandName,
        genericName: draft.genericName,
        strength: draft.strength,
        dosageForm: draft.dosageForm,
        manufacturer: draft.manufacturer,
        barcode: draft.barcode || hintBarcode,
        candidates: draft.suggestedProductImages,
        limit: 3,
      });
      if (res.captured.length === 0) {
        setAutoImagesMessage(
          'لم يتم العثور على صور مطابقة موثوقة في DailyMed أو Wikimedia أو المصادر الموثقة لهذا الدواء.'
        );
        return;
      }
      const merged = deduplicateCapturedImages(draft.images, res.captured);
      const addedCount = merged.length - draft.images.length;
      setImages(merged);
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              images: merged,
              suggestedProductImages: res.candidates,
            }
          : prev
      );
      setAutoImagesMessage(
        addedCount > 0
          ? `تم جلب ${addedCount} صورة منتج تلقائياً وإضافتها للمعاينة (يمكنك حذف أو استبدال أي صورة).`
          : 'الصور المتاحة مضافة بالفعل في المعرض.'
      );
    } catch (err) {
      setAutoImagesMessage(
        err instanceof Error ? err.message : 'تعذر جلب صور المنتج تلقائياً.'
      );
    } finally {
      setFetchingAutoImages(false);
    }
  };

  const previewCompleteness = draft
    ? evaluateDrugProfileCompleteness({
        brandName: draft.brandName,
        genericName: draft.genericName,
        barcode: draft.barcode,
        categoryId: draft.categorySuggestion?.matchedCategoryId || null,
        ingredients: draft.ingredients,
        fullComposition: draft.fullComposition,
        excipients: draft.excipients,
        dosageForm: draft.dosageForm,
        strength: draft.strength,
        packSize: draft.packSize,
        dosage: draft.dosage,
        adultDose: draft.adultDose,
        pediatricDose: draft.pediatricDose,
        weightBasedDose: draft.weightBasedDose,
        geriatricDose: draft.geriatricDose,
        renalDose: draft.renalDose,
        hepaticDose: draft.hepaticDose,
        dosingFrequency: draft.dosingFrequency,
        treatmentDuration: draft.treatmentDuration,
        maxDose: draft.maxDose,
        administration: draft.administration,
        administrationInstructions: draft.administrationInstructions,
        overdoseManagement: draft.overdoseManagement,
        indications: draft.indications,
        mechanismOfAction: draft.mechanismOfAction,
        pharmacodynamics: draft.pharmacodynamics,
        pharmacokinetics: draft.pharmacokinetics,
        contraindications: draft.contraindications,
        warningsAndPrecautions: draft.warningsAndPrecautions,
        sideEffects: draft.sideEffects,
        adverseReactions: draft.adverseReactions,
        pregnancy: draft.pregnancy,
        lactation: draft.lactation,
        pediatricUse: draft.pediatricUse,
        geriatricUse: draft.geriatricUse,
        renalImpairment: draft.renalImpairment,
        hepaticImpairment: draft.hepaticImpairment,
        overdose: draft.overdose,
        monitoringParameters: draft.monitoringParameters,
        interactions: draft.interactions,
        manufacturer: draft.manufacturer,
        marketingCompany: draft.marketingCompany,
        countryOfOrigin: draft.countryOfOrigin,
        registrationNumber: draft.registrationNumber,
        price: draft.price,
        imagesCount: draft.images.length,
      })
    : null;

  const allFieldCandidates: Array<{ key: keyof SmartDrugDraft; label: string; value: string }> =
    draft
      ? [
          { key: 'brandName', label: DRUG_FIELD_ARABIC_LABELS.brandName, value: draft.brandName },
          { key: 'genericName', label: DRUG_FIELD_ARABIC_LABELS.genericName, value: draft.genericName },
          {
            key: 'ingredients',
            label: DRUG_FIELD_ARABIC_LABELS.ingredients,
            value: draft.ingredients
              .map((i) => [i.name, i.strength, i.unit, i.percentage].filter(Boolean).join(' '))
              .join(' + '),
          },
          { key: 'fullComposition', label: DRUG_FIELD_ARABIC_LABELS.fullComposition, value: draft.fullComposition },
          { key: 'excipients', label: DRUG_FIELD_ARABIC_LABELS.excipients, value: draft.excipients },
          { key: 'strength', label: DRUG_FIELD_ARABIC_LABELS.strength, value: draft.strength },
          { key: 'dosageForm', label: DRUG_FIELD_ARABIC_LABELS.dosageForm, value: draft.dosageForm },
          { key: 'packSize', label: DRUG_FIELD_ARABIC_LABELS.packSize, value: draft.packSize },
          { key: 'administration', label: DRUG_FIELD_ARABIC_LABELS.administration, value: draft.administration },
          { key: 'dosage', label: DRUG_FIELD_ARABIC_LABELS.dosage, value: draft.dosage },
          { key: 'adultDose', label: DRUG_FIELD_ARABIC_LABELS.adultDose, value: draft.adultDose },
          { key: 'pediatricDose', label: DRUG_FIELD_ARABIC_LABELS.pediatricDose, value: draft.pediatricDose },
          { key: 'weightBasedDose', label: DRUG_FIELD_ARABIC_LABELS.weightBasedDose, value: draft.weightBasedDose },
          { key: 'geriatricDose', label: DRUG_FIELD_ARABIC_LABELS.geriatricDose, value: draft.geriatricDose },
          { key: 'renalDose', label: DRUG_FIELD_ARABIC_LABELS.renalDose, value: draft.renalDose },
          { key: 'hepaticDose', label: DRUG_FIELD_ARABIC_LABELS.hepaticDose, value: draft.hepaticDose },
          { key: 'dosingFrequency', label: DRUG_FIELD_ARABIC_LABELS.dosingFrequency, value: draft.dosingFrequency },
          { key: 'treatmentDuration', label: DRUG_FIELD_ARABIC_LABELS.treatmentDuration, value: draft.treatmentDuration },
          { key: 'maxDose', label: DRUG_FIELD_ARABIC_LABELS.maxDose, value: draft.maxDose },
          { key: 'administrationInstructions', label: DRUG_FIELD_ARABIC_LABELS.administrationInstructions, value: draft.administrationInstructions },
          { key: 'overdoseManagement', label: DRUG_FIELD_ARABIC_LABELS.overdoseManagement, value: draft.overdoseManagement },
          { key: 'indications', label: DRUG_FIELD_ARABIC_LABELS.indications, value: draft.indications },
          { key: 'mechanismOfAction', label: DRUG_FIELD_ARABIC_LABELS.mechanismOfAction, value: draft.mechanismOfAction },
          { key: 'pharmacodynamics', label: DRUG_FIELD_ARABIC_LABELS.pharmacodynamics, value: draft.pharmacodynamics },
          { key: 'pharmacokinetics', label: DRUG_FIELD_ARABIC_LABELS.pharmacokinetics, value: draft.pharmacokinetics },
          { key: 'contraindications', label: DRUG_FIELD_ARABIC_LABELS.contraindications, value: draft.contraindications },
          { key: 'warningsAndPrecautions', label: DRUG_FIELD_ARABIC_LABELS.warningsAndPrecautions, value: draft.warningsAndPrecautions },
          { key: 'sideEffects', label: DRUG_FIELD_ARABIC_LABELS.sideEffects, value: draft.sideEffects },
          { key: 'adverseReactions', label: DRUG_FIELD_ARABIC_LABELS.adverseReactions, value: draft.adverseReactions },
          { key: 'pregnancy', label: DRUG_FIELD_ARABIC_LABELS.pregnancy, value: draft.pregnancy },
          { key: 'lactation', label: DRUG_FIELD_ARABIC_LABELS.lactation, value: draft.lactation },
          { key: 'pediatricUse', label: DRUG_FIELD_ARABIC_LABELS.pediatricUse, value: draft.pediatricUse },
          { key: 'geriatricUse', label: DRUG_FIELD_ARABIC_LABELS.geriatricUse, value: draft.geriatricUse },
          { key: 'renalImpairment', label: DRUG_FIELD_ARABIC_LABELS.renalImpairment, value: draft.renalImpairment },
          { key: 'hepaticImpairment', label: DRUG_FIELD_ARABIC_LABELS.hepaticImpairment, value: draft.hepaticImpairment },
          { key: 'overdose', label: DRUG_FIELD_ARABIC_LABELS.overdose, value: draft.overdose },
          { key: 'monitoringParameters', label: DRUG_FIELD_ARABIC_LABELS.monitoringParameters, value: draft.monitoringParameters },
          {
            key: 'interactions',
            label: DRUG_FIELD_ARABIC_LABELS.interactions,
            value:
              draft.interactions.length > 0
                ? draft.interactions
                    .map((i) => `${i.interactingSubstance}: ${i.effect || i.description}`)
                    .join(' | ')
                : '',
          },
          { key: 'manufacturer', label: DRUG_FIELD_ARABIC_LABELS.manufacturer, value: draft.manufacturer },
          { key: 'marketingCompany', label: DRUG_FIELD_ARABIC_LABELS.marketingCompany, value: draft.marketingCompany },
          { key: 'countryOfOrigin', label: DRUG_FIELD_ARABIC_LABELS.countryOfOrigin, value: draft.countryOfOrigin },
          { key: 'registrationNumber', label: DRUG_FIELD_ARABIC_LABELS.registrationNumber, value: draft.registrationNumber },
          { key: 'barcode', label: DRUG_FIELD_ARABIC_LABELS.barcode, value: draft.barcode },
          {
            key: 'price',
            label: DRUG_FIELD_ARABIC_LABELS.price,
            value: draft.price ? `${draft.price} ${draft.currency}`.trim() : '',
          },
          { key: 'pharmacistNotes', label: DRUG_FIELD_ARABIC_LABELS.pharmacistNotes, value: draft.pharmacistNotes },
        ]
      : [];

  const packagingFieldsList = draft
    ? allFieldCandidates.filter(
        (item) =>
          item.value.trim().length > 0 && draft.fieldSources[item.key]?.origin === 'packaging'
      )
    : [];

  const externalFieldsList = draft
    ? allFieldCandidates.filter(
        (item) =>
          item.value.trim().length > 0 && draft.fieldSources[item.key]?.origin === 'external'
      )
    : [];

  const aiSuggestedFieldsList = draft
    ? allFieldCandidates.filter(
        (item) =>
          item.value.trim().length > 0 && draft.fieldSources[item.key]?.origin === 'ai_suggested'
      )
    : [];

  const geminiProvider = providersSnapshot?.providers.find((p) => p.id === 'gemini');

  const renderEngineSelector = (compact = false) => {
    const engineOptions: Array<{
      id: AiEnginePreference;
      label: string;
      sub: string;
    }> = [
      { id: 'auto', label: 'تلقائي ذكي', sub: 'اختيار نموذج Gemini الأنسب' },
      { id: 'gemini', label: 'Google Gemini', sub: 'اتصال الخادم الآمن (/api)' },
    ];

    const catalogItems = providersSnapshot?.modelsCatalog || [];

    return (
      <div
        className={`rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 ${
          compact ? 'p-2.5 space-y-2' : 'p-3 space-y-2'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800 dark:text-slate-200">
            <Cpu className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
            <span>محرك الذكاء الاصطناعي (Google Gemini):</span>
          </div>
          {geminiProvider && (
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                geminiProvider.configured && geminiProvider.status === 'ready'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                  : geminiProvider.configured
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {geminiProvider.configured
                ? geminiProvider.status === 'ready'
                  ? `متصل (${geminiProvider.activeModel})`
                  : 'محدود مؤقتاً'
                : 'GEMINI_API_KEY غير مفعّل في الخادم'}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {engineOptions.map((opt) => {
            const active = enginePreference === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setEnginePreference(opt.id)}
                className={`px-2.5 py-1.5 rounded-lg border text-right transition-colors ${
                  active
                    ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-sky-400'
                }`}
              >
                <div className="text-[11px] font-bold leading-tight">{opt.label}</div>
                <div
                  className={`text-[10px] leading-tight mt-0.5 ${
                    active ? 'text-white/85' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {opt.sub}
                </div>
              </button>
            );
          })}
        </div>

        {catalogItems.length > 0 && (
          <div className="pt-1 flex flex-col sm:flex-row sm:items-center gap-1.5">
            <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300 shrink-0">
              النموذج المحدد:
            </span>
            <select
              value={preferredModelId}
              onChange={(e) => setPreferredModelId(e.target.value || 'auto')}
              aria-label="تحديد نموذج Google Gemini"
              className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] text-slate-800 dark:text-slate-100"
            >
              <option value="auto">تلقائي ذكي حسب تعقيد المهمة (موصى به)</option>
              {catalogItems.map((m) => (
                <option key={`${m.providerId}:${m.modelId}`} value={m.modelId}>
                  {m.labelAr} · {m.tier === 'fast' ? 'سريع' : m.tier === 'complex' ? 'عميق' : 'متوازن'}
                  {m.supportsVision ? ' · رؤية' : ''}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
    );
  };

  const handleSafeClose = () => {
    activeAbortRef.current?.abort();
    onClose();
  };

  const modalContent = (
    <>
      <div
        className="fixed inset-0 z-50 w-full max-w-full h-[100dvh] flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-2 sm:p-4 overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-label="الإدخال الذكي بالذكاء الاصطناعي"
        onClick={(e) => {
          if (
            e.target === e.currentTarget &&
            !barcodeScannerOpen &&
            !cameraModalOpen &&
            !studioOpen &&
            !conflictModalOpen &&
            step !== 'analyzing'
          ) {
            handleSafeClose();
          }
        }}
      >
        <div className="w-full max-w-[calc(100vw-1rem)] sm:max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden max-h-[calc(100dvh-1rem)] sm:max-h-[90dvh] flex flex-col">
          {/* Header */}
          <div className="px-3 py-2.5 sm:px-5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-snug">
                  الإدخال الذكي بالذكاء الاصطناعي
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  تعبئة مسودة الدواء للمراجعة الصيدلانية دون حفظ تلقائي أو تعديل الإدخال اليدوي
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const nextOpen = !providersOpen;
                  setProvidersOpen(nextOpen);
                  if (nextOpen) void loadProvidersSnapshot(true);
                }}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                  providersOpen
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40'
                }`}
                title="إعدادات وحالة محرك Google Gemini"
              >
                <Settings className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">حالة Gemini</span>
                <span className="px-1 py-0.2 rounded bg-white/80 dark:bg-slate-900/80 text-emerald-700 dark:text-emerald-300 font-mono text-[10px]">
                  Gemini
                </span>
              </button>

              <button
                type="button"
                onClick={handleSafeClose}
                className="p-1.5 sm:p-2 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Body */}
          <div className="p-3.5 sm:p-5 flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-4 sm:space-y-5">
            {/* Visually hidden file inputs (using sr-only avoids display:none quirks on Android WebView/PWA) */}
            <input
              id="smart-gallery-file-input"
              ref={galleryInputRef}
              type="file"
              accept="image/*,.jpg,.jpeg,.png,.webp"
              multiple
              onChange={handleGallerySelected}
              className="sr-only"
            />
            <input
              id="smart-native-camera-input"
              ref={nativeCameraInputRef}
              type="file"
              accept="image/*,.jpg,.jpeg,.png,.webp"
              capture="environment"
              onChange={handleNativeCameraSelected}
              className="sr-only"
            />
            <input
              id="smart-doc-pdf-input"
              ref={docPdfInputRef}
              type="file"
              accept=".pdf,application/pdf,image/*,.jpg,.jpeg,.png,.webp"
              multiple
              onChange={(e) => void handleDocumentFilesSelected(e)}
              className="sr-only"
            />

            {/* FREE AI PROVIDERS SETTINGS & LIVE QUOTA PANEL */}
            {providersOpen && (
              <div className="space-y-3.5">
                <div className="p-3.5 rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <h3 className="text-xs sm:text-sm font-bold text-emerald-900 dark:text-emerald-200">
                        إدارة محرك Google Gemini (خادم التطبيق)
                      </h3>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={providersLoading}
                        onClick={() => void loadProvidersSnapshot(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${providersLoading ? 'animate-spin' : ''}`} />
                        <span>تحديث الحالة</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setProvidersOpen(false)}
                        className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-[11px] font-semibold"
                      >
                        عودة للإدخال
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-emerald-900/90 dark:text-emerald-200/90">
                    <span className="px-2 py-0.5 rounded bg-white/80 dark:bg-slate-900/80 border border-emerald-200 dark:border-emerald-800 font-semibold">
                      اتصال آمن عبر خادم التطبيق (/api/*)
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white/80 dark:bg-slate-900/80 border border-emerald-200 dark:border-emerald-800 font-semibold font-mono">
                      النموذج الأساسي:{' '}
                      {providersSnapshot?.providers[0]?.activeModel ||
                        providersSnapshot?.modelsCatalog?.[0]?.modelId ||
                        'gemini-3.5-flash-lite'}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white/80 dark:bg-slate-900/80 border border-emerald-200 dark:border-emerald-800 font-semibold">
                      مفتاح API محفوظ في الخادم فقط
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    يتصل التطبيق بواجهة Google Gemini عبر مسارات الخادم الآمنة (<span className="font-mono">/api/*</span>) مع إعداد نموذجي مركزي وحماية كاملة لمفتاح الخادم (<span className="font-mono font-semibold">GEMINI_API_KEY</span>)، لضمان عمل الإدخال الذكي في المتصفح والتطبيق المثبّت على الهاتف والكمبيوتر.
                  </p>
                </div>

                {providersSnapshot && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-xs">
                    <label className="space-y-1">
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block">
                        وضع الإدخال الافتراضي
                      </span>
                      <select
                        value={enginePreference}
                        disabled={savingRouting}
                        onChange={(e) =>
                          void handleUpdateRouting({
                            defaultEnginePreference: e.target.value as AiEnginePreference,
                          })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      >
                        <option value="auto">تلقائي ذكي (موصى به)</option>
                        <option value="gemini">Google Gemini مباشرة</option>
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block">
                        تثبيت نموذج Gemini افتراضي (أو التوزيع التلقائي حسب المهمة)
                      </span>
                      <select
                        value={preferredModelId}
                        disabled={savingRouting}
                        onChange={(e) =>
                          void handleUpdateRouting({
                            preferredModelId: e.target.value || 'auto',
                          })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      >
                        <option value="auto">تلقائي ذكي حسب تعقيد المهمة</option>
                        {(providersSnapshot.modelsCatalog || []).map((m) => (
                          <option key={`def-${m.providerId}:${m.modelId}`} value={m.modelId}>
                            {m.labelAr} {m.configured ? '✓' : '(غير مفعّل)'}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}

                {providersSnapshot?.modelsCatalog && providersSnapshot.modelsCatalog.length > 0 && (
                  <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-slate-800 dark:text-slate-100">
                        دليل النماذج المدمجة النشطة ({providersSnapshot.modelsCatalog.length} نموذجاً)
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        نماذج سريعة للاستخراج الفوري · نماذج عميقة للأبحاث السريرية المعقدة
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto pr-0.5">
                      {providersSnapshot.modelsCatalog.map((m) => (
                        <div
                          key={`cat-${m.providerId}:${m.modelId}`}
                          className={`p-2 rounded-lg border text-[11px] flex flex-col justify-between gap-1 ${
                            m.configured
                              ? 'border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/30 dark:bg-emerald-950/10'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 opacity-80'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-1.5">
                            <span className="font-bold text-slate-900 dark:text-slate-100 leading-snug">
                              {m.labelAr}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-semibold shrink-0 ${
                                m.configured
                                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {m.configured ? 'نشط' : 'مفتاح مطلوب'}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1 text-[10px] text-slate-600 dark:text-slate-400">
                            <span className="font-mono">{m.modelId}</span>
                            <span>·</span>
                            <span>
                              {m.tier === 'fast' ? 'سريع' : m.tier === 'complex' ? 'عميق' : 'متوازن'}
                            </span>
                            {m.supportsVision && <span>· رؤية</span>}
                            {m.lastLatencyMs !== null && (
                              <span className="font-mono text-emerald-600 dark:text-emerald-400">
                                · {m.lastLatencyMs}ms
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                            {m.bestForAr}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {providersError && (
                  <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[11px]">تفاصيل خطأ الاتصال بـ Gemini:</span>
                      <button
                        type="button"
                        onClick={() => void handleCopyTechnicalError(providersError)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/90 dark:bg-slate-900 border border-rose-200 dark:border-rose-800 text-[10px] font-semibold"
                      >
                        <Copy className="w-3 h-3" />
                        <span>{copiedTechError ? 'تم النسخ' : 'نسخ الخطأ'}</span>
                      </button>
                    </div>
                    <pre
                      dir="ltr"
                      className="text-[11px] font-mono bg-white/90 dark:bg-slate-950/80 border border-rose-200/80 dark:border-rose-900/70 rounded p-2 whitespace-pre-wrap break-all text-left text-rose-900 dark:text-rose-200 max-h-44 overflow-y-auto"
                    >
                      {providersError}
                    </pre>
                  </div>
                )}

                <div className="space-y-2.5">
                  {(providersSnapshot?.providers || []).map((prov) => {
                    const statusStyleMap: Record<
                      ProviderHealthStatus,
                      { label: string; cls: string }
                    > = {
                      ready: {
                        label: 'متصل وجاهز',
                        cls: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
                      },
                      rate_limited: {
                        label: 'حد الطلبات مؤقت',
                        cls: 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
                      },
                      quota_exhausted: {
                        label: 'انتهت الحصة مؤقتاً',
                        cls: 'bg-orange-100 dark:bg-orange-950/60 text-orange-800 dark:text-orange-300 border-orange-200 dark:border-orange-800',
                      },
                      not_configured: {
                        label: 'غير مفعّل بالخادم',
                        cls: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
                      },
                      auth_error: {
                        label: 'مفتاح غير صالح',
                        cls: 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800',
                      },
                      error: {
                        label: 'تعذر مؤقت',
                        cls: 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800',
                      },
                    };
                    const stMeta = statusStyleMap[prov.status];
                    const testRes = providerTestResults[prov.id];
                    const isPrimary = providersSnapshot?.activePrimaryProvider === prov.id;

                    return (
                      <div
                        key={prov.id}
                        className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <Cpu className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-1.5">
                                <span>{prov.nameAr}</span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                    prov.isFreeTier
                                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                      : 'bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300'
                                  }`}
                                >
                                  {prov.freeTierBadge}
                                </span>
                                {isPrimary && (
                                  <span className="px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 text-[10px]">
                                    الأساسي النشط
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${stMeta.cls}`}>
                              {stMeta.label}
                              {prov.cooldownRemainingSeconds > 0
                                ? ` (${prov.cooldownRemainingSeconds}ث)`
                                : ''}
                            </span>
                            <button
                              type="button"
                              disabled={testingProviderId !== null}
                              onClick={() => void handleTestProvider(prov.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 text-[11px] font-semibold hover:bg-sky-100 disabled:opacity-50"
                            >
                              {testingProviderId === prov.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Play className="w-3 h-3" />
                              )}
                              <span>اختبار</span>
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                          <div>
                            النموذج النصي:{' '}
                            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                              {prov.activeModel}
                            </span>
                          </div>
                          <div>
                            تحليل الصور (Vision):{' '}
                            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                              {prov.supportsVision && prov.visionModel
                                ? prov.visionModel
                                : 'نصوص سريرية فقط'}
                            </span>
                          </div>
                          <div>
                            الحصة / المفتاح:{' '}
                            <span className="font-mono font-semibold">
                              {prov.configured ? 'مفتاح الخادم نشط' : 'بانتظار إعداد مفتاح الخادم'}
                            </span>
                          </div>
                          <div>
                            متغير الخادم:{' '}
                            <span className="font-mono text-slate-500 dark:text-slate-400">
                              {prov.envVarName}
                            </span>
                            {prov.lastLatencyMs !== null && (
                              <span className="mr-2 font-mono text-emerald-600 dark:text-emerald-400">
                                · {prov.lastLatencyMs}ms
                              </span>
                            )}
                          </div>
                        </div>

                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {prov.quota.noteAr}
                        </p>

                        {testRes && (
                          <div
                            className={`px-2.5 py-2 rounded-lg text-[11px] border space-y-1.5 ${
                              testRes.ok
                                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                                : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                            }`}
                          >
                            <div className="font-semibold">
                              {testRes.messageAr}
                              {testRes.ok && testRes.sampleDrug ? ` (نتيجة الاختبار: ${testRes.sampleDrug})` : ''}
                            </div>
                            {!testRes.ok && (testRes.technicalError || prov.lastError) && (
                              <div className="space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[10px] font-bold">تفاصيل الخطأ التقني:</span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleCopyTechnicalError(testRes.technicalError || prov.lastError || '')
                                    }
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/80 dark:bg-slate-900 border border-rose-200 dark:border-rose-800 text-[10px] font-semibold"
                                  >
                                    <Copy className="w-3 h-3" />
                                    <span>{copiedTechError ? 'تم النسخ' : 'نسخ الخطأ'}</span>
                                  </button>
                                </div>
                                <pre
                                  dir="ltr"
                                  className="text-[10px] font-mono bg-white/90 dark:bg-slate-950/80 border border-rose-200/80 dark:border-rose-900/70 rounded p-2 whitespace-pre-wrap break-all text-left text-rose-900 dark:text-rose-200 max-h-44 overflow-y-auto"
                                >
                                  {testRes.technicalError || prov.lastError}
                                </pre>
                              </div>
                            )}
                          </div>
                        )}

                        {!testRes && prov.lastError && (
                          <div className="px-2.5 py-2 rounded-lg text-[11px] border bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-bold">آخر خطأ تقني مسجّل:</span>
                              <button
                                type="button"
                                onClick={() => void handleCopyTechnicalError(prov.lastError || '')}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/80 dark:bg-slate-900 border border-rose-200 dark:border-rose-800 text-[10px] font-semibold"
                              >
                                <Copy className="w-3 h-3" />
                                <span>{copiedTechError ? 'تم النسخ' : 'نسخ الخطأ'}</span>
                              </button>
                            </div>
                            <pre
                              dir="ltr"
                              className="text-[10px] font-mono bg-white/90 dark:bg-slate-950/80 border border-rose-200/80 dark:border-rose-900/70 rounded p-2 whitespace-pre-wrap break-all text-left text-rose-900 dark:text-rose-200 max-h-44 overflow-y-auto"
                            >
                              {prov.lastError}
                            </pre>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* STEP 1: CHOOSE METHOD */}
            {!providersOpen && step === 'choose' && (
              <div className="space-y-4">
                {providersSnapshot && (
                  <div className="px-3 py-2 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/15 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-1.5 text-emerald-900 dark:text-emerald-200">
                      <Activity className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>
                        المحرك النشط:{' '}
                        <strong>
                          {providersSnapshot.providers[0]?.nameAr || 'Google Gemini (خادم التطبيق الآمن)'}
                        </strong>
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setProvidersOpen(true);
                        void loadProvidersSnapshot(true);
                      }}
                      className="font-semibold text-emerald-700 dark:text-emerald-300 hover:underline"
                    >
                      فحص الحالة والنماذج ({providersSnapshot.providers.filter((p) => p.configured).length}/{providersSnapshot.providers.length})
                    </button>
                  </div>
                )}

                {renderEngineSelector(false)}

                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  اختر وسيلة الإدخال الذكي المناسبة لاستخراج بيانات الدواء وتجهيزها في النموذج لمراجعتك قبل الحفظ:
                </p>

                {/* Option 0 (New): Comprehensive Generic Name Research */}
                <div className="p-3.5 sm:p-4 rounded-2xl border-2 border-violet-200 dark:border-violet-800/80 bg-gradient-to-br from-violet-50/70 via-white to-sky-50/50 dark:from-violet-950/30 dark:via-slate-950/70 dark:to-sky-950/20 space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-violet-100 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 flex items-center justify-center shrink-0">
                      <Globe className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-sm font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                        <span>البحث الشامل بالاسم العلمي (Generic Name)</span>
                        <span className="px-2 py-0.5 rounded-md bg-violet-100 dark:bg-violet-900/60 text-violet-800 dark:text-violet-200 text-[10px] font-semibold">
                          بحث متعدد المصادر
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        أدخل الاسم العلمي للدواء (بالعربية أو الإنجليزية) للبحث في المصادر الدوائية العالمية وجمع جميع الأملاح والتركيزات والأشكال الدوائية والأسماء التجارية والدول والتداخلات الغذائية والدوائية والمراجع للمراجعة قبل الإضافة.
                      </p>
                    </div>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void runGenericSearchAnalysis();
                    }}
                    className="flex flex-col sm:flex-row gap-2"
                  >
                    <div className="relative flex-1 min-w-0">
                      <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={genericSearchQuery}
                        onChange={(e) => setGenericSearchQuery(e.target.value)}
                        placeholder="مثال: Amoxicillin أو Metformin أو أملوديبين..."
                        aria-label="الاسم العلمي للدواء"
                        className="w-full pr-9 pl-3 py-2.5 rounded-xl border border-violet-200 dark:border-violet-700 bg-white dark:bg-slate-900 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500/40"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={genericSearchQuery.trim().length < 2 || isRequestBusy || cooldownSeconds > 0}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs sm:text-sm font-semibold shrink-0 disabled:opacity-45 transition-colors"
                    >
                      <Sparkles className="w-4 h-4 shrink-0" />
                      <span>
                        {cooldownSeconds > 0 ? `انتظر ${cooldownSeconds} ث` : 'بحث شامل'}
                      </span>
                    </button>
                  </form>
                </div>

                <div className="grid grid-cols-1 gap-3">
                  {/* Option 1: Barcode Scan */}
                  <button
                    type="button"
                    onClick={() => {
                      unlockScannerAudio();
                      setBarcodeScannerOpen(true);
                    }}
                    className="text-right p-3.5 sm:p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-emerald-500 dark:hover:border-emerald-500/70 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20 transition-colors flex items-start gap-3 sm:gap-3.5"
                  >
                    <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <Barcode className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-sm font-bold text-slate-900 dark:text-white">
                        1. مسح باركود الدواء بالكاميرا
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        يفحص قاعدة بياناتك أولاً لمنع التكرار، ثم يتحقق من قواعد البيانات الدوائية الموثوقة (EAN-13 / UPC / GS1 DataMatrix).
                      </p>
                    </div>
                  </button>

                  {/* Option 2: Direct Camera Photo */}
                  <button
                    type="button"
                    onClick={() => setCameraModalOpen(true)}
                    className="text-right p-3.5 sm:p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-sky-500 dark:hover:border-sky-500/70 hover:bg-sky-50/40 dark:hover:bg-sky-950/20 transition-colors flex items-start gap-3 sm:gap-3.5"
                  >
                    <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-sky-100 dark:bg-sky-950/70 text-sky-700 dark:text-sky-400 flex items-center justify-center shrink-0">
                      <Camera className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-sm font-bold text-slate-900 dark:text-white">
                        2. تصوير الدواء مباشرة بالكاميرا
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        التقط صورة أو عدة صور لنفس الدواء (الواجهة الأمامية، الخلفية، الشريط، أو الزجاجة) لتحليلها معاً بدقة عالية.
                      </p>
                    </div>
                  </button>

                  {/* Option 3: Gallery / File Upload (native label trigger works reliably on Android Gallery & PWA) */}
                  <label
                    htmlFor="smart-gallery-file-input"
                    tabIndex={0}
                    role="button"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        galleryInputRef.current?.click();
                      }
                    }}
                    className="cursor-pointer text-right p-3.5 sm:p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-indigo-500 dark:hover:border-indigo-500/70 hover:bg-indigo-50/40 dark:hover:bg-indigo-950/20 transition-colors flex items-start gap-3 sm:gap-3.5"
                  >
                    <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-400 flex items-center justify-center shrink-0">
                      <ImagePlus className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-sm font-bold text-slate-900 dark:text-white">
                        3. اختيار صورة الدواء من استوديو الهاتف أو الكمبيوتر
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        اختر صورة أو عدة صور للعبوة (JPG / PNG / WEBP)؛ تظهر المعاينة فوراً ويبدأ التحليل الذكي تلقائياً.
                      </p>
                    </div>
                  </label>

                  {/* Option 4: PDF or Document Image(s) AI Import */}
                  <label
                    htmlFor="smart-doc-pdf-input"
                    tabIndex={0}
                    role="button"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        docPdfInputRef.current?.click();
                      }
                    }}
                    className="cursor-pointer text-right p-3.5 sm:p-4 rounded-2xl border-2 border-emerald-200 dark:border-emerald-800/80 bg-gradient-to-br from-emerald-50/70 via-white to-teal-50/40 dark:from-emerald-950/30 dark:via-slate-950/60 dark:to-teal-950/20 hover:border-emerald-500 transition-colors flex items-start gap-3 sm:gap-3.5"
                  >
                    <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                      <FileUp className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-sm font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                        <span>4. استيراد صورة أو PDF وتحليله بالذكاء الاصطناعي</span>
                        <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 text-[10px] font-semibold">
                          PDF نصي + OCR مصوّر + جداول
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        ارفع ملف PDF (حتى الممسوح ضوئياً كصور) أو صور نشرات/جداول/كتب صيدلانية لاستخراج دواء واحد أو قائمة أدوية وشجرة تصنيفات مع المعاينة قبل الاعتماد.
                      </p>
                    </div>
                  </label>

                  {/* Option 5: Paste Long Text Content & AI Analysis */}
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMessage('');
                      setBatchSuccessSummary('');
                      setMode('paste_content');
                      setStep('paste-input');
                    }}
                    className="text-right p-3.5 sm:p-4 rounded-2xl border-2 border-amber-200 dark:border-amber-800/80 bg-gradient-to-br from-amber-50/70 via-white to-orange-50/40 dark:from-amber-950/25 dark:via-slate-950/60 dark:to-orange-950/15 hover:border-amber-500 transition-colors flex items-start gap-3 sm:gap-3.5"
                  >
                    <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                      <ClipboardPaste className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-sm font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                        <span>5. لصق محتوى وتحليله بالذكاء الاصطناعي</span>
                        <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 text-[10px] font-semibold">
                          نصوص طويلة · نشرات · مجموعات
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        الصق نصاً من كتاب أو موقع طبي أو نشرة أو جدول؛ يُقسّم تلقائياً إلى أدوية وتصنيفات هرمية للمراجعة الكاملة دون حفظ تلقائي.
                      </p>
                    </div>
                  </button>
                </div>

                {batchSuccessSummary && (
                  <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{batchSuccessSummary}</span>
                  </div>
                )}

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>تفضل الإدخال الكامل بنفسك دون ذكاء اصطناعي؟</span>
                  <button
                    type="button"
                    onClick={() => {
                      onFallbackManual();
                      onClose();
                    }}
                    className="self-start sm:self-auto flex items-center gap-1.5 font-semibold text-sky-700 dark:text-sky-400 hover:underline shrink-0"
                  >
                    <PenLine className="w-3.5 h-3.5" />
                    <span>الانتقال للإدخال اليدوي</span>
                  </button>
                </div>
              </div>
            )}

            {/* STEP 1B: PASTE LONG CONTENT INPUT */}
            {!providersOpen && step === 'paste-input' && (
              <div className="space-y-4">
                <div className="p-3.5 rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/25 space-y-1">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <ClipboardPaste className="w-4 h-4 text-amber-600" />
                    <span>لصق محتوى دوائي أو صيدلاني للتحليل الذكي</span>
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    يمكنك لصق نشرة دوائية كاملة، أو فصل من مرجع علمي، أو قائمة أدوية وتصنيفات متداخلة. سيفصل الذكاء الاصطناعي التصنيفات عن الأدوية ويعرض معاينة قابلة للتعديل قبل الحفظ.
                  </p>
                </div>

                {renderEngineSelector(true)}

                <textarea
                  rows={10}
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  placeholder="الصق هنا النص العلمي أو التجاري أو النشرة الدوائية أو جدول الأدوية والتصنيفات..."
                  className="w-full px-3.5 py-3 rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-slate-100 leading-relaxed focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                />
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>عدد الأحرف: {pastedText.length.toLocaleString('en-US')}</span>
                  {pastedText.trim().length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPastedText('')}
                      className="text-rose-600 hover:underline font-semibold"
                    >
                      مسح النص
                    </button>
                  )}
                </div>

                <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setStep('choose')}
                    className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                    <span>رجوع</span>
                  </button>
                  <button
                    type="button"
                    disabled={pastedText.trim().length < 10 || isRequestBusy}
                    onClick={() => void runPasteContentAnalysis()}
                    className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-bold disabled:opacity-45"
                  >
                    <Sparkles className="w-4 h-4 shrink-0" />
                    <span>تحليل المحتوى بالذكاء الاصطناعي</span>
                  </button>
                </div>
              </div>
            )}

            {/* STEP 1C: BATCH IMPORT INTERACTIVE PREVIEW & APPROVAL */}
            {!providersOpen && step === 'batch-review' && batchResult && (
              <SmartBatchImportReview
                result={batchResult}
                existingCategories={categories}
                existingDrugs={drugs}
                onBack={() =>
                  setStep(mode === 'paste_content' ? 'paste-input' : 'choose')
                }
                onOpenExistingDrug={(drugId) => {
                  onOpenExistingDrug(drugId);
                  onClose();
                }}
                onOpenSingleInForm={(candidate) => {
                  const singleDraft = importedCandidateToSmartDraft(
                    candidate,
                    mode,
                    categories,
                    batchResult.aiMeta
                  );
                  onApplyDraft({ draft: singleDraft, mergePolicy });
                  onClose();
                }}
                onApproved={async (summary) => {
                  await onDataChanged?.();
                  const parts = [
                    summary.createdCategories > 0 ? `${summary.createdCategories} تصنيف جديد` : '',
                    summary.createdDrugs > 0 ? `${summary.createdDrugs} دواء جديد` : '',
                    summary.mergedDrugs > 0 ? `دمج ${summary.mergedDrugs} دواء` : '',
                    summary.updatedDrugs > 0 ? `تحديث ${summary.updatedDrugs} دواء` : '',
                  ].filter(Boolean);
                  setBatchSuccessSummary(
                    parts.length > 0
                      ? `تم الاعتماد والحفظ بنجاح: ${parts.join(' · ')}.`
                      : 'اكتملت المراجعة دون تغييرات جديدة.'
                  );
                  setBatchResult(null);
                  setStep('choose');
                }}
              />
            )}

            {/* STEP 2: MULTI-PHOTO STAGING */}
            {!providersOpen && step === 'photos' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      صور الدواء الجاهزة للتحليل ({images.length})
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      يمكنك إضافة عدد غير محدود من الصور من كل الزوايا (أمام، خلف، جانبان، شريط، أقراص، نشرة داخلية)؛ تُرسل حتى 12 صورة في تحليل الذكاء الاصطناعي وتُحفظ جميعها في معرض الدواء.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCameraModalOpen(true)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Camera className="w-3.5 h-3.5 text-sky-600" />
                      <span>تصوير زاوية أخرى</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => nativeCameraInputRef.current?.click()}
                      className="sm:hidden flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                      <Camera className="w-3.5 h-3.5 text-emerald-600" />
                      <span>كاميرا الهاتف</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => galleryInputRef.current?.click()}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <ImagePlus className="w-3.5 h-3.5 text-indigo-600" />
                      <span>إضافة من الاستوديو</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {images.map((img, idx) => (
                    <div
                      key={img.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 overflow-hidden flex flex-col"
                    >
                      <div className="relative aspect-[16/10] bg-slate-200 dark:bg-slate-800">
                        <BlobImage
                          blob={img.blob}
                          previewUrl={img.previewDataUrl}
                          alt={img.caption || IMAGE_CATEGORY_LABELS[img.category]}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            void requestDelete({
                              itemName: img.caption || `صورة #${idx + 1}`,
                              itemType: 'صورة في الإدخال الذكي',
                              recoverable: false,
                              onConfirm: () => {
                                setImages((prev) => prev.filter((item) => item.id !== img.id));
                              },
                            });
                          }}
                          className="absolute top-2 left-2 p-1.5 rounded-lg bg-rose-600/90 text-white hover:bg-rose-700"
                          title="إزالة الصورة"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        <span className="absolute top-2 right-2 px-2 py-0.5 rounded bg-slate-900/75 text-white text-[11px] font-semibold">
                          صورة #{idx + 1}
                        </span>
                      </div>
                      <div className="p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <select
                          value={img.category}
                          onChange={(e) =>
                            setImages((prev) =>
                              prev.map((item) =>
                                item.id === img.id
                                  ? { ...item, category: e.target.value as ImageCategory }
                                  : item
                              )
                            )
                          }
                          className="w-full min-w-0 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                        >
                          <option value="carton_front">واجهة العلبة الأمامية</option>
                          <option value="carton_back">ظهر العلبة / التركيب</option>
                          <option value="side_right">الجانب الأيمن</option>
                          <option value="side_left">الجانب الأيسر</option>
                          <option value="blister">صورة الشريط</option>
                          <option value="tablet">الأقراص / الكبسولات</option>
                          <option value="bottle">الزجاجة / الأمبول</option>
                          <option value="leaflet">النشرة الداخلية</option>
                          <option value="barcode_image">صورة الباركود</option>
                          <option value="enhanced">صورة محسّنة (الاستوديو الذكي)</option>
                          <option value="carton">صورة العلبة (قديم)</option>
                          <option value="other">زاوية أخرى</option>
                        </select>
                        <input
                          type="text"
                          value={img.caption}
                          onChange={(e) =>
                            setImages((prev) =>
                              prev.map((item) =>
                                item.id === img.id ? { ...item, caption: e.target.value } : item
                              )
                            )
                          }
                          placeholder="مثال: الخلفية / التركيب"
                          className="w-full min-w-0 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                        />
                        <div className="sm:col-span-2 grid grid-cols-2 gap-1.5 pt-0.5">
                          <button
                            type="button"
                            disabled={Boolean(isolatingImageId)}
                            onClick={() => void handleQuickIsolateImage(img)}
                            className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-[11px] font-semibold disabled:opacity-50"
                          >
                            {isolatingImageId === img.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                            ) : (
                              <Box className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>{isolatingImageId === img.id ? 'جاري العزل 3D...' : 'عزل الخلفية + 3D'}</span>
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
                      </div>
                    </div>
                  ))}
                </div>

                {renderEngineSelector(true)}

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-2.5">
                  <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeClinicalLookup}
                      onChange={(e) => setIncludeClinicalLookup(e.target.checked)}
                      className="mt-0.5 accent-sky-600"
                    />
                    <span>
                      استكمال البيانات السريرية (آلية العمل، الاستخدامات، الموانع، الآثار، الجرعة، التداخلات) من مصادر طبية موثوقة مثل FDA / DailyMed / EMA / NHS مع توثيق رابط المصدر.
                    </span>
                  </label>
                  {hintBarcode && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      سيتم ربط الباركود الممسوح: <span className="font-mono font-semibold">{hintBarcode}</span>
                    </div>
                  )}
                </div>

                <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setStep('choose')}
                    className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                    <span>تغيير الطريقة</span>
                  </button>

                  <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onFallbackManual({ barcode: hintBarcode, images });
                        onClose();
                      }}
                      className="w-full sm:w-auto px-3.5 py-2.5 sm:py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-center"
                    >
                      إدخال يدوي بهذه الصور
                    </button>
                    <button
                      type="button"
                      disabled={images.length === 0 || isRequestBusy || cooldownSeconds > 0}
                      onClick={() => void runImageAnalysis()}
                      className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-semibold disabled:opacity-40"
                    >
                      <Sparkles className="w-4 h-4 shrink-0" />
                      <span>
                        {cooldownSeconds > 0
                          ? `انتظر ${cooldownSeconds} ث`
                          : isRequestBusy
                            ? 'جارٍ التحليل...'
                            : 'تحليل الصور بالذكاء الاصطناعي'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 3: ANALYZING WITH LIVE PREVIEW & 5-STAGE CHECKLIST */}
            {!providersOpen && step === 'analyzing' && (
              <div className="py-4 space-y-5">
                {images.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      معاينة الصور المختارة ({images.length})
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {images.map((img, idx) => (
                        <div
                          key={img.id}
                          className="relative aspect-[16/10] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800"
                        >
                          <BlobImage
                            blob={img.blob}
                            previewUrl={img.previewDataUrl}
                            alt={img.caption || `صورة الدواء ${idx + 1}`}
                          />
                          <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-slate-900/75 text-white text-[10px] font-semibold">
                            #{idx + 1}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="p-4 rounded-2xl border border-sky-200 dark:border-sky-800 bg-sky-50/50 dark:bg-sky-950/25 space-y-3.5">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-sky-100 dark:bg-sky-900/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                      <Loader2 className="w-5 h-5 animate-spin" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white break-words">
                        {loadingImagesNote || analyzingLabel || 'جارٍ تحليل صورة الدواء بالذكاء الاصطناعي...'}
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        يتم البحث المتوازي عبر المصادر الموثقة (SFDA · OpenFDA · DailyMed · RxNorm · MedlinePlus · PubMed) دون حفظ تلقائي
                      </p>
                      <div className="flex flex-wrap gap-1 mt-2">
                        {(mode === 'generic_search'
                          ? ['OpenFDA Labels', 'OpenFDA NDC', 'NIH RxNorm', 'DailyMed', 'MedlinePlus', 'PubMed', 'SFDA', 'EMA/WHO/Web']
                          : ['SFDA', 'OpenFDA', 'DailyMed', 'RxNorm', 'MedlinePlus', 'PubMed']
                        ).map((src) => (
                          <span
                            key={src}
                            className="px-1.5 py-0.5 rounded bg-white/80 dark:bg-slate-900/70 border border-sky-200 dark:border-sky-800 text-[10px] font-mono text-sky-700 dark:text-sky-300"
                          >
                            {src}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  {mode !== 'barcode' && mode !== 'generic_search' && (
                    <ol className="space-y-2 pt-1">
                      {IMAGE_ANALYSIS_STAGES.map((st, idx) => {
                        const currentIdx = IMAGE_ANALYSIS_STAGES.findIndex((s) => s.id === analysisStage);
                        const isDone = idx < currentIdx || (analysisStage === 'completed' && idx === currentIdx);
                        const isActive = idx === currentIdx && analysisStage !== 'completed';
                        return (
                          <li
                            key={st.id}
                            className={`flex items-center gap-2.5 text-xs ${
                              isDone
                                ? 'text-emerald-700 dark:text-emerald-300 font-semibold'
                                : isActive
                                  ? 'text-sky-700 dark:text-sky-300 font-bold'
                                  : 'text-slate-400 dark:text-slate-500'
                            }`}
                          >
                            {isDone ? (
                              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                            ) : isActive ? (
                              <Loader2 className="w-4 h-4 shrink-0 animate-spin text-sky-600 dark:text-sky-400" />
                            ) : (
                              <span className="w-4 h-4 rounded-full border border-current flex items-center justify-center text-[10px] shrink-0">
                                {idx + 1}
                              </span>
                            )}
                            <span>{st.label}</span>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      activeAbortRef.current?.abort();
                      activeAbortRef.current = null;
                      setStep(images.length > 0 ? 'photos' : 'choose');
                    }}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    إلغاء / رجوع
                  </button>
                </div>
              </div>
            )}

            {/* STEP 4: DUPLICATE BARCODE PREVENTION */}
            {!providersOpen && step === 'duplicate-barcode' && duplicateDrug && (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex items-start gap-3">
                  <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1 text-xs">
                    <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                      هذا الدواء مسجل مسبقاً في موسوعتك (تم منع التكرار)
                    </h3>
                    <p className="text-amber-800 dark:text-amber-300">
                      الباركود <span className="font-mono font-semibold">{hintBarcode}</span> مرتبط بالفعل بدواء مسجل ولا يمكن إضافته مرتين بنفس الباركود.
                    </p>
                  </div>
                </div>

                <div className="p-3.5 sm:p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {duplicateDrug.brandName || duplicateDrug.genericName}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {[
                        duplicateDrug.genericName,
                        duplicateDrug.strength,
                        duplicateDrug.dosageForm,
                        duplicateDrug.manufacturer,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenExistingDrug(duplicateDrug.id);
                      onClose();
                    }}
                    className="w-full sm:w-auto px-4 py-2.5 sm:py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold shrink-0 text-center"
                  >
                    فتح الدواء المسجل
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDuplicateDrug(null);
                      unlockScannerAudio();
                      setBarcodeScannerOpen(true);
                    }}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    مسح باركود آخر
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep('choose')}
                    className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    رجوع للخيارات
                  </button>
                </div>
              </div>
            )}

            {/* STEP 5: ERROR, UNCLEAR IMAGE, OR UNKNOWN BARCODE */}
            {!providersOpen && step === 'error-or-unclear' && (
              <div className="space-y-4">
                {images.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {images.map((img, idx) => (
                      <div
                        key={img.id}
                        className="relative aspect-[16/10] rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800"
                      >
                        <BlobImage
                          blob={img.blob}
                          previewUrl={img.previewDataUrl}
                          alt={img.caption || `صورة ${idx + 1}`}
                        />
                      </div>
                    ))}
                  </div>
                )}

                <div className="p-3.5 sm:p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1.5 text-xs min-w-0 flex-1">
                    <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                      {errorKind === 'unclear'
                        ? 'الصورة غير واضحة بما يكفي'
                        : errorKind === 'unknown-barcode'
                          ? 'باركود غير معروف في القواعد الخارجية'
                          : 'تعذر إتمام التحليل الذكي حالياً'}
                    </h3>
                    <p className="text-amber-800 dark:text-amber-300 leading-relaxed break-words">
                      {errorMessage}
                    </p>
                    {errorMeta?.httpStatus === 429 && (
                      <div className="pt-1 space-y-1 text-[11px] text-amber-900/90 dark:text-amber-200/90">
                        <div className="font-mono opacity-85 break-all">
                          HTTP {errorMeta.httpStatus}
                          {errorMeta.apiStatus ? ` · ${errorMeta.apiStatus}` : ''}
                          {errorMeta.quotaLimit ? ` · Limit: ${errorMeta.quotaLimit}/day` : ''}
                        </div>
                        {errorMeta.quotaScope === 'daily_exhausted' && errorMeta.retryAfterSeconds ? (
                          <div className="font-semibold">
                            تتجدد الحصة المجانية تلقائياً بعد نحو {formatArabicDuration(errorMeta.retryAfterSeconds)}.
                          </div>
                        ) : cooldownSeconds > 0 ? (
                          <div className="font-semibold">
                            يمكن إعادة المحاولة تلقائياً أو يدوياً بعد: {cooldownSeconds} ثانية
                          </div>
                        ) : null}
                      </div>
                    )}
                    {errorTechnical && (
                      <div className="pt-2 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-amber-900 dark:text-amber-200">
                            تفاصيل الخطأ التقني الدقيق (Gemini):
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyTechnicalError(errorTechnical)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/90 dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-[11px] font-semibold text-amber-900 dark:text-amber-200 hover:bg-white"
                          >
                            <Copy className="w-3 h-3" />
                            <span>{copiedTechError ? 'تم النسخ' : 'نسخ نص الخطأ التقني'}</span>
                          </button>
                        </div>
                        <pre
                          dir="ltr"
                          className="text-[11px] font-mono bg-white/90 dark:bg-slate-950/80 border border-amber-200 dark:border-amber-800/80 rounded-lg p-2.5 whitespace-pre-wrap break-all text-left text-amber-950 dark:text-amber-100 max-h-48 overflow-y-auto"
                        >
                          {errorTechnical}
                        </pre>
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:flex sm:flex-wrap sm:items-center gap-2">
                  {errorKind === 'unknown-barcode' && (
                    <button
                      type="button"
                      onClick={() => setCameraModalOpen(true)}
                      className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
                    >
                      <Camera className="w-4 h-4 shrink-0" />
                      <span>الانتقال إلى التعرف بالصورة</span>
                    </button>
                  )}

                  {errorKind === 'unclear' && (
                    <>
                      <button
                        type="button"
                        onClick={() => setCameraModalOpen(true)}
                        className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
                      >
                        <Camera className="w-4 h-4 shrink-0" />
                        <span>التقاط صورة أوضح بالكاميرا</span>
                      </button>
                      <label
                        htmlFor="smart-gallery-file-input"
                        className="w-full sm:w-auto cursor-pointer flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                      >
                        <ImagePlus className="w-4 h-4 shrink-0" />
                        <span>اختيار صورة أخرى</span>
                      </label>
                    </>
                  )}

                  {errorKind === 'network' && (
                    <>
                      {(mode === 'barcode' && hintBarcode) ||
                      (mode === 'generic_search' && genericSearchQuery.trim().length >= 2) ||
                      images.length > 0 ? (
                        <button
                          type="button"
                          disabled={isRequestBusy || cooldownSeconds > 0}
                          onClick={() => {
                            if (mode === 'barcode' && hintBarcode) {
                              void runBarcodeAnalysis(hintBarcode, lastScannedParsed || undefined);
                            } else if (mode === 'generic_search' && genericSearchQuery.trim().length >= 2) {
                              void runGenericSearchAnalysis(genericSearchQuery, { forceRefresh: true });
                            } else if (images.length > 0) {
                              void runImageAnalysis(images, undefined, { forceRefresh: true });
                            }
                          }}
                          className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold disabled:opacity-45"
                        >
                          <RefreshCw className="w-4 h-4 shrink-0" />
                          <span>
                            {cooldownSeconds > 0
                              ? `إعادة المحاولة بعد ${cooldownSeconds} ث`
                              : 'إعادة المحاولة'}
                          </span>
                        </button>
                      ) : null}
                      {mode !== 'generic_search' ? (
                        <label
                          htmlFor="smart-gallery-file-input"
                          className="w-full sm:w-auto cursor-pointer flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                        >
                          <ImagePlus className="w-4 h-4 shrink-0" />
                          <span>اختيار صورة أخرى</span>
                        </label>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setStep('choose')}
                          className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                        >
                          <Search className="w-4 h-4 shrink-0" />
                          <span>تعديل الاسم العلمي</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setProvidersOpen(true);
                          void loadProvidersSnapshot(true);
                        }}
                        className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200 text-xs font-semibold hover:bg-emerald-100 dark:hover:bg-emerald-900/40"
                      >
                        <Settings className="w-4 h-4 shrink-0" />
                        <span>فحص حالة Gemini وتفاصيل الاتصال</span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      onFallbackManual({ barcode: hintBarcode, images });
                      onClose();
                    }}
                    className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <PenLine className="w-4 h-4 shrink-0" />
                    <span>الإدخال اليدوي مع الاحتفاظ بالبيانات</span>
                  </button>

                  {images.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setStep('photos')}
                      className="w-full sm:w-auto px-3.5 py-2.5 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-center"
                    >
                      مراجعة الصور ({images.length})
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* STEP 6: STRUCTURED PRE-FORM PREVIEW */}
            {!providersOpen && step === 'preview' && draft && (
              <div className="space-y-4">
                {previewDuplicateMatch && (
                  <div
                    role="alert"
                    className={`p-3.5 sm:p-4 rounded-xl border-2 space-y-2.5 shadow-sm ${
                      previewDuplicateMatch.tier === 'confirmed_duplicate'
                        ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-700'
                        : 'bg-amber-50 dark:bg-amber-950/35 border-amber-300 dark:border-amber-700'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <ShieldAlert
                        className={`w-5 h-5 shrink-0 mt-0.5 ${
                          previewDuplicateMatch.tier === 'confirmed_duplicate'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      />
                      <div className="min-w-0 flex-1 space-y-1 text-xs">
                        <div
                          className={`font-bold text-sm ${
                            previewDuplicateMatch.tier === 'confirmed_duplicate'
                              ? 'text-rose-900 dark:text-rose-200'
                              : 'text-amber-900 dark:text-amber-200'
                          }`}
                        >
                          {previewDuplicateMatch.tier === 'confirmed_duplicate'
                            ? 'تطابق مؤكد: هذا الدواء موجود مسبقاً في قاعدة البيانات'
                            : 'تشابه يحتاج إلى مراجعة قبل الحفظ'}
                        </div>
                        <p
                          className={`leading-relaxed ${
                            previewDuplicateMatch.tier === 'confirmed_duplicate'
                              ? 'text-rose-800 dark:text-rose-300'
                              : 'text-amber-900 dark:text-amber-200'
                          }`}
                        >
                          {previewDuplicateMatch.reason}:{' '}
                          <strong className="font-bold">
                            {previewDuplicateMatch.drug.brandName ||
                              previewDuplicateMatch.drug.genericName}
                          </strong>
                          {[
                            previewDuplicateMatch.drug.genericName,
                            previewDuplicateMatch.drug.strength,
                            previewDuplicateMatch.drug.dosageForm,
                            previewDuplicateMatch.drug.manufacturer,
                          ]
                            .filter(Boolean)
                            .join(' · ')
                            ? ` (${[
                                previewDuplicateMatch.drug.genericName,
                                previewDuplicateMatch.drug.strength,
                                previewDuplicateMatch.drug.dosageForm,
                                previewDuplicateMatch.drug.manufacturer,
                              ]
                                .filter(Boolean)
                                .join(' · ')})`
                            : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onOpenExistingDrug(previewDuplicateMatch.drug.id);
                          onClose();
                        }}
                        className={`px-3.5 py-1.5 rounded-lg text-white text-xs font-semibold ${
                          previewDuplicateMatch.tier === 'confirmed_duplicate'
                            ? 'bg-rose-600 hover:bg-rose-700'
                            : 'bg-amber-600 hover:bg-amber-700'
                        }`}
                      >
                        فتح الدواء المسجل مسبقاً
                      </button>
                      {previewEvaluationWithPackaging && (
                        <button
                          type="button"
                          onClick={() => setConflictModalOpen(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <GitCompare className="w-3.5 h-3.5" />
                          <span>مقارنة تفصيلية</span>
                        </button>
                      )}
                      <span className="text-[11px] opacity-85">
                        {previewDuplicateMatch.tier === 'confirmed_duplicate'
                          ? 'سيُمنع الحفظ المكرر — افتح الدواء الموجود أو عدّل البيانات المميزة'
                          : 'راجع الفروق ثم أكّد إذا كان صنفاً مستقلاً'}
                      </span>
                    </div>
                  </div>
                )}

                {(packagingCheckResult?.clarityWarningAr ||
                  (packagingCheckResult?.advisories &&
                    packagingCheckResult.advisories.length > 0)) && (
                  <div className="p-3 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 text-xs text-sky-900 dark:text-sky-200 space-y-1">
                    <div className="font-bold flex items-center gap-1.5">
                      <Camera className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                      <span>تنبيه التحقق البصري من صورة العبوة (استرشادي)</span>
                    </div>
                    {packagingCheckResult.clarityWarningAr && (
                      <p>{packagingCheckResult.clarityWarningAr}</p>
                    )}
                    {packagingCheckResult.advisories.map((adv) => (
                      <p key={adv.drugId}>• {adv.reasonAr}</p>
                    ))}
                  </div>
                )}

                {/* Stage 5 Completion + Confidence Banner */}
                <div
                  className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
                    CONFIDENCE_STYLES[draft.confidence].badge
                  }`}
                >
                  <div className="space-y-0.5 text-xs min-w-0 flex-1">
                    <div className="font-bold flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>
                        اكتمل التحليل، راجع البيانات — {CONFIDENCE_STYLES[draft.confidence].label} ({draft.confidenceScore}%)
                      </span>
                    </div>
                    {draft.confidenceReason && (
                      <p className="opacity-90 leading-relaxed break-words">{draft.confidenceReason}</p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <label
                      htmlFor="smart-gallery-file-input"
                      className="cursor-pointer flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-current/20 text-[11px] font-semibold"
                    >
                      <ImagePlus className="w-3 h-3" />
                      <span>إضافة صورة أخرى</span>
                    </label>
                    <button
                      type="button"
                      disabled={fetchingAutoImages}
                      onClick={() => void handleFetchSuggestedImages()}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-current/20 text-[11px] font-semibold disabled:opacity-50"
                      title="جلب صور العبوة الرسمية من DailyMed أو المصادر الموثقة"
                    >
                      {fetchingAutoImages ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Wand2 className="w-3 h-3" />
                      )}
                      <span>
                        {fetchingAutoImages ? 'جاري جلب الصور...' : 'جلب صور المنتج التلقائية'}
                      </span>
                    </button>
                    {draft.recognitionMode === 'generic_search' && (
                      <button
                        type="button"
                        disabled={isRequestBusy || cooldownSeconds > 0}
                        onClick={() =>
                          void runGenericSearchAnalysis(
                            draft.genericResearchMeta?.queriedGenericName || draft.genericName,
                            { forceRefresh: true }
                          )
                        }
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-current/20 text-[11px] font-semibold disabled:opacity-45"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>تحديث البحث الشامل</span>
                      </button>
                    )}
                    {draft.images.length > 0 && (
                      <button
                        type="button"
                        disabled={isRequestBusy || cooldownSeconds > 0}
                        onClick={() =>
                          void runImageAnalysis(draft.images, undefined, { forceRefresh: true })
                        }
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-current/20 text-[11px] font-semibold disabled:opacity-45"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>إعادة التحليل</span>
                      </button>
                    )}
                  </div>
                </div>

                {draft.aiMeta && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/60 space-y-1 text-[11px] text-emerald-900 dark:text-emerald-200">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Cpu className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="truncate">
                          المحرك النشط: <strong>{draft.aiMeta.providerName}</strong> ·{' '}
                          <span className="font-mono">{draft.aiMeta.modelId}</span>
                          {draft.aiMeta.failoverOccurred && !draft.aiMeta.failoverNoteAr
                            ? ' (تم التبديل التلقائي من مزود ممتلئ الحصة)'
                            : ''}
                        </span>
                      </div>
                      <span className="font-mono font-semibold shrink-0">
                        {draft.aiMeta.latencyMs}ms ·{' '}
                        {draft.aiMeta.isFreeTier
                          ? '0 ر.س (مجاني)'
                          : 'محرك تحليلي'}
                      </span>
                    </div>
                    {draft.aiMeta.failoverNoteAr && (
                      <div className="text-[10px] text-amber-800 dark:text-amber-300">
                        {draft.aiMeta.failoverNoteAr}
                      </div>
                    )}
                    {draft.aiMeta.combinedComparisonNoteAr && (
                      <div className="text-[10px] text-violet-800 dark:text-violet-300">
                        {draft.aiMeta.combinedComparisonNoteAr}
                      </div>
                    )}
                    {draft.aiMeta.evidenceVerificationNoteAr && (
                      <div className="text-[10px] text-slate-600 dark:text-slate-400">
                        {draft.aiMeta.evidenceVerificationNoteAr}
                      </div>
                    )}
                  </div>
                )}

                {draft.translationMeta && (
                  <div className="px-3.5 py-2 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/25 border border-indigo-200 dark:border-indigo-900/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-indigo-900 dark:text-indigo-200">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Languages className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <span className="truncate">
                        محرك الترجمة الطبية: <strong>{draft.translationMeta.engineNameAr}</strong>
                        {draft.translationMeta.translatedFieldCount > 0
                          ? ` (${draft.translationMeta.translatedFieldCount} حقل)`
                          : ''}
                        {draft.translationMeta.cacheHits > 0
                          ? ` · ${draft.translationMeta.cacheHits} مخبأ محلياً`
                          : ''}
                      </span>
                    </div>
                    <span className="font-mono font-semibold shrink-0 text-[10px]">
                      {draft.translationMeta.remainingMonthlyChars !== null &&
                      draft.translationMeta.monthlyLimitChars !== null
                        ? `متبقي ${draft.translationMeta.remainingMonthlyChars.toLocaleString('en-US')} / ${draft.translationMeta.monthlyLimitChars.toLocaleString('en-US')} حرف مجاني`
                        : '0 ر.س · مجاني'}
                    </span>
                  </div>
                )}

                {autoImagesMessage && (
                  <div className="px-3.5 py-2 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 text-xs text-sky-800 dark:text-sky-200">
                    {autoImagesMessage}
                  </div>
                )}

                {/* Official SFDA Price Verification Card (Strictly separated from pharmacy estimates) */}
                {(draft.sfdaPriceMeta || draft.price) && (
                  <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/15 p-3.5 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-bold text-emerald-900 dark:text-emerald-200">
                        <Tag className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <span>السعر الرسمي المعتمد (SFDA)</span>
                      </div>
                      {draft.sfdaPriceMeta?.status === 'official_found' && draft.sfdaPriceMeta.officialPrice ? (
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-mono font-bold tabular-nums">
                          {draft.sfdaPriceMeta.officialPrice} {draft.sfdaPriceMeta.currency || 'SAR'}
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold">
                          السعر الرسمي غير متاح
                        </span>
                      )}
                    </div>

                    {draft.sfdaPriceMeta && (
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                        <span>المصدر: {draft.sfdaPriceMeta.sourceName}</span>
                        {draft.sfdaPriceMeta.updatedAt && (
                          <span className="font-mono">التحديث: {draft.sfdaPriceMeta.updatedAt}</span>
                        )}
                        {draft.sfdaPriceMeta.registrationNumber && (
                          <span className="font-mono">رقم التسجيل: {draft.sfdaPriceMeta.registrationNumber}</span>
                        )}
                        {draft.sfdaPriceMeta.sourceUrl && (
                          <a
                            href={draft.sfdaPriceMeta.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 hover:underline"
                          >
                            <span>المصدر</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    )}

                    {draft.sfdaPriceMeta?.pharmacyPrices && draft.sfdaPriceMeta.pharmacyPrices.length > 0 && (
                      <div className="pt-2 border-t border-emerald-200/60 dark:border-emerald-900/40 space-y-1">
                        <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                          أسعار صيدليات مرجعية (غير رسمية — للعلم فقط):
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {draft.sfdaPriceMeta.pharmacyPrices.map((pp, pIdx) => (
                            <span
                              key={`${pp.pharmacyName}-${pIdx}`}
                              className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]"
                            >
                              {pp.pharmacyName}: <strong className="font-mono">{pp.price} {pp.currency}</strong>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Live 8-Domain Completeness Indicator */}
                {previewCompleteness && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-slate-900 dark:text-white">
                        اكتمال الملف الدوائي عبر 8 محاور
                      </span>
                      <span className="font-mono font-bold text-sky-700 dark:text-sky-400">
                        {previewCompleteness.overallPercent}% ({previewCompleteness.totalFilled}/
                        {previewCompleteness.totalFields})
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-sky-600 transition-all"
                        style={{ width: `${previewCompleteness.overallPercent}%` }}
                      />
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {previewCompleteness.domains.map((dom) => (
                        <div
                          key={dom.id}
                          className="px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] flex items-center justify-between gap-1"
                        >
                          <span className="text-slate-600 dark:text-slate-300 truncate">
                            {dom.label}
                          </span>
                          <span
                            className={`font-mono font-semibold shrink-0 ${
                              dom.filled === dom.total
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : dom.filled > 0
                                  ? 'text-sky-600 dark:text-sky-400'
                                  : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {dom.filled}/{dom.total}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Category Match / Hierarchy Proposal */}
                {draft.categorySuggestion && (
                  <div className="rounded-xl border border-sky-200 dark:border-sky-900/60 bg-sky-50/40 dark:bg-sky-950/20 p-3.5 space-y-1.5 text-xs">
                    <div className="font-bold text-sky-800 dark:text-sky-300">
                      {draft.categorySuggestion.matchedCategoryId
                        ? 'التصنيف الدوائي المطابق في الموسوعة'
                        : 'تصنيف دوائي مقترح (يحتاج موافقتك في النموذج)'}
                    </div>
                    {draft.categorySuggestion.matchedCategoryId ? (
                      <div
                        dir="auto"
                        className="font-semibold text-slate-900 dark:text-white whitespace-normal break-words [overflow-wrap:anywhere] leading-snug"
                      >
                        {draft.categorySuggestion.matchedCategoryPath}
                      </div>
                    ) : (
                      <div
                        dir="auto"
                        className="font-semibold text-slate-900 dark:text-white whitespace-normal break-words [overflow-wrap:anywhere] leading-snug"
                      >
                        {[
                          draft.categorySuggestion.suggestedMainAr || draft.categorySuggestion.suggestedMainEn,
                          draft.categorySuggestion.suggestedSubAr || draft.categorySuggestion.suggestedSubEn,
                          draft.categorySuggestion.suggestedNestedAr || draft.categorySuggestion.suggestedNestedEn,
                        ]
                          .filter(Boolean)
                          .join(' ← ')}
                      </div>
                    )}
                    {draft.categorySuggestion.reason && (
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 whitespace-normal break-words">
                        {draft.categorySuggestion.reason}
                      </p>
                    )}
                  </div>
                )}

                {/* Comprehensive Generic Research Sections (Salts, Forms, Global Brands, Food Interactions, Discrepancies, Source Audit, Alternatives) */}
                {draft.genericResearchMeta && (
                  <div className="space-y-3 rounded-2xl border border-violet-200 dark:border-violet-800/70 bg-violet-50/35 dark:bg-violet-950/15 p-3.5 sm:p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200">
                        <BookOpen className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
                        <span>
                          نتائج البحث الشامل: {draft.genericResearchMeta.canonicalEnglishName || draft.genericResearchMeta.queriedGenericName}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setGenericReviewFocus((prev) => (prev === 'all' ? 'summary' : 'all'))
                        }
                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-violet-200 dark:border-violet-700 text-[11px] font-semibold text-violet-700 dark:text-violet-300"
                      >
                        {genericReviewFocus === 'all' ? 'عرض مختصر' : 'مراجعة كافة التفاصيل'}
                      </button>
                    </div>

                    {draft.genericResearchMeta.normalizedVariants.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          الأملاح والصيغ الكيميائية المكتشفة:
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {draft.genericResearchMeta.normalizedVariants.map((variant) => (
                            <span
                              key={variant}
                              className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-violet-200 dark:border-violet-800 text-[11px] font-medium text-slate-800 dark:text-slate-200"
                            >
                              {variant}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Formulations & Concentrations (Never assume a single dose) */}
                    {draft.genericResearchMeta.formulations.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                          <FlaskConical className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                          <span>
                            التركيزات والأشكال الدوائية واختلاف الجرعات ({draft.genericResearchMeta.formulations.length})
                          </span>
                        </div>
                        <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg px-2.5 py-1.5">
                          تنبيه صيدلاني: تختلف الجرعة وطريقة الإعطاء حسب الملح والتركيز والشكل الدوائي. يمكنك اختيار الصيغة المطلوب حفظها أدناه:
                        </p>
                        <div className="space-y-2 max-h-60 overflow-y-auto">
                          {draft.genericResearchMeta.formulations.map((formItem, idx) => (
                            <div
                              key={`${formItem.saltOrVariant}-${formItem.dosageForm}-${formItem.strength}-${idx}`}
                              className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs flex flex-col sm:flex-row sm:items-start justify-between gap-2"
                            >
                              <div className="min-w-0 space-y-1">
                                <div className="font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-1.5">
                                  <span>{formItem.dosageForm || 'شكل دوائي'}</span>
                                  {formItem.strength && (
                                    <span className="px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 font-mono text-[11px]">
                                      {formItem.strength}
                                    </span>
                                  )}
                                  {formItem.saltOrVariant && (
                                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                      ({formItem.saltOrVariant})
                                    </span>
                                  )}
                                </div>
                                {formItem.dosingNote && (
                                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                                    {formItem.dosingNote}
                                  </p>
                                )}
                                {formItem.brands.length > 0 && (
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    أمثلة تجارية: {formItem.brands.slice(0, 5).join('، ')}
                                  </div>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setDraft((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          dosageForm: formItem.dosageForm || prev.dosageForm,
                                          strength: formItem.strength || prev.strength,
                                          administration: formItem.route || prev.administration,
                                          brandName: formItem.brands[0] || prev.brandName,
                                        }
                                      : prev
                                  )
                                }
                                className="self-start shrink-0 px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-100"
                              >
                                اعتماد هذه الصيغة
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* International Brands with Country & Manufacturer */}
                    {genericReviewFocus === 'all' &&
                      draft.genericResearchMeta.internationalBrands.length > 0 && (
                        <div className="space-y-2">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                            <Building2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                            <span>
                              الأسماء التجارية في مختلف الدول والشركات المصنعة ({draft.genericResearchMeta.internationalBrands.length})
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto">
                            {draft.genericResearchMeta.internationalBrands.map((b, bIdx) => (
                              <div
                                key={`${b.brandName}-${b.country}-${bIdx}`}
                                className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs flex items-start justify-between gap-2"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <div className="font-bold text-slate-900 dark:text-white truncate">
                                    {b.brandName}
                                  </div>
                                  <div className="text-[11px] text-slate-600 dark:text-slate-300">
                                    الدولة: {b.country} · الشركة: {b.manufacturer}
                                  </div>
                                  {(b.strength || b.dosageForm) && (
                                    <div className="text-[10px] text-slate-500">
                                      {[b.strength, b.dosageForm].filter(Boolean).join(' · ')}
                                    </div>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDraft((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            brandName: b.brandName,
                                            manufacturer:
                                              b.manufacturer && b.manufacturer !== 'غير محدد'
                                                ? b.manufacturer
                                                : prev.manufacturer,
                                            countryOfOrigin:
                                              b.country && b.country !== 'غير محدد'
                                                ? b.country
                                                : prev.countryOfOrigin,
                                            strength: b.strength || prev.strength,
                                            dosageForm: b.dosageForm || prev.dosageForm,
                                          }
                                        : prev
                                    )
                                  }
                                  className="shrink-0 px-2 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50"
                                >
                                  اعتماد
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                    {/* Food Interactions */}
                    {draft.genericResearchMeta.foodInteractions && (
                      <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/70 space-y-1 text-xs">
                        <div className="flex items-center gap-1.5 font-bold text-amber-800 dark:text-amber-300">
                          <Utensils className="w-3.5 h-3.5 shrink-0" />
                          <span>التداخلات الغذائية وتوقيت الطعام</span>
                        </div>
                        <p className="text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                          {draft.genericResearchMeta.foodInteractions}
                        </p>
                      </div>
                    )}

                    {/* Reference Price References */}
                    {genericReviewFocus === 'all' &&
                      draft.genericResearchMeta.priceReferences.length > 0 && (
                        <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/70 space-y-1.5 text-xs">
                          <div className="flex items-center gap-1.5 font-bold text-emerald-800 dark:text-emerald-300">
                            <Tag className="w-3.5 h-3.5 shrink-0" />
                            <span>الأسعار المرجعية الموثقة</span>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {draft.genericResearchMeta.priceReferences.map((pr, pIdx) => {
                              const safePrUrl = sanitizeSafeHref(pr.sourceUrl);
                              return (
                                <div
                                  key={`${pr.countryOrMarket}-${pIdx}`}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-[11px]"
                                >
                                  <span className="font-semibold">{pr.countryOrMarket}:</span>{' '}
                                  <strong className="font-mono">
                                    {pr.priceText} {pr.currency}
                                  </strong>{' '}
                                  <span className="text-slate-500">
                                    ({pr.isOfficial ? 'رسمي' : 'مرجعي'} · {pr.sourceName}
                                    {pr.updatedAt ? ` · ${pr.updatedAt}` : ''})
                                  </span>
                                  {safePrUrl && (
                                    <a
                                      href={safePrUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-0.5 mr-1 text-sky-700 dark:text-sky-400 hover:underline"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                    {/* Discrepancies Between References */}
                    {draft.genericResearchMeta.discrepancies.length > 0 && (
                      <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/25 border border-amber-300 dark:border-amber-700 space-y-2 text-xs">
                        <div className="flex items-center gap-1.5 font-bold text-amber-900 dark:text-amber-200">
                          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                          <span>اختلافات وتباينات بين المراجع العلمية</span>
                        </div>
                        <div className="space-y-2">
                          {draft.genericResearchMeta.discrepancies.map((disc, dIdx) => (
                            <div
                              key={`${disc.topic}-${dIdx}`}
                              className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 space-y-1"
                            >
                              <div className="font-bold text-slate-900 dark:text-white">{disc.topic}</div>
                              <p className="text-[11px] text-slate-700 dark:text-slate-200">{disc.summaryAr}</p>
                              {disc.detailsBySource.length > 0 && (
                                <ul className="space-y-0.5 pt-1 text-[11px] text-slate-600 dark:text-slate-300">
                                  {disc.detailsBySource.map((ds, sIdx) => (
                                    <li key={`${ds.sourceName}-${sIdx}`}>
                                      <strong>{ds.sourceName}:</strong> {ds.statementAr}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Local & Scientific Alternatives (Same Active Ingredient + Strength + Dosage Form) */}
                    {(localAlternativeMatches.exactMatches.length > 0 ||
                      localAlternativeMatches.sameIngredientMatches.length > 0 ||
                      draft.genericResearchMeta.recommendedAlternatives.length > 0) && (
                      <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-800 space-y-2 text-xs">
                        <div className="flex items-center gap-1.5 font-bold text-sky-800 dark:text-sky-300">
                          <Pill className="w-3.5 h-3.5 shrink-0" />
                          <span>البدائل المتطابقة والمقترحة (نفس المادة الفعالة والتركيز والشكل الدوائي)</span>
                        </div>

                        {localAlternativeMatches.exactMatches.length > 0 && (
                          <div className="space-y-1">
                            <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                              بدائل مطابقة مسجلة في مكتبتك المحلية:
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {localAlternativeMatches.exactMatches.map((alt) => (
                                <button
                                  key={alt.id}
                                  type="button"
                                  onClick={() => {
                                    onOpenExistingDrug(alt.id);
                                    onClose();
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200 hover:underline"
                                >
                                  {alt.brandName || alt.genericName} ({alt.strength} · {alt.dosageForm})
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {localAlternativeMatches.sameIngredientMatches.length > 0 && (
                          <div className="space-y-1">
                            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                              أدوية بنفس المادة الفعالة في مكتبتك (تختلف بالتركيز أو الشكل):
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {localAlternativeMatches.sameIngredientMatches.map((alt) => (
                                <button
                                  key={alt.id}
                                  type="button"
                                  onClick={() => {
                                    onOpenExistingDrug(alt.id);
                                    onClose();
                                  }}
                                  className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-200 hover:underline"
                                >
                                  {alt.brandName || alt.genericName}
                                  {alt.strength || alt.dosageForm
                                    ? ` (${[alt.strength, alt.dosageForm].filter(Boolean).join(' · ')})`
                                    : ''}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {draft.genericResearchMeta.recommendedAlternatives.length > 0 && (
                          <div className="space-y-1">
                            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                              البدائل المتطابقة في المراجع العالمية:
                            </div>
                            <div className="space-y-1">
                              {draft.genericResearchMeta.recommendedAlternatives.map((ra, rIdx) => (
                                <div
                                  key={`${ra.genericName}-${rIdx}`}
                                  className="p-2 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-[11px]"
                                >
                                  <strong>{ra.brandExample || ra.genericName}</strong>{' '}
                                  {[ra.strength, ra.dosageForm].filter(Boolean).join(' · ')
                                    ? `(${[ra.strength, ra.dosageForm].filter(Boolean).join(' · ')})`
                                    : ''}
                                  {ra.noteAr ? ` — ${ra.noteAr}` : ''}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Source Accessibility Audit */}
                    {genericReviewFocus === 'all' &&
                      draft.genericResearchMeta.sourceAudit.length > 0 && (
                        <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                          <div className="font-bold text-slate-900 dark:text-white">
                            تقرير شفافية المصادر وقابلية الوصول ({draft.genericResearchMeta.sourceAudit.length})
                          </div>
                          <div className="space-y-1.5">
                            {draft.genericResearchMeta.sourceAudit.map((sa) => {
                              const safeSaUrl = sanitizeSafeHref(sa.url);
                              const badgeCls =
                                sa.status === 'success'
                                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                  : sa.status === 'restricted'
                                    ? 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                                    : sa.status === 'error'
                                      ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                      : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300';
                              const badgeLabel =
                                sa.status === 'success'
                                  ? 'تم الوصول'
                                  : sa.status === 'restricted'
                                    ? 'مقيد / مدفوع'
                                    : sa.status === 'error'
                                      ? 'تعذر مؤقت'
                                      : 'لا توجد سجلات';
                              return (
                                <div
                                  key={sa.id}
                                  className="flex flex-wrap items-start justify-between gap-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-950/50 border border-slate-200/80 dark:border-slate-800 text-[11px]"
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                                      <span>{sa.name}</span>
                                      {safeSaUrl && (
                                        <a
                                          href={safeSaUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="text-sky-600 dark:text-sky-400 hover:underline"
                                        >
                                          <ExternalLink className="w-3 h-3" />
                                        </a>
                                      )}
                                    </div>
                                    <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                                      {sa.noteAr}
                                    </div>
                                  </div>
                                  <span className={`px-2 py-0.5 rounded font-semibold shrink-0 ${badgeCls}`}>
                                    {badgeLabel}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                  </div>
                )}

                {/* Attached Images Thumbnail Strip */}
                {draft.images.length > 0 && (
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                    {draft.images.map((img, idx) => (
                      <div
                        key={img.id}
                        className="relative aspect-[16/10] rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800"
                      >
                        <BlobImage
                          blob={img.blob}
                          previewUrl={img.previewDataUrl}
                          alt={img.caption || `صورة الدواء ${idx + 1}`}
                        />
                        <span className="absolute top-1 right-1 px-1.5 py-0.5 rounded bg-slate-900/75 text-white text-[10px] font-semibold">
                          #{idx + 1} · {IMAGE_CATEGORY_LABELS[img.category] || 'صورة'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            void requestDelete({
                              itemName: img.caption || `صورة الدواء #${idx + 1}`,
                              itemType: 'صورة في معاينة الإدخال الذكي',
                              recoverable: false,
                              onConfirm: () => {
                                const nextImgs = draft.images.filter((x) => x.id !== img.id);
                                setImages(nextImgs);
                                setDraft((prev) => (prev ? { ...prev, images: nextImgs } : prev));
                              },
                            });
                          }}
                          className="absolute bottom-1 left-1 p-1 rounded bg-rose-600/85 hover:bg-rose-700 text-white"
                          title="حذف هذه الصورة"
                          aria-label="حذف الصورة"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Tier 1: Packaging Extracted Data */}
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/15 p-4 space-y-2.5">
                  <div className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                    1. بيانات مستخرجة مباشرة من صورة العبوة / الباركود ({packagingFieldsList.length})
                  </div>
                  {packagingFieldsList.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      لم تُستخرج حقول عبوة مباشرة؛ راجع البيانات المرجعية أدناه أو أضفها في النموذج.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {packagingFieldsList.map((item) => {
                        const isEditing = editingPreviewKey === item.key;
                        const isIdentityLtr =
                          item.key === 'brandName' || item.key === 'genericName' || item.key === 'barcode';
                        return (
                          <div
                            key={item.key}
                            className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-emerald-100 dark:border-slate-800 flex items-start justify-between gap-2"
                          >
                            <div className="min-w-0 flex-1 text-xs">
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {item.label}
                              </div>
                              {isEditing ? (
                                <div className="mt-1 space-y-1.5">
                                  <input
                                    type="text"
                                    dir={isIdentityLtr ? 'ltr' : 'auto'}
                                    value={editingPreviewValue}
                                    onChange={(e) => setEditingPreviewValue(e.target.value)}
                                    className="w-full px-2 py-1 rounded border border-sky-400 dark:border-sky-600 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                                  />
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => savePreviewFieldEdit(item.key)}
                                      className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-semibold inline-flex items-center gap-1"
                                    >
                                      <Check className="w-3 h-3" />
                                      <span>حفظ</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingPreviewKey(null)}
                                      className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 text-[10px]"
                                    >
                                      إلغاء
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div
                                  dir={isIdentityLtr ? 'ltr' : 'auto'}
                                  className="font-semibold text-slate-900 dark:text-white break-words mt-0.5"
                                >
                                  {item.value}
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-0.5 shrink-0">
                              {canInlineEditPreviewField(item.key) && !isEditing && (
                                <button
                                  type="button"
                                  onClick={() => startPreviewFieldEdit(item.key, item.value)}
                                  className="p-1 text-slate-400 hover:text-sky-600"
                                  title="تعديل هذه القيمة"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => clearDraftField(item.key)}
                                className="p-1 text-slate-400 hover:text-rose-600"
                                title="استبعاد هذا الحقل"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Tier 2: External Reference Data */}
                <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/15 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-bold text-indigo-800 dark:text-indigo-300">
                      2. بيانات مسترجعة من مصادر خارجية موثوقة ({externalFieldsList.length})
                    </div>
                    {draft.englishSections && Object.keys(draft.englishSections).length > 0 && (
                      <div className="inline-flex rounded-lg border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 p-0.5 text-[11px] font-semibold">
                        <button
                          type="button"
                          onClick={() => setPreviewLang('ar')}
                          className={`px-2 py-0.5 rounded-md transition-colors ${
                            previewLang === 'ar'
                              ? 'bg-indigo-600 text-white'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          العربية (مترجم)
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewLang('en')}
                          className={`px-2 py-0.5 rounded-md transition-colors flex items-center gap-1 ${
                            previewLang === 'en'
                              ? 'bg-indigo-600 text-white'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <Globe className="w-3 h-3" />
                          <span>EN (النص الأصلي)</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {previewLang === 'en' && draft.englishSections && Object.keys(draft.englishSections).length > 0 ? (
                    <div className="space-y-2" dir="ltr">
                      {Object.entries(draft.englishSections).map(([secKey, secVal]) =>
                        secVal ? (
                          <div
                            key={secKey}
                            className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-indigo-100 dark:border-slate-800 text-xs text-left"
                          >
                            <div className="text-[11px] font-bold text-indigo-700 dark:text-indigo-400">
                              {DRUG_FIELD_ARABIC_LABELS[secKey] || secKey}
                            </div>
                            <div className="text-slate-800 dark:text-slate-200 leading-relaxed mt-0.5 whitespace-pre-line">
                              {secVal}
                            </div>
                          </div>
                        ) : null
                      )}
                    </div>
                  ) : externalFieldsList.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      لا توجد حقول مؤكدة من مصدر خارجي (مثل OpenFDA / DailyMed / SFDA) لهذا الدواء.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {externalFieldsList.map((item) => {
                        const provenance = draft.fieldSources[item.key];
                        const needsRev =
                          Boolean(provenance?.needsReview) ||
                          draft.fieldsNeedingReview.includes(item.key);
                        const isEditing = editingPreviewKey === item.key;
                        const isIdentityLtr =
                          item.key === 'brandName' || item.key === 'genericName';
                        return (
                          <div
                            key={item.key}
                            className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-indigo-100 dark:border-slate-800 flex items-start justify-between gap-2"
                          >
                            <div className="min-w-0 text-xs flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-400">
                                  {item.label}
                                </span>
                                <span
                                  className={`px-1.5 py-0.2 rounded text-[10px] font-semibold ${
                                    needsRev
                                      ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                                      : 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                  }`}
                                >
                                  {needsRev ? 'يحتاج مراجعة' : 'مؤكد من المراجع'}
                                </span>
                              </div>
                              {isEditing ? (
                                <div className="mt-1 space-y-1.5">
                                  <textarea
                                    rows={3}
                                    dir={isIdentityLtr ? 'ltr' : 'auto'}
                                    value={editingPreviewValue}
                                    onChange={(e) => setEditingPreviewValue(e.target.value)}
                                    className="w-full p-2 rounded border border-indigo-400 dark:border-indigo-600 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                                  />
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => savePreviewFieldEdit(item.key)}
                                      className="px-2.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-semibold inline-flex items-center gap-1"
                                    >
                                      <Check className="w-3 h-3" />
                                      <span>حفظ التعديل</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingPreviewKey(null)}
                                      className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 text-[10px]"
                                    >
                                      إلغاء
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div
                                  dir={isIdentityLtr ? 'ltr' : 'auto'}
                                  className="text-slate-800 dark:text-slate-200 leading-relaxed mt-0.5 line-clamp-3"
                                >
                                  {item.value}
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-0.5 shrink-0">
                              {canInlineEditPreviewField(item.key) && !isEditing && (
                                <button
                                  type="button"
                                  onClick={() => startPreviewFieldEdit(item.key, item.value)}
                                  className="p-1 text-slate-400 hover:text-indigo-600"
                                  title="تعديل هذا الحقل قبل الحفظ"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => clearDraftField(item.key)}
                                className="p-1 text-slate-400 hover:text-rose-600"
                                title="استبعاد هذا الحقل"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {draft.externalSources.length > 0 && (
                    <div className="pt-2 border-t border-indigo-200/60 dark:border-indigo-900/40 space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        المصادر الخارجية الموثقة:
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {draft.externalSources.map((src, i) => (
                          <a
                            key={`${src.url}-${i}`}
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 text-[11px] text-indigo-700 dark:text-indigo-300 hover:underline"
                          >
                            <span>{src.sourceName}</span>
                            {src.publishedDate && (
                              <span className="text-slate-400 font-mono">
                                ({src.publishedDate})
                              </span>
                            )}
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Tier 3: AI-Suggested Fields Needing Pharmacist Verification */}
                {aiSuggestedFieldsList.length > 0 && (
                  <div className="rounded-xl border border-violet-200 dark:border-violet-900/60 bg-violet-50/40 dark:bg-violet-950/15 p-4 space-y-2.5">
                    <div className="text-xs font-bold text-violet-800 dark:text-violet-300">
                      3. مقترح بالذكاء الاصطناعي — يحتاج مراجعة الصيدلي ({aiSuggestedFieldsList.length})
                    </div>
                    <p className="text-[11px] text-violet-700 dark:text-violet-300/90">
                      هذه الحقول مقترحة بناءً على المادة الفعالة بدون مطابقة خارجية مباشرة ويجب مراجعتها وتعديلها عند الحاجة قبل الحفظ.
                    </p>
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                      {aiSuggestedFieldsList.map((item) => {
                        const isEditing = editingPreviewKey === item.key;
                        const isIdentityLtr =
                          item.key === 'brandName' || item.key === 'genericName';
                        return (
                          <div
                            key={item.key}
                            className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-violet-100 dark:border-slate-800 flex items-start justify-between gap-2"
                          >
                            <div className="min-w-0 flex-1 text-xs">
                              <div className="text-[11px] font-semibold text-violet-700 dark:text-violet-400">
                                {item.label}
                              </div>
                              {isEditing ? (
                                <div className="mt-1 space-y-1.5">
                                  <textarea
                                    rows={3}
                                    dir={isIdentityLtr ? 'ltr' : 'auto'}
                                    value={editingPreviewValue}
                                    onChange={(e) => setEditingPreviewValue(e.target.value)}
                                    className="w-full p-2 rounded border border-violet-400 dark:border-violet-600 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                                  />
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => savePreviewFieldEdit(item.key)}
                                      className="px-2.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-semibold inline-flex items-center gap-1"
                                    >
                                      <Check className="w-3 h-3" />
                                      <span>حفظ التعديل</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingPreviewKey(null)}
                                      className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 text-[10px]"
                                    >
                                      إلغاء
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div
                                  dir={isIdentityLtr ? 'ltr' : 'auto'}
                                  className="text-slate-800 dark:text-slate-200 leading-relaxed mt-0.5 line-clamp-3"
                                >
                                  {item.value}
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-0.5 shrink-0">
                              {canInlineEditPreviewField(item.key) && !isEditing && (
                                <button
                                  type="button"
                                  onClick={() => startPreviewFieldEdit(item.key, item.value)}
                                  className="p-1 text-slate-400 hover:text-violet-600"
                                  title="تعديل هذا الحقل قبل الحفظ"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => clearDraftField(item.key)}
                                className="p-1 text-slate-400 hover:text-rose-600"
                                title="استبعاد هذا الحقل"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Unavailable / Missing Fields Tag */}
                {previewCompleteness && previewCompleteness.allMissingFields.length > 0 && (
                  <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold">
                        حقول {MISSING_FIELD_LABEL} ({previewCompleteness.allMissingFields.length}):
                      </div>
                      <button
                        type="button"
                        disabled={retryingMissing}
                        onClick={() => void handleRetryMissingFields()}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold disabled:opacity-50"
                      >
                        {retryingMissing ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3 h-3" />
                        )}
                        <span>
                          {retryingMissing
                            ? 'جاري استكمال الحقول...'
                            : 'إعادة محاولة جلب الحقول الناقصة'}
                        </span>
                      </button>
                    </div>
                    <div className="leading-relaxed">
                      {previewCompleteness.allMissingFields
                        .map((k) => DRUG_FIELD_ARABIC_LABELS[k] || k)
                        .join(' · ')}
                    </div>
                    {retryMissingError && (
                      <div className="text-[11px] text-rose-700 dark:text-rose-300 font-semibold">
                        {retryMissingError}
                      </div>
                    )}
                  </div>
                )}

                {/* Existing Manual Fields Protection */}
                {hasExistingManualInput && (
                  <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 space-y-2 text-xs">
                    <div className="font-bold text-slate-800 dark:text-slate-200">
                      توجد بيانات مدخلة مسبقاً في النموذج المفتوح:
                    </div>
                    <div className="flex flex-wrap gap-3">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="smart-merge-policy"
                          checked={mergePolicy === 'fill-empty'}
                          onChange={() => setMergePolicy('fill-empty')}
                          className="accent-sky-600"
                        />
                        <span>ملء الحقول الفارغة فقط (حماية مدخلاتي اليدوية)</span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="smart-merge-policy"
                          checked={mergePolicy === 'overwrite'}
                          onChange={() => setMergePolicy('overwrite')}
                          className="accent-sky-600"
                        />
                        <span>استبدال الحقول بالبيانات المستخرجة</span>
                      </label>
                    </div>
                  </div>
                )}

                <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setStep(draft.images.length > 0 ? 'photos' : 'choose')}
                    className="w-full sm:w-auto px-3.5 py-2.5 sm:py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 text-center"
                  >
                    رجوع
                  </button>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    {draft.recognitionMode === 'generic_search' && (
                      <button
                        type="button"
                        onClick={() => setGenericReviewFocus((prev) => (prev === 'all' ? 'summary' : 'all'))}
                        className="w-full sm:w-auto px-3.5 py-2.5 sm:py-2 rounded-xl border border-violet-300 dark:border-violet-700 bg-violet-50 dark:bg-violet-950/30 text-violet-800 dark:text-violet-200 text-xs font-semibold text-center"
                      >
                        مراجعة المعلومات ({allFieldCandidates.filter((f) => f.value.trim()).length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (previewDuplicateMatch && previewEvaluationWithPackaging) {
                          setConflictModalOpen(true);
                          return;
                        }
                        onApplyDraft({ draft, mergePolicy });
                        onClose();
                      }}
                      className={`w-full sm:w-auto flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-white text-xs sm:text-sm font-semibold ${
                        previewDuplicateMatch?.tier === 'confirmed_duplicate'
                          ? 'bg-rose-600 hover:bg-rose-700'
                          : previewDuplicateMatch
                            ? 'bg-amber-600 hover:bg-amber-700'
                            : 'bg-sky-600 hover:bg-sky-700'
                      }`}
                    >
                      <Sparkles className="w-4 h-4 shrink-0" />
                      <span>
                        {previewDuplicateMatch?.tier === 'confirmed_duplicate'
                          ? 'فحص التطابق المؤكد قبل الإدخال'
                          : previewDuplicateMatch
                            ? 'مراجعة التشابه قبل النقل للنموذج'
                            : draft.recognitionMode === 'generic_search'
                              ? 'إضافة إلى ملف الدواء'
                              : 'نقل البيانات إلى نموذج الدواء للمراجعة'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Sub-Modals */}
      <BarcodeScannerModal
        open={barcodeScannerOpen}
        mode="smart-lookup"
        drugs={drugs}
        onClose={() => setBarcodeScannerOpen(false)}
        onSmartBarcodeDetected={handleSmartBarcodeDetected}
      />

      <CameraCaptureModal
        open={cameraModalOpen}
        onClose={() => setCameraModalOpen(false)}
        onCapture={(blob) => void handleCameraCaptured(blob)}
        onCaptureEnhanced={(payload) => void handleCameraEnhancedCaptured(payload)}
      />

      <DrugImageStudioModal
        open={studioOpen}
        initialImages={studioSourceImages}
        initialIndex={studioStartIndex}
        onClose={() => setStudioOpen(false)}
        onSaveEnhanced={handleSmartStudioSaved}
      />

      <DrugConflictModal
        isOpen={conflictModalOpen}
        evaluation={previewEvaluationWithPackaging}
        clarityWarningAr={packagingCheckResult?.clarityWarningAr}
        onClose={() => setConflictModalOpen(false)}
        onOpenExistingDrug={(drugId) => {
          setConflictModalOpen(false);
          onOpenExistingDrug(drugId);
          onClose();
        }}
        onConfirmProceed={
          previewDuplicateMatch?.tier === 'needs_review' && draft
            ? () => {
                setConflictModalOpen(false);
                onApplyDraft({ draft, mergePolicy });
                onClose();
              }
            : undefined
        }
      />
    </>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};

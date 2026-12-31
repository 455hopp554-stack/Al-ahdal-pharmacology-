import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  Barcode,
  BookOpen,
  CalendarClock,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  FileDown,
  FileText,
  GitCompareArrows,
  Globe,
  Heart,
  History,
  Image as ImageIcon,
  Link2,
  Loader2,
  MessageSquarePlus,
  Plus,
  Printer,
  Repeat,
  ShieldAlert,
  Sparkles,
  Star,
  Store,
  Tag,
  Trash2,
  Unlink,
  Wand2,
  X,
  ZoomIn,
} from 'lucide-react';
import type {
  AlternativeLink,
  Category,
  ChangeHistoryEntry,
  DrugBarcode,
  DrugBarcodeStatus,
  DrugBatch,
  DrugFieldTranslation,
  DrugFull,
  DrugInteraction,
  MedicalReference,
  PharmacistNote,
} from '../types/pharmacology';
import type {
  DrugOfficialPriceMeta,
  PriceSearchSourceId,
} from '../types/smartEntry';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, TARGET_SYNC_EMAIL } from '../firebase/firebaseApp';
import {
  deletePublicDrugFieldTranslationLazy,
  publishPublicDrugFieldTranslationLazy,
} from '../services/cloudSyncLazy';
import {
  addDrugBarcode,
  addEnhancedDrugImage,
  deleteDrug,
  deleteDrugBarcode,
  deleteDrugFieldTranslation,
  deleteNote,
  findBarcodeConflict,
  getDrugFieldTranslations,
  getPublicDrugFieldTranslations,
  linkAlternatives,
  linkDrugToCategories,
  saveDrugFieldTranslation,
  saveNote,
  unlinkAlternatives,
  unlinkDrugFromCategory,
  updateDrugBarcode,
  updateDrugPriceOnly,
  type BarcodeConflictInfo,
} from '../db/database';
import { useConfirmDelete } from '../components/DoubleConfirmDeleteProvider';
import { MultiCategoryStarBadge } from '../components/MultiCategoryStarBadge';
import {
  appendPriceHistoryEntry,
  evaluateSafePriceApplication,
  getDrugEnglishSections,
  getDrugSfdaMeta,
  lookupSfdaPriceByBarcodeOrDrug,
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
import { useTransparentConvertedPrice } from '../utils/fxConverter';
import {
  describeAlternativeDifferences,
  findAlternativeCandidates,
  getLinkedAlternativesForDrug,
} from '../utils/alternativesEngine';
import {
  buildCategoryTree,
  flattenCategoryTree,
  getCategoryPath,
} from '../utils/categoriesTree';
import {
  buildCategoryPathLabel,
  getEffectiveDrugCategoryIds,
  getOccupiedCategoryIdsForDrug,
} from '../utils/multiCategoryDrug';
import { getDaysUntilExpiry, getExpiryTier, getExpiryTierMeta } from '../utils/batchExpiry';
import { BlobImage } from '../components/BlobImage';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import { unlockScannerAudio } from '../utils/barcodeAudio';
import { BarcodeSvgVector, RealBarcodeDisplay } from '../components/RealBarcodeDisplay';
import { generateBarcodeSpec } from '../utils/barcodeGenerator';
import { CategoryHierarchyBadges } from '../components/CategoryHierarchyBadges';
import { CrossCategoryNotice } from '../components/CrossCategoryNotice';
import { LinkDrugToCategoryModal } from '../components/LinkDrugToCategoryModal';
import {
  DrugImageStudioModal,
  type StudioSavePayload,
  type StudioSourceImage,
} from '../components/DrugImageStudioModal';
import { IMAGE_CATEGORY_LABELS, ImageLightboxModal } from '../components/ImageLightboxModal';
import { FormattedText } from '../components/FormattedText';
import { RichTextEditor } from '../components/RichTextEditor';
import { hasRichTextContent, stripRichTextFormatting } from '../utils/richText';
import {
  FieldTranslatorControl,
  type ApprovedTranslationPayload,
} from '../components/FieldTranslatorControl';
import { evaluateDrugProfileCompleteness } from '../utils/drugProfileCompleteness';
import { DrugAiCompletionModal } from '../components/DrugAiCompletionModal';
import { persistApprovedCompletionToExistingDrug } from '../utils/applyDrugCompletionSuggestions';

interface DrugDetailViewProps {
  drug: DrugFull;
  categories: Category[];
  allDrugs: DrugFull[];
  allAlternatives: AlternativeLink[];
  /** Optional category context when opened from a specific (possibly linked) category. */
  currentCategoryId?: string | null;
  notes: PharmacistNote[];
  history: ChangeHistoryEntry[];
  batches?: DrugBatch[];
  references?: MedicalReference[];
  isCompared: boolean;
  onBack: () => void;
  onEdit: (drugId: string) => void;
  onOpenDrug: (drugId: string) => void;
  onOpenFullSheet?: (drugId: string) => void;
  onCreateDrugWithBarcode: (barcode: string) => void;
  onOpenCategory: (categoryId: string) => void;
  onToggleFavorite: (drugId: string) => void;
  onToggleCompare: (drugId: string) => void;
  onToggleMarketAvailable?: (drugId: string) => void;
  onOpenAlternatives?: (drugId: string) => void;
  onCheckInteractions?: (drugId: string) => void;
  onOpenExpiry?: (drugId: string) => void;
  onOpenReferences?: (drugId: string) => void;
  onDataChanged: () => Promise<void>;
}

const SEVERITY_META: Record<
  DrugInteraction['severity'],
  { label: string; colorClass: string }
> = {
  major: {
    label: 'تداخل شديد (Major)',
    colorClass:
      'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/60',
  },
  moderate: {
    label: 'تداخل متوسط (Moderate)',
    colorClass:
      'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/60',
  },
  minor: {
    label: 'تداخل بسيط (Minor)',
    colorClass:
      'text-sky-800 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800/60',
  },
  unknown: {
    label: 'غير محدد (Unknown)',
    colorClass:
      'text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700',
  },
  info: {
    label: 'ملاحظة تداخل',
    colorClass:
      'text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700',
  },
};

const BARCODE_DESCRIPTION_PRESETS = [
  'الباركود الأساسي',
  'الباركود الجديد',
  'الباركود القديم',
  'عبوة بديلة',
  'حجم عبوة مختلف',
  'تغليف جديد',
  'شركة مصنعة مختلفة',
  'إصدار سابق',
];

const BARCODE_STATUS_META: Record<DrugBarcodeStatus, { label: string; badgeClass: string }> = {
  current: {
    label: 'حالي',
    badgeClass:
      'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  },
  legacy: {
    label: 'قديم',
    badgeClass:
      'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  },
  unused: {
    label: 'غير مستخدم',
    badgeClass:
      'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
  },
};

export const DrugDetailView: React.FC<DrugDetailViewProps> = ({
  drug,
  categories,
  allDrugs,
  allAlternatives,
  currentCategoryId,
  notes,
  history,
  batches = [],
  references = [],
  isCompared,
  onBack,
  onEdit,
  onOpenDrug,
  onOpenFullSheet,
  onCreateDrugWithBarcode,
  onOpenCategory,
  onToggleFavorite,
  onToggleCompare,
  onToggleMarketAvailable,
  onOpenAlternatives,
  onCheckInteractions,
  onOpenExpiry,
  onOpenReferences,
  onDataChanged,
}) => {
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerMode, setScannerMode] = useState<'verify-or-lookup' | 'assign'>('verify-or-lookup');
  const [bcPanelOpen, setBcPanelOpen] = useState(false);
  const [bcFormOpen, setBcFormOpen] = useState(false);
  const [bcEditTarget, setBcEditTarget] = useState<DrugBarcode | null>(null);
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkingBusy, setLinkingBusy] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [linkFeedback, setLinkFeedback] = useState('');

  const effectiveCategoryId = currentCategoryId ?? drug.categoryId;

  const allLinkedCategoryIds = useMemo(
    () => getEffectiveDrugCategoryIds(drug, categories),
    [drug, categories]
  );

  const occupiedCategoryIds = useMemo(
    () => getOccupiedCategoryIdsForDrug(drug, allDrugs, categories),
    [drug, allDrugs, categories]
  );

  const handleOpenLinkModal = () => {
    setLinkError('');
    setLinkFeedback('');
    setLinkModalOpen(true);
  };

  const handleConfirmLinkToCategories = async (targetCategoryIds: string[]) => {
    if (linkingBusy) return;
    setLinkingBusy(true);
    setLinkError('');
    try {
      const result = await linkDrugToCategories(drug.id, targetCategoryIds);
      setLinkModalOpen(false);
      await onDataChanged();
      if (result.linkedCount > 0) {
        setLinkFeedback(
          result.linkedCount === 1
            ? 'تم ربط الدواء بالتصنيف المختار دون تكرار بياناته أو صوره.'
            : `تم ربط الدواء بـ ${result.linkedCount} تصنيفات إضافية دون تكرار بياناته أو صوره.`
        );
      }
    } catch (err) {
      setLinkError(
        err instanceof Error ? err.message : 'تعذر ربط الدواء بالتصنيفات المختارة.'
      );
    } finally {
      setLinkingBusy(false);
    }
  };

  const handleUnlinkCategory = async (categoryIdToRemove: string, label?: string) => {
    const targetLabel = label || buildCategoryPathLabel(categoryIdToRemove, categories);
    const remainingCategories = allLinkedCategoryIds.filter((cid) => cid !== categoryIdToRemove);
    const remainingCount = remainingCategories.length;

    await requestDelete({
      variant: 'unlink',
      itemName: `${displayBrand} — من «${targetLabel}»`,
      itemType: 'إزالة من هذا التصنيف فقط',
      firstTitle: 'إزالة الدواء من هذا التصنيف فقط',
      firstCancelLabel: 'إلغاء',
      firstContinueLabel: 'متابعة الإزالة',
      finalTitle: 'تأكيد الإزالة من هذا التصنيف؟',
      finalCancelLabel: 'تراجع',
      finalConfirmLabel: 'نعم، إزالة من هذا التصنيف',
      impactLabel: 'أثر الإزالة',
      impactNote:
        remainingCount === 0
          ? 'سيتم إزالة الدواء من هذا التصنيف فقط وسيصبح «غير مصنف»، مع بقاء ملفه وجميع صوره وملاحظاته محفوظة بالكامل.'
          : `سيتم إزالة الدواء من تصنيف «${targetLabel}» فقط. سيبقى الدواء ظاهراً ومرتبطاً في التصنيفات الأخرى (${remainingCount}) ولن يُحذف ملفه أو صوره أو ملاحظاته.`,
      outcomeNote:
        'هذا الإجراء يزيل الدواء من هذا التصنيف وحده ولا يحذف الدواء من التطبيق أو من أي تصنيف آخر.',
      recoverable: true,
      onConfirm: async () => {
        await unlinkDrugFromCategory(drug.id, categoryIdToRemove);
        await onDataChanged();
        setLinkFeedback(
          remainingCount === 0
            ? `تمت إزالة الدواء من تصنيف «${targetLabel}» فقط وبقي ملفه محفوظاً.`
            : `تمت إزالة الدواء من تصنيف «${targetLabel}» فقط وبقي مرتبطاً بـ ${remainingCount} تصنيف آخر.`
        );
      },
    });
  };
  const [bcCode, setBcCode] = useState('');
  const [bcDesc, setBcDesc] = useState('الباركود الجديد');
  const [bcStatus, setBcStatus] = useState<DrugBarcodeStatus>('current');
  const [bcIsPrimary, setBcIsPrimary] = useState(false);
  const [bcExceptionReason, setBcExceptionReason] = useState('');
  const [bcConflict, setBcConflict] = useState<BarcodeConflictInfo | null>(null);
  const [bcError, setBcError] = useState('');
  const [bcBusy, setBcBusy] = useState(false);
  const { requestDelete } = useConfirmDelete();
  const [studioOpen, setStudioOpen] = useState(false);
  const [aiCompletionOpen, setAiCompletionOpen] = useState(false);
  const [showAltDiscover, setShowAltDiscover] = useState(false);
  const [sfdaMeta, setSfdaMeta] = useState<DrugOfficialPriceMeta | null>(null);
  const [pricePreviewMeta, setPricePreviewMeta] = useState<DrugOfficialPriceMeta | null>(null);
  const [countrySettings, setCountrySettings] = useState(() => getActiveCountryMarketSettings());
  const activeCountryCode = normalizeCountryCode(countrySettings.countryCode);
  const activeCountry = useMemo(() => getCountryMarketByCode(activeCountryCode), [activeCountryCode]);
  const [selectedPriceSource, setSelectedPriceSource] = useState<PriceSearchSourceId>(() =>
    getActiveCountryMarketSettings().preferredSource
  );
  const [sfdaRefreshing, setSfdaRefreshing] = useState(false);
  const [sfdaRefreshError, setSfdaRefreshError] = useState('');
  const [pendingOfficialPrice, setPendingOfficialPrice] = useState<PendingPriceAction | null>(null);

  useEffect(
    () =>
      subscribeCountryMarketSettings(() => {
        const next = getActiveCountryMarketSettings();
        setCountrySettings(next);
        const code = normalizeCountryCode(next.countryCode);
        setSelectedPriceSource((prev) =>
          isValidSourceForCountry(prev, code) ? prev : next.preferredSource || getDefaultPriceSourceForCountry(code)
        );
      }),
    []
  );

  const convertedSavedPriceEq = useTransparentConvertedPrice(
    drug.price || undefined,
    drug.currency || 'SAR',
    activeCountry.currency,
    Boolean(countrySettings.showConvertedEquivalent) &&
      Boolean(drug.price) &&
      Boolean(drug.currency) &&
      drug.currency.trim().toUpperCase() !== activeCountry.currency
  );
  const [englishSections, setEnglishSections] = useState<Record<string, string> | null>(null);
  const [clinicalLang, setClinicalLang] = useState<'ar' | 'en'>('ar');
  const [translationsMap, setTranslationsMap] = useState<Record<string, DrugFieldTranslation>>({});
  const [publicTranslationsMap, setPublicTranslationsMap] = useState<
    Record<string, DrugFieldTranslation>
  >({});
  const [isSuperAdmin, setIsSuperAdmin] = useState<boolean>(() =>
    Boolean(
      auth.currentUser?.emailVerified &&
        auth.currentUser.email?.toLowerCase() === TARGET_SYNC_EMAIL.toLowerCase()
    )
  );

  useEffect(() => {
    setBcFormOpen(false);
    setBcEditTarget(null);
    setBcError('');
    setBcConflict(null);
  }, [drug.id]);

  useEffect(() => {
    if (!bcFormOpen) {
      setBcConflict(null);
      return;
    }
    const clean = bcCode.trim();
    if (!clean) {
      setBcConflict(null);
      return;
    }
    let cancelled = false;
    void findBarcodeConflict(clean, drug.id, bcEditTarget?.id).then((conflict) => {
      if (!cancelled) setBcConflict(conflict);
    });
    return () => {
      cancelled = true;
    };
  }, [bcFormOpen, bcCode, drug.id, bcEditTarget?.id]);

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
    setPendingOfficialPrice(null);
    setPricePreviewMeta(null);
    setSfdaRefreshError('');
    setClinicalLang('ar');
    void getDrugSfdaMeta(drug.id).then((m) => {
      if (!cancelled) setSfdaMeta(m);
    });
    void getDrugEnglishSections(drug.id).then((sec) => {
      if (!cancelled) setEnglishSections(sec);
    });
    void Promise.all([
      getDrugFieldTranslations(drug.id),
      getPublicDrugFieldTranslations(drug.id),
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
  }, [drug]);

  const protectedTranslationTerms = useMemo(
    () =>
      [
        drug.brandName,
        drug.genericName,
        drug.manufacturer,
        drug.marketingCompany,
        ...drug.ingredients.map((ing) => ing.name),
      ].filter((v): v is string => Boolean(v && v.trim())),
    [drug.brandName, drug.genericName, drug.manufacturer, drug.marketingCompany, drug.ingredients]
  );

  const translationDrugContext = useMemo(
    () => ({
      brandName: drug.brandName,
      genericName: drug.genericName,
      strength: drug.strength,
      dosageForm: drug.dosageForm,
      manufacturer: drug.manufacturer,
      activeIngredients: drug.ingredients.map((ing) => ing.name).filter(Boolean),
    }),
    [drug.brandName, drug.genericName, drug.strength, drug.dosageForm, drug.manufacturer, drug.ingredients]
  );

  const completeness = useMemo(
    () =>
      evaluateDrugProfileCompleteness({
        ...drug,
        imagesCount: drug.images.length,
      }),
    [drug]
  );
  const actionableMissingCount = useMemo(
    () => completeness.allMissingFields.filter((k) => k !== 'images' && k !== 'barcode').length,
    [completeness.allMissingFields]
  );

  const handleApproveFieldTranslation = async (payload: ApprovedTranslationPayload) => {
    const saved = await saveDrugFieldTranslation({
      drugId: drug.id,
      ...payload,
    });
    setTranslationsMap((prev) => ({
      ...prev,
      [saved.fieldKey]: saved,
    }));
    await onDataChanged();
  };

  const handleDeleteFieldTranslation = async (tr: DrugFieldTranslation) => {
    await requestDelete({
      itemName: tr.fieldKey || 'الترجمة الشخصية',
      itemType: 'ترجمة شخصية لحقل دواء',
      outcomeNote: 'ستُحذف الترجمة المحفوظة من حسابك فقط مع بقاء النص الأصلي للدواء دون تغيير.',
      recoverable: false,
      onConfirm: async () => {
        await deleteDrugFieldTranslation(tr.id);
        setTranslationsMap((prev) => {
          const next = { ...prev };
          delete next[tr.fieldKey];
          return next;
        });
        await onDataChanged();
      },
    });
  };

  const handleApprovePublicFieldTranslation = async (payload: ApprovedTranslationPayload) => {
    const saved = await publishPublicDrugFieldTranslationLazy({
      drugId: drug.id,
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
    await onDataChanged();
  };

  const handleDeletePublicFieldTranslation = async (tr: DrugFieldTranslation) => {
    await requestDelete({
      itemName: tr.fieldKey || 'الترجمة العامة',
      itemType: 'ترجمة عامة منشورة',
      impactNote: 'هذه ترجمة عامة قد تظهر لبقية المستخدمين عند عرض هذا الدواء.',
      recoverable: false,
      onConfirm: async () => {
        await deletePublicDrugFieldTranslationLazy(drug.id, tr.fieldKey);
        setPublicTranslationsMap((prev) => {
          const next = { ...prev };
          delete next[tr.fieldKey];
          return next;
        });
        await onDataChanged();
      },
    });
  };

  const renderTranslator = (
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
      isSuperAdmin={isSuperAdmin}
      drugContext={translationDrugContext}
      protectedTerms={protectedTranslationTerms}
      compact={compact}
      onApproveTranslation={handleApproveFieldTranslation}
      onDeleteTranslation={handleDeleteFieldTranslation}
      onApprovePublicTranslation={isSuperAdmin ? handleApprovePublicFieldTranslation : undefined}
      onDeletePublicTranslation={isSuperAdmin ? handleDeletePublicFieldTranslation : undefined}
    />
  );

  const approvedPriceProvenance = useMemo(() => {
    const latestHistoryRecord = sfdaMeta?.priceHistory?.[0];
    if (latestHistoryRecord?.sourceName) {
      return {
        sourceName: latestHistoryRecord.sourceName,
        sourceUrl: latestHistoryRecord.sourceUrl || sfdaMeta?.sourceUrl || '',
        originalPrice: latestHistoryRecord.originalPrice || '',
        approvedAt: latestHistoryRecord.approvedAt || latestHistoryRecord.updatedAt || '',
      };
    }
    const syncedPriceEntry = history.find(
      (h) =>
        h.entityType === 'drug' &&
        h.entityId === drug.id &&
        h.changes?.some((c) => c.field === 'مصدر السعر')
    );
    if (syncedPriceEntry?.changes) {
      const findField = (label: string) =>
        syncedPriceEntry.changes?.find((c) => c.field === label)?.newValue || '';
      return {
        sourceName: findField('مصدر السعر'),
        sourceUrl: findField('رابط المصدر'),
        originalPrice: findField('السعر قبل الخصم'),
        approvedAt: findField('تاريخ الاعتماد') || syncedPriceEntry.timestamp,
      };
    }
    if (sfdaMeta?.sourceName && (sfdaMeta.officialPrice || sfdaMeta.recommendedPrice)) {
      return {
        sourceName: sfdaMeta.sourceName,
        sourceUrl: sfdaMeta.sourceUrl || '',
        originalPrice: sfdaMeta.hasDiscount ? sfdaMeta.originalPrice || '' : '',
        approvedAt: sfdaMeta.updatedAt || sfdaMeta.lastCheckedAt || '',
      };
    }
    return null;
  }, [sfdaMeta, history, drug.id]);

  const handleRefreshSfdaPrice = async (source: PriceSearchSourceId = selectedPriceSource) => {
    if (sfdaRefreshing) return;
    setSelectedPriceSource(source);
    if (
      !drug.barcode?.trim() &&
      !drug.brandName?.trim() &&
      !drug.genericName?.trim() &&
      !drug.registrationNumber?.trim()
    ) {
      setSfdaRefreshError(
        'يرجى توفر الاسم التجاري أو العلمي أو رقم التسجيل أو الباركود قبل البحث عن السعر.'
      );
      return;
    }
    setSfdaRefreshing(true);
    setSfdaRefreshError('');
    setPendingOfficialPrice(null);
    setPricePreviewMeta(null);
    try {
      const res = await lookupSfdaPriceByBarcodeOrDrug({
        countryCode: activeCountryCode,
        barcode: drug.barcode,
        brandName: drug.brandName,
        genericName: drug.genericName,
        strength: drug.strength,
        dosageForm: drug.dosageForm,
        packSize: drug.packSize,
        manufacturer: drug.manufacturer,
        registrationNumber: drug.registrationNumber,
        source,
        includeCommercialComparison: true,
        forceRefresh: true,
      });
      const evaluated = evaluateSafePriceApplication({
        currentPrice: drug.price,
        currentCurrency: drug.currency,
        sfdaResult: res,
        previousMeta: sfdaMeta,
        manualApprovalOnly: true,
      });
      // Store ONLY in preview state — never mutate drug price or saved provenance until user clicks "اعتماد السعر"
      setPricePreviewMeta(evaluated.nextMeta);

      if (evaluated.action === 'error') {
        setSfdaRefreshError(res.failureReason || res.message || 'تعذر الاتصال بمصادر الأسعار.');
      } else if (evaluated.action === 'confirm_update' && evaluated.candidatePriceStr) {
        setPendingOfficialPrice({
          price: evaluated.candidatePriceStr,
          originalPrice: res.originalPrice || undefined,
          discountPrice: res.discountPrice || undefined,
          currency: res.currency || activeCountry.currency,
          countryCode: res.countryCode || activeCountryCode,
          priceUnitMode: res.priceUnitMode || 'pack',
          unitPrice: res.unitPrice || undefined,
          packTotalPrice: res.packTotalPrice || undefined,
          priceType: evaluated.candidatePriceType,
          sourceName: res.sourceName,
          sourceUrl: res.sourceUrl,
          updatedAt: res.updatedAt || res.lastCheckedAt,
        });
      }
    } catch (err) {
      setSfdaRefreshError(
        err instanceof Error ? err.message : 'تعذر البحث عن السعر حالياً.'
      );
    } finally {
      setSfdaRefreshing(false);
    }
  };

  const studioSourceImages = useMemo<StudioSourceImage[]>(
    () =>
      drug.images.map((img, i) => ({
        id: img.id,
        label: img.caption || `صورة ${i + 1}`,
        blob: img.blob,
        existingImageId: img.id,
      })),
    [drug.images]
  );

  const handleSaveStudioImage = async (payload: StudioSavePayload) => {
    await addEnhancedDrugImage(drug.id, {
      blob: payload.blob,
      mimeType: payload.mimeType,
      caption: payload.caption,
      enhancedFromImageId: payload.enhancedFromImageId,
      studioPreset: payload.studioPreset,
      setAsPrimary: payload.setAsPrimary,
    });
    await onDataChanged();
  };

  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const categoryPath = useMemo(
    () => getCategoryPath(drug.categoryId, categories),
    [drug.categoryId, categories]
  );

  const linkedAlternatives = useMemo(
    () => getLinkedAlternativesForDrug(drug.id, allAlternatives, allDrugs),
    [drug.id, allAlternatives, allDrugs]
  );

  const linkedIdSet = useMemo(
    () => new Set(linkedAlternatives.map((x) => x.drug.id)),
    [linkedAlternatives]
  );

  const unlinkedCandidates = useMemo(() => {
    if (!showAltDiscover) return [];
    return findAlternativeCandidates(
      {
        id: drug.id,
        ingredients: drug.ingredients,
        strength: drug.strength,
        dosageForm: drug.dosageForm,
        administration: drug.administration,
        genericName: drug.genericName,
      },
      allDrugs,
      linkedIdSet
    ).filter((c) => !c.isLinked);
  }, [showAltDiscover, drug, allDrugs, linkedIdSet]);

  const drugNotes = useMemo(
    () => notes.filter((n) => n.drugId === drug.id),
    [notes, drug.id]
  );

  const drugHistory = useMemo(
    () => history.filter((h) => h.entityId === drug.id),
    [history, drug.id]
  );

  const drugBatches = useMemo(
    () => batches.filter((b) => b.drugId === drug.id && b.status === 'active'),
    [batches, drug.id]
  );

  const drugReferences = useMemo(
    () => references.filter((r) => r.drugId === drug.id),
    [references, drug.id]
  );

  const primaryDefaultIndex = Math.max(
    0,
    drug.images.findIndex((img) => img.isPrimary)
  );
  const safeIdx =
    activeImageIndex < drug.images.length ? activeImageIndex : primaryDefaultIndex;
  const activeImage = drug.images[safeIdx] || null;

  const handlePrintOrPdf = () => {
    window.print();
  };

  const handleConfirmDelete = async () => {
    const imgCount = drug.images.length;
    const notesCount = drugNotes.length;
    const interactionsCount = drug.interactions.length;
    const impacts: string[] = [];
    if (imgCount > 0) impacts.push(`${imgCount} صورة`);
    if (notesCount > 0) impacts.push(`${notesCount} ملاحظة`);
    if (interactionsCount > 0) impacts.push(`${interactionsCount} تداخل دوائي`);

    const linkedPaths = allLinkedCategoryIds.map((cid) =>
      buildCategoryPathLabel(cid, categories)
    );
    if (linkedPaths.length > 1) {
      impacts.push(
        `تحذير: سيُحذف هذا الدواء نهائياً من جميع التصنيفات المرتبطة به (${linkedPaths.length}): ${linkedPaths.join(' • ')}`
      );
    } else if (linkedPaths.length === 1) {
      impacts.push(`التصنيف المتأثر: ${linkedPaths[0]}`);
    }

    await requestDelete({
      itemName: displayBrand,
      itemType: 'دواء (حذف نهائي من كل التصنيفات)',
      firstTitle: 'طلب حذف ملف الدواء نهائياً',
      firstCancelLabel: 'إلغاء',
      firstContinueLabel: 'متابعة الحذف',
      firstWarning:
        'لم يتم حذف ملف الدواء بعد — راجع البيانات والتصنيفات المرتبطة التي ستتأثر أدناه قبل الانتقال للتأكيد النهائي.',
      finalTitle: 'تأكيد حذف ملف الدواء نهائياً؟',
      finalCancelLabel: 'تراجع',
      finalConfirmLabel: 'نعم، حذف الدواء نهائياً',
      impactNote: impacts.length > 0 ? impacts.join(' · ') : undefined,
      detailsList:
        linkedPaths.length > 1
          ? {
              title: `سيُحذف هذا الدواء نهائياً من جميع هذه التصنيفات (${linkedPaths.length}):`,
              items: linkedPaths,
            }
          : undefined,
      outcomeNote:
        linkedPaths.length > 1
          ? 'هذا حذف نهائي للدواء الواحد من كل التصنيفات المرتبطة به. لإزالته من تصنيف واحد فقط استخدم خيار «إزالة من هذا التصنيف فقط».'
          : 'سيُحذف هذا الدواء نهائياً مع ملفاته المرفقة. يمكنك التراجع عن الحذف عبر سجل العمليات خلال الجلسة.',
      recoverable: true,
      onConfirm: async () => {
        await deleteDrug(drug.id);
        await onDataChanged();
        onBack();
      },
    });
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() && !hasRichTextContent(noteContent)) return;
    setSavingNote(true);
    try {
      await saveNote({
        drugId: drug.id,
        title: noteTitle.trim() || 'ملاحظة سريرية',
        content: noteContent.trim(),
      });
      setNoteTitle('');
      setNoteContent('');
      await onDataChanged();
    } finally {
      setSavingNote(false);
    }
  };

  const displayBrand = drug.brandName || drug.genericName || 'دواء';

  return (
    <div className="space-y-6 pb-12">
      {/* Screen Top Bar & Actions */}
      <div className="no-print flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 shrink-0"
            aria-label="رجوع"
          >
            <ArrowRight className="w-4 h-4" />
          </button>

          <div className="min-w-0 flex-1 space-y-2">
            <CategoryHierarchyBadges
              categoryId={effectiveCategoryId}
              categories={categories}
              onSelectCategory={onOpenCategory}
            />
            <CrossCategoryNotice
              drug={drug}
              allDrugs={allDrugs}
              categories={categories}
              currentCategoryId={effectiveCategoryId}
              onOpenDrug={onOpenDrug}
              onOpenCategory={onOpenCategory}
              onUnlinkCategory={(cid, pathLabel) => void handleUnlinkCategory(cid, pathLabel)}
            />
            {linkFeedback && (
              <div
                role="status"
                className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/90 dark:bg-emerald-950/40 px-3 py-1.5 text-xs text-emerald-800 dark:text-emerald-200"
              >
                <span>{linkFeedback}</span>
                <button
                  type="button"
                  onClick={() => setLinkFeedback('')}
                  className="p-0.5 rounded hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
                  aria-label="إغلاق الإشعار"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onToggleFavorite(drug.id)}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
              drug.isFavorite
                ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <Heart className={`w-4 h-4 ${drug.isFavorite ? 'fill-current' : ''}`} />
            <span>{drug.isFavorite ? 'في المفضلة' : 'تفضيل'}</span>
          </button>

          {onToggleMarketAvailable && (
            <button
              type="button"
              onClick={() => onToggleMarketAvailable(drug.id)}
              aria-pressed={drug.isMarketAvailable}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                drug.isMarketAvailable
                  ? 'border-yellow-400 dark:border-yellow-500/60 bg-yellow-100 dark:bg-yellow-500/25 text-amber-900 dark:text-yellow-200'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-yellow-50/70 dark:hover:bg-yellow-950/25'
              }`}
              title={
                drug.isMarketAvailable
                  ? 'متوفر في السوق — اضغط لإلغاء التحديد'
                  : 'تحديد الدواء كمتوفر في السوق'
              }
            >
              {drug.isMarketAvailable ? (
                <BadgeCheck className="w-4 h-4 text-amber-700 dark:text-yellow-300" />
              ) : (
                <Store className="w-4 h-4" />
              )}
              <span>{drug.isMarketAvailable ? 'متوفر في السوق' : 'تحديد التوفر بالسوق'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onToggleCompare(drug.id)}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
              isCompared
                ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <GitCompareArrows className="w-4 h-4" />
            <span>{isCompared ? 'مضاف للمقارنة' : 'مقارنة'}</span>
          </button>

          <button
            type="button"
            onClick={handlePrintOrPdf}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium"
          >
            <Printer className="w-4 h-4" />
            <span>طباعة البطاقة</span>
          </button>

          <button
            type="button"
            onClick={handlePrintOrPdf}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium"
            title="اختر حفظ بتنسيق PDF من نافذة الطباعة"
          >
            <FileDown className="w-4 h-4" />
            <span>تصدير PDF</span>
          </button>

          {onOpenFullSheet && (
            <button
              type="button"
              onClick={() => onOpenFullSheet(drug.id)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-xs font-semibold"
              title="استعراض الورقة الكاملة للدواء"
            >
              <FileText className="w-4 h-4" />
              <span>الورقة الكاملة</span>
            </button>
          )}

          {actionableMissingCount > 0 && (
            <button
              type="button"
              onClick={() => setAiCompletionOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/45 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-xs font-semibold"
              title="استكمال الحقول الناقصة فقط من مصادر طبية موثوقة بالذكاء الاصطناعي"
            >
              <Sparkles className="w-4 h-4" />
              <span>إكمال بالذكاء الاصطناعي ({actionableMissingCount})</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleOpenLinkModal}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/35 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/50 text-xs font-semibold transition-colors"
            title="ربط هذا الدواء بتصنيف إضافي دون تكرار بياناته أو صوره"
          >
            <Link2 className="w-4 h-4" />
            <span>ربط بتصنيف</span>
          </button>

          {effectiveCategoryId && (
            <button
              type="button"
              onClick={() => void handleUnlinkCategory(effectiveCategoryId)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-xs font-semibold transition-colors"
              title="إزالة الدواء من هذا التصنيف فقط دون حذف ملفه أو صوره أو بقية التصنيفات المرتبطة"
            >
              <Unlink className="w-3.5 h-3.5" />
              <span>إزالة من هذا التصنيف فقط</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onEdit(drug.id)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
          >
            <Edit3 className="w-4 h-4" />
            <span>تعديل</span>
          </button>

          <button
            type="button"
            onClick={() => void handleConfirmDelete()}
            className="p-2 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
            title={
              allLinkedCategoryIds.length > 1
                ? 'حذف الدواء نهائياً من جميع التصنيفات المرتبطة'
                : 'حذف الدواء نهائياً'
            }
            aria-label="حذف الدواء نهائياً"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Screen Monograph */}
      <div className="no-print space-y-6">
        {/* Hero Split: Image Gallery + Identity & Core Specs */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Gallery Column */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="relative aspect-[4/3] rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-100 dark:border-slate-800">
              <BlobImage
                blob={activeImage?.blob}
                alt={displayBrand}
                fallbackLabel={drug.genericName || displayBrand}
              />
              {activeImage && (
                <div className="absolute bottom-3 left-3 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setStudioOpen(true)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600/90 hover:bg-indigo-700 text-white text-xs font-medium"
                    title="تحسين الصورة وتوليد عرض 3D"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>الاستوديو الذكي</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLightboxOpen(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900/75 hover:bg-slate-900 text-white text-xs font-medium"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                    <span>تكبير</span>
                  </button>
                </div>
              )}
              {activeImage && (
                <div className="absolute bottom-3 right-3 px-2.5 py-1 rounded-lg bg-slate-900/75 text-white text-[11px]">
                  {IMAGE_CATEGORY_LABELS[activeImage.category] || 'صورة الدواء'}
                </div>
              )}
            </div>

            {drug.images.length > 0 ? (
              <div className="space-y-2.5">
                <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
                  {drug.images.map((img, idx) => (
                    <button
                      key={img.id}
                      type="button"
                      onClick={() => setActiveImageIndex(idx)}
                      className={`relative aspect-square rounded-lg overflow-hidden border transition-all ${
                        idx === safeIdx
                          ? 'border-sky-600 ring-2 ring-sky-500/30'
                          : 'border-slate-200 dark:border-slate-700 opacity-75 hover:opacity-100'
                      }`}
                    >
                      <BlobImage
                        blob={img.blob}
                        thumbnailKey={img.id}
                        maxThumbSize={180}
                        lazy
                        alt={img.caption || IMAGE_CATEGORY_LABELS[img.category] || 'صورة'}
                      />
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setStudioOpen(true)}
                  className="w-full flex items-center justify-center gap-2 py-2 rounded-xl border border-indigo-300 dark:border-indigo-700 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 text-xs font-semibold"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>فتح استوديو تحسين الصور الذكي (3D)</span>
                </button>
              </div>
            ) : (
              <div className="space-y-2 text-center py-2">
                <div className="flex items-center justify-center gap-2 text-xs text-slate-400">
                  <ImageIcon className="w-4 h-4" />
                  <span>لا توجد صور مضافة لهذا الدواء</span>
                </div>
                <button
                  type="button"
                  onClick={() => setStudioOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-indigo-300 dark:border-indigo-700 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 text-xs font-semibold"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>تصوير / تحسين صورة بالاستوديو الذكي</span>
                </button>
              </div>
            )}
          </div>

          {/* Core Identity & Commercial Table */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
            <div className="space-y-1.5 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                  <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                    <span
                      className={
                        drug.isMarketAvailable
                          ? 'inline-block rounded-lg bg-yellow-200 dark:bg-yellow-400/35 text-slate-950 dark:text-yellow-100 ring-1 ring-yellow-300 dark:ring-yellow-500/50 px-2.5 py-0.5'
                          : undefined
                      }
                    >
                      {displayBrand}
                    </span>
                  </h1>
                  <MultiCategoryStarBadge
                    mode="drug"
                    drug={drug}
                    allDrugs={allDrugs}
                    categories={categories}
                    currentCategoryId={effectiveCategoryId}
                    onOpenCategory={onOpenCategory}
                    onOpenDrug={onOpenDrug}
                    size="md"
                  />
                  {displayBrand && renderTranslator('brandName', 'الاسم التجاري', displayBrand, true)}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    unlockScannerAudio();
                    setScannerMode('verify-or-lookup');
                    setScannerOpen(true);
                  }}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-sky-500 text-slate-700 dark:text-slate-200 hover:bg-sky-50/50 dark:hover:bg-sky-950/30 text-xs font-semibold shrink-0"
                  title="مسح ومطابقة الباركود بالكاميرا"
                >
                  <Barcode className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  <span>مسح باركود</span>
                </button>
              </div>
              {drug.genericName ? (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => onToggleMarketAvailable?.(drug.id)}
                    aria-pressed={drug.isMarketAvailable}
                    title={
                      drug.isMarketAvailable
                        ? 'متوفر في السوق — اضغط على الاسم العلمي لإلغاء التحديد'
                        : 'اضغط على الاسم العلمي لتحديد الدواء كمتوفر في السوق'
                    }
                    className={`text-base font-medium rounded-lg transition-colors text-right ${
                      drug.isMarketAvailable
                        ? 'bg-yellow-200 dark:bg-yellow-400/35 text-slate-950 dark:text-yellow-100 ring-1 ring-yellow-300 dark:ring-yellow-500/50 px-2.5 py-0.5 font-semibold'
                        : 'text-sky-700 dark:text-sky-400 hover:bg-yellow-50 dark:hover:bg-yellow-950/30 px-1.5 py-0.5 -mr-1.5'
                    }`}
                    dir="ltr"
                    style={{ textAlign: 'right' }}
                  >
                    {drug.genericName}
                  </button>
                  {renderTranslator('genericName', 'الاسم العلمي', drug.genericName, true)}
                  {drug.isMarketAvailable && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-yellow-100 dark:bg-yellow-500/25 border border-yellow-400 dark:border-yellow-500/60 text-amber-900 dark:text-yellow-200 text-xs font-bold">
                      <BadgeCheck className="w-3.5 h-3.5 text-amber-700 dark:text-yellow-300" />
                      <span>متوفر في السوق</span>
                    </span>
                  )}
                </div>
              ) : (
                drug.isMarketAvailable && (
                  <div className="pt-0.5">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-yellow-100 dark:bg-yellow-500/25 border border-yellow-400 dark:border-yellow-500/60 text-amber-900 dark:text-yellow-200 text-xs font-bold">
                      <BadgeCheck className="w-3.5 h-3.5 text-amber-700 dark:text-yellow-300" />
                      <span>متوفر في السوق</span>
                    </span>
                  </div>
                )
              )}
              {drug.ingredients.length > 0 && (() => {
                const ingredientsText = drug.ingredients
                  .map((i) =>
                    [i.name, i.strength, i.unit, i.percentage].filter(Boolean).join(' ')
                  )
                  .join(' + ');
                return (
                  <div className="pt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <span>
                      <span className="text-slate-400 ml-1.5">المواد الفعالة:</span>
                      {ingredientsText}
                    </span>
                    {renderTranslator('ingredients', 'المواد الفعالة', ingredientsText, true)}
                  </div>
                );
              })()}
              {hasRichTextContent(drug.fullComposition) && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    <span className="ml-1.5">الصيغة الكاملة:</span>
                    <FormattedText text={drug.fullComposition} />
                  </span>
                  {renderTranslator('fullComposition', 'الصيغة الكاملة', drug.fullComposition || '', true)}
                </div>
              )}
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <dt className="text-xs text-slate-500 dark:text-slate-400">الشكل الدوائي</dt>
                  {drug.dosageForm && renderTranslator('dosageForm', 'الشكل الدوائي', drug.dosageForm, true)}
                </div>
                <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">
                  {drug.dosageForm || '—'}
                </dd>
              </div>
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <dt className="text-xs text-slate-500 dark:text-slate-400">التركيز</dt>
                  {drug.strength && renderTranslator('strength', 'التركيز', drug.strength, true)}
                </div>
                <dd className="mt-0.5 font-mono font-medium text-slate-900 dark:text-white">
                  {drug.strength || '—'}
                </dd>
              </div>
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <dt className="text-xs text-slate-500 dark:text-slate-400">طريقة الاستخدام</dt>
                  {drug.administration && renderTranslator('administration', 'طريقة الاستخدام', drug.administration, true)}
                </div>
                <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">
                  {drug.administration || '—'}
                </dd>
              </div>
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <dt className="text-xs text-slate-500 dark:text-slate-400">الجرعة المعتادة</dt>
                  {hasRichTextContent(drug.dosage) && renderTranslator('dosage', 'الجرعة المعتادة', drug.dosage, true)}
                </div>
                <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">
                  <FormattedText text={drug.dosage} fallback="—" />
                </dd>
              </div>
              {drug.packSize && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <dt className="text-xs text-slate-500 dark:text-slate-400">حجم العبوة</dt>
                    {renderTranslator('packSize', 'حجم العبوة', drug.packSize, true)}
                  </div>
                  <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">
                    {drug.packSize}
                  </dd>
                </div>
              )}
              {hasRichTextContent(drug.excipients) && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <dt className="text-xs text-slate-500 dark:text-slate-400">السواغات</dt>
                    {renderTranslator('excipients', 'السواغات', drug.excipients || '', true)}
                  </div>
                  <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">
                    <FormattedText text={drug.excipients} />
                  </dd>
                </div>
              )}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <dt className="text-xs text-slate-500 dark:text-slate-400">الشركة المصنعة</dt>
                  {drug.manufacturer && renderTranslator('manufacturer', 'الشركة المصنعة', drug.manufacturer, true)}
                </div>
                <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">
                  {drug.manufacturer || '—'}
                </dd>
              </div>
              {drug.marketingCompany?.trim() && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <dt className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                      <span>الشركة المسوّقة</span>
                      <span className="text-[11px] font-medium text-sky-700 dark:text-sky-300">(مسوّقة)</span>
                    </dt>
                    {renderTranslator('marketingCompany', 'الشركة المسوقة', drug.marketingCompany, true)}
                  </div>
                  <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">
                    {drug.marketingCompany.trim()}
                  </dd>
                </div>
              )}
              {drug.packagingCompany?.trim() && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <dt className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                      <span>الشركة المغلّفة</span>
                      <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300">(مغلّفة)</span>
                    </dt>
                    {renderTranslator('packagingCompany', 'الشركة المغلفة', drug.packagingCompany, true)}
                  </div>
                  <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">
                    {drug.packagingCompany.trim()}
                  </dd>
                </div>
              )}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <dt className="text-xs text-slate-500 dark:text-slate-400">بلد المنشأ</dt>
                  {drug.countryOfOrigin && renderTranslator('countryOfOrigin', 'بلد المنشأ', drug.countryOfOrigin, true)}
                </div>
                <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">
                  {drug.countryOfOrigin || '—'}
                </dd>
              </div>
              {drug.registrationNumber && (
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">رقم التسجيل الدوائي</dt>
                  <dd className="mt-0.5 font-mono font-medium text-slate-900 dark:text-white">
                    {drug.registrationNumber}
                  </dd>
                </div>
              )}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <dt className="text-xs text-slate-500 dark:text-slate-400">السعر</dt>
                  <PriceSourceDropdownButton
                    compact
                    loading={sfdaRefreshing}
                    selectedSource={selectedPriceSource}
                    onSelectSource={(src) => void handleRefreshSfdaPrice(src)}
                  />
                </div>
                <dd className="mt-0.5 flex flex-wrap items-center gap-2 font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  <span>{drug.price ? `${drug.price} ${drug.currency || ''}`.trim() : '—'}</span>
                  {approvedPriceProvenance?.originalPrice && (
                    <span className="text-[11px] font-normal line-through text-slate-400">
                      {approvedPriceProvenance.originalPrice} {drug.currency || activeCountry.currency}
                    </span>
                  )}
                </dd>
                {convertedSavedPriceEq?.available && convertedSavedPriceEq.convertedAmountStr && (
                  <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                    المعادل بسوق {activeCountry.flag}:{' '}
                    <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                      ≈ {convertedSavedPriceEq.convertedAmountStr} {activeCountry.currency}
                    </span>{' '}
                    (1 {drug.currency} = {convertedSavedPriceEq.rate} {activeCountry.currency} · {convertedSavedPriceEq.rateDate})
                  </div>
                )}
                {approvedPriceProvenance?.sourceName && (
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                    <span>المصدر المعتمد: {approvedPriceProvenance.sourceName}</span>
                    {approvedPriceProvenance.sourceUrl && (
                      <a
                        href={approvedPriceProvenance.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 text-sky-600 dark:text-sky-400 hover:underline font-medium"
                      >
                        <span>الرابط</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    )}
                    {approvedPriceProvenance.approvedAt && (
                      <span>
                        · تاريخ الاعتماد:{' '}
                        {new Date(approvedPriceProvenance.approvedAt).toLocaleDateString('ar-SA', {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                    )}
                  </div>
                )}
                <SfdaPriceDetailsPanel
                  loading={sfdaRefreshing}
                  selectedSource={selectedPriceSource}
                  error={sfdaRefreshError}
                  currentPrice={drug.price}
                  currentCurrency={drug.currency}
                  meta={pricePreviewMeta || sfdaMeta}
                  pendingPrompt={pendingOfficialPrice}
                  onAcceptPending={async (pending) => {
                    const approvedAt = new Date().toISOString();
                    const appliedCurrency = pending.currency || drug.currency || activeCountry.currency;
                    await updateDrugPriceOnly(
                      drug.id,
                      pending.price,
                      appliedCurrency,
                      {
                        sourceName: pending.sourceName,
                        priceType: pending.priceType,
                        sourceUrl: pending.sourceUrl,
                        originalPrice: pending.originalPrice,
                        discountPrice: pending.discountPrice,
                        approvedAt,
                      }
                    );
                    const baseMeta = pricePreviewMeta || sfdaMeta;
                    if (baseMeta) {
                      const withHistory = appendPriceHistoryEntry(baseMeta, {
                        previousPrice: drug.price || '—',
                        previousCurrency: drug.currency || undefined,
                        newPrice: pending.price,
                        originalPrice: pending.originalPrice,
                        currency: appliedCurrency,
                        countryCode: pending.countryCode || activeCountryCode,
                        priceUnitMode: pending.priceUnitMode || 'pack',
                        priceType: pending.priceType,
                        sourceName: pending.sourceName,
                        sourceUrl: pending.sourceUrl || baseMeta.sourceUrl || '',
                        updatedAt: pending.updatedAt || approvedAt,
                        approvedAt,
                      });
                      const updatedMeta: DrugOfficialPriceMeta = {
                        ...withHistory,
                        countryCode: pending.countryCode || activeCountryCode,
                        currency: appliedCurrency,
                        priceUnitMode: pending.priceUnitMode || withHistory.priceUnitMode,
                        officialPrice:
                          pending.priceType === 'official' ? pending.price : withHistory.officialPrice,
                        recommendedPrice: pending.price,
                        priceType: pending.priceType,
                        sourceName: pending.sourceName,
                        sourceUrl: pending.sourceUrl || withHistory.sourceUrl,
                        originalPrice: pending.originalPrice ?? withHistory.originalPrice,
                        discountPrice: pending.discountPrice ?? withHistory.discountPrice,
                        hasDiscount: Boolean(pending.originalPrice),
                        manualOverride: false,
                        pendingOfficialPrice: null,
                      };
                      setSfdaMeta(updatedMeta);
                      await saveDrugSfdaMeta(drug.id, updatedMeta);
                    }
                    setPricePreviewMeta(null);
                    setPendingOfficialPrice(null);
                    await onDataChanged();
                  }}
                  onDismissPending={() => {
                    setPendingOfficialPrice(null);
                    setPricePreviewMeta(null);
                  }}
                  onApplyAlternativeOffer={async (offer) => {
                    const approvedAt = new Date().toISOString();
                    const appliedCurrency = offer.currency || drug.currency || activeCountry.currency;
                    await updateDrugPriceOnly(
                      drug.id,
                      offer.price,
                      appliedCurrency,
                      {
                        sourceName: offer.sourceName,
                        priceType: offer.priceType,
                        sourceUrl: offer.sourceUrl,
                        originalPrice: offer.originalPrice,
                        discountPrice: offer.discountPrice,
                        approvedAt,
                      }
                    );
                    const baseMeta = pricePreviewMeta || sfdaMeta;
                    if (baseMeta) {
                      const withHistory = appendPriceHistoryEntry(baseMeta, {
                        previousPrice: drug.price || '—',
                        previousCurrency: drug.currency || undefined,
                        newPrice: offer.price,
                        originalPrice: offer.originalPrice,
                        currency: appliedCurrency,
                        countryCode: offer.countryCode || activeCountryCode,
                        priceUnitMode: offer.priceUnitMode || 'pack',
                        priceType: offer.priceType,
                        sourceName: offer.sourceName,
                        sourceUrl: offer.sourceUrl,
                        updatedAt: offer.fetchedAt || approvedAt,
                        approvedAt,
                      });
                      const updatedMeta: DrugOfficialPriceMeta = {
                        ...withHistory,
                        countryCode: offer.countryCode || activeCountryCode,
                        currency: appliedCurrency,
                        priceUnitMode: offer.priceUnitMode || withHistory.priceUnitMode,
                        officialPrice:
                          offer.priceType === 'official' ? offer.price : withHistory.officialPrice,
                        recommendedPrice: offer.price,
                        originalPrice: offer.originalPrice ?? null,
                        discountPrice: offer.discountPrice ?? null,
                        hasDiscount: Boolean(offer.originalPrice),
                        priceType: offer.priceType,
                        sourceName: offer.sourceName,
                        sourceUrl: offer.sourceUrl,
                        manualOverride: false,
                        pendingOfficialPrice: null,
                      };
                      setSfdaMeta(updatedMeta);
                      await saveDrugSfdaMeta(drug.id, updatedMeta);
                    }
                    setPricePreviewMeta(null);
                    setPendingOfficialPrice(null);
                    await onDataChanged();
                  }}
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-3 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <dt className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <Barcode className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    <span>الباركود وصورته الحقيقية</span>
                    {drug.barcodes && drug.barcodes.length > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-mono text-slate-700 dark:text-slate-300">
                        {drug.barcodes.length} {drug.barcodes.length === 1 ? 'باركود' : 'باركودات'}
                      </span>
                    )}
                  </dt>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setBcPanelOpen(true);
                        setBcEditTarget(null);
                        setBcCode('');
                        setBcDesc(drug.barcode?.trim() ? 'الباركود الجديد' : 'الباركود الأساسي');
                        setBcStatus('current');
                        setBcIsPrimary(!drug.barcode?.trim());
                        setBcExceptionReason('');
                        setBcError('');
                        setBcFormOpen(true);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-[11px] font-semibold text-sky-700 dark:text-sky-300"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>إضافة باركود آخر</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBcPanelOpen(true);
                        setBcEditTarget(null);
                        setBcCode('');
                        setBcDesc(drug.barcode?.trim() ? 'الباركود الجديد' : 'الباركود الأساسي');
                        setBcStatus('current');
                        setBcIsPrimary(!drug.barcode?.trim());
                        setBcExceptionReason('');
                        setBcError('');
                        setBcFormOpen(true);
                        unlockScannerAudio();
                        setScannerMode('assign');
                        setScannerOpen(true);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 hover:bg-teal-100 dark:hover:bg-teal-900/60 text-[11px] font-semibold text-teal-700 dark:text-teal-300"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>مسح وإضافة بالكاميرا</span>
                    </button>
                    {(drug.barcodes && drug.barcodes.length > 0) && (
                      <button
                        type="button"
                        onClick={() => setBcPanelOpen((p) => !p)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-medium text-slate-600 dark:text-slate-300"
                      >
                        <span>{bcPanelOpen ? 'إخفاء إدارة الباركودات' : `إدارة كل الباركودات (${drug.barcodes.length})`}</span>
                      </button>
                    )}
                  </div>
                </div>

                <dd className="space-y-3">
                  <div className="flex flex-wrap items-start gap-4">
                    <RealBarcodeDisplay
                      code={drug.barcode}
                      showActions
                      showSymbologyBadge
                      brandName={displayBrand}
                      strength={drug.strength}
                      dosageForm={drug.dosageForm}
                      description={
                        drug.barcodes?.find((b) => b.isPrimary || b.code === drug.barcode)?.description
                      }
                      emptyText="لا يوجد باركود مسجل لهذا الدواء"
                    />
                    {!bcPanelOpen && drug.barcodes && drug.barcodes.length > 1 && (
                      <div className="flex-1 min-w-[220px] rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3 space-y-2">
                        <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                          الباركودات المرتبطة الإضافية ({drug.barcodes.length - 1}):
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {drug.barcodes
                            .filter((bc) => bc.code !== drug.barcode || !bc.isPrimary)
                            .map((bc) => {
                              const st = BARCODE_STATUS_META[bc.status || 'current'];
                              return (
                                <button
                                  key={bc.id}
                                  type="button"
                                  onClick={() => setBcPanelOpen(true)}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] hover:border-sky-400 transition-colors"
                                >
                                  <span dir="ltr" className="font-mono font-bold text-slate-800 dark:text-slate-100">
                                    {bc.code}
                                  </span>
                                  <span className="text-slate-500 dark:text-slate-400">
                                    {bc.description}
                                  </span>
                                  <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${st.badgeClass}`}>
                                    {st.label}
                                  </span>
                                </button>
                              );
                            })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Add / Edit Barcode Inline Form */}
                  {bcFormOpen && (
                    <div className="rounded-xl border border-sky-200 dark:border-sky-800/70 bg-sky-50/50 dark:bg-sky-950/20 p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-xs font-bold text-sky-900 dark:text-sky-200">
                          {bcEditTarget ? `تعديل الباركود (${bcEditTarget.code})` : 'إضافة باركود جديد للدواء'}
                        </h4>
                        <button
                          type="button"
                          onClick={() => {
                            setBcFormOpen(false);
                            setBcEditTarget(null);
                            setBcError('');
                          }}
                          className="p-1 rounded-lg hover:bg-sky-100 dark:hover:bg-sky-900/40 text-slate-500"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                            رقم الباركود (مع الحفاظ على الأصفار في البداية)
                          </label>
                          <div className="flex gap-1.5">
                            <input
                              type="text"
                              dir="ltr"
                              data-no-autocap="true"
                              value={bcCode}
                              onChange={(e) => {
                                setBcCode(e.target.value);
                                setBcError('');
                              }}
                              placeholder="مثال: 0628108600123"
                              className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-sky-500"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                unlockScannerAudio();
                                setScannerMode('assign');
                                setScannerOpen(true);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-semibold shrink-0"
                              title="التقاط رقم الباركود بالكاميرا"
                            >
                              <Camera className="w-3.5 h-3.5" />
                              كاميرا
                            </button>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                            حالة الباركود
                          </label>
                          <select
                            value={bcStatus}
                            onChange={(e) => setBcStatus(e.target.value as DrugBarcodeStatus)}
                            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-xs"
                          >
                            <option value="current">حالي (معتمد حالياً)</option>
                            <option value="legacy">قديم (عبوة سابقة / إصدار قديم)</option>
                            <option value="unused">غير مستخدم</option>
                          </select>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300">
                          وصف الباركود (اختر جاهزاً أو اكتب وصفاً مخصصاً)
                        </label>
                        <div className="flex flex-wrap gap-1.5">
                          {BARCODE_DESCRIPTION_PRESETS.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setBcDesc(preset)}
                              className={`px-2 py-0.5 rounded-md border text-[11px] transition-colors ${
                                bcDesc === preset
                                  ? 'bg-sky-600 border-sky-600 text-white font-semibold'
                                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-sky-400'
                              }`}
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                        <input
                          type="text"
                          value={bcDesc}
                          onChange={(e) => setBcDesc(e.target.value)}
                          placeholder="أو اكتب وصفاً مخصصاً (مثل: تغليف شركة 2026)..."
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-xs"
                        />
                      </div>

                      <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={bcIsPrimary}
                          onChange={(e) => setBcIsPrimary(e.target.checked)}
                          className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                        />
                        <span>تعيين كالباركود الأساسي الظاهر في بطاقة الدواء</span>
                      </label>

                      {bcCode.trim() && (
                        <div className="pt-1">
                          <RealBarcodeDisplay
                            code={bcCode}
                            compact
                            showSymbologyBadge
                            showActions={false}
                            emptyText="أدخل رقماً صالحاً لمعاينة صورة الباركود"
                          />
                        </div>
                      )}

                      {bcConflict && (
                        <div className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-800 dark:text-rose-200 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2">
                              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                              <div>
                                {bcConflict.type === 'same-drug' ? (
                                  <span>هذا الباركود مضاف مسبقاً لنفس الدواء.</span>
                                ) : (
                                  <span>
                                    تنبيه تعارض: الباركود مسجل مسبقاً للدواء{' '}
                                    <strong>
                                      «{bcConflict.drug.brandName || bcConflict.drug.genericName}»
                                    </strong>
                                    .
                                  </span>
                                )}
                              </div>
                            </div>
                            {bcConflict.type === 'other-drug' && (
                              <button
                                type="button"
                                onClick={() => onOpenDrug(bcConflict.drug.id)}
                                className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold shrink-0"
                              >
                                فتح الدواء
                              </button>
                            )}
                          </div>
                          {bcConflict.type === 'other-drug' && isSuperAdmin && (
                            <div className="pt-1">
                              <label className="block text-[11px] font-semibold mb-1">
                                استثناء المدير العام — اكتب مبرر تكرار الباركود للمتابعة:
                              </label>
                              <input
                                type="text"
                                value={bcExceptionReason}
                                onChange={(e) => setBcExceptionReason(e.target.value)}
                                placeholder="مثال: باركود موحد لعبوة مشتركة من نفس الوكيل..."
                                className="w-full px-2.5 py-1.5 rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {bcError && (
                        <div className="rounded-lg border border-rose-300 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                          {bcError}
                        </div>
                      )}

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setBcFormOpen(false);
                            setBcEditTarget(null);
                            setBcError('');
                          }}
                          className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          إلغاء
                        </button>
                        <button
                          type="button"
                          disabled={
                            bcBusy ||
                            !bcCode.trim() ||
                            bcConflict?.type === 'same-drug' ||
                            (bcConflict?.type === 'other-drug' && (!isSuperAdmin || !bcExceptionReason.trim()))
                          }
                          onClick={async () => {
                            setBcBusy(true);
                            setBcError('');
                            try {
                              if (bcEditTarget) {
                                await updateDrugBarcode(bcEditTarget.id, {
                                  code: bcCode,
                                  description: bcDesc,
                                  status: bcStatus,
                                  isPrimary: bcIsPrimary,
                                  exceptionReason: bcExceptionReason.trim() || undefined,
                                });
                              } else {
                                await addDrugBarcode({
                                  drugId: drug.id,
                                  code: bcCode,
                                  description: bcDesc,
                                  status: bcStatus,
                                  isPrimary: bcIsPrimary,
                                  exceptionReason: bcExceptionReason.trim() || undefined,
                                });
                              }
                              setBcFormOpen(false);
                              setBcEditTarget(null);
                              setBcCode('');
                              setBcExceptionReason('');
                              await onDataChanged();
                            } catch (err) {
                              setBcError(err instanceof Error ? err.message : 'تعذر حفظ الباركود.');
                            } finally {
                              setBcBusy(false);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-semibold"
                        >
                          {bcBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                          <span>{bcEditTarget ? 'حفظ التعديلات' : 'إضافة الباركود'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Multi-Barcode List */}
                  {bcPanelOpen && drug.barcodes && drug.barcodes.length > 0 && (
                    <div className="space-y-2.5 pt-1">
                      {drug.barcodes.map((bc) => {
                        const st = BARCODE_STATUS_META[bc.status || 'current'];
                        return (
                          <div
                            key={bc.id}
                            className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-3 ${
                              bc.isPrimary
                                ? 'border-sky-300 dark:border-sky-800 bg-sky-50/40 dark:bg-sky-950/20'
                                : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40'
                            }`}
                          >
                            <div className="flex flex-wrap items-center gap-3 min-w-0">
                              <RealBarcodeDisplay
                                code={bc.code}
                                symbology={bc.symbology || 'AUTO'}
                                compact
                                showActions
                                showSymbologyBadge
                                brandName={displayBrand}
                                strength={drug.strength}
                                dosageForm={drug.dosageForm}
                                description={bc.description}
                              />
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span dir="ltr" className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                                    {bc.code}
                                  </span>
                                  {bc.isPrimary && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-sky-600 text-white text-[10px] font-semibold">
                                      <Star className="w-2.5 h-2.5 fill-current" />
                                      أساسي
                                    </span>
                                  )}
                                  <span className={`px-1.5 py-0.5 rounded-md border text-[10px] font-semibold ${st.badgeClass}`}>
                                    {st.label}
                                  </span>
                                </div>
                                <div className="text-xs text-slate-600 dark:text-slate-300">
                                  {bc.description || 'الباركود'}
                                </div>
                                {bc.exceptionReason && (
                                  <div className="text-[11px] text-amber-700 dark:text-amber-300">
                                    استثناء إداري: {bc.exceptionReason}
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              {!bc.isPrimary && (
                                <button
                                  type="button"
                                  disabled={bcBusy}
                                  onClick={async () => {
                                    setBcBusy(true);
                                    try {
                                      await updateDrugBarcode(bc.id, { isPrimary: true, status: 'current' });
                                      await onDataChanged();
                                    } finally {
                                      setBcBusy(false);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-sky-200 dark:border-sky-800 bg-white dark:bg-slate-900 hover:bg-sky-50 text-[11px] font-semibold text-sky-700 dark:text-sky-300"
                                >
                                  <Star className="w-3 h-3" />
                                  تعيين كأساسي
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setBcEditTarget(bc);
                                  setBcCode(bc.code);
                                  setBcDesc(bc.description || 'الباركود');
                                  setBcStatus(bc.status || 'current');
                                  setBcIsPrimary(bc.isPrimary);
                                  setBcExceptionReason(bc.exceptionReason || '');
                                  setBcError('');
                                  setBcFormOpen(true);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-200"
                              >
                                <Edit3 className="w-3 h-3" />
                                تعديل
                              </button>
                              <button
                                type="button"
                                disabled={bcBusy}
                                onClick={() => {
                                  void requestDelete({
                                    itemName: bc.code,
                                    itemType: 'باركود مرتبط بالدواء',
                                    impactNote: `مرتبط بالدواء «${displayBrand}». قد يؤثر ذلك على البحث والمسح السريع لهذا الكود.`,
                                    recoverable: false,
                                    onConfirm: async () => {
                                      setBcBusy(true);
                                      try {
                                        await deleteDrugBarcode(bc.id);
                                        await onDataChanged();
                                      } finally {
                                        setBcBusy(false);
                                      }
                                    },
                                  });
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 dark:border-rose-800/70 bg-white dark:bg-slate-900 hover:bg-rose-50 text-[11px] font-medium text-rose-600 dark:text-rose-400 disabled:opacity-50"
                              >
                                <Trash2 className="w-3 h-3" />
                                حذف
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </dd>
              </div>
            </dl>
          </div>
        </section>

        {/* Linked Categories Management Panel */}
        <section className="bg-white dark:bg-slate-900 border border-sky-200/80 dark:border-sky-900/60 rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                <Link2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  التصنيفات المرتبطة بهذا الدواء ({allLinkedCategoryIds.length})
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  ملف دواء واحد وصور ومرفقات محفوظة مرة واحدة فقط في جميع هذه التصنيفات.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleOpenLinkModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-xs font-semibold shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>ربط بتصنيف إضافي</span>
            </button>
          </div>

          {allLinkedCategoryIds.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-1">
              هذا الدواء غير مرتبط بأي تصنيف حالياً. يمكنك ربطه بتصنيف واحد أو أكثر دون تكرار ملفه.
            </p>
          ) : (
            <ul className="space-y-2">
              {allLinkedCategoryIds.map((cid) => {
                const pathLabel = buildCategoryPathLabel(cid, categories);
                const isPrimary = cid === drug.categoryId;
                const isCurrent = cid === effectiveCategoryId;
                return (
                  <li
                    key={cid}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition-colors ${
                      isCurrent
                        ? 'border-sky-300 dark:border-sky-700 bg-sky-50/70 dark:bg-sky-950/35'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onOpenCategory(cid)}
                      className="flex items-center gap-2 min-w-0 flex-1 text-right hover:text-sky-700 dark:hover:text-sky-300 transition-colors"
                      title="الانتقال إلى هذا التصنيف"
                    >
                      <Tag className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                      <span dir="auto" className="font-semibold text-slate-900 dark:text-slate-100 break-words [overflow-wrap:anywhere]">
                        {pathLabel}
                      </span>
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 shrink-0">
                        {isPrimary ? 'أساسي' : 'مرتبط'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleUnlinkCategory(cid, pathLabel)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-200 dark:border-amber-800/80 bg-white dark:bg-slate-900 text-amber-800 dark:text-amber-200 hover:bg-amber-50 dark:hover:bg-amber-950/40 hover:border-amber-300 text-[11px] font-semibold shrink-0 transition-colors"
                      title={`إزالة الدواء من ${pathLabel} فقط`}
                    >
                      <Unlink className="w-3 h-3" />
                      <span>إزالة من هذا التصنيف فقط</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Structured Dosages Breakdown (when populated) */}
        {(drug.adultDose ||
          drug.pediatricDose ||
          drug.weightBasedDose ||
          drug.geriatricDose ||
          drug.renalDose ||
          drug.hepaticDose ||
          drug.dosingFrequency ||
          drug.treatmentDuration ||
          drug.maxDose ||
          drug.administrationInstructions ||
          drug.overdoseManagement) && (
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-2">
              تفاصيل الجرعات المنظمة حسب الفئات
            </h2>
            <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              {[
                { key: 'adultDose', label: 'جرعة البالغين', val: drug.adultDose },
                { key: 'pediatricDose', label: 'جرعة الأطفال', val: drug.pediatricDose },
                { key: 'weightBasedDose', label: 'الجرعة حسب الوزن', val: drug.weightBasedDose },
                { key: 'geriatricDose', label: 'جرعة كبار السن', val: drug.geriatricDose },
                { key: 'renalDose', label: 'تعديل القصور الكلوي', val: drug.renalDose },
                { key: 'hepaticDose', label: 'تعديل القصور الكبدي', val: drug.hepaticDose },
                { key: 'dosingFrequency', label: 'التكرار اليومي', val: drug.dosingFrequency },
                { key: 'treatmentDuration', label: 'مدة العلاج', val: drug.treatmentDuration },
                { key: 'maxDose', label: 'الحد الأقصى للجرعة', val: drug.maxDose },
                { key: 'administrationInstructions', label: 'إرشادات الاستخدام', val: drug.administrationInstructions },
                { key: 'overdoseManagement', label: 'تدبير الجرعة الزائدة', val: drug.overdoseManagement },
              ]
                .filter((x) => hasRichTextContent(x.val))
                .map((x) => (
                  <div
                    key={x.key}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <dt className="text-[11px] font-semibold text-sky-700 dark:text-sky-400">
                        {x.label}
                      </dt>
                      {renderTranslator(x.key, x.label, x.val || '', true)}
                    </div>
                    <dd className="mt-1 text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                      <FormattedText text={x.val} />
                    </dd>
                  </div>
                ))}
            </dl>
          </section>
        )}

        {/* Clinical Pharmacology Grid */}
        {englishSections && Object.keys(englishSections).length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-5 py-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
              <Globe className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>لغة عرض المعلومات السريرية المرجعية:</span>
            </div>
            <div className="inline-flex rounded-xl border border-indigo-200 dark:border-indigo-800 bg-slate-50 dark:bg-slate-950 p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setClinicalLang('ar')}
                className={`px-3 py-1 rounded-lg transition-colors ${
                  clinicalLang === 'ar'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                العربية المعتمدة
              </button>
              <button
                type="button"
                onClick={() => setClinicalLang('en')}
                className={`px-3 py-1 rounded-lg transition-colors ${
                  clinicalLang === 'en'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                English Original (FDA / DailyMed)
              </button>
            </div>
          </div>
        )}

        {clinicalLang === 'en' && englishSections && Object.keys(englishSections).length > 0 ? (
          <section className="grid grid-cols-1 md:grid-cols-2 gap-4" dir="ltr">
            {Object.entries(englishSections)
              .filter(([, val]) => typeof val === 'string' && val.trim().length > 0)
              .map(([secKey, secVal]) => (
                <div
                  key={secKey}
                  className="bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-900/60 rounded-2xl p-5 space-y-2 text-left"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-indigo-700 dark:text-indigo-400 uppercase tracking-wide">
                      {secKey}
                    </h2>
                    {renderTranslator(`eng_${secKey}`, secKey, secVal, true)}
                  </div>
                  <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                    {secVal}
                  </p>
                </div>
              ))}
          </section>
        ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                آلية العمل (Mechanism of Action)
              </h2>
              {hasRichTextContent(drug.mechanismOfAction) &&
                renderTranslator('mechanismOfAction', 'آلية العمل', drug.mechanismOfAction)}
            </div>
            <div className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
              <FormattedText text={drug.mechanismOfAction} fallback="لم يتم إدخال آلية العمل." />
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                الاستخدامات (Indications)
              </h2>
              {hasRichTextContent(drug.indications) &&
                renderTranslator('indications', 'الاستخدامات', drug.indications)}
            </div>
            <div className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
              <FormattedText text={drug.indications} fallback="لم يتم إدخال الاستخدامات." />
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-rose-700 dark:text-rose-400">
                موانع الاستخدام (Contraindications)
              </h2>
              {hasRichTextContent(drug.contraindications) &&
                renderTranslator('contraindications', 'موانع الاستخدام', drug.contraindications)}
            </div>
            <div className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
              <FormattedText text={drug.contraindications} fallback="لم يتم إدخال موانع الاستخدام." />
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                الآثار الجانبية (Side Effects)
              </h2>
              {hasRichTextContent(drug.sideEffects) &&
                renderTranslator('sideEffects', 'الآثار الجانبية', drug.sideEffects)}
            </div>
            <div className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
              <FormattedText text={drug.sideEffects} fallback="لم يتم إدخال الآثار الجانبية." />
            </div>
          </div>

          {[
            { key: 'warningsAndPrecautions', title: 'التحذيرات والاحتياطات', val: drug.warningsAndPrecautions },
            { key: 'adverseReactions', title: 'التفاعلات الضائرة التفصيلية', val: drug.adverseReactions },
            { key: 'pharmacodynamics', title: 'الديناميكية الدوائية (Pharmacodynamics)', val: drug.pharmacodynamics },
            { key: 'pharmacokinetics', title: 'الحركية الدوائية (Pharmacokinetics)', val: drug.pharmacokinetics },
            { key: 'pregnancy', title: 'الحمل (Pregnancy)', val: drug.pregnancy },
            { key: 'lactation', title: 'الرضاعة (Lactation)', val: drug.lactation },
            { key: 'pediatricUse', title: 'الاستخدام لدى الأطفال', val: drug.pediatricUse },
            { key: 'geriatricUse', title: 'الاستخدام لدى كبار السن', val: drug.geriatricUse },
            { key: 'renalImpairment', title: 'القصور الكلوي (سريرياً)', val: drug.renalImpairment },
            { key: 'hepaticImpairment', title: 'القصور الكبدي (سريرياً)', val: drug.hepaticImpairment },
            { key: 'overdose', title: 'أعراض الجرعة الزائدة', val: drug.overdose },
            { key: 'monitoringParameters', title: 'معايير المراقبة السريرية', val: drug.monitoringParameters },
          ]
            .filter((item) => hasRichTextContent(item.val))
            .map((item) => (
              <div
                key={item.key}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    {item.title}
                  </h2>
                  {renderTranslator(item.key, item.title, item.val || '')}
                </div>
                <div className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                  <FormattedText text={item.val} />
                </div>
              </div>
            ))}
        </section>
        )}

        {/* Drug Interactions & Pharmacist Notes */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  التداخلات الدوائية (Drug Interactions)
                </h2>
                {drug.interactions.length > 0 &&
                  renderTranslator(
                    'interactions',
                    'التداخلات الدوائية',
                    drug.interactions
                      .map((i) =>
                        [
                          i.interactingSubstance,
                          i.description,
                          i.mechanism,
                          i.effect,
                          i.recommendation,
                        ]
                          .filter(Boolean)
                          .join(' — ')
                      )
                      .join('\n'),
                    true
                  )}
              </div>
              {onCheckInteractions && (
                <button
                  type="button"
                  onClick={() => onCheckInteractions(drug.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-sky-600/30 text-sky-700 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/30 text-[11px] font-semibold"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>فحص مع أدوية أخرى</span>
                </button>
              )}
            </div>
            {drug.interactions.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                لا توجد تداخلات دوائية مسجلة.
              </p>
            ) : (
              <div className="space-y-2.5">
                {drug.interactions.map((inter) => {
                  const meta = SEVERITY_META[inter.severity];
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
                      className={`p-3 rounded-xl border text-xs space-y-1 ${meta.colorClass}`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                        <span>{inter.interactingSubstance || 'تداخل دوائي'}</span>
                        <div className="flex items-center gap-1.5">
                          {interFullText &&
                            renderTranslator(
                              `interaction_${inter.id}`,
                              `تداخل: ${inter.interactingSubstance || 'دوائي'}`,
                              interFullText,
                              true
                            )}
                          <span>{meta.label}</span>
                        </div>
                      </div>
                      {hasRichTextContent(inter.description) && (
                        <div className="opacity-90 leading-relaxed">
                          <FormattedText text={inter.description} />
                        </div>
                      )}
                      {hasRichTextContent(inter.mechanism) && (
                        <div className="opacity-90">
                          <strong>الآلية:</strong> <FormattedText text={inter.mechanism} />
                        </div>
                      )}
                      {hasRichTextContent(inter.effect) && (
                        <div className="opacity-90">
                          <strong>الأثر السريري:</strong> <FormattedText text={inter.effect} />
                        </div>
                      )}
                      {hasRichTextContent(inter.recommendation) && (
                        <div className="opacity-90">
                          <strong>التوصية:</strong> <FormattedText text={inter.recommendation} />
                        </div>
                      )}
                      {(inter.sourceName || inter.sourceUrl) && (
                        <div className="text-[11px] opacity-80 flex flex-wrap items-center gap-2 pt-0.5">
                          <span>المصدر: {inter.sourceName || 'مرجع علمي'}</span>
                          {inter.sourceUrl && /^https?:\/\//i.test(inter.sourceUrl.trim()) && (
                            <a
                              href={inter.sourceUrl.trim()}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 underline font-semibold"
                            >
                              <span>فتح المصدر</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                ملاحظات الصيدلي (Pharmacist Notes)
              </h2>
              {hasRichTextContent(drug.pharmacistNotes) &&
                renderTranslator('pharmacistNotes', 'ملاحظات الصيدلي', drug.pharmacistNotes)}
            </div>
            <div className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
              <FormattedText
                text={drug.pharmacistNotes}
                fallback="لا توجد ملاحظات صيدلانية مسجلة في بطاقة الدواء."
              />
            </div>
          </div>
        </section>

        {/* Alternatives Section */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                البدائل الدوائية المعتمدة ({linkedAlternatives.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                البدائل المرتبطة بهذا الدواء مع توضيح الاسم التجاري والعلمي والتركيز والشركة والسعر والصورة
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onOpenAlternatives && (
                <button
                  type="button"
                  onClick={() => onOpenAlternatives(drug.id)}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-600/40 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 text-xs font-semibold"
                >
                  <Repeat className="w-3.5 h-3.5" />
                  <span>عرض البدائل الأرخص سعراً</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowAltDiscover((v) => !v)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-sky-600/40 text-sky-700 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40 text-xs font-semibold"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>{showAltDiscover ? 'إخفاء المقترحات' : 'البحث عن بدائل محتملة'}</span>
              </button>
            </div>
          </div>

          {showAltDiscover && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                مرشحون مكتشفون حسب المادة الفعالة (يتطلبون اعتمادك):
              </div>
              {unlinkedCandidates.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  لا توجد أدوية أخرى مطابقة غير مرتبطة حالياً. يمكنك الربط يدوياً من صفحة تعديل الدواء.
                </p>
              ) : (
                <div className="space-y-2">
                  {unlinkedCandidates.map((cand) => {
                    const diffs = describeAlternativeDifferences(drug, cand.drug);
                    return (
                      <div
                        key={cand.drug.id}
                        className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="text-xs space-y-0.5">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {cand.drug.brandName || cand.drug.genericName}{' '}
                            <span className="font-normal text-slate-500">
                              ({cand.drug.genericName})
                            </span>
                          </div>
                          <div className="text-amber-700 dark:text-amber-300">
                            {diffs.join(' · ')}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await linkAlternatives(drug.id, cand.drug.id, cand.matchType);
                            await onDataChanged();
                          }}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shrink-0"
                        >
                          اعتماد وربط كبديل
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {linkedAlternatives.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              لا توجد بدائل مرتبطة بهذا الدواء حتى الآن.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {linkedAlternatives.map(({ drug: alt }) => {
                const altImg = alt.images.find((i) => i.isPrimary) || alt.images[0] || null;
                const diffs = describeAlternativeDifferences(drug, alt);
                return (
                  <div
                    key={alt.id}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 flex items-center gap-3.5"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenDrug(alt.id)}
                      className="w-20 h-20 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0 bg-white dark:bg-slate-900"
                    >
                      <BlobImage
                        blob={altImg?.blob}
                        alt={alt.brandName || alt.genericName}
                      />
                    </button>

                    <div className="flex-1 min-w-0 space-y-1">
                      <button
                        type="button"
                        onClick={() => onOpenDrug(alt.id)}
                        className="text-right block w-full"
                      >
                        <div className="text-sm font-bold text-slate-900 dark:text-white hover:text-sky-600 truncate">
                          <span
                            className={
                              alt.isMarketAvailable
                                ? 'inline-block rounded bg-yellow-200 dark:bg-yellow-400/35 text-slate-950 dark:text-yellow-100 px-1.5 py-0.5'
                                : undefined
                            }
                          >
                            {alt.brandName || alt.genericName}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                          {alt.genericName && (
                            <span
                              className={`text-xs truncate rounded ${
                                alt.isMarketAvailable
                                  ? 'bg-yellow-200 dark:bg-yellow-400/35 text-slate-950 dark:text-yellow-100 px-1.5 py-0.5 font-semibold'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {alt.genericName}
                            </span>
                          )}
                          {alt.isMarketAvailable && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-800 dark:text-yellow-300">
                              <BadgeCheck className="w-3 h-3" />
                              <span>متوفر</span>
                            </span>
                          )}
                        </div>
                      </button>

                      <div className="text-xs text-slate-600 dark:text-slate-300 tabular-nums truncate">
                        {[
                          alt.strength,
                          alt.manufacturer,
                          alt.price ? `${alt.price} ${alt.currency || ''}`.trim() : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>

                      {diffs.length > 0 && (
                        <div className="text-[11px] font-medium text-amber-700 dark:text-amber-300 truncate">
                          {diffs.join(' · ')}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {onOpenFullSheet && (
                        <button
                          type="button"
                          onClick={() => onOpenFullSheet(alt.id)}
                          className="p-2 rounded-lg text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40"
                          title="عرض الورقة الكاملة للبديل"
                        >
                          <FileText className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          void requestDelete({
                            itemName: alt.brandName || alt.genericName || 'البديل',
                            itemType: 'رابط بديل دوائي',
                            impactNote: `سيُفك الارتباط بين «${displayBrand}» وهذا البديل دون حذف أي من الدواءين.`,
                            recoverable: false,
                            successMessage: `تم إلغاء ربط البديل «${alt.brandName || alt.genericName}» بنجاح`,
                            onConfirm: async () => {
                              await unlinkAlternatives(drug.id, alt.id);
                              await onDataChanged();
                            },
                          });
                        }}
                        className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 shrink-0"
                        title="إلغاء ربط البديل"
                      >
                        <Unlink className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* v2.0 Drug Batches & Medical References Summary */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  التشغيلات والصلاحية ({drugBatches.length})
                </h2>
              </div>
              {onOpenExpiry && (
                <button
                  type="button"
                  onClick={() => onOpenExpiry(drug.id)}
                  className="text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline"
                >
                  + إدارة / إضافة تشغيلة
                </button>
              )}
            </div>
            {drugBatches.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                لا توجد تشغيلات نشطة مسجلة لهذا الدواء (تتبع الصلاحيات اختياري).
              </p>
            ) : (
              <div className="space-y-2">
                {drugBatches.map((b) => {
                  const days = getDaysUntilExpiry(b.expiryDate);
                  const meta = getExpiryTierMeta(getExpiryTier(days), days);
                  return (
                    <div
                      key={b.id}
                      className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="font-mono font-semibold text-slate-900 dark:text-white">
                          EXP: {b.expiryDate} {b.batchNumber ? `· LOT: ${b.batchNumber}` : ''}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          الكمية: <strong className="font-mono">{b.quantity}</strong>
                          {b.supplier ? ` · المورد: ${b.supplier}` : ''}
                        </div>
                      </div>
                      <span className={`px-2 py-0.5 rounded-lg border text-[11px] font-semibold ${meta.classes}`}>
                        {meta.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  المراجع الطبية المرتبطة ({drugReferences.length})
                </h2>
              </div>
              {onOpenReferences && (
                <button
                  type="button"
                  onClick={() => onOpenReferences(drug.id)}
                  className="text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline"
                >
                  + إضافة / إدارة المراجع
                </button>
              )}
            </div>
            {drugReferences.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                لا توجد مراجع طبية مرتبطة بهذا الدواء بعد.
              </p>
            ) : (
              <div className="space-y-2">
                {drugReferences.map((ref) => (
                  <div
                    key={ref.id}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-white">
                        {ref.sourceName} ({ref.sourceType})
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                          ref.verifiedByPharmacist
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {ref.verifiedByPharmacist ? (
                          <>
                            <CheckCircle2 className="w-3 h-3" />
                            <span>معتمد</span>
                          </>
                        ) : (
                          <>
                            <Clock className="w-3 h-3" />
                            <span>بانتظار التحقق</span>
                          </>
                        )}
                      </span>
                    </div>
                    {ref.publicationTitle && (
                      <div className="text-slate-600 dark:text-slate-300">{ref.publicationTitle}</div>
                    )}
                    {ref.url && (
                      <a
                        href={ref.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-sky-700 dark:text-sky-400 font-semibold hover:underline"
                      >
                        <span>فتح المصدر</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Drug-Specific Personal Notes & Change History */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <MessageSquarePlus className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                ملاحظاتي الخاصة حول هذا الدواء ({drugNotes.length})
              </h2>
            </div>

            <form onSubmit={handleAddNote} className="space-y-2.5">
              <input
                type="text"
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="عنوان الملاحظة..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
              />
              <RichTextEditor
                rows={2}
                compact
                toolbarMode="docked"
                value={noteContent}
                onChange={setNoteContent}
                placeholder="أضف ملاحظة صيدلانية مرتبطة بهذا الدواء..."
                ariaLabel="ملاحظة الدواء"
              />
              <button
                type="submit"
                disabled={savingNote || (!noteTitle.trim() && !hasRichTextContent(noteContent))}
                className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                {savingNote ? 'جاري الحفظ...' : 'إضافة ملاحظة'}
              </button>
            </form>

            {drugNotes.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                {drugNotes.map((n) => (
                  <div
                    key={n.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white">
                        {n.title}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line">
                        <FormattedText text={n.content} />
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        {new Date(n.updatedAt).toLocaleString('ar-EG')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void requestDelete({
                          itemName: n.title || 'ملاحظة سريرية',
                          itemType: 'ملاحظة دواء',
                          impactNote: `مرتبطة بالدواء «${displayBrand}».`,
                          recoverable: true,
                          onConfirm: async () => {
                            await deleteNote(n.id);
                            await onDataChanged();
                          },
                        });
                      }}
                      className="p-1.5 text-slate-400 hover:text-rose-600"
                      title="حذف الملاحظة"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-slate-500" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                سجل تعديلات هذا الدواء ({drugHistory.length})
              </h2>
            </div>

            {drugHistory.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                لا توجد تعديلات مسجلة بعد.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-80 overflow-y-auto">
                {drugHistory.map((h) => (
                  <div
                    key={h.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {h.summary}
                      </span>
                      <span className="text-[11px] text-slate-400 font-mono shrink-0">
                        {new Date(h.timestamp).toLocaleDateString('ar-EG')}
                      </span>
                    </div>
                    {h.changes && h.changes.length > 0 && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5">
                        {h.changes.map((c, idx) => (
                          <div key={idx}>
                            <strong>{c.field}:</strong> {stripRichTextFormatting(c.oldValue)} ←{' '}
                            {stripRichTextFormatting(c.newValue)}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Print / PDF Dedicated Drug Card */}
      <div className="print-only text-slate-900 space-y-5">
        <div className="flex items-start justify-between border-b-2 border-sky-600 pb-4">
          <div>
            <div className="text-xs font-bold text-sky-700">
              Pharmacology – Drug Encyclopedia | بطاقة معلومات الدواء
            </div>
            <h1 className="text-2xl font-bold mt-1">
              <span
                className={
                  drug.isMarketAvailable
                    ? 'bg-yellow-200 text-slate-950 px-1.5 py-0.5 rounded'
                    : undefined
                }
              >
                {displayBrand}
              </span>
            </h1>
            {drug.genericName && (
              <div className="mt-0.5 flex items-center gap-2">
                <span
                  className={`text-sm font-medium rounded ${
                    drug.isMarketAvailable
                      ? 'bg-yellow-200 text-slate-950 px-1.5 py-0.5 font-semibold'
                      : 'text-slate-600'
                  }`}
                >
                  {drug.genericName}
                </span>
                {drug.isMarketAvailable && (
                  <span className="text-xs font-bold text-amber-800">(متوفر في السوق)</span>
                )}
              </div>
            )}
            <div
              dir="auto"
              className="text-xs text-slate-500 mt-1 whitespace-normal break-words [overflow-wrap:anywhere]"
            >
              {categoryPath.map((c) => c.nameAr).join(' / ') || 'غير مصنف'}
            </div>
          </div>
          {activeImage && (
            <div className="w-28 h-24 rounded-lg overflow-hidden border border-slate-300">
              <BlobImage blob={activeImage.blob} alt={displayBrand} />
            </div>
          )}
        </div>

        <div className="grid grid-cols-3 gap-3 text-xs border border-slate-200 rounded-lg p-3">
          <div>
            <strong>المواد الفعالة:</strong>{' '}
            {drug.ingredients.map((i) => `${i.name} ${i.strength}`.trim()).join(' + ') || '—'}
          </div>
          <div>
            <strong>الشكل الدوائي:</strong> {drug.dosageForm || '—'}
          </div>
          <div>
            <strong>التركيز:</strong> {drug.strength || '—'}
          </div>
          <div>
            <strong>طريقة الاستخدام:</strong> {drug.administration || '—'}
          </div>
          <div>
            <strong>الجرعة:</strong> <FormattedText text={drug.dosage} fallback="—" />
          </div>
          <div>
            <strong>الشركة والمنشأ:</strong>{' '}
            {[drug.manufacturer, drug.countryOfOrigin].filter(Boolean).join(' - ') || '—'}
          </div>
          <div>
            <strong>السعر:</strong>{' '}
            {drug.price ? `${drug.price} ${drug.currency || ''}`.trim() : '—'}
          </div>
          <div>
            <strong>الباركود:</strong>{' '}
            {drug.barcode ? (
              <span className="inline-flex flex-col items-start gap-1 mt-1 align-top">
                <span dir="ltr" className="font-mono">{drug.barcode}</span>
                {(() => {
                  const spec = generateBarcodeSpec(drug.barcode, 'AUTO');
                  return spec ? (
                    <BarcodeSvgVector spec={spec} barHeight={32} barWidth={1.6} showDigits={false} />
                  ) : null;
                })()}
              </span>
            ) : (
              '—'
            )}
          </div>
        </div>

        <div className="space-y-3 text-xs">
          {hasRichTextContent(drug.mechanismOfAction) && (
            <div className="print-break-inside-avoid">
              <h3 className="font-bold text-slate-900">آلية العمل (Mechanism of Action):</h3>
              <div className="mt-0.5 whitespace-pre-line">
                <FormattedText text={drug.mechanismOfAction} />
              </div>
            </div>
          )}
          {hasRichTextContent(drug.indications) && (
            <div className="print-break-inside-avoid">
              <h3 className="font-bold text-slate-900">الاستخدامات (Indications):</h3>
              <div className="mt-0.5 whitespace-pre-line">
                <FormattedText text={drug.indications} />
              </div>
            </div>
          )}
          {hasRichTextContent(drug.contraindications) && (
            <div className="print-break-inside-avoid">
              <h3 className="font-bold text-rose-800">موانع الاستخدام (Contraindications):</h3>
              <div className="mt-0.5 whitespace-pre-line">
                <FormattedText text={drug.contraindications} />
              </div>
            </div>
          )}
          {hasRichTextContent(drug.sideEffects) && (
            <div className="print-break-inside-avoid">
              <h3 className="font-bold text-slate-900">الآثار الجانبية (Side Effects):</h3>
              <div className="mt-0.5 whitespace-pre-line">
                <FormattedText text={drug.sideEffects} />
              </div>
            </div>
          )}
          {drug.interactions.length > 0 && (
            <div className="print-break-inside-avoid">
              <h3 className="font-bold text-slate-900">التداخلات الدوائية (Drug Interactions):</h3>
              <ul className="mt-1 list-disc pr-5 space-y-0.5">
                {drug.interactions.map((i) => (
                  <li key={i.id}>
                    <strong>{i.interactingSubstance}:</strong>{' '}
                    <FormattedText text={i.description} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {linkedAlternatives.length > 0 && (
            <div className="print-break-inside-avoid">
              <h3 className="font-bold text-slate-900">البدائل المعتمدة:</h3>
              <p className="mt-0.5">
                {linkedAlternatives
                  .map(
                    ({ drug: a }) =>
                      `${a.brandName || a.genericName} (${[a.strength, a.dosageForm, a.manufacturer]
                        .filter(Boolean)
                        .join(' · ')})`
                  )
                  .join(' | ')}
              </p>
            </div>
          )}
          {hasRichTextContent(drug.pharmacistNotes) && (
            <div className="print-break-inside-avoid">
              <h3 className="font-bold text-slate-900">ملاحظات الصيدلي:</h3>
              <div className="mt-0.5 whitespace-pre-line">
                <FormattedText text={drug.pharmacistNotes} />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Delete handled by unified DoubleConfirmDeleteProvider */}

      <LinkDrugToCategoryModal
        open={linkModalOpen}
        drug={drug}
        categories={categories}
        alreadyOccupiedCategoryIds={occupiedCategoryIds}
        busy={linkingBusy}
        error={linkError}
        onClose={() => {
          if (!linkingBusy) setLinkModalOpen(false);
        }}
        onConfirmLink={handleConfirmLinkToCategories}
      />

      <ImageLightboxModal
        images={drug.images}
        initialIndex={safeIdx}
        open={lightboxOpen}
        onClose={() => setLightboxOpen(false)}
      />

      <BarcodeScannerModal
        open={scannerOpen}
        mode={scannerMode}
        drugs={allDrugs}
        currentDrugId={drug.id}
        editingDrugId={scannerMode === 'assign' ? drug.id : undefined}
        onClose={() => {
          setScannerOpen(false);
          setScannerMode('verify-or-lookup');
        }}
        onAssignBarcode={(scannedCode) => {
          setBcPanelOpen(true);
          setBcFormOpen(true);
          setBcCode(scannedCode);
          setBcError('');
          setScannerOpen(false);
          setScannerMode('verify-or-lookup');
        }}
        onSelectDrug={onOpenDrug}
        onCreateDrugWithBarcode={onCreateDrugWithBarcode}
        onDataChanged={onDataChanged}
      />

      <DrugImageStudioModal
        open={studioOpen}
        drugName={displayBrand}
        initialImages={studioSourceImages}
        initialIndex={safeIdx}
        onClose={() => setStudioOpen(false)}
        onSaveEnhanced={handleSaveStudioImage}
      />

      <DrugAiCompletionModal
        open={aiCompletionOpen}
        drug={{ ...drug, imagesCount: drug.images.length }}
        categories={categories}
        onClose={() => setAiCompletionOpen(false)}
        onApplySuggestions={async ({ suggestions, sources, addReferences }) => {
          await persistApprovedCompletionToExistingDrug({
            drug,
            existingReferences: references,
            suggestions,
            sources,
            addReferences,
          });
          await onDataChanged();
        }}
      />
    </div>
  );
};

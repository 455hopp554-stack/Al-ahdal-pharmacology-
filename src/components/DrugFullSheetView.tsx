import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  BookOpen,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  FileText,
  FlaskConical,
  GitCompareArrows,
  Heart,
  History,
  Image as ImageIcon,
  Layers,
  NotebookPen,
  Pill,
  Printer,
  ShieldAlert,
  Sparkles,
  Store,
  Syringe,
  X,
  ZoomIn,
} from 'lucide-react';
import type {
  AlternativeLink,
  Category,
  ChangeHistoryEntry,
  DrugBatch,
  DrugFull,
  DrugInteraction,
  MedicalReference,
  PharmacistNote,
} from '../types/pharmacology';
import {
  describeAlternativeDifferences,
  getLinkedAlternativesForDrug,
} from '../utils/alternativesEngine';
import { getCategoryPath } from '../utils/categoriesTree';
import { getDaysUntilExpiry, getExpiryTier, getExpiryTierMeta } from '../utils/batchExpiry';
import { BlobImage } from './BlobImage';
import { CategoryHierarchyBadges } from './CategoryHierarchyBadges';
import { CrossCategoryNotice } from './CrossCategoryNotice';
import { MultiCategoryStarBadge } from './MultiCategoryStarBadge';
import { IMAGE_CATEGORY_LABELS, ImageLightboxModal } from './ImageLightboxModal';
import { FormattedText } from './FormattedText';
import { RealBarcodeDisplay } from './RealBarcodeDisplay';
import { hasRichTextContent } from '../utils/richText';
import { evaluateDrugProfileCompleteness } from '../utils/drugProfileCompleteness';
import { DrugAiCompletionModal } from './DrugAiCompletionModal';
import { persistApprovedCompletionToExistingDrug } from '../utils/applyDrugCompletionSuggestions';

interface DrugFullSheetViewProps {
  drug: DrugFull;
  categories: Category[];
  allDrugs: DrugFull[];
  allAlternatives: AlternativeLink[];
  notes: PharmacistNote[];
  history: ChangeHistoryEntry[];
  batches: DrugBatch[];
  references: MedicalReference[];
  isCompared: boolean;
  onClose: () => void;
  onEdit: (drugId: string) => void;
  onOpenFullSheet: (drugId: string) => void;
  onOpenDetail: (drugId: string) => void;
  onOpenCategory: (categoryId: string) => void;
  onToggleFavorite: (drugId: string) => void;
  onToggleCompare: (drugId: string) => void;
  onToggleMarketAvailable?: (drugId: string) => void;
  onCheckInteractions?: (drugId: string) => void;
  onDataChanged?: () => Promise<void> | void;
}

const SEVERITY_META: Record<
  DrugInteraction['severity'],
  { label: string; badgeClass: string }
> = {
  major: {
    label: 'تداخل شديد (Major)',
    badgeClass:
      'text-rose-800 dark:text-rose-200 bg-rose-100/80 dark:bg-rose-950/60 border-rose-300 dark:border-rose-800',
  },
  moderate: {
    label: 'تداخل متوسط (Moderate)',
    badgeClass:
      'text-amber-900 dark:text-amber-200 bg-amber-100/80 dark:bg-amber-950/60 border-amber-300 dark:border-amber-800',
  },
  minor: {
    label: 'تداخل بسيط (Minor)',
    badgeClass:
      'text-sky-900 dark:text-sky-200 bg-sky-100/80 dark:bg-sky-950/60 border-sky-300 dark:border-sky-800',
  },
  unknown: {
    label: 'غير محدد (Unknown)',
    badgeClass:
      'text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700',
  },
  info: {
    label: 'ملاحظة تداخل',
    badgeClass:
      'text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700',
  },
};

const MATCH_TYPE_LABELS: Record<string, string> = {
  exact: 'مطابق تماماً',
  strength_diff: 'اختلاف التركيز',
  form_diff: 'اختلاف الشكل الدوائي',
  route_diff: 'اختلاف طريقة الإعطاء',
  manual: 'ربط يدوي',
};

interface SheetSectionBannerProps {
  id: string;
  number: string;
  titleAr: string;
  titleEn: string;
  icon: React.ReactNode;
  colorScheme:
    | 'sky'
    | 'teal'
    | 'indigo'
    | 'violet'
    | 'rose'
    | 'amber'
    | 'cyan'
    | 'emerald'
    | 'purple';
  rightSlot?: React.ReactNode;
}

const BANNER_STYLES: Record<
  SheetSectionBannerProps['colorScheme'],
  { wrapper: string; numberBox: string; subtitle: string }
> = {
  sky: {
    wrapper:
      'bg-sky-100/85 dark:bg-sky-950/70 border-y border-sky-200 dark:border-sky-800/80 text-sky-950 dark:text-sky-100',
    numberBox: 'bg-sky-700 text-white dark:bg-sky-600',
    subtitle: 'text-sky-700 dark:text-sky-300',
  },
  teal: {
    wrapper:
      'bg-teal-100/85 dark:bg-teal-950/70 border-y border-teal-200 dark:border-teal-800/80 text-teal-950 dark:text-teal-100',
    numberBox: 'bg-teal-700 text-white dark:bg-teal-600',
    subtitle: 'text-teal-700 dark:text-teal-300',
  },
  indigo: {
    wrapper:
      'bg-indigo-100/85 dark:bg-indigo-950/70 border-y border-indigo-200 dark:border-indigo-800/80 text-indigo-950 dark:text-indigo-100',
    numberBox: 'bg-indigo-700 text-white dark:bg-indigo-600',
    subtitle: 'text-indigo-700 dark:text-indigo-300',
  },
  violet: {
    wrapper:
      'bg-violet-100/85 dark:bg-violet-950/70 border-y border-violet-200 dark:border-violet-800/80 text-violet-950 dark:text-violet-100',
    numberBox: 'bg-violet-700 text-white dark:bg-violet-600',
    subtitle: 'text-violet-700 dark:text-violet-300',
  },
  rose: {
    wrapper:
      'bg-rose-100/85 dark:bg-rose-950/70 border-y border-rose-200 dark:border-rose-800/80 text-rose-950 dark:text-rose-100',
    numberBox: 'bg-rose-700 text-white dark:bg-rose-600',
    subtitle: 'text-rose-700 dark:text-rose-300',
  },
  amber: {
    wrapper:
      'bg-amber-100/85 dark:bg-amber-950/70 border-y border-amber-200 dark:border-amber-800/80 text-amber-950 dark:text-amber-100',
    numberBox: 'bg-amber-700 text-white dark:bg-amber-600',
    subtitle: 'text-amber-800 dark:text-amber-300',
  },
  cyan: {
    wrapper:
      'bg-cyan-100/85 dark:bg-cyan-950/70 border-y border-cyan-200 dark:border-cyan-800/80 text-cyan-950 dark:text-cyan-100',
    numberBox: 'bg-cyan-700 text-white dark:bg-cyan-600',
    subtitle: 'text-cyan-700 dark:text-cyan-300',
  },
  emerald: {
    wrapper:
      'bg-emerald-100/85 dark:bg-emerald-950/70 border-y border-emerald-200 dark:border-emerald-800/80 text-emerald-950 dark:text-emerald-100',
    numberBox: 'bg-emerald-700 text-white dark:bg-emerald-600',
    subtitle: 'text-emerald-700 dark:text-emerald-300',
  },
  purple: {
    wrapper:
      'bg-purple-100/85 dark:bg-purple-950/70 border-y border-purple-200 dark:border-purple-800/80 text-purple-950 dark:text-purple-100',
    numberBox: 'bg-purple-700 text-white dark:bg-purple-600',
    subtitle: 'text-purple-700 dark:text-purple-300',
  },
};

const SheetSectionBanner: React.FC<SheetSectionBannerProps> = ({
  id,
  number,
  titleAr,
  titleEn,
  icon,
  colorScheme,
  rightSlot,
}) => {
  const styles = BANNER_STYLES[colorScheme];
  return (
    <div
      id={id}
      className={`px-5 sm:px-8 py-3.5 flex flex-wrap items-center justify-between gap-3 ${styles.wrapper}`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <span
          className={`w-7 h-7 rounded-lg text-xs font-mono font-bold tabular-nums flex items-center justify-center shrink-0 ${styles.numberBox}`}
        >
          {number}
        </span>
        <span className="shrink-0 opacity-90">{icon}</span>
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-bold leading-snug">{titleAr}</h2>
          <div className={`text-[11px] font-medium tracking-wide ${styles.subtitle}`} dir="ltr" style={{ textAlign: 'right' }}>
            {titleEn}
          </div>
        </div>
      </div>
      {rightSlot && <div className="shrink-0">{rightSlot}</div>}
    </div>
  );
};

export const DrugFullSheetView: React.FC<DrugFullSheetViewProps> = ({
  drug,
  categories,
  allDrugs,
  allAlternatives,
  notes,
  history,
  batches,
  references,
  isCompared,
  onClose,
  onEdit,
  onOpenFullSheet,
  onOpenDetail,
  onOpenCategory,
  onToggleFavorite,
  onToggleCompare,
  onToggleMarketAvailable,
  onCheckInteractions,
  onDataChanged,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [aiCompletionOpen, setAiCompletionOpen] = useState(false);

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

  useEffect(() => {
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, [drug.id]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !lightboxOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxOpen, onClose]);

  const categoryPath = useMemo(
    () => getCategoryPath(drug.categoryId, categories),
    [drug.categoryId, categories]
  );

  const linkedAlternatives = useMemo(
    () => getLinkedAlternativesForDrug(drug.id, allAlternatives, allDrugs),
    [drug.id, allAlternatives, allDrugs]
  );

  const drugBatches = useMemo(
    () => batches.filter((b) => b.drugId === drug.id),
    [batches, drug.id]
  );

  const drugReferences = useMemo(
    () => references.filter((r) => r.drugId === drug.id),
    [references, drug.id]
  );

  const drugNotes = useMemo(
    () => notes.filter((n) => n.drugId === drug.id),
    [notes, drug.id]
  );

  const drugHistory = useMemo(
    () => history.filter((h) => h.entityId === drug.id),
    [history, drug.id]
  );

  const primaryImage = drug.images.find((img) => img.isPrimary) || drug.images[0] || null;
  const displayBrand = drug.brandName || drug.genericName || 'دواء بدون اسم';

  const scrollToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const dosageRows = [
    { label: 'الجرعة المعتادة (Usual Dosage)', val: drug.dosage },
    { label: 'جرعة البالغين (Adult Dose)', val: drug.adultDose },
    { label: 'جرعة الأطفال (Pediatric Dose)', val: drug.pediatricDose },
    { label: 'الجرعة حسب الوزن (Weight-Based)', val: drug.weightBasedDose },
    { label: 'جرعة كبار السن (Geriatric Dose)', val: drug.geriatricDose },
    { label: 'تعديل القصور الكلوي (Renal Dose)', val: drug.renalDose },
    { label: 'تعديل القصور الكبدي (Hepatic Dose)', val: drug.hepaticDose },
    { label: 'التكرار اليومي (Dosing Frequency)', val: drug.dosingFrequency },
    { label: 'مدة العلاج (Treatment Duration)', val: drug.treatmentDuration },
    { label: 'الحد الأقصى للجرعة (Max Dose)', val: drug.maxDose },
    { label: 'إرشادات الإعطاء (Administration Instructions)', val: drug.administrationInstructions },
    { label: 'تدبير الجرعة الزائدة (Overdose Management)', val: drug.overdoseManagement },
  ].filter((item) => hasRichTextContent(item.val));

  const clinicalRows = [
    { title: 'دواعي الاستخدام (Indications)', val: drug.indications, titleColor: 'text-violet-800 dark:text-violet-300' },
    { title: 'آلية العمل (Mechanism of Action)', val: drug.mechanismOfAction, titleColor: 'text-violet-800 dark:text-violet-300' },
    { title: 'الديناميكية الدوائية (Pharmacodynamics)', val: drug.pharmacodynamics, titleColor: 'text-violet-800 dark:text-violet-300' },
    { title: 'الحركية الدوائية (Pharmacokinetics)', val: drug.pharmacokinetics, titleColor: 'text-violet-800 dark:text-violet-300' },
    { title: 'التحذيرات والاحتياطات (Warnings & Precautions)', val: drug.warningsAndPrecautions, titleColor: 'text-amber-800 dark:text-amber-300' },
    { title: 'الحمل (Pregnancy)', val: drug.pregnancy, titleColor: 'text-violet-800 dark:text-violet-300' },
    { title: 'الرضاعة (Lactation)', val: drug.lactation, titleColor: 'text-violet-800 dark:text-violet-300' },
    { title: 'الاستخدام لدى الأطفال (Pediatric Use)', val: drug.pediatricUse, titleColor: 'text-violet-800 dark:text-violet-300' },
    { title: 'الاستخدام لدى كبار السن (Geriatric Use)', val: drug.geriatricUse, titleColor: 'text-violet-800 dark:text-violet-300' },
    { title: 'القصور الكلوي (Renal Impairment)', val: drug.renalImpairment, titleColor: 'text-violet-800 dark:text-violet-300' },
    { title: 'القصور الكبدي (Hepatic Impairment)', val: drug.hepaticImpairment, titleColor: 'text-violet-800 dark:text-violet-300' },
    { title: 'معايير المراقبة السريرية (Monitoring Parameters)', val: drug.monitoringParameters, titleColor: 'text-violet-800 dark:text-violet-300' },
  ].filter((item) => hasRichTextContent(item.val));

  const safetyRows = [
    { title: 'موانع الاستخدام (Contraindications)', val: drug.contraindications, emphasis: true },
    { title: 'الآثار الجانبية (Side Effects)', val: drug.sideEffects, emphasis: false },
    { title: 'التفاعلات الضائرة التفصيلية (Adverse Reactions)', val: drug.adverseReactions, emphasis: false },
    { title: 'أعراض وتأثيرات الجرعة الزائدة (Overdose)', val: drug.overdose, emphasis: true },
  ].filter((item) => hasRichTextContent(item.val));

  const sectionIndexLinks = [
    { id: 'sheet-sec-identity', label: 'الهوية والصور', activeClass: 'text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/50 border-sky-200 dark:border-sky-800' },
    { id: 'sheet-sec-composition', label: 'المواد والتركيب', activeClass: 'text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/50 border-teal-200 dark:border-teal-800' },
    { id: 'sheet-sec-dosage', label: 'الجرعات', activeClass: 'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-800' },
    { id: 'sheet-sec-clinical', label: 'المعلومات السريرية', activeClass: 'text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-950/50 border-violet-200 dark:border-violet-800' },
    { id: 'sheet-sec-safety', label: 'الموانع والآثار', activeClass: 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800' },
    { id: 'sheet-sec-interactions', label: `التداخلات (${drug.interactions.length})`, activeClass: 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800' },
    { id: 'sheet-sec-commercial', label: 'التجاري والتسجيل', activeClass: 'text-cyan-800 dark:text-cyan-300 bg-cyan-50 dark:bg-cyan-950/50 border-cyan-200 dark:border-cyan-800' },
    { id: 'sheet-sec-alternatives', label: `البدائل (${linkedAlternatives.length})`, activeClass: 'text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800' },
    { id: 'sheet-sec-records', label: 'التشغيلات والمراجع والملاحظات', activeClass: 'text-purple-800 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/50 border-purple-200 dark:border-purple-800' },
  ];

  return (
    <div
      ref={scrollContainerRef}
      className="print-full-sheet fixed inset-0 z-50 overflow-y-auto bg-slate-200/90 dark:bg-[#060A12]/95 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="full-sheet-title"
    >
      {/* Top Sticky Action Bar */}
      <header className="no-print sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 px-3 sm:px-6 py-2.5">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold shrink-0 whitespace-nowrap"
            >
              <ArrowRight className="w-4 h-4" />
              <span>رجوع</span>
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-700 dark:text-sky-400">
                <FileText className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">الورقة الدوائية الكاملة</span>
              </div>
              <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {displayBrand}
                {drug.strength ? ` · ${drug.strength}` : ''}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onToggleFavorite(drug.id)}
              className={`p-2 sm:px-3 sm:py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                drug.isFavorite
                  ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title={drug.isFavorite ? 'إزالة من المفضلة' : 'إضافة للمفضلة'}
            >
              <Heart className={`w-4 h-4 ${drug.isFavorite ? 'fill-current' : ''}`} />
              <span className="hidden md:inline">{drug.isFavorite ? 'مفضل' : 'تفضيل'}</span>
            </button>

            {onToggleMarketAvailable && (
              <button
                type="button"
                onClick={() => onToggleMarketAvailable(drug.id)}
                aria-pressed={drug.isMarketAvailable}
                className={`p-2 sm:px-3 sm:py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  drug.isMarketAvailable
                    ? 'border-yellow-400 dark:border-yellow-500/60 bg-yellow-100 dark:bg-yellow-500/25 text-amber-900 dark:text-yellow-200'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-yellow-50/70 dark:hover:bg-yellow-950/25'
                }`}
                title={
                  drug.isMarketAvailable
                    ? 'متوفر في السوق — اضغط لإلغاء التحديد'
                    : 'تحديد كمتوفر في السوق'
                }
              >
                {drug.isMarketAvailable ? (
                  <BadgeCheck className="w-4 h-4 text-amber-700 dark:text-yellow-300" />
                ) : (
                  <Store className="w-4 h-4" />
                )}
                <span className="hidden md:inline">
                  {drug.isMarketAvailable ? 'متوفر بالسوق' : 'توفر السوق'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onToggleCompare(drug.id)}
              className={`p-2 sm:px-3 sm:py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                isCompared
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title="مقارنة الدواء"
            >
              <GitCompareArrows className="w-4 h-4" />
              <span className="hidden md:inline">{isCompared ? 'بالمقارنة' : 'مقارنة'}</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold whitespace-nowrap shrink-0"
              title="طباعة الورقة أو حفظ PDF"
            >
              <Printer className="w-4 h-4" />
              <span className="hidden sm:inline">طباعة / PDF</span>
            </button>

            {actionableMissingCount > 0 && (
              <button
                type="button"
                onClick={() => setAiCompletionOpen(true)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/45 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-xs font-semibold whitespace-nowrap shrink-0"
                title="إكمال الحقول الناقصة بالذكاء الاصطناعي"
              >
                <Sparkles className="w-4 h-4" />
                <span className="hidden sm:inline">
                  إكمال بالذكاء ({actionableMissingCount})
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onEdit(drug.id)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <Edit3 className="w-4 h-4" />
              <span className="hidden sm:inline">تعديل</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
              aria-label="إغلاق"
              title="إغلاق الورقة"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Single Continuous Full Paper Document ("ورقة كاملة") */}
      <div className="max-w-5xl mx-auto px-2 sm:px-6 py-4 sm:py-8 print:p-0 print:max-w-none">
        <article className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden print:shadow-none print:border-0 print:rounded-none">
          {/* Document Masthead */}
          <div className="px-5 sm:px-8 py-6 bg-gradient-to-l from-sky-50/70 via-white to-white dark:from-sky-950/40 dark:via-slate-900 dark:to-slate-900 border-b border-slate-200 dark:border-slate-800">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
              <div className="space-y-2.5 flex-1 min-w-0">
                <div className="text-xs text-sky-700 dark:text-sky-400 font-semibold">
                  Pharmacology — الملف الدوائي الشامل
                </div>
                <CategoryHierarchyBadges
                  categoryId={drug.categoryId}
                  categories={categories}
                  onSelectCategory={(catId) => {
                    onClose();
                    onOpenCategory(catId);
                  }}
                />
                <CrossCategoryNotice
                  drug={drug}
                  allDrugs={allDrugs}
                  categories={categories}
                  onOpenCategory={(catId) => {
                    onClose();
                    onOpenCategory(catId);
                  }}
                  onOpenDrug={(id) => {
                    onClose();
                    onOpenDetail(id);
                  }}
                />

                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <h1
                    id="full-sheet-title"
                    className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white leading-tight text-balance"
                  >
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
                    size="md"
                    onOpenCategory={(catId) => {
                      onClose();
                      onOpenCategory(catId);
                    }}
                    onOpenDrug={(id) => {
                      onClose();
                      onOpenDetail(id);
                    }}
                  />
                </div>

                {drug.genericName ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onToggleMarketAvailable?.(drug.id)}
                      aria-pressed={drug.isMarketAvailable}
                      title={
                        drug.isMarketAvailable
                          ? 'متوفر في السوق — اضغط على الاسم العلمي لإلغاء التحديد'
                          : 'اضغط على الاسم العلمي لتحديد الدواء كمتوفر في السوق'
                      }
                      className={`text-base sm:text-lg font-medium rounded-lg transition-colors text-right ${
                        drug.isMarketAvailable
                          ? 'bg-yellow-200 dark:bg-yellow-400/35 text-slate-950 dark:text-yellow-100 ring-1 ring-yellow-300 dark:ring-yellow-500/50 px-2.5 py-0.5 font-semibold'
                          : 'text-sky-700 dark:text-sky-400 hover:bg-yellow-50 dark:hover:bg-yellow-950/30 px-1.5 py-0.5 -mr-1.5'
                      }`}
                      dir="ltr"
                      style={{ textAlign: 'right' }}
                    >
                      {drug.genericName}
                    </button>
                    {drug.isMarketAvailable && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-yellow-100 dark:bg-yellow-500/25 border border-yellow-400 dark:border-yellow-500/60 text-amber-900 dark:text-yellow-200 text-xs font-bold">
                        <BadgeCheck className="w-3.5 h-3.5 text-amber-700 dark:text-yellow-300" />
                        <span>متوفر في السوق</span>
                      </span>
                    )}
                  </div>
                ) : (
                  drug.isMarketAvailable && (
                    <div>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-yellow-100 dark:bg-yellow-500/25 border border-yellow-400 dark:border-yellow-500/60 text-amber-900 dark:text-yellow-200 text-xs font-bold">
                        <BadgeCheck className="w-3.5 h-3.5 text-amber-700 dark:text-yellow-300" />
                        <span>متوفر في السوق</span>
                      </span>
                    </div>
                  )
                )}

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                  {drug.strength && (
                    <span>
                      التركيز: <strong className="font-mono text-slate-900 dark:text-white">{drug.strength}</strong>
                    </span>
                  )}
                  {drug.dosageForm && (
                    <span>
                      الشكل الدوائي: <strong className="text-slate-900 dark:text-white">{drug.dosageForm}</strong>
                    </span>
                  )}
                  {drug.manufacturer && (
                    <span>
                      الشركة المصنعة: <strong className="text-slate-900 dark:text-white">{drug.manufacturer}</strong>
                    </span>
                  )}
                  {drug.price && (
                    <span>
                      السعر:{' '}
                      <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                        {drug.price} {drug.currency || ''}
                      </strong>
                    </span>
                  )}
                </div>
              </div>

              {primaryImage && (
                <button
                  type="button"
                  onClick={() => {
                    const idx = drug.images.findIndex((i) => i.id === primaryImage.id);
                    setLightboxIndex(idx >= 0 ? idx : 0);
                    setLightboxOpen(true);
                  }}
                  className="w-28 h-28 sm:w-32 sm:h-32 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shrink-0 self-start group relative"
                  title="تكبير الصورة"
                >
                  <BlobImage blob={primaryImage.blob} alt={displayBrand} />
                  <span className="no-print absolute bottom-1.5 left-1.5 p-1 rounded bg-slate-900/75 text-white opacity-90 group-hover:opacity-100">
                    <ZoomIn className="w-3.5 h-3.5" />
                  </span>
                </button>
              )}
            </div>

            {/* Quick Section Jump Navigation (Screen only) */}
            <div className="no-print mt-5 pt-4 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center gap-1.5">
              {sectionIndexLinks.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => scrollToSection(sec.id)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-opacity hover:opacity-85 whitespace-nowrap ${sec.activeClass}`}
                >
                  {sec.label}
                </button>
              ))}
            </div>
          </div>

          {/* ============================================================== */}
          {/* SECTION 1: Identity, Category Hierarchy & Drug Gallery (Sky)   */}
          {/* ============================================================== */}
          <section className="print-break-inside-avoid">
            <SheetSectionBanner
              id="sheet-sec-identity"
              number="01"
              titleAr="الهوية الدوائية والتصنيف والصور"
              titleEn="Drug Identity, Classification & Media"
              icon={<Pill className="w-5 h-5" />}
              colorScheme="sky"
              rightSlot={
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenDetail(drug.id);
                  }}
                  className="no-print text-xs font-semibold underline hover:opacity-80"
                >
                  فتح صفحة الدواء التفاعلية
                </button>
              }
            />

            <div className="px-5 sm:px-8 py-5 space-y-5">
              <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4 text-sm">
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">الاسم التجاري (Brand Name)</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                    {drug.brandName ? (
                      <span
                        className={
                          drug.isMarketAvailable
                            ? 'inline-block bg-yellow-200 dark:bg-yellow-400/35 text-slate-950 dark:text-yellow-100 px-2 py-0.5 rounded font-semibold'
                            : undefined
                        }
                      >
                        {drug.brandName}
                      </span>
                    ) : (
                      '—'
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">الاسم العلمي (Generic Name)</dt>
                  <dd className="mt-0.5 font-medium text-slate-900 dark:text-white" dir="ltr" style={{ textAlign: 'right' }}>
                    {drug.genericName ? (
                      <span
                        className={
                          drug.isMarketAvailable
                            ? 'inline-block bg-yellow-200 dark:bg-yellow-400/35 text-slate-950 dark:text-yellow-100 px-2 py-0.5 rounded font-semibold'
                            : undefined
                        }
                      >
                        {drug.genericName}
                      </span>
                    ) : (
                      '—'
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">رمز الباركود (Barcode)</dt>
                  <dd className="mt-1 space-y-2">
                    <RealBarcodeDisplay
                      code={drug.barcode}
                      compact
                      showActions={false}
                      showSymbologyBadge
                      brandName={displayBrand}
                      strength={drug.strength}
                      dosageForm={drug.dosageForm}
                      emptyText="لا يوجد باركود مسجل لهذا الدواء"
                    />
                    {drug.barcodes && drug.barcodes.length > 1 && (
                      <div className="space-y-1 pt-1">
                        <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          باركودات إضافية ({drug.barcodes.length - 1}):
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {drug.barcodes
                            .filter((bc) => bc.code !== drug.barcode || !bc.isPrimary)
                            .map((bc) => (
                              <span
                                key={bc.id}
                                dir="ltr"
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-mono text-slate-700 dark:text-slate-200"
                              >
                                <span>{bc.code}</span>
                                <span dir="rtl" className="font-sans text-[10px] text-slate-500 dark:text-slate-400">
                                  ({bc.description || 'إضافي'} · {bc.status === 'legacy' ? 'قديم' : bc.status === 'unused' ? 'غير مستخدم' : 'حالي'})
                                </span>
                              </span>
                            ))}
                        </div>
                      </div>
                    )}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-slate-500 dark:text-slate-400 mb-1.5">المسار التصنيفي والهوية البصرية</dt>
                  <dd className="space-y-2">
                    <CategoryHierarchyBadges
                      categoryId={drug.categoryId}
                      categories={categories}
                      onSelectCategory={(catId) => {
                        onClose();
                        onOpenCategory(catId);
                      }}
                    />
                    <CrossCategoryNotice
                      drug={drug}
                      allDrugs={allDrugs}
                      categories={categories}
                      onOpenCategory={(catId) => {
                        onClose();
                        onOpenCategory(catId);
                      }}
                      onOpenDrug={(id) => {
                        onClose();
                        onOpenDetail(id);
                      }}
                    />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">تاريخ الإضافة / آخر تحديث</dt>
                  <dd className="mt-0.5 text-xs font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                    {new Date(drug.createdAt).toLocaleDateString('ar-EG')} ·{' '}
                    {new Date(drug.updatedAt).toLocaleDateString('ar-EG')}
                  </dd>
                </div>
              </dl>

              {drug.images.length > 0 && (
                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                    <ImageIcon className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    <span>صور العبوة والدواء المحفوظة ({drug.images.length})</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3">
                    {drug.images.map((img, idx) => (
                      <button
                        key={img.id}
                        type="button"
                        onClick={() => {
                          setLightboxIndex(idx);
                          setLightboxOpen(true);
                        }}
                        className="group text-right rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50 dark:bg-slate-950 hover:border-sky-500 transition-colors"
                      >
                        <div className="aspect-[4/3] overflow-hidden bg-slate-100 dark:bg-slate-800">
                          <BlobImage
                            blob={img.blob}
                            alt={img.caption || IMAGE_CATEGORY_LABELS[img.category] || displayBrand}
                            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform"
                          />
                        </div>
                        <div className="px-2 py-1.5 text-[11px] text-slate-600 dark:text-slate-300 truncate">
                          {img.caption || IMAGE_CATEGORY_LABELS[img.category] || 'صورة'}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* ============================================================== */}
          {/* SECTION 2: Active Ingredients, Composition & Pack (Teal)       */}
          {/* ============================================================== */}
          <section className="print-break-inside-avoid">
            <SheetSectionBanner
              id="sheet-sec-composition"
              number="02"
              titleAr="المواد الفعالة والتركيب والعبوة"
              titleEn="Active Ingredients, Formulation & Packaging"
              icon={<FlaskConical className="w-5 h-5" />}
              colorScheme="teal"
            />

            <div className="px-5 sm:px-8 py-5 space-y-5">
              {drug.ingredients.length > 0 ? (
                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-xs sm:text-sm text-right">
                    <thead className="bg-teal-50/70 dark:bg-teal-950/30 text-teal-900 dark:text-teal-200 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold">#</th>
                        <th className="py-2.5 px-3 font-semibold">المادة الفعالة</th>
                        <th className="py-2.5 px-3 font-semibold">التركيز</th>
                        <th className="py-2.5 px-3 font-semibold">الوحدة</th>
                        <th className="py-2.5 px-3 font-semibold">النسبة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {drug.ingredients.map((ing, idx) => (
                        <tr key={ing.id}>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">
                            {ing.name}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                            {ing.strength || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                            {ing.unit || '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {ing.percentage || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  لم يتم إدخال مواد فعالة مفصلة.
                </p>
              )}

              <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-4 text-sm">
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">التركيز العام (Strength)</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                    {drug.strength || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">الشكل الدوائي (Dosage Form)</dt>
                  <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">
                    {drug.dosageForm || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">طريقة الإعطاء (Route)</dt>
                  <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">
                    {drug.administration || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">حجم العبوة (Pack Size)</dt>
                  <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">
                    {drug.packSize || '—'}
                  </dd>
                </div>
              </dl>

              {(hasRichTextContent(drug.fullComposition) || hasRichTextContent(drug.excipients)) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-4 border-t border-slate-100 dark:border-slate-800 text-sm">
                  {hasRichTextContent(drug.fullComposition) && (
                    <div>
                      <h3 className="text-xs font-bold text-teal-800 dark:text-teal-300 mb-1">
                        التركيب الكامل (Full Composition)
                      </h3>
                      <div className="text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                        <FormattedText text={drug.fullComposition} />
                      </div>
                    </div>
                  )}
                  {hasRichTextContent(drug.excipients) && (
                    <div>
                      <h3 className="text-xs font-bold text-teal-800 dark:text-teal-300 mb-1">
                        السواغات والمواد غير الفعالة (Excipients)
                      </h3>
                      <div className="text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                        <FormattedText text={drug.excipients} />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* ============================================================== */}
          {/* SECTION 3: Structured Dosages & Administration (Indigo)        */}
          {/* ============================================================== */}
          <section className="print-break-inside-avoid">
            <SheetSectionBanner
              id="sheet-sec-dosage"
              number="03"
              titleAr="الجرعات المنظمة وطريقة الاستخدام"
              titleEn="Structured Dosages & Administration Regimen"
              icon={<Syringe className="w-5 h-5" />}
              colorScheme="indigo"
            />

            <div className="px-5 sm:px-8 py-5">
              {dosageRows.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  لا توجد تفاصيل جرعات مسجلة لهذا الدواء بعد.
                </p>
              ) : (
                <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4 text-sm">
                  {dosageRows.map((row) => (
                    <div
                      key={row.label}
                      className="pb-3 border-b border-slate-100 dark:border-slate-800/80"
                    >
                      <dt className="text-xs font-bold text-indigo-800 dark:text-indigo-300">
                        {row.label}
                      </dt>
                      <dd className="mt-1 text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                        <FormattedText text={row.val} />
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          </section>

          {/* ============================================================== */}
          {/* SECTION 4: Clinical Pharmacology (Violet)                      */}
          {/* ============================================================== */}
          <section>
            <SheetSectionBanner
              id="sheet-sec-clinical"
              number="04"
              titleAr="المعلومات السريرية وعلم الأدوية"
              titleEn="Clinical Pharmacology, Indications & Special Populations"
              icon={<Activity className="w-5 h-5" />}
              colorScheme="violet"
            />

            <div className="px-5 sm:px-8 py-5">
              {clinicalRows.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  لا توجد معلومات سريرية مسجلة لهذا الدواء بعد.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5">
                  {clinicalRows.map((item) => (
                    <div
                      key={item.title}
                      className="print-break-inside-avoid pb-3 border-b border-slate-100 dark:border-slate-800/80"
                    >
                      <h3 className={`text-xs sm:text-sm font-bold mb-1.5 ${item.titleColor}`}>
                        {item.title}
                      </h3>
                      <div className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                        <FormattedText text={item.val} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* ============================================================== */}
          {/* SECTION 5: Contraindications, Side Effects & Overdose (Rose)   */}
          {/* ============================================================== */}
          <section className="print-break-inside-avoid">
            <SheetSectionBanner
              id="sheet-sec-safety"
              number="05"
              titleAr="موانع الاستخدام والآثار الجانبية والجرعة الزائدة"
              titleEn="Contraindications, Side Effects & Toxicity"
              icon={<AlertTriangle className="w-5 h-5" />}
              colorScheme="rose"
            />

            <div className="px-5 sm:px-8 py-5">
              {safetyRows.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  لا توجد موانع استخدام أو آثار جانبية مسجلة حتى الآن.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5">
                  {safetyRows.map((item) => (
                    <div
                      key={item.title}
                      className="pb-3 border-b border-slate-100 dark:border-slate-800/80"
                    >
                      <h3
                        className={`text-xs sm:text-sm font-bold mb-1.5 ${
                          item.emphasis
                            ? 'text-rose-700 dark:text-rose-300'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {item.title}
                      </h3>
                      <div className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                        <FormattedText text={item.val} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* ============================================================== */}
          {/* SECTION 6: Drug Interactions (Amber)                           */}
          {/* ============================================================== */}
          <section className="print-break-inside-avoid">
            <SheetSectionBanner
              id="sheet-sec-interactions"
              number="06"
              titleAr={`التداخلات الدوائية (${drug.interactions.length})`}
              titleEn="Documented Drug Interactions"
              icon={<ShieldAlert className="w-5 h-5" />}
              colorScheme="amber"
              rightSlot={
                onCheckInteractions && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onCheckInteractions(drug.id);
                    }}
                    className="no-print text-xs font-semibold underline hover:opacity-80"
                  >
                    فحص في أداة التداخلات
                  </button>
                )
              }
            />

            <div className="px-5 sm:px-8 py-5">
              {drug.interactions.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  لا توجد تداخلات دوائية مسجلة في ملف هذا الدواء.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {drug.interactions.map((inter) => {
                    const meta = SEVERITY_META[inter.severity];
                    return (
                      <div key={inter.id} className="py-3.5 first:pt-0 last:pb-0 space-y-1.5 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {inter.interactingSubstance || 'مادة متداخلة'}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                        </div>
                        {hasRichTextContent(inter.description) && (
                          <div className="text-slate-700 dark:text-slate-200 leading-relaxed">
                            <FormattedText text={inter.description} />
                          </div>
                        )}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-xs text-slate-600 dark:text-slate-300">
                          {hasRichTextContent(inter.mechanism) && (
                            <div>
                              <strong className="text-amber-800 dark:text-amber-300">الآلية:</strong>{' '}
                              <FormattedText text={inter.mechanism} />
                            </div>
                          )}
                          {hasRichTextContent(inter.effect) && (
                            <div>
                              <strong className="text-amber-800 dark:text-amber-300">الأثر:</strong>{' '}
                              <FormattedText text={inter.effect} />
                            </div>
                          )}
                          {hasRichTextContent(inter.recommendation) && (
                            <div>
                              <strong className="text-amber-800 dark:text-amber-300">التوصية:</strong>{' '}
                              <FormattedText text={inter.recommendation} />
                            </div>
                          )}
                        </div>
                        {(inter.sourceName || inter.sourceUrl) && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            المصدر: {inter.sourceName || inter.sourceUrl}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* ============================================================== */}
          {/* SECTION 7: Commercial, Registration & Pharmacist Notes (Cyan)  */}
          {/* ============================================================== */}
          <section className="print-break-inside-avoid">
            <SheetSectionBanner
              id="sheet-sec-commercial"
              number="07"
              titleAr="البيانات التجارية والتسجيل وملاحظات الصيدلي"
              titleEn="Commercial, Regulatory & Pharmacist Notes"
              icon={<Building2 className="w-5 h-5" />}
              colorScheme="cyan"
            />

            <div className="px-5 sm:px-8 py-5 space-y-5">
              <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4 text-sm">
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">الشركة المصنعة</dt>
                  <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">
                    {drug.manufacturer || '—'}
                  </dd>
                </div>
                {drug.marketingCompany?.trim() && (
                  <div>
                    <dt className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                      <span>الشركة المسوّقة</span>
                      <span className="text-[11px] font-medium text-sky-700 dark:text-sky-300">(مسوّقة)</span>
                    </dt>
                    <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">
                      {drug.marketingCompany.trim()}
                    </dd>
                  </div>
                )}
                {drug.packagingCompany?.trim() && (
                  <div>
                    <dt className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                      <span>الشركة المغلّفة</span>
                      <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300">(مغلّفة)</span>
                    </dt>
                    <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">
                      {drug.packagingCompany.trim()}
                    </dd>
                  </div>
                )}
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">بلد المنشأ</dt>
                  <dd className="mt-0.5 font-medium text-slate-900 dark:text-white">
                    {drug.countryOfOrigin || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">رقم التسجيل الدوائي</dt>
                  <dd className="mt-0.5 font-mono text-slate-900 dark:text-white tabular-nums">
                    {drug.registrationNumber || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">السعر المعتمد</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {drug.price ? `${drug.price} ${drug.currency || ''}`.trim() : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">الباركود</dt>
                  <dd className="mt-1">
                    <RealBarcodeDisplay
                      code={drug.barcode}
                      compact
                      showActions={false}
                      showSymbologyBadge
                      emptyText="لا يوجد باركود مسجل لهذا الدواء"
                    />
                  </dd>
                </div>
              </dl>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
                <h3 className="text-xs font-bold text-cyan-800 dark:text-cyan-300 mb-1.5">
                  ملاحظات الصيدلي المعتمدة في البطاقة (Pharmacist Notes)
                </h3>
                <div className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                  <FormattedText
                    text={drug.pharmacistNotes}
                    fallback="لا توجد ملاحظات صيدلانية مسجلة في البطاقة."
                  />
                </div>
              </div>
            </div>
          </section>

          {/* ============================================================== */}
          {/* SECTION 8: Approved Therapeutic Alternatives (Emerald)         */}
          {/* ============================================================== */}
          <section className="print-break-inside-avoid">
            <SheetSectionBanner
              id="sheet-sec-alternatives"
              number="08"
              titleAr={`البدائل الدوائية المعتمدة (${linkedAlternatives.length})`}
              titleEn="Linked Therapeutic & Generic Alternatives"
              icon={<Layers className="w-5 h-5" />}
              colorScheme="emerald"
            />

            <div className="px-5 sm:px-8 py-5">
              {linkedAlternatives.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  لا توجد بدائل مرتبطة بهذا الدواء حتى الآن.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {linkedAlternatives.map(({ drug: alt, link }) => {
                    const altImg = alt.images.find((i) => i.isPrimary) || alt.images[0] || null;
                    const diffs = describeAlternativeDifferences(drug, alt);
                    return (
                      <div
                        key={alt.id}
                        className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex items-center gap-3"
                      >
                        <div className="w-14 h-14 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0 bg-white dark:bg-slate-900">
                          <BlobImage
                            blob={altImg?.blob}
                            alt={alt.brandName || alt.genericName}
                          />
                        </div>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                              <span
                                className={
                                  alt.isMarketAvailable
                                    ? 'inline-block rounded bg-yellow-200 dark:bg-yellow-400/35 text-slate-950 dark:text-yellow-100 px-1.5 py-0.5'
                                    : undefined
                                }
                              >
                                {alt.brandName || alt.genericName}
                              </span>
                            </span>
                            <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 shrink-0">
                              {MATCH_TYPE_LABELS[link.matchType] || 'بديل'}
                            </span>
                          </div>
                          {alt.genericName && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`text-xs truncate rounded ${
                                  alt.isMarketAvailable
                                    ? 'bg-yellow-200 dark:bg-yellow-400/35 text-slate-950 dark:text-yellow-100 px-1.5 py-0.5 font-semibold'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {alt.genericName}
                              </span>
                              {alt.isMarketAvailable && (
                                <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-800 dark:text-yellow-300">
                                  <BadgeCheck className="w-3 h-3" />
                                  <span>متوفر</span>
                                </span>
                              )}
                            </div>
                          )}
                          <div className="text-xs text-slate-600 dark:text-slate-300 tabular-nums truncate">
                            {[
                              alt.strength,
                              alt.dosageForm,
                              alt.manufacturer,
                              alt.price ? `${alt.price} ${alt.currency || ''}`.trim() : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                          {diffs.length > 0 && (
                            <div className="text-[11px] text-amber-700 dark:text-amber-300 truncate">
                              {diffs.join(' · ')}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenFullSheet(alt.id)}
                          className="no-print p-2 rounded-lg border border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 shrink-0"
                          title="عرض الورقة الكاملة للبديل"
                          aria-label={`عرض الورقة الكاملة لـ ${alt.brandName || alt.genericName}`}
                        >
                          <FileText className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* ============================================================== */}
          {/* SECTION 9: Batches, References, Personal Notes & History (Purple) */}
          {/* ============================================================== */}
          <section>
            <SheetSectionBanner
              id="sheet-sec-records"
              number="09"
              titleAr="التشغيلات والمراجع والملاحظات الخاصة وسجل التعديلات"
              titleEn="Batches & Expiry, Medical References, Notes & Audit History"
              icon={<BookOpen className="w-5 h-5" />}
              colorScheme="purple"
            />

            <div className="px-5 sm:px-8 py-5 space-y-6">
              {/* Batches & Expiry */}
              <div className="space-y-2.5 print-break-inside-avoid">
                <h3 className="flex items-center gap-2 text-xs sm:text-sm font-bold text-purple-800 dark:text-purple-300">
                  <CalendarClock className="w-4 h-4" />
                  <span>التشغيلات والصلاحيات المسجلة ({drugBatches.length})</span>
                </h3>
                {drugBatches.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    لا توجد تشغيلات مسجلة لهذا الدواء.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-xs text-right">
                      <thead className="bg-purple-50/60 dark:bg-purple-950/30 text-purple-900 dark:text-purple-200 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="py-2 px-3 font-semibold">رقم التشغيلة</th>
                          <th className="py-2 px-3 font-semibold">تاريخ الانتهاء</th>
                          <th className="py-2 px-3 font-semibold">الكمية</th>
                          <th className="py-2 px-3 font-semibold">المورد</th>
                          <th className="py-2 px-3 font-semibold">الحالة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {drugBatches.map((b) => {
                          const days = getDaysUntilExpiry(b.expiryDate);
                          const meta = getExpiryTierMeta(getExpiryTier(days), days);
                          return (
                            <tr key={b.id}>
                              <td className="py-2 px-3 font-mono text-slate-900 dark:text-white">
                                {b.batchNumber || '—'}
                              </td>
                              <td className="py-2 px-3 font-mono tabular-nums text-slate-900 dark:text-white">
                                {b.expiryDate}
                              </td>
                              <td className="py-2 px-3 font-mono tabular-nums">{b.quantity}</td>
                              <td className="py-2 px-3 text-slate-600 dark:text-slate-300">
                                {b.supplier || '—'}
                              </td>
                              <td className="py-2 px-3">
                                {b.status === 'disposed' ? (
                                  <span className="text-slate-500">تم الإتلاف</span>
                                ) : (
                                  <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${meta.classes}`}>
                                    {meta.label}
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Medical References */}
              <div className="space-y-2.5 pt-4 border-t border-slate-100 dark:border-slate-800 print-break-inside-avoid">
                <h3 className="flex items-center gap-2 text-xs sm:text-sm font-bold text-purple-800 dark:text-purple-300">
                  <BookOpen className="w-4 h-4" />
                  <span>المراجع الطبية المرتبطة ({drugReferences.length})</span>
                </h3>
                {drugReferences.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    لا توجد مراجع طبية مرتبطة بهذا الدواء.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {drugReferences.map((ref) => (
                      <div key={ref.id} className="py-2.5 first:pt-0 last:pb-0 text-xs space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {ref.sourceName} ({ref.sourceType})
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 font-semibold ${
                              ref.verifiedByPharmacist
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {ref.verifiedByPharmacist ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>معتمد</span>
                              </>
                            ) : (
                              <>
                                <Clock className="w-3.5 h-3.5" />
                                <span>بانتظار التحقق</span>
                              </>
                            )}
                          </span>
                        </div>
                        {ref.publicationTitle && (
                          <div className="text-slate-700 dark:text-slate-300">{ref.publicationTitle}</div>
                        )}
                        {hasRichTextContent(ref.pharmacistNotes) && (
                          <div className="text-slate-500 dark:text-slate-400">
                            <FormattedText text={ref.pharmacistNotes} />
                          </div>
                        )}
                        {ref.url && (
                          <a
                            href={ref.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 font-semibold hover:underline"
                          >
                            <span>فتح المصدر المرجعي</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Personal Pharmacist Notes & Change History */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-4 border-t border-slate-100 dark:border-slate-800">
                <div className="space-y-2.5 print-break-inside-avoid">
                  <h3 className="flex items-center gap-2 text-xs sm:text-sm font-bold text-purple-800 dark:text-purple-300">
                    <NotebookPen className="w-4 h-4" />
                    <span>الملاحظات الخاصة ({drugNotes.length})</span>
                  </h3>
                  {drugNotes.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      لا توجد ملاحظات خاصة مرتبطة بهذا الدواء.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {drugNotes.map((n) => (
                        <div key={n.id} className="py-2 first:pt-0 last:pb-0 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900 dark:text-white">{n.title}</span>
                            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                              {new Date(n.updatedAt).toLocaleDateString('ar-EG')}
                            </span>
                          </div>
                          {hasRichTextContent(n.content) && (
                            <div className="text-slate-600 dark:text-slate-300 whitespace-pre-line">
                              <FormattedText text={n.content} />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2.5 print-break-inside-avoid">
                  <h3 className="flex items-center gap-2 text-xs sm:text-sm font-bold text-purple-800 dark:text-purple-300">
                    <History className="w-4 h-4" />
                    <span>سجل التعديلات ({drugHistory.length})</span>
                  </h3>
                  {drugHistory.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      لا توجد تعديلات مسجلة في السجل.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {drugHistory.slice(0, 8).map((h) => (
                        <div key={h.id} className="py-2 first:pt-0 last:pb-0 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {h.summary}
                            </span>
                            <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                              {new Date(h.timestamp).toLocaleDateString('ar-EG')}
                            </span>
                          </div>
                          {h.changes && h.changes.length > 0 && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {h.changes
                                .slice(0, 3)
                                .map((c) => c.field)
                                .join(' · ')}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>
        </article>
      </div>

      <ImageLightboxModal
        images={drug.images}
        initialIndex={lightboxIndex}
        open={lightboxOpen}
        onClose={() => setLightboxOpen(false)}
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
          await onDataChanged?.();
        }}
      />
    </div>
  );
};

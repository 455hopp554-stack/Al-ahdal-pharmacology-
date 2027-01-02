import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CalendarClock,
  Check,
  ChevronUp,
  Edit3,
  Eye,
  EyeOff,
  FlaskConical,
  HelpCircle,
  Loader2,
  Pill,
  Save,
  Stethoscope,
  X,
} from 'lucide-react';
import type {
  Category,
  CategoryMedicalInfoSectionKey,
} from '../types/pharmacology';
import { saveCategoryMedicalInfoSection } from '../db/database';
import {
  CATEGORY_MEDICAL_INFO_SECTIONS,
  countPopulatedMedicalInfoSections,
  formatMedicalInfoUpdatedAt,
  getMedicalInfoSectionMeta,
  hasMedicalInfoSectionContent,
} from '../utils/categoryMedicalInfo';
import { hasRichTextContent } from '../utils/richText';
import { FormattedText } from './FormattedText';
import { RichTextEditor } from './RichTextEditor';

const SECTION_VISUALS: Record<
  CategoryMedicalInfoSectionKey,
  {
    Icon: React.ComponentType<{ className?: string }>;
    iconBoxClass: string;
    activeRingClass: string;
  }
> = {
  symptoms: {
    Icon: AlertCircle,
    iconBoxClass:
      'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 border-rose-200/80 dark:border-rose-800/70',
    activeRingClass: 'border-[#075A9C] bg-sky-50/90 dark:bg-sky-950/60 ring-2 ring-[#075A9C]/25',
  },
  causes: {
    Icon: HelpCircle,
    iconBoxClass:
      'bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 border-amber-200/80 dark:border-amber-800/70',
    activeRingClass: 'border-[#075A9C] bg-sky-50/90 dark:bg-sky-950/60 ring-2 ring-[#075A9C]/25',
  },
  diagnosis: {
    Icon: Stethoscope,
    iconBoxClass:
      'bg-sky-50 dark:bg-sky-950/50 text-[#075A9C] dark:text-sky-400 border-sky-200/80 dark:border-sky-800/70',
    activeRingClass: 'border-[#075A9C] bg-sky-50/90 dark:bg-sky-950/60 ring-2 ring-[#075A9C]/25',
  },
  treatment: {
    Icon: Pill,
    iconBoxClass:
      'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 border-emerald-200/80 dark:border-emerald-800/70',
    activeRingClass: 'border-[#075A9C] bg-sky-50/90 dark:bg-sky-950/60 ring-2 ring-[#075A9C]/25',
  },
  investigations: {
    Icon: FlaskConical,
    iconBoxClass:
      'bg-violet-50 dark:bg-violet-950/50 text-violet-600 dark:text-violet-400 border-violet-200/80 dark:border-violet-800/70',
    activeRingClass: 'border-[#075A9C] bg-sky-50/90 dark:bg-sky-950/60 ring-2 ring-[#075A9C]/25',
  },
};

interface CategoryMedicalInfoToggleProps {
  open: boolean;
  populatedCount: number;
  onToggle: () => void;
}

export const CategoryMedicalInfoToggle: React.FC<CategoryMedicalInfoToggleProps> = ({
  open,
  populatedCount,
  onToggle,
}) => {
  const label = open
    ? 'إغلاق المعلومات الطبية الشاملة'
    : populatedCount > 0
      ? `عرض المعلومات الطبية الشاملة (${populatedCount} من 5 أقسام محفوظة)`
      : 'عرض المعلومات الطبية الشاملة';

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-label={label}
      title={label}
      className={`relative w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#075A9C] ${
        open
          ? 'bg-[#075A9C] border-[#075A9C] text-white hover:bg-[#05467A]'
          : 'bg-sky-50/90 dark:bg-sky-950/50 border-sky-200 dark:border-sky-800 text-[#075A9C] dark:text-sky-300 hover:bg-[#D6EAF8] dark:hover:bg-sky-900/60'
      }`}
    >
      {open ? <EyeOff className="w-4.5 h-4.5" /> : <Eye className="w-4.5 h-4.5" />}
      {!open && populatedCount > 0 && (
        <span
          aria-hidden="true"
          className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
        />
      )}
    </button>
  );
};

interface CategoryMedicalInfoPanelProps {
  category: Category;
  onClosePanel: () => void;
  onCategoryUpdated: () => Promise<void> | void;
}

export const CategoryMedicalInfoPanel: React.FC<CategoryMedicalInfoPanelProps> = ({
  category,
  onClosePanel,
  onCategoryUpdated,
}) => {
  const [activeSection, setActiveSection] = useState<CategoryMedicalInfoSectionKey | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [draftContent, setDraftContent] = useState('');
  const [draftReferences, setDraftReferences] = useState('');
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(
    null
  );
  const [pendingAction, setPendingAction] = useState<
    | { type: 'switch'; section: CategoryMedicalInfoSectionKey }
    | { type: 'close-section' }
    | { type: 'close-panel' }
    | null
  >(null);

  // Reset completely when category changes so content between diseases is never mixed
  useEffect(() => {
    setActiveSection(null);
    setIsEditing(false);
    setDraftContent('');
    setDraftReferences('');
    setSaving(false);
    setStatusMessage(null);
    setPendingAction(null);
  }, [category.id]);

  const activeData = activeSection ? category.medicalInfo?.[activeSection] : undefined;
  const activeMeta = activeSection ? getMedicalInfoSectionMeta(activeSection) : null;
  const activeVisual = activeSection ? SECTION_VISUALS[activeSection] : null;
  const populatedCount = countPopulatedMedicalInfoSections(category.medicalInfo);

  const isDirty =
    isEditing &&
    activeSection !== null &&
    (draftContent !== (activeData?.content || '') ||
      draftReferences.trim() !== (activeData?.references || '').trim());

  const executePendingOrAction = (
    action:
      | { type: 'switch'; section: CategoryMedicalInfoSectionKey }
      | { type: 'close-section' }
      | { type: 'close-panel' }
  ) => {
    setPendingAction(null);
    setStatusMessage(null);
    setIsEditing(false);
    if (action.type === 'close-panel') {
      onClosePanel();
      return;
    }
    if (action.type === 'close-section') {
      setActiveSection(null);
      return;
    }
    setActiveSection(action.section);
  };

  const handleSectionButtonClick = (key: CategoryMedicalInfoSectionKey) => {
    if (saving) return;
    const action =
      activeSection === key
        ? ({ type: 'close-section' } as const)
        : ({ type: 'switch', section: key } as const);

    if (isDirty) {
      setPendingAction(action);
      return;
    }
    executePendingOrAction(action);
  };

  const handleClosePanelClick = () => {
    if (saving) return;
    if (isDirty) {
      setPendingAction({ type: 'close-panel' });
      return;
    }
    onClosePanel();
  };

  const handleStartEdit = () => {
    if (!activeSection) return;
    setStatusMessage(null);
    setPendingAction(null);
    setDraftContent(activeData?.content || '');
    setDraftReferences(activeData?.references || '');
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setPendingAction(null);
    setIsEditing(false);
    setDraftContent(activeData?.content || '');
    setDraftReferences(activeData?.references || '');
    setStatusMessage(null);
  };

  const handleSave = async () => {
    if (!activeSection || saving) return;
    setSaving(true);
    setStatusMessage(null);
    setPendingAction(null);
    try {
      await saveCategoryMedicalInfoSection(category.id, activeSection, {
        content: draftContent,
        references: draftReferences,
      });
      await onCategoryUpdated();
      setIsEditing(false);
      const savedHasContent =
        hasRichTextContent(draftContent) || Boolean(draftReferences.trim());
      setStatusMessage({
        type: 'ok',
        text: savedHasContent
          ? 'تم حفظ المعلومات الطبية محلياً بنجاح وتجهيزها للمزامنة والنسخ الاحتياطي.'
          : 'تم تفريغ محتوى هذا القسم بنجاح.',
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر حفظ المعلومات الطبية.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      dir="rtl"
      className="rounded-2xl border border-[#075A9C]/35 dark:border-sky-700/70 bg-sky-50/45 dark:bg-slate-900/80 overflow-hidden shadow-sm"
    >
      {/* Panel Header */}
      <div className="bg-[#075A9C] dark:bg-sky-900 text-white px-3.5 py-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Stethoscope className="w-4 h-4 shrink-0 opacity-95" aria-hidden="true" />
          <span className="text-xs sm:text-sm font-bold truncate">
            المعلومات الطبية الشاملة
          </span>
          {populatedCount > 0 && (
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-white/20 text-white tabular-nums shrink-0">
              {populatedCount}/5
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={handleClosePanelClick}
          disabled={saving}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold shrink-0 transition-colors cursor-pointer disabled:opacity-50"
          aria-label="إغلاق المعلومات الطبية الشاملة"
        >
          <EyeOff className="w-3.5 h-3.5" />
          <span>إغلاق</span>
          <ChevronUp className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="p-3 sm:p-4 space-y-3">
        {/* 5 Independent Medical Section Icons */}
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
          {CATEGORY_MEDICAL_INFO_SECTIONS.map((section) => {
            const { Icon, iconBoxClass, activeRingClass } = SECTION_VISUALS[section.key];
            const isActive = activeSection === section.key;
            const hasContent = hasMedicalInfoSectionContent(category.medicalInfo?.[section.key]);
            return (
              <button
                key={section.key}
                type="button"
                onClick={() => handleSectionButtonClick(section.key)}
                aria-expanded={isActive}
                title={`${section.labelAr} (${section.labelEn})`}
                className={`relative flex flex-col items-center justify-center gap-1.5 px-2 py-2.5 rounded-xl border text-center transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#075A9C] ${
                  isActive
                    ? activeRingClass
                    : 'border-sky-200/80 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#075A9C]/50 hover:bg-sky-50/70 dark:hover:bg-slate-800/80'
                }`}
              >
                {hasContent && (
                  <span
                    aria-label="يحتوي على معلومات محفوظة"
                    title="يحتوي على معلومات محفوظة"
                    className="absolute top-1.5 left-1.5 w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center"
                  >
                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                  </span>
                )}
                <span
                  className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${iconBoxClass}`}
                >
                  <Icon className="w-5 h-5" />
                </span>
                <span className="text-[11px] sm:text-xs font-bold leading-tight text-slate-900 dark:text-slate-100 break-words">
                  {section.labelAr}
                </span>
              </button>
            );
          })}
        </div>

        {/* Unsaved-changes guard */}
        {pendingAction && (
          <div
            role="alert"
            className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950 dark:text-amber-100"
          >
            <span className="font-semibold">
              لديك تعديلات غير محفوظة في هذا القسم. هل تريد تجاهلها والمتابعة؟
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => executePendingOrAction(pendingAction)}
                className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer"
              >
                تجاهل ومتابعة
              </button>
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-amber-900 dark:text-amber-200 text-[11px] font-semibold cursor-pointer"
              >
                العودة للتحرير
              </button>
            </div>
          </div>
        )}

        {/* Status feedback */}
        {statusMessage && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 text-xs font-medium flex items-center justify-between gap-2 ${
              statusMessage.type === 'ok'
                ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/90 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                : 'border-rose-200 dark:border-rose-800 bg-rose-50/90 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
            }`}
          >
            <span>{statusMessage.text}</span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="p-0.5 rounded hover:bg-black/5 cursor-pointer"
              aria-label="إغلاق الرسالة"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Opened Single Section Body */}
        {activeSection && activeMeta && activeVisual && (
          <div className="rounded-xl border border-sky-200/90 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden">
            {/* Section Header */}
            <div className="px-3.5 py-2.5 bg-[#D6EAF8]/55 dark:bg-sky-950/45 border-b border-sky-200/70 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${activeVisual.iconBoxClass}`}
                >
                  <activeVisual.Icon className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-tight">
                    {activeMeta.labelAr}
                    <span
                      dir="ltr"
                      className="mr-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400"
                    >
                      ({activeMeta.labelEn})
                    </span>
                  </div>
                  {activeData?.updatedAt && !isEditing && (
                    <div className="flex items-center gap-1 text-[10px] text-slate-600 dark:text-slate-400 mt-0.5">
                      <CalendarClock className="w-3 h-3 shrink-0" />
                      <span>آخر تحديث: {formatMedicalInfoUpdatedAt(activeData.updatedAt)}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {!isEditing && (
                  <button
                    type="button"
                    onClick={handleStartEdit}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#075A9C] hover:bg-[#05467A] text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>{hasMedicalInfoSectionContent(activeData) ? 'تعديل' : 'إضافة معلومات'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleSectionButtonClick(activeSection)}
                  disabled={saving}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                  aria-label={`إغلاق قسم ${activeMeta.labelAr}`}
                  title="إغلاق القسم"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Section View / Edit Area */}
            <div className="p-3.5 sm:p-4 space-y-3">
              {isEditing ? (
                <>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      محتوى {activeMeta.labelAr} (يدعم العربية والإنجليزية، العناوين، القوائم، الجداول، والصور الطبية)
                    </label>
                    <RichTextEditor
                      value={draftContent}
                      onChange={setDraftContent}
                      placeholder={activeMeta.placeholder}
                      rows={6}
                      compact
                      toolbarMode="docked"
                      dir="auto"
                      ariaLabel={`محرر ${activeMeta.labelAr}`}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor={`med-ref-${category.id}-${activeSection}`}
                      className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      <BookOpen className="w-3.5 h-3.5 text-[#075A9C] dark:text-sky-400" />
                      <span>المراجع العلمية والمصادر (اختياري)</span>
                    </label>
                    <textarea
                      id={`med-ref-${category.id}-${activeSection}`}
                      value={draftReferences}
                      onChange={(e) => setDraftReferences(e.target.value)}
                      rows={2}
                      dir="auto"
                      placeholder="مثال: ESC Guidelines 2023 / Harrison's Principles / UpToDate / رابط أو DOI..."
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#075A9C]/40"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleCancelEdit}
                      disabled={saving}
                      className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                    >
                      إلغاء
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSave()}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#075A9C] hover:bg-[#05467A] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {saving ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Save className="w-3.5 h-3.5" />
                      )}
                      <span>{saving ? 'جاري الحفظ...' : 'حفظ القسم'}</span>
                    </button>
                  </div>
                </>
              ) : hasMedicalInfoSectionContent(activeData) ? (
                <div className="space-y-3">
                  {hasRichTextContent(activeData?.content || '') && (
                    <div
                      dir="auto"
                      className="text-sm leading-relaxed text-slate-800 dark:text-slate-200"
                    >
                      <FormattedText text={activeData?.content} />
                    </div>
                  )}
                  {activeData?.references && activeData.references.trim() && (
                    <div className="rounded-xl border border-sky-200/80 dark:border-sky-800/70 bg-sky-50/60 dark:bg-sky-950/35 px-3 py-2.5 space-y-1">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#075A9C] dark:text-sky-300">
                        <BookOpen className="w-3.5 h-3.5 shrink-0" />
                        <span>المراجع العلمية</span>
                      </div>
                      <p
                        dir="auto"
                        className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-line break-words [overflow-wrap:anywhere]"
                      >
                        {activeData.references}
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/40 px-4 py-6 text-center space-y-2.5">
                  <p className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300">
                    لا توجد معلومات محفوظة في قسم «{activeMeta.labelAr}» بعد.
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    لا يتم إدراج معلومات طبية افتراضية غير مراجَعة — أضف محتواك الموثّق مع المراجع العلمية ليُحفظ محلياً دون إنترنت.
                  </p>
                  <button
                    type="button"
                    onClick={handleStartEdit}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#075A9C] hover:bg-[#05467A] text-white text-xs font-semibold cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>إضافة معلومات {activeMeta.labelAr}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

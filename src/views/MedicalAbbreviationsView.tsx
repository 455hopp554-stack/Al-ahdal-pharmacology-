import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  FileText,
  Image as ImageIcon,
  Languages,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  MedicalAbbreviationRecord,
  MedicalAbbreviationSourceImageRecord,
} from '../types/pharmacology';
import type { HighlightSegment } from '../utils/cloneCategorySearch';
import {
  createMedicalAbbreviation,
  deleteMedicalAbbreviation,
  getAbbreviationSourceImage,
  listMedicalAbbreviations,
  subscribeMedicalAbbreviationsChange,
  updateMedicalAbbreviation,
} from '../db/medicalAbbreviationsDb';
import { searchMedicalAbbreviations } from '../utils/medicalAbbreviationMatcher';
import { useConfirmDelete } from '../components/DoubleConfirmDeleteProvider';
import { MedicalAbbreviationSmartEntryModal } from '../components/MedicalAbbreviationSmartEntryModal';
import { BlobImage } from '../components/BlobImage';

type FilterMode = 'all' | 'approved' | 'needs_review';

const HighlightedText: React.FC<{ segments: HighlightSegment[] }> = ({ segments }) => (
  <>
    {segments.map((seg, idx) =>
      seg.highlighted ? (
        <mark
          key={idx}
          className="bg-amber-300/90 dark:bg-amber-400/40 text-slate-950 dark:text-amber-50 rounded-[3px] px-0.5 font-semibold"
        >
          {seg.text}
        </mark>
      ) : (
        <React.Fragment key={idx}>{seg.text}</React.Fragment>
      )
    )}
  </>
);

export const MedicalAbbreviationsView: React.FC = () => {
  const { requestDelete } = useConfirmDelete();

  const [records, setRecords] = useState<MedicalAbbreviationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);

  // Manual Add / Edit modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<MedicalAbbreviationRecord | null>(null);
  const [abbrEn, setAbbrEn] = useState('');
  const [abbrAr, setAbbrAr] = useState('');
  const [meaningEn, setMeaningEn] = useState('');
  const [meaningAr, setMeaningAr] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formSaving, setFormSaving] = useState(false);

  // Smart Entry modal
  const [smartOpen, setSmartOpen] = useState(false);

  // Source viewer modal
  const [sourceModalRec, setSourceModalRec] = useState<MedicalAbbreviationRecord | null>(null);
  const [sourceImage, setSourceImage] = useState<MedicalAbbreviationSourceImageRecord | null>(null);
  const [sourceImageLoading, setSourceImageLoading] = useState(false);

  const reload = useCallback(async () => {
    try {
      const list = await listMedicalAbbreviations();
      setRecords(list);
    } catch {
      setFeedback({ kind: 'error', text: 'تعذر تحميل سجل الاختصارات الطبية المحلي.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
    const unsub = subscribeMedicalAbbreviationsChange(() => {
      void reload();
    });
    return unsub;
  }, [reload]);

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 5000);
    return () => clearTimeout(t);
  }, [feedback]);

  useEffect(() => {
    let active = true;
    if (!sourceModalRec?.sourceImageId) {
      setSourceImage(null);
      setSourceImageLoading(false);
      return;
    }
    setSourceImageLoading(true);
    void getAbbreviationSourceImage(sourceModalRec.sourceImageId)
      .then((img) => {
        if (active) setSourceImage(img);
      })
      .finally(() => {
        if (active) setSourceImageLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sourceModalRec]);

  const counts = useMemo(() => {
    let approved = 0;
    let needsReview = 0;
    for (const r of records) {
      if (r.reviewStatus === 'needs_review') needsReview += 1;
      else approved += 1;
    }
    return { all: records.length, approved, needsReview };
  }, [records]);

  const filteredResults = useMemo(() => {
    const byStatus = records.filter((rec) => {
      if (filterMode === 'approved') return rec.reviewStatus !== 'needs_review';
      if (filterMode === 'needs_review') return rec.reviewStatus === 'needs_review';
      return true;
    });
    return searchMedicalAbbreviations(byStatus, searchQuery);
  }, [records, filterMode, searchQuery]);

  const openAddModal = () => {
    setEditingRecord(null);
    setAbbrEn('');
    setAbbrAr('');
    setMeaningEn('');
    setMeaningAr('');
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (rec: MedicalAbbreviationRecord) => {
    setEditingRecord(rec);
    setAbbrEn(rec.abbrEn);
    setAbbrAr(rec.abbrAr || '');
    setMeaningEn(rec.meaningEn);
    setMeaningAr(rec.meaningAr);
    setFormError(null);
    setFormOpen(true);
  };

  const closeFormModal = () => {
    setFormOpen(false);
    setEditingRecord(null);
    setFormError(null);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const cleanAbbrEn = abbrEn.trim();
    const cleanAbbrAr = abbrAr.trim();
    const cleanMeaningEn = meaningEn.trim();
    const cleanMeaningAr = meaningAr.trim();

    if (!cleanAbbrEn && !cleanAbbrAr) {
      setFormError('يُرجى إدخال الاختصار بالإنجليزية.');
      return;
    }
    if (!cleanMeaningEn && !cleanMeaningAr) {
      setFormError('يُرجى إدخال المعنى الكامل بالإنجليزية أو العربية.');
      return;
    }

    setFormSaving(true);
    try {
      if (editingRecord) {
        const res = await updateMedicalAbbreviation(editingRecord.id, {
          abbrEn: cleanAbbrEn,
          abbrAr: cleanAbbrAr || undefined,
          meaningEn: cleanMeaningEn,
          meaningAr: cleanMeaningAr,
          reviewStatus: 'approved',
          reviewReason: undefined,
        });
        if (res.status === 'duplicate') {
          setFormError('هذا الاختصار بنفس هذا المعنى مسجل مسبقاً.');
          return;
        }
        setFeedback({ kind: 'success', text: 'تم تحديث الاختصار الطبي بنجاح.' });
      } else {
        const res = await createMedicalAbbreviation({
          abbrEn: cleanAbbrEn,
          abbrAr: cleanAbbrAr || undefined,
          meaningEn: cleanMeaningEn,
          meaningAr: cleanMeaningAr,
          reviewStatus: 'approved',
          sourceType: 'manual',
        });
        if (res.status === 'duplicate') {
          setFormError('هذا الاختصار بنفس هذا المعنى مسجل مسبقاً (يمكنك إضافته إن كان له معنى طبي مختلف).');
          return;
        }
        setFeedback({ kind: 'success', text: 'تمت إضافة الاختصار الطبي بنجاح.' });
      }
      closeFormModal();
    } catch {
      setFormError('تعذر حفظ الاختصار محلياً.');
    } finally {
      setFormSaving(false);
    }
  };

  const handleApproveReview = async (rec: MedicalAbbreviationRecord) => {
    await updateMedicalAbbreviation(rec.id, {
      reviewStatus: 'approved',
      reviewReason: undefined,
    });
    setFeedback({ kind: 'success', text: 'تم اعتماد الاختصار بعد المراجعة.' });
  };

  const handleDeleteRecord = async (rec: MedicalAbbreviationRecord) => {
    const label = rec.abbrEn
      ? `${rec.abbrEn}${rec.meaningEn ? ` — ${rec.meaningEn}` : ''}`
      : rec.abbrAr || 'اختصار طبي';
    await requestDelete({
      itemName: label,
      itemType: 'اختصار طبي',
      outcomeNote: 'سيُحذف هذا الاختصار الطبي فقط ولن تتأثر أي أدوية أو ترياقات أو تصنيفات.',
      recoverable: false,
      onConfirm: async () => {
        await deleteMedicalAbbreviation(rec.id);
      },
    });
  };

  return (
    <div className="space-y-5 pb-12" dir="rtl">
      {/* Header matching Antidotes */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-xs">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-teal-100 dark:bg-teal-900/40 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
            <Languages className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">
              الاختصارات الطبية
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              دليل منظم للاختصارات الطبية ومعانيها بالإنجليزية والعربية مع البحث الفوري والعمل دون إنترنت.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold shadow-xs transition"
          >
            <Plus className="w-4 h-4" />
            إضافة اختصار
          </button>
          <button
            type="button"
            onClick={() => setSmartOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-900/30 dark:hover:bg-sky-900/50 text-sky-800 dark:text-sky-200 border border-sky-200 dark:border-sky-800 text-sm font-semibold transition"
          >
            <Sparkles className="w-4 h-4" />
            الإدخال الذكي
          </button>
        </div>
      </div>

      {/* Transient feedback banner */}
      {feedback && (
        <div
          className={`rounded-xl px-4 py-3 text-sm flex items-center justify-between gap-3 border ${
            feedback.kind === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : feedback.kind === 'error'
                ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                : 'bg-sky-50 dark:bg-sky-950/30 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded-lg opacity-70 hover:opacity-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-xl">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث بالاختصار أو المعنى بالعربية أو الإنجليزية..."
            className="w-full pr-10 pl-9 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: 'الكل', count: counts.all },
              { id: 'approved', label: 'معتمدة', count: counts.approved },
              { id: 'needs_review', label: 'تحتاج إلى مراجعة', count: counts.needsReview },
            ] as const
          ).map((tab) => {
            const active = filterMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition border ${
                  active
                    ? tab.id === 'needs_review'
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'bg-teal-600 text-white border-teal-600'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {tab.label} ({tab.count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Main List — strictly TWO side-by-side rectangles: الاختصار | المعنى */}
      {loading ? (
        <div className="py-16 text-center text-sm text-slate-500 dark:text-slate-400">
          جارٍ تحميل الاختصارات الطبية...
        </div>
      ) : filteredResults.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/60 py-14 px-6 text-center space-y-3">
          <Languages className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-600" />
          <p className="text-base font-semibold text-slate-700 dark:text-slate-200">
            {records.length === 0
              ? 'لا توجد اختصارات طبية مسجلة بعد'
              : 'لا توجد نتائج تطابق البحث أو التصفية الحالية'}
          </p>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {records.length === 0
              ? 'أضف اختصاراً يدوياً أو استخدم الإدخال الذكي لاستخراج عشرات الاختصارات من صورة أو ملف PDF / Word / TXT أو نص.'
              : 'جرّب تغيير عبارة البحث أو اختيار «الكل».'}
          </p>
          {records.length === 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold transition"
              >
                <Plus className="w-4 h-4" />
                إضافة اختصار
              </button>
              <button
                type="button"
                onClick={() => setSmartOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-900/30 text-sky-800 dark:text-sky-200 border border-sky-200 dark:border-sky-800 text-sm font-semibold transition"
              >
                <Sparkles className="w-4 h-4" />
                الإدخال الذكي
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3.5">
          {filteredResults.map(({ record: rec, abbrEnSegments, abbrArSegments, meaningEnSegments, meaningArSegments }) => {
            const needsReview = rec.reviewStatus === 'needs_review';
            const hasSource = Boolean(rec.sourceImageId || rec.sourceText);

            return (
              <div
                key={rec.id}
                className={`rounded-2xl border bg-white dark:bg-slate-900 p-3 sm:p-4 shadow-xs transition ${
                  needsReview
                    ? 'border-amber-300 dark:border-amber-700/80'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                {/* The TWO side-by-side rectangles (mobile & desktop): الاختصار | المعنى */}
                <div className="grid grid-cols-2 gap-2.5 sm:gap-4 items-stretch">
                  {/* First Rectangle: الاختصار */}
                  <div className="rounded-xl border border-sky-200/80 dark:border-sky-800/60 bg-sky-50/55 dark:bg-sky-950/25 p-3 sm:p-4 flex flex-col justify-center min-w-0">
                    <div className="text-[11px] sm:text-xs font-bold text-sky-700 dark:text-sky-300 mb-1.5">
                      الاختصار
                    </div>
                    <div
                      dir="ltr"
                      className="text-lg sm:text-2xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight leading-snug text-right whitespace-normal break-normal"
                    >
                      <HighlightedText segments={abbrEnSegments} />
                    </div>
                    {rec.abbrAr && (
                      <div
                        dir="rtl"
                        className="text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 mt-1 leading-snug whitespace-normal break-normal"
                      >
                        <HighlightedText segments={abbrArSegments} />
                      </div>
                    )}
                  </div>

                  {/* Second Rectangle: المعنى */}
                  <div
                    className={`rounded-xl border p-3 sm:p-4 flex flex-col justify-center min-w-0 ${
                      needsReview
                        ? 'border-amber-200 dark:border-amber-800/60 bg-amber-50/55 dark:bg-amber-950/20'
                        : 'border-teal-200/80 dark:border-teal-800/60 bg-teal-50/55 dark:bg-teal-950/25'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span
                        className={`text-[11px] sm:text-xs font-bold ${
                          needsReview
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-teal-700 dark:text-teal-300'
                        }`}
                      >
                        المعنى
                      </span>
                      {needsReview && (
                        <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-semibold text-amber-800 dark:text-amber-200 shrink-0">
                          <AlertTriangle className="w-3 h-3" />
                          يحتاج مراجعة
                        </span>
                      )}
                    </div>
                    {rec.meaningEn && (
                      <div
                        dir="ltr"
                        className="text-sm sm:text-lg font-bold text-slate-900 dark:text-slate-100 leading-snug text-right whitespace-normal break-words"
                      >
                        <HighlightedText segments={meaningEnSegments} />
                      </div>
                    )}
                    {rec.meaningAr && (
                      <div
                        dir="rtl"
                        className="text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 mt-1 leading-snug whitespace-normal break-words"
                      >
                        <HighlightedText segments={meaningArSegments} />
                      </div>
                    )}
                    {rec.reviewReason && needsReview && (
                      <div className="text-[11px] text-amber-800 dark:text-amber-300 mt-1.5 leading-relaxed">
                        {rec.reviewReason}
                      </div>
                    )}
                  </div>
                </div>

                {/* Quiet inline action strip */}
                <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <div className="flex items-center gap-3 min-w-0">
                    {hasSource && (
                      <button
                        type="button"
                        onClick={() => setSourceModalRec(rec)}
                        className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-300 hover:underline font-medium"
                      >
                        {rec.sourceImageId ? (
                          <ImageIcon className="w-3.5 h-3.5" />
                        ) : (
                          <FileText className="w-3.5 h-3.5" />
                        )}
                        عرض المصدر الأصلي
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 mr-auto">
                    {needsReview && (
                      <button
                        type="button"
                        onClick={() => void handleApproveReview(rec)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-900/30 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 font-semibold transition"
                      >
                        <Check className="w-3.5 h-3.5" />
                        اعتماد
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditModal(rec)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      تعديل
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteRecord(rec)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      حذف
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Manual Add / Edit Modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleSaveForm(e)}
            className="w-full max-w-xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                {editingRecord ? 'تعديل الاختصار الطبي' : 'إضافة اختصار طبي جديد'}
              </h2>
              <button
                type="button"
                onClick={closeFormModal}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {formError && (
                <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs sm:text-sm text-rose-800 dark:text-rose-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <label className="text-sm font-bold text-sky-700 dark:text-sky-300 block">
                    الاختصار بالإنجليزية
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    autoFocus
                    value={abbrEn}
                    onChange={(e) => setAbbrEn(e.target.value)}
                    placeholder="BP"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-base font-bold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-semibold text-slate-600 dark:text-slate-300 block">
                    الاختصار بالعربية (اختياري)
                  </label>
                  <input
                    type="text"
                    dir="rtl"
                    value={abbrAr}
                    onChange={(e) => setAbbrAr(e.target.value)}
                    placeholder="ضغط الدم"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-bold text-teal-700 dark:text-teal-300 block">
                  المعنى الكامل بالإنجليزية
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={meaningEn}
                  onChange={(e) => setMeaningEn(e.target.value)}
                  placeholder="Blood Pressure"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-bold text-teal-700 dark:text-teal-300 block">
                  المعنى بالعربية
                </label>
                <input
                  type="text"
                  dir="rtl"
                  value={meaningAr}
                  onChange={(e) => setMeaningAr(e.target.value)}
                  placeholder="ضغط الدم الشرياني"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm sm:text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900">
              <button
                type="button"
                onClick={closeFormModal}
                disabled={formSaving}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 transition"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={formSaving}
                className="px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold shadow-xs transition disabled:opacity-50"
              >
                {formSaving ? 'جارٍ الحفظ...' : editingRecord ? 'حفظ التعديلات' : 'حفظ الاختصار'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* AI Smart Entry Modal */}
      {smartOpen && (
        <MedicalAbbreviationSmartEntryModal
          existingRecords={records}
          onClose={() => setSmartOpen(false)}
          onSaved={({ savedCount, skippedDuplicates }) => {
            setSmartOpen(false);
            setFeedback({
              kind: 'success',
              text:
                skippedDuplicates > 0
                  ? `تم حفظ ${savedCount} اختصار طبي بنجاح (وتم تخطي ${skippedDuplicates} سجل مكرر بنفس المعنى).`
                  : `تم حفظ ${savedCount} اختصار طبي بنجاح.`,
            });
          }}
        />
      )}

      {/* Offline Source Viewer Modal */}
      {sourceModalRec && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  المصدر الأصلي للاختصار
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {sourceModalRec.abbrEn}
                  {sourceModalRec.meaningEn ? ` — ${sourceModalRec.meaningEn}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSourceModalRec(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {sourceImageLoading ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  جارٍ تحميل الصورة المحفوظة...
                </div>
              ) : sourceImage ? (
                <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">
                  <BlobImage
                    blob={sourceImage.blob}
                    alt={sourceImage.fileName}
                    className="w-full max-h-[55vh] object-contain"
                  />
                </div>
              ) : null}

              {sourceModalRec.sourceText && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    النص الأصلي المحفوظ
                  </div>
                  <pre className="whitespace-pre-wrap rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3.5 text-xs sm:text-sm text-slate-800 dark:text-slate-200 font-sans leading-relaxed">
                    {sourceModalRec.sourceText}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

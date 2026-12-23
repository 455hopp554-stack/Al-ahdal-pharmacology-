import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Link2,
  Pencil,
  Plus,
  Search,
  ShieldPlus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AntidoteRecord,
  AntidoteSourceImageRecord,
  Category,
  DrugFull,
} from '../types/pharmacology';
import {
  createAntidoteRecord,
  deleteAntidoteRecord,
  getAntidoteSourceImage,
  listAntidotes,
  subscribeAntidotesChange,
  updateAntidoteRecord,
} from '../db/antidotesDb';
import {
  normalizeAntidoteText,
  resolveAntidoteDrugDisplay,
} from '../utils/antidoteMatcher';
import { buildCategoryPathLabel } from '../utils/multiCategoryDrug';
import { useConfirmDelete } from '../components/DoubleConfirmDeleteProvider';
import { AntidoteDrugSearchInput } from '../components/AntidoteDrugSearchInput';
import { AntidoteSmartEntryModal } from '../components/AntidoteSmartEntryModal';
import { BlobImage } from '../components/BlobImage';

type AntidoteFilterMode = 'all' | 'linked' | 'pending' | 'needs_review';

interface AntidotesViewProps {
  drugs: DrugFull[];
  categories: Category[];
  onOpenDrug: (drugId: string) => void;
}

export const AntidotesView: React.FC<AntidotesViewProps> = ({
  drugs,
  categories,
  onOpenDrug,
}) => {
  const { requestDelete } = useConfirmDelete();

  const [records, setRecords] = useState<AntidoteRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<AntidoteFilterMode>('all');
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'info' | 'error'; text: string } | null>(null);

  // Manual Add / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<AntidoteRecord | null>(null);
  const [formDrugId, setFormDrugId] = useState<string | null>(null);
  const [formDrugName, setFormDrugName] = useState('');
  const [formAntidoteName, setFormAntidoteName] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formSaving, setFormSaving] = useState(false);

  // AI Smart Entry modal state
  const [smartOpen, setSmartOpen] = useState(false);

  // Source viewer modal state
  const [sourceModalRec, setSourceModalRec] = useState<AntidoteRecord | null>(null);
  const [sourceImage, setSourceImage] = useState<AntidoteSourceImageRecord | null>(null);
  const [sourceImageLoading, setSourceImageLoading] = useState(false);

  const drugById = useMemo(() => new Map(drugs.map((d) => [d.id, d])), [drugs]);

  const reloadRecords = useCallback(async () => {
    try {
      const list = await listAntidotes();
      setRecords(list);
    } catch {
      setFeedback({ kind: 'error', text: 'تعذر تحميل سجل الترياقات المحلي.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reloadRecords();
    const unsub = subscribeAntidotesChange(() => {
      void reloadRecords();
    });
    return unsub;
  }, [reloadRecords]);

  // Clear temporary feedback gently after 5 seconds
  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 5000);
    return () => clearTimeout(t);
  }, [feedback]);

  // Load offline source image only when the user opens the source viewer
  useEffect(() => {
    let active = true;
    if (!sourceModalRec?.sourceImageId) {
      setSourceImage(null);
      setSourceImageLoading(false);
      return;
    }
    setSourceImageLoading(true);
    void getAntidoteSourceImage(sourceModalRec.sourceImageId)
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
    let linked = 0;
    let pending = 0;
    let needsReview = 0;
    for (const r of records) {
      const hasLiveDrug = Boolean(r.drugId && drugById.has(r.drugId));
      if (hasLiveDrug) linked += 1;
      else pending += 1;
      if (r.reviewStatus === 'needs_review') needsReview += 1;
    }
    return { all: records.length, linked, pending, needsReview };
  }, [records, drugById]);

  const ambiguousRecords = useMemo(
    () =>
      records.filter(
        (r) => !r.drugId && r.linkStatus === 'ambiguous' && (r.candidateDrugIds?.length || 0) >= 2
      ),
    [records]
  );

  const filteredRecords = useMemo(() => {
    const normQ = normalizeAntidoteText(searchQuery);
    return records.filter((rec) => {
      const hasLiveDrug = Boolean(rec.drugId && drugById.has(rec.drugId));
      if (filterMode === 'linked' && !hasLiveDrug) return false;
      if (filterMode === 'pending' && hasLiveDrug) return false;
      if (filterMode === 'needs_review' && rec.reviewStatus !== 'needs_review') return false;

      if (!normQ) return true;
      const display = resolveAntidoteDrugDisplay(rec, drugById);
      const haystack = normalizeAntidoteText(
        [
          rec.drugName,
          rec.drugGenericName || '',
          display.primaryName,
          display.secondaryName,
          rec.antidoteName,
        ].join(' ')
      );
      return haystack.includes(normQ);
    });
  }, [records, drugById, filterMode, searchQuery]);

  const openAddModal = (prefillDrug?: { drugId: string | null; drugName: string }) => {
    setEditingRecord(null);
    setFormDrugId(prefillDrug?.drugId || null);
    setFormDrugName(prefillDrug?.drugName || '');
    setFormAntidoteName('');
    setFormNotes('');
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (rec: AntidoteRecord) => {
    setEditingRecord(rec);
    setFormDrugId(rec.drugId);
    setFormDrugName(rec.drugName);
    setFormAntidoteName(rec.antidoteName);
    setFormNotes(rec.notes || '');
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
    const cleanDrug = formDrugName.trim();
    const cleanAntidote = formAntidoteName.trim();
    if (!cleanDrug) {
      setFormError('يرجى كتابة اسم الدواء أو اختياره من القائمة.');
      return;
    }
    if (!cleanAntidote) {
      setFormError('يرجى كتابة اسم الترياق.');
      return;
    }

    const linkedDrug = formDrugId ? drugById.get(formDrugId) || null : null;
    setFormSaving(true);
    try {
      if (editingRecord) {
        const res = await updateAntidoteRecord(editingRecord.id, {
          drugId: linkedDrug ? linkedDrug.id : null,
          drugName: cleanDrug,
          drugGenericName: linkedDrug?.genericName || undefined,
          antidoteName: cleanAntidote,
          linkStatus: linkedDrug ? 'linked' : 'pending',
          candidateDrugIds: linkedDrug ? undefined : editingRecord.candidateDrugIds,
          reviewStatus: 'approved',
          reviewReason: undefined,
          isSupportiveOnly: false,
          notes: formNotes.trim() || undefined,
        });
        if (res.status === 'duplicate') {
          setFormError('هذا الارتباط بين نفس الدواء ونفس الترياق مسجل مسبقاً.');
          return;
        }
        setFeedback({ kind: 'success', text: 'تم تحديث سجل الترياق بنجاح.' });
      } else {
        const res = await createAntidoteRecord({
          drugId: linkedDrug ? linkedDrug.id : null,
          drugName: cleanDrug,
          drugGenericName: linkedDrug?.genericName || undefined,
          antidoteName: cleanAntidote,
          linkStatus: linkedDrug ? 'linked' : 'pending',
          reviewStatus: 'approved',
          sourceType: 'manual',
          notes: formNotes.trim() || undefined,
        });
        if (res.status === 'duplicate') {
          setFormError('هذا الترياق مرتبط بنفس الدواء مسبقاً — تم منع التكرار.');
          return;
        }
        setFeedback({
          kind: 'success',
          text: linkedDrug
            ? 'تم حفظ الترياق وربطه بملف الدواء الأصلي.'
            : 'تم حفظ الترياق بحالة «الربط معلق» وسيُربط تلقائياً عند إضافة الدواء لاحقاً.',
        });
      }
      closeFormModal();
    } catch {
      setFormError('تعذر حفظ السجل محلياً.');
    } finally {
      setFormSaving(false);
    }
  };

  const handleResolveAmbiguous = async (rec: AntidoteRecord, chosenDrug: DrugFull) => {
    const res = await updateAntidoteRecord(rec.id, {
      drugId: chosenDrug.id,
      drugGenericName: chosenDrug.genericName || undefined,
      linkStatus: 'linked',
      candidateDrugIds: undefined,
    });
    if (res.status === 'duplicate') {
      setFeedback({
        kind: 'info',
        text: 'هذا الترياق مرتبط بالفعل بهذا الدواء في سجل آخر.',
      });
      return;
    }
    setFeedback({
      kind: 'success',
      text: `تم ربط الترياق بملف «${chosenDrug.brandName || chosenDrug.genericName}».`,
    });
  };

  const handleApproveReview = async (rec: AntidoteRecord) => {
    if (!rec.antidoteName.trim()) {
      openEditModal(rec);
      return;
    }
    await updateAntidoteRecord(rec.id, {
      reviewStatus: 'approved',
      reviewReason: undefined,
    });
    setFeedback({ kind: 'success', text: 'تم اعتماد السجل بعد المراجعة.' });
  };

  const handleDeleteRecord = async (rec: AntidoteRecord) => {
    const label = `${rec.drugName}${rec.antidoteName ? ` ← ${rec.antidoteName}` : ''}`;
    await requestDelete({
      itemName: label,
      itemType: 'سجل ترياق',
      outcomeNote: 'سيُحذف سجل الترياق فقط ولن يتأثر ملف الدواء الأصلي أو بياناته.',
      recoverable: false,
      onConfirm: async () => {
        await deleteAntidoteRecord(rec.id);
      },
    });
  };

  const formSelectedDrug = formDrugId ? drugById.get(formDrugId) || null : null;

  return (
    <div className="space-y-5 pb-12" dir="rtl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-xs">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-teal-100 dark:bg-teal-900/40 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
            <ShieldPlus className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">
              الترياقات
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              دليل سريع يربط كل دواء بترياقه النوعي مباشرة بملف الدواء الأصلي دون نسخ بياناته.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => openAddModal()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold shadow-xs transition"
          >
            <Plus className="w-4 h-4" />
            إضافة ترياق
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

      {/* Ambiguous multi-match picker */}
      {ambiguousRecords.length > 0 && (
        <div className="rounded-2xl border border-amber-300 dark:border-amber-700/80 bg-amber-50/70 dark:bg-amber-950/20 p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            سجلات معلقة وُجد لها أكثر من دواء مطابق — اختر الدواء الصحيح لإتمام الربط:
          </div>
          <div className="space-y-2.5">
            {ambiguousRecords.map((rec) => {
              const candidates = (rec.candidateDrugIds || [])
                .map((id) => drugById.get(id))
                .filter((d): d is DrugFull => Boolean(d));
              if (candidates.length === 0) return null;
              return (
                <div
                  key={rec.id}
                  className="rounded-xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/60 p-3 flex flex-col gap-2"
                >
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {rec.drugName}
                    {rec.antidoteName ? (
                      <span className="text-teal-700 dark:text-teal-300 font-medium">
                        {' '}
                        ← {rec.antidoteName}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {candidates.map((cand) => (
                      <button
                        key={cand.id}
                        type="button"
                        onClick={() => void handleResolveAmbiguous(rec, cand)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50/80 dark:bg-amber-900/30 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-slate-900 dark:text-slate-100 transition"
                      >
                        <Link2 className="w-3.5 h-3.5 text-amber-700 dark:text-amber-300" />
                        <span>
                          {cand.brandName || cand.genericName}
                          {cand.strength ? ` (${cand.strength})` : ''}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          • {buildCategoryPathLabel(cand.categoryId, categories)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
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
            placeholder="ابحث باسم الدواء أو الترياق..."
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
              { id: 'linked', label: 'مرتبطة بملف دواء', count: counts.linked },
              { id: 'pending', label: 'الربط معلق', count: counts.pending },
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

      {/* Main List — strictly TWO side-by-side rectangles per record: الدواء | الترياق */}
      {loading ? (
        <div className="py-16 text-center text-sm text-slate-500 dark:text-slate-400">
          جاري تحميل سجل الترياقات...
        </div>
      ) : filteredRecords.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/60 py-14 px-6 text-center space-y-3">
          <ShieldPlus className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-600" />
          <p className="text-base font-semibold text-slate-700 dark:text-slate-200">
            {records.length === 0
              ? 'لا توجد ترياقات مسجلة بعد'
              : 'لا توجد سجلات تطابق البحث أو التصفية الحالية'}
          </p>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {records.length === 0
              ? 'أضف ترياقاً يدوياً وربطه بملف الدواء الأصلي، أو استخدم الإدخال الذكي لاستخراج عدة ترياقات من صورة أو نص.'
              : 'جرّب تغيير عبارة البحث أو اختيار «الكل».'}
          </p>
          {records.length === 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => openAddModal()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold transition"
              >
                <Plus className="w-4 h-4" />
                إضافة ترياق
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
          {filteredRecords.map((rec) => {
            const display = resolveAntidoteDrugDisplay(rec, drugById);
            const hasLinkedDrug = Boolean(display.linkedDrug);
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
                {/* The TWO side-by-side rectangles only: الدواء | الترياق */}
                <div className="grid grid-cols-2 gap-2.5 sm:gap-4 items-stretch">
                  {/* First Rectangle: الدواء */}
                  <div className="rounded-xl border border-sky-200/80 dark:border-sky-800/60 bg-sky-50/55 dark:bg-sky-950/25 p-3 sm:p-4 flex flex-col justify-between min-w-0">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-[11px] sm:text-xs font-bold text-sky-700 dark:text-sky-300">
                        الدواء
                      </span>
                      {hasLinkedDrug ? (
                        <CheckCircle2
                          className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0"
                          aria-label="مرتبط بملف الدواء الأصلي"
                        />
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-semibold text-amber-700 dark:text-amber-300 shrink-0">
                          <Clock className="w-3 h-3" />
                          {rec.linkStatus === 'ambiguous' ? 'أكثر من مطابق' : 'الربط معلق'}
                        </span>
                      )}
                    </div>

                    {hasLinkedDrug ? (
                      <button
                        type="button"
                        onClick={() => onOpenDrug(display.linkedDrug!.id)}
                        className="text-right group flex items-start justify-between gap-1.5 w-full min-w-0"
                        title="فتح ملف الدواء الأصلي في Pharmacology"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 group-hover:text-sky-700 dark:group-hover:text-sky-300 transition leading-snug break-words">
                            {display.primaryName}
                          </div>
                          {display.secondaryName && (
                            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug break-words">
                              {display.secondaryName}
                            </div>
                          )}
                        </div>
                        <ExternalLink className="w-3.5 h-3.5 text-sky-600/70 dark:text-sky-400/70 shrink-0 mt-1 opacity-80 group-hover:opacity-100" />
                      </button>
                    ) : (
                      <div className="min-w-0">
                        <div className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 leading-snug break-words">
                          {display.primaryName}
                        </div>
                        {display.secondaryName && (
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug break-words">
                            {display.secondaryName}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Second Rectangle: الترياق */}
                  <div
                    className={`rounded-xl border p-3 sm:p-4 flex flex-col justify-between min-w-0 ${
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
                        الترياق
                      </span>
                      {needsReview && (
                        <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-semibold text-amber-800 dark:text-amber-200 shrink-0">
                          <AlertTriangle className="w-3 h-3" />
                          تحتاج إلى مراجعة
                        </span>
                      )}
                    </div>

                    <div className="min-w-0">
                      <div className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 leading-snug break-words">
                        {rec.antidoteName || 'غير محدد — يحتاج مراجعة'}
                      </div>
                      {rec.reviewReason && needsReview && (
                        <div className="text-[11px] text-amber-800 dark:text-amber-300 mt-1 leading-relaxed break-words">
                          {rec.reviewReason}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Quiet inline action strip */}
                <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <div className="flex flex-wrap items-center gap-3 min-w-0">
                    {rec.notes && (
                      <span className="truncate max-w-xs" title={rec.notes}>
                        ملاحظة: {rec.notes}
                      </span>
                    )}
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
                    <button
                      type="button"
                      onClick={() =>
                        openAddModal({
                          drugId: hasLinkedDrug ? display.linkedDrug!.id : null,
                          drugName: display.primaryName,
                        })
                      }
                      className="inline-flex items-center gap-1 hover:text-teal-700 dark:hover:text-teal-300 transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      ترياق إضافي
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 mr-auto">
                    {needsReview && (
                      <button
                        type="button"
                        onClick={() => void handleApproveReview(rec)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-900/30 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 font-semibold transition"
                        title="اعتماد السجل بعد المراجعة"
                      >
                        <Check className="w-3.5 h-3.5" />
                        اعتماد
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditModal(rec)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition"
                      title="تعديل"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      تعديل
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteRecord(rec)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 transition"
                      title="حذف سجل الترياق فقط"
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
                {editingRecord ? 'تعديل سجل الترياق' : 'إضافة ترياق جديد'}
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

              <div className="space-y-1.5">
                <label className="text-sm font-bold text-sky-700 dark:text-sky-300 block">
                  الدواء
                </label>
                <AntidoteDrugSearchInput
                  autoFocus
                  value={formDrugName}
                  selectedDrug={formSelectedDrug}
                  drugs={drugs}
                  categories={categories}
                  onTextChange={setFormDrugName}
                  onSelectDrug={(drug) => {
                    setFormDrugId(drug.id);
                    setFormDrugName(drug.brandName || drug.genericName);
                  }}
                  onClearLinkedDrug={() => setFormDrugId(null)}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-bold text-teal-700 dark:text-teal-300 block">
                  الترياق
                </label>
                <input
                  type="text"
                  value={formAntidoteName}
                  onChange={(e) => setFormAntidoteName(e.target.value)}
                  placeholder="مثال: N-Acetylcysteine أو Naloxone"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm sm:text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block">
                  ملاحظة اختيارية
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="ملاحظة مختصرة إن وجدت..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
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
                {formSaving ? 'جاري الحفظ...' : editingRecord ? 'حفظ التعديلات' : 'حفظ الترياق'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* AI Smart Entry Modal */}
      {smartOpen && (
        <AntidoteSmartEntryModal
          drugs={drugs}
          categories={categories}
          onClose={() => setSmartOpen(false)}
          onSaved={({ savedCount, skippedDuplicates }) => {
            setSmartOpen(false);
            setFeedback({
              kind: 'success',
              text:
                skippedDuplicates > 0
                  ? `تم حفظ ${savedCount} سجل بنجاح (وتم تخطي ${skippedDuplicates} سجل مكرر).`
                  : `تم حفظ ${savedCount} سجل ترياق بنجاح.`,
            });
          }}
        />
      )}

      {/* Source Viewer Modal (works offline using retained Blob / text) */}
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
                  المصدر الأصلي للسجل
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {sourceModalRec.drugName}
                  {sourceModalRec.antidoteName ? ` ← ${sourceModalRec.antidoteName}` : ''}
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
                <div className="py-10 text-center text-sm text-slate-500">جاري تحميل الصورة المحفوظة...</div>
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

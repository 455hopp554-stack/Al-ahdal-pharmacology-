import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  FileText,
  Image as ImageIcon,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AntidoteAiExtractedItem,
  AntidoteLinkStatus,
  AntidoteSourceType,
  Category,
  DrugFull,
} from '../types/pharmacology';
import {
  findMatchingDrugsByName,
} from '../utils/antidoteMatcher';
import {
  prepareAntidoteImageFile,
  requestAntidoteAiExtraction,
  type PreparedAntidoteImage,
} from '../utils/antidotesAiClient';
import {
  createAntidotesBatch,
  saveAntidoteSourceImage,
  type CreateAntidoteInput,
} from '../db/antidotesDb';
import { AntidoteDrugSearchInput } from './AntidoteDrugSearchInput';

interface PreviewRow {
  localId: string;
  include: boolean;
  drugName: string;
  antidoteName: string;
  drugId: string | null;
  candidateDrugIds: string[];
  linkStatus: AntidoteLinkStatus;
  confidence: AntidoteAiExtractedItem['confidence'];
  isSupportiveOnly: boolean;
  needsReview: boolean;
  reviewReason: string;
  sourceExcerpt: string;
}

interface AntidoteSmartEntryModalProps {
  drugs: DrugFull[];
  categories: Category[];
  onClose: () => void;
  onSaved: (summary: { savedCount: number; skippedDuplicates: number }) => void;
}

export const AntidoteSmartEntryModal: React.FC<AntidoteSmartEntryModalProps> = ({
  drugs,
  categories,
  onClose,
  onSaved,
}) => {
  const [step, setStep] = useState<'input' | 'preview'>('input');
  const [rawText, setRawText] = useState('');
  const [images, setImages] = useState<PreparedAntidoteImage[]>([]);
  const [imagePreviewUrls, setImagePreviewUrls] = useState<string[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [summaryAr, setSummaryAr] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);

  const uploadRef = useRef<HTMLInputElement | null>(null);
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const analyzingRef = useRef(false);

  const drugById = useMemo(() => new Map(drugs.map((d) => [d.id, d])), [drugs]);

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);
    const remaining = Math.max(0, 4 - images.length);
    const files = Array.from(fileList).slice(0, remaining);
    if (files.length === 0) {
      setErrorMsg('يمكن إرفاق حتى 4 صور في كل عملية استخراج.');
      return;
    }

    try {
      const preparedList: PreparedAntidoteImage[] = [];
      const urls: string[] = [];
      for (const file of files) {
        if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp|heic)$/i.test(file.name)) {
          continue;
        }
        const prepared = await prepareAntidoteImageFile(file);
        preparedList.push(prepared);
        urls.push(URL.createObjectURL(prepared.blob));
      }
      if (preparedList.length === 0) {
        setErrorMsg('يرجى اختيار ملفات صور صالحة.');
        return;
      }
      setImages((prev) => [...prev, ...preparedList]);
      setImagePreviewUrls((prev) => [...prev, ...urls]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تجهيز الصورة.');
    }
  };

  const removeImage = (idx: number) => {
    const targetUrl = imagePreviewUrls[idx];
    if (targetUrl) URL.revokeObjectURL(targetUrl);
    setImages((prev) => prev.filter((_, i) => i !== idx));
    setImagePreviewUrls((prev) => prev.filter((_, i) => i !== idx));
  };

  const buildPreviewRowFromItem = (item: AntidoteAiExtractedItem): PreviewRow => {
    const matches = item.drugName ? findMatchingDrugsByName(drugs, item.drugName) : [];
    const single = matches.length === 1 ? matches[0] : null;
    const isAmbiguous = matches.length >= 2;
    return {
      localId: crypto.randomUUID(),
      include: true,
      drugName: item.drugName,
      antidoteName: item.antidoteName,
      drugId: single ? single.id : null,
      candidateDrugIds: isAmbiguous ? matches.map((m) => m.id) : [],
      linkStatus: single ? 'linked' : isAmbiguous ? 'ambiguous' : 'pending',
      confidence: item.confidence,
      isSupportiveOnly: item.isSupportiveOnly,
      needsReview: item.needsReview || isAmbiguous,
      reviewReason: [
        item.reviewReason,
        isAmbiguous ? 'وُجد أكثر من دواء مطابق — اختر الدواء الصحيح يدوياً.' : '',
      ]
        .filter(Boolean)
        .join(' • '),
      sourceExcerpt: item.sourceExcerpt,
    };
  };

  const handleAnalyze = async () => {
    // Synchronous mutex prevents duplicate requests from rapid double-clicks
    if (analyzingRef.current || analyzing) return;
    setErrorMsg(null);
    if (!rawText.trim() && images.length === 0) {
      setErrorMsg('أدخل نصاً أو أرفق/صوّر صورة تحتوي على الأدوية والترياقات.');
      return;
    }

    analyzingRef.current = true;
    setAnalyzing(true);
    try {
      const response = await requestAntidoteAiExtraction({
        rawText,
        images,
        fileName: images[0]?.fileName || 'نص ملصوق',
      });
      const rows = response.items.map(buildPreviewRowFromItem);
      setPreviewRows(rows);
      setSummaryAr(response.sourceSummaryAr);
      setWarnings(response.warnings || []);
      setStep('preview');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'فشل التحليل الذكي.');
    } finally {
      analyzingRef.current = false;
      setAnalyzing(false);
    }
  };

  const updateRow = (localId: string, updater: (prev: PreviewRow) => PreviewRow) => {
    setPreviewRows((prev) => prev.map((r) => (r.localId === localId ? updater(r) : r)));
  };

  const handleAddEmptyRow = () => {
    setPreviewRows((prev) => [
      ...prev,
      {
        localId: crypto.randomUUID(),
        include: true,
        drugName: '',
        antidoteName: '',
        drugId: null,
        candidateDrugIds: [],
        linkStatus: 'pending',
        confidence: 'high',
        isSupportiveOnly: false,
        needsReview: false,
        reviewReason: '',
        sourceExcerpt: '',
      },
    ]);
  };

  const handleSaveSelected = async () => {
    setErrorMsg(null);
    const chosen = previewRows.filter((r) => r.include && r.drugName.trim());
    if (chosen.length === 0) {
      setErrorMsg('اختر سجلاً واحداً على الأقل يحتوي على اسم دواء للحفظ.');
      return;
    }

    setSaving(true);
    try {
      const hasImages = images.length > 0;
      const hasText = rawText.trim().length > 0;
      const sourceType: AntidoteSourceType =
        hasImages && hasText ? 'ai_mixed' : hasImages ? 'ai_image' : 'ai_text';

      let primaryImageId: string | undefined;
      let primaryImageName: string | undefined;
      if (images[0]) {
        const storedImg = await saveAntidoteSourceImage(
          images[0].blob,
          images[0].fileName,
          images[0].mimeType
        );
        primaryImageId = storedImg.id;
        primaryImageName = storedImg.fileName;
      }

      const inputs: CreateAntidoteInput[] = chosen.map((row) => {
        const linkedDrug = row.drugId ? drugById.get(row.drugId) || null : null;
        const missingAntidote = !row.antidoteName.trim();
        const mustReview = row.needsReview || row.isSupportiveOnly || missingAntidote;
        return {
          drugId: linkedDrug ? linkedDrug.id : null,
          drugName: row.drugName.trim(),
          drugGenericName: linkedDrug?.genericName || undefined,
          antidoteName: row.antidoteName.trim(),
          linkStatus: linkedDrug
            ? 'linked'
            : row.candidateDrugIds.length >= 2
              ? 'ambiguous'
              : 'pending',
          candidateDrugIds:
            !linkedDrug && row.candidateDrugIds.length >= 2 ? row.candidateDrugIds : undefined,
          reviewStatus: mustReview ? 'needs_review' : 'approved',
          reviewReason: mustReview
            ? row.reviewReason ||
              (missingAntidote ? 'الترياق غير محدد في المصدر ويحتاج مراجعة يدوية.' : 'بانتظار المراجعة.')
            : undefined,
          isSupportiveOnly: row.isSupportiveOnly,
          sourceType,
          sourceText: rawText.trim() || row.sourceExcerpt || undefined,
          sourceImageId: primaryImageId,
          sourceImageName: primaryImageName,
        };
      });

      const res = await createAntidotesBatch(inputs);
      imagePreviewUrls.forEach((u) => URL.revokeObjectURL(u));
      onSaved({ savedCount: res.saved.length, skippedDuplicates: res.skippedDuplicates });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ السجلات المستخرجة.');
    } finally {
      setSaving(false);
    }
  };

  const handleSafeClose = () => {
    imagePreviewUrls.forEach((u) => URL.revokeObjectURL(u));
    onClose();
  };

  const includedCount = previewRows.filter((r) => r.include && r.drugName.trim()).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                الإدخال الذكي للترياقات
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {step === 'input'
                  ? 'ارفع صورة أو صوّر بالكاميرا أو الصق نصاً لاستخراج أزواج (الدواء | الترياق) مع المعاينة قبل الحفظ.'
                  : 'راجع كل زوج وعدّل الأسماء أو الربط الدوائي قبل الحفظ النهائي.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSafeClose}
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {analyzing && (
            <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/35 px-4 py-3 text-sm text-sky-900 dark:text-sky-200 flex items-center gap-3">
              <Loader2 className="w-4 h-4 animate-spin shrink-0 text-sky-600 dark:text-sky-400" />
              <div>
                <div className="font-semibold">جارٍ التحليل واستخراج أزواج الأدوية والترياقات للمعاينة...</div>
                <div className="text-xs text-sky-700/80 dark:text-sky-300/80 mt-0.5">
                  لا تُغلق النافذة — لن يُحفظ أي سجل قبل مراجعتك اليدوية.
                </div>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-800 dark:text-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{errorMsg}</span>
              </div>
              {step === 'input' && (rawText.trim() || images.length > 0) && (
                <button
                  type="button"
                  onClick={() => void handleAnalyze()}
                  disabled={analyzing}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shrink-0 transition disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  إعادة المحاولة
                </button>
              )}
            </div>
          )}

          {step === 'input' ? (
            <>
              {/* Image actions */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => uploadRef.current?.click()}
                    disabled={images.length >= 4 || analyzing}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-sm font-medium transition disabled:opacity-50"
                  >
                    <Upload className="w-4 h-4" />
                    رفع صورة من الجهاز
                  </button>
                  <button
                    type="button"
                    onClick={() => cameraRef.current?.click()}
                    disabled={images.length >= 4 || analyzing}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-900/30 dark:hover:bg-sky-900/50 text-sky-800 dark:text-sky-200 border border-sky-200 dark:border-sky-800 text-sm font-medium transition disabled:opacity-50"
                  >
                    <Camera className="w-4 h-4" />
                    التقاط بالكاميرا
                  </button>
                  <input
                    ref={uploadRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      void handleFilesSelected(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <input
                    ref={cameraRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      void handleFilesSelected(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </div>

                {imagePreviewUrls.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {imagePreviewUrls.map((url, idx) => (
                      <div
                        key={idx}
                        className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 aspect-[4/3]"
                      >
                        <img
                          src={url}
                          alt={`صورة ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => removeImage(idx)}
                          className="absolute top-1.5 left-1.5 p-1.5 rounded-lg bg-slate-900/75 text-white hover:bg-rose-600 transition"
                          title="إزالة الصورة"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Pasted text */}
              <div className="space-y-2">
                <label className="flex items-center gap-1.5 text-sm font-semibold text-slate-800 dark:text-slate-100">
                  <FileText className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  أو الصق نصاً كاملاً يحتوي على عدة أدوية وترياقات
                </label>
                <textarea
                  rows={7}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  disabled={analyzing}
                  placeholder={`مثال:\nParacetamol (Acetaminophen) → N-Acetylcysteine\nWarfarin → Vitamin K (Phytomenadione)\nHeparin → Protamine sulfate\nOpioids / Morphine → Naloxone\nBenzodiazepines → Flumazenil`}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500 leading-relaxed"
                />
              </div>

              <div className="rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                <div className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  قواعد الأمان السريري في الاستخراج
                </div>
                <p>
                  لن يقوم النظام بتخمين أي ترياق مفقود، ولن يخلط بين العلاج الداعم (مثل السوائل الوريدية أو الأكسجين) والترياق النوعي. السجلات غير الواضحة أو الناقصة ستُصنّف تلقائياً كـ «تحتاج إلى مراجعة».
                </p>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              {/* Extraction summary */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 px-4 py-3">
                <div className="text-sm text-slate-700 dark:text-slate-200">
                  <span className="font-semibold">{summaryAr}</span>
                  <span className="mr-2 text-xs text-slate-500 dark:text-slate-400">
                    ({previewRows.length} سجل مستخرج)
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAddEmptyRow}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    إضافة سطر
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep('input')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 transition"
                  >
                    تغيير المصدر
                  </button>
                </div>
              </div>

              {warnings.length > 0 && (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                  {warnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              )}

              {imagePreviewUrls.length > 0 && (
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <ImageIcon className="w-4 h-4 shrink-0" />
                  سيُحتفظ بالصورة الأصلية ({images.length}) داخل السجلات المحفوظة للرجوع إليها لاحقاً دون إنترنت.
                </div>
              )}

              {previewRows.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  لم يُستخرج أي زوج واضح. يمكنك تعديل النص/الصورة أو إضافة سطر يدوياً.
                </div>
              ) : (
                <div className="space-y-4">
                  {previewRows.map((row) => {
                    const selectedDrug = row.drugId ? drugById.get(row.drugId) || null : null;
                    const candidates =
                      !selectedDrug && row.candidateDrugIds.length > 0
                        ? row.candidateDrugIds
                            .map((cid) => drugById.get(cid))
                            .filter((d): d is DrugFull => Boolean(d))
                        : [];

                    return (
                      <div
                        key={row.localId}
                        className={`rounded-2xl border p-3.5 sm:p-4 transition ${
                          !row.include
                            ? 'opacity-55 border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50'
                            : row.needsReview || row.isSupportiveOnly || !row.antidoteName.trim()
                              ? 'border-amber-300 dark:border-amber-700/80 bg-amber-50/40 dark:bg-amber-950/15'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                        }`}
                      >
                        {/* Top row controls */}
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={row.include}
                              onChange={(e) =>
                                updateRow(row.localId, (p) => ({ ...p, include: e.target.checked }))
                              }
                              className="w-4 h-4 rounded accent-sky-600"
                            />
                            تضمين في الحفظ
                          </label>
                          <div className="flex flex-wrap items-center gap-2">
                            {(row.needsReview || row.isSupportiveOnly || !row.antidoteName.trim()) && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 dark:text-amber-200 bg-amber-100 dark:bg-amber-900/40 px-2.5 py-0.5 rounded-md">
                                <AlertTriangle className="w-3 h-3" />
                                تحتاج إلى مراجعة
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewRows((prev) => prev.filter((r) => r.localId !== row.localId))
                              }
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
                              title="حذف السطر من المعاينة"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {/* Two side-by-side rectangles: الدواء | الترياق */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-2">
                            <div className="text-xs font-bold text-sky-700 dark:text-sky-300">
                              الدواء
                            </div>
                            <AntidoteDrugSearchInput
                              compact
                              value={row.drugName}
                              selectedDrug={selectedDrug}
                              drugs={drugs}
                              categories={categories}
                              onTextChange={(nextName) =>
                                updateRow(row.localId, (p) => ({
                                  ...p,
                                  drugName: nextName,
                                  drugId: null,
                                  linkStatus: 'pending',
                                }))
                              }
                              onSelectDrug={(drug) =>
                                updateRow(row.localId, (p) => ({
                                  ...p,
                                  drugId: drug.id,
                                  drugName: p.drugName.trim() || drug.brandName || drug.genericName,
                                  candidateDrugIds: [],
                                  linkStatus: 'linked',
                                }))
                              }
                              onClearLinkedDrug={() =>
                                updateRow(row.localId, (p) => ({
                                  ...p,
                                  drugId: null,
                                  linkStatus: 'pending',
                                }))
                              }
                            />

                            {candidates.length >= 2 && (
                              <div className="pt-1 space-y-1">
                                <div className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                                  وُجد أكثر من دواء مطابق — اختر الصحيح:
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {candidates.map((cand) => (
                                    <button
                                      key={cand.id}
                                      type="button"
                                      onClick={() =>
                                        updateRow(row.localId, (p) => ({
                                          ...p,
                                          drugId: cand.id,
                                          candidateDrugIds: [],
                                          linkStatus: 'linked',
                                        }))
                                      }
                                      className="text-[11px] px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-slate-800 dark:text-slate-100 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition"
                                    >
                                      {cand.brandName || cand.genericName}
                                      {cand.strength ? ` (${cand.strength})` : ''}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>

                          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-2">
                            <div className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                              الترياق
                            </div>
                            <input
                              type="text"
                              value={row.antidoteName}
                              onChange={(e) => {
                                const nextVal = e.target.value;
                                updateRow(row.localId, (p) => ({
                                  ...p,
                                  antidoteName: nextVal,
                                }));
                              }}
                              placeholder="غير محدد في المصدر — أدخل يدوياً عند التأكد"
                              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                            />
                            {row.reviewReason && (
                              <p className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
                                {row.reviewReason}
                              </p>
                            )}
                            {row.sourceExcerpt && (
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                                من المصدر: «{row.sourceExcerpt}»
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900">
          <button
            type="button"
            onClick={handleSafeClose}
            disabled={analyzing || saving}
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 transition disabled:opacity-50"
          >
            إلغاء
          </button>

          {step === 'input' ? (
            <button
              type="button"
              onClick={() => void handleAnalyze()}
              disabled={analyzing || (!rawText.trim() && images.length === 0)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold shadow-sm transition disabled:opacity-50"
            >
              {analyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  جاري الاستخراج والمعاينة...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  تحليل واستخراج للمعاينة
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleSaveSelected()}
              disabled={saving || includedCount === 0}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm transition disabled:opacity-50"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  جاري الحفظ...
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  حفظ المحدد ({includedCount})
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

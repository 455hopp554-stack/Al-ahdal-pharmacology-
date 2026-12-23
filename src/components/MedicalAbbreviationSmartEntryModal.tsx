import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  FileText,
  FileUp,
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
  MedicalAbbreviationAiExtractedItem,
  MedicalAbbreviationRecord,
  MedicalAbbreviationSourceType,
} from '../types/pharmacology';
import {
  findDuplicateAbbreviationRecord,
} from '../utils/medicalAbbreviationMatcher';
import {
  prepareAntidoteImageFile,
  prepareMedicalAbbreviationInputs,
  requestMedicalAbbreviationsAiExtraction,
} from '../utils/medicalAbbreviationsAiClient';
import type { PreparedAntidoteImage } from '../utils/antidotesAiClient';
import {
  createMedicalAbbreviationsBatch,
  saveAbbreviationSourceImage,
  type CreateMedicalAbbreviationInput,
} from '../db/medicalAbbreviationsDb';

interface PreviewRow {
  localId: string;
  include: boolean;
  abbrEn: string;
  abbrAr: string;
  meaningEn: string;
  meaningAr: string;
  confidence: MedicalAbbreviationAiExtractedItem['confidence'];
  needsReview: boolean;
  reviewReason: string;
  sourceExcerpt: string;
}

interface MedicalAbbreviationSmartEntryModalProps {
  existingRecords: MedicalAbbreviationRecord[];
  onClose: () => void;
  onSaved: (summary: { savedCount: number; skippedDuplicates: number }) => void;
}

export const MedicalAbbreviationSmartEntryModal: React.FC<
  MedicalAbbreviationSmartEntryModalProps
> = ({ existingRecords, onClose, onSaved }) => {
  const [step, setStep] = useState<'input' | 'preview'>('input');
  const [pastedText, setPastedText] = useState('');
  const [images, setImages] = useState<PreparedAntidoteImage[]>([]);
  const [imagePreviewUrls, setImagePreviewUrls] = useState<string[]>([]);
  const [docFiles, setDocFiles] = useState<File[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [summaryAr, setSummaryAr] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
  const [lastSourceMeta, setLastSourceMeta] = useState<{
    sourceType: MedicalAbbreviationSourceType;
    fileName: string;
    rawText: string;
  }>({ sourceType: 'ai_text', fileName: '', rawText: '' });

  const uploadImgRef = useRef<HTMLInputElement | null>(null);
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const docFileRef = useRef<HTMLInputElement | null>(null);
  const analyzingRef = useRef(false);

  const handleImagesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);
    const remaining = Math.max(0, 6 - images.length);
    const files = Array.from(fileList).slice(0, remaining);
    if (files.length === 0) {
      setErrorMsg('يمكن إرفاق حتى 6 صور في كل عملية استخراج.');
      return;
    }

    try {
      const preparedList: PreparedAntidoteImage[] = [];
      const urls: string[] = [];
      for (const file of files) {
        const prepared = await prepareAntidoteImageFile(file);
        preparedList.push(prepared);
        urls.push(URL.createObjectURL(prepared.blob));
      }
      if (preparedList.length > 0) {
        setImages((prev) => [...prev, ...preparedList]);
        setImagePreviewUrls((prev) => [...prev, ...urls]);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تجهيز الصورة.');
    }
  };

  const handleDocFilesSelected = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);
    const accepted: File[] = [];
    for (const file of Array.from(fileList)) {
      const lower = (file.name || '').toLowerCase();
      if (
        lower.endsWith('.pdf') ||
        lower.endsWith('.docx') ||
        lower.endsWith('.doc') ||
        lower.endsWith('.txt') ||
        file.type === 'application/pdf' ||
        file.type.startsWith('text/')
      ) {
        accepted.push(file);
      }
    }
    if (accepted.length === 0) {
      setErrorMsg('يُرجى اختيار ملف PDF أو Word (.docx) أو TXT صالح.');
      return;
    }
    setDocFiles((prev) => [...prev, ...accepted].slice(0, 5));
  };

  const removeImage = (idx: number) => {
    const url = imagePreviewUrls[idx];
    if (url) URL.revokeObjectURL(url);
    setImages((prev) => prev.filter((_, i) => i !== idx));
    setImagePreviewUrls((prev) => prev.filter((_, i) => i !== idx));
  };

  const removeDocFile = (idx: number) => {
    setDocFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleAnalyze = async () => {
    if (analyzingRef.current || analyzing) return;
    setErrorMsg(null);

    if (!pastedText.trim() && images.length === 0 && docFiles.length === 0) {
      setErrorMsg('أدخل نصاً أو أرفق صورة أو ملف (PDF / Word / TXT) لاستخراج الاختصارات.');
      return;
    }

    analyzingRef.current = true;
    setAnalyzing(true);
    setStatusMessage('جارٍ تجهيز المصدر للتحليل...');

    try {
      const prepared = await prepareMedicalAbbreviationInputs({
        pastedText,
        imageFiles: images,
        docFiles,
        onStatus: (msg) => setStatusMessage(msg),
      });

      setStatusMessage('جارٍ تحليل المحتوى واستخراج الاختصارات والترجمة العربية للمعاينة...');
      const response = await requestMedicalAbbreviationsAiExtraction(prepared);

      setLastSourceMeta({
        sourceType: prepared.sourceType,
        fileName: prepared.fileName,
        rawText: prepared.rawText,
      });

      const rows: PreviewRow[] = response.items.map((item) => ({
        localId: crypto.randomUUID(),
        include: true,
        abbrEn: item.abbrEn,
        abbrAr: item.abbrAr,
        meaningEn: item.meaningEn,
        meaningAr: item.meaningAr,
        confidence: item.confidence,
        needsReview: item.needsReview,
        reviewReason: item.reviewReason,
        sourceExcerpt: item.sourceExcerpt,
      }));

      setPreviewRows(rows);
      setSummaryAr(response.sourceSummaryAr);
      setWarnings(response.warnings || []);
      setStep('preview');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'فشل التحليل والاستخراج.');
    } finally {
      analyzingRef.current = false;
      setAnalyzing(false);
      setStatusMessage('');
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
        abbrEn: '',
        abbrAr: '',
        meaningEn: '',
        meaningAr: '',
        confidence: 'high',
        needsReview: false,
        reviewReason: '',
        sourceExcerpt: '',
      },
    ]);
  };

  const duplicateRowIds = useMemo(() => {
    const ids = new Set<string>();
    for (const row of previewRows) {
      if (!row.abbrEn.trim() && !row.abbrAr.trim()) continue;
      if (
        findDuplicateAbbreviationRecord(existingRecords, {
          abbrEn: row.abbrEn,
          abbrAr: row.abbrAr,
          meaningEn: row.meaningEn,
          meaningAr: row.meaningAr,
        })
      ) {
        ids.add(row.localId);
      }
    }
    return ids;
  }, [previewRows, existingRecords]);

  const handleSaveSelected = async () => {
    setErrorMsg(null);
    const chosen = previewRows.filter(
      (r) => r.include && (r.abbrEn.trim() || r.abbrAr.trim())
    );
    if (chosen.length === 0) {
      setErrorMsg('اختر سجلاً واحداً على الأقل يحتوي على اختصار طبي للحفظ.');
      return;
    }

    setSaving(true);
    try {
      let primaryImageId: string | undefined;
      if (images[0]) {
        const storedImg = await saveAbbreviationSourceImage(
          images[0].blob,
          images[0].fileName,
          images[0].mimeType
        );
        primaryImageId = storedImg.id;
      }

      const inputs: CreateMedicalAbbreviationInput[] = chosen.map((row) => {
        const missingMeaning = !row.meaningEn.trim() && !row.meaningAr.trim();
        const mustReview = row.needsReview || missingMeaning;
        return {
          abbrEn: row.abbrEn.trim(),
          abbrAr: row.abbrAr.trim() || undefined,
          meaningEn: row.meaningEn.trim(),
          meaningAr: row.meaningAr.trim(),
          reviewStatus: mustReview ? 'needs_review' : 'approved',
          reviewReason: mustReview
            ? row.reviewReason || 'يحتاج مراجعة يدوية للتأكد من المعنى أو الترجمة.'
            : undefined,
          sourceType: lastSourceMeta.sourceType,
          sourceFileName: lastSourceMeta.fileName || undefined,
          sourceText: lastSourceMeta.rawText || row.sourceExcerpt || undefined,
          sourceImageId: primaryImageId,
        };
      });

      const res = await createMedicalAbbreviationsBatch(inputs);
      imagePreviewUrls.forEach((u) => URL.revokeObjectURL(u));
      onSaved({ savedCount: res.saved.length, skippedDuplicates: res.skippedDuplicates });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ الاختصارات محلياً.');
    } finally {
      setSaving(false);
    }
  };

  const handleSafeClose = () => {
    imagePreviewUrls.forEach((u) => URL.revokeObjectURL(u));
    onClose();
  };

  const includedCount = previewRows.filter(
    (r) => r.include && (r.abbrEn.trim() || r.abbrAr.trim())
  ).length;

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
                الإدخال الذكي للاختصارات الطبية
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {step === 'input'
                  ? 'صوّر بالكاميرا، أو ارفع صوراً، أو استورد ملف PDF / Word / TXT، أو الصق نصاً لاستخراج الاختصارات ومعانيها.'
                  : 'راجع جميع الاختصارات وعدّلها قبل الحفظ — لن يُحفظ شيء تلقائياً.'}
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
                <div className="font-semibold">
                  {statusMessage || 'جارٍ التحليل والاستخراج للمعاينة...'}
                </div>
                <div className="text-xs text-sky-700/80 dark:text-sky-300/80 mt-0.5">
                  لا تُغلق النافذة — لن يُحفظ أي اختصار قبل مراجعتك اليدوية.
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
              {step === 'input' &&
                (pastedText.trim() || images.length > 0 || docFiles.length > 0) && (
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
              {/* Action buttons: Camera / Gallery Image / PDF-Word-TXT */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => cameraRef.current?.click()}
                    disabled={images.length >= 6 || analyzing}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-900/30 dark:hover:bg-sky-900/50 text-sky-800 dark:text-sky-200 border border-sky-200 dark:border-sky-800 text-sm font-medium transition disabled:opacity-50"
                  >
                    <Camera className="w-4 h-4" />
                    تصوير بالكاميرا
                  </button>
                  <button
                    type="button"
                    onClick={() => uploadImgRef.current?.click()}
                    disabled={images.length >= 6 || analyzing}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-sm font-medium transition disabled:opacity-50"
                  >
                    <Upload className="w-4 h-4" />
                    رفع صورة / معرض الصور
                  </button>
                  <button
                    type="button"
                    onClick={() => docFileRef.current?.click()}
                    disabled={docFiles.length >= 5 || analyzing}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-50 hover:bg-teal-100 dark:bg-teal-900/30 dark:hover:bg-teal-900/50 text-teal-800 dark:text-teal-200 border border-teal-200 dark:border-teal-800 text-sm font-medium transition disabled:opacity-50"
                  >
                    <FileUp className="w-4 h-4" />
                    استيراد PDF / Word / TXT
                  </button>

                  <input
                    ref={cameraRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      void handleImagesSelected(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <input
                    ref={uploadImgRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      void handleImagesSelected(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <input
                    ref={docFileRef}
                    type="file"
                    accept=".pdf,.docx,.doc,.txt,application/pdf,text/plain"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      handleDocFilesSelected(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </div>

                {/* Selected image thumbnails */}
                {imagePreviewUrls.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
                    {imagePreviewUrls.map((url, idx) => (
                      <div
                        key={idx}
                        className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 aspect-[4/3]"
                      >
                        <img src={url} alt={`صورة ${idx + 1}`} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => removeImage(idx)}
                          className="absolute top-1 left-1 p-1 rounded-lg bg-slate-900/75 text-white hover:bg-rose-600 transition"
                          title="إزالة الصورة"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Selected document files */}
                {docFiles.length > 0 && (
                  <div className="space-y-1.5">
                    {docFiles.map((file, idx) => (
                      <div
                        key={`${file.name}-${idx}`}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-xs text-slate-700 dark:text-slate-200"
                      >
                        <span className="inline-flex items-center gap-2 min-w-0">
                          <FileText className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                          <span className="truncate font-medium">{file.name}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => removeDocFile(idx)}
                          className="p-1 rounded-lg text-slate-400 hover:text-rose-600 transition"
                          title="إزالة الملف"
                        >
                          <X className="w-3.5 h-3.5" />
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
                  أو الصق نصاً كاملاً يحتوي على الاختصارات ومعانيها
                </label>
                <textarea
                  rows={7}
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  disabled={analyzing}
                  dir="auto"
                  placeholder={`مثال:\nBP - Blood Pressure\nHR - Heart Rate\nIV - Intravenous\nBID - Twice daily\nNPO - Nothing by mouth`}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500 leading-relaxed"
                />
              </div>

              <div className="rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                <div className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  الدقة الطبية وعدم التخمين
                </div>
                <p>
                  سيستخرج النظام الاختصارات ويترجم معانيها للعربية طبياً دون تخمين المعاني الغامضة، مع الاحتفاظ بالاختصار المكرر إذا اختلف معناه الطبي.
                </p>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              {/* Preview Summary Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 px-4 py-3">
                <div className="text-sm text-slate-700 dark:text-slate-200">
                  <span className="font-semibold">{summaryAr}</span>
                  <span className="mr-2 text-xs text-slate-500 dark:text-slate-400">
                    ({previewRows.length} سجل)
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAddEmptyRow}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    إضافة صف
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

              {images.length > 0 && (
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <ImageIcon className="w-4 h-4 shrink-0" />
                  سيُحتفظ بالصورة الأساسية ({images[0].fileName}) للرجوع إليها لاحقاً دون إنترنت.
                </div>
              )}

              {previewRows.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  لم يُستخرج أي اختصار واضح. يمكنك تعديل المصدر أو إضافة صف يدوياً.
                </div>
              ) : (
                <div className="space-y-3.5">
                  {previewRows.map((row) => {
                    const isDup = duplicateRowIds.has(row.localId);
                    return (
                      <div
                        key={row.localId}
                        className={`rounded-2xl border p-3 sm:p-4 transition ${
                          !row.include
                            ? 'opacity-55 border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50'
                            : row.needsReview
                              ? 'border-amber-300 dark:border-amber-700/80 bg-amber-50/40 dark:bg-amber-950/15'
                              : isDup
                                ? 'border-sky-300 dark:border-sky-700/80 bg-sky-50/30 dark:bg-sky-950/15'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={row.include}
                              onChange={(e) =>
                                updateRow(row.localId, (p) => ({ ...p, include: e.target.checked }))
                              }
                              className="w-4 h-4 rounded accent-teal-600"
                            />
                            تضمين في الحفظ
                          </label>
                          <div className="flex flex-wrap items-center gap-2">
                            {isDup && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-800 dark:text-sky-200 bg-sky-100 dark:bg-sky-900/40 px-2 py-0.5 rounded-md">
                                مكرر (نفس المعنى محفوظ مسبقاً)
                              </span>
                            )}
                            {row.needsReview && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 dark:text-amber-200 bg-amber-100 dark:bg-amber-900/40 px-2 py-0.5 rounded-md">
                                <AlertTriangle className="w-3 h-3" />
                                يحتاج مراجعة
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewRows((prev) => prev.filter((r) => r.localId !== row.localId))
                              }
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
                              title="حذف الصف"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {/* Two side-by-side rectangles: الاختصار | المعنى */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="rounded-xl border border-sky-200/80 dark:border-sky-800/60 bg-sky-50/50 dark:bg-sky-950/20 p-3 space-y-2">
                            <div className="text-xs font-bold text-sky-700 dark:text-sky-300">
                              الاختصار
                            </div>
                            <input
                              type="text"
                              dir="ltr"
                              value={row.abbrEn}
                              onChange={(e) =>
                                updateRow(row.localId, (p) => ({ ...p, abbrEn: e.target.value }))
                              }
                              placeholder="BP, HR, IV..."
                              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-base font-bold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                            />
                            <input
                              type="text"
                              dir="rtl"
                              value={row.abbrAr}
                              onChange={(e) =>
                                updateRow(row.localId, (p) => ({ ...p, abbrAr: e.target.value }))
                              }
                              placeholder="الاختصار بالعربية (اختياري)"
                              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                            />
                          </div>

                          <div className="rounded-xl border border-teal-200/80 dark:border-teal-800/60 bg-teal-50/50 dark:bg-teal-950/20 p-3 space-y-2">
                            <div className="text-xs font-bold text-teal-700 dark:text-teal-300">
                              المعنى
                            </div>
                            <input
                              type="text"
                              dir="ltr"
                              value={row.meaningEn}
                              onChange={(e) =>
                                updateRow(row.localId, (p) => ({ ...p, meaningEn: e.target.value }))
                              }
                              placeholder="Full English meaning..."
                              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                            />
                            <input
                              type="text"
                              dir="rtl"
                              value={row.meaningAr}
                              onChange={(e) =>
                                updateRow(row.localId, (p) => ({ ...p, meaningAr: e.target.value }))
                              }
                              placeholder="الترجمة الطبية بالعربية..."
                              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                            />
                          </div>
                        </div>

                        {row.reviewReason && (
                          <p className="mt-2 text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed">
                            {row.reviewReason}
                          </p>
                        )}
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
              disabled={analyzing || (!pastedText.trim() && images.length === 0 && docFiles.length === 0)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold shadow-sm transition disabled:opacity-50"
            >
              {analyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  جارٍ التحليل...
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
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold shadow-sm transition disabled:opacity-50"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  جارٍ الحفظ...
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  حفظ السجلات المحددة ({includedCount})
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

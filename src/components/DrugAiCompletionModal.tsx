import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { Category } from '../types/pharmacology';
import {
  DRUG_FIELD_ARABIC_LABELS,
  type DrugFieldCompletionSuggestion,
  type DrugProfileCompletionResponse,
  type ExternalSourceRef,
  type SmartDraftIngredient,
} from '../types/smartEntry';
import {
  evaluateDrugProfileCompleteness,
  type DrugCompletenessInput,
} from '../utils/drugProfileCompleteness';
import { completeDrugProfileWithAi } from '../utils/smartDrugAi';

export interface AiCompletionTargetDrug extends DrugCompletenessInput {
  id?: string;
  brandName: string;
  genericName: string;
  ingredients: SmartDraftIngredient[];
  dosageForm: string;
  strength: string;
  packSize?: string;
  manufacturer: string;
  barcode: string;
}

export interface ApprovedFieldSuggestion {
  fieldKey: string;
  value: string;
  sourceName: string;
  sourceUrl: string;
}

interface DrugAiCompletionModalProps {
  open: boolean;
  drug: AiCompletionTargetDrug;
  categories: Category[];
  onClose: () => void;
  onApplySuggestions: (payload: {
    suggestions: ApprovedFieldSuggestion[];
    sources: ExternalSourceRef[];
    addReferences: boolean;
  }) => Promise<void> | void;
}

function sanitizeSafeHref(rawUrl?: string): string {
  if (!rawUrl) return '';
  try {
    const u = new URL(rawUrl.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
}

export const DrugAiCompletionModal: React.FC<DrugAiCompletionModalProps> = ({
  open,
  drug,
  categories,
  onClose,
  onApplySuggestions,
}) => {
  const completeness = useMemo(() => evaluateDrugProfileCompleteness(drug), [drug]);
  const actionableMissingFields = useMemo(
    () => completeness.allMissingFields.filter((k) => k !== 'images' && k !== 'barcode'),
    [completeness.allMissingFields]
  );

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [response, setResponse] = useState<DrugProfileCompletionResponse | null>(null);
  const [selectedMap, setSelectedMap] = useState<Record<string, boolean>>({});
  const [editedValues, setEditedValues] = useState<Record<string, string>>({});
  const [addReferences, setAddReferences] = useState(true);
  const [applying, setApplying] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const runCompletionLookup = async () => {
    if (loading || actionableMissingFields.length === 0) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError('');

    try {
      const res = await completeDrugProfileWithAi({
        drug: {
          brandName: drug.brandName,
          genericName: drug.genericName,
          ingredients: drug.ingredients,
          dosageForm: drug.dosageForm,
          strength: drug.strength,
          packSize: drug.packSize,
          manufacturer: drug.manufacturer,
          barcode: drug.barcode,
        },
        missingFields: actionableMissingFields,
        categories,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;

      setResponse(res);
      const nextSel: Record<string, boolean> = {};
      const nextEdits: Record<string, string> = {};
      for (const s of res.suggestions) {
        nextSel[s.fieldKey] = s.confidence !== 'low' && !s.conflictWarning;
        nextEdits[s.fieldKey] = s.proposedValue;
      }
      setSelectedMap(nextSel);
      setEditedValues(nextEdits);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر جلب الحقول الناقصة من المصادر الموثوقة حالياً.'
      );
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      abortRef.current = null;
      setLoading(false);
      setError('');
      setResponse(null);
      setSelectedMap({});
      setEditedValues({});
      return;
    }
    if (actionableMissingFields.length > 0) {
      void runCompletionLookup();
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !applying) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, applying, onClose]);

  if (!open) return null;

  const suggestions: DrugFieldCompletionSuggestion[] = response?.suggestions || [];
  const selectedSuggestions = suggestions.filter(
    (s) => selectedMap[s.fieldKey] && (editedValues[s.fieldKey] ?? s.proposedValue).trim()
  );

  const handleConfirmApply = async () => {
    if (applying || selectedSuggestions.length === 0) return;
    setApplying(true);
    setError('');
    try {
      await onApplySuggestions({
        suggestions: selectedSuggestions.map((s) => ({
          fieldKey: s.fieldKey,
          value: (editedValues[s.fieldKey] ?? s.proposedValue).trim(),
          sourceName: s.sourceName,
          sourceUrl: s.sourceUrl,
        })),
        sources: response?.sources || [],
        addReferences,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر اعتماد الحقول المحددة.');
    } finally {
      setApplying(false);
    }
  };

  const identityTitle = drug.brandName || drug.genericName || 'ملف الدواء';
  const identitySpecs = [drug.genericName, drug.strength, drug.dosageForm, drug.manufacturer]
    .filter(Boolean)
    .join(' · ');

  const modalContent = (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/65 backdrop-blur-[1px] p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="إكمال ملف الدواء بالذكاء الاصطناعي"
      onClick={(e) => {
        if (e.target === e.currentTarget && !applying) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-3xl max-h-[92dvh] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-l from-indigo-50/80 via-white to-sky-50/70 dark:from-indigo-950/35 dark:via-slate-900 dark:to-sky-950/20 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm sm:text-base font-bold text-slate-900 dark:text-white">
              <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span className="truncate">إكمال ملف الدواء بالذكاء الاصطناعي</span>
              <span className="px-2 py-0.5 rounded-lg bg-sky-100 dark:bg-sky-900/60 text-sky-800 dark:text-sky-200 text-[11px] font-mono">
                {completeness.overallPercent}% مكتمل
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {identityTitle} {identitySpecs ? `(${identitySpecs})` : ''} · يستهدف الحقول الناقصة فقط دون مساس بالبيانات المحفوظة
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
          {actionableMissingFields.length === 0 ? (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <span>جميع الحقول العلمية والتجارية القابلة للاستكمال مكتملة بالفعل في هذا الملف.</span>
            </div>
          ) : (
            <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-slate-800 dark:text-slate-100">
                  الحقول الناقصة المستهدفة ({actionableMissingFields.length}):
                </span>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void runCompletionLookup()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 font-semibold text-[11px] disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
                  <span>إعادة الفحص من المصادر</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {actionableMissingFields.map((key) => (
                  <span
                    key={key}
                    className="px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-[10px] font-medium"
                  >
                    {DRUG_FIELD_ARABIC_LABELS[key] || key}
                  </span>
                ))}
              </div>
            </div>
          )}

          {loading && (
            <div className="p-5 rounded-2xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-950/20 flex items-center gap-3">
              <Loader2 className="w-5 h-5 animate-spin text-indigo-600 shrink-0" />
              <div className="text-xs text-slate-700 dark:text-slate-200 space-y-0.5">
                <div className="font-bold">جارٍ البحث الموثق عن الحقول الناقصة فقط...</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  يتم التحقق عبر OpenFDA وDailyMed وSFDA وMedlinePlus وبحث Google الموثق مع مطابقة الاسم والتركيز والشكل الدوائي.
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {response && !loading && (
            <div className="space-y-3">
              {response.warnings.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>تنبيهات مطابقة الهوية أو المصادر</span>
                  </div>
                  <ul className="list-disc pr-5 text-[11px] space-y-0.5">
                    {response.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {suggestions.length === 0 ? (
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 text-center">
                  لم يتم العثور على قيم موثوقة إضافية للحقول الناقصة لهذا الدواء حالياً.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-slate-800 dark:text-slate-100">
                      الاقتراحات الموثوقة للحقول الناقصة ({suggestions.length})
                    </span>
                    <div className="flex items-center gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          const all: Record<string, boolean> = {};
                          for (const s of suggestions) all[s.fieldKey] = true;
                          setSelectedMap(all);
                        }}
                        className="text-indigo-700 dark:text-indigo-300 font-semibold hover:underline"
                      >
                        تحديد الكل
                      </button>
                      <span className="text-slate-300">|</span>
                      <button
                        type="button"
                        onClick={() => setSelectedMap({})}
                        className="text-slate-500 hover:underline"
                      >
                        إلغاء الكل
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    {suggestions.map((sug) => {
                      const isChecked = Boolean(selectedMap[sug.fieldKey]);
                      const safeUrl = sanitizeSafeHref(sug.sourceUrl);
                      return (
                        <div
                          key={sug.fieldKey}
                          className={`p-3 rounded-xl border transition-colors space-y-2 ${
                            sug.conflictWarning
                              ? 'border-amber-300 dark:border-amber-800 bg-amber-50/40 dark:bg-amber-950/15'
                              : isChecked
                                ? 'border-indigo-200 dark:border-indigo-800 bg-indigo-50/30 dark:bg-indigo-950/15'
                                : 'border-slate-200 dark:border-slate-800 opacity-70'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <label className="flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={(e) =>
                                  setSelectedMap((prev) => ({
                                    ...prev,
                                    [sug.fieldKey]: e.target.checked,
                                  }))
                                }
                                className="accent-indigo-600"
                              />
                              <span className="text-xs font-bold text-slate-900 dark:text-white">
                                {sug.fieldLabelAr}
                              </span>
                            </label>

                            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                              <span
                                className={`px-1.5 py-0.5 rounded font-semibold ${
                                  sug.confidence === 'high'
                                    ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200'
                                    : sug.confidence === 'low'
                                      ? 'bg-rose-100 dark:bg-rose-900/50 text-rose-800 dark:text-rose-200'
                                      : 'bg-sky-100 dark:bg-sky-900/50 text-sky-800 dark:text-sky-200'
                                }`}
                              >
                                {sug.confidence === 'high'
                                  ? 'موثوقية عالية'
                                  : sug.confidence === 'low'
                                    ? 'يحتاج تحققاً'
                                    : 'موثوقية متوسطة'}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                {sug.sourceName}
                              </span>
                              {safeUrl && (
                                <a
                                  href={safeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-0.5 text-sky-700 dark:text-sky-400 hover:underline font-semibold"
                                >
                                  <span>المصدر</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          </div>

                          {sug.conflictWarning && (
                            <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 bg-amber-100/60 dark:bg-amber-950/50 px-2.5 py-1 rounded-lg">
                              ⚠ {sug.conflictWarning}
                            </div>
                          )}

                          <textarea
                            rows={sug.proposedValue.length > 140 ? 3 : 2}
                            value={editedValues[sug.fieldKey] ?? sug.proposedValue}
                            onChange={(e) =>
                              setEditedValues((prev) => ({
                                ...prev,
                                [sug.fieldKey]: e.target.value,
                              }))
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 leading-relaxed"
                          />
                        </div>
                      );
                    })}
                  </div>

                  {response.sources.length > 0 && (
                    <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 pt-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={addReferences}
                        onChange={(e) => setAddReferences(e.target.checked)}
                        className="accent-indigo-600"
                      />
                      <span>
                        حفظ الروابط العلمية المكتشفة تلقائياً ضمن مراجع الدواء ({response.sources.length})
                      </span>
                    </label>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>لن يتم استبدال أي حقل مملوء مسبقاً؛ التحديث يشمل المحدد فقط.</span>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={applying}
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={applying || loading || selectedSuggestions.length === 0}
              onClick={() => void handleConfirmApply()}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-bold disabled:opacity-45"
            >
              {applying ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              <span>اعتماد الحقول المحددة ({selectedSuggestions.length})</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};

import React, { useEffect } from 'react';
import {
  AlertTriangle,
  Ban,
  Camera,
  CheckCircle2,
  Copy,
  ExternalLink,
  GitCompare,
  Info,
  Loader2,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { Category, DrugFull } from '../types/pharmacology';
import type { DrugConflictEvaluationResult } from '../../shared/drugConflictEngine';
import {
  buildCategoryPathLabel,
  isDifferentCategory,
} from '../utils/multiCategoryDrug';

interface DrugConflictModalProps {
  isOpen: boolean;
  evaluation: DrugConflictEvaluationResult<DrugFull> | null;
  clarityWarningAr?: string | null;
  categories?: Category[];
  targetCategoryId?: string | null;
  onCloneToCategory?: (sourceDrugId: string, targetCategoryId: string | null) => void;
  cloning?: boolean;
  onClose: () => void;
  onOpenExistingDrug: (drugId: string) => void;
  onConfirmProceed?: () => void;
  confirmingSave?: boolean;
}

export const DrugConflictModal: React.FC<DrugConflictModalProps> = ({
  isOpen,
  evaluation,
  clarityWarningAr,
  categories,
  targetCategoryId,
  onCloneToCategory,
  cloning = false,
  onClose,
  onOpenExistingDrug,
  onConfirmProceed,
  confirmingSave = false,
}) => {
  const isBusy = confirmingSave || cloning;

  useEffect(() => {
    if (!isOpen || !evaluation) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, evaluation, isBusy, onClose]);

  if (!isOpen || !evaluation) return null;

  const isBlocked = evaluation.status === 'confirmed_duplicate' || evaluation.isHardBlocked;
  const matched = evaluation.matchedDrug || evaluation.barcodeConflictDrug;
  const isCrossCategory = Boolean(
    matched?.id &&
      onCloneToCategory &&
      categories &&
      targetCategoryId !== undefined &&
      isDifferentCategory(targetCategoryId, matched.categoryId) &&
      (evaluation.status === 'confirmed_duplicate' ||
        evaluation.relation === 'exact_duplicate' ||
        evaluation.relation === 'barcode_conflict')
  );
  const existingCategoryPath =
    matched && categories
      ? buildCategoryPathLabel(matched.categoryId, categories)
      : '';
  const targetCategoryPath =
    categories && targetCategoryId !== undefined
      ? buildCategoryPathLabel(targetCategoryId, categories)
      : '';

  const renderCellStatusLabel = (status: 'match' | 'partial' | 'different' | 'missing') => {
    if (status === 'match') {
      return <span className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">متطابق</span>;
    }
    if (status === 'partial') {
      return <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">متشابه</span>;
    }
    if (status === 'different') {
      return <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">مختلف</span>;
    }
    return <span className="text-[11px] text-slate-400 dark:text-slate-500">غير مكتمل</span>;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-5 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      dir="rtl"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-3xl max-h-[92dvh] flex flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl">
        {/* Header */}
        <div
          className={`flex items-start justify-between gap-3 px-5 py-4 border-b ${
            isCrossCategory
              ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800'
              : isBlocked
                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900'
                : 'bg-amber-50 dark:bg-amber-950/35 border-amber-200 dark:border-amber-900'
          }`}
        >
          <div className="flex items-start gap-3">
            <div
              className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                isCrossCategory
                  ? 'bg-sky-600 text-white'
                  : isBlocked
                    ? 'bg-rose-600 text-white'
                    : 'bg-amber-500 text-white'
              }`}
            >
              {isCrossCategory ? (
                <Info className="w-5 h-5" />
              ) : isBlocked ? (
                <Ban className="w-5 h-5" />
              ) : (
                <AlertTriangle className="w-5 h-5" />
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                <span
                  className={
                    isCrossCategory
                      ? 'text-sky-800 dark:text-sky-300'
                      : isBlocked
                        ? 'text-rose-700 dark:text-rose-300'
                        : 'text-amber-800 dark:text-amber-300'
                  }
                >
                  {isCrossCategory
                    ? 'الدواء موجود مسبقاً في تصنيف آخر — يمكنك إنشاء نسخة مستقلة'
                    : isBlocked
                      ? 'تطابق مؤكد — تم إيقاف الحفظ لمنع التكرار'
                      : 'تشابه يحتاج إلى مراجعة قبل الحفظ'}
                </span>
                <span aria-hidden="true" className="text-slate-400">·</span>
                <span className="text-slate-600 dark:text-slate-300">{evaluation.relationLabelAr}</span>
                <span aria-hidden="true" className="text-slate-400">·</span>
                <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                  نسبة التطابق {evaluation.matchScore}%
                </span>
              </div>
              <h3 className="mt-1 text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                {isCrossCategory
                  ? `إضافة نسخة مستقلة من «${matched?.brandName || matched?.genericName || 'الدواء'}»`
                  : evaluation.headlineAr}
              </h3>
            </div>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-white/70 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
            title="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-4">
          {isCrossCategory && matched && (
            <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/80 dark:bg-sky-950/35 p-4 text-sm text-sky-950 dark:text-sky-100 space-y-3">
              <div className="flex items-start gap-2.5">
                <Info className="w-4 h-4 text-sky-700 dark:text-sky-300 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  هذا الدواء مسجل بالفعل في تصنيف آخر. عند المتابعة سيتم إنشاء{' '}
                  <strong>نسخة كاملة ومستقلة تماماً</strong> بجميع البيانات النصية والصور الأصلية والباركود والملاحظات والمراجع والترجمات والبدائل، بحيث لا يؤثر تعديل أو حذف أي نسخة على الأخرى.
                </p>
              </div>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-sky-200/80 dark:border-sky-800/70 text-xs">
                <div className="rounded-lg bg-white/80 dark:bg-slate-900/70 border border-sky-100 dark:border-sky-900/60 p-2.5">
                  <dt className="text-sky-700 dark:text-sky-300 font-semibold mb-0.5">التصنيف الحالي</dt>
                  <dd className="text-slate-900 dark:text-white font-bold break-words">{existingCategoryPath}</dd>
                </div>
                <div className="rounded-lg bg-white/80 dark:bg-slate-900/70 border border-sky-100 dark:border-sky-900/60 p-2.5">
                  <dt className="text-sky-700 dark:text-sky-300 font-semibold mb-0.5">التصنيف الجديد المطلوب</dt>
                  <dd className="text-slate-900 dark:text-white font-bold break-words">{targetCategoryPath}</dd>
                </div>
              </dl>
            </div>
          )}

          {/* Primary reason summary */}
          <div
            className={`rounded-xl border p-3.5 text-sm leading-relaxed ${
              isCrossCategory
                ? 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-slate-800 dark:text-slate-200'
                : isBlocked
                  ? 'border-rose-200 dark:border-rose-800/70 bg-rose-50/50 dark:bg-rose-950/20 text-rose-950 dark:text-rose-100'
                  : 'border-amber-200 dark:border-amber-800/70 bg-amber-50/50 dark:bg-amber-950/20 text-amber-950 dark:text-amber-100'
            }`}
          >
            <p className="font-medium">
              {isCrossCategory
                ? 'تفاصيل النسخة الموجودة حالياً في قاعدة البيانات:'
                : evaluation.reasonAr}
            </p>
            {matched && (
              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-700 dark:text-slate-300 border-t border-slate-200/70 dark:border-slate-700/70 pt-2">
                <span>
                  <strong className="text-slate-900 dark:text-white">الاسم العلمي:</strong>{' '}
                  {matched.genericName || '—'}
                </span>
                <span>
                  <strong className="text-slate-900 dark:text-white">الاسم التجاري:</strong>{' '}
                  {matched.brandName || '—'}
                </span>
                <span>
                  <strong className="text-slate-900 dark:text-white">التركيز:</strong>{' '}
                  {matched.strength || '—'}
                </span>
                <span>
                  <strong className="text-slate-900 dark:text-white">الشكل الصيدلاني:</strong>{' '}
                  {matched.dosageForm || '—'}
                </span>
              </div>
            )}
          </div>

          {/* Clarity / Packaging Image Notice */}
          {(clarityWarningAr || (evaluation.packagingAdvisories && evaluation.packagingAdvisories.length > 0)) && (
            <div className="rounded-xl border border-sky-200 dark:border-sky-800/70 bg-sky-50/60 dark:bg-sky-950/25 p-3.5 text-xs space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-sky-900 dark:text-sky-200">
                <Camera className="w-4 h-4 shrink-0" />
                <span>ملاحظة التحقق من صور العبوة</span>
              </div>
              {clarityWarningAr && (
                <p className="text-sky-800 dark:text-sky-300">{clarityWarningAr}</p>
              )}
              {evaluation.packagingAdvisories?.map((adv) => (
                <p key={adv.drugId} className="text-sky-900 dark:text-sky-200">
                  • {adv.reasonAr}
                </p>
              ))}
            </div>
          )}

          {/* Similarities & Differences Breakdown */}
          {(evaluation.similaritiesAr.length > 0 || evaluation.differencesAr.length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3">
                <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-2 flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5 text-rose-500" />
                  <span>نقاط التطابق والتشابه</span>
                </h4>
                {evaluation.similaritiesAr.length === 0 ? (
                  <p className="text-xs text-slate-500">لا توجد نقاط تطابق جوهرية</p>
                ) : (
                  <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300">
                    {evaluation.similaritiesAr.map((item, idx) => (
                      <li key={idx}>• {item}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3">
                <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-2 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                  <span>الاختلافات المكتشفة</span>
                </h4>
                {evaluation.differencesAr.length === 0 ? (
                  <p className="text-xs text-slate-500">لا توجد اختلافات جوهرية مبررة للتفريق</p>
                ) : (
                  <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300">
                    {evaluation.differencesAr.map((item, idx) => (
                      <li key={idx}>• {item}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {/* Side-by-Side Comparison Table */}
          {evaluation.comparisonRows.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="flex items-center justify-between px-3.5 py-2.5 bg-slate-100 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                  <GitCompare className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  <span>مقارنة تفصيلية: الدواء المسجل مسبقاً مقابل الإدخال الجديد</span>
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/40 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                      <th className="py-2 px-3 font-semibold w-1/5">الحقل</th>
                      <th className="py-2 px-3 font-semibold w-1/3">الدواء الموجود في القاعدة</th>
                      <th className="py-2 px-3 font-semibold w-1/3">الدواء الجديد (قيد الإدخال)</th>
                      <th className="py-2 px-3 font-semibold text-center w-20">التقييم</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {evaluation.comparisonRows.map((row) => (
                      <tr
                        key={row.fieldKey}
                        className={
                          row.status === 'match'
                            ? 'bg-rose-50/35 dark:bg-rose-950/10'
                            : row.status === 'different'
                              ? 'bg-emerald-50/25 dark:bg-emerald-950/10'
                              : ''
                        }
                      >
                        <td className="py-2 px-3 font-semibold text-slate-700 dark:text-slate-200">
                          {row.labelAr}
                        </td>
                        <td className="py-2 px-3 text-slate-800 dark:text-slate-100 break-words">
                          {row.existingValue}
                        </td>
                        <td className="py-2 px-3 text-slate-800 dark:text-slate-100 break-words">
                          {row.candidateValue}
                        </td>
                        <td className="py-2 px-3 text-center whitespace-nowrap">
                          {renderCellStatusLabel(row.status)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/90">
          {isCrossCategory && matched?.id && onCloneToCategory ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onCloneToCategory(matched.id, targetCategoryId ?? null)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white px-4 py-2 text-xs font-bold shadow-sm transition-colors"
                >
                  {cloning ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {cloning
                      ? 'جاري نسخ ملف الدواء...'
                      : 'نسخ ملف الدواء كاملاً ومستقلاً إلى التصنيف الجديد'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <span>إلغاء العملية</span>
                </button>
              </div>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onOpenExistingDrug(matched.id)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40 transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>فتح النسخة الحالية</span>
              </button>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {matched?.id && (
                  <button
                    type="button"
                    onClick={() => onOpenExistingDrug(matched.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white px-4 py-2 text-xs font-bold shadow-sm transition-colors whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>فتح الدواء الموجود</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <span>إلغاء الإدخال</span>
                </button>
              </div>

              {!isBlocked && evaluation.canProceedWithConfirmation && onConfirmProceed && (
                <button
                  type="button"
                  disabled={confirmingSave}
                  onClick={onConfirmProceed}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white px-4 py-2 text-xs font-bold shadow-sm transition-colors whitespace-nowrap"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{confirmingSave ? 'جاري الحفظ...' : 'راجعت الفروق — احفظ كصنف مستقل'}</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, CheckCheck, Info, Link2, Loader2, X } from 'lucide-react';
import type { LegacyLinkedCategoryGroupAudit } from '../utils/multiCategoryDrug';
import { activateLegacyCategoryLinks } from '../db/database';

interface LegacyCategoryLinksReviewModalProps {
  open: boolean;
  groups: LegacyLinkedCategoryGroupAudit[];
  onClose: () => void;
  onActivated: (activatedGroupsCount: number) => Promise<void> | void;
}

function getDrugDisplayName(drug: {
  genericName?: string;
  brandName?: string;
  strength?: string;
}): string {
  const generic = (drug.genericName || '').trim();
  const brand = (drug.brandName || '').trim();
  const strength = (drug.strength || '').trim();
  const main =
    generic && brand && brand.toLowerCase() !== generic.toLowerCase()
      ? `${generic} (${brand})`
      : generic || brand || 'دواء بدون اسم';
  return strength ? `${main} · ${strength}` : main;
}

export const LegacyCategoryLinksReviewModal: React.FC<LegacyCategoryLinksReviewModalProps> = ({
  open,
  groups,
  onClose,
  onActivated,
}) => {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setBusyKey(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyKey) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busyKey, onClose]);

  if (!open || groups.length === 0) return null;

  const isBusy = busyKey !== null;

  const handleActivateSingle = async (group: LegacyLinkedCategoryGroupAudit) => {
    if (isBusy) return;
    setBusyKey(group.groupKey);
    setError('');
    try {
      const res = await activateLegacyCategoryLinks([
        {
          categoryIds: group.categories.map((c) => c.id),
          linkGroupId: group.groupId,
        },
      ]);
      await onActivated(res.activatedGroupsCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تفعيل الربط المستمر لهذه المجموعة.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleActivateAll = async () => {
    if (isBusy) return;
    setBusyKey('__ALL__');
    setError('');
    try {
      const res = await activateLegacyCategoryLinks(
        groups.map((g) => ({
          categoryIds: g.categories.map((c) => c.id),
          linkGroupId: g.groupId,
        }))
      );
      await onActivated(res.activatedGroupsCount);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تفعيل الربط المستمر لجميع المجموعات.');
    } finally {
      setBusyKey(null);
    }
  };

  const modal = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-3 sm:p-4"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="legacy-category-links-review-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) onClose();
      }}
    >
      <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
        {/* Header */}
        <div className="px-4 py-3.5 sm:px-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <Link2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="legacy-category-links-review-title"
                className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-snug"
              >
                مراجعة التصنيفات المرتبطة سابقاً
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                تم اكتشاف {groups.length} {groups.length === 1 ? 'مجموعة' : 'مجموعات'} تحتوي على فروقات في الأدوية قبل تفعيل الربط المستمر.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto overscroll-contain flex-1 min-h-0">
          <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/80 dark:bg-sky-950/35 p-3 text-xs text-sky-950 dark:text-sky-100 leading-relaxed flex items-start gap-2">
            <Info className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
            <div>
              <strong>لن يتم حذف أي دواء أو صورة أو ملاحظة.</strong> عند تفعيل الربط المستمر، ستظهر الأدوية الموضحة أدناه تلقائياً في التصنيفات المقابلة باستخدام نفس ملف الدواء الواحد، وستبقى أسماء التصنيفات ووصفها وترتيبها مستقلة تماماً.
            </div>
          </div>

          <div className="space-y-3">
            {groups.map((group) => {
              const groupBusy = busyKey === group.groupKey;
              return (
                <div
                  key={group.groupKey}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-3.5 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-[11px] font-medium text-sky-700 dark:text-sky-300">
                        {group.reasonAr}
                      </div>
                      <ul className="space-y-1">
                        {group.categoryPaths.map((cp) => (
                          <li
                            key={cp.category.id}
                            className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 break-words"
                          >
                            <Link2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                            <span dir="auto">{cp.pathLabel}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleActivateSingle(group)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-semibold shrink-0 whitespace-nowrap"
                    >
                      {groupBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      <span>تفعيل هذه المجموعة</span>
                    </button>
                  </div>

                  {/* Exact additions per category */}
                  {group.additionsByCategory.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                      <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        الأدوية التي ستظهر تلقائياً عند التوحيد ({group.totalMissingCount}):
                      </div>
                      <div className="space-y-2">
                        {group.additionsByCategory.map((entry) => (
                          <div
                            key={entry.category.id}
                            className="rounded-lg border border-sky-200/80 dark:border-sky-900/70 bg-white dark:bg-slate-900 p-2.5 space-y-1.5"
                          >
                            <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 break-words">
                              سيُضاف إلى «<span dir="auto">{entry.pathLabel}</span>» ({entry.missingDrugs.length}):
                            </div>
                            <ul className="space-y-1 max-h-40 overflow-y-auto pr-1">
                              {entry.missingDrugs.map((drug) => (
                                <li
                                  key={drug.id}
                                  dir="auto"
                                  className="text-[11px] text-slate-700 dark:text-slate-300 flex items-start gap-1.5"
                                >
                                  <span className="text-sky-600 dark:text-sky-400 font-bold shrink-0">
                                    +
                                  </span>
                                  <span className="break-words [overflow-wrap:anywhere]">
                                    {getDrugDisplayName(drug)}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700 dark:text-rose-300 leading-relaxed"
            >
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 sm:px-5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-end gap-2 shrink-0 bg-slate-50/60 dark:bg-slate-900/80">
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            لاحقاً
          </button>

          {groups.length > 1 && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleActivateAll()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-bold"
            >
              {busyKey === '__ALL__' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCheck className="w-3.5 h-3.5" />
              )}
              <span>تفعيل الربط المستمر للكل</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
};

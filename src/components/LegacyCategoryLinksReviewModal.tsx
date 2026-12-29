import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Info, Link2, Loader2, Search, Unlink, X } from 'lucide-react';
import type { LegacyLinkedCategoryGroupAudit } from '../utils/multiCategoryDrug';
import {
  linkMultipleDrugsToCategory,
  unlinkCategoryFromLinkGroup,
} from '../db/database';
import {
  buildHighlightSegments,
  normalizeCategorySearchText,
  tokenizeCategoryQuery,
  type HighlightSegment,
} from '../utils/cloneCategorySearch';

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

const HighlightedText: React.FC<{ segments: HighlightSegment[] }> = ({ segments }) => (
  <>
    {segments.map((seg, idx) =>
      seg.highlighted ? (
        <mark
          key={idx}
          className="bg-yellow-300 text-slate-950 dark:bg-yellow-300 dark:text-slate-950 rounded-[2px] px-0 mx-0"
        >
          {seg.text}
        </mark>
      ) : (
        <React.Fragment key={idx}>{seg.text}</React.Fragment>
      )
    )}
  </>
);

export const LegacyCategoryLinksReviewModal: React.FC<LegacyCategoryLinksReviewModalProps> = ({
  open,
  groups,
  onClose,
  onActivated,
}) => {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  // Selected drug IDs per `${groupKey}::${targetCategoryId}` — default EMPTY (zero auto-selection)
  const [selectionByTarget, setSelectionByTarget] = useState<Record<string, Set<string>>>({});

  useEffect(() => {
    if (!open) return;
    setError('');
    setStatusMsg('');
    setBusyKey(null);
    setSearchQuery('');
    setSelectionByTarget({});
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyKey) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busyKey, onClose]);

  const queryTokens = useMemo(() => tokenizeCategoryQuery(searchQuery), [searchQuery]);
  const normalizedQuery = useMemo(() => normalizeCategorySearchText(searchQuery), [searchQuery]);

  if (!open || groups.length === 0) return null;

  const isBusy = busyKey !== null;

  const getTargetKey = (groupKey: string, categoryId: string) => `${groupKey}::${categoryId}`;

  const getSelectedSet = (targetKey: string): Set<string> =>
    selectionByTarget[targetKey] || new Set<string>();

  const toggleDrug = (targetKey: string, drugId: string) => {
    setSelectionByTarget((prev) => {
      const nextSet = new Set(prev[targetKey] || []);
      if (nextSet.has(drugId)) nextSet.delete(drugId);
      else nextSet.add(drugId);
      return { ...prev, [targetKey]: nextSet };
    });
  };

  const selectAllForTarget = (targetKey: string, drugIds: string[]) => {
    setSelectionByTarget((prev) => {
      const nextSet = new Set(prev[targetKey] || []);
      drugIds.forEach((id) => nextSet.add(id));
      return { ...prev, [targetKey]: nextSet };
    });
  };

  const clearSelectionForTarget = (targetKey: string) => {
    setSelectionByTarget((prev) => ({ ...prev, [targetKey]: new Set<string>() }));
  };

  const handleLinkSelectedDrugs = async (
    targetKey: string,
    targetCategoryId: string,
    targetPathLabel: string
  ) => {
    const chosenIds = Array.from(getSelectedSet(targetKey));
    if (isBusy || chosenIds.length === 0) return;
    setBusyKey(targetKey);
    setError('');
    setStatusMsg('');
    try {
      const res = await linkMultipleDrugsToCategory(chosenIds, targetCategoryId);
      clearSelectionForTarget(targetKey);
      setStatusMsg(
        `تم ربط ${res.linkedCount} دواء مختار فقط بتصنيف «${targetPathLabel}» دون تكرار أي ملف أو صورة.`
      );
      await onActivated(res.linkedCount);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'تعذر ربط الأدوية المختارة بهذا التصنيف.'
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleDisconnectLegacyGroup = async (group: LegacyLinkedCategoryGroupAudit) => {
    if (isBusy) return;
    setBusyKey(`disconnect::${group.groupKey}`);
    setError('');
    setStatusMsg('');
    try {
      for (const cat of group.categories) {
        await unlinkCategoryFromLinkGroup(cat.id);
      }
      setStatusMsg(
        'تم فصل ربط التصنيفات القديم بنجاح مع بقاء جميع الأدوية وروابطها الفردية وصورها محفوظة بالكامل.'
      );
      await onActivated(0);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر فصل ربط هذه المجموعة القديمة.'
      );
    } finally {
      setBusyKey(null);
    }
  };

  const filterDrugs = <
    T extends { id: string; genericName?: string; brandName?: string; strength?: string }
  >(
    list: T[]
  ): T[] => {
    if (!normalizedQuery) return list;
    return list.filter((drug) => {
      const label = normalizeCategorySearchText(getDrugDisplayName(drug));
      return queryTokens.every((token) => label.includes(token));
    });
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
                مراجعة الروابط السابقة بشكل انتقائي
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                تم اكتشاف {groups.length} {groups.length === 1 ? 'مجموعة' : 'مجموعات'} مرتبطة بالنظام القديم. اختر بنفسك الأدوية التي تريد ربطها فقط — لن يتم نقل أو حذف أي دواء تلقائياً.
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
              <strong>لن يتم حذف أي دواء أو صورة أو رابط قبل موافقتك.</strong>{' '}
              أصبح ربط التصنيفات مستقلاً عن ربط الأدوية. حدّد الأدوية المطلوبة فقط واضغط «تأكيد ربط الأدوية المحددة»، أو اضغط «فصل الربط القديم» لإنهاء الربط الجماعي السابق مع بقاء جميع الأدوية وروابطها الفردية محفوظة.
            </div>
          </div>

          {/* Search box */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث عن دواء بالعربي أو الإنجليزي..."
              className="w-full pr-9 pl-9 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/40"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="p-1 rounded text-slate-400 hover:text-slate-600 absolute left-2 top-1/2 -translate-y-1/2"
                aria-label="مسح البحث"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {statusMsg && (
            <div
              role="status"
              className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/90 dark:bg-emerald-950/40 p-3 text-xs text-emerald-800 dark:text-emerald-200 leading-relaxed"
            >
              {statusMsg}
            </div>
          )}

          <div className="space-y-3">
            {groups.map((group) => {
              const disconnectBusy = busyKey === `disconnect::${group.groupKey}`;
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

                    {group.groupId && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDisconnectLegacyGroup(group)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 disabled:opacity-50 text-amber-900 dark:text-amber-200 text-xs font-semibold shrink-0 whitespace-nowrap"
                        title="إزالة رابط المجموعة الجماعية فقط مع الإبقاء على كل الأدوية والروابط الفردية"
                      >
                        {disconnectBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Unlink className="w-3.5 h-3.5" />
                        )}
                        <span>فصل الربط القديم</span>
                      </button>
                    )}
                  </div>

                  {/* Selective per-target drug picker */}
                  {group.additionsByCategory.length > 0 && (
                    <div className="space-y-2.5 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                      <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        اختر الأدوية التي ترغب في ربطها يدوياً لكل تصنيف (جميع الخيارات غير محددة افتراضياً):
                      </div>

                      <div className="space-y-2.5">
                        {group.additionsByCategory.map((entry) => {
                          const targetKey = getTargetKey(group.groupKey, entry.category.id);
                          const selectedSet = getSelectedSet(targetKey);
                          const filteredMissing = filterDrugs(entry.missingDrugs);
                          const filteredIds = filteredMissing.map((d) => d.id);
                          const targetBusy = busyKey === targetKey;

                          return (
                            <div
                              key={entry.category.id}
                              className="rounded-lg border border-sky-200/80 dark:border-sky-900/70 bg-white dark:bg-slate-900 p-2.5 space-y-2"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 break-words">
                                  ربط أدوية مختارة إلى «<span dir="auto">{entry.pathLabel}</span>»{' '}
                                  <span className="text-sky-700 dark:text-sky-300 tabular-nums">
                                    (محدد: {selectedSet.size} من {entry.missingDrugs.length})
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    disabled={isBusy || filteredIds.length === 0}
                                    onClick={() => selectAllForTarget(targetKey, filteredIds)}
                                    className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[10px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                                  >
                                    تحديد الكل
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy || selectedSet.size === 0}
                                    onClick={() => clearSelectionForTarget(targetKey)}
                                    className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[10px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                                  >
                                    إلغاء التحديد
                                  </button>
                                </div>
                              </div>

                              {filteredMissing.length === 0 ? (
                                <p className="text-[11px] text-slate-400 py-2 text-center">
                                  لا توجد أدوية مطابقة لعبارة البحث في هذا التصنيف.
                                </p>
                              ) : (
                                <ul className="space-y-1 max-h-44 overflow-y-auto pr-1">
                                  {filteredMissing.map((drug) => {
                                    const label = getDrugDisplayName(drug);
                                    const checked = selectedSet.has(drug.id);
                                    const segments = buildHighlightSegments(label, queryTokens);
                                    return (
                                      <li key={drug.id}>
                                        <label
                                          className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] cursor-pointer transition-colors ${
                                            checked
                                              ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-950 dark:text-sky-100 border border-sky-200 dark:border-sky-800'
                                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-300 border border-transparent'
                                          }`}
                                        >
                                          <input
                                            type="checkbox"
                                            checked={checked}
                                            disabled={isBusy}
                                            onChange={() => toggleDrug(targetKey, drug.id)}
                                            className="rounded border-slate-300 text-sky-600 focus:ring-sky-500 shrink-0"
                                          />
                                          <span
                                            dir="auto"
                                            className="break-words [overflow-wrap:anywhere] flex-1"
                                          >
                                            <HighlightedText segments={segments} />
                                          </span>
                                        </label>
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}

                              <div className="flex justify-end pt-1">
                                <button
                                  type="button"
                                  disabled={isBusy || selectedSet.size === 0}
                                  onClick={() =>
                                    void handleLinkSelectedDrugs(
                                      targetKey,
                                      entry.category.id,
                                      entry.pathLabel
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-45 text-white text-[11px] font-bold"
                                >
                                  {targetBusy ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Check className="w-3.5 h-3.5" />
                                  )}
                                  <span>
                                    تأكيد ربط الأدوية المحددة ({selectedSet.size})
                                  </span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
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
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
};

import React, { useState } from 'react';
import { ArrowUpLeft, ChevronDown, ChevronUp, Info, Link2, Unlink } from 'lucide-react';
import type { Category, Drug, DrugFull } from '../types/pharmacology';
import { getOtherCategoryCopies } from '../utils/multiCategoryDrug';

interface CrossCategoryNoticeProps {
  drug: Pick<Drug, 'id' | 'categoryId' | 'categoryGroupId' | 'linkedCategoryIds'> &
    Partial<Pick<Drug, 'brandName' | 'genericName' | 'strength' | 'dosageForm'>>;
  allDrugs: DrugFull[];
  categories: Category[];
  /** Currently viewed category ID (excluded from the notice so only OTHER categories appear). Defaults to drug.categoryId. */
  currentCategoryId?: string | null;
  onOpenDrug?: (drugId: string) => void;
  onOpenCategory?: (categoryId: string) => void;
  /** Optional handler to unlink a secondary/linked category directly from this notice. */
  onUnlinkCategory?: (categoryId: string, pathLabel: string) => void;
  compact?: boolean;
  className?: string;
}

const COLLAPSED_VISIBLE_LIMIT = 2;

/**
 * Permanent blue informational notice displayed inside/beside the drug card and drug file
 * whenever the drug exists in more than one category (via lightweight single-record links
 * or legacy independent copies). Intentionally calm blue so it never mixes with clinical warnings.
 */
const CrossCategoryNoticeInner: React.FC<CrossCategoryNoticeProps> = ({
  drug,
  allDrugs,
  categories,
  currentCategoryId,
  onOpenDrug,
  onOpenCategory,
  onUnlinkCategory,
  compact = false,
  className = '',
}) => {
  const [expanded, setExpanded] = useState(false);

  const otherCategories = React.useMemo(
    () => getOtherCategoryCopies(drug, allDrugs, categories, currentCategoryId),
    [drug, allDrugs, categories, currentCategoryId]
  );

  if (otherCategories.length === 0) return null;

  const canCollapse = otherCategories.length > COLLAPSED_VISIBLE_LIMIT;
  const visibleItems =
    canCollapse && !expanded
      ? otherCategories.slice(0, COLLAPSED_VISIBLE_LIMIT)
      : otherCategories;
  const hiddenCount = otherCategories.length - visibleItems.length;

  const handleNavigate = (
    e: React.MouseEvent,
    entry: (typeof otherCategories)[number]
  ) => {
    e.stopPropagation();
    if (entry.categoryId && onOpenCategory) {
      onOpenCategory(entry.categoryId);
    } else if (onOpenDrug) {
      onOpenDrug(entry.drugId);
    }
  };

  return (
    <aside
      role="note"
      aria-label="تصنيفات أخرى يوجد فيها هذا الدواء"
      dir="rtl"
      onClick={(e) => e.stopPropagation()}
      className={`rounded-xl border border-sky-200 dark:border-sky-800/80 bg-sky-50/95 dark:bg-sky-950/45 text-sky-950 dark:text-sky-100 ${
        compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2.5 text-xs'
      } ${className}`}
    >
      <div className="flex items-start gap-2 min-w-0">
        {otherCategories.some((c) => c.isLinkedSameRecord) ? (
          <Link2
            className={`${compact ? 'w-3.5 h-3.5 mt-0.5' : 'w-4 h-4 mt-0.5'} text-sky-600 dark:text-sky-400 shrink-0`}
            aria-hidden="true"
          />
        ) : (
          <Info
            className={`${compact ? 'w-3.5 h-3.5 mt-0.5' : 'w-4 h-4 mt-0.5'} text-sky-600 dark:text-sky-400 shrink-0`}
            aria-hidden="true"
          />
        )}

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="font-semibold text-sky-900 dark:text-sky-200 leading-snug">
              موجود أيضاً في تصنيف:
            </span>
            {canCollapse && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpanded((prev) => !prev);
                }}
                className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300 hover:underline shrink-0 cursor-pointer"
              >
                {expanded ? (
                  <>
                    <span>طيّ</span>
                    <ChevronUp className="w-3 h-3" />
                  </>
                ) : (
                  <>
                    <span>عرض الكل (+{hiddenCount})</span>
                    <ChevronDown className="w-3 h-3" />
                  </>
                )}
              </button>
            )}
          </div>

          <ul className={compact ? 'space-y-0.5' : 'space-y-1'}>
            {visibleItems.map((entry) => {
              const key = `${entry.drugId}-${entry.categoryId || 'unassigned'}`;
              const isClickable = Boolean((entry.categoryId && onOpenCategory) || onOpenDrug);

              return (
                <li
                  key={key}
                  className="flex items-start justify-between gap-2 min-w-0"
                >
                  <div className="min-w-0 flex-1">
                    {isClickable ? (
                      <button
                        type="button"
                        onClick={(e) => handleNavigate(e, entry)}
                        className="inline-flex items-center gap-1 max-w-full text-right font-medium text-sky-800 dark:text-sky-300 hover:text-sky-950 dark:hover:text-sky-100 underline decoration-sky-300 dark:decoration-sky-700 underline-offset-2 transition-colors cursor-pointer"
                        title={
                          entry.isLinkedSameRecord
                            ? 'الانتقال مباشرة إلى هذا التصنيف'
                            : 'فتح النسخة المستقلة في هذا التصنيف'
                        }
                      >
                        <span dir="auto" className="break-words [overflow-wrap:anywhere]">
                          {entry.pathLabel}
                        </span>
                        <ArrowUpLeft className="w-3 h-3 shrink-0 opacity-75" aria-hidden="true" />
                      </button>
                    ) : (
                      <span
                        dir="auto"
                        className="font-medium text-sky-800 dark:text-sky-300 break-words [overflow-wrap:anywhere]"
                      >
                        {entry.pathLabel}
                      </span>
                    )}
                    {!entry.isLinkedSameRecord && !compact && (
                      <span className="mr-1.5 inline-block text-[10px] text-sky-700/80 dark:text-sky-300/75">
                        (نسخة قديمة مستقلة)
                      </span>
                    )}
                    {entry.isFromCategoryLink && !compact && (
                      <span className="mr-1.5 inline-block text-[10px] text-sky-700/80 dark:text-sky-300/75">
                        (مرتبط)
                      </span>
                    )}
                  </div>

                  {onUnlinkCategory && entry.isLinkedSameRecord && entry.categoryId && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUnlinkCategory(entry.categoryId!, entry.pathLabel);
                      }}
                      title="إزالة الدواء من هذا التصنيف فقط"
                      aria-label={`إزالة الدواء من ${entry.pathLabel} فقط`}
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md border border-sky-200 dark:border-sky-800 bg-white/80 dark:bg-slate-900/60 text-sky-700 dark:text-sky-300 hover:text-rose-700 hover:border-rose-300 dark:hover:text-rose-300 text-[10px] font-medium shrink-0 cursor-pointer transition-colors"
                    >
                      <Unlink className="w-2.5 h-2.5" />
                      <span>إزالة من هذا التصنيف</span>
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </aside>
  );
};

export const CrossCategoryNotice = React.memo(CrossCategoryNoticeInner);


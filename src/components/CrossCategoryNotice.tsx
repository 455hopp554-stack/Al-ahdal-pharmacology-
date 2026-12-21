import React from 'react';
import { ArrowUpLeft, Info } from 'lucide-react';
import type { Category, Drug, DrugFull } from '../types/pharmacology';
import { getOtherCategoryCopies } from '../utils/multiCategoryDrug';

interface CrossCategoryNoticeProps {
  drug: Pick<Drug, 'id' | 'categoryId' | 'categoryGroupId'>;
  allDrugs: DrugFull[];
  categories: Category[];
  onOpenDrug?: (drugId: string) => void;
  compact?: boolean;
  className?: string;
}

/**
 * Blue informational notice displayed beside/below the category hierarchy at the top
 * of a drug file when independent copies of the same drug exist in other categories.
 * Intentionally styled in calm blue so it never mixes with amber/red clinical warnings.
 */
const CrossCategoryNoticeInner: React.FC<CrossCategoryNoticeProps> = ({
  drug,
  allDrugs,
  categories,
  onOpenDrug,
  compact = false,
  className = '',
}) => {
  const otherCopies = React.useMemo(
    () => getOtherCategoryCopies(drug, allDrugs, categories),
    [drug, allDrugs, categories]
  );

  if (otherCopies.length === 0) return null;

  return (
    <aside
      role="note"
      aria-label="تصنيفات أخرى يوجد فيها هذا الدواء"
      dir="rtl"
      className={`rounded-xl border border-sky-200 dark:border-sky-800/80 bg-sky-50/90 dark:bg-sky-950/40 text-sky-950 dark:text-sky-100 ${
        compact ? 'px-2.5 py-2 text-[11px]' : 'px-3 py-2.5 text-xs'
      } ${className}`}
    >
      <div className="flex items-start gap-2 min-w-0">
        <Info
          className={`${compact ? 'w-3.5 h-3.5 mt-0.5' : 'w-4 h-4 mt-0.5'} text-sky-600 dark:text-sky-400 shrink-0`}
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="font-semibold text-sky-900 dark:text-sky-200 leading-snug">
            تنبيه: هذا الدواء موجود ومصنف أيضاً تحت:
          </div>
          {otherCopies.length === 1 ? (
            <div className="min-w-0">
              {onOpenDrug ? (
                <button
                  type="button"
                  onClick={() => onOpenDrug(otherCopies[0].drugId)}
                  className="inline-flex items-center gap-1 max-w-full text-right font-medium text-sky-800 dark:text-sky-300 hover:text-sky-950 dark:hover:text-sky-100 underline decoration-sky-300 dark:decoration-sky-700 underline-offset-2 transition-colors cursor-pointer"
                  title="فتح النسخة المستقلة في هذا التصنيف"
                >
                  <span dir="auto" className="break-words [overflow-wrap:anywhere]">
                    {otherCopies[0].pathLabel}
                  </span>
                  <ArrowUpLeft className="w-3 h-3 shrink-0 opacity-75" aria-hidden="true" />
                </button>
              ) : (
                <span
                  dir="auto"
                  className="font-medium text-sky-800 dark:text-sky-300 break-words [overflow-wrap:anywhere]"
                >
                  {otherCopies[0].pathLabel}
                </span>
              )}
            </div>
          ) : (
            <ul className="space-y-0.5 list-disc pr-4 marker:text-sky-500">
              {otherCopies.map((copy) => (
                <li key={copy.drugId} className="min-w-0">
                  {onOpenDrug ? (
                    <button
                      type="button"
                      onClick={() => onOpenDrug(copy.drugId)}
                      className="inline-flex items-center gap-1 max-w-full text-right font-medium text-sky-800 dark:text-sky-300 hover:text-sky-950 dark:hover:text-sky-100 underline decoration-sky-300 dark:decoration-sky-700 underline-offset-2 transition-colors cursor-pointer"
                      title="فتح النسخة المستقلة في هذا التصنيف"
                    >
                      <span dir="auto" className="break-words [overflow-wrap:anywhere]">
                        {copy.pathLabel}
                      </span>
                      <ArrowUpLeft className="w-3 h-3 shrink-0 opacity-75" aria-hidden="true" />
                    </button>
                  ) : (
                    <span
                      dir="auto"
                      className="font-medium text-sky-800 dark:text-sky-300 break-words [overflow-wrap:anywhere]"
                    >
                      {copy.pathLabel}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </aside>
  );
};

export const CrossCategoryNotice = React.memo(CrossCategoryNoticeInner);

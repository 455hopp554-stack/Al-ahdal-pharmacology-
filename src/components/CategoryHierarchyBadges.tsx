import React from 'react';
import { CornerDownLeft } from 'lucide-react';
import type { Category } from '../types/pharmacology';
import { getFiveLevelAncestry } from '../utils/categoriesTree';
import { CategoryIcon } from './CategoryIcon';

interface CategoryHierarchyBadgesProps {
  categoryId: string | null;
  categories: Category[];
  compact?: boolean;
  onSelectCategory?: (categoryId: string) => void;
}

/**
 * Displays the Visual Identity Hierarchy strictly separated:
 * - Main Category in its own standalone icon box
 * - Subcategory in its own standalone icon box visually nested under Main
 * - Deep Category (if present) in its own standalone icon box nested under Sub
 * - Finest Category (if present) in its own standalone icon box nested under Deep
 * - Detailed Categories (1 or more nested levels under Finest) in amber boxes
 */
const CategoryHierarchyBadgesInner: React.FC<CategoryHierarchyBadgesProps> = ({
  categoryId,
  categories,
  compact = false,
  onSelectCategory,
}) => {
  const { main, sub, deep, fine, detailChain } = getFiveLevelAncestry(categoryId, categories);

  if (!main) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
        غير مصنف
      </span>
    );
  }

  const renderTile = (
    cat: Category,
    levelLabel: string,
    toneClass: string,
    iconWrapClass: string
  ) => {
    const content = (
      <>
        <span
          className={`flex items-center justify-center rounded-md shrink-0 mt-0.5 ${
            compact ? 'w-5 h-5' : 'w-6 h-6'
          } ${iconWrapClass}`}
        >
          <CategoryIcon name={cat.icon} className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
        </span>
        <span className="min-w-0 flex-1 flex flex-wrap items-baseline gap-x-1 gap-y-0.5 text-right">
          {!compact && (
            <span className="text-[10px] opacity-75 font-semibold shrink-0">{levelLabel}:</span>
          )}
          <span
            dir="auto"
            className="font-semibold whitespace-normal break-words [overflow-wrap:anywhere] leading-snug"
          >
            {cat.nameAr || cat.nameEn}
          </span>
        </span>
      </>
    );

    if (onSelectCategory) {
      return (
        <button
          type="button"
          onClick={() => onSelectCategory(cat.id)}
          className={`inline-flex items-start gap-1.5 max-w-full min-w-0 text-right rounded-lg border transition-colors hover:brightness-95 ${
            compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'
          } ${toneClass}`}
          title={`${levelLabel}: ${cat.nameAr}${cat.nameEn ? ` (${cat.nameEn})` : ''}`}
        >
          {content}
        </button>
      );
    }

    return (
      <span
        className={`inline-flex items-start gap-1.5 max-w-full min-w-0 text-right rounded-lg border ${
          compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'
        } ${toneClass}`}
        title={`${levelLabel}: ${cat.nameAr}${cat.nameEn ? ` (${cat.nameEn})` : ''}`}
      >
        {content}
      </span>
    );
  };

  return (
    <div className="flex flex-col items-start gap-1.5 w-full max-w-full min-w-0">
      {/* Level 1: Main Category standalone icon */}
      <div className="max-w-full min-w-0">
        {renderTile(
          main,
          'رئيسي',
          'border-sky-200 dark:border-sky-800/80 bg-sky-50/90 dark:bg-sky-950/45 text-sky-900 dark:text-sky-200',
          'bg-sky-600 text-white dark:bg-sky-500'
        )}
      </div>

      {/* Level 2: Subcategory standalone icon visually nested under Main */}
      {sub && (
        <div className="flex items-start gap-1.5 pr-2 sm:pr-3 max-w-full min-w-0">
          <CornerDownLeft className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-1.5" aria-hidden="true" />
          {renderTile(
            sub,
            'فرعي',
            'border-indigo-200 dark:border-indigo-800/80 bg-indigo-50/90 dark:bg-indigo-950/45 text-indigo-900 dark:text-indigo-200',
            'bg-indigo-600 text-white dark:bg-indigo-500'
          )}
        </div>
      )}

      {/* Level 3: Deep Category standalone icon visually nested under Sub */}
      {deep && (
        <div className="flex items-start gap-1.5 pr-4 sm:pr-6 max-w-full min-w-0">
          <CornerDownLeft className="w-3.5 h-3.5 text-teal-500 shrink-0 mt-1.5" aria-hidden="true" />
          {renderTile(
            deep,
            'عميق',
            'border-teal-200 dark:border-teal-800/80 bg-teal-50/90 dark:bg-teal-950/45 text-teal-900 dark:text-teal-200',
            'bg-teal-600 text-white dark:bg-teal-500'
          )}
        </div>
      )}

      {/* Level 4: Finest Category standalone icon visually nested under Deep */}
      {fine && (
        <div className="flex items-start gap-1.5 pr-6 sm:pr-9 max-w-full min-w-0">
          <CornerDownLeft className="w-3.5 h-3.5 text-violet-500 shrink-0 mt-1.5" aria-hidden="true" />
          {renderTile(
            fine,
            'أدق',
            'border-violet-200 dark:border-violet-800/80 bg-violet-50/90 dark:bg-violet-950/45 text-violet-900 dark:text-violet-200',
            'bg-violet-600 text-white dark:bg-violet-500'
          )}
        </div>
      )}

      {/* Level 5+: Detailed Categories (1 or more nested levels under Finest) */}
      {detailChain.map((detailCat, idx) => (
        <div
          key={detailCat.id}
          className={`flex items-start gap-1.5 max-w-full min-w-0 ${
            idx === 0 ? 'pr-7 sm:pr-12' : idx === 1 ? 'pr-8 sm:pr-14' : 'pr-9 sm:pr-16'
          }`}
        >
          <CornerDownLeft className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-1.5" aria-hidden="true" />
          {renderTile(
            detailCat,
            'تفصيلي',
            'border-amber-200 dark:border-amber-800/80 bg-amber-50/90 dark:bg-amber-950/45 text-amber-900 dark:text-amber-200',
            'bg-amber-600 text-white dark:bg-amber-500'
          )}
        </div>
      ))}
    </div>
  );
};

export const CategoryHierarchyBadges = React.memo(CategoryHierarchyBadgesInner);

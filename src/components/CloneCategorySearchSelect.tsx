import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import type { Category } from '../types/pharmacology';
import {
  buildCloneCategorySearchItems,
  filterAndRankCloneCategories,
  type HighlightSegment,
} from '../utils/cloneCategorySearch';

interface CloneCategorySearchSelectProps {
  id?: string;
  availableCategories: Array<{ category: Category }>;
  allCategories: Category[];
  value: string;
  disabled?: boolean;
  onChange: (categoryId: string) => void;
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

/**
 * Searchable category picker used exclusively inside the "نسخ الدواء إلى تصنيف جديد" modal.
 * Keeps a sticky live search bar right at the top of the category list with tolerant
 * Arabic/English matching and yellow inline highlighting without mutating DB names or order.
 */
export const CloneCategorySearchSelect: React.FC<CloneCategorySearchSelectProps> = ({
  id = 'clone-target-category',
  availableCategories,
  allCategories,
  value,
  disabled = false,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const searchItems = useMemo(
    () => buildCloneCategorySearchItems(availableCategories, allCategories),
    [availableCategories, allCategories]
  );

  const selectedItem = useMemo(
    () => searchItems.find((entry) => entry.categoryId === value) || null,
    [searchItems, value]
  );

  const rankedItems = useMemo(
    () => filterAndRankCloneCategories(searchItems, query),
    [searchItems, query]
  );

  // Close list when clicking outside the picker container
  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [open]);

  // Reset search scroll to top whenever the query changes so closest matches are always visible
  useEffect(() => {
    if (open && listRef.current) {
      listRef.current.scrollTop = 0;
    }
  }, [query, open]);

  // Keep the open picker visible on mobile when the virtual keyboard pops up
  const handleSearchFocus = () => {
    window.setTimeout(() => {
      containerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 180);
  };

  const handleToggleOpen = () => {
    if (disabled) return;
    setOpen((prev) => {
      const next = !prev;
      if (next && listRef.current) {
        listRef.current.scrollTop = 0;
      }
      return next;
    });
  };

  const handleSelect = (categoryId: string) => {
    onChange(categoryId);
    setOpen(false);
  };

  const handleClearQuery = () => {
    setQuery('');
    searchInputRef.current?.focus();
  };

  const hasQuery = query.trim().length > 0;

  return (
    <div ref={containerRef} className="relative space-y-1.5" dir="rtl">
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={handleToggleOpen}
        className={`w-full px-3 py-2.5 rounded-xl border text-right text-xs transition-colors flex items-center justify-between gap-2 disabled:opacity-50 ${
          open
            ? 'border-sky-500 ring-2 ring-sky-500/30 bg-white dark:bg-slate-950'
            : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-slate-400 dark:hover:border-slate-600'
        }`}
      >
        <div className="min-w-0 flex-1">
          {selectedItem ? (
            <>
              <div className="font-semibold text-slate-900 dark:text-white leading-snug break-words">
                {selectedItem.pathLabel}
              </div>
              {selectedItem.pathLabelEn &&
                selectedItem.pathLabelEn.toLowerCase() !==
                  selectedItem.pathLabel.toLowerCase() && (
                  <div
                    dir="ltr"
                    className="text-[11px] text-slate-500 dark:text-slate-400 text-right truncate mt-0.5"
                  >
                    {selectedItem.pathLabelEn}
                  </div>
                )}
            </>
          ) : (
            <span className="text-slate-500 dark:text-slate-400">اختر التصنيف الجديد</span>
          )}
        </div>
        <ChevronDown
          className={`w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-sky-600 dark:text-sky-400' : ''
          }`}
        />
      </button>

      {open && (
        <div
          className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 shadow-lg overflow-hidden"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setOpen(false);
            }
          }}
        >
          {/* Sticky live search header directly at the top of the category list */}
          <div className="sticky top-0 z-10 bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 p-2">
            <div className="relative flex items-center">
              <Search
                className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute right-3 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onFocus={handleSearchFocus}
                placeholder="ابحث باسم التصنيف..."
                aria-label="ابحث باسم التصنيف"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                className="w-full pr-9 pl-9 py-2.5 sm:py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm sm:text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:bg-white dark:focus:bg-slate-950 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/25"
              />
              {query.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearQuery}
                  aria-label="مسح البحث"
                  title="مسح البحث"
                  className="absolute left-2 p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {hasQuery && (
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 px-1">
                <span>
                  {rankedItems.length === 0
                    ? '0 نتيجة مطابقة'
                    : rankedItems.length === 1
                      ? 'تصنيف واحد مطابق'
                      : rankedItems.length === 2
                        ? 'تصنيفان مطابقان'
                        : rankedItems.length <= 10
                          ? `${rankedItems.length} تصنيفات مطابقة`
                          : `${rankedItems.length} تصنيفاً مطابقاً`}
                </span>
                <button
                  type="button"
                  onClick={handleClearQuery}
                  className="text-sky-600 dark:text-sky-400 hover:underline font-semibold"
                >
                  عرض الكل
                </button>
              </div>
            )}
          </div>

          {/* Smooth scrollable category list */}
          <div
            ref={listRef}
            role="listbox"
            aria-labelledby={id}
            className="max-h-56 sm:max-h-64 overflow-y-auto overscroll-contain divide-y divide-slate-100 dark:divide-slate-800/70"
          >
            {rankedItems.length === 0 ? (
              <div className="px-4 py-7 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
                <p className="font-semibold text-slate-700 dark:text-slate-200">
                  لا توجد تصنيفات مطابقة لبحثك
                </p>
                <button
                  type="button"
                  onClick={handleClearQuery}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-semibold"
                >
                  <X className="w-3 h-3" />
                  <span>مسح البحث</span>
                </button>
              </div>
            ) : (
              rankedItems.map(({ item, pathSegments, enPathSegments }) => {
                const isSelected = item.categoryId === value;
                const showEn =
                  item.pathLabelEn &&
                  item.pathLabelEn.toLowerCase() !== item.pathLabel.toLowerCase();

                return (
                  <button
                    key={item.categoryId}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handleSelect(item.categoryId)}
                    className={`w-full px-3 py-2.5 text-right text-xs flex items-center justify-between gap-2 transition-colors ${
                      isSelected
                        ? 'bg-sky-50 dark:bg-sky-950/45 text-sky-950 dark:text-sky-100'
                        : 'bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-900'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="font-medium leading-relaxed break-words">
                        <HighlightedText segments={pathSegments} />
                      </div>
                      {showEn && (
                        <div
                          dir="ltr"
                          className="text-[11px] text-slate-500 dark:text-slate-400 text-right leading-snug break-words"
                        >
                          <HighlightedText segments={enPathSegments} />
                        </div>
                      )}
                    </div>
                    {isSelected && (
                      <Check className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

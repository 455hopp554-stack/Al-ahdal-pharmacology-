import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpLeft, CheckCircle2, FolderOpen, Star, X } from 'lucide-react';
import type { Category, Drug, DrugFull } from '../types/pharmacology';
import {
  getCategoryMultiCategoryBadgeData,
  getDrugMultiCategoryBadgeData,
  type MultiCategoryBadgeData,
  type MultiCategoryStarEntry,
} from '../utils/multiCategoryBadge';

interface BaseBadgeProps {
  categories: Category[];
  onOpenCategory?: (categoryId: string) => void;
  size?: 'sm' | 'md';
  className?: string;
}

interface DrugStarBadgeProps extends BaseBadgeProps {
  mode: 'drug';
  drug: Pick<Drug, 'id' | 'categoryId' | 'categoryGroupId' | 'linkedCategoryIds'> &
    Partial<Pick<Drug, 'brandName' | 'genericName' | 'strength' | 'dosageForm'>>;
  allDrugs?: DrugFull[];
  currentCategoryId?: string | null;
  onOpenDrug?: (drugId: string) => void;
}

interface CategoryStarBadgeProps extends BaseBadgeProps {
  mode: 'category';
  categoryId: string;
}

export type MultiCategoryStarBadgeProps = DrugStarBadgeProps | CategoryStarBadgeProps;

const POPOVER_WIDTH = 280;
const POPOVER_MAX_HEIGHT = 280;
const VIEWPORT_MARGIN = 10;
const HOVER_CLOSE_DELAY_MS = 140;

const MultiCategoryStarBadgeInner: React.FC<MultiCategoryStarBadgeProps> = (props) => {
  const { categories, onOpenCategory, size = 'sm', className = '' } = props;

  const categoryModeId = props.mode === 'category' ? props.categoryId : null;
  const drugModeRecord = props.mode === 'drug' ? props.drug : null;
  const drugModeAllDrugs = props.mode === 'drug' ? props.allDrugs : undefined;
  const drugModeCurrentCategoryId =
    props.mode === 'drug' ? props.currentCategoryId : undefined;

  const badgeData: MultiCategoryBadgeData | null = useMemo(() => {
    if (props.mode === 'category') {
      return getCategoryMultiCategoryBadgeData(categoryModeId, categories);
    }
    if (!drugModeRecord) return null;
    return getDrugMultiCategoryBadgeData(
      drugModeRecord,
      drugModeAllDrugs || [],
      categories,
      drugModeCurrentCategoryId
    );
  }, [
    props.mode,
    categoryModeId,
    drugModeRecord,
    drugModeAllDrugs,
    drugModeCurrentCategoryId,
    categories,
  ]);

  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; placement: 'top' | 'bottom' }>(
    { top: 0, left: 0, placement: 'bottom' }
  );

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const closePopover = useCallback(() => {
    clearCloseTimer();
    setOpen(false);
    setPinned(false);
  }, [clearCloseTimer]);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const actualWidth = Math.min(POPOVER_WIDTH, Math.max(200, vw - VIEWPORT_MARGIN * 2));
    const popHeight = Math.min(popoverRef.current?.offsetHeight || 200, POPOVER_MAX_HEIGHT);

    // Align right edge to trigger right edge (RTL-friendly), clamped inside viewport
    let left = rect.right - actualWidth;
    if (left < VIEWPORT_MARGIN) left = VIEWPORT_MARGIN;
    if (left + actualWidth > vw - VIEWPORT_MARGIN) {
      left = Math.max(VIEWPORT_MARGIN, vw - actualWidth - VIEWPORT_MARGIN);
    }

    const spaceBelow = vh - rect.bottom - VIEWPORT_MARGIN;
    const spaceAbove = rect.top - VIEWPORT_MARGIN;
    const placement: 'top' | 'bottom' =
      spaceBelow >= Math.min(popHeight, 150) || spaceBelow >= spaceAbove ? 'bottom' : 'top';

    const top =
      placement === 'bottom'
        ? Math.min(vh - VIEWPORT_MARGIN - 80, rect.bottom + 6)
        : Math.max(VIEWPORT_MARGIN, rect.top - popHeight - 6);

    setCoords({ top, left, placement });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const raf = window.requestAnimationFrame(updatePosition);
    return () => window.cancelAnimationFrame(raf);
  }, [open, updatePosition, badgeData?.totalCount]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      closePopover();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closePopover();
      }
    };

    const handleScroll = (e: Event) => {
      const target = e.target as Node | null;
      if (target && popoverRef.current?.contains(target)) return;
      closePopover();
    };

    const handleResize = () => updatePosition();

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [open, closePopover, updatePosition]);

  useEffect(() => () => clearCloseTimer(), [clearCloseTimer]);

  if (!badgeData) return null;

  const isCategoryMode = props.mode === 'category';
  const titleText = isCategoryMode
    ? 'مجموعة مرتبطة بأكثر من تصنيف'
    : 'مرتبط بأكثر من تصنيف';
  const ariaLabel = isCategoryMode
    ? `مرتبط بـ ${badgeData.totalCount} تصنيفات — اضغط لعرض التصنيفات الأخرى`
    : `دواء مرتبط بـ ${badgeData.totalCount} تصنيفات — اضغط لعرض التصنيفات`;

  const handleMouseEnter = () => {
    clearCloseTimer();
    setOpen(true);
  };

  const handleMouseLeave = () => {
    if (pinned) return;
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, HOVER_CLOSE_DELAY_MS);
  };

  const handleTriggerClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    clearCloseTimer();
    if (pinned && open) {
      closePopover();
    } else {
      setPinned(true);
      setOpen(true);
    }
  };

  const handleNavigate = (e: React.MouseEvent, entry: MultiCategoryStarEntry) => {
    e.preventDefault();
    e.stopPropagation();
    closePopover();
    if (entry.categoryId && onOpenCategory) {
      onOpenCategory(entry.categoryId);
      return;
    }
    if (props.mode === 'drug' && entry.drugId && props.onOpenDrug) {
      props.onOpenDrug(entry.drugId);
    }
  };

  const iconClasses =
    size === 'md'
      ? 'w-4 h-4 text-sky-500 dark:text-sky-400'
      : 'w-3.5 h-3.5 text-sky-500 dark:text-sky-400';

  const buttonClasses =
    size === 'md'
      ? 'inline-flex items-center justify-center flex-wrap gap-0.5 px-1 py-1 rounded-full hover:bg-sky-50 dark:hover:bg-sky-950/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 transition-colors shrink-0 cursor-pointer'
      : 'inline-flex items-center justify-center flex-wrap gap-0.5 px-0.5 py-0.5 rounded-full hover:bg-sky-50 dark:hover:bg-sky-950/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 transition-colors shrink-0 cursor-pointer';

  const canClickEntry = (entry: MultiCategoryStarEntry) =>
    Boolean(
      (entry.categoryId && onOpenCategory) ||
        (props.mode === 'drug' && entry.drugId && props.onOpenDrug)
    );

  const popoverWidth =
    typeof window !== 'undefined'
      ? Math.min(POPOVER_WIDTH, Math.max(200, window.innerWidth - VIEWPORT_MARGIN * 2))
      : POPOVER_WIDTH;

  const popoverContent =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={titleText}
            dir="rtl"
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            style={{ top: coords.top, left: coords.left, width: popoverWidth }}
            className="fixed z-[9999] rounded-xl border border-sky-200 dark:border-sky-800/90 bg-white dark:bg-slate-900 shadow-lg ring-1 ring-slate-900/5 dark:ring-white/5 overflow-hidden text-right"
          >
            {/* Header */}
            <div className="px-3 py-2 bg-sky-50/90 dark:bg-sky-950/50 border-b border-sky-100 dark:border-sky-900/70 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Star className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400 shrink-0" fill="currentColor" />
                <span className="text-[11px] font-bold text-sky-900 dark:text-sky-200 truncate">
                  {titleText}
                </span>
                <span className="px-1.5 py-0.5 rounded-full bg-sky-100 dark:bg-sky-900/70 text-[10px] font-bold tabular-nums text-sky-700 dark:text-sky-300 shrink-0">
                  {badgeData.totalCount}
                </span>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  closePopover();
                }}
                aria-label="إغلاق القائمة"
                className="p-0.5 rounded-md text-sky-700/70 dark:text-sky-300/70 hover:bg-sky-100 dark:hover:bg-sky-900/60 hover:text-sky-900 dark:hover:text-sky-100 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Category List */}
            <div className="p-2 max-h-[240px] overflow-y-auto space-y-1.5">
              {badgeData.currentEntry && (
                <div className="space-y-1">
                  <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 px-1 flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                    <span>التصنيف الحالي</span>
                  </div>
                  {canClickEntry(badgeData.currentEntry) ? (
                    <button
                      type="button"
                      onClick={(e) => handleNavigate(e, badgeData.currentEntry!)}
                      className="w-full text-right px-2.5 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/75 dark:bg-emerald-950/40 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/50 text-[11px] font-semibold text-emerald-900 dark:text-emerald-100 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                    >
                      <span dir="auto" className="min-w-0 flex-1 break-words leading-snug">
                        {badgeData.currentEntry.pathLabel}
                      </span>
                      <ArrowUpLeft className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    </button>
                  ) : (
                    <div className="w-full text-right px-2.5 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/75 dark:bg-emerald-950/40 text-[11px] font-semibold text-emerald-900 dark:text-emerald-100 break-words leading-snug">
                      <span dir="auto">{badgeData.currentEntry.pathLabel}</span>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-1">
                <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 px-1 pt-0.5 flex items-center gap-1">
                  <FolderOpen className="w-3 h-3 shrink-0" />
                  <span>
                    {isCategoryMode ? 'التصنيفات المرتبطة الأخرى' : 'موجود أيضاً في'} (
                    {badgeData.otherEntries.length})
                  </span>
                </div>
                <div className="space-y-1">
                  {badgeData.otherEntries.map((entry) => {
                    const clickable = canClickEntry(entry);
                    return clickable ? (
                      <button
                        key={entry.key}
                        type="button"
                        onClick={(e) => handleNavigate(e, entry)}
                        className="w-full text-right px-2.5 py-1.5 rounded-lg border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/60 hover:bg-sky-50 dark:hover:bg-sky-950/50 hover:border-sky-300 dark:hover:border-sky-700 text-[11px] font-medium text-slate-800 dark:text-slate-100 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                      >
                        <span dir="auto" className="min-w-0 flex-1 break-words leading-snug">
                          {entry.pathLabel}
                        </span>
                        <ArrowUpLeft className="w-3 h-3 text-sky-600 dark:text-sky-400 shrink-0" />
                      </button>
                    ) : (
                      <div
                        key={entry.key}
                        className="w-full text-right px-2.5 py-1.5 rounded-lg border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/60 text-[11px] font-medium text-slate-800 dark:text-slate-100 break-words leading-snug"
                      >
                        <span dir="auto">{entry.pathLabel}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={handleTriggerClick}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={`${titleText} (${badgeData.totalCount})`}
        className={`${buttonClasses} ${className}`.trim()}
      >
        {Array.from({ length: badgeData.totalCount }, (_, idx) => (
          <Star
            key={idx}
            className={iconClasses}
            fill="currentColor"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        ))}
      </button>
      {popoverContent}
    </>
  );
};

export const MultiCategoryStarBadge = React.memo(MultiCategoryStarBadgeInner);

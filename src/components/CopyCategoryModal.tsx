import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Ban,
  Check,
  Folder,
  FolderPlus,
  FolderTree,
  Link2,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import type { Category, DrugFull } from '../types/pharmacology';
import {
  buildCloneCategorySearchItems,
  filterAndRankCloneCategories,
  type HighlightSegment,
} from '../utils/cloneCategorySearch';
import { flattenCategoryTree, buildCategoryTree } from '../utils/categoriesTree';
import {
  buildCategoryPathLabel,
  getCategoryLinkGroupId,
  previewCategoryLinkDiff,
} from '../utils/multiCategoryDrug';
import {
  buildSuggestedCopyNames,
  collectOrderedCategorySubtree,
  findSiblingNameConflict,
  getForbiddenDestinationCategoryIds,
} from '../utils/categoryCopyPlanner';
import {
  linkCategorySubtreeToDestination,
  type CopyCategoryProgress,
  type CopyCategoryResult,
} from '../db/categoryCopy';
import { linkExistingCategories } from '../db/database';
import { CategoryIcon } from './CategoryIcon';

const ROOT_SENTINEL = '__ROOT__';

type LinkModalMode = 'create-new' | 'link-existing';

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

function formatDrugDiffLabel(drug: DrugFull): string {
  const generic = (drug.genericName || '').trim();
  const brand = (drug.brandName || '').trim();
  const strength = (drug.strength || '').trim();
  const main =
    generic && brand && brand.toLowerCase() !== generic.toLowerCase()
      ? `${generic} (${brand})`
      : generic || brand || 'دواء بدون اسم';
  return strength ? `${main} · ${strength}` : main;
}

interface CopyCategoryModalProps {
  open: boolean;
  sourceCategory: Category | null;
  categories: Category[];
  drugs?: DrugFull[];
  onClose: () => void;
  onCopied: (result: CopyCategoryResult) => Promise<void> | void;
  onLinkedExisting?: (memberCategoryIds: string[]) => Promise<void> | void;
}

/**
 * Unified modal for continuous bidirectional category linking:
 * 1. «إنشاء تصنيف مرتبط جديد»: creates a new category inside a destination and shares `linkGroupId`
 *    (subcategories are NOT auto-linked unless the user explicitly checks the box).
 * 2. «ربط بتصنيف موجود حالياً»: links the source category directly to an existing category with
 *    a full read-only preview of drugs that will appear in each category (zero deletions/duplications).
 */
export const CopyCategoryModal: React.FC<CopyCategoryModalProps> = ({
  open,
  sourceCategory,
  categories,
  drugs = [],
  onClose,
  onCopied,
  onLinkedExisting,
}) => {
  const [mode, setMode] = useState<LinkModalMode>('create-new');
  const [query, setQuery] = useState('');
  const [selectedDest, setSelectedDest] = useState<string>('');
  const [customNameAr, setCustomNameAr] = useState('');
  const [customNameEn, setCustomNameEn] = useState('');
  const [includeSubcategories, setIncludeSubcategories] = useState(false);
  const [copying, setCopying] = useState(false);
  const [progress, setProgress] = useState<CopyCategoryProgress | null>(null);
  const [error, setError] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const copyLockRef = useRef(false);

  // Reset transient modal state whenever opened for a new category
  useEffect(() => {
    if (!open || !sourceCategory) return;
    setMode('create-new');
    setQuery('');
    setSelectedDest('');
    setCustomNameAr(sourceCategory.nameAr || '');
    setCustomNameEn(sourceCategory.nameEn || '');
    setIncludeSubcategories(false);
    setCopying(false);
    setProgress(null);
    setError('');
    copyLockRef.current = false;
  }, [open, sourceCategory]);

  // Clear selection when switching tabs to avoid accidentally mixing root sentinel
  const handleSwitchMode = (nextMode: LinkModalMode) => {
    if (copying || nextMode === mode) return;
    setMode(nextMode);
    setSelectedDest('');
    setError('');
  };

  // Precompute forbidden destinations for create-new mode (self + descendants)
  const forbiddenCreateIds = useMemo(() => {
    if (!sourceCategory) return new Set<string>();
    return getForbiddenDestinationCategoryIds(sourceCategory.id, categories);
  }, [sourceCategory, categories]);

  const sourceLinkGroupId = useMemo(
    () => (sourceCategory ? getCategoryLinkGroupId(sourceCategory.id, categories) : null),
    [sourceCategory, categories]
  );

  const subtreeStats = useMemo(() => {
    if (!sourceCategory) return { totalCategories: 0, subcategoriesCount: 0 };
    const subtree = collectOrderedCategorySubtree(sourceCategory.id, categories);
    return {
      totalCategories: subtree.length,
      subcategoriesCount: Math.max(0, subtree.length - 1),
    };
  }, [sourceCategory, categories]);

  // Lightweight tree & search index using category names/paths ONLY (zero image/blob loading!)
  const orderedFlatTree = useMemo(() => {
    const tree = buildCategoryTree(categories, []);
    return flattenCategoryTree(tree);
  }, [categories]);

  const searchItems = useMemo(
    () =>
      buildCloneCategorySearchItems(
        orderedFlatTree.map(({ category }) => ({ category })),
        categories
      ),
    [orderedFlatTree, categories]
  );

  const depthById = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of orderedFlatTree) {
      map.set(entry.category.id, entry.depth);
    }
    return map;
  }, [orderedFlatTree]);

  const rankedItems = useMemo(
    () => filterAndRankCloneCategories(searchItems, query),
    [searchItems, query]
  );

  // Reset scroll to top on live query change
  useEffect(() => {
    if (open && listRef.current) {
      listRef.current.scrollTop = 0;
    }
  }, [query, open]);

  // Resolve target parentId (create-new mode)
  const hasDestinationSelected = selectedDest !== '';
  const targetParentId = selectedDest === ROOT_SENTINEL ? null : selectedDest || null;

  // Detect name collision in the selected destination (create-new mode)
  const originalSourceConflict = useMemo(() => {
    if (mode !== 'create-new' || !sourceCategory || !hasDestinationSelected) return null;
    if (targetParentId && forbiddenCreateIds.has(targetParentId)) return null;
    return findSiblingNameConflict(
      targetParentId,
      sourceCategory.nameAr || '',
      sourceCategory.nameEn || '',
      categories
    );
  }, [mode, sourceCategory, hasDestinationSelected, targetParentId, forbiddenCreateIds, categories]);

  // Auto-suggest non-conflicting names when user picks a colliding destination
  useEffect(() => {
    if (mode !== 'create-new' || !sourceCategory || !hasDestinationSelected) return;
    if (originalSourceConflict) {
      const suggested = buildSuggestedCopyNames(sourceCategory, targetParentId, categories);
      setCustomNameAr(suggested.nameAr);
      setCustomNameEn(suggested.nameEn);
    } else {
      setCustomNameAr(sourceCategory.nameAr || '');
      setCustomNameEn(sourceCategory.nameEn || '');
    }
  }, [mode, sourceCategory, hasDestinationSelected, targetParentId, originalSourceConflict, categories]);

  // Re-check whether the user's current edited name still conflicts
  const activeNameConflict = useMemo(() => {
    if (mode !== 'create-new' || !sourceCategory || !hasDestinationSelected) return null;
    if (targetParentId && forbiddenCreateIds.has(targetParentId)) return null;
    return findSiblingNameConflict(targetParentId, customNameAr, customNameEn, categories);
  }, [mode, sourceCategory, hasDestinationSelected, targetParentId, forbiddenCreateIds, customNameAr, customNameEn, categories]);

  // Live diff preview for link-existing mode
  const existingLinkPreview = useMemo(() => {
    if (mode !== 'link-existing' || !sourceCategory || !selectedDest || selectedDest === ROOT_SENTINEL) {
      return null;
    }
    return previewCategoryLinkDiff(sourceCategory.id, selectedDest, categories, drugs);
  }, [mode, sourceCategory, selectedDest, categories, drugs]);

  // Escape key closes modal when not actively busy
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !copying) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, copying, onClose]);

  if (!open || !sourceCategory) return null;

  const sourcePathLabel = buildCategoryPathLabel(sourceCategory.id, categories);
  const selectedDestLabel =
    selectedDest === ROOT_SENTINEL
      ? 'المستوى الرئيسي (تصنيف رئيسي مستقل)'
      : selectedDest
        ? buildCategoryPathLabel(selectedDest, categories)
        : '';

  const hasQuery = query.trim().length > 0;
  const isItemDisabled = (categoryId: string): { disabled: boolean; reason: string } => {
    if (mode === 'create-new') {
      if (forbiddenCreateIds.has(categoryId)) {
        return {
          disabled: true,
          reason:
            categoryId === sourceCategory.id
              ? 'التصنيف الأصلي نفسه (غير مسموح)'
              : 'تفرع داخل التصنيف الأصلي (غير مسموح)',
        };
      }
      return { disabled: false, reason: '' };
    }
    // link-existing mode
    if (categoryId === sourceCategory.id) {
      return { disabled: true, reason: 'التصنيف الأصلي نفسه' };
    }
    const targetGroupId = getCategoryLinkGroupId(categoryId, categories);
    if (sourceLinkGroupId && targetGroupId && sourceLinkGroupId === targetGroupId) {
      return { disabled: true, reason: 'مرتبط بهذا التصنيف بالفعل' };
    }
    return { disabled: false, reason: '' };
  };

  const isInvalidDest =
    mode === 'create-new'
      ? Boolean(targetParentId && forbiddenCreateIds.has(targetParentId))
      : !selectedDest ||
        selectedDest === ROOT_SENTINEL ||
        isItemDisabled(selectedDest).disabled ||
        Boolean(existingLinkPreview?.alreadySameGroup);

  const isNameEmpty = mode === 'create-new' && !customNameAr.trim() && !customNameEn.trim();
  const canConfirm =
    hasDestinationSelected &&
    !isInvalidDest &&
    !isNameEmpty &&
    (mode === 'link-existing' || !activeNameConflict) &&
    !copying;

  const handleClearQuery = () => {
    setQuery('');
    searchInputRef.current?.focus();
  };

  const handleConfirm = async () => {
    if (!canConfirm || copyLockRef.current) return;
    copyLockRef.current = true;
    setCopying(true);
    setError('');
    try {
      if (mode === 'create-new') {
        const result = await linkCategorySubtreeToDestination(
          sourceCategory.id,
          targetParentId,
          {
            newRootNameAr: customNameAr.trim(),
            newRootNameEn: customNameEn.trim(),
            includeSubcategories,
            onProgress: (p) => setProgress(p),
          }
        );
        await onCopied(result);
        onClose();
      } else {
        const res = await linkExistingCategories(sourceCategory.id, selectedDest);
        if (onLinkedExisting) {
          await onLinkedExisting(res.memberCategoryIds);
        } else {
          await onCopied({
            newRootCategoryId: selectedDest,
            copiedCategoriesCount: res.updatedCount,
            copiedDrugsCount: 0,
            copiedImagesCount: 0,
            copiedAttachmentsCount: 0,
            copiedAlternativesCount: 0,
          });
        }
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إتمام ربط التصنيف.');
    } finally {
      copyLockRef.current = false;
      setCopying(false);
    }
  };

  const modal = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-3 sm:p-4"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="copy-category-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !copying) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
        {/* Header */}
        <div className="px-4 py-3.5 sm:px-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <Link2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="copy-category-modal-title"
                className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-snug"
              >
                ربط التصنيف بتصنيف آخر
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug break-words">
                المصدر: <span className="font-semibold text-slate-700 dark:text-slate-200">{sourcePathLabel}</span>
                {mode === 'create-new' && subtreeStats.subcategoriesCount > 0 && includeSubcategories && (
                  <span> · يتضمن {subtreeStats.subcategoriesCount} تفرعاً داخلياً</span>
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={copying}
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-4 pt-3 sm:px-5 shrink-0">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/70">
            <button
              type="button"
              disabled={copying}
              onClick={() => handleSwitchMode('create-new')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                mode === 'create-new'
                  ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <FolderPlus className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">إنشاء تصنيف مرتبط جديد</span>
            </button>
            <button
              type="button"
              disabled={copying}
              onClick={() => handleSwitchMode('link-existing')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                mode === 'link-existing'
                  ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Link2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">ربط بتصنيف موجود حالياً</span>
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="p-4 sm:p-5 space-y-3.5 overflow-y-auto overscroll-contain flex-1 min-h-0">
          <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/75 dark:bg-sky-950/35 p-3 text-xs text-sky-950 dark:text-sky-100 leading-relaxed">
            {mode === 'create-new' ? (
              <>
                سيتم إنشاء <strong>تصنيف مستقل بالاسم والوصف والأيقونة والترتيب</strong> مع تفعيل{' '}
                <strong>ربط مستمر ومتبادل للمحتوى</strong>. عند إضافة أي دواء جديد إلى أي من التصنيفين سيظهر تلقائياً في الآخر فوراً بملف دواء واحد دون تكرار بيانات أو صور.
              </>
            ) : (
              <>
                سيتم تفعيل <strong>ربط مستمر ومتبادل للمحتوى</strong> بين التصنيفين المختارين (ويدعم ربط أكثر من تصنيفين في نفس المجموعة). ستبقى أسماء التصنيفات ووصفها وأيقوناتها وترتيبها مستقلة تماماً، ولن تُحذف أو تُكرر أي أدوية أو صور.
              </>
            )}
          </div>

          {/* Explicit opt-in for subcategories in create-new mode (unchecked by default) */}
          {mode === 'create-new' && subtreeStats.subcategoriesCount > 0 && (
            <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 px-3 py-2.5 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                disabled={copying}
                checked={includeSubcategories}
                onChange={(e) => setIncludeSubcategories(e.target.checked)}
                className="mt-0.5 accent-sky-600 shrink-0"
              />
              <span className="leading-relaxed">
                <strong>تضمين التصنيفات الفرعية داخل الربط المستمر</strong>{' '}
                <span className="text-slate-500 dark:text-slate-400">
                  ({subtreeStats.subcategoriesCount} تصنيف فرعي — غير مفعّل تلقائياً)
                </span>
              </span>
            </label>
          )}

          {/* Search box + tree / live results */}
          <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 overflow-hidden">
            {/* Sticky Live Search Bar */}
            <div className="sticky top-0 z-10 bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 p-2.5 space-y-1.5">
              <div className="relative flex items-center">
                <Search
                  className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute right-3 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  disabled={copying}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="ابحث باسم التصنيف أو المجموعة..."
                  aria-label="ابحث باسم التصنيف أو المجموعة"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  className="w-full pr-9 pl-9 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-950 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/25 disabled:opacity-50"
                />
                {query.length > 0 && (
                  <button
                    type="button"
                    disabled={copying}
                    onClick={handleClearQuery}
                    aria-label="مسح البحث"
                    title="مسح البحث"
                    className="absolute left-2 p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {hasQuery ? (
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 px-1">
                  <span>
                    {rankedItems.length === 0
                      ? 'لا توجد تصنيفات مطابقة'
                      : `${rankedItems.length} نتيجة مطابقة`}
                  </span>
                  <button
                    type="button"
                    onClick={handleClearQuery}
                    className="text-sky-600 dark:text-sky-400 hover:underline font-semibold"
                  >
                    إعادة عرض الشجرة
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 px-1">
                  <FolderTree className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  <span>
                    {mode === 'create-new'
                      ? 'اختر مكان إنشاء التصنيف المرتبط الجديد أو اكتب للبحث الفوري'
                      : 'اختر التصنيف الموجود المراد ربطه بشكل مستمر أو اكتب للبحث الفوري'}
                  </span>
                </div>
              )}
            </div>

            {/* List / Tree Body */}
            <div
              ref={listRef}
              role="listbox"
              aria-label="شجرة التصنيفات المتاحة للربط"
              className="max-h-64 overflow-y-auto overscroll-contain divide-y divide-slate-100 dark:divide-slate-800/70"
            >
              {/* Root level option (only in create-new mode when search is empty) */}
              {mode === 'create-new' && !hasQuery && (
                <button
                  type="button"
                  role="option"
                  disabled={copying}
                  aria-selected={selectedDest === ROOT_SENTINEL}
                  onClick={() => {
                    setSelectedDest(ROOT_SENTINEL);
                    setError('');
                  }}
                  className={`w-full px-3 py-2.5 text-right text-xs flex items-center justify-between gap-2 transition-colors ${
                    selectedDest === ROOT_SENTINEL
                      ? 'bg-sky-50 dark:bg-sky-950/45 text-sky-950 dark:text-sky-100'
                      : 'bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="w-6 h-6 rounded-lg bg-slate-800 dark:bg-slate-700 text-white flex items-center justify-center shrink-0">
                      <Folder className="w-3.5 h-3.5" />
                    </span>
                    <span className="font-semibold">المستوى الرئيسي (تصنيف رئيسي مستقل)</span>
                  </span>
                  {selectedDest === ROOT_SENTINEL && (
                    <Check className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                  )}
                </button>
              )}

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
                  const { disabled: isForbidden, reason: forbiddenReason } = isItemDisabled(item.categoryId);
                  const isSelected = item.categoryId === selectedDest && !isForbidden;
                  const depth = !hasQuery ? depthById.get(item.categoryId) || 0 : 0;
                  const showEn =
                    item.pathLabelEn &&
                    item.pathLabelEn.toLowerCase() !== item.pathLabel.toLowerCase();

                  const leafPrimary =
                    (item.leafNameAr || '').trim() || (item.leafNameEn || '').trim();
                  const levelTone =
                    depth === 0
                      ? 'bg-sky-600 text-white'
                      : depth === 1
                        ? 'bg-indigo-600 text-white'
                        : depth === 2
                          ? 'bg-teal-600 text-white'
                          : depth === 3
                            ? 'bg-violet-600 text-white'
                            : 'bg-amber-600 text-white';

                  const indentClass =
                    !hasQuery && depth > 0
                      ? depth === 1
                        ? 'pr-7'
                        : depth === 2
                          ? 'pr-11'
                          : depth === 3
                            ? 'pr-14'
                            : 'pr-16'
                      : 'pr-3';

                  return (
                    <button
                      key={item.categoryId}
                      type="button"
                      role="option"
                      disabled={copying || isForbidden}
                      aria-selected={isSelected}
                      aria-disabled={isForbidden}
                      onClick={() => {
                        if (isForbidden) return;
                        setSelectedDest(item.categoryId);
                        setError('');
                      }}
                      className={`w-full pl-3 ${indentClass} py-2.5 text-right text-xs flex items-center justify-between gap-2 transition-colors ${
                        isForbidden
                          ? 'bg-slate-50 dark:bg-slate-900/50 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                          : isSelected
                            ? 'bg-sky-50 dark:bg-sky-950/45 text-sky-950 dark:text-sky-100'
                            : 'bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-900'
                      }`}
                    >
                      <div className="flex items-start gap-2 min-w-0 flex-1">
                        {!hasQuery && (
                          <span
                            className={`w-5 h-5 mt-0.5 rounded-md flex items-center justify-center shrink-0 ${
                              isForbidden ? 'bg-slate-300 dark:bg-slate-700 text-slate-500' : levelTone
                            }`}
                          >
                            <CategoryIcon name={item.category.icon} className="w-3 h-3" />
                          </span>
                        )}
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="font-medium leading-relaxed break-words">
                            {hasQuery ? (
                              <HighlightedText segments={pathSegments} />
                            ) : (
                              <>
                                <span>{leafPrimary}</span>
                                {depth > 0 && (
                                  <span className="block text-[10px] font-normal text-slate-500 dark:text-slate-400">
                                    {item.pathLabel}
                                  </span>
                                )}
                              </>
                            )}
                          </div>
                          {showEn && hasQuery && (
                            <div
                              dir="ltr"
                              className="text-[11px] text-slate-500 dark:text-slate-400 text-right leading-snug break-words"
                            >
                              <HighlightedText segments={enPathSegments} />
                            </div>
                          )}
                          {isForbidden && forbiddenReason && (
                            <div className="inline-flex items-center gap-1 text-[10px] text-rose-600 dark:text-rose-400 font-medium">
                              <Ban className="w-3 h-3" />
                              <span>{forbiddenReason}</span>
                            </div>
                          )}
                        </div>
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

          {/* Selected Destination Summary & Conflict Rename Box (create-new mode) */}
          {mode === 'create-new' && hasDestinationSelected && !isInvalidDest && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/40 p-3 space-y-2.5 text-xs">
              <div className="flex items-start gap-2">
                <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <span className="text-slate-500 dark:text-slate-400">الوجهة المختارة: </span>
                  <span className="font-bold text-slate-900 dark:text-white break-words">
                    {selectedDestLabel}
                  </span>
                </div>
              </div>

              {(originalSourceConflict || activeNameConflict) && (
                <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-2.5 space-y-2">
                  <div className="flex items-start gap-1.5 text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="font-semibold leading-snug">
                      {activeNameConflict
                        ? 'الاسم الحالي مستخدم بالفعل في هذه الوجهة — اختر اسماً مختلفاً للتصنيف الجديد:'
                        : 'يوجد تصنيف بنفس الاسم داخل الوجهة، وتم اقتراح اسم للتصنيف الجديد (يمكنك تعديله):'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-semibold text-amber-900 dark:text-amber-300 mb-1">
                        الاسم بالعربية
                      </label>
                      <input
                        type="text"
                        disabled={copying}
                        value={customNameAr}
                        onChange={(e) => setCustomNameAr(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-amber-900 dark:text-amber-300 mb-1">
                        الاسم بالإنجليزية (اختياري)
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        disabled={copying}
                        value={customNameEn}
                        onChange={(e) => setCustomNameEn(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Live Diff Preview (link-existing mode) */}
          {mode === 'link-existing' && existingLinkPreview && !existingLinkPreview.alreadySameGroup && (
            <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/75 dark:bg-sky-950/35 p-3 space-y-2.5 text-xs">
              <div className="flex items-start gap-2">
                <Check className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                <div className="min-w-0 leading-relaxed">
                  <span className="text-slate-600 dark:text-slate-300">سيتم ربط مجموعة التصنيفات ({existingLinkPreview.combinedCategories.length}): </span>
                  <strong className="text-slate-900 dark:text-white break-words">
                    {existingLinkPreview.combinedCategories
                      .map((c) => c.nameAr || c.nameEn)
                      .join(' ↔ ')}
                  </strong>
                </div>
              </div>

              {existingLinkPreview.totalMissingCount === 0 ? (
                <p className="text-[11px] text-sky-900 dark:text-sky-200">
                  المحتوى متطابق حالياً بين التصنيفين — سيتم تفعيل المزامنة المستمرة مباشرة عند إضافة أي دواء جديد.
                </p>
              ) : (
                <div className="space-y-2 pt-1 border-t border-sky-200/80 dark:border-sky-800/70">
                  <div className="text-[11px] font-semibold text-sky-900 dark:text-sky-200">
                    معاينة الأدوية التي ستظهر تلقائياً (دون أي حذف أو تكرار):
                  </div>
                  {existingLinkPreview.additionsByCategory.map((entry) => (
                    <div
                      key={entry.category.id}
                      className="rounded-lg border border-sky-200/80 dark:border-sky-900 bg-white dark:bg-slate-900 p-2.5 space-y-1"
                    >
                      <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 break-words">
                        سيُضاف إلى «<span dir="auto">{entry.pathLabel}</span>» ({entry.missingDrugs.length}):
                      </div>
                      <ul className="space-y-0.5 max-h-32 overflow-y-auto pr-1">
                        {entry.missingDrugs.map((d) => (
                          <li
                            key={d.id}
                            dir="auto"
                            className="text-[11px] text-slate-700 dark:text-slate-300 flex items-start gap-1.5"
                          >
                            <span className="text-sky-600 dark:text-sky-400 font-bold shrink-0">+</span>
                            <span className="break-words [overflow-wrap:anywhere]">
                              {formatDrugDiffLabel(d)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Live Copy Progress */}
          {copying && progress && mode === 'create-new' && (
            <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/40 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-2 font-semibold text-sky-900 dark:text-sky-100 min-w-0">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-sky-600" />
                  <span className="truncate">{progress.messageAr}</span>
                </span>
                <span dir="ltr" className="font-mono font-bold text-sky-700 dark:text-sky-300 shrink-0">
                  {progress.percent}%
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-sky-200/70 dark:bg-sky-900/60 overflow-hidden">
                <div
                  className="h-full bg-sky-600 dark:bg-sky-400 transition-all duration-150"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700 dark:text-rose-300 leading-relaxed"
            >
              {error}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-3 sm:px-5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-end gap-2 shrink-0 bg-slate-50/60 dark:bg-slate-900/80">
          <button
            type="button"
            disabled={copying}
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            إلغاء
          </button>

          <button
            type="button"
            disabled={!canConfirm}
            onClick={() => void handleConfirm()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-bold transition-colors"
          >
            {copying ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Link2 className="w-3.5 h-3.5" />
            )}
            <span>
              {copying
                ? 'جارٍ الربط...'
                : mode === 'create-new'
                  ? 'تأكيد الربط المستمر'
                  : 'تأكيد الربط المستمر بين التصنيفين'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
};

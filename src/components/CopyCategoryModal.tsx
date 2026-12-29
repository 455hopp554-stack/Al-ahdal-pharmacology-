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
  buildHighlightSegments,
  filterAndRankCloneCategories,
  normalizeCategorySearchText,
  tokenizeCategoryQuery,
  type HighlightSegment,
} from '../utils/cloneCategorySearch';
import { flattenCategoryTree, buildCategoryTree } from '../utils/categoriesTree';
import {
  buildCategoryPathLabel,
  getAllDrugCategoryIds,
  getCategoryLinkGroupId,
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
import { linkExistingCategories, linkMultipleDrugsToCategory } from '../db/database';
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
  onLinkedExisting?: (
    memberCategoryIds: string[],
    linkedDrugCount?: number
  ) => Promise<void> | void;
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
  const [mode, setMode] = useState<LinkModalMode>('link-existing');
  const [query, setQuery] = useState('');
  const [selectedDest, setSelectedDest] = useState<string>('');
  const [customNameAr, setCustomNameAr] = useState('');
  const [customNameEn, setCustomNameEn] = useState('');
  const [includeSubcategories, setIncludeSubcategories] = useState(false);
  const [drugQuery, setDrugQuery] = useState('');
  const [selectedDrugIds, setSelectedDrugIds] = useState<Set<string>>(() => new Set());
  const [copying, setCopying] = useState(false);
  const [progress, setProgress] = useState<CopyCategoryProgress | null>(null);
  const [error, setError] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const copyLockRef = useRef(false);

  // Reset transient modal state whenever opened for a new category
  useEffect(() => {
    if (!open || !sourceCategory) return;
    setMode('link-existing');
    setQuery('');
    setSelectedDest('');
    setCustomNameAr(sourceCategory.nameAr || '');
    setCustomNameEn(sourceCategory.nameEn || '');
    setIncludeSubcategories(false);
    setDrugQuery('');
    setSelectedDrugIds(new Set());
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
    setDrugQuery('');
    setSelectedDrugIds(new Set());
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

  // Reset checked drugs when user changes destination so zero drugs are linked unexpectedly
  useEffect(() => {
    setSelectedDrugIds(new Set());
    setDrugQuery('');
  }, [selectedDest]);

  // Source category drugs (explicitly belonging to sourceCategory ONLY — never expanded via linkGroupId)
  const sourceCategoryDrugs = useMemo(() => {
    if (!sourceCategory) return [];
    const list = drugs.filter((d) => getAllDrugCategoryIds(d).includes(sourceCategory.id));
    return list.sort((a, b) =>
      (a.genericName || a.brandName || '').localeCompare(b.genericName || b.brandName || '', 'ar')
    );
  }, [sourceCategory, drugs]);

  const alreadyInTargetDrugIds = useMemo(() => {
    const set = new Set<string>();
    if (mode !== 'link-existing' || !selectedDest || selectedDest === ROOT_SENTINEL) return set;
    for (const d of sourceCategoryDrugs) {
      if (getAllDrugCategoryIds(d).includes(selectedDest)) {
        set.add(d.id);
      }
    }
    return set;
  }, [mode, selectedDest, sourceCategoryDrugs]);

  const drugSearchTokens = useMemo(() => tokenizeCategoryQuery(drugQuery), [drugQuery]);
  const filteredSourceDrugs = useMemo(() => {
    const normQ = normalizeCategorySearchText(drugQuery);
    if (!normQ || drugSearchTokens.length === 0) return sourceCategoryDrugs;
    return sourceCategoryDrugs.filter((d) => {
      const hay = normalizeCategorySearchText(
        [d.brandName, d.genericName, d.strength, d.dosageForm, d.manufacturer]
          .filter(Boolean)
          .join(' ')
      );
      return drugSearchTokens.every((t) => hay.includes(t));
    });
  }, [sourceCategoryDrugs, drugQuery, drugSearchTokens]);

  const selectableFilteredDrugIds = useMemo(
    () => filteredSourceDrugs.filter((d) => !alreadyInTargetDrugIds.has(d.id)).map((d) => d.id),
    [filteredSourceDrugs, alreadyInTargetDrugIds]
  );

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
    return { disabled: false, reason: '' };
  };

  const isInvalidDest =
    mode === 'create-new'
      ? Boolean(targetParentId && forbiddenCreateIds.has(targetParentId))
      : !selectedDest || selectedDest === ROOT_SENTINEL || selectedDest === sourceCategory.id;

  const isNameEmpty = mode === 'create-new' && !customNameAr.trim() && !customNameEn.trim();
  const canConfirm =
    hasDestinationSelected &&
    !isInvalidDest &&
    !isNameEmpty &&
    (mode === 'link-existing' || !activeNameConflict) &&
    (mode === 'link-existing' ? selectedDrugIds.size > 0 : true) &&
    !copying;

  const handleClearQuery = () => {
    setQuery('');
    searchInputRef.current?.focus();
  };

  const toggleDrugCheck = (drugId: string) => {
    if (copying || alreadyInTargetDrugIds.has(drugId)) return;
    setSelectedDrugIds((prev) => {
      const next = new Set(prev);
      if (next.has(drugId)) next.delete(drugId);
      else next.add(drugId);
      return next;
    });
  };

  const handleSelectAllFilteredDrugs = () => {
    if (copying) return;
    setSelectedDrugIds((prev) => {
      const next = new Set(prev);
      for (const id of selectableFilteredDrugIds) next.add(id);
      return next;
    });
  };

  const handleClearDrugSelection = () => {
    if (copying) return;
    setSelectedDrugIds(new Set());
  };

  const handleConfirm = async (categoryOnlyLink = false) => {
    if (copyLockRef.current) return;
    if (!hasDestinationSelected || isInvalidDest || isNameEmpty) return;
    if (mode === 'create-new' && activeNameConflict) return;
    if (mode === 'link-existing' && !categoryOnlyLink && selectedDrugIds.size === 0) {
      setError('يرجى تحديد دواء واحد على الأقل، أو الضغط على «ربط التصنيفين فقط بدون أدوية».');
      return;
    }

    copyLockRef.current = true;
    setCopying(true);
    setError('');
    try {
      const chosenIds = Array.from(selectedDrugIds);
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
        // Link ONLY explicitly checked drugs to the newly created category (zero auto-transfer!)
        if (chosenIds.length > 0) {
          const linkedRes = await linkMultipleDrugsToCategory(chosenIds, result.newRootCategoryId);
          await onCopied({
            ...result,
            copiedDrugsCount: linkedRes.linkedCount,
          });
        } else {
          await onCopied({
            ...result,
            copiedDrugsCount: 0,
          });
        }
        onClose();
      } else {
        let linkedDrugCount = 0;
        if (!categoryOnlyLink && chosenIds.length > 0) {
          const linkRes = await linkMultipleDrugsToCategory(chosenIds, selectedDest);
          linkedDrugCount = linkRes.linkedCount;
        }
        if (categoryOnlyLink) {
          const catRes = await linkExistingCategories(sourceCategory.id, selectedDest);
          if (onLinkedExisting) {
            await onLinkedExisting(catRes.memberCategoryIds, 0);
          } else {
            await onCopied({
              newRootCategoryId: selectedDest,
              copiedCategoriesCount: catRes.updatedCount,
              copiedDrugsCount: 0,
              copiedImagesCount: 0,
              copiedAttachmentsCount: 0,
              copiedAlternativesCount: 0,
            });
          }
        } else if (onLinkedExisting) {
          await onLinkedExisting([sourceCategory.id, selectedDest], linkedDrugCount);
        } else {
          await onCopied({
            newRootCategoryId: selectedDest,
            copiedCategoriesCount: 0,
            copiedDrugsCount: linkedDrugCount,
            copiedImagesCount: 0,
            copiedAttachmentsCount: 0,
            copiedAlternativesCount: 0,
          });
        }
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إتمام الربط الانتقائي.');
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
                سيتم إنشاء <strong>تصنيف جديد مستقل</strong>، ويمكنك اختيار{' '}
                <strong>الأدوية المحددة فقط</strong> لربطها به بملف دواء واحد دون نقل جميع الأدوية تلقائياً أو تكرار الصور.
              </>
            ) : (
              <>
                ربط <strong>انتقائي ومستقل لكل دواء</strong>: اختر التصنيف المستهدف ثم حدّد الأدوية التي تريد ربطها فقط. لن يُنقل أي دواء لم تقم بتحديده، وتبقى ملفات الأدوية والصور محفوظة مرة واحدة فقط.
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

          {/* Selective Drug Picker (shown after selecting a valid destination category) */}
          {hasDestinationSelected && !isInvalidDest && (
            <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/60 dark:bg-sky-950/30 p-3 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 leading-relaxed">
                  <span className="font-bold text-slate-900 dark:text-white">
                    اختر الأدوية المراد ربطها فقط
                  </span>
                  <span className="text-slate-600 dark:text-slate-300 mr-1.5">
                    (عدد الأدوية المختارة:{' '}
                    <strong className="text-sky-700 dark:text-sky-300 tabular-nums">
                      {selectedDrugIds.size}
                    </strong>{' '}
                    من أصل{' '}
                    <strong className="tabular-nums">{sourceCategoryDrugs.length}</strong>)
                  </span>
                </div>
                {sourceCategoryDrugs.length > 0 && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={copying || selectableFilteredDrugIds.length === 0}
                      onClick={handleSelectAllFilteredDrugs}
                      className="px-2.5 py-1 rounded-lg border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/50 text-[11px] font-semibold disabled:opacity-40"
                    >
                      تحديد الكل
                    </button>
                    <button
                      type="button"
                      disabled={copying || selectedDrugIds.size === 0}
                      onClick={handleClearDrugSelection}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold disabled:opacity-40"
                    >
                      إلغاء التحديد
                    </button>
                  </div>
                )}
              </div>

              {sourceCategoryDrugs.length === 0 ? (
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  لا توجد أدوية حالياً في التصنيف الأصلي لربطها.
                </p>
              ) : (
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 overflow-hidden">
                  <div className="p-2 border-b border-slate-200 dark:border-slate-800 relative flex items-center">
                    <Search
                      className="w-3.5 h-3.5 text-slate-400 absolute right-4 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      disabled={copying}
                      value={drugQuery}
                      onChange={(e) => setDrugQuery(e.target.value)}
                      placeholder="ابحث عن دواء بالعربي أو الإنجليزي..."
                      aria-label="ابحث عن دواء لربطه"
                      autoComplete="off"
                      spellCheck={false}
                      className="w-full pr-8 pl-8 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                    />
                    {drugQuery.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setDrugQuery('')}
                        aria-label="مسح بحث الأدوية"
                        className="absolute left-3.5 p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
                    {filteredSourceDrugs.length === 0 ? (
                      <div className="p-4 text-center text-[11px] text-slate-500 dark:text-slate-400">
                        لا توجد أدوية مطابقة لبحثك
                      </div>
                    ) : (
                      filteredSourceDrugs.map((d) => {
                        const alreadyLinked = alreadyInTargetDrugIds.has(d.id);
                        const checked = !alreadyLinked && selectedDrugIds.has(d.id);
                        const labelText = formatDrugDiffLabel(d);
                        const labelSegments =
                          drugSearchTokens.length > 0
                            ? buildHighlightSegments(labelText, drugSearchTokens)
                            : null;
                        return (
                          <label
                            key={d.id}
                            className={`flex items-center justify-between gap-2.5 px-3 py-2 text-xs transition-colors ${
                              alreadyLinked
                                ? 'bg-slate-50 dark:bg-slate-900/50 text-slate-400 cursor-not-allowed'
                                : checked
                                  ? 'bg-sky-50 dark:bg-sky-950/40 text-sky-950 dark:text-sky-100 cursor-pointer'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-900 text-slate-800 dark:text-slate-100 cursor-pointer'
                            }`}
                          >
                            <span className="flex items-center gap-2.5 min-w-0 flex-1">
                              <input
                                type="checkbox"
                                disabled={copying || alreadyLinked}
                                checked={checked || alreadyLinked}
                                onChange={() => toggleDrugCheck(d.id)}
                                className="w-4 h-4 accent-sky-600 shrink-0"
                              />
                              <span
                                dir="auto"
                                className="break-words [overflow-wrap:anywhere] font-medium leading-snug"
                              >
                                {labelSegments ? (
                                  <HighlightedText segments={labelSegments} />
                                ) : (
                                  labelText
                                )}
                              </span>
                            </span>
                            {alreadyLinked && (
                              <span className="px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-semibold shrink-0 whitespace-nowrap">
                                مرتبط بالفعل
                              </span>
                            )}
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
              <p className="text-[11px] text-sky-900/85 dark:text-sky-200/85 leading-relaxed">
                لا يتم ربط أي دواء غير محدد. الأدوية المختارة فقط ستظهر في التصنيف المستهدف باستخدام نفس ملف الدواء الأصلي وصوره دون أي تكرار.
              </p>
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

          {mode === 'link-existing' &&
            hasDestinationSelected &&
            !isInvalidDest &&
            selectedDrugIds.size === 0 && (
              <button
                type="button"
                disabled={copying}
                onClick={() => void handleConfirm(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-200 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-xs font-semibold disabled:opacity-50"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>ربط التصنيفين فقط بدون أدوية</span>
              </button>
            )}

          <button
            type="button"
            disabled={!canConfirm}
            onClick={() => void handleConfirm(false)}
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
                  ? selectedDrugIds.size > 0
                    ? `إنشاء وربط الأدوية المحددة (${selectedDrugIds.size})`
                    : 'إنشاء التصنيف بدون أدوية'
                  : `تأكيد ربط الأدوية المحددة${selectedDrugIds.size > 0 ? ` (${selectedDrugIds.size})` : ''}`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
};

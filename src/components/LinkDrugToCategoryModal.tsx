import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  FolderTree,
  Link2,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import type { Category, Drug } from '../types/pharmacology';
import { buildCategoryTree, flattenCategoryTree } from '../utils/categoriesTree';
import {
  buildCloneCategorySearchItems,
  filterAndRankCloneCategories,
  type HighlightSegment,
} from '../utils/cloneCategorySearch';
import { buildCategoryPathLabel, getAllDrugCategoryIds } from '../utils/multiCategoryDrug';
import { CategoryIcon } from './CategoryIcon';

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

interface LinkDrugToCategoryModalProps {
  open: boolean;
  drug: Pick<
    Drug,
    'id' | 'brandName' | 'genericName' | 'categoryId' | 'linkedCategoryIds' | 'categoryGroupId'
  >;
  categories: Category[];
  alreadyOccupiedCategoryIds: Set<string | null>;
  busy?: boolean;
  error?: string;
  onClose: () => void;
  onConfirmLink: (selectedCategoryIds: string[]) => Promise<void> | void;
}

/**
 * Modal titled «ربط الدواء بتصنيف آخر».
 * Reuses the smart Arabic/English live category search engine with yellow highlighting,
 * shows the full category path, supports multi-selecting several categories at once,
 * disables categories already linked to this drug, and never duplicates drug data or images.
 */
export const LinkDrugToCategoryModal: React.FC<LinkDrugToCategoryModalProps> = ({
  open,
  drug,
  categories,
  alreadyOccupiedCategoryIds,
  busy = false,
  error = '',
  onClose,
  onConfirmLink,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [localError, setLocalError] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedIds([]);
    setLocalError('');
  }, [open, drug.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  useEffect(() => {
    if (open && listRef.current) {
      listRef.current.scrollTop = 0;
    }
  }, [query, open]);

  // Lightweight category tree & search index using category metadata ONLY (zero drug/image loading!)
  const orderedFlatTree = useMemo(() => {
    const tree = buildCategoryTree(categories, []);
    return flattenCategoryTree(tree);
  }, [categories]);

  const depthById = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of orderedFlatTree) {
      map.set(item.category.id, item.depth);
    }
    return map;
  }, [orderedFlatTree]);

  const searchItems = useMemo(
    () =>
      buildCloneCategorySearchItems(
        orderedFlatTree.map(({ category }) => ({ category })),
        categories
      ),
    [orderedFlatTree, categories]
  );

  const rankedItems = useMemo(
    () => filterAndRankCloneCategories(searchItems, query),
    [searchItems, query]
  );

  const currentCatIds = useMemo(() => getAllDrugCategoryIds(drug), [drug]);
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const hasAvailableCategories = useMemo(
    () => categories.some((c) => !alreadyOccupiedCategoryIds.has(c.id)),
    [categories, alreadyOccupiedCategoryIds]
  );

  if (!open) return null;

  const displayBrand = (drug.brandName || drug.genericName || 'الدواء').trim();
  const hasQuery = query.trim().length > 0;
  const shownError = localError || error;

  const toggleSelect = (catId: string) => {
    if (busy || alreadyOccupiedCategoryIds.has(catId)) return;
    setLocalError('');
    setSelectedIds((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId]
    );
  };

  const handleClearQuery = () => {
    setQuery('');
    searchInputRef.current?.focus();
  };

  const handleConfirm = async () => {
    if (busy) return;
    if (selectedIds.length === 0) {
      setLocalError('يرجى اختيار تصنيف واحد على الأقل للربط.');
      return;
    }
    setLocalError('');
    await onConfirmLink(selectedIds);
  };

  const modal = (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="link-drug-modal-title"
      dir="rtl"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onClose();
        }
      }}
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
        {/* Header */}
        <div className="px-4 py-3.5 sm:px-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <Link2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="link-drug-modal-title"
                className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-snug"
              >
                ربط الدواء بتصنيف آخر
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {displayBrand}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 sm:p-5 space-y-3.5 overflow-y-auto overscroll-contain flex-1 min-h-0">
          <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/80 dark:bg-sky-950/35 p-3 text-xs text-sky-950 dark:text-sky-100 leading-relaxed space-y-1.5">
            <div>
              <strong>مرتبط حالياً بـ:</strong>{' '}
              {currentCatIds.length === 0
                ? 'غير مصنف'
                : currentCatIds.map((cid) => buildCategoryPathLabel(cid, categories)).join('  •  ')}
            </div>
            <p>
              يتم إنشاء <strong>رابط خفيف فقط</strong> دون تكرار بيانات الدواء أو صوره أو مرفقاته. أي تعديل على الدواء من أي تصنيف سينعكس تلقائياً في جميع التصنيفات المرتبطة.
            </p>
          </div>

          {!hasAvailableCategories ? (
            <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200">
              هذا الدواء مرتبط بالفعل بجميع التصنيفات المتاحة حالياً. أنشئ تصنيفاً جديداً أولاً لإضافة رابط جديد.
            </div>
          ) : (
            <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 overflow-hidden">
              {/* Sticky Live Search Input */}
              <div className="sticky top-0 z-10 bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 p-2.5 space-y-1.5">
                <div className="relative flex items-center">
                  <Search
                    className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute right-3 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    ref={searchInputRef}
                    type="text"
                    disabled={busy}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="ابحث باسم التصنيف..."
                    aria-label="ابحث باسم التصنيف"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    className="w-full pr-9 pl-9 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-950 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/25 disabled:opacity-50"
                  />
                  {query.length > 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleClearQuery}
                      aria-label="مسح البحث"
                      title="مسح البحث"
                      className="absolute left-2 p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 px-1">
                  {hasQuery ? (
                    <>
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
                        عرض كل التصنيفات
                      </button>
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1.5">
                      <FolderTree className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                      <span>يمكنك تحديد أكثر من تصنيف للربط دفعة واحدة</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Category Checklist */}
              <div
                ref={listRef}
                role="listbox"
                aria-multiselectable="true"
                aria-label="قائمة التصنيفات المتاحة للربط"
                className="max-h-64 overflow-y-auto overscroll-contain divide-y divide-slate-100 dark:divide-slate-800/70"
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
                    const isAlreadyLinked = alreadyOccupiedCategoryIds.has(item.categoryId);
                    const isSelected = !isAlreadyLinked && selectedIdSet.has(item.categoryId);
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
                        disabled={busy || isAlreadyLinked}
                        aria-selected={isSelected}
                        aria-disabled={isAlreadyLinked}
                        onClick={() => toggleSelect(item.categoryId)}
                        className={`w-full pl-3 ${indentClass} py-2.5 text-right text-xs flex items-center justify-between gap-2.5 transition-colors ${
                          isAlreadyLinked
                            ? 'bg-slate-50 dark:bg-slate-900/50 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                            : isSelected
                              ? 'bg-sky-50 dark:bg-sky-950/45 text-sky-950 dark:text-sky-100'
                              : 'bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-900'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          {/* Checkbox indicator */}
                          <span
                            className={`w-4 h-4 mt-0.5 rounded border flex items-center justify-center shrink-0 transition-colors ${
                              isAlreadyLinked
                                ? 'bg-slate-200 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-400'
                                : isSelected
                                  ? 'bg-sky-600 border-sky-600 text-white'
                                  : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600'
                            }`}
                            aria-hidden="true"
                          >
                            {(isSelected || isAlreadyLinked) && <Check className="w-3 h-3" />}
                          </span>

                          {!hasQuery && (
                            <span
                              className={`w-5 h-5 mt-0.5 rounded-md flex items-center justify-center shrink-0 ${
                                isAlreadyLinked
                                  ? 'bg-slate-300 dark:bg-slate-700 text-slate-500'
                                  : levelTone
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
                          </div>
                        </div>

                        {isAlreadyLinked && (
                          <span className="px-2 py-0.5 rounded-full bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-semibold shrink-0 whitespace-nowrap">
                            مرتبط بالفعل
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Selected Categories Summary Chips */}
          {selectedIds.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/40 p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                <span>التصنيفات المختارة للربط ({selectedIds.length})</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setSelectedIds([])}
                  className="text-slate-500 hover:text-rose-600 dark:hover:text-rose-400"
                >
                  إلغاء التحديد
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {selectedIds.map((cid) => (
                  <span
                    key={cid}
                    className="inline-flex items-center gap-1 max-w-full px-2 py-1 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/60 text-sky-900 dark:text-sky-100 text-[11px] font-medium"
                  >
                    <span className="truncate">{buildCategoryPathLabel(cid, categories)}</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => toggleSelect(cid)}
                      aria-label="إزالة من التحديد"
                      className="text-sky-600 hover:text-rose-600 shrink-0"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}

          {shownError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/35 p-2.5 text-xs text-rose-700 dark:text-rose-300"
            >
              {shownError}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 sm:px-5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-end gap-2 shrink-0 bg-slate-50/60 dark:bg-slate-900/80">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            إلغاء العملية
          </button>
          <button
            type="button"
            disabled={busy || !hasAvailableCategories || selectedIds.length === 0}
            onClick={() => void handleConfirm()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-bold transition-colors"
          >
            {busy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Link2 className="w-3.5 h-3.5" />
            )}
            <span>
              {busy
                ? 'جاري الربط...'
                : selectedIds.length > 1
                  ? `تأكيد الربط (${selectedIds.length})`
                  : 'تأكيد الربط'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Ban,
  Check,
  CheckSquare,
  Folder,
  FolderTree,
  Link2,
  Loader2,
  Pill,
  Search,
  Square,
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
import { buildCategoryTree, flattenCategoryTree } from '../utils/categoriesTree';
import {
  buildCategoryPathLabel,
  getAllDrugCategoryIds,
} from '../utils/multiCategoryDrug';
import type { CopyCategoryResult } from '../db/categoryCopy';
import { linkMultipleDrugsToCategory } from '../db/database';
import { CategoryIcon } from './CategoryIcon';

type WizardStep = 'select-drugs' | 'select-target' | 'summary';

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

function getDrugSearchableText(drug: DrugFull): string {
  const ingredientNames = Array.isArray(drug.ingredients)
    ? drug.ingredients.map((ing) => [ing.name, ing.strength, ing.unit].filter(Boolean).join(' ')).join(' ')
    : '';
  return [
    drug.genericName,
    drug.brandName,
    drug.strength,
    drug.dosageForm,
    ingredientNames,
  ]
    .filter(Boolean)
    .join(' ');
}

function getDrugPrimaryTitle(drug: DrugFull): string {
  const generic = (drug.genericName || '').trim();
  const brand = (drug.brandName || '').trim();
  return generic || brand || 'دواء بدون اسم';
}

function getDrugSubtitle(drug: DrugFull): string {
  const generic = (drug.genericName || '').trim();
  const brand = (drug.brandName || '').trim();
  const strength = (drug.strength || '').trim();
  const parts: string[] = [];
  if (generic && brand && brand.toLowerCase() !== generic.toLowerCase()) {
    parts.push(brand);
  }
  if (strength) {
    parts.push(strength);
  }
  return parts.join(' · ');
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
 * 3-Step Selective Drug-to-Category Linking Wizard:
 * Step 1: Select one or more drugs explicitly from the source category (default: NONE selected).
 * Step 2: Pick a single target category from the searchable hierarchical tree.
 * Step 3: Review full summary (drugs, source path, target path, net count) and confirm linking.
 *
 * Strict guarantees:
 * - Zero automatic bulk linking of categories or drugs.
 * - Zero duplication of Drug records, images, attachments, or barcodes (reuses original Drug.id).
 * - Unselected drugs and future additions are never auto-transferred.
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
  const [step, setStep] = useState<WizardStep>('select-drugs');
  const [drugQuery, setDrugQuery] = useState('');
  const [selectedDrugIds, setSelectedDrugIds] = useState<Set<string>>(() => new Set());
  const [targetQuery, setTargetQuery] = useState('');
  const [selectedTargetId, setSelectedTargetId] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const submitLockRef = useRef(false);
  const drugSearchRef = useRef<HTMLInputElement | null>(null);
  const targetSearchRef = useRef<HTMLInputElement | null>(null);

  // Reset wizard strictly to Step 1 with ZERO drugs selected on every open
  useEffect(() => {
    if (!open || !sourceCategory) return;
    setStep('select-drugs');
    setDrugQuery('');
    setSelectedDrugIds(new Set());
    setTargetQuery('');
    setSelectedTargetId('');
    setSubmitting(false);
    setError('');
    submitLockRef.current = false;
  }, [open, sourceCategory]);

  // Escape key closes modal safely
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, submitting, onClose]);

  // Focus active step's search box smoothly
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      if (step === 'select-drugs') drugSearchRef.current?.focus();
      if (step === 'select-target') targetSearchRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [open, step]);

  // Source category drugs ONLY (explicit membership via categoryId or linkedCategoryIds)
  const sourceCategoryDrugs = useMemo(() => {
    if (!sourceCategory) return [];
    const seen = new Set<string>();
    const list: DrugFull[] = [];
    for (const d of drugs) {
      if (seen.has(d.id)) continue;
      if (!getAllDrugCategoryIds(d).includes(sourceCategory.id)) continue;
      seen.add(d.id);
      list.push(d);
    }
    return list.sort((a, b) =>
      getDrugPrimaryTitle(a).localeCompare(getDrugPrimaryTitle(b), 'ar')
    );
  }, [sourceCategory, drugs]);

  const drugById = useMemo(() => {
    const map = new Map<string, DrugFull>();
    for (const d of sourceCategoryDrugs) map.set(d.id, d);
    return map;
  }, [sourceCategoryDrugs]);

  const drugQueryTokens = useMemo(() => tokenizeCategoryQuery(drugQuery), [drugQuery]);
  const normalizedDrugQuery = useMemo(
    () => normalizeCategorySearchText(drugQuery),
    [drugQuery]
  );

  const filteredDrugs = useMemo(() => {
    if (!normalizedDrugQuery) return sourceCategoryDrugs;
    return sourceCategoryDrugs.filter((d) => {
      const hay = normalizeCategorySearchText(getDrugSearchableText(d));
      return drugQueryTokens.every((token) => hay.includes(token));
    });
  }, [sourceCategoryDrugs, normalizedDrugQuery, drugQueryTokens]);

  // Hierarchical category tree for Step 2 (lightweight — zero drug blobs scanned)
  const orderedFlatTree = useMemo(() => {
    const tree = buildCategoryTree(categories, []);
    return flattenCategoryTree(tree);
  }, [categories]);

  const targetSearchItems = useMemo(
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

  const rankedTargetItems = useMemo(
    () => filterAndRankCloneCategories(targetSearchItems, targetQuery),
    [targetSearchItems, targetQuery]
  );

  const sourcePathLabel = useMemo(
    () => (sourceCategory ? buildCategoryPathLabel(sourceCategory.id, categories) : ''),
    [sourceCategory, categories]
  );

  const targetPathLabel = useMemo(
    () => (selectedTargetId ? buildCategoryPathLabel(selectedTargetId, categories) : ''),
    [selectedTargetId, categories]
  );

  const selectedDrugsList = useMemo(() => {
    const list: DrugFull[] = [];
    for (const id of selectedDrugIds) {
      const d = drugById.get(id);
      if (d) list.push(d);
    }
    return list.sort((a, b) =>
      getDrugPrimaryTitle(a).localeCompare(getDrugPrimaryTitle(b), 'ar')
    );
  }, [selectedDrugIds, drugById]);

  const netNewDrugs = useMemo(() => {
    if (!selectedTargetId) return selectedDrugsList;
    return selectedDrugsList.filter(
      (d) => !getAllDrugCategoryIds(d).includes(selectedTargetId)
    );
  }, [selectedDrugsList, selectedTargetId]);

  const alreadyLinkedSelectedIds = useMemo(() => {
    const set = new Set<string>();
    if (!selectedTargetId) return set;
    for (const d of selectedDrugsList) {
      if (getAllDrugCategoryIds(d).includes(selectedTargetId)) {
        set.add(d.id);
      }
    }
    return set;
  }, [selectedDrugsList, selectedTargetId]);

  const targetAlreadyLinkedCountMap = useMemo(() => {
    const counts = new Map<string, number>();
    if (selectedDrugsList.length === 0) return counts;
    for (const d of selectedDrugsList) {
      const cats = getAllDrugCategoryIds(d);
      for (const cid of cats) {
        counts.set(cid, (counts.get(cid) || 0) + 1);
      }
    }
    return counts;
  }, [selectedDrugsList]);

  if (!open || !sourceCategory) return null;

  const toggleDrug = (drugId: string) => {
    if (submitting) return;
    setSelectedDrugIds((prev) => {
      const next = new Set(prev);
      if (next.has(drugId)) next.delete(drugId);
      else next.add(drugId);
      return next;
    });
    setError('');
  };

  const handleSelectAllVisible = () => {
    if (submitting) return;
    setSelectedDrugIds((prev) => {
      const next = new Set(prev);
      for (const d of filteredDrugs) next.add(d.id);
      return next;
    });
    setError('');
  };

  const handleClearSelection = () => {
    if (submitting) return;
    setSelectedDrugIds(new Set());
    setError('');
  };

  const goToTargetStep = () => {
    if (selectedDrugIds.size === 0) {
      setError('يرجى تحديد دواء واحد على الأقل قبل المتابعة.');
      return;
    }
    setError('');
    setStep('select-target');
  };

  const goToSummaryStep = () => {
    if (!selectedTargetId || selectedTargetId === sourceCategory.id) {
      setError('يرجى اختيار تصنيف مستهدف صالح مختلف عن التصنيف الحالي.');
      return;
    }
    setError('');
    setStep('summary');
  };

  const handleConfirmLink = async () => {
    if (submitting || submitLockRef.current) return;
    if (selectedDrugIds.size === 0) {
      setError('يرجى اختيار دواء واحد على الأقل.');
      return;
    }
    if (!selectedTargetId || selectedTargetId === sourceCategory.id) {
      setError('يرجى اختيار التصنيف المستهدف.');
      return;
    }
    const idsToLink = netNewDrugs.map((d) => d.id);
    if (idsToLink.length === 0) {
      setError('جميع الأدوية المحددة مرتبطة بهذا التصنيف بالفعل — لا توجد إضافات جديدة.');
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    setError('');
    try {
      const res = await linkMultipleDrugsToCategory(idsToLink, selectedTargetId);
      if (onLinkedExisting) {
        await onLinkedExisting([sourceCategory.id, selectedTargetId], res.linkedCount);
      } else {
        await onCopied({
          newRootCategoryId: selectedTargetId,
          copiedCategoriesCount: 0,
          copiedDrugsCount: res.linkedCount,
          copiedImagesCount: 0,
          copiedAttachmentsCount: 0,
          copiedAlternativesCount: 0,
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر ربط الأدوية المحددة بالتصنيف المستهدف.');
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  const stepsMeta: Array<{ id: WizardStep; num: number; label: string }> = [
    { id: 'select-drugs', num: 1, label: 'اختيار الأدوية' },
    { id: 'select-target', num: 2, label: 'التصنيف المستهدف' },
    { id: 'summary', num: 3, label: 'الملخص والتأكيد' },
  ];
  const currentStepIndex = stepsMeta.findIndex((s) => s.id === step);

  const modal = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-3 sm:p-4"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="selective-link-wizard-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]">
        {/* Header */}
        <div className="px-4 py-3.5 sm:px-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <Link2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="selective-link-wizard-title"
                className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-snug"
              >
                ربط أدوية مختارة بتصنيف آخر
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed break-words">
                التصنيف الحالي: <span dir="auto" className="font-semibold text-slate-700 dark:text-slate-200">{sourcePathLabel}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3-Step Indicator */}
        <div className="px-4 sm:px-5 py-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 shrink-0">
          <ol className="grid grid-cols-3 gap-2">
            {stepsMeta.map((s, idx) => {
              const isActive = s.id === step;
              const isDone = idx < currentStepIndex;
              return (
                <li
                  key={s.id}
                  className={`flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                    isActive
                      ? 'bg-sky-600 text-white shadow-xs'
                      : isDone
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800/70'
                        : 'text-slate-500 dark:text-slate-400 border border-transparent'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : isDone
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {isDone ? <Check className="w-3 h-3" /> : s.num}
                  </span>
                  <span className="truncate">{s.label}</span>
                </li>
              );
            })}
          </ol>
        </div>

        {/* Active Step Content */}
        <div className="p-4 sm:p-5 flex-1 min-h-0 flex flex-col gap-3 overflow-y-auto overscroll-contain">
          {/* STEP 1: Select Drugs */}
          {step === 'select-drugs' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  حدّد الأدوية التي تريد ربطها بنفسك فقط (لا يتم تحديد الكل تلقائياً):
                </div>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200 text-xs font-bold tabular-nums">
                  <span>المحدد: {selectedDrugIds.size}</span>
                  <span className="text-sky-500 font-normal">من {sourceCategoryDrugs.length}</span>
                </span>
              </div>

              {/* Search + Select All / Clear */}
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={drugSearchRef}
                    type="text"
                    value={drugQuery}
                    onChange={(e) => setDrugQuery(e.target.value)}
                    placeholder="ابحث بالاسم العربي أو الإنجليزي أو العلمي أو التركيز..."
                    className="w-full pr-9 pl-9 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/40"
                  />
                  {drugQuery && (
                    <button
                      type="button"
                      onClick={() => setDrugQuery('')}
                      aria-label="مسح البحث"
                      className="p-1 rounded text-slate-400 hover:text-slate-600 absolute left-2 top-1/2 -translate-y-1/2"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={submitting || filteredDrugs.length === 0}
                    onClick={handleSelectAllVisible}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold disabled:opacity-40 whitespace-nowrap"
                  >
                    تحديد الكل
                  </button>
                  <button
                    type="button"
                    disabled={submitting || selectedDrugIds.size === 0}
                    onClick={handleClearSelection}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold disabled:opacity-40 whitespace-nowrap"
                  >
                    إلغاء التحديد
                  </button>
                </div>
              </div>

              {sourceCategoryDrugs.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  لا توجد أدوية داخل هذا التصنيف حالياً لاختيارها وربطها بتصنيف آخر.
                </div>
              ) : filteredDrugs.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  لا توجد أدوية مطابقة لعبارة البحث الحالية.
                </div>
              ) : (
                <ul className="space-y-1.5 max-h-[42dvh] overflow-y-auto overscroll-contain pl-1">
                  {filteredDrugs.map((drug) => {
                    const checked = selectedDrugIds.has(drug.id);
                    const title = getDrugPrimaryTitle(drug);
                    const subtitle = getDrugSubtitle(drug);
                    const otherCatsCount = Math.max(0, getAllDrugCategoryIds(drug).length - 1);
                    return (
                      <li key={drug.id}>
                        <button
                          type="button"
                          onClick={() => toggleDrug(drug.id)}
                          aria-pressed={checked}
                          className={`w-full flex items-center gap-3 rounded-xl border px-3 py-2.5 text-right transition-colors cursor-pointer ${
                            checked
                              ? 'border-sky-400 dark:border-sky-600 bg-sky-50/90 dark:bg-sky-950/50'
                              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          {checked ? (
                            <CheckSquare className="w-4.5 h-4.5 text-sky-600 dark:text-sky-400 shrink-0" />
                          ) : (
                            <Square className="w-4.5 h-4.5 text-slate-400 shrink-0" />
                          )}
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div
                              dir="auto"
                              className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 break-words [overflow-wrap:anywhere]"
                            >
                              <HighlightedText
                                segments={buildHighlightSegments(title, drugQueryTokens)}
                              />
                            </div>
                            {subtitle && (
                              <div
                                dir="auto"
                                className="text-[11px] text-slate-500 dark:text-slate-400 break-words [overflow-wrap:anywhere]"
                              >
                                <HighlightedText
                                  segments={buildHighlightSegments(subtitle, drugQueryTokens)}
                                />
                              </div>
                            )}
                          </div>
                          {otherCatsCount > 0 && (
                            <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0 tabular-nums">
                              في {otherCatsCount + 1} تصنيفات
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}

          {/* STEP 2: Select Target Category */}
          {step === 'select-target' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  اختر التصنيف المستهدف الذي ستُضاف إليه الأدوية المحددة ({selectedDrugIds.size}):
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <FolderTree className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  <span>اختر تصنيفاً واحداً فقط</span>
                </span>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={targetSearchRef}
                  type="text"
                  value={targetQuery}
                  onChange={(e) => setTargetQuery(e.target.value)}
                  placeholder="ابحث عن التصنيف المستهدف بالعربي أو الإنجليزي..."
                  className="w-full pr-9 pl-9 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/40"
                />
                {targetQuery && (
                  <button
                    type="button"
                    onClick={() => setTargetQuery('')}
                    aria-label="مسح البحث"
                    className="p-1 rounded text-slate-400 hover:text-slate-600 absolute left-2 top-1/2 -translate-y-1/2"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {rankedTargetItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  لا توجد تصنيفات مطابقة لعبارة البحث الحالية.
                </div>
              ) : (
                <ul className="space-y-1 max-h-[42dvh] overflow-y-auto overscroll-contain pl-1">
                  {rankedTargetItems.map((ranked) => {
                    const entry = ranked.item;
                    const isSelf = entry.categoryId === sourceCategory.id;
                    const isSelected = selectedTargetId === entry.categoryId;
                    const depth = targetQuery.trim() ? 0 : depthById.get(entry.categoryId) || 0;
                    const alreadyLinkedCount =
                      targetAlreadyLinkedCountMap.get(entry.categoryId) || 0;
                    return (
                      <li key={entry.categoryId}>
                        <button
                          type="button"
                          disabled={isSelf}
                          onClick={() => {
                            if (isSelf) return;
                            setSelectedTargetId(entry.categoryId);
                            setError('');
                          }}
                          style={{ paddingRight: `${12 + Math.min(depth, 5) * 16}px` }}
                          className={`w-full flex items-center justify-between gap-2 rounded-xl border py-2.5 pl-3 text-right transition-colors ${
                            isSelf
                              ? 'border-slate-100 dark:border-slate-800/70 bg-slate-50 dark:bg-slate-900/50 text-slate-400 cursor-not-allowed'
                              : isSelected
                                ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/60 text-sky-950 dark:text-sky-100 ring-1 ring-sky-400/40 cursor-pointer'
                                : 'border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-950/35 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-800 dark:text-slate-200 cursor-pointer'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            {isSelf ? (
                              <Ban className="w-4 h-4 text-slate-400 shrink-0" />
                            ) : entry.category.icon ? (
                              <CategoryIcon
                                name={entry.category.icon}
                                className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0"
                              />
                            ) : (
                              <Folder className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                            )}
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div
                                dir="auto"
                                className="text-xs font-semibold break-words [overflow-wrap:anywhere]"
                              >
                                <HighlightedText segments={ranked.pathSegments} />
                              </div>
                              {ranked.enPathSegments.length > 0 &&
                                entry.pathLabelEn !== entry.pathLabel && (
                                  <div
                                    dir="ltr"
                                    className="text-[10px] text-slate-500 dark:text-slate-400 break-words [overflow-wrap:anywhere]"
                                  >
                                    <HighlightedText segments={ranked.enPathSegments} />
                                  </div>
                                )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {isSelf ? (
                              <span className="text-[10px] text-slate-400 font-medium">
                                التصنيف الحالي
                              </span>
                            ) : (
                              alreadyLinkedCount > 0 && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-200 tabular-nums">
                                  مرتبط مسبقاً: {alreadyLinkedCount}
                                </span>
                              )
                            )}
                            {isSelected && (
                              <Check className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                            )}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}

          {/* STEP 3: Review Summary & Confirm */}
          {step === 'summary' && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3 space-y-1">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    التصنيف الحالي
                  </div>
                  <div
                    dir="auto"
                    className="font-bold text-slate-900 dark:text-slate-100 break-words"
                  >
                    {sourcePathLabel}
                  </div>
                </div>
                <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/40 p-3 space-y-1">
                  <div className="text-[11px] font-medium text-sky-700 dark:text-sky-300">
                    التصنيف المستهدف
                  </div>
                  <div
                    dir="auto"
                    className="font-bold text-sky-950 dark:text-sky-100 break-words"
                  >
                    {targetPathLabel}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/30 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Pill className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    <span>أسماء الأدوية المحددة ({selectedDrugsList.length})</span>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-bold tabular-nums">
                    ستتم إضافة: {netNewDrugs.length}
                  </span>
                </div>

                <ul className="space-y-1.5 max-h-52 overflow-y-auto pl-1">
                  {selectedDrugsList.map((drug) => {
                    const alreadyThere = alreadyLinkedSelectedIds.has(drug.id);
                    const title = getDrugPrimaryTitle(drug);
                    const subtitle = getDrugSubtitle(drug);
                    return (
                      <li
                        key={drug.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/60 px-2.5 py-1.5 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <span dir="auto" className="font-semibold text-slate-900 dark:text-slate-100 break-words">
                            {title}
                          </span>
                          {subtitle && (
                            <span dir="auto" className="mr-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                              ({subtitle})
                            </span>
                          )}
                        </div>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded shrink-0 ${
                            alreadyThere
                              ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800/70'
                              : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800/70'
                          }`}
                        >
                          {alreadyThere ? 'مرتبط بالفعل' : 'سيُضاف'}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>

              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/70 dark:bg-emerald-950/35 p-3 text-xs text-emerald-950 dark:text-emerald-100 leading-relaxed flex items-start gap-2">
                <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <strong>ربط انتقائي آمن بدون تكرار:</strong> ستظهر الأدوية الجديدة الموضحة أعلاه فقط في التصنيف المستهدف باستخدام نفس معرّف الدواء الأصلي، دون نسخ البيانات أو الصور أو المرفقات، ولن تنتقل أي أدوية أخرى غير محددة أو أي أدوية تُضاف مستقبلاً.
                </div>
              </div>

              {netNewDrugs.length === 0 && (
                <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>جميع الأدوية المختارة مرتبطة بالفعل بالتصنيف المستهدف. عُد للخلف لاختيار أدوية أخرى أو تصنيف آخر.</span>
                </div>
              )}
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

        {/* Footer */}
        <div className="px-4 py-3 sm:px-5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0 bg-slate-50/60 dark:bg-slate-900/80">
          <div className="flex items-center gap-2">
            {step === 'select-drugs' ? (
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                إلغاء
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setError('');
                  setStep(step === 'summary' ? 'select-target' : 'select-drugs');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                <span>السابق</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step === 'select-drugs' && (
              <button
                type="button"
                disabled={selectedDrugIds.size === 0}
                onClick={goToTargetStep}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-45 text-white text-xs font-bold"
              >
                <span>التالي: اختيار التصنيف المستهدف</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            )}

            {step === 'select-target' && (
              <button
                type="button"
                disabled={!selectedTargetId || selectedTargetId === sourceCategory.id}
                onClick={goToSummaryStep}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-45 text-white text-xs font-bold"
              >
                <span>التالي: مراجعة الملخص</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            )}

            {step === 'summary' && (
              <button
                type="button"
                disabled={submitting || netNewDrugs.length === 0}
                onClick={() => void handleConfirmLink()}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white text-xs font-bold"
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>تأكيد الربط ({netNewDrugs.length})</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
};

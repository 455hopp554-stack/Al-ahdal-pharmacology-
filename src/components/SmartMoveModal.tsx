import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Ban,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  Folder,
  FolderInput,
  FolderOutput,
  FolderTree,
  Layers,
  Loader2,
  Pill,
  Search,
  ShieldCheck,
  Square,
  X,
} from 'lucide-react';
import type { Category, DrugFull } from '../types/pharmacology';
import { buildCategoryTree, type CategoryTreeNode } from '../utils/categoriesTree';
import {
  buildCloneCategorySearchItems,
  buildHighlightSegments,
  filterAndRankCloneCategories,
  normalizeCategorySearchText,
  tokenizeCategoryQuery,
  type HighlightSegment,
} from '../utils/cloneCategorySearch';
import {
  buildCategoryPathLabel,
  getAllDrugCategoryIds,
} from '../utils/multiCategoryDrug';
import {
  collectDescendantCategoryIds,
  getCategoryDisplayLabel,
  getDrugMoveDisplayLabel,
  planMoveCategoryOnly,
  planMoveDrugsOnly,
  type SmartMoveMode,
} from '../utils/smartMove';
import { moveCategory, moveCategoryOnly, moveDrugsBetweenCategories } from '../db/database';
import { CategoryIcon } from './CategoryIcon';

type WizardStep = 'choose-mode' | 'select-drugs' | 'select-target' | 'confirm';

const ROOT_TARGET_KEY = '__ROOT__';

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
    ? drug.ingredients
        .map((ing) => [ing.name, ing.strength, ing.unit].filter(Boolean).join(' '))
        .join(' ')
    : '';
  return [drug.genericName, drug.brandName, drug.strength, drug.dosageForm, ingredientNames]
    .filter(Boolean)
    .join(' ');
}

function getDrugSubtitle(drug: DrugFull): string {
  const generic = (drug.genericName || '').trim();
  const brand = (drug.brandName || '').trim();
  const strength = (drug.strength || '').trim();
  const parts: string[] = [];
  if (generic && brand && brand.toLowerCase() !== generic.toLowerCase()) parts.push(brand);
  if (strength) parts.push(strength);
  return parts.join(' · ');
}

const MODE_LABELS: Record<SmartMoveMode, string> = {
  'category-only': 'نقل التصنيف فقط',
  'category-with-drugs': 'نقل التصنيف مع الأدوية',
  'drugs-only': 'نقل الأدوية فقط',
};

export interface SmartMoveSuccessInfo {
  mode: SmartMoveMode;
  message: string;
}

interface SmartMoveModalProps {
  open: boolean;
  sourceCategory: Category | null;
  categories: Category[];
  drugs: DrugFull[];
  initialMode?: SmartMoveMode;
  preselectedDrugIds?: string[];
  includeSubcategories?: boolean;
  onClose: () => void;
  onSuccess: (info: SmartMoveSuccessInfo) => Promise<void> | void;
}

export const SmartMoveModal: React.FC<SmartMoveModalProps> = ({
  open,
  sourceCategory,
  categories,
  drugs,
  initialMode,
  preselectedDrugIds,
  includeSubcategories = false,
  onClose,
  onSuccess,
}) => {
  const [step, setStep] = useState<WizardStep>('choose-mode');
  const [mode, setMode] = useState<SmartMoveMode | null>(null);
  const [drugQuery, setDrugQuery] = useState('');
  const [selectedDrugIds, setSelectedDrugIds] = useState<Set<string>>(() => new Set());
  const [targetQuery, setTargetQuery] = useState('');
  const [selectedTargetKey, setSelectedTargetKey] = useState<string>('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [showAllConfirmDrugs, setShowAllConfirmDrugs] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const submitLockRef = useRef(false);
  const drugSearchRef = useRef<HTMLInputElement | null>(null);
  const targetSearchRef = useRef<HTMLInputElement | null>(null);

  const isDirectPreselectedDrugsMove = Boolean(
    initialMode === 'drugs-only' && preselectedDrugIds && preselectedDrugIds.length > 0
  );

  // Reset modal completely on every open
  useEffect(() => {
    if (!open || !sourceCategory) return;
    if (initialMode === 'drugs-only' && preselectedDrugIds && preselectedDrugIds.length > 0) {
      setStep('select-target');
      setMode('drugs-only');
      setSelectedDrugIds(new Set(preselectedDrugIds));
    } else {
      setStep('choose-mode');
      setMode(null);
      setSelectedDrugIds(new Set());
    }
    setDrugQuery('');
    setTargetQuery('');
    setSelectedTargetKey('');
    setShowAllConfirmDrugs(false);
    setSubmitting(false);
    setError('');
    submitLockRef.current = false;

    // Expand root ancestors of source category so user sees context immediately
    const initialExpanded = new Set<string>();
    const byId = new Map(categories.map((c) => [c.id, c]));
    let cur = sourceCategory.parentId ? byId.get(sourceCategory.parentId) : undefined;
    const guard = new Set<string>();
    while (cur && !guard.has(cur.id)) {
      guard.add(cur.id);
      initialExpanded.add(cur.id);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    setExpandedIds(initialExpanded);
  }, [open, sourceCategory, categories, initialMode, preselectedDrugIds]);

  // Escape key closes safely when not submitting
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, submitting, onClose]);

  // Auto-focus active search box
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      if (step === 'select-drugs') drugSearchRef.current?.focus();
      if (step === 'select-target') targetSearchRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [open, step]);

  // Descendants & subtree of source category (pure, cycle-safe)
  const sourceDescendants = useMemo(
    () => (sourceCategory ? collectDescendantCategoryIds(sourceCategory.id, categories) : new Set<string>()),
    [sourceCategory, categories]
  );

  const subtreeIdSet = useMemo(() => {
    const s = new Set(sourceDescendants);
    if (sourceCategory) s.add(sourceCategory.id);
    return s;
  }, [sourceCategory, sourceDescendants]);

  // Drugs directly attached to sourceCategory
  const directSourceDrugs = useMemo(() => {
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
      getDrugMoveDisplayLabel(a).localeCompare(getDrugMoveDisplayLabel(b), 'ar')
    );
  }, [sourceCategory, drugs]);

  // All drugs in sourceCategory or any descendant (used for counts & confirm review)
  const subtreeDrugs = useMemo(() => {
    if (!sourceCategory) return [];
    const seen = new Set<string>();
    const list: DrugFull[] = [];
    for (const d of drugs) {
      if (seen.has(d.id)) continue;
      if (!getAllDrugCategoryIds(d).some((cid) => subtreeIdSet.has(cid))) continue;
      seen.add(d.id);
      list.push(d);
    }
    return list.sort((a, b) =>
      getDrugMoveDisplayLabel(a).localeCompare(getDrugMoveDisplayLabel(b), 'ar')
    );
  }, [sourceCategory, drugs, subtreeIdSet]);

  const drugById = useMemo(() => new Map(drugs.map((d) => [d.id, d])), [drugs]);

  const drugQueryTokens = useMemo(() => tokenizeCategoryQuery(drugQuery), [drugQuery]);
  const normalizedDrugQuery = useMemo(() => normalizeCategorySearchText(drugQuery), [drugQuery]);

  const filteredDrugs = useMemo(() => {
    if (!normalizedDrugQuery) return directSourceDrugs;
    return directSourceDrugs.filter((d) => {
      const hay = normalizeCategorySearchText(getDrugSearchableText(d));
      return drugQueryTokens.every((token) => hay.includes(token));
    });
  }, [directSourceDrugs, normalizedDrugQuery, drugQueryTokens]);

  // Category tree & smart Arabic/English search index (metadata only — zero blob reads)
  const categoryTree = useMemo(() => buildCategoryTree(categories, []), [categories]);

  const allCategoryEntries = useMemo(() => {
    const out: Array<{ category: Category }> = [];
    const walk = (nodes: CategoryTreeNode[]) => {
      for (const n of nodes) {
        out.push({ category: n.category });
        if (n.children.length > 0) walk(n.children);
      }
    };
    walk(categoryTree);
    return out;
  }, [categoryTree]);

  const targetSearchItems = useMemo(
    () => buildCloneCategorySearchItems(allCategoryEntries, categories),
    [allCategoryEntries, categories]
  );

  const rankedTargetItems = useMemo(
    () => filterAndRankCloneCategories(targetSearchItems, targetQuery),
    [targetSearchItems, targetQuery]
  );

  const sourcePathLabel = useMemo(
    () => (sourceCategory ? buildCategoryPathLabel(sourceCategory.id, categories) : ''),
    [sourceCategory, categories]
  );

  const originalParentPathLabel = useMemo(
    () =>
      sourceCategory?.parentId
        ? buildCategoryPathLabel(sourceCategory.parentId, categories)
        : 'المستوى الرئيسي (جذر)',
    [sourceCategory, categories]
  );

  const resolvedTargetId: string | null =
    selectedTargetKey === ROOT_TARGET_KEY ? null : selectedTargetKey || null;

  const targetPathLabel = useMemo(() => {
    if (selectedTargetKey === ROOT_TARGET_KEY) return 'المستوى الرئيسي (تصنيف جذري)';
    if (!selectedTargetKey) return '';
    return buildCategoryPathLabel(selectedTargetKey, categories);
  }, [selectedTargetKey, categories]);

  const selectedDrugsList = useMemo(() => {
    const list: DrugFull[] = [];
    for (const id of selectedDrugIds) {
      const d = drugById.get(id);
      if (d) list.push(d);
    }
    return list.sort((a, b) =>
      getDrugMoveDisplayLabel(a).localeCompare(getDrugMoveDisplayLabel(b), 'ar')
    );
  }, [selectedDrugIds, drugById]);

  // Count how many selected drugs already live in each candidate target category
  const targetAlreadyExistsCountMap = useMemo(() => {
    const counts = new Map<string, number>();
    if (mode !== 'drugs-only' || selectedDrugsList.length === 0) return counts;
    for (const d of selectedDrugsList) {
      for (const cid of getAllDrugCategoryIds(d)) {
        counts.set(cid, (counts.get(cid) || 0) + 1);
      }
    }
    return counts;
  }, [mode, selectedDrugsList]);

  // Plans computed dynamically for Step 4 confirmation review
  const categoryOnlyPlan = useMemo(() => {
    if (!sourceCategory || mode !== 'category-only' || !selectedTargetKey) return null;
    return planMoveCategoryOnly(sourceCategory.id, resolvedTargetId, categories, drugs);
  }, [sourceCategory, mode, selectedTargetKey, resolvedTargetId, categories, drugs]);

  const drugsOnlyPlan = useMemo(() => {
    if (!sourceCategory || mode !== 'drugs-only' || !resolvedTargetId) return null;
    return planMoveDrugsOnly(
      sourceCategory.id,
      resolvedTargetId,
      Array.from(selectedDrugIds),
      categories,
      drugs,
      { includeSubcategories }
    );
  }, [
    sourceCategory,
    mode,
    resolvedTargetId,
    selectedDrugIds,
    categories,
    drugs,
    includeSubcategories,
  ]);

  const alreadyInTargetSet = useMemo(
    () => new Set(drugsOnlyPlan?.alreadyInTargetDrugIds || []),
    [drugsOnlyPlan]
  );

  if (!open || !sourceCategory) return null;

  const isCategoryMove = mode === 'category-only' || mode === 'category-with-drugs';
  const hasTargetQuery = targetQuery.trim().length > 0;

  const isTargetDisabled = (catId: string): { disabled: boolean; reason?: string } => {
    if (catId === sourceCategory.id) {
      return { disabled: true, reason: 'التصنيف الحالي' };
    }
    if (isCategoryMove && sourceDescendants.has(catId)) {
      return { disabled: true, reason: 'تصنيف فرعي تابع' };
    }
    return { disabled: false };
  };

  const handleChooseMode = (nextMode: SmartMoveMode) => {
    if (nextMode === 'drugs-only' && directSourceDrugs.length === 0) return;
    setError('');
    setMode(nextMode);
    setSelectedTargetKey('');
    setTargetQuery('');
    setShowAllConfirmDrugs(false);
    if (nextMode === 'drugs-only') {
      setSelectedDrugIds(new Set());
      setDrugQuery('');
      setStep('select-drugs');
    } else {
      setStep('select-target');
    }
  };

  const toggleDrug = (drugId: string) => {
    setError('');
    setSelectedDrugIds((prev) => {
      const next = new Set(prev);
      if (next.has(drugId)) next.delete(drugId);
      else next.add(drugId);
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    setError('');
    setSelectedDrugIds((prev) => {
      const next = new Set(prev);
      for (const d of filteredDrugs) next.add(d.id);
      return next;
    });
  };

  const handleClearSelection = () => {
    setError('');
    setSelectedDrugIds(new Set());
  };

  const toggleExpand = (catId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(catId)) next.delete(catId);
      else next.add(catId);
      return next;
    });
  };

  const handleBack = () => {
    setError('');
    setShowAllConfirmDrugs(false);
    if (step === 'select-drugs') {
      setStep('choose-mode');
    } else if (step === 'select-target') {
      setStep(mode === 'drugs-only' ? 'select-drugs' : 'choose-mode');
    } else if (step === 'confirm') {
      setStep('select-target');
    }
  };

  const handleNextFromDrugs = () => {
    if (selectedDrugIds.size === 0) {
      setError('يرجى تحديد دواء واحد على الأقل للمتابعة.');
      return;
    }
    setError('');
    setStep('select-target');
  };

  const handleNextFromTarget = () => {
    if (!selectedTargetKey) {
      setError('يرجى اختيار التصنيف المستهدف أولاً.');
      return;
    }
    if (mode === 'drugs-only' && !resolvedTargetId) {
      setError('لا يمكن نقل الأدوية إلى الجذر مباشرة، يرجى اختيار تصنيف مستهدف.');
      return;
    }
    if (isCategoryMove && resolvedTargetId === sourceCategory.parentId) {
      setError('التصنيف موجود بالفعل في هذا الموقع.');
      return;
    }
    setError('');
    setStep('confirm');
  };

  const handleConfirmMove = async () => {
    if (submitLockRef.current || submitting || !mode) return;
    if (!selectedTargetKey) {
      setError('يرجى اختيار التصنيف المستهدف.');
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    setError('');

    try {
      let message = '';
      if (mode === 'category-only') {
        const res = await moveCategoryOnly(sourceCategory.id, resolvedTargetId);
        message =
          res.retainedDrugsCount > 0
            ? `تم نقل بنية التصنيف فقط مع بقاء ${res.retainedDrugsCount} دواء محفوظة في مكانها الأصلي.`
            : 'تم نقل بنية التصنيف فقط بنجاح.';
      } else if (mode === 'category-with-drugs') {
        await moveCategory(sourceCategory.id, resolvedTargetId);
        message = `تم نقل التصنيف مع جميع تصنيفاته الفرعية وأدويته (${subtreeDrugs.length}) إلى الموقع الجديد.`;
      } else if (mode === 'drugs-only') {
        if (!resolvedTargetId) {
          throw new Error('يرجى اختيار تصنيف مستهدف للأدوية.');
        }
        const res = await moveDrugsBetweenCategories(
          sourceCategory.id,
          resolvedTargetId,
          Array.from(selectedDrugIds),
          { includeSubcategories }
        );
        if (res.movedCount === 0 && res.skippedAlreadyInTargetCount > 0) {
          message = `جميع الأدوية المحددة (${res.skippedAlreadyInTargetCount}) موجودة بالفعل في التصنيف المستهدف، ولم يتم إنشاء أي تكرار.`;
        } else if (res.skippedAlreadyInTargetCount > 0) {
          message = `تم نقل ${res.movedCount} دواء بنجاح، وتخطي ${res.skippedAlreadyInTargetCount} دواء لوجودها بالفعل في التصنيف المستهدف.`;
        } else {
          message = `تم نقل ${res.movedCount} دواء بنجاح إلى التصنيف المستهدف.`;
        }
      }

      await onSuccess({ mode, message });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تنفيذ عملية النقل.');
    } finally {
      setSubmitting(false);
      submitLockRef.current = false;
    }
  };

  // Recursive collapsible tree renderer (used when search query is empty)
  const renderTreeNodes = (nodes: CategoryTreeNode[], depth: number): React.ReactNode => {
    return nodes.map((node) => {
      const cat = node.category;
      const hasChildren = node.children.length > 0;
      const isExpanded = expandedIds.has(cat.id);
      const { disabled, reason } = isTargetDisabled(cat.id);
      const isSelected = selectedTargetKey === cat.id;
      const alreadyCount = targetAlreadyExistsCountMap.get(cat.id) || 0;
      const isCurrentParent = isCategoryMove && sourceCategory.parentId === cat.id;

      return (
        <li key={cat.id} className="space-y-1">
          <div
            style={{ paddingRight: `${6 + Math.min(depth, 5) * 16}px` }}
            className={`w-full flex items-center gap-1.5 rounded-xl border py-2 pl-2.5 transition-colors ${
              disabled
                ? 'border-slate-100 dark:border-slate-800/70 bg-slate-50/80 dark:bg-slate-900/40 text-slate-400'
                : isSelected
                  ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/60 text-sky-950 dark:text-sky-100 ring-1 ring-sky-400/40'
                  : 'border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-950/35 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-800 dark:text-slate-200'
            }`}
          >
            {hasChildren ? (
              <button
                type="button"
                onClick={() => toggleExpand(cat.id)}
                aria-label={isExpanded ? 'إخفاء التصنيفات الفرعية' : 'عرض التصنيفات الفرعية'}
                aria-expanded={isExpanded}
                className="w-6 h-6 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-700/70 shrink-0 cursor-pointer"
              >
                {isExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronLeft className="w-3.5 h-3.5" />
                )}
              </button>
            ) : (
              <span className="w-6 h-6 shrink-0" aria-hidden="true" />
            )}

            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                if (disabled) return;
                setSelectedTargetKey(cat.id);
                setError('');
              }}
              className={`min-w-0 flex-1 flex items-center justify-between gap-2 text-right ${
                disabled ? 'cursor-not-allowed' : 'cursor-pointer'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                {disabled ? (
                  <Ban className="w-4 h-4 text-slate-400 shrink-0" />
                ) : (
                  <CategoryIcon
                    name={cat.icon || 'folder'}
                    className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div
                    dir="auto"
                    className="text-xs font-semibold break-words [overflow-wrap:anywhere]"
                  >
                    {cat.nameAr || cat.nameEn}
                  </div>
                  {cat.nameAr && cat.nameEn && cat.nameAr.toLowerCase() !== cat.nameEn.toLowerCase() && (
                    <div
                      dir="ltr"
                      style={{ textAlign: 'right' }}
                      className="text-[10px] text-slate-500 dark:text-slate-400 break-words [overflow-wrap:anywhere]"
                    >
                      {cat.nameEn}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {reason ? (
                  <span className="text-[10px] text-slate-400 font-medium">{reason}</span>
                ) : isCurrentParent ? (
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                    الموقع الحالي
                  </span>
                ) : mode === 'drugs-only' && alreadyCount > 0 ? (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-200 tabular-nums">
                    موجود بالفعل: {alreadyCount}
                  </span>
                ) : hasChildren ? (
                  <span className="text-[10px] text-slate-400 tabular-nums">
                    {node.children.length}
                  </span>
                ) : null}
                {isSelected && <Check className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />}
              </div>
            </button>
          </div>
          {hasChildren && isExpanded && (
            <ul className="space-y-1">{renderTreeNodes(node.children, depth + 1)}</ul>
          )}
        </li>
      );
    });
  };

  // Confirmation drugs preview list
  const confirmDrugs: Array<{ id: string; title: string; subtitle?: string; status?: 'move' | 'skip' | 'stay' }> = (() => {
    if (mode === 'drugs-only') {
      return selectedDrugsList.map((d) => ({
        id: d.id,
        title: getDrugMoveDisplayLabel(d),
        subtitle: getDrugSubtitle(d),
        status: alreadyInTargetSet.has(d.id) ? 'skip' : 'move',
      }));
    }
    if (mode === 'category-with-drugs') {
      return subtreeDrugs.map((d) => ({
        id: d.id,
        title: getDrugMoveDisplayLabel(d),
        subtitle: getDrugSubtitle(d),
        status: 'move',
      }));
    }
    if (mode === 'category-only' && categoryOnlyPlan) {
      return categoryOnlyPlan.drugUpdates.map((u) => ({
        id: u.drugId,
        title: u.drugLabel,
        status: 'stay',
      }));
    }
    return [];
  })();

  const visibleConfirmDrugs = showAllConfirmDrugs ? confirmDrugs : confirmDrugs.slice(0, 40);
  const hiddenConfirmCount = Math.max(0, confirmDrugs.length - visibleConfirmDrugs.length);
  const allFilteredSelected =
    filteredDrugs.length > 0 && filteredDrugs.every((d) => selectedDrugIds.has(d.id));

  const modalTitle =
    step === 'choose-mode'
      ? `نقل: ${getCategoryDisplayLabel(sourceCategory)}`
      : step === 'select-drugs'
        ? 'اختيار الأدوية المراد نقلها'
        : step === 'select-target'
          ? 'اختيار التصنيف المستهدف'
          : 'مراجعة وتأكيد النقل';

  const canConfirm =
    mode === 'drugs-only'
      ? Boolean(drugsOnlyPlan?.valid && drugsOnlyPlan.drugUpdates.length > 0)
      : mode === 'category-only'
        ? Boolean(categoryOnlyPlan?.valid)
        : mode === 'category-with-drugs'
          ? Boolean(selectedTargetKey && resolvedTargetId !== sourceCategory.parentId)
          : false;

  const modalContent = (
    <div
      className="fixed inset-0 z-50 w-full max-w-full h-[100dvh] flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-2 sm:p-4 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label={modalTitle}
      dir="rtl"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="w-full max-w-[calc(100vw-1rem)] sm:max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden max-h-[calc(100dvh-1rem)] sm:max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0 bg-sky-50/50 dark:bg-sky-950/25">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-xl bg-sky-600 text-white flex items-center justify-center shrink-0 mt-0.5">
              {mode === 'category-only' ? (
                <FolderOutput className="w-4.5 h-4.5" />
              ) : mode === 'drugs-only' ? (
                <Pill className="w-4.5 h-4.5" />
              ) : (
                <FolderInput className="w-4.5 h-4.5" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h2
                dir="auto"
                className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-snug break-words [overflow-wrap:anywhere]"
              >
                {modalTitle}
              </h2>
              <p
                dir="auto"
                className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 break-words"
              >
                {mode ? MODE_LABELS[mode] : 'اختر نوع النقل المطلوب'} · المصدر: {sourcePathLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-3.5 overflow-y-auto overscroll-contain flex-1">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-medium flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* STEP 1: Choose Move Mode */}
          {step === 'choose-mode' && (
            <div className="space-y-3">
              <p className="text-xs text-slate-600 dark:text-slate-300">
                اختر كيف تريد تنفيذ عملية النقل — لن يتم تنفيذ أي تغيير قبل مراجعة التفاصيل والتأكيد الصريح:
              </p>

              {/* Option 1: Category Only */}
              <button
                type="button"
                onClick={() => handleChooseMode('category-only')}
                className="w-full text-right p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950/40 hover:border-sky-500 hover:bg-sky-50/60 dark:hover:bg-sky-950/35 transition-colors flex items-start gap-3 cursor-pointer"
              >
                <div className="w-10 h-10 rounded-xl bg-sky-100 dark:bg-sky-900/60 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0 mt-0.5">
                  <FolderOutput className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      1. نقل التصنيف فقط
                    </span>
                    {sourceDescendants.size > 0 && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 tabular-nums">
                        {sourceDescendants.size} تصنيف فرعي
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    نقل بنية التصنيف وتصنيفاته الفرعية إلى موقع آخر دون نقل الأدوية التابعة لها؛ تبقى الأدوية محفوظة في مكانها الأصلي.
                  </p>
                </div>
              </button>

              {/* Option 2: Category With Drugs */}
              <button
                type="button"
                onClick={() => handleChooseMode('category-with-drugs')}
                className="w-full text-right p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950/40 hover:border-sky-500 hover:bg-sky-50/60 dark:hover:bg-sky-950/35 transition-colors flex items-start gap-3 cursor-pointer"
              >
                <div className="w-10 h-10 rounded-xl bg-sky-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                  <FolderInput className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      2. نقل التصنيف مع الأدوية
                    </span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 tabular-nums">
                      {subtreeDrugs.length} دواء · {sourceDescendants.size} فرعي
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    نقل التصنيف مع جميع تصنيفاته الفرعية والأدوية التابعة له مع الحفاظ على ملفات الأدوية الأصلية وصورها وباركوداتها.
                  </p>
                </div>
              </button>

              {/* Option 3: Drugs Only */}
              <button
                type="button"
                disabled={directSourceDrugs.length === 0}
                onClick={() => handleChooseMode('drugs-only')}
                className={`w-full text-right p-4 rounded-xl border transition-colors flex items-start gap-3 ${
                  directSourceDrugs.length === 0
                    ? 'border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/50 opacity-60 cursor-not-allowed'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950/40 hover:border-sky-500 hover:bg-sky-50/60 dark:hover:bg-sky-950/35 cursor-pointer'
                }`}
              >
                <div className="w-10 h-10 rounded-xl bg-sky-100 dark:bg-sky-900/60 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0 mt-0.5">
                  <Pill className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      3. نقل الأدوية فقط
                    </span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 tabular-nums">
                      {directSourceDrugs.length} دواء مباشر
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {directSourceDrugs.length === 0
                      ? 'لا توجد أدوية مرتبطة مباشرة بهذا التصنيف حالياً لنقلها.'
                      : 'اختر يدوياً دواءً واحداً أو عدة أدوية لنقلها إلى تصنيف آخر دون نقل التصنيف أو التأثير على روابطها الأخرى.'}
                  </p>
                </div>
              </button>
            </div>
          )}

          {/* STEP 2 (drugs-only): Select Drugs */}
          {step === 'select-drugs' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                  المحدد: <span className="text-sky-700 dark:text-sky-300 font-bold">{selectedDrugIds.size}</span> من{' '}
                  {directSourceDrugs.length} دواء
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={filteredDrugs.length === 0 || allFilteredSelected}
                    onClick={handleSelectAllFiltered}
                    className="px-2.5 py-1 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100 text-[11px] font-semibold disabled:opacity-45 cursor-pointer"
                  >
                    تحديد الكل
                  </button>
                  <button
                    type="button"
                    disabled={selectedDrugIds.size === 0}
                    onClick={handleClearSelection}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold disabled:opacity-45 cursor-pointer"
                  >
                    إلغاء التحديد
                  </button>
                </div>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={drugSearchRef}
                  type="text"
                  value={drugQuery}
                  onChange={(e) => setDrugQuery(e.target.value)}
                  placeholder="ابحث ضمن أدوية هذا التصنيف..."
                  className="w-full pr-9 pl-9 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/40"
                />
                {drugQuery && (
                  <button
                    type="button"
                    onClick={() => setDrugQuery('')}
                    aria-label="مسح البحث"
                    className="p-1 rounded text-slate-400 hover:text-slate-600 absolute left-2 top-1/2 -translate-y-1/2 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {filteredDrugs.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  لا توجد أدوية مطابقة لعبارة البحث الحالية.
                </div>
              ) : (
                <ul className="space-y-1.5 max-h-[42dvh] overflow-y-auto overscroll-contain pl-1">
                  {filteredDrugs.map((drug) => {
                    const checked = selectedDrugIds.has(drug.id);
                    const title = getDrugMoveDisplayLabel(drug);
                    const subtitle = getDrugSubtitle(drug);
                    const otherLinksCount = Math.max(0, getAllDrugCategoryIds(drug).length - 1);
                    return (
                      <li key={drug.id}>
                        <button
                          type="button"
                          onClick={() => toggleDrug(drug.id)}
                          aria-pressed={checked}
                          className={`w-full flex items-center gap-3 rounded-xl border px-3 py-2.5 text-right transition-colors cursor-pointer ${
                            checked
                              ? 'border-sky-500 bg-sky-50/90 dark:bg-sky-950/50'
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
                          {otherLinksCount > 0 && (
                            <span
                              title="مرتبط بتصنيفات أخرى — ستبقى روابطه الأخرى محفوظة"
                              className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0 tabular-nums"
                            >
                              +{otherLinksCount} تصنيف آخر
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

          {/* STEP 3: Select Target Category (Live Search + Expandable Tree) */}
          {step === 'select-target' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {mode === 'drugs-only'
                    ? `اختر التصنيف المستهدف لنقل الأدوية المحددة (${selectedDrugIds.size}):`
                    : 'اختر الموقع الجديد للتصنيف:'}
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <FolderTree className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  <span>{hasTargetQuery ? 'نتائج البحث' : 'تصفح الشجرة أو ابحث'}</span>
                </span>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-sky-600 dark:text-sky-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={targetSearchRef}
                  type="text"
                  value={targetQuery}
                  onChange={(e) => setTargetQuery(e.target.value)}
                  placeholder="ابحث بالعربي أو الإنجليزي من أول حرف..."
                  className="w-full pr-9 pl-9 py-2.5 rounded-xl border-2 border-sky-200 dark:border-sky-800 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/25"
                />
                {targetQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setTargetQuery('');
                      targetSearchRef.current?.focus();
                    }}
                    aria-label="مسح البحث"
                    className="p-1 rounded text-slate-400 hover:text-slate-600 absolute left-2 top-1/2 -translate-y-1/2 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Root destination option for category moves */}
              {isCategoryMove && !hasTargetQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTargetKey(ROOT_TARGET_KEY);
                    setError('');
                  }}
                  className={`w-full flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-right transition-colors cursor-pointer ${
                    selectedTargetKey === ROOT_TARGET_KEY
                      ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/60 text-sky-950 dark:text-sky-100 ring-1 ring-sky-400/40'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 hover:bg-sky-50/50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Layers className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                    <span className="text-xs font-bold">المستوى الرئيسي (تصنيف جذري)</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {sourceCategory.parentId === null && (
                      <span className="text-[10px] text-slate-500">الموقع الحالي</span>
                    )}
                    {selectedTargetKey === ROOT_TARGET_KEY && (
                      <Check className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    )}
                  </div>
                </button>
              )}

              {hasTargetQuery ? (
                rankedTargetItems.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    لا توجد تصنيفات مطابقة لعبارة البحث الحالية.
                  </div>
                ) : (
                  <ul className="space-y-1.5 max-h-[42dvh] overflow-y-auto overscroll-contain pl-1">
                    {rankedTargetItems.map((ranked) => {
                      const entry = ranked.item;
                      const { disabled, reason } = isTargetDisabled(entry.categoryId);
                      const isSelected = selectedTargetKey === entry.categoryId;
                      const alreadyCount = targetAlreadyExistsCountMap.get(entry.categoryId) || 0;
                      const isCurrentParent = isCategoryMove && sourceCategory.parentId === entry.categoryId;
                      return (
                        <li key={entry.categoryId}>
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => {
                              if (disabled) return;
                              setSelectedTargetKey(entry.categoryId);
                              setError('');
                            }}
                            className={`w-full flex items-center justify-between gap-2 rounded-xl border py-2.5 px-3 text-right transition-colors ${
                              disabled
                                ? 'border-slate-100 dark:border-slate-800/70 bg-slate-50 dark:bg-slate-900/50 text-slate-400 cursor-not-allowed'
                                : isSelected
                                  ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/60 text-sky-950 dark:text-sky-100 ring-1 ring-sky-400/40 cursor-pointer'
                                  : 'border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-950/35 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-800 dark:text-slate-200 cursor-pointer'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              {disabled ? (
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
                                      style={{ textAlign: 'right' }}
                                      className="text-[10px] text-slate-500 dark:text-slate-400 break-words [overflow-wrap:anywhere]"
                                    >
                                      <HighlightedText segments={ranked.enPathSegments} />
                                    </div>
                                  )}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {reason ? (
                                <span className="text-[10px] text-slate-400 font-medium">
                                  {reason}
                                </span>
                              ) : isCurrentParent ? (
                                <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                                  الموقع الحالي
                                </span>
                              ) : (
                                mode === 'drugs-only' &&
                                alreadyCount > 0 && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-200 tabular-nums">
                                    موجود بالفعل: {alreadyCount}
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
                )
              ) : (
                <ul className="space-y-1 max-h-[38dvh] overflow-y-auto overscroll-contain pl-1">
                  {renderTreeNodes(categoryTree, 0)}
                </ul>
              )}
            </>
          )}

          {/* STEP 4: Confirmation & Review */}
          {step === 'confirm' && mode && (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/80 dark:bg-sky-950/40 px-3.5 py-2.5 text-xs">
                <span className="font-medium text-sky-800 dark:text-sky-200">نوع العملية:</span>
                <span className="font-bold text-sky-950 dark:text-white">
                  {MODE_LABELS[mode]}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3 space-y-1">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    المصدر
                  </div>
                  <div dir="auto" className="font-bold text-slate-900 dark:text-slate-100 break-words">
                    {sourcePathLabel}
                  </div>
                </div>
                <div className="rounded-xl border border-sky-300 dark:border-sky-700 bg-sky-50/70 dark:bg-sky-950/40 p-3 space-y-1">
                  <div className="text-[11px] font-medium text-sky-700 dark:text-sky-300">
                    التصنيف المستهدف
                  </div>
                  <div dir="auto" className="font-bold text-sky-950 dark:text-sky-100 break-words">
                    {targetPathLabel}
                  </div>
                </div>
              </div>

              {/* Drugs breakdown */}
              {confirmDrugs.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/30 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Pill className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                      <span>
                        {mode === 'category-only'
                          ? `أدوية ستبقى في مكانها الأصلي (${confirmDrugs.length})`
                          : `الأدوية المشمولة بالنقل (${confirmDrugs.length})`}
                      </span>
                    </div>
                    {mode === 'drugs-only' && drugsOnlyPlan && (
                      <div className="flex items-center gap-1.5 text-[11px] font-bold tabular-nums">
                        <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200">
                          سيُنقل: {drugsOnlyPlan.drugUpdates.length}
                        </span>
                        {drugsOnlyPlan.alreadyInTargetDrugIds.length > 0 && (
                          <span className="px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200">
                            موجود مسبقاً: {drugsOnlyPlan.alreadyInTargetDrugIds.length}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <ul className="space-y-1.5 max-h-48 overflow-y-auto pl-1">
                    {visibleConfirmDrugs.map((item) => (
                      <li
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/60 px-2.5 py-1.5 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <span dir="auto" className="font-semibold text-slate-900 dark:text-slate-100 break-words">
                            {item.title}
                          </span>
                          {item.subtitle && (
                            <span dir="auto" className="mr-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                              ({item.subtitle})
                            </span>
                          )}
                        </div>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded shrink-0 border ${
                            item.status === 'skip'
                              ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800/70'
                              : item.status === 'stay'
                                ? 'bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-200 border-sky-200 dark:border-sky-800/70'
                                : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800/70'
                          }`}
                        >
                          {item.status === 'skip'
                            ? 'موجود بالفعل — سيُتخطى'
                            : item.status === 'stay'
                              ? 'سيبقى بمكانه'
                              : 'سيُنقل'}
                        </span>
                      </li>
                    ))}
                  </ul>

                  {hiddenConfirmCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowAllConfirmDrugs(true)}
                      className="w-full py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-50/60 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      عرض باقي الأدوية ({hiddenConfirmCount})
                    </button>
                  )}
                </div>
              )}

              {/* Mode-specific safety explanation */}
              {mode === 'drugs-only' &&
                drugsOnlyPlan &&
                drugsOnlyPlan.alreadyInTargetDrugIds.length > 0 && (
                  <div className="rounded-xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/80 dark:bg-amber-950/40 p-3 text-xs text-amber-950 dark:text-amber-100 leading-relaxed flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      يوجد {drugsOnlyPlan.alreadyInTargetDrugIds.length} دواء محدد موجود بالفعل في التصنيف المستهدف — سيتم تخطيه لمنع التكرار دون حذف أي سجل.
                    </span>
                  </div>
                )}

              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/70 dark:bg-emerald-950/35 p-3 text-xs text-emerald-950 dark:text-emerald-100 leading-relaxed flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  {mode === 'category-only' ? (
                    sourceCategory.parentId ? (
                      <>
                        سيتم نقل بنية التصنيف وتصنيفاته الفرعية ({sourceDescendants.size}) دون نقل الأدوية. جميع الأدوية التابعة ستبقى محفوظة ضمن <strong>{originalParentPathLabel}</strong> دون حذف أي بيانات أو صور أو باركود.
                      </>
                    ) : (
                      <>
                        سيتم نقل بنية التصنيف وتصنيفاته الفرعية ({sourceDescendants.size}) دون نقل الأدوية. الأدوية المرتبطة بتصنيفات أخرى ستحتفظ بها، والأدوية غير المرتبطة بتصنيف آخر ستبقى محفوظة كأدوية <strong>غير مصنفة</strong> دون حذف أي ملف أو صورة.
                      </>
                    )
                  ) : mode === 'category-with-drugs' ? (
                    <>
                      سيتم نقل التصنيف وتصنيفاته الفرعية ({sourceDescendants.size}) مع جميع أدويته ({subtreeDrugs.length}) إلى الموقع الجديد مع الاحتفاظ بملفات الأدوية الأصلية وجميع صورها ومرفقاتها وباركوداتها وروابطها الأخرى.
                    </>
                  ) : (
                    <>
                      ستتم إزالة علاقة الأدوية المنقولة بالتصنيف المصدر فقط وإضافتها للتصنيف المستهدف. ستبقى جميع الروابط الأخرى والصور والمرفقات والباركود محفوظة تماماً دون إنشاء نسخ مكررة.
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 bg-slate-50/60 dark:bg-slate-900/80">
          <div className="flex items-center gap-2">
            {step !== 'choose-mode' &&
              !(isDirectPreselectedDrugsMove && step === 'select-target') && (
              <button
                type="button"
                disabled={submitting}
                onClick={handleBack}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                <span>رجوع</span>
              </button>
            )}
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              إلغاء
            </button>
          </div>

          <div className="flex items-center gap-2">
            {step === 'select-drugs' && (
              <button
                type="button"
                disabled={selectedDrugIds.size === 0}
                onClick={handleNextFromDrugs}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold disabled:opacity-45 cursor-pointer"
              >
                <span>التالي</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            )}
            {step === 'select-target' && (
              <button
                type="button"
                disabled={!selectedTargetKey}
                onClick={handleNextFromTarget}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold disabled:opacity-45 cursor-pointer"
              >
                <span>التالي</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            )}
            {step === 'confirm' && (
              <button
                type="button"
                disabled={submitting || !canConfirm}
                onClick={() => void handleConfirmMove()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold disabled:opacity-45 cursor-pointer"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{submitting ? 'جاري النقل...' : 'تأكيد النقل'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};

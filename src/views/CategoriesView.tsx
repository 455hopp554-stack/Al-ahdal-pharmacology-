import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  Edit3,
  FolderInput,
  FolderPlus,
  FolderTree,
  Link2,
  MoveRight,
  Pill,
  Plus,
  Trash2,
  Unlink,
} from 'lucide-react';
import type { Category, ChangeHistoryEntry, DrugFull } from '../types/pharmacology';
import {
  getDescendantCategoryIds,
  unlinkCategoryFromLinkGroup,
  unlinkDrugFromCategory,
} from '../db/database';
import { getScopedLocalStorageKey } from '../utils/storageScope';
import {
  buildCategoryTree,
  compareCategoriesByOrder,
  getCategoryDepth,
  getCategoryPath,
  type CategoryTreeNode,
} from '../utils/categoriesTree';
import { DrugCard } from '../components/DrugCard';
import type { CategoryLevelMode } from '../components/CategoryModal';
import { CategoryHierarchyBadges } from '../components/CategoryHierarchyBadges';
import { CategoryIcon } from '../components/CategoryIcon';
import { CategoryDirectDrugsList } from '../components/CategoryDirectDrugsList';
import {
  CategoryMedicalInfoPanel,
  CategoryMedicalInfoToggle,
} from '../components/CategoryMedicalInfoPanel';
import { MultiCategoryStarBadge } from '../components/MultiCategoryStarBadge';
import { LegacyCategoryLinksReviewModal } from '../components/LegacyCategoryLinksReviewModal';
import { useConfirmDelete } from '../components/DoubleConfirmDeleteProvider';
import { FormattedText } from '../components/FormattedText';
import { sortDrugsMarketAvailableFirst } from '../utils/drugSorting';
import { countPopulatedMedicalInfoSections } from '../utils/categoryMedicalInfo';
import {
  buildCategoryPathLabel,
  buildOtherCategoryCopyCountMap,
  getAllDrugCategoryIds,
  getLinkedSiblingCategories,
  isDrugInCategory,
  isDrugInCategorySet,
  scanExistingLinkedCategories,
} from '../utils/multiCategoryDrug';
import { hasRichTextContent } from '../utils/richText';

function resolveCategoryDisplayNames(cat: Pick<Category, 'nameEn' | 'nameAr'>) {
  const en = typeof cat.nameEn === 'string' ? cat.nameEn.trim() : '';
  const ar = typeof cat.nameAr === 'string' ? cat.nameAr.trim() : '';
  const primary = en || ar;
  const primaryIsEnglish = Boolean(en);
  const secondary = en && ar && ar.toLowerCase() !== en.toLowerCase() ? ar : '';
  return { en, ar, primary, primaryIsEnglish, secondary };
}

interface CategoriesViewProps {
  categories: Category[];
  drugs: DrugFull[];
  changeHistory?: ChangeHistoryEntry[];
  selectedCategoryId: string | null;
  compareIds: string[];
  onSelectCategory: (categoryId: string | null) => void;
  onCreateCategory: (parentId: string | null, levelMode?: CategoryLevelMode) => void;
  onEditCategory: (category: Category) => void;
  onMoveCategory: (category: Category) => void;
  onMoveSelectedDrugs?: (
    sourceCategory: Category,
    drugIds: string[],
    includeSubcategories: boolean
  ) => void;
  selectionResetToken?: number;
  onCopyCategory?: (category: Category) => void;
  onDeleteCategory: (category: Category) => void;
  onReorderCategory: (categoryId: string, direction: 'up' | 'down') => void | Promise<void>;
  onAddDrugInCategory: (categoryId: string | null) => void;
  onOpenDrug: (drugId: string, categoryContextId?: string | null) => void;
  onOpenFullSheet?: (drugId: string) => void;
  onToggleFavorite: (drugId: string) => void;
  onToggleCompare: (drugId: string) => void;
  onToggleMarketAvailable?: (drugId: string) => void;
  onLinksChanged?: (updatedDrugIds?: string[]) => Promise<void> | void;
}

const CATEGORY_DRUGS_PAGE_SIZE = 40;

const CategoriesViewInner: React.FC<CategoriesViewProps> = ({
  categories,
  drugs,
  changeHistory = [],
  selectedCategoryId,
  compareIds,
  onSelectCategory,
  onCreateCategory,
  onEditCategory,
  onMoveCategory,
  onMoveSelectedDrugs,
  selectionResetToken = 0,
  onCopyCategory,
  onDeleteCategory,
  onReorderCategory,
  onAddDrugInCategory,
  onOpenDrug,
  onOpenFullSheet,
  onToggleFavorite,
  onToggleCompare,
  onToggleMarketAvailable,
  onLinksChanged,
}) => {
  const { requestDelete } = useConfirmDelete();
  const [reorderingId, setReorderingId] = useState<string | null>(null);
  const [legacyReviewOpen, setLegacyReviewOpen] = useState(false);
  const [linkStatusMsg, setLinkStatusMsg] = useState('');
  const [visibleDrugsLimit, setVisibleDrugsLimit] = useState(CATEGORY_DRUGS_PAGE_SIZE);
  const [selectedDrugIds, setSelectedDrugIds] = useState<Set<string>>(() => new Set());
  const [medicalInfoOpen, setMedicalInfoOpen] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(
        getScopedLocalStorageKey('pharmacology_categories_expanded_v1')
      );
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return new Set(parsed.filter((x): x is string => typeof x === 'string'));
        }
      }
    } catch {
      // Ignore storage errors
    }
    return new Set();
  });
  const [includeSubcategories, setIncludeSubcategories] = useState(true);

  const tree = useMemo(() => buildCategoryTree(categories, drugs), [categories, drugs]);
  const treeNodeMap = useMemo(() => {
    const map = new Map<string, CategoryTreeNode>();
    const visit = (node: CategoryTreeNode) => {
      map.set(node.category.id, node);
      for (let i = 0; i < node.children.length; i++) {
        visit(node.children[i]);
      }
    };
    for (let i = 0; i < tree.length; i++) {
      visit(tree[i]);
    }
    return map;
  }, [tree]);
  const unassignedDrugCount = useMemo(
    () => drugs.reduce((acc, d) => (getAllDrugCategoryIds(d).length > 0 ? acc : acc + 1), 0),
    [drugs]
  );
  const compareIdSet = useMemo(() => new Set(compareIds), [compareIds]);
  const otherCopyCountMap = useMemo(
    () => buildOtherCategoryCopyCountMap(drugs, categories),
    [drugs, categories]
  );
  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === selectedCategoryId) || null,
    [categories, selectedCategoryId]
  );
  const selectedLinkedSiblings = useMemo(
    () =>
      selectedCategory
        ? getLinkedSiblingCategories(selectedCategory.id, categories, false)
        : [],
    [selectedCategory, categories]
  );
  const legacyReviewGroups = useMemo(
    () =>
      scanExistingLinkedCategories(categories, drugs, changeHistory).filter(
        (g) => g.status === 'legacy_needs_review'
      ),
    [categories, drugs, changeHistory]
  );
  const selectedDepth = useMemo(
    () => (selectedCategory ? getCategoryDepth(selectedCategory.id, categories) : -1),
    [selectedCategory, categories]
  );
  const breadcrumb = useMemo(
    () => getCategoryPath(selectedCategoryId, categories),
    [selectedCategoryId, categories]
  );

  const handleUnlinkSelectedCategory = async (category: Category) => {
    const siblings = getLinkedSiblingCategories(category.id, categories, false);
    if (siblings.length === 0) return;
    const categoryPath = buildCategoryPathLabel(category.id, categories);
    const siblingPaths = siblings.map((s) => buildCategoryPathLabel(s.id, categories));
    const hasRemainingLinks = siblings.length >= 2;
    const remainingLinksLabel = siblingPaths.join(' ↔ ');

    await requestDelete({
      variant: 'unlink',
      itemName: categoryPath,
      itemType: 'فك ربط تصنيف',
      firstTitle: 'طلب فك ربط هذا التصنيف',
      firstStepLabel: 'الخطوة 1 من 2 · مراجعة فك الربط',
      firstWarning:
        'فك ربط التصنيف يفصل العلاقة بين التصنيفات فقط. لن يتم حذف أي دواء أو صورة أو ملاحظة، ولن تتأثر أي روابط فردية للأدوية المرتبطة مسبقاً.',
      firstCancelLabel: 'إلغاء',
      firstContinueLabel: 'متابعة فك الربط',
      finalTitle: 'تأكيد فك الربط نهائياً؟',
      finalStepLabel: 'الخطوة 2 من 2 · تأكيد نهائي',
      finalMessage: hasRemainingLinks
        ? `هل تريد فك ارتباط «${categoryPath}» فقط عن بقية التصنيفات المرتبطة؟`
        : `هل تريد فك ارتباط «${categoryPath}» عن «${siblingPaths[0]}»؟`,
      finalCancelLabel: 'تراجع',
      finalConfirmLabel: 'نعم، فك الربط',
      impactLabel: 'النتيجة بعد فك الربط',
      impactNote:
        'سيتم فصل ارتباط هذا التصنيف عن التصنيفات الموضحة أعلاه فقط. جميع الأدوية وروابطها الفردية وصورها وملاحظاتها ستبقى كما هي تماماً دون أي حذف أو تغيير.',
      detailsList: {
        title: hasRemainingLinks
          ? `التصنيفات المرتبطة التي سيتم فك ارتباطها مع «${categoryPath}» (${siblingPaths.length}):`
          : 'التصنيف المرتبط الذي سيتم فك الارتباط معه:',
        items: siblingPaths,
      },
      secondaryNote: hasRemainingLinks
        ? `الروابط بين التصنيفات المتبقية (${remainingLinksLabel}) ستبقى كما هي ولن يتم فكها.`
        : undefined,
      outcomeNote:
        'اضغط «تراجع» لإبقاء ربط التصنيف كما هو، أو «نعم، فك الربط» لفصل التصنيف فقط مع الاحتفاظ بجميع الأدوية وروابطها الفردية.',
      successMessage: hasRemainingLinks
        ? `تم فك ارتباط «${categoryPath}» مع بقاء جميع الأدوية وروابطها الفردية محفوظة.`
        : `تم فك ارتباط «${categoryPath}» مع الاحتفاظ بجميع الأدوية وروابطها الفردية في التصنيفين.`,
      onConfirm: async () => {
        const res = await unlinkCategoryFromLinkGroup(category.id);
        await onLinksChanged?.(res.updatedDrugIds);
        setLinkStatusMsg(
          hasRemainingLinks
            ? `تم فك ربط «${categoryPath}» بنجاح مع الاحتفاظ بجميع الأدوية وروابطها الفردية وبقاء الربط بين (${remainingLinksLabel}).`
            : `تم فك ربط «${categoryPath}» بنجاح مع الاحتفاظ بجميع الأدوية وروابطها الفردية في التصنيفين.`
        );
      },
    });
  };

  const handleUnlinkDrugFromCategory = async (drug: DrugFull, categoryIdToRemove: string) => {
    const catLabel = buildCategoryPathLabel(categoryIdToRemove, categories);
    const drugLabel = (drug.brandName || drug.genericName || 'الدواء').trim();
    const otherCatsCount = Math.max(
      0,
      getAllDrugCategoryIds(drug).filter((cid) => cid !== categoryIdToRemove).length
    );

    await requestDelete({
      variant: 'unlink',
      itemName: `${drugLabel} — من «${catLabel}»`,
      itemType: 'إزالة علاقة الدواء بهذا التصنيف فقط',
      firstTitle: 'إزالة الدواء من هذا التصنيف فقط',
      firstCancelLabel: 'إلغاء',
      firstContinueLabel: 'متابعة الإزالة',
      finalTitle: 'تأكيد إزالة الدواء من هذا التصنيف؟',
      finalCancelLabel: 'تراجع',
      finalConfirmLabel: 'نعم، إزالة من هذا التصنيف',
      impactLabel: 'أثر الإزالة',
      impactNote:
        otherCatsCount === 0
          ? 'سيتم إزالة علاقة الدواء بهذا التصنيف فقط وسيصبح «غير مصنف». ملف الدواء الأصلي وجميع صوره وباركوده ومعلوماته ستبقى محفوظة بالكامل.'
          : `سيتم إزالة علاقة الدواء بتصنيف «${catLabel}» فقط. سيبقى ملف الدواء الأصلي محفوظاً وظاهراً في بقية التصنيفات المرتبط بها (${otherCatsCount}).`,
      outcomeNote:
        'لا يتم حذف ملف الدواء الأصلي بهذا الإجراء. الحذف النهائي يتم من داخل ملف الدواء فقط عبر أمر حذف مستقل.',
      recoverable: true,
      onConfirm: async () => {
        await unlinkDrugFromCategory(drug.id, categoryIdToRemove);
        await onLinksChanged?.([drug.id]);
        setLinkStatusMsg(
          otherCatsCount === 0
            ? `تمت إزالة «${drugLabel}» من تصنيف «${catLabel}» فقط وبقي ملفه الأصلي محفوظاً.`
            : `تمت إزالة «${drugLabel}» من تصنيف «${catLabel}» فقط وبقي ظاهراً في ${otherCatsCount} تصنيف آخر.`
        );
      },
    });
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(
          getScopedLocalStorageKey('pharmacology_categories_expanded_v1'),
          JSON.stringify(Array.from(next))
        );
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const childCategories = useMemo(() => {
    return categories
      .filter((c) => (c.parentId || null) === (selectedCategoryId || null))
      .sort(compareCategoriesByOrder);
  }, [categories, selectedCategoryId]);

  const handleReorder = async (
    categoryId: string,
    direction: 'up' | 'down',
    e: React.MouseEvent
  ) => {
    e.stopPropagation();
    if (reorderingId) return;
    setReorderingId(categoryId);
    try {
      await onReorderCategory(categoryId, direction);
    } finally {
      setReorderingId(null);
    }
  };

  const filteredDrugs = useMemo(() => {
    if (!selectedCategoryId) {
      return sortDrugsMarketAvailableFirst(
        drugs.filter((d) => getAllDrugCategoryIds(d).length === 0)
      );
    }
    if (!includeSubcategories) {
      return sortDrugsMarketAvailableFirst(
        drugs.filter((d) => isDrugInCategory(d, selectedCategoryId, categories))
      );
    }
    const desc = getDescendantCategoryIds(selectedCategoryId, categories);
    desc.add(selectedCategoryId);
    return sortDrugsMarketAvailableFirst(
      drugs.filter((d) => isDrugInCategorySet(d, desc, categories))
    );
  }, [drugs, selectedCategoryId, includeSubcategories, categories]);

  useEffect(() => {
    setVisibleDrugsLimit(CATEGORY_DRUGS_PAGE_SIZE);
  }, [selectedCategoryId, includeSubcategories]);

  // Never auto-select drugs when entering a category; clear stale selections after category switch or confirmed move
  useEffect(() => {
    setSelectedDrugIds(new Set());
  }, [selectedCategoryId, selectionResetToken]);

  // Comprehensive medical info panel stays hidden by default whenever opening or switching categories
  useEffect(() => {
    setMedicalInfoOpen(false);
  }, [selectedCategoryId]);

  // Prune IDs that are no longer visible in the current filtered list (e.g. after unlinking or toggling subcategories)
  useEffect(() => {
    setSelectedDrugIds((prev) => {
      if (prev.size === 0) return prev;
      const validIds = new Set(filteredDrugs.map((d) => d.id));
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [filteredDrugs]);

  const currentScopeCategoryIds = useMemo(() => {
    const ids = new Set<string>();
    if (!selectedCategoryId) return ids;
    ids.add(selectedCategoryId);
    if (includeSubcategories) {
      const desc = getDescendantCategoryIds(selectedCategoryId, categories);
      desc.forEach((id) => ids.add(id));
    }
    return ids;
  }, [selectedCategoryId, includeSubcategories, categories]);

  const resolveDrugCategoryIdInScope = (drug: DrugFull): string | null => {
    if (!selectedCategoryId) return null;
    const drugCats = getAllDrugCategoryIds(drug);
    if (drugCats.includes(selectedCategoryId)) return selectedCategoryId;
    if (includeSubcategories) {
      const matched = drugCats.find((cid) => currentScopeCategoryIds.has(cid));
      if (matched) return matched;
    }
    return selectedCategoryId;
  };

  const toggleSelectDrug = (drugId: string) => {
    setSelectedDrugIds((prev) => {
      const next = new Set(prev);
      if (next.has(drugId)) next.delete(drugId);
      else next.add(drugId);
      return next;
    });
  };

  const handleSelectAllFilteredDrugs = () => {
    setSelectedDrugIds(new Set(filteredDrugs.map((d) => d.id)));
  };

  const handleClearSelectedDrugs = () => {
    setSelectedDrugIds(new Set());
  };

  const selectedCountInView = selectedDrugIds.size;
  const allFilteredDrugsSelected =
    filteredDrugs.length > 0 && selectedCountInView === filteredDrugs.length;

  const visibleFilteredDrugs = useMemo(
    () =>
      filteredDrugs.length > visibleDrugsLimit
        ? filteredDrugs.slice(0, visibleDrugsLimit)
        : filteredDrugs,
    [filteredDrugs, visibleDrugsLimit]
  );
  const remainingFilteredCount = Math.max(0, filteredDrugs.length - visibleFilteredDrugs.length);
  const loadMoreCatRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (remainingFilteredCount <= 0) return;
    const node = loadMoreCatRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisibleDrugsLimit((prev) => prev + CATEGORY_DRUGS_PAGE_SIZE);
            break;
          }
        }
      },
      { rootMargin: '360px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [remainingFilteredCount, visibleFilteredDrugs.length]);

  const renderTreeNode = (
    node: CategoryTreeNode,
    siblingIndex: number,
    siblingsCount: number
  ) => {
    const isExpanded = expandedIds.has(node.category.id);
    const isSelected = selectedCategoryId === node.category.id;
    const hasChildren = node.children.length > 0;
    const isFirst = siblingIndex === 0;
    const isLast = siblingIndex === siblingsCount - 1;
    const isBusy = reorderingId !== null;

    const levelTone =
      node.depth === 0
        ? 'bg-sky-600 text-white'
        : node.depth === 1
          ? 'bg-indigo-600 text-white'
          : node.depth === 2
            ? 'bg-teal-600 text-white'
            : node.depth === 3
              ? 'bg-violet-600 text-white'
              : 'bg-amber-600 text-white';

    return (
      <div
        key={node.category.id}
        className={`select-none ${
          node.depth > 0
            ? 'mr-2.5 pr-1.5 sm:mr-4 sm:pr-2 border-r-2 border-slate-200 dark:border-slate-800'
            : ''
        }`}
      >
        <div
          className={`flex items-start justify-between gap-2 px-2 py-2 rounded-lg text-sm transition-colors ${
            isSelected
              ? 'bg-[#D6EAF8] dark:bg-sky-950/60 text-sky-900 dark:text-sky-200 font-semibold'
              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            {hasChildren ? (
              <button
                type="button"
                onClick={() => toggleExpand(node.category.id)}
                className="p-0.5 mt-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 shrink-0"
                aria-label={isExpanded ? 'طي' : 'توسيع'}
              >
                {isExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronLeft className="w-3.5 h-3.5" />
                )}
              </button>
            ) : (
              <span className="w-4 mt-1 inline-block shrink-0" />
            )}

            <span
              className={`w-6 h-6 mt-0.5 rounded-lg flex items-center justify-center shrink-0 ${levelTone}`}
              title={
                node.depth === 0
                  ? 'التصنيف الرئيسي'
                  : node.depth === 1
                    ? 'التصنيف الفرعي'
                    : node.depth === 2
                      ? 'التصنيف العميق'
                      : node.depth === 3
                        ? 'التصنيف الأدق'
                        : 'التصنيف التفصيلي'
              }
            >
              <CategoryIcon name={node.category.icon} className="w-3.5 h-3.5" />
            </span>

            {(() => {
              const { primary, primaryIsEnglish, secondary } = resolveCategoryDisplayNames(
                node.category
              );
              return (
                <div className="min-w-0 flex-1 flex items-start gap-1">
                  <button
                    type="button"
                    onClick={() => onSelectCategory(node.category.id)}
                    className="min-w-0 flex-1 text-right py-0.5 leading-snug whitespace-normal break-words [overflow-wrap:anywhere]"
                  >
                    {primary && (
                      <div
                        dir={primaryIsEnglish ? 'ltr' : 'rtl'}
                        style={primaryIsEnglish ? { textAlign: 'right' } : undefined}
                        className={`text-[13px] sm:text-sm font-semibold leading-snug whitespace-normal break-words [overflow-wrap:anywhere] ${
                          isSelected
                            ? 'text-sky-900 dark:text-sky-200'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {primary}
                      </div>
                    )}
                    {secondary && (
                      <div
                        dir="rtl"
                        className={`text-[11px] font-normal mt-0.5 leading-snug whitespace-normal break-words [overflow-wrap:anywhere] ${
                          isSelected
                            ? 'text-sky-800/90 dark:text-sky-300/90'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {secondary}
                      </div>
                    )}
                  </button>
                  <MultiCategoryStarBadge
                    mode="category"
                    categoryId={node.category.id}
                    categories={categories}
                    onOpenCategory={onSelectCategory}
                    className="mt-0.5"
                  />
                </div>
              );
            })()}
          </div>
          <div className="flex items-center gap-1 shrink-0 pt-0.5">
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                disabled={isFirst || isBusy}
                onClick={(e) => void handleReorder(node.category.id, 'up', e)}
                className={`p-0.5 rounded transition-colors ${
                  isFirst || isBusy
                    ? 'text-slate-300 dark:text-slate-600 cursor-not-allowed'
                    : 'text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-slate-200/70 dark:hover:bg-slate-700/70'
                }`}
                title="نقل للأعلى"
                aria-label={`نقل ${resolveCategoryDisplayNames(node.category).primary} للأعلى`}
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={isLast || isBusy}
                onClick={(e) => void handleReorder(node.category.id, 'down', e)}
                className={`p-0.5 rounded transition-colors ${
                  isLast || isBusy
                    ? 'text-slate-300 dark:text-slate-600 cursor-not-allowed'
                    : 'text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-slate-200/70 dark:hover:bg-slate-700/70'
                }`}
                title="نقل للأسفل"
                aria-label={`نقل ${resolveCategoryDisplayNames(node.category).primary} للأسفل`}
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              {onCopyCategory && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCopyCategory(node.category);
                  }}
                  className="p-0.5 rounded text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-slate-200/70 dark:hover:bg-slate-700/70 transition-colors"
                  title="ربط التصنيف"
                  aria-label={`ربط التصنيف — ${resolveCategoryDisplayNames(node.category).primary}`}
                >
                  <Link2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500 min-w-[1.25rem] text-center">
              {node.totalDrugCount}
            </span>
          </div>
        </div>

        {hasChildren && isExpanded && (
          <div className="mt-0.5 space-y-0.5">
            {node.children.map((child, idx) =>
              renderTreeNode(child, idx, node.children.length)
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="w-full sm:w-auto shrink-0">
          <h1 className="w-full sm:w-auto inline-flex items-center justify-center gap-3 px-6 py-2.5 sm:py-3 rounded-2xl bg-[#0077C2] dark:bg-sky-700 text-white text-2xl sm:text-[1.7rem] font-extrabold leading-tight shadow-sm whitespace-nowrap">
            <span>التصنيفات الدوائية</span>
            <Pill className="w-6 h-6 sm:w-7 sm:h-7 text-white shrink-0" strokeWidth={2.25} aria-hidden="true" />
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onCreateCategory(null, 'main')}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-semibold whitespace-nowrap"
          >
            <FolderPlus className="w-4 h-4" />
            <span>التصنيف الرئيسي</span>
          </button>

          <button
            type="button"
            onClick={() => onCreateCategory(selectedCategoryId, 'sub')}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-indigo-300 dark:border-indigo-700 bg-indigo-50/80 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-xs sm:text-sm font-semibold whitespace-nowrap"
          >
            <FolderPlus className="w-4 h-4" />
            <span>التصنيف الفرعي</span>
          </button>

          <button
            type="button"
            onClick={() => onCreateCategory(selectedCategoryId, 'deep')}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-teal-300 dark:border-teal-700 bg-teal-50/80 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 text-xs sm:text-sm font-semibold whitespace-nowrap"
          >
            <FolderPlus className="w-4 h-4" />
            <span>التصنيف العميق</span>
          </button>

          <button
            type="button"
            onClick={() => onCreateCategory(selectedCategoryId, 'fine')}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-violet-300 dark:border-violet-700 bg-violet-50/80 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-900/50 text-xs sm:text-sm font-semibold whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>التصنيف الأدق</span>
          </button>

          <button
            type="button"
            onClick={() => onCreateCategory(selectedCategoryId, 'detail')}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/80 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-xs sm:text-sm font-semibold whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>التصنيف التفصيلي</span>
          </button>

          <button
            type="button"
            onClick={() => onAddDrugInCategory(selectedCategoryId)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs sm:text-sm font-semibold whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة دواء</span>
          </button>
        </div>
      </div>

      {linkStatusMsg && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/90 dark:bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2"
        >
          <span>{linkStatusMsg}</span>
          <button
            type="button"
            onClick={() => setLinkStatusMsg('')}
            className="text-emerald-700 dark:text-emerald-300 hover:underline font-semibold shrink-0"
          >
            إغلاق
          </button>
        </div>
      )}

      {legacyReviewGroups.length > 0 && (
        <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/90 dark:bg-sky-950/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-sky-950 dark:text-sky-100">
          <div className="flex items-start gap-2.5 min-w-0">
            <Link2 className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
            <div className="min-w-0 leading-relaxed">
              تم اكتشاف <strong>{legacyReviewGroups.length}</strong>{' '}
              {legacyReviewGroups.length === 1 ? 'مجموعة تصنيفات مرتبطة سابقاً' : 'مجموعات تصنيفات مرتبطة سابقاً'}. أصبح ربط الأدوية انتقائياً ومستقلاً — لن يُحذف أو يُفك أي رابط قبل موافقتك.
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLegacyReviewOpen(true)}
            className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold shrink-0 whitespace-nowrap"
          >
            مراجعة الروابط السابقة يدوياً
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Hierarchical Tree Column */}
        <aside className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <FolderTree className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <span>شجرة التصنيفات</span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (expandedIds.size > 0) setExpandedIds(new Set());
                else setExpandedIds(new Set(categories.map((c) => c.id)));
              }}
              className="text-xs text-sky-700 dark:text-sky-400 hover:underline"
            >
              {expandedIds.size > 0 ? 'طي الكل' : 'توسيع الكل'}
            </button>
          </div>

          <button
            type="button"
            onClick={() => onSelectCategory(null)}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm transition-colors ${
              selectedCategoryId === null
                ? 'bg-[#D6EAF8] dark:bg-sky-950/60 text-sky-900 dark:text-sky-200 font-semibold'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
            }`}
          >
            <span>جميع التصنيفات الرئيسية (والأدوية غير المصنفة)</span>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              {unassignedDrugCount}
            </span>
          </button>

          {tree.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد تصنيفات بعد. أنشئ أول تصنيف رئيسي للبدء.
            </div>
          ) : (
            <div className="space-y-0.5 max-h-[540px] overflow-y-auto">
              {tree.map((node, idx) => renderTreeNode(node, idx, tree.length))}
            </div>
          )}
        </aside>

        {/* Active Category Details + Subcategories + Drugs */}
        <div className="lg:col-span-8 space-y-6">
          {/* Breadcrumb & Active Category Header */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <nav className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <button
                type="button"
                onClick={() => onSelectCategory(null)}
                className="hover:text-sky-600 dark:hover:text-sky-400 font-medium text-right"
              >
                التصنيفات الرئيسية
              </button>
              {breadcrumb.map((cat) => {
                const { primary, primaryIsEnglish, secondary } = resolveCategoryDisplayNames(cat);
                return (
                  <React.Fragment key={cat.id}>
                    <ChevronLeft className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <button
                      type="button"
                      onClick={() => onSelectCategory(cat.id)}
                      dir={primaryIsEnglish ? 'ltr' : 'rtl'}
                      title={secondary || primary}
                      className={`hover:text-sky-600 dark:hover:text-sky-400 text-right max-w-full whitespace-normal break-words [overflow-wrap:anywhere] ${
                        cat.id === selectedCategoryId
                          ? 'font-semibold text-slate-900 dark:text-white'
                          : ''
                      }`}
                    >
                      {primary}
                    </button>
                  </React.Fragment>
                );
              })}
            </nav>

            {selectedCategory ? (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                  <div className="space-y-3 min-w-0 flex-1">
                    <CategoryHierarchyBadges
                      categoryId={selectedCategory.id}
                      categories={categories}
                      onSelectCategory={onSelectCategory}
                    />
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800/60 flex items-center justify-center text-sky-600 dark:text-sky-400 shrink-0 mt-0.5">
                        <CategoryIcon name={selectedCategory.icon} className="w-5 h-5" />
                      </div>
                      {(() => {
                        const { primary, primaryIsEnglish, secondary } =
                          resolveCategoryDisplayNames(selectedCategory);
                        return (
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2 min-w-0">
                              <div className="flex items-center gap-1.5 min-w-0 flex-1 flex-wrap">
                                {primary && (
                                  <h2
                                    dir={primaryIsEnglish ? 'ltr' : 'rtl'}
                                    style={primaryIsEnglish ? { textAlign: 'right' } : undefined}
                                    className="text-xl font-bold text-slate-900 dark:text-white leading-snug whitespace-normal break-words [overflow-wrap:anywhere]"
                                  >
                                    {primary}
                                  </h2>
                                )}
                                <MultiCategoryStarBadge
                                  mode="category"
                                  categoryId={selectedCategory.id}
                                  categories={categories}
                                  onOpenCategory={onSelectCategory}
                                  size="md"
                                />
                              </div>
                              <CategoryMedicalInfoToggle
                                open={medicalInfoOpen}
                                populatedCount={countPopulatedMedicalInfoSections(
                                  selectedCategory.medicalInfo
                                )}
                                onToggle={() => setMedicalInfoOpen((prev) => !prev)}
                              />
                            </div>
                            {secondary && (
                              <div
                                dir="rtl"
                                className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed whitespace-normal break-words [overflow-wrap:anywhere]"
                              >
                                {secondary}
                              </div>
                            )}
                            {hasRichTextContent(selectedCategory.description) && (
                              <div className="text-sm text-slate-600 dark:text-slate-300 pt-1">
                                <FormattedText text={selectedCategory.description} />
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {selectedDepth === 0 && (
                      <button
                        type="button"
                        onClick={() => onCreateCategory(selectedCategory.id, 'sub')}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-xs font-semibold"
                      >
                        <FolderPlus className="w-3.5 h-3.5" />
                        <span>تصنيف فرعي</span>
                      </button>
                    )}
                    {selectedDepth === 1 && (
                      <button
                        type="button"
                        onClick={() => onCreateCategory(selectedCategory.id, 'deep')}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 text-xs font-semibold"
                      >
                        <FolderPlus className="w-3.5 h-3.5" />
                        <span>تصنيف عميق</span>
                      </button>
                    )}
                    {selectedDepth === 2 && (
                      <button
                        type="button"
                        onClick={() => onCreateCategory(selectedCategory.id, 'fine')}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-violet-300 dark:border-violet-700 bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-900/50 text-xs font-semibold"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>إضافة تصنيف أدق</span>
                      </button>
                    )}
                    {selectedDepth >= 3 && (
                      <button
                        type="button"
                        onClick={() => onCreateCategory(selectedCategory.id, 'detail')}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-xs font-semibold"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>إضافة تصنيف تفصيلي</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onEditCategory(selectedCategory)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>تعديل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onMoveCategory(selectedCategory)}
                      title="نقل التصنيف أو الأدوية (3 خيارات)"
                      aria-label="نقل التصنيف أو الأدوية"
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-200 dark:border-sky-800/80 bg-sky-50/70 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/50 text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <FolderInput className="w-3.5 h-3.5" />
                      <span>نقل</span>
                    </button>
                    {onCopyCategory && (
                      <button
                        type="button"
                        onClick={() => onCopyCategory(selectedCategory)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/50 text-xs font-semibold"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        <span>ربط التصنيف</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteCategory(selectedCategory)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-medium"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف</span>
                    </button>
                  </div>
                </div>

                {medicalInfoOpen && (
                  <CategoryMedicalInfoPanel
                    key={selectedCategory.id}
                    category={selectedCategory}
                    onClosePanel={() => setMedicalInfoOpen(false)}
                    onCategoryUpdated={() => onLinksChanged?.()}
                  />
                )}

                {selectedLinkedSiblings.length > 0 && (
                  <div className="rounded-xl border border-sky-200 dark:border-sky-800/80 bg-sky-50/90 dark:bg-sky-950/40 px-3.5 py-2.5 text-xs text-sky-950 dark:text-sky-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <Link2 className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="font-semibold text-sky-900 dark:text-sky-200">
                          تصنيفات مرتبطة (الأدوية تُربط بشكل انتقائي ومستقل فقط):
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {selectedLinkedSiblings.map((sib) => (
                            <button
                              key={sib.id}
                              type="button"
                              onClick={() => onSelectCategory(sib.id)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/85 dark:bg-slate-900/70 border border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/60 font-medium transition-colors"
                            >
                              <span dir="auto">{buildCategoryPathLabel(sib.id, categories)}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {onCopyCategory && (
                        <button
                          type="button"
                          onClick={() => onCopyCategory(selectedCategory)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/50 text-[11px] font-semibold"
                        >
                          <Link2 className="w-3 h-3" />
                          <span>ربط تصنيف آخر</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleUnlinkSelectedCategory(selectedCategory)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-[11px] font-semibold"
                      >
                        <Unlink className="w-3 h-3" />
                        <span>فك ربط هذا التصنيف</span>
                      </button>
                    </div>
                  </div>
                )}

                <CategoryDirectDrugsList
                  categoryId={selectedCategory.id}
                  drugs={drugs}
                  categories={categories}
                  onOpenDrug={(drugId) => onOpenDrug(drugId, selectedCategory.id)}
                  onOpenCategory={onSelectCategory}
                  onUnlinkDrugFromCategory={(drug, cid) => void handleUnlinkDrugFromCategory(drug, cid)}
                  selectable={Boolean(onMoveSelectedDrugs)}
                  selectedDrugIds={selectedDrugIds}
                  onToggleSelectDrug={toggleSelectDrug}
                  className="pt-3 border-t border-slate-100 dark:border-slate-800"
                />
              </div>
            ) : (
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  المستوى الرئيسي للتصنيفات
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  اختر تصنيفاً للدخول إلى تصنيفاته الفرعية، أو أضف تصنيفاً رئيسياً جديداً.
                </p>
              </div>
            )}
          </div>

          {/* Child Sub-categories Grid */}
          {childCategories.length > 0 && (
            <section className="space-y-3">
              <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                {!selectedCategory
                  ? 'التصنيفات الرئيسية'
                  : selectedDepth === 0
                    ? 'التصنيفات الفرعية داخل هذا القسم'
                    : selectedDepth === 1
                      ? 'التصنيفات العميقة داخل هذا القسم'
                      : selectedDepth === 2
                        ? 'التصنيفات الأدق داخل هذا القسم'
                        : 'التصنيفات التفصيلية داخل هذا القسم'}{' '}
                ({childCategories.length})
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                {childCategories.map((cat, idx) => {
                  const nodeStats = treeNodeMap.get(cat.id);
                  const count = nodeStats ? nodeStats.totalDrugCount : 0;
                  const subCount = nodeStats ? nodeStats.children.length : 0;
                  const isFirst = idx === 0;
                  const isLast = idx === childCategories.length - 1;
                  const isBusy = reorderingId !== null;
                  const childIconTone = !selectedCategory
                    ? 'bg-sky-600 text-white'
                    : selectedDepth === 0
                      ? 'bg-indigo-600 text-white'
                      : selectedDepth === 1
                        ? 'bg-teal-600 text-white'
                        : selectedDepth === 2
                          ? 'bg-violet-600 text-white'
                          : 'bg-amber-600 text-white';
                  const childSubLabel = !selectedCategory
                    ? `${count} دواء · ${subCount} تصنيف فرعي`
                    : selectedDepth === 0
                      ? `${count} دواء · ${subCount} تصنيف عميق`
                      : selectedDepth === 1
                        ? `${count} دواء · ${subCount} تصنيف أدق`
                        : `${count} دواء · ${subCount} تصنيف تفصيلي`;
                  return (
                    <div
                      key={cat.id}
                      className="p-4 h-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-sky-500/60 transition-colors flex flex-col gap-3 min-w-0"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 min-w-0">
                        <div className="flex-1 min-w-0 w-full flex items-start gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setExpandedIds((prev) => {
                                const next = new Set(prev);
                                if (selectedCategoryId) next.add(selectedCategoryId);
                                next.add(cat.id);
                                return next;
                              });
                              onSelectCategory(cat.id);
                            }}
                            className="text-right flex-1 min-w-0 flex items-start gap-3"
                          >
                            <span
                              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${childIconTone}`}
                            >
                              <CategoryIcon name={cat.icon} className="w-4 h-4" />
                            </span>
                            {(() => {
                              const { primary, primaryIsEnglish, secondary } =
                                resolveCategoryDisplayNames(cat);
                              return (
                                <span className="min-w-0 flex-1 text-right">
                                  {primary && (
                                    <div
                                      dir={primaryIsEnglish ? 'ltr' : 'rtl'}
                                      style={primaryIsEnglish ? { textAlign: 'right' } : undefined}
                                      className="text-sm sm:text-[15px] font-semibold text-slate-900 dark:text-white leading-snug whitespace-normal break-words [overflow-wrap:anywhere]"
                                    >
                                      {primary}
                                    </div>
                                  )}
                                  {secondary && (
                                    <div
                                      dir="rtl"
                                      className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug whitespace-normal break-words [overflow-wrap:anywhere]"
                                    >
                                      {secondary}
                                    </div>
                                  )}
                                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                                    {childSubLabel}
                                  </div>
                                </span>
                              );
                            })()}
                          </button>
                          <MultiCategoryStarBadge
                            mode="category"
                            categoryId={cat.id}
                            categories={categories}
                            onOpenCategory={onSelectCategory}
                            className="mt-1"
                          />
                        </div>

                        <div className="flex items-center justify-end gap-0.5 shrink-0 self-end sm:self-start pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-slate-800/80 w-full sm:w-auto">
                          <button
                            type="button"
                            disabled={isFirst || isBusy}
                            onClick={(e) => void handleReorder(cat.id, 'up', e)}
                            className={`p-1.5 rounded-lg transition-colors ${
                              isFirst || isBusy
                                ? 'text-slate-300 dark:text-slate-600 cursor-not-allowed'
                                : 'text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                            title="نقل للأعلى"
                            aria-label={`نقل ${resolveCategoryDisplayNames(cat).primary} للأعلى`}
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isLast || isBusy}
                            onClick={(e) => void handleReorder(cat.id, 'down', e)}
                            className={`p-1.5 rounded-lg transition-colors ${
                              isLast || isBusy
                                ? 'text-slate-300 dark:text-slate-600 cursor-not-allowed'
                                : 'text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                            title="نقل للأسفل"
                            aria-label={`نقل ${resolveCategoryDisplayNames(cat).primary} للأسفل`}
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditCategory(cat)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                            title="تعديل"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onMoveCategory(cat)}
                            className="p-1.5 rounded-lg text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40 transition-colors cursor-pointer"
                            title="نقل التصنيف أو الأدوية (3 خيارات)"
                            aria-label={`نقل ${resolveCategoryDisplayNames(cat).primary}`}
                          >
                            <FolderInput className="w-3.5 h-3.5" />
                          </button>
                          {onCopyCategory && (
                            <button
                              type="button"
                              onClick={() => onCopyCategory(cat)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-sky-200 dark:border-sky-800/80 bg-sky-50/70 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/50 text-[11px] font-semibold shrink-0 whitespace-nowrap"
                              title="ربط التصنيف"
                            >
                              <Link2 className="w-3 h-3" />
                              <span>ربط التصنيف</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onDeleteCategory(cat)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                            title="حذف"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <CategoryDirectDrugsList
                        categoryId={cat.id}
                        drugs={drugs}
                        categories={categories}
                        onOpenDrug={(drugId) => onOpenDrug(drugId, cat.id)}
                        onOpenCategory={onSelectCategory}
                        onUnlinkDrugFromCategory={(drug, cid) =>
                          void handleUnlinkDrugFromCategory(drug, cid)
                        }
                        className="pt-2.5 border-t border-slate-100 dark:border-slate-800"
                      />
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Drugs in Selected Category */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                {selectedCategory
                  ? `الأدوية المرتبطة (${filteredDrugs.length})`
                  : `الأدوية غير المصنفة (${filteredDrugs.length})`}
              </h3>
              {selectedCategory && (
                <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeSubcategories}
                    onChange={(e) => setIncludeSubcategories(e.target.checked)}
                    className="accent-sky-600"
                  />
                  <span>تضمين أدوية التصنيفات الفرعية</span>
                </label>
              )}
            </div>

            {selectedCategory && filteredDrugs.length > 0 && onMoveSelectedDrugs && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={allFilteredDrugsSelected}
                    onClick={handleSelectAllFilteredDrugs}
                    className="px-2.5 py-1.5 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/50 text-xs font-semibold disabled:opacity-45 cursor-pointer"
                  >
                    تحديد الكل ({filteredDrugs.length})
                  </button>
                  <button
                    type="button"
                    disabled={selectedCountInView === 0}
                    onClick={handleClearSelectedDrugs}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold disabled:opacity-45 cursor-pointer"
                  >
                    إلغاء التحديد
                  </button>
                  {selectedCountInView > 0 && (
                    <span className="text-xs font-bold text-sky-700 dark:text-sky-300 tabular-nums px-1">
                      تم تحديد {selectedCountInView}
                    </span>
                  )}
                </div>

                {selectedCountInView > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onMoveSelectedDrugs(
                        selectedCategory,
                        Array.from(selectedDrugIds),
                        includeSubcategories
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer whitespace-nowrap"
                    aria-label={`نقل الأدوية المحددة (${selectedCountInView})`}
                  >
                    <MoveRight className="w-3.5 h-3.5" />
                    <span>نقل المحدد ({selectedCountInView})</span>
                  </button>
                )}
              </div>
            )}

            {filteredDrugs.length === 0 ? (
              <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-3">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  لا توجد أدوية في هذا القسم حالياً.
                </p>
                <button
                  type="button"
                  onClick={() => onAddDrugInCategory(selectedCategoryId)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة دواء في هذا التصنيف</span>
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {visibleFilteredDrugs.map((drug) => {
                    const matchedCatId = resolveDrugCategoryIdInScope(drug);
                    return (
                      <DrugCard
                        key={drug.id}
                        drug={drug}
                        categories={categories}
                        isCompared={compareIdSet.has(drug.id)}
                        onOpen={(drugId) => onOpenDrug(drugId, selectedCategoryId)}
                        onOpenFullSheet={onOpenFullSheet}
                        onToggleFavorite={onToggleFavorite}
                        onToggleCompare={onToggleCompare}
                        onToggleMarketAvailable={onToggleMarketAvailable}
                        checkboxSelectOnly={Boolean(selectedCategory && onMoveSelectedDrugs)}
                        isBulkSelected={selectedDrugIds.has(drug.id)}
                        onToggleBulkSelect={toggleSelectDrug}
                        onRemoveFromCategory={
                          selectedCategory && matchedCatId
                            ? (d, _cid) => void handleUnlinkDrugFromCategory(d, matchedCatId)
                            : undefined
                        }
                        otherCategoriesCount={otherCopyCountMap.get(drug.id) || 0}
                        allDrugs={drugs}
                        currentCategoryId={matchedCatId || selectedCategoryId}
                        onOpenCategory={onSelectCategory}
                      />
                    );
                  })}
                </div>
                {remainingFilteredCount > 0 && (
                  <div ref={loadMoreCatRef} className="flex justify-center py-2">
                    <button
                      type="button"
                      onClick={() => setVisibleDrugsLimit((prev) => prev + CATEGORY_DRUGS_PAGE_SIZE)}
                      className="px-4 py-2 rounded-xl border border-sky-200 dark:border-sky-800 bg-white dark:bg-slate-900 hover:bg-sky-50 dark:hover:bg-sky-950/40 text-sky-700 dark:text-sky-300 text-xs font-semibold tabular-nums"
                    >
                      عرض المزيد ({remainingFilteredCount} متبقي)
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>

      <LegacyCategoryLinksReviewModal
        open={legacyReviewOpen}
        groups={legacyReviewGroups}
        onClose={() => setLegacyReviewOpen(false)}
        onActivated={async (count) => {
          await onLinksChanged?.();
          if (count > 0) {
            setLinkStatusMsg(
              `تم ربط ${count} دواء مختار بشكل انتقائي بنجاح دون تكرار أي بيانات أو صور.`
            );
          } else {
            setLinkStatusMsg(
              'تم تحديث حالة ربط التصنيفات بنجاح مع الاحتفاظ بجميع الأدوية وروابطها الفردية.'
            );
          }
        }}
      />
    </div>
  );
};

export const CategoriesView = React.memo(CategoriesViewInner);

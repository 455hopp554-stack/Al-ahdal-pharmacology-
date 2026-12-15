import React, { useMemo, useState } from 'react';
import {
  BadgeCheck,
  CheckSquare,
  Filter,
  History,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Store,
  X,
} from 'lucide-react';
import type { AlternativeLink, Category, DrugFull, DrugSearchFilters } from '../types/pharmacology';
import {
  getDescendantCategoryIds,
  mergeAndCleanupDuplicateDrugs,
  normalizeText,
} from '../db/database';
import {
  buildCategoryTree,
  flattenCategoryTree,
  getCategoryPath,
  getFiveLevelAncestry,
  getOrderedSubtreeUnderParent,
  splitCategoriesByFiveLevels,
} from '../utils/categoriesTree';
import { findExistingDuplicateDrugGroups } from '../utils/drugDeduplication';
import { matchesBilingualQuery } from '../utils/bilingualSearch';
import { compareDrugsMarketAvailabilityFirst } from '../utils/drugSorting';
import { stripRichTextFormatting } from '../utils/richText';
import { DrugCard } from '../components/DrugCard';
import { CategoryHierarchyBadges } from '../components/CategoryHierarchyBadges';
import { BatchSfdaPriceModal } from '../components/BatchSfdaPriceModal';
import { VoiceSearchButton } from '../components/VoiceSearchButton';
import { DrugConflictLogModal } from '../components/DrugConflictLogModal';

interface DrugsSearchViewProps {
  categories: Category[];
  drugs: DrugFull[];
  alternatives: AlternativeLink[];
  filters: DrugSearchFilters;
  compareIds: string[];
  onChangeFilters: (next: DrugSearchFilters) => void;
  onResetFilters: () => void;
  onAddDrug: () => void;
  onOpenSmartEntry?: () => void;
  onOpenDrug: (drugId: string) => void;
  onOpenFullSheet?: (drugId: string) => void;
  onToggleFavorite: (drugId: string) => void;
  onToggleCompare: (drugId: string) => void;
  onToggleMarketAvailable?: (drugId: string) => void;
  onBulkSetMarketAvailable?: (drugIds: string[], available: boolean) => Promise<void>;
  onDataChanged?: () => Promise<void>;
}

export const DrugsSearchView: React.FC<DrugsSearchViewProps> = ({
  categories,
  drugs,
  alternatives,
  filters,
  compareIds,
  onChangeFilters,
  onResetFilters,
  onAddDrug,
  onOpenSmartEntry,
  onOpenDrug,
  onOpenFullSheet,
  onToggleFavorite,
  onToggleCompare,
  onToggleMarketAvailable,
  onBulkSetMarketAvailable,
  onDataChanged,
}) => {
  const [mergingDuplicates, setMergingDuplicates] = useState(false);
  const [bulkMode, setBulkMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkSaving, setBulkSaving] = useState(false);
  const [batchPriceOpen, setBatchPriceOpen] = useState(false);
  const [conflictLogOpen, setConflictLogOpen] = useState(false);
  const duplicateGroups = useMemo(() => findExistingDuplicateDrugGroups(drugs), [drugs]);
  const flatTree = useMemo(
    () => flattenCategoryTree(buildCategoryTree(categories, drugs)),
    [categories, drugs]
  );
  const { mainCategories, subCategories, deepCategories, fineCategories } = useMemo(
    () => splitCategoriesByFiveLevels(categories),
    [categories]
  );
  const filterAncestry = useMemo(
    () =>
      filters.categoryId !== 'all' && filters.categoryId !== 'uncategorized'
        ? getFiveLevelAncestry(filters.categoryId, categories)
        : null,
    [filters.categoryId, categories]
  );
  const filterMainId =
    filters.categoryId === 'uncategorized'
      ? 'uncategorized'
      : filterAncestry?.mainId || 'all';
  const filterSubId = filterAncestry?.subId || '';
  const filterDeepId = filterAncestry?.deepId || '';
  const filterFineId = filterAncestry?.fineId || '';
  const filterDetailId = filterAncestry?.detailId || '';
  const filterSubOptions = useMemo(
    () =>
      filterMainId !== 'all' && filterMainId !== 'uncategorized'
        ? subCategories.filter((c) => c.parentId === filterMainId)
        : [],
    [subCategories, filterMainId]
  );
  const filterDeepOptions = useMemo(
    () => (filterSubId ? deepCategories.filter((c) => c.parentId === filterSubId) : []),
    [deepCategories, filterSubId]
  );
  const filterFineOptions = useMemo(
    () => (filterDeepId ? fineCategories.filter((c) => c.parentId === filterDeepId) : []),
    [fineCategories, filterDeepId]
  );
  const filterDetailOptions = useMemo(
    () => (filterFineId ? getOrderedSubtreeUnderParent(filterFineId, categories) : []),
    [filterFineId, categories]
  );

  const uniqueForms = useMemo(
    () => Array.from(new Set(drugs.map((d) => (d.dosageForm || '').trim()).filter(Boolean))).sort(),
    [drugs]
  );
  const uniqueRoutes = useMemo(
    () => Array.from(new Set(drugs.map((d) => (d.administration || '').trim()).filter(Boolean))).sort(),
    [drugs]
  );
  const uniqueCountries = useMemo(
    () => Array.from(new Set(drugs.map((d) => (d.countryOfOrigin || '').trim()).filter(Boolean))).sort(),
    [drugs]
  );

  const marketStats = useMemo(() => {
    let available = 0;
    for (const d of drugs) {
      if (d.isMarketAvailable) available++;
    }
    return {
      total: drugs.length,
      available,
      unavailable: drugs.length - available,
    };
  }, [drugs]);

  const drugsWithAlternatives = useMemo(() => {
    const set = new Set<string>();
    for (const alt of alternatives) {
      set.add(alt.drugId);
      set.add(alt.alternativeDrugId);
    }
    return set;
  }, [alternatives]);

  const results = useMemo(() => {
    const queryText = filters.query || '';
    const q = normalizeText(queryText);

    let categoryScope: Set<string> | null = null;
    if (filters.categoryId !== 'all' && filters.categoryId !== 'uncategorized') {
      if (filters.includeSubcategories) {
        categoryScope = getDescendantCategoryIds(filters.categoryId, categories);
        categoryScope.add(filters.categoryId);
      } else {
        categoryScope = new Set([filters.categoryId]);
      }
    }

    const marketFilter = filters.marketAvailability || 'all';

    const matched = drugs.filter((drug) => {
      if (filters.favoritesOnly && !drug.isFavorite) return false;
      if (filters.hasImagesOnly && (drug.images || []).length === 0) return false;
      if (filters.hasAlternativesOnly && !drugsWithAlternatives.has(drug.id)) return false;
      if (marketFilter === 'available' && !drug.isMarketAvailable) return false;
      if (marketFilter === 'unavailable' && drug.isMarketAvailable) return false;

      if (filters.categoryId === 'uncategorized' && drug.categoryId) return false;
      if (categoryScope && (!drug.categoryId || !categoryScope.has(drug.categoryId))) return false;

      if (filters.dosageForm && normalizeText(drug.dosageForm || '') !== normalizeText(filters.dosageForm)) {
        return false;
      }
      if (
        filters.administration &&
        normalizeText(drug.administration || '') !== normalizeText(filters.administration)
      ) {
        return false;
      }
      if (
        filters.country &&
        normalizeText(drug.countryOfOrigin || '') !== normalizeText(filters.country)
      ) {
        return false;
      }

      if (!q) return true;

      const catNames = getCategoryPath(drug.categoryId, categories)
        .map((c) => `${c.nameAr || ''} ${c.nameEn || ''}`)
        .join(' ');
      const ingredientsText = (drug.ingredients || [])
        .map((i) => `${i?.name || ''} ${i?.strength || ''}`)
        .join(' ');

      const extraBarcodes = (drug.barcodes || []).map((b) => b?.code || '').join(' ');

      const searchable = [
        drug.genericName || '',
        drug.brandName || '',
        ingredientsText,
        drug.manufacturer || '',
        catNames,
        stripRichTextFormatting(drug.indications || ''),
        drug.barcode || '',
        extraBarcodes,
        drug.strength || '',
        drug.dosageForm || '',
      ].join(' ');

      return matchesBilingualQuery(searchable, queryText);
    });

    return matched.sort((a, b) => {
      const marketDiff = compareDrugsMarketAvailabilityFirst(a, b);
      if (marketDiff !== 0) return marketDiff;

      if (filters.sortBy === 'brand') {
        return (a.brandName || a.genericName || '').localeCompare(
          b.brandName || b.genericName || '',
          'ar'
        );
      }
      if (filters.sortBy === 'generic') {
        return (a.genericName || a.brandName || '').localeCompare(
          b.genericName || b.brandName || ''
        );
      }
      if (filters.sortBy === 'price_asc') {
        return (parseFloat(a.price || '0') || 0) - (parseFloat(b.price || '0') || 0);
      }
      if (filters.sortBy === 'price_desc') {
        return (parseFloat(b.price || '0') || 0) - (parseFloat(a.price || '0') || 0);
      }
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  }, [drugs, filters, categories, drugsWithAlternatives]);

  const validDrugIdSet = useMemo(() => new Set(drugs.map((d) => d.id)), [drugs]);
  const activeSelectedIds = useMemo(
    () => Array.from(selectedIds).filter((id) => validDrugIdSet.has(id)),
    [selectedIds, validDrugIdSet]
  );
  const resultsAvailableIds = useMemo(
    () => results.filter((d) => d.isMarketAvailable).map((d) => d.id),
    [results]
  );
  const resultsUnavailableIds = useMemo(
    () => results.filter((d) => !d.isMarketAvailable).map((d) => d.id),
    [results]
  );

  const handleToggleBulkSelect = (drugId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(drugId)) next.delete(drugId);
      else next.add(drugId);
      return next;
    });
  };

  const handleApplyBulkAvailability = async (available: boolean) => {
    if (!onBulkSetMarketAvailable || activeSelectedIds.length === 0 || bulkSaving) return;
    setBulkSaving(true);
    try {
      await onBulkSetMarketAvailable(activeSelectedIds, available);
    } finally {
      setBulkSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            الأدوية والبحث المتقدم
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            ابحث في الاسم العلمي، الاسم التجاري، المادة الفعالة، الشركة، التصنيفات، الاستخدامات، أو الباركود
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {drugs.length > 0 && (
            <button
              type="button"
              onClick={() => setBatchPriceOpen(true)}
              className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-sm font-semibold whitespace-nowrap"
            >
              <RefreshCw className="w-4 h-4" />
              <span>تحديث أسعار الكل (SFDA)</span>
            </button>
          )}
          {onOpenSmartEntry && (
            <button
              type="button"
              onClick={onOpenSmartEntry}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-indigo-500/30 dark:border-indigo-400/30 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-800 dark:text-indigo-300 hover:bg-indigo-100/70 dark:hover:bg-indigo-900/40 text-sm font-semibold whitespace-nowrap"
            >
              <Sparkles className="w-4 h-4" />
              <span>الإدخال الذكي بالذكاء الاصطناعي</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setConflictLogOpen(true)}
            className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold whitespace-nowrap"
          >
            <History className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <span>سجل التعارضات</span>
          </button>
          <button
            type="button"
            onClick={onAddDrug}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold shrink-0 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة دواء جديد</span>
          </button>
        </div>
      </div>

      {duplicateGroups.length > 0 && (
        <div
          role="alert"
          className="p-4 rounded-2xl border-2 border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/35 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 text-xs">
            <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-bold text-sm text-amber-950 dark:text-amber-100">
                إشعار تلقائي: يوجد {duplicateGroups.length} دواء مكرر مسجل في الموسوعة
              </div>
              <div className="text-amber-900 dark:text-amber-200">
                {duplicateGroups
                  .slice(0, 4)
                  .map(
                    (g) =>
                      `${g.primary.brandName || g.primary.genericName} (×${g.duplicates.length + 1})`
                  )
                  .join(' · ')}
                {duplicateGroups.length > 4 ? ` · و${duplicateGroups.length - 4} أخرى` : ''}
              </div>
            </div>
          </div>
          {onDataChanged && (
            <button
              type="button"
              disabled={mergingDuplicates}
              onClick={async () => {
                setMergingDuplicates(true);
                try {
                  await mergeAndCleanupDuplicateDrugs(
                    duplicateGroups.map((g) => ({
                      primaryId: g.primary.id,
                      duplicateIds: g.duplicates.map((d) => d.id),
                      displayName: g.primary.brandName || g.primary.genericName || 'دواء',
                    }))
                  );
                  await onDataChanged();
                } finally {
                  setMergingDuplicates(false);
                }
              }}
              className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shrink-0 disabled:opacity-50"
            >
              {mergingDuplicates ? 'جاري الدمج...' : 'دمج التكرارات تلقائياً'}
            </button>
          )}
        </div>
      )}

      {/* Filter Panel */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1 flex items-center">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 pointer-events-none" />
            <input
              type="text"
              value={filters.query}
              onChange={(e) => onChangeFilters({ ...filters, query: e.target.value })}
              placeholder="ابحث بالاسم العلمي، التجاري، المادة الفعالة، الشركة، أو بالصوت..."
              className="w-full pr-10 pl-20 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
            <div className="absolute left-2 flex items-center gap-0.5">
              <VoiceSearchButton
                onTranscript={(text) => onChangeFilters({ ...filters, query: text })}
              />
            </div>
          </div>

          <select
            value={filters.sortBy}
            onChange={(e) =>
              onChangeFilters({
                ...filters,
                sortBy: e.target.value as DrugSearchFilters['sortBy'],
              })
            }
            className="px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
          >
            <option value="newest">الترتيب: الأحدث إضافة</option>
            <option value="brand">الترتيب: الاسم التجاري</option>
            <option value="generic">الترتيب: الاسم العلمي</option>
            <option value="price_asc">السعر: الأقل أولاً</option>
            <option value="price_desc">السعر: الأعلى أولاً</option>
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <select
            value={filters.categoryId}
            onChange={(e) => onChangeFilters({ ...filters, categoryId: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-200"
          >
            <option value="all">كل التصنيفات</option>
            <option value="uncategorized">أدوية غير مصنفة</option>
            {flatTree.map((item) => (
              <option key={item.category.id} value={item.category.id}>
                {'— '.repeat(item.depth)}
                {item.category.nameAr}
              </option>
            ))}
          </select>

          <select
            value={filters.dosageForm}
            onChange={(e) => onChangeFilters({ ...filters, dosageForm: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-200"
          >
            <option value="">كل الأشكال الدوائية</option>
            {uniqueForms.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>

          <select
            value={filters.administration}
            onChange={(e) => onChangeFilters({ ...filters, administration: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-200"
          >
            <option value="">كل طرق الإعطاء</option>
            {uniqueRoutes.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          <select
            value={filters.country}
            onChange={(e) => onChangeFilters({ ...filters, country: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-200"
          >
            <option value="">كل بلدان المنشأ</option>
            {uniqueCountries.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        {/* 5-Level Cascading Category Filter */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-1">
          <select
            value={filterMainId}
            onChange={(e) => onChangeFilters({ ...filters, categoryId: e.target.value })}
            aria-label="تصفية حسب التصنيف الشامل"
            className="px-3 py-2 rounded-lg border border-sky-200 dark:border-sky-800/70 bg-sky-50/40 dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-200"
          >
            <option value="all">1. التصنيف الشامل: الكل</option>
            <option value="uncategorized">أدوية غير مصنفة</option>
            {mainCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nameAr}
              </option>
            ))}
          </select>

          <select
            value={filterSubId}
            disabled={filterMainId === 'all' || filterMainId === 'uncategorized' || filterSubOptions.length === 0}
            onChange={(e) =>
              onChangeFilters({ ...filters, categoryId: e.target.value || filterMainId })
            }
            aria-label="تصفية حسب التصنيف الفرعي"
            className="px-3 py-2 rounded-lg border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/40 dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-200 disabled:opacity-50"
          >
            <option value="">2. التصنيف الفرعي: الكل</option>
            {filterSubOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nameAr}
              </option>
            ))}
          </select>

          <select
            value={filterDeepId}
            disabled={!filterSubId || filterDeepOptions.length === 0}
            onChange={(e) =>
              onChangeFilters({ ...filters, categoryId: e.target.value || filterSubId })
            }
            aria-label="تصفية حسب التصنيف العميق"
            className="px-3 py-2 rounded-lg border border-teal-200 dark:border-teal-800/70 bg-teal-50/40 dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-200 disabled:opacity-50"
          >
            <option value="">3. التصنيف العميق: الكل</option>
            {filterDeepOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nameAr}
              </option>
            ))}
          </select>

          <select
            value={filterFineId}
            disabled={!filterDeepId || filterFineOptions.length === 0}
            onChange={(e) =>
              onChangeFilters({ ...filters, categoryId: e.target.value || filterDeepId })
            }
            aria-label="تصفية حسب التصنيف الأدق"
            className="px-3 py-2 rounded-lg border border-violet-200 dark:border-violet-800/70 bg-violet-50/40 dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-200 disabled:opacity-50"
          >
            <option value="">4. التصنيف الأدق: الكل</option>
            {filterFineOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nameAr}
              </option>
            ))}
          </select>

          <select
            value={filterDetailId}
            disabled={!filterFineId || filterDetailOptions.length === 0}
            onChange={(e) =>
              onChangeFilters({ ...filters, categoryId: e.target.value || filterFineId })
            }
            aria-label="تصفية حسب التصنيف التفصيلي"
            className="px-3 py-2 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/40 dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-200 disabled:opacity-50"
          >
            <option value="">5. التصنيف التفصيلي: الكل</option>
            {filterDetailOptions.map((item) => (
              <option key={item.category.id} value={item.category.id}>
                {'— '.repeat(item.relativeDepth)}
                {item.category.nameAr}
              </option>
            ))}
          </select>
        </div>

        {filters.categoryId !== 'all' && filters.categoryId !== 'uncategorized' && (
          <div className="pt-1">
            <CategoryHierarchyBadges
              categoryId={filters.categoryId}
              categories={categories}
              onSelectCategory={(catId) => onChangeFilters({ ...filters, categoryId: catId })}
            />
          </div>
        )}

        {/* Market Availability 3-Way Filter */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 ml-1">
              <Store className="w-3.5 h-3.5 text-amber-600 dark:text-yellow-400" />
              <span>التوفر في السوق:</span>
            </span>
            {(
              [
                { value: 'all', label: 'جميع الأدوية', count: marketStats.total },
                {
                  value: 'available',
                  label: 'الأدوية المتوفرة في السوق فقط',
                  count: marketStats.available,
                },
                {
                  value: 'unavailable',
                  label: 'الأدوية غير المحددة كمتوفرة',
                  count: marketStats.unavailable,
                },
              ] as const
            ).map((opt) => {
              const active = (filters.marketAvailability || 'all') === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    onChangeFilters({
                      ...filters,
                      marketAvailability: opt.value,
                    })
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                    active
                      ? opt.value === 'available'
                        ? 'bg-yellow-200 dark:bg-yellow-400/35 border-yellow-400 dark:border-yellow-500/70 text-slate-950 dark:text-yellow-100'
                        : 'bg-sky-600 border-sky-600 text-white'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {opt.value === 'available' && (
                    <BadgeCheck
                      className={`w-3.5 h-3.5 ${
                        active ? 'text-amber-800 dark:text-yellow-200' : 'text-amber-600 dark:text-yellow-400'
                      }`}
                    />
                  )}
                  <span>{opt.label}</span>
                  <span
                    className={`font-mono tabular-nums text-[11px] px-1.5 py-0.5 rounded ${
                      active
                        ? opt.value === 'available'
                          ? 'bg-yellow-300/70 dark:bg-yellow-500/30 text-slate-950 dark:text-yellow-100'
                          : 'bg-white/20 text-white'
                        : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {opt.count}
                  </span>
                </button>
              );
            })}
          </div>

          {onBulkSetMarketAvailable && (
            <button
              type="button"
              aria-pressed={bulkMode}
              onClick={() => {
                setBulkMode((prev) => {
                  const next = !prev;
                  if (!next) setSelectedIds(new Set());
                  return next;
                });
              }}
              className={`self-start lg:self-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                bulkMode
                  ? 'bg-amber-100 dark:bg-amber-950/60 border-amber-400 dark:border-amber-700 text-amber-950 dark:text-amber-200'
                  : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span>{bulkMode ? 'إغلاق التحديد المتعدد' : 'تحديد متعدد لتوفر السوق'}</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={filters.favoritesOnly}
                onChange={(e) =>
                  onChangeFilters({ ...filters, favoritesOnly: e.target.checked })
                }
                className="accent-sky-600"
              />
              <span>المفضلة فقط</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={filters.hasAlternativesOnly}
                onChange={(e) =>
                  onChangeFilters({ ...filters, hasAlternativesOnly: e.target.checked })
                }
                className="accent-sky-600"
              />
              <span>له بدائل مرتبطة</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={filters.hasImagesOnly}
                onChange={(e) =>
                  onChangeFilters({ ...filters, hasImagesOnly: e.target.checked })
                }
                className="accent-sky-600"
              />
              <span>يحتوي على صور</span>
            </label>
            {filters.categoryId !== 'all' && filters.categoryId !== 'uncategorized' && (
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={filters.includeSubcategories}
                  onChange={(e) =>
                    onChangeFilters({ ...filters, includeSubcategories: e.target.checked })
                  }
                  className="accent-sky-600"
                />
                <span>تضمين التصنيفات المندرجة</span>
              </label>
            )}
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              النتائج: <strong className="text-slate-900 dark:text-white">{results.length}</strong>
            </span>
            <button
              type="button"
              onClick={onResetFilters}
              className="flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-sky-600 dark:hover:text-sky-400"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>إعادة ضبط</span>
            </button>
          </div>
        </div>
      </section>

      {/* Bulk Market Availability Toolbar */}
      {bulkMode && onBulkSetMarketAvailable && (
        <section
          aria-label="إجراءات تحديد التوفر المتعدد"
          className="bg-amber-50/90 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3"
        >
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold text-amber-950 dark:text-amber-100 tabular-nums">
              تم اختيار {activeSelectedIds.length} دواء
            </span>
            <span className="text-amber-800/70 dark:text-amber-300/70">·</span>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set(results.map((d) => d.id)))}
              disabled={results.length === 0}
              className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-medium hover:bg-slate-50 disabled:opacity-50"
            >
              تحديد كل النتائج ({results.length})
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set(resultsAvailableIds))}
              disabled={resultsAvailableIds.length === 0}
              className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-yellow-300 dark:border-yellow-700 text-amber-900 dark:text-yellow-200 font-medium hover:bg-yellow-50 disabled:opacity-50"
            >
              اختيار المتوفرة ({resultsAvailableIds.length})
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set(resultsUnavailableIds))}
              disabled={resultsUnavailableIds.length === 0}
              className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-medium hover:bg-slate-50 disabled:opacity-50"
            >
              اختيار غير المحددة ({resultsUnavailableIds.length})
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              disabled={activeSelectedIds.length === 0}
              className="px-2.5 py-1 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-900 disabled:opacity-50"
            >
              مسح الاختيار
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={activeSelectedIds.length === 0 || bulkSaving}
              onClick={() => handleApplyBulkAvailability(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-yellow-300 hover:bg-yellow-400 text-slate-950 border border-yellow-500 text-xs font-bold disabled:opacity-50"
            >
              <BadgeCheck className="w-4 h-4 text-amber-900" />
              <span>تحديد كمتوفر في السوق ({activeSelectedIds.length})</span>
            </button>
            <button
              type="button"
              disabled={activeSelectedIds.length === 0 || bulkSaving}
              onClick={() => handleApplyBulkAvailability(false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-semibold disabled:opacity-50"
            >
              <X className="w-4 h-4 text-rose-600" />
              <span>إلغاء تحديد التوفر ({activeSelectedIds.length})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setBulkMode(false);
                setSelectedIds(new Set());
              }}
              className="px-3 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-white/80 dark:hover:bg-slate-900"
            >
              إنهاء
            </button>
          </div>
        </section>
      )}

      {/* Results Grid */}
      {results.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
          <Filter className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-base font-semibold text-slate-900 dark:text-white">
            لا توجد أدوية مطابقة لمعايير البحث
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {drugs.length === 0
              ? 'لم تتم إضافة أي أدوية في الموسوعة بعد.'
              : 'جرّب تعديل كلمات البحث أو إزالة بعض الفلاتر.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {results.map((drug) => (
            <DrugCard
              key={drug.id}
              drug={drug}
              categories={categories}
              isCompared={compareIds.includes(drug.id)}
              onOpen={onOpenDrug}
              onOpenFullSheet={onOpenFullSheet}
              onToggleFavorite={onToggleFavorite}
              onToggleCompare={onToggleCompare}
              onToggleMarketAvailable={onToggleMarketAvailable}
              bulkSelectMode={bulkMode}
              isBulkSelected={selectedIds.has(drug.id)}
              onToggleBulkSelect={handleToggleBulkSelect}
            />
          ))}
        </div>
      )}

      <BatchSfdaPriceModal
        open={batchPriceOpen}
        drugs={drugs}
        onClose={() => setBatchPriceOpen(false)}
        onDataChanged={onDataChanged}
      />

      <DrugConflictLogModal
        isOpen={conflictLogOpen}
        onClose={() => setConflictLogOpen(false)}
        onOpenExistingDrug={onOpenDrug}
      />
    </div>
  );
};

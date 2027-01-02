import React, { useCallback, useMemo, useState } from 'react';
import { CheckSquare, FileText, Image as ImageIcon, Square, Unlink } from 'lucide-react';
import type { Category, DrugFull } from '../types/pharmacology';
import { sortDrugsMarketAvailableFirst } from '../utils/drugSorting';
import { isDrugInCategory } from '../utils/multiCategoryDrug';
import { BlobImage } from './BlobImage';
import { MultiCategoryStarBadge } from './MultiCategoryStarBadge';
import { openDrugImageLightbox } from '../utils/drugLightboxBridge';

interface CategoryDirectDrugsListProps {
  categoryId: string;
  drugs: DrugFull[];
  categories?: Category[];
  onOpenDrug: (drugId: string) => void;
  onOpenCategory?: (categoryId: string) => void;
  onUnlinkDrugFromCategory?: (drug: DrugFull, categoryId: string) => void;
  selectable?: boolean;
  selectedDrugIds?: Set<string>;
  onToggleSelectDrug?: (drugId: string) => void;
  className?: string;
}

interface CategoryDrugRowProps {
  drug: DrugFull;
  allDrugs: DrugFull[];
  categories?: Category[];
  categoryId: string;
  onOpenDrug: (drugId: string) => void;
  onOpenCategory?: (categoryId: string) => void;
  onUnlinkDrugFromCategory?: (drug: DrugFull, categoryId: string) => void;
  selectable?: boolean;
  isSelected?: boolean;
  onToggleSelectDrug?: (drugId: string) => void;
}

const DIRECT_DRUGS_PAGE_SIZE = 24;

const CategoryDrugRow: React.FC<CategoryDrugRowProps> = React.memo(
  ({
    drug,
    allDrugs,
    categories,
    categoryId,
    onOpenDrug,
    onOpenCategory,
    onUnlinkDrugFromCategory,
    selectable = false,
    isSelected = false,
    onToggleSelectDrug,
  }) => {
  const images = Array.isArray(drug.images) ? drug.images : [];
  const validImages = images.filter((img) => Boolean(img?.blob));
  const primaryImageIndex = Math.max(
    0,
    validImages.findIndex((img) => img.isPrimary)
  );
  const primaryImage = validImages[primaryImageIndex] || validImages[0] || null;
  const [imageBroken, setImageBroken] = useState(false);
  const handleImageError = useCallback(() => setImageBroken(true), []);

  const rawGeneric = drug.genericName?.trim() || '';
  const rawBrand = drug.brandName?.trim() || '';
  const directStrength = drug.strength?.trim() || '';
  const ingredientStrength =
    !directStrength && Array.isArray(drug.ingredients)
      ? drug.ingredients
          .map((ing) => {
            const s = ing?.strength?.trim() || '';
            const u = ing?.unit?.trim() || '';
            if (!s) return '';
            if (u && !s.toLowerCase().includes(u.toLowerCase())) {
              return `${s} ${u}`;
            }
            return s;
          })
          .filter(Boolean)
          .join(' / ')
      : '';
  const rawStrength = directStrength || ingredientStrength;

  const scientificTitle = rawGeneric || rawBrand || 'دواء بدون اسم علمي';
  const tradeName =
    rawGeneric && rawBrand && rawBrand.toLowerCase() !== rawGeneric.toLowerCase()
      ? rawBrand
      : '';
  const hasSubDetails = Boolean(tradeName || rawStrength);
  const showThumbnail = Boolean(primaryImage?.blob && !imageBroken);

  return (
    <div
      className={`w-full h-auto shrink-0 px-3 py-3 rounded-xl border flex flex-col gap-2 transition-colors ${
        selectable && isSelected
          ? 'border-sky-500 ring-1 ring-sky-500/35 bg-sky-50/90 text-slate-900 dark:border-sky-400 dark:bg-sky-950/55 dark:text-slate-100'
          : 'border-[#DEC4AE] bg-[#F7EFE8] hover:bg-[#EFE2D5] text-[#4E3422] dark:border-[#6A4A35] dark:bg-[#3A281C]/75 dark:hover:bg-[#4A3324] dark:text-[#F5E6D8]'
      }`}
    >
      {/* Main Row: Checkbox + File Icon + Full-Width Wrapping Names + Optional Carton Thumbnail */}
      <div className="w-full min-w-0 flex items-start justify-between gap-2.5">
        <div className="min-w-0 flex-1 flex items-start gap-2 ltr:order-last rtl:order-first">
          {selectable && onToggleSelectDrug && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleSelectDrug(drug.id);
              }}
              aria-pressed={isSelected}
              aria-label={isSelected ? `إلغاء تحديد ${scientificTitle}` : `تحديد ${scientificTitle}`}
              title={isSelected ? 'إلغاء التحديد' : 'تحديد الدواء'}
              className={`mt-0.5 w-6 h-6 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                isSelected
                  ? 'bg-sky-600 text-white border-sky-600'
                  : 'bg-white/90 dark:bg-slate-900/70 text-slate-400 border-[#C9A88C] dark:border-[#7B563D] hover:border-sky-500 hover:text-sky-600'
              }`}
            >
              {isSelected ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenDrug(drug.id);
            }}
            className="min-w-0 flex-1 flex items-start gap-2 rtl:text-right ltr:text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8D613F] rounded-lg"
            aria-label={`فتح ملف الدواء ${scientificTitle}`}
          >
            <FileText
              className="w-4 h-4 shrink-0 mt-1 text-[#7D5333] dark:text-[#D9B392]"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1 flex flex-col gap-1.5">
              {/* 1. Scientific / Generic Name — prominent, wraps freely with zero truncation */}
              <span
                dir="auto"
                className="block w-full text-base sm:text-[17px] font-extrabold leading-snug text-[#452B19] dark:text-[#FAF0E6] whitespace-normal break-words [overflow-wrap:anywhere] rtl:text-right ltr:text-left"
              >
                {scientificTitle}
              </span>

              {/* 2. Trade Name (below scientific name) & Strength — always shown in full */}
              {hasSubDetails && (
                <div className="flex flex-col items-start gap-0.5 w-full min-w-0">
                  {tradeName && (
                    <span
                      dir="auto"
                      className="block w-full text-[13px] sm:text-sm font-semibold leading-snug text-[#6B472D] dark:text-[#E5CBB3] whitespace-normal break-words [overflow-wrap:anywhere] rtl:text-right ltr:text-left"
                    >
                      {tradeName}
                    </span>
                  )}
                  {rawStrength && (
                    <span
                      dir="auto"
                      className="block w-full text-xs font-semibold tabular-nums leading-snug text-[#7D5333] dark:text-[#D9B392] whitespace-normal break-words [overflow-wrap:anywhere] rtl:text-right ltr:text-left"
                    >
                      {rawStrength}
                    </span>
                  )}
                </div>
              )}
            </div>
          </button>
        </div>

        {/* Optional Carton Thumbnail — pinned cleanly to the side, never overlaps names */}
        {showThumbnail && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openDrugImageLightbox(validImages, primaryImageIndex);
            }}
            aria-label={`تكبير صورة عبوة ${scientificTitle}`}
            title="اضغط لتكبير صورة عبوة الدواء"
            className="relative w-12 h-12 sm:w-14 sm:h-14 rounded-lg border border-[#DEC4AE] dark:border-[#6A4A35] bg-white/80 dark:bg-slate-900/70 p-0.5 shrink-0 overflow-hidden cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8D613F] ltr:order-first rtl:order-last"
          >
            <BlobImage
              blob={primaryImage?.blob}
              thumbnailKey={primaryImage?.id}
              maxThumbSize={200}
              alt={scientificTitle}
              lazy
              hideFallback
              onImageError={handleImageError}
              className="w-full h-full object-contain rounded"
            />
            {validImages.length > 1 && (
              <span className="absolute bottom-0.5 left-0.5 bg-slate-900/75 text-white text-[9px] font-mono tabular-nums px-1 rounded flex items-center gap-0.5 pointer-events-none">
                <ImageIcon className="w-2.5 h-2.5" />
                <span>{validImages.length}</span>
              </span>
            )}
          </button>
        )}
      </div>

      {/* Dedicated non-overlapping footer for blue multi-category stars & unlink icon (auto-hidden when empty) */}
      <div className="flex flex-wrap items-center justify-between gap-2 w-full min-w-0 pt-1.5 border-t border-[#E8D5C4]/80 dark:border-[#563C2B]/80 empty:hidden">
        <MultiCategoryStarBadge
          mode="drug"
          drug={drug}
          allDrugs={allDrugs}
          categories={categories || []}
          currentCategoryId={categoryId}
          onOpenCategory={onOpenCategory}
          onOpenDrug={onOpenDrug}
          className="max-w-full"
        />

        {onUnlinkDrugFromCategory && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onUnlinkDrugFromCategory(drug, categoryId);
            }}
            title="إزالة الدواء من هذا التصنيف فقط"
            aria-label={`إزالة ${scientificTitle} من هذا التصنيف فقط`}
            className="ms-auto p-1.5 rounded-lg border border-amber-200/80 dark:border-amber-800/70 bg-white/85 dark:bg-slate-900/70 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors shrink-0 cursor-pointer"
          >
            <Unlink className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
});

const CategoryDirectDrugsListInner: React.FC<CategoryDirectDrugsListProps> = ({
  categoryId,
  drugs,
  categories,
  onOpenDrug,
  onOpenCategory,
  onUnlinkDrugFromCategory,
  selectable = false,
  selectedDrugIds,
  onToggleSelectDrug,
  className = '',
}) => {
  const [visibleLimit, setVisibleLimit] = useState(DIRECT_DRUGS_PAGE_SIZE);

  const directDrugs = useMemo(() => {
    const seenIds = new Set<string>();
    const filtered: DrugFull[] = [];
    for (const drug of drugs) {
      if (!isDrugInCategory(drug, categoryId, categories)) continue;
      if (seenIds.has(drug.id)) continue;
      seenIds.add(drug.id);
      filtered.push(drug);
    }
    return sortDrugsMarketAvailableFirst(filtered);
  }, [categoryId, drugs, categories]);

  if (directDrugs.length === 0) {
    return null;
  }

  const visibleDrugs =
    directDrugs.length > visibleLimit ? directDrugs.slice(0, visibleLimit) : directDrugs;
  const remainingCount = directDrugs.length - visibleDrugs.length;

  return (
    <div className={`space-y-2 w-full min-w-0 ${className}`.trim()}>
      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#7A5438] dark:text-[#DFBFA2]">
        <span>الأدوية التابعة للتصنيف ({directDrugs.length})</span>
      </div>
      <div className="block space-y-2 max-h-[30rem] overflow-y-auto overscroll-contain px-0.5 py-0.5">
        {visibleDrugs.map((drug) => (
          <CategoryDrugRow
            key={drug.id}
            drug={drug}
            allDrugs={drugs}
            categories={categories}
            categoryId={categoryId}
            onOpenDrug={onOpenDrug}
            onOpenCategory={onOpenCategory}
            onUnlinkDrugFromCategory={onUnlinkDrugFromCategory}
            selectable={selectable}
            isSelected={Boolean(selectedDrugIds?.has(drug.id))}
            onToggleSelectDrug={onToggleSelectDrug}
          />
        ))}
        {remainingCount > 0 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setVisibleLimit((prev) => prev + DIRECT_DRUGS_PAGE_SIZE);
            }}
            className="w-full py-1.5 rounded-lg border border-[#DEC4AE] dark:border-[#6A4A35] bg-white/80 dark:bg-slate-900/60 text-xs font-semibold text-[#6B472D] dark:text-[#E5CBB3] hover:bg-[#EFE2D5] dark:hover:bg-[#4A3324] transition-colors"
          >
            عرض المزيد ({remainingCount})
          </button>
        )}
      </div>
    </div>
  );
};

export const CategoryDirectDrugsList = React.memo(CategoryDirectDrugsListInner);

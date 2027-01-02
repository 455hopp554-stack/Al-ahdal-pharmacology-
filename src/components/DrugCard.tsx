import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  CheckSquare,
  FileText,
  GitCompareArrows,
  Heart,
  Image as ImageIcon,
  Info,
  Square,
  Store,
  Unlink,
} from 'lucide-react';
import type { Category, DrugFull } from '../types/pharmacology';
import { BlobImage } from './BlobImage';
import { CategoryHierarchyBadges } from './CategoryHierarchyBadges';
import { CrossCategoryNotice } from './CrossCategoryNotice';
import { MultiCategoryStarBadge } from './MultiCategoryStarBadge';
import { openDrugImageLightbox } from '../utils/drugLightboxBridge';

interface DrugCardProps {
  drug: DrugFull;
  categories: Category[];
  isCompared: boolean;
  onOpen: (drugId: string) => void;
  onOpenFullSheet?: (drugId: string) => void;
  onToggleFavorite: (drugId: string) => void;
  onToggleCompare: (drugId: string) => void;
  onToggleMarketAvailable?: (drugId: string) => void;
  bulkSelectMode?: boolean;
  /** Shows an independent checkbox on the right side (RTL) while keeping card/title click opening the drug file. */
  checkboxSelectOnly?: boolean;
  isBulkSelected?: boolean;
  onToggleBulkSelect?: (drugId: string) => void;
  /** Removes the drug from ONLY the current category (never deletes the drug file or other links). */
  onRemoveFromCategory?: (drug: DrugFull, categoryId: string) => void;
  otherCategoriesCount?: number;
  allDrugs?: DrugFull[];
  currentCategoryId?: string | null;
  onOpenCategory?: (categoryId: string) => void;
}

const DrugCardInner: React.FC<DrugCardProps> = ({
  drug,
  categories,
  isCompared,
  onOpen,
  onOpenFullSheet,
  onToggleFavorite,
  onToggleCompare,
  onToggleMarketAvailable,
  bulkSelectMode = false,
  checkboxSelectOnly = false,
  isBulkSelected = false,
  onToggleBulkSelect,
  onRemoveFromCategory,
  otherCategoriesCount = 0,
  allDrugs,
  currentCategoryId,
  onOpenCategory,
}) => {
  const images = useMemo(() => (Array.isArray(drug.images) ? drug.images : []), [drug.images]);
  const ingredients = useMemo(
    () => (Array.isArray(drug.ingredients) ? drug.ingredients : []),
    [drug.ingredients]
  );

  const validImages = useMemo(() => images.filter((img) => Boolean(img?.blob)), [images]);
  const primaryImageIndex = useMemo(() => {
    const idx = validImages.findIndex((img) => img.isPrimary);
    return idx >= 0 ? idx : 0;
  }, [validImages]);
  const primaryImage = validImages[primaryImageIndex] || validImages[0] || null;

  const [imageBroken, setImageBroken] = useState(false);
  useEffect(() => {
    setImageBroken(false);
  }, [primaryImage?.id]);

  const handleImageError = useCallback(() => {
    setImageBroken(true);
  }, []);

  const rawGeneric = drug.genericName?.trim() || '';
  const rawBrand = drug.brandName?.trim() || '';

  // Scientific/generic name is prominent; fallback cleanly to brand if generic is absent
  const scientificTitle = rawGeneric || rawBrand || 'دواء بدون اسم';
  const tradeName =
    rawGeneric && rawBrand && rawBrand.toLowerCase() !== rawGeneric.toLowerCase()
      ? rawBrand
      : '';

  const directStrength = drug.strength?.trim() || '';
  const ingredientStrength =
    !directStrength && ingredients.length > 0
      ? ingredients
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
  const displayStrength = directStrength || ingredientStrength;

  const metadataItems = [
    drug.dosageForm?.trim() || '',
    drug.manufacturer?.trim() || '',
    drug.price ? `${drug.price}${drug.currency ? ` ${drug.currency}` : ''}` : '',
  ].filter(Boolean);

  const ingredientsLine =
    ingredients.length > 0
      ? ingredients
          .map((i) => {
            const name = i?.name?.trim() || '';
            const s = i?.strength?.trim() || '';
            const u = i?.unit?.trim() || '';
            if (!name) return '';
            if (!s) return name;
            return u && !s.toLowerCase().includes(u.toLowerCase())
              ? `${name} ${s} ${u}`
              : `${name} ${s}`;
          })
          .filter(Boolean)
          .join(' + ')
      : '';

  const stackBrandAndStrength =
    Boolean(tradeName && displayStrength) &&
    (tradeName.length > 22 || displayStrength.length > 18);

  const handleOpenOrSelect = () => {
    if (bulkSelectMode && !checkboxSelectOnly && onToggleBulkSelect) {
      onToggleBulkSelect(drug.id);
    } else {
      onOpen(drug.id);
    }
  };

  const handleOpenLightbox = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (validImages.length > 0) {
      openDrugImageLightbox(validImages, primaryImageIndex);
    }
  };

  const showThumbnail = Boolean(primaryImage?.blob && !imageBroken);
  const showCardSelectedRing = (bulkSelectMode || checkboxSelectOnly) && isBulkSelected;

  return (
    <article
      className={`group bg-white dark:bg-slate-900 border rounded-2xl overflow-hidden transition-colors duration-150 flex flex-col h-auto ${
        showCardSelectedRing
          ? 'border-sky-500 ring-2 ring-sky-500/30 dark:border-sky-400'
          : 'border-slate-200 dark:border-slate-800 hover:border-sky-500/60 dark:hover:border-sky-400/50'
      }`}
    >
      <div className="p-4 flex-1 flex flex-col gap-3">
        {/* Top Row: Independent right checkbox (RTL) + Category hierarchy + open file / bulk controls */}
        <div className="flex items-start justify-between gap-2 min-w-0">
          {checkboxSelectOnly && onToggleBulkSelect && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleBulkSelect(drug.id);
              }}
              aria-pressed={isBulkSelected}
              aria-label={isBulkSelected ? `إلغاء تحديد ${scientificTitle}` : `تحديد ${scientificTitle}`}
              title={isBulkSelected ? 'إلغاء التحديد' : 'تحديد الدواء'}
              className={`mt-0.5 w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                isBulkSelected
                  ? 'bg-sky-600 text-white border-sky-600'
                  : 'bg-white dark:bg-slate-800/80 text-slate-400 dark:text-slate-500 border-slate-300 dark:border-slate-600 hover:border-sky-500 hover:text-sky-600'
              }`}
            >
              {isBulkSelected ? (
                <CheckSquare className="w-4 h-4" />
              ) : (
                <Square className="w-4 h-4" />
              )}
            </button>
          )}
          <div className="min-w-0 flex-1 space-y-1.5">
            <CategoryHierarchyBadges
              categoryId={currentCategoryId !== undefined && currentCategoryId ? currentCategoryId : drug.categoryId}
              categories={categories}
              onSelectCategory={onOpenCategory}
              compact
            />
            {Array.isArray(allDrugs) ||
            (Array.isArray(drug.linkedCategoryIds) && drug.linkedCategoryIds.length > 0) ? (
              <CrossCategoryNotice
                drug={drug}
                allDrugs={allDrugs || []}
                categories={categories}
                currentCategoryId={currentCategoryId}
                onOpenCategory={onOpenCategory}
                onOpenDrug={onOpen}
                compact
              />
            ) : (
              otherCategoriesCount > 0 && (
                <div className="flex items-center gap-1 text-[11px] font-medium text-sky-700 dark:text-sky-300 leading-tight">
                  <Info className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span className="tabular-nums">
                    {otherCategoriesCount === 1
                      ? 'موجود أيضاً في تصنيف آخر'
                      : `موجود أيضاً في ${otherCategoriesCount} تصنيفات أخرى`}
                  </span>
                </div>
              )
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {bulkSelectMode && !checkboxSelectOnly && onToggleBulkSelect && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleBulkSelect(drug.id);
                }}
                aria-pressed={isBulkSelected}
                aria-label={isBulkSelected ? `إلغاء تحديد ${scientificTitle}` : `تحديد ${scientificTitle}`}
                className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                  isBulkSelected
                    ? 'bg-sky-600 text-white border-sky-500'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-sky-50'
                }`}
              >
                {isBulkSelected ? (
                  <CheckSquare className="w-3.5 h-3.5" />
                ) : (
                  <Square className="w-3.5 h-3.5" />
                )}
                <span>{isBulkSelected ? 'محدد' : 'تحديد'}</span>
              </button>
            )}

            {onOpenFullSheet && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenFullSheet(drug.id);
                }}
                className="w-9 h-9 rounded-lg border border-sky-200 dark:border-sky-800/70 bg-sky-50/80 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/60 flex items-center justify-center shrink-0 transition-colors"
                title="فتح ملف / الورقة الكاملة للدواء"
                aria-label={`فتح الورقة الكاملة للدواء ${scientificTitle}`}
              >
                <FileText className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Main Adaptive Content Row: Text block + Optional Left Carton Thumbnail */}
        <div className="flex items-start justify-between gap-3 min-w-0 flex-1">
          {/* Center/Right Text Column — Full wrapping, zero truncation */}
          <div className="min-w-0 flex-1 flex flex-col gap-1.5 ltr:order-last rtl:order-first">
            {/* Scientific / Generic Name Row with Multi-Category Blue Star */}
            <div className="flex items-start gap-1 min-w-0 w-full">
              <button
                type="button"
                onClick={handleOpenOrSelect}
                className="min-w-0 flex-1 rtl:text-right ltr:text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded-lg cursor-pointer"
              >
                <h3
                  dir="auto"
                  className="w-full text-base sm:text-[17px] font-bold leading-snug text-slate-900 dark:text-white whitespace-normal break-words [overflow-wrap:anywhere] rtl:text-right ltr:text-left"
                >
                  <span
                    className={
                      drug.isMarketAvailable
                        ? 'inline rounded bg-yellow-200 dark:bg-yellow-400/35 text-slate-950 dark:text-yellow-100 ring-1 ring-yellow-300 dark:ring-yellow-500/50 px-1.5 py-0.5 [box-decoration-break:clone]'
                        : undefined
                    }
                  >
                    {scientificTitle}
                  </span>
                </h3>
              </button>
              <MultiCategoryStarBadge
                mode="drug"
                drug={drug}
                allDrugs={allDrugs}
                categories={categories}
                currentCategoryId={currentCategoryId}
                onOpenCategory={onOpenCategory}
                onOpenDrug={onOpen}
                className="mt-0.5"
              />
            </div>

            {(tradeName || displayStrength || ingredientsLine || metadataItems.length > 0) && (
              <button
                type="button"
                onClick={handleOpenOrSelect}
                className="min-w-0 w-full flex flex-col gap-1.5 rtl:text-right ltr:text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded-lg cursor-pointer"
              >
                {/* Brand Name & Strength */}
                {(tradeName || displayStrength) && (
                  <div
                    className={
                      stackBrandAndStrength
                        ? 'flex flex-col items-start gap-1 w-full min-w-0'
                        : 'flex flex-wrap items-baseline justify-start gap-x-2 gap-y-1 w-full min-w-0'
                    }
                  >
                    {tradeName && (
                      <span
                        dir="auto"
                        className="text-sm font-semibold leading-snug text-slate-700 dark:text-slate-200 whitespace-normal break-words [overflow-wrap:anywhere] rtl:text-right ltr:text-left"
                      >
                        {tradeName}
                      </span>
                    )}
                    {!stackBrandAndStrength && tradeName && displayStrength && (
                      <span
                        aria-hidden="true"
                        className="text-xs text-slate-400 dark:text-slate-500 select-none shrink-0"
                      >
                        ·
                      </span>
                    )}
                    {displayStrength && (
                      <span
                        dir="auto"
                        className="text-xs sm:text-[13px] font-semibold tabular-nums leading-snug text-sky-700 dark:text-sky-300 whitespace-normal break-words [overflow-wrap:anywhere]"
                      >
                        {displayStrength}
                      </span>
                    )}
                  </div>
                )}

                {/* Active Ingredients Summary */}
                {ingredientsLine && (
                  <p
                    dir="auto"
                    className="text-xs leading-relaxed text-slate-500 dark:text-slate-400 whitespace-normal break-words [overflow-wrap:anywhere] rtl:text-right ltr:text-left"
                  >
                    {ingredientsLine}
                  </p>
                )}

                {/* Secondary Metadata (Form, Manufacturer, Price) */}
                {metadataItems.length > 0 && (
                  <div className="pt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {metadataItems.map((item, idx) => (
                      <React.Fragment key={idx}>
                        {idx > 0 && <span aria-hidden="true">·</span>}
                        <span className="whitespace-normal break-words [overflow-wrap:anywhere]">
                          {item}
                        </span>
                      </React.Fragment>
                    ))}
                  </div>
                )}
              </button>
            )}
          </div>

          {/* Left Carton Thumbnail — rendered ONLY when a saved image genuinely exists */}
          {showThumbnail && (
            <button
              type="button"
              onClick={handleOpenLightbox}
              aria-label={`تكبير صورة عبوة ${scientificTitle}`}
              title="اضغط لتكبير صورة عبوة الدواء"
              className="relative w-16 h-16 sm:w-20 sm:h-20 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/50 p-1 shrink-0 overflow-hidden cursor-zoom-in focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ltr:order-first rtl:order-last transition-colors hover:border-sky-400 dark:hover:border-sky-500"
            >
              <BlobImage
                blob={primaryImage?.blob}
                thumbnailKey={primaryImage?.id}
                maxThumbSize={320}
                alt={scientificTitle}
                lazy
                hideFallback
                onImageError={handleImageError}
                className="w-full h-full object-contain rounded-lg transition-transform duration-200 group-hover:scale-[1.03]"
              />
              {validImages.length > 1 && (
                <span className="absolute bottom-1 left-1 bg-slate-900/75 text-white text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded flex items-center gap-0.5 pointer-events-none">
                  <ImageIcon className="w-2.5 h-2.5" />
                  <span>{validImages.length}</span>
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Bottom Action Bar */}
      <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 bg-slate-50/50 dark:bg-slate-900/60">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(drug.id);
            }}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              drug.isFavorite
                ? 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            aria-label={drug.isFavorite ? 'إزالة من المفضلة' : 'إضافة للمفضلة'}
          >
            <Heart className={`w-3.5 h-3.5 ${drug.isFavorite ? 'fill-current' : ''}`} />
            <span>{drug.isFavorite ? 'مفضل' : 'تفضيل'}</span>
          </button>

          {onToggleMarketAvailable && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleMarketAvailable(drug.id);
              }}
              aria-pressed={drug.isMarketAvailable}
              aria-label={
                drug.isMarketAvailable
                  ? `إلغاء تحديد توفر ${scientificTitle} في السوق`
                  : `تحديد ${scientificTitle} كمتوفر في السوق`
              }
              title={
                drug.isMarketAvailable
                  ? 'متوفر في السوق — اضغط لإلغاء التحديد'
                  : 'تحديد كمتوفر في السوق'
              }
              className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                drug.isMarketAvailable
                  ? 'bg-yellow-100 dark:bg-yellow-500/25 border-yellow-400 dark:border-yellow-500/60 text-amber-900 dark:text-yellow-200 hover:bg-yellow-200/80'
                  : 'bg-white dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:border-yellow-400 hover:text-amber-800 dark:hover:text-yellow-300'
              }`}
            >
              {drug.isMarketAvailable ? (
                <>
                  <BadgeCheck className="w-3.5 h-3.5 text-amber-700 dark:text-yellow-300" />
                  <span>متوفر</span>
                </>
              ) : (
                <>
                  <Store className="w-3.5 h-3.5" />
                  <span>متوفر؟</span>
                </>
              )}
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {onRemoveFromCategory && currentCategoryId && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRemoveFromCategory(drug, currentCategoryId);
              }}
              className="flex items-center gap-1 px-2 py-1.5 rounded-lg border border-amber-200/90 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/35 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="إزالة الدواء من هذا التصنيف فقط دون حذف ملفه أو بقية التصنيفات المرتبطة"
              aria-label={`إزالة ${scientificTitle} من هذا التصنيف فقط`}
            >
              <Unlink className="w-3.5 h-3.5" />
              <span>إزالة</span>
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleCompare(drug.id);
            }}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              isCompared
                ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            aria-label={isCompared ? 'إزالة من المقارنة' : 'إضافة للمقارنة'}
          >
            <GitCompareArrows className="w-3.5 h-3.5" />
            <span>{isCompared ? 'في المقارنة' : 'مقارنة'}</span>
          </button>
        </div>
      </div>
    </article>
  );
};

export const DrugCard = React.memo(DrugCardInner);

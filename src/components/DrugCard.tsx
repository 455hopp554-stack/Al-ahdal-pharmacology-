import React from 'react';
import {
  BadgeCheck,
  CheckSquare,
  FileText,
  GitCompareArrows,
  Heart,
  Image as ImageIcon,
  Square,
  Store,
} from 'lucide-react';
import type { Category, DrugFull } from '../types/pharmacology';
import { BlobImage } from './BlobImage';
import { CategoryHierarchyBadges } from './CategoryHierarchyBadges';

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
  isBulkSelected?: boolean;
  onToggleBulkSelect?: (drugId: string) => void;
}

export const DrugCard: React.FC<DrugCardProps> = ({
  drug,
  categories,
  isCompared,
  onOpen,
  onOpenFullSheet,
  onToggleFavorite,
  onToggleCompare,
  onToggleMarketAvailable,
  bulkSelectMode = false,
  isBulkSelected = false,
  onToggleBulkSelect,
}) => {
  const images = Array.isArray(drug.images) ? drug.images : [];
  const ingredients = Array.isArray(drug.ingredients) ? drug.ingredients : [];
  const primaryImage = images.find((img) => img.isPrimary) || images[0] || null;

  const hasBrand = Boolean(drug.brandName && drug.brandName.trim());
  const hasGeneric = Boolean(drug.genericName && drug.genericName.trim());
  const displayBrand = hasBrand ? drug.brandName : drug.genericName || 'دواء بدون اسم';
  const displayGeneric = hasGeneric ? drug.genericName : '';

  const metadataItems = [
    drug.strength,
    drug.dosageForm,
    drug.manufacturer,
    drug.price ? `${drug.price}${drug.currency ? ` ${drug.currency}` : ''}` : '',
  ].filter(Boolean);

  const handleOpenOrSelect = () => {
    if (bulkSelectMode && onToggleBulkSelect) {
      onToggleBulkSelect(drug.id);
    } else {
      onOpen(drug.id);
    }
  };

  return (
    <article
      className={`group bg-white dark:bg-slate-900 border rounded-xl overflow-hidden transition-colors duration-150 flex flex-col ${
        bulkSelectMode && isBulkSelected
          ? 'border-sky-500 ring-2 ring-sky-500/30 dark:border-sky-400'
          : 'border-slate-200 dark:border-slate-800 hover:border-sky-500/60 dark:hover:border-sky-400/50'
      }`}
    >
      <div className="relative">
        <button
          type="button"
          onClick={handleOpenOrSelect}
          className="text-right w-full block focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
        >
          <div className="relative w-full aspect-[4/3] bg-slate-100 dark:bg-slate-800/60 overflow-hidden border-b border-slate-100 dark:border-slate-800">
            <BlobImage
              blob={primaryImage?.blob}
              alt={displayBrand}
              className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
              fallbackLabel={displayGeneric || displayBrand}
            />
            {images.length > 1 && (
              <div className="absolute bottom-2 left-2 bg-slate-900/75 text-white text-[11px] font-mono tabular-nums px-2 py-0.5 rounded flex items-center gap-1">
                <ImageIcon className="w-3 h-3" />
                <span>{images.length}</span>
              </div>
            )}
          </div>
        </button>

        {bulkSelectMode && onToggleBulkSelect && (
          <button
            type="button"
            onClick={() => onToggleBulkSelect(drug.id)}
            aria-pressed={isBulkSelected}
            aria-label={isBulkSelected ? `إلغاء تحديد ${displayBrand}` : `تحديد ${displayBrand}`}
            className={`absolute top-2 right-2 z-10 flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold shadow-sm border transition-colors ${
              isBulkSelected
                ? 'bg-sky-600 text-white border-sky-500'
                : 'bg-white/95 dark:bg-slate-900/95 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-sky-50'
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

        {drug.isMarketAvailable && (
          <div
            className="absolute top-2 left-2 z-10 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-yellow-200/95 dark:bg-yellow-400/90 text-slate-950 border border-yellow-400 dark:border-yellow-300 text-[11px] font-bold shadow-xs pointer-events-none"
            title="متوفر في السوق"
          >
            <BadgeCheck className="w-3.5 h-3.5 text-amber-800 shrink-0" />
            <span>متوفر في السوق</span>
          </div>
        )}
      </div>

      <div className="p-4 flex-1 flex flex-col">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1 text-right">
            <button
              type="button"
              onClick={handleOpenOrSelect}
              className="text-right w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded block"
            >
              <div className="mb-2">
                <CategoryHierarchyBadges categoryId={drug.categoryId} categories={categories} compact />
              </div>

              {hasBrand && (
                <h3 className="text-base font-semibold leading-snug line-clamp-1">
                  <span
                    className={
                      drug.isMarketAvailable
                        ? 'inline-block rounded bg-yellow-200 dark:bg-yellow-400/35 text-slate-950 dark:text-yellow-100 ring-1 ring-yellow-300 dark:ring-yellow-500/50 px-1.5 py-0.5'
                        : 'text-slate-900 dark:text-white'
                    }
                  >
                    {drug.brandName}
                  </span>
                </h3>
              )}
            </button>

            {/* Scientific / Generic Name Row — clicking the scientific name or button next to it toggles market availability */}
            <div className="mt-1 flex items-center justify-between gap-1.5 min-w-0">
              {displayGeneric ? (
                <button
                  type="button"
                  onClick={() => onToggleMarketAvailable?.(drug.id)}
                  aria-pressed={drug.isMarketAvailable}
                  title={
                    drug.isMarketAvailable
                      ? 'متوفر في السوق — اضغط على الاسم العلمي لإلغاء التحديد'
                      : 'اضغط على الاسم العلمي لتحديد الدواء كمتوفر في السوق'
                  }
                  className={`min-w-0 text-right focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded transition-colors ${
                    hasBrand ? 'text-xs font-medium' : 'text-base font-semibold'
                  } ${
                    drug.isMarketAvailable
                      ? 'bg-yellow-200 dark:bg-yellow-400/35 text-slate-950 dark:text-yellow-100 ring-1 ring-yellow-300 dark:ring-yellow-500/50 px-1.5 py-0.5 font-semibold'
                      : hasBrand
                        ? 'text-slate-600 dark:text-slate-300 hover:bg-yellow-50 dark:hover:bg-yellow-950/30 px-1 py-0.5'
                        : 'text-slate-900 dark:text-white hover:bg-yellow-50 dark:hover:bg-yellow-950/30 px-1 py-0.5'
                  }`}
                  dir="ltr"
                  style={{ textAlign: 'right' }}
                >
                  <span className="line-clamp-1 break-all">{displayGeneric}</span>
                </button>
              ) : (
                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                  {hasBrand ? 'الاسم العلمي غير مسجل' : 'دواء بدون اسم'}
                </span>
              )}

              {onToggleMarketAvailable && (
                <button
                  type="button"
                  onClick={() => onToggleMarketAvailable(drug.id)}
                  aria-pressed={drug.isMarketAvailable}
                  aria-label={
                    drug.isMarketAvailable
                      ? `إلغاء تحديد توفر ${displayBrand} في السوق`
                      : `تحديد ${displayBrand} كمتوفر في السوق`
                  }
                  title={
                    drug.isMarketAvailable
                      ? 'متوفر في السوق — اضغط لإلغاء التحديد'
                      : 'تحديد كمتوفر في السوق'
                  }
                  className={`shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[11px] font-semibold transition-colors ${
                    drug.isMarketAvailable
                      ? 'bg-yellow-100 dark:bg-yellow-500/25 border-yellow-400 dark:border-yellow-500/60 text-amber-900 dark:text-yellow-200 hover:bg-yellow-200/80'
                      : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-yellow-400 hover:text-amber-800 dark:hover:text-yellow-300'
                  }`}
                >
                  {drug.isMarketAvailable ? (
                    <>
                      <BadgeCheck className="w-3.5 h-3.5 text-amber-700 dark:text-yellow-300" />
                      <span>متوفر</span>
                    </>
                  ) : (
                    <>
                      <Store className="w-3 h-3" />
                      <span>متوفر؟</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {onOpenFullSheet && (
            <button
              type="button"
              onClick={() => onOpenFullSheet(drug.id)}
              className="w-9 h-9 rounded-lg border border-sky-200 dark:border-sky-800/70 bg-sky-50/80 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/60 flex items-center justify-center shrink-0 transition-colors"
              title="استعراض الورقة الكاملة للدواء"
              aria-label={`استعراض الورقة الكاملة للدواء ${displayBrand}`}
            >
              <FileText className="w-4 h-4" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={handleOpenOrSelect}
          className="text-right w-full flex-1 flex flex-col focus:outline-none"
        >
          {ingredients.length > 0 && (
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 line-clamp-1">
              {ingredients
                .map((i) => (i?.strength ? `${i?.name || ''} ${i.strength}` : i?.name || ''))
                .filter(Boolean)
                .join(' + ')}
            </p>
          )}

          {metadataItems.length > 0 && (
            <div className="mt-auto pt-3 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {metadataItems.map((item, idx) => (
                <React.Fragment key={idx}>
                  {idx > 0 && <span aria-hidden="true">·</span>}
                  <span className="truncate max-w-[140px]">{item}</span>
                </React.Fragment>
              ))}
            </div>
          )}
        </button>
      </div>

      <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 bg-slate-50/50 dark:bg-slate-900/60">
        <button
          type="button"
          onClick={() => onToggleFavorite(drug.id)}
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

        <button
          type="button"
          onClick={() => onToggleCompare(drug.id)}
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
    </article>
  );
};

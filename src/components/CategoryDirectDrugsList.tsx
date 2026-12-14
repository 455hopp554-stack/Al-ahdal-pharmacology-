import React, { useMemo } from 'react';
import { Pill } from 'lucide-react';
import type { DrugFull } from '../types/pharmacology';
import { sortDrugsMarketAvailableFirst } from '../utils/drugSorting';

interface CategoryDirectDrugsListProps {
  categoryId: string;
  drugs: DrugFull[];
  onOpenDrug: (drugId: string) => void;
  className?: string;
}

export const CategoryDirectDrugsList: React.FC<CategoryDirectDrugsListProps> = ({
  categoryId,
  drugs,
  onOpenDrug,
  className = '',
}) => {
  const directDrugs = useMemo(() => {
    const seenIds = new Set<string>();
    const filtered: DrugFull[] = [];
    for (const drug of drugs) {
      if (drug.categoryId !== categoryId) continue;
      if (seenIds.has(drug.id)) continue;
      seenIds.add(drug.id);
      filtered.push(drug);
    }
    return sortDrugsMarketAvailableFirst(filtered);
  }, [categoryId, drugs]);

  if (directDrugs.length === 0) {
    return null;
  }

  return (
    <div className={`space-y-2 w-full min-w-0 ${className}`.trim()}>
      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#7A5438] dark:text-[#DFBFA2]">
        <span>الأدوية التابعة للتصنيف ({directDrugs.length})</span>
      </div>
      <div className="flex flex-col gap-2 max-h-[28rem] overflow-y-auto pr-0.5">
        {directDrugs.map((drug) => {
          const rawGeneric = drug.genericName?.trim() || '';
          const rawBrand = drug.brandName?.trim() || '';
          const directStrength = drug.strength?.trim() || '';
          const ingredientStrength =
            !directStrength && Array.isArray(drug.ingredients)
              ? drug.ingredients
                  .map((ing) => {
                    const s = ing.strength?.trim() || '';
                    const u = ing.unit?.trim() || '';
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
          const stackSubDetails =
            Boolean(tradeName && rawStrength) &&
            (tradeName.length > 20 || rawStrength.length > 16);

          return (
            <button
              key={drug.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenDrug(drug.id);
              }}
              className="w-full h-auto min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[#DEC4AE] bg-[#F7EFE8] hover:bg-[#EFE2D5] active:bg-[#E7D5C3] text-[#4E3422] dark:border-[#6A4A35] dark:bg-[#3A281C]/75 dark:hover:bg-[#4A3324] dark:active:bg-[#573D2B] dark:text-[#F5E6D8] flex items-start gap-2.5 text-right transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8D613F]"
            >
              <Pill className="w-4 h-4 shrink-0 mt-1.5 text-[#7D5333] dark:text-[#D9B392]" />
              <div className="min-w-0 flex-1 flex flex-col gap-1 text-right">
                <span
                  dir="auto"
                  className="block w-full text-base sm:text-[17px] font-extrabold leading-snug text-[#452B19] dark:text-[#FAF0E6] whitespace-normal break-words [overflow-wrap:anywhere] text-right"
                >
                  {scientificTitle}
                </span>

                {hasSubDetails && (
                  <div
                    className={
                      stackSubDetails
                        ? 'flex flex-col items-start gap-0.5 w-full min-w-0'
                        : 'flex flex-wrap items-baseline justify-start gap-x-2 gap-y-0.5 w-full min-w-0'
                    }
                  >
                    {tradeName && (
                      <span
                        dir="auto"
                        className="text-xs sm:text-[13px] font-medium leading-snug text-[#6B472D] dark:text-[#E5CBB3] whitespace-normal break-words [overflow-wrap:anywhere] text-right"
                      >
                        {tradeName}
                      </span>
                    )}
                    {!stackSubDetails && tradeName && rawStrength && (
                      <span
                        aria-hidden="true"
                        className="text-xs text-[#B89374] dark:text-[#8E694D] select-none shrink-0"
                      >
                        ·
                      </span>
                    )}
                    {rawStrength && (
                      <span
                        dir="auto"
                        className="text-[11px] sm:text-xs font-semibold tabular-nums leading-snug text-[#7D5333] dark:text-[#D9B392] whitespace-normal break-words [overflow-wrap:anywhere] text-right"
                      >
                        {rawStrength}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};


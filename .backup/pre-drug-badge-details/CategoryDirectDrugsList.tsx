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
      <div className="flex flex-col gap-1.5 max-h-72 overflow-y-auto pr-0.5">
        {directDrugs.map((drug) => {
          const scientificName =
            drug.genericName?.trim() || drug.brandName?.trim() || 'دواء بدون اسم علمي';
          return (
            <button
              key={drug.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenDrug(drug.id);
              }}
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-[#DEC4AE] bg-[#F7EFE8] hover:bg-[#EFE2D5] active:bg-[#E7D5C3] text-[#4E3422] dark:border-[#6A4A35] dark:bg-[#3A281C]/75 dark:hover:bg-[#4A3324] dark:active:bg-[#573D2B] dark:text-[#F5E6D8] flex items-start gap-2 text-right transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8D613F]"
            >
              <Pill className="w-3.5 h-3.5 shrink-0 mt-1 text-[#7D5333] dark:text-[#D9B392]" />
              <span
                dir="auto"
                className="min-w-0 flex-1 text-xs sm:text-[13px] font-semibold leading-snug whitespace-normal break-words [overflow-wrap:anywhere] text-right"
              >
                {scientificName}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

import React, { useMemo } from 'react';
import { Heart, Plus } from 'lucide-react';
import type { Category, DrugFull } from '../types/pharmacology';
import { DrugCard } from '../components/DrugCard';
import { sortDrugsMarketAvailableFirst } from '../utils/drugSorting';

interface FavoritesViewProps {
  drugs: DrugFull[];
  categories: Category[];
  compareIds: string[];
  onOpenDrug: (drugId: string) => void;
  onOpenFullSheet?: (drugId: string) => void;
  onToggleFavorite: (drugId: string) => void;
  onToggleCompare: (drugId: string) => void;
  onToggleMarketAvailable?: (drugId: string) => void;
  onBrowseDrugs: () => void;
}

export const FavoritesView: React.FC<FavoritesViewProps> = ({
  drugs,
  categories,
  compareIds,
  onOpenDrug,
  onOpenFullSheet,
  onToggleFavorite,
  onToggleCompare,
  onToggleMarketAvailable,
  onBrowseDrugs,
}) => {
  const favorites = useMemo(
    () => sortDrugsMarketAvailableFirst(drugs.filter((d) => d.isFavorite)),
    [drugs]
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            الأدوية المفضلة ({favorites.length})
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            وصول سريع للأدوية التي تعتمدها بشكل متكرر في عملك الصيدلاني
          </p>
        </div>
      </div>

      {favorites.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
          <Heart className="w-8 h-8 text-rose-400 mx-auto" />
          <div className="text-base font-semibold text-slate-900 dark:text-white">
            قائمة المفضلة فارغة
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            اضغط على زر "تفضيل" في بطاقة أي دواء أو من صفحة تفاصيله لإضافته هنا.
          </p>
          <button
            type="button"
            onClick={onBrowseDrugs}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>استعراض الأدوية</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {favorites.map((drug) => (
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
            />
          ))}
        </div>
      )}
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { Check, Download, Pill, Search, Sparkles, X } from 'lucide-react';
import type { Category, DrugFull } from '../types/pharmacology';
import { getCategoryPath } from '../utils/categoriesTree';
import { matchesBilingualQuery } from '../utils/bilingualSearch';
import { sortDrugsMarketAvailableFirst } from '../utils/drugSorting';
import { BlobImage } from './BlobImage';
import { VoiceSearchButton } from './VoiceSearchButton';

export interface DrugImportSelectionOptions {
  mergePolicy: 'fill-empty' | 'overwrite';
  includeScientificIdentity: boolean;
  includeDosageDetails: boolean;
  includeClinicalAndInteractions: boolean;
  includeStrengthAndPack: boolean;
  includeCommercialInfo: boolean;
  includeBrandAndNotes: boolean;
}

interface DrugImportFromExistingModalProps {
  open: boolean;
  drugs: DrugFull[];
  categories: Category[];
  excludeDrugId?: string;
  onClose: () => void;
  onImport: (sourceDrug: DrugFull, options: DrugImportSelectionOptions) => void;
}

export const DrugImportFromExistingModal: React.FC<DrugImportFromExistingModalProps> = ({
  open,
  drugs,
  categories,
  excludeDrugId,
  onClose,
  onImport,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDrugId, setSelectedDrugId] = useState<string>('');
  const [mergePolicy, setMergePolicy] = useState<'fill-empty' | 'overwrite'>('fill-empty');

  const [includeScientificIdentity, setIncludeScientificIdentity] = useState(true);
  const [includeDosageDetails, setIncludeDosageDetails] = useState(true);
  const [includeClinicalAndInteractions, setIncludeClinicalAndInteractions] = useState(true);
  const [includeStrengthAndPack, setIncludeStrengthAndPack] = useState(false);
  const [includeCommercialInfo, setIncludeCommercialInfo] = useState(false);
  const [includeBrandAndNotes, setIncludeBrandAndNotes] = useState(false);

  const availableDrugs = useMemo(() => {
    const base = drugs.filter((d) => d.id !== excludeDrugId);
    if (!searchQuery.trim()) {
      return sortDrugsMarketAvailableFirst(
        base.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      );
    }
    return sortDrugsMarketAvailableFirst(
      base.filter((d) => {
        const catNames = getCategoryPath(d.categoryId, categories)
          .map((c) => `${c.nameAr} ${c.nameEn}`)
          .join(' ');
        const ings = d.ingredients.map((i) => `${i.name} ${i.strength}`).join(' ');
        const haystack = [
          d.brandName,
          d.genericName,
          ings,
          d.strength,
          d.dosageForm,
          d.manufacturer,
          catNames,
          d.barcode,
        ].join(' ');
        return matchesBilingualQuery(haystack, searchQuery);
      })
    );
  }, [drugs, categories, excludeDrugId, searchQuery]);

  const selectedDrug = useMemo(
    () => availableDrugs.find((d) => d.id === selectedDrugId) || drugs.find((d) => d.id === selectedDrugId) || null,
    [availableDrugs, drugs, selectedDrugId]
  );

  if (!open) return null;

  const hasAnySection =
    includeScientificIdentity ||
    includeDosageDetails ||
    includeClinicalAndInteractions ||
    includeStrengthAndPack ||
    includeCommercialInfo ||
    includeBrandAndNotes;

  const handleConfirmImport = () => {
    if (!selectedDrug || !hasAnySection) return;
    onImport(selectedDrug, {
      mergePolicy,
      includeScientificIdentity,
      includeDosageDetails,
      includeClinicalAndInteractions,
      includeStrengthAndPack,
      includeCommercialInfo,
      includeBrandAndNotes,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-4">
      <div className="w-full max-w-3xl max-h-[92vh] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center text-emerald-700 dark:text-emerald-300 shrink-0">
              <Download className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                جلب بيانات من دواء مسجل مسبقاً
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                مفيد للأدوية التي تشترك بالخصائص وتختلف بالتركيز أو الشركة المصنعة (بدون استبدال صورك الحالية)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Search Input with Voice Search */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
              ابحث عن الدواء بالاسم التجاري أو العلمي أو المادة الفعالة (بالكتابة أو الصوت)
            </label>
            <div className="relative flex items-center">
              <Search className="w-4 h-4 text-slate-400 absolute right-3.5 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="مثال: Paracetamol أو Panadol أو باراسيتامول أو اسم الشركة..."
                className="w-full pr-10 pl-24 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                autoFocus
              />
              <div className="absolute left-2 flex items-center gap-1">
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    title="مسح البحث"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <VoiceSearchButton onTranscript={(text) => setSearchQuery(text)} />
              </div>
            </div>
          </div>

          {/* Drugs Picker List */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>الأدوية المتاحة ({availableDrugs.length})</span>
              {selectedDrug && (
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  المختار: {selectedDrug.brandName || selectedDrug.genericName}
                </span>
              )}
            </div>

            {availableDrugs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                {drugs.length <= (excludeDrugId ? 1 : 0)
                  ? 'لا توجد أدوية أخرى مسجلة في الموسوعة بعد.'
                  : 'لم يتم العثور على دواء مطابق للبحث الحالي.'}
              </div>
            ) : (
              <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {availableDrugs.slice(0, 40).map((d) => {
                  const isSelected = d.id === selectedDrug?.id;
                  const thumb = d.images.find((i) => i.isPrimary) || d.images[0] || null;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setSelectedDrugId(d.id)}
                      className={`w-full text-right p-3 flex items-center justify-between gap-3 transition-colors ${
                        isSelected
                          ? 'bg-emerald-50 dark:bg-emerald-950/40'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 overflow-hidden shrink-0 flex items-center justify-center">
                          {thumb ? (
                            <BlobImage
                              blob={thumb.blob}
                              alt={d.brandName || d.genericName}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Pill className="w-4 h-4 text-slate-400" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                            {d.brandName || d.genericName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {[d.genericName, d.strength, d.dosageForm, d.manufacturer]
                              .filter(Boolean)
                              .join(' · ') || 'بدون تفاصيل إضافية'}
                          </div>
                        </div>
                      </div>

                      <div
                        className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 border ${
                          isSelected
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-slate-300 dark:border-slate-600 text-transparent'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Options for Selected Drug */}
          {selectedDrug && (
            <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                  <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>اختر الأقسام المراد جلبها من «{selectedDrug.brandName || selectedDrug.genericName}»:</span>
                </div>

                <div className="flex items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setMergePolicy('fill-empty')}
                    className={`px-2.5 py-1 rounded-lg border font-semibold transition-colors ${
                      mergePolicy === 'fill-empty'
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    ملء الفارغ فقط
                  </button>
                  <button
                    type="button"
                    onClick={() => setMergePolicy('overwrite')}
                    className={`px-2.5 py-1 rounded-lg border font-semibold transition-colors ${
                      mergePolicy === 'overwrite'
                        ? 'bg-amber-600 border-amber-600 text-white'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    استبدال الحقول المحددة
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <label className="flex items-start gap-2 p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeScientificIdentity}
                    onChange={(e) => setIncludeScientificIdentity(e.target.checked)}
                    className="mt-0.5 accent-emerald-600"
                  />
                  <span>
                    <strong className="block text-slate-900 dark:text-white">
                      الاسم العلمي والمواد الفعالة والتصنيف
                    </strong>
                    <span className="text-[11px] text-slate-500">
                      الاسم العلمي، المواد الفعالة، التركيب الكامل، المواد المساعدة، التصنيف
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2 p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeDosageDetails}
                    onChange={(e) => setIncludeDosageDetails(e.target.checked)}
                    className="mt-0.5 accent-emerald-600"
                  />
                  <span>
                    <strong className="block text-slate-900 dark:text-white">
                      الشكل الدوائي والجرعات التفصيلية
                    </strong>
                    <span className="text-[11px] text-slate-500">
                      الشكل، طريقة الإعطاء، جرعة البالغين والأطفال والكلى والكبد والتكرار
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2 p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeClinicalAndInteractions}
                    onChange={(e) => setIncludeClinicalAndInteractions(e.target.checked)}
                    className="mt-0.5 accent-emerald-600"
                  />
                  <span>
                    <strong className="block text-slate-900 dark:text-white">
                      المعلومات السريرية والتداخلات
                    </strong>
                    <span className="text-[11px] text-slate-500">
                      آلية العمل، الاستخدامات، الموانع، التحذيرات، الآثار الجانبية، الحمل والتداخلات
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2 p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeStrengthAndPack}
                    onChange={(e) => setIncludeStrengthAndPack(e.target.checked)}
                    className="mt-0.5 accent-emerald-600"
                  />
                  <span>
                    <strong className="block text-slate-900 dark:text-white">
                      التركيز وحجم العبوة
                    </strong>
                    <span className="text-[11px] text-slate-500">
                      {selectedDrug.strength || 'غير مسجل'}
                      {selectedDrug.packSize ? ` · ${selectedDrug.packSize}` : ''}
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2 p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeCommercialInfo}
                    onChange={(e) => setIncludeCommercialInfo(e.target.checked)}
                    className="mt-0.5 accent-emerald-600"
                  />
                  <span>
                    <strong className="block text-slate-900 dark:text-white">
                      الشركة المصنعة والمنشأ والسعر
                    </strong>
                    <span className="text-[11px] text-slate-500">
                      {selectedDrug.manufacturer || 'غير مسجل'}
                      {selectedDrug.price ? ` · ${selectedDrug.price} ${selectedDrug.currency}` : ''}
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2 p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeBrandAndNotes}
                    onChange={(e) => setIncludeBrandAndNotes(e.target.checked)}
                    className="mt-0.5 accent-emerald-600"
                  />
                  <span>
                    <strong className="block text-slate-900 dark:text-white">
                      الاسم التجاري وملاحظات الصيدلي
                    </strong>
                    <span className="text-[11px] text-slate-500">
                      {selectedDrug.brandName || '—'}
                    </span>
                  </span>
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800"
          >
            إلغاء
          </button>

          <button
            type="button"
            disabled={!selectedDrug || !hasAnySection}
            onClick={handleConfirmImport}
            className="flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold disabled:opacity-40"
          >
            <Download className="w-4 h-4" />
            <span>جلب المعلومات</span>
          </button>
        </div>
      </div>
    </div>
  );
};

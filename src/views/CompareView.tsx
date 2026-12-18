import React, { useMemo, useState } from 'react';
import { AlertTriangle, BadgeCheck, GitCompareArrows, Plus, Search, X } from 'lucide-react';
import type { AlternativeLink, Category, DrugFull } from '../types/pharmacology';
import { getCategoryPath } from '../utils/categoriesTree';
import { getLinkedAlternativesForDrug } from '../utils/alternativesEngine';
import { BlobImage } from '../components/BlobImage';
import { FormattedText } from '../components/FormattedText';
import { stripRichTextFormatting } from '../utils/richText';

interface CompareViewProps {
  drugs: DrugFull[];
  categories: Category[];
  alternatives?: AlternativeLink[];
  compareIds: string[];
  onToggleCompare: (drugId: string) => void;
  onClearCompare: () => void;
  onOpenDrug: (drugId: string) => void;
}

const DRUG_ACCENT_STYLES = [
  {
    borderTop: 'border-t-sky-500',
    labelText: 'text-sky-700 dark:text-sky-400',
  },
  {
    borderTop: 'border-t-emerald-500',
    labelText: 'text-emerald-700 dark:text-emerald-400',
  },
  {
    borderTop: 'border-t-indigo-500',
    labelText: 'text-indigo-700 dark:text-indigo-400',
  },
  {
    borderTop: 'border-t-amber-500',
    labelText: 'text-amber-700 dark:text-amber-400',
  },
];

export const CompareView: React.FC<CompareViewProps> = ({
  drugs,
  categories,
  alternatives = [],
  compareIds,
  onToggleCompare,
  onClearCompare,
  onOpenDrug,
}) => {
  const [search, setSearch] = useState('');
  const [differencesOnly, setDifferencesOnly] = useState(false);

  const comparedDrugs = useMemo(() => {
    const map = new Map(drugs.map((d) => [d.id, d]));
    return compareIds
      .map((id) => map.get(id))
      .filter((d): d is DrugFull => Boolean(d));
  }, [drugs, compareIds]);

  const pickerResults = useMemo(() => {
    const q = search.trim().toLowerCase();
    return drugs
      .filter((d) => !compareIds.includes(d.id))
      .filter((d) => {
        if (!q) return true;
        return `${d.brandName} ${d.genericName} ${d.manufacturer} ${d.strength}`
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 8);
  }, [drugs, compareIds, search]);

  const rows: Array<{
    label: string;
    getCompareKey: (drug: DrugFull) => string;
    render: (drug: DrugFull) => React.ReactNode;
  }> = useMemo(
    () => [
      {
        label: 'الاسم العلمي (Generic)',
        getCompareKey: (d) => d.genericName.trim().toLowerCase(),
        render: (d) => (
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span
              dir="ltr"
              className={`max-w-full whitespace-normal break-words [overflow-wrap:anywhere] text-left ${
                d.isMarketAvailable
                  ? 'bg-yellow-200 dark:bg-yellow-400/35 text-slate-950 dark:text-yellow-100 px-1.5 sm:px-2 py-0.5 rounded font-semibold'
                  : ''
              }`}
            >
              {d.genericName || '—'}
            </span>
            {d.isMarketAvailable && (
              <span className="inline-flex items-center gap-0.5 text-[10px] sm:text-[11px] font-bold text-amber-800 dark:text-yellow-300 shrink-0">
                <BadgeCheck className="w-3.5 h-3.5" />
                <span>متوفر</span>
              </span>
            )}
          </div>
        ),
      },
      {
        label: 'الاسم التجاري (Brand)',
        getCompareKey: (d) => d.brandName.trim().toLowerCase(),
        render: (d) => (
          <span
            className={`font-semibold whitespace-normal break-words [overflow-wrap:anywhere] block ${
              d.isMarketAvailable && d.brandName
                ? 'inline-block max-w-full bg-yellow-200 dark:bg-yellow-400/35 text-slate-950 dark:text-yellow-100 px-1.5 sm:px-2 py-0.5 rounded'
                : ''
            }`}
          >
            {d.brandName || '—'}
          </span>
        ),
      },
      {
        label: 'التصنيف الدوائي',
        getCompareKey: (d) =>
          getCategoryPath(d.categoryId, categories)
            .map((c) => c.nameAr)
            .join('/'),
        render: (d) => (
          <span
            dir="auto"
            className="whitespace-normal break-words [overflow-wrap:anywhere] leading-snug block"
          >
            {getCategoryPath(d.categoryId, categories)
              .map((c) => c.nameAr)
              .join(' / ') || 'غير مصنف'}
          </span>
        ),
      },
      {
        label: 'المواد الفعالة',
        getCompareKey: (d) =>
          d.ingredients
            .map((i) => `${i.normalizedName}:${i.strength.trim().toLowerCase()}`)
            .sort()
            .join('|'),
        render: (d) => (
          <span
            dir="auto"
            className="whitespace-normal break-words [overflow-wrap:anywhere] leading-snug block"
          >
            {d.ingredients.length > 0
              ? d.ingredients.map((i) => `${i.name} ${i.strength}`.trim()).join(' + ')
              : '—'}
          </span>
        ),
      },
      {
        label: 'التركيز (Strength)',
        getCompareKey: (d) => d.strength.trim().toLowerCase(),
        render: (d) => (
          <span
            dir="ltr"
            className="font-mono whitespace-normal break-words [overflow-wrap:anywhere] inline-block max-w-full"
          >
            {d.strength || '—'}
          </span>
        ),
      },
      {
        label: 'الشكل الدوائي (Dosage Form)',
        getCompareKey: (d) => d.dosageForm.trim().toLowerCase(),
        render: (d) => (
          <span className="whitespace-normal break-words [overflow-wrap:anywhere] block">
            {d.dosageForm || '—'}
          </span>
        ),
      },
      {
        label: 'طريقة الاستخدام (Route)',
        getCompareKey: (d) => d.administration.trim().toLowerCase(),
        render: (d) => (
          <span className="whitespace-normal break-words [overflow-wrap:anywhere] block">
            {d.administration || '—'}
          </span>
        ),
      },
      {
        label: 'الجرعة (Dosage)',
        getCompareKey: (d) => stripRichTextFormatting(d.dosage).trim().toLowerCase(),
        render: (d) => (
          <div className="min-w-0 break-words [overflow-wrap:anywhere]">
            <FormattedText text={d.dosage} fallback="—" />
          </div>
        ),
      },
      {
        label: 'الاستخدامات (Indications)',
        getCompareKey: (d) => stripRichTextFormatting(d.indications).trim().toLowerCase(),
        render: (d) => (
          <div className="min-w-0 break-words [overflow-wrap:anywhere]">
            <FormattedText text={d.indications} fallback="—" />
          </div>
        ),
      },
      {
        label: 'موانع الاستخدام (Contraindications)',
        getCompareKey: (d) => stripRichTextFormatting(d.contraindications).trim().toLowerCase(),
        render: (d) => (
          <div className="text-rose-700 dark:text-rose-300 min-w-0 break-words [overflow-wrap:anywhere]">
            <FormattedText text={d.contraindications} fallback="—" />
          </div>
        ),
      },
      {
        label: 'الآثار الجانبية (Side Effects)',
        getCompareKey: (d) => stripRichTextFormatting(d.sideEffects).trim().toLowerCase(),
        render: (d) => (
          <div className="min-w-0 break-words [overflow-wrap:anywhere]">
            <FormattedText text={d.sideEffects} fallback="—" />
          </div>
        ),
      },
      {
        label: 'التداخلات الدوائية (Interactions)',
        getCompareKey: (d) =>
          d.interactions
            .map((i) => `${i.interactingSubstance.trim().toLowerCase()}:${i.severity}`)
            .sort()
            .join('|'),
        render: (d) =>
          d.interactions.length > 0 ? (
            <ul className="list-disc pr-3.5 sm:pr-4 space-y-1 min-w-0 break-words [overflow-wrap:anywhere]">
              {d.interactions.map((i) => (
                <li key={i.id} className="break-words [overflow-wrap:anywhere]">
                  <strong>{i.interactingSubstance}:</strong>{' '}
                  <FormattedText text={i.description} />
                </li>
              ))}
            </ul>
          ) : (
            '—'
          ),
      },
      {
        label: 'الشركة المصنعة والمنشأ',
        getCompareKey: (d) =>
          `${d.manufacturer.trim().toLowerCase()}|${d.countryOfOrigin.trim().toLowerCase()}`,
        render: (d) => (
          <span className="whitespace-normal break-words [overflow-wrap:anywhere] block">
            {[d.manufacturer, d.countryOfOrigin].filter(Boolean).join(' · ') || '—'}
          </span>
        ),
      },
      {
        label: 'السعر',
        getCompareKey: (d) => `${d.price.trim()}|${d.currency.trim()}`,
        render: (d) =>
          d.price ? (
            <span
              dir="ltr"
              className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 inline-block break-words [overflow-wrap:anywhere]"
            >
              {d.price} {d.currency}
            </span>
          ) : (
            '—'
          ),
      },
      {
        label: 'البدائل المرتبطة',
        getCompareKey: (d) =>
          getLinkedAlternativesForDrug(d.id, alternatives, drugs)
            .map((a) => a.drug.id)
            .sort()
            .join('|'),
        render: (d) => {
          const linked = getLinkedAlternativesForDrug(d.id, alternatives, drugs);
          if (linked.length === 0) return 'لا توجد بدائل مرتبطة';
          return (
            <div className="flex flex-wrap gap-1.5 min-w-0">
              {linked.map(({ drug: alt }) => (
                <button
                  key={alt.id}
                  type="button"
                  onClick={() => onOpenDrug(alt.id)}
                  className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:text-sky-600 text-[11px] font-medium max-w-full text-right break-words [overflow-wrap:anywhere]"
                >
                  {alt.brandName || alt.genericName}
                </button>
              ))}
            </div>
          );
        },
      },
      {
        label: 'صور المنتج',
        getCompareKey: (d) => String(d.images.length),
        render: (d) =>
          d.images.length === 0 ? (
            'لا توجد صور'
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {d.images.slice(0, 4).map((img) => (
                <div
                  key={img.id}
                  className="w-12 h-12 sm:w-14 sm:h-14 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shrink-0"
                >
                  <BlobImage blob={img.blob} alt={img.caption || d.brandName || d.genericName} />
                </div>
              ))}
            </div>
          ),
      },
    ],
    [categories, alternatives, drugs, onOpenDrug]
  );

  const enrichedRows = useMemo(() => {
    return rows.map((row) => {
      const keys = comparedDrugs.map((d) => row.getCompareKey(d));
      const hasDifference = comparedDrugs.length >= 2 && new Set(keys).size > 1;
      return { ...row, hasDifference };
    });
  }, [rows, comparedDrugs]);

  const displayedRows = differencesOnly
    ? enrichedRows.filter((r) => r.hasDifference)
    : enrichedRows;

  // Responsive layout flags: keep 2 drugs side-by-side on all phones;
  // for 3 drugs stack vertically on small phones (<640px) and arrange in 3 balanced columns on sm+ (>=640px).
  const isTwoDrugs = comparedDrugs.length === 2;
  const isThreeDrugs = comparedDrugs.length === 3;
  const useDesktopTable = comparedDrugs.length <= 4;

  const mobileSummaryGridClass = isTwoDrugs
    ? 'grid-cols-2'
    : isThreeDrugs
    ? 'grid-cols-1 sm:grid-cols-3'
    : 'grid-cols-1 sm:grid-cols-2';

  const mobileFieldGridClass = isTwoDrugs
    ? 'grid-cols-2 divide-x divide-slate-100 dark:divide-slate-800'
    : isThreeDrugs
    ? 'grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-slate-800'
    : 'grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-slate-800';

  const desktopLabelWidthClass = isThreeDrugs
    ? 'md:w-32 lg:w-44 xl:w-48'
    : 'md:w-36 lg:w-48';

  return (
    <div className="space-y-4 sm:space-y-6 w-full max-w-full min-w-0 overflow-x-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            مقارنة الأدوية ({comparedDrugs.length})
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
            قارن بين دواءين أو أكثر جنباً إلى جنب مع تمييز الفروقات في التركيز والشكل الدوائي والموانع والبدائل والصور
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
          {comparedDrugs.length >= 2 && (
            <button
              type="button"
              onClick={() => setDifferencesOnly((v) => !v)}
              className={`px-3 sm:px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                differencesOnly
                  ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
                  : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {differencesOnly ? 'عرض كل البنود' : 'إظهار الاختلافات فقط'}
            </button>
          )}
          {comparedDrugs.length > 0 && (
            <button
              type="button"
              onClick={onClearCompare}
              className="px-3 sm:px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              مسح قائمة المقارنة
            </button>
          )}
        </div>
      </div>

      {/* Bioequivalence & Interchangeability Safety Notice */}
      <div className="p-3 sm:p-4 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-[11px] sm:text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
        <p className="leading-relaxed min-w-0 break-words">
          <strong>تنبيه صيدلاني:</strong> التشابه العلاجي أو تطابق المادة الفعالة بين دواءين في جدول المقارنة لا يعني بالضرورة التكافؤ الحيوي (Bioequivalence) أو قابلية الاستبدال التلقائي دون التحقق من التركيز والشكل الصيدلاني وحالة المريض والضوابط المعتمدة.
        </p>
      </div>

      {/* Add Drugs to Compare Picker */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-5 space-y-3 min-w-0">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="اختر أدوية لإضافتها إلى المقارنة (ابحث بالاسم التجاري أو العلمي)..."
            className="w-full pr-10 pl-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm"
          />
        </div>

        {pickerResults.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {pickerResults.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => onToggleCompare(d.id)}
                className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:border-sky-500 text-xs font-medium text-slate-800 dark:text-slate-200 max-w-full text-right"
              >
                <Plus className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                  {d.brandName || d.genericName}
                </span>
                {d.strength && (
                  <span
                    dir="ltr"
                    className="text-slate-400 font-mono text-[11px] min-w-0 break-words [overflow-wrap:anywhere]"
                  >
                    {d.strength}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </section>

      {comparedDrugs.length < 2 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 sm:p-10 text-center space-y-2">
          <GitCompareArrows className="w-8 h-8 text-sky-600 dark:text-sky-400 mx-auto" />
          <div className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
            {comparedDrugs.length === 0
              ? 'اختر دواءين على الأقل لبدء المقارنة'
              : 'تم اختيار دواء واحد — أضف دواءً آخر لعرض جدول المقارنة'}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            يمكنك اختيار الأدوية من شريط البحث أعلاه أو الضغط على زر "مقارنة" في بطاقة أي دواء.
          </p>
        </div>
      ) : (
        <>
          {/* Mobile & Small Tablet Responsive Layout (zero horizontal scroll) */}
          <div className="md:hidden space-y-3 min-w-0">
            {/* Compared Drugs Summary Header Cards */}
            <div className={`grid ${mobileSummaryGridClass} gap-2 sm:gap-2.5 min-w-0`}>
              {comparedDrugs.map((drug, idx) => {
                const img = drug.images.find((i) => i.isPrimary) || drug.images[0] || null;
                const accent = DRUG_ACCENT_STYLES[idx % DRUG_ACCENT_STYLES.length];
                const primaryName = drug.brandName || drug.genericName;
                return (
                  <div
                    key={drug.id}
                    className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 border-t-2 ${accent.borderTop} rounded-xl p-2.5 sm:p-3 flex flex-col gap-2 min-w-0`}
                  >
                    <div
                      className={`flex items-start justify-between gap-2 min-w-0 ${
                        isTwoDrugs ? 'flex-col' : 'sm:flex-col'
                      }`}
                    >
                      <div
                        className={`flex items-start justify-between gap-2 min-w-0 ${
                          isTwoDrugs ? 'w-full' : 'w-full sm:w-full'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onOpenDrug(drug.id)}
                          className={`flex items-start gap-2 text-right group min-w-0 ${
                            isTwoDrugs ? '' : 'flex-1 sm:flex-none'
                          }`}
                        >
                          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shrink-0">
                            <BlobImage blob={img?.blob} alt={primaryName} />
                          </div>
                          {!isTwoDrugs && (
                            <div className="sm:hidden min-w-0 flex-1 space-y-0.5">
                              <div className="text-[13px] font-bold text-slate-900 dark:text-white group-hover:text-sky-600 leading-snug break-words [overflow-wrap:anywhere]">
                                {primaryName}
                              </div>
                              {drug.genericName && drug.genericName !== primaryName && (
                                <div
                                  dir="ltr"
                                  className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight text-right break-words [overflow-wrap:anywhere]"
                                >
                                  {drug.genericName}
                                </div>
                              )}
                            </div>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleCompare(drug.id)}
                          className="p-1.5 -m-0.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 shrink-0"
                          title="إزالة من المقارنة"
                          aria-label={`إزالة ${primaryName} من المقارنة`}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => onOpenDrug(drug.id)}
                        className={`text-right group min-w-0 w-full space-y-0.5 ${
                          isTwoDrugs ? 'block' : 'hidden sm:block'
                        }`}
                      >
                        <div className="text-xs sm:text-[13px] font-bold text-slate-900 dark:text-white group-hover:text-sky-600 leading-snug break-words [overflow-wrap:anywhere]">
                          {primaryName}
                        </div>
                        {drug.genericName && drug.genericName !== primaryName && (
                          <div
                            dir="ltr"
                            className="text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 leading-tight text-right break-words [overflow-wrap:anywhere]"
                          >
                            {drug.genericName}
                          </div>
                        )}
                      </button>
                    </div>

                    {(drug.strength || drug.price) && (
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 pt-1.5 border-t border-slate-100 dark:border-slate-800 text-[10px] sm:text-[11px] min-w-0">
                        <span
                          dir="ltr"
                          className="font-mono text-slate-600 dark:text-slate-300 break-words [overflow-wrap:anywhere]"
                        >
                          {drug.strength || ''}
                        </span>
                        {drug.price ? (
                          <span
                            dir="ltr"
                            className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 break-words [overflow-wrap:anywhere]"
                          >
                            {drug.price} {drug.currency}
                          </span>
                        ) : null}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Field-by-Field Responsive Comparison Cards */}
            {displayedRows.map((row) => (
              <section
                key={row.label}
                className={`rounded-2xl border overflow-hidden min-w-0 ${
                  row.hasDifference
                    ? 'border-amber-300/80 dark:border-amber-800/70 bg-amber-50/30 dark:bg-amber-950/15'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                }`}
              >
                <div
                  className={`px-3 py-2 border-b flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 ${
                    row.hasDifference
                      ? 'bg-amber-50/90 dark:bg-amber-950/40 border-amber-200/80 dark:border-amber-800/60'
                      : 'bg-slate-50/80 dark:bg-slate-950/50 border-slate-100 dark:border-slate-800'
                  }`}
                >
                  <h2 className="text-[11px] sm:text-xs font-bold text-slate-800 dark:text-slate-200 leading-snug break-words">
                    {row.label}
                  </h2>
                  {row.hasDifference && (
                    <span className="text-[10px] font-bold text-amber-800 dark:text-amber-300 shrink-0">
                      يوجد اختلاف
                    </span>
                  )}
                </div>

                <div className={`grid ${mobileFieldGridClass} min-w-0`}>
                  {comparedDrugs.map((drug, idx) => {
                    const accent = DRUG_ACCENT_STYLES[idx % DRUG_ACCENT_STYLES.length];
                    const primaryName = drug.brandName || drug.genericName;
                    return (
                      <div
                        key={drug.id}
                        className="p-2.5 sm:p-3 text-[11px] sm:text-xs text-slate-700 dark:text-slate-200 leading-relaxed min-w-0 space-y-1"
                      >
                        <div
                          className={`text-[10px] font-bold ${accent.labelText} leading-snug break-words [overflow-wrap:anywhere]`}
                        >
                          {primaryName}
                        </div>
                        <div className="min-w-0 whitespace-pre-line break-words [overflow-wrap:anywhere]">
                          {row.render(drug)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>

          {/* Tablet & Desktop Table Layout (table-fixed prevents horizontal overflow for 2-4 drugs) */}
          <div className="hidden md:block bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden min-w-0">
            <div className={useDesktopTable ? 'w-full' : 'w-full overflow-x-auto'}>
              <table
                className={`w-full text-right border-collapse ${
                  useDesktopTable ? 'table-fixed' : 'min-w-[820px] table-fixed'
                }`}
              >
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
                    <th
                      className={`p-3 lg:p-4 text-xs font-bold text-slate-500 dark:text-slate-400 align-top ${desktopLabelWidthClass}`}
                    >
                      البند الدوائي
                    </th>
                    {comparedDrugs.map((drug, idx) => {
                      const img = drug.images.find((i) => i.isPrimary) || drug.images[0] || null;
                      const accent = DRUG_ACCENT_STYLES[idx % DRUG_ACCENT_STYLES.length];
                      const primaryName = drug.brandName || drug.genericName;
                      return (
                        <th
                          key={drug.id}
                          className={`p-3 lg:p-4 align-top border-t-2 ${accent.borderTop}`}
                        >
                          <div className="flex items-start justify-between gap-2 min-w-0">
                            <button
                              type="button"
                              onClick={() => onOpenDrug(drug.id)}
                              className="text-right group space-y-2 flex-1 min-w-0"
                            >
                              <div className="w-14 h-12 lg:w-16 lg:h-12 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">
                                <BlobImage blob={img?.blob} alt={primaryName} />
                              </div>
                              <div className="text-xs lg:text-sm font-bold text-slate-900 dark:text-white group-hover:text-sky-600 leading-snug break-words [overflow-wrap:anywhere]">
                                {primaryName}
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => onToggleCompare(drug.id)}
                              className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 shrink-0"
                              title="إزالة من المقارنة"
                              aria-label={`إزالة ${primaryName} من المقارنة`}
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {displayedRows.map((row) => (
                    <tr
                      key={row.label}
                      className={
                        row.hasDifference
                          ? 'bg-amber-50/35 dark:bg-amber-950/15 hover:bg-amber-50/60 dark:hover:bg-amber-950/25'
                          : 'hover:bg-slate-50/50 dark:hover:bg-slate-800/30'
                      }
                    >
                      <td className="p-3 lg:p-4 font-semibold text-slate-700 dark:text-slate-300 align-top bg-slate-50/40 dark:bg-slate-950/30 break-words">
                        <div>{row.label}</div>
                        {row.hasDifference && (
                          <span className="inline-block mt-1 text-[10px] font-bold text-amber-700 dark:text-amber-400">
                            يوجد اختلاف
                          </span>
                        )}
                      </td>
                      {comparedDrugs.map((drug) => (
                        <td
                          key={drug.id}
                          className="p-3 lg:p-4 text-slate-700 dark:text-slate-200 align-top leading-relaxed whitespace-pre-line break-words [overflow-wrap:anywhere] min-w-0"
                        >
                          {row.render(drug)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

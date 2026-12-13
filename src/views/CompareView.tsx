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
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              dir="ltr"
              className={
                d.isMarketAvailable
                  ? 'bg-yellow-200 dark:bg-yellow-400/35 text-slate-950 dark:text-yellow-100 px-2 py-0.5 rounded font-semibold'
                  : undefined
              }
            >
              {d.genericName || '—'}
            </span>
            {d.isMarketAvailable && (
              <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-amber-800 dark:text-yellow-300">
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
            className={`font-semibold ${
              d.isMarketAvailable && d.brandName
                ? 'inline-block bg-yellow-200 dark:bg-yellow-400/35 text-slate-950 dark:text-yellow-100 px-2 py-0.5 rounded'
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
        render: (d) =>
          d.ingredients.length > 0
            ? d.ingredients.map((i) => `${i.name} ${i.strength}`.trim()).join(' + ')
            : '—',
      },
      {
        label: 'التركيز (Strength)',
        getCompareKey: (d) => d.strength.trim().toLowerCase(),
        render: (d) => <span className="font-mono">{d.strength || '—'}</span>,
      },
      {
        label: 'الشكل الدوائي (Dosage Form)',
        getCompareKey: (d) => d.dosageForm.trim().toLowerCase(),
        render: (d) => d.dosageForm || '—',
      },
      {
        label: 'طريقة الاستخدام (Route)',
        getCompareKey: (d) => d.administration.trim().toLowerCase(),
        render: (d) => d.administration || '—',
      },
      {
        label: 'الجرعة (Dosage)',
        getCompareKey: (d) => stripRichTextFormatting(d.dosage).trim().toLowerCase(),
        render: (d) => <FormattedText text={d.dosage} fallback="—" />,
      },
      {
        label: 'الاستخدامات (Indications)',
        getCompareKey: (d) => stripRichTextFormatting(d.indications).trim().toLowerCase(),
        render: (d) => <FormattedText text={d.indications} fallback="—" />,
      },
      {
        label: 'موانع الاستخدام (Contraindications)',
        getCompareKey: (d) => stripRichTextFormatting(d.contraindications).trim().toLowerCase(),
        render: (d) => (
          <span className="text-rose-700 dark:text-rose-300">
            <FormattedText text={d.contraindications} fallback="—" />
          </span>
        ),
      },
      {
        label: 'الآثار الجانبية (Side Effects)',
        getCompareKey: (d) => stripRichTextFormatting(d.sideEffects).trim().toLowerCase(),
        render: (d) => <FormattedText text={d.sideEffects} fallback="—" />,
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
            <ul className="list-disc pr-4 space-y-1">
              {d.interactions.map((i) => (
                <li key={i.id}>
                  <strong>{i.interactingSubstance}:</strong> <FormattedText text={i.description} />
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
        render: (d) => [d.manufacturer, d.countryOfOrigin].filter(Boolean).join(' · ') || '—',
      },
      {
        label: 'السعر',
        getCompareKey: (d) => `${d.price.trim()}|${d.currency.trim()}`,
        render: (d) =>
          d.price ? (
            <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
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
            <div className="flex flex-wrap gap-1.5">
              {linked.map(({ drug: alt }) => (
                <button
                  key={alt.id}
                  type="button"
                  onClick={() => onOpenDrug(alt.id)}
                  className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:text-sky-600 text-[11px] font-medium"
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
                  className="w-14 h-14 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800"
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            مقارنة الأدوية ({comparedDrugs.length})
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            قارن بين دواءين أو أكثر جنباً إلى جنب مع تمييز الفروقات في التركيز والشكل الدوائي والموانع والبدائل والصور
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {comparedDrugs.length >= 2 && (
            <button
              type="button"
              onClick={() => setDifferencesOnly((v) => !v)}
              className={`px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors ${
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
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              مسح قائمة المقارنة
            </button>
          )}
        </div>
      </div>

      {/* Bioequivalence & Interchangeability Safety Notice */}
      <div className="p-4 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
        <p className="leading-relaxed">
          <strong>تنبيه صيدلاني:</strong> التشابه العلاجي أو تطابق المادة الفعالة بين دواءين في جدول المقارنة لا يعني بالضرورة التكافؤ الحيوي (Bioequivalence) أو قابلية الاستبدال التلقائي دون التحقق من التركيز والشكل الصيدلاني وحالة المريض والضوابط المعتمدة.
        </p>
      </div>

      {/* Add Drugs to Compare Picker */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="اختر أدوية لإضافتها إلى المقارنة (ابحث بالاسم التجاري أو العلمي)..."
            className="w-full pr-10 pl-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
          />
        </div>

        {pickerResults.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {pickerResults.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => onToggleCompare(d.id)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:border-sky-500 text-xs font-medium text-slate-800 dark:text-slate-200"
              >
                <Plus className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                <span>{d.brandName || d.genericName}</span>
                {d.strength && <span className="text-slate-400 font-mono">{d.strength}</span>}
              </button>
            ))}
          </div>
        )}
      </section>

      {comparedDrugs.length < 2 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2">
          <GitCompareArrows className="w-8 h-8 text-sky-600 dark:text-sky-400 mx-auto" />
          <div className="text-base font-semibold text-slate-900 dark:text-white">
            {comparedDrugs.length === 0
              ? 'اختر دواءين على الأقل لبدء المقارنة'
              : 'تم اختيار دواء واحد — أضف دواءً آخر لعرض جدول المقارنة'}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            يمكنك اختيار الأدوية من شريط البحث أعلاه أو الضغط على زر "مقارنة" في بطاقة أي دواء.
          </p>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-x-auto">
          <table className="w-full text-right border-collapse min-w-[700px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
                <th className="p-4 text-xs font-bold text-slate-500 dark:text-slate-400 w-48 align-top">
                  البند الدوائي
                </th>
                {comparedDrugs.map((drug) => {
                  const img = drug.images.find((i) => i.isPrimary) || drug.images[0] || null;
                  return (
                    <th key={drug.id} className="p-4 align-top min-w-[210px]">
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenDrug(drug.id)}
                          className="text-right group space-y-2 flex-1 min-w-0"
                        >
                          <div className="w-16 h-12 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">
                            <BlobImage blob={img?.blob} alt={drug.brandName || drug.genericName} />
                          </div>
                          <div className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-sky-600 truncate">
                            {drug.brandName || drug.genericName}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleCompare(drug.id)}
                          className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                          title="إزالة من المقارنة"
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
                  <td className="p-4 font-semibold text-slate-700 dark:text-slate-300 align-top bg-slate-50/40 dark:bg-slate-950/30">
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
                      className="p-4 text-slate-700 dark:text-slate-200 align-top leading-relaxed whitespace-pre-line"
                    >
                      {row.render(drug)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

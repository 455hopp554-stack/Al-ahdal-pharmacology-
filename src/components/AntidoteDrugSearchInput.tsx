import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Link2, Search, Unlink, X } from 'lucide-react';
import type { Category, DrugFull } from '../types/pharmacology';
import type { HighlightSegment } from '../utils/cloneCategorySearch';
import { searchDrugsForAntidote } from '../utils/antidoteMatcher';

interface AntidoteDrugSearchInputProps {
  value: string;
  selectedDrug: DrugFull | null;
  drugs: DrugFull[];
  categories: Category[];
  placeholder?: string;
  autoFocus?: boolean;
  compact?: boolean;
  onTextChange: (nextName: string) => void;
  onSelectDrug: (drug: DrugFull) => void;
  onClearLinkedDrug: () => void;
}

const HighlightedText: React.FC<{ segments: HighlightSegment[] }> = ({ segments }) => (
  <>
    {segments.map((seg, idx) =>
      seg.highlighted ? (
        <mark
          key={idx}
          className="bg-amber-300/90 dark:bg-amber-400/40 text-slate-950 dark:text-amber-50 rounded-[3px] px-0.5 font-semibold"
        >
          {seg.text}
        </mark>
      ) : (
        <React.Fragment key={idx}>{seg.text}</React.Fragment>
      )
    )}
  </>
);

export const AntidoteDrugSearchInput: React.FC<AntidoteDrugSearchInputProps> = ({
  value,
  selectedDrug,
  drugs,
  categories,
  placeholder = 'اكتب أول حروف اسم الدواء العلمي أو التجاري...',
  autoFocus = false,
  compact = false,
  onTextChange,
  onSelectDrug,
  onClearLinkedDrug,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const matches = useMemo(() => {
    if (!value.trim() || selectedDrug) return [];
    return searchDrugsForAntidote(drugs, categories, value, 14);
  }, [drugs, categories, value, selectedDrug]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute right-3 pointer-events-none" />
        <input
          type="text"
          value={value}
          autoFocus={autoFocus}
          onFocus={() => {
            if (!selectedDrug && value.trim()) setIsOpen(true);
          }}
          onChange={(e) => {
            const next = e.target.value;
            if (selectedDrug) {
              onClearLinkedDrug();
            }
            onTextChange(next);
            setIsOpen(Boolean(next.trim()));
          }}
          placeholder={placeholder}
          className={`w-full pr-9 pl-8 rounded-xl border bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 transition ${
            selectedDrug
              ? 'border-emerald-400 dark:border-emerald-600 focus:ring-emerald-500/30'
              : 'border-slate-300 dark:border-slate-700 focus:ring-sky-500/30 focus:border-sky-500'
          } ${compact ? 'py-2 text-sm' : 'py-2.5 text-sm sm:text-base'}`}
        />
        {(value || selectedDrug) && (
          <button
            type="button"
            onClick={() => {
              if (selectedDrug) onClearLinkedDrug();
              onTextChange('');
              setIsOpen(false);
            }}
            className="absolute left-2 p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            title="مسح"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Link status line */}
      {selectedDrug ? (
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-700 dark:text-emerald-300">
          <span className="inline-flex items-center gap-1 font-medium">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            مرتبط بملف الدواء الأصلي: {selectedDrug.brandName || selectedDrug.genericName}
            {selectedDrug.brandName &&
            selectedDrug.genericName &&
            selectedDrug.brandName.toLowerCase() !== selectedDrug.genericName.toLowerCase()
              ? ` (${selectedDrug.genericName})`
              : ''}
          </span>
          <button
            type="button"
            onClick={onClearLinkedDrug}
            className="inline-flex items-center gap-1 text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 transition"
          >
            <Unlink className="w-3 h-3" />
            فك الربط
          </button>
        </div>
      ) : value.trim() ? (
        <div className="mt-1.5 flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300">
          <Link2 className="w-3.5 h-3.5 shrink-0" />
          {matches.length > 0
            ? 'اختر الدواء من القائمة لربطه بملفه الأصلي، أو احفظه بالاسم المكتوب (الربط معلق).'
            : 'غير موجود في ملفات الأدوية حالياً — سيُحفظ بحالة «الربط معلق» ويُربط تلقائياً عند إضافته.'}
        </div>
      ) : null}

      {/* Live dropdown across ALL category branches */}
      {isOpen && !selectedDrug && value.trim().length > 0 && (
        <div className="absolute z-40 mt-1.5 w-full max-h-64 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl divide-y divide-slate-100 dark:divide-slate-800">
          {matches.length === 0 ? (
            <div className="px-3.5 py-3 text-xs text-slate-500 dark:text-slate-400 text-center">
              لا توجد نتائج مطابقة في ملفات الأدوية الحالية — يمكنك الحفظ مباشرة وسيبقى «الربط معلق».
            </div>
          ) : (
            matches.map((m) => (
              <button
                key={m.drug.id}
                type="button"
                onClick={() => {
                  onSelectDrug(m.drug);
                  setIsOpen(false);
                }}
                className="w-full text-right px-3.5 py-2.5 hover:bg-sky-50 dark:hover:bg-sky-900/30 transition flex flex-col gap-0.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                    <HighlightedText segments={m.brandSegments} />
                  </span>
                  {m.drug.strength && (
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 dir-ltr">
                      {m.drug.strength}
                    </span>
                  )}
                </div>
                {m.genericSegments.length > 0 &&
                  m.drug.brandName &&
                  m.drug.brandName.toLowerCase() !== m.drug.genericName.toLowerCase() && (
                    <span className="text-xs text-slate-600 dark:text-slate-300 leading-snug">
                      <HighlightedText segments={m.genericSegments} />
                    </span>
                  )}
                <span className="text-[11px] text-slate-400 dark:text-slate-500 line-clamp-1">
                  {m.categoryPath}
                  {m.matchedIngredient ? ` • مادة فعالة: ${m.matchedIngredient}` : ''}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
};

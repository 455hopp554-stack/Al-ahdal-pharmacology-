import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Loader2, RefreshCw } from 'lucide-react';
import {
  getCountryMarketByCode,
  getPriceSourcesForCountry,
  normalizeCountryCode,
} from '../../shared/countryMarkets';
import type { PriceSearchSourceId } from '../types/smartEntry';
import {
  getActiveCountryMarketSettings,
  subscribeCountryMarketSettings,
} from '../utils/countryMarketSettings';

interface PriceSourceDropdownButtonProps {
  loading: boolean;
  selectedSource: PriceSearchSourceId;
  onSelectSource: (source: PriceSearchSourceId) => void;
  countryCode?: string;
  compact?: boolean;
}

export const PriceSourceDropdownButton: React.FC<PriceSourceDropdownButtonProps> = ({
  loading,
  selectedSource,
  onSelectSource,
  countryCode,
  compact = false,
}) => {
  const [open, setOpen] = useState(false);
  const [, setTick] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => subscribeCountryMarketSettings(() => setTick((v) => v + 1)), []);

  const effectiveCountryCode = normalizeCountryCode(
    countryCode || getActiveCountryMarketSettings().countryCode
  );
  const activeCountry = useMemo(
    () => getCountryMarketByCode(effectiveCountryCode),
    [effectiveCountryCode]
  );
  const sourceOptions = useMemo(
    () => getPriceSourcesForCountry(effectiveCountryCode),
    [effectiveCountryCode]
  );

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        disabled={loading}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-[11px] font-semibold disabled:opacity-50 ${
          compact ? 'px-2 py-0.5' : 'px-2.5 py-1'
        }`}
      >
        {loading ? (
          <Loader2 className="w-3 h-3 animate-spin shrink-0" />
        ) : (
          <RefreshCw className="w-3 h-3 shrink-0" />
        )}
        <span>{loading ? 'جاري البحث...' : `تحديث الأسعار (${activeCountry.flag} ${activeCountry.currency})`}</span>
        <ChevronDown className="w-3 h-3 opacity-80 shrink-0" />
      </button>

      {open && !loading && (
        <div
          role="menu"
          className="absolute left-0 sm:right-0 sm:left-auto z-40 mt-1.5 w-80 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1 text-right"
        >
          <div className="px-3 py-1.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            <span>
              مصادر {activeCountry.flag} {activeCountry.nameAr} ({activeCountry.currency})
            </span>
            <span className="text-[9px] text-slate-400">للمعاينة قبل الحفظ</span>
          </div>
          {sourceOptions.map((opt, idx) => {
            const isSelected = selectedSource === opt.id;
            const isAll = opt.id === 'all';
            return (
              <button
                key={opt.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onSelectSource(opt.id);
                }}
                className={`w-full flex items-start justify-between gap-2 px-3 py-2 text-right transition-colors ${
                  isAll
                    ? 'border-t border-slate-100 dark:border-slate-800 bg-emerald-50/40 dark:bg-emerald-950/20 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/80'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <span className="text-[10px] font-mono text-slate-400">{idx + 1}.</span>
                    <span className="truncate">{opt.label}</span>
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 pr-4">
                    {opt.description}
                  </div>
                </div>
                {isSelected && (
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

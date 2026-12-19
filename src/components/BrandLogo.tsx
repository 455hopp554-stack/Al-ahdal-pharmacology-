import React from 'react';

interface BrandLogoProps {
  compact?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ compact = false }) => {
  return (
    <div className="flex items-center gap-3 shrink-0 select-none">
      <div className="w-9 h-9 rounded-xl bg-white border border-slate-200/80 dark:border-slate-700 flex items-center justify-center shadow-xs overflow-hidden p-0.5 shrink-0">
        <img
          src="/assets/aistudio/file_000000008d04821181589a8495bb12be_832e5b20.png"
          alt="Pharmacology Logo"
          className="w-full h-full object-contain"
        />
      </div>
      {!compact && (
        <div className="min-w-0">
          <div className="text-base font-bold tracking-tight text-slate-900 dark:text-white leading-tight whitespace-nowrap" dir="ltr">
            Pharmacology
          </div>
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 leading-tight whitespace-nowrap">
            الموسوعة الدوائية للصيدلي
          </div>
        </div>
      )}
    </div>
  );
};

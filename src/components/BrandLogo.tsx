import React from 'react';

interface BrandLogoProps {
  compact?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ compact = false }) => {
  return (
    <div className="flex items-center gap-3 shrink-0 select-none">
      <div className="w-9 h-9 rounded-xl bg-white border border-slate-200/80 dark:border-slate-700 flex items-center justify-center shadow-xs overflow-hidden p-0.5 shrink-0">
        <img
          src="/assets/aistudio/bb7ffd80-87a5-4868-baee-d3d115e7e4c8_f20e21b0.png"
          alt="A&H Pharmacology Logo"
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

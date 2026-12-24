import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  GitMerge,
  Loader2,
  X,
} from 'lucide-react';
import type { Category, DrugFull } from '../types/pharmacology';
import type { DuplicateDrugGroup } from '../utils/drugDeduplication';
import { buildCategoryPathLabel, getAllDrugCategoryIds } from '../utils/multiCategoryDrug';
import { stripRichTextFormatting } from '../utils/richText';

interface DuplicateDrugsReviewModalProps {
  open: boolean;
  groups: DuplicateDrugGroup[];
  categories: Category[];
  busy?: boolean;
  onClose: () => void;
  onApproveMerge: (
    selectedGroups: Array<{ primaryId: string; duplicateIds: string[]; displayName: string }>
  ) => Promise<void> | void;
}

interface CompareRow {
  label: string;
  getValue: (d: DrugFull) => string;
}

function summarizeCategories(drug: DrugFull, categories: Category[]): string {
  const ids = getAllDrugCategoryIds(drug);
  if (ids.length === 0) return 'غير مصنف';
  return ids.map((cid) => buildCategoryPathLabel(cid, categories)).join(' • ');
}

function summarizeBarcodes(drug: DrugFull): string {
  const codes = new Set<string>();
  if (drug.barcode?.trim()) codes.add(drug.barcode.trim());
  if (Array.isArray(drug.barcodes)) {
    for (const bc of drug.barcodes) {
      if (bc.code?.trim()) codes.add(bc.code.trim());
    }
  }
  return codes.size > 0 ? Array.from(codes).join(' · ') : '—';
}

function summarizeField(val?: string | null): string {
  const cleaned = stripRichTextFormatting(val || '').trim();
  if (!cleaned) return '—';
  return cleaned.length > 90 ? `${cleaned.slice(0, 90)}…` : cleaned;
}

/**
 * Manual side-by-side comparison modal for suspected legacy duplicate drugs.
 * NEVER auto-merges: every group starts unselected until the user reviews differences,
 * chooses the primary record, checks the group(s), and clicks explicit approval.
 */
export const DuplicateDrugsReviewModal: React.FC<DuplicateDrugsReviewModalProps> = ({
  open,
  groups,
  categories,
  busy = false,
  onClose,
  onApproveMerge,
}) => {
  const [selectedGroupKeys, setSelectedGroupKeys] = useState<Set<string>>(new Set());
  const [primaryByGroup, setPrimaryByGroup] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    // Start unselected for safety: user must explicitly approve each group before merging.
    setSelectedGroupKeys(new Set());
    const initialPrimaries: Record<string, string> = {};
    for (const g of groups) {
      initialPrimaries[g.key] = g.primary.id;
    }
    setPrimaryByGroup(initialPrimaries);
  }, [open, groups]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  const compareRows: CompareRow[] = useMemo(
    () => [
      { label: 'الاسم التجاري', getValue: (d) => (d.brandName || '').trim() || '—' },
      { label: 'الاسم العلمي', getValue: (d) => (d.genericName || '').trim() || '—' },
      { label: 'التركيز', getValue: (d) => (d.strength || '').trim() || '—' },
      { label: 'الشكل الدوائي', getValue: (d) => (d.dosageForm || '').trim() || '—' },
      { label: 'الشركة المصنّعة', getValue: (d) => (d.manufacturer || '').trim() || '—' },
      { label: 'الباركود', getValue: (d) => summarizeBarcodes(d) },
      { label: 'التصنيفات', getValue: (d) => summarizeCategories(d, categories) },
      { label: 'الصور المحفوظة', getValue: (d) => `${Array.isArray(d.images) ? d.images.length : 0}` },
      { label: 'التداخلات', getValue: (d) => `${Array.isArray(d.interactions) ? d.interactions.length : 0}` },
      { label: 'ملاحظات الصيدلي', getValue: (d) => summarizeField(d.pharmacistNotes) },
    ],
    [categories]
  );

  if (!open) return null;

  const toggleGroup = (key: string) => {
    if (busy) return;
    setSelectedGroupKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleConfirm = async () => {
    if (busy || selectedGroupKeys.size === 0) return;
    const payload = groups
      .filter((g) => selectedGroupKeys.has(g.key))
      .map((g) => {
        const members = [g.primary, ...g.duplicates];
        const chosenPrimaryId = primaryByGroup[g.key] || g.primary.id;
        const primaryRecord = members.find((m) => m.id === chosenPrimaryId) || g.primary;
        return {
          primaryId: primaryRecord.id,
          duplicateIds: members.filter((m) => m.id !== primaryRecord.id).map((m) => m.id),
          displayName: primaryRecord.brandName || primaryRecord.genericName || 'دواء',
        };
      });
    if (payload.length === 0) return;
    await onApproveMerge(payload);
  };

  const modal = (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dup-review-modal-title"
      dir="rtl"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-4xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]">
        {/* Header */}
        <div className="px-4 py-3.5 sm:px-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <GitMerge className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="dup-review-modal-title"
                className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-snug"
              >
                مراجعة الأدوية المشتبه بتكرارها ({groups.length})
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                لا يتم الدمج تلقائياً. قارن الحقول المختلفة واختر السجل الأساسي ثم وافق على المجموعات التي ترغب بتوحيدها فقط.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto overscroll-contain flex-1 min-h-0">
          <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/80 dark:bg-sky-950/35 p-3 text-xs text-sky-950 dark:text-sky-100 leading-relaxed flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
            <p>
              عند الموافقة على دمج أي مجموعة، يتم توحيد <strong>جميع التصنيفات المرتبطة</strong> داخل سجل واحد، مع الاحتفاظ بجميع <strong>الصور والباركودات والملاحظات والتداخلات والمراجع والبدائل</strong> دون فقدان أي بيانات.
            </p>
          </div>

          {groups.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              لا توجد حالياً أدوية مشتبه بتكرارها.
            </div>
          ) : (
            <div className="space-y-4">
              {groups.map((group) => {
                const members = [group.primary, ...group.duplicates];
                const isChecked = selectedGroupKeys.has(group.key);
                const chosenPrimaryId = primaryByGroup[group.key] || group.primary.id;

                return (
                  <section
                    key={group.key}
                    className={`rounded-2xl border overflow-hidden transition-colors ${
                      isChecked
                        ? 'border-sky-400 dark:border-sky-600 ring-1 ring-sky-400/40'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => toggleGroup(group.key)}
                        className="inline-flex items-center gap-2 text-right min-w-0 cursor-pointer"
                      >
                        <span
                          className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                            isChecked
                              ? 'bg-sky-600 border-sky-600 text-white'
                              : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600'
                          }`}
                        >
                          {isChecked && <Check className="w-3 h-3" />}
                        </span>
                        <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                          {group.primary.brandName || group.primary.genericName}
                        </span>
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 tabular-nums shrink-0">
                          {members.length} سجلات
                        </span>
                      </button>

                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {isChecked ? 'محدد للدمج بعد الموافقة' : 'لن يُدمج إلا إذا حددته'}
                      </span>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                            <th className="py-2 px-3 text-right font-semibold text-slate-500 dark:text-slate-400 w-32 sm:w-36 sticky right-0 bg-white dark:bg-slate-900">
                              الحقل
                            </th>
                            {members.map((m, idx) => {
                              const isPrimary = m.id === chosenPrimaryId;
                              return (
                                <th
                                  key={m.id}
                                  className="py-2 px-3 text-right font-semibold min-w-[180px]"
                                >
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      setPrimaryByGroup((prev) => ({
                                        ...prev,
                                        [group.key]: m.id,
                                      }))
                                    }
                                    className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                                      isPrimary
                                        ? 'border-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200'
                                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-sky-300'
                                    }`}
                                  >
                                    {isPrimary && <Check className="w-3 h-3" />}
                                    <span>
                                      {isPrimary
                                        ? `سجل أساسي #${idx + 1}`
                                        : `اعتماد #${idx + 1} كأساسي`}
                                    </span>
                                  </button>
                                </th>
                              );
                            })}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                          {compareRows.map((row) => {
                            const vals = members.map((m) => row.getValue(m));
                            const isDiff = new Set(vals.map((v) => v.toLowerCase())).size > 1;
                            return (
                              <tr
                                key={row.label}
                                className={
                                  isDiff
                                    ? 'bg-amber-50/70 dark:bg-amber-950/25'
                                    : 'bg-white dark:bg-slate-900'
                                }
                              >
                                <td className="py-2 px-3 font-semibold text-slate-600 dark:text-slate-300 sticky right-0 bg-inherit whitespace-nowrap">
                                  <span>{row.label}</span>
                                  {isDiff && (
                                    <span className="mr-1.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                      (مختلف)
                                    </span>
                                  )}
                                </td>
                                {vals.map((val, idx) => (
                                  <td
                                    key={`${members[idx].id}-${row.label}`}
                                    dir="auto"
                                    className="py-2 px-3 text-slate-800 dark:text-slate-200 align-top break-words"
                                  >
                                    {val}
                                  </td>
                                ))}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 sm:px-5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0 bg-slate-50/60 dark:bg-slate-900/80">
          <div className="text-xs text-slate-600 dark:text-slate-300">
            تم تحديد <strong>{selectedGroupKeys.size}</strong> من {groups.length} مجموعة للدمج
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={busy || selectedGroupKeys.size === 0}
              onClick={() => void handleConfirm()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold transition-colors"
            >
              {busy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <GitMerge className="w-3.5 h-3.5" />
              )}
              <span>
                {busy
                  ? 'جاري الدمج...'
                  : selectedGroupKeys.size > 0
                    ? `موافقة ودمج المحدد (${selectedGroupKeys.size})`
                    : 'موافقة ودمج المحدد'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
};

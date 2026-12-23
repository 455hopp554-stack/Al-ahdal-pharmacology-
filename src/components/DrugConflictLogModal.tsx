import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ExternalLink,
  History,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type { DrugIntakeAuditStatus, DrugIntakeConflictRecord } from '../types/pharmacology';
import {
  clearResolvedDrugIntakeConflicts,
  getDrugIntakeConflicts,
  updateDrugIntakeConflictStatus,
} from '../db/database';
import { useConfirmDelete } from './DoubleConfirmDeleteProvider';

interface DrugConflictLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenExistingDrug?: (drugId: string) => void;
}

const SOURCE_LABELS_AR: Record<string, string> = {
  manual_form: 'إدخال يدوي',
  smart_ai_image: 'صور AI',
  smart_ai_barcode: 'باركود ذكي',
  smart_ai_document: 'ملف / PDF',
  smart_ai_paste: 'لصق نص',
  smart_ai_generic: 'بحث الاسم العلمي',
  batch_import: 'استيراد دفعة',
  backup_restore: 'دمج نسخة احتياطية',
  barcode_link: 'ربط باركود',
  completion_ai: 'استكمال البيانات',
};

const AUDIT_STATUS_LABELS: Record<DrugIntakeAuditStatus, string> = {
  blocked: 'تم المنع (مكرر)',
  needs_review: 'بانتظار المراجعة',
  confirmed_distinct: 'مؤكد كصنف مستقل',
  opened_existing: 'فُتح الدواء الأصلي',
  cancelled: 'تم الإلغاء',
  resolved: 'تمت المعالجة',
};

export const DrugConflictLogModal: React.FC<DrugConflictLogModalProps> = ({
  isOpen,
  onClose,
  onOpenExistingDrug,
}) => {
  const { requestDelete } = useConfirmDelete();
  const [items, setItems] = useState<DrugIntakeConflictRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<'all' | 'blocked' | 'needs_review' | 'resolved'>('all');

  const loadItems = async () => {
    setLoading(true);
    try {
      const localItems = await getDrugIntakeConflicts();
      setItems(localItems);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      void loadItems();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const filtered = items.filter((item) => {
    if (filter === 'all') return true;
    if (filter === 'blocked') return item.auditStatus === 'blocked';
    if (filter === 'needs_review') return item.auditStatus === 'needs_review';
    return (
      item.auditStatus === 'resolved' ||
      item.auditStatus === 'confirmed_distinct' ||
      item.auditStatus === 'opened_existing' ||
      item.auditStatus === 'cancelled'
    );
  });

  const handleResolve = async (id: string, nextStatus: DrugIntakeAuditStatus) => {
    await updateDrugIntakeConflictStatus(
      id,
      nextStatus,
      nextStatus === 'resolved' ? 'تمت المراجعة وحل التعارض يدوياً' : undefined
    );
    await loadItems();
  };

  const handleClearResolved = async () => {
    const resolvedCount = items.filter(
      (i) =>
        i.auditStatus === 'resolved' ||
        i.auditStatus === 'confirmed_distinct' ||
        i.auditStatus === 'opened_existing' ||
        i.auditStatus === 'cancelled'
    ).length;
    await requestDelete({
      itemName: `سجلات التعارض المحلولة (${resolvedCount})`,
      itemType: 'سجل تعارضات جماعي',
      bulkSummary: resolvedCount > 0 ? { count: resolvedCount } : undefined,
      recoverable: false,
      onConfirm: async () => {
        await clearResolvedDrugIntakeConflicts();
        await loadItems();
      },
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-5 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      dir="rtl"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-4xl max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
          <div className="flex items-center gap-2.5">
            <History className="w-5 h-5 text-sky-600 dark:text-sky-400" />
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                سجل محاولات التكرار والتعارضات الدوائية
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                توثيق تلقائي للمحاولات المرفوضة والحالات المتشابهة لمراجعتها وحلها بأمان
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadItems()}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors"
              title="تحديث السجل"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors"
              title="إغلاق"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
            {(
              [
                ['all', `الكل (${items.length})`],
                ['blocked', `مرفوض (${items.filter((i) => i.auditStatus === 'blocked').length})`],
                ['needs_review', `للمراجعة (${items.filter((i) => i.auditStatus === 'needs_review').length})`],
                ['resolved', 'محلول / منتهي'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  filter === key
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void handleClearResolved()}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 px-3 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>مسح السجلات المحلولة</span>
          </button>
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-3">
          {filtered.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              لا توجد محاولات تعارض مسجلة ضمن هذا التصنيف حالياً.
            </div>
          ) : (
            filtered.map((item) => {
              const isBlocked = item.conflictStatus === 'confirmed_duplicate';
              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/35 p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      {isBlocked ? (
                        <Ban className="w-4 h-4 mt-0.5 text-rose-600 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 mt-0.5 text-amber-500 shrink-0" />
                      )}
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className={isBlocked ? 'font-bold text-rose-700 dark:text-rose-300' : 'font-bold text-amber-700 dark:text-amber-300'}>
                            {AUDIT_STATUS_LABELS[item.auditStatus] || item.auditStatus}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{item.relationLabelAr}</span>
                          <span aria-hidden="true">·</span>
                          <span>المصدر: {SOURCE_LABELS_AR[item.source] || item.source}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{item.matchScore}%</span>
                        </div>
                        <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                          {item.candidateBrandName || item.candidateGenericName || 'دواء غير مسمى'}{' '}
                          {item.candidateStrength ? `(${item.candidateStrength})` : ''}{' '}
                          {item.candidateDosageForm ? `— ${item.candidateDosageForm}` : ''}
                        </p>
                      </div>
                    </div>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400">
                      {new Date(item.createdAt).toLocaleString('ar-SA')}
                    </span>
                  </div>

                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    {item.reasonAr}
                  </p>

                  {item.matchedDrugName && (
                    <div className="text-xs text-slate-600 dark:text-slate-400">
                      <strong className="text-slate-800 dark:text-slate-200">المسجل مسبقاً:</strong>{' '}
                      {item.matchedDrugName}{' '}
                      {item.matchedDrugGeneric ? `(${item.matchedDrugGeneric})` : ''}{' '}
                      {item.matchedDrugStrength ? `· ${item.matchedDrugStrength}` : ''}{' '}
                      {item.matchedDrugBarcode ? `· باركود: ${item.matchedDrugBarcode}` : ''}
                    </div>
                  )}

                  {item.resolutionNote && (
                    <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                      ✓ {item.resolutionNote}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {item.matchedDrugId && onOpenExistingDrug && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenExistingDrug(item.matchedDrugId!);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-3 py-1.5 text-xs font-semibold transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>فتح الدواء الموجود</span>
                      </button>
                    )}
                    {item.auditStatus !== 'resolved' && item.auditStatus !== 'confirmed_distinct' && (
                      <button
                        type="button"
                        onClick={() => void handleResolve(item.id, 'resolved')}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 px-3 py-1.5 text-xs font-medium transition-colors"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>تمت المراجعة والمعالجة</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

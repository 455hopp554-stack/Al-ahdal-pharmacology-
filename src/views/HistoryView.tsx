import React, { useMemo, useState } from 'react';
import { History, Search, Trash2 } from 'lucide-react';
import type { ChangeHistoryEntry } from '../types/pharmacology';
import { clearChangeHistory } from '../db/database';
import { stripRichTextFormatting } from '../utils/richText';

interface HistoryViewProps {
  history: ChangeHistoryEntry[];
  onOpenDrug: (drugId: string) => void;
  onDataChanged: () => Promise<void>;
}

const ACTION_LABELS: Record<ChangeHistoryEntry['action'], string> = {
  create: 'إضافة',
  update: 'تعديل',
  delete: 'حذف',
  link: 'ربط بديل',
  unlink: 'إلغاء ربط',
  restore: 'استعادة',
};

const TYPE_LABELS: Record<ChangeHistoryEntry['entityType'], string> = {
  drug: 'دواء',
  category: 'تصنيف',
  alternative: 'بدائل',
  note: 'ملاحظة',
  backup: 'نسخ احتياطي',
  batch: 'تشغيلة / صلاحية',
  reference: 'مرجع طبي',
  interaction: 'تداخل دوائي',
  emergency_sale: 'مبيعات الطوارئ',
  general_pharmacology: 'المقدمة الدوائية',
};

export const HistoryView: React.FC<HistoryViewProps> = ({
  history,
  onOpenDrug,
  onDataChanged,
}) => {
  const [search, setSearch] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return history;
    return history.filter((h) =>
      `${h.entityName} ${h.summary} ${ACTION_LABELS[h.action]} ${TYPE_LABELS[h.entityType]}`
        .toLowerCase()
        .includes(q)
    );
  }, [history, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            سجل تعديلات الموسوعة ({history.length})
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            توثيق زمني كامل لجميع عمليات الإضافة، التعديل، الحذف، ربط البدائل، واستعادة النسخ الاحتياطية
          </p>
        </div>

        {history.length > 0 && (
          <div className="flex items-center gap-2">
            {confirmClear ? (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    await clearChangeHistory();
                    setConfirmClear(false);
                    await onDataChanged();
                  }}
                  className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                >
                  تأكيد مسح السجل
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs"
                >
                  إلغاء
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-medium"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>مسح السجل</span>
              </button>
            )}
          </div>
        )}
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="ابحث في سجل التعديلات..."
          className="w-full pr-10 pl-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
        />
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2">
          <History className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-base font-semibold text-slate-900 dark:text-white">
            سجل التعديلات فارغ
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            ستظهر هنا جميع التغييرات فور إضافتك للتصنيفات أو الأدوية.
          </p>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
          {filtered.map((item) => (
            <div key={item.id} className="p-4 sm:p-5 space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-sky-700 dark:text-sky-400">
                    {TYPE_LABELS[item.entityType]}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    {ACTION_LABELS[item.action]}
                  </span>
                  <span aria-hidden="true">·</span>
                  {item.entityType === 'drug' && item.action !== 'delete' ? (
                    <button
                      type="button"
                      onClick={() => onOpenDrug(item.entityId)}
                      className="font-bold text-slate-900 dark:text-white hover:text-sky-600 hover:underline"
                    >
                      {item.entityName}
                    </button>
                  ) : (
                    <span className="font-bold text-slate-900 dark:text-white">
                      {item.entityName}
                    </span>
                  )}
                </div>

                <span className="text-xs font-mono text-slate-400 tabular-nums">
                  {new Date(item.timestamp).toLocaleString('ar-EG')}
                </span>
              </div>

              <p className="text-sm text-slate-600 dark:text-slate-300">{item.summary}</p>

              {item.changes && item.changes.length > 0 && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 text-xs space-y-1 text-slate-600 dark:text-slate-300">
                  {item.changes.map((c, idx) => (
                    <div key={idx}>
                      <strong>{c.field}:</strong>{' '}
                      <span className="text-rose-600 dark:text-rose-400 line-through mx-1">
                        {stripRichTextFormatting(c.oldValue)}
                      </span>
                      ←{' '}
                      <span className="text-emerald-700 dark:text-emerald-400 font-medium mx-1">
                        {stripRichTextFormatting(c.newValue)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

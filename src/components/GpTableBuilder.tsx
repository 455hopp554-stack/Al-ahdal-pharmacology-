import React from 'react';
import { Plus, Table as TableIcon, Trash2 } from 'lucide-react';
import type { GpComparisonTable } from '../types/pharmacology';
import { useConfirmDelete } from './DoubleConfirmDeleteProvider';

interface GpTableRendererProps {
  tables: GpComparisonTable[];
  compact?: boolean;
}

export const GpTableRenderer: React.FC<GpTableRendererProps> = ({ tables, compact = false }) => {
  if (!tables || tables.length === 0) return null;

  return (
    <div className="space-y-4">
      {tables.map((table) => {
        const headers = table.headers || [];
        const rows = table.rows || [];
        if (headers.length === 0 && rows.length === 0) return null;
        return (
          <div
            key={table.id}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs"
          >
            {table.title && (
              <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
                <TableIcon className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                <h4 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                  {table.title}
                </h4>
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                {headers.length > 0 && (
                  <thead>
                    <tr className="bg-sky-50/70 dark:bg-sky-950/30 border-b border-slate-200 dark:border-slate-800">
                      {headers.map((header, hIdx) => (
                        <th
                          key={hIdx}
                          className={`font-bold text-slate-800 dark:text-slate-100 border-l last:border-l-0 border-slate-200 dark:border-slate-800 ${
                            compact ? 'px-3 py-2 text-xs' : 'px-4 py-2.5 text-sm'
                          }`}
                        >
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                )}
                <tbody>
                  {rows.map((row, rIdx) => (
                    <tr
                      key={rIdx}
                      className="border-b last:border-b-0 border-slate-100 dark:border-slate-800/80 odd:bg-white even:bg-slate-50/40 dark:odd:bg-slate-900 dark:even:bg-slate-800/20"
                    >
                      {headers.map((_, cIdx) => (
                        <td
                          key={cIdx}
                          className={`text-slate-700 dark:text-slate-300 border-l last:border-l-0 border-slate-100 dark:border-slate-800/80 align-top whitespace-pre-line ${
                            compact ? 'px-3 py-2 text-xs' : 'px-4 py-2.5 text-sm'
                          }`}
                        >
                          {row[cIdx] ?? ''}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </div>
  );
};

interface GpTableBuilderProps {
  tables: GpComparisonTable[];
  onChange: (next: GpComparisonTable[]) => void;
}

export const GpTableBuilder: React.FC<GpTableBuilderProps> = ({ tables, onChange }) => {
  const { requestDelete } = useConfirmDelete();
  const handleAddTable = () => {
    const nextTable: GpComparisonTable = {
      id: `gptbl-${crypto.randomUUID()}`,
      title: 'جدول مقارنة جديد',
      headers: ['وجه المقارنة', 'العنصر الأول', 'العنصر الثاني'],
      rows: [
        ['التعريف / الآلية', '', ''],
        ['الأمثلة السريرية', '', ''],
      ],
    };
    onChange([...tables, nextTable]);
  };

  const updateTable = (tableId: string, updater: (t: GpComparisonTable) => GpComparisonTable) => {
    onChange(tables.map((t) => (t.id === tableId ? updater(t) : t)));
  };

  const removeTable = (tableId: string) => {
    const target = tables.find((t) => t.id === tableId);
    requestDelete({
      itemName: target?.title?.trim() || 'جدول مقارنة',
      itemType: 'جدول مقارنة',
      recoverable: false,
      impactNote: target
        ? `سيتم حذف الجدول مع جميع أعمدته (${target.headers.length}) وصفوفه (${target.rows.length}).`
        : undefined,
      onConfirm: () => {
        onChange(tables.filter((t) => t.id !== tableId));
      },
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="text-xs font-semibold text-slate-600 dark:text-slate-400">
          الجداول والمقارنات ({tables.length})
        </div>
        <button
          type="button"
          onClick={handleAddTable}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 hover:bg-sky-100 text-xs font-semibold"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>إضافة جدول مقارنة</span>
        </button>
      </div>

      {tables.map((table, tIdx) => (
        <div
          key={table.id}
          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/30 p-3 space-y-3"
        >
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={table.title}
              onChange={(e) =>
                updateTable(table.id, (t) => ({ ...t, title: e.target.value }))
              }
              placeholder={`عنوان الجدول ${tIdx + 1}`}
              className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold"
            />
            <button
              type="button"
              onClick={() => removeTable(table.id)}
              title="حذف الجدول"
              className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 border border-rose-200 dark:border-rose-900"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() =>
                updateTable(table.id, (t) => ({
                  ...t,
                  headers: [...t.headers, `العمود ${t.headers.length + 1}`],
                  rows: t.rows.map((r) => [...r, '']),
                }))
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-medium hover:bg-slate-50"
            >
              <Plus className="w-3 h-3" />
              <span>عمود جديد</span>
            </button>
            <button
              type="button"
              onClick={() =>
                updateTable(table.id, (t) => ({
                  ...t,
                  rows: [...t.rows, t.headers.map(() => '')],
                }))
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-medium hover:bg-slate-50"
            >
              <Plus className="w-3 h-3" />
              <span>صف جديد</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr>
                  {table.headers.map((header, hIdx) => (
                    <th key={hIdx} className="p-1 min-w-[140px]">
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          value={header}
                          onChange={(e) =>
                            updateTable(table.id, (t) => ({
                              ...t,
                              headers: t.headers.map((h, i) =>
                                i === hIdx ? e.target.value : h
                              ),
                            }))
                          }
                          placeholder={`رأس العمود ${hIdx + 1}`}
                          className="w-full px-2 py-1 rounded-md border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 text-xs font-bold"
                        />
                        {table.headers.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              requestDelete({
                                itemName: header.trim() || `العمود ${hIdx + 1}`,
                                itemType: 'عمود في جدول المقارنة',
                                recoverable: false,
                                impactNote: `سيتم حذف هذا العمود وجميع خلاياه في الصفوف (${table.rows.length} صف).`,
                                onConfirm: () => {
                                  updateTable(table.id, (t) => ({
                                    ...t,
                                    headers: t.headers.filter((_, i) => i !== hIdx),
                                    rows: t.rows.map((r) => r.filter((_, i) => i !== hIdx)),
                                  }));
                                },
                              })
                            }
                            title="حذف العمود"
                            className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </th>
                  ))}
                  <th className="w-9" />
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {table.headers.map((_, cIdx) => (
                      <td key={cIdx} className="p-1 align-top">
                        <textarea
                          rows={2}
                          value={row[cIdx] ?? ''}
                          onChange={(e) =>
                            updateTable(table.id, (t) => ({
                              ...t,
                              rows: t.rows.map((r, ri) =>
                                ri === rIdx
                                  ? t.headers.map((__, ci) =>
                                      ci === cIdx ? e.target.value : r[ci] ?? ''
                                    )
                                  : r
                              ),
                            }))
                          }
                          className="w-full px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs resize-y"
                        />
                      </td>
                    ))}
                    <td className="p-1 align-middle">
                      <button
                        type="button"
                        onClick={() =>
                          requestDelete({
                            itemName: row[0]?.trim() || `الصف رقم ${rIdx + 1}`,
                            itemType: 'صف في جدول المقارنة',
                            recoverable: false,
                            onConfirm: () => {
                              updateTable(table.id, (t) => ({
                                ...t,
                                rows: t.rows.filter((_, ri) => ri !== rIdx),
                              }));
                            },
                          })
                        }
                        title="حذف الصف"
                        className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
};

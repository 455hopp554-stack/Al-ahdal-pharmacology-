import React, { useEffect, useState } from 'react';
import type { EmergencySale, EmergencySaleItem } from '../types/pharmacology';
import { validateEmergencyBarcode } from '../utils/barcodeGenerator';
import { BarcodeSvgVector } from './RealBarcodeDisplay';
import {
  translateCatalogStatus,
  translatePriceSource,
  translateTitanStatus,
} from '../utils/emergencySalesExport';
import {
  computeEmergencySaleAggregates,
  isEmergencyItemNamed,
  isEmergencyPriceDefined,
} from '../db/database';

export interface EmergencyReportPrintPayload {
  mode: 'receipt' | 'daily_report' | 'titan_sheet';
  title: string;
  subtitle?: string;
  filtersSummary?: string;
  sales: EmergencySale[];
  items: EmergencySaleItem[];
}

const EMERGENCY_PRINT_EVENT = 'pharmacology:print-emergency-report';

/**
 * Triggers in-DOM receipt, daily report, or Titan accounting sheet print/PDF export
 * without window.open or popups.
 */
export function triggerEmergencyReportPrint(payload: EmergencyReportPrintPayload): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<EmergencyReportPrintPayload>(EMERGENCY_PRINT_EVENT, { detail: payload }));
}

export const EmergencyPrintPortal: React.FC = () => {
  const [payload, setPayload] = useState<EmergencyReportPrintPayload | null>(null);

  useEffect(() => {
    const handlePrint = (ev: Event) => {
      const detail = (ev as CustomEvent<EmergencyReportPrintPayload>).detail;
      if (!detail || detail.items.length === 0) return;
      setPayload(detail);

      document.body.classList.add('printing-emergency-report');
      const cleanup = () => {
        document.body.classList.remove('printing-emergency-report');
      };
      const afterPrintHandler = () => {
        cleanup();
        window.removeEventListener('afterprint', afterPrintHandler);
      };
      window.addEventListener('afterprint', afterPrintHandler);

      window.requestAnimationFrame(() => {
        window.setTimeout(() => {
          window.print();
          window.setTimeout(cleanup, 1500);
        }, 80);
      });
    };

    window.addEventListener(EMERGENCY_PRINT_EVENT, handlePrint);
    return () => {
      window.removeEventListener(EMERGENCY_PRINT_EVENT, handlePrint);
      document.body.classList.remove('printing-emergency-report');
    };
  }, []);

  if (!payload) return null;

  const aggs = computeEmergencySaleAggregates(payload.items);
  const pendingCount = payload.items.filter((i) => i.titanStatus === 'pending').length;
  const enteredCount = payload.items.filter((i) => i.titanStatus === 'entered_in_titan').length;

  return (
    <div className="print-emergency-only bg-white text-slate-900 p-4" dir="rtl">
      {/* Report Header */}
      <div className="border-b-2 border-slate-900 pb-3 mb-4 flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
            Pharmacology — نظام تسجيل المبيعات وقت الطوارئ
          </p>
          <h1 className="text-xl font-bold text-slate-950 mt-0.5">{payload.title}</h1>
          {payload.subtitle && (
            <p className="text-xs text-slate-700 mt-1">{payload.subtitle}</p>
          )}
          {payload.filtersSummary && (
            <p className="text-[11px] text-slate-600 mt-1">نطاق التقرير: {payload.filtersSummary}</p>
          )}
        </div>
        <div className="text-left text-xs text-slate-700 shrink-0">
          <div>تاريخ الطباعة: {new Date().toLocaleDateString('en-GB')}</div>
          <div>وقت الطباعة: {new Date().toLocaleTimeString('en-GB')}</div>
          {payload.mode === 'receipt' && payload.sales[0] && (
            <div className="font-bold text-slate-950 mt-1 font-mono">
              {payload.sales[0].receiptNumber}
            </div>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-5 gap-2 mb-4 text-center border border-slate-300 rounded p-2 bg-slate-50">
        <div>
          <div className="text-[10px] text-slate-500">الفواتير / البنود</div>
          <div className="text-sm font-bold text-slate-900">
            {new Set(payload.items.map((i) => i.saleId)).size} / {payload.items.length}
          </div>
        </div>
        <div>
          <div className="text-[10px] text-slate-500">إجمالي الوحدات</div>
          <div className="text-sm font-bold text-slate-900">{aggs.totalUnits}</div>
        </div>
        <div>
          <div className="text-[10px] text-slate-500">قبل الخصم</div>
          {aggs.hasIncompletePrices ? (
            <div className="text-xs font-bold text-amber-800">
              غير مكتمل
              <div className="text-[10px] font-normal text-slate-600">
                مسعّر: {aggs.pricedSubtotalGross.toFixed(2)} ر.س
              </div>
            </div>
          ) : (
            <div className="text-sm font-bold text-slate-900">
              {aggs.pricedSubtotalGross.toFixed(2)} ر.س
            </div>
          )}
        </div>
        <div>
          <div className="text-[10px] text-slate-500">الخصومات</div>
          <div className="text-sm font-bold text-rose-700">{aggs.discountTotal.toFixed(2)} ر.س</div>
        </div>
        <div>
          <div className="text-[10px] text-slate-500">صافي المبيعات</div>
          {aggs.hasIncompletePrices ? (
            <div className="text-xs font-bold text-amber-800">
              الإجمالي غير مكتمل
              <div className="text-[10px] font-normal text-slate-700">
                مجموع المسعّر: {aggs.pricedSubtotalNet.toFixed(2)} ر.س
              </div>
            </div>
          ) : (
            <div className="text-sm font-bold text-emerald-800">
              {aggs.pricedSubtotalNet.toFixed(2)} ر.س
            </div>
          )}
        </div>
      </div>

      {payload.mode !== 'receipt' && (
        <div className="text-[11px] text-slate-700 mb-3 flex items-center justify-between border border-slate-200 px-3 py-1.5 rounded">
          <span>حالة الإدخال في نظام تيتان: بانتظار الإدخال ({pendingCount}) • تم إدخاله ({enteredCount})</span>
          <span>الباركودات الصالحة مطبوعة بصيغة قابلة للمسح المباشر بالليزر</span>
        </div>
      )}

      {/* Items Table with Real Barcodes */}
      <table className="w-full border-collapse text-[11px]">
        <thead>
          <tr className="bg-slate-100 text-slate-900 border-y border-slate-400">
            <th className="p-1.5 text-right border border-slate-300">#</th>
            <th className="p-1.5 text-right border border-slate-300">الصنف (التجاري / العلمي / التركيز)</th>
            <th className="p-1.5 text-center border border-slate-300">الباركود القابل للمسح</th>
            <th className="p-1.5 text-center border border-slate-300">الكمية</th>
            <th className="p-1.5 text-center border border-slate-300">الوحدة</th>
            <th className="p-1.5 text-center border border-slate-300">الخصم</th>
            <th className="p-1.5 text-center border border-slate-300">الصافي</th>
            <th className="p-1.5 text-center border border-slate-300">التاريخ والوقت</th>
            <th className="p-1.5 text-center border border-slate-300">المصدر والحالة</th>
            {payload.mode !== 'receipt' && (
              <th className="p-1.5 text-center border border-slate-300">تيتان</th>
            )}
          </tr>
        </thead>
        <tbody>
          {payload.items.map((item, idx) => {
            const rawBarcode = item.hasBarcode && item.barcode.trim() ? item.barcode.trim() : '';
            const validation = rawBarcode ? validateEmergencyBarcode(rawBarcode) : null;
            const canRenderBarcodeImage = Boolean(
              rawBarcode && validation?.valid && validation.spec && item.barcodeValid !== false
            );
            const priceDefined = isEmergencyPriceDefined(item);
            const named = isEmergencyItemNamed(item);
            const specs = [item.strength, item.dosageForm, item.packSize].filter(Boolean).join(' • ');

            return (
              <tr key={item.id} className="print-break-inside-avoid border-b border-slate-300 align-middle">
                <td className="p-1.5 border border-slate-300 text-center font-mono">{idx + 1}</td>
                <td className="p-1.5 border border-slate-300">
                  <div className={`font-bold ${named ? 'text-slate-950' : 'text-amber-800'}`}>
                    {named ? item.brandName : 'صنف بدون اسم'}
                  </div>
                  {item.genericName && <div className="text-[10px] text-slate-700">{item.genericName}</div>}
                  {specs && <div className="text-[10px] text-slate-600">{specs}</div>}
                  <div className="text-[9px] text-slate-500 font-mono mt-0.5">{item.receiptNumber}</div>
                </td>
                <td className="p-1.5 border border-slate-300 text-center" dir="ltr">
                  {canRenderBarcodeImage && validation?.spec ? (
                    <div className="inline-flex flex-col items-center bg-white px-1 py-0.5">
                      <div className="w-[125px]">
                        <BarcodeSvgVector
                          spec={validation.spec}
                          barHeight={32}
                          barWidth={1.5}
                          showDigits={false}
                        />
                      </div>
                      <span className="font-mono text-[10px] font-bold text-black mt-0.5">
                        {item.barcode}
                      </span>
                    </div>
                  ) : rawBarcode ? (
                    <div className="inline-flex flex-col items-center px-1 py-0.5">
                      <span className="font-mono text-[10px] font-bold text-rose-800">
                        {item.barcode}
                      </span>
                      <span className="text-[9px] text-rose-700">تنبيه: باركود غير قياسي</span>
                    </div>
                  ) : (
                    <span className="text-[10px] text-slate-500">بدون باركود</span>
                  )}
                </td>
                <td className="p-1.5 border border-slate-300 text-center font-bold">{item.quantity}</td>
                <td className="p-1.5 border border-slate-300 text-center">
                  {priceDefined ? (
                    Number(item.unitPrice).toFixed(2)
                  ) : (
                    <span className="text-[10px] font-semibold text-amber-800">السعر غير محدد</span>
                  )}
                </td>
                <td className="p-1.5 border border-slate-300 text-center">
                  {priceDefined && item.lineDiscount > 0 ? item.lineDiscount.toFixed(2) : '0.00'}
                </td>
                <td className="p-1.5 border border-slate-300 text-center font-bold">
                  {priceDefined && item.netTotal !== null ? (
                    item.netTotal.toFixed(2)
                  ) : (
                    <span className="text-[10px] font-semibold text-amber-800">غير محسوب</span>
                  )}
                </td>
                <td className="p-1.5 border border-slate-300 text-center font-mono text-[10px]">
                  <div>{item.saleDateDisplay}</div>
                  <div>{item.saleTimeLocal}</div>
                </td>
                <td className="p-1.5 border border-slate-300 text-[10px]">
                  <div>{translateCatalogStatus(item.catalogStatus)}</div>
                  <div className="text-slate-600">{translatePriceSource(item.priceSource)}</div>
                </td>
                {payload.mode !== 'receipt' && (
                  <td className="p-1.5 border border-slate-300 text-center text-[10px]">
                    <div className="font-semibold">{translateTitanStatus(item.titanStatus)}</div>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>

      {payload.mode === 'receipt' && payload.sales[0]?.notes && (
        <div className="mt-3 p-2 border border-slate-300 rounded text-xs">
          <span className="font-bold">ملاحظات الفاتورة: </span>
          {payload.sales[0].notes}
        </div>
      )}

      <div className="mt-4 pt-2 border-t border-slate-300 flex items-center justify-between text-[10px] text-slate-600">
        <span>نظام الطوارئ المحلي — محفوظ على الجهاز بدقة توقيت الصيدلية</span>
        <span>
          إجمالي البنود: {payload.items.length} •{' '}
          {aggs.hasIncompletePrices
            ? `الإجمالي غير مكتمل (مجموع المسعّر: ${aggs.pricedSubtotalNet.toFixed(2)} ر.س)`
            : `الصافي: ${aggs.pricedSubtotalNet.toFixed(2)} ر.س`}
        </span>
      </div>
    </div>
  );
};


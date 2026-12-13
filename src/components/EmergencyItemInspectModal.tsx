import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Edit3,
  ExternalLink,
  FilePlus2,
  Globe,
  Link2,
  Printer,
  Tag,
  X,
} from 'lucide-react';
import type { EmergencySale, EmergencySaleItem, TitanSyncStatus } from '../types/pharmacology';
import { RealBarcodeDisplay } from './RealBarcodeDisplay';
import {
  formatEmergencyItemClipboardText,
  translateCatalogStatus,
  translatePriceSource,
  translateTitanStatus,
} from '../utils/emergencySalesExport';
import { triggerEmergencyReportPrint } from './EmergencyPrintPortal';
import { validateEmergencyBarcode } from '../utils/barcodeGenerator';
import {
  getEmergencyItemDisplayName,
  isEmergencyItemNamed,
  isEmergencyPriceDefined,
} from '../db/database';

interface EmergencyItemInspectModalProps {
  item: EmergencySaleItem | null;
  sale?: EmergencySale;
  onClose: () => void;
  onOpenDrugDetail?: (drugId: string) => void;
  onLinkExistingDrug?: (item: EmergencySaleItem) => void;
  onCreateDrugProfile?: (item: EmergencySaleItem) => void;
  onCompleteItem?: (item: EmergencySaleItem) => void;
  onChangeTitanStatus?: (item: EmergencySaleItem, nextStatus: TitanSyncStatus) => void;
}

export const EmergencyItemInspectModal: React.FC<EmergencyItemInspectModalProps> = ({
  item,
  sale,
  onClose,
  onOpenDrugDetail,
  onLinkExistingDrug,
  onCreateDrugProfile,
  onCompleteItem,
  onChangeTitanStatus,
}) => {
  const [copied, setCopied] = useState(false);

  if (!item) return null;

  const named = isEmergencyItemNamed(item);
  const priceDefined = isEmergencyPriceDefined(item);
  const displayName = getEmergencyItemDisplayName(item);
  const barcodeValidation =
    item.hasBarcode && item.barcode.trim()
      ? validateEmergencyBarcode(item.barcode.trim())
      : null;
  const barcodeIsValid = Boolean(
    item.hasBarcode &&
      item.barcode.trim() &&
      barcodeValidation?.valid &&
      item.barcodeValid !== false
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formatEmergencyItemClipboardText(item, sale));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restriction
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
              تفاصيل الصنف المباع — {displayName}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
              {item.receiptNumber} • {item.saleDateDisplay} • {item.saleTimeLocal}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Status Badges Row */}
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold ${
                item.catalogStatus === 'in_database'
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                  : 'bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              {translateCatalogStatus(item.catalogStatus)}
            </span>

            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold ${
                !priceDefined
                  ? 'bg-amber-50 text-amber-800 border border-amber-300 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800'
                  : item.priceSource === 'google'
                    ? 'bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800'
                    : item.priceSource === 'saved'
                      ? 'bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800'
                      : 'bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
              }`}
            >
              {item.priceSource === 'google' ? (
                <Globe className="w-3.5 h-3.5" />
              ) : (
                <Tag className="w-3.5 h-3.5" />
              )}
              {priceDefined ? `مصدر السعر: ${translatePriceSource(item.priceSource)}` : 'السعر غير محدد'}
            </span>

            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold ${
                item.titanStatus === 'entered_in_titan'
                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300 dark:bg-emerald-900/50 dark:text-emerald-200 dark:border-emerald-700'
                  : item.titanStatus === 'reviewed'
                    ? 'bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800'
                    : 'bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
              }`}
            >
              {item.titanStatus === 'entered_in_titan' ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <Clock className="w-3.5 h-3.5" />
              )}
              تيتان: {translateTitanStatus(item.titanStatus)}
            </span>
          </div>

          {/* Complete Fields Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl p-4">
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">الاسم التجاري</div>
              <div className={`font-bold ${named ? 'text-slate-900 dark:text-white' : 'text-amber-700 dark:text-amber-300'}`}>
                {named ? item.brandName : 'بدون اسم (لم تُضف تسمية بعد)'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">الاسم العلمي</div>
              <div className="font-medium text-slate-800 dark:text-slate-200">
                {item.genericName || '— غير محدد —'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">التركيز والشكل الصيدلاني</div>
              <div className="font-medium text-slate-800 dark:text-slate-200">
                {[item.strength, item.dosageForm, item.packSize].filter(Boolean).join(' • ') || '— غير محدد —'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">رقم الباركود الكامل</div>
              <div className="font-mono font-bold text-slate-900 dark:text-white" dir="ltr">
                {item.hasBarcode && item.barcode ? item.barcode : 'صنف بدون باركود'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">سعر الوحدة</div>
              <div className={`font-bold ${priceDefined ? 'text-slate-900 dark:text-white' : 'text-amber-700 dark:text-amber-300'}`}>
                {priceDefined ? `${Number(item.unitPrice).toFixed(2)} ر.س` : 'السعر غير محدد'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">الكمية المباعة</div>
              <div className="font-bold text-slate-900 dark:text-white">{item.quantity}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">الإجمالي قبل الخصم</div>
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                {priceDefined && item.grossTotal !== null
                  ? `${item.grossTotal.toFixed(2)} ر.س`
                  : 'غير محسوب — السعر غير محدد'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">الخصم والصافي النهائي</div>
              <div className={`font-bold ${priceDefined ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-300'}`}>
                {priceDefined && item.netTotal !== null
                  ? `خصم ${item.lineDiscount.toFixed(2)} ← الصافي ${item.netTotal.toFixed(2)} ر.س`
                  : 'غير محسوب — بانتظار تحديد السعر'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">تاريخ ووقت البيع (توقيت الجهاز)</div>
              <div className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                {item.saleDateDisplay} — {item.saleTimeLocal}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">تفاصيل مصدر السعر</div>
              <div className="text-xs text-slate-700 dark:text-slate-300">
                {translatePriceSource(item.priceSource)}
                {item.priceSourceNote ? ` (${item.priceSourceNote})` : ''}
                {item.priceSourceUrl && (
                  <a
                    href={item.priceSourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 underline mr-2"
                  >
                    المصدر <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>
            {(item.itemNotes || sale?.notes) && (
              <div className="sm:col-span-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">ملاحظات</div>
                <div className="text-xs text-slate-700 dark:text-slate-300">
                  {[item.itemNotes, sale?.notes].filter(Boolean).join(' — ')}
                </div>
              </div>
            )}
          </div>

          {/* Genuine Scannable Barcode Preview OR Invalid Barcode Alert */}
          {item.hasBarcode && item.barcode.trim() ? (
            barcodeIsValid ? (
              <div className="border border-slate-200 dark:border-slate-700 rounded-xl p-4 bg-white dark:bg-slate-950/40">
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                  صورة الباركود الحقيقية (قابلة للمسح بجهاز الكاشير أو ليزر تيتان):
                </div>
                <RealBarcodeDisplay
                  code={item.barcode}
                  brandName={displayName}
                  strength={item.strength}
                  dosageForm={item.dosageForm}
                  description={item.receiptNumber}
                  showActions
                />
              </div>
            ) : (
              <div className="border-2 border-amber-300 dark:border-amber-700 rounded-xl p-4 bg-amber-50/70 dark:bg-amber-950/30 space-y-2">
                <div className="flex items-start gap-2 text-amber-900 dark:text-amber-200 text-xs font-bold">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <div>باركود غير قياسي — تم حفظ الرقم كما هو دون توليد صورة باركود</div>
                    <div className="font-normal text-amber-800 dark:text-amber-300 mt-1">
                      {item.barcodeWarning || barcodeValidation?.warningAr || 'الرمز لا يطابق معايير الباركود القابلة للمسح بالليزر.'}
                    </div>
                  </div>
                </div>
                <div className="font-mono text-sm font-bold text-slate-900 dark:text-white bg-white dark:bg-slate-900 px-3 py-2 rounded-lg border border-amber-200 dark:border-amber-800" dir="ltr">
                  {item.barcode}
                </div>
              </div>
            )
          ) : (
            <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-4 text-center text-xs text-slate-500 dark:text-slate-400">
              تم تسجيل هذا الصنف يدوياً بدون باركود — لا يتم توليد باركود وهمي حفاظاً على دقة الجرد.
            </div>
          )}

          {/* Actions Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                {copied ? 'تم نسخ بيانات الصنف' : 'نسخ بيانات الصنف'}
              </button>

              <button
                type="button"
                onClick={() =>
                  triggerEmergencyReportPrint({
                    mode: 'receipt',
                    title: `بطاقة صنف طوارئ — ${displayName}`,
                    subtitle: `فاتورة ${item.receiptNumber}`,
                    sales: sale ? [sale] : [],
                    items: [item],
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100"
              >
                <Printer className="w-4 h-4" />
                طباعة الصنف
              </button>

              {onCompleteItem && (!named || !priceDefined) && (
                <button
                  type="button"
                  onClick={() => onCompleteItem(item)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white"
                >
                  <Edit3 className="w-4 h-4" />
                  استكمال الاسم / السعر
                </button>
              )}

              {item.drugId && onOpenDrugDetail && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenDrugDetail(item.drugId!);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800"
                >
                  <ExternalLink className="w-4 h-4" />
                  فتح ملف الدواء
                </button>
              )}

              {item.catalogStatus === 'temporary_unknown' && onLinkExistingDrug && (
                <button
                  type="button"
                  onClick={() => onLinkExistingDrug(item)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800"
                >
                  <Link2 className="w-4 h-4" />
                  ربط بدواء موجود
                </button>
              )}

              {item.catalogStatus === 'temporary_unknown' && onCreateDrugProfile && (
                <button
                  type="button"
                  onClick={() => onCreateDrugProfile(item)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800"
                >
                  <FilePlus2 className="w-4 h-4" />
                  استكمال ملف الدواء
                </button>
              )}
            </div>

            {onChangeTitanStatus && (
              <div className="flex flex-wrap items-center gap-1.5">
                {item.titanStatus !== 'reviewed' && (
                  <button
                    type="button"
                    onClick={() => onChangeTitanStatus(item, 'reviewed')}
                    className="px-3 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white"
                  >
                    تمت مراجعته
                  </button>
                )}
                {item.titanStatus !== 'entered_in_titan' && (
                  <button
                    type="button"
                    onClick={() => onChangeTitanStatus(item, 'entered_in_titan')}
                    className="px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    تحديد: تم إدخاله في تيتان
                  </button>
                )}
                {item.titanStatus !== 'pending' && (
                  <button
                    type="button"
                    onClick={() => onChangeTitanStatus(item, 'pending')}
                    className="px-2.5 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    إعادة لقيد الانتظار
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};


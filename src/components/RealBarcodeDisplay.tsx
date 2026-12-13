import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Maximize2,
  Printer,
  Tag,
  X,
  AlertTriangle,
} from 'lucide-react';
import type { BarcodeSymbology } from '../types/pharmacology';
import {
  downloadBarcodePng,
  extractBarRuns,
  generateBarcodeSpec,
  type GeneratedBarcodeSpec,
} from '../utils/barcodeGenerator';

export interface BarcodeStickerPayload {
  mode: 'single' | 'sticker';
  code: string;
  symbology?: BarcodeSymbology | 'AUTO';
  brandName?: string;
  strength?: string;
  dosageForm?: string;
  description?: string;
}

const PRINT_EVENT_NAME = 'pharmacology:print-barcode-label';

/**
 * Triggers in-DOM thermal label or single-barcode printing without window.open / popups.
 */
export function triggerBarcodeLabelPrint(payload: BarcodeStickerPayload): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<BarcodeStickerPayload>(PRINT_EVENT_NAME, { detail: payload }));
}

export const BarcodePrintPortal: React.FC = () => {
  const [payload, setPayload] = useState<BarcodeStickerPayload | null>(null);

  useEffect(() => {
    const handleEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<BarcodeStickerPayload>).detail;
      if (!detail?.code?.trim()) return;
      setPayload(detail);

      document.body.classList.add('printing-barcode-label');
      const cleanup = () => {
        document.body.classList.remove('printing-barcode-label');
      };

      const afterPrintHandler = () => {
        cleanup();
        window.removeEventListener('afterprint', afterPrintHandler);
      };
      window.addEventListener('afterprint', afterPrintHandler);

      window.requestAnimationFrame(() => {
        window.setTimeout(() => {
          window.print();
          window.setTimeout(cleanup, 1200);
        }, 60);
      });
    };

    window.addEventListener(PRINT_EVENT_NAME, handleEvent);
    return () => {
      window.removeEventListener(PRINT_EVENT_NAME, handleEvent);
      document.body.classList.remove('printing-barcode-label');
    };
  }, []);

  const spec = useMemo(() => {
    if (!payload?.code) return null;
    return generateBarcodeSpec(payload.code, payload.symbology || 'AUTO');
  }, [payload]);

  if (!payload || !spec) return null;

  return (
    <div className="print-label-only" dir="ltr">
      <div
        style={{
          background: '#FFFFFF',
          color: '#000000',
          padding: '6mm',
          border: '1px solid #cbd5e1',
          borderRadius: '6px',
          width: '62mm',
          margin: '0 auto',
          textAlign: 'center',
          fontFamily: 'system-ui, -apple-system, sans-serif',
        }}
      >
        {payload.mode === 'sticker' && payload.brandName && (
          <div style={{ marginBottom: '3mm', borderBottom: '1px solid #e2e8f0', paddingBottom: '2mm' }}>
            <div style={{ fontSize: '12pt', fontWeight: 700, color: '#000000', lineHeight: 1.2 }}>
              {payload.brandName}
            </div>
            {(payload.strength || payload.dosageForm) && (
              <div style={{ fontSize: '8.5pt', color: '#334155', marginTop: '1mm' }}>
                {[payload.strength, payload.dosageForm].filter(Boolean).join(' • ')}
              </div>
            )}
          </div>
        )}
        <BarcodeSvgVector spec={spec} barHeight={56} barWidth={2} showDigits fontSize={12} />
        {payload.description && (
          <div dir="rtl" style={{ fontSize: '7.5pt', color: '#475569', marginTop: '1.5mm' }}>
            {payload.description}
          </div>
        )}
      </div>
    </div>
  );
};

interface BarcodeSvgVectorProps {
  spec: GeneratedBarcodeSpec;
  barHeight?: number;
  barWidth?: number;
  showDigits?: boolean;
  fontSize?: number;
  className?: string;
}

export const BarcodeSvgVector: React.FC<BarcodeSvgVectorProps> = ({
  spec,
  barHeight = 46,
  barWidth = 2,
  showDigits = true,
  fontSize = 12,
  className = '',
}) => {
  const qz = spec.quietZoneModules;
  const totalModules = spec.bits.length + qz * 2;
  const svgWidth = totalModules * barWidth;
  const paddingTop = 4;
  const paddingBottom = showDigits ? fontSize + 8 : 4;
  const svgHeight = paddingTop + barHeight + paddingBottom;
  const runs = useMemo(() => extractBarRuns(spec.bits), [spec.bits]);

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${svgWidth} ${svgHeight}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={`Barcode ${spec.encodedValue}`}
      className={`block max-w-full h-auto select-none ${className}`}
      style={{ backgroundColor: '#FFFFFF' }}
    >
      <rect x={0} y={0} width={svgWidth} height={svgHeight} fill="#FFFFFF" />
      {runs.map((r, idx) => (
        <rect
          key={idx}
          x={(qz + r.x) * barWidth}
          y={paddingTop}
          width={r.width * barWidth}
          height={barHeight}
          fill="#000000"
        />
      ))}
      {showDigits && (
        <text
          x={svgWidth / 2}
          y={paddingTop + barHeight + fontSize + 2}
          textAnchor="middle"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
          fontSize={fontSize}
          fontWeight={700}
          letterSpacing="1"
          fill="#000000"
        >
          {spec.encodedValue}
        </text>
      )}
    </svg>
  );
};

export interface RealBarcodeDisplayProps {
  code?: string | null;
  symbology?: BarcodeSymbology | 'AUTO';
  compact?: boolean;
  showActions?: boolean;
  showCodeBelow?: boolean;
  showSymbologyBadge?: boolean;
  brandName?: string;
  strength?: string;
  dosageForm?: string;
  description?: string;
  emptyText?: string;
  className?: string;
}

export const RealBarcodeDisplay: React.FC<RealBarcodeDisplayProps> = ({
  code,
  symbology = 'AUTO',
  compact = false,
  showActions = false,
  showCodeBelow = false,
  showSymbologyBadge = false,
  brandName,
  strength,
  dosageForm,
  description,
  emptyText = 'لا يوجد باركود مسجل لهذا الدواء',
  className = '',
}) => {
  const [zoomOpen, setZoomOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const trimmed = (code || '').trim();
  const spec = useMemo(() => {
    if (!trimmed) return null;
    return generateBarcodeSpec(trimmed, symbology);
  }, [trimmed, symbology]);

  if (!spec) {
    return (
      <div
        className={`rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 px-3 py-2 text-xs text-slate-500 dark:text-slate-400 ${className}`}
      >
        {emptyText}
      </div>
    );
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(spec.inputCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard denial
    }
  };

  const handleDownload = () => {
    downloadBarcodePng(spec.inputCode, spec.symbology, brandName || 'drug-barcode');
  };

  const handlePrintSingle = () => {
    triggerBarcodeLabelPrint({
      mode: 'single',
      code: spec.inputCode,
      symbology: spec.symbology,
      description,
    });
  };

  const handlePrintSticker = () => {
    triggerBarcodeLabelPrint({
      mode: 'sticker',
      code: spec.inputCode,
      symbology: spec.symbology,
      brandName,
      strength,
      dosageForm,
      description,
    });
  };

  return (
    <div className={`space-y-1.5 ${className}`}>
      {/* Pure #FFFFFF quiet-zone plaque immune to dark mode so POS scanners read cleanly */}
      <div className="inline-flex flex-col items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white px-2.5 py-2 shadow-xs max-w-full">
        <div
          className={`${compact ? 'max-w-[175px]' : 'max-w-[260px]'} w-full flex items-center justify-center cursor-pointer`}
          onClick={showActions ? () => setZoomOpen(true) : undefined}
          title={showActions ? 'اضغط لتكبير الباركود للمسح الضوئي' : spec.encodedValue}
        >
          <BarcodeSvgVector
            spec={spec}
            barHeight={compact ? 30 : 46}
            barWidth={2}
            showDigits={!showCodeBelow}
            fontSize={compact ? 11 : 13}
          />
        </div>

        {(showCodeBelow || showSymbologyBadge) && (
          <div className="w-full flex items-center justify-between gap-2 pt-0.5 text-[11px] text-slate-700">
            {showCodeBelow && (
              <span dir="ltr" className="font-mono font-bold text-slate-900 select-all">
                {spec.inputCode}
              </span>
            )}
            {showSymbologyBadge && (
              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                {spec.symbologyLabel}
              </span>
            )}
          </div>
        )}
      </div>

      {spec.warningAr && (
        <div className="flex items-start gap-1.5 text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 rounded-lg px-2 py-1">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{spec.warningAr}</span>
        </div>
      )}

      {showActions && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoomOpen(true)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 transition-colors"
            title="تكبير الباركود للمسح بالكاشير أو الجوال"
          >
            <Maximize2 className="w-3 h-3" />
            تكبير
          </button>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 transition-colors"
            title="نسخ رقم الباركود"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
            {copied ? 'تم النسخ' : 'نسخ'}
          </button>

          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 transition-colors"
            title="تنزيل صورة الباركود PNG بدقة عالية"
          >
            <Download className="w-3 h-3" />
            PNG
          </button>

          <button
            type="button"
            onClick={handlePrintSingle}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 transition-colors"
            title="طباعة الباركود"
          >
            <Printer className="w-3 h-3" />
            طباعة
          </button>

          {brandName && (
            <button
              type="button"
              onClick={handlePrintSticker}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/30 hover:bg-teal-100 dark:hover:bg-teal-900/40 text-[11px] font-semibold text-teal-700 dark:text-teal-300 transition-colors"
              title="طباعة ملصق دوائي بالباركود"
            >
              <Tag className="w-3 h-3" />
              ملصق الدواء
            </button>
          )}
        </div>
      )}

      {/* Zoom Modal for Direct Screen Scanning by POS Laser / Smartphone */}
      {zoomOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 no-print"
          onClick={() => setZoomOpen(false)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-5 space-y-4 text-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h4 className="font-bold text-slate-900 text-sm">
                  {brandName ? `${brandName} — رمز الباركود` : 'عرض الباركود بدقة المسح'}
                </h4>
                <p className="text-xs text-slate-500">
                  {spec.symbologyLabel} • جاهز للقراءة المباشرة بجهاز الكاشير أو الكاميرا
                </p>
              </div>
              <button
                type="button"
                onClick={() => setZoomOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 flex items-center justify-center">
              <BarcodeSvgVector spec={spec} barHeight={86} barWidth={3} showDigits fontSize={17} />
            </div>

            {description && (
              <div className="text-xs text-slate-600 text-center bg-slate-50 rounded-lg px-3 py-2">
                {description}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'تم النسخ' : 'نسخ الرقم'}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700"
              >
                <Download className="w-3.5 h-3.5" />
                تنزيل PNG
              </button>
              <button
                type="button"
                onClick={brandName ? handlePrintSticker : handlePrintSingle}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold"
              >
                <Printer className="w-3.5 h-3.5" />
                {brandName ? 'طباعة ملصق الدواء' : 'طباعة'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

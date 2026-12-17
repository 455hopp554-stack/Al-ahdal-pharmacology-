import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Play,
  RefreshCw,
  Square,
  X,
} from 'lucide-react';
import {
  getCountryMarketByCode,
  getDefaultPriceSourceForCountry,
  getPriceSourcesForCountry,
  isValidSourceForCountry,
  normalizeCountryCode,
} from '../../shared/countryMarkets';
import type { DrugFull } from '../types/pharmacology';
import type {
  DrugOfficialPriceMeta,
  PriceSearchSourceId,
  PriceSourceKind,
} from '../types/smartEntry';
import { updateDrugPriceOnly } from '../db/database';
import {
  getActiveCountryMarketSettings,
  subscribeCountryMarketSettings,
} from '../utils/countryMarketSettings';
import {
  appendPriceHistoryEntry,
  evaluateSafePriceApplication,
  formatPriceTypeLabelAr,
  getDrugSfdaMeta,
  lookupSfdaPriceByBarcodeOrDrug,
  saveDrugSfdaMeta,
} from '../utils/sfdaPriceTracker';

interface BatchSfdaPriceModalProps {
  open: boolean;
  drugs: DrugFull[];
  preselectedIds?: string[];
  initialScope?: 'all' | 'missing_only' | 'selected';
  onClose: () => void;
  onDataChanged?: () => Promise<void>;
}

interface BatchItemReport {
  drugId: string;
  drugName: string;
  previousPrice: string;
  previousCurrency: string;
  foundPrice: string | null;
  currency: string;
  priceUnitMode?: 'pack' | 'unit' | 'unknown';
  priceType: PriceSourceKind;
  sourceName: string;
  sourceUrl: string;
  outcome: 'updated' | 'unchanged' | 'needs_review' | 'not_found' | 'error';
  message: string;
  metaToSave?: DrugOfficialPriceMeta;
  approvedManually?: boolean;
}

export const BatchSfdaPriceModal: React.FC<BatchSfdaPriceModalProps> = ({
  open,
  drugs,
  preselectedIds,
  initialScope,
  onClose,
  onDataChanged,
}) => {
  const hasPreselected = Array.isArray(preselectedIds) && preselectedIds.length > 0;
  const [scope, setScope] = useState<'all' | 'missing_only' | 'selected'>(() =>
    hasPreselected ? 'selected' : initialScope || 'all'
  );
  const [autoUpdateOfficial, setAutoUpdateOfficial] = useState(true);
  const [running, setRunning] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [currentDrugLabel, setCurrentDrugLabel] = useState('');
  const [reports, setReports] = useState<BatchItemReport[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  const [marketSettings, setMarketSettings] = useState(() => getActiveCountryMarketSettings());
  const countryCode = normalizeCountryCode(marketSettings.countryCode);
  const activeCountry = useMemo(() => getCountryMarketByCode(countryCode), [countryCode]);
  const countrySources = useMemo(() => getPriceSourcesForCountry(countryCode), [countryCode]);
  const [selectedSource, setSelectedSource] = useState<PriceSearchSourceId>(() =>
    isValidSourceForCountry(marketSettings.preferredSource, countryCode)
      ? marketSettings.preferredSource
      : getDefaultPriceSourceForCountry(countryCode)
  );

  useEffect(
    () =>
      subscribeCountryMarketSettings(() => {
        const next = getActiveCountryMarketSettings();
        setMarketSettings(next);
        const code = normalizeCountryCode(next.countryCode);
        setSelectedSource(
          isValidSourceForCountry(next.preferredSource, code)
            ? next.preferredSource
            : getDefaultPriceSourceForCountry(code)
        );
      }),
    []
  );

  useEffect(() => {
    if (open) {
      if (preselectedIds && preselectedIds.length > 0) {
        setScope('selected');
      } else if (initialScope) {
        setScope(initialScope);
      }
      setReports([]);
    }
  }, [open, preselectedIds, initialScope]);

  const preselectedSet = useMemo(() => new Set(preselectedIds || []), [preselectedIds]);

  const targetDrugs = useMemo(() => {
    if (scope === 'selected' && preselectedSet.size > 0) {
      return drugs.filter((d) => preselectedSet.has(d.id));
    }
    if (scope === 'missing_only') {
      return drugs.filter((d) => !d.price || !d.price.trim());
    }
    return drugs;
  }, [drugs, scope, preselectedSet]);

  const stats = useMemo(() => {
    let updated = 0;
    let notFound = 0;
    let unchanged = 0;
    let needsReview = 0;
    let errors = 0;
    for (const r of reports) {
      if (r.outcome === 'updated' || r.approvedManually) updated++;
      else if (r.outcome === 'not_found') notFound++;
      else if (r.outcome === 'unchanged') unchanged++;
      else if (r.outcome === 'needs_review') needsReview++;
      else if (r.outcome === 'error') errors++;
    }
    return { updated, notFound, unchanged, needsReview, errors };
  }, [reports]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !running) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, running, onClose]);

  if (!open) return null;

  const handleStart = async () => {
    if (running || targetDrugs.length === 0) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setRunning(true);
    setReports([]);
    setCurrentIndex(0);

    let anySaved = false;
    try {
      for (let i = 0; i < targetDrugs.length; i++) {
        if (ctrl.signal.aborted) break;
        const drug = targetDrugs[i];
        const label = drug.brandName || drug.genericName || 'دواء';
        setCurrentIndex(i + 1);
        setCurrentDrugLabel(label);

        if (
          !drug.barcode?.trim() &&
          !drug.brandName?.trim() &&
          !drug.genericName?.trim() &&
          !drug.registrationNumber?.trim()
        ) {
          setReports((prev) => [
            ...prev,
            {
              drugId: drug.id,
              drugName: label,
              previousPrice: drug.price || '',
              previousCurrency: drug.currency || '',
              foundPrice: null,
              currency: activeCountry.currency,
              priceType: 'none',
              sourceName: '',
              sourceUrl: '',
              outcome: 'not_found',
              message: 'لا يوجد اسم دواء أو باركود أو رقم تسجيل للبحث عنه.',
            },
          ]);
          continue;
        }

        try {
          const prevMeta = await getDrugSfdaMeta(drug.id);
          const res = await lookupSfdaPriceByBarcodeOrDrug({
            countryCode,
            barcode: drug.barcode,
            brandName: drug.brandName,
            genericName: drug.genericName,
            strength: drug.strength,
            dosageForm: drug.dosageForm,
            packSize: drug.packSize,
            manufacturer: drug.manufacturer,
            registrationNumber: drug.registrationNumber,
            source: selectedSource,
            includeCommercialComparison: true,
            forceRefresh: true,
            signal: ctrl.signal,
          });
          if (ctrl.signal.aborted) break;

          const evaluated = evaluateSafePriceApplication({
            currentPrice: drug.price,
            currentCurrency: drug.currency,
            sfdaResult: res,
            previousMeta: prevMeta,
            autoApplyOfficialChange: autoUpdateOfficial,
          });
          await saveDrugSfdaMeta(drug.id, evaluated.nextMeta);

          const appliedCurrency = res.currency || activeCountry.currency;

          if (evaluated.action === 'auto_fill' && evaluated.candidatePriceStr) {
            await updateDrugPriceOnly(drug.id, evaluated.candidatePriceStr, appliedCurrency, {
              sourceName: res.sourceName,
              priceType: evaluated.candidatePriceType,
              sourceUrl: res.sourceUrl,
            });
            anySaved = true;
            setReports((prev) => [
              ...prev,
              {
                drugId: drug.id,
                drugName: label,
                previousPrice: drug.price || '—',
                previousCurrency: drug.currency || '',
                foundPrice: evaluated.candidatePriceStr,
                currency: appliedCurrency,
                priceUnitMode: res.priceUnitMode,
                priceType: evaluated.candidatePriceType,
                sourceName: res.sourceName,
                sourceUrl: res.sourceUrl,
                outcome: 'updated',
                message: `تم تحديث السعر إلى ${evaluated.candidatePriceStr} ${appliedCurrency}${res.priceUnitMode === 'unit' ? ' (سعر الوحدة)' : ''}`,
                metaToSave: evaluated.nextMeta,
              },
            ]);
          } else if (evaluated.action === 'unchanged') {
            setReports((prev) => [
              ...prev,
              {
                drugId: drug.id,
                drugName: label,
                previousPrice: drug.price || '—',
                previousCurrency: drug.currency || '',
                foundPrice: evaluated.candidatePriceStr,
                currency: appliedCurrency,
                priceUnitMode: res.priceUnitMode,
                priceType: evaluated.candidatePriceType,
                sourceName: res.sourceName,
                sourceUrl: res.sourceUrl,
                outcome: 'unchanged',
                message: 'السعر الحالي مطابق تماماً للمصدر الموثوق.',
                metaToSave: evaluated.nextMeta,
              },
            ]);
          } else if (evaluated.action === 'confirm_update' && evaluated.candidatePriceStr) {
            setReports((prev) => [
              ...prev,
              {
                drugId: drug.id,
                drugName: label,
                previousPrice: drug.price || '—',
                previousCurrency: drug.currency || '',
                foundPrice: evaluated.candidatePriceStr,
                currency: appliedCurrency,
                priceUnitMode: res.priceUnitMode,
                priceType: evaluated.candidatePriceType,
                sourceName: res.sourceName,
                sourceUrl: res.sourceUrl,
                outcome: 'needs_review',
                message: `وجد ${formatPriceTypeLabelAr(evaluated.candidatePriceType, countryCode)}: ${evaluated.candidatePriceStr} ${appliedCurrency}${res.priceUnitMode === 'unit' ? ' (سعر الوحدة)' : ''}`,
                metaToSave: evaluated.nextMeta,
              },
            ]);
          } else if (evaluated.action === 'error') {
            setReports((prev) => [
              ...prev,
              {
                drugId: drug.id,
                drugName: label,
                previousPrice: drug.price || '—',
                previousCurrency: drug.currency || '',
                foundPrice: null,
                currency: appliedCurrency,
                priceType: 'none',
                sourceName: res.sourceName,
                sourceUrl: res.sourceUrl,
                outcome: 'error',
                message: res.failureReason || res.message || 'تعذر الاتصال بالمصدر.',
              },
            ]);
          } else {
            setReports((prev) => [
              ...prev,
              {
                drugId: drug.id,
                drugName: label,
                previousPrice: drug.price || '—',
                previousCurrency: drug.currency || '',
                foundPrice: null,
                currency: appliedCurrency,
                priceType: 'none',
                sourceName: res.sourceName,
                sourceUrl: res.sourceUrl,
                outcome: 'not_found',
                message: res.failureReason || 'لم يتم العثور على سعر موثوق',
              },
            ]);
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') break;
          setReports((prev) => [
            ...prev,
            {
              drugId: drug.id,
              drugName: label,
              previousPrice: drug.price || '—',
              previousCurrency: drug.currency || '',
              foundPrice: null,
              currency: activeCountry.currency,
              priceType: 'none',
              sourceName: '',
              sourceUrl: '',
              outcome: 'error',
              message: err instanceof Error ? err.message : 'تعذر الفحص.',
            },
          ]);
        }
      }
    } finally {
      setRunning(false);
      setCurrentDrugLabel('');
      abortRef.current = null;
      if (anySaved && onDataChanged) {
        await onDataChanged();
      }
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    setRunning(false);
  };

  const handleApproveReviewItem = async (item: BatchItemReport) => {
    if (!item.foundPrice) return;
    const nextCurrency = item.currency || activeCountry.currency;
    await updateDrugPriceOnly(item.drugId, item.foundPrice, nextCurrency, {
      sourceName: item.sourceName,
      priceType: item.priceType,
      sourceUrl: item.sourceUrl,
    });
    if (item.metaToSave) {
      const nextMeta = appendPriceHistoryEntry(item.metaToSave, {
        previousPrice: item.previousPrice || '—',
        previousCurrency: item.previousCurrency || undefined,
        newPrice: item.foundPrice,
        currency: nextCurrency,
        countryCode,
        priceUnitMode: item.priceUnitMode || 'pack',
        priceType: item.priceType,
        sourceName: item.sourceName,
        sourceUrl: item.sourceUrl,
        updatedAt: new Date().toISOString(),
      });
      await saveDrugSfdaMeta(item.drugId, {
        ...nextMeta,
        manualOverride: false,
        pendingOfficialPrice: null,
      });
    }
    setReports((prev) =>
      prev.map((r) =>
        r.drugId === item.drugId
          ? {
              ...r,
              outcome: 'updated',
              approvedManually: true,
              message: `تم اعتماد التحديث إلى ${item.foundPrice} ${nextCurrency}`,
            }
          : r
      )
    );
    if (onDataChanged) await onDataChanged();
  };

  const content = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label={`تحديث أسعار الأدوية (${activeCountry.nameAr})`}
      onClick={(e) => {
        if (e.target === e.currentTarget && !running) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-3xl max-h-[90dvh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <RefreshCw className={`w-5 h-5 text-emerald-600 dark:text-emerald-400 ${running ? 'animate-spin' : ''}`} />
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <span>{activeCountry.flag}</span>
                <span>تحديث أسعار الأدوية — سوق {activeCountry.nameAr} ({activeCountry.currency})</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {activeCountry.supportNoteAr}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={onClose}
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              {hasPreselected && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-blue-700 dark:text-blue-300">
                  <input
                    type="radio"
                    name="batchPriceScope"
                    checked={scope === 'selected'}
                    disabled={running}
                    onChange={() => setScope('selected')}
                    className="accent-blue-600"
                  />
                  <span>الأدوية المحددة ({preselectedIds!.length})</span>
                </label>
              )}
              <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-slate-800 dark:text-slate-200">
                <input
                  type="radio"
                  name="batchPriceScope"
                  checked={scope === 'all'}
                  disabled={running}
                  onChange={() => setScope('all')}
                  className="accent-emerald-600"
                />
                <span>جميع الأدوية ({drugs.length})</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-slate-800 dark:text-slate-200">
                <input
                  type="radio"
                  name="batchPriceScope"
                  checked={scope === 'missing_only'}
                  disabled={running}
                  onChange={() => setScope('missing_only')}
                  className="accent-emerald-600"
                />
                <span>
                  الأدوية التي بدون سعر فقط (
                  {drugs.filter((d) => !d.price || !d.price.trim()).length})
                </span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  مصدر البحث في {activeCountry.nameAr}
                </label>
                <select
                  value={selectedSource}
                  disabled={running}
                  onChange={(e) => setSelectedSource(e.target.value as PriceSearchSourceId)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-100"
                >
                  {countrySources.map((src) => (
                    <option key={src.id} value={src.id}>
                      {src.label}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-start gap-2 cursor-pointer text-slate-700 dark:text-slate-300 sm:pt-5">
                <input
                  type="checkbox"
                  checked={autoUpdateOfficial}
                  disabled={running}
                  onChange={(e) => setAutoUpdateOfficial(e.target.checked)}
                  className="mt-0.5 accent-emerald-600"
                />
                <span>
                  اعتماد التسعيرات الرسمية تلقائياً مع حفظ السعر السابق في السجل (الأسعار التجارية تُعرض للمراجعة).
                </span>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {!running ? (
                <button
                  type="button"
                  disabled={targetDrugs.length === 0}
                  onClick={() => void handleStart()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
                >
                  <Play className="w-4 h-4" />
                  <span>بدء تحديث أسعار ({targetDrugs.length}) دواء</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStop}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>إيقاف الفحص</span>
                </button>
              )}
            </div>

            {running && (
              <div className="flex items-center gap-2 text-xs text-sky-700 dark:text-sky-300 font-semibold">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>
                  جاري فحص {currentIndex} من {targetDrugs.length}: {currentDrugLabel}
                </span>
              </div>
            )}
          </div>

          {reports.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800">
                <div className="text-lg font-bold font-mono text-emerald-700 dark:text-emerald-300">
                  {stats.updated}
                </div>
                <div className="text-[11px] font-semibold text-emerald-900 dark:text-emerald-200">
                  تم تحديث أسعارها
                </div>
              </div>
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800">
                <div className="text-lg font-bold font-mono text-rose-700 dark:text-rose-300">
                  {stats.notFound + stats.errors}
                </div>
                <div className="text-[11px] font-semibold text-rose-900 dark:text-rose-200">
                  لم يتم العثور على أسعارها
                </div>
              </div>
              <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/35 border border-sky-200 dark:border-sky-800">
                <div className="text-lg font-bold font-mono text-sky-700 dark:text-sky-300">
                  {stats.unchanged}
                </div>
                <div className="text-[11px] font-semibold text-sky-900 dark:text-sky-200">
                  مطابقة دون تغيير
                </div>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800">
                <div className="text-lg font-bold font-mono text-amber-700 dark:text-amber-300">
                  {stats.needsReview}
                </div>
                <div className="text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                  بانتظار مراجعتك
                </div>
              </div>
            </div>
          )}

          {reports.length > 0 && (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {reports.map((item) => (
                <div
                  key={item.drugId}
                  className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
                      {item.outcome === 'updated' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      ) : item.outcome === 'not_found' || item.outcome === 'error' ? (
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      ) : null}
                      <span>{item.drugName}</span>
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300">
                      السابق:{' '}
                      <span className="font-mono">
                        {item.previousPrice
                          ? `${item.previousPrice} ${item.previousCurrency || ''}`.trim()
                          : '—'}
                      </span>{' '}
                      · {item.message}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {item.outcome === 'needs_review' && item.foundPrice && (
                      <button
                        type="button"
                        onClick={() => void handleApproveReviewItem(item)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
                      >
                        اعتماد ({item.foundPrice} {item.currency})
                      </button>
                    )}
                    {item.sourceUrl && (
                      <a
                        href={item.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-sky-600 dark:text-sky-400 hover:underline"
                      >
                        <span>{item.sourceName || 'المصدر'}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};

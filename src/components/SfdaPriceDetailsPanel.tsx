import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  History,
  Info,
  Loader2,
  Tag,
} from 'lucide-react';
import {
  PRICE_SOURCE_DROPDOWN_OPTIONS,
  type DrugOfficialPriceMeta,
  type PriceSearchSourceId,
  type PriceSourceKind,
} from '../types/smartEntry';
import { formatPriceTypeLabelAr, isSfdaMetaStale } from '../utils/sfdaPriceTracker';

export interface PendingPriceAction {
  price: string;
  originalPrice?: string;
  discountPrice?: string;
  currency: string;
  priceType: PriceSourceKind;
  sourceName: string;
  sourceUrl?: string;
  updatedAt?: string;
}

interface SfdaPriceDetailsPanelProps {
  loading: boolean;
  selectedSource?: PriceSearchSourceId;
  error: string;
  currentPrice: string;
  meta: DrugOfficialPriceMeta | null;
  pendingPrompt: PendingPriceAction | null;
  onAcceptPending: (pending: PendingPriceAction) => void | Promise<void>;
  onDismissPending: () => void;
  onApplyAlternativeOffer?: (offer: {
    price: string;
    originalPrice?: string;
    discountPrice?: string;
    currency: string;
    priceType: PriceSourceKind;
    sourceName: string;
    sourceUrl: string;
    fetchedAt?: string;
  }) => void | Promise<void>;
}

function formatArabicDateTime(iso: string | undefined): string {
  if (!iso) return '—';
  const d = Date.parse(iso);
  if (!Number.isFinite(d)) return iso;
  try {
    return new Date(d).toLocaleString('ar-SA', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

function getSourceOptionLabel(sourceId?: PriceSearchSourceId): string {
  const found = PRICE_SOURCE_DROPDOWN_OPTIONS.find((o) => o.id === sourceId);
  return found?.label || 'هيئة الغذاء والدواء السعودية SFDA';
}

export const SfdaPriceDetailsPanel: React.FC<SfdaPriceDetailsPanelProps> = ({
  loading,
  selectedSource = 'sfda',
  error,
  currentPrice,
  meta,
  pendingPrompt,
  onAcceptPending,
  onDismissPending,
  onApplyAlternativeOffer,
}) => {
  const [showHistory, setShowHistory] = useState(false);
  const [showAudit, setShowAudit] = useState(false);

  const effectivePrice =
    meta?.status === 'official_found'
      ? meta.officialPrice
      : meta?.status === 'commercial_found'
        ? meta.recommendedPrice || meta.officialPrice
        : null;

  const isOfficial = meta?.status === 'official_found' && Boolean(meta?.officialPrice);
  const isCommercial = meta?.status === 'commercial_found' && Boolean(effectivePrice);
  const hasAuditIssues = Boolean(
    meta?.checkedSources?.some((s) => s.status === 'error' || s.status === 'not_found')
  );
  const shouldShowAudit = showAudit || (meta?.selectedSource === 'all' && hasAuditIssues);

  return (
    <div className="space-y-2 mt-1.5">
      {loading && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 text-[11px] font-semibold text-sky-800 dark:text-sky-200">
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span>جاري البحث في {getSourceOptionLabel(selectedSource)}...</span>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-[11px] text-rose-700 dark:text-rose-300">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {meta && (
        <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 space-y-2 text-[11px]">
          {/* Status + Price + Original Pre-Discount Price + Source URL Header */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {isOfficial ? (
                <span className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    السعر المجلوب ({meta.sourceName}): {meta.officialPrice} {meta.currency || 'SAR'}
                  </span>
                </span>
              ) : isCommercial ? (
                <span className="inline-flex items-center gap-1 font-bold text-amber-800 dark:text-amber-300">
                  <Tag className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {meta.sourceName}: {effectivePrice} {meta.currency || 'SAR'}
                  </span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-bold text-slate-600 dark:text-slate-300">
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  <span>{meta.message || 'لم يتم العثور على سعر مطابق'}</span>
                </span>
              )}

              {meta.hasDiscount && meta.originalPrice && (
                <>
                  <span className="font-mono text-[10px] line-through text-slate-400 dark:text-slate-500">
                    {meta.originalPrice} {meta.currency || 'SAR'}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[10px] font-semibold">
                    بعد الخصم
                  </span>
                </>
              )}

              {meta.priceType && meta.priceType !== 'none' && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                    meta.priceType === 'official'
                      ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                      : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  {formatPriceTypeLabelAr(meta.priceType)}
                </span>
              )}
            </div>

            {meta.sourceUrl && (
              <a
                href={meta.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-sky-700 dark:text-sky-400 hover:underline"
              >
                <span>فتح رابط المصدر ({meta.sourceName})</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>

          {/* Failure reason if not_found / error */}
          {(meta.status === 'not_found' || meta.status === 'error') && meta.failureReason && (
            <div className="text-slate-600 dark:text-slate-400">
              السبب: {meta.failureReason}
            </div>
          )}

          {/* Matched Specs (Brand / Strength / Form / Pack Size) */}
          {meta.matchedSpecs && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700 dark:text-slate-300 bg-white/70 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 rounded-lg px-2.5 py-1.5">
              <span className="font-semibold text-slate-500 dark:text-slate-400">بيانات المطابقة:</span>
              {meta.matchedSpecs.brandName && (
                <span>
                  التجاري: <strong dir="ltr">{meta.matchedSpecs.brandName}</strong>
                </span>
              )}
              {meta.matchedSpecs.strength && (
                <span>
                  التركيز: <strong dir="ltr">{meta.matchedSpecs.strength}</strong>
                </span>
              )}
              {meta.matchedSpecs.dosageForm && (
                <span>
                  الشكل: <strong>{meta.matchedSpecs.dosageForm}</strong>
                </span>
              )}
              {meta.matchedSpecs.packSize && (
                <span>
                  العبوة: <strong>{meta.matchedSpecs.packSize}</strong>
                </span>
              )}
              {meta.registrationNumber && (
                <span className="font-mono">
                  التسجيل: <strong>{meta.registrationNumber}</strong>
                </span>
              )}
            </div>
          )}

          {/* Last updated / Last checked metadata */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3 h-3" />
              <span>
                تاريخ ووقت الجلب: {formatArabicDateTime(meta.lastCheckedAt || meta.updatedAt)}
              </span>
              {isSfdaMetaStale(meta) && (
                <span className="text-amber-600 dark:text-amber-400">· قديم نسبياً</span>
              )}
              {meta.aiEngineUsed && <span>· مساعدة ذكية: {meta.aiEngineUsed}</span>}
            </span>

            <div className="flex items-center gap-2.5">
              {meta.checkedSources && meta.checkedSources.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowAudit((v) => !v)}
                  className="text-sky-700 dark:text-sky-400 hover:underline font-medium"
                >
                  {shouldShowAudit
                    ? 'إخفاء حالة المصادر'
                    : `حالة المصادر (${meta.checkedSources.length})`}
                </button>
              )}
              {meta.priceHistory && meta.priceHistory.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowHistory((v) => !v)}
                  className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 hover:underline font-medium"
                >
                  <History className="w-3 h-3" />
                  <span>سجل الأسعار ({meta.priceHistory.length})</span>
                </button>
              )}
            </div>
          </div>

          {/* Multi-Source Offers List (sorted/compared, every offer has explicit Approval + Link) */}
          {meta.pharmacyPrices && meta.pharmacyPrices.length > 0 && (
            <div className="pt-1.5 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
              <div className="font-semibold text-slate-700 dark:text-slate-200">
                الأسعار المسترجعة من المصادر ({meta.pharmacyPrices.length}) — اختر السعر المناسب لاعتماده:
              </div>
              <div className="space-y-1">
                {meta.pharmacyPrices.map((offer, idx) => {
                  const offerOriginal = offer.hasDiscount ? offer.originalPrice : undefined;
                  return (
                    <div
                      key={`${offer.url}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800"
                    >
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {offer.pharmacyName}
                        </span>
                        <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                          {offer.price} {offer.currency || 'SAR'}
                        </span>
                        {offerOriginal && (
                          <>
                            <span className="font-mono text-[10px] line-through text-slate-400">
                              {offerOriginal}
                            </span>
                            <span className="px-1 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[9px] font-semibold">
                              عرض/خصم
                            </span>
                          </>
                        )}
                        <span className="text-[10px] text-slate-500 dark:text-slate-400">
                          (
                          {offer.priceType === 'official'
                            ? 'رسمي'
                            : offer.priceType === 'distributor'
                              ? 'موزع'
                              : 'صيدلية/بيع منشور'}
                          )
                        </span>
                        {(offer.matchedStrength || offer.matchedDosageForm || offer.matchedPackSize) && (
                          <span className="text-[10px] text-slate-500 dark:text-slate-400">
                            ·{' '}
                            {[
                              offer.matchedStrength,
                              offer.matchedDosageForm,
                              offer.matchedPackSize,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {onApplyAlternativeOffer && (
                          <button
                            type="button"
                            onClick={() =>
                              void onApplyAlternativeOffer({
                                price: offer.price,
                                originalPrice: offerOriginal,
                                discountPrice: offer.hasDiscount ? offer.price : undefined,
                                currency: offer.currency || 'SAR',
                                priceType: offer.priceType || 'published_retail',
                                sourceName: offer.pharmacyName,
                                sourceUrl: offer.url,
                                fetchedAt: offer.fetchedAt || offer.updatedAt,
                              })
                            }
                            className="text-[10px] px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                          >
                            اعتماد السعر
                          </button>
                        )}
                        {offer.url && (
                          <a
                            href={offer.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 text-sky-600 dark:text-sky-400 hover:underline"
                          >
                            <span>فتح الرابط</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Audit Trail of Sources Checked (surfaces blocked / unavailable sources clearly) */}
          {shouldShowAudit && meta.checkedSources && meta.checkedSources.length > 0 && (
            <div className="pt-1.5 border-t border-slate-200 dark:border-slate-800 space-y-1 text-[10px]">
              <div className="font-semibold text-slate-600 dark:text-slate-300">
                تقرير فحص المصادر:
              </div>
              {meta.checkedSources.map((src) => (
                <div
                  key={src.id}
                  className="flex items-start justify-between gap-2 text-slate-600 dark:text-slate-400"
                >
                  <span>
                    <strong className="text-slate-800 dark:text-slate-200">{src.nameAr}:</strong>{' '}
                    <span
                      className={
                        src.status === 'matched'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : src.status === 'error'
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-slate-600 dark:text-slate-400'
                      }
                    >
                      {src.noteAr}
                    </span>
                  </span>
                  {src.url && (
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sky-600 dark:text-sky-400 shrink-0 hover:underline"
                    >
                      رابط
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Price Change History */}
          {showHistory && meta.priceHistory && meta.priceHistory.length > 0 && (
            <div className="pt-1.5 border-t border-slate-200 dark:border-slate-800 space-y-1 text-[10px]">
              <div className="font-semibold text-slate-700 dark:text-slate-200">
                سجل الأسعار المعتمدة:
              </div>
              {meta.priceHistory.map((h) => (
                <div
                  key={h.id}
                  className="flex flex-wrap items-center justify-between gap-2 text-slate-600 dark:text-slate-400"
                >
                  <span>
                    <span className="font-mono">{h.previousPrice}</span> ←{' '}
                    <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                      {h.newPrice} {h.currency}
                    </strong>{' '}
                    {h.originalPrice && (
                      <span className="font-mono line-through text-slate-400">
                        ({h.originalPrice})
                      </span>
                    )}{' '}
                    — {h.sourceName}
                  </span>
                  <span>{formatArabicDateTime(h.approvedAt || h.updatedAt)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Mandatory Manual Review & Approval Banner — NEVER auto-saves */}
      {pendingPrompt && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-[11px] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="px-2 py-0.5 rounded bg-amber-200/80 dark:bg-amber-900/60 text-amber-950 dark:text-amber-100 text-[10px] font-bold">
              للمراجعة فقط — لم يتم حفظ أو تعديل السعر بعد
            </span>
            {pendingPrompt.sourceUrl && (
              <a
                href={pendingPrompt.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 hover:underline font-semibold"
              >
                <span>تحقق من صفحة المصدر</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>

          <div className="font-bold text-amber-950 dark:text-amber-100 leading-relaxed">
            السعر المقترح من {pendingPrompt.sourceName}:{' '}
            <span className="font-mono text-emerald-700 dark:text-emerald-300">
              {pendingPrompt.price} {pendingPrompt.currency}
            </span>
            {pendingPrompt.originalPrice && (
              <span className="mr-2 font-normal text-slate-600 dark:text-slate-300">
                (قبل الخصم:{' '}
                <span className="font-mono line-through">{pendingPrompt.originalPrice}</span>)
              </span>
            )}
            <span className="mr-2 font-normal text-slate-700 dark:text-slate-300">
              · السعر المحفوظ حالياً: <span className="font-mono">{currentPrice || '—'}</span>
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void onAcceptPending(pendingPrompt)}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
            >
              اعتماد السعر
            </button>
            <button
              type="button"
              onClick={onDismissPending}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

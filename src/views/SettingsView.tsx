import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  Check,
  CheckCircle2,
  Coins,
  Compass,
  Globe2,
  Info,
  Loader2,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  getCountryMarketByCode,
  getPriceSourcesForCountry,
  searchCountryMarkets,
  type CountryMarketInfo,
  type CountryPriceSourceId,
} from '../../shared/countryMarkets';
import { suggestCountryByUserConsent, type SuggestedCountryResult } from '../utils/countryGeolocation';
import {
  getActiveCountryMarketSettings,
  saveCountryMarketSettings,
  subscribeCountryMarketSettings,
  type CountryMarketSettings,
  type PriceUpdateScheduleFrequency,
  type PriceUpdateScheduleTarget,
} from '../utils/countryMarketSettings';
import { clearClientPriceLookupCache } from '../utils/sfdaPriceTracker';
import { BarcodeAudioSettingsCard } from '../components/BarcodeAudioSettingsCard';

interface SettingsViewProps {
  userLabel?: string;
  userUid?: string | null;
  drugsCount: number;
  missingPriceCount: number;
  onOpenBatchPriceUpdate: (mode: 'all' | 'missing_only') => void;
  onOpenDrugsSearch: () => void;
}

const REGION_LABELS: Record<'all' | CountryMarketInfo['region'], string> = {
  all: 'الكل',
  arab: 'الدول العربية',
  americas: 'الأمريكتان',
  europe: 'أوروبا',
  asia: 'آسيا',
  africa: 'أفريقيا',
  oceania: 'أوقيانوسيا',
};

export const SettingsView: React.FC<SettingsViewProps> = ({
  userLabel,
  userUid,
  drugsCount,
  missingPriceCount,
  onOpenBatchPriceUpdate,
  onOpenDrugsSearch,
}) => {
  const [settings, setSettings] = useState<CountryMarketSettings>(() =>
    getActiveCountryMarketSettings()
  );
  const [countryQuery, setCountryQuery] = useState('');
  const [regionFilter, setRegionFilter] = useState<'all' | CountryMarketInfo['region']>('all');
  const [geoBusy, setGeoBusy] = useState(false);
  const [geoError, setGeoError] = useState('');
  const [geoSuggestion, setGeoSuggestion] = useState<SuggestedCountryResult | null>(null);
  const [savedNotice, setSavedNotice] = useState('');

  useEffect(() => {
    setSettings(getActiveCountryMarketSettings());
    return subscribeCountryMarketSettings(() => {
      setSettings(getActiveCountryMarketSettings());
    });
  }, [userUid]);

  const activeCountry = useMemo(
    () => getCountryMarketByCode(settings.countryCode),
    [settings.countryCode]
  );

  const countrySources = useMemo(
    () => getPriceSourcesForCountry(settings.countryCode),
    [settings.countryCode]
  );

  const filteredCountries = useMemo(() => {
    const base = searchCountryMarkets(countryQuery);
    if (regionFilter === 'all') return base;
    return base.filter((c) => c.region === regionFilter);
  }, [countryQuery, regionFilter]);

  const showSavedToast = (msg: string) => {
    setSavedNotice(msg);
    window.setTimeout(() => {
      setSavedNotice((cur) => (cur === msg ? '' : cur));
    }, 3200);
  };

  const handleSelectCountry = async (country: CountryMarketInfo) => {
    clearClientPriceLookupCache();
    const updated = await saveCountryMarketSettings({
      countryCode: country.code,
      countryConfirmedByUser: true,
    });
    setSettings(updated);
    setGeoSuggestion(null);
    showSavedToast(`تم اعتماد سوق ${country.nameAr} (${country.currency}) لهذا المستخدم على هذا الجهاز.`);
  };

  const handleSelectSource = async (sourceId: CountryPriceSourceId) => {
    clearClientPriceLookupCache();
    const updated = await saveCountryMarketSettings({ preferredSource: sourceId });
    setSettings(updated);
    showSavedToast('تم تحديث مصدر التسعير الافتراضي.');
  };

  const handleScheduleChange = async (
    patch: Partial<{
      scheduleFrequency: PriceUpdateScheduleFrequency;
      scheduleTarget: PriceUpdateScheduleTarget;
      showConvertedEquivalent: boolean;
    }>
  ) => {
    const updated = await saveCountryMarketSettings(patch);
    setSettings(updated);
    showSavedToast('تم حفظ إعدادات التحديث والعملة.');
  };

  const handleSuggestByLocation = async () => {
    setGeoBusy(true);
    setGeoError('');
    setGeoSuggestion(null);
    try {
      const result = await suggestCountryByUserConsent();
      setGeoSuggestion(result);
    } catch (err) {
      setGeoError(
        err instanceof Error ? err.message : 'تعذر تحديد الموقع أو تم رفض إذن المتصفح.'
      );
    } finally {
      setGeoBusy(false);
    }
  };

  return (
    <div className="space-y-5" dir="rtl">
      {/* Page Header */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center text-blue-600 dark:text-blue-300">
              <Settings className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900 dark:text-white">
                الإعدادات — الدولة والسوق الدوائي
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                إعداد دولة العمل والسوق الدوائي ومصادر الأسعار الحقيقية بشكل مستقل لهذا الجهاز والحساب
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenDrugsSearch}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              عرض الأدوية ({drugsCount})
            </button>
            <button
              type="button"
              onClick={() => onOpenBatchPriceUpdate(missingPriceCount > 0 ? 'missing_only' : 'all')}
              className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>تحديث الأسعار الآن</span>
            </button>
          </div>
        </div>

        {savedNotice && (
          <div className="mt-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>{savedNotice}</span>
          </div>
        )}
      </div>

      {/* Section 1: Active Country & Market */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Globe2 className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                الدولة والسوق الدوائي
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                تُجلب الأسعار وفق السوق الفعلي للدولة المختارة وبعملتها الرسمية دون تحويلات وهمية
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSuggestByLocation}
            disabled={geoBusy}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition-colors disabled:opacity-60"
          >
            {geoBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Compass className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            )}
            <span>اقتراح الدولة تلقائياً بالموقع</span>
          </button>
        </div>

        {/* Location Suggestion Confirmation Banner */}
        {geoSuggestion && (
          <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs text-blue-900 dark:text-blue-100">
              <span className="text-xl leading-none">{geoSuggestion.country.flag}</span>
              <div>
                <p className="font-semibold">{geoSuggestion.detailAr}</p>
                <p className="text-[11px] text-blue-700 dark:text-blue-300 mt-0.5">
                  العملة الرسمية: {geoSuggestion.country.currencyNameAr} ({geoSuggestion.country.currency}) — لن يتغير اختيارك إلا بعد التأكيد
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleSelectCountry(geoSuggestion.country)}
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1"
              >
                <Check className="w-3.5 h-3.5" />
                <span>تأكيد واعتماد الدولة</span>
              </button>
              <button
                type="button"
                onClick={() => setGeoSuggestion(null)}
                className="px-2.5 py-1.5 rounded-lg border border-blue-300 dark:border-blue-700 text-xs text-blue-800 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/40"
              >
                تجاهل
              </button>
            </div>
          </div>
        )}

        {geoError && (
          <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
            <span>{geoError}</span>
            <button type="button" onClick={() => setGeoError('')} className="p-0.5">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Active Market Summary Card */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/50 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="text-3xl leading-none" aria-hidden="true">
                {activeCountry.flag}
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold text-slate-900 dark:text-white">
                    {activeCountry.nameAr}
                  </span>
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400" dir="ltr">
                    {activeCountry.nameEn} ({activeCountry.code})
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  العملة المحلية: <span className="font-semibold">{activeCountry.currencyNameAr}</span>{' '}
                  <span dir="ltr" className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                    {activeCountry.currency} · {activeCountry.currencySymbolAr}
                  </span>
                </p>
              </div>
            </div>

            <div className="text-left">
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                  activeCountry.supportTier === 'verified_direct'
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    : activeCountry.supportTier === 'web_assisted'
                      ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {activeCountry.supportTier === 'verified_direct'
                  ? 'مصادر محلية مباشرة ومختبرة'
                  : activeCountry.supportTier === 'web_assisted'
                    ? 'مصدر ويب محدود (بدون بوابة رسمية مفتوحة)'
                    : 'تحديث يدوي بعملة الدولة'}
              </span>
            </div>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed flex items-start gap-1.5">
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-400" />
            <span>{activeCountry.supportNoteAr}</span>
          </p>

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            نطاق الحفظ: <span className="font-semibold text-slate-700 dark:text-slate-300">{userLabel || 'المستخدم المحلي على هذا الجهاز'}</span> — محفوظ محلياً لهذا الجهاز ولا يُفرض على الأجهزة الأخرى.
          </p>
        </div>

        {/* Search & Country Grid */}
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={countryQuery}
                onChange={(e) => setCountryQuery(e.target.value)}
                placeholder="ابحث عن الدولة بالعربية أو الإنجليزية أو رمز العملة (مثل السعودية، الإمارات، مصر، الكويت، USA، EGP)..."
                className="w-full pr-9 pl-8 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              />
              {countryQuery && (
                <button
                  type="button"
                  onClick={() => setCountryQuery('')}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  aria-label="مسح البحث"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(Object.keys(REGION_LABELS) as Array<'all' | CountryMarketInfo['region']>).map((reg) => (
              <button
                key={reg}
                type="button"
                onClick={() => setRegionFilter(reg)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                  regionFilter === reg
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {REGION_LABELS[reg]}
              </button>
            ))}
          </div>

          <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
            {filteredCountries.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                لا توجد دولة مطابقة لعبارة البحث.
              </div>
            ) : (
              filteredCountries.map((country) => {
                const selected = country.code === activeCountry.code;
                return (
                  <button
                    key={country.code}
                    type="button"
                    onClick={() => handleSelectCountry(country)}
                    className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-right transition-colors ${
                      selected
                        ? 'bg-blue-50/90 dark:bg-blue-950/50'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-xl leading-none shrink-0" aria-hidden="true">
                        {country.flag}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {country.nameAr}
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400" dir="ltr">
                            {country.nameEn}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2">
                          <span>{country.currencyNameAr}</span>
                          {country.supportTier === 'verified_direct' && (
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                              · أسعار مباشرة مختبرة
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        dir="ltr"
                        className="font-mono text-[11px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                      >
                        {country.currency}
                      </span>
                      {selected && (
                        <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </section>

      {/* Section 2: Market Price Sources & Currency Display */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              مصدر الأسعار الافتراضي في {activeCountry.nameAr}
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            المصادر التالية مخصصة للسوق الدوائي في {activeCountry.nameAr} بعملة {activeCountry.currency}:
          </p>

          <div className="space-y-2">
            {countrySources.map((src) => {
              const active = settings.preferredSource === src.id;
              return (
                <label
                  key={src.id}
                  className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                    active
                      ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <input
                    type="radio"
                    name="default-country-price-source"
                    checked={active}
                    onChange={() => handleSelectSource(src.id)}
                    className="mt-0.5 accent-blue-600"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {src.label}
                      </span>
                      {src.isOfficial && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-semibold">
                          رسمي
                        </span>
                      )}
                      {src.verifiedDirect && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-medium">
                          مباشر
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {src.description}
                    </p>
                  </div>
                </label>
              );
            })}
          </div>
        </section>

        {/* Section 3: Currency Transparency & Schedule */}
        <div className="space-y-5">
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-3">
            <div className="flex items-center gap-2">
              <Coins className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                العملة والتحويل الشفاف الاختياري
              </h2>
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.showConvertedEquivalent}
                onChange={(e) =>
                  handleScheduleChange({ showConvertedEquivalent: e.target.checked })
                }
                className="mt-0.5 accent-blue-600"
              />
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  عرض المعادل التقريبي بعملة الدولة المختارة ({activeCountry.currency})
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  عند حفظ دواء بعملة أخرى (مثلاً SAR بينما السوق الحالي EGP)، يظل السعر المحفوظ بعملته الحقيقية دون تعديل، ويُعرض بجانبه السعر المكافئ مع سعر الصرف ومصدره وتاريخه بشكل صريح.
                </p>
              </div>
            </label>
          </section>

          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-3">
            <div className="flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                جدولة فحص الأسعار التلقائي في الخلفية
              </h2>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              يعمل فقط عند توفر الاتصال بالإنترنت وفي أوقات الخمول دون إعاقة التصفح أو البحث.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  تكرار الفحص التلقائي
                </label>
                <select
                  value={settings.scheduleFrequency}
                  onChange={(e) =>
                    handleScheduleChange({
                      scheduleFrequency: e.target.value as PriceUpdateScheduleFrequency,
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-100"
                >
                  <option value="off">إيقاف (تحديث يدوي فقط)</option>
                  <option value="daily">يومي (كل 24 ساعة)</option>
                  <option value="weekly">أسبوعي (كل 7 أيام)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  نطاق الجدولة
                </label>
                <select
                  value={settings.scheduleTarget}
                  onChange={(e) =>
                    handleScheduleChange({
                      scheduleTarget: e.target.value as PriceUpdateScheduleTarget,
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-100"
                >
                  <option value="missing_only">
                    الأدوية التي ينقصها سعر ({missingPriceCount})
                  </option>
                  <option value="all">جميع الأدوية ({drugsCount})</option>
                </select>
              </div>
            </div>

            {settings.lastScheduledRunAt && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300">
                <div>
                  آخر تشغيل مجدول:{' '}
                  <span dir="ltr" className="font-mono">
                    {new Date(settings.lastScheduledRunAt).toLocaleString('en-GB')}
                  </span>
                </div>
                {settings.lastScheduledSummaryAr && (
                  <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                    {settings.lastScheduledSummaryAr}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => onOpenBatchPriceUpdate('missing_only')}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                فحص النواقص ({missingPriceCount})
              </button>
              <button
                type="button"
                onClick={() => onOpenBatchPriceUpdate('all')}
                className="px-3 py-2 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-xs font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50"
              >
                تحديث كافة الأدوية ({drugsCount})
              </button>
            </div>
          </section>

          <BarcodeAudioSettingsCard />
        </div>
      </div>
    </div>
  );
};

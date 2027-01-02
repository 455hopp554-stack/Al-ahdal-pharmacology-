import React, { useMemo } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  BarChart3,
  Barcode,
  BookOpen,
  Building2,
  CalendarClock,
  ClipboardList,
  Clock,
  FileText,
  FolderPlus,
  Heart,
  Pill,
  Plus,
  Repeat,
  Search,
  ShieldAlert,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { Category, DrugFull, RecentlyViewedRecord } from '../types/pharmacology';
import { buildCategoryTree } from '../utils/categoriesTree';
import { sortDrugsMarketAvailableFirst } from '../utils/drugSorting';
import { DrugCard } from '../components/DrugCard';
import { CategoryIcon } from '../components/CategoryIcon';
import { CategoryDirectDrugsList } from '../components/CategoryDirectDrugsList';
import { MultiCategoryStarBadge } from '../components/MultiCategoryStarBadge';
import { BarcodeCartIcon } from '../components/BarcodeCartIcon';

interface HomeViewProps {
  categories: Category[];
  drugs: DrugFull[];
  recentlyViewed: RecentlyViewedRecord[];
  compareIds: string[];
  onAddCategory: () => void;
  onAddDrug: () => void;
  onOpenSmartEntry?: () => void;
  onOpenScanner: () => void;
  onOpenBackup: () => void;
  onOpenCategories: (categoryId?: string) => void;
  onOpenDrugsSearch: (initialQuery?: string) => void;
  onOpenDrugDetail: (drugId: string) => void;
  onOpenFullSheet?: (drugId: string) => void;
  onOpenFavorites: () => void;
  onOpenDashboard?: () => void;
  onOpenAlternatives?: () => void;
  onOpenCompanies?: () => void;
  onOpenInteractions?: () => void;
  onOpenExpiry?: () => void;
  onOpenReferences?: () => void;
  onToggleFavorite: (drugId: string) => void;
  onToggleCompare: (drugId: string) => void;
  onToggleMarketAvailable?: (drugId: string) => void;
  onOpenEmergencyPos?: () => void;
  onOpenEmergencySalesLog?: () => void;
  emergencyTodayCount?: number;
  emergencyPendingCount?: number;
}

const HomeViewInner: React.FC<HomeViewProps> = ({
  categories,
  drugs,
  recentlyViewed,
  compareIds,
  onAddCategory,
  onAddDrug,
  onOpenSmartEntry,
  onOpenScanner,
  onOpenBackup,
  onOpenCategories,
  onOpenDrugsSearch,
  onOpenDrugDetail,
  onOpenFullSheet,
  onOpenFavorites,
  onOpenDashboard,
  onOpenAlternatives,
  onOpenCompanies,
  onOpenInteractions,
  onOpenExpiry,
  onOpenReferences,
  onToggleFavorite,
  onToggleCompare,
  onToggleMarketAvailable,
  onOpenEmergencyPos,
  onOpenEmergencySalesLog,
  emergencyTodayCount = 0,
  emergencyPendingCount = 0,
}) => {
  const compareIdSet = useMemo(() => new Set(compareIds), [compareIds]);
  const tree = useMemo(() => buildCategoryTree(categories, drugs), [categories, drugs]);
  const recentDrugs = useMemo(() => drugs.slice(0, 8), [drugs]);
  const favoriteDrugs = useMemo(
    () => sortDrugsMarketAvailableFirst(drugs.filter((d) => d.isFavorite)).slice(0, 8),
    [drugs]
  );

  const viewedDrugs = useMemo(() => {
    const drugMap = new Map(drugs.map((d) => [d.id, d]));
    return recentlyViewed
      .map((r) => drugMap.get(r.drugId))
      .filter((d): d is DrugFull => Boolean(d))
      .slice(0, 6);
  }, [drugs, recentlyViewed]);

  const { uniqueActiveIngredients, totalImages } = useMemo(() => {
    const ingSet = new Set<string>();
    let imgCount = 0;
    for (let i = 0; i < drugs.length; i++) {
      const d = drugs[i];
      if (Array.isArray(d.images)) imgCount += d.images.length;
      if (Array.isArray(d.ingredients)) {
        for (let j = 0; j < d.ingredients.length; j++) {
          const norm = d.ingredients[j]?.normalizedName;
          if (norm) ingSet.add(norm);
        }
      }
    }
    return { uniqueActiveIngredients: ingSet.size, totalImages: imgCount };
  }, [drugs]);

  const isEmpty = categories.length === 0 && drugs.length === 0;

  return (
    <div className="space-y-8">
      {/* Header / Quick Launch Section */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-8">
        <div className="flex flex-col items-center gap-4 sm:gap-5">
          <div className="w-full flex flex-col items-center gap-3.5 sm:gap-4 min-w-0">
            <h1 className="w-full max-w-2xl rounded-2xl bg-gradient-to-l from-[#E4EAF3] to-[#D6DFEC] dark:from-slate-800/90 dark:to-slate-800/70 border border-slate-200/80 dark:border-slate-700/70 px-5 sm:px-8 py-3 sm:py-4 flex items-center justify-center gap-3 sm:gap-4 text-center shadow-xs">
              <span className="text-xl sm:text-3xl font-extrabold text-slate-900 dark:text-white leading-snug break-words">
                الموسوعة الدوائية الشخصية
              </span>
              <span
                aria-hidden="true"
                className="h-7 sm:h-8 w-px bg-slate-500/50 dark:bg-slate-500 shrink-0"
              />
              <BookOpen
                className="w-7 h-7 sm:w-8 sm:h-8 text-[#0277C2] dark:text-sky-400 shrink-0"
                strokeWidth={2.2}
                aria-hidden="true"
              />
            </h1>
            <p className="max-w-xl text-center text-sm sm:text-base text-slate-700 dark:text-slate-300 leading-relaxed text-balance">
              نظم التصنيفات الدوائية بشكل هرمي غير محدود، وثّق الأدوية بصورها وتداخلاتها وملاحظاتك الصيدلانية، واستفد من نظام البدائل الذكي دون اتصال بالإنترنت.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 min-w-0 w-full">
            <button
              type="button"
              onClick={onAddCategory}
              className="flex items-center gap-2 px-3.5 sm:px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs sm:text-sm font-semibold transition-colors sm:whitespace-nowrap"
            >
              <FolderPlus className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              <span>إضافة تصنيف رئيسي</span>
            </button>

            <button
              type="button"
              onClick={onAddDrug}
              className="flex items-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-semibold transition-colors sm:whitespace-nowrap"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>إضافة دواء</span>
            </button>

            {onOpenSmartEntry && (
              <button
                type="button"
                onClick={onOpenSmartEntry}
                className="flex items-center gap-2 px-3.5 sm:px-4 py-2.5 rounded-xl border border-indigo-500/30 dark:border-indigo-400/30 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-800 dark:text-indigo-300 hover:bg-indigo-100/70 dark:hover:bg-indigo-900/40 text-xs sm:text-sm font-semibold transition-colors sm:whitespace-nowrap"
              >
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>الإدخال الذكي بالذكاء الاصطناعي</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenScanner}
              className="flex items-center gap-2 px-3.5 sm:px-4 py-2.5 rounded-xl border border-emerald-600/30 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/40 text-xs sm:text-sm font-medium transition-colors sm:whitespace-nowrap"
            >
              <Barcode className="w-4 h-4 shrink-0" />
              <span>مسح باركود دواء</span>
            </button>
          </div>
        </div>

        {/* Statistics Row */}
        <div className="mt-7 pt-6 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800/80">
            <div className="text-xs text-slate-500 dark:text-slate-400">التصنيفات الدوائية</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {categories.length}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800/80">
            <div className="text-xs text-slate-500 dark:text-slate-400">الأدوية المسجلة</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-sky-700 dark:text-sky-400">
              {drugs.length}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800/80">
            <div className="text-xs text-slate-500 dark:text-slate-400">المواد الفعالة</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {uniqueActiveIngredients}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800/80">
            <div className="text-xs text-slate-500 dark:text-slate-400">المفضلة · الصور</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {favoriteDrugs.length}
              <span className="text-sm font-normal text-slate-400 mx-1.5">/</span>
              <span className="text-base font-semibold text-slate-600 dark:text-slate-300">
                {totalImages}
              </span>
            </div>
          </div>
        </div>

        {/* Pharmacology 2.0 Quick Modules */}
        {(onOpenDashboard || onOpenAlternatives || onOpenCompanies || onOpenInteractions || onOpenExpiry || onOpenReferences) && (
          <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
            {onOpenCompanies && (
              <button
                type="button"
                onClick={onOpenCompanies}
                className="flex items-center gap-2.5 p-3 rounded-xl border border-sky-200 dark:border-sky-800/70 hover:border-sky-500 text-right bg-sky-50/50 dark:bg-sky-950/30 transition-colors"
              >
                <Building2 className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    شركات الأدوية
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    تصفّح حسب المصنّع
                  </div>
                </div>
              </button>
            )}
            {onOpenAlternatives && (
              <button
                type="button"
                onClick={onOpenAlternatives}
                className="flex items-center gap-2.5 p-3 rounded-xl border border-emerald-200 dark:border-emerald-800/70 hover:border-emerald-500 text-right bg-emerald-50/50 dark:bg-emerald-950/30 transition-colors"
              >
                <Repeat className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    البدائل
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    الأرخص بالعلمي والتركيز
                  </div>
                </div>
              </button>
            )}
            {onOpenDashboard && (
              <button
                type="button"
                onClick={onOpenDashboard}
                className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-sky-500 text-right bg-slate-50/50 dark:bg-slate-950/40 transition-colors"
              >
                <BarChart3 className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    لوحة الإحصائيات
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">جودة البيانات والتنبيهات</div>
                </div>
              </button>
            )}
            {onOpenInteractions && (
              <button
                type="button"
                onClick={onOpenInteractions}
                className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-sky-500 text-right bg-slate-50/50 dark:bg-slate-950/40 transition-colors"
              >
                <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    فاحص التداخلات
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">محلي + FDA الرسمي</div>
                </div>
              </button>
            )}
            {onOpenExpiry && (
              <button
                type="button"
                onClick={onOpenExpiry}
                className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-sky-500 text-right bg-slate-50/50 dark:bg-slate-950/40 transition-colors"
              >
                <CalendarClock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    الصلاحيات والتشغيلات
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">تتبع الانتهاء والإتلاف</div>
                </div>
              </button>
            )}
            {onOpenReferences && (
              <button
                type="button"
                onClick={onOpenReferences}
                className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-sky-500 text-right bg-slate-50/50 dark:bg-slate-950/40 transition-colors"
              >
                <BookOpen className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    المراجع الطبية
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">FDA · DailyMed · EMA</div>
                </div>
              </button>
            )}
          </div>
        )}
      </section>

      {/* Independent Emergency Contingency Cashier Card */}
      {onOpenEmergencyPos && (
        <section
          aria-label="تسجيل المبيعات وقت الطوارئ"
          className="bg-white dark:bg-slate-900 border border-amber-300/80 dark:border-amber-800/70 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs"
        >
          <button
            type="button"
            onClick={onOpenEmergencyPos}
            className="flex items-center gap-3.5 text-right group min-w-0 flex-1 focus:outline-none"
          >
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700/80 flex items-center justify-center text-amber-700 dark:text-amber-300 shrink-0 group-hover:scale-[1.03] transition-transform">
              <BarcodeCartIcon className="w-7 h-7 sm:w-8 sm:h-8" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white group-hover:text-amber-700 dark:group-hover:text-amber-300 transition-colors">
                  تسجيل المبيعات وقت الطوارئ
                </h2>
                {emergencyTodayCount > 0 && (
                  <span className="px-2 py-0.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[11px] font-bold font-mono tabular-nums">
                    اليوم: {emergencyTodayCount} فاتورة
                  </span>
                )}
                {emergencyPendingCount > 0 && (
                  <span className="px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[11px] font-bold font-mono tabular-nums">
                    بانتظار تيتان: {emergencyPendingCount} صنف
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                نظام كاشير احتياطي سريع يعمل بالكامل بدون إنترنت عند تعطل نظام تيتان أو انقطاع الشبكة أو الكهرباء، مع حفظ فوري وتصدير ومراجعة كاملة.
              </p>
            </div>
          </button>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenEmergencyPos}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-bold transition-colors whitespace-nowrap"
            >
              <BarcodeCartIcon className="w-4 h-4 shrink-0" />
              <span>فتح شاشة الكاشير</span>
            </button>
            {onOpenEmergencySalesLog && (
              <button
                type="button"
                onClick={onOpenEmergencySalesLog}
                className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
              >
                <ClipboardList className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                <span>سجل مبيعات الطوارئ</span>
              </button>
            )}
          </div>
        </section>
      )}

      {/* First-launch Empty State */}
      {isEmpty ? (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 sm:p-12 text-center">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800/60 flex items-center justify-center text-sky-600 dark:text-sky-400 mb-5">
            <Pill className="w-7 h-7" />
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            قاعدة البيانات فارغة وجاهزة للبدء
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 max-w-lg mx-auto leading-relaxed">
            تم تصميم الموسوعة لتبدأ فارغة تماماً دون أي بيانات تجريبية مفروضة. يمكنك إنشاء شجرة التصنيفات الخاصة بك، أو إضافة أول دواء مباشرة، أو استيراد نسخة احتياطية سابقة.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onAddCategory}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold"
            >
              <FolderPlus className="w-4 h-4" />
              <span>إنشاء أول تصنيف رئيسي</span>
            </button>
            <button
              type="button"
              onClick={onAddDrug}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة أول دواء</span>
            </button>
            {onOpenSmartEntry && (
              <button
                type="button"
                onClick={onOpenSmartEntry}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-indigo-500/30 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-800 dark:text-indigo-300 hover:bg-indigo-100/70 text-sm font-semibold"
              >
                <Sparkles className="w-4 h-4" />
                <span>الإدخال الذكي بالذكاء الاصطناعي</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenBackup}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Upload className="w-4 h-4" />
              <span>استعادة نسخة احتياطية</span>
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* Root Categories Section */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  التصنيفات الدوائية
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  اضغط على أي تصنيف لاستعراض التصنيفات الفرعية والأدوية المرتبطة به
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onAddCategory}
                  className="text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline px-2 py-1"
                >
                  + تصنيف جديد
                </button>
                <button
                  type="button"
                  onClick={() => onOpenCategories()}
                  className="flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                >
                  <span>إدارة الشجرة</span>
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {tree.length === 0 ? (
              <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-500 dark:text-slate-400 flex items-center justify-between">
                <span>لم تقم بإضافة تصنيفات دوائية بعد.</span>
                <button
                  type="button"
                  onClick={onAddCategory}
                  className="px-3.5 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-semibold"
                >
                  إضافة تصنيف رئيسي
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 items-start">
                {tree.map((node) => (
                  <div
                    key={node.category.id}
                    className="text-right p-4 h-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-sky-500/60 dark:hover:border-sky-400/50 transition-colors flex flex-col justify-between gap-3 min-w-0"
                  >
                    <div className="w-full flex items-start justify-between gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpenCategories(node.category.id)}
                        className="text-right flex-1 flex items-start justify-between gap-2.5 min-w-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded-lg"
                      >
                        <div className="min-w-0 flex-1 text-right">
                          <h3
                            dir="auto"
                            className="text-base font-semibold text-slate-900 dark:text-white leading-snug whitespace-normal break-words [overflow-wrap:anywhere]"
                          >
                            {node.category.nameAr}
                          </h3>
                          {node.category.nameEn && (
                            <div
                              className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed whitespace-normal break-words [overflow-wrap:anywhere]"
                              dir="ltr"
                              style={{ textAlign: 'right' }}
                            >
                              {node.category.nameEn}
                            </div>
                          )}
                        </div>
                        <CategoryIcon
                          name={node.category.icon}
                          className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5"
                        />
                      </button>
                      <MultiCategoryStarBadge
                        mode="category"
                        categoryId={node.category.id}
                        categories={categories}
                        onOpenCategory={onOpenCategories}
                        className="mt-0.5"
                      />
                    </div>

                    <CategoryDirectDrugsList
                      categoryId={node.category.id}
                      drugs={drugs}
                      categories={categories}
                      onOpenDrug={onOpenDrugDetail}
                      onOpenCategory={onOpenCategories}
                      className="pt-2 border-t border-slate-100 dark:border-slate-800"
                    />

                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums w-full">
                      <span>{node.totalDrugCount} دواء</span>
                      <span aria-hidden="true">·</span>
                      <span>{node.children.length} تصنيف فرعي</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Recently Added Drugs */}
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  الأدوية المضافة حديثاً
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  أحدث الإضافات في موسوعتك الدوائية
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenDrugsSearch('')}
                className="flex items-center gap-1 text-xs font-medium text-sky-700 dark:text-sky-400 hover:underline"
              >
                <Search className="w-3.5 h-3.5" />
                <span>عرض جميع الأدوية ({drugs.length})</span>
              </button>
            </div>

            {recentDrugs.length === 0 ? (
              <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-500 dark:text-slate-400 flex items-center justify-between">
                <span>لا توجد أدوية مضافة حتى الآن.</span>
                <button
                  type="button"
                  onClick={onAddDrug}
                  className="px-3.5 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-semibold"
                >
                  + إضافة دواء
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {recentDrugs.map((drug) => (
                  <DrugCard
                    key={drug.id}
                    drug={drug}
                    categories={categories}
                    isCompared={compareIdSet.has(drug.id)}
                    onOpen={onOpenDrugDetail}
                    onOpenFullSheet={onOpenFullSheet}
                    onToggleFavorite={onToggleFavorite}
                    onToggleCompare={onToggleCompare}
                    onToggleMarketAvailable={onToggleMarketAvailable}
                    allDrugs={drugs}
                    onOpenCategory={onOpenCategories}
                  />
                ))}
              </div>
            )}
          </section>

          {/* Favorite Drugs */}
          {favoriteDrugs.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  <Heart className="w-5 h-5 text-rose-500 fill-current" />
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    الأدوية المفضلة
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={onOpenFavorites}
                  className="flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                >
                  <span>عرض القائمة الكاملة</span>
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {favoriteDrugs.map((drug) => (
                  <DrugCard
                    key={drug.id}
                    drug={drug}
                    categories={categories}
                    isCompared={compareIdSet.has(drug.id)}
                    onOpen={onOpenDrugDetail}
                    onOpenFullSheet={onOpenFullSheet}
                    onToggleFavorite={onToggleFavorite}
                    onToggleCompare={onToggleCompare}
                    onToggleMarketAvailable={onToggleMarketAvailable}
                    allDrugs={drugs}
                    onOpenCategory={onOpenCategories}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Recently Viewed Drugs */}
          {viewedDrugs.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-slate-500" />
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  آخر الأدوية التي تمت مشاهدتها
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {viewedDrugs.map((drug) => (
                  <div
                    key={drug.id}
                    className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-sky-500/60 transition-colors flex items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                      <div className="flex items-center gap-1 min-w-0">
                        <button
                          type="button"
                          onClick={() => onOpenDrugDetail(drug.id)}
                          className="text-right min-w-0 flex-1 flex items-center gap-1.5 cursor-pointer"
                        >
                          <span
                            className={`text-sm font-semibold truncate rounded ${
                              drug.isMarketAvailable
                                ? 'bg-yellow-200 dark:bg-yellow-400/35 text-slate-950 dark:text-yellow-100 px-1.5 py-0.5'
                                : 'text-slate-900 dark:text-white'
                            }`}
                          >
                            {drug.brandName || drug.genericName}
                          </span>
                          {drug.isMarketAvailable && (
                            <span
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-yellow-100 dark:bg-yellow-500/25 text-amber-900 dark:text-yellow-200 text-[10px] font-semibold shrink-0"
                              title="متوفر في السوق"
                            >
                              <BadgeCheck className="w-3 h-3" />
                              <span>متوفر</span>
                            </span>
                          )}
                        </button>
                        <MultiCategoryStarBadge
                          mode="drug"
                          drug={drug}
                          allDrugs={drugs}
                          categories={categories}
                          onOpenCategory={onOpenCategories}
                          onOpenDrug={onOpenDrugDetail}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenDrugDetail(drug.id)}
                        className="text-right text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5 cursor-pointer"
                      >
                        {drug.genericName && (
                          <span
                            className={
                              drug.isMarketAvailable
                                ? 'bg-yellow-200 dark:bg-yellow-400/35 text-slate-950 dark:text-yellow-100 px-1 rounded font-semibold'
                                : undefined
                            }
                          >
                            {drug.genericName}
                          </span>
                        )}
                        {[drug.genericName ? '' : null, drug.strength, drug.dosageForm]
                          .filter((x) => x !== null && x !== '')
                          .map((part, i) => (
                            <React.Fragment key={i}>
                              {(drug.genericName || i > 0) && ' · '}
                              {part}
                            </React.Fragment>
                          ))}
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {onOpenFullSheet && (
                        <button
                          type="button"
                          onClick={() => onOpenFullSheet(drug.id)}
                          className="w-8 h-8 rounded-lg border border-sky-200 dark:border-sky-800/70 bg-sky-50/80 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/60 flex items-center justify-center"
                          title="استعراض الورقة الكاملة للدواء"
                          aria-label={`استعراض الورقة الكاملة لـ ${drug.brandName || drug.genericName}`}
                        >
                          <FileText className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenDrugDetail(drug.id)}
                        className="p-1 text-slate-400 hover:text-sky-600"
                        aria-label="عرض التفاصيل"
                      >
                        <ArrowLeft className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};

export const HomeView = React.memo(HomeViewInner);

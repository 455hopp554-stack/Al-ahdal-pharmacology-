import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  DatabaseBackup,
  Edit3,
  FileText,
  ImageOff,
  NotebookPen,
  ShieldAlert,
} from 'lucide-react';
import type {
  AlternativeLink,
  AppView,
  Category,
  DrugBatch,
  DrugFull,
  FavoriteRecord,
  InteractionRule,
  MedicalReference,
  PharmacistNote,
} from '../types/pharmacology';
import { findIncompleteDrugs, summarizeBatchesByExpiry } from '../utils/batchExpiry';

interface DashboardViewProps {
  categories: Category[];
  drugs: DrugFull[];
  alternatives: AlternativeLink[];
  favorites: FavoriteRecord[];
  batches: DrugBatch[];
  references: MedicalReference[];
  interactionRules: InteractionRule[];
  notes: PharmacistNote[];
  onNavigate: (view: AppView) => void;
  onOpenDrug: (drugId: string) => void;
  onOpenFullSheet?: (drugId: string) => void;
  onEditDrug: (drugId: string) => void;
  onExportBackup: () => Promise<void>;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  categories,
  drugs,
  alternatives,
  favorites,
  batches,
  references,
  interactionRules,
  notes,
  onNavigate,
  onOpenDrug,
  onOpenFullSheet,
  onEditDrug,
  onExportBackup,
}) => {
  const stats = useMemo(() => {
    const uniqueIngredients = new Set(
      drugs.flatMap((d) => d.ingredients.map((i) => i.normalizedName)).filter(Boolean)
    ).size;

    const uniqueManufacturers = new Set(
      drugs.map((d) => d.manufacturer.trim().toLowerCase()).filter(Boolean)
    ).size;

    const totalImages = drugs.reduce((sum, d) => sum + d.images.length, 0);

    // Count unique bidirectional alternative pairs
    const altPairs = new Set<string>();
    for (const link of alternatives) {
      const pair = [link.drugId, link.alternativeDrugId].sort().join('::');
      altPairs.add(pair);
    }

    const drugsWithoutImages = drugs.filter((d) => d.images.length === 0);
    const incompleteDrugs = findIncompleteDrugs(drugs);
    const batchSummary = summarizeBatchesByExpiry(batches);
    const unverifiedRefsCount = references.filter((r) => !r.verifiedByPharmacist).length;
    const pinnedNotesCount = notes.filter((n) => n.pinned).length;

    return {
      uniqueIngredients,
      uniqueManufacturers,
      totalImages,
      linkedAltPairsCount: altPairs.size,
      drugsWithoutImages,
      incompleteDrugs,
      batchSummary,
      unverifiedRefsCount,
      pinnedNotesCount,
    };
  }, [drugs, alternatives, batches, references, notes]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            لوحة الإحصائيات والتحليلات (Pharmacology 2.0)
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            نظرة شاملة على جودة البيانات الدوائية، الصور، البدائل، تنبيهات الصلاحية، والمراجع الطبية
          </p>
        </div>

        <button
          type="button"
          onClick={() => void onExportBackup()}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold self-start sm:self-auto"
        >
          <DatabaseBackup className="w-4 h-4" />
          <span>تنزيل نسخة احتياطية كاملة (JSON)</span>
        </button>
      </div>

      {/* Core Encyclopedia KPIs */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">إجمالي الأدوية</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-sky-700 dark:text-sky-400">
            {drugs.length}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">التصنيفات</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {categories.length}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">المواد الفعالة</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {stats.uniqueIngredients}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">الشركات المصنعة</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {stats.uniqueManufacturers}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">الصور المحفوظة</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {stats.totalImages}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">روابط البدائل</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {stats.linkedAltPairsCount}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">الأدوية المفضلة</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400">
            {favorites.length}
          </div>
        </div>
      </section>

      {/* V2 Operational Modules Summary */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('expiry')}
          className="text-right p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-sky-500 transition-colors space-y-2"
        >
          <div className="flex items-center justify-between">
            <CalendarClock className="w-5 h-5 text-amber-600 dark:text-amber-400" />
            <ArrowLeft className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-sm font-bold text-slate-900 dark:text-white">
            التشغيلات والصلاحيات
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            منتهي: <strong className="text-rose-600">{stats.batchSummary.expiredCount}</strong> · خلال 30 يوم:{' '}
            <strong className="text-amber-600">{stats.batchSummary.within30Count}</strong> · خلال 180 يوم:{' '}
            <strong>{stats.batchSummary.within180Count}</strong>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('interactions')}
          className="text-right p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-sky-500 transition-colors space-y-2"
        >
          <div className="flex items-center justify-between">
            <ShieldAlert className="w-5 h-5 text-rose-600 dark:text-rose-400" />
            <ArrowLeft className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-sm font-bold text-slate-900 dark:text-white">
            فاحص التداخلات الدوائية
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            قواعد تداخل موثقة محلياً: <strong>{interactionRules.length}</strong>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('references')}
          className="text-right p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-sky-500 transition-colors space-y-2"
        >
          <div className="flex items-center justify-between">
            <BookOpen className="w-5 h-5 text-sky-600 dark:text-sky-400" />
            <ArrowLeft className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-sm font-bold text-slate-900 dark:text-white">
            المراجع الطبية الموثقة
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            الإجمالي: <strong>{references.length}</strong> · بانتظار التحقق:{' '}
            <strong className="text-amber-600">{stats.unverifiedRefsCount}</strong>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('notes')}
          className="text-right p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-sky-500 transition-colors space-y-2"
        >
          <div className="flex items-center justify-between">
            <NotebookPen className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <ArrowLeft className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-sm font-bold text-slate-900 dark:text-white">
            دفتر ملاحظات الصيدلي
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            الملاحظات: <strong>{notes.length}</strong> · المثبتة:{' '}
            <strong>{stats.pinnedNotesCount}</strong>
          </div>
        </button>
      </section>

      {/* Data Quality Lists */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Drugs Needing Data Completion */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                أدوية تحتاج استكمال بياناتها ({stats.incompleteDrugs.length})
              </h2>
            </div>
          </div>

          {drugs.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              لم تتم إضافة أدوية في الموسوعة بعد.
            </p>
          ) : stats.incompleteDrugs.length === 0 ? (
            <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
              <span>جميع الأدوية المسجلة مكتملة الحقول الأساسية!</span>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-96 overflow-y-auto">
              {stats.incompleteDrugs.map(({ drug, missingFields }) => (
                <div
                  key={drug.id}
                  className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <button
                      type="button"
                      onClick={() => onOpenDrug(drug.id)}
                      className="text-xs font-bold text-slate-900 dark:text-white hover:text-sky-600 truncate block"
                    >
                      {drug.brandName || drug.genericName}
                    </button>
                    <div className="text-[11px] text-amber-700 dark:text-amber-300">
                      حقول ناقصة ({missingFields.length}): {missingFields.join('، ')}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {onOpenFullSheet && (
                      <button
                        type="button"
                        onClick={() => onOpenFullSheet(drug.id)}
                        className="p-1.5 rounded-lg border border-sky-200 dark:border-sky-800/70 bg-sky-50/80 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100"
                        title="استعراض الورقة الكاملة للدواء"
                        aria-label={`استعراض الورقة الكاملة لـ ${drug.brandName || drug.genericName}`}
                      >
                        <FileText className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onEditDrug(drug.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-semibold flex items-center gap-1 shrink-0"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>استكمال</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Drugs Without Images */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ImageOff className="w-4 h-4 text-slate-500" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              أدوية بدون صور ({stats.drugsWithoutImages.length})
            </h2>
          </div>

          {drugs.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              لم تتم إضافة أدوية في الموسوعة بعد.
            </p>
          ) : stats.drugsWithoutImages.length === 0 ? (
            <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
              <span>جميع الأدوية تحتوي على صورة واحدة على الأقل!</span>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-96 overflow-y-auto">
              {stats.drugsWithoutImages.map((drug) => (
                <div
                  key={drug.id}
                  className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenDrug(drug.id)}
                      className="text-xs font-bold text-slate-900 dark:text-white hover:text-sky-600 truncate block"
                    >
                      {drug.brandName || drug.genericName}
                    </button>
                    <div className="text-[11px] text-slate-500 truncate">
                      {[drug.genericName, drug.strength, drug.manufacturer].filter(Boolean).join(' · ') || 'بدون تفاصيل إضافية'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {onOpenFullSheet && (
                      <button
                        type="button"
                        onClick={() => onOpenFullSheet(drug.id)}
                        className="p-1.5 rounded-lg border border-sky-200 dark:border-sky-800/70 bg-sky-50/80 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100"
                        title="استعراض الورقة الكاملة للدواء"
                        aria-label={`استعراض الورقة الكاملة لـ ${drug.brandName || drug.genericName}`}
                      >
                        <FileText className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onEditDrug(drug.id)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold shrink-0"
                    >
                      إضافة صورة
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

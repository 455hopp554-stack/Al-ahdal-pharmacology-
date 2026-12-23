import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  Baby,
  Bug,
  CheckCircle2,
  Clock,
  Droplets,
  Ear,
  Eye,
  Flame,
  HeartHandshake,
  HeartPulse,
  Info,
  Microscope,
  Pill,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smile,
  Sparkles,
  Stethoscope,
  Thermometer,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import type { Category, DrugFull } from '../types/pharmacology';
import {
  buildTherapeuticPopulationIndex,
  normalizeMedicalText,
  type TherapeuticConditionBucket,
  type TherapeuticDrugEntry,
  type TherapeuticIconKey,
  type TherapeuticPopulation,
  type TherapeuticSafetyStatus,
} from '../utils/therapeuticEngine';
import { BlobImage } from '../components/BlobImage';

interface TherapeuticEncyclopediaViewProps {
  population: TherapeuticPopulation;
  drugs: DrugFull[];
  categories: Category[];
  onOpenDrug: (drugId: string) => void;
}

type SafetyFilter = 'eligible' | TherapeuticSafetyStatus;

const SAFETY_STYLES: Record<
  TherapeuticSafetyStatus,
  {
    badge: string;
    border: string;
    icon: React.ReactNode;
    shortLabel: string;
  }
> = {
  suitable: {
    badge:
      'bg-emerald-50 dark:bg-emerald-950/45 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800',
    border: 'border-emerald-200/80 dark:border-emerald-900/60',
    icon: <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />,
    shortLabel: 'مناسب وموثق',
  },
  caution: {
    badge:
      'bg-amber-50 dark:bg-amber-950/45 text-amber-900 dark:text-amber-200 border-amber-200 dark:border-amber-800',
    border: 'border-amber-200/80 dark:border-amber-900/60',
    icon: <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />,
    shortLabel: 'بحذر / بشروط',
  },
  pending_review: {
    badge:
      'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700',
    border: 'border-slate-200 dark:border-slate-800',
    icon: <Clock className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />,
    shortLabel: 'بانتظار المراجعة العلمية',
  },
  contraindicated: {
    badge:
      'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200 border-rose-300 dark:border-rose-800',
    border: 'border-rose-300/90 dark:border-rose-900/70',
    icon: <AlertOctagon className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />,
    shortLabel: 'ممنوع / غير مناسب',
  },
};

function renderConditionIcon(iconKey: TherapeuticIconKey, className = 'w-5 h-5') {
  switch (iconKey) {
    case 'constipation':
      return <Activity className={className} />;
    case 'acidity':
      return <Flame className={className} />;
    case 'nausea':
      return <Droplets className={className} />;
    case 'diarrhea':
      return <Droplets className={className} />;
    case 'colic':
    case 'spasm':
      return <Zap className={className} />;
    case 'pain':
      return <ShieldAlert className={className} />;
    case 'fever':
      return <Thermometer className={className} />;
    case 'allergy':
      return <Sparkles className={className} />;
    case 'cough':
    case 'asthma':
      return <Wind className={className} />;
    case 'congestion':
      return <Wind className={className} />;
    case 'bacteria':
    case 'uti':
      return <Microscope className={className} />;
    case 'fungus':
    case 'virus':
    case 'parasite':
      return <Bug className={className} />;
    case 'anemia':
      return <HeartPulse className={className} />;
    case 'vitamin':
      return <CheckCircle2 className={className} />;
    case 'hydration':
      return <Droplets className={className} />;
    case 'skin':
      return <Sparkles className={className} />;
    case 'eye':
      return <Eye className={className} />;
    case 'ear':
      return <Ear className={className} />;
    case 'oral':
      return <Smile className={className} />;
    case 'thyroid':
    case 'diabetes':
    case 'hypertension':
    case 'seizure':
    case 'cardiac':
      return <Stethoscope className={className} />;
    default:
      return <Pill className={className} />;
  }
}

function matchesEntryQuery(entry: TherapeuticDrugEntry, normQuery: string): boolean {
  if (!normQuery) return true;
  const { drug } = entry;
  const haystack = normalizeMedicalText(
    [
      drug.brandName,
      drug.genericName,
      drug.strength,
      drug.dosageForm,
      drug.manufacturer,
      drug.indications,
      ...(drug.ingredients || []).map((i) => i.name),
      entry.originalCategoryPath,
    ]
      .filter(Boolean)
      .join(' ')
  );
  const tokens = normQuery.split(' ').filter(Boolean);
  return tokens.every((t) => haystack.includes(t));
}

function matchesSafetyFilter(status: TherapeuticSafetyStatus, filter: SafetyFilter): boolean {
  if (filter === 'eligible') {
    return status !== 'contraindicated';
  }
  return status === filter;
}

function countForFilter(bucket: TherapeuticConditionBucket, filter: SafetyFilter): number {
  switch (filter) {
    case 'eligible':
      return bucket.counts.eligible;
    case 'suitable':
      return bucket.counts.suitable;
    case 'caution':
      return bucket.counts.caution;
    case 'pending_review':
      return bucket.counts.pending;
    case 'contraindicated':
      return bucket.counts.contraindicated;
  }
}

interface TherapeuticDrugCardProps {
  entry: TherapeuticDrugEntry;
  population: TherapeuticPopulation;
  conditionId?: string;
  onOpenDrug: (drugId: string) => void;
}

const TherapeuticDrugCard: React.FC<TherapeuticDrugCardProps> = React.memo(
  ({ entry, population, conditionId, onOpenDrug }) => {
    const { drug, safety, originalCategoryPath } = entry;
    const style = SAFETY_STYLES[safety.status];

    const primaryImage = useMemo(() => {
      if (!Array.isArray(drug.images) || drug.images.length === 0) return null;
      return (
        drug.images.find((img) => img.isPrimary && img.blob) ||
        drug.images.find((img) => Boolean(img.blob)) ||
        null
      );
    }, [drug.images]);

    const displayBrand = (drug.brandName || '').trim() || (drug.genericName || '').trim() || 'دواء بدون اسم';
    const showGeneric =
      Boolean((drug.genericName || '').trim()) &&
      (drug.genericName || '').trim().toLowerCase() !== displayBrand.toLowerCase();
    const specLine = [drug.strength?.trim(), drug.dosageForm?.trim(), drug.administration?.trim()]
      .filter(Boolean)
      .join(' · ');

    const linkReasons = conditionId ? entry.matchedReasonsByCondition[conditionId] || [] : [];

    return (
      <button
        type="button"
        onClick={() => onOpenDrug(drug.id)}
        className={`w-full text-right rounded-2xl border bg-white dark:bg-slate-900 p-3.5 sm:p-4 hover:shadow-md transition-all flex flex-col gap-3 ${style.border}`}
      >
        <div className="flex items-start gap-3">
          <div className="w-16 h-16 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 overflow-hidden shrink-0 flex items-center justify-center">
            {primaryImage?.blob ? (
              <BlobImage
                blob={primaryImage.blob}
                alt={displayBrand}
                className="w-full h-full object-contain p-1"
              />
            ) : (
              <Pill className="w-7 h-7 text-slate-300 dark:text-slate-600" />
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white leading-snug break-words">
                {displayBrand}
              </h4>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-bold shrink-0 ${style.badge}`}
              >
                {style.icon}
                <span>{safety.statusLabelAr}</span>
              </span>
            </div>

            {showGeneric && (
              <p
                dir="ltr"
                className="text-xs font-medium text-slate-600 dark:text-slate-300 text-right leading-snug break-words"
              >
                {drug.genericName}
              </p>
            )}

            {specLine && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                {specLine}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium">
                التصنيف الأصلي: {originalCategoryPath}
              </span>
              {linkReasons.length > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300">
                  {linkReasons[0]}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Independent Safety Verification Panel */}
        <div className="rounded-xl bg-slate-50/90 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 p-2.5 text-xs space-y-1.5">
          <p className="text-slate-800 dark:text-slate-200 leading-relaxed">{safety.summaryAr}</p>

          {population === 'pregnancy' && safety.trimesterNote && (
            <p className="text-[11px] font-semibold text-rose-800 dark:text-rose-200">
              الثلث الحملي: {safety.trimesterNote}
            </p>
          )}
          {population === 'pediatric' && safety.ageNote && (
            <p className="text-[11px] font-semibold text-sky-800 dark:text-sky-200">
              العمر والوزن: {safety.ageNote}
            </p>
          )}
          {population === 'pediatric' && safety.dosageNote && (
            <p className="text-[11px] text-slate-700 dark:text-slate-300">
              الجرعة المسجلة بالملف: {safety.dosageNote}
            </p>
          )}
          {safety.formulationNote && (
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              ملاحظة التركيبة والشكل الصيدلاني: {safety.formulationNote}
            </p>
          )}

          {safety.warnings.length > 0 && (
            <ul className="space-y-0.5 pt-1 border-t border-slate-200/70 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400 list-disc mr-4">
              {safety.warnings.slice(0, 2).map((w, i) => (
                <li key={i} className="leading-snug">
                  {w}
                </li>
              ))}
            </ul>
          )}

          <div className="flex items-center justify-between pt-1 text-[11px]">
            <span className="text-slate-400 dark:text-slate-500">
              مصدر التقييم:{' '}
              {safety.verificationSource === 'both'
                ? 'ملف الدواء + قاعدة الأمان الدوائية'
                : safety.verificationSource === 'drug_file'
                  ? 'ملف الدواء المسجل'
                  : safety.verificationSource === 'clinical_rule'
                    ? 'قاعدة الأمان وفق المادة والشكل الصيدلاني'
                    : 'بيانات غير كافية (لم يُعتمد كآمن)'}
            </span>
            <span className="font-bold text-sky-700 dark:text-sky-400">فتح الملف الأصلي ←</span>
          </div>
        </div>
      </button>
    );
  }
);
TherapeuticDrugCard.displayName = 'TherapeuticDrugCard';

export const TherapeuticEncyclopediaView: React.FC<TherapeuticEncyclopediaViewProps> = ({
  population,
  drugs,
  categories,
  onOpenDrug,
}) => {
  const [selectedConditionId, setSelectedConditionId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [detailQuery, setDetailQuery] = useState('');
  const [safetyFilter, setSafetyFilter] = useState<SafetyFilter>('eligible');
  const [hideEmptyConditions, setHideEmptyConditions] = useState(false);

  // Single-source-of-truth reactive therapeutic index; auto-updates on any drug add/edit/delete
  const index = useMemo(
    () => buildTherapeuticPopulationIndex(drugs, categories, population),
    [drugs, categories, population]
  );

  const isPregnancy = population === 'pregnancy';
  const headerTitle = isPregnancy ? 'أدوية الحمل' : 'أدوية الأطفال حتى عمر 6 سنوات';
  const headerSubtitle = isPregnancy
    ? 'موسوعة علاجية مصنّفة حسب المرض أو الغرض العلاجي للحامل، تُسحب تلقائياً من جميع فروع شجرة التصنيفات مع تحقق مستقل من الملاءمة والثلث الحملي.'
    : 'موسوعة علاجية مصنّفة حسب المرض أو الغرض العلاجي للأطفال حتى 6 سنوات، تُسحب تلقائياً من جميع فروع شجرة التصنيفات مع مراعاة العمر والوزن والشكل الصيدلاني.';

  const accent = isPregnancy
    ? {
        iconBg: 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300',
        headerBorder: 'border-rose-200/80 dark:border-rose-900/60',
        cardHover: 'hover:border-rose-300 dark:hover:border-rose-700',
        badge: 'bg-rose-50 dark:bg-rose-950/45 text-rose-700 dark:text-rose-300',
        activePill: 'bg-rose-600 text-white border-rose-600',
      }
    : {
        iconBg: 'bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300',
        headerBorder: 'border-sky-200/80 dark:border-sky-900/60',
        cardHover: 'hover:border-sky-300 dark:hover:border-sky-700',
        badge: 'bg-sky-50 dark:bg-sky-950/45 text-sky-700 dark:text-sky-300',
        activePill: 'bg-sky-600 text-white border-sky-600',
      };

  const selectedBucket = selectedConditionId ? index.bucketsById[selectedConditionId] || null : null;

  const normSearch = useMemo(() => normalizeMedicalText(searchQuery), [searchQuery]);
  const normDetailSearch = useMemo(() => normalizeMedicalText(detailQuery), [detailQuery]);

  // Direct drug matches across all conditions when searching from the main icons grid
  const directDrugMatches = useMemo(() => {
    if (!normSearch || selectedBucket) return [];
    const seen = new Set<string>();
    const results: Array<{ entry: TherapeuticDrugEntry; conditionLabels: string[] }> = [];
    for (const bucket of index.buckets) {
      for (const entry of bucket.entries) {
        if (!matchesSafetyFilter(entry.safety.status, safetyFilter)) continue;
        if (!matchesEntryQuery(entry, normSearch)) continue;
        if (seen.has(entry.drug.id)) continue;
        seen.add(entry.drug.id);
        const conditionLabels = entry.matchedConditionIds
          .map((cid) => index.bucketsById[cid]?.condition.labelAr)
          .filter((lbl): lbl is string => Boolean(lbl));
        results.push({ entry, conditionLabels });
      }
    }
    return results.slice(0, 40);
  }, [index, normSearch, safetyFilter, selectedBucket]);

  const filteredGroups = useMemo(() => {
    return index.groups
      .map(({ group, buckets }) => {
        const nextBuckets = buckets.filter((bucket) => {
          const filteredCount = countForFilter(bucket, safetyFilter);
          if (hideEmptyConditions && filteredCount === 0) return false;
          if (!normSearch) return true;

          const condText = normalizeMedicalText(
            `${bucket.condition.labelAr} ${bucket.condition.labelEn} ${bucket.condition.descriptionAr} ${group.labelAr} ${group.labelEn}`
          );
          if (normSearch.split(' ').every((tok) => condText.includes(tok))) {
            return true;
          }
          // Also keep condition visible if it contains a matching drug
          return bucket.entries.some(
            (e) => matchesSafetyFilter(e.safety.status, safetyFilter) && matchesEntryQuery(e, normSearch)
          );
        });
        return { group, buckets: nextBuckets };
      })
      .filter((g) => g.buckets.length > 0);
  }, [index, normSearch, safetyFilter, hideEmptyConditions]);

  const filterChips: Array<{ id: SafetyFilter; label: string; count: number }> = [
    { id: 'eligible', label: 'الكل (بدون الممنوعة)', count: index.uniqueCounts.eligible },
    { id: 'suitable', label: 'مناسب وموثق', count: index.uniqueCounts.suitable },
    { id: 'caution', label: 'بحذر / بشروط', count: index.uniqueCounts.caution },
    { id: 'pending_review', label: 'بانتظار المراجعة', count: index.uniqueCounts.pending },
    { id: 'contraindicated', label: 'موانع وتحذيرات', count: index.uniqueCounts.contraindicated },
  ];

  // Detail View for a single therapeutic disease icon
  if (selectedBucket) {
    const filteredEntries = selectedBucket.entries.filter(
      (entry) =>
        matchesSafetyFilter(entry.safety.status, safetyFilter) &&
        matchesEntryQuery(entry, normDetailSearch)
    );

    const detailChips: Array<{ id: SafetyFilter; label: string; count: number }> = [
      { id: 'eligible', label: 'الكل (بدون الممنوعة)', count: selectedBucket.counts.eligible },
      { id: 'suitable', label: 'مناسب وموثق', count: selectedBucket.counts.suitable },
      { id: 'caution', label: 'بحذر / بشروط', count: selectedBucket.counts.caution },
      { id: 'pending_review', label: 'بانتظار المراجعة', count: selectedBucket.counts.pending },
      {
        id: 'contraindicated',
        label: 'موانع وتحذيرات',
        count: selectedBucket.counts.contraindicated,
      },
    ];

    return (
      <div className="space-y-4 sm:space-y-5" dir="rtl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setSelectedConditionId(null);
              setDetailQuery('');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <ArrowRight className="w-4 h-4" />
            <span>العودة لأيقونات {headerTitle}</span>
          </button>
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {selectedBucket.group.labelAr} ← {selectedBucket.condition.labelAr}
          </span>
        </div>

        <section
          className={`rounded-2xl border bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3 shadow-xs ${accent.headerBorder}`}
        >
          <div className="flex items-start gap-3">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${accent.iconBg}`}
            >
              {renderConditionIcon(selectedBucket.condition.iconKey, 'w-6 h-6')}
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white leading-snug">
                  {selectedBucket.condition.labelAr}
                </h2>
                <span className={`px-2.5 py-0.5 rounded-lg text-xs font-bold ${accent.badge}`}>
                  {filteredEntries.length} دواء معروض
                </span>
              </div>
              <p dir="ltr" className="text-xs font-medium text-slate-400 dark:text-slate-500 text-right">
                {selectedBucket.condition.labelEn}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {selectedBucket.condition.descriptionAr}
              </p>
            </div>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={detailQuery}
              onChange={(e) => setDetailQuery(e.target.value)}
              placeholder={`ابحث باسم الدواء أو المادة الفعالة داخل «${selectedBucket.condition.labelAr}»...`}
              className="w-full pr-9 pl-9 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
            {detailQuery && (
              <button
                type="button"
                onClick={() => setDetailQuery('')}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 absolute left-2 top-1/2 -translate-y-1/2"
                aria-label="مسح البحث"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {detailChips.map((chip) => {
              const active = safetyFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setSafetyFilter(chip.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                    active
                      ? chip.id === 'contraindicated'
                        ? 'bg-rose-600 text-white border-rose-600'
                        : accent.activePill
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span>{chip.label}</span>
                  <span className="font-mono tabular-nums opacity-85">({chip.count})</span>
                </button>
              );
            })}
          </div>
        </section>

        {filteredEntries.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center space-y-2">
            <Pill className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
              لا توجد أدوية مطابقة ضمن هذا الفلتر حالياً
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              جرّب تغيير فلتر الملاءمة أو مسح البحث، أو تأكد من توثيق الاستطبابات داخل ملفات الأدوية.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            {filteredEntries.map((entry) => (
              <TherapeuticDrugCard
                key={entry.drug.id}
                entry={entry}
                population={population}
                conditionId={selectedBucket.condition.id}
                onOpenDrug={onOpenDrug}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  // Main Disease-Based Icons Grid
  return (
    <div className="space-y-4 sm:space-y-5" dir="rtl">
      <section
        className={`rounded-2xl border bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4 shadow-xs ${accent.headerBorder}`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${accent.iconBg}`}
          >
            {isPregnancy ? (
              <HeartHandshake className="w-6 h-6" />
            ) : (
              <Baby className="w-6 h-6" />
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <h1 className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white leading-snug">
              {headerTitle}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {headerSubtitle}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 px-3 py-2">
            <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
              {index.uniqueCounts.suitable}
            </div>
            <div className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-200">
              مناسب وموثق
            </div>
          </div>
          <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2">
            <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-amber-700 dark:text-amber-300">
              {index.uniqueCounts.caution}
            </div>
            <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-200">
              بحذر / بشروط
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 px-3 py-2">
            <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-700 dark:text-slate-200">
              {index.uniqueCounts.pending}
            </div>
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              بانتظار المراجعة
            </div>
          </div>
          <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 px-3 py-2">
            <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-rose-700 dark:text-rose-300">
              {index.uniqueCounts.contraindicated}
            </div>
            <div className="text-[11px] font-semibold text-rose-800 dark:text-rose-200">
              موانع وتحذيرات
            </div>
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث باسم المرض أو الغرض العلاجي أو اسم الدواء..."
            className="w-full pr-9 pl-9 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 absolute left-2 top-1/2 -translate-y-1/2"
              aria-label="مسح البحث"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {filterChips.map((chip) => {
              const active = safetyFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setSafetyFilter(chip.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] sm:text-xs font-semibold transition-colors ${
                    active
                      ? chip.id === 'contraindicated'
                        ? 'bg-rose-600 text-white border-rose-600'
                        : accent.activePill
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span>{chip.label}</span>
                  <span className="font-mono tabular-nums opacity-85">({chip.count})</span>
                </button>
              );
            })}
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={hideEmptyConditions}
              onChange={(e) => setHideEmptyConditions(e.target.checked)}
              className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
            />
            <span>إخفاء الأيقونات الفارغة</span>
          </label>
        </div>

        <div className="rounded-xl border border-sky-200/80 dark:border-sky-900/60 bg-sky-50/70 dark:bg-sky-950/30 p-3 flex items-start gap-2 text-xs text-sky-950 dark:text-sky-100 leading-relaxed">
          <Info className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
          <p>
            جميع الأدوية تُربط تلقائياً بمعرّفاتها الأصلية دون نقلها أو نسخها أو تكرار ملفاتها.
            الأدوية التي لا تتوفر عنها معلومات أمان كافية تُصنّف <strong>بانتظار المراجعة العلمية</strong> ولا تُعد آمنة تلقائياً.
          </p>
        </div>
      </section>

      {/* Direct matching drugs when user searches by drug name or ingredient */}
      {normSearch && directDrugMatches.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
            الأدوية المطابقة لبحثك ({directDrugMatches.length})
          </h2>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {directDrugMatches.map(({ entry, conditionLabels }) => (
              <div key={entry.drug.id} className="space-y-1">
                {conditionLabels.length > 0 && (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 px-1">
                    الأيقونات العلاجية: {conditionLabels.join(' · ')}
                  </div>
                )}
                <TherapeuticDrugCard
                  entry={entry}
                  population={population}
                  onOpenDrug={onOpenDrug}
                />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Disease-Based Therapeutic Icon Groups */}
      {filteredGroups.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center space-y-2">
          <Search className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
          <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
            لا توجد أيقونات علاجية مطابقة لبحثك
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            جرّب البحث بكلمة أخرى أو إلغاء تفعيل «إخفاء الأيقونات الفارغة».
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {filteredGroups.map(({ group, buckets }) => (
            <section key={group.id} className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 px-1">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  {group.labelAr}
                </h2>
                <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500" dir="ltr">
                  {group.labelEn}
                </span>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2.5 sm:gap-3.5">
                {buckets.map((bucket) => {
                  const displayCount = countForFilter(bucket, safetyFilter);
                  const isEmpty = displayCount === 0;
                  return (
                    <button
                      key={bucket.condition.id}
                      type="button"
                      onClick={() => {
                        setSelectedConditionId(bucket.condition.id);
                        setDetailQuery('');
                      }}
                      className={`text-right rounded-2xl border p-3.5 sm:p-4 transition-all flex flex-col justify-between gap-3 ${
                        isEmpty
                          ? 'bg-slate-50/70 dark:bg-slate-900/50 border-slate-200/80 dark:border-slate-800 opacity-75 hover:opacity-100'
                          : `bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-xs hover:shadow-md ${accent.cardHover}`
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                            isEmpty
                              ? 'bg-slate-200/70 dark:bg-slate-800 text-slate-400 dark:text-slate-500'
                              : accent.iconBg
                          }`}
                        >
                          {renderConditionIcon(bucket.condition.iconKey, 'w-5 h-5')}
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-lg text-xs font-bold font-mono tabular-nums shrink-0 ${
                            isEmpty
                              ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500'
                              : safetyFilter === 'contraindicated'
                                ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                : accent.badge
                          }`}
                        >
                          {displayCount}
                        </span>
                      </div>

                      <div className="space-y-1">
                        <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-snug break-words">
                          {bucket.condition.labelAr}
                        </h3>
                        <p
                          dir="ltr"
                          className="text-[10px] sm:text-[11px] text-slate-400 dark:text-slate-500 text-right leading-tight truncate"
                        >
                          {bucket.condition.labelEn}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                        {bucket.counts.suitable > 0 && (
                          <span className="text-emerald-700 dark:text-emerald-300">
                            ✓ {bucket.counts.suitable} موثق
                          </span>
                        )}
                        {bucket.counts.caution > 0 && (
                          <span className="text-amber-700 dark:text-amber-300">
                            ! {bucket.counts.caution} بحذر
                          </span>
                        )}
                        {bucket.counts.pending > 0 && (
                          <span className="text-slate-500 dark:text-slate-400">
                            • {bucket.counts.pending} مراجعة
                          </span>
                        )}
                        {bucket.counts.contraindicated > 0 && (
                          <span className="text-rose-600 dark:text-rose-400">
                            ✕ {bucket.counts.contraindicated} مانع
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};

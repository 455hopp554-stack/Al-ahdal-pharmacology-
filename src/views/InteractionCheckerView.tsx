import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Globe,
  Info,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type { DrugFull, InteractionRule, InteractionSeverity } from '../types/pharmacology';
import { deleteInteractionRule, normalizeText, saveInteractionRule } from '../db/database';
import { fetchOpenFdaLabels, type OpenFdaLabelSnippet } from '../utils/openFdaLookup';
import { RichTextEditor } from '../components/RichTextEditor';
import { FormattedText } from '../components/FormattedText';
import { hasRichTextContent, stripRichTextFormatting } from '../utils/richText';

interface InteractionCheckerViewProps {
  drugs: DrugFull[];
  interactionRules: InteractionRule[];
  initialDrugId?: string | null;
  onOpenDrug: (drugId: string) => void;
  onDataChanged: () => Promise<void>;
}

interface CheckerTarget {
  key: string;
  drug?: DrugFull;
  label: string;
  substances: Array<{ name: string; normalized: string }>;
}

interface DetectedInteractionHit {
  id: string;
  source: 'drug-record' | 'rule';
  drugALabel: string;
  drugBLabel: string;
  substanceA: string;
  substanceB: string;
  severity: 'major' | 'moderate' | 'minor' | 'unknown';
  mechanism: string;
  potentialEffect: string;
  recommendation: string;
  referenceName: string;
  referenceUrl: string;
  updatedAt: string;
  reviewed: boolean;
}

const SEVERITY_CONFIG: Record<
  'major' | 'moderate' | 'minor' | 'unknown',
  { label: string; labelEn: string; classes: string }
> = {
  major: {
    label: 'تداخل كبير / خطير',
    labelEn: 'Major',
    classes:
      'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200',
  },
  moderate: {
    label: 'تداخل متوسط',
    labelEn: 'Moderate',
    classes:
      'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200',
  },
  minor: {
    label: 'تداخل بسيط',
    labelEn: 'Minor',
    classes:
      'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200',
  },
  unknown: {
    label: 'مستوى غير محدد',
    labelEn: 'Unknown',
    classes:
      'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200',
  },
};

function mapSeverity(sev: InteractionSeverity): 'major' | 'moderate' | 'minor' | 'unknown' {
  if (sev === 'major' || sev === 'moderate' || sev === 'minor' || sev === 'unknown') return sev;
  return 'unknown';
}

function getDrugSubstances(drug: DrugFull): Array<{ name: string; normalized: string }> {
  const map = new Map<string, string>();
  for (const ing of drug.ingredients) {
    const n = normalizeText(ing.name);
    if (n && !map.has(n)) map.set(n, ing.name.trim());
  }
  if (map.size === 0 && drug.genericName.trim()) {
    const n = normalizeText(drug.genericName);
    if (n) map.set(n, drug.genericName.trim());
  }
  return Array.from(map.entries()).map(([normalized, name]) => ({ normalized, name }));
}

function substancesMatch(aNorm: string, bNorm: string): boolean {
  if (!aNorm || !bNorm) return false;
  return aNorm === bNorm || (aNorm.length >= 4 && bNorm.includes(aNorm)) || (bNorm.length >= 4 && aNorm.includes(bNorm));
}

export const InteractionCheckerView: React.FC<InteractionCheckerViewProps> = ({
  drugs,
  interactionRules,
  initialDrugId,
  onOpenDrug,
  onDataChanged,
}) => {
  const [selectedDrugIds, setSelectedDrugIds] = useState<string[]>(() =>
    initialDrugId ? [initialDrugId] : []
  );
  const [manualSubstances, setManualSubstances] = useState<string[]>([]);
  const [drugSearch, setDrugSearch] = useState('');
  const [manualSubstanceInput, setManualSubstanceInput] = useState('');

  // Optional FDA live lookup state
  const [fdaLoading, setFdaLoading] = useState(false);
  const [fdaError, setFdaError] = useState('');
  const [fdaResults, setFdaResults] = useState<Array<{ query: string; labels: OpenFdaLabelSnippet[] }>>([]);

  // Manual Rule Form
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [substanceA, setSubstanceA] = useState('');
  const [substanceB, setSubstanceB] = useState('');
  const [severity, setSeverity] = useState<'major' | 'moderate' | 'minor' | 'unknown'>('moderate');
  const [mechanism, setMechanism] = useState('');
  const [potentialEffect, setPotentialEffect] = useState('');
  const [recommendation, setRecommendation] = useState('');
  const [referenceName, setReferenceName] = useState('');
  const [referenceUrl, setReferenceUrl] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [savingRule, setSavingRule] = useState(false);
  const [ruleSearch, setRuleSearch] = useState('');

  const drugMap = useMemo(() => new Map(drugs.map((d) => [d.id, d])), [drugs]);

  const pickerMatches = useMemo(() => {
    const q = normalizeText(drugSearch);
    return drugs
      .filter((d) => !selectedDrugIds.includes(d.id))
      .filter((d) => {
        if (!q) return true;
        const ings = d.ingredients.map((i) => i.name).join(' ');
        return normalizeText(`${d.brandName} ${d.genericName} ${ings}`).includes(q);
      })
      .slice(0, 8);
  }, [drugs, selectedDrugIds, drugSearch]);

  const targets: CheckerTarget[] = useMemo(() => {
    const list: CheckerTarget[] = [];
    for (const id of selectedDrugIds) {
      const drug = drugMap.get(id);
      if (!drug) continue;
      list.push({
        key: `drug:${drug.id}`,
        drug,
        label: drug.brandName || drug.genericName,
        substances: getDrugSubstances(drug),
      });
    }
    for (const sub of manualSubstances) {
      const n = normalizeText(sub);
      if (!n) continue;
      list.push({
        key: `sub:${n}`,
        label: sub,
        substances: [{ name: sub, normalized: n }],
      });
    }
    return list;
  }, [selectedDrugIds, manualSubstances, drugMap]);

  // Evaluate pairwise interactions strictly from registered data (never inventing interactions)
  const detectedHits = useMemo(() => {
    const hits: DetectedInteractionHit[] = [];
    const seen = new Set<string>();

    for (let i = 0; i < targets.length; i++) {
      for (let j = i + 1; j < targets.length; j++) {
        const tA = targets[i];
        const tB = targets[j];

        // 1. Check rules store (bidirectional across active ingredients / drug names)
        const aNames = [
          ...tA.substances,
          ...(tA.drug?.genericName ? [{ name: tA.drug.genericName, normalized: normalizeText(tA.drug.genericName) }] : []),
          ...(tA.drug?.brandName ? [{ name: tA.drug.brandName, normalized: normalizeText(tA.drug.brandName) }] : []),
        ];
        const bNames = [
          ...tB.substances,
          ...(tB.drug?.genericName ? [{ name: tB.drug.genericName, normalized: normalizeText(tB.drug.genericName) }] : []),
          ...(tB.drug?.brandName ? [{ name: tB.drug.brandName, normalized: normalizeText(tB.drug.brandName) }] : []),
        ];

        for (const rule of interactionRules) {
          const direct =
            aNames.some((x) => substancesMatch(x.normalized, rule.normalizedA)) &&
            bNames.some((y) => substancesMatch(y.normalized, rule.normalizedB));
          const reverse =
            aNames.some((x) => substancesMatch(x.normalized, rule.normalizedB)) &&
            bNames.some((y) => substancesMatch(y.normalized, rule.normalizedA));

          if (direct || reverse) {
            const key = `rule:${rule.id}:${tA.key}:${tB.key}`;
            if (!seen.has(key)) {
              seen.add(key);
              hits.push({
                id: key,
                source: 'rule',
                drugALabel: tA.label,
                drugBLabel: tB.label,
                substanceA: rule.substanceA,
                substanceB: rule.substanceB,
                severity: rule.severity,
                mechanism: rule.mechanism,
                potentialEffect: rule.potentialEffect,
                recommendation: rule.recommendation,
                referenceName: rule.referenceName || 'قاعدة التداخلات المحلية',
                referenceUrl: rule.referenceUrl,
                updatedAt: rule.updatedAt,
                reviewed: rule.reviewed,
              });
            }
          }
        }

        // 2. Check Drug A's registered drugInteractions against Drug B's substances/names
        if (tA.drug) {
          for (const inter of tA.drug.interactions) {
            const targetSub = normalizeText(inter.interactingSubstance);
            if (bNames.some((b) => substancesMatch(b.normalized, targetSub))) {
              const key = `rec:${inter.id}:${tB.key}`;
              if (!seen.has(key)) {
                seen.add(key);
                hits.push({
                  id: key,
                  source: 'drug-record',
                  drugALabel: tA.label,
                  drugBLabel: tB.label,
                  substanceA: tA.substances[0]?.name || tA.label,
                  substanceB: inter.interactingSubstance,
                  severity: mapSeverity(inter.severity),
                  mechanism: inter.mechanism || inter.description || 'مسجل في بطاقة الدواء المحلية.',
                  potentialEffect: inter.effect || inter.description || 'يرجى مراجعة بطاقة الدواء أو النشرة الدوائية المعتمدة.',
                  recommendation:
                    inter.recommendation ||
                    'مراجعة مهنية مطلوبة مع الطبيب المعالج أو تقييم بدائل/مراقبة سريرية؛ لا يُنصح بإيقاف العلاج تلقائياً.',
                  referenceName: inter.sourceName || `بطاقة الدواء: ${tA.label}`,
                  referenceUrl: inter.sourceUrl || '',
                  updatedAt: tA.drug.updatedAt,
                  reviewed: true,
                });
              }
            }
          }
        }

        // 3. Check Drug B's registered drugInteractions against Drug A's substances/names
        if (tB.drug) {
          for (const inter of tB.drug.interactions) {
            const targetSub = normalizeText(inter.interactingSubstance);
            if (aNames.some((a) => substancesMatch(a.normalized, targetSub))) {
              const key = `rec:${inter.id}:${tA.key}`;
              if (!seen.has(key)) {
                seen.add(key);
                hits.push({
                  id: key,
                  source: 'drug-record',
                  drugALabel: tB.label,
                  drugBLabel: tA.label,
                  substanceA: tB.substances[0]?.name || tB.label,
                  substanceB: inter.interactingSubstance,
                  severity: mapSeverity(inter.severity),
                  mechanism: inter.mechanism || inter.description || 'مسجل في بطاقة الدواء المحلية.',
                  potentialEffect: inter.effect || inter.description || 'يرجى مراجعة بطاقة الدواء أو النشرة الدوائية المعتمدة.',
                  recommendation:
                    inter.recommendation ||
                    'مراجعة مهنية مطلوبة مع الطبيب المعالج أو تقييم بدائل/مراقبة سريرية؛ لا يُنصح بإيقاف العلاج تلقائياً.',
                  referenceName: inter.sourceName || `بطاقة الدواء: ${tB.label}`,
                  referenceUrl: inter.sourceUrl || '',
                  updatedAt: tB.drug.updatedAt,
                  reviewed: true,
                });
              }
            }
          }
        }
      }
    }

    const order: Record<string, number> = { major: 0, moderate: 1, minor: 2, unknown: 3 };
    return hits.sort((a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9));
  }, [targets, interactionRules]);

  const handleCheckOpenFda = async () => {
    if (targets.length < 2) return;
    setFdaLoading(true);
    setFdaError('');
    setFdaResults([]);
    try {
      const queries = Array.from(
        new Set(
          targets.map((t) => t.substances[0]?.name || t.drug?.genericName || t.label).filter(Boolean)
        )
      ).slice(0, 4);

      const out: Array<{ query: string; labels: OpenFdaLabelSnippet[] }> = [];
      for (const q of queries) {
        const labels = await fetchOpenFdaLabels(q, 2);
        out.push({ query: q, labels });
      }
      setFdaResults(out);
    } catch (err) {
      setFdaError(
        err instanceof Error
          ? err.message
          : 'تعذر جلب البيانات من FDA. تأكد من الاتصال بالإنترنت.'
      );
    } finally {
      setFdaLoading(false);
    }
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!substanceA.trim() || !substanceB.trim()) return;
    setSavingRule(true);
    try {
      await saveInteractionRule({
        id: editingRuleId || undefined,
        substanceA,
        substanceB,
        severity,
        mechanism,
        potentialEffect,
        recommendation,
        referenceName,
        referenceUrl,
        reviewed,
      });
      setEditingRuleId(null);
      setSubstanceA('');
      setSubstanceB('');
      setSeverity('moderate');
      setMechanism('');
      setPotentialEffect('');
      setRecommendation('');
      setReferenceName('');
      setReferenceUrl('');
      setReviewed(false);
      await onDataChanged();
    } finally {
      setSavingRule(false);
    }
  };

  const filteredRules = useMemo(() => {
    const q = normalizeText(ruleSearch);
    if (!q) return interactionRules;
    return interactionRules.filter((r) =>
      normalizeText(
        `${r.substanceA} ${r.substanceB} ${stripRichTextFormatting(r.mechanism)} ${stripRichTextFormatting(r.potentialEffect)} ${stripRichTextFormatting(r.recommendation)} ${r.referenceName}`
      ).includes(q)
    );
  }, [interactionRules, ruleSearch]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
          فاحص التداخلات الدوائية (Drug Interaction Checker)
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          افحص المواد الفعالة لعدة أدوية عبر قاعدة بياناتك المحلية أو نشرات FDA الرسمية مع إمكانية توثيق ومراجعة التداخلات يدوياً
        </p>
      </div>

      {/* Clinical Limitation Banner */}
      <div className="p-4 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
        <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
        <div className="space-y-1 leading-relaxed">
          <div className="font-bold">تنبيه مهني وحدود الفحص</div>
          <p>
            يعرض هذا الفاحص التداخلات المسجلة فعلياً في قاعدة بياناتك المحلية أو النصوص المرجعية الرسمية المتصلة فقط، ولا يُعد فحصاً شاملاً تلقائياً إذا كانت قاعدة المعلومات محدودة. لا تصدر أي توصية بإيقاف علاج المريض تلقائياً دون مراجعة الطبيب المعالج والمصادر المعتمدة.
          </p>
        </div>
      </div>

      {/* Drug Picker & Selected List */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={drugSearch}
              onChange={(e) => setDrugSearch(e.target.value)}
              placeholder="ابحث عن دواء من الموسوعة بالاسم التجاري أو العلمي..."
              className="w-full pr-10 pl-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
            />
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              dir="ltr"
              value={manualSubstanceInput}
              onChange={(e) => setManualSubstanceInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && manualSubstanceInput.trim()) {
                  e.preventDefault();
                  const val = manualSubstanceInput.trim();
                  if (!manualSubstances.some((s) => normalizeText(s) === normalizeText(val))) {
                    setManualSubstances((prev) => [...prev, val]);
                  }
                  setManualSubstanceInput('');
                }
              }}
              placeholder="أو أضف مادة فعالة للفحص (e.g. Warfarin)"
              className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
            />
            <button
              type="button"
              disabled={!manualSubstanceInput.trim()}
              onClick={() => {
                const val = manualSubstanceInput.trim();
                if (val && !manualSubstances.some((s) => normalizeText(s) === normalizeText(val))) {
                  setManualSubstances((prev) => [...prev, val]);
                }
                setManualSubstanceInput('');
              }}
              className="px-4 py-2.5 rounded-xl bg-slate-800 dark:bg-slate-700 text-white text-xs font-semibold disabled:opacity-40 shrink-0"
            >
              + مادة
            </button>
          </div>
        </div>

        {pickerMatches.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {pickerMatches.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => setSelectedDrugIds((prev) => [...prev, d.id])}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:border-sky-500 text-xs font-medium text-slate-800 dark:text-slate-200"
              >
                <Plus className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                <span>{d.brandName || d.genericName}</span>
                {d.genericName && d.brandName && (
                  <span className="text-slate-400" dir="ltr">
                    ({d.genericName})
                  </span>
                )}
              </button>
            ))}
          </div>
        )}

        {/* Selected Drugs + Active Ingredients Summary */}
        {targets.length > 0 && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                العناصر المحددة للفحص ({targets.length})
              </span>
              <div className="flex items-center gap-2">
                {targets.length >= 2 && (
                  <button
                    type="button"
                    onClick={handleCheckOpenFda}
                    disabled={fdaLoading}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 text-xs font-semibold hover:bg-sky-100 dark:hover:bg-sky-900/50 disabled:opacity-50"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>{fdaLoading ? 'جاري البحث في FDA...' : 'فحص نشرات FDA الرسمية (متصل)'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDrugIds([]);
                    setManualSubstances([]);
                    setFdaResults([]);
                    setFdaError('');
                  }}
                  className="text-xs text-slate-500 hover:text-rose-600"
                >
                  مسح الكل
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {targets.map((t) => (
                <div
                  key={t.key}
                  className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    {t.drug ? (
                      <button
                        type="button"
                        onClick={() => onOpenDrug(t.drug!.id)}
                        className="text-xs font-bold text-slate-900 dark:text-white hover:text-sky-600 truncate block"
                      >
                        {t.label}
                      </button>
                    ) : (
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate" dir="ltr">
                        {t.label}
                      </div>
                    )}
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate" dir="ltr">
                      {t.substances.length > 0
                        ? t.substances.map((s) => s.name).join(' + ')
                        : 'لا توجد مادة فعالة مسجلة'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (t.drug) {
                        setSelectedDrugIds((prev) => prev.filter((id) => id !== t.drug!.id));
                      } else {
                        setManualSubstances((prev) =>
                          prev.filter((s) => `sub:${normalizeText(s)}` !== t.key)
                        );
                      }
                    }}
                    className="p-1 rounded text-slate-400 hover:text-rose-600"
                    aria-label="إزالة"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Local Checker Results */}
      {targets.length < 2 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-2">
          <ShieldAlert className="w-8 h-8 text-sky-600 dark:text-sky-400 mx-auto" />
          <div className="text-sm font-semibold text-slate-900 dark:text-white">
            أضف دواءين أو مادتين فعالتين على الأقل لبدء فحص التداخلات
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            يتم فحص المواد الفعالة لكل دواء ومطابقتها مع قواعد التداخلات المسجلة والنشرات الرسمية عند توفر الاتصال.
          </p>
        </div>
      ) : (
        <section className="space-y-3">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            نتائج الفحص في قاعدة البيانات المحلية ({detectedHits.length})
          </h2>

          {detectedHits.length === 0 ? (
            <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                البيانات غير متوفرة في قاعدتك المحلية
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                لا توجد تداخلات مسجلة وموثوقة بين العناصر المختارة في قاعدة بياناتك المحلية حالياً. عدم وجود نتيجة هنا لا ينفي وجود تداخل طبي محتمل — يمكنك استخدام زر <strong>«فحص نشرات FDA الرسمية»</strong> أعلاه أو مراجعة مرجع طبي معتمد وإضافة التداخل أدناه.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {detectedHits.map((hit) => {
                const cfg = SEVERITY_CONFIG[hit.severity];
                return (
                  <article key={hit.id} className={`p-5 rounded-2xl border space-y-3 ${cfg.classes}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span className="text-sm font-bold">
                          {hit.drugALabel} × {hit.drugBLabel}
                        </span>
                        <span className="text-xs font-mono opacity-80" dir="ltr">
                          ({hit.substanceA} + {hit.substanceB})
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-xs font-bold">
                        <span>{cfg.label} ({cfg.labelEn})</span>
                        {!hit.reviewed && (
                          <span className="px-2 py-0.5 rounded bg-white/70 dark:bg-slate-900/70 text-[11px]">
                            بانتظار مراجعة الصيدلي
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs bg-white/75 dark:bg-slate-950/60 p-3.5 rounded-xl text-slate-800 dark:text-slate-200">
                      <div>
                        <div className="font-bold mb-1">سبب التداخل وآليته:</div>
                        <div className="leading-relaxed">
                          <FormattedText text={hit.mechanism} fallback="غير موثق" />
                        </div>
                      </div>
                      <div>
                        <div className="font-bold mb-1">التأثير المحتمل:</div>
                        <div className="leading-relaxed">
                          <FormattedText text={hit.potentialEffect} fallback="غير موثق" />
                        </div>
                      </div>
                      <div>
                        <div className="font-bold mb-1">توصية مهنية للمراجعة:</div>
                        <div className="leading-relaxed">
                          <FormattedText
                            text={hit.recommendation}
                            fallback="مراجعة الطبيب المعالج ومراقبة المريض سريرياً؛ لا يُوقف العلاج تلقائياً."
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] opacity-90">
                      <div className="flex items-center gap-2">
                        <span>المرجع الطبي: {hit.referenceName}</span>
                        {hit.referenceUrl && (
                          <a
                            href={hit.referenceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 underline font-semibold"
                          >
                            <span>فتح المصدر</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                      <span className="font-mono">
                        آخر تحديث: {new Date(hit.updatedAt).toLocaleDateString('ar-EG')}
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Optional FDA Official Label Results */}
      {fdaError && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
          {fdaError}
        </div>
      )}

      {fdaResults.length > 0 && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              مقتطفات قسم التداخلات من نشرات FDA الرسمية (غير مؤكدة حتى مراجعتك)
            </h2>
          </div>

          <div className="space-y-4">
            {fdaResults.map((group) => (
              <div key={group.query} className="space-y-2">
                <div className="text-xs font-bold text-sky-700 dark:text-sky-400" dir="ltr">
                  Query: {group.query}
                </div>
                {group.labels.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    لا توجد نشرة مطابقة في OpenFDA لهذا الاسم.
                  </p>
                ) : (
                  group.labels.map((lbl, idx) => (
                    <div
                      key={`${lbl.setId}-${idx}`}
                      className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 space-y-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 dark:text-white" dir="ltr">
                          {lbl.brandName || lbl.genericName} ({lbl.genericName})
                        </span>
                        <div className="flex items-center gap-3 text-[11px] text-slate-500">
                          {lbl.effectiveDate && <span>تحديث FDA: {lbl.effectiveDate}</span>}
                          <a
                            href={lbl.fdaUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 font-semibold hover:underline"
                          >
                            <span>DailyMed / FDA</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      </div>
                      <p className="text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line" dir="ltr">
                        {lbl.interactionsText || 'لا يوجد نص قسم Drug Interactions في هذه النشرة.'}
                      </p>
                    </div>
                  ))
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Manual Interaction Rules Builder & Registry */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSaveRule}
          className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3.5"
        >
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {editingRuleId ? 'تعديل قاعدة تداخل دوائي' : 'إضافة تداخل دوائي يدوياً ومراجعته'}
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                المادة / الدواء الأول
              </label>
              <input
                type="text"
                dir="ltr"
                required
                value={substanceA}
                onChange={(e) => setSubstanceA(e.target.value)}
                placeholder="e.g. Warfarin"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                المادة / الدواء الثاني
              </label>
              <input
                type="text"
                dir="ltr"
                required
                value={substanceB}
                onChange={(e) => setSubstanceB(e.target.value)}
                placeholder="e.g. Aspirin"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              مستوى التداخل (Severity)
            </label>
            <select
              value={severity}
              onChange={(e) =>
                setSeverity(e.target.value as 'major' | 'moderate' | 'minor' | 'unknown')
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="major">Major — تداخل كبير / خطير</option>
              <option value="moderate">Moderate — تداخل متوسط</option>
              <option value="minor">Minor — تداخل بسيط</option>
              <option value="unknown">Unknown — غير محدد</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              سبب التداخل وآلية حدوثه
            </label>
            <RichTextEditor
              rows={2}
              compact
              toolbarMode="docked"
              value={mechanism}
              onChange={setMechanism}
              placeholder="مثال: تثبيط إنزيم CYP2C9 أو تآزر مضاد للصفائح..."
              ariaLabel="سبب التداخل وآلية حدوثه"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              التأثير المحتمل
            </label>
            <RichTextEditor
              rows={2}
              compact
              toolbarMode="docked"
              value={potentialEffect}
              onChange={setPotentialEffect}
              placeholder="مثال: زيادة خطر النزيف أو ارتفاع تركيز الدواء بالدم..."
              ariaLabel="التأثير المحتمل"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              التوصية المهنية للمراجعة
            </label>
            <RichTextEditor
              rows={2}
              compact
              toolbarMode="docked"
              value={recommendation}
              onChange={setRecommendation}
              placeholder="مثال: مراجعة الطبيب المعالج لمراقبة INR أو تقييم البديل الأنسب..."
              ariaLabel="التوصية المهنية للمراجعة"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                المرجع الطبي
              </label>
              <input
                type="text"
                value={referenceName}
                onChange={(e) => setReferenceName(e.target.value)}
                placeholder="مثال: FDA Label / Lexicomp / BNF"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                رابط المرجع (اختياري)
              </label>
              <input
                type="url"
                dir="ltr"
                value={referenceUrl}
                onChange={(e) => setReferenceUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={reviewed}
              onChange={(e) => setReviewed(e.target.checked)}
              className="accent-emerald-600"
            />
            <span>تمت مراجعة المعلومة والتحقق منها صيدلانياً</span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-1">
            {editingRuleId && (
              <button
                type="button"
                onClick={() => {
                  setEditingRuleId(null);
                  setSubstanceA('');
                  setSubstanceB('');
                  setMechanism('');
                  setPotentialEffect('');
                  setRecommendation('');
                  setReferenceName('');
                  setReferenceUrl('');
                  setReviewed(false);
                }}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs"
              >
                إلغاء
              </button>
            )}
            <button
              type="submit"
              disabled={savingRule || !substanceA.trim() || !substanceB.trim()}
              className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold disabled:opacity-50"
            >
              {savingRule ? 'جاري الحفظ...' : editingRuleId ? 'تحديث التداخل' : 'حفظ قاعدة التداخل'}
            </button>
          </div>
        </form>

        {/* Saved Rules Registry */}
        <div className="lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              سجل التداخلات الموثقة ({interactionRules.length})
            </h2>
            <input
              type="text"
              value={ruleSearch}
              onChange={(e) => setRuleSearch(e.target.value)}
              placeholder="بحث في القواعد..."
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs w-48"
            />
          </div>

          {filteredRules.length === 0 ? (
            <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد قواعد تداخلات مضافة يدوياً حتى الآن. أضف التداخلات الموثوقة من النموذج المجاور لتظهر تلقائياً عند الفحص.
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredRules.map((rule) => {
                const cfg = SEVERITY_CONFIG[rule.severity];
                return (
                  <div
                    key={rule.id}
                    className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="text-sm font-bold text-slate-900 dark:text-white" dir="ltr">
                          {rule.substanceA} × {rule.substanceB}
                        </div>
                        <div className="flex items-center gap-2 text-[11px]">
                          <span className="font-semibold text-sky-700 dark:text-sky-400">
                            {cfg.labelEn}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="inline-flex items-center gap-1 text-slate-500">
                            {rule.reviewed ? (
                              <>
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                <span>مُراجع</span>
                              </>
                            ) : (
                              <span>غير مراجع بعد</span>
                            )}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingRuleId(rule.id);
                            setSubstanceA(rule.substanceA);
                            setSubstanceB(rule.substanceB);
                            setSeverity(rule.severity);
                            setMechanism(rule.mechanism);
                            setPotentialEffect(rule.potentialEffect);
                            setRecommendation(rule.recommendation);
                            setReferenceName(rule.referenceName);
                            setReferenceUrl(rule.referenceUrl);
                            setReviewed(rule.reviewed);
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="تعديل"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteInteractionRule(rule.id);
                            await onDataChanged();
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                          title="حذف"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {hasRichTextContent(rule.mechanism) && (
                      <div className="text-xs text-slate-600 dark:text-slate-300">
                        <FormattedText text={rule.mechanism} />
                      </div>
                    )}
                    {rule.referenceName && (
                      <div className="text-[11px] text-slate-400">المرجع: {rule.referenceName}</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};

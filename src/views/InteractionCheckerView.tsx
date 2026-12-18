import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  ExternalLink,
  FilePlus2,
  Globe,
  History,
  Info,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import type { DrugFull, InteractionRule, InteractionSeverity } from '../types/pharmacology';
import type {
  AiInteractionResearchResponse,
  ClinicalInteractionPairResult,
  InteractionEvidenceStatus,
  InteractionOriginIndicator,
} from '../../shared/interactionTypes';
import {
  deleteDrugInteractionFromFile,
  deleteInteractionRule,
  normalizeText,
  saveInteractionRule,
} from '../db/database';
import { fetchOpenFdaLabels, type OpenFdaLabelSnippet } from '../utils/openFdaLookup';
import {
  loadInteractionAuditMetaMap,
  runExternalInteractionResearch,
  saveInteractionAuditMeta,
  severityRankOrder,
  substancesOrAliasesMatch,
  type InteractionExtendedAuditMeta,
} from '../utils/interactionResearch';
import {
  aiPairToSaveDraft,
  SaveInteractionToDrugModal,
  type SaveInteractionDraft,
} from '../components/SaveInteractionToDrugModal';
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
  rawId: string;
  auditKey: string;
  source: 'drug-record' | 'rule';
  drugALabel: string;
  drugBLabel: string;
  drugIdA?: string;
  drugIdB?: string;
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
  { label: string; labelEn: string; classes: string; badgeClasses: string }
> = {
  major: {
    label: 'تداخل كبير / خطير',
    labelEn: 'Major',
    classes:
      'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200',
    badgeClasses:
      'bg-rose-100 dark:bg-rose-900/60 text-rose-800 dark:text-rose-200 border border-rose-300 dark:border-rose-700',
  },
  moderate: {
    label: 'تداخل متوسط',
    labelEn: 'Moderate',
    classes:
      'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200',
    badgeClasses:
      'bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-700',
  },
  minor: {
    label: 'تداخل بسيط',
    labelEn: 'Minor',
    classes:
      'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200',
    badgeClasses:
      'bg-sky-100 dark:bg-sky-900/60 text-sky-800 dark:text-sky-200 border border-sky-300 dark:border-sky-700',
  },
  unknown: {
    label: 'مستوى غير محدد',
    labelEn: 'Unknown',
    classes:
      'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200',
    badgeClasses:
      'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700',
  },
};

const EVIDENCE_BADGE: Record<InteractionEvidenceStatus, { label: string; classes: string }> = {
  proven: {
    label: 'موثق سريرياً (Proven)',
    classes: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300',
  },
  probable: {
    label: 'محتمل سريرياً (Probable)',
    classes: 'bg-sky-100 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300',
  },
  theoretical: {
    label: 'تداخل نظري / محتمل (Theoretical)',
    classes: 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300',
  },
  insufficient: {
    label: 'دليل غير كافٍ (Insufficient)',
    classes: 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300',
  },
};

const ORIGIN_BADGE: Record<InteractionOriginIndicator, { label: string; classes: string }> = {
  local_db: {
    label: 'موجود في قاعدة البيانات المحلية',
    classes: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300',
  },
  external_discovered: {
    label: 'مكتشف من بحث خارجي',
    classes: 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300',
  },
  multi_source_verified: {
    label: 'تم التحقق منه من أكثر من مصدر',
    classes: 'bg-sky-100 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300',
  },
  needs_review: {
    label: 'يحتاج إلى مراجعة علمية إضافية',
    classes: 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300',
  },
};

function isSafeHttpUrl(url?: string): boolean {
  return Boolean(url && /^https?:\/\//i.test(url.trim()));
}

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

  // Network state (offline mode preserves local checks & hides false external promises)
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );

  // AI Clinical Research state
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiResult, setAiResult] = useState<AiInteractionResearchResponse | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);

  // Optional FDA live raw-label lookup state
  const [fdaLoading, setFdaLoading] = useState(false);
  const [fdaError, setFdaError] = useState('');
  const [fdaResults, setFdaResults] = useState<Array<{ query: string; labels: OpenFdaLabelSnippet[] }>>([]);

  // Audit metadata for saved interactions (origin badges, extra references, edit history)
  const [auditMetaMap, setAuditMetaMap] = useState<Record<string, InteractionExtendedAuditMeta>>({});
  const [expandedAuditKeys, setExpandedAuditKeys] = useState<Record<string, boolean>>({});
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);

  // Quick inline source addition for existing saved rules
  const [addingSourceForRuleId, setAddingSourceForRuleId] = useState<string | null>(null);
  const [inlineSourceTitle, setInlineSourceTitle] = useState('');
  const [inlineSourceUrl, setInlineSourceUrl] = useState('');

  // Modal & status toast for "إضافة التداخل إلى ملف الدواء"
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveDraft, setSaveDraft] = useState<SaveInteractionDraft | null>(null);
  const [statusToast, setStatusToast] = useState('');

  // Registry tabs ('rules' vs 'drug-files')
  const [registryTab, setRegistryTab] = useState<'rules' | 'drug-files'>('rules');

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

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    let active = true;
    loadInteractionAuditMetaMap().then((map) => {
      if (active) setAuditMetaMap(map);
    });
    return () => {
      active = false;
    };
  }, [interactionRules, drugs]);

  useEffect(() => {
    return () => {
      aiAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!statusToast) return;
    const t = window.setTimeout(() => setStatusToast(''), 5500);
    return () => window.clearTimeout(t);
  }, [statusToast]);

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

  // Extract unique active/generic substances for AI clinical research
  const activeSearchSubstances = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of targets) {
      if (t.substances.length > 0) {
        for (const s of t.substances) {
          if (s.normalized && !map.has(s.normalized)) {
            map.set(s.normalized, s.name);
          }
        }
      } else if (t.drug?.genericName.trim()) {
        const g = t.drug.genericName.trim();
        const ng = normalizeText(g);
        if (ng && !map.has(ng)) map.set(ng, g);
      } else if (t.label.trim()) {
        const nl = normalizeText(t.label);
        if (nl && !map.has(nl)) map.set(nl, t.label.trim());
      }
    }
    return Array.from(map.values()).slice(0, 8);
  }, [targets]);

  // Evaluate pairwise interactions strictly from registered data using synonym/INN-USAN awareness
  const detectedHits = useMemo(() => {
    const hits: DetectedInteractionHit[] = [];
    const seen = new Set<string>();

    for (let i = 0; i < targets.length; i++) {
      for (let j = i + 1; j < targets.length; j++) {
        const tA = targets[i];
        const tB = targets[j];

        const aNames = [
          ...tA.substances.map((s) => s.name),
          tA.drug?.genericName || '',
          tA.drug?.brandName || '',
        ].filter(Boolean);
        const bNames = [
          ...tB.substances.map((s) => s.name),
          tB.drug?.genericName || '',
          tB.drug?.brandName || '',
        ].filter(Boolean);

        // 1. Check rules store (bidirectional + synonym equivalence)
        for (const rule of interactionRules) {
          const direct =
            aNames.some((x) => substancesOrAliasesMatch(x, rule.substanceA)) &&
            bNames.some((y) => substancesOrAliasesMatch(y, rule.substanceB));
          const reverse =
            aNames.some((x) => substancesOrAliasesMatch(x, rule.substanceB)) &&
            bNames.some((y) => substancesOrAliasesMatch(y, rule.substanceA));

          if (direct || reverse) {
            const key = `rule:${rule.id}:${tA.key}:${tB.key}`;
            if (!seen.has(key)) {
              seen.add(key);
              hits.push({
                id: key,
                rawId: rule.id,
                auditKey: `rule:${rule.id}`,
                source: 'rule',
                drugALabel: tA.label,
                drugBLabel: tB.label,
                drugIdA: tA.drug?.id,
                drugIdB: tB.drug?.id,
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

        // 2. Check Drug A's registered drugInteractions against Drug B
        if (tA.drug) {
          for (const inter of tA.drug.interactions) {
            const targetSub = inter.interactingSubstance || '';
            const interMeta = auditMetaMap[`drugInt:${inter.id}`];
            const linkedMatch = Boolean(
              tB.drug && interMeta?.linkedDrugIds?.includes(tB.drug.id)
            );
            if (linkedMatch || bNames.some((b) => substancesOrAliasesMatch(b, targetSub))) {
              const key = `rec:${inter.id}:${tB.key}`;
              if (!seen.has(key)) {
                seen.add(key);
                hits.push({
                  id: key,
                  rawId: inter.id,
                  auditKey: `drugInt:${inter.id}`,
                  source: 'drug-record',
                  drugALabel: tA.label,
                  drugBLabel: tB.label,
                  drugIdA: tA.drug.id,
                  drugIdB: tB.drug?.id,
                  substanceA: tA.substances[0]?.name || tA.label,
                  substanceB: inter.interactingSubstance,
                  severity: mapSeverity(inter.severity),
                  mechanism: inter.mechanism || inter.description || 'مسجل في بطاقة الدواء المحلية.',
                  potentialEffect:
                    inter.effect ||
                    inter.description ||
                    'يرجى مراجعة بطاقة الدواء أو النشرة الدوائية المعتمدة.',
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

        // 3. Check Drug B's registered drugInteractions against Drug A
        if (tB.drug) {
          for (const inter of tB.drug.interactions) {
            const targetSub = inter.interactingSubstance || '';
            const interMeta = auditMetaMap[`drugInt:${inter.id}`];
            const linkedMatch = Boolean(
              tA.drug && interMeta?.linkedDrugIds?.includes(tA.drug.id)
            );
            if (linkedMatch || aNames.some((a) => substancesOrAliasesMatch(a, targetSub))) {
              const key = `rec:${inter.id}:${tA.key}`;
              if (!seen.has(key)) {
                seen.add(key);
                hits.push({
                  id: key,
                  rawId: inter.id,
                  auditKey: `drugInt:${inter.id}`,
                  source: 'drug-record',
                  drugALabel: tB.label,
                  drugBLabel: tA.label,
                  drugIdA: tB.drug.id,
                  drugIdB: tA.drug?.id,
                  substanceA: tB.substances[0]?.name || tB.label,
                  substanceB: inter.interactingSubstance,
                  severity: mapSeverity(inter.severity),
                  mechanism: inter.mechanism || inter.description || 'مسجل في بطاقة الدواء المحلية.',
                  potentialEffect:
                    inter.effect ||
                    inter.description ||
                    'يرجى مراجعة بطاقة الدواء أو النشرة الدوائية المعتمدة.',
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

    return hits.sort((a, b) => severityRankOrder(a.severity) - severityRankOrder(b.severity));
  }, [targets, interactionRules, auditMetaMap]);

  const handleRunAiResearch = async (forceRefresh = false) => {
    if (activeSearchSubstances.length < 2) {
      setAiError('يرجى إضافة دواءين أو مادتين فعالتين على الأقل لتشغيل البحث الذكي.');
      return;
    }

    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;

    setAiLoading(true);
    setAiError('');

    try {
      const response = await runExternalInteractionResearch({
        substances: activeSearchSubstances,
        forceRefresh,
        signal: controller.signal,
      });
      if (!controller.signal.aborted) {
        setAiResult(response);
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return;
      }
      setAiError(
        err instanceof Error
          ? err.message
          : 'تعذر إتمام البحث الخارجي بالذكاء الاصطناعي والمراجع العالمية.'
      );
    } finally {
      if (!controller.signal.aborted) {
        setAiLoading(false);
      }
    }
  };

  const handleCancelAiResearch = () => {
    aiAbortRef.current?.abort();
    aiAbortRef.current = null;
    setAiLoading(false);
  };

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

  const findTargetDrugIdsForSubstance = (substance: string): string[] => {
    const ids: string[] = [];
    for (const t of targets) {
      if (!t.drug) continue;
      const names = [
        t.drug.genericName,
        t.drug.brandName,
        ...t.substances.map((s) => s.name),
      ].filter(Boolean);
      if (names.some((n) => substancesOrAliasesMatch(n, substance))) {
        ids.push(t.drug.id);
      }
    }
    return ids;
  };

  const findLocalMatchForAiPair = (pair: ClinicalInteractionPairResult): DetectedInteractionHit | null => {
    return (
      detectedHits.find(
        (hit) =>
          (substancesOrAliasesMatch(hit.substanceA, pair.substanceA) &&
            substancesOrAliasesMatch(hit.substanceB, pair.substanceB)) ||
          (substancesOrAliasesMatch(hit.substanceA, pair.substanceB) &&
            substancesOrAliasesMatch(hit.substanceB, pair.substanceA))
      ) || null
    );
  };

  const openSavePairModal = (pair: ClinicalInteractionPairResult) => {
    const idsA = findTargetDrugIdsForSubstance(pair.canonicalA || pair.substanceA);
    const idsB = findTargetDrugIdsForSubstance(pair.canonicalB || pair.substanceB);
    const draft = aiPairToSaveDraft(pair, idsA[0] || null, idsB[0] || null);
    draft.preferredDrugIdsA = idsA;
    draft.preferredDrugIdsB = idsB;
    setSaveDraft(draft);
    setSaveModalOpen(true);
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!substanceA.trim() || !substanceB.trim()) return;
    setSavingRule(true);
    try {
      const saved = await saveInteractionRule({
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
      const nowIso = new Date().toISOString();
      const prevMeta = auditMetaMap[`rule:${saved.id}`];
      const nextMap = await saveInteractionAuditMeta(`rule:${saved.id}`, {
        origin: prevMeta?.origin || 'local',
        sources: isSafeHttpUrl(referenceUrl)
          ? [
              {
                sourceName: referenceName || 'مرجع محلي',
                sourceCategory: 'ClinicalReference',
                title: referenceName || referenceUrl,
                url: referenceUrl.trim(),
              },
            ]
          : prevMeta?.sources || [],
        addedAt: prevMeta?.addedAt || nowIso,
        lastCheckedAt: nowIso,
        editEntry: {
          at: nowIso,
          action: editingRuleId ? 'updated' : 'created',
          summary: editingRuleId
            ? 'تم تعديل قاعدة التداخل من النموذج اليدوي'
            : 'تمت إضافة قاعدة تداخل جديدة محلياً',
        },
      });
      setAuditMetaMap(nextMap);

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
      setStatusToast('تم حفظ قاعدة التداخل في السجل المحلي بنجاح.');
    } finally {
      setSavingRule(false);
    }
  };

  const handleAddInlineSourceToRule = async (rule: InteractionRule) => {
    const title = inlineSourceTitle.trim();
    const url = inlineSourceUrl.trim();
    if (!title && !url) return;
    if (url && !isSafeHttpUrl(url)) {
      setStatusToast('يرجى إدخال رابط يبدأ بـ https:// أو http://');
      return;
    }

    const nowIso = new Date().toISOString();
    const prevMeta = auditMetaMap[`rule:${rule.id}`];
    const nextMap = await saveInteractionAuditMeta(`rule:${rule.id}`, {
      origin: prevMeta?.origin || 'local',
      sources: [
        {
          sourceName: title || 'مرجع علمي إضافي',
          sourceCategory: 'ClinicalReference',
          title: title || url,
          url: url || rule.referenceUrl || '',
        },
      ],
      addedAt: prevMeta?.addedAt || rule.createdAt,
      lastCheckedAt: nowIso,
      editEntry: {
        at: nowIso,
        action: 'source_added',
        summary: `تمت إضافة مصدر علمي إضافي: ${title || url}`,
      },
    });
    setAuditMetaMap(nextMap);
    setAddingSourceForRuleId(null);
    setInlineSourceTitle('');
    setInlineSourceUrl('');
    setStatusToast('تمت إضافة المصدر العلمي الإضافي وتحديث سجل التعديل.');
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

  const savedDrugInteractions = useMemo(() => {
    const rows: Array<{
      drug: DrugFull;
      interaction: DrugFull['interactions'][number];
    }> = [];
    for (const d of drugs) {
      for (const inter of d.interactions) {
        rows.push({ drug: d, interaction: inter });
      }
    }
    const q = normalizeText(ruleSearch);
    if (!q) return rows;
    return rows.filter((row) =>
      normalizeText(
        `${row.drug.brandName} ${row.drug.genericName} ${row.interaction.interactingSubstance} ${stripRichTextFormatting(row.interaction.mechanism || '')} ${stripRichTextFormatting(row.interaction.effect || '')} ${row.interaction.sourceName || ''}`
      ).includes(q)
    );
  }, [drugs, ruleSearch]);

  const sortedAiPairs = useMemo(() => {
    if (!aiResult?.pairwiseInteractions) return [];
    return [...aiResult.pairwiseInteractions].sort(
      (a, b) => severityRankOrder(a.severity) - severityRankOrder(b.severity)
    );
  }, [aiResult]);

  const sortedCumulative = useMemo(() => {
    if (!aiResult?.cumulativeInteractions) return [];
    return [...aiResult.cumulativeInteractions].sort(
      (a, b) => severityRankOrder(a.severity) - severityRankOrder(b.severity)
    );
  }, [aiResult]);

  const renderOriginBadge = (origin?: 'local' | 'ai_external' | 'multi_source_verified') => {
    if (origin === 'multi_source_verified') {
      return (
        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-100 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300">
          تم التحقق من عدة مصادر
        </span>
      );
    }
    if (origin === 'ai_external') {
      return (
        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300">
          مكتشف من بحث خارجي
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300">
        محلي
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            فاحص التداخلات الدوائية الذكي (AI Drug Interaction Checker)
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            فحص تلقائي في قاعدة بياناتك المحلية أولاً، مع بحث سريري متقدم بالذكاء الاصطناعي والمراجع العالمية وحفظ معتمد داخل ملفات الأدوية
          </p>
        </div>
        {!isOnline && (
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs font-semibold text-amber-800 dark:text-amber-200">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>وضع عدم الاتصال: الفحص المحلي يعمل، والبحث الخارجي غير متاح</span>
          </div>
        )}
      </div>

      {statusToast && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-xs font-semibold text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>{statusToast}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusToast('')}
            className="text-emerald-700 dark:text-emerald-300 hover:opacity-75"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Clinical Limitation Banner */}
      <div className="p-4 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
        <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
        <div className="space-y-1 leading-relaxed">
          <div className="font-bold">تنبيه مهني وحدود الفحص السريري</div>
          <p>
            يبدأ النظام بفحص قاعدة بياناتك المحلية (مع مطابقة المرادفات الدوائية الشائعة)، وعند غياب أو نقص البيانات يمكنك تشغيل البحث الخارجي بالذكاء الاصطناعي والمراجع العالمية (OpenFDA, DailyMed, PubMed, MedlinePlus, والبحث الموثق). لا يعني عدم وجود نتيجة محلية أمان الجمع تلقائياً، ولا يُعتمد أي إجراء علاجي دون مراجعة الصيدلي أو الطبيب المختص.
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
              placeholder="أو أضف مادة علمية مباشرة للفحص (مثل: Warfarin, Clarithromycin)"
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
                {activeSearchSubstances.length >= 3 && (
                  <span className="mr-2 text-[11px] text-indigo-600 dark:text-indigo-400 font-normal">
                    · وضع تحليل متعدد الأدوية (ثنائي + تراكمي)
                  </span>
                )}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {targets.length >= 2 && (
                  <>
                    {aiLoading ? (
                      <button
                        type="button"
                        onClick={handleCancelAiResearch}
                        className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs font-semibold hover:bg-rose-100"
                      >
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>إلغاء البحث</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleRunAiResearch(false)}
                        disabled={!isOnline}
                        className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-gradient-to-l from-indigo-600 to-sky-600 hover:from-indigo-700 hover:to-sky-700 text-white text-xs font-semibold shadow-sm disabled:opacity-50"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>بحث سريري متقدم بالذكاء الاصطناعي والمراجع العالمية</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleCheckOpenFda}
                      disabled={fdaLoading || !isOnline}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 text-xs font-semibold hover:bg-sky-100 dark:hover:bg-sky-900/50 disabled:opacity-50"
                    >
                      <Globe className="w-3.5 h-3.5" />
                      <span>{fdaLoading ? 'جاري البحث في FDA...' : 'مقتطفات نشرة FDA'}</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    aiAbortRef.current?.abort();
                    setAiLoading(false);
                    setSelectedDrugIds([]);
                    setManualSubstances([]);
                    setAiResult(null);
                    setAiError('');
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
                      setAiResult(null);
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
            أضف دواءين أو مادتين علميتين على الأقل لبدء فحص التداخلات
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            يمكنك اختيار الأدوية من الموسوعة أو كتابة الأسماء العلمية مباشرة (حتى للمواد غير المضافة محلياً)، مع دعم 3 أدوية أو أكثر والربط التلقائي مع المراجع العالمية.
          </p>
        </div>
      ) : (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              1. نتائج الفحص في قاعدة البيانات المحلية ({detectedHits.length})
            </h2>
            {detectedHits.length > 0 && !aiResult && !aiLoading && (
              <button
                type="button"
                disabled={!isOnline}
                onClick={() => handleRunAiResearch(false)}
                className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline inline-flex items-center gap-1 disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>التحقق الإضافي عبر الذكاء الاصطناعي والمراجع العالمية</span>
              </button>
            )}
          </div>

          {detectedHits.length === 0 ? (
            <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1.5 max-w-2xl">
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    لا توجد بيانات مسجلة محلياً لهذا التوليف الدوائي
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    عدم وجود نتيجة في قاعدة البيانات المحلية <strong>لا يعني عدم وجود تداخل طبي</strong>. انتقل الآن إلى البحث السريري المتقدم لفحص OpenFDA وDailyMed وPubMed وMedlinePlus والبحث الطبي بالذكاء الاصطناعي.
                  </p>
                </div>
                {aiLoading ? (
                  <button
                    type="button"
                    onClick={handleCancelAiResearch}
                    className="px-4 py-2 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs font-semibold inline-flex items-center gap-2 shrink-0"
                  >
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>إلغاء البحث الخارجي</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!isOnline}
                    onClick={() => handleRunAiResearch(false)}
                    className="px-4 py-2.5 rounded-xl bg-gradient-to-l from-indigo-600 to-sky-600 hover:from-indigo-700 hover:to-sky-700 text-white text-xs font-semibold inline-flex items-center gap-2 shadow-sm shrink-0 disabled:opacity-50"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>بحث بالذكاء الاصطناعي والمراجع العالمية</span>
                  </button>
                )}
              </div>
              {!isOnline && (
                <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200">
                  أنت غير متصل بالإنترنت حالياً؛ يتعذر تشغيل البحث الخارجي حتى يعود الاتصال، بينما يستمر فحص القواعد وملفات الأدوية المحفوظة محلياً.
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {detectedHits.map((hit) => {
                const cfg = SEVERITY_CONFIG[hit.severity];
                const meta = auditMetaMap[hit.auditKey];
                return (
                  <article key={hit.id} className={`p-5 rounded-2xl border space-y-3 ${cfg.classes}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span className="text-sm font-bold">
                          {hit.drugALabel} × {hit.drugBLabel}
                        </span>
                        <span className="text-xs font-mono opacity-80" dir="ltr">
                          ({hit.substanceA} + {hit.substanceB})
                        </span>
                        {renderOriginBadge(meta?.origin)}
                      </div>
                      <div className="flex items-center gap-2 text-xs font-bold">
                        <span>
                          {cfg.label} ({cfg.labelEn})
                        </span>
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

                    {meta && (meta.possibleComplications || meta.monitoringAndDoseGuidance || meta.warningSigns) && (
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[11px] bg-white/60 dark:bg-slate-950/40 p-3 rounded-xl text-slate-700 dark:text-slate-300">
                        {meta.possibleComplications && (
                          <div>
                            <span className="font-bold">المضاعفات المحتملة: </span>
                            <span>{meta.possibleComplications}</span>
                          </div>
                        )}
                        {meta.monitoringAndDoseGuidance && (
                          <div>
                            <span className="font-bold">المراقبة وتعديل الجرعة: </span>
                            <span>{meta.monitoringAndDoseGuidance}</span>
                          </div>
                        )}
                        {meta.warningSigns && (
                          <div>
                            <span className="font-bold">علامات الخطر: </span>
                            <span>{meta.warningSigns}</span>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] opacity-90">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>المرجع الطبي: {hit.referenceName}</span>
                        {isSafeHttpUrl(hit.referenceUrl) && (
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
                        {meta?.sources
                          ?.filter((s) => isSafeHttpUrl(s.url) && s.url !== hit.referenceUrl)
                          .slice(0, 3)
                          .map((s, idx) => (
                            <a
                              key={`${s.url}-${idx}`}
                              href={s.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 underline"
                            >
                              <span>{s.sourceName}</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ))}
                      </div>
                      <div className="flex items-center gap-3">
                        {hit.source === 'rule' && (hit.drugIdA || hit.drugIdB) && (
                          <button
                            type="button"
                            onClick={() => {
                              setSaveDraft({
                                substanceA: hit.substanceA,
                                substanceB: hit.substanceB,
                                severity: hit.severity,
                                mechanism: stripRichTextFormatting(hit.mechanism),
                                clinicalEffect: stripRichTextFormatting(hit.potentialEffect),
                                recommendation: stripRichTextFormatting(hit.recommendation),
                                sources: isSafeHttpUrl(hit.referenceUrl)
                                  ? [
                                      {
                                        sourceName: hit.referenceName,
                                        sourceCategory: 'LocalDB',
                                        title: hit.referenceName,
                                        url: hit.referenceUrl,
                                      },
                                    ]
                                  : [],
                                preferredDrugIdA: hit.drugIdA,
                                preferredDrugIdB: hit.drugIdB,
                                origin: meta?.origin || 'local',
                              });
                              setSaveModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/80 dark:bg-slate-900/80 font-semibold hover:underline"
                          >
                            <FilePlus2 className="w-3 h-3" />
                            <span>إضافة إلى ملف الدواء</span>
                          </button>
                        )}
                        <span className="font-mono">
                          آخر تحديث: {new Date(hit.updatedAt).toLocaleDateString('ar-EG')}
                        </span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* AI Clinical Research Loading / Error / Full Results */}
      {aiLoading && (
        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Loader2 className="w-5 h-5 text-indigo-600 dark:text-indigo-400 animate-spin shrink-0" />
            <div className="space-y-0.5">
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                جاري فحص المراجع الطبية العالمية وتحليل التداخلات سريرياً...
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                يتم الاستعلام المتوازي من OpenFDA وDailyMed وPubMed وRxNorm/MedlinePlus والبحث الموثق (بما في ذلك تحليل التداخلات المتعددة والمرادفات العلمية).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCancelAiResearch}
            className="px-3.5 py-1.5 rounded-xl border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/30"
          >
            إلغاء البحث
          </button>
        </div>
      )}

      {aiError && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-3">
          <span>{aiError}</span>
          {isOnline && targets.length >= 2 && (
            <button
              type="button"
              onClick={() => handleRunAiResearch(true)}
              className="px-3 py-1 rounded-lg bg-rose-600 text-white font-semibold shrink-0"
            >
              إعادة المحاولة
            </button>
          )}
        </div>
      )}

      {aiResult && (
        <section className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-900/70 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    2. نتائج البحث السريري بالذكاء الاصطناعي والمراجع العالمية
                  </h2>
                  {aiResult.fromCache && (
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                      من الذاكرة المؤقتة
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  تاريخ البحث: {new Date(aiResult.searchedAt).toLocaleString('ar-EG')}
                  {aiResult.aiStatusMessageAr ? ` · ${aiResult.aiStatusMessageAr}` : ''}
                </p>
              </div>
              <button
                type="button"
                disabled={aiLoading || !isOnline}
                onClick={() => handleRunAiResearch(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>تحديث البحث من الإنترنت</span>
              </button>
            </div>

            {/* Normalized Substances & Synonym Recognition */}
            {aiResult.normalizedSubstances.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {aiResult.normalizedSubstances.map((item) => (
                  <div
                    key={item.input}
                    className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-[11px]"
                    dir="ltr"
                  >
                    <span className="font-bold text-slate-900 dark:text-white">
                      {item.canonicalGeneric || item.input}
                    </span>
                    {item.recognizedSynonyms.length > 0 && (
                      <span className="text-slate-500 dark:text-slate-400">
                        {' '}
                        ({item.recognizedSynonyms.slice(0, 3).join(', ')})
                      </span>
                    )}
                    {item.rxcui && (
                      <span className="text-sky-600 dark:text-sky-400 ml-1">
                        [RxCUI:{item.rxcui}]
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Checked Global Medical Sources Audit */}
            {aiResult.checkedSources.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  المصادر الطبية التي تم فحصها فعلياً:
                </div>
                <div className="flex flex-wrap gap-2">
                  {aiResult.checkedSources.map((src) => {
                    const cls =
                      src.status === 'ok'
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                        : src.status === 'empty'
                        ? 'bg-slate-50 dark:bg-slate-950/50 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200';
                    return (
                      <div
                        key={src.sourceId}
                        title={src.detail}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] flex items-center gap-1.5 ${cls}`}
                      >
                        <span className="font-bold">{src.sourceName}</span>
                        <span className="opacity-80">· {src.detail}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {aiResult.generalClinicalNoteAr && (
              <div className="p-3 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 text-xs text-sky-900 dark:text-sky-200 leading-relaxed">
                {aiResult.generalClinicalNoteAr}
              </div>
            )}
          </div>

          {/* 3+ Multi-Drug Cumulative / Synergistic Risks */}
          {sortedCumulative.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                <span>تحليل المخاطر التراكمية لتعدد الأدوية ({sortedCumulative.length})</span>
              </h3>
              {sortedCumulative.map((cum) => {
                const cfg = SEVERITY_CONFIG[cum.severity] || SEVERITY_CONFIG.unknown;
                const ev = EVIDENCE_BADGE[cum.evidenceStatus] || EVIDENCE_BADGE.insufficient;
                return (
                  <article key={cum.id} className={`p-5 rounded-2xl border space-y-3 ${cfg.classes}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="text-sm font-bold">{cum.interactionTitleAr}</div>
                        <div className="text-xs font-mono opacity-85" dir="ltr">
                          {cum.involvedSubstances.join(' + ')}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                        <span className={`px-2.5 py-0.5 rounded-full ${ev.classes}`}>
                          {cum.evidenceLevelAr || ev.label}
                        </span>
                        <span className={`px-2.5 py-0.5 rounded-full ${cfg.badgeClasses}`}>
                          {cfg.label} ({cfg.labelEn})
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs bg-white/80 dark:bg-slate-950/70 p-4 rounded-xl text-slate-800 dark:text-slate-200 leading-relaxed">
                      <div>
                        <span className="font-bold block mb-0.5">الآلية التراكمية:</span>
                        <p>{cum.mechanism}</p>
                      </div>
                      <div>
                        <span className="font-bold block mb-0.5">الخطر السريري التراكمي:</span>
                        <p>{cum.cumulativeClinicalRisk}</p>
                      </div>
                      <div>
                        <span className="font-bold block mb-0.5">المضاعفات المحتملة:</span>
                        <p>{cum.possibleComplications}</p>
                      </div>
                      <div>
                        <span className="font-bold block mb-0.5">إمكانية الجمع أو التجنب:</span>
                        <p>{cum.canCombineGuidance}</p>
                      </div>
                      <div>
                        <span className="font-bold block mb-0.5">المراقبة وتعديل الجرعة والبدائل:</span>
                        <p>{cum.monitoringAndDoseGuidance}</p>
                      </div>
                      <div>
                        <span className="font-bold block mb-0.5">علامات تستدعي الانتباه:</span>
                        <p>{cum.warningSigns}</p>
                      </div>
                      <div className="md:col-span-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                        <span className="font-bold block mb-0.5">التوصية السريرية:</span>
                        <p>{cum.recommendation}</p>
                      </div>
                    </div>

                    {cum.sources.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-semibold">المصادر:</span>
                        {cum.sources
                          .filter((s) => isSafeHttpUrl(s.url))
                          .map((s, idx) => (
                            <a
                              key={`${s.url}-${idx}`}
                              href={s.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 font-semibold hover:underline"
                            >
                              <span>{s.sourceName}</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {/* Pairwise AI Clinical Interaction Cards */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              التحليل السريري للتداخلات الثنائية ({sortedAiPairs.length})
            </h3>

            {sortedAiPairs.length === 0 ? (
              <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                لم يتم رصد تداخل مؤكد في المقتطفات المتاحة، ومع ذلك لا يُعد ذلك دليلاً قاطعاً على انعدام التداخل السريري في جميع الحالات الفردية. راجع النشرات الدوائية عند الشك.
              </div>
            ) : (
              sortedAiPairs.map((pair) => {
                const cfg = SEVERITY_CONFIG[pair.severity] || SEVERITY_CONFIG.unknown;
                const ev = EVIDENCE_BADGE[pair.evidenceStatus] || EVIDENCE_BADGE.insufficient;
                const origin = ORIGIN_BADGE[pair.originIndicator] || ORIGIN_BADGE.external_discovered;
                const localMatch = findLocalMatchForAiPair(pair);
                const hasConflict =
                  Boolean(localMatch) &&
                  pair.severity !== 'unknown' &&
                  localMatch!.severity !== 'unknown' &&
                  localMatch!.severity !== pair.severity;

                return (
                  <article key={pair.id} className={`p-5 rounded-2xl border space-y-3 ${cfg.classes}`}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <span className="text-sm font-bold" dir="ltr">
                            {pair.substanceA} × {pair.substanceB}
                          </span>
                          {(pair.canonicalA || pair.canonicalB) && (
                            <span className="text-[11px] opacity-80" dir="ltr">
                              ({pair.canonicalA || pair.substanceA} / {pair.canonicalB || pair.substanceB})
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className={`px-2 py-0.5 rounded-full font-semibold ${origin.classes}`}>
                            {origin.label}
                          </span>
                          {localMatch && (
                            <span className="px-2 py-0.5 rounded-full font-semibold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300">
                              موجود في قاعدة البيانات المحلية ({localMatch.severity})
                            </span>
                          )}
                          <span className={`px-2 py-0.5 rounded-full font-semibold ${ev.classes}`}>
                            {pair.evidenceLevelAr || ev.label}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-3 py-1 rounded-full text-xs font-bold ${cfg.badgeClasses}`}>
                          {cfg.label} ({cfg.labelEn})
                        </span>
                        <button
                          type="button"
                          onClick={() => openSavePairModal(pair)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold hover:opacity-90 shadow-sm"
                        >
                          <FilePlus2 className="w-3.5 h-3.5" />
                          <span>إضافة التداخل إلى ملف الدواء</span>
                        </button>
                      </div>
                    </div>

                    {hasConflict && localMatch && (
                      <div className="p-3 rounded-xl bg-rose-100/90 dark:bg-rose-950/70 border border-rose-300 dark:border-rose-700 text-xs text-rose-900 dark:text-rose-100 flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                          <div className="font-bold">
                            تنبيه اختلاف دليل علمي — يحتاج مراجعة الصيدلي
                          </div>
                          <p>
                            التقييم المسجل محلياً لهذا التداخل هو{' '}
                            <strong>{SEVERITY_CONFIG[localMatch.severity].labelEn}</strong>، بينما تشير المصادر الخارجية الحديثة إلى{' '}
                            <strong>{cfg.labelEn}</strong>. لم يتم تعديل بياناتك تلقائياً؛ يمكنك المراجعة والاختيار عبر «إضافة التداخل إلى ملف الدواء».
                          </p>
                        </div>
                      </div>
                    )}

                    {(pair.synonymsMatchedNote || pair.nameConfusionGuardNote) && (
                      <div className="flex flex-wrap gap-2 text-[11px] bg-white/60 dark:bg-slate-950/40 px-3 py-2 rounded-xl">
                        {pair.synonymsMatchedNote && <span>مرادفات: {pair.synonymsMatchedNote}</span>}
                        {pair.nameConfusionGuardNote && (
                          <span>· تمييز الأسماء المتشابهة: {pair.nameConfusionGuardNote}</span>
                        )}
                      </div>
                    )}

                    {/* 11-Point Structured Clinical Grid */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs bg-white/80 dark:bg-slate-950/70 p-4 rounded-xl text-slate-800 dark:text-slate-200 leading-relaxed">
                      <div>
                        <span className="font-bold block mb-0.5">سبب التداخل وآلية حدوثه (Mechanism):</span>
                        <p>{pair.mechanism}</p>
                      </div>
                      <div>
                        <span className="font-bold block mb-0.5">التأثير السريري المتوقع (Clinical Effect):</span>
                        <p>{pair.clinicalEffect}</p>
                      </div>
                      <div>
                        <span className="font-bold block mb-0.5">المضاعفات المحتملة:</span>
                        <p>{pair.possibleComplications}</p>
                      </div>
                      <div>
                        <span className="font-bold block mb-0.5">هل يمكن الجمع أم يجب التجنب؟</span>
                        <p>{pair.canCombineGuidance}</p>
                      </div>
                      <div>
                        <span className="font-bold block mb-0.5">المراقبة، تعديل الجرعة، أو البديل الأكثر أماناً:</span>
                        <p>{pair.monitoringAndDoseGuidance}</p>
                      </div>
                      <div>
                        <span className="font-bold block mb-0.5">علامات وأعراض تستدعي الانتباه:</span>
                        <p>{pair.warningSigns}</p>
                      </div>
                      <div className="md:col-span-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                        <span className="font-bold block mb-0.5">التوصية السريرية النهائية:</span>
                        <p>{pair.recommendation}</p>
                      </div>
                      {pair.sourceDiscrepancyNote && (
                        <div className="md:col-span-2 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200">
                          <strong>ملاحظة اختلاف المصادر:</strong> {pair.sourceDiscrepancyNote}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold">المصادر العلمية الموثقة:</span>
                        {pair.sources.filter((s) => isSafeHttpUrl(s.url)).length === 0 ? (
                          <span className="opacity-75">بحاجة لمراجعة مصدر إضافي مباشر</span>
                        ) : (
                          pair.sources
                            .filter((s) => isSafeHttpUrl(s.url))
                            .map((s, idx) => (
                              <a
                                key={`${s.url}-${idx}`}
                                href={s.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 font-semibold hover:underline"
                              >
                                <span>{s.sourceName}</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            ))
                        )}
                      </div>
                      <span className="font-mono opacity-80">
                        تاريخ البحث: {new Date(pair.searchedAt).toLocaleDateString('ar-EG')}
                      </span>
                    </div>
                  </article>
                );
              })
            )}
          </div>

          {/* Unassessable Pairs */}
          {aiResult.unassessablePairs.length > 0 && (
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                أزواج لم تتوفر أدلة كافية لتقييمها (لا يعني الأمان التلقائي):
              </div>
              <div className="space-y-1.5">
                {aiResult.unassessablePairs.map((u, i) => (
                  <div key={`${u.substanceA}-${u.substanceB}-${i}`} className="text-xs text-slate-600 dark:text-slate-300">
                    <span className="font-mono font-bold" dir="ltr">
                      {u.substanceA} × {u.substanceB}
                    </span>
                    <span> — {u.reasonAr}</span>
                  </div>
                ))}
              </div>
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
                          {isSafeHttpUrl(lbl.fdaUrl) && (
                            <a
                              href={lbl.fdaUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 font-semibold hover:underline"
                            >
                              <span>DailyMed / FDA</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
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

      {/* Manual Interaction Rules Builder & Enhanced Saved Registry */}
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

        {/* Saved Rules & Drug-File Interactions Registry */}
        <div className="lg:col-span-7 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setRegistryTab('rules')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                  registryTab === 'rules'
                    ? 'bg-sky-600 border-sky-600 text-white'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                سجل قواعد التداخلات ({interactionRules.length})
              </button>
              <button
                type="button"
                onClick={() => setRegistryTab('drug-files')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                  registryTab === 'drug-files'
                    ? 'bg-sky-600 border-sky-600 text-white'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                داخل ملفات الأدوية ({savedDrugInteractions.length})
              </button>
            </div>
            <input
              type="text"
              value={ruleSearch}
              onChange={(e) => setRuleSearch(e.target.value)}
              placeholder="بحث في السجل..."
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs w-48"
            />
          </div>

          {registryTab === 'rules' ? (
            filteredRules.length === 0 ? (
              <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
                لا توجد قواعد تداخلات مضافة حتى الآن. أضف التداخلات من النموذج المجاور أو عبر البحث السريري بالذكاء الاصطناعي.
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredRules.map((rule) => {
                  const cfg = SEVERITY_CONFIG[rule.severity];
                  const auditKey = `rule:${rule.id}`;
                  const meta = auditMetaMap[auditKey];
                  const isExpanded = Boolean(expandedAuditKeys[auditKey]);
                  const deleteConfirmId = `delete-rule:${rule.id}`;

                  return (
                    <div
                      key={rule.id}
                      className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-slate-900 dark:text-white" dir="ltr">
                              {rule.substanceA} × {rule.substanceB}
                            </span>
                            {renderOriginBadge(meta?.origin)}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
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
                            <span className="text-slate-400">·</span>
                            <span className="text-slate-400">
                              {new Date(rule.updatedAt).toLocaleDateString('ar-EG')}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setSaveDraft({
                                substanceA: rule.substanceA,
                                substanceB: rule.substanceB,
                                severity: rule.severity,
                                mechanism: stripRichTextFormatting(rule.mechanism),
                                clinicalEffect: stripRichTextFormatting(rule.potentialEffect),
                                recommendation: stripRichTextFormatting(rule.recommendation),
                                sources: isSafeHttpUrl(rule.referenceUrl)
                                  ? [
                                      {
                                        sourceName: rule.referenceName || 'مرجع محلي',
                                        sourceCategory: 'LocalDB',
                                        title: rule.referenceName || 'مرجع',
                                        url: rule.referenceUrl,
                                      },
                                    ]
                                  : meta?.sources || [],
                                origin: meta?.origin || 'local',
                              });
                              setSaveModalOpen(true);
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-950/30"
                            title="إضافة / ربط بملف دواء"
                          >
                            <FilePlus2 className="w-4 h-4" />
                          </button>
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
                            onClick={() =>
                              setConfirmDeleteKey((prev) =>
                                prev === deleteConfirmId ? null : deleteConfirmId
                              )
                            }
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                            title="حذف"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {confirmDeleteKey === deleteConfirmId && (
                        <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-rose-800 dark:text-rose-200">
                            هل تؤكد حذف هذه القاعدة من السجل المحلي؟
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(null)}
                              className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                            >
                              إلغاء
                            </button>
                            <button
                              type="button"
                              disabled={deletingKey === deleteConfirmId}
                              onClick={async () => {
                                setDeletingKey(deleteConfirmId);
                                try {
                                  await deleteInteractionRule(rule.id);
                                  setConfirmDeleteKey(null);
                                  await onDataChanged();
                                  setStatusToast('تم حذف قاعدة التداخل بنجاح.');
                                } finally {
                                  setDeletingKey(null);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold disabled:opacity-50"
                            >
                              {deletingKey === deleteConfirmId ? 'جاري الحذف...' : 'تأكيد الحذف'}
                            </button>
                          </div>
                        </div>
                      )}

                      {hasRichTextContent(rule.mechanism) && (
                        <div className="text-xs text-slate-600 dark:text-slate-300">
                          <FormattedText text={rule.mechanism} />
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                        <div className="flex flex-wrap items-center gap-2">
                          {rule.referenceName && <span>المرجع: {rule.referenceName}</span>}
                          {isSafeHttpUrl(rule.referenceUrl) && (
                            <a
                              href={rule.referenceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 hover:underline"
                            >
                              <span>رابط المرجع</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setAddingSourceForRuleId((prev) =>
                                prev === rule.id ? null : rule.id
                              );
                              setInlineSourceTitle('');
                              setInlineSourceUrl('');
                            }}
                            className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 hover:underline"
                          >
                            <BookOpen className="w-3 h-3" />
                            <span>+ مصدر</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedAuditKeys((prev) => ({
                                ...prev,
                                [auditKey]: !prev[auditKey],
                              }))
                            }
                            className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                          >
                            <History className="w-3 h-3" />
                            <span>المصادر والسجل</span>
                            {isExpanded ? (
                              <ChevronUp className="w-3 h-3" />
                            ) : (
                              <ChevronDown className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </div>

                      {addingSourceForRuleId === rule.id && (
                        <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 flex flex-wrap gap-2">
                          <input
                            type="text"
                            value={inlineSourceTitle}
                            onChange={(e) => setInlineSourceTitle(e.target.value)}
                            placeholder="اسم المرجع العلمي..."
                            className="flex-1 min-w-[120px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                          />
                          <input
                            type="url"
                            dir="ltr"
                            value={inlineSourceUrl}
                            onChange={(e) => setInlineSourceUrl(e.target.value)}
                            placeholder="https://..."
                            className="flex-1 min-w-[150px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                          />
                          <button
                            type="button"
                            onClick={() => handleAddInlineSourceToRule(rule)}
                            className="px-3 py-1 rounded-lg bg-sky-600 text-white text-[11px] font-semibold"
                          >
                            حفظ المصدر
                          </button>
                        </div>
                      )}

                      {isExpanded && (
                        <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 space-y-2 text-[11px]">
                          {meta?.sources && meta.sources.length > 0 && (
                            <div className="space-y-1">
                              <div className="font-bold text-slate-700 dark:text-slate-300">
                                المصادر الموثقة ({meta.sources.length}):
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {meta.sources.map((s, idx) =>
                                  isSafeHttpUrl(s.url) ? (
                                    <a
                                      key={`${s.url}-${idx}`}
                                      href={s.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sky-700 dark:text-sky-400 hover:underline"
                                    >
                                      <span>{s.sourceName}</span>
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  ) : (
                                    <span
                                      key={`${s.sourceName}-${idx}`}
                                      className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                                    >
                                      {s.sourceName}
                                    </span>
                                  )
                                )}
                              </div>
                            </div>
                          )}
                          <div className="space-y-1">
                            <div className="font-bold text-slate-700 dark:text-slate-300">
                              سجل الإضافة والتعديلات:
                            </div>
                            {meta?.editHistory && meta.editHistory.length > 0 ? (
                              <ul className="space-y-0.5 text-slate-600 dark:text-slate-400">
                                {meta.editHistory.slice(0, 5).map((entry, idx) => (
                                  <li key={idx}>
                                    <span className="font-mono">
                                      {new Date(entry.at).toLocaleDateString('ar-EG')}
                                    </span>{' '}
                                    — {entry.summary}
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <div className="text-slate-500">
                                تاريخ الإنشاء: {new Date(rule.createdAt).toLocaleDateString('ar-EG')}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : savedDrugInteractions.length === 0 ? (
            <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد تداخلات محفوظة داخل ملفات الأدوية حتى الآن. استخدم زر «إضافة التداخل إلى ملف الدواء» بعد أي فحص سريري.
            </div>
          ) : (
            <div className="space-y-2.5">
              {savedDrugInteractions.map(({ drug, interaction }) => {
                const sev = mapSeverity(interaction.severity);
                const cfg = SEVERITY_CONFIG[sev];
                const meta = auditMetaMap[`drugInt:${interaction.id}`];
                const deleteConfirmId = `delete-drugInt:${drug.id}:${interaction.id}`;

                return (
                  <div
                    key={`${drug.id}-${interaction.id}`}
                    className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenDrug(drug.id)}
                            className="text-sm font-bold text-sky-700 dark:text-sky-400 hover:underline"
                          >
                            {drug.brandName || drug.genericName}
                          </button>
                          <span className="text-slate-400">×</span>
                          <span className="text-sm font-bold text-slate-900 dark:text-white" dir="ltr">
                            {interaction.interactingSubstance}
                          </span>
                          {renderOriginBadge(meta?.origin)}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                          <span className="font-semibold">{cfg.labelEn}</span>
                          {interaction.sourceName && (
                            <>
                              <span>·</span>
                              <span>{interaction.sourceName}</span>
                            </>
                          )}
                          {isSafeHttpUrl(interaction.sourceUrl) && (
                            <a
                              href={interaction.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 hover:underline"
                            >
                              <span>فتح المصدر</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDeleteKey((prev) =>
                            prev === deleteConfirmId ? null : deleteConfirmId
                          )
                        }
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 shrink-0"
                        title="حذف من ملف الدواء"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {confirmDeleteKey === deleteConfirmId && (
                      <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-rose-800 dark:text-rose-200">
                          هل تؤكد حذف هذا التداخل من ملف الدواء «{drug.brandName || drug.genericName}»؟
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKey(null)}
                            className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                          >
                            إلغاء
                          </button>
                          <button
                            type="button"
                            disabled={deletingKey === deleteConfirmId}
                            onClick={async () => {
                              setDeletingKey(deleteConfirmId);
                              try {
                                await deleteDrugInteractionFromFile(drug.id, interaction.id);
                                setConfirmDeleteKey(null);
                                await onDataChanged();
                                setStatusToast('تم حذف التداخل من ملف الدواء بنجاح.');
                              } finally {
                                setDeletingKey(null);
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold disabled:opacity-50"
                          >
                            {deletingKey === deleteConfirmId ? 'جاري الحذف...' : 'تأكيد الحذف'}
                          </button>
                        </div>
                      </div>
                    )}

                    {(hasRichTextContent(interaction.mechanism) ||
                      hasRichTextContent(interaction.effect)) && (
                      <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                        {hasRichTextContent(interaction.mechanism) && (
                          <div>
                            <strong>الآلية:</strong> <FormattedText text={interaction.mechanism} />
                          </div>
                        )}
                        {hasRichTextContent(interaction.effect) && (
                          <div>
                            <strong>الأثر السريري:</strong> <FormattedText text={interaction.effect} />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <SaveInteractionToDrugModal
        open={saveModalOpen}
        draft={saveDraft}
        drugs={drugs}
        interactionRules={interactionRules}
        onClose={() => setSaveModalOpen(false)}
        onSaved={async (summaryAr) => {
          const nextMeta = await loadInteractionAuditMetaMap();
          setAuditMetaMap(nextMeta);
          await onDataChanged();
          setStatusToast(summaryAr);
        }}
      />
    </div>
  );
};

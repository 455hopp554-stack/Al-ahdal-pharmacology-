import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FilePlus2,
  Info,
  Loader2,
  Plus,
  Search,
  X,
} from 'lucide-react';
import type {
  DrugFull,
  DrugInteraction,
  InteractionRule,
} from '../types/pharmacology';
import type {
  ClinicalInteractionPairResult,
  InteractionCitationSource,
} from '../../shared/interactionTypes';
import {
  normalizeText,
  saveInteractionRule,
  upsertDrugInteractionInFile,
} from '../db/database';
import {
  expandSubstanceAliases,
  saveInteractionAuditMeta,
  substancesOrAliasesMatch,
} from '../utils/interactionResearch';

export interface SaveInteractionDraft {
  substanceA: string;
  substanceB: string;
  canonicalA?: string;
  canonicalB?: string;
  severity: 'major' | 'moderate' | 'minor' | 'unknown';
  mechanism: string;
  clinicalEffect: string;
  possibleComplications?: string;
  canCombineGuidance?: string;
  monitoringAndDoseGuidance?: string;
  warningSigns?: string;
  recommendation: string;
  evidenceLevelAr?: string;
  evidenceStatus?: 'proven' | 'probable' | 'theoretical' | 'insufficient';
  sources: InteractionCitationSource[];
  preferredDrugIdA?: string | null;
  preferredDrugIdB?: string | null;
  origin: 'ai_external' | 'multi_source_verified' | 'local';
}

interface SaveInteractionToDrugModalProps {
  open: boolean;
  draft: SaveInteractionDraft | null;
  drugs: DrugFull[];
  interactionRules: InteractionRule[];
  onClose: () => void;
  onSaved: (summaryAr: string) => Promise<void>;
}

function findBestMatchingDrugId(
  substance: string,
  drugs: DrugFull[],
  preferredId?: string | null
): string {
  if (preferredId && drugs.some((d) => d.id === preferredId)) {
    return preferredId;
  }
  const aliases = expandSubstanceAliases(substance);
  for (const d of drugs) {
    const names = [d.genericName, d.brandName, ...d.ingredients.map((i) => i.name)].filter(
      Boolean
    );
    if (names.some((n) => aliases.some((a) => substancesOrAliasesMatch(n, a)))) {
      return d.id;
    }
  }
  return '';
}

function findExistingDrugInteraction(
  drug: DrugFull | undefined,
  otherSubstance: string
): DrugInteraction | null {
  if (!drug) return null;
  return (
    drug.interactions.find((inter) =>
      substancesOrAliasesMatch(inter.interactingSubstance || '', otherSubstance)
    ) || null
  );
}

export const SaveInteractionToDrugModal: React.FC<SaveInteractionToDrugModalProps> = ({
  open,
  draft,
  drugs,
  interactionRules,
  onClose,
  onSaved,
}) => {
  const [drugIdA, setDrugIdA] = useState('');
  const [drugIdB, setDrugIdB] = useState('');
  const [searchDrugA, setSearchDrugA] = useState('');
  const [searchDrugB, setSearchDrugB] = useState('');
  const [saveToA, setSaveToA] = useState(false);
  const [saveToB, setSaveToB] = useState(false);
  const [saveAsLocalRule, setSaveAsLocalRule] = useState(true);
  const [allowOverwriteExisting, setAllowOverwriteExisting] = useState(false);

  const [severity, setSeverity] = useState<'major' | 'moderate' | 'minor' | 'unknown'>('moderate');
  const [mechanism, setMechanism] = useState('');
  const [clinicalEffect, setClinicalEffect] = useState('');
  const [recommendation, setRecommendation] = useState('');
  const [sourceName, setSourceName] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [extraSources, setExtraSources] = useState<InteractionCitationSource[]>([]);
  const [newExtraSourceTitle, setNewExtraSourceTitle] = useState('');
  const [newExtraSourceUrl, setNewExtraSourceUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!open || !draft) return;
    const matchA = findBestMatchingDrugId(draft.substanceA, drugs, draft.preferredDrugIdA);
    const matchB = findBestMatchingDrugId(draft.substanceB, drugs, draft.preferredDrugIdB);
    setDrugIdA(matchA);
    setDrugIdB(matchB && matchB !== matchA ? matchB : '');
    setSaveToA(Boolean(matchA));
    setSaveToB(Boolean(matchB && matchB !== matchA));
    setSaveAsLocalRule(true);
    setAllowOverwriteExisting(false);
    setSearchDrugA('');
    setSearchDrugB('');

    setSeverity(draft.severity);
    setMechanism(draft.mechanism || '');
    const combinedEffect = [
      draft.clinicalEffect,
      draft.possibleComplications ? `المضاعفات المحتملة: ${draft.possibleComplications}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    setClinicalEffect(combinedEffect);

    const combinedRec = [
      draft.recommendation,
      draft.canCombineGuidance ? `إمكانية الجمع: ${draft.canCombineGuidance}` : '',
      draft.monitoringAndDoseGuidance ? `المراقبة وتعديل الجرعة: ${draft.monitoringAndDoseGuidance}` : '',
      draft.warningSigns ? `علامات تستدعي الانتباه: ${draft.warningSigns}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    setRecommendation(combinedRec);

    const primarySrc = draft.sources[0];
    const originPrefix =
      draft.origin === 'multi_source_verified'
        ? 'بحث سريري متعدد المصادر'
        : 'مكتشف من بحث خارجي بالذكاء الاصطناعي';
    setSourceName(
      primarySrc ? `${originPrefix} — ${primarySrc.sourceName}` : originPrefix
    );
    setSourceUrl(primarySrc?.url || '');
    setExtraSources(draft.sources || []);
    setNewExtraSourceTitle('');
    setNewExtraSourceUrl('');
    setErrorMsg('');
  }, [open, draft, drugs]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, saving, onClose]);

  const drugMap = useMemo(() => new Map(drugs.map((d) => [d.id, d])), [drugs]);
  const selectedDrugA = drugIdA ? drugMap.get(drugIdA) : undefined;
  const selectedDrugB = drugIdB ? drugMap.get(drugIdB) : undefined;

  const filteredDrugsA = useMemo(() => {
    const q = normalizeText(searchDrugA);
    if (!q) return drugs.slice(0, 25);
    return drugs
      .filter((d) =>
        normalizeText(`${d.brandName} ${d.genericName} ${d.ingredients.map((i) => i.name).join(' ')}`).includes(q)
      )
      .slice(0, 25);
  }, [drugs, searchDrugA]);

  const filteredDrugsB = useMemo(() => {
    const q = normalizeText(searchDrugB);
    if (!q) return drugs.slice(0, 25);
    return drugs
      .filter((d) =>
        normalizeText(`${d.brandName} ${d.genericName} ${d.ingredients.map((i) => i.name).join(' ')}`).includes(q)
      )
      .slice(0, 25);
  }, [drugs, searchDrugB]);

  const existingInA = useMemo(
    () => (draft ? findExistingDrugInteraction(selectedDrugA, draft.substanceB) : null),
    [selectedDrugA, draft]
  );
  const existingInB = useMemo(
    () => (draft ? findExistingDrugInteraction(selectedDrugB, draft.substanceA) : null),
    [selectedDrugB, draft]
  );
  const existingRule = useMemo(() => {
    if (!draft) return null;
    return (
      interactionRules.find(
        (r) =>
          (substancesOrAliasesMatch(r.substanceA, draft.substanceA) &&
            substancesOrAliasesMatch(r.substanceB, draft.substanceB)) ||
          (substancesOrAliasesMatch(r.substanceA, draft.substanceB) &&
            substancesOrAliasesMatch(r.substanceB, draft.substanceA))
      ) || null
    );
  }, [interactionRules, draft]);

  const hasAnyDuplicate =
    Boolean(saveToA && existingInA) ||
    Boolean(saveToB && existingInB) ||
    Boolean(saveAsLocalRule && existingRule);

  if (!open || !draft) return null;

  const handleAddExtraSource = () => {
    const title = newExtraSourceTitle.trim();
    const url = newExtraSourceUrl.trim();
    if (!title && !url) return;
    if (url && !/^https?:\/\//i.test(url)) {
      setErrorMsg('يرجى إدخال رابط يبدأ بـ https:// أو http://');
      return;
    }
    setExtraSources((prev) => [
      ...prev,
      {
        sourceName: title || 'مرجع إضافي',
        sourceCategory: 'ClinicalReference',
        title: title || url,
        url: url || sourceUrl || '',
      },
    ]);
    if (!sourceUrl && url) setSourceUrl(url);
    setNewExtraSourceTitle('');
    setNewExtraSourceUrl('');
    setErrorMsg('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!saveToA && !saveToB && !saveAsLocalRule) {
      setErrorMsg('اختر ملف دواء واحداً على الأقل أو فعّل الحفظ في سجل التداخلات المحلية.');
      return;
    }
    if (saveToA && !drugIdA) {
      setErrorMsg('يرجى تحديد ملف الدواء الأول أو إلغاء تحديد خياره.');
      return;
    }
    if (saveToB && !drugIdB) {
      setErrorMsg('يرجى تحديد ملف الدواء الثاني أو إلغاء تحديد خياره.');
      return;
    }
    if (hasAnyDuplicate && !allowOverwriteExisting) {
      setErrorMsg(
        'يوجد تداخل مسجل مسبقاً في أحد الأهداف المحددة. فعّل خيار «تحديث التداخل المسجل مسبقاً بعد المراجعة» لمنع التكرار.'
      );
      return;
    }

    setSaving(true);
    setErrorMsg('');
    try {
      const nowIso = new Date().toISOString();
      const dateStr = nowIso.slice(0, 10);
      const richDescription = [
        draft.evidenceLevelAr ? `قوة الدليل: ${draft.evidenceLevelAr}` : '',
        `تاريخ الإضافة/المراجعة: ${dateStr}`,
        extraSources.length > 1
          ? `المراجع (${extraSources.length}): ${extraSources.map((s) => s.sourceName).join(' • ')}`
          : '',
      ]
        .filter(Boolean)
        .join(' | ');

      const savedTargets: string[] = [];

      if (saveToA && drugIdA) {
        const resA = await upsertDrugInteractionInFile(
          drugIdA,
          {
            interactingSubstance: draft.substanceB,
            severity,
            description: richDescription,
            mechanism,
            effect: clinicalEffect,
            recommendation,
            sourceName,
            sourceUrl,
          },
          {
            allowUpdateExisting: allowOverwriteExisting,
            existingInteractionId: existingInA?.id,
            matchAliases: expandSubstanceAliases(draft.substanceB),
          }
        );
        if (resA.status === 'already_exists') {
          setErrorMsg('التداخل موجود مسبقاً في ملف الدواء الأول؛ فعّل التحديث بعد المراجعة.');
          setSaving(false);
          return;
        }
        await saveInteractionAuditMeta(`drugInt:${resA.interaction.id}`, {
          origin: draft.origin,
          evidenceStatus: draft.evidenceStatus,
          evidenceLevelAr: draft.evidenceLevelAr,
          possibleComplications: draft.possibleComplications,
          canCombineGuidance: draft.canCombineGuidance,
          monitoringAndDoseGuidance: draft.monitoringAndDoseGuidance,
          warningSigns: draft.warningSigns,
          sources: extraSources,
          addedAt: nowIso,
          lastCheckedAt: nowIso,
          editEntry: {
            at: nowIso,
            action: resA.status === 'updated' ? 'updated' : 'created',
            summary:
              resA.status === 'updated'
                ? 'تم تحديث التداخل بعد مراجعة الصيدلي'
                : 'تمت إضافة التداخل من البحث السريري الخارجي بعد المراجعة',
            previousSeverity: existingInA?.severity,
          },
        });
        savedTargets.push(selectedDrugA?.brandName || selectedDrugA?.genericName || 'الدواء الأول');
      }

      if (saveToB && drugIdB) {
        const resB = await upsertDrugInteractionInFile(
          drugIdB,
          {
            interactingSubstance: draft.substanceA,
            severity,
            description: richDescription,
            mechanism,
            effect: clinicalEffect,
            recommendation,
            sourceName,
            sourceUrl,
          },
          {
            allowUpdateExisting: allowOverwriteExisting,
            existingInteractionId: existingInB?.id,
            matchAliases: expandSubstanceAliases(draft.substanceA),
          }
        );
        if (resB.status === 'already_exists') {
          setErrorMsg('التداخل موجود مسبقاً في ملف الدواء الثاني؛ فعّل التحديث بعد المراجعة.');
          setSaving(false);
          return;
        }
        await saveInteractionAuditMeta(`drugInt:${resB.interaction.id}`, {
          origin: draft.origin,
          evidenceStatus: draft.evidenceStatus,
          evidenceLevelAr: draft.evidenceLevelAr,
          possibleComplications: draft.possibleComplications,
          canCombineGuidance: draft.canCombineGuidance,
          monitoringAndDoseGuidance: draft.monitoringAndDoseGuidance,
          warningSigns: draft.warningSigns,
          sources: extraSources,
          addedAt: nowIso,
          lastCheckedAt: nowIso,
          editEntry: {
            at: nowIso,
            action: resB.status === 'updated' ? 'updated' : 'created',
            summary:
              resB.status === 'updated'
                ? 'تم تحديث التداخل بعد مراجعة الصيدلي'
                : 'تمت إضافة التداخل من البحث السريري الخارجي بعد المراجعة',
            previousSeverity: existingInB?.severity,
          },
        });
        savedTargets.push(selectedDrugB?.brandName || selectedDrugB?.genericName || 'الدواء الثاني');
      }

      if (saveAsLocalRule) {
        const savedRule = await saveInteractionRule({
          id: existingRule?.id,
          substanceA: draft.substanceA,
          substanceB: draft.substanceB,
          severity,
          mechanism,
          potentialEffect: clinicalEffect,
          recommendation,
          referenceName: sourceName || 'مكتشف من البحث الخارجي',
          referenceUrl: sourceUrl,
          reviewed: true,
        });
        await saveInteractionAuditMeta(`rule:${savedRule.id}`, {
          origin: draft.origin,
          evidenceStatus: draft.evidenceStatus,
          evidenceLevelAr: draft.evidenceLevelAr,
          possibleComplications: draft.possibleComplications,
          canCombineGuidance: draft.canCombineGuidance,
          monitoringAndDoseGuidance: draft.monitoringAndDoseGuidance,
          warningSigns: draft.warningSigns,
          sources: extraSources,
          addedAt: nowIso,
          lastCheckedAt: nowIso,
          editEntry: {
            at: nowIso,
            action: existingRule ? 'updated' : 'created',
            summary: existingRule
              ? 'تم تحديث قاعدة التداخل بعد مراجعة الصيدلي'
              : 'تم حفظ القاعدة من البحث الخارجي بعد المراجعة',
            previousSeverity: existingRule?.severity,
          },
        });
        savedTargets.push('سجل التداخلات المحلي');
      }

      await onSaved(`تم حفظ التداخل بنجاح في: ${savedTargets.join(' + ')}`);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ التداخل.');
    } finally {
      setSaving(false);
    }
  };

  const modal = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="مراجعة وإضافة التداخل إلى ملف الدواء"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <FilePlus2 className="w-5 h-5 text-sky-600 dark:text-sky-400" />
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                مراجعة وحفظ التداخل في ملف الدواء
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400" dir="ltr">
                {draft.substanceA} × {draft.substanceB}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          <div className="p-3 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-200 flex items-start gap-2">
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              راجع التفاصيل السريرية أدناه وعدّلها عند الحاجة قبل الاعتماد. يمكنك حفظ التداخل داخل ملف الدواء الأول أو الثاني أو كليهما معاً، إضافةً إلى قاعدة التداخلات المحلية.
            </span>
          </div>

          {/* Target Drug Files Selection */}
          <div className="space-y-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800">
            <div className="font-bold text-slate-900 dark:text-white">
              1. اختيار ملفات الأدوية للحفظ
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Drug A Picker */}
              <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
                <label className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saveToA}
                    onChange={(e) => setSaveToA(e.target.checked)}
                    className="accent-sky-600"
                  />
                  <span>ملف الدواء لـ ({draft.substanceA})</span>
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchDrugA}
                    onChange={(e) => setSearchDrugA(e.target.value)}
                    placeholder="تصفية قائمة الأدوية..."
                    className="w-full pr-8 pl-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px]"
                  />
                </div>
                <select
                  value={drugIdA}
                  onChange={(e) => {
                    setDrugIdA(e.target.value);
                    if (e.target.value) setSaveToA(true);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px]"
                >
                  <option value="">-- اختر ملف دواء --</option>
                  {filteredDrugsA.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.brandName || d.genericName}
                      {d.genericName && d.brandName ? ` (${d.genericName})` : ''}
                    </option>
                  ))}
                </select>
                {saveToA && existingInA && (
                  <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200">
                    مسجل مسبقاً مع <strong>{existingInA.interactingSubstance}</strong> ({existingInA.severity}).
                  </div>
                )}
              </div>

              {/* Drug B Picker */}
              <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
                <label className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saveToB}
                    onChange={(e) => setSaveToB(e.target.checked)}
                    className="accent-sky-600"
                  />
                  <span>ملف الدواء لـ ({draft.substanceB})</span>
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchDrugB}
                    onChange={(e) => setSearchDrugB(e.target.value)}
                    placeholder="تصفية قائمة الأدوية..."
                    className="w-full pr-8 pl-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px]"
                  />
                </div>
                <select
                  value={drugIdB}
                  onChange={(e) => {
                    setDrugIdB(e.target.value);
                    if (e.target.value) setSaveToB(true);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px]"
                >
                  <option value="">-- اختر ملف دواء --</option>
                  {filteredDrugsB.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.brandName || d.genericName}
                      {d.genericName && d.brandName ? ` (${d.genericName})` : ''}
                    </option>
                  ))}
                </select>
                {saveToB && existingInB && (
                  <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200">
                    مسجل مسبقاً مع <strong>{existingInB.interactingSubstance}</strong> ({existingInB.severity}).
                  </div>
                )}
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={saveAsLocalRule}
                onChange={(e) => setSaveAsLocalRule(e.target.checked)}
                className="accent-sky-600"
              />
              <span>
                حفظ أيضاً في سجل قواعد التداخلات المحلية (ليصبح متاحاً فوراً دون إنترنت مستقبلاً)
              </span>
            </label>

            {hasAnyDuplicate && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 space-y-2">
                <div className="flex items-center gap-2 font-bold text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>هذا التداخل مسجل مسبقاً — منع التكرار التلقائي</span>
                </div>
                {existingRule && (
                  <p className="text-[11px] text-amber-800 dark:text-amber-300">
                    المسجل حالياً في القواعد: <strong>{existingRule.substanceA} × {existingRule.substanceB}</strong> ({existingRule.severity}) — المرجع: {existingRule.referenceName || 'محلي'}
                  </p>
                )}
                <label className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowOverwriteExisting}
                    onChange={(e) => setAllowOverwriteExisting(e.target.checked)}
                    className="accent-amber-600"
                  />
                  <span>تمت مراجعة الفروقات وأوافق على تحديث التداخل المسجل مسبقاً</span>
                </label>
              </div>
            )}
          </div>

          {/* Clinical Fields Review */}
          <div className="space-y-3">
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                مستوى الخطورة المعتمد
              </label>
              <select
                value={severity}
                onChange={(e) =>
                  setSeverity(e.target.value as 'major' | 'moderate' | 'minor' | 'unknown')
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="major">Major — تداخل شديد / خطير</option>
                <option value="moderate">Moderate — تداخل متوسط</option>
                <option value="minor">Minor — تداخل بسيط</option>
                <option value="unknown">Unknown — غير محدد / يحتاج متابعة</option>
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                آلية حدوث التداخل (Mechanism)
              </label>
              <textarea
                rows={3}
                value={mechanism}
                onChange={(e) => setMechanism(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs leading-relaxed"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                التأثير السريري والمضاعفات المحتملة
              </label>
              <textarea
                rows={3}
                value={clinicalEffect}
                onChange={(e) => setClinicalEffect(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs leading-relaxed"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                التوصية السريرية وخطة المراقبة
              </label>
              <textarea
                rows={4}
                value={recommendation}
                onChange={(e) => setRecommendation(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs leading-relaxed"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  المرجع العلمي ومصدر المعلومة
                </label>
                <input
                  type="text"
                  value={sourceName}
                  onChange={(e) => setSourceName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  رابط المصدر العلمي
                </label>
                <input
                  type="url"
                  dir="ltr"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
            </div>

            {/* Multiple Scientific References List & Add New */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="font-bold text-slate-800 dark:text-slate-200">
                المصادر الداعمة الموثقة ({extraSources.length})
              </div>
              {extraSources.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {extraSources.map((src, idx) => (
                    <a
                      key={`${src.url}-${idx}`}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] text-sky-700 dark:text-sky-400 hover:underline"
                    >
                      <span>{src.sourceName}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                <input
                  type="text"
                  value={newExtraSourceTitle}
                  onChange={(e) => setNewExtraSourceTitle(e.target.value)}
                  placeholder="اسم مرجع إضافي (مثال: PubMed / BNF)"
                  className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                />
                <input
                  type="url"
                  dir="ltr"
                  value={newExtraSourceUrl}
                  onChange={(e) => setNewExtraSourceUrl(e.target.value)}
                  placeholder="https://..."
                  className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                />
                <button
                  type="button"
                  onClick={handleAddExtraSource}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 dark:bg-slate-700 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" />
                  <span>إضافة مرجع</span>
                </button>
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs">
              {errorMsg}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-950/60">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            إلغاء
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>جاري الحفظ...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>اعتماد وحفظ التداخل</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
};

export function aiPairToSaveDraft(
  pair: ClinicalInteractionPairResult,
  preferredDrugIdA?: string | null,
  preferredDrugIdB?: string | null
): SaveInteractionDraft {
  return {
    substanceA: pair.canonicalA || pair.substanceA,
    substanceB: pair.canonicalB || pair.substanceB,
    canonicalA: pair.canonicalA,
    canonicalB: pair.canonicalB,
    severity: pair.severity,
    mechanism: pair.mechanism,
    clinicalEffect: pair.clinicalEffect,
    possibleComplications: pair.possibleComplications,
    canCombineGuidance: pair.canCombineGuidance,
    monitoringAndDoseGuidance: pair.monitoringAndDoseGuidance,
    warningSigns: pair.warningSigns,
    recommendation: pair.recommendation,
    evidenceLevelAr: pair.evidenceLevelAr,
    evidenceStatus: pair.evidenceStatus,
    sources: pair.sources,
    preferredDrugIdA,
    preferredDrugIdB,
    origin:
      pair.originIndicator === 'multi_source_verified' ? 'multi_source_verified' : 'ai_external',
  };
}

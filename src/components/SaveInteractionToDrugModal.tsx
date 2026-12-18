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
  preferredDrugIdsA?: string[];
  preferredDrugIdsB?: string[];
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

function findAllMatchingDrugs(
  substance: string,
  drugs: DrugFull[],
  canonical?: string
): DrugFull[] {
  const aliases = Array.from(
    new Set([
      ...expandSubstanceAliases(substance),
      ...(canonical ? expandSubstanceAliases(canonical) : []),
    ])
  );
  return drugs.filter((d) => {
    const names = [d.genericName, d.brandName, ...d.ingredients.map((i) => i.name)].filter(
      Boolean
    );
    return names.some((n) => aliases.some((a) => substancesOrAliasesMatch(n, a)));
  });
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

interface MultiDrugPickerPanelProps {
  substanceLabel: string;
  otherSubstance: string;
  allDrugs: DrugFull[];
  matchingDrugs: DrugFull[];
  selectedIds: string[];
  searchQuery: string;
  showAll: boolean;
  onSearchChange: (value: string) => void;
  onToggleShowAll: () => void;
  onToggleId: (drugId: string) => void;
  onSelectAllVisible: (visibleIds: string[]) => void;
  onClearSelection: () => void;
}

const MultiDrugPickerPanel: React.FC<MultiDrugPickerPanelProps> = ({
  substanceLabel,
  otherSubstance,
  allDrugs,
  matchingDrugs,
  selectedIds,
  searchQuery,
  showAll,
  onSearchChange,
  onToggleShowAll,
  onToggleId,
  onSelectAllVisible,
  onClearSelection,
}) => {
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const matchingIdSet = useMemo(() => new Set(matchingDrugs.map((d) => d.id)), [matchingDrugs]);
  const drugMap = useMemo(() => new Map(allDrugs.map((d) => [d.id, d])), [allDrugs]);

  const visibleDrugs = useMemo(() => {
    const q = normalizeText(searchQuery);
    const prioritized = [
      ...matchingDrugs,
      ...allDrugs.filter((d) => !matchingIdSet.has(d.id)),
    ];

    if (q) {
      return prioritized
        .filter((d) =>
          normalizeText(
            `${d.brandName} ${d.genericName} ${d.strength} ${d.manufacturer} ${d.ingredients.map((i) => i.name).join(' ')}`
          ).includes(q)
        )
        .slice(0, 60);
    }

    if (!showAll && matchingDrugs.length > 0) {
      return matchingDrugs;
    }

    return prioritized.slice(0, 60);
  }, [allDrugs, matchingDrugs, matchingIdSet, searchQuery, showAll]);

  const selectedDrugs = useMemo(
    () => selectedIds.map((id) => drugMap.get(id)).filter((d): d is DrugFull => Boolean(d)),
    [selectedIds, drugMap]
  );

  const visibleIds = useMemo(() => visibleDrugs.map((d) => d.id), [visibleDrugs]);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedSet.has(id));

  return (
    <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5 flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 min-w-0">
          <span className="truncate">ملفات الدواء لـ ({substanceLabel})</span>
        </div>
        <span className="px-2 py-0.5 rounded-full bg-sky-100 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 text-[10px] font-bold shrink-0">
          المحددة: {selectedIds.length}
        </span>
      </div>

      {/* Search + Select All / Clear controls */}
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="تصفية ملفات الأدوية بالاسم التجاري أو العلمي..."
          className="w-full pr-8 pl-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px]"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={visibleIds.length === 0 || allVisibleSelected}
            onClick={() => onSelectAllVisible(visibleIds)}
            className="px-2 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 font-semibold disabled:opacity-40 hover:bg-sky-100 dark:hover:bg-sky-900/50"
          >
            تحديد الكل ({visibleIds.length})
          </button>
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={onClearSelection}
            className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold disabled:opacity-40 hover:bg-slate-200 dark:hover:bg-slate-700"
          >
            إلغاء التحديد
          </button>
        </div>

        {matchingDrugs.length > 0 && !searchQuery.trim() && (
          <button
            type="button"
            onClick={onToggleShowAll}
            className="text-[10px] font-semibold text-sky-700 dark:text-sky-400 hover:underline"
          >
            {showAll
              ? `إظهار المطابقة فقط (${matchingDrugs.length})`
              : `عرض كل الأدوية (${allDrugs.length})`}
          </button>
        )}
      </div>

      {/* Selected Drug Names Chips */}
      {selectedDrugs.length > 0 && (
        <div className="flex flex-wrap gap-1.5 p-2 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
          {selectedDrugs.map((d) => {
            const existing = findExistingDrugInteraction(d, otherSubstance);
            const label = d.brandName || d.genericName;
            return (
              <span
                key={d.id}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                  existing
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                    : 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200'
                }`}
              >
                <span className="truncate max-w-[140px]">
                  {label}
                  {d.strength ? ` ${d.strength}` : ''}
                </span>
                {existing && <span title="مسجل مسبقاً">•</span>}
                <button
                  type="button"
                  onClick={() => onToggleId(d.id)}
                  className="hover:text-rose-600 p-0.5"
                  aria-label={`إزالة ${label}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            );
          })}
        </div>
      )}

      {/* Multi-Select Scrollable Checkbox List */}
      <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/80 bg-slate-50/50 dark:bg-slate-950/40">
        {visibleDrugs.length === 0 ? (
          <div className="p-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
            لا توجد ملفات أدوية مطابقة للبحث الحالي.
          </div>
        ) : (
          visibleDrugs.map((d) => {
            const isChecked = selectedSet.has(d.id);
            const isMatch = matchingIdSet.has(d.id);
            const existing = findExistingDrugInteraction(d, otherSubstance);
            const primaryName = d.brandName || d.genericName;

            return (
              <label
                key={d.id}
                className={`flex items-start gap-2.5 px-2.5 py-2 cursor-pointer transition-colors select-none ${
                  isChecked
                    ? 'bg-sky-50/90 dark:bg-sky-950/40'
                    : 'hover:bg-slate-100/80 dark:hover:bg-slate-900/70'
                }`}
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => onToggleId(d.id)}
                  className="accent-sky-600 mt-0.5 w-4 h-4 shrink-0"
                />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-bold text-slate-900 dark:text-white break-words">
                      {primaryName}
                    </span>
                    {d.strength && (
                      <span className="text-[10px] text-slate-500 dark:text-slate-400" dir="ltr">
                        {d.strength}
                      </span>
                    )}
                    {isMatch && (
                      <span className="px-1.5 py-0.2 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[9px] font-bold">
                        مطابق
                      </span>
                    )}
                    {existing && (
                      <span className="px-1.5 py-0.2 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[9px] font-bold">
                        مسجل مسبقاً ({existing.severity})
                      </span>
                    )}
                  </div>
                  {(d.genericName && d.brandName) || d.dosageForm ? (
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate" dir="ltr">
                      {[d.genericName !== primaryName ? d.genericName : '', d.dosageForm]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  ) : null}
                </div>
              </label>
            );
          })
        )}
      </div>
    </div>
  );
};

export const SaveInteractionToDrugModal: React.FC<SaveInteractionToDrugModalProps> = ({
  open,
  draft,
  drugs,
  interactionRules,
  onClose,
  onSaved,
}) => {
  const [selectedDrugIdsA, setSelectedDrugIdsA] = useState<string[]>([]);
  const [selectedDrugIdsB, setSelectedDrugIdsB] = useState<string[]>([]);
  const [searchDrugA, setSearchDrugA] = useState('');
  const [searchDrugB, setSearchDrugB] = useState('');
  const [showAllDrugsA, setShowAllDrugsA] = useState(false);
  const [showAllDrugsB, setShowAllDrugsB] = useState(false);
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

  const matchingDrugsA = useMemo(
    () => (draft ? findAllMatchingDrugs(draft.substanceA, drugs, draft.canonicalA) : []),
    [draft, drugs]
  );
  const matchingDrugsB = useMemo(
    () => (draft ? findAllMatchingDrugs(draft.substanceB, drugs, draft.canonicalB) : []),
    [draft, drugs]
  );

  useEffect(() => {
    if (!open || !draft) return;

    const preferredA = Array.from(
      new Set([
        ...(draft.preferredDrugIdsA || []),
        ...(draft.preferredDrugIdA ? [draft.preferredDrugIdA] : []),
      ])
    ).filter((id) => drugs.some((d) => d.id === id));

    const preferredB = Array.from(
      new Set([
        ...(draft.preferredDrugIdsB || []),
        ...(draft.preferredDrugIdB ? [draft.preferredDrugIdB] : []),
      ])
    ).filter((id) => drugs.some((d) => d.id === id) && !preferredA.includes(id));

    const initA =
      preferredA.length > 0
        ? preferredA
        : matchingDrugsA.length === 1
        ? [matchingDrugsA[0].id]
        : [];
    const initB =
      preferredB.length > 0
        ? preferredB
        : matchingDrugsB.length === 1 && !initA.includes(matchingDrugsB[0].id)
        ? [matchingDrugsB[0].id]
        : [];

    setSelectedDrugIdsA(initA);
    setSelectedDrugIdsB(initB);
    setSearchDrugA('');
    setSearchDrugB('');
    setShowAllDrugsA(false);
    setShowAllDrugsB(false);
    setSaveAsLocalRule(true);
    setAllowOverwriteExisting(false);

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
        : draft.origin === 'local'
        ? 'قاعدة التداخلات المحلية'
        : 'مكتشف من بحث خارجي بالذكاء الاصطناعي';
    setSourceName(primarySrc ? `${originPrefix} — ${primarySrc.sourceName}` : originPrefix);
    setSourceUrl(primarySrc?.url || '');
    setExtraSources(draft.sources || []);
    setNewExtraSourceTitle('');
    setNewExtraSourceUrl('');
    setErrorMsg('');
  }, [open, draft, drugs, matchingDrugsA, matchingDrugsB]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, saving, onClose]);

  const drugMap = useMemo(() => new Map(drugs.map((d) => [d.id, d])), [drugs]);

  const selectedDrugsA = useMemo(
    () => selectedDrugIdsA.map((id) => drugMap.get(id)).filter((d): d is DrugFull => Boolean(d)),
    [selectedDrugIdsA, drugMap]
  );
  const selectedDrugsB = useMemo(
    () => selectedDrugIdsB.map((id) => drugMap.get(id)).filter((d): d is DrugFull => Boolean(d)),
    [selectedDrugIdsB, drugMap]
  );

  const existingInSelectedA = useMemo(() => {
    if (!draft) return [];
    return selectedDrugsA
      .map((drug) => {
        const existing = findExistingDrugInteraction(drug, draft.substanceB);
        return existing ? { drug, existing } : null;
      })
      .filter((x): x is { drug: DrugFull; existing: DrugInteraction } => Boolean(x));
  }, [selectedDrugsA, draft]);

  const existingInSelectedB = useMemo(() => {
    if (!draft) return [];
    return selectedDrugsB
      .map((drug) => {
        const existing = findExistingDrugInteraction(drug, draft.substanceA);
        return existing ? { drug, existing } : null;
      })
      .filter((x): x is { drug: DrugFull; existing: DrugInteraction } => Boolean(x));
  }, [selectedDrugsB, draft]);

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
    existingInSelectedA.length > 0 ||
    existingInSelectedB.length > 0 ||
    Boolean(saveAsLocalRule && existingRule);

  if (!open || !draft) return null;

  const toggleIdInList = (
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    id: string
  ) => {
    setter((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectAllVisibleInList = (
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    visibleIds: string[]
  ) => {
    setter((prev) => Array.from(new Set([...prev, ...visibleIds])));
  };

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
    if (selectedDrugIdsA.length === 0 && selectedDrugIdsB.length === 0 && !saveAsLocalRule) {
      setErrorMsg('اختر ملف دواء واحداً على الأقل أو فعّل الحفظ في سجل التداخلات المحلية.');
      return;
    }
    if (hasAnyDuplicate && !allowOverwriteExisting) {
      setErrorMsg(
        'يوجد تداخل مسجل مسبقاً في أحد الملفات أو القواعد المحددة. فعّل خيار «تحديث التداخل المسجل مسبقاً بعد المراجعة» لمنع التكرار.'
      );
      return;
    }

    setSaving(true);
    setErrorMsg('');
    try {
      const nowIso = new Date().toISOString();
      const dateStr = nowIso.slice(0, 10);

      const linkedIdsForA = selectedDrugIdsB;
      const linkedNamesForA = selectedDrugsB.map((d) => d.brandName || d.genericName).filter(Boolean);
      const linkedIdsForB = selectedDrugIdsA;
      const linkedNamesForB = selectedDrugsA.map((d) => d.brandName || d.genericName).filter(Boolean);

      const buildRichDescription = (counterpartNames: string[]) =>
        [
          draft.evidenceLevelAr ? `قوة الدليل: ${draft.evidenceLevelAr}` : '',
          `تاريخ الإضافة/المراجعة: ${dateStr}`,
          sourceName ? `مصدر المعلومات: ${sourceName}` : '',
          counterpartNames.length > 0
            ? `مرتبط بملفات (${counterpartNames.length}): ${counterpartNames.join('، ')}`
            : '',
          extraSources.length > 1
            ? `المراجع (${extraSources.length}): ${extraSources.map((s) => s.sourceName).join(' • ')}`
            : '',
        ]
          .filter(Boolean)
          .join(' | ');

      const savedFileNames: string[] = [];

      for (const drugA of selectedDrugsA) {
        const existingA = findExistingDrugInteraction(drugA, draft.substanceB);
        const resA = await upsertDrugInteractionInFile(
          drugA.id,
          {
            interactingSubstance: draft.substanceB,
            severity,
            description: buildRichDescription(linkedNamesForA),
            mechanism,
            effect: clinicalEffect,
            recommendation,
            sourceName,
            sourceUrl,
          },
          {
            allowUpdateExisting: allowOverwriteExisting,
            existingInteractionId: existingA?.id,
            matchAliases: expandSubstanceAliases(draft.substanceB),
          }
        );
        if (resA.status === 'already_exists') {
          setErrorMsg(
            `التداخل موجود مسبقاً في ملف "${drugA.brandName || drugA.genericName}"؛ فعّل التحديث بعد المراجعة.`
          );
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
          linkedDrugIds: linkedIdsForA,
          linkedDrugNames: linkedNamesForA,
          sources: extraSources,
          addedAt: nowIso,
          lastCheckedAt: nowIso,
          editEntry: {
            at: nowIso,
            action: resA.status === 'updated' ? 'updated' : 'created',
            summary:
              resA.status === 'updated'
                ? 'تم تحديث التداخل بعد مراجعة الصيدلي'
                : 'تمت إضافة التداخل وحفظه في ملف الدواء بعد المراجعة',
            previousSeverity: existingA?.severity,
          },
        });
        savedFileNames.push(drugA.brandName || drugA.genericName);
      }

      for (const drugB of selectedDrugsB) {
        const existingB = findExistingDrugInteraction(drugB, draft.substanceA);
        const resB = await upsertDrugInteractionInFile(
          drugB.id,
          {
            interactingSubstance: draft.substanceA,
            severity,
            description: buildRichDescription(linkedNamesForB),
            mechanism,
            effect: clinicalEffect,
            recommendation,
            sourceName,
            sourceUrl,
          },
          {
            allowUpdateExisting: allowOverwriteExisting,
            existingInteractionId: existingB?.id,
            matchAliases: expandSubstanceAliases(draft.substanceA),
          }
        );
        if (resB.status === 'already_exists') {
          setErrorMsg(
            `التداخل موجود مسبقاً في ملف "${drugB.brandName || drugB.genericName}"؛ فعّل التحديث بعد المراجعة.`
          );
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
          linkedDrugIds: linkedIdsForB,
          linkedDrugNames: linkedNamesForB,
          sources: extraSources,
          addedAt: nowIso,
          lastCheckedAt: nowIso,
          editEntry: {
            at: nowIso,
            action: resB.status === 'updated' ? 'updated' : 'created',
            summary:
              resB.status === 'updated'
                ? 'تم تحديث التداخل بعد مراجعة الصيدلي'
                : 'تمت إضافة التداخل وحفظه في ملف الدواء بعد المراجعة',
            previousSeverity: existingB?.severity,
          },
        });
        savedFileNames.push(drugB.brandName || drugB.genericName);
      }

      const summaryParts: string[] = [];
      if (savedFileNames.length > 0) {
        summaryParts.push(`${savedFileNames.length} ملف دواء (${savedFileNames.join('، ')})`);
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
          linkedDrugIds: [...selectedDrugIdsA, ...selectedDrugIdsB],
          linkedDrugNames: savedFileNames,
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
        summaryParts.push('سجل التداخلات المحلي');
      }

      await onSaved(`تم اعتماد وحفظ التداخل المتبادل بنجاح في: ${summaryParts.join(' + ')}`);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ التداخل.');
    } finally {
      setSaving(false);
    }
  };

  const totalSelectedFiles = selectedDrugIdsA.length + selectedDrugIdsB.length;

  const modal = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-3 sm:p-4"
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
        className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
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

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
          <div className="p-3 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-200 flex items-start gap-2">
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              يمكنك تحديد ملف دواء واحد أو عدة ملفات لكل مادة علمية أدناه ليُحفظ التداخل متبادلاً في جميع الملفات المختارة دفعة واحدة، إضافةً إلى قاعدة التداخلات المحلية.
            </span>
          </div>

          {/* Target Drug Files Multi-Selection */}
          <div className="space-y-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-slate-900 dark:text-white">
                1. اختيار ملفات الأدوية للحفظ (متعدد)
              </div>
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                إجمالي الملفات المختارة: {totalSelectedFiles}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <MultiDrugPickerPanel
                substanceLabel={draft.substanceA}
                otherSubstance={draft.substanceB}
                allDrugs={drugs}
                matchingDrugs={matchingDrugsA}
                selectedIds={selectedDrugIdsA}
                searchQuery={searchDrugA}
                showAll={showAllDrugsA}
                onSearchChange={setSearchDrugA}
                onToggleShowAll={() => setShowAllDrugsA((prev) => !prev)}
                onToggleId={(id) => toggleIdInList(setSelectedDrugIdsA, id)}
                onSelectAllVisible={(ids) => selectAllVisibleInList(setSelectedDrugIdsA, ids)}
                onClearSelection={() => setSelectedDrugIdsA([])}
              />

              <MultiDrugPickerPanel
                substanceLabel={draft.substanceB}
                otherSubstance={draft.substanceA}
                allDrugs={drugs}
                matchingDrugs={matchingDrugsB}
                selectedIds={selectedDrugIdsB}
                searchQuery={searchDrugB}
                showAll={showAllDrugsB}
                onSearchChange={setSearchDrugB}
                onToggleShowAll={() => setShowAllDrugsB((prev) => !prev)}
                onToggleId={(id) => toggleIdInList(setSelectedDrugIdsB, id)}
                onSelectAllVisible={(ids) => selectAllVisibleInList(setSelectedDrugIdsB, ids)}
                onClearSelection={() => setSelectedDrugIdsB([])}
              />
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
                {(existingInSelectedA.length > 0 || existingInSelectedB.length > 0) && (
                  <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed">
                    ملفات تحتوي على هذا التداخل مسبقاً:{' '}
                    <strong>
                      {[...existingInSelectedA, ...existingInSelectedB]
                        .map((x) => `${x.drug.brandName || x.drug.genericName} (${x.existing.severity})`)
                        .join('، ')}
                    </strong>
                  </p>
                )}
                {existingRule && saveAsLocalRule && (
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
                  <span>تمت مراجعة الفروقات وأوافق على تحديث التداخل المسجل مسبقاً (دون تكرار)</span>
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

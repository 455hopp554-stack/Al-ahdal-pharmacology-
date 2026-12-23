import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  Loader2,
  Save,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  GpAiExtractedDraft,
  GpBilingualTerm,
  GpComparisonTable,
  GpMindMapNode,
  GpReferenceItem,
  GpSection,
  GpTopic,
} from '../types/pharmacology';
import { saveGpSection, saveGpTopic } from '../db/database';
import { analyzeGeneralPharmacologyInput } from '../utils/generalPharmacologyAi';
import { RichTextEditor } from './RichTextEditor';
import { GpTableBuilder } from './GpTableBuilder';
import { GpMindMapEditor } from './GpMindMapViewer';
import { useConfirmDelete } from './DoubleConfirmDeleteProvider';

interface GpAiImportModalProps {
  sections: GpSection[];
  topics: GpTopic[];
  defaultSectionId?: string;
  onClose: () => void;
  onImported: (topic: GpTopic) => Promise<void>;
}

const TARGET_BLOCK_AR: Record<string, string> = {
  definition: 'التعريف العلمي',
  mechanism: 'الآلية والمبدأ',
  detailedContent: 'الشرح التفصيلي',
  keyPoints: 'نقاط المراجعة',
  warnings: 'التحذيرات',
  clinicalExamples: 'الأمثلة السريرية',
};

export const GpAiImportModal: React.FC<GpAiImportModalProps> = ({
  sections,
  topics,
  defaultSectionId,
  onClose,
  onImported,
}) => {
  const { requestDelete } = useConfirmDelete();
  const [step, setStep] = useState<'input' | 'review'>('input');
  const [rawText, setRawText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [preSectionId, setPreSectionId] = useState<string>(defaultSectionId || '');
  const [analyzing, setAnalyzing] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [error, setError] = useState('');

  // Editable draft review states
  const [draft, setDraft] = useState<GpAiExtractedDraft | null>(null);
  const [saveMode, setSaveMode] = useState<'new' | 'update'>('new');
  const [targetSectionId, setTargetSectionId] = useState<string>(
    defaultSectionId || sections[0]?.id || '__new__'
  );
  const [newSectionTitleAr, setNewSectionTitleAr] = useState('');
  const [newSectionTitleEn, setNewSectionTitleEn] = useState('');
  const [targetTopicId, setTargetTopicId] = useState<string>('');
  const [topicTitleAr, setTopicTitleAr] = useState('');
  const [topicTitleEn, setTopicTitleEn] = useState('');
  const [definitionHtml, setDefinitionHtml] = useState('');
  const [mechanismHtml, setMechanismHtml] = useState('');
  const [detailedContentHtml, setDetailedContentHtml] = useState('');
  const [clinicalExamplesHtml, setClinicalExamplesHtml] = useState('');
  const [keyPoints, setKeyPoints] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [englishTerms, setEnglishTerms] = useState<GpBilingualTerm[]>([]);
  const [comparisonTables, setComparisonTables] = useState<GpComparisonTable[]>([]);
  const [mindMapNodes, setMindMapNodes] = useState<GpMindMapNode[]>([]);
  const [references, setReferences] = useState<GpReferenceItem[]>([]);
  const [approvedExternalIds, setApprovedExternalIds] = useState<Set<string>>(() => new Set());
  const [saving, setSaving] = useState(false);

  const handleAnalyze = async () => {
    setError('');
    setAnalyzing(true);
    setStatusMsg('جاري تجهيز الملفات وتحليل المحتوى...');
    try {
      const result = await analyzeGeneralPharmacologyInput({
        rawText,
        files,
        sections,
        topics,
        targetSectionId: preSectionId || null,
        onStatus: setStatusMsg,
      });

      setDraft(result);
      setTopicTitleAr(result.topicTitleAr);
      setTopicTitleEn(result.topicTitleEn || '');
      setDefinitionHtml(result.definitionHtml || '');
      setMechanismHtml(result.mechanismHtml || '');
      setDetailedContentHtml(result.detailedContentHtml || '');
      setClinicalExamplesHtml(result.clinicalExamplesHtml || '');
      setKeyPoints(result.keyPoints || []);
      setWarnings(result.warnings || []);
      setEnglishTerms(result.englishTerms || []);
      setComparisonTables(result.comparisonTables || []);
      setMindMapNodes(result.mindMapNodes || []);
      setReferences(result.references || []);
      setApprovedExternalIds(new Set());

      if (result.matchedSectionId && sections.some((s) => s.id === result.matchedSectionId)) {
        setTargetSectionId(result.matchedSectionId);
      } else if (sections.length > 0 && preSectionId) {
        setTargetSectionId(preSectionId);
      } else {
        setTargetSectionId('__new__');
      }
      setNewSectionTitleAr(result.suggestedSectionTitleAr || 'قسم مضاف بالاستيراد الذكي');
      setNewSectionTitleEn(result.suggestedSectionTitleEn || '');

      if (result.matchedTopicId && topics.some((t) => t.id === result.matchedTopicId)) {
        setTargetTopicId(result.matchedTopicId);
      } else {
        setTargetTopicId(topics[0]?.id || '');
      }
      setSaveMode('new');
      setStep('review');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل التحليل الذكي للمصدر.');
    } finally {
      setAnalyzing(false);
      setStatusMsg('');
    }
  };

  const handleConfirmSave = async () => {
    if (!topicTitleAr.trim()) {
      setError('يرجى تحديد عنوان الموضوع بالعربية قبل الحفظ.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      let resolvedSectionId = targetSectionId;
      if (resolvedSectionId === '__new__' || !resolvedSectionId) {
        if (!newSectionTitleAr.trim()) {
          setError('يرجى كتابة اسم القسم الجديد أو اختيار قسم قائم.');
          setSaving(false);
          return;
        }
        const createdSec = await saveGpSection({
          titleAr: newSectionTitleAr.trim(),
          titleEn: newSectionTitleEn.trim(),
          icon: 'BookOpen',
        });
        resolvedSectionId = createdSec.id;
      }

      // Apply ONLY explicitly approved external additions
      let finalDef = definitionHtml;
      let finalMech = mechanismHtml;
      let finalDetail = detailedContentHtml;
      let finalClinical = clinicalExamplesHtml;
      const finalKeyPoints = [...keyPoints];
      const finalWarnings = [...warnings];

      for (const add of draft?.externalAdditions || []) {
        if (!approvedExternalIds.has(add.id)) continue;
        const formattedNote = `<p><strong>[إضافة علمية مراجعة — ${add.reference}]:</strong> ${add.contentAr}</p>`;
        if (add.targetBlock === 'definition') {
          finalDef = `${finalDef}\n${formattedNote}`.trim();
        } else if (add.targetBlock === 'mechanism') {
          finalMech = `${finalMech}\n${formattedNote}`.trim();
        } else if (add.targetBlock === 'clinicalExamples') {
          finalClinical = `${finalClinical}\n${formattedNote}`.trim();
        } else if (add.targetBlock === 'keyPoints') {
          finalKeyPoints.push(`${add.contentAr} (${add.reference})`);
        } else if (add.targetBlock === 'warnings') {
          finalWarnings.push(`${add.contentAr} (${add.reference})`);
        } else {
          finalDetail = `${finalDetail}\n${formattedNote}`.trim();
        }
      }

      const existingTarget =
        saveMode === 'update' ? topics.find((t) => t.id === targetTopicId) : undefined;

      const mergedDetailed = existingTarget
        ? `${existingTarget.detailedContent ? `${existingTarget.detailedContent}\n<hr/>\n` : ''}${finalDetail}`.trim()
        : finalDetail;

      const savedTopic = await saveGpTopic({
        id: existingTarget?.id,
        sectionId: existingTarget ? existingTarget.sectionId : resolvedSectionId,
        titleAr: existingTarget ? existingTarget.titleAr : topicTitleAr,
        titleEn: existingTarget ? existingTarget.titleEn || topicTitleEn : topicTitleEn,
        definition: existingTarget
          ? [existingTarget.definition, finalDef].filter(Boolean).join('\n')
          : finalDef,
        mechanism: existingTarget
          ? [existingTarget.mechanism, finalMech].filter(Boolean).join('\n')
          : finalMech,
        detailedContent: mergedDetailed,
        clinicalExamples: existingTarget
          ? [existingTarget.clinicalExamples, finalClinical].filter(Boolean).join('\n')
          : finalClinical,
        keyPoints: existingTarget
          ? Array.from(new Set([...existingTarget.keyPoints, ...finalKeyPoints]))
          : finalKeyPoints,
        warnings: existingTarget
          ? Array.from(new Set([...existingTarget.warnings, ...finalWarnings]))
          : finalWarnings,
        englishTerms: existingTarget
          ? [...existingTarget.englishTerms, ...englishTerms]
          : englishTerms,
        comparisonTables: existingTarget
          ? [...existingTarget.comparisonTables, ...comparisonTables]
          : comparisonTables,
        mindMapNodes:
          existingTarget && existingTarget.mindMapNodes.length > 0 && mindMapNodes.length === 0
            ? existingTarget.mindMapNodes
            : mindMapNodes.length > 0
              ? mindMapNodes
              : existingTarget?.mindMapNodes || [],
        references: existingTarget ? [...existingTarget.references, ...references] : references,
        linkedTopicIds: existingTarget?.linkedTopicIds || [],
        sourceMeta: {
          importedFromAi: true,
          fileName: files[0]?.name || 'نص مضاف',
          providerName: draft?.aiMeta?.providerName,
          modelId: draft?.aiMeta?.modelId,
          unclearSegments: draft?.unclearSegments || [],
          externalAdditionsCount: approvedExternalIds.size,
          importedAt: new Date().toISOString(),
        },
      });

      await onImported(savedTopic);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ مسودة الاستيراد الذكي.');
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !analyzing && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [analyzing, saving, onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && !analyzing && !saving) {
          onClose();
        }
      }}
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-5xl my-4 shadow-2xl flex flex-col max-h-[92dvh]">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-100 dark:bg-sky-900/50 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {step === 'input'
                  ? 'الاستيراد الذكي لمحتوى المقدمة (صور / PDF / نصوص)'
                  : 'مراجعة مسودة الاستيراد الذكي قبل الحفظ'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {step === 'input'
                  ? 'يحافظ الذكاء الاصطناعي على النص الأصلي والجداول والمخططات ويعزل أي أجزاء غير واضحة دون تخمين.'
                  : 'راجع جميع الحقول المستخلصة وحدد القسم المستهدف أو أي إضافات اختيارية قبل الاعتماد.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {step === 'input' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    توجيه إلى قسم مفضل (اختياري)
                  </label>
                  <select
                    value={preSectionId}
                    onChange={(e) => setPreSectionId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="">تحديد تلقائي لأنسب قسم</option>
                    {sections.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.titleAr}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    رفع صور صفحات كتاب أو ملف PDF
                  </label>
                  <label className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border-2 border-dashed border-sky-300 dark:border-sky-800 bg-sky-50/50 dark:bg-sky-950/20 hover:bg-sky-50 text-sky-700 dark:text-sky-300 text-xs font-bold cursor-pointer">
                    <Upload className="w-4 h-4" />
                    <span>اختر صوراً (JPG/PNG) أو PDF</span>
                    <input
                      type="file"
                      multiple
                      accept="image/*,.pdf"
                      onChange={(e) => {
                        const list = Array.from(e.target.files || []);
                        if (list.length > 0) setFiles((prev) => [...prev, ...list].slice(0, 6));
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {files.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {files.map((f, idx) => (
                    <div
                      key={`${f.name}-${idx}`}
                      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                    >
                      {f.name.toLowerCase().endsWith('.pdf') ? (
                        <FileText className="w-3.5 h-3.5 text-rose-500" />
                      ) : (
                        <ImageIcon className="w-3.5 h-3.5 text-sky-500" />
                      )}
                      <span>{f.name}</span>
                      <button
                        type="button"
                        onClick={() =>
                          requestDelete({
                            itemName: f.name,
                            itemType: 'ملف مرفق للتحليل',
                            recoverable: true,
                            impactNote: 'سيتم إزالة هذا الملف من قائمة التحليل فقط ولن يُحذف من جهازك.',
                            onConfirm: () => {
                              setFiles((prev) => prev.filter((_, i) => i !== idx));
                            },
                          })
                        }
                        className="text-rose-500 hover:text-rose-700"
                        title="إزالة الملف"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  أو الصق نصاً علمياً / محاضرة / جدولاً من مرجع في علم الأدوية العام
                </label>
                <textarea
                  rows={8}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder="الصق هنا نصاً بالعربية أو الإنجليزية عن الحرائك الدوائية، المستقبلات، الآليات، أو جداول المقارنة..."
                  className="w-full px-3.5 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm leading-relaxed"
                />
              </div>

              {statusMsg && (
                <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-xs text-sky-800 dark:text-sky-200 flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>{statusMsg}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={handleAnalyze}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-xs font-bold"
                >
                  {analyzing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  <span>{analyzing ? 'جاري التحليل الذكي...' : 'تحليل وبناء المسودة للمراجعة'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Summary & Provider Banner */}
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-start gap-2 text-emerald-900 dark:text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">تم تجهيز المسودة للمراجعة</div>
                    {draft?.sourceSummaryAr && (
                      <div className="opacity-90 mt-0.5">{draft.sourceSummaryAr}</div>
                    )}
                  </div>
                </div>
                {draft?.aiMeta?.providerName && (
                  <span className="px-2.5 py-1 rounded-lg bg-white/80 dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-semibold border border-emerald-200 dark:border-emerald-800">
                    {draft.aiMeta.providerName}
                  </span>
                )}
              </div>

              {/* Unclear segments highlighted */}
              {draft?.unclearSegments && draft.unclearSegments.length > 0 && (
                <div className="rounded-xl border-2 border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200 text-xs font-bold">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      أجزاء غير واضحة تم رصدها في المصدر دون تخمين (يُرجى التحقق منها يدوياً):
                    </span>
                  </div>
                  <ul className="list-disc mr-5 space-y-1 text-xs text-amber-900 dark:text-amber-100">
                    {draft.unclearSegments.map((seg, i) => (
                      <li key={i}>{seg}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Destination selection */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      checked={saveMode === 'new'}
                      onChange={() => setSaveMode('new')}
                    />
                    <span>حفظ كموضوع مستقل جديد</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      checked={saveMode === 'update'}
                      onChange={() => setSaveMode('update')}
                      disabled={topics.length === 0}
                    />
                    <span>إلحاق ودمج مع موضوع حالي</span>
                  </label>
                </div>

                {saveMode === 'new' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold mb-1">القسم المستهدف</label>
                      <select
                        value={targetSectionId}
                        onChange={(e) => setTargetSectionId(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
                      >
                        {sections.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.titleAr}
                          </option>
                        ))}
                        <option value="__new__">+ إنشاء قسم جديد مقترح</option>
                      </select>
                    </div>
                    {targetSectionId === '__new__' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={newSectionTitleAr}
                          onChange={(e) => setNewSectionTitleAr(e.target.value)}
                          placeholder="اسم القسم الجديد بالعربية"
                          className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                        />
                        <input
                          type="text"
                          dir="ltr"
                          value={newSectionTitleEn}
                          onChange={(e) => setNewSectionTitleEn(e.target.value)}
                          placeholder="New Section Title (En)"
                          className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                        />
                      </div>
                    )}
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-bold mb-1">اختر الموضوع المراد دمجه</label>
                    <select
                      value={targetTopicId}
                      onChange={(e) => setTargetTopicId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
                    >
                      {topics.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.titleAr} {t.titleEn ? `(${t.titleEn})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Editable Core Topic Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">عنوان الموضوع بالعربية</label>
                  <input
                    type="text"
                    value={topicTitleAr}
                    onChange={(e) => setTopicTitleAr(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">المصطلح الإنجليزي</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={topicTitleEn}
                    onChange={(e) => setTopicTitleEn(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold">التعريف العلمي المستخلص</label>
                <RichTextEditor
                  value={definitionHtml}
                  onChange={setDefinitionHtml}
                  rows={3}
                  compact
                  dir="rtl"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold">الآلية والمبدأ المستخلص</label>
                <RichTextEditor
                  value={mechanismHtml}
                  onChange={setMechanismHtml}
                  rows={3}
                  compact
                  dir="rtl"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold">الشرح التفصيلي المستخلص من المصدر</label>
                <RichTextEditor
                  value={detailedContentHtml}
                  onChange={setDetailedContentHtml}
                  rows={6}
                  dir="rtl"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold">الأمثلة السريرية المذكورة</label>
                <RichTextEditor
                  value={clinicalExamplesHtml}
                  onChange={setClinicalExamplesHtml}
                  rows={2}
                  compact
                  dir="rtl"
                />
              </div>

              {keyPoints.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                  <div className="text-xs font-bold">نقاط المراجعة المستخلصة ({keyPoints.length})</div>
                  {keyPoints.map((kp, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={kp}
                        onChange={(e) =>
                          setKeyPoints((prev) =>
                            prev.map((item, idx) => (idx === i ? e.target.value : item))
                          )
                        }
                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs bg-white dark:bg-slate-950"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          requestDelete({
                            itemName: kp.trim() || `نقطة مراجعة رقم ${i + 1}`,
                            itemType: 'نقطة مراجعة مستخلصة',
                            recoverable: false,
                            onConfirm: () => {
                              setKeyPoints((prev) => prev.filter((_, idx) => idx !== i));
                            },
                          })
                        }
                        className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded"
                        title="حذف نقطة المراجعة"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {comparisonTables.length > 0 && (
                <GpTableBuilder tables={comparisonTables} onChange={setComparisonTables} />
              )}

              {mindMapNodes.length > 0 && (
                <GpMindMapEditor
                  nodes={mindMapNodes}
                  defaultRootTitleAr={topicTitleAr}
                  defaultRootTitleEn={topicTitleEn}
                  onChange={setMindMapNodes}
                />
              )}

              {/* Separated External Additions */}
              {draft?.externalAdditions && draft.externalAdditions.length > 0 && (
                <div className="rounded-xl border-2 border-violet-200 dark:border-violet-800 bg-violet-50/50 dark:bg-violet-950/20 p-4 space-y-3">
                  <div>
                    <div className="text-xs font-bold text-violet-900 dark:text-violet-200">
                      إضافات توضيحية منفصلة من الذكاء الاصطناعي (غير مدمجة تلقائياً)
                    </div>
                    <p className="text-[11px] text-violet-700 dark:text-violet-300 mt-0.5">
                      حدد ما ترغب بإدراجه فقط؛ لن يُدمج أي سطر دون موافقتك الصريحة.
                    </p>
                  </div>
                  {draft.externalAdditions.map((add) => {
                    const checked = approvedExternalIds.has(add.id);
                    return (
                      <label
                        key={add.id}
                        className={`block p-3 rounded-xl border cursor-pointer transition-colors ${
                          checked
                            ? 'bg-white dark:bg-slate-900 border-violet-500'
                            : 'bg-white/70 dark:bg-slate-900/60 border-violet-200 dark:border-violet-800'
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setApprovedExternalIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(add.id)) next.delete(add.id);
                                else next.add(add.id);
                                return next;
                              })
                            }
                            className="mt-1"
                          />
                          <div className="space-y-1 flex-1">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="text-xs font-bold text-slate-900 dark:text-white">
                                {add.titleAr}
                              </span>
                              <span className="text-[11px] px-2 py-0.5 rounded bg-violet-100 dark:bg-violet-900/60 text-violet-800 dark:text-violet-200 font-semibold">
                                القسم المستهدف: {TARGET_BLOCK_AR[add.targetBlock] || add.targetBlock}
                              </span>
                            </div>
                            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                              {add.contentAr}
                            </p>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              المرجع المقترح: {add.reference}
                            </div>
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setStep('input')}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                >
                  رجوع لتعديل المصدر
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleConfirmSave}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold"
                  >
                    <Save className="w-4 h-4" />
                    <span>{saving ? 'جاري الحفظ...' : 'اعتماد وحفظ في المقدمة'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

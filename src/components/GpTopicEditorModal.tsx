import React, { useEffect, useMemo, useState } from 'react';
import {
  FileText,
  Image as ImageIcon,
  Link2,
  Paperclip,
  Plus,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  GpAttachment,
  GpAttachmentKind,
  GpBilingualTerm,
  GpComparisonTable,
  GpMindMapNode,
  GpReferenceItem,
  GpSection,
  GpTopic,
} from '../types/pharmacology';
import {
  deleteGpAttachment,
  saveGpAttachment,
  saveGpSection,
  saveGpTopic,
} from '../db/database';
import { RichTextEditor } from './RichTextEditor';
import { GpTableBuilder } from './GpTableBuilder';
import { GpMindMapEditor } from './GpMindMapViewer';
import { useConfirmDelete } from './DoubleConfirmDeleteProvider';

const SECTION_ICON_OPTIONS = [
  { id: 'BookOpen', label: 'كتاب تعليمي' },
  { id: 'Activity', label: 'حرائك دوائية' },
  { id: 'Atom', label: 'ديناميكا ومستقبلات' },
  { id: 'BrainCircuit', label: 'جهاز عصبي ذاتي' },
  { id: 'Layers', label: 'أقسام ومواضيع' },
  { id: 'GraduationCap', label: 'تعليم طبي' },
  { id: 'FlaskConical', label: 'كيمياء وصيدلة' },
  { id: 'Stethoscope', label: 'تطبيق سريري' },
];

interface GpSectionModalProps {
  section?: GpSection | null;
  onClose: () => void;
  onSaved: (section: GpSection) => Promise<void>;
}

export const GpSectionModal: React.FC<GpSectionModalProps> = ({
  section,
  onClose,
  onSaved,
}) => {
  const [titleAr, setTitleAr] = useState(section?.titleAr || '');
  const [titleEn, setTitleEn] = useState(section?.titleEn || '');
  const [description, setDescription] = useState(section?.description || '');
  const [icon, setIcon] = useState(section?.icon || 'BookOpen');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!titleAr.trim()) {
      setError('يرجى إدخال اسم القسم باللغة العربية.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const saved = await saveGpSection({
        id: section?.id,
        titleAr,
        titleEn,
        description,
        icon,
      });
      await onSaved(saved);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ القسم.');
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saving, onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {section ? 'تعديل قسم في المقدمة' : 'إضافة قسم تعليمي جديد'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              اسم القسم بالعربية <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={titleAr}
              onChange={(e) => setTitleAr(e.target.value)}
              placeholder="مثال: أساسيات علم الأدوية"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              autoFocus
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              الاسم بالإنجليزية (بين قوسين)
            </label>
            <input
              type="text"
              dir="ltr"
              value={titleEn}
              onChange={(e) => setTitleEn(e.target.value)}
              placeholder="e.g. Fundamentals of Pharmacology"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              وصف القسم (اختياري)
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="نبذة مختصرة عن محاور هذا القسم العلمي..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm resize-y"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              أيقونة القسم
            </label>
            <select
              value={icon}
              onChange={(e) => setIcon(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              {SECTION_ICON_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-xs font-bold"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'جاري الحفظ...' : 'حفظ القسم'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

type OptionalBlockKey =
  | 'definition'
  | 'mechanism'
  | 'keyPoints'
  | 'warnings'
  | 'clinicalExamples'
  | 'englishTerms'
  | 'comparisonTables'
  | 'mindMapNodes'
  | 'references'
  | 'linkedTopicIds'
  | 'attachments';

const OPTIONAL_BLOCK_LABELS: Record<OptionalBlockKey, string> = {
  definition: 'التعريف العلمي',
  mechanism: 'الآلية والمبدأ',
  keyPoints: 'نقاط المراجعة المهمة',
  warnings: 'تحذيرات وأخطاء شائعة',
  clinicalExamples: 'أمثلة سريرية',
  englishTerms: 'المصطلحات الإنجليزية',
  comparisonTables: 'جداول المقارنة',
  mindMapNodes: 'عقد المخطط الذهني',
  references: 'المراجع العلمية',
  linkedTopicIds: 'روابط لموضوعات أخرى',
  attachments: 'الصور والمخططات وملفات PDF',
};

interface PendingAttachment {
  tempId: string;
  file: File;
  kind: GpAttachmentKind;
  caption: string;
}

interface GpTopicEditorModalProps {
  topic?: GpTopic | null;
  defaultSectionId: string;
  sections: GpSection[];
  allTopics: GpTopic[];
  existingAttachments?: GpAttachment[];
  onClose: () => void;
  onSaved: (topic: GpTopic) => Promise<void>;
}

export const GpTopicEditorModal: React.FC<GpTopicEditorModalProps> = ({
  topic,
  defaultSectionId,
  sections,
  allTopics,
  existingAttachments = [],
  onClose,
  onSaved,
}) => {
  const { requestDelete } = useConfirmDelete();
  const [sectionId, setSectionId] = useState(topic?.sectionId || defaultSectionId || sections[0]?.id || '');
  const [titleAr, setTitleAr] = useState(topic?.titleAr || '');
  const [titleEn, setTitleEn] = useState(topic?.titleEn || '');
  const [detailedContent, setDetailedContent] = useState(topic?.detailedContent || '');
  const [definition, setDefinition] = useState(topic?.definition || '');
  const [mechanism, setMechanism] = useState(topic?.mechanism || '');
  const [clinicalExamples, setClinicalExamples] = useState(topic?.clinicalExamples || '');
  const [keyPoints, setKeyPoints] = useState<string[]>(topic?.keyPoints || []);
  const [warnings, setWarnings] = useState<string[]>(topic?.warnings || []);
  const [englishTerms, setEnglishTerms] = useState<GpBilingualTerm[]>(topic?.englishTerms || []);
  const [comparisonTables, setComparisonTables] = useState<GpComparisonTable[]>(
    topic?.comparisonTables || []
  );
  const [mindMapNodes, setMindMapNodes] = useState<GpMindMapNode[]>(topic?.mindMapNodes || []);
  const [references, setReferences] = useState<GpReferenceItem[]>(topic?.references || []);
  const [linkedTopicIds, setLinkedTopicIds] = useState<string[]>(topic?.linkedTopicIds || []);

  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const [removedAttachmentIds, setRemovedAttachmentIds] = useState<Set<string>>(() => new Set());
  const [linkSearch, setLinkSearch] = useState('');

  const [enabledBlocks, setEnabledBlocks] = useState<Set<OptionalBlockKey>>(() => {
    const s = new Set<OptionalBlockKey>(['definition', 'keyPoints']);
    if (topic?.mechanism) s.add('mechanism');
    if (topic?.warnings?.length) s.add('warnings');
    if (topic?.clinicalExamples) s.add('clinicalExamples');
    if (topic?.englishTerms?.length) s.add('englishTerms');
    if (topic?.comparisonTables?.length) s.add('comparisonTables');
    if (topic?.mindMapNodes?.length) s.add('mindMapNodes');
    if (topic?.references?.length) s.add('references');
    if (topic?.linkedTopicIds?.length) s.add('linkedTopicIds');
    if (existingAttachments.length > 0) s.add('attachments');
    return s;
  });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const toggleBlock = (key: OptionalBlockKey) => {
    setEnabledBlocks((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const linkCandidates = useMemo(() => {
    const q = linkSearch.trim().toLowerCase();
    return allTopics
      .filter((t) => t.id !== topic?.id)
      .filter((t) =>
        !q
          ? true
          : `${t.titleAr} ${t.titleEn}`.toLowerCase().includes(q)
      );
  }, [allTopics, topic?.id, linkSearch]);

  const handleFilesSelected = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const additions: PendingAttachment[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const isPdf =
        file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      const isImage =
        file.type.startsWith('image/') ||
        /\.(png|jpe?g|webp|gif|svg)$/i.test(file.name);
      const kind: GpAttachmentKind = isPdf
        ? 'pdf'
        : /diagram|chart|map|مخطط|رسم/i.test(file.name)
          ? 'diagram'
          : isImage
            ? 'image'
            : 'other';
      additions.push({
        tempId: `pend-${crypto.randomUUID()}`,
        file,
        kind,
        caption: file.name.replace(/\.[^.]+$/, ''),
      });
    }
    setPendingAttachments((prev) => [...prev, ...additions]);
    setEnabledBlocks((prev) => new Set(prev).add('attachments'));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sectionId) {
      setError('يرجى اختيار القسم التعليمي أولاً.');
      return;
    }
    if (!titleAr.trim()) {
      setError('يرجى إدخال عنوان الموضوع بالعربية.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const savedTopic = await saveGpTopic({
        id: topic?.id,
        sectionId,
        titleAr,
        titleEn,
        definition,
        mechanism,
        detailedContent,
        keyPoints,
        warnings,
        clinicalExamples,
        englishTerms,
        comparisonTables,
        mindMapNodes,
        references,
        linkedTopicIds,
      });

      for (const attId of removedAttachmentIds) {
        await deleteGpAttachment(attId);
      }

      for (const pend of pendingAttachments) {
        await saveGpAttachment({
          topicId: savedTopic.id,
          kind: pend.kind,
          fileName: pend.file.name,
          mimeType: pend.file.type || 'application/octet-stream',
          blob: pend.file,
          caption: pend.caption,
        });
      }

      await onSaved(savedTopic);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الموضوع.');
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saving, onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-4xl my-4 shadow-2xl flex flex-col max-h-[92dvh]">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
              {topic ? `تعديل موضوع: ${topic.titleAr}` : 'إضافة موضوع تعليمي جديد في المقدمة'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              حرر المحتوى العلمي بمرونة وأضف الحقول الاختيارية التي تناسب الموضوع فقط.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-5">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                القسم <span className="text-rose-500">*</span>
              </label>
              <select
                value={sectionId}
                onChange={(e) => setSectionId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.titleAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                عنوان الموضوع بالعربية <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={titleAr}
                onChange={(e) => setTitleAr(e.target.value)}
                placeholder="مثال: الامتصاص الدوائي"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                المصطلح الإنجليزي
              </label>
              <input
                type="text"
                dir="ltr"
                value={titleEn}
                onChange={(e) => setTitleEn(e.target.value)}
                placeholder="e.g. Absorption"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          {/* Toggle Optional Sections */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 p-3 space-y-2">
            <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
              العناصر الاختيارية للموضوع (فعّل فقط ما يحتاجه هذا الدرس):
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(OPTIONAL_BLOCK_LABELS) as OptionalBlockKey[]).map((key) => {
                const active = enabledBlocks.has(key);
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => toggleBlock(key)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      active
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {active ? '✓ ' : '+ '}
                    {OPTIONAL_BLOCK_LABELS[key]}
                  </button>
                );
              })}
            </div>
          </div>

          {enabledBlocks.has('definition') && (
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                التعريف العلمي (Definition)
              </label>
              <RichTextEditor
                value={definition}
                onChange={setDefinition}
                rows={3}
                compact
                dir="rtl"
                placeholder="اكتب التعريف العلمي الدقيق..."
              />
            </div>
          )}

          {enabledBlocks.has('mechanism') && (
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                الآلية والمبدأ الفسيولوجي / الدوائي (Mechanism)
              </label>
              <RichTextEditor
                value={mechanism}
                onChange={setMechanism}
                rows={3}
                compact
                dir="rtl"
                placeholder="اشرح الآلية والخطوات العلمية..."
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              الشرح التفصيلي المتكامل (Detailed Explanation)
            </label>
            <RichTextEditor
              value={detailedContent}
              onChange={setDetailedContent}
              rows={6}
              dir="rtl"
              placeholder="اكتب الشرح التفصيلي الكامل مع إمكانية تنسيق العناوين والقوائم والألوان والجداول..."
            />
          </div>

          {enabledBlocks.has('keyPoints') && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                  نقاط المراجعة المهمة (Key Review Points)
                </span>
                <button
                  type="button"
                  onClick={() => setKeyPoints((prev) => [...prev, ''])}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة نقطة</span>
                </button>
              </div>
              {keyPoints.map((pt, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={pt}
                    onChange={(e) =>
                      setKeyPoints((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                    }
                    placeholder={`نقطة مراجعة ${idx + 1}`}
                    className="flex-1 px-3 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-slate-900 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      requestDelete({
                        itemName: pt.trim() || `نقطة مراجعة رقم ${idx + 1}`,
                        itemType: 'نقطة مراجعة',
                        recoverable: false,
                        onConfirm: () => {
                          setKeyPoints((prev) => prev.filter((_, i) => i !== idx));
                        },
                      })
                    }
                    className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                    title="حذف نقطة المراجعة"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {enabledBlocks.has('warnings') && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-amber-900 dark:text-amber-200">
                  التحذيرات والأخطاء السريرية الشائعة (Warnings)
                </span>
                <button
                  type="button"
                  onClick={() => setWarnings((prev) => [...prev, ''])}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 text-white text-xs font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة تحذير</span>
                </button>
              </div>
              {warnings.map((w, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={w}
                    onChange={(e) =>
                      setWarnings((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                    }
                    placeholder={`تحذير ${idx + 1}`}
                    className="flex-1 px-3 py-1.5 rounded-lg border border-amber-200 dark:border-amber-800 bg-white dark:bg-slate-900 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      requestDelete({
                        itemName: w.trim() || `تحذير رقم ${idx + 1}`,
                        itemType: 'تحذير سريري',
                        recoverable: false,
                        onConfirm: () => {
                          setWarnings((prev) => prev.filter((_, i) => i !== idx));
                        },
                      })
                    }
                    className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                    title="حذف التحذير"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {enabledBlocks.has('clinicalExamples') && (
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                أمثلة وتطبيقات سريرية (Clinical Examples)
              </label>
              <RichTextEditor
                value={clinicalExamples}
                onChange={setClinicalExamples}
                rows={3}
                compact
                dir="rtl"
                placeholder="اذكر أمثلة أدوية حقيقية وحالات سريرية تطبيقية..."
              />
            </div>
          )}

          {enabledBlocks.has('englishTerms') && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  المصطلحات الطبية ثنائية اللغة ({englishTerms.length})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setEnglishTerms((prev) => [
                      ...prev,
                      { id: `term-${crypto.randomUUID()}`, termAr: '', termEn: '', note: '' },
                    ])
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 dark:bg-slate-700 text-white text-xs font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>مصطلح جديد</span>
                </button>
              </div>
              {englishTerms.map((term) => (
                <div key={term.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <input
                    type="text"
                    value={term.termAr}
                    onChange={(e) =>
                      setEnglishTerms((prev) =>
                        prev.map((t) => (t.id === term.id ? { ...t, termAr: e.target.value } : t))
                      )
                    }
                    placeholder="المصطلح العربي"
                    className="sm:col-span-4 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                  <input
                    type="text"
                    dir="ltr"
                    value={term.termEn}
                    onChange={(e) =>
                      setEnglishTerms((prev) =>
                        prev.map((t) => (t.id === term.id ? { ...t, termEn: e.target.value } : t))
                      )
                    }
                    placeholder="English term"
                    className="sm:col-span-4 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                  <input
                    type="text"
                    value={term.note || ''}
                    onChange={(e) =>
                      setEnglishTerms((prev) =>
                        prev.map((t) => (t.id === term.id ? { ...t, note: e.target.value } : t))
                      )
                    }
                    placeholder="توضيح (اختياري)"
                    className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      requestDelete({
                        itemName:
                          term.termAr.trim() || term.termEn.trim() || 'مصطلح ثنائي اللغة',
                        itemType: 'مصطلح طبي',
                        recoverable: false,
                        onConfirm: () => {
                          setEnglishTerms((prev) => prev.filter((t) => t.id !== term.id));
                        },
                      })
                    }
                    className="sm:col-span-1 p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg justify-self-end"
                    title="حذف المصطلح"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {enabledBlocks.has('comparisonTables') && (
            <GpTableBuilder tables={comparisonTables} onChange={setComparisonTables} />
          )}

          {enabledBlocks.has('mindMapNodes') && (
            <GpMindMapEditor
              nodes={mindMapNodes}
              defaultRootTitleAr={titleAr || 'العنوان الرئيسي'}
              defaultRootTitleEn={titleEn}
              onChange={setMindMapNodes}
            />
          )}

          {enabledBlocks.has('attachments') && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300">
                  <Paperclip className="w-4 h-4 text-sky-600" />
                  <span>المرفقات والصور التوضيحية وملفات PDF</span>
                </div>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>رفع صور أو مخططات أو PDF</span>
                  <input
                    type="file"
                    multiple
                    accept="image/*,.pdf"
                    onChange={(e) => {
                      handleFilesSelected(e.target.files);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              </div>

              {existingAttachments
                .filter((a) => !removedAttachmentIds.has(a.id))
                .map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {att.kind === 'pdf' ? (
                        <FileText className="w-4 h-4 text-rose-500 shrink-0" />
                      ) : (
                        <ImageIcon className="w-4 h-4 text-sky-500 shrink-0" />
                      )}
                      <span className="font-semibold truncate">{att.caption || att.fileName}</span>
                      <span className="text-[11px] text-slate-400">({att.kind})</span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        requestDelete({
                          itemName: att.caption || att.fileName,
                          itemType: att.kind === 'pdf' ? 'ملف PDF مرفق' : 'مرفق أو صورة توضيحية',
                          recoverable: true,
                          impactNote:
                            'سيتم إدراج هذا المرفق ضمن قائمة الحذف، ولن يُحذف نهائياً من قاعدة البيانات إلا عند الضغط على «حفظ الموضوع». يمكنك التراجع بإغلاق النافذة قبل الحفظ.',
                          onConfirm: () => {
                            setRemovedAttachmentIds((prev) => new Set(prev).add(att.id));
                          },
                        })
                      }
                      className="p-1 text-rose-500 hover:bg-rose-50 rounded"
                      title="حذف المرفق"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}

              {pendingAttachments.map((pend) => (
                <div
                  key={pend.tempId}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2.5 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50/40 dark:bg-sky-950/20 text-xs"
                >
                  <div className="sm:col-span-5">
                    <input
                      type="text"
                      value={pend.caption}
                      onChange={(e) =>
                        setPendingAttachments((prev) =>
                          prev.map((p) =>
                            p.tempId === pend.tempId ? { ...p, caption: e.target.value } : p
                          )
                        )
                      }
                      placeholder="وصف المرفق"
                      className="w-full px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <select
                      value={pend.kind}
                      onChange={(e) =>
                        setPendingAttachments((prev) =>
                          prev.map((p) =>
                            p.tempId === pend.tempId
                              ? { ...p, kind: e.target.value as GpAttachmentKind }
                              : p
                          )
                        )
                      }
                      className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="image">صورة تعليمية</option>
                      <option value="diagram">رسم / مخطط توضيحي</option>
                      <option value="pdf">ملف PDF</option>
                      <option value="other">ملف آخر</option>
                    </select>
                  </div>
                  <div className="sm:col-span-3 truncate text-slate-500">
                    {pend.file.name}
                  </div>
                  <div className="sm:col-span-1 text-left">
                    <button
                      type="button"
                      onClick={() =>
                        requestDelete({
                          itemName: pend.caption || pend.file.name,
                          itemType: 'مرفق قيد الرفع',
                          recoverable: true,
                          impactNote: 'سيتم إزالة هذا الملف من قائمة المرفقات غير المحفوظة بعد.',
                          onConfirm: () => {
                            setPendingAttachments((prev) =>
                              prev.filter((p) => p.tempId !== pend.tempId)
                            );
                          },
                        })
                      }
                      className="p-1 text-rose-500 hover:bg-rose-50 rounded"
                      title="إزالة المرفق"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {enabledBlocks.has('references') && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  المراجع العلمية ({references.length})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setReferences((prev) => [
                      ...prev,
                      { id: `ref-${crypto.randomUUID()}`, title: '', source: '', year: '', url: '' },
                    ])
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 dark:bg-slate-700 text-white text-xs font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>مرجع جديد</span>
                </button>
              </div>
              {references.map((ref) => (
                <div key={ref.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <input
                    type="text"
                    value={ref.title}
                    onChange={(e) =>
                      setReferences((prev) =>
                        prev.map((r) => (r.id === ref.id ? { ...r, title: e.target.value } : r))
                      )
                    }
                    placeholder="عنوان الكتاب أو المقال"
                    className="sm:col-span-4 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                  <input
                    type="text"
                    value={ref.source}
                    onChange={(e) =>
                      setReferences((prev) =>
                        prev.map((r) => (r.id === ref.id ? { ...r, source: e.target.value } : r))
                      )
                    }
                    placeholder="المؤلف / الناشر"
                    className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                  <input
                    type="text"
                    value={ref.year || ''}
                    onChange={(e) =>
                      setReferences((prev) =>
                        prev.map((r) => (r.id === ref.id ? { ...r, year: e.target.value } : r))
                      )
                    }
                    placeholder="السنة"
                    className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                  <input
                    type="url"
                    dir="ltr"
                    value={ref.url || ''}
                    onChange={(e) =>
                      setReferences((prev) =>
                        prev.map((r) => (r.id === ref.id ? { ...r, url: e.target.value } : r))
                      )
                    }
                    placeholder="https://..."
                    className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      requestDelete({
                        itemName: ref.title.trim() || ref.source.trim() || 'مرجع علمي',
                        itemType: 'مرجع علمي داخل الموضوع',
                        recoverable: false,
                        onConfirm: () => {
                          setReferences((prev) => prev.filter((r) => r.id !== ref.id));
                        },
                      })
                    }
                    className="sm:col-span-1 p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg justify-self-end"
                    title="حذف المرجع"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {enabledBlocks.has('linkedTopicIds') && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                  <Link2 className="w-4 h-4 text-sky-600" />
                  <span>ربط بموضوعات ذات صلة داخل المقدمة ({linkedTopicIds.length})</span>
                </div>
                <input
                  type="text"
                  value={linkSearch}
                  onChange={(e) => setLinkSearch(e.target.value)}
                  placeholder="ابحث لربط موضوع..."
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
              <div className="max-h-40 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {linkCandidates.map((cand) => {
                  const checked = linkedTopicIds.includes(cand.id);
                  return (
                    <label
                      key={cand.id}
                      className={`flex items-center gap-2 p-2 rounded-lg border text-xs cursor-pointer ${
                        checked
                          ? 'bg-sky-50 dark:bg-sky-950/30 border-sky-300 dark:border-sky-700 font-semibold'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setLinkedTopicIds((prev) =>
                            checked ? prev.filter((id) => id !== cand.id) : [...prev, cand.id]
                          )
                        }
                      />
                      <span className="leading-snug">
                        {cand.titleAr}
                        {cand.titleEn ? ` (${cand.titleEn})` : ''}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-xs font-bold"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'جاري الحفظ...' : 'حفظ الموضوع'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

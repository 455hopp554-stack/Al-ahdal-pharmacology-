import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  Atom,
  BookOpen,
  BrainCircuit,
  ChevronDown,
  ChevronLeft,
  Download,
  ExternalLink,
  FileText,
  FlaskConical,
  GitBranch,
  GraduationCap,
  Image as ImageIcon,
  Layers,
  Link2,
  ListChecks,
  Maximize2,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Sparkles,
  Stethoscope,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  GpAttachment,
  GpSection,
  GpTopic,
  GpTopicViewMode,
} from '../types/pharmacology';
import {
  deleteGpSectionSafely,
  deleteGpTopic,
  moveGpTopicToSection,
  reorderGpSection,
  reorderGpTopic,
} from '../db/database';
import { FormattedText } from '../components/FormattedText';
import { GpTableRenderer } from '../components/GpTableBuilder';
import { GpMindMapViewer } from '../components/GpMindMapViewer';
import { GpSectionModal, GpTopicEditorModal } from '../components/GpTopicEditorModal';
import { GpAiImportModal } from '../components/GpAiImportModal';
import { stripRichTextFormatting } from '../utils/richText';

interface GeneralPharmacologyViewProps {
  sections: GpSection[];
  topics: GpTopic[];
  attachments: GpAttachment[];
  onDataChanged: () => Promise<void>;
}

function getSectionIcon(iconName?: string) {
  switch (iconName) {
    case 'Activity':
      return Activity;
    case 'Atom':
      return Atom;
    case 'BrainCircuit':
      return BrainCircuit;
    case 'Layers':
      return Layers;
    case 'GraduationCap':
      return GraduationCap;
    case 'FlaskConical':
      return FlaskConical;
    case 'Stethoscope':
      return Stethoscope;
    case 'BookOpen':
    default:
      return BookOpen;
  }
}

interface SearchHit {
  topic: GpTopic;
  section: GpSection | undefined;
  matchedIn: string;
  snippet: string;
}

export const GeneralPharmacologyView: React.FC<GeneralPharmacologyViewProps> = ({
  sections,
  topics,
  attachments,
  onDataChanged,
}) => {
  const sortedSections = useMemo(
    () =>
      [...sections].sort(
        (a, b) =>
          (Number(a.order) || 0) - (Number(b.order) || 0) ||
          (a.createdAt || '').localeCompare(b.createdAt || '')
      ),
    [sections]
  );

  const topicsBySection = useMemo(() => {
    const map = new Map<string, GpTopic[]>();
    for (const topic of topics) {
      const arr = map.get(topic.sectionId) || [];
      arr.push(topic);
      map.set(topic.sectionId, arr);
    }
    for (const [secId, arr] of map.entries()) {
      arr.sort(
        (a, b) =>
          (Number(a.order) || 0) - (Number(b.order) || 0) ||
          (a.createdAt || '').localeCompare(b.createdAt || '')
      );
      map.set(secId, arr);
    }
    return map;
  }, [topics]);

  const [selectedTopicId, setSelectedTopicId] = useState<string>('');
  const [viewMode, setViewMode] = useState<GpTopicViewMode>('detailed');
  const [expandedSections, setExpandedSections] = useState<Set<string>>(() => new Set());
  const [mobileTreeOpen, setMobileTreeOpen] = useState(false);

  // Bilingual search state
  const [searchQuery, setSearchQuery] = useState('');

  // Modals state
  const [sectionModalState, setSectionModalState] = useState<{
    open: boolean;
    section?: GpSection | null;
  }>({ open: false, section: null });

  const [topicModalState, setTopicModalState] = useState<{
    open: boolean;
    topic?: GpTopic | null;
    defaultSectionId: string;
  }>({ open: false, topic: null, defaultSectionId: '' });

  const [aiImportOpen, setAiImportOpen] = useState(false);

  const [deleteSectionTarget, setDeleteSectionTarget] = useState<GpSection | null>(null);
  const [deleteSectionMode, setDeleteSectionMode] = useState<'move-topics' | 'delete-topics'>(
    'move-topics'
  );
  const [deleteTargetSectionId, setDeleteTargetSectionId] = useState('');

  const [deleteTopicTarget, setDeleteTopicTarget] = useState<GpTopic | null>(null);
  const [moveTopicTarget, setMoveTopicTarget] = useState<GpTopic | null>(null);
  const [moveDestinationSectionId, setMoveDestinationSectionId] = useState('');

  // Attachment preview state
  const [lightboxAttachment, setLightboxAttachment] = useState<{
    att: GpAttachment;
    url: string;
  } | null>(null);
  const [lightboxZoom, setLightboxZoom] = useState(1);
  const [pdfPreview, setPdfPreview] = useState<{ att: GpAttachment; url: string } | null>(null);

  // Keep selected topic & expanded sections valid automatically
  useEffect(() => {
    if (sortedSections.length > 0 && expandedSections.size === 0) {
      setExpandedSections(new Set([sortedSections[0].id]));
    }
  }, [sortedSections, expandedSections.size]);

  useEffect(() => {
    if (topics.length === 0) {
      if (selectedTopicId) setSelectedTopicId('');
      return;
    }
    const stillExists = topics.some((t) => t.id === selectedTopicId);
    if (!stillExists) {
      const firstSec = sortedSections[0];
      const firstTopic =
        (firstSec ? topicsBySection.get(firstSec.id)?.[0] : undefined) || topics[0];
      if (firstTopic) {
        setSelectedTopicId(firstTopic.id);
        setExpandedSections((prev) => new Set(prev).add(firstTopic.sectionId));
      }
    }
  }, [topics, sortedSections, topicsBySection, selectedTopicId]);

  const activeTopic = useMemo(
    () => topics.find((t) => t.id === selectedTopicId) || null,
    [topics, selectedTopicId]
  );

  const activeSection = useMemo(
    () =>
      activeTopic
        ? sortedSections.find((s) => s.id === activeTopic.sectionId) || null
        : sortedSections[0] || null,
    [activeTopic, sortedSections]
  );

  const activeAttachments = useMemo(() => {
    if (!activeTopic) return [];
    return attachments
      .filter((a) => a.topicId === activeTopic.id)
      .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
  }, [attachments, activeTopic]);

  const attachmentUrls = useMemo(() => {
    const map = new Map<string, string>();
    for (const att of activeAttachments) {
      if (att.blob) {
        try {
          map.set(att.id, URL.createObjectURL(att.blob));
        } catch {
          // ignore blob url creation error
        }
      }
    }
    return map;
  }, [activeAttachments]);

  useEffect(() => {
    return () => {
      for (const url of attachmentUrls.values()) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }
    };
  }, [attachmentUrls]);

  // Bilingual full-text search across General Pharmacology only
  const searchResults = useMemo<SearchHit[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    const hits: SearchHit[] = [];

    for (const topic of topics) {
      const sec = sortedSections.find((s) => s.id === topic.sectionId);
      const candidates: Array<{ label: string; text: string }> = [
        { label: 'العنوان', text: `${topic.titleAr} ${topic.titleEn}` },
        {
          label: 'المصطلحات العلمية',
          text: (topic.englishTerms || [])
            .map((t) => `${t.termAr} ${t.termEn} ${t.note || ''}`)
            .join(' • '),
        },
        { label: 'التعريف العلمي', text: stripRichTextFormatting(topic.definition || '') },
        { label: 'الآلية والمبدأ', text: stripRichTextFormatting(topic.mechanism || '') },
        { label: 'الشرح التفصيلي', text: stripRichTextFormatting(topic.detailedContent || '') },
        { label: 'نقاط المراجعة', text: (topic.keyPoints || []).join(' • ') },
        { label: 'التحذيرات', text: (topic.warnings || []).join(' • ') },
        { label: 'أمثلة سريرية', text: stripRichTextFormatting(topic.clinicalExamples || '') },
        {
          label: 'جداول المقارنة',
          text: (topic.comparisonTables || [])
            .map(
              (tbl) =>
                `${tbl.title} ${tbl.headers.join(' ')} ${tbl.rows.flat().join(' ')}`
            )
            .join(' • '),
        },
      ];

      let matched: { label: string; snippet: string } | null = null;
      for (const cand of candidates) {
        const idx = cand.text.toLowerCase().indexOf(q);
        if (idx !== -1) {
          const start = Math.max(0, idx - 35);
          const end = Math.min(cand.text.length, idx + q.length + 75);
          matched = {
            label: cand.label,
            snippet:
              (start > 0 ? '...' : '') +
              cand.text.slice(start, end).trim() +
              (end < cand.text.length ? '...' : ''),
          };
          break;
        }
      }

      if (matched) {
        hits.push({
          topic,
          section: sec,
          matchedIn: matched.label,
          snippet: matched.snippet,
        });
      }
    }

    return hits.slice(0, 25);
  }, [searchQuery, topics, sortedSections]);

  const selectTopic = (topic: GpTopic) => {
    setSelectedTopicId(topic.id);
    setExpandedSections((prev) => new Set(prev).add(topic.sectionId));
    setMobileTreeOpen(false);
    setSearchQuery('');
  };

  const toggleSectionExpand = (secId: string) => {
    setExpandedSections((prev) => {
      const next = new Set(prev);
      if (next.has(secId)) next.delete(secId);
      else next.add(secId);
      return next;
    });
  };

  const linkedTopics = useMemo(() => {
    if (!activeTopic || !activeTopic.linkedTopicIds?.length) return [];
    const topicMap = new Map(topics.map((t) => [t.id, t]));
    return activeTopic.linkedTopicIds
      .map((id) => topicMap.get(id))
      .filter((t): t is GpTopic => Boolean(t));
  }, [activeTopic, topics]);

  const handleOpenDeleteSection = (sec: GpSection) => {
    const otherSections = sortedSections.filter((s) => s.id !== sec.id);
    setDeleteSectionTarget(sec);
    if (otherSections.length > 0) {
      setDeleteSectionMode('move-topics');
      setDeleteTargetSectionId(otherSections[0].id);
    } else {
      setDeleteSectionMode('delete-topics');
      setDeleteTargetSectionId('');
    }
  };

  const handleConfirmDeleteSection = async () => {
    if (!deleteSectionTarget) return;
    if (deleteSectionMode === 'move-topics' && deleteTargetSectionId) {
      await deleteGpSectionSafely({
        sectionId: deleteSectionTarget.id,
        mode: 'move-topics',
        targetSectionId: deleteTargetSectionId,
      });
    } else {
      await deleteGpSectionSafely({
        sectionId: deleteSectionTarget.id,
        mode: 'delete-topics',
      });
    }
    setDeleteSectionTarget(null);
    await onDataChanged();
  };

  const handleConfirmDeleteTopic = async () => {
    if (!deleteTopicTarget) return;
    await deleteGpTopic(deleteTopicTarget.id);
    setDeleteTopicTarget(null);
    await onDataChanged();
  };

  const handleConfirmMoveTopic = async () => {
    if (!moveTopicTarget || !moveDestinationSectionId) return;
    const moved = await moveGpTopicToSection(moveTopicTarget.id, moveDestinationSectionId);
    setMoveTopicTarget(null);
    await onDataChanged();
    if (moved) {
      selectTopic(moved);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-sky-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <GraduationCap className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white leading-tight">
                  المقدمة (General Pharmacology)
                </h1>
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-lg bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                  موسوعة تعليمية مستقلة
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                مرجع متكامل لأساسيات علم الأدوية، الحرائك والديناميكا الدوائية، والمستقبلات العصبية ({sortedSections.length} أقسام • {topics.length} موضوعاً)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSectionModalState({ open: true, section: null })}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100"
            >
              <Plus className="w-4 h-4 text-sky-600" />
              <span>قسم جديد</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setTopicModalState({
                  open: true,
                  topic: null,
                  defaultSectionId: activeSection?.id || sortedSections[0]?.id || '',
                })
              }
              disabled={sortedSections.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-bold"
            >
              <Plus className="w-4 h-4" />
              <span>موضوع جديد</span>
            </button>
            <button
              type="button"
              onClick={() => setAiImportOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold"
            >
              <Sparkles className="w-4 h-4" />
              <span>استيراد ذكي (صور / PDF / نص)</span>
            </button>
          </div>
        </div>

        {/* Independent Bilingual Search Bar */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-3" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث داخل المقدمة بالعربية أو الإنجليزية (الموضوع، المصطلحات، الآلية، الجداول، التحذيرات)..."
            className="w-full pr-10 pl-10 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute left-3 top-2.5 p-1 rounded-md text-slate-400 hover:text-slate-600"
            >
              <X className="w-4 h-4" />
            </button>
          )}

          {searchQuery.trim().length >= 2 && (
            <div className="mt-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {searchResults.length === 0 ? (
                <div className="p-4 text-xs text-center text-slate-500 dark:text-slate-400">
                  لا توجد نتائج مطابقة داخل موسوعة المقدمة لـ "{searchQuery}".
                </div>
              ) : (
                searchResults.map((hit) => (
                  <button
                    key={hit.topic.id}
                    type="button"
                    onClick={() => selectTopic(hit.topic)}
                    className="w-full text-right p-3 hover:bg-sky-50/70 dark:hover:bg-sky-950/30 transition-colors flex flex-col gap-1"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-bold text-sky-700 dark:text-sky-300">
                        {hit.section?.titleAr || 'قسم'} › {hit.topic.titleAr}{' '}
                        {hit.topic.titleEn ? `(${hit.topic.titleEn})` : ''}
                      </span>
                      <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        تطابق في: {hit.matchedIn}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                      {hit.snippet}
                    </div>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* Mobile Curriculum Toggle */}
      <div className="lg:hidden">
        <button
          type="button"
          onClick={() => setMobileTreeOpen((v) => !v)}
          className="w-full flex items-center justify-between px-4 py-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm font-bold text-slate-900 dark:text-white"
        >
          <span>
            فهرس الأقسام والموضوعات ({sortedSections.length} أقسام • {topics.length} موضوع)
          </span>
          {mobileTreeOpen ? (
            <ChevronDown className="w-4 h-4" />
          ) : (
            <ChevronLeft className="w-4 h-4" />
          )}
        </button>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Curriculum Sidebar Tree */}
        <aside
          className={`lg:col-span-4 xl:col-span-4 space-y-3 ${
            mobileTreeOpen ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 space-y-2.5 lg:sticky lg:top-20 max-h-[calc(100vh-7rem)] overflow-y-auto">
            {sortedSections.length === 0 ? (
              <div className="p-6 text-center space-y-3">
                <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
                <div className="text-sm font-bold text-slate-900 dark:text-white">
                  لا توجد أقسام بعد
                </div>
                <button
                  type="button"
                  onClick={() => setSectionModalState({ open: true, section: null })}
                  className="px-4 py-2 rounded-xl bg-sky-600 text-white text-xs font-bold"
                >
                  + إضافة أول قسم
                </button>
              </div>
            ) : (
              sortedSections.map((section, sIdx) => {
                const secTopics = topicsBySection.get(section.id) || [];
                const isExpanded = expandedSections.has(section.id);
                const SecIcon = getSectionIcon(section.icon);
                return (
                  <div
                    key={section.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50/50 dark:bg-slate-950/30"
                  >
                    <div className="p-2.5 flex items-start justify-between gap-2 bg-white dark:bg-slate-900/90">
                      <button
                        type="button"
                        onClick={() => toggleSectionExpand(section.id)}
                        className="flex-1 text-right flex items-start gap-2.5 min-w-0"
                      >
                        <div className="w-8 h-8 rounded-lg bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0 mt-0.5">
                          <SecIcon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-bold text-slate-900 dark:text-white leading-snug break-words">
                            {section.titleAr}
                          </div>
                          {section.titleEn && (
                            <div
                              dir="ltr"
                              className="text-[11px] text-slate-500 dark:text-slate-400 text-left break-words"
                            >
                              {section.titleEn}
                            </div>
                          )}
                          <div className="text-[11px] text-sky-700 dark:text-sky-400 font-semibold mt-0.5">
                            {secTopics.length} موضوع
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={sIdx === 0}
                          onClick={async () => {
                            await reorderGpSection(section.id, 'up');
                            await onDataChanged();
                          }}
                          title="تحريك القسم للأعلى"
                          className="p-1 rounded text-slate-400 hover:text-slate-700 disabled:opacity-30"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={sIdx === sortedSections.length - 1}
                          onClick={async () => {
                            await reorderGpSection(section.id, 'down');
                            await onDataChanged();
                          }}
                          title="تحريك القسم للأسفل"
                          className="p-1 rounded text-slate-400 hover:text-slate-700 disabled:opacity-30"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setSectionModalState({ open: true, section })}
                          title="تعديل القسم"
                          className="p-1 rounded text-slate-400 hover:text-sky-600"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenDeleteSection(section)}
                          title="حذف القسم"
                          className="p-1 rounded text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleSectionExpand(section.id)}
                          aria-label="طي أو توسيع القسم"
                          className="p-1 rounded text-slate-500"
                        >
                          {isExpanded ? (
                            <ChevronDown className="w-4 h-4" />
                          ) : (
                            <ChevronLeft className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="border-t border-slate-200 dark:border-slate-800 p-2 space-y-1">
                        {secTopics.length === 0 ? (
                          <div className="p-2 text-center text-xs text-slate-500">
                            لا توجد موضوعات في هذا القسم بعد.
                          </div>
                        ) : (
                          secTopics.map((topic, tIdx) => {
                            const isSelected = topic.id === activeTopic?.id;
                            return (
                              <div
                                key={topic.id}
                                className={`group rounded-lg px-2.5 py-2 flex items-start justify-between gap-1.5 transition-colors ${
                                  isSelected
                                    ? 'bg-sky-600 text-white shadow-xs'
                                    : 'hover:bg-white dark:hover:bg-slate-900 text-slate-800 dark:text-slate-200'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => selectTopic(topic)}
                                  className="flex-1 text-right min-w-0"
                                >
                                  <div className="text-xs font-bold leading-snug break-words">
                                    {topic.titleAr}
                                  </div>
                                  {topic.titleEn && (
                                    <div
                                      dir="ltr"
                                      className={`text-[11px] text-left break-words mt-0.5 ${
                                        isSelected ? 'text-sky-100' : 'text-slate-500 dark:text-slate-400'
                                      }`}
                                    >
                                      {topic.titleEn}
                                    </div>
                                  )}
                                </button>

                                <div className="flex items-center gap-0.5 shrink-0">
                                  <button
                                    type="button"
                                    disabled={tIdx === 0}
                                    onClick={async (e) => {
                                      e.stopPropagation();
                                      await reorderGpTopic(topic.id, 'up');
                                      await onDataChanged();
                                    }}
                                    title="تحريك للأعلى"
                                    className={`p-1 rounded disabled:opacity-30 ${
                                      isSelected ? 'text-white/80 hover:text-white' : 'text-slate-400 hover:text-slate-700'
                                    }`}
                                  >
                                    <ArrowUp className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={tIdx === secTopics.length - 1}
                                    onClick={async (e) => {
                                      e.stopPropagation();
                                      await reorderGpTopic(topic.id, 'down');
                                      await onDataChanged();
                                    }}
                                    title="تحريك للأسفل"
                                    className={`p-1 rounded disabled:opacity-30 ${
                                      isSelected ? 'text-white/80 hover:text-white' : 'text-slate-400 hover:text-slate-700'
                                    }`}
                                  >
                                    <ArrowDown className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            );
                          })
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            setTopicModalState({
                              open: true,
                              topic: null,
                              defaultSectionId: section.id,
                            })
                          }
                          className="w-full mt-1 py-1.5 px-2.5 rounded-lg border border-dashed border-sky-300 dark:border-sky-800 text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/30 text-xs font-semibold flex items-center justify-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>إضافة موضوع في هذا القسم</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Topic Content Reader Pane */}
        <section className="lg:col-span-8 xl:col-span-8 space-y-4 min-w-0">
          {!activeTopic ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
              <GraduationCap className="w-10 h-10 text-sky-600 mx-auto" />
              <div className="text-base font-bold text-slate-900 dark:text-white">
                اختر موضوعاً من الفهرس للبدء
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                أو أنشئ موضوعاً جديداً أو استورد صفحات من مرجع دوائي بالذكاء الاصطناعي.
              </p>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
              {/* Topic Header */}
              <div className="p-5 border-b border-slate-200 dark:border-slate-800 space-y-4 bg-gradient-to-l from-sky-50/60 via-white to-white dark:from-sky-950/20 dark:via-slate-900 dark:to-slate-900">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    {activeSection && (
                      <div className="text-xs font-bold text-sky-700 dark:text-sky-400">
                        {activeSection.titleAr}
                        {activeSection.titleEn ? ` (${activeSection.titleEn})` : ''}
                      </div>
                    )}
                    <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white leading-snug break-words">
                      {activeTopic.titleAr}
                      {activeTopic.titleEn ? (
                        <span
                          dir="ltr"
                          className="inline-block mr-2 text-base sm:text-lg font-semibold text-sky-700 dark:text-sky-300"
                        >
                          ({activeTopic.titleEn})
                        </span>
                      ) : null}
                    </h2>
                    {activeTopic.sourceMeta?.importedFromAi && (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-800 text-[11px] font-semibold">
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>
                          مستورد بالتحليل الذكي ({activeTopic.sourceMeta.fileName || 'مصدر تعليمي'})
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0 print:hidden">
                    <button
                      type="button"
                      onClick={() =>
                        setTopicModalState({
                          open: true,
                          topic: activeTopic,
                          defaultSectionId: activeTopic.sectionId,
                        })
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>تعديل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMoveTopicTarget(activeTopic);
                        setMoveDestinationSectionId(
                          sortedSections.find((s) => s.id !== activeTopic.sectionId)?.id ||
                            activeTopic.sectionId
                        );
                      }}
                      disabled={sortedSections.length < 2}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 disabled:opacity-40 text-xs font-semibold"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                      <span>نقل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 text-xs font-semibold"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>طباعة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTopicTarget(activeTopic)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-semibold"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف</span>
                    </button>
                  </div>
                </div>

                {/* 3 Synchronized View Tabs */}
                <div className="flex flex-wrap gap-2 pt-1 print:hidden">
                  <button
                    type="button"
                    onClick={() => setViewMode('detailed')}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                      viewMode === 'detailed'
                        ? 'bg-sky-600 text-white shadow-xs'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    <BookOpen className="w-4 h-4" />
                    <span>الشرح التفصيلي</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('summary')}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                      viewMode === 'summary'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    <ListChecks className="w-4 h-4" />
                    <span>ملخص للمراجعة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('mindmap')}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                      viewMode === 'mindmap'
                        ? 'bg-violet-600 text-white shadow-xs'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    <GitBranch className="w-4 h-4" />
                    <span>مخطط ذهني</span>
                  </button>
                </div>
              </div>

              {/* Topic Content Body */}
              <div className="p-5 sm:p-6 space-y-6">
                {viewMode === 'detailed' && (
                  <>
                    {activeTopic.definition.trim() && (
                      <div className="rounded-xl border border-sky-200 dark:border-sky-900 bg-sky-50/60 dark:bg-sky-950/25 p-4 space-y-1.5">
                        <h3 className="text-sm font-bold text-sky-900 dark:text-sky-200">
                          التعريف العلمي (Definition)
                        </h3>
                        <FormattedText
                          text={activeTopic.definition}
                          className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed"
                        />
                      </div>
                    )}

                    {activeTopic.mechanism.trim() && (
                      <div className="rounded-xl border border-violet-200 dark:border-violet-900 bg-violet-50/50 dark:bg-violet-950/20 p-4 space-y-1.5">
                        <h3 className="text-sm font-bold text-violet-900 dark:text-violet-200">
                          الآلية والمبدأ الدوائي (Mechanism)
                        </h3>
                        <FormattedText
                          text={activeTopic.mechanism}
                          className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed"
                        />
                      </div>
                    )}

                    {activeTopic.detailedContent.trim() && (
                      <div className="space-y-2">
                        <h3 className="text-base font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-2">
                          الشرح التفصيلي المتكامل (Detailed Explanation)
                        </h3>
                        <FormattedText
                          text={activeTopic.detailedContent}
                          className="text-sm sm:text-[15px] text-slate-800 dark:text-slate-200 leading-loose"
                        />
                      </div>
                    )}

                    {activeTopic.keyPoints.length > 0 && (
                      <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20 p-4 space-y-2">
                        <h3 className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                          أهم نقاط المراجعة والاختبارات (Key Points)
                        </h3>
                        <ul className="list-disc mr-5 space-y-1.5 text-sm text-slate-800 dark:text-slate-200">
                          {activeTopic.keyPoints.map((kp, i) => (
                            <li key={i}>{kp}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {activeTopic.warnings.length > 0 && (
                      <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/25 p-4 space-y-2">
                        <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200 font-bold text-sm">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <h3>تحذيرات وأخطاء شائعة (Clinical Warnings)</h3>
                        </div>
                        <ul className="list-disc mr-5 space-y-1.5 text-sm text-amber-950 dark:text-amber-100">
                          {activeTopic.warnings.map((w, i) => (
                            <li key={i}>{w}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {activeTopic.clinicalExamples.trim() && (
                      <div className="rounded-xl border border-teal-200 dark:border-teal-900 bg-teal-50/50 dark:bg-teal-950/20 p-4 space-y-1.5">
                        <h3 className="text-sm font-bold text-teal-900 dark:text-teal-200">
                          أمثلة وتطبيقات سريرية (Clinical Examples)
                        </h3>
                        <FormattedText
                          text={activeTopic.clinicalExamples}
                          className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed"
                        />
                      </div>
                    )}

                    {activeTopic.comparisonTables.length > 0 && (
                      <div className="space-y-3">
                        <h3 className="text-base font-bold text-slate-900 dark:text-white">
                          الجداول والمقارنات الدوائية (Comparison Tables)
                        </h3>
                        <GpTableRenderer tables={activeTopic.comparisonTables} />
                      </div>
                    )}

                    {activeTopic.englishTerms.length > 0 && (
                      <div className="space-y-2.5">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                          المصطلحات العلمية المعتمدة (Bilingual Glossary)
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {activeTopic.englishTerms.map((term) => (
                            <div
                              key={term.id}
                              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 p-3 flex flex-col gap-1"
                            >
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="text-xs font-bold text-slate-900 dark:text-white">
                                  {term.termAr}
                                </span>
                                <span
                                  dir="ltr"
                                  className="text-xs font-semibold text-sky-700 dark:text-sky-300"
                                >
                                  {term.termEn}
                                </span>
                              </div>
                              {term.note && (
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {term.note}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {activeAttachments.length > 0 && (
                      <div className="space-y-3">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                          الصور والمخططات وملفات PDF المرفقة ({activeAttachments.length})
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {activeAttachments.map((att) => {
                            const url = attachmentUrls.get(att.id) || '';
                            const isImage =
                              att.kind === 'image' ||
                              att.kind === 'diagram' ||
                              att.mimeType.startsWith('image/');
                            const isPdf =
                              att.kind === 'pdf' || att.mimeType === 'application/pdf';

                            return (
                              <div
                                key={att.id}
                                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 overflow-hidden"
                              >
                                {isImage && url ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setLightboxAttachment({ att, url });
                                      setLightboxZoom(1);
                                    }}
                                    className="w-full text-right group relative block"
                                  >
                                    <img
                                      src={url}
                                      alt={att.caption || att.fileName}
                                      className="w-full h-48 object-contain bg-white dark:bg-slate-950 p-2"
                                    />
                                    <div className="px-3 py-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                                      <span className="font-semibold truncate">
                                        {att.caption || att.fileName}
                                      </span>
                                      <span className="inline-flex items-center gap-1 text-sky-600 font-bold shrink-0">
                                        <Maximize2 className="w-3.5 h-3.5" />
                                        <span>تكبير</span>
                                      </span>
                                    </div>
                                  </button>
                                ) : (
                                  <div className="p-3.5 flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <FileText className="w-5 h-5 text-rose-500 shrink-0" />
                                      <div className="min-w-0">
                                        <div className="text-xs font-bold truncate">
                                          {att.caption || att.fileName}
                                        </div>
                                        <div className="text-[11px] text-slate-500">
                                          {Math.max(1, Math.round(att.size / 1024))} KB
                                        </div>
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      {isPdf && url && (
                                        <button
                                          type="button"
                                          onClick={() => setPdfPreview({ att, url })}
                                          className="px-2.5 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-bold"
                                        >
                                          عرض
                                        </button>
                                      )}
                                      {url && (
                                        <a
                                          href={url}
                                          download={att.fileName}
                                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-white text-slate-600 dark:text-slate-300"
                                          title="تنزيل الملف"
                                        >
                                          <Download className="w-4 h-4" />
                                        </a>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {linkedTopics.length > 0 && (
                      <div className="space-y-2.5">
                        <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-white">
                          <Link2 className="w-4 h-4 text-sky-600" />
                          <h3>موضوعات مترابطة في المقدمة (Related Topics)</h3>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {linkedTopics.map((lt) => (
                            <button
                              key={lt.id}
                              type="button"
                              onClick={() => selectTopic(lt)}
                              className="px-3 py-1.5 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 hover:bg-sky-100 text-xs font-bold text-sky-800 dark:text-sky-200"
                            >
                              {lt.titleAr}
                              {lt.titleEn ? ` (${lt.titleEn})` : ''}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {activeTopic.references.length > 0 && (
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 p-4 space-y-2">
                        <h3 className="text-xs font-bold text-slate-700 dark:text-slate-300">
                          المراجع العلمية (References)
                        </h3>
                        <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                          {activeTopic.references.map((r) => (
                            <li key={r.id} className="flex items-center justify-between gap-2 flex-wrap">
                              <span>
                                • <strong>{r.title}</strong>
                                {r.source ? ` — ${r.source}` : ''}
                                {r.year ? ` (${r.year})` : ''}
                              </span>
                              {r.url && (
                                <a
                                  href={r.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-sky-600 hover:underline"
                                >
                                  <span>فتح الرابط</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </>
                )}

                {viewMode === 'summary' && (
                  <div className="space-y-5">
                    <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/25 p-4 flex items-center justify-between gap-2 flex-wrap">
                      <div className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                        ملخص المراجعة السريعة — مستخلص تلقائياً من محتوى هذا الموضوع
                      </div>
                      <button
                        type="button"
                        onClick={() => setViewMode('detailed')}
                        className="text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:underline"
                      >
                        الانتقال للشرح التفصيلي الكامل
                      </button>
                    </div>

                    {activeTopic.definition.trim() && (
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-1">
                        <div className="text-xs font-bold text-sky-700 dark:text-sky-400">
                          الخلاصة والتعريف الأساسي
                        </div>
                        <FormattedText
                          text={activeTopic.definition}
                          className="text-sm text-slate-800 dark:text-slate-200"
                        />
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {activeTopic.keyPoints.length > 0 && (
                        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20 p-4 space-y-2">
                          <div className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                            النقاط الجوهرية للحفظ والمراجعة
                          </div>
                          <ul className="list-disc mr-4 space-y-1.5 text-xs sm:text-sm text-slate-800 dark:text-slate-200">
                            {activeTopic.keyPoints.map((kp, i) => (
                              <li key={i}>{kp}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {activeTopic.warnings.length > 0 && (
                        <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20 p-4 space-y-2">
                          <div className="text-xs font-bold text-amber-900 dark:text-amber-200">
                            تنبيهات سريرية لا تُنسى
                          </div>
                          <ul className="list-disc mr-4 space-y-1.5 text-xs sm:text-sm text-amber-950 dark:text-amber-100">
                            {activeTopic.warnings.map((w, i) => (
                              <li key={i}>{w}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>

                    {activeTopic.mechanism.trim() && (
                      <div className="rounded-xl border border-violet-200 dark:border-violet-900 bg-violet-50/40 dark:bg-violet-950/20 p-4 space-y-1">
                        <div className="text-xs font-bold text-violet-900 dark:text-violet-200">
                          مختصر الآلية (Mechanism Snapshot)
                        </div>
                        <FormattedText
                          text={activeTopic.mechanism}
                          className="text-xs sm:text-sm text-slate-800 dark:text-slate-200"
                        />
                      </div>
                    )}

                    {activeTopic.comparisonTables.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                          جداول المقارنة السريعة
                        </div>
                        <GpTableRenderer tables={activeTopic.comparisonTables} compact />
                      </div>
                    )}

                    {activeTopic.englishTerms.length > 0 && (
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                        <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                          مفاتيح المصطلحات الإنجليزية
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {activeTopic.englishTerms.map((t) => (
                            <span
                              key={t.id}
                              className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs"
                            >
                              <strong>{t.termAr}</strong>{' '}
                              <span dir="ltr" className="text-sky-700 dark:text-sky-300">
                                ({t.termEn})
                              </span>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {viewMode === 'mindmap' && (
                  <GpMindMapViewer
                    topic={activeTopic}
                    onEditTopic={() =>
                      setTopicModalState({
                        open: true,
                        topic: activeTopic,
                        defaultSectionId: activeTopic.sectionId,
                      })
                    }
                  />
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Add/Edit Section Modal */}
      {sectionModalState.open && (
        <GpSectionModal
          section={sectionModalState.section}
          onClose={() => setSectionModalState({ open: false, section: null })}
          onSaved={async (saved) => {
            await onDataChanged();
            setExpandedSections((prev) => new Set(prev).add(saved.id));
          }}
        />
      )}

      {/* Add/Edit Topic Modal */}
      {topicModalState.open && (
        <GpTopicEditorModal
          topic={topicModalState.topic}
          defaultSectionId={topicModalState.defaultSectionId}
          sections={sortedSections}
          allTopics={topics}
          existingAttachments={
            topicModalState.topic
              ? attachments.filter((a) => a.topicId === topicModalState.topic!.id)
              : []
          }
          onClose={() =>
            setTopicModalState({ open: false, topic: null, defaultSectionId: '' })
          }
          onSaved={async (saved) => {
            await onDataChanged();
            selectTopic(saved);
          }}
        />
      )}

      {/* AI Import & Draft Review Modal */}
      {aiImportOpen && (
        <GpAiImportModal
          sections={sortedSections}
          topics={topics}
          defaultSectionId={activeSection?.id}
          onClose={() => setAiImportOpen(false)}
          onImported={async (saved) => {
            await onDataChanged();
            selectTopic(saved);
          }}
        />
      )}

      {/* Safe Delete Section Modal */}
      {deleteSectionTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              حذف قسم: {deleteSectionTarget.titleAr}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              يحتوي هذا القسم على {(topicsBySection.get(deleteSectionTarget.id) || []).length}{' '}
              موضوعات. كيف تفضل التعامل مع موضوعاته قبل الحذف؟
            </p>

            <div className="space-y-2.5 text-xs">
              {sortedSections.filter((s) => s.id !== deleteSectionTarget.id).length > 0 && (
                <label className="block p-3 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer space-y-2">
                  <div className="flex items-center gap-2 font-bold">
                    <input
                      type="radio"
                      checked={deleteSectionMode === 'move-topics'}
                      onChange={() => setDeleteSectionMode('move-topics')}
                    />
                    <span>نقل الموضوعات إلى قسم آخر (موصى به)</span>
                  </div>
                  {deleteSectionMode === 'move-topics' && (
                    <select
                      value={deleteTargetSectionId}
                      onChange={(e) => setDeleteTargetSectionId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {sortedSections
                        .filter((s) => s.id !== deleteSectionTarget.id)
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.titleAr}
                          </option>
                        ))}
                    </select>
                  )}
                </label>
              )}

              <label className="flex items-center gap-2 p-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50/40 dark:bg-rose-950/20 cursor-pointer font-bold text-rose-700 dark:text-rose-300">
                <input
                  type="radio"
                  checked={deleteSectionMode === 'delete-topics'}
                  onChange={() => setDeleteSectionMode('delete-topics')}
                />
                <span>حذف القسم مع جميع موضوعاته ومرفقاته نهائياً</span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteSectionTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteSection}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Topic Confirm Modal */}
      {deleteTopicTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              تأكيد حذف الموضوع
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              هل أنت متأكد من حذف الموضوع <strong>"{deleteTopicTarget.titleAr}"</strong> وجميع
              مرفقاته؟
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTopicTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteTopic}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
              >
                حذف الموضوع
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Move Topic Modal */}
      {moveTopicTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              نقل موضوع إلى قسم آخر
            </h3>
            <div className="text-xs text-slate-600 dark:text-slate-300">
              الموضوع: <strong>{moveTopicTarget.titleAr}</strong>
            </div>
            <select
              value={moveDestinationSectionId}
              onChange={(e) => setMoveDestinationSectionId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              {sortedSections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.titleAr}
                </option>
              ))}
            </select>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setMoveTopicTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmMoveTopic}
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold"
              >
                نقل الموضوع
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Zoomable Image Lightbox */}
      {lightboxAttachment && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 flex flex-col">
          <div className="px-4 py-3 flex items-center justify-between text-white border-b border-white/10">
            <span className="text-sm font-bold truncate">
              {lightboxAttachment.att.caption || lightboxAttachment.att.fileName}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setLightboxZoom((z) => Math.max(0.5, z - 0.25))}
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="text-xs font-bold min-w-[44px] text-center">
                {Math.round(lightboxZoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setLightboxZoom((z) => Math.min(3, z + 0.25))}
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setLightboxZoom(1)}
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setLightboxAttachment(null)}
                className="p-2 rounded-lg bg-rose-600 hover:bg-rose-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-auto flex items-center justify-center p-6">
            <img
              src={lightboxAttachment.url}
              alt={lightboxAttachment.att.caption || lightboxAttachment.att.fileName}
              style={{ transform: `scale(${lightboxZoom})` }}
              className="max-w-full max-h-full object-contain transition-transform"
            />
          </div>
        </div>
      )}

      {/* PDF Inline Preview Modal */}
      {pdfPreview && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex flex-col p-3 sm:p-6">
          <div className="bg-white dark:bg-slate-900 rounded-2xl flex-1 flex flex-col overflow-hidden border border-slate-200 dark:border-slate-800">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="text-sm font-bold truncate">
                {pdfPreview.att.caption || pdfPreview.att.fileName}
              </span>
              <div className="flex items-center gap-2">
                <a
                  href={pdfPreview.url}
                  download={pdfPreview.att.fileName}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-bold"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تنزيل PDF</span>
                </a>
                <button
                  type="button"
                  onClick={() => setPdfPreview(null)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <iframe
              src={pdfPreview.url}
              title={pdfPreview.att.fileName}
              className="w-full flex-1 bg-slate-100"
            />
          </div>
        </div>
      )}
    </div>
  );
};

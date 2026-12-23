import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  GitBranch,
  Maximize2,
  Plus,
  RotateCcw,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  GpMindMapColor,
  GpMindMapNode,
  GpTopic,
} from '../types/pharmacology';
import { stripRichTextFormatting } from '../utils/richText';
import { useConfirmDelete } from './DoubleConfirmDeleteProvider';

const COLOR_STYLES: Record<
  GpMindMapColor,
  {
    card: string;
    badge: string;
    connector: string;
  }
> = {
  sky: {
    card: 'border-sky-300 dark:border-sky-700 bg-sky-50/90 dark:bg-sky-950/40 text-sky-950 dark:text-sky-100',
    badge: 'bg-sky-600 text-white',
    connector: 'border-sky-300 dark:border-sky-700',
  },
  emerald: {
    card: 'border-emerald-300 dark:border-emerald-700 bg-emerald-50/90 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-100',
    badge: 'bg-emerald-600 text-white',
    connector: 'border-emerald-300 dark:border-emerald-700',
  },
  amber: {
    card: 'border-amber-300 dark:border-amber-700 bg-amber-50/90 dark:bg-amber-950/40 text-amber-950 dark:text-amber-100',
    badge: 'bg-amber-600 text-white',
    connector: 'border-amber-300 dark:border-amber-700',
  },
  violet: {
    card: 'border-violet-300 dark:border-violet-700 bg-violet-50/90 dark:bg-violet-950/40 text-violet-950 dark:text-violet-100',
    badge: 'bg-violet-600 text-white',
    connector: 'border-violet-300 dark:border-violet-700',
  },
  rose: {
    card: 'border-rose-300 dark:border-rose-700 bg-rose-50/90 dark:bg-rose-950/40 text-rose-950 dark:text-rose-100',
    badge: 'bg-rose-600 text-white',
    connector: 'border-rose-300 dark:border-rose-700',
  },
  teal: {
    card: 'border-teal-300 dark:border-teal-700 bg-teal-50/90 dark:bg-teal-950/40 text-teal-950 dark:text-teal-100',
    badge: 'bg-teal-600 text-white',
    connector: 'border-teal-300 dark:border-teal-700',
  },
};

const COLOR_LABELS: Record<GpMindMapColor, string> = {
  sky: 'أزرق سماوي',
  emerald: 'أخضر',
  amber: 'عنبر',
  violet: 'بنفسجي',
  rose: 'تحذير أحمر',
  teal: 'تركواز',
};

function buildDerivedNodesFromTopic(topic: GpTopic): GpMindMapNode[] {
  const nodes: GpMindMapNode[] = [
    {
      id: 'auto-root',
      parentId: null,
      labelAr: topic.titleAr,
      labelEn: topic.titleEn || undefined,
      note: stripRichTextFormatting(topic.definition || '').slice(0, 220) || undefined,
      color: 'sky',
      order: 0,
    },
  ];
  let order = 1;
  if (topic.definition.trim()) {
    nodes.push({
      id: 'auto-def',
      parentId: 'auto-root',
      labelAr: 'التعريف العلمي',
      note: stripRichTextFormatting(topic.definition).slice(0, 260),
      color: 'teal',
      order: order++,
    });
  }
  if (topic.mechanism.trim()) {
    nodes.push({
      id: 'auto-mech',
      parentId: 'auto-root',
      labelAr: 'الآلية والمبدأ الدوائي',
      note: stripRichTextFormatting(topic.mechanism).slice(0, 260),
      color: 'violet',
      order: order++,
    });
  }
  if (topic.keyPoints.length > 0) {
    const kpId = 'auto-kp';
    nodes.push({
      id: kpId,
      parentId: 'auto-root',
      labelAr: 'أهم نقاط المراجعة',
      color: 'emerald',
      order: order++,
    });
    topic.keyPoints.slice(0, 6).forEach((kp, idx) => {
      nodes.push({
        id: `auto-kp-${idx}`,
        parentId: kpId,
        labelAr: kp,
        color: 'emerald',
        order: order++,
      });
    });
  }
  if (topic.warnings.length > 0) {
    const warnId = 'auto-warn';
    nodes.push({
      id: warnId,
      parentId: 'auto-root',
      labelAr: 'التحذيرات والأخطاء الشائعة',
      color: 'rose',
      order: order++,
    });
    topic.warnings.slice(0, 4).forEach((w, idx) => {
      nodes.push({
        id: `auto-warn-${idx}`,
        parentId: warnId,
        labelAr: w,
        color: 'rose',
        order: order++,
      });
    });
  }
  if (topic.clinicalExamples.trim()) {
    nodes.push({
      id: 'auto-clin',
      parentId: 'auto-root',
      labelAr: 'أمثلة وتطبيقات سريرية',
      note: stripRichTextFormatting(topic.clinicalExamples).slice(0, 260),
      color: 'amber',
      order: order++,
    });
  }
  if (topic.englishTerms.length > 0) {
    const termId = 'auto-terms';
    nodes.push({
      id: termId,
      parentId: 'auto-root',
      labelAr: 'المصطلحات الإنجليزية الأساسية',
      color: 'sky',
      order: order++,
    });
    topic.englishTerms.slice(0, 6).forEach((t, idx) => {
      nodes.push({
        id: `auto-term-${idx}`,
        parentId: termId,
        labelAr: t.termAr,
        labelEn: t.termEn,
        note: t.note,
        color: 'sky',
        order: order++,
      });
    });
  }
  return nodes;
}

interface TreeNode extends GpMindMapNode {
  children: TreeNode[];
}

function buildMindMapTree(nodes: GpMindMapNode[]): TreeNode[] {
  const sorted = [...nodes].sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
  const map = new Map<string, TreeNode>();
  for (const n of sorted) {
    map.set(n.id, { ...n, children: [] });
  }
  const roots: TreeNode[] = [];
  for (const node of map.values()) {
    if (node.parentId && map.has(node.parentId) && node.parentId !== node.id) {
      map.get(node.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

interface GpMindMapViewerProps {
  topic: GpTopic;
  onEditTopic?: () => void;
}

export const GpMindMapViewer: React.FC<GpMindMapViewerProps> = ({ topic, onEditTopic }) => {
  const [zoom, setZoom] = useState(1);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const effectiveNodes = useMemo(
    () =>
      topic.mindMapNodes && topic.mindMapNodes.length > 0
        ? topic.mindMapNodes
        : buildDerivedNodesFromTopic(topic),
    [topic]
  );
  const isAutoDerived = !topic.mindMapNodes || topic.mindMapNodes.length === 0;
  const tree = useMemo(() => buildMindMapTree(effectiveNodes), [effectiveNodes]);

  const selectedNode = useMemo(
    () => effectiveNodes.find((n) => n.id === selectedNodeId) || null,
    [effectiveNodes, selectedNodeId]
  );

  const toggleCollapse = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderBranch = (node: TreeNode, depth = 0): React.ReactNode => {
    const colorKey: GpMindMapColor =
      node.color && COLOR_STYLES[node.color] ? node.color : depth === 0 ? 'sky' : 'teal';
    const style = COLOR_STYLES[colorKey];
    const hasChildren = node.children.length > 0;
    const isCollapsed = collapsedIds.has(node.id);
    const isSelected = selectedNodeId === node.id;

    return (
      <div key={node.id} className="relative">
        <div className="flex items-start gap-2.5">
          <button
            type="button"
            onClick={() => setSelectedNodeId(isSelected ? null : node.id)}
            className={`text-right rounded-xl border-2 px-3.5 py-2.5 transition-all shadow-xs max-w-md ${style.card} ${
              isSelected ? 'ring-2 ring-sky-500 ring-offset-2 dark:ring-offset-slate-950' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="font-bold text-sm leading-snug">{node.labelAr}</div>
              {hasChildren && (
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleCollapse(node.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.stopPropagation();
                      toggleCollapse(node.id);
                    }
                  }}
                  title={isCollapsed ? 'توسيع الفروع' : 'طي الفروع'}
                  className={`inline-flex items-center justify-center w-5 h-5 rounded-md text-[10px] font-bold shrink-0 ${style.badge}`}
                >
                  {isCollapsed ? (
                    <ChevronLeft className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </span>
              )}
            </div>
            {node.labelEn && (
              <div
                dir="ltr"
                className="text-xs font-medium opacity-80 mt-0.5 text-left"
              >
                {node.labelEn}
              </div>
            )}
            {node.note && (
              <div className="text-xs opacity-90 mt-1.5 leading-relaxed border-t border-current/15 pt-1.5">
                {node.note}
              </div>
            )}
          </button>
        </div>

        {hasChildren && !isCollapsed && (
          <div
            className={`mr-5 sm:mr-8 mt-2.5 pr-4 border-r-2 space-y-2.5 ${style.connector}`}
          >
            {node.children.map((child) => renderBranch(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <GitBranch className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
          <span>
            {isAutoDerived
              ? 'مخطط ذهني مولّد تلقائياً من محتوى هذا الموضوع (متزامن مع أي تعديل).'
              : `مخطط ذهني مهيكل (${effectiveNodes.length} عقدة) متزامن مع الموضوع.`}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.1).toFixed(2))))}
            title="تصغير المخطط"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 text-slate-700 dark:text-slate-200"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="text-xs font-bold px-2 min-w-[46px] text-center text-slate-700 dark:text-slate-200">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.5, Number((z + 0.1).toFixed(2))))}
            title="تكبير المخطط"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 text-slate-700 dark:text-slate-200"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setCollapsedIds(new Set());
            }}
            title="إعادة ضبط التكبير وتوسيع الكل"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 text-slate-700 dark:text-slate-200"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          {onEditTopic && (
            <button
              type="button"
              onClick={onEditTopic}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold mr-1"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>تعديل عقد المخطط</span>
            </button>
          )}
        </div>
      </div>

      {selectedNode && (
        <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 p-3 text-sm">
          <div className="font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
            <span>{selectedNode.labelAr}</span>
            {selectedNode.labelEn && (
              <span dir="ltr" className="text-xs font-medium text-sky-700 dark:text-sky-300">
                ({selectedNode.labelEn})
              </span>
            )}
          </div>
          {selectedNode.note && (
            <p className="text-xs text-slate-700 dark:text-slate-300 mt-1 leading-relaxed">
              {selectedNode.note}
            </p>
          )}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-4 sm:p-6 overflow-auto min-h-[260px]">
        <div
          style={{
            transform: `scale(${zoom})`,
            transformOrigin: 'top right',
            width: zoom < 1 ? `${Math.round((1 / zoom) * 100)}%` : '100%',
          }}
          className="space-y-4 transition-transform"
        >
          {tree.map((root) => renderBranch(root, 0))}
        </div>
      </div>
    </div>
  );
};

interface GpMindMapEditorProps {
  nodes: GpMindMapNode[];
  defaultRootTitleAr?: string;
  defaultRootTitleEn?: string;
  onChange: (next: GpMindMapNode[]) => void;
}

export const GpMindMapEditor: React.FC<GpMindMapEditorProps> = ({
  nodes,
  defaultRootTitleAr = 'العنوان الرئيسي',
  defaultRootTitleEn = '',
  onChange,
}) => {
  const { requestDelete } = useConfirmDelete();
  const ensureRootAndAddChild = () => {
    if (nodes.length === 0) {
      const rootId = `mm-${crypto.randomUUID()}`;
      onChange([
        {
          id: rootId,
          parentId: null,
          labelAr: defaultRootTitleAr,
          labelEn: defaultRootTitleEn || undefined,
          color: 'sky',
          order: 0,
        },
        {
          id: `mm-${crypto.randomUUID()}`,
          parentId: rootId,
          labelAr: 'فرع رئيسي جديد',
          color: 'emerald',
          order: 1,
        },
      ]);
      return;
    }
    const rootId = nodes[0].id;
    onChange([
      ...nodes,
      {
        id: `mm-${crypto.randomUUID()}`,
        parentId: rootId,
        labelAr: 'فرع جديد',
        color: 'teal',
        order: nodes.length,
      },
    ]);
  };

  const addChildTo = (parentId: string) => {
    onChange([
      ...nodes,
      {
        id: `mm-${crypto.randomUUID()}`,
        parentId,
        labelAr: 'عقدة فرعية',
        color: 'emerald',
        order: nodes.length,
      },
    ]);
  };

  const removeNodeAndDescendants = (id: string) => {
    const targetNode = nodes.find((n) => n.id === id);
    const toRemove = new Set<string>([id]);
    let added = true;
    while (added) {
      added = false;
      for (const n of nodes) {
        if (n.parentId && toRemove.has(n.parentId) && !toRemove.has(n.id)) {
          toRemove.add(n.id);
          added = true;
        }
      }
    }
    const descendantCount = toRemove.size - 1;
    const itemName =
      targetNode?.labelAr?.trim() || targetNode?.labelEn?.trim() || 'عقدة في المخطط الذهني';
    const previewNames = nodes
      .filter((n) => toRemove.has(n.id))
      .map((n) => n.labelAr || n.labelEn || 'عقدة فرعية');
    requestDelete({
      itemName,
      itemType: 'عقدة مخطط ذهني',
      recoverable: false,
      impactNote:
        descendantCount > 0
          ? `سيؤدي حذف هذه العقدة أيضاً إلى حذف ${descendantCount} عقدة فرعية مرتبطة بها داخل هذا المخطط.`
          : 'سيتم إزالة هذه العقدة من المخطط الذهني للموضوع عند الحفظ.',
      bulkSummary:
        toRemove.size > 1
          ? {
              count: toRemove.size,
              items: previewNames,
            }
          : undefined,
      onConfirm: () => {
        onChange(nodes.filter((n) => !toRemove.has(n.id)));
      },
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="text-xs font-semibold text-slate-600 dark:text-slate-400">
          عقد المخطط الذهني ({nodes.length})
        </div>
        <button
          type="button"
          onClick={ensureRootAndAddChild}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-800 hover:bg-violet-100 text-xs font-semibold"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{nodes.length === 0 ? 'إنشاء مخطط ذهني مخصص' : 'إضافة فرع'}</span>
        </button>
      </div>

      {nodes.length === 0 ? (
        <div className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-3">
          عند تركه فارغاً سيولّد التطبيق المخطط الذهني تلقائياً من التعريف والآلية ونقاط المراجعة والتحذيرات.
        </div>
      ) : (
        <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
          {nodes.map((node, idx) => (
            <div
              key={node.id}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 space-y-2"
            >
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <div className="sm:col-span-4">
                  <input
                    type="text"
                    value={node.labelAr}
                    onChange={(e) =>
                      onChange(
                        nodes.map((n) =>
                          n.id === node.id ? { ...n, labelAr: e.target.value } : n
                        )
                      )
                    }
                    placeholder="العنوان بالعربية"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold bg-white dark:bg-slate-950"
                  />
                </div>
                <div className="sm:col-span-3">
                  <input
                    type="text"
                    dir="ltr"
                    value={node.labelEn || ''}
                    onChange={(e) =>
                      onChange(
                        nodes.map((n) =>
                          n.id === node.id ? { ...n, labelEn: e.target.value } : n
                        )
                      )
                    }
                    placeholder="English label"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs bg-white dark:bg-slate-950"
                  />
                </div>
                <div className="sm:col-span-3">
                  <select
                    value={node.parentId || ''}
                    onChange={(e) =>
                      onChange(
                        nodes.map((n) =>
                          n.id === node.id
                            ? { ...n, parentId: e.target.value || null }
                            : n
                        )
                      )
                    }
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs bg-white dark:bg-slate-950"
                  >
                    <option value="">العقدة الجذرية (Root)</option>
                    {nodes
                      .filter((other) => other.id !== node.id)
                      .map((other) => (
                        <option key={other.id} value={other.id}>
                          فرع من: {other.labelAr || other.labelEn}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="sm:col-span-2 flex items-center gap-1 justify-end">
                  <select
                    value={node.color || 'sky'}
                    onChange={(e) =>
                      onChange(
                        nodes.map((n) =>
                          n.id === node.id
                            ? { ...n, color: e.target.value as GpMindMapColor }
                            : n
                        )
                      )
                    }
                    className="px-1.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] bg-white dark:bg-slate-950"
                  >
                    {(Object.keys(COLOR_LABELS) as GpMindMapColor[]).map((c) => (
                      <option key={c} value={c}>
                        {COLOR_LABELS[c]}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => addChildTo(node.id)}
                    title="إضافة فرع تابع"
                    className="p-1.5 rounded-lg text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-950/30"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                  {idx > 0 || nodes.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => removeNodeAndDescendants(node.id)}
                      title="حذف العقدة وفروعها"
                      className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  ) : null}
                </div>
              </div>
              <input
                type="text"
                value={node.note || ''}
                onChange={(e) =>
                  onChange(
                    nodes.map((n) =>
                      n.id === node.id ? { ...n, note: e.target.value } : n
                    )
                  )
                }
                placeholder="ملاحظة أو شرح موجز يظهر داخل العقدة (اختياري)"
                className="w-full px-2.5 py-1 rounded-lg border border-slate-100 dark:border-slate-800 text-xs bg-slate-50 dark:bg-slate-950"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

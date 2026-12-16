import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Box,
  Camera,
  Check,
  Crop,
  Download,
  ImagePlus,
  Layers,
  RefreshCw,
  RotateCcw,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  DEFAULT_FULL_QUAD,
  detectCartonQuadWithAi,
  processStudioImage,
  revokeStudioResultUrls,
  type StudioBackdropMode,
  type StudioProcessResult,
  type StudioQuad,
  type StudioViewMode,
} from '../utils/imageStudioEngine';
import { CameraCaptureModal } from './CameraCaptureModal';

export interface StudioSourceImage {
  id: string;
  label?: string;
  blob: Blob;
  existingImageId?: string;
}

export interface StudioSavePayload {
  blob: Blob;
  mimeType: string;
  caption: string;
  enhancedFromImageId?: string;
  studioPreset: string;
  viewMode: StudioViewMode;
  setAsPrimary: boolean;
}

interface DrugImageStudioModalProps {
  open: boolean;
  drugName?: string;
  initialImages?: StudioSourceImage[];
  initialIndex?: number;
  onClose: () => void;
  onSaveEnhanced: (payload: StudioSavePayload) => Promise<void> | void;
}

type CornerKey = keyof StudioQuad;

export const DrugImageStudioModal: React.FC<DrugImageStudioModalProps> = ({
  open,
  drugName,
  initialImages = [],
  initialIndex = 0,
  onClose,
  onSaveEnhanced,
}) => {
  const [items, setItems] = useState<StudioSourceImage[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);

  const [viewMode, setViewMode] = useState<StudioViewMode>('box3d');
  const [backdrop, setBackdrop] = useState<StudioBackdropMode>('white');
  const [removeBackground, setRemoveBackground] = useState(true);
  const [bgTolerance, setBgTolerance] = useState(26);
  const [sharpness, setSharpness] = useState(0.75);
  const [lightingBoost, setLightingBoost] = useState(3);
  const [customQuad, setCustomQuad] = useState<StudioQuad | null>(null);
  const [isTightCarton, setIsTightCarton] = useState(false);
  const [detectedObjectType, setDetectedObjectType] = useState<string>('carton_box');
  const [editingCorners, setEditingCorners] = useState(false);
  const [setAsPrimary, setSetAsPrimary] = useState(true);

  const [processing, setProcessing] = useState(false);
  const [aiDetecting, setAiDetecting] = useState(false);
  const [usedAiQuad, setUsedAiQuad] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<StudioProcessResult | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [draggingCorner, setDraggingCorner] = useState<CornerKey | null>(null);

  const cropBoxRef = useRef<HTMLDivElement | null>(null);
  const resultRef = useRef<StudioProcessResult | null>(null);
  const aiReqSeqRef = useRef(0);
  const userEditedQuadRef = useRef(false);
  const skipNextDebounceRef = useRef(true);

  // Sync initial images whenever opened
  useEffect(() => {
    if (!open) {
      aiReqSeqRef.current += 1;
      userEditedQuadRef.current = false;
      skipNextDebounceRef.current = true;
      revokeStudioResultUrls(resultRef.current);
      resultRef.current = null;
      setResult(null);
      setEditingCorners(false);
      setAiDetecting(false);
      setUsedAiQuad(false);
      setIsTightCarton(false);
      setDetectedObjectType('carton_box');
      setError('');
      return;
    }
    setItems(initialImages);
    setActiveIdx(
      initialImages.length > 0
        ? Math.min(Math.max(0, initialIndex), initialImages.length - 1)
        : 0
    );
    userEditedQuadRef.current = false;
    skipNextDebounceRef.current = true;
    setCustomQuad(null);
    setUsedAiQuad(false);
    setIsTightCarton(false);
    setDetectedObjectType('carton_box');
    setEditingCorners(false);
    setError('');
  }, [open, initialImages, initialIndex]);

  const activeItem = items[activeIdx] || null;

  const runProcessing = useCallback(
    async (
      overrideQuad?: StudioQuad | null,
      overrideMeta?: { isTightCarton?: boolean; objectType?: string }
    ) => {
      if (!activeItem) return;
      setProcessing(true);
      setError('');
      try {
        const nextRes = await processStudioImage(activeItem.blob, {
          backdrop,
          removeBackground,
          bgTolerance,
          sharpness,
          lightingBoost,
          quad: overrideQuad === undefined ? customQuad : overrideQuad,
          isTightCarton: overrideMeta?.isTightCarton ?? isTightCarton,
          objectType: overrideMeta?.objectType ?? detectedObjectType,
        });
        revokeStudioResultUrls(resultRef.current);
        resultRef.current = nextRes;
        setResult(nextRes);
        if (overrideQuad === undefined && !customQuad) {
          setCustomQuad(nextRes.detectedQuad);
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'تعذر معالجة هذه الصورة. جرّب اختيار صورة أوضح.'
        );
      } finally {
        setProcessing(false);
      }
    },
    [
      activeItem,
      backdrop,
      removeBackground,
      bgTolerance,
      sharpness,
      lightingBoost,
      customQuad,
      isTightCarton,
      detectedObjectType,
    ]
  );

  const latestRunProcessingRef = useRef(runProcessing);
  latestRunProcessingRef.current = runProcessing;

  useEffect(() => {
    if (!open || !activeItem) return;
    void runProcessing();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeItem?.id, backdrop, removeBackground]);

  // Auto-detect exact carton bounds with AI when a new image opens in the Studio
  useEffect(() => {
    if (!open || !activeItem) return;
    const seq = ++aiReqSeqRef.current;
    userEditedQuadRef.current = false;
    setUsedAiQuad(false);
    setIsTightCarton(false);
    setDetectedObjectType('carton_box');

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return;
    }

    const controller = new AbortController();
    setAiDetecting(true);
    void detectCartonQuadWithAi(activeItem.blob, controller.signal)
      .then((aiBounds) => {
        if (seq !== aiReqSeqRef.current || userEditedQuadRef.current) return;
        if (aiBounds?.found && aiBounds.quad) {
          setCustomQuad(aiBounds.quad);
          setUsedAiQuad(true);
          setIsTightCarton(true);
          setDetectedObjectType(aiBounds.objectType || 'carton_box');
          void latestRunProcessingRef.current(aiBounds.quad, {
            isTightCarton: true,
            objectType: aiBounds.objectType || 'carton_box',
          });
        }
      })
      .finally(() => {
        if (seq === aiReqSeqRef.current) {
          setAiDetecting(false);
        }
      });

    return () => {
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeItem?.id]);

  // Debounced live update when user adjusts quality/tolerance sliders
  useEffect(() => {
    if (!open || !activeItem) return;
    if (skipNextDebounceRef.current) {
      skipNextDebounceRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      void runProcessing();
    }, 220);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bgTolerance, sharpness, lightingBoost]);

  const handleAiDetectCarton = async () => {
    if (!activeItem || aiDetecting || processing) return;
    const seq = ++aiReqSeqRef.current;
    userEditedQuadRef.current = false;
    setAiDetecting(true);
    setError('');
    try {
      const aiBounds = await detectCartonQuadWithAi(activeItem.blob);
      if (seq !== aiReqSeqRef.current) return;
      if (aiBounds?.found && aiBounds.quad) {
        setCustomQuad(aiBounds.quad);
        setUsedAiQuad(true);
        setIsTightCarton(true);
        setDetectedObjectType(aiBounds.objectType || 'carton_box');
        setEditingCorners(false);
        await runProcessing(aiBounds.quad, {
          isTightCarton: true,
          objectType: aiBounds.objectType || 'carton_box',
        });
      } else {
        setUsedAiQuad(false);
        setIsTightCarton(false);
        setCustomQuad(null);
        await runProcessing(null, { isTightCarton: false });
        setError('تم تطبيق العزل المحلي للكرتون؛ ويمكنك تعديل الزوايا الأربع يدوياً إن لزم.');
      }
    } finally {
      if (seq === aiReqSeqRef.current) {
        setAiDetecting(false);
      }
    }
  };

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const added: StudioSourceImage[] = [];
    for (let i = 0; i < fileList.length; i++) {
      const f = fileList[i];
      if (!f.type.startsWith('image/')) continue;
      added.push({
        id: `studio-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
        label: f.name,
        blob: f,
      });
    }
    if (added.length === 0) {
      setError('يرجى اختيار ملفات صور صالحة (PNG / JPG / WEBP).');
      e.target.value = '';
      return;
    }
    const nextIdx = items.length;
    setItems((prev) => [...prev, ...added]);
    setActiveIdx(nextIdx);
    setCustomQuad(null);
    e.target.value = '';
  };

  const handleCameraCapture = (blob: Blob) => {
    const added: StudioSourceImage = {
      id: `studio-cam-${Date.now()}`,
      label: 'لقطة كاميرا',
      blob,
    };
    const nextIdx = items.length;
    setItems((prev) => [...prev, added]);
    setActiveIdx(nextIdx);
    setCustomQuad(null);
  };

  // Interactive 4-corner drag handlers
  const activeQuad = customQuad || result?.detectedQuad || DEFAULT_FULL_QUAD;

  const updateCornerFromPointer = (clientX: number, clientY: number) => {
    if (!draggingCorner || !cropBoxRef.current) return;
    const rect = cropBoxRef.current.getBoundingClientRect();
    const nx = Math.max(0.01, Math.min(0.99, (clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0.01, Math.min(0.99, (clientY - rect.top) / Math.max(1, rect.height)));
    setCustomQuad((prev) => ({
      ...(prev || result?.detectedQuad || DEFAULT_FULL_QUAD),
      [draggingCorner]: { x: nx, y: ny },
    }));
  };

  const selectedOutput = useMemo(() => {
    if (!result) return null;
    if (viewMode === 'cutout') {
      return {
        blob: result.cutoutBlob,
        url: result.cutoutUrl,
        label: 'صورة مفرّغة الخلفية (PNG)',
        preset: `${result.presetSummary}|mode:cutout`,
      };
    }
    if (viewMode === 'enhanced') {
      return {
        blob: result.enhancedBlob,
        url: result.enhancedUrl,
        label: 'صورة استوديو مسطّحة محسّنة',
        preset: `${result.presetSummary}|mode:enhanced`,
      };
    }
    return {
      blob: result.box3dBlob,
      url: result.box3dUrl,
      label: 'عرض ثلاثي الأبعاد 3D للعبوة الدوائية',
      preset: `${result.presetSummary}|mode:box3d`,
    };
  }, [result, viewMode]);

  const handleSave = async () => {
    if (!selectedOutput || !activeItem || saving) return;
    setSaving(true);
    try {
      await onSaveEnhanced({
        blob: selectedOutput.blob,
        mimeType: selectedOutput.blob.type || 'image/png',
        caption: `${selectedOutput.label}${drugName ? ` - ${drugName}` : ''}`,
        enhancedFromImageId: activeItem.existingImageId,
        studioPreset: selectedOutput.preset,
        viewMode: viewMode === 'compare4' ? 'box3d' : viewMode,
        setAsPrimary,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الصورة المحسّنة.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = () => {
    if (!selectedOutput) return;
    const ext = selectedOutput.blob.type === 'image/png' ? 'png' : 'jpg';
    const a = document.createElement('a');
    a.href = selectedOutput.url;
    a.download = `pharmacology-studio-${Date.now()}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleShare = async () => {
    if (!selectedOutput) return;
    const ext = selectedOutput.blob.type === 'image/png' ? 'png' : 'jpg';
    const file = new File([selectedOutput.blob], `pharmacology-drug-${Date.now()}.${ext}`, {
      type: selectedOutput.blob.type || 'image/png',
    });
    if (typeof navigator !== 'undefined' && navigator.share && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: drugName ? `صورة الدواء: ${drugName}` : 'صورة الدواء المحسّنة',
        });
        return;
      } catch {
        // fallback to download if user canceled or unsupported
      }
    }
    handleDownload();
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const studioContent = (
    <div
      className="fixed inset-0 z-50 w-full max-w-full h-[100dvh] flex items-center justify-center bg-slate-950/75 p-2 sm:p-4 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="استوديو تحسين صور الأدوية"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-[calc(100vw-1rem)] sm:max-w-5xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden max-h-[calc(100dvh-1rem)] sm:max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="px-3 py-2.5 sm:px-5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 flex items-center justify-center shrink-0">
              <Wand2 className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                استوديو تحسين صور الأدوية{drugName ? ` — ${drugName}` : ''}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                عزل الكرتون وإزالة الخلفية وتحسين الإضاءة وتوليد عرض 3D احترافي مع الحفاظ 100% على نص العبوة والباركود
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 sm:p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            aria-label="إغلاق الاستوديو"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
          {/* Source Upload / Camera Bar + Thumbnail Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setCameraOpen(true)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>التقاط بالكاميرا</span>
              </button>

              <label className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100 text-xs font-semibold cursor-pointer">
                <ImagePlus className="w-3.5 h-3.5" />
                <span>اختيار من الاستوديو / المعرض</span>
                <input
                  type="file"
                  accept="image/*,.jpg,.jpeg,.png,.webp"
                  multiple
                  onChange={handleFilesSelected}
                  className="sr-only"
                />
              </label>
            </div>

            {items.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto py-0.5">
                {items.map((it, idx) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => {
                      setActiveIdx(idx);
                      setCustomQuad(null);
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border whitespace-nowrap ${
                      idx === activeIdx
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    صورة {idx + 1}
                  </button>
                ))}
              </div>
            )}
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {!activeItem ? (
            <div className="py-16 px-4 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 text-center space-y-3">
              <Sparkles className="w-10 h-10 text-indigo-500 mx-auto" />
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                اختر صورة علبة الدواء أو التقطها بالكاميرا للبدء
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                يقوم الاستوديو بتعديل ميلان التصوير، إزالة الخلفية المشتتة دون المساس باللون الأبيض داخل العبوة، رفع حدة النصوص والباركود، وتوليد نموذج عرض ثلاثي الأبعاد 3D مع إبقاء الصورة الأصلية محفوظة.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Preview Area (8 cols) */}
              <div className="lg:col-span-8 space-y-3">
                {/* View Mode Tabs */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { id: 'box3d' as const, label: 'عرض 3D ثلاثي الأبعاد', icon: <Box className="w-3.5 h-3.5" /> },
                    { id: 'enhanced' as const, label: 'استوديو محسّنة', icon: <Sparkles className="w-3.5 h-3.5" /> },
                    { id: 'cutout' as const, label: 'مفرّغة PNG', icon: <Layers className="w-3.5 h-3.5" /> },
                    { id: 'compare4' as const, label: 'مقارنة 4 أوضاع', icon: <SlidersHorizontal className="w-3.5 h-3.5" /> },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setEditingCorners(false);
                        setViewMode(tab.id);
                      }}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                        !editingCorners && viewMode === tab.id
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-indigo-400'
                      }`}
                    >
                      {tab.icon}
                      <span>{tab.label}</span>
                    </button>
                  ))}

                  <div className="flex flex-wrap items-center gap-1.5 mr-auto">
                    <button
                      type="button"
                      onClick={() => void handleAiDetectCarton()}
                      disabled={aiDetecting || processing}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 disabled:opacity-50"
                      title="اكتشاف حدود الكرتون بالذكاء الاصطناعي وإزالة اليد والطاولة"
                    >
                      <Sparkles className={`w-3.5 h-3.5 ${aiDetecting ? 'animate-spin' : ''}`} />
                      <span>{aiDetecting ? 'جاري عزل الكرتون...' : 'عزل الكرتون بالـ AI'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setEditingCorners((v) => !v)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                        editingCorners
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800'
                      }`}
                    >
                      <Crop className="w-3.5 h-3.5" />
                      <span>{editingCorners ? 'إنهاء ضبط الزوايا' : 'ضبط الزوايا يدوياً'}</span>
                    </button>
                  </div>
                </div>
                {usedAiQuad && (
                  <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5" />
                    <span>تم تحديد حواف علبة الدواء بالذكاء الاصطناعي وعزلها عن الخلفية</span>
                  </div>
                )}

                {/* Canvas Display Stage */}
                <div className="relative rounded-2xl border border-slate-200 dark:border-slate-800 bg-[repeating-conic-gradient(#e2e8f0_0%_25%,#ffffff_0%_50%)] dark:bg-[repeating-conic-gradient(#1e293b_0%_25%,#0f172a_0%_50%)] [background-size:20px_20px] min-h-[320px] flex items-center justify-center p-3 overflow-hidden">
                  {processing && (
                    <div className="absolute inset-0 z-20 bg-slate-950/45 backdrop-blur-xs flex flex-col items-center justify-center gap-2 text-white">
                      <RefreshCw className="w-6 h-6 animate-spin" />
                      <span className="text-xs font-semibold">جاري معالجة الصورة وتحسين الحدة والمنظور...</span>
                    </div>
                  )}

                  {editingCorners && result ? (
                    <div
                      ref={cropBoxRef}
                      onPointerMove={(e) => updateCornerFromPointer(e.clientX, e.clientY)}
                      onPointerUp={() => setDraggingCorner(null)}
                      onPointerLeave={() => setDraggingCorner(null)}
                      className="relative max-h-[420px] select-none touch-none"
                    >
                      <img
                        src={result.originalUrl}
                        alt="تحديد زوايا العلبة"
                        className="max-h-[400px] w-auto object-contain rounded-lg block"
                        draggable={false}
                      />
                      <svg
                        viewBox="0 0 100 100"
                        preserveAspectRatio="none"
                        className="absolute inset-0 w-full h-full pointer-events-none"
                      >
                        <polygon
                          points={`${activeQuad.tl.x * 100},${activeQuad.tl.y * 100} ${activeQuad.tr.x * 100},${activeQuad.tr.y * 100} ${activeQuad.br.x * 100},${activeQuad.br.y * 100} ${activeQuad.bl.x * 100},${activeQuad.bl.y * 100}`}
                          fill="rgba(14, 165, 233, 0.14)"
                          stroke="#0284c7"
                          strokeWidth="0.7"
                        />
                      </svg>
                      {(['tl', 'tr', 'br', 'bl'] as CornerKey[]).map((key) => (
                        <button
                          key={key}
                          type="button"
                          onPointerDown={(e) => {
                            e.preventDefault();
                            setDraggingCorner(key);
                          }}
                          style={{
                            left: `${activeQuad[key].x * 100}%`,
                            top: `${activeQuad[key].y * 100}%`,
                          }}
                          className="absolute -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-sky-600 border-2 border-white shadow-md cursor-move"
                          title={`سحب زاوية ${key}`}
                        />
                      ))}
                    </div>
                  ) : viewMode === 'compare4' && result ? (
                    <div className="grid grid-cols-2 gap-3 w-full">
                      {[
                        { title: '1. الأصلية', url: result.originalUrl },
                        { title: '2. مفرّغة PNG', url: result.cutoutUrl },
                        { title: '3. استوديو محسّنة', url: result.enhancedUrl },
                        { title: '4. عرض 3D ثلاثي الأبعاد', url: result.box3dUrl },
                      ].map((panel) => (
                        <div
                          key={panel.title}
                          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 p-2 space-y-1.5"
                        >
                          <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                            {panel.title}
                          </div>
                          <img
                            src={panel.url}
                            alt={panel.title}
                            className="w-full h-36 sm:h-44 object-contain rounded-lg"
                          />
                        </div>
                      ))}
                    </div>
                  ) : selectedOutput ? (
                    <img
                      src={selectedOutput.url}
                      alt={selectedOutput.label}
                      className="max-h-[420px] w-auto object-contain rounded-xl"
                    />
                  ) : null}
                </div>

                {editingCorners && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-2.5">
                    <span className="text-amber-900 dark:text-amber-200">
                      اسحب الدوائر الزرقاء إلى زوايا العلبة الأربع لتعديل الميلان بدقة.
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          userEditedQuadRef.current = false;
                          setUsedAiQuad(false);
                          setIsTightCarton(false);
                          setCustomQuad(null);
                          void runProcessing(null, { isTightCarton: false });
                        }}
                        className="px-2.5 py-1 rounded-lg border border-amber-300 text-amber-800 dark:text-amber-200 font-semibold"
                      >
                        ضبط تلقائي
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          userEditedQuadRef.current = true;
                          setUsedAiQuad(false);
                          setIsTightCarton(true);
                          setEditingCorners(false);
                          void runProcessing(activeQuad, {
                            isTightCarton: true,
                            objectType: 'carton_box',
                          });
                        }}
                        className="px-3 py-1 rounded-lg bg-sky-600 text-white font-semibold"
                      >
                        تطبيق المنظور
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Controls Column (4 cols) */}
              <div className="lg:col-span-4 space-y-4 bg-slate-50/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                    خلفية الاستوديو
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: 'white' as const, label: 'أبيض نقي' },
                      { id: 'light_gray' as const, label: 'رمادي ناعم' },
                      { id: 'transparent' as const, label: 'شفاف PNG' },
                    ].map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setBackdrop(b.id)}
                        className={`py-2 px-2 rounded-lg text-[11px] font-semibold border ${
                          backdrop === b.id
                            ? 'bg-sky-600 text-white border-sky-600'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <label className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                    <span>إزالة الخلفية المشتتة ذكياً</span>
                    <input
                      type="checkbox"
                      checked={removeBackground}
                      onChange={(e) => setRemoveBackground(e.target.checked)}
                      className="rounded border-slate-300 text-sky-600"
                    />
                  </label>
                  {removeBackground && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                        <span>حساسية القص الخارجي</span>
                        <span className="font-mono">{bgTolerance}</span>
                      </div>
                      <input
                        type="range"
                        min={18}
                        max={85}
                        value={bgTolerance}
                        onChange={(e) => setBgTolerance(Number(e.target.value))}
                        className="w-full accent-sky-600"
                      />
                    </div>
                  )}
                </div>

                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                    <span className="font-semibold">وضوح النص والباركود (Sharpness)</span>
                    <span className="font-mono">{Math.round(sharpness * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1.4}
                    step={0.05}
                    value={sharpness}
                    onChange={(e) => setSharpness(Number(e.target.value))}
                    className="w-full accent-sky-600"
                  />

                  <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300 pt-1">
                    <span className="font-semibold">إضاءة الاستوديو والتوازن</span>
                    <span className="font-mono">{lightingBoost > 0 ? `+${lightingBoost}` : lightingBoost}</span>
                  </div>
                  <input
                    type="range"
                    min={-20}
                    max={35}
                    step={1}
                    value={lightingBoost}
                    onChange={(e) => setLightingBoost(Number(e.target.value))}
                    className="w-full accent-sky-600"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => void runProcessing()}
                  disabled={processing}
                  className="w-full flex items-center justify-center gap-2 py-2 rounded-xl border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 text-xs font-semibold disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>إعادة المعالجة بالإعدادات الجديدة</span>
                </button>

                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 pt-2 border-t border-slate-200 dark:border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={setAsPrimary}
                    onChange={(e) => setSetAsPrimary(e.target.checked)}
                    className="rounded border-slate-300 text-sky-600"
                  />
                  <span>تعيين النتيجة كصورة رئيسية للدواء</span>
                </label>

                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  عند الحفظ ستُضاف الصورة المحسّنة كنسخة مستقلة في معرض الدواء وتُحفظ الصورة الأصلية كما هي دون أي تعديل أو حذف.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>

            {selectedOutput && (
              <>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تنزيل</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleShare()}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>مشاركة</span>
                </button>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={!selectedOutput || processing || saving}
            className="flex items-center gap-2 px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold disabled:opacity-50"
          >
            {saving ? (
              <Upload className="w-4 h-4 animate-pulse" />
            ) : (
              <Check className="w-4 h-4" />
            )}
            <span>{saving ? 'جاري الحفظ...' : 'حفظ الصورة المحسّنة'}</span>
          </button>
        </div>
      </div>

      <CameraCaptureModal
        open={cameraOpen}
        defaultAutoIsolate={false}
        onClose={() => setCameraOpen(false)}
        onCapture={handleCameraCapture}
      />
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(studioContent, document.body) : studioContent;
};

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { ImageCategory } from '../types/pharmacology';
import type { AnyLightboxImage } from '../utils/drugLightboxBridge';
import { isSafeInlineImageDataUrl } from '../utils/richHtmlSanitizer';
import { getRichImageOriginal } from '../utils/richImageVault';

export const IMAGE_CATEGORY_LABELS: Record<ImageCategory, string> = {
  carton_front: 'صورة الواجهة الأمامية للعلبة',
  carton_back: 'صورة الواجهة الخلفية للعلبة',
  side_right: 'صورة الجانب الأيمن للعلبة',
  side_left: 'صورة الجانب الأيسر للعلبة',
  blister: 'صورة الشريط (Blister)',
  tablet: 'صورة الأقراص / الكبسولات',
  bottle: 'صورة العبوة / الزجاجة (Bottle)',
  leaflet: 'صورة النشرة الداخلية (Leaflet)',
  barcode_image: 'صورة الباركود (Barcode)',
  enhanced: 'صورة محسّنة (الاستوديو الذكي)',
  other: 'صورة إضافية',
  carton: 'صورة العلبة (Carton)',
};

const MIN_ZOOM = 1;
const MAX_ZOOM = 6;

interface ImageLightboxModalProps {
  images: AnyLightboxImage[];
  initialIndex: number;
  open: boolean;
  onClose: () => void;
}

function clampZoom(value: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(value.toFixed(2))));
}

function touchDistance(t1: React.Touch | Touch, t2: React.Touch | Touch): number {
  const dx = t1.clientX - t2.clientX;
  const dy = t1.clientY - t2.clientY;
  return Math.hypot(dx, dy);
}

export const ImageLightboxModal: React.FC<ImageLightboxModalProps> = ({
  images,
  initialIndex,
  open,
  onClose,
}) => {
  const [index, setIndex] = useState(initialIndex);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [triedDataUrl, setTriedDataUrl] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Refs for gesture tracking without unnecessary re-renders
  const panRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({ active: false, moved: false, startX: 0, startY: 0, originX: 0, originY: 0 });
  const pinchStateRef = useRef<{
    active: boolean;
    startDist: number;
    startZoom: number;
  }>({ active: false, startDist: 0, startZoom: 1 });
  const lastTapRef = useRef<number>(0);
  const suppressBackdropClickRef = useRef<boolean>(false);
  const historyPushedRef = useRef<boolean>(false);
  const closedByPopStateRef = useRef<boolean>(false);

  panRef.current = pan;
  zoomRef.current = zoom;

  const clampPan = useCallback((x: number, y: number, targetZoom: number) => {
    if (targetZoom <= 1.01) return { x: 0, y: 0 };
    const stage = stageRef.current;
    const img = imgRef.current;
    const baseW = img?.clientWidth || stage?.clientWidth || 360;
    const baseH = img?.clientHeight || stage?.clientHeight || 480;
    const stageW = stage?.clientWidth || window.innerWidth;
    const stageH = stage?.clientHeight || window.innerHeight;
    const maxX = Math.max(80, (baseW * targetZoom - stageW) / 2 + 80);
    const maxY = Math.max(80, (baseH * targetZoom - stageH) / 2 + 80);
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  }, []);

  const applyZoom = useCallback(
    (nextZoomRaw: number) => {
      const nextZoom = clampZoom(nextZoomRaw);
      setZoom(nextZoom);
      setPan((prev) => clampPan(prev.x, prev.y, nextZoom));
    },
    [clampPan]
  );

  const resetTransform = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setIsDragging(false);
    dragStateRef.current.active = false;
    pinchStateRef.current.active = false;
  }, []);

  useEffect(() => {
    setIndex(initialIndex);
    resetTransform();
    setTriedDataUrl(false);
  }, [initialIndex, open, resetTransform]);

  const current = images[index];

  // Resolve image source: show preview immediately, and lazily swap to untouched full-resolution original Blob from IndexedDB vault
  useEffect(() => {
    setTriedDataUrl(false);
    if (!open || !current) {
      setUrl(null);
      return;
    }

    let cancelled = false;
    let createdObjectUrl: string | null = null;
    const origId =
      'origImageId' in current && typeof current.origImageId === 'string'
        ? current.origImageId.trim()
        : '';

    // Immediate local display (full blob, or fast thumbnail while vault original loads)
    if (current.blob) {
      createdObjectUrl = URL.createObjectURL(current.blob);
      setUrl(createdObjectUrl);
      return () => {
        if (createdObjectUrl) URL.revokeObjectURL(createdObjectUrl);
      };
    }

    if ('src' in current && typeof current.src === 'string' && current.src.trim()) {
      const rawSrc = current.src.trim();
      if (isSafeInlineImageDataUrl(rawSrc) || rawSrc.startsWith('blob:')) {
        setUrl(rawSrc);
      } else {
        setUrl(null);
      }
    } else {
      setUrl(null);
    }

    if (origId) {
      void getRichImageOriginal(origId).then((record) => {
        if (cancelled || !record?.blob) return;
        const fullUrl = URL.createObjectURL(record.blob);
        if (cancelled) {
          URL.revokeObjectURL(fullUrl);
          return;
        }
        createdObjectUrl = fullUrl;
        setUrl(fullUrl);
      });
    }

    return () => {
      cancelled = true;
      if (createdObjectUrl) URL.revokeObjectURL(createdObjectUrl);
    };
  }, [open, current]);

  // Body scroll lock while lightbox is open
  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  // Mobile Back button (popstate) closes lightbox without navigating away from the current page
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    closedByPopStateRef.current = false;
    const token = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const marker = { ...(window.history.state || {}), __pharmaLightbox: token };
    try {
      window.history.pushState(marker, '');
      historyPushedRef.current = true;
    } catch {
      historyPushedRef.current = false;
    }

    const onPopState = (evt: PopStateEvent) => {
      if (!historyPushedRef.current) return;
      if (evt.state && evt.state.__pharmaLightbox === token) return;
      historyPushedRef.current = false;
      closedByPopStateRef.current = true;
      onCloseRef.current();
    };

    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      if (historyPushedRef.current && !closedByPopStateRef.current) {
        historyPushedRef.current = false;
        try {
          if (window.history.state && window.history.state.__pharmaLightbox === token) {
            window.history.back();
          }
        } catch {
          // ignore history errors inside restricted iframes
        }
      }
    };
  }, [open]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
      if (e.key === '+' || e.key === '=') applyZoom(zoomRef.current + 0.5);
      if (e.key === '-' || e.key === '_') applyZoom(zoomRef.current - 0.5);
      if (e.key === '0') resetTransform();
      if (images.length > 1 && e.key === 'ArrowLeft') {
        resetTransform();
        setIndex((i) => (i + 1) % images.length);
      }
      if (images.length > 1 && e.key === 'ArrowRight') {
        resetTransform();
        setIndex((i) => (i - 1 + images.length) % images.length);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, images.length, applyZoom, resetTransform]);

  if (!open || !current) return null;

  const titleText =
    ('title' in current && current.title) ||
    (current.category ? IMAGE_CATEGORY_LABELS[current.category] : '') ||
    'عرض الصورة';

  const handleImageError = () => {
    if (current.blob && !triedDataUrl && typeof FileReader !== 'undefined') {
      setTriedDataUrl(true);
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string' && isSafeInlineImageDataUrl(reader.result)) {
          setUrl(reader.result);
        }
      };
      reader.readAsDataURL(current.blob);
    }
  };

  // Mouse wheel zoom
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const delta = e.deltaY < 0 ? 0.35 : -0.35;
    applyZoom(zoomRef.current + delta);
  };

  // Desktop mouse drag panning
  const handleMouseDown = (e: React.MouseEvent<HTMLImageElement>) => {
    if (e.button !== 0 || zoomRef.current <= 1.01) return;
    e.preventDefault();
    dragStateRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      originX: panRef.current.x,
      originY: panRef.current.y,
    };
    setIsDragging(true);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag.active) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.hypot(dx, dy) > 4) {
      drag.moved = true;
      suppressBackdropClickRef.current = true;
    }
    setPan(clampPan(drag.originX + dx, drag.originY + dy, zoomRef.current));
  };

  const handleMouseUp = () => {
    if (dragStateRef.current.active) {
      dragStateRef.current.active = false;
      setIsDragging(false);
      if (dragStateRef.current.moved) {
        window.setTimeout(() => {
          suppressBackdropClickRef.current = false;
        }, 40);
      }
    }
  };

  // Mobile touch: 2-finger pinch-to-zoom + 1-finger pan + double-tap zoom
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      pinchStateRef.current = {
        active: true,
        startDist: touchDistance(e.touches[0], e.touches[1]) || 1,
        startZoom: zoomRef.current,
      };
      dragStateRef.current.active = false;
      suppressBackdropClickRef.current = true;
      setIsDragging(false);
      return;
    }

    if (e.touches.length === 1) {
      const target = e.target as HTMLElement | null;
      if (target?.tagName === 'IMG') {
        const now = Date.now();
        if (now - lastTapRef.current < 280) {
          lastTapRef.current = 0;
          if (zoomRef.current > 1.2) {
            resetTransform();
          } else {
            applyZoom(2.5);
          }
          return;
        }
        lastTapRef.current = now;
      }

      if (zoomRef.current > 1.01) {
        const t = e.touches[0];
        dragStateRef.current = {
          active: true,
          moved: false,
          startX: t.clientX,
          startY: t.clientY,
          originX: panRef.current.x,
          originY: panRef.current.y,
        };
        setIsDragging(true);
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStateRef.current.active) {
      const dist = touchDistance(e.touches[0], e.touches[1]);
      const ratio = dist / (pinchStateRef.current.startDist || 1);
      applyZoom(pinchStateRef.current.startZoom * ratio);
      return;
    }

    if (e.touches.length === 1 && dragStateRef.current.active && zoomRef.current > 1.01) {
      const t = e.touches[0];
      const dx = t.clientX - dragStateRef.current.startX;
      const dy = t.clientY - dragStateRef.current.startY;
      if (Math.hypot(dx, dy) > 4) {
        dragStateRef.current.moved = true;
        suppressBackdropClickRef.current = true;
      }
      setPan(clampPan(dragStateRef.current.originX + dx, dragStateRef.current.originY + dy, zoomRef.current));
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2) {
      pinchStateRef.current.active = false;
    }
    if (e.touches.length === 0) {
      dragStateRef.current.active = false;
      setIsDragging(false);
      if (suppressBackdropClickRef.current) {
        window.setTimeout(() => {
          suppressBackdropClickRef.current = false;
        }, 60);
      }
    }
  };

  const handleBackdropClick = () => {
    if (suppressBackdropClickRef.current) return;
    onClose();
  };

  const handleDoubleClickImage = (e: React.MouseEvent<HTMLImageElement>) => {
    e.stopPropagation();
    if (zoomRef.current > 1.2) {
      resetTransform();
    } else {
      applyZoom(2.5);
    }
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[120] h-[100dvh] w-full max-w-full flex flex-col bg-slate-950/94 backdrop-blur-xs text-white overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="عرض الصورة بحجم مكبر"
      onClick={handleBackdropClick}
    >
      {/* Top Toolbar */}
      <div
        className="px-3 sm:px-6 py-2.5 sm:py-3 flex items-center justify-between gap-2 border-b border-white/10 bg-slate-950/80 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0 flex-1">
          <div className="text-xs sm:text-sm font-semibold truncate">{titleText}</div>
          {current.caption && (
            <div className="text-[11px] sm:text-xs text-slate-300 truncate">{current.caption}</div>
          )}
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {images.length > 1 && (
            <span className="text-[11px] sm:text-xs font-mono text-slate-300 tabular-nums px-1">
              {index + 1} / {images.length}
            </span>
          )}
          <button
            type="button"
            disabled={zoom <= MIN_ZOOM}
            onClick={() => applyZoom(zoom - 0.5)}
            className="min-h-[38px] min-w-[38px] p-2 rounded-lg hover:bg-white/10 disabled:opacity-35 flex items-center justify-center transition-colors"
            aria-label="تصغير"
            title="تصغير (-)"
          >
            <ZoomOut className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
          <button
            type="button"
            onClick={resetTransform}
            className="min-h-[38px] px-2 rounded-lg hover:bg-white/10 text-[11px] sm:text-xs font-mono tabular-nums flex items-center gap-1 transition-colors"
            aria-label="إعادة الضبط للحجم الأصلي"
            title="إعادة الضبط (0)"
          >
            {zoom > 1.01 && <RotateCcw className="w-3.5 h-3.5 opacity-80" />}
            <span>{Math.round(zoom * 100)}%</span>
          </button>
          <button
            type="button"
            disabled={zoom >= MAX_ZOOM}
            onClick={() => applyZoom(zoom + 0.5)}
            className="min-h-[38px] min-w-[38px] p-2 rounded-lg hover:bg-white/10 disabled:opacity-35 flex items-center justify-center transition-colors"
            aria-label="تكبير"
            title="تكبير (+)"
          >
            <ZoomIn className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] min-w-[38px] p-2 rounded-lg bg-white/12 hover:bg-white/22 flex items-center justify-center transition-colors mr-0.5"
            aria-label="إغلاق"
            title="إغلاق (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Interactive Zoom & Pan Stage */}
      <div
        ref={stageRef}
        onWheel={handleWheel}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        className="flex-1 min-h-0 relative flex items-center justify-center overflow-hidden p-3 sm:p-6 touch-none select-none"
      >
        {images.length > 1 && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                resetTransform();
                setIndex((i) => (i - 1 + images.length) % images.length);
              }}
              className="absolute right-2 sm:right-4 z-10 min-h-[42px] min-w-[42px] p-2.5 rounded-full bg-black/55 hover:bg-black/80 border border-white/15 flex items-center justify-center"
              aria-label="السابق"
            >
              <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                resetTransform();
                setIndex((i) => (i + 1) % images.length);
              }}
              className="absolute left-2 sm:left-4 z-10 min-h-[42px] min-w-[42px] p-2.5 rounded-full bg-black/55 hover:bg-black/80 border border-white/15 flex items-center justify-center"
              aria-label="التالي"
            >
              <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6" />
            </button>
          </>
        )}

        {url && (
          <img
            ref={imgRef}
            src={url}
            alt={current.caption || titleText}
            draggable={false}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={handleDoubleClickImage}
            onMouseDown={handleMouseDown}
            onError={handleImageError}
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              cursor: zoom > 1.01 ? (isDragging ? 'grabbing' : 'grab') : 'zoom-in',
            }}
            className={`max-h-full max-w-full object-contain rounded-lg select-none shadow-2xl ${
              isDragging || pinchStateRef.current.active ? '' : 'transition-transform duration-150 ease-out'
            }`}
          />
        )}
      </div>

      {/* Subtle Bottom Helper Caption */}
      <div
        className="px-4 py-2 text-center text-[11px] text-slate-400 border-t border-white/5 bg-slate-950/70 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        اضغط مرتين أو استخدم إصبعين للتكبير · اسحب لتحريك الصورة · اضغط خارج الصورة أو زر الرجوع للإغلاق
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};

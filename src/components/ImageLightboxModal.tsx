import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { DrugImage, ImageCategory } from '../types/pharmacology';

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

interface ImageLightboxModalProps {
  images: DrugImage[];
  initialIndex: number;
  open: boolean;
  onClose: () => void;
}

export const ImageLightboxModal: React.FC<ImageLightboxModalProps> = ({
  images,
  initialIndex,
  open,
  onClose,
}) => {
  const [index, setIndex] = useState(initialIndex);
  const [zoom, setZoom] = useState(1);
  const [url, setUrl] = useState<string | null>(null);
  const [triedDataUrl, setTriedDataUrl] = useState(false);

  useEffect(() => {
    setIndex(initialIndex);
    setZoom(1);
    setTriedDataUrl(false);
  }, [initialIndex, open]);

  const current = images[index];

  useEffect(() => {
    setTriedDataUrl(false);
    if (!open || !current?.blob) {
      setUrl(null);
      return;
    }
    const objUrl = URL.createObjectURL(current.blob);
    setUrl(objUrl);
    return () => URL.revokeObjectURL(objUrl);
  }, [open, current]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (images.length > 1 && e.key === 'ArrowLeft') setIndex((i) => (i + 1) % images.length);
      if (images.length > 1 && e.key === 'ArrowRight') {
        setIndex((i) => (i - 1 + images.length) % images.length);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, images.length, onClose]);

  if (!open || !current) return null;

  const handleImageError = () => {
    if (current.blob && !triedDataUrl && typeof FileReader !== 'undefined') {
      setTriedDataUrl(true);
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string' && reader.result.startsWith('data:image/')) {
          setUrl(reader.result);
        }
      };
      reader.readAsDataURL(current.blob);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-slate-950/92 backdrop-blur-xs text-white"
      role="dialog"
      aria-modal="true"
      aria-label="عرض صورة الدواء بحجم مكبر"
      onClick={onClose}
    >
      <div
        className="px-3 sm:px-6 py-3 flex items-center justify-between gap-2 border-b border-white/10 bg-slate-950/70"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <div className="text-xs sm:text-sm font-semibold truncate">
            {IMAGE_CATEGORY_LABELS[current.category] || 'صورة الدواء'}
          </div>
          {current.caption && (
            <div className="text-[11px] sm:text-xs text-slate-300 truncate">{current.caption}</div>
          )}
        </div>

        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {images.length > 1 && (
            <span className="text-xs font-mono text-slate-300 tabular-nums px-1.5 sm:px-2">
              {index + 1} / {images.length}
            </span>
          )}
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
            className="min-h-[40px] min-w-[40px] p-2 rounded-lg hover:bg-white/10 flex items-center justify-center transition-colors"
            aria-label="تصغير"
          >
            <ZoomOut className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
            className="min-h-[40px] min-w-[40px] p-2 rounded-lg hover:bg-white/10 flex items-center justify-center transition-colors"
            aria-label="تكبير"
          >
            <ZoomIn className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] p-2 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
            aria-label="إغلاق"
            title="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="flex-1 relative flex items-center justify-center overflow-auto p-4 sm:p-6">
        {images.length > 1 && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setZoom(1);
                setIndex((i) => (i - 1 + images.length) % images.length);
              }}
              className="absolute right-3 sm:right-4 z-10 min-h-[44px] min-w-[44px] p-2.5 sm:p-3 rounded-full bg-black/55 hover:bg-black/80 border border-white/15 flex items-center justify-center"
              aria-label="السابق"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setZoom(1);
                setIndex((i) => (i + 1) % images.length);
              }}
              className="absolute left-3 sm:left-4 z-10 min-h-[44px] min-w-[44px] p-2.5 sm:p-3 rounded-full bg-black/55 hover:bg-black/80 border border-white/15 flex items-center justify-center"
              aria-label="التالي"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
          </>
        )}

        {url && (
          <img
            src={url}
            alt={current.caption || IMAGE_CATEGORY_LABELS[current.category] || 'صورة عبوة الدواء'}
            onClick={(e) => e.stopPropagation()}
            onError={handleImageError}
            style={{ transform: `scale(${zoom})` }}
            className="max-h-full max-w-full object-contain rounded-lg transition-transform duration-150 select-none shadow-2xl"
          />
        )}
      </div>
    </div>
  );
};

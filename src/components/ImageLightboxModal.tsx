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

  useEffect(() => {
    setIndex(initialIndex);
    setZoom(1);
  }, [initialIndex, open]);

  const current = images[index];

  useEffect(() => {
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
      if (e.key === 'ArrowLeft') setIndex((i) => (i + 1) % images.length);
      if (e.key === 'ArrowRight') setIndex((i) => (i - 1 + images.length) % images.length);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, images.length, onClose]);

  if (!open || !current) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-slate-950/92 text-white"
      role="dialog"
      aria-modal="true"
    >
      <div className="px-6 py-4 flex items-center justify-between border-b border-white/10">
        <div className="min-w-0">
          <div className="text-sm font-semibold truncate">
            {IMAGE_CATEGORY_LABELS[current.category] || 'صورة الدواء'}
          </div>
          {current.caption && (
            <div className="text-xs text-slate-300 truncate">{current.caption}</div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-mono text-slate-300 tabular-nums px-2">
            {index + 1} / {images.length}
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
            className="p-2 rounded-lg hover:bg-white/10"
            aria-label="تصغير"
          >
            <ZoomOut className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
            className="p-2 rounded-lg hover:bg-white/10"
            aria-label="تكبير"
          >
            <ZoomIn className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-white/10"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="flex-1 relative flex items-center justify-center overflow-auto p-6">
        {images.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setIndex((i) => (i - 1 + images.length) % images.length);
              }}
              className="absolute right-4 z-10 p-3 rounded-full bg-black/50 hover:bg-black/75 border border-white/15"
              aria-label="السابق"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setIndex((i) => (i + 1) % images.length);
              }}
              className="absolute left-4 z-10 p-3 rounded-full bg-black/50 hover:bg-black/75 border border-white/15"
              aria-label="التالي"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
          </>
        )}

        {url && (
          <img
            src={url}
            alt={current.caption || IMAGE_CATEGORY_LABELS[current.category]}
            style={{ transform: `scale(${zoom})` }}
            className="max-h-full max-w-full object-contain rounded-lg transition-transform duration-150 select-none"
          />
        )}
      </div>
    </div>
  );
};

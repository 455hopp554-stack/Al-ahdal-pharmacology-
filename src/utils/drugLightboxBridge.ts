import type { DrugImage } from '../types/pharmacology';

export interface DrugLightboxRequest {
  images: DrugImage[];
  initialIndex: number;
}

type Listener = (req: DrugLightboxRequest) => void;

const listeners = new Set<Listener>();

export function openDrugImageLightbox(images: DrugImage[], initialIndex = 0): void {
  const valid = images.filter((img) => Boolean(img?.blob));
  if (valid.length === 0) return;
  const safeIndex = Math.max(0, Math.min(initialIndex, valid.length - 1));
  listeners.forEach((fn) => fn({ images: valid, initialIndex: safeIndex }));
}

export function subscribeDrugImageLightbox(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

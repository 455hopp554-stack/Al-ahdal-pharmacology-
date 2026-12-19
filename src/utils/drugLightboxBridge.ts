import type { DrugImage } from '../types/pharmacology';
import { isSafeInlineImageDataUrl } from './richHtmlSanitizer';

import { isValidRichImageOrigId } from './richImageVault';

export interface LightboxImageItem {
  id: string;
  src?: string;
  blob?: Blob;
  origImageId?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  caption?: string;
  title?: string;
  category?: DrugImage['category'];
}

export type AnyLightboxImage = DrugImage | LightboxImageItem;

export interface DrugLightboxRequest {
  images: AnyLightboxImage[];
  initialIndex: number;
}

type Listener = (req: DrugLightboxRequest) => void;

const listeners = new Set<Listener>();

function isValidInlineSrc(src?: string): boolean {
  if (!src || typeof src !== 'string') return false;
  const trimmed = src.trim();
  if (isSafeInlineImageDataUrl(trimmed)) return true;
  // Allow already-created local blob URLs strictly from same-origin previews if ever passed
  if (trimmed.startsWith('blob:')) return true;
  return false;
}

export function openDrugImageLightbox(images: DrugImage[], initialIndex = 0): void {
  const valid = images.filter((img) => Boolean(img?.blob));
  if (valid.length === 0) return;
  const safeIndex = Math.max(0, Math.min(initialIndex, valid.length - 1));
  listeners.forEach((fn) => fn({ images: valid, initialIndex: safeIndex }));
}

export function openInlineImagesLightbox(
  images: LightboxImageItem[],
  initialIndex = 0
): void {
  const valid = images.filter(
    (img) =>
      Boolean(img?.blob) ||
      isValidInlineSrc(img?.src) ||
      isValidRichImageOrigId(img?.origImageId)
  );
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

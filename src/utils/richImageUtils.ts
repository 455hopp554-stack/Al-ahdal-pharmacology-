import {
  createRichImageOrigId,
  saveRichImageOriginal,
  type SupportedRichImageMime,
} from './richImageVault';

export interface ProcessedInlineImage {
  /** Fast inline preview data URL (thumbnail if original is stored in vault, otherwise untouched original) */
  dataUrl: string;
  /** Pointer to the untouched full-resolution original Blob stored locally in IndexedDB */
  origId?: string;
  /** Original natural width in pixels (never reduced) */
  width: number;
  /** Original natural height in pixels (never reduced) */
  height: number;
  /** Original MIME format preserved faithfully (JPG/PNG/WEBP) */
  mimeType: SupportedRichImageMime;
  /** Original binary size in bytes */
  sizeBytes: number;
  /** Preview thumbnail dimensions used inside the page/editor */
  thumbnailWidth: number;
  thumbnailHeight: number;
  thumbnailBytes: number;
  storedOriginalInVault: boolean;
}

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const ALLOWED_IMAGE_EXTENSIONS = /\.(?:jpe?g|png|webp)$/i;
const MAX_RAW_FILE_BYTES = 35 * 1024 * 1024; // 35 MB safety guard for very large phone images
const INLINE_DIRECT_MAX_DIMENSION = 1280; // Keep exact untouched file inline if already compact & crisp
const INLINE_DIRECT_MAX_BYTES = 220 * 1024;
const THUMBNAIL_MAX_DIMENSION = 1280; // Crisp display preview while full original lives in vault
const PNG_THUMBNAIL_MAX_BYTES = 380 * 1024; // Preserve lossless PNG for charts/text previews up to 380 KB

export class InlineImageValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InlineImageValidationError';
  }
}

export function isSupportedInlineImageFile(file: File | Blob): boolean {
  const mime = (file.type || '').toLowerCase();
  if (mime) {
    return ALLOWED_IMAGE_MIME_TYPES.has(mime);
  }
  if (file instanceof File && file.name) {
    return ALLOWED_IMAGE_EXTENSIONS.test(file.name);
  }
  return false;
}

function approxDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  const base64Len = dataUrl.length - commaIdx - 1;
  return Math.floor((base64Len * 3) / 4);
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new InlineImageValidationError('تعذر قراءة ملف الصورة.'));
    reader.readAsDataURL(blob);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new InlineImageValidationError('تعذر فك ترميز الصورة. تأكد من صلاحية الملف.'));
    img.src = src;
  });
}

let cachedSupportsWebp: boolean | null = null;
function supportsCanvasWebp(): boolean {
  if (cachedSupportsWebp !== null) return cachedSupportsWebp;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 2;
    const out = canvas.toDataURL('image/webp', 0.85);
    cachedSupportsWebp = out.startsWith('data:image/webp');
  } catch {
    cachedSupportsWebp = false;
  }
  return cachedSupportsWebp;
}

function hasTransparencyInCanvas(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  try {
    const sampleW = Math.min(w, 64);
    const sampleH = Math.min(h, 64);
    const temp = document.createElement('canvas');
    temp.width = sampleW;
    temp.height = sampleH;
    const tCtx = temp.getContext('2d');
    if (!tCtx) return false;
    tCtx.drawImage(ctx.canvas, 0, 0, sampleW, sampleH);
    const data = tCtx.getImageData(0, 0, sampleW, sampleH).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 245) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function drawScaledToCanvas(
  img: HTMLImageElement,
  maxDim: number
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; width: number; height: number } {
  const natW = img.naturalWidth || img.width || 1;
  const natH = img.naturalHeight || img.height || 1;
  const scale = Math.min(1, maxDim / Math.max(natW, natH));
  const width = Math.max(1, Math.round(natW * scale));
  const height = Math.max(1, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new InlineImageValidationError('تعذر تجهيز الصورة في المتصفح الحالي.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);
  return { canvas, ctx, width, height };
}

function buildDisplayThumbnail(
  img: HTMLImageElement,
  originalMime: SupportedRichImageMime
): { dataUrl: string; width: number; height: number; sizeBytes: number } {
  const { canvas, ctx, width, height } = drawScaledToCanvas(img, THUMBNAIL_MAX_DIMENSION);
  const webpOk = supportsCanvasWebp();

  // For PNGs (medical diagrams, screenshots, crisp text), try lossless PNG preview first
  if (originalMime === 'image/png') {
    const pngUrl = canvas.toDataURL('image/png');
    const pngBytes = approxDataUrlBytes(pngUrl);
    if (pngBytes <= PNG_THUMBNAIL_MAX_BYTES) {
      return { dataUrl: pngUrl, width, height, sizeBytes: pngBytes };
    }
    const preserveAlpha = hasTransparencyInCanvas(ctx, width, height);
    if (preserveAlpha) {
      const alphaMime = webpOk ? 'image/webp' : 'image/png';
      const alphaUrl = canvas.toDataURL(alphaMime, alphaMime === 'image/png' ? undefined : 0.9);
      return { dataUrl: alphaUrl, width, height, sizeBytes: approxDataUrlBytes(alphaUrl) };
    }
    // Crisp high-quality WebP/JPEG preview only (original lossless PNG remains untouched in vault)
    const fallbackMime = webpOk ? 'image/webp' : 'image/jpeg';
    const fallbackUrl = canvas.toDataURL(fallbackMime, 0.9);
    return { dataUrl: fallbackUrl, width, height, sizeBytes: approxDataUrlBytes(fallbackUrl) };
  }

  // For JPEG / WEBP photos, keep same format whenever supported and high quality for preview
  const previewMime: SupportedRichImageMime =
    originalMime === 'image/webp' && webpOk
      ? 'image/webp'
      : originalMime === 'image/jpeg'
      ? 'image/jpeg'
      : webpOk
      ? 'image/webp'
      : 'image/jpeg';
  const previewQuality = previewMime === 'image/webp' ? 0.88 : 0.88;
  const outUrl = canvas.toDataURL(previewMime, previewQuality);
  return {
    dataUrl: outUrl,
    width,
    height,
    sizeBytes: approxDataUrlBytes(outUrl),
  };
}

/**
 * Validates and preserves the ORIGINAL full-resolution image (exact pixels, bytes, and format)
 * inside the local IndexedDB vault, while returning a separate lightweight high-clarity thumbnail
 * for fast inline rendering inside pages and lists.
 *
 * - Never downscales or re-compresses the stored original.
 * - Never converts PNG to lossy JPG for the stored original.
 * - If the input is already compact (<= 1280px & <= 220 KB), embeds it untouched directly.
 * - If IndexedDB vault is unavailable, falls back to embedding the untouched original data URL.
 */
export async function processInlineEditorImage(file: File | Blob): Promise<ProcessedInlineImage> {
  if (!isSupportedInlineImageFile(file)) {
    throw new InlineImageValidationError(
      'صيغة الصورة غير مدعومة. الصيغ المدعومة هي JPG وPNG وWEBP فقط.'
    );
  }

  if (file.size === 0) {
    throw new InlineImageValidationError('ملف الصورة فارغ.');
  }

  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new InlineImageValidationError('حجم الصورة كبير جداً (الحد الأقصى 35 ميجابايت).');
  }

  const rawMimeRaw = (file.type || '').toLowerCase();
  const originalMime: SupportedRichImageMime =
    rawMimeRaw === 'image/png'
      ? 'image/png'
      : rawMimeRaw === 'image/webp'
      ? 'image/webp'
      : file instanceof File && /\.png$/i.test(file.name)
      ? 'image/png'
      : file instanceof File && /\.webp$/i.test(file.name)
      ? 'image/webp'
      : 'image/jpeg';

  // Read original untouched bytes locally
  const rawDataUrl = await readBlobAsDataUrl(file);
  if (!/^data:image\/(?:jpeg|jpg|png|webp);base64,/i.test(rawDataUrl)) {
    throw new InlineImageValidationError(
      'تعذر التحقق من صيغة الصورة. يرجى اختيار ملف JPG أو PNG أو WEBP صالح.'
    );
  }

  const normalizedOriginalDataUrl = rawDataUrl.replace(/^data:image\/jpg;/i, 'data:image/jpeg;');
  const img = await loadImageElement(normalizedOriginalDataUrl);
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (!natW || !natH) {
    throw new InlineImageValidationError('أبعاد الصورة غير صالحة.');
  }

  const originalBytes = file.size || approxDataUrlBytes(normalizedOriginalDataUrl);

  // Fast path: already compact & crisp — store exact untouched original inline (zero re-encoding)
  if (Math.max(natW, natH) <= INLINE_DIRECT_MAX_DIMENSION && originalBytes <= INLINE_DIRECT_MAX_BYTES) {
    return {
      dataUrl: normalizedOriginalDataUrl,
      width: natW,
      height: natH,
      mimeType: originalMime,
      sizeBytes: originalBytes,
      thumbnailWidth: natW,
      thumbnailHeight: natH,
      thumbnailBytes: approxDataUrlBytes(normalizedOriginalDataUrl),
      storedOriginalInVault: false,
    };
  }

  // Separate untouched original Blob from fast in-page display thumbnail
  const originalBlob =
    file.type === originalMime ? file : new Blob([file], { type: originalMime });
  const origId = createRichImageOrigId();
  const savedToVault = await saveRichImageOriginal({
    id: origId,
    blob: originalBlob,
    mimeType: originalMime,
    width: natW,
    height: natH,
    sizeBytes: originalBytes,
    fileName: file instanceof File ? file.name : undefined,
    createdAt: Date.now(),
  });

  // Fallback: if IndexedDB is unavailable, keep the untouched original data URL inline (zero quality loss!)
  if (!savedToVault) {
    return {
      dataUrl: normalizedOriginalDataUrl,
      width: natW,
      height: natH,
      mimeType: originalMime,
      sizeBytes: originalBytes,
      thumbnailWidth: natW,
      thumbnailHeight: natH,
      thumbnailBytes: approxDataUrlBytes(normalizedOriginalDataUrl),
      storedOriginalInVault: false,
    };
  }

  // Generate separate display thumbnail ONLY for fast inline rendering inside pages/lists
  const thumb = buildDisplayThumbnail(img, originalMime);
  return {
    dataUrl: thumb.dataUrl,
    origId,
    width: natW,
    height: natH,
    mimeType: originalMime,
    sizeBytes: originalBytes,
    thumbnailWidth: thumb.width,
    thumbnailHeight: thumb.height,
    thumbnailBytes: thumb.sizeBytes,
    storedOriginalInVault: true,
  };
}

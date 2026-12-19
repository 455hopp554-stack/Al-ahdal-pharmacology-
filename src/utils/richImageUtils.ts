export interface ProcessedInlineImage {
  dataUrl: string;
  width: number;
  height: number;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
}

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const ALLOWED_IMAGE_EXTENSIONS = /\.(?:jpe?g|png|webp)$/i;
const MAX_RAW_FILE_BYTES = 20 * 1024 * 1024; // 20 MB raw input guard
const MAX_INLINE_DATA_URL_BYTES = 450 * 1024; // ~450 KB encoded target for fast IndexedDB & sync
const DEFAULT_MAX_DIMENSION = 1024;
const COMPACT_MAX_DIMENSION = 780;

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
    const out = canvas.toDataURL('image/webp', 0.8);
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

/**
 * Validates, resizes (preserving exact aspect ratio), and encodes an image locally
 * into a permanent raster data URL (JPG/PNG/WEBP) with zero external uploads or expiring blob URLs.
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
    throw new InlineImageValidationError('حجم الصورة كبير جداً (الحد الأقصى 20 ميجابايت).');
  }

  const rawMimeRaw = (file.type || '').toLowerCase();
  const normalizedInputMime: 'image/jpeg' | 'image/png' | 'image/webp' =
    rawMimeRaw === 'image/png'
      ? 'image/png'
      : rawMimeRaw === 'image/webp'
      ? 'image/webp'
      : file instanceof File && /\.png$/i.test(file.name)
      ? 'image/png'
      : file instanceof File && /\.webp$/i.test(file.name)
      ? 'image/webp'
      : 'image/jpeg';

  // Read locally via FileReader (no blob: URL created or stored)
  const rawDataUrl = await readBlobAsDataUrl(file);
  if (!/^data:image\/(?:jpeg|jpg|png|webp);base64,/i.test(rawDataUrl)) {
    throw new InlineImageValidationError(
      'تعذر التحقق من صيغة الصورة. يرجى اختيار ملف JPG أو PNG أو WEBP صالح.'
    );
  }

  const img = await loadImageElement(rawDataUrl);
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (!natW || !natH) {
    throw new InlineImageValidationError('أبعاد الصورة غير صالحة.');
  }

  // Fast path: keep original untouched if already small and within max dimension
  const normalizedRawUrl = rawDataUrl.replace(/^data:image\/jpg;/i, 'data:image/jpeg;');
  if (Math.max(natW, natH) <= DEFAULT_MAX_DIMENSION && file.size <= 160 * 1024) {
    return {
      dataUrl: normalizedRawUrl,
      width: natW,
      height: natH,
      mimeType: normalizedInputMime,
      sizeBytes: approxDataUrlBytes(normalizedRawUrl),
    };
  }

  // Step 1: Resize preserving aspect ratio
  const webpOk = supportsCanvasWebp();
  const { canvas, ctx, width, height } = drawScaledToCanvas(img, DEFAULT_MAX_DIMENSION);
  const preserveAlpha = normalizedInputMime === 'image/png' && hasTransparencyInCanvas(ctx, width, height);

  let chosenMime: 'image/jpeg' | 'image/png' | 'image/webp' = preserveAlpha
    ? webpOk
      ? 'image/webp'
      : 'image/png'
    : webpOk
    ? 'image/webp'
    : 'image/jpeg';

  let outUrl = canvas.toDataURL(chosenMime, chosenMime === 'image/png' ? undefined : 0.84);
  let outBytes = approxDataUrlBytes(outUrl);

  // Step 2: If still larger than target, gently tighten quality / dimensions while keeping aspect ratio
  if (outBytes > MAX_INLINE_DATA_URL_BYTES && chosenMime !== 'image/png') {
    outUrl = canvas.toDataURL(chosenMime, 0.72);
    outBytes = approxDataUrlBytes(outUrl);
  }

  if (outBytes > MAX_INLINE_DATA_URL_BYTES) {
    const compact = drawScaledToCanvas(img, COMPACT_MAX_DIMENSION);
    if (preserveAlpha && webpOk) {
      chosenMime = 'image/webp';
      outUrl = compact.canvas.toDataURL('image/webp', 0.72);
    } else {
      chosenMime = webpOk ? 'image/webp' : 'image/jpeg';
      outUrl = compact.canvas.toDataURL(chosenMime, 0.74);
    }
    outBytes = approxDataUrlBytes(outUrl);

    if (outBytes > MAX_INLINE_DATA_URL_BYTES && preserveAlpha && !webpOk) {
      // Composite transparent PNG onto white background if browser cannot encode WebP
      const bgCanvas = document.createElement('canvas');
      bgCanvas.width = compact.width;
      bgCanvas.height = compact.height;
      const bgCtx = bgCanvas.getContext('2d');
      if (bgCtx) {
        bgCtx.fillStyle = '#ffffff';
        bgCtx.fillRect(0, 0, compact.width, compact.height);
        bgCtx.drawImage(compact.canvas, 0, 0);
        chosenMime = 'image/jpeg';
        outUrl = bgCanvas.toDataURL('image/jpeg', 0.76);
        outBytes = approxDataUrlBytes(outUrl);
      }
    }

    return {
      dataUrl: outUrl,
      width: compact.width,
      height: compact.height,
      mimeType: chosenMime,
      sizeBytes: outBytes,
    };
  }

  return {
    dataUrl: outUrl,
    width,
    height,
    mimeType: chosenMime,
    sizeBytes: outBytes,
  };
}

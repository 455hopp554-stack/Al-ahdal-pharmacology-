import type {
  BarcodeFormat,
  DecodeHintType,
  DataMatrixReader,
  MultiFormatOneDReader,
  QRCodeReader,
  RGBLuminanceSource,
  Result,
} from '@zxing/library';
import { parseGS1Barcode, type ParsedGS1Data } from './gs1Parser';

type ZxingModule = typeof import('@zxing/library');
let zxingModulePromise: Promise<ZxingModule> | null = null;

function loadZxing(): Promise<ZxingModule> {
  if (!zxingModulePromise) {
    zxingModulePromise = import('@zxing/library');
  }
  return zxingModulePromise;
}

export interface NormalizedDetectedBox {
  /** Normalized 0..1 coordinates relative to the full video frame */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DecodedBarcodeResult {
  rawText: string;
  format: string;
  engine: 'BarcodeDetector' | 'ZXing';
  pass: string;
  gs1: ParsedGS1Data;
  detectedBox?: NormalizedDetectedBox;
}

function getSupportedZxingFormats(zxing: ZxingModule): BarcodeFormat[] {
  const { BarcodeFormat: BF } = zxing;
  return [
    BF.EAN_13,
    BF.EAN_8,
    BF.UPC_A,
    BF.UPC_E,
    BF.CODE_128,
    BF.ITF,
    BF.DATA_MATRIX,
    BF.QR_CODE,
  ];
}

const NATIVE_DETECTOR_FORMATS = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'itf',
  'data_matrix',
  'qr_code',
] as const;

interface NativeDetectedBarcode {
  rawValue?: string;
  format?: string;
  boundingBox?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

interface NativeBarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): {
    detect(source: ImageBitmapSource): Promise<NativeDetectedBarcode[]>;
  };
  getSupportedFormats?: () => Promise<string[]>;
}

function formatZxingName(zxing: ZxingModule, format: BarcodeFormat, isGS1: boolean): string {
  const { BarcodeFormat: BF } = zxing;
  switch (format) {
    case BF.EAN_13:
      return 'EAN-13';
    case BF.EAN_8:
      return 'EAN-8';
    case BF.UPC_A:
      return 'UPC-A';
    case BF.UPC_E:
      return 'UPC-E';
    case BF.CODE_128:
      return isGS1 ? 'GS1-128 (CODE-128)' : 'CODE-128';
    case BF.ITF:
      return 'ITF';
    case BF.DATA_MATRIX:
      return isGS1 ? 'GS1 DataMatrix' : 'DataMatrix';
    case BF.QR_CODE:
      return 'QR Code';
    default:
      return String(format);
  }
}

function formatNativeName(format: string | undefined, isGS1: boolean): string {
  switch ((format || '').toLowerCase()) {
    case 'ean_13':
      return 'EAN-13';
    case 'ean_8':
      return 'EAN-8';
    case 'upc_a':
      return 'UPC-A';
    case 'upc_e':
      return 'UPC-E';
    case 'code_128':
      return isGS1 ? 'GS1-128 (CODE-128)' : 'CODE-128';
    case 'itf':
      return 'ITF';
    case 'data_matrix':
      return isGS1 ? 'GS1 DataMatrix' : 'DataMatrix';
    case 'qr_code':
      return 'QR Code';
    default:
      return format ? format.toUpperCase() : 'UNKNOWN';
  }
}

function createHints(zxing: ZxingModule, formats: BarcodeFormat[]): Map<DecodeHintType, unknown> {
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(zxing.DecodeHintType.POSSIBLE_FORMATS, formats);
  hints.set(zxing.DecodeHintType.TRY_HARDER, true);
  return hints;
}

function createReaders(zxing: ZxingModule): {
  dataMatrixReader: DataMatrixReader;
  qrCodeReader: QRCodeReader;
  oneDReader: MultiFormatOneDReader;
  hints: Map<DecodeHintType, unknown>;
} {
  const hints = createHints(zxing, getSupportedZxingFormats(zxing));
  const dataMatrixReader = new zxing.DataMatrixReader();
  const qrCodeReader = new zxing.QRCodeReader();
  const oneDReader = new zxing.MultiFormatOneDReader(hints);
  return { dataMatrixReader, qrCodeReader, oneDReader, hints };
}

// Convert RGBA pixel data to ITU-R BT.601 grayscale luminance Uint8ClampedArray
export function rgbaToGrayscale(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Uint8ClampedArray {
  const len = width * height;
  const gray = new Uint8ClampedArray(len);
  for (let i = 0, p = 0; i < len; i++, p += 4) {
    gray[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
  }
  return gray;
}

// Stretch contrast subtly to help low-contrast carton printing and glossy reflections
export function enhanceContrastGrayscale(gray: Uint8ClampedArray): Uint8ClampedArray {
  let min = 255;
  let max = 0;
  // Sample stride 4 for speed
  for (let i = 0; i < gray.length; i += 4) {
    const v = gray[i];
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const range = max - min;
  if (range < 24 || range > 210) {
    return gray;
  }
  const scale = 255 / range;
  const out = new Uint8ClampedArray(gray.length);
  for (let i = 0; i < gray.length; i++) {
    out[i] = Math.max(0, Math.min(255, ((gray[i] - min) * scale) | 0));
  }
  return out;
}

export function rotateGrayscale90(gray: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray {
  const rotated = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    const targetCol = height - 1 - y;
    for (let x = 0; x < width; x++) {
      rotated[x * height + targetCol] = gray[rowOffset + x];
    }
  }
  return rotated;
}

export function rotateGrayscale180(gray: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray {
  const len = width * height;
  const rotated = new Uint8ClampedArray(len);
  for (let i = 0; i < len; i++) {
    rotated[len - 1 - i] = gray[i];
  }
  return rotated;
}

function tryDecodeWithReader(
  zxing: ZxingModule,
  source: RGBLuminanceSource,
  dataMatrixReader: DataMatrixReader,
  qrCodeReader: QRCodeReader,
  oneDReader: MultiFormatOneDReader,
  hints: Map<DecodeHintType, unknown>,
  useGlobalBinarizer: boolean,
  tryInverted: boolean
): Result | null {
  const candidates = tryInverted ? [source, source.invert()] : [source];
  for (const lum of candidates) {
    const binarizer = useGlobalBinarizer
      ? new zxing.GlobalHistogramBinarizer(lum)
      : new zxing.HybridBinarizer(lum);
    const bitmap = new zxing.BinaryBitmap(binarizer);

    // 1. Try 1D pharmaceutical barcodes (EAN-13, EAN-8, UPC-A, UPC-E, CODE-128, ITF)
    try {
      oneDReader.reset();
      return oneDReader.decode(bitmap, hints);
    } catch {
      // continue
    }

    // 2. Try GS1 DataMatrix (most common 2D serialized pharma box code)
    try {
      dataMatrixReader.reset();
      return dataMatrixReader.decode(bitmap, hints);
    } catch {
      // continue
    }

    // 3. Try QR Code
    try {
      qrCodeReader.reset();
      return qrCodeReader.decode(bitmap, hints);
    } catch {
      // continue
    }
  }
  return null;
}

export interface DecodeGrayOptions {
  tryRotated90?: boolean;
  tryRotated180?: boolean;
  tryContrastBoost?: boolean;
  tryInverted?: boolean;
  passPrefix?: string;
}

function extractZxingDetectedBox(
  res: Result,
  imgW: number,
  imgH: number,
  pass: string
): NormalizedDetectedBox | undefined {
  try {
    const pts = res.getResultPoints?.();
    if (!pts || pts.length === 0 || imgW <= 0 || imgH <= 0) return undefined;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pt of pts) {
      if (!pt) continue;
      let px = pt.getX();
      let py = pt.getY();
      if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
      if (pass.endsWith(':rot90')) {
        // Undo rotateGrayscale90: rotated[x * height + (height - 1 - y)] = gray[y * width + x]
        const origX = px;
        const origY = imgH - 1 - py;
        px = origX;
        py = origY;
      } else if (pass.endsWith(':rot180')) {
        px = imgW - 1 - px;
        py = imgH - 1 - py;
      }
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    if (!Number.isFinite(minX) || !Number.isFinite(minY)) return undefined;

    // 1D barcodes often report 2 collinear points along the scanline; ensure minimum box height
    const rawW = Math.max(maxX - minX, imgW * 0.14);
    const rawH = Math.max(maxY - minY, imgH * 0.12);
    const padX = Math.max(8, imgW * 0.04);
    const padY = Math.max(8, imgH * 0.04);

    const x = Math.max(0, (minX - padX) / imgW);
    const y = Math.max(0, (minY - (maxY - minY < 10 ? rawH / 2 : padY)) / imgH);
    const width = Math.min(1 - x, (rawW + padX * 2) / imgW);
    const height = Math.min(1 - y, (rawH + padY * 2) / imgH);
    return { x, y, width, height };
  } catch {
    return undefined;
  }
}

function mapRoiBoxToVideoFrame(
  box: NormalizedDetectedBox | undefined,
  roiX: number,
  roiY: number,
  roiW: number,
  roiH: number,
  vw: number,
  vh: number
): NormalizedDetectedBox | undefined {
  if (!box || vw <= 0 || vh <= 0) return undefined;
  return {
    x: Math.max(0, Math.min(1, (roiX + box.x * roiW) / vw)),
    y: Math.max(0, Math.min(1, (roiY + box.y * roiH) / vh)),
    width: Math.max(0.05, Math.min(1, (box.width * roiW) / vw)),
    height: Math.max(0.05, Math.min(1, (box.height * roiH) / vh)),
  };
}

export async function decodeBarcodeFromGrayscale(
  gray: Uint8ClampedArray,
  width: number,
  height: number,
  options: DecodeGrayOptions = {}
): Promise<DecodedBarcodeResult | null> {
  if (width < 16 || height < 16) return null;
  const {
    tryRotated90 = true,
    tryRotated180 = false,
    tryContrastBoost = true,
    tryInverted = true,
    passPrefix = 'zxing',
  } = options;

  const zxing = await loadZxing();
  const { dataMatrixReader, qrCodeReader, oneDReader, hints } = createReaders(zxing);

  const buildResult = (res: Result, pass: string): DecodedBarcodeResult => {
    const rawText = res.getText().trim();
    const gs1 = parseGS1Barcode(rawText);
    const detectedBox = extractZxingDetectedBox(res, width, height, pass);
    return {
      rawText,
      format: formatZxingName(zxing, res.getBarcodeFormat(), gs1.isGS1),
      engine: 'ZXing',
      pass,
      gs1,
      ...(detectedBox ? { detectedBox } : {}),
    };
  };

  // Pass 1: HybridBinarizer (best for DataMatrix, QR, uneven carton lighting)
  const baseSource = new zxing.RGBLuminanceSource(gray, width, height);
  const resHybrid = tryDecodeWithReader(
    zxing,
    baseSource,
    dataMatrixReader,
    qrCodeReader,
    oneDReader,
    hints,
    false,
    false
  );
  if (resHybrid) return buildResult(resHybrid, `${passPrefix}:hybrid`);

  // Pass 2: GlobalHistogramBinarizer (fast & sharp on clean 1D bars / glare)
  const resGlobal = tryDecodeWithReader(
    zxing,
    baseSource,
    dataMatrixReader,
    qrCodeReader,
    oneDReader,
    hints,
    true,
    false
  );
  if (resGlobal) return buildResult(resGlobal, `${passPrefix}:global`);

  // Pass 3: Contrast-stretched Hybrid + Inverted (small low-contrast DataMatrix / dark foil)
  if (tryContrastBoost) {
    const boosted = enhanceContrastGrayscale(gray);
    const boostedSource = new zxing.RGBLuminanceSource(boosted, width, height);
    const resBoosted = tryDecodeWithReader(
      zxing,
      boostedSource,
      dataMatrixReader,
      qrCodeReader,
      oneDReader,
      hints,
      false,
      tryInverted
    );
    if (resBoosted) return buildResult(resBoosted, `${passPrefix}:contrast`);
  } else if (tryInverted) {
    const resInv = tryDecodeWithReader(
      zxing,
      baseSource,
      dataMatrixReader,
      qrCodeReader,
      oneDReader,
      hints,
      false,
      true
    );
    if (resInv) return buildResult(resInv, `${passPrefix}:inverted`);
  }

  // Pass 4: Rotated 90° (vertical linear 1D barcodes & oriented DataMatrix)
  if (tryRotated90) {
    const rot90 = rotateGrayscale90(gray, width, height);
    const rotSource = new zxing.RGBLuminanceSource(rot90, height, width);
    const resRot = tryDecodeWithReader(
      zxing,
      rotSource,
      dataMatrixReader,
      qrCodeReader,
      oneDReader,
      hints,
      false,
      false
    );
    if (resRot) return buildResult(resRot, `${passPrefix}:rot90`);
  }

  // Pass 5: Rotated 180° (for uploaded gallery images or upside-down cartons)
  if (tryRotated180) {
    const rot180 = rotateGrayscale180(gray, width, height);
    const rotSource180 = new zxing.RGBLuminanceSource(rot180, width, height);
    const resRot180 = tryDecodeWithReader(
      zxing,
      rotSource180,
      dataMatrixReader,
      qrCodeReader,
      oneDReader,
      hints,
      false,
      false
    );
    if (resRot180) return buildResult(resRot180, `${passPrefix}:rot180`);
  }

  return null;
}

export async function decodeBarcodeFromRgba(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  options?: DecodeGrayOptions
): Promise<DecodedBarcodeResult | null> {
  const gray = rgbaToGrayscale(rgba, width, height);
  return decodeBarcodeFromGrayscale(gray, width, height, options);
}

export interface BarcodeScannerEngineState {
  nativeDetector: InstanceType<NativeBarcodeDetectorConstructor> | null;
  nativeSupportedChecked: boolean;
  nativeSupported: boolean;
  roiCanvas: HTMLCanvasElement | null;
  fullCanvas: HTMLCanvasElement | null;
  frameCounter: number;
}

export function createBarcodeScannerEngineState(): BarcodeScannerEngineState {
  return {
    nativeDetector: null,
    nativeSupportedChecked: false,
    nativeSupported: false,
    roiCanvas: null,
    fullCanvas: null,
    frameCounter: 0,
  };
}

async function ensureNativeDetector(
  state: BarcodeScannerEngineState
): Promise<InstanceType<NativeBarcodeDetectorConstructor> | null> {
  if (state.nativeSupportedChecked) {
    return state.nativeDetector;
  }
  state.nativeSupportedChecked = true;

  if (typeof window === 'undefined') return null;
  const DetectorCtor = (
    window as unknown as { BarcodeDetector?: NativeBarcodeDetectorConstructor }
  ).BarcodeDetector;
  if (!DetectorCtor) return null;

  try {
    let formats: string[] = [...NATIVE_DETECTOR_FORMATS];
    if (typeof DetectorCtor.getSupportedFormats === 'function') {
      const supported = await DetectorCtor.getSupportedFormats();
      const filtered = formats.filter((f) => supported.includes(f));
      if (filtered.length > 0) {
        formats = filtered;
      }
    }
    state.nativeDetector = new DetectorCtor({ formats });
    state.nativeSupported = true;
    return state.nativeDetector;
  } catch {
    state.nativeDetector = null;
    state.nativeSupported = false;
    return null;
  }
}

function getScratchCanvas(
  existing: HTMLCanvasElement | null,
  width: number,
  height: number
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D | null } {
  const canvas = existing || document.createElement('canvas');
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return { canvas, ctx };
}

export async function decodeBarcodeFromVideoFrame(
  video: HTMLVideoElement,
  state: BarcodeScannerEngineState
): Promise<DecodedBarcodeResult | null> {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh || video.readyState < 2) return null;

  state.frameCounter += 1;

  // 1. Native BarcodeDetector (hardware/MLKit accelerated when available, e.g. Android Chrome)
  const detector = await ensureNativeDetector(state);
  if (detector) {
    try {
      const nativeHits = await detector.detect(video);
      for (const hit of nativeHits) {
        const rawText = (hit.rawValue || '').trim();
        if (!rawText) continue;
        const gs1 = parseGS1Barcode(rawText);
        const bb = hit.boundingBox;
        const detectedBox =
          bb && bb.width > 0 && bb.height > 0 && vw > 0 && vh > 0
            ? {
                x: Math.max(0, Math.min(1, bb.x / vw)),
                y: Math.max(0, Math.min(1, bb.y / vh)),
                width: Math.max(0.05, Math.min(1, bb.width / vw)),
                height: Math.max(0.05, Math.min(1, bb.height / vh)),
              }
            : undefined;
        return {
          rawText,
          format: formatNativeName(hit.format, gs1.isGS1),
          engine: 'BarcodeDetector',
          pass: 'native:video',
          gs1,
          ...(detectedBox ? { detectedBox } : {}),
        };
      }
    } catch {
      // Fallback gracefully to multi-pass ZXing below
    }
  }

  // 2. Center Aiming ROI at 1:1 sensor resolution (crucial for tiny 8mm GS1 DataMatrix on boxes)
  const roiW = Math.min(vw, Math.max(360, Math.round(vw * 0.65)));
  const roiH = Math.min(vh, Math.max(280, Math.round(vh * 0.58)));
  const roiX = Math.max(0, Math.round((vw - roiW) / 2));
  const roiY = Math.max(0, Math.round((vh - roiH) / 2));

  // Cap ROI processing size at 960px on longest side for smooth frame rate while preserving crisp modules
  const roiScale = Math.min(1, 960 / Math.max(roiW, roiH));
  const drawRoiW = Math.max(64, Math.round(roiW * roiScale));
  const drawRoiH = Math.max(64, Math.round(roiH * roiScale));

  const roiTarget = getScratchCanvas(state.roiCanvas, drawRoiW, drawRoiH);
  state.roiCanvas = roiTarget.canvas;
  if (roiTarget.ctx) {
    roiTarget.ctx.imageSmoothingEnabled = false;
    roiTarget.ctx.drawImage(video, roiX, roiY, roiW, roiH, 0, 0, drawRoiW, drawRoiH);
    const roiImageData = roiTarget.ctx.getImageData(0, 0, drawRoiW, drawRoiH);
    const roiHit = await decodeBarcodeFromRgba(roiImageData.data, drawRoiW, drawRoiH, {
      tryRotated90: state.frameCounter % 2 === 0,
      tryRotated180: false,
      tryContrastBoost: true,
      tryInverted: state.frameCounter % 3 === 0,
      passPrefix: 'roi',
    });
    if (roiHit) {
      const mappedBox = mapRoiBoxToVideoFrame(
        roiHit.detectedBox,
        roiX,
        roiY,
        roiW,
        roiH,
        vw,
        vh
      );
      return mappedBox ? { ...roiHit, detectedBox: mappedBox } : roiHit;
    }
  }

  // 3. Every 2nd frame, scan full video frame (handles barcodes placed anywhere in frame)
  if (state.frameCounter % 2 === 0) {
    const fullScale = Math.min(1, 1024 / Math.max(vw, vh));
    const drawFullW = Math.max(64, Math.round(vw * fullScale));
    const drawFullH = Math.max(64, Math.round(vh * fullScale));

    const fullTarget = getScratchCanvas(state.fullCanvas, drawFullW, drawFullH);
    state.fullCanvas = fullTarget.canvas;
    if (fullTarget.ctx) {
      fullTarget.ctx.drawImage(video, 0, 0, vw, vh, 0, 0, drawFullW, drawFullH);
      const fullImageData = fullTarget.ctx.getImageData(0, 0, drawFullW, drawFullH);
      const fullHit = await decodeBarcodeFromRgba(fullImageData.data, drawFullW, drawFullH, {
        tryRotated90: true,
        tryRotated180: false,
        tryContrastBoost: false,
        tryInverted: false,
        passPrefix: 'full',
      });
      if (fullHit) return fullHit;
    }
  }

  return null;
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('تعذر تحميل ملف الصورة'));
    img.src = url;
  });
}

export async function decodeBarcodeFromImageFile(file: File): Promise<DecodedBarcodeResult> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(url);
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) {
      throw new Error('أبعاد الصورة غير صالحة');
    }

    const canvas = document.createElement('canvas');
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const w = Math.max(64, Math.round(natW * scale));
    const h = Math.max(64, Math.round(natH * scale));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('تعذر تهيئة معالج الصور');

    ctx.drawImage(img, 0, 0, w, h);

    // 1. Try Native BarcodeDetector on the canvas if supported
    const state = createBarcodeScannerEngineState();
    const detector = await ensureNativeDetector(state);
    if (detector) {
      try {
        const hits = await detector.detect(canvas);
        for (const hit of hits) {
          const rawText = (hit.rawValue || '').trim();
          if (rawText) {
            const gs1 = parseGS1Barcode(rawText);
            return {
              rawText,
              format: formatNativeName(hit.format, gs1.isGS1),
              engine: 'BarcodeDetector',
              pass: 'native:image',
              gs1,
            };
          }
        }
      } catch {
        // continue with ZXing passes
      }
    }

    // 2. Full scaled image with all ZXing passes (0, 90, 180, contrast, inverted)
    const fullData = ctx.getImageData(0, 0, w, h);
    const fullHit = await decodeBarcodeFromRgba(fullData.data, w, h, {
      tryRotated90: true,
      tryRotated180: true,
      tryContrastBoost: true,
      tryInverted: true,
      passPrefix: 'image-full',
    });
    if (fullHit) return fullHit;

    // 3. Center crop (60%) for small barcodes photographed from afar
    const cropW = Math.max(64, Math.round(w * 0.6));
    const cropH = Math.max(64, Math.round(h * 0.6));
    const cropX = Math.round((w - cropW) / 2);
    const cropY = Math.round((h - cropH) / 2);
    const cropData = ctx.getImageData(cropX, cropY, cropW, cropH);
    const cropHit = await decodeBarcodeFromRgba(cropData.data, cropW, cropH, {
      tryRotated90: true,
      tryRotated180: true,
      tryContrastBoost: true,
      tryInverted: true,
      passPrefix: 'image-center',
    });
    if (cropHit) return cropHit;

    // 4. Higher-resolution center crop from original image if image was downscaled
    if (scale < 0.95) {
      const origCropW = Math.min(natW, 1200);
      const origCropH = Math.min(natH, 1200);
      const origCropX = Math.max(0, Math.round((natW - origCropW) / 2));
      const origCropY = Math.max(0, Math.round((natH - origCropH) / 2));
      canvas.width = origCropW;
      canvas.height = origCropH;
      ctx.drawImage(img, origCropX, origCropY, origCropW, origCropH, 0, 0, origCropW, origCropH);
      const origData = ctx.getImageData(0, 0, origCropW, origCropH);
      const origHit = await decodeBarcodeFromRgba(origData.data, origCropW, origCropH, {
        tryRotated90: true,
        tryRotated180: true,
        tryContrastBoost: true,
        tryInverted: true,
        passPrefix: 'image-macro',
      });
      if (origHit) return origHit;
    }

    throw new Error('لم يتم العثور على باركود واضح في الصورة');
  } finally {
    URL.revokeObjectURL(url);
  }
}

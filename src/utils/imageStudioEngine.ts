import { Type } from '@google/genai';
import { isClientGeminiConfigured, runGeminiVisionJson } from './clientGeminiAi';

export interface StudioPoint {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
}

export interface StudioQuad {
  tl: StudioPoint;
  tr: StudioPoint;
  br: StudioPoint;
  bl: StudioPoint;
}

export type StudioBackdropMode = 'white' | 'light_gray' | 'transparent';
export type StudioViewMode = 'box3d' | 'enhanced' | 'cutout' | 'compare4';

export interface StudioProcessOptions {
  backdrop: StudioBackdropMode;
  removeBackground: boolean;
  bgTolerance: number; // 14..90
  sharpness: number; // 0..1.5
  lightingBoost: number; // -25..40
  quad?: StudioQuad | null;
  /** When true, quad already tightly frames a rectangular carton box, so interior pixels stay 100% intact */
  isTightCarton?: boolean;
  /** Optional object class from AI detector ('carton_box', 'bottle', 'blister', etc.) */
  objectType?: string;
}

export interface StudioProcessResult {
  width: number;
  height: number;
  detectedQuad: StudioQuad;
  originalUrl: string;
  cutoutBlob: Blob;
  cutoutUrl: string;
  enhancedBlob: Blob;
  enhancedUrl: string;
  box3dBlob: Blob;
  box3dUrl: string;
  presetSummary: string;
}

export interface AiCartonBoundsResult {
  found: boolean;
  objectType: string;
  quad: StudioQuad;
}

export interface QuickIsolateOptions {
  mode?: 'box3d' | 'cutout' | 'enhanced';
  backdrop?: StudioBackdropMode;
  bgTolerance?: number;
  sharpness?: number;
  lightingBoost?: number;
  useAiBounds?: boolean;
  quad?: StudioQuad | null;
}

export interface QuickIsolateResult {
  blob: Blob;
  mimeType: string;
  presetSummary: string;
  usedAiQuad: boolean;
  result: StudioProcessResult;
}

export const DEFAULT_FULL_QUAD: StudioQuad = {
  tl: { x: 0.02, y: 0.02 },
  tr: { x: 0.98, y: 0.02 },
  br: { x: 0.98, y: 0.98 },
  bl: { x: 0.02, y: 0.98 },
};

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function isSameQuad(a: StudioQuad, b: StudioQuad, eps = 0.015): boolean {
  return (
    Math.abs(a.tl.x - b.tl.x) < eps &&
    Math.abs(a.tl.y - b.tl.y) < eps &&
    Math.abs(a.tr.x - b.tr.x) < eps &&
    Math.abs(a.tr.y - b.tr.y) < eps &&
    Math.abs(a.br.x - b.br.x) < eps &&
    Math.abs(a.br.y - b.br.y) < eps &&
    Math.abs(a.bl.x - b.bl.x) < eps &&
    Math.abs(a.bl.y - b.bl.y) < eps
  );
}

function perceptualColorDistance(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const rMean = (r1 + r2) * 0.5;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  const wr = 2 + rMean / 256;
  const wg = 4;
  const wb = 2 + (255 - rMean) / 256;
  return Math.sqrt((wr * dr * dr + wg * dg * dg + wb * db * db) / 3);
}

async function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: 'image/png' | 'image/jpeg' = 'image/png',
  quality = 0.95
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('تعذر توليد ملف الصورة من لوحة الرسم.'));
          return;
        }
        resolve(blob);
      },
      mimeType,
      quality
    );
  });
}

export async function loadImageToCanvas(
  blob: Blob,
  maxDimension = 1500
): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, width, height);
    return canvas;
  } finally {
    bitmap.close();
  }
}

/**
 * Calls browser-direct Gemini Vision (gemini-2.5-flash) carton corner locator when online.
 * Falls back cleanly to null when offline, unconfigured, or rate-limited.
 */
export async function detectCartonQuadWithAi(
  sourceBlob: Blob,
  signal?: AbortSignal
): Promise<AiCartonBoundsResult | null> {
  if ((typeof navigator !== 'undefined' && !navigator.onLine) || !isClientGeminiConfigured()) {
    return null;
  }

  try {
    const previewCanvas = await loadImageToCanvas(sourceBlob, 880);
    const previewBlob = await canvasToBlob(previewCanvas, 'image/jpeg', 0.88);
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(new Error('Failed to encode preview image'));
      reader.readAsDataURL(previewBlob);
    });

    if (!dataUrl) return null;
    const commaIdx = dataUrl.indexOf(',');
    const cleanBase64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;

    const prompt = `
Locate ONLY the primary foreground medication package in this photo (exclude hands, fingers, desk, table, shelf, shadows, and any background boxes like tissue boxes).
Return normalized coordinates (0.0 to 1.0, where x=0 is left edge, x=1 is right edge, y=0 is top edge, y=1 is bottom edge) for the 4 corners of the MAIN VISIBLE FRONT FACE of the medicine carton box (even if the box is white or light-colored on a light desk — trace the actual physical outer crease/edge of that front face carefully):
- tl: top-left corner of the carton's main front face
- tr: top-right corner of the carton's main front face
- br: bottom-right corner of the carton's main front face
- bl: bottom-left corner of the carton's main front face
Keep ALL of the medication carton's front surface, edges, small text, and logos INSIDE the quadrilateral, while keeping background desk/objects OUTSIDE.
If the object is a bottle, vial, blister pack, or tube rather than a rectangular box, set objectType accordingly and return the tightest upright rectangle around ONLY the medication item.
If no medication packaging is visible, set found=false.

Output ONLY JSON:
{"found":true,"objectType":"carton_box","tl":{"x":0.1,"y":0.1},"tr":{"x":0.9,"y":0.1},"br":{"x":0.9,"y":0.9},"bl":{"x":0.1,"y":0.9}}
`.trim();

    type QuadParsed = {
      found?: boolean;
      objectType?: string;
      tl?: { x?: number; y?: number };
      tr?: { x?: number; y?: number };
      br?: { x?: number; y?: number };
      bl?: { x?: number; y?: number };
    };

    const routedBounds = await runGeminiVisionJson<QuadParsed>({
      images: [{ mimeType: 'image/jpeg', dataBase64: cleanBase64 }],
      systemPrompt: 'Return ONLY normalized bounding coordinates in strict JSON.',
      userPrompt: prompt,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          found: { type: Type.BOOLEAN },
          objectType: { type: Type.STRING },
          tl: {
            type: Type.OBJECT,
            properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER } },
            required: ['x', 'y'],
          },
          tr: {
            type: Type.OBJECT,
            properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER } },
            required: ['x', 'y'],
          },
          br: {
            type: Type.OBJECT,
            properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER } },
            required: ['x', 'y'],
          },
          bl: {
            type: Type.OBJECT,
            properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER } },
            required: ['x', 'y'],
          },
        },
        required: ['found', 'objectType', 'tl', 'tr', 'br', 'bl'],
      },
      timeoutMs: 12_000,
      signal,
      operationName: 'detectCartonQuadWithAi',
    });

    const parsed = routedBounds.data;
    const clamp01 = (v: unknown, fallback: number) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return fallback;
      return Math.max(0.005, Math.min(0.995, n));
    };

    const isFound = Boolean(parsed?.found);
    const quad: StudioQuad | null =
      isFound && parsed?.tl && parsed?.tr && parsed?.br && parsed?.bl
        ? {
            tl: { x: clamp01(parsed.tl.x, 0.02), y: clamp01(parsed.tl.y, 0.02) },
            tr: { x: clamp01(parsed.tr.x, 0.98), y: clamp01(parsed.tr.y, 0.02) },
            br: { x: clamp01(parsed.br.x, 0.98), y: clamp01(parsed.br.y, 0.98) },
            bl: { x: clamp01(parsed.bl.x, 0.02), y: clamp01(parsed.bl.y, 0.98) },
          }
        : null;

    if (!quad) return null;
    const topW = Math.hypot(quad.tr.x - quad.tl.x, quad.tr.y - quad.tl.y);
    const botW = Math.hypot(quad.br.x - quad.bl.x, quad.br.y - quad.bl.y);
    const leftH = Math.hypot(quad.bl.x - quad.tl.x, quad.bl.y - quad.tl.y);
    const rightH = Math.hypot(quad.br.x - quad.tr.x, quad.br.y - quad.tr.y);
    const avgW = (topW + botW) / 2;
    const avgH = (leftH + rightH) / 2;
    if (avgW < 0.12 || avgH < 0.12 || quad.tr.x <= quad.tl.x || quad.bl.y <= quad.tl.y) {
      return null;
    }

    return {
      found: true,
      objectType: String(parsed?.objectType || 'carton_box'),
      quad,
    };
  } catch {
    return null;
  }
}

/**
 * Estimates a tight rectangular/quad boundary around the medicine box
 * by combining perimeter backdrop clustering with Sobel edge energy projection.
 */
export function detectCartonQuad(canvas: HTMLCanvasElement): StudioQuad {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || w < 24 || h < 24) return DEFAULT_FULL_QUAD;

  const { data } = ctx.getImageData(0, 0, w, h);

  // Sample outer perimeter strip to model background colors
  const borderSamples: Array<[number, number, number]> = [];
  const stepBorder = Math.max(2, Math.floor(Math.min(w, h) / 36));
  for (let x = 2; x < w - 2; x += stepBorder) {
    for (const y of [2, 6, h - 7, h - 3]) {
      const idx = (clamp(y, 0, h - 1) * w + x) * 4;
      borderSamples.push([data[idx], data[idx + 1], data[idx + 2]]);
    }
  }
  for (let y = 2; y < h - 2; y += stepBorder) {
    for (const x of [2, 6, w - 7, w - 3]) {
      const idx = (y * w + clamp(x, 0, w - 1)) * 4;
      borderSamples.push([data[idx], data[idx + 1], data[idx + 2]]);
    }
  }

  const palette: Array<[number, number, number]> = [];
  for (const s of borderSamples) {
    const exists = palette.some(
      (p) => perceptualColorDistance(p[0], p[1], p[2], s[0], s[1], s[2]) < 22
    );
    if (!exists && palette.length < 18) palette.push(s);
  }

  const distFromBorderBg = (idx: number): number => {
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    let minD = 9999;
    for (const [sr, sg, sb] of palette) {
      const d = perceptualColorDistance(r, g, b, sr, sg, sb);
      if (d < minD) minD = d;
    }
    return minD;
  };

  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  let fgCount = 0;

  const step = Math.max(2, Math.floor(Math.min(w, h) / 160));
  const gridCols = Math.ceil(w / step);
  const gridRows = Math.ceil(h / step);
  const rowFg = new Uint16Array(gridRows);
  const colFg = new Uint16Array(gridCols);

  for (let y = 0, ry = 0; y < h; y += step, ry++) {
    for (let x = 0, cx = 0; x < w; x += step, cx++) {
      const idx = (y * w + x) * 4;
      const dist = distFromBorderBg(idx);

      let grad = 0;
      if (x + step < w && y + step < h) {
        const idxR = (y * w + (x + step)) * 4;
        const idxD = ((y + step) * w + x) * 4;
        grad =
          Math.abs(data[idx] - data[idxR]) +
          Math.abs(data[idx + 1] - data[idxR + 1]) +
          Math.abs(data[idx + 2] - data[idxR + 2]) +
          Math.abs(data[idx] - data[idxD]) +
          Math.abs(data[idx + 1] - data[idxD + 1]) +
          Math.abs(data[idx + 2] - data[idxD + 2]);
      }

      if (dist > 24 || grad > 42) {
        rowFg[ry] += 1;
        colFg[cx] += 1;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        fgCount += 1;
      }
    }
  }

  const minRowHits = Math.max(2, Math.floor(gridCols * 0.05));
  const minColHits = Math.max(2, Math.floor(gridRows * 0.05));

  for (let ry = 0; ry < gridRows; ry++) {
    if (rowFg[ry] >= minRowHits) {
      minY = ry * step;
      break;
    }
  }
  for (let ry = gridRows - 1; ry >= 0; ry--) {
    if (rowFg[ry] >= minRowHits) {
      maxY = ry * step;
      break;
    }
  }
  for (let cx = 0; cx < gridCols; cx++) {
    if (colFg[cx] >= minColHits) {
      minX = cx * step;
      break;
    }
  }
  for (let cx = gridCols - 1; cx >= 0; cx--) {
    if (colFg[cx] >= minColHits) {
      maxX = cx * step;
      break;
    }
  }

  const totalSampled = gridCols * gridRows;
  const ratio = totalSampled > 0 ? fgCount / totalSampled : 1;
  if (fgCount < 25 || maxX - minX < w * 0.18 || maxY - minY < h * 0.18 || ratio > 0.94) {
    return DEFAULT_FULL_QUAD;
  }

  const padX = Math.round(w * 0.02);
  const padY = Math.round(h * 0.02);
  const left = clamp((minX - padX) / w, 0.01, 0.42);
  const right = clamp((maxX + padX) / w, 0.58, 0.99);
  const top = clamp((minY - padY) / h, 0.01, 0.42);
  const bottom = clamp((maxY + padY) / h, 0.58, 0.99);

  return {
    tl: { x: left, y: top },
    tr: { x: right, y: top },
    br: { x: right, y: bottom },
    bl: { x: left, y: bottom },
  };
}

function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let maxRow = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[maxRow][col])) {
        maxRow = r;
      }
    }
    const tmp = M[col];
    M[col] = M[maxRow];
    M[maxRow] = tmp;

    const pivot = M[col][col];
    if (Math.abs(pivot) < 1e-10) continue;

    for (let c = col; c <= n; c++) {
      M[col][c] /= pivot;
    }
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }

  return M.map((row) => row[n]);
}

function computeHomography(
  dstPts: Array<[number, number]>,
  srcPts: Array<[number, number]>
): number[] {
  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const [u, v] = dstPts[i];
    const [x, y] = srcPts[i];
    A.push([u, v, 1, 0, 0, 0, -x * u, -x * v]);
    b.push(x);
    A.push([0, 0, 0, u, v, 1, -y * u, -y * v]);
    b.push(y);
  }

  const h = solveLinearSystem(A, b);
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

/**
 * Perspective rectification (homography warp) converting any tilted/skewed 4-corner quad
 * into a flat upright front-facing medicine box canvas while keeping exact pixels sharp.
 */
export function rectifyPerspectiveQuad(
  sourceCanvas: HTMLCanvasElement,
  quad: StudioQuad
): HTMLCanvasElement {
  const sw = sourceCanvas.width;
  const sh = sourceCanvas.height;

  const tl: [number, number] = [quad.tl.x * sw, quad.tl.y * sh];
  const tr: [number, number] = [quad.tr.x * sw, quad.tr.y * sh];
  const br: [number, number] = [quad.br.x * sw, quad.br.y * sh];
  const bl: [number, number] = [quad.bl.x * sw, quad.bl.y * sh];

  const dist = (a: [number, number], b: [number, number]) =>
    Math.hypot(a[0] - b[0], a[1] - b[1]);

  const rawOutW = Math.max(80, Math.round(Math.max(dist(tl, tr), dist(bl, br))));
  const rawOutH = Math.max(80, Math.round(Math.max(dist(tl, bl), dist(tr, br))));
  const capScale = Math.min(1, 1500 / Math.max(rawOutW, rawOutH));
  const outW = Math.max(80, Math.round(rawOutW * capScale));
  const outH = Math.max(80, Math.round(rawOutH * capScale));

  const srcCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) return sourceCanvas;
  const srcData = srcCtx.getImageData(0, 0, sw, sh).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
  if (!outCtx) return sourceCanvas;
  const outImg = outCtx.createImageData(outW, outH);
  const dst = outImg.data;

  const H = computeHomography(
    [
      [0, 0],
      [outW - 1, 0],
      [outW - 1, outH - 1],
      [0, outH - 1],
    ],
    [tl, tr, br, bl]
  );

  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const denom = H[6] * x + H[7] * y + H[8];
      if (Math.abs(denom) < 1e-8) continue;
      const sx = (H[0] * x + H[1] * y + H[2]) / denom;
      const sy = (H[3] * x + H[4] * y + H[5]) / denom;

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(sw - 1, Math.max(0, x0 + 1));
      const y1 = Math.min(sh - 1, Math.max(0, y0 + 1));
      const cx0 = Math.min(sw - 1, Math.max(0, x0));
      const cy0 = Math.min(sh - 1, Math.max(0, y0));

      const wx = clamp(sx - x0, 0, 1);
      const wy = clamp(sy - y0, 0, 1);

      const i00 = (cy0 * sw + cx0) * 4;
      const i10 = (cy0 * sw + x1) * 4;
      const i01 = (y1 * sw + cx0) * 4;
      const i11 = (y1 * sw + x1) * 4;

      const outIdx = (y * outW + x) * 4;
      for (let c = 0; c < 4; c++) {
        const v =
          srcData[i00 + c] * (1 - wx) * (1 - wy) +
          srcData[i10 + c] * wx * (1 - wy) +
          srcData[i01 + c] * (1 - wx) * wy +
          srcData[i11 + c] * wx * wy;
        dst[outIdx + c] = Math.round(v);
      }
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

/**
 * Computes luminance edge magnitude per pixel so background removal NEVER crosses
 * carton creases, shadows, or packaging borders into white medicine boxes.
 */
function computeEdgeMagnitudeMap(data: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    lum[i] = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
  }

  const edge = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const gx =
        -lum[p - w - 1] +
        lum[p - w + 1] -
        2 * lum[p - 1] +
        2 * lum[p + 1] -
        lum[p + w - 1] +
        lum[p + w + 1];
      const gy =
        -lum[p - w - 1] -
        2 * lum[p - w] -
        lum[p - w + 1] +
        lum[p + w - 1] +
        2 * lum[p + w] +
        lum[p + w + 1];
      const mag = Math.min(255, Math.round(Math.hypot(gx, gy) * 0.25));
      edge[p] = mag;
    }
  }
  return edge;
}

/**
 * Exterior-only perceptual flood-fill segmentation WITH Sobel edge-gradient barriers
 * and strict white-carton interior protection. Never eats into white medicine boxes.
 */
export function removeBackdropSmart(
  inputCanvas: HTMLCanvasElement,
  tolerance = 26
): HTMLCanvasElement {
  const w = inputCanvas.width;
  const h = inputCanvas.height;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) return inputCanvas;
  ctx.drawImage(inputCanvas, 0, 0);

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const total = w * h;
  const edgeMap = computeEdgeMagnitudeMap(data, w, h);

  // Collect perimeter color clusters strictly along the 4 outer edges
  const seeds: Array<[number, number, number]> = [];
  const sampleStep = Math.max(1, Math.floor(Math.min(w, h) / 56));
  for (let x = 0; x < w; x += sampleStep) {
    for (const y of [0, 1, h - 2, h - 1]) {
      const cy = clamp(y, 0, h - 1);
      const i = (cy * w + x) * 4;
      seeds.push([data[i], data[i + 1], data[i + 2]]);
    }
  }
  for (let y = 0; y < h; y += sampleStep) {
    for (const x of [0, 1, w - 2, w - 1]) {
      const cx = clamp(x, 0, w - 1);
      const i = (y * w + cx) * 4;
      seeds.push([data[i], data[i + 1], data[i + 2]]);
    }
  }

  const palette: Array<[number, number, number]> = [];
  for (const s of seeds) {
    const exists = palette.some(
      (p) => perceptualColorDistance(p[0], p[1], p[2], s[0], s[1], s[2]) < 18
    );
    if (!exists && palette.length < 24) palette.push(s);
  }

  // If borders already show wide chromatic variance (typical when image is already cropped tightly to a printed carton),
  // tighten tolerance significantly so we never erode printed carton surfaces.
  let maxPaletteSpread = 0;
  for (let i = 0; i < palette.length; i++) {
    for (let j = i + 1; j < palette.length; j++) {
      const d = perceptualColorDistance(
        palette[i][0],
        palette[i][1],
        palette[i][2],
        palette[j][0],
        palette[j][1],
        palette[j][2]
      );
      if (d > maxPaletteSpread) maxPaletteSpread = d;
    }
  }

  const runFloodPass = (tol: number, edgeWall: number): Uint8Array | null => {
    const visited = new Uint8Array(total);
    const isBg = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;

    const canTraverse = (np: number, pr: number, pg: number, pb: number): boolean => {
      if (edgeMap[np] >= edgeWall) return false;
      const idx = np * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const localDist = perceptualColorDistance(r, g, b, pr, pg, pb);
      if (localDist > tol * 0.5) return false;

      let minGlobal = 9999;
      for (const p of palette) {
        const d = perceptualColorDistance(r, g, b, p[0], p[1], p[2]);
        if (d < minGlobal) minGlobal = d;
      }
      return minGlobal <= tol * 0.95;
    };

    const enqueue = (x: number, y: number) => {
      const p = y * w + x;
      if (visited[p]) return;
      visited[p] = 1;
      isBg[p] = 1;
      queue[tail++] = p;
    };

    for (let x = 0; x < w; x++) {
      enqueue(x, 0);
      enqueue(x, h - 1);
    }
    for (let y = 1; y < h - 1; y++) {
      enqueue(0, y);
      enqueue(w - 1, y);
    }

    const dirs = [-1, 1, -w, w];
    while (head < tail) {
      const p = queue[head++];
      const px = p % w;
      const py = (p / w) | 0;
      const pIdx = p * 4;
      const pr = data[pIdx];
      const pg = data[pIdx + 1];
      const pb = data[pIdx + 2];

      for (const d of dirs) {
        if (d === -1 && px === 0) continue;
        if (d === 1 && px === w - 1) continue;
        if (d === -w && py === 0) continue;
        if (d === w && py === h - 1) continue;
        const np = p + d;
        if (visited[np]) continue;
        visited[np] = 1;
        if (canTraverse(np, pr, pg, pb)) {
          isBg[np] = 1;
          queue[tail++] = np;
        }
      }
    }

    // Center-box protection guard: medication subject sits in center 28%..72% box.
    // If flood-fill eats >28% of the center region or >68% overall, it breached into a white carton!
    let bgTotal = 0;
    let centerTotal = 0;
    let centerBg = 0;
    const cxMin = Math.floor(w * 0.28);
    const cxMax = Math.ceil(w * 0.72);
    const cyMin = Math.floor(h * 0.28);
    const cyMax = Math.ceil(h * 0.72);

    for (let y = 0; y < h; y++) {
      const inCenterY = y >= cyMin && y <= cyMax;
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        const bg = isBg[p] === 1;
        if (bg) bgTotal += 1;
        if (inCenterY && x >= cxMin && x <= cxMax) {
          centerTotal += 1;
          if (bg) centerBg += 1;
        }
      }
    }

    if (bgTotal > total * 0.68 || (centerTotal > 0 && centerBg > centerTotal * 0.28)) {
      return null;
    }

    return isBg;
  };

  const baseTol = maxPaletteSpread > 75 ? Math.min(tolerance, 20) : tolerance;
  // First attempt: edge-barrier protected flood fill
  let finalBgMask = runFloodPass(baseTol, 20);
  // Fallback if white box touched border tone: much tighter gradient barrier & color step
  if (!finalBgMask) {
    finalBgMask = runFloodPass(Math.min(16, baseTol * 0.55), 13);
  }
  // If even tight pass would touch carton center, keep carton 100% solid & untouched
  if (!finalBgMask) {
    return out;
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const idx = p * 4;
      if (finalBgMask[p]) {
        data[idx + 3] = 0;
      } else {
        let bgNeighbors = 0;
        if (x > 0 && finalBgMask[p - 1]) bgNeighbors++;
        if (x < w - 1 && finalBgMask[p + 1]) bgNeighbors++;
        if (y > 0 && finalBgMask[p - w]) bgNeighbors++;
        if (y < h - 1 && finalBgMask[p + w]) bgNeighbors++;
        if (bgNeighbors >= 3) {
          data[idx + 3] = Math.round(data[idx + 3] * 0.35);
        } else if (bgNeighbors === 2) {
          data[idx + 3] = Math.round(data[idx + 3] * 0.68);
        } else if (bgNeighbors === 1) {
          data[idx + 3] = Math.round(data[idx + 3] * 0.9);
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return trimTransparentBounds(out, 4);
}

export function trimTransparentBounds(
  canvas: HTMLCanvasElement,
  padding = 4
): HTMLCanvasElement {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;
  const data = ctx.getImageData(0, 0, w, h).data;

  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  let found = false;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = data[(y * w + x) * 4 + 3];
      if (a > 24) {
        found = true;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (!found || maxX <= minX || maxY <= minY) return canvas;

  const left = Math.max(0, minX - padding);
  const top = Math.max(0, minY - padding);
  const cw = Math.min(w - left, maxX - minX + 1 + padding * 2);
  const ch = Math.min(h - top, maxY - minY + 1 + padding * 2);

  const trimmed = document.createElement('canvas');
  trimmed.width = cw;
  trimmed.height = ch;
  const tCtx = trimmed.getContext('2d');
  if (!tCtx) return canvas;
  tCtx.drawImage(canvas, left, top, cw, ch, 0, 0, cw, ch);
  return trimmed;
}

/**
 * Highlight-preserving clarity & lighting enhancer:
 * Sharpens fine pharmaceutical text & barcodes with a two-radius Unsharp Mask
 * while using a soft-knee highlight curve so white cartons & pastel logos NEVER bleach out.
 */
export function enhanceCartonQuality(
  inputCanvas: HTMLCanvasElement,
  opts: { sharpness: number; lightingBoost: number }
): HTMLCanvasElement {
  const w = inputCanvas.width;
  const h = inputCanvas.height;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) return inputCanvas;
  ctx.drawImage(inputCanvas, 0, 0);

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    lum[i] = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
  }

  const sharpAmount = clamp(opts.sharpness, 0, 1.5);
  const boost = clamp(opts.lightingBoost, -25, 35);

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const idx = p * 4;
      if (data[idx + 3] <= 12) continue;

      const origY = lum[p];

      // 3x3 Gaussian blur for fine text/barcode sharpening
      const blur3 =
        (lum[p - w - 1] +
          lum[p - w] * 2 +
          lum[p - w + 1] +
          lum[p - 1] * 2 +
          origY * 4 +
          lum[p + 1] * 2 +
          lum[p + w - 1] +
          lum[p + w] * 2 +
          lum[p + w + 1]) /
        16;

      // Wider 5-tap micro-contrast clarity sample
      const x2 = x >= 2 && x < w - 2 ? 2 : 1;
      const y2 = y >= 2 && y < h - 2 ? 2 : 1;
      const blurWide =
        (blur3 * 2 +
          lum[p - x2] +
          lum[p + x2] +
          lum[p - y2 * w] +
          lum[p + y2 * w]) /
        6;

      // Soft-knee highlight protection: boost applies cleanly to shadows/midtones,
      // tapering smoothly toward zero above luminance 195 so light colors (like pastel logos) never wash out.
      const highlightTaper =
        boost >= 0
          ? 1 - Math.pow(clamp((origY - 120) / 135, 0, 1), 1.45)
          : 1;
      const safeLift = boost * highlightTaper * 0.85;

      // Subtle midtone S-contrast for crisp ink separation without blowing highlights
      const norm = origY / 255;
      const sCurveDelta = (norm - 0.5) * (1 - Math.abs(norm - 0.5) * 2) * 14;

      const fineDetail = (origY - blur3) * sharpAmount;
      const microClarity = (origY - blurWide) * Math.min(0.28, sharpAmount * 0.25);

      const deltaY = clamp(safeLift + sCurveDelta + fineDetail + microClarity, -46, 46);
      const targetY = clamp(origY + deltaY, 0, 255);

      if (origY > 20) {
        // Blend luminance scaling (preserves color saturation) with gentle additive delta
        const ratio = clamp(targetY / origY, 0.72, 1.32);
        const rScaled = data[idx] * ratio;
        const gScaled = data[idx + 1] * ratio;
        const bScaled = data[idx + 2] * ratio;

        data[idx] = clamp(Math.round(rScaled * 0.65 + (data[idx] + deltaY) * 0.35), 0, 255);
        data[idx + 1] = clamp(Math.round(gScaled * 0.65 + (data[idx + 1] + deltaY) * 0.35), 0, 255);
        data[idx + 2] = clamp(Math.round(bScaled * 0.65 + (data[idx + 2] + deltaY) * 0.35), 0, 255);
      } else {
        data[idx] = clamp(Math.round(data[idx] + deltaY), 0, 255);
        data[idx + 1] = clamp(Math.round(data[idx + 1] + deltaY), 0, 255);
        data[idx + 2] = clamp(Math.round(data[idx + 2] + deltaY), 0, 255);
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return out;
}

/**
 * Places foreground cutout onto studio backdrop with balanced centering and soft floor contact shadow.
 */
export function composeStudioBackdrop(
  cutoutCanvas: HTMLCanvasElement,
  backdrop: StudioBackdropMode
): HTMLCanvasElement {
  const cw = cutoutCanvas.width;
  const ch = cutoutCanvas.height;
  const marginX = Math.round(cw * 0.11);
  const marginTop = Math.round(ch * 0.09);
  const marginBottom = Math.round(ch * 0.15);
  const outW = Math.max(240, cw + marginX * 2);
  const outH = Math.max(240, ch + marginTop + marginBottom);

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return cutoutCanvas;

  if (backdrop === 'white') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);
  } else if (backdrop === 'light_gray') {
    const grad = ctx.createRadialGradient(
      outW * 0.5,
      outH * 0.45,
      outW * 0.1,
      outW * 0.5,
      outH * 0.5,
      outW * 0.72
    );
    grad.addColorStop(0, '#FFFFFF');
    grad.addColorStop(1, '#E9EEF5');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, outW, outH);
  }

  if (backdrop !== 'transparent') {
    ctx.save();
    ctx.filter = 'blur(14px)';
    ctx.fillStyle = 'rgba(15, 23, 42, 0.2)';
    ctx.beginPath();
    ctx.ellipse(
      outW / 2,
      marginTop + ch + Math.round(marginBottom * 0.14),
      cw * 0.45,
      Math.max(8, ch * 0.042),
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
    ctx.restore();
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(cutoutCanvas, marginX, marginTop, cw, ch);

  if (backdrop !== 'transparent') {
    ctx.save();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.08)';
    ctx.lineWidth = 1;
    ctx.strokeRect(marginX + 0.5, marginTop + 0.5, cw - 1, ch - 1);
    ctx.restore();
  }

  return canvas;
}

/**
 * Generates a high-definition 3/4 3D pharmaceutical carton projection directly from the
 * sharpened original front carton pixels, extruding a realistic shaded side spine and top bevel
 * from actual box edge tones without regenerating or distorting any text, logos, or barcodes.
 */
export function renderThreeQuarter3DBox(
  frontCutoutCanvas: HTMLCanvasElement,
  backdrop: StudioBackdropMode
): HTMLCanvasElement {
  const fw = frontCutoutCanvas.width;
  const fh = frontCutoutCanvas.height;

  const scaleToFit = Math.min(1, 1050 / Math.max(fw, fh));
  const scaledFrontW = Math.max(140, Math.round(fw * scaleToFit));
  const scaledFrontH = Math.max(140, Math.round(fh * scaleToFit));

  const srcScaled = document.createElement('canvas');
  srcScaled.width = scaledFrontW;
  srcScaled.height = scaledFrontH;
  const srcScaledCtx = srcScaled.getContext('2d', { willReadFrequently: true });
  if (!srcScaledCtx) return frontCutoutCanvas;
  srcScaledCtx.imageSmoothingEnabled = true;
  srcScaledCtx.imageSmoothingQuality = 'high';
  srcScaledCtx.drawImage(frontCutoutCanvas, 0, 0, scaledFrontW, scaledFrontH);
  const srcImg = srcScaledCtx.getImageData(0, 0, scaledFrontW, scaledFrontH).data;

  // Sample rightmost & top solid edge stripes for authentic extruded 3D side & top faces
  const rightEdgeColors: Array<[number, number, number]> = [];
  for (let y = 0; y < scaledFrontH; y++) {
    let sampled: [number, number, number] = [232, 237, 243];
    for (let dx = Math.max(2, Math.round(scaledFrontW * 0.025)); dx < Math.round(scaledFrontW * 0.2); dx += 2) {
      const sx = clamp(scaledFrontW - 1 - dx, 0, scaledFrontW - 1);
      const idx = (y * scaledFrontW + sx) * 4;
      if (srcImg[idx + 3] > 210) {
        sampled = [srcImg[idx], srcImg[idx + 1], srcImg[idx + 2]];
        break;
      }
    }
    rightEdgeColors.push(sampled);
  }

  const topEdgeColors: Array<[number, number, number]> = [];
  for (let x = 0; x < scaledFrontW; x++) {
    let sampled: [number, number, number] = [244, 247, 251];
    for (let dy = Math.max(2, Math.round(scaledFrontH * 0.025)); dy < Math.round(scaledFrontH * 0.2); dy += 2) {
      const sy = clamp(dy, 0, scaledFrontH - 1);
      const idx = (sy * scaledFrontW + x) * 4;
      if (srcImg[idx + 3] > 210) {
        sampled = [srcImg[idx], srcImg[idx + 1], srcImg[idx + 2]];
        break;
      }
    }
    topEdgeColors.push(sampled);
  }

  const spineW = Math.max(32, Math.round(scaledFrontW * 0.22));
  const topDepthY = Math.max(16, Math.round(scaledFrontH * 0.072));
  const frontProjW = Math.round(scaledFrontW * 0.94);
  const padX = Math.round((frontProjW + spineW) * 0.13);
  const padY = Math.round(scaledFrontH * 0.15);

  const outW = frontProjW + spineW + padX * 2;
  const outH = scaledFrontH + topDepthY + padY * 2;

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return frontCutoutCanvas;

  // 1. Studio Backdrop
  if (backdrop === 'white') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);
  } else if (backdrop === 'light_gray') {
    const grad = ctx.createRadialGradient(
      outW * 0.48,
      outH * 0.44,
      outW * 0.08,
      outW * 0.5,
      outH * 0.5,
      outW * 0.74
    );
    grad.addColorStop(0, '#FFFFFF');
    grad.addColorStop(1, '#E2E8F0');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, outW, outH);
  }

  // 3/4 Box vertices (Front + Right Side Spine + Subtle Top Face)
  const taperFrontLeftY = Math.round(scaledFrontH * 0.028);
  const spineRiseY = Math.round(scaledFrontH * 0.052);
  const topSkewX = Math.round(spineW * 0.96);

  const flt: [number, number] = [padX, padY + topDepthY + taperFrontLeftY];
  const frt: [number, number] = [padX + frontProjW, padY + topDepthY];
  const bltTop: [number, number] = [flt[0] + topSkewX, padY + taperFrontLeftY];
  const brt: [number, number] = [frt[0] + spineW, frt[1] - topDepthY + spineRiseY];
  const brb: [number, number] = [frt[0] + spineW, padY + topDepthY + scaledFrontH - spineRiseY];
  const frb: [number, number] = [frt[0], padY + topDepthY + scaledFrontH];
  const flb: [number, number] = [padX, padY + topDepthY + scaledFrontH - taperFrontLeftY];

  // 2. Dual-layer Soft 3D Ground Shadow (ambient + tight contact)
  if (backdrop !== 'transparent') {
    ctx.save();
    ctx.filter = 'blur(20px)';
    ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
    ctx.beginPath();
    ctx.moveTo(flb[0] + 4, flb[1] + 6);
    ctx.lineTo(frb[0] + 6, frb[1] + 15);
    ctx.lineTo(brb[0] + 22, brb[1] + 12);
    ctx.lineTo(frb[0] - 24, frb[1] + 26);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.filter = 'blur(6px)';
    ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
    ctx.beginPath();
    ctx.moveTo(flb[0] + 6, flb[1] + 2);
    ctx.lineTo(frb[0] + 2, frb[1] + 5);
    ctx.lineTo(brb[0] + 6, brb[1] + 3);
    ctx.lineTo(frb[0] - 8, frb[1] + 9);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // 3A. Top Face using authentic top edge colors + clean studio overhead illumination
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(flt[0], flt[1]);
  ctx.lineTo(bltTop[0], bltTop[1]);
  ctx.lineTo(brt[0], brt[1]);
  ctx.lineTo(frt[0], frt[1]);
  ctx.closePath();
  ctx.clip();

  const topSamples = Math.max(1, topEdgeColors.length);
  for (let i = 0; i < frontProjW; i += 2) {
    const t = i / Math.max(1, frontProjW - 1);
    const srcIdx = clamp(Math.floor(t * (topSamples - 1)), 0, topSamples - 1);
    const [r, g, b] = topEdgeColors[srcIdx] || [244, 247, 251];
    const fx = flt[0] + (frt[0] - flt[0]) * t;
    const fy = flt[1] + (frt[1] - flt[1]) * t;
    const bx = bltTop[0] + (brt[0] - bltTop[0]) * t;
    const by = bltTop[1] + (brt[1] - bltTop[1]) * t;

    const topGrad = ctx.createLinearGradient(fx, fy, bx, by);
    topGrad.addColorStop(
      0,
      `rgb(${Math.min(255, Math.round(r * 1.02 + 6))}, ${Math.min(255, Math.round(g * 1.02 + 6))}, ${Math.min(255, Math.round(b * 1.02 + 6))})`
    );
    topGrad.addColorStop(
      1,
      `rgb(${Math.round(r * 0.94)}, ${Math.round(g * 0.95)}, ${Math.round(b * 0.97)})`
    );
    ctx.strokeStyle = topGrad;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }
  ctx.restore();

  // 3B. Extruded Right Side Spine using real edge colors + directional shade
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(frt[0], frt[1]);
  ctx.lineTo(brt[0], brt[1]);
  ctx.lineTo(brb[0], brb[1]);
  ctx.lineTo(frb[0], frb[1]);
  ctx.closePath();
  ctx.clip();

  for (let i = 0; i < scaledFrontH; i++) {
    const t = i / Math.max(1, scaledFrontH - 1);
    const leftY = frt[1] + (frb[1] - frt[1]) * t;
    const rightY = brt[1] + (brb[1] - brt[1]) * t;
    const [r, g, b] = rightEdgeColors[i] || [232, 237, 243];
    const sideGrad = ctx.createLinearGradient(frt[0], leftY, brt[0], rightY);
    sideGrad.addColorStop(
      0,
      `rgb(${Math.round(r * 0.92)}, ${Math.round(g * 0.93)}, ${Math.round(b * 0.94)})`
    );
    sideGrad.addColorStop(
      1,
      `rgb(${Math.round(r * 0.78)}, ${Math.round(g * 0.8)}, ${Math.round(b * 0.83)})`
    );
    ctx.strokeStyle = sideGrad;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(frt[0], leftY);
    ctx.lineTo(brt[0], rightY);
    ctx.stroke();
  }
  ctx.restore();

  // 4. Solid Front Face Backing (for clean crisp cardboard edges even if minor cutout corners exist)
  ctx.save();
  ctx.fillStyle = '#F8FAFC';
  ctx.beginPath();
  ctx.moveTo(flt[0], flt[1]);
  ctx.lineTo(frt[0], frt[1]);
  ctx.lineTo(frb[0], frb[1]);
  ctx.lineTo(flb[0], flb[1]);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 5. Project Authentic Front Face Pixels via Homography into Front 3/4 Quad
  const frontWarp = document.createElement('canvas');
  frontWarp.width = outW;
  frontWarp.height = outH;
  const frontCtx = frontWarp.getContext('2d', { willReadFrequently: true });
  if (frontCtx) {
    const warpImg = frontCtx.createImageData(outW, outH);
    const dst = warpImg.data;
    const H = computeHomography(
      [flt, frt, frb, flb],
      [
        [0, 0],
        [scaledFrontW - 1, 0],
        [scaledFrontW - 1, scaledFrontH - 1],
        [0, scaledFrontH - 1],
      ]
    );

    const minX = Math.max(0, Math.floor(flt[0]));
    const maxX = Math.min(outW - 1, Math.ceil(frt[0]));
    const minY = Math.max(0, Math.floor(frt[1]));
    const maxY = Math.min(outH - 1, Math.ceil(frb[1]));

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const denom = H[6] * x + H[7] * y + H[8];
        if (Math.abs(denom) < 1e-8) continue;
        const sx = (H[0] * x + H[1] * y + H[2]) / denom;
        const sy = (H[3] * x + H[4] * y + H[5]) / denom;
        if (sx < 0 || sx >= scaledFrontW - 1 || sy < 0 || sy >= scaledFrontH - 1) continue;

        const x0 = Math.floor(sx);
        const y0 = Math.floor(sy);
        const wx = sx - x0;
        const wy = sy - y0;

        const i00 = (y0 * scaledFrontW + x0) * 4;
        const i10 = (y0 * scaledFrontW + (x0 + 1)) * 4;
        const i01 = ((y0 + 1) * scaledFrontW + x0) * 4;
        const i11 = ((y0 + 1) * scaledFrontW + (x0 + 1)) * 4;

        const outIdx = (y * outW + x) * 4;
        for (let c = 0; c < 4; c++) {
          const val =
            srcImg[i00 + c] * (1 - wx) * (1 - wy) +
            srcImg[i10 + c] * wx * (1 - wy) +
            srcImg[i01 + c] * (1 - wx) * wy +
            srcImg[i11 + c] * wx * wy;
          dst[outIdx + c] = Math.round(val);
        }
      }
    }
    frontCtx.putImageData(warpImg, 0, 0);
    ctx.drawImage(frontWarp, 0, 0);
  }

  // 6. Subtle Studio Specular Sheen & Crisp Packaging Crease Outline
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(flt[0], flt[1]);
  ctx.lineTo(frt[0], frt[1]);
  ctx.lineTo(frb[0], frb[1]);
  ctx.lineTo(flb[0], flb[1]);
  ctx.closePath();
  ctx.clip();

  const sheen = ctx.createLinearGradient(flt[0], flt[1], frb[0], frb[1]);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
  sheen.addColorStop(0.4, 'rgba(255, 255, 255, 0)');
  sheen.addColorStop(1, 'rgba(15, 23, 42, 0.03)');
  ctx.fillStyle = sheen;
  ctx.fillRect(flt[0], frt[1], frt[0] - flt[0], frb[1] - frt[1]);
  ctx.restore();

  // Crisp outer carton wireframe & fold bevels
  ctx.save();
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.14)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(flt[0], flt[1]);
  ctx.lineTo(bltTop[0], bltTop[1]);
  ctx.lineTo(brt[0], brt[1]);
  ctx.lineTo(brb[0], brb[1]);
  ctx.lineTo(frb[0], frb[1]);
  ctx.lineTo(flb[0], flb[1]);
  ctx.closePath();
  ctx.stroke();

  // Bright highlight crease along front-top and front-right fold edges
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(flt[0], flt[1]);
  ctx.lineTo(frt[0], frt[1]);
  ctx.lineTo(frb[0], frb[1]);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.12)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(frt[0] + 1.2, frt[1]);
  ctx.lineTo(frb[0] + 1.2, frb[1]);
  ctx.stroke();
  ctx.restore();

  return canvas;
}

export async function processStudioImage(
  sourceBlob: Blob,
  options: StudioProcessOptions
): Promise<StudioProcessResult> {
  const rawCanvas = await loadImageToCanvas(sourceBlob, 1500);
  const autoQuad = detectCartonQuad(rawCanvas);
  const detectedQuad = options.quad || autoQuad;
  const rectified = rectifyPerspectiveQuad(rawCanvas, detectedQuad);

  const isRectangularCarton =
    options.objectType === undefined ||
    options.objectType === 'carton_box' ||
    options.objectType === 'box';

  const quadAlreadyTight =
    Boolean(options.isTightCarton) ||
    (!options.quad && !isSameQuad(autoQuad, DEFAULT_FULL_QUAD));

  // If the quad already isolates a rectangular medicine carton face tightly, preserve 100% of its surface!
  // Only run exterior flood-fill when the quad is uncropped OR when isolating non-rectangular bottles/blisters.
  const shouldRunFloodRemoval =
    options.removeBackground && !(quadAlreadyTight && isRectangularCarton);

  const cutout = shouldRunFloodRemoval
    ? removeBackdropSmart(rectified, options.bgTolerance)
    : rectified;

  const sharpenedCutout = enhanceCartonQuality(cutout, {
    sharpness: options.sharpness,
    lightingBoost: options.lightingBoost,
  });

  const studioFlat = composeStudioBackdrop(sharpenedCutout, options.backdrop);
  const studio3D = renderThreeQuarter3DBox(sharpenedCutout, options.backdrop);

  const outMime: 'image/png' | 'image/jpeg' =
    options.backdrop === 'transparent' ? 'image/png' : 'image/jpeg';

  const [cutoutBlob, enhancedBlob, box3dBlob] = await Promise.all([
    canvasToBlob(sharpenedCutout, 'image/png', 0.96),
    canvasToBlob(studioFlat, outMime, 0.95),
    canvasToBlob(studio3D, outMime, 0.95),
  ]);

  return {
    width: studio3D.width,
    height: studio3D.height,
    detectedQuad,
    originalUrl: URL.createObjectURL(sourceBlob),
    cutoutBlob,
    cutoutUrl: URL.createObjectURL(cutoutBlob),
    enhancedBlob,
    enhancedUrl: URL.createObjectURL(enhancedBlob),
    box3dBlob,
    box3dUrl: URL.createObjectURL(box3dBlob),
    presetSummary: `backdrop:${options.backdrop}|bg:${options.removeBackground ? 'clean' : 'orig'}|sharp:${options.sharpness.toFixed(2)}`,
  };
}

/**
 * One-tap automatic carton background removal + 3D studio enhancement.
 * Uses Gemini Vision corner bounds when online and falls back smoothly to
 * edge-barrier local isolation when offline or busy.
 */
export async function autoIsolateCartonImage(
  sourceBlob: Blob,
  options: QuickIsolateOptions = {},
  signal?: AbortSignal
): Promise<QuickIsolateResult> {
  const mode = options.mode ?? 'box3d';
  const backdrop = options.backdrop ?? 'white';
  const bgTolerance = options.bgTolerance ?? 26;
  const sharpness = options.sharpness ?? 0.75;
  const lightingBoost = options.lightingBoost ?? 3;

  let quad: StudioQuad | null = options.quad ?? null;
  let usedAiQuad = false;
  let objectType: string | undefined;

  if (!quad && options.useAiBounds !== false) {
    const aiBounds = await detectCartonQuadWithAi(sourceBlob, signal);
    if (aiBounds?.found && aiBounds.quad) {
      quad = aiBounds.quad;
      objectType = aiBounds.objectType;
      usedAiQuad = true;
    }
  }

  const res = await processStudioImage(sourceBlob, {
    backdrop,
    removeBackground: true,
    bgTolerance,
    sharpness,
    lightingBoost,
    quad,
    isTightCarton: usedAiQuad,
    objectType,
  });

  if (mode === 'cutout') {
    return {
      blob: res.cutoutBlob,
      mimeType: res.cutoutBlob.type || 'image/png',
      presetSummary: `${res.presetSummary}|mode:cutout|ai:${usedAiQuad ? '1' : '0'}`,
      usedAiQuad,
      result: res,
    };
  }

  if (mode === 'enhanced') {
    return {
      blob: res.enhancedBlob,
      mimeType: res.enhancedBlob.type || 'image/jpeg',
      presetSummary: `${res.presetSummary}|mode:enhanced|ai:${usedAiQuad ? '1' : '0'}`,
      usedAiQuad,
      result: res,
    };
  }

  return {
    blob: res.box3dBlob,
    mimeType: res.box3dBlob.type || 'image/jpeg',
    presetSummary: `${res.presetSummary}|mode:box3d|ai:${usedAiQuad ? '1' : '0'}`,
    usedAiQuad,
    result: res,
  };
}

export function revokeStudioResultUrls(res: StudioProcessResult | null): void {
  if (!res) return;
  URL.revokeObjectURL(res.originalUrl);
  URL.revokeObjectURL(res.cutoutUrl);
  URL.revokeObjectURL(res.enhancedUrl);
  URL.revokeObjectURL(res.box3dUrl);
}

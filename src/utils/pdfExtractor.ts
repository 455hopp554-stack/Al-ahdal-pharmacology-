import * as pdfjsLib from 'pdfjs-dist';

let workerConfigured = false;
function ensurePdfWorker(): void {
  if (workerConfigured) return;
  workerConfigured = true;
  try {
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url
    ).href;
  } catch {
    // Fallback if worker URL resolution fails in non-standard environment
  }
}

export interface ExtractedPdfPageImage {
  pageNumber: number;
  mimeType: 'image/jpeg';
  dataBase64: string;
}

export interface PdfExtractionResult {
  fileName: string;
  totalPages: number;
  processedPages: number;
  extractedText: string;
  pageImages: ExtractedPdfPageImage[];
  hasScannedPages: boolean;
}

interface TextChunk {
  str: string;
  x: number;
  y: number;
}

function formatPageTextItems(items: unknown[]): string {
  const chunks: TextChunk[] = [];
  for (const raw of items) {
    const item = raw as { str?: string; transform?: number[] };
    const text = typeof item?.str === 'string' ? item.str : '';
    if (!text.trim()) continue;
    const tx = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
    chunks.push({
      str: text,
      x: Number(tx[4] || 0),
      y: Math.round(Number(tx[5] || 0) / 4) * 4,
    });
  }

  // Group by line Y descending (top to bottom) then sort X
  const linesMap = new Map<number, TextChunk[]>();
  for (const c of chunks) {
    const arr = linesMap.get(c.y);
    if (arr) arr.push(c);
    else linesMap.set(c.y, [c]);
  }

  const sortedY = Array.from(linesMap.keys()).sort((a, b) => b - a);
  const lines: string[] = [];
  for (const y of sortedY) {
    const row = linesMap.get(y) || [];
    row.sort((a, b) => a.x - b.x);
    const lineText = row.map((r) => r.str).join(' ').replace(/\s+/g, ' ').trim();
    if (lineText) lines.push(lineText);
  }
  return lines.join('\n');
}

function isSparseOrGarbledPageText(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 40) return true;
  const meaningful = trimmed.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  return meaningful < 24 || meaningful / Math.max(1, trimmed.length) < 0.35;
}

async function renderPdfPageToJpegBase64(
  page: pdfjsLib.PDFPageProxy,
  maxWidth = 1320
): Promise<string> {
  const baseViewport = page.getViewport({ scale: 1 });
  const scale = Math.min(2, Math.max(1, maxWidth / Math.max(1, baseViewport.width)));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر تهيئة الرسم لقراءة صفحة PDF.');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvasContext: ctx,
    viewport,
    canvas,
  }).promise;

  let dataUrl = canvas.toDataURL('image/jpeg', 0.8);
  if (dataUrl.length > 1_400_000) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.65);
  }
  const idx = dataUrl.indexOf(',');
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}

export async function extractPdfForAiAnalysis(
  file: File,
  options?: {
    startPage?: number;
    maxPages?: number;
    forceVisionPages?: boolean;
    onProgress?: (current: number, total: number) => void;
  }
): Promise<PdfExtractionResult> {
  if (!file || file.size === 0) {
    throw new Error('ملف PDF فارغ أو تالف.');
  }
  if (file.size > 35 * 1024 * 1024) {
    throw new Error('حجم ملف PDF كبير جداً (الحد الأقصى 35 ميجابايت).');
  }

  ensurePdfWorker();

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(arrayBuffer),
    useSystemFonts: true,
  });

  const pdfDoc = await loadingTask.promise;
  const totalPages = pdfDoc.numPages || 0;
  if (totalPages === 0) {
    throw new Error('ملف PDF لا يحتوي على صفحات صالحة.');
  }

  const startPage = Math.max(1, Math.min(totalPages, options?.startPage ?? 1));
  const maxPages = Math.max(1, Math.min(12, options?.maxPages ?? 10));
  const endPage = Math.min(totalPages, startPage + maxPages - 1);

  const pageTexts: string[] = [];
  const pageImages: ExtractedPdfPageImage[] = [];
  let hasScannedPages = false;
  const MAX_VISION_IMAGES = 6;

  for (let p = startPage; p <= endPage; p++) {
    options?.onProgress?.(p - startPage + 1, endPage - startPage + 1);
    const page = await pdfDoc.getPage(p);
    const textContent = await page.getTextContent();
    const formattedText = formatPageTextItems(textContent.items || []);

    if (formattedText) {
      pageTexts.push(`--- Page ${p} ---\n${formattedText}`);
    }

    const sparse = isSparseOrGarbledPageText(formattedText);
    if (sparse) hasScannedPages = true;

    if ((sparse || options?.forceVisionPages) && pageImages.length < MAX_VISION_IMAGES) {
      try {
        const base64 = await renderPdfPageToJpegBase64(page);
        pageImages.push({
          pageNumber: p,
          mimeType: 'image/jpeg',
          dataBase64: base64,
        });
      } catch {
        // Ignore individual page canvas failure if text was present
      }
    }
  }

  await pdfDoc.cleanup().catch(() => undefined);
  await (pdfDoc as unknown as { destroy?: () => Promise<void> }).destroy?.()?.catch(() => undefined);

  const extractedText = pageTexts.join('\n\n').slice(0, 42_000);
  if (!extractedText.trim() && pageImages.length === 0) {
    throw new Error('تعذر استخراج نص أو صور قابلة للقراءة من ملف PDF.');
  }

  return {
    fileName: file.name || 'document.pdf',
    totalPages,
    processedPages: endPage - startPage + 1,
    extractedText,
    pageImages,
    hasScannedPages,
  };
}

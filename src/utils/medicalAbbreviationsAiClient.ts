import type {
  MedicalAbbreviationAiExtractResponse,
  MedicalAbbreviationSourceType,
} from '../types/pharmacology';
import {
  prepareAntidoteImageFile,
  type PreparedAntidoteImage,
} from './antidotesAiClient';
import { extractPdfForAiAnalysis } from './pdfExtractor';

const REQUEST_TIMEOUT_MS = 60_000;
const MAX_IMAGES = 6;
const MAX_TOTAL_IMAGES_BASE64 = 3_200_000;

export interface PreparedAbbreviationInputs {
  rawText: string;
  images: PreparedAntidoteImage[];
  sourceType: MedicalAbbreviationSourceType;
  fileName: string;
}

/**
 * Extracts text from a Word (.docx) file using mammoth (lazy-loaded).
 * Rejects legacy binary .doc files with a clear Arabic conversion hint.
 */
async function extractWordDocxText(file: File): Promise<string> {
  const lower = (file.name || '').toLowerCase();
  if (lower.endsWith('.doc') && !lower.endsWith('.docx')) {
    throw new Error(
      'صيغة Word القديمة (.doc) غير مدعومة مباشرة — يُرجى حفظ الملف بصيغة .docx أو PDF ثم استيراده.'
    );
  }
  const mammothModule = await import('mammoth');
  const mammoth = (mammothModule.default || mammothModule) as {
    extractRawText: (opts: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }>;
  };
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer });
  const text = (result?.value || '').trim();
  if (!text) {
    throw new Error(`لم يتم العثور على نص قابل للقراءة داخل ملف Word (${file.name}).`);
  }
  return text;
}

/**
 * Prepares any combination of pasted text, images, PDF, Word (.docx), and TXT files
 * for server-side AI extraction of medical abbreviations.
 */
export async function prepareMedicalAbbreviationInputs(params: {
  pastedText: string;
  imageFiles: PreparedAntidoteImage[];
  docFiles: File[];
  onStatus?: (msg: string) => void;
}): Promise<PreparedAbbreviationInputs> {
  const textParts: string[] = [];
  const allImages: PreparedAntidoteImage[] = [...params.imageFiles].slice(0, MAX_IMAGES);
  const kinds = new Set<'image' | 'pdf' | 'word' | 'txt' | 'text'>();
  let primaryFileName = '';

  if (params.pastedText.trim()) {
    textParts.push(params.pastedText.trim());
    kinds.add('text');
  }
  if (allImages.length > 0) {
    kinds.add('image');
    primaryFileName = allImages[0].fileName;
  }

  for (const file of params.docFiles) {
    if (!primaryFileName && file.name) primaryFileName = file.name;
    const lowerName = (file.name || '').toLowerCase();
    const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf');
    const isDocx =
      lowerName.endsWith('.docx') ||
      file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const isLegacyDoc = lowerName.endsWith('.doc') && !isDocx;
    const isTxt = file.type.startsWith('text/') || lowerName.endsWith('.txt');
    const isImage =
      file.type.startsWith('image/') || /\.(png|jpe?g|webp|heic)$/i.test(lowerName);

    if (isPdf) {
      kinds.add('pdf');
      params.onStatus?.(`جارٍ قراءة صفحات ملف PDF (${file.name})...`);
      const pdfRes = await extractPdfForAiAnalysis(file, {
        maxPages: 10,
        forceVisionPages: false,
        onProgress: (cur, total) => {
          params.onStatus?.(`جارٍ استخراج صفحة ${cur} من ${total} من ملف PDF...`);
        },
      });
      if (pdfRes.extractedText.trim()) {
        textParts.push(`[ملف PDF: ${file.name}]\n${pdfRes.extractedText.trim()}`);
      }
      for (const pImg of pdfRes.pageImages) {
        if (allImages.length >= MAX_IMAGES) break;
        const binStr = atob(pImg.dataBase64);
        const bytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
        allImages.push({
          mimeType: 'image/jpeg',
          dataBase64: pImg.dataBase64,
          blob: new Blob([bytes], { type: 'image/jpeg' }),
          fileName: `${file.name}-p${pImg.pageNumber}.jpg`,
        });
      }
    } else if (isDocx || isLegacyDoc) {
      kinds.add('word');
      params.onStatus?.(`جارٍ استخراج النص من ملف Word (${file.name})...`);
      const docText = await extractWordDocxText(file);
      textParts.push(`[ملف Word: ${file.name}]\n${docText}`);
    } else if (isTxt) {
      kinds.add('txt');
      params.onStatus?.(`جارٍ قراءة ملف النص (${file.name})...`);
      const txt = (await file.text()).trim();
      if (!txt) {
        throw new Error(`الملف النصي (${file.name}) فارغ.`);
      }
      textParts.push(`[ملف TXT: ${file.name}]\n${txt}`);
    } else if (isImage && allImages.length < MAX_IMAGES) {
      kinds.add('image');
      params.onStatus?.(`جارٍ ضغط وتجهيز الصورة (${file.name})...`);
      const prepared = await prepareAntidoteImageFile(file);
      allImages.push(prepared);
    }
  }

  const rawText = textParts.join('\n\n').slice(0, 45_000);
  if (!rawText.trim() && allImages.length === 0) {
    throw new Error('يرجى لصق نص أو إرفاق صورة أو ملف (PDF / Word / TXT) يحتوي على الاختصارات.');
  }

  let sourceType: MedicalAbbreviationSourceType = 'ai_text';
  if (kinds.size > 1) sourceType = 'ai_mixed';
  else if (kinds.has('image')) sourceType = 'ai_image';
  else if (kinds.has('pdf')) sourceType = 'ai_pdf';
  else if (kinds.has('word')) sourceType = 'ai_word';
  else if (kinds.has('txt')) sourceType = 'ai_txt';

  return {
    rawText,
    images: allImages,
    sourceType,
    fileName: primaryFileName || 'نص مضاف يدوياً',
  };
}

function buildFriendlyStatusError(status: number, serverMessage?: string): string {
  if (serverMessage && serverMessage.trim()) return serverMessage.trim();
  if (status === 404) {
    return 'مسار خدمة استخراج الاختصارات الطبية غير متاح حالياً على الخادم (404). يُرجى تحديث الخادم أو إعادة المحاولة بعد النشر.';
  }
  if (status === 413) {
    return 'حجم الصور أو الملف المرفوع أكبر من الحد المسموح به. جرّب رفع عدد أقل من الصور أو تقسيم الصفحات.';
  }
  if (status === 429) {
    return 'تم تجاوز حد الطلبات المؤقت لخدمة الذكاء الاصطناعي. انتظر قليلاً ثم اضغط «إعادة المحاولة».';
  }
  if (status === 503) {
    return 'خدمة الذكاء الاصطناعي غير متاحة أو مفتاح GEMINI_API_KEY غير مفعّل في إعدادات الخادم حالياً.';
  }
  if (status === 504) {
    return 'انتهت مهلة التحليل على الخادم. تحقق من الاتصال ثم اضغط «إعادة المحاولة».';
  }
  return `تعذر استخراج الاختصارات من الخادم (رمز ${status}). تم الاحتفاظ بالملفات والنص لإعادة المحاولة.`;
}

export async function requestMedicalAbbreviationsAiExtraction(
  prepared: PreparedAbbreviationInputs
): Promise<MedicalAbbreviationAiExtractResponse> {
  const totalBase64Len = prepared.images.reduce((sum, im) => sum + (im.dataBase64?.length || 0), 0);
  if (totalBase64Len > MAX_TOTAL_IMAGES_BASE64) {
    throw new Error(
      'حجم الصور/الصفحات المجتمعة كبير جداً للإرسال دفعة واحدة. يرجى إرفاق عدد أقل من الصور أو الصفحات ثم إعادة المحاولة.'
    );
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch('/api/ai/extract-medical-abbreviations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        fileName: prepared.fileName,
        rawText: prepared.rawText,
        images: prepared.images.map((im) => ({
          mimeType: im.mimeType === 'image/jpg' ? 'image/jpeg' : im.mimeType || 'image/jpeg',
          dataBase64: im.dataBase64,
          label: im.fileName,
        })),
      }),
    });
  } catch (err) {
    clearTimeout(timer);
    if (timedOut || (err instanceof DOMException && err.name === 'AbortError')) {
      throw new Error(
        'انتهت مهلة التحليل (60 ثانية) بسبب بطء الشبكة أو كثرة الصفحات. تم الاحتفاظ بالملفات والنص — يمكنك إعادة المحاولة.'
      );
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error(
        'لا يوجد اتصال بالإنترنت حالياً. تم الاحتفاظ بالملفات والنص — أعد المحاولة عند عودة الاتصال (الإضافة اليدوية تعمل دون إنترنت).'
      );
    }
    throw new Error(
      'تعذر الاتصال بخادم التحليل الذكي حالياً. تم الاحتفاظ بالملفات والنص — يمكنك إعادة المحاولة أو الإدخال اليدوي.'
    );
  }
  clearTimeout(timer);

  if (!res.ok) {
    let serverMessage = '';
    try {
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        const json = (await res.json()) as { error?: string };
        if (typeof json?.error === 'string') serverMessage = json.error;
      }
    } catch {
      // Fallback below
    }
    throw new Error(buildFriendlyStatusError(res.status, serverMessage));
  }

  try {
    return (await res.json()) as MedicalAbbreviationAiExtractResponse;
  } catch {
    throw new Error(
      'استجابة الخادم غير صالحة (تعذر قراءة JSON). تم الاحتفاظ بالملفات والنص — يُرجى إعادة المحاولة.'
    );
  }
}

export { prepareAntidoteImageFile };

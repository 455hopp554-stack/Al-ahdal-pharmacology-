import type { AntidoteAiExtractResponse } from '../types/pharmacology';

export interface PreparedAntidoteImage {
  mimeType: string;
  dataBase64: string;
  blob: Blob;
  fileName: string;
}

const REQUEST_TIMEOUT_MS = 55_000;
const MAX_SINGLE_IMAGE_BASE64 = 950_000; // ~700KB binary so multi-image JSON stays well under serverless 4.5MB limit
const MAX_TOTAL_IMAGES_BASE64 = 2_900_000;

/**
 * Resizes and compresses an uploaded or camera-captured image into a JPEG payload
 * suitable for both server-side AI extraction (including Vercel serverless limits)
 * and compact offline source storage. Rejects un-decodable formats (e.g. raw HEIC)
 * with a clear Arabic error instead of sending corrupted bytes to the server.
 */
export async function prepareAntidoteImageFile(
  file: File,
  maxWidth = 1280
): Promise<PreparedAntidoteImage> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.readAsDataURL(file);
  });

  if (!dataUrl) {
    throw new Error('ملف الصورة فارغ أو تالف.');
  }

  const lowerType = (file.type || '').toLowerCase();
  const isBrowserStandardImage =
    lowerType === 'image/jpeg' ||
    lowerType === 'image/jpg' ||
    lowerType === 'image/png' ||
    lowerType === 'image/webp';

  return new Promise((resolve, reject) => {
    const fallbackIfSupported = () => {
      if (!isBrowserStandardImage) {
        reject(
          new Error(
            'صيغة الصورة غير مدعومة في المتصفح (مثل HEIC). يرجى اختيار أو تصوير صورة بصيغة JPG أو PNG أو WebP.'
          )
        );
        return;
      }
      const commaIdx = dataUrl.indexOf(',');
      const rawBase64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
      resolve({
        mimeType: lowerType === 'image/jpg' ? 'image/jpeg' : lowerType || 'image/jpeg',
        dataBase64: rawBase64,
        blob: file,
        fileName: file.name || 'antidote-image.jpg',
      });
    };

    const img = new Image();
    img.onload = () => {
      try {
        let currentMax = maxWidth;
        let quality = 0.82;
        let outUrl = '';
        let outWidth = img.width;
        let outHeight = img.height;

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          fallbackIfSupported();
          return;
        }

        // Iteratively shrink if needed so even large phone photos fit safely in one request
        for (let attempt = 0; attempt < 4; attempt++) {
          const scale = img.width > currentMax ? currentMax / img.width : 1;
          outWidth = Math.max(1, Math.round(img.width * scale));
          outHeight = Math.max(1, Math.round(img.height * scale));
          canvas.width = outWidth;
          canvas.height = outHeight;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, outWidth, outHeight);
          ctx.drawImage(img, 0, 0, outWidth, outHeight);
          outUrl = canvas.toDataURL('image/jpeg', quality);
          if (outUrl.length <= MAX_SINGLE_IMAGE_BASE64) break;
          currentMax = Math.round(currentMax * 0.78);
          quality = Math.max(0.55, quality - 0.1);
        }

        const commaIdx = outUrl.indexOf(',');
        const dataBase64 = commaIdx >= 0 ? outUrl.slice(commaIdx + 1) : outUrl;
        canvas.toBlob(
          (blob) => {
            resolve({
              mimeType: 'image/jpeg',
              dataBase64,
              blob: blob || file,
              fileName: file.name || 'antidote-image.jpg',
            });
          },
          'image/jpeg',
          quality
        );
      } catch {
        fallbackIfSupported();
      }
    };
    img.onerror = fallbackIfSupported;
    img.src = dataUrl;
  });
}

function buildFriendlyStatusError(status: number, serverMessage?: string): string {
  if (serverMessage && serverMessage.trim()) return serverMessage.trim();
  if (status === 404) {
    return 'مسار خدمة استخراج الترياقات غير متاح حالياً على الخادم (404). يرجى تحديث الخادم أو إعادة المحاولة بعد النشر.';
  }
  if (status === 413) {
    return 'حجم الصور المرفوعة أكبر من الحد المسموح به. جرّب رفع صورة واحدة أو صورتين بدلاً من عدد كبير.';
  }
  if (status === 429) {
    return 'تم تجاوز حد الطلبات المؤقت لخدمة الذكاء الاصطناعي. انتظر قليلاً ثم اضغط «إعادة المحاولة».';
  }
  if (status === 503) {
    return 'خدمة الذكاء الاصطناعي غير متاحة أو مفتاح GEMINI_API_KEY غير مفعّل في إعدادات الخادم حالياً.';
  }
  if (status === 504) {
    return 'انتهت مهلة تحليل الصورة على الخادم. تحقق من الاتصال ثم اضغط «إعادة المحاولة».';
  }
  return `تعذر استخراج الترياقات من الخادم (رمز ${status}). تم الاحتفاظ بالصورة والنص لإعادة المحاولة.`;
}

export async function requestAntidoteAiExtraction(params: {
  rawText: string;
  images: PreparedAntidoteImage[];
  fileName?: string;
}): Promise<AntidoteAiExtractResponse> {
  const trimmedText = params.rawText.trim();
  if (!trimmedText && params.images.length === 0) {
    throw new Error('يرجى لصق نص أو إرفاق/تصوير صورة تحتوي على الأدوية والترياقات.');
  }

  const totalBase64Len = params.images.reduce((sum, im) => sum + (im.dataBase64?.length || 0), 0);
  if (totalBase64Len > MAX_TOTAL_IMAGES_BASE64) {
    throw new Error(
      'حجم الصور المجتمعة كبير جداً للإرسال في طلب واحد. يرجى تقليل عدد الصور إلى صورة أو صورتين واضحتين ثم إعادة المحاولة.'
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
    res = await fetch('/api/ai/extract-antidotes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        fileName: params.fileName || params.images[0]?.fileName || 'نص مضاف يدوياً',
        rawText: trimmedText,
        images: params.images.map((im) => ({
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
        'انتهت مهلة تحليل الصورة (55 ثانية) بسبب بطء الشبكة أو ضغط الخادم. تم الاحتفاظ بالصورة والنص — يمكنك إعادة المحاولة.'
      );
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error(
        'لا يوجد اتصال بالإنترنت حالياً. تم الاحتفاظ بالصورة والنص — أعد المحاولة عند عودة الاتصال.'
      );
    }
    throw new Error(
      'تعذر الاتصال بخادم التحليل الذكي حالياً. تم الاحتفاظ بالصورة والنص — يرجى إعادة المحاولة.'
    );
  }
  clearTimeout(timer);

  if (!res.ok) {
    let serverMessage = '';
    try {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const json = (await res.json()) as { error?: string };
        if (typeof json?.error === 'string') serverMessage = json.error;
      }
    } catch {
      // Fallback to HTTP status message
    }
    throw new Error(buildFriendlyStatusError(res.status, serverMessage));
  }

  let data: AntidoteAiExtractResponse;
  try {
    data = (await res.json()) as AntidoteAiExtractResponse;
  } catch {
    throw new Error(
      'استجابة الخادم غير صالحة (تعذر قراءة بيانات JSON). تم الاحتفاظ بالصورة والنص — يرجى إعادة المحاولة.'
    );
  }

  return data;
}

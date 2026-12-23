import type { AntidoteAiExtractResponse } from '../types/pharmacology';

export interface PreparedAntidoteImage {
  mimeType: string;
  dataBase64: string;
  blob: Blob;
  fileName: string;
}

/**
 * Resizes and compresses an uploaded or camera-captured image into a JPEG payload
 * suitable for both server-side AI extraction and compact offline source storage.
 */
export async function prepareAntidoteImageFile(
  file: File,
  maxWidth = 1480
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

  return new Promise((resolve) => {
    const fallback = () => {
      const commaIdx = dataUrl.indexOf(',');
      resolve({
        mimeType: file.type || 'image/jpeg',
        dataBase64: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
        blob: file,
        fileName: file.name || 'antidote-image.jpg',
      });
    };

    const img = new Image();
    img.onload = () => {
      try {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          fallback();
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        let outUrl = canvas.toDataURL('image/jpeg', 0.84);
        if (outUrl.length > 1_600_000) {
          outUrl = canvas.toDataURL('image/jpeg', 0.7);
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
          outUrl.length > 1_400_000 ? 0.7 : 0.82
        );
      } catch {
        fallback();
      }
    };
    img.onerror = fallback;
    img.src = dataUrl;
  });
}

export async function requestAntidoteAiExtraction(params: {
  rawText: string;
  images: PreparedAntidoteImage[];
  fileName?: string;
}): Promise<AntidoteAiExtractResponse> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error(
      'الاستخراج الذكي يتطلب اتصالاً بالإنترنت. تصفح وبحث وتعديل الترياقات المحفوظة يعمل دون إنترنت.'
    );
  }

  const trimmedText = params.rawText.trim();
  if (!trimmedText && params.images.length === 0) {
    throw new Error('يرجى لصق نص أو إرفاق/تصوير صورة تحتوي على الأدوية والترياقات.');
  }

  const res = await fetch('/api/ai/extract-antidotes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: params.fileName || params.images[0]?.fileName || 'نص مضاف يدوياً',
      rawText: trimmedText,
      images: params.images.map((im) => ({
        mimeType: im.mimeType,
        dataBase64: im.dataBase64,
        label: im.fileName,
      })),
    }),
  });

  if (!res.ok) {
    let message = `تعذر استخراج الترياقات (${res.status}).`;
    try {
      const json = (await res.json()) as { error?: string };
      if (json?.error) message = json.error;
    } catch {
      // Keep default status message
    }
    throw new Error(message);
  }

  return (await res.json()) as AntidoteAiExtractResponse;
}

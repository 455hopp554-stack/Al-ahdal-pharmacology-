import type {
  GpAiExtractedDraft,
  GpSection,
  GpTopic,
} from '../types/pharmacology';
import { extractPdfForAiAnalysis } from './pdfExtractor';

async function fileToResizedJpegBase64(
  file: File,
  maxWidth = 1480
): Promise<{ mimeType: string; dataBase64: string }> {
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
          const commaIdx = dataUrl.indexOf(',');
          resolve({
            mimeType: file.type || 'image/jpeg',
            dataBase64: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
          });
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
        resolve({
          mimeType: 'image/jpeg',
          dataBase64: commaIdx >= 0 ? outUrl.slice(commaIdx + 1) : outUrl,
        });
      } catch {
        const commaIdx = dataUrl.indexOf(',');
        resolve({
          mimeType: file.type || 'image/jpeg',
          dataBase64: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
        });
      }
    };
    img.onerror = () => {
      const commaIdx = dataUrl.indexOf(',');
      resolve({
        mimeType: file.type || 'image/jpeg',
        dataBase64: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
      });
    };
    img.src = dataUrl;
  });
}

export async function analyzeGeneralPharmacologyInput(params: {
  rawText: string;
  files: File[];
  sections: GpSection[];
  topics: GpTopic[];
  targetSectionId?: string | null;
  targetTopicId?: string | null;
  onStatus?: (msg: string) => void;
}): Promise<GpAiExtractedDraft> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('ميزة الاستيراد والتحليل الذكي تتطلب اتصالاً بالإنترنت (تصفح المواضيع المحفوظة يعمل دون إنترنت).');
  }

  let combinedText = params.rawText.trim();
  const pageImages: Array<{ mimeType: string; dataBase64: string; label?: string }> = [];
  let primaryFileName = 'نص مضاف يدوياً';

  for (let i = 0; i < params.files.length; i++) {
    const file = params.files[i];
    if (i === 0 && file.name) {
      primaryFileName = file.name;
    }
    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (isPdf) {
      params.onStatus?.(`جاري استخراج صفحات ملف PDF (${file.name})...`);
      const pdfRes = await extractPdfForAiAnalysis(file, {
        maxPages: 8,
        forceVisionPages: false,
      });
      if (pdfRes.extractedText.trim()) {
        combinedText = combinedText
          ? `${combinedText}\n\n[ملف PDF: ${file.name}]\n${pdfRes.extractedText}`
          : pdfRes.extractedText;
      }
      for (const pImg of pdfRes.pageImages) {
        if (pageImages.length < 6) {
          pageImages.push({
            mimeType: pImg.mimeType,
            dataBase64: pImg.dataBase64,
            label: `${file.name}-p${pImg.pageNumber}`,
          });
        }
      }
    } else if (file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(file.name)) {
      if (pageImages.length < 6) {
        params.onStatus?.(`جاري تجهيز الصورة (${file.name}) للقراءة البصرية...`);
        const encoded = await fileToResizedJpegBase64(file);
        pageImages.push({
          mimeType: encoded.mimeType,
          dataBase64: encoded.dataBase64,
          label: file.name,
        });
      }
    }
  }

  if (!combinedText.trim() && pageImages.length === 0) {
    throw new Error('يرجى إدخال نص تعليمي أو إرفاق صورة صفحة / ملف PDF صالح للتحليل.');
  }

  params.onStatus?.('جاري التحليل واستخراج التراكيب والجداول والمخطط الذهني...');

  const res = await fetch('/api/ai/analyze-general-pharmacology', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: primaryFileName,
      rawText: combinedText,
      images: pageImages,
      existingSections: params.sections.map((s) => ({
        id: s.id,
        titleAr: s.titleAr,
        titleEn: s.titleEn,
      })),
      existingTopics: params.topics.map((t) => ({
        id: t.id,
        sectionId: t.sectionId,
        titleAr: t.titleAr,
        titleEn: t.titleEn,
      })),
      targetSectionId: params.targetSectionId || null,
      targetTopicId: params.targetTopicId || null,
    }),
  });

  if (!res.ok) {
    let errMsg = `فشل التحليل الذكي (${res.status}).`;
    try {
      const errJson = (await res.json()) as { error?: string };
      if (errJson?.error) errMsg = errJson.error;
    } catch {
      // ignore non-json error response
    }
    throw new Error(errMsg);
  }

  const data = (await res.json()) as GpAiExtractedDraft;
  return data;
}

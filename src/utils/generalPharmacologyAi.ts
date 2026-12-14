import type {
  GpAiExternalAddition,
  GpAiExtractedDraft,
  GpBilingualTerm,
  GpComparisonTable,
  GpMindMapColor,
  GpMindMapNode,
  GpReferenceItem,
  GpSection,
  GpTopic,
} from '../types/pharmacology';
import {
  ClientGeminiError,
  createBrowserUuid,
  runGeminiTextJson,
  runGeminiVisionJson,
} from './clientGeminiAi';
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

const VALID_MINDMAP_COLORS = new Set<GpMindMapColor>([
  'sky',
  'emerald',
  'amber',
  'violet',
  'rose',
  'teal',
]);

const VALID_TARGET_BLOCKS = new Set<GpAiExternalAddition['targetBlock']>([
  'definition',
  'mechanism',
  'detailedContent',
  'keyPoints',
  'warnings',
  'clinicalExamples',
]);

function cleanGpText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function normGpLabel(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function ensureSafeRichContent(raw: unknown, maxLen: number): string {
  const txt = cleanGpText(raw, maxLen);
  if (!txt) return '';
  if (/<\/?[a-z][\s\S]*>/i.test(txt)) {
    return txt;
  }
  const paragraphs = txt
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (paragraphs.length === 0) return '';
  return paragraphs
    .map((p) => {
      const escaped = p
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\n/g, '<br>');
      return `<p>${escaped}</p>`;
    })
    .join('');
}

interface RawGpAiResponse {
  matchedSectionId?: unknown;
  suggestedSectionTitleAr?: unknown;
  suggestedSectionTitleEn?: unknown;
  matchedTopicId?: unknown;
  topicTitleAr?: unknown;
  topicTitleEn?: unknown;
  englishTerms?: Array<{
    termAr?: unknown;
    termEn?: unknown;
    note?: unknown;
  }>;
  definitionHtml?: unknown;
  definition?: unknown;
  mechanismHtml?: unknown;
  mechanism?: unknown;
  detailedContentHtml?: unknown;
  detailedContent?: unknown;
  clinicalExamplesHtml?: unknown;
  clinicalExamples?: unknown;
  keyPoints?: unknown[];
  warnings?: unknown[];
  comparisonTables?: Array<{
    title?: unknown;
    headers?: unknown[];
    rows?: unknown[];
  }>;
  mindMapNodes?: Array<{
    id?: unknown;
    parentId?: unknown;
    labelAr?: unknown;
    labelEn?: unknown;
    note?: unknown;
    color?: unknown;
    order?: unknown;
  }>;
  references?: Array<{
    title?: unknown;
    source?: unknown;
    url?: unknown;
    year?: unknown;
  }>;
  unclearSegments?: unknown[];
  externalAdditions?: Array<{
    titleAr?: unknown;
    contentAr?: unknown;
    targetBlock?: unknown;
    reference?: unknown;
  }>;
  sourceSummaryAr?: unknown;
  extractionNotes?: unknown[];
}

function normalizeGpAiDraft(
  raw: RawGpAiResponse | null,
  existingSections: Array<Pick<GpSection, 'id' | 'titleAr' | 'titleEn'>>,
  existingTopics: Array<Pick<GpTopic, 'id' | 'sectionId' | 'titleAr' | 'titleEn'>>,
  forcedSectionId: string | null,
  forcedTopicId: string | null,
  aiMeta: GpAiExtractedDraft['aiMeta']
): GpAiExtractedDraft {
  const sectionById = new Map(existingSections.map((s) => [s.id, s]));
  const topicById = new Map(existingTopics.map((t) => [t.id, t]));

  let matchedSectionId: string | null =
    forcedSectionId && sectionById.has(forcedSectionId)
      ? forcedSectionId
      : typeof raw?.matchedSectionId === 'string' && sectionById.has(raw.matchedSectionId.trim())
        ? raw.matchedSectionId.trim()
        : null;

  const suggestedSectionTitleAr = cleanGpText(raw?.suggestedSectionTitleAr, 200);
  const suggestedSectionTitleEn = cleanGpText(raw?.suggestedSectionTitleEn, 200);

  if (!matchedSectionId && suggestedSectionTitleAr) {
    const targetNorm = normGpLabel(suggestedSectionTitleAr);
    const hit = existingSections.find(
      (s) =>
        normGpLabel(s.titleAr) === targetNorm ||
        (suggestedSectionTitleEn && normGpLabel(s.titleEn) === normGpLabel(suggestedSectionTitleEn))
    );
    if (hit) matchedSectionId = hit.id;
  }

  let matchedTopicId: string | null =
    forcedTopicId && topicById.has(forcedTopicId)
      ? forcedTopicId
      : typeof raw?.matchedTopicId === 'string' && topicById.has(raw.matchedTopicId.trim())
        ? raw.matchedTopicId.trim()
        : null;

  const topicTitleAr = cleanGpText(raw?.topicTitleAr, 240) || 'موضوع مستورد في علم الأدوية العام';
  const topicTitleEn = cleanGpText(raw?.topicTitleEn, 240);

  if (!matchedTopicId) {
    const normAr = normGpLabel(topicTitleAr);
    const normEn = normGpLabel(topicTitleEn);
    const hitTopic = existingTopics.find(
      (t) =>
        (normAr && normGpLabel(t.titleAr) === normAr) ||
        (normEn && normGpLabel(t.titleEn) === normEn)
    );
    if (hitTopic) {
      matchedTopicId = hitTopic.id;
      if (!matchedSectionId && sectionById.has(hitTopic.sectionId)) {
        matchedSectionId = hitTopic.sectionId;
      }
    }
  }

  const englishTerms: GpBilingualTerm[] = (
    Array.isArray(raw?.englishTerms) ? raw!.englishTerms! : []
  )
    .slice(0, 30)
    .map((item) => ({
      id: createBrowserUuid(),
      termAr: cleanGpText(item?.termAr, 160),
      termEn: cleanGpText(item?.termEn, 160),
      note: cleanGpText(item?.note, 280) || undefined,
    }))
    .filter((item) => item.termAr || item.termEn);

  const comparisonTables: GpComparisonTable[] = (
    Array.isArray(raw?.comparisonTables) ? raw!.comparisonTables! : []
  )
    .slice(0, 12)
    .map((tbl, idx) => {
      const headers = (Array.isArray(tbl?.headers) ? tbl!.headers! : [])
        .slice(0, 10)
        .map((h) => cleanGpText(h, 160))
        .filter(Boolean);
      const colCount = Math.max(headers.length, 2);
      const normalizedHeaders =
        headers.length > 0
          ? headers
          : Array.from({ length: colCount }, (_, i) => `العمود ${i + 1}`);
      const rows = (Array.isArray(tbl?.rows) ? tbl!.rows! : [])
        .slice(0, 40)
        .map((r) => {
          const cells = Array.isArray(r) ? r.map((c) => cleanGpText(c, 500)) : [];
          return normalizedHeaders.map((_, cIdx) => cells[cIdx] ?? '');
        })
        .filter((r) => r.some((cell) => cell.trim().length > 0));
      return {
        id: createBrowserUuid(),
        title: cleanGpText(tbl?.title, 200) || `جدول مقارنة ${idx + 1}`,
        headers: normalizedHeaders,
        rows,
      };
    })
    .filter((t) => t.headers.length > 0 && t.rows.length > 0);

  const rawNodes = Array.isArray(raw?.mindMapNodes) ? raw!.mindMapNodes! : [];
  const idMap = new Map<string, string>();
  const preliminaryNodes = rawNodes.slice(0, 60).map((n, idx) => {
    const rawId = cleanGpText(n?.id, 80) || `node_${idx + 1}`;
    const newId = `gp_node_${idx + 1}_${createBrowserUuid().slice(0, 6)}`;
    idMap.set(rawId, newId);
    return {
      rawId,
      newId,
      rawParentId: typeof n?.parentId === 'string' ? n.parentId.trim() : null,
      labelAr: cleanGpText(n?.labelAr, 200),
      labelEn: cleanGpText(n?.labelEn, 200) || undefined,
      note: cleanGpText(n?.note, 400) || undefined,
      color: VALID_MINDMAP_COLORS.has(n?.color as GpMindMapColor)
        ? (n?.color as GpMindMapColor)
        : idx === 0
          ? 'sky'
          : 'teal',
      order: typeof n?.order === 'number' && Number.isFinite(n.order) ? n.order : idx + 1,
    };
  });

  const mindMapNodes: GpMindMapNode[] = preliminaryNodes
    .filter((n) => n.labelAr)
    .map((n, idx) => {
      const mappedParent = n.rawParentId ? idMap.get(n.rawParentId) || null : null;
      return {
        id: n.newId,
        parentId: idx === 0 ? null : mappedParent === n.newId ? null : mappedParent,
        labelAr: n.labelAr,
        labelEn: n.labelEn,
        note: n.note,
        color: n.color,
        order: n.order,
      };
    });

  const keyPoints = (Array.isArray(raw?.keyPoints) ? raw!.keyPoints! : [])
    .slice(0, 25)
    .map((x) => cleanGpText(x, 600))
    .filter(Boolean);

  const warnings = (Array.isArray(raw?.warnings) ? raw!.warnings! : [])
    .slice(0, 20)
    .map((x) => cleanGpText(x, 600))
    .filter(Boolean);

  const references: GpReferenceItem[] = (Array.isArray(raw?.references) ? raw!.references! : [])
    .slice(0, 15)
    .map((r) => ({
      id: createBrowserUuid(),
      title: cleanGpText(r?.title, 240),
      source: cleanGpText(r?.source, 200),
      url: cleanGpText(r?.url, 400) || undefined,
      year: cleanGpText(r?.year, 20) || undefined,
    }))
    .filter((r) => r.title || r.source);

  const unclearSegments = (Array.isArray(raw?.unclearSegments) ? raw!.unclearSegments! : [])
    .slice(0, 20)
    .map((x) => cleanGpText(x, 600))
    .filter(Boolean);

  const externalAdditions: GpAiExternalAddition[] = (
    Array.isArray(raw?.externalAdditions) ? raw!.externalAdditions! : []
  )
    .slice(0, 8)
    .map((ex, idx) => ({
      id: createBrowserUuid(),
      titleAr: cleanGpText(ex?.titleAr, 200) || `توضيح إضافي ${idx + 1}`,
      contentAr: cleanGpText(ex?.contentAr, 2000),
      targetBlock: VALID_TARGET_BLOCKS.has(
        ex?.targetBlock as GpAiExternalAddition['targetBlock']
      )
        ? (ex?.targetBlock as GpAiExternalAddition['targetBlock'])
        : 'detailedContent',
      reference: cleanGpText(ex?.reference, 240) || 'مرجع علمي قياسي في علم الأدوية العام',
    }))
    .filter((ex) => ex.contentAr);

  const extractionNotes = (Array.isArray(raw?.extractionNotes) ? raw!.extractionNotes! : [])
    .slice(0, 15)
    .map((x) => cleanGpText(x, 400))
    .filter(Boolean);

  return {
    matchedSectionId,
    suggestedSectionTitleAr:
      suggestedSectionTitleAr ||
      (matchedSectionId ? sectionById.get(matchedSectionId)?.titleAr || '' : 'موضوعات مضافة'),
    suggestedSectionTitleEn,
    matchedTopicId,
    topicTitleAr,
    topicTitleEn,
    englishTerms,
    definitionHtml: ensureSafeRichContent(raw?.definitionHtml ?? raw?.definition, 8000),
    mechanismHtml: ensureSafeRichContent(raw?.mechanismHtml ?? raw?.mechanism, 12_000),
    detailedContentHtml: ensureSafeRichContent(
      raw?.detailedContentHtml ?? raw?.detailedContent,
      36_000
    ),
    clinicalExamplesHtml: ensureSafeRichContent(
      raw?.clinicalExamplesHtml ?? raw?.clinicalExamples,
      10_000
    ),
    keyPoints,
    warnings,
    comparisonTables,
    mindMapNodes,
    references,
    unclearSegments,
    externalAdditions,
    sourceSummaryAr:
      cleanGpText(raw?.sourceSummaryAr, 800) ||
      `تم استخلاص المحتوى العلمي للموضوع: ${topicTitleAr}`,
    extractionNotes,
    aiMeta,
  };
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
    throw new Error(
      'ميزة الاستيراد والتحليل الذكي تتطلب اتصالاً بالإنترنت (تصفح المواضيع المحفوظة يعمل دون إنترنت).'
    );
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

  const boundedText = cleanGpText(combinedText, 42_000);
  if (!boundedText && pageImages.length === 0) {
    throw new Error('يرجى إدخال نص تعليمي أو إرفاق صورة صفحة / ملف PDF صالح للتحليل.');
  }

  params.onStatus?.('جاري التحليل مباشرة عبر Gemini 2.5 Flash واستخراج التراكيب والجداول...');

  const existingSections = params.sections.slice(0, 80);
  const existingTopics = params.topics.slice(0, 200);

  const sectionLines =
    existingSections.length > 0
      ? existingSections
          .map((s) => `- id="${s.id}" | titleAr="${s.titleAr}" | titleEn="${s.titleEn}"`)
          .join('\n')
      : 'None yet.';

  const topicLines =
    existingTopics.length > 0
      ? existingTopics
          .slice(0, 120)
          .map(
            (t) =>
              `- id="${t.id}" | sectionId="${t.sectionId}" | titleAr="${t.titleAr}" | titleEn="${t.titleEn}"`
          )
          .join('\n')
      : 'None yet.';

  const prompt = `
You are a senior professor of General & Clinical Pharmacology and medical textbook archivist.
Your task is to analyze the provided medical textbook page(s), PDF extract, handwritten/printed lecture notes, comparison table(s), or diagram image(s) and convert them into a structured General Pharmacology (المقدمة الدوائية العامة) educational entry.

STRICT FIDELITY & ANTI-HALLUCINATION RULES:
1. SOURCE FIDELITY (HIGHEST PRIORITY):
   - Extract ALL scientific content present in the source accurately without deleting concepts, formulas, examples, or steps.
   - Preserve original sequence, subheadings, lists, and educational hierarchy.
   - Write all explanations, headings, definitions, and notes in clear, accurate MEDICAL ARABIC, keeping key English pharmacology terms in parentheses, e.g. "الحرائك الدوائية (Pharmacokinetics)" or "نصف العمر (Half-life, t½)".
2. TABLES & DIAGRAMS:
   - If the source contains ANY comparison table or matrix, convert every row and column accurately into "comparisonTables" ({ title, headers, rows }).
   - If the source contains a diagram, flowchart, mechanism cascade, or mind map, convert it into an ordered hierarchical tree in "mindMapNodes" ({ id, parentId, labelAr, labelEn, note, color, order }). Ensure node #1 is the central root (parentId: null).
3. UNCLEAR / ILLEGIBLE SEGMENTS (NO GUESSING):
   - If ANY word, number, equation, drug name, or diagram label is blurry, cropped, smudged, or ambiguous in an image or garbled text, DO NOT guess or invent it!
   - Put the exact unclear snippet or description (and page/location if clear) into "unclearSegments" as a string array so the user sees it clearly highlighted for manual review.
4. SEPARATE AI SUPPLEMENTARY NOTES (DO NOT MIX WITH SOURCE):
   - Do NOT mix outside textbook facts or extra clinical commentary into "definitionHtml", "mechanismHtml", "detailedContentHtml", "keyPoints", "warnings", or "clinicalExamplesHtml". Those fields MUST reflect ONLY the provided source!
   - If you identify helpful brief supplementary clarifications or standard pharmacological context that is NOT explicitly in the source, place them ONLY in "externalAdditions" with an explicit "reference" string (e.g., "Goodman & Gilman / Katzung Basic & Clinical Pharmacology"). Keep externalAdditions concise (0 to 3 items) and leave empty [] if the source is complete on its own.
5. SECTION & TOPIC MATCHING:
   - Match against EXISTING SECTIONS and EXISTING TOPICS below if closely aligned; otherwise set matchedSectionId/matchedTopicId to null and provide "suggestedSectionTitleAr" / "suggestedSectionTitleEn".
   ${params.targetSectionId ? `- User pre-selected targetSectionId="${params.targetSectionId}" (prefer matching this unless clearly unrelated).` : ''}
   ${params.targetTopicId ? `- User pre-selected targetTopicId="${params.targetTopicId}" (updating/expanding this topic if applicable).` : ''}

EXISTING SECTIONS:
${sectionLines}

EXISTING TOPICS:
${topicLines}

${
  boundedText
    ? `SOURCE TEXT (${primaryFileName}):\n"""\n${boundedText}\n"""`
    : `Analyze all attached page image(s) carefully from "${primaryFileName}" using high-precision medical OCR.`
}

Output ONLY a single valid JSON object matching this exact schema:
{
  "matchedSectionId": "existing section id or null",
  "suggestedSectionTitleAr": "عنوان القسم المقترح بالعربية",
  "suggestedSectionTitleEn": "Suggested Section English Title",
  "matchedTopicId": "existing topic id or null",
  "topicTitleAr": "عنوان الموضوع بالعربية الطبية",
  "topicTitleEn": "English Topic Title",
  "englishTerms": [
    { "termAr": "المصطلح العربي", "termEn": "English Scientific Term", "note": "توضيح مختصر اختياري" }
  ],
  "definitionHtml": "<p>التعريف الدوائي المستخرج من المصدر (أو نص فارغ إن لم يوجد في المصدر)</p>",
  "mechanismHtml": "<p>الآلية أو المبدأ الفسيولوجي/الدوائي المستخرج من المصدر (أو فارغ إن لم يوجد)</p>",
  "detailedContentHtml": "<h4>عنوان فرعي</h4><p>الشرح التفصيلي الكامل محافظاً على التسلسل والتفاصيل من المصدر دون حذف</p><ul><li>نقطة تفصيلية</li></ul>",
  "clinicalExamplesHtml": "<p>الأمثلة السريرية المذكورة في المصدر (أو فارغ)</p>",
  "keyPoints": ["نقطة مراجعة مركزة مستخلصة من المصدر"],
  "warnings": ["تحذير أو خطأ شائع مذكور في المصدر"],
  "comparisonTables": [
    {
      "title": "عنوان الجدول",
      "headers": ["العمود 1", "العمود 2"],
      "rows": [["قيمة 1", "قيمة 2"]]
    }
  ],
  "mindMapNodes": [
    { "id": "n1", "parentId": null, "labelAr": "العنوان المركزي", "labelEn": "Root Topic", "note": "", "color": "sky", "order": 1 },
    { "id": "n2", "parentId": "n1", "labelAr": "فرع رئيسي", "labelEn": "Branch", "note": "شرح موجز", "color": "emerald", "order": 2 }
  ],
  "references": [
    { "title": "اسم المرجع أو الفصل إن ذُكر في المصدر", "source": "الكتاب أو الجهة", "year": "" }
  ],
  "unclearSegments": ["أي عبارة أو معادلة أو جزء غير واضح في الصورة أو النص تم رصده دون تخمين"],
  "externalAdditions": [
    {
      "titleAr": "إضافة علمية مساعدة (منفصلة عن المصدر)",
      "contentAr": "شرح مساعد موثق خارج المصدر الأصلي",
      "targetBlock": "detailedContent",
      "reference": "اسم المرجع العلمي الدوائي"
    }
  ],
  "sourceSummaryAr": "ملخص عربي موجز لمحتوى الصفحات أو النص المستورد",
  "extractionNotes": ["ملاحظة تنظيمية حول الجداول أو المخططات أو أجزاء المصدر"]
}
`.trim();

  const systemPrompt =
    'You are an authoritative General Pharmacology medical educator and high-accuracy OCR archivist. Output strictly valid JSON matching the exact schema. Never fabricate blurry values; isolate unclear text in unclearSegments and keep any external clarifications strictly in externalAdditions.';

  try {
    const res =
      pageImages.length > 0
        ? await runGeminiVisionJson<RawGpAiResponse>({
            images: pageImages.map((im) => ({
              mimeType: im.mimeType || 'image/jpeg',
              dataBase64: im.dataBase64,
            })),
            systemPrompt,
            userPrompt: prompt,
            timeoutMs: 60_000,
            operationName: 'analyzeGeneralPharmacologyVision',
          })
        : await runGeminiTextJson<RawGpAiResponse>({
            systemPrompt,
            userPrompt: prompt,
            timeoutMs: 48_000,
            operationName: 'analyzeGeneralPharmacologyText',
          });

    return normalizeGpAiDraft(
      res.data,
      existingSections,
      existingTopics,
      params.targetSectionId || null,
      params.targetTopicId || null,
      {
        providerId: res.meta.providerId,
        providerName: res.meta.providerName,
        modelId: res.meta.modelId,
        latencyMs: res.meta.latencyMs,
        failoverOccurred: res.meta.failoverOccurred,
        failoverNoteAr: res.meta.failoverNoteAr,
      }
    );
  } catch (err) {
    if (err instanceof ClientGeminiError) {
      throw new Error(`${err.message}\n\n${err.technicalDetails}`);
    }
    throw err;
  }
}

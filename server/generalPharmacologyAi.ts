import crypto from 'crypto';
import type { GoogleGenAI } from '@google/genai';
import {
  routeFreeAiTextJson,
  routeFreeAiVisionJson,
  type AiEnginePreference,
  type AiExecutionMeta,
} from './freeAiRouter.ts';
import type { DocumentPageImageInput } from './smartImportAndCompletion.ts';

export interface GpExistingSectionRef {
  id: string;
  titleAr: string;
  titleEn: string;
}

export interface GpExistingTopicRef {
  id: string;
  sectionId: string;
  titleAr: string;
  titleEn: string;
}

export interface GpAiBilingualTerm {
  id: string;
  termAr: string;
  termEn: string;
  note?: string;
}

export interface GpAiComparisonTable {
  id: string;
  title: string;
  headers: string[];
  rows: string[][];
}

export type GpAiMindMapColor = 'sky' | 'emerald' | 'amber' | 'violet' | 'rose' | 'teal';

export interface GpAiMindMapNode {
  id: string;
  parentId: string | null;
  labelAr: string;
  labelEn?: string;
  note?: string;
  color?: GpAiMindMapColor;
  order: number;
}

export interface GpAiReferenceItem {
  id: string;
  title: string;
  source: string;
  url?: string;
  year?: string;
}

export interface GpAiExternalAdditionOutput {
  id: string;
  titleAr: string;
  contentAr: string;
  targetBlock:
    | 'definition'
    | 'mechanism'
    | 'detailedContent'
    | 'keyPoints'
    | 'warnings'
    | 'clinicalExamples';
  reference: string;
}

export interface GpAiExtractedDraftOutput {
  matchedSectionId: string | null;
  suggestedSectionTitleAr: string;
  suggestedSectionTitleEn: string;
  matchedTopicId: string | null;
  topicTitleAr: string;
  topicTitleEn: string;
  englishTerms: GpAiBilingualTerm[];
  definitionHtml: string;
  mechanismHtml: string;
  detailedContentHtml: string;
  clinicalExamplesHtml: string;
  keyPoints: string[];
  warnings: string[];
  comparisonTables: GpAiComparisonTable[];
  mindMapNodes: GpAiMindMapNode[];
  references: GpAiReferenceItem[];
  unclearSegments: string[];
  externalAdditions: GpAiExternalAdditionOutput[];
  sourceSummaryAr: string;
  extractionNotes: string[];
  aiMeta?: {
    providerId?: string;
    providerName?: string;
    modelId?: string;
    latencyMs?: number;
    failoverOccurred?: boolean;
    failoverNoteAr?: string;
  } | null;
}

const VALID_MINDMAP_COLORS = new Set<GpAiMindMapColor>([
  'sky',
  'emerald',
  'amber',
  'violet',
  'rose',
  'teal',
]);

const VALID_TARGET_BLOCKS = new Set<GpAiExternalAdditionOutput['targetBlock']>([
  'definition',
  'mechanism',
  'detailedContent',
  'keyPoints',
  'warnings',
  'clinicalExamples',
]);

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function normLabel(raw: string): string {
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
  const txt = cleanText(raw, maxLen);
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

export async function analyzeGeneralPharmacologySource(params: {
  fileName?: string;
  rawText?: string;
  images?: DocumentPageImageInput[];
  existingSections?: GpExistingSectionRef[];
  existingTopics?: GpExistingTopicRef[];
  targetSectionId?: string | null;
  targetTopicId?: string | null;
  enginePreference?: AiEnginePreference;
  preferredModelId?: string | 'auto';
}): Promise<GpAiExtractedDraftOutput> {
  const images = (params.images || [])
    .filter((img) => img && typeof img.dataBase64 === 'string' && img.dataBase64.length > 20)
    .slice(0, 6);
  const rawText = cleanText(params.rawText || '', 42_000);

  if (!rawText && images.length === 0) {
    throw new Error('يرجى إدخال نص تعليمي أو رفع صورة صفحة كتاب أو ملف PDF للتحليل.');
  }

  const existingSections = (params.existingSections || []).slice(0, 80);
  const existingTopics = (params.existingTopics || []).slice(0, 200);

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
  rawText
    ? `SOURCE TEXT (${params.fileName || 'pasted text'}):\n"""\n${rawText}\n"""`
    : `Analyze all attached page image(s) carefully from "${params.fileName || 'uploaded pages'}" using high-precision medical OCR.`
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

  let rawParsed: RawGpAiResponse | null = null;
  let aiMeta: AiExecutionMeta | null = null;

  if (images.length > 0) {
    const routed = await routeFreeAiVisionJson<RawGpAiResponse>({
      images: images.map((im, idx) => ({
        mimeType: im.mimeType || 'image/jpeg',
        dataBase64: im.dataBase64,
        label: im.label || `page-${idx + 1}`,
      })),
      systemPrompt,
      userPrompt: prompt,
      enginePreference: params.enginePreference,
      taskComplexity: 'complex',
      preferredModelId: params.preferredModelId,
      geminiCaller: async (geminiClient: GoogleGenAI, modelId: string) => {
        const parts = [
          ...images.map((im) => ({
            inlineData: {
              mimeType: im.mimeType || 'image/jpeg',
              data: im.dataBase64,
            },
          })),
          { text: prompt },
        ];
        const response = await geminiClient.models.generateContent({
          model: modelId,
          contents: parts,
          config: {
            responseMimeType: 'application/json',
          },
        });
        return response.text;
      },
      timeoutMs: 55_000,
    });
    rawParsed = routed.data;
    aiMeta = routed.meta;
  } else {
    const routed = await routeFreeAiTextJson<RawGpAiResponse>({
      systemPrompt,
      userPrompt: prompt,
      enginePreference: params.enginePreference,
      taskComplexity: 'complex',
      preferredModelId: params.preferredModelId,
      geminiCaller: async (geminiClient: GoogleGenAI, modelId: string) => {
        const response = await geminiClient.models.generateContent({
          model: modelId,
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
          },
        });
        return response.text;
      },
      timeoutMs: 42_000,
    });
    rawParsed = routed.data;
    aiMeta = routed.meta;
  }

  return normalizeGpAiDraft(
    rawParsed,
    existingSections,
    existingTopics,
    params.targetSectionId || null,
    params.targetTopicId || null,
    aiMeta
  );
}

function normalizeGpAiDraft(
  raw: RawGpAiResponse | null,
  existingSections: GpExistingSectionRef[],
  existingTopics: GpExistingTopicRef[],
  forcedSectionId: string | null,
  forcedTopicId: string | null,
  aiMeta: AiExecutionMeta | null
): GpAiExtractedDraftOutput {
  const sectionById = new Map(existingSections.map((s) => [s.id, s]));
  const topicById = new Map(existingTopics.map((t) => [t.id, t]));

  let matchedSectionId: string | null =
    forcedSectionId && sectionById.has(forcedSectionId)
      ? forcedSectionId
      : typeof raw?.matchedSectionId === 'string' && sectionById.has(raw.matchedSectionId.trim())
        ? raw.matchedSectionId.trim()
        : null;

  const suggestedSectionTitleAr = cleanText(raw?.suggestedSectionTitleAr, 200);
  const suggestedSectionTitleEn = cleanText(raw?.suggestedSectionTitleEn, 200);

  if (!matchedSectionId && suggestedSectionTitleAr) {
    const targetNorm = normLabel(suggestedSectionTitleAr);
    const hit = existingSections.find(
      (s) => normLabel(s.titleAr) === targetNorm || (suggestedSectionTitleEn && normLabel(s.titleEn) === normLabel(suggestedSectionTitleEn))
    );
    if (hit) matchedSectionId = hit.id;
  }

  let matchedTopicId: string | null =
    forcedTopicId && topicById.has(forcedTopicId)
      ? forcedTopicId
      : typeof raw?.matchedTopicId === 'string' && topicById.has(raw.matchedTopicId.trim())
        ? raw.matchedTopicId.trim()
        : null;

  const topicTitleAr = cleanText(raw?.topicTitleAr, 240) || 'موضوع مستورد في علم الأدوية العام';
  const topicTitleEn = cleanText(raw?.topicTitleEn, 240);

  if (!matchedTopicId) {
    const normAr = normLabel(topicTitleAr);
    const normEn = normLabel(topicTitleEn);
    const hitTopic = existingTopics.find(
      (t) => (normAr && normLabel(t.titleAr) === normAr) || (normEn && normLabel(t.titleEn) === normEn)
    );
    if (hitTopic) {
      matchedTopicId = hitTopic.id;
      if (!matchedSectionId && sectionById.has(hitTopic.sectionId)) {
        matchedSectionId = hitTopic.sectionId;
      }
    }
  }

  const englishTerms: GpAiBilingualTerm[] = (Array.isArray(raw?.englishTerms) ? raw!.englishTerms! : [])
    .slice(0, 30)
    .map((item) => ({
      id: crypto.randomUUID(),
      termAr: cleanText(item?.termAr, 160),
      termEn: cleanText(item?.termEn, 160),
      note: cleanText(item?.note, 280) || undefined,
    }))
    .filter((item) => item.termAr || item.termEn);

  const comparisonTables: GpAiComparisonTable[] = (
    Array.isArray(raw?.comparisonTables) ? raw!.comparisonTables! : []
  )
    .slice(0, 12)
    .map((tbl, idx) => {
      const headers = (Array.isArray(tbl?.headers) ? tbl!.headers! : [])
        .slice(0, 10)
        .map((h) => cleanText(h, 160))
        .filter(Boolean);
      const colCount = Math.max(headers.length, 2);
      const normalizedHeaders =
        headers.length > 0
          ? headers
          : Array.from({ length: colCount }, (_, i) => `العمود ${i + 1}`);
      const rows = (Array.isArray(tbl?.rows) ? tbl!.rows! : [])
        .slice(0, 40)
        .map((r) => {
          const cells = Array.isArray(r) ? r.map((c) => cleanText(c, 500)) : [];
          return normalizedHeaders.map((_, cIdx) => cells[cIdx] ?? '');
        })
        .filter((r) => r.some((cell) => cell.trim().length > 0));
      return {
        id: crypto.randomUUID(),
        title: cleanText(tbl?.title, 200) || `جدول مقارنة ${idx + 1}`,
        headers: normalizedHeaders,
        rows,
      };
    })
    .filter((t) => t.headers.length > 0 && t.rows.length > 0);

  const rawNodes = Array.isArray(raw?.mindMapNodes) ? raw!.mindMapNodes! : [];
  const idMap = new Map<string, string>();
  const preliminaryNodes = rawNodes.slice(0, 60).map((n, idx) => {
    const rawId = cleanText(n?.id, 80) || `node_${idx + 1}`;
    const newId = `gp_node_${idx + 1}_${crypto.randomUUID().slice(0, 6)}`;
    idMap.set(rawId, newId);
    return {
      rawId,
      newId,
      rawParentId: typeof n?.parentId === 'string' ? n.parentId.trim() : null,
      labelAr: cleanText(n?.labelAr, 200),
      labelEn: cleanText(n?.labelEn, 200) || undefined,
      note: cleanText(n?.note, 400) || undefined,
      color: VALID_MINDMAP_COLORS.has(n?.color as GpAiMindMapColor)
        ? (n?.color as GpAiMindMapColor)
        : (idx === 0 ? 'sky' : 'teal'),
      order: typeof n?.order === 'number' && Number.isFinite(n.order) ? n.order : idx + 1,
    };
  });

  const mindMapNodes: GpAiMindMapNode[] = preliminaryNodes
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
    .map((x) => cleanText(x, 600))
    .filter(Boolean);

  const warnings = (Array.isArray(raw?.warnings) ? raw!.warnings! : [])
    .slice(0, 20)
    .map((x) => cleanText(x, 600))
    .filter(Boolean);

  const references: GpAiReferenceItem[] = (Array.isArray(raw?.references) ? raw!.references! : [])
    .slice(0, 15)
    .map((r) => ({
      id: crypto.randomUUID(),
      title: cleanText(r?.title, 240),
      source: cleanText(r?.source, 200),
      url: cleanText(r?.url, 400) || undefined,
      year: cleanText(r?.year, 20) || undefined,
    }))
    .filter((r) => r.title || r.source);

  const unclearSegments = (Array.isArray(raw?.unclearSegments) ? raw!.unclearSegments! : [])
    .slice(0, 20)
    .map((x) => cleanText(x, 600))
    .filter(Boolean);

  const externalAdditions: GpAiExternalAdditionOutput[] = (
    Array.isArray(raw?.externalAdditions) ? raw!.externalAdditions! : []
  )
    .slice(0, 8)
    .map((ex, idx) => ({
      id: crypto.randomUUID(),
      titleAr: cleanText(ex?.titleAr, 200) || `توضيح إضافي ${idx + 1}`,
      contentAr: cleanText(ex?.contentAr, 2000),
      targetBlock: VALID_TARGET_BLOCKS.has(
        ex?.targetBlock as GpAiExternalAdditionOutput['targetBlock']
      )
        ? (ex?.targetBlock as GpAiExternalAdditionOutput['targetBlock'])
        : 'detailedContent',
      reference: cleanText(ex?.reference, 240) || 'مرجع علمي قياسي في علم الأدوية العام',
    }))
    .filter((ex) => ex.contentAr);

  const extractionNotes = (Array.isArray(raw?.extractionNotes) ? raw!.extractionNotes! : [])
    .slice(0, 15)
    .map((x) => cleanText(x, 400))
    .filter(Boolean);

  return {
    matchedSectionId,
    suggestedSectionTitleAr:
      suggestedSectionTitleAr || (matchedSectionId ? sectionById.get(matchedSectionId)?.titleAr || '' : 'موضوعات مضافة'),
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
      cleanText(raw?.sourceSummaryAr, 800) ||
      `تم استخلاص المحتوى العلمي للموضوع: ${topicTitleAr}`,
    extractionNotes,
    aiMeta: aiMeta
      ? {
          providerId: aiMeta.providerId,
          providerName: aiMeta.providerName,
          modelId: aiMeta.modelId,
          latencyMs: aiMeta.latencyMs,
          failoverOccurred: aiMeta.failoverOccurred,
          failoverNoteAr: aiMeta.failoverNoteAr,
        }
      : null,
  };
}

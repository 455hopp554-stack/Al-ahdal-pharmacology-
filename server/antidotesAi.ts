import type { GoogleGenAI } from '@google/genai';
import {
  routeFreeAiTextJson,
  routeFreeAiVisionJson,
  type AiEnginePreference,
} from './freeAiRouter.ts';

export interface AntidoteImageInput {
  mimeType: string;
  dataBase64: string;
  label?: string;
}

export interface AntidoteAiExtractedItem {
  drugName: string;
  antidoteName: string;
  confidence: 'high' | 'medium' | 'low';
  isSupportiveOnly: boolean;
  needsReview: boolean;
  reviewReason: string;
  sourceExcerpt: string;
}

export interface AntidoteAiExtractResponse {
  items: AntidoteAiExtractedItem[];
  sourceSummaryAr: string;
  warnings: string[];
  modelUsed: string;
}

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const ARABIC_DIACRITIC_RE = /[\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const SUPPORTIVE_ONLY_RE =
  /\b(?:supportive(?:\s+care|\s+treatment|\s+therapy)?|symptomatic(?:\s+care|\s+treatment)?|iv\s+fluids?|airway\s+management|mechanical\s+ventilation|oxygen\s+therapy|monitoring\s+only|gastric\s+lavage|no\s+specific\s+antidote|none|unknown)\b|(?:علاج\s*داعم|رعاية\s*داعمة|علاج\s*عرضي|سوائل\s*وريدية|تأمين\s*مجرى\s*الهواء|أكسجين\s*فقط|مراقبة\s*فقط|لا\s*يوجد\s*ترياق\s*محدد|غير\s*معروف|غسيل\s*معدة)/i;
const MISSING_ANTIDOTE_RE =
  /^(?:|—|-|\?|n\/a|na|none|unknown|not\s*specified|غير\s*محدد|غير\s*معروف|لا\s*يوجد)$/i;

/**
 * Pure server-side normalization (kept inside server/ with zero imports from src/
 * so native Node 22 ESM and Vercel serverless bundles never fail with ERR_MODULE_NOT_FOUND).
 */
function normalizeServerText(input: string): string {
  return String(input || '')
    .replace(ARABIC_DIACRITIC_RE, '')
    .replace(/\u0640/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[ىئ]/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeImageInput(raw: AntidoteImageInput): {
  mimeType: string;
  dataBase64: string;
  label?: string;
} | null {
  if (!raw || typeof raw.dataBase64 !== 'string') return null;

  let dataBase64 = raw.dataBase64.trim();
  let mimeType = typeof raw.mimeType === 'string' ? raw.mimeType.trim().toLowerCase().split(';')[0] : '';

  // Strip accidental data URL prefix (e.g. "data:image/jpeg;base64,...")
  const dataUrlMatch = dataBase64.match(/^data:([^;]+);base64,(.+)$/s);
  if (dataUrlMatch) {
    if (!mimeType) mimeType = dataUrlMatch[1].trim().toLowerCase();
    dataBase64 = dataUrlMatch[2].trim();
  }

  // Strip whitespace inside base64 payload
  dataBase64 = dataBase64.replace(/\s+/g, '');
  if (dataBase64.length < 32) return null;

  if (mimeType === 'image/jpg' || mimeType === 'image/pjpeg' || !mimeType) {
    mimeType = 'image/jpeg';
  }
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return null;
  }

  return {
    mimeType,
    dataBase64,
    label: typeof raw.label === 'string' ? raw.label.trim().slice(0, 100) : undefined,
  };
}

/**
 * Pure server-side clinical safety sanitizer mirroring src/utils/antidoteMatcher.ts rules.
 * Never guesses missing antidotes; never accepts supportive-only care as a specific antidote.
 */
function sanitizeServerAntidoteItems(rawItems: unknown): AntidoteAiExtractedItem[] {
  if (!Array.isArray(rawItems)) return [];
  const out: AntidoteAiExtractedItem[] = [];
  const seenKeys = new Set<string>();

  for (const raw of rawItems.slice(0, 80)) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const drugName = typeof obj.drugName === 'string' ? obj.drugName.trim().slice(0, 220) : '';
    const rawAntidote =
      typeof obj.antidoteName === 'string' ? obj.antidoteName.trim().slice(0, 260) : '';
    const sourceExcerpt =
      typeof obj.sourceExcerpt === 'string' ? obj.sourceExcerpt.trim().slice(0, 500) : '';
    const rawReason =
      typeof obj.reviewReason === 'string' ? obj.reviewReason.trim().slice(0, 300) : '';

    if (!drugName && !rawAntidote) continue;

    const dedupeKey = `${normalizeServerText(drugName)}||${normalizeServerText(rawAntidote)}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const confidence: 'high' | 'medium' | 'low' =
      obj.confidence === 'high' || obj.confidence === 'medium' || obj.confidence === 'low'
        ? obj.confidence
        : 'low';

    const missingAntidote = !rawAntidote || MISSING_ANTIDOTE_RE.test(rawAntidote);
    const isSupportiveOnly =
      Boolean(obj.isSupportiveOnly) ||
      (rawAntidote.length > 0 && SUPPORTIVE_ONLY_RE.test(rawAntidote));

    let needsReview = Boolean(obj.needsReview) || confidence !== 'high';
    const reasons: string[] = [];
    if (rawReason) reasons.push(rawReason);

    if (!drugName) {
      needsReview = true;
      if (!reasons.some((r) => r.includes('الدواء'))) {
        reasons.push('اسم الدواء غير واضح في المصدر ويحتاج مراجعة يدوية.');
      }
    }
    if (missingAntidote) {
      needsReview = true;
      if (!reasons.some((r) => r.includes('ترياق') || r.includes('مفقود'))) {
        reasons.push('لم يظهر ترياق محدد في المصدر — لم يتم التخمين ويجب المراجعة.');
      }
    }
    if (isSupportiveOnly) {
      needsReview = true;
      if (!reasons.some((r) => r.includes('داعم'))) {
        reasons.push('العبارة تشير إلى علاج داعم/عرضي وليس ترياقاً نوعياً محدداً.');
      }
    }
    if (confidence === 'low' && reasons.length === 0) {
      reasons.push('جودة القراءة أو وضوح العلاقة منخفض — يرجى التحقق قبل الحفظ.');
    }

    out.push({
      drugName,
      antidoteName: missingAntidote ? '' : rawAntidote,
      confidence,
      isSupportiveOnly,
      needsReview,
      reviewReason: reasons.join(' • '),
      sourceExcerpt,
    });
  }

  return out;
}

const ANTIDOTE_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          drugName: { type: 'string' },
          antidoteName: { type: 'string' },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
          isSupportiveOnly: { type: 'boolean' },
          needsReview: { type: 'boolean' },
          reviewReason: { type: 'string' },
          sourceExcerpt: { type: 'string' },
        },
        required: [
          'drugName',
          'antidoteName',
          'confidence',
          'isSupportiveOnly',
          'needsReview',
          'reviewReason',
          'sourceExcerpt',
        ],
      },
    },
    sourceSummaryAr: { type: 'string' },
    warnings: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: ['items', 'sourceSummaryAr', 'warnings'],
} as const;

const SYSTEM_INSTRUCTION = `You are a strict clinical toxicology & pharmacology data extractor.
Extract drug-to-antidote pairs from the supplied text and/or image(s) with zero hallucination.

ABSOLUTE SAFETY RULES:
1. Extract ONLY pairs that are explicitly present in the source image or text. Never invent, recall, or guess an antidote that is not written in the source!
2. Maintain exact row-to-row pairing between each drug and its corresponding antidote in the source table, list, or paragraph.
3. If a drug appears in the source WITHOUT a clear specific antidote, set "antidoteName": "", "needsReview": true, "confidence": "low", and explain in Arabic inside "reviewReason".
4. NEVER confuse supportive or symptomatic poisoning management (e.g., IV fluids, airway management, mechanical ventilation, oxygen, monitoring, gastric lavage, generic charcoal without specific indication) with a specific antidote. If the source only mentions supportive care for a drug, set "isSupportiveOnly": true, "needsReview": true, and write a clear Arabic warning in "reviewReason".
5. If a drug name or antidote name is blurry, handwritten ambiguously, cropped, partially obscured, or uncertain in an image, set "needsReview": true and "confidence": "low" (or "medium"), preserving the best literal reading without guessing missing characters, and state the ambiguity in Arabic in "reviewReason".
6. If one drug has multiple specific antidotes listed in the source, emit a separate item row for each (drugName, antidoteName) pair.
7. Preserve the drug and antidote names accurately in their original language (Arabic or English as written; do not omit scientific English names if present).
8. Output strictly valid JSON matching the required schema.`;

interface RawAntidoteAiPayload {
  items?: unknown;
  sourceSummaryAr?: unknown;
  warnings?: unknown;
}

export async function extractAntidotesFromSource(params: {
  rawText?: string;
  images?: AntidoteImageInput[];
  fileName?: string;
  enginePreference?: AiEnginePreference;
  preferredModelId?: string | 'auto';
}): Promise<AntidoteAiExtractResponse> {
  const rawText = typeof params.rawText === 'string' ? params.rawText.trim().slice(0, 30_000) : '';
  const rawImages = Array.isArray(params.images) ? params.images.slice(0, 4) : [];
  const validImages = rawImages
    .map(normalizeImageInput)
    .filter((im): im is NonNullable<typeof im> => Boolean(im));

  if (rawImages.length > 0 && validImages.length === 0 && !rawText) {
    throw Object.assign(
      new Error('400 INVALID_ARGUMENT: صيغة الصورة المرفقة غير مدعومة. يرجى استخدام صورة JPG أو PNG أو WebP.'),
      { code: 'AI_INVALID_ARGUMENT', statusCode: 400 }
    );
  }

  if (!rawText && validImages.length === 0) {
    throw Object.assign(
      new Error('يرجى لصق نص أو إرفاق صورة واضحة تحتوي على أسماء الأدوية والترياقات.'),
      { code: 'EMPTY_ANTIDOTE_SOURCE', statusCode: 400 }
    );
  }

  const userPrompt = [
    'Extract all explicit (drug -> specific antidote) pairs from the provided source.',
    params.fileName ? `Source label: ${params.fileName.slice(0, 120)}` : '',
    rawText
      ? `SOURCE TEXT:\n"""\n${rawText}\n"""`
      : 'Analyze the attached image(s) carefully using high-accuracy OCR. Flag any blurry, handwritten ambiguous, or uncertain row with needsReview=true.',
    'Remember: keep exact pairing between each drug and its corresponding antidote, NEVER guess missing antidotes, and NEVER treat supportive-only treatment as a specific antidote.',
  ]
    .filter(Boolean)
    .join('\n\n');

  let rawData: RawAntidoteAiPayload | null = null;
  let modelUsed = 'gemini';

  const runInteraction = async (
    geminiClient: GoogleGenAI,
    modelId: string,
    includeImages: boolean
  ): Promise<string | undefined> => {
    const contentBlocks: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; mime_type: string; data: string }
    > = [];
    if (includeImages) {
      for (const img of validImages) {
        contentBlocks.push({
          type: 'image',
          mime_type: img.mimeType,
          data: img.dataBase64,
        });
      }
    }
    contentBlocks.push({ type: 'text', text: userPrompt });

    const interaction = await geminiClient.interactions.create({
      model: modelId,
      store: false,
      system_instruction: SYSTEM_INSTRUCTION,
      input: contentBlocks,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: ANTIDOTE_RESPONSE_SCHEMA,
      },
    });
    return interaction.output_text;
  };

  if (validImages.length > 0) {
    const routed = await routeFreeAiVisionJson<RawAntidoteAiPayload>({
      images: validImages,
      systemPrompt: SYSTEM_INSTRUCTION,
      userPrompt,
      enginePreference: params.enginePreference,
      taskComplexity: 'standard',
      preferredModelId: params.preferredModelId,
      geminiCaller: (geminiClient, modelId) => runInteraction(geminiClient, modelId, true),
      timeoutMs: 50_000,
    });
    rawData = routed.data;
    modelUsed = routed.meta?.modelId || routed.meta?.providerName || modelUsed;
  } else {
    const routed = await routeFreeAiTextJson<RawAntidoteAiPayload>({
      systemPrompt: SYSTEM_INSTRUCTION,
      userPrompt,
      enginePreference: params.enginePreference,
      taskComplexity: 'standard',
      preferredModelId: params.preferredModelId,
      geminiCaller: (geminiClient, modelId) => runInteraction(geminiClient, modelId, false),
      timeoutMs: 40_000,
    });
    rawData = routed.data;
    modelUsed = routed.meta?.modelId || routed.meta?.providerName || modelUsed;
  }

  const items = sanitizeServerAntidoteItems(rawData?.items);
  const warnings = Array.isArray(rawData?.warnings)
    ? rawData!.warnings
        .filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
        .map((w) => w.trim().slice(0, 300))
        .slice(0, 12)
    : [];

  if (rawImages.length > validImages.length) {
    warnings.unshift('تم تجاوز صورة بصيغة غير مدعومة — استخدم JPG أو PNG أو WebP.');
  }

  const summary =
    typeof rawData?.sourceSummaryAr === 'string' && rawData.sourceSummaryAr.trim()
      ? rawData.sourceSummaryAr.trim().slice(0, 500)
      : items.length > 0
        ? `تم استخراج ${items.length} سجل للمراجعة قبل الحفظ.`
        : 'لم يتم العثور على أزواج دواء وترياق واضحة في المصدر المقدم.';

  return {
    items,
    sourceSummaryAr: summary,
    warnings,
    modelUsed,
  };
}

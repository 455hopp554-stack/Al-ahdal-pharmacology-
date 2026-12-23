import type { GoogleGenAI } from '@google/genai';
import {
  routeFreeAiTextJson,
  routeFreeAiVisionJson,
  type AiEnginePreference,
} from './freeAiRouter.ts';

export interface MedicalAbbreviationImageInput {
  mimeType: string;
  dataBase64: string;
  label?: string;
}

export interface MedicalAbbreviationAiExtractedItem {
  abbrEn: string;
  abbrAr: string;
  meaningEn: string;
  meaningAr: string;
  confidence: 'high' | 'medium' | 'low';
  needsReview: boolean;
  reviewReason: string;
  sourceExcerpt: string;
}

export interface MedicalAbbreviationAiExtractResponse {
  items: MedicalAbbreviationAiExtractedItem[];
  sourceSummaryAr: string;
  warnings: string[];
  modelUsed: string;
}

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ARABIC_DIACRITIC_RE = /[\u064B-\u065F\u0670\u06D6-\u06ED]/g;

/**
 * Self-contained server normalization (zero runtime imports from src/ so Node 22 ESM
 * and Vercel serverless bundles never hit ERR_MODULE_NOT_FOUND).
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

function normalizeServerCode(input: string): string {
  return normalizeServerText(input)
    .replace(/[.\-_/\\()[\]]+/g, '')
    .replace(/\s+/g, '')
    .trim();
}

function normalizeImageInput(raw: MedicalAbbreviationImageInput): {
  mimeType: string;
  dataBase64: string;
  label?: string;
} | null {
  if (!raw || typeof raw.dataBase64 !== 'string') return null;

  let dataBase64 = raw.dataBase64.trim();
  let mimeType =
    typeof raw.mimeType === 'string' ? raw.mimeType.trim().toLowerCase().split(';')[0] : '';

  const dataUrlMatch = dataBase64.match(/^data:([^;]+);base64,(.+)$/s);
  if (dataUrlMatch) {
    if (!mimeType) mimeType = dataUrlMatch[1].trim().toLowerCase();
    dataBase64 = dataUrlMatch[2].trim();
  }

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

function sanitizeServerItems(rawItems: unknown): MedicalAbbreviationAiExtractedItem[] {
  if (!Array.isArray(rawItems)) return [];
  const out: MedicalAbbreviationAiExtractedItem[] = [];
  const seenKeys = new Set<string>();

  for (const raw of rawItems.slice(0, 150)) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const abbrEn = typeof obj.abbrEn === 'string' ? obj.abbrEn.trim().slice(0, 80) : '';
    const abbrAr = typeof obj.abbrAr === 'string' ? obj.abbrAr.trim().slice(0, 80) : '';
    const meaningEn = typeof obj.meaningEn === 'string' ? obj.meaningEn.trim().slice(0, 300) : '';
    const meaningAr = typeof obj.meaningAr === 'string' ? obj.meaningAr.trim().slice(0, 320) : '';
    const sourceExcerpt =
      typeof obj.sourceExcerpt === 'string' ? obj.sourceExcerpt.trim().slice(0, 400) : '';
    const rawReason =
      typeof obj.reviewReason === 'string' ? obj.reviewReason.trim().slice(0, 300) : '';

    if (!abbrEn && !abbrAr && !meaningEn && !meaningAr) continue;

    // Dedupe strictly by (abbreviation + meaning) so same abbreviation with DIFFERENT meanings stays!
    const dedupeKey = `${normalizeServerCode(abbrEn) || normalizeServerText(abbrAr)}||${normalizeServerText(meaningEn) || normalizeServerText(meaningAr)}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const confidence: 'high' | 'medium' | 'low' =
      obj.confidence === 'high' || obj.confidence === 'medium' || obj.confidence === 'low'
        ? obj.confidence
        : 'low';

    let needsReview = Boolean(obj.needsReview) || confidence !== 'high';
    const reasons: string[] = [];
    if (rawReason) reasons.push(rawReason);

    if (!abbrEn && !abbrAr) {
      needsReview = true;
      reasons.push('الاختصار غير واضح في المصدر ويحتاج مراجعة.');
    }
    if (!meaningEn && !meaningAr) {
      needsReview = true;
      reasons.push('المعنى الكامل غير واضح في المصدر — لم يتم التخمين ويجب المراجعة.');
    }
    if (!meaningAr && meaningEn) {
      needsReview = true;
      if (!reasons.some((r) => r.includes('ترجمة'))) {
        reasons.push('يُرجى إضافة أو مراجعة الترجمة العربية للمعنى.');
      }
    }

    out.push({
      abbrEn,
      abbrAr,
      meaningEn,
      meaningAr,
      confidence,
      needsReview,
      reviewReason: Array.from(new Set(reasons)).join(' • '),
      sourceExcerpt,
    });
  }

  return out;
}

const ABBREVIATIONS_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          abbrEn: { type: 'string' },
          abbrAr: { type: 'string' },
          meaningEn: { type: 'string' },
          meaningAr: { type: 'string' },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
          needsReview: { type: 'boolean' },
          reviewReason: { type: 'string' },
          sourceExcerpt: { type: 'string' },
        },
        required: [
          'abbrEn',
          'abbrAr',
          'meaningEn',
          'meaningAr',
          'confidence',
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

const SYSTEM_INSTRUCTION = `You are a precise clinical pharmacology & medical terminology extractor.
Extract ALL medical abbreviations and their full meanings from the supplied text, document extract (PDF / Word / TXT), and/or image(s) (including multi-column tables and multi-page scans).

STRICT EXTRACTION & SAFETY RULES:
1. Extract EVERY medical abbreviation present in the source and keep its exact pairing with the full meaning from the source.
2. Put the English abbreviation in "abbrEn" (e.g., "BP", "HR", "IV", "BID", "NPO").
3. Put the full English meaning in "meaningEn" (e.g., "Blood Pressure", "Heart Rate", "Intravenous").
4. Put a clear, accurate medical Arabic translation of the meaning in "meaningAr" (if already in the source preserve it accurately; if missing translate it accurately into medical Arabic, e.g. "ضغط الدم الشرياني", "معدل ضربات القلب", "عن طريق الوريد").
5. Put a concise, commonly used Arabic equivalent label for the abbreviation in "abbrAr" ONLY if it is genuinely used medically (e.g. "ضغط الدم" for BP, "وريدي" for IV, "معدل ضربات القلب" for HR). If there is no common Arabic short label, leave "abbrAr": "". Do NOT fabricate awkward literal Arabic acronyms!
6. If an abbreviation has multiple possible medical meanings and the source explicitly provides one, use the source's meaning. If the meaning is missing or ambiguous in the source, DO NOT guess! Leave unclear fields blank or literal and set "needsReview": true, "confidence": "low", with a clear Arabic explanation in "reviewReason".
7. If the SAME abbreviation appears twice in the source with DIFFERENT medical meanings (e.g. MS -> Multiple Sclerosis AND MS -> Morphine Sulfate), emit BOTH rows separately — never drop one!
8. If an image row is blurry, cropped, or handwritten ambiguously, set "needsReview": true and "confidence": "low" (or "medium") and note the ambiguity in Arabic in "reviewReason".
9. Output strictly valid JSON matching the required schema.`;

interface RawAbbreviationsAiPayload {
  items?: unknown;
  sourceSummaryAr?: unknown;
  warnings?: unknown;
}

export async function extractMedicalAbbreviationsFromSource(params: {
  rawText?: string;
  images?: MedicalAbbreviationImageInput[];
  fileName?: string;
  enginePreference?: AiEnginePreference;
  preferredModelId?: string | 'auto';
}): Promise<MedicalAbbreviationAiExtractResponse> {
  const rawText = typeof params.rawText === 'string' ? params.rawText.trim().slice(0, 45_000) : '';
  const rawImages = Array.isArray(params.images) ? params.images.slice(0, 6) : [];
  const validImages = rawImages
    .map(normalizeImageInput)
    .filter((im): im is NonNullable<typeof im> => Boolean(im));

  if (rawImages.length > 0 && validImages.length === 0 && !rawText) {
    throw Object.assign(
      new Error(
        '400 INVALID_ARGUMENT: صيغة الصورة المرفقة غير مدعومة. يرجى استخدام صورة JPG أو PNG أو WebP.'
      ),
      { code: 'AI_INVALID_ARGUMENT', statusCode: 400 }
    );
  }

  if (!rawText && validImages.length === 0) {
    throw Object.assign(
      new Error('يرجى لصق نص أو إرفاق صورة أو ملف (PDF / Word / TXT) يحتوي على الاختصارات الطبية.'),
      { code: 'EMPTY_ABBR_SOURCE', statusCode: 400 }
    );
  }

  const userPrompt = [
    'Extract ALL medical abbreviations with their full English meanings, accurate medical Arabic translations, and common Arabic equivalents (if medically standard).',
    params.fileName ? `Source file/label: ${params.fileName.slice(0, 140)}` : '',
    rawText ? `SOURCE TEXT:\n"""\n${rawText}\n"""` : '',
    validImages.length > 0
      ? `Also carefully analyze the ${validImages.length} attached image(s)/page(s) including any tables or multi-column lists using high-accuracy OCR. Flag ambiguous or blurry entries with needsReview=true.`
      : '',
    'Remember: keep exact pairings, keep repeated abbreviations if meanings differ, and NEVER guess an unclear/missing meaning.',
  ]
    .filter(Boolean)
    .join('\n\n');

  let rawData: RawAbbreviationsAiPayload | null = null;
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
        schema: ABBREVIATIONS_RESPONSE_SCHEMA,
      },
    });
    return interaction.output_text;
  };

  if (validImages.length > 0) {
    const routed = await routeFreeAiVisionJson<RawAbbreviationsAiPayload>({
      images: validImages,
      systemPrompt: SYSTEM_INSTRUCTION,
      userPrompt,
      enginePreference: params.enginePreference,
      taskComplexity: 'standard',
      preferredModelId: params.preferredModelId,
      geminiCaller: (geminiClient, modelId) => runInteraction(geminiClient, modelId, true),
      timeoutMs: 58_000,
    });
    rawData = routed.data;
    modelUsed = routed.meta?.modelId || routed.meta?.providerName || modelUsed;
  } else {
    const routed = await routeFreeAiTextJson<RawAbbreviationsAiPayload>({
      systemPrompt: SYSTEM_INSTRUCTION,
      userPrompt,
      enginePreference: params.enginePreference,
      taskComplexity: 'standard',
      preferredModelId: params.preferredModelId,
      geminiCaller: (geminiClient, modelId) => runInteraction(geminiClient, modelId, false),
      timeoutMs: 48_000,
    });
    rawData = routed.data;
    modelUsed = routed.meta?.modelId || routed.meta?.providerName || modelUsed;
  }

  const items = sanitizeServerItems(rawData?.items);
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
        ? `تم استخراج ${items.length} اختصار طبي للمراجعة قبل الحفظ.`
        : 'لم يتم العثور على اختصارات طبية واضحة في المصدر المقدم.';

  return {
    items,
    sourceSummaryAr: summary,
    warnings,
    modelUsed,
  };
}

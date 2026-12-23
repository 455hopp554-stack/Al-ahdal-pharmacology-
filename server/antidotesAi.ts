import type { GoogleGenAI } from '@google/genai';
import {
  routeFreeAiTextJson,
  routeFreeAiVisionJson,
  type AiEnginePreference,
} from './freeAiRouter.ts';
import type {
  AntidoteAiExtractedItem,
  AntidoteAiExtractResponse,
} from '../src/types/pharmacology.ts';
import { sanitizeExtractedAntidoteItems } from '../src/utils/antidoteMatcher.ts';

export interface AntidoteImageInput {
  mimeType: string;
  dataBase64: string;
  label?: string;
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
2. If a drug appears in the source WITHOUT a clear specific antidote, set "antidoteName": "", "needsReview": true, "confidence": "low", and explain in Arabic inside "reviewReason".
3. NEVER confuse supportive or symptomatic poisoning management (e.g., IV fluids, airway management, mechanical ventilation, oxygen, monitoring, gastric lavage, generic charcoal without specific indication) with a specific antidote. If the source only mentions supportive care for a drug, set "isSupportiveOnly": true, "needsReview": true, and write a clear Arabic warning in "reviewReason".
4. If a drug name or antidote name is blurry, handwritten ambiguously, cropped, partially obscured, or uncertain in an image, set "needsReview": true and "confidence": "low" (or "medium"), preserving the best literal reading without guessing missing characters, and state the ambiguity in Arabic in "reviewReason".
5. If one drug has multiple specific antidotes listed in the source, emit a separate item row for each (drugName, antidoteName) pair.
6. Preserve the drug and antidote names accurately in their original language (Arabic or English as written; do not omit scientific English names if present).
7. Output strictly valid JSON matching the required schema.`;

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
  const images = (params.images || [])
    .filter((img) => img && typeof img.dataBase64 === 'string' && img.dataBase64.length > 20)
    .slice(0, 4);

  if (!rawText && images.length === 0) {
    throw new Error('يرجى لصق نص أو إرفاق صورة واضحة تحتوي على أسماء الأدوية والترياقات.');
  }

  const userPrompt = [
    'Extract all explicit (drug -> specific antidote) pairs from the provided source.',
    params.fileName ? `Source label: ${params.fileName.slice(0, 120)}` : '',
    rawText
      ? `SOURCE TEXT:\n"""\n${rawText}\n"""`
      : 'Analyze the attached image(s) carefully using high-accuracy OCR. Flag any blurry or uncertain row with needsReview=true.',
    'Remember: NEVER guess missing antidotes and NEVER treat supportive-only treatment as a specific antidote.',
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
      for (const img of images) {
        contentBlocks.push({
          type: 'image',
          mime_type: img.mimeType || 'image/jpeg',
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

  if (images.length > 0) {
    const routed = await routeFreeAiVisionJson<RawAntidoteAiPayload>({
      images: images.map((im, idx) => ({
        mimeType: im.mimeType || 'image/jpeg',
        dataBase64: im.dataBase64,
        label: im.label || `antidote-img-${idx + 1}`,
      })),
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

  const items: AntidoteAiExtractedItem[] = sanitizeExtractedAntidoteItems(rawData?.items);
  const warnings = Array.isArray(rawData?.warnings)
    ? rawData!.warnings
        .filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
        .map((w) => w.trim().slice(0, 300))
        .slice(0, 12)
    : [];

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

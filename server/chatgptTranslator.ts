import {
  CENTRAL_GEMINI_ACTIVE_MODELS,
  CENTRAL_GEMINI_PRIMARY_MODEL,
} from './aiModelCatalog.ts';
import {
  getProviderSummary,
  isProviderConfigured,
  testSingleFreeProvider,
  type FreeProviderId,
  type ProviderHealthStatus,
} from './freeAiRouter.ts';
import {
  getFreeTranslationProvidersSummaryList,
  getGoogleCloudTranslationStatus,
  translateSingleFieldViaAutoRouter,
  type GoogleCloudTranslationStatus,
  type TranslationQuotaSnapshot,
} from './googleCloudTranslator.ts';
import { sanitizeSecretError } from './freeAiRouter.ts';

export interface ChatGptTranslationStatus {
  configured: boolean;
  available: boolean;
  status: ProviderHealthStatus;
  model: string;
  cooldownRemainingSeconds: number;
  lastCheckedAt: string | null;
  lastUsedAt: string | null;
  lastLatencyMs: number | null;
  messageAr: string;
}

export interface FreeAiTranslationConfigSummary {
  configuredCount: number;
  readyCount: number;
  primaryEngineId: string;
  primaryEngineNameAr: string;
  googleCloud: GoogleCloudTranslationStatus;
  providers: Array<{
    id: FreeProviderId;
    nameAr: string;
    configured: boolean;
    status: ProviderHealthStatus;
    activeModel: string;
    cooldownRemainingSeconds: number;
  }>;
  messageAr: string;
}

export interface ChatGptTranslationDrugContext {
  brandName?: string;
  genericName?: string;
  strength?: string;
  dosageForm?: string;
  manufacturer?: string;
  activeIngredients?: string[];
}

export interface ChatGptTranslateRequest {
  fieldKey: string;
  fieldLabel: string;
  text: string;
  direction?: 'auto' | 'en-to-ar' | 'ar-to-en';
  drugContext?: ChatGptTranslationDrugContext;
}

export interface ChatGptTranslateResult {
  translatedText: string;
  sourceLang: 'en' | 'ar';
  targetLang: 'en' | 'ar';
  mode: 'chatgpt';
  modelId: string;
  sourceLabel: string;
  latencyMs: number;
  formattingSummaryAr: string;
  clinicalAmbiguityNoteAr: string;
  preservedNumbersCheck: {
    totalSourceTokens: number;
    missingTokens: string[];
  };
}

export interface FreeAiTranslateResult {
  translatedText: string;
  sourceLang: 'en' | 'ar';
  targetLang: 'en' | 'ar';
  mode: 'free_ai';
  providerId: string;
  providerName: string;
  modelId: string;
  sourceLabel: string;
  latencyMs: number;
  isFreeTier: true;
  estimatedSpendSar: 0;
  failoverOccurred: boolean;
  cached: boolean;
  formattingSummaryAr: string;
  clinicalAmbiguityNoteAr: string;
  preservedNumbersCheck: {
    totalSourceTokens: number;
    missingTokens: string[];
  };
  quotaSnapshot: TranslationQuotaSnapshot;
}

export class ChatGptTranslationServiceError extends Error {
  statusCode: number;
  code: string;
  providerStatus: ProviderHealthStatus;

  constructor(
    code: string,
    messageAr: string,
    statusCode: number,
    providerStatus: ProviderHealthStatus
  ) {
    super(messageAr);
    this.name = 'ChatGptTranslationServiceError';
    this.code = code;
    this.statusCode = statusCode;
    this.providerStatus = providerStatus;
  }
}

const GEMINI_MEDICAL_TRANSLATION_MODELS = CENTRAL_GEMINI_ACTIVE_MODELS;

export function detectMedicalTextLanguageServer(text: string): 'en' | 'ar' {
  const arMatches = text.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g) || [];
  const enMatches = text.match(/[A-Za-z]/g) || [];
  if (arMatches.length === 0 && enMatches.length > 0) return 'en';
  if (enMatches.length === 0 && arMatches.length > 0) return 'ar';
  return arMatches.length > enMatches.length ? 'ar' : 'en';
}

function clampField(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function extractCriticalNumericTokens(text: string): string[] {
  const matches =
    text.match(
      /\b\d+(?:[.,]\d+)?(?:\s*(?:%|mg|mcg|ug|µg|g|kg|ml|mL|l|L|iu|IU|meq|mEq|mmol|hrs?|hours?|days?|weeks?|months?))?/gi
    ) || [];
  const unique = new Set<string>();
  for (const m of matches) {
    const clean = m.trim().replace(/\s+/g, '');
    if (clean && unique.size < 30) {
      unique.add(clean);
    }
  }
  return Array.from(unique);
}

export function verifyPreservedNumericTokens(
  sourceText: string,
  translatedText: string
): { totalSourceTokens: number; missingTokens: string[] } {
  const sourceNums = sourceText.match(/\d+(?:[.,]\d+)?/g) || [];
  const uniqueNums = Array.from(new Set(sourceNums)).slice(0, 30);
  const normalizedTarget = translatedText.replace(/[٠-٩]/g, (d) =>
    String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))
  );
  const missingTokens = uniqueNums.filter((n) => !normalizedTarget.includes(n));
  return {
    totalSourceTokens: uniqueNums.length,
    missingTokens,
  };
}

export function getFieldFormattingGuidance(fieldKey: string, targetLang: 'en' | 'ar'): string {
  const key = fieldKey.toLowerCase();

  if (
    [
      'brandname',
      'genericname',
      'dosageform',
      'strength',
      'packsize',
      'manufacturer',
      'marketingcompany',
      'countryoforigin',
    ].includes(key)
  ) {
    return targetLang === 'ar'
      ? 'حقل تعريفي مختصر: قدّم ترجمة طبية دقيقة ومباشرة في سطر واحد أو نقاط قصيرة إن تعددت العناصر، مع الإبقاء التام على الأسماء العلمية والتجارية والشركات والأرقام والوحدات كما هي دون حشو أو عناوين غير لازمة.'
      : 'Short identity field: provide a concise, exact clinical translation preserving generic/brand names, salts, manufacturers, numbers, and units verbatim without unnecessary headings.';
  }

  if (key.includes('indication')) {
    return targetLang === 'ar'
      ? 'الاستخدامات العلاجية: نظّمها في قائمة مرقمة واضحة (1. 2. 3.)؛ استخدم عناوين فرعية (`### ...`) فقط إذا كان النص يحتوي على فئات عمرية أو دواعي متعددة، ولا تدمج حالات غير مترابطة.'
      : 'Indications: format as a clear numbered clinical list (`1.`, `2.`, ...); add subheadings (`### ...`) only if multiple patient populations or therapeutic groups exist.';
  }

  if (
    key.includes('contraindication') ||
    key.includes('warning') ||
    key.includes('precaution') ||
    key.includes('pregnancy') ||
    key.includes('lactation') ||
    key.includes('renal') ||
    key.includes('hepatic')
  ) {
    return targetLang === 'ar'
      ? 'موانع الاستخدام والتحذيرات: افصل كل مانع أو تحذير سريري في بند مستقل وواضح (ترقيم 1. 2. أو نقاط واضحة)، مع إبراز التحذيرات الحرجة والشروط والحدود الرقمية بخط عريض (`**...**`). يُمنع دمج تحذيرين مختلفين أو حذف أي مانع.'
      : 'Contraindications & Warnings: separate each contraindication or precaution into an independent numbered/bulleted point, bolding critical thresholds and drug classes (`**...**`). Never merge distinct warnings or omit any warning.';
  }

  if (key.includes('sideeffect') || key.includes('adverse')) {
    return targetLang === 'ar'
      ? 'الآثار الجانبية: نظّمها في قائمة واضحة؛ وإذا نصّ المصدر صراحةً على تصنيف الشدة أو الشيوع (مثل خطير/نادر/شائع) فرتّبها بحسب الخطورة والأهمية السريرية تحت عناوين واضحة (`### آثار خطيرة تستدعي الانتباه` ثم `### آثار شائعة/أخرى`). إذا لم يذكر النص الأصلي درجات شدة فلا تخترع تصنيفاً من عندك.'
      : 'Side Effects / Adverse Reactions: structure cleanly; ONLY group or rank by clinical severity/frequency when explicitly stated in the source text (do NOT invent severity ranks if omitted in source).';
  }

  if (key.includes('interaction')) {
    return targetLang === 'ar'
      ? 'التداخلات الدوائية: افصل كل مادة متداخلة أو فئة دوائية في بند مستقل يبيّن الآلية والأثر السريري والتوصية كما وردت في المصدر، مع تمييز أسماء المواد الفعالة بخط عريض (`**...**`).'
      : 'Drug Interactions: present each interacting drug/class as a distinct structured item detailing mechanism, clinical effect, and management exactly as in the source, bolding substance names (`**...**`).';
  }

  if (
    key.includes('dosage') ||
    key.includes('dose') ||
    key.includes('administration') ||
    key.includes('overdose')
  ) {
    return targetLang === 'ar'
      ? 'الجرعات وطريقة الاستخدام: نظّم الجرعات والتكرار والحد الأقصى وخطوات الاستعمال بوضوح (`1.` أو `-`) مع إبراز التركيزات والجرعات والأوزان والفترات الزمنية بخط عريض (`**500 mg**`، `**كل 8 ساعات**`).'
      : 'Dosage & Administration: structure doses, routes, schedules, and maximum limits clearly with numbered steps or bullets, bolding concentrations, numeric doses, and timeframes (`**...**`).';
  }

  if (
    key.includes('mechanism') ||
    key.includes('pharmacokinetic') ||
    key.includes('pharmacodynamic')
  ) {
    return targetLang === 'ar'
      ? 'آلية العمل / الحركية الدوائية: قسّم النص الطويل إلى عناوين فرعية منطقية قصيرة (`### ...`) أو نقاط واضحة (مثل الامتصاص، التوزع، الاستقلاب، الإطراح، عمر النصف) مع الحفاظ الكامل على الدقة العلمية.'
      : 'Mechanism / Pharmacokinetics / Pharmacodynamics: organize long clinical text into concise logical subheadings (`### ...`) and clean bullet points preserving receptor targets, enzymes, and kinetic parameters.';
  }

  return targetLang === 'ar'
    ? 'حقل طبي عام: رتّب الترجمة بفقرات مريحة للعين أو نقاط واضحة وعناوين فرعية عند الحاجة لتسهيل القراءة السريرية دون الإخلال بأي معلومة أصلية.'
    : 'General clinical field: structure cleanly with readable paragraphs, headings, or bullet points where appropriate without altering clinical meaning.';
}

export function buildClinicalTranslationPromptParts(options: {
  fieldKey: string;
  fieldLabel: string;
  rawText: string;
  sourceLang: 'en' | 'ar';
  targetLang: 'en' | 'ar';
  drugContext?: ChatGptTranslationDrugContext;
}): { systemPrompt: string; userPrompt: string } {
  const ctx = options.drugContext || {};
  const contextLines = [
    ctx.brandName ? `Brand Name: ${clampField(ctx.brandName, 200)}` : '',
    ctx.genericName ? `Generic/Scientific Name: ${clampField(ctx.genericName, 200)}` : '',
    ctx.strength ? `Strength: ${clampField(ctx.strength, 120)}` : '',
    ctx.dosageForm ? `Dosage Form: ${clampField(ctx.dosageForm, 120)}` : '',
    ctx.manufacturer ? `Manufacturer: ${clampField(ctx.manufacturer, 160)}` : '',
    Array.isArray(ctx.activeIngredients) && ctx.activeIngredients.length > 0
      ? `Active Ingredients: ${ctx.activeIngredients
          .slice(0, 12)
          .map((s) => clampField(s, 100))
          .filter(Boolean)
          .join(', ')}`
      : '',
  ].filter(Boolean);

  const numericTokensHint = extractCriticalNumericTokens(options.rawText);
  const formattingGuidance = getFieldFormattingGuidance(options.fieldKey, options.targetLang);

  const systemPrompt = `
You are an expert clinical pharmacist and specialist medical translator.
Your task is to translate ONE specific pharmacology field accurately and professionally between English and Arabic.

STRICT RULES (NON-NEGOTIABLE):
1. Direction: Translate from ${
    options.sourceLang === 'en'
      ? 'English into precise formal Clinical Arabic (العربية الطبية الفصحى المعتمدة)'
      : 'Arabic into precise standard Clinical English'
  }.
2. Exactness & Fidelity:
   - Use authoritative medical, pharmaceutical, and clinical terminology.
   - Preserve EVERY drug brand name, generic/INN name, salt form, chemical name, and manufacturer name accurately (when translating to Arabic, keep standard Latin names in parentheses beside the Arabic clinical name where helpful, or preserve recognized brand/scientific names verbatim).
   - Preserve EVERY number, dose, concentration, percentage, weight threshold, age threshold, frequency, duration, lab value, and unit (e.g., mg, mcg, g, mL, L, IU, %, mg/kg/day) EXACTLY without rounding, altering, or dropping any value.
   - NEVER omit warnings, contraindications, adverse effects, or clinical caveats.
   - NEVER invent, add, or assume clinical facts, mechanisms, contraindications, severities, or drug names not present in the source text.
   - If the source text contains ambiguous, truncated, or unclear clinical wording, do NOT guess; translate what is explicit and add an explicit note inside the translation: ${
     options.targetLang === 'ar' ? '`[بحاجة لتوضيح سريري: ...]`' : '`[Clinical clarification needed: ...]`'
   }.
3. Structured Medical Formatting:
   - ${formattingGuidance}
   - Allowed lightweight formatting ONLY: markdown headings \`### Heading\`, numbered lists \`1. ...\`, bullet points \`- ...\`, clean paragraph spacing, and \` **bold** \` around active ingredients, critical strengths/doses, or essential warning keywords.
   - Do NOT output HTML tags (no <br>, <b>, <script>, etc.).
   - Keep unrelated points clearly separated and logically ordered.
   - For side effects/adverse reactions: rank/group by severity ONLY when the source text explicitly states severity/frequency; never fabricate severity levels.

Return ONLY valid JSON matching this exact schema:
{
  "translatedText": "Formatted medical translation string",
  "detectedSourceLang": "${options.sourceLang}",
  "targetLang": "${options.targetLang}",
  "formattingSummaryAr": "وصف عربي مختصر لطريقة التنظيم المستخدمة (مثال: قائمة مرقمة مع إبراز الجرعات والمواد الفعالة)",
  "clinicalAmbiguityNoteAr": "فارغ إذا كان النص واضحاً، أو ملاحظة واضحة لأي عبارة غير مكتملة أو تحتاج توضيحاً"
}
`.trim();

  const userPrompt = `
Field Key: ${options.fieldKey}
Field Display Label: ${options.fieldLabel}
${
  contextLines.length > 0
    ? `Drug Context (reference only — do NOT inject info missing from the field text below):\n${contextLines.join('\n')}`
    : ''
}
${
  numericTokensHint.length > 0
    ? `Numbers/Units present in source text that MUST be preserved accurately: ${numericTokensHint.join(' | ')}`
    : ''
}

Source Text to Translate (${options.sourceLang === 'en' ? 'English → Arabic' : 'Arabic → English'}):
"""
${options.rawText}
"""
`.trim();

  return { systemPrompt, userPrompt };
}

function buildStatusResponseFromSummary(): ChatGptTranslationStatus {
  const configured = isProviderConfigured('gemini');
  const summary = getProviderSummary('gemini');

  if (!configured) {
    return {
      configured: false,
      available: false,
      status: 'not_configured',
      model: summary.activeModel || CENTRAL_GEMINI_PRIMARY_MODEL,
      cooldownRemainingSeconds: 0,
      lastCheckedAt: summary.lastCheckedAt,
      lastUsedAt: summary.lastUsedAt,
      lastLatencyMs: summary.lastLatencyMs,
      messageAr:
        'مفتاح GEMINI_API_KEY غير مفعّل في الخادم — يمكنك الاعتماد على «الترجمة المحلية (دون إنترنت)» مجاناً.',
    };
  }

  if (summary.status === 'quota_exhausted') {
    return {
      configured: true,
      available: false,
      status: 'quota_exhausted',
      model: summary.activeModel || CENTRAL_GEMINI_PRIMARY_MODEL,
      cooldownRemainingSeconds: summary.cooldownRemainingSeconds,
      lastCheckedAt: summary.lastCheckedAt,
      lastUsedAt: summary.lastUsedAt,
      lastLatencyMs: summary.lastLatencyMs,
      messageAr:
        'انتهت الحصة المجانية الحالية لمحرك Google Gemini — يمكنك استخدام «الترجمة المحلية (دون إنترنت)» أو انتظار تجدد الحصة.',
    };
  }

  if (summary.status === 'auth_error') {
    return {
      configured: true,
      available: false,
      status: 'auth_error',
      model: summary.activeModel || CENTRAL_GEMINI_PRIMARY_MODEL,
      cooldownRemainingSeconds: summary.cooldownRemainingSeconds,
      lastCheckedAt: summary.lastCheckedAt,
      lastUsedAt: summary.lastUsedAt,
      lastLatencyMs: summary.lastLatencyMs,
      messageAr:
        'مفتاح GEMINI_API_KEY في الخادم مرفوض — يرجى التحقق من المفتاح في إعدادات الخادم أو استخدام «الترجمة المحلية (دون إنترنت)».',
    };
  }

  if (summary.status === 'rate_limited') {
    return {
      configured: true,
      available: false,
      status: 'rate_limited',
      model: summary.activeModel || CENTRAL_GEMINI_PRIMARY_MODEL,
      cooldownRemainingSeconds: summary.cooldownRemainingSeconds,
      lastCheckedAt: summary.lastCheckedAt,
      lastUsedAt: summary.lastUsedAt,
      lastLatencyMs: summary.lastLatencyMs,
      messageAr: `تم تجاوز الحد المؤقت للطلبات في Google Gemini (${summary.cooldownRemainingSeconds || 30} ث). يمكنك استخدام «الترجمة المحلية (دون إنترنت)» الآن.`,
    };
  }

  if (summary.status === 'error') {
    return {
      configured: true,
      available: false,
      status: 'error',
      model: summary.activeModel || CENTRAL_GEMINI_PRIMARY_MODEL,
      cooldownRemainingSeconds: summary.cooldownRemainingSeconds,
      lastCheckedAt: summary.lastCheckedAt,
      lastUsedAt: summary.lastUsedAt,
      lastLatencyMs: summary.lastLatencyMs,
      messageAr: summary.lastError
        ? `تعذر الاتصال بمحرك Google Gemini حالياً: ${summary.lastError}`
        : 'تعذر الاتصال بمحرك Google Gemini حالياً.',
    };
  }

  return {
    configured: true,
    available: true,
    status: 'ready',
    model: summary.activeModel || GEMINI_MEDICAL_TRANSLATION_MODELS[0],
    cooldownRemainingSeconds: 0,
    lastCheckedAt: summary.lastCheckedAt,
    lastUsedAt: summary.lastUsedAt,
    lastLatencyMs: summary.lastLatencyMs,
    messageAr: `محرك Google Gemini (${summary.activeModel || GEMINI_MEDICAL_TRANSLATION_MODELS[0]}) نشط على الخادم الآمن.`,
  };
}

export async function getChatGptTranslationStatus(options?: {
  probe?: boolean;
}): Promise<ChatGptTranslationStatus> {
  if (options?.probe && isProviderConfigured('gemini')) {
    await testSingleFreeProvider('gemini');
  }
  return buildStatusResponseFromSummary();
}

/**
 * Passive zero-network summary of available translation engines:
 * Server-side Google Gemini + offline medical dictionary fallback.
 */
export function getFreeAiTranslationConfig(): FreeAiTranslationConfigSummary {
  const googleCloud = getGoogleCloudTranslationStatus();
  const providers = getFreeTranslationProvidersSummaryList();

  const configuredCount = providers.filter((p) => p.configured).length;
  const readyCount = providers.filter(
    (p) =>
      p.configured &&
      p.status !== 'quota_exhausted' &&
      p.status !== 'rate_limited' &&
      p.status !== 'auth_error'
  ).length;

  const primaryProviderReady = providers.find(
    (p) =>
      p.configured &&
      p.status !== 'quota_exhausted' &&
      p.status !== 'rate_limited' &&
      p.status !== 'auth_error'
  );

  const primaryEngineId = primaryProviderReady?.id || 'offline_lexicon';

  const primaryEngineNameAr = primaryProviderReady
    ? primaryProviderReady.nameAr
    : 'القاموس الطبي المحلي (دون إنترنت)';

  let messageAr = '';
  if (configuredCount === 0) {
    messageAr =
      'مفتاح GEMINI_API_KEY غير مفعّل حالياً على الخادم. يمكنك الاعتماد على «الترجمة المحلية (دون إنترنت)» داخل التطبيق دون أي تكلفة.';
  } else if (readyCount === 0) {
    messageAr =
      'استُنفدت الحصة المجانية الحالية لمحرك Google Gemini — يمكنك استخدام «الترجمة المحلية (دون إنترنت)» أو انتظار تجدد الحصة.';
  } else {
    messageAr = `المحرك السحابي النشط: ${primaryEngineNameAr} (يعمل عبر الخادم الآمن فقط).`;
  }

  return {
    configuredCount,
    readyCount,
    primaryEngineId,
    primaryEngineNameAr,
    googleCloud,
    providers,
    messageAr,
  };
}

/**
 * Automatic medical translation powered exclusively by server-side Google Gemini
 * with LRU cache and offline medical dictionary fallback.
 */
export async function translateMedicalFieldWithFreeAi(
  req: ChatGptTranslateRequest
): Promise<FreeAiTranslateResult> {
  const rawText = typeof req.text === 'string' ? req.text.trim() : '';
  if (!rawText) {
    throw new ChatGptTranslationServiceError(
      'EMPTY_SOURCE_TEXT',
      'النص الأصلي للحقل فارغ؛ أدخل نصاً طبياً قبل طلب الترجمة المجانية.',
      400,
      'ready'
    );
  }
  if (rawText.length > 20_000) {
    throw new ChatGptTranslationServiceError(
      'TEXT_TOO_LONG',
      'يتجاوز النص الحد الأقصى المسموح به للترجمة (20,000 حرف).',
      400,
      'ready'
    );
  }

  const fieldKey = clampField(req.fieldKey, 128) || 'generalField';
  const fieldLabel = clampField(req.fieldLabel, 200) || fieldKey;

  const detectedSource = detectMedicalTextLanguageServer(rawText);
  const sourceLang: 'en' | 'ar' =
    req.direction === 'en-to-ar'
      ? 'en'
      : req.direction === 'ar-to-en'
        ? 'ar'
        : detectedSource;
  const targetLang: 'en' | 'ar' = sourceLang === 'en' ? 'ar' : 'en';

  const protectedTerms = [
    req.drugContext?.brandName || '',
    req.drugContext?.genericName || '',
    ...(req.drugContext?.activeIngredients || []),
  ].filter(Boolean);

  try {
    const routed = await translateSingleFieldViaAutoRouter({
      fieldKey,
      fieldLabel,
      rawText,
      sourceLang,
      targetLang,
      protectedTerms,
      buildAiPromptParts: () =>
        buildClinicalTranslationPromptParts({
          fieldKey,
          fieldLabel,
          rawText,
          sourceLang,
          targetLang,
          drugContext: req.drugContext,
        }),
    });

    const preservedNumbersCheck = verifyPreservedNumericTokens(rawText, routed.translatedText);

    return {
      translatedText: routed.translatedText,
      sourceLang,
      targetLang,
      mode: 'free_ai',
      providerId: routed.providerId,
      providerName: routed.providerName,
      modelId: routed.modelId,
      sourceLabel: routed.sourceLabel,
      latencyMs: routed.latencyMs,
      isFreeTier: true,
      estimatedSpendSar: 0,
      failoverOccurred: routed.failoverOccurred,
      cached: routed.cached,
      formattingSummaryAr: routed.formattingSummaryAr,
      clinicalAmbiguityNoteAr: routed.clinicalAmbiguityNoteAr,
      preservedNumbersCheck,
      quotaSnapshot: routed.quotaSnapshot,
    };
  } catch (err) {
    if (err instanceof ChatGptTranslationServiceError) {
      throw err;
    }

    const eObj = err as { httpStatus?: number; code?: string; providerStatus?: ProviderHealthStatus; message?: string };
    const status = eObj?.httpStatus;
    const rawMsg = sanitizeSecretError(err instanceof Error ? err.message : String(err));
    const lower = rawMsg.toLowerCase();

    if (eObj?.code === 'FREE_AI_NOT_CONFIGURED') {
      throw new ChatGptTranslationServiceError(
        'FREE_AI_NOT_CONFIGURED',
        rawMsg,
        503,
        'not_configured'
      );
    }

    if (
      eObj?.code === 'FREE_QUOTA_EXHAUSTED' ||
      status === 429 ||
      status === 402 ||
      lower.includes('429') ||
      lower.includes('resource_exhausted') ||
      lower.includes('quota') ||
      lower.includes('rate limit') ||
      lower.includes('all_free_providers_unavailable')
    ) {
      throw new ChatGptTranslationServiceError(
        'FREE_QUOTA_EXHAUSTED',
        'انتهت الحصة المجانية المتاحة للترجمة التلقائية حالياً أو وصلت إلى الحد الشهري/المؤقت. لن يتم عرض ترجمة وهمية ولن يتم التحويل لأي خدمة مدفوعة — يمكنك استخدام «الترجمة المحلية (دون إنترنت)» داخل التطبيق أو انتظار تجدد الحصة.',
        429,
        'quota_exhausted'
      );
    }

    if (lower.includes('timeout') || lower.includes('aborted')) {
      throw new ChatGptTranslationServiceError(
        'FREE_AI_TIMEOUT',
        'انتهت مهلة الاتصال بخدمة الترجمة التلقائية المجانية. يمكنك المحاولة مجدداً أو استخدام «الترجمة المحلية (دون إنترنت)».',
        504,
        'error'
      );
    }

    throw new ChatGptTranslationServiceError(
      'FREE_AI_UPSTREAM_ERROR',
      `تعذر إتمام الترجمة التلقائية المجانية حالياً (${rawMsg.slice(0, 160)}). لن يتم عرض ترجمة وهمية — يمكنك استخدام «الترجمة المحلية (دون إنترنت)».`,
      502,
      'error'
    );
  }
}

export async function translateMedicalFieldWithChatGpt(
  req: ChatGptTranslateRequest
): Promise<ChatGptTranslateResult> {
  const res = await translateMedicalFieldWithFreeAi(req);
  return {
    translatedText: res.translatedText,
    sourceLang: res.sourceLang,
    targetLang: res.targetLang,
    mode: 'chatgpt',
    modelId: res.modelId,
    sourceLabel: res.sourceLabel,
    latencyMs: res.latencyMs,
    formattingSummaryAr: res.formattingSummaryAr,
    clinicalAmbiguityNoteAr: res.clinicalAmbiguityNoteAr,
    preservedNumbersCheck: res.preservedNumbersCheck,
  };
}

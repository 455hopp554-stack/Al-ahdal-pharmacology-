import {
  CLIENT_GEMINI_MODEL,
  ClientGeminiError,
  getClientGeminiStatusSnapshot,
  isClientGeminiConfigured,
  runGeminiTextJson,
} from './clientGeminiAi';
import { detectMedicalLanguage, stripRichHtmlToPlainText } from './offlineMedicalTranslator';

export type ChatGptProviderStatus =
  | 'ready'
  | 'rate_limited'
  | 'quota_exhausted'
  | 'not_configured'
  | 'auth_error'
  | 'error'
  | 'offline';

export interface ChatGptStatusResult {
  configured: boolean;
  available: boolean;
  status: ChatGptProviderStatus;
  model: string;
  cooldownRemainingSeconds: number;
  lastCheckedAt: string | null;
  lastUsedAt: string | null;
  lastLatencyMs: number | null;
  messageAr: string;
}

export interface GoogleCloudTranslationQuotaInfo {
  configured: boolean;
  available: boolean;
  status: ChatGptProviderStatus;
  monthlyLimitChars: number;
  monthlyUsedChars: number;
  remainingChars: number;
  monthKey: string;
  cooldownRemainingSeconds: number;
  cacheHits: number;
  cacheSize: number;
  quotaSourceNoteAr: string;
  messageAr: string;
}

export interface TranslationQuotaSnapshot {
  googleCloudConfigured: boolean;
  googleCloudStatus: ChatGptProviderStatus;
  monthlyLimitChars: number;
  monthlyUsedChars: number;
  remainingChars: number;
  monthKey: string;
  cacheHits: number;
}

export interface FreeAiTranslationConfigSummary {
  configuredCount: number;
  readyCount: number;
  primaryEngineId?: string;
  primaryEngineNameAr?: string;
  googleCloud?: GoogleCloudTranslationQuotaInfo;
  providers: Array<{
    id: string;
    nameAr: string;
    configured: boolean;
    status: ChatGptProviderStatus;
    activeModel: string;
    cooldownRemainingSeconds: number;
  }>;
  messageAr: string;
}

export interface ChatGptDrugContextPayload {
  brandName?: string;
  genericName?: string;
  strength?: string;
  dosageForm?: string;
  manufacturer?: string;
  activeIngredients?: string[];
}

export interface ChatGptTranslationApiResponse {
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

export interface FreeAiTranslationApiResponse {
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
  cached?: boolean;
  clientCached?: boolean;
  formattingSummaryAr: string;
  clinicalAmbiguityNoteAr: string;
  preservedNumbersCheck: {
    totalSourceTokens: number;
    missingTokens: string[];
  };
  quotaSnapshot?: TranslationQuotaSnapshot;
}

export class ChatGptClientError extends Error {
  code: string;
  providerStatus: ChatGptProviderStatus;
  technicalDetails?: string;

  constructor(
    code: string,
    message: string,
    providerStatus: ChatGptProviderStatus,
    technicalDetails?: string
  ) {
    super(message);
    this.name = 'ChatGptClientError';
    this.code = code;
    this.providerStatus = providerStatus;
    this.technicalDetails = technicalDetails;
  }
}

const CLIENT_TRANSLATION_CACHE_KEY = 'pharmacology_tr_cache_v1';
const MAX_CLIENT_TRANSLATION_CACHE_ENTRIES = 120;

interface ClientTranslationCacheEntry {
  key: string;
  translatedText: string;
  sourceLang: 'en' | 'ar';
  targetLang: 'en' | 'ar';
  providerId: string;
  providerName: string;
  modelId: string;
  sourceLabel: string;
  formattingSummaryAr: string;
  clinicalAmbiguityNoteAr: string;
  cachedAt: string;
}

function buildClientTranslationCacheKey(
  fieldKey: string,
  sourceLang: 'en' | 'ar',
  targetLang: 'en' | 'ar',
  plainText: string
): string {
  const normalized = plainText.replace(/\s+/g, ' ').trim();
  const group = fieldKey.toLowerCase().includes('dos')
    ? 'dosing'
    : fieldKey.toLowerCase().includes('indicat')
      ? 'indication'
      : fieldKey.toLowerCase().includes('contra') || fieldKey.toLowerCase().includes('warn')
        ? 'warning'
        : 'general';
  let h = 0x811c9dc5;
  const input = `${sourceLang}->${targetLang}|${group}|${normalized}`;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${sourceLang}_${targetLang}_${group}_${(h >>> 0).toString(16)}_${normalized.length}`;
}

function readClientTranslationCache(key: string): ClientTranslationCacheEntry | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CLIENT_TRANSLATION_CACHE_KEY);
    if (!raw) return null;
    const list = JSON.parse(raw) as ClientTranslationCacheEntry[];
    if (!Array.isArray(list)) return null;
    const hit = list.find((e) => e && e.key === key && typeof e.translatedText === 'string');
    return hit || null;
  } catch {
    return null;
  }
}

function writeClientTranslationCache(entry: ClientTranslationCacheEntry): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(CLIENT_TRANSLATION_CACHE_KEY);
    const list = raw ? (JSON.parse(raw) as ClientTranslationCacheEntry[]) : [];
    const filtered = (Array.isArray(list) ? list : []).filter((e) => e && e.key !== entry.key);
    filtered.push(entry);
    const trimmed = filtered.slice(-MAX_CLIENT_TRANSLATION_CACHE_ENTRIES);
    localStorage.setItem(CLIENT_TRANSLATION_CACHE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

export function verifyPreservedNumbersClient(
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

function extractCriticalNumericTokens(text: string): string[] {
  const matches =
    text.match(
      /\b\d+(?:[.,]\d+)?(?:\s*(?:%|mg|mcg|ug|µg|g|kg|ml|mL|l|L|iu|IU|meq|mEq|mmol|hrs?|hours?|days?|weeks?|months?))?/gi
    ) || [];
  const unique = new Set<string>();
  for (const m of matches) {
    const clean = m.trim().replace(/\s+/g, '');
    if (clean && unique.size < 30) unique.add(clean);
  }
  return Array.from(unique);
}

function getFieldFormattingGuidance(fieldKey: string, targetLang: 'en' | 'ar'): string {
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

function buildClinicalTranslationPromptParts(options: {
  fieldKey: string;
  fieldLabel: string;
  rawText: string;
  sourceLang: 'en' | 'ar';
  targetLang: 'en' | 'ar';
  drugContext?: ChatGptDrugContextPayload;
}): { systemPrompt: string; userPrompt: string } {
  const ctx = options.drugContext || {};
  const clampField = (v: unknown, maxLen: number) =>
    typeof v === 'string' ? v.trim().slice(0, maxLen) : '';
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
     options.targetLang === 'ar'
       ? '`[بحاجة لتوضيح سريري: ...]`'
       : '`[Clinical clarification needed: ...]`'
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

export async function fetchFreeAiTranslationConfig(): Promise<FreeAiTranslationConfigSummary> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      configuredCount: 0,
      readyCount: 0,
      providers: [],
      messageAr:
        'الجهاز غير متصل بالإنترنت حالياً — يمكنك استخدام «الترجمة المحلية (دون إنترنت)».',
    };
  }
  const snap = getClientGeminiStatusSnapshot();
  const gem = snap.providers[0];
  return {
    configuredCount: gem.configured ? 1 : 0,
    readyCount: gem.configured && gem.status === 'ready' ? 1 : 0,
    primaryEngineId: 'gemini',
    primaryEngineNameAr: `Google Gemini (${CLIENT_GEMINI_MODEL} · متصفح مباشر)`,
    providers: [
      {
        id: gem.id,
        nameAr: gem.nameAr,
        configured: gem.configured,
        status: gem.status as ChatGptProviderStatus,
        activeModel: gem.activeModel,
        cooldownRemainingSeconds: gem.cooldownRemainingSeconds,
      },
    ],
    messageAr: gem.configured
      ? `الترجمة الذكية تعمل مباشرة من المتصفح عبر Google Gemini (${CLIENT_GEMINI_MODEL}).`
      : 'مفتاح VITE_GEMINI_API_KEY غير مضبوط في الواجهة الأمامية — يمكنك الاعتماد على «الترجمة المحلية (دون إنترنت)».',
  };
}

export async function requestFreeAiMedicalTranslation(input: {
  fieldKey: string;
  fieldLabel: string;
  text: string;
  direction: 'auto' | 'en-to-ar' | 'ar-to-en';
  drugContext?: ChatGptDrugContextPayload;
}): Promise<FreeAiTranslationApiResponse> {
  const plainText = stripRichHtmlToPlainText(input.text).trim();
  const detected = detectMedicalLanguage(plainText);
  const resolvedSource: 'en' | 'ar' =
    input.direction === 'en-to-ar'
      ? 'en'
      : input.direction === 'ar-to-en'
        ? 'ar'
        : detected;
  const resolvedTarget: 'en' | 'ar' = resolvedSource === 'en' ? 'ar' : 'en';
  const cacheKey = buildClientTranslationCacheKey(
    input.fieldKey,
    resolvedSource,
    resolvedTarget,
    plainText
  );

  const localHit = readClientTranslationCache(cacheKey);
  if (localHit && localHit.translatedText.trim()) {
    return {
      translatedText: localHit.translatedText,
      sourceLang: localHit.sourceLang,
      targetLang: localHit.targetLang,
      mode: 'free_ai',
      providerId: localHit.providerId,
      providerName: localHit.providerName,
      modelId: localHit.modelId,
      sourceLabel: `${localHit.sourceLabel} (مخزن محلياً)`,
      latencyMs: 1,
      isFreeTier: true,
      estimatedSpendSar: 0,
      failoverOccurred: false,
      cached: true,
      clientCached: true,
      formattingSummaryAr: localHit.formattingSummaryAr,
      clinicalAmbiguityNoteAr: localHit.clinicalAmbiguityNoteAr,
      preservedNumbersCheck: verifyPreservedNumbersClient(plainText, localHit.translatedText),
    };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new ChatGptClientError(
      'OFFLINE',
      'الجهاز غير متصل بالإنترنت حالياً، لذلك تعذرت الترجمة التلقائية. يمكنك استخدام «الترجمة المحلية (دون إنترنت)» داخل التطبيق.',
      'offline'
    );
  }

  if (!isClientGeminiConfigured()) {
    throw new ChatGptClientError(
      'FREE_AI_NOT_CONFIGURED',
      'مفتاح VITE_GEMINI_API_KEY غير مضبوط في الواجهة الأمامية. يمكنك استخدام «الترجمة المحلية (دون إنترنت)» أو إضافة المفتاح في Vercel.',
      'not_configured'
    );
  }

  const { systemPrompt, userPrompt } = buildClinicalTranslationPromptParts({
    fieldKey: input.fieldKey,
    fieldLabel: input.fieldLabel,
    rawText: plainText.slice(0, 7500),
    sourceLang: resolvedSource,
    targetLang: resolvedTarget,
    drugContext: input.drugContext,
  });

  try {
    const res = await runGeminiTextJson<{
      translatedText?: string;
      formattingSummaryAr?: string;
      clinicalAmbiguityNoteAr?: string;
    }>({
      systemPrompt,
      userPrompt,
      timeoutMs: 30_000,
      operationName: `translate:${input.fieldKey}`,
    });

    const translatedText = (res.data?.translatedText || '').trim();
    if (!translatedText) {
      throw new ChatGptClientError(
        'EMPTY_TRANSLATION',
        'لم يُعد محرك Gemini نصاً مترجماً صالحاً. لم يتم حفظ أي تغيير.',
        'error'
      );
    }

    const result: FreeAiTranslationApiResponse = {
      translatedText,
      sourceLang: resolvedSource,
      targetLang: resolvedTarget,
      mode: 'free_ai',
      providerId: 'gemini',
      providerName: 'Google Gemini (متصفح مباشر)',
      modelId: CLIENT_GEMINI_MODEL,
      sourceLabel: `Google Gemini (${CLIENT_GEMINI_MODEL})`,
      latencyMs: res.meta.latencyMs,
      isFreeTier: true,
      estimatedSpendSar: 0,
      failoverOccurred: false,
      formattingSummaryAr: res.data?.formattingSummaryAr || '',
      clinicalAmbiguityNoteAr: res.data?.clinicalAmbiguityNoteAr || '',
      preservedNumbersCheck: verifyPreservedNumbersClient(plainText, translatedText),
    };

    writeClientTranslationCache({
      key: cacheKey,
      translatedText: result.translatedText,
      sourceLang: result.sourceLang,
      targetLang: result.targetLang,
      providerId: result.providerId,
      providerName: result.providerName,
      modelId: result.modelId,
      sourceLabel: result.sourceLabel,
      formattingSummaryAr: result.formattingSummaryAr,
      clinicalAmbiguityNoteAr: result.clinicalAmbiguityNoteAr,
      cachedAt: new Date().toISOString(),
    });

    return result;
  } catch (err) {
    if (err instanceof ChatGptClientError) throw err;
    if (err instanceof ClientGeminiError) {
      throw new ChatGptClientError(
        err.code,
        err.message,
        err.providerStatus as ChatGptProviderStatus,
        err.technicalDetails
      );
    }
    const msg = err instanceof Error ? err.message : String(err);
    throw new ChatGptClientError('GEMINI_TRANSLATE_ERROR', msg, 'error', msg);
  }
}

export async function fetchChatGptTranslationStatus(): Promise<ChatGptStatusResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      configured: isClientGeminiConfigured(),
      available: false,
      status: 'offline',
      model: CLIENT_GEMINI_MODEL,
      cooldownRemainingSeconds: 0,
      lastCheckedAt: new Date().toISOString(),
      lastUsedAt: null,
      lastLatencyMs: null,
      messageAr:
        'الجهاز غير متصل بالإنترنت حالياً — يمكنك استخدام الترجمة المحلية دون إنترنت كخيار بديل.',
    };
  }

  const snap = getClientGeminiStatusSnapshot();
  const gem = snap.providers[0];
  return {
    configured: gem.configured,
    available: gem.configured && gem.status === 'ready',
    status: gem.status as ChatGptProviderStatus,
    model: CLIENT_GEMINI_MODEL,
    cooldownRemainingSeconds: gem.cooldownRemainingSeconds,
    lastCheckedAt: gem.lastCheckedAt,
    lastUsedAt: gem.lastUsedAt,
    lastLatencyMs: gem.lastLatencyMs,
    messageAr: gem.configured
      ? gem.status === 'ready'
        ? `جاهز عبر Google Gemini (${CLIENT_GEMINI_MODEL} من المتصفح مباشرة).`
        : gem.lastError || `حالة المحرك: ${gem.status}`
      : 'مفتاح VITE_GEMINI_API_KEY غير مضبوط في الواجهة الأمامية.',
  };
}

export async function requestChatGptMedicalTranslation(input: {
  fieldKey: string;
  fieldLabel: string;
  text: string;
  direction: 'auto' | 'en-to-ar' | 'ar-to-en';
  drugContext?: ChatGptDrugContextPayload;
}): Promise<ChatGptTranslationApiResponse> {
  const freeRes = await requestFreeAiMedicalTranslation(input);
  return {
    translatedText: freeRes.translatedText,
    sourceLang: freeRes.sourceLang,
    targetLang: freeRes.targetLang,
    mode: 'chatgpt',
    modelId: freeRes.modelId,
    sourceLabel: freeRes.sourceLabel,
    latencyMs: freeRes.latencyMs,
    formattingSummaryAr: freeRes.formattingSummaryAr,
    clinicalAmbiguityNoteAr: freeRes.clinicalAmbiguityNoteAr,
    preservedNumbersCheck: freeRes.preservedNumbersCheck,
  };
}

/**
 * Single batched JSON translation call using Gemini 2.5 Flash for multiple English drug fields.
 * Preserves brand/generic/ingredient terms and existing Arabic strings without firing 30 requests.
 */
export async function autoTranslateDrugFieldsBatchClient(params: {
  fields: Record<string, string | undefined>;
  protectedTerms?: string[];
  shortMetadataKeys?: string[];
}): Promise<{
  translated: Record<string, string>;
  meta: {
    engineUsed: string;
    engineNameAr: string;
    translatedFieldCount: number;
    cacheHits: number;
    remainingMonthlyChars: number | null;
    monthlyLimitChars: number | null;
  };
}> {
  const entriesToTranslate: Array<[string, string]> = [];
  const translated: Record<string, string> = {};
  let cacheHits = 0;

  for (const [k, rawVal] of Object.entries(params.fields)) {
    const val = (rawVal || '').trim();
    if (!val) continue;
    const arMatches = val.match(/[\u0600-\u06FF]/g) || [];
    const enMatches = val.match(/[A-Za-z]/g) || [];
    // If already substantially Arabic or no Latin words of length>=3, keep as-is
    if (arMatches.length >= 6 && enMatches.length <= arMatches.length * 1.6) {
      translated[k] = val;
      continue;
    }
    if (!/[A-Za-z]{3,}/.test(val)) {
      translated[k] = val;
      continue;
    }
    const cacheKey = buildClientTranslationCacheKey(k, 'en', 'ar', val);
    const hit = readClientTranslationCache(cacheKey);
    if (hit?.translatedText) {
      translated[k] = hit.translatedText;
      cacheHits++;
    } else {
      entriesToTranslate.push([k, val.slice(0, 1400)]);
    }
  }

  if (
    entriesToTranslate.length === 0 ||
    !isClientGeminiConfigured() ||
    (typeof navigator !== 'undefined' && navigator.onLine === false)
  ) {
    return {
      translated,
      meta: {
        engineUsed: 'gemini-browser-direct',
        engineNameAr: `Google Gemini (${CLIENT_GEMINI_MODEL})`,
        translatedFieldCount: 0,
        cacheHits,
        remainingMonthlyChars: null,
        monthlyLimitChars: null,
      },
    };
  }

  const protectedList = (params.protectedTerms || []).filter((t) => t && t.trim().length > 1);
  const inputMap = Object.fromEntries(entriesToTranslate);

  try {
    const prompt = `
Translate ONLY the English values in the JSON dictionary below into clear, precise Clinical Arabic for pharmacists.
Rules:
1. Keep identical JSON keys. Do NOT invent new keys or drop existing keys.
2. Preserve all numbers, units (mg, mcg, mL, %, IU), and these protected scientific/brand terms accurately (or keep English in parentheses): ${protectedList.join(', ') || 'none'}.
3. For short metadata fields (${(params.shortMetadataKeys || []).join(', ')}), keep concise single-line Arabic.

INPUT JSON:
${JSON.stringify(inputMap)}

Return ONLY valid JSON with identical keys and Clinical Arabic values.
`.trim();

    const res = await runGeminiTextJson<Record<string, string>>({
      systemPrompt:
        'You are a clinical medical translator outputting strictly valid JSON matching the exact input keys.',
      userPrompt: prompt,
      timeoutMs: 28_000,
      operationName: 'autoTranslateDrugFieldsBatch',
    });

    let translatedCount = 0;
    for (const [k, srcVal] of entriesToTranslate) {
      const trVal = typeof res.data?.[k] === 'string' ? res.data[k].trim() : '';
      if (trVal) {
        translated[k] = trVal;
        translatedCount++;
        writeClientTranslationCache({
          key: buildClientTranslationCacheKey(k, 'en', 'ar', srcVal),
          translatedText: trVal,
          sourceLang: 'en',
          targetLang: 'ar',
          providerId: 'gemini',
          providerName: 'Google Gemini (متصفح مباشر)',
          modelId: CLIENT_GEMINI_MODEL,
          sourceLabel: `Google Gemini (${CLIENT_GEMINI_MODEL})`,
          formattingSummaryAr: '',
          clinicalAmbiguityNoteAr: '',
          cachedAt: new Date().toISOString(),
        });
      }
    }

    return {
      translated,
      meta: {
        engineUsed: 'gemini-browser-direct',
        engineNameAr: `Google Gemini (${CLIENT_GEMINI_MODEL})`,
        translatedFieldCount: translatedCount,
        cacheHits,
        remainingMonthlyChars: null,
        monthlyLimitChars: null,
      },
    };
  } catch {
    return {
      translated,
      meta: {
        engineUsed: 'gemini-browser-direct',
        engineNameAr: `Google Gemini (${CLIENT_GEMINI_MODEL})`,
        translatedFieldCount: 0,
        cacheHits,
        remainingMonthlyChars: null,
        monthlyLimitChars: null,
      },
    };
  }
}

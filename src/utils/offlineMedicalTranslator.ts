import { getSyncMeta, setSyncMeta } from '../db/database';

export interface MedicalDictPackPayload {
  version: string;
  updatedAt: string;
  phrasePairs: Array<[string, string]>;
  termPairs: Array<[string, string]>;
}

export interface CustomMedicalDictEntry {
  id: string;
  en: string;
  ar: string;
  createdAt: string;
}

export interface OfflineTranslationResult {
  translatedText: string;
  sourceLang: 'en' | 'ar';
  targetLang: 'en' | 'ar';
  coveragePercent: number;
  matchedTermsCount: number;
  totalLexemesCount: number;
  usedExtendedPack: boolean;
  isOfflineReady: true;
}

export interface OfflinePackStatus {
  bundledEntriesCount: number;
  extendedPackVersion: string | null;
  extendedPackEntriesCount: number;
  customEntriesCount: number;
  totalEntriesCount: number;
}

const PACK_META_KEY = 'offline_med_pack_v1';
const CUSTOM_DICT_META_KEY = 'custom_med_dict_v1';
const PACK_URL = '/offline-packs/medical-ar-en-v1.json';

// Always-available bundled clinical pharmacology lexicon (works immediately offline on first launch)
const BUNDLED_PHRASE_PAIRS: Array<[string, string]> = [
  ['take with or after food', 'يُؤخذ مع الطعام أو بعده'],
  ['take on an empty stomach', 'يُؤخذ على معدة فارغة'],
  ['with or without food', 'مع الطعام أو بدونه'],
  ['before meals', 'قبل الوجبات'],
  ['after meals', 'بعد الوجبات'],
  ['at bedtime', 'عند النوم'],
  ['once daily', 'مرة واحدة يومياً'],
  ['twice daily', 'مرتين يومياً'],
  ['three times daily', 'ثلاث مرات يومياً'],
  ['four times daily', 'أربع مرات يومياً'],
  ['as needed', 'عند اللزوم'],
  ['as directed by physician', 'حسب إرشادات الطبيب'],
  ['do not crush or chew', 'لا تسحق أو تمضغ الدواء'],
  ['swallow whole', 'يُبلع كاملاً دون كسر'],
  ['shake well before use', 'يُرج جيداً قبل الاستخدام'],
  ['for oral use only', 'للاستعمال الفموي فقط'],
  ['for external use only', 'للاستعمال الخارجي فقط'],
  ['for ophthalmic use only', 'للاستعمال العيني فقط'],
  ['keep out of reach of children', 'يُحفظ بعيداً عن متناول الأطفال'],
  ['store at room temperature', 'يُحفظ في درجة حرارة الغرفة'],
  ['protect from light and moisture', 'يُحفظ بعيداً عن الضوء والرطوبة'],
  ['hypersensitivity to any component', 'فرط الحساسية لأي من مكونات الدواء'],
  ['contraindicated in', 'يُمنع استخدامه في'],
  ['use with caution', 'يُستخدم بحذر'],
  ['use with caution in', 'يُستخدم بحذر في حالات'],
  ['dose adjustment required', 'يلزم تعديل الجرعة'],
  ['no dose adjustment required', 'لا يلزم تعديل الجرعة'],
  ['renal impairment', 'القصور الكلوي'],
  ['hepatic impairment', 'القصور الكبدي'],
  ['severe renal impairment', 'القصور الكلوي الشديد'],
  ['severe hepatic impairment', 'القصور الكبدي الشديد'],
  ['elderly patients', 'المرضى كبار السن'],
  ['pediatric patients', 'المرضى الأطفال'],
  ['avoid during pregnancy', 'يُتجنب أثناء الحمل'],
  ['excreted in breast milk', 'يُفرز في حليب الأم'],
  ['not recommended in', 'غير موصى به في'],
  ['not recommended during', 'غير موصى به أثناء'],
  ['monitor renal function', 'مراقبة وظائف الكلى'],
  ['monitor liver function', 'مراقبة وظائف الكبد'],
  ['monitor blood pressure', 'مراقبة ضغط الدم'],
  ['monitor blood glucose', 'مراقبة سكر الدم'],
  ['increased risk of', 'زيادة خطر الإصابة بـ'],
  ['may cause drowsiness', 'قد يسبب النعاس'],
  ['may cause dizziness', 'قد يسبب الدوار'],
  ['discontinue immediately if', 'أوقف الدواء فوراً إذا'],
  ['seek medical attention', 'اطلب الرعاية الطبية'],
  ['supportive treatment', 'علاج داعم'],
  ['mechanism of action', 'آلية العمل'],
  ['pharmacodynamics', 'الديناميكا الدوائية'],
  ['pharmacokinetics', 'الحركية الدوائية'],
  ['adverse reactions', 'التفاعلات الضائرة'],
  ['side effects', 'الآثار الجانبية'],
  ['drug interactions', 'التداخلات الدوائية'],
  ['warnings and precautions', 'التحذيرات والاحتياطات'],
  ['monitoring parameters', 'معايير المراقبة'],
  ['overdose management', 'التعامل مع الجرعة الزائدة'],
  ['maximum daily dose', 'الجرعة القصوى اليومية'],
  ['treatment duration', 'مدة العلاج'],
  ['adult dose', 'جرعة البالغين'],
  ['pediatric dose', 'جرعة الأطفال'],
  ['weight based dose', 'الجرعة حسب الوزن'],
  ['geriatric dose', 'جرعة كبار السن'],
  ['renal dose', 'الجرعة الكلوية'],
  ['hepatic dose', 'الجرعة الكبدية'],
  ['shortness of breath', 'ضيق التنفس'],
  ['chest pain', 'ألم الصدر'],
  ['abdominal pain', 'ألم البطن'],
  ['blood pressure', 'ضغط الدم'],
  ['heart rate', 'معدل ضربات القلب'],
  ['heart failure', 'فشل القلب'],
  ['urinary tract infection', 'التهاب المسالك البولية'],
  ['respiratory tract infection', 'عدوى الجهاز التنفسي'],
  ['peptic ulcer', 'قرحة هضمية'],
  ['gastrointestinal bleeding', 'نزيف هضمي'],
  ['allergic reaction', 'تفاعل تحسسي'],
  ['film coated tablet', 'قرص مغلف'],
  ['film coated tablets', 'أقراص مغلفة'],
  ['extended release', 'ممتد المفعول'],
  ['oral suspension', 'معلق فموي'],
  ['oral solution', 'محلول فموي'],
  ['intravenous infusion', 'تسريب وريدي'],
  ['intramuscular injection', 'حقن عضلي'],
  ['subcutaneous injection', 'حقن تحت الجلد'],
  ['eye drops', 'قطرة للعين'],
  ['nasal spray', 'بخاخ للأنف'],
  ['topical cream', 'كريم موضعي'],
];

const BUNDLED_TERM_PAIRS: Array<[string, string]> = [
  ['tablet', 'قرص'],
  ['tablets', 'أقراص'],
  ['capsule', 'كبسولة'],
  ['capsules', 'كبسولات'],
  ['syrup', 'شراب'],
  ['suspension', 'معلق'],
  ['solution', 'محلول'],
  ['drops', 'قطرة'],
  ['injection', 'حقن'],
  ['cream', 'كريم'],
  ['ointment', 'مرهم'],
  ['gel', 'جل'],
  ['spray', 'بخاخ'],
  ['inhaler', 'بخاخ استنشاق'],
  ['suppository', 'تحميلة'],
  ['suppositories', 'تحاميل'],
  ['powder', 'مسحوق'],
  ['vial', 'فيال'],
  ['ampoule', 'أمبول'],
  ['pack', 'عبوة'],
  ['oral', 'فموي'],
  ['orally', 'عن طريق الفم'],
  ['intravenous', 'وريدي'],
  ['intramuscular', 'عضلي'],
  ['subcutaneous', 'تحت الجلد'],
  ['topical', 'موضعي'],
  ['ophthalmic', 'عيني'],
  ['nasal', 'أنفي'],
  ['rectal', 'شرجي'],
  ['vaginal', 'مهبلي'],
  ['inhalation', 'استنشاق'],
  ['dose', 'جرعة'],
  ['doses', 'جرعات'],
  ['dosage', 'الجرعة'],
  ['daily', 'يومياً'],
  ['day', 'يوم'],
  ['days', 'أيام'],
  ['week', 'أسبوع'],
  ['weeks', 'أسابيع'],
  ['month', 'شهر'],
  ['months', 'أشهر'],
  ['hour', 'ساعة'],
  ['hours', 'ساعات'],
  ['before', 'قبل'],
  ['after', 'بعد'],
  ['with', 'مع'],
  ['without', 'بدون'],
  ['during', 'أثناء'],
  ['avoid', 'تجنب'],
  ['adults', 'البالغين'],
  ['adult', 'بالغ'],
  ['children', 'الأطفال'],
  ['child', 'طفل'],
  ['pediatric', 'الأطفال'],
  ['elderly', 'كبار السن'],
  ['geriatric', 'كبار السن'],
  ['patient', 'المريض'],
  ['patients', 'المرضى'],
  ['pain', 'ألم'],
  ['fever', 'حمى'],
  ['headache', 'صداع'],
  ['inflammation', 'التهاب'],
  ['infection', 'عدوى'],
  ['allergy', 'حساسية'],
  ['nausea', 'غثيان'],
  ['vomiting', 'قيء'],
  ['diarrhea', 'إسهال'],
  ['constipation', 'إمساك'],
  ['dizziness', 'دوار'],
  ['drowsiness', 'نعاس'],
  ['insomnia', 'أرق'],
  ['fatigue', 'إرهاق'],
  ['rash', 'طفح جلدي'],
  ['itching', 'حكة'],
  ['edema', 'وذمة'],
  ['swelling', 'تورم'],
  ['bleeding', 'نزيف'],
  ['cough', 'سعال'],
  ['hypertension', 'ارتفاع ضغط الدم'],
  ['hypotension', 'انخفاض ضغط الدم'],
  ['diabetes', 'داء السكري'],
  ['asthma', 'الربو'],
  ['pregnancy', 'الحمل'],
  ['lactation', 'الرضاعة'],
  ['breastfeeding', 'الرضاعة الطبيعية'],
  ['renal', 'كلوي'],
  ['kidney', 'الكلى'],
  ['hepatic', 'كبدي'],
  ['liver', 'الكبد'],
  ['heart', 'القلب'],
  ['cardiac', 'قلبي'],
  ['stomach', 'المعدة'],
  ['gastric', 'معدي'],
  ['blood', 'الدم'],
  ['urine', 'البول'],
  ['skin', 'الجلد'],
  ['eye', 'العين'],
  ['ear', 'الأذن'],
  ['severe', 'شديد'],
  ['moderate', 'متوسط'],
  ['mild', 'خفيف'],
  ['acute', 'حاد'],
  ['chronic', 'مزمن'],
  ['common', 'شائع'],
  ['rare', 'نادر'],
  ['serious', 'خطير'],
  ['caution', 'حذر'],
  ['warning', 'تحذير'],
  ['warnings', 'تحذيرات'],
  ['precautions', 'احتياطات'],
  ['contraindicated', 'ممنوع'],
  ['contraindications', 'موانع الاستخدام'],
  ['indications', 'دواعي الاستخدام'],
  ['indicated', 'يُستخدم لـ'],
  ['treatment', 'علاج'],
  ['prevention', 'وقاية'],
  ['relief', 'تخفيف'],
  ['overdose', 'جرعة زائدة'],
  ['monitor', 'مراقبة'],
  ['monitoring', 'مراقبة'],
  ['recommended', 'موصى به'],
  ['required', 'مطلوب'],
  ['maximum', 'الحد الأقصى'],
  ['minimum', 'الحد الأدنى'],
  ['initial', 'بدئي'],
  ['maintenance', 'مداومة'],
  ['frequency', 'التكرار'],
  ['duration', 'المدة'],
  ['absorption', 'امتصاص'],
  ['metabolism', 'استقلاب'],
  ['excretion', 'إطراح'],
  ['elimination', 'إزالة'],
  ['half-life', 'عمر النصف'],
  ['inhibitor', 'مثبط'],
  ['inhibits', 'يثبط'],
  ['receptor', 'مستقبل'],
  ['receptors', 'مستقبلات'],
  ['enzyme', 'إنزيم'],
  ['antibiotic', 'مضاد حيوي'],
  ['analgesic', 'مسكن للألم'],
  ['antipyretic', 'خافض للحرارة'],
  ['antihistamine', 'مضاد هيستامين'],
  ['anti-inflammatory', 'مضاد للالتهاب'],
  ['increase', 'يزيد'],
  ['increases', 'يزيد'],
  ['decrease', 'يقلل'],
  ['decreases', 'يقلل'],
  ['reduce', 'يقلل'],
  ['risk', 'خطر'],
  ['effect', 'تأثير'],
  ['effects', 'تأثيرات'],
  ['interaction', 'تداخل'],
  ['interactions', 'تداخلات'],
  ['toxicity', 'سمية'],
  ['hypoglycemia', 'نقص سكر الدم'],
  ['hyperglycemia', 'ارتفاع سكر الدم'],
  ['hypokalemia', 'نقص بوتاسيوم الدم'],
  ['hyperkalemia', 'فرط بوتاسيوم الدم'],
  ['anemia', 'فقر دم'],
  ['seizure', 'نوبة صرع'],
  ['seizures', 'نوبات صرع'],
  ['excipients', 'سواغات'],
  ['hydrochloride', 'هيدروكلوريد'],
  ['sodium', 'صوديوم'],
  ['potassium', 'بوتاسيوم'],
  ['calcium', 'كالسيوم'],
  ['sulfate', 'كبريتات'],
  ['acetate', 'أسيتات'],
  ['citrate', 'سترات'],
  ['phosphate', 'فوسفات'],
  ['water', 'ماء'],
  ['food', 'طعام'],
  ['alcohol', 'كحول'],
  ['or', 'أو'],
  ['and', 'و'],
  ['in', 'في'],
  ['for', 'لـ'],
  ['to', 'إلى'],
  ['from', 'من'],
  ['of', 'من'],
  ['every', 'كل'],
  ['take', 'تناول'],
  ['use', 'استخدام'],
  ['should', 'ينبغي'],
  ['not', 'لا'],
  ['only', 'فقط'],
  ['usually', 'عادة'],
  ['especially', 'خاصة'],
  ['immediately', 'فوراً'],
  ['gradually', 'تدريجياً'],
];

let cachedExtendedPack: MedicalDictPackPayload | null = null;
let cachedCustomTerms: CustomMedicalDictEntry[] | null = null;
let hydratedFromStorage = false;

function normalizeEnglishKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9\s/-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeArabicKey(raw: string): string {
  return raw
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s/-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripRichHtmlToPlainText(raw: string): string {
  if (!raw) return '';
  if (!/[<>]/.test(raw)) return raw;
  return raw
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|div|li|tr|h1|h2|h3|h4|blockquote)\s*>/gi, '\n')
    .replace(/<\s*li\b[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function detectMedicalLanguage(raw: string): 'en' | 'ar' {
  const plain = stripRichHtmlToPlainText(raw);
  const arCount = (plain.match(/[\u0600-\u06FF]/g) || []).length;
  const enCount = (plain.match(/[A-Za-z]/g) || []).length;
  if (arCount === 0 && enCount === 0) return 'en';
  return arCount >= enCount ? 'ar' : 'en';
}

export async function hydrateOfflineTranslatorState(): Promise<OfflinePackStatus> {
  if (!hydratedFromStorage) {
    try {
      const [pack, custom] = await Promise.all([
        getSyncMeta<MedicalDictPackPayload>(PACK_META_KEY),
        getSyncMeta<CustomMedicalDictEntry[]>(CUSTOM_DICT_META_KEY),
      ]);
      if (pack && Array.isArray(pack.phrasePairs) && Array.isArray(pack.termPairs)) {
        cachedExtendedPack = pack;
      }
      if (Array.isArray(custom)) {
        cachedCustomTerms = custom;
      }
    } catch {
      // IndexedDB unavailable in non-browser tests; fall back smoothly to bundled lexicon
    }
    hydratedFromStorage = true;
  }
  return getOfflinePackStatus();
}

export function getOfflinePackStatus(): OfflinePackStatus {
  const bundledEntriesCount = BUNDLED_PHRASE_PAIRS.length + BUNDLED_TERM_PAIRS.length;
  const extendedPackEntriesCount = cachedExtendedPack
    ? cachedExtendedPack.phrasePairs.length + cachedExtendedPack.termPairs.length
    : 0;
  const customEntriesCount = cachedCustomTerms ? cachedCustomTerms.length : 0;
  return {
    bundledEntriesCount,
    extendedPackVersion: cachedExtendedPack?.version || null,
    extendedPackEntriesCount,
    customEntriesCount,
    totalEntriesCount: bundledEntriesCount + extendedPackEntriesCount + customEntriesCount,
  };
}

export async function downloadOfflineTranslationPack(): Promise<OfflinePackStatus> {
  if (typeof fetch === 'undefined') {
    throw new Error('تحميل الحزمة يتطلب متصفحاً.');
  }
  let res: Response;
  try {
    res = await fetch(PACK_URL, { cache: 'reload' });
  } catch {
    res = await fetch(PACK_URL);
  }
  if (!res.ok) {
    throw new Error('تعذر تحميل حزمة المصطلحات الطبية. تأكد من الاتصال بالإنترنت عند التحميل أول مرة.');
  }
  const payload = (await res.json()) as MedicalDictPackPayload;
  if (!payload || !Array.isArray(payload.phrasePairs) || !Array.isArray(payload.termPairs)) {
    throw new Error('تنسيق حزمة المصطلحات الطبية غير صالح.');
  }
  cachedExtendedPack = payload;
  hydratedFromStorage = true;
  try {
    await setSyncMeta(PACK_META_KEY, payload);
  } catch {
    // Cache API / memory still keeps the loaded pack
  }
  return getOfflinePackStatus();
}

export async function getCustomMedicalTerms(): Promise<CustomMedicalDictEntry[]> {
  await hydrateOfflineTranslatorState();
  return cachedCustomTerms ? [...cachedCustomTerms] : [];
}

export async function addCustomMedicalTerm(en: string, ar: string): Promise<CustomMedicalDictEntry[]> {
  await hydrateOfflineTranslatorState();
  const cleanEn = en.trim();
  const cleanAr = ar.trim();
  if (!cleanEn || !cleanAr) {
    throw new Error('يرجى إدخال المصطلح بالإنجليزية والعربية.');
  }
  const list = cachedCustomTerms ? [...cachedCustomTerms] : [];
  const normEn = normalizeEnglishKey(cleanEn);
  const filtered = list.filter((item) => normalizeEnglishKey(item.en) !== normEn);
  const entry: CustomMedicalDictEntry = {
    id: `cmd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    en: cleanEn,
    ar: cleanAr,
    createdAt: new Date().toISOString(),
  };
  const next = [entry, ...filtered];
  cachedCustomTerms = next;
  try {
    await setSyncMeta(CUSTOM_DICT_META_KEY, next);
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export async function removeCustomMedicalTerm(id: string): Promise<CustomMedicalDictEntry[]> {
  await hydrateOfflineTranslatorState();
  const list = cachedCustomTerms ? [...cachedCustomTerms] : [];
  const next = list.filter((item) => item.id !== id);
  cachedCustomTerms = next;
  try {
    await setSyncMeta(CUSTOM_DICT_META_KEY, next);
  } catch {
    // ignore
  }
  return next;
}

function buildLookupDictionaries(): {
  phrasePairsOrdered: Array<{ enNorm: string; arNorm: string; enRaw: string; arRaw: string }>;
  enWordMap: Map<string, string>;
  arWordMap: Map<string, string>;
  usedExtendedPack: boolean;
} {
  const allPairs: Array<[string, string]> = [];

  // Custom pharmacist terms get highest priority
  if (cachedCustomTerms) {
    for (const item of cachedCustomTerms) {
      allPairs.push([item.en, item.ar]);
    }
  }
  const usedExtendedPack = Boolean(cachedExtendedPack);
  if (cachedExtendedPack) {
    allPairs.push(...cachedExtendedPack.phrasePairs, ...cachedExtendedPack.termPairs);
  }
  allPairs.push(...BUNDLED_PHRASE_PAIRS, ...BUNDLED_TERM_PAIRS);

  const enWordMap = new Map<string, string>();
  const arWordMap = new Map<string, string>();
  const phrasePairsOrdered: Array<{
    enNorm: string;
    arNorm: string;
    enRaw: string;
    arRaw: string;
  }> = [];
  const seenPhraseEn = new Set<string>();

  for (const [enRaw, arRaw] of allPairs) {
    const enNorm = normalizeEnglishKey(enRaw);
    const arNorm = normalizeArabicKey(arRaw);
    if (!enNorm || !arNorm) continue;

    if (!enWordMap.has(enNorm)) enWordMap.set(enNorm, arRaw.trim());
    if (!arWordMap.has(arNorm)) arWordMap.set(arNorm, enRaw.trim());

    if ((enNorm.includes(' ') || arNorm.includes(' ')) && !seenPhraseEn.has(enNorm)) {
      seenPhraseEn.add(enNorm);
      phrasePairsOrdered.push({ enNorm, arNorm, enRaw: enRaw.trim(), arRaw: arRaw.trim() });
    }
  }

  phrasePairsOrdered.sort((a, b) => b.enNorm.length - a.enNorm.length);

  return { phrasePairsOrdered, enWordMap, arWordMap, usedExtendedPack };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const DOSE_UNIT_REGEX =
  /\b\d+(?:[.,]\d+)?(?:\s*[-–/]\s*\d+(?:[.,]\d+)?)?(?:\s*(?:mg\/kg\/day|mg\/kg\/dose|mg\/kg|mcg\/kg|mg\/mL|mg\/ml|mcg\/hr|mcg\/h|mEq\/L|mmol\/L|mg|mcg|µg|ug|g|kg|ml|mL|L|IU|mEq|q4h|q6h|q8h|q12h|q24h|bid|tid|qid|prn|od|hs|po|iv|im|sc)\b|\s*%)|\b(?:q4h|q6h|q8h|q12h|q24h|BID|TID|QID|PRN|IV|IM|SC|PO)\b|\b\d+(?:[.,]\d+)?(?:\s*[-–/]\s*\d+(?:[.,]\d+)?)?\b/gi;

function maskProtectedTokens(
  text: string,
  protectedTerms: string[] = []
): { masked: string; restore: (out: string) => string } {
  const placeholders: string[] = [];
  const stash = (exact: string): string => {
    const idx = placeholders.length;
    placeholders.push(exact);
    return ` __MT_${idx}__ `;
  };

  let working = text;

  // 1. Mask caller-supplied protected clinical identifiers (brandName, genericName, manufacturer, ingredients)
  const sortedTerms = Array.from(
    new Set(
      protectedTerms
        .map((t) => t.trim())
        .filter((t) => t.length >= 3)
    )
  ).sort((a, b) => b.length - a.length);

  for (const term of sortedTerms) {
    const rx = new RegExp(`(?<![A-Za-z0-9\\u0600-\\u06FF])${escapeRegExp(term)}(?![A-Za-z0-9\\u0600-\\u06FF])`, 'gi');
    working = working.replace(rx, (match) => stash(match));
  }

  // 2. Mask numbers, ranges, decimals, percentages, and clinical dosing units verbatim
  working = working.replace(DOSE_UNIT_REGEX, (match) => stash(match.trim()));

  const restore = (translated: string): string => {
    let out = translated;
    for (let i = 0; i < placeholders.length; i++) {
      const rx = new RegExp(`\\s*__MT_${i}__\\s*`, 'g');
      out = out.replace(rx, ` ${placeholders[i]} `);
    }
    return out
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\s+([.,،؛:!?%])/g, '$1')
      .replace(/([(\[])\s+/g, '$1')
      .replace(/\s+([)\]])/g, '$1')
      .trim();
  };

  return { masked: working, restore };
}

function lookupEnglishWord(token: string, enWordMap: Map<string, string>): string | null {
  const norm = normalizeEnglishKey(token);
  if (!norm) return null;
  const direct = enWordMap.get(norm);
  if (direct) return direct;
  // Simple plural stripping
  if (norm.endsWith('ies') && norm.length > 4) {
    const singular = enWordMap.get(`${norm.slice(0, -3)}y`);
    if (singular) return singular;
  }
  if (norm.endsWith('es') && norm.length > 3) {
    const singular = enWordMap.get(norm.slice(0, -2));
    if (singular) return singular;
  }
  if (norm.endsWith('s') && norm.length > 2) {
    const singular = enWordMap.get(norm.slice(0, -1));
    if (singular) return singular;
  }
  return null;
}

function lookupArabicWord(token: string, arWordMap: Map<string, string>): string | null {
  const norm = normalizeArabicKey(token);
  if (!norm) return null;
  const direct = arWordMap.get(norm);
  if (direct) return direct;

  // Strip definite article "ال"
  if (norm.startsWith('ال') && norm.length > 3) {
    const withoutAl = arWordMap.get(norm.slice(2));
    if (withoutAl) return withoutAl;
  }
  // Try adding definite article "ال"
  const withAl = arWordMap.get(`ال${norm}`);
  if (withAl) return withAl;

  // Strip common Arabic proclitics (و / ب / ل / ف)
  if ((norm.startsWith('و') || norm.startsWith('ب') || norm.startsWith('ل') || norm.startsWith('ف')) && norm.length > 3) {
    const base = norm.slice(1);
    const hit = arWordMap.get(base) || (base.startsWith('ال') ? arWordMap.get(base.slice(2)) : undefined);
    if (hit) {
      const prefixMap: Record<string, string> = {
        و: 'and ',
        ب: 'with ',
        ل: 'for ',
        ف: 'then ',
      };
      return `${prefixMap[norm[0]] || ''}${hit}`;
    }
  }
  return null;
}

function translateClauseEnToAr(
  clause: string,
  dicts: ReturnType<typeof buildLookupDictionaries>
): { text: string; matched: number; total: number } {
  let working = clause;
  const phraseStashes: string[] = [];

  for (const p of dicts.phrasePairsOrdered) {
    const rx = new RegExp(`(?<![A-Za-z])${escapeRegExp(p.enNorm)}(?![A-Za-z])`, 'gi');
    if (rx.test(working)) {
      working = working.replace(rx, () => {
        const idx = phraseStashes.length;
        phraseStashes.push(p.arRaw);
        return ` __PHRASE_${idx}__ `;
      });
    }
  }

  let matched = phraseStashes.length;
  let total = phraseStashes.length;

  const words = working.split(/\s+/).filter(Boolean);
  const outWords: string[] = [];

  for (const w of words) {
    const phMatch = /^__PHRASE_(\d+)__([.,،؛:!?]*)$/.exec(w);
    if (phMatch) {
      outWords.push(`${phraseStashes[Number(phMatch[1])]}${phMatch[2]}`);
      continue;
    }
    if (/^__MT_\d+__[.,،؛:!?]*$/.test(w)) {
      outWords.push(w);
      continue;
    }

    const punctMatch = /^([(\["']*)([^.,،؛:!?()\[\]"']+)([.,،؛:!?()\[\]"']*)$/.exec(w);
    if (!punctMatch) {
      outWords.push(w);
      continue;
    }
    const [, leadPunct, core, trailPunct] = punctMatch;
    if (/^[A-Za-z]/.test(core)) {
      total++;
      const hit = lookupEnglishWord(core, dicts.enWordMap);
      if (hit) {
        matched++;
        outWords.push(`${leadPunct}${hit}${trailPunct}`);
      } else {
        outWords.push(w);
      }
    } else {
      outWords.push(w);
    }
  }

  const joined = outWords
    .join(' ')
    .replace(/\bلـ\s+/g, 'لـ')
    .replace(/\bبـ\s+/g, 'بـ')
    .replace(/\bو\s+/g, 'و')
    .trim();

  return { text: joined, matched, total };
}

function translateClauseArToEn(
  clause: string,
  dicts: ReturnType<typeof buildLookupDictionaries>
): { text: string; matched: number; total: number } {
  let working = normalizeArabicKeyPreservePlaceholders(clause);
  const phraseStashes: string[] = [];

  const arOrdered = [...dicts.phrasePairsOrdered].sort((a, b) => b.arNorm.length - a.arNorm.length);
  for (const p of arOrdered) {
    if (!p.arNorm) continue;
    const rx = new RegExp(`(?<![\\u0600-\\u06FF])${escapeRegExp(p.arNorm)}(?![\\u0600-\\u06FF])`, 'g');
    if (rx.test(working)) {
      working = working.replace(rx, () => {
        const idx = phraseStashes.length;
        phraseStashes.push(p.enRaw);
        return ` __PHRASE_${idx}__ `;
      });
    }
  }

  let matched = phraseStashes.length;
  let total = phraseStashes.length;

  const words = working.split(/\s+/).filter(Boolean);
  const outWords: string[] = [];

  for (const w of words) {
    const phMatch = /^__PHRASE_(\d+)__([.,،؛:!?]*)$/.exec(w);
    if (phMatch) {
      outWords.push(`${phraseStashes[Number(phMatch[1])]}${phMatch[2]}`);
      continue;
    }
    if (/^__MT_\d+__[.,،؛:!?]*$/.test(w)) {
      outWords.push(w);
      continue;
    }

    const punctMatch = /^([(\["']*)([^.,،؛:!?()\[\]"']+)([.,،؛:!?()\[\]"']*)$/.exec(w);
    if (!punctMatch) {
      outWords.push(w);
      continue;
    }
    const [, leadPunct, core, trailPunct] = punctMatch;
    if (/[\u0600-\u06FF]/.test(core)) {
      total++;
      const hit = lookupArabicWord(core, dicts.arWordMap);
      if (hit) {
        matched++;
        outWords.push(`${leadPunct}${hit}${trailPunct}`);
      } else {
        outWords.push(w);
      }
    } else {
      outWords.push(w);
    }
  }

  const joined = outWords
    .join(' ')
    .replace(/،/g, ', ')
    .replace(/؛/g, '; ')
    .replace(/\s+/g, ' ')
    .trim();

  return { text: joined, matched, total };
}

function normalizeArabicKeyPreservePlaceholders(raw: string): string {
  return raw
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه');
}

/**
 * Pure local offline medical translation engine (zero network calls).
 */
export function translateMedicalTextOffline(
  rawInput: string,
  options?: {
    direction?: 'auto' | 'en-to-ar' | 'ar-to-en';
    protectedTerms?: string[];
  }
): OfflineTranslationResult {
  const plain = stripRichHtmlToPlainText(rawInput);
  const detectedSource = detectMedicalLanguage(plain);
  const sourceLang: 'en' | 'ar' =
    options?.direction === 'en-to-ar'
      ? 'en'
      : options?.direction === 'ar-to-en'
        ? 'ar'
        : detectedSource;
  const targetLang: 'en' | 'ar' = sourceLang === 'en' ? 'ar' : 'en';

  const dicts = buildLookupDictionaries();

  if (!plain.trim()) {
    return {
      translatedText: '',
      sourceLang,
      targetLang,
      coveragePercent: 100,
      matchedTermsCount: 0,
      totalLexemesCount: 0,
      usedExtendedPack: dicts.usedExtendedPack,
      isOfflineReady: true,
    };
  }

  const lines = plain.split(/\n/);
  let totalMatched = 0;
  let totalLexemes = 0;

  const translatedLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return '';

    const { masked, restore } = maskProtectedTokens(trimmed, options?.protectedTerms || []);
    const res =
      sourceLang === 'en'
        ? translateClauseEnToAr(masked, dicts)
        : translateClauseArToEn(masked, dicts);

    totalMatched += res.matched;
    totalLexemes += res.total;
    return restore(res.text);
  });

  const coveragePercent =
    totalLexemes === 0 ? 100 : Math.min(100, Math.round((totalMatched / totalLexemes) * 100));

  return {
    translatedText: translatedLines.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
    sourceLang,
    targetLang,
    coveragePercent,
    matchedTermsCount: totalMatched,
    totalLexemesCount: totalLexemes,
    usedExtendedPack: dicts.usedExtendedPack,
    isOfflineReady: true,
  };
}

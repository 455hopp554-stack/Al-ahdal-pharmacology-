export type ConflictTierStatus = 'confirmed_duplicate' | 'needs_review' | 'distinct';

export type PharmacologicalRelation =
  | 'exact_duplicate'
  | 'barcode_conflict'
  | 'multiple_brands_same_ingredient'
  | 'same_ingredient_different_strength'
  | 'same_ingredient_different_form'
  | 'same_ingredient_different_route'
  | 'different_combination'
  | 'brand_similarity_only'
  | 'ambiguous_overlap'
  | 'packaging_visual_similarity'
  | 'distinct';

export interface ConflictCandidateIngredient {
  name?: string;
  strength?: string;
  unit?: string;
  percentage?: string;
}

export interface ConflictDrugInput {
  id?: string;
  genericName?: string;
  brandName?: string;
  strength?: string;
  dosageForm?: string;
  administration?: string;
  manufacturer?: string;
  marketingCompany?: string;
  fullComposition?: string;
  barcode?: string;
  barcodes?: Array<{ code?: string; status?: string; isPrimary?: boolean }>;
  ingredients?: ConflictCandidateIngredient[];
  countryOfOrigin?: string;
  registrationNumber?: string;
}

export interface ConflictComparisonRow {
  fieldKey: string;
  labelAr: string;
  existingValue: string;
  candidateValue: string;
  status: 'match' | 'partial' | 'different' | 'missing';
}

export interface PackagingImageMatchAdvisory {
  drugId: string;
  drugName: string;
  genericName: string;
  strength: string;
  dosageForm: string;
  barcode: string;
  visualScore: number;
  clarityStatus: 'clear' | 'partial' | 'unclear';
  reasonAr: string;
}

export interface EvaluatedMatchItem<T extends ConflictDrugInput = ConflictDrugInput> {
  drug: T;
  status: ConflictTierStatus;
  relation: PharmacologicalRelation;
  relationLabelAr: string;
  reasonAr: string;
  matchScore: number;
  similaritiesAr: string[];
  differencesAr: string[];
  comparisonRows: ConflictComparisonRow[];
  barcodeMatched?: string;
}

export interface DrugConflictEvaluationResult<T extends ConflictDrugInput = ConflictDrugInput> {
  status: ConflictTierStatus;
  relation: PharmacologicalRelation;
  relationLabelAr: string;
  headlineAr: string;
  reasonAr: string;
  matchScore: number;
  matchedDrug: T | null;
  barcodeConflictDrug: T | null;
  matchedBarcodeValue?: string;
  similaritiesAr: string[];
  differencesAr: string[];
  comparisonRows: ConflictComparisonRow[];
  relatedDistinctDrugs: EvaluatedMatchItem<T>[];
  reviewCandidates: EvaluatedMatchItem<T>[];
  canProceedWithConfirmation: boolean;
  isHardBlocked: boolean;
  packagingAdvisories?: PackagingImageMatchAdvisory[];
}

export const RELATION_LABELS_AR: Record<PharmacologicalRelation, string> = {
  exact_duplicate: 'دواء مكرر بالكامل',
  barcode_conflict: 'تعارض باركود مسجل لدواء آخر',
  multiple_brands_same_ingredient: 'أسماء تجارية متعددة لنفس المادة الفعالة',
  same_ingredient_different_strength: 'نفس المادة الفعالة بتركيز مختلف',
  same_ingredient_different_form: 'نفس المادة الفعالة بشكل صيدلاني مختلف',
  same_ingredient_different_route: 'نفس المادة الفعالة بطريق إعطاء مختلف',
  different_combination: 'تركيبة دوائية مختلفة',
  brand_similarity_only: 'تشابه في الاسم التجاري فقط',
  ambiguous_overlap: 'تشابه جزئي يحتاج إلى مراجعة قبل الحفظ',
  packaging_visual_similarity: 'تشابه بصري محتمل في العبوة',
  distinct: 'دواء مختلف ومستقل',
};

// Known pharmacological synonyms (Arabic/English/INN/USAN equivalents) -> canonical English key
const GENERIC_SYNONYMS: Record<string, string> = {
  // Analgesics & NSAIDs
  paracetamol: 'paracetamol',
  acetaminophen: 'paracetamol',
  apap: 'paracetamol',
  باراسيتامول: 'paracetamol',
  البراسيتامول: 'paracetamol',
  اسيتامينوفين: 'paracetamol',
  ibuprofen: 'ibuprofen',
  ايبوبروفين: 'ibuprofen',
  بروفين: 'ibuprofen',
  diclofenac: 'diclofenac',
  ديكلوفيناك: 'diclofenac',
  aspirin: 'acetylsalicylic acid',
  acetylsalicylic: 'acetylsalicylic acid',
  'acetylsalicylic acid': 'acetylsalicylic acid',
  اسبرين: 'acetylsalicylic acid',
  حمضاسيتيلساليسيليك: 'acetylsalicylic acid',
  naproxen: 'naproxen',
  نابروكسين: 'naproxen',
  celecoxib: 'celecoxib',
  سيليكوكسيب: 'celecoxib',
  meloxicam: 'meloxicam',
  ميلوكسيكام: 'meloxicam',
  ketoprofen: 'ketoprofen',
  كيتوبروفين: 'ketoprofen',
  tramadol: 'tramadol',
  ترامادول: 'tramadol',
  // Antibiotics
  amoxicillin: 'amoxicillin',
  amoxycillin: 'amoxicillin',
  اموكسيسيلين: 'amoxicillin',
  أموكسيسيلين: 'amoxicillin',
  اموكسيسيللين: 'amoxicillin',
  clavulanate: 'clavulanic acid',
  'clavulanic acid': 'clavulanic acid',
  كلافولانات: 'clavulanic acid',
  'حمض الكلافولانيك': 'clavulanic acid',
  كلافولانيك: 'clavulanic acid',
  azithromycin: 'azithromycin',
  ازيثرومايسين: 'azithromycin',
  أزيثرومايسين: 'azithromycin',
  ازيثروميسين: 'azithromycin',
  ciprofloxacin: 'ciprofloxacin',
  سيبروفلوكساسين: 'ciprofloxacin',
  levofloxacin: 'levofloxacin',
  ليفوفلوكساسين: 'levofloxacin',
  cefixime: 'cefixime',
  سيفيكسيم: 'cefixime',
  ceftriaxone: 'ceftriaxone',
  سيفترياكسون: 'ceftriaxone',
  cefuroxime: 'cefuroxime',
  سيفوروكسيم: 'cefuroxime',
  cephalexin: 'cefalexin',
  cefalexin: 'cefalexin',
  سيفاليكسين: 'cefalexin',
  clarithromycin: 'clarithromycin',
  كلاريثرومايسين: 'clarithromycin',
  metronidazole: 'metronidazole',
  ميترونيدازول: 'metronidazole',
  doxycycline: 'doxycycline',
  دوكسيسيكلين: 'doxycycline',
  aciclovir: 'aciclovir',
  acyclovir: 'aciclovir',
  اسيكوفير: 'aciclovir',
  اسيكلوفير: 'aciclovir',
  // Cardiovascular
  candesartan: 'candesartan',
  كانديسارتان: 'candesartan',
  كانديسارتين: 'candesartan',
  valsartan: 'valsartan',
  فالسارتان: 'valsartan',
  losartan: 'losartan',
  لوسارتان: 'losartan',
  لوزارتان: 'losartan',
  amlodipine: 'amlodipine',
  املوديبين: 'amlodipine',
  أملوديبين: 'amlodipine',
  atorvastatin: 'atorvastatin',
  اتورفاستاتين: 'atorvastatin',
  أتورفاستاتين: 'atorvastatin',
  rosuvastatin: 'rosuvastatin',
  روسوفاستاتين: 'rosuvastatin',
  روزوفاستاتين: 'rosuvastatin',
  bisoprolol: 'bisoprolol',
  بيسوبرولول: 'bisoprolol',
  metoprolol: 'metoprolol',
  ميتوبرولول: 'metoprolol',
  lisinopril: 'lisinopril',
  ليسينوبريل: 'lisinopril',
  ramipril: 'ramipril',
  راميبريل: 'ramipril',
  enalapril: 'enalapril',
  اينالابريل: 'enalapril',
  furosemide: 'furosemide',
  frusemide: 'furosemide',
  فوروسيميد: 'furosemide',
  فيوروسيميد: 'furosemide',
  hydrochlorothiazide: 'hydrochlorothiazide',
  hctz: 'hydrochlorothiazide',
  هيدروكلوروثيازيد: 'hydrochlorothiazide',
  clopidogrel: 'clopidogrel',
  كلوبيدوجريل: 'clopidogrel',
  كلوبيدوغريل: 'clopidogrel',
  apixaban: 'apixaban',
  ابيكسابان: 'apixaban',
  rivaroxaban: 'rivaroxaban',
  ريفاروكسابان: 'rivaroxaban',
  warfarin: 'warfarin',
  وارفارين: 'warfarin',
  // GI / Endocrine / Respiratory / CNS / Allergy
  omeprazole: 'omeprazole',
  اوميبرازول: 'omeprazole',
  أوميبرازول: 'omeprazole',
  esomeprazole: 'esomeprazole',
  ايزوميبرازول: 'esomeprazole',
  إيزوميبرازول: 'esomeprazole',
  pantoprazole: 'pantoprazole',
  بانتوبرازول: 'pantoprazole',
  lansoprazole: 'lansoprazole',
  لانسوبرازول: 'lansoprazole',
  metformin: 'metformin',
  ميتفورمين: 'metformin',
  sitagliptin: 'sitagliptin',
  سيتاجليبتين: 'sitagliptin',
  empagliflozin: 'empagliflozin',
  امباغليفلوزين: 'empagliflozin',
  levothyroxine: 'levothyroxine',
  ليفوثيروكسين: 'levothyroxine',
  salbutamol: 'salbutamol',
  albuterol: 'salbutamol',
  سالبوتامول: 'salbutamol',
  البوتيرول: 'salbutamol',
  budesonide: 'budesonide',
  بوديسونيد: 'budesonide',
  montelukast: 'montelukast',
  مونتيلوكاست: 'montelukast',
  cetirizine: 'cetirizine',
  سيتيريزين: 'cetirizine',
  loratadine: 'loratadine',
  لوراتادين: 'loratadine',
  desloratadine: 'desloratadine',
  ديسلوراتادين: 'desloratadine',
  fexofenadine: 'fexofenadine',
  فيكسوفينادين: 'fexofenadine',
  chlorpheniramine: 'chlorpheniramine',
  كلورفينيرامين: 'chlorpheniramine',
  pseudoephedrine: 'pseudoephedrine',
  سودوإيفيدرين: 'pseudoephedrine',
  سودوايفيدرين: 'pseudoephedrine',
  lidocaine: 'lidocaine',
  lignocaine: 'lidocaine',
  ليدوكائين: 'lidocaine',
  epinephrine: 'epinephrine',
  adrenaline: 'epinephrine',
  ادينالين: 'epinephrine',
  ادرينالين: 'epinephrine',
  ابينفرين: 'epinephrine',
  prednisolone: 'prednisolone',
  بريدنيزولون: 'prednisolone',
  dexamethasone: 'dexamethasone',
  ديكساميثازون: 'dexamethasone',
  hydrocortisone: 'hydrocortisone',
  هيدروكورتيزون: 'hydrocortisone',
  betamethasone: 'betamethasone',
  بيتاميثازون: 'betamethasone',
  // Common combination shorthand expansions
  'co amoxiclav': 'amoxicillin+clavulanic acid',
  'coamoxiclav': 'amoxicillin+clavulanic acid',
  'amoxiclav': 'amoxicillin+clavulanic acid',
  'كو اموكسيكلاف': 'amoxicillin+clavulanic acid',
  'co trimoxazole': 'sulfamethoxazole+trimethoprim',
  'cotrimoxazole': 'sulfamethoxazole+trimethoprim',
};

const BRAND_SYNONYMS: Record<string, string> = {
  بنادول: 'panadol',
  بانادول: 'panadol',
  أدول: 'adol',
  ادول: 'adol',
  فيفادول: 'fevadol',
  اوغمنتين: 'augmentin',
  اوجمنتين: 'augmentin',
  أوجمنتين: 'augmentin',
  أموكسيل: 'amoxil',
  اموكسيل: 'amoxil',
  فولتارين: 'voltaren',
  كونكور: 'concor',
  نيكسيوم: 'nexium',
  نكسيوم: 'nexium',
  جلوكوفاج: 'glucophage',
  غلوكوفاج: 'glucophage',
  ليبيتور: 'lipitor',
  اتاكاند: 'atacand',
  أتكاند: 'atacand',
  زيرتك: 'zyrtec',
  كلاريتين: 'claritine',
  فنتولين: 'ventolin',
  فينتولين: 'ventolin',
  زيثروماكس: 'zithromax',
  موفيكول: 'movicol',
  بروفين: 'brufen',
};

const SALT_AND_FORMULATION_STOPWORDS = new Set([
  'sodium',
  'potassium',
  'calcium',
  'magnesium',
  'zinc',
  'aluminum',
  'aluminium',
  'hydrochloride',
  'hcl',
  'dihydrochloride',
  'maleate',
  'tartrate',
  'bitartrate',
  'fumarate',
  'hemifumarate',
  'mesylate',
  'besylate',
  'besilate',
  'benzoate',
  'phosphate',
  'disodium',
  'monosodium',
  'sulfate',
  'sulphate',
  'citrate',
  'succinate',
  'acetate',
  'lactate',
  'gluconate',
  'propionate',
  'valerate',
  'dipropionate',
  'butyrate',
  'furoate',
  'trihydrate',
  'dihydrate',
  'monohydrate',
  'anhydrous',
  'cilexetil',
  'medoxomil',
  'tromethamine',
  'lysine',
  'arginine',
  'acid',
  'صوديوم',
  'بوتاسيوم',
  'كالسيوم',
  'ماغنيسيوم',
  'هيدروكلوريد',
  'ماليات',
  'تارترات',
  'فومارات',
  'ميسيلات',
  'فوسفات',
  'سلفات',
  'سترات',
  'اسيتات',
  'ترايهيدرات',
  'ديهيدرات',
  'سيليكسيتيل',
]);

const MAX_CACHE_ENTRIES = 2500;
function cacheSet<K, V>(map: Map<K, V>, key: K, val: V): V {
  if (map.size >= MAX_CACHE_ENTRIES) {
    map.clear();
  }
  map.set(key, val);
  return val;
}

const baseTextCache = new Map<string, string>();
const phoneticLatinCache = new Map<string, string>();

export function normalizeBaseText(value?: string | null): string {
  if (!value) return '';
  const cached = baseTextCache.get(value);
  if (cached !== undefined) return cached;
  const result = value
    .trim()
    .toLowerCase()
    // Normalize Arabic-Indic digits to ASCII digits
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    // Remove Arabic diacritics & tatweel
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    // Unify Arabic letters
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\p{L}\p{N}\s.+/%-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cacheSet(baseTextCache, value, result);
}

const AR_TO_LATIN: Record<string, string> = {
  ا: 'a',
  ب: 'b',
  ت: 't',
  ث: 'th',
  ج: 'j',
  ح: 'h',
  خ: 'kh',
  د: 'd',
  ذ: 'z',
  ر: 'r',
  ز: 'z',
  س: 's',
  ش: 'sh',
  ص: 's',
  ض: 'd',
  ط: 't',
  ظ: 'z',
  ع: 'a',
  غ: 'gh',
  ف: 'f',
  ق: 'k',
  ك: 'k',
  ل: 'l',
  م: 'm',
  ن: 'n',
  ه: 'h',
  و: 'o',
  ي: 'i',
  پ: 'p',
  ڤ: 'v',
  چ: 'ch',
  گ: 'g',
};

export function transliterateToPhoneticLatin(value?: string | null): string {
  if (!value) return '';
  const cached = phoneticLatinCache.get(value);
  if (cached !== undefined) return cached;
  const norm = normalizeBaseText(value);
  if (!norm) return cacheSet(phoneticLatinCache, value, '');
  let out = '';
  for (const ch of norm) {
    if (ch in AR_TO_LATIN) {
      out += AR_TO_LATIN[ch];
    } else {
      out += ch;
    }
  }
  const result = out
    .replace(/ph/g, 'f')
    .replace(/qu/g, 'kw')
    .replace(/x/g, 'ks')
    .replace(/c([eiy])/g, 's$1')
    .replace(/c/g, 'k')
    .replace(/y/g, 'i')
    .replace(/w/g, 'o')
    .replace(/ou|oo|u/g, 'o')
    .replace(/ee|ea|ie|ei/g, 'i')
    .replace(/([a-z])\1+/g, '$1') // collapse double consonants/vowels e.g. ll->l without altering digits
    .replace(/\s+/g, ' ')
    .trim();
  return cacheSet(phoneticLatinCache, value, result);
}

function diceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
  const bigramsA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) || 0) + 1);
  }
  let matches = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const count = bigramsA.get(bg) || 0;
    if (count > 0) {
      matches++;
      bigramsA.set(bg, count - 1);
    }
  }
  return (2 * matches) / (a.length + b.length - 2);
}

// --- Barcode / GS1 Normalization (Pure TypeScript) ---

const barcodeVariantsCache = new Map<string, string[]>();

export function extractBarcodeVariants(rawInput?: string | null): string[] {
  const raw = (rawInput || '').trim();
  if (!raw) return [];
  const cached = barcodeVariantsCache.get(raw);
  if (cached !== undefined) return cached;

  const variants = new Set<string>();
  const addCode = (code?: string | null) => {
    const clean = (code || '').trim().toLowerCase();
    if (!clean) return;
    variants.add(clean);
    if (/^\d{12}$/.test(clean)) variants.add(`0${clean}`);
    else if (/^0\d{12}$/.test(clean)) variants.add(clean.slice(1));
    else if (/^0\d{13}$/.test(clean)) variants.add(clean.slice(1));
    else if (/^\d{13}$/.test(clean)) variants.add(`0${clean}`);
  };

  addCode(raw);
  const cleaned = raw.replace(/^\](d2|C1|Q3|e0)/i, '').replace(/^\x1d/, '');
  if (/^\(\d{2,4}\)/.test(cleaned)) {
    const matches = Array.from(cleaned.matchAll(/\((\d{2,4})\)([^()]+)/g));
    for (const m of matches) {
      if (m[1] === '01' || m[1] === '02') {
        addCode(m[2].replace(/\x1d/g, '').trim());
      }
    }
  } else if (/^01\d{14}/.test(cleaned)) {
    addCode(cleaned.slice(2, 16));
  }
  return cacheSet(barcodeVariantsCache, raw, Array.from(variants));
}

export function getCandidateBarcodes(input: ConflictDrugInput): string[] {
  const list: string[] = [];
  if (input.barcode?.trim()) list.push(input.barcode.trim());
  if (Array.isArray(input.barcodes)) {
    for (const b of input.barcodes) {
      if (b?.code?.trim()) list.push(b.code.trim());
    }
  }
  return Array.from(new Set(list));
}

export function barcodesOverlap(aList: string[], bList: string[]): string | null {
  for (const a of aList) {
    const varsA = extractBarcodeVariants(a);
    for (const b of bList) {
      const varsB = extractBarcodeVariants(b);
      if (varsA.some((va) => varsB.includes(va))) {
        return a;
      }
    }
  }
  return null;
}

// --- Dosage Form & Release Modifier Normalization ---

export interface CanonicalDosageForm {
  canonical: string;
  baseGroup: string;
  isExtendedRelease: boolean;
  isTopical: boolean;
  displayRaw: string;
}

const FORM_SYNONYMS: Array<[string, string, string[]]> = [
  ['er_tablet', 'tablet', ['er tablet', 'sr tablet', 'xr tablet', 'cr tablet', 'mr tablet', 'extended release tablet', 'sustained release tablet', 'controlled release tablet', 'modified release tablet', 'retard tablet', 'اقراص ممتده المفعول', 'قرص ممتد المفعول', 'اقراص مديده التاثير', 'ممتد المفعول']],
  ['odt_tablet', 'tablet', ['odt', 'orodispersible', 'dispersible tablet', 'orally disintegrating tablet', 'melt', 'اقراص فمويه سريعه الذوبان', 'اقراص تذوب بالفم']],
  ['chewable_tablet', 'tablet', ['chewable', 'chewable tablet', 'اقراص للمضغ', 'قرص للمضغ']],
  ['effervescent_tablet', 'tablet', ['effervescent', 'effervescent tablet', 'اقراص فواره', 'فوار']],
  ['tablet', 'tablet', ['tablet', 'tablets', 'tab', 'tabs', 'film coated tablet', 'coated tablet', 'caplet', 'caplets', 'اقراص', 'قرص', 'حبوب', 'حبه', 'اقراص مغلفه', 'قرص مغلف']],
  ['er_capsule', 'capsule', ['er capsule', 'sr capsule', 'xr capsule', 'extended release capsule', 'sustained release capsule', 'كبسولات ممتده المفعول']],
  ['capsule', 'capsule', ['capsule', 'capsules', 'cap', 'caps', 'softgel', 'كبسوله', 'كبسولات', 'كبسولة']],
  ['suspension', 'liquid_oral', ['suspension', 'oral suspension', 'dry suspension', 'powder for oral suspension', 'معلق', 'شراب معلق', 'معلق فموي']],
  ['syrup', 'liquid_oral', ['syrup', 'oral solution', 'elixir', 'شراب', 'محلول فموي']],
  ['eye_drops', 'eye_drops', ['eye drops', 'ophthalmic drops', 'ophthalmic solution', 'قطره عين', 'قطره للعين', 'قطرات للعين']],
  ['ear_drops', 'ear_drops', ['ear drops', 'otic drops', 'قطره اذن', 'قطره للاذن']],
  ['nasal_drops', 'nasal_drops', ['nasal drops', 'قطره انف', 'قطره للانف']],
  ['drops', 'drops', ['drops', 'drop', 'oral drops', 'قطره', 'قطرات', 'نقط']],
  ['injection', 'injection', ['injection', 'injectable', 'ampoule', 'ampoules', 'vial', 'vials', 'prefilled syringe', 'حقنه', 'حقن', 'امبول', 'امبوله', 'فيال', 'محقن']],
  ['cream', 'topical_semisolid', ['cream', 'كريم']],
  ['ointment', 'topical_semisolid', ['ointment', 'مرهم']],
  ['gel', 'topical_semisolid', ['gel', 'جل']],
  ['lotion', 'topical_semisolid', ['lotion', 'لوشن', 'غسول']],
  ['nasal_spray', 'nasal_spray', ['nasal spray', 'بخاخ انف', 'بخاخ للانف']],
  ['inhaler', 'inhaler', ['inhaler', 'mdi', 'dpi', 'nebulizer', 'respules', 'بخاخ استنشاق', 'بخاخ ربو', 'جهاز استنشاق', 'استنشاق']],
  ['spray', 'spray', ['spray', 'بخاخ', 'بخاخه']],
  ['suppository', 'suppository', ['suppository', 'suppositories', 'تحاميل', 'تحميله', 'لبوس', 'قمع']],
  ['patch', 'patch', ['patch', 'transdermal patch', 'لصقه', 'لصقات', 'لصقه جلديه']],
  ['powder', 'powder', ['powder', 'sachet', 'sachets', 'granules', 'بودره', 'مسحوق', 'اكياس', 'كيس']],
  ['solution', 'solution', ['solution', 'محلول']],
];

const dosageFormCache = new Map<string, CanonicalDosageForm>();
const EMPTY_DOSAGE_FORM: CanonicalDosageForm = {
  canonical: '',
  baseGroup: '',
  isExtendedRelease: false,
  isTopical: false,
  displayRaw: '',
};

export function normalizeDosageForm(raw?: string | null): CanonicalDosageForm {
  const displayRaw = (raw || '').trim();
  if (!displayRaw) return EMPTY_DOSAGE_FORM;
  const cached = dosageFormCache.get(displayRaw);
  if (cached !== undefined) return cached;

  const norm = normalizeBaseText(displayRaw);
  if (!norm) {
    return cacheSet(dosageFormCache, displayRaw, { ...EMPTY_DOSAGE_FORM, displayRaw });
  }

  const isER = /\b(er|sr|xr|cr|mr|xl|la|od|retard|sustained|extended|controlled|modified|depot)\b|ممتد|مديد/i.test(
    norm
  );
  const isTopical = /\b(topical|cream|ointment|gel|lotion|dermal|skin)\b|موضعي|كريم|مرهم|جل|جلدي/i.test(
    norm
  );

  // Specific match first
  for (const [canonical, baseGroup, aliases] of FORM_SYNONYMS) {
    if (aliases.some((alias) => norm === alias)) {
      return cacheSet(dosageFormCache, displayRaw, {
        canonical,
        baseGroup,
        isExtendedRelease: isER || canonical.startsWith('er_'),
        isTopical: isTopical || baseGroup === 'topical_semisolid',
        displayRaw,
      });
    }
  }
  for (const [canonical, baseGroup, aliases] of FORM_SYNONYMS) {
    if (aliases.some((alias) => norm.includes(alias))) {
      const resolvedCanonical =
        isER && (canonical === 'tablet' || canonical === 'capsule') ? `er_${canonical}` : canonical;
      return cacheSet(dosageFormCache, displayRaw, {
        canonical: resolvedCanonical,
        baseGroup,
        isExtendedRelease: isER || resolvedCanonical.startsWith('er_'),
        isTopical: isTopical || baseGroup === 'topical_semisolid',
        displayRaw,
      });
    }
  }

  return cacheSet(dosageFormCache, displayRaw, {
    canonical: norm,
    baseGroup: norm,
    isExtendedRelease: isER,
    isTopical,
    displayRaw,
  });
}

// --- Route of Administration Normalization ---

const ROUTE_SYNONYMS: Array<[string, string[]]> = [
  ['oral', ['oral', 'orally', 'po', 'by mouth', 'فموي', 'عن طريق الفم', 'بالفم', 'بلع']],
  ['iv', ['iv', 'intravenous', 'iv infusion', 'وريدي', 'عن طريق الوريد', 'بالوريد']],
  ['im', ['im', 'intramuscular', 'عضلي', 'عن طريق العضل', 'بالعضل']],
  ['sc', ['sc', 'subcutaneous', 'subq', 'تحت الجلد']],
  ['injection', ['parenteral', 'injection', 'حقن']],
  ['topical', ['topical', 'cutaneous', 'dermal', 'external', 'موضعي', 'للاستخدام الخارجي', 'جلدي']],
  ['ophthalmic', ['ophthalmic', 'ocular', 'eye', 'للعين', 'عيني']],
  ['otic', ['otic', 'aural', 'ear', 'للاذن', 'اذني']],
  ['nasal', ['nasal', 'intranasal', 'للانف', 'انفي']],
  ['inhalation', ['inhalation', 'inhaled', 'respiratory', 'استنشاق', 'عن طريق الاستنشاق']],
  ['rectal', ['rectal', 'rectally', 'شرجي', 'عن طريق الشرج']],
  ['vaginal', ['vaginal', 'vaginally', 'مهبلي', 'عن طريق المهبل']],
  ['sublingual', ['sublingual', 'sl', 'تحت اللسان']],
  ['transdermal', ['transdermal', 'عبر الجلد']],
];

export function normalizeRoute(raw?: string | null, fallbackForm?: CanonicalDosageForm): string {
  const norm = normalizeBaseText(raw);
  if (norm) {
    for (const [canonical, aliases] of ROUTE_SYNONYMS) {
      if (aliases.some((alias) => norm === alias || norm.includes(alias))) {
        return canonical;
      }
    }
    return norm;
  }
  // Safe route inference ONLY when dosage form unambiguously determines route
  if (fallbackForm) {
    if (fallbackForm.canonical === 'eye_drops') return 'ophthalmic';
    if (fallbackForm.canonical === 'ear_drops') return 'otic';
    if (fallbackForm.canonical === 'nasal_drops' || fallbackForm.canonical === 'nasal_spray') return 'nasal';
    if (fallbackForm.canonical === 'inhaler') return 'inhalation';
    if (fallbackForm.baseGroup === 'topical_semisolid') return 'topical';
  }
  return '';
}

// --- Strength Normalization & Conversion ---

export interface ParsedStrengthComponent {
  numeric: number;
  unit: string;
  baseValue: number; // normalized (mg for mass, ml for volume, iu for IU, % for pct)
  dimension: 'mass' | 'volume' | 'iu' | 'percent' | 'other';
}

export interface NormalizedStrength {
  raw: string;
  signature: string;
  components: ParsedStrengthComponent[];
}

function normalizeUnitToken(u: string): string {
  const clean = normalizeBaseText(u).replace(/\./g, '').replace(/\s+/g, '');
  if (!clean) return '';
  if (['mg', 'ملغ', 'مجم', 'ملجم', 'مليجرام', 'ملليغرام'].includes(clean)) return 'mg';
  if (['g', 'gm', 'gram', 'grams', 'جم', 'غ', 'غرام', 'جرام'].includes(clean)) return 'g';
  if (['mcg', 'ug', 'microgram', 'مكغ', 'مكجم', 'ميكروغرام', 'ميكروجرام'].includes(clean)) return 'mcg';
  if (['kg', 'كجم', 'كغ'].includes(clean)) return 'kg';
  if (['ml', 'cc', 'مل', 'ملل', 'مليلتر'].includes(clean)) return 'ml';
  if (['l', 'liter', 'لتر'].includes(clean)) return 'l';
  if (['iu', 'ui', 'وحدة', 'وحدةدولية'].includes(clean)) return 'iu';
  if (['meq', 'ملي مكافئ'].includes(clean)) return 'meq';
  if (clean === '%') return '%';
  return clean;
}

function toBaseComponent(num: number, unit: string): ParsedStrengthComponent {
  const normU = normalizeUnitToken(unit);
  if (normU === 'g') {
    return { numeric: num, unit: normU, baseValue: num * 1000, dimension: 'mass' };
  }
  if (normU === 'kg') {
    return { numeric: num, unit: normU, baseValue: num * 1_000_000, dimension: 'mass' };
  }
  if (normU === 'mg') {
    return { numeric: num, unit: normU, baseValue: num, dimension: 'mass' };
  }
  if (normU === 'mcg') {
    return { numeric: num, unit: normU, baseValue: num / 1000, dimension: 'mass' };
  }
  if (normU === 'l') {
    return { numeric: num, unit: normU, baseValue: num * 1000, dimension: 'volume' };
  }
  if (normU === 'ml') {
    return { numeric: num, unit: normU, baseValue: num, dimension: 'volume' };
  }
  if (normU === 'iu') {
    return { numeric: num, unit: normU, baseValue: num, dimension: 'iu' };
  }
  if (normU === '%') {
    return { numeric: num, unit: normU, baseValue: num, dimension: 'percent' };
  }
  return { numeric: num, unit: normU, baseValue: num, dimension: 'other' };
}

const strengthCache = new Map<string, NormalizedStrength>();
const EMPTY_STRENGTH: NormalizedStrength = { raw: '', signature: '', components: [] };

export function normalizeStrength(raw?: string | null): NormalizedStrength {
  const cleanRaw = (raw || '').trim();
  if (!cleanRaw) return EMPTY_STRENGTH;
  const cached = strengthCache.get(cleanRaw);
  if (cached !== undefined) return cached;

  const norm = normalizeBaseText(cleanRaw)
    .replace(/,/g, '')
    .replace(/\s+/g, ' ');
  if (!norm) {
    return cacheSet(strengthCache, cleanRaw, { raw: cleanRaw, signature: '', components: [] });
  }

  // Handle concentration ratios like "250 mg / 5 ml" or "500mg/125mg"
  const tokenRegex =
    /(\d+(?:\.\d+)?)\s*(mcg|ug|mg|gm|g|kg|ml|cc|l|iu|ui|meq|%|ملغ|مجم|ملجم|مليجرام|ميكروغرام|مكجم|غرام|جرام|جم|غ|مل|لتر|وحدة(?:\s*دولية)?)?/gi;
  const components: ParsedStrengthComponent[] = [];
  let lastUnit = '';
  const rawTokens: Array<{ num: number; unit: string }> = [];

  for (const match of norm.matchAll(tokenRegex)) {
    const num = Number(match[1]);
    if (!Number.isFinite(num)) continue;
    const unit = normalizeUnitToken(match[2] || '');
    if (unit) lastUnit = unit;
    rawTokens.push({ num, unit });
  }

  // Propagate trailing unit backwards to multi-strength strings like "500/125 mg"
  let trailingUnit = '';
  for (let i = rawTokens.length - 1; i >= 0; i--) {
    if (rawTokens[i].unit) {
      trailingUnit = rawTokens[i].unit;
    } else if (trailingUnit) {
      rawTokens[i].unit = trailingUnit;
    } else if (lastUnit) {
      rawTokens[i].unit = lastUnit;
    }
  }

  for (const tok of rawTokens) {
    components.push(toBaseComponent(tok.num, tok.unit));
  }

  // If ratio per ml (like 250mg/5ml vs 50mg/ml), calculate simplified ratio signature too
  const sigParts = components.map((c) => {
    const valStr = Number(c.baseValue.toFixed(6)).toString();
    const dimTag =
      c.dimension === 'mass'
        ? 'mg'
        : c.dimension === 'volume'
          ? 'ml'
          : c.dimension === 'iu'
            ? 'iu'
            : c.dimension === 'percent'
              ? '%'
              : c.unit;
    return `${valStr}${dimTag}`;
  });

  return cacheSet(strengthCache, cleanRaw, {
    raw: cleanRaw,
    signature: sigParts.join('+'),
    components,
  });
}

export function compareStrengths(
  aRaw?: string | null,
  bRaw?: string | null,
  aFallbackIngs?: ConflictCandidateIngredient[],
  bFallbackIngs?: ConflictCandidateIngredient[]
): 'exact' | 'different' | 'missing_one' | 'both_missing' {
  const buildEffectiveStrength = (
    mainRaw?: string | null,
    ings?: ConflictCandidateIngredient[]
  ): NormalizedStrength => {
    const main = normalizeStrength(mainRaw);
    if (main.components.length > 0) return main;
    if (Array.isArray(ings) && ings.length > 0) {
      const joined = ings
        .map((i) => `${(i.strength || '').trim()} ${(i.unit || '').trim()}`.trim())
        .filter(Boolean)
        .join(' + ');
      return normalizeStrength(joined);
    }
    return main;
  };

  const sa = buildEffectiveStrength(aRaw, aFallbackIngs);
  const sb = buildEffectiveStrength(bRaw, bFallbackIngs);

  if (sa.components.length === 0 && sb.components.length === 0) return 'both_missing';
  if (sa.components.length === 0 || sb.components.length === 0) return 'missing_one';

  if (sa.signature === sb.signature) return 'exact';

  // Handle concentration equivalence: e.g. 250mg/5ml == 50mg/1ml (only when 2 components: mass + volume)
  const isConcentration = (s: NormalizedStrength) =>
    s.components.length === 2 &&
    s.components[0].dimension === 'mass' &&
    s.components[1].dimension === 'volume' &&
    s.components[1].baseValue > 0;
  if (isConcentration(sa) && isConcentration(sb)) {
    const ratioA = sa.components[0].baseValue / sa.components[1].baseValue;
    const ratioB = sb.components[0].baseValue / sb.components[1].baseValue;
    if (Math.abs(ratioA - ratioB) < 0.001) return 'exact';
  }

  // Handle order-independent multi-ingredient strengths of same count e.g. "500+125 mg" vs "125+500 mg"
  if (sa.components.length === sb.components.length) {
    const sortedA = sa.components.map((c) => `${Number(c.baseValue.toFixed(6))}:${c.dimension}`).sort();
    const sortedB = sb.components.map((c) => `${Number(c.baseValue.toFixed(6))}:${c.dimension}`).sort();
    if (sortedA.every((v, idx) => v === sortedB[idx])) return 'exact';
  }

  return 'different';
}

// --- Brand Name Normalization ---

export interface NormalizedBrand {
  raw: string;
  base: string;
  strippedStrength: string;
  phonetic: string;
  canonicalSynonym: string;
}

const brandCache = new Map<string, NormalizedBrand>();
const EMPTY_BRAND: NormalizedBrand = {
  raw: '',
  base: '',
  strippedStrength: '',
  phonetic: '',
  canonicalSynonym: '',
};

export function normalizeBrandName(raw?: string | null, knownStrength?: string | null): NormalizedBrand {
  const cleanRaw = (raw || '').trim();
  if (!cleanRaw) return EMPTY_BRAND;
  const cacheKey = `${cleanRaw}\0${knownStrength || ''}`;
  const cached = brandCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const base = normalizeBaseText(cleanRaw);
  if (!base) {
    return cacheSet(brandCache, cacheKey, { ...EMPTY_BRAND, raw: cleanRaw });
  }

  const synonymHit = BRAND_SYNONYMS[base] || BRAND_SYNONYMS[base.replace(/\s+/g, '')];

  // Strip strength tokens & dosage suffixes from brand (e.g., "Panadol 500 mg Tablets" -> "panadol")
  let stripped = base
    .replace(/\b\d+(?:\.\d+)?\s*(?:mg|mcg|ug|g|gm|ml|iu|%|ملغ|مجم|جم|مل)\b/gi, ' ')
    .replace(/\b(?:tablet|tablets|tab|tabs|capsule|capsules|cap|syrup|cream|gel|drops|sr|xr|er|od|extra|advance|forte|plus)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (knownStrength) {
    const ns = normalizeStrength(knownStrength);
    for (const comp of ns.components) {
      stripped = stripped.replace(new RegExp(`\\b${comp.numeric}\\b`, 'g'), ' ').trim();
    }
  }
  if (!stripped) stripped = base;

  const baseToken = synonymHit || stripped;
  const phonetic = transliterateToPhoneticLatin(baseToken).replace(/\s+/g, '');

  return cacheSet(brandCache, cacheKey, {
    raw: cleanRaw,
    base,
    strippedStrength: baseToken,
    phonetic,
    canonicalSynonym: synonymHit || '',
  });
}

export function compareBrands(
  aRaw?: string | null,
  bRaw?: string | null,
  aStrength?: string | null,
  bStrength?: string | null
): 'exact' | 'similar' | 'different' | 'missing' {
  const a = normalizeBrandName(aRaw, aStrength);
  const b = normalizeBrandName(bRaw, bStrength);
  if (!a.base || !b.base) return 'missing';

  if (a.base === b.base) return 'exact';
  if (a.canonicalSynonym && b.canonicalSynonym && a.canonicalSynonym === b.canonicalSynonym) {
    return 'exact';
  }
  if (a.strippedStrength === b.strippedStrength || (a.phonetic && b.phonetic && a.phonetic === b.phonetic)) {
    // Watch out for suffixes like Extra / Advance / Plus vs Plain when both had distinct suffixes
    const modA = /\b(extra|advance|plus|forte|cold|flu|night|kids|junior|اكسترا|ادفانس|بلس|فورت)\b/i.test(a.base);
    const modB = /\b(extra|advance|plus|forte|cold|flu|night|kids|junior|اكسترا|ادفانس|بلس|فورت)\b/i.test(b.base);
    if (modA !== modB) return 'similar';
    return 'exact';
  }
  const sim = Math.max(
    diceSimilarity(a.strippedStrength, b.strippedStrength),
    diceSimilarity(a.phonetic, b.phonetic)
  );
  if (sim >= 0.84) return 'similar';
  return 'different';
}

// --- Active Ingredients & Multi-Ingredient Composition Canonicalization ---

// Precompute English phonetic synonym entries once at module initialization
const PRECOMPUTED_EN_SYNONYM_PHONETICS: Array<{ phonetic: string; tokens: string[] }> = (() => {
  const list: Array<{ phonetic: string; tokens: string[] }> = [];
  for (const [k, canon] of Object.entries(GENERIC_SYNONYMS)) {
    if (/^[a-z\s-]+$/.test(k)) {
      const kPhon = transliterateToPhoneticLatin(k);
      if (kPhon) {
        list.push({
          phonetic: kPhon,
          tokens: canon.includes('+') ? canon.split('+').map((s) => s.trim()).filter(Boolean) : [canon],
        });
      }
    }
  }
  return list;
})();

const singleIngredientCache = new Map<string, string[]>();

function canonicalizeSingleIngredientName(raw: string): string[] {
  const cached = singleIngredientCache.get(raw);
  if (cached !== undefined) return cached;

  const base = normalizeBaseText(raw)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b\d+(?:\.\d+)?\s*(?:mg|mcg|ug|g|gm|ml|iu|%|ملغ|مجم|جم|مل)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!base) return cacheSet(singleIngredientCache, raw, []);

  // Direct multi-ingredient shorthand (e.g., co-amoxiclav)
  const synFull = GENERIC_SYNONYMS[base] || GENERIC_SYNONYMS[base.replace(/-/g, ' ')];
  if (synFull && synFull.includes('+')) {
    return cacheSet(
      singleIngredientCache,
      raw,
      synFull.split('+').map((s) => s.trim()).filter(Boolean)
    );
  }
  if (synFull) return cacheSet(singleIngredientCache, raw, [synFull]);

  // Strip common pharmaceutical salts (trihydrate, sodium, hcl...)
  const words = base
    .split(/[\s-]+/)
    .map((w) => w.trim())
    .filter((w) => w && !SALT_AND_FORMULATION_STOPWORDS.has(w));
  const core = words.join(' ').trim() || base;

  const synCore = GENERIC_SYNONYMS[core] || GENERIC_SYNONYMS[core.replace(/\s+/g, '')];
  if (synCore && synCore.includes('+')) {
    return cacheSet(
      singleIngredientCache,
      raw,
      synCore.split('+').map((s) => s.trim()).filter(Boolean)
    );
  }
  if (synCore) return cacheSet(singleIngredientCache, raw, [synCore]);

  const phonetic = transliterateToPhoneticLatin(core);
  if (phonetic) {
    for (const entry of PRECOMPUTED_EN_SYNONYM_PHONETICS) {
      if (entry.phonetic === phonetic || diceSimilarity(entry.phonetic, phonetic) >= 0.91) {
        return cacheSet(singleIngredientCache, raw, entry.tokens);
      }
    }
  }

  return cacheSet(singleIngredientCache, raw, [phonetic || core]);
}

export function extractCanonicalIngredients(input: ConflictDrugInput): string[] {
  const tokens: string[] = [];

  if (Array.isArray(input.ingredients) && input.ingredients.length > 0) {
    for (const ing of input.ingredients) {
      const name = (ing?.name || '').trim();
      if (!name) continue;
      for (const piece of name.split(/\s*(?:\+|&|\/|\band\b|\bwith\b|\bو\b)\s*/i)) {
        tokens.push(...canonicalizeSingleIngredientName(piece));
      }
    }
  }

  if (tokens.length === 0 && input.genericName?.trim()) {
    for (const piece of input.genericName.split(/\s*(?:\+|&|\/|\band\b|\bwith\b|\bو\b)\s*/i)) {
      tokens.push(...canonicalizeSingleIngredientName(piece));
    }
  }

  if (tokens.length === 0 && input.fullComposition?.trim()) {
    // Only take substance lines/tokens before excipients if composition provided and generic empty
    const firstSegment = input.fullComposition.split(/[;\n]/)[0] || input.fullComposition;
    for (const piece of firstSegment.split(/\s*(?:\+|&|\band\b)\s*/i)) {
      tokens.push(...canonicalizeSingleIngredientName(piece));
    }
  }

  return Array.from(new Set(tokens.filter(Boolean))).sort();
}

export function compareIngredientCompositions(
  ingsA: string[],
  ingsB: string[]
): {
  status: 'exact' | 'similar_overlap' | 'different_count' | 'different' | 'missing';
  sharedCount: number;
  similarity: number;
} {
  if (ingsA.length === 0 || ingsB.length === 0) {
    return { status: 'missing', sharedCount: 0, similarity: 0 };
  }

  const matchedB = new Set<number>();
  let exactMatches = 0;
  let fuzzyMatches = 0;

  for (const a of ingsA) {
    let bestIdx = -1;
    let bestSim = 0;
    for (let j = 0; j < ingsB.length; j++) {
      if (matchedB.has(j)) continue;
      const b = ingsB[j];
      if (a === b) {
        bestIdx = j;
        bestSim = 1;
        break;
      }
      const sim = diceSimilarity(a, b);
      if (sim > bestSim) {
        bestSim = sim;
        bestIdx = j;
      }
    }
    if (bestIdx !== -1 && bestSim >= 0.87) {
      matchedB.add(bestIdx);
      if (bestSim >= 0.99) exactMatches++;
      else fuzzyMatches++;
    }
  }

  const totalMatched = exactMatches + fuzzyMatches;
  if (totalMatched === 0) {
    return { status: 'different', sharedCount: 0, similarity: 0 };
  }

  const unionSize = new Set([...ingsA, ...ingsB]).size;
  const jaccard = totalMatched / Math.max(ingsA.length, ingsB.length, unionSize - totalMatched);

  if (ingsA.length !== ingsB.length) {
    // E.g. Amoxicillin (1) vs Amoxicillin + Clavulanic Acid (2) -> NEVER duplicate!
    return { status: 'different_count', sharedCount: totalMatched, similarity: jaccard };
  }

  if (totalMatched === ingsA.length) {
    return {
      status: exactMatches === ingsA.length ? 'exact' : 'similar_overlap',
      sharedCount: totalMatched,
      similarity: exactMatches === ingsA.length ? 1 : 0.92,
    };
  }

  return { status: 'similar_overlap', sharedCount: totalMatched, similarity: jaccard };
}

function buildComparisonRows(
  existing: ConflictDrugInput,
  candidate: ConflictDrugInput,
  ingsA: string[],
  ingsB: string[],
  formA: CanonicalDosageForm,
  formB: CanonicalDosageForm,
  routeA: string,
  routeB: string
): ConflictComparisonRow[] {
  const ingComp = compareIngredientCompositions(ingsA, ingsB);
  const strengthStatus = compareStrengths(
    existing.strength,
    candidate.strength,
    existing.ingredients,
    candidate.ingredients
  );
  const brandStatus = compareBrands(
    existing.brandName,
    candidate.brandName,
    existing.strength,
    candidate.strength
  );

  const mapBrandStatus = (): ConflictComparisonRow['status'] => {
    if (brandStatus === 'exact') return 'match';
    if (brandStatus === 'similar') return 'partial';
    if (brandStatus === 'missing') return 'missing';
    return 'different';
  };

  const mapIngStatus = (): ConflictComparisonRow['status'] => {
    if (ingComp.status === 'exact') return 'match';
    if (ingComp.status === 'similar_overlap') return 'partial';
    if (ingComp.status === 'missing') return 'missing';
    return 'different';
  };

  const mapStrengthStatus = (): ConflictComparisonRow['status'] => {
    if (strengthStatus === 'exact') return 'match';
    if (strengthStatus === 'missing_one' || strengthStatus === 'both_missing') return 'missing';
    return 'different';
  };

  const mapFormStatus = (): ConflictComparisonRow['status'] => {
    if (!formA.canonical || !formB.canonical) return 'missing';
    return formA.canonical === formB.canonical ? 'match' : 'different';
  };

  const mapRouteStatus = (): ConflictComparisonRow['status'] => {
    if (!routeA || !routeB) return 'missing';
    return routeA === routeB ? 'match' : 'different';
  };

  const existingBarcodes = getCandidateBarcodes(existing).join(' / ') || '—';
  const candidateBarcodes = getCandidateBarcodes(candidate).join(' / ') || '—';
  const bcOverlap = barcodesOverlap(getCandidateBarcodes(existing), getCandidateBarcodes(candidate));

  const formatIngs = (d: ConflictDrugInput, canonical: string[]) => {
    if (Array.isArray(d.ingredients) && d.ingredients.length > 0) {
      return d.ingredients
        .map((i) => `${i.name || ''}${i.strength ? ` (${i.strength})` : ''}`.trim())
        .filter(Boolean)
        .join(' + ');
    }
    return d.genericName?.trim() || canonical.join(' + ') || '—';
  };

  const mfgA = normalizeBaseText(existing.manufacturer);
  const mfgB = normalizeBaseText(candidate.manufacturer);

  return [
    {
      fieldKey: 'genericName',
      labelAr: 'الاسم العلمي',
      existingValue: existing.genericName?.trim() || '—',
      candidateValue: candidate.genericName?.trim() || '—',
      status: mapIngStatus(),
    },
    {
      fieldKey: 'ingredients',
      labelAr: 'المواد الفعالة (والعدد)',
      existingValue: `${formatIngs(existing, ingsA)} [${ingsA.length || 0}]`,
      candidateValue: `${formatIngs(candidate, ingsB)} [${ingsB.length || 0}]`,
      status:
        ingsA.length !== ingsB.length && (ingsA.length > 0 || ingsB.length > 0)
          ? 'different'
          : mapIngStatus(),
    },
    {
      fieldKey: 'strength',
      labelAr: 'التركيز / القوة',
      existingValue: existing.strength?.trim() || '—',
      candidateValue: candidate.strength?.trim() || '—',
      status: mapStrengthStatus(),
    },
    {
      fieldKey: 'dosageForm',
      labelAr: 'الشكل الصيدلاني',
      existingValue: existing.dosageForm?.trim() || '—',
      candidateValue: candidate.dosageForm?.trim() || '—',
      status: mapFormStatus(),
    },
    {
      fieldKey: 'administration',
      labelAr: 'طريق الإعطاء',
      existingValue: existing.administration?.trim() || routeA || '—',
      candidateValue: candidate.administration?.trim() || routeB || '—',
      status: mapRouteStatus(),
    },
    {
      fieldKey: 'brandName',
      labelAr: 'الاسم التجاري',
      existingValue: existing.brandName?.trim() || '—',
      candidateValue: candidate.brandName?.trim() || '—',
      status: mapBrandStatus(),
    },
    {
      fieldKey: 'manufacturer',
      labelAr: 'الشركة المصنعة',
      existingValue: existing.manufacturer?.trim() || '—',
      candidateValue: candidate.manufacturer?.trim() || '—',
      status: !mfgA || !mfgB ? 'missing' : mfgA === mfgB ? 'match' : 'different',
    },
    {
      fieldKey: 'barcode',
      labelAr: 'الباركود',
      existingValue: existingBarcodes,
      candidateValue: candidateBarcodes,
      status:
        !getCandidateBarcodes(existing).length || !getCandidateBarcodes(candidate).length
          ? 'missing'
          : bcOverlap
            ? 'match'
            : 'different',
    },
  ];
}

// --- Core Evaluation Engine ---

export function evaluateDrugConflict<T extends ConflictDrugInput>(
  candidate: ConflictDrugInput,
  existingDrugs: T[],
  options?: {
    excludeDrugId?: string;
    barcodeExceptionReason?: string;
    packagingAdvisories?: PackagingImageMatchAdvisory[];
  }
): DrugConflictEvaluationResult<T> {
  const effectiveExclude = options?.excludeDrugId || candidate.id;
  const candidateBarcodes = getCandidateBarcodes(candidate);
  const candIngs = extractCanonicalIngredients(candidate);
  const candForm = normalizeDosageForm(candidate.dosageForm);
  const candRoute = normalizeRoute(candidate.administration, candForm);
  const candBrand = normalizeBrandName(candidate.brandName, candidate.strength);

  let barcodeConflictDrug: T | null = null;
  let matchedBarcodeValue: string | undefined;

  const confirmedMatches: EvaluatedMatchItem<T>[] = [];
  const reviewMatches: EvaluatedMatchItem<T>[] = [];
  const relatedDistinctMatches: EvaluatedMatchItem<T>[] = [];

  for (const existing of existingDrugs) {
    if (effectiveExclude && existing.id === effectiveExclude) continue;

    const existingBarcodes = getCandidateBarcodes(existing);
    const barcodeHit = barcodesOverlap(candidateBarcodes, existingBarcodes);

    const exIngs = extractCanonicalIngredients(existing);
    const exForm = normalizeDosageForm(existing.dosageForm);
    const exRoute = normalizeRoute(existing.administration, exForm);

    const ingComp = compareIngredientCompositions(candIngs, exIngs);
    const strengthComp = compareStrengths(
      candidate.strength,
      existing.strength,
      candidate.ingredients,
      existing.ingredients
    );
    const brandComp = compareBrands(
      candidate.brandName,
      existing.brandName,
      candidate.strength,
      existing.strength
    );

    const formExact = Boolean(candForm.canonical && exForm.canonical && candForm.canonical === exForm.canonical);
    const formDifferent = Boolean(
      candForm.canonical && exForm.canonical && candForm.canonical !== exForm.canonical
    );
    const formMissingOne = Boolean(candForm.canonical) !== Boolean(exForm.canonical);

    const routeExact = Boolean(candRoute && exRoute && candRoute === exRoute);
    const routeDifferent = Boolean(candRoute && exRoute && candRoute !== exRoute);

    // Fast skip before building Arabic comparison rows / explanatory strings when no overlap or conflict exists
    const isHardBarcodeHit = Boolean(barcodeHit && !options?.barcodeExceptionReason?.trim());
    const hasRelevantBrandMatch = brandComp === 'exact' || brandComp === 'similar';
    if (!isHardBarcodeHit) {
      if (ingComp.status === 'different' && !hasRelevantBrandMatch) {
        continue;
      }
      if (
        ingComp.status === 'missing' &&
        !(hasRelevantBrandMatch && strengthComp !== 'different' && !formDifferent && !routeDifferent)
      ) {
        continue;
      }
    }

    // Build human-readable similarities & differences in Arabic ONLY for matching/related drugs
    const similaritiesAr: string[] = [];
    const differencesAr: string[] = [];

    if (barcodeHit) {
      similaritiesAr.push(`تطابق الباركود (${barcodeHit})`);
    } else if (candidateBarcodes.length > 0 && existingBarcodes.length > 0) {
      differencesAr.push('اختلاف رقم الباركود');
    }

    if (ingComp.status === 'exact') {
      similaritiesAr.push('نفس المادة الفعالة والتركيبة الدوائية');
    } else if (ingComp.status === 'similar_overlap') {
      similaritiesAr.push('تشابه جزئي في الاسم العلمي أو المادة الفعالة');
    } else if (ingComp.status === 'different_count') {
      similaritiesAr.push('تشترك في مادة فعالة أساسية');
      differencesAr.push(
        `اختلاف عدد المواد الفعالة (${candIngs.length} مقابل ${exIngs.length} — تركيبة مختلفة)`
      );
    } else if (ingComp.status === 'different') {
      differencesAr.push('اختلاف المادة الفعالة / التركيبة الدوائية');
    }

    if (strengthComp === 'exact') {
      similaritiesAr.push(`نفس التركيز (${candidate.strength || existing.strength})`);
    } else if (strengthComp === 'different') {
      differencesAr.push(
        `اختلاف التركيز (${existing.strength || 'غير محدد'} مقابل ${candidate.strength || 'غير محدد'})`
      );
    } else if (strengthComp === 'missing_one') {
      differencesAr.push('التركيز غير مكتمل في أحد السجلين');
    }

    if (formExact) {
      similaritiesAr.push(`نفس الشكل الصيدلاني (${candidate.dosageForm || existing.dosageForm})`);
    } else if (formDifferent) {
      differencesAr.push(
        `اختلاف الشكل الصيدلاني (${existing.dosageForm || '—'} مقابل ${candidate.dosageForm || '—'})`
      );
    } else if (formMissingOne) {
      differencesAr.push('الشكل الصيدلاني غير محدد في أحد السجلين');
    }

    if (routeExact) {
      similaritiesAr.push(`نفس طريق الإعطاء (${candidate.administration || existing.administration || candRoute})`);
    } else if (routeDifferent) {
      differencesAr.push(
        `اختلاف طريق الإعطاء (${existing.administration || exRoute} مقابل ${candidate.administration || candRoute})`
      );
    }

    if (brandComp === 'exact') {
      similaritiesAr.push(`نفس الاسم التجاري (${existing.brandName || candidate.brandName})`);
    } else if (brandComp === 'similar') {
      similaritiesAr.push(
        `تشابه قريب في الاسم التجاري (${existing.brandName} ↔ ${candidate.brandName})`
      );
    } else if (brandComp === 'different') {
      differencesAr.push(
        `اختلاف الاسم التجاري (${existing.brandName || '—'} مقابل ${candidate.brandName || '—'})`
      );
    }

    const comparisonRows = buildComparisonRows(
      existing,
      candidate,
      candIngs,
      exIngs,
      candForm,
      exForm,
      candRoute,
      exRoute
    );

    // --- Priority 1: Hard Barcode Conflict ---
    if (isHardBarcodeHit && barcodeHit) {
      if (!barcodeConflictDrug) {
        barcodeConflictDrug = existing;
        matchedBarcodeValue = barcodeHit;
      }
      confirmedMatches.push({
        drug: existing,
        status: 'confirmed_duplicate',
        relation: 'barcode_conflict',
        relationLabelAr: RELATION_LABELS_AR.barcode_conflict,
        reasonAr: `الباركود (${barcodeHit}) مسجل مسبقاً للدواء "${existing.brandName || existing.genericName || 'دواء مسجل'}" ولا يمكن تكراره أو تسجيله لدواء آخر.`,
        matchScore: 100,
        similaritiesAr,
        differencesAr,
        comparisonRows,
        barcodeMatched: barcodeHit,
      });
      continue;
    }

    // --- Priority 2: Combination Count Mismatch (Single vs Multi-ingredient -> ALWAYS DISTINCT) ---
    if (ingComp.status === 'different_count') {
      relatedDistinctMatches.push({
        drug: existing,
        status: 'distinct',
        relation: 'different_combination',
        relationLabelAr: RELATION_LABELS_AR.different_combination,
        reasonAr: `تركيبة دوائية مختلفة (${exIngs.length} مادة فعالة مقابل ${candIngs.length}) — يُسمح بالحفظ كصنف مستقل.`,
        matchScore: 25,
        similaritiesAr,
        differencesAr,
        comparisonRows,
      });
      continue;
    }

    // --- Priority 3: Different Active Ingredients ---
    if (ingComp.status === 'different') {
      // Brand similarity ONLY -> NEVER block, flag ONLY if brands genuinely match/very similar
      if (hasRelevantBrandMatch) {
        reviewMatches.push({
          drug: existing,
          status: 'needs_review',
          relation: 'brand_similarity_only',
          relationLabelAr: RELATION_LABELS_AR.brand_similarity_only,
          reasonAr: `يتشابه الاسم التجاري مع "${existing.brandName || existing.genericName}" ولكن المادة الفعالة مختلفة — تشابه الاسم التجاري وحده لا يمنع الحفظ بعد المراجعة.`,
          matchScore: brandComp === 'exact' ? 62 : 52,
          similaritiesAr,
          differencesAr,
          comparisonRows,
        });
      }
      continue;
    }

    // --- Priority 4: Same Active Ingredient Set & Count ---
    if (ingComp.status === 'exact' || ingComp.status === 'similar_overlap') {
      // Distinguish different route -> DISTINCT
      if (routeDifferent) {
        relatedDistinctMatches.push({
          drug: existing,
          status: 'distinct',
          relation: 'same_ingredient_different_route',
          relationLabelAr: RELATION_LABELS_AR.same_ingredient_different_route,
          reasonAr: `نفس المادة الفعالة بطريق إعطاء مختلف (${existing.administration || exRoute} مقابل ${candidate.administration || candRoute}).`,
          matchScore: 40,
          similaritiesAr,
          differencesAr,
          comparisonRows,
        });
        continue;
      }

      // Distinguish different dosage form (or topical vs ER vs immediate release) -> DISTINCT
      if (formDifferent || candForm.isExtendedRelease !== exForm.isExtendedRelease || candForm.isTopical !== exForm.isTopical) {
        relatedDistinctMatches.push({
          drug: existing,
          status: 'distinct',
          relation: 'same_ingredient_different_form',
          relationLabelAr: RELATION_LABELS_AR.same_ingredient_different_form,
          reasonAr: `نفس المادة الفعالة بشكل صيدلاني مختلف (${existing.dosageForm || '—'} مقابل ${candidate.dosageForm || '—'}).`,
          matchScore: 42,
          similaritiesAr,
          differencesAr,
          comparisonRows,
        });
        continue;
      }

      // Distinguish different strength (8mg vs 16mg, 500mg vs 1g handled safely) -> DISTINCT
      if (strengthComp === 'different') {
        relatedDistinctMatches.push({
          drug: existing,
          status: 'distinct',
          relation: 'same_ingredient_different_strength',
          relationLabelAr: RELATION_LABELS_AR.same_ingredient_different_strength,
          reasonAr: `نفس المادة الفعالة بتركيز مختلف (${existing.strength || '—'} مقابل ${candidate.strength || '—'}).`,
          matchScore: 45,
          similaritiesAr,
          differencesAr,
          comparisonRows,
        });
        continue;
      }

      // Now: Same ingredients AND strength is exact/both_missing/missing_one AND form is compatible AND route is compatible.
      const strengthCompatible = strengthComp === 'exact' || strengthComp === 'both_missing';
      const formCompatible = formExact || (!candForm.canonical && !exForm.canonical);

      // 4A. Confirmed Duplicate: Exact same product (generic + ingredients + strength + form + route + brand OR both unbranded)
      if (
        ingComp.status === 'exact' &&
        strengthCompatible &&
        formCompatible &&
        (brandComp === 'exact' || (!candBrand.base && !normalizeBaseText(existing.brandName)))
      ) {
        confirmedMatches.push({
          drug: existing,
          status: 'confirmed_duplicate',
          relation: 'exact_duplicate',
          relationLabelAr: RELATION_LABELS_AR.exact_duplicate,
          reasonAr:
            differencesAr.includes('اختلاف رقم الباركود')
              ? 'هذا الدواء موجود مسبقاً في قاعدة البيانات — تطابقت بيانات الدواء الأساسية والاسم التجاري والتركيز والشكل الصيدلاني حتى مع اختلاف الباركود.'
              : 'هذا الدواء موجود مسبقاً في قاعدة البيانات — تطابق كامل في المادة الفعالة والتركيز والشكل الصيدلاني والاسم التجاري.',
          matchScore: strengthComp === 'exact' && formExact ? 99 : 95,
          similaritiesAr,
          differencesAr,
          comparisonRows,
        });
        continue;
      }

      // 4B. Needs Review: Same active ingredients + same strength + same form + same route, DIFFERENT Trade/Brand Name
      if (brandComp === 'different' && strengthCompatible && formCompatible) {
        reviewMatches.push({
          drug: existing,
          status: 'needs_review',
          relation: 'multiple_brands_same_ingredient',
          relationLabelAr: RELATION_LABELS_AR.multiple_brands_same_ingredient,
          reasonAr: `توجد مستحضرات تجارية أخرى مسجلة لنفس المادة الفعالة والتركيز والشكل الصيدلاني (${existing.brandName} ↔ ${candidate.brandName}). يرجى التأكد أنه اسم تجاري مستقل قبل الحفظ.`,
          matchScore: 84,
          similaritiesAr,
          differencesAr,
          comparisonRows,
        });
        continue;
      }

      // 4C. Needs Review: Ambiguous overlap (missing strength/form on one side, fuzzy generic, or fuzzy brand)
      reviewMatches.push({
        drug: existing,
        status: 'needs_review',
        relation: 'ambiguous_overlap',
        relationLabelAr: RELATION_LABELS_AR.ambiguous_overlap,
        reasonAr:
          'يوجد تطابق قريب أو نقص في أحد حقول التركيز/الشكل الصيدلاني مقارنة بسجل موجود — يرجى مراجعة الفروق قبل الحفظ.',
        matchScore: hasRelevantBrandMatch ? 88 : 76,
        similaritiesAr,
        differencesAr,
        comparisonRows,
      });
      continue;
    }

    // --- Priority 5: Ingredient info missing on one/both sides — fall back cautiously to brand checks ---
    if (ingComp.status === 'missing') {
      if (hasRelevantBrandMatch && strengthComp !== 'different' && !formDifferent && !routeDifferent) {
        const bothMissingIng = candIngs.length === 0 && exIngs.length === 0;
        if (bothMissingIng && brandComp === 'exact' && strengthComp === 'exact' && formExact) {
          confirmedMatches.push({
            drug: existing,
            status: 'confirmed_duplicate',
            relation: 'exact_duplicate',
            relationLabelAr: RELATION_LABELS_AR.exact_duplicate,
            reasonAr: 'تطابق تام في الاسم التجاري والتركيز والشكل الصيدلاني مع دواء مسجل مسبقاً.',
            matchScore: 95,
            similaritiesAr,
            differencesAr,
            comparisonRows,
          });
        } else {
          reviewMatches.push({
            drug: existing,
            status: 'needs_review',
            relation: brandComp === 'exact' ? 'brand_similarity_only' : 'ambiguous_overlap',
            relationLabelAr:
              brandComp === 'exact'
                ? RELATION_LABELS_AR.brand_similarity_only
                : RELATION_LABELS_AR.ambiguous_overlap,
            reasonAr:
              'الاسم التجاري متطابق أو قريب مع نقص في مقارنة المادة الفعالة أو التركيز — يرجى المراجعة قبل الحفظ.',
            matchScore: brandComp === 'exact' && strengthComp === 'exact' ? 86 : 72,
            similaritiesAr,
            differencesAr,
            comparisonRows,
          });
        }
      }
    }
  }

  // Incorporate optional packaging image visual advisories strictly as non-blocking review signal
  const packagingAdvisories = options?.packagingAdvisories || [];
  if (confirmedMatches.length === 0 && reviewMatches.length === 0 && packagingAdvisories.length > 0) {
    const topAdv = packagingAdvisories[0];
    const advDrug = existingDrugs.find((d) => d.id === topAdv.drugId);
    if (advDrug) {
      reviewMatches.push({
        drug: advDrug,
        status: 'needs_review',
        relation: 'packaging_visual_similarity',
        relationLabelAr: RELATION_LABELS_AR.packaging_visual_similarity,
        reasonAr: topAdv.reasonAr,
        matchScore: Math.min(82, Math.max(55, Math.round(topAdv.visualScore))),
        similaritiesAr: [`تشابه بصري محتمل في صورة العبوة مع "${topAdv.drugName}" (${Math.round(topAdv.visualScore)}%)`],
        differencesAr: ['التشابه الصوري وحده لا يكفي للحظر — يرجى مقارنة الاسم والتركيز والباركود يدوياً'],
        comparisonRows: buildComparisonRows(
          advDrug,
          candidate,
          candIngs,
          extractCanonicalIngredients(advDrug),
          candForm,
          normalizeDosageForm(advDrug.dosageForm),
          candRoute,
          normalizeRoute(advDrug.administration, normalizeDosageForm(advDrug.dosageForm))
        ),
      });
    }
  }

  confirmedMatches.sort((a, b) => b.matchScore - a.matchScore);
  reviewMatches.sort((a, b) => b.matchScore - a.matchScore);
  relatedDistinctMatches.sort((a, b) => b.matchScore - a.matchScore);

  if (confirmedMatches.length > 0) {
    const top = confirmedMatches[0];
    return {
      status: 'confirmed_duplicate',
      relation: top.relation,
      relationLabelAr: top.relationLabelAr,
      headlineAr:
        top.relation === 'barcode_conflict'
          ? 'هذا الباركود مرتبط مسبقاً بدواء آخر في قاعدة البيانات'
          : 'هذا الدواء موجود مسبقاً في قاعدة البيانات',
      reasonAr: top.reasonAr,
      matchScore: top.matchScore,
      matchedDrug: top.drug,
      barcodeConflictDrug,
      matchedBarcodeValue: matchedBarcodeValue || top.barcodeMatched,
      similaritiesAr: top.similaritiesAr,
      differencesAr: top.differencesAr,
      comparisonRows: top.comparisonRows,
      relatedDistinctDrugs: relatedDistinctMatches.slice(0, 5),
      reviewCandidates: reviewMatches.slice(0, 5),
      canProceedWithConfirmation: false,
      isHardBlocked: true,
      packagingAdvisories,
    };
  }

  if (reviewMatches.length > 0) {
    const top = reviewMatches[0];
    return {
      status: 'needs_review',
      relation: top.relation,
      relationLabelAr: top.relationLabelAr,
      headlineAr:
        top.relation === 'multiple_brands_same_ingredient'
          ? 'تنبيه: توجد أسماء تجارية أخرى لنفس المادة الفعالة والتركيز'
          : 'يوجد تشابه محتمل مع دواء مسجل — يرجى المراجعة قبل الحفظ',
      reasonAr: top.reasonAr,
      matchScore: top.matchScore,
      matchedDrug: top.drug,
      barcodeConflictDrug: null,
      similaritiesAr: top.similaritiesAr,
      differencesAr: top.differencesAr,
      comparisonRows: top.comparisonRows,
      relatedDistinctDrugs: relatedDistinctMatches.slice(0, 5),
      reviewCandidates: reviewMatches.slice(0, 5),
      canProceedWithConfirmation: true,
      isHardBlocked: false,
      packagingAdvisories,
    };
  }

  const topDistinct = relatedDistinctMatches[0] || null;
  return {
    status: 'distinct',
    relation: topDistinct ? topDistinct.relation : 'distinct',
    relationLabelAr: topDistinct ? topDistinct.relationLabelAr : RELATION_LABELS_AR.distinct,
    headlineAr: 'صنف دوائي جديد مستقل وجاهز للحفظ',
    reasonAr: topDistinct
      ? topDistinct.reasonAr
      : 'لم يتم العثور على أي تكرار أو تعارض مع الأدوية المسجلة حالياً.',
    matchScore: topDistinct ? topDistinct.matchScore : 0,
    matchedDrug: null,
    barcodeConflictDrug: null,
    similaritiesAr: topDistinct ? topDistinct.similaritiesAr : [],
    differencesAr: topDistinct ? topDistinct.differencesAr : [],
    comparisonRows: topDistinct ? topDistinct.comparisonRows : [],
    relatedDistinctDrugs: relatedDistinctMatches.slice(0, 5),
    reviewCandidates: [],
    canProceedWithConfirmation: true,
    isHardBlocked: false,
    packagingAdvisories,
  };
}

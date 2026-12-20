import type {
  AlternativeCandidate,
  AlternativeClinicalStatus,
  AlternativeLink,
  AlternativeMatchType,
  DrugFull,
} from '../types/pharmacology';

// ---------------------------------------------------------------------------
// 1. Arabic / Digit / Basic Text Normalization
// ---------------------------------------------------------------------------

const ARABIC_INDIC_DIGITS: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

export function toAsciiDigits(input: string): string {
  return input.replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_INDIC_DIGITS[ch] ?? ch);
}

function normalizePharmaText(val: string | undefined | null): string {
  if (!val) return '';
  return toAsciiDigits(String(val))
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // Arabic diacritics & tatweel
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/µ/g, 'u')
    .replace(/μ/g, 'u')
    .replace(/٪/g, '%')
    .replace(/[،؛]/g, ',')
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeToken(val: string): string {
  return normalizePharmaText(val);
}

// ---------------------------------------------------------------------------
// 2. Scientific Active Ingredient Synonyms & Salt / Chemical Form Extraction
// ---------------------------------------------------------------------------

const INGREDIENT_SYNONYMS: Record<string, string> = {
  // Analgesics / Antipyretics / NSAIDs
  paracetamol: 'paracetamol',
  acetaminophen: 'paracetamol',
  apap: 'paracetamol',
  باراسيتامول: 'paracetamol',
  البراسيتامول: 'paracetamol',
  اسيتامينوفين: 'paracetamol',
  اسيتامينوبين: 'paracetamol',
  ibuprofen: 'ibuprofen',
  ايبوبروفين: 'ibuprofen',
  ايبروفين: 'ibuprofen',
  diclofenac: 'diclofenac',
  ديكلوفيناك: 'diclofenac',
  aspirin: 'acetylsalicylic acid',
  acetylsalicylic: 'acetylsalicylic acid',
  'acetylsalicylic acid': 'acetylsalicylic acid',
  asa: 'acetylsalicylic acid',
  اسبرين: 'acetylsalicylic acid',
  'حمض اسيتيل ساليسيليك': 'acetylsalicylic acid',
  'حمض الاسيتيل ساليسيليك': 'acetylsalicylic acid',
  naproxen: 'naproxen',
  نابروكسين: 'naproxen',
  celecoxib: 'celecoxib',
  سيليكوكسيب: 'celecoxib',
  meloxicam: 'meloxicam',
  ميلوكسيكام: 'meloxicam',
  ketoprofen: 'ketoprofen',
  كيتوبروفين: 'ketoprofen',
  dexketoprofen: 'dexketoprofen',
  ديكسكيتوبروفين: 'dexketoprofen',
  etoricoxib: 'etoricoxib',
  ايتوريكوكسيب: 'etoricoxib',
  mefenamic: 'mefenamic acid',
  'mefenamic acid': 'mefenamic acid',
  'حمض الميفيناميك': 'mefenamic acid',
  tramadol: 'tramadol',
  ترامادول: 'tramadol',
  metamizole: 'metamizole',
  dipyrone: 'metamizole',
  ميتاميزول: 'metamizole',
  ديبيرون: 'metamizole',
  codeine: 'codeine',
  كودايين: 'codeine',
  كوديين: 'codeine',
  caffeine: 'caffeine',
  كافيين: 'caffeine',
  morphine: 'morphine',
  مورفين: 'morphine',
  pethidine: 'meperidine',
  meperidine: 'meperidine',
  بيثيدين: 'meperidine',
  fentanyl: 'fentanyl',
  فنتانيل: 'fentanyl',
  orphenadrine: 'orphenadrine',
  اورفينادرين: 'orphenadrine',
  chlorzoxazone: 'chlorzoxazone',
  كلورزوكسازون: 'chlorzoxazone',
  thiocolchicoside: 'thiocolchicoside',
  ثيوكلشيكوسيد: 'thiocolchicoside',
  cyclobenzaprine: 'cyclobenzaprine',
  baclofen: 'baclofen',
  باكلوفين: 'baclofen',
  pregabalin: 'pregabalin',
  بريجابالين: 'pregabalin',
  gabapentin: 'gabapentin',
  جابابنتين: 'gabapentin',

  // Antibiotics / Anti-infectives
  amoxicillin: 'amoxicillin',
  amoxycillin: 'amoxicillin',
  اموكسيسيلين: 'amoxicillin',
  اموكسيسيللين: 'amoxicillin',
  'clavulanic acid': 'clavulanic acid',
  clavulanate: 'clavulanic acid',
  'كلافولانيك': 'clavulanic acid',
  'حمض الكلافولانيك': 'clavulanic acid',
  'حمض كلافولانيك': 'clavulanic acid',
  كلافولانات: 'clavulanic acid',
  'co-amoxiclav': 'amoxicillin + clavulanic acid',
  'co amoxiclav': 'amoxicillin + clavulanic acid',
  coamoxiclav: 'amoxicillin + clavulanic acid',
  'amoxiclav': 'amoxicillin + clavulanic acid',
  ampicillin: 'ampicillin',
  امبيسيلين: 'ampicillin',
  azithromycin: 'azithromycin',
  ازيثرومايسين: 'azithromycin',
  ازيثروميسين: 'azithromycin',
  clarithromycin: 'clarithromycin',
  كلاريثرومايسين: 'clarithromycin',
  كلاريثروميسين: 'clarithromycin',
  erythromycin: 'erythromycin',
  اريثرومايسين: 'erythromycin',
  ciprofloxacin: 'ciprofloxacin',
  سيبروفلوكساسين: 'ciprofloxacin',
  levofloxacin: 'levofloxacin',
  ليفوفلوكساسين: 'levofloxacin',
  moxifloxacin: 'moxifloxacin',
  موكسيفلوكساسين: 'moxifloxacin',
  cefixime: 'cefixime',
  سيفيكسيم: 'cefixime',
  ceftriaxone: 'ceftriaxone',
  سيفترياكسون: 'ceftriaxone',
  cefuroxime: 'cefuroxime',
  سيفوروكسيم: 'cefuroxime',
  cefpodoxime: 'cefpodoxime',
  سيفبودوكسيم: 'cefpodoxime',
  cefdinir: 'cefdinir',
  سيفدينير: 'cefdinir',
  ceftazidime: 'ceftazidime',
  سيفتازيديم: 'ceftazidime',
  cefepime: 'cefepime',
  سيفيبيم: 'cefepime',
  cephalexin: 'cefalexin',
  cefalexin: 'cefalexin',
  سيفاليكسين: 'cefalexin',
  cefadroxil: 'cefadroxil',
  سيفادروكسيل: 'cefadroxil',
  metronidazole: 'metronidazole',
  ميترونيدازول: 'metronidazole',
  doxycycline: 'doxycycline',
  دوكسيسيكلين: 'doxycycline',
  clindamycin: 'clindamycin',
  كليندامايسين: 'clindamycin',
  vancomycin: 'vancomycin',
  فانكومايسين: 'vancomycin',
  gentamicin: 'gentamicin',
  جنتامايسين: 'gentamicin',
  amikacin: 'amikacin',
  اميكاسين: 'amikacin',
  nitrofurantoin: 'nitrofurantoin',
  نيتروفورانتوين: 'nitrofurantoin',
  rifampicin: 'rifampin',
  rifampin: 'rifampin',
  ريفامبيسين: 'rifampin',
  aciclovir: 'acyclovir',
  acyclovir: 'acyclovir',
  اسيكلوفير: 'acyclovir',
  اسيكوفير: 'acyclovir',
  fluconazole: 'fluconazole',
  فلوكونازول: 'fluconazole',
  itraconazole: 'itraconazole',
  ketoconazole: 'ketoconazole',
  كيتوكونازول: 'ketoconazole',
  clotrimazole: 'clotrimazole',
  كلوتريمازول: 'clotrimazole',
  miconazole: 'miconazole',
  ميكونازول: 'miconazole',
  nystatin: 'nystatin',
  نيستاتين: 'nystatin',
  mupirocin: 'mupirocin',
  موبيروسين: 'mupirocin',
  'fusidic acid': 'fusidic acid',
  'حمض الفيوسيديك': 'fusidic acid',
  فيوسيديك: 'fusidic acid',

  // Cardiovascular
  amlodipine: 'amlodipine',
  املوديبين: 'amlodipine',
  candesartan: 'candesartan',
  كانديسارتان: 'candesartan',
  كانديسارتين: 'candesartan',
  valsartan: 'valsartan',
  فالسارتان: 'valsartan',
  losartan: 'losartan',
  لوسارتان: 'losartan',
  لوزارتان: 'losartan',
  telmisartan: 'telmisartan',
  تيلميسارتان: 'telmisartan',
  olmesartan: 'olmesartan',
  اولميسارتان: 'olmesartan',
  irbesartan: 'irbesartan',
  اربيسارتان: 'irbesartan',
  lisinopril: 'lisinopril',
  ليسينوبريل: 'lisinopril',
  ramipril: 'ramipril',
  راميبريل: 'ramipril',
  enalapril: 'enalapril',
  اينالابريل: 'enalapril',
  perindopril: 'perindopril',
  بيريندوبريل: 'perindopril',
  captopril: 'captopril',
  كابتوبريل: 'captopril',
  bisoprolol: 'bisoprolol',
  بيسوبرولول: 'bisoprolol',
  metoprolol: 'metoprolol',
  ميتوبرولول: 'metoprolol',
  atenolol: 'atenolol',
  اتينولول: 'atenolol',
  propranolol: 'propranolol',
  بروبرانولول: 'propranolol',
  carvedilol: 'carvedilol',
  كارفيديلول: 'carvedilol',
  nebivolol: 'nebivolol',
  نيبيفولول: 'nebivolol',
  atorvastatin: 'atorvastatin',
  اتورفاستاتين: 'atorvastatin',
  rosuvastatin: 'rosuvastatin',
  روسوفاستاتين: 'rosuvastatin',
  روزوفاستاتين: 'rosuvastatin',
  simvastatin: 'simvastatin',
  سيمفاستاتين: 'simvastatin',
  furosemide: 'furosemide',
  frusemide: 'furosemide',
  فوروسيميد: 'furosemide',
  فيوروسيميد: 'furosemide',
  indapamide: 'indapamide',
  انداباميد: 'indapamide',
  hydrochlorothiazide: 'hydrochlorothiazide',
  hctz: 'hydrochlorothiazide',
  hct: 'hydrochlorothiazide',
  هيدروكلوروثيازيد: 'hydrochlorothiazide',
  spironolactone: 'spironolactone',
  سبيرونولاكتون: 'spironolactone',
  clopidogrel: 'clopidogrel',
  كلوبيدوجريل: 'clopidogrel',
  كلوبيدوغريل: 'clopidogrel',
  warfarin: 'warfarin',
  وارفارين: 'warfarin',
  apixaban: 'apixaban',
  ابيكسابان: 'apixaban',
  rivaroxaban: 'rivaroxaban',
  ريفاروكسابان: 'rivaroxaban',
  enoxaparin: 'enoxaparin',
  اينوكسابارين: 'enoxaparin',
  heparin: 'heparin',
  هيبارين: 'heparin',
  nitroglycerin: 'glyceryl trinitrate',
  'glyceryl trinitrate': 'glyceryl trinitrate',
  gtn: 'glyceryl trinitrate',
  نيتروجليسرين: 'glyceryl trinitrate',
  isosorbide: 'isosorbide',
  'isosorbide dinitrate': 'isosorbide dinitrate',
  'isosorbide mononitrate': 'isosorbide mononitrate',
  adrenaline: 'epinephrine',
  epinephrine: 'epinephrine',
  ادرينالين: 'epinephrine',
  ابينفرين: 'epinephrine',
  noradrenaline: 'norepinephrine',
  norepinephrine: 'norepinephrine',
  نورادرينالين: 'norepinephrine',
  نوربينفرين: 'norepinephrine',
  lidocaine: 'lidocaine',
  lignocaine: 'lidocaine',
  ليدوكائين: 'lidocaine',
  ليدوكايين: 'lidocaine',

  // GI / Endocrine
  omeprazole: 'omeprazole',
  اوميبرازول: 'omeprazole',
  esomeprazole: 'esomeprazole',
  ايزوميبرازول: 'esomeprazole',
  pantoprazole: 'pantoprazole',
  بانتوبرازول: 'pantoprazole',
  lansoprazole: 'lansoprazole',
  لانسوبرازول: 'lansoprazole',
  rabeprazole: 'rabeprazole',
  رابيبرازول: 'rabeprazole',
  famotidine: 'famotidine',
  فاموتيدين: 'famotidine',
  domperidone: 'domperidone',
  دومبيريدون: 'domperidone',
  metoclopramide: 'metoclopramide',
  ميتوكلوبراميد: 'metoclopramide',
  ondansetron: 'ondansetron',
  اوندانسيترون: 'ondansetron',
  loperamide: 'loperamide',
  لوبيراميد: 'loperamide',
  mebeverine: 'mebeverine',
  ميبيفيرين: 'mebeverine',
  hyoscine: 'scopolamine',
  scopolamine: 'scopolamine',
  هيوسين: 'scopolamine',
  metformin: 'metformin',
  ميتفورمين: 'metformin',
  glibenclamide: 'glyburide',
  glyburide: 'glyburide',
  جليبنكلاميد: 'glyburide',
  glimepiride: 'glimepiride',
  جليميبرايد: 'glimepiride',
  gliclazide: 'gliclazide',
  جليكلازيد: 'gliclazide',
  sitagliptin: 'sitagliptin',
  سيتاجليبتين: 'sitagliptin',
  vildagliptin: 'vildagliptin',
  فيلداجليبتين: 'vildagliptin',
  empagliflozin: 'empagliflozin',
  امباغليفلوزين: 'empagliflozin',
  امباجليفلوزين: 'empagliflozin',
  dapagliflozin: 'dapagliflozin',
  داباجليفلوزين: 'dapagliflozin',
  levothyroxine: 'levothyroxine',
  ليفوثيروكسين: 'levothyroxine',
  thyroxine: 'levothyroxine',
  insulin: 'insulin',
  انسولين: 'insulin',

  // Respiratory / Allergy / Steroids
  salbutamol: 'salbutamol',
  albuterol: 'salbutamol',
  سالبوتامول: 'salbutamol',
  سالبيوتامول: 'salbutamol',
  البوتيرول: 'salbutamol',
  ipratropium: 'ipratropium',
  ابراتروبيوم: 'ipratropium',
  tiotropium: 'tiotropium',
  تيوتروبيوم: 'tiotropium',
  budesonide: 'budesonide',
  بوديسونيد: 'budesonide',
  fluticasone: 'fluticasone',
  فلوتيكازون: 'fluticasone',
  beclometasone: 'beclometasone',
  beclomethasone: 'beclometasone',
  بيكلوميثازون: 'beclometasone',
  montelukast: 'montelukast',
  مونتيلوكاست: 'montelukast',
  cetirizine: 'cetirizine',
  سيتيريزين: 'cetirizine',
  levocetirizine: 'levocetirizine',
  ليفوسيتيريزين: 'levocetirizine',
  loratadine: 'loratadine',
  لوراتادين: 'loratadine',
  desloratadine: 'desloratadine',
  ديسلوراتادين: 'desloratadine',
  fexofenadine: 'fexofenadine',
  فيكسوفينادين: 'fexofenadine',
  chlorpheniramine: 'chlorpheniramine',
  كلورفينيرامين: 'chlorpheniramine',
  diphenhydramine: 'diphenhydramine',
  ديفينهيدرامين: 'diphenhydramine',
  pseudoephedrine: 'pseudoephedrine',
  سودوايفيدرين: 'pseudoephedrine',
  phenylephrine: 'phenylephrine',
  فينيلفرين: 'phenylephrine',
  oxymetazoline: 'oxymetazoline',
  اوكسيميتازولين: 'oxymetazoline',
  xylometazoline: 'xylometazoline',
  زايلوميتازولين: 'xylometazoline',
  hydrocortisone: 'hydrocortisone',
  هيدروكورتيزون: 'hydrocortisone',
  betamethasone: 'betamethasone',
  بيتاميثازون: 'betamethasone',
  mometasone: 'mometasone',
  موميتازون: 'mometasone',
  dexamethasone: 'dexamethasone',
  ديكساميثازون: 'dexamethasone',
  prednisolone: 'prednisolone',
  بريدنيزولون: 'prednisolone',
  prednisone: 'prednisone',
  بريدنيزون: 'prednisone',

  // Misc / Vitamins / CNS / Immunosuppressants
  ciclosporin: 'cyclosporine',
  cyclosporine: 'cyclosporine',
  cyclosporin: 'cyclosporine',
  سيكلوسبورين: 'cyclosporine',
  cholecalciferol: 'cholecalciferol',
  'vitamin d3': 'cholecalciferol',
  'vit d3': 'cholecalciferol',
  'فيتامين د3': 'cholecalciferol',
  'كوليكالسيفيرول': 'cholecalciferol',
  'folic acid': 'folic acid',
  'حمض الفوليك': 'folic acid',
  cyanocobalamin: 'cyanocobalamin',
  'vitamin b12': 'cyanocobalamin',
  'فيتامين ب12': 'cyanocobalamin',
  tadalafil: 'tadalafil',
  تادالافيل: 'tadalafil',
  sildenafil: 'sildenafil',
  سيلدينافيل: 'sildenafil',
  tamsulosin: 'tamsulosin',
  تامسولوسين: 'tamsulosin',
  sertraline: 'sertraline',
  سيرترالين: 'sertraline',
  escitalopram: 'escitalopram',
  اسيتالوبرام: 'escitalopram',
  alprazolam: 'alprazolam',
  البرازولام: 'alprazolam',
  diazepam: 'diazepam',
  ديازيبام: 'diazepam',
};

// Ready

// Clinically meaningful salts / esters / counter-ions (differences require pharmacist review!)
const CLINICAL_SALT_SYNONYMS: Record<string, string> = {
  sodium: 'sodium',
  na: 'sodium',
  صوديوم: 'sodium',
  الصوديوم: 'sodium',
  potassium: 'potassium',
  بوتاسيوم: 'potassium',
  البوتاسيوم: 'potassium',
  calcium: 'calcium',
  كالسيوم: 'calcium',
  magnesium: 'magnesium',
  مغنيسيوم: 'magnesium',
  hcl: 'hydrochloride',
  hydrochloride: 'hydrochloride',
  هيدروكلوريد: 'hydrochloride',
  hbr: 'hydrobromide',
  hydrobromide: 'hydrobromide',
  maleate: 'maleate',
  مالييت: 'maleate',
  ماليات: 'maleate',
  tartrate: 'tartrate',
  تارترات: 'tartrate',
  mesylate: 'mesylate',
  mesilate: 'mesylate',
  ميسيلات: 'mesylate',
  besylate: 'besylate',
  besilate: 'besylate',
  بيسيلات: 'besylate',
  sulfate: 'sulfate',
  sulphate: 'sulfate',
  سلفات: 'sulfate',
  كبريتات: 'sulfate',
  fumarate: 'fumarate',
  فومارات: 'fumarate',
  succinate: 'succinate',
  سكسينات: 'succinate',
  acetate: 'acetate',
  اسيتات: 'acetate',
  phosphate: 'phosphate',
  فوسفات: 'phosphate',
  nitrate: 'nitrate',
  نترات: 'nitrate',
  citrate: 'citrate',
  سترات: 'citrate',
  lactate: 'lactate',
  لاكتات: 'lactate',
  gluconate: 'gluconate',
  جلوكونات: 'gluconate',
  carbonate: 'carbonate',
  كربونات: 'carbonate',
  bicarbonate: 'bicarbonate',
  بيكربونات: 'bicarbonate',
  bromide: 'bromide',
  بروميد: 'bromide',
  butylbromide: 'butylbromide',
  'n-butylbromide': 'butylbromide',
  chloride: 'chloride',
  كلوريد: 'chloride',
  valerate: 'valerate',
  فاليرات: 'valerate',
  propionate: 'propionate',
  بروبيونات: 'propionate',
  dipropionate: 'dipropionate',
  ديبروبيونات: 'dipropionate',
  furoate: 'furoate',
  فوروات: 'furoate',
  acetonide: 'acetonide',
  butyrate: 'butyrate',
  decanoate: 'decanoate',
  enanthate: 'enanthate',
  palmitate: 'palmitate',
  stearate: 'stearate',
  epolamine: 'epolamine',
  diethylamine: 'diethylamine',
  tromethamine: 'tromethamine',
  pamoate: 'pamoate',
  tosylate: 'tosylate',
  esylate: 'esylate',
  oxalate: 'oxalate',
  hyclate: 'hyclate',
  axetil: 'axetil',
  medoxomil: 'medoxomil',
  pivoxil: 'pivoxil',
  proxetil: 'proxetil',
  cilexetil: 'cilexetil',
  mofetil: 'mofetil',
  hexacetonide: 'hexacetonide',
};

const HYDRATE_TOKENS = new Set([
  'monohydrate',
  'dihydrate',
  'trihydrate',
  'hemihydrate',
  'tetrahydrate',
  'pentahydrate',
  'anhydrous',
  'hydrate',
  'لامائي',
  'ثلاثي',
]);

const SALT_DISPLAY_AR: Record<string, string> = {
  sodium: 'صوديوم (Sodium)',
  potassium: 'بوتاسيوم (Potassium)',
  calcium: 'كالسيوم (Calcium)',
  magnesium: 'مغنيسيوم (Magnesium)',
  hydrochloride: 'هيدروكلوريد (HCl)',
  hydrobromide: 'هيدروبروميد (HBr)',
  maleate: 'ماليات (Maleate)',
  tartrate: 'تارترات (Tartrate)',
  mesylate: 'ميسيلات (Mesylate)',
  besylate: 'بيسيلات (Besylate)',
  sulfate: 'سلفات (Sulfate)',
  fumarate: 'فومارات (Fumarate)',
  succinate: 'سكسينات (Succinate)',
  acetate: 'أسيتات (Acetate)',
  phosphate: 'فوسفات (Phosphate)',
  nitrate: 'نترات (Nitrate)',
  citrate: 'سترات (Citrate)',
  lactate: 'لاكتات (Lactate)',
  gluconate: 'جلوكونات (Gluconate)',
  carbonate: 'كربونات (Carbonate)',
  bicarbonate: 'بيكربونات (Bicarbonate)',
  bromide: 'بروميد (Bromide)',
  butylbromide: 'بوتيل بروميد (Butylbromide)',
  chloride: 'كلوريد (Chloride)',
  valerate: 'فاليرات (Valerate)',
  propionate: 'بروبيونات (Propionate)',
  dipropionate: 'ديبروبيونات (Dipropionate)',
  furoate: 'فوروات (Furoate)',
  acetonide: 'أسيتونيد (Acetonide)',
  butyrate: 'بوتيرات (Butyrate)',
  epolamine: 'إيبولامين (Epolamine)',
  diethylamine: 'ثنائي إيثيل أمين (Diethylamine)',
  hyclate: 'هايكليت (Hyclate)',
  axetil: 'أكسيتيل (Axetil)',
  medoxomil: 'ميدوكسوميل (Medoxomil)',
  proxetil: 'بروكسيتيل (Proxetil)',
  cilexetil: 'سيليكسيتيل (Cilexetil)',
};

const COMPENDIA_STOPWORDS = new Set(['bp', 'usp', 'ep', 'ph.eur', 'ip', 'base', 'as', 'equiv', 'equivalent']);

interface ParsedIngredient {
  rawName: string;
  canonicalKey: string;
  salt: string | null;
  hydrate: string | null;
  strengthRaw: string;
  parsedStrength: ParsedStrength | null;
}

function parseSingleIngredientName(rawName: string): {
  canonicalKeys: string[];
  salt: string | null;
  hydrate: string | null;
} {
  let clean = normalizePharmaText(rawName)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b\d+(?:\.\d+)?\s*(?:mcg|ug|mg|gm|g|kg|ml|cc|l|iu|ui|meq|mmol|%|ملغ|مجم|ملجم|مليجرام|ميكروغرام|مكجم|غرام|جرام|جم|غ|مل|لتر)\b/gi, ' ')
    .replace(/[^a-z0-9\u0600-\u06FF\s+-]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!clean) return { canonicalKeys: [], salt: null, hydrate: null };

  // Direct multi-ingredient shorthand (e.g., co-amoxiclav)
  const fullSyn = INGREDIENT_SYNONYMS[clean] || INGREDIENT_SYNONYMS[clean.replace(/-/g, ' ')];
  if (fullSyn) {
    if (fullSyn.includes('+')) {
      return {
        canonicalKeys: fullSyn.split('+').map((s) => s.trim()).filter(Boolean),
        salt: null,
        hydrate: null,
      };
    }
    return { canonicalKeys: [fullSyn], salt: null, hydrate: null };
  }

  const tokens = clean.split(/[\s-]+/).filter(Boolean);
  const coreTokens: string[] = [];
  let salt: string | null = null;
  let hydrate: string | null = null;

  for (const tok of tokens) {
    if (COMPENDIA_STOPWORDS.has(tok)) continue;
    if (HYDRATE_TOKENS.has(tok)) {
      hydrate = tok;
      continue;
    }
    const matchedSalt = CLINICAL_SALT_SYNONYMS[tok];
    // Never strip a salt token if it's the ONLY token (e.g., "Calcium" supplement itself!)
    if (matchedSalt && tokens.length > 1) {
      // Keep sodium/potassium if the substance is itself an inorganic salt like sodium chloride
      const joinedWithout = tokens.filter((t) => t !== tok).join(' ');
      const otherIsOnlySalt =
        joinedWithout.length > 0 &&
        joinedWithout.split(/\s+/).every((t) => Boolean(CLINICAL_SALT_SYNONYMS[t]));
      if (!otherIsOnlySalt) {
        salt = salt ? `${salt} ${matchedSalt}` : matchedSalt;
        continue;
      }
    }
    coreTokens.push(tok);
  }

  const core = coreTokens.join(' ').trim() || clean;
  const syn = INGREDIENT_SYNONYMS[core] || INGREDIENT_SYNONYMS[core.replace(/\s+/g, '')];
  if (syn) {
    if (syn.includes('+')) {
      return {
        canonicalKeys: syn.split('+').map((s) => s.trim()).filter(Boolean),
        salt,
        hydrate,
      };
    }
    return { canonicalKeys: [syn], salt, hydrate };
  }

  // Try matching multi-word trailing prefix (e.g., "diclofenac sodium 50" -> already stripped)
  // Keep full core for exact canonical matching (avoid unsafe fuzzy substring collisions)
  return { canonicalKeys: [core], salt, hydrate };
}

function formatSaltAr(salt: string | null): string {
  if (!salt) return 'غير مذكور';
  return salt
    .split(/\s+/)
    .map((s) => SALT_DISPLAY_AR[s] || s)
    .join(' + ');
}

function extractParsedIngredients(source: {
  ingredients: Array<{ name: string; strength?: string; unit?: string; percentage?: string }>;
  genericName?: string;
}): ParsedIngredient[] {
  const results: ParsedIngredient[] = [];

  for (const ing of source.ingredients || []) {
    const rawName = (ing.name || '').trim();
    if (!rawName) continue;

    const strengthCombined = [
      (ing.strength || '').trim(),
      (ing.unit || '').trim(),
      (ing.percentage || '').trim(),
    ]
      .filter(Boolean)
      .join(' ');

    const splitNames = rawName
      .split(/\s*(?:\+|&|\/|\band\b|\bwith\b|\bو\b)\s*/i)
      .map((s) => s.trim())
      .filter(Boolean);

    if (splitNames.length === 1) {
      const parsedName = parseSingleIngredientName(splitNames[0]);
      // Also capture strength embedded in rawName if explicit strength is blank
      const effectiveStrengthRaw = strengthCombined || extractInlineStrength(rawName);
      const parsedStr = effectiveStrengthRaw ? parseStrength(effectiveStrengthRaw) : null;
      for (const k of parsedName.canonicalKeys) {
        results.push({
          rawName: splitNames[0],
          canonicalKey: k,
          salt: parsedName.salt,
          hydrate: parsedName.hydrate,
          strengthRaw: effectiveStrengthRaw,
          parsedStrength: parsedStr && parsedStr.components.length > 0 ? parsedStr : null,
        });
      }
    } else {
      for (const part of splitNames) {
        const parsedName = parseSingleIngredientName(part);
        const inlineStr = extractInlineStrength(part);
        const parsedStr = inlineStr ? parseStrength(inlineStr) : null;
        for (const k of parsedName.canonicalKeys) {
          results.push({
            rawName: part,
            canonicalKey: k,
            salt: parsedName.salt,
            hydrate: parsedName.hydrate,
            strengthRaw: inlineStr,
            parsedStrength: parsedStr && parsedStr.components.length > 0 ? parsedStr : null,
          });
        }
      }
    }
  }

  // Fallback to genericName if ingredients list is empty
  if (results.length === 0 && source.genericName?.trim()) {
    const parts = source.genericName
      .split(/\s*(?:\+|&|\/|,|\band\b|\bwith\b|\bو\b)\s*/i)
      .map((p) => p.trim())
      .filter(Boolean);
    for (const part of parts) {
      const parsedName = parseSingleIngredientName(part);
      const inlineStr = extractInlineStrength(part);
      const parsedStr = inlineStr ? parseStrength(inlineStr) : null;
      for (const k of parsedName.canonicalKeys) {
        results.push({
          rawName: part,
          canonicalKey: k,
          salt: parsedName.salt,
          hydrate: parsedName.hydrate,
          strengthRaw: inlineStr,
          parsedStrength: parsedStr && parsedStr.components.length > 0 ? parsedStr : null,
        });
      }
    }
  }

  // Deduplicate identical canonical keys (preserve salt/strength info if present)
  const dedup = new Map<string, ParsedIngredient>();
  for (const item of results) {
    const existing = dedup.get(item.canonicalKey);
    if (!existing) {
      dedup.set(item.canonicalKey, item);
    } else {
      if (!existing.salt && item.salt) existing.salt = item.salt;
      if (!existing.hydrate && item.hydrate) existing.hydrate = item.hydrate;
      if (!existing.parsedStrength && item.parsedStrength) {
        existing.parsedStrength = item.parsedStrength;
        existing.strengthRaw = item.strengthRaw;
      }
    }
  }

  return Array.from(dedup.values());
}

// ---------------------------------------------------------------------------
// 3. Strength Parsing & Unit Conversion (g <-> mg <-> mcg, L <-> ml, IU, %, ratios)
// ---------------------------------------------------------------------------

interface StrengthComponent {
  value: number;
  unit: string;
  baseValue: number; // mg for mass, ml for volume, iu for IU, % for percent
  dimension: 'mass' | 'volume' | 'iu' | 'percent' | 'meq' | 'mmol' | 'other';
}

export interface ParsedStrength {
  raw: string;
  isRatio: boolean; // e.g., 250 mg / 5 ml
  components: StrengthComponent[];
  normalizedKey: string;
  displayNormalized: string;
}

function normalizeUnitToken(u: string): string {
  const clean = normalizePharmaText(u).replace(/\./g, '').replace(/\s+/g, '');
  if (!clean) return '';
  if (['mg', 'ملغ', 'مجم', 'ملجم', 'مليجرام', 'ملليغرام', 'ملغرام', 'مغ'].includes(clean)) return 'mg';
  if (['g', 'gm', 'gms', 'gram', 'grams', 'جم', 'غ', 'غرام', 'جرام'].includes(clean)) return 'g';
  if (['mcg', 'ug', 'microgram', 'micrograms', 'مكغ', 'مكجم', 'ميكروغرام', 'ميكروجرام', 'ميكرو'].includes(clean)) {
    return 'mcg';
  }
  if (['ng', 'nanogram', 'نانوغرام', 'نانوجرام'].includes(clean)) return 'ng';
  if (['kg', 'كجم', 'كغ', 'كيلوغرام', 'كيلوجرام'].includes(clean)) return 'kg';
  if (['ml', 'cc', 'مل', 'ملل', 'مليلتر', 'ملليلتر'].includes(clean)) return 'ml';
  if (['l', 'liter', 'liters', 'litre', 'لتر'].includes(clean)) return 'l';
  if (['iu', 'ui', 'وحدة', 'وحدةدولية', 'وحده', 'وحدهدوليه'].includes(clean)) return 'iu';
  if (['meq', 'مليمكافئ'].includes(clean)) return 'meq';
  if (['mmol', 'مليمول'].includes(clean)) return 'mmol';
  if (clean === '%') return '%';
  return clean;
}

function toBaseComponent(value: number, unit: string): StrengthComponent {
  const normU = normalizeUnitToken(unit);
  if (normU === 'kg') return { value, unit: normU, baseValue: value * 1_000_000, dimension: 'mass' };
  if (normU === 'g') return { value, unit: normU, baseValue: value * 1000, dimension: 'mass' };
  if (normU === 'mg') return { value, unit: normU, baseValue: value, dimension: 'mass' };
  if (normU === 'mcg') return { value, unit: normU, baseValue: value / 1000, dimension: 'mass' };
  if (normU === 'ng') return { value, unit: normU, baseValue: value / 1_000_000, dimension: 'mass' };
  if (normU === 'l') return { value, unit: normU, baseValue: value * 1000, dimension: 'volume' };
  if (normU === 'ml') return { value, unit: normU, baseValue: value, dimension: 'volume' };
  if (normU === 'iu') return { value, unit: normU, baseValue: value, dimension: 'iu' };
  if (normU === '%') return { value, unit: normU, baseValue: value, dimension: 'percent' };
  if (normU === 'meq') return { value, unit: normU, baseValue: value, dimension: 'meq' };
  if (normU === 'mmol') return { value, unit: normU, baseValue: value, dimension: 'mmol' };
  return { value, unit: normU, baseValue: value, dimension: 'other' };
}

function formatNum(num: number): string {
  if (!Number.isFinite(num)) return String(num);
  return Number(num.toFixed(6)).toString();
}

function formatComponentKey(c: StrengthComponent): string {
  const dimUnit =
    c.dimension === 'mass'
      ? 'mg'
      : c.dimension === 'volume'
        ? 'ml'
        : c.dimension === 'iu'
          ? 'iu'
          : c.dimension === 'percent'
            ? '%'
            : c.dimension === 'meq'
              ? 'meq'
              : c.dimension === 'mmol'
                ? 'mmol'
                : c.unit;
  return `${formatNum(c.baseValue)}${dimUnit}`;
}

function extractInlineStrength(text: string): string {
  const norm = normalizePharmaText(text);
  const m = norm.match(
    /(\d+(?:\.\d+)?)\s*(mcg|ug|ng|mg|gm|gms|g|kg|ml|cc|l|iu|ui|meq|mmol|%|ملغ|مجم|ملجم|مليجرام|ملليغرام|مكغ|مكجم|ميكروغرام|ميكروجرام|غرام|جرام|جم|غ|ملل|مليلتر|مل|لتر|وحده(?:\s*دوليه)?)(?:\s*\/\s*(\d*(?:\.\d+)?)\s*(ml|cc|l|ملل|مليلتر|مل|لتر))?/i
  );
  return m ? m[0].trim() : '';
}

const STRENGTH_TOKEN_REGEX =
  /(\d+(?:\.\d+)?)\s*(mcg|ug|ng|mg|gm|gms|g|kg|ml|cc|l|iu|ui|meq|mmol|%|ملغ|مجم|ملجم|مليجرام|ملليغرام|ملغرام|مغ|مكغ|مكجم|ميكروغرام|ميكروجرام|ميكرو|غرام|جرام|جم|غ|ملل|مليلتر|مل|لتر|وحده(?:\s*دوليه)?)?/gi;

export function parseStrength(raw: string | undefined | null): ParsedStrength {
  const cleanRaw = (raw || '').trim();
  if (!cleanRaw) {
    return { raw: '', isRatio: false, components: [], normalizedKey: '', displayNormalized: '' };
  }

  const norm = normalizePharmaText(cleanRaw)
    .replace(/,/g, '')
    .replace(/\b(per|لكل|في)\b/gi, '/')
    .replace(/\bw\s*\/\s*[wv]\b/gi, '')
    .replace(/\bv\s*\/\s*v\b/gi, '')
    .trim();

  // Check concentration ratio e.g. "250 mg / 5 ml" or "50 mg/ml" (mass or IU or meq per volume)
  const ratioMatch = norm.match(
    /(\d+(?:\.\d+)?)\s*(mcg|ug|ng|mg|gm|gms|g|kg|iu|ui|meq|mmol|ملغ|مجم|ملجم|مليجرام|ملليغرام|مكغ|مكجم|ميكروغرام|ميكروجرام|غرام|جرام|جم|غ|وحده(?:\s*دوليه)?)\s*\/\s*(\d+(?:\.\d+)?)?\s*(ml|cc|l|ملل|مليلتر|مل|لتر)/i
  );

  if (ratioMatch && !norm.includes('+')) {
    const numA = Number(ratioMatch[1]);
    const unitA = normalizeUnitToken(ratioMatch[2] || '');
    const numB = ratioMatch[3] ? Number(ratioMatch[3]) : 1;
    const unitB = normalizeUnitToken(ratioMatch[4] || 'ml');
    if (Number.isFinite(numA) && Number.isFinite(numB) && numB > 0) {
      const compA = toBaseComponent(numA, unitA);
      const compB = toBaseComponent(numB, unitB);
      const perMl = compA.baseValue / compB.baseValue;
      const baseUnit =
        compA.dimension === 'mass'
          ? 'mg'
          : compA.dimension === 'iu'
            ? 'iu'
            : compA.dimension === 'meq'
              ? 'meq'
              : compA.dimension === 'mmol'
                ? 'mmol'
                : compA.unit;
      const key = `${formatNum(perMl)}${baseUnit}/ml`;
      return {
        raw: cleanRaw,
        isRatio: true,
        components: [
          {
            ...compA,
            baseValue: perMl,
          },
          {
            value: 1,
            unit: 'ml',
            baseValue: 1,
            dimension: 'volume',
          },
        ],
        normalizedKey: key,
        displayNormalized: `${formatNum(perMl)} ${baseUnit}/ml`,
      };
    }
  }

  // General multi-component strength parsing (e.g., "875 mg + 125 mg", "500/125 mg", "1 g", "500 mcg")
  const rawTokens: Array<{ num: number; unit: string }> = [];
  for (const m of norm.matchAll(STRENGTH_TOKEN_REGEX)) {
    // Ignore isolated trailing numbers without unit only if there are letters right before (like "B12" or "D3")
    const numStr = m[1];
    const startIdx = m.index ?? 0;
    const prevChar = startIdx > 0 ? norm[startIdx - 1] : '';
    const rawUnit = normalizeUnitToken(m[2] || '');
    if (!rawUnit && /[a-z\u0600-\u06FF]/i.test(prevChar)) continue;
    const num = Number(numStr);
    if (!Number.isFinite(num)) continue;
    rawTokens.push({ num, unit: rawUnit });
  }

  if (rawTokens.length === 0) {
    const fallbackKey = norm.replace(/\s+/g, '');
    return {
      raw: cleanRaw,
      isRatio: false,
      components: [],
      normalizedKey: fallbackKey,
      displayNormalized: cleanRaw,
    };
  }

  // Propagate trailing unit backwards for formats like "500/125 mg" or "875+125 mg"
  let trailingUnit = '';
  for (let i = rawTokens.length - 1; i >= 0; i--) {
    if (rawTokens[i].unit) trailingUnit = rawTokens[i].unit;
    else if (trailingUnit) rawTokens[i].unit = trailingUnit;
  }
  // Propagate forward if leading had unit and trailing didn't (rare: "500 mg + 125")
  let leadingUnit = '';
  for (let i = 0; i < rawTokens.length; i++) {
    if (rawTokens[i].unit) leadingUnit = rawTokens[i].unit;
    else if (leadingUnit) rawTokens[i].unit = leadingUnit;
  }

  const components = rawTokens.map((t) => toBaseComponent(t.num, t.unit));
  const sortedKeys = components.map(formatComponentKey).sort();
  return {
    raw: cleanRaw,
    isRatio: false,
    components,
    normalizedKey: sortedKeys.join('+'),
    displayNormalized: sortedKeys
      .map((k) => k.replace(/([a-z%]+)$/i, ' $1'))
      .join(' + '),
  };
}

function areParsedStrengthsEqual(a: ParsedStrength, b: ParsedStrength): boolean {
  if (!a.normalizedKey || !b.normalizedKey) return false;
  if (a.components.length === 0 || b.components.length === 0) {
    return a.normalizedKey === b.normalizedKey;
  }
  if (a.isRatio !== b.isRatio) return false;
  if (a.isRatio && b.isRatio) {
    const ca = a.components[0];
    const cb = b.components[0];
    if (ca.dimension !== cb.dimension) return false;
    return Math.abs(ca.baseValue - cb.baseValue) <= 0.0001 * Math.max(1, Math.abs(ca.baseValue));
  }
  if (a.components.length !== b.components.length) return false;
  // Sort by dimension + baseValue for order-independent comparison
  const sortFn = (x: StrengthComponent, y: StrengthComponent) => {
    if (x.dimension !== y.dimension) return x.dimension.localeCompare(y.dimension);
    return x.baseValue - y.baseValue;
  };
  const sa = [...a.components].sort(sortFn);
  const sb = [...b.components].sort(sortFn);
  for (let i = 0; i < sa.length; i++) {
    if (sa[i].dimension !== sb[i].dimension) return false;
    // Allow strict float tolerance only (1 g == 1000 mg, 500 mcg == 0.5 mg)
    const tol = 0.0001 * Math.max(0.001, Math.abs(sa[i].baseValue));
    if (Math.abs(sa[i].baseValue - sb[i].baseValue) > tol) return false;
    // If both are unitless ('other' with empty unit), ensure exact match
    if (sa[i].dimension === 'other' && sa[i].unit !== sb[i].unit) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// 4. Release Type Normalization (Immediate / Extended / Delayed)
// ---------------------------------------------------------------------------

export type CanonicalReleaseType = 'immediate' | 'extended' | 'delayed' | 'unspecified';

const RELEASE_LABELS_AR: Record<CanonicalReleaseType, string> = {
  immediate: 'عادي / فوري التحرر (IR)',
  extended: 'ممتد / معدل التحرر (ER/XR/SR/CR/MR)',
  delayed: 'متأخر التحرر / مقاوم للمعدة (DR/EC)',
  unspecified: 'غير محدد صراحةً (عادي افتراضياً عند غياب أي رمز تحرر)',
};

export function detectReleaseType(texts: Array<string | undefined | null>): CanonicalReleaseType {
  const combined = texts
    .filter(Boolean)
    .map((t) => normalizePharmaText(t))
    .join(' ');
  if (!combined) return 'unspecified';

  // Delayed / Enteric-coated first (specific)
  if (
    /\b(dr|ec|enteric|enteric[\s-]*coated|delayed[\s-]*release|gastro[\s-]*resistant|gastroresistant)\b/i.test(
      combined
    ) ||
    /(متاخره?\s*التحرر|مقاومه?\s*للمعده|مغلفه?\s*معويا|معويه?\s*التحرر|تحرر\s*متاخر|معويا)/.test(combined)
  ) {
    return 'delayed';
  }

  // Extended / Sustained / Controlled / Modified / Retard
  if (
    /\b(er|xr|sr|cr|mr|la|xl|pr|tr|od|retard|depot|extended[\s-]*release|sustained[\s-]*release|controlled[\s-]*release|modified[\s-]*release|prolonged[\s-]*release|slow[\s-]*release|long[\s-]*acting|مرة واحدة يوميا ممتد)\b/i.test(
      combined
    ) ||
    /(ممتده?\s*التحرر|ممتده?\s*المفعول|معدله?\s*التحرر|مديده?\s*المفعول|بطيئه?\s*التحرر|طويله?\s*المفعول|ممتد|ممتده|مديد|مديده|ريتارد)/.test(
      combined
    )
  ) {
    return 'extended';
  }

  // Explicit immediate / conventional release
  if (
    /\b(ir|immediate[\s-]*release|conventional|standard[\s-]*release|regular[\s-]*release)\b/i.test(
      combined
    ) ||
    /(فوري التحرر|تحرر فوري|تحرر عادي|غير ممتد)/.test(combined)
  ) {
    return 'immediate';
  }

  return 'unspecified';
}

// ---------------------------------------------------------------------------
// 5. Dosage Form Normalization (Arabic / English / Abbreviations)
// ---------------------------------------------------------------------------

export interface ResolvedForm {
  canonical: string;
  labelAr: string;
  isAmbiguousDrops: boolean;
  isGenericInjection: boolean;
  isOralSolidCandidate: boolean;
}

const FORM_RULES: Array<{ canonical: string; labelAr: string; patterns: RegExp[] }> = [
  {
    canonical: 'sublingual_tablet',
    labelAr: 'أقراص تحت اللسان',
    patterns: [/\bsublingual\b/i, /\bs\.?l\.?\s*tab/i, /تحت اللسان/],
  },
  {
    canonical: 'buccal_tablet',
    labelAr: 'أقراص شدقية (في الخد)',
    patterns: [/\bbuccal\b/i, /شدقي/, /باطن الخد/],
  },
  {
    canonical: 'vaginal_tablet',
    labelAr: 'أقراص / بويضات مهبلية',
    patterns: [/\bvaginal\s*(tab|tablet|tablets|pessar|ovul)/i, /\bpessar/i, /قرص مهبلي/, /اقراص مهبليه/, /بويضه مهبليه/, /تحميله مهبليه/, /لبوس مهبلي/],
  },
  {
    canonical: 'effervescent_tablet',
    labelAr: 'أقراص فوارة',
    patterns: [/\beffervescent\b/i, /فوار/, /فواره/, /اقراص فواره/],
  },
  {
    canonical: 'chewable_tablet',
    labelAr: 'أقراص للمضغ',
    patterns: [/\bchewable\b/i, /للمضغ/, /قابله للمضغ/],
  },
  {
    canonical: 'odt_tablet',
    labelAr: 'أقراص سريعة الذوبان بالفم (ODT)',
    patterns: [/\bodt\b/i, /\borodispersible\b/i, /\bdisintegrating\b/i, /سريعه الذوبان/, /تذوب في الفم/, /فموي التشتت/],
  },
  {
    canonical: 'dispersible_tablet',
    labelAr: 'أقراص قابلة للانتشار/الذوبان',
    patterns: [/\bdispersible\b/i, /قابله للانتشار/, /قابله للذوبان/],
  },
  {
    canonical: 'lozenge',
    labelAr: 'أقراص استحلاب',
    patterns: [/\blozenge/i, /\bpastille/i, /استحلاب/, /اقراص مص/],
  },
  {
    canonical: 'eye_drops',
    labelAr: 'قطرات عينية (للعين)',
    patterns: [/\b(eye|ophthalmic|ocular)\s*(drop|drops|sol|solution)\b/i, /قطره?\s*(عين|عينيه|للعين)/, /قطرات\s*(عين|عينيه|للعين)/, /نقط\s*(للعين|عين)/],
  },
  {
    canonical: 'ear_drops',
    labelAr: 'قطرات أذنية (للأذن)',
    patterns: [/\b(ear|otic|aural)\s*(drop|drops|sol|solution)\b/i, /قطره?\s*(اذن|اذنيه|للاذن)/, /قطرات\s*(اذن|اذنيه|للاذن)/, /نقط\s*(للاذن|اذن)/],
  },
  {
    canonical: 'nasal_drops',
    labelAr: 'قطرات أنفية (للأنف)',
    patterns: [/\b(nasal|intranasal)\s*(drop|drops)\b/i, /قطره?\s*(انف|انفيه|للانف)/, /قطرات\s*(انف|انفيه|للانف)/, /نقط\s*(للانف|انف)/],
  },
  {
    canonical: 'oral_drops',
    labelAr: 'قطرات فموية',
    patterns: [/\b(oral|pediatric)\s*(drop|drops)\b/i, /قطره?\s*(فم|فمويه|للفم)/, /قطرات\s*(فم|فمويه|للفم)/, /نقط\s*(فمويه|للفم)/],
  },
  {
    canonical: 'eye_ointment',
    labelAr: 'مرهم عيني',
    patterns: [/\b(eye|ophthalmic|ocular)\s*ointment\b/i, /مرهم\s*(عين|عيني|للعين)/],
  },
  {
    canonical: 'nasal_spray',
    labelAr: 'بخاخ أنفي',
    patterns: [/\b(nasal|intranasal)\s*spray\b/i, /بخاخ\s*(انف|انفي|للانف)/],
  },
  {
    canonical: 'oral_spray',
    labelAr: 'بخاخ فموي / للحلق',
    patterns: [/\b(oral|throat|mouth)\s*spray\b/i, /بخاخ\s*(فم|فموي|للفم|للحلق)/],
  },
  {
    canonical: 'inhaler',
    labelAr: 'بخاخ / جهاز استنشاق',
    patterns: [/\b(inhaler|mdi|dpi|turbuhaler|diskus|evohaler|accuhaler|handihaler|respimat)\b/i, /بخاخ استنشاق/, /جهاز استنشاق/, /بخاخ للربو/],
  },
  {
    canonical: 'nebulizer',
    labelAr: 'محلول استنشاق / تبخيرة (Nebulizer)',
    patterns: [/\b(nebulizer|nebuliser|nebule|respule|inhalation\s*solution)\b/i, /محلول للاستنشاق/, /نيبولايزر/, /تبخيره/, /امبول استنشاق/],
  },
  {
    canonical: 'powder_for_suspension',
    labelAr: 'مسحوق لتحضير معلق فموي (شراب جاف)',
    patterns: [/\b(powder|granules)\s*for\s*(oral\s*)?suspension\b/i, /\bdry\s*syrup\b/i, /مسحوق.*معلق/, /شراب جاف/, /بودره للحل/],
  },
  {
    canonical: 'powder_for_injection',
    labelAr: 'مسحوق للحقن',
    patterns: [/\b(powder|lyophilized)\s*for\s*injection\b/i, /مسحوق للحقن/],
  },
  {
    canonical: 'oral_suspension',
    labelAr: 'معلق فموي',
    patterns: [/\bsuspension\b/i, /\bsusp\.?\b/i, /معلق/, /شراب معلق/],
  },
  {
    canonical: 'syrup',
    labelAr: 'شراب',
    patterns: [/\bsyrup\b/i, /\bsyr\.?\b/i, /شراب/],
  },
  {
    canonical: 'oral_solution',
    labelAr: 'محلول فموي',
    patterns: [/\b(oral\s*solution|elixir)\b/i, /محلول فموي/, /اكسير/],
  },
  {
    canonical: 'infusion',
    labelAr: 'محلول تسريب وريدي',
    patterns: [/\binfusion\b/i, /\biv\s*bag\b/i, /تسريب وريدي/, /محلول وريدي/, /مغذي/],
  },
  {
    canonical: 'injection',
    labelAr: 'حقن / أمبول / فيال',
    patterns: [/\b(injection|injectable|inj|ampoule|ampule|amp|vial|prefilled\s*syringe|pfs|syringe)\b/i, /حقن/, /حقنه/, /ابره/, /ابر/, /امبول/, /امبوله/, /فيال/, /قاروره حقن/, /سرنجه جاهزه/],
  },
  {
    canonical: 'capsule',
    labelAr: 'كبسولات',
    patterns: [/\b(capsule|capsules|cap|caps|softgel|hard\s*cap|soft\s*cap)\b/i, /كبسول/, /كبسوله/, /كبسولات/],
  },
  {
    canonical: 'tablet',
    labelAr: 'أقراص',
    patterns: [/\b(tablet|tablets|tab|tabs|caplet|caplets|f\.?c\.?\s*tab|film[\s-]*coated|sugar[\s-]*coated|coated\s*tab)\b/i, /قرص/, /اقراص/, /حبوب/, /حبه/, /حبايه/],
  },
  {
    canonical: 'emulgel',
    labelAr: 'إيمولجيل',
    patterns: [/\bemulgel\b/i, /ايمولجيل/, /ايمولجل/],
  },
  {
    canonical: 'cream',
    labelAr: 'كريم',
    patterns: [/\bcream\b/i, /\bcrm\b/i, /كريم/],
  },
  {
    canonical: 'ointment',
    labelAr: 'مرهم',
    patterns: [/\bointment\b/i, /\boint\b/i, /مرهم/],
  },
  {
    canonical: 'gel',
    labelAr: 'جل',
    patterns: [/\bgel\b/i, /جل/, /هلام/],
  },
  {
    canonical: 'lotion',
    labelAr: 'لوشن',
    patterns: [/\blotion\b/i, /لوشن/],
  },
  {
    canonical: 'enema',
    labelAr: 'حقنة شرجية',
    patterns: [/\benema\b/i, /حقنه شرجيه/],
  },
  {
    canonical: 'suppository',
    labelAr: 'تحاميل',
    patterns: [/\b(suppository|suppositories|supp)\b/i, /تحميله/, /تحاميل/, /لبوس/, /قمع/],
  },
  {
    canonical: 'patch',
    labelAr: 'لصقات جلدية',
    patterns: [/\b(patch|patches|transdermal\s*patch)\b/i, /لصقه/, /لصقات/],
  },
  {
    canonical: 'sachet_powder',
    labelAr: 'أكياس / مسحوق / حبيبات',
    patterns: [/\b(sachet|sachets|powder|granules)\b/i, /كيس/, /اكياس/, /بودره/, /مسحوق/, /حبيبات/],
  },
  {
    canonical: 'mouthwash',
    labelAr: 'غسول فم / غرغرة',
    patterns: [/\b(mouthwash|gargle|oral\s*rinse)\b/i, /غسول فم/, /مضمضه/, /غرغره/],
  },
  {
    canonical: 'topical_spray',
    labelAr: 'بخاخ موضعي',
    patterns: [/\b(topical\s*spray|dermal\s*spray|spray)\b/i, /بخاخ/],
  },
  {
    canonical: 'topical_solution',
    labelAr: 'محلول موضعي',
    patterns: [/\b(topical\s*solution|cutaneous\s*solution|scalp\s*solution)\b/i, /محلول موضعي/],
  },
  {
    canonical: 'shampoo',
    labelAr: 'شامبو',
    patterns: [/\bshampoo\b/i, /شامبو/],
  },
  {
    canonical: 'foam',
    labelAr: 'رغوة',
    patterns: [/\bfoam\b/i, /رغوه/],
  },
  {
    canonical: 'generic_drops',
    labelAr: 'قطرات (النوع الدقيق غير محدد)',
    patterns: [/\b(drop|drops|gtt|gtts)\b/i, /قطره/, /قطرات/, /نقط/],
  },
];

export function resolveDosageForm(rawForm: string | undefined | null, contextText?: string): ResolvedForm {
  const normForm = normalizePharmaText(rawForm);
  const normContext = normalizePharmaText(contextText);

  if (!normForm) {
    return {
      canonical: '',
      labelAr: 'غير محدد',
      isAmbiguousDrops: false,
      isGenericInjection: false,
      isOralSolidCandidate: false,
    };
  }

  for (const rule of FORM_RULES) {
    if (rule.patterns.some((p) => p.test(normForm))) {
      // Special contextual disambiguation ONLY for generic drops ("قطرات" / "drops")
      if (rule.canonical === 'generic_drops' && normContext) {
        if (/\b(eye|ophthalmic|ocular)\b|للعين|في العين|عيني/.test(normContext)) {
          return { canonical: 'eye_drops', labelAr: 'قطرات عينية (مُستنتج من السياق)', isAmbiguousDrops: false, isGenericInjection: false, isOralSolidCandidate: false };
        }
        if (/\b(ear|otic|aural)\b|للاذن|في الاذن|اذني/.test(normContext)) {
          return { canonical: 'ear_drops', labelAr: 'قطرات أذنية (مُستنتج من السياق)', isAmbiguousDrops: false, isGenericInjection: false, isOralSolidCandidate: false };
        }
        if (/\b(nasal|intranasal)\b|للانف|في الانف|انفي/.test(normContext)) {
          return { canonical: 'nasal_drops', labelAr: 'قطرات أنفية (مُستنتج من السياق)', isAmbiguousDrops: false, isGenericInjection: false, isOralSolidCandidate: false };
        }
        if (/\b(oral|po|by mouth)\b|فموي|عن طريق الفم|بالفم/.test(normContext)) {
          return { canonical: 'oral_drops', labelAr: 'قطرات فموية (مُستنتج من السياق)', isAmbiguousDrops: false, isGenericInjection: false, isOralSolidCandidate: false };
        }
      }

      // Special contextual disambiguation for plain tablet/capsule if context explicitly states sublingual/buccal/vaginal/chewable/effervescent
      if (rule.canonical === 'tablet' && normContext) {
        if (/\bsublingual\b|تحت اللسان/.test(normContext)) {
          return { canonical: 'sublingual_tablet', labelAr: 'أقراص تحت اللسان (مُستنتج من السياق)', isAmbiguousDrops: false, isGenericInjection: false, isOralSolidCandidate: false };
        }
        if (/\bbuccal\b|شدقي|باطن الخد/.test(normContext)) {
          return { canonical: 'buccal_tablet', labelAr: 'أقراص شدقية (مُستنتج من السياق)', isAmbiguousDrops: false, isGenericInjection: false, isOralSolidCandidate: false };
        }
        if (/\bvaginal\b|مهبلي/.test(normContext)) {
          return { canonical: 'vaginal_tablet', labelAr: 'أقراص مهبلية (مُستنتج من السياق)', isAmbiguousDrops: false, isGenericInjection: false, isOralSolidCandidate: false };
        }
      }

      return {
        canonical: rule.canonical,
        labelAr: rule.labelAr,
        isAmbiguousDrops: rule.canonical === 'generic_drops',
        isGenericInjection: rule.canonical === 'injection' || rule.canonical === 'powder_for_injection',
        isOralSolidCandidate: rule.canonical === 'tablet' || rule.canonical === 'capsule',
      };
    }
  }

  return {
    canonical: normForm,
    labelAr: (rawForm || '').trim(),
    isAmbiguousDrops: false,
    isGenericInjection: false,
    isOralSolidCandidate: false,
  };
}

// ---------------------------------------------------------------------------
// 6. Route Normalization & Strict Contextual Inference
// ---------------------------------------------------------------------------

export interface ResolvedRoute {
  canonical: string;
  labelAr: string;
  inferredFromContext: boolean;
  isUncertain: boolean;
}

const ROUTE_LABELS_AR: Record<string, string> = {
  oral: 'فموي (عن طريق الفم)',
  sublingual: 'تحت اللسان',
  buccal: 'شدقي (في الخد)',
  iv: 'وريدي (IV)',
  im: 'عضلي (IM)',
  sc: 'تحت الجلد (SC)',
  iv_im: 'وريدي / عضلي (IV/IM)',
  intradermal: 'داخل الجلد (ID)',
  intrathecal: 'داخل القراب (IT)',
  parenteral_unspecified: 'حقن (الطريق الدقيق IV/IM/SC غير محدد)',
  topical: 'موضعي (خارجي)',
  transdermal: 'عبر الجلد',
  ophthalmic: 'عيني (للعين)',
  otic: 'أذني (للأذن)',
  nasal: 'أنفي (للأنف)',
  inhalation: 'استنشاق',
  rectal: 'شرجي',
  vaginal: 'مهبلي',
  unknown: 'غير محدد',
};

function matchExplicitRoute(norm: string): string | null {
  if (!norm) return null;

  // Dual IV/IM injection route explicitly written
  if (
    /(\biv\s*[\/&,]\s*im\b|\bim\s*[\/&,]\s*iv\b|\bi\.v\.\s*[\/&,]\s*i\.m\.|وريدي\s*(او|\/|و)\s*عضلي|عضلي\s*(او|\/|و)\s*وريدي)/i.test(
      norm
    )
  ) {
    return 'iv_im';
  }

  // Specific special routes first (before broad oral/topical)
  if (/\b(sublingual|s\.l\.|sl)\b|تحت اللسان/.test(norm)) return 'sublingual';
  if (/\bbuccal\b|شدقي|باطن الخد/.test(norm)) return 'buccal';
  if (/\b(intrathecal|i\.t\.)\b|داخل القراب/.test(norm)) return 'intrathecal';
  if (/\b(intradermal|i\.d\.)\b|داخل الجلد/.test(norm)) return 'intradermal';
  if (/\b(iv|i\.v\.|intravenous|iv infusion|iv bolus)\b|وريدي|عن طريق الوريد|بالوريد|تسريب وريدي/.test(norm)) {
    return 'iv';
  }
  if (/\b(im|i\.m\.|intramuscular)\b|عضلي|عن طريق العضل|بالعضل/.test(norm)) return 'im';
  if (/\b(sc|s\.c\.|sq|subq|subcutaneous)\b|تحت الجلد/.test(norm)) return 'sc';
  if (/\b(ophthalmic|ocular|intraocular|eye)\b|عيني|للعين|في العين/.test(norm)) return 'ophthalmic';
  if (/\b(otic|aural|ear)\b|اذني|للاذن|في الاذن/.test(norm)) return 'otic';
  if (/\b(nasal|intranasal)\b|انفي|للانف|في الانف/.test(norm)) return 'nasal';
  if (/\b(inhalation|inhaled|nebulized|respiratory)\b|استنشاق|عن طريق الاستنشاق|تبخيره/.test(norm)) {
    return 'inhalation';
  }
  if (/\b(rectal|rectally|p\.r\.|per rectum)\b|شرجي|عن طريق الشرج/.test(norm)) return 'rectal';
  if (/\b(vaginal|vaginally|p\.v\.|per vaginam)\b|مهبلي|عن طريق المهبل/.test(norm)) return 'vaginal';
  if (/\b(transdermal)\b|عبر الجلد/.test(norm)) return 'transdermal';
  if (/\b(topical|cutaneous|dermal|external)\b|موضعي|جلدي|للاستخدام الخارجي|علي الجلد/.test(norm)) {
    return 'topical';
  }
  if (/\b(oral|orally|po|p\.o\.|per os|by mouth)\b|فموي|عن طريق الفم|عبر الفم|بالفم|بلع/.test(norm)) {
    return 'oral';
  }
  // Generic parenteral / injection WITHOUT specifying IV/IM/SC -> NEVER assume IV!
  if (/\b(parenteral|injection|injectable|inj)\b|حقن|عن طريق الحقن|بالحقن/.test(norm)) {
    return 'parenteral_unspecified';
  }
  return null;
}

export function resolveRoute(
  administration: string | undefined | null,
  resolvedForm: ResolvedForm,
  contextText: string
): ResolvedRoute {
  // 1. Explicit administration field takes highest priority
  const adminNorm = normalizePharmaText(administration);
  const direct = matchExplicitRoute(adminNorm);
  if (direct && direct !== 'parenteral_unspecified') {
    return {
      canonical: direct,
      labelAr: ROUTE_LABELS_AR[direct] || direct,
      inferredFromContext: false,
      isUncertain: false,
    };
  }

  // 2. If dosageForm unambiguously defines route
  const formRouteMap: Record<string, string> = {
    sublingual_tablet: 'sublingual',
    buccal_tablet: 'buccal',
    vaginal_tablet: 'vaginal',
    eye_drops: 'ophthalmic',
    eye_ointment: 'ophthalmic',
    ear_drops: 'otic',
    nasal_drops: 'nasal',
    nasal_spray: 'nasal',
    oral_drops: 'oral',
    oral_spray: 'oral',
    oral_suspension: 'oral',
    syrup: 'oral',
    oral_solution: 'oral',
    powder_for_suspension: 'oral',
    effervescent_tablet: 'oral',
    chewable_tablet: 'oral',
    odt_tablet: 'oral',
    dispersible_tablet: 'oral',
    lozenge: 'oral',
    mouthwash: 'oral',
    inhaler: 'inhalation',
    nebulizer: 'inhalation',
    cream: 'topical',
    ointment: 'topical',
    gel: 'topical',
    emulgel: 'topical',
    lotion: 'topical',
    topical_spray: 'topical',
    topical_solution: 'topical',
    shampoo: 'topical',
    foam: 'topical',
    patch: 'transdermal',
    enema: 'rectal',
    infusion: 'iv',
  };

  if (formRouteMap[resolvedForm.canonical]) {
    const r = formRouteMap[resolvedForm.canonical];
    return {
      canonical: r,
      labelAr: ROUTE_LABELS_AR[r] || r,
      inferredFromContext: true,
      isUncertain: false,
    };
  }

  // 3. Context clues (administrationInstructions, dosage, pharmacistNotes, indications, brandName, etc.)
  const ctxNorm = normalizePharmaText(contextText);
  const ctxMatch = matchExplicitRoute(ctxNorm);
  if (ctxMatch && ctxMatch !== 'parenteral_unspecified') {
    return {
      canonical: ctxMatch,
      labelAr: ROUTE_LABELS_AR[ctxMatch] || ctxMatch,
      inferredFromContext: true,
      isUncertain: false,
    };
  }

  // 4. Careful oral confirmation for tablets/capsules ONLY when oral cues exist in context
  if (resolvedForm.isOralSolidCandidate && ctxNorm) {
    if (/(مع الماء|بكوب ماء|قبل الاكل|بعد الاكل|مع الاكل|تبلع كامله|تبلع بدون مضغ|with water|swallow whole|with food|after meal|before meal)/.test(ctxNorm)) {
      return {
        canonical: 'oral',
        labelAr: ROUTE_LABELS_AR.oral,
        inferredFromContext: true,
        isUncertain: false,
      };
    }
  }

  // 5. Generic injection without IV/IM/SC confirmation -> mark uncertain, NEVER assume IV!
  if (direct === 'parenteral_unspecified' || resolvedForm.isGenericInjection) {
    return {
      canonical: 'parenteral_unspecified',
      labelAr: ROUTE_LABELS_AR.parenteral_unspecified,
      inferredFromContext: false,
      isUncertain: true,
    };
  }

  // 6. Anything unconfirmed (including plain tablet/capsule with zero route context, or generic drops)
  return {
    canonical: 'unknown',
    labelAr: ROUTE_LABELS_AR.unknown,
    inferredFromContext: false,
    isUncertain: true,
  };
}

// ---------------------------------------------------------------------------
// 7. Full Clinical Profile & Pairwise Evaluation Engine
// ---------------------------------------------------------------------------

export interface AlternativeSourceDraft {
  id?: string;
  ingredients: Array<{ name: string; strength?: string; unit?: string; percentage?: string }>;
  strength: string;
  dosageForm: string;
  administration: string;
  genericName?: string;
  brandName?: string;
  dosage?: string;
  administrationInstructions?: string;
  indications?: string;
  pharmacistNotes?: string;
  fullComposition?: string;
}

export const ALTERNATIVE_CLINICAL_STATUS_LABELS_AR: Record<AlternativeClinicalStatus, string> = {
  exact_equivalent: 'مطابق دوائيًا',
  same_ingredient_form_diff: 'نفس المادة والتركيز مع اختلاف الشكل الصيدلاني',
  same_ingredient_strength_diff: 'نفس المادة مع اختلاف التركيز',
  route_diff: 'اختلاف طريق الإعطاء',
  release_diff: 'اختلاف نوع التحرر',
  combination_diff: 'تركيبة دوائية مختلفة',
  needs_pharmacist_review: 'بديل محتمل يحتاج مراجعة الصيدلي',
  not_equivalent: 'غير مطابق',
};

interface DrugClinicalProfile {
  ingredients: ParsedIngredient[];
  ingredientKeys: string[];
  parsedStrength: ParsedStrength;
  resolvedForm: ResolvedForm;
  resolvedRoute: ResolvedRoute;
  releaseType: CanonicalReleaseType;
  displayStrength: string;
}

function buildClinicalProfile(input: AlternativeSourceDraft): DrugClinicalProfile {
  const ingredients = extractParsedIngredients(input);
  const ingredientKeys = Array.from(new Set(ingredients.map((i) => i.canonicalKey))).sort();

  const contextText = [
    input.dosage,
    input.administrationInstructions,
    input.pharmacistNotes,
    input.indications,
    input.fullComposition,
    input.brandName,
    input.genericName,
  ]
    .filter(Boolean)
    .join(' | ');

  // Build strength: prefer explicit strength field; fallback to per-ingredient strengths
  let strengthRaw = (input.strength || '').trim();
  if (!strengthRaw) {
    const fromIngs = ingredients
      .map((i) => i.strengthRaw)
      .filter(Boolean)
      .join(' + ');
    if (fromIngs) strengthRaw = fromIngs;
  }
  const parsedStrength = parseStrength(strengthRaw);

  const releaseType = detectReleaseType([
    input.dosageForm,
    input.brandName,
    input.genericName,
    input.strength,
    input.administrationInstructions,
    input.pharmacistNotes,
  ]);

  const resolvedForm = resolveDosageForm(input.dosageForm, contextText);
  const resolvedRoute = resolveRoute(input.administration, resolvedForm, contextText);

  return {
    ingredients,
    ingredientKeys,
    parsedStrength,
    resolvedForm,
    resolvedRoute,
    releaseType,
    displayStrength: strengthRaw || parsedStrength.displayNormalized || 'غير محدد',
  };
}

function compareIngredientsAndSalts(
  src: DrugClinicalProfile,
  cand: DrugClinicalProfile
): {
  sharedKeys: string[];
  combinationMatch: 'same' | 'different';
  saltMatch: 'same' | 'different' | 'unspecified';
  saltNotesAr: string[];
  missingIngsInCand: string[];
  extraIngsInCand: string[];
  perIngredientStrengthMismatch: boolean;
  perIngredientStrengthNotesAr: string[];
} {
  const candSet = new Set(cand.ingredientKeys);
  const srcSet = new Set(src.ingredientKeys);

  const sharedKeys = src.ingredientKeys.filter((k) => candSet.has(k));
  const missingIngsInCand = src.ingredientKeys.filter((k) => !candSet.has(k));
  const extraIngsInCand = cand.ingredientKeys.filter((k) => !srcSet.has(k));

  const combinationMatch: 'same' | 'different' =
    sharedKeys.length > 0 &&
    missingIngsInCand.length === 0 &&
    extraIngsInCand.length === 0
      ? 'same'
      : 'different';

  let saltMatch: 'same' | 'different' | 'unspecified' = 'same';
  const saltNotesAr: string[] = [];
  let perIngredientStrengthMismatch = false;
  const perIngredientStrengthNotesAr: string[] = [];

  const srcMap = new Map(src.ingredients.map((i) => [i.canonicalKey, i]));
  const candMap = new Map(cand.ingredients.map((i) => [i.canonicalKey, i]));

  for (const key of sharedKeys) {
    const sIng = srcMap.get(key);
    const cIng = candMap.get(key);
    if (!sIng || !cIng) continue;

    // Salt check
    if (sIng.salt && cIng.salt) {
      if (sIng.salt !== cIng.salt) {
        saltMatch = 'different';
        saltNotesAr.push(
          `اختلاف الملح الكيميائي للمادة (${key}): ${formatSaltAr(cIng.salt)} مقابل ${formatSaltAr(sIng.salt)}`
        );
      }
    } else if (sIng.salt || cIng.salt) {
      if (saltMatch !== 'different') saltMatch = 'unspecified';
      saltNotesAr.push(
        `الملح الكيميائي غير محدد في أحد الدواءين للمادة (${key}): (${cIng.salt ? formatSaltAr(cIng.salt) : 'غير مذكور'}) مقابل (${sIng.salt ? formatSaltAr(sIng.salt) : 'غير مذكور'})`
      );
    }

    // Hydrate advisory (informational)
    if (sIng.hydrate && cIng.hydrate && sIng.hydrate !== cIng.hydrate) {
      saltNotesAr.push(
        `ملاحظة شكل هيدرات للمادة (${key}): ${cIng.hydrate} مقابل ${sIng.hydrate}`
      );
    }

    // Per-ingredient strength check (handles combination drugs accurately!)
    if (sIng.parsedStrength && cIng.parsedStrength) {
      if (!areParsedStrengthsEqual(sIng.parsedStrength, cIng.parsedStrength)) {
        perIngredientStrengthMismatch = true;
        perIngredientStrengthNotesAr.push(
          `اختلاف تركيز ${key}: ${cIng.strengthRaw || cIng.parsedStrength.displayNormalized} مقابل ${sIng.strengthRaw || sIng.parsedStrength.displayNormalized}`
        );
      }
    }
  }

  return {
    sharedKeys,
    combinationMatch,
    saltMatch,
    saltNotesAr,
    missingIngsInCand,
    extraIngsInCand,
    perIngredientStrengthMismatch,
    perIngredientStrengthNotesAr,
  };
}

function compareStrengths(
  src: DrugClinicalProfile,
  cand: DrugClinicalProfile,
  ingCmp: ReturnType<typeof compareIngredientsAndSalts>
): 'same' | 'different' | 'unknown' {
  if (ingCmp.perIngredientStrengthMismatch) return 'different';
  const a = src.parsedStrength;
  const b = cand.parsedStrength;
  if (!a.normalizedKey || !b.normalizedKey) return 'unknown';
  return areParsedStrengthsEqual(a, b) ? 'same' : 'different';
}

function compareReleaseTypes(
  a: CanonicalReleaseType,
  b: CanonicalReleaseType
): 'same' | 'different' | 'unknown' {
  // Two drugs with NO modified-release suffix at all are treated as equivalent conventional release
  if (a === 'unspecified' && b === 'unspecified') return 'same';
  if (a === b) return 'same';
  // Explicit IR vs unspecified plain tablet/capsule: compatible standard release
  if (
    (a === 'immediate' && b === 'unspecified') ||
    (a === 'unspecified' && b === 'immediate')
  ) {
    return 'same';
  }
  // Extended or Delayed vs anything else -> clinically critical release mismatch!
  return 'different';
}

function compareRoutes(
  a: ResolvedRoute,
  b: ResolvedRoute
): { status: 'same' | 'different' | 'unknown'; partialOverlap: boolean } {
  if (a.canonical === 'unknown' || b.canonical === 'unknown') {
    return { status: 'unknown', partialOverlap: false };
  }
  if (
    a.canonical === 'parenteral_unspecified' ||
    b.canonical === 'parenteral_unspecified'
  ) {
    return { status: 'unknown', partialOverlap: false };
  }
  if (a.canonical === b.canonical) {
    return { status: 'same', partialOverlap: false };
  }
  // Dual IV/IM vs single IV or IM requires pharmacist verification
  if (
    (a.canonical === 'iv_im' && (b.canonical === 'iv' || b.canonical === 'im')) ||
    (b.canonical === 'iv_im' && (a.canonical === 'iv' || a.canonical === 'im'))
  ) {
    return { status: 'unknown', partialOverlap: true };
  }
  return { status: 'different', partialOverlap: false };
}

function compareForms(
  a: ResolvedForm,
  b: ResolvedForm
): { status: 'same' | 'different' | 'unknown'; ambiguousDrops: boolean } {
  if (!a.canonical || !b.canonical) {
    return { status: 'unknown', ambiguousDrops: false };
  }
  if (a.isAmbiguousDrops || b.isAmbiguousDrops) {
    return { status: 'unknown', ambiguousDrops: true };
  }
  if (a.canonical === b.canonical) {
    return { status: 'same', ambiguousDrops: false };
  }
  return { status: 'different', ambiguousDrops: false };
}

export interface AlternativeEvaluationResult extends Omit<AlternativeCandidate, 'drug' | 'isLinked'> {
  clinicalStatus: AlternativeClinicalStatus;
  clinicalStatusLabelAr: string;
  reasonsAr: string[];
  differencesAr: string[];
  missingDataAr: string[];
  saltNotesAr: string[];
  releaseMatch: 'same' | 'different' | 'unknown';
  saltMatch: 'same' | 'different' | 'unspecified';
  combinationMatch: 'same' | 'different';
  requiresPharmacistReview: boolean;
  isAutoApproveBlocked: boolean;
}

export function evaluateAlternativePair(
  source: AlternativeSourceDraft,
  candidate: DrugFull
): AlternativeEvaluationResult {
  const src = buildClinicalProfile(source);
  const cand = buildClinicalProfile(candidate);

  const ingCmp = compareIngredientsAndSalts(src, cand);
  const strengthMatch = compareStrengths(src, cand, ingCmp);
  const formCmp = compareForms(src.resolvedForm, cand.resolvedForm);
  const routeCmp = compareRoutes(src.resolvedRoute, cand.resolvedRoute);
  const releaseMatch = compareReleaseTypes(src.releaseType, cand.releaseType);

  const reasonsAr: string[] = [];
  const differencesAr: string[] = [];
  const missingDataAr: string[] = [];

  // Collect missing / uncertain essential data
  if (!src.parsedStrength.normalizedKey) missingDataAr.push('تركيز الدواء المرجعي غير محدد');
  if (!cand.parsedStrength.normalizedKey) missingDataAr.push('تركيز الدواء البديل غير محدد');
  if (!src.resolvedForm.canonical) missingDataAr.push('الشكل الصيدلاني للدواء المرجعي غير محدد');
  if (!cand.resolvedForm.canonical) missingDataAr.push('الشكل الصيدلاني للدواء البديل غير محدد');
  if (src.resolvedForm.isAmbiguousDrops) missingDataAr.push('نوع القطرات للدواء المرجعي غير محدد (عينية/أذنية/أنفية/فموية)');
  if (cand.resolvedForm.isAmbiguousDrops) missingDataAr.push('نوع القطرات للدواء البديل غير محدد (عينية/أذنية/أنفية/فموية)');
  if (src.resolvedRoute.canonical === 'parenteral_unspecified') {
    missingDataAr.push('طريقة إعطاء الحقن للدواء المرجعي غير محددة (IV / IM / SC)');
  }
  if (cand.resolvedRoute.canonical === 'parenteral_unspecified') {
    missingDataAr.push('طريقة إعطاء الحقن للدواء البديل غير محددة (IV / IM / SC)');
  }
  if (src.resolvedRoute.canonical === 'unknown') {
    missingDataAr.push('طريق إعطاء الدواء المرجعي غير موثق صراحةً');
  }
  if (cand.resolvedRoute.canonical === 'unknown') {
    missingDataAr.push('طريق إعطاء الدواء البديل غير موثق صراحةً');
  }
  if (routeCmp.partialOverlap) {
    missingDataAr.push('تداخل جزئي في طريق الحقن (IV/IM مقابل طريق مفرد) يحتاج تأكيد الصيدلي');
  }

  // Collect clear differences
  if (ingCmp.combinationMatch === 'different' && ingCmp.sharedKeys.length > 0) {
    if (ingCmp.missingIngsInCand.length > 0) {
      differencesAr.push(`ينقص في البديل مادة فعالة: ${ingCmp.missingIngsInCand.join('، ')}`);
    }
    if (ingCmp.extraIngsInCand.length > 0) {
      differencesAr.push(`توجد مادة فعالة إضافية في البديل: ${ingCmp.extraIngsInCand.join('، ')}`);
    }
  }
  if (strengthMatch === 'different') {
    if (ingCmp.perIngredientStrengthNotesAr.length > 0) {
      differencesAr.push(...ingCmp.perIngredientStrengthNotesAr);
    } else {
      differencesAr.push(`اختلاف التركيز (${cand.displayStrength} مقابل ${src.displayStrength})`);
    }
  }
  if (releaseMatch === 'different') {
    differencesAr.push(
      `اختلاف نوع التحرر (${RELEASE_LABELS_AR[cand.releaseType]} مقابل ${RELEASE_LABELS_AR[src.releaseType]})`
    );
  }
  if (routeCmp.status === 'different') {
    differencesAr.push(
      `اختلاف طريق الإعطاء (${cand.resolvedRoute.labelAr} مقابل ${src.resolvedRoute.labelAr})`
    );
  }
  if (formCmp.status === 'different') {
    differencesAr.push(
      `اختلاف الشكل الصيدلاني (${cand.resolvedForm.labelAr} مقابل ${src.resolvedForm.labelAr})`
    );
  }
  if (ingCmp.saltNotesAr.length > 0) {
    differencesAr.push(...ingCmp.saltNotesAr);
  }

  // Determine exact 8-tier clinical status
  let clinicalStatus: AlternativeClinicalStatus;
  let legacyMatchType: AlternativeMatchType;
  let requiresPharmacistReview = false;
  let isAutoApproveBlocked = false;
  let score = 0;

  if (ingCmp.sharedKeys.length === 0) {
    clinicalStatus = 'not_equivalent';
    legacyMatchType = 'manual';
    requiresPharmacistReview = true;
    isAutoApproveBlocked = true;
    reasonsAr.push('لا يوجد اشتراك في المواد الفعالة الأساسية.');
    score = 0;
  } else if (ingCmp.combinationMatch === 'different') {
    clinicalStatus = 'combination_diff';
    legacyMatchType = 'strength_diff';
    requiresPharmacistReview = true;
    isAutoApproveBlocked = true;
    reasonsAr.push(
      `يشترك الدواءان في (${ingCmp.sharedKeys.join('، ')}) لكن عدد أو تركيبة المواد الفعالة مختلفة.`
    );
    score = 40 + ingCmp.sharedKeys.length * 10;
  } else if (strengthMatch === 'different') {
    clinicalStatus = 'same_ingredient_strength_diff';
    legacyMatchType = 'strength_diff';
    requiresPharmacistReview = true;
    isAutoApproveBlocked = true;
    reasonsAr.push('نفس المادة الفعالة لكن التركيز مختلف بعد توحيد الوحدات.');
    score = 80 + ingCmp.sharedKeys.length * 5;
  } else if (releaseMatch === 'different') {
    clinicalStatus = 'release_diff';
    legacyMatchType = 'form_diff';
    requiresPharmacistReview = true;
    isAutoApproveBlocked = true;
    reasonsAr.push('نفس المادة الفعالة والتركيز لكن نوع التحرر مختلف (عادي / ممتد / مقاوم للمعدة).');
    score = 105 + ingCmp.sharedKeys.length * 5;
  } else if (routeCmp.status === 'different') {
    clinicalStatus = 'route_diff';
    legacyMatchType = 'route_diff';
    requiresPharmacistReview = true;
    isAutoApproveBlocked = true;
    reasonsAr.push('نفس المادة الفعالة لكن طريق الإعطاء مختلف.');
    score = 90 + ingCmp.sharedKeys.length * 5;
  } else if (formCmp.status === 'different') {
    clinicalStatus = 'same_ingredient_form_diff';
    legacyMatchType = 'form_diff';
    requiresPharmacistReview = true;
    isAutoApproveBlocked = true;
    reasonsAr.push('نفس المادة الفعالة والتركيز مع اختلاف الشكل الصيدلاني.');
    score = 120 + ingCmp.sharedKeys.length * 5;
  } else if (
    missingDataAr.length > 0 ||
    ingCmp.saltMatch === 'different' ||
    ingCmp.saltMatch === 'unspecified' ||
    strengthMatch === 'unknown' ||
    formCmp.status === 'unknown' ||
    routeCmp.status === 'unknown'
  ) {
    clinicalStatus = 'needs_pharmacist_review';
    legacyMatchType =
      strengthMatch === 'unknown'
        ? 'strength_diff'
        : routeCmp.status === 'unknown'
          ? 'route_diff'
          : formCmp.status === 'unknown'
            ? 'form_diff'
            : 'manual';
    requiresPharmacistReview = true;
    isAutoApproveBlocked = true;
    if (ingCmp.saltMatch === 'different') {
      reasonsAr.push('نفس المادة الأساسية والتركيز لكن يختلف الملح الكيميائي؛ يلزم قرار الصيدلي قبل الاعتماد.');
    } else if (ingCmp.saltMatch === 'unspecified') {
      reasonsAr.push('نفس المادة الأساسية والتركيز لكن الملح الكيميائي غير محدد في أحد الدواءين؛ يُنصح بالمراجعة.');
    } else {
      reasonsAr.push('بيانات أساسية غير مكتملة أو تحتاج توضيحاً قبل اعتبار الدواءين مطابقين دوائياً.');
    }
    score = ingCmp.saltMatch === 'different' ? 145 : 155;
  } else {
    clinicalStatus = 'exact_equivalent';
    legacyMatchType = 'exact';
    requiresPharmacistReview = false;
    isAutoApproveBlocked = false;
    reasonsAr.push(
      'تطابق تام في المادة الفعالة والتركيز (بعد توحيد الوحدات) والشكل الصيدلاني وطريق الإعطاء ونوع التحرر.'
    );
    if (src.resolvedRoute.inferredFromContext || cand.resolvedRoute.inferredFromContext) {
      reasonsAr.push('تم تأكيد طريق الإعطاء من سياق بيانات الدواء.');
    }
    score = 200 + ingCmp.sharedKeys.length * 10;
  }

  return {
    sharedIngredients: ingCmp.sharedKeys,
    strengthMatch,
    formMatch: formCmp.status,
    routeMatch: routeCmp.status,
    releaseMatch,
    saltMatch: ingCmp.saltMatch,
    combinationMatch: ingCmp.combinationMatch,
    matchType: legacyMatchType,
    clinicalStatus,
    clinicalStatusLabelAr: ALTERNATIVE_CLINICAL_STATUS_LABELS_AR[clinicalStatus],
    reasonsAr,
    differencesAr,
    missingDataAr,
    saltNotesAr: ingCmp.saltNotesAr,
    sourceSummary: {
      resolvedFormLabelAr: src.resolvedForm.labelAr,
      resolvedRouteLabelAr: src.resolvedRoute.labelAr,
      releaseLabelAr: RELEASE_LABELS_AR[src.releaseType],
      strengthLabel: src.displayStrength,
    },
    candidateSummary: {
      resolvedFormLabelAr: cand.resolvedForm.labelAr,
      resolvedRouteLabelAr: cand.resolvedRoute.labelAr,
      releaseLabelAr: RELEASE_LABELS_AR[cand.releaseType],
      strengthLabel: cand.displayStrength,
    },
    requiresPharmacistReview,
    isAutoApproveBlocked,
    score,
  };
}

export function findAlternativeCandidates(
  source: AlternativeSourceDraft,
  allDrugs: DrugFull[],
  existingLinkedIds: Set<string>
): AlternativeCandidate[] {
  const srcProfile = buildClinicalProfile(source);
  if (srcProfile.ingredientKeys.length === 0) return [];

  const candidates: AlternativeCandidate[] = [];

  for (const candidate of allDrugs) {
    if (source.id && candidate.id === source.id) continue;
    const evaluation = evaluateAlternativePair(source, candidate);
    if (evaluation.clinicalStatus === 'not_equivalent') continue;

    candidates.push({
      drug: candidate,
      ...evaluation,
      isLinked: existingLinkedIds.has(candidate.id),
    });
  }

  return candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return compareDrugsByCheapestPrice(a.drug, b.drug);
  });
}

export function getLinkedAlternativesForDrug(
  drugId: string,
  allAlternatives: AlternativeLink[],
  allDrugs: DrugFull[]
): Array<{ link: AlternativeLink; drug: DrugFull }> {
  const drugMap = new Map(allDrugs.map((d) => [d.id, d]));
  const seen = new Set<string>();
  const results: Array<{ link: AlternativeLink; drug: DrugFull }> = [];

  for (const link of allAlternatives) {
    let partnerId: string | null = null;
    if (link.drugId === drugId) partnerId = link.alternativeDrugId;
    else if (link.alternativeDrugId === drugId) partnerId = link.drugId;

    if (partnerId && !seen.has(partnerId)) {
      const partner = drugMap.get(partnerId);
      if (partner) {
        seen.add(partnerId);
        results.push({ link, drug: partner });
      }
    }
  }

  return results;
}

export function describeAlternativeDifferences(
  baseDrug: Partial<AlternativeSourceDraft> & Pick<AlternativeSourceDraft, 'strength' | 'dosageForm' | 'administration'>,
  altDrug: Partial<AlternativeSourceDraft> & Pick<AlternativeSourceDraft, 'strength' | 'dosageForm' | 'administration'>
): string[] {
  const srcDraft: AlternativeSourceDraft = {
    ingredients: baseDrug.ingredients || [],
    strength: baseDrug.strength,
    dosageForm: baseDrug.dosageForm,
    administration: baseDrug.administration,
    genericName: baseDrug.genericName,
    brandName: baseDrug.brandName,
    dosage: baseDrug.dosage,
    administrationInstructions: baseDrug.administrationInstructions,
    indications: baseDrug.indications,
    pharmacistNotes: baseDrug.pharmacistNotes,
    fullComposition: baseDrug.fullComposition,
  };
  const altDraft: AlternativeSourceDraft = {
    ingredients: altDrug.ingredients || [],
    strength: altDrug.strength,
    dosageForm: altDrug.dosageForm,
    administration: altDrug.administration,
    genericName: altDrug.genericName,
    brandName: altDrug.brandName,
    dosage: altDrug.dosage,
    administrationInstructions: altDrug.administrationInstructions,
    indications: altDrug.indications,
    pharmacistNotes: altDrug.pharmacistNotes,
    fullComposition: altDrug.fullComposition,
  };

  const src = buildClinicalProfile(srcDraft);
  const alt = buildClinicalProfile(altDraft);
  const notes: string[] = [];

  if (src.parsedStrength.normalizedKey && alt.parsedStrength.normalizedKey) {
    if (areParsedStrengthsEqual(src.parsedStrength, alt.parsedStrength)) {
      notes.push('نفس التركيز');
    } else {
      notes.push(`اختلاف التركيز (${alt.displayStrength} مقابل ${src.displayStrength})`);
    }
  } else if (alt.parsedStrength.normalizedKey) {
    notes.push(`التركيز: ${alt.displayStrength}`);
  } else {
    notes.push('التركيز غير محدد');
  }

  const formCmp = compareForms(src.resolvedForm, alt.resolvedForm);
  if (formCmp.status === 'same') {
    notes.push(`نفس الشكل (${alt.resolvedForm.labelAr})`);
  } else if (formCmp.status === 'different') {
    notes.push(`اختلاف الشكل (${alt.resolvedForm.labelAr} مقابل ${src.resolvedForm.labelAr})`);
  } else if (alt.resolvedForm.canonical) {
    notes.push(`الشكل: ${alt.resolvedForm.labelAr}`);
  }

  const routeCmp = compareRoutes(src.resolvedRoute, alt.resolvedRoute);
  if (routeCmp.status === 'different') {
    notes.push(`اختلاف طريق الإعطاء (${alt.resolvedRoute.labelAr} مقابل ${src.resolvedRoute.labelAr})`);
  } else if (routeCmp.status === 'same' && src.resolvedRoute.canonical !== 'unknown') {
    notes.push(`طريق الإعطاء: ${alt.resolvedRoute.labelAr}`);
  } else if (alt.resolvedRoute.canonical === 'parenteral_unspecified') {
    notes.push('طريق الحقن غير محدد (IV/IM/SC)');
  }

  const relCmp = compareReleaseTypes(src.releaseType, alt.releaseType);
  if (relCmp === 'different') {
    notes.push(`اختلاف التحرر (${RELEASE_LABELS_AR[alt.releaseType]} مقابل ${RELEASE_LABELS_AR[src.releaseType]})`);
  }

  if (src.ingredientKeys.length > 0 && alt.ingredientKeys.length > 0) {
    const ingCmp = compareIngredientsAndSalts(src, alt);
    if (ingCmp.saltNotesAr.length > 0) {
      notes.push(...ingCmp.saltNotesAr);
    }
  }

  return notes;
}

// ---------------------------------------------------------------------------
// 8. Price Parsing, Normalized Grouping & Exported Compatibility Helpers
// ---------------------------------------------------------------------------

/**
 * Extracts a numeric price for sorting cheapest -> highest.
 * Returns null if empty or non-numeric so unpriced items always sort after priced ones.
 */
export function parseDrugNumericPrice(priceRaw: string | undefined | null): number | null {
  if (!priceRaw) return null;
  const ascii = toAsciiDigits(String(priceRaw)).trim();
  if (!ascii) return null;

  const match = ascii.match(/\d[\d,]*(\.\d+)?/);
  if (!match) return null;

  let token = match[0];
  if (!token.includes('.') && /^[\d]+,\d{1,2}$/.test(token)) {
    token = token.replace(',', '.');
  } else {
    token = token.replace(/,/g, '');
  }

  const parsed = Number.parseFloat(token);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

export function normalizeStrengthKey(val: string): string {
  const parsed = parseStrength(val);
  if (parsed.normalizedKey) return parsed.normalizedKey;
  return toAsciiDigits(val).trim().toLowerCase().replace(/\s+/g, '');
}

export function getDrugStrengthDisplay(drug: DrugFull): { key: string; label: string } {
  const direct = (drug.strength || '').trim();
  if (direct) {
    return {
      key: normalizeStrengthKey(direct),
      label: direct,
    };
  }
  const fromIngs = (drug.ingredients || [])
    .map((i) => `${i.strength || ''}${i.unit ? ` ${i.unit}` : ''}`.trim())
    .filter(Boolean)
    .join(' + ');
  if (fromIngs) {
    return {
      key: normalizeStrengthKey(fromIngs),
      label: fromIngs,
    };
  }
  return {
    key: '__unspecified__',
    label: 'تركيز غير محدد',
  };
}

export function getDrugIngredientSignature(drug: DrugFull): {
  key: string;
  label: string;
  tokens: string[];
} {
  const parsed = extractParsedIngredients({
    ingredients: drug.ingredients || [],
    genericName: drug.genericName,
  });
  const uniqueSorted = Array.from(new Set(parsed.map((p) => p.canonicalKey))).sort();

  const label =
    drug.ingredients.length > 0
      ? drug.ingredients.map((i) => i.name.trim()).filter(Boolean).join(' + ')
      : drug.genericName.trim() || 'غير محدد';

  return {
    key: uniqueSorted.join(' + '),
    label,
    tokens: uniqueSorted,
  };
}

export function areDosageFormsEquivalent(formA: string | undefined | null, formB: string | undefined | null): boolean {
  const a = resolveDosageForm(formA);
  const b = resolveDosageForm(formB);
  if (!a.canonical || !b.canonical) return false;
  if (a.isAmbiguousDrops || b.isAmbiguousDrops) return false;
  return a.canonical === b.canonical;
}

export function compareDrugsByCheapestPrice(a: DrugFull, b: DrugFull): number {
  const pa = parseDrugNumericPrice(a.price);
  const pb = parseDrugNumericPrice(b.price);
  if (pa !== null && pb !== null) {
    if (pa !== pb) return pa - pb;
    return (a.brandName || a.genericName).localeCompare(b.brandName || b.genericName, 'ar');
  }
  if (pa !== null) return -1;
  if (pb !== null) return 1;
  return (a.brandName || a.genericName).localeCompare(b.brandName || b.genericName, 'ar');
}

export interface PricedAlternativeGroup {
  groupKey: string;
  ingredientKey: string;
  ingredientLabel: string;
  strengthKey: string;
  strengthLabel: string;
  drugs: DrugFull[];
  cheapestPrice: number | null;
  highestPrice: number | null;
}

export function groupDrugsByIngredientAndStrength(
  drugs: DrugFull[]
): PricedAlternativeGroup[] {
  const map = new Map<string, PricedAlternativeGroup>();

  for (const drug of drugs) {
    const ing = getDrugIngredientSignature(drug);
    if (!ing.key) continue;
    const str = getDrugStrengthDisplay(drug);
    const groupKey = `${ing.key}__${str.key}`;

    const existing = map.get(groupKey);
    if (existing) {
      existing.drugs.push(drug);
    } else {
      map.set(groupKey, {
        groupKey,
        ingredientKey: ing.key,
        ingredientLabel: ing.label,
        strengthKey: str.key,
        strengthLabel: str.label,
        drugs: [drug],
        cheapestPrice: null,
        highestPrice: null,
      });
    }
  }

  const groups = Array.from(map.values());
  for (const g of groups) {
    g.drugs.sort(compareDrugsByCheapestPrice);
    const priced = g.drugs
      .map((d) => parseDrugNumericPrice(d.price))
      .filter((p): p is number => p !== null);
    g.cheapestPrice = priced.length > 0 ? Math.min(...priced) : null;
    g.highestPrice = priced.length > 0 ? Math.max(...priced) : null;
  }

  return groups.sort((a, b) => {
    if (b.drugs.length !== a.drugs.length) return b.drugs.length - a.drugs.length;
    return a.ingredientLabel.localeCompare(b.ingredientLabel);
  });
}

// Re-export helper for consumers checking clinical classification badge styling
export function getClinicalStatusBadgeClasses(status?: AlternativeClinicalStatus): string {
  switch (status) {
    case 'exact_equivalent':
      return 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200';
    case 'needs_pharmacist_review':
      return 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200';
    case 'same_ingredient_form_diff':
      return 'bg-sky-50 dark:bg-sky-950/60 border-sky-300 dark:border-sky-700 text-sky-800 dark:text-sky-200';
    case 'release_diff':
      return 'bg-orange-50 dark:bg-orange-950/60 border-orange-300 dark:border-orange-700 text-orange-800 dark:text-orange-200';
    case 'route_diff':
      return 'bg-purple-50 dark:bg-purple-950/60 border-purple-300 dark:border-purple-700 text-purple-800 dark:text-purple-200';
    case 'same_ingredient_strength_diff':
      return 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-700 text-indigo-800 dark:text-indigo-200';
    case 'combination_diff':
      return 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200';
    case 'not_equivalent':
    default:
      return 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300';
  }
}

export { normalizeToken };

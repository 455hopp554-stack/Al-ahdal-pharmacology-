import type { Category, DrugFull } from '../types/pharmacology';
import { getCategoryPath } from './categoriesTree';

export type TherapeuticPopulation = 'pregnancy' | 'pediatric';

export type TherapeuticSafetyStatus =
  | 'suitable'
  | 'caution'
  | 'pending_review'
  | 'contraindicated';

export type TherapeuticIconKey =
  | 'constipation'
  | 'acidity'
  | 'nausea'
  | 'diarrhea'
  | 'colic'
  | 'spasm'
  | 'pain'
  | 'fever'
  | 'allergy'
  | 'cough'
  | 'congestion'
  | 'asthma'
  | 'bacteria'
  | 'fungus'
  | 'virus'
  | 'parasite'
  | 'uti'
  | 'anemia'
  | 'vitamin'
  | 'hydration'
  | 'skin'
  | 'eye'
  | 'ear'
  | 'oral'
  | 'thyroid'
  | 'diabetes'
  | 'hypertension'
  | 'seizure'
  | 'cardiac'
  | 'other';

export interface TherapeuticGroupMeta {
  id: string;
  labelAr: string;
  labelEn: string;
  order: number;
}

export interface TherapeuticConditionDef {
  id: string;
  groupId: string;
  labelAr: string;
  labelEn: string;
  descriptionAr: string;
  iconKey: TherapeuticIconKey;
  populations: TherapeuticPopulation[];
  /**
   * Indication / therapeutic-class cues ONLY (Arabic & English).
   * Strictly NOT matched against brand/generic drug names to prevent false name-based links.
   */
  keywords: string[];
}

export interface DrugSafetyEvaluation {
  status: TherapeuticSafetyStatus;
  statusLabelAr: string;
  summaryAr: string;
  trimesterNote?: string;
  ageNote?: string;
  dosageNote?: string;
  formulationNote?: string;
  warnings: string[];
  verificationSource: 'drug_file' | 'clinical_rule' | 'both' | 'insufficient_data';
}

export interface TherapeuticDrugEntry {
  drug: DrugFull;
  originalCategoryPath: string;
  safety: DrugSafetyEvaluation;
  matchedConditionIds: string[];
  matchedReasonsByCondition: Record<string, string[]>;
}

export interface TherapeuticConditionBucket {
  condition: TherapeuticConditionDef;
  group: TherapeuticGroupMeta;
  entries: TherapeuticDrugEntry[];
  counts: {
    total: number;
    eligible: number; // suitable + caution + pending_review (excludes contraindicated)
    suitable: number;
    caution: number;
    pending: number;
    contraindicated: number;
  };
}

export interface TherapeuticPopulationIndex {
  population: TherapeuticPopulation;
  groups: Array<{
    group: TherapeuticGroupMeta;
    buckets: TherapeuticConditionBucket[];
  }>;
  buckets: TherapeuticConditionBucket[];
  bucketsById: Record<string, TherapeuticConditionBucket>;
  uniqueCounts: {
    totalLinked: number;
    eligible: number;
    suitable: number;
    caution: number;
    pending: number;
    contraindicated: number;
  };
}

export const THERAPEUTIC_GROUPS: TherapeuticGroupMeta[] = [
  { id: 'gi', labelAr: 'الجهاز الهضمي', labelEn: 'Gastrointestinal', order: 1 },
  { id: 'pain-fever', labelAr: 'الألم والحرارة', labelEn: 'Pain & Fever', order: 2 },
  {
    id: 'respiratory-allergy',
    labelAr: 'الحساسية والجهاز التنفسي',
    labelEn: 'Allergy & Respiratory',
    order: 3,
  },
  { id: 'infections', labelAr: 'العدوى والالتهابات', labelEn: 'Infections', order: 4 },
  {
    id: 'blood-nutrition',
    labelAr: 'الدم والتغذية والفيتامينات',
    labelEn: 'Blood & Nutrition',
    order: 5,
  },
  {
    id: 'derm-ent-eye',
    labelAr: 'الجلدية والعيون والأذن والفم',
    labelEn: 'Skin, Eye, Ear & Oral',
    order: 6,
  },
  { id: 'other', labelAr: 'أقسام علاجية أخرى', labelEn: 'Other Conditions', order: 7 },
];

export const THERAPEUTIC_CONDITIONS: TherapeuticConditionDef[] = [
  // الجهاز الهضمي
  {
    id: 'constipation',
    groupId: 'gi',
    labelAr: 'مضادات الإمساك',
    labelEn: 'Constipation',
    descriptionAr: 'تجميع جميع الملينات والأدوية الموثقة لعلاج الإمساك من مختلف فروع شجرة التصنيفات.',
    iconKey: 'constipation',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'امساك',
      'الامساك',
      'مضاد امساك',
      'مضادات الامساك',
      'ملين',
      'ملينات',
      'ملينه',
      'اسموزي',
      'اسموزيه',
      'تليين البراز',
      'صعوبه التبرز',
      'constipation',
      'laxative',
      'osmotic laxative',
      'stool softener',
      'bowel evacuation',
      'hard stool',
    ],
  },
  {
    id: 'acidity-gerd',
    groupId: 'gi',
    labelAr: 'علاج الحموضة والارتجاع المريئي',
    labelEn: 'Acidity, Heartburn & GERD',
    descriptionAr: 'أدوية حرقة المعدة والحموضة والارتجاع المريئي والتهاب المعدة وفق الملاءمة والتركيبة.',
    iconKey: 'acidity',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'حموضه',
      'الحموضه',
      'حرقه المعده',
      'حرقه',
      'ارتجاع',
      'الارتجاع',
      'ارتجاع مريئي',
      'ارتجاع معدي مريئي',
      'مضاد حموضه',
      'مضادات الحموضه',
      'حارق',
      'قرحه المعده',
      'قرحه الاثني عشر',
      'التهاب المعده',
      'حمايه المعده',
      'acidity',
      'heartburn',
      'gerd',
      'gastroesophageal reflux',
      'acid reflux',
      'antacid',
      'alginate',
      'dyspepsia',
      'indigestion',
      'peptic ulcer',
      'gastritis',
      'acid suppression',
    ],
  },
  {
    id: 'nausea-vomiting',
    groupId: 'gi',
    labelAr: 'علاج الغثيان والقيء',
    labelEn: 'Nausea & Vomiting',
    descriptionAr: 'مضادات القيء وعلاج غثيان الحمل والقيء الحاد مع مراعاة الأمان والعمر.',
    iconKey: 'nausea',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'غثيان',
      'الغثيان',
      'قيء',
      'القيء',
      'ترجيع',
      'تقيؤ',
      'مضاد قيء',
      'مضادات القيء',
      'غثيان الحمل',
      'دوخه الحمل',
      'nausea',
      'vomiting',
      'emesis',
      'antiemetic',
      'morning sickness',
      'hyperemesis',
    ],
  },
  {
    id: 'diarrhea',
    groupId: 'gi',
    labelAr: 'علاج الإسهال',
    labelEn: 'Diarrhea',
    descriptionAr: 'أدوية علاج الإسهال ودعم توازن الأمعاء مع التحقق الدقيق من ملاءمة العمر والحمل.',
    iconKey: 'diarrhea',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'اسهال',
      'الاسهال',
      'مضاد اسهال',
      'مضادات الاسهال',
      'ليونه البراز',
      'بكتيريا نافعه',
      'بروبيوتيك',
      'diarrhea',
      'diarrhoea',
      'antidiarrheal',
      'acute diarrhea',
      'probiotic',
      'loose stool',
    ],
  },
  {
    id: 'colic-gas',
    groupId: 'gi',
    labelAr: 'علاج المغص والغازات',
    labelEn: 'Colic, Bloating & Gas',
    descriptionAr: 'علاجات الغازات والانتفاخ ومغص الرضع والأطفال والانتفاخ أثناء الحمل.',
    iconKey: 'colic',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'غازات',
      'الغازات',
      'انتفاخ',
      'الانتفاخ',
      'مغص الرضع',
      'مغص الاطفال',
      'طارد غازات',
      'تطبل البطن',
      'colic',
      'infant colic',
      'flatulence',
      'bloating',
      'antiflatulent',
      'gas relief',
      'excess gas',
      'distension',
    ],
  },
  {
    id: 'spasm-abdominal-pain',
    groupId: 'gi',
    labelAr: 'علاج التقلصات والمغص الهضمي',
    labelEn: 'Abdominal Spasms',
    descriptionAr: 'مضادات التقلصات المعوية والبطنية مع مراعاة الأمان في الحمل والأطفال.',
    iconKey: 'spasm',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'مغص',
      'تقلصات',
      'تقلصات المعده',
      'تقلصات الامعاء',
      'تشنج البطن',
      'مضاد تقلص',
      'مضادات التقلص',
      'قولون عصبي',
      'spasm',
      'antispasmodic',
      'abdominal cramp',
      'intestinal cramp',
      'irritable bowel',
      'ibs',
    ],
  },

  // الألم والحرارة
  {
    id: 'analgesics',
    groupId: 'pain-fever',
    labelAr: 'مسكنات الألم',
    labelEn: 'Pain Relief',
    descriptionAr: 'مسكنات الألم والصداع وآلام الأسنان والعضلات مع بيان الثلث الحملي أو العمر المسموح.',
    iconKey: 'pain',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'الم',
      'الام',
      'مسكن',
      'مسكنات',
      'تسكين الالم',
      'صداع',
      'الصداع',
      'الم الاسنان',
      'الم العضلات',
      'الم المفاصل',
      'التهاب والم',
      'pain',
      'analgesic',
      'analgesia',
      'headache',
      'migraine',
      'toothache',
      'myalgia',
      'pain relief',
      'mild pain',
      'moderate pain',
      'teething pain',
    ],
  },
  {
    id: 'antipyretics',
    groupId: 'pain-fever',
    labelAr: 'خافضات الحرارة',
    labelEn: 'Fever Reduction',
    descriptionAr: 'الأدوية الموثقة لخفض الحرارة والحمى مع ضبط الجرعة حسب الوزن للأطفال.',
    iconKey: 'fever',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'حراره',
      'الحراره',
      'خافض حراره',
      'خافضات الحراره',
      'خفض الحراره',
      'حمي',
      'الحمي',
      'ارتفاع الحراره',
      'سخونه',
      'fever',
      'antipyretic',
      'pyrexia',
      'temperature reduction',
      'febrile',
    ],
  },

  // الحساسية والجهاز التنفسي
  {
    id: 'allergy',
    groupId: 'respiratory-allergy',
    labelAr: 'مضادات الحساسية',
    labelEn: 'Allergies & Antihistamines',
    descriptionAr: 'علاجات الحساسية الموسمية والشرى وحساسية الأنف والجلد.',
    iconKey: 'allergy',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'حساسيه',
      'الحساسيه',
      'مضاد حساسيه',
      'مضادات الحساسيه',
      'هيستامين',
      'مضاد هيستامين',
      'مضادات الهيستامين',
      'تحسس',
      'حكه',
      'ارتيكاريا',
      'شري',
      'حساسيه الانف',
      'allergy',
      'allergic',
      'antihistamine',
      'urticaria',
      'allergic rhinitis',
      'hay fever',
      'pruritus',
      'hives',
    ],
  },
  {
    id: 'cough',
    groupId: 'respiratory-allergy',
    labelAr: 'علاج السعال',
    labelEn: 'Cough',
    descriptionAr: 'علاجات السعال الجاف والمصحوب ببلغم مع التحقق من العمر المسموح وتركيبة الدواء.',
    iconKey: 'cough',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'سعال',
      'السعال',
      'كحه',
      'الكحه',
      'مهدئ سعال',
      'طارد بلغم',
      'مذيب بلغم',
      'بلغم',
      'مقشع',
      'cough',
      'antitussive',
      'expectorant',
      'mucolytic',
      'dry cough',
      'productive cough',
      'phlegm',
    ],
  },
  {
    id: 'nasal-congestion',
    groupId: 'respiratory-allergy',
    labelAr: 'علاج احتقان الأنف',
    labelEn: 'Nasal Congestion',
    descriptionAr: 'بخاخات وقطرات ومزيلات احتقان الأنف والرشح والزكام مع عزل المواد غير المناسبة.',
    iconKey: 'congestion',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'احتقان',
      'احتقان الانف',
      'انسداد الانف',
      'رشح',
      'زكام',
      'نزله برد',
      'جيوب انفيه',
      'محلول ملحي للانف',
      'قطره انف',
      'بخاخ انف',
      'nasal congestion',
      'decongestant',
      'stuffy nose',
      'rhinitis',
      'common cold',
      'sinusitis',
      'nasal saline',
      'coryza',
    ],
  },
  {
    id: 'asthma',
    groupId: 'respiratory-allergy',
    labelAr: 'علاج الربو وضيق التنفس',
    labelEn: 'Asthma & Bronchospasm',
    descriptionAr: 'موسعات الشعب الهوائية وبخاخات وأدوية الربو وضيق التنفس والصفير.',
    iconKey: 'asthma',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'ربو',
      'الربو',
      'ضيق تنفس',
      'شعب هوائيه',
      'موسع شعب',
      'قصبات',
      'صفير',
      'تحسس صدري',
      'حساسيه الصدر',
      'asthma',
      'bronchospasm',
      'bronchodilator',
      'wheezing',
      'reactive airway',
      'shortness of breath',
      'bronchitis',
    ],
  },

  // العدوى والالتهابات
  {
    id: 'bacterial-infections',
    groupId: 'infections',
    labelAr: 'علاج الالتهابات البكتيرية',
    labelEn: 'Bacterial Infections',
    descriptionAr: 'المضادات الحيوية لعلاج الالتهابات البكتيرية مع فحص الأمان للحمل والأطفال والوزن.',
    iconKey: 'bacteria',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'بكتيريا',
      'بكتيريه',
      'عدوي بكتيريه',
      'مضاد حيوي',
      'مضادات حيويه',
      'التهاب حلق',
      'التهاب لوزتين',
      'التهاب رئوي',
      'التهاب بكتيري',
      'bacterial infection',
      'antibiotic',
      'antibacterial',
      'tonsillitis',
      'pharyngitis',
      'pneumonia',
      'cellulitis',
      'streptococcal',
    ],
  },
  {
    id: 'fungal-infections',
    groupId: 'infections',
    labelAr: 'علاج العدوى الفطرية',
    labelEn: 'Fungal Infections',
    descriptionAr: 'مضادات الفطريات الموضعية والفموية وفطريات الفم والجلد والتهابات الفطريات المهبلية.',
    iconKey: 'fungus',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'فطريات',
      'الفطريات',
      'عدوي فطريه',
      'مضاد فطريات',
      'مضادات الفطريات',
      'كانديدا',
      'سلاق',
      'تينا',
      'سعفه',
      'fungal',
      'antifungal',
      'candida',
      'candidiasis',
      'thrush',
      'mycosis',
      'tinea',
      'ringworm',
    ],
  },
  {
    id: 'viral-infections',
    groupId: 'infections',
    labelAr: 'علاج العدوى الفيروسية',
    labelEn: 'Viral Infections',
    descriptionAr: 'مضادات الفيروسات لعلاج الهربس والإنفلونزا والالتهابات الفيروسية الموثقة.',
    iconKey: 'virus',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'فيروس',
      'فيروسي',
      'فيروسيه',
      'عدوي فيروسيه',
      'مضاد فيروسات',
      'هربس',
      'انفلونزا',
      'جدري',
      'viral',
      'antiviral',
      'herpes',
      'influenza',
      'varicella',
      'zoster',
    ],
  },
  {
    id: 'parasites-worms',
    groupId: 'infections',
    labelAr: 'علاج الطفيليات والديدان',
    labelEn: 'Parasites & Worms',
    descriptionAr: 'مضادات الديدان والطفيليات المعوية والأميبا والجيارديا مع مراعاة العمر الأدنى.',
    iconKey: 'parasite',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'طفيليات',
      'الطفيليات',
      'ديدان',
      'الديدان',
      'دودة',
      'اميبا',
      'جيارديا',
      'مضاد ديدان',
      'مضاد طفيليات',
      'دبوسيه',
      'parasite',
      'parasitic',
      'worm',
      'helminth',
      'anthelmintic',
      'antiparasitic',
      'pinworm',
      'giardia',
      'amoeba',
      'amebiasis',
    ],
  },
  {
    id: 'uti',
    groupId: 'infections',
    labelAr: 'علاج التهابات المسالك البولية',
    labelEn: 'Urinary Tract Infections',
    descriptionAr: 'أدوية التهابات المثانة والمسالك البولية المناسبة أو المشروطة للحمل والأطفال.',
    iconKey: 'uti',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'مسالك بوليه',
      'المسالك البوليه',
      'التهاب بول',
      'التهاب البول',
      'مثانه',
      'حرقان بول',
      'مجرى البول',
      'uti',
      'urinary tract infection',
      'cystitis',
      'pyelonephritis',
      'bacteriuria',
    ],
  },

  // الدم والتغذية والفيتامينات
  {
    id: 'anemia',
    groupId: 'blood-nutrition',
    labelAr: 'علاج فقر الدم',
    labelEn: 'Anemia & Iron Deficiency',
    descriptionAr: 'الحديد وحمض الفوليك وعلاجات فقر الدم والأنيميا مع تنبيهات الجرعة والسمية للأطفال.',
    iconKey: 'anemia',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'فقر دم',
      'فقر الدم',
      'انيميا',
      'الانيميا',
      'نقص حديد',
      'نقص الحديد',
      'مكمل حديد',
      'حديد',
      'هيموجلوبين',
      'فوليك',
      'anemia',
      'anaemia',
      'iron deficiency',
      'iron supplement',
      'hemoglobin',
      'folate deficiency',
    ],
  },
  {
    id: 'vitamins',
    groupId: 'blood-nutrition',
    labelAr: 'علاج نقص الفيتامينات والمعادن',
    labelEn: 'Vitamins & Minerals',
    descriptionAr: 'الفيتامينات والمعادن ومكملات الحمل والنمو ونقص فيتامين د والكالسيوم والزنك.',
    iconKey: 'vitamin',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'فيتامين',
      'فيتامينات',
      'نقص فيتامين',
      'معادن',
      'مكمل غذائي',
      'مكملات غذائيه',
      'كالسيوم',
      'زنك',
      'مغنيسيوم',
      'فيتامين د',
      'فيتامين ب',
      'فيتامين سي',
      'فوليك اسيد',
      'حمض الفوليك',
      'vitamin',
      'vitamins',
      'deficiency',
      'supplement',
      'mineral',
      'calcium',
      'zinc',
      'magnesium',
      'prenatal',
      'folic acid',
      'cholecalciferol',
      'b12',
    ],
  },
  {
    id: 'hydration-electrolytes',
    groupId: 'blood-nutrition',
    labelAr: 'علاج الجفاف وتعويض السوائل',
    labelEn: 'Dehydration & Electrolytes',
    descriptionAr: 'محاليل معالجة الجفاف والأملاح والسوائل لتعويض الفاقد أثناء الإسهال أو القيء.',
    iconKey: 'hydration',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'جفاف',
      'الجفاف',
      'تعويض سوائل',
      'املاح',
      'محلول جفاف',
      'معالجه الجفاف',
      'شوارد',
      'كهارل',
      'dehydration',
      'rehydration',
      'oral rehydration',
      'ors',
      'electrolyte',
      'fluid replacement',
    ],
  },

  // الجلدية والعيون والأذن والفم
  {
    id: 'dermatology',
    groupId: 'derm-ent-eye',
    labelAr: 'علاج الأمراض الجلدية',
    labelEn: 'Dermatological Conditions',
    descriptionAr: 'علاجات الأكزيما، الطفح الجلدي، طفح الحفاض، الالتهابات الجلدية والحروق السطحية.',
    iconKey: 'skin',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'جلد',
      'الجلد',
      'جلديه',
      'طفح',
      'طفح جلدي',
      'طفح الحفاض',
      'تسلخات',
      'اكزيما',
      'حكه جلديه',
      'التهاب جلد',
      'جروح',
      'حروق',
      'قشره',
      'صدفيه',
      'حب شباب',
      'مرطب',
      'dermat',
      'skin',
      'rash',
      'diaper rash',
      'eczema',
      'atopic dermatitis',
      'wound',
      'burn',
      'emollient',
      'topical steroid',
      'psoriasis',
      'acne',
      'impetigo',
    ],
  },
  {
    id: 'eye-conditions',
    groupId: 'derm-ent-eye',
    labelAr: 'علاج التهابات وجفاف العين',
    labelEn: 'Eye Conditions',
    descriptionAr: 'قطرات ومراهم العين لالتهاب الملتحمة وجفاف وتحسس العين.',
    iconKey: 'eye',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'عين',
      'العين',
      'عيون',
      'ملتحمه',
      'رمد',
      'جفاف العين',
      'حساسيه العين',
      'قطره عين',
      'مرهم عين',
      'eye',
      'ocular',
      'ophthalmic',
      'conjunctivitis',
      'dry eye',
      'blepharitis',
      'artificial tears',
    ],
  },
  {
    id: 'ear-conditions',
    groupId: 'derm-ent-eye',
    labelAr: 'علاج التهابات الأذن',
    labelEn: 'Ear Conditions',
    descriptionAr: 'قطرات وعلاجات التهاب الأذن الوسطى والخارجية وألم الأذن وتراكم الشمع.',
    iconKey: 'ear',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'اذن',
      'الاذن',
      'التهاب اذن',
      'التهاب الاذن الوسطي',
      'التهاب الاذن الخارجيه',
      'الم اذن',
      'شمع الاذن',
      'قطره اذن',
      'ear',
      'otitis',
      'otitis media',
      'otitis externa',
      'earache',
      'earwax',
      'cerumen',
      'otic',
    ],
  },
  {
    id: 'oral-dental',
    groupId: 'derm-ent-eye',
    labelAr: 'صحة الفم والأسنان والتسنين',
    labelEn: 'Oral, Dental & Teething',
    descriptionAr: 'علاجات تقرحات الفم واللثة والتسنين ومطهرات الفم.',
    iconKey: 'oral',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'فم',
      'تقرحات الفم',
      'لثه',
      'اسنان',
      'تسنين',
      'التسنين',
      'مضمضه',
      'التهاب اللثه',
      'oral',
      'mouth ulcer',
      'gingivitis',
      'dental',
      'teething',
      'stomatitis',
      'canker sore',
    ],
  },

  // أقسام علاجية أخرى
  {
    id: 'thyroid',
    groupId: 'other',
    labelAr: 'أمراض الغدة الدرقية',
    labelEn: 'Thyroid Disorders',
    descriptionAr: 'علاجات قصور وفرط نشاط الغدة الدرقية مع أهمية المتابعة المخبرية.',
    iconKey: 'thyroid',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'غده درقيه',
      'الغده الدرقيه',
      'قصور الدرقيه',
      'فرط الدرقيه',
      'thyroid',
      'hypothyroid',
      'hyperthyroid',
    ],
  },
  {
    id: 'diabetes',
    groupId: 'other',
    labelAr: 'تنظيم السكر والسكري',
    labelEn: 'Diabetes & Blood Glucose',
    descriptionAr: 'أدوية تنظيم سكر الدم وسكري الحمل والسكري لدى الأطفال تحت إشراف طبي.',
    iconKey: 'diabetes',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'سكري',
      'السكري',
      'سكر الحمل',
      'سكر الدم',
      'انخفاض السكر',
      'diabetes',
      'gestational diabetes',
      'hyperglycemia',
      'hypoglycemia',
      'glycemic',
    ],
  },
  {
    id: 'hypertension',
    groupId: 'other',
    labelAr: 'علاج ارتفاع ضغط الدم',
    labelEn: 'Hypertension',
    descriptionAr: 'أدوية ضغط الدم وارتفاع الضغط المرتبط بالحمل مع عزل الأدوية المشوهة للأجنة.',
    iconKey: 'hypertension',
    populations: ['pregnancy'],
    keywords: [
      'ضغط',
      'ضغط الدم',
      'ارتفاع الضغط',
      'ارتفاع ضغط الدم',
      'تسمم الحمل',
      'hypertension',
      'blood pressure',
      'antihypertensive',
      'preeclampsia',
    ],
  },
  {
    id: 'seizures',
    groupId: 'other',
    labelAr: 'علاج الصرع والتشنجات',
    labelEn: 'Epilepsy & Seizures',
    descriptionAr: 'مضادات الصرع والاختلاج مع تنبيهات المراجعة الدقيقة في الحمل والأطفال.',
    iconKey: 'seizure',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'صرع',
      'الصرع',
      'تشنج',
      'تشنجات',
      'اختلاج',
      'نوبات',
      'epilepsy',
      'seizure',
      'anticonvulsant',
      'convulsion',
    ],
  },
  {
    id: 'cardiac-vascular',
    groupId: 'other',
    labelAr: 'أمراض القلب والأوعية والتخثر',
    labelEn: 'Cardiovascular & Anticoagulation',
    descriptionAr: 'أدوية القلب والجلطات والأوعية الدموية مع إبراز الموانع الصارمة في الحمل.',
    iconKey: 'cardiac',
    populations: ['pregnancy', 'pediatric'],
    keywords: [
      'قلب',
      'القلب',
      'تخثر',
      'تجلط',
      'جلطه',
      'مميع',
      'سيوله',
      'فشل قلب',
      'ضربات القلب',
      'cardiac',
      'heart failure',
      'arrhythmia',
      'thrombosis',
      'anticoagulant',
      'embolism',
      'dvt',
    ],
  },
  {
    id: 'other-documented',
    groupId: 'other',
    labelAr: 'حالات علاجية أخرى موثقة',
    labelEn: 'Other Documented Conditions',
    descriptionAr: 'أدوية تحتوي على معلومات استطباب وملاءمة مسجلة لكنها لا تتبع لأي من الأيقونات أعلاه.',
    iconKey: 'other',
    populations: ['pregnancy', 'pediatric'],
    keywords: [],
  },
];

const ARABIC_DIACRITIC_RE = /[\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const HTML_TAG_RE = /<[^>]+>/g;

export function normalizeMedicalText(input: string | undefined | null): string {
  if (!input) return '';
  return String(input)
    .replace(HTML_TAG_RE, ' ')
    .replace(/\u0640/g, '')
    .replace(ARABIC_DIACRITIC_RE, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF+/\-\s.,()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const COMPILED_KEYWORD_CACHE = new Map<string, { norm: string; re: RegExp | null }>();

function getCompiledKeyword(keyword: string): { norm: string; re: RegExp | null } {
  const cached = COMPILED_KEYWORD_CACHE.get(keyword);
  if (cached) return cached;
  const norm = normalizeMedicalText(keyword);
  const entry = {
    norm,
    re:
      norm && norm.length <= 3
        ? new RegExp(`(^|[\\s.,;:()\\-–—/])${escapeRegExp(norm)}($|[\\s.,;:()\\-–—/])`)
        : null,
  };
  COMPILED_KEYWORD_CACHE.set(keyword, entry);
  return entry;
}

function matchesKeyword(normText: string, keyword: string): boolean {
  if (!normText) return false;
  const { norm, re } = getCompiledKeyword(keyword);
  if (!norm) return false;
  return re ? re.test(normText) : normText.includes(norm);
}

/**
 * Checks whether an active-ingredient token appears in the drug's normalized
 * ingredient list / generic name / full composition.
 * Used strictly for Phase 7 SAFETY & FORMULATION verification (NOT disease guessing).
 */
function extractIngredientNamesNorm(drug: DrugFull): string[] {
  const parts: string[] = [];
  if (Array.isArray(drug.ingredients)) {
    for (const ing of drug.ingredients) {
      if (ing.name) parts.push(ing.name);
      if (ing.normalizedName) parts.push(ing.normalizedName);
    }
  }
  if (drug.genericName) parts.push(drug.genericName);
  if (drug.fullComposition) parts.push(drug.fullComposition);
  return parts.map((p) => normalizeMedicalText(p)).filter(Boolean);
}

function hasActive(ingredientBlob: string, terms: string[]): boolean {
  return terms.some((t) => matchesKeyword(ingredientBlob, t));
}

function getAllActiveText(drug: DrugFull): string {
  return extractIngredientNamesNorm(drug).join(' | ');
}

function isRectalOrTopicalForm(normFormAndRoute: string): boolean {
  return /(تحاميل|تحميله|شرجي|شرجيه|حقنه شرجيه|موضعي|موضعيه|كريم|مرهم|جل|لوشن|بخاخ|قطره|قطرات|suppositor|rectal|enema|topical|cream|ointment|lotion|gel|spray|drops|nasal|ophthalmic|otic)/.test(
    normFormAndRoute
  );
}

function isOralForm(normFormAndRoute: string): boolean {
  return /(اقراص|قرص|كبسول|كبسولات|شراب|معلق|فموي|فمويه|نقط فمويه|tablet|capsule|syrup|suspension|oral|solution|sachet|chewable|liquid)/.test(
    normFormAndRoute
  );
}

function extractFirstSentence(raw: string | undefined, maxLen = 190): string {
  if (!raw) return '';
  const cleaned = raw.replace(HTML_TAG_RE, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen).trim()}…` : cleaned;
}

function collectWarnings(drug: DrugFull, extra: string[]): string[] {
  const out: string[] = [];
  const pushUnique = (msg: string) => {
    const clean = msg.trim();
    if (!clean) return;
    if (!out.some((existing) => existing === clean)) {
      out.push(clean);
    }
  };
  for (const e of extra) pushUnique(e);
  if (drug.contraindications?.trim()) {
    pushUnique(`موانع الاستعمال: ${extractFirstSentence(drug.contraindications, 170)}`);
  }
  if (drug.warningsAndPrecautions?.trim()) {
    pushUnique(`تحذيرات: ${extractFirstSentence(drug.warningsAndPrecautions, 170)}`);
  }
  return out.slice(0, 5);
}

const SAFETY_STATUS_LABELS: Record<TherapeuticSafetyStatus, string> = {
  suitable: 'مناسب وموثق',
  caution: 'يُستخدم بحذر / بشروط',
  pending_review: 'بانتظار المراجعة العلمية',
  contraindicated: 'ممنوع / غير مناسب',
};

const STRICT_CONTRA_PREGNANCY_RE =
  /(ممنوع في الحمل|يمنع في الحمل|لا يستخدم للحامل|لا يعطي للحامل|غير امن للحامل|غير مناسب للحامل|يمنع استخدامه اثناء الحمل|مشوه للاجنه|مسخ|تجنب تماما في الحمل|خطير علي الجنين|contraindicated in pregnancy|avoid in pregnancy|not recommended in pregnancy|teratogen|category x|pregnancy x|do not use during pregnancy|unsafe in pregnancy)/;

const CAUTION_PREGNANCY_RE =
  /(بحذر في الحمل|تحت اشراف|استشاره الطبيب|الثلث الثالث|الثلث الاول|الثلث الثاني|اذا فاقت الفائده|فقط عند الضروره|تجنب في الثلث|عبر المشيمه|use with caution in pregnancy|weigh benefit|risk.{0,12}benefit|category c|category d|only if clearly needed|avoid in third trimester|avoid in first trimester|consult.*doctor|physician)/;

const SAFE_PREGNANCY_RE =
  /(امن للحامل|امن في الحمل|امن اثناء الحمل|مناسب للحامل|مناسب اثناء الحمل|يمكن استخدامه في الحمل|يسمح للحامل|غير ضار بالجنين|safe in pregnancy|safe during pregnancy|compatible with pregnancy|considered safe|may be used in pregnancy|low risk in pregnancy|category a|category b|preferred in pregnancy|first.?line in pregnancy)/;

const STRICT_CONTRA_PEDIATRIC_RE =
  /(ممنوع للاطفال|يمنع للاطفال|غير مناسب للاطفال|لا يستخدم للاطفال|لا يعطي للاطفال|للبالغين فقط|لا يوصي به للاطفال|تجنب تحت عمر|اقل من 12|فوق 12 سنه|من عمر 12|من 12 سنه|فوق 6 سنوات|اكبر من 6 سنوات|اكثر من 6 سنوات|من 6 سنوات فاكثر|اقل من 6 سنوات.{0,12}(ممنوع|لا يستخدم|غير مناسب)|تحت 6 سنوات.{0,12}(ممنوع|لا يستخدم|غير مناسب)|متلازمه راي|contraindicated in children|not recommended (in|for) children|adults only|not for children under|under 12 years|over 12 years|>=?\s*12\s*y|above 6 years|over 6 years|not suitable for children|avoid in children|reye)/;

const CAUTION_PEDIATRIC_RE =
  /(بحذر|تحت اشراف|استشاره الطبيب|حسب الوزن|ضبط الجرعه|من عمر سنتين|من عمر عامين|من سنتين|اكبر من سنتين|من عمر 6 اشهر|من 6 شهور|من عمر سنه|اقل من سنتين|تحت سنتين|under 2 years|over 2 years|from 2 years|>=?\s*2\s*y|from 6 months|6 months|infant|weight.?based|adjust dose|pediatric caution|with caution)/;

const SAFE_PEDIATRIC_RE =
  /(امن للاطفال|مناسب للاطفال|امن للرضع|مناسب للرضع|يمكن استخدامه للاطفال|يستخدم للاطفال|يسمح للاطفال|مخصص للاطفال|خافض حراره للاطفال|safe (in|for) children|safe for infants|suitable for children|pediatric formulation|may be used in children|approved for children)/;

interface ClinicalSafetyRule {
  id: string;
  labelAr: string;
  matches: (drug: DrugFull, activeText: string, formText: string) => boolean;
  /** If another co-ingredient is present in this pattern, bail out so combos aren't misclassified! */
  rejectCombo?: (activeText: string) => boolean;
  pregnancy?: {
    status: TherapeuticSafetyStatus;
    summaryAr: string;
    trimesterNote: string;
    formulationNote?: string;
    warnings?: string[];
  };
  pediatric?: {
    status: TherapeuticSafetyStatus;
    summaryAr: string;
    ageNote: string;
    formulationNote?: string;
    warnings?: string[];
  };
}

const UNSAFE_PREG_CO_INGREDIENTS =
  /(aspirin|acetylsalicylic|اسبرين|اسيتيل ساليسيليك|codeine|كودايين|tramadol|ترامادول|pseudoephedrine|سودوافيدرين|phenylephrine|فينيليفرين|ibuprofen|ايبوبروفين|naproxen|نابروكسين|diclofenac|ديكلوفيناك|ketoprofen|كيتوبروفين|isotretinoin|ايزوتريتينوين|warfarin|وارفارين|misoprostol|ميزوبروستول|methotrexate|ميثوتريكسات|tetracycline|تتراسيكلين|doxycycline|دوكسيسيكلين)/;

const UNSAFE_PED_CO_INGREDIENTS =
  /(aspirin|acetylsalicylic|اسبرين|codeine|كودايين|tramadol|ترامادول|pseudoephedrine|سودوافيدرين|phenylephrine|فينيليفرين|loperamide|لوبيراميد|tetracycline|تتراسيكلين|doxycycline|دوكسيسيكلين|ciprofloxacin|سيبروفلوكساسين|levofloxacin|ليفوفلوكساسين)/;

const CLINICAL_SAFETY_RULES: ClinicalSafetyRule[] = [
  // Strict High-Risk Contraindications first
  {
    id: 'contra-retinoids-warfarin-mtx',
    labelAr: 'أدوية عالية الخطورة في الحمل',
    matches: (_d, act) =>
      hasActive(act, [
        'isotretinoin',
        'ايزوتريتينوين',
        'acitretin',
        'warfarin',
        'وارفارين',
        'methotrexate',
        'ميثوتريكسات',
        'misoprostol',
        'ميزوبروستول',
        'thalidomide',
        'ثاليدوميد',
        'mycophenolate',
      ]),
    pregnancy: {
      status: 'contraindicated',
      summaryAr: 'ممنوع تماماً أثناء الحمل بسبب خطر التشوهات الخلقية أو الإجهاض.',
      trimesterNote: 'ممنوع في جميع أثلاث الحمل.',
      warnings: ['خطر شديد على الجنين — لا يُصرف للحامل مطلقاً.'],
    },
  },
  {
    id: 'contra-tetracyclines',
    labelAr: 'التتراسيكلينات',
    matches: (_d, act) =>
      hasActive(act, [
        'doxycycline',
        'دوكسيسيكلين',
        'tetracycline',
        'تتراسيكلين',
        'minocycline',
        'مينوسيكلين',
      ]),
    pregnancy: {
      status: 'contraindicated',
      summaryAr: 'ممنوع أثناء الحمل (يؤثر على نمو العظام والأسنان لدى الجنين).',
      trimesterNote: 'يُمنع خصوصاً في الثلث الثاني والثالث وبوجه عام طوال الحمل.',
      warnings: ['تثبيط نمو العظام وتصبغ الأسنان الجنينية.'],
    },
    pediatric: {
      status: 'contraindicated',
      summaryAr: 'ممنوع للأطفال دون عمر 8 سنوات (بما في ذلك الأطفال حتى 6 سنوات).',
      ageNote: 'غير مناسب حتى عمر 6 سنوات.',
      warnings: ['يسبب تصبغاً دائماً للأسنان وضعفاً في مينا الأسنان.'],
    },
  },
  {
    id: 'contra-aspirin',
    labelAr: 'الأسبرين (حماية الأطفال والحمل)',
    matches: (_d, act) =>
      hasActive(act, ['aspirin', 'acetylsalicylic', 'اسبرين', 'اسيتيل ساليسيليك']),
    pregnancy: {
      status: 'caution',
      summaryAr: 'يُستخدم بحذر وتحت إشراف طبيب النساء فقط (الجرعة المنخفضة قد تُوصف لدواعٍ محددة؛ الجرعات العالية ممنوعة).',
      trimesterNote: 'تجنب الجرعات المسكنة العالية خاصة بعد الأسبوع 20 وفي الثلث الثالث.',
      warnings: ['خطر النزيف والإغلاق المبكر للقناة الشريانية في الجرعات العالية.'],
    },
    pediatric: {
      status: 'contraindicated',
      summaryAr: 'ممنوع للأطفال والمراهقين دون إشراف طبي متخصص بسبب خطر متلازمة راي (Reye syndrome).',
      ageNote: 'ممنوع كمسكن أو خافض حرارة للأطفال حتى 6 سنوات.',
      warnings: ['قد يسبب متلازمة راي الخطيرة أثناء العدوى الفيروسية (الإنفلونزا أو الجدري).'],
    },
  },
  {
    id: 'contra-codeine-tramadol',
    labelAr: 'الكودايين والترامادول',
    matches: (_d, act) =>
      hasActive(act, ['codeine', 'كودايين', 'tramadol', 'ترامادول']),
    pregnancy: {
      status: 'caution',
      summaryAr: 'يُستخدم فقط للضرورة القصوى تحت إشراف طبيب مختص.',
      trimesterNote: 'الاستخدام المتكرر قرب الولادة يسبب تثبيطاً تنفسياً وأعراض انسحاب لحديث الولادة.',
    },
    pediatric: {
      status: 'contraindicated',
      summaryAr: 'ممنوع للأطفال دون عمر 12 سنة بسبب خطر التثبيط التنفسي القاتل.',
      ageNote: 'ممنوع تماماً حتى عمر 6 سنوات.',
      warnings: ['تحذير FDA/WHO: يمنع صرف الكودايين والترامادول للأطفال.'],
    },
  },
  {
    id: 'contra-loperamide',
    labelAr: 'لوبيراميد',
    matches: (_d, act) => hasActive(act, ['loperamide', 'لوبيراميد']),
    pediatric: {
      status: 'contraindicated',
      summaryAr: 'ممنوع للرضع دون سنتين، ولا يُوصى به في الإسهال الحاد للأطفال دون 6 سنوات.',
      ageNote: 'غير مناسب للرضع والأطفال الصغار؛ البديل الأساسي محلول الجفاف (ORS).',
      warnings: ['قد يسبب شللاً معوياً ومضاعفات خطيرة عند الصغار.'],
    },
    pregnancy: {
      status: 'caution',
      summaryAr: 'يُفضل تجنبه في الثلث الأول؛ يُستخدم فقط إذا لم تنجح السوائل والتدابير الداعمة وبإشراف الطبيب.',
      trimesterNote: 'تقييم الطبيب في الثلث الأول ضروري.',
    },
  },
  {
    id: 'contra-oral-decongestants',
    labelAr: 'مزيلات الاحتقان الفموية (Pseudoephedrine / Phenylephrine)',
    matches: (_d, act, form) =>
      hasActive(act, ['pseudoephedrine', 'سودوافيدرين', 'phenylephrine', 'فينيليفرين']) &&
      (isOralForm(form) || !isRectalOrTopicalForm(form)),
    pregnancy: {
      status: 'caution',
      summaryAr: 'يُفضل تجنبه خاصة في الثلث الأول ومع ارتفاع ضغط الدم؛ البخاخ الملحي خيار أكثر أماناً.',
      trimesterNote: 'حذر شديد في الثلث الأول وفي حالات تسمم أو ارتفاع ضغط الحمل.',
    },
    pediatric: {
      status: 'contraindicated',
      summaryAr: 'غير مناسب للأطفال دون عمر 6 سنوات حسب توصيات الجهات الدوائية.',
      ageNote: 'يُمنع استخدام مزيلات الاحتقان الفموية دون 6 سنوات.',
      warnings: ['خطر تسارع القلب والأرق والآثار العصبية لدى الصغار.'],
    },
  },
  // Positive / Conditional Evidence-Backed Formulation Rules
  {
    id: 'glycerin-laxative',
    labelAr: 'الجلسرين الملين (تحاميل / شرجي)',
    matches: (_d, act, form) =>
      hasActive(act, ['glycerin', 'glycerol', 'جلسرين', 'غليسرين']) &&
      (isRectalOrTopicalForm(form) || /(تحاميل|شرجي|ملين|اسموزي|suppositor|rectal|laxative)/.test(form)),
    rejectCombo: (act) => UNSAFE_PREG_CO_INGREDIENTS.test(act),
    pregnancy: {
      status: 'suitable',
      summaryAr: 'خيار موثق ومناسب لعلاج الإمساك العرضي أثناء الحمل نظراً لمحدودية امتصاصه الجهازي.',
      trimesterNote: 'مناسب في جميع أثلاث الحمل عند الاستخدام الصحيح قصير الأمد.',
      formulationNote: 'ينطبق على التحاميل/المستحضرات الشرجية الموضعية بتركيز مخصص.',
      warnings: ['تجنب الاستخدام المزمن المتكرر أو عند وجود نزيف شرجي دون تقييم طبي.'],
    },
    pediatric: {
      status: 'suitable',
      summaryAr: 'مناسب لعلاج الإمساك العرضي لدى الأطفال عند استخدام تركيز التحاميل المخصص للأطفال.',
      ageNote: 'استخدم تحاميل الجلسرين بتركيز الأطفال/الرضع حسب العمر وتوجيه الصيدلي أو الطبيب.',
      formulationNote: 'يتحقق من اختيار حجم وتركيز تحميلة الأطفال وعدم استخدام تركيز البالغين.',
      warnings: ['لا يُستخدم يومياً لفترات طويلة دون تقييم سبب الإمساك.'],
    },
  },
  {
    id: 'alginate-antacid-gaviscon',
    labelAr: 'ألجينات الصوديوم ومضادات الحموضة الموضعية (نمط Gaviscon)',
    matches: (_d, act) =>
      hasActive(act, ['sodium alginate', 'alginate', 'الجينات', 'ألجينات']) ||
      (hasActive(act, ['calcium carbonate', 'كربونات الكالسيوم']) &&
        hasActive(act, ['sodium bicarbonate', 'بيكربونات الصوديوم'])),
    rejectCombo: (act) => UNSAFE_PREG_CO_INGREDIENTS.test(act),
    pregnancy: {
      status: 'suitable',
      summaryAr: 'مناسب لحرقة المعدة والارتجاع المريئي في الحمل لكونه يعمل حاجزاً موضعياً بامتصاص محدود.',
      trimesterNote: 'مناسب في جميع أثلاث الحمل خاصة الثلثين الثاني والثالث.',
      formulationNote: 'تحقق من محتوى الصوديوم في التركيبة المحددة (خاصة عند ارتفاع ضغط الحمل) وخلوها من مواد غير مناسبة.',
      warnings: ['افصل ساعتين بينه وبين أدوية الحديد أو الثيروكسين لتفادي ضعف الامتصاص.'],
    },
    pediatric: {
      status: 'caution',
      summaryAr: 'يُستخدم بحذر للأطفال: يتطلب التأكد من كون التركيبة مخصصة للرضع والأطفال (Infant formula).',
      ageNote: 'المستحضرات المخصصة للبالغين لا تُستخدم للأطفال دون 6 سنوات إلا بتوجيه طبي.',
      formulationNote: 'تأكد من تركيبة الأكياس/الجرعة الخاصة بالرضع وتجنب الإكثار من الصوديوم.',
    },
  },
  {
    id: 'lactulose',
    labelAr: 'لاكتولوز (ملين أسموزي)',
    matches: (_d, act) => hasActive(act, ['lactulose', 'لاكتولوز']),
    rejectCombo: (act) => UNSAFE_PREG_CO_INGREDIENTS.test(act),
    pregnancy: {
      status: 'suitable',
      summaryAr: 'ملين أسموزي آمن وشائع الاستخدام في الحمل لضعف امتصاصه الجهازي.',
      trimesterNote: 'مناسب في جميع أثلاث الحمل.',
      warnings: ['قد يسبب انتفاخاً أو غازات خفيفة عند بداية الاستخدام.'],
    },
    pediatric: {
      status: 'suitable',
      summaryAr: 'مناسب للأطفال والرضع بجرعة مضبوطة حسب العمر والوزن.',
      ageNote: 'تُضبط الجرعة تدريجياً حسب عمر الطفل وعدد مرات التبرز.',
    },
  },
  {
    id: 'peg-macrogol',
    labelAr: 'ماكروغول / بولي إيثيلين غليكول',
    matches: (_d, act) =>
      hasActive(act, ['macrogol', 'polyethylene glycol', 'peg 3350', 'peg 4000', 'ماكروغول']),
    rejectCombo: (act) => UNSAFE_PREG_CO_INGREDIENTS.test(act),
    pregnancy: {
      status: 'suitable',
      summaryAr: 'خيار موثق لعلاج الإمساك أثناء الحمل بفضل امتصاصه الضئيل جداً.',
      trimesterNote: 'مناسب في جميع أثلاث الحمل مع تناول كمية كافية من الماء.',
    },
    pediatric: {
      status: 'caution',
      summaryAr: 'مناسب للأطفال بتركيبات مخصصة للأطفال وحسب الوزن والعمر (غالباً من 6 أشهر أو سنتين حسب المنتج).',
      ageNote: 'تحقق من عمر البداية المدون على عبوة التركيبة المحددة.',
    },
  },
  {
    id: 'paracetamol',
    labelAr: 'باراسيتامول (أسيتامينوفين) مفرد',
    matches: (_d, act) =>
      hasActive(act, ['paracetamol', 'acetaminophen', 'باراسيتامول', 'اسيتامينوفين']),
    rejectCombo: (act) =>
      /(codeine|tramadol|pseudoephedrine|phenylephrine|ibuprofen|aspirin|caffeine|chlorpheniramine|كودايين|ترامادول|سودوافيدرين|فينيليفرين|ايبوبروفين|اسبرين|كافيين)/.test(
        act
      ),
    pregnancy: {
      status: 'suitable',
      summaryAr: 'المسكن وخافض الحرارة المفضل أثناء الحمل بأقل جرعة فعّالة ولأقصر مدة ممكنة.',
      trimesterNote: 'مناسب في جميع أثلاث الحمل عند الحاجة السريرية.',
      warnings: ['لا تتجاوز الجرعة اليومية القصوى لحماية الكبد.'],
    },
    pediatric: {
      status: 'suitable',
      summaryAr: 'خافض الحرارة والمسكن الأول للأطفال عند ضبط الجرعة بدقة حسب الوزن.',
      ageNote: 'الجرعة تعتمد على وزن الطفل (عادة 10–15 ملغ/كغ للجرعة الواحدة) باستخدام شكل صيدلاني للأطفال.',
      formulationNote: 'اختر الشراب/النقط/التحاميل المناسبة لعمر ووزن الطفل وتجنب أقراص البالغين.',
    },
  },
  {
    id: 'ibuprofen',
    labelAr: 'إيبوبروفين مفرد',
    matches: (_d, act) => hasActive(act, ['ibuprofen', 'ايبوبروفين']),
    rejectCombo: (act) => UNSAFE_PED_CO_INGREDIENTS.test(act),
    pregnancy: {
      status: 'caution',
      summaryAr: 'يُتجنب بعد الأسبوع 20 من الحمل وممنوع تماماً في الثلث الثالث.',
      trimesterNote: 'ممنوع في الثلث الثالث؛ تجنبه قدر الإمكان في الثلثين الأول والثاني وفضّل الباراسيتامول.',
      warnings: ['خطر قلة السائل الأمنيوسي والإغلاق المبكر للقناة الشريانية في الجنين.'],
    },
    pediatric: {
      status: 'caution',
      summaryAr: 'مناسب للأطفال من عمر 6 أشهر فأكثر بالوزن الصحيح؛ يُتجنب في حالات الجفاف الشديد.',
      ageNote: 'لا يُستخدم دون عمر 6 أشهر إلا بتوجيه طبيب متخصص.',
      warnings: ['تجنب إعطاءه مع الجفاف أو القيء المستمر أو جدري الماء؛ يُعطى بعد الأكل.'],
    },
  },
  {
    id: 'simethicone',
    labelAr: 'سيميثيكون مفرد',
    matches: (_d, act) => hasActive(act, ['simethicone', 'simeticone', 'سيميثيكون']),
    rejectCombo: (act) => UNSAFE_PREG_CO_INGREDIENTS.test(act),
    pregnancy: {
      status: 'suitable',
      summaryAr: 'لا يُمتص من الجهاز الهضمي ويُعد مناسباً للغازات والانتفاخ أثناء الحمل.',
      trimesterNote: 'مناسب في جميع أثلاث الحمل.',
    },
    pediatric: {
      status: 'suitable',
      summaryAr: 'آمن ومناسب لعلاج الغازات والمغص لدى الرضع والأطفال بجرعة القطرات المخصصة.',
      ageNote: 'يُستخدم بالشكل السائل/النقط المخصص للرضع والأطفال حسب العمر والجرعة المدونة.',
    },
  },
  {
    id: 'ors',
    labelAr: 'محلول معالجة الجفاف الفموي (ORS)',
    matches: (_d, act, form) =>
      /(oral rehydration|محلول.*جفاف|ors|معالجه الجفاف)/.test(`${act} ${form}`),
    pregnancy: {
      status: 'suitable',
      summaryAr: 'مناسب وآمن لتعويض السوائل والأملاح أثناء الإسهال أو القيء في الحمل.',
      trimesterNote: 'مناسب في جميع أثلاث الحمل.',
    },
    pediatric: {
      status: 'suitable',
      summaryAr: 'الخط الأول لعلاج والوقاية من الجفاف لدى الرضع والأطفال حتى 6 سنوات.',
      ageNote: 'تُحسب الكمية حسب وزن الطفل وشدة الجفاف مع الالتزام بطريقة التحضير.',
    },
  },
  {
    id: 'saline-nasal',
    labelAr: 'محلول ملحي للأنف (Sodium Chloride)',
    matches: (_d, act, form) =>
      hasActive(act, ['sodium chloride', 'sea water', 'saline', 'كلوريد الصوديوم', 'ماء بحر', 'محلول ملحي']) &&
      /(انف|انفي|للانف|nasal|spray|drops|قطره|بخاخ)/.test(`${act} ${form}`),
    pregnancy: {
      status: 'suitable',
      summaryAr: 'الخيار الأكثر أماناً لتنظيف وترطيب الأنف وتخفيف الاحتقان في الحمل.',
      trimesterNote: 'مناسب في جميع أثلاث الحمل.',
    },
    pediatric: {
      status: 'suitable',
      summaryAr: 'آمن تماماً للرضع والأطفال لتخفيف احتقان الأنف وتسهيل التنفس.',
      ageNote: 'يُفضّل المحلول المتساوي التوتر (Isotonic) للرضع والأطفال.',
    },
  },
  {
    id: 'cetirizine-loratadine',
    labelAr: 'سيتيريزين / لوراتادين مفرد',
    matches: (_d, act) =>
      hasActive(act, ['cetirizine', 'سيتيريزين', 'loratadine', 'لوراتادين']),
    rejectCombo: (act) => UNSAFE_PREG_CO_INGREDIENTS.test(act),
    pregnancy: {
      status: 'suitable',
      summaryAr: 'من مضادات الهيستامين الجيل الثاني المفضلة والموثقة للحساسية أثناء الحمل.',
      trimesterNote: 'مناسب عند الحاجة في جميع الأثلاث مع تفضيل أقل جرعة فعالة.',
    },
    pediatric: {
      status: 'caution',
      summaryAr: 'مناسب للأطفال بتركيبات الشراب/النقط مع التحقق من العمر الأدنى للمنتج المحدد.',
      ageNote: 'سيتيريزين غالباً من 6 أشهر/سنتين ولوراتادين من سنتين حسب النشرة المعتمدة.',
    },
  },
  {
    id: 'doxylamine-pyridoxine',
    labelAr: 'دوكسيلامين / فيتامين B6 (بيريدوكسين)',
    matches: (_d, act) =>
      hasActive(act, ['doxylamine', 'دوكسيلامين', 'pyridoxine', 'بيريدوكسين', 'vitamin b6', 'فيتامين ب6']),
    rejectCombo: (act) => UNSAFE_PREG_CO_INGREDIENTS.test(act),
    pregnancy: {
      status: 'suitable',
      summaryAr: 'من الخيارات الأولى الموثقة لعلاج غثيان وقيء الحمل.',
      trimesterNote: 'مناسب خصوصاً في الثلث الأول وعند استمرار غثيان الحمل.',
    },
  },
  {
    id: 'amoxicillin-single',
    labelAr: 'أموكسيسيلين مفرد',
    matches: (_d, act) => hasActive(act, ['amoxicillin', 'amoxycillin', 'اموكسيسيلين']),
    rejectCombo: (act) => UNSAFE_PREG_CO_INGREDIENTS.test(act),
    pregnancy: {
      status: 'suitable',
      summaryAr: 'مضاد حيوي شائع ومناسب للحمل عند وجود استطباب بكتيري مؤكد ولا توجد حساسية للبنسلين.',
      trimesterNote: 'مناسب في جميع أثلاث الحمل.',
      warnings: ['تحقق من عدم وجود حساسية تجاه البنسلينات قبل الصرف.'],
    },
    pediatric: {
      status: 'suitable',
      summaryAr: 'مناسب للأطفال بالمعلق الفموي بجرعة محسوبة حسب وزن الطفل وشدة العدوى.',
      ageNote: 'يتطلب التحقق من الحساسية للبنسلين وضبط الجرعة بالملغ/كغ.',
    },
  },
  {
    id: 'topical-azoles',
    labelAr: 'كلوتريمازول / ميكونازول موضعي',
    matches: (_d, act, form) =>
      hasActive(act, ['clotrimazole', 'كلوتريمازول', 'miconazole', 'ميكونازول']) &&
      isRectalOrTopicalForm(form),
    rejectCombo: (act) => UNSAFE_PREG_CO_INGREDIENTS.test(act),
    pregnancy: {
      status: 'suitable',
      summaryAr: 'مناسب عند الاستخدام الموضعي أو المهبلي الموضعي بامتصاص جهازي ضئيل.',
      trimesterNote: 'مناسب عند الحاجة في جميع الأثلاث مع تجنب الأدوات الصلبة في الحمل عند التطبيق المهبلي.',
    },
    pediatric: {
      status: 'caution',
      summaryAr: 'الجلد الموضعي متاح حسب التوجيه الطبي؛ تأكد من ملاءمة التركيبة لعمر الطفل.',
      ageNote: 'تحقق من عمر الطفل ومنطقة الاستخدام (مثل طفح الحفاض الفطري).',
    },
  },
  {
    id: 'iron-folic',
    labelAr: 'مكملات الحديد وحمض الفوليك',
    matches: (_d, act) =>
      hasActive(act, [
        'ferrous',
        'ferric',
        'iron',
        'حديد',
        'كبريتات الحديد',
        'folic acid',
        'حمض الفوليك',
        'فوليك اسيد',
      ]),
    rejectCombo: (act) => UNSAFE_PREG_CO_INGREDIENTS.test(act),
    pregnancy: {
      status: 'suitable',
      summaryAr: 'موصى به ومناسب للوقاية وعلاج فقر الدم ونقص الفولات أثناء الحمل.',
      trimesterNote: 'حمض الفوليك ضروري قبل الحمل وفي الثلث الأول؛ الحديد يُضبط حسب تحليل الهيموجلوبين.',
      warnings: ['افصل عن مضادات الحموضة والكالسيوم ساعتين على الأقل لتحسين الامتصاص.'],
    },
    pediatric: {
      status: 'caution',
      summaryAr: 'يُستخدم بجرعة دقيقة جداً حسب الوزن وتقييم الطبيب لمنع خطر التسمم بالحديد.',
      ageNote: 'يحفظ بعيداً عن متناول الأطفال؛ الجرعة الزائدة من الحديد خطيرة جداً.',
    },
  },
];

/**
 * Performs independent safety & formulation verification for pregnancy or pediatric (≤6 yrs).
 * Insufficient information ALWAYS resolves to `pending_review`, never `suitable`.
 */
export function evaluateDrugSafetyForPopulation(
  drug: DrugFull,
  population: TherapeuticPopulation
): DrugSafetyEvaluation {
  const activeText = getAllActiveText(drug);
  const formText = normalizeMedicalText(
    [drug.dosageForm, drug.administration, drug.strength].filter(Boolean).join(' ')
  );
  const ownFieldRaw = population === 'pregnancy' ? drug.pregnancy || '' : drug.pediatricUse || '';
  const ownFieldNorm = normalizeMedicalText(ownFieldRaw);
  const contraNorm = normalizeMedicalText(drug.contraindications || '');
  const warnNorm = normalizeMedicalText(drug.warningsAndPrecautions || '');
  const combinedFileSafetyNorm = [ownFieldNorm, contraNorm, warnNorm].filter(Boolean).join(' ');

  const dosageNote =
    population === 'pediatric'
      ? extractFirstSentence(
          [drug.pediatricDose, drug.weightBasedDose].filter(Boolean).join(' — '),
          180
        ) || undefined
      : undefined;

  // Step 1: Match clinical active-ingredient/formulation rule if any (respecting combo guard)
  let matchedRule: ClinicalSafetyRule | null = null;
  for (const rule of CLINICAL_SAFETY_RULES) {
    if (rule.matches(drug, activeText, formText)) {
      if (rule.rejectCombo && rule.rejectCombo(activeText)) {
        continue;
      }
      matchedRule = rule;
      break;
    }
  }
  const pregRule = population === 'pregnancy' ? matchedRule?.pregnancy : undefined;
  const pedRule = population === 'pediatric' ? matchedRule?.pediatric : undefined;
  const ruleInfo = pregRule || pedRule;
  const ruleTrimesterNote = pregRule?.trimesterNote;
  const ruleAgeNote = pedRule?.ageNote;

  // Step 2: Explicit contraindication in the drug's own file ALWAYS wins (Safety First!)
  const contraRe =
    population === 'pregnancy' ? STRICT_CONTRA_PREGNANCY_RE : STRICT_CONTRA_PEDIATRIC_RE;
  const cautionRe = population === 'pregnancy' ? CAUTION_PREGNANCY_RE : CAUTION_PEDIATRIC_RE;
  const safeRe = population === 'pregnancy' ? SAFE_PREGNANCY_RE : SAFE_PEDIATRIC_RE;

  const fileSaysContra =
    Boolean(ownFieldNorm && contraRe.test(ownFieldNorm)) ||
    Boolean(contraNorm && contraRe.test(contraNorm));
  const fileSaysCaution = Boolean(combinedFileSafetyNorm && cautionRe.test(combinedFileSafetyNorm));
  const fileSaysSafe = Boolean(ownFieldNorm && safeRe.test(ownFieldNorm));

  if (fileSaysContra) {
    return {
      status: 'contraindicated',
      statusLabelAr: SAFETY_STATUS_LABELS.contraindicated,
      summaryAr:
        extractFirstSentence(ownFieldRaw, 200) ||
        ruleInfo?.summaryAr ||
        (population === 'pregnancy'
          ? 'ورد في ملف الدواء ما يفيد بمنعه أو عدم ملاءمته للحامل.'
          : 'ورد في ملف الدواء ما يفيد بمنعه أو عدم ملاءمته للأطفال حتى عمر 6 سنوات.'),
      trimesterNote:
        population === 'pregnancy'
          ? ruleTrimesterNote || 'راجع موانع الاستعمال في ملف الدواء.'
          : undefined,
      ageNote:
        population === 'pediatric' ? ruleAgeNote || 'راجع العمر الأدنى في ملف الدواء.' : undefined,
      dosageNote,
      formulationNote: ruleInfo?.formulationNote,
      warnings: collectWarnings(drug, ruleInfo?.warnings || []),
      verificationSource: ruleInfo ? 'both' : 'drug_file',
    };
  }

  // Step 3: Strict contraindication from curated clinical rule also blocks unsafe usage
  if (ruleInfo?.status === 'contraindicated') {
    return {
      status: 'contraindicated',
      statusLabelAr: SAFETY_STATUS_LABELS.contraindicated,
      summaryAr: ruleInfo.summaryAr,
      trimesterNote: ruleTrimesterNote,
      ageNote: ruleAgeNote,
      dosageNote,
      formulationNote: ruleInfo.formulationNote,
      warnings: collectWarnings(drug, ruleInfo.warnings || []),
      verificationSource: ownFieldRaw.trim() ? 'both' : 'clinical_rule',
    };
  }

  // Step 4: Caution from either file or clinical rule
  if (fileSaysCaution || ruleInfo?.status === 'caution') {
    return {
      status: 'caution',
      statusLabelAr: SAFETY_STATUS_LABELS.caution,
      summaryAr:
        extractFirstSentence(ownFieldRaw, 200) ||
        ruleInfo?.summaryAr ||
        (population === 'pregnancy'
          ? 'يتطلب حذراً وتقييماً طبياً حسب الثلث الحملي.'
          : 'يتطلب حذراً والتحقق من العمر والوزن والجرعة المعتمدة.'),
      trimesterNote: ruleTrimesterNote,
      ageNote: ruleAgeNote,
      dosageNote,
      formulationNote: ruleInfo?.formulationNote,
      warnings: collectWarnings(drug, ruleInfo?.warnings || []),
      verificationSource:
        ownFieldRaw.trim() && ruleInfo ? 'both' : ownFieldRaw.trim() ? 'drug_file' : 'clinical_rule',
    };
  }

  // Step 5: Documented suitable in drug file and/or curated formulation rule
  if (fileSaysSafe || ruleInfo?.status === 'suitable') {
    return {
      status: 'suitable',
      statusLabelAr: SAFETY_STATUS_LABELS.suitable,
      summaryAr:
        extractFirstSentence(ownFieldRaw, 200) ||
        ruleInfo?.summaryAr ||
        (population === 'pregnancy'
          ? 'موثق بأنه مناسب للحمل عند الالتزام بالجرعة المعتادة.'
          : 'موثق بأنه مناسب للأطفال ضمن الفئة العمرية والجرعة المعتمدة.'),
      trimesterNote: ruleTrimesterNote,
      ageNote: ruleAgeNote,
      dosageNote,
      formulationNote: ruleInfo?.formulationNote,
      warnings: collectWarnings(drug, ruleInfo?.warnings || []),
      verificationSource:
        ownFieldRaw.trim() && ruleInfo ? 'both' : ownFieldRaw.trim() ? 'drug_file' : 'clinical_rule',
    };
  }

  // Step 6: Default — NEVER assume insufficient info means safe!
  const hasPartialText = Boolean(ownFieldRaw.trim());
  return {
    status: 'pending_review',
    statusLabelAr: SAFETY_STATUS_LABELS.pending_review,
    summaryAr: hasPartialText
      ? extractFirstSentence(ownFieldRaw, 190)
      : population === 'pregnancy'
        ? 'لم تُوثَّق بيانات كافية لملاءمة هذا الدواء للحمل بعد — في انتظار المراجعة العلمية.'
        : 'لم تُوثَّق بيانات كافية لعمر أو جرعة هذا الدواء للأطفال حتى 6 سنوات — في انتظار المراجعة العلمية.',
    dosageNote,
    warnings: collectWarnings(drug, [
      population === 'pregnancy'
        ? 'لا يُعد هذا الدواء آمناً للحامل قبل التحقق من مرجع رسمي معتمد.'
        : 'لا يُعد هذا الدواء آمناً للأطفال دون التحقق من العمر والوزن والتركيز والشكل الصيدلاني.',
    ]),
    verificationSource: 'insufficient_data',
  };
}

/**
 * Extracts therapeutic disease/condition matches from a drug's indications, mechanism,
 * pharmacist therapeutic notes, dosing context, and parent category path description.
 * Strictly ignores `brandName` and `genericName` to prevent false name-similarity links.
 */
export function matchDrugToConditions(
  drug: DrugFull,
  categories: Category[],
  population: TherapeuticPopulation,
  precomputedNormCategoryContext?: string
): {
  conditionIds: string[];
  reasonsByCondition: Record<string, string[]>;
} {
  const normCategoryContext =
    precomputedNormCategoryContext !== undefined
      ? precomputedNormCategoryContext
      : normalizeMedicalText(
          (drug.categoryId ? getCategoryPath(drug.categoryId, categories) : [])
            .map((c) => [c.nameAr, c.nameEn, c.description].filter(Boolean).join(' '))
            .join(' ')
        );

  const normIndications = normalizeMedicalText(drug.indications);
  const normMechanism = normalizeMedicalText(drug.mechanismOfAction);
  const normDosageContext = normalizeMedicalText(
    [drug.dosage, drug.adultDose, drug.pediatricDose, drug.administrationInstructions]
      .filter(Boolean)
      .join(' ')
  );

  const matchedIds: string[] = [];
  const reasonsByCondition: Record<string, string[]> = {};

  for (const cond of THERAPEUTIC_CONDITIONS) {
    if (cond.id === 'other-documented') continue;
    if (!cond.populations.includes(population)) continue;

    const reasons: string[] = [];
    for (const kw of cond.keywords) {
      if (normIndications && matchesKeyword(normIndications, kw)) {
        reasons.push(`استطباب: ${kw}`);
        break;
      }
    }
    if (reasons.length === 0) {
      for (const kw of cond.keywords) {
        if (normMechanism && matchesKeyword(normMechanism, kw)) {
          reasons.push(`آلية/غرض: ${kw}`);
          break;
        }
      }
    }
    if (reasons.length === 0) {
      for (const kw of cond.keywords) {
        if (normCategoryContext && matchesKeyword(normCategoryContext, kw)) {
          reasons.push(`فئة علاجية: ${kw}`);
          break;
        }
      }
    }
    if (reasons.length === 0) {
      for (const kw of cond.keywords) {
        if (normDosageContext && matchesKeyword(normDosageContext, kw)) {
          reasons.push(`ملاحظة استخدام: ${kw}`);
          break;
        }
      }
    }

    if (reasons.length > 0) {
      matchedIds.push(cond.id);
      reasonsByCondition[cond.id] = reasons;
    }
  }

  // Fallback bucket ONLY if drug has explicit safety documentation for this population
  // AND documented indications text that didn't match any predefined condition icon.
  if (matchedIds.length === 0) {
    const hasExplicitSafetyField =
      population === 'pregnancy'
        ? Boolean(drug.pregnancy?.trim())
        : Boolean(drug.pediatricUse?.trim() || drug.pediatricDose?.trim());
    if (hasExplicitSafetyField && normIndications.length >= 3) {
      matchedIds.push('other-documented');
      reasonsByCondition['other-documented'] = ['حالة موثقة في ملف الدواء'];
    }
  }

  return { conditionIds: matchedIds, reasonsByCondition };
}

const SAFETY_SORT_RANK: Record<TherapeuticSafetyStatus, number> = {
  suitable: 0,
  caution: 1,
  pending_review: 2,
  contraindicated: 3,
};

function buildOriginalCategoryPath(categoryId: string | null, categories: Category[]): string {
  if (!categoryId) return 'غير مصنف';
  const path = getCategoryPath(categoryId, categories);
  if (path.length === 0) return 'غير مصنف';
  return path.map((c) => c.nameAr || c.nameEn).filter(Boolean).join(' ← ') || 'غير مصنف';
}

/**
 * Builds the complete disease-based therapeutic index for one target population
 * straight from the existing drugs array (single source of truth, zero DB duplication).
 * Automatically reflects any add/edit/delete in `drugs`.
 */
export function buildTherapeuticPopulationIndex(
  drugs: DrugFull[],
  categories: Category[],
  population: TherapeuticPopulation
): TherapeuticPopulationIndex {
  const bucketsById: Record<string, TherapeuticConditionBucket> = {};
  const groupMap = new Map<string, TherapeuticGroupMeta>();
  for (const g of THERAPEUTIC_GROUPS) {
    groupMap.set(g.id, g);
  }

  for (const cond of THERAPEUTIC_CONDITIONS) {
    if (!cond.populations.includes(population)) continue;
    const group = groupMap.get(cond.groupId) ?? THERAPEUTIC_GROUPS[THERAPEUTIC_GROUPS.length - 1];
    bucketsById[cond.id] = {
      condition: cond,
      group,
      entries: [],
      counts: {
        total: 0,
        eligible: 0,
        suitable: 0,
        caution: 0,
        pending: 0,
        contraindicated: 0,
      },
    };
  }

  const seenDrugStatus = new Map<string, TherapeuticSafetyStatus>();
  const categoryCache = new Map<string, { pathLabel: string; normContext: string }>();

  const getCategoryMeta = (categoryId: string | null) => {
    if (!categoryId) return { pathLabel: 'غير مصنف', normContext: '' };
    const cached = categoryCache.get(categoryId);
    if (cached) return cached;
    const pathNodes = getCategoryPath(categoryId, categories);
    const pathLabel =
      pathNodes.map((c) => c.nameAr || c.nameEn).filter(Boolean).join(' ← ') || 'غير مصنف';
    const normContext = normalizeMedicalText(
      pathNodes.map((c) => [c.nameAr, c.nameEn, c.description].filter(Boolean).join(' ')).join(' ')
    );
    const meta = { pathLabel, normContext };
    categoryCache.set(categoryId, meta);
    return meta;
  };

  for (const drug of drugs) {
    const catMeta = getCategoryMeta(drug.categoryId);
    const { conditionIds, reasonsByCondition } = matchDrugToConditions(
      drug,
      categories,
      population,
      catMeta.normContext
    );
    if (conditionIds.length === 0) continue;

    const safety = evaluateDrugSafetyForPopulation(drug, population);
    const entry: TherapeuticDrugEntry = {
      drug,
      originalCategoryPath: catMeta.pathLabel,
      safety,
      matchedConditionIds: conditionIds,
      matchedReasonsByCondition: reasonsByCondition,
    };

    if (!seenDrugStatus.has(drug.id)) {
      seenDrugStatus.set(drug.id, safety.status);
    }

    // Add drug to every matched disease bucket, deduplicated strictly by drug.id
    const addedTo = new Set<string>();
    for (const condId of conditionIds) {
      const bucket = bucketsById[condId];
      if (!bucket || addedTo.has(condId)) continue;
      addedTo.add(condId);
      if (bucket.entries.some((e) => e.drug.id === drug.id)) continue;
      bucket.entries.push(entry);
      bucket.counts.total += 1;
      if (safety.status === 'suitable') {
        bucket.counts.suitable += 1;
        bucket.counts.eligible += 1;
      } else if (safety.status === 'caution') {
        bucket.counts.caution += 1;
        bucket.counts.eligible += 1;
      } else if (safety.status === 'pending_review') {
        bucket.counts.pending += 1;
        bucket.counts.eligible += 1;
      } else {
        bucket.counts.contraindicated += 1;
      }
    }
  }

  // Sort entries within each condition: suitable -> caution -> pending_review -> contraindicated, then alpha
  const buckets = Object.values(bucketsById);
  for (const bucket of buckets) {
    bucket.entries.sort((a, b) => {
      const rankDiff = SAFETY_SORT_RANK[a.safety.status] - SAFETY_SORT_RANK[b.safety.status];
      if (rankDiff !== 0) return rankDiff;
      const nameA = (a.drug.brandName || a.drug.genericName || '').toLowerCase();
      const nameB = (b.drug.brandName || b.drug.genericName || '').toLowerCase();
      return nameA.localeCompare(nameB, 'ar');
    });
  }

  // Group buckets preserving therapeutic group order; hide empty 'other-documented' bucket
  const grouped = THERAPEUTIC_GROUPS.map((group) => ({
    group,
    buckets: buckets.filter((b) => {
      if (b.condition.groupId !== group.id) return false;
      if (b.condition.id === 'other-documented' && b.counts.total === 0) return false;
      return true;
    }),
  })).filter((g) => g.buckets.length > 0);

  const uniqueCounts = {
    totalLinked: seenDrugStatus.size,
    eligible: 0,
    suitable: 0,
    caution: 0,
    pending: 0,
    contraindicated: 0,
  };
  for (const status of seenDrugStatus.values()) {
    if (status === 'suitable') {
      uniqueCounts.suitable += 1;
      uniqueCounts.eligible += 1;
    } else if (status === 'caution') {
      uniqueCounts.caution += 1;
      uniqueCounts.eligible += 1;
    } else if (status === 'pending_review') {
      uniqueCounts.pending += 1;
      uniqueCounts.eligible += 1;
    } else {
      uniqueCounts.contraindicated += 1;
    }
  }

  return {
    population,
    groups: grouped,
    buckets,
    bucketsById,
    uniqueCounts,
  };
}

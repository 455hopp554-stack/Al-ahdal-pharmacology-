import type { GpSection, GpTopic } from '../types/pharmacology';

const SEED_TS = '2025-01-01T00:00:00.000Z';

export const INITIAL_GP_SECTIONS: GpSection[] = [
  {
    id: 'gp-sec-fundamentals',
    titleAr: 'أساسيات علم الأدوية',
    titleEn: 'Fundamentals of Pharmacology',
    description:
      'المفاهيم التأسيسية لعلم الأدوية، المصطلحات الصيدلانية، مصادر الأدوية، طرق الإعطاء، والأشكال الصيدلانية.',
    icon: 'BookOpen',
    order: 0,
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-sec-pk',
    titleAr: 'الحرائك الدوائية',
    titleEn: 'Pharmacokinetics',
    description:
      'كيف يتعامل الجسم مع الدواء (ADME): الامتصاص، التوزيع، الاستقلاب، الإطراح، والثوابت الحركية السريرية.',
    icon: 'Activity',
    order: 1,
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-sec-pd',
    titleAr: 'الديناميكا الدوائية',
    titleEn: 'Pharmacodynamics',
    description:
      'كيف يؤثر الدواء في الجسم: المستقبلات الدوائية، النواهض والمضادات، منحنى الجرعة والاستجابة، والتحمل الدوائي.',
    icon: 'Atom',
    order: 2,
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-sec-ans',
    titleAr: 'المستقبلات والجهاز العصبي الذاتي',
    titleEn: 'Receptors & Autonomic Nervous System',
    description:
      'مستقبلات المسكارين والنيكوتين، مستقبلات ألفا وبيتا، المستقبلات المقترنة ببروتين G، وتأثيرات التنبيه الودي ونظير الودي.',
    icon: 'BrainCircuit',
    order: 3,
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-sec-general',
    titleAr: 'موضوعات دوائية عامة أخرى',
    titleEn: 'Other General Pharmacology Topics',
    description:
      'الحاجز الدموي الدماغي، الارتباط ببروتينات البلازما، إنزيمات CYP450، تأثير pH البول، التداخلات، التحسس، والمقاومة الدوائية.',
    icon: 'Layers',
    order: 4,
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
];

export const INITIAL_GP_TOPICS: GpTopic[] = [
  // =========================================================
  // 1. أساسيات علم الأدوية (Fundamentals)
  // =========================================================
  {
    id: 'gp-top-intro',
    sectionId: 'gp-sec-fundamentals',
    titleAr: 'مقدمة علم الأدوية',
    titleEn: 'Introduction to Pharmacology',
    order: 0,
    englishTerms: [
      { id: 't-intro-1', termAr: 'علم الأدوية', termEn: 'Pharmacology' },
      { id: 't-intro-2', termAr: 'الحرائك الدوائية', termEn: 'Pharmacokinetics' },
      { id: 't-intro-3', termAr: 'الديناميكا الدوائية', termEn: 'Pharmacodynamics' },
      { id: 't-intro-4', termAr: 'علم السموم', termEn: 'Toxicology' },
    ],
    definition:
      'علم الأدوية (Pharmacology) هو العلم الطبي الحيوي الذي يدرس التفاعل المتبادل بين المواد الكيميائية الدوائية والأنظمة الحيوية في الكائن الحي، ويشمل فهم منشأ الدواء، تركيبه، آلية تأثيره، ومساره داخل الجسم.',
    mechanism:
      'ينقسم علم الأدوية إلى ركيزتين متكاملتين:\n1) الحرائك الدوائية (Pharmacokinetics - PK): ماذا يفعل الجسم بالدواء عبر مراحل الامتصاص والتوزيع والاستقلاب والإطراح (ADME).\n2) الديناميكا الدوائية (Pharmacodynamics - PD): ماذا يفعل الدواء بالجسم على مستوى المستقبلات والإشارات الخلوية.',
    detailedContent:
      '<p>يُعد <strong>علم الأدوية (Pharmacology)</strong> حجر الأساس للممارسة السريرية والصيدلانية الآمنة. فهو لا يقتصر على حفظ أسماء الأدوية، بل يربط بين الكيمياء الحيوية والفسيولوجيا والمرض السريري لتفسير الاستجابة العلاجية أو السمّية.</p><h3>الفروع الرئيسية لعلم الأدوية</h3><ul><li><strong>الحرائك الدوائية (Pharmacokinetics):</strong> تحدد تركيز الدواء في موقع التأثير بمرور الوقت.</li><li><strong>الديناميكا الدوائية (Pharmacodynamics):</strong> تفسر آلية الارتباط بالمستقبلات وإحداث التأثير الفسيولوجي.</li><li><strong>العلاج الدوائي (Pharmacotherapeutics):</strong> استخدام الأدوية للوقاية أو التشخيص أو العلاج.</li><li><strong>علم السموم (Toxicology):</strong> دراسة التأثيرات الضارة والجرعات السامة وتدبير التسممات.</li><li><strong>علم الصيدلة الجيني (Pharmacogenomics):</strong> أثر الاختلافات الوراثية في الاستجابة للدواء واستقلابه.</li></ul>',
    keyPoints: [
      'PK = ما يفعله الجسم بالدواء (ADME).',
      'PD = ما يفعله الدواء بالجسم (Receptors & Effect).',
      'الفهم المزدوج لـ PK و PD يوجّه اختيار الجرعة وتجنب السمية والتداخلات.',
    ],
    warnings: [
      'إهمال الفروق الفردية في وظائف الكلى والكبد والعمر يؤدي إلى فشل علاجي أو سمية دوائية.',
    ],
    clinicalExamples:
      'عند إعطاء دواء للمريض، يحدد الامتصاص والكبد والكلى كم يصل منه إلى الدم (PK)، بينما يحدد ارتباطه بمستقبلاته في العضو المستهدف قوة الاستجابة العلاجية (PD).',
    comparisonTables: [
      {
        id: 'tbl-intro-pkpd',
        title: 'مقارنة بين الحرائك الدوائية والديناميكا الدوائية',
        headers: ['وجه المقارنة', 'الحرائك الدوائية (PK)', 'الديناميكا الدوائية (PD)'],
        rows: [
          ['التعريف المبسط', 'ماذا يفعل الجسم بالدواء', 'ماذا يفعل الدواء بالجسم'],
          ['المكونات الأساسية', 'الامتصاص، التوزيع، الاستقلاب، الإطراح (ADME)', 'المستقبلات، النواهض، المضادات، منحنى الجرعة والاستجابة'],
          ['الأهمية السريرية', 'تحديد الجرعة وتكرارها وتعديلها بالكلى/الكبد', 'تفسير الفعالية، الآثار الجانبية، والتحمل الدوائي'],
        ],
      },
    ],
    mindMapNodes: [
      { id: 'mm-root', parentId: null, labelAr: 'علم الأدوية', labelEn: 'Pharmacology', color: 'sky', order: 0 },
      { id: 'mm-pk', parentId: 'mm-root', labelAr: 'الحرائك الدوائية', labelEn: 'Pharmacokinetics (ADME)', color: 'emerald', order: 1 },
      { id: 'mm-pd', parentId: 'mm-root', labelAr: 'الديناميكا الدوائية', labelEn: 'Pharmacodynamics', color: 'violet', order: 2 },
      { id: 'mm-tx', parentId: 'mm-root', labelAr: 'العلاج الدوائي والسموم', labelEn: 'Therapeutics & Toxicology', color: 'amber', order: 3 },
      { id: 'mm-pg', parentId: 'mm-root', labelAr: 'الصيدلة الجينية', labelEn: 'Pharmacogenomics', color: 'teal', order: 4 },
    ],
    references: [
      { id: 'ref-1', title: 'Basic & Clinical Pharmacology (Katzung)', source: 'Katzung, McGraw-Hill', year: '2024' },
    ],
    linkedTopicIds: ['gp-top-terms', 'gp-top-absorption', 'gp-top-moa'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-terms',
    sectionId: 'gp-sec-fundamentals',
    titleAr: 'المصطلحات والتعريفات الدوائية',
    titleEn: 'Pharmacological Terminology & Definitions',
    order: 1,
    englishTerms: [
      { id: 't-term-1', termAr: 'الاسم العلمي / الجنيس', termEn: 'Generic Name (INN)' },
      { id: 't-term-2', termAr: 'الاسم التجاري', termEn: 'Brand / Trade Name' },
      { id: 't-term-3', termAr: 'النافذة العلاجية', termEn: 'Therapeutic Window' },
      { id: 't-term-4', termAr: 'المؤشر العلاجي', termEn: 'Therapeutic Index (TI)' },
    ],
    definition:
      'مجموعة المفاهيم المعيارية التي تصف هوية الدواء (الاسم الكيميائي والعلمي والتجاري)، هامش أمانه (المؤشر العلاجي والنافذة العلاجية)، ومدى استجابة الجسم له.',
    mechanism: '',
    detailedContent:
      '<ul><li><strong>الاسم الكيميائي (Chemical Name):</strong> يصف البنية الذرية والجزيئية للدواء وفق نظام IUPAC.</li><li><strong>الاسم العلمي غير المسجل (Generic / INN Name):</strong> الاسم الموحد عالمياً للمادة الفعالة (مثل Paracetamol أو Amoxicillin).</li><li><strong>الاسم التجاري (Brand Name):</strong> الاسم التسويقي المسجل للشركة المصنعة.</li><li><strong>الدواء الأولي (Prodrug):</strong> مادة غير فعالة أو قليلة الفعالية تتحول بالاستقلاب داخل الجسم إلى الشكل الفعال (مثل Enalapril أو Clopidogrel).</li><li><strong>المؤشر العلاجي (Therapeutic Index - TI):</strong> النسبة بين الجرعة السامة أو المميتة في 50% والجرعة الفعالة في 50% (TD50/ED50 أو LD50/ED50)؛ كلما اتسع زاد أمان الدواء.</li><li><strong>النافذة العلاجية (Therapeutic Window):</strong> مدى التراكيز الدموية بين أقل تركيز فعال (MEC) وأقل تركيز سام (MTC).</li></ul>',
    keyPoints: [
      'الأدوية ذات المؤشر العلاجي الضيق (NTI) مثل Warfarin وDigoxin وLithium وPhenytoin تتطلب مراقبة دقيقة للتراكيز.',
      'الدواء الأولي (Prodrug) يعتمد في فعاليته على سلامة الإنزيمات المستقلبة كالكبد.',
    ],
    warnings: [
      'الخلط بين الاسم التجاري والاسم العلمي قد يؤدي إلى تكرار وصف نفس المادة الفعالة بأسماء تجارية مختلفة (Therapeutic Duplication).',
    ],
    clinicalExamples:
      'دواء Digoxin والوارفارين (Warfarin) يملكان نافذة علاجية ضيقة، لذا فإن أي ارتفاع طفيف في تركيزهما بالبلازما قد ينقل المريض من النطاق العلاجي إلى السمية.',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-intro', 'gp-top-metabolism', 'gp-top-adr'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-routes',
    sectionId: 'gp-sec-fundamentals',
    titleAr: 'مصادر الأدوية وطرق إعطائها',
    titleEn: 'Drug Sources & Routes of Administration',
    order: 2,
    englishTerms: [
      { id: 't-rt-1', termAr: 'الطريق المعوي', termEn: 'Enteral Route' },
      { id: 't-rt-2', termAr: 'الطريق الحقني (اللا معوي)', termEn: 'Parenteral Route' },
      { id: 't-rt-3', termAr: 'تحت اللسان', termEn: 'Sublingual (SL)' },
      { id: 't-rt-4', termAr: 'عبر الجلد', termEn: 'Transdermal' },
    ],
    definition:
      'تشمل مصادر الأدوية الطبيعية والنصف صناعية والصناعية والحيوية (Biologics)، كما تشمل المسارات التي يدخل بها الدواء إلى الجسم (المعوية، الحقنية، الاستنشاقية، والموضعية) والتي تحدد سرعة التأثير والتوافر الحيوي.',
    mechanism:
      'اختيار طريق الإعطاء يعتمد على: الخصائص الكيميائية للدواء (الثبات أمام حمض المعدة، الذوبانية في الدهون)، السرعة المطلوبة (طوارئ مقابل علاج مزمن)، وحالة المريض (الوعي، القيء، صعوبة البلع).',
    detailedContent:
      '<h3>أولاً: مصادر الأدوية</h3><ul><li><strong>طبيعية:</strong> نباتية (Morphine، Digoxin)، حيوانية (Heparin)، معدنية أو ميكروبية (Penicillin).</li><li><strong>نصف صناعية وصناعية (Synthetic):</strong> مصممة كيميائياً لتحسين الثبات وتقليل السمية.</li><li><strong>تقنية حيوية (Recombinant DNA / Biologics):</strong> مثل الأنسولين البشري المؤتلف والأجسام المضادة وحيدة النسيلة (mAbs).</li></ul><h3>ثانياً: طرق إعطاء الأدوية</h3><ul><li><strong>الفموي (Oral - PO):</strong> الأكثر شيوعاً وأماناً وتكلفة منخفضة، لكنه أبطأ نسبياً ويخضع لتأثير المرور الكبدي الأول (First-pass effect).</li><li><strong>تحت اللسان والشدقي (Sublingual / Buccal):</strong> امتصاص سريع عبر الوريد الأجوف العلوي متجاوزاً الكبد مباشرة (مثل Nitroglycerin).</li><li><strong>الوريدي (Intravenous - IV):</strong> توافر حيوي 100% وفورية في التأثير للحالات الحرجة، مع خطر أعلى للتفاعلات الفورية.</li><li><strong>العضلي وتحت الجلد (IM & SC):</strong> مناسب للمحاليل المائية أو المستودعات بطيئة التحرر (Depot).</li><li><strong>الاستنشاقي (Inhalation):</strong> تأثير رئوي موضعي سريع أو تخديري جهازي بفضل مساحة الأسناخ الشاسعة.</li><li><strong>المستقيمي (Rectal) وعبر الجلد (Transdermal):</strong> مفيد عند القيء أو الحاجة لتحرر مديد ثابت.</li></ul>',
    keyPoints: [
      'الطريق الوريدي (IV) يعطي تواجداً دوائياً فورياً وتوافراً حيوياً يساوي 100%.',
      'تحت اللسان (Sublingual) يتفادى المرور الكبدي الأول وتخريب حمض المعدة.',
    ],
    warnings: [
      'يُمنع حقن المستحضرات الزيتية أو المعلقات وريدياً لخطر الصمات الوريدية.',
      'الحقن الوريدي السريع لبعض الأدوية (مثل Vancomycin) قد يسبب تفاعلات حقن حادة.',
    ],
    clinicalExamples:
      'إعطاء Nitroglycerin تحت اللسان في الذبحة الصدرية الحادة يحقق راحة خلال دقائق لتجاوزه الكبد، بينما لو أُخذ فموياً لتكسر معظمه في المرور الكبدي الأول.',
    comparisonTables: [
      {
        id: 'tbl-routes-comp',
        title: 'مقارنة طرق إعطاء الأدوية الشائعة',
        headers: ['طريق الإعطاء', 'بداية التأثير', 'التوافر الحيوي', 'المرور الكبدي الأول'],
        rows: [
          ['فموي (Oral)', 'متوسط إلى بطيء (30–90 دقيقة)', 'متغير (أقل من 100%)', 'نعم (كبير أحياناً)'],
          ['تحت اللسان (Sublingual)', 'سريع (1–5 دقائق)', 'مرتفع', 'يتجاوزه مباشرة'],
          ['وريدي (IV)', 'فوري (ثوانٍ)', '100%', 'لا يوجد'],
          ['عضلي (IM)', 'سريع إلى متوسط', 'مرتفع (75–100%)', 'لا يوجد'],
          ['مستقيمي (Rectal)', 'متغير', 'غير منتظم', 'يتجاوز ~50% منه'],
        ],
      },
    ],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-forms', 'gp-top-absorption', 'gp-top-bioavailability', 'gp-top-firstpass'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-forms',
    sectionId: 'gp-sec-fundamentals',
    titleAr: 'الأشكال الصيدلانية',
    titleEn: 'Pharmaceutical Dosage Forms',
    order: 3,
    englishTerms: [
      { id: 't-df-1', termAr: 'أقراص ممتدة التحرر', termEn: 'Extended-Release (ER / SR / XR)' },
      { id: 't-df-2', termAr: 'كسوة معوية', termEn: 'Enteric-Coated (EC)' },
      { id: 't-df-3', termAr: 'معلق', termEn: 'Suspension' },
      { id: 't-df-4', termAr: 'لصاقة عبر الجلد', termEn: 'Transdermal Patch' },
    ],
    definition:
      'الشكل الصيدلاني (Dosage Form) هو الهيئة النهائية التي يُصاغ بها الدواء مع السواغات (Excipients) لضمان ثبات المادة الفعالة، دقة الجرعة، قبول المريض، والتحكم بموضع وسرعة تحرر الدواء.',
    mechanism: '',
    detailedContent:
      '<ul><li><strong>الأقراص والكبسولات الفموية:</strong> تشمل الأقراص فورية التحرر، والأقراص المغلفة معوياً (Enteric-Coated) لحماية الدواء من الحمض أو حماية المعدة من الدواء، وممتدة التحرر (SR/XR/ER) لإطالة المفعول وتقليل عدد الجرعات.</li><li><strong>المحاليل والمعلقات (Solutions & Suspensions):</strong> سهلة البلع للأطفال وكبار السن؛ المعلقات تتطلب الرج الجيد قبل الاستخدام لتوحيد الجرعة.</li><li><strong>المستحضرات العقيمة الحقنية:</strong> أمبولات، فيالات، ومحاقن مسبقة التعبئة خالية من البيروجينات والجراثيم.</li><li><strong>الأشكال الموضعية والعبر جلدية:</strong> مراهم (Ointments، قاعدة دهنية للإغلاق والترطيب العميق)، كريمات (Creams، مستحلب أسهل امتداداً)، جل (Gel)، ولصاقات عبر الجلد.</li><li><strong>البخاخات والاستنشاق:</strong> أجهزة MDI، DPI، ومحليل التبخير (Nebulizer) لعلاج الربو والانسداد الرئوي.</li></ul>',
    keyPoints: [
      'الأقراص ذات الكسوة المعوية (EC) أو ممتدة التحرر (XR/SR) لا يجوز سحقها أو مضغها عادة.',
      'المعلق (Suspension) يحتاج إلى رج الزجاجة قبل كل جرعة.',
    ],
    warnings: [
      'سحق قرص ممتد التحرر قد يحرر كامل الجرعة دفعة واحدة (Dose Dumping) مسبباً سمية حادة.',
    ],
    clinicalExamples:
      'إعطاء Omeprazole في كبسولات ذات حبيبات مغلفة معوياً (Enteric-Coated) يحميه من التخرب السريع بحمض المعدة قبل وصوله للأمعاء.',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-routes', 'gp-top-absorption'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },

  // =========================================================
  // 2. الحرائك الدوائية (Pharmacokinetics)
  // =========================================================
  {
    id: 'gp-top-absorption',
    sectionId: 'gp-sec-pk',
    titleAr: 'الامتصاص',
    titleEn: 'Absorption',
    order: 0,
    englishTerms: [
      { id: 't-abs-1', termAr: 'الانتشار المنفعل', termEn: 'Passive Diffusion' },
      { id: 't-abs-2', termAr: 'النقل الفاعل', termEn: 'Active Transport' },
      { id: 't-abs-3', termAr: 'درجة التأين', termEn: 'Ionization (pKa)' },
    ],
    definition:
      'الامتصاص (Absorption) هو انتقال الدواء من موضع إعطائه (مثل الجهاز الهضمي أو العضل) عبر الأغشية الحيوية وصولاً إلى الدورة الدموية الجهازية.',
    mechanism:
      'يمر الدواء عبر الأغشية الخلوية بآليات أهمها: الانتشار المنفعل (يعتمد على تدرج التركيز والذوبانية في الدهون والشكل غير المتأين)، الانتشار الميسر، النقل الفاعل (يحتاج ATP وناقلات مثل P-gp)، والالتقام الخلوي (Endocytosis) للجزيئات الضخمة.',
    detailedContent:
      '<p>يتأثر امتصاص الدواء بعدة عوامل فيزيوكيميائية وفسيولوجية:</p><ul><li><strong>خصائص الدواء:</strong> الوزن الجزيئي، الذوبانية في الدهون (Lipophilicity)، وحالة التأين التي تحكمها معادلة هندرسون-هاسلباخ (الشكل غير المتأين أقدر على عبور الأغشية الدهنية).</li><li><strong>مساحة السطح وتدفق الدم:</strong> الأمعاء الدقيقة تملك مساحة سطح هائلة بفضل الزغابات، لذا فهي الموقع الأساسي لامتصاص معظم الأدوية الفموية مقارنة بالمعدة.</li><li><strong>زمن الإفراغ المعدي وحركة الأمعاء:</strong> تأخر الإفراغ يبطئ بدء مفعول الدواء، والإسهال الشديد قد ينقص الامتصاص.</li><li><strong>الطعام والتداخلات:</strong> بعض المعادن مثل الكالسيوم والحديد تشكل معقدات مع التتراسيكلينات والفلوروكينولونات فتمنع امتصاصها.</li></ul>',
    keyPoints: [
      'الشكل غير المتأين (Unionized) يعبر الأغشية الخلوية بسهولة أكبر من الشكل المتأين.',
      'الأحماض الضعيفة تُمتص بشكل أفضل في وسط حمضي، والقواعد الضعيفة في وسط أكثر قلوية.',
      'معظم الامتصاص الفموي يحدث في الأمعاء الدقيقة لاتساع سطحها وترويتها الغنية.',
    ],
    warnings: [
      'وجود نواقل الضخ للخارج مثل P-glycoprotein في جدار الأمعاء يقلل امتصاص بعض الأدوية كالديجوكسين.',
    ],
    clinicalExamples:
      'تناول Ciprofloxacin مع الحليب أو مضادات الحموضة الحاوية على الألومنيوم والمغنيسيوم يقلل امتصاصه بنسبة كبيرة بسبب التمخلب (Chelation).',
    comparisonTables: [],
    mindMapNodes: [
      { id: 'mm-abs-r', parentId: null, labelAr: 'الامتصاص', labelEn: 'Absorption', color: 'sky', order: 0 },
      { id: 'mm-abs-m', parentId: 'mm-abs-r', labelAr: 'آليات العبور', labelEn: 'Diffusion / Active / Endocytosis', color: 'emerald', order: 1 },
      { id: 'mm-abs-f', parentId: 'mm-abs-r', labelAr: 'عوامل مؤثرة', labelEn: 'pH & pKa / Blood Flow / Surface Area', color: 'amber', order: 2 },
      { id: 'mm-abs-i', parentId: 'mm-abs-r', labelAr: 'تداخلات غذائية ودوائية', labelEn: 'Food / Chelation / P-gp', color: 'rose', order: 3 },
    ],
    references: [],
    linkedTopicIds: ['gp-top-bioavailability', 'gp-top-firstpass', 'gp-top-distribution', 'gp-top-ph'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-distribution',
    sectionId: 'gp-sec-pk',
    titleAr: 'التوزيع',
    titleEn: 'Distribution',
    order: 1,
    englishTerms: [
      { id: 't-dist-1', termAr: 'الارتباط ببروتينات البلازما', termEn: 'Plasma Protein Binding' },
      { id: 't-dist-2', termAr: 'التروية النسيجية', termEn: 'Tissue Perfusion' },
      { id: 't-dist-3', termAr: 'النفاذية الشعيرية', termEn: 'Capillary Permeability' },
    ],
    definition:
      'التوزيع (Distribution) هو انتقال الدواء بشكل عكوس من مجرى الدم إلى السائل الخلالي وداخل خلايا أنسجة وأعضاء الجسم المختلفة.',
    mechanism: '',
    detailedContent:
      '<p>يتحدد توزيع الدواء بأربعة عوامل رئيسية:</p><ul><li><strong>تدفق الدم للأعضاء (Blood Flow):</strong> تستقبل الأعضاء عالية التروية كالدماغ والكبد والكليتين الدواء بسرعة أكبر من العضلات والنسيج الشحمي.</li><li><strong>النفاذية الشعيرية والحواجز الحيوية:</strong> شعيرات الكبد والطحال مثقبة وواسعة النفاذية، بعكس الشعيرات الدماغية المتصلة بوصلات محكمة تشكّل الحاجز الدموي الدماغي (BBB).</li><li><strong>الارتباط ببروتينات البلازما (Albumin وα1-acid glycoprotein):</strong> الجزء المرتبط خامل مؤقتاً، بينما <strong>الجزء الحر (Unbound)</strong> هو وحده الفعال والقادر على عبور الأغشية والإطراح.</li><li><strong>الذوبانية في الدهون والألفة النسيجية:</strong> بعض الأدوية تتراكم في الدهون (مثل Thiopental) أو العظام (مثل Tetracyclines).</li></ul>',
    keyPoints: [
      'فقط الدواء الحر (غير المرتبط ببروتينات البلازما) يستطيع عبور الأغشية والارتباط بالمستقبلات.',
      'الألبومين (Albumin) يربط غالباً الأدوية الحمضية، بينما α1-acid glycoprotein يربط الأدوية القاعدية.',
    ],
    warnings: [
      'نقص الألبومين في أمراض الكبد أو سوء التغذية أو الحمل يرفع النسبة الحرة لبعض الأدوية مثل Phenytoin.',
    ],
    clinicalExamples:
      'دواء Thiopental شديد الذوبان في الدهون يصل للدماغ خلال ثوانٍ، ثم يُعاد توزيعه سريعاً (Redistribution) إلى العضلات والدهون فينتهي تأثيره التخديري بسرعة.',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-vd', 'gp-top-bbb', 'gp-top-ppb'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-metabolism',
    sectionId: 'gp-sec-pk',
    titleAr: 'الأيض والاستقلاب',
    titleEn: 'Metabolism',
    order: 2,
    englishTerms: [
      { id: 't-met-1', termAr: 'الطور الأول', termEn: 'Phase I (Functionalization)' },
      { id: 't-met-2', termAr: 'الطور الثاني', termEn: 'Phase II (Conjugation)' },
      { id: 't-met-3', termAr: 'السيتوكروم P450', termEn: 'CYP450 Enzymes' },
    ],
    definition:
      'الأيض أو التحول الحيوي (Metabolism / Biotransformation) هو تعديل الدواء كيميائياً عبر إنزيمات الجسم (وأهمها الكبد) لتحويل الجزيئات الذائبة في الدهون إلى مستقلبات أكثر قطبية وذوباناً في الماء ليسهل إطراحها.',
    mechanism:
      'يتم غالباً عبر طورين متتاليين (أو أحدهما):\n• الطور الأول (Phase I): أكسدة، اختزال، أو تحلل مائي (تُدخل أو تكشف مجموعة قطبية مثل -OH أو -NH2) وتقوده عائلة CYP450.\n• الطور الثاني (Phase II): اقتران (Conjugation) مع حمض الغلوكورونيك، الكبريتات، الأسيتيل، أو الجلوتاثيون لزيادة الذائبية بالماء وإلغاء الفعالية غالباً.',
    detailedContent:
      '<p>رغم أن الاستقلاب يوقف مفعول معظم الأدوية، إلا أنه قد ينتج أحياناً:</p><ul><li><strong>تنشيط الدواء الأولي (Prodrug Activation):</strong> مثل تحول Codeine إلى Morphine أو Clopidogrel إلى شكله الفعال.</li><li><strong>مستقلبات فعالة (Active Metabolites):</strong> مثل تحول Diazepam إلى Nordiazepam وOxazepam مما يطيل مدة التأثير.</li><li><strong>مستقلبات سامة:</strong> مثل المستقلب NAPQI الناتج عن الجرعات العالية من Paracetamol والذي يتطلب الجلوتاثيون لإزالة سميته.</li></ul>',
    keyPoints: [
      'الطور الأول (Phase I) = أكسدة/اختزال/تحلل مائي بقيادة CYP450.',
      'الطور الثاني (Phase II) = اقتران (Glucuronidation, Sulfation, Acetylation, Glutathione).',
      'أكثر من نصف الأدوية تُستقلب بإنزيمات CYP3A4 وCYP2D6 وCYP2C9 وCYP2C19.',
    ],
    warnings: [
      'التسمم بالباراسيتامول يُستنزف فيه الجلوتاثيون فيتراكم NAPQI السام للكبد، ويُعالج بـ N-Acetylcysteine (NAC).',
    ],
    clinicalExamples:
      'الأطفال حديثو الولادة يفتقرون لنضج إنزيم الغلوكورونيل ترانسفيراز (Phase II)، ما يفسر متلازمة الطفل الرمادي مع Chloramphenicol وتراكم البيليروبين.',
    comparisonTables: [
      {
        id: 'tbl-met-phases',
        title: 'مقارنة الطور الأول والطور الثاني للاستقلاب الدوائي',
        headers: ['المعيار', 'الطور الأول (Phase I)', 'الطور الثاني (Phase II)'],
        rows: [
          ['نوع التفاعلات', 'أكسدة، اختزال، تحلل مائي', 'اقتران (Glucuronidation، الكبريتة، الأستلة)'],
          ['الإنزيمات الأساسية', 'CYP450 الميكروسومية غالباً', 'إنزيمات ناقلة مثل UGT وNAT وSULT'],
          ['حالة النشاط الدوائي', 'قد ينقص أو يظل فعالاً أو ينشّط Prodrug', 'يُبطل الفعالية غالباً (باستثناء Morphine-6-glucuronide)'],
        ],
      },
    ],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-cyp450', 'gp-top-firstpass', 'gp-top-excretion'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-excretion',
    sectionId: 'gp-sec-pk',
    titleAr: 'الإطراح',
    titleEn: 'Excretion',
    order: 3,
    englishTerms: [
      { id: 't-exc-1', termAr: 'الترشيح الكبيبي', termEn: 'Glomerular Filtration' },
      { id: 't-exc-2', termAr: 'الإفراز الأنبوبي الفاعل', termEn: 'Active Tubular Secretion' },
      { id: 't-exc-3', termAr: 'إعادة الامتصاص الأنبوبي', termEn: 'Tubular Reabsorption' },
      { id: 't-exc-4', termAr: 'الدوران المعوي الكبدي', termEn: 'Enterohepatic Circulation' },
    ],
    definition:
      'الإطراح (Excretion) هو التخلص النهائي غير العكوس من الدواء ومستقلباته خارج الجسم، وتُعد الكلية العضو الرئيسي للإطراح يليها الصفراء والأمعاء والرئتان.',
    mechanism: '',
    detailedContent:
      '<h3>مسارات الإطراح الرئيسية</h3><ul><li><strong>الإطراح الكلوي (Renal Excretion):</strong> يتكون من 3 عمليات متكاملة:<ol><li><em>الترشيح الكبيبي (GFR):</em> يعبر الدواء الحر (غير المرتبط بالألبومين) بحجم جزيئي مناسب.</li><li><em>الإفراز الأنبوبي القريب الفاعل:</em> بواسطة نواقل للأحماض الضعيفة (OAT مثل البنسلين ومدرات العروة) وللقواعد الضعيفة (OCT)؛ يتأثر بالتنافس الدوائي (مثل إطالة Probenecid لعمر Penicillin).</li><li><em>إعادة الامتصاص الأنبوبي المنفعل:</em> في الأنبوب البعيد، تتحكم درجة تأين الدواء في إعادة امتصاصه حسب حموضة البول.</li></ol></li><li><strong>الإطراح الصفراوي والمعوي:</strong> للجزيئات الكبيرة القطبية؛ قد تعود للدوران عبر الدوران المعوي الكبدي (Enterohepatic Recycling) بعد تفكيك الإقتران ببكتيريا الأمعاء مما يطيل عمر الدواء.</li><li><strong>الإطراح الرئوي:</strong> للمخدرات الطيارة والغازات والكحول.</li></ul>',
    keyPoints: [
      'الدواء المرتبط ببروتينات البلازما لا يترشح في الكبيبة الكلوية، لكنه قد يُفرز أنبوبياً بالناقل الفاعل.',
      'تغيير pH البول يمكن استخدامه سريرياً لتسريع طرح بعض السموم (مثل قلونة البول في تسمم الساليسيلات).',
    ],
    warnings: [
      'في القصور الكلوي تتراكم الأدوية التي تعتمد على الكلية (مثل Vancomycin وAminoglycosides وMetformin) وتحتاج تعديل الجرعة.',
    ],
    clinicalExamples:
      'استخدام بيكربونات الصوديوم لقلونة البول في تسمم الأسبرين (حمض ضعيف) يحول الساليسيلات إلى شكلها المتأين فيمنع إعادة امتصاصها الكلوي ويسرّع طرحها.',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-clearance', 'gp-top-ph', 'gp-top-kinetics'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-bioavailability',
    sectionId: 'gp-sec-pk',
    titleAr: 'التوافر الحيوي',
    titleEn: 'Bioavailability',
    order: 4,
    englishTerms: [
      { id: 't-bio-1', termAr: 'الجزء الممتص فموياً', termEn: 'Bioavailability (F)' },
      { id: 't-bio-2', termAr: 'المساحة تحت المنحنى', termEn: 'Area Under Curve (AUC)' },
      { id: 't-bio-3', termAr: 'التكافؤ الحيوي', termEn: 'Bioequivalence' },
    ],
    definition:
      'التوافر الحيوي (Bioavailability - F) هو النسبة المئوية ومعدل سرعة وصول الدواء الفعال بصورته غير المتغيرة إلى الدورة الدموية الجهازية بعد إعطائه بطريق ما مقارنة بالإعطاء الوريدي.',
    mechanism:
      'يُحسب رياضياً عبر مقارنة المساحة تحت منحنى التركيز الدموي مع الزمن (AUC):\nF = (AUC oral / AUC IV) × (Dose IV / Dose oral)',
    detailedContent:
      '<p>يكون التوافر الحيوي <strong>100% (F = 1.0)</strong> عند الحقن الوريدي المباشر. أما في الإعطاء الفموي فينخفض غالباً عن 100% بسبب:</p><ul><li>عدم اكتمال الامتصاص في جدار الأمعاء (بسبب ضعف الذوبانية أو ضخ P-gp).</li><li>التخرب الكيميائي بحمض المعدة أو الإنزيمات الهاضمة.</li><li><strong>تأثير المرور الكبدي الأول (First-pass Metabolism):</strong> حيث يستقلب الكبد جزءاً من الدواء قبل وصوله للدوران الجهازي.</li></ul><h3>التكافؤ الحيوي (Bioequivalence)</h3><p>يُعد منتجان صيدلانيان متكافئين حيوياً إذا لم يختلف معدل ومدى امتصاصهما (Cmax وTmax وAUC) اختلافاً ذا دلالة إحصائية عند إعطائهما بنفس الجرعة المولية.</p>',
    keyPoints: [
      'F للوريد (IV) = 100% دائماً.',
      'مؤشرات التكافؤ الحيوي الرئيسية: AUC (مدى الامتصاص) وCmax وTmax (سرعة الامتصاص).',
    ],
    warnings: [
      'تبديل العلامة التجارية لأدوية ذات هامش أمان ضيق قد يؤثر سريرياً حتى مع الفروقات الطفيفة في التوافر الحيوي.',
    ],
    clinicalExamples:
      'التوافر الحيوي الفموي لدواء Propranolol يقارب 25% فقط بسبب الاستقلاب الكبدي الأول العالي، لذا فإن الجرعة الفموية أعلى بكثير من الجرعة الوريدية المكافئة.',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-absorption', 'gp-top-firstpass', 'gp-top-routes'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-firstpass',
    sectionId: 'gp-sec-pk',
    titleAr: 'المرور الكبدي الأول',
    titleEn: 'First-pass Effect',
    order: 5,
    englishTerms: [
      { id: 't-fp-1', termAr: 'الاستقلاب قبل الجهازي', termEn: 'Presystemic Metabolism' },
      { id: 't-fp-2', termAr: 'الدوران البابي', termEn: 'Portal Circulation' },
    ],
    definition:
      'المرور الكبدي الأول (First-pass Effect) هو استقلاب الدواء المُعطى فموياً عبر إنزيمات جدار الأمعاء ثم الكبد (عبر الوريد البابي) قبل وصوله إلى الدوران الجهازي العام، مما يخفض توافره الحيوي.',
    mechanism: '',
    detailedContent:
      '<p>عند بلع قرص أو شراب، يُمتص الدواء من الأمعاء إلى <strong>الوريد البابي (Portal Vein)</strong> الذي يصب مباشرة في الكبد. في الكبد تتعرض الأدوية عالية الاستخلاص لعملية تكسير إنزيمي قبل خروجها إلى الوريد الأجوف السفلي.</p><p>تشمل أشهر الأدوية ذات المرور الكبدي الأول المرتفع: <em>Nitroglycerin، Lidocaine، Propranolol، Morphine، Verapamil</em>.</p><h3>طرق تفادي المرور الكبدي الأول</h3><ul><li>الإعطاء تحت اللسان (Sublingual) أو الشدقي (Buccal).</li><li>الإعطاء الوريدي (IV) أو العضلي (IM) أو عبر الجلد (Transdermal) أو الاستنشاقي.</li><li>الإعطاء المستقيمي يتفادى قسماً (~50%) لأن الأوردة المستقيمية الوسطى والسفلى تصب في الدوران الجهازي مباشرة.</li></ul>',
    keyPoints: [
      'أدوية مثل Nitroglycerin وLidocaine تتحطم بنسبة تفوق 70–90% إذا أُخذت فموياً.',
      'تليف الكبد أو التحويلات البابية ترفع فجأة التوافر الحيوي لأدوية المرور الأول العالي.',
    ],
    warnings: [
      'مريض تليف الكبد قد يتعرض لسمية شديدة إذا أُعطي الجرعة الفموية المعتادة من دواء يعتمد على المرور الكبدي الأول.',
    ],
    clinicalExamples:
      'يُعطى Lidocaine وريدياً لعلاج اضطرابات النظم أو موضعياً للتخدير، ولا يُعطى فموياً لأن مروره الكبدي الأول يُتلف معظمه وينتج مستقلبات مسببة للسمية العصبية.',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-bioavailability', 'gp-top-metabolism', 'gp-top-routes'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-vd',
    sectionId: 'gp-sec-pk',
    titleAr: 'حجم التوزيع',
    titleEn: 'Volume of Distribution',
    order: 6,
    englishTerms: [
      { id: 't-vd-1', termAr: 'حجم التوزيع الظاهري', termEn: 'Apparent Volume of Distribution (Vd)' },
      { id: 't-vd-2', termAr: 'جرعة التحميل', termEn: 'Loading Dose (LD)' },
    ],
    definition:
      'حجم التوزيع الظاهري (Vd) هو معامل حركي افتراضي يربط كمية الدواء الكلية الموجودة في الجسم بتركيزه المقاس في البلازما (C0): Vd = Amount of Drug / Plasma Concentration.',
    mechanism: '',
    detailedContent:
      '<p>لا يمثل Vd حجماً تشريحياً حقيقياً دائماً، بل يعكس أين يتركّز الدواء:</p><ul><li><strong>Vd منخفض (~3–5 لتر في 70 كغ):</strong> الدواء محصور في الحيز الوعائي بسبب كبر حجمه (مثل Heparin) أو ارتباطه القوي ببروتينات البلازما (مثل Warfarin).</li><li><strong>Vd متوسط (~12–16 لتر):</strong> يتوزع في السائل خارج الخلوي (مثل Aminoglycosides الذائبة بالماء).</li><li><strong>Vd قريب من ماء الجسم الكلي (~42 لتر):</strong> يتوزع عبر جميع الأنسجة (مثل Ethanol).</li><li><strong>Vd مرتفع جداً (&gt; 100 لتر):</strong> يتراكم بكثافة داخل الأنسجة أو الدهون (مثل Chloroquine وDigoxin وAmiodarone) فيكون تركيزه البلازمي ضئيلاً جداً.</li></ul><p><strong>العلاقة بجرعة التحميل:</strong> تُحسب جرعة التحميل الأولية من حجم التوزيع: <code>Loading Dose = (Target Cp × Vd) / F</code>.</p>',
    keyPoints: [
      'ارتفاع Vd يعني خروج الدواء من الدم وتوزعه الواسع بالأنسجة (وصعوبة إزالته بالغسيل الكلوي).',
      'حجم التوزيع Vd هو المحدد الرئيسي لحساب جرعة التحميل (Loading Dose).',
    ],
    warnings: [
      'الأدوية ذات Vd الكبير جداً مثل Digoxin لا يمكن إزالتها بفعالية عبر الديلزة الدموية (Hemodialysis) عند التسمم.',
    ],
    clinicalExamples:
      'جرعة التحميل لدواء Vancomycin أو Amiodarone تعتمد على Vd لملء حيز التوزيع بسرعة والوصول إلى التركيز العلاجي المستهدف دون انتظار 4–5 أنصاف عمر.',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-distribution', 'gp-top-halflife', 'gp-top-steady'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-clearance',
    sectionId: 'gp-sec-pk',
    titleAr: 'التصفية الدوائية',
    titleEn: 'Clearance',
    order: 7,
    englishTerms: [
      { id: 't-cl-1', termAr: 'التصفية الكلية', termEn: 'Total Clearance (CL)' },
      { id: 't-cl-2', termAr: 'جرعة المداومة', termEn: 'Maintenance Dose (MD)' },
    ],
    definition:
      'التصفية الدوائية (Clearance - CL) هي حجم البلازما الذي يتم تنقيته تماماً من الدواء في وحدة الزمن (مثل مل/دقيقة أو لتر/ساعة)، وتمثل مجموع التصفية الكبدية والكلوية وغيرها.',
    mechanism:
      'المعادلات الجوهرية:\n• CL total = CL renal + CL hepatic + CL other\n• جرعة المداومة (Maintenance Dose) = (Css target × CL × τ) / F',
    detailedContent:
      '<p>التصفية في الحرائك من الدرجة الأولى قيمة ثابتة لا تتغير بتغير التركيز طالما بقيت الإنزيمات ومجاري الإطراح غير مشبعة.</p><p>بينما يحدد <strong>Vd</strong> جرعة التحميل، فإن <strong>التصفية (CL)</strong> هي التي تحدد <strong>جرعة المداومة (Maintenance Dose)</strong> والزمن اللازم للوصول لحالة الثبات.</p><p>في القصور الكلوي أو الكبدي، تنخفض CL، لذلك نحتاج إلى خفض جرعة المداومة أو إطالة الفاصل الزمني بين الجرعات لمنع التراكم السمي، بينما تبقى جرعة التحميل غالباً كما هي.</p>',
    keyPoints: [
      'التصفية (CL) هي المحدد المباشر لجرعة المداومة (Maintenance Dose).',
      'انخفاض CL بنسبة 50% يتطلب تقليل معدل المداومة اليومية للنصف للحفاظ على نفس تركيز حالة الثبات.',
    ],
    warnings: [
      'تعديل الجرعة لمرضى الفشل الكلوي يجب أن يستند إلى تصفية الكرياتينين (CrCl / eGFR) وليس مستوى الكرياتينين المصلي وحده لدى كبار السن.',
    ],
    clinicalExamples:
      'عند إعطاء Gentamicin لمريض مصاب بقصور كلوي، نُبقي جرعة التحميل الأولى كافية للوصول للتركيز العلاجي، ثم نُباعد أو نخفض جرعات المداومة بناءً على انخفاض CL الكلوية.',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-excretion', 'gp-top-halflife', 'gp-top-steady', 'gp-top-vd'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-halflife',
    sectionId: 'gp-sec-pk',
    titleAr: 'نصف العمر',
    titleEn: 'Half-life (t1/2)',
    order: 8,
    englishTerms: [
      { id: 't-hl-1', termAr: 'نصف العمر البيولوجي', termEn: 'Elimination Half-life (t1/2)' },
    ],
    definition:
      'نصف العمر (t1/2) هو الزمن اللازم لانخفاض تركيز الدواء في البلازما إلى النصف (50%) بعد إتمام مرحلة التوزيع.',
    mechanism:
      'في حركية الدرجة الأولى، يرتبط نصف العمر طردياً بحجم التوزيع وعكسياً بالتصفية:\nt1/2 = (0.693 × Vd) / CL',
    detailedContent:
      '<p>يساعد معرفة نصف العمر الصيدلي والطبيب في ثلاثة قرارات عملية حاسمة:</p><ol><li>الزمن اللازم للوصول إلى حالة الثبات عند البدء بالمداومة (~4 إلى 5 أنصاف عمر).</li><li>الزمن اللازم لتنظيف الجسم من الدواء عند إيقافه (~4 إلى 5 أنصاف عمر يزول خلالها &gt;94–97% من الدواء).</li><li>تحديد الفترات الفاصلة بين الجرعات للحفاظ على التركيز ضمن النافذة العلاجية.</li></ol><p>بعض الأدوية لها نصف عمر قصير جداً في البلازما لكن تأثيرها البيولوجي يدوم طويلاً لأنها ترتبط بصورة غير عكوسة بالإنزيم أو المستقبل (مثل Omeprazole وAspirin على الصفائح الدموية).</p>',
    keyPoints: [
      'يعتمد t1/2 على كل من Vd وCL: تزداد قيمته إذا ارتفع Vd أو انخفضت CL.',
      'بعد 1، 2، 3، 4، 5 أنصاف عمر يتبقى: 50%، 25%، 12.5%، 6.25%، 3.12% من الدواء.',
      'قاعدة ذهبية: 4–5 أنصاف عمر تساوي زمن بلوغ حالة الثبات وزمن الطرح شبه الكامل.',
    ],
    warnings: [
      'في التسمم الدوائي بالأدوية ذات حركية الدرجة الصفرية (مثل Phenytoin بتركيز عالٍ)، لا يكون t1/2 ثابتاً بل يطول مع ارتفاع التركيز.',
    ],
    clinicalExamples:
      'دواء Amiodarone يملك نصف عمر قد يصل إلى أسابيع (25–60 يوماً) بسبب Vd الهائل، لذا تستمر تداخلاته الدوائية كالوارفارين لأشهر بعد إيقافه.',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-vd', 'gp-top-clearance', 'gp-top-steady', 'gp-top-kinetics'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-steady',
    sectionId: 'gp-sec-pk',
    titleAr: 'حالة الثبات',
    titleEn: 'Steady-state Concentration (Css)',
    order: 9,
    englishTerms: [
      { id: 't-ss-1', termAr: 'تركيز حالة الثبات', termEn: 'Steady-state Concentration (Css)' },
    ],
    definition:
      'حالة الثبات (Steady State) هي الحالة الحركية التي يتساوى فيها معدل دخول الدواء إلى الجسم (معدل الإعطاء) مع معدل إطراحه من الجسم، فيتأرجح تركيز الدواء في البلازما بثبات بين قمة وقاع ثابتين.',
    mechanism: '',
    detailedContent:
      '<p>عند إعطاء جرعات متكررة منتظمة أو تسريب وريدي مستمر لدواء يتبع حركية الدرجة الأولى:</p><ul><li>يتحقق <strong>50%</strong> من حالة الثبات بعد نصف عمر واحد، و<strong>75%</strong> بعد نصفي عمر، و<strong>90%</strong> بعد 3.3 نصف عمر، ويُعد الدواء قد بلغ حالة الثبات عملياً (<strong>94–97%</strong>) بعد <strong>4 إلى 5 أنصاف عمر (t1/2)</strong>.</li><li>الزمن اللازم لبلوغ Css يعتمد <em>حصراً على نصف العمر (t1/2)</em> ولا يتأثر بمقدار الجرعة (مضاعفة الجرعة ترفع قيمة التركيز في حالة الثبات للضعف لكنها لا تسرّع وقت بلوغها).</li><li>لتجاوز الانتظار الطويل للأدوية ذات نصف العمر الطويل، نبدأ بـ <strong>جرعة تحميل (Loading Dose)</strong>.</li></ul>',
    keyPoints: [
      'يتساوى معدل الإدخال = معدل الإطراح عند حالة الثبات.',
      'يحتاج بلوغ حالة الثبات إلى 4–5 t1/2 بغض النظر عن حجم الجرعة.',
      'سحب عينات مراقبة الأدوية العلاجية (TDM) للأدوية مثل Vancomycin يجب أن يتم قرب حالة الثبات عادة.',
    ],
    warnings: [],
    clinicalExamples:
      'عند بدء علاج خمول الغدة الدرقية بـ Levothyroxine (نصف عمره ~7 أيام)، لا تتحقق حالة الثبات التامة قبل 4–5 أسابيع، ولذلك لا يُعاد فحص TSH لتعديل الجرعة إلا بعد 4–6 أسابيع.',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-halflife', 'gp-top-clearance', 'gp-top-vd'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-kinetics',
    sectionId: 'gp-sec-pk',
    titleAr: 'حركية الإطراح من الدرجة الأولى والدرجة الصفرية',
    titleEn: 'First-order & Zero-order Kinetics',
    order: 10,
    englishTerms: [
      { id: 't-kin-1', termAr: 'حركية الدرجة الأولى', termEn: 'First-order Kinetics' },
      { id: 't-kin-2', termAr: 'حركية الدرجة الصفرية', termEn: 'Zero-order Kinetics (Saturation)' },
    ],
    definition:
      'تصف معادلات الحركية كيف يتغير معدل التخلص من الدواء مع تغير تركيزه في البلازما: فإما أن يُطرح بنسبة ثابتة من الموجود (الدرجة الأولى - خطية)، أو بكمية ثابتة لكل ساعة بسبب تشبع الإنزيمات (الدرجة الصفرية - غير خطية).',
    mechanism: '',
    detailedContent:
      '<p>تسير الغالبية العظمى من الأدوية بالجرعات العلاجية وفق <strong>حركية الدرجة الأولى (First-order)</strong> حيث توجد وفرة في الإنزيمات والناقلات، فيتناسب معدل الإطراح طردياً مع تركيز الدواء ويكون نصف العمر (t1/2) ثابتاً.</p><p>أما في <strong>حركية الدرجة الصفرية (Zero-order)</strong> فتتشبع الإنزيمات المستقلبة، لذا يُستقلب قدر ثابت من الدواء في وحدة الزمن (مثلاً X ملغ/ساعة) مهما زاد التركيز، ما يؤدي إلى ارتفاع مفاجئ وغير متناسب في تركيز البلازما عند أي زيادة صغيرة بالجرعة.</p><p><strong>أشهر أمثلة الدرجة الصفرية ("PEA"):</strong> Phenytoin (عند الجرعات الأعلى من المعتاد)، Ethanol، Aspirin (بالتراكيز السامة العالية).</p>',
    keyPoints: [
      'الدرجة الأولى: نسبة مئوية ثابتة تُطرح/ساعة، نصف العمر ثابت، التغير في الجرعة يغير التركيز طردياً وبانتظام.',
      'الدرجة الصفرية: كمية ثابتة تُطرح/ساعة (تشبع الإنزيمات)، نصف العمر غير ثابت، خطر سمية مفاجئ عند رفع الجرعة.',
    ],
    warnings: [
      'زيادة جرعة Phenytoin من 300 ملغ إلى 400 ملغ يومياً قد تضاعف تركيزه بالدم وتسبب تسمماً مخيخياً لأن إنزيماته وصلت لمرحلة التشبع.',
    ],
    clinicalExamples:
      'إيثانول الكحول (Ethanol) يُستقلب بسرعة ثابتة تقارب 7–10 جم/ساعة لدى البالغ العادي بغض النظر عن الكمية المتناولة، وهذه حركية درجة صفرية كلاسيكية.',
    comparisonTables: [
      {
        id: 'tbl-kinetics',
        title: 'مقارنة بين حركية الدرجة الأولى والدرجة الصفرية',
        headers: ['المعيار', 'الدرجة الأولى (First-order)', 'الدرجة الصفرية (Zero-order)'],
        rows: [
          ['معدل الإطراح', 'يتناسب طردياً مع تركيز الدواء (نسبة ثابتة/ساعة)', 'ثابت المقدار بغض النظر عن التركيز (ملغ/ساعة)'],
          ['نصف العمر (t1/2) والتصفية (CL)', 'ثابتان ومستقلان عن الجرعة', 'يتغيران مع الجرعة (يزيد t1/2 وتنخفض CL بزيادة الجرعة)'],
          ['منحنى التركيز-الزمن', 'أسي (خطي عند أخذ اللوغاريتم)', 'خطي مباشر'],
          ['أمثلة كلاسيكية', 'معظم الأدوية بالجرعات العلاجية', 'Ethanol، Phenytoin، Aspirin بجرعات عالية'],
        ],
      },
    ],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-halflife', 'gp-top-clearance', 'gp-top-metabolism'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },

  // =========================================================
  // 3. الديناميكا الدوائية (Pharmacodynamics)
  // =========================================================
  {
    id: 'gp-top-moa',
    sectionId: 'gp-sec-pd',
    titleAr: 'آلية عمل الأدوية',
    titleEn: 'Mechanisms of Drug Action',
    order: 0,
    englishTerms: [
      { id: 't-moa-1', termAr: 'الأهداف الجزيئية', termEn: 'Molecular Drug Targets' },
      { id: 't-moa-2', termAr: 'آلية غير مستقبلية', termEn: 'Non-receptor Mediated Action' },
    ],
    definition:
      'تُحدث الأدوية تأثيراتها العلاجية عبر تعديل وظائف جزيئات حيوية قائمة في الجسم (ولا تخلق وظائف جديدة كلياً)، إما بالارتباط بمستقبلات أو عبر أهداف غير مستقبلية.',
    mechanism: '',
    detailedContent:
      '<h3>الأهداف الأربعة الرئيسية للأدوية</h3><ol><li><strong>المستقبلات الخلوية (Receptors):</strong> البروتينات المستجيبة للهرمونات والنواقل العصبية.</li><li><strong>القنوات الأيونية (Ion Channels):</strong> حجب مباشر مثل Lidocaine على قنوات الصوديوم، أو تعديل ترددي مثل Benzodiazepines على قناة الكلور.</li><li><strong>الإنزيمات (Enzymes):</strong> تثبيط عكوس مثل Statins أو غير عكوس مثل Aspirin على COX.</li><li><strong>بروتينات النقل (Transporters):</strong> مثل تثبيط مضخة البروتون بـ Omeprazole أو مثبطات استرداد السيروتونين (SSRIs).</li></ol><h3>آليات فيزيائية وكيميائية غير بروتينية</h3><ul><li><strong>تفاعلات حمض-قاعدة:</strong> مضادات الحموضة (Mg(OH)2).</li><li><strong>تأثير أسموزي:</strong> Mannitol وLactulose.</li><li><strong>التمخلب (Chelation):</strong> Deferoxamine للحديد وEDTA للمعادن الثقيلة.</li></ul>',
    keyPoints: [
      'معظم الأدوية تعمل عبر 4 أهداف بروتينية رئيسية: المستقبلات، القنوات الأيونية، الإنزيمات، والنواقل.',
      'بعض الأدوية تعمل بآليات فيزيائية أو كيميائية مباشرة بدون مستقبلات (مثل مضادات الحموضة والمانيتول).',
    ],
    warnings: [],
    clinicalExamples:
      'أدوية مثبطات مضخة البروتون (Omeprazole) تثبط ناقل H+/K+ ATPase بشكل تساهمي غير عكوس مما يوفر كبحاً حمضياً طوال اليوم رغم قصر عمرها البلازمي.',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-receptors', 'gp-top-agonists', 'gp-top-antagonists'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-receptors',
    sectionId: 'gp-sec-pd',
    titleAr: 'المستقبلات الدوائية',
    titleEn: 'Drug Receptors',
    order: 1,
    englishTerms: [
      { id: 't-rec-1', termAr: 'عائلات المستقبلات الأربع', termEn: 'Four Receptor Superfamilies' },
      { id: 't-rec-2', termAr: 'تنظيم صعودي وهبوطي', termEn: 'Up-regulation & Down-regulation' },
    ],
    definition:
      'المستقبل الدوائي هو جزيء حيوي كبير (بروتين غالباً) يتعرف بشكل انتقائي على الدواء أو الناقل الداخلي (Ligand) وينقل إشارة كيميائية حيوية إلى داخل الخلية لإحداث الاستجابة.',
    mechanism: '',
    detailedContent:
      '<h3>العائلات الأربع الكبرى للمستقبلات</h3><ol><li><strong>قنوات أيونية مبوبة بالربيطة (Ligand-gated Ion Channels):</strong> استجابة خلال ملي ثانية (مثل مستقبلات النيكوتين ACh وGABA-A).</li><li><strong>مستقبلات مقترنة ببروتين G (GPCRs):</strong> عبر المرسال الثاني cAMP أو IP3/DAG خلال ثوانٍ (مثل مستقبلات المسكارين والأدرينالين).</li><li><strong>مستقبلات مرتبطة بإنزيمات / كيناز التيروسين (Tyrosine Kinase):</strong> خلال دقائق إلى ساعات (مثل مستقبلات الأنسولين وعوامل النمو).</li><li><strong>مستقبلات داخل خلوية / نووية (Intracellular / Nuclear Receptors):</strong> تنظم نسخ الجينات خلال ساعات إلى أيام (مثل الكورتيزول، هرمون الدرق، وفيتامين D).</li></ol>',
    keyPoints: [
      'الترتيب من الأسرع للأبطأ: قنوات أيونية (ملي ثانية) → GPCR (ثوانٍ) → إنزيمية/كيناز (دقائق-ساعات) → نووية (ساعات-أيام).',
      'التعرض المزمن لناهد قد يسبب تراجع عدد المستقبلات وحساسيتها (Down-regulation / Desensitization).',
      'الحجب المزمن بمضاد قد يسبب زيادة عدد المستقبلات وحساسيتها (Up-regulation / Supersensitivity).',
    ],
    warnings: [
      'الإيقاف المفاجئ لحاصرات بيتا (مثل Propranolol) بعد استخدام طويل قد يؤدي لذروة خطيرة في ضغط الدم أو ذبحة قلبية بسبب Up-regulation للمستقبلات.',
    ],
    clinicalExamples:
      'تأثير الكورتيكوستيرويدات المضاد للالتهاب يحتاج ساعات ليظهر لأنه يعمل عبر مستقبلات نووية تعدّل تعبير الجينات وتخليق البروتينات.',
    comparisonTables: [
      {
        id: 'tbl-receptors-4',
        title: 'تصنيف عائلات المستقبلات الدوائية حسب السرعة وآلية الإشارة',
        headers: ['العائلة', 'الموقع', 'آلية نقل الإشارة', 'سرعة التأثير', 'أمثلة'],
        rows: [
          ['قنوات أيونية مبوبة بالربيطة', 'الغشاء البلازمي', 'تدفق مباشر للأيونات (Na+, K+, Ca2+, Cl-)', 'ملي ثانية', 'Nicotinic ACh, GABA-A'],
          ['مستقبلات GPCRs', 'الغشاء البلازمي', 'بروتينات G والمرسال الثاني (cAMP, IP3)', 'ثوانٍ', 'Muscarinic, Adrenergic'],
          ['مرتبطة بكيناز (RTK)', 'الغشاء البلازمي', 'فسفرة التيروسين وتنشيط الجينات', 'دقائق إلى ساعات', 'Insulin, Growth Factors'],
          ['مستقبلات داخل خلوية', 'السيتوبلازم / النواة', 'الارتباط بالحمض النووي وتنظيم النسخ', 'ساعات إلى أيام', 'Steroids, Thyroid hormone'],
        ],
      },
    ],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-moa', 'gp-top-gpcr', 'gp-top-agonists'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-agonists',
    sectionId: 'gp-sec-pd',
    titleAr: 'النواهض',
    titleEn: 'Agonists',
    order: 2,
    englishTerms: [
      { id: 't-ag-1', termAr: 'الناهض الكامل', termEn: 'Full Agonist' },
      { id: 't-ag-2', termAr: 'الناهض العكسي', termEn: 'Inverse Agonist' },
      { id: 't-ag-3', termAr: 'النشاط الداخلي', termEn: 'Intrinsic Activity / Efficacy' },
    ],
    definition:
      'الناهض (Agonist) هو جزيء يرتبط بالمستقبل الدوائي ويمتلك كلاً من الألفة (Affinity) والفعالية الذاتية (Intrinsic Activity / Efficacy)، فينشّط المستقبل ليُحدث استجابة بيولوجية محاكية للوسيط الطبيعي.',
    mechanism: '',
    detailedContent:
      '<ul><li><strong>الناهض الكامل (Full Agonist):</strong> يمتلك نشاطاً داخلياً يساوي 1 (Efficacy = 100%)، أي يستطيع توليد الاستجابة القصوى الممكنة للمستقبل (مثل Salbutamol على β2 أو Morphine على μ).</li><li><strong>الناهض العكسي (Inverse Agonist):</strong> يرتبط بمستقبلات تمتلك نشاطاً قاعدياً تلقائياً (Constitutive Activity) فيثبتها في الحالة غير النشطة ويهبط بالنشاط إلى ما دون الخط القاعدي (مثل بعض مضادات الهيستامين H1 وBeta-carbolines).</li></ul>',
    keyPoints: [
      'الناهض = ألفة (Affinity) + فعالية ذاتية (Efficacy > 0).',
      'أدوية كثيرة ذات فعالية قصوى كاملة حتى بدون إشغال 100% من المستقبلات بفضل "المستقبلات الاحتياطية (Spare Receptors)".',
    ],
    warnings: [],
    clinicalExamples:
      'دواء Epinephrine يعمل كناهض قوي لمستقبلات α وβ فينقذ الحياة في صدمة الحساسية المفرطة (Anaphylaxis).',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-antagonists', 'gp-top-partial', 'gp-top-doseresponse'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-antagonists',
    sectionId: 'gp-sec-pd',
    titleAr: 'المضادات',
    titleEn: 'Antagonists',
    order: 3,
    englishTerms: [
      { id: 't-ant-1', termAr: 'مضاد تنافسي', termEn: 'Competitive Antagonist' },
      { id: 't-ant-2', termAr: 'مضاد غير تنافسي', termEn: 'Non-competitive / Irreversible Antagonist' },
      { id: 't-ant-3', termAr: 'مضاد فسيولوجي / كيميائي', termEn: 'Physiologic / Chemical Antagonist' },
    ],
    definition:
      'المضاد (Antagonist) هو جزيء يرتبط بالمستقبل الدوائي بألفة (Affinity) واضحة ولكن دون فعالية ذاتية (Intrinsic Activity = 0)، فيمنع أو يعاكس ارتباط الناهض وتنشيطه للمستقبل.',
    mechanism: '',
    detailedContent:
      '<ul><li><strong>المضاد التنافسي العكوس (Competitive Antagonist):</strong> يتنافس مع الناهض على نفس موقع الارتباط. يمكن التغلب عليه برفع تركيز الناهض؛ لذا فهو <strong>يزيد EC50 (يُزيح المنحنى لليمين - يقلل الفعالية الظاهرية Potency)</strong> لكنه <strong>يُبقي Emax ثابتة</strong> (مثل Naloxone مقابل Morphine، وAtropine مقابل Acetylcholine).</li><li><strong>المضاد غير التنافسي / غير العكوس (Non-competitive / Irreversible):</strong> يرتبط تساهمياً أو بموقع تفارغي (Allosteric Site) فيخرج المستقبلات عن العمل؛ <strong>يُخفض Emax</strong> ولا يمكن التغلب عليه برفع جرعة الناهض (مثل Phenoxybenzamine على مستقبلات α).</li><li><strong>المضاد الكيميائي:</strong> يرتبط مباشرة بالدواء كيميائياً ويعطله (مثل Protamine sulfate مع Heparin).</li><li><strong>المضاد الفسيولوجي:</strong> يعملان على مستقبلين مختلفين بتأثيرين متعاكسين (مثل Epinephrine وHistamine على القصبات).</li></ul>',
    keyPoints: [
      'المضاد التنافسي يزيح منحنى الناهض لليمين (↑ EC50) مع بقاء Emax كاملة.',
      'المضاد غير التنافسي يخفض السقف العلاجي (↓ Emax) وعادة ما يترك EC50 ثابتة.',
    ],
    warnings: [
      'إذا ارتبط مضاد غير عكوس بالمستقبل، يتوقف تعافي الاستجابة على تصنيع الجسم لمستقبلات جديدة (قد يستغرق أياماً مثل صفيحات الأسبرين).',
    ],
    clinicalExamples:
      'حقن Flumazenil يُعاكس تنافسياً تسمم البنزوديازيبينات على مستقبلات GABA-A، وNaloxone يعاكس تنافسياً الجرعة الزائدة من الأفيونات.',
    comparisonTables: [
      {
        id: 'tbl-antagonists',
        title: 'أثر المضاد التنافسي مقابل غير التنافسي على منحنى الجرعة والاستجابة',
        headers: ['المعيار', 'مضاد تنافسي (Competitive)', 'مضاد غير تنافسي (Non-competitive)'],
        rows: [
          ['موقع الارتباط', 'نفس موقع الناهض (عكوس)', 'تساهمي بالنشط أو بموقع تفارغي (Allosteric)'],
          ['التأثير على Emax', 'لا يتغير (تبقى الاستجابة القصوى ممكنة)', 'ينخفض (↓ Emax)'],
          ['التأثير على EC50', 'يزداد (يزاح المنحنى لليمين)', 'يبقى غالباً دون تغيير'],
          ['التغلب برفع الناهض', 'نعم، ممكن', 'لا يمكن التغلب عليه كلياً'],
        ],
      },
    ],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-agonists', 'gp-top-partial', 'gp-top-doseresponse'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-partial',
    sectionId: 'gp-sec-pd',
    titleAr: 'النواهض الجزئية',
    titleEn: 'Partial Agonists',
    order: 4,
    englishTerms: [
      { id: 't-pa-1', termAr: 'الناهض الجزئي', termEn: 'Partial Agonist' },
    ],
    definition:
      'الناهض الجزئي (Partial Agonist) هو دواء يمتلك ألفة للمستقبل وفعالية ذاتية متوسطة (&lt; 1)، لذلك ينتج استجابة قصوى (Emax) أقل من استجابة الناهض الكامل حتى عند إشغال 100% من المستقبلات.',
    mechanism: '',
    detailedContent:
      '<p>يمتلك الناهض الجزئي سلوكاً مزدوجاً فريداً:</p><ul><li><strong>عند إعطائه منفرداً:</strong> يعمل كناهض يولّد استجابة علاجية معتدلة ذات سقف أمان أعلى (مثل Buprenorphine الذي يسبب تثبيطاً تنفسياً أضعف سقفاً من المورفين).</li><li><strong>عند إعطائه بوجود ناهض كامل بتركيز عالٍ:</strong> ينافس الناهض الكامل على المستقبلات فيُخفض الاستجابة الكلية ويعمل عملياً كمضاد (Functional Antagonist).</li></ul>',
    keyPoints: [
      'Emax للناهض الجزئي أقل من Emax للناهض الكامل مهما زادت الجرعة.',
      'أمثلة معروفة: Buprenorphine (على مستقبلات μ الأفيونية)، Varenicline (على النيكوتين)، Pindolol، Aripiprazole.',
    ],
    warnings: [
      'إعطاء ناهض جزئي مثل Buprenorphine لمريض يعتمد حالياً على جرعة عالية من ناهض كامل (مثل Morphine أو Heroin) قد يحفز أعراض انسحاب حادة!',
    ],
    clinicalExamples:
      'يُستخدم Varenicline كناهض جزئي لمستقبلات النيكوتين α4β2 للمساعدة في الإقلاع عن التدخين لأنه يخفف أعراض الانسحاب وفي الوقت ذاته يقلل متعة النيكوتين عند التدخين.',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-agonists', 'gp-top-antagonists', 'gp-top-doseresponse'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-doseresponse',
    sectionId: 'gp-sec-pd',
    titleAr: 'العلاقة بين الجرعة والاستجابة',
    titleEn: 'Dose-Response Relationship',
    order: 5,
    englishTerms: [
      { id: 't-dr-1', termAr: 'الشدة / الكمون', termEn: 'Potency (EC50)' },
      { id: 't-dr-2', termAr: 'الفاعلية القصوى', termEn: 'Efficacy (Emax)' },
      { id: 't-dr-3', termAr: 'المنحنى المتدرج مقابل الكمي', termEn: 'Graded vs Quantal Curve' },
    ],
    definition:
      'توضح العلاقة بين الجرعة (أو التركيز) وحجم الاستجابة الناتجة، وتُفرق سريرياً بين مفهوم القوة/الشدة (Potency - كم نحتاج ملغ) ومفهوم الفاعلية القصوى (Efficacy - ما أقصى تأثير ممكن).',
    mechanism: '',
    detailedContent:
      '<ul><li><strong>الفاعلية القصوى (Efficacy / Emax):</strong> أقصى تأثير علاجي يستطيع الدواء تحقيقه (ارتفاع قمة المنحنى)، وهي الأهم سريرياً (مثلاً Furosemide أكثر فاعلية من Hydrochlorothiazide في إدرار البول مهما زيدت جرعة الأخير).</li><li><strong>الشدة أو القوة (Potency / EC50 أو ED50):</strong> التركيز أو الجرعة المطلوبة لإحداث 50% من الاستجابة القصوى؛ كلما انخفض EC50 (اقترب المنحنى لليسار) كان الدواء أكثر شدة (More Potent) ولا يعني بالضرورة أنه أكثر فاعلية.</li><li><strong>المنحنى المتدرج (Graded):</strong> يقيس تدرج استجابة فرد واحد أو نسيج بتصاعد الجرعة.</li><li><strong>المنحنى الكمي (Quantal):</strong> يقيس نسبة السكان (%) الذين حققوا استجابة محددة (نوم، شفاء، سمية) لحساب ED50 وTD50 والمؤشر العلاجي TI.</li></ul>',
    keyPoints: [
      'سريرياً: الفاعلية القصوى (Efficacy) أهم من القوة الوزنية (Potency).',
      'المنحنى الأقرب إلى اليسار يملك EC50 أصغر أي Potency أعلى.',
      'المنحنى الأعلى قمةً يملك Emax أكبر أي Efficacy أعلى.',
    ],
    warnings: [],
    clinicalExamples:
      'Fentanyl أكثر شدة (Potent) من Morphine بـ ~100 مرة (جرعته بالميكروغرام)، لكن كلاهما ناهض كامل يحقق نفس الفاعلية التسكنية القصوى تقريباً في الألم الحاد.',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-agonists', 'gp-top-antagonists', 'gp-top-partial', 'gp-top-terms'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-synergism',
    sectionId: 'gp-sec-pd',
    titleAr: 'التآثرات الدوائية',
    titleEn: 'Drug Interactions & Synergism',
    order: 6,
    englishTerms: [
      { id: 't-syn-1', termAr: 'الجمع الدوائي', termEn: 'Additive Effect (1+1=2)' },
      { id: 't-syn-2', termAr: 'التآزر الدوائي', termEn: 'Synergism (1+1>2)' },
      { id: 't-syn-3', termAr: 'التعزيز', termEn: 'Potentiation (0+1>1)' },
    ],
    definition:
      'التآثرات أو التفاعلات الديناميكية المشتركة بين الأدوية عند إعطائها معاً، حيث ينتج إما أثر جمعي (Additive) أو تآزر يفوق مجموع الجزأين (Synergistic) أو تقوية غير مباشرة (Potentiation) أو تضاد.',
    mechanism: '',
    detailedContent:
      '<ul><li><strong>الأثر الجمعي (Summation / Additive):</strong> التأثير الكلي يساوي مجموع تأثيري الدواءين منفردين (مثل أسبرين + أسيتامينوفين في تسكين الألم، أو دواءين خافضين للضغط).</li><li><strong>التآزر (Synergism):</strong> التأثير الكلي أكبر بوضوح من مجموع التأثيرين الفرديين (مثل Sulfamethoxazole + Trimethoprim اللذين يثبطان خطوتين متتاليتين في تصنيع الفولات البكتيري).</li><li><strong>التقوية (Potentiation):</strong> دواء عديم الفعالية الذاتية في هدف معين يضاعف تأثير دواء آخر (مثل Clavulanic acid الذي يثبط بيتا-لاكتاماز ليحمي Amoxicillin، أو Carbidopa مع Levodopa).</li></ul>',
    keyPoints: [
      'Sulfamethoxazole + Trimethoprim مثال نموذجي على التآزر المبيد للبكتيريا.',
      'Amoxicillin + Clavulanate وLevodopa + Carbidopa أمثلة على التعزيز (Potentiation).',
    ],
    warnings: [
      'التآزر غير المرغوب (مثل جمع الكحول + البنزوديازيبينات أو الأفيونات) يضاعف خطر التثبيط التنفسي القاتل.',
    ],
    clinicalExamples:
      'مشاركة Levodopa مع Carbidopa تمنع تفكك Levodopa المحيطي وتسمح بوصول نسبة أكبر بكثير للدماغ رغم أن Carbidopa لا يعبر الحاجز الدموي الدماغي.',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-antagonists', 'gp-top-interactions'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-tolerance',
    sectionId: 'gp-sec-pd',
    titleAr: 'التحمل والاعتماد الدوائي',
    titleEn: 'Tolerance & Drug Dependence',
    order: 7,
    englishTerms: [
      { id: 't-tol-1', termAr: 'التحمل الدوائي', termEn: 'Tolerance' },
      { id: 't-tol-2', termAr: 'الاعتياد السريع', termEn: 'Tachyphylaxis' },
      { id: 't-tol-3', termAr: 'الاعتماد الجسدي والنفسي', termEn: 'Physical & Psychological Dependence' },
    ],
    definition:
      'التحمل الدوائي (Tolerance) هو تناقص تدريجي في الاستجابة لنفس جرعة الدواء مع الاستعمال المتكرر ما يتطلب زيادة الجرعة للحصول على نفس الأثر. أما الاعتماد (Dependence) فهو تكيّف الجسم أو النفس بحيث يؤدي وقف الدواء إلى متلازمة انسحاب.',
    mechanism: '',
    detailedContent:
      '<ul><li><strong>أنواع التحمل:</strong><ul><li><em>التحمل الديناميكي (Pharmacodynamic):</em> بسبب تراجع عدد المستقبلات (Down-regulation) أو فك اقترانها (كما في الأفيونات وموسعات الشعب β2).</li><li><em>التحمل الحركي (Pharmacokinetic):</em> زيادة سرعة تكسير الدواء بتحريض الإنزيمات الكبدية (مثل Carbamazepine أو Barbiturates).</li><li><em>التحمل السريع (Tachyphylaxis):</em> تلاشي الاستجابة بسرعة شديدة خلال ساعات أو جرعات قليلة بسبب نفاد الوسيط الداخلي أو انخفاض المستقبلات (مثل النترات العضوية بدون فترة خالية، ومضادات الاحتقان الموضعية الأنفية مثل Oxymetazoline).</li></ul></li><li><strong>الاعتماد الجسدي والانسحاب (Withdrawal):</strong> ظهور أعراض جسدية معاكسة لفعل الدواء عند إيقافه فجأة (مثل الإثارة والتعرق وارتفاع الضغط عند وقف الأفيونات أو الكحول أو الباكلوفين).</li></ul>',
    keyPoints: [
      'يحتاج Nitroglycerin إلى فترة خالية من النترات (Nitrate-free interval) يومياً (8–12 ساعة) لمنع التحمل السريع.',
      'بخاخات الأنف المزيلة للاحتقان (Oxymetazoline) تسبب احتقاناً ارتدادياً (Rhinitis Medicamentosa) إذا تجاوزت 3–5 أيام.',
    ],
    warnings: [
      'لا يختفي خطر التثبيط التنفسي مع الأفيونات بنفس سرعة تحمل التسكين، لذا فإن رفع الجرعة العشوائي خطير.',
    ],
    clinicalExamples:
      'المريض الذي يتعاطى المورفين لأسابيع تتطور لديه استجابة تحمّل للتسكين والنشوة بسرعة، لكن التضييق الحدقي (Miosis) والإمساك يظلان دون تحمّل ملحوظ.',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-receptors', 'gp-top-resistance'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },

  // =========================================================
  // 4. المستقبلات والجهاز العصبي الذاتي (ANS & Receptors)
  // =========================================================
  {
    id: 'gp-top-muscarinic',
    sectionId: 'gp-sec-ans',
    titleAr: 'مستقبلات المسكارين',
    titleEn: 'Muscarinic Receptors',
    order: 0,
    englishTerms: [
      { id: 't-mus-1', termAr: 'الأسيتيل كولين', termEn: 'Acetylcholine (ACh)' },
      { id: 't-mus-2', termAr: 'مقلدات نظير الودي', termEn: 'Parasympathomimetics' },
    ],
    definition:
      'مستقبلات المسكارين (M1–M5) هي مستقبلات مقترنة ببروتين G (GPCRs) تستجيب للناقل العصبي Acetylcholine في نهاية الألياف بعد العقدية للجهاز نظير الودي وبعض مواقع الدماغ والغدد العرقية.',
    mechanism:
      '• M1، M3، M5 مقترنة بـ Gq (ترفع IP3/DAG وCa2+ داخل الخلية): تنبيه تقلص العضلات الملساء وإفراز الغدد.\n• M2، M4 مقترنة بـ Gi (تخفض cAMP وتفتح قنوات K+): تثبيط القلب (↓ HR و↓ AV conduction).',
    detailedContent:
      '<ul><li><strong>M1 (عصبية ومعدية):</strong> في الدماغ (الذاكرة والتعلم) والخلايا الجدارية في المعدة (تزيد إفراز الحمض).</li><li><strong>M2 (القلب):</strong> في العقدة الجيبية والأذينية البطينية؛ تبطئ نبض القلب وسرعة التوصيل (تأثير العصب المبهم).</li><li><strong>M3 (الغدد والعضلات الملساء والبطانة):</strong> تحفز إفراز اللعاب والدموع والإفرازات القصبية، تقبّض حدقة العين (Miosis) وتزيد التحدب للقريب، تقلص المثانة والأمعاء والشعب الهوائية، وتوسع الأوعية عبر تحرير NO من البطانة.</li></ul>',
    keyPoints: [
      'قاعدة الإشارة: M1, M3, M5 = Gq (مُنشّطة للإفراز والتقلص)؛ M2, M4 = Gi (مُثبطة للقلب).',
      'Atropine هو المضاد التنافسي النموذجي لجميع مستقبلات المسكارين.',
    ],
    warnings: [
      'تنبيه M3 يفاقم الربو والانسداد الرئوي المزمن لتضييق الشعب وزيادة المخاط؛ وتثبيطها بالأدوية المضادة للمسكارين يفاقم احتباس البول والزرق مغلق الزاوية.',
    ],
    clinicalExamples:
      'يُستخدم Pilocarpine (ناهض مسكاريني) لخفض ضغط العين في الجلوكوما وتخفيف جفاف الفم، بينما يُستخدم Ipratropium / Tiotropium (مضاد مسكاريني استنشاقي) لتوسيع القصبات.',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-nicotinic', 'gp-top-gpcr', 'gp-top-parasymp'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-nicotinic',
    sectionId: 'gp-sec-ans',
    titleAr: 'مستقبلات النيكوتين',
    titleEn: 'Nicotinic Receptors',
    order: 1,
    englishTerms: [
      { id: 't-nic-1', termAr: 'النيكوتين العصبي العقدي', termEn: 'Neuronal Nicotinic (Nn)' },
      { id: 't-nic-2', termAr: 'النيكوتين العضلي العصبي', termEn: 'Muscular Nicotinic (Nm)' },
    ],
    definition:
      'مستقبلات النيكوتين هي قنوات أيونية مبوبة بالربيطة (Ligand-gated Na+/K+ Channels) يستحثها Acetylcholine وتُحدث إزالة استقطاب فورية خلال ملي ثانية.',
    mechanism: '',
    detailedContent:
      '<h3>النوعان الفرعيان الرئيسيان</h3><ul><li><strong>مستقبلات Nn (العصبية / العقدية):</strong> تقع في جميع العقد الذاتية الودية ونظير الودية، وفي لب الغدة الكظرية (Adrenal Medulla) لتحرير الأدرينالين، وفي الجهاز العصبي المركزي.</li><li><strong>مستقبلات Nm (الوصل العصبي العضلي NMJ):</strong> تقع في الصفيحة الانتهائية للعضلات الهيكلية الإرادية، وتنبهها يؤدي لانقباض العضلة الهيكلية.</li></ul><p>تعمل أدوية <strong>مرخيات العضلات الهيكلية</strong> في التخدير على مستقبل Nm إما كحاصرات تنافسية غير مزيلة للاستقطاب (مثل Rocuronium وAtracurium) أو مزيلة للاستقطاب (مثل Succinylcholine).</p>',
    keyPoints: [
      'النيكوتينية قنوات أيونية (وليست GPCRs) لذا استجابتها فورية.',
      'Nn في كل العقد الذاتية + لب الكظر + الدماغ؛ Nm في العضلات الهيكلية فقط.',
    ],
    warnings: [
      'Succinylcholine يسبب إزالة استقطاب مستمرة قد ترفع البوتاسيوم بشدة في مرضى الحروق أو الإصابات العصبية العضلية.',
    ],
    clinicalExamples:
      'في الوهن العضلي الوبيل (Myasthenia Gravis) تهاجم الأجسام المضادة مستقبلات Nm، وتُعالج بمثبطات إنزيم الكولين إستراز مثل Pyridostigmine لزيادة ACh عند الصفيحة الحركية.',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-muscarinic', 'gp-top-receptors', 'gp-top-parasymp', 'gp-top-symp'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-alphabeta',
    sectionId: 'gp-sec-ans',
    titleAr: 'مستقبلات ألفا وبيتا',
    titleEn: 'Alpha & Beta Adrenergic Receptors',
    order: 2,
    englishTerms: [
      { id: 't-ab-1', termAr: 'مستقبلات ألفا 1 وألفا 2', termEn: 'Alpha-1 & Alpha-2 Receptors' },
      { id: 't-ab-2', termAr: 'مستقبلات بيتا 1 وبيتا 2 وبيتا 3', termEn: 'Beta-1, Beta-2 & Beta-3 Receptors' },
    ],
    definition:
      'المستقبلات الأدرينالية (Adrenoceptors) هي مستقبلات GPCR تستجيب للكاتيكولامينات (النورأدرينالين والأدرينالين) وتتحكم بفعالية الجهاز العصبي الودي في الأوعية الدموية والقلب والقصبات والأيض.',
    mechanism: '',
    detailedContent:
      '<ul><li><strong>α1 (Gq):</strong> تقبض الأوعية الدموية (↑ المقاومة المحيطية والضغط)، توسّع حدقة العين (Mydriasis بتقليص العضلة الموسعة)، وتقبّض عضلة عنق المثانة والبروستاتا.</li><li><strong>α2 (Gi):</strong> غالباً قبل المشبك (Presynaptic) في الدماغ والأطراف لتثبيط تحرير النورأدرينالين (تغذية راجعة سلبية ↓ الضغط مثل Clonidine وMethyldopa)، وتقلل تحرير الأنسولين.</li><li><strong>β1 (Gs):</strong> في القلب والكلية؛ تزيد معدل النبض (Chronotropy)، قوة الانقباض (Inotropy)، سرعة التوصيل (Dromotropy)، وإفراز الرينين من الكلية.</li><li><strong>β2 (Gs):</strong> توسّع القصبات الهوائية والأوعية المغذية للعضلات الهيكلية، ترخي الرحم، وتحفز تحلل الجليكوجين ودخول البوتاسيوم للخلايا.</li><li><strong>β3 (Gs):</strong> تحفز تحلل الدهون (Lipolysis) وتُرخي العضلة الدافعة للمثانة البولية (مثل Mirabegron).</li></ul>',
    keyPoints: [
      'ألفا 1 (Gq) = تضييق الأوعية ورفع الضغط واحتباس البول؛ حاصراتها (مثل Prazosin وTamsulosin) تُوسّع الأوعية وتُرخي البروستاتا.',
      'ألفا 2 (Gi) = فرملة تحرير النورأدرينالين.',
      'بيتا 1 (Gs) = تنبيه القلب وإفراز الرينين؛ بيتا 2 (Gs) = توسيع القصبات وإرخاء الرحم.',
    ],
    warnings: [
      'حاصرات بيتا غير الانتقائية (مثل Propranolol) تحجب β2 أيضاً فتُمنع في مرضى الربو الشديد وتخفي أعراض هبوط السكر كالخفقان.',
    ],
    clinicalExamples:
      'يُستخدم Salbutamol كناهض انتقائي لـ β2 لعلاج نوبة الربو الحادة بتوسيع القصبات دون تنبيه قوي لـ β1 القلبية مقارنة بالأدرينالين.',
    comparisonTables: [
      {
        id: 'tbl-adrenoceptors',
        title: 'ملخص المستقبلات الأدرينالية وبروتينات G والتأثيرات السريرية',
        headers: ['المستقبل', 'بروتين G', 'أهم المواقع والتأثيرات', 'أمثلة نواهض / مضادات'],
        rows: [
          ['α1', 'Gq (↑ IP3/Ca2+)', 'تضييق الأوعية، توسع الحدقة، تضييق معصرة المثانة', 'Phenylephrine / Tamsulosin'],
          ['α2', 'Gi (↓ cAMP)', 'تثبيط تحرير النورأدرينالين مركزياً، خفض الضغط', 'Clonidine, Methyldopa / Yohimbine'],
          ['β1', 'Gs (↑ cAMP)', 'زيادة نبض وقوة انقباض القلب، زيادة الرينين', 'Dobutamine / Metoprolol, Bisoprolol'],
          ['β2', 'Gs (↑ cAMP)', 'توسيع القصبات، إرخاء الرحم، إدخال K+ للخلايا', 'Salbutamol / Propranolol (غير انتقائي)'],
          ['β3', 'Gs (↑ cAMP)', 'إرخاء جدار المثانة، تحلل الدهون', 'Mirabegron'],
        ],
      },
    ],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-gpcr', 'gp-top-symp', 'gp-top-muscarinic'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-gpcr',
    sectionId: 'gp-sec-ans',
    titleAr: 'مستقبلات GPCRs',
    titleEn: 'G-Protein Coupled Receptors',
    order: 3,
    englishTerms: [
      { id: 't-gpcr-1', termAr: 'مستقبلات السبعة حلزونات', termEn: 'Seven-Transmembrane (7-TM) Receptors' },
      { id: 't-gpcr-2', termAr: 'ثلاثي بروتين G', termEn: 'Heterotrimeric G-Protein (α, β, γ)' },
    ],
    definition:
      'المستقبلات المقترنة ببروتين G (GPCRs) هي أوسع عائلة مستقبلات دوائية في جسم الإنسان (~35% من الأدوية تستهدفها)، وتتكون من سلسلة ببتيدية تعبر الغشاء الخلوي 7 مرات وترتبط من الداخل ببروتين G ثلاثي الوحدات.',
    mechanism:
      'عند ارتباط الناهض: يتبادل الغوانوزين GDP بـ GTP على الوحدة α، فتتفكك وتفعّل أو تثبط إنزيمات المرسال الثاني:\n• Gs → يُنشّط Adenylyl Cyclase → ↑ cAMP → تنشيط PKA.\n• Gi → يُثبط Adenylyl Cyclase → ↓ cAMP + يفتح قنوات K+.\n• Gq → يُنشّط Phospholipase C → ↑ IP3 (يحرر Ca2+) و↑ DAG (ينشّط PKC).',
    detailedContent:
      '<p>تمكن هذه الآلية الشلالية الخلوية من <strong>تضخيم الإشارة (Signal Amplification)</strong> بحيث يُنتج ارتباط جزيء دوائي واحد بمستقبل استجابة واسعة داخل الخلية في غضون ثوانٍ.</p><p><strong>اختصار حفظ كلاسيكي لأنواع Gq/Gi/Gs:</strong></p><ul><li><strong>Gq:</strong> H1, α1, V1, M1, M3</li><li><strong>Gi:</strong> M2, α2, D2</li><li><strong>Gs:</strong> β1, β2, β3, D1, H2, V2</li></ul>',
    keyPoints: [
      'تعبر الغشاء 7 مرات (7-TM serpentine receptors).',
      'Gs يرفع cAMP، وGi يخفض cAMP، وGq يرفع IP3/DAG والكالسيوم.',
    ],
    warnings: [],
    clinicalExamples:
      'سم الكوليرا يثبت الوحدة Gsα في حالة تشغيل مستمر داخل خلايا الأمعاء، مما يرفع cAMP بشكل متواصل مسبباً إسهالاً مائياً شديداً.',
    comparisonTables: [],
    mindMapNodes: [
      { id: 'mm-gp-root', parentId: null, labelAr: 'مستقبلات GPCRs', labelEn: '7-TM G-Protein Receptors', color: 'sky', order: 0 },
      { id: 'mm-gp-gs', parentId: 'mm-gp-root', labelAr: 'Gs (منشط)', labelEn: '↑ Adenylyl Cyclase → ↑ cAMP (β1,β2,H2,D1)', color: 'emerald', order: 1 },
      { id: 'mm-gp-gi', parentId: 'mm-gp-root', labelAr: 'Gi (مثبط)', labelEn: '↓ Adenylyl Cyclase → ↓ cAMP (α2,M2,D2)', color: 'rose', order: 2 },
      { id: 'mm-gp-gq', parentId: 'mm-gp-root', labelAr: 'Gq (كالسيوم)', labelEn: 'Phospholipase C → IP3/DAG → ↑ Ca2+ (α1,M1,M3,H1)', color: 'amber', order: 3 },
    ],
    references: [],
    linkedTopicIds: ['gp-top-receptors', 'gp-top-muscarinic', 'gp-top-alphabeta'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-parasymp',
    sectionId: 'gp-sec-ans',
    titleAr: 'تأثير تنبيه الجهاز نظير الودي',
    titleEn: 'Parasympathetic Stimulation Effects',
    order: 4,
    englishTerms: [
      { id: 't-para-1', termAr: 'الراحة والهضم', termEn: 'Rest and Digest' },
      { id: 't-para-2', termAr: 'السمية الكولينية', termEn: 'Cholinergic Crisis (DUMBBELLS)' },
    ],
    definition:
      'الجهاز العصبي نظير الودي (Parasympathetic) هو المسؤول عن استجابة "الراحة والهضم وحفظ الطاقة" عبر إطلاق Acetylcholine على مستقبلات المسكارين.',
    mechanism: '',
    detailedContent:
      '<h3>أبرز التأثيرات الفسيولوجية لتنبيه نظير الودي</h3><ul><li><strong>القلب:</strong> تباطؤ معدل النبض (Bradycardia) وإبطاء توصيل العقدة AV عبر M2.</li><li><strong>العين:</strong> تضيق الحدقة (Miosis) وتقليص العضلة الهدبية للتحدب والرؤية القريبة وتسهيل تصريف الخلط المائي.</li><li><strong>الجهاز الهضمي والبولي:</strong> زيادة التمعج والإفرازات الهاضمة وارتخاء المصرات (تسهيل الهضم والتبول).</li><li><strong>الجهاز التنفسي والغدد:</strong> تضييق القصبات وزيادة الإفرازات المخاطية واللعابية والدمعية.</li></ul><p>تظهر أعراض فرط التنبيه الكوليني (كالتسمم بالمبيدات الفوسفورية العضوية) تحت الاختصار <strong>DUMBBELLS</strong> (إسهال، تبول، تضيق حدقة، بطء قلب، تضيق قصبات، قيء، تدميع، لعاب، تعرق).</p>',
    keyPoints: [
      'يُحفظ كجهاز "الراحة والهضم" (Rest & Digest).',
      'أعراض فرط التنبيه الشديد تُعالج بمضاد المسكارين Atropine (وإضافة Pralidoxime في الفوسفور العضوي).',
    ],
    warnings: [
      'التسمم بالكاربامات أو المبيدات الحشرية الفوسفورية يثبط إنزيم AChE مسبباً أزمة كولينية قد تقتل عبر فشل التنفس وبطء القلب الشديد.',
    ],
    clinicalExamples:
      'حقن Neostigmine يعكس مفعول مرخيات العضلات في نهاية العمليات الجراحية بزيادة ACh، ويُعطى معه غالباً Atropine أو Glycopyrrolate لمنع الأعراض المسكارينية المزعجة.',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-muscarinic', 'gp-top-nicotinic', 'gp-top-symp'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-symp',
    sectionId: 'gp-sec-ans',
    titleAr: 'تأثير تنبيه الجهاز الودي',
    titleEn: 'Sympathetic Stimulation Effects',
    order: 5,
    englishTerms: [
      { id: 't-symp-1', termAr: 'الكر والفر', termEn: 'Fight or Flight' },
      { id: 't-symp-2', termAr: 'محاكيات الودي', termEn: 'Sympathomimetics' },
    ],
    definition:
      'الجهاز العصبي الودي (Sympathetic) هو نظام الطوارئ والتأهب ("الكر والفر" - Fight or Flight) الذي يستجيب للضغط والنزيف والمجهود عبر النورأدرينالين والأدرينالين.',
    mechanism: '',
    detailedContent:
      '<h3>أبرز التأثيرات الفسيولوجية لتنبيه الودي</h3><ul><li><strong>القلب والأوعية:</strong> تسريع النبض وزيادة قوة الانقباض (β1) مع تضييق الأوعية الجلدية والحشوية (α1) وتوسيع أوعية العضلات الهيكلية (β2) لرفع التروية الحيوية.</li><li><strong>الجهاز التنفسي:</strong> توسع القصبات الهوائية (β2) لتحسين دخول الأكسجين.</li><li><strong>العين:</strong> توسع الحدقة (Mydriasis) بتقليص العضلة الشعاعية (α1).</li><li><strong>الجهاز الهضمي والبولي:</strong> تقليل حركة الأمعاء وانقباض المصرات (احتباس بولي وإمساك مؤقت).</li><li><strong>الأيض:</strong> تحلل الجليكوجين الكبدي والدهون لرفع جلوكوز الدم والأحماض الدهنية كمصدر طاقة فوري.</li></ul>',
    keyPoints: [
      'الناقل الأساسي بعد العقدي هو النورأدرينالين (Norepinephrine)، باستثناء الغدد العرقية (ACh على مستقبلات M).',
      'لب الكظر يطلق نحو 80% أدرينالين و20% نورأدرينالين في الدم عند استثارته عبر النيكوتين Nn.',
    ],
    warnings: [
      'الأدرينالين بجرعة عالية يضيق الأوعية الكلوية والطرفية، ويجب توخي الحذر في مرضى ارتفاع الضغط الحاد أو اضطرابات النظم.',
    ],
    clinicalExamples:
      'في حالة الصدمة التأقية (Anaphylaxis) يحل Epinephrine ثلاث مشكلات معاً: يرفع الضغط المتهاوي (α1 وβ1)، يوسع الشعب المنقبضة (β2)، ويثبط تحرر الهستامين من الخلايا البدينة.',
    comparisonTables: [
      {
        id: 'tbl-ans-vs',
        title: 'مقارنة شاملة بين الجهاز الودي ونظير الودي على الأعضاء الرئيسية',
        headers: ['العضو', 'تنبيه الجهاز الودي (Sympathetic)', 'تنبيه نظير الودي (Parasympathetic)'],
        rows: [
          ['القلب (النبض والانقباض)', '↑ النبض و↑ قوة الانقباض (β1)', '↓ النبض و↓ توصيل AV (M2)'],
          ['القصبات الهوائية', 'توسع القصبات (β2)', 'تضيق القصبات و↑ الإفرازات (M3)'],
          ['حدقة العين', 'توسع الحدقة Mydriasis (α1)', 'تضيق الحدقة Miosis وتركيز القريب (M3)'],
          ['الأمعاء والمثانة', 'ارتخاء الجدار وانقباض المصرة (احتباس)', 'زيادة التمعج وارتخاء المصرة (تفريغ) (M3)'],
          ['الأيض وجلوكوز الدم', 'رفع الجلوكوز وتحلل الدهون', 'لا يوجد تأثير استقلالي كبير (يركز على الهضم)'],
        ],
      },
    ],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-alphabeta', 'gp-top-parasymp', 'gp-top-nicotinic'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },

  // =========================================================
  // 5. موضوعات دوائية عامة أخرى (Other General Topics)
  // =========================================================
  {
    id: 'gp-top-bbb',
    sectionId: 'gp-sec-general',
    titleAr: 'الحاجز الدموي الدماغي',
    titleEn: 'Blood-Brain Barrier (BBB)',
    order: 0,
    englishTerms: [
      { id: 't-bbb-1', termAr: 'الوصلات المحكمة', termEn: 'Tight Junctions' },
      { id: 't-bbb-2', termAr: 'الذائبية في الدهون', termEn: 'Lipophilicity' },
    ],
    definition:
      'الحاجز الدموي الدماغي (BBB) هو بنية خلوية انتقائية تحمي الدماغ وتتكون من بطانة الشعيرات الدماغية المتصلة بوصلات محكمة (Tight Junctions) خالية من الثغور ومدعومة بأقدام الخلايا النجمية، مما يمنع عبور الجزيئات القطبية والكبيرة.',
    mechanism: '',
    detailedContent:
      '<p>تعبر الأدوية الحاجز الدموي الدماغي بشكل رئيسي إذا توافرت فيها إحدى صفتين:</p><ol><li>ذائبية عالية في الدهون، وزن جزيئي منخفض، وحالة غير متأينة عند pH الدم (مثل المخدرات العامة، البنزوديازيبينات، الدوبامين الأولي Levodopa).</li><li>العبور بواسطة ناقلات نوعية متخصصة (مثل ناقلات الأحماض الأمينية التي تنقل Levodopa) بينما يُطرد كثير من الأدوية عبر مضخات مثل <strong>P-glycoprotein</strong>.</li></ol><p>يُستثنى من ذلك التهاب السحايا الحاد حيث تزداد نفاذية BBB فتتمكن مضادات مثل البنسلينات والسيفالوسبورينات من الوصول للسائل الدماغي الشوكي بتركيز أعلى.</p>',
    keyPoints: [
      'الأدوية القطبية/المتأينة لا تعبر BBB وتبقى تأثيراتها محيطية (مثل Loperamide والجيل الثاني من مضادات الهيستامين مثل Loratadine).',
      'التهاب السحايا يزيد مؤقتاً من نفاذية الحاجز الدموي الدماغي.',
    ],
    warnings: [
      'Dopamine نفسه لا يعبر الحاجز الدموي الدماغي في مرض باركنسون، لذا نُعطي سلفه Levodopa الذي يعبره بناقل الأحماض الأمينية.',
    ],
    clinicalExamples:
      'تسبب مضادات الهيستامين من الجيل الأول (مثل Diphenhydramine) نعاساً شديداً لعبورها BBB، بينما الجيل الثاني (Cetirizine، Loratadine) أكثر قطبية ويطرده P-gp فلا يسبب نعاساً يذكر.',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-distribution', 'gp-top-ppb'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-ppb',
    sectionId: 'gp-sec-general',
    titleAr: 'الارتباط ببروتينات البلازما',
    titleEn: 'Plasma Protein Binding (PPB)',
    order: 1,
    englishTerms: [
      { id: 't-ppb-1', termAr: 'الجزء الحر الفعال', termEn: 'Unbound / Free Fraction (fu)' },
      { id: 't-ppb-2', termAr: 'الإزاحة التنافسية', termEn: 'Protein Binding Displacement' },
    ],
    definition:
      'الارتباط ببروتينات البلازما هو ارتباط عكوس غير نوعي بين جزيئات الدواء وبروتينات الدم (خصوصاً Albumin وα1-acid glycoprotein)، بحيث يشكّل الدواء المرتبط مخزوناً خاملاً في الدم لا يعبر الأغشية حتى يتحرر.',
    mechanism: '',
    detailedContent:
      '<p>يخضع الارتباط البروتيني لقانون التوازن:</p><ul><li><strong>الجزء المرتبط:</strong> غير فعال دوائياً، لا يترشح كبيبياً، ويعمل كخزان يحافظ على مستوى الدواء.</li><li><strong>الجزء الحر (Free Drug):</strong> وحده القادر على التوزع للأنسجة، التأثير على المستقبلات، والاستقلاب والإطراح.</li></ul><p>من أشهر الأدوية شديدة الارتباط بالألبومين (&gt;95%): <em>Warfarin (99%), Phenytoin (90%), Diazepam (98%), NSAIDs</em>.</p>',
    keyPoints: [
      'التنافس على الألبومين وحده نادراً ما يسبب سمية مستدامة إلا إذا صاحبه تضييق التصفية الدوائية (مثل بعض تداخلات الوارفارين والفينيتوين).',
      'انخفاض الألبومين الشديد يغير قراءة التركيز الكلي لـ Phenytoin؛ لذا يُصحّح التركيز سريرياً.',
    ],
    warnings: [
      'اليرقان الوليدي (Hyperbilirubinemia) قد يتفاقم إذا أُزيح البيليروبين عن الألبومين بأدوية مثل السلفوناميدات أو السيفترياكسون، مما يعرض الوليد لليرقان النووي (Kernicterus).',
    ],
    clinicalExamples:
      'تجنب إعطاء Ceftriaxone للمواليد المصابين باليرقان لأنه يزيح البيليروبين عن مواقع ارتباطه بألبومين البلازما.',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-distribution', 'gp-top-vd', 'gp-top-bbb'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-cyp450',
    sectionId: 'gp-sec-general',
    titleAr: 'إنزيمات الأيض الميكروسومية الكبدية',
    titleEn: 'Hepatic Microsomal Enzymes (CYP450)',
    order: 2,
    englishTerms: [
      { id: 't-cyp-1', termAr: 'محرضات الإنزيمات', termEn: 'CYP Inducers' },
      { id: 't-cyp-2', termAr: 'مثبطات الإنزيمات', termEn: 'CYP Inhibitors' },
    ],
    definition:
      'إنزيمات السيتوكروم P450 هي عائلة من الإنزيمات المؤكسِدة الموجودة في الشبكة الإندوبلازمية الملساء (الميكروسومات) لخلايا الكبد وجدار الأمعاء، وتضطلع بالاستقلاب الأولي لمعظم الأدوية.',
    mechanism: '',
    detailedContent:
      '<h3>التداخلات الشهيرة: التحريض مقابل التثبيط</h3><ul><li><strong>محرضات CYP450 (Inducers):</strong> تزيد تصنيع الإنزيمات خلال أيام إلى أسابيع فتُسرّع تكسير الأدوية المصاحبة وتُفشل مفعولها (ما لم تكن Prodrugs). أشهرها: <em>Rifampin، Phenytoin، Carbamazepine، Phenobarbital، St. John’s Wort، التدخين المزمن</em>.</li><li><strong>مثبطات CYP450 (Inhibitors):</strong> توقف عمل الإنزيم فوراً فتُراكم الأدوية المصاحبة وتسبب سمية. أشهرها: <em>Erythromycin/Clarithromycin، Ketoconazole/Itraconazole/Fluconazole، Ritonavir، Ciprofloxacin، Amiodarone، Cimetidine، عصير الجريب فروت</em>.</li></ul>',
    keyPoints: [
      'التثبيط الإنزيمي سريع (ساعات/أيام) ويرفع سمية الأدوية المشتركة.',
      'التحريض الإنزيمي بطيء (أيام/أسبوعين) لأنه يتطلب تخليق بروتين إنزيمي جديد، ويقلل فعالية الأدوية المشتركة.',
    ],
    warnings: [
      'إعطاء Clarithromycin مع Simvastatin أو Atorvastatin بجرعة عالية يثبط CYP3A4 ويرفع خطر انحلال الربيدات (Rhabdomyolysis).',
      'Rifampin يخفض فعالية موانع الحمل الفموية والوارفارين بسرعة.',
    ],
    clinicalExamples:
      'تُسمى مجموعة محرضات CYP الشائعة بالاختصار CRAP GPS: Carbamazepine, Rifampin, Alcohol (chronic), Phenytoin, Griseofulvin, Phenobarbital, St. John’s Wort.',
    comparisonTables: [
      {
        id: 'tbl-cyp-in-ind',
        title: 'مقارنة بين تحريض وتثبيط إنزيمات CYP450',
        headers: ['المعيار', 'محرضات الإنزيمات (Inducers)', 'مثبطات الإنزيمات (Inhibitors)'],
        rows: [
          ['الآلية والزمن', 'زيادة نسخ وتخليق الإنزيم (يستغرق أياماً)', 'حجب مباشر للإنزيم (فوري تقريباً)'],
          ['الأثر على الدواء الفعال المشترك', 'يُخفض تركيزه ← خطر فشل العلاج', 'يرفع تركيزه ← خطر السمية الدوائية'],
          ['الأثر على Prodrug', 'يرفع التحول السام أو الفعال', 'يمنع تنشيط الدواء ← فشل علاجي (مثل Omeprazole مع Clopidogrel على CYP2C19)'],
        ],
      },
    ],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-metabolism', 'gp-top-interactions'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-ph',
    sectionId: 'gp-sec-general',
    titleAr: 'تأثير تغير درجة الحموضة على طرح الأدوية',
    titleEn: 'Effect of pH on Drug Excretion',
    order: 3,
    englishTerms: [
      { id: 't-ph-1', termAr: 'الاصطياد الأيوني', termEn: 'Ion Trapping' },
      { id: 't-ph-2', termAr: 'قلونة البول', termEn: 'Urinary Alkalinization' },
    ],
    definition:
      'تؤثر درجة حموضة البول (pH) مباشرة في نسبة تأين الأدوية التي هي أحماض ضعيفة أو قواعد ضعيفة داخل الأنابيب الكلوية؛ فالشكل المتأين يذوب بالماء ويُحتجز في البول ("الاصطياد الأيوني") ليُطرح دون أن يُعاد امتصاصه.',
    mechanism: '',
    detailedContent:
      '<ul><li><strong>للأحماض الضعيفة (مثل Aspirin وPhenobarbital وMethotrexate):</strong> في البول القلوي (عبر NaHCO3)، يميل الحمض الضعيف لفقد بروتونه ويصبح متأيناً (A-)، فلا يستطيع عبور جدار الأنبوب الكلوي عائداً للدم، فيتسارع طرحه.</li><li><strong>للقواعد الضعيفة (مثل Amphetamine وQuinine):</strong> في البول الحمضي (عبر NH4Cl أو فيتامين C أحياناً بحذر)، تكتسب القاعدة بروتوناً (BH+) فتصبح متأينة ومحصورة في البول فيزداد طرحها.</li></ul>',
    keyPoints: [
      'القاعدة الذهبية: الأحماض الضعيفة تُطرح أسرع في البول القلوي؛ والقواعد الضعيفة تُطرح أسرع في البول الحمضي.',
      'التسمم بالأسبرين أو الفينوباربيتال يُسارع علاجه بإعطاء بيكربونات الصوديوم الوريدية.',
    ],
    warnings: [
      'تحميض البول في تسمم الأمفيتامينات نادراً ما يُجرى سريرياً إذا كان هناك انحلال عضلات (Rhabdomyolysis) لأن البول الحمضي يفاقم ترسب الميوغلوبين بالكلى.',
    ],
    clinicalExamples:
      'إعطاء محلول Sodium Bicarbonate مع السوائل الوريدية يرفع pH البول فوق 7.5 لتسريع إزالة الساليسيلات وتصحيح الحماض الأيضي المصاحب.',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-excretion', 'gp-top-absorption'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-interactions',
    sectionId: 'gp-sec-general',
    titleAr: 'التداخلات الدوائية',
    titleEn: 'Drug-Drug Interactions',
    order: 4,
    englishTerms: [
      { id: 't-int-1', termAr: 'تداخلات حركية', termEn: 'Pharmacokinetic Interactions' },
      { id: 't-int-2', termAr: 'تداخلات ديناميكية', termEn: 'Pharmacodynamic Interactions' },
      { id: 't-int-3', termAr: 'عدم التوافق الفيزيائي/الكيميائي', termEn: 'Pharmaceutical Incompatibility' },
    ],
    definition:
      'التداخل الدوائي هو تغير كمي أو نوعي في تأثير دواء ما نتيجة وجود دواء آخر أو طعام أو عشبة طبية قبل أو أثناء إعطائه، وقد يؤدي لفشل علاجي أو سمية خطيرة.',
    mechanism: '',
    detailedContent:
      '<h3>الأقسام الثلاثة للتداخلات الدوائية</h3><ol><li><strong>تداخلات صيدلانية (خارج الجسم):</strong> ترسيب أو تعطيل عند خلط دواءين في نفس المحلول الوريدي (مثل Ceftriaxone مع محاليل الكالسيوم أو Heparin مع أدوية قاعدية).</li><li><strong>تداخلات حركية (ADME):</strong> تتعلق بالامتصاص (التمخلب أو تغير pH المعدة)، التوزيع (إزاحة البروتينات)، الاستقلاب (تحريض أو تثبيط CYP450)، أو الإطراح (تنافس الإفراز الأنبوبي مثل Methotrexate مع NSAIDs).</li><li><strong>تداخلات ديناميكية:</strong> تآزر في الآثار (مثل مدرات البول + ACEi أو مثبطات CNS معاً) أو تضاد في المستقبل (مثل حاصرات بيتا مع السالبيوتامول).</li></ol>',
    keyPoints: [
      'أعلى الفئات عرضة للتداخلات الخطيرة: أدوية النطاق العلاجي الضيق (Warfarin, Digoxin, Lithium, Phenytoin) والمرضى المسنّون متعددو الأدوية (Polypharmacy).',
    ],
    warnings: [
      'مشاركة NSAIDs مع مثبطات ACE والمدرات ("الضربة الثلاثية" Triple Whammy) تهدد بفشل كلوي حاد.',
      'مشاركة SSRIs مع الترامادول أو MAOIs قد تسبب متلازمة السيروتونين المهددة للحياة.',
    ],
    clinicalExamples:
      'تُقلل مضادات الالتهاب غير الستيرويدية (NSAIDs) التروية الكلوية لليثيوم (Lithium) والميثوتريكسات (Methotrexate) فترفع مستوياتهما إلى النطاق السام.',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-cyp450', 'gp-top-synergism', 'gp-top-ph'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-adr',
    sectionId: 'gp-sec-general',
    titleAr: 'التفاعلات العكسية والتحسس الدوائي',
    titleEn: 'Adverse Drug Reactions & Hypersensitivity',
    order: 5,
    englishTerms: [
      { id: 't-adr-1', termAr: 'النمط A (المتوقع)', termEn: 'Type A (Augmented)' },
      { id: 't-adr-2', termAr: 'النمط B (الغريب/المناعي)', termEn: 'Type B (Bizarre / Hypersensitivity)' },
      { id: 't-adr-3', termAr: 'التأق الحاد', termEn: 'Anaphylaxis (Type I IgE)' },
    ],
    definition:
      'التفاعل الدوائي العكسي (ADR) هو أي استجابة ضارة غير مقصودة تحدث عند استخدام الدواء بجرعات علاجية اعتيادية، ويشمل النمط المعتمد على الجرعة والنمط التحسسي/الغريب المستقل عن الجرعة.',
    mechanism: '',
    detailedContent:
      '<h3>تصنيف Rawlins & Thompson الأساسي</h3><ul><li><strong>النمط A (Augmented - المتضخم):</strong> شائع (~80%)، يعتمد على الجرعة ويمكن التنبؤ به من آلية عمل الدواء، مثل هبوط السكر بالأنسولين أو النزيف بالوارفارين أو جفاف الفم بالأتروبين.</li><li><strong>النمط B (Bizarre - الغريب):</strong> نادر ولا يعتمد على الجرعة، ويشمل:<ol><li><strong>تفاعلات التحسس المناعية الأربعة (Gell & Coombs):</strong> النوع I (فوري عبر IgE مثل صدمة البنسلين)، النوع II (انحلالي عبر IgG/IgM مثل فقر الدم بميثيل دوبا)، النوع III (معقدات مناعية مثل داء المصل)، النوع IV (متأخر عبر الخلايا التائية مثل التهاب الجلد التماسي ومتلازمة SJS/TEN الخطيرة).</li><li><strong>التفاعلات الذاتية الوراثية (Idiosyncratic):</strong> مثل انحلال الدم عند مرضى عوز G6PD بسبب Primaquine أو Sulfonamides.</li></ol></li></ul>',
    keyPoints: [
      'النمط A = يعتمد على الجرعة، شائع، غالباً يُعالج بتعديل الجرعة.',
      'النمط B = لا يعتمد على الجرعة، مناعي أو وراثي، يتطلب إيقاف الدواء فوراً وتوثيقه في ملف الحساسية.',
    ],
    warnings: [
      'ظهور تقرحات فموية أو فقاعات جلدية مع حمى (مؤشر SJS/TEN) عند تناول Allopurinol أو Lamotrigine أو Carbamazepine أو TMP-SMX يستلزم الإيقاف الفوري والطوارئ.',
    ],
    clinicalExamples:
      'صدمة التأق (Type I) بعد حقنة البنسلين تحدث خلال دقائق بسبب تحرر الهستامين عبر IgE وتُعالج فوراً بحقن الإبينيفرين العضلي (IM Epinephrine).',
    comparisonTables: [
      {
        id: 'tbl-adr-ab',
        title: 'مقارنة تفاعلات النمط A مقابل النمط B',
        headers: ['المعيار', 'النمط A (Augmented)', 'النمط B (Bizarre)'],
        rows: [
          ['الارتباط بالجرعة', 'يعتمد مباشرة على الجرعة', 'مستقل عن الجرعة (يحدث بجرعة صغيرة جداً)'],
          ['التوقع والشيوع', 'متوقع وشائع (نحو 80%)', 'غير متوقع ونادر'],
          ['الآلية', 'تضخم الفعل الدوائي المعروف', 'مناعية (حساسية I–IV) أو وراثية (G6PD)'],
          ['التدبير العلاجي', 'تخفيض الجرعة أو استبدال بديل أخف', 'إيقاف فوري ومنع التعرض المستقبلي كلياً'],
        ],
      },
    ],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-terms', 'gp-top-interactions'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 'gp-top-resistance',
    sectionId: 'gp-sec-general',
    titleAr: 'مقاومة الأدوية والاعتماد عليها',
    titleEn: 'Drug Resistance & Dependence',
    order: 6,
    englishTerms: [
      { id: 't-res-1', termAr: 'مقاومة المضادات الحيوية', termEn: 'Antimicrobial Resistance' },
      { id: 't-res-2', termAr: 'مضخات التدفق', termEn: 'Efflux Pumps' },
      { id: 't-res-3', termAr: 'الاعتماد العلاجي والمزمن', termEn: 'Chronic Drug Dependence' },
    ],
    definition:
      'مقاومة الأدوية (Drug Resistance) هي فقدان حساسية الكائن الممرض (بكتيريا، فيروس، طفيلي) أو الخلية الورمية لتأثير الدواء الذي كان فعالاً سابقاً، بينما يشير الاعتماد إلى تغيرات التكيّف المزمن التي تفرض استمرار تعاطي الدواء لتفادي أعراض الحرمان أو الاشتهاء.',
    mechanism: '',
    detailedContent:
      '<h3>أبرز آليات المقاومة الدوائية (خصوصاً المضادات والسرطان)</h3><ul><li><strong>تعطيل الدواء إنزيمياً:</strong> مثل إنتاج إنزيمات Beta-lactamase التي تكسر حلقة البنسلينات والسيفالوسبورينات.</li><li><strong>تعديل الموقع المستهدف:</strong> مثل تغيير بروتينات ربط البنسلين (PBPs) في جرثومة MRSA.</li><li><strong>تقليل النفاذية وزيادة مضخات التدفق (Efflux Pumps):</strong> إغلاق قنوات البورين أو ضخ المضاد خارج الخلية البكتيرية/الورمية.</li><li><strong>استحداث مسار استقلابي بديل:</strong> لتجاوز الخطوة المثبطة بالدواء.</li></ul><p>كما يرتبط سوء الاستخدام طويل الأمد للأدوية المؤثرة على المسارات العصبية (مثل الأفيونات والمنومات والمنبهات) بتطور التحمل والاعتماد الجسدي والنفسي، ما يستدعي الإرشاد الدوائي الرشيد والفطام التدريجي عند الإيقاف.</p>',
    keyPoints: [
      'الالتزام بالجرعة الكاملة والمدة الصحيحة للمضادات الحيوية وتجنب صرفها للعدوى الفيروسية يحد من انتشار المقاومة.',
      'آليات المقاومة الأربع: الإنزيمات المدمرة، تعديل الهدف، تقليل النفاذية، ومضخات الطرد.',
    ],
    warnings: [
      'الاستخدام العشوائي وغير المكتمل للمضادات الحيوية ينتقي السلالات المقاومة (مثل MRSA وESBL وCRE).',
    ],
    clinicalExamples:
      'استخدام مشاركة أموكسيسيلين مع حمض الكلافولانيك يثبط إنزيمات بيتا-لاكتاماز البكتيرية لاستعادة فعالية المضاد ضد البكتيريا المقاومة.',
    comparisonTables: [],
    mindMapNodes: [],
    references: [],
    linkedTopicIds: ['gp-top-tolerance', 'gp-top-synergism'],
    isSeeded: true,
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
];

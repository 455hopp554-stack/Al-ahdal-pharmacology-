import type { GoogleGenAI } from '@google/genai';
import {
  routeFreeAiTextJson,
  routeFreeAiVisionJson,
  type AiEnginePreference,
  type AiExecutionMeta,
} from './freeAiRouter.ts';
import {
  autoTranslateDrugFieldsBatch,
  sanitizeEnglishIdentityField,
} from './googleCloudTranslator.ts';

export interface ImportExistingCategoryInput {
  id: string;
  nameAr: string;
  nameEn: string;
  pathAr: string;
  pathEn: string;
  depth?: number;
}

export interface DocumentPageImageInput {
  mimeType: string;
  dataBase64: string;
  label?: string;
}

export interface BatchImportCategoryOutput {
  tempId: string;
  nameAr: string;
  nameEn: string;
  parentTempId: string | null;
  pathAr: string[];
  description: string;
  matchedExistingId?: string | null;
  selected: boolean;
}

export interface BatchImportDrugOutput {
  tempId: string;
  brandName: string;
  genericName: string;
  ingredients: Array<{ name: string; strength: string; unit?: string; percentage?: string }>;
  fullComposition?: string;
  excipients?: string;
  packSize?: string;
  dosageForm?: string;
  strength?: string;
  dosage?: string;
  adultDose?: string;
  pediatricDose?: string;
  weightBasedDose?: string;
  geriatricDose?: string;
  renalDose?: string;
  hepaticDose?: string;
  dosingFrequency?: string;
  treatmentDuration?: string;
  maxDose?: string;
  administration?: string;
  administrationInstructions?: string;
  overdoseManagement?: string;
  mechanismOfAction?: string;
  pharmacodynamics?: string;
  pharmacokinetics?: string;
  indications?: string;
  contraindications?: string;
  warningsAndPrecautions?: string;
  sideEffects?: string;
  adverseReactions?: string;
  pregnancy?: string;
  lactation?: string;
  pediatricUse?: string;
  geriatricUse?: string;
  renalImpairment?: string;
  hepaticImpairment?: string;
  overdose?: string;
  monitoringParameters?: string;
  interactions?: Array<{
    interactingSubstance: string;
    severity: 'major' | 'moderate' | 'minor' | 'info' | 'unknown';
    description: string;
    mechanism?: string;
    effect?: string;
    recommendation?: string;
  }>;
  manufacturer?: string;
  marketingCompany?: string;
  countryOfOrigin?: string;
  registrationNumber?: string;
  price?: string;
  currency?: string;
  pharmacistNotes?: string;
  barcode?: string;
  suggestedCategoryPath: string[];
  matchedCategoryTempId?: string | null;
  matchedExistingCategoryId?: string | null;
  categoryReason?: string;
  confidence: 'high' | 'medium' | 'low';
  confidenceReason?: string;
  fieldsNeedingReview?: string[];
  selected: boolean;
}

export interface BatchImportAnalysisOutput {
  kind: 'single_drug' | 'drug_list' | 'category_tree';
  summaryAr: string;
  categories: BatchImportCategoryOutput[];
  drugs: BatchImportDrugOutput[];
  warnings: string[];
  aiMeta: AiExecutionMeta | null;
  usedVisionOcr: boolean;
}

export interface CompletionFdaMatch {
  brandName: string;
  genericName: string;
  activeIngredients: Array<{ name: string; strength: string; unit?: string }>;
  dosageForm: string;
  route: string;
  manufacturer: string;
  url: string;
  effectiveDate: string;
  inactiveIngredientsRaw: string;
  howSuppliedRaw: string;
  indicationsRaw: string;
  dosageRaw: string;
  mechanismRaw: string;
  pharmacodynamicsRaw: string;
  pharmacokineticsRaw: string;
  contraindicationsRaw: string;
  warningsRaw: string;
  boxedWarningRaw: string;
  adverseRaw: string;
  interactionsRaw: string;
  pregnancyRaw: string;
  lactationRaw: string;
  pediatricUseRaw: string;
  geriatricUseRaw: string;
  specificPopulationsRaw: string;
  overdosageRaw: string;
}

export interface CompletionSfdaMatch {
  status: string;
  officialPrice: string | null;
  currency: string;
  sourceName: string;
  sourceUrl: string;
  updatedAt: string;
  registrationNumber: string;
  product: {
    brandName: string;
    genericName: string;
    strength: string;
    dosageForm: string;
    packSize: string;
    manufacturer: string;
    countryOfOrigin: string;
  } | null;
  sources: Array<{
    sourceName: string;
    sourceType: string;
    publicationTitle: string;
    url: string;
    publishedDate: string;
    supportedSections: string[];
  }>;
}

export interface CompletionExternalSource {
  sourceName: string;
  sourceType:
    | 'FDA'
    | 'DailyMed'
    | 'WHO'
    | 'BNF'
    | 'EMA'
    | 'NHS'
    | 'MedlinePlus'
    | 'PubMed'
    | 'Book'
    | 'Journal'
    | 'Guideline'
    | 'Other'
    | string;
  publicationTitle: string;
  url: string;
  publishedDate: string;
  supportedSections: string[];
}

export interface FieldCompletionSuggestionItem {
  fieldKey: string;
  fieldLabelAr: string;
  proposedValue: string;
  sourceName: string;
  sourceUrl: string;
  sourceDate?: string;
  confidence: 'high' | 'medium' | 'low';
  conflictWarning?: string;
  noteAr?: string;
}

export interface ProfileCompletionOutput {
  status: 'ok';
  identitySummaryAr: string;
  identityConfirmed: boolean;
  suggestions: FieldCompletionSuggestionItem[];
  sources: CompletionExternalSource[];
  aiProviderMeta: AiExecutionMeta | null;
  checkedMissingCount: number;
  warnings: string[];
}

const FIELD_ARABIC_LABELS: Record<string, string> = {
  brandName: 'الاسم التجاري',
  genericName: 'الاسم العلمي',
  categoryId: 'التصنيف الدوائي',
  ingredients: 'المواد الفعالة',
  fullComposition: 'التركيب الكامل',
  excipients: 'المواد المساعدة',
  packSize: 'حجم العبوة',
  dosageForm: 'الشكل الدوائي',
  strength: 'التركيز العام',
  dosage: 'ملخص الجرعة',
  adultDose: 'جرعة البالغين',
  pediatricDose: 'جرعة الأطفال',
  weightBasedDose: 'الجرعة حسب الوزن',
  geriatricDose: 'جرعة كبار السن',
  renalDose: 'جرعة القصور الكلوي',
  hepaticDose: 'جرعة القصور الكبدي',
  dosingFrequency: 'عدد المرات يومياً',
  treatmentDuration: 'مدة العلاج',
  maxDose: 'الحد الأقصى للجرعة',
  administration: 'طريقة الاستخدام',
  administrationInstructions: 'تعليمات الإعطاء',
  overdoseManagement: 'التعامل مع الجرعة الزائدة',
  mechanismOfAction: 'آلية العمل',
  pharmacodynamics: 'الديناميكا الدوائية',
  pharmacokinetics: 'الحركية الدوائية',
  indications: 'الاستخدامات الطبية',
  contraindications: 'موانع الاستخدام',
  warningsAndPrecautions: 'التحذيرات والاحتياطات',
  sideEffects: 'الآثار الجانبية',
  adverseReactions: 'التفاعلات السلبية',
  pregnancy: 'الحمل',
  lactation: 'الرضاعة',
  pediatricUse: 'الاستخدام لدى الأطفال',
  geriatricUse: 'الاستخدام لدى كبار السن',
  renalImpairment: 'مرضى الكلى',
  hepaticImpairment: 'مرضى الكبد',
  overdose: 'الجرعة الزائدة والسمية',
  monitoringParameters: 'المراقبة والفحوصات',
  interactions: 'التداخلات الدوائية',
  manufacturer: 'الشركة المصنعة',
  marketingCompany: 'الشركة المسوقة',
  countryOfOrigin: 'بلد المنشأ',
  registrationNumber: 'رقم التسجيل الدوائي',
  price: 'السعر',
};

function normCat(value: string): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanBoundedText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

interface RawAiBatchResponse {
  kind?: string;
  summaryAr?: string;
  warnings?: string[];
  categories?: Array<{
    tempId?: string;
    nameAr?: string;
    nameEn?: string;
    parentTempId?: string | null;
    pathAr?: string[];
    description?: string;
  }>;
  drugs?: Array<Record<string, unknown>>;
}

export async function analyzeDocumentOrPaste(params: {
  sourceKind: 'document' | 'paste';
  fileName?: string;
  rawText: string;
  images?: DocumentPageImageInput[];
  existingCategories: ImportExistingCategoryInput[];
  enginePreference?: AiEnginePreference;
  preferredModelId?: string | 'auto';
}): Promise<BatchImportAnalysisOutput> {
  const images = (params.images || [])
    .filter((img) => img && typeof img.dataBase64 === 'string' && img.dataBase64.length > 20)
    .slice(0, 6);
  const rawText = cleanBoundedText(params.rawText, 42_000);

  if (!rawText && images.length === 0) {
    throw new Error('لا يوجد محتوى نصي أو صفحات صور لتحليلها.');
  }

  const existingCats = (params.existingCategories || []).slice(0, 120);
  const existingCatLines =
    existingCats.length > 0
      ? existingCats
          .map(
            (c) =>
              `- id="${c.id}" | pathAr="${c.pathAr || c.nameAr}" | pathEn="${c.pathEn || c.nameEn}"`
          )
          .join('\n')
      : 'None yet.';

  const prompt = `
You are a senior clinical pharmacology archivist & pharmacy data engineer.
Analyze the provided ${params.sourceKind === 'document' ? `document "${params.fileName || 'uploaded file'}" (text and/or scanned page images)` : 'pasted medical/pharmacology text'} and extract clean, structured Pharmacology encyclopedia records.

CRITICAL STRUCTURAL CLASSIFICATION RULES:
1. STRICT SEPARATION BETWEEN CATEGORIES AND DRUGS:
   - "categories": ONLY therapeutic classes, pharmacological groups, organ systems, or hierarchical sections (Main -> Sub -> Sub3 -> Sub4 -> Level5, max depth 5). NEVER put a specific commercial drug or generic formulation description into "categories" as if it were a category, and NEVER emit a therapeutic class overview inside "drugs".
   - "drugs": ONLY concrete medications / pharmaceutical products / active drug monographs.
2. Determine "kind":
   - "single_drug": if the source describes 1 specific drug monograph/leaflet/product.
   - "drug_list": if the source contains multiple drugs (tables, lists, formularies, multiple monographs).
   - "category_tree": if the source primarily defines pharmacological classifications/groups (with or without drugs under them).
3. HIERARCHICAL TREE LINKING:
   - Use "tempId" (e.g. "cat_1", "cat_2") and "parentTempId" (null for root categories) AND "pathAr" array (up to 5 levels from root to leaf, e.g. ["الجهاز الهضمي", "مثبطات مضخة البروتون"]).
   - On each drug, set "suggestedCategoryPath" (Arabic hierarchy array matching the relevant category path) and "matchedCategoryTempId" if one of your extracted categories fits, OR "matchedExistingCategoryId" if an existing category ID from EXISTING DATABASE CATEGORIES fits directly.
4. SCIENTIFIC PRECISION & LANGUAGE:
   - Keep "brandName" and "genericName" in standard clean English spelling (plus salts if specified, max 500 chars). If only an Arabic name exists in source, transliterate/translate cleanly to English generic name or preserve brand.
   - Write clinical explanations (mechanismOfAction, indications, dosage, adultDose, pediatricDose, contraindications, warningsAndPrecautions, sideEffects, monitoringParameters, etc.) and category "nameAr"/"description" in accurate, clear pharmacist Arabic, keeping numeric doses/units intact and English scientific terms in parentheses where helpful.
   - NEVER fabricate barcodes, prices, registration numbers, or manufacturers that do not appear in the source; leave unknown fields "".
   - Keep extracted "drugs" up to max 35 drugs cleanly (prioritize complete accurate rows).

EXISTING DATABASE CATEGORIES:
${existingCatLines}

${rawText ? `EXTRACTED / PASTED CONTENT:\n"""\n${rawText}\n"""` : 'Analyze all attached page images carefully (read tables, headers, hierarchies, and drug details via OCR).'}

Output ONLY a single JSON object matching this exact schema:
{
  "kind": "single_drug" | "drug_list" | "category_tree",
  "summaryAr": "ملخص عربي مختصر لما تم استخراجه من الملف أو النص",
  "warnings": ["أي ملاحظات أو نواقص في الملف المصدر"],
  "categories": [
    {
      "tempId": "cat_1",
      "nameAr": "اسم التصنيف بالعربية",
      "nameEn": "Category English Name",
      "parentTempId": null,
      "pathAr": ["اسم التصنيف بالعربية"],
      "description": "وصف مختصر للتصنيف"
    }
  ],
  "drugs": [
    {
      "brandName": "Clean English brand name or empty if generic monograph",
      "genericName": "Clean English generic name (e.g. Amoxicillin / Clavulanic Acid)",
      "ingredients": [{ "name": "Ingredient", "strength": "500", "unit": "mg" }],
      "fullComposition": "",
      "excipients": "",
      "packSize": "",
      "dosageForm": "أقراص / شراب / حقن ... بالعربية",
      "strength": "500 mg",
      "dosage": "",
      "adultDose": "",
      "pediatricDose": "",
      "weightBasedDose": "",
      "geriatricDose": "",
      "renalDose": "",
      "hepaticDose": "",
      "dosingFrequency": "",
      "treatmentDuration": "",
      "maxDose": "",
      "administration": "",
      "administrationInstructions": "",
      "overdoseManagement": "",
      "mechanismOfAction": "",
      "pharmacodynamics": "",
      "pharmacokinetics": "",
      "indications": "",
      "contraindications": "",
      "warningsAndPrecautions": "",
      "sideEffects": "",
      "adverseReactions": "",
      "pregnancy": "",
      "lactation": "",
      "pediatricUse": "",
      "geriatricUse": "",
      "renalImpairment": "",
      "hepaticImpairment": "",
      "overdose": "",
      "monitoringParameters": "",
      "interactions": [
        {
          "interactingSubstance": "English substance name",
          "severity": "major|moderate|minor|info",
          "description": "Arabic concise description",
          "mechanism": "",
          "effect": "",
          "recommendation": ""
        }
      ],
      "manufacturer": "",
      "marketingCompany": "",
      "countryOfOrigin": "",
      "registrationNumber": "",
      "price": "",
      "currency": "",
      "pharmacistNotes": "",
      "barcode": "",
      "suggestedCategoryPath": ["المجموعة الرئيسية", "المجموعة الفرعية"],
      "matchedCategoryTempId": "cat_1 or null",
      "matchedExistingCategoryId": "exact existing id or null",
      "categoryReason": "سبب التصنيف",
      "confidence": "high|medium|low",
      "confidenceReason": ""
    }
  ]
}
`.trim();

  const systemPrompt =
    'You are an expert pharmacology data extraction engine. Output strictly valid JSON matching the requested schema. Strictly separate pharmacological categories from individual drugs.';

  let rawParsed: RawAiBatchResponse | null = null;
  let aiMeta: AiExecutionMeta | null = null;

  if (images.length > 0) {
    const routed = await routeFreeAiVisionJson<RawAiBatchResponse>({
      images: images.map((im, idx) => ({
        mimeType: im.mimeType || 'image/jpeg',
        dataBase64: im.dataBase64,
        label: im.label || `page-${idx + 1}`,
      })),
      systemPrompt,
      userPrompt: prompt,
      enginePreference: params.enginePreference,
      taskComplexity: 'complex',
      preferredModelId: params.preferredModelId,
      geminiCaller: async (geminiClient, modelId) => {
        const parts = [
          ...images.map((im) => ({
            inlineData: {
              mimeType: im.mimeType || 'image/jpeg',
              data: im.dataBase64,
            },
          })),
          { text: prompt },
        ];
        const response = await geminiClient.models.generateContent({
          model: modelId,
          contents: parts,
          config: {
            responseMimeType: 'application/json',
          },
        });
        return response.text;
      },
      timeoutMs: 52_000,
    });
    rawParsed = routed.data;
    aiMeta = routed.meta;
  } else {
    const routed = await routeFreeAiTextJson<RawAiBatchResponse>({
      systemPrompt,
      userPrompt: prompt,
      enginePreference: params.enginePreference,
      taskComplexity: 'complex',
      preferredModelId: params.preferredModelId,
      geminiCaller: async (geminiClient, modelId) => {
        const response = await geminiClient.models.generateContent({
          model: modelId,
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
          },
        });
        return response.text;
      },
      timeoutMs: 42_000,
    });
    rawParsed = routed.data;
    aiMeta = routed.meta;
  }

  return normalizeBatchDocumentResult(rawParsed, existingCats, aiMeta, images.length > 0);
}

function normalizeBatchDocumentResult(
  raw: RawAiBatchResponse | null,
  existingCats: ImportExistingCategoryInput[],
  aiMeta: AiExecutionMeta | null,
  usedVisionOcr: boolean
): BatchImportAnalysisOutput {
  const existingById = new Map(existingCats.map((c) => [c.id, c]));
  const existingByNorm = new Map<string, ImportExistingCategoryInput>();
  for (const c of existingCats) {
    const ar = normCat(c.nameAr);
    const en = normCat(c.nameEn);
    if (ar) existingByNorm.set(ar, c);
    if (en) existingByNorm.set(en, c);
  }

  const rawCategories = Array.isArray(raw?.categories) ? raw!.categories! : [];
  const categories: BatchImportCategoryOutput[] = [];
  const tempIdSet = new Set<string>();

  for (let i = 0; i < rawCategories.length && i < 40; i++) {
    const c = rawCategories[i];
    const nameAr = cleanBoundedText(c?.nameAr, 240);
    const nameEn = cleanBoundedText(c?.nameEn, 240);
    if (!nameAr && !nameEn) continue;

    const rawId = cleanBoundedText(c?.tempId, 64) || `cat_${i + 1}`;
    const tempId = tempIdSet.has(rawId) ? `${rawId}_${i + 1}` : rawId;
    tempIdSet.add(tempId);

    const pathArRaw = Array.isArray(c?.pathAr)
      ? c.pathAr.map((p) => cleanBoundedText(p, 160)).filter(Boolean).slice(0, 5)
      : [];
    const pathAr = pathArRaw.length > 0 ? pathArRaw : [nameAr || nameEn];

    const matched =
      existingByNorm.get(normCat(nameAr)) ||
      existingByNorm.get(normCat(nameEn)) ||
      null;

    categories.push({
      tempId,
      nameAr: nameAr || nameEn,
      nameEn,
      parentTempId: c?.parentTempId ? cleanBoundedText(c.parentTempId, 64) : null,
      pathAr,
      description: cleanBoundedText(c?.description, 1800),
      matchedExistingId: matched?.id || null,
      selected: true,
    });
  }

  // Ensure parentTempId validity & auto-create path nodes if missing
  const byTempId = new Map(categories.map((c) => [c.tempId, c]));
  for (const c of categories) {
    if (c.parentTempId && (!byTempId.has(c.parentTempId) || c.parentTempId === c.tempId)) {
      c.parentTempId = null;
    }
  }

  const validSeverity = new Set(['major', 'moderate', 'minor', 'info', 'unknown']);
  const rawDrugs = Array.isArray(raw?.drugs) ? raw!.drugs! : [];
  const drugs: BatchImportDrugOutput[] = [];

  for (let i = 0; i < rawDrugs.length && i < 35; i++) {
    const d = rawDrugs[i] || {};
    const rawBrand = cleanBoundedText(d.brandName, 500);
    const rawGeneric = cleanBoundedText(d.genericName, 500);
    const rawIngredients = Array.isArray(d.ingredients) ? d.ingredients : [];

    const ingredients = rawIngredients
      .map((item) => {
        const obj = (item || {}) as Record<string, unknown>;
        return {
          name: cleanBoundedText(obj.name, 200),
          strength: cleanBoundedText(obj.strength, 80),
          unit: cleanBoundedText(obj.unit, 40) || undefined,
          percentage: cleanBoundedText(obj.percentage, 40) || undefined,
        };
      })
      .filter((x) => x.name.length > 0)
      .slice(0, 12);

    const genericName =
      sanitizeEnglishIdentityField(rawGeneric) ||
      rawGeneric ||
      (ingredients[0]?.name ? ingredients.map((x) => x.name).join(' / ').slice(0, 480) : '');
    const brandName = sanitizeEnglishIdentityField(rawBrand) || rawBrand;

    if (!brandName && !genericName && ingredients.length === 0) {
      continue;
    }

    const interactions = (Array.isArray(d.interactions) ? d.interactions : [])
      .map((ix) => {
        const obj = (ix || {}) as Record<string, unknown>;
        const sub = cleanBoundedText(obj.interactingSubstance, 200);
        const desc = cleanBoundedText(obj.description, 1500);
        if (!sub || !desc) return null;
        const sevRaw = String(obj.severity || 'moderate');
        return {
          interactingSubstance: sub,
          severity: (validSeverity.has(sevRaw) ? sevRaw : 'moderate') as
            | 'major'
            | 'moderate'
            | 'minor'
            | 'info'
            | 'unknown',
          description: desc,
          mechanism: cleanBoundedText(obj.mechanism, 800) || undefined,
          effect: cleanBoundedText(obj.effect, 800) || undefined,
          recommendation: cleanBoundedText(obj.recommendation, 800) || undefined,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .slice(0, 12);

    const suggestedCategoryPath = Array.isArray(d.suggestedCategoryPath)
      ? d.suggestedCategoryPath.map((s) => cleanBoundedText(s, 140)).filter(Boolean).slice(0, 5)
      : [];

    let matchedExistingCategoryId: string | null = null;
    if (typeof d.matchedExistingCategoryId === 'string' && existingById.has(d.matchedExistingCategoryId)) {
      matchedExistingCategoryId = d.matchedExistingCategoryId;
    } else if (suggestedCategoryPath.length > 0) {
      for (let idx = suggestedCategoryPath.length - 1; idx >= 0; idx--) {
        const hit = existingByNorm.get(normCat(suggestedCategoryPath[idx]));
        if (hit) {
          matchedExistingCategoryId = hit.id;
          break;
        }
      }
    }

    const matchedCategoryTempId =
      typeof d.matchedCategoryTempId === 'string' && byTempId.has(d.matchedCategoryTempId)
        ? d.matchedCategoryTempId
        : null;

    const confRaw = String(d.confidence || 'medium');
    const confidence: 'high' | 'medium' | 'low' =
      confRaw === 'high' || confRaw === 'low' ? confRaw : 'medium';

    const priceClean = cleanBoundedText(d.price, 60).replace(/[^0-9.]/g, '');

    drugs.push({
      tempId: `drug_${i + 1}_${Date.now().toString(36)}`,
      brandName,
      genericName,
      ingredients,
      fullComposition: cleanBoundedText(d.fullComposition, 2000),
      excipients: cleanBoundedText(d.excipients, 2000),
      packSize: cleanBoundedText(d.packSize, 160),
      dosageForm: cleanBoundedText(d.dosageForm, 160),
      strength: cleanBoundedText(d.strength, 160),
      dosage: cleanBoundedText(d.dosage, 4500),
      adultDose: cleanBoundedText(d.adultDose, 3000),
      pediatricDose: cleanBoundedText(d.pediatricDose, 3000),
      weightBasedDose: cleanBoundedText(d.weightBasedDose, 2000),
      geriatricDose: cleanBoundedText(d.geriatricDose, 2000),
      renalDose: cleanBoundedText(d.renalDose, 2000),
      hepaticDose: cleanBoundedText(d.hepaticDose, 2000),
      dosingFrequency: cleanBoundedText(d.dosingFrequency, 500),
      treatmentDuration: cleanBoundedText(d.treatmentDuration, 500),
      maxDose: cleanBoundedText(d.maxDose, 500),
      administration: cleanBoundedText(d.administration, 1500),
      administrationInstructions: cleanBoundedText(d.administrationInstructions, 2000),
      overdoseManagement: cleanBoundedText(d.overdoseManagement, 3000),
      mechanismOfAction: cleanBoundedText(d.mechanismOfAction, 5000),
      pharmacodynamics: cleanBoundedText(d.pharmacodynamics, 5000),
      pharmacokinetics: cleanBoundedText(d.pharmacokinetics, 5000),
      indications: cleanBoundedText(d.indications, 5000),
      contraindications: cleanBoundedText(d.contraindications, 5000),
      warningsAndPrecautions: cleanBoundedText(d.warningsAndPrecautions, 5000),
      sideEffects: cleanBoundedText(d.sideEffects, 5000),
      adverseReactions: cleanBoundedText(d.adverseReactions, 5000),
      pregnancy: cleanBoundedText(d.pregnancy, 2500),
      lactation: cleanBoundedText(d.lactation, 2500),
      pediatricUse: cleanBoundedText(d.pediatricUse, 2500),
      geriatricUse: cleanBoundedText(d.geriatricUse, 2500),
      renalImpairment: cleanBoundedText(d.renalImpairment, 2500),
      hepaticImpairment: cleanBoundedText(d.hepaticImpairment, 2500),
      overdose: cleanBoundedText(d.overdose, 3000),
      monitoringParameters: cleanBoundedText(d.monitoringParameters, 3000),
      interactions,
      manufacturer: cleanBoundedText(d.manufacturer, 240),
      marketingCompany: cleanBoundedText(d.marketingCompany, 240),
      countryOfOrigin: cleanBoundedText(d.countryOfOrigin, 160),
      registrationNumber: cleanBoundedText(d.registrationNumber, 120),
      price: priceClean,
      currency: priceClean ? cleanBoundedText(d.currency, 16) || 'SAR' : '',
      pharmacistNotes: cleanBoundedText(d.pharmacistNotes, 4000),
      barcode: cleanBoundedText(d.barcode, 120).replace(/\s+/g, ''),
      suggestedCategoryPath,
      matchedCategoryTempId,
      matchedExistingCategoryId,
      categoryReason: cleanBoundedText(d.categoryReason, 400),
      confidence,
      confidenceReason: cleanBoundedText(d.confidenceReason, 400),
      selected: true,
    });
  }

  let kind: BatchImportAnalysisOutput['kind'] = 'drug_list';
  if (raw?.kind === 'single_drug' && drugs.length === 1 && categories.length <= 1) {
    kind = 'single_drug';
  } else if (raw?.kind === 'category_tree' || (categories.length > 0 && drugs.length === 0)) {
    kind = 'category_tree';
  } else if (drugs.length === 1 && categories.length === 0) {
    kind = 'single_drug';
  }

  const warnings = Array.isArray(raw?.warnings)
    ? raw!.warnings!.map((w) => cleanBoundedText(w, 400)).filter(Boolean).slice(0, 10)
    : [];

  return {
    kind,
    summaryAr:
      cleanBoundedText(raw?.summaryAr, 600) ||
      `تم استخراج ${drugs.length} دواء و${categories.length} تصنيف للمراجعة قبل الاعتماد.`,
    categories,
    drugs,
    warnings,
    aiMeta,
    usedVisionOcr,
  };
}

function normalizeStrengthLite(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/ملغ|مجم/g, 'mg')
    .replace(/ميكروغرام|مكجم/g, 'mcg')
    .replace(/غرام|جم/g, 'g')
    .replace(/مل/g, 'ml');
}

export async function completeDrugProfileWithSources(params: {
  drug: {
    brandName?: string;
    genericName?: string;
    ingredients?: Array<{ name: string; strength: string; unit?: string }>;
    dosageForm?: string;
    strength?: string;
    packSize?: string;
    manufacturer?: string;
    barcode?: string;
  };
  missingFields: string[];
  existingCategories: ImportExistingCategoryInput[];
  fdaMatch: CompletionFdaMatch | null;
  sfdaMeta: CompletionSfdaMatch | null;
  medline: { source: CompletionExternalSource | null; summary: string };
  pubmed: CompletionExternalSource[];
  ai: GoogleGenAI | null;
  primaryModelId: string;
  parseJsonBlock: (rawText: string) => unknown;
  sanitizeHttpUrl: (rawUrl: string) => string;
  enginePreference?: AiEnginePreference;
  preferredModelId?: string | 'auto';
}): Promise<ProfileCompletionOutput> {
  const missingSet = new Set(
    (params.missingFields || [])
      .map((f) => String(f || '').trim())
      .filter((f) => f && f !== 'images' && f !== 'barcode')
  );

  if (missingSet.size === 0) {
    return {
      status: 'ok',
      identitySummaryAr: 'جميع الحقول المستهدفة مكتملة بالفعل.',
      identityConfirmed: true,
      suggestions: [],
      sources: [],
      aiProviderMeta: null,
      checkedMissingCount: 0,
      warnings: [],
    };
  }

  const brandName = cleanBoundedText(params.drug.brandName, 200);
  const genericName = cleanBoundedText(params.drug.genericName, 200);
  const strength = cleanBoundedText(params.drug.strength, 100);
  const dosageForm = cleanBoundedText(params.drug.dosageForm, 100);
  const manufacturer = cleanBoundedText(params.drug.manufacturer, 150);
  const barcode = cleanBoundedText(params.drug.barcode, 128);
  const ingSummary = (params.drug.ingredients || [])
    .map((i) => `${i.name}${i.strength ? ` ${i.strength}${i.unit ? ` ${i.unit}` : ''}` : ''}`)
    .filter(Boolean)
    .join(' + ');

  const identityLabel = [genericName || ingSummary || brandName, strength, dosageForm, manufacturer]
    .filter(Boolean)
    .join(' · ');

  const sources: CompletionExternalSource[] = [];
  if (params.fdaMatch?.url) {
    const cleanUrl = params.sanitizeHttpUrl(params.fdaMatch.url);
    if (cleanUrl) {
      sources.push({
        sourceName: 'DailyMed / U.S. FDA Label',
        sourceType: 'DailyMed',
        publicationTitle: `${params.fdaMatch.genericName || params.fdaMatch.brandName} Label`,
        url: cleanUrl,
        publishedDate: params.fdaMatch.effectiveDate || '',
        supportedSections: ['الاستخدامات', 'الجرعة', 'الآلية', 'الموانع والتحذيرات'],
      });
    }
  }
  if (params.sfdaMeta?.sourceUrl) {
    const cleanUrl = params.sanitizeHttpUrl(params.sfdaMeta.sourceUrl);
    if (cleanUrl) {
      sources.push({
        sourceName: params.sfdaMeta.sourceName || 'هيئة الغذاء والدواء SFDA',
        sourceType: 'Other',
        publicationTitle: `${brandName || genericName} — SFDA / Pharmacy Reference`,
        url: cleanUrl,
        publishedDate: params.sfdaMeta.updatedAt || '',
        supportedSections: ['السعر', 'رقم التسجيل', 'الشركة المصنعة'],
      });
    }
  }
  if (params.medline.source?.url) {
    sources.push(params.medline.source);
  }
  for (const pm of params.pubmed) {
    if (!sources.some((s) => s.url === pm.url)) {
      sources.push(pm);
    }
  }

  const warnings: string[] = [];
  let fdaConflictWarning = '';
  if (params.fdaMatch) {
    const normInputForm = normCat(dosageForm);
    const normFdaForm = normCat(params.fdaMatch.dosageForm || '');
    if (normInputForm && normFdaForm && !normFdaForm.includes(normInputForm) && !normInputForm.includes(normFdaForm)) {
      fdaConflictWarning = `تنبيه تطابق: الشكل الدوائي في مرجع FDA (${params.fdaMatch.dosageForm}) قد يختلف عن المسجل (${dosageForm}).`;
      warnings.push(fdaConflictWarning);
    }
  }

  let sfdaConflictWarning = '';
  if (params.sfdaMeta?.product) {
    const sfdaStr = normalizeStrengthLite(params.sfdaMeta.product.strength || '');
    const inpStr = normalizeStrengthLite(strength);
    if (sfdaStr && inpStr && sfdaStr !== inpStr) {
      sfdaConflictWarning = `تنبيه تطابق السعر/العبوة: التركيز في نتيجة SFDA (${params.sfdaMeta.product.strength}) مختلف عن (${strength}).`;
      warnings.push(sfdaConflictWarning);
    }
  }

  const targetKeys = Array.from(missingSet);
  const fdaExcerpt = params.fdaMatch
    ? `
OFFICIAL FDA/DAILYMED DATA (${params.fdaMatch.url}):
- Brand: ${params.fdaMatch.brandName}, Generic: ${params.fdaMatch.genericName}, Dosage Form: ${params.fdaMatch.dosageForm}, Route: ${params.fdaMatch.route}
- Manufacturer: ${params.fdaMatch.manufacturer}
- Inactive ingredients: ${params.fdaMatch.inactiveIngredientsRaw}
- How supplied / Pack: ${params.fdaMatch.howSuppliedRaw}
- Indications: ${params.fdaMatch.indicationsRaw}
- Dosage & Admin: ${params.fdaMatch.dosageRaw}
- Mechanism: ${params.fdaMatch.mechanismRaw}
- Pharmacodynamics: ${params.fdaMatch.pharmacodynamicsRaw}
- Pharmacokinetics: ${params.fdaMatch.pharmacokineticsRaw}
- Contraindications: ${params.fdaMatch.contraindicationsRaw}
- Warnings: ${params.fdaMatch.warningsRaw}
- Adverse reactions: ${params.fdaMatch.adverseRaw}
- Interactions: ${params.fdaMatch.interactionsRaw}
- Pregnancy: ${params.fdaMatch.pregnancyRaw}
- Lactation: ${params.fdaMatch.lactationRaw}
- Pediatric Use: ${params.fdaMatch.pediatricUseRaw}
- Geriatric Use: ${params.fdaMatch.geriatricUseRaw}
- Renal/Hepatic Specific Populations: ${params.fdaMatch.specificPopulationsRaw}
- Overdosage: ${params.fdaMatch.overdosageRaw}`
    : 'No exact FDA label pre-fetched.';

  const sfdaExcerpt = params.sfdaMeta
    ? `SFDA / PRICE DATA (${params.sfdaMeta.sourceUrl}): price=${params.sfdaMeta.officialPrice || ''}, currency=${params.sfdaMeta.currency}, reg=${params.sfdaMeta.registrationNumber || ''}, manufacturer=${params.sfdaMeta.product?.manufacturer || ''}, packSize=${params.sfdaMeta.product?.packSize || ''}, country=${params.sfdaMeta.product?.countryOfOrigin || ''}`
    : '';

  const completionPrompt = `
You are a senior clinical pharmacologist completing ONLY the missing fields of an existing drug record.

TARGET DRUG IDENTITY (MUST MATCH STRICTLY — generic name + strength + dosage form + manufacturer if given):
- Brand Name: "${brandName}"
- Generic Name: "${genericName}"
- Active Ingredients: "${ingSummary}"
- Strength: "${strength}"
- Dosage Form: "${dosageForm}"
- Pack Size: "${cleanBoundedText(params.drug.packSize, 80)}"
- Manufacturer: "${manufacturer}"
- Barcode: "${barcode}"

REQUESTED MISSING FIELD KEYS ONLY (DO NOT return keys outside this list):
${JSON.stringify(targetKeys)}

PRE-FETCHED SCIENTIFIC SOURCES:
${fdaExcerpt}
${sfdaExcerpt}
${params.medline.summary ? `NIH MEDLINEPLUS:\n${params.medline.summary}` : ''}

STRICT INSTRUCTIONS:
1. Fill ONLY keys present in REQUESTED MISSING FIELD KEYS.
2. Verify identity strictly (generic name + strength + dosage form). If a retrieved figure applies to a different strength or salt, clearly warn in "conflictWarning" and mark confidence "medium".
3. Write clinical explanations in accurate, professional Arabic medical terminology (keeping numeric doses/units intact and English scientific receptor/enzyme/drug names in parentheses where useful). Keep brandName / genericName in English.
4. For "categoryId", choose ONLY the exact matching id from EXISTING CATEGORIES below if clearly appropriate, otherwise omit it:
${params.existingCategories.slice(0, 80).map((c) => `- id="${c.id}" | ${c.pathAr || c.nameAr} (${c.pathEn || c.nameEn})`).join('\n')}
5. For "ingredients", format proposedValue as JSON string or readable composition list if requested; for "interactions", return concise structured text summary per drug with severity in Arabic (شديد/متوسط/بسيط).
6. For "price" or "registrationNumber", ONLY propose values confirmed by official SFDA / verified pharmacy / packaging sources — NEVER guess or invent a price!
7. Attach the real "sourceName" and "sourceUrl" for each suggestion.

Output ONLY valid JSON:
{
  "identityConfirmed": true,
  "warnings": [],
  "items": [
    {
      "fieldKey": "indications",
      "proposedValue": "...",
      "sourceName": "DailyMed / U.S. FDA Label",
      "sourceUrl": "https://...",
      "confidence": "high",
      "conflictWarning": "",
      "noteAr": ""
    }
  ]
}
`.trim();

  type RawCompletionPayload = {
    identityConfirmed?: boolean;
    warnings?: string[];
    items?: Array<{
      fieldKey?: string;
      proposedValue?: unknown;
      sourceName?: string;
      sourceUrl?: string;
      confidence?: string;
      conflictWarning?: string;
      noteAr?: string;
    }>;
  };

  let parsed: RawCompletionPayload | null = null;
  let aiMeta: AiExecutionMeta | null = null;
  const groundingUrls: string[] = [];

  // First try Gemini 4 with Google Search grounding when Gemini is available and enginePreference allows
  const tryGroundedGemini =
    Boolean(params.ai) &&
    (params.enginePreference === undefined ||
      params.enginePreference === 'auto' ||
      params.enginePreference === 'gemini' ||
      params.enginePreference === 'combined');

  if (tryGroundedGemini && params.ai) {
    try {
      const started = Date.now();
      const response = await params.ai.models.generateContent({
        model: params.primaryModelId,
        contents: completionPrompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      });
      const chunks =
        (
          response.candidates?.[0]?.groundingMetadata as
            | { groundingChunks?: Array<{ web?: { uri?: string; title?: string } }> }
            | undefined
        )?.groundingChunks || [];
      for (const ch of chunks) {
        const u = params.sanitizeHttpUrl(ch?.web?.uri || '');
        if (u) {
          groundingUrls.push(u);
          if (!sources.some((s) => s.url === u)) {
            sources.push({
              sourceName: ch?.web?.title || 'مصدر بحثي عبر Google Search',
              sourceType: 'Other',
              publicationTitle: ch?.web?.title || u,
              url: u,
              publishedDate: '',
              supportedSections: ['استكمال الحقول الناقصة'],
            });
          }
        }
      }
      const rawObj = params.parseJsonBlock(response.text || '') as RawCompletionPayload;
      if (rawObj && Array.isArray(rawObj.items)) {
        parsed = rawObj;
        aiMeta = {
          providerId: 'gemini',
          providerName: 'Gemini Grounded Search',
          modelId: params.primaryModelId,
          latencyMs: Date.now() - started,
          isFreeTier: true,
          estimatedSpendSar: 0,
          spendLimitSar: 0,
          failoverOccurred: false,
          attempts: [
            {
              providerId: 'gemini',
              providerName: 'Gemini Grounded Search',
              modelId: params.primaryModelId,
              outcome: 'success',
              latencyMs: Date.now() - started,
            },
          ],
        };
      }
    } catch {
      // Fall back smoothly to multi-provider text JSON router below
    }
  }

  if (!parsed) {
    const routed = await routeFreeAiTextJson<RawCompletionPayload>({
      systemPrompt:
        'You are a senior clinical pharmacology assistant completing ONLY missing fields of a drug record strictly from evidence. Output strictly valid JSON.',
      userPrompt: completionPrompt,
      enginePreference: params.enginePreference,
      taskComplexity: 'complex',
      preferredModelId: params.preferredModelId,
      geminiCaller: async (geminiClient, modelId) => {
        const res = await geminiClient.models.generateContent({
          model: modelId,
          contents: completionPrompt,
          config: { responseMimeType: 'application/json' },
        });
        return res.text;
      },
      timeoutMs: 36_000,
    });
    parsed = routed.data;
    aiMeta = routed.meta;
  }

  const rawItems = Array.isArray(parsed?.items) ? parsed!.items! : [];
  const primaryFallbackUrl =
    sources[0]?.url || groundingUrls[0] || '';
  const primaryFallbackSourceName =
    sources[0]?.sourceName || 'مقترح علمي موثق بالذكاء الاصطناعي';

  const seenFields = new Set<string>();
  const draftSuggestions: FieldCompletionSuggestionItem[] = [];

  for (const item of rawItems) {
    const fieldKey = cleanBoundedText(item?.fieldKey, 64);
    if (!fieldKey || !missingSet.has(fieldKey) || seenFields.has(fieldKey)) continue;

    let proposedValue = '';
    if (typeof item.proposedValue === 'string') {
      proposedValue = item.proposedValue.trim();
    } else if (Array.isArray(item.proposedValue) || (item.proposedValue && typeof item.proposedValue === 'object')) {
      proposedValue = JSON.stringify(item.proposedValue);
    }

    if (!proposedValue) continue;
    if (fieldKey === 'brandName' || fieldKey === 'genericName') {
      proposedValue = sanitizeEnglishIdentityField(proposedValue) || proposedValue.slice(0, 480);
    }
    if (fieldKey === 'price') {
      proposedValue = proposedValue.replace(/[^0-9.]/g, '');
      if (!proposedValue) continue;
    }

    seenFields.add(fieldKey);
    const cleanUrl = params.sanitizeHttpUrl(item.sourceUrl || '') || primaryFallbackUrl;
    const confRaw = String(item.confidence || 'medium');
    const confidence: 'high' | 'medium' | 'low' =
      confRaw === 'high' || confRaw === 'low' ? confRaw : 'medium';

    const autoConflict =
      ['price', 'registrationNumber', 'packSize', 'manufacturer'].includes(fieldKey)
        ? sfdaConflictWarning
        : fdaConflictWarning;

    draftSuggestions.push({
      fieldKey,
      fieldLabelAr: FIELD_ARABIC_LABELS[fieldKey] || fieldKey,
      proposedValue: proposedValue.slice(0, 9500),
      sourceName: cleanBoundedText(item.sourceName, 160) || primaryFallbackSourceName,
      sourceUrl: cleanUrl,
      sourceDate: params.fdaMatch?.effectiveDate || params.sfdaMeta?.updatedAt || undefined,
      confidence,
      conflictWarning: cleanBoundedText(item.conflictWarning, 400) || autoConflict || undefined,
      noteAr: cleanBoundedText(item.noteAr, 400) || undefined,
    });
  }

  // Ensure deterministic SFDA price / registrationNumber suggestions are offered if AI omitted them
  if (missingSet.has('price') && !seenFields.has('price') && params.sfdaMeta?.officialPrice) {
    draftSuggestions.push({
      fieldKey: 'price',
      fieldLabelAr: FIELD_ARABIC_LABELS.price,
      proposedValue: params.sfdaMeta.officialPrice,
      sourceName: params.sfdaMeta.sourceName || 'هيئة الغذاء والدواء SFDA',
      sourceUrl: params.sanitizeHttpUrl(params.sfdaMeta.sourceUrl || ''),
      sourceDate: params.sfdaMeta.updatedAt || undefined,
      confidence: sfdaConflictWarning ? 'medium' : 'high',
      conflictWarning: sfdaConflictWarning || undefined,
    });
    seenFields.add('price');
  }
  if (
    missingSet.has('registrationNumber') &&
    !seenFields.has('registrationNumber') &&
    params.sfdaMeta?.registrationNumber
  ) {
    draftSuggestions.push({
      fieldKey: 'registrationNumber',
      fieldLabelAr: FIELD_ARABIC_LABELS.registrationNumber,
      proposedValue: params.sfdaMeta.registrationNumber,
      sourceName: params.sfdaMeta.sourceName || 'هيئة الغذاء والدواء SFDA',
      sourceUrl: params.sanitizeHttpUrl(params.sfdaMeta.sourceUrl || ''),
      sourceDate: params.sfdaMeta.updatedAt || undefined,
      confidence: sfdaConflictWarning ? 'medium' : 'high',
      conflictWarning: sfdaConflictWarning || undefined,
    });
    seenFields.add('registrationNumber');
  }

  // Translate any English-heavy narrative fields cleanly to Arabic while skipping identifiers
  const nonTranslatedKeys = new Set(['brandName', 'genericName', 'categoryId', 'price', 'registrationNumber', 'ingredients', 'interactions']);
  const toTranslate: Record<string, string> = {};
  for (const sug of draftSuggestions) {
    if (!nonTranslatedKeys.has(sug.fieldKey) && /[A-Za-z]{4,}/.test(sug.proposedValue) && !/[\u0600-\u06FF]{4,}/.test(sug.proposedValue)) {
      toTranslate[sug.fieldKey] = sug.proposedValue;
    }
  }
  if (Object.keys(toTranslate).length > 0) {
    try {
      const trRes = await autoTranslateDrugFieldsBatch({
        fields: toTranslate,
        protectedTerms: [brandName, genericName],
      });
      for (const sug of draftSuggestions) {
        if (trRes.translated[sug.fieldKey]) {
          sug.proposedValue = trRes.translated[sug.fieldKey];
        }
      }
    } catch {
      // Keep original text if translator is unavailable
    }
  }

  const parsedWarnings = Array.isArray(parsed?.warnings)
    ? parsed!.warnings!.map((w) => cleanBoundedText(w, 400)).filter(Boolean)
    : [];

  return {
    status: 'ok',
    identitySummaryAr: identityLabel || 'ملف الدواء الحالي',
    identityConfirmed: parsed?.identityConfirmed !== false,
    suggestions: draftSuggestions,
    sources,
    aiProviderMeta: aiMeta,
    checkedMissingCount: targetKeys.length,
    warnings: Array.from(new Set([...warnings, ...parsedWarnings])).slice(0, 8),
  };
}

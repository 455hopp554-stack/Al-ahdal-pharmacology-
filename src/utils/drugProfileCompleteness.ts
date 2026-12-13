import { DRUG_FIELD_ARABIC_LABELS } from '../types/smartEntry';
import { hasRichTextContent } from './richText';

export type CompletenessDomainId =
  | 'basic'
  | 'categories'
  | 'composition'
  | 'dosage'
  | 'clinical'
  | 'interactions'
  | 'commercial'
  | 'images';

export interface CompletenessDomainResult {
  id: CompletenessDomainId;
  label: string;
  filled: number;
  total: number;
  percent: number;
  missingFields: string[];
  missingLabels: string[];
}

export interface DrugProfileCompletenessReport {
  overallPercent: number;
  totalFilled: number;
  totalFields: number;
  domains: CompletenessDomainResult[];
  missingCoreFields: string[];
  allMissingFields: string[];
}

export interface DrugCompletenessInput {
  brandName?: string;
  genericName?: string;
  barcode?: string;
  categoryId?: string | null;
  ingredients?: Array<{ name?: string; strength?: string }>;
  fullComposition?: string;
  excipients?: string;
  dosageForm?: string;
  strength?: string;
  packSize?: string;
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
  indications?: string;
  mechanismOfAction?: string;
  pharmacodynamics?: string;
  pharmacokinetics?: string;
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
  interactions?: Array<{ interactingSubstance?: string; description?: string; effect?: string }>;
  manufacturer?: string;
  marketingCompany?: string;
  countryOfOrigin?: string;
  registrationNumber?: string;
  price?: string;
  imagesCount?: number;
}

function hasText(val?: string | null): boolean {
  return hasRichTextContent(val);
}

export function evaluateDrugProfileCompleteness(
  input: DrugCompletenessInput
): DrugProfileCompletenessReport {
  const hasIngredients = Boolean(
    input.ingredients && input.ingredients.some((i) => hasText(i.name))
  );
  const hasInteractions = Boolean(
    input.interactions &&
      input.interactions.some(
        (i) => hasText(i.interactingSubstance) && (hasText(i.description) || hasText(i.effect))
      )
  );
  const hasImages = (input.imagesCount ?? 0) > 0;

  const domainSpecs: Array<{
    id: CompletenessDomainId;
    label: string;
    checks: Array<{ key: string; ok: boolean; core?: boolean }>;
  }> = [
    {
      id: 'basic',
      label: 'البيانات الأساسية',
      checks: [
        { key: 'brandName', ok: hasText(input.brandName), core: true },
        { key: 'genericName', ok: hasText(input.genericName), core: true },
        { key: 'barcode', ok: hasText(input.barcode) },
      ],
    },
    {
      id: 'categories',
      label: 'التصنيفات',
      checks: [{ key: 'categoryId', ok: Boolean(input.categoryId), core: true }],
    },
    {
      id: 'composition',
      label: 'التركيب',
      checks: [
        { key: 'ingredients', ok: hasIngredients, core: true },
        { key: 'dosageForm', ok: hasText(input.dosageForm), core: true },
        { key: 'strength', ok: hasText(input.strength), core: true },
        { key: 'fullComposition', ok: hasText(input.fullComposition) },
        { key: 'excipients', ok: hasText(input.excipients) },
        { key: 'packSize', ok: hasText(input.packSize) },
      ],
    },
    {
      id: 'dosage',
      label: 'الجرعات',
      checks: [
        { key: 'dosage', ok: hasText(input.dosage), core: true },
        { key: 'administration', ok: hasText(input.administration), core: true },
        { key: 'adultDose', ok: hasText(input.adultDose), core: true },
        { key: 'pediatricDose', ok: hasText(input.pediatricDose) },
        { key: 'weightBasedDose', ok: hasText(input.weightBasedDose) },
        { key: 'geriatricDose', ok: hasText(input.geriatricDose) },
        { key: 'renalDose', ok: hasText(input.renalDose) },
        { key: 'hepaticDose', ok: hasText(input.hepaticDose) },
        { key: 'dosingFrequency', ok: hasText(input.dosingFrequency) },
        { key: 'treatmentDuration', ok: hasText(input.treatmentDuration) },
        { key: 'maxDose', ok: hasText(input.maxDose) },
        { key: 'administrationInstructions', ok: hasText(input.administrationInstructions) },
        { key: 'overdoseManagement', ok: hasText(input.overdoseManagement) },
      ],
    },
    {
      id: 'clinical',
      label: 'المعلومات السريرية',
      checks: [
        { key: 'indications', ok: hasText(input.indications), core: true },
        { key: 'mechanismOfAction', ok: hasText(input.mechanismOfAction), core: true },
        { key: 'contraindications', ok: hasText(input.contraindications), core: true },
        { key: 'sideEffects', ok: hasText(input.sideEffects), core: true },
        { key: 'warningsAndPrecautions', ok: hasText(input.warningsAndPrecautions) },
        { key: 'adverseReactions', ok: hasText(input.adverseReactions) },
        { key: 'pharmacodynamics', ok: hasText(input.pharmacodynamics) },
        { key: 'pharmacokinetics', ok: hasText(input.pharmacokinetics) },
        { key: 'pregnancy', ok: hasText(input.pregnancy) },
        { key: 'lactation', ok: hasText(input.lactation) },
        { key: 'pediatricUse', ok: hasText(input.pediatricUse) },
        { key: 'geriatricUse', ok: hasText(input.geriatricUse) },
        { key: 'renalImpairment', ok: hasText(input.renalImpairment) },
        { key: 'hepaticImpairment', ok: hasText(input.hepaticImpairment) },
        { key: 'overdose', ok: hasText(input.overdose) },
        { key: 'monitoringParameters', ok: hasText(input.monitoringParameters) },
      ],
    },
    {
      id: 'interactions',
      label: 'التداخلات',
      checks: [{ key: 'interactions', ok: hasInteractions, core: true }],
    },
    {
      id: 'commercial',
      label: 'البيانات التجارية',
      checks: [
        { key: 'manufacturer', ok: hasText(input.manufacturer), core: true },
        { key: 'marketingCompany', ok: hasText(input.marketingCompany) },
        { key: 'countryOfOrigin', ok: hasText(input.countryOfOrigin) },
        { key: 'registrationNumber', ok: hasText(input.registrationNumber) },
        { key: 'price', ok: hasText(input.price) },
      ],
    },
    {
      id: 'images',
      label: 'الصور',
      checks: [{ key: 'images', ok: hasImages, core: true }],
    },
  ];

  let totalFilled = 0;
  let totalFields = 0;
  const missingCoreFields: string[] = [];
  const allMissingFields: string[] = [];

  const domains: CompletenessDomainResult[] = domainSpecs.map((spec) => {
    const filled = spec.checks.filter((c) => c.ok).length;
    const total = spec.checks.length;
    totalFilled += filled;
    totalFields += total;

    const missingFields = spec.checks.filter((c) => !c.ok).map((c) => c.key);
    for (const c of spec.checks) {
      if (!c.ok) {
        allMissingFields.push(c.key);
        if (c.core) missingCoreFields.push(c.key);
      }
    }

    return {
      id: spec.id,
      label: spec.label,
      filled,
      total,
      percent: total > 0 ? Math.round((filled / total) * 100) : 0,
      missingFields,
      missingLabels: missingFields.map((k) => DRUG_FIELD_ARABIC_LABELS[k] || k),
    };
  });

  const overallPercent = totalFields > 0 ? Math.round((totalFilled / totalFields) * 100) : 0;

  return {
    overallPercent,
    totalFilled,
    totalFields,
    domains,
    missingCoreFields,
    allMissingFields,
  };
}

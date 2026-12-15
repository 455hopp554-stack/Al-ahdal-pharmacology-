import type { DrugFull, DrugInteraction, MedicalReference } from '../types/pharmacology';
import type { ExternalSourceRef } from '../types/smartEntry';
import type { ApprovedFieldSuggestion } from '../components/DrugAiCompletionModal';
import {
  generateId,
  saveDrug,
  saveMedicalReference,
  type DrugSavePayload,
} from '../db/database';
import { hasRichTextContent } from './richText';

export function parseProposedIngredients(
  raw: string
): Array<{ id: string; name: string; strength: string; unit: string | undefined; percentage: string | undefined }> {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed
          .map((x) => {
            const obj = (x || {}) as Record<string, unknown>;
            return {
              id: generateId(),
              name: typeof obj.name === 'string' ? obj.name.trim() : '',
              strength: typeof obj.strength === 'string' ? obj.strength.trim() : '',
              unit: typeof obj.unit === 'string' ? obj.unit.trim() : undefined,
              percentage: typeof obj.percentage === 'string' ? obj.percentage.trim() : undefined,
            };
          })
          .filter((i) => i.name.length > 0);
      }
    } catch {
      // Fallback to text split below
    }
  }
  return trimmed
    .split(/[\n+]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 8)
    .map((part) => ({
      id: generateId(),
      name: part.replace(/\d+.*$/, '').trim() || part,
      strength: part.match(/\d[\d./\s]*(?:mg|mcg|g|ml|iu|%)?/i)?.[0]?.trim() || '',
      unit: undefined,
      percentage: undefined,
    }));
}

export function parseProposedInteractions(
  raw: string,
  sourceName: string,
  sourceUrl: string
): Array<{
  id: string;
  interactingSubstance: string;
  severity: DrugInteraction['severity'];
  description: string;
  mechanism: string | undefined;
  effect: string | undefined;
  recommendation: string | undefined;
  sourceName: string | undefined;
  sourceUrl: string | undefined;
}> {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const items: Array<{
          id: string;
          interactingSubstance: string;
          severity: DrugInteraction['severity'];
          description: string;
          mechanism: string | undefined;
          effect: string | undefined;
          recommendation: string | undefined;
          sourceName: string | undefined;
          sourceUrl: string | undefined;
        }> = [];
        for (const x of parsed) {
          const obj = (x || {}) as Record<string, unknown>;
          const sub =
            typeof obj.interactingSubstance === 'string' ? obj.interactingSubstance.trim() : '';
          const desc = typeof obj.description === 'string' ? obj.description.trim() : '';
          if (!sub || !desc) continue;
          const sevRaw = String(obj.severity || 'moderate');
          const severity: DrugInteraction['severity'] =
            sevRaw === 'major' || sevRaw === 'moderate' || sevRaw === 'minor' || sevRaw === 'info'
              ? sevRaw
              : 'moderate';
          items.push({
            id: generateId(),
            interactingSubstance: sub,
            severity,
            description: desc,
            mechanism: undefined,
            effect: undefined,
            recommendation: undefined,
            sourceName,
            sourceUrl,
          });
        }
        return items;
      }
    } catch {
      // Fallback to line parsing
    }
  }

  return trimmed
    .split(/\n+/)
    .map((line) => line.replace(/^[\-\•*\d.)\s]+/, '').trim())
    .filter((line) => line.length >= 4)
    .slice(0, 10)
    .map((line) => {
      const colonIdx = line.indexOf(':');
      const dashIdx = line.indexOf('—');
      const splitIdx = colonIdx > 1 ? colonIdx : dashIdx > 1 ? dashIdx : -1;
      const interactingSubstance =
        splitIdx > 1 ? line.slice(0, splitIdx).trim() : line.slice(0, 48).trim();
      const description = splitIdx > 1 ? line.slice(splitIdx + 1).trim() || line : line;
      const lower = line.toLowerCase();
      const severity: DrugInteraction['severity'] =
        lower.includes('شديد') || lower.includes('major') || lower.includes('خطير')
          ? 'major'
          : lower.includes('بسيط') || lower.includes('minor')
            ? 'minor'
            : 'moderate';
      return {
        id: generateId(),
        interactingSubstance,
        severity,
        description,
        mechanism: undefined,
        effect: undefined,
        recommendation: undefined,
        sourceName,
        sourceUrl,
      };
    });
}

export async function persistApprovedCompletionToExistingDrug(params: {
  drug: DrugFull;
  existingReferences?: MedicalReference[];
  suggestions: ApprovedFieldSuggestion[];
  sources: ExternalSourceRef[];
  addReferences: boolean;
}): Promise<void> {
  const { drug, suggestions, sources, addReferences, existingReferences = [] } = params;
  if (suggestions.length === 0) return;

  const sugMap = new Map<string, ApprovedFieldSuggestion>(
    suggestions.map((s) => [s.fieldKey, s])
  );

  // Strictly preserve any existing non-empty fields
  const pickOnlyIfEmpty = (key: keyof DrugFull): string => {
    const currentVal = typeof drug[key] === 'string' ? (drug[key] as string) : '';
    if (hasRichTextContent(currentVal)) return currentVal;
    const incoming = sugMap.get(String(key))?.value;
    return incoming ? incoming.trim() : currentVal;
  };

  let nextCategoryId = drug.categoryId;
  if (!nextCategoryId && sugMap.has('categoryId')) {
    nextCategoryId = sugMap.get('categoryId')!.value || null;
  }

  let nextIngredients = drug.ingredients.map((i) => ({
    id: i.id,
    name: i.name,
    strength: i.strength,
    unit: i.unit,
    percentage: i.percentage,
  }));
  if (nextIngredients.length === 0 && sugMap.has('ingredients')) {
    const parsedIngs = parseProposedIngredients(sugMap.get('ingredients')!.value);
    if (parsedIngs.length > 0) nextIngredients = parsedIngs;
  }

  let nextInteractions = drug.interactions.map((ix) => ({
    id: ix.id,
    interactingSubstance: ix.interactingSubstance,
    severity: ix.severity,
    description: ix.description,
    mechanism: ix.mechanism,
    effect: ix.effect,
    recommendation: ix.recommendation,
    sourceName: ix.sourceName,
    sourceUrl: ix.sourceUrl,
  }));
  if (nextInteractions.length === 0 && sugMap.has('interactions')) {
    const sug = sugMap.get('interactions')!;
    const parsedIx = parseProposedInteractions(sug.value, sug.sourceName, sug.sourceUrl);
    if (parsedIx.length > 0) nextInteractions = parsedIx;
  }

  const nextPrice = pickOnlyIfEmpty('price');

  const payload: DrugSavePayload = {
    id: drug.id,
    categoryId: nextCategoryId,
    genericName: pickOnlyIfEmpty('genericName'),
    brandName: pickOnlyIfEmpty('brandName'),
    mechanismOfAction: pickOnlyIfEmpty('mechanismOfAction'),
    indications: pickOnlyIfEmpty('indications'),
    contraindications: pickOnlyIfEmpty('contraindications'),
    sideEffects: pickOnlyIfEmpty('sideEffects'),
    dosageForm: pickOnlyIfEmpty('dosageForm'),
    strength: pickOnlyIfEmpty('strength'),
    dosage: pickOnlyIfEmpty('dosage'),
    administration: pickOnlyIfEmpty('administration'),
    manufacturer: pickOnlyIfEmpty('manufacturer'),
    countryOfOrigin: pickOnlyIfEmpty('countryOfOrigin'),
    price: nextPrice,
    currency: nextPrice ? drug.currency || 'SAR' : drug.currency,
    pharmacistNotes: drug.pharmacistNotes,
    barcode: drug.barcode,
    fullComposition: pickOnlyIfEmpty('fullComposition'),
    excipients: pickOnlyIfEmpty('excipients'),
    packSize: pickOnlyIfEmpty('packSize'),
    adultDose: pickOnlyIfEmpty('adultDose'),
    pediatricDose: pickOnlyIfEmpty('pediatricDose'),
    weightBasedDose: pickOnlyIfEmpty('weightBasedDose'),
    geriatricDose: pickOnlyIfEmpty('geriatricDose'),
    renalDose: pickOnlyIfEmpty('renalDose'),
    hepaticDose: pickOnlyIfEmpty('hepaticDose'),
    dosingFrequency: pickOnlyIfEmpty('dosingFrequency'),
    treatmentDuration: pickOnlyIfEmpty('treatmentDuration'),
    maxDose: pickOnlyIfEmpty('maxDose'),
    administrationInstructions: pickOnlyIfEmpty('administrationInstructions'),
    overdoseManagement: pickOnlyIfEmpty('overdoseManagement'),
    pharmacodynamics: pickOnlyIfEmpty('pharmacodynamics'),
    pharmacokinetics: pickOnlyIfEmpty('pharmacokinetics'),
    warningsAndPrecautions: pickOnlyIfEmpty('warningsAndPrecautions'),
    adverseReactions: pickOnlyIfEmpty('adverseReactions'),
    pregnancy: pickOnlyIfEmpty('pregnancy'),
    lactation: pickOnlyIfEmpty('lactation'),
    pediatricUse: pickOnlyIfEmpty('pediatricUse'),
    geriatricUse: pickOnlyIfEmpty('geriatricUse'),
    renalImpairment: pickOnlyIfEmpty('renalImpairment'),
    hepaticImpairment: pickOnlyIfEmpty('hepaticImpairment'),
    overdose: pickOnlyIfEmpty('overdose'),
    monitoringParameters: pickOnlyIfEmpty('monitoringParameters'),
    marketingCompany: pickOnlyIfEmpty('marketingCompany'),
    registrationNumber: pickOnlyIfEmpty('registrationNumber'),
    ingredients: nextIngredients,
    interactions: nextInteractions,
    images: drug.images.map((im, idx) => ({
      id: im.id,
      category: im.category,
      caption: im.caption,
      blob: im.blob,
      mimeType: im.mimeType,
      isPrimary: im.isPrimary,
      order: typeof im.order === 'number' ? im.order : idx,
      createdAt: im.createdAt,
      enhancedFromImageId: im.enhancedFromImageId,
      studioPreset: im.studioPreset,
    })),
    intakeSource: 'completion_ai',
    allowDuplicateOverride: true,
    skipIdentityConflictOnEdit: true,
  };

  await saveDrug(payload);

  if (addReferences && sources.length > 0) {
    const existingUrls = new Set(
      existingReferences
        .filter((r) => r.drugId === drug.id && r.url)
        .map((r) => r.url.trim())
    );
    for (const src of sources) {
      if (!src.url || existingUrls.has(src.url.trim())) continue;
      existingUrls.add(src.url.trim());
      await saveMedicalReference({
        drugId: drug.id,
        sourceName: src.sourceName,
        sourceType: src.sourceType || 'Other',
        publicationTitle: src.publicationTitle || src.sourceName,
        url: src.url,
        authorOrPublisher: src.sourceName,
        publishedDate: src.publishedDate || '',
        lastReviewedDate: new Date().toISOString().slice(0, 10),
        supportedSection: src.supportedSections?.join('، ') || 'استكمال الحقول الناقصة بالذكاء الاصطناعي',
        pharmacistNotes: 'مرجع مضاف بعد اعتماد استكمال الحقول الناقصة.',
        verifiedByPharmacist: true,
      });
    }
  }
}

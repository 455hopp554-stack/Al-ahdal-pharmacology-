import { isClientGeminiConfigured, runGeminiTextJson } from './clientGeminiAi';

export interface OpenFdaLabelSnippet {
  setId: string;
  brandName: string;
  genericName: string;
  substances?: string[];
  dosageForm?: string;
  route?: string;
  manufacturer: string;
  effectiveDate: string;
  interactionsText: string;
  warningsText: string;
  indicationsText: string;
  fdaUrl: string;
  englishSections?: Record<string, string>;
  arabicSections?: Record<string, string>;
}

function formatEffectiveDate(raw: string | undefined): string {
  if (!raw || raw.length < 8) return '';
  return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
}

export async function fetchOpenFdaLabels(
  query: string,
  limit = 3,
  options?: { barcode?: string; translateToArabic?: boolean }
): Promise<OpenFdaLabelSnippet[]> {
  const cleaned = query.trim().replace(/["\\]/g, ' ');
  const barcode = options?.barcode?.replace(/\D/g, '') || '';
  if (!cleaned && !barcode) return [];

  const searchExpr = barcode
    ? `openfda.upc:"${barcode}"`
    : `openfda.generic_name:"${cleaned}" OR openfda.brand_name:"${cleaned}" OR openfda.substance_name:"${cleaned}"`;

  const url = `https://api.fda.gov/drug/label.json?search=${encodeURIComponent(searchExpr)}&limit=${limit}`;

  const res = await fetch(url);
  if (res.status === 404) {
    return [];
  }
  if (!res.ok) {
    throw new Error(`تعذر الاتصال بقاعدة FDA الرسمية (HTTP ${res.status})`);
  }

  const data = (await res.json()) as {
    results?: Array<{
      set_id?: string;
      effective_time?: string;
      openfda?: {
        brand_name?: string[];
        generic_name?: string[];
        substance_name?: string[];
        dosage_form?: string[];
        route?: string[];
        manufacturer_name?: string[];
      };
      drug_interactions?: string[];
      warnings_and_cautions?: string[];
      warnings?: string[];
      boxed_warning?: string[];
      indications_and_usage?: string[];
      dosage_and_administration?: string[];
      contraindications?: string[];
      adverse_reactions?: string[];
      clinical_pharmacology?: string[];
      mechanism_of_action?: string[];
      pharmacokinetics?: string[];
      pregnancy?: string[];
      nursing_mothers?: string[];
      pediatric_use?: string[];
      geriatric_use?: string[];
      use_in_specific_populations?: string[];
      overdosage?: string[];
    }>;
  };

  const results = (data.results || []).slice(0, limit);
  const translateToArabic = options?.translateToArabic !== false;

  const items: OpenFdaLabelSnippet[] = await Promise.all(
    results.map(async (item, idx) => {
      const setId = item.set_id || '';
      const brandName = item.openfda?.brand_name?.[0] || '';
      const genericName = item.openfda?.generic_name?.[0] || cleaned;
      const substances = item.openfda?.substance_name || [];
      const dosageForm = item.openfda?.dosage_form?.[0] || '';
      const route = item.openfda?.route?.[0] || '';
      const manufacturer = item.openfda?.manufacturer_name?.[0] || 'U.S. FDA';
      const boxedWarning = (item.boxed_warning || []).join('\n\n').slice(0, 2000);
      const interactionsText = (item.drug_interactions || []).join('\n\n').slice(0, 2800);
      const warningsText = [
        ...(item.warnings_and_cautions || item.warnings || []),
      ]
        .join('\n\n')
        .slice(0, 2800);
      const indicationsText = (item.indications_and_usage || []).join('\n\n').slice(0, 3200);

      const englishSections: Record<string, string> = {
        boxedWarning,
        indications: indicationsText,
        dosage: (item.dosage_and_administration || []).join('\n\n').slice(0, 3600),
        contraindications: (item.contraindications || []).join('\n\n').slice(0, 2200),
        warnings: warningsText,
        adverseReactions: (item.adverse_reactions || []).join('\n\n').slice(0, 2600),
        interactions: interactionsText,
        pharmacology: (item.mechanism_of_action || item.clinical_pharmacology || [])
          .join('\n\n')
          .slice(0, 2200),
        pharmacokinetics: (item.pharmacokinetics || []).join('\n\n').slice(0, 1800),
        specialPopulations: [
          ...(item.pregnancy || []),
          ...(item.nursing_mothers || []),
          ...(item.pediatric_use || []),
          ...(item.geriatric_use || []),
          ...(item.use_in_specific_populations || []),
        ]
          .join('\n\n')
          .slice(0, 2400),
        overdosage: (item.overdosage || []).join('\n\n').slice(0, 1400),
      };

      let arabicSections: Record<string, string> = {};
      if (translateToArabic && idx === 0 && isClientGeminiConfigured()) {
        const translationPrompt = `
Translate accurately into professional Arabic medical terminology for clinical pharmacists.
Rules:
1. Keep exact numbers, doses, mg/kg values, lab thresholds, and units intact.
2. Keep key receptor/enzyme/drug names in English in parentheses where clinically clarifying.
3. Translate ONLY the provided sections accurately without adding external claims. Empty input = empty output.

Source sections (JSON):
${JSON.stringify({
  boxedWarning: englishSections.boxedWarning.slice(0, 1400),
  indications: englishSections.indications.slice(0, 2200),
  dosage: englishSections.dosage.slice(0, 2400),
  contraindications: englishSections.contraindications.slice(0, 1600),
  warnings: englishSections.warnings.slice(0, 2000),
  adverseReactions: englishSections.adverseReactions.slice(0, 1800),
  interactions: englishSections.interactions.slice(0, 2200),
  pharmacology: englishSections.pharmacology.slice(0, 1600),
  pharmacokinetics: englishSections.pharmacokinetics.slice(0, 1400),
  specialPopulations: englishSections.specialPopulations.slice(0, 1600),
  overdosage: englishSections.overdosage.slice(0, 1000),
})}

Return ONLY valid JSON with identical keys and Arabic clinical text values.
`.trim();

        try {
          const trRes = await runGeminiTextJson<Record<string, string>>({
            systemPrompt:
              'You are a medical translator converting FDA labels into accurate clinical Arabic JSON without inventing numbers or facts.',
            userPrompt: translationPrompt,
            timeoutMs: 26_000,
            operationName: 'fdaLeafletTranslation',
          });
          if (trRes.data) {
            arabicSections = trRes.data;
          }
        } catch {
          // Graceful fallback to English-only sections if Gemini fails
        }
      }

      return {
        setId,
        brandName,
        genericName,
        substances,
        dosageForm,
        route,
        manufacturer,
        effectiveDate: formatEffectiveDate(item.effective_time),
        interactionsText,
        warningsText: warningsText || boxedWarning,
        indicationsText,
        fdaUrl: setId
          ? `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(setId)}`
          : 'https://labels.fda.gov/',
        englishSections,
        arabicSections,
      };
    })
  );

  return items;
}

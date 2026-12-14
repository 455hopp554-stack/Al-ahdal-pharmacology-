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
  const cleaned = query.trim();
  const barcode = options?.barcode?.trim() || '';
  if (!cleaned && !barcode) return [];

  // Primary: use server /api/fda/leaflet for full structured EN + Arabic translation
  try {
    const serverRes = await fetch('/api/fda/leaflet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: cleaned,
        barcode,
        limit,
        translateToArabic: options?.translateToArabic !== false,
      }),
    });
    if (serverRes.ok) {
      const json = (await serverRes.json()) as {
        results?: Array<{
          setId?: string;
          brandName?: string;
          genericName?: string;
          substances?: string[];
          dosageForm?: string;
          route?: string;
          manufacturer?: string;
          effectiveDate?: string;
          fdaUrl?: string;
          englishSections?: Record<string, string>;
          arabicSections?: Record<string, string>;
        }>;
      };
      if (Array.isArray(json.results)) {
        return json.results.map((item) => {
          const en = item.englishSections || {};
          return {
            setId: item.setId || '',
            brandName: item.brandName || '',
            genericName: item.genericName || cleaned,
            substances: item.substances || [],
            dosageForm: item.dosageForm || '',
            route: item.route || '',
            manufacturer: item.manufacturer || 'U.S. FDA',
            effectiveDate: item.effectiveDate || '',
            interactionsText: en.interactions || '',
            warningsText: en.warnings || en.boxedWarning || '',
            indicationsText: en.indications || '',
            fdaUrl: item.fdaUrl || 'https://labels.fda.gov/',
            englishSections: en,
            arabicSections: item.arabicSections || {},
          };
        });
      }
    }
  } catch {
    // Fallback below if local server route is temporarily unreachable
  }

  const encoded = encodeURIComponent(
    `openfda.generic_name:"${cleaned}" OR openfda.brand_name:"${cleaned}" OR openfda.substance_name:"${cleaned}"`
  );
  const url = `https://api.fda.gov/drug/label.json?search=${encoded}&limit=${limit}`;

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
        manufacturer_name?: string[];
      };
      drug_interactions?: string[];
      warnings?: string[];
      indications_and_usage?: string[];
      dosage_and_administration?: string[];
      contraindications?: string[];
      adverse_reactions?: string[];
    }>;
  };

  const results = data.results || [];
  return results.map((item) => {
    const setId = item.set_id || '';
    const brandName = item.openfda?.brand_name?.[0] || '';
    const genericName = item.openfda?.generic_name?.[0] || cleaned;
    const manufacturer = item.openfda?.manufacturer_name?.[0] || 'U.S. FDA';
    const interactionsText = (item.drug_interactions || []).join('\n\n').slice(0, 2400);
    const warningsText = (item.warnings || []).join('\n\n').slice(0, 2000);
    const indicationsText = (item.indications_and_usage || []).join('\n\n').slice(0, 2000);
    return {
      setId,
      brandName,
      genericName,
      manufacturer,
      effectiveDate: formatEffectiveDate(item.effective_time),
      interactionsText,
      warningsText,
      indicationsText,
      fdaUrl: setId
        ? `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(setId)}`
        : `https://labels.fda.gov/`,
      englishSections: {
        indications: indicationsText,
        warnings: warningsText,
        interactions: interactionsText,
        dosage: (item.dosage_and_administration || []).join('\n\n').slice(0, 2400),
        contraindications: (item.contraindications || []).join('\n\n').slice(0, 1800),
        adverseReactions: (item.adverse_reactions || []).join('\n\n').slice(0, 1800),
      },
      arabicSections: {},
    };
  });
}


import { GoogleGenAI } from '@google/genai';
import {
  type AiInteractionResearchResponse,
  type CheckedSourceAudit,
  type ClinicalInteractionPairResult,
  type ClinicalInteractionSeverity,
  type InteractionCitationSource,
  type InteractionEvidenceStatus,
  type InteractionOriginIndicator,
  type MultiDrugCumulativeInteraction,
  type UnassessablePairNote,
} from '../shared/interactionTypes.ts';

const INTERACTION_CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_CACHE_SIZE = 80;

const researchCache = new Map<
  string,
  { expiresAt: number; value: AiInteractionResearchResponse }
>();
const inflightResearch = new Map<string, Promise<AiInteractionResearchResponse>>();

// Common INN <-> USAN / spelling variant dictionary for accurate matching
const SUBSTANCE_SYNONYM_MAP: Record<string, { canonical: string; aliases: string[] }> = {
  paracetamol: { canonical: 'Paracetamol (Acetaminophen)', aliases: ['paracetamol', 'acetaminophen', 'apap'] },
  acetaminophen: { canonical: 'Paracetamol (Acetaminophen)', aliases: ['paracetamol', 'acetaminophen', 'apap'] },
  salbutamol: { canonical: 'Salbutamol (Albuterol)', aliases: ['salbutamol', 'albuterol'] },
  albuterol: { canonical: 'Salbutamol (Albuterol)', aliases: ['salbutamol', 'albuterol'] },
  adrenaline: { canonical: 'Epinephrine (Adrenaline)', aliases: ['epinephrine', 'adrenaline'] },
  epinephrine: { canonical: 'Epinephrine (Adrenaline)', aliases: ['epinephrine', 'adrenaline'] },
  noradrenaline: { canonical: 'Norepinephrine (Noradrenaline)', aliases: ['norepinephrine', 'noradrenaline'] },
  norepinephrine: { canonical: 'Norepinephrine (Noradrenaline)', aliases: ['norepinephrine', 'noradrenaline'] },
  frusemide: { canonical: 'Furosemide (Frusemide)', aliases: ['furosemide', 'frusemide'] },
  furosemide: { canonical: 'Furosemide (Frusemide)', aliases: ['furosemide', 'frusemide'] },
  lignocaine: { canonical: 'Lidocaine (Lignocaine)', aliases: ['lidocaine', 'lignocaine'] },
  lidocaine: { canonical: 'Lidocaine (Lignocaine)', aliases: ['lidocaine', 'lignocaine'] },
  glibenclamide: { canonical: 'Glibenclamide (Glyburide)', aliases: ['glibenclamide', 'glyburide'] },
  glyburide: { canonical: 'Glibenclamide (Glyburide)', aliases: ['glibenclamide', 'glyburide'] },
  pethidine: { canonical: 'Pethidine (Meperidine)', aliases: ['pethidine', 'meperidine'] },
  meperidine: { canonical: 'Pethidine (Meperidine)', aliases: ['pethidine', 'meperidine'] },
  aspirin: { canonical: 'Aspirin (Acetylsalicylic Acid)', aliases: ['aspirin', 'acetylsalicylic acid', 'asa'] },
  'acetylsalicylic acid': {
    canonical: 'Aspirin (Acetylsalicylic Acid)',
    aliases: ['aspirin', 'acetylsalicylic acid', 'asa'],
  },
  ciclosporin: { canonical: 'Cyclosporine (Ciclosporin)', aliases: ['cyclosporine', 'ciclosporin'] },
  cyclosporine: { canonical: 'Cyclosporine (Ciclosporin)', aliases: ['cyclosporine', 'ciclosporin'] },
  rifampicin: { canonical: 'Rifampin (Rifampicin)', aliases: ['rifampin', 'rifampicin'] },
  rifampin: { canonical: 'Rifampin (Rifampicin)', aliases: ['rifampin', 'rifampicin'] },
  amoxycillin: { canonical: 'Amoxicillin', aliases: ['amoxicillin', 'amoxycillin'] },
  amoxicillin: { canonical: 'Amoxicillin', aliases: ['amoxicillin', 'amoxycillin'] },
  'valproic acid': { canonical: 'Valproate / Valproic Acid', aliases: ['valproic acid', 'sodium valproate', 'valproate'] },
  'sodium valproate': { canonical: 'Valproate / Valproic Acid', aliases: ['valproic acid', 'sodium valproate', 'valproate'] },
};

function sanitizeMedicalUrl(raw?: string | null): string {
  const clean = (raw || '').trim();
  if (!clean) return '';
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host.endsWith('.local') ||
      host.includes('example.com')
    ) {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

function classifySourceCategory(url: string, name = ''): InteractionCitationSource['sourceCategory'] {
  const hay = `${url} ${name}`.toLowerCase();
  if (hay.includes('dailymed.nlm.nih.gov')) return 'DailyMed';
  if (hay.includes('fda.gov')) return 'FDA';
  if (hay.includes('pubmed.ncbi.nlm.nih.gov') || hay.includes('ncbi.nlm.nih.gov')) return 'PubMed';
  if (hay.includes('medlineplus.gov')) return 'MedlinePlus';
  if (hay.includes('nhs.uk')) return 'NHS';
  if (hay.includes('ema.europa.eu')) return 'EMA';
  if (hay.includes('drugs.com')) return 'Drugs.com';
  if (hay.includes('bnf.nice.org.uk') || /\bbnf\b/.test(hay)) return 'BNF';
  if (hay.includes('rxnav') || hay.includes('nice.org.uk') || hay.includes('who.int')) {
    return 'ClinicalReference';
  }
  return 'Other';
}

function cleanSaltTerm(raw: string): string {
  return raw
    .replace(/\b(hcl|hydrochloride|sodium|potassium|calcium|maleate|tartrate|mesylate|besylate|fumarate|succinate|acetate|sulfate|bp|usp)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeUsanLookupTerm(raw: string): string {
  const base = cleanSaltTerm(raw).toLowerCase();
  if (base === 'paracetamol') return 'acetaminophen';
  if (base === 'salbutamol') return 'albuterol';
  if (base === 'adrenaline') return 'epinephrine';
  if (base === 'noradrenaline') return 'norepinephrine';
  if (base === 'frusemide') return 'furosemide';
  if (base === 'lignocaine') return 'lidocaine';
  if (base === 'glibenclamide') return 'glyburide';
  if (base === 'pethidine') return 'meperidine';
  if (base === 'ciclosporin') return 'cyclosporine';
  if (base === 'rifampicin') return 'rifampin';
  if (base === 'amoxycillin') return 'amoxicillin';
  return cleanSaltTerm(raw);
}

interface SubstanceEvidenceBundle {
  input: string;
  canonicalGeneric: string;
  usanTerm: string;
  recognizedSynonyms: string[];
  rxcui: string | null;
  fdaInteractionsText: string;
  fdaWarningsText: string;
  fdaEffectiveDate: string;
  fdaUrl: string;
  dailymedUrl: string;
  dailymedTitle: string;
  medlineSource: InteractionCitationSource | null;
  medlineSummary: string;
}

async function resolveSubstanceProfile(rawInput: string): Promise<{
  bundle: SubstanceEvidenceBundle;
  fdaStatus: 'ok' | 'empty' | 'unavailable';
  dailymedStatus: 'ok' | 'empty' | 'unavailable';
  medlineStatus: 'ok' | 'empty' | 'unavailable';
}> {
  const input = rawInput.trim();
  const baseLower = cleanSaltTerm(input).toLowerCase();
  const synEntry = SUBSTANCE_SYNONYM_MAP[baseLower];
  const usanTerm = normalizeUsanLookupTerm(input) || input;
  const recognizedSynonyms = new Set<string>([input]);
  if (synEntry) {
    synEntry.aliases.forEach((a) => recognizedSynonyms.add(a));
  }
  if (usanTerm.toLowerCase() !== input.toLowerCase()) {
    recognizedSynonyms.add(usanTerm);
  }

  let rxcui: string | null = null;
  let medlineSource: InteractionCitationSource | null = null;
  let medlineSummary = '';
  let medlineStatus: 'ok' | 'empty' | 'unavailable' = 'empty';

  let fdaInteractionsText = '';
  let fdaWarningsText = '';
  let fdaEffectiveDate = '';
  let fdaUrl = '';
  let fdaStatus: 'ok' | 'empty' | 'unavailable' = 'empty';

  let dailymedUrl = '';
  let dailymedTitle = '';
  let dailymedStatus: 'ok' | 'empty' | 'unavailable' = 'empty';

  const cleanQuery = usanTerm.replace(/["\\]/g, ' ').trim();

  await Promise.allSettled([
    // 1. OpenFDA Drug Label
    (async () => {
      try {
        const expr = `openfda.substance_name:"${cleanQuery}" OR openfda.generic_name:"${cleanQuery}" OR openfda.brand_name:"${cleanQuery}"`;
        const url = `https://api.fda.gov/drug/label.json?search=${encodeURIComponent(expr)}&limit=3`;
        const res = await fetch(url, { signal: AbortSignal.timeout(5500) });
        if (res.status === 404) {
          fdaStatus = 'empty';
          return;
        }
        if (!res.ok) {
          fdaStatus = 'unavailable';
          return;
        }
        const json = (await res.json()) as {
          results?: Array<{
            set_id?: string;
            effective_time?: string;
            openfda?: {
              generic_name?: string[];
              substance_name?: string[];
            };
            drug_interactions?: string[];
            boxed_warning?: string[];
            warnings_and_cautions?: string[];
            warnings?: string[];
          }>;
        };
        const best =
          json.results?.find((r) => (r.drug_interactions || []).length > 0) ||
          json.results?.[0];
        if (!best) {
          fdaStatus = 'empty';
          return;
        }
        fdaStatus = 'ok';
        (best.openfda?.substance_name || []).slice(0, 4).forEach((s) => {
          if (s.trim()) recognizedSynonyms.add(s.trim());
        });
        (best.openfda?.generic_name || []).slice(0, 2).forEach((g) => {
          if (g.trim()) recognizedSynonyms.add(g.trim());
        });
        const eff = best.effective_time || '';
        fdaEffectiveDate =
          eff.length >= 8 ? `${eff.slice(0, 4)}-${eff.slice(4, 6)}-${eff.slice(6, 8)}` : '';
        fdaUrl = best.set_id
          ? `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(best.set_id)}`
          : 'https://labels.fda.gov/';
        fdaInteractionsText = (best.drug_interactions || []).join('\n').slice(0, 3200);
        fdaWarningsText = [...(best.boxed_warning || []), ...(best.warnings_and_cautions || best.warnings || [])]
          .join('\n')
          .slice(0, 1400);
      } catch {
        fdaStatus = 'unavailable';
      }
    })(),

    // 2. DailyMed SPLs
    (async () => {
      try {
        const res = await fetch(
          `https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json?drug_name=${encodeURIComponent(cleanQuery)}&pagesize=2`,
          { signal: AbortSignal.timeout(5000) }
        );
        if (!res.ok) {
          dailymedStatus = 'unavailable';
          return;
        }
        const json = (await res.json()) as {
          data?: Array<{ setid?: string; title?: string; published_date?: string }>;
        };
        const first = json.data?.[0];
        if (!first?.setid) {
          dailymedStatus = 'empty';
          return;
        }
        dailymedStatus = 'ok';
        dailymedUrl = `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(first.setid)}`;
        dailymedTitle = (first.title || `${cleanQuery} — DailyMed SPL`).slice(0, 180);
      } catch {
        dailymedStatus = 'unavailable';
      }
    })(),

    // 3. RxNorm + MedlinePlus Connect
    (async () => {
      try {
        const rxRes = await fetch(
          `https://rxnav.nlm.nih.gov/REST/rxcui.json?name=${encodeURIComponent(cleanQuery)}`,
          { signal: AbortSignal.timeout(4500) }
        );
        if (!rxRes.ok) {
          medlineStatus = 'unavailable';
          return;
        }
        const rxJson = (await rxRes.json()) as { idGroup?: { rxnormId?: string[] } };
        const id = rxJson.idGroup?.rxnormId?.[0] || null;
        rxcui = id;
        if (!id) {
          medlineStatus = 'empty';
          return;
        }
        const mpRes = await fetch(
          `https://connect.medlineplus.gov/service?mainSearchCriteria.v.cs=2.16.840.1.113883.6.88&mainSearchCriteria.v.c=${encodeURIComponent(id)}&knowledgeResponseType=application/json`,
          { signal: AbortSignal.timeout(4500) }
        );
        if (!mpRes.ok) {
          medlineStatus = 'unavailable';
          return;
        }
        const mpJson = (await mpRes.json()) as {
          feed?: {
            entry?: Array<{
              title?: { _value?: string };
              link?: Array<{ href?: string }>;
              summary?: { _value?: string };
              updated?: { _value?: string };
            }>;
          };
        };
        const entry = mpJson.feed?.entry?.[0];
        const link = sanitizeMedicalUrl(entry?.link?.[0]?.href || '');
        const summary = (entry?.summary?._value || '')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 900);
        if (!link && !summary) {
          medlineStatus = 'empty';
          return;
        }
        medlineStatus = 'ok';
        medlineSummary = summary;
        if (link) {
          medlineSource = {
            sourceName: 'MedlinePlus (NIH)',
            sourceCategory: 'MedlinePlus',
            title: entry?.title?._value || `${cleanQuery} — MedlinePlus`,
            url: link,
            publishedDate: (entry?.updated?._value || '').slice(0, 10),
          };
        }
      } catch {
        medlineStatus = 'unavailable';
      }
    })(),
  ]);

  return {
    bundle: {
      input,
      canonicalGeneric: synEntry?.canonical || usanTerm || input,
      usanTerm,
      recognizedSynonyms: Array.from(recognizedSynonyms).slice(0, 8),
      rxcui,
      fdaInteractionsText,
      fdaWarningsText,
      fdaEffectiveDate,
      fdaUrl,
      dailymedUrl,
      dailymedTitle,
      medlineSource,
      medlineSummary,
    },
    fdaStatus,
    dailymedStatus,
    medlineStatus,
  };
}

async function fetchPairPubMedLiterature(
  subA: string,
  subB: string
): Promise<{
  refs: InteractionCitationSource[];
  status: 'ok' | 'empty' | 'unavailable';
}> {
  const a = normalizeUsanLookupTerm(subA).replace(/["\\]/g, ' ').trim();
  const b = normalizeUsanLookupTerm(subB).replace(/["\\]/g, ' ').trim();
  if (!a || !b) return { refs: [], status: 'empty' };
  try {
    const term = `("${a}"[Title/Abstract]) AND ("${b}"[Title/Abstract]) AND ("drug interactions"[MeSH Terms] OR interaction[Title/Abstract] OR coadministration[Title/Abstract])`;
    const esearchUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&sort=relevance&retmax=3&term=${encodeURIComponent(term)}`;
    const sRes = await fetch(esearchUrl, { signal: AbortSignal.timeout(5000) });
    if (!sRes.ok) return { refs: [], status: 'unavailable' };
    const sJson = (await sRes.json()) as { esearchresult?: { idlist?: string[] } };
    const ids = sJson.esearchresult?.idlist || [];
    if (ids.length === 0) return { refs: [], status: 'empty' };

    const sumUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${encodeURIComponent(ids.join(','))}`;
    const sumRes = await fetch(sumUrl, { signal: AbortSignal.timeout(5000) });
    if (!sumRes.ok) return { refs: [], status: 'unavailable' };
    const sumJson = (await sumRes.json()) as {
      result?: Record<string, { uid?: string; title?: string; pubdate?: string; source?: string }>;
    };
    const refs: InteractionCitationSource[] = [];
    for (const id of ids) {
      const item = sumJson.result?.[id];
      if (!item?.title) continue;
      refs.push({
        sourceName: `PubMed (${item.source || 'NCBI'})`,
        sourceCategory: 'PubMed',
        title: item.title.replace(/\s+/g, ' ').trim().slice(0, 220),
        url: `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(id)}/`,
        publishedDate: (item.pubdate || '').slice(0, 12),
      });
    }
    return { refs, status: refs.length > 0 ? 'ok' : 'empty' };
  } catch {
    return { refs: [], status: 'unavailable' };
  }
}

function parseJsonObject<T>(rawText?: string | null): T | null {
  if (!rawText) return null;
  const trimmed = rawText.trim();
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      try {
        return JSON.parse(fenced[1].trim()) as T;
      } catch {
        // continue
      }
    }
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function normalizeSeverity(raw?: string | null): ClinicalInteractionSeverity {
  const s = (raw || '').trim().toLowerCase();
  if (s === 'major' || s.includes('severe') || s.includes('شديد') || s.includes('خطير')) {
    return 'major';
  }
  if (s === 'moderate' || s.includes('متوسط')) return 'moderate';
  if (s === 'minor' || s.includes('بسيط') || s.includes('طفيف')) return 'minor';
  return 'unknown';
}

function normalizeEvidenceStatus(raw?: string | null): InteractionEvidenceStatus {
  const s = (raw || '').trim().toLowerCase();
  if (s === 'proven' || s.includes('مثبت') || s.includes('established')) return 'proven';
  if (s === 'probable' || s.includes('محتمل')) return 'probable';
  if (s === 'theoretical' || s.includes('نظري')) return 'theoretical';
  return 'insufficient';
}

function severityRank(sev: ClinicalInteractionSeverity): number {
  if (sev === 'major') return 0;
  if (sev === 'moderate') return 1;
  if (sev === 'minor') return 2;
  return 3;
}

function deduplicateCitations(list: InteractionCitationSource[]): InteractionCitationSource[] {
  const map = new Map<string, InteractionCitationSource>();
  for (const item of list) {
    const url = sanitizeMedicalUrl(item.url);
    if (!url) continue;
    if (!map.has(url)) {
      map.set(url, {
        ...item,
        url,
        sourceCategory: item.sourceCategory || classifySourceCategory(url, item.sourceName),
      });
    }
  }
  return Array.from(map.values());
}

interface RawAiAnalysisPayload {
  normalizedSubstances?: Array<{
    input?: string;
    canonicalGeneric?: string;
    recognizedSynonyms?: string[];
  }>;
  pairwiseInteractions?: Array<{
    substanceA?: string;
    substanceB?: string;
    canonicalA?: string;
    canonicalB?: string;
    synonymsMatchedNote?: string;
    nameConfusionGuardNote?: string;
    severity?: string;
    evidenceStatus?: string;
    evidenceLevelAr?: string;
    mechanism?: string;
    clinicalEffect?: string;
    possibleComplications?: string;
    canCombineGuidance?: string;
    monitoringAndDoseGuidance?: string;
    warningSigns?: string;
    recommendation?: string;
    sourceDiscrepancyNote?: string;
    requiresClinicalReview?: boolean;
    supportingUrls?: string[];
  }>;
  cumulativeInteractions?: Array<{
    involvedSubstances?: string[];
    severity?: string;
    evidenceStatus?: string;
    evidenceLevelAr?: string;
    interactionTitleAr?: string;
    mechanism?: string;
    cumulativeClinicalRisk?: string;
    possibleComplications?: string;
    canCombineGuidance?: string;
    monitoringAndDoseGuidance?: string;
    warningSigns?: string;
    recommendation?: string;
    supportingUrls?: string[];
  }>;
  unassessablePairs?: Array<{
    substanceA?: string;
    substanceB?: string;
    reasonAr?: string;
  }>;
  generalClinicalNoteAr?: string;
}

async function runGeminiClinicalInteractionSynthesis(params: {
  bundles: SubstanceEvidenceBundle[];
  pairPubMedMap: Map<string, InteractionCitationSource[]>;
  pairInputs: Array<{ a: string; b: string }>;
}): Promise<{
  parsed: RawAiAnalysisPayload | null;
  groundedCitations: InteractionCitationSource[];
  modelId: string;
  usedGoogleSearchGrounding: boolean;
  errorMessageAr?: string;
}> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return {
      parsed: null,
      groundedCitations: [],
      modelId: '',
      usedGoogleSearchGrounding: false,
      errorMessageAr:
        'مفتاح الذكاء الاصطناعي غير مهيأ على الخادم؛ تم الاكتفاء بعرض المقتطفات المباشرة المتاحة من OpenFDA وDailyMed وPubMed وMedlinePlus.',
    };
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { timeout: 24000, headers: { 'User-Agent': 'aistudio-build' } },
  });

  const evidenceSummaryLines: string[] = [];
  for (const b of params.bundles) {
    evidenceSummaryLines.push(
      `[SUBSTANCE]: input="${b.input}" | canonical="${b.canonicalGeneric}" | synonyms=${b.recognizedSynonyms.join(', ')} | RxCUI=${b.rxcui || 'N/A'}`
    );
    if (b.fdaInteractionsText) {
      evidenceSummaryLines.push(
        `  - FDA Label Drug Interactions (${b.fdaUrl || 'https://labels.fda.gov/'}, effective=${b.fdaEffectiveDate || 'N/A'}):\n${b.fdaInteractionsText.slice(0, 1400)}`
      );
    }
    if (b.fdaWarningsText) {
      evidenceSummaryLines.push(`  - FDA Warnings excerpt:\n${b.fdaWarningsText.slice(0, 500)}`);
    }
    if (b.dailymedUrl) {
      evidenceSummaryLines.push(`  - DailyMed SPL: ${b.dailymedTitle} (${b.dailymedUrl})`);
    }
    if (b.medlineSource) {
      evidenceSummaryLines.push(
        `  - MedlinePlus: ${b.medlineSource.url} — ${b.medlineSummary.slice(0, 500)}`
      );
    }
  }

  for (const p of params.pairInputs) {
    const key = `${p.a}__${p.b}`;
    const refs = params.pairPubMedMap.get(key) || [];
    if (refs.length > 0) {
      evidenceSummaryLines.push(
        `[PUBMED FOR PAIR ${p.a} + ${p.b}]:\n` +
          refs.map((r) => `  - ${r.title} (${r.publishedDate || ''}) -> ${r.url}`).join('\n')
      );
    }
  }

  const promptText = `You are a board-certified clinical pharmacologist assisting a pharmacist in a clinical pharmacology encyclopedia app ("Pharmacology").
Analyze drug-drug interactions for the following queried generic/active substances:
${params.bundles.map((b, i) => `${i + 1}. "${b.input}" (USAN/INN normalized: "${b.canonicalGeneric}")`).join('\n')}

REQUIRED PAIRS TO EVALUATE:
${params.pairInputs.map((p) => `- ${p.a} × ${p.b}`).join('\n')}

LIVE RETRIEVED EVIDENCE ALREADY COLLECTED FROM OFFICIAL APIS:
${evidenceSummaryLines.join('\n\n')}

TASK & STRICT MEDICAL SAFETY RULES:
1. Analyze both the live FDA / DailyMed / MedlinePlus / PubMed data above and established clinical pharmacology references (FDA, DailyMed, PubMed, MedlinePlus, NHS, EMA, Drugs.com, NICE/BNF). Use Google Search grounding when available. NEVER invent fake URLs, PMIDs, or unsubstantiated interactions.
2. Recognize spelling variations / INN vs USAN / salt forms (e.g., Paracetamol vs Acetaminophen, Epinephrine vs Adrenaline, Salbutamol vs Albuterol, Furosemide vs Frusemide). Also guard against look-alike drug name confusion (e.g., Tramadol vs Trazodone, Celebrex vs Celexa, Hydralazine vs Hydroxyzine) in "nameConfusionGuardNote" when relevant.
3. For EVERY pair where a real or plausible pharmacological interaction exists (including class-level warnings in the FDA labels above, e.g. NSAIDs + ACE inhibitors or diuretics, or if sources conflict), provide thorough, clear clinical Arabic text (keeping scientific substance/enzyme/receptor names in English alongside Arabic explanation).
4. If 3 or more substances are queried, analyze BOTH all pairwise interactions AND multi-drug cumulative/synergistic interactions (e.g., Triple Whammy nephrotoxicity for ACEi/ARB + diuretic + NSAID, additive bleeding risk, cumulative QT prolongation, additive CNS/serotonergic toxicity, cumulative hyperkalemia) in "cumulativeInteractions".
5. If a pair truly has no reliable interaction evidence across sources, put it in "unassessablePairs" (or record it with severity="unknown" and evidenceStatus="insufficient"), explicitly stating that absence of evidence does NOT guarantee absolute clinical safety.
6. Distinguish clearly between "proven" (مثبت علمياً), "probable" (محتمل), "theoretical" (نظري), and "insufficient" (غير مؤكد).
7. Never tell the pharmacist/patient unconditionally to stop a medication or change doses without physician/clinical assessment.
8. For "supportingUrls", include ONLY exact verified URLs returned by Google Search grounding or present in the retrieved OpenFDA / DailyMed / MedlinePlus / PubMed data above.

Respond ONLY with valid raw JSON matching this exact structure:
{
  "normalizedSubstances": [
    { "input": "...", "canonicalGeneric": "...", "recognizedSynonyms": ["..."] }
  ],
  "pairwiseInteractions": [
    {
      "substanceA": "...",
      "substanceB": "...",
      "canonicalA": "...",
      "canonicalB": "...",
      "synonymsMatchedNote": "ملاحظة الترادف العلمي أو عدمه",
      "nameConfusionGuardNote": "تنبيه التمييز عن تشابه الأسماء إن وجد",
      "severity": "major | moderate | minor | unknown",
      "evidenceStatus": "proven | probable | theoretical | insufficient",
      "evidenceLevelAr": "مثال: قوي — مثبت سريرياً وبنشرات FDA ودراسات محكمة",
      "mechanism": "آلية التداخل الدوائي بالتفصيل بالعربية مع المصطلحات الإنجليزية مثل CYP2C9...",
      "clinicalEffect": "التأثير الدوائي والسريري المتوقع...",
      "possibleComplications": "الأعراض والمضاعفات المحتملة...",
      "canCombineGuidance": "هل يمكن الجمع أم يفضل التجنب وتحت أي شروط...",
      "monitoringAndDoseGuidance": "المراقبة السريرية / الفحوصات المطلوبة / الحاجة لتقييم تعديل الجرعة أو بديل مع الطبيب...",
      "warningSigns": "العلامات والأعراض التي تستدعي الانتباه ومراجعة الطبيب فوراً...",
      "recommendation": "التوصية السريرية المتكاملة للصيدلي والطبيب...",
      "sourceDiscrepancyNote": "توضيح أي اختلاف بين المراجع إن وجد أو نص فارغ",
      "requiresClinicalReview": true,
      "supportingUrls": ["https://..."]
    }
  ],
  "cumulativeInteractions": [
    {
      "involvedSubstances": ["...", "...", "..."],
      "severity": "major | moderate | minor | unknown",
      "evidenceStatus": "proven | probable | theoretical | insufficient",
      "evidenceLevelAr": "...",
      "interactionTitleAr": "عنوان التداخل التراكمي...",
      "mechanism": "...",
      "cumulativeClinicalRisk": "...",
      "possibleComplications": "...",
      "canCombineGuidance": "...",
      "monitoringAndDoseGuidance": "...",
      "warningSigns": "...",
      "recommendation": "...",
      "supportingUrls": ["https://..."]
    }
  ],
  "unassessablePairs": [
    {
      "substanceA": "...",
      "substanceB": "...",
      "reasonAr": "..."
    }
  ],
  "generalClinicalNoteAr": "ملخص توجيهي سريري عام حول هذه التوليفة وحدود التقييم السريري."
}`;

  const INTERACTION_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
      normalizedSubstances: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            input: { type: 'string' },
            canonicalGeneric: { type: 'string' },
            recognizedSynonyms: { type: 'array', items: { type: 'string' } },
          },
          required: ['input', 'canonicalGeneric'],
        },
      },
      pairwiseInteractions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            substanceA: { type: 'string' },
            substanceB: { type: 'string' },
            canonicalA: { type: 'string' },
            canonicalB: { type: 'string' },
            synonymsMatchedNote: { type: 'string' },
            nameConfusionGuardNote: { type: 'string' },
            severity: { type: 'string', enum: ['major', 'moderate', 'minor', 'unknown'] },
            evidenceStatus: {
              type: 'string',
              enum: ['proven', 'probable', 'theoretical', 'insufficient'],
            },
            evidenceLevelAr: { type: 'string' },
            mechanism: { type: 'string' },
            clinicalEffect: { type: 'string' },
            possibleComplications: { type: 'string' },
            canCombineGuidance: { type: 'string' },
            monitoringAndDoseGuidance: { type: 'string' },
            warningSigns: { type: 'string' },
            recommendation: { type: 'string' },
            sourceDiscrepancyNote: { type: 'string' },
            requiresClinicalReview: { type: 'boolean' },
            supportingUrls: { type: 'array', items: { type: 'string' } },
          },
          required: [
            'substanceA',
            'substanceB',
            'severity',
            'evidenceStatus',
            'mechanism',
            'clinicalEffect',
            'possibleComplications',
            'canCombineGuidance',
            'monitoringAndDoseGuidance',
            'warningSigns',
            'recommendation',
          ],
        },
      },
      cumulativeInteractions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            involvedSubstances: { type: 'array', items: { type: 'string' } },
            severity: { type: 'string', enum: ['major', 'moderate', 'minor', 'unknown'] },
            evidenceStatus: {
              type: 'string',
              enum: ['proven', 'probable', 'theoretical', 'insufficient'],
            },
            evidenceLevelAr: { type: 'string' },
            interactionTitleAr: { type: 'string' },
            mechanism: { type: 'string' },
            cumulativeClinicalRisk: { type: 'string' },
            possibleComplications: { type: 'string' },
            canCombineGuidance: { type: 'string' },
            monitoringAndDoseGuidance: { type: 'string' },
            warningSigns: { type: 'string' },
            recommendation: { type: 'string' },
            supportingUrls: { type: 'array', items: { type: 'string' } },
          },
          required: [
            'involvedSubstances',
            'severity',
            'evidenceStatus',
            'interactionTitleAr',
            'mechanism',
            'cumulativeClinicalRisk',
            'recommendation',
          ],
        },
      },
      unassessablePairs: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            substanceA: { type: 'string' },
            substanceB: { type: 'string' },
            reasonAr: { type: 'string' },
          },
          required: ['substanceA', 'substanceB', 'reasonAr'],
        },
      },
      generalClinicalNoteAr: { type: 'string' },
    },
    required: ['pairwiseInteractions', 'generalClinicalNoteAr'],
  };

  const attempts: Array<{ modelId: string; useSearch: boolean; timeoutMs: number }> = [
    { modelId: 'gemini-3.5-flash-lite', useSearch: true, timeoutMs: 12000 },
    { modelId: 'gemini-3.5-flash-lite', useSearch: false, timeoutMs: 22000 },
    { modelId: 'gemini-4-hydrogen', useSearch: false, timeoutMs: 28000 },
  ];
  let lastErrorMsg = '';
  let searchToolLimited = false;

  for (const attempt of attempts) {
    try {
      const interaction = await ai.interactions.create(
        {
          model: attempt.modelId,
          input: promptText,
          ...(attempt.useSearch ? { tools: [{ type: 'google_search' }] } : {}),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: INTERACTION_RESPONSE_SCHEMA,
          },
          store: false,
        },
        { maxRetries: 0, timeout: attempt.timeoutMs }
      );

      const groundedCitations: InteractionCitationSource[] = [];
      for (const step of interaction.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text') {
              for (const ann of block.annotations ?? []) {
                if (ann.type === 'url_citation' && ann.url) {
                  const cleanUrl = sanitizeMedicalUrl(ann.url);
                  if (cleanUrl) {
                    groundedCitations.push({
                      sourceName: ann.title || classifySourceCategory(cleanUrl),
                      sourceCategory: classifySourceCategory(cleanUrl, ann.title || ''),
                      title: (ann.title || cleanUrl).slice(0, 180),
                      url: cleanUrl,
                    });
                  }
                }
              }
            }
          }
        }
      }

      const parsed = parseJsonObject<RawAiAnalysisPayload>(interaction.output_text);
      if (
        parsed &&
        (Array.isArray(parsed.pairwiseInteractions) || Array.isArray(parsed.cumulativeInteractions))
      ) {
        return {
          parsed,
          groundedCitations: deduplicateCitations(groundedCitations),
          modelId: attempt.modelId,
          usedGoogleSearchGrounding: attempt.useSearch,
          errorMessageAr:
            !attempt.useSearch && searchToolLimited
              ? 'تم التحليل السريري بالذكاء الاصطناعي استناداً إلى نشرات OpenFDA وDailyMed وPubMed وMedlinePlus المسترجعة (البحث المباشر الإضافي مقيد مؤقتاً بحصة الاستعلام).'
              : undefined,
        };
      }
      lastErrorMsg = 'تعذر تحليل البنية الطبية المسترجعة من نموذج الذكاء الاصطناعي.';
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || 'Unknown AI error');
      if (attempt.useSearch && (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota'))) {
        searchToolLimited = true;
      }
      lastErrorMsg = msg;
    }
  }

  return {
    parsed: null,
    groundedCitations: [],
    modelId: '',
    usedGoogleSearchGrounding: false,
    errorMessageAr:
      lastErrorMsg.includes('429') || lastErrorMsg.includes('RESOURCE_EXHAUSTED')
        ? 'تم بلوغ حد الطلبات المؤقت لخدمة الذكاء الاصطناعي؛ تم عرض المقتطفات المباشرة من المصادر الرسمية المتاحة.'
        : 'تعذر إتمام التوليف عبر الذكاء الاصطناعي حالياً؛ تم عرض المقتطفات المباشرة من المصادر الرسمية المتاحة.',
  };
}

export async function runAiDrugInteractionResearch(params: {
  substances: string[];
  forceRefresh?: boolean;
}): Promise<AiInteractionResearchResponse> {
  const uniqueClean = Array.from(
    new Map(
      params.substances
        .map((s) => s.trim())
        .filter((s) => s.length >= 2)
        .map((s) => [s.toLowerCase(), s])
    ).values()
  ).slice(0, 8);

  if (uniqueClean.length < 2) {
    throw new Error('يرجى إدخال مادتين علميتين على الأقل لإجراء البحث السريري عن التداخلات.');
  }

  const cacheKey = uniqueClean
    .map((s) => normalizeUsanLookupTerm(s).toLowerCase())
    .sort()
    .join('|');

  if (!params.forceRefresh) {
    const cached = researchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { ...cached.value, fromCache: true };
    }
    const existingInflight = inflightResearch.get(cacheKey);
    if (existingInflight) {
      return existingInflight;
    }
  }

  const task = (async (): Promise<AiInteractionResearchResponse> => {
    const searchedAt = new Date().toISOString();

    // 1. Resolve all substances via OpenFDA, DailyMed, RxNorm & MedlinePlus in parallel
    const resolved = await Promise.all(uniqueClean.map((s) => resolveSubstanceProfile(s)));
    const bundles = resolved.map((r) => r.bundle);

    // 2. Build all pairwise combinations & query PubMed for each pair in parallel (capped cleanly)
    const pairInputs: Array<{ a: string; b: string; idxA: number; idxB: number }> = [];
    for (let i = 0; i < bundles.length; i++) {
      for (let j = i + 1; j < bundles.length; j++) {
        pairInputs.push({
          a: bundles[i].input,
          b: bundles[j].input,
          idxA: i,
          idxB: j,
        });
      }
    }

    const pairPubMedMap = new Map<string, InteractionCitationSource[]>();
    const pubmedStatuses: Array<'ok' | 'empty' | 'unavailable'> = [];

    await Promise.all(
      pairInputs.slice(0, 10).map(async (pair) => {
        const res = await fetchPairPubMedLiterature(pair.a, pair.b);
        pubmedStatuses.push(res.status);
        pairPubMedMap.set(`${pair.a}__${pair.b}`, res.refs);
      })
    );

    // 3. Call Gemini Interactions API with Google Search grounding over real retrieved evidence
    const aiSynthesis = await runGeminiClinicalInteractionSynthesis({
      bundles,
      pairPubMedMap,
      pairInputs: pairInputs.map((p) => ({ a: p.a, b: p.b })),
    });

    // Build allowlisted real citation URL set (retrieved APIs + Google Search url_citation)
    const retrievedCatalogUrls = new Map<string, InteractionCitationSource>();
    for (const b of bundles) {
      if (b.fdaUrl) {
        const u = sanitizeMedicalUrl(b.fdaUrl);
        if (u) {
          retrievedCatalogUrls.set(u, {
            sourceName: 'OpenFDA / DailyMed Drug Label',
            sourceCategory: classifySourceCategory(u, 'OpenFDA'),
            title: `${b.canonicalGeneric} — FDA Label`,
            url: u,
            publishedDate: b.fdaEffectiveDate || undefined,
          });
        }
      }
      if (b.dailymedUrl) {
        const u = sanitizeMedicalUrl(b.dailymedUrl);
        if (u) {
          retrievedCatalogUrls.set(u, {
            sourceName: 'DailyMed (NLM)',
            sourceCategory: 'DailyMed',
            title: b.dailymedTitle || `${b.canonicalGeneric} — DailyMed`,
            url: u,
          });
        }
      }
      if (b.medlineSource) {
        const u = sanitizeMedicalUrl(b.medlineSource.url);
        if (u) retrievedCatalogUrls.set(u, b.medlineSource);
      }
    }
    for (const refs of pairPubMedMap.values()) {
      for (const r of refs) {
        const u = sanitizeMedicalUrl(r.url);
        if (u) retrievedCatalogUrls.set(u, r);
      }
    }
    for (const gc of aiSynthesis.groundedCitations) {
      const u = sanitizeMedicalUrl(gc.url);
      if (u && !retrievedCatalogUrls.has(u)) {
        retrievedCatalogUrls.set(u, gc);
      }
    }

    const resolveSupportingSources = (
      rawUrls: string[] | undefined,
      subA: string,
      subB?: string
    ): InteractionCitationSource[] => {
      const collected: InteractionCitationSource[] = [];
      for (const raw of rawUrls || []) {
        const clean = sanitizeMedicalUrl(raw);
        if (!clean) continue;
        // Only attach URLs verified by our live retrieval or Google Search grounding
        const verified = retrievedCatalogUrls.get(clean);
        if (verified) {
          collected.push(verified);
        }
      }
      // Attach direct PubMed hits for that pair if any (bidirectional + USAN-normalized)
      if (subB) {
        for (const [key, refs] of pairPubMedMap.entries()) {
          const [kA, kB] = key.split('__');
          const nA = normalizeUsanLookupTerm(subA).toLowerCase();
          const nB = normalizeUsanLookupTerm(subB).toLowerCase();
          const nkA = normalizeUsanLookupTerm(kA || '').toLowerCase();
          const nkB = normalizeUsanLookupTerm(kB || '').toLowerCase();
          if ((nkA === nA && nkB === nB) || (nkA === nB && nkB === nA)) {
            collected.push(...refs);
          }
        }
      }
      // Attach matching FDA / DailyMed / MedlinePlus labels for the involved substances
      const normSubA = normalizeUsanLookupTerm(subA).toLowerCase();
      const normSubB = subB ? normalizeUsanLookupTerm(subB).toLowerCase() : '';
      for (const b of bundles) {
        const bTerms = [
          b.input.toLowerCase(),
          b.usanTerm.toLowerCase(),
          b.canonicalGeneric.toLowerCase(),
          ...b.recognizedSynonyms.map((s) => s.toLowerCase()),
        ];
        const matchesSub =
          bTerms.some((t) => t === subA.toLowerCase() || t === normSubA || t.includes(normSubA)) ||
          (normSubB &&
            bTerms.some((t) => t === subB!.toLowerCase() || t === normSubB || t.includes(normSubB)));
        if (matchesSub) {
          if (b.fdaUrl) {
            const c = retrievedCatalogUrls.get(b.fdaUrl);
            if (c) collected.push(c);
          }
          if (b.medlineSource) collected.push(b.medlineSource);
        }
      }
      return deduplicateCitations(collected);
    };

    const pairwiseInteractions: ClinicalInteractionPairResult[] = [];
    const cumulativeInteractions: MultiDrugCumulativeInteraction[] = [];
    const unassessablePairs: UnassessablePairNote[] = [];

    if (aiSynthesis.parsed) {
      for (let idx = 0; idx < (aiSynthesis.parsed.pairwiseInteractions || []).length; idx++) {
        const item = aiSynthesis.parsed.pairwiseInteractions![idx];
        const subA = (item.substanceA || '').trim();
        const subB = (item.substanceB || '').trim();
        if (!subA || !subB) continue;

        const sources = resolveSupportingSources(item.supportingUrls, subA, subB);
        const sev = normalizeSeverity(item.severity);
        const evStatus = normalizeEvidenceStatus(item.evidenceStatus);
        const uniqueSourceDomains = new Set(sources.map((s) => s.sourceCategory));

        let originIndicator: InteractionOriginIndicator = 'external_discovered';
        if (evStatus === 'insufficient' || item.requiresClinicalReview === true) {
          originIndicator =
            uniqueSourceDomains.size >= 2 && evStatus !== 'insufficient'
              ? 'multi_source_verified'
              : 'needs_review';
        } else if (uniqueSourceDomains.size >= 2) {
          originIndicator = 'multi_source_verified';
        }

        pairwiseInteractions.push({
          id: `ai_pair_${idx}_${Date.now().toString(36)}`,
          substanceA: subA,
          substanceB: subB,
          canonicalA: item.canonicalA?.trim() || undefined,
          canonicalB: item.canonicalB?.trim() || undefined,
          synonymsMatchedNote: item.synonymsMatchedNote?.trim() || undefined,
          nameConfusionGuardNote: item.nameConfusionGuardNote?.trim() || undefined,
          severity: sev,
          evidenceStatus: evStatus,
          evidenceLevelAr:
            item.evidenceLevelAr?.trim() ||
            (evStatus === 'proven'
              ? 'قوي — مثبت علمياً'
              : evStatus === 'probable'
                ? 'متوسط — محتمل سريرياً'
                : evStatus === 'theoretical'
                  ? 'محدود — نظري'
                  : 'غير مؤكد — يحتاج مراجعة'),
          mechanism:
            item.mechanism?.trim() ||
            'لم تتوفر تفاصيل كافية حول الآلية الدوائية الدقيقة في المصادر المسترجعة.',
          clinicalEffect:
            item.clinicalEffect?.trim() ||
            'يرجى مراجعة المراجع المعتمدة لتقدير التأثير السريري وفق حالة المريض.',
          possibleComplications:
            item.possibleComplications?.trim() ||
            'تعتمد المضاعفات على الجرعة وعوامل الخطورة الفردية للمريض.',
          canCombineGuidance:
            item.canCombineGuidance?.trim() ||
            'يتطلب الجمع تقييماً سريرياً فردياً وموازنة الفائدة مقابل المخاطر مع الطبيب المعالج.',
          monitoringAndDoseGuidance:
            item.monitoringAndDoseGuidance?.trim() ||
            'مراقبة سريرية ومخبرية مناسبة وتقييم الحاجة لتعديل الجرعة أو اختيار بديل مع الطبيب.',
          warningSigns:
            item.warningSigns?.trim() ||
            'مراقبة أي أعراض غير معتادة أو تفاقم للآثار الجانبية وإبلاغ الطبيب.',
          recommendation:
            item.recommendation?.trim() ||
            'توصية مساعدة: استشارة الطبيب المعالج ومراجعة المراجع المعتمدة قبل أي تعديل علاجي.',
          sourceDiscrepancyNote: item.sourceDiscrepancyNote?.trim() || undefined,
          sources,
          originIndicator,
          searchedAt,
          requiresClinicalReview: item.requiresClinicalReview ?? evStatus !== 'proven',
        });
      }

      for (let idx = 0; idx < (aiSynthesis.parsed.cumulativeInteractions || []).length; idx++) {
        const cum = aiSynthesis.parsed.cumulativeInteractions![idx];
        const involved = (cum.involvedSubstances || []).filter(Boolean);
        if (involved.length < 3) continue;
        const sev = normalizeSeverity(cum.severity);
        const evStatus = normalizeEvidenceStatus(cum.evidenceStatus);
        const sources = resolveSupportingSources(cum.supportingUrls, involved[0], involved[1]);

        cumulativeInteractions.push({
          id: `ai_cum_${idx}_${Date.now().toString(36)}`,
          involvedSubstances: involved,
          severity: sev,
          evidenceStatus: evStatus,
          evidenceLevelAr: cum.evidenceLevelAr?.trim() || 'تقييم تفاعلي تراكمي',
          interactionTitleAr:
            cum.interactionTitleAr?.trim() || `تأثير تراكمي لاجتماع ${involved.length} مواد دوائية`,
          mechanism: cum.mechanism?.trim() || 'تآزر أو تداخل دوائي متعدد المسارات.',
          cumulativeClinicalRisk:
            cum.cumulativeClinicalRisk?.trim() || 'احتمالية زيادة الخطورة السريرية عند الجمع.',
          possibleComplications:
            cum.possibleComplications?.trim() || 'مضاعفات تراكمية تستلزم الحذر والمراقبة.',
          canCombineGuidance:
            cum.canCombineGuidance?.trim() || 'يتطلب الجمع تقييم الطبيب المعالج ومراجعة البدائل.',
          monitoringAndDoseGuidance:
            cum.monitoringAndDoseGuidance?.trim() || 'مراقبة سريرية ومخبرية مكثفة.',
          warningSigns: cum.warningSigns?.trim() || 'مراقبة الأعراض الجانبية المتزايدة.',
          recommendation:
            cum.recommendation?.trim() ||
            'أداة مساعدة: تقييم التوليفة كاملة مع الطبيب المعالج دون إيقاف أي دواء تلقائياً.',
          sources,
        });
      }

      for (const un of aiSynthesis.parsed.unassessablePairs || []) {
        if (un.substanceA?.trim() && un.substanceB?.trim()) {
          unassessablePairs.push({
            substanceA: un.substanceA.trim(),
            substanceB: un.substanceB.trim(),
            reasonAr:
              un.reasonAr?.trim() ||
              'لم تتوفر بيانات كافية لتأكيد أو نفي التداخل بشكل قاطع في المصادر المتاحة.',
          });
        }
      }
    } else {
      // AI unavailable or failed: return honest FDA/PubMed text findings without fabricating AI claims
      for (const pair of pairInputs) {
        const bA = bundles[pair.idxA];
        const bB = bundles[pair.idxB];
        const pubRefs = pairPubMedMap.get(`${pair.a}__${pair.b}`) || [];
        const bTokens = [bB.input.toLowerCase(), bB.usanTerm.toLowerCase(), ...bB.recognizedSynonyms.map((s) => s.toLowerCase())].filter((t) => t.length >= 4);
        const aTokens = [bA.input.toLowerCase(), bA.usanTerm.toLowerCase(), ...bA.recognizedSynonyms.map((s) => s.toLowerCase())].filter((t) => t.length >= 4);
        const aMentionsB = bTokens.some((tok) => bA.fdaInteractionsText.toLowerCase().includes(tok));
        const bMentionsA = aTokens.some((tok) => bB.fdaInteractionsText.toLowerCase().includes(tok));

        const sources = resolveSupportingSources([], pair.a, pair.b);
        if (aMentionsB || bMentionsA || pubRefs.length > 0) {
          pairwiseInteractions.push({
            id: `api_fallback_${pair.idxA}_${pair.idxB}`,
            substanceA: pair.a,
            substanceB: pair.b,
            canonicalA: bA.canonicalGeneric,
            canonicalB: bB.canonicalGeneric,
            severity: 'unknown',
            evidenceStatus: 'probable',
            evidenceLevelAr: 'مقتطف أولي من المصادر الرسمية (بانتظار التقييم السريري)',
            mechanism: aMentionsB
              ? `ورد ذكر ${pair.b} في قسم Drug Interactions بنشرة FDA الخاصة بـ ${pair.a}: ${bA.fdaInteractionsText.slice(0, 420)}`
              : bMentionsA
                ? `ورد ذكر ${pair.a} في قسم Drug Interactions بنشرة FDA الخاصة بـ ${pair.b}: ${bB.fdaInteractionsText.slice(0, 420)}`
                : `توجد أبحاث منشورة في PubMed تربط بين المادتين (${pubRefs[0]?.title || ''}).`,
            clinicalEffect: 'يرجى فتح رابط النشرة الرسمية أو PubMed أدناه لمراجعة التفاصيل الدقيقة.',
            possibleComplications: 'تُراجع مباشرة في النشرة الطبية المعتمدة.',
            canCombineGuidance: 'يخضع لتقييم الصيدلي والطبيب بعد مراجعة المصدر.',
            monitoringAndDoseGuidance: 'راجع النشرة الدوائية لتفاصيل الجرعة والمراقبة.',
            warningSigns: 'تابع أي أعراض غير معتادة وفق النشرة الرسمية.',
            recommendation: 'افتح المصدر الرسمي المرفق وراجع الحالة سريرياً قبل الاعتماد.',
            sources,
            originIndicator: 'needs_review',
            searchedAt,
            requiresClinicalReview: true,
          });
        } else {
          unassessablePairs.push({
            substanceA: pair.a,
            substanceB: pair.b,
            reasonAr:
              'تعذر إكمال التحليل عبر الذكاء الاصطناعي حالياً، ولم يظهر ذكر صريح مباشر بين المادتين في المقتطفات المختصرة لنشرات FDA أو PubMed. عدم العثور على نتيجة لا ينفي وجود تداخل محتمل.',
          });
        }
      }
    }

    pairwiseInteractions.sort((a, b) => severityRank(a.severity) - severityRank(b.severity));
    cumulativeInteractions.sort((a, b) => severityRank(a.severity) - severityRank(b.severity));

    const fdaAnyOk = resolved.some((r) => r.fdaStatus === 'ok');
    const fdaAnyAvail = resolved.some((r) => r.fdaStatus !== 'unavailable');
    const dmAnyOk = resolved.some((r) => r.dailymedStatus === 'ok');
    const mpAnyOk = resolved.some((r) => r.medlineStatus === 'ok');
    const pmAnyOk = pubmedStatuses.some((s) => s === 'ok');
    const pmAnyAvail = pubmedStatuses.some((s) => s !== 'unavailable');
    const groundedDomains = new Set(aiSynthesis.groundedCitations.map((c) => c.sourceCategory));

    const checkedSources: CheckedSourceAudit[] = [
      {
        sourceId: 'openfda',
        sourceName: 'OpenFDA Drug Labels',
        status: fdaAnyOk ? 'ok' : fdaAnyAvail ? 'empty' : 'unavailable',
        detail: fdaAnyOk ? 'تم استخراج نصوص قسم التداخلات الرسمية' : 'لم تتوفر نشرة مطابقة أو الخادم مقيّد',
      },
      {
        sourceId: 'dailymed',
        sourceName: 'DailyMed (NIH)',
        status: dmAnyOk ? 'ok' : 'empty',
        detail: dmAnyOk ? 'تم التحقق من روابط SPL المعتمدة' : 'لم تتوفر روابط SPL إضافية',
      },
      {
        sourceId: 'pubmed',
        sourceName: 'PubMed / NCBI',
        status: pmAnyOk ? 'ok' : pmAnyAvail ? 'empty' : 'unavailable',
        detail: pmAnyOk ? 'تم العثور على أبحاث ومراجعات محكمة' : 'لا توجد دراسات ثنائية مباشرة مطابقة',
      },
      {
        sourceId: 'medlineplus',
        sourceName: 'MedlinePlus & RxNorm (NIH)',
        status: mpAnyOk ? 'ok' : 'empty',
        detail: mpAnyOk ? 'تم التحقق من المرادفات وملخص MedlinePlus' : 'تم التحقق عبر RxNorm فقط أو غير متاح',
      },
      {
        sourceId: 'gemini_search',
        sourceName: aiSynthesis.usedGoogleSearchGrounding
          ? 'AI + Google Search Grounding (EMA / NHS / Drugs.com / BNF)'
          : 'التحليل السريري بالذكاء الاصطناعي (فوق المصادر المسترجعة)',
        status: aiSynthesis.parsed ? 'ok' : 'unavailable',
        detail: aiSynthesis.parsed
          ? groundedDomains.size > 0
            ? `مصادر مستشهد بها فعلياً: ${Array.from(groundedDomains).join('، ')}`
            : 'تم التحليل السريري استناداً إلى نشرات OpenFDA وDailyMed وPubMed وMedlinePlus'
          : aiSynthesis.errorMessageAr || 'غير متاح حالياً',
      },
    ];

    const normalizedSubstances = bundles.map((b) => {
      const aiNorm = aiSynthesis.parsed?.normalizedSubstances?.find(
        (n) => (n.input || '').toLowerCase() === b.input.toLowerCase()
      );
      const mergedSynonyms = Array.from(
        new Set([...b.recognizedSynonyms, ...(aiNorm?.recognizedSynonyms || [])])
      ).slice(0, 8);
      return {
        input: b.input,
        canonicalGeneric: aiNorm?.canonicalGeneric?.trim() || b.canonicalGeneric,
        recognizedSynonyms: mergedSynonyms,
        rxcui: b.rxcui,
      };
    });

    const result: AiInteractionResearchResponse = {
      queriedSubstances: uniqueClean,
      normalizedSubstances,
      pairwiseInteractions,
      cumulativeInteractions,
      unassessablePairs,
      checkedSources,
      generalClinicalNoteAr:
        aiSynthesis.parsed?.generalClinicalNoteAr?.trim() ||
        'تنبيه مهني: هذه النتائج أداة مساعدة للصيدلي والطبيب وتستند إلى المراجع المرفقة؛ لا يُغني غياب نتيجة أو وجودها عن التقييم السريري الشامل لحالة المريض.',
      aiUsed: Boolean(aiSynthesis.parsed),
      aiModelId: aiSynthesis.modelId || undefined,
      aiStatusMessageAr: aiSynthesis.errorMessageAr,
      searchedAt,
    };

    if (result.aiUsed) {
      if (researchCache.size >= MAX_CACHE_SIZE) {
        const oldest = researchCache.keys().next().value;
        if (oldest) researchCache.delete(oldest);
      }
      researchCache.set(cacheKey, {
        expiresAt: Date.now() + INTERACTION_CACHE_TTL_MS,
        value: result,
      });
    }

    return result;
  })();

  inflightResearch.set(cacheKey, task);
  try {
    return await task;
  } finally {
    inflightResearch.delete(cacheKey);
  }
}

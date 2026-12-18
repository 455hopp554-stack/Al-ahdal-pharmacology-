export type ClinicalInteractionSeverity = 'major' | 'moderate' | 'minor' | 'unknown';

export type InteractionEvidenceStatus =
  | 'proven'
  | 'probable'
  | 'theoretical'
  | 'insufficient';

export type InteractionOriginIndicator =
  | 'local_db'
  | 'external_discovered'
  | 'multi_source_verified'
  | 'needs_review';

export interface InteractionCitationSource {
  sourceName: string;
  sourceCategory:
    | 'FDA'
    | 'DailyMed'
    | 'PubMed'
    | 'MedlinePlus'
    | 'NHS'
    | 'EMA'
    | 'Drugs.com'
    | 'BNF'
    | 'ClinicalReference'
    | 'LocalDB'
    | 'Other';
  title: string;
  url: string;
  publishedDate?: string;
}

export interface CheckedSourceAudit {
  sourceId: string;
  sourceName: string;
  status: 'ok' | 'empty' | 'unavailable';
  detail: string;
}

export interface ClinicalInteractionPairResult {
  id: string;
  substanceA: string;
  substanceB: string;
  canonicalA?: string;
  canonicalB?: string;
  synonymsMatchedNote?: string;
  nameConfusionGuardNote?: string;
  severity: ClinicalInteractionSeverity;
  evidenceStatus: InteractionEvidenceStatus;
  evidenceLevelAr: string;
  mechanism: string;
  clinicalEffect: string;
  possibleComplications: string;
  canCombineGuidance: string;
  monitoringAndDoseGuidance: string;
  warningSigns: string;
  recommendation: string;
  sourceDiscrepancyNote?: string;
  sources: InteractionCitationSource[];
  originIndicator: InteractionOriginIndicator;
  searchedAt: string;
  requiresClinicalReview: boolean;
}

export interface MultiDrugCumulativeInteraction {
  id: string;
  involvedSubstances: string[];
  severity: ClinicalInteractionSeverity;
  evidenceStatus: InteractionEvidenceStatus;
  evidenceLevelAr: string;
  interactionTitleAr: string;
  mechanism: string;
  cumulativeClinicalRisk: string;
  possibleComplications: string;
  canCombineGuidance: string;
  monitoringAndDoseGuidance: string;
  warningSigns: string;
  recommendation: string;
  sources: InteractionCitationSource[];
}

export interface UnassessablePairNote {
  substanceA: string;
  substanceB: string;
  reasonAr: string;
}

export interface AiInteractionResearchResponse {
  queriedSubstances: string[];
  normalizedSubstances: Array<{
    input: string;
    canonicalGeneric: string;
    recognizedSynonyms: string[];
    rxcui?: string | null;
  }>;
  pairwiseInteractions: ClinicalInteractionPairResult[];
  cumulativeInteractions: MultiDrugCumulativeInteraction[];
  unassessablePairs: UnassessablePairNote[];
  checkedSources: CheckedSourceAudit[];
  generalClinicalNoteAr: string;
  aiUsed: boolean;
  aiModelId?: string;
  aiStatusMessageAr?: string;
  searchedAt: string;
  fromCache?: boolean;
}

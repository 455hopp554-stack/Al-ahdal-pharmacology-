import type {
  DrugFull,
  DrugIntakeAuditStatus,
  DrugIntakeSource,
} from '../types/pharmacology';
import {
  evaluateDrugConflict,
  type ConflictDrugInput,
  type DrugConflictEvaluationResult,
  type PackagingImageMatchAdvisory,
} from '../../shared/drugConflictEngine';
import {
  logDrugIntakeConflict,
  updateDrugIntakeConflictStatus,
} from '../db/database';
import { auth } from '../firebase/firebaseApp';

async function getAuthBearerHeaders(): Promise<Record<string, string> | null> {
  try {
    const user = auth?.currentUser;
    if (!user) return null;
    const token = await user.getIdToken();
    if (!token) return null;
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };
  } catch {
    return null;
  }
}

function toLightweightConflictDrug(d: DrugFull): ConflictDrugInput {
  return {
    id: d.id,
    brandName: d.brandName,
    genericName: d.genericName,
    strength: d.strength,
    dosageForm: d.dosageForm,
    administration: d.administration,
    manufacturer: d.manufacturer,
    fullComposition: d.fullComposition,
    barcode: d.barcode,
    barcodes: (d.barcodes || []).map((b) => ({
      code: b.code,
      status: b.status,
      isPrimary: b.isPrimary,
    })),
    ingredients: (d.ingredients || []).map((i) => ({
      name: i.name,
      strength: i.strength,
      unit: i.unit,
      percentage: i.percentage,
    })),
  };
}

export async function computeImageDHash(
  source: Blob | string
): Promise<string | undefined> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return undefined;
  let objectUrl: string | null = null;
  try {
    const imgSrc =
      typeof source === 'string'
        ? source.startsWith('data:')
          ? source
          : `data:image/jpeg;base64,${source}`
        : ((objectUrl = URL.createObjectURL(source)), objectUrl);

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = imgSrc;
    });

    const canvas = document.createElement('canvas');
    canvas.width = 9;
    canvas.height = 8;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(img, 0, 0, 9, 8);
    const { data } = ctx.getImageData(0, 0, 9, 8);

    const gray: number[] = [];
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 9; x++) {
        const idx = (y * 9 + x) * 4;
        gray.push(data[idx] * 0.299 + data[idx + 1] * 0.587 + data[idx + 2] * 0.114);
      }
    }

    let bits = '';
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const left = gray[y * 9 + x];
        const right = gray[y * 9 + x + 1];
        bits += left > right ? '1' : '0';
      }
    }

    let hex = '';
    for (let i = 0; i < 64; i += 4) {
      hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
    }
    return hex;
  } catch {
    return undefined;
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export async function comparePackagingImagesWithExisting(params: {
  candidateImages: Array<{ mimeType: string; dataBase64?: string; blob?: Blob }>;
  candidateMetadata?: ConflictDrugInput;
  existingDrugs: DrugFull[];
  useAiVision?: boolean;
}): Promise<{
  advisories: PackagingImageMatchAdvisory[];
  clarityWarningAr: string | null;
}> {
  if (
    typeof navigator !== 'undefined' &&
    navigator.onLine === false
  ) {
    return { advisories: [], clarityWarningAr: null };
  }

  const normalizedCandImages = await Promise.all(
    params.candidateImages.slice(0, 3).map(async (im) => {
      const dataBase64 =
        im.dataBase64 || (im.blob ? await blobToBase64(im.blob) : '');
      const dHash = im.blob
        ? await computeImageDHash(im.blob)
        : dataBase64
          ? await computeImageDHash(`data:${im.mimeType || 'image/jpeg'};base64,${dataBase64}`)
          : undefined;
      return {
        mimeType: im.mimeType || 'image/jpeg',
        dataBase64,
        dHash,
      };
    })
  );

  const validCand = normalizedCandImages.filter((im) => im.dataBase64.length > 0);
  if (validCand.length === 0) {
    return { advisories: [], clarityWarningAr: null };
  }

  // Only inspect catalog drugs that actually have images (limit to 35 nearest/recent to keep payload crisp)
  const drugsWithImages = params.existingDrugs.filter((d) => d.images && d.images.length > 0).slice(0, 35);
  if (drugsWithImages.length === 0) {
    return { advisories: [], clarityWarningAr: null };
  }

  const existingCatalog = await Promise.all(
    drugsWithImages.map(async (d) => {
      const primaryImg = d.images.find((im) => im.isPrimary) || d.images[0];
      const dHash = primaryImg?.blob ? await computeImageDHash(primaryImg.blob) : undefined;
      return {
        drugId: d.id,
        brandName: d.brandName,
        genericName: d.genericName,
        strength: d.strength,
        dosageForm: d.dosageForm,
        barcode: d.barcode,
        images: primaryImg
          ? [
              {
                dHash,
                mimeType: primaryImg.mimeType,
                // Include first existing image base64 ONLY if useAiVision requested & compact
                ...(params.useAiVision && primaryImg.blob.size < 450_000
                  ? { dataBase64: await blobToBase64(primaryImg.blob) }
                  : {}),
              },
            ]
          : [],
      };
    })
  );

  try {
    const resp = await fetch('/api/drugs/compare-packaging-images', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        candidateImages: validCand,
        candidateMetadata: params.candidateMetadata,
        existingCatalog,
        useAiVision: Boolean(params.useAiVision),
      }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!resp.ok) {
      return { advisories: [], clarityWarningAr: null };
    }
    const data = await resp.json();
    return {
      advisories: Array.isArray(data?.advisories) ? data.advisories : [],
      clarityWarningAr: typeof data?.clarityWarningAr === 'string' ? data.clarityWarningAr : null,
    };
  } catch {
    return { advisories: [], clarityWarningAr: null };
  }
}

export interface PreSaveVerificationResponse {
  evaluation: DrugConflictEvaluationResult<DrugFull>;
  lockToken: string | null;
  concurrentConflict: boolean;
  localAuditId?: string;
  serverAuditId?: string;
  clarityWarningAr: string | null;
}

export async function verifyDrugIntakeBeforeSave(params: {
  candidate: ConflictDrugInput;
  existingDrugs: DrugFull[];
  excludeDrugId?: string;
  barcodeExceptionReason?: string;
  source: DrugIntakeSource;
  allowOverride?: boolean;
  existingLockToken?: string | null;
  candidateImages?: Array<{ mimeType: string; dataBase64?: string; blob?: Blob }>;
  includeImageCheck?: boolean;
  useAiVision?: boolean;
}): Promise<PreSaveVerificationResponse> {
  let packagingAdvisories: PackagingImageMatchAdvisory[] = [];
  let clarityWarningAr: string | null = null;

  if (params.includeImageCheck && params.candidateImages && params.candidateImages.length > 0) {
    const imgCheck = await comparePackagingImagesWithExisting({
      candidateImages: params.candidateImages,
      candidateMetadata: params.candidate,
      existingDrugs: params.existingDrugs,
      useAiVision: params.useAiVision,
    });
    packagingAdvisories = imgCheck.advisories;
    clarityWarningAr = imgCheck.clarityWarningAr;
  }

  // Always compute full local evaluation first (zero latency, works offline)
  const localEvaluation = evaluateDrugConflict<DrugFull>(params.candidate, params.existingDrugs, {
    excludeDrugId: params.excludeDrugId,
    barcodeExceptionReason: params.barcodeExceptionReason,
    packagingAdvisories,
  });

  let finalEvaluation: DrugConflictEvaluationResult<DrugFull> = localEvaluation;
  let lockToken: string | null = null;
  let concurrentConflict = false;
  let serverAuditId: string | undefined;

  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  if (isOnline && typeof fetch === 'function') {
    try {
      const authHeaders = await getAuthBearerHeaders();
      if (authHeaders) {
        const resp = await fetch('/api/drugs/check-duplicate', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
          candidate: params.candidate,
          existingDrugs: params.existingDrugs.map(toLightweightConflictDrug),
          excludeDrugId: params.excludeDrugId,
          barcodeExceptionReason: params.barcodeExceptionReason,
          source: params.source,
          acquireLock: true,
          existingLockToken: params.existingLockToken || undefined,
          allowOverride: Boolean(params.allowOverride),
          packagingAdvisories,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (resp.ok) {
        const srv = await resp.json();
        lockToken = typeof srv?.lockToken === 'string' ? srv.lockToken : null;
        concurrentConflict = Boolean(srv?.concurrentConflict);
        serverAuditId = typeof srv?.auditId === 'string' ? srv.auditId : undefined;

        if (srv?.evaluation) {
          const srvMatchedId = srv.evaluation.matchedDrug?.id;
          const fullMatched = srvMatchedId
            ? params.existingDrugs.find((d) => d.id === srvMatchedId) || null
            : null;
          const srvBcId = srv.evaluation.barcodeConflictDrug?.id;
          const fullBc = srvBcId
            ? params.existingDrugs.find((d) => d.id === srvBcId) || null
            : null;

          // If server caught a concurrent lock or stronger conflict, use server evaluation
          if (concurrentConflict || srv.evaluation.status !== localEvaluation.status) {
            finalEvaluation = {
              ...localEvaluation,
              ...srv.evaluation,
              matchedDrug: fullMatched || localEvaluation.matchedDrug,
              barcodeConflictDrug: fullBc || localEvaluation.barcodeConflictDrug,
              packagingAdvisories,
            };
          }
        }
      }
      }
    } catch {
      // Offline or unreachable backend: seamless fallback to local conflict engine
    }
  }

  let localAuditId: string | undefined;
  if (
    finalEvaluation.status === 'confirmed_duplicate' ||
    finalEvaluation.status === 'needs_review'
  ) {
    const statusToLog: DrugIntakeAuditStatus =
      finalEvaluation.status === 'confirmed_duplicate'
        ? 'blocked'
        : params.allowOverride
          ? 'confirmed_distinct'
          : 'needs_review';

    try {
      localAuditId = await logDrugIntakeConflict({
        source: params.source,
        conflictStatus: finalEvaluation.status,
        relation: finalEvaluation.relation,
        relationLabelAr: finalEvaluation.relationLabelAr,
        auditStatus: statusToLog,
        matchScore: finalEvaluation.matchScore,
        reasonAr: finalEvaluation.reasonAr,
        candidate: {
          brandName: params.candidate.brandName,
          genericName: params.candidate.genericName,
          strength: params.candidate.strength,
          dosageForm: params.candidate.dosageForm,
          administration: params.candidate.administration,
          barcode: params.candidate.barcode,
        },
        matchedDrug: finalEvaluation.matchedDrug,
        differencesAr: finalEvaluation.differencesAr,
        similaritiesAr: finalEvaluation.similaritiesAr,
      });
    } catch {
      // do not break caller flow if audit write fails
    }
  }

  return {
    evaluation: finalEvaluation,
    lockToken,
    concurrentConflict,
    localAuditId,
    serverAuditId,
    clarityWarningAr,
  };
}

export async function releaseServerIntakeLockClient(
  lockToken: string | null | undefined,
  committed: boolean,
  drugId?: string
): Promise<void> {
  if (!lockToken || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
  try {
    const authHeaders = await getAuthBearerHeaders();
    if (!authHeaders) return;
    await fetch('/api/drugs/release-lock', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ lockToken, committed, drugId }),
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    // TTL auto-expires on server
  }
}

export async function recordConflictOutcomeDecision(params: {
  localAuditId?: string;
  serverAuditId?: string;
  auditStatus: DrugIntakeAuditStatus;
  resolutionNote?: string;
}): Promise<void> {
  if (params.localAuditId) {
    await updateDrugIntakeConflictStatus(
      params.localAuditId,
      params.auditStatus,
      params.resolutionNote
    ).catch(() => undefined);
  }
  if (params.serverAuditId && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    const authHeaders = await getAuthBearerHeaders();
    if (!authHeaders) return;
    await fetch('/api/drugs/conflict-audit/resolve', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        id: params.serverAuditId,
        auditStatus: params.auditStatus,
        resolutionNote: params.resolutionNote,
      }),
      signal: AbortSignal.timeout(4000),
    }).catch(() => undefined);
  }
}

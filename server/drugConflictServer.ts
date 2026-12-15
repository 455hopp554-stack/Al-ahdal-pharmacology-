import crypto from 'crypto';
import fs from 'fs';
import { Type } from '@google/genai';
import {
  evaluateDrugConflict,
  extractBarcodeVariants,
  extractCanonicalIngredients,
  getCandidateBarcodes,
  normalizeBrandName,
  normalizeDosageForm,
  normalizeRoute,
  normalizeStrength,
  type ConflictDrugInput,
  type DrugConflictEvaluationResult,
  type PackagingImageMatchAdvisory,
} from '../shared/drugConflictEngine.ts';
import {
  CENTRAL_GEMINI_PRIMARY_MODEL,
  getCentralThinkingLevel,
} from './aiModelCatalog.ts';
import {
  assertZeroSpendAllowed,
  getGeminiFreeClient,
  markGeminiExternalFailure,
  markGeminiExternalSuccess,
} from './freeAiRouter.ts';

export interface ServerConflictAuditRecord {
  id: string;
  source: string;
  conflictStatus: 'confirmed_duplicate' | 'needs_review';
  relation: string;
  relationLabelAr: string;
  auditStatus: 'blocked' | 'needs_review' | 'confirmed_distinct' | 'opened_existing' | 'cancelled' | 'resolved';
  matchScore: number;
  reasonAr: string;
  candidateBrandName: string;
  candidateGenericName: string;
  candidateStrength: string;
  candidateDosageForm: string;
  candidateAdministration: string;
  candidateBarcode: string;
  matchedDrugId: string | null;
  matchedDrugName: string;
  matchedDrugGeneric: string;
  matchedDrugStrength: string;
  matchedDrugForm: string;
  matchedDrugBarcode: string;
  differencesAr: string[];
  similaritiesAr: string[];
  concurrentLockConflict?: boolean;
  resolutionNote?: string;
  createdAt: string;
  updatedAt: string;
}

const AUDIT_FILE_PATH = '/tmp/pharmacology_conflict_audit.json';
const MAX_AUDIT_RECORDS = 300;
const LOCK_TTL_MS = 15_000;
const RECENT_COMMIT_TTL_MS = 8_000;

interface IntakeLockEntry {
  token: string;
  keys: string[];
  summary: string;
  expiresAt: number;
  createdAt: number;
}

interface RecentCommitEntry {
  keys: string[];
  summary: string;
  drugId?: string;
  expiresAt: number;
}

const activeIntakeLocks = new Map<string, IntakeLockEntry>();
const recentIntakeCommits: RecentCommitEntry[] = [];
let auditLogCache: ServerConflictAuditRecord[] | null = null;

function loadAuditLog(): ServerConflictAuditRecord[] {
  if (auditLogCache) return auditLogCache;
  try {
    if (fs.existsSync(AUDIT_FILE_PATH)) {
      const raw = fs.readFileSync(AUDIT_FILE_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        auditLogCache = parsed.slice(0, MAX_AUDIT_RECORDS);
        return auditLogCache;
      }
    }
  } catch {
    // ignore read errors on ephemeral filesystem
  }
  auditLogCache = [];
  return auditLogCache;
}

function saveAuditLog(items: ServerConflictAuditRecord[]): void {
  const trimmed = items.slice(0, MAX_AUDIT_RECORDS);
  auditLogCache = trimmed;
  try {
    fs.writeFileSync(AUDIT_FILE_PATH, JSON.stringify(trimmed), 'utf8');
  } catch {
    // ignore write failures in restricted environments
  }
}

export function appendServerConflictAudit(
  entry: Omit<ServerConflictAuditRecord, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
): ServerConflictAuditRecord {
  const items = loadAuditLog();
  const now = new Date().toISOString();
  // Dedupe rapid identical logs within 2.5 seconds
  const recentSame = items.find(
    (x) =>
      x.candidateBrandName === entry.candidateBrandName &&
      x.candidateGenericName === entry.candidateGenericName &&
      x.candidateBarcode === entry.candidateBarcode &&
      x.auditStatus === entry.auditStatus &&
      Date.now() - Date.parse(x.createdAt) < 2500
  );
  if (recentSame) return recentSame;

  const record: ServerConflictAuditRecord = {
    ...entry,
    id: entry.id || `srv-conflict-${crypto.randomUUID()}`,
    createdAt: now,
    updatedAt: now,
  };
  saveAuditLog([record, ...items]);
  return record;
}

export function listServerConflictAudits(): ServerConflictAuditRecord[] {
  return [...loadAuditLog()];
}

export function resolveServerConflictAudit(
  id: string,
  auditStatus: ServerConflictAuditRecord['auditStatus'],
  resolutionNote?: string
): ServerConflictAuditRecord | null {
  const items = loadAuditLog();
  const idx = items.findIndex((x) => x.id === id);
  if (idx === -1) return null;
  const updated: ServerConflictAuditRecord = {
    ...items[idx],
    auditStatus,
    ...(resolutionNote !== undefined ? { resolutionNote } : {}),
    updatedAt: new Date().toISOString(),
  };
  const next = [...items];
  next[idx] = updated;
  saveAuditLog(next);
  return updated;
}

function pruneExpiredLocksAndCommits(): void {
  const now = Date.now();
  for (const [token, entry] of activeIntakeLocks.entries()) {
    if (entry.expiresAt <= now) {
      activeIntakeLocks.delete(token);
    }
  }
  while (recentIntakeCommits.length > 0 && recentIntakeCommits[0].expiresAt <= now) {
    recentIntakeCommits.shift();
  }
}

function buildConcurrencyKeys(candidate: ConflictDrugInput): string[] {
  const keys = new Set<string>();
  for (const code of getCandidateBarcodes(candidate)) {
    for (const v of extractBarcodeVariants(code)) {
      keys.add(`bc:${v}`);
    }
  }

  const ings = extractCanonicalIngredients(candidate);
  const strengthSig = normalizeStrength(candidate.strength).signature;
  const form = normalizeDosageForm(candidate.dosageForm);
  const route = normalizeRoute(candidate.administration, form);
  const brand = normalizeBrandName(candidate.brandName, candidate.strength);

  if (ings.length > 0 || brand.strippedStrength) {
    keys.add(
      `id:${ings.join('+')}|${strengthSig}|${form.canonical}|${route}|${brand.phonetic || brand.strippedStrength}`
    );
  }
  return Array.from(keys);
}

export function releaseServerIntakeLock(lockToken?: string | null, committed = false, drugId?: string): void {
  if (!lockToken) return;
  pruneExpiredLocksAndCommits();
  const existing = activeIntakeLocks.get(lockToken);
  if (existing) {
    activeIntakeLocks.delete(lockToken);
    if (committed && existing.keys.length > 0) {
      recentIntakeCommits.push({
        keys: existing.keys,
        summary: existing.summary,
        drugId,
        expiresAt: Date.now() + RECENT_COMMIT_TTL_MS,
      });
    }
  }
}

export function runServerDuplicateCheck(params: {
  candidate: ConflictDrugInput;
  existingDrugs: ConflictDrugInput[];
  excludeDrugId?: string;
  barcodeExceptionReason?: string;
  source?: string;
  acquireLock?: boolean;
  existingLockToken?: string;
  allowOverride?: boolean;
  packagingAdvisories?: PackagingImageMatchAdvisory[];
}): {
  evaluation: DrugConflictEvaluationResult<ConflictDrugInput>;
  lockToken: string | null;
  concurrentConflict: boolean;
  auditId?: string;
} {
  pruneExpiredLocksAndCommits();

  const candidate = params.candidate || {};
  const concurrencyKeys = buildConcurrencyKeys(candidate);

  // Check concurrent active lock or recent commit ONLY when creating a new drug (not editing same excluded id)
  if (!params.excludeDrugId && concurrencyKeys.length > 0) {
    for (const [token, lock] of activeIntakeLocks.entries()) {
      if (params.existingLockToken && token === params.existingLockToken) continue;
      if (lock.keys.some((k) => concurrencyKeys.includes(k))) {
        const evalBlocked: DrugConflictEvaluationResult<ConflictDrugInput> = {
          status: 'confirmed_duplicate',
          relation: 'exact_duplicate',
          relationLabelAr: 'حفظ متزامن قيد التنفيذ',
          headlineAr: 'توجد عملية حفظ متزامنة جارية حالياً لنفس الدواء',
          reasonAr: `توجد عملية حفظ أخرى لنفس الدواء أو الباركود قيد التنفيذ الآن (${lock.summary}). تم حظر الإدخال المتزامن منعاً للتكرار.`,
          matchScore: 100,
          matchedDrug: null,
          barcodeConflictDrug: null,
          similaritiesAr: ['تزامن مع طلب حفظ نشط لنفس الهوية الدوائية أو الباركود'],
          differencesAr: [],
          comparisonRows: [],
          relatedDistinctDrugs: [],
          reviewCandidates: [],
          canProceedWithConfirmation: false,
          isHardBlocked: true,
        };
        const audit = appendServerConflictAudit({
          source: params.source || 'manual_form',
          conflictStatus: 'confirmed_duplicate',
          relation: 'exact_duplicate',
          relationLabelAr: 'حفظ متزامن لنفس الدواء',
          auditStatus: 'blocked',
          matchScore: 100,
          reasonAr: evalBlocked.reasonAr,
          candidateBrandName: candidate.brandName || '',
          candidateGenericName: candidate.genericName || '',
          candidateStrength: candidate.strength || '',
          candidateDosageForm: candidate.dosageForm || '',
          candidateAdministration: candidate.administration || '',
          candidateBarcode: candidate.barcode || '',
          matchedDrugId: null,
          matchedDrugName: lock.summary,
          matchedDrugGeneric: '',
          matchedDrugStrength: '',
          matchedDrugForm: '',
          matchedDrugBarcode: '',
          differencesAr: [],
          similaritiesAr: evalBlocked.similaritiesAr,
          concurrentLockConflict: true,
        });
        return {
          evaluation: evalBlocked,
          lockToken: null,
          concurrentConflict: true,
          auditId: audit.id,
        };
      }
    }

    for (const committed of recentIntakeCommits) {
      if (committed.keys.some((k) => concurrencyKeys.includes(k))) {
        const matchedExisting = committed.drugId
          ? params.existingDrugs.find((d) => d.id === committed.drugId) || null
          : null;
        const evalBlocked: DrugConflictEvaluationResult<ConflictDrugInput> = {
          status: 'confirmed_duplicate',
          relation: 'exact_duplicate',
          relationLabelAr: 'دواء مكرر تم حفظه للتو',
          headlineAr: 'هذا الدواء حُفظ للتو في قاعدة البيانات',
          reasonAr: `تم إرسال حفظ متطابق لنفس الدواء أو الباركود قبل ثوانٍ (${committed.summary}). تم إيقاف الحفظ الثاني تلقائياً.`,
          matchScore: 100,
          matchedDrug: matchedExisting,
          barcodeConflictDrug: null,
          similaritiesAr: ['تكرار طلب حفظ لنفس الدواء خلال ثوانٍ متقاربة'],
          differencesAr: [],
          comparisonRows: [],
          relatedDistinctDrugs: [],
          reviewCandidates: [],
          canProceedWithConfirmation: false,
          isHardBlocked: true,
        };
        const audit = appendServerConflictAudit({
          source: params.source || 'manual_form',
          conflictStatus: 'confirmed_duplicate',
          relation: 'exact_duplicate',
          relationLabelAr: 'منع الحفظ المزدوج المتزامن',
          auditStatus: 'blocked',
          matchScore: 100,
          reasonAr: evalBlocked.reasonAr,
          candidateBrandName: candidate.brandName || '',
          candidateGenericName: candidate.genericName || '',
          candidateStrength: candidate.strength || '',
          candidateDosageForm: candidate.dosageForm || '',
          candidateAdministration: candidate.administration || '',
          candidateBarcode: candidate.barcode || '',
          matchedDrugId: matchedExisting?.id || committed.drugId || null,
          matchedDrugName: committed.summary,
          matchedDrugGeneric: matchedExisting?.genericName || '',
          matchedDrugStrength: matchedExisting?.strength || '',
          matchedDrugForm: matchedExisting?.dosageForm || '',
          matchedDrugBarcode: matchedExisting?.barcode || '',
          differencesAr: [],
          similaritiesAr: evalBlocked.similaritiesAr,
          concurrentLockConflict: true,
        });
        return {
          evaluation: evalBlocked,
          lockToken: null,
          concurrentConflict: true,
          auditId: audit.id,
        };
      }
    }
  }

  const evaluation = evaluateDrugConflict(candidate, params.existingDrugs || [], {
    excludeDrugId: params.excludeDrugId,
    barcodeExceptionReason: params.barcodeExceptionReason,
    packagingAdvisories: params.packagingAdvisories,
  });

  let auditId: string | undefined;
  if (evaluation.status === 'confirmed_duplicate') {
    const audit = appendServerConflictAudit({
      source: params.source || 'manual_form',
      conflictStatus: 'confirmed_duplicate',
      relation: evaluation.relation,
      relationLabelAr: evaluation.relationLabelAr,
      auditStatus: 'blocked',
      matchScore: evaluation.matchScore,
      reasonAr: evaluation.reasonAr,
      candidateBrandName: candidate.brandName || '',
      candidateGenericName: candidate.genericName || '',
      candidateStrength: candidate.strength || '',
      candidateDosageForm: candidate.dosageForm || '',
      candidateAdministration: candidate.administration || '',
      candidateBarcode: candidate.barcode || '',
      matchedDrugId: evaluation.matchedDrug?.id || null,
      matchedDrugName: evaluation.matchedDrug?.brandName || evaluation.matchedDrug?.genericName || '',
      matchedDrugGeneric: evaluation.matchedDrug?.genericName || '',
      matchedDrugStrength: evaluation.matchedDrug?.strength || '',
      matchedDrugForm: evaluation.matchedDrug?.dosageForm || '',
      matchedDrugBarcode: evaluation.matchedDrug?.barcode || '',
      differencesAr: evaluation.differencesAr,
      similaritiesAr: evaluation.similaritiesAr,
    });
    auditId = audit.id;
    return { evaluation, lockToken: null, concurrentConflict: false, auditId };
  }

  if (evaluation.status === 'needs_review') {
    const audit = appendServerConflictAudit({
      source: params.source || 'manual_form',
      conflictStatus: 'needs_review',
      relation: evaluation.relation,
      relationLabelAr: evaluation.relationLabelAr,
      auditStatus: params.allowOverride ? 'confirmed_distinct' : 'needs_review',
      matchScore: evaluation.matchScore,
      reasonAr: evaluation.reasonAr,
      candidateBrandName: candidate.brandName || '',
      candidateGenericName: candidate.genericName || '',
      candidateStrength: candidate.strength || '',
      candidateDosageForm: candidate.dosageForm || '',
      candidateAdministration: candidate.administration || '',
      candidateBarcode: candidate.barcode || '',
      matchedDrugId: evaluation.matchedDrug?.id || null,
      matchedDrugName: evaluation.matchedDrug?.brandName || evaluation.matchedDrug?.genericName || '',
      matchedDrugGeneric: evaluation.matchedDrug?.genericName || '',
      matchedDrugStrength: evaluation.matchedDrug?.strength || '',
      matchedDrugForm: evaluation.matchedDrug?.dosageForm || '',
      matchedDrugBarcode: evaluation.matchedDrug?.barcode || '',
      differencesAr: evaluation.differencesAr,
      similaritiesAr: evaluation.similaritiesAr,
    });
    auditId = audit.id;

    if (!params.allowOverride) {
      return { evaluation, lockToken: null, concurrentConflict: false, auditId };
    }
  }

  let lockToken: string | null = null;
  if (params.acquireLock !== false && concurrencyKeys.length > 0 && !params.excludeDrugId) {
    lockToken = `lock-${crypto.randomUUID()}`;
    const summary = [candidate.brandName, candidate.genericName, candidate.strength]
      .filter(Boolean)
      .join(' · ') || 'دواء جديد';
    activeIntakeLocks.set(lockToken, {
      token: lockToken,
      keys: concurrencyKeys,
      summary,
      createdAt: Date.now(),
      expiresAt: Date.now() + LOCK_TTL_MS,
    });
  }

  return { evaluation, lockToken, concurrentConflict: false, auditId };
}

// --- Optional Packaging Image Similarity Check ---

export interface PackagingComparisonCandidateImage {
  mimeType: string;
  dataBase64: string;
  dHash?: string;
}

export interface PackagingCatalogItem {
  drugId: string;
  brandName: string;
  genericName: string;
  strength: string;
  dosageForm: string;
  barcode: string;
  images: Array<{
    dHash?: string;
    mimeType?: string;
    dataBase64?: string;
    sha256?: string;
  }>;
}

function hammingSimilarityHex(hexA?: string, hexB?: string): number {
  if (!hexA || !hexB || hexA.length !== hexB.length) return 0;
  const totalBits = hexA.length * 4;
  let diffBits = 0;
  for (let i = 0; i < hexA.length; i++) {
    const xor = parseInt(hexA[i], 16) ^ parseInt(hexB[i], 16);
    if (!Number.isFinite(xor)) return 0;
    // count bits in nibble
    diffBits += ((xor >> 0) & 1) + ((xor >> 1) & 1) + ((xor >> 2) & 1) + ((xor >> 3) & 1);
  }
  return Math.max(0, Math.round(((totalBits - diffBits) / totalBits) * 100));
}

function sha256Base64(b64?: string): string {
  if (!b64) return '';
  return crypto.createHash('sha256').update(b64).digest('hex');
}

export async function runPackagingImageComparison(params: {
  candidateImages: PackagingComparisonCandidateImage[];
  candidateMetadata?: ConflictDrugInput;
  existingCatalog: PackagingCatalogItem[];
  useAiVision?: boolean;
}): Promise<{
  advisories: PackagingImageMatchAdvisory[];
  clarityWarningAr: string | null;
  checkedWithAiVision: boolean;
}> {
  const validImages = (params.candidateImages || []).filter(
    (img) => typeof img?.dataBase64 === 'string' && img.dataBase64.length > 0
  );
  if (validImages.length === 0) {
    return { advisories: [], clarityWarningAr: null, checkedWithAiVision: false };
  }

  // Detect too-tiny or likely blurry images before comparing
  const tinyImage = validImages.some((im) => im.dataBase64.length < 1800);
  const clarityWarningAr = tinyImage
    ? 'الصورة المرفقة منخفضة الدقة أو صغيرة الحجم — يرجى المراجعة اليدوية لبيانات العبوة دون الاعتماد على الصورة وحدها.'
    : null;

  const candidateHashes = validImages.map((im) => ({
    dHash: im.dHash || '',
    sha256: sha256Base64(im.dataBase64),
    mimeType: im.mimeType,
    dataBase64: im.dataBase64,
  }));

  const advisories: PackagingImageMatchAdvisory[] = [];

  for (const item of params.existingCatalog || []) {
    let bestScore = 0;
    for (const existingImg of item.images || []) {
      const existingSha = existingImg.sha256 || (existingImg.dataBase64 ? sha256Base64(existingImg.dataBase64) : '');
      for (const ch of candidateHashes) {
        if (existingSha && ch.sha256 && existingSha === ch.sha256) {
          bestScore = 99;
          break;
        }
        if (existingImg.dHash && ch.dHash) {
          const sim = hammingSimilarityHex(ch.dHash, existingImg.dHash);
          if (sim > bestScore) bestScore = sim;
        }
      }
      if (bestScore >= 99) break;
    }

    if (bestScore >= 82) {
      advisories.push({
        drugId: item.drugId,
        drugName: item.brandName || item.genericName || 'دواء مسجل',
        genericName: item.genericName || '',
        strength: item.strength || '',
        dosageForm: item.dosageForm || '',
        barcode: item.barcode || '',
        visualScore: bestScore,
        clarityStatus: tinyImage ? 'partial' : 'clear',
        reasonAr:
          bestScore >= 98
            ? `الصورة مطابقة بصرياً لصورة عبوة الدواء "${item.brandName || item.genericName}" — يرجى التحقق من الاسم والتركيز والباركود قبل الحفظ.`
            : `يوجد تشابه بصري (${bestScore}%) مع عبوة الدواء "${item.brandName || item.genericName}" — التشابه الصوري للتنبيه فقط ولا يمنع الحفظ عند اختلاف الدواء.`,
      });
    }
  }

  let checkedWithAiVision = false;
  // Optional lightweight Gemini 3.5 Flash-Lite visual verification if requested & a suspicious pair or image clarity needs verification
  if (params.useAiVision && validImages[0] && process.env.GEMINI_API_KEY && advisories.length > 0) {
    const topItem = params.existingCatalog.find((c) => c.drugId === advisories[0].drugId);
    const refImg = topItem?.images.find((im) => im.dataBase64 && im.mimeType);
    if (topItem && refImg?.dataBase64 && refImg.mimeType) {
      const modelId = CENTRAL_GEMINI_PRIMARY_MODEL;
      const startedAt = Date.now();
      try {
        assertZeroSpendAllowed('gemini', modelId);
        const ai = getGeminiFreeClient();
        if (ai) {
          const resp = await ai.models.generateContent({
          model: modelId,
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: validImages[0].mimeType || 'image/jpeg',
                  data: validImages[0].dataBase64,
                },
              },
              {
                inlineData: {
                  mimeType: refImg.mimeType || 'image/jpeg',
                  data: refImg.dataBase64,
                },
              },
              {
                text: `قارن صورتي عبوة الدواء التاليتين بحذر شديد دون أي تخمين:
الصورة الأولى: عبوة جديدة قيد الإدخال.
الصورة الثانية: عبوة الدواء المسجل (${topItem.brandName} - ${topItem.genericName} - ${topItem.strength} - ${topItem.dosageForm}).
أجب بصيغة JSON فقط توضح: هل العبوة واضحة؟ وهل تظهر البيانات المكتوبة (الاسم التجاري والتركيز والشكل الصيدلاني) مطابقة فعلاً أم مختلفة؟`,
              },
            ],
          },
          config: {
            thinkingConfig: { thinkingLevel: getCentralThinkingLevel(modelId, 'fast') },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                isClear: { type: Type.BOOLEAN },
                samePrintedProduct: { type: Type.BOOLEAN },
                summaryAr: { type: Type.STRING },
              },
              required: ['isClear', 'samePrintedProduct', 'summaryAr'],
            },
          },
        });
        markGeminiExternalSuccess(modelId, Date.now() - startedAt);
        checkedWithAiVision = true;
        const parsed = JSON.parse((resp.text || '{}').trim());
        if (typeof parsed.summaryAr === 'string' && parsed.summaryAr.trim()) {
          advisories[0].reasonAr = parsed.summaryAr.trim();
        }
          if (parsed.isClear === false) {
            advisories[0].clarityStatus = 'unclear';
          }
        }
      } catch (err) {
        markGeminiExternalFailure(err);
      }
    }
  }

  advisories.sort((a, b) => b.visualScore - a.visualScore);
  return {
    advisories: advisories.slice(0, 3),
    clarityWarningAr,
    checkedWithAiVision,
  };
}

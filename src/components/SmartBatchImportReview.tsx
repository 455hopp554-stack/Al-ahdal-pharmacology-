import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FolderTree,
  GitCompare,
  Layers,
  Loader2,
  PenLine,
  Pill,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { Category, DrugFull } from '../types/pharmacology';
import type {
  BatchDrugActionMode,
  ExtractedCategoryNode,
  ImportedDrugCandidate,
  SmartBatchImportAnalysisResult,
} from '../types/smartEntry';
import {
  capitalizeFirstLetter,
  DrugConflictError,
  generateId,
  logDrugIntakeConflict,
  saveCategory,
  saveDrug,
  type DrugSavePayload,
} from '../db/database';
import { downloadJsonBackup, exportDatabaseBackup } from '../db/backup';
import { findDuplicateDrugMatch, normalizeComparableText } from '../utils/drugDeduplication';
import {
  evaluateDrugConflict,
  type DrugConflictEvaluationResult,
} from '../../shared/drugConflictEngine';
import { findCategoryByNormalizedName, normalizeCategoryToken } from '../utils/smartCategoryMatcher';
import { getCategoryDepth, MAX_CATEGORY_DEPTH } from '../utils/categoriesTree';
import { DrugConflictModal } from './DrugConflictModal';

interface SmartBatchImportReviewProps {
  result: SmartBatchImportAnalysisResult;
  existingCategories: Category[];
  existingDrugs: DrugFull[];
  onBack: () => void;
  onOpenSingleInForm?: (candidate: ImportedDrugCandidate) => void;
  onOpenExistingDrug?: (drugId: string) => void;
  onApproved: (summary: {
    createdCategories: number;
    linkedCategories: number;
    createdDrugs: number;
    mergedDrugs: number;
    updatedDrugs: number;
    skippedDrugs: number;
    warnings: string[];
  }) => Promise<void> | void;
}

interface EditableCategoryState extends ExtractedCategoryNode {
  selected: boolean;
}

interface EditableDrugState extends ImportedDrugCandidate {
  selected: boolean;
  actionMode: BatchDrugActionMode;
  targetCategorySelection: string; // 'existing:<id>' | 'new:<tempId>' | 'auto' | 'none'
}

const MERGEABLE_TEXT_FIELDS: Array<keyof ImportedDrugCandidate & keyof DrugFull> = [
  'brandName',
  'genericName',
  'fullComposition',
  'excipients',
  'packSize',
  'dosageForm',
  'strength',
  'dosage',
  'adultDose',
  'pediatricDose',
  'weightBasedDose',
  'geriatricDose',
  'renalDose',
  'hepaticDose',
  'dosingFrequency',
  'treatmentDuration',
  'maxDose',
  'administration',
  'administrationInstructions',
  'overdoseManagement',
  'mechanismOfAction',
  'pharmacodynamics',
  'pharmacokinetics',
  'indications',
  'contraindications',
  'warningsAndPrecautions',
  'sideEffects',
  'adverseReactions',
  'pregnancy',
  'lactation',
  'pediatricUse',
  'geriatricUse',
  'renalImpairment',
  'hepaticImpairment',
  'overdose',
  'monitoringParameters',
  'manufacturer',
  'marketingCompany',
  'countryOfOrigin',
  'registrationNumber',
  'price',
  'currency',
  'pharmacistNotes',
  'barcode',
];

function buildCategoryMapKey(parentId: string | null, nameAr: string, nameEn: string): string {
  return `${parentId || 'ROOT'}::${normalizeCategoryToken(nameAr || nameEn)}`;
}

export const SmartBatchImportReview: React.FC<SmartBatchImportReviewProps> = ({
  result,
  existingCategories,
  existingDrugs,
  onBack,
  onOpenSingleInForm,
  onOpenExistingDrug,
  onApproved,
}) => {
  const [categoriesState, setCategoriesState] = useState<EditableCategoryState[]>(() =>
    (result.categories || []).map((c) => ({
      ...c,
      selected: c.selected !== false,
    }))
  );

  const [drugsState, setDrugsState] = useState<EditableDrugState[]>(() =>
    (result.drugs || []).map((d) => {
      const dup = findDuplicateDrugMatch(
        {
          barcode: d.barcode,
          brandName: d.brandName,
          genericName: d.genericName,
          strength: d.strength,
          dosageForm: d.dosageForm,
          administration: d.administration,
          manufacturer: d.manufacturer,
          fullComposition: d.fullComposition,
          ingredients: d.ingredients,
        },
        existingDrugs
      );
      let targetCategorySelection = 'auto';
      if (d.matchedExistingCategoryId) {
        targetCategorySelection = `existing:${d.matchedExistingCategoryId}`;
      } else if (d.matchedCategoryTempId) {
        targetCategorySelection = `new:${d.matchedCategoryTempId}`;
      }
      return {
        ...d,
        selected: d.selected !== false,
        actionMode: dup ? 'merge_empty' : 'create',
        targetCategorySelection,
      };
    })
  );

  const [expandedDrugId, setExpandedDrugId] = useState<string | null>(null);
  const [inspectedEvaluation, setInspectedEvaluation] = useState<DrugConflictEvaluationResult<DrugFull> | null>(null);
  const [backingUp, setBackingUp] = useState(false);
  const [backupDoneMsg, setBackupDoneMsg] = useState('');
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState('');

  const dupMatchCacheRef = useRef<{
    existingDrugs: DrugFull[] | null;
    byFingerprint: Map<string, ReturnType<typeof findDuplicateDrugMatch<DrugFull>>>;
  }>({ existingDrugs: null, byFingerprint: new Map() });

  const duplicateMatchesByTempId = useMemo(() => {
    if (dupMatchCacheRef.current.existingDrugs !== existingDrugs) {
      dupMatchCacheRef.current = { existingDrugs, byFingerprint: new Map() };
    }
    const cache = dupMatchCacheRef.current.byFingerprint;
    const map = new Map<string, ReturnType<typeof findDuplicateDrugMatch<DrugFull>>>();
    for (const d of drugsState) {
      const ingSig = Array.isArray(d.ingredients)
        ? d.ingredients.map((i) => `${i.name || ''}:${i.strength || ''}`).join(',')
        : '';
      const fp = `${d.barcode || ''}\0${d.brandName || ''}\0${d.genericName || ''}\0${d.strength || ''}\0${d.dosageForm || ''}\0${d.administration || ''}\0${d.manufacturer || ''}\0${d.fullComposition || ''}\0${ingSig}`;
      let match = cache.get(fp);
      if (match === undefined && !cache.has(fp)) {
        match = findDuplicateDrugMatch(
          {
            barcode: d.barcode,
            brandName: d.brandName,
            genericName: d.genericName,
            strength: d.strength,
            dosageForm: d.dosageForm,
            administration: d.administration,
            manufacturer: d.manufacturer,
            fullComposition: d.fullComposition,
            ingredients: d.ingredients,
          },
          existingDrugs
        );
        cache.set(fp, match);
      }
      map.set(d.tempId, match ?? null);
    }
    return map;
  }, [drugsState, existingDrugs]);

  const categoryMatchesByTempId = useMemo(() => {
    const map = new Map<string, Category | undefined>();
    for (const c of categoriesState) {
      const exact = existingCategories.find(
        (ex) =>
          (c.nameAr && normalizeCategoryToken(ex.nameAr) === normalizeCategoryToken(c.nameAr)) ||
          (c.nameEn && normalizeCategoryToken(ex.nameEn) === normalizeCategoryToken(c.nameEn))
      );
      map.set(c.tempId, exact);
    }
    return map;
  }, [categoriesState, existingCategories]);

  const selectedCategoriesCount = categoriesState.filter((c) => c.selected).length;
  const approvedDrugsCount = drugsState.filter((d) => d.selected && d.actionMode !== 'skip').length;
  const duplicateCount = drugsState.filter((d) => Boolean(duplicateMatchesByTempId.get(d.tempId))).length;

  const handleBackupFirst = async () => {
    if (backingUp) return;
    setBackingUp(true);
    setBackupDoneMsg('');
    try {
      const backup = await exportDatabaseBackup();
      downloadJsonBackup(backup);
      setBackupDoneMsg('تم تنزيل نسخة احتياطية JSON كاملة قبل الاستيراد.');
    } catch (err) {
      setApplyError(err instanceof Error ? err.message : 'تعذر تنزيل النسخة الاحتياطية.');
    } finally {
      setBackingUp(false);
    }
  };

  const handleApproveAndApply = async () => {
    if (applying) return;
    setApplying(true);
    setApplyError('');

    const runWarnings: string[] = [];
    let createdCategories = 0;
    let linkedCategories = 0;
    let createdDrugs = 0;
    let mergedDrugs = 0;
    let updatedDrugs = 0;
    let skippedDrugs = 0;

    try {
      // Mutable working copy of categories so children can see newly saved parents
      const workingCats: Category[] = [...existingCategories];
      const tempCatToRealId = new Map<string, string>();
      const sessionKeyMap = new Map<string, string>();

      const resolveOrCreatePathSegments = async (
        segments: string[],
        description = '',
        englishLeafName = ''
      ): Promise<string | null> => {
        const cleanSegments = segments.map((s) => s.trim()).filter(Boolean).slice(0, MAX_CATEGORY_DEPTH);
        if (cleanSegments.length === 0) return null;

        let currentParentId: string | null = null;
        for (let idx = 0; idx < cleanSegments.length; idx++) {
          const seg = cleanSegments[idx];
          const isLeaf = idx === cleanSegments.length - 1;
          const depthCheck = currentParentId ? getCategoryDepth(currentParentId, workingCats) : -1;
          if (depthCheck >= MAX_CATEGORY_DEPTH - 1) {
            break;
          }

          const cacheKey = buildCategoryMapKey(currentParentId, seg, isLeaf ? englishLeafName : '');
          const cachedId = sessionKeyMap.get(cacheKey);
          if (cachedId) {
            currentParentId = cachedId;
            continue;
          }

          const existingMatch = findCategoryByNormalizedName(
            workingCats,
            currentParentId,
            seg,
            isLeaf ? englishLeafName : ''
          );
          if (existingMatch) {
            sessionKeyMap.set(cacheKey, existingMatch.id);
            currentParentId = existingMatch.id;
            linkedCategories++;
          } else {
            const saved = await saveCategory({
              nameAr: seg,
              nameEn: isLeaf ? englishLeafName : '',
              description: isLeaf ? description : '',
              parentId: currentParentId,
            });
            workingCats.push(saved);
            sessionKeyMap.set(cacheKey, saved.id);
            currentParentId = saved.id;
            createdCategories++;
          }
        }
        return currentParentId;
      };

      // Step 1: Process approved extracted categories in hierarchy order (shallowest path first)
      const selectedCats = categoriesState
        .filter((c) => c.selected)
        .sort((a, b) => (a.pathAr?.length || 1) - (b.pathAr?.length || 1));

      for (const catNode of selectedCats) {
        if (catNode.parentTempId && tempCatToRealId.has(catNode.parentTempId)) {
          const parentRealId = tempCatToRealId.get(catNode.parentTempId)!;
          const parentDepth = getCategoryDepth(parentRealId, workingCats);
          if (parentDepth >= MAX_CATEGORY_DEPTH - 1) {
            tempCatToRealId.set(catNode.tempId, parentRealId);
            continue;
          }
          const existing = findCategoryByNormalizedName(
            workingCats,
            parentRealId,
            catNode.nameAr,
            catNode.nameEn
          );
          if (existing) {
            tempCatToRealId.set(catNode.tempId, existing.id);
            linkedCategories++;
          } else {
            const created = await saveCategory({
              nameAr: catNode.nameAr || catNode.nameEn,
              nameEn: catNode.nameEn,
              description: catNode.description,
              parentId: parentRealId,
            });
            workingCats.push(created);
            tempCatToRealId.set(catNode.tempId, created.id);
            createdCategories++;
          }
        } else {
          const path =
            catNode.pathAr && catNode.pathAr.length > 0
              ? catNode.pathAr
              : [catNode.nameAr || catNode.nameEn];
          const leafId = await resolveOrCreatePathSegments(
            path,
            catNode.description,
            catNode.nameEn
          );
          if (leafId) {
            tempCatToRealId.set(catNode.tempId, leafId);
          }
        }
      }

      // Step 2: Process approved drugs cleanly according to each drug's actionMode
      const workingDrugs = [...existingDrugs];

      for (const item of drugsState) {
        if (!item.selected || item.actionMode === 'skip') {
          skippedDrugs++;
          continue;
        }

        // Resolve target categoryId
        let resolvedCategoryId: string | null = null;
        if (item.targetCategorySelection.startsWith('existing:')) {
          resolvedCategoryId = item.targetCategorySelection.slice('existing:'.length) || null;
        } else if (item.targetCategorySelection.startsWith('new:')) {
          const tid = item.targetCategorySelection.slice('new:'.length);
          resolvedCategoryId = tempCatToRealId.get(tid) || null;
        } else if (item.targetCategorySelection === 'auto') {
          if (item.matchedCategoryTempId && tempCatToRealId.has(item.matchedCategoryTempId)) {
            resolvedCategoryId = tempCatToRealId.get(item.matchedCategoryTempId)!;
          } else if (item.matchedExistingCategoryId) {
            resolvedCategoryId = item.matchedExistingCategoryId;
          } else if (item.suggestedCategoryPath?.length > 0) {
            // Try matching deepest segment in existing categories without implicitly spawning unexpected folders
            for (let i = item.suggestedCategoryPath.length - 1; i >= 0; i--) {
              const segNorm = normalizeCategoryToken(item.suggestedCategoryPath[i]);
              const match = workingCats.find(
                (c) =>
                  normalizeCategoryToken(c.nameAr) === segNorm ||
                  normalizeCategoryToken(c.nameEn) === segNorm
              );
              if (match) {
                resolvedCategoryId = match.id;
                break;
              }
            }
          }
        }

        const candidateConflictInput = {
          barcode: item.barcode,
          brandName: item.brandName,
          genericName: item.genericName,
          strength: item.strength,
          dosageForm: item.dosageForm,
          administration: item.administration,
          manufacturer: item.manufacturer,
          fullComposition: item.fullComposition,
          ingredients: item.ingredients,
        };
        const liveEvaluation = evaluateDrugConflict<DrugFull>(
          candidateConflictInput,
          workingDrugs
        );
        const dupMatch = findDuplicateDrugMatch(candidateConflictInput, workingDrugs);

        const candidateName = item.brandName || item.genericName || 'دواء مستورد';

        if ((item.actionMode === 'merge_empty' || item.actionMode === 'update_suggested') && dupMatch) {
          const ex = dupMatch.drug;
          const overwrite = item.actionMode === 'update_suggested';

          const pickField = (fieldKey: keyof DrugFull & keyof ImportedDrugCandidate): string => {
            const exVal = typeof ex[fieldKey] === 'string' ? (ex[fieldKey] as string) : '';
            const candVal = typeof item[fieldKey] === 'string' ? (item[fieldKey] as string).trim() : '';
            if (!candVal) return exVal;
            if (overwrite) return candVal;
            return exVal.trim() ? exVal : candVal;
          };

          const nextIngredients =
            ex.ingredients.length > 0 && !overwrite
              ? ex.ingredients
              : item.ingredients.length > 0
                ? item.ingredients.map((ing) => ({
                    id: generateId(),
                    name: capitalizeFirstLetter(ing.name),
                    strength: ing.strength || '',
                    unit: ing.unit || '',
                    percentage: ing.percentage || '',
                  }))
                : ex.ingredients;

          const nextInteractions =
            ex.interactions.length > 0 && !overwrite
              ? ex.interactions
              : (item.interactions || []).length > 0
                ? (item.interactions || []).map((ix) => ({
                    id: generateId(),
                    interactingSubstance: ix.interactingSubstance,
                    severity: ix.severity,
                    description: ix.description,
                    mechanism: ix.mechanism,
                    effect: ix.effect,
                    recommendation: ix.recommendation,
                  }))
                : ex.interactions;

          const payload: DrugSavePayload = {
            id: ex.id,
            categoryId:
              ex.categoryId && !overwrite
                ? ex.categoryId
                : resolvedCategoryId ?? ex.categoryId,
            genericName: pickField('genericName'),
            brandName: pickField('brandName'),
            mechanismOfAction: pickField('mechanismOfAction'),
            indications: pickField('indications'),
            contraindications: pickField('contraindications'),
            sideEffects: pickField('sideEffects'),
            dosageForm: pickField('dosageForm'),
            strength: pickField('strength'),
            dosage: pickField('dosage'),
            administration: pickField('administration'),
            manufacturer: pickField('manufacturer'),
            countryOfOrigin: pickField('countryOfOrigin'),
            price: pickField('price'),
            currency: pickField('currency') || ex.currency || 'SAR',
            pharmacistNotes: pickField('pharmacistNotes'),
            barcode: ex.barcode.trim() ? ex.barcode : (item.barcode || '').trim(),
            fullComposition: pickField('fullComposition'),
            excipients: pickField('excipients'),
            packSize: pickField('packSize'),
            adultDose: pickField('adultDose'),
            pediatricDose: pickField('pediatricDose'),
            weightBasedDose: pickField('weightBasedDose'),
            geriatricDose: pickField('geriatricDose'),
            renalDose: pickField('renalDose'),
            hepaticDose: pickField('hepaticDose'),
            dosingFrequency: pickField('dosingFrequency'),
            treatmentDuration: pickField('treatmentDuration'),
            maxDose: pickField('maxDose'),
            administrationInstructions: pickField('administrationInstructions'),
            overdoseManagement: pickField('overdoseManagement'),
            pharmacodynamics: pickField('pharmacodynamics'),
            pharmacokinetics: pickField('pharmacokinetics'),
            warningsAndPrecautions: pickField('warningsAndPrecautions'),
            adverseReactions: pickField('adverseReactions'),
            pregnancy: pickField('pregnancy'),
            lactation: pickField('lactation'),
            pediatricUse: pickField('pediatricUse'),
            geriatricUse: pickField('geriatricUse'),
            renalImpairment: pickField('renalImpairment'),
            hepaticImpairment: pickField('hepaticImpairment'),
            overdose: pickField('overdose'),
            monitoringParameters: pickField('monitoringParameters'),
            marketingCompany: pickField('marketingCompany'),
            registrationNumber: pickField('registrationNumber'),
            ingredients: nextIngredients,
            interactions: nextInteractions,
            images: ex.images.map((im, idx) => ({
              id: im.id,
              category: im.category,
              caption: im.caption,
              blob: im.blob,
              mimeType: im.mimeType,
              isPrimary: im.isPrimary,
              order: typeof im.order === 'number' ? im.order : idx,
              enhancedFromImageId: im.enhancedFromImageId,
              studioPreset: im.studioPreset,
            })),
            intakeSource: 'batch_import',
            allowDuplicateOverride: true,
            skipIdentityConflictOnEdit: true,
          };

          try {
            await saveDrug(payload);
            if (overwrite) updatedDrugs++;
            else mergedDrugs++;
          } catch (mergeErr) {
            if (mergeErr instanceof DrugConflictError) {
              runWarnings.push(`تم تجاوز دمج "${candidateName}": ${mergeErr.message}`);
              skippedDrugs++;
            } else {
              throw mergeErr;
            }
          }
        } else {
          // Create new record: enforce hard block on confirmed_duplicate & barcode conflicts
          if (liveEvaluation.status === 'confirmed_duplicate' || liveEvaluation.isHardBlocked) {
            skippedDrugs++;
            await logDrugIntakeConflict({
              source: 'batch_import',
              conflictStatus: 'confirmed_duplicate',
              relation: liveEvaluation.relation,
              relationLabelAr: liveEvaluation.relationLabelAr,
              auditStatus: 'blocked',
              matchScore: liveEvaluation.matchScore,
              reasonAr: liveEvaluation.reasonAr,
              candidate: candidateConflictInput,
              matchedDrug: liveEvaluation.matchedDrug || liveEvaluation.barcodeConflictDrug,
              differencesAr: liveEvaluation.differencesAr,
              similaritiesAr: liveEvaluation.similaritiesAr,
            }).catch(() => undefined);
            runWarnings.push(
              `تم منع إضافة الدواء المكرر "${candidateName}": ${liveEvaluation.reasonAr}`
            );
            continue;
          }
          let safeBarcode = (item.barcode || '').trim();
          if (safeBarcode) {
            const barcodeTaken = workingDrugs.find(
              (wd) =>
                wd.barcode.trim() === safeBarcode ||
                wd.barcodes?.some((b) => b.code.trim() === safeBarcode)
            );
            if (barcodeTaken) {
              runWarnings.push(
                `تم استبعاد الباركود (${safeBarcode}) من الدواء الجديد "${candidateName}" لأنه مسجل مسبقاً للدواء "${barcodeTaken.brandName || barcodeTaken.genericName}".`
              );
              safeBarcode = '';
            }
          }

          const payload: DrugSavePayload = {
            categoryId: resolvedCategoryId,
            genericName: capitalizeFirstLetter((item.genericName || '').trim()),
            brandName: capitalizeFirstLetter((item.brandName || '').trim()),
            mechanismOfAction: item.mechanismOfAction || '',
            indications: item.indications || '',
            contraindications: item.contraindications || '',
            sideEffects: item.sideEffects || '',
            dosageForm: item.dosageForm || '',
            strength: item.strength || '',
            dosage: item.dosage || '',
            administration: item.administration || '',
            manufacturer: item.manufacturer || '',
            countryOfOrigin: item.countryOfOrigin || '',
            price: item.price || '',
            currency: item.price ? item.currency || 'SAR' : '',
            pharmacistNotes: item.pharmacistNotes || '',
            barcode: safeBarcode,
            fullComposition: item.fullComposition || '',
            excipients: item.excipients || '',
            packSize: item.packSize || '',
            adultDose: item.adultDose || '',
            pediatricDose: item.pediatricDose || '',
            weightBasedDose: item.weightBasedDose || '',
            geriatricDose: item.geriatricDose || '',
            renalDose: item.renalDose || '',
            hepaticDose: item.hepaticDose || '',
            dosingFrequency: item.dosingFrequency || '',
            treatmentDuration: item.treatmentDuration || '',
            maxDose: item.maxDose || '',
            administrationInstructions: item.administrationInstructions || '',
            overdoseManagement: item.overdoseManagement || '',
            pharmacodynamics: item.pharmacodynamics || '',
            pharmacokinetics: item.pharmacokinetics || '',
            warningsAndPrecautions: item.warningsAndPrecautions || '',
            adverseReactions: item.adverseReactions || '',
            pregnancy: item.pregnancy || '',
            lactation: item.lactation || '',
            pediatricUse: item.pediatricUse || '',
            geriatricUse: item.geriatricUse || '',
            renalImpairment: item.renalImpairment || '',
            hepaticImpairment: item.hepaticImpairment || '',
            overdose: item.overdose || '',
            monitoringParameters: item.monitoringParameters || '',
            marketingCompany: item.marketingCompany || '',
            registrationNumber: item.registrationNumber || '',
            ingredients: (item.ingredients || []).map((ing) => ({
              id: generateId(),
              name: capitalizeFirstLetter(ing.name),
              strength: ing.strength || '',
              unit: ing.unit || '',
              percentage: ing.percentage || '',
            })),
            interactions: (item.interactions || []).map((ix) => ({
              id: generateId(),
              interactingSubstance: ix.interactingSubstance,
              severity: ix.severity,
              description: ix.description,
              mechanism: ix.mechanism,
              effect: ix.effect,
              recommendation: ix.recommendation,
            })),
            images: [],
            intakeSource: 'batch_import',
            allowDuplicateOverride: liveEvaluation.status === 'needs_review',
          };

          try {
            const savedId = await saveDrug(payload);
            const nowIso = new Date().toISOString();
            workingDrugs.push({
              id: savedId,
              categoryId: resolvedCategoryId,
              genericName: payload.genericName,
              brandName: payload.brandName,
              fullComposition: payload.fullComposition,
              mechanismOfAction: payload.mechanismOfAction,
              indications: payload.indications,
              contraindications: payload.contraindications,
              sideEffects: payload.sideEffects,
              dosageForm: payload.dosageForm,
              strength: payload.strength,
              dosage: payload.dosage,
              administration: payload.administration,
              manufacturer: payload.manufacturer,
              countryOfOrigin: payload.countryOfOrigin,
              price: payload.price,
              currency: payload.currency,
              pharmacistNotes: payload.pharmacistNotes,
              barcode: payload.barcode,
              createdAt: nowIso,
              updatedAt: nowIso,
              ingredients: payload.ingredients.map((ing) => ({
                id: ing.id || generateId(),
                drugId: savedId,
                name: ing.name,
                normalizedName: normalizeComparableText(ing.name),
                strength: ing.strength || '',
                unit: ing.unit || '',
                percentage: ing.percentage || '',
              })),
              barcodes: payload.barcode
                ? [
                    {
                      id: generateId(),
                      drugId: savedId,
                      code: payload.barcode,
                      symbology: /^\d{13}$/.test(payload.barcode) ? 'EAN_13' : 'CODE_128',
                      description: 'الباركود الأساسي',
                      status: 'current',
                      isPrimary: true,
                      createdAt: nowIso,
                      updatedAt: nowIso,
                    },
                  ]
                : [],
              images: [],
              interactions: [],
              isFavorite: false,
              isMarketAvailable: false,
            });
            createdDrugs++;
          } catch (saveErr) {
            if (saveErr instanceof DrugConflictError) {
              skippedDrugs++;
              runWarnings.push(`تم منع إضافة "${candidateName}": ${saveErr.message}`);
            } else {
              throw saveErr;
            }
          }
        }
      }

      await onApproved({
        createdCategories,
        linkedCategories,
        createdDrugs,
        mergedDrugs,
        updatedDrugs,
        skippedDrugs,
        warnings: runWarnings,
      });
    } catch (err) {
      setApplyError(err instanceof Error ? err.message : 'حدث خطأ أثناء حفظ البيانات المعتمدة.');
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Summary Banner */}
      <div className="p-3.5 sm:p-4 rounded-2xl border border-indigo-200 dark:border-indigo-800 bg-gradient-to-br from-indigo-50/80 via-white to-sky-50/70 dark:from-indigo-950/35 dark:via-slate-900 dark:to-sky-950/20 space-y-2.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-indigo-600 text-white text-[11px] font-bold">
                <Sparkles className="w-3 h-3" />
                {result.kind === 'category_tree'
                  ? 'شجرة تصنيفات دوائية'
                  : result.kind === 'single_drug'
                    ? 'ملف دواء مستخرج'
                    : 'قائمة أدوية وتصنيفات'}
              </span>
              {result.extractedFrom && (
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  المصدر: {result.extractedFrom}
                </span>
              )}
              {result.usedVisionOcr && (
                <span className="px-2 py-0.5 rounded bg-sky-100 dark:bg-sky-900/50 text-sky-800 dark:text-sky-200 text-[10px] font-semibold">
                  قراءة ذكية بالصور (OCR / Vision)
                </span>
              )}
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
              {result.summaryAr}
            </p>
          </div>

          <button
            type="button"
            disabled={backingUp}
            onClick={() => void handleBackupFirst()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-semibold shrink-0"
          >
            {backingUp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            <span>حفظ نسخة احتياطية JSON أولاً</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1">
            <FolderTree className="w-3.5 h-3.5 text-emerald-600" />
            التصنيفات المستخرجة: {categoriesState.length} (محدد: {selectedCategoriesCount})
          </span>
          <span className="inline-flex items-center gap-1">
            <Pill className="w-3.5 h-3.5 text-sky-600" />
            الأدوية المستخرجة: {drugsState.length} (سيُعتمد: {approvedDrugsCount})
          </span>
          {duplicateCount > 0 && (
            <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
              <ShieldAlert className="w-3.5 h-3.5" />
              أدوية مطابقة لمسجلات حالية: {duplicateCount} (مضبوطة افتراضياً على الدمج الآمن)
            </span>
          )}
        </div>

        {backupDoneMsg && (
          <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{backupDoneMsg}</span>
          </div>
        )}
      </div>

      {result.warnings?.length > 0 && (
        <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 space-y-1">
          <div className="font-bold flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>ملاحظات التحليل قبل الاعتماد</span>
          </div>
          <ul className="list-disc pr-5 space-y-0.5 text-[11px]">
            {result.warnings.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Section A: Extracted Hierarchical Categories */}
      {categoriesState.length > 0 && (
        <section className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-slate-900 p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                التصنيفات الدوائية الهرمية (حتى 5 مستويات)
              </h3>
            </div>
            <div className="flex items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => setCategoriesState((prev) => prev.map((c) => ({ ...c, selected: true })))}
                className="text-emerald-700 dark:text-emerald-300 font-semibold hover:underline"
              >
                تحديد الكل
              </button>
              <span className="text-slate-300">|</span>
              <button
                type="button"
                onClick={() => setCategoriesState((prev) => prev.map((c) => ({ ...c, selected: false })))}
                className="text-slate-500 hover:underline"
              >
                إلغاء الكل
              </button>
            </div>
          </div>

          <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
            {categoriesState.map((cat) => {
              const existingMatch = categoryMatchesByTempId.get(cat.tempId);
              return (
                <div
                  key={cat.tempId}
                  className={`p-2.5 rounded-xl border transition-colors ${
                    cat.selected
                      ? 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/40 dark:bg-emerald-950/20'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 opacity-60'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={cat.selected}
                      onChange={(e) =>
                        setCategoriesState((prev) =>
                          prev.map((x) =>
                            x.tempId === cat.tempId ? { ...x, selected: e.target.checked } : x
                          )
                        )
                      }
                      className="mt-1 accent-emerald-600"
                    />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold">
                          {(cat.pathAr || [cat.nameAr]).join(' ← ')}
                        </span>
                        {existingMatch ? (
                          <span className="px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-900/50 text-sky-800 dark:text-sky-200 font-semibold">
                            موجود مسبقاً — ربط مباشر دون تكرار
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200 font-semibold">
                            سيُنشأ كتَصنيف جديد
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={cat.nameAr}
                          onChange={(e) =>
                            setCategoriesState((prev) =>
                              prev.map((x) =>
                                x.tempId === cat.tempId ? { ...x, nameAr: e.target.value } : x
                              )
                            )
                          }
                          placeholder="اسم التصنيف بالعربية"
                          className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                        />
                        <input
                          type="text"
                          dir="ltr"
                          value={cat.nameEn}
                          onChange={(e) =>
                            setCategoriesState((prev) =>
                              prev.map((x) =>
                                x.tempId === cat.tempId ? { ...x, nameEn: e.target.value } : x
                              )
                            )
                          }
                          placeholder="Category English Name"
                          className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-left"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Section B: Extracted Drugs with Duplicate & Conflict Controls */}
      {drugsState.length > 0 && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Pill className="w-4 h-4 text-sky-600" />
              <span>الأدوية المستخرجة للمراجعة ({drugsState.length})</span>
            </h3>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => setDrugsState((prev) => prev.map((d) => ({ ...d, selected: true })))}
                className="text-sky-700 dark:text-sky-300 font-semibold hover:underline"
              >
                تحديد الكل
              </button>
              <span className="text-slate-300">|</span>
              <button
                type="button"
                onClick={() =>
                  setDrugsState((prev) =>
                    prev.map((d) =>
                      duplicateMatchesByTempId.get(d.tempId)
                        ? { ...d, actionMode: 'skip', selected: false }
                        : d
                    )
                  )
                }
                className="text-amber-700 dark:text-amber-300 font-semibold hover:underline"
              >
                تجاهل المكررة
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {drugsState.map((drug) => {
              const dup = duplicateMatchesByTempId.get(drug.tempId);
              const isExpanded = expandedDrugId === drug.tempId;

              const conflicts: string[] = [];
              if (dup) {
                const ex = dup.drug;
                if (drug.price && ex.price && drug.price.trim() !== ex.price.trim()) {
                  conflicts.push(`السعر المسجل (${ex.price}) مقابل المستخرج (${drug.price})`);
                }
                if (
                  drug.strength &&
                  ex.strength &&
                  normalizeComparableText(drug.strength) !== normalizeComparableText(ex.strength)
                ) {
                  conflicts.push(`التركيز المسجل (${ex.strength}) مقابل (${drug.strength})`);
                }
                if (
                  drug.manufacturer &&
                  ex.manufacturer &&
                  normalizeComparableText(drug.manufacturer) !== normalizeComparableText(ex.manufacturer)
                ) {
                  conflicts.push(`الشركة المصنعة (${ex.manufacturer}) مقابل (${drug.manufacturer})`);
                }
              }

              return (
                <div
                  key={drug.tempId}
                  className={`rounded-xl border p-3 space-y-2.5 transition-colors ${
                    !drug.selected || drug.actionMode === 'skip'
                      ? 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 opacity-60'
                      : dup
                        ? 'border-amber-300 dark:border-amber-800 bg-amber-50/35 dark:bg-amber-950/15'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950/50'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <input
                        type="checkbox"
                        checked={drug.selected && drug.actionMode !== 'skip'}
                        onChange={(e) =>
                          setDrugsState((prev) =>
                            prev.map((x) =>
                              x.tempId === drug.tempId
                                ? {
                                    ...x,
                                    selected: e.target.checked,
                                    actionMode:
                                      e.target.checked && x.actionMode === 'skip'
                                        ? dup
                                          ? 'merge_empty'
                                          : 'create'
                                        : x.actionMode,
                                  }
                                : x
                            )
                          )
                        }
                        className="mt-1 accent-sky-600"
                      />
                      <div className="min-w-0 flex-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                        <input
                          type="text"
                          dir="ltr"
                          value={drug.brandName}
                          onChange={(e) =>
                            setDrugsState((prev) =>
                              prev.map((x) =>
                                x.tempId === drug.tempId ? { ...x, brandName: e.target.value } : x
                              )
                            )
                          }
                          placeholder="الاسم التجاري (Brand)"
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-left"
                        />
                        <input
                          type="text"
                          dir="ltr"
                          value={drug.genericName}
                          onChange={(e) =>
                            setDrugsState((prev) =>
                              prev.map((x) =>
                                x.tempId === drug.tempId ? { ...x, genericName: e.target.value } : x
                              )
                            )
                          }
                          placeholder="الاسم العلمي (Generic)"
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-left"
                        />
                        <input
                          type="text"
                          value={drug.strength || ''}
                          onChange={(e) =>
                            setDrugsState((prev) =>
                              prev.map((x) =>
                                x.tempId === drug.tempId ? { ...x, strength: e.target.value } : x
                              )
                            )
                          }
                          placeholder="التركيز (مثال: 500 mg)"
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                        />
                        <input
                          type="text"
                          value={drug.dosageForm || ''}
                          onChange={(e) =>
                            setDrugsState((prev) =>
                              prev.map((x) =>
                                x.tempId === drug.tempId ? { ...x, dosageForm: e.target.value } : x
                              )
                            )
                          }
                          placeholder="الشكل الدوائي (أقراص/شراب)"
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {onOpenSingleInForm && (
                        <button
                          type="button"
                          onClick={() => onOpenSingleInForm(drug)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 text-[11px] font-semibold hover:bg-sky-100"
                          title="فتح هذا الدواء وحده في نموذج التعديل التفصيلي"
                        >
                          <PenLine className="w-3 h-3" />
                          <span>فتح بالنموذج</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setExpandedDrugId(isExpanded ? null : drug.tempId)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <span>{isExpanded ? 'إخفاء التفاصيل' : 'التفاصيل'}</span>
                        {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                      </button>
                    </div>
                  </div>

                  {/* Category Mapping & Duplicate Action Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                    <div className="flex items-center gap-1.5">
                      <span className="text-slate-500 shrink-0">التصنيف:</span>
                      <select
                        value={drug.targetCategorySelection}
                        onChange={(e) =>
                          setDrugsState((prev) =>
                            prev.map((x) =>
                              x.tempId === drug.tempId
                                ? { ...x, targetCategorySelection: e.target.value }
                                : x
                            )
                          )
                        }
                        className="w-full min-w-0 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        <option value="auto">
                          تلقائي ({drug.suggestedCategoryPath.join(' ← ') || 'غير مصنف'})
                        </option>
                        <option value="none">بدون تصنيف</option>
                        {categoriesState
                          .filter((c) => c.selected)
                          .map((c) => (
                            <option key={c.tempId} value={`new:${c.tempId}`}>
                              [جديد] {(c.pathAr || [c.nameAr]).join(' ← ')}
                            </option>
                          ))}
                        {existingCategories.map((c) => (
                          <option key={c.id} value={`existing:${c.id}`}>
                            [حالي] {c.nameAr || c.nameEn}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-slate-500 shrink-0">الإجراء:</span>
                      <select
                        value={drug.actionMode}
                        onChange={(e) => {
                          const modeVal = e.target.value as BatchDrugActionMode;
                          setDrugsState((prev) =>
                            prev.map((x) =>
                              x.tempId === drug.tempId
                                ? { ...x, actionMode: modeVal, selected: modeVal !== 'skip' }
                                : x
                            )
                          );
                        }}
                        className="w-full min-w-0 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                      >
                        <option
                          value="create"
                          disabled={dup?.tier === 'confirmed_duplicate'}
                        >
                          {dup?.tier === 'confirmed_duplicate'
                            ? 'ممنوع — دواء مطابق مسبقاً (اختر الدمج أو التجاهل)'
                            : 'إضافة كدواء جديد'}
                        </option>
                        {dup && (
                          <option value="merge_empty">
                            دمج آمن مع المسجل (تعبئة الحقول الناقصة فقط)
                          </option>
                        )}
                        {dup && (
                          <option value="update_suggested">
                            تحديث الحقول المستخرجة فوق المسجل
                          </option>
                        )}
                        <option value="skip">تجاهل هذا الدواء</option>
                      </select>
                    </div>
                  </div>

                  {/* Duplicate & Conflict Warning Box */}
                  {dup && (
                    <div
                      className={`p-2.5 rounded-lg border text-[11px] space-y-1.5 ${
                        dup.tier === 'confirmed_duplicate'
                          ? 'bg-rose-100/70 dark:bg-rose-950/45 border-rose-300 dark:border-rose-800 text-rose-950 dark:text-rose-200'
                          : 'bg-amber-100/70 dark:bg-amber-950/45 border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold flex items-center gap-1.5">
                          <ShieldAlert
                            className={`w-3.5 h-3.5 shrink-0 ${
                              dup.tier === 'confirmed_duplicate'
                                ? 'text-rose-700 dark:text-rose-300'
                                : 'text-amber-700 dark:text-amber-300'
                            }`}
                          />
                          <span>
                            {dup.tier === 'confirmed_duplicate' ? 'تطابق مؤكد (يُمنع التكرار)' : 'تشابه للمراجعة'}:{' '}
                            {dup.drug.brandName || dup.drug.genericName} ({dup.reason})
                          </span>
                        </div>
                        {dup.evaluation && (
                          <button
                            type="button"
                            onClick={() => setInspectedEvaluation(dup.evaluation!)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/80 dark:bg-slate-900/70 border border-current/25 text-[10px] font-bold hover:bg-white"
                          >
                            <GitCompare className="w-3 h-3" />
                            <span>مقارنة تفصيلية</span>
                          </button>
                        )}
                      </div>
                      {conflicts.length > 0 && (
                        <div className="text-rose-800 dark:text-rose-300 font-medium">
                          فروقات مرصودة: {conflicts.join(' · ')}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Expanded Clinical Details */}
                  {isExpanded && (
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                      <div>
                        <span className="font-bold text-slate-600 dark:text-slate-300">الاستخدامات الطبية:</span>
                        <p className="text-slate-700 dark:text-slate-200 mt-0.5 whitespace-pre-wrap">
                          {drug.indications || '—'}
                        </p>
                      </div>
                      <div>
                        <span className="font-bold text-slate-600 dark:text-slate-300">الجرعة وطريقة الإعطاء:</span>
                        <p className="text-slate-700 dark:text-slate-200 mt-0.5 whitespace-pre-wrap">
                          {[drug.dosage, drug.adultDose, drug.pediatricDose, drug.administration]
                            .filter(Boolean)
                            .join('\n') || '—'}
                        </p>
                      </div>
                      <div>
                        <span className="font-bold text-slate-600 dark:text-slate-300">موانع الاستخدام والتحذيرات:</span>
                        <p className="text-slate-700 dark:text-slate-200 mt-0.5 whitespace-pre-wrap">
                          {[drug.contraindications, drug.warningsAndPrecautions].filter(Boolean).join('\n') || '—'}
                        </p>
                      </div>
                      <div>
                        <span className="font-bold text-slate-600 dark:text-slate-300">الآثار الجانبية وآلية العمل:</span>
                        <p className="text-slate-700 dark:text-slate-200 mt-0.5 whitespace-pre-wrap">
                          {[drug.sideEffects, drug.mechanismOfAction].filter(Boolean).join('\n') || '—'}
                        </p>
                      </div>
                      {(drug.price || drug.barcode || drug.manufacturer) && (
                        <div className="sm:col-span-2 flex flex-wrap gap-3 text-slate-600 dark:text-slate-300 pt-1">
                          {drug.price && <span>السعر: {drug.price} {drug.currency || 'SAR'}</span>}
                          {drug.barcode && <span className="font-mono">الباركود: {drug.barcode}</span>}
                          {drug.manufacturer && <span>الشركة المصنعة: {drug.manufacturer}</span>}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {applyError && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
          {applyError}
        </div>
      )}

      {/* Explicit Approval Action Bar (Zero Auto-Save Guarantee) */}
      <div className="p-3.5 rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/25 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>لم يتم حفظ أي بيانات بعد — الحفظ يتم فقط عند الضغط على «اعتماد وإضافة».</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={applying}
            onClick={onBack}
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50"
          >
            رجوع للتعديل
          </button>
          <button
            type="button"
            disabled={applying || (selectedCategoriesCount === 0 && approvedDrugsCount === 0)}
            onClick={() => void handleApproveAndApply()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold disabled:opacity-45 shadow-sm"
          >
            {applying ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Check className="w-4 h-4" />
            )}
            <span>
              {applying
                ? 'جارٍ الحفظ والمزامنة...'
                : `اعتماد وإضافة (${selectedCategoriesCount} تصنيف · ${approvedDrugsCount} دواء)`}
            </span>
          </button>
        </div>
      </div>

      <DrugConflictModal
        isOpen={Boolean(inspectedEvaluation)}
        evaluation={inspectedEvaluation}
        onClose={() => setInspectedEvaluation(null)}
        onOpenExistingDrug={(drugId) => {
          setInspectedEvaluation(null);
          onOpenExistingDrug?.(drugId);
        }}
      />
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  BookMarked,
  Check,
  Copy,
  Download,
  Edit3,
  Eye,
  Globe,
  History,
  Languages,
  Loader2,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  DrugFieldTranslation,
  DrugTranslationMode,
  DrugTranslationVersion,
} from '../types/pharmacology';
import {
  addCustomMedicalTerm,
  detectMedicalLanguage,
  downloadOfflineTranslationPack,
  getOfflinePackStatus,
  hydrateOfflineTranslatorState,
  stripRichHtmlToPlainText,
  translateMedicalTextOffline,
  type OfflinePackStatus,
} from '../utils/offlineMedicalTranslator';
import {
  ChatGptClientError,
  fetchFreeAiTranslationConfig,
  requestFreeAiMedicalTranslation,
  type ChatGptDrugContextPayload,
  type FreeAiTranslationConfigSummary,
} from '../utils/chatgptTranslatorClient';
import { StructuredMedicalText } from './StructuredMedicalText';

export type TranslationViewMode = 'original' | 'translated' | 'both' | 'public';

export interface ApprovedTranslationPayload {
  fieldKey: string;
  sourceLang: 'en' | 'ar';
  targetLang: 'en' | 'ar';
  originalText: string;
  translatedText: string;
  mode?: DrugTranslationMode;
  modelId?: string;
  sourceLabel?: string;
  editedManually?: boolean;
}

interface FieldTranslatorControlProps {
  fieldKey: string;
  fieldLabel: string;
  originalText: string;
  savedTranslation?: DrugFieldTranslation | null;
  publicTranslation?: DrugFieldTranslation | null;
  isSuperAdmin?: boolean;
  drugContext?: ChatGptDrugContextPayload;
  protectedTerms?: string[];
  compact?: boolean;
  showSavedInline?: boolean;
  onApproveTranslation: (payload: ApprovedTranslationPayload) => Promise<void> | void;
  onDeleteTranslation?: (translation: DrugFieldTranslation) => Promise<void> | void;
  onApprovePublicTranslation?: (payload: ApprovedTranslationPayload) => Promise<void> | void;
  onDeletePublicTranslation?: (translation: DrugFieldTranslation) => Promise<void> | void;
}

function formatModeLabel(mode?: DrugTranslationMode, sourceLabel?: string): string {
  if (sourceLabel && sourceLabel.trim()) return sourceLabel.trim();
  if (mode === 'free_ai') return 'الترجمة التلقائية المجانية';
  if (mode === 'chatgpt_manual' || mode === 'chatgpt') return 'ترجمة طبية';
  return 'محلي دون إنترنت';
}

export const FieldTranslatorControl: React.FC<FieldTranslatorControlProps> = ({
  fieldKey,
  fieldLabel,
  originalText,
  savedTranslation = null,
  publicTranslation = null,
  isSuperAdmin = false,
  drugContext,
  protectedTerms = [],
  compact = false,
  showSavedInline = true,
  onApproveTranslation,
  onDeleteTranslation,
  onApprovePublicTranslation,
  onDeletePublicTranslation,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [direction, setDirection] = useState<'auto' | 'en-to-ar' | 'ar-to-en'>('auto');
  const [viewMode, setViewMode] = useState<'original' | 'translated' | 'both'>('both');
  const [reviewSurface, setReviewSurface] = useState<'preview' | 'edit'>('preview');
  const [savedDisplayMode, setSavedDisplayMode] = useState<TranslationViewMode>('both');

  // Unsaved draft workspace (never saved or modifies approved records until Approve is clicked)
  const [draftTranslatedText, setDraftTranslatedText] = useState('');
  const [draftMode, setDraftMode] = useState<DrugTranslationMode>('free_ai');
  const [draftModelId, setDraftModelId] = useState<string | undefined>(undefined);
  const [draftSourceLabel, setDraftSourceLabel] = useState<string | undefined>(undefined);
  const [draftSourceLang, setDraftSourceLang] = useState<'en' | 'ar'>('en');
  const [draftTargetLang, setDraftTargetLang] = useState<'en' | 'ar'>('ar');
  const [isManuallyEdited, setIsManuallyEdited] = useState(false);
  const [draftMetaNotes, setDraftMetaNotes] = useState<{
    formattingSummaryAr?: string;
    clinicalAmbiguityNoteAr?: string;
    missingNumbers?: string[];
  } | null>(null);

  // Passive free engines & Google Cloud quota summary (zero quota spent when reading config)
  const [translationConfig, setTranslationConfig] =
    useState<FreeAiTranslationConfigSummary | null>(null);

  // Free Automatic AI Translation state (runs strictly on explicit user click)
  const [translatingFreeAi, setTranslatingFreeAi] = useState(false);
  const [freeAiError, setFreeAiError] = useState('');
  const [freeAiStatusNote, setFreeAiStatusNote] = useState('');

  // Offline lexicon backup state
  const [hydratedOnce, setHydratedOnce] = useState(false);
  const [packStatus, setPackStatus] = useState<OfflinePackStatus>(() => getOfflinePackStatus());
  const [downloadingPack, setDownloadingPack] = useState(false);
  const [packMessage, setPackMessage] = useState('');
  const [customDictOpen, setCustomDictOpen] = useState(false);
  const [customEn, setCustomEn] = useState('');
  const [customAr, setCustomAr] = useState('');
  const [customFeedback, setCustomFeedback] = useState('');
  const [customDictTick, setCustomDictTick] = useState(0);

  // Revision history & save feedback
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyScopeTab, setHistoryScopeTab] = useState<'personal' | 'public'>('personal');
  const [savingPersonal, setSavingPersonal] = useState(false);
  const [savingPublic, setSavingPublic] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');

  const plainOriginal = useMemo(() => stripRichHtmlToPlainText(originalText), [originalText]);
  const hasContent = plainOriginal.trim().length > 0;

  // Primary visible approved translation when panel is collapsed:
  // User's personal translation takes priority; otherwise public Super Admin translation is shown read-only.
  const activeApproved = savedTranslation || publicTranslation || null;

  const detectedSourceLang = useMemo(() => {
    if (direction === 'en-to-ar') return 'en' as const;
    if (direction === 'ar-to-en') return 'ar' as const;
    return detectMedicalLanguage(plainOriginal);
  }, [direction, plainOriginal]);
  const computedTargetLang: 'en' | 'ar' = detectedSourceLang === 'en' ? 'ar' : 'en';

  // Hydrate local offline dictionary & passively fetch free engine/Google Cloud quota status on panel open
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void hydrateOfflineTranslatorState().then(() => {
      if (cancelled) return;
      setHydratedOnce(true);
      setPackStatus(getOfflinePackStatus());
      setCustomDictTick((t) => t + 1);
    });
    void fetchFreeAiTranslationConfig()
      .then((cfg) => {
        if (!cancelled) setTranslationConfig(cfg);
      })
      .catch(() => {
        // Offline / server unavailable - keep clean UI
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const computeOfflineDraft = (dirOverride?: 'auto' | 'en-to-ar' | 'ar-to-en') => {
    void hydratedOnce;
    void customDictTick;
    void packStatus.totalEntriesCount;
    return translateMedicalTextOffline(originalText, {
      direction: dirOverride || direction,
      protectedTerms,
    });
  };

  const handleRequestFreeAutoTranslation = async (
    dirOverride?: 'auto' | 'en-to-ar' | 'ar-to-en'
  ) => {
    if (!hasContent || translatingFreeAi) return;
    setTranslatingFreeAi(true);
    setFreeAiError('');
    setFreeAiStatusNote('');
    setSaveMessage('');
    const effectiveDir = dirOverride || direction;

    try {
      const result = await requestFreeAiMedicalTranslation({
        fieldKey,
        fieldLabel,
        text: plainOriginal,
        direction: effectiveDir,
        drugContext,
      });
      setDraftTranslatedText(result.translatedText);
      setDraftMode('free_ai');
      setDraftModelId(result.modelId);
      setDraftSourceLabel(result.sourceLabel);
      setDraftSourceLang(result.sourceLang);
      setDraftTargetLang(result.targetLang);
      setIsManuallyEdited(false);
      setReviewSurface('preview');
      setDraftMetaNotes({
        formattingSummaryAr: result.formattingSummaryAr,
        clinicalAmbiguityNoteAr: result.clinicalAmbiguityNoteAr,
        missingNumbers: result.preservedNumbersCheck?.missingTokens || [],
      });
      if (result.quotaSnapshot) {
        const snap = result.quotaSnapshot;
        setTranslationConfig((prev) =>
          prev
            ? {
                ...prev,
                googleCloud: prev.googleCloud
                  ? {
                      ...prev.googleCloud,
                      configured: snap.googleCloudConfigured,
                      status: snap.googleCloudStatus,
                      monthlyLimitChars: snap.monthlyLimitChars,
                      monthlyUsedChars: snap.monthlyUsedChars,
                      remainingChars: snap.remainingChars,
                      monthKey: snap.monthKey,
                      cacheHits: snap.cacheHits,
                    }
                  : prev.googleCloud,
              }
            : prev
        );
      }
      const cacheBadge = result.clientCached || result.cached ? ' · من الذاكرة المخبأة' : '';
      const quotaSuffix =
        result.quotaSnapshot?.googleCloudConfigured
          ? ` · المتبقي في Google Cloud: ${result.quotaSnapshot.remainingChars.toLocaleString('en-US')} حرف`
          : '';
      setFreeAiStatusNote(
        `تمت الترجمة التلقائية المجانية عبر ${result.providerName} (${result.modelId}) بتكلفة 0 ر.س${cacheBadge}${quotaSuffix}. راجع النص قبل الاعتماد.`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'تعذر إتمام الترجمة التلقائية المجانية حالياً — لم يتم توليد ترجمة وهمية.';
      setFreeAiError(msg);
    } finally {
      setTranslatingFreeAi(false);
    }
  };

  const handleUseOfflineBackup = (dirOverride?: 'auto' | 'en-to-ar' | 'ar-to-en') => {
    const res = computeOfflineDraft(dirOverride);
    setDraftTranslatedText(res.translatedText);
    setDraftMode('offline_lexicon');
    setDraftModelId('local_medical_lexicon');
    setDraftSourceLabel('القاموس الطبي المحلي (دون إنترنت)');
    setDraftSourceLang(res.sourceLang);
    setDraftTargetLang(res.targetLang);
    setIsManuallyEdited(false);
    setDraftMetaNotes(null);
    setFreeAiError('');
    setFreeAiStatusNote('تم تجهيز مسودة عبر القاموس الطبي المحلي دون إنترنت.');
    setSaveMessage('');
  };

  const handleToggleOpen = () => {
    if (isOpen) {
      setIsOpen(false);
      setIsManuallyEdited(false);
      setFreeAiError('');
      setFreeAiStatusNote('');
      setSaveMessage('');
      setPackMessage('');
      setHistoryOpen(false);
      return;
    }

    setDirection('auto');
    setViewMode('both');
    setReviewSurface('preview');
    setIsManuallyEdited(false);
    setFreeAiError('');
    setFreeAiStatusNote('');
    setSaveMessage('');
    setPackMessage('');
    setPackStatus(getOfflinePackStatus());

    const seed = savedTranslation || publicTranslation || null;
    if (seed && seed.translatedText.trim()) {
      setDraftTranslatedText(seed.translatedText);
      setDraftMode(seed.mode || 'offline_lexicon');
      setDraftModelId(seed.modelId);
      setDraftSourceLabel(seed.sourceLabel);
      setDraftSourceLang(seed.sourceLang);
      setDraftTargetLang(seed.targetLang);
      setDraftMetaNotes(null);
    } else {
      setDraftTranslatedText('');
      setDraftMode('free_ai');
      setDraftModelId(undefined);
      setDraftSourceLabel(undefined);
      setDraftSourceLang(detectedSourceLang);
      setDraftTargetLang(computedTargetLang);
      setDraftMetaNotes(null);
    }

    setHistoryScopeTab(savedTranslation ? 'personal' : 'public');
    setIsOpen(true);
  };

  const handleSwapDirection = () => {
    const nextDir = detectedSourceLang === 'en' ? 'ar-to-en' : 'en-to-ar';
    setDirection(nextDir);
    if (draftMode === 'offline_lexicon' && draftTranslatedText.trim()) {
      handleUseOfflineBackup(nextDir);
    }
  };

  const handleDownloadOfflinePack = async () => {
    if (downloadingPack) return;
    setDownloadingPack(true);
    setPackMessage('');
    try {
      const status = await downloadOfflineTranslationPack();
      setPackStatus(status);
      setCustomDictTick((t) => t + 1);
      setPackMessage(
        `تم تحميل وتخزين القاموس المحلي دون إنترنت (${status.totalEntriesCount} مصطلح وعبارة).`
      );
    } catch (err) {
      setPackMessage(
        err instanceof Error
          ? err.message
          : 'تعذر تحميل الحزمة الإضافية حالياً — القاموس الأساسي المدمج يعمل دون إنترنت.'
      );
    } finally {
      setDownloadingPack(false);
    }
  };

  const handleAddCustomTerm = async () => {
    setCustomFeedback('');
    try {
      await addCustomMedicalTerm(customEn, customAr);
      setPackStatus(getOfflinePackStatus());
      setCustomDictTick((t) => t + 1);
      setCustomEn('');
      setCustomAr('');
      setCustomFeedback('تمت إضافة المصطلح إلى القاموس المحلي دون إنترنت.');
    } catch (err) {
      setCustomFeedback(err instanceof Error ? err.message : 'تعذر حفظ المصطلح.');
    }
  };

  const handleCopy = async () => {
    const textToCopy = draftTranslatedText.trim();
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be blocked in non-HTTPS contexts
    }
  };

  const buildPayloadFromDraft = (override?: {
    translatedText?: string;
    sourceLang?: 'en' | 'ar';
    targetLang?: 'en' | 'ar';
    mode?: DrugTranslationMode;
    modelId?: string;
    sourceLabel?: string;
    editedManually?: boolean;
  }): ApprovedTranslationPayload => ({
    fieldKey,
    sourceLang: override?.sourceLang || draftSourceLang || detectedSourceLang,
    targetLang: override?.targetLang || draftTargetLang || computedTargetLang,
    originalText: plainOriginal,
    translatedText: (override?.translatedText ?? draftTranslatedText).trim(),
    mode: override?.mode || draftMode,
    modelId: override?.modelId ?? draftModelId,
    sourceLabel: override?.sourceLabel ?? draftSourceLabel,
    editedManually: override?.editedManually ?? isManuallyEdited,
  });

  const handleApprovePersonal = async () => {
    const finalTranslation = draftTranslatedText.trim();
    if (!hasContent || !finalTranslation || savingPersonal || savingPublic) return;
    setSavingPersonal(true);
    setSaveMessage('');
    setFreeAiError('');
    try {
      await onApproveTranslation(buildPayloadFromDraft());
      setSaveMessage('تم اعتماد وحفظ الترجمة في حسابك دون تعديل النص الأصلي للدواء.');
      setIsManuallyEdited(false);
      setIsOpen(false);
    } catch (err) {
      setFreeAiError(err instanceof Error ? err.message : 'تعذر حفظ الترجمة المعتمدة.');
    } finally {
      setSavingPersonal(false);
    }
  };

  const handleApprovePublic = async () => {
    if (!isSuperAdmin || !onApprovePublicTranslation) return;
    const finalTranslation = draftTranslatedText.trim();
    if (!hasContent || !finalTranslation || savingPersonal || savingPublic) return;
    setSavingPublic(true);
    setSaveMessage('');
    setFreeAiError('');
    try {
      await onApprovePublicTranslation(buildPayloadFromDraft());
      setSaveMessage('تم اعتماد ونشر الترجمة للمكتبة العامة بنجاح.');
      setIsManuallyEdited(false);
      setIsOpen(false);
    } catch (err) {
      setFreeAiError(
        err instanceof Error ? err.message : 'تعذر نشر الترجمة للمكتبة العامة.'
      );
    } finally {
      setSavingPublic(false);
    }
  };

  const handleRestoreVersionToDraft = (ver: DrugTranslationVersion) => {
    setDraftTranslatedText(ver.translatedText);
    setDraftMode(ver.mode);
    setDraftModelId(ver.modelId);
    setDraftSourceLabel(ver.sourceLabel);
    setDraftSourceLang(ver.sourceLang);
    setDraftTargetLang(ver.targetLang);
    setIsManuallyEdited(Boolean(ver.editedManually));
    setDraftMetaNotes(null);
    setReviewSurface('preview');
    setSaveMessage('تم استرجاع النسخة إلى شاشة المراجعة كمسودة — اضغط «اعتماد وحفظ» لتفعيلها.');
  };

  const handleRestoreAndApproveVersion = async (
    ver: DrugTranslationVersion,
    scope: 'personal' | 'public'
  ) => {
    if (scope === 'public') {
      if (!isSuperAdmin || !onApprovePublicTranslation) return;
      setSavingPublic(true);
      try {
        await onApprovePublicTranslation(
          buildPayloadFromDraft({
            translatedText: ver.translatedText,
            sourceLang: ver.sourceLang,
            targetLang: ver.targetLang,
            mode: ver.mode,
            modelId: ver.modelId,
            sourceLabel: ver.sourceLabel,
            editedManually: ver.editedManually,
          })
        );
        setSaveMessage('تم استرجاع النسخة واعتمادها للمكتبة العامة.');
        setIsOpen(false);
      } catch (err) {
        setFreeAiError(err instanceof Error ? err.message : 'تعذر استرجاع النسخة العامة.');
      } finally {
        setSavingPublic(false);
      }
      return;
    }

    setSavingPersonal(true);
    try {
      await onApproveTranslation(
        buildPayloadFromDraft({
          translatedText: ver.translatedText,
          sourceLang: ver.sourceLang,
          targetLang: ver.targetLang,
          mode: ver.mode,
          modelId: ver.modelId,
          sourceLabel: ver.sourceLabel,
          editedManually: ver.editedManually,
        })
      );
      setSaveMessage('تم استرجاع النسخة واعتمادها في حسابك الشخصي.');
      setIsOpen(false);
    } catch (err) {
      setFreeAiError(err instanceof Error ? err.message : 'تعذر استرجاع النسخة.');
    } finally {
      setSavingPersonal(false);
    }
  };

  const handleDeleteSavedPersonal = async () => {
    if (!savedTranslation || !onDeleteTranslation || deleting) return;
    setDeleting(true);
    try {
      await onDeleteTranslation(savedTranslation);
      setIsManuallyEdited(false);
      setIsOpen(false);
    } finally {
      setDeleting(false);
    }
  };

  const handleDeleteSavedPublic = async () => {
    if (!isSuperAdmin || !publicTranslation || !onDeletePublicTranslation || deleting) return;
    setDeleting(true);
    try {
      await onDeletePublicTranslation(publicTranslation);
      setIsManuallyEdited(false);
      setIsOpen(false);
    } finally {
      setDeleting(false);
    }
  };

  const activeDraftDiffersFromSaved = useMemo(() => {
    const trimmed = draftTranslatedText.trim();
    if (!trimmed) return false;
    if (!savedTranslation && !publicTranslation) return true;
    const base = savedTranslation || publicTranslation;
    return base ? base.translatedText.trim() !== trimmed : true;
  }, [draftTranslatedText, savedTranslation, publicTranslation]);

  const personalVersions = savedTranslation?.previousVersions || [];
  const publicVersions = publicTranslation?.previousVersions || [];
  const activeHistoryList =
    historyScopeTab === 'public' ? publicVersions : personalVersions;

  const targetDir = (draftTargetLang || computedTargetLang) === 'ar' ? 'rtl' : 'ltr';
  const sourceDir = (draftSourceLang || detectedSourceLang) === 'ar' ? 'rtl' : 'ltr';

  const isAiOrChatGptMode = (mode?: DrugTranslationMode) =>
    mode === 'chatgpt_manual' || mode === 'free_ai' || mode === 'chatgpt';

  return (
    <>
      <button
        type="button"
        onClick={handleToggleOpen}
        aria-expanded={isOpen}
        title={`الترجمة الطبية المجانية ومراجعتها (${fieldLabel})`}
        className={`inline-flex items-center gap-1 rounded-lg border font-semibold transition-colors shrink-0 ${
          compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
        } ${
          isOpen
            ? 'border-indigo-600 bg-indigo-600 text-white'
            : activeApproved
              ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
              : 'border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300'
        }`}
      >
        <Languages className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
        <span>ترجمة</span>
        {activeApproved && !isOpen && (
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              isAiOrChatGptMode(activeApproved.mode) ? 'bg-indigo-500' : 'bg-emerald-500'
            }`}
            aria-label="توجد ترجمة معتمدة"
          />
        )}
      </button>

      {/* Saved Approved Translation Display Banner (Read/View Switcher — Never overwrites original field) */}
      {showSavedInline && activeApproved && !isOpen && (
        <div className="w-full basis-full mt-1.5 p-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/50 dark:bg-emerald-950/25 text-xs space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                <Check className="w-3 h-3" />
                <span>
                  {savedTranslation ? 'الترجمة المعتمدة' : 'ترجمة المكتبة العامة (قراءة فقط)'} (
                  {activeApproved.sourceLang === 'en' ? 'EN → AR' : 'AR → EN'})
                </span>
              </span>
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                  isAiOrChatGptMode(activeApproved.mode)
                    ? 'bg-indigo-100 dark:bg-indigo-900/50 text-indigo-800 dark:text-indigo-200'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {isAiOrChatGptMode(activeApproved.mode) ? (
                  <>
                    <Sparkles className="w-2.5 h-2.5" />
                    <span>{formatModeLabel(activeApproved.mode, activeApproved.sourceLabel)}</span>
                  </>
                ) : (
                  <>
                    <WifiOff className="w-2.5 h-2.5" />
                    <span>محلي دون إنترنت</span>
                  </>
                )}
              </span>
              {activeApproved.version && activeApproved.version > 1 && (
                <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  v{activeApproved.version}
                </span>
              )}
            </div>

            <div className="inline-flex rounded-lg border border-emerald-200 dark:border-emerald-800 bg-white/80 dark:bg-slate-900/70 p-0.5 text-[10px] font-semibold">
              {(
                [
                  { id: 'both', label: 'كلاهما' },
                  { id: 'translated', label: 'الترجمة' },
                  { id: 'original', label: 'الأصل' },
                  ...(savedTranslation && publicTranslation
                    ? [{ id: 'public' as const, label: 'العامة' }]
                    : []),
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSavedDisplayMode(m.id)}
                  className={`px-2 py-0.5 rounded-md transition-colors ${
                    savedDisplayMode === m.id
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-emerald-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {(savedDisplayMode === 'translated' || savedDisplayMode === 'both') && (
            <div className="text-slate-800 dark:text-slate-100 font-medium">
              <StructuredMedicalText
                text={activeApproved.translatedText}
                dir={activeApproved.targetLang === 'ar' ? 'rtl' : 'ltr'}
              />
            </div>
          )}

          {savedDisplayMode === 'public' && publicTranslation && (
            <div className="p-2 rounded-lg border border-indigo-200 dark:border-indigo-800/70 bg-white/70 dark:bg-slate-900/60 space-y-1">
              <div className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 flex items-center gap-1">
                <Globe className="w-3 h-3" />
                <span>ترجمة المكتبة العامة المعتمدة (للعرض فقط)</span>
              </div>
              <StructuredMedicalText
                text={publicTranslation.translatedText}
                dir={publicTranslation.targetLang === 'ar' ? 'rtl' : 'ltr'}
              />
            </div>
          )}

          {savedDisplayMode === 'original' && (
            <div
              dir={activeApproved.sourceLang === 'ar' ? 'rtl' : 'ltr'}
              className="text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line"
            >
              {plainOriginal || activeApproved.originalText}
            </div>
          )}
        </div>
      )}

      {/* Interactive Zero-Cost Medical Translator & Review Panel */}
      {isOpen && (
        <div
          className="w-full basis-full mt-2 p-3.5 rounded-xl border border-indigo-200 dark:border-indigo-800/80 bg-indigo-50/40 dark:bg-slate-950/90 space-y-3 text-xs"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header — 100% Inside Pharmacology at 0 SAR */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 dark:border-indigo-900/60 pb-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 font-bold text-indigo-800 dark:text-indigo-300">
                <Sparkles className="w-3.5 h-3.5" />
                <span>الترجمة الطبية ومراجعتها: {fieldLabel}</span>
              </span>

              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                <ShieldCheck className="w-3 h-3" />
                <span>داخل Pharmacology · مجاني 0 ر.س</span>
              </span>
            </div>

            <button
              type="button"
              onClick={handleToggleOpen}
              className="p-1 rounded-lg text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-800"
              aria-label="إغلاق لوحة الترجمة"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {!hasContent ? (
            <div className="p-3 rounded-lg bg-white/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              أدخل نصاً في حقل «{fieldLabel}» أولاً لتتمكن من ترجمته طبياً عبر Google Cloud Translation أو Gemini المجاني أو القاموس المحلي ومراجعته قبل الحفظ.
            </div>
          ) : (
            <>
              {/* Active Engine & Monthly Free Quota Status */}
              {translationConfig && (
                <div className="px-2.5 py-2 rounded-lg border border-sky-200/90 dark:border-sky-900/60 bg-white/90 dark:bg-slate-900/85 text-[11px] flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1 text-slate-700 dark:text-slate-200">
                    <span className="font-bold text-sky-800 dark:text-sky-300">المحرك النشط: </span>
                    <span>{translationConfig.primaryEngineNameAr || 'الترجمة التلقائية المجانية'}</span>
                    {translationConfig.googleCloud?.configured && (
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                        الحصة الشهرية لـ Google Cloud Translation: متبقي{' '}
                        <strong className="font-mono text-emerald-700 dark:text-emerald-300">
                          {translationConfig.googleCloud.remainingChars.toLocaleString('en-US')}
                        </strong>{' '}
                        من أصل{' '}
                        <span className="font-mono">
                          {translationConfig.googleCloud.monthlyLimitChars.toLocaleString('en-US')}
                        </span>{' '}
                        حرف مجاني (لا يتم خصم أي مبلغ بعد الانتهاء)
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Auto Free Translation (Google Cloud -> Gemini -> Failover) + Offline Backup */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={translatingFreeAi}
                    onClick={() => void handleRequestFreeAutoTranslation()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold shadow-sm disabled:opacity-60"
                    title="ترجمة تلقائية مجانية (Google Cloud Translation ثم Gemini والمحركات المجانية) بتكلفة 0 ريال داخل التطبيق"
                  >
                    {translatingFreeAi ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {translatingFreeAi
                        ? 'جاري الترجمة التلقائية المجانية...'
                        : 'الترجمة التلقائية المجانية'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={translatingFreeAi}
                    onClick={() => handleUseOfflineBackup()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold"
                    title="استخدام القاموس الطبي المحلي المخزن دون إنترنت كخيار بديل"
                  >
                    <WifiOff className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                    <span>الترجمة المحلية (دون إنترنت)</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-[11px] font-semibold">
                    {(
                      [
                        { id: 'auto', label: 'تلقائي' },
                        { id: 'en-to-ar', label: 'EN → AR' },
                        { id: 'ar-to-en', label: 'AR → EN' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDirection(opt.id)}
                        className={`px-2 py-0.5 rounded-md transition-colors ${
                          direction === opt.id
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={handleSwapDirection}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold"
                    title="تبديل اتجاه الترجمة"
                  >
                    <ArrowLeftRight className="w-3 h-3" />
                    <span>تبديل</span>
                  </button>

                  <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-[11px] font-semibold">
                    {(
                      [
                        { id: 'both', label: 'كلاهما' },
                        { id: 'translated', label: 'الترجمة' },
                        { id: 'original', label: 'الأصل' },
                      ] as const
                    ).map((vm) => (
                      <button
                        key={vm.id}
                        type="button"
                        onClick={() => setViewMode(vm.id)}
                        className={`px-2 py-0.5 rounded-md transition-colors ${
                          viewMode === vm.id
                            ? 'bg-sky-600 text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {vm.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Success / Neutral Info Note */}
              {freeAiStatusNote && !freeAiError && (
                <div className="px-2.5 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-white/80 dark:bg-slate-900 text-[11px] text-indigo-800 dark:text-indigo-200 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                  <span>{freeAiStatusNote}</span>
                </div>
              )}

              {/* Honest Quota / Error Banner for Free Auto Translation — Never fakes translations or leaves app */}
              {freeAiError && (
                <div className="p-2.5 rounded-lg border border-rose-200 dark:border-rose-800/80 bg-rose-50/90 dark:bg-rose-950/35 text-rose-800 dark:text-rose-200 space-y-1.5">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                    <div className="text-[11px] leading-relaxed font-medium">
                      {freeAiError}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 ps-6">
                    <button
                      type="button"
                      onClick={() => handleUseOfflineBackup()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-[10px] font-bold hover:bg-slate-50"
                    >
                      <WifiOff className="w-3 h-3" />
                      <span>الترجمة المحلية (دون إنترنت)</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Draft Isolation Notice */}
              {(savedTranslation || publicTranslation) && activeDraftDiffersFromSaved && (
                <div className="px-2.5 py-1.5 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 text-[11px] text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>
                    أنت تعمل الآن على مسودة مراجعة — النسخة المعتمدة الحالية والنص الأصلي للدواء محفوظان ولن يتغيرا إلا عند الضغط على «اعتماد وحفظ الترجمة».
                  </span>
                </div>
              )}

              {/* Offline Lexicon Pack & Custom Dictionary Utilities */}
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                {!packStatus.extendedPackVersion && (
                  <button
                    type="button"
                    disabled={downloadingPack}
                    onClick={() => void handleDownloadOfflinePack()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100 font-semibold disabled:opacity-50"
                  >
                    {downloadingPack ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Download className="w-3 h-3" />
                    )}
                    <span>
                      {downloadingPack ? 'جاري التنزيل...' : 'تنزيل القاموس المحلي الموسّع دون إنترنت'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setCustomDictOpen((v) => !v);
                    setCustomFeedback('');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold"
                >
                  <BookMarked className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                  <span>{customDictOpen ? 'إغلاق القاموس المخصص' : '+ مصطلح طبي مخصص'}</span>
                </button>

                {(personalVersions.length > 0 || publicVersions.length > 0) && (
                  <button
                    type="button"
                    onClick={() => setHistoryOpen((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-slate-800 font-semibold"
                  >
                    <History className="w-3 h-3" />
                    <span>
                      سجل النسخ المعتمدة ({personalVersions.length + publicVersions.length})
                    </span>
                  </button>
                )}
              </div>

              {packMessage && (
                <div className="px-2.5 py-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-[11px] text-sky-800 dark:text-sky-200">
                  {packMessage}
                </div>
              )}

              {customDictOpen && (
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-2">
                  <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    إضافة مصطلح إلى قاموسك الصيدلاني المحلي (يعمل دون إنترنت):
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      dir="ltr"
                      value={customEn}
                      onChange={(e) => setCustomEn(e.target.value)}
                      placeholder="English term (e.g. hepatotoxicity)"
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                    <input
                      type="text"
                      dir="rtl"
                      value={customAr}
                      onChange={(e) => setCustomAr(e.target.value)}
                      placeholder="المعنى بالعربية (مثال: سمية كبدية)"
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-emerald-700 dark:text-emerald-300">
                      {customFeedback}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleAddCustomTerm()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold"
                    >
                      <Plus className="w-3 h-3" />
                      <span>حفظ المصطلح محلياً</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Revision History & Rollback Section */}
              {historyOpen && (personalVersions.length > 0 || publicVersions.length > 0) && (
                <div className="p-2.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-white/95 dark:bg-slate-900 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-1.5">
                    <span className="font-bold text-indigo-800 dark:text-indigo-200 flex items-center gap-1 text-[11px]">
                      <History className="w-3.5 h-3.5" />
                      <span>سجل النسخ المعتمدة السابقة وإمكانية الاسترجاع</span>
                    </span>
                    {personalVersions.length > 0 && publicVersions.length > 0 && (
                      <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 p-0.5 text-[10px]">
                        <button
                          type="button"
                          onClick={() => setHistoryScopeTab('personal')}
                          className={`px-2 py-0.5 rounded ${
                            historyScopeTab === 'personal'
                              ? 'bg-indigo-600 text-white'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          نسخ حسابي ({personalVersions.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setHistoryScopeTab('public')}
                          className={`px-2 py-0.5 rounded ${
                            historyScopeTab === 'public'
                              ? 'bg-indigo-600 text-white'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          نسخ المكتبة العامة ({publicVersions.length})
                        </button>
                      </div>
                    )}
                  </div>

                  {activeHistoryList.length === 0 ? (
                    <div className="text-[11px] text-slate-500">
                      لا توجد نسخ سابقة في هذا النطاق.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-56 overflow-y-auto">
                      {activeHistoryList.map((ver) => (
                        <div
                          key={ver.versionId}
                          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/70 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-600 dark:text-slate-300">
                            <span className="font-bold">
                              {formatModeLabel(ver.mode, ver.sourceLabel)} ·{' '}
                              {ver.sourceLang === 'en' ? 'EN → AR' : 'AR → EN'}
                            </span>
                            <span>
                              {new Date(ver.approvedAt).toLocaleString('ar-SA', {
                                dateStyle: 'short',
                                timeStyle: 'short',
                              })}
                            </span>
                          </div>
                          <div
                            dir={ver.targetLang === 'ar' ? 'rtl' : 'ltr'}
                            className="text-[11px] text-slate-700 dark:text-slate-200 line-clamp-3 whitespace-pre-line"
                          >
                            {ver.translatedText}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleRestoreVersionToDraft(ver)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 text-[10px] font-semibold"
                            >
                              <RotateCcw className="w-2.5 h-2.5" />
                              <span>استرجاع للمراجعة</span>
                            </button>
                            {(historyScopeTab === 'personal' ||
                              (isSuperAdmin && onApprovePublicTranslation)) && (
                              <button
                                type="button"
                                disabled={savingPersonal || savingPublic}
                                onClick={() =>
                                  void handleRestoreAndApproveVersion(ver, historyScopeTab)
                                }
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-semibold disabled:opacity-50"
                              >
                                <Check className="w-2.5 h-2.5" />
                                <span>
                                  {historyScopeTab === 'public'
                                    ? 'استرجاع واعتماد للمكتبة العامة'
                                    : 'استرجاع واعتماد فوراً'}
                                </span>
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Side-by-Side Original + Review & Formatted/Editable Translation */}
              <div
                className={`grid gap-2.5 ${
                  viewMode === 'both' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'
                }`}
              >
                {(viewMode === 'original' || viewMode === 'both') && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      النص الأصلي ({(draftSourceLang || detectedSourceLang) === 'en' ? 'English' : 'العربية'}) — محفوظ دون تعديل
                    </div>
                    <div
                      dir={sourceDir}
                      className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line max-h-64 overflow-y-auto"
                    >
                      {plainOriginal}
                    </div>
                  </div>
                )}

                {(viewMode === 'translated' || viewMode === 'both') && (
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                          معاينة الترجمة ({(draftTargetLang || computedTargetLang) === 'ar' ? 'العربية' : 'English'})
                        </span>
                        {draftTranslatedText.trim() && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/50 text-[10px] font-bold text-indigo-700 dark:text-indigo-200">
                            {formatModeLabel(draftMode, draftSourceLabel)}
                            {isManuallyEdited ? ' · معدّلة يدوياً' : ''}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-[10px] font-semibold">
                          <button
                            type="button"
                            onClick={() => setReviewSurface('preview')}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${
                              reviewSurface === 'preview'
                                ? 'bg-indigo-600 text-white'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            <Eye className="w-2.5 h-2.5" />
                            <span>منسّق</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setReviewSurface('edit')}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${
                              reviewSurface === 'edit'
                                ? 'bg-indigo-600 text-white'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            <Edit3 className="w-2.5 h-2.5" />
                            <span>تعديل يدوي</span>
                          </button>
                        </div>

                        <button
                          type="button"
                          disabled={!draftTranslatedText.trim()}
                          onClick={() => void handleCopy()}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 disabled:opacity-40"
                        >
                          {copied ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-600" />
                              <span>تم النسخ</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>نسخ</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {reviewSurface === 'preview' && draftTranslatedText.trim() ? (
                      <div className="p-3 rounded-lg border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 max-h-64 overflow-y-auto">
                        <StructuredMedicalText text={draftTranslatedText} dir={targetDir} />
                      </div>
                    ) : (
                      <textarea
                        dir={targetDir}
                        rows={Math.min(10, Math.max(4, draftTranslatedText.split('\n').length + 1))}
                        value={draftTranslatedText}
                        placeholder="استخدم «الترجمة التلقائية المجانية» أو «الترجمة المحلية» أو اكتب الترجمة يدوياً هنا للمراجعة قبل الاعتماد."
                        onChange={(e) => {
                          setIsManuallyEdited(true);
                          setDraftTranslatedText(e.target.value);
                        }}
                        className="w-full p-2.5 rounded-lg border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    )}

                    {/* Clinical verification metadata */}
                    {draftMetaNotes && (
                      <div className="space-y-1 text-[10px]">
                        {draftMetaNotes.formattingSummaryAr && (
                          <div className="px-2 py-1 rounded bg-indigo-50 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-200">
                            التنظيم: {draftMetaNotes.formattingSummaryAr}
                          </div>
                        )}
                        {draftMetaNotes.clinicalAmbiguityNoteAr && (
                          <div className="px-2 py-1 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200">
                            تنبيه سريري: {draftMetaNotes.clinicalAmbiguityNoteAr}
                          </div>
                        )}
                        {draftMetaNotes.missingNumbers && draftMetaNotes.missingNumbers.length > 0 && (
                          <div className="px-2 py-1 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200">
                            تحقق من الأرقام والجرعات قبل الاعتماد: لم تُرصد الأرقام التالية بنفس الصيغة ({draftMetaNotes.missingNumbers.join('، ')}).
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {saveMessage && (
                <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  {saveMessage}
                </div>
              )}

              {/* Footer Actions: Approve Personal / Approve Public (Super Admin) / Cancel / Delete */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-indigo-100/80 dark:border-indigo-900/60">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={savingPersonal || savingPublic || !draftTranslatedText.trim()}
                    onClick={() => void handleApprovePersonal()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {savingPersonal ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isSuperAdmin && onApprovePublicTranslation
                        ? 'اعتماد وحفظ في حسابي الشخصي'
                        : 'اعتماد وحفظ الترجمة'}
                    </span>
                  </button>

                  {isSuperAdmin && onApprovePublicTranslation && (
                    <button
                      type="button"
                      disabled={savingPersonal || savingPublic || !draftTranslatedText.trim()}
                      onClick={() => void handleApprovePublic()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold disabled:opacity-50"
                      title="ينشر هذه الترجمة المعتمدة في المكتبة العامة ليقرأها جميع المستخدمين"
                    >
                      {savingPublic ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Globe className="w-3.5 h-3.5" />
                      )}
                      <span>اعتماد ونشر للمكتبة العامة</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleToggleOpen}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 text-xs font-medium"
                  >
                    إلغاء
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {savedTranslation && onDeleteTranslation && (
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => void handleDeleteSavedPersonal()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-[11px] font-semibold disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف ترجمتي</span>
                    </button>
                  )}

                  {isSuperAdmin && publicTranslation && onDeletePublicTranslation && (
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => void handleDeleteSavedPublic()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-[11px] font-semibold disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف الترجمة العامة</span>
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
};

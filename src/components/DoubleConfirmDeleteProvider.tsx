import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Unlink,
  X,
  XCircle,
} from 'lucide-react';

export interface DeleteBulkSummary {
  count: number;
  items?: string[];
  moreLabel?: string;
}

export interface ConfirmDetailsList {
  title: string;
  items: string[];
}

export type ConfirmDialogVariant = 'danger' | 'unlink';

export interface ConfirmDeleteRequest {
  /** Human-readable name of the item being acted upon */
  itemName: string;
  /** Type/section label (e.g., "دواء", "تصنيف", "ملاحظة", "مرجع طبي", "تشغيلة") */
  itemType: string;
  /** Optional explanation of related records/items affected by the action */
  impactNote?: string;
  /** Optional label prefix for impactNote (defaults to "تأثير الحذف:") */
  impactLabel?: string;
  /** Optional structured list of specific linked items / connections */
  detailsList?: ConfirmDetailsList;
  /** Optional calm informational note (e.g., remaining links untouched) */
  secondaryNote?: string;
  /** Optional bulk delete summary (count + preview names) */
  bulkSummary?: DeleteBulkSummary;
  /** Concise note describing the outcome after confirmation */
  outcomeNote?: string;
  /** Whether the item can be recovered (e.g. via Undo history) */
  recoverable?: boolean;
  /** Optional custom success toast override */
  successMessage?: string;
  /** Optional visual & wording variant (defaults to 'danger') */
  variant?: ConfirmDialogVariant;
  /** Optional custom step 1 title */
  firstTitle?: string;
  /** Optional custom step 1 label */
  firstStepLabel?: string;
  /** Optional custom step 1 warning paragraph */
  firstWarning?: string;
  /** Optional custom step 1 cancel button label */
  firstCancelLabel?: string;
  /** Optional custom step 1 continue button label */
  firstContinueLabel?: string;
  /** Optional custom step 2 title */
  finalTitle?: string;
  /** Optional custom step 2 label */
  finalStepLabel?: string;
  /** Optional custom step 2 message */
  finalMessage?: string;
  /** Optional custom step 2 cancel/back button label */
  finalCancelLabel?: string;
  /** Optional custom final confirm button text (defaults to "تأكيد الحذف") */
  finalConfirmLabel?: string;
  /** Optional custom executing button text */
  executingLabel?: string;
  /** Optional custom error toast/banner prefix */
  errorPrefix?: string;
  /** Executed strictly ONCE after both confirmation steps are completed */
  onConfirm: () => Promise<void> | void;
}

interface ConfirmDeleteContextValue {
  requestDelete: (request: ConfirmDeleteRequest) => Promise<boolean>;
  /** Programmatically reports whether a confirmation dialog is currently open */
  isConfirmOpen: boolean;
}

const ConfirmDeleteContext = createContext<ConfirmDeleteContextValue | null>(null);

interface ToastState {
  id: number;
  kind: 'success' | 'error';
  message: string;
}

type ConfirmStage = 'first' | 'final';

/**
 * Pure state-transition validator (exported for unit tests).
 * Guarantees a sensitive action can NEVER execute from stage 'first', nor twice while executing.
 */
export function canExecuteFinalDelete(stage: ConfirmStage | null, isExecuting: boolean): boolean {
  return stage === 'final' && !isExecuting;
}

/**
 * Builds the exact Arabic confirmation and feedback strings required across the app.
 */
export function formatDeleteMessages(
  req: Pick<
    ConfirmDeleteRequest,
    | 'itemName'
    | 'itemType'
    | 'recoverable'
    | 'outcomeNote'
    | 'successMessage'
    | 'variant'
    | 'firstTitle'
    | 'firstStepLabel'
    | 'firstWarning'
    | 'firstCancelLabel'
    | 'firstContinueLabel'
    | 'finalTitle'
    | 'finalStepLabel'
    | 'finalMessage'
    | 'finalCancelLabel'
    | 'finalConfirmLabel'
    | 'impactLabel'
    | 'executingLabel'
    | 'errorPrefix'
  >
) {
  const safeName = req.itemName.trim() || 'هذا العنصر';
  const safeType = req.itemType.trim() || 'عنصر';
  const isUnlink = req.variant === 'unlink';
  const defaultOutcome = isUnlink
    ? 'سيتوقف التحديث التلقائي مستقبلاً فقط مع بقاء جميع الأدوية والصور والملاحظات والتصنيفات محفوظة.'
    : req.recoverable === true
      ? 'سيتم حذف العنصر ويمكن استعادته من سجل العمليات/التراجع إن كان مدعوماً.'
      : req.recoverable === false
        ? 'هذا الإجراء نهائي ولا يمكن استعادة العنصر بعد تنفيذه.'
        : 'سيُنفَّذ الحذف مرة واحدة فقط وتُحدَّث القوائم والعدادات المرتبطة فوراً.';

  return {
    firstStepLabel:
      req.firstStepLabel?.trim() ||
      (isUnlink ? 'الخطوة 1 من 2 · مراجعة فك الربط' : 'الخطوة 1 من 2 · مراجعة الحذف'),
    finalStepLabel:
      req.finalStepLabel?.trim() || 'الخطوة 2 من 2 · تأكيد نهائي',
    firstTitle:
      req.firstTitle?.trim() ||
      (isUnlink ? 'طلب فك ربط هذا التصنيف' : 'هل أنت متأكد أنك تريد حذف هذا العنصر؟'),
    firstWarning:
      req.firstWarning?.trim() ||
      (isUnlink
        ? 'لم يتم فك الربط بعد — يمكنك المراجعة أو الإلغاء بأمان.'
        : 'لم يتم تنفيذ الحذف بعد — يمكنك المراجعة أو التراجع بأمان.'),
    firstCancelLabel: req.firstCancelLabel?.trim() || (isUnlink ? 'إلغاء' : 'تراجع'),
    firstContinueLabel:
      req.firstContinueLabel?.trim() || (isUnlink ? 'متابعة فك الربط' : 'متابعة الحذف'),
    finalTitle:
      req.finalTitle?.trim() || (isUnlink ? 'تأكيد فك الربط نهائياً؟' : 'تأكيد الحذف النهائي'),
    finalMessage:
      req.finalMessage?.trim() ||
      (isUnlink
        ? `تنبيه: أنت على وشك فك ربط «${safeName}». هل تريد تنفيذ فك الربط الآن؟`
        : `تنبيه: أنت على وشك حذف «${safeName}». هل تريد تنفيذ الحذف بالفعل؟`),
    finalCancelLabel: req.finalCancelLabel?.trim() || (isUnlink ? 'تراجع' : 'إلغاء وتراجع'),
    finalConfirmLabel:
      req.finalConfirmLabel?.trim() || (isUnlink ? 'نعم، فك الربط' : 'تأكيد الحذف'),
    impactLabel: req.impactLabel?.trim() || (isUnlink ? 'تأثير فك الربط' : 'تأثير الحذف'),
    executingLabel:
      req.executingLabel?.trim() || (isUnlink ? 'جاري فك الربط...' : 'جاري الحذف...'),
    errorPrefix: req.errorPrefix?.trim() || (isUnlink ? 'فشل فك الربط' : 'فشل الحذف'),
    outcomeText: req.outcomeNote?.trim() || defaultOutcome,
    successText:
      req.successMessage?.trim() ||
      (isUnlink ? `تم فك ربط «${safeName}» بنجاح` : `تم حذف «${safeName}» بنجاح`),
    itemName: safeName,
    itemType: safeType,
  };
}

export const DoubleConfirmDeleteProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [activeRequest, setActiveRequest] = useState<ConfirmDeleteRequest | null>(null);
  const [stage, setStage] = useState<ConfirmStage>('first');
  const [isExecuting, setIsExecuting] = useState(false);
  const [executionError, setExecutionError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const resolverRef = useRef<((confirmed: boolean) => void) | null>(null);
  const executingLockRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  const showToast = useCallback((kind: 'success' | 'error', message: string) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    const id = Date.now();
    setToast({ id, kind, message });
    toastTimerRef.current = window.setTimeout(() => {
      setToast((prev) => (prev && prev.id === id ? null : prev));
      toastTimerRef.current = null;
    }, kind === 'success' ? 4200 : 6000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const settleAndClose = useCallback((result: boolean) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setActiveRequest(null);
    setStage('first');
    setIsExecuting(false);
    setExecutionError(null);
    executingLockRef.current = false;
    if (resolve) resolve(result);
  }, []);

  const requestDelete = useCallback((request: ConfirmDeleteRequest): Promise<boolean> => {
    // Prevent overlapping confirmations from silently overwriting an in-flight action
    if (executingLockRef.current) {
      return Promise.resolve(false);
    }
    if (resolverRef.current) {
      const prevResolve = resolverRef.current;
      resolverRef.current = null;
      prevResolve(false);
    }

    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve;
      setExecutionError(null);
      setIsExecuting(false);
      setStage('first');
      setActiveRequest(request);
    });
  }, []);

  const handleCancel = useCallback(() => {
    if (executingLockRef.current) return;
    settleAndClose(false);
  }, [settleAndClose]);

  const handleProceedToFinal = useCallback(() => {
    if (!activeRequest || executingLockRef.current) return;
    setExecutionError(null);
    setStage('final');
  }, [activeRequest]);

  const handleFinalConfirm = useCallback(async () => {
    if (!activeRequest) return;
    if (!canExecuteFinalDelete(stage, executingLockRef.current)) return;

    executingLockRef.current = true;
    setIsExecuting(true);
    setExecutionError(null);

    const msgs = formatDeleteMessages(activeRequest);
    try {
      await activeRequest.onConfirm();
      showToast('success', msgs.successText);
      settleAndClose(true);
    } catch (err) {
      const reason =
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : 'تعذر إتمام العملية. لم يتم تأكيد نجاحها.';
      setExecutionError(reason);
      setIsExecuting(false);
      executingLockRef.current = false;
      showToast('error', `${msgs.errorPrefix} «${msgs.itemName}»: ${reason}`);
    }
  }, [activeRequest, stage, settleAndClose, showToast]);

  // Always default keyboard focus to the safe Cancel/Back button (especially on Stage 2)
  useEffect(() => {
    if (!activeRequest) return;
    const id = window.requestAnimationFrame(() => {
      cancelBtnRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(id);
  }, [activeRequest, stage]);

  // Allow Escape to cancel safely without executing the sensitive action
  useEffect(() => {
    if (!activeRequest) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !executingLockRef.current) {
        e.preventDefault();
        e.stopPropagation();
        handleCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [activeRequest, handleCancel]);

  const contextValue = useMemo<ConfirmDeleteContextValue>(
    () => ({
      requestDelete,
      isConfirmOpen: Boolean(activeRequest),
    }),
    [requestDelete, activeRequest]
  );

  const msgs = activeRequest ? formatDeleteMessages(activeRequest) : null;
  const isUnlink = activeRequest?.variant === 'unlink';

  return (
    <ConfirmDeleteContext.Provider value={contextValue}>
      {children}

      {/* Unified Two-Step Sensitive Action Confirmation Modal */}
      {activeRequest && msgs && (
        <div
          className="fixed inset-0 z-[1200] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-labelledby="double-delete-dialog-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !isExecuting) {
              handleCancel();
            }
          }}
        >
          <div
            className={`w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 shadow-2xl border overflow-hidden transition-colors max-h-[90dvh] flex flex-col ${
              stage === 'first'
                ? 'border-amber-300/90 dark:border-amber-800/80'
                : isUnlink
                  ? 'border-amber-400 dark:border-amber-700'
                  : 'border-rose-400/90 dark:border-rose-800'
            }`}
          >
            {/* Stage Progress & Header Strip */}
            <div
              className={`px-4 sm:px-5 py-3.5 border-b flex items-start justify-between gap-3 shrink-0 ${
                stage === 'first'
                  ? 'bg-amber-50/90 dark:bg-amber-950/40 border-amber-200/80 dark:border-amber-900/70'
                  : isUnlink
                    ? 'bg-amber-50 dark:bg-amber-950/55 border-amber-300/90 dark:border-amber-800/80'
                    : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200/90 dark:border-rose-900/80'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    stage === 'first'
                      ? 'bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300 border border-amber-300/80 dark:border-amber-700/60'
                      : isUnlink
                        ? 'bg-amber-100 dark:bg-amber-900/70 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-700/70'
                        : 'bg-rose-100 dark:bg-rose-900/70 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-700/70'
                  }`}
                >
                  {stage === 'first' ? (
                    isUnlink ? (
                      <Unlink className="w-5 h-5" />
                    ) : (
                      <AlertTriangle className="w-5 h-5" />
                    )
                  ) : (
                    <ShieldAlert className="w-5 h-5" />
                  )}
                </div>

                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 text-[11px] font-bold">
                    <span
                      className={`tabular-nums ${
                        stage === 'first' || isUnlink
                          ? 'text-amber-800 dark:text-amber-300'
                          : 'text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {stage === 'first' ? msgs.firstStepLabel : msgs.finalStepLabel}
                    </span>
                  </div>
                  <h2
                    id="double-delete-dialog-title"
                    className={`text-sm sm:text-base font-extrabold leading-snug ${
                      stage === 'first'
                        ? 'text-slate-900 dark:text-white'
                        : isUnlink
                          ? 'text-amber-950 dark:text-amber-100'
                          : 'text-rose-950 dark:text-rose-100'
                    }`}
                  >
                    {stage === 'first' ? msgs.firstTitle : msgs.finalTitle}
                  </h2>
                </div>
              </div>

              <button
                type="button"
                onClick={handleCancel}
                disabled={isExecuting}
                aria-label="إغلاق وتراجع"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-white/70 dark:hover:bg-slate-800/70 disabled:opacity-40 shrink-0 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-4 sm:p-5 space-y-3.5 text-xs sm:text-sm overflow-y-auto overscroll-contain flex-1 min-h-0">
              {/* Target Item Card */}
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 px-3.5 py-2.5 space-y-1">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  النوع: <span className="text-slate-700 dark:text-slate-200">{msgs.itemType}</span>
                </div>
                <div
                  dir="auto"
                  className="text-sm font-extrabold text-slate-900 dark:text-white whitespace-normal break-normal [word-break:normal] [overflow-wrap:break-word]"
                >
                  {msgs.itemName}
                </div>
              </div>

              {/* Specific Connected Items / Details List */}
              {activeRequest.detailsList && activeRequest.detailsList.items.length > 0 && (
                <div className="rounded-xl bg-sky-50/75 dark:bg-sky-950/35 border border-sky-200 dark:border-sky-800/80 px-3.5 py-2.5 space-y-1.5 text-xs">
                  <div className="font-bold text-sky-900 dark:text-sky-200">
                    {activeRequest.detailsList.title}
                  </div>
                  <ul className="space-y-1 text-sky-950 dark:text-sky-100 list-disc pr-4 max-h-32 overflow-y-auto">
                    {activeRequest.detailsList.items.map((label, idx) => (
                      <li key={`${label}-${idx}`} dir="auto" className="leading-snug break-words">
                        {label}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Stage-specific warning copy */}
              {stage === 'first' ? (
                <p className="text-xs sm:text-[13px] font-medium text-slate-700 dark:text-slate-200 leading-relaxed">
                  {msgs.firstWarning}
                </p>
              ) : (
                <div className="space-y-2">
                  <p
                    className={`text-xs sm:text-[13px] font-bold leading-relaxed ${
                      isUnlink
                        ? 'text-amber-950 dark:text-amber-100'
                        : 'text-rose-900 dark:text-rose-200'
                    }`}
                  >
                    {msgs.finalMessage}
                  </p>
                  <p
                    className={`text-xs text-slate-700 dark:text-slate-200 leading-relaxed rounded-xl border px-3 py-2 ${
                      isUnlink
                        ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-800/60'
                        : 'bg-rose-50/60 dark:bg-rose-950/25 border-rose-200/70 dark:border-rose-900/50'
                    }`}
                  >
                    {msgs.outcomeText}
                  </p>
                </div>
              )}

              {/* Related Items / Impact Notice */}
              {activeRequest.impactNote && (
                <div
                  role="note"
                  className="rounded-xl bg-amber-50/75 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 px-3 py-2 text-xs text-amber-950 dark:text-amber-100 leading-relaxed"
                >
                  <strong className="font-bold">{msgs.impactLabel}: </strong>
                  <span>{activeRequest.impactNote}</span>
                </div>
              )}

              {/* Optional secondary reassurance note (e.g., remaining sibling links stay intact) */}
              {activeRequest.secondaryNote && (
                <div
                  role="note"
                  className="rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 px-3 py-2 text-xs text-emerald-950 dark:text-emerald-100 leading-relaxed"
                >
                  {activeRequest.secondaryNote}
                </div>
              )}

              {/* Bulk Delete Summary */}
              {activeRequest.bulkSummary && activeRequest.bulkSummary.count > 0 && (
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 px-3 py-2.5 space-y-1.5 text-xs">
                  <div className="font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                    عدد العناصر المشمولة بالحذف: {activeRequest.bulkSummary.count}
                  </div>
                  {activeRequest.bulkSummary.items && activeRequest.bulkSummary.items.length > 0 && (
                    <ul className="space-y-0.5 text-slate-600 dark:text-slate-300 max-h-28 overflow-y-auto pr-3 list-disc">
                      {activeRequest.bulkSummary.items.slice(0, 8).map((label, idx) => (
                        <li key={`${label}-${idx}`} dir="auto" className="leading-snug">
                          {label}
                        </li>
                      ))}
                    </ul>
                  )}
                  {activeRequest.bulkSummary.items &&
                    activeRequest.bulkSummary.count >
                      Math.min(8, activeRequest.bulkSummary.items.length) && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {activeRequest.bulkSummary.moreLabel ||
                          `و ${activeRequest.bulkSummary.count - Math.min(8, activeRequest.bulkSummary.items.length)} عنصر آخر`}
                      </div>
                    )}
                </div>
              )}

              {/* Real error feedback (never fake success) */}
              {executionError && (
                <div
                  role="alert"
                  className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 px-3 py-2 text-xs text-rose-900 dark:text-rose-200 flex items-start gap-2"
                >
                  <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">
                    <strong>{msgs.errorPrefix}:</strong> {executionError}
                  </span>
                </div>
              )}
            </div>

            {/* Footer Buttons */}
            <div className="px-4 sm:px-5 py-3.5 bg-slate-50/80 dark:bg-slate-950/60 border-t border-slate-200/80 dark:border-slate-800 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 shrink-0">
              <button
                ref={cancelBtnRef}
                type="button"
                onClick={handleCancel}
                disabled={isExecuting}
                className={`w-full sm:w-auto inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl border bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                  stage === 'final'
                    ? 'border-slate-400 dark:border-slate-500 ring-1 ring-slate-300/70 dark:ring-slate-600/70'
                    : 'border-slate-300 dark:border-slate-700'
                }`}
              >
                <RotateCcw className="w-4 h-4 shrink-0" />
                <span>{stage === 'first' ? msgs.firstCancelLabel : msgs.finalCancelLabel}</span>
              </button>

              {stage === 'first' ? (
                <button
                  type="button"
                  onClick={handleProceedToFinal}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-bold shadow-xs transition-colors"
                >
                  {isUnlink ? (
                    <Unlink className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{msgs.firstContinueLabel}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleFinalConfirm()}
                  disabled={isExecuting}
                  className={`w-full sm:w-auto inline-flex items-center justify-center gap-1.5 h-10 px-5 rounded-xl disabled:opacity-60 text-white text-xs sm:text-sm font-bold shadow-xs transition-colors ${
                    isUnlink
                      ? 'bg-amber-700 hover:bg-amber-800'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {isExecuting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>{msgs.executingLabel}</span>
                    </>
                  ) : (
                    <>
                      {isUnlink ? (
                        <Unlink className="w-4 h-4 shrink-0" />
                      ) : (
                        <Trash2 className="w-4 h-4 shrink-0" />
                      )}
                      <span>{msgs.finalConfirmLabel}</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Global Success / Error Feedback Toast */}
      {toast && (
        <div
          dir="rtl"
          role={toast.kind === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-[1300] w-[calc(100%-2rem)] max-w-md pointer-events-auto"
        >
          <div
            className={`rounded-2xl px-4 py-3 shadow-xl border flex items-start gap-2.5 text-xs sm:text-sm font-semibold ${
              toast.kind === 'success'
                ? 'bg-emerald-950 dark:bg-emerald-900 text-emerald-50 border-emerald-700/80'
                : 'bg-rose-950 dark:bg-rose-900 text-rose-50 border-rose-700/80'
            }`}
          >
            {toast.kind === 'success' ? (
              <CheckCircle2 className="w-4.5 h-4.5 text-emerald-300 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-4.5 h-4.5 text-rose-300 shrink-0 mt-0.5" />
            )}
            <span className="flex-1 min-w-0 leading-snug whitespace-normal break-normal [word-break:normal] [overflow-wrap:break-word]">
              {toast.message}
            </span>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="إغلاق الإشعار"
              className="p-0.5 rounded text-white/70 hover:text-white shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </ConfirmDeleteContext.Provider>
  );
};

export function useConfirmDelete(): ConfirmDeleteContextValue {
  const ctx = useContext(ConfirmDeleteContext);
  if (!ctx) {
    throw new Error('useConfirmDelete must be used inside DoubleConfirmDeleteProvider');
  }
  return ctx;
}

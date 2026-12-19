import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cloud,
  CloudOff,
  CloudUpload,
  GitMerge,
  Image as ImageIcon,
  LogIn,
  LogOut,
  MailCheck,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type { SyncConflictRecord, SyncPrecheckItem, SyncSummaryStats } from '../types/pharmacology';
import {
  FIRESTORE_PRICING_URL,
  FIRESTORE_QUOTA_UPGRADE_URL,
  TARGET_SYNC_EMAIL,
} from '../firebase/firebaseApp';
import {
  getSyncConflictsList,
  PHARMACY_CLOUD_SYNC_ENABLED,
  resendVerificationEmail,
  resolveSyncConflict,
  runPreSyncDiagnostics,
  signInWithGoogleForSync,
  signOutCloudSync,
  triggerManualSync,
  verifyEmailAndRetrySync,
} from '../services/cloudSyncService';

interface SyncStatusModalProps {
  open: boolean;
  stats: SyncSummaryStats;
  onClose: () => void;
}

const ENTITY_TYPE_LABELS: Record<string, string> = {
  drugs: 'دواء',
  categories: 'تصنيف دوائي',
  notes: 'ملاحظة صيدلانية',
  drugBatches: 'تشغيلة / صلاحية',
  medicalReferences: 'مرجع طبي',
  interactionRules: 'قاعدة تداخل',
  marketAvailability: 'توفر الدواء في السوق',
  drugTranslations: 'ترجمة حقل دوائي',
  settings: 'إعدادات التطبيق',
};

function renderPrecheckBadge(item: SyncPrecheckItem) {
  switch (item.status) {
    case 'pass':
      return <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />;
    case 'fail':
      return <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />;
    case 'warn':
      return <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />;
    default:
      return <Clock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />;
  }
}

export const SyncStatusModal: React.FC<SyncStatusModalProps> = ({ open, stats, onClose }) => {
  const [conflicts, setConflicts] = useState<SyncConflictRecord[]>([]);
  const [busyAction, setBusyAction] = useState(false);
  const [checkingPermissions, setCheckingPermissions] = useState(false);
  const [verificationFeedback, setVerificationFeedback] = useState<string | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void getSyncConflictsList().then((items) => {
      if (active) setConflicts(items);
    });
    return () => {
      active = false;
    };
  }, [open, stats.conflictsCount, stats.lastSyncAt, stats.state]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyAction && !resolvingId) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busyAction, resolvingId, onClose]);

  if (!open) return null;

  const isSyncing = stats.state === 'syncing' || busyAction || checkingPermissions;
  const matchesTargetEmail =
    !stats.userEmail || stats.userEmail.toLowerCase() === TARGET_SYNC_EMAIL.toLowerCase();

  const stateBanner = (() => {
    if (!PHARMACY_CLOUD_SYNC_ENABLED) {
      return {
        classes:
          'bg-slate-50 dark:bg-slate-800/70 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100',
        icon: <CloudOff className="w-5 h-5 text-slate-600 dark:text-slate-300 shrink-0" />,
        title: 'قاعدة بيانات محلية مستقلة — المزامنة السحابية متوقفة',
        subtitle:
          'بيانات الأدوية والتصنيفات والصور محفوظة محلياً داخل هذا الجهاز فقط ولا تنتقل تلقائياً بين الكمبيوتر والجوال. لن تُحذف أي بيانات سابقة في جهازك أو في Firebase، ويمكنك نقل البيانات يدوياً عبر صفحة النسخ الاحتياطي والاستعادة.',
      };
    }
    switch (stats.state) {
      case 'synced':
        return {
          classes:
            'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200',
          icon: <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />,
          title: 'تمت المزامنة بالكامل',
          subtitle: 'بيانات الجوال والكمبيوتر متطابقة ومحدثة لحظياً عبر السحابة.',
        };
      case 'syncing':
        return {
          classes:
            'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200',
          icon: <RefreshCw className="w-5 h-5 text-sky-600 dark:text-sky-400 animate-spin shrink-0" />,
          title: 'جاري المزامنة السحابية...',
          subtitle: 'يتم الآن التحقق من الصلاحيات ورفع التعديلات المحلية واستقبال التحديثات الجديدة.',
        };
      case 'error':
        return {
          classes:
            'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200',
          icon: <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />,
          title: 'تعذرت المزامنة',
          subtitle:
            stats.lastError ||
            'حدث خطأ مؤقت أثناء المزامنة. جميع التعديلات محفوظة بأمان محلياً في جهازك.',
        };
      case 'pending':
      default:
        return {
          classes:
            'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200',
          icon: stats.isAuthenticated ? (
            <CloudUpload className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
          ) : (
            <CloudOff className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
          ),
          title: !stats.isAuthenticated
            ? 'المزامنة السحابية بانتظار تسجيل الدخول'
            : !stats.emailVerified
              ? 'البريد الإلكتروني بانتظار التوثيق'
              : stats.conflictsCount > 0
                ? `يوجد ${stats.conflictsCount} تعارض يتطلب قرارك`
                : !stats.isOnline
                  ? 'تعديلات بانتظار اتصال الإنترنت'
                  : 'تعديلات قيد الانتظار للمزامنة',
          subtitle: !stats.isAuthenticated
            ? `سجّل الدخول بحساب Google (${TARGET_SYNC_EMAIL}) لربط الجوال والكمبيوتر تلقائياً.`
            : !stats.emailVerified
              ? 'يرجى توثيق البريد الإلكتروني عبر الرابط المرسل إليه لتفعيل قواعد الحماية السحابية.'
              : stats.conflictsCount > 0
                ? 'اختر النسخة المعتمدة أدناه لإتمام المزامنة بأمان دون فقدان أي بيانات.'
                : 'كل التغييرات محفوظة في قائمة الانتظار المحلية وستُرفع فور توفر الاتصال.',
        };
    }
  })();

  const handleManualSync = async () => {
    if (isSyncing) return;
    setBusyAction(true);
    setVerificationFeedback(null);
    try {
      await triggerManualSync();
      const latestConflicts = await getSyncConflictsList();
      setConflicts(latestConflicts);
    } finally {
      setBusyAction(false);
    }
  };

  const handleRunDiagnostics = async () => {
    if (isSyncing) return;
    setCheckingPermissions(true);
    setVerificationFeedback(null);
    try {
      await runPreSyncDiagnostics(true);
    } finally {
      setCheckingPermissions(false);
    }
  };

  const handleResendVerification = async () => {
    if (isSyncing) return;
    setBusyAction(true);
    setVerificationFeedback(null);
    try {
      const res = await resendVerificationEmail();
      if (res.alreadyVerified) {
        setVerificationFeedback('تم تأكيد توثيق البريد الإلكتروني بنجاح وجارٍ استئناف المزامنة.');
      } else if (res.sent) {
        setVerificationFeedback(
          `تم إرسال رسالة التوثيق إلى ${res.email || 'بريدك الإلكتروني'}. افتح الرابط في البريد ثم اضغط "تحقق الآن".`
        );
      } else if (res.error) {
        setVerificationFeedback(res.error);
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleVerifyNow = async () => {
    if (isSyncing) return;
    setBusyAction(true);
    setVerificationFeedback(null);
    try {
      await verifyEmailAndRetrySync();
    } finally {
      setBusyAction(false);
    }
  };

  const handleSignIn = async () => {
    if (isSyncing) return;
    setBusyAction(true);
    setVerificationFeedback(null);
    try {
      await signInWithGoogleForSync();
    } finally {
      setBusyAction(false);
    }
  };

  const handleSignOut = async () => {
    if (isSyncing) return;
    setBusyAction(true);
    setVerificationFeedback(null);
    try {
      await signOutCloudSync();
    } finally {
      setBusyAction(false);
    }
  };

  const handleResolve = async (
    conflict: SyncConflictRecord,
    choice: 'local' | 'remote' | 'merged'
  ) => {
    if (resolvingId) return;
    setResolvingId(conflict.id);
    try {
      await resolveSyncConflict(conflict, choice);
      const updated = await getSyncConflictsList();
      setConflicts(updated);
    } finally {
      setResolvingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="حالة المزامنة السحابية"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busyAction && !resolvingId) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden my-auto max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${PHARMACY_CLOUD_SYNC_ENABLED ? 'bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>
              {PHARMACY_CLOUD_SYNC_ENABLED ? <Cloud className="w-5 h-5" /> : <CloudOff className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {PHARMACY_CLOUD_SYNC_ENABLED
                  ? 'المزامنة السحابية بين الجوال والكمبيوتر'
                  : 'التخزين المحلي وحساب المستخدم'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {PHARMACY_CLOUD_SYNC_ENABLED
                  ? 'مزامنة ثنائية الاتجاه محمية دون حذف أي بيانات محلية (خطة مجانية آمنة)'
                  : 'كل جهاز يحتفظ بقاعدة بيانات مستقلة تماماً — النقل بين الأجهزة يتم يدوياً فقط'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="إغلاق نافذة المزامنة"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 overflow-y-auto overscroll-contain flex-1">
          {/* Status Banner */}
          <div className={`p-4 rounded-xl border flex items-start gap-3 ${stateBanner.classes}`}>
            {stateBanner.icon}
            <div className="space-y-1.5 min-w-0 flex-1">
              <div className="text-sm font-bold">{stateBanner.title}</div>
              <p className="text-xs leading-relaxed opacity-90 break-words">{stateBanner.subtitle}</p>
              {stats.state === 'error' && (stats.lastErrorCode || stats.lastErrorPath) && (
                <div
                  className="mt-1.5 px-2.5 py-1.5 rounded-lg bg-white/60 dark:bg-slate-950/50 border border-rose-200/70 dark:border-rose-900/70 text-[11px] font-mono break-all"
                  dir="ltr"
                >
                  {stats.lastErrorCode ? `code=${stats.lastErrorCode}` : ''}
                  {stats.lastErrorOperation ? ` | op=${stats.lastErrorOperation}` : ''}
                  {stats.lastErrorPath ? ` | path=${stats.lastErrorPath}` : ''}
                </div>
              )}
              {stats.state === 'error' && stats.lastErrorCode === 'resource-exhausted' && (
                <div className="pt-1 flex flex-wrap gap-2 text-[11px]">
                  <a
                    href={FIRESTORE_QUOTA_UPGRADE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold"
                  >
                    عرض حالة قاعدة البيانات والترقية في Firebase
                  </a>
                  <a
                    href={FIRESTORE_PRICING_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 font-semibold hover:bg-rose-100/60 dark:hover:bg-rose-900/40"
                  >
                    تفاصيل حدود الخطة المجانية (Spark / Enterprise)
                  </a>
                </div>
              )}
            </div>
          </div>

          {/* Account & Network Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400 font-medium">
                  {PHARMACY_CLOUD_SYNC_ENABLED ? 'حساب المزامنة' : 'حساب Google (للهوية والترخيص)'}
                </span>
                {stats.isAuthenticated ? (
                  stats.emailVerified ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>متصل وموثّق</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 font-semibold">
                      <ShieldAlert className="w-3.5 h-3.5" />
                      <span>غير موثّق</span>
                    </span>
                  )
                ) : (
                  <span className="text-amber-700 dark:text-amber-400 font-semibold">غير مسجل</span>
                )}
              </div>

              {stats.isAuthenticated ? (
                <div className="space-y-2">
                  <div
                    className="text-xs font-mono font-semibold text-slate-800 dark:text-slate-200 truncate"
                    dir="ltr"
                  >
                    {stats.userEmail}
                  </div>
                  {stats.userUid && (
                    <div
                      className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate"
                      dir="ltr"
                      title={stats.userUid}
                    >
                      UID: {stats.userUid}
                    </div>
                  )}
                  {!stats.emailVerified && (
                    <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 space-y-2">
                      <p className="text-[11px] text-rose-700 dark:text-rose-300 leading-relaxed">
                        البريد الإلكتروني غير موثق في Firebase Auth (emailVerified = false). لا تسمح قواعد الحماية بالرفع أو القراءة قبل التوثيق.
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleResendVerification}
                          disabled={isSyncing}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold disabled:opacity-50"
                        >
                          <MailCheck className="w-3.5 h-3.5" />
                          <span>إعادة إرسال رسالة التوثيق</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleVerifyNow}
                          disabled={isSyncing}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-200 text-[11px] font-semibold hover:bg-rose-100/60 dark:hover:bg-rose-900/40 disabled:opacity-50"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>تحقق الآن</span>
                        </button>
                      </div>
                      {verificationFeedback && (
                        <p className="text-[11px] text-slate-700 dark:text-slate-200">{verificationFeedback}</p>
                      )}
                    </div>
                  )}
                  {PHARMACY_CLOUD_SYNC_ENABLED && !matchesTargetEmail && (
                    <div className="text-[11px] text-amber-700 dark:text-amber-300">
                      ملاحظة: لتطابق بياناتك بين الهاتف والكمبيوتر، يُنصح بتسجيل الدخول بنفس البريد ({TARGET_SYNC_EMAIL}) على الجهازين.
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={handleSignOut}
                    disabled={isSyncing}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-rose-700 dark:text-rose-400 hover:underline disabled:opacity-50"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>تبديل الحساب / تسجيل الخروج</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleSignIn}
                  disabled={isSyncing}
                  className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  <LogIn className="w-4 h-4" />
                  <span>تسجيل الدخول بحساب Google</span>
                </button>
              )}
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400 font-medium">حالة الاتصال</span>
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    stats.isOnline
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {stats.isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                  <span>{stats.isOnline ? 'متصل بالإنترنت' : 'وضع عدم الاتصال'}</span>
                </span>
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                <strong>وضع البيانات:</strong>{' '}
                {PHARMACY_CLOUD_SYNC_ENABLED ? (
                  stats.lastSyncAt
                    ? new Date(stats.lastSyncAt).toLocaleString('ar-EG')
                    : 'لم تتم مزامنة كاملة بعد'
                ) : (
                  'محلي مستقل داخل هذا الجهاز فقط'
                )}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {PHARMACY_CLOUD_SYNC_ENABLED
                  ? 'تتم المزامنة تلقائياً عند الفتح وعند كل إضافة أو تعديل دون حذف أي عناصر معلقة.'
                  : 'تم إيقاف المزامنة التلقائية نهائياً. تسجيل الدخول بنفس حساب Google لا ينقل بياناتك بين الأجهزة.'}
              </div>
            </div>
          </div>

          {PHARMACY_CLOUD_SYNC_ENABLED && (
            <>
              {/* Pre-Sync Check Diagnostic Panel */}
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    فحص الصلاحيات قبل المزامنة (Pre-Sync Check)
                  </div>
                  <button
                    type="button"
                    onClick={handleRunDiagnostics}
                    disabled={isSyncing || !stats.isAuthenticated}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 text-[11px] font-semibold hover:bg-sky-100/80 dark:hover:bg-sky-900/50 disabled:opacity-50"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>{checkingPermissions ? 'جاري الفحص...' : 'اختبار القراءة والكتابة والحذف'}</span>
                  </button>
                </div>

                {stats.precheck && stats.precheck.items.length > 0 ? (
                  <div className="space-y-1.5">
                    {stats.precheck.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-start gap-2 p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-xs"
                      >
                        {renderPrecheckBadge(item)}
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-slate-800 dark:text-slate-100">
                            {item.label}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 break-words">
                            {item.detail}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    سيتم التحقق تلقائياً من تسجيل الدخول وUID وتوثيق البريد وصلاحية القراءة والكتابة وتخزين الصور عند بدء المزامنة أو عند الضغط على زر الفحص.
                  </p>
                )}
              </div>

              {/* Sync Counters */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40 text-center">
                  <div className="text-lg font-bold font-mono tabular-nums text-sky-700 dark:text-sky-400">
                    {stats.uploadedCount}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">عناصر مرفوعة</div>
                </div>

                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40 text-center">
                  <div className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {stats.downloadedCount}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">تحديثات مستقبَلة</div>
                </div>

                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40 text-center">
                  <div className="inline-flex items-center justify-center gap-1 text-lg font-bold font-mono tabular-nums text-indigo-700 dark:text-indigo-400">
                    <ImageIcon className="w-4 h-4" />
                    <span>{stats.syncedImagesCount}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">صور متزامنة (SHA-256)</div>
                </div>

                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40 text-center">
                  <div
                    className={`text-lg font-bold font-mono tabular-nums ${
                      stats.pendingCount > 0 || stats.conflictsCount > 0
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {stats.pendingCount + stats.conflictsCount}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">بانتظار المعالجة</div>
                </div>
              </div>
            </>
          )}

          {/* Conflict Resolution Panel */}
          {conflicts.length > 0 && (
            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
                <GitMerge className="w-4 h-4" />
                <h3 className="text-sm font-bold">
                  حل تعارضات المزامنة ({conflicts.length})
                </h3>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                تم تعديل هذه العناصر من جهازين مختلفين قبل إتمام المزامنة. لن يتم حذف أي تعديل تلقائياً — اختر الإجراء المناسب لكل عنصر:
              </p>

              <div className="space-y-3">
                {conflicts.map((conflict) => (
                  <div
                    key={conflict.id}
                    className="p-4 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/40 dark:bg-amber-950/20 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                          {ENTITY_TYPE_LABELS[conflict.entityType] || conflict.entityType}
                        </span>
                        <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                          {conflict.entityLabel}
                        </h4>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                        محلي: {new Date(conflict.localUpdatedAt).toLocaleString('ar-EG')} | سحابي:{' '}
                        {new Date(conflict.remoteUpdatedAt).toLocaleString('ar-EG')}
                      </div>
                    </div>

                    <div className="space-y-2 max-h-48 overflow-y-auto">
                      {conflict.diffs.map((diff) => (
                        <div
                          key={diff.field}
                          className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs space-y-1.5"
                        >
                          <div className="font-bold text-slate-800 dark:text-slate-200">
                            {diff.label}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div className="p-2 rounded bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-800/60">
                              <div className="text-[10px] font-bold text-sky-700 dark:text-sky-300 mb-0.5">
                                نسخة هذا الجهاز
                              </div>
                              <div className="text-slate-700 dark:text-slate-200 break-words">
                                {diff.localValue}
                              </div>
                            </div>
                            <div className="p-2 rounded bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/60">
                              <div className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 mb-0.5">
                                نسخة السحابة
                              </div>
                              <div className="text-slate-700 dark:text-slate-200 break-words">
                                {diff.remoteValue}
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={resolvingId === conflict.id}
                        onClick={() => handleResolve(conflict, 'local')}
                        className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold disabled:opacity-50"
                      >
                        الاحتفاظ بنسخة هذا الجهاز
                      </button>
                      <button
                        type="button"
                        disabled={resolvingId === conflict.id}
                        onClick={() => handleResolve(conflict, 'remote')}
                        className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50"
                      >
                        اعتماد نسخة السحابة
                      </button>
                      <button
                        type="button"
                        disabled={resolvingId === conflict.id}
                        onClick={() => handleResolve(conflict, 'merged')}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                      >
                        دمج ذكي للنسختين
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            إغلاق
          </button>

          {PHARMACY_CLOUD_SYNC_ENABLED ? (
            <button
              type="button"
              onClick={handleManualSync}
              disabled={isSyncing}
              className="flex items-center gap-2 px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>
                {isSyncing
                  ? 'جاري المزامنة...'
                  : !stats.isAuthenticated
                    ? 'تسجيل الدخول وبدء المزامنة'
                    : stats.state === 'error'
                      ? 'إعادة المحاولة الآن'
                      : 'مزامنة الآن'}
              </span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              <CloudOff className="w-3.5 h-3.5" />
              <span>المزامنة التلقائية معطّلة</span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

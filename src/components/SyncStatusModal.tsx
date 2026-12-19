import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cloud,
  CloudDownload,
  CloudOff,
  CloudUpload,
  Download,
  GitMerge,
  HardDrive,
  Image as ImageIcon,
  LogIn,
  LogOut,
  MailCheck,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Unlink,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  SyncConflictRecord,
  SyncOnboardingChoice,
  SyncPrecheckItem,
  SyncSummaryStats,
} from '../types/pharmacology';
import { onAuthStateChanged } from 'firebase/auth';
import {
  auth,
  FIRESTORE_PRICING_URL,
  FIRESTORE_QUOTA_UPGRADE_URL,
  resolveAuthUserEmail,
} from '../firebase/firebaseApp';
import {
  completeSyncOnboarding,
  disconnectCloudSyncDevice,
  getSyncConflictsList,
  initCloudSync,
  pauseCloudSync,
  resendVerificationEmail,
  resolveSyncConflict,
  resumeCloudSync,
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

const ONBOARDING_OPTIONS: Array<{
  id: SyncOnboardingChoice;
  title: string;
  description: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'upload_local',
    title: 'رفع بيانات هذا الجهاز إلى حسابي السحابي',
    description: 'يرفع الأدوية والتصنيفات والصور الموجودة حالياً على هذا الجهاز إلى مساحة حساب Google الخاصة بك.',
    icon: <CloudUpload className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />,
  },
  {
    id: 'download_cloud',
    title: 'تنزيل بيانات حسابي السحابية إلى هذا الجهاز',
    description: 'يسحب البيانات المحفوظة في حساب Google الخاص بك إلى هذا الجهاز (مع اختيار الدمج أو الاستبدال).',
    icon: <CloudDownload className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />,
  },
  {
    id: 'merge_both',
    title: 'دمج بيانات الجهاز مع بيانات حسابي السحابية',
    description: 'يدمج السجلات الجديدة من الطرفين ويعرض أي تعارضات لمراجعتك قبل استبدال أي بيانات.',
    icon: <GitMerge className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />,
  },
  {
    id: 'start_empty',
    title: 'البدء بقاعدة محلية فارغة',
    description: 'يربط الحساب للمزامنة المستقبلية دون رفع أو دمج بيانات الزائر أو القاعدة القديمة.',
    icon: <HardDrive className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0 mt-0.5" />,
  },
];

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
  const [localAuthFeedback, setLocalAuthFeedback] = useState<string | null>(null);
  const [localAuthFeedbackCode, setLocalAuthFeedbackCode] = useState<string | null>(null);
  const [liveAuthUser, setLiveAuthUser] = useState<{
    uid: string;
    email: string | null;
    emailVerified: boolean;
  } | null>(() => {
    const u = auth.currentUser;
    return u ? { uid: u.uid, email: resolveAuthUserEmail(u), emailVerified: Boolean(u.emailVerified) } : null;
  });
  const [authChecked, setAuthChecked] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  // Explicit 4-option onboarding wizard state
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [selectedChoice, setSelectedChoice] = useState<SyncOnboardingChoice>('merge_both');
  const [replaceLocalOnDownload, setReplaceLocalOnDownload] = useState(false);
  const [confirmOnboarding, setConfirmOnboarding] = useState(false);
  const [exportingSafetyBackup, setExportingSafetyBackup] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  const effectiveIsAuthenticated = authChecked
    ? Boolean(liveAuthUser)
    : Boolean(liveAuthUser || stats.isAuthenticated);
  const effectiveUserUid = authChecked
    ? liveAuthUser?.uid || null
    : liveAuthUser?.uid || stats.userUid || null;
  const effectiveUserEmail = authChecked
    ? liveAuthUser?.email || null
    : liveAuthUser?.email || stats.userEmail || null;
  const effectiveEmailVerified = authChecked
    ? Boolean(liveAuthUser?.emailVerified)
    : Boolean(liveAuthUser ? liveAuthUser.emailVerified : stats.emailVerified);

  const syncEnabled = Boolean(stats.syncEnabled);
  const syncPaused = Boolean(stats.syncPaused);
  const accountMismatch = Boolean(
    stats.accountMismatch ||
      (syncEnabled && stats.linkedUid && effectiveUserUid && stats.linkedUid !== effectiveUserUid)
  );
  const syncActiveForUser = syncEnabled && !syncPaused && !accountMismatch && effectiveIsAuthenticated;

  useEffect(() => {
    if (!open) return;
    initCloudSync();
    const unsubAuth = onAuthStateChanged(auth, (user) => {
      setAuthChecked(true);
      setLiveAuthUser(
        user
          ? {
              uid: user.uid,
              email: resolveAuthUserEmail(user),
              emailVerified: Boolean(user.emailVerified),
            }
          : null
      );
    });
    return () => {
      unsubAuth();
    };
  }, [open]);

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
    if (!open) {
      setActionError(null);
      setActionSuccess(null);
      setConfirmDisconnect(false);
      setConfirmOnboarding(false);
    }
  }, [open]);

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

  const isBusy = busyAction || checkingPermissions || stats.state === 'syncing';
  const displayedAuthError = localAuthFeedback || stats.authError || null;

  const stateBanner = (() => {
    if (accountMismatch) {
      return {
        classes:
          'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200',
        icon: <ShieldAlert className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />,
        title: 'حساب Google مختلف عن الحساب المرتبط بهذا الجهاز',
        subtitle: `هذا الجهاز مرتبط مسبقاً بحساب (${stats.linkedEmail || stats.linkedUid}). تم إيقاف المزامنة تلقائياً لحماية البيانات من الاختلاط. يمكنك تسجيل الخروج والعودة للحساب السابق أو فصل الجهاز أولاً.`,
      };
    }
    if (!syncEnabled) {
      return {
        classes:
          'bg-slate-50 dark:bg-slate-800/70 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100',
        icon: <HardDrive className="w-5 h-5 text-slate-600 dark:text-slate-300 shrink-0" />,
        title: 'وضع التخزين المحلي المستقل (الوضع الافتراضي)',
        subtitle:
          'جميع بيانات الأدوية والتصنيفات والصور محفوظة محلياً داخل هذا الجهاز فقط. تسجيل الدخول بحساب Google وحده لا يفعّل المزامنة إلا إذا اخترت «تفعيل المزامنة» ووافقت على طريقة التعامل مع البيانات.',
      };
    }
    if (syncPaused) {
      return {
        classes:
          'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200',
        icon: <Pause className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />,
        title: 'المزامنة السحابية متوقفة مؤقتاً',
        subtitle:
          'تم إيقاف الرفع والتنزيل ومؤقتات المزامنة بأمان. جميع البيانات المحلية والسحابية محفوظة دون حذف، ويمكنك الاستئناف في أي وقت.',
      };
    }
    switch (stats.state) {
      case 'synced':
        return {
          classes:
            'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200',
          icon: <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />,
          title: 'تمت المزامنة بالكامل',
          subtitle: 'بيانات هذا الجهاز متطابقة مع مساحة حساب Google الخاص بك فقط.',
        };
      case 'syncing':
        return {
          classes:
            'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200',
          icon: <RefreshCw className="w-5 h-5 text-sky-600 dark:text-sky-400 animate-spin shrink-0" />,
          title: 'جاري المزامنة السحابية...',
          subtitle: 'يتم الآن التحقق من الهوية ورفع التعديلات المحلية واستقبال التحديثات لحسابك فقط.',
        };
      case 'error':
        return {
          classes:
            'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200',
          icon: <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />,
          title: 'تنبيه في المزامنة',
          subtitle:
            stats.richImageSyncError ||
            stats.lastError ||
            'حدث خطأ مؤقت أثناء المزامنة. جميع التعديلات محفوظة بأمان محلياً في جهازك.',
        };
      case 'pending':
      default:
        return {
          classes:
            'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200',
          icon: effectiveIsAuthenticated ? (
            <CloudUpload className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
          ) : (
            <CloudOff className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
          ),
          title: !effectiveIsAuthenticated
            ? 'المزامنة بانتظار تسجيل الدخول'
            : !effectiveEmailVerified
              ? 'البريد الإلكتروني بانتظار التوثيق'
              : stats.conflictsCount > 0
                ? `يوجد ${stats.conflictsCount} تعارض يتطلب قرارك`
                : !stats.isOnline
                  ? 'تعديلات محفوظة محلياً بانتظار الإنترنت'
                  : 'المزامنة مفعّلة وجاهزة',
          subtitle: !effectiveIsAuthenticated
            ? 'سجّل الدخول بحساب Google المرتبط بهذا الجهاز لاستئناف المزامنة.'
            : !effectiveEmailVerified
              ? 'يرجى توثيق البريد الإلكتروني عبر الرابط المرسل إليه لتفعيل قواعد الحماية السحابية.'
              : stats.conflictsCount > 0
                ? 'اختر النسخة المعتمدة أدناه لإتمام المزامنة بأمان دون فقدان أي بيانات.'
                : 'كل التغييرات محفوظة محلياً وتُزامن مع حسابك فقط عند توفر الاتصال.',
        };
    }
  })();

  const handleSignIn = async (preferRedirect = false) => {
    if (busyAction) return;
    setBusyAction(true);
    setLocalAuthFeedback(null);
    setLocalAuthFeedbackCode(null);
    setActionError(null);
    setActionSuccess(null);
    setVerificationFeedback(null);
    try {
      const res = await signInWithGoogleForSync({ preferRedirect });
      if (res.redirected) {
        setActionSuccess('جاري التحويل إلى صفحة اختيار حساب Google...');
        return;
      }
      if (!res.ok) {
        setLocalAuthFeedback(res.error || 'تعذر تسجيل الدخول بحساب Google.');
        setLocalAuthFeedbackCode(res.code || null);
      } else if (!res.uid || !auth.currentUser || auth.currentUser.uid !== res.uid) {
        setLocalAuthFeedback(
          'لم يتم تأكيد جلسة مستخدم فعّالة في Firebase Authentication. يرجى إعادة المحاولة أو استخدام طريقة تسجيل الدخول عبر المتصفح مباشرة.'
        );
        setLocalAuthFeedbackCode('auth/session-unconfirmed');
      } else {
        setLiveAuthUser({
          uid: res.uid,
          email: res.email || resolveAuthUserEmail(auth.currentUser),
          emailVerified: Boolean(auth.currentUser.emailVerified),
        });
        setActionSuccess(
          'تم تسجيل الدخول بنجاح وتأكيد الحساب في Firebase Authentication. لم يتم تفعيل المزامنة تلقائياً — اختر الإجراء المناسب أدناه.'
        );
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleSignOut = async () => {
    if (busyAction) return;
    setBusyAction(true);
    setActionError(null);
    setActionSuccess(null);
    setLocalAuthFeedback(null);
    setLocalAuthFeedbackCode(null);
    setShowOnboarding(false);
    try {
      await signOutCloudSync();
      setLiveAuthUser(null);
      setActionSuccess('تم تسجيل الخروج مع الاحتفاظ بجميع البيانات المحلية على هذا الجهاز.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleManualSync = async () => {
    if (isBusy) return;
    setBusyAction(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      await triggerManualSync();
      const latestConflicts = await getSyncConflictsList();
      setConflicts(latestConflicts);
    } finally {
      setBusyAction(false);
    }
  };

  const handlePauseSync = async () => {
    if (busyAction) return;
    setBusyAction(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      await pauseCloudSync();
      setActionSuccess('تم إيقاف المزامنة مؤقتاً وإلغاء جميع المؤقتات دون حذف أي بيانات.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleResumeSync = async () => {
    if (busyAction) return;
    setBusyAction(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      await resumeCloudSync();
      setActionSuccess('تم استئناف المزامنة لحسابك المرتبط.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'تعذر استئناف المزامنة.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleDisconnectDevice = async () => {
    if (busyAction) return;
    setBusyAction(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      await disconnectCloudSyncDevice();
      setConfirmDisconnect(false);
      setShowOnboarding(false);
      setActionSuccess('تم فصل هذا الجهاز عن الحساب. جميع بياناتك المحلية والسحابية بقيت محفوظة دون حذف.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleExportSafetyBackup = async () => {
    if (exportingSafetyBackup) return;
    setExportingSafetyBackup(true);
    setActionError(null);
    try {
      const { exportDatabaseBackup, downloadJsonBackup } = await import('../db/backup');
      const backup = await exportDatabaseBackup();
      downloadJsonBackup(backup);
      setActionSuccess('تم تنزيل نسخة احتياطية JSON آمنة من بيانات هذا الجهاز قبل التفعيل.');
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'تعذر تنزيل النسخة الاحتياطية الحالية.'
      );
    } finally {
      setExportingSafetyBackup(false);
    }
  };

  const handleConfirmOnboarding = async () => {
    if (busyAction || !confirmOnboarding) return;
    setBusyAction(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const res = await completeSyncOnboarding(selectedChoice, {
        replaceLocalOnDownload,
      });
      if (!res.ok) {
        setActionError(res.error || 'تعذر تفعيل المزامنة بالخيار المحدد.');
      } else {
        setShowOnboarding(false);
        setConfirmOnboarding(false);
        setReplaceLocalOnDownload(false);
        setActionSuccess(
          selectedChoice === 'start_empty'
            ? 'تم ربط الحساب للبدء بقاعدة محلية فارغة دون نقل أو دمج البيانات القديمة.'
            : 'تم تفعيل المزامنة الاختيارية وربط هذا الجهاز بحسابك بنجاح.'
        );
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'حدث خطأ أثناء تفعيل المزامنة.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRunDiagnostics = async () => {
    if (isBusy) return;
    setCheckingPermissions(true);
    setVerificationFeedback(null);
    try {
      await runPreSyncDiagnostics(true);
    } finally {
      setCheckingPermissions(false);
    }
  };

  const handleResendVerification = async () => {
    if (busyAction) return;
    setBusyAction(true);
    setVerificationFeedback(null);
    try {
      const res = await resendVerificationEmail();
      if (res.alreadyVerified) {
        setVerificationFeedback('تم تأكيد توثيق البريد الإلكتروني بنجاح.');
      } else if (res.sent) {
        setVerificationFeedback(
          `تم إرسال رسالة التوثيق إلى ${res.email || 'بريدك الإلكتروني'}. افتح الرابط ثم اضغط "تحقق الآن".`
        );
      } else if (res.error) {
        setVerificationFeedback(res.error);
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleVerifyNow = async () => {
    if (busyAction) return;
    setBusyAction(true);
    setVerificationFeedback(null);
    try {
      await verifyEmailAndRetrySync();
      setVerificationFeedback('تم تحديث حالة توثيق البريد الإلكتروني.');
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

  const showOnboardingCard =
    effectiveIsAuthenticated &&
    !accountMismatch &&
    (showOnboarding || (stats.needsOnboarding && syncEnabled));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="التخزين المحلي والمزامنة الاختيارية"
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
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                syncActiveForUser
                  ? 'bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {syncActiveForUser ? <Cloud className="w-5 h-5" /> : <HardDrive className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                التخزين المحلي والمزامنة الاختيارية
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                كل صيدلي وجهاز مستقل تماماً — المزامنة عبر Google اختيارية وبموافقتك فقط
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
        <div className="p-5 space-y-4 overflow-y-auto overscroll-contain flex-1">
          {/* Status Banner */}
          <div className={`p-4 rounded-xl border flex items-start gap-3 ${stateBanner.classes}`}>
            {stateBanner.icon}
            <div className="space-y-1.5 min-w-0 flex-1">
              <div className="text-sm font-bold">{stateBanner.title}</div>
              <p className="text-xs leading-relaxed opacity-90 break-words">{stateBanner.subtitle}</p>
              {stats.state === 'error' && (stats.lastErrorCode || stats.lastErrorPath) && syncActiveForUser && (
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
                    عرض حالة قاعدة البيانات في Firebase
                  </a>
                  <a
                    href={FIRESTORE_PRICING_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 font-semibold hover:bg-rose-100/60 dark:hover:bg-rose-900/40"
                  >
                    حدود الخطة المجانية
                  </a>
                </div>
              )}
            </div>
          </div>

          {actionError && (
            <div className="p-3 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200 leading-relaxed">
              {actionError}
            </div>
          )}

          {actionSuccess && (
            <div className="p-3 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-800 dark:text-emerald-200 leading-relaxed">
              {actionSuccess}
            </div>
          )}

          {/* Account & Device Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400 font-medium">حساب Google</span>
                {effectiveIsAuthenticated ? (
                  effectiveEmailVerified ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>مسجّل وموثّق</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 font-semibold">
                      <ShieldAlert className="w-3.5 h-3.5" />
                      <span>غير موثّق</span>
                    </span>
                  )
                ) : (
                  <span className="text-slate-600 dark:text-slate-400 font-semibold">غير مسجل</span>
                )}
              </div>

              {effectiveIsAuthenticated ? (
                <div className="space-y-2">
                  <div
                    className="text-xs font-mono font-semibold text-slate-800 dark:text-slate-200 truncate"
                    dir="ltr"
                  >
                    {effectiveUserEmail || 'حساب مسجّل (لم يُعد Google البريد الإلكتروني)'}
                  </div>
                  {effectiveUserUid && (
                    <div
                      className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate"
                      dir="ltr"
                      title={effectiveUserUid}
                    >
                      UID: {effectiveUserUid}
                    </div>
                  )}
                  {!effectiveEmailVerified && (
                    <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 space-y-2">
                      <p className="text-[11px] text-rose-700 dark:text-rose-300 leading-relaxed">
                        البريد الإلكتروني غير موثق في Firebase Auth. يلزم التوثيق قبل تفعيل المزامنة السحابية.
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleResendVerification}
                          disabled={busyAction}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold disabled:opacity-50"
                        >
                          <MailCheck className="w-3.5 h-3.5" />
                          <span>إعادة إرسال التوثيق</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleVerifyNow}
                          disabled={busyAction}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-200 text-[11px] font-semibold hover:bg-rose-100/60 dark:hover:bg-rose-900/40 disabled:opacity-50"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>تحقق الآن</span>
                        </button>
                      </div>
                      {verificationFeedback && (
                        <p className="text-[11px] text-slate-700 dark:text-slate-200">
                          {verificationFeedback}
                        </p>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={handleSignOut}
                    disabled={busyAction}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-rose-700 dark:text-rose-400 hover:underline disabled:opacity-50"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>تسجيل الخروج (مع حفظ البيانات المحلية)</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => handleSignIn(false)}
                    disabled={busyAction}
                    className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {busyAction ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <LogIn className="w-4 h-4" />
                    )}
                    <span>
                      {stats.redirectInProgress
                        ? 'جاري التحويل إلى Google...'
                        : 'تسجيل الدخول بحساب Google'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSignIn(true)}
                    disabled={busyAction}
                    className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold disabled:opacity-50"
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>الدخول عبر إعادة التوجيه (مناسب للجوال / PWA)</span>
                  </button>

                  {displayedAuthError && (
                    <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-[11px] text-rose-800 dark:text-rose-200 leading-relaxed space-y-1">
                      <div>{displayedAuthError}</div>
                      {(localAuthFeedbackCode || stats.authErrorCode) && (
                        <div className="font-mono text-[10px] opacity-80" dir="ltr">
                          {localAuthFeedbackCode || stats.authErrorCode}
                        </div>
                      )}
                    </div>
                  )}
                </div>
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
                <strong>هذا الجهاز:</strong> {stats.deviceLabel || 'المتصفح الحالي'}
              </div>
              {stats.deviceId && (
                <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate" dir="ltr">
                  ID: {stats.deviceId}
                </div>
              )}
              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                <strong>آخر مزامنة:</strong>{' '}
                {stats.lastSyncAt
                  ? new Date(stats.lastSyncAt).toLocaleString('ar-EG')
                  : syncEnabled
                    ? 'لم تكتمل بعد'
                    : 'غير مفعّلة (تخزين محلي فقط)'}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                عرض قائمة الأجهزة الأخرى المرتبطة بالحساب يتطلب تخزين سجل أجهزة سحابي إضافي (غير مفعّل حالياً التزاماً بأقل تعديل على قواعد الأمان).
              </div>
            </div>
          </div>

          {/* Sync Control Bar */}
          {!syncEnabled && effectiveIsAuthenticated && !accountMismatch && (
            <div className="p-3.5 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-sky-900 dark:text-sky-100 leading-relaxed">
                <strong className="block mb-0.5">أنت مسجّل الدخول، لكن المزامنة غير مفعّلة.</strong>
                بياناتك لا تزال محلية داخل هذا الجهاز فقط. اضغط «تفعيل المزامنة» لاختيار طريقة ربط البيانات.
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowOnboarding(true);
                  setConfirmOnboarding(false);
                }}
                disabled={busyAction}
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold shrink-0 disabled:opacity-50"
              >
                تفعيل المزامنة
              </button>
            </div>
          )}

          {syncEnabled && (
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40 flex flex-wrap items-center gap-2">
              {!syncPaused && !accountMismatch ? (
                <button
                  type="button"
                  onClick={handlePauseSync}
                  disabled={busyAction}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 text-xs font-semibold hover:bg-amber-100 dark:hover:bg-amber-900/50 disabled:opacity-50"
                >
                  <Pause className="w-3.5 h-3.5" />
                  <span>إيقاف المزامنة مؤقتاً</span>
                </button>
              ) : (
                !accountMismatch && (
                  <button
                    type="button"
                    onClick={handleResumeSync}
                    disabled={busyAction || !effectiveIsAuthenticated}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>استئناف المزامنة</span>
                  </button>
                )
              )}

              {!confirmDisconnect ? (
                <button
                  type="button"
                  onClick={() => setConfirmDisconnect(true)}
                  disabled={busyAction}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>فصل هذا الجهاز عن الحساب</span>
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3 py-1.5 rounded-lg text-[11px] text-rose-800 dark:text-rose-200">
                  <span>تأكيد الفصل؟ (لن تُحذف أي بيانات محلية أو سحابية)</span>
                  <button
                    type="button"
                    onClick={handleDisconnectDevice}
                    disabled={busyAction}
                    className="px-2.5 py-1 rounded bg-rose-600 text-white font-semibold hover:bg-rose-700"
                  >
                    نعم، افصل
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDisconnect(false)}
                    className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700"
                  >
                    إلغاء
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 4-Option Explicit Onboarding Wizard */}
          {showOnboardingCard && (
            <div className="p-4 rounded-xl border-2 border-sky-300 dark:border-sky-700 bg-sky-50/40 dark:bg-sky-950/20 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  اختر طريقة التعامل مع البيانات قبل تفعيل المزامنة
                </h3>
                <button
                  type="button"
                  onClick={() => setShowOnboarding(false)}
                  className="text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  إلغاء
                </button>
              </div>

              <div className="space-y-2">
                {ONBOARDING_OPTIONS.map((opt) => (
                  <label
                    key={opt.id}
                    className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                      selectedChoice === opt.id
                        ? 'border-sky-500 bg-white dark:bg-slate-900'
                        : 'border-slate-200 dark:border-slate-700 bg-white/60 dark:bg-slate-900/50 hover:bg-white dark:hover:bg-slate-900'
                    }`}
                  >
                    <input
                      type="radio"
                      name="syncOnboardingChoice"
                      checked={selectedChoice === opt.id}
                      onChange={() => {
                        setSelectedChoice(opt.id);
                        setConfirmOnboarding(false);
                      }}
                      className="mt-1 accent-sky-600"
                    />
                    {opt.icon}
                    <div className="space-y-0.5 text-xs">
                      <div className="font-bold text-slate-900 dark:text-white">{opt.title}</div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                        {opt.description}
                      </div>
                    </div>
                  </label>
                ))}
              </div>

              {selectedChoice === 'download_cloud' && (
                <label className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={replaceLocalOnDownload}
                    onChange={(e) => setReplaceLocalOnDownload(e.target.checked)}
                    className="mt-0.5 accent-amber-600"
                  />
                  <span>
                    استبدال البيانات المحلية الموجودة على هذا الجهاز ببيانات السحابة (عند تركه غير محدد سيتم دمجها دون حذف المحلي).
                  </span>
                </label>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleExportSafetyBackup}
                  disabled={exportingSafetyBackup}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {exportingSafetyBackup
                      ? 'جاري تجهيز النسخة...'
                      : 'تنزيل نسخة احتياطية JSON قبل البدء'}
                  </span>
                </button>
              </div>

              <label className="flex items-start gap-2 text-xs text-slate-800 dark:text-slate-200 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={confirmOnboarding}
                  onChange={(e) => setConfirmOnboarding(e.target.checked)}
                  className="mt-0.5 accent-sky-600"
                />
                <span>
                  أوافق صراحةً على تنفيذ هذا الخيار وربط هذا الجهاز بمساحة حساب ({effectiveUserEmail || effectiveUserUid}) السحابية فقط.
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleConfirmOnboarding}
                  disabled={!confirmOnboarding || busyAction}
                  className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {busyAction ? 'جاري التفعيل...' : 'تأكيد وتفعيل المزامنة'}
                </button>
              </div>
            </div>
          )}

          {/* Visible Rich Image Sync Warning (never silent!) */}
          {stats.richImageSyncError && syncActiveForUser && (
            <div className="p-3 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <ImageIcon className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span>{stats.richImageSyncError}</span>
            </div>
          )}

          {syncActiveForUser && (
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
                    disabled={isBusy || !effectiveIsAuthenticated}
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
                    يتم التحقق تلقائياً من هوية الحساب وملكية قاعدة البيانات وصلاحيات القراءة والكتابة قبل كل مزامنة.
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
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">صور متزامنة</div>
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

          {syncActiveForUser ? (
            <button
              type="button"
              onClick={handleManualSync}
              disabled={isBusy}
              className="flex items-center gap-2 px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${isBusy ? 'animate-spin' : ''}`} />
              <span>
                {isBusy
                  ? 'جاري المزامنة...'
                  : stats.state === 'error'
                    ? 'إعادة المحاولة الآن'
                    : 'مزامنة الآن'}
              </span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              <HardDrive className="w-3.5 h-3.5" />
              <span>{syncPaused ? 'المزامنة متوقفة مؤقتاً' : 'وضع التخزين المحلي المستقل'}</span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

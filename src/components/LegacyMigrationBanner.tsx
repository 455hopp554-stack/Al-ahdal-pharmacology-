import React, { useState } from 'react';
import { Database, Download, ShieldAlert, X } from 'lucide-react';
import {
  migrateLegacyDataToAccount,
  skipLegacyMigrationForAccount,
  type LegacyInspectionResult,
} from '../utils/legacyMigration';

interface LegacyMigrationBannerProps {
  targetUid: string;
  userEmail: string | null;
  inspection: LegacyInspectionResult;
  onDismiss: () => void;
  onMigrated: () => Promise<void>;
}

function triggerJsonDownload(jsonContent: string, fileName: string): void {
  try {
    const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch {
    // Legacy DB remains intact even if browser blocks automatic download
  }
}

export const LegacyMigrationBanner: React.FC<LegacyMigrationBannerProps> = ({
  targetUid,
  userEmail,
  inspection,
  onDismiss,
  onMigrated,
}) => {
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleApproveMigration = async () => {
    setBusy(true);
    setErrorMsg(null);
    const result = await migrateLegacyDataToAccount(targetUid, {
      onPreMigrationBackupReady: triggerJsonDownload,
    });
    setBusy(false);

    if (!result.ok) {
      setErrorMsg(result.error || 'تعذر إكمال الترحيل. بقيت البيانات القديمة محفوظة بالكامل.');
      return;
    }

    setSuccessMsg(
      `تم ترحيل البيانات بنجاح (${result.verifiedCounts.drugs} دواء، ${result.verifiedCounts.categories} تصنيف، ${result.verifiedCounts.richImages} صورة أصلية) مع الاحتفاظ بقاعدة البيانات القديمة والنسخة الاحتياطية.`
    );
    await onMigrated();
    setTimeout(() => {
      onDismiss();
    }, 3000);
  };

  const handleSkip = () => {
    skipLegacyMigrationForAccount(targetUid);
    onDismiss();
  };

  return (
    <div
      dir="rtl"
      className="mb-4 rounded-2xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-4 text-slate-900 dark:text-slate-100 shadow-sm"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 rounded-xl bg-amber-100 dark:bg-amber-900/60 p-2 text-amber-700 dark:text-amber-300 shrink-0">
            <Database className="w-5 h-5" />
          </div>
          <div className="space-y-1.5 text-xs sm:text-sm">
            <div className="font-bold text-amber-900 dark:text-amber-200">
              تم العثور على بيانات محلية قديمة على هذا الجهاز
            </div>
            <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
              توجد قاعدة بيانات قديمة تحتوي على{' '}
              <strong>{inspection.drugCount}</strong> دواء،{' '}
              <strong>{inspection.categoryCount}</strong> تصنيف، و
              <strong>{inspection.richImageCount}</strong> صورة أصلية.
              لحماية خصوصيتك، لن يتم نقل أي سجل تلقائياً إلى الحساب{' '}
              <strong className="font-mono text-xs">{userEmail || targetUid}</strong> دون موافقتك الصريحة.
              عند الترحيل سيتم تنزيل نسخة احتياطية كاملة وإبقاء قاعدة البيانات القديمة محفوظة دون حذف.
            </p>
            {inspection.detectedOwnerUid && (
              <div className="flex items-center gap-1.5 text-[11px] text-amber-800 dark:text-amber-300">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                <span>المالك المكتشف للبيانات القديمة: {inspection.detectedOwnerUid}</span>
              </div>
            )}
            {errorMsg && (
              <div className="rounded-lg bg-rose-100 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">
                {errorMsg}
              </div>
            )}
            {successMsg && (
              <div className="rounded-lg bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
                {successMsg}
              </div>
            )}
            {!successMsg && (
              <div className="flex flex-wrap items-center gap-2 pt-1.5">
                <button
                  type="button"
                  onClick={handleApproveMigration}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {busy
                      ? 'جاري النسخ الاحتياطي والترحيل الآمن...'
                      : 'نعم، رحّل البيانات القديمة مع نسخة احتياطية'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleSkip}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  البدء بمساحة مستقلة (إبقاء القديمة محفوظة)
                </button>
              </div>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          disabled={busy}
          aria-label="إغلاق التنبيه مؤقتاً"
          className="rounded-lg p-1 text-slate-500 hover:bg-amber-100 dark:hover:bg-amber-900/40"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

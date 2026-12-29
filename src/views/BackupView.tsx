import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  HardDrive,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import type { Category, DrugFull } from '../types/pharmacology';
import { clearAllDatabase, mergeAndCleanupDuplicateDrugs } from '../db/database';
import { useConfirmDelete } from '../components/DoubleConfirmDeleteProvider';
import {
  downloadJsonBackup,
  exportDatabaseBackup,
  exportDrugsCsv,
  previewBackupMerge,
  restoreDatabaseBackup,
  validateBackupFile,
  type BackupMergePreview,
  type PharmacologyBackupFile,
} from '../db/backup';
import { getAntidotesCount, subscribeAntidotesChange } from '../db/antidotesDb';
import { findExistingDuplicateDrugGroups } from '../utils/drugDeduplication';
import {
  exportPreMigrationBackupJson,
  getEnglishMigrationStatus,
  rollbackEnglishAutoCapMigration,
  runEnglishAutoCapMigrationIfNeeded,
  type EnglishMigrationMetaState,
} from '../utils/englishMigration';
import { auth } from '../firebase/firebaseApp';
import { getActiveStorageScope } from '../utils/storageScope';

interface BackupViewProps {
  categories: Category[];
  drugs: DrugFull[];
  onDataChanged: () => Promise<void>;
}

export const BackupView: React.FC<BackupViewProps> = ({
  categories,
  drugs,
  onDataChanged,
}) => {
  const { requestDelete } = useConfirmDelete();
  const [storageInfo, setStorageInfo] = useState<{ usageMB: string; quotaMB: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [pendingBackup, setPendingBackup] = useState<PharmacologyBackupFile | null>(null);
  const [mergePreview, setMergePreview] = useState<BackupMergePreview | null>(null);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');
  const [confirmCrossAccountTransfer, setConfirmCrossAccountTransfer] = useState(false);
  const [confirmReplaceOverwrite, setConfirmReplaceOverwrite] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [cleaningDuplicates, setCleaningDuplicates] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [antidotesCount, setAntidotesCount] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetChecked, setResetChecked] = useState(false);
  const [englishMigrationState, setEnglishMigrationState] = useState<{
    meta: EnglishMigrationMetaState | null;
    hasBackup: boolean;
    backupModifiedCount: number;
    backupCreatedAt: string | null;
  }>({ meta: null, hasBackup: false, backupModifiedCount: 0, backupCreatedAt: null });
  const [migrationBusy, setMigrationBusy] = useState(false);

  const duplicateGroups = useMemo(() => findExistingDuplicateDrugGroups(drugs), [drugs]);

  useEffect(() => {
    void getEnglishMigrationStatus()
      .then((res) => {
        setEnglishMigrationState({
          meta: res.meta,
          hasBackup: Boolean(res.backupSummary),
          backupModifiedCount: res.backupSummary?.totalModifiedRecords || 0,
          backupCreatedAt: res.backupSummary?.createdAt || null,
        });
      })
      .catch(() => {});
  }, [drugs]);

  useEffect(() => {
    if (navigator.storage?.estimate) {
      navigator.storage
        .estimate()
        .then((est) => {
          const usage = ((est.usage || 0) / (1024 * 1024)).toFixed(2);
          const quota = ((est.quota || 0) / (1024 * 1024)).toFixed(0);
          setStorageInfo({ usageMB: usage, quotaMB: quota });
        })
        .catch(() => {});
    }
  }, [drugs]);

  useEffect(() => {
    let active = true;
    const loadCount = () => {
      void getAntidotesCount()
        .then((c) => {
          if (active) setAntidotesCount(c);
        })
        .catch(() => {});
    };
    loadCount();
    const unsub = subscribeAntidotesChange(loadCount);
    return () => {
      active = false;
      unsub();
    };
  }, [drugs]);

  const totalImages = drugs.reduce((sum, d) => sum + d.images.length, 0);

  const handleExportJson = async () => {
    setExporting(true);
    setStatusMsg(null);
    try {
      const currentUser = auth?.currentUser;
      const backup = await exportDatabaseBackup({
        uid: currentUser?.uid || null,
        email: currentUser?.email || null,
      });
      const exportedAntidotes = backup.data.antidotes?.length ?? 0;
      const exportedAntidoteImages = backup.data.antidoteSourceImages?.length ?? 0;
      if (exportedAntidotes !== (backup.counts.antidotes ?? 0)) {
        throw new Error('فشل التحقق من عدد الترياقات داخل ملف النسخة الاحتياطية قبل التنزيل.');
      }
      downloadJsonBackup(backup);
      setStatusMsg({
        type: 'success',
        text: `تم تصدير النسخة الاحتياطية الكاملة بنجاح (${backup.counts.drugs} دواء، ${backup.counts.drugImages} صورة، ${backup.counts.richImages || 0} صورة أصلية داخل المحرر، ${exportedAntidotes} ترياق${exportedAntidoteImages ? ` و${exportedAntidoteImages} صورة مصدر للترياقات` : ''}).`,
      });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text:
          err instanceof Error && err.message
            ? err.message
            : 'حدث خطأ أثناء تصدير النسخة الاحتياطية.',
      });
    } finally {
      setExporting(false);
    }
  };

  const handleSelectBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStatusMsg(null);
    setMergePreview(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!validateBackupFile(parsed)) {
        setStatusMsg({
          type: 'error',
          text: 'ملف النسخة الاحتياطية غير صالح أو لا يطابق صيغة موسوعة Pharmacology.',
        });
        return;
      }
      setPendingBackup(parsed);
      try {
        const preview = await previewBackupMerge(parsed);
        setMergePreview(preview);
      } catch {
        setMergePreview(null);
      }
    } catch {
      setStatusMsg({
        type: 'error',
        text: 'تعذر قراءة ملف JSON. تأكد من سلامة الملف المختار.',
      });
    }
  };

  const activeScope = getActiveStorageScope();
  const currentUid = auth?.currentUser?.uid || (activeScope !== 'guest' ? activeScope : null);
  const backupOwnerUid = pendingBackup?.owner?.uid || null;
  const isCrossAccountBackup = Boolean(
    backupOwnerUid && currentUid && backupOwnerUid !== currentUid
  );

  const handleConfirmRestore = async () => {
    if (!pendingBackup) return;
    if (isCrossAccountBackup && !confirmCrossAccountTransfer) {
      setStatusMsg({
        type: 'error',
        text: 'يرجى تأكيد الموافقة على نقل البيانات من حساب آخر إلى الحساب الحالي قبل المتابعة.',
      });
      return;
    }
    if (restoreMode === 'replace' && drugs.length + categories.length > 0 && !confirmReplaceOverwrite) {
      setStatusMsg({
        type: 'error',
        text: 'يرجى تأكيد الموافقة على استبدال البيانات الحالية الموجودة على هذا الجهاز قبل المتابعة.',
      });
      return;
    }
    setRestoring(true);
    setStatusMsg(null);
    try {
      const report = await restoreDatabaseBackup(pendingBackup, restoreMode, {
        allowCrossAccountTransfer: confirmCrossAccountTransfer,
        currentUid,
      });
      await onDataChanged();
      const antidoteSummary =
        (report.expectedAntidotes || 0) > 0 || (report.restoredAntidotes || 0) > 0
          ? `، والترياقات: ${report.restoredAntidotes || 0} مستعاد${
              report.skippedAntidotes ? ` و${report.skippedAntidotes} مكرر/متخطى` : ''
            } من أصل ${report.expectedAntidotes || 0}${
              report.restoredAntidoteSourceImages
                ? ` (${report.restoredAntidoteSourceImages} صورة مصدر)`
                : ''
            }`
          : '';
      const baseText =
        restoreMode === 'replace'
          ? `تمت استعادة النسخة الاحتياطية واستبدال قاعدة البيانات دون تكرار (${report.restoredDrugs} دواء، ${report.restoredCategories} تصنيف، ${report.restoredImages} صورة، ${report.restoredRichImages} صورة أصلية${antidoteSummary}).`
          : `تمت الاستعادة والدمج دون تكرار: أُضيف ${report.restoredDrugs} دواء جديد و${report.restoredCategories} تصنيف و${report.restoredImages} صورة و${report.restoredRichImages} صورة أصلية، وتم تخطي ${report.skippedDrugs} دواء و${report.skippedCategories} تصنيف مسجلين مسبقاً${antidoteSummary}.`;
      setStatusMsg({
        type: report.antidotesWarning ? 'warning' : 'success',
        text: report.antidotesWarning ? `${baseText} — ${report.antidotesWarning}` : baseText,
      });
      setPendingBackup(null);
      setMergePreview(null);
      setConfirmCrossAccountTransfer(false);
      setConfirmReplaceOverwrite(false);
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text:
          err instanceof Error && err.message
            ? err.message
            : 'حدث خطأ أثناء استعادة البيانات.',
      });
    } finally {
      setRestoring(false);
    }
  };

  const handleCleanupExistingDuplicates = async () => {
    if (duplicateGroups.length === 0 || cleaningDuplicates) return;
    const totalDuplicateRecords = duplicateGroups.reduce((sum, g) => sum + g.duplicates.length, 0);
    await requestDelete({
      itemName: `دمج وإزالة ${totalDuplicateRecords} سجل دواء مكرر`,
      itemType: 'دمج وتنظيف سجلات الأدوية المكررة',
      recoverable: false,
      impactNote:
        'سيتم دمج الصور والبيانات في السجل الأساسي لكل مجموعة ثم إزالة السجلات المكررة الزائدة فقط.',
      bulkSummary: {
        count: totalDuplicateRecords,
        items: duplicateGroups.map(
          (g) => `${g.primary.brandName || g.primary.genericName || 'دواء'} (${g.duplicates.length} مكرر)`
        ),
      },
      finalConfirmLabel: 'تأكيد الدمج والإزالة',
      onConfirm: async () => {
        setCleaningDuplicates(true);
        setStatusMsg(null);
        try {
          const result = await mergeAndCleanupDuplicateDrugs(
            duplicateGroups.map((g) => ({
              primaryId: g.primary.id,
              duplicateIds: g.duplicates.map((d) => d.id),
              displayName: g.primary.brandName || g.primary.genericName || 'دواء',
            }))
          );
          await onDataChanged();
          setStatusMsg({
            type: 'success',
            text: `تم دمج ${result.mergedGroups} مجموعة أدوية مكررة وإزالة ${result.removedDrugs} سجل مكرر مع الاحتفاظ بجميع الصور والبيانات.`,
          });
        } catch (err) {
          const msg =
            err instanceof Error && err.message
              ? err.message
              : 'حدث خطأ أثناء دمج الأدوية المكررة.';
          setStatusMsg({
            type: 'error',
            text: msg,
          });
          throw new Error(msg);
        } finally {
          setCleaningDuplicates(false);
        }
      },
    });
  };

  const handleResetDatabase = async () => {
    if (!resetChecked) return;
    await requestDelete({
      itemName: 'جميع بيانات الموسوعة المحلية',
      itemType: 'عملية تصفير شاملة (حذف جماعي)',
      bulkSummary: {
        count: drugs.length + categories.length,
        items: [
          `${drugs.length} دواء وملفاته وصوره`,
          `${categories.length} تصنيف رئيسي وفرعي`,
          'الملاحظات والمراجع والتشغيلات والسجلات المحلية',
        ],
      },
      impactNote: 'يُنصح بتصدير نسخة احتياطية كاملة قبل المتابعة.',
      outcomeNote: 'إجراء خطير ونهائي: لا يمكن استعادة البيانات المحلية المحذوفة إلا من نسخة احتياطية.',
      recoverable: false,
      onConfirm: async () => {
        await clearAllDatabase();
        await onDataChanged();
        setConfirmReset(false);
        setResetChecked(false);
        setStatusMsg({
          type: 'success',
          text: 'تم مسح جميع البيانات وإعادة قاعدة البيانات إلى الحالة الفارغة الأولية.',
        });
      },
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
          النسخ الاحتياطي واستعادة قاعدة البيانات
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          بياناتك ملكك بالكامل ومخزنة محلياً على جهازك دون الحاجة للإنترنت — صدّر نسخة احتياطية كاملة في أي وقت
        </p>
      </div>

      {statusMsg && (
        <div
          className={`p-4 rounded-xl border flex items-center gap-3 text-sm ${
            statusMsg.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : statusMsg.type === 'warning'
              ? 'bg-amber-50 dark:bg-amber-950/35 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-100'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          {statusMsg.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 shrink-0" />
          ) : (
            <AlertTriangle className="w-5 h-5 shrink-0" />
          )}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {duplicateGroups.length > 0 && (
        <div
          role="alert"
          className="p-4 rounded-2xl border-2 border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/35 space-y-2.5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs">
                <div className="font-bold text-sm text-amber-950 dark:text-amber-100">
                  تم اكتشاف {duplicateGroups.length} دواء مكرر مسجل مسبقاً في قاعدة البيانات
                </div>
                <p className="text-amber-900 dark:text-amber-200">
                  الأدوية المكررة:{' '}
                  {duplicateGroups
                    .slice(0, 5)
                    .map(
                      (g) =>
                        `${g.primary.brandName || g.primary.genericName} (×${g.duplicates.length + 1})`
                    )
                    .join(' · ')}
                  {duplicateGroups.length > 5 ? ` · و${duplicateGroups.length - 5} أخرى` : ''}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={cleaningDuplicates}
              onClick={() => void handleCleanupExistingDuplicates()}
              className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shrink-0 disabled:opacity-50"
            >
              {cleaningDuplicates ? 'جاري الدمج...' : 'دمج السجلات المكررة دون حذف الصور'}
            </button>
          </div>
        </div>
      )}

      {/* Database Summary */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 grid grid-cols-2 sm:grid-cols-5 gap-4">
        <div className="flex items-center gap-3">
          <Database className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0" />
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">التصنيفات</div>
            <div className="text-lg font-bold font-mono tabular-nums">{categories.length}</div>
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">الأدوية</div>
          <div className="text-lg font-bold font-mono tabular-nums">{drugs.length}</div>
        </div>
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">الترياقات</div>
          <div className="text-lg font-bold font-mono tabular-nums">{antidotesCount}</div>
        </div>
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">الصور المحفوظة</div>
          <div className="text-lg font-bold font-mono tabular-nums">{totalImages}</div>
        </div>
        <div className="flex items-center gap-3">
          <HardDrive className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">المساحة المستخدمة</div>
            <div className="text-sm font-bold font-mono tabular-nums">
              {storageInfo ? `${storageInfo.usageMB} MB` : 'IndexedDB'}
            </div>
          </div>
        </div>
      </section>

      {/* Export & Import Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            تصدير البيانات والنسخ الاحتياطي
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            يشمل ملف النسخة الاحتياطية (JSON) جميع التصنيفات، الأدوية، المواد الفعالة، البدائل، التداخلات، الملاحظات، <strong className="text-slate-900 dark:text-white">الترياقات وصور مصادرها ({antidotesCount} سجل)</strong>، الاختصارات الطبية، والصور عالية الجودة لاستعادتها على أي جهاز.
          </p>

          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <button
              type="button"
              onClick={handleExportJson}
              disabled={exporting}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>{exporting ? 'جاري التجهيز...' : 'نسخ احتياطي كامل (JSON)'}</span>
            </button>

            <button
              type="button"
              onClick={() => exportDrugsCsv(drugs, categories)}
              disabled={drugs.length === 0}
              className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-sm font-semibold disabled:opacity-40"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>تصدير Excel (CSV)</span>
            </button>
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            استيراد واستعادة نسخة احتياطية
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            اختر ملف نسخة احتياطية بصيغة <code className="font-mono">.json</code> سبق تصديره من التطبيق لمعاينة محتوياته واختيار طريقة الاستعادة.
          </p>

          <label className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl border-2 border-dashed border-sky-400/60 dark:border-sky-600/50 hover:bg-sky-50/50 dark:hover:bg-sky-950/20 text-sky-700 dark:text-sky-400 text-sm font-semibold cursor-pointer">
            <Upload className="w-4 h-4" />
            <span>اختيار ملف النسخة الاحتياطية (JSON)</span>
            <input
              type="file"
              accept="application/json,.json"
              onChange={handleSelectBackupFile}
              className="hidden"
            />
          </label>

          {pendingBackup && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="text-xs font-semibold text-slate-900 dark:text-white">
                معاينة النسخة الاحتياطية ({new Date(pendingBackup.exportedAt).toLocaleString('ar-EG')}):
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                {pendingBackup.counts.categories} تصنيف · {pendingBackup.counts.drugs} دواء ·{' '}
                {pendingBackup.counts.drugImages} صورة ·{' '}
                {pendingBackup.counts.richImages || 0} صورة أصلية ·{' '}
                {pendingBackup.counts.notes} ملاحظة
                {(pendingBackup.counts.drugBatches || pendingBackup.counts.medicalReferences || pendingBackup.counts.interactionRules || pendingBackup.counts.gpTopics || pendingBackup.counts.medicalAbbreviations || pendingBackup.counts.antidotes || pendingBackup.counts.antidoteSourceImages) ? (
                  <>
                    {' · '}
                    {pendingBackup.counts.drugBatches || 0} تشغيلة ·{' '}
                    {pendingBackup.counts.medicalReferences || 0} مرجع ·{' '}
                    {pendingBackup.counts.interactionRules || 0} تداخل ·{' '}
                    {pendingBackup.counts.gpTopics || 0} موضوع مقدمة
                    {pendingBackup.counts.medicalAbbreviations ? (
                      <>
                        {' · '}
                        {pendingBackup.counts.medicalAbbreviations} اختصار طبي
                      </>
                    ) : null}
                    {typeof pendingBackup.counts.antidotes === 'number' ||
                    Array.isArray(pendingBackup.data.antidotes) ? (
                      <>
                        {' · '}
                        {pendingBackup.data.antidotes?.length ?? pendingBackup.counts.antidotes ?? 0}{' '}
                        ترياق
                        {pendingBackup.data.antidoteSourceImages?.length ? (
                          <>
                            {' '}({pendingBackup.data.antidoteSourceImages.length} صورة مصدر)
                          </>
                        ) : null}
                      </>
                    ) : null}
                  </>
                ) : null}
              </div>

              {!Array.isArray(pendingBackup.data.antidotes) ? (
                <div className="p-2.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <span>
                    تنبيه: هذا الملف أُنشئ بإصدار قديم لا يحتوي على بيانات قسم «الترياقات». ستبقى الترياقات الموجودة حالياً على هذا الجهاز كما هي ولن تُستعاد ترياقات من هذا الملف.
                  </span>
                </div>
              ) : typeof pendingBackup.counts.antidotes === 'number' &&
                pendingBackup.counts.antidotes !== pendingBackup.data.antidotes.length ? (
                <div className="p-2.5 rounded-lg border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/40 text-[11px] text-rose-900 dark:text-rose-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                  <span>
                    تحذير سلامة الملف: مسجل {pendingBackup.counts.antidotes} ترياق في الملخص لكن البيانات الفعلية تحتوي على {pendingBackup.data.antidotes.length} فقط.
                  </span>
                </div>
              ) : null}

              {pendingBackup.owner && (pendingBackup.owner.email || pendingBackup.owner.uid) && (
                <div
                  className={`p-2.5 rounded-lg border text-[11px] space-y-1.5 ${
                    isCrossAccountBackup
                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200'
                      : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                  }`}
                >
                  <div>
                    مالك النسخة الاحتياطية:{' '}
                    <strong className="font-mono">
                      {pendingBackup.owner.email || pendingBackup.owner.uid}
                    </strong>
                  </div>
                  {isCrossAccountBackup && (
                    <label className="flex items-start gap-2 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={confirmCrossAccountTransfer}
                        onChange={(e) => setConfirmCrossAccountTransfer(e.target.checked)}
                        className="mt-0.5 accent-amber-600"
                      />
                      <span>
                        هذه النسخة تخص حساباً مختلفاً. أؤكد رغبتي الصريحة في استيراد ونقل بياناتها إلى الحساب الحالي دون التأثير على الحساب الأصلي.
                      </span>
                    </label>
                  )}
                </div>
              )}

              {mergePreview && restoreMode === 'merge' && (
                <div className="p-2.5 rounded-lg bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 text-[11px] text-sky-900 dark:text-sky-200 space-y-0.5 tabular-nums">
                  <div className="font-semibold">
                    معاينة منع التكرار عند الدمج:
                  </div>
                  <div>
                    سيتم استعادة <strong>{mergePreview.newDrugs}</strong> دواء جديد و
                    <strong>{mergePreview.newCategories}</strong> تصنيف جديد
                    {mergePreview.newGpTopics ? (
                      <>
                        {' '}و<strong>{mergePreview.newGpTopics}</strong> موضوع مقدمة
                      </>
                    ) : null}
                    {typeof mergePreview.newAntidotes === 'number' &&
                    Array.isArray(pendingBackup.data.antidotes) ? (
                      <>
                        {' '}و<strong>{mergePreview.newAntidotes}</strong> ترياق جديد
                      </>
                    ) : null}
                    ، وتخطي{' '}
                    <strong>{mergePreview.duplicateDrugs}</strong> دواء و
                    <strong>{mergePreview.duplicateCategories}</strong> تصنيف
                    {mergePreview.duplicateAntidotes ? (
                      <>
                        {' '}و<strong>{mergePreview.duplicateAntidotes}</strong> ترياق
                      </>
                    ) : null}{' '}
                    مسجل مسبقاً دون تكرار.
                  </div>
                </div>
              )}

              <div className="space-y-2 pt-1 text-xs">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="restoreMode"
                    checked={restoreMode === 'merge'}
                    onChange={() => setRestoreMode('merge')}
                    className="accent-sky-600"
                  />
                  <span>دمج ذكي مع البيانات الحالية (يستعيد الجديد فقط دون تكرار)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-rose-700 dark:text-rose-400">
                  <input
                    type="radio"
                    name="restoreMode"
                    checked={restoreMode === 'replace'}
                    onChange={() => setRestoreMode('replace')}
                    className="accent-rose-600"
                  />
                  <span>استبدال قاعدة البيانات بالكامل بهذه النسخة (مع إزالة التكرارات)</span>
                </label>
              </div>

              <div className="p-2.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-200 leading-relaxed">
                يتم هذا الاستيراد <strong>يدوياً على هذا الجهاز فقط</strong> ولن تتم مزامنته تلقائياً مع أي جهاز آخر.
              </div>

              {restoreMode === 'replace' && drugs.length + categories.length > 0 && (
                <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-[11px] text-rose-900 dark:text-rose-200 space-y-1.5">
                  <div className="font-bold">
                    تنبيه: سيؤدي الاستبدال إلى حذف البيانات الحالية على هذا الجهاز ({drugs.length} دواء و{categories.length} تصنيف) واستبدالها بمحتوى الملف فقط.
                  </div>
                  <label className="flex items-start gap-2 cursor-pointer pt-0.5">
                    <input
                      type="checkbox"
                      checked={confirmReplaceOverwrite}
                      onChange={(e) => setConfirmReplaceOverwrite(e.target.checked)}
                      className="mt-0.5 accent-rose-600"
                    />
                    <span>أؤكد رغبتي في استبدال البيانات الحالية الموجودة على هذا الجهاز بهذه النسخة الاحتياطية.</span>
                  </label>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setPendingBackup(null);
                    setMergePreview(null);
                    setConfirmCrossAccountTransfer(false);
                    setConfirmReplaceOverwrite(false);
                  }}
                  className="px-3.5 py-1.5 rounded-lg text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={handleConfirmRestore}
                  disabled={
                    restoring ||
                    (isCrossAccountBackup && !confirmCrossAccountTransfer) ||
                    (restoreMode === 'replace' &&
                      drugs.length + categories.length > 0 &&
                      !confirmReplaceOverwrite)
                  }
                  className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${restoring ? 'animate-spin' : ''}`} />
                  <span>{restoring ? 'جاري الاستعادة...' : 'تنفيذ الاستعادة'}</span>
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Reversible Pre-Formatting Backup & Rollback for English Auto-Capitalization */}
      {englishMigrationState.meta && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                نسخة الأمان لتنسيق الأحرف الإنجليزية التلقائي
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {englishMigrationState.meta.status === 'rolled_back'
                  ? `تمت استعادة ${englishMigrationState.meta.totalModifiedRecords} سجل إلى وضعها الأصلي قبل التنسيق.`
                  : englishMigrationState.meta.totalModifiedRecords > 0
                    ? `تم فحص ${englishMigrationState.meta.totalScannedRecords} سجل وتنسيق الأحرف الإنجليزية في ${englishMigrationState.meta.totalModifiedRecords} سجل مع حفظ نسخة احتياطية أصلية قبل التحديث.`
                    : `تم فحص ${englishMigrationState.meta.totalScannedRecords} سجل؛ جميع السجلات منسقة مسبقاً.`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {englishMigrationState.hasBackup && (
                <button
                  type="button"
                  disabled={migrationBusy}
                  onClick={async () => {
                    setMigrationBusy(true);
                    setStatusMsg(null);
                    try {
                      const snap = await exportPreMigrationBackupJson();
                      if (!snap) throw new Error('لا توجد نسخة محفوظة');
                      const json = JSON.stringify(snap, null, 2);
                      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `pharmacology-pre-formatting-backup-${snap.createdAt.slice(0, 10)}.json`;
                      a.click();
                      URL.revokeObjectURL(url);
                      setStatusMsg({
                        type: 'success',
                        text: `تم تحميل نسخة ما قبل تنسيق الأحرف (${snap.totalModifiedRecords} سجل).`,
                      });
                    } catch {
                      setStatusMsg({
                        type: 'error',
                        text: 'تعذر تحميل نسخة ما قبل تنسيق الأحرف.',
                      });
                    } finally {
                      setMigrationBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تنزيل نسخة ما قبل التنسيق</span>
                </button>
              )}

              {englishMigrationState.hasBackup && englishMigrationState.meta.status === 'completed' && (
                <button
                  type="button"
                  disabled={migrationBusy}
                  onClick={async () => {
                    setMigrationBusy(true);
                    setStatusMsg(null);
                    try {
                      const { restoredCount } = await rollbackEnglishAutoCapMigration();
                      await onDataChanged();
                      const updatedStatus = await getEnglishMigrationStatus();
                      setEnglishMigrationState({
                        meta: updatedStatus.meta,
                        hasBackup: Boolean(updatedStatus.backupSummary),
                        backupModifiedCount: updatedStatus.backupSummary?.totalModifiedRecords || 0,
                        backupCreatedAt: updatedStatus.backupSummary?.createdAt || null,
                      });
                      setStatusMsg({
                        type: 'success',
                        text: `تمت استعادة ${restoredCount} سجل إلى نصوصها الأصلية قبل تنسيق الأحرف بنجاح.`,
                      });
                    } catch (err) {
                      setStatusMsg({
                        type: 'error',
                        text: err instanceof Error ? err.message : 'تعذر استعادة البيانات قبل التنسيق.',
                      });
                    } finally {
                      setMigrationBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-xs font-semibold text-amber-800 dark:text-amber-200 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${migrationBusy ? 'animate-spin' : ''}`} />
                  <span>استعادة البيانات قبل التنسيق</span>
                </button>
              )}

              {englishMigrationState.meta.status === 'rolled_back' && (
                <button
                  type="button"
                  disabled={migrationBusy}
                  onClick={async () => {
                    setMigrationBusy(true);
                    setStatusMsg(null);
                    try {
                      const res = await runEnglishAutoCapMigrationIfNeeded(true);
                      await onDataChanged();
                      const updatedStatus = await getEnglishMigrationStatus();
                      setEnglishMigrationState({
                        meta: updatedStatus.meta,
                        hasBackup: Boolean(updatedStatus.backupSummary),
                        backupModifiedCount: updatedStatus.backupSummary?.totalModifiedRecords || 0,
                        backupCreatedAt: updatedStatus.backupSummary?.createdAt || null,
                      });
                      setStatusMsg({
                        type: 'success',
                        text: `تم إعادة تطبيق تنسيق الأحرف الإنجليزية على ${res.modifiedCount} سجل بنجاح.`,
                      });
                    } catch {
                      setStatusMsg({
                        type: 'error',
                        text: 'تعذر إعادة تطبيق تنسيق الأحرف.',
                      });
                    } finally {
                      setMigrationBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${migrationBusy ? 'animate-spin' : ''}`} />
                  <span>إعادة تطبيق التنسيق</span>
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Safe Database Reset */}
      <section className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/50 rounded-2xl p-6 space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-rose-700 dark:text-rose-400">
              تصفير قاعدة البيانات
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
              إعادة الموسوعة إلى حالة البداية الفارغة تماماً. يُنصح بتصدير نسخة احتياطية قبل تنفيذ هذه الخطوة.
            </p>
          </div>
          {!confirmReset && (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-semibold shrink-0"
            >
              <Trash2 className="w-4 h-4" />
              <span>مسح جميع البيانات</span>
            </button>
          )}
        </div>

        {confirmReset && (
          <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 space-y-3">
            <label className="flex items-center gap-2 text-xs font-medium text-rose-800 dark:text-rose-200 cursor-pointer">
              <input
                type="checkbox"
                checked={resetChecked}
                onChange={(e) => setResetChecked(e.target.checked)}
                className="accent-rose-600"
              />
              <span>أدرك أن هذا الإجراء سيحذف جميع التصنيفات والأدوية والصور نهائياً</span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleResetDatabase}
                disabled={!resetChecked}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-40"
              >
                تأكيد التصفير النهائي
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmReset(false);
                  setResetChecked(false);
                }}
                className="px-4 py-2 rounded-lg text-xs text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800"
              >
                إلغاء
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};

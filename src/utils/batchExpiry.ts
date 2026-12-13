import type { DrugBatch, DrugFull } from '../types/pharmacology';

export type ExpiryTier =
  | 'expired'
  | 'within_7'
  | 'within_30'
  | 'within_90'
  | 'within_180'
  | 'safe'
  | 'unknown';

export function normalizeExpiryInput(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  // If YYYY-MM (from GS1 day=00), convert to last day of month for accurate comparison
  if (/^\d{4}-\d{2}$/.test(s)) {
    const year = parseInt(s.slice(0, 4), 10);
    const month = parseInt(s.slice(5, 7), 10);
    const lastDay = new Date(year, month, 0).getDate();
    return `${s}-${String(lastDay).padStart(2, '0')}`;
  }
  return s;
}

export function getDaysUntilExpiry(expiryDate: string, nowDate: Date = new Date()): number | null {
  const normalized = normalizeExpiryInput(expiryDate);
  if (!normalized) return null;
  const parsed = new Date(`${normalized}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return null;

  const today = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
  const target = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  const diffMs = target.getTime() - today.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

export function getExpiryTier(daysLeft: number | null): ExpiryTier {
  if (daysLeft === null) return 'unknown';
  if (daysLeft < 0) return 'expired';
  if (daysLeft <= 7) return 'within_7';
  if (daysLeft <= 30) return 'within_30';
  if (daysLeft <= 90) return 'within_90';
  if (daysLeft <= 180) return 'within_180';
  return 'safe';
}

export function getExpiryTierMeta(tier: ExpiryTier, daysLeft: number | null): {
  label: string;
  classes: string;
} {
  switch (tier) {
    case 'expired':
      return {
        label:
          daysLeft !== null
            ? `منتهي الصلاحية منذ ${Math.abs(daysLeft)} يوم`
            : 'منتهي الصلاحية',
        classes:
          'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-800',
      };
    case 'within_7':
      return {
        label: daysLeft === 0 ? 'ينتهي اليوم!' : `حرج جداً · متبقي ${daysLeft} يوم`,
        classes:
          'bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800',
      };
    case 'within_30':
      return {
        label: `قريب جداً · متبقي ${daysLeft} يوم`,
        classes:
          'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800',
      };
    case 'within_90':
      return {
        label: `تنبيه 90 يوماً · متبقي ${daysLeft} يوم`,
        classes:
          'bg-yellow-50 dark:bg-yellow-950/30 text-yellow-800 dark:text-yellow-200 border-yellow-200 dark:border-yellow-800',
      };
    case 'within_180':
      return {
        label: `تنبيه 180 يوماً · متبقي ${daysLeft} يوم`,
        classes:
          'bg-sky-50 dark:bg-sky-950/30 text-sky-800 dark:text-sky-200 border-sky-200 dark:border-sky-800',
      };
    case 'safe':
      return {
        label: `صالح · متبقي ${daysLeft} يوم`,
        classes:
          'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800',
      };
    default:
      return {
        label: 'تاريخ غير محدد',
        classes:
          'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
      };
  }
}

export function summarizeBatchesByExpiry(batches: DrugBatch[], nowDate: Date = new Date()) {
  const active = batches.filter((b) => b.status === 'active');
  const disposed = batches.filter((b) => b.status === 'disposed');

  let expiredCount = 0;
  let within7Count = 0;
  let within30Count = 0;
  let within90Count = 0;
  let within180Count = 0;
  let totalActiveQuantity = 0;

  for (const batch of active) {
    totalActiveQuantity += batch.quantity || 0;
    const days = getDaysUntilExpiry(batch.expiryDate, nowDate);
    if (days === null) continue;
    if (days < 0) expiredCount += 1;
    else {
      if (days <= 7) within7Count += 1;
      if (days <= 30) within30Count += 1;
      if (days <= 90) within90Count += 1;
      if (days <= 180) within180Count += 1;
    }
  }

  return {
    activeCount: active.length,
    disposedCount: disposed.length,
    totalActiveQuantity,
    expiredCount,
    within7Count,
    within30Count,
    within90Count,
    within180Count,
  };
}

export function sortBatchesNearestFirst(batches: DrugBatch[]): DrugBatch[] {
  return [...batches].sort((a, b) => {
    const da = normalizeExpiryInput(a.expiryDate) || '9999-12-31';
    const db = normalizeExpiryInput(b.expiryDate) || '9999-12-31';
    return da.localeCompare(db);
  });
}

export interface IncompleteDrugSummary {
  drug: DrugFull;
  missingFields: string[];
}

export function findIncompleteDrugs(drugs: DrugFull[]): IncompleteDrugSummary[] {
  const results: IncompleteDrugSummary[] = [];
  for (const drug of drugs) {
    const missing: string[] = [];
    if (!drug.genericName.trim()) missing.push('الاسم العلمي');
    if (drug.ingredients.length === 0) missing.push('المواد الفعالة');
    if (!drug.categoryId) missing.push('التصنيف');
    if (!drug.dosageForm.trim()) missing.push('الشكل الدوائي');
    if (!drug.strength.trim()) missing.push('التركيز');
    if (!drug.indications.trim()) missing.push('الاستخدامات');
    if (!drug.dosage.trim()) missing.push('الجرعة');
    if (!drug.contraindications.trim()) missing.push('موانع الاستخدام');
    if (!drug.barcode.trim()) missing.push('الباركود');
    if (missing.length > 0) {
      results.push({ drug, missingFields: missing });
    }
  }
  return results.sort((a, b) => b.missingFields.length - a.missingFields.length);
}

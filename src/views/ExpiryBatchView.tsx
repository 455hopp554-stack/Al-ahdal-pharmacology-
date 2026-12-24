import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArchiveX,
  Barcode,
  CalendarClock,
  CheckCircle2,
  Edit3,
  Package,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type { DrugBatch, DrugFull } from '../types/pharmacology';
import { deleteDrugBatch, disposeDrugBatch, saveDrugBatch } from '../db/database';
import { useConfirmDelete } from '../components/DoubleConfirmDeleteProvider';
import {
  getDaysUntilExpiry,
  getExpiryTier,
  getExpiryTierMeta,
  sortBatchesNearestFirst,
  summarizeBatchesByExpiry,
} from '../utils/batchExpiry';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import { unlockScannerAudio } from '../utils/barcodeAudio';
import type { ParsedGS1Data } from '../utils/gs1Parser';
import { RichTextEditor } from '../components/RichTextEditor';
import { FormattedText } from '../components/FormattedText';
import { hasRichTextContent, stripRichTextFormatting } from '../utils/richText';

interface ExpiryBatchViewProps {
  drugs: DrugFull[];
  batches: DrugBatch[];
  initialDrugId?: string | null;
  onOpenDrug: (drugId: string) => void;
  onDataChanged: () => Promise<void>;
}

type BatchFilterTab = 'active' | 'alerts_180' | 'expired' | 'disposed';

export const ExpiryBatchView: React.FC<ExpiryBatchViewProps> = ({
  drugs,
  batches,
  initialDrugId,
  onOpenDrug,
  onDataChanged,
}) => {
  const initialDrug = initialDrugId ? drugs.find((d) => d.id === initialDrugId) : undefined;

  const [editingId, setEditingId] = useState<string | null>(null);
  const [drugId, setDrugId] = useState<string>(initialDrug?.id || '');
  const [drugName, setDrugName] = useState<string>(
    initialDrug ? initialDrug.brandName || initialDrug.genericName : ''
  );
  const [batchNumber, setBatchNumber] = useState('');
  const [manufacturingDate, setManufacturingDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [quantity, setQuantity] = useState<string>('1');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [sellingPrice, setSellingPrice] = useState(initialDrug?.price || '');
  const [supplier, setSupplier] = useState('');
  const [barcode, setBarcode] = useState(initialDrug?.barcode || '');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [tab, setTab] = useState<BatchFilterTab>('active');
  const { requestDelete } = useConfirmDelete();
  const [search, setSearch] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);

  const [disposingBatch, setDisposingBatch] = useState<DrugBatch | null>(null);
  const [disposalReason, setDisposalReason] = useState('انتهاء الصلاحية');

  const drugMap = useMemo(() => new Map(drugs.map((d) => [d.id, d])), [drugs]);
  const summary = useMemo(() => summarizeBatchesByExpiry(batches), [batches]);

  const resetForm = () => {
    setEditingId(null);
    setDrugId('');
    setDrugName('');
    setBatchNumber('');
    setManufacturingDate('');
    setExpiryDate('');
    setQuantity('1');
    setPurchasePrice('');
    setSellingPrice('');
    setSupplier('');
    setBarcode('');
    setNotes('');
  };

  const handleSelectLinkedDrug = (selectedId: string) => {
    setDrugId(selectedId);
    const d = drugMap.get(selectedId);
    if (d) {
      setDrugName(d.brandName || d.genericName);
      if (!barcode) setBarcode(d.barcode || '');
      if (!sellingPrice) setSellingPrice(d.price || '');
    }
  };

  const handleScanBatchGS1 = (parsed: ParsedGS1Data, matchedDrug?: DrugFull) => {
    if (matchedDrug) {
      setDrugId(matchedDrug.id);
      setDrugName(matchedDrug.brandName || matchedDrug.genericName);
      if (!sellingPrice && matchedDrug.price) setSellingPrice(matchedDrug.price);
    }
    if (parsed.primaryCode) setBarcode(parsed.primaryCode);
    if (parsed.batchNumber) setBatchNumber(parsed.batchNumber);
    if (parsed.expiryDate) {
      // If YYYY-MM, normalize for <input type="date"> if possible
      const exp = /^\d{4}-\d{2}$/.test(parsed.expiryDate)
        ? `${parsed.expiryDate}-${String(
            new Date(
              parseInt(parsed.expiryDate.slice(0, 4), 10),
              parseInt(parsed.expiryDate.slice(5, 7), 10),
              0
            ).getDate()
          ).padStart(2, '0')}`
        : parsed.expiryDate;
      setExpiryDate(exp);
    }
    if (parsed.productionDate && /^\d{4}-\d{2}-\d{2}$/.test(parsed.productionDate)) {
      setManufacturingDate(parsed.productionDate);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!drugName.trim() || !expiryDate.trim()) return;
    setSaving(true);
    try {
      await saveDrugBatch({
        id: editingId || undefined,
        drugId: drugId || null,
        drugName,
        batchNumber,
        manufacturingDate,
        expiryDate,
        quantity: parseFloat(quantity) || 0,
        purchasePrice,
        sellingPrice,
        supplier,
        barcode,
        notes,
      });
      resetForm();
      await onDataChanged();
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (batch: DrugBatch) => {
    setEditingId(batch.id);
    setDrugId(batch.drugId || '');
    setDrugName(batch.drugName);
    setBatchNumber(batch.batchNumber);
    setManufacturingDate(batch.manufacturingDate);
    setExpiryDate(batch.expiryDate);
    setQuantity(String(batch.quantity));
    setPurchasePrice(batch.purchasePrice);
    setSellingPrice(batch.sellingPrice);
    setSupplier(batch.supplier);
    setBarcode(batch.barcode);
    setNotes(batch.notes);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const visibleBatches = useMemo(() => {
    const sorted = sortBatchesNearestFirst(batches);
    const q = search.trim().toLowerCase();

    return sorted.filter((b) => {
      if (tab === 'disposed') {
        if (b.status !== 'disposed') return false;
      } else {
        if (b.status !== 'active') return false;
        const days = getDaysUntilExpiry(b.expiryDate);
        if (tab === 'expired' && !(days !== null && days < 0)) return false;
        if (tab === 'alerts_180' && !(days !== null && days <= 180)) return false;
      }

      if (!q) return true;
      return `${b.drugName} ${b.batchNumber} ${b.supplier} ${b.barcode} ${stripRichTextFormatting(b.notes)}`
        .toLowerCase()
        .includes(q);
    });
  }, [batches, tab, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            إدارة الصلاحيات والتشغيلات (Expiry & Batch Management)
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            تتبع اختياري للتشغيلات وتواريخ الانتهاء والكميات والموردين مع فرز تلقائي للأقرب انتهاءً وسجل إتلاف موثق
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            unlockScannerAudio();
            setScannerOpen(true);
          }}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-emerald-600/30 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/70 text-xs font-semibold self-start sm:self-auto"
        >
          <Barcode className="w-4 h-4" />
          <span>مسح تشغيلة وصلاحية بالباركود (GS1)</span>
        </button>
      </div>

      {/* Near-Expiry Alert Summary Panel */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <button
          type="button"
          onClick={() => setTab('expired')}
          className="text-right p-4 rounded-2xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/60 hover:border-rose-400 transition-colors"
        >
          <div className="text-xs text-rose-600 dark:text-rose-400 font-semibold">منتهي الصلاحية</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-rose-700 dark:text-rose-300">
            {summary.expiredCount}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">تشغيلة نشطة منتهية</div>
        </button>

        <button
          type="button"
          onClick={() => setTab('alerts_180')}
          className="text-right p-4 rounded-2xl bg-white dark:bg-slate-900 border border-rose-200/70 dark:border-rose-900/40"
        >
          <div className="text-xs text-rose-700 dark:text-rose-300 font-semibold">خلال 7 أيام</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {summary.within7Count}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">أولوية فورية</div>
        </button>

        <button
          type="button"
          onClick={() => setTab('alerts_180')}
          className="text-right p-4 rounded-2xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-900/60"
        >
          <div className="text-xs text-amber-700 dark:text-amber-300 font-semibold">خلال 30 يوماً</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {summary.within30Count}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">ينتهي قريباً جداً</div>
        </button>

        <button
          type="button"
          onClick={() => setTab('alerts_180')}
          className="text-right p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
        >
          <div className="text-xs text-yellow-700 dark:text-yellow-300 font-semibold">خلال 90 يوماً</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {summary.within90Count}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">متابعة مبكرة</div>
        </button>

        <button
          type="button"
          onClick={() => setTab('alerts_180')}
          className="text-right p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
        >
          <div className="text-xs text-sky-700 dark:text-sky-400 font-semibold">خلال 180 يوماً</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {summary.within180Count}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">نطاق 6 أشهر</div>
        </button>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold">الكمية النشطة</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {summary.totalActiveQuantity}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">في {summary.activeCount} تشغيلة</div>
        </div>
      </section>

      {/* Main Split: Form + Batch List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {editingId ? 'تعديل بيانات التشغيلة' : 'إضافة تشغيلة جديدة (اختياري)'}
            </h2>
            <button
              type="button"
              onClick={() => {
                unlockScannerAudio();
                setScannerOpen(true);
              }}
              className="text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline flex items-center gap-1"
            >
              <Barcode className="w-3.5 h-3.5" />
              <span>تعبئة بالماسح</span>
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              ربط بدواء من الموسوعة (اختياري)
            </label>
            <select
              value={drugId}
              onChange={(e) => handleSelectLinkedDrug(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="">— إدخال اسم الدواء يدوياً —</option>
              {drugs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.brandName || d.genericName}
                  {d.strength ? ` (${d.strength})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              اسم الدواء *
            </label>
            <input
              type="text"
              required
              value={drugName}
              onChange={(e) => setDrugName(e.target.value)}
              placeholder="الاسم التجاري أو العلمي"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                رقم التشغيلة (Batch / Lot)
              </label>
              <input
                type="text"
                dir="ltr"
                data-no-autocap="true"
                value={batchNumber}
                onChange={(e) => setBatchNumber(e.target.value)}
                placeholder="e.g. LOT-24A9"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                الكمية المتوفرة
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                تاريخ الإنتاج (اختياري)
              </label>
              <input
                type="date"
                value={manufacturingDate}
                onChange={(e) => setManufacturingDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                تاريخ انتهاء الصلاحية *
              </label>
              <input
                type="date"
                required
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                سعر الشراء
              </label>
              <input
                type="text"
                dir="ltr"
                value={purchasePrice}
                onChange={(e) => setPurchasePrice(e.target.value)}
                placeholder="0.00"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                سعر البيع
              </label>
              <input
                type="text"
                dir="ltr"
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                placeholder="0.00"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                المورد / المخزن
              </label>
              <input
                type="text"
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                placeholder="اسم الموزع أو الشركة"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                الباركود
              </label>
              <input
                type="text"
                dir="ltr"
                data-no-autocap="true"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="EAN-13 / GTIN"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              ملاحظات التشغيلة
            </label>
            <RichTextEditor
              rows={2}
              compact
              toolbarMode="docked"
              value={notes}
              onChange={setNotes}
              placeholder="ملاحظات التخزين أو الرف أو شروط السلسلة الباردة..."
              ariaLabel="ملاحظات التشغيلة"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs"
              >
                إلغاء التعديل
              </button>
            )}
            <button
              type="submit"
              disabled={saving || !drugName.trim() || !expiryDate.trim()}
              className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>{saving ? 'جاري الحفظ...' : editingId ? 'تحديث التشغيلة' : 'حفظ التشغيلة'}</span>
            </button>
          </div>
        </form>

        {/* Batch List & Alerts */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'active', label: `النشطة (${summary.activeCount})` },
                  { id: 'alerts_180', label: `قريبة الانتهاء (${summary.within180Count})` },
                  { id: 'expired', label: `منتهية (${summary.expiredCount})` },
                  { id: 'disposed', label: `سجل الإتلاف (${summary.disposedCount})` },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                    tab === item.id
                      ? 'bg-sky-600 text-white border-sky-600'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث في التشغيلات..."
                className="pr-9 pl-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs w-full sm:w-52"
              />
            </div>
          </div>

          {visibleBatches.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2">
              <CalendarClock className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                لا توجد تشغيلات مطابقة في هذا العرض
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                أضف تشغيلة من النموذج المجاور أو امسح باركود GS1 للعبوة لمتابعة الصلاحية.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {visibleBatches.map((batch) => {
                const daysLeft = getDaysUntilExpiry(batch.expiryDate);
                const tier = getExpiryTier(daysLeft);
                const meta = getExpiryTierMeta(tier, daysLeft);
                const linkedDrug = batch.drugId ? drugMap.get(batch.drugId) : null;

                return (
                  <article
                    key={batch.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          {linkedDrug ? (
                            <button
                              type="button"
                              onClick={() => onOpenDrug(linkedDrug.id)}
                              className="text-base font-bold text-slate-900 dark:text-white hover:text-sky-600"
                            >
                              {batch.drugName}
                            </button>
                          ) : (
                            <h3 className="text-base font-bold text-slate-900 dark:text-white">
                              {batch.drugName}
                            </h3>
                          )}

                          {batch.status === 'active' ? (
                            <span className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-bold ${meta.classes}`}>
                              {meta.label}
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-300">
                              تم الإتلاف / الاستبعاد
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400 font-mono">
                          <span>EXP: {batch.expiryDate}</span>
                          {batch.batchNumber && <span>LOT: {batch.batchNumber}</span>}
                          {batch.barcode && <span>CODE: {batch.barcode}</span>}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {batch.status === 'active' && (
                          <>
                            <button
                              type="button"
                              onClick={() => startEdit(batch)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                              title="تعديل"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDisposingBatch(batch);
                                setDisposalReason(
                                  daysLeft !== null && daysLeft < 0
                                    ? 'انتهاء الصلاحية'
                                    : 'استبعاد من الصيدلية / إرجاع للمورد'
                                );
                              }}
                              className="px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 text-[11px] font-semibold flex items-center gap-1"
                              title="تسجيل إتلاف أو استبعاد"
                            >
                              <ArchiveX className="w-3.5 h-3.5" />
                              <span>إتلاف / استبعاد</span>
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            void requestDelete({
                              itemName: `${batch.drugName || 'تشغيلة'} (${batch.batchNumber || 'بدون رقم'})`,
                              itemType: 'تشغيلة / سجل صلاحية',
                              impactNote: `الكمية المسجلة: ${batch.quantity} — تاريخ الانتهاء: ${batch.expiryDate || 'غير محدد'}.`,
                              recoverable: true,
                              onConfirm: async () => {
                                await deleteDrugBatch(batch.id);
                                await onDataChanged();
                              },
                            });
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                          title="حذف السجل"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                        <Package className="w-3.5 h-3.5 text-slate-400" />
                        <span>الكمية: <strong className="font-mono">{batch.quantity}</strong></span>
                      </div>
                      <div>
                        <span className="text-slate-400">المورد: </span>
                        <span className="text-slate-700 dark:text-slate-300">{batch.supplier || '—'}</span>
                      </div>
                      <div>
                        <span className="text-slate-400">الشراء: </span>
                        <span className="font-mono text-slate-700 dark:text-slate-300">
                          {batch.purchasePrice || '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400">البيع: </span>
                        <span className="font-mono text-emerald-700 dark:text-emerald-400">
                          {batch.sellingPrice || '—'}
                        </span>
                      </div>
                    </div>

                    {hasRichTextContent(batch.notes) && (
                      <div className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950/60 p-2.5 rounded-xl">
                        <FormattedText text={batch.notes} />
                      </div>
                    )}

                    {batch.status === 'disposed' && (
                      <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/70 text-xs text-slate-700 dark:text-slate-300 flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-slate-500" />
                          <span>السبب: {batch.disposalReason || 'إتلاف'}</span>
                        </span>
                        {batch.disposedAt && (
                          <span className="font-mono text-[11px] text-slate-500">
                            {new Date(batch.disposedAt).toLocaleString('ar-EG')}
                          </span>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Dispose / Exclude Confirmation Modal */}
      {disposingBatch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl">
            <div className="flex items-center gap-2.5 text-amber-600">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                تسجيل إتلاف أو استبعاد تشغيلة
              </h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              سيتم نقل التشغيلة <strong>{disposingBatch.batchNumber || disposingBatch.drugName}</strong> (انتهاء: <span className="font-mono">{disposingBatch.expiryDate}</span>) إلى سجل الإتلاف مع حفظ التاريخ والسبب.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                سبب الإتلاف / الاستبعاد
              </label>
              <input
                type="text"
                value={disposalReason}
                onChange={(e) => setDisposalReason(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDisposingBatch(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={async () => {
                  await disposeDrugBatch(disposingBatch.id, disposalReason);
                  setDisposingBatch(null);
                  await onDataChanged();
                }}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
              >
                تأكيد التسجيل في سجل الإتلاف
              </button>
            </div>
          </div>
        </div>
      )}

      <BarcodeScannerModal
        open={scannerOpen}
        mode="batch"
        drugs={drugs}
        onClose={() => setScannerOpen(false)}
        onScanBatchGS1={handleScanBatchGS1}
      />
    </div>
  );
};

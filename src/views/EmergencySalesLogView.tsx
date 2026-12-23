import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Barcode,
  Calendar,
  Check,
  CheckCircle2,
  CheckSquare,
  ClipboardCheck,
  Clock,
  Copy,
  Database,
  Download,
  Edit3,
  Eye,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Filter,
  History,
  Link2,
  PackagePlus,
  Plus,
  Printer,
  Search,
  ShieldAlert,
  Square,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DrugFull,
  EmergencyCatalogItem,
  EmergencySale,
  EmergencySaleAuditEntry,
  EmergencySaleItem,
  TitanSyncStatus,
} from '../types/pharmacology';
import {
  bulkUpdateEmergencyTitanStatus,
  completeEmergencySaleItemsBatch,
  computeEmergencySaleAggregates,
  deleteEmergencyCatalogItem,
  deleteEmergencySaleProtected,
  formatLocalDeviceTimestamps,
  getEmergencyItemDisplayName,
  isEmergencyItemNamed,
  isEmergencyPriceDefined,
  linkEmergencyItemToDrug,
  parseOptionalEmergencyPrice,
  saveEmergencyCatalogBarcode,
  updateEmergencyCatalogItem,
  updateEmergencyCatalogItemsBatch,
  updateEmergencySaleItemTitanStatus,
  updateEmergencySaleProtected,
} from '../db/database';
import { useConfirmDelete } from '../components/DoubleConfirmDeleteProvider';
import { RealBarcodeDisplay } from '../components/RealBarcodeDisplay';
import { EmergencyItemInspectModal } from '../components/EmergencyItemInspectModal';
import { triggerEmergencyReportPrint } from '../components/EmergencyPrintPortal';
import { validateEmergencyBarcode } from '../utils/barcodeGenerator';
import {
  exportEmergencyCatalogXlsx,
  exportEmergencySalesCsv,
  exportEmergencySalesXlsx,
  formatEmergencyItemClipboardText,
  translateCatalogStatus,
  translatePriceSource,
  translateTitanStatus,
} from '../utils/emergencySalesExport';
import { BarcodeCartIcon } from '../components/BarcodeCartIcon';

interface EmergencySalesLogViewProps {
  sales: EmergencySale[];
  items: EmergencySaleItem[];
  catalogItems: EmergencyCatalogItem[];
  audits: EmergencySaleAuditEntry[];
  drugs: DrugFull[];
  actorName: string;
  actorUid?: string;
  onDataChanged: () => Promise<void> | void;
  onOpenPos: () => void;
  onOpenDrugDetail: (drugId: string) => void;
  onCreateDrugWithBarcode: (barcode: string) => void;
}

export const EmergencySalesLogView: React.FC<EmergencySalesLogViewProps> = ({
  sales,
  items,
  catalogItems,
  audits,
  drugs,
  actorName,
  actorUid,
  onDataChanged,
  onOpenPos,
  onOpenDrugDetail,
  onCreateDrugWithBarcode,
}) => {
  const todayLocal = useMemo(() => formatLocalDeviceTimestamps().saleDateLocal, []);

  // Filters
  const [dateMode, setDateMode] = useState<'today' | 'all' | 'specific' | 'range'>('today');
  const [specificDate, setSpecificDate] = useState(todayLocal);
  const [dateFrom, setDateFrom] = useState(todayLocal);
  const [dateTo, setDateTo] = useState(todayLocal);
  const [queryText, setQueryText] = useState('');
  const [barcodeQuery, setBarcodeQuery] = useState('');
  const [onlyUnknown, setOnlyUnknown] = useState(false);
  const [onlyUnnamed, setOnlyUnnamed] = useState(false);
  const [onlyUnpriced, setOnlyUnpriced] = useState(false);
  const [titanFilter, setTitanFilter] = useState<'all' | TitanSyncStatus>('all');
  const [viewMode, setViewMode] = useState<'items' | 'receipts' | 'catalog'>('items');
  const [reviewMode, setReviewMode] = useState(false);
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [selectedCatalogIds, setSelectedCatalogIds] = useState<string[]>([]);
  const [showAuditDrawer, setShowAuditDrawer] = useState(false);

  // Modals & Action Feedback
  const [inspectItem, setInspectItem] = useState<EmergencySaleItem | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string>('');

  // Quick Add Barcode in Catalog Tab
  const [quickCatalogBarcode, setQuickCatalogBarcode] = useState('');
  const [quickCatalogFeedback, setQuickCatalogFeedback] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  // Single / Batch Sold Item Completion Modal
  const [saleCompleteModal, setSaleCompleteModal] = useState<{
    targetItemIds: string[];
    title: string;
    brandName: string;
    genericName: string;
    strength: string;
    dosageForm: string;
    packSize: string;
    unitPriceText: string;
    clearPrice: boolean;
    itemNotes: string;
    syncToCatalog: boolean;
    reason: string;
    submitting: boolean;
    error: string;
  } | null>(null);

  // Single / Batch Catalog Item Completion Modal
  const [catalogCompleteModal, setCatalogCompleteModal] = useState<{
    targetIds: string[];
    barcodeDisplay?: string;
    brandName: string;
    genericName: string;
    strength: string;
    dosageForm: string;
    packSize: string;
    unitPriceText: string;
    clearPrice: boolean;
    notes: string;
    syncToUncompletedSaleItems: boolean;
    submitting: boolean;
    error: string;
  } | null>(null);

  // Link Unknown Item Modal
  const [linkingItem, setLinkingItem] = useState<EmergencySaleItem | null>(null);
  const [linkSearch, setLinkSearch] = useState('');
  const [applyToSameBarcode, setApplyToSameBarcode] = useState(true);

  // Protected Edit Sale Modal
  const [editingSale, setEditingSale] = useState<{
    sale: EmergencySale;
    items: Array<{
      id: string;
      drugId: string | null;
      emergencyCatalogId?: string | null;
      brandName: string;
      genericName: string;
      strength: string;
      dosageForm: string;
      packSize: string;
      barcode: string;
      hasBarcode: boolean;
      unitPriceText: string;
      savedReferencePrice?: string;
      quantity: number;
      lineDiscount: number;
      catalogStatus: EmergencySaleItem['catalogStatus'];
      priceSource: EmergencySaleItem['priceSource'];
      priceSourceNote?: string;
      priceSourceUrl?: string;
      priceCheckedAt?: string;
      itemNotes: string;
      titanStatus: TitanSyncStatus;
      titanReviewedAt?: string;
      titanEnteredAt?: string;
      titanUpdatedBy?: string;
    }>;
    notes: string;
    reason: string;
    error: string;
    submitting: boolean;
  } | null>(null);

  const { requestDelete } = useConfirmDelete();
  // Protected Delete Sale Modal
  const [deletingSale, setDeletingSale] = useState<{
    sale: EmergencySale;
    reason: string;
    error: string;
    submitting: boolean;
  } | null>(null);

  const saleMap = useMemo(() => new Map(sales.map((s) => [s.id, s])), [sales]);

  const filteredItems = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    const bq = barcodeQuery.trim();
    return items.filter((item) => {
      if (item.deleted) return false;
      if (dateMode === 'today' && item.saleDateLocal !== todayLocal) return false;
      if (dateMode === 'specific' && specificDate && item.saleDateLocal !== specificDate) return false;
      if (dateMode === 'range') {
        if (dateFrom && item.saleDateLocal < dateFrom) return false;
        if (dateTo && item.saleDateLocal > dateTo) return false;
      }
      if (onlyUnknown && item.catalogStatus !== 'temporary_unknown') return false;
      if (onlyUnnamed && isEmergencyItemNamed(item)) return false;
      if (onlyUnpriced && isEmergencyPriceDefined(item)) return false;
      if (titanFilter !== 'all' && item.titanStatus !== titanFilter) return false;
      if (bq && !item.barcode.includes(bq)) return false;
      if (q) {
        const hay = `${item.brandName} ${getEmergencyItemDisplayName(item)} ${item.genericName} ${item.strength} ${item.dosageForm} ${item.receiptNumber} ${item.barcode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    barcodeQuery,
    dateFrom,
    dateMode,
    dateTo,
    items,
    onlyUnknown,
    onlyUnnamed,
    onlyUnpriced,
    queryText,
    specificDate,
    titanFilter,
    todayLocal,
  ]);

  const filteredSales = useMemo(() => {
    const matchingSaleIds = new Set(filteredItems.map((i) => i.saleId));
    return sales.filter((s) => s.status !== 'deleted' && matchingSaleIds.has(s.id));
  }, [filteredItems, sales]);

  const filteredCatalogItems = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    const bq = barcodeQuery.trim();
    return catalogItems.filter((item) => {
      if (item.deleted) return false;
      if (dateMode === 'today' && item.addedDateLocal !== todayLocal) return false;
      if (dateMode === 'specific' && specificDate && item.addedDateLocal !== specificDate) return false;
      if (dateMode === 'range') {
        if (dateFrom && item.addedDateLocal < dateFrom) return false;
        if (dateTo && item.addedDateLocal > dateTo) return false;
      }
      if (onlyUnnamed && isEmergencyItemNamed(item)) return false;
      if (onlyUnpriced && isEmergencyPriceDefined(item)) return false;
      if (bq && !item.barcode.includes(bq)) return false;
      if (q) {
        const hay = `${item.brandName} ${getEmergencyItemDisplayName(item)} ${item.genericName} ${item.strength} ${item.dosageForm} ${item.barcode} ${item.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    barcodeQuery,
    catalogItems,
    dateFrom,
    dateMode,
    dateTo,
    onlyUnnamed,
    onlyUnpriced,
    queryText,
    specificDate,
    todayLocal,
  ]);

  const kpis = useMemo(() => {
    const aggs = computeEmergencySaleAggregates(filteredItems);
    const pendingItems = filteredItems.filter((i) => i.titanStatus === 'pending');
    const reviewedItems = filteredItems.filter((i) => i.titanStatus === 'reviewed');
    const enteredItems = filteredItems.filter((i) => i.titanStatus === 'entered_in_titan');

    const pendingAgg = computeEmergencySaleAggregates(pendingItems);
    const enteredAgg = computeEmergencySaleAggregates(enteredItems);
    const unknownCount = filteredItems.filter((i) => i.catalogStatus === 'temporary_unknown').length;

    return {
      salesCount: filteredSales.length,
      itemsCount: filteredItems.length,
      units: aggs.totalUnits,
      pricedGross: aggs.pricedSubtotalGross,
      discount: aggs.discountTotal,
      pricedNet: aggs.pricedSubtotalNet,
      hasIncompletePrices: aggs.hasIncompletePrices,
      unpricedCount: aggs.unpricedItemsCount,
      unnamedCount: aggs.unnamedItemsCount,
      pendingCount: pendingItems.length,
      pendingNet: pendingAgg.pricedSubtotalNet,
      pendingHasIncomplete: pendingAgg.hasIncompletePrices,
      reviewedCount: reviewedItems.length,
      enteredCount: enteredItems.length,
      enteredNet: enteredAgg.pricedSubtotalNet,
      enteredHasIncomplete: enteredAgg.hasIncompletePrices,
      unknownCount,
      catalogCount: filteredCatalogItems.length,
    };
  }, [filteredCatalogItems.length, filteredItems, filteredSales.length]);

  const filtersSummaryLabel = useMemo(() => {
    const parts: string[] = [];
    if (dateMode === 'today') parts.push(`اليوم (${todayLocal})`);
    else if (dateMode === 'specific') parts.push(`تاريخ محدد: ${specificDate}`);
    else if (dateMode === 'range') parts.push(`من ${dateFrom || '—'} إلى ${dateTo || '—'}`);
    else parts.push('جميع التواريخ');

    if (onlyUnnamed) parts.push('أصناف لم تتم إضافة أسمائها');
    if (onlyUnpriced) parts.push('أصناف لم يتم تحديد أسعارها');
    if (onlyUnknown) parts.push('أصناف مؤقتة');
    return parts.join(' • ');
  }, [dateFrom, dateMode, dateTo, onlyUnknown, onlyUnnamed, onlyUnpriced, specificDate, todayLocal]);

  const handleCopyItem = async (item: EmergencySaleItem) => {
    try {
      await navigator.clipboard.writeText(
        formatEmergencyItemClipboardText(item, saleMap.get(item.saleId))
      );
      setCopiedId(item.id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleChangeTitanStatus = async (item: EmergencySaleItem, nextStatus: TitanSyncStatus) => {
    await updateEmergencySaleItemTitanStatus({
      itemId: item.id,
      nextStatus,
      actorName,
      actorUid,
    });
    await onDataChanged();
    setActionFeedback(
      `تم تحديث حالة "${getEmergencyItemDisplayName(item)}" إلى: ${translateTitanStatus(nextStatus)}`
    );
  };

  const handleBulkTitanUpdate = async (nextStatus: TitanSyncStatus) => {
    const targetIds =
      selectedItemIds.length > 0
        ? selectedItemIds
        : filteredItems.filter((i) => i.titanStatus !== nextStatus).map((i) => i.id);
    if (targetIds.length === 0) return;
    const updated = await bulkUpdateEmergencyTitanStatus({
      itemIds: targetIds,
      nextStatus,
      actorName,
      actorUid,
    });
    setSelectedItemIds([]);
    await onDataChanged();
    setActionFeedback(`تم تحديث ${updated} صنف إلى: ${translateTitanStatus(nextStatus)}`);
  };

  const toggleSelectItem = (id: string) => {
    setSelectedItemIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectCatalog = (id: string) => {
    setSelectedCatalogIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const openSingleSaleCompleteModal = (item: EmergencySaleItem) => {
    setSaleCompleteModal({
      targetItemIds: [item.id],
      title: `استكمال بيانات الصنف — ${getEmergencyItemDisplayName(item)}`,
      brandName: isEmergencyItemNamed(item) ? item.brandName : '',
      genericName: item.genericName || '',
      strength: item.strength || '',
      dosageForm: item.dosageForm || '',
      packSize: item.packSize || '',
      unitPriceText: isEmergencyPriceDefined(item) ? String(item.unitPrice) : '',
      clearPrice: false,
      itemNotes: item.itemNotes || '',
      syncToCatalog: true,
      reason: 'استكمال بيانات الصنف من سجل الطوارئ',
      submitting: false,
      error: '',
    });
  };

  const openBatchSaleCompleteModal = () => {
    const targetIds =
      selectedItemIds.length > 0
        ? selectedItemIds
        : filteredItems
            .filter((i) => !isEmergencyItemNamed(i) || !isEmergencyPriceDefined(i))
            .map((i) => i.id);
    if (targetIds.length === 0) return;
    setSaleCompleteModal({
      targetItemIds: targetIds,
      title: `استكمال جماعي لـ ${targetIds.length} صنف مباع`,
      brandName: '',
      genericName: '',
      strength: '',
      dosageForm: '',
      packSize: '',
      unitPriceText: '',
      clearPrice: false,
      itemNotes: '',
      syncToCatalog: true,
      reason: 'استكمال جماعي لبيانات الأصناف في سجل الطوارئ',
      submitting: false,
      error: '',
    });
  };

  const submitSaleCompleteModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!saleCompleteModal) return;
    const isSingle = saleCompleteModal.targetItemIds.length === 1;

    const hasTypedPrice = saleCompleteModal.unitPriceText.trim() !== '';
    const parsedPrice = parseOptionalEmergencyPrice(saleCompleteModal.unitPriceText);
    if (hasTypedPrice && parsedPrice === null) {
      setSaleCompleteModal((prev) => prev && { ...prev, error: 'أدخل سعراً رقمياً صالحاً أو اتركه فارغاً.' });
      return;
    }

    setSaleCompleteModal((prev) => prev && { ...prev, submitting: true, error: '' });
    try {
      const updates = saleCompleteModal.targetItemIds.map((itemId) => {
        if (isSingle) {
          return {
            itemId,
            brandName: saleCompleteModal.brandName,
            genericName: saleCompleteModal.genericName,
            strength: saleCompleteModal.strength,
            dosageForm: saleCompleteModal.dosageForm,
            packSize: saleCompleteModal.packSize,
            unitPrice: saleCompleteModal.clearPrice || !hasTypedPrice ? null : parsedPrice,
            priceSource:
              saleCompleteModal.clearPrice || !hasTypedPrice
                ? ('unspecified' as const)
                : ('manual' as const),
            itemNotes: saleCompleteModal.itemNotes,
          };
        }
        // Batch: only apply non-empty fields (or explicit clearPrice) so existing values on other items are never wiped
        return {
          itemId,
          ...(saleCompleteModal.brandName.trim()
            ? { brandName: saleCompleteModal.brandName.trim() }
            : {}),
          ...(saleCompleteModal.genericName.trim()
            ? { genericName: saleCompleteModal.genericName.trim() }
            : {}),
          ...(saleCompleteModal.strength.trim()
            ? { strength: saleCompleteModal.strength.trim() }
            : {}),
          ...(saleCompleteModal.dosageForm.trim()
            ? { dosageForm: saleCompleteModal.dosageForm.trim() }
            : {}),
          ...(saleCompleteModal.packSize.trim()
            ? { packSize: saleCompleteModal.packSize.trim() }
            : {}),
          ...(saleCompleteModal.clearPrice
            ? { unitPrice: null, priceSource: 'unspecified' as const }
            : hasTypedPrice
              ? { unitPrice: parsedPrice, priceSource: 'manual' as const }
              : {}),
          ...(saleCompleteModal.itemNotes.trim()
            ? { itemNotes: saleCompleteModal.itemNotes.trim() }
            : {}),
        };
      });

      const res = await completeEmergencySaleItemsBatch({
        updates,
        syncToCatalog: saleCompleteModal.syncToCatalog,
        reason: saleCompleteModal.reason,
        actorName,
        actorUid,
      });
      await onDataChanged();
      setSelectedItemIds([]);
      setSaleCompleteModal(null);
      setActionFeedback(
        `تم تحديث ${res.updatedItemsCount} صنف وإعادة احتساب ${res.updatedSalesCount} فاتورة بنجاح.`
      );
    } catch (err) {
      setSaleCompleteModal((prev) =>
        prev && {
          ...prev,
          submitting: false,
          error: err instanceof Error ? err.message : 'تعذر حفظ البيانات.',
        }
      );
    }
  };

  const openSingleCatalogModal = (cat: EmergencyCatalogItem) => {
    setCatalogCompleteModal({
      targetIds: [cat.id],
      barcodeDisplay: cat.barcode,
      brandName: cat.brandName || '',
      genericName: cat.genericName || '',
      strength: cat.strength || '',
      dosageForm: cat.dosageForm || '',
      packSize: cat.packSize || '',
      unitPriceText: isEmergencyPriceDefined(cat) ? String(cat.unitPrice) : '',
      clearPrice: false,
      notes: cat.notes || '',
      syncToUncompletedSaleItems: true,
      submitting: false,
      error: '',
    });
  };

  const openBatchCatalogModal = () => {
    const targetIds =
      selectedCatalogIds.length > 0
        ? selectedCatalogIds
        : filteredCatalogItems
            .filter((c) => !isEmergencyItemNamed(c) || !isEmergencyPriceDefined(c))
            .map((c) => c.id);
    if (targetIds.length === 0) return;
    setCatalogCompleteModal({
      targetIds,
      brandName: '',
      genericName: '',
      strength: '',
      dosageForm: '',
      packSize: '',
      unitPriceText: '',
      clearPrice: false,
      notes: '',
      syncToUncompletedSaleItems: true,
      submitting: false,
      error: '',
    });
  };

  const submitCatalogCompleteModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catalogCompleteModal) return;
    const isSingle = catalogCompleteModal.targetIds.length === 1;
    const hasTypedPrice = catalogCompleteModal.unitPriceText.trim() !== '';
    const parsedPrice = parseOptionalEmergencyPrice(catalogCompleteModal.unitPriceText);
    if (hasTypedPrice && parsedPrice === null) {
      setCatalogCompleteModal((prev) => prev && { ...prev, error: 'أدخل سعراً رقمياً صالحاً أو اتركه فارغاً.' });
      return;
    }

    setCatalogCompleteModal((prev) => prev && { ...prev, submitting: true, error: '' });
    try {
      if (isSingle) {
        const res = await updateEmergencyCatalogItem({
          id: catalogCompleteModal.targetIds[0],
          brandName: catalogCompleteModal.brandName,
          genericName: catalogCompleteModal.genericName,
          strength: catalogCompleteModal.strength,
          dosageForm: catalogCompleteModal.dosageForm,
          packSize: catalogCompleteModal.packSize,
          unitPrice: catalogCompleteModal.clearPrice || !hasTypedPrice ? null : parsedPrice,
          notes: catalogCompleteModal.notes,
          syncToUncompletedSaleItems: catalogCompleteModal.syncToUncompletedSaleItems,
          actorName,
          actorUid,
        });
        await onDataChanged();
        setCatalogCompleteModal(null);
        setActionFeedback(
          `تم تحديث بيانات الصنف المكوّد${res.updatedSaleItemsCount > 0 ? ` ومزامنة ${res.updatedSaleItemsCount} بند مبيعات غير مكتمل` : ''}.`
        );
      } else {
        const res = await updateEmergencyCatalogItemsBatch({
          itemIds: catalogCompleteModal.targetIds,
          patch: {
            ...(catalogCompleteModal.brandName.trim()
              ? { brandName: catalogCompleteModal.brandName.trim() }
              : {}),
            ...(catalogCompleteModal.genericName.trim()
              ? { genericName: catalogCompleteModal.genericName.trim() }
              : {}),
            ...(catalogCompleteModal.strength.trim()
              ? { strength: catalogCompleteModal.strength.trim() }
              : {}),
            ...(catalogCompleteModal.dosageForm.trim()
              ? { dosageForm: catalogCompleteModal.dosageForm.trim() }
              : {}),
            ...(catalogCompleteModal.packSize.trim()
              ? { packSize: catalogCompleteModal.packSize.trim() }
              : {}),
            ...(catalogCompleteModal.clearPrice
              ? { unitPrice: null }
              : hasTypedPrice
                ? { unitPrice: parsedPrice }
                : {}),
            ...(catalogCompleteModal.notes.trim() ? { notes: catalogCompleteModal.notes.trim() } : {}),
          },
          syncToUncompletedSaleItems: catalogCompleteModal.syncToUncompletedSaleItems,
          actorName,
          actorUid,
        });
        await onDataChanged();
        setSelectedCatalogIds([]);
        setCatalogCompleteModal(null);
        setActionFeedback(
          `تم التحديث الجماعي لـ ${res.updatedCatalogCount} صنف مكوّد${res.updatedSaleItemsCount > 0 ? ` ومزامنة ${res.updatedSaleItemsCount} بند مبيعات` : ''}.`
        );
      }
    } catch (err) {
      setCatalogCompleteModal((prev) =>
        prev && {
          ...prev,
          submitting: false,
          error: err instanceof Error ? err.message : 'تعذر حفظ التحديث.',
        }
      );
    }
  };

  const handleQuickAddCatalogBarcode = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = quickCatalogBarcode.trim();
    if (!raw) return;
    setQuickCatalogFeedback(null);
    try {
      const res = await saveEmergencyCatalogBarcode({
        barcode: raw,
        drugs,
        actorName,
        actorUid,
      });
      await onDataChanged();
      setQuickCatalogBarcode('');
      if (res.status === 'created') {
        setQuickCatalogFeedback({
          type: res.validation.valid ? 'success' : 'warning',
          text: res.validation.valid
            ? `تم حفظ كود الصنف بنجاح (${res.matchedBarcode})`
            : `تم حفظ كود الصنف بنجاح (${res.matchedBarcode}) — تنبيه: ${res.validation.warningAr || 'باركود غير قياسي'}`,
        });
      } else if (res.status === 'duplicate_drug' && res.matchedDrug) {
        setQuickCatalogFeedback({
          type: 'warning',
          text: `الباركود ${res.matchedBarcode} مسجل مسبقاً في موسوعة الأدوية باسم "${res.matchedDrug.brandName}" ولن يُكرر.`,
        });
      } else if (res.status === 'duplicate_catalog' && res.catalogItem) {
        setQuickCatalogFeedback({
          type: 'warning',
          text: `هذا الباركود (${res.matchedBarcode}) مكوّد مسبقاً كـ "${getEmergencyItemDisplayName(res.catalogItem)}" ولم يُنشأ سجل مكرر.`,
        });
      }
    } catch (err) {
      setQuickCatalogFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر حفظ الباركود.',
      });
    }
  };

  const openProtectedEditModal = (sale: EmergencySale) => {
    const saleItems = items.filter((i) => i.saleId === sale.id && !i.deleted);
    setEditingSale({
      sale,
      items: saleItems.map((i) => ({
        id: i.id,
        drugId: i.drugId,
        emergencyCatalogId: i.emergencyCatalogId ?? null,
        brandName: isEmergencyItemNamed(i) ? i.brandName : '',
        genericName: i.genericName,
        strength: i.strength,
        dosageForm: i.dosageForm,
        packSize: i.packSize,
        barcode: i.barcode,
        hasBarcode: i.hasBarcode,
        unitPriceText: isEmergencyPriceDefined(i) ? String(i.unitPrice) : '',
        savedReferencePrice: i.savedReferencePrice,
        quantity: i.quantity,
        lineDiscount: i.lineDiscount,
        catalogStatus: i.catalogStatus,
        priceSource: i.priceSource,
        priceSourceNote: i.priceSourceNote,
        priceSourceUrl: i.priceSourceUrl,
        priceCheckedAt: i.priceCheckedAt,
        itemNotes: i.itemNotes || '',
        titanStatus: i.titanStatus,
        titanReviewedAt: i.titanReviewedAt,
        titanEnteredAt: i.titanEnteredAt,
        titanUpdatedBy: i.titanUpdatedBy,
      })),
      notes: sale.notes,
      reason: '',
      error: '',
      submitting: false,
    });
  };

  const submitProtectedEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSale) return;
    setEditingSale((prev) => prev && { ...prev, submitting: true, error: '' });
    try {
      const preparedItems = editingSale.items.map((row) => {
        const parsedPrice = parseOptionalEmergencyPrice(row.unitPriceText);
        if (row.unitPriceText.trim() !== '' && parsedPrice === null) {
          throw new Error(`سعر غير صالح للصنف ${row.brandName || row.barcode || ''}`);
        }
        return {
          id: row.id,
          drugId: row.drugId,
          emergencyCatalogId: row.emergencyCatalogId,
          brandName: row.brandName,
          genericName: row.genericName,
          strength: row.strength,
          dosageForm: row.dosageForm,
          packSize: row.packSize,
          barcode: row.barcode,
          hasBarcode: row.hasBarcode,
          unitPrice: parsedPrice,
          savedReferencePrice: row.savedReferencePrice,
          quantity: row.quantity,
          lineDiscount: parsedPrice === null ? 0 : row.lineDiscount,
          catalogStatus: row.catalogStatus,
          priceSource:
            parsedPrice === null
              ? ('unspecified' as const)
              : row.priceSource === 'unspecified'
                ? ('manual' as const)
                : row.priceSource,
          priceSourceNote: row.priceSourceNote,
          priceSourceUrl: row.priceSourceUrl,
          priceCheckedAt: row.priceCheckedAt,
          itemNotes: row.itemNotes,
          titanStatus: row.titanStatus,
          titanReviewedAt: row.titanReviewedAt,
          titanEnteredAt: row.titanEnteredAt,
          titanUpdatedBy: row.titanUpdatedBy,
        };
      });

      await updateEmergencySaleProtected({
        saleId: editingSale.sale.id,
        items: preparedItems,
        notes: editingSale.notes,
        reason: editingSale.reason,
        actorName,
        actorUid,
      });
      await onDataChanged();
      setActionFeedback(`تم حفظ التعديل المحمي للفاتورة ${editingSale.sale.receiptNumber} وتوثيقه في سجل التدقيق.`);
      setEditingSale(null);
    } catch (err) {
      setEditingSale((prev) =>
        prev && {
          ...prev,
          submitting: false,
          error: err instanceof Error ? err.message : 'تعذر تعديل الفاتورة.',
        }
      );
    }
  };

  const submitProtectedDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deletingSale) return;
    const target = deletingSale;
    if (!target.reason.trim()) {
      setDeletingSale((prev) => prev && { ...prev, error: 'يرجى إدخال سبب الحذف أولاً لسجل التدقيق.' });
      return;
    }

    await requestDelete({
      itemName: `فاتورة ${target.sale.receiptNumber}`,
      itemType: 'فاتورة مبيعات طوارئ (حذف محمي مع أرشفة تدقيق)',
      impactNote: 'تُحفظ نسخة تدقيق كاملة وسبب الحذف في السجل المحاسبي ولا تضيع بيانات المراجعة.',
      outcomeNote: 'سيتم تنفيذ الحذف المحمي للفاتورة مع الاحتفاظ بسجل التدقيق والسبب.',
      recoverable: false,
      successMessage: `تم الحذف المحمي للفاتورة ${target.sale.receiptNumber} بنجاح مع حفظ سجل التدقيق`,
      onConfirm: async () => {
        setDeletingSale((prev) => prev && { ...prev, submitting: true, error: '' });
        try {
          await deleteEmergencySaleProtected({
            saleId: target.sale.id,
            reason: target.reason,
            actorName,
            actorUid,
          });
          await onDataChanged();
          setActionFeedback(
            `تم الحذف المحمي للفاتورة ${target.sale.receiptNumber} مع الاحتفاظ بسجل التدقيق والسبب.`
          );
          setDeletingSale(null);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'تعذر حذف الفاتورة.';
          setDeletingSale((prev) => prev && { ...prev, submitting: false, error: msg });
          throw new Error(msg);
        }
      },
    });
  };

  const matchingDrugsForLink = useMemo(() => {
    const q = linkSearch.trim().toLowerCase();
    return drugs
      .filter((d) => {
        if (!q) return true;
        return (
          d.brandName.toLowerCase().includes(q) ||
          d.genericName.toLowerCase().includes(q) ||
          d.barcode?.toLowerCase().includes(q) ||
          d.barcodes?.some((bc) => bc.code.toLowerCase().includes(q))
        );
      })
      .slice(0, 12);
  }, [drugs, linkSearch]);

  const uncompletedFilteredSaleItemsCount = useMemo(
    () =>
      filteredItems.filter((i) => !isEmergencyItemNamed(i) || !isEmergencyPriceDefined(i)).length,
    [filteredItems]
  );

  const uncompletedFilteredCatalogCount = useMemo(
    () =>
      filteredCatalogItems.filter((c) => !isEmergencyItemNamed(c) || !isEmergencyPriceDefined(c))
        .length,
    [filteredCatalogItems]
  );

  return (
    <div className="space-y-5">
      {/* Header & Main Actions */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-sky-500/10 text-sky-700 dark:text-sky-400 border border-sky-500/25 flex items-center justify-center shrink-0">
              <ClipboardCheck className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                سجل مبيعات الطوارئ والأصناف المكوّدة ومطابقة تيتان
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-0.5">
                مراجعة شاملة للمبيعات والأصناف المكوّدة بالباركود، مع تصفية الأصناف غير المكتملة واستكمال أسمائها وأسعارها فردياً أو جماعياً وتصديرها لتيتان.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenPos}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white"
            >
              <BarcodeCartIcon className="w-4 h-4" />
              العودة لكاشير الطوارئ
            </button>

            <button
              type="button"
              onClick={() => setReviewMode((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border ${
                reviewMode
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200 border-blue-200 dark:border-blue-800'
              }`}
            >
              <CheckSquare className="w-4 h-4" />
              مراجعة مبيعات الطوارئ
            </button>

            <button
              type="button"
              disabled={filteredItems.length === 0}
              onClick={() =>
                triggerEmergencyReportPrint({
                  mode: 'titan_sheet',
                  title: 'كشف مبيعات الطوارئ للإدخال في نظام تيتان المحاسبي',
                  subtitle: 'يحتوي على جميع الأصناف والباركودات الحقيقية القابلة للمسح المباشر',
                  filtersSummary: filtersSummaryLabel,
                  sales: filteredSales,
                  items: filteredItems,
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-50 text-white"
            >
              <Printer className="w-4 h-4" />
              طباعة كشف المبيعات لإدخالها في تيتان
            </button>

            <button
              type="button"
              disabled={viewMode === 'catalog' ? filteredCatalogItems.length === 0 : filteredItems.length === 0}
              onClick={() => {
                if (viewMode === 'catalog') {
                  exportEmergencyCatalogXlsx({ catalogItems: filteredCatalogItems });
                } else {
                  exportEmergencySalesXlsx({
                    sales: filteredSales,
                    items: filteredItems,
                    title: `تقرير مبيعات الطوارئ (${filtersSummaryLabel})`,
                  });
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white"
            >
              <FileSpreadsheet className="w-4 h-4" />
              {viewMode === 'catalog' ? 'تصدير المكوّدة إلى Excel' : 'تصدير المبيعات إلى Excel (.xlsx)'}
            </button>

            <button
              type="button"
              disabled={filteredItems.length === 0}
              onClick={() => exportEmergencySalesCsv({ items: filteredItems })}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-800 dark:text-slate-100"
            >
              <Download className="w-4 h-4" />
              CSV
            </button>

            <button
              type="button"
              disabled={filteredItems.length === 0}
              onClick={() =>
                triggerEmergencyReportPrint({
                  mode: 'daily_report',
                  title: 'التقرير اليومي لمبيعات الطوارئ (PDF / طباعة)',
                  filtersSummary: filtersSummaryLabel,
                  sales: filteredSales,
                  items: filteredItems,
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-800 dark:text-slate-100"
            >
              <FileText className="w-4 h-4" />
              طباعة / PDF التقرير
            </button>

            <button
              type="button"
              onClick={() => setShowAuditDrawer((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              <History className="w-4 h-4" />
              سجل التدقيق ({audits.length})
            </button>
          </div>
        </div>
      </div>

      {/* Action Feedback */}
      {actionFeedback && (
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
          <span>{actionFeedback}</span>
          <button type="button" onClick={() => setActionFeedback('')}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPIs Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500">صافي المبيعات</div>
          {kpis.hasIncompletePrices ? (
            <>
              <div className="text-sm sm:text-base font-extrabold text-amber-700 dark:text-amber-400 mt-0.5">
                الإجمالي غير مكتمل
              </div>
              <div className="text-[10px] text-slate-500">
                مجموع المسعّر: {kpis.pricedNet.toFixed(2)} ر.س • {kpis.unpricedCount} بدون سعر
              </div>
            </>
          ) : (
            <>
              <div className="text-lg font-extrabold text-emerald-700 dark:text-emerald-400 mt-0.5">
                {kpis.pricedNet.toFixed(2)} ر.س
              </div>
              <div className="text-[10px] text-slate-400">
                قبل الخصم {kpis.pricedGross.toFixed(2)} • خصم {kpis.discount.toFixed(2)}
              </div>
            </>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500">الفواتير / الوحدات</div>
          <div className="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
            {kpis.salesCount} / {kpis.units}
          </div>
          <div className="text-[10px] text-slate-400">
            {kpis.itemsCount} بند • {kpis.catalogCount} مكوّد
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/50 rounded-xl p-3.5">
          <div className="text-[11px] text-rose-600 dark:text-rose-400">بانتظار الإدخال في تيتان</div>
          <div className="text-lg font-extrabold text-rose-700 dark:text-rose-400 mt-0.5">
            {kpis.pendingCount} صنف
          </div>
          <div className="text-[10px] text-slate-500">
            {kpis.pendingHasIncomplete
              ? `مسعّر: ${kpis.pendingNet.toFixed(2)} ر.س (غير مكتمل)`
              : `${kpis.pendingNet.toFixed(2)} ر.س`}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-900/50 rounded-xl p-3.5">
          <div className="text-[11px] text-blue-600 dark:text-blue-400">تمت مراجعته</div>
          <div className="text-lg font-extrabold text-blue-700 dark:text-blue-300 mt-0.5">
            {kpis.reviewedCount} صنف
          </div>
          <div className="text-[10px] text-slate-500">جاهز لإدخال تيتان</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900/50 rounded-xl p-3.5">
          <div className="text-[11px] text-emerald-700 dark:text-emerald-400">تم إدخاله في تيتان</div>
          <div className="text-lg font-extrabold text-emerald-700 dark:text-emerald-400 mt-0.5">
            {kpis.enteredCount} صنف
          </div>
          <div className="text-[10px] text-slate-500">
            {kpis.enteredHasIncomplete
              ? `مسعّر: ${kpis.enteredNet.toFixed(2)} ر.س`
              : `${kpis.enteredNet.toFixed(2)} ر.س (محفوظ دائم)`}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-900/50 rounded-xl p-3.5">
          <div className="text-[11px] text-amber-700 dark:text-amber-400">بيانات غير مكتملة / مؤقتة</div>
          <div className="text-lg font-extrabold text-amber-700 dark:text-amber-400 mt-0.5">
            {kpis.unnamedCount} / {kpis.unpricedCount}
          </div>
          <div className="text-[10px] text-slate-500">
            بدون اسم / بدون سعر ({kpis.unknownCount} مؤقت)
          </div>
        </div>
      </div>

      {/* Filters & View Mode Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1 ml-1">
              <Calendar className="w-3.5 h-3.5" /> الفترة:
            </span>
            {(
              [
                ['today', 'اليوم'],
                ['all', 'كل السجل'],
                ['specific', 'تاريخ محدد'],
                ['range', 'نطاق تاريخ'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setDateMode(id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  dateMode === id
                    ? 'bg-slate-900 dark:bg-sky-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}

            {dateMode === 'specific' && (
              <input
                type="date"
                value={specificDate}
                onChange={(e) => setSpecificDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
              />
            )}

            {dateMode === 'range' && (
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
                <span className="text-xs text-slate-400">إلى</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setViewMode('items')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                viewMode === 'items'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              كشف الأصناف لتيتان ({filteredItems.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('receipts')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                viewMode === 'receipts'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              الفواتير ({filteredSales.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('catalog')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                viewMode === 'catalog'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              الأصناف المكوّدة ({filteredCatalogItems.length})
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="بحث باسم الدواء أو رقم الفاتورة أو الملاحظات..."
              className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
            />
          </div>

          <div className="md:col-span-3 relative">
            <Barcode className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              dir="ltr"
              value={barcodeQuery}
              onChange={(e) => setBarcodeQuery(e.target.value)}
              placeholder="بحث برقم الباركود..."
              className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono"
            />
          </div>

          <div className="md:col-span-5 flex flex-wrap items-center gap-2">
            {viewMode !== 'catalog' && (
              <select
                value={titanFilter}
                onChange={(e) => setTitanFilter(e.target.value as 'all' | TitanSyncStatus)}
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold"
              >
                <option value="all">كل حالات تيتان</option>
                <option value="pending">لم يتم إدخاله في تيتان</option>
                <option value="reviewed">تمت مراجعته</option>
                <option value="entered_in_titan">تم إدخاله في تيتان</option>
              </select>
            )}

            <label className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/30 text-xs font-semibold text-indigo-900 dark:text-indigo-200 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyUnnamed}
                onChange={(e) => setOnlyUnnamed(e.target.checked)}
                className="rounded"
              />
              أصناف لم تتم إضافة أسمائها
            </label>

            <label className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 text-xs font-semibold text-rose-900 dark:text-rose-200 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyUnpriced}
                onChange={(e) => setOnlyUnpriced(e.target.checked)}
                className="rounded"
              />
              أصناف لم يتم تحديد أسعارها
            </label>

            {viewMode !== 'catalog' && (
              <label className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-xs font-semibold text-amber-900 dark:text-amber-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyUnknown}
                  onChange={(e) => setOnlyUnknown(e.target.checked)}
                  className="rounded"
                />
                مؤقتة فقط
              </label>
            )}
          </div>
        </div>

        {/* Batch Completion & Review Toolbar for Sold Items */}
        {viewMode === 'items' &&
          filteredItems.length > 0 &&
          (reviewMode || selectedItemIds.length > 0 || uncompletedFilteredSaleItemsCount > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800 bg-blue-50/60 dark:bg-blue-950/20 p-3 rounded-xl">
              <div className="flex items-center gap-2 text-xs font-bold text-blue-900 dark:text-blue-200">
                <Filter className="w-4 h-4" />
                <span>
                  {selectedItemIds.length > 0
                    ? `تم تحديد ${selectedItemIds.length} صنف مباع`
                    : `الأصناف الظاهرة: ${filteredItems.length} (${uncompletedFilteredSaleItemsCount} غير مكتمل)`}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {uncompletedFilteredSaleItemsCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedItemIds(
                        filteredItems
                          .filter((i) => !isEmergencyItemNamed(i) || !isEmergencyPriceDefined(i))
                          .map((i) => i.id)
                      )
                    }
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700"
                  >
                    تحديد غير المكتملة ({uncompletedFilteredSaleItemsCount})
                  </button>
                )}

                {(selectedItemIds.length > 0 || uncompletedFilteredSaleItemsCount > 0) && (
                  <button
                    type="button"
                    onClick={openBatchSaleCompleteModal}
                    className="px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-1"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    استكمال جماعي للبيانات والأسعار (
                    {selectedItemIds.length > 0
                      ? selectedItemIds.length
                      : uncompletedFilteredSaleItemsCount}
                    )
                  </button>
                )}

                {reviewMode && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleBulkTitanUpdate('reviewed')}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white"
                    >
                      اعتماد كمراجَع
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleBulkTitanUpdate('entered_in_titan')}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
                    >
                      تحديد: تم إدخاله في تيتان
                    </button>
                  </>
                )}

                {selectedItemIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedItemIds([])}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300"
                  >
                    إلغاء التحديد
                  </button>
                )}
              </div>
            </div>
          )}

        {/* Batch Completion Toolbar for Catalog Items */}
        {viewMode === 'catalog' &&
          filteredCatalogItems.length > 0 &&
          (selectedCatalogIds.length > 0 || uncompletedFilteredCatalogCount > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800 bg-indigo-50/60 dark:bg-indigo-950/20 p-3 rounded-xl">
              <div className="flex items-center gap-2 text-xs font-bold text-indigo-900 dark:text-indigo-200">
                <PackagePlus className="w-4 h-4" />
                <span>
                  {selectedCatalogIds.length > 0
                    ? `تم تحديد ${selectedCatalogIds.length} صنف مكوّد`
                    : `الأصناف المكوّدة الظاهرة: ${filteredCatalogItems.length} (${uncompletedFilteredCatalogCount} غير مكتمل)`}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {uncompletedFilteredCatalogCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedCatalogIds(
                        filteredCatalogItems
                          .filter((c) => !isEmergencyItemNamed(c) || !isEmergencyPriceDefined(c))
                          .map((c) => c.id)
                      )
                    }
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700"
                  >
                    تحديد غير المكتملة ({uncompletedFilteredCatalogCount})
                  </button>
                )}
                <button
                  type="button"
                  onClick={openBatchCatalogModal}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-1"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  استكمال جماعي للمكوّدة (
                  {selectedCatalogIds.length > 0
                    ? selectedCatalogIds.length
                    : uncompletedFilteredCatalogCount}
                  )
                </button>
                {selectedCatalogIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedCatalogIds([])}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300"
                  >
                    إلغاء التحديد
                  </button>
                )}
              </div>
            </div>
          )}
      </div>

      {/* Audit Drawer */}
      {showAuditDrawer && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3 shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-sky-600" />
              سجل التدقيق المحمي غير القابل للتعديل (عمليات الحفظ والتعديل والحذف والاستكمال وتيتان)
            </h3>
            <button type="button" onClick={() => setShowAuditDrawer(false)}>
              <X className="w-4 h-4 text-slate-500" />
            </button>
          </div>
          {audits.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">لا توجد عمليات مسجلة في سجل التدقيق بعد.</p>
          ) : (
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {audits.slice(0, 60).map((a) => (
                <div key={a.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                  <div>
                    <span className="font-bold text-slate-900 dark:text-white">{a.summary}</span>
                    {a.reason && (
                      <div className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
                        السبب: {a.reason}
                      </div>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono shrink-0">
                    {a.actorName} • {a.timestamp.slice(0, 19).replace('T', ' ')}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main Content Area: Catalog Tab vs Items Checklist vs Receipts */}
      {viewMode === 'catalog' ? (
        <div className="space-y-4">
          {/* Quick Barcode-Only Add Form in Catalog Tab */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm space-y-3">
            <form onSubmit={handleQuickAddCatalogBarcode} className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Barcode className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  dir="ltr"
                  value={quickCatalogBarcode}
                  onChange={(e) => setQuickCatalogBarcode(e.target.value)}
                  placeholder="أدخل أو امسح رقم باركود لحفظه مباشرة بدون اسم أو سعر..."
                  className="w-full pr-9 pl-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono"
                />
              </div>
              <button
                type="submit"
                disabled={!quickCatalogBarcode.trim()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white shrink-0"
              >
                <PackagePlus className="w-4 h-4" />
                حفظ الباركود فوراً
              </button>
            </form>

            {quickCatalogFeedback && (
              <div
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold border ${
                  quickCatalogFeedback.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                    : quickCatalogFeedback.type === 'warning'
                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                      : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                }`}
              >
                {quickCatalogFeedback.text}
              </div>
            )}
          </div>

          {filteredCatalogItems.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-10 text-center">
              <PackagePlus className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
              <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                لا توجد أصناف مكوّدة مطابقة للفلاتر الحالية
              </p>
              <p className="text-xs text-slate-500 mt-1">
                يمكنك مسح باركود أي صنف وحفظه فوراً أعلاه أو من شاشة تكويد الأصناف في كاشير الطوارئ.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredCatalogItems.map((cat) => {
                const isSelected = selectedCatalogIds.includes(cat.id);
                const named = isEmergencyItemNamed(cat);
                const priceDefined = isEmergencyPriceDefined(cat);
                const barcodeCheck = validateEmergencyBarcode(cat.barcode);
                const barcodeIsValid = Boolean(cat.barcodeValid && barcodeCheck.valid);
                const specs = [cat.strength, cat.dosageForm, cat.packSize].filter(Boolean).join(' • ');

                return (
                  <div
                    key={cat.id}
                    className={`bg-white dark:bg-slate-900 border rounded-2xl p-4 shadow-sm transition ${
                      isSelected
                        ? 'border-indigo-500 ring-2 ring-indigo-500/20'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
                      <div className="lg:col-span-6 space-y-1.5">
                        <div className="flex items-start gap-2.5">
                          <button
                            type="button"
                            onClick={() => toggleSelectCatalog(cat.id)}
                            className="mt-1 text-indigo-600 shrink-0"
                          >
                            {isSelected ? <CheckSquare className="w-5 h-5" /> : <Square className="w-5 h-5" />}
                          </button>

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-base text-slate-900 dark:text-white">
                                {named ? cat.brandName : getEmergencyItemDisplayName(cat)}
                              </span>

                              {!named && (
                                <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                                  لم تتم إضافة الاسم
                                </span>
                              )}

                              {!priceDefined ? (
                                <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                                  السعر غير محدد
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                  {Number(cat.unitPrice).toFixed(2)} ر.س
                                </span>
                              )}

                              {!barcodeIsValid && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                  <AlertTriangle className="w-3 h-3" />
                                  باركود غير قياسي
                                </span>
                              )}
                            </div>

                            <div className="text-xs text-slate-600 dark:text-slate-400 flex flex-wrap gap-x-3 gap-y-0.5">
                              <span>العلمي: {cat.genericName || '—'}</span>
                              <span>التركيز والشكل: {specs || '—'}</span>
                              <span className="font-mono">
                                الإضافة: {cat.addedDateDisplay} • {cat.addedTimeLocal}
                              </span>
                            </div>

                            {cat.notes && (
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                ملاحظات: {cat.notes}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="lg:col-span-3 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl p-2">
                        {barcodeIsValid ? (
                          <RealBarcodeDisplay
                            code={cat.barcode}
                            brandName={named ? cat.brandName : undefined}
                            strength={cat.strength}
                            dosageForm={cat.dosageForm}
                            compact
                            showActions={false}
                          />
                        ) : (
                          <div className="text-center py-2 px-2 space-y-1">
                            <div className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              لا يمكن توليد باركود قياسي
                            </div>
                            <div className="font-mono text-xs text-slate-800 dark:text-slate-200 break-all" dir="ltr">
                              {cat.barcode}
                            </div>
                            {(cat.barcodeWarning || barcodeCheck.warningAr) && (
                              <div className="text-[10px] text-amber-700 dark:text-amber-400">
                                {cat.barcodeWarning || barcodeCheck.warningAr}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="lg:col-span-3 flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openSingleCatalogModal(cat)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          استكمال / تعديل
                        </button>

                        <button
                          type="button"
                          onClick={() => onCreateDrugWithBarcode(cat.barcode)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                        >
                          <FilePlus2 className="w-3.5 h-3.5" />
                          إنشاء ملف دواء
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            void requestDelete({
                              itemName: cat.barcode || cat.brandName || 'صنف مكوّد',
                              itemType: 'صنف طوارئ مكوّد بالباركود',
                              impactNote: 'لن تُحذف الفواتير السابقة التي احتوت على هذا الصنف.',
                              recoverable: false,
                              onConfirm: async () => {
                                await deleteEmergencyCatalogItem(cat.id);
                                await onDataChanged();
                                setActionFeedback(`تم حذف الكود ${cat.barcode} من أصناف الطوارئ المكوّدة.`);
                              },
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          حذف
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-10 text-center">
          <ClipboardCheck className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
          <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
            لا توجد مبيعات طوارئ مطابقة للفلاتر الحالية
          </p>
          <p className="text-xs text-slate-500 mt-1">
            يمكنك التبديل إلى "كل السجل" أو "الأصناف المكوّدة" أو تسجيل عملية بيع جديدة من كاشير الطوارئ.
          </p>
        </div>
      ) : viewMode === 'items' ? (
        <div className="space-y-3">
          {filteredItems.map((item) => {
            const isSelected = selectedItemIds.includes(item.id);
            const named = isEmergencyItemNamed(item);
            const priceDefined = isEmergencyPriceDefined(item);
            const displayName = getEmergencyItemDisplayName(item);
            const barcodeCheck =
              item.hasBarcode && item.barcode.trim()
                ? validateEmergencyBarcode(item.barcode.trim())
                : null;
            const barcodeIsValid = Boolean(
              item.hasBarcode &&
                item.barcode.trim() &&
                barcodeCheck?.valid &&
                item.barcodeValid !== false
            );
            const specs = [item.strength, item.dosageForm, item.packSize].filter(Boolean).join(' • ');

            return (
              <div
                key={item.id}
                className={`bg-white dark:bg-slate-900 border rounded-2xl p-4 shadow-sm transition ${
                  isSelected
                    ? 'border-blue-500 ring-2 ring-blue-500/20'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
                  {/* Left: Checkbox + 14 Fields Summary */}
                  <div className="lg:col-span-6 space-y-1.5">
                    <div className="flex items-start gap-2.5">
                      <button
                        type="button"
                        onClick={() => toggleSelectItem(item.id)}
                        className="mt-1 text-blue-600 shrink-0"
                        title="تحديد الصنف للاستكمال أو المراجعة الجماعية"
                      >
                        {isSelected ? <CheckSquare className="w-5 h-5" /> : <Square className="w-5 h-5" />}
                      </button>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setInspectItem(item)}
                            className="font-bold text-base text-slate-900 dark:text-white hover:text-sky-600 text-right"
                          >
                            {displayName}
                          </button>

                          {!named && (
                            <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                              بدون اسم
                            </span>
                          )}

                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold ${
                              item.catalogStatus === 'in_database'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                                : 'bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                            }`}
                          >
                            <Database className="w-3 h-3" />
                            {translateCatalogStatus(item.catalogStatus)}
                          </span>

                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold border ${
                              priceDefined
                                ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                            }`}
                          >
                            <Tag className="w-3 h-3" />
                            {translatePriceSource(item.priceSource)}
                          </span>

                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold ${
                              item.titanStatus === 'entered_in_titan'
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300 dark:bg-emerald-900/50 dark:text-emerald-200 dark:border-emerald-700'
                                : item.titanStatus === 'reviewed'
                                  ? 'bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800'
                                  : 'bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
                            }`}
                          >
                            {item.titanStatus === 'entered_in_titan' ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : (
                              <Clock className="w-3 h-3" />
                            )}
                            {translateTitanStatus(item.titanStatus)}
                          </span>
                        </div>

                        <div className="text-xs text-slate-600 dark:text-slate-400 flex flex-wrap gap-x-3 gap-y-0.5">
                          <span>العلمي: {item.genericName || '—'}</span>
                          <span>التركيز والشكل: {specs || '—'}</span>
                          <span className="font-mono">الفاتورة: {item.receiptNumber}</span>
                          <span className="font-mono">
                            التاريخ: {item.saleDateDisplay} • الوقت: {item.saleTimeLocal}
                          </span>
                        </div>

                        {/* Numbers row: unitPrice, qty, gross, discount, net */}
                        <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                          <span>
                            سعر الوحدة:{' '}
                            <strong className={priceDefined ? '' : 'text-rose-600 dark:text-rose-400'}>
                              {priceDefined ? `${Number(item.unitPrice).toFixed(2)} ر.س` : 'السعر غير محدد'}
                            </strong>
                          </span>
                          <span>
                            الكمية: <strong>{item.quantity}</strong>
                          </span>
                          <span>
                            الإجمالي:{' '}
                            <strong>
                              {priceDefined && item.grossTotal !== null
                                ? item.grossTotal.toFixed(2)
                                : 'غير محسوب'}
                            </strong>
                          </span>
                          {priceDefined && (
                            <span>
                              الخصم: <strong className="text-rose-600">{item.lineDiscount.toFixed(2)}</strong>
                            </span>
                          )}
                          <span
                            className={`font-extrabold ${
                              priceDefined
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            الصافي:{' '}
                            {priceDefined && item.netTotal !== null
                              ? `${item.netTotal.toFixed(2)} ر.س`
                              : 'غير محسوب'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Middle: Genuine Scannable Barcode or Invalid/Manual Notice */}
                  <div className="lg:col-span-3 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl p-2">
                    {item.hasBarcode && item.barcode ? (
                      barcodeIsValid ? (
                        <RealBarcodeDisplay
                          code={item.barcode}
                          brandName={named ? item.brandName : undefined}
                          strength={item.strength}
                          dosageForm={item.dosageForm}
                          compact
                          showActions={false}
                        />
                      ) : (
                        <div className="text-center py-2 px-2 space-y-1">
                          <div className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            تنبيه: باركود غير قياسي
                          </div>
                          <div className="font-mono text-xs text-slate-800 dark:text-slate-200 break-all" dir="ltr">
                            {item.barcode}
                          </div>
                          {(item.barcodeWarning || barcodeCheck?.warningAr) && (
                            <div className="text-[10px] text-amber-700 dark:text-amber-400">
                              {item.barcodeWarning || barcodeCheck?.warningAr}
                            </div>
                          )}
                        </div>
                      )
                    ) : (
                      <div className="text-xs text-center text-slate-500 py-2">
                        بدون باركود (إدخال يدوي)
                      </div>
                    )}
                  </div>

                  {/* Right: Titan, Completion & Linking Actions */}
                  <div className="lg:col-span-3 flex flex-wrap items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => openSingleSaleCompleteModal(item)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold ${
                        !named || !priceDefined
                          ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                          : 'bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                      }`}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      {!named || !priceDefined ? 'استكمال الاسم / السعر' : 'تعديل البيانات'}
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleCopyItem(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                    >
                      {copiedId === item.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedId === item.id ? 'نُسخ' : 'نسخ'}
                    </button>

                    <button
                      type="button"
                      onClick={() => setInspectItem(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      التفاصيل
                    </button>

                    {item.titanStatus !== 'entered_in_titan' ? (
                      <>
                        {item.titanStatus === 'pending' && (
                          <button
                            type="button"
                            onClick={() => void handleChangeTitanStatus(item, 'reviewed')}
                            className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-blue-600 hover:bg-blue-700 text-white"
                          >
                            مراجعة
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleChangeTitanStatus(item, 'entered_in_titan')}
                          className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
                        >
                          تم إدخاله في تيتان
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleChangeTitanStatus(item, 'pending')}
                        className="px-2 py-1.5 rounded-lg text-[11px] font-medium text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        تراجع
                      </button>
                    )}

                    {item.catalogStatus === 'temporary_unknown' && (
                      <div className="w-full flex justify-end gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setLinkingItem(item);
                            setLinkSearch(item.brandName || item.barcode);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800"
                        >
                          <Link2 className="w-3 h-3" />
                          ربط بدواء موجود
                        </button>
                        {item.hasBarcode && item.barcode && (
                          <button
                            type="button"
                            onClick={() => onCreateDrugWithBarcode(item.barcode)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800"
                          >
                            <FilePlus2 className="w-3 h-3" />
                            إنشاء ملف الدواء
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Receipts Grouped View with Protected Edit & Delete */
        <div className="space-y-4">
          {filteredSales.map((sale) => {
            const saleItems = filteredItems.filter((i) => i.saleId === sale.id);
            const incompleteInvoice = Boolean(sale.hasIncompletePrices || sale.netTotal === null);
            return (
              <div
                key={sale.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-extrabold text-base text-slate-900 dark:text-white">
                        {sale.receiptNumber}
                      </span>
                      {sale.status === 'edited' && (
                        <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                          معدّلة: {sale.lastEditReason}
                        </span>
                      )}
                      {incompleteInvoice && (
                        <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                          أصناف بدون سعر ({sale.unpricedItemsCount ?? 0})
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                      التاريخ: {sale.saleDateDisplay} • الوقت: {sale.saleTimeLocal} • المسجل: {sale.createdByName}
                    </div>
                    {sale.notes && (
                      <div className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                        ملاحظات: {sale.notes}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="text-left ml-3">
                      <div className="text-[11px] text-slate-500">
                        {sale.itemCount} صنف / {sale.totalUnits} وحدة
                      </div>
                      {incompleteInvoice ? (
                        <>
                          <div className="text-sm sm:text-base font-extrabold text-amber-700 dark:text-amber-400">
                            الإجمالي غير مكتمل
                          </div>
                          <div className="text-[10px] text-slate-500">
                            مجموع المسعّر: {(sale.pricedSubtotalNet ?? 0).toFixed(2)} ر.س
                          </div>
                        </>
                      ) : (
                        <div className="text-lg font-extrabold text-emerald-700 dark:text-emerald-400">
                          {Number(sale.netTotal).toFixed(2)} ر.س
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        triggerEmergencyReportPrint({
                          mode: 'receipt',
                          title: `إيصال طوارئ — ${sale.receiptNumber}`,
                          subtitle: `التاريخ: ${sale.saleDateDisplay} • الوقت: ${sale.saleTimeLocal}`,
                          sales: [sale],
                          items: items.filter((i) => i.saleId === sale.id && !i.deleted),
                        })
                      }
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      طباعة الإيصال
                    </button>

                    <button
                      type="button"
                      onClick={() => openProtectedEditModal(sale)}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      تعديل محمي
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setDeletingSale({ sale, reason: '', error: '', submitting: false })
                      }
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      حذف محمي
                    </button>
                  </div>
                </div>

                {/* Items inside Receipt */}
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {saleItems.map((it) => {
                    const itNamed = isEmergencyItemNamed(it);
                    const itPriceDefined = isEmergencyPriceDefined(it);
                    return (
                      <div
                        key={it.id}
                        onClick={() => setInspectItem(it)}
                        className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 px-2 rounded-lg cursor-pointer"
                      >
                        <div className="min-w-0 flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {getEmergencyItemDisplayName(it)}
                          </span>
                          {!itNamed && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 text-[10px]">
                              بدون اسم
                            </span>
                          )}
                          {it.genericName && (
                            <span className="text-slate-500">({it.genericName})</span>
                          )}
                          <span className="font-mono text-slate-500" dir="ltr">
                            {it.hasBarcode && it.barcode ? it.barcode : 'بدون باركود'}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          {itPriceDefined ? (
                            <>
                              <span>{it.quantity} × {Number(it.unitPrice).toFixed(2)}</span>
                              {it.lineDiscount > 0 && (
                                <span className="text-rose-600">-{it.lineDiscount.toFixed(2)}</span>
                              )}
                              <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                {Number(it.netTotal).toFixed(2)} ر.س
                              </span>
                            </>
                          ) : (
                            <>
                              <span className="text-rose-600 dark:text-rose-400 font-semibold">
                                {it.quantity} × السعر غير محدد
                              </span>
                              <button
                                type="button"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  openSingleSaleCompleteModal(it);
                                }}
                                className="px-2 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-bold"
                              >
                                تحديد السعر
                              </button>
                            </>
                          )}
                          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px]">
                            {translateTitanStatus(it.titanStatus)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Item Full Inspection Modal */}
      <EmergencyItemInspectModal
        item={inspectItem}
        sale={inspectItem ? saleMap.get(inspectItem.saleId) : undefined}
        onClose={() => setInspectItem(null)}
        onOpenDrugDetail={onOpenDrugDetail}
        onLinkExistingDrug={(item) => {
          setInspectItem(null);
          setLinkingItem(item);
          setLinkSearch(item.brandName || item.barcode);
        }}
        onCreateDrugProfile={(item) => {
          setInspectItem(null);
          onCreateDrugWithBarcode(item.barcode);
        }}
        onCompleteItem={(item) => {
          setInspectItem(null);
          openSingleSaleCompleteModal(item);
        }}
        onChangeTitanStatus={(item, nextStatus) => {
          void handleChangeTitanStatus(item, nextStatus);
          setInspectItem((prev) =>
            prev && prev.id === item.id ? { ...prev, titanStatus: nextStatus } : prev
          );
        }}
      />

      {/* Sold Items Single / Batch Complete Modal */}
      {saleCompleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4">
          <form
            onSubmit={submitSaleCompleteModal}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {saleCompleteModal.title}
                </h3>
                {saleCompleteModal.targetItemIds.length > 1 && (
                  <p className="text-xs text-slate-500 mt-0.5">
                    سيتم تطبيق الحقول المكتوبة فقط على جميع الأصناف المحددة دون مسح الحقول الفارغة.
                  </p>
                )}
              </div>
              <button type="button" onClick={() => setSaleCompleteModal(null)}>
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">الاسم التجاري (اختياري)</label>
                <input
                  type="text"
                  value={saleCompleteModal.brandName}
                  onChange={(e) =>
                    setSaleCompleteModal((prev) => prev && { ...prev, brandName: e.target.value })
                  }
                  placeholder="اتركه فارغاً للإبقاء بدون اسم أو عند عدم التعديل..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">سعر الوحدة (اختياري)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  dir="ltr"
                  disabled={saleCompleteModal.clearPrice}
                  value={saleCompleteModal.clearPrice ? '' : saleCompleteModal.unitPriceText}
                  onChange={(e) =>
                    setSaleCompleteModal((prev) => prev && { ...prev, unitPriceText: e.target.value })
                  }
                  placeholder="السعر غير محدد"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 disabled:opacity-50"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">الاسم العلمي (اختياري)</label>
                <input
                  type="text"
                  value={saleCompleteModal.genericName}
                  onChange={(e) =>
                    setSaleCompleteModal((prev) => prev && { ...prev, genericName: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">التركيز (اختياري)</label>
                <input
                  type="text"
                  value={saleCompleteModal.strength}
                  onChange={(e) =>
                    setSaleCompleteModal((prev) => prev && { ...prev, strength: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">الشكل الصيدلاني (اختياري)</label>
                <input
                  type="text"
                  value={saleCompleteModal.dosageForm}
                  onChange={(e) =>
                    setSaleCompleteModal((prev) => prev && { ...prev, dosageForm: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">حجم العبوة (اختياري)</label>
                <input
                  type="text"
                  value={saleCompleteModal.packSize}
                  onChange={(e) =>
                    setSaleCompleteModal((prev) => prev && { ...prev, packSize: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">ملاحظات الصنف (اختياري)</label>
                <input
                  type="text"
                  value={saleCompleteModal.itemNotes}
                  onChange={(e) =>
                    setSaleCompleteModal((prev) => prev && { ...prev, itemNotes: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={saleCompleteModal.clearPrice}
                onChange={(e) =>
                  setSaleCompleteModal((prev) => prev && { ...prev, clearPrice: e.target.checked })
                }
              />
              جعل حالة السعر "السعر غير محدد" (مسح السعر دون جعله صفراً)
            </label>

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={saleCompleteModal.syncToCatalog}
                onChange={(e) =>
                  setSaleCompleteModal((prev) => prev && { ...prev, syncToCatalog: e.target.checked })
                }
              />
              تحديث سجل الأصناف المكوّدة المطابق لنفس الباركود تلقائياً
            </label>

            {saleCompleteModal.error && (
              <div className="p-2.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-semibold">
                {saleCompleteModal.error}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSaleCompleteModal(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saleCompleteModal.submitting}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                حفظ الاستكمال وإعادة الاحتساب
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Catalog Single / Batch Complete Modal */}
      {catalogCompleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4">
          <form
            onSubmit={submitCatalogCompleteModal}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {catalogCompleteModal.targetIds.length === 1
                    ? 'استكمال / تعديل بيانات الصنف المكوّد'
                    : `استكمال جماعي لـ ${catalogCompleteModal.targetIds.length} صنف مكوّد`}
                </h3>
                {catalogCompleteModal.barcodeDisplay && (
                  <p className="text-xs font-mono text-slate-500 mt-0.5" dir="ltr">
                    {catalogCompleteModal.barcodeDisplay}
                  </p>
                )}
              </div>
              <button type="button" onClick={() => setCatalogCompleteModal(null)}>
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">الاسم التجاري (اختياري)</label>
                <input
                  type="text"
                  value={catalogCompleteModal.brandName}
                  onChange={(e) =>
                    setCatalogCompleteModal((prev) => prev && { ...prev, brandName: e.target.value })
                  }
                  placeholder="اختياري — يمكن تركه فارغاً"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">السعر (اختياري)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  dir="ltr"
                  disabled={catalogCompleteModal.clearPrice}
                  value={catalogCompleteModal.clearPrice ? '' : catalogCompleteModal.unitPriceText}
                  onChange={(e) =>
                    setCatalogCompleteModal((prev) => prev && { ...prev, unitPriceText: e.target.value })
                  }
                  placeholder="السعر غير محدد"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 disabled:opacity-50"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">الاسم العلمي (اختياري)</label>
                <input
                  type="text"
                  value={catalogCompleteModal.genericName}
                  onChange={(e) =>
                    setCatalogCompleteModal((prev) => prev && { ...prev, genericName: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">التركيز (اختياري)</label>
                <input
                  type="text"
                  value={catalogCompleteModal.strength}
                  onChange={(e) =>
                    setCatalogCompleteModal((prev) => prev && { ...prev, strength: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">الشكل الصيدلاني (اختياري)</label>
                <input
                  type="text"
                  value={catalogCompleteModal.dosageForm}
                  onChange={(e) =>
                    setCatalogCompleteModal((prev) => prev && { ...prev, dosageForm: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">حجم العبوة (اختياري)</label>
                <input
                  type="text"
                  value={catalogCompleteModal.packSize}
                  onChange={(e) =>
                    setCatalogCompleteModal((prev) => prev && { ...prev, packSize: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">ملاحظات (اختياري)</label>
                <input
                  type="text"
                  value={catalogCompleteModal.notes}
                  onChange={(e) =>
                    setCatalogCompleteModal((prev) => prev && { ...prev, notes: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={catalogCompleteModal.clearPrice}
                onChange={(e) =>
                  setCatalogCompleteModal((prev) => prev && { ...prev, clearPrice: e.target.checked })
                }
              />
              جعل حالة السعر "السعر غير محدد"
            </label>

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={catalogCompleteModal.syncToUncompletedSaleItems}
                onChange={(e) =>
                  setCatalogCompleteModal(
                    (prev) => prev && { ...prev, syncToUncompletedSaleItems: e.target.checked }
                  )
                }
              />
              تحديث المبيعات السابقة غير المكتملة التي تحمل نفس الباركود وإعادة حساب إجمالي فواتيرها
            </label>

            {catalogCompleteModal.error && (
              <div className="p-2.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-semibold">
                {catalogCompleteModal.error}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCatalogCompleteModal(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={catalogCompleteModal.submitting}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                حفظ التحديث
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Link Unknown Temporary Item to Database Drug Modal */}
      {linkingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-lg p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                ربط الصنف المؤقت بدواء في قاعدة البيانات
              </h3>
              <button type="button" onClick={() => setLinkingItem(null)}>
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800 p-3 rounded-xl">
              الصنف الحالي: <strong>{getEmergencyItemDisplayName(linkingItem)}</strong>
              {linkingItem.hasBarcode && linkingItem.barcode && (
                <span className="font-mono mr-2" dir="ltr">({linkingItem.barcode})</span>
              )}
            </div>
            <input
              type="text"
              value={linkSearch}
              onChange={(e) => setLinkSearch(e.target.value)}
              placeholder="ابحث عن الدواء في القاعدة..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            />
            {linkingItem.hasBarcode && linkingItem.barcode && (
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={applyToSameBarcode}
                  onChange={(e) => setApplyToSameBarcode(e.target.checked)}
                />
                تطبيق الربط على جميع المبيعات المؤقتة التي تحمل نفس الباركود ({linkingItem.barcode})
              </label>
            )}
            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
              {matchingDrugsForLink.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={async () => {
                    const count = await linkEmergencyItemToDrug({
                      itemId: linkingItem.id,
                      drug: d,
                      applyToSameBarcode,
                      actorName,
                      actorUid,
                    });
                    await onDataChanged();
                    setLinkingItem(null);
                    setActionFeedback(`تم ربط ${count} سجل بالدواء "${d.brandName}" بنجاح.`);
                  }}
                  className="w-full text-right px-3.5 py-2.5 hover:bg-sky-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">{d.brandName}</div>
                    <div className="text-slate-500">
                      {[d.genericName, d.strength, d.dosageForm].filter(Boolean).join(' • ')}
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-sky-600 shrink-0" />
                </button>
              ))}
            </div>
            {linkingItem.hasBarcode && linkingItem.barcode && (
              <button
                type="button"
                onClick={() => {
                  const code = linkingItem.barcode;
                  setLinkingItem(null);
                  onCreateDrugWithBarcode(code);
                }}
                className="w-full py-2.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                أو أنشئ ملف دواء جديد لهذا الباركود الآن
              </button>
            )}
          </div>
        </div>
      )}

      {/* Protected Edit Sale Modal */}
      {editingSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4">
          <form
            onSubmit={submitProtectedEdit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  تعديل محمي للفاتورة {editingSale.sale.receiptNumber}
                </h3>
                <p className="text-xs text-slate-500">
                  يحافظ على التاريخ والوقت الأصلي ويسجل التعديل والسبب في سجل التدقيق. الاسم والسعر اختياريان.
                </p>
              </div>
              <button type="button" onClick={() => setEditingSale(null)}>
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>

            <div className="space-y-3">
              {editingSale.items.map((it, idx) => {
                const parsedRowPrice = parseOptionalEmergencyPrice(it.unitPriceText);
                return (
                  <div
                    key={it.id}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 items-center text-xs"
                  >
                    <div className="sm:col-span-5 space-y-1">
                      <label className="block text-[10px] text-slate-500">الاسم (اختياري)</label>
                      <input
                        type="text"
                        value={it.brandName}
                        placeholder="بدون اسم"
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditingSale((prev) =>
                            prev && {
                              ...prev,
                              items: prev.items.map((row, rIdx) =>
                                rIdx === idx ? { ...row, brandName: val } : row
                              ),
                            }
                          );
                        }}
                        className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold"
                      />
                      <div className="font-mono text-[10px] text-slate-500" dir="ltr">
                        {it.hasBarcode && it.barcode ? it.barcode : 'بدون باركود'}
                      </div>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] text-slate-500">الكمية</label>
                      <input
                        type="number"
                        min="1"
                        value={it.quantity}
                        onChange={(e) => {
                          const val = Math.max(1, Number(e.target.value) || 1);
                          setEditingSale((prev) =>
                            prev && {
                              ...prev,
                              items: prev.items.map((row, rIdx) =>
                                rIdx === idx ? { ...row, quantity: val } : row
                              ),
                            }
                          );
                        }}
                        className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] text-slate-500">السعر (اختياري)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        dir="ltr"
                        value={it.unitPriceText}
                        placeholder="غير محدد"
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditingSale((prev) =>
                            prev && {
                              ...prev,
                              items: prev.items.map((row, rIdx) =>
                                rIdx === idx
                                  ? {
                                      ...row,
                                      unitPriceText: val,
                                      ...(val.trim() === '' ? { lineDiscount: 0 } : {}),
                                    }
                                  : row
                              ),
                            }
                          );
                        }}
                        className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] text-slate-500">الخصم</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        disabled={parsedRowPrice === null}
                        value={parsedRowPrice === null ? 0 : it.lineDiscount}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value) || 0);
                          setEditingSale((prev) =>
                            prev && {
                              ...prev,
                              items: prev.items.map((row, rIdx) =>
                                rIdx === idx ? { ...row, lineDiscount: val } : row
                              ),
                            }
                          );
                        }}
                        className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-50"
                      />
                    </div>
                    <div className="sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        disabled={editingSale.items.length <= 1}
                        onClick={() => {
                          void requestDelete({
                            itemName: it.brandName || it.barcode || 'بند فاتورة',
                            itemType: 'بند داخل فاتورة طوارئ',
                            impactNote: 'سيتم إزالة هذا السطر من مسودة التعديل المحمي قبل حفظ التغييرات.',
                            recoverable: true,
                            onConfirm: () => {
                              setEditingSale((prev) =>
                                prev && {
                                  ...prev,
                                  items: prev.items.filter((_, rIdx) => rIdx !== idx),
                                }
                              );
                            },
                          });
                        }}
                        className="p-1.5 text-rose-600 disabled:opacity-30"
                        title="حذف السطر"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">ملاحظات الفاتورة</label>
              <input
                type="text"
                value={editingSale.notes}
                onChange={(e) =>
                  setEditingSale((prev) => prev && { ...prev, notes: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-amber-800 dark:text-amber-300 mb-1">
                سبب التعديل (إلزامي لسجل التدقيق) *
              </label>
              <input
                type="text"
                required
                value={editingSale.reason}
                onChange={(e) =>
                  setEditingSale((prev) => prev && { ...prev, reason: e.target.value })
                }
                placeholder="مثال: تصحيح كمية مصروفة بالخطأ أو استكمال السعر..."
                className="w-full px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>

            {editingSale.error && (
              <div className="p-2.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-semibold">
                {editingSale.error}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingSale(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={editingSale.submitting}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white"
              >
                حفظ التعديل الموثق
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Protected Delete Sale Modal */}
      {deletingSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4">
          <form
            onSubmit={submitProtectedDelete}
            className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 rounded-2xl shadow-2xl w-full max-w-md p-5 space-y-4"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  تأكيد الحذف المحمي للفاتورة {deletingSale.sale.receiptNumber}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                  سيتم حذف الفاتورة من المبيعات النشطة مع حفظ سجل دائم في تدقيق الطوارئ يوثّق الفاتورة وأصنافها وسبب الحذف واسم المسؤول.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-rose-700 dark:text-rose-300 mb-1">
                سبب الحذف (إلزامي) *
              </label>
              <input
                type="text"
                required
                value={deletingSale.reason}
                onChange={(e) =>
                  setDeletingSale((prev) => prev && { ...prev, reason: e.target.value })
                }
                placeholder="مثال: تكرار تسجيل الفاتورة أو إلغاء الصرف قبل التسليم..."
                className="w-full px-3 py-2 rounded-xl border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>

            {deletingSale.error && (
              <div className="p-2.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-semibold">
                {deletingSale.error}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingSale(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600"
              >
                تراجع
              </button>
              <button
                type="submit"
                disabled={deletingSale.submitting}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white"
              >
                تأكيد الحذف الموثق
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

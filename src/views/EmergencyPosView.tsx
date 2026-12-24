import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Barcode,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Edit3,
  ExternalLink,
  Globe,
  ImagePlus,
  Loader2,
  Minus,
  MoreVertical,
  PackagePlus,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  DrugFull,
  EmergencyCatalogItem,
  EmergencyCatalogStatus,
  EmergencyPriceSource,
  EmergencySale,
  EmergencySaleItem,
} from '../types/pharmacology';
import type { PriceSearchSourceId, SfdaPriceLookupResult } from '../types/smartEntry';
import {
  findDrugMatchByBarcode,
  findEmergencyCatalogMatchByBarcode,
  formatLocalDeviceTimestamps,
  getEmergencyItemDisplayName,
  isEmergencyItemNamed,
  parseOptionalEmergencyPrice,
  roundMoney2,
  saveEmergencyCatalogBarcode,
  saveEmergencySale,
  updateEmergencyCatalogItem,
} from '../db/database';
import { useConfirmDelete } from '../components/DoubleConfirmDeleteProvider';
import {
  createBarcodeScannerEngineState,
  decodeBarcodeFromImageFile,
  decodeBarcodeFromVideoFrame,
} from '../utils/barcodeDecoder';
import {
  createScanBeepGuard,
  isScannerSoundEnabled,
  notifyBarcodeScanError,
  notifyBarcodeScanSuccess,
  setScannerSoundEnabled,
  subscribeScannerAudioSettings,
  unlockScannerAudio,
} from '../utils/barcodeAudio';
import { BarcodeAudioSettingsCard } from '../components/BarcodeAudioSettingsCard';
import { validateEmergencyBarcode } from '../utils/barcodeGenerator';
import { lookupSfdaPriceByBarcodeOrDrug } from '../utils/sfdaPriceTracker';
import { RealBarcodeDisplay } from '../components/RealBarcodeDisplay';
import { triggerEmergencyReportPrint } from '../components/EmergencyPrintPortal';
import { translateCatalogStatus, translatePriceSource } from '../utils/emergencySalesExport';

export interface PosCartItem {
  tempId: string;
  drugId: string | null;
  emergencyCatalogId?: string | null;
  brandName: string;
  genericName: string;
  strength: string;
  dosageForm: string;
  packSize: string;
  barcode: string;
  hasBarcode: boolean;
  barcodeValid?: boolean;
  barcodeWarning?: string;
  unitPrice: number | null;
  savedReferencePrice?: string;
  quantity: number;
  lineDiscount: number;
  catalogStatus: EmergencyCatalogStatus;
  priceSource: EmergencyPriceSource;
  priceSourceNote?: string;
  priceSourceUrl?: string;
  priceCheckedAt?: string;
  itemNotes: string;
}

interface PriceLookupState {
  loading: boolean;
  sourceMode: PriceSearchSourceId;
  result: SfdaPriceLookupResult | null;
  error: string;
}

interface EmergencyPosViewProps {
  drugs: DrugFull[];
  catalogItems: EmergencyCatalogItem[];
  todaySalesCount: number;
  pendingTitanCount: number;
  actorName: string;
  actorUid?: string;
  isOnline: boolean;
  onDataChanged: () => Promise<void> | void;
  onOpenSalesLog: () => void;
  onOpenDrugDetail: (drugId: string) => void;
}

export const EmergencyPosView: React.FC<EmergencyPosViewProps> = ({
  drugs,
  catalogItems,
  todaySalesCount,
  pendingTitanCount,
  actorName,
  actorUid,
  isOnline,
  onDataChanged,
  onOpenSalesLog,
  onOpenDrugDetail,
}) => {
  const [posMode, setPosMode] = useState<'sale' | 'catalog'>('sale');
  const { requestDelete } = useConfirmDelete();
  const [cart, setCart] = useState<PosCartItem[]>([]);
  const [saleNotes, setSaleNotes] = useState('');
  const [showSaleNotes, setShowSaleNotes] = useState(false);
  const [barcodeInput, setBarcodeInput] = useState('');
  const [dbSearchQuery, setDbSearchQuery] = useState('');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isScannerSoundEnabled());
  const [soundSettingsOpen, setSoundSettingsOpen] = useState(false);
  const [liveClock, setLiveClock] = useState(() => formatLocalDeviceTimestamps());

  // Secondary actions dropdown & per-item collapsible details (UI presentation only)
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const [expandedItemIds, setExpandedItemIds] = useState<Set<string>>(() => new Set());
  const menuRef = useRef<HTMLDivElement | null>(null);

  // Camera scanner state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [lastScannedBanner, setLastScannedBanner] = useState<{
    text: string;
    tone: 'success' | 'info' | 'warning';
  } | null>(null);

  // Quick Coding Mode state (barcode-only or optional quick fields)
  const [codingExtraOpen, setCodingExtraOpen] = useState(false);
  const [codingDraft, setCodingDraft] = useState({
    brandName: '',
    genericName: '',
    strength: '',
    dosageForm: '',
    unitPriceText: '',
    notes: '',
  });
  const [catalogSearchQuery, setCatalogSearchQuery] = useState('');
  const [lastCodedResult, setLastCodedResult] = useState<{
    status: 'created' | 'duplicate_catalog' | 'duplicate_drug';
    barcode: string;
    message: string;
    catalogItem?: EmergencyCatalogItem;
    matchedDrug?: DrugFull;
    barcodeValid: boolean;
    barcodeWarning?: string;
  } | null>(null);
  const [editingCatalogItem, setEditingCatalogItem] = useState<{
    item: EmergencyCatalogItem;
    brandName: string;
    genericName: string;
    strength: string;
    dosageForm: string;
    packSize: string;
    unitPriceText: string;
    notes: string;
    syncToUncompleted: boolean;
    saving: boolean;
  } | null>(null);

  // Unknown barcode quick entry modal/card (ALL fields optional!)
  const [unknownDraft, setUnknownDraft] = useState<{
    barcode: string;
    barcodeValid: boolean;
    barcodeWarning?: string;
    brandName: string;
    genericName: string;
    strength: string;
    dosageForm: string;
    packSize: string;
    unitPriceText: string;
    quantity: number;
    lineDiscountText: string;
    itemNotes: string;
    alsoSaveToCatalog: boolean;
    priceSource: EmergencyPriceSource;
    priceSourceNote?: string;
    priceSourceUrl?: string;
    priceCheckedAt?: string;
  } | null>(null);
  const [unknownPriceState, setUnknownPriceState] = useState<PriceLookupState>({
    loading: false,
    sourceMode: 'google',
    result: null,
    error: '',
  });

  // Manual item without barcode (Name & Price BOTH optional)
  const [manualOpen, setManualOpen] = useState(false);
  const [manualDraft, setManualDraft] = useState({
    brandName: '',
    genericName: '',
    strength: '',
    dosageForm: '',
    unitPriceText: '',
    quantity: 1,
    lineDiscountText: '0',
    itemNotes: '',
  });

  // Per-cart-item Google/multi-source price lookup state
  const [itemLookupMap, setItemLookupMap] = useState<Record<string, PriceLookupState>>({});

  // Save state & saved receipt summary
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [savedReceipt, setSavedReceipt] = useState<{
    sale: EmergencySale;
    items: EmergencySaleItem[];
  } | null>(null);

  const barcodeInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const engineStateRef = useRef(createBarcodeScannerEngineState());
  const beepGuardRef = useRef(createScanBeepGuard(1800, 550));
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const drugsRef = useRef(drugs);
  drugsRef.current = drugs;
  const catalogItemsRef = useRef(catalogItems);
  catalogItemsRef.current = catalogItems;
  const posModeRef = useRef(posMode);
  posModeRef.current = posMode;

  const activeCatalogCount = useMemo(
    () => catalogItems.filter((c) => !c.deleted).length,
    [catalogItems]
  );

  // Close actions menu on outside click or Escape
  useEffect(() => {
    if (!actionsMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setActionsMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActionsMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [actionsMenuOpen]);

  // Keep local device clock ticking cleanly (shown inside secondary menu & receipt)
  useEffect(() => {
    const timer = window.setInterval(() => {
      setLiveClock(formatLocalDeviceTimestamps());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Keep cashier sound preference synchronized with BarcodeScannerModal & SettingsView
  useEffect(() => {
    const sync = () => setSoundEnabled(isScannerSoundEnabled());
    sync();
    return subscribeScannerAudioSettings(sync);
  }, []);

  const flashBanner = useCallback((text: string, tone: 'success' | 'info' | 'warning' = 'success') => {
    setLastScannedBanner({ text, tone });
  }, []);

  const toggleSound = () => {
    unlockScannerAudio();
    const next = !soundEnabled;
    setSoundEnabled(next);
    setScannerSoundEnabled(next);
    if (next) notifyBarcodeScanSuccess({ force: true });
  };

  const toggleItemExpanded = (tempId: string) => {
    setExpandedItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(tempId)) {
        next.delete(tempId);
      } else {
        next.add(tempId);
      }
      return next;
    });
  };

  // Direct Barcode Coding handler (saves barcode-only immediately, prevents duplicates, validates barcode)
  const handleCatalogBarcodeCaptured = useCallback(
    async (rawInput: string, fromScanner = false) => {
      const code = rawInput.trim();
      if (!code) return;

      if (!fromScanner) {
        unlockScannerAudio();
      }

      try {
        const res = await saveEmergencyCatalogBarcode({
          barcode: code,
          brandName: codingDraft.brandName,
          genericName: codingDraft.genericName,
          strength: codingDraft.strength,
          dosageForm: codingDraft.dosageForm,
          unitPrice: parseOptionalEmergencyPrice(codingDraft.unitPriceText),
          notes: codingDraft.notes,
          drugs: drugsRef.current,
          actorUid,
          actorName,
        });

        setBarcodeInput('');

        if (res.status === 'duplicate_drug' && res.matchedDrug) {
          const msg = `الباركود (${res.matchedBarcode}) محفوظ مسبقاً في الموسوعة الدوائية للدواء "${res.matchedDrug.brandName}" — لم يتم إنشاء سجل مكرر.`;
          setLastCodedResult({
            status: 'duplicate_drug',
            barcode: res.matchedBarcode,
            message: msg,
            matchedDrug: res.matchedDrug,
            barcodeValid: res.validation.valid,
            barcodeWarning: res.validation.warningAr,
          });
          flashBanner(msg, 'info');
          notifyBarcodeScanSuccess();
        } else if (res.status === 'duplicate_catalog' && res.catalogItem) {
          const existingName = getEmergencyItemDisplayName(res.catalogItem);
          const msg = `الباركود (${res.catalogItem.barcode}) مكرر وموجود مسبقاً في أصناف الطوارئ: "${existingName}" — تم عرض السجل المحفوظ دون تكرار.`;
          setLastCodedResult({
            status: 'duplicate_catalog',
            barcode: res.catalogItem.barcode,
            message: msg,
            catalogItem: res.catalogItem,
            barcodeValid: res.catalogItem.barcodeValid,
            barcodeWarning: res.catalogItem.barcodeWarning,
          });
          flashBanner(msg, 'info');
          notifyBarcodeScanSuccess();
        } else if (res.status === 'created' && res.catalogItem) {
          await onDataChanged();
          const msg = res.validation.valid
            ? 'تم حفظ كود الصنف بنجاح'
            : `تم حفظ كود الصنف بنجاح — تنبيه: ${res.validation.warningAr || 'الباركود غير قياسي'}`;
          setLastCodedResult({
            status: 'created',
            barcode: res.catalogItem.barcode,
            message: 'تم حفظ كود الصنف بنجاح',
            catalogItem: res.catalogItem,
            barcodeValid: res.validation.valid,
            barcodeWarning: res.validation.warningAr,
          });
          flashBanner(msg, res.validation.valid ? 'success' : 'warning');
          notifyBarcodeScanSuccess();
          setCodingDraft({
            brandName: '',
            genericName: '',
            strength: '',
            dosageForm: '',
            unitPriceText: '',
            notes: '',
          });
        }
      } catch (err) {
        notifyBarcodeScanError();
        flashBanner(
          err instanceof Error ? err.message : 'تعذر حفظ كود الصنف محلياً.',
          'warning'
        );
      } finally {
        window.setTimeout(() => barcodeInputRef.current?.focus(), 40);
      }
    },
    [actorName, actorUid, codingDraft, flashBanner, onDataChanged]
  );

  // Add or increment barcode item (POS Sale OR Quick Coding based on posMode)
  const handleBarcodeCaptured = useCallback(
    (rawInput: string, fromScanner = false) => {
      if (posModeRef.current === 'catalog') {
        void handleCatalogBarcodeCaptured(rawInput, fromScanner);
        return;
      }

      const code = rawInput.trim();
      if (!code) return;

      setSavedReceipt(null);
      setSaveError('');

      if (!fromScanner) {
        unlockScannerAudio();
      }

      // Check if same barcode already exists in current cart -> auto increment quantity
      const existingIdx = cart.findIndex(
        (item) => item.hasBarcode && item.barcode.trim() === code
      );
      if (existingIdx >= 0) {
        notifyBarcodeScanSuccess();
        const target = cart[existingIdx];
        const nextName = getEmergencyItemDisplayName(target);
        setCart((prev) =>
          prev.map((it, idx) =>
            idx === existingIdx ? { ...it, quantity: it.quantity + 1 } : it
          )
        );
        flashBanner(`تمت زيادة كمية "${nextName}" إلى ${target.quantity + 1}`, 'info');
        setBarcodeInput('');
        return;
      }

      const validation = validateEmergencyBarcode(code);
      const match = findDrugMatchByBarcode(drugsRef.current, code);
      if (match) {
        const { drug, matchedBarcode } = match;
        const existingDrugCartIdx = cart.findIndex(
          (item) => item.drugId === drug.id && item.barcode.trim() === code
        );
        if (existingDrugCartIdx >= 0) {
          notifyBarcodeScanSuccess();
          const target = cart[existingDrugCartIdx];
          setCart((prev) =>
            prev.map((it, idx) =>
              idx === existingDrugCartIdx ? { ...it, quantity: it.quantity + 1 } : it
            )
          );
          flashBanner(`تمت زيادة كمية "${getEmergencyItemDisplayName(target)}" إلى ${target.quantity + 1}`, 'info');
          setBarcodeInput('');
          return;
        }

        const optionalPrice = parseOptionalEmergencyPrice(drug.price);
        const newItem: PosCartItem = {
          tempId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          drugId: drug.id,
          brandName: drug.brandName || drug.genericName || '',
          genericName: drug.genericName || '',
          strength: drug.strength || '',
          dosageForm: drug.dosageForm || '',
          packSize: drug.packSize || '',
          barcode: code || matchedBarcode,
          hasBarcode: true,
          barcodeValid: validation.valid,
          barcodeWarning: validation.warningAr,
          unitPrice: optionalPrice,
          savedReferencePrice: drug.price || undefined,
          quantity: 1,
          lineDiscount: 0,
          catalogStatus: 'in_database',
          priceSource: optionalPrice !== null ? 'saved' : 'unspecified',
          priceSourceNote:
            optionalPrice !== null ? `السعر المحفوظ في قاعدة البيانات (${drug.price})` : undefined,
          itemNotes: '',
        };
        notifyBarcodeScanSuccess();
        setCart((prev) => [newItem, ...prev]);
        flashBanner(
          `تمت إضافة "${getEmergencyItemDisplayName(newItem)}"`,
          validation.valid ? 'success' : 'warning'
        );
        setBarcodeInput('');
        return;
      }

      // Check Emergency Catalog items (saved barcode-only or partially completed items)
      const catalogMatch = findEmergencyCatalogMatchByBarcode(catalogItemsRef.current, code);
      if (catalogMatch) {
        const { catalogItem } = catalogMatch;
        const unitPrice = parseOptionalEmergencyPrice(catalogItem.unitPrice);
        const newItem: PosCartItem = {
          tempId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          drugId: catalogItem.linkedDrugId || null,
          emergencyCatalogId: catalogItem.id,
          brandName: catalogItem.brandName || '',
          genericName: catalogItem.genericName || '',
          strength: catalogItem.strength || '',
          dosageForm: catalogItem.dosageForm || '',
          packSize: catalogItem.packSize || '',
          barcode: catalogItem.barcode,
          hasBarcode: true,
          barcodeValid: catalogItem.barcodeValid,
          barcodeWarning: catalogItem.barcodeWarning,
          unitPrice,
          quantity: 1,
          lineDiscount: 0,
          catalogStatus: catalogItem.linkedDrugId ? 'in_database' : 'temporary_unknown',
          priceSource: unitPrice !== null ? (catalogItem.priceSource || 'manual') : 'unspecified',
          priceSourceNote: catalogItem.priceSourceNote,
          priceSourceUrl: catalogItem.priceSourceUrl,
          priceCheckedAt: catalogItem.priceCheckedAt,
          itemNotes: catalogItem.notes || '',
        };
        notifyBarcodeScanSuccess();
        setCart((prev) => [newItem, ...prev]);
        const disp = getEmergencyItemDisplayName(newItem);
        flashBanner(
          `تمت إضافة "${disp}"${unitPrice === null ? ' (السعر غير محدد)' : ''}`,
          catalogItem.barcodeValid ? 'success' : 'warning'
        );
        setBarcodeInput('');
        return;
      }

      // Unknown barcode -> distinct error/not-found tone + open non-blocking quick card
      notifyBarcodeScanError();
      setUnknownDraft({
        barcode: code,
        barcodeValid: validation.valid,
        barcodeWarning: validation.warningAr,
        brandName: '',
        genericName: '',
        strength: '',
        dosageForm: '',
        packSize: '',
        unitPriceText: '',
        quantity: 1,
        lineDiscountText: '0',
        itemNotes: '',
        alsoSaveToCatalog: true,
        priceSource: 'unspecified',
      });
      setUnknownPriceState({
        loading: false,
        sourceMode: 'google',
        result: null,
        error: '',
      });
      flashBanner(
        validation.valid
          ? `الباركود (${code}) جديد — يمكنك إضافته للسلة مباشرة أو حفظ الكود فقط دون اشتراط الاسم أو السعر`
          : `الباركود (${code}) غير قياسي — ${validation.warningAr || ''} ويمكنك حفظه أو إضافته كما هو`,
        'warning'
      );
      setBarcodeInput('');
    },
    [cart, flashBanner, handleCatalogBarcodeCaptured]
  );

  // Ref wrapper for camera loop so latest handleBarcodeCaptured runs cleanly
  const handleBarcodeRef = useRef(handleBarcodeCaptured);
  handleBarcodeRef.current = handleBarcodeCaptured;

  // Manage live camera stream lifecycle
  useEffect(() => {
    if (!cameraOpen) {
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) track.stop();
        streamRef.current = null;
      }
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let lastDecodeAt = 0;
    let decoding = false;

    const startCamera = async () => {
      setCameraError('');
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setCameraError('المتصفح لا يدعم الوصول المباشر للكاميرا. يمكنك رفع صورة أو إدخال الباركود يدوياً.');
          return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        if (cancelled) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }

        const loop = async () => {
          if (cancelled) return;
          const now = Date.now();
          if (!decoding && videoRef.current && now - lastDecodeAt >= 180) {
            decoding = true;
            lastDecodeAt = now;
            try {
              const hit = await decodeBarcodeFromVideoFrame(
                videoRef.current,
                engineStateRef.current
              );
              if (hit && hit.rawText) {
                const candidate =
                  hit.gs1?.isGS1 && hit.gs1.primaryCode ? hit.gs1.primaryCode : hit.rawText.trim();
                if (beepGuardRef.current.shouldBeep(candidate, Date.now())) {
                  handleBarcodeRef.current(candidate, true);
                }
              } else {
                beepGuardRef.current.markClear(Date.now());
              }
            } catch {
              // continue scanning
            } finally {
              decoding = false;
            }
          }
          rafId = window.requestAnimationFrame(loop);
        };
        rafId = window.requestAnimationFrame(loop);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        setCameraError(
          msg.includes('Permission') || msg.includes('NotAllowed')
            ? 'تم رفض إذن الكاميرا. فعّل صلاحية الكاميرا أو استخدم الإدخال اليدوي للباركود.'
            : 'تعذر تشغيل الكاميرا. تأكد من عدم استخدامها في تطبيق آخر أو أدخل الباركود يدوياً.'
        );
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (streamRef.current) {
        for (const t of streamRef.current.getTracks()) t.stop();
        streamRef.current = null;
      }
    };
  }, [cameraOpen]);

  const handleImageFileScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    unlockScannerAudio();
    try {
      const hit = await decodeBarcodeFromImageFile(file);
      const code = hit.gs1?.isGS1 && hit.gs1.primaryCode ? hit.gs1.primaryCode : hit.rawText.trim();
      if (code) {
        handleBarcodeCaptured(code, true);
      } else {
        notifyBarcodeScanError();
        flashBanner('لم يتمكن قارئ الباركود من قراءة الصورة. جرّب صورة أوضح أو أدخل الرقم يدوياً.', 'warning');
      }
    } catch {
      notifyBarcodeScanError();
      flashBanner('لم يتمكن قارئ الباركود من قراءة الصورة. جرّب صورة أوضح أو أدخل الرقم يدوياً.', 'warning');
    }
  };

  // Autocomplete search across Main Drugs AND Saved Emergency Catalog Items
  const dbSearchResults = useMemo(() => {
    const q = dbSearchQuery.trim().toLowerCase();
    if (!q) return { drugs: [] as DrugFull[], catalog: [] as EmergencyCatalogItem[] };

    const matchingDrugs = drugs
      .filter((d) => {
        if (d.brandName.toLowerCase().includes(q)) return true;
        if (d.genericName.toLowerCase().includes(q)) return true;
        if (d.barcode?.toLowerCase().includes(q)) return true;
        if (d.barcodes?.some((bc) => bc.code.toLowerCase().includes(q))) return true;
        if (d.ingredients?.some((ing) => ing.name.toLowerCase().includes(q))) return true;
        return false;
      })
      .slice(0, 6);

    const matchingCatalog = catalogItems
      .filter((c) => !c.deleted)
      .filter((c) => {
        if (c.barcode.toLowerCase().includes(q)) return true;
        if (c.brandName.toLowerCase().includes(q)) return true;
        if (c.genericName.toLowerCase().includes(q)) return true;
        return false;
      })
      .slice(0, 5);

    return { drugs: matchingDrugs, catalog: matchingCatalog };
  }, [catalogItems, dbSearchQuery, drugs]);

  const addDatabaseDrugToCart = (drug: DrugFull) => {
    unlockScannerAudio();
    notifyBarcodeScanSuccess();
    setSavedReceipt(null);
    setSaveError('');

    const primaryBarcode =
      drug.barcodes?.find((b) => b.isPrimary)?.code.trim() ||
      drug.barcodes?.[0]?.code.trim() ||
      drug.barcode?.trim() ||
      '';

    const existingIdx = cart.findIndex((it) => it.drugId === drug.id);
    if (existingIdx >= 0) {
      setCart((prev) =>
        prev.map((it, idx) =>
          idx === existingIdx ? { ...it, quantity: it.quantity + 1 } : it
        )
      );
      flashBanner(`تمت زيادة كمية "${drug.brandName}"`, 'info');
      setDbSearchQuery('');
      return;
    }

    const validation = primaryBarcode ? validateEmergencyBarcode(primaryBarcode) : null;
    const optionalPrice = parseOptionalEmergencyPrice(drug.price);
    const newItem: PosCartItem = {
      tempId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      drugId: drug.id,
      brandName: drug.brandName || drug.genericName || '',
      genericName: drug.genericName || '',
      strength: drug.strength || '',
      dosageForm: drug.dosageForm || '',
      packSize: drug.packSize || '',
      barcode: primaryBarcode,
      hasBarcode: Boolean(primaryBarcode),
      ...(validation
        ? { barcodeValid: validation.valid, barcodeWarning: validation.warningAr }
        : {}),
      unitPrice: optionalPrice,
      savedReferencePrice: drug.price || undefined,
      quantity: 1,
      lineDiscount: 0,
      catalogStatus: 'in_database',
      priceSource: optionalPrice !== null ? 'saved' : 'unspecified',
      priceSourceNote: optionalPrice !== null ? `السعر المحفوظ (${drug.price})` : undefined,
      itemNotes: '',
    };
    setCart((prev) => [newItem, ...prev]);
    flashBanner(`تمت إضافة "${getEmergencyItemDisplayName(newItem)}"`, 'success');
    setDbSearchQuery('');
  };

  const addCatalogItemToCart = (cat: EmergencyCatalogItem) => {
    unlockScannerAudio();
    notifyBarcodeScanSuccess();
    setSavedReceipt(null);
    setSaveError('');
    setPosMode('sale');

    const existingIdx = cart.findIndex(
      (it) => it.hasBarcode && it.barcode.trim() === cat.barcode.trim()
    );
    if (existingIdx >= 0) {
      setCart((prev) =>
        prev.map((it, idx) =>
          idx === existingIdx ? { ...it, quantity: it.quantity + 1 } : it
        )
      );
      flashBanner(`تمت زيادة كمية "${getEmergencyItemDisplayName(cat)}"`, 'info');
      setDbSearchQuery('');
      return;
    }

    const unitPrice = parseOptionalEmergencyPrice(cat.unitPrice);
    const newItem: PosCartItem = {
      tempId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      drugId: cat.linkedDrugId || null,
      emergencyCatalogId: cat.id,
      brandName: cat.brandName || '',
      genericName: cat.genericName || '',
      strength: cat.strength || '',
      dosageForm: cat.dosageForm || '',
      packSize: cat.packSize || '',
      barcode: cat.barcode,
      hasBarcode: true,
      barcodeValid: cat.barcodeValid,
      barcodeWarning: cat.barcodeWarning,
      unitPrice,
      quantity: 1,
      lineDiscount: 0,
      catalogStatus: cat.linkedDrugId ? 'in_database' : 'temporary_unknown',
      priceSource: unitPrice !== null ? (cat.priceSource || 'manual') : 'unspecified',
      priceSourceNote: cat.priceSourceNote,
      priceSourceUrl: cat.priceSourceUrl,
      priceCheckedAt: cat.priceCheckedAt,
      itemNotes: cat.notes || '',
    };
    setCart((prev) => [newItem, ...prev]);
    flashBanner(`تمت إضافة "${getEmergencyItemDisplayName(newItem)}"`, 'success');
    setDbSearchQuery('');
  };

  const submitUnknownDraft = async (e: React.FormEvent, saveCatalogOnly = false) => {
    e.preventDefault();
    if (!unknownDraft) return;
    const cleanName = unknownDraft.brandName.trim();
    const parsedPrice = parseOptionalEmergencyPrice(unknownDraft.unitPriceText);
    const quantity = Math.max(1, Math.round(Number(unknownDraft.quantity) || 1));
    const gross = parsedPrice !== null ? roundMoney2(parsedPrice * quantity) : null;
    const lineDiscount =
      parsedPrice !== null && gross !== null
        ? roundMoney2(Math.min(gross, Math.max(0, Number(unknownDraft.lineDiscountText) || 0)))
        : 0;

    let savedCatalogId: string | undefined;
    if (saveCatalogOnly || unknownDraft.alsoSaveToCatalog) {
      const catRes = await saveEmergencyCatalogBarcode({
        barcode: unknownDraft.barcode.trim(),
        brandName: cleanName,
        genericName: unknownDraft.genericName.trim(),
        strength: unknownDraft.strength.trim(),
        dosageForm: unknownDraft.dosageForm.trim(),
        packSize: unknownDraft.packSize.trim(),
        unitPrice: parsedPrice,
        priceSource: parsedPrice !== null ? unknownDraft.priceSource : 'unspecified',
        priceSourceNote: unknownDraft.priceSourceNote,
        priceSourceUrl: unknownDraft.priceSourceUrl,
        priceCheckedAt: unknownDraft.priceCheckedAt,
        notes: unknownDraft.itemNotes.trim(),
        drugs: drugsRef.current,
        actorUid,
        actorName,
      });
      savedCatalogId = catRes.catalogItem?.id;
      await onDataChanged();
    }

    if (saveCatalogOnly) {
      setUnknownDraft(null);
      flashBanner(
        `تم حفظ كود الصنف بنجاح (${unknownDraft.barcode}) — جاهز لمسح الصنف التالي`,
        unknownDraft.barcodeValid ? 'success' : 'warning'
      );
      window.setTimeout(() => barcodeInputRef.current?.focus(), 40);
      return;
    }

    const newItem: PosCartItem = {
      tempId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      drugId: null,
      emergencyCatalogId: savedCatalogId || null,
      brandName: cleanName,
      genericName: unknownDraft.genericName.trim(),
      strength: unknownDraft.strength.trim(),
      dosageForm: unknownDraft.dosageForm.trim(),
      packSize: unknownDraft.packSize.trim(),
      barcode: unknownDraft.barcode.trim(),
      hasBarcode: true,
      barcodeValid: unknownDraft.barcodeValid,
      barcodeWarning: unknownDraft.barcodeWarning,
      unitPrice: parsedPrice,
      quantity,
      lineDiscount,
      catalogStatus: 'temporary_unknown',
      priceSource: parsedPrice !== null ? (unknownDraft.priceSource === 'unspecified' ? 'manual' : unknownDraft.priceSource) : 'unspecified',
      priceSourceNote: unknownDraft.priceSourceNote,
      priceSourceUrl: unknownDraft.priceSourceUrl,
      priceCheckedAt: unknownDraft.priceCheckedAt,
      itemNotes: unknownDraft.itemNotes.trim(),
    };
    setCart((prev) => [newItem, ...prev]);
    setUnknownDraft(null);
    flashBanner(
      `تمت إضافة "${getEmergencyItemDisplayName(newItem)}"${parsedPrice === null ? ' (السعر غير محدد)' : ''}`,
      'success'
    );
    window.setTimeout(() => barcodeInputRef.current?.focus(), 40);
  };

  const submitManualItem = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = manualDraft.brandName.trim();
    const parsedPrice = parseOptionalEmergencyPrice(manualDraft.unitPriceText);
    const quantity = Math.max(1, Math.round(Number(manualDraft.quantity) || 1));
    const gross = parsedPrice !== null ? roundMoney2(parsedPrice * quantity) : null;
    const lineDiscount =
      parsedPrice !== null && gross !== null
        ? roundMoney2(Math.min(gross, Math.max(0, Number(manualDraft.lineDiscountText) || 0)))
        : 0;

    const newItem: PosCartItem = {
      tempId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      drugId: null,
      brandName: cleanName,
      genericName: manualDraft.genericName.trim(),
      strength: manualDraft.strength.trim(),
      dosageForm: manualDraft.dosageForm.trim(),
      packSize: '',
      barcode: '',
      hasBarcode: false,
      unitPrice: parsedPrice,
      quantity,
      lineDiscount,
      catalogStatus: 'temporary_unknown',
      priceSource: parsedPrice !== null ? 'manual' : 'unspecified',
      priceSourceNote: parsedPrice !== null ? 'إدخال يدوي بدون باركود' : undefined,
      itemNotes: manualDraft.itemNotes.trim(),
    };
    setCart((prev) => [newItem, ...prev]);
    setManualDraft({
      brandName: '',
      genericName: '',
      strength: '',
      dosageForm: '',
      unitPriceText: '',
      quantity: 1,
      lineDiscountText: '0',
      itemNotes: '',
    });
    setManualOpen(false);
    flashBanner(
      `تمت إضافة "${getEmergencyItemDisplayName(newItem)}" بدون باركود${parsedPrice === null ? ' (السعر غير محدد)' : ''}`,
      'success'
    );
  };

  // Run Google / All price lookup for a cart item (never auto-applies)
  const runCartItemPriceLookup = async (
    item: PosCartItem,
    sourceMode: PriceSearchSourceId = 'google'
  ) => {
    setExpandedItemIds((prev) => new Set(prev).add(item.tempId));
    setItemLookupMap((prev) => ({
      ...prev,
      [item.tempId]: { loading: true, sourceMode, result: prev[item.tempId]?.result || null, error: '' },
    }));

    try {
      const result = await lookupSfdaPriceByBarcodeOrDrug({
        barcode: item.hasBarcode ? item.barcode : undefined,
        brandName: item.brandName,
        genericName: item.genericName,
        strength: item.strength,
        dosageForm: item.dosageForm,
        packSize: item.packSize,
        source: sourceMode,
        includeCommercialComparison: true,
        forceRefresh: true,
      });
      setItemLookupMap((prev) => ({
        ...prev,
        [item.tempId]: { loading: false, sourceMode, result, error: '' },
      }));
    } catch (err) {
      setItemLookupMap((prev) => ({
        ...prev,
        [item.tempId]: {
          loading: false,
          sourceMode,
          result: null,
          error:
            err instanceof Error
              ? err.message
              : 'تعذر البحث الإلكتروني حالياً. يمكنك إدخال السعر يدوياً أو تركه غير محدد.',
        },
      }));
    }
  };

  const applyConfirmedLookupPrice = (
    tempId: string,
    rawPrice: string | number,
    sourceLabel: string,
    sourceUrl?: string,
    checkedAt?: string
  ) => {
    const parsed = parseOptionalEmergencyPrice(rawPrice);
    if (parsed === null || parsed <= 0) return;
    setCart((prev) =>
      prev.map((it) =>
        it.tempId === tempId
          ? {
              ...it,
              unitPrice: parsed,
              priceSource: 'google',
              priceSourceNote: sourceLabel,
              priceSourceUrl: sourceUrl || it.priceSourceUrl,
              priceCheckedAt: checkedAt || new Date().toISOString(),
            }
          : it
      )
    );
    flashBanner(`تم اعتماد السعر ${parsed.toFixed(2)} ر.س (${sourceLabel})`, 'success');
  };

  const runUnknownDraftPriceLookup = async (sourceMode: PriceSearchSourceId = 'google') => {
    if (!unknownDraft) return;
    setUnknownPriceState({ loading: true, sourceMode, result: null, error: '' });
    try {
      const result = await lookupSfdaPriceByBarcodeOrDrug({
        barcode: unknownDraft.barcode,
        brandName: unknownDraft.brandName,
        genericName: unknownDraft.genericName,
        strength: unknownDraft.strength,
        dosageForm: unknownDraft.dosageForm,
        source: sourceMode,
        includeCommercialComparison: true,
        forceRefresh: true,
      });
      setUnknownPriceState({ loading: false, sourceMode, result, error: '' });
    } catch (err) {
      setUnknownPriceState({
        loading: false,
        sourceMode,
        result: null,
        error:
          err instanceof Error
            ? err.message
            : 'تعذر البحث حالياً (وضع عدم الاتصال). يمكنك ترك السعر غير محدد وإضافته لاحقاً.',
      });
    }
  };

  const cartTotals = useMemo(() => {
    let pricedSubtotalGross = 0;
    let discount = 0;
    let pricedSubtotalNet = 0;
    let units = 0;
    let unpricedCount = 0;
    let unnamedCount = 0;

    for (const item of cart) {
      units += item.quantity;
      if (!isEmergencyItemNamed(item)) {
        unnamedCount += 1;
      }
      if (item.unitPrice !== null && Number.isFinite(item.unitPrice) && item.unitPrice >= 0) {
        const g = roundMoney2(item.unitPrice * item.quantity);
        const d = roundMoney2(Math.min(g, Math.max(0, item.lineDiscount)));
        pricedSubtotalGross = roundMoney2(pricedSubtotalGross + g);
        discount = roundMoney2(discount + d);
        pricedSubtotalNet = roundMoney2(pricedSubtotalNet + roundMoney2(g - d));
      } else {
        unpricedCount += 1;
      }
    }

    const hasIncompletePrices = unpricedCount > 0;
    return {
      itemCount: cart.length,
      units,
      pricedSubtotalGross,
      discount,
      pricedSubtotalNet,
      hasIncompletePrices,
      unpricedCount,
      unnamedCount,
    };
  }, [cart]);

  const handleSaveSale = async () => {
    if (cart.length === 0 || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      const result = await saveEmergencySale({
        items: cart.map((item) => ({
          drugId: item.drugId,
          emergencyCatalogId: item.emergencyCatalogId || null,
          brandName: item.brandName,
          genericName: item.genericName,
          strength: item.strength,
          dosageForm: item.dosageForm,
          packSize: item.packSize,
          barcode: item.barcode,
          hasBarcode: item.hasBarcode,
          unitPrice: item.unitPrice,
          savedReferencePrice: item.savedReferencePrice,
          quantity: item.quantity,
          lineDiscount: item.lineDiscount,
          catalogStatus: item.catalogStatus,
          priceSource: item.unitPrice !== null ? item.priceSource : 'unspecified',
          priceSourceNote: item.priceSourceNote,
          priceSourceUrl: item.priceSourceUrl,
          priceCheckedAt: item.priceCheckedAt,
          itemNotes: item.itemNotes,
        })),
        notes: saleNotes,
        actorUid,
        actorName,
      });

      setSavedReceipt({ sale: result.sale, items: result.items });
      setCart([]);
      setSaleNotes('');
      setShowSaleNotes(false);
      setItemLookupMap({});
      setExpandedItemIds(new Set());
      await onDataChanged();
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'تعذر حفظ عملية البيع محلياً. حاول مرة أخرى.'
      );
    } finally {
      setSaving(false);
    }
  };

  const startNewSale = () => {
    setSavedReceipt(null);
    setSaveError('');
    setCart([]);
    setSaleNotes('');
    setShowSaleNotes(false);
    setUnknownDraft(null);
    setItemLookupMap({});
    setExpandedItemIds(new Set());
    setTimeout(() => barcodeInputRef.current?.focus(), 60);
  };

  const filteredCatalogItems = useMemo(() => {
    const q = catalogSearchQuery.trim().toLowerCase();
    return catalogItems
      .filter((c) => !c.deleted)
      .filter((c) => {
        if (!q) return true;
        return (
          c.barcode.toLowerCase().includes(q) ||
          c.brandName.toLowerCase().includes(q) ||
          c.genericName.toLowerCase().includes(q) ||
          (c.notes || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
  }, [catalogItems, catalogSearchQuery]);

  const submitCatalogQuickEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCatalogItem || editingCatalogItem.saving) return;
    setEditingCatalogItem((prev) => prev && { ...prev, saving: true });
    try {
      const parsedPrice = parseOptionalEmergencyPrice(editingCatalogItem.unitPriceText);
      const res = await updateEmergencyCatalogItem({
        id: editingCatalogItem.item.id,
        brandName: editingCatalogItem.brandName,
        genericName: editingCatalogItem.genericName,
        strength: editingCatalogItem.strength,
        dosageForm: editingCatalogItem.dosageForm,
        packSize: editingCatalogItem.packSize,
        unitPrice: parsedPrice,
        notes: editingCatalogItem.notes,
        syncToUncompletedSaleItems: editingCatalogItem.syncToUncompleted,
        actorName,
        actorUid,
      });
      await onDataChanged();
      setEditingCatalogItem(null);
      flashBanner(
        `تم تحديث بيانات الكود (${res.catalogItem.barcode})${
          res.updatedSaleItemsCount > 0
            ? ` وتحديث ${res.updatedSaleItemsCount} بند بيع غير مكتمل`
            : ''
        }`,
        'success'
      );
    } catch (err) {
      flashBanner(
        err instanceof Error ? err.message : 'تعذر تحديث بيانات الصنف.',
        'warning'
      );
      setEditingCatalogItem((prev) => prev && { ...prev, saving: false });
    }
  };

  const hasSearchResults =
    dbSearchResults.drugs.length > 0 || dbSearchResults.catalog.length > 0;

  return (
    <div
      className={`space-y-4 overflow-x-clip ${
        posMode === 'sale' && cart.length > 0 ? 'pb-24 xl:pb-0' : ''
      }`}
    >
      {/* Hidden file input always mounted so menu trigger works reliably */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleImageFileScan}
      />

      {/* Sleek Compact Top Bar */}
      <header className="flex items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-3 shadow-xs">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 border border-emerald-200/80 dark:border-emerald-800/70 flex items-center justify-center shrink-0">
            {posMode === 'sale' ? (
              <ShoppingCart className="w-5 h-5" />
            ) : (
              <PackagePlus className="w-5 h-5 text-sky-600 dark:text-sky-400" />
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight truncate">
              {posMode === 'sale' ? 'الكاشير' : 'تكويد الأصناف'}
            </h1>
            <span className="text-slate-300 dark:text-slate-700 select-none" aria-hidden="true">
              ·
            </span>
            <span
              className={`inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap ${
                isOnline
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              {isOnline ? 'متصل' : 'دون إنترنت'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {posMode === 'catalog' && (
            <button
              type="button"
              onClick={() => {
                setPosMode('sale');
                window.setTimeout(() => barcodeInputRef.current?.focus(), 40);
              }}
              className="inline-flex items-center gap-1.5 h-10 px-3 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition"
            >
              <ArrowRight className="w-4 h-4" />
              <span className="hidden sm:inline">العودة للكاشير</span>
              <span className="sm:hidden">الكاشير</span>
            </button>
          )}

          {/* Secondary Actions Dropdown Menu */}
          <div ref={menuRef} className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={actionsMenuOpen}
              onClick={() => setActionsMenuOpen((v) => !v)}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-3 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition"
              title="المزيد من الخيارات"
            >
              <MoreVertical className="w-4 h-4" />
              <span className="hidden sm:inline">الخيارات</span>
              {pendingTitanCount > 0 && (
                <span className="w-2 h-2 rounded-full bg-rose-500" aria-label={`${pendingTitanCount} بانتظار تيتان`} />
              )}
            </button>

            {actionsMenuOpen && (
              <div
                role="menu"
                className="absolute left-0 top-12 z-40 w-72 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-2 text-xs overflow-hidden"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setActionsMenuOpen(false);
                    onOpenSalesLog();
                  }}
                  className="w-full px-4 py-2.5 text-right flex items-center justify-between gap-2 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                >
                  <span className="inline-flex items-center gap-2.5 font-semibold">
                    <ClipboardList className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    سجل المبيعات ومطابقة تيتان
                  </span>
                  {pendingTitanCount > 0 && (
                    <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                      {pendingTitanCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setActionsMenuOpen(false);
                    const nextMode = posMode === 'sale' ? 'catalog' : 'sale';
                    setPosMode(nextMode);
                    window.setTimeout(() => barcodeInputRef.current?.focus(), 40);
                  }}
                  className="w-full px-4 py-2.5 text-right flex items-center justify-between gap-2 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                >
                  <span className="inline-flex items-center gap-2.5 font-semibold">
                    {posMode === 'sale' ? (
                      <PackagePlus className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    ) : (
                      <ShoppingBag className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    )}
                    {posMode === 'sale' ? 'تكويد الأصناف بالباركود' : 'وضع البيع السريع'}
                  </span>
                  {posMode === 'sale' && (
                    <span className="font-mono text-slate-500 dark:text-slate-400">
                      {activeCatalogCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setActionsMenuOpen(false);
                    imageInputRef.current?.click();
                  }}
                  className="w-full px-4 py-2.5 text-right flex items-center gap-2.5 font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                >
                  <ImagePlus className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  قراءة باركود من صورة
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => toggleSound()}
                  className="w-full px-4 py-2.5 text-right flex items-center justify-between gap-2 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                >
                  <span className="inline-flex items-center gap-2.5 font-semibold">
                    {soundEnabled ? (
                      <Volume2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <VolumeX className="w-4 h-4 text-slate-400" />
                    )}
                    صوت الكاشير
                  </span>
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {soundEnabled ? 'مفعّل' : 'مكتوم'}
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    unlockScannerAudio();
                    setSoundSettingsOpen((v) => !v);
                  }}
                  className="w-full px-4 py-2.5 text-right flex items-center justify-between gap-2 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                >
                  <span className="inline-flex items-center gap-2.5 font-semibold">
                    <SlidersHorizontal className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    ضبط صوت الباركود
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {soundSettingsOpen ? 'إخفاء' : 'فتح'}
                  </span>
                </button>

                {soundSettingsOpen && (
                  <div className="px-3 py-2">
                    <BarcodeAudioSettingsCard compact />
                  </div>
                )}

                {posMode === 'sale' && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setActionsMenuOpen(false);
                      startNewSale();
                    }}
                    className="w-full px-4 py-2.5 text-right flex items-center gap-2.5 font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                  >
                    <RefreshCw className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                    عملية بيع جديدة
                  </button>
                )}

                <div className="mt-2 pt-2.5 px-4 pb-1 border-t border-slate-100 dark:border-slate-800 space-y-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                  <div className="flex items-center justify-between">
                    <span>{liveClock.saleDateDisplay}</span>
                    <span>{liveClock.saleTimeLocal}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>فواتير اليوم: {todaySalesCount}</span>
                    <span>مكوّد: {activeCatalogCount}</span>
                  </div>
                  {pendingTitanCount > 0 && (
                    <div className="text-rose-600 dark:text-rose-400 font-semibold font-sans">
                      بانتظار مطابقة تيتان: {pendingTitanCount}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Saved Confirmation Card (Sale Mode) */}
      {savedReceipt && posMode === 'sale' && (
        <div className="bg-emerald-50/90 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-700 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-emerald-950 dark:text-emerald-100">
                تم حفظ الفاتورة بنجاح
              </h2>
              <p className="text-xs text-emerald-800 dark:text-emerald-300 mt-0.5 font-mono flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-bold">#{savedReceipt.sale.receiptNumber}</span>
                <span>·</span>
                <span>{savedReceipt.sale.saleDateDisplay}</span>
                <span>·</span>
                <span>{savedReceipt.sale.saleTimeLocal}</span>
                <span>·</span>
                {savedReceipt.sale.hasIncompletePrices || savedReceipt.sale.netTotal === null ? (
                  <span className="font-sans font-bold text-amber-800 dark:text-amber-300">
                    غير مكتمل ({(savedReceipt.sale.pricedSubtotalNet ?? 0).toFixed(2)} ر.س)
                  </span>
                ) : (
                  <span className="font-bold">{savedReceipt.sale.netTotal.toFixed(2)} ر.س</span>
                )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                triggerEmergencyReportPrint({
                  mode: 'receipt',
                  title: `إيصال بيع طوارئ — ${savedReceipt.sale.receiptNumber}`,
                  subtitle: `التاريخ: ${savedReceipt.sale.saleDateDisplay} • الوقت: ${savedReceipt.sale.saleTimeLocal}`,
                  sales: [savedReceipt.sale],
                  items: savedReceipt.items,
                })
              }
              className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl text-xs font-bold bg-white dark:bg-slate-900 text-slate-800 dark:text-white border border-emerald-300 dark:border-emerald-700 hover:bg-emerald-50 dark:hover:bg-slate-800"
            >
              <Printer className="w-4 h-4" />
              طباعة
            </button>
            <button
              type="button"
              onClick={startNewSale}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              <Plus className="w-4 h-4" />
              بيع جديد
            </button>
          </div>
        </div>
      )}

      {/* Feedback Banner */}
      {lastScannedBanner && (
        <div
          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold border ${
            lastScannedBanner.tone === 'success'
              ? 'bg-emerald-50/80 text-emerald-800 border-emerald-200 dark:bg-emerald-950/35 dark:text-emerald-200 dark:border-emerald-800'
              : lastScannedBanner.tone === 'warning'
                ? 'bg-amber-50/90 text-amber-900 border-amber-200 dark:bg-amber-950/35 dark:text-amber-200 dark:border-amber-800'
                : 'bg-sky-50/80 text-sky-800 border-sky-200 dark:bg-sky-950/35 dark:text-sky-200 dark:border-sky-800'
          }`}
        >
          <span className="min-w-0 break-words">{lastScannedBanner.text}</span>
          <button
            type="button"
            onClick={() => setLastScannedBanner(null)}
            className="p-1 opacity-70 hover:opacity-100 shrink-0"
            aria-label="إغلاق التنبيه"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* MODE 1: QUICK CODING MODE (Preserved intact, clean styling) */}
      {posMode === 'catalog' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleBarcodeCaptured(barcodeInput, false);
                }}
                className="md:col-span-6 flex gap-2 min-w-0"
              >
                <div className="relative flex-1 min-w-0">
                  <Barcode className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={barcodeInputRef}
                    type="text"
                    dir="ltr"
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(e.target.value)}
                    placeholder="امسح الباركود لحفظه مباشرة..."
                    className="w-full h-11 pr-9 pl-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!barcodeInput.trim()}
                  className="h-11 px-4 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white shrink-0"
                >
                  حفظ الكود
                </button>
              </form>

              <div className="md:col-span-6 flex flex-wrap sm:flex-nowrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    unlockScannerAudio();
                    setCameraOpen((v) => !v);
                  }}
                  className={`flex-1 h-11 inline-flex items-center justify-center gap-1.5 px-4 rounded-xl text-xs font-bold transition ${
                    cameraOpen
                      ? 'bg-rose-600 hover:bg-rose-700 text-white'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  }`}
                >
                  <Camera className="w-4 h-4" />
                  {cameraOpen ? 'إيقاف الكاميرا' : 'مسح بالكاميرا'}
                </button>

                <button
                  type="button"
                  onClick={() => setCodingExtraOpen((v) => !v)}
                  className="h-11 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 inline-flex items-center gap-1.5 shrink-0"
                >
                  <Edit3 className="w-4 h-4 text-sky-600" />
                  {codingExtraOpen ? 'إخفاء الحقول' : 'بيانات اختيارية'}
                </button>
              </div>
            </div>

            {codingExtraOpen && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                <input
                  type="text"
                  value={codingDraft.brandName}
                  onChange={(e) => setCodingDraft((p) => ({ ...p, brandName: e.target.value }))}
                  placeholder="الاسم التجاري (اختياري)"
                  className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
                <input
                  type="text"
                  value={codingDraft.genericName}
                  onChange={(e) => setCodingDraft((p) => ({ ...p, genericName: e.target.value }))}
                  placeholder="الاسم العلمي (اختياري)"
                  className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
                <input
                  type="text"
                  value={codingDraft.strength}
                  onChange={(e) => setCodingDraft((p) => ({ ...p, strength: e.target.value }))}
                  placeholder="التركيز (اختياري)"
                  className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={codingDraft.unitPriceText}
                  onChange={(e) => setCodingDraft((p) => ({ ...p, unitPriceText: e.target.value }))}
                  placeholder="السعر ر.س (اختياري)"
                  className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold tabular-nums"
                />
                <input
                  type="text"
                  value={codingDraft.notes}
                  onChange={(e) => setCodingDraft((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="ملاحظة (اختياري)"
                  className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
              </div>
            )}

            {cameraOpen && (
              <div className="border border-slate-300 dark:border-slate-700 rounded-xl overflow-hidden bg-slate-950 relative">
                <div className="flex items-center justify-between px-3 py-2 bg-slate-900 text-white text-xs">
                  <span className="flex items-center gap-2 font-semibold">
                    <Camera className="w-4 h-4 text-emerald-400" />
                    قارئ التكويد المستمر
                  </span>
                  <button
                    type="button"
                    onClick={() => setCameraOpen(false)}
                    className="text-slate-300 hover:text-white"
                  >
                    إغلاق
                  </button>
                </div>
                {cameraError ? (
                  <div className="p-6 text-center text-sm text-rose-300">{cameraError}</div>
                ) : (
                  <div className="relative flex justify-center bg-black">
                    <video ref={videoRef} playsInline muted className="w-full max-h-64 object-cover" />
                    <div className="pointer-events-none absolute inset-x-10 top-1/2 -translate-y-1/2 h-24 border-2 border-emerald-400/80 rounded-xl shadow-[0_0_0_9999px_rgba(0,0,0,0.28)]" />
                  </div>
                )}
              </div>
            )}
          </div>

          {lastCodedResult && (
            <div
              className={`rounded-2xl border p-4 space-y-3 ${
                lastCodedResult.status === 'created'
                  ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-300 dark:border-emerald-700'
                  : 'bg-sky-50/70 dark:bg-sky-950/25 border-sky-300 dark:border-sky-700'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <CheckCircle2
                    className={`w-5 h-5 shrink-0 mt-0.5 ${
                      lastCodedResult.status === 'created' ? 'text-emerald-600' : 'text-sky-600'
                    }`}
                  />
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      {lastCodedResult.message}
                    </h3>
                    <div className="text-xs text-slate-600 dark:text-slate-300 font-mono mt-0.5" dir="ltr">
                      {lastCodedResult.barcode}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {lastCodedResult.catalogItem && (
                    <button
                      type="button"
                      onClick={() => {
                        const item = lastCodedResult.catalogItem!;
                        setEditingCatalogItem({
                          item,
                          brandName: item.brandName || '',
                          genericName: item.genericName || '',
                          strength: item.strength || '',
                          dosageForm: item.dosageForm || '',
                          packSize: item.packSize || '',
                          unitPriceText:
                            item.unitPrice !== null && item.unitPrice !== undefined
                              ? String(item.unitPrice)
                              : '',
                          notes: item.notes || '',
                          syncToUncompleted: true,
                          saving: false,
                        });
                      }}
                      className="h-9 px-3 rounded-lg text-xs font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-white"
                    >
                      استكمال الاسم / السعر
                    </button>
                  )}
                  {lastCodedResult.matchedDrug && (
                    <button
                      type="button"
                      onClick={() => onOpenDrugDetail(lastCodedResult.matchedDrug!.id)}
                      className="h-9 px-3 rounded-lg text-xs font-bold bg-sky-600 text-white"
                    >
                      عرض ملف الدواء
                    </button>
                  )}
                </div>
              </div>

              {lastCodedResult.barcodeValid ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-3 max-w-sm">
                  <RealBarcodeDisplay
                    code={lastCodedResult.barcode}
                    brandName={
                      lastCodedResult.matchedDrug?.brandName ||
                      (lastCodedResult.catalogItem
                        ? getEmergencyItemDisplayName(lastCodedResult.catalogItem)
                        : 'صنف مكوّد')
                    }
                    compact
                    showActions={false}
                  />
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-xs font-semibold text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    {lastCodedResult.barcodeWarning ||
                      'تنبيه: الباركود غير قياسي — تم حفظ الرقم كما هو دون توليد صورة باركود.'}
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                الأصناف المكوّدة{' '}
                <span className="font-mono text-sm text-slate-500 dark:text-slate-400 font-normal">
                  ({filteredCatalogItems.length})
                </span>
              </h2>
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={catalogSearchQuery}
                  onChange={(e) => setCatalogSearchQuery(e.target.value)}
                  placeholder="بحث برقم الباركود أو الاسم..."
                  className="w-full h-10 pr-9 pl-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
              </div>
            </div>

            {filteredCatalogItems.length === 0 ? (
              <div className="text-center py-8 text-xs text-slate-500 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl">
                لا توجد أصناف مكوّدة مطابقة — امسح أي باركود في الأعلى لحفظه مباشرة.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredCatalogItems.slice(0, 40).map((cat) => {
                  const named = isEmergencyItemNamed(cat);
                  const priced = cat.unitPrice !== null && cat.unitPrice !== undefined;
                  return (
                    <div
                      key={cat.id}
                      className="border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 bg-slate-50/40 dark:bg-slate-800/30 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className={`font-bold text-sm truncate ${named ? 'text-slate-900 dark:text-white' : 'text-amber-800 dark:text-amber-300'}`}>
                            {named ? cat.brandName : 'صنف بدون اسم'}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1.5 font-mono">
                            <span dir="ltr">{cat.barcode}</span>
                            {cat.genericName && (
                              <>
                                <span>·</span>
                                <span className="font-sans truncate">{cat.genericName}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <span
                          className={`text-xs font-bold tabular-nums shrink-0 ${
                            priced
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {priced ? `${Number(cat.unitPrice).toFixed(2)} ر.س` : 'غير محدد'}
                        </span>
                      </div>

                      {!cat.barcodeValid && (
                        <div className="text-[11px] text-amber-800 dark:text-amber-300 flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>{cat.barcodeWarning || 'باركود غير قياسي'}</span>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-slate-700/70">
                        <span className="text-[11px] font-mono text-slate-400">
                          {cat.addedDateDisplay} · {cat.addedTimeLocal}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setEditingCatalogItem({
                                item: cat,
                                brandName: cat.brandName || '',
                                genericName: cat.genericName || '',
                                strength: cat.strength || '',
                                dosageForm: cat.dosageForm || '',
                                packSize: cat.packSize || '',
                                unitPriceText:
                                  cat.unitPrice !== null && cat.unitPrice !== undefined
                                    ? String(cat.unitPrice)
                                    : '',
                                notes: cat.notes || '',
                                syncToUncompleted: true,
                                saving: false,
                              })
                            }
                            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            تعديل
                          </button>
                          <button
                            type="button"
                            onClick={() => addCatalogItemToCart(cat)}
                            className="inline-flex items-center gap-1 h-8 px-3 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            بيع
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODE 2: POS SALE MODE (Clean, Fast, Focused Cashier) */}
      {posMode === 'sale' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Primary Selling Area (8 cols) */}
          <section className="xl:col-span-8 space-y-4 min-w-0">
            {/* Search & Barcode Entry Toolbar */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 shadow-xs space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                {/* Live Name / Barcode Search */}
                <div className="md:col-span-7 relative min-w-0">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={dbSearchQuery}
                    onChange={(e) => setDbSearchQuery(e.target.value)}
                    placeholder="ابحث باسم الدواء أو الباركود..."
                    className="w-full h-11 pr-10 pl-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                  />
                  {dbSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setDbSearchQuery('')}
                      aria-label="مسح البحث"
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}

                  {hasSearchResults && (
                    <div className="absolute z-30 left-0 right-0 mt-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                      {dbSearchResults.drugs.map((d) => {
                        const meta = [d.strength, d.dosageForm, d.packSize].filter(Boolean).join(' · ');
                        return (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => addDatabaseDrugToCart(d)}
                            className="w-full text-right px-4 py-3 hover:bg-emerald-50/70 dark:hover:bg-slate-800 flex items-center justify-between gap-3 transition"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-sm text-slate-900 dark:text-white truncate">
                                {d.brandName}
                              </div>
                              {(meta || d.barcode) && (
                                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                                  {meta}
                                  {meta && d.barcode ? ' · ' : ''}
                                  {d.barcode && (
                                    <span className="font-mono" dir="ltr">
                                      {d.barcode}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                            <div className="text-sm font-bold tabular-nums text-emerald-700 dark:text-emerald-400 shrink-0">
                              {d.price ? d.price : 'غير محدد'}
                            </div>
                          </button>
                        );
                      })}
                      {dbSearchResults.catalog.map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => addCatalogItemToCart(cat)}
                          className="w-full text-right px-4 py-3 hover:bg-sky-50/70 dark:hover:bg-slate-800 flex items-center justify-between gap-3 transition"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-sm text-slate-900 dark:text-white truncate">
                              {getEmergencyItemDisplayName(cat)}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
                              <span>مكوّد</span>
                              <span>·</span>
                              <span className="font-mono" dir="ltr">
                                {cat.barcode}
                              </span>
                            </div>
                          </div>
                          <div className="text-sm font-bold tabular-nums text-sky-700 dark:text-sky-400 shrink-0">
                            {cat.unitPrice !== null && cat.unitPrice !== undefined
                              ? `${Number(cat.unitPrice).toFixed(2)} ر.س`
                              : 'غير محدد'}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Barcode Input (USB Scanner / Direct Enter) */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleBarcodeCaptured(barcodeInput, false);
                  }}
                  className="md:col-span-5 flex gap-2 min-w-0"
                >
                  <div className="relative flex-1 min-w-0">
                    <Barcode className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      ref={barcodeInputRef}
                      type="text"
                      dir="ltr"
                      value={barcodeInput}
                      onChange={(e) => setBarcodeInput(e.target.value)}
                      placeholder="باركود / USB..."
                      aria-label="إدخال أو مسح الباركود"
                      className="w-full h-11 pr-9 pl-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 focus:border-sky-500 outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={!barcodeInput.trim()}
                    className="h-11 px-3.5 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 disabled:opacity-40 text-white shrink-0 transition"
                  >
                    إضافة
                  </button>
                </form>
              </div>

              {/* Primary Camera Action & Manual Item Trigger */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    unlockScannerAudio();
                    setCameraOpen((v) => !v);
                  }}
                  className={`flex-1 sm:flex-initial h-11 inline-flex items-center justify-center gap-2 px-5 rounded-xl text-sm font-bold transition shadow-xs ${
                    cameraOpen
                      ? 'bg-rose-600 hover:bg-rose-700 text-white'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  }`}
                >
                  <Camera className="w-4.5 h-4.5" />
                  {cameraOpen ? 'إيقاف الكاميرا' : 'مسح بالكاميرا'}
                </button>

                <button
                  type="button"
                  onClick={() => setManualOpen((v) => !v)}
                  className={`h-11 inline-flex items-center justify-center gap-1.5 px-4 rounded-xl text-xs font-bold border transition ${
                    manualOpen
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
                      : 'bg-white hover:bg-slate-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <Plus className="w-4 h-4" />
                  صنف يدوي
                </button>
              </div>

              {/* Live Camera Viewfinder */}
              {cameraOpen && (
                <div className="border border-slate-300 dark:border-slate-700 rounded-xl overflow-hidden bg-slate-950 relative">
                  <div className="flex items-center justify-between px-3 py-2 bg-slate-900 text-white text-xs">
                    <span className="flex items-center gap-2 font-semibold">
                      <Camera className="w-4 h-4 text-emerald-400" />
                      وجّه الكاميرا نحو الباركود
                    </span>
                    <button
                      type="button"
                      onClick={() => setCameraOpen(false)}
                      className="text-slate-300 hover:text-white font-semibold"
                    >
                      إغلاق
                    </button>
                  </div>
                  {cameraError ? (
                    <div className="p-6 text-center text-sm text-rose-300">{cameraError}</div>
                  ) : (
                    <div className="relative flex justify-center bg-black">
                      <video
                        ref={videoRef}
                        playsInline
                        muted
                        className="w-full max-h-64 object-cover"
                      />
                      <div className="pointer-events-none absolute inset-x-10 top-1/2 -translate-y-1/2 h-24 border-2 border-emerald-400/80 rounded-xl shadow-[0_0_0_9999px_rgba(0,0,0,0.28)]" />
                    </div>
                  )}
                </div>
              )}

              {/* Quick Entry Card for Scanned Unknown Barcode (ALL FIELDS OPTIONAL) */}
              {unknownDraft && (
                <form
                  onSubmit={(e) => void submitUnknownDraft(e, false)}
                  className="bg-amber-50/70 dark:bg-amber-950/25 border border-amber-300 dark:border-amber-700 rounded-2xl p-4 space-y-3.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-amber-950 dark:text-amber-100 flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                        باركود جديد غير مسجل
                      </h3>
                      <p className="text-xs font-mono text-amber-800 dark:text-amber-300 mt-0.5" dir="ltr">
                        {unknownDraft.barcode}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setUnknownDraft(null)}
                      className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-200/50 dark:hover:bg-amber-900/50"
                      aria-label="إغلاق"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {!unknownDraft.barcodeValid && (
                    <div className="text-xs text-amber-900 dark:text-amber-200 flex items-start gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        {unknownDraft.barcodeWarning || 'باركود غير قياسي — سيُحفظ الرقم فقط دون توليد صورة.'}
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={unknownDraft.brandName}
                      onChange={(e) =>
                        setUnknownDraft((prev) => prev && { ...prev, brandName: e.target.value })
                      }
                      placeholder="اسم الصنف (اختياري)"
                      className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                    />
                    <div className="flex gap-1.5">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={unknownDraft.unitPriceText}
                        onChange={(e) => {
                          const val = e.target.value;
                          setUnknownDraft(
                            (prev) =>
                              prev && {
                                ...prev,
                                unitPriceText: val,
                                priceSource: val.trim() ? 'manual' : 'unspecified',
                                priceSourceNote: val.trim() ? 'إدخال يدوي لصنف مؤقت' : undefined,
                              }
                          );
                        }}
                        placeholder="السعر ر.س (اختياري)"
                        className="flex-1 min-w-0 h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-bold tabular-nums"
                      />
                      <button
                        type="button"
                        disabled={unknownPriceState.loading}
                        onClick={() => void runUnknownDraftPriceLookup('google')}
                        className="h-10 px-3 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white shrink-0 inline-flex items-center gap-1"
                        title="البحث عن السعر في Google"
                      >
                        {unknownPriceState.loading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Globe className="w-3.5 h-3.5" />
                        )}
                        Google
                      </button>
                    </div>
                    <input
                      type="text"
                      value={unknownDraft.genericName}
                      onChange={(e) =>
                        setUnknownDraft((prev) => prev && { ...prev, genericName: e.target.value })
                      }
                      placeholder="الاسم العلمي (اختياري)"
                      className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={unknownDraft.strength}
                        onChange={(e) =>
                          setUnknownDraft((prev) => prev && { ...prev, strength: e.target.value })
                        }
                        placeholder="التركيز"
                        className="h-10 px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                      <input
                        type="number"
                        min="1"
                        value={unknownDraft.quantity}
                        onChange={(e) =>
                          setUnknownDraft(
                            (prev) =>
                              prev && { ...prev, quantity: Math.max(1, Number(e.target.value) || 1) }
                          )
                        }
                        placeholder="الكمية"
                        className="h-10 px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold tabular-nums text-center"
                      />
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        disabled={parseOptionalEmergencyPrice(unknownDraft.unitPriceText) === null}
                        value={unknownDraft.lineDiscountText}
                        onChange={(e) =>
                          setUnknownDraft(
                            (prev) => prev && { ...prev, lineDiscountText: e.target.value }
                          )
                        }
                        placeholder="الخصم"
                        className="h-10 px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-50 text-xs tabular-nums text-center"
                      />
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={unknownDraft.alsoSaveToCatalog}
                      onChange={(e) =>
                        setUnknownDraft(
                          (prev) => prev && { ...prev, alsoSaveToCatalog: e.target.checked }
                        )
                      }
                    />
                    حفظ الكود في قاعدة أصناف الطوارئ للاستخدام لاحقاً
                  </label>

                  {(unknownPriceState.error || unknownPriceState.result) && (
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-3 text-xs space-y-2">
                      {unknownPriceState.error && (
                        <p className="text-rose-600 dark:text-rose-400 font-semibold">
                          {unknownPriceState.error}
                        </p>
                      )}
                      {unknownPriceState.result && (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-slate-900 dark:text-white">
                              {unknownPriceState.result.message}
                            </span>
                            <span className="text-slate-500">
                              {unknownPriceState.result.sourceName}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {unknownPriceState.result.recommendedPrice && (
                              <button
                                type="button"
                                onClick={() => {
                                  const p = parseOptionalEmergencyPrice(
                                    unknownPriceState.result!.recommendedPrice
                                  );
                                  if (p === null) return;
                                  setUnknownDraft(
                                    (prev) =>
                                      prev && {
                                        ...prev,
                                        unitPriceText: p.toFixed(2),
                                        priceSource: 'google',
                                        priceSourceNote: unknownPriceState.result!.sourceName,
                                        priceSourceUrl: unknownPriceState.result!.sourceUrl,
                                        priceCheckedAt: unknownPriceState.result!.lastCheckedAt,
                                        brandName:
                                          prev.brandName ||
                                          unknownPriceState.result!.matchedSpecs?.brandName ||
                                          '',
                                        genericName:
                                          prev.genericName ||
                                          unknownPriceState.result!.matchedSpecs?.genericName ||
                                          '',
                                        strength:
                                          prev.strength ||
                                          unknownPriceState.result!.matchedSpecs?.strength ||
                                          '',
                                        dosageForm:
                                          prev.dosageForm ||
                                          unknownPriceState.result!.matchedSpecs?.dosageForm ||
                                          '',
                                      }
                                  );
                                }}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                              >
                                اعتماد: {unknownPriceState.result.recommendedPrice}
                              </button>
                            )}
                            {unknownPriceState.result.pharmacyPrices?.map((offer, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => {
                                  const p = parseOptionalEmergencyPrice(
                                    offer.discountPrice || offer.price
                                  );
                                  if (p === null) return;
                                  setUnknownDraft(
                                    (prev) =>
                                      prev && {
                                        ...prev,
                                        unitPriceText: p.toFixed(2),
                                        priceSource: 'google',
                                        priceSourceNote: offer.pharmacyName,
                                        priceSourceUrl: offer.url,
                                        priceCheckedAt: offer.fetchedAt || offer.updatedAt,
                                      }
                                  );
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/50 text-sky-800 dark:text-sky-200 border border-sky-200 dark:border-sky-800 font-semibold"
                              >
                                {offer.pharmacyName}: {offer.discountPrice || offer.price}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setUnknownDraft(null)}
                      className="h-9 px-3.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800"
                    >
                      إلغاء
                    </button>
                    <button
                      type="button"
                      onClick={(e) => void submitUnknownDraft(e, true)}
                      className="h-9 px-3.5 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white"
                    >
                      حفظ الكود فقط
                    </button>
                    <button
                      type="submit"
                      className="h-9 px-4 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white"
                    >
                      إضافة للسلة
                    </button>
                  </div>
                </form>
              )}

              {/* Manual Item Without Barcode Form */}
              {manualOpen && (
                <form
                  onSubmit={submitManualItem}
                  className="bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      إضافة صنف يدوي بدون باركود
                    </h3>
                    <button
                      type="button"
                      onClick={() => setManualOpen(false)}
                      className="p-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                      aria-label="إغلاق"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    <input
                      type="text"
                      value={manualDraft.brandName}
                      onChange={(e) => setManualDraft((p) => ({ ...p, brandName: e.target.value }))}
                      placeholder="اسم الصنف (اختياري)"
                      className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                    />
                    <input
                      type="text"
                      value={manualDraft.strength}
                      onChange={(e) => setManualDraft((p) => ({ ...p, strength: e.target.value }))}
                      placeholder="التركيز (اختياري)"
                      className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={manualDraft.unitPriceText}
                      onChange={(e) =>
                        setManualDraft((p) => ({ ...p, unitPriceText: e.target.value }))
                      }
                      placeholder="السعر ر.س (اختياري)"
                      className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-bold tabular-nums"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        min="1"
                        value={manualDraft.quantity}
                        onChange={(e) =>
                          setManualDraft((p) => ({
                            ...p,
                            quantity: Math.max(1, Number(e.target.value) || 1),
                          }))
                        }
                        placeholder="الكمية"
                        className="h-10 px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-center tabular-nums"
                      />
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        disabled={parseOptionalEmergencyPrice(manualDraft.unitPriceText) === null}
                        value={manualDraft.lineDiscountText}
                        onChange={(e) =>
                          setManualDraft((p) => ({ ...p, lineDiscountText: e.target.value }))
                        }
                        placeholder="الخصم"
                        className="h-10 px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-50 text-sm text-center tabular-nums"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="h-10 px-4 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 text-white"
                    >
                      إضافة للسلة
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Clean Cart List */}
            {cart.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl py-14 px-6 text-center">
                <ShoppingCart className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
                <h2 className="text-base font-bold text-slate-800 dark:text-slate-200">
                  سلة المبيعات فارغة
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                  امسح الباركود أو ابحث باسم الدواء لبدء الفاتورة
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {cart.map((item) => {
                  const priceDefined =
                    item.unitPrice !== null &&
                    Number.isFinite(item.unitPrice) &&
                    item.unitPrice >= 0;
                  const gross = priceDefined
                    ? roundMoney2(Number(item.unitPrice) * item.quantity)
                    : null;
                  const cleanDisc =
                    priceDefined && gross !== null
                      ? roundMoney2(Math.min(gross, Math.max(0, item.lineDiscount)))
                      : 0;
                  const net =
                    priceDefined && gross !== null ? roundMoney2(gross - cleanDisc) : null;
                  const lookupState = itemLookupMap[item.tempId];
                  const named = isEmergencyItemNamed(item);
                  const barcodeValidation =
                    item.hasBarcode && item.barcode.trim()
                      ? validateEmergencyBarcode(item.barcode.trim())
                      : null;
                  const barcodeIsValid = Boolean(
                    item.hasBarcode &&
                      item.barcode.trim() &&
                      barcodeValidation?.valid &&
                      item.barcodeValid !== false
                  );
                  const hasBarcodeWarning = Boolean(
                    item.hasBarcode && item.barcode.trim() && !barcodeIsValid
                  );
                  const isExpanded =
                    expandedItemIds.has(item.tempId) ||
                    Boolean(lookupState && (lookupState.loading || lookupState.error || lookupState.result));
                  const hasExtraMeta =
                    cleanDisc > 0 ||
                    Boolean(item.itemNotes.trim()) ||
                    hasBarcodeWarning ||
                    Boolean(lookupState?.result || lookupState?.error);
                  const distMeta = [item.strength, item.packSize].filter(Boolean).join(' · ');

                  return (
                    <article
                      key={item.tempId}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 shadow-xs transition"
                    >
                      {/* Row 1: Essential Drug Identity + Delete */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          {item.catalogStatus === 'temporary_unknown' || !named ? (
                            <input
                              type="text"
                              value={item.brandName}
                              placeholder="اسم الصنف (اختياري)"
                              onChange={(e) =>
                                setCart((prev) =>
                                  prev.map((x) =>
                                    x.tempId === item.tempId
                                      ? { ...x, brandName: e.target.value }
                                      : x
                                  )
                                )
                              }
                              className="w-full max-w-sm h-9 font-bold text-sm sm:text-base text-slate-900 dark:text-white bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={() => item.drugId && onOpenDrugDetail(item.drugId)}
                              className="font-bold text-sm sm:text-base text-slate-900 dark:text-white hover:text-sky-600 dark:hover:text-sky-400 text-right leading-snug break-words"
                            >
                              {item.brandName}
                            </button>
                          )}

                          {(distMeta || !named || cleanDisc > 0) && (
                            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              {distMeta && <span>{distMeta}</span>}
                              {!named && (
                                <span className="text-amber-700 dark:text-amber-400 font-semibold">
                                  بدون اسم
                                </span>
                              )}
                              {cleanDisc > 0 && (
                                <span className="text-rose-600 dark:text-rose-400 font-semibold tabular-nums">
                                  خصم -{cleanDisc.toFixed(2)}
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            const label = getEmergencyItemDisplayName(item);
                            void requestDelete({
                              itemName: label,
                              itemType: 'صنف في سلة الكاشير',
                              impactNote: 'سيُزال من الفاتورة الحالية فقط قبل حفظها.',
                              recoverable: false,
                              onConfirm: () => {
                                setCart((prev) => prev.filter((x) => x.tempId !== item.tempId));
                                setExpandedItemIds((prev) => {
                                  const next = new Set(prev);
                                  next.delete(item.tempId);
                                  return next;
                                });
                              },
                            });
                          }}
                          className="w-10 h-10 -mt-1 -ml-1 rounded-xl flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition shrink-0"
                          title="حذف الصنف"
                          aria-label={`حذف ${getEmergencyItemDisplayName(item)}`}
                        >
                          <Trash2 className="w-4.5 h-4.5" />
                        </button>
                      </div>

                      {/* Row 2: Quantity Stepper, Unit Price, Line Total, Details Toggle */}
                      <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-end gap-3">
                        {/* Quantity */}
                        <div className="shrink-0">
                          <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                            الكمية
                          </label>
                          <div className="inline-flex items-center h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 overflow-hidden">
                            <button
                              type="button"
                              aria-label="إنقاص الكمية"
                              onClick={() =>
                                setCart((prev) =>
                                  prev.map((x) =>
                                    x.tempId === item.tempId
                                      ? { ...x, quantity: Math.max(1, x.quantity - 1) }
                                      : x
                                  )
                                )
                              }
                              className="w-10 h-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition"
                            >
                              <Minus className="w-4 h-4" />
                            </button>
                            <input
                              type="number"
                              min="1"
                              value={item.quantity}
                              onChange={(e) =>
                                setCart((prev) =>
                                  prev.map((x) =>
                                    x.tempId === item.tempId
                                      ? { ...x, quantity: Math.max(1, Number(e.target.value) || 1) }
                                      : x
                                  )
                                )
                              }
                              aria-label="كمية الصنف"
                              className="w-12 h-full text-center bg-transparent text-sm font-bold tabular-nums text-slate-900 dark:text-white outline-none"
                            />
                            <button
                              type="button"
                              aria-label="زيادة الكمية"
                              onClick={() =>
                                setCart((prev) =>
                                  prev.map((x) =>
                                    x.tempId === item.tempId
                                      ? { ...x, quantity: x.quantity + 1 }
                                      : x
                                  )
                                )
                              }
                              className="w-10 h-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition"
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {/* Unit Price */}
                        <div className="w-32 sm:w-36 shrink-0">
                          <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                            سعر الوحدة
                          </label>
                          <div className="relative">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder="غير محدد"
                              value={item.unitPrice === null ? '' : item.unitPrice}
                              onChange={(e) => {
                                const raw = e.target.value;
                                if (raw.trim() === '') {
                                  setCart((prev) =>
                                    prev.map((x) =>
                                      x.tempId === item.tempId
                                        ? {
                                            ...x,
                                            unitPrice: null,
                                            lineDiscount: 0,
                                            priceSource: 'unspecified',
                                            priceSourceNote: undefined,
                                          }
                                        : x
                                    )
                                  );
                                  return;
                                }
                                const nextPrice = parseOptionalEmergencyPrice(raw);
                                setCart((prev) =>
                                  prev.map((x) =>
                                    x.tempId === item.tempId
                                      ? {
                                          ...x,
                                          unitPrice: nextPrice,
                                          priceSource: nextPrice !== null ? 'manual' : 'unspecified',
                                          priceSourceNote:
                                            nextPrice !== null ? 'تعديل يدوي في الكاشير' : undefined,
                                        }
                                      : x
                                  )
                                );
                              }}
                              className="w-full h-10 px-2.5 pl-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-bold tabular-nums text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400 pointer-events-none">
                              ر.س
                            </span>
                          </div>
                        </div>

                        {/* Line Total + Expand Toggle */}
                        <div className="flex-1 min-w-[130px] flex items-end justify-between sm:justify-end gap-3">
                          <div className="text-right sm:text-left">
                            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                              الإجمالي
                            </div>
                            {priceDefined && net !== null ? (
                              <div className="h-10 flex items-center text-base sm:text-lg font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                                {net.toFixed(2)}{' '}
                                <span className="text-xs font-bold mr-1">ر.س</span>
                              </div>
                            ) : (
                              <div className="h-10 flex items-center text-sm font-bold text-amber-700 dark:text-amber-400">
                                غير محدد
                              </div>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => toggleItemExpanded(item.tempId)}
                            className="h-10 px-2.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 transition shrink-0"
                            aria-expanded={isExpanded}
                          >
                            <span>تفاصيل</span>
                            {hasExtraMeta && !isExpanded && (
                              <span className="w-1.5 h-1.5 rounded-full bg-sky-500" />
                            )}
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      {/* Collapsible Secondary Item Details (All existing tools preserved) */}
                      {isExpanded && (
                        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3 text-xs">
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                            {/* Optional Line Discount + Titan Note */}
                            <div className="sm:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                              <div>
                                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                                  خصم الصنف (ر.س)
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  disabled={!priceDefined}
                                  value={priceDefined ? item.lineDiscount : 0}
                                  onChange={(e) => {
                                    const nextDisc = Math.max(0, Number(e.target.value) || 0);
                                    setCart((prev) =>
                                      prev.map((x) =>
                                        x.tempId === item.tempId
                                          ? { ...x, lineDiscount: nextDisc }
                                          : x
                                      )
                                    );
                                  }}
                                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 disabled:opacity-50 text-xs tabular-nums"
                                />
                              </div>

                              <div className="sm:col-span-2">
                                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                                  ملاحظة لتيتان
                                </label>
                                <input
                                  type="text"
                                  value={item.itemNotes}
                                  onChange={(e) =>
                                    setCart((prev) =>
                                      prev.map((x) =>
                                        x.tempId === item.tempId
                                          ? { ...x, itemNotes: e.target.value }
                                          : x
                                      )
                                    )
                                  }
                                  placeholder="ملاحظة اختيارية عند الإدخال في تيتان..."
                                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                                />
                              </div>
                            </div>

                            {/* Barcode preview / info */}
                            <div className="sm:col-span-5 bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 rounded-xl p-2.5">
                              {item.hasBarcode && item.barcode.trim() ? (
                                barcodeIsValid ? (
                                  <RealBarcodeDisplay
                                    code={item.barcode}
                                    brandName={getEmergencyItemDisplayName(item)}
                                    compact
                                    showActions={false}
                                  />
                                ) : (
                                  <div className="space-y-1">
                                    <div className="font-mono font-bold text-slate-900 dark:text-white" dir="ltr">
                                      {item.barcode}
                                    </div>
                                    <div className="text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-1">
                                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                      <span>
                                        {item.barcodeWarning || barcodeValidation?.warningAr || 'باركود غير قياسي'}
                                      </span>
                                    </div>
                                  </div>
                                )
                              ) : (
                                <div className="text-[11px] text-center text-slate-500 py-1">
                                  بدون باركود (إدخال يدوي)
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Metadata & Price Lookup Buttons */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={lookupState?.loading}
                                onClick={() => void runCartItemPriceLookup(item, 'google')}
                                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800"
                              >
                                {lookupState?.loading && lookupState.sourceMode === 'google' ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Globe className="w-3.5 h-3.5" />
                                )}
                                بحث السعر (Google)
                              </button>

                              <button
                                type="button"
                                disabled={lookupState?.loading}
                                onClick={() => void runCartItemPriceLookup(item, 'all')}
                                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                              >
                                {lookupState?.loading && lookupState.sourceMode === 'all' ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Sparkles className="w-3.5 h-3.5" />
                                )}
                                كل المصادر (SFDA)
                              </button>

                              {item.drugId && (
                                <button
                                  type="button"
                                  onClick={() => onOpenDrugDetail(item.drugId!)}
                                  className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  ملف الدواء
                                </button>
                              )}
                            </div>

                            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2">
                              {item.genericName && <span>{item.genericName}</span>}
                              {item.genericName && <span>·</span>}
                              <span>{translateCatalogStatus(item.catalogStatus)}</span>
                              <span>·</span>
                              <span>
                                {priceDefined ? translatePriceSource(item.priceSource) : 'السعر غير محدد'}
                              </span>
                            </div>
                          </div>

                          {/* Lookup Result Panel */}
                          {lookupState && (lookupState.error || lookupState.result) && (
                            <div className="bg-sky-50/60 dark:bg-sky-950/20 border border-sky-200 dark:border-sky-800 rounded-xl p-3 space-y-2">
                              {lookupState.error ? (
                                <div className="flex items-center justify-between gap-2 text-rose-700 dark:text-rose-300 font-semibold">
                                  <span>{lookupState.error}</span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setItemLookupMap((prev) => {
                                        const clone = { ...prev };
                                        delete clone[item.tempId];
                                        return clone;
                                      })
                                    }
                                    className="text-slate-500 hover:text-slate-800"
                                  >
                                    <X className="w-4 h-4" />
                                  </button>
                                </div>
                              ) : lookupState.result ? (
                                <>
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                      <span className="font-bold text-slate-900 dark:text-white">
                                        {lookupState.result.message}
                                      </span>
                                      <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                                        المصدر: {lookupState.result.sourceName} ·{' '}
                                        {lookupState.result.lastCheckedAt.slice(0, 16).replace('T', ' ')}
                                        {lookupState.result.sourceUrl && (
                                          <a
                                            href={lookupState.result.sourceUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 underline mr-2"
                                          >
                                            المصدر <ExternalLink className="w-3 h-3" />
                                          </a>
                                        )}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setItemLookupMap((prev) => {
                                          const clone = { ...prev };
                                          delete clone[item.tempId];
                                          return clone;
                                        })
                                      }
                                      className="text-slate-500 hover:text-slate-800"
                                    >
                                      <X className="w-4 h-4" />
                                    </button>
                                  </div>

                                  <div className="flex flex-wrap gap-2">
                                    {lookupState.result.recommendedPrice && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          applyConfirmedLookupPrice(
                                            item.tempId,
                                            lookupState.result!.recommendedPrice!,
                                            lookupState.result!.sourceName,
                                            lookupState.result!.sourceUrl,
                                            lookupState.result!.lastCheckedAt
                                          )
                                        }
                                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                                      >
                                        <Check className="w-3.5 h-3.5" />
                                        اعتماد ({lookupState.result.recommendedPrice})
                                      </button>
                                    )}
                                    {lookupState.result.pharmacyPrices?.map((offer, idx) => (
                                      <button
                                        key={idx}
                                        type="button"
                                        onClick={() =>
                                          applyConfirmedLookupPrice(
                                            item.tempId,
                                            offer.discountPrice || offer.price,
                                            offer.pharmacyName,
                                            offer.url,
                                            offer.fetchedAt || offer.updatedAt
                                          )
                                        }
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-800 hover:border-sky-400 text-slate-800 dark:text-slate-200 font-semibold"
                                      >
                                        {offer.pharmacyName}:{' '}
                                        {offer.discountPrice
                                          ? `${offer.discountPrice} (بدلاً من ${offer.originalPrice || offer.price})`
                                          : offer.price}
                                      </button>
                                    ))}
                                  </div>
                                </>
                              ) : null}
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Invoice Summary Panel (4 cols) */}
          <aside className="xl:col-span-4 xl:sticky xl:top-4 min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white pb-3 border-b border-slate-100 dark:border-slate-800">
              ملخص الفاتورة
            </h2>

            <div className="space-y-2.5 text-sm">
              <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                <span>عدد الأصناف</span>
                <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                  {cartTotals.itemCount}
                  {cartTotals.units !== cartTotals.itemCount && (
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mr-1.5">
                      · {cartTotals.units} وحدة
                    </span>
                  )}
                </span>
              </div>

              <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                <span>إجمالي المبلغ</span>
                <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                  {cartTotals.pricedSubtotalGross.toFixed(2)} ر.س
                </span>
              </div>

              {cartTotals.discount > 0 && (
                <div className="flex items-center justify-between text-rose-600 dark:text-rose-400">
                  <span>الخصم</span>
                  <span className="font-bold tabular-nums">
                    -{cartTotals.discount.toFixed(2)} ر.س
                  </span>
                </div>
              )}

              {cartTotals.hasIncompletePrices ? (
                <div className="mt-3 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-900 dark:text-amber-200">
                      الإجمالي غير مكتمل
                    </span>
                    <span className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                      {cartTotals.unpricedCount} بدون سعر
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between pt-1">
                    <span className="text-xs text-slate-700 dark:text-slate-300">
                      المسعّر حالياً
                    </span>
                    <span className="text-2xl font-extrabold tabular-nums text-amber-800 dark:text-amber-300">
                      {cartTotals.pricedSubtotalNet.toFixed(2)}{' '}
                      <span className="text-xs font-bold">ر.س</span>
                    </span>
                  </div>
                </div>
              ) : (
                <div className="pt-4 mt-2 border-t border-slate-200 dark:border-slate-700 flex items-baseline justify-between gap-3">
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    الصافي المطلوب دفعه
                  </span>
                  <span className="text-3xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                    {cartTotals.pricedSubtotalNet.toFixed(2)}{' '}
                    <span className="text-sm font-bold">ر.س</span>
                  </span>
                </div>
              )}
            </div>

            {/* Collapsible Optional Invoice Note */}
            <div>
              {showSaleNotes || saleNotes.trim() ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="emergency-sale-notes"
                      className="text-xs font-semibold text-slate-600 dark:text-slate-400"
                    >
                      ملاحظة الفاتورة
                    </label>
                    {!saleNotes.trim() && (
                      <button
                        type="button"
                        onClick={() => setShowSaleNotes(false)}
                        className="text-[11px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      >
                        إخفاء
                      </button>
                    )}
                  </div>
                  <textarea
                    id="emergency-sale-notes"
                    rows={2}
                    value={saleNotes}
                    onChange={(e) => setSaleNotes(e.target.value)}
                    placeholder="مثال: صرف طوارئ أثناء انقطاع نظام تيتان..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowSaleNotes(true)}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 transition"
                >
                  + إضافة ملاحظة للفاتورة
                </button>
              )}
            </div>

            {saveError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300">
                {saveError}
              </div>
            )}

            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={cart.length === 0 || saving}
                onClick={() => void handleSaveSale()}
                className="w-full h-12 rounded-xl text-sm font-extrabold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed text-white shadow-sm flex items-center justify-center gap-2 transition"
              >
                {saving ? (
                  <Loader2 className="w-4.5 h-4.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-5 h-5" />
                )}
                حفظ عملية البيع
              </button>

              {(cart.length > 0 || savedReceipt) && (
                <button
                  type="button"
                  onClick={startNewSale}
                  className="w-full h-10 rounded-xl text-xs font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center gap-1.5 transition"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  عملية بيع جديدة
                </button>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Slim Mobile Sticky Save Bar (visible only on <xl when cart has items) */}
      {posMode === 'sale' && cart.length > 0 && (
        <div className="xl:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-4 py-3 shadow-lg">
          <div className="flex items-center justify-between gap-3 max-w-3xl mx-auto">
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {cartTotals.hasIncompletePrices ? 'المسعّر (غير مكتمل)' : 'الصافي المطلوب'}
              </div>
              <div
                className={`text-xl font-extrabold tabular-nums truncate ${
                  cartTotals.hasIncompletePrices
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {cartTotals.pricedSubtotalNet.toFixed(2)}{' '}
                <span className="text-xs font-bold">ر.س</span>
              </div>
            </div>
            <button
              type="button"
              disabled={cart.length === 0 || saving}
              onClick={() => void handleSaveSale()}
              className="h-11 px-5 rounded-xl text-sm font-extrabold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white shadow-sm inline-flex items-center gap-2 shrink-0"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4.5 h-4.5" />
              )}
              حفظ البيع
            </button>
          </div>
        </div>
      )}

      {/* Quick Complete/Edit Modal for Coded Catalog Item */}
      {editingCatalogItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4">
          <form
            onSubmit={submitCatalogQuickEdit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-lg p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  استكمال / تعديل بيانات الصنف المكوّد
                </h3>
                <p className="text-xs font-mono text-slate-500 mt-0.5" dir="ltr">
                  {editingCatalogItem.item.barcode}
                </p>
              </div>
              <button type="button" onClick={() => setEditingCatalogItem(null)}>
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">الاسم التجاري (اختياري)</label>
                <input
                  type="text"
                  value={editingCatalogItem.brandName}
                  onChange={(e) =>
                    setEditingCatalogItem((p) => p && { ...p, brandName: e.target.value })
                  }
                  placeholder="اتركه فارغاً أو أضف الاسم"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">السعر ر.س (اختياري)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={editingCatalogItem.unitPriceText}
                  onChange={(e) =>
                    setEditingCatalogItem((p) => p && { ...p, unitPriceText: e.target.value })
                  }
                  placeholder="السعر غير محدد"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">الاسم العلمي (اختياري)</label>
                <input
                  type="text"
                  value={editingCatalogItem.genericName}
                  onChange={(e) =>
                    setEditingCatalogItem((p) => p && { ...p, genericName: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">التركيز (اختياري)</label>
                <input
                  type="text"
                  value={editingCatalogItem.strength}
                  onChange={(e) =>
                    setEditingCatalogItem((p) => p && { ...p, strength: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">الشكل الصيدلاني (اختياري)</label>
                <input
                  type="text"
                  value={editingCatalogItem.dosageForm}
                  onChange={(e) =>
                    setEditingCatalogItem((p) => p && { ...p, dosageForm: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">العبوة (اختياري)</label>
                <input
                  type="text"
                  value={editingCatalogItem.packSize}
                  onChange={(e) =>
                    setEditingCatalogItem((p) => p && { ...p, packSize: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">ملاحظات (اختياري)</label>
                <input
                  type="text"
                  value={editingCatalogItem.notes}
                  onChange={(e) =>
                    setEditingCatalogItem((p) => p && { ...p, notes: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={editingCatalogItem.syncToUncompleted}
                onChange={(e) =>
                  setEditingCatalogItem((p) => p && { ...p, syncToUncompleted: e.target.checked })
                }
              />
              تطبيق البيانات المكتملة على بنود المبيعات غير المكتملة التي تحمل نفس الباركود
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingCatalogItem(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={editingCatalogItem.saving}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white"
              >
                حفظ التحديث
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

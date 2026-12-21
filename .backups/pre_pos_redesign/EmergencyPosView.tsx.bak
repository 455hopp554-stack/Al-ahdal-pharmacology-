import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Barcode,
  Camera,
  Check,
  CheckCircle2,
  ClipboardList,
  Database,
  Edit3,
  ExternalLink,
  Globe,
  ImagePlus,
  Loader2,
  Minus,
  PackagePlus,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShoppingBag,
  Sparkles,
  Tag,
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
import {
  createBarcodeScannerEngineState,
  decodeBarcodeFromImageFile,
  decodeBarcodeFromVideoFrame,
} from '../utils/barcodeDecoder';
import {
  createScanBeepGuard,
  isScannerSoundEnabled,
  playCashierBeep,
  setScannerSoundEnabled,
  unlockScannerAudio,
} from '../utils/barcodeAudio';
import { validateEmergencyBarcode } from '../utils/barcodeGenerator';
import { lookupSfdaPriceByBarcodeOrDrug } from '../utils/sfdaPriceTracker';
import { BarcodeCartIcon } from '../components/BarcodeCartIcon';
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
  const [cart, setCart] = useState<PosCartItem[]>([]);
  const [saleNotes, setSaleNotes] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [dbSearchQuery, setDbSearchQuery] = useState('');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isScannerSoundEnabled());
  const [liveClock, setLiveClock] = useState(() => formatLocalDeviceTimestamps());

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
  const beepGuardRef = useRef(createScanBeepGuard(1700, 650));
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const drugsRef = useRef(drugs);
  drugsRef.current = drugs;
  const catalogItemsRef = useRef(catalogItems);
  catalogItemsRef.current = catalogItems;
  const posModeRef = useRef(posMode);
  posModeRef.current = posMode;

  // Keep local device clock ticking cleanly
  useEffect(() => {
    const timer = window.setInterval(() => {
      setLiveClock(formatLocalDeviceTimestamps());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const flashBanner = useCallback((text: string, tone: 'success' | 'info' | 'warning' = 'success') => {
    setLastScannedBanner({ text, tone });
  }, []);

  const toggleSound = () => {
    unlockScannerAudio();
    const next = !soundEnabled;
    setSoundEnabled(next);
    setScannerSoundEnabled(next);
    if (next) playCashierBeep(true);
  };

  // Direct Barcode Coding handler (saves barcode-only immediately, prevents duplicates, validates barcode)
  const handleCatalogBarcodeCaptured = useCallback(
    async (rawInput: string, fromScanner = false) => {
      const code = rawInput.trim();
      if (!code) return;

      if (!fromScanner && soundEnabled) {
        unlockScannerAudio();
        playCashierBeep(false);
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
        flashBanner(
          err instanceof Error ? err.message : 'تعذر حفظ كود الصنف محلياً.',
          'warning'
        );
      } finally {
        window.setTimeout(() => barcodeInputRef.current?.focus(), 40);
      }
    },
    [actorName, actorUid, codingDraft, flashBanner, onDataChanged, soundEnabled]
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

      if (!fromScanner && soundEnabled) {
        unlockScannerAudio();
        playCashierBeep(false);
      }

      // Check if same barcode already exists in current cart -> auto increment quantity
      const existingIdx = cart.findIndex(
        (item) => item.hasBarcode && item.barcode.trim() === code
      );
      if (existingIdx >= 0) {
        const target = cart[existingIdx];
        const nextName = getEmergencyItemDisplayName(target);
        setCart((prev) =>
          prev.map((it, idx) =>
            idx === existingIdx ? { ...it, quantity: it.quantity + 1 } : it
          )
        );
        flashBanner(`تمت زيادة كمية "${nextName}" (${code}) إلى ${target.quantity + 1}`, 'info');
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
        setCart((prev) => [newItem, ...prev]);
        flashBanner(
          `تمت إضافة "${getEmergencyItemDisplayName(newItem)}" من قاعدة البيانات (${newItem.barcode})`,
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
        setCart((prev) => [newItem, ...prev]);
        const disp = getEmergencyItemDisplayName(newItem);
        flashBanner(
          `تمت إضافة الصنف المكود "${disp}" للسلة${unitPrice === null ? ' (السعر غير محدد)' : ''}`,
          catalogItem.barcodeValid ? 'success' : 'warning'
        );
        setBarcodeInput('');
        return;
      }

      // Unknown barcode -> open non-blocking quick card (Name & Price BOTH optional)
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
    [cart, flashBanner, handleCatalogBarcodeCaptured, soundEnabled]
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
                  playCashierBeep(false);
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
        playCashierBeep(false);
        handleBarcodeCaptured(code, true);
      }
    } catch {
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
    playCashierBeep(false);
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
      flashBanner(`تمت زيادة كمية "${drug.brandName}" في السلة`, 'info');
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
    flashBanner(`تمت إضافة "${getEmergencyItemDisplayName(newItem)}" إلى الفاتورة`, 'success');
    setDbSearchQuery('');
  };

  const addCatalogItemToCart = (cat: EmergencyCatalogItem) => {
    unlockScannerAudio();
    playCashierBeep(false);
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
      flashBanner(`تمت زيادة كمية "${getEmergencyItemDisplayName(cat)}" في السلة`, 'info');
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
    flashBanner(`تمت إضافة "${getEmergencyItemDisplayName(newItem)}" إلى الفاتورة`, 'success');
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
      `تمت إضافة "${getEmergencyItemDisplayName(newItem)}" إلى السلة${parsedPrice === null ? ' (السعر غير محدد)' : ''}`,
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
      setItemLookupMap({});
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
    setUnknownDraft(null);
    setItemLookupMap({});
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

  return (
    <div className="space-y-5">
      {/* Top Emergency Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/25 flex items-center justify-center shrink-0">
              <BarcodeCartIcon className="w-7 h-7" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                  تسجيل المبيعات وقت الطوارئ
                </h1>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold ${
                    isOnline
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                      : 'bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                  }`}
                >
                  {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                  {isOnline ? 'متصل — حفظ محلي + مزامنة جاهزة' : 'وضع الطوارئ دون إنترنت — حفظ محلي آمن'}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
                كاشير احتياطي وتكويد فوري بالباركود فقط (الاسم والسعر اختياريان) — يحفظ محلياً بتوقيت الجهاز الفعلي حتى عند انقطاع الشبكة.
              </p>
              <div className="flex flex-wrap items-center gap-3 mt-2 text-xs text-slate-500 dark:text-slate-400 font-mono">
                <span>تاريخ الجهاز: {liveClock.saleDateDisplay}</span>
                <span>الوقت: {liveClock.saleTimeLocal}</span>
                <span>فواتير اليوم: {todaySalesCount}</span>
                <span>الأصناف المكودة: {catalogItems.filter((c) => !c.deleted).length}</span>
                <span className="text-rose-600 dark:text-rose-400 font-semibold">
                  أصناف بانتظار تيتان: {pendingTitanCount}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={toggleSound}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition ${
                soundEnabled
                  ? 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800'
                  : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              {soundEnabled ? 'صوت الكاشير: مفعّل' : 'صوت الكاشير: مكتوم'}
            </button>

            <button
              type="button"
              onClick={onOpenSalesLog}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold bg-slate-900 hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 text-white shadow-sm"
            >
              <ClipboardList className="w-4 h-4" />
              سجل مبيعات الطوارئ ومطابقة تيتان
              {pendingTitanCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[11px] font-extrabold">
                  {pendingTitanCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Mode Switcher: POS Quick Sale vs Quick Barcode Coding */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              setPosMode('sale');
              window.setTimeout(() => barcodeInputRef.current?.focus(), 40);
            }}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition border ${
              posMode === 'sale'
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
            }`}
          >
            <ShoppingBag className="w-4 h-4" />
            كاشير البيع السريع
          </button>

          <button
            type="button"
            onClick={() => {
              setPosMode('catalog');
              window.setTimeout(() => barcodeInputRef.current?.focus(), 40);
            }}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition border ${
              posMode === 'catalog'
                ? 'bg-sky-600 text-white border-sky-600 shadow-sm'
                : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
            }`}
          >
            <PackagePlus className="w-4 h-4" />
            تكويد الأصناف السريع (باركود فقط)
            <span className="px-1.5 py-0.5 rounded bg-black/15 text-[11px] font-mono">
              {catalogItems.filter((c) => !c.deleted).length}
            </span>
          </button>
        </div>
      </div>

      {/* Saved Confirmation Card (Sale Mode) */}
      {savedReceipt && posMode === 'sale' && (
        <div className="bg-emerald-50 dark:bg-emerald-950/30 border-2 border-emerald-400 dark:border-emerald-700 rounded-2xl p-4 sm:p-5 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-7 h-7 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-base font-bold text-emerald-900 dark:text-emerald-200">
                  تم حفظ عملية البيع بنجاح في الذاكرة المحلية الآمنة
                </h2>
                <p className="text-xs sm:text-sm text-emerald-800 dark:text-emerald-300 mt-1">
                  رقم الفاتورة: <span className="font-mono font-bold">{savedReceipt.sale.receiptNumber}</span> • التاريخ:{' '}
                  <span className="font-mono">{savedReceipt.sale.saleDateDisplay}</span> • الوقت:{' '}
                  <span className="font-mono">{savedReceipt.sale.saleTimeLocal}</span> •{' '}
                  {savedReceipt.sale.hasIncompletePrices || savedReceipt.sale.netTotal === null ? (
                    <span className="font-bold text-amber-800 dark:text-amber-300">
                      الإجمالي غير مكتمل (مسعّر {(savedReceipt.sale.pricedSubtotalNet ?? 0).toFixed(2)} ر.س)
                    </span>
                  ) : (
                    <span>
                      الصافي: <span className="font-bold">{savedReceipt.sale.netTotal.toFixed(2)} ر.س</span>
                    </span>
                  )}{' '}
                  ({savedReceipt.sale.totalUnits} وحدة)
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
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
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-white dark:bg-slate-900 text-slate-800 dark:text-white border border-emerald-300 dark:border-emerald-700 hover:bg-emerald-100"
              >
                <Printer className="w-4 h-4" />
                طباعة الإيصال
              </button>
              <button
                type="button"
                onClick={startNewSale}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <Plus className="w-4 h-4" />
                عملية بيع جديدة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fast Input & Camera POS Toolbar (Shared between POS Sale & Quick Coding) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* Barcode Input (Manual / USB Hardware Scanner) */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleBarcodeCaptured(barcodeInput, false);
            }}
            className="lg:col-span-5 flex gap-2"
          >
            <div className="relative flex-1">
              <Barcode className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={barcodeInputRef}
                type="text"
                dir="ltr"
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                placeholder={
                  posMode === 'catalog'
                    ? 'امسح الباركود لحفظه مباشرة في قاعدة أصناف الطوارئ...'
                    : 'امسح أو اكتب الباركود (أو جهاز قارئ USB)...'
                }
                className="w-full pr-9 pl-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={!barcodeInput.trim()}
              className="px-4 py-2.5 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white shrink-0"
            >
              {posMode === 'catalog' ? 'حفظ الكود' : 'إدخال'}
            </button>
          </form>

          {/* Database & Catalog Search Autocomplete */}
          {posMode === 'sale' ? (
            <div className="lg:col-span-4 relative">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={dbSearchQuery}
                  onChange={(e) => setDbSearchQuery(e.target.value)}
                  placeholder="ابحث بالاسم أو الباركود في القاعدة والمكوّدة..."
                  className="w-full pr-9 pl-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 outline-none"
                />
              </div>
              {(dbSearchResults.drugs.length > 0 || dbSearchResults.catalog.length > 0) && (
                <div className="absolute z-30 left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {dbSearchResults.drugs.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => addDatabaseDrugToCart(d)}
                      className="w-full text-right px-3.5 py-2.5 hover:bg-sky-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-slate-900 dark:text-white truncate">
                          {d.brandName}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {[d.genericName, d.strength, d.dosageForm].filter(Boolean).join(' • ')}
                        </div>
                        {d.barcode && (
                          <div className="text-[11px] font-mono text-slate-500" dir="ltr">
                            {d.barcode}
                          </div>
                        )}
                      </div>
                      <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                        {d.price ? `${d.price}` : 'السعر غير محدد'}
                      </div>
                    </button>
                  ))}
                  {dbSearchResults.catalog.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => addCatalogItemToCart(cat)}
                      className="w-full text-right px-3.5 py-2.5 hover:bg-amber-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-900/50 text-sky-800 dark:text-sky-200 text-[10px] font-bold">
                            مكوّد طوارئ
                          </span>
                          <span className="font-bold text-sm text-slate-900 dark:text-white truncate">
                            {getEmergencyItemDisplayName(cat)}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-500" dir="ltr">
                          {cat.barcode}
                        </div>
                      </div>
                      <div className="text-xs font-bold text-amber-700 dark:text-amber-300 shrink-0">
                        {cat.unitPrice !== null && cat.unitPrice !== undefined
                          ? `${Number(cat.unitPrice).toFixed(2)} ر.س`
                          : 'السعر غير محدد'}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="lg:col-span-4 flex items-center">
              <button
                type="button"
                onClick={() => setCodingExtraOpen((v) => !v)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-between"
              >
                <span>{codingExtraOpen ? 'إخفاء الحقول الاختيارية' : 'إضافة اسم أو سعر مع التكويد (اختياري)'}</span>
                <Edit3 className="w-4 h-4 text-sky-600" />
              </button>
            </div>
          )}

          {/* Camera, Image & Manual Item Buttons */}
          <div className="lg:col-span-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                unlockScannerAudio();
                setCameraOpen((v) => !v);
              }}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold transition ${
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
              onClick={() => imageInputRef.current?.click()}
              title="قراءة باركود من صورة"
              className="p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ImagePlus className="w-4 h-4" />
            </button>
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleImageFileScan}
            />

            {posMode === 'sale' && (
              <button
                type="button"
                onClick={() => setManualOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800"
              >
                <Plus className="w-4 h-4" />
                بدون باركود
              </button>
            )}
          </div>
        </div>

        {/* Optional Extra Fields for Quick Coding Mode */}
        {posMode === 'catalog' && codingExtraOpen && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
            <input
              type="text"
              value={codingDraft.brandName}
              onChange={(e) => setCodingDraft((p) => ({ ...p, brandName: e.target.value }))}
              placeholder="الاسم التجاري (اختياري)"
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
            />
            <input
              type="text"
              value={codingDraft.genericName}
              onChange={(e) => setCodingDraft((p) => ({ ...p, genericName: e.target.value }))}
              placeholder="الاسم العلمي (اختياري)"
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
            />
            <input
              type="text"
              value={codingDraft.strength}
              onChange={(e) => setCodingDraft((p) => ({ ...p, strength: e.target.value }))}
              placeholder="التركيز (اختياري)"
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
            />
            <input
              type="number"
              step="0.01"
              min="0"
              value={codingDraft.unitPriceText}
              onChange={(e) => setCodingDraft((p) => ({ ...p, unitPriceText: e.target.value }))}
              placeholder="السعر ر.س (اختياري)"
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold"
            />
            <input
              type="text"
              value={codingDraft.notes}
              onChange={(e) => setCodingDraft((p) => ({ ...p, notes: e.target.value }))}
              placeholder="ملاحظة (اختياري)"
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
            />
          </div>
        )}

        {/* Live Camera Viewfinder */}
        {cameraOpen && (
          <div className="border border-slate-300 dark:border-slate-700 rounded-xl overflow-hidden bg-slate-950 relative">
            <div className="flex items-center justify-between px-3 py-2 bg-slate-900 text-white text-xs">
              <span className="flex items-center gap-2 font-semibold">
                <Camera className="w-4 h-4 text-emerald-400" />
                {posMode === 'catalog'
                  ? 'قارئ التكويد المستمر — امسح الباركود ليُحفظ فوراً وينتقل للتالي تلقائياً'
                  : 'قارئ الكاشير المباشر — وجّه الكاميرا نحو الباركود (يُضاف ويزيد الكمية تلقائياً)'}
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

        {/* Scan / Action Feedback Banner */}
        {lastScannedBanner && (
          <div
            className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold border ${
              lastScannedBanner.tone === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800'
                : lastScannedBanner.tone === 'warning'
                  ? 'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800'
                  : 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/40 dark:text-sky-200 dark:border-sky-800'
            }`}
          >
            <span>{lastScannedBanner.text}</span>
            <button
              type="button"
              onClick={() => setLastScannedBanner(null)}
              className="p-0.5 opacity-70 hover:opacity-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Quick Entry Card for Scanned Unknown Barcode (ALL FIELDS OPTIONAL!) */}
        {posMode === 'sale' && unknownDraft && (
          <form
            onSubmit={(e) => void submitUnknownDraft(e, false)}
            className="bg-amber-50/70 dark:bg-amber-950/20 border-2 border-amber-300 dark:border-amber-700 rounded-2xl p-4 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-amber-950 dark:text-amber-200 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600" />
                  صنف جديد غير مسجل — يمكنك الإضافة بالباركود فقط (الاسم والسعر اختياريان)
                </h3>
                <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                  لا يلزم إدخال الاسم أو السعر الآن؛ يُحفظ الباركود كما هو ويمكنك استكمال الاسم أو السعر لاحقاً من السجل.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUnknownDraft(null)}
                className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-200/50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
              <div className="md:col-span-4 bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 rounded-xl p-3 space-y-2">
                <div className="text-[11px] font-semibold text-slate-500">
                  الباركود المحفوظ (مع الأصفار البادئة):
                </div>
                {unknownDraft.barcodeValid ? (
                  <RealBarcodeDisplay
                    code={unknownDraft.barcode}
                    brandName={unknownDraft.brandName.trim() || 'صنف بدون اسم'}
                    compact
                    showActions={false}
                  />
                ) : (
                  <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 space-y-1">
                    <div className="font-mono text-sm font-bold text-slate-900 dark:text-white" dir="ltr">
                      {unknownDraft.barcode}
                    </div>
                    <div className="text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-1">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{unknownDraft.barcodeWarning || 'باركود غير قياسي — حُفظ الرقم فقط دون توليد صورة'}</span>
                    </div>
                  </div>
                )}
              </div>

              <div className="md:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    الاسم التجاري (اختياري)
                  </label>
                  <input
                    type="text"
                    value={unknownDraft.brandName}
                    onChange={(e) =>
                      setUnknownDraft((prev) => prev && { ...prev, brandName: e.target.value })
                    }
                    placeholder="اتركه فارغاً أو اكتب الاسم..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    الاسم العلمي (اختياري)
                  </label>
                  <input
                    type="text"
                    value={unknownDraft.genericName}
                    onChange={(e) =>
                      setUnknownDraft((prev) => prev && { ...prev, genericName: e.target.value })
                    }
                    placeholder="اختياري"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    التركيز (اختياري)
                  </label>
                  <input
                    type="text"
                    value={unknownDraft.strength}
                    onChange={(e) =>
                      setUnknownDraft((prev) => prev && { ...prev, strength: e.target.value })
                    }
                    placeholder="500 mg"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    الشكل الصيدلاني / العبوة (اختياري)
                  </label>
                  <input
                    type="text"
                    value={unknownDraft.dosageForm}
                    onChange={(e) =>
                      setUnknownDraft((prev) => prev && { ...prev, dosageForm: e.target.value })
                    }
                    placeholder="أقراص / 24 قرص"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    سعر الوحدة ر.س (اختياري — اتركه فارغاً ليبقى غير محدد)
                  </label>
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
                      placeholder="السعر غير محدد"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-bold"
                    />
                    <button
                      type="button"
                      disabled={unknownPriceState.loading}
                      onClick={() => void runUnknownDraftPriceLookup('google')}
                      className="px-2.5 py-2 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white shrink-0 inline-flex items-center gap-1"
                    >
                      {unknownPriceState.loading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Globe className="w-3.5 h-3.5" />
                      )}
                      سعر Google
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      الكمية
                    </label>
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
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      الخصم (ر.س)
                    </label>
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
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-50 text-sm"
                    />
                  </div>
                </div>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={unknownDraft.alsoSaveToCatalog}
                onChange={(e) =>
                  setUnknownDraft((prev) => prev && { ...prev, alsoSaveToCatalog: e.target.checked })
                }
              />
              حفظ كود الصنف تلقائياً في قاعدة أصناف الطوارئ للاستخدام الفوري مستقبلاً
            </label>

            {/* Unknown Draft Lookup Result */}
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
                        المصدر: {unknownPriceState.result.sourceName}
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
                          اعتماد السعر: {unknownPriceState.result.recommendedPrice}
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
                          اعتماد ({offer.pharmacyName}): {offer.discountPrice || offer.price}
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
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/60"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={(e) => void submitUnknownDraft(e, true)}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white"
              >
                حفظ الكود فقط والانتقال للتالي
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white"
              >
                إضافة الصنف إلى السلة
              </button>
            </div>
          </form>
        )}

        {/* Manual Item Without Barcode Form (Name & Price optional) */}
        {posMode === 'sale' && manualOpen && (
          <form
            onSubmit={submitManualItem}
            className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                إضافة صنف يدوي بدون باركود (الاسم والسعر اختياريان)
              </h3>
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                className="text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                value={manualDraft.brandName}
                onChange={(e) => setManualDraft((p) => ({ ...p, brandName: e.target.value }))}
                placeholder="اسم الصنف (اختياري)"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
              <input
                type="text"
                value={manualDraft.genericName}
                onChange={(e) => setManualDraft((p) => ({ ...p, genericName: e.target.value }))}
                placeholder="الاسم العلمي (اختياري)"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
              <input
                type="text"
                value={manualDraft.strength}
                onChange={(e) => setManualDraft((p) => ({ ...p, strength: e.target.value }))}
                placeholder="التركيز والشكل (اختياري)"
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
              <div className="grid grid-cols-3 gap-1.5">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={manualDraft.unitPriceText}
                  onChange={(e) =>
                    setManualDraft((p) => ({ ...p, unitPriceText: e.target.value }))
                  }
                  placeholder="السعر (اختياري)"
                  className="px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-bold"
                />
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
                  className="px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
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
                  className="px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-50 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-900 dark:bg-sky-600 text-white"
              >
                إضافة للسلة بدون باركود
              </button>
            </div>
          </form>
        )}
      </div>

      {/* MODE 1: QUICK CODING MODE */}
      {posMode === 'catalog' && (
        <div className="space-y-4">
          {/* Result Card for Most Recent Scan */}
          {lastCodedResult && (
            <div
              className={`rounded-2xl border-2 p-4 sm:p-5 shadow-sm space-y-3 ${
                lastCodedResult.status === 'created'
                  ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-400 dark:border-emerald-700'
                  : 'bg-sky-50/70 dark:bg-sky-950/25 border-sky-400 dark:border-sky-700'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2
                    className={`w-6 h-6 shrink-0 mt-0.5 ${
                      lastCodedResult.status === 'created' ? 'text-emerald-600' : 'text-sky-600'
                    }`}
                  />
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                      {lastCodedResult.message}
                    </h3>
                    <div className="text-xs text-slate-600 dark:text-slate-300 font-mono mt-1" dir="ltr">
                      {lastCodedResult.barcode}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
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
                      className="px-3 py-1.5 rounded-lg text-xs font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-white"
                    >
                      استكمال الاسم / السعر
                    </button>
                  )}
                  {lastCodedResult.matchedDrug && (
                    <button
                      type="button"
                      onClick={() => onOpenDrugDetail(lastCodedResult.matchedDrug!.id)}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold bg-sky-600 text-white"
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

          {/* Coded Catalog Search & Live List */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  قاعدة الأصناف المكوّدة للطوارئ ({filteredCatalogItems.length})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  ابحث بالباركود أو الاسم لاستكمال أي صنف أو إضافته مباشرة لفاتورة البيع — كل باركود فريد لا يتكرر.
                </p>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={catalogSearchQuery}
                  onChange={(e) => setCatalogSearchQuery(e.target.value)}
                  placeholder="بحث برقم الباركود أو الاسم..."
                  className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
              </div>
            </div>

            {filteredCatalogItems.length === 0 ? (
              <div className="text-center py-8 text-xs text-slate-500 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl">
                لا توجد أصناف مكوّدة مطابقة حالياً — امسح أي باركود في الأعلى لحفظه مباشرة دون اسم أو سعر.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredCatalogItems.slice(0, 40).map((cat) => {
                  const named = isEmergencyItemNamed(cat);
                  const priced = cat.unitPrice !== null && cat.unitPrice !== undefined;
                  return (
                    <div
                      key={cat.id}
                      className="border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 bg-slate-50/50 dark:bg-slate-800/30 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className={`font-bold text-sm truncate ${named ? 'text-slate-900 dark:text-white' : 'text-amber-800 dark:text-amber-300'}`}>
                            {named ? cat.brandName : 'صنف بدون اسم'}
                          </div>
                          {cat.genericName && (
                            <div className="text-xs text-slate-500 truncate">{cat.genericName}</div>
                          )}
                          <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                            {cat.addedDateDisplay} • {cat.addedTimeLocal}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1 justify-end shrink-0">
                          {!named && (
                            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200 text-[10px] font-bold">
                              بدون اسم
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              priced
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
                                : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200'
                            }`}
                          >
                            {priced ? `${Number(cat.unitPrice).toFixed(2)} ر.س` : 'السعر غير محدد'}
                          </span>
                        </div>
                      </div>

                      {cat.barcodeValid ? (
                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2">
                          <RealBarcodeDisplay
                            code={cat.barcode}
                            brandName={getEmergencyItemDisplayName(cat)}
                            compact
                            showActions={false}
                          />
                        </div>
                      ) : (
                        <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 space-y-1">
                          <div className="font-mono text-xs font-bold text-slate-900 dark:text-white" dir="ltr">
                            {cat.barcode}
                          </div>
                          <div className="text-[11px] text-amber-800 dark:text-amber-300">
                            تنبيه: {cat.barcodeWarning || 'باركود غير قياسي'}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-end gap-2">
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
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          استكمال / تعديل
                        </button>
                        <button
                          type="button"
                          onClick={() => addCatalogItemToCart(cat)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          إضافة للبيع
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODE 2: POS SALE MODE */}
      {posMode === 'sale' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Cart Items List (8 cols) */}
          <div className="xl:col-span-8 space-y-3">
            {cart.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-10 text-center">
                <ShoppingBag className="w-11 h-11 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
                <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">
                  سلة المبيعات الطارئة فارغة
                </h3>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                  امسح باركود الدواء بالكاميرا أو اكتب الباركود أو ابحث بالاسم — ويمكنك البيع مباشرة حتى بدون اسم أو سعر واستكمالهما لاحقاً.
                </p>
              </div>
            ) : (
              cart.map((item) => {
                const priceDefined =
                  item.unitPrice !== null &&
                  Number.isFinite(item.unitPrice) &&
                  item.unitPrice >= 0;
                const gross = priceDefined ? roundMoney2(Number(item.unitPrice) * item.quantity) : null;
                const cleanDisc =
                  priceDefined && gross !== null
                    ? roundMoney2(Math.min(gross, Math.max(0, item.lineDiscount)))
                    : 0;
                const net = priceDefined && gross !== null ? roundMoney2(gross - cleanDisc) : null;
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

                return (
                  <div
                    key={item.tempId}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm space-y-3"
                  >
                    {/* Row 1: Identity, Status Badges, and Delete */}
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {item.catalogStatus === 'temporary_unknown' || !named ? (
                            <input
                              type="text"
                              value={item.brandName}
                              placeholder="اسم الصنف (اختياري)"
                              onChange={(e) =>
                                setCart((prev) =>
                                  prev.map((x) =>
                                    x.tempId === item.tempId ? { ...x, brandName: e.target.value } : x
                                  )
                                )
                              }
                              className="font-bold text-sm sm:text-base text-slate-900 dark:text-white bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 min-w-[200px]"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={() => item.drugId && onOpenDrugDetail(item.drugId)}
                              className="font-bold text-base text-slate-900 dark:text-white hover:text-sky-600 text-right"
                            >
                              {item.brandName}
                            </button>
                          )}

                          {!named && (
                            <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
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
                            {priceDefined ? translatePriceSource(item.priceSource) : 'السعر غير محدد'}
                          </span>
                        </div>

                        <div className="text-xs text-slate-600 dark:text-slate-400 flex flex-wrap gap-x-3 gap-y-0.5">
                          <span>الاسم العلمي: {item.genericName || '—'}</span>
                          <span>
                            التركيز والشكل:{' '}
                            {[item.strength, item.dosageForm, item.packSize]
                              .filter(Boolean)
                              .join(' • ') || '—'}
                          </span>
                          <span className="font-mono">
                            التاريخ والوقت: {liveClock.saleDateDisplay} • {liveClock.saleTimeLocal}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setCart((prev) => prev.filter((x) => x.tempId !== item.tempId))}
                        className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        title="حذف الصنف"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Row 2: Real Scannable Barcode + Financial Controls */}
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center pt-2 border-t border-slate-100 dark:border-slate-800">
                      {/* Barcode Image & Number */}
                      <div className="md:col-span-4 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl p-2.5">
                        {item.hasBarcode && item.barcode.trim() ? (
                          barcodeIsValid ? (
                            <RealBarcodeDisplay
                              code={item.barcode}
                              brandName={getEmergencyItemDisplayName(item)}
                              compact
                              showActions={false}
                            />
                          ) : (
                            <div className="space-y-1 text-xs">
                              <div className="font-mono font-bold text-slate-900 dark:text-white" dir="ltr">
                                {item.barcode}
                              </div>
                              <div className="text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-1">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                <span>{item.barcodeWarning || barcodeValidation?.warningAr || 'باركود غير قياسي'}</span>
                              </div>
                            </div>
                          )
                        ) : (
                          <div className="text-xs text-center text-slate-500 py-2">
                            صنف بدون باركود (إدخال يدوي)
                          </div>
                        )}
                      </div>

                      {/* Qty, Price, Discount, Line Net */}
                      <div className="md:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                            الكمية المباعة
                          </label>
                          <div className="flex items-center border border-slate-300 dark:border-slate-700 rounded-lg overflow-hidden bg-slate-50 dark:bg-slate-800">
                            <button
                              type="button"
                              onClick={() =>
                                setCart((prev) =>
                                  prev.map((x) =>
                                    x.tempId === item.tempId
                                      ? { ...x, quantity: Math.max(1, x.quantity - 1) }
                                      : x
                                  )
                                )
                              }
                              className="px-2 py-2 hover:bg-slate-200 dark:hover:bg-slate-700"
                            >
                              <Minus className="w-3.5 h-3.5" />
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
                              className="w-full text-center bg-transparent text-sm font-bold py-1.5 outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setCart((prev) =>
                                  prev.map((x) =>
                                    x.tempId === item.tempId ? { ...x, quantity: x.quantity + 1 } : x
                                  )
                                )
                              }
                              className="px-2 py-2 hover:bg-slate-200 dark:hover:bg-slate-700"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                            سعر الوحدة (اختياري)
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="السعر غير محدد"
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
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-bold"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                            الخصم (ر.س)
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
                                  x.tempId === item.tempId ? { ...x, lineDiscount: nextDisc } : x
                                )
                              );
                            }}
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 disabled:opacity-50 text-sm"
                          />
                        </div>

                        {priceDefined && gross !== null && net !== null ? (
                          <div className="bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-lg px-2.5 py-1.5 flex flex-col justify-center">
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              قبل الخصم: {gross.toFixed(2)}
                            </div>
                            <div className="text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
                              الصافي: {net.toFixed(2)} ر.س
                            </div>
                          </div>
                        ) : (
                          <div className="bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg px-2.5 py-1.5 flex flex-col justify-center">
                            <div className="text-[10px] font-bold text-amber-800 dark:text-amber-300">
                              السعر غير محدد
                            </div>
                            <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                              الصافي: غير محسوب
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Row 3: Google / All Sources Price Lookup & Item Notes */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={lookupState?.loading}
                          onClick={() => void runCartItemPriceLookup(item, 'google')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800"
                        >
                          {lookupState?.loading && lookupState.sourceMode === 'google' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Globe className="w-3.5 h-3.5" />
                          )}
                          البحث عن السعر (Google)
                        </button>

                        <button
                          type="button"
                          disabled={lookupState?.loading}
                          onClick={() => void runCartItemPriceLookup(item, 'all')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                        >
                          {lookupState?.loading && lookupState.sourceMode === 'all' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5" />
                          )}
                          كل المصادر (SFDA والصيدليات)
                        </button>
                      </div>

                      <input
                        type="text"
                        value={item.itemNotes}
                        onChange={(e) =>
                          setCart((prev) =>
                            prev.map((x) =>
                              x.tempId === item.tempId ? { ...x, itemNotes: e.target.value } : x
                            )
                          )
                        }
                        placeholder="ملاحظة للصنف عند إدخاله في تيتان..."
                        className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                      />
                    </div>

                    {/* Google Price Lookup Panel */}
                    {lookupState && (lookupState.error || lookupState.result) && (
                      <div className="bg-sky-50/60 dark:bg-sky-950/20 border border-sky-200 dark:border-sky-800 rounded-xl p-3 text-xs space-y-2">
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
                                  المصدر: {lookupState.result.sourceName} • آخر فحص:{' '}
                                  {lookupState.result.lastCheckedAt.slice(0, 16).replace('T', ' ')}
                                  {lookupState.result.sourceUrl && (
                                    <a
                                      href={lookupState.result.sourceUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 underline mr-2"
                                    >
                                      فتح المصدر <ExternalLink className="w-3 h-3" />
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
                                  اعتماد السعر الموصى به ({lookupState.result.recommendedPrice})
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
                                  اعتماد ({offer.pharmacyName}):{' '}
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
                );
              })
            )}
          </div>

          {/* Checkout & Totals Panel (4 cols) */}
          <div className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4 sticky top-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-3">
              ملخص فاتورة الطوارئ
            </h2>

            <div className="space-y-2 text-sm">
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>عدد الأصناف / الوحدات</span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {cartTotals.itemCount} صنف / {cartTotals.units} وحدة
                </span>
              </div>
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>
                  {cartTotals.hasIncompletePrices ? 'مجموع الأصناف المسعّرة (قبل الخصم)' : 'الإجمالي قبل الخصم'}
                </span>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {cartTotals.pricedSubtotalGross.toFixed(2)} ر.س
                </span>
              </div>
              <div className="flex justify-between text-rose-600 dark:text-rose-400">
                <span>إجمالي الخصومات</span>
                <span className="font-semibold">-{cartTotals.discount.toFixed(2)} ر.س</span>
              </div>

              {cartTotals.hasIncompletePrices ? (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-amber-900 dark:text-amber-200">
                      حالة الإجمالي
                    </span>
                    <span className="text-sm font-extrabold text-amber-800 dark:text-amber-300">
                      الإجمالي غير مكتمل
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-300">
                    <span>مجموع الأصناف المسعّرة:</span>
                    <span className="font-bold">{cartTotals.pricedSubtotalNet.toFixed(2)} ر.س</span>
                  </div>
                  <div className="text-[11px] text-amber-800 dark:text-amber-300">
                    يوجد {cartTotals.unpricedCount} صنف بدون سعر — يمكن حفظ الفاتورة الآن واستكمال الأسعار أثناء المراجعة.
                  </div>
                </div>
              ) : (
                <div className="flex justify-between items-center pt-3 border-t border-slate-200 dark:border-slate-700">
                  <span className="font-bold text-slate-900 dark:text-white">الصافي المطلوب</span>
                  <span className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-400">
                    {cartTotals.pricedSubtotalNet.toFixed(2)} ر.س
                  </span>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                ملاحظات الفاتورة (اختياري)
              </label>
              <textarea
                rows={2}
                value={saleNotes}
                onChange={(e) => setSaleNotes(e.target.value)}
                placeholder="مثال: صرف طوارئ أثناء انقطاع نظام تيتان..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
              />
            </div>

            {saveError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300">
                {saveError}
              </div>
            )}

            <div className="space-y-2">
              <button
                type="button"
                disabled={cart.length === 0 || saving}
                onClick={() => void handleSaveSale()}
                className="w-full py-3 rounded-xl text-sm font-extrabold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white shadow-sm flex items-center justify-center gap-2"
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-5 h-5" />
                )}
                حفظ عملية البيع
              </button>

              <button
                type="button"
                onClick={startNewSale}
                className="w-full py-2.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 flex items-center justify-center gap-1.5"
              >
                <RefreshCw className="w-4 h-4" />
                عملية بيع جديدة
              </button>
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              يُحفظ البيع محلياً على جهازك فورياً بتوقيت الجهاز ({liveClock.saleDateDisplay}) دون اشتراط إنترنت أو اسم أو سعر، وتبقى الفاتورة محفوظة في سجل الطوارئ لمراجعتها واستكمال بياناتها لاحقاً.
            </p>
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
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-bold"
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


import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertTriangle,
  Barcode,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Flashlight,
  FlashlightOff,
  ImageUp,
  Link2,
  ListChecks,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Trash2,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
} from 'lucide-react';
import type { DrugFull } from '../types/pharmacology';
import type { SfdaPriceLookupResult } from '../types/smartEntry';
import { addDrugBarcode, findDrugByBarcode } from '../db/database';
import { useConfirmDelete } from './DoubleConfirmDeleteProvider';
import { barcodesMatch, parseGS1Barcode, type ParsedGS1Data } from '../utils/gs1Parser';
import { lookupSfdaPriceByBarcodeOrDrug } from '../utils/sfdaPriceTracker';
import {
  createBarcodeScannerEngineState,
  decodeBarcodeFromImageFile,
  decodeBarcodeFromVideoFrame,
  type DecodedBarcodeResult,
  type NormalizedDetectedBox,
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
import { BarcodeAudioSettingsCard } from './BarcodeAudioSettingsCard';
import { RealBarcodeDisplay } from './RealBarcodeDisplay';

export type BarcodeScannerMode =
  | 'lookup'
  | 'verify-or-lookup'
  | 'assign'
  | 'batch'
  | 'smart-lookup';

interface ContinuousScanItem {
  id: string;
  code: string;
  format: string;
  matchedDrug?: DrugFull;
  scannedAt: string;
}

interface BarcodeScannerModalProps {
  open: boolean;
  mode: BarcodeScannerMode;
  drugs: DrugFull[];
  currentDrugId?: string;
  editingDrugId?: string;
  onClose: () => void;
  onAssignBarcode?: (barcode: string) => void;
  onScanBatchGS1?: (parsed: ParsedGS1Data, matchedDrug?: DrugFull) => void;
  onSmartBarcodeDetected?: (
    barcode: string,
    parsed: ParsedGS1Data,
    existingDrug?: DrugFull
  ) => void;
  onSelectDrug?: (drugId: string) => void;
  onCreateDrugWithBarcode?: (barcode: string, sfdaPrefill?: SfdaPriceLookupResult | null) => void;
  onOpenSmartEntryWithBarcode?: (barcode: string) => void;
  onDataChanged?: () => Promise<void>;
}

interface ZoomCapabilities {
  supported: boolean;
  min: number;
  max: number;
  step: number;
  value: number;
}

interface DiagnosticState {
  cameraStatus: 'idle' | 'starting' | 'active' | 'stopped' | 'error';
  resolution: string;
  cameraLabel: string;
  focusStatus: string;
  engineLabel: string;
  scanAttempts: number;
  detectedFormat: string;
  decodedRaw: string;
  errorMessage: string;
}

const INITIAL_ZOOM: ZoomCapabilities = {
  supported: false,
  min: 1,
  max: 4,
  step: 0.1,
  value: 1,
};

const INITIAL_DIAGNOSTICS: DiagnosticState = {
  cameraStatus: 'idle',
  resolution: '—',
  cameraLabel: '—',
  focusStatus: '—',
  engineLabel: 'ZXing Core Multi-Pass',
  scanAttempts: 0,
  detectedFormat: '—',
  decodedRaw: '—',
  errorMessage: '',
};

const CAMERA_STATUS_LABELS: Record<DiagnosticState['cameraStatus'], string> = {
  idle: 'في وضع الاستعداد',
  starting: 'جاري تهيئة الكاميرا...',
  active: 'نشطة وتقرأ تلقائياً',
  stopped: 'متوقفة',
  error: 'تعذر التشغيل',
};

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  open,
  mode,
  drugs,
  currentDrugId,
  editingDrugId,
  onClose,
  onAssignBarcode,
  onScanBatchGS1,
  onSmartBarcodeDetected,
  onSelectDrug,
  onCreateDrugWithBarcode,
  onOpenSmartEntryWithBarcode,
  onDataChanged,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const scanLockedRef = useRef(false);
  const isUnmountedOrClosedRef = useRef(false);
  const cameraSessionIdRef = useRef(0);
  const engineStateRef = useRef(createBarcodeScannerEngineState());
  const beepGuardRef = useRef(createScanBeepGuard(1800, 550));
  const flashTimerRef = useRef<number | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [permissionState, setPermissionState] = useState<'unknown' | 'prompt' | 'granted' | 'denied'>('unknown');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | undefined>(undefined);
  const [facingPreference, setFacingPreference] = useState<'environment' | 'user'>('environment');

  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isScannerSoundEnabled());
  const [soundSettingsOpen, setSoundSettingsOpen] = useState(false);
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  const [continuousMode, setContinuousMode] = useState(false);
  const continuousModeRef = useRef(continuousMode);
  continuousModeRef.current = continuousMode;
  const { requestDelete } = useConfirmDelete();
  const [continuousScans, setContinuousScans] = useState<ContinuousScanItem[]>([]);

  const [scanSuccessFlash, setScanSuccessFlash] = useState(false);
  const [detectedBox, setDetectedBox] = useState<NormalizedDetectedBox | null>(null);

  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [zoom, setZoom] = useState<ZoomCapabilities>(INITIAL_ZOOM);
  const [decodingImage, setDecodingImage] = useState(false);

  const [manualCode, setManualCode] = useState('');
  const [scannedCode, setScannedCode] = useState('');
  const [lastParsedGS1, setLastParsedGS1] = useState<ParsedGS1Data | null>(null);
  const [verifyMatchedCurrent, setVerifyMatchedCurrent] = useState(false);
  const [assignDuplicateDrug, setAssignDuplicateDrug] = useState<DrugFull | null>(null);

  const [linkPickerOpen, setLinkPickerOpen] = useState(false);
  const [linkSearchQuery, setLinkSearchQuery] = useState('');
  const [linkingBusy, setLinkingBusy] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [linkedSuccessMsg, setLinkedSuccessMsg] = useState('');

  const [diagnosticsOpen, setDiagnosticsOpen] = useState(true);
  const [diagnostics, setDiagnostics] = useState<DiagnosticState>(INITIAL_DIAGNOSTICS);

  const [sfdaLoading, setSfdaLoading] = useState(false);
  const [sfdaError, setSfdaError] = useState('');
  const [sfdaResult, setSfdaResult] = useState<SfdaPriceLookupResult | null>(null);
  const sfdaAbortRef = useRef<AbortController | null>(null);

  const runSfdaPriceLookup = useCallback(async (barcodeStr: string) => {
    const clean = barcodeStr.trim();
    if (!clean) return;
    sfdaAbortRef.current?.abort();
    const ctrl = new AbortController();
    sfdaAbortRef.current = ctrl;
    setSfdaLoading(true);
    setSfdaError('');
    setSfdaResult(null);
    try {
      const res = await lookupSfdaPriceByBarcodeOrDrug({
        barcode: clean,
        signal: ctrl.signal,
      });
      if (!ctrl.signal.aborted) {
        setSfdaResult(res);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (!ctrl.signal.aborted) {
        setSfdaError(err instanceof Error ? err.message : 'تعذر التحقق من السعر الرسمي (SFDA).');
      }
    } finally {
      if (!ctrl.signal.aborted) {
        setSfdaLoading(false);
      }
    }
  }, []);

  const clearScanTimer = useCallback(() => {
    if (scanTimerRef.current !== null) {
      window.clearTimeout(scanTimerRef.current);
      scanTimerRef.current = null;
    }
  }, []);

  const stopCameraTracks = useCallback(() => {
    clearScanTimer();

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }

    const video = videoRef.current;
    if (video && video.srcObject) {
      const stream = video.srcObject as MediaStream;
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      video.srcObject = null;
    }

    setCameraActive(false);
    setCameraStarting(false);
    setTorchOn(false);
    setTorchSupported(false);
    setZoom(INITIAL_ZOOM);
    setDiagnostics((prev) => ({
      ...prev,
      cameraStatus: prev.cameraStatus === 'error' ? 'error' : 'stopped',
    }));
  }, [clearScanTimer]);

  const doesDrugMatchBarcode = useCallback((d: DrugFull, parsed: ParsedGS1Data): boolean => {
    if (d.barcode && barcodesMatch(d.barcode, parsed)) return true;
    return Boolean(d.barcodes?.some((bc) => bc.code && barcodesMatch(bc.code, parsed)));
  }, []);

  const findLocalMatch = useCallback(
    async (parsedOrCode: ParsedGS1Data | string, excludeId?: string): Promise<DrugFull | undefined> => {
      const parsed =
        typeof parsedOrCode === 'string' ? parseGS1Barcode(parsedOrCode) : parsedOrCode;
      if (!parsed.primaryCode) return undefined;

      const inState = drugs.find(
        (d) => d.id !== excludeId && doesDrugMatchBarcode(d, parsed)
      );
      if (inState) return inState;

      const fromDb = await findDrugByBarcode(parsed.primaryCode, excludeId);
      if (!fromDb) return undefined;
      return (
        drugs.find((d) => d.id === fromDb.id) || {
          ...fromDb,
          ingredients: [],
          images: [],
          interactions: [],
          barcodes: [],
          isFavorite: false,
          isMarketAvailable: false,
        }
      );
    },
    [drugs, doesDrugMatchBarcode]
  );

  const triggerDetectionFlash = useCallback((box?: NormalizedDetectedBox) => {
    setScanSuccessFlash(true);
    setDetectedBox(box || null);
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
    }
    flashTimerRef.current = window.setTimeout(() => {
      setScanSuccessFlash(false);
      setDetectedBox(null);
      flashTimerRef.current = null;
    }, 950);
  }, []);

  const handleResolvedBarcode = useCallback(
    async (rawCode: string, decodedMeta?: DecodedBarcodeResult) => {
      const trimmed = rawCode.trim();
      if (!trimmed || scanLockedRef.current) return;

      const parsed = decodedMeta?.gs1 || parseGS1Barcode(trimmed);
      const cleanBarcode = parsed.primaryCode || trimmed;

      // Deduplicate continuous live-frame reads of the exact same barcode while allowing rapid next-barcode scans
      const isLiveFrame = Boolean(decodedMeta && !decodedMeta.pass.startsWith('image'));
      if (isLiveFrame && !beepGuardRef.current.shouldBeep(cleanBarcode)) {
        return;
      }

      // Fast synchronous in-memory match check for instant zero-lag audio feedback
      const syncMatch = drugs.find(
        (d) => d.id !== (mode === 'assign' ? editingDrugId : undefined) && doesDrugMatchBarcode(d, parsed)
      );

      if (continuousModeRef.current && mode === 'lookup') {
        triggerDetectionFlash(decodedMeta?.detectedBox);
        setScannedCode(cleanBarcode);
        setManualCode(cleanBarcode);
        setLastParsedGS1(parsed);
        setCameraError('');
        setLinkPickerOpen(false);
        setLinkError('');
        setLinkedSuccessMsg('');

        setDiagnostics((prev) => ({
          ...prev,
          detectedFormat:
            decodedMeta?.format || (parsed.isGS1 ? 'GS1 (نص مفكك)' : 'إدخال/تحقق يدوي'),
          decodedRaw: trimmed,
          engineLabel: decodedMeta
            ? `${decodedMeta.engine} (${decodedMeta.pass})`
            : prev.engineLabel,
          errorMessage: '',
        }));

        const matched = syncMatch || (await findLocalMatch(parsed));
        if (matched) {
          notifyBarcodeScanSuccess();
        } else {
          notifyBarcodeScanError();
        }
        setContinuousScans((prev) => [
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            code: cleanBarcode,
            format: decodedMeta?.format || '1D/GS1',
            matchedDrug: matched,
            scannedAt: new Date().toISOString(),
          },
          ...prev.slice(0, 29),
        ]);
        if (!matched) {
          void runSfdaPriceLookup(cleanBarcode);
        } else {
          setSfdaResult(null);
          setSfdaError('');
        }
        return;
      }

      scanLockedRef.current = true;
      triggerDetectionFlash(decodedMeta?.detectedBox);
      stopCameraTracks();
      setScannedCode(cleanBarcode);
      setManualCode(cleanBarcode);
      setLastParsedGS1(parsed);
      setVerifyMatchedCurrent(false);
      setAssignDuplicateDrug(null);
      setCameraError('');
      setLinkPickerOpen(false);
      setLinkError('');
      setLinkedSuccessMsg('');

      setDiagnostics((prev) => ({
        ...prev,
        detectedFormat:
          decodedMeta?.format || (parsed.isGS1 ? 'GS1 (نص مفكك)' : 'إدخال/تحقق يدوي'),
        decodedRaw: trimmed,
        engineLabel: decodedMeta
          ? `${decodedMeta.engine} (${decodedMeta.pass})`
          : prev.engineLabel,
        errorMessage: '',
      }));

      if (mode === 'batch') {
        notifyBarcodeScanSuccess();
        const matchedDrug = syncMatch || (await findLocalMatch(parsed));
        onScanBatchGS1?.(parsed, matchedDrug);
        onClose();
        return;
      }

      if (mode === 'assign') {
        const dup = syncMatch || (await findLocalMatch(parsed, editingDrugId));
        if (dup) {
          notifyBarcodeScanError();
          setAssignDuplicateDrug(dup);
          scanLockedRef.current = false;
          return;
        }
        notifyBarcodeScanSuccess();
        onAssignBarcode?.(cleanBarcode);
        onClose();
        return;
      }

      const matched = syncMatch || (await findLocalMatch(parsed));

      if (mode === 'verify-or-lookup') {
        if (matched && currentDrugId && matched.id === currentDrugId) {
          notifyBarcodeScanSuccess();
          setVerifyMatchedCurrent(true);
          scanLockedRef.current = false;
          return;
        }
        if (matched && onSelectDrug) {
          notifyBarcodeScanSuccess();
          onSelectDrug(matched.id);
          onClose();
          return;
        }
        notifyBarcodeScanError();
        void runSfdaPriceLookup(cleanBarcode);
        scanLockedRef.current = false;
        return;
      }

      if (mode === 'smart-lookup') {
        notifyBarcodeScanSuccess();
        const matchedDrug = matched;
        onSmartBarcodeDetected?.(cleanBarcode, parsed, matchedDrug);
        onClose();
        return;
      }

      // mode === 'lookup' (Single scan — display matched result clearly or navigate)
      if (matched) {
        notifyBarcodeScanSuccess();
        scanLockedRef.current = false;
        return;
      }
      notifyBarcodeScanError();
      void runSfdaPriceLookup(cleanBarcode);
      scanLockedRef.current = false;
    },
    [
      mode,
      drugs,
      editingDrugId,
      currentDrugId,
      doesDrugMatchBarcode,
      findLocalMatch,
      onAssignBarcode,
      onScanBatchGS1,
      onSmartBarcodeDetected,
      onSelectDrug,
      onClose,
      runSfdaPriceLookup,
      stopCameraTracks,
      triggerDetectionFlash,
    ]
  );

  const inspectAndConfigureTrack = useCallback(async (track: MediaStreamTrack) => {
    const video = videoRef.current;
    let focusStatus = 'تلقائي افتراضي';

    // 1. Explicitly request continuous autofocus when supported
    if (typeof track.applyConstraints === 'function') {
      try {
        await track.applyConstraints({
          advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
        });
        focusStatus = 'تركيز تلقائي مستمر (Continuous AF)';
      } catch {
        // Not all browsers/cameras accept continuous focusMode via applyConstraints
      }
    }

    // 2. Inspect hardware capabilities (Torch, Zoom, FocusMode)
    if (typeof track.getCapabilities === 'function') {
      try {
        const caps = track.getCapabilities() as MediaTrackCapabilities & {
          torch?: boolean;
          zoom?: { min?: number; max?: number; step?: number };
          focusMode?: string[];
        };

        setTorchSupported(Boolean(caps.torch));

        if (caps.zoom && typeof caps.zoom.max === 'number' && caps.zoom.max > (caps.zoom.min ?? 1)) {
          const settings = track.getSettings() as MediaTrackSettings & { zoom?: number };
          const minZ = caps.zoom.min ?? 1;
          const maxZ = caps.zoom.max;
          const stepZ = caps.zoom.step && caps.zoom.step > 0 ? caps.zoom.step : 0.1;
          const currentZ = typeof settings.zoom === 'number' ? settings.zoom : minZ;
          setZoom({
            supported: true,
            min: minZ,
            max: maxZ,
            step: stepZ,
            value: currentZ,
          });
        } else {
          setZoom(INITIAL_ZOOM);
        }

        if (Array.isArray(caps.focusMode)) {
          if (caps.focusMode.includes('continuous')) {
            focusStatus = 'تركيز تلقائي مستمر (Continuous AF)';
          } else if (caps.focusMode.length > 0) {
            focusStatus = caps.focusMode.join(', ');
          }
        }
      } catch {
        setTorchSupported(false);
        setZoom(INITIAL_ZOOM);
      }
    }

    const settings = typeof track.getSettings === 'function' ? track.getSettings() : undefined;
    const w = video?.videoWidth || settings?.width || 0;
    const h = video?.videoHeight || settings?.height || 0;

    setDiagnostics((prev) => ({
      ...prev,
      cameraStatus: 'active',
      resolution: w && h ? `${w} × ${h}` : 'جاري التحديد...',
      cameraLabel: track.label || 'الكاميرا الخلفية',
      focusStatus,
      engineLabel:
        typeof window !== 'undefined' && 'BarcodeDetector' in window
          ? 'BarcodeDetector + ZXing Multi-Pass'
          : 'ZXing Core Multi-Pass (TRY_HARDER)',
    }));
  }, []);

  const scheduleNextScanLoop = useCallback(() => {
    clearScanTimer();
    if (isUnmountedOrClosedRef.current || scanLockedRef.current) return;

    const tick = async () => {
      if (isUnmountedOrClosedRef.current || scanLockedRef.current) return;
      const video = videoRef.current;
      if (!video || !video.srcObject) return;

      if (video.videoWidth > 0 && video.videoHeight > 0 && video.readyState >= 2) {
        setDiagnostics((prev) => {
          const resStr = `${video.videoWidth} × ${video.videoHeight}`;
          return {
            ...prev,
            resolution: prev.resolution === resStr ? prev.resolution : resStr,
            scanAttempts: prev.scanAttempts + 1,
          };
        });

        try {
          const decoded = await decodeBarcodeFromVideoFrame(video, engineStateRef.current);
          if (decoded && !scanLockedRef.current && !isUnmountedOrClosedRef.current) {
            await handleResolvedBarcode(decoded.rawText, decoded);
            if (!(continuousModeRef.current && mode === 'lookup')) {
              return;
            }
          } else {
            beepGuardRef.current.markClear();
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'خطأ أثناء تحليل الإطار';
          setDiagnostics((prev) => ({ ...prev, errorMessage: msg }));
        }
      }

      if (!scanLockedRef.current && !isUnmountedOrClosedRef.current) {
        scanTimerRef.current = window.setTimeout(() => {
          void tick();
        }, 135);
      }
    };

    scanTimerRef.current = window.setTimeout(() => {
      void tick();
    }, 150);
  }, [clearScanTimer, handleResolvedBarcode]);

  const acquireCameraStream = useCallback(
    async (overrideDeviceId?: string, facing: 'environment' | 'user' = 'environment'): Promise<MediaStream> => {
      const highResConstraints: MediaTrackConstraints & { focusMode?: string } = overrideDeviceId
        ? {
            deviceId: { exact: overrideDeviceId },
            width: { ideal: 1920, min: 1280 },
            height: { ideal: 1080, min: 720 },
            focusMode: 'continuous',
          }
        : {
            facingMode: { ideal: facing },
            width: { ideal: 1920, min: 1280 },
            height: { ideal: 1080, min: 720 },
            focusMode: 'continuous',
          };

      const isTerminalCameraError = (err: unknown): boolean => {
        const name = err instanceof Error ? err.name : '';
        return (
          name === 'NotAllowedError' ||
          name === 'PermissionDeniedError' ||
          name === 'NotReadableError' ||
          name === 'TrackStartError' ||
          name === 'SecurityError'
        );
      };

      try {
        return await navigator.mediaDevices.getUserMedia({
          video: highResConstraints,
          audio: false,
        });
      } catch (firstErr) {
        if (isTerminalCameraError(firstErr)) {
          throw firstErr;
        }
        try {
          return await navigator.mediaDevices.getUserMedia({
            video: overrideDeviceId
              ? { deviceId: { exact: overrideDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
              : { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          });
        } catch (secondErr) {
          if (isTerminalCameraError(secondErr)) {
            throw secondErr;
          }
          try {
            return await navigator.mediaDevices.getUserMedia({
              video: overrideDeviceId
                ? { deviceId: { exact: overrideDeviceId } }
                : { facingMode: { ideal: facing } },
              audio: false,
            });
          } catch (thirdErr) {
            if (isTerminalCameraError(thirdErr)) {
              throw thirdErr;
            }
            // Final universal fallback for Android WebViews / devices rejecting facingMode or stale deviceId
            return await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: false,
            });
          }
        }
      }
    },
    []
  );

  const startLiveScanner = useCallback(
    async (overrideDeviceId?: string, overrideFacing?: 'environment' | 'user') => {
      const sessionId = ++cameraSessionIdRef.current;
      stopCameraTracks();
      scanLockedRef.current = false;
      setCameraError('');
      setCameraStarting(true);
      setDiagnostics((prev) => ({
        ...prev,
        cameraStatus: 'starting',
        errorMessage: '',
        scanAttempts: 0,
      }));

      if (
        typeof window !== 'undefined' &&
        !window.isSecureContext &&
        window.location.hostname !== 'localhost' &&
        window.location.hostname !== '127.0.0.1'
      ) {
        const msg =
          'يتطلب تشغيل الكاميرا اتصالاً آمناً (HTTPS). افتح التطبيق عبر رابط HTTPS أو استخدم قراءة الباركود من صورة أو الإدخال اليدوي.';
        setCameraStarting(false);
        setCameraError(msg);
        setDiagnostics((prev) => ({ ...prev, cameraStatus: 'error', errorMessage: msg }));
        return;
      }

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        const msg =
          'المتصفح الحالي لا يدعم تشغيل الكاميرا مباشرة. يمكنك رفع صورة الباركود أو إدخاله يدوياً.';
        setCameraStarting(false);
        setCameraError(msg);
        setDiagnostics((prev) => ({ ...prev, cameraStatus: 'error', errorMessage: msg }));
        return;
      }

      // Inspect browser permission state when Permissions API supports 'camera'
      if (typeof navigator.permissions?.query === 'function') {
        try {
          const status = await navigator.permissions.query({ name: 'camera' as PermissionName });
          if (sessionId !== cameraSessionIdRef.current || isUnmountedOrClosedRef.current) return;
          if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
            setPermissionState(status.state);
          }
        } catch {
          // Permissions API for 'camera' is optional (not supported in all browsers)
        }
      }

      try {
        const facing = overrideFacing || facingPreference;
        const stream = await acquireCameraStream(overrideDeviceId, facing);

        if (sessionId !== cameraSessionIdRef.current || isUnmountedOrClosedRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        setPermissionState('granted');
        const videoEl = videoRef.current;
        if (!videoEl) {
          stream.getTracks().forEach((t) => t.stop());
          setCameraStarting(false);
          return;
        }

        streamRef.current = stream;
        videoEl.muted = true;
        videoEl.playsInline = true;
        videoEl.autoplay = true;
        videoEl.srcObject = stream;
        try {
          await videoEl.play();
        } catch (playErr) {
          // On some Android Chrome versions, play() can be interrupted cleanly only if session changed
          if (sessionId !== cameraSessionIdRef.current || isUnmountedOrClosedRef.current) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          const playName = playErr instanceof Error ? playErr.name : '';
          if (playName !== 'AbortError') {
            throw playErr;
          }
        }

        if (sessionId !== cameraSessionIdRef.current || isUnmountedOrClosedRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        setCameraActive(true);
        setCameraStarting(false);

        const activeTrack = stream.getVideoTracks()[0];
        if (activeTrack) {
          await inspectAndConfigureTrack(activeTrack);
          const activeDeviceId = activeTrack.getSettings()?.deviceId;
          if (activeDeviceId) setSelectedDeviceId(activeDeviceId);
        }

        try {
          const allDevices = await navigator.mediaDevices.enumerateDevices();
          if (sessionId === cameraSessionIdRef.current && !isUnmountedOrClosedRef.current) {
            setDevices(allDevices.filter((d) => d.kind === 'videoinput'));
          }
        } catch {
          // ignore enumeration errors
        }

        scheduleNextScanLoop();
      } catch (err) {
        if (sessionId !== cameraSessionIdRef.current || isUnmountedOrClosedRef.current) {
          return;
        }
        stopCameraTracks();
        const name = err instanceof Error ? err.name : '';
        let msg =
          'تعذر تشغيل الكاميرا حالياً. تأكد من عدم استخدامها في تطبيق آخر أو استخدم الإدخال اليدوي / قراءة من صورة.';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setPermissionState('denied');
          msg =
            'تم رفض إذن الوصول إلى الكاميرا. اسمح بالوصول للكاميرا من إعدادات الموقع في المتصفح (أيقونة الإعدادات بجانب العنوان ← الأذونات ← الكاميرا ← سماح) ثم اضغط «إعادة المحاولة»، أو أدخل الباركود يدوياً.';
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setSelectedDeviceId(undefined);
          msg =
            'لم يتم العثور على كاميرا متاحة على هذا الجهاز. يمكنك إدخال الباركود يدوياً أو قراءته من صورة محفوظة.';
        } else if (name === 'NotReadableError' || name === 'TrackStartError') {
          msg =
            'الكاميرا مشغولة حالياً بتطبيق آخر أو تعذر فتحها من النظام. أغلق التطبيقات التي تستخدم الكاميرا ثم أعد المحاولة، أو أدخل الباركود يدوياً.';
        } else if (name === 'SecurityError') {
          msg =
            'منع المتصفح تشغيل الكاميرا لأسباب أمنية. تأكد من فتح التطبيق عبر اتصال HTTPS آمن، أو استخدم الإدخال اليدوي.';
        } else if (name === 'AbortError') {
          msg =
            'توقف تشغيل الكاميرا قبل اكتماله. اضغط «إعادة المحاولة» أو استخدم الإدخال اليدوي.';
        }
        setCameraError(msg);
        setDiagnostics((prev) => ({
          ...prev,
          cameraStatus: 'error',
          errorMessage: `${msg}${err instanceof Error && err.message ? ` (${err.message})` : ''}`,
        }));
      }
    },
    [
      acquireCameraStream,
      facingPreference,
      inspectAndConfigureTrack,
      scheduleNextScanLoop,
      stopCameraTracks,
    ]
  );

  // Auto-open rear camera whenever modal opens and release resources cleanly when hidden/left/closed
  useEffect(() => {
    if (!open) {
      isUnmountedOrClosedRef.current = true;
      cameraSessionIdRef.current += 1;
      stopCameraTracks();
      scanLockedRef.current = false;
      beepGuardRef.current.reset();
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
        flashTimerRef.current = null;
      }
      setScanSuccessFlash(false);
      setDetectedBox(null);
      setContinuousScans([]);
      setLinkPickerOpen(false);
      setLinkSearchQuery('');
      setLinkError('');
      setLinkedSuccessMsg('');
      setScannedCode('');
      setManualCode('');
      setLastParsedGS1(null);
      setCameraError('');
      setPermissionState('unknown');
      setVerifyMatchedCurrent(false);
      setAssignDuplicateDrug(null);
      setDiagnostics(INITIAL_DIAGNOSTICS);
      sfdaAbortRef.current?.abort();
      setSfdaLoading(false);
      setSfdaError('');
      setSfdaResult(null);
      return;
    }

    isUnmountedOrClosedRef.current = false;
    engineStateRef.current = createBarcodeScannerEngineState();
    beepGuardRef.current.reset();
    unlockScannerAudio();

    const rafId = window.requestAnimationFrame(() => {
      if (!isUnmountedOrClosedRef.current) {
        void startLiveScanner(undefined, 'environment');
      }
    });

    const handlePageExit = () => {
      cameraSessionIdRef.current += 1;
      stopCameraTracks();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        cameraSessionIdRef.current += 1;
        stopCameraTracks();
      }
    };

    const handleGestureUnlock = () => {
      unlockScannerAudio();
    };
    const unsubscribeAudio = subscribeScannerAudioSettings(() => {
      setSoundEnabled(isScannerSoundEnabled());
    });

    window.addEventListener('pagehide', handlePageExit);
    window.addEventListener('pointerdown', handleGestureUnlock, { passive: true });
    window.addEventListener('touchstart', handleGestureUnlock, { passive: true });
    window.addEventListener('keydown', handleGestureUnlock, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      isUnmountedOrClosedRef.current = true;
      cameraSessionIdRef.current += 1;
      window.cancelAnimationFrame(rafId);
      unsubscribeAudio();
      window.removeEventListener('pagehide', handlePageExit);
      window.removeEventListener('pointerdown', handleGestureUnlock);
      window.removeEventListener('touchstart', handleGestureUnlock);
      window.removeEventListener('keydown', handleGestureUnlock);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
        flashTimerRef.current = null;
      }
      sfdaAbortRef.current?.abort();
      stopCameraTracks();
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()?.[0];
    if (!track) return;
    const nextState = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: nextState } as MediaTrackConstraintSet],
      });
      setTorchOn(nextState);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleZoomChange = async (nextValue: number) => {
    const track = streamRef.current?.getVideoTracks()?.[0];
    setZoom((prev) => ({ ...prev, value: nextValue }));
    if (!track) return;
    try {
      await track.applyConstraints({
        advanced: [{ zoom: nextValue } as MediaTrackConstraintSet],
      });
    } catch {
      // ignore unsupported intermediate values
    }
  };

  const handleSwitchCamera = () => {
    if (devices.length > 1 && selectedDeviceId) {
      const idx = devices.findIndex((d) => d.deviceId === selectedDeviceId);
      const nextDevice = devices[(idx + 1) % devices.length];
      setSelectedDeviceId(nextDevice.deviceId);
      void startLiveScanner(nextDevice.deviceId);
    } else {
      const nextFacing = facingPreference === 'environment' ? 'user' : 'environment';
      setFacingPreference(nextFacing);
      void startLiveScanner(undefined, nextFacing);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setCameraError('');
    unlockScannerAudio();
    setDecodingImage(true);
    try {
      const decoded = await decodeBarcodeFromImageFile(file);
      scanLockedRef.current = false;
      await handleResolvedBarcode(decoded.rawText, decoded);
    } catch (err) {
      notifyBarcodeScanError();
      const msg =
        err instanceof Error && err.message
          ? `${err.message}. جرّب تقريب الصورة أو التأكد من الإضاءة وإعادة المحاولة.`
          : 'لم يتم التعرف على باركود واضح في الصورة. جرّب تقريب الكاميرا أو أدخل الرقم يدوياً.';
      setCameraError(msg);
      setDiagnostics((prev) => ({ ...prev, errorMessage: msg }));
    } finally {
      setDecodingImage(false);
    }
  };

  const activeQuery = (scannedCode || manualCode).trim();

  const matchedDrug = useMemo(() => {
    if (!activeQuery) return undefined;
    const parsed = parseGS1Barcode(activeQuery);
    return drugs.find((d) => doesDrugMatchBarcode(d, parsed));
  }, [activeQuery, drugs, doesDrugMatchBarcode]);

  const linkableDrugResults = useMemo(() => {
    const q = linkSearchQuery.trim().toLowerCase();
    const list = drugs.filter((d) => {
      if (!q) return true;
      const hay = `${d.brandName} ${d.genericName} ${d.strength} ${d.dosageForm} ${d.manufacturer}`.toLowerCase();
      return hay.includes(q);
    });
    return list.slice(0, 12);
  }, [drugs, linkSearchQuery]);

  const handleToggleSound = () => {
    unlockScannerAudio();
    const next = !soundEnabled;
    setSoundEnabled(next);
    setScannerSoundEnabled(next);
    if (next) {
      notifyBarcodeScanSuccess({ force: true });
    }
  };

  const handleToggleContinuousMode = () => {
    unlockScannerAudio();
    const next = !continuousMode;
    setContinuousMode(next);
    beepGuardRef.current.reset();
    if (next && !cameraActive && !cameraStarting) {
      void startLiveScanner(selectedDeviceId);
    }
  };

  const handleLinkScannedToExistingDrug = async (drugId: string) => {
    const cleanCode = parseGS1Barcode(activeQuery).primaryCode || activeQuery;
    if (!cleanCode || linkingBusy) return;
    setLinkingBusy(true);
    setLinkError('');
    try {
      await addDrugBarcode({
        drugId,
        code: cleanCode,
        description: 'ربط عبر الماسح الضوئي',
        status: 'current',
      });
      await onDataChanged?.();
      const target = drugs.find((d) => d.id === drugId);
      setLinkedSuccessMsg(
        `تم ربط الباركود ${cleanCode} بالدواء «${target?.brandName || target?.genericName || ''}» بنجاح.`
      );
      setLinkPickerOpen(false);
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : 'تعذر ربط الباركود بالدواء المحدد.');
    } finally {
      setLinkingBusy(false);
    }
  };

  const handleClose = useCallback(() => {
    isUnmountedOrClosedRef.current = true;
    cameraSessionIdRef.current += 1;
    stopCameraTracks();
    onClose();
  }, [stopCameraTracks, onClose]);

  // All hooks MUST stay unconditionally above `if (!open) return null;`
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !linkingBusy) {
        handleClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, linkingBusy, handleClose]);

  if (!open) return null;

  const modalContent = (
    <div
      className="fixed inset-0 z-50 w-full max-w-full h-[100dvh] flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-2 sm:p-4 overflow-hidden"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && !linkingBusy) {
          handleClose();
        }
      }}
    >
      <div className="w-full max-w-[calc(100vw-1rem)] sm:max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden max-h-[calc(100dvh-1rem)] sm:max-h-[90dvh] flex flex-col">
        {/* Header */}
        <div className="px-3.5 py-3 sm:px-5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-8 h-8 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <Barcode className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-tight">
                {mode === 'assign'
                  ? 'مسح باركود الدواء لتعبئة الحقل'
                  : mode === 'batch'
                    ? 'مسح باركود التشغيلة والصلاحية (GS1 / 1D)'
                    : mode === 'verify-or-lookup'
                      ? 'مسح ومطابقة باركود الدواء'
                      : mode === 'smart-lookup'
                        ? 'مسح الباركود للإدخال الذكي'
                        : 'مسح باركود دواء'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                يدعم EAN-13 وEAN-8 وUPC-A وCODE-128 وGS1 DataMatrix بدقة عالية
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleToggleSound}
              title={soundEnabled ? 'إيقاف صوت الكاشير عند المسح' : 'تفعيل صوت الكاشير عند المسح'}
              aria-pressed={soundEnabled}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                soundEnabled
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{soundEnabled ? 'الصوت مفعل' : 'صامت'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                unlockScannerAudio();
                setSoundSettingsOpen((prev) => !prev);
              }}
              title="ضبط مستوى صوت الباركود وتجربته"
              aria-expanded={soundSettingsOpen}
              className={`p-1.5 sm:p-2 rounded-lg border transition-colors shrink-0 ${
                soundSettingsOpen
                  ? 'border-sky-400 bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              aria-label="إعدادات صوت الباركود"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleClose}
              className="p-1.5 sm:p-2 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
              aria-label="إغلاق"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Collapsible quick barcode audio settings */}
        {soundSettingsOpen && (
          <div className="px-3.5 pt-3 sm:px-5 shrink-0">
            <BarcodeAudioSettingsCard compact />
          </div>
        )}

        {/* Body */}
        <div className="p-3.5 sm:p-5 space-y-4 flex-1 min-h-0 overflow-y-auto overscroll-contain">
          {/* Live Camera Viewfinder */}
          <div className="relative rounded-2xl overflow-hidden bg-slate-950 aspect-[4/3] flex items-center justify-center border border-slate-800">
            <video
              ref={videoRef}
              className={`w-full h-full object-cover ${cameraActive ? 'opacity-100' : 'opacity-0'}`}
              muted
              playsInline
              autoPlay
            />

            {/* Live Detection Bounding Box Highlight + Green Flash */}
            {detectedBox && (
              <div
                className="absolute pointer-events-none border-2 border-emerald-400 bg-emerald-400/20 rounded-md shadow-[0_0_16px_rgba(16,185,129,0.75)] transition-all duration-150"
                style={{
                  left: `${detectedBox.x * 100}%`,
                  top: `${detectedBox.y * 100}%`,
                  width: `${detectedBox.width * 100}%`,
                  height: `${detectedBox.height * 100}%`,
                }}
              />
            )}

            {scanSuccessFlash && (
              <div className="absolute inset-0 pointer-events-none bg-emerald-500/20 border-4 border-emerald-400 transition-opacity" />
            )}

            {/* Dual 1D + Square 2D GS1 DataMatrix Aiming Reticle */}
            {cameraActive && (
              <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center">
                <div
                  className={`relative w-64 sm:w-72 h-44 sm:h-48 transition-transform duration-150 ${
                    scanSuccessFlash ? 'scale-105' : ''
                  }`}
                >
                  <span className="absolute top-0 right-0 w-7 h-7 border-t-3 border-r-3 border-emerald-400 rounded-tr-lg" />
                  <span className="absolute top-0 left-0 w-7 h-7 border-t-3 border-l-3 border-emerald-400 rounded-tl-lg" />
                  <span className="absolute bottom-0 right-0 w-7 h-7 border-b-3 border-r-3 border-emerald-400 rounded-br-lg" />
                  <span className="absolute bottom-0 left-0 w-7 h-7 border-b-3 border-l-3 border-emerald-400 rounded-bl-lg" />

                  {/* Inner Square Target for Small GS1 DataMatrix */}
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="w-24 h-24 rounded-lg border border-dashed border-sky-300/60" />
                  </div>

                  {/* Center Scan Line */}
                  <div
                    className={`absolute inset-x-3 top-1/2 -translate-y-1/2 h-0.5 ${
                      scanSuccessFlash
                        ? 'bg-emerald-400 shadow-[0_0_14px_#34d399]'
                        : 'bg-sky-400/90 shadow-[0_0_10px_#38bdf8]'
                    }`}
                  />
                </div>

                <div className="mt-3 px-3 py-1 rounded-lg bg-slate-950/80 text-white text-xs font-medium">
                  {scanSuccessFlash
                    ? 'تمت قراءة الباركود بنجاح!'
                    : 'ضع الباركود أو رمز DataMatrix داخل الإطار على بعد 10–20 سم'}
                </div>
              </div>
            )}

            {!cameraActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-white">
                {cameraStarting ? (
                  <>
                    <Camera className="w-9 h-9 text-sky-400 animate-pulse" />
                    <div className="text-sm font-medium">
                      {permissionState === 'prompt'
                        ? 'يرجى الموافقة على إذن استخدام الكاميرا...'
                        : 'جاري تشغيل الكاميرا عالية الدقة...'}
                    </div>
                  </>
                ) : (
                  <>
                    {cameraError ? (
                      <AlertTriangle className="w-9 h-9 text-amber-400" />
                    ) : (
                      <Camera className="w-9 h-9 text-slate-400" />
                    )}
                    <div className="text-sm text-slate-200 max-w-sm leading-relaxed">
                      {cameraError
                        ? 'تعذر فتح الكاميرا — راجع التنبيه بالأسفل أو أدخل الباركود يدوياً'
                        : scannedCode
                          ? `تمت قراءة الباركود: ${scannedCode}`
                          : 'الكاميرا متوقفة'}
                    </div>
                    <button
                      type="button"
                      onClick={() => void startLiveScanner(undefined, facingPreference)}
                      className="flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
                    >
                      <Camera className="w-4 h-4" />
                      <span>{cameraError ? 'طلب الإذن / إعادة المحاولة' : 'إعادة تشغيل الكاميرا'}</span>
                    </button>
                  </>
                )}
              </div>
            )}

            {/* Top Floating Controls inside Viewfinder */}
            {cameraActive && (
              <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {torchSupported && (
                    <button
                      type="button"
                      onClick={toggleTorch}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold backdrop-blur-xs transition-colors ${
                        torchOn
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-900/75 text-white hover:bg-slate-900'
                      }`}
                    >
                      {torchOn ? (
                        <>
                          <FlashlightOff className="w-3.5 h-3.5" />
                          <span>إيقاف الفلاش</span>
                        </>
                      ) : (
                        <>
                          <Flashlight className="w-3.5 h-3.5" />
                          <span>تشغيل الفلاش</span>
                        </>
                      )}
                    </button>
                  )}

                  {(devices.length > 1 || cameraActive) && (
                    <button
                      type="button"
                      onClick={handleSwitchCamera}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900/75 hover:bg-slate-900 text-white text-xs font-medium backdrop-blur-xs"
                      title="تبديل بين الكاميرا الخلفية والأمامية"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>تبديل الكاميرا</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={stopCameraTracks}
                  className="px-3 py-1.5 rounded-lg bg-rose-600/85 hover:bg-rose-600 text-white text-xs font-semibold"
                >
                  إيقاف
                </button>
              </div>
            )}

            {/* Bottom Hardware Zoom Slider (only when device supports zoom) */}
            {cameraActive && zoom.supported && (
              <div className="absolute bottom-3 inset-x-4 flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-slate-950/75 backdrop-blur-xs text-white">
                <ZoomIn className="w-4 h-4 text-sky-400 shrink-0" />
                <span className="text-[11px] font-mono shrink-0">{zoom.value.toFixed(1)}x</span>
                <input
                  type="range"
                  min={zoom.min}
                  max={Math.min(zoom.max, 6)}
                  step={zoom.step}
                  value={zoom.value}
                  onChange={(e) => void handleZoomChange(parseFloat(e.target.value))}
                  aria-label="تكبير الكاميرا"
                  className="w-full accent-sky-400 h-1.5 cursor-pointer"
                />
              </div>
            )}
          </div>

          {/* Supported Formats + Continuous Multi-Scan Toggle + Gallery Upload */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-2">
              {mode === 'lookup' && (
                <button
                  type="button"
                  onClick={handleToggleContinuousMode}
                  aria-pressed={continuousMode}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-semibold transition-colors ${
                    continuousMode
                      ? 'border-indigo-400 dark:border-indigo-600 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <ListChecks className="w-3.5 h-3.5" />
                  <span>مسح متتابع لعدة أدوية</span>
                </button>
              )}
              <span>EAN-13 · EAN-8 · UPC-A · CODE-128 · GS1</span>
            </div>

            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 font-semibold cursor-pointer hover:bg-sky-100 dark:hover:bg-sky-900/60">
              <ImageUp className="w-3.5 h-3.5" />
              <span>{decodingImage ? 'جاري تحليل الصورة...' : 'قراءة من صورة بالمعرض'}</span>
              <input
                type="file"
                accept="image/*"
                disabled={decodingImage}
                onChange={handleImageUpload}
                className="hidden"
              />
            </label>
          </div>

          {scannedCode && (
            <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>تمت قراءة الباركود بنجاح</span>
                </div>
                <span
                  dir="ltr"
                  className="font-mono text-xs font-bold text-slate-900 dark:text-white bg-white/80 dark:bg-slate-900 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800 select-all"
                >
                  {scannedCode}
                </span>
              </div>
              <div className="flex justify-center">
                <RealBarcodeDisplay code={scannedCode} compact showSymbologyBadge />
              </div>
            </div>
          )}

          {cameraError && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span>{cameraError}</span>
            </div>
          )}

          {/* Parsed GS1 DataMatrix Info Box (Batch & Expiry displayed separately without altering GTIN) */}
          {lastParsedGS1?.isGS1 && (
            <div className="p-3.5 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 space-y-2 text-xs">
              <div className="font-bold text-sky-900 dark:text-sky-200 flex items-center justify-between">
                <span>بيانات GS1 DataMatrix المستخرجة</span>
                <span className="font-mono text-[11px] text-sky-700 dark:text-sky-300">
                  GTIN: {lastParsedGS1.primaryCode}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                {lastParsedGS1.ean13Equivalent && (
                  <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-sky-100 dark:border-slate-800">
                    <div className="text-slate-500 dark:text-slate-400">EAN-13 المكافئ</div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white">
                      {lastParsedGS1.ean13Equivalent}
                    </div>
                  </div>
                )}
                {lastParsedGS1.batchNumber && (
                  <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-sky-100 dark:border-slate-800">
                    <div className="text-slate-500 dark:text-slate-400">رقم التشغيلة (Lot)</div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white">
                      {lastParsedGS1.batchNumber}
                    </div>
                  </div>
                )}
                {lastParsedGS1.expiryDate && (
                  <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-sky-100 dark:border-slate-800">
                    <div className="text-slate-500 dark:text-slate-400">تاريخ الصلاحية (Exp)</div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white">
                      {lastParsedGS1.expiryDate}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Result Banners */}
          {mode === 'verify-or-lookup' && verifyMatchedCurrent && (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
              <div className="text-xs space-y-1">
                <div className="font-bold text-sm">تم تأكيد المطابقة بنجاح</div>
                <p>
                  الباركود <span className="font-mono font-semibold">{scannedCode}</span> يطابق الدواء المفتوح حالياً.
                </p>
              </div>
            </div>
          )}

          {mode === 'assign' && assignDuplicateDrug && (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
                <div className="text-xs space-y-1">
                  <div className="font-bold text-sm">هذا الباركود مسجل مسبقاً</div>
                  <p>
                    الرقم <span className="font-mono font-semibold">{scannedCode}</span> مسجل بالفعل للدواء:{' '}
                    <strong>{assignDuplicateDrug.brandName || assignDuplicateDrug.genericName}</strong>.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onSelectDrug && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectDrug(assignDuplicateDrug.id);
                      handleClose();
                    }}
                    className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
                  >
                    فتح الدواء المسجل
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setAssignDuplicateDrug(null);
                    setScannedCode('');
                    setManualCode('');
                    setLastParsedGS1(null);
                    void startLiveScanner(selectedDeviceId);
                  }}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium bg-white dark:bg-slate-900"
                >
                  مسح باركود آخر
                </button>
              </div>
            </div>
          )}

          {/* Manual Input Fallback */}
          <div className="pt-1 border-t border-slate-100 dark:border-slate-800">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              الإدخال اليدوي للباركود أو GTIN (خيار بديل)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                dir="ltr"
                data-no-autocap="true"
                value={manualCode}
                onChange={(e) => {
                  setManualCode(e.target.value);
                  setScannedCode('');
                  setLastParsedGS1(null);
                  setVerifyMatchedCurrent(false);
                  setAssignDuplicateDrug(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && manualCode.trim()) {
                    e.preventDefault();
                    unlockScannerAudio();
                    void handleResolvedBarcode(manualCode);
                  }
                }}
                placeholder="e.g. 6281000123456"
                className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white font-mono text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              <button
                type="button"
                disabled={!manualCode.trim()}
                onClick={() => {
                  unlockScannerAudio();
                  void handleResolvedBarcode(manualCode);
                }}
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold disabled:opacity-40 shrink-0"
              >
                {mode === 'assign' ? 'اعتماد' : 'بحث'}
              </button>
            </div>
          </div>

          {/* Lookup / Not Found Result Card */}
          {(mode === 'lookup' || mode === 'verify-or-lookup') &&
            activeQuery &&
            !verifyMatchedCurrent && (
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>نتيجة البحث عن الباركود</span>
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                    {parseGS1Barcode(activeQuery).primaryCode}
                  </span>
                </div>

                {matchedDrug ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {matchedDrug.brandName || matchedDrug.genericName}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {[matchedDrug.genericName, matchedDrug.strength, matchedDrug.dosageForm]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectDrug?.(matchedDrug.id);
                          handleClose();
                        }}
                        className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold shrink-0 flex items-center gap-1.5"
                      >
                        <Search className="w-3.5 h-3.5" />
                        <span>فتح التفاصيل</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-bold text-amber-800 dark:text-amber-300">
                        غير مسجل محلياً — نتيجة البحث الخارجي والأسعار الرسمية (SFDA)
                      </p>
                      <button
                        type="button"
                        disabled={sfdaLoading}
                        onClick={() => void runSfdaPriceLookup(parseGS1Barcode(activeQuery).primaryCode)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-slate-800 disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${sfdaLoading ? 'animate-spin' : ''}`} />
                        <span>إعادة فحص السعر</span>
                      </button>
                    </div>

                    {linkedSuccessMsg && (
                      <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                        <span>{linkedSuccessMsg}</span>
                      </div>
                    )}

                    {sfdaLoading && (
                      <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 flex items-center gap-2.5 text-xs text-sky-800 dark:text-sky-200">
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        <span>جاري البحث بالباركود في الهيئة العامة للغذاء والدواء السعودية (SFDA) والمصادر الرسمية...</span>
                      </div>
                    )}

                    {sfdaError && !sfdaLoading && (
                      <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                        {sfdaError}
                      </div>
                    )}

                    {sfdaResult && !sfdaLoading && (
                      <div className="space-y-2.5">
                        {/* Matched Product Identity */}
                        {sfdaResult.product && (sfdaResult.product.brandName || sfdaResult.product.genericName) && (
                          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5">
                            <div className="text-sm font-bold text-slate-900 dark:text-white">
                              {sfdaResult.product.brandName || sfdaResult.product.genericName}
                            </div>
                            {sfdaResult.product.genericName && sfdaResult.product.brandName && (
                              <div className="text-xs text-slate-600 dark:text-slate-300">
                                {sfdaResult.product.genericName}
                              </div>
                            )}
                            <div className="flex flex-wrap gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                              {sfdaResult.product.strength && <span>التركيز: {sfdaResult.product.strength}</span>}
                              {sfdaResult.product.dosageForm && <span>الشكل: {sfdaResult.product.dosageForm}</span>}
                              {sfdaResult.product.packSize && <span>العبوة: {sfdaResult.product.packSize}</span>}
                              {sfdaResult.product.manufacturer && <span>الشركة: {sfdaResult.product.manufacturer}</span>}
                              {sfdaResult.registrationNumber && (
                                <span className="font-mono">رقم التسجيل: {sfdaResult.registrationNumber}</span>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Official SFDA Price Card */}
                        {sfdaResult.status === 'official_found' && sfdaResult.officialPrice ? (
                          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                                <Tag className="w-3.5 h-3.5" />
                                <span>السعر الرسمي (SFDA)</span>
                              </span>
                              <span className="text-base font-extrabold text-emerald-700 dark:text-emerald-300" dir="ltr">
                                {sfdaResult.officialPrice} {sfdaResult.currency}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                              <span>
                                المصدر: {sfdaResult.sourceName}
                                {sfdaResult.updatedAt ? ` · ${sfdaResult.updatedAt}` : ''}
                              </span>
                              {sfdaResult.sourceUrl && (
                                <a
                                  href={sfdaResult.sourceUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 underline font-semibold"
                                >
                                  <span>عرض السجل</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800 text-xs font-semibold text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
                            <span>السعر الرسمي غير متاح</span>
                            <span className="text-[11px] font-normal opacity-80">SFDA</span>
                          </div>
                        )}

                        {/* Separate Non-Official Pharmacy Prices */}
                        {sfdaResult.pharmacyPrices.length > 0 && (
                          <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 space-y-1.5">
                            <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                              أسعار مرجعية من الصيدليات (غير رسمية — منفصلة عن تسعيرة SFDA):
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {sfdaResult.pharmacyPrices.map((p, idx) => (
                                <div
                                  key={`${p.pharmacyName}-${idx}`}
                                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 text-[11px]"
                                >
                                  <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                                    {p.pharmacyName}
                                  </span>
                                  <span className="font-bold text-slate-900 dark:text-white shrink-0" dir="ltr">
                                    {p.price} {p.currency}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Link Unknown Barcode to an Existing Drug */}
                    {drugs.length > 0 && (
                      <div className="space-y-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setLinkPickerOpen((prev) => !prev);
                            setLinkError('');
                          }}
                          className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-indigo-300 dark:border-indigo-700 bg-indigo-50/70 dark:bg-indigo-950/30 hover:bg-indigo-100 text-indigo-800 dark:text-indigo-200 text-xs font-semibold"
                        >
                          <Link2 className="w-4 h-4" />
                          <span>ربط الباركود بدواء موجود مسبقاً</span>
                        </button>

                        {linkPickerOpen && (
                          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 space-y-2">
                            <input
                              type="text"
                              value={linkSearchQuery}
                              onChange={(e) => setLinkSearchQuery(e.target.value)}
                              placeholder="ابحث بالاسم التجاري أو العلمي لربط الباركود به..."
                              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                            />
                            {linkError && (
                              <div className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold">
                                {linkError}
                              </div>
                            )}
                            <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                              {linkableDrugResults.map((d) => (
                                <button
                                  key={d.id}
                                  type="button"
                                  disabled={linkingBusy}
                                  onClick={() => void handleLinkScannedToExistingDrug(d.id)}
                                  className="w-full py-2 px-2 text-right hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-xs disabled:opacity-50"
                                >
                                  <span className="truncate font-semibold text-slate-900 dark:text-white">
                                    {d.brandName || d.genericName}{' '}
                                    <span className="font-normal text-slate-500">
                                      {[d.strength, d.dosageForm].filter(Boolean).join(' · ')}
                                    </span>
                                  </span>
                                  <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 shrink-0">
                                    ربط
                                  </span>
                                </button>
                              ))}
                              {linkableDrugResults.length === 0 && (
                                <div className="py-2 text-center text-[11px] text-slate-500">
                                  لا توجد أدوية مطابقة لبحثك
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      {onCreateDrugWithBarcode && (
                        <button
                          type="button"
                          onClick={() => {
                            onCreateDrugWithBarcode(
                              parseGS1Barcode(activeQuery).primaryCode,
                              sfdaResult
                            );
                            handleClose();
                          }}
                          className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                        >
                          <Plus className="w-4 h-4" />
                          <span>مراجعة وإضافة الدواء للموسوعة</span>
                        </button>
                      )}
                      {onOpenSmartEntryWithBarcode && (
                        <button
                          type="button"
                          onClick={() => {
                            const code = parseGS1Barcode(activeQuery).primaryCode;
                            handleClose();
                            onOpenSmartEntryWithBarcode(code);
                          }}
                          className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
                        >
                          <Sparkles className="w-4 h-4" />
                          <span>إدخال ذكي متكامل بالباركود</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

          {/* Continuous Multi-Scan Tray */}
          {mode === 'lookup' && continuousScans.length > 0 && (
            <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-950/25 overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-indigo-200/70 dark:border-indigo-800/70 flex items-center justify-between gap-2 text-xs font-bold text-indigo-900 dark:text-indigo-200">
                <span className="flex items-center gap-1.5">
                  <ListChecks className="w-4 h-4" />
                  <span>سجل المسح المتتابع ({continuousScans.length})</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void requestDelete({
                      itemName: `سجل المسح المتتابع (${continuousScans.length} عملية)`,
                      itemType: 'سجل مسح باركود',
                      bulkSummary: { count: continuousScans.length },
                      impactNote: 'لن يؤثر على أي دواء محفوظ في قاعدة البيانات.',
                      recoverable: false,
                      onConfirm: () => {
                        setContinuousScans([]);
                      },
                    });
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>مسح السجل</span>
                </button>
              </div>
              <div className="divide-y divide-indigo-100 dark:divide-indigo-900/60 max-h-48 overflow-y-auto">
                {continuousScans.map((item) => (
                  <div
                    key={item.id}
                    className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs bg-white/70 dark:bg-slate-900/60"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-slate-900 dark:text-white" dir="ltr">
                        {item.code}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {item.matchedDrug
                          ? `${item.matchedDrug.brandName || item.matchedDrug.genericName} · ${item.format}`
                          : `غير مسجل محلياً · ${item.format}`}
                      </div>
                    </div>
                    {item.matchedDrug ? (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectDrug?.(item.matchedDrug!.id);
                          handleClose();
                        }}
                        className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-semibold shrink-0"
                      >
                        فتح
                      </button>
                    ) : onCreateDrugWithBarcode ? (
                      <button
                        type="button"
                        onClick={() => {
                          onCreateDrugWithBarcode(item.code);
                          handleClose();
                        }}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold shrink-0"
                      >
                        إضافة
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Diagnostics Panel */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 overflow-hidden">
            <button
              type="button"
              onClick={() => setDiagnosticsOpen((prev) => !prev)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900"
            >
              <span className="flex items-center gap-2">
                <Activity className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                <span>تشخيص محرك الباركود والكاميرا</span>
              </span>
              {diagnosticsOpen ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </button>

            {diagnosticsOpen && (
              <div className="px-3.5 pb-3 pt-1 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                <div className="flex items-center justify-between gap-2 py-1 border-b border-slate-200/60 dark:border-slate-800/60">
                  <span className="text-slate-500 dark:text-slate-400">حالة الكاميرا</span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {CAMERA_STATUS_LABELS[diagnostics.cameraStatus]} ({diagnostics.scanAttempts})
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 py-1 border-b border-slate-200/60 dark:border-slate-800/60">
                  <span className="text-slate-500 dark:text-slate-400">دقة الكاميرا</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100" dir="ltr">
                    {diagnostics.resolution}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 py-1 border-b border-slate-200/60 dark:border-slate-800/60">
                  <span className="text-slate-500 dark:text-slate-400">نوع الباركود المكتشف</span>
                  <span className="font-mono font-semibold text-sky-700 dark:text-sky-300" dir="ltr">
                    {diagnostics.detectedFormat}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 py-1 border-b border-slate-200/60 dark:border-slate-800/60">
                  <span className="text-slate-500 dark:text-slate-400">التركيز والمحرك</span>
                  <span className="font-medium text-slate-800 dark:text-slate-200 truncate max-w-[180px]" title={`${diagnostics.focusStatus} | ${diagnostics.engineLabel}`}>
                    {diagnostics.focusStatus}
                  </span>
                </div>
                <div className="sm:col-span-2 flex items-center justify-between gap-2 py-1">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">نتيجة القراءة</span>
                  <span className="font-mono text-slate-900 dark:text-slate-100 truncate" dir="ltr" title={diagnostics.decodedRaw}>
                    {diagnostics.decodedRaw}
                  </span>
                </div>
                {diagnostics.errorMessage && (
                  <div className="sm:col-span-2 p-2 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300">
                    رسالة الخطأ: {diagnostics.errorMessage}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};

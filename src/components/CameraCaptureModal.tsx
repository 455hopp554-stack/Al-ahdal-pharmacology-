import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Box,
  Camera,
  Check,
  Image as ImageIcon,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  autoIsolateCartonImage,
  revokeStudioResultUrls,
  type StudioProcessResult,
} from '../utils/imageStudioEngine';

export type CameraCaptureOutputMode = 'box3d' | 'cutout' | 'enhanced' | 'original';

export interface CameraCaptureEnhancedPayload {
  blob: Blob;
  originalBlob?: Blob;
  mode: CameraCaptureOutputMode;
  usedAiQuad?: boolean;
}

interface CameraCaptureModalProps {
  open: boolean;
  onClose: () => void;
  onCapture: (blob: Blob) => void;
  onCaptureEnhanced?: (payload: CameraCaptureEnhancedPayload) => void;
  defaultAutoIsolate?: boolean;
}

export const CameraCaptureModal: React.FC<CameraCaptureModalProps> = ({
  open,
  onClose,
  onCapture,
  onCaptureEnhanced,
  defaultAutoIsolate = true,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const studioResultRef = useRef<StudioProcessResult | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);

  // Capture-time carton isolation & 3D controls
  const [autoIsolate3D, setAutoIsolate3D] = useState<boolean>(defaultAutoIsolate);
  const [capturedRawBlob, setCapturedRawBlob] = useState<Blob | null>(null);
  const [outputMode, setOutputMode] = useState<CameraCaptureOutputMode>('box3d');
  const [keepOriginalCopy, setKeepOriginalCopy] = useState(false);
  const [processingCapture, setProcessingCapture] = useState(false);
  const [captureResult, setCaptureResult] = useState<StudioProcessResult | null>(null);
  const [usedAiQuad, setUsedAiQuad] = useState(false);

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current && videoRef.current.srcObject) {
      videoRef.current.srcObject = null;
    }
  };

  const resetCapturedPreview = () => {
    revokeStudioResultUrls(studioResultRef.current);
    studioResultRef.current = null;
    setCaptureResult(null);
    setCapturedRawBlob(null);
    setProcessingCapture(false);
    setUsedAiQuad(false);
  };

  useEffect(() => {
    if (!open) {
      stopStream();
      resetCapturedPreview();
      return;
    }

    if (capturedRawBlob) {
      // Pause live stream while reviewing captured photo
      stopStream();
      return;
    }

    let cancelled = false;
    const startCamera = async () => {
      setError('');
      setReady(false);
      stopStream();

      if (
        typeof window !== 'undefined' &&
        !window.isSecureContext &&
        window.location.hostname !== 'localhost' &&
        window.location.hostname !== '127.0.0.1'
      ) {
        setError('يتطلب تشغيل الكاميرا اتصالاً آمناً (HTTPS). يمكنك استخدام كاميرا الهاتف أدناه.');
        return;
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        setError('المتصفح الحالي لا يدعم تشغيل الكاميرا مباشرة. يمكنك استخدام كاميرا الهاتف أو اختيار صورة.');
        return;
      }

      const acquire = async (): Promise<MediaStream> => {
        try {
          return await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: facingMode },
              width: { ideal: 1920, min: 1280 },
              height: { ideal: 1080, min: 720 },
              focusMode: 'continuous',
            } as MediaTrackConstraints,
            audio: false,
          });
        } catch (err) {
          const name = err instanceof Error ? err.name : '';
          if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError' || name === 'TypeError') {
            return await navigator.mediaDevices.getUserMedia({
              video: { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 960 } },
              audio: false,
            });
          }
          throw err;
        }
      };

      try {
        const stream = await acquire();
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const track = stream.getVideoTracks()[0];
        if (track && typeof track.applyConstraints === 'function') {
          try {
            await track.applyConstraints({
              advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
            });
          } catch {
            // ignore unsupported continuous focusMode
          }
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setReady(true);
        }
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setError('تم رفض إذن الكاميرا. اسمح بالوصول للكاميرا من إعدادات المتصفح أو استخدم كاميرا الهاتف أدناه.');
        } else {
          setError('تعذر الوصول إلى الكاميرا المباشرة. يمكنك استخدام كاميرا الهاتف أو اختيار صورة من الجهاز.');
        }
      }
    };

    void startCamera();
    return () => {
      cancelled = true;
      stopStream();
    };
  }, [open, facingMode, capturedRawBlob]);

  useEffect(() => {
    return () => {
      revokeStudioResultUrls(studioResultRef.current);
      studioResultRef.current = null;
    };
  }, []);

  const rawPreviewUrl = useMemo(() => {
    if (!capturedRawBlob) return '';
    return URL.createObjectURL(capturedRawBlob);
  }, [capturedRawBlob]);

  useEffect(() => {
    if (!rawPreviewUrl) return;
    return () => URL.revokeObjectURL(rawPreviewUrl);
  }, [rawPreviewUrl]);

  const processRawCapture = async (blob: Blob, autoMode: boolean) => {
    if (!autoMode) {
      onCapture(blob);
      onClose();
      return;
    }

    setCapturedRawBlob(blob);
    setOutputMode('box3d');
    setProcessingCapture(true);
    try {
      const isolated = await autoIsolateCartonImage(blob, {
        mode: 'box3d',
        backdrop: 'white',
        bgTolerance: 26,
        sharpness: 0.75,
        lightingBoost: 3,
        useAiBounds: true,
      });
      revokeStudioResultUrls(studioResultRef.current);
      studioResultRef.current = isolated.result;
      setCaptureResult(isolated.result);
      setUsedAiQuad(isolated.usedAiQuad);
    } catch {
      // Fallback cleanly to original image if browser canvas fails
      setOutputMode('original');
    } finally {
      setProcessingCapture(false);
    }
  };

  const handleTakePhoto = () => {
    const video = videoRef.current;
    if (!video || !ready) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 960;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (blob) {
          void processRawCapture(blob, autoIsolate3D);
        }
      },
      'image/jpeg',
      0.95
    );
  };

  const handleNativeFallback = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      void processRawCapture(file, autoIsolate3D);
    }
  };

  const selectedPreview = useMemo(() => {
    if (!capturedRawBlob) return null;
    if (outputMode === 'original' || !captureResult) {
      return { blob: capturedRawBlob, url: rawPreviewUrl };
    }
    if (outputMode === 'cutout') {
      return { blob: captureResult.cutoutBlob, url: captureResult.cutoutUrl };
    }
    if (outputMode === 'enhanced') {
      return { blob: captureResult.enhancedBlob, url: captureResult.enhancedUrl };
    }
    return { blob: captureResult.box3dBlob, url: captureResult.box3dUrl };
  }, [capturedRawBlob, outputMode, captureResult, rawPreviewUrl]);

  const handleConfirmCaptured = () => {
    if (!selectedPreview || !capturedRawBlob) return;
    if (onCaptureEnhanced) {
      onCaptureEnhanced({
        blob: selectedPreview.blob,
        originalBlob: keepOriginalCopy && outputMode !== 'original' ? capturedRawBlob : undefined,
        mode: outputMode,
        usedAiQuad,
      });
    } else {
      onCapture(selectedPreview.blob);
    }
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const modalContent = (
    <div
      className="fixed inset-0 z-50 w-full max-w-full h-[100dvh] flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-2 sm:p-4 overflow-hidden"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-[calc(100vw-1rem)] sm:max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-2xl max-h-[calc(100dvh-1rem)] sm:max-h-[90dvh] flex flex-col">
        <div className="px-3.5 py-3 sm:px-5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <Camera className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0" />
            <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white truncate">
              {capturedRawBlob ? 'معاينة عزل الكرتون وتحسين 3D' : 'التقاط صورة الدواء بالكاميرا'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3.5 sm:p-5 space-y-3.5 flex-1 min-h-0 overflow-y-auto overscroll-contain">
          {capturedRawBlob ? (
            /* Post-Capture Isolated Carton & 3D Preview */
            <div className="space-y-3.5">
              <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-[repeating-conic-gradient(#e2e8f0_0%_25%,#ffffff_0%_50%)] dark:bg-[repeating-conic-gradient(#1e293b_0%_25%,#0f172a_0%_50%)] [background-size:18px_18px] aspect-[4/3] flex items-center justify-center p-2">
                {processingCapture ? (
                  <div className="flex flex-col items-center justify-center gap-2.5 text-center px-4">
                    <Loader2 className="w-7 h-7 animate-spin text-sky-600" />
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      جارٍ إزالة الخلفية وعزل الكرتون وتجهيز العرض ثلاثي الأبعاد (3D)...
                    </div>
                  </div>
                ) : selectedPreview ? (
                  <img
                    src={selectedPreview.url}
                    alt="معاينة الدواء المعزول"
                    className="max-h-full max-w-full object-contain rounded-lg"
                  />
                ) : null}

                {!processingCapture && usedAiQuad && outputMode !== 'original' && (
                  <span className="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-indigo-600/90 text-white text-[10px] font-semibold">
                    عزل ذكي للكرتون فقط
                  </span>
                )}
              </div>

              {/* Quick Output Mode Selector */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {[
                  { id: 'box3d' as const, label: '3D محسن', icon: <Box className="w-3.5 h-3.5" /> },
                  { id: 'cutout' as const, label: 'كرتون مفرّغ', icon: <Layers className="w-3.5 h-3.5" /> },
                  { id: 'enhanced' as const, label: 'استوديو مسطح', icon: <Sparkles className="w-3.5 h-3.5" /> },
                  { id: 'original' as const, label: 'الأصلية', icon: <ImageIcon className="w-3.5 h-3.5" /> },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={processingCapture || (opt.id !== 'original' && !captureResult)}
                    onClick={() => setOutputMode(opt.id)}
                    className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl border text-xs font-semibold transition-colors disabled:opacity-45 ${
                      outputMode === opt.id
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {opt.icon}
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>

              {onCaptureEnhanced && outputMode !== 'original' && (
                <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={keepOriginalCopy}
                    onChange={(e) => setKeepOriginalCopy(e.target.checked)}
                    className="rounded border-slate-300 accent-sky-600"
                  />
                  <span>الاحتفاظ بالصورة الأصلية أيضاً مع النسخة المحسّنة</span>
                </label>
              )}

              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={resetCapturedPreview}
                  className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>إعادة التصوير</span>
                </button>

                <button
                  type="button"
                  disabled={processingCapture || !selectedPreview}
                  onClick={handleConfirmCaptured}
                  className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-semibold disabled:opacity-45"
                >
                  <Check className="w-4 h-4" />
                  <span>اعتماد الصورة</span>
                </button>
              </div>
            </div>
          ) : (
            /* Live Camera Viewfinder */
            <>
              {/* Auto Isolate & 3D Capture Toggle */}
              <label className="flex items-center justify-between gap-3 p-2.5 sm:p-3 rounded-xl border border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/70 dark:bg-indigo-950/30 cursor-pointer">
                <div className="flex items-center gap-2 min-w-0">
                  <Box className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-indigo-950 dark:text-indigo-200">
                      عزل الكرتون وإزالة الخلفية + 3D تلقائياً
                    </div>
                    <div className="text-[11px] text-indigo-700 dark:text-indigo-300 leading-snug">
                      يزيل الخلفية عند التصوير ليتبقى الكرتون فقط محسناً وثلاثي الأبعاد
                    </div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={autoIsolate3D}
                  onChange={(e) => setAutoIsolate3D(e.target.checked)}
                  className="w-4 h-4 rounded accent-indigo-600 shrink-0"
                />
              </label>

              {error ? (
                <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-sm text-amber-800 dark:text-amber-200 space-y-3">
                  <p>{error}</p>
                  <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-sm font-medium cursor-pointer">
                    <Upload className="w-4 h-4" />
                    <span>التقاط / اختيار صورة من الجهاز</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleNativeFallback}
                      className="hidden"
                    />
                  </label>
                </div>
              ) : (
                <div className="relative rounded-xl overflow-hidden bg-black aspect-[4/3] flex items-center justify-center">
                  <video
                    ref={videoRef}
                    playsInline
                    autoPlay
                    muted
                    className="w-full h-full object-cover"
                  />
                  {ready && autoIsolate3D && (
                    <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center p-4">
                      <div className="w-[74%] h-[72%] rounded-xl border-2 border-dashed border-sky-300/80 shadow-[0_0_0_9999px_rgba(2,6,23,0.22)]" />
                      <span className="mt-2 px-2.5 py-0.5 rounded-md bg-slate-950/75 text-white text-[10px] font-medium">
                        ضع علبة الدواء داخل الإطار لعزل الخلفية بدقة
                      </span>
                    </div>
                  )}
                  {!ready && (
                    <div className="absolute inset-0 flex items-center justify-center text-white text-sm">
                      جاري تشغيل الكاميرا الخلفية...
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>تبديل الكاميرا</span>
                  </button>

                  <label className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                    <Upload className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    <span>كاميرا الهاتف</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleNativeFallback}
                      className="hidden"
                    />
                  </label>
                </div>

                {!error && (
                  <button
                    type="button"
                    disabled={!ready}
                    onClick={handleTakePhoto}
                    className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-semibold disabled:opacity-40"
                  >
                    <Camera className="w-4 h-4" />
                    <span>التقاط الصورة</span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};

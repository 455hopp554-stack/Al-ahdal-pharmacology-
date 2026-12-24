import React, { useEffect, useState } from 'react';
import { BellRing, Smartphone, Volume2, VolumeX } from 'lucide-react';
import {
  getScannerAudioSettings,
  MAX_SCANNER_SOUND_VOLUME,
  MIN_SCANNER_SOUND_VOLUME,
  notifyBarcodeScanError,
  notifyBarcodeScanSuccess,
  setScannerSoundEnabled,
  setScannerSoundVolume,
  setScannerVibrationEnabled,
  subscribeScannerAudioSettings,
  unlockScannerAudio,
  type ScannerAudioSettings,
} from '../utils/barcodeAudio';

interface BarcodeAudioSettingsCardProps {
  compact?: boolean;
  className?: string;
}

export const BarcodeAudioSettingsCard: React.FC<BarcodeAudioSettingsCardProps> = ({
  compact = false,
  className = '',
}) => {
  const [settings, setSettings] = useState<ScannerAudioSettings>(() =>
    getScannerAudioSettings()
  );
  const vibrationSupported =
    typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

  useEffect(() => {
    const sync = () => setSettings(getScannerAudioSettings());
    sync();
    return subscribeScannerAudioSettings(sync);
  }, []);

  const handleToggleSound = () => {
    unlockScannerAudio();
    const next = !settings.soundEnabled;
    setScannerSoundEnabled(next);
    if (next) {
      notifyBarcodeScanSuccess({ force: true, volume: settings.volume });
    }
  };

  const handleVolumeChange = (val: number) => {
    unlockScannerAudio();
    setScannerSoundVolume(val);
    if (!settings.soundEnabled) {
      setScannerSoundEnabled(true);
    }
  };

  const handleToggleVibration = () => {
    const next = !settings.vibrationEnabled;
    setScannerVibrationEnabled(next);
    if (next && vibrationSupported) {
      try {
        navigator.vibrate(45);
      } catch {
        // ignore
      }
    }
  };

  const handleTestSuccess = () => {
    unlockScannerAudio();
    notifyBarcodeScanSuccess({ force: true, volume: settings.volume });
  };

  const handleTestError = () => {
    unlockScannerAudio();
    notifyBarcodeScanError({ force: true, volume: settings.volume });
  };

  return (
    <div
      className={
        compact
          ? `rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/90 dark:bg-slate-900/90 p-3 space-y-3 ${className}`
          : `rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4 ${className}`
      }
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            {settings.soundEnabled ? (
              <Volume2 className="w-4 h-4" />
            ) : (
              <VolumeX className="w-4 h-4 text-slate-400" />
            )}
          </div>
          <div className="min-w-0">
            <h3 className={compact ? 'text-xs font-bold text-slate-900 dark:text-white' : 'text-sm font-bold text-slate-900 dark:text-white'}>
              إعدادات صوت قارئ الباركود
            </h3>
            {!compact && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                تنبيه واضح وقوي للعمل داخل الصيدلية بدون إنترنت، دون تعديل مستوى صوت الجهاز العام.
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={handleToggleSound}
          aria-pressed={settings.soundEnabled}
          className={`px-3 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors shrink-0 ${
            settings.soundEnabled
              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
              : 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
          }`}
        >
          {settings.soundEnabled ? 'مفعّل' : 'مكتوم'}
        </button>
      </div>

      {/* Volume Slider */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <label
            htmlFor={compact ? 'barcode-volume-compact' : 'barcode-volume-settings'}
            className="font-semibold text-slate-700 dark:text-slate-200"
          >
            مستوى صوت التنبيه
          </label>
          <span
            dir="ltr"
            className="font-mono font-bold text-emerald-700 dark:text-emerald-400"
          >
            {settings.volume}%
          </span>
        </div>
        <input
          id={compact ? 'barcode-volume-compact' : 'barcode-volume-settings'}
          type="range"
          min={MIN_SCANNER_SOUND_VOLUME}
          max={MAX_SCANNER_SOUND_VOLUME}
          step={5}
          value={settings.volume}
          onChange={(e) => handleVolumeChange(Number(e.target.value))}
          className="w-full accent-emerald-600 cursor-pointer"
        />
        <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
          <span>منخفض ({MIN_SCANNER_SOUND_VOLUME}%)</span>
          <span>أعلى مستوى آمن ({MAX_SCANNER_SOUND_VOLUME}%)</span>
        </div>
      </div>

      {/* Vibration Toggle */}
      <label className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 cursor-pointer">
        <div className="flex items-center gap-2 min-w-0">
          <Smartphone className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              اهتزاز قصير عند القراءة
            </div>
            {!vibrationSupported && (
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                غير مدعوم في هذا المتصفح (يعمل غالباً على Android).
              </div>
            )}
          </div>
        </div>
        <input
          type="checkbox"
          checked={settings.vibrationEnabled}
          onChange={handleToggleVibration}
          className="accent-sky-600 w-4 h-4 shrink-0"
        />
      </label>

      {/* Test Sound Buttons */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleTestSuccess}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors flex-1 min-w-[125px]"
        >
          <BellRing className="w-3.5 h-3.5" />
          <span>تجربة الصوت</span>
        </button>

        <button
          type="button"
          onClick={handleTestError}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-300 text-xs font-semibold transition-colors shrink-0"
        >
          <span>تجربة نغمة الخطأ</span>
        </button>
      </div>

      <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
        ملاحظة: يرفع التطبيق مستوى النغمة إلى أعلى حد آمن داخلياً دون تغيير صوت الجهاز. على أجهزة iPhone تأكد من إيقاف الوضع الصامت لظهور الصوت بأوضح شكل.
      </p>
    </div>
  );
};

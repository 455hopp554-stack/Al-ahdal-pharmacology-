import { getScopedLocalStorageKey } from './storageScope';

const SCANNER_SOUND_STORAGE_KEY = 'pharmacology_scanner_sound_enabled';
const SCANNER_VOLUME_STORAGE_KEY = 'pharmacology_scanner_sound_volume';
const SCANNER_VIBRATION_STORAGE_KEY = 'pharmacology_scanner_vibration_enabled';

export const SCANNER_AUDIO_SETTINGS_EVENT = 'pharma:scanner-audio-settings-changed';
export const DEFAULT_SCANNER_SOUND_VOLUME = 100;
export const MIN_SCANNER_SOUND_VOLUME = 10;
export const MAX_SCANNER_SOUND_VOLUME = 100;

interface ActiveToneNode {
  stop: () => void;
}

let sharedAudioCtx: AudioContext | null = null;
let sharedCompressor: DynamicsCompressorNode | null = null;
let sharedMasterGain: GainNode | null = null;
let activeTones: ActiveToneNode[] = [];
let silentUnlockCompleted = false;

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext || w.webkitAudioContext || null;
}

function getOrCreateAudioPipeline(): {
  ctx: AudioContext;
  input: AudioNode;
} | null {
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;

  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctor();
    sharedCompressor = null;
    sharedMasterGain = null;
    silentUnlockCompleted = false;
  }

  if (!sharedCompressor || !sharedMasterGain) {
    const compressor = sharedAudioCtx.createDynamicsCompressor();
    // Safe limiter profile: boosts perceived loudness on mobile speakers without harsh clipping
    compressor.threshold.setValueAtTime(-3, sharedAudioCtx.currentTime);
    compressor.knee.setValueAtTime(6, sharedAudioCtx.currentTime);
    compressor.ratio.setValueAtTime(14, sharedAudioCtx.currentTime);
    compressor.attack.setValueAtTime(0.002, sharedAudioCtx.currentTime);
    compressor.release.setValueAtTime(0.055, sharedAudioCtx.currentTime);

    const masterGain = sharedAudioCtx.createGain();
    masterGain.gain.setValueAtTime(1, sharedAudioCtx.currentTime);

    compressor.connect(masterGain);
    masterGain.connect(sharedAudioCtx.destination);

    sharedCompressor = compressor;
    sharedMasterGain = masterGain;
  }

  return { ctx: sharedAudioCtx, input: sharedCompressor };
}

function stopActiveTones(): void {
  if (activeTones.length === 0) return;
  const toStop = activeTones;
  activeTones = [];
  for (const tone of toStop) {
    try {
      tone.stop();
    } catch {
      // already stopped
    }
  }
}

function notifySettingsChanged(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(SCANNER_AUDIO_SETTINGS_EVENT));
}

export function clampScannerVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SCANNER_SOUND_VOLUME;
  return Math.max(
    MIN_SCANNER_SOUND_VOLUME,
    Math.min(MAX_SCANNER_SOUND_VOLUME, Math.round(value))
  );
}

/**
 * Reads user preference for the offline barcode scan beep (default: ON).
 */
export function isScannerSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(getScopedLocalStorageKey(SCANNER_SOUND_STORAGE_KEY));
    if (raw === null) return true;
    return raw !== '0' && raw !== 'false';
  } catch {
    return true;
  }
}

/**
 * Persists user preference for the offline barcode scan beep.
 */
export function setScannerSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      getScopedLocalStorageKey(SCANNER_SOUND_STORAGE_KEY),
      enabled ? '1' : '0'
    );
    notifySettingsChanged();
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Reads barcode alert volume (10–100%, default: 100% safe pharmacy level).
 */
export function getScannerSoundVolume(): number {
  if (typeof window === 'undefined') return DEFAULT_SCANNER_SOUND_VOLUME;
  try {
    const raw = window.localStorage.getItem(getScopedLocalStorageKey(SCANNER_VOLUME_STORAGE_KEY));
    if (raw === null) return DEFAULT_SCANNER_SOUND_VOLUME;
    const parsed = Number(raw);
    return clampScannerVolume(parsed);
  } catch {
    return DEFAULT_SCANNER_SOUND_VOLUME;
  }
}

/**
 * Persists barcode alert volume (10–100%). Does not alter device hardware volume.
 */
export function setScannerSoundVolume(volume: number): void {
  if (typeof window === 'undefined') return;
  const clamped = clampScannerVolume(volume);
  try {
    window.localStorage.setItem(
      getScopedLocalStorageKey(SCANNER_VOLUME_STORAGE_KEY),
      String(clamped)
    );
    notifySettingsChanged();
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Reads short haptic vibration preference on barcode scan (default: ON).
 */
export function isScannerVibrationEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(
      getScopedLocalStorageKey(SCANNER_VIBRATION_STORAGE_KEY)
    );
    if (raw === null) return true;
    return raw !== '0' && raw !== 'false';
  } catch {
    return true;
  }
}

/**
 * Persists short haptic vibration preference on barcode scan.
 */
export function setScannerVibrationEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      getScopedLocalStorageKey(SCANNER_VIBRATION_STORAGE_KEY),
      enabled ? '1' : '0'
    );
    notifySettingsChanged();
  } catch {
    // ignore storage quota errors
  }
}

export interface ScannerAudioSettings {
  soundEnabled: boolean;
  volume: number;
  vibrationEnabled: boolean;
}

export function getScannerAudioSettings(): ScannerAudioSettings {
  return {
    soundEnabled: isScannerSoundEnabled(),
    volume: getScannerSoundVolume(),
    vibrationEnabled: isScannerVibrationEnabled(),
  };
}

export function subscribeScannerAudioSettings(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => listener();
  window.addEventListener(SCANNER_AUDIO_SETTINGS_EVENT, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(SCANNER_AUDIO_SETTINGS_EVENT, handler);
    window.removeEventListener('storage', handler);
  };
}

/**
 * Unlocks Web Audio inside a direct user gesture (tap/click/key) so iPhone/iOS Safari
 * and Android Chrome permit instant zero-latency beeps when the camera decodes a frame.
 */
export function unlockScannerAudio(): void {
  try {
    const pipeline = getOrCreateAudioPipeline();
    if (!pipeline) return;
    const { ctx } = pipeline;

    const state = ctx.state as AudioContextState | 'interrupted';
    if (state === 'suspended' || state === 'interrupted') {
      void ctx.resume().catch(() => {
        // ignore autoplay rejections outside user gesture
      });
    }

    // Play a 1-sample silent buffer once on iOS Safari to fully activate the audio route
    if (!silentUnlockCompleted) {
      const buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
      silentUnlockCompleted = true;
    }
  } catch {
    // ignore audio unlock issues on constrained webviews
  }
}

function getEffectiveVolumeScalar(overrideVolume?: number): number {
  const pct =
    typeof overrideVolume === 'number'
      ? clampScannerVolume(overrideVolume)
      : getScannerSoundVolume();
  // Smooth perceptual curve that still hits maximum safe loudness at 100%
  const normalized = pct / 100;
  return Math.max(0.08, Math.min(1, Math.pow(normalized, 1.15)));
}

function resumeIfNeeded(ctx: AudioContext): void {
  const state = ctx.state as AudioContextState | 'interrupted';
  if (state === 'suspended' || state === 'interrupted') {
    void ctx.resume().catch(() => {
      // ignore if browser blocks resume outside gesture
    });
  }
}

/**
 * Triggers a short, crisp haptic vibration when supported by the device (Android / supported browsers).
 * Gracefully no-ops on iOS Safari and desktops without Vibration API.
 */
export function triggerBarcodeVibration(kind: 'success' | 'error' = 'success', force = false): void {
  if (!force && !isScannerVibrationEnabled()) return;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      if (kind === 'success') {
        navigator.vibrate(45);
      } else {
        navigator.vibrate([65, 50, 65]);
      }
    }
  } catch {
    // ignore unsupported vibration errors
  }
}

/**
 * Plays the exact original POS cashier scanner beep completely offline using Web Audio API:
 * - Primary oscillator: triangle wave 2680 Hz -> 2740 Hz (at +25ms)
 * - Harmonic oscillator: sine wave 5360 Hz (exact 0.225 harmonic-to-primary ratio)
 * - Duration: 95ms with the exact original envelope timings (5ms attack, sustain to -25ms, fade out)
 * Volume is boosted proportionally (~4.5x higher peak) and safely limited to prevent clipping.
 * Never touches external URLs and never alters device hardware volume.
 */
export function playBarcodeSuccessBeep(options?: {
  force?: boolean;
  volume?: number;
}): void {
  const force = Boolean(options?.force);
  if (!force && !isScannerSoundEnabled()) return;

  try {
    const pipeline = getOrCreateAudioPipeline();
    if (!pipeline) return;
    const { ctx, input } = pipeline;
    resumeIfNeeded(ctx);
    stopActiveTones();

    const now = ctx.currentTime;
    const duration = 0.095;
    const vol = getEffectiveVolumeScalar(options?.volume);

    // Exact original peak boosted proportionally from 0.20 -> 0.90 (4.5x / +13 dB louder)
    const primaryPeak = 0.9 * vol;
    const primarySustain = primaryPeak * (0.18 / 0.2); // exact original 0.90 sustain ratio
    const harmonicPeak = primaryPeak * (0.045 / 0.2); // exact original 0.225 harmonic ratio

    // Primary crisp piezo-style laser beep (~2680 Hz -> 2740 Hz)
    const primaryOsc = ctx.createOscillator();
    primaryOsc.type = 'triangle';
    primaryOsc.frequency.setValueAtTime(2680, now);
    primaryOsc.frequency.setValueAtTime(2740, now + 0.025);

    // Subtle upper harmonic for authentic POS terminal clarity (5360 Hz)
    const harmonicOsc = ctx.createOscillator();
    harmonicOsc.type = 'sine';
    harmonicOsc.frequency.setValueAtTime(5360, now);

    const primaryGain = ctx.createGain();
    primaryGain.gain.setValueAtTime(0.0001, now);
    primaryGain.gain.exponentialRampToValueAtTime(Math.max(0.0002, primaryPeak), now + 0.005);
    primaryGain.gain.setValueAtTime(Math.max(0.0002, primarySustain), now + duration - 0.025);
    primaryGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    const harmonicGain = ctx.createGain();
    harmonicGain.gain.setValueAtTime(0.0001, now);
    harmonicGain.gain.exponentialRampToValueAtTime(Math.max(0.0002, harmonicPeak), now + 0.005);
    harmonicGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    primaryOsc.connect(primaryGain);
    harmonicOsc.connect(harmonicGain);
    primaryGain.connect(input);
    harmonicGain.connect(input);

    const handle: ActiveToneNode = {
      stop: () => {
        const stopAt = ctx.currentTime;
        primaryGain.gain.cancelScheduledValues(stopAt);
        harmonicGain.gain.cancelScheduledValues(stopAt);
        primaryGain.gain.setTargetAtTime(0.0001, stopAt, 0.004);
        harmonicGain.gain.setTargetAtTime(0.0001, stopAt, 0.004);
        primaryOsc.stop(stopAt + 0.015);
        harmonicOsc.stop(stopAt + 0.015);
      },
    };
    activeTones.push(handle);

    primaryOsc.onended = () => {
      activeTones = activeTones.filter((t) => t !== handle);
      primaryOsc.disconnect();
      harmonicOsc.disconnect();
      primaryGain.disconnect();
      harmonicGain.disconnect();
    };

    primaryOsc.start(now);
    harmonicOsc.start(now);
    primaryOsc.stop(now + duration + 0.01);
    harmonicOsc.stop(now + duration + 0.01);
  } catch {
    // safe fallback if Web Audio is unavailable in constrained webview
  }
}

/**
 * Plays a distinct two-pulse low warning tone for failed reads or unknown/not-found barcodes.
 * Clearly lower and double-pulsed so pharmacists distinguish it from success without looking.
 */
export function playBarcodeErrorBeep(options?: {
  force?: boolean;
  volume?: number;
}): void {
  const force = Boolean(options?.force);
  if (!force && !isScannerSoundEnabled()) return;

  try {
    const pipeline = getOrCreateAudioPipeline();
    if (!pipeline) return;
    const { ctx, input } = pipeline;
    resumeIfNeeded(ctx);
    stopActiveTones();

    const now = ctx.currentTime + 0.002;
    const vol = getEffectiveVolumeScalar(options?.volume);

    const pulses = [
      { start: now, duration: 0.09, freq: 520 },
      { start: now + 0.14, duration: 0.14, freq: 345 },
    ];

    const oscs: OscillatorNode[] = [];
    const gains: GainNode[] = [];
    const filters: BiquadFilterNode[] = [];

    for (const p of pulses) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(p.freq, p.start);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1450, p.start);
      filter.Q.setValueAtTime(0.8, p.start);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, p.start);
      gain.gain.linearRampToValueAtTime(0.76 * vol, p.start + 0.006);
      gain.gain.setValueAtTime(0.68 * vol, p.start + p.duration - 0.022);
      gain.gain.exponentialRampToValueAtTime(0.0001, p.start + p.duration);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(input);

      osc.start(p.start);
      osc.stop(p.start + p.duration + 0.012);

      oscs.push(osc);
      filters.push(filter);
      gains.push(gain);
    }

    const handle: ActiveToneNode = {
      stop: () => {
        const stopAt = ctx.currentTime;
        gains.forEach((g) => {
          g.gain.cancelScheduledValues(stopAt);
          g.gain.setTargetAtTime(0.0001, stopAt, 0.004);
        });
        oscs.forEach((o) => {
          try {
            o.stop(stopAt + 0.015);
          } catch {
            // ignore
          }
        });
      },
    };
    activeTones.push(handle);

    const lastOsc = oscs[oscs.length - 1];
    lastOsc.onended = () => {
      activeTones = activeTones.filter((t) => t !== handle);
      oscs.forEach((o) => o.disconnect());
      filters.forEach((f) => f.disconnect());
      gains.forEach((g) => g.disconnect());
    };
  } catch {
    // safe fallback
  }
}

/**
 * Combined instant feedback helper for successful barcode reads.
 */
export function notifyBarcodeScanSuccess(options?: { force?: boolean; volume?: number }): void {
  playBarcodeSuccessBeep(options);
  triggerBarcodeVibration('success', options?.force);
}

/**
 * Combined instant feedback helper for failed reads or missing/unknown barcodes.
 */
export function notifyBarcodeScanError(options?: { force?: boolean; volume?: number }): void {
  playBarcodeErrorBeep(options);
  triggerBarcodeVibration('error', options?.force);
}

/**
 * Backward-compatible alias for existing callers.
 */
export function playCashierBeep(force = false): void {
  notifyBarcodeScanSuccess({ force });
}

export interface ScanBeepGuard {
  /**
   * Returns true if a beep/action should fire for this decoded barcode value.
   * Prevents repeating continuously while the exact same barcode stays in view,
   * while firing immediately when a different barcode appears.
   */
  shouldBeep: (code: string, now?: number) => boolean;
  /**
   * Call when camera frames show no barcode; clears lock after clearResetMs
   * so moving away and re-aiming at the same carton can scan again intentionally.
   */
  markClear: (now?: number) => void;
  reset: () => void;
}

export function createScanBeepGuard(
  sameCodeCooldownMs = 1800,
  clearResetMs = 550
): ScanBeepGuard {
  let lastCode = '';
  let lastBeepAt = 0;
  let lastSeenAt = 0;

  return {
    shouldBeep(code: string, now = Date.now()): boolean {
      const normalized = code.trim();
      if (!normalized) return false;
      lastSeenAt = now;

      if (normalized === lastCode && now - lastBeepAt < sameCodeCooldownMs) {
        return false;
      }

      lastCode = normalized;
      lastBeepAt = now;
      return true;
    },
    markClear(now = Date.now()): void {
      if (lastCode && now - lastSeenAt >= clearResetMs) {
        lastCode = '';
      }
    },
    reset(): void {
      lastCode = '';
      lastBeepAt = 0;
      lastSeenAt = 0;
    },
  };
}

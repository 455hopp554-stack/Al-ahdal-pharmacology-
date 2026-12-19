import { getScopedLocalStorageKey } from './storageScope';

const SCANNER_SOUND_STORAGE_KEY = 'pharmacology_scanner_sound_enabled';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext || w.webkitAudioContext || null;
}

function getOrCreateAudioContext(): AudioContext | null {
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

/**
 * Reads user preference for the offline cashier scan beep (default: ON).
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
 * Persists user preference for the offline cashier scan beep.
 */
export function setScannerSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      getScopedLocalStorageKey(SCANNER_SOUND_STORAGE_KEY),
      enabled ? '1' : '0'
    );
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Unlocks Web Audio inside a direct user gesture (tap/click) so iOS/Android
 * allow playing the cashier beep when the camera asynchronously decodes a frame.
 */
export function unlockScannerAudio(): void {
  try {
    const ctx = getOrCreateAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume();
    }
  } catch {
    // ignore audio unlock issues
  }
}

/**
 * Plays a short, crisp POS cashier scanner beep completely offline using Web Audio API.
 * Never touches external URLs and never alters device hardware volume.
 */
export function playCashierBeep(force = false): void {
  if (!force && !isScannerSoundEnabled()) return;
  try {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const now = ctx.currentTime;
    const duration = 0.095;

    // Primary crisp piezo-style laser beep (~2680 Hz)
    const primaryOsc = ctx.createOscillator();
    primaryOsc.type = 'triangle';
    primaryOsc.frequency.setValueAtTime(2680, now);
    primaryOsc.frequency.setValueAtTime(2740, now + 0.025);

    // Subtle upper harmonic for authentic POS terminal clarity
    const harmonicOsc = ctx.createOscillator();
    harmonicOsc.type = 'sine';
    harmonicOsc.frequency.setValueAtTime(5360, now);

    const primaryGain = ctx.createGain();
    primaryGain.gain.setValueAtTime(0.0001, now);
    primaryGain.gain.exponentialRampToValueAtTime(0.2, now + 0.005);
    primaryGain.gain.setValueAtTime(0.18, now + duration - 0.025);
    primaryGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    const harmonicGain = ctx.createGain();
    harmonicGain.gain.setValueAtTime(0.0001, now);
    harmonicGain.gain.exponentialRampToValueAtTime(0.045, now + 0.005);
    harmonicGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    primaryOsc.connect(primaryGain);
    harmonicOsc.connect(harmonicGain);
    primaryGain.connect(ctx.destination);
    harmonicGain.connect(ctx.destination);

    primaryOsc.start(now);
    harmonicOsc.start(now);
    primaryOsc.stop(now + duration + 0.01);
    harmonicOsc.stop(now + duration + 0.01);
  } catch {
    // safe fallback if Web Audio is unavailable in constrained webview
  }
}

export interface ScanBeepGuard {
  /**
   * Returns true if a beep should fire for this decoded barcode value.
   * Prevents repeating the beep while the exact same barcode stays continuously in view,
   * while immediately firing when a different barcode appears.
   */
  shouldBeep: (code: string, now?: number) => boolean;
  /**
   * Call when camera frames show no barcode; clears lock after clearResetMs
   * so moving away and re-aiming at the same carton can beep again intentionally.
   */
  markClear: (now?: number) => void;
  reset: () => void;
}

export function createScanBeepGuard(
  sameCodeCooldownMs = 1900,
  clearResetMs = 700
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

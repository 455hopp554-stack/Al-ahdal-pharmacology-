import type { SyncOnboardingChoice } from '../types/pharmacology';
import { VALID_SCOPE_UID_RE } from '../utils/storageScope';

export const DEVICE_SYNC_POLICY_KEY = 'pharmacology_device_sync_policy_v1';
export const DEVICE_IDENTITY_KEY = 'pharmacology_device_identity_v1';

export interface DeviceIdentity {
  deviceId: string;
  deviceLabel: string;
  createdAt: string;
}

export interface DeviceSyncPolicy {
  /** Whether optional Google cloud sync is explicitly turned ON for this device. Defaults to false (local_only). */
  enabled: boolean;
  /** Whether sync is temporarily paused on this device while keeping the linked account intact. */
  paused: boolean;
  /** Whether the user completed the explicit 4-option onboarding choice for `linkedUid`. */
  onboardingCompleted: boolean;
  /** The Google UID explicitly authorized by the user to sync with this device. */
  linkedUid: string | null;
  linkedEmail: string | null;
  linkedAt: string | null;
  lastChoice: SyncOnboardingChoice | null;
  deviceId: string;
  deviceLabel: string;
}

function detectFriendlyDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'جهاز غير محدد';
  const ua = (navigator.userAgent || '').toLowerCase();
  const isStandalone =
    typeof window !== 'undefined' &&
    Boolean(
      window.matchMedia?.('(display-mode: standalone)')?.matches ||
        (navigator as unknown as { standalone?: boolean }).standalone
    );
  const kind = /iphone|ipad|ipod/.test(ua)
    ? 'iPhone / iPad'
    : /android/.test(ua)
      ? 'جوال Android'
      : /macintosh|mac os x/.test(ua)
        ? 'كمبيوتر Mac'
        : /windows/.test(ua)
          ? 'كمبيوتر Windows'
          : /linux/.test(ua)
            ? 'كمبيوتر Linux'
            : 'متصفح الويب';
  return isStandalone ? `${kind} (PWA)` : kind;
}

function generateDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `dev-${crypto.randomUUID()}`;
  }
  return `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getOrCreateDeviceIdentity(): DeviceIdentity {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(DEVICE_IDENTITY_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<DeviceIdentity>;
        if (parsed?.deviceId && typeof parsed.deviceId === 'string') {
          return {
            deviceId: parsed.deviceId,
            deviceLabel:
              typeof parsed.deviceLabel === 'string' && parsed.deviceLabel.trim()
                ? parsed.deviceLabel
                : detectFriendlyDeviceLabel(),
            createdAt:
              typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date().toISOString(),
          };
        }
      }
    } catch {
      // Ignore storage errors
    }
  }

  const created: DeviceIdentity = {
    deviceId: generateDeviceId(),
    deviceLabel: detectFriendlyDeviceLabel(),
    createdAt: new Date().toISOString(),
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(DEVICE_IDENTITY_KEY, JSON.stringify(created));
    } catch {
      // Ignore quota errors
    }
  }
  return created;
}

type SyncPolicyListener = (policy: DeviceSyncPolicy) => void;
const policyListeners = new Set<SyncPolicyListener>();
let inMemoryPolicy: DeviceSyncPolicy | null = null;

function createDefaultLocalPolicy(): DeviceSyncPolicy {
  const identity = getOrCreateDeviceIdentity();
  return {
    enabled: false,
    paused: false,
    onboardingCompleted: false,
    linkedUid: null,
    linkedEmail: null,
    linkedAt: null,
    lastChoice: null,
    deviceId: identity.deviceId,
    deviceLabel: identity.deviceLabel,
  };
}

function sanitizePolicy(raw: unknown): DeviceSyncPolicy {
  const base = createDefaultLocalPolicy();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Partial<DeviceSyncPolicy>;
  const validUid =
    typeof obj.linkedUid === 'string' && VALID_SCOPE_UID_RE.test(obj.linkedUid.trim())
      ? obj.linkedUid.trim()
      : null;
  const validChoice: SyncOnboardingChoice | null =
    obj.lastChoice === 'upload_local' ||
    obj.lastChoice === 'download_cloud' ||
    obj.lastChoice === 'merge_both' ||
    obj.lastChoice === 'start_empty'
      ? obj.lastChoice
      : null;
  const onboardingCompleted = Boolean(obj.onboardingCompleted && validUid);
  const enabled = Boolean(obj.enabled && onboardingCompleted && validUid);
  return {
    enabled,
    paused: Boolean(obj.paused),
    onboardingCompleted,
    linkedUid: validUid,
    linkedEmail: typeof obj.linkedEmail === 'string' ? obj.linkedEmail : null,
    linkedAt: typeof obj.linkedAt === 'string' ? obj.linkedAt : null,
    lastChoice: validChoice,
    deviceId: typeof obj.deviceId === 'string' && obj.deviceId ? obj.deviceId : base.deviceId,
    deviceLabel:
      typeof obj.deviceLabel === 'string' && obj.deviceLabel ? obj.deviceLabel : base.deviceLabel,
  };
}

export function getSyncPolicy(): DeviceSyncPolicy {
  if (inMemoryPolicy) return { ...inMemoryPolicy };
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(DEVICE_SYNC_POLICY_KEY);
      if (raw) {
        inMemoryPolicy = sanitizePolicy(JSON.parse(raw));
        return { ...inMemoryPolicy };
      }
    } catch {
      // Fallback strictly to local-only default
    }
  }
  inMemoryPolicy = createDefaultLocalPolicy();
  return { ...inMemoryPolicy };
}

function saveSyncPolicy(next: DeviceSyncPolicy): DeviceSyncPolicy {
  const sanitized = sanitizePolicy(next);
  inMemoryPolicy = sanitized;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(DEVICE_SYNC_POLICY_KEY, JSON.stringify(sanitized));
    } catch {
      // Ignore storage errors
    }
  }
  const copy = { ...sanitized };
  policyListeners.forEach((fn) => {
    try {
      fn(copy);
    } catch {
      // Keep listeners isolated
    }
  });
  return copy;
}

export function subscribeSyncPolicy(listener: SyncPolicyListener): () => void {
  policyListeners.add(listener);
  return () => {
    policyListeners.delete(listener);
  };
}

/**
 * Returns true ONLY when the user explicitly enabled optional cloud sync,
 * completed onboarding for a valid UID, and did NOT pause sync.
 */
export function isPharmacySyncEnabled(): boolean {
  const p = getSyncPolicy();
  return Boolean(p.enabled && !p.paused && p.onboardingCompleted && p.linkedUid);
}

/**
 * Strict UID-bound check: returns true ONLY when sync is enabled, unpaused,
 * onboarded, AND `uid` strictly matches the linked Google account UID.
 */
export function isPharmacySyncActiveForUid(uid?: string | null): boolean {
  if (!uid || !VALID_SCOPE_UID_RE.test(uid)) return false;
  const p = getSyncPolicy();
  return Boolean(p.enabled && !p.paused && p.onboardingCompleted && p.linkedUid === uid);
}

export function activateSyncPolicyForUid(
  uid: string,
  email: string | null,
  choice: SyncOnboardingChoice
): DeviceSyncPolicy {
  if (!uid || !VALID_SCOPE_UID_RE.test(uid)) {
    throw new Error('معرّف حساب Google غير صالح لتفعيل المزامنة.');
  }
  const current = getSyncPolicy();
  return saveSyncPolicy({
    ...current,
    enabled: true,
    paused: false,
    onboardingCompleted: true,
    linkedUid: uid,
    linkedEmail: email || null,
    linkedAt: new Date().toISOString(),
    lastChoice: choice,
  });
}

export function pauseSyncPolicy(): DeviceSyncPolicy {
  const current = getSyncPolicy();
  return saveSyncPolicy({
    ...current,
    paused: true,
  });
}

export function resumeSyncPolicyForUid(uid: string): DeviceSyncPolicy {
  const current = getSyncPolicy();
  if (!current.linkedUid || current.linkedUid !== uid || !current.onboardingCompleted) {
    throw new Error('هذا الجهاز غير مرتبط بهذا الحساب. يرجى إكمال خطوة تفعيل المزامنة أولاً.');
  }
  return saveSyncPolicy({
    ...current,
    enabled: true,
    paused: false,
  });
}

/**
 * Disconnects this device from cloud sync while strictly preserving ALL local
 * IndexedDB/localStorage data and ALL remote Firestore data.
 */
export function disconnectSyncDevice(): DeviceSyncPolicy {
  const identity = getOrCreateDeviceIdentity();
  return saveSyncPolicy({
    enabled: false,
    paused: false,
    onboardingCompleted: false,
    linkedUid: null,
    linkedEmail: null,
    linkedAt: null,
    lastChoice: null,
    deviceId: identity.deviceId,
    deviceLabel: identity.deviceLabel,
  });
}

/**
 * Backwards-compatible default constant (always `false` because new devices
 * start in strictly independent local-only mode until the user explicitly opts in).
 * Use `isPharmacySyncEnabled()` / `isPharmacySyncActiveForUid(uid)` for runtime checks.
 */
export const PHARMACY_CLOUD_SYNC_ENABLED = false;

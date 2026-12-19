import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  sendEmailVerification,
  setPersistence,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { isPharmacySyncEnabled } from '../services/syncPolicy';

export const TARGET_SYNC_EMAIL = '455hopp554@gmail.com';
export const VALID_UID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export const FIRESTORE_QUOTA_UPGRADE_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;
export const FIRESTORE_PRICING_URL = 'https://firebase.google.com/pricing#cloud-firestore';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

if (typeof window !== 'undefined') {
  void setPersistence(auth, browserLocalPersistence).catch(() => {
    // Fallback to default memory/session persistence if browser blocks IndexedDB storage for auth
  });
}

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account',
});

/**
 * Heuristic check for environments where popup OAuth frequently fails or gets blocked
 * (standalone installed PWA, iOS/Android in-app WebViews).
 */
export function shouldPreferRedirectAuth(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isInAppWebView =
    /\b(FBAN|FBAV|Instagram|Line|Twitter|WhatsApp|Snapchat|wv)\b/i.test(ua);
  const isStandalone = Boolean(
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
      (navigator as unknown as { standalone?: boolean }).standalone
  );
  return isInAppWebView || isStandalone;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  code?: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

export interface ParsedSyncErrorDetails {
  code: string | null;
  path: string | null;
  operationType: string | null;
  rawMessage: string;
  arabicMessage: string;
}

export function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  const errObj = error as { message?: string; code?: string } | null;
  const user = auth.currentUser;
  return {
    error: errObj?.message || (error instanceof Error ? error.message : String(error)),
    code: errObj?.code,
    operationType,
    path,
    authInfo: {
      userId: user?.uid,
      email: user?.email,
      emailVerified: user?.emailVerified,
      isAnonymous: user?.isAnonymous,
      tenantId: user?.tenantId,
      providerInfo:
        user?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
  };
}

export function isQuotaError(error: unknown): boolean {
  const errObj = error as { code?: string; message?: string } | null;
  const code = String(errObj?.code || '').toLowerCase();
  const msg = String(errObj?.message || (error instanceof Error ? error.message : error || '')).toLowerCase();
  return (
    code.includes('resource-exhausted') ||
    msg.includes('resource-exhausted') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('quota exceeded')
  );
}

export function getNextPacificMidnightMs(nowMs = Date.now()): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(new Date(nowMs));
    const getNum = (type: string) => Number(parts.find((p) => p.type === type)?.value || '0');
    const hour = getNum('hour') % 24;
    const minute = getNum('minute');
    const second = getNum('second');
    const elapsedTodayMs = ((hour * 60 + minute) * 60 + second) * 1000;
    const remainingMs = Math.max(60_000, 24 * 60 * 60 * 1000 - elapsedTodayMs);
    return nowMs + remainingMs;
  } catch {
    return nowMs + 60 * 60 * 1000;
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  if (isQuotaError(error)) {
    console.warn('Firestore Quota Notice:', JSON.stringify(errInfo));
  } else {
    console.error('Firestore Error:', JSON.stringify(errInfo));
  }
  return errInfo;
}

export function extractSyncErrorDetails(
  error: unknown,
  context?: { operationType?: OperationType | string; path?: string | null }
): ParsedSyncErrorDetails {
  const errObj = error as {
    code?: string;
    message?: string;
    path?: string | null;
    operationType?: string | null;
  } | null;

  let code = errObj?.code ? String(errObj.code) : null;
  let path = context?.path ?? errObj?.path ?? null;
  let operationType = context?.operationType ? String(context.operationType) : errObj?.operationType ?? null;
  let rawMessage = errObj?.message || (error instanceof Error ? error.message : String(error || ''));

  // Support structured JSON error strings from FirestoreErrorInfo
  if (rawMessage.startsWith('{') && rawMessage.endsWith('}')) {
    try {
      const parsed = JSON.parse(rawMessage) as Partial<FirestoreErrorInfo>;
      if (parsed.error) rawMessage = parsed.error;
      if (parsed.code && !code) code = parsed.code;
      if (parsed.path && !path) path = parsed.path;
      if (parsed.operationType && !operationType) operationType = parsed.operationType;
    } catch {
      // keep raw message
    }
  }

  const lowerMsg = rawMessage.toLowerCase();

  if (!code) {
    if (lowerMsg.includes('missing or insufficient permissions') || lowerMsg.includes('permission-denied')) {
      code = 'permission-denied';
    } else if (lowerMsg.includes('unauthenticated')) {
      code = 'unauthenticated';
    } else if (lowerMsg.includes('failed-precondition') || lowerMsg.includes('requires an index')) {
      code = 'failed-precondition';
    } else if (lowerMsg.includes('resource-exhausted') || lowerMsg.includes('quota')) {
      code = 'resource-exhausted';
    } else if (lowerMsg.includes('unavailable') || lowerMsg.includes('client is offline')) {
      code = 'unavailable';
    }
  }

  const normalizedCode = (code || '').toLowerCase();
  const pathSuffix = path ? ` | المسار: ${path}` : '';
  const opSuffix = operationType ? ` | العملية: ${operationType}` : '';
  const codeBadge = code ? `[${code}]` : '';

  let arabicMessage: string;
  if (normalizedCode.includes('permission-denied') || lowerMsg.includes('missing or insufficient permissions')) {
    const user = auth.currentUser;
    if (!user) {
      arabicMessage = `تم رفض الصلاحية في السحابة ${codeBadge}: لا توجد جلسة مستخدم نشطة.${pathSuffix}`;
    } else if (!user.emailVerified) {
      arabicMessage = `تم رفض الصلاحية في السحابة ${codeBadge}: البريد الإلكتروني (${user.email || 'الحالي'}) غير موثق بعد.${pathSuffix}`;
    } else {
      arabicMessage = `تم رفض الصلاحية في السحابة ${codeBadge}${opSuffix}${pathSuffix}. تأكد من مطابقة المسار والاستعلام لصلاحيات UID الخاص بك.`;
    }
  } else if (normalizedCode.includes('unauthenticated')) {
    arabicMessage = `انتهت جلسة المصادقة ${codeBadge}. يرجى إعادة تسجيل الدخول بحساب Google.${pathSuffix}`;
  } else if (normalizedCode.includes('failed-precondition')) {
    arabicMessage = `شرط مسبق غير مكتمل في قاعدة البيانات ${codeBadge}: ${rawMessage}${pathSuffix}`;
  } else if (normalizedCode.includes('resource-exhausted') || lowerMsg.includes('quota')) {
    arabicMessage = `تم بلوغ الحد اليومي المجاني لعمليات القراءة في Firestore (Enterprise Free Tier) ${codeBadge}. يتم تصفير الحصة تلقائياً غداً عند منتصف الليل بتوقيت المحيط الهادئ (Pacific Time)، وتم إيقاف المحاولات التلقائية مؤقتاً مع حفظ جميع بياناتك محلياً بأمان.`;
  } else if (normalizedCode.includes('unavailable') || lowerMsg.includes('client is offline') || lowerMsg.includes('network')) {
    arabicMessage = `تعذر الوصول إلى الخادم السحابي حالياً ${codeBadge} بسبب ضعف أو انقطاع الإنترنت. ستتم المزامنة تلقائياً عند استقرار الاتصال.`;
  } else if (normalizedCode.includes('popup-blocked')) {
    arabicMessage = `قام المتصفح بحظر نافذة تسجيل الدخول المنبثقة ${codeBadge}. اسمح بالنوافذ المنبثقة لهذا الموقع أو استخدم خيار «تسجيل الدخول عبر إعادة التوجيه» أدناه.`;
  } else if (normalizedCode.includes('popup-closed-by-user') || normalizedCode.includes('cancelled-popup-request')) {
    arabicMessage = `تم إغلاق نافذة تسجيل الدخول قبل إتمام المصادقة ${codeBadge}. يمكنك الضغط مرة أخرى لإكمال الدخول.`;
  } else if (normalizedCode.includes('unauthorized-domain')) {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    arabicMessage = `نطاق الموقع الحالي${host ? ` (${host})` : ''} غير مضاف بعد ضمن النطاقات المصرح بها (Authorized Domains) في Firebase Console ${codeBadge}. يجب إضافته يدوياً في إعدادات Authentication > Settings > Authorized domains.`;
  } else if (normalizedCode.includes('operation-not-allowed')) {
    arabicMessage = `تسجيل الدخول عبر Google غير مفعّل بعد في Firebase Authentication ${codeBadge}. يرجى تفعيله من Firebase Console > Authentication > Sign-in method > Google.`;
  } else if (normalizedCode.includes('network-request-failed')) {
    arabicMessage = `فشل الاتصال بالشبكة أثناء تسجيل الدخول بحساب Google ${codeBadge}. تأكد من اتصال الإنترنت ثم أعد المحاولة.`;
  } else if (normalizedCode.includes('operation-not-supported-in-this-environment')) {
    arabicMessage = `المتصفح الحالي أو وضع التخزين المقيد لا يدعم نوافذ تسجيل الدخول المنبثقة ${codeBadge}. سيتم التحويل إلى طريقة إعادة التوجيه أو جرّب فتح التطبيق في متصفح حديث.`;
  } else if (
    normalizedCode.includes('invalid-api-key') ||
    normalizedCode.includes('app-not-authorized') ||
    normalizedCode.includes('configuration-not-found') ||
    normalizedCode.includes('invalid-oauth-client-id') ||
    normalizedCode.includes('internal-error')
  ) {
    arabicMessage = `تعذر إتمام مصادقة Google بسبب إعدادات Firebase OAuth ${codeBadge}. تأكد من صحة إعدادات المشروع وتفعيل Google Provider والنطاقات المصرح بها.`;
  } else if (normalizedCode.includes('too-many-requests')) {
    arabicMessage = `تم إرسال عدة طلبات خلال وقت قصير ${codeBadge}. انتظر دقيقة واحدة ثم أعد المحاولة.`;
  } else {
    arabicMessage = rawMessage
      ? `تعذر إتمام العملية ${codeBadge}: ${rawMessage}${pathSuffix}`
      : `حدث خطأ غير متوقع أثناء المصادقة أو المزامنة ${codeBadge}.`;
  }

  return {
    code,
    path,
    operationType,
    rawMessage,
    arabicMessage,
  };
}

export function formatSyncErrorArabic(
  error: unknown,
  context?: { operationType?: OperationType | string; path?: string | null }
): string {
  return extractSyncErrorDetails(error, context).arabicMessage;
}

export async function reloadAndRefreshAuthUser(user: User | null): Promise<{
  user: User | null;
  uid: string | null;
  isValidUid: boolean;
  email: string | null;
  emailVerified: boolean;
  tokenEmailVerified: boolean;
  matchesApprovedEmail: boolean;
}> {
  if (!user) {
    return {
      user: null,
      uid: null,
      isValidUid: false,
      email: null,
      emailVerified: false,
      tokenEmailVerified: false,
      matchesApprovedEmail: false,
    };
  }

  let tokenEmailVerified = Boolean(user.emailVerified);
  try {
    await user.reload();
    const tokenResult = await user.getIdTokenResult(true);
    tokenEmailVerified = Boolean(tokenResult.claims?.email_verified ?? user.emailVerified);
  } catch {
    // Offline or transient auth refresh error; keep existing cached values
  }

  const uid = user.uid || null;
  const email = user.email || null;
  const emailVerified = Boolean(user.emailVerified && tokenEmailVerified);

  return {
    user,
    uid,
    isValidUid: Boolean(uid && VALID_UID_REGEX.test(uid)),
    email,
    emailVerified,
    tokenEmailVerified,
    matchesApprovedEmail: Boolean(email && email.toLowerCase() === TARGET_SYNC_EMAIL.toLowerCase()),
  };
}

export async function resendVerificationEmailForCurrentUser(): Promise<{
  sent: boolean;
  email: string | null;
  alreadyVerified?: boolean;
  error?: string;
}> {
  const user = auth.currentUser;
  if (!user) {
    return { sent: false, email: null, error: 'لا يوجد حساب مسجل حالياً لإرسال رسالة التوثيق إليه.' };
  }
  try {
    await user.reload();
    if (user.emailVerified) {
      await user.getIdToken(true);
      return { sent: false, email: user.email, alreadyVerified: true };
    }
    await sendEmailVerification(user);
    return { sent: true, email: user.email };
  } catch (err) {
    const details = extractSyncErrorDetails(err, { operationType: 'auth.sendEmailVerification' });
    return { sent: false, email: user.email, error: details.arabicMessage };
  }
}

let connectionCheckRan = false;

export async function testFirestoreConnection(): Promise<boolean> {
  if (!isPharmacySyncEnabled()) {
    return false;
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return false;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    connectionCheckRan = true;
    return true;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    const code = (error as { code?: string } | null)?.code || '';
    if (msg.includes('the client is offline') || code === 'unavailable') {
      if (!connectionCheckRan) {
        console.error('Please check your Firebase configuration.', msg);
      }
      connectionCheckRan = true;
      return false;
    }
    // When signed out, test/connection returns permission-denied by security rules — that confirms live server reachability!
    connectionCheckRan = true;
    return true;
  }
}

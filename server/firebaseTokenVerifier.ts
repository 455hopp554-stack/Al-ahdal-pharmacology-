import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface VerifiedFirebaseToken {
  uid: string;
  email: string | null;
  emailVerified: boolean;
}

const VALID_UID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedProjectId: string | null = null;
let cachedCerts: { map: Record<string, string>; expiresAt: number } | null = null;

function getFirebaseProjectId(): string {
  if (cachedProjectId) return cachedProjectId;
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: unknown };
    if (typeof parsed.projectId === 'string' && parsed.projectId.trim()) {
      cachedProjectId = parsed.projectId.trim();
      return cachedProjectId;
    }
  } catch {
    // fallback to env var
  }
  const envId = (process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || '').trim();
  if (envId) {
    cachedProjectId = envId;
    return cachedProjectId;
  }
  throw new Error('Firebase projectId is not configured on the server.');
}

function base64UrlToBuffer(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const m = cacheControl.match(/max-age=(\d+)/i);
  const val = m ? Number(m[1]) : 3600;
  return Number.isFinite(val) && val > 60 ? Math.min(val, 86400) : 3600;
}

async function fetchGoogleCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && cachedCerts.expiresAt > now) {
    return cachedCerts.map;
  }
  const res = await fetch(GOOGLE_CERTS_URL, {
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public certificates (${res.status})`);
  }
  const data = (await res.json()) as Record<string, string>;
  const maxAge = parseMaxAgeSeconds(res.headers.get('cache-control'));
  cachedCerts = {
    map: data,
    expiresAt: now + maxAge * 1000,
  };
  return data;
}

export interface VerifyTokenOptions {
  /** Override projectId for automated unit tests */
  expectedProjectId?: string;
  /** Override certs map for offline automated unit tests */
  certsOverride?: Record<string, string>;
  /** Override current unix time (seconds) for deterministic testing */
  nowSeconds?: number;
}

/**
 * Cryptographically verifies a Firebase Auth ID Token (RS256) without requiring
 * IAM privileges or trusting any client-supplied UID.
 */
export async function verifyFirebaseIdToken(
  idToken: string,
  options?: VerifyTokenOptions
): Promise<VerifiedFirebaseToken> {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Missing Firebase ID token.');
  }
  const parts = idToken.trim().split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token.');
  }
  const [headerB64, payloadB64, sigB64] = parts;

  let header: { alg?: unknown; kid?: unknown };
  let payload: {
    aud?: unknown;
    iss?: unknown;
    sub?: unknown;
    exp?: unknown;
    iat?: unknown;
    email?: unknown;
    email_verified?: unknown;
  };
  try {
    header = JSON.parse(base64UrlToBuffer(headerB64).toString('utf8'));
    payload = JSON.parse(base64UrlToBuffer(payloadB64).toString('utf8'));
  } catch {
    throw new Error('Invalid token JSON encoding.');
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Unsupported token signing algorithm or missing key ID.');
  }

  const projectId = options?.expectedProjectId || getFirebaseProjectId();
  const certs = options?.certsOverride || (await fetchGoogleCerts());
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Unknown signing certificate ID.');
  }

  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const signature = base64UrlToBuffer(sigB64);
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(signingInput);
  verifier.end();
  if (!verifier.verify(certPem, signature)) {
    throw new Error('Invalid Firebase ID token signature.');
  }

  const nowSec = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  if (payload.aud !== projectId) {
    throw new Error('Invalid token audience.');
  }
  if (payload.iss !== expectedIssuer) {
    throw new Error('Invalid token issuer.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Firebase ID token has expired.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 60) {
    throw new Error('Firebase ID token issued-at time is invalid.');
  }
  if (typeof payload.sub !== 'string' || !VALID_UID_RE.test(payload.sub)) {
    throw new Error('Invalid token subject UID.');
  }
  const emailVerified = payload.email_verified === true;
  if (!emailVerified) {
    throw new Error('Email address must be verified.');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : null,
    emailVerified,
  };
}

export function extractBearerToken(authHeader?: string | null): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  return token || null;
}

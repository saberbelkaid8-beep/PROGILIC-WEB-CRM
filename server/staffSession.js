/**
 * PROGILIC CRM v3 — Authoritative Server/Edge Staff Session, Password Verification & Rate Limiting
 *
 * Uses Web Crypto API (`crypto.subtle` + `crypto.getRandomValues`) so it executes identically
 * in Node.js >= 20 and Cloudflare Pages Functions (Workers runtime).
 */

import { base64UrlDecode, base64UrlEncode, cleanEnvSecret } from './webpushEdge.js';
import { hashPassword as hashLegacyCompatPassword } from '../src/utils/crypto.js';

const DEFAULT_SESSION_TTL_SEC = 12 * 60 * 60; // 12 hours
let ephemeralDevSecretBytes = null;

function constantTimeEqualStrings(a, b) {
  const s1 = String(a || '');
  const s2 = String(b || '');
  const len = Math.max(s1.length, s2.length);
  let diff = s1.length ^ s2.length;
  for (let i = 0; i < len; i++) {
    const c1 = i < s1.length ? s1.charCodeAt(i) : 0;
    const c2 = i < s2.length ? s2.charCodeAt(i) : 0;
    diff |= c1 ^ c2;
  }
  return diff === 0;
}

export async function sha256HexUtf8(input) {
  const bytes = new TextEncoder().encode(String(input || ''));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  let hex = '';
  for (let i = 0; i < digest.length; i++) {
    hex += digest[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Verifies plaintext staff password against Firestore stored `passwordHash` & `passwordSalt`.
 * Accepts both standard Web Crypto SHA-256(`salt:pwd`) and existing client `src/utils/crypto.js`
 * salted digests in constant time, and NEVER accepts hardcoded bypasses when a hash exists.
 */
export async function verifyStaffPasswordAgainstDoc(employeeDoc, plaintextPassword) {
  const pwd = typeof plaintextPassword === 'string' ? plaintextPassword.trim() : '';
  if (!employeeDoc || typeof employeeDoc !== 'object' || !pwd) {
    return { valid: false, needsUpgrade: false };
  }

  if (employeeDoc.passwordHash && employeeDoc.passwordSalt) {
    const storedHash = String(employeeDoc.passwordHash);
    const storedSalt = String(employeeDoc.passwordSalt);
    const computedStd = await sha256HexUtf8(`${storedSalt}:${pwd}`);
    if (constantTimeEqualStrings(computedStd, storedHash)) {
      return { valid: true, needsUpgrade: false };
    }
    try {
      const legacy = hashLegacyCompatPassword(pwd, storedSalt);
      if (legacy?.hash && constantTimeEqualStrings(legacy.hash, storedHash)) {
        return { valid: true, needsUpgrade: false };
      }
    } catch (_) {}
    return { valid: false, needsUpgrade: false };
  }

  // Legacy plaintext compatibility only if migration hasn't occurred yet
  if (typeof employeeDoc.password === 'string' && employeeDoc.password.length > 0) {
    return {
      valid: constantTimeEqualStrings(pwd, employeeDoc.password),
      needsUpgrade: true
    };
  }

  return { valid: false, needsUpgrade: false };
}

export async function hashStaffPasswordEdge(plaintextPassword) {
  const pwd = typeof plaintextPassword === 'string' ? plaintextPassword.trim() : '';
  if (!pwd) throw new Error('Password must be non-empty');
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  let salt = '';
  for (let i = 0; i < saltBytes.length; i++) {
    salt += saltBytes[i].toString(16).padStart(2, '0');
  }
  const hash = await sha256HexUtf8(`${salt}:${pwd}`);
  return { hash, salt };
}

/**
 * Resolves the HMAC-SHA256 key bytes for signing/verifying `X-Staff-Session`.
 * Priority:
 *  1) Explicit `STAFF_SESSION_SECRET` env var (recommended in Cloudflare/Node production)
 *  2) Domain-separated SHA-256 derivation of `VAPID_PRIVATE_KEY`
 *  3) In non-production dev only: per-process CSPRNG ephemeral key (never hardcoded)
 *  4) In production without either secret: fails closed with `MISSING_STAFF_SESSION_SECRET`
 */
export async function resolveStaffSigningKeyBytes(env = {}, options = {}) {
  const explicit = cleanEnvSecret(env?.STAFF_SESSION_SECRET || '', 'STAFF_SESSION_SECRET');
  if (explicit && explicit.length >= 16) {
    return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`progilic-staff-session-v1:${explicit}`)));
  }

  const vapidPriv = cleanEnvSecret(env?.VAPID_PRIVATE_KEY || '', 'VAPID_PRIVATE_KEY');
  if (vapidPriv && vapidPriv.length >= 16) {
    return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`progilic-staff-vapid-kdf-v1:${vapidPriv}`)));
  }

  if (options.requireSecretInProd) {
    const err = new Error('MISSING_STAFF_SESSION_SECRET');
    err.status = 503;
    throw err;
  }

  if (!ephemeralDevSecretBytes) {
    ephemeralDevSecretBytes = crypto.getRandomValues(new Uint8Array(32));
  }
  return ephemeralDevSecretBytes;
}

export async function signStaffSessionToken({ uid, staffId, role = 'employee', sessionVersion = 0, sv, ttlSec = DEFAULT_SESSION_TTL_SEC }, env = {}, options = {}) {
  if (!uid || !staffId) {
    throw new Error('uid and staffId are required to issue staff session token');
  }
  const keyBytes = await resolveStaffSigningKeyBytes(env, options);
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);

  const nowSec = Math.floor(Date.now() / 1000);
  const rand = crypto.getRandomValues(new Uint8Array(12));
  const rawSv = sv !== undefined ? sv : sessionVersion;
  const resolvedSv = Number.isFinite(Number(rawSv)) ? Math.max(0, Math.floor(Number(rawSv))) : 0;
  const payload = {
    v: 1,
    uid: String(uid),
    staffId: String(staffId),
    role: String(role || 'employee'),
    sv: resolvedSv,
    iat: nowSec,
    exp: nowSec + Math.max(60, Number(ttlSec) || DEFAULT_SESSION_TTL_SEC),
    jti: base64UrlEncode(rand)
  };

  const encodedPayload = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(encodedPayload));
  const encodedSig = base64UrlEncode(new Uint8Array(sigBuf));
  return `${encodedPayload}.${encodedSig}`;
}

export async function verifyStaffSessionToken(token, expectedUid, env = {}, options = {}) {
  if (!token || typeof token !== 'string') {
    throw new Error('Missing X-Staff-Session token');
  }
  const parts = token.trim().split('.');
  if (parts.length !== 2) {
    throw new Error('Malformed X-Staff-Session token');
  }
  const [encodedPayload, encodedSig] = parts;
  const keyBytes = await resolveStaffSigningKeyBytes(env, options);
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);

  let sigBytes;
  let payload;
  try {
    sigBytes = base64UrlDecode(encodedSig);
    payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(encodedPayload)));
  } catch {
    throw new Error('Malformed X-Staff-Session token encoding');
  }

  const validSig = await crypto.subtle.verify('HMAC', key, sigBytes, new TextEncoder().encode(encodedPayload));
  if (!validSig) {
    throw new Error('Invalid X-Staff-Session signature');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload || payload.v !== 1 || !payload.uid || !payload.staffId) {
    throw new Error('Invalid X-Staff-Session claims');
  }
  if (expectedUid && String(payload.uid) !== String(expectedUid)) {
    throw new Error('X-Staff-Session tenant mismatch');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Expired X-Staff-Session token');
  }
  const sv = Number.isFinite(Number(payload.sv)) ? Math.max(0, Math.floor(Number(payload.sv))) : 0;
  return {
    uid: String(payload.uid),
    staffId: String(payload.staffId),
    role: String(payload.role || 'employee'),
    sv,
    iat: payload.iat,
    exp: payload.exp
  };
}

function buildDeviceAttestationMessage({ uid = '', id = '', deviceId = '', staffId = '', active = false, removed = false, endpoint = '' }) {
  return [
    'progilic-device-v1',
    String(uid || '').trim(),
    String(deviceId || id || '').trim(),
    String(staffId || '').trim(),
    Boolean(active) ? '1' : '0',
    Boolean(removed) ? '1' : '0',
    String(endpoint || '').trim().slice(0, 1000)
  ].join('|');
}

async function hmacSha256Hex(keyBytes, message) {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(String(message || '')));
  const bytes = new Uint8Array(sigBuf);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Signs a deterministic 64-hex HMAC-SHA256 attestation binding a pushDevice record
 * to its tenant uid, deviceId, staffId, active/removed flags, and push endpoint.
 */
export async function signDeviceAttestation(deviceFields, env = {}, options = {}) {
  const keyBytes = await resolveStaffSigningKeyBytes(env, options);
  const message = buildDeviceAttestationMessage(deviceFields || {});
  return await hmacSha256Hex(keyBytes, message);
}

/**
 * Verifies a stored pushDevice `deviceAttestation` in constant time.
 */
export async function verifyDeviceAttestation(deviceDoc, expectedUid, env = {}, options = {}) {
  if (!deviceDoc || typeof deviceDoc !== 'object') return false;
  const actual = typeof deviceDoc.deviceAttestation === 'string' ? deviceDoc.deviceAttestation.trim().toLowerCase() : '';
  if (!/^[a-f0-9]{64}$/.test(actual)) return false;

  const expected = await signDeviceAttestation({
    uid: expectedUid || deviceDoc.uid || '',
    deviceId: deviceDoc.id || deviceDoc.deviceId || '',
    staffId: deviceDoc.staffId || '',
    active: Boolean(deviceDoc.active),
    removed: Boolean(deviceDoc.removed),
    endpoint: deviceDoc.endpoint || deviceDoc.subscription?.endpoint || ''
  }, env, options);

  return constantTimeEqualStrings(actual, expected);
}

/**
 * Removes credential hash fields before returning any staff object over HTTP or logs.
 */
export function sanitizeStaffForPublicResponse(emp) {
  if (!emp || typeof emp !== 'object') return null;
  const { passwordHash, passwordSalt, password, pwd, ...safe } = emp;
  void passwordHash;
  void passwordSalt;
  void password;
  void pwd;
  return safe;
}

const rateBuckets = new Map();
const MAX_RATE_BUCKETS = 5000;

export function checkRateLimit(bucketKey, maxRequests = 60, windowMs = 60_000) {
  const now = Date.now();
  const key = String(bucketKey || 'anon');
  let entry = rateBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    if (rateBuckets.size >= MAX_RATE_BUCKETS) {
      const oldestKey = rateBuckets.keys().next().value;
      if (oldestKey !== undefined) rateBuckets.delete(oldestKey);
    }
    entry = { count: 0, resetAt: now + windowMs };
    rateBuckets.set(key, entry);
  }
  entry.count += 1;
  if (entry.count > maxRequests) {
    const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    return { allowed: false, remaining: 0, retryAfterSec };
  }
  return { allowed: true, remaining: Math.max(0, maxRequests - entry.count), retryAfterSec: 0 };
}

export function clearRateLimitBucketsForTests() {
  rateBuckets.clear();
}

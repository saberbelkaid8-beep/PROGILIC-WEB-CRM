/**
 * PROGILIC CRM v3 — Pure Web Crypto Web Push (RFC 8291 aes128gcm + RFC 8292 VAPID ES256)
 * & Firebase ID Token Verifier (RS256 via Google Public JWK) for Cloudflare Pages Functions.
 */

const GOOGLE_JWK_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const TEXT_ENCODER = new TextEncoder();

let cachedJwks = null;
let cachedJwksExpiresAt = 0;

export function base64UrlEncode(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlDecode(str) {
  const normalized = String(str || '').trim().replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  const padded = pad ? normalized + '='.repeat(4 - pad) : normalized;
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function concatBytes(...arrays) {
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

export function cleanEnvSecret(raw, keyName) {
  let v = String(raw || '').replace(/[\r\n]+/g, '').trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    v = v.slice(1, -1).trim();
  }
  if (keyName) {
    const prefixRe = new RegExp(`^${keyName}\\s*=\\s*`, 'i');
    v = v.replace(prefixRe, '').trim();
  }
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    v = v.slice(1, -1).trim();
  }
  return v.trim();
}

export function normalizeVapidSubject(raw) {
  let sub = cleanEnvSecret(raw, 'VAPID_SUBJECT');
  sub = sub.replace(/^(mailto:)\s+/i, '$1').trim();
  if (!sub) return 'mailto:progilicservice@gmail.com';
  if (!sub.startsWith('mailto:') && !sub.startsWith('https://')) {
    if (sub.includes('@')) return `mailto:${sub}`;
    return 'mailto:progilicservice@gmail.com';
  }
  return sub;
}

async function fetchGoogleJwks(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedJwks && now < cachedJwksExpiresAt) {
    return cachedJwks;
  }
  const resp = await fetch(GOOGLE_JWK_URL);
  if (!resp.ok) {
    throw new Error(`Failed fetching Firebase JWKs (${resp.status})`);
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
  const data = await resp.json();
  cachedJwks = Array.isArray(data?.keys) ? data.keys : [];
  cachedJwksExpiresAt = now + maxAgeSec * 1000;
  return cachedJwks;
}

export async function verifyFirebaseIdTokenEdge(idToken, projectId) {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Missing Firebase ID token');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT token');
  }

  const [encodedHeader, encodedPayload, encodedSig] = parts;
  const header = JSON.parse(new TextDecoder().decode(base64UrlDecode(encodedHeader)));
  const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(encodedPayload)));

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token signing algorithm');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) {
    throw new Error('Token audience mismatch');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Token issuer mismatch');
  }
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
    throw new Error('Invalid token subject');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Expired Firebase ID token');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Invalid token issued-at time');
  }

  let keys = await fetchGoogleJwks(false);
  let jwk = keys.find((k) => k && k.kid === header.kid);
  if (!jwk) {
    keys = await fetchGoogleJwks(true);
    jwk = keys.find((k) => k && k.kid === header.kid);
  }
  if (!jwk) {
    throw new Error('Matching signing JWK not found');
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const sigBytes = base64UrlDecode(encodedSig);
  const signedInput = TEXT_ENCODER.encode(`${encodedHeader}.${encodedPayload}`);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, sigBytes, signedInput);
  if (!ok) {
    throw new Error('Invalid Firebase ID token signature');
  }

  return {
    uid: payload.sub,
    email: payload.email || '',
    emailVerified: Boolean(payload.email_verified)
  };
}

export async function createVapidJwt({ endpoint, subject, publicKey, privateKey, expirationSeconds = 12 * 3600 }) {
  const pubBytes = base64UrlDecode(publicKey);
  const privBytes = base64UrlDecode(privateKey);
  if (pubBytes.length !== 65 || pubBytes[0] !== 0x04 || privBytes.length !== 32) {
    throw new Error('Invalid VAPID P-256 key format');
  }

  const jwk = {
    kty: 'EC',
    crv: 'P-256',
    x: base64UrlEncode(pubBytes.slice(1, 33)),
    y: base64UrlEncode(pubBytes.slice(33, 65)),
    d: base64UrlEncode(privBytes)
  };

  const signingKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );

  const aud = new URL(endpoint).origin;
  const exp = Math.floor(Date.now() / 1000) + Math.min(86400, Math.max(60, Number(expirationSeconds)));

  const headerB64 = base64UrlEncode(TEXT_ENCODER.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payloadB64 = base64UrlEncode(TEXT_ENCODER.encode(JSON.stringify({ aud, exp, sub: subject })));
  const unsigned = `${headerB64}.${payloadB64}`;

  const sigBuffer = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    signingKey,
    TEXT_ENCODER.encode(unsigned)
  );

  return `${unsigned}.${base64UrlEncode(new Uint8Array(sigBuffer))}`;
}

async function hmacSha256(keyBytes, dataBytes) {
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, dataBytes);
  return new Uint8Array(sig);
}

async function hkdfExpand(prkBytes, infoBytes, length) {
  // RFC 5869 single-block HKDF-Expand (length <= 32)
  const t1 = await hmacSha256(prkBytes, concatBytes(infoBytes, new Uint8Array([0x01])));
  return t1.slice(0, length);
}

/**
 * Encrypts a push payload using RFC 8291 (aes128gcm) content encoding.
 */
export async function encryptWebPushPayload(subscription, payloadString) {
  const uaPubBytes = base64UrlDecode(subscription.keys.p256dh);
  const authSecret = base64UrlDecode(subscription.keys.auth);

  if (uaPubBytes.length !== 65 || uaPubBytes[0] !== 0x04) {
    throw new Error('Invalid subscriber p256dh key');
  }
  if (authSecret.length !== 16) {
    throw new Error('Invalid subscriber auth secret');
  }

  const uaCryptoKey = await crypto.subtle.importKey(
    'raw',
    uaPubBytes,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const asKeyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  );

  const asPubBytes = new Uint8Array(await crypto.subtle.exportKey('raw', asKeyPair.publicKey));
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaCryptoKey }, asKeyPair.privateKey, 256)
  );

  const salt = crypto.getRandomValues(new Uint8Array(16));

  // RFC 8291 Section 3.3 Key Derivation
  const prkKey = await hmacSha256(authSecret, sharedSecret);
  const keyInfo = concatBytes(
    TEXT_ENCODER.encode('WebPush: info\0'),
    uaPubBytes,
    asPubBytes
  );
  const ikm = await hkdfExpand(prkKey, keyInfo, 32);

  const prk = await hmacSha256(salt, ikm);
  const cek = await hkdfExpand(prk, TEXT_ENCODER.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdfExpand(prk, TEXT_ENCODER.encode('Content-Encoding: nonce\0'), 12);

  // RFC 8188 record delimiter (0x02 = final record)
  const plainBytes = TEXT_ENCODER.encode(String(payloadString || ''));
  const paddedPlaintext = concatBytes(plainBytes, new Uint8Array([0x02]));

  const aesKey = await crypto.subtle.importKey(
    'raw',
    cek,
    { name: 'AES-GCM' },
    false,
    ['encrypt']
  );
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, paddedPlaintext)
  );

  // Header: salt(16) || rs(4 bytes BE = 4096) || idlen(1 byte = 65) || keyid(65)
  const header = new Uint8Array(16 + 4 + 1 + 65);
  header.set(salt, 0);
  const view = new DataView(header.buffer);
  view.setUint32(16, 4096, false);
  header[20] = 65;
  header.set(asPubBytes, 21);

  return concatBytes(header, ciphertext);
}

export async function sendWebPushNotificationEdge(subscription, payloadString, vapid, options = {}) {
  const ttl = Number.isFinite(Number(options.TTL)) ? Number(options.TTL) : 86400;
  const urgency = options.urgency || 'normal';
  const body = await encryptWebPushPayload(subscription, payloadString);
  const jwt = await createVapidJwt({
    endpoint: subscription.endpoint,
    subject: vapid.subject,
    publicKey: vapid.publicKey,
    privateKey: vapid.privateKey
  });

  const resp = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `vapid t=${jwt}, k=${vapid.publicKey}`,
      TTL: String(ttl),
      Urgency: urgency,
      'Content-Type': 'application/octet-stream',
      'Content-Encoding': 'aes128gcm'
    },
    body
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    const err = new Error(errText || `Push service error ${resp.status}`);
    err.statusCode = resp.status;
    throw err;
  }
  return { statusCode: resp.status };
}

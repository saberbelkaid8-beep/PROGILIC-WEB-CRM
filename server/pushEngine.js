import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as webpush from 'web-push';
import { cleanEnvSecret, normalizeVapidSubject } from './webpushEdge.js';
import { createFirestoreRestClient } from './firestoreRest.js';
import { handlePushApiRequest, runOutboxRecoveryForTenant } from './pushCore.js';

const firebaseAppletConfig = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8')
);

const FIREBASE_PROJECT_ID = firebaseAppletConfig.projectId || 'gen-lang-client-0400245577';
const FIRESTORE_DATABASE_ID = firebaseAppletConfig.firestoreDatabaseId || 'ai-studio-a76fe77b-fa2a-40a8-80e2-11da4bb068c7';
const GOOGLE_CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts = null;
let cachedCertsExpiresAt = 0;
let runtimeDevVapidKeys = null;
let loggedDevVapidNotice = false;
const activeTenantContexts = new Map();
const outboxDirtyTenants = new Set();
const lastCleanOutboxCheckByTenant = new Map();
const IDLE_OUTBOX_RESCAN_MS = 30 * 60_000;
const QUOTA_COOLDOWN_MS = 5 * 60_000;
let schedulerQuotaCooldownUntilMs = 0;

function trackActiveTenantToken(uid, idToken, expSec = 0) {
  if (!uid || !idToken) return;
  const nowSec = Math.floor(Date.now() / 1000);
  const expiresAtMs = (expSec > nowSec ? expSec : nowSec + 3300) * 1000;
  activeTenantContexts.set(String(uid), {
    uid: String(uid),
    idToken: String(idToken),
    expiresAtMs,
    lastSeenAtMs: Date.now()
  });
  if (activeTenantContexts.size > 100) {
    const oldest = activeTenantContexts.keys().next().value;
    if (oldest !== undefined) activeTenantContexts.delete(oldest);
  }
}

function decodeJwtExpSecSafe(token) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return 0;
    const payload = JSON.parse(base64UrlToBuffer(parts[1]).toString('utf8'));
    return Number(payload?.exp || 0);
  } catch {
    return 0;
  }
}

function readLocalDotEnvMap() {
  const envMap = {};
  try {
    const envPath = path.resolve(process.cwd(), '.env');
    if (!fs.existsSync(envPath)) return envMap;
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const k = trimmed.slice(0, eqIdx).trim();
      const v = cleanEnvSecret(trimmed.slice(eqIdx + 1), k);
      if (k && v) envMap[k] = v;
    }
  } catch (_) {}
  return envMap;
}

function getEffectiveSecrets(options = {}) {
  const localEnv = options.ignoreDotEnv ? {} : readLocalDotEnvMap();
  const isProd = process.env.NODE_ENV === 'production';

  const pub = cleanEnvSecret(process.env.VAPID_PUBLIC_KEY || localEnv.VAPID_PUBLIC_KEY || '', 'VAPID_PUBLIC_KEY');
  const priv = cleanEnvSecret(process.env.VAPID_PRIVATE_KEY || localEnv.VAPID_PRIVATE_KEY || '', 'VAPID_PRIVATE_KEY');
  const sub = normalizeVapidSubject(process.env.VAPID_SUBJECT || localEnv.VAPID_SUBJECT || 'mailto:progilicservice@gmail.com');
  const sessionSecret = cleanEnvSecret(process.env.STAFF_SESSION_SECRET || localEnv.STAFF_SESSION_SECRET || '', 'STAFF_SESSION_SECRET');
  const cronSecret = cleanEnvSecret(process.env.CRON_SECRET || localEnv.CRON_SECRET || '', 'CRON_SECRET');

  return { isProd, pub, priv, sub, sessionSecret, cronSecret };
}

function getVapidConfig(options = {}) {
  const { isProd, pub, priv, sub } = getEffectiveSecrets(options);

  if (pub && priv) {
    try {
      webpush.setVapidDetails(sub, pub, priv);
      return {
        publicKey: pub,
        privateKey: priv,
        subject: sub,
        configuredFromEnv: true
      };
    } catch (err) {
      console.warn('[PushEngine] Invalid VAPID config from environment:', err?.message || err);
      if (isProd) return null;
    }
  }

  // Fail closed in production so subscriptions are never minted against ephemeral keys
  if (isProd) {
    return null;
  }

  if (!runtimeDevVapidKeys) {
    runtimeDevVapidKeys = webpush.generateVAPIDKeys();
  }
  if (!loggedDevVapidNotice) {
    loggedDevVapidNotice = true;
    console.warn('[PushEngine] Development mode: VAPID env keys missing; using ephemeral dev keys.');
  }

  webpush.setVapidDetails(sub, runtimeDevVapidKeys.publicKey, runtimeDevVapidKeys.privateKey);
  return {
    publicKey: runtimeDevVapidKeys.publicKey,
    privateKey: runtimeDevVapidKeys.privateKey,
    subject: sub,
    configuredFromEnv: false
  };
}

function base64UrlToBuffer(str) {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  const padded = pad ? normalized + '='.repeat(4 - pad) : normalized;
  return Buffer.from(padded, 'base64');
}

async function fetchGooglePublicCerts() {
  const now = Date.now();
  if (cachedCerts && now < cachedCertsExpiresAt) {
    return cachedCerts;
  }

  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public certificates (${res.status})`);
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
  cachedCerts = await res.json();
  cachedCertsExpiresAt = now + maxAgeSec * 1000;
  return cachedCerts;
}

/**
 * Cryptographically verifies a Firebase Auth ID Token (RS256) against Google's X.509 certificates.
 */
export async function verifyFirebaseIdToken(idToken) {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Missing Firebase ID token');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT token');
  }

  const [encodedHeader, encodedPayload, encodedSig] = parts;
  const header = JSON.parse(base64UrlToBuffer(encodedHeader).toString('utf8'));
  const payload = JSON.parse(base64UrlToBuffer(encodedPayload).toString('utf8'));

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token signing algorithm');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Token audience mismatch');
  }
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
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

  const certs = await fetchGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    cachedCertsExpiresAt = 0;
    const freshCerts = await fetchGooglePublicCerts();
    if (!freshCerts[header.kid]) {
      throw new Error('Matching signing certificate not found');
    }
    return verifySignatureAndReturn(encodedHeader, encodedPayload, encodedSig, freshCerts[header.kid], payload);
  }

  return verifySignatureAndReturn(encodedHeader, encodedPayload, encodedSig, certPem, payload);
}

function verifySignatureAndReturn(encodedHeader, encodedPayload, encodedSig, certPem, payload) {
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${encodedHeader}.${encodedPayload}`);
  verifier.end();

  const signatureBuf = base64UrlToBuffer(encodedSig);
  const valid = verifier.verify(certPem, signatureBuf);
  if (!valid) {
    throw new Error('Invalid Firebase ID token signature');
  }
  return {
    uid: payload.sub,
    email: payload.email || '',
    emailVerified: Boolean(payload.email_verified)
  };
}

function sendJson(res, statusCode, data, extraHeaders = {}) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(extraHeaders || {})) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(data));
}

function readJsonBody(req, maxBytes = 256 * 1024) {
  if (req.body && typeof req.body === 'object') {
    return Promise.resolve(req.body);
  }
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        const err = new Error('Payload too large');
        err.status = 413;
        reject(err);
        req.destroy();
        return;
      }
      raw += chunk;
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (_) {
        const err = new Error('Invalid JSON body');
        err.status = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function resolveClientIp(req) {
  const fwd = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || String(req.socket?.remoteAddress || 'local');
}

/**
 * Attaches hardened `/api/push/*` routes to Vite / Connect / Express middleware stack.
 */
export function attachPushApiMiddlewares(middlewares, options = {}) {
  const firestoreClient = options.firestoreClient || createFirestoreRestClient({
    projectId: FIREBASE_PROJECT_ID,
    databaseId: FIRESTORE_DATABASE_ID
  });
  const sendPushFn = options.sendPushNotification || (async (sub, payload, vapid, opts) => {
    webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
    return await webpush.sendNotification(sub, payload, opts);
  });

  const routes = [
    'vapid-public-key',
    'staff-session',
    'sync-policies',
    'notifications',
    'notifications-state',
    'devices',
    'register',
    'unregister',
    'recover-outbox',
    'dispatch',
    'test'
  ];

  const baseVerifyIdToken = options.verifyIdToken || verifyFirebaseIdToken;
  const wrappedVerifyIdToken = async (token) => {
    const authUser = await baseVerifyIdToken(token);
    if (authUser && authUser.uid) {
      trackActiveTenantToken(authUser.uid, token, decodeJwtExpSecSafe(token));
    }
    return authUser;
  };

  for (const routeName of routes) {
    middlewares.use(`/api/push/${routeName}`, async (req, res) => {
      let body = {};
      if (req.method === 'POST') {
        try {
          body = await readJsonBody(req);
        } catch (err) {
          return sendJson(res, err?.status || 400, { error: err?.message || 'Invalid request body' });
        }
      }

      const baseVerifyForReq = async (token) => {
        const authUser = await wrappedVerifyIdToken(token);
        if (authUser?.uid) reqUid = String(authUser.uid);
        return authUser;
      };
      let reqUid = '';

      const secretOpts = { ignoreDotEnv: Boolean(options.ignoreDotEnv) };
      const { isProd, priv, sessionSecret, cronSecret } = getEffectiveSecrets(secretOpts);
      const result = await handlePushApiRequest({
        route: routeName,
        method: String(req.method || 'GET').toUpperCase(),
        headers: req.headers || {},
        body,
        clientIp: resolveClientIp(req),
        getVapidConfig: options.getVapidConfig || (() => getVapidConfig(secretOpts)),
        verifyIdToken: baseVerifyForReq,
        firestoreClient,
        sendPushNotification: sendPushFn,
        envSecrets: {
          STAFF_SESSION_SECRET: options.staffSessionSecret ?? sessionSecret,
          VAPID_PRIVATE_KEY: options.vapidPrivateKey ?? priv,
          CRON_SECRET: options.cronSecret ?? cronSecret
        },
        requireSecretInProd: options.requireSecretInProd ?? isProd,
        retryDelayMs: options.retryDelayMs ?? 150
      });

      if (result.status === 429 && result.body?.code === 'FIRESTORE_QUOTA_EXCEEDED') {
        schedulerQuotaCooldownUntilMs = Date.now() + QUOTA_COOLDOWN_MS;
      } else if (reqUid && routeName === 'dispatch') {
        const outboxSt = String(result.body?.outboxStatus || '');
        if (outboxSt === 'partial' || outboxSt === 'failed' || result.status >= 500) {
          outboxDirtyTenants.add(reqUid);
          lastCleanOutboxCheckByTenant.delete(reqUid);
        }
      } else if (reqUid && routeName === 'recover-outbox' && result.status === 200) {
        if (Number(result.body?.pendingChecked || 0) === 0) {
          outboxDirtyTenants.delete(reqUid);
          lastCleanOutboxCheckByTenant.set(reqUid, Date.now());
        }
      }

      if (result.status >= 400) {
        console.warn(`[PushEngine] ${req.method} /api/push/${routeName} -> ${result.status}`, result.body);
      }

      return sendJson(res, result.status, result.body, result.headers);
    });
  }
}

/**
 * Runs an autonomous background sweep of incomplete `pushOutbox` items across active tenants,
 * independent of user login events, strictly preserving `deliveredDeviceIds`.
 */
export function startAutonomousOutboxScheduler(options = {}) {
  const intervalMs = Math.max(5_000, Number(options.intervalMs) || 60_000);
  const firestoreClient = options.firestoreClient || createFirestoreRestClient({
    projectId: FIREBASE_PROJECT_ID,
    databaseId: FIRESTORE_DATABASE_ID
  });
  const secretOpts = { ignoreDotEnv: Boolean(options.ignoreDotEnv) };
  const sendPushFn = options.sendPushNotification || (async (sub, payload, vapid, opts) => {
    webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
    return await webpush.sendNotification(sub, payload, opts);
  });
  const getVapid = options.getVapidConfig || (() => getVapidConfig(secretOpts));

  let running = false;

  const runCycle = async () => {
    if (running) return { skipped: true, recovered: 0 };
    const hasExplicitContexts = Array.isArray(options.tenantContexts);
    const nowStart = Date.now();
    if (!hasExplicitContexts && nowStart < schedulerQuotaCooldownUntilMs) {
      return { skipped: true, reason: 'quota_cooldown', recovered: 0 };
    }
    running = true;
    let totalSent = 0;
    let tenantsChecked = 0;
    try {
      const { isProd, priv, sessionSecret, cronSecret } = getEffectiveSecrets(secretOpts);
      const envSecrets = {
        STAFF_SESSION_SECRET: options.staffSessionSecret ?? sessionSecret,
        VAPID_PRIVATE_KEY: options.vapidPrivateKey ?? priv,
        CRON_SECRET: options.cronSecret ?? cronSecret
      };
      const sourceContexts = hasExplicitContexts
        ? options.tenantContexts
        : Array.from(activeTenantContexts.values());

      const now = Date.now();
      for (const ctx of sourceContexts) {
        if (!ctx || !ctx.uid) continue;
        if (!hasExplicitContexts && ctx.expiresAtMs && ctx.expiresAtMs <= now + 10_000) {
          activeTenantContexts.delete(String(ctx.uid));
          continue;
        }
        const tenantId = String(ctx.uid);
        if (!hasExplicitContexts && !outboxDirtyTenants.has(tenantId)) {
          const lastCleanMs = Number(lastCleanOutboxCheckByTenant.get(tenantId) || 0);
          if (lastCleanMs > 0 && (now - lastCleanMs) < IDLE_OUTBOX_RESCAN_MS) {
            continue;
          }
        }
        tenantsChecked++;
        const res = await runOutboxRecoveryForTenant({
          uid: ctx.uid,
          idToken: ctx.idToken || '',
          firestoreClient,
          getVapidConfig: getVapid,
          sendPushNotification: sendPushFn,
          envSecrets,
          requireSecretInProd: options.requireSecretInProd ?? isProd,
          retryDelayMs: options.retryDelayMs ?? 150
        }).catch((err) => ({ status: Number(err?.status || 500), sentCount: 0 }));

        if (res?.status === 429 || res?.code === 'FIRESTORE_QUOTA_EXCEEDED') {
          schedulerQuotaCooldownUntilMs = Date.now() + QUOTA_COOLDOWN_MS;
          break;
        }
        if (!hasExplicitContexts && res?.ok) {
          if (Number(res.pendingChecked || 0) === 0) {
            outboxDirtyTenants.delete(tenantId);
            lastCleanOutboxCheckByTenant.set(tenantId, Date.now());
          }
        }
        totalSent += Number(res?.sentCount || 0);
      }
      return { skipped: false, tenantsChecked, totalSent };
    } finally {
      running = false;
    }
  };

  const timer = setInterval(() => {
    runCycle().catch((err) => console.warn('[OutboxScheduler] Cycle notice:', err?.message || err));
  }, intervalMs);

  if (typeof timer?.unref === 'function') {
    timer.unref();
  }

  return {
    runCycle,
    stop() {
      clearInterval(timer);
    }
  };
}

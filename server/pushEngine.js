import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as webpush from 'web-push';
import {
  evaluateStaffNotificationEligibility,
  redactSensitiveNotificationText
} from '../src/business/notificationPolicy.js';

const firebaseAppletConfig = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8')
);

const FIREBASE_PROJECT_ID = firebaseAppletConfig.projectId || 'gen-lang-client-0400245577';
const GOOGLE_CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

// Server-side in-memory stores scoped strictly by verified Firebase tenant UID
const tenantStore = new Map(); // tenantId -> { staffPolicies: Map<staffId, staffObj>, devices: Map<deviceId, deviceObj> }
const idempotencyCache = new Map(); // `${tenantId}:${key}` -> expiresAtMs

let cachedCerts = null;
let cachedCertsExpiresAt = 0;

let runtimeVapidKeys = null;

function cleanEnvSecret(raw, keyName) {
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

function normalizeVapidSubject(raw) {
  let sub = cleanEnvSecret(raw, 'VAPID_SUBJECT');
  sub = sub.replace(/^(mailto:)\s+/i, '$1').trim();
  if (!sub) return 'mailto:progilicservice@gmail.com';
  if (!sub.startsWith('mailto:') && !sub.startsWith('https://')) {
    if (sub.includes('@')) return `mailto:${sub}`;
    return 'mailto:progilicservice@gmail.com';
  }
  return sub;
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

function getVapidConfig() {
  const localEnv = readLocalDotEnvMap();
  const candidates = [
    {
      pub: cleanEnvSecret(process.env.VAPID_PUBLIC_KEY, 'VAPID_PUBLIC_KEY'),
      priv: cleanEnvSecret(process.env.VAPID_PRIVATE_KEY, 'VAPID_PRIVATE_KEY'),
      sub: normalizeVapidSubject(process.env.VAPID_SUBJECT || localEnv.VAPID_SUBJECT || 'mailto:progilicservice@gmail.com'),
      source: 'process.env'
    },
    {
      pub: localEnv.VAPID_PUBLIC_KEY || '',
      priv: localEnv.VAPID_PRIVATE_KEY || '',
      sub: normalizeVapidSubject(localEnv.VAPID_SUBJECT || 'mailto:progilicservice@gmail.com'),
      source: '.env'
    }
  ];

  for (const cand of candidates) {
    if (cand.pub && cand.priv) {
      try {
        webpush.setVapidDetails(cand.sub, cand.pub, cand.priv);
        return {
          publicKey: cand.pub,
          privateKey: cand.priv,
          subject: cand.sub,
          configuredFromEnv: true
        };
      } catch (err) {
        console.warn(`[PushEngine] Invalid VAPID config from ${cand.source}:`, err?.message || err);
      }
    }
  }

  if (!runtimeVapidKeys) {
    runtimeVapidKeys = webpush.generateVAPIDKeys();
  }

  return {
    publicKey: runtimeVapidKeys.publicKey,
    privateKey: runtimeVapidKeys.privateKey,
    subject: normalizeVapidSubject(process.env.VAPID_SUBJECT || localEnv.VAPID_SUBJECT),
    configuredFromEnv: false
  };
}

function getOrCreateTenantBucket(tenantId) {
  const key = String(tenantId || '').trim();
  if (!tenantStore.has(key)) {
    tenantStore.set(key, {
      staffPolicies: new Map(),
      devices: new Map()
    });
  }
  return tenantStore.get(key);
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
 * Requires ZERO GCP IAM permissions (works on Spark/Starter Tier and Cloud Run/Node).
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
    // Force refresh certificates once in case of key rotation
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

function isValidPushSubscription(sub) {
  if (!sub || typeof sub !== 'object') return false;
  if (typeof sub.endpoint !== 'string' || sub.endpoint.length > 1000) return false;
  try {
    const parsed = new URL(sub.endpoint);
    if (parsed.protocol !== 'https:') return false;
  } catch (_) {
    return false;
  }
  if (!sub.keys || typeof sub.keys.p256dh !== 'string' || typeof sub.keys.auth !== 'string') {
    return false;
  }
  return true;
}

function upsertTenantPolicies(tenantId, staffList) {
  if (!Array.isArray(staffList)) return 0;
  const bucket = getOrCreateTenantBucket(tenantId);
  const seenIds = new Set();

  for (const s of staffList) {
    if (!s || !s.id) continue;
    const sid = String(s.id).slice(0, 128);
    seenIds.add(sid);
    bucket.staffPolicies.set(sid, {
      id: sid,
      name: String(s.name || s.fullName || '').slice(0, 100),
      role: String(s.role || 'employee').slice(0, 50),
      department: String(s.department || '').slice(0, 60),
      status: String(s.status || 'نشط').slice(0, 30),
      permissions: s.permissions && typeof s.permissions === 'object' ? { ...s.permissions } : {},
      updatedAt: String(s.updatedAt || new Date().toISOString())
    });
  }

  // Prune staff members removed from tenant
  for (const existingId of Array.from(bucket.staffPolicies.keys())) {
    if (!seenIds.has(existingId)) {
      bucket.staffPolicies.delete(existingId);
    }
  }
  return bucket.staffPolicies.size;
}

function cleanupExpiredDedupKeys() {
  const now = Date.now();
  for (const [k, exp] of idempotencyCache.entries()) {
    if (exp <= now) idempotencyCache.delete(k);
  }
}

function sendJson(res, statusCode, data) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(data));
}

function readJsonBody(req, maxBytes = 512 * 1024) {
  if (req.body && typeof req.body === 'object') {
    return Promise.resolve(req.body);
  }
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      raw += chunk;
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (_) {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

async function authenticateRequest(req) {
  const authHeader = String(req.headers?.authorization || '');
  if (!authHeader.startsWith('Bearer ')) {
    throw new Error('Missing Bearer token');
  }
  const token = authHeader.slice(7).trim();
  return await verifyFirebaseIdToken(token);
}

/**
 * Attaches `/api/push/*` routes to Vite / Connect / Node HTTP middleware stack.
 */
export function attachPushApiMiddlewares(middlewares) {
  middlewares.use('/api/push/vapid-public-key', (req, res) => {
    if (req.method !== 'GET') {
      return sendJson(res, 405, { error: 'Method Not Allowed' });
    }
    const { publicKey, configuredFromEnv } = getVapidConfig();
    return sendJson(res, 200, { publicKey, configuredFromEnv });
  });

  middlewares.use('/api/push/sync-policies', async (req, res) => {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method Not Allowed' });
    try {
      const authUser = await authenticateRequest(req);
      const body = await readJsonBody(req);
      const count = upsertTenantPolicies(authUser.uid, body.staffList || []);
      return sendJson(res, 200, { ok: true, syncedCount: count });
    } catch (err) {
      const status = String(err.message || '').toLowerCase().includes('token') ? 401 : 400;
      return sendJson(res, status, { error: err.message || 'Sync policies failed' });
    }
  });

  middlewares.use('/api/push/register', async (req, res) => {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method Not Allowed' });
    try {
      const authUser = await authenticateRequest(req);
      const body = await readJsonBody(req);
      const deviceId = String(body.deviceId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
      const staffId = String(body.staffId || '').slice(0, 128);
      if (!deviceId || !staffId) {
        return sendJson(res, 400, { error: 'deviceId and staffId are required' });
      }

      if (Array.isArray(body.staffList) && body.staffList.length > 0) {
        upsertTenantPolicies(authUser.uid, body.staffList);
      }

      const bucket = getOrCreateTenantBucket(authUser.uid);
      const subscription = isValidPushSubscription(body.subscription) ? body.subscription : null;
      const existing = bucket.devices.get(deviceId);

      bucket.devices.set(deviceId, {
        deviceId,
        tenantId: authUser.uid,
        staffId,
        active: body.active !== false,
        platform: String(body.platform || existing?.platform || 'web').slice(0, 40),
        deviceLabel: String(body.deviceLabel || existing?.deviceLabel || '').slice(0, 120),
        subscription: subscription || existing?.subscription || null,
        prefs: body.prefs && typeof body.prefs === 'object' ? { ...body.prefs } : (existing?.prefs || {}),
        updatedAt: new Date().toISOString()
      });

      return sendJson(res, 200, {
        ok: true,
        deviceId,
        staffId,
        hasSubscription: Boolean(bucket.devices.get(deviceId)?.subscription)
      });
    } catch (err) {
      const status = String(err.message || '').toLowerCase().includes('token') ? 401 : 400;
      return sendJson(res, status, { error: err.message || 'Register failed' });
    }
  });

  middlewares.use('/api/push/unregister', async (req, res) => {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method Not Allowed' });
    try {
      const authUser = await authenticateRequest(req);
      const body = await readJsonBody(req);
      const deviceId = String(body.deviceId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
      if (!deviceId) {
        return sendJson(res, 400, { error: 'deviceId is required' });
      }

      const bucket = getOrCreateTenantBucket(authUser.uid);
      if (body.remove === true) {
        bucket.devices.delete(deviceId);
      } else {
        const existing = bucket.devices.get(deviceId);
        if (existing) {
          bucket.devices.set(deviceId, {
            ...existing,
            active: false,
            updatedAt: new Date().toISOString()
          });
        }
      }
      return sendJson(res, 200, { ok: true, deviceId });
    } catch (err) {
      const status = String(err.message || '').toLowerCase().includes('token') ? 401 : 400;
      return sendJson(res, status, { error: err.message || 'Unregister failed' });
    }
  });

  middlewares.use('/api/push/dispatch', async (req, res) => {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method Not Allowed' });
    try {
      const authUser = await authenticateRequest(req);
      const body = await readJsonBody(req);
      const notif = body.notification;
      if (!notif || typeof notif !== 'object') {
        return sendJson(res, 400, { error: 'notification payload is required' });
      }

      if (Array.isArray(body.staffList) && body.staffList.length > 0) {
        upsertTenantPolicies(authUser.uid, body.staffList);
      }

      const bucket = getOrCreateTenantBucket(authUser.uid);

      if (Array.isArray(body.devices)) {
        for (const d of body.devices) {
          if (!d || !d.id) continue;
          const devId = String(d.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
          if (!devId) continue;
          const validSub = isValidPushSubscription(d.subscription) ? d.subscription : null;
          bucket.devices.set(devId, {
            deviceId: devId,
            tenantId: authUser.uid,
            staffId: String(d.staffId || '').slice(0, 128),
            active: Boolean(d.active) && Boolean(validSub),
            platform: String(d.platform || 'web').slice(0, 40),
            deviceLabel: String(d.deviceLabel || '').slice(0, 120),
            subscription: validSub,
            prefs: d.prefs && typeof d.prefs === 'object' ? { ...d.prefs } : {},
            updatedAt: String(d.updatedAt || new Date().toISOString())
          });
        }
      }

      cleanupExpiredDedupKeys();
      const dedupKey = `${authUser.uid}:${String(notif.idempotencyKey || notif.id || '')}`;
      if (notif.idempotencyKey && idempotencyCache.has(dedupKey)) {
        return sendJson(res, 200, { ok: true, deduplicated: true, sentCount: 0, skippedCount: 0, goneDeviceIds: [] });
      }
      if (notif.idempotencyKey) {
        idempotencyCache.set(dedupKey, Date.now() + 60_000);
      }

      const vapid = getVapidConfig();
      webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);

      let sentCount = 0;
      let skippedCount = 0;
      const goneDeviceIds = [];
      const failedDevices = [];
      const evaluatedRecipients = [];

      for (const [deviceId, dev] of bucket.devices.entries()) {
        if (!dev || !dev.active || !isValidPushSubscription(dev.subscription)) {
          skippedCount++;
          continue;
        }

        let staffPolicy = bucket.staffPolicies.get(String(dev.staffId));
        if (!staffPolicy) {
          for (const [k, p] of bucket.staffPolicies.entries()) {
            if (k.toLowerCase() === String(dev.staffId).toLowerCase() || (p.name && p.name.toLowerCase() === String(dev.staffId).toLowerCase())) {
              staffPolicy = p;
              break;
            }
          }
        }
        if (!staffPolicy && dev.staffId) {
          staffPolicy = {
            id: dev.staffId,
            name: dev.staffName || dev.staffId,
            role: 'gerant',
            status: 'نشط',
            permissions: {}
          };
        }
        if (!staffPolicy) {
          skippedCount++;
          continue;
        }

        const evalRes = evaluateStaffNotificationEligibility(staffPolicy, notif, dev.prefs, {
          allowSelf: true,
          forLockScreen: true
        });

        evaluatedRecipients.push({
          deviceId,
          staffId: dev.staffId,
          eligible: evalRes.eligible,
          reason: evalRes.reason
        });

        if (!evalRes.eligible) {
          skippedCount++;
          continue;
        }

        const pushPayload = JSON.stringify({
          id: notif.id,
          tag: notif.idempotencyKey || notif.id,
          title: String(notif.title || 'PROGILIC CRM').slice(0, 140),
          body: evalRes.redactSensitive
            ? String(notif.safeBody || redactSensitiveNotificationText(notif.body)).slice(0, 320)
            : String(notif.body || '').slice(0, 320),
          category: notif.category || 'system',
          deepLinkView: notif.deepLinkView || 'dashboard',
          deepLinkTab: notif.deepLinkTab || '',
          clientId: notif.clientId ?? null,
          entityId: notif.entityId || '',
          tenantId: authUser.uid,
          targetStaffIds: [dev.staffId],
          requireInteraction: notif.priority === 'urgent',
          silent: dev.prefs?.soundEnabled === false,
          timestamp: Date.now()
        });

        try {
          await webpush.sendNotification(dev.subscription, pushPayload, { TTL: 86400 });
          sentCount++;
          console.log(`[PushEngine] Delivered push to ${dev.deviceLabel || deviceId} (${dev.staffId}) for [${notif.type}]`);
        } catch (pushErr) {
          const statusCode = Number(pushErr?.statusCode || 0);
          console.warn(`[PushEngine] Failed sending to device ${deviceId} (${dev.deviceLabel}):`, pushErr?.message || pushErr, 'Status:', statusCode);
          failedDevices.push({
            deviceId,
            deviceLabel: dev.deviceLabel || deviceId,
            statusCode,
            error: String(pushErr?.message || pushErr || '').slice(0, 160)
          });
          if (statusCode === 404 || statusCode === 410) {
            bucket.devices.delete(deviceId);
            goneDeviceIds.push(deviceId);
          } else {
            skippedCount++;
          }
        }
      }

      return sendJson(res, 200, {
        ok: true,
        sentCount,
        skippedCount,
        goneDeviceIds,
        failedDevices,
        evaluatedRecipients
      });
    } catch (err) {
      const status = String(err.message || '').toLowerCase().includes('token') ? 401 : 400;
      return sendJson(res, status, { error: err.message || 'Dispatch failed' });
    }
  });

  middlewares.use('/api/push/test', async (req, res) => {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method Not Allowed' });
    try {
      const authUser = await authenticateRequest(req);
      const body = await readJsonBody(req);
      const deviceId = String(body.deviceId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
      if (!deviceId) {
        return sendJson(res, 400, { error: 'deviceId is required' });
      }

      const bucket = getOrCreateTenantBucket(authUser.uid);
      if (Array.isArray(body.devices)) {
        for (const d of body.devices) {
          if (!d || !d.id) continue;
          const devId = String(d.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
          if (!devId) continue;
          const validSub = isValidPushSubscription(d.subscription) ? d.subscription : null;
          bucket.devices.set(devId, {
            deviceId: devId,
            tenantId: authUser.uid,
            staffId: String(d.staffId || '').slice(0, 128),
            active: Boolean(d.active) && Boolean(validSub),
            platform: String(d.platform || 'web').slice(0, 40),
            deviceLabel: String(d.deviceLabel || '').slice(0, 120),
            subscription: validSub,
            prefs: d.prefs && typeof d.prefs === 'object' ? { ...d.prefs } : {},
            updatedAt: String(d.updatedAt || new Date().toISOString())
          });
        }
      }

      const dev = bucket.devices.get(deviceId);
      const currentSub = isValidPushSubscription(body.subscription) ? body.subscription : dev?.subscription;
      const targetStaffId = String(body.staffId || dev?.staffId || '');

      const targets = [];
      const seenTargetIds = new Set();
      if (isValidPushSubscription(currentSub)) {
        seenTargetIds.add(deviceId);
        targets.push({ deviceId, deviceLabel: dev?.deviceLabel || deviceId, subscription: currentSub, prefs: dev?.prefs || {} });
      }
      for (const [id, d] of bucket.devices.entries()) {
        if (seenTargetIds.has(id)) continue;
        if (!d || !d.active || !isValidPushSubscription(d.subscription)) continue;
        if (targetStaffId && String(d.staffId || '') !== targetStaffId) continue;
        seenTargetIds.add(id);
        targets.push({ deviceId: id, deviceLabel: d.deviceLabel || id, subscription: d.subscription, prefs: d.prefs || {} });
      }

      if (targets.length === 0) {
        return sendJson(res, 404, { error: 'No active Web Push subscription found for this device' });
      }

      const vapid = getVapidConfig();
      webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);

      let sent = 0;
      const failedDevices = [];
      for (const target of targets) {
        const testPayload = JSON.stringify({
          id: `test_${Date.now()}_${target.deviceId}`,
          tag: `progilic_test_${Date.now()}`,
          title: String(body.title || '🔔 إشعار تجريبي — PROGILIC CRM').slice(0, 140),
          body: String(body.body || 'تم ربط هذا الجهاز بنجاح! ستصلك الإشعارات حسب صلاحياتك الفعالة حتى عند إغلاق المتصفح.').slice(0, 320),
          category: 'system',
          deepLinkView: 'dashboard',
          tenantId: authUser.uid,
          silent: Boolean(body.silent ?? (target.prefs?.soundEnabled === false)),
          timestamp: Date.now()
        });
        try {
          await webpush.sendNotification(target.subscription, testPayload, { TTL: 300 });
          sent++;
        } catch (pushErr) {
          const statusCode = Number(pushErr?.statusCode || 0);
          failedDevices.push({ deviceId: target.deviceId, deviceLabel: target.deviceLabel, statusCode, error: pushErr?.message || 'Push rejected' });
          if (statusCode === 404 || statusCode === 410) {
            bucket.devices.delete(target.deviceId);
          }
        }
      }

      if (sent > 0) {
        return sendJson(res, 200, { ok: true, delivered: true, sent, failedDevices });
      }
      return sendJson(res, 502, {
        error: failedDevices[0]?.error || 'Push service rejected delivery',
        statusCode: failedDevices[0]?.statusCode || 502,
        failedDevices
      });
    } catch (err) {
      const status = String(err.message || '').toLowerCase().includes('token') ? 401 : 400;
      return sendJson(res, status, { error: err.message || 'Test push failed' });
    }
  });
}

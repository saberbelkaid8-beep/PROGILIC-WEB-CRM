import {
  evaluateStaffNotificationEligibility,
  redactSensitiveNotificationText
} from '../../../src/business/notificationPolicy.js';
import {
  cleanEnvSecret,
  normalizeVapidSubject,
  verifyFirebaseIdTokenEdge,
  sendWebPushNotificationEdge
} from '../../../server/webpushEdge.js';
import firebaseAppletConfig from '../../../firebase-applet-config.json';

const FIREBASE_PROJECT_ID = firebaseAppletConfig.projectId || 'gen-lang-client-0400245577';

// Best-effort warm-isolate caches; all dispatch/test routes also accept hydrated state from authenticated Firestore clients
const tenantStore = new Map();
const idempotencyCache = new Map();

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

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

function getEdgeVapidConfig(env) {
  const publicKey = cleanEnvSecret(env?.VAPID_PUBLIC_KEY, 'VAPID_PUBLIC_KEY');
  const privateKey = cleanEnvSecret(env?.VAPID_PRIVATE_KEY, 'VAPID_PRIVATE_KEY');
  const subject = normalizeVapidSubject(env?.VAPID_SUBJECT || 'mailto:progilicservice@gmail.com');

  if (!publicKey || !privateKey) {
    return null;
  }
  return { publicKey, privateKey, subject, configuredFromEnv: true };
}

function isValidPushSubscription(sub) {
  if (!sub || typeof sub !== 'object') return false;
  if (typeof sub.endpoint !== 'string' || sub.endpoint.length > 1000) return false;
  try {
    const parsed = new URL(sub.endpoint);
    if (parsed.protocol !== 'https:') return false;
  } catch {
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

async function authenticateEdgeRequest(request) {
  const authHeader = String(request.headers.get('authorization') || '');
  if (!authHeader.startsWith('Bearer ')) {
    throw new Error('Missing Bearer token');
  }
  const token = authHeader.slice(7).trim();
  return await verifyFirebaseIdTokenEdge(token, FIREBASE_PROJECT_ID);
}

export async function onRequest(context) {
  const { request, env, params } = context;
  const route = String(params?.route || '').trim();

  if (route === 'vapid-public-key') {
    if (request.method !== 'GET') return jsonResponse({ error: 'Method Not Allowed' }, 405);
    const vapid = getEdgeVapidConfig(env);
    if (!vapid) {
      return jsonResponse({
        error: 'مفاتيح الإشعارات (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY) غير مضافة في إعدادات Environment Variables داخل Cloudflare Pages. أضفها ثم أعد النشر.'
      }, 503);
    }
    return jsonResponse({ publicKey: vapid.publicKey, configuredFromEnv: true });
  }

  let authUser;
  try {
    authUser = await authenticateEdgeRequest(request);
  } catch (err) {
    return jsonResponse({ error: err?.message || 'Unauthorized' }, 401);
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method Not Allowed' }, 405);
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  if (route === 'sync-policies') {
    const count = upsertTenantPolicies(authUser.uid, body.staffList || []);
    return jsonResponse({ ok: true, syncedCount: count });
  }

  if (route === 'register') {
    const deviceId = String(body.deviceId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
    const staffId = String(body.staffId || '').slice(0, 128);
    if (!deviceId || !staffId) {
      return jsonResponse({ error: 'deviceId and staffId are required' }, 400);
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
    return jsonResponse({
      ok: true,
      deviceId,
      staffId,
      hasSubscription: Boolean(bucket.devices.get(deviceId)?.subscription)
    });
  }

  if (route === 'unregister') {
    const deviceId = String(body.deviceId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
    if (!deviceId) {
      return jsonResponse({ error: 'deviceId is required' }, 400);
    }
    const bucket = getOrCreateTenantBucket(authUser.uid);
    if (body.remove === true) {
      bucket.devices.delete(deviceId);
    } else {
      const existing = bucket.devices.get(deviceId);
      if (existing) {
        bucket.devices.set(deviceId, { ...existing, active: false, updatedAt: new Date().toISOString() });
      }
    }
    return jsonResponse({ ok: true, deviceId });
  }

  if (route === 'dispatch') {
    const vapid = getEdgeVapidConfig(env);
    if (!vapid) {
      return jsonResponse({
        error: 'مفاتيح VAPID غير مضبوطة في إعدادات Cloudflare Pages.'
      }, 503);
    }

    const notif = body.notification;
    if (!notif || typeof notif !== 'object') {
      return jsonResponse({ error: 'notification payload is required' }, 400);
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
      return jsonResponse({ ok: true, deduplicated: true, sentCount: 0, skippedCount: 0, goneDeviceIds: [] });
    }
    if (notif.idempotencyKey) {
      idempotencyCache.set(dedupKey, Date.now() + 60_000);
    }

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
        await sendWebPushNotificationEdge(dev.subscription, pushPayload, vapid, {
          TTL: 86400,
          urgency: notif.priority === 'urgent' ? 'high' : 'normal'
        });
        sentCount++;
      } catch (pushErr) {
        const statusCode = Number(pushErr?.statusCode || 0);
        console.warn(`[EdgePush] Failed sending to device ${deviceId}:`, pushErr?.message || pushErr, 'Status:', statusCode);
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

    return jsonResponse({
      ok: true,
      sentCount,
      skippedCount,
      goneDeviceIds,
      failedDevices,
      evaluatedRecipients
    });
  }

  if (route === 'test') {
    const vapid = getEdgeVapidConfig(env);
    if (!vapid) {
      return jsonResponse({
        error: 'مفاتيح VAPID غير مضبوطة في إعدادات Cloudflare Pages.'
      }, 503);
    }

    const deviceId = String(body.deviceId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
    if (!deviceId) {
      return jsonResponse({ error: 'deviceId is required' }, 400);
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
      return jsonResponse({ error: 'No active Web Push subscription found for this device' }, 404);
    }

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
        await sendWebPushNotificationEdge(target.subscription, testPayload, vapid, { TTL: 300, urgency: 'high' });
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
      return jsonResponse({ ok: true, delivered: true, sent, failedDevices });
    }
    return jsonResponse({
      error: failedDevices[0]?.error || 'Push service rejected delivery',
      statusCode: failedDevices[0]?.statusCode || 502,
      failedDevices
    }, 502);
  }

  return jsonResponse({ error: 'Not Found' }, 404);
}

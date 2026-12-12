// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as webpush from 'web-push';
import { hashPassword } from '../../src/utils/crypto.js';
import { onRequest as onPushRouteRequest } from '../../functions/api/push/[route].js';
import { attachPushApiMiddlewares } from '../../server/pushEngine.js';
import { base64UrlEncode } from '../../server/webpushEdge.js';
import fs from 'node:fs';
import path from 'node:path';
import {
  clearRateLimitBucketsForTests,
  signDeviceAttestation,
  signStaffSessionToken
} from '../../server/staffSession.js';
import { runOutboxRecoveryForTenant } from '../../server/pushCore.js';
import {
  handleNotificationDeepLink,
  getStaffSessionToken,
  setStaffSessionToken,
  clearStaffNotificationRuntimeState
} from '../../src/business/notificationService.js';
import {
  S,
  setCurrentUser,
  setCurrentStaffUser,
  setStaffUsers,
  setClients,
  updateState
} from '../../src/state/store.js';

function createInMemoryFirestore(seedEmployees = [], seedDevices = [], extraSeed = {}) {
  const employees = new Map(seedEmployees.map((e) => [String(e.id), { ...e }]));
  const devices = new Map(seedDevices.map((d) => [String(d.id), { ...d }]));
  const outbox = new Map();
  const idempotency = new Map();
  const notifications = new Map((extraSeed.notifications || []).map((n) => [String(n.id), { ...n }]));
  const activities = new Map((extraSeed.activities || []).map((a) => [String(a.id), { ...a }]));
  const clients = new Map((extraSeed.clients || []).map((c) => [String(c.id), { ...c }]));
  const credits = new Map((extraSeed.credits || []).map((c) => [String(c.id), { ...c }]));
  const tasks = new Map((extraSeed.tasks || []).map((t) => [String(t.id), { ...t }]));
  const backups = new Map((extraSeed.backups || []).map((b) => [String(b.id), { ...b }]));
  const otherDocs = new Map();

  const resolveCollection = (colPath) => {
    if (colPath.endsWith('/employees')) return employees;
    if (colPath.endsWith('/pushDevices')) return devices;
    if (colPath.endsWith('/pushOutbox')) return outbox;
    if (colPath.endsWith('/pushIdempotency')) return idempotency;
    if (colPath.endsWith('/notifications')) return notifications;
    if (colPath.endsWith('/activities')) return activities;
    if (colPath.endsWith('/clients')) return clients;
    if (colPath.endsWith('/credits')) return credits;
    if (colPath.endsWith('/tasks')) return tasks;
    if (colPath.endsWith('/backups')) return backups;
    if (!otherDocs.has(colPath)) otherDocs.set(colPath, new Map());
    return otherDocs.get(colPath);
  };

  const resolveDoc = (docPath) => {
    const parts = docPath.split('/');
    const docId = parts.pop();
    const colPath = parts.join('/');
    return { map: resolveCollection(colPath), docId };
  };

  return {
    employees,
    devices,
    outbox,
    idempotency,
    notifications,
    activities,
    clients,
    credits,
    tasks,
    backups,
    client: {
      async getDocument(docPath) {
        const { map, docId } = resolveDoc(docPath);
        return map.get(docId) ? { ...map.get(docId) } : null;
      },
      async listCollection(colPath) {
        return Array.from(resolveCollection(colPath).values()).map((d) => ({ ...d }));
      },
      async createDocument(colPath, docId, data) {
        const map = resolveCollection(colPath);
        if (map.has(docId)) return { created: false, alreadyExists: true };
        map.set(docId, { ...data, id: docId });
        return { created: true, alreadyExists: false, doc: { ...data, id: docId } };
      },
      async setDocument(docPath, data) {
        const { map, docId } = resolveDoc(docPath);
        map.set(docId, { ...data, id: docId });
        return { ...data, id: docId };
      },
      async deleteDocument(docPath) {
        const { map, docId } = resolveDoc(docPath);
        map.delete(docId);
        return true;
      }
    }
  };
}

async function createSignedFirebaseJwt(projectId, tenantId) {
  const nodeCrypto = await import('node:crypto');
  const kid = `sec-kid-${nodeCrypto.randomUUID()}`;
  const { publicKey, privateKey } = nodeCrypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const publicJwk = publicKey.export({ format: 'jwk' });
  publicJwk.kid = kid;
  publicJwk.alg = 'RS256';
  publicJwk.use = 'sig';
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' });

  const nowSec = Math.floor(Date.now() / 1000);
  const enc = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const header = enc({ alg: 'RS256', kid, typ: 'JWT' });
  const payload = enc({
    aud: projectId,
    iss: `https://securetoken.google.com/${projectId}`,
    sub: tenantId,
    email: 'admin@progilic.dz',
    email_verified: true,
    iat: nowSec - 5,
    exp: nowSec + 3600
  });
  const signer = nodeCrypto.createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  signer.end();
  return {
    idToken: `${header}.${payload}.${signer.sign(privateKey).toString('base64url')}`,
    publicJwk,
    publicPem
  };
}

async function makeFakeSub(suffix) {
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/${suffix}`,
    keys: {
      p256dh: base64UrlEncode(pub),
      auth: base64UrlEncode(auth)
    }
  };
}

describe('Zero-Trust Security, Durable Outbox, Auth & Deep-Link Hardening', () => {
  const PROJECT_ID = 'gen-lang-client-0400245577';
  const TENANT_A = 'tenant_alpha_sec';
  const TENANT_B = 'tenant_beta_other';
  const SESSION_SECRET = 'super-strong-test-session-secret-2026';

  let jwtA;
  let jwtB;
  let vapidKeys;
  let gerantDoc;
  let accDoc;
  let techDoc;
  let disabledDoc;

  beforeEach(async () => {
    clearRateLimitBucketsForTests();
    clearStaffNotificationRuntimeState();
    localStorage.clear();

    jwtA = await createSignedFirebaseJwt(PROJECT_ID, TENANT_A);
    jwtB = await createSignedFirebaseJwt(PROJECT_ID, TENANT_B);
    vapidKeys = webpush.generateVAPIDKeys();

    const gPwd = hashPassword('gerantStrongPass99');
    const aPwd = hashPassword('accPass123');
    const tPwd = hashPassword('techPass123');

    gerantDoc = {
      id: 'gerant',
      tenantId: TENANT_A,
      role: 'GERANT',
      status: 'نشط',
      fullName: 'المدير العام',
      passwordHash: gPwd.hash,
      passwordSalt: gPwd.salt,
      permissions: {}
    };
    accDoc = {
      id: 'staff_acc',
      tenantId: TENANT_A,
      role: 'employee',
      status: 'نشط',
      fullName: 'سارة المحاسبة',
      passwordHash: aPwd.hash,
      passwordSalt: aPwd.salt,
      permissions: { 'credits.view': true, 'credits.create': true, 'clients.view': true, 'clients.create': true, 'clients.view_sensitive': false }
    };
    techDoc = {
      id: 'staff_tech',
      tenantId: TENANT_A,
      role: 'employee',
      status: 'نشط',
      fullName: 'كريم التقني',
      passwordHash: tPwd.hash,
      passwordSalt: tPwd.salt,
      permissions: { 'clients.view': true, 'issues.view': true, 'tasks.view': true, 'credits.view': false }
    };
    disabledDoc = {
      id: 'staff_disabled',
      tenantId: TENANT_A,
      role: 'employee',
      status: 'معطل',
      fullName: 'موظف معطل',
      passwordHash: tPwd.hash,
      passwordSalt: tPwd.salt,
      permissions: { 'credits.view': true, 'clients.view': true }
    };
  });

  it('rejects unauthenticated or missing X-Staff-Session calls on all protected push routes', async () => {
    const store = createInMemoryFirestore([gerantDoc, accDoc], []);
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url) => {
      if (String(url).includes('service_accounts/v1/jwk/securetoken')) {
        return new Response(JSON.stringify({ keys: [jwtA.publicJwk] }), { status: 200 });
      }
      return origFetch(url);
    });

    try {
      const env = {
        VAPID_PUBLIC_KEY: vapidKeys.publicKey,
        VAPID_PRIVATE_KEY: vapidKeys.privateKey,
        STAFF_SESSION_SECRET: SESSION_SECRET,
        __firestoreClient: store.client
      };

      for (const route of ['dispatch', 'register', 'unregister', 'sync-policies', 'test']) {
        // Missing Authorization
        const noAuth = await onPushRouteRequest({
          request: new Request(`https://crm.test/api/push/${route}`, { method: 'POST', body: '{}' }),
          params: { route },
          env
        });
        expect(noAuth.status).toBe(401);

        // Valid Firebase JWT but missing X-Staff-Session
        const noStaff = await onPushRouteRequest({
          request: new Request(`https://crm.test/api/push/${route}`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${jwtA.idToken}` },
            body: '{}'
          }),
          params: { route },
          env
        });
        expect(noStaff.status).toBe(401);

        // Cross-tenant X-Staff-Session forged from TENANT_B against TENANT_A JWT
        const wrongTenantToken = await signStaffSessionToken({ uid: TENANT_B, staffId: 'gerant', role: 'GERANT' }, { STAFF_SESSION_SECRET: SESSION_SECRET });
        const crossTenant = await onPushRouteRequest({
          request: new Request(`https://crm.test/api/push/${route}`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${jwtA.idToken}`,
              'X-Staff-Session': wrongTenantToken
            },
            body: '{}'
          }),
          params: { route },
          env
        });
        expect(crossTenant.status).toBe(401);
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('ignores forged staffList, devices, requiredPerm, and spoofed actorStaffId in dispatch payload', async () => {
    const accSub = await makeFakeSub('acc-real');
    const techSub = await makeFakeSub('tech-real');
    const devAcc = {
      id: 'dev_acc', uid: TENANT_A, staffId: 'staff_acc', active: true, removed: false,
      platform: 'Windows', permissionState: 'granted', endpoint: accSub.endpoint, subscription: accSub,
      prefs: { credits: true, clients: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    const devTech = {
      id: 'dev_tech', uid: TENANT_A, staffId: 'staff_tech', active: true, removed: false,
      platform: 'Android', permissionState: 'granted', endpoint: techSub.endpoint, subscription: techSub,
      prefs: { credits: true, clients: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    devAcc.deviceAttestation = await signDeviceAttestation(devAcc, { STAFF_SESSION_SECRET: SESSION_SECRET });
    devTech.deviceAttestation = await signDeviceAttestation(devTech, { STAFF_SESSION_SECRET: SESSION_SECRET });

    const store = createInMemoryFirestore(
      [gerantDoc, accDoc, techDoc],
      [devAcc, devTech],
      {
        clients: [{ id: 801, fullName: 'عميل حقيقي', status: 'مؤكد' }],
        activities: [{
          id: 'act_cli_real_1',
          clientId: 801,
          clientName: 'عميل حقيقي',
          type: 'CLIENT_CREATED',
          category: 'clients',
          title: 'إضافة عميل',
          description: 'عميل جديد',
          timestamp: new Date().toISOString(),
          userName: 'سارة المحاسبة',
          userRole: 'employee',
          userId: 'staff_acc',
          actorUid: TENANT_A,
          source: 'online-crm',
          meta: { clientName: 'عميل حقيقي' }
        }]
      }
    );

    const pushCalls = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url, init) => {
      const s = String(url);
      if (s.includes('service_accounts/v1/jwk/securetoken')) {
        return new Response(JSON.stringify({ keys: [jwtA.publicJwk] }), { status: 200 });
      }
      if (s.startsWith('https://fcm.googleapis.com/fcm/send/')) {
        pushCalls.push(s);
        return new Response('', { status: 201 });
      }
      return origFetch(url, init);
    });

    try {
      const accSession = await signStaffSessionToken({ uid: TENANT_A, staffId: 'staff_acc', role: 'employee' }, { STAFF_SESSION_SECRET: SESSION_SECRET });
      const techSession = await signStaffSessionToken({ uid: TENANT_A, staffId: 'staff_tech', role: 'employee' }, { STAFF_SESSION_SECRET: SESSION_SECRET });
      const env = {
        VAPID_PUBLIC_KEY: vapidKeys.publicKey,
        VAPID_PRIVATE_KEY: vapidKeys.privateKey,
        STAFF_SESSION_SECRET: SESSION_SECRET,
        __firestoreClient: store.client
      };

      // 1. Tech staff WITHOUT credit permission attempts to dispatch forged CREDIT_ADDED even downgrading requiredPerm to dashboard.view
      const privEscalation = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/dispatch', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': techSession },
          body: JSON.stringify({
            notification: {
              id: 'ntf_forged_1',
              type: 'CREDIT_ADDED',
              requiredPerm: 'dashboard.view',
              actorStaffId: 'staff_acc',
              title: 'كريدي مزيف',
              body: '50000 دج'
            },
            staffList: [{ id: 'staff_tech', role: 'GERANT', status: 'نشط', permissions: {} }],
            devices: [{ id: 'evil_dev', staffId: 'staff_acc', active: true, subscription: await makeFakeSub('evil') }]
          })
        }),
        params: { route: 'dispatch' },
        env
      });
      expect(privEscalation.status).toBe(403);
      expect(pushCalls).toHaveLength(0);

      // 2. Accountant sends real client-created event while trying to spoof actorStaffId='gerant' and inject evil_dev
      const res = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/dispatch', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': accSession },
          body: JSON.stringify({
            notification: {
              id: 'ntf_cli_real',
              activityId: 'act_cli_real_1',
              idempotencyKey: 'idem_spoof_test',
              type: 'CLIENT_CREATED',
              clientId: 801,
              actorStaffId: 'gerant',
              title: 'إضافة عميل',
              body: 'عميل جديد'
            },
            devices: [{ id: 'injected_dev', staffId: 'staff_tech', active: true, subscription: await makeFakeSub('injected') }]
          })
        }),
        params: { route: 'dispatch' },
        env
      });
      expect(res.status).toBe(200);
      // Only authoritative Firestore device dev_tech receives push; injected device ignored; actor dev_acc excluded!
      expect(pushCalls).toEqual(['https://fcm.googleapis.com/fcm/send/tech-real']);
      expect(store.outbox.size).toBe(1);
      const savedOutbox = Array.from(store.outbox.values())[0];
      expect(savedOutbox.actorStaffId).toBe('staff_acc'); // Overwritten authoritatively!
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('blocks disabled employees, deleted employees, and live-revoked permissions immediately', async () => {
    const accSub = await makeFakeSub('acc-live');
    const devAcc = {
      id: 'dev_acc', uid: TENANT_A, staffId: 'staff_acc', active: true, removed: false,
      platform: 'Windows', permissionState: 'granted', endpoint: accSub.endpoint, subscription: accSub,
      prefs: { credits: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    devAcc.deviceAttestation = await signDeviceAttestation(devAcc, { STAFF_SESSION_SECRET: SESSION_SECRET });

    const store = createInMemoryFirestore(
      [gerantDoc, accDoc, disabledDoc],
      [devAcc],
      {
        clients: [{ id: 802, fullName: 'عميل الكريدي', status: 'مؤكد' }],
        credits: [{ id: 'cred_revoked_1', uid: TENANT_A, clientId: 802, totalAmount: 10000, paidAmount: 0, remainingAmount: 10000, status: 'غير مدفوع' }],
        activities: [{
          id: 'act_revoked_1',
          clientId: 802,
          clientName: 'عميل الكريدي',
          type: 'CREDIT_ADDED',
          category: 'credits',
          title: 'كريدي',
          description: '10000 دج',
          timestamp: new Date().toISOString(),
          userId: 'gerant',
          actorUid: TENANT_A,
          source: 'online-crm',
          meta: { creditId: 'cred_revoked_1' }
        }]
      }
    );

    const pushCalls = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url) => {
      const s = String(url);
      if (s.includes('service_accounts/v1/jwk/securetoken')) {
        return new Response(JSON.stringify({ keys: [jwtA.publicJwk] }), { status: 200 });
      }
      if (s.startsWith('https://fcm.googleapis.com/fcm/send/')) {
        pushCalls.push(s);
        return new Response('', { status: 201 });
      }
      return origFetch(url);
    });

    try {
      const env = {
        VAPID_PUBLIC_KEY: vapidKeys.publicKey,
        VAPID_PRIVATE_KEY: vapidKeys.privateKey,
        STAFF_SESSION_SECRET: SESSION_SECRET,
        __firestoreClient: store.client
      };

      // Disabled user cannot even mint a staff-session token
      const disabledLogin = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/staff-session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtA.idToken}` },
          body: JSON.stringify({ action: 'login', staffId: 'staff_disabled', password: 'techPass123' })
        }),
        params: { route: 'staff-session' },
        env
      });
      expect(disabledLogin.status).toBe(403);

      const gerantToken = await signStaffSessionToken({ uid: TENANT_A, staffId: 'gerant', role: 'GERANT' }, { STAFF_SESSION_SECRET: SESSION_SECRET });
      const accToken = await signStaffSessionToken({ uid: TENANT_A, staffId: 'staff_acc', role: 'employee' }, { STAFF_SESSION_SECRET: SESSION_SECRET });

      // Live revoke credits.view from accountant -> gerant credit action must NOT push to accountant anymore
      store.employees.set('staff_acc', {
        ...accDoc,
        permissions: { ...accDoc.permissions, 'credits.view': false }
      });

      const revokedDispatch = await (await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/dispatch', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': gerantToken },
          body: JSON.stringify({
            notification: {
              id: 'ntf_revoked',
              activityId: 'act_revoked_1',
              entityId: 'cred_revoked_1',
              clientId: 802,
              idempotencyKey: 'idem_revoked',
              type: 'CREDIT_ADDED',
              title: 'كريدي',
              body: '10000 دج'
            }
          })
        }),
        params: { route: 'dispatch' },
        env
      })).json();
      expect(revokedDispatch.sentCount).toBe(0);
      expect(pushCalls).toHaveLength(0);

      // Disable accountant -> their active token is rejected with 403
      store.employees.set('staff_acc', { ...accDoc, status: 'معطل' });
      const disabledCall = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/dispatch', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': accToken },
          body: JSON.stringify({ notification: { id: 'ntf_x', type: 'CLIENT_CREATED', title: 'X', body: 'Y' } })
        }),
        params: { route: 'dispatch' },
        env
      });
      expect(disabledCall.status).toBe(403);

      // Delete accountant from Firestore -> rejected with 403
      store.employees.delete('staff_acc');
      const deletedCall = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/dispatch', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': accToken },
          body: JSON.stringify({ notification: { id: 'ntf_x2', type: 'CLIENT_CREATED', title: 'X', body: 'Y' } })
        }),
        params: { route: 'dispatch' },
        env
      });
      expect(deletedCall.status).toBe(403);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('prevents cross-employee device register/unregister hijacking and protects GERANT password against hardcoded admin bypass', async () => {
    const store = createInMemoryFirestore([gerantDoc, accDoc, techDoc], [
      { id: 'acc_device_1', uid: TENANT_A, staffId: 'staff_acc', active: true, subscription: await makeFakeSub('acc-1'), prefs: {} }
    ]);
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url) => {
      if (String(url).includes('service_accounts/v1/jwk/securetoken')) {
        return new Response(JSON.stringify({ keys: [jwtA.publicJwk] }), { status: 200 });
      }
      return origFetch(url);
    });

    try {
      const techToken = await signStaffSessionToken({ uid: TENANT_A, staffId: 'staff_tech', role: 'employee' }, { STAFF_SESSION_SECRET: SESSION_SECRET });
      const env = {
        VAPID_PUBLIC_KEY: vapidKeys.publicKey,
        VAPID_PRIVATE_KEY: vapidKeys.privateKey,
        STAFF_SESSION_SECRET: SESSION_SECRET,
        __firestoreClient: store.client
      };

      // Hardcoded 'admin' MUST NOT work when GERANT has a changed passwordHash
      const adminBypassAttempt = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/staff-session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtA.idToken}` },
          body: JSON.stringify({ action: 'login', staffId: 'gerant', password: 'admin' })
        }),
        params: { route: 'staff-session' },
        env
      });
      expect(adminBypassAttempt.status).toBe(401);

      // Tech cannot register a device claiming staff_acc ownership
      const hijackReg = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/register', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': techToken },
          body: JSON.stringify({
            deviceId: 'hijack_dev',
            staffId: 'staff_acc',
            subscription: await makeFakeSub('hijack')
          })
        }),
        params: { route: 'register' },
        env
      });
      expect(hijackReg.status).toBe(403);

      // Tech cannot unregister accountant's device
      const hijackUnreg = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/unregister', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': techToken },
          body: JSON.stringify({ deviceId: 'acc_device_1', remove: true })
        }),
        params: { route: 'unregister' },
        env
      });
      expect(hijackUnreg.status).toBe(403);
      expect(store.devices.has('acc_device_1')).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('enforces durable Firestore idempotency, retries transient 503 push errors, tombstones 410 gone devices, and fails closed in production without VAPID', async () => {
    const subRetry = await makeFakeSub('retry-endpoint');
    const subGone = await makeFakeSub('gone-endpoint');
    const devRetry = {
      id: 'dev_retry', uid: TENANT_A, staffId: 'staff_acc', active: true, removed: false,
      platform: 'Windows', permissionState: 'granted', endpoint: subRetry.endpoint, subscription: subRetry,
      prefs: { credits: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    const devGone = {
      id: 'dev_gone', uid: TENANT_A, staffId: 'staff_acc', active: true, removed: false,
      platform: 'Android', permissionState: 'granted', endpoint: subGone.endpoint, subscription: subGone,
      prefs: { credits: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    devRetry.deviceAttestation = await signDeviceAttestation(devRetry, { STAFF_SESSION_SECRET: SESSION_SECRET });
    devGone.deviceAttestation = await signDeviceAttestation(devGone, { STAFF_SESSION_SECRET: SESSION_SECRET });

    const store = createInMemoryFirestore(
      [gerantDoc, accDoc],
      [devRetry, devGone],
      {
        clients: [{ id: 803, fullName: 'عميل متانة', status: 'مؤكد' }],
        credits: [{ id: 'cred_dur_1', uid: TENANT_A, clientId: 803, totalAmount: 30000, paidAmount: 0, remainingAmount: 30000, status: 'غير مدفوع' }],
        activities: [{
          id: 'act_dur_1',
          clientId: 803,
          clientName: 'عميل متانة',
          type: 'CREDIT_ADDED',
          category: 'credits',
          title: 'كريدي',
          description: '30000 دج',
          timestamp: new Date().toISOString(),
          userId: 'gerant',
          actorUid: TENANT_A,
          source: 'online-crm',
          meta: { creditId: 'cred_dur_1' }
        }]
      }
    );

    let retryAttempt = 0;
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url) => {
      const s = String(url);
      if (s.includes('service_accounts/v1/jwk/securetoken')) {
        return new Response(JSON.stringify({ keys: [jwtA.publicJwk] }), { status: 200 });
      }
      if (s === 'https://fcm.googleapis.com/fcm/send/retry-endpoint') {
        retryAttempt++;
        if (retryAttempt === 1) return new Response('Service Unavailable', { status: 503 });
        return new Response('', { status: 201 });
      }
      if (s === 'https://fcm.googleapis.com/fcm/send/gone-endpoint') {
        return new Response('Gone', { status: 410 });
      }
      return origFetch(url);
    });

    try {
      const gerantToken = await signStaffSessionToken({ uid: TENANT_A, staffId: 'gerant', role: 'GERANT' }, { STAFF_SESSION_SECRET: SESSION_SECRET });
      const env = {
        VAPID_PUBLIC_KEY: vapidKeys.publicKey,
        VAPID_PRIVATE_KEY: vapidKeys.privateKey,
        STAFF_SESSION_SECRET: SESSION_SECRET,
        __firestoreClient: store.client,
        __retryDelayMs: 1
      };

      // 1st dispatch: dev_retry recovers on 2nd attempt; dev_gone returns 410 and is tombstoned cleanly
      const firstRes = await (await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/dispatch', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': gerantToken },
          body: JSON.stringify({
            notification: {
              id: 'ntf_dur_1',
              activityId: 'act_dur_1',
              entityId: 'cred_dur_1',
              clientId: 803,
              idempotencyKey: 'idem_durable_1',
              type: 'CREDIT_ADDED',
              title: 'كريدي',
              body: '30000 دج'
            }
          })
        }),
        params: { route: 'dispatch' },
        env
      })).json();

      expect(firstRes.ok).toBe(true);
      expect(firstRes.sentCount).toBe(1);
      expect(firstRes.goneDeviceIds).toEqual(['dev_gone']);
      expect(retryAttempt).toBe(2);
      const goneTombstone = store.devices.get('dev_gone');
      expect(goneTombstone).toBeTruthy();
      expect(goneTombstone.removed).toBe(true);
      expect(goneTombstone.active).toBe(false);
      expect(goneTombstone.subscription).toBeNull();
      expect(goneTombstone.staffId).toBe('');
      expect(store.idempotency.size).toBe(1);
      expect(store.outbox.size).toBe(1);

      // 2nd dispatch with same idempotencyKey -> deduplicated from Firestore even across a brand new request
      const secondRes = await (await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/dispatch', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': gerantToken },
          body: JSON.stringify({
            notification: {
              id: 'ntf_dur_1_dup',
              activityId: 'act_dur_1',
              entityId: 'cred_dur_1',
              clientId: 803,
              idempotencyKey: 'idem_durable_1',
              type: 'CREDIT_ADDED',
              title: 'كريدي',
              body: '30000 دج'
            }
          })
        }),
        params: { route: 'dispatch' },
        env
      })).json();
      expect(secondRes.deduplicated).toBe(true);
      expect(secondRes.sentCount).toBe(0);

      // Production Node server fails closed (503) if VAPID keys are missing
      const { EventEmitter } = await import('node:events');
      const prevNodeEnv = process.env.NODE_ENV;
      const prevPub = process.env.VAPID_PUBLIC_KEY;
      const prevPriv = process.env.VAPID_PRIVATE_KEY;
      process.env.NODE_ENV = 'production';
      delete process.env.VAPID_PUBLIC_KEY;
      delete process.env.VAPID_PRIVATE_KEY;
      try {
        const routes = {};
        attachPushApiMiddlewares({ use(p, h) { routes[p] = h; } }, { firestoreClient: store.client, ignoreDotEnv: true });
        const req = { method: 'GET', headers: {} };
        const res = new EventEmitter();
        let out = '';
        res.statusCode = 200;
        res.setHeader = vi.fn();
        res.end = (c) => { out += c || ''; res.emit('finish'); };
        await routes['/api/push/vapid-public-key'](req, res);
        expect(res.statusCode).toBe(503);
        expect(JSON.parse(out).error).toBeTruthy();
      } finally {
        process.env.NODE_ENV = prevNodeEnv;
        if (prevPub !== undefined) process.env.VAPID_PUBLIC_KEY = prevPub;
        if (prevPriv !== undefined) process.env.VAPID_PRIVATE_KEY = prevPriv;
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('enforces client switchStaffDirectly RBAC & clears runtime notification tokens on logout/switch, plus safe deep-link deleted-entity UX', async () => {
    await import('../../src/business/actions/staffActions.js');

    setCurrentUser({ uid: TENANT_A, email: 'admin@progilic.dz', role: 'gerant', isEmployee: false });
    setStaffUsers([gerantDoc, accDoc, techDoc, disabledDoc], TENANT_A);
    setClients([{ id: 700, fullName: 'عميل قائم', status: 'مؤكد' }]);
    updateState({ view: 'dashboard', tab: 'overview', selId: null });

    // Non-gerant employee trying to use switchStaffDirectly must be blocked immediately
    setCurrentStaffUser(techDoc, TENANT_A);
    setStaffSessionToken('tech.token');
    expect(await window.switchStaffDirectly('gerant')).toBe(false);
    expect(S.currentStaffUser.id).toBe('staff_tech');
    expect(getStaffSessionToken()).toBe('tech.token');

    // Authorized GERANT cannot switch to disabled employee
    setCurrentStaffUser(gerantDoc, TENANT_A);
    expect(await window.switchStaffDirectly('staff_disabled')).toBe(false);

    // Authorized GERANT switching clears previous staffSessionToken cleanly
    setStaffSessionToken('gerant.token');
    expect(await window.switchStaffDirectly('staff_acc')).toBe(true);
    expect(S.currentStaffUser.id).toBe('staff_acc');
    expect(getStaffSessionToken()).toBe('');

    // Logout clears state and opens portal
    window.logoutStaff();
    expect(S.currentStaffUser).toBeNull();
    expect(S.showStaffPortal).toBe(true);

    // Deep link to a deleted client falls back cleanly to client list instead of failing silently
    setCurrentStaffUser(accDoc, TENANT_A);
    const deletedRes = await handleNotificationDeepLink({
      view: 'detail',
      clientId: 999999,
      tab: 'overview'
    });
    expect(deletedRes).toBe(false);
    expect(S.view).toBe('list');
  });

  it('applies per-tenant rate limiting cleanly (429 with Retry-After)', async () => {
    const store = createInMemoryFirestore([gerantDoc], []);
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url) => {
      if (String(url).includes('service_accounts/v1/jwk/securetoken')) {
        return new Response(JSON.stringify({ keys: [jwtB.publicJwk] }), { status: 200 });
      }
      return origFetch(url);
    });

    try {
      const env = {
        VAPID_PUBLIC_KEY: vapidKeys.publicKey,
        VAPID_PRIVATE_KEY: vapidKeys.privateKey,
        STAFF_SESSION_SECRET: SESSION_SECRET,
        __firestoreClient: store.client
      };
      let lastResp = null;
      for (let i = 0; i < 22; i++) {
        lastResp = await onPushRouteRequest({
          request: new Request('https://crm.test/api/push/staff-session', {
            method: 'POST',
            headers: { Authorization: `Bearer ${jwtB.idToken}` },
            body: JSON.stringify({ action: 'login', staffId: 'gerant', password: 'wrong' })
          }),
          params: { route: 'staff-session' },
          env
        });
      }
      expect(lastResp.status).toBe(429);
      expect(Number(lastResp.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('blocks view-only employees from emitting notifications and rejects missing/synthetic activities or missing business entities', async () => {
    const viewOnlyPwd = hashPassword('viewOnly123');
    const viewOnlyStaff = {
      id: 'staff_viewer',
      tenantId: TENANT_A,
      role: 'employee',
      status: 'نشط',
      fullName: 'مراقب عرض فقط',
      passwordHash: viewOnlyPwd.hash,
      passwordSalt: viewOnlyPwd.salt,
      permissions: {
        'credits.view': true,
        'clients.view': true,
        'tasks.view': true,
        'issues.view': true,
        'contacts.view_history': true,
        'programs.view': true,
        'features.view': true,
        'backup.view': true
      }
    };
    const gerantSub = await makeFakeSub('gerant-watch');
    const devGerant = {
      id: 'dev_gerant', uid: TENANT_A, staffId: 'gerant', active: true, removed: false,
      platform: 'Windows', permissionState: 'granted', endpoint: gerantSub.endpoint, subscription: gerantSub,
      prefs: { credits: true, clients: true, tasks: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    devGerant.deviceAttestation = await signDeviceAttestation(devGerant, { STAFF_SESSION_SECRET: SESSION_SECRET });

    const store = createInMemoryFirestore(
      [gerantDoc, viewOnlyStaff],
      [devGerant],
      {
        activities: [
          {
            id: 'act_sync_ignored',
            clientId: 900,
            type: 'CLIENT_CREATED',
            title: 'مزامنة',
            description: 'مزامنة',
            timestamp: new Date().toISOString(),
            userId: 'gerant',
            actorUid: TENANT_A,
            source: 'crm-sync'
          },
          {
            id: 'act_missing_credit',
            clientId: 900,
            type: 'CREDIT_ADDED',
            title: 'كريدي وهمي',
            description: 'وهمي',
            timestamp: new Date().toISOString(),
            userId: 'gerant',
            actorUid: TENANT_A,
            source: 'online-crm',
            meta: { creditId: 'cred_does_not_exist' }
          }
        ]
      }
    );

    const pushCalls = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url) => {
      const s = String(url);
      if (s.includes('service_accounts/v1/jwk/securetoken')) {
        return new Response(JSON.stringify({ keys: [jwtA.publicJwk] }), { status: 200 });
      }
      if (s.startsWith('https://fcm.googleapis.com/fcm/send/')) {
        pushCalls.push(s);
        return new Response('', { status: 201 });
      }
      return origFetch(url);
    });

    try {
      const viewerToken = await signStaffSessionToken({ uid: TENANT_A, staffId: 'staff_viewer', role: 'employee' }, { STAFF_SESSION_SECRET: SESSION_SECRET });
      const gerantToken = await signStaffSessionToken({ uid: TENANT_A, staffId: 'gerant', role: 'GERANT' }, { STAFF_SESSION_SECRET: SESSION_SECRET });
      const env = {
        VAPID_PUBLIC_KEY: vapidKeys.publicKey,
        VAPID_PRIVATE_KEY: vapidKeys.privateKey,
        STAFF_SESSION_SECRET: SESSION_SECRET,
        __firestoreClient: store.client
      };

      // View-only staff MUST be blocked (403) across every domain event even with full *.view rights
      for (const evtType of ['CREDIT_ADDED', 'CLIENT_CREATED', 'TASK_ADDED', 'ISSUE_ADDED', 'CONTACT_ADDED']) {
        const resp = await onPushRouteRequest({
          request: new Request('https://crm.test/api/push/dispatch', {
            method: 'POST',
            headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': viewerToken },
            body: JSON.stringify({ notification: { id: `ntf_v_${evtType}`, type: evtType, title: 'T', body: 'B' } })
          }),
          params: { route: 'dispatch' },
          env
        });
        expect(resp.status).toBe(403);
      }

      // Missing activityId -> 403
      const noAct = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/dispatch', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': gerantToken },
          body: JSON.stringify({ notification: { id: 'ntf_no_act', type: 'CLIENT_CREATED', title: 'T', body: 'B' } })
        }),
        params: { route: 'dispatch' },
        env
      });
      expect(noAct.status).toBe(403);

      // crm-sync activity -> 403
      const syncAct = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/dispatch', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': gerantToken },
          body: JSON.stringify({ notification: { id: 'ntf_sync', activityId: 'act_sync_ignored', type: 'CLIENT_CREATED', title: 'T', body: 'B' } })
        }),
        params: { route: 'dispatch' },
        env
      });
      expect(syncAct.status).toBe(403);

      // Activity doc exists, but underlying credits/cred_does_not_exist doc missing -> 403
      const fakeEntity = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/dispatch', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': gerantToken },
          body: JSON.stringify({ notification: { id: 'ntf_no_ent', activityId: 'act_missing_credit', type: 'CREDIT_ADDED', clientId: 900, entityId: 'cred_does_not_exist', title: 'T', body: 'B' } })
        }),
        params: { route: 'dispatch' },
        env
      });
      expect(fakeEntity.status).toBe(403);
      expect(pushCalls).toHaveLength(0);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('rejects tampered or un-attested pushDevices, isolates notifications/devices API per X-Staff-Session, and recovers partial outbox without duplicates', async () => {
    const accSub = await makeFakeSub('acc-clean');
    const tamperedSub = await makeFakeSub('tampered-dev');
    const flakySub = await makeFakeSub('acc-flaky');

    const devClean = {
      id: 'dev_clean', uid: TENANT_A, staffId: 'staff_acc', active: true, removed: false,
      platform: 'Windows', deviceLabel: 'Acc PC', permissionState: 'granted', endpoint: accSub.endpoint, subscription: accSub,
      prefs: { credits: true, clients: true, muteSensitiveOnLockScreen: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    devClean.deviceAttestation = await signDeviceAttestation(devClean, { STAFF_SESSION_SECRET: SESSION_SECRET });

    // Attestation was signed for staff_tech, then tampered in DB to staff_acc -> MUST be rejected!
    const devTampered = {
      id: 'dev_tampered', uid: TENANT_A, staffId: 'staff_tech', active: true, removed: false,
      platform: 'Linux', deviceLabel: 'Tampered PC', permissionState: 'granted', endpoint: tamperedSub.endpoint, subscription: tamperedSub,
      prefs: { credits: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    devTampered.deviceAttestation = await signDeviceAttestation(devTampered, { STAFF_SESSION_SECRET: SESSION_SECRET });
    devTampered.staffId = 'staff_acc';

    const devFlaky = {
      id: 'dev_flaky', uid: TENANT_A, staffId: 'staff_tech', active: true, removed: false,
      platform: 'Android', deviceLabel: 'Tech Mobile', permissionState: 'granted', endpoint: flakySub.endpoint, subscription: flakySub,
      prefs: { clients: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    devFlaky.deviceAttestation = await signDeviceAttestation(devFlaky, { STAFF_SESSION_SECRET: SESSION_SECRET });

    const store = createInMemoryFirestore(
      [gerantDoc, accDoc, techDoc],
      [devClean, devTampered, devFlaky],
      {
        clients: [{ id: 901, fullName: 'شركة الوفاء', status: 'مؤكد' }],
        credits: [{ id: 'cred_iso_1', uid: TENANT_A, clientId: 901, totalAmount: 95000, paidAmount: 0, remainingAmount: 95000, status: 'غير مدفوع' }],
        activities: [
          {
            id: 'act_cred_iso',
            clientId: 901,
            clientName: 'شركة الوفاء',
            type: 'CREDIT_ADDED',
            title: 'تسجيل كريدي 95,000 دج',
            description: '95,000 دج - هاتف 0550123456',
            timestamp: new Date().toISOString(),
            userId: 'gerant',
            actorUid: TENANT_A,
            source: 'online-crm',
            meta: { creditId: 'cred_iso_1' }
          },
          {
            id: 'act_cli_rec',
            clientId: 901,
            clientName: 'شركة الوفاء',
            type: 'CLIENT_CREATED',
            title: 'إضافة عميل شركة الوفاء',
            description: 'عميل جديد',
            timestamp: new Date().toISOString(),
            userId: 'gerant',
            actorUid: TENANT_A,
            source: 'online-crm',
            meta: {}
          }
        ],
        notifications: [
          {
            id: 'ntf_staff_priv',
            uid: TENANT_A,
            activityId: 'act_admin_x',
            idempotencyKey: 'idem_admin_x',
            type: 'STAFF_EDITED',
            category: 'admin',
            requiredPerm: 'users.view',
            actorStaffId: 'gerant',
            title: 'تعديل صلاحية موظف',
            body: 'تعديل إداري سري',
            safeBody: 'تحديث إداري',
            priority: 'high',
            readByStaffIds: [],
            dismissedByStaffIds: [],
            createdAt: new Date().toISOString()
          }
        ]
      }
    );

    const pushLog = [];
    let flakyShouldFail = true;
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url) => {
      const s = String(url);
      if (s.includes('service_accounts/v1/jwk/securetoken')) {
        return new Response(JSON.stringify({ keys: [jwtA.publicJwk] }), { status: 200 });
      }
      if (s === accSub.endpoint || s === tamperedSub.endpoint) {
        pushLog.push(s);
        return new Response('', { status: 201 });
      }
      if (s === flakySub.endpoint) {
        if (flakyShouldFail) return new Response('Temporary Failure', { status: 503 });
        pushLog.push(s);
        return new Response('', { status: 201 });
      }
      return origFetch(url);
    });

    try {
      const gerantToken = await signStaffSessionToken({ uid: TENANT_A, staffId: 'gerant', role: 'GERANT' }, { STAFF_SESSION_SECRET: SESSION_SECRET });
      const accToken = await signStaffSessionToken({ uid: TENANT_A, staffId: 'staff_acc', role: 'employee' }, { STAFF_SESSION_SECRET: SESSION_SECRET });
      const techToken = await signStaffSessionToken({ uid: TENANT_A, staffId: 'staff_tech', role: 'employee' }, { STAFF_SESSION_SECRET: SESSION_SECRET });

      const env = {
        VAPID_PUBLIC_KEY: vapidKeys.publicKey,
        VAPID_PRIVATE_KEY: vapidKeys.privateKey,
        STAFF_SESSION_SECRET: SESSION_SECRET,
        CRON_SECRET: 'cron-secret-key-at-least-16',
        __firestoreClient: store.client,
        __retryDelayMs: 1
      };

      // 1. Dispatch CREDIT_ADDED -> devClean receives push; devTampered excluded cleanly
      const credDisp = await (await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/dispatch', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': gerantToken },
          body: JSON.stringify({
            notification: {
              id: 'ntf_cred_iso',
              activityId: 'act_cred_iso',
              idempotencyKey: 'idem_cred_iso',
              type: 'CREDIT_ADDED',
              clientId: 901,
              entityId: 'cred_iso_1',
              title: 'تسجيل كريدي',
              body: '95,000 دج'
            }
          })
        }),
        params: { route: 'dispatch' },
        env
      })).json();
      expect(credDisp.sentCount).toBe(1);
      expect(pushLog).toEqual([accSub.endpoint]);
      const tamperedReason = credDisp.evaluatedRecipients.find((r) => r.deviceId === 'dev_tampered')?.reason;
      expect(tamperedReason).toBe('invalid_device_attestation');

      // 2. Server-mediated GET /api/push/notifications enforces strict RBAC + redaction per caller
      const accFeed = await (await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/notifications', {
          method: 'GET',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': accToken }
        }),
        params: { route: 'notifications' },
        env
      })).json();
      expect(accFeed.ok).toBe(true);
      expect(accFeed.notifications.map((n) => n.id)).toEqual(['ntf_cred_iso']); // Cannot see admin STAFF_EDITED!
      expect(accFeed.notifications[0].body).not.toContain('95,000'); // Redacted because clients.view_sensitive=false!

      const techFeed = await (await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/notifications', {
          method: 'GET',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': techToken }
        }),
        params: { route: 'notifications' },
        env
      })).json();
      expect(techFeed.notifications).toHaveLength(0); // Tech cannot see CREDIT_ADDED or STAFF_EDITED

      // Tech trying to mark Accountant's credit notification as read MUST get 403
      const techMarkForbidden = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/notifications-state', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': techToken },
          body: JSON.stringify({ action: 'read', notificationId: 'ntf_cred_iso' })
        }),
        params: { route: 'notifications-state' },
        env
      });
      expect(techMarkForbidden.status).toBe(403);

      // Accountant CAN mark read; stored server-side strictly under staff_acc
      const accMarkOk = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/notifications-state', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': accToken },
          body: JSON.stringify({ action: 'read', notificationId: 'ntf_cred_iso' })
        }),
        params: { route: 'notifications-state' },
        env
      });
      expect(accMarkOk.status).toBe(200);
      expect(store.notifications.get('ntf_cred_iso').readByStaffIds).toEqual(['staff_acc']);

      // 3. GET /api/push/devices scopes devices & strips crypto keys/attestation
      const techDevicesRes = await (await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/devices', {
          method: 'GET',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': techToken }
        }),
        params: { route: 'devices' },
        env
      })).json();
      expect(techDevicesRes.devices).toHaveLength(1);
      expect(techDevicesRes.devices[0].id).toBe('dev_flaky');
      expect(techDevicesRes.devices[0].subscription).toBeUndefined();
      expect(techDevicesRes.devices[0].deviceAttestation).toBeUndefined();

      // 4. Outbox Recovery: dispatch CLIENT_CREATED -> devClean succeeds, devFlaky fails (outbox partial)
      pushLog.length = 0;
      const partialDisp = await (await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/dispatch', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': gerantToken },
          body: JSON.stringify({
            notification: {
              id: 'ntf_partial_1',
              activityId: 'act_cli_rec',
              idempotencyKey: 'idem_partial_1',
              type: 'CLIENT_CREATED',
              clientId: 901,
              title: 'إضافة عميل جديد',
              body: 'شركة الوفاء'
            }
          })
        }),
        params: { route: 'dispatch' },
        env
      })).json();
      expect(partialDisp.outboxStatus).toBe('partial');
      expect(partialDisp.deliveredDeviceIds).toEqual(['dev_clean']);
      expect(pushLog).toEqual([accSub.endpoint]);

      // Recover outbox after flaky endpoint comes back online -> sends ONLY to devFlaky, NOT devClean!
      flakyShouldFail = false;
      pushLog.length = 0;
      const recRes = await runOutboxRecoveryForTenant({
        uid: TENANT_A,
        idToken: jwtA.idToken,
        firestoreClient: store.client,
        getVapidConfig: () => ({ publicKey: vapidKeys.publicKey, privateKey: vapidKeys.privateKey }),
        sendPushNotification: async (sub, payload) => {
          const r = await fetch(sub.endpoint, { method: 'POST', body: payload });
          if (!r.ok) {
            const err = new Error('HTTP_' + r.status);
            err.statusCode = r.status;
            throw err;
          }
        },
        envSecrets: { STAFF_SESSION_SECRET: SESSION_SECRET },
        retryDelayMs: 1
      });
      expect(recRes.ok).toBe(true);
      expect(recRes.sentCount).toBe(1);
      expect(pushLog).toEqual([flakySub.endpoint]); // Zero duplicate send to devClean!
      const outboxRec = Array.from(store.outbox.values()).find((o) => o.notificationId === 'ntf_partial_1');
      expect(outboxRec.status).toBe('completed');
      expect(outboxRec.deliveredDeviceIds).toEqual(['dev_clean', 'dev_flaky']);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('keeps public/ free of PII exports or debug screenshots and enforces hardened Firestore rules invariants', () => {
    const publicAiStudioDir = path.resolve('public/assets/aistudio');
    const aiStudioFiles = fs.readdirSync(publicAiStudioDir).filter((f) => !f.startsWith('IMG_') && !f.startsWith('Screenshot_'));
    expect(aiStudioFiles).toEqual(['progilic-logo-p.png']);

    const publicRootFiles = fs.readdirSync(path.resolve('public')).filter((f) => fs.statSync(path.resolve('public', f)).isFile());
    expect(publicRootFiles.sort()).toEqual(['manifest.webmanifest', 'sw.js']);

    const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
    expect(rules).toContain('function isValidHex64(val)');
    expect(rules).toContain('isValidHex64(data.deviceAttestation)');
    expect(rules).toContain('exists(/databases/$(database)/documents/users/$(userId)/activities/$(incoming().activityId))');
    expect(rules).toContain('incoming().readByStaffIds.hasAll(existing().readByStaffIds)');
    expect(rules).toContain('incoming().deliveredDeviceIds.hasAll(existing().deliveredDeviceIds)');
    expect(rules).toContain("'sessionVersion'");
    expect(rules).toContain("'leaseOwner'");
    expect(rules).toContain("'leaseUntil'");
    expect(rules.match(/allow delete:\s*if false;/g)?.length || 0).toBeGreaterThanOrEqual(5);
  });

  it('revokes stale X-Staff-Session tokens immediately when sessionVersion is bumped or /api/push/staff-session action=revoke is invoked', async () => {
    const store = createInMemoryFirestore([gerantDoc, accDoc, techDoc], []);
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url) => {
      if (String(url).includes('service_accounts/v1/jwk/securetoken')) {
        return new Response(JSON.stringify({ keys: [jwtA.publicJwk] }), { status: 200 });
      }
      return origFetch(url);
    });

    try {
      const env = {
        VAPID_PUBLIC_KEY: vapidKeys.publicKey,
        VAPID_PRIVATE_KEY: vapidKeys.privateKey,
        STAFF_SESSION_SECRET: SESSION_SECRET,
        __firestoreClient: store.client
      };

      // Login as accountant -> gets session token at sv=0
      const loginRes = await (await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/staff-session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtA.idToken}` },
          body: JSON.stringify({ action: 'login', staffId: 'staff_acc', password: 'accPass123' })
        }),
        params: { route: 'staff-session' },
        env
      })).json();
      expect(loginRes.ok).toBe(true);
      const staleAccToken = loginRes.staffSessionToken;

      // Token works while sv matches Firestore doc (0 == 0)
      const okBefore = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/notifications', {
          method: 'GET',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': staleAccToken }
        }),
        params: { route: 'notifications' },
        env
      });
      expect(okBefore.status).toBe(200);

      // Non-privileged colleague cannot revoke accountant's session
      const techToken = await signStaffSessionToken({ uid: TENANT_A, staffId: 'staff_tech', role: 'employee', sessionVersion: 0 }, { STAFF_SESSION_SECRET: SESSION_SECRET });
      const forbiddenRevoke = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/staff-session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': techToken },
          body: JSON.stringify({ action: 'revoke', targetStaffId: 'staff_acc' })
        }),
        params: { route: 'staff-session' },
        env
      });
      expect(forbiddenRevoke.status).toBe(403);

      // Gerant revokes accountant session cleanly via endpoint
      const gerantToken = await signStaffSessionToken({ uid: TENANT_A, staffId: 'gerant', role: 'GERANT', sessionVersion: 0 }, { STAFF_SESSION_SECRET: SESSION_SECRET });
      const revokeRes = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/staff-session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': gerantToken },
          body: JSON.stringify({ action: 'revoke', targetStaffId: 'staff_acc' })
        }),
        params: { route: 'staff-session' },
        env
      });
      expect(revokeRes.status).toBe(200);
      expect((await revokeRes.json()).sessionVersion).toBe(1);

      // Stale token MUST now be rejected with 401 SESSION_REVOKED
      const rejectedAfter = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/notifications', {
          method: 'GET',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': staleAccToken }
        }),
        params: { route: 'notifications' },
        env
      });
      expect(rejectedAfter.status).toBe(401);
      expect((await rejectedAfter.json()).code).toBe('SESSION_REVOKED');

      // Re-login mints fresh token at sv=1 which succeeds
      const reLogin = await (await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/staff-session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtA.idToken}` },
          body: JSON.stringify({ action: 'login', staffId: 'staff_acc', password: 'accPass123' })
        }),
        params: { route: 'staff-session' },
        env
      })).json();
      const freshOk = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/notifications', {
          method: 'GET',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': reLogin.staffSessionToken }
        }),
        params: { route: 'notifications' },
        env
      });
      expect(freshOk.status).toBe(200);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('synchronizes category and privacy preferences across active peer devices of the same employee', async () => {
    const winSub = await makeFakeSub('acc-win');
    const mobSub = await makeFakeSub('acc-mob');
    const techSub = await makeFakeSub('tech-other');

    const devWin = {
      id: 'dev_win', uid: TENANT_A, staffId: 'staff_acc', active: true, removed: false,
      platform: 'Windows', permissionState: 'granted', endpoint: winSub.endpoint, subscription: winSub,
      prefs: { credits: true, clients: true, muteSensitiveOnLockScreen: true, soundEnabled: true },
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    const devMob = {
      id: 'dev_mob', uid: TENANT_A, staffId: 'staff_acc', active: true, removed: false,
      platform: 'Android', permissionState: 'granted', endpoint: mobSub.endpoint, subscription: mobSub,
      prefs: { credits: true, clients: true, muteSensitiveOnLockScreen: true, soundEnabled: false },
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    const devTech = {
      id: 'dev_tech_peer', uid: TENANT_A, staffId: 'staff_tech', active: true, removed: false,
      platform: 'Android', permissionState: 'granted', endpoint: techSub.endpoint, subscription: techSub,
      prefs: { credits: true, clients: true, muteSensitiveOnLockScreen: true },
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    devWin.deviceAttestation = await signDeviceAttestation(devWin, { STAFF_SESSION_SECRET: SESSION_SECRET });
    devMob.deviceAttestation = await signDeviceAttestation(devMob, { STAFF_SESSION_SECRET: SESSION_SECRET });
    devTech.deviceAttestation = await signDeviceAttestation(devTech, { STAFF_SESSION_SECRET: SESSION_SECRET });

    const store = createInMemoryFirestore([gerantDoc, accDoc, techDoc], [devWin, devMob, devTech]);
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url) => {
      if (String(url).includes('service_accounts/v1/jwk/securetoken')) {
        return new Response(JSON.stringify({ keys: [jwtA.publicJwk] }), { status: 200 });
      }
      return origFetch(url);
    });

    try {
      const accToken = await signStaffSessionToken({ uid: TENANT_A, staffId: 'staff_acc', role: 'employee' }, { STAFF_SESSION_SECRET: SESSION_SECRET });
      const env = {
        VAPID_PUBLIC_KEY: vapidKeys.publicKey,
        VAPID_PRIVATE_KEY: vapidKeys.privateKey,
        STAFF_SESSION_SECRET: SESSION_SECRET,
        __firestoreClient: store.client
      };

      const regRes = await (await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/register', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtA.idToken}`, 'X-Staff-Session': accToken },
          body: JSON.stringify({
            deviceId: 'dev_win',
            staffId: 'staff_acc',
            subscription: winSub,
            syncAllStaffDevices: true,
            prefs: { credits: false, clients: true, muteSensitiveOnLockScreen: false, soundEnabled: true }
          })
        }),
        params: { route: 'register' },
        env
      })).json();

      expect(regRes.ok).toBe(true);
      expect(regRes.syncedPeerDevicesCount).toBe(1);
      expect(store.devices.get('dev_mob').prefs.credits).toBe(false);
      expect(store.devices.get('dev_mob').prefs.muteSensitiveOnLockScreen).toBe(false);
      // Preserves device-local sound preference on peer device and never touches another staff member's device
      expect(store.devices.get('dev_mob').prefs.soundEnabled).toBe(false);
      expect(store.devices.get('dev_tech_peer').prefs.credits).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('prevents concurrent outbox recovery workers from double-sending via optimistic updateTime lease locking', async () => {
    const accSub = await makeFakeSub('acc-lease');
    const devAcc = {
      id: 'dev_acc_lease', uid: TENANT_A, staffId: 'staff_acc', active: true, removed: false,
      platform: 'Windows', permissionState: 'granted', endpoint: accSub.endpoint, subscription: accSub,
      prefs: { clients: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    devAcc.deviceAttestation = await signDeviceAttestation(devAcc, { STAFF_SESSION_SECRET: SESSION_SECRET });

    const notif = {
      id: 'ntf_lease_1',
      uid: TENANT_A,
      activityId: 'act_lease_1',
      idempotencyKey: 'idem_lease_1',
      type: 'CLIENT_CREATED',
      category: 'clients',
      requiredPerm: 'clients.view',
      actorStaffId: 'gerant',
      title: 'إضافة عميل',
      body: 'عميل جديد',
      safeBody: 'عميل جديد',
      priority: 'normal',
      createdAt: new Date().toISOString()
    };
    const store = createInMemoryFirestore([gerantDoc, accDoc], [devAcc], { notifications: [notif] });

    // Seed versioned outbox record and wrap store client with optimistic updateTime precondition checks
    const versions = new Map([['out_lease_1', '2026-12-07T00:00:00.000Z']]);
    let versionCounter = 1;
    store.outbox.set('out_lease_1', {
      id: 'out_lease_1',
      uid: TENANT_A,
      notificationId: 'ntf_lease_1',
      idempotencyKey: 'idem_lease_1',
      type: 'CLIENT_CREATED',
      category: 'clients',
      actorStaffId: 'gerant',
      status: 'partial',
      attempts: 1,
      sentCount: 0,
      skippedCount: 0,
      failedCount: 1,
      deliveredDeviceIds: [],
      goneDeviceIds: [],
      leaseOwner: '',
      leaseUntil: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });

    const casClient = {
      ...store.client,
      async getDocumentWithMeta(docPath) {
        const data = await store.client.getDocument(docPath);
        if (!data) return null;
        const docId = docPath.split('/').pop();
        return { data, updateTime: versions.get(docId) || 'v0' };
      },
      async setDocument(docPath, data, idToken, options = {}) {
        const docId = docPath.split('/').pop();
        if (options?.updateTime && versions.get(docId) !== options.updateTime) {
          const err = new Error('PRECONDITION_FAILED');
          err.code = 'PRECONDITION_FAILED';
          err.status = 409;
          throw err;
        }
        versions.set(docId, `2026-12-07T00:00:0${++versionCounter}.000Z`);
        return store.client.setDocument(docPath, data, idToken);
      }
    };

    const deliveredEndpoints = [];
    const sendFn = async (sub) => {
      await new Promise((r) => setTimeout(r, 10));
      deliveredEndpoints.push(sub.endpoint);
    };

    const [res1, res2] = await Promise.all([
      runOutboxRecoveryForTenant({
        uid: TENANT_A,
        idToken: jwtA.idToken,
        firestoreClient: casClient,
        getVapidConfig: () => ({ publicKey: vapidKeys.publicKey, privateKey: vapidKeys.privateKey }),
        sendPushNotification: sendFn,
        envSecrets: { STAFF_SESSION_SECRET: SESSION_SECRET },
        retryDelayMs: 1,
        workerId: 'worker_A'
      }),
      runOutboxRecoveryForTenant({
        uid: TENANT_A,
        idToken: jwtA.idToken,
        firestoreClient: casClient,
        getVapidConfig: () => ({ publicKey: vapidKeys.publicKey, privateKey: vapidKeys.privateKey }),
        sendPushNotification: sendFn,
        envSecrets: { STAFF_SESSION_SECRET: SESSION_SECRET },
        retryDelayMs: 1,
        workerId: 'worker_B'
      })
    ]);

    expect(deliveredEndpoints).toEqual([accSub.endpoint]);
    expect(res1.sentCount + res2.sentCount).toBe(1);
    const finalOutbox = store.outbox.get('out_lease_1');
    expect(finalOutbox.status).toBe('completed');
    expect(finalOutbox.leaseOwner).toBe('');
    expect(finalOutbox.leaseUntil).toBe('');
  });

  it('queues offline live activities cleanly without extra Firestore fields and dispatches push after recovery sync', async () => {
    const configMod = await import('../../src/firebase/config.js');
    const firebaseMod = await import('../../src/firebase/service.js');
    const timelineMod = await import('../../src/business/timelineService.js');
    const notifMod = await import('../../src/business/notificationService.js');
    const pushCoreMod = await import('../../server/pushCore.js');

    timelineMod.resetTimelineSyncGuards(TENANT_A);
    setCurrentUser({ uid: TENANT_A, email: 'admin@progilic.dz', role: 'gerant', isEmployee: false });
    setCurrentStaffUser(gerantDoc, TENANT_A);
    setStaffUsers([gerantDoc, accDoc], TENANT_A);
    notifMod.setStaffSessionToken('mock-staff-jwt');

    const origAuthCurDesc = Object.getOwnPropertyDescriptor(configMod.auth, 'currentUser')
      || Object.getOwnPropertyDescriptor(Object.getPrototypeOf(configMod.auth), 'currentUser');
    Object.defineProperty(configMod.auth, 'currentUser', {
      configurable: true,
      get: () => ({ uid: TENANT_A, email: 'admin@progilic.dz', getIdToken: async () => jwtA.idToken })
    });

    const savedActivities = [];
    const saveSpy = vi.spyOn(firebaseMod, 'saveTenantActivity').mockImplementation(async (_uid, act) => {
      if (navigator.onLine === false) {
        throw new Error('offline');
      }
      savedActivities.push(act);
      return act.id;
    });

    const pushDispatches = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url, init) => {
      const s = String(url);
      if (s.includes('/api/push/dispatch')) {
        pushDispatches.push(JSON.parse(init.body));
        return new Response(JSON.stringify({ ok: true, sentCount: 1 }), { status: 200 });
      }
      return origFetch(url, init);
    });

    const origOnlineDescriptor = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine');
    let simulatedOnline = false;
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      get: () => simulatedOnline
    });

    try {
      // Simulate offline client edit
      const actId = await timelineMod.logActivity(801, 'CLIENT_CREATED', 'إضافة عميل أوفلاين', 'وصف اوفلاين', { clientName: 'عميل اوفلاين' });
      expect(actId).toBeTruthy();
      expect(savedActivities).toHaveLength(0);
      expect(pushDispatches).toHaveLength(0);

      // Reconnect -> syncPendingActivities persists clean activity doc + triggers deferred push dispatch
      simulatedOnline = true;
      const synced = await timelineMod.syncPendingActivities(TENANT_A);
      expect(synced).toBe(true);
      await new Promise((r) => setTimeout(r, 20));

      expect(savedActivities).toHaveLength(1);
      expect(Object.keys(savedActivities[0])).not.toContain('pendingPush');
      expect(pushDispatches).toHaveLength(1);
      expect(pushDispatches[0].notification.activityId).toBe(actId);

      // Verify server-side dispatch window: 3h old 'local' offline activity succeeds while 3h old 'online-crm' fails
      const threeHoursAgoIso = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
      const offlineStore = createInMemoryFirestore([gerantDoc], [], {
        activities: [
          { id: 'act_offline_3h', type: 'CLIENT_CREATED', clientId: 801, userId: 'gerant', actorUid: TENANT_A, source: 'local', timestamp: threeHoursAgoIso, meta: {} },
          { id: 'act_online_3h', type: 'CLIENT_CREATED', clientId: 801, userId: 'gerant', actorUid: TENANT_A, source: 'online-crm', timestamp: threeHoursAgoIso, meta: {} }
        ]
      });
      const okLocal = await pushCoreMod.verifyActivityForDispatch({
        uid: TENANT_A,
        rawNotif: { activityId: 'act_offline_3h', type: 'CLIENT_CREATED', clientId: 801 },
        callerStaff: gerantDoc,
        idToken: jwtA.idToken,
        firestoreClient: offlineStore.client
      });
      expect(okLocal.ok).toBe(true);

      const staleOnline = await pushCoreMod.verifyActivityForDispatch({
        uid: TENANT_A,
        rawNotif: { activityId: 'act_online_3h', type: 'CLIENT_CREATED', clientId: 801 },
        callerStaff: gerantDoc,
        idToken: jwtA.idToken,
        firestoreClient: offlineStore.client
      });
      expect(staleOnline.ok).toBe(false);
      expect(staleOnline.status).toBe(403);
    } finally {
      if (origAuthCurDesc) {
        Object.defineProperty(configMod.auth, 'currentUser', origAuthCurDesc);
      } else {
        delete configMod.auth.currentUser;
      }
      if (origOnlineDescriptor) {
        Object.defineProperty(Navigator.prototype, 'onLine', origOnlineDescriptor);
      } else {
        delete navigator.onLine;
      }
      saveSpy.mockRestore();
      globalThis.fetch = origFetch;
      timelineMod.resetTimelineSyncGuards(TENANT_A);
    }
  });
});

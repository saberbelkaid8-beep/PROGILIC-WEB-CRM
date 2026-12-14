// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest';
import { onRequest as onPushRouteRequest } from '../../functions/api/push/[route].js';
import { executeOutboxDelivery } from '../../server/pushCore.js';
import { hashStaffPasswordEdge, signStaffSessionToken, signDeviceAttestation } from '../../server/staffSession.js';
import { S, setCurrentStaffUser, setCurrentUser, setStaffUsers, updateState } from '../../src/state/store.js';

const TENANT_UID = 'tenant_pwa_1';
const SESSION_SECRET = 'pwa-session-test-secret-at-least-32-chars!!';

let jwtSigner;
let vapidKeys;

function bytesToBase64Url(bytes) {
  return Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function createRsaJwt(uid) {
  const kid = `pwa-kid-${Date.now()}`;
  const { publicKey, privateKey } = await webcrypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify']
  );
  const pubJwk = await webcrypto.subtle.exportKey('jwk', publicKey);
  pubJwk.kid = kid;
  pubJwk.alg = 'RS256';
  pubJwk.use = 'sig';

  const nowSec = Math.floor(Date.now() / 1000);
  const header = bytesToBase64Url(Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid })));
  const payload = bytesToBase64Url(Buffer.from(JSON.stringify({
    aud: 'gen-lang-client-0400245577',
    iss: 'https://securetoken.google.com/gen-lang-client-0400245577',
    sub: uid,
    user_id: uid,
    iat: nowSec - 10,
    exp: nowSec + 3600
  })));
  const sig = await webcrypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(`${header}.${payload}`));
  return { idToken: `${header}.${payload}.${bytesToBase64Url(sig)}`, pubJwk };
}

async function createVapidKeys() {
  const kp = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await webcrypto.subtle.exportKey('jwk', kp.privateKey);
  const rawPub = new Uint8Array(await webcrypto.subtle.exportKey('raw', kp.publicKey));
  return {
    publicKey: bytesToBase64Url(rawPub),
    privateKey: jwk.d
  };
}

function createMemoryFirestore(initialEmployees = [], initialDevices = []) {
  const docs = new Map();
  for (const emp of initialEmployees) {
    docs.set(`users/${TENANT_UID}/employees/${emp.id}`, structuredClone(emp));
  }
  for (const dev of initialDevices) {
    docs.set(`users/${TENANT_UID}/pushDevices/${dev.id}`, structuredClone(dev));
  }

  return {
    docs,
    client: {
      async getDocument(pathStr) {
        const val = docs.get(pathStr);
        return val ? structuredClone(val) : null;
      },
      async setDocument(pathStr, data) {
        docs.set(pathStr, structuredClone(data));
        return data;
      },
      async createDocument(collectionPath, docId, data) {
        const full = `${collectionPath}/${docId}`;
        if (docs.has(full)) return { created: false, alreadyExists: true };
        docs.set(full, structuredClone(data));
        return { created: true, alreadyExists: false, updateTime: new Date().toISOString() };
      },
      async listCollection(collectionPath) {
        const prefix = `${collectionPath}/`;
        const out = [];
        for (const [k, v] of docs.entries()) {
          if (k.startsWith(prefix) && !k.slice(prefix.length).includes('/')) {
            out.push(structuredClone(v));
          }
        }
        return out;
      }
    }
  };
}

async function makeFakeSub(seed) {
  const kp = await webcrypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const rawPub = new Uint8Array(await webcrypto.subtle.exportKey('raw', kp.publicKey));
  const authBytes = webcrypto.getRandomValues(new Uint8Array(16));
  return {
    endpoint: `https://push.pwa.test/ep/${seed}`,
    keys: {
      p256dh: bytesToBase64Url(rawPub),
      auth: bytesToBase64Url(authBytes)
    }
  };
}

describe('PWA Session Resume, Permission Stability, SW Readiness & Catch-Up', () => {
  beforeAll(async () => {
    jwtSigner = await createRsaJwt(TENANT_UID);
    vapidKeys = await createVapidKeys();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('1) permission edits (toggle/grantAll/group/deptPreset/updateEmployeePermissions) do NOT bump sessionVersion so Android & PC stay logged in', async () => {
    const firebaseSvc = await import('../../src/firebase/service.js');
    const empSvc = await import('../../src/business/employeeService.js');
    await import('../../src/business/actions/staffActions.js');

    const savedSnapshots = [];
    vi.spyOn(firebaseSvc, 'saveEmployeeForTenant').mockImplementation(async (_tid, emp) => {
      savedSnapshots.push(structuredClone(emp));
      return true;
    });
    vi.spyOn(firebaseSvc, 'saveTenantActivity').mockResolvedValue('mock_act_id');

    const gerant = { id: 'gerant', role: 'GERANT', status: 'نشط', fullName: 'المدير', sessionVersion: 0, permissions: {} };
    const staff = {
      id: 'emp_stable',
      tenantId: TENANT_UID,
      role: 'employee',
      status: 'نشط',
      fullName: 'موظف ثابت الجلسة',
      sessionVersion: 2,
      permissions: { 'clients.view': true }
    };

    setCurrentUser({ uid: TENANT_UID, email: 'g@p.dz', role: 'gerant' });
    setStaffUsers([gerant, staff], TENANT_UID);
    setCurrentStaffUser(gerant, TENANT_UID);
    updateState({ isOnline: true, quotaExceeded: false });

    await window.toggleStaffPermission('emp_stable', 'credits.view');
    await window.grantAllStaffPermissions('emp_stable', true);
    await window.grantStaffGroupPermissions('emp_stable', 'clients', false);
    await window.applyStaffDeptPreset('emp_stable', 'commercial');

    empSvc.updateEmployeePermissions('emp_stable', { 'clients.view': true }, { skipCloudSync: true });
    empSvc.upsertEmployee({ id: 'emp_stable', permissions: { 'tasks.view': true } }, { skipCloudSync: true });

    expect(savedSnapshots.length).toBeGreaterThanOrEqual(4);
    for (const snap of savedSnapshots) {
      expect(snap.sessionVersion).toBe(2);
    }
    const finalStaff = (S.staffUsers || []).find((s) => s.id === 'emp_stable');
    expect(finalStaff.sessionVersion).toBe(2);

    // Account disable STILL bumps sessionVersion for immediate security revocation
    await window.toggleStaffAccountStatus('emp_stable');
    const disabledStaff = (S.staffUsers || []).find((s) => s.id === 'emp_stable');
    expect(disabledStaff.status).toBe('معطل');
    expect(disabledStaff.sessionVersion).toBe(3);
  });

  it('2) server /api/push/staff-session action="resume" validates Firebase auth + active status + sessionVersion and rejects disabled/revoked sessions', async () => {
    const pwCred = await hashStaffPasswordEdge('secret123');
    const emp = {
      id: 'staff_pwa',
      fullName: 'موظفة الجوال',
      role: 'employee',
      status: 'نشط',
      department: 'commercial',
      sessionVersion: 2,
      passwordHash: pwCred.hash,
      passwordSalt: pwCred.salt,
      permissions: { 'clients.view': true, 'credits.view': true }
    };
    const store = createMemoryFirestore([emp], []);
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url, init) => {
      if (String(url).includes('service_accounts/v1/jwk/securetoken')) {
        return new Response(JSON.stringify({ keys: [jwtSigner.pubJwk] }), { status: 200 });
      }
      return origFetch(url, init);
    });

    try {
      const env = {
        VAPID_PUBLIC_KEY: vapidKeys.publicKey,
        VAPID_PRIVATE_KEY: vapidKeys.privateKey,
        STAFF_SESSION_SECRET: SESSION_SECRET,
        __firestoreClient: store.client
      };

      const activeToken = await signStaffSessionToken(
        { uid: TENANT_UID, staffId: 'staff_pwa', role: 'employee', sessionVersion: 2 },
        env
      );

      // A. Valid active employee resumes cleanly with fresh signed token & stripped password fields
      const okResp = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/staff-session', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${jwtSigner.idToken}`,
            'X-Staff-Session': activeToken
          },
          body: JSON.stringify({ action: 'resume' })
        }),
        params: { route: 'staff-session' },
        env
      });
      expect(okResp.status).toBe(200);
      const okBody = await okResp.json();
      expect(okBody.resumed).toBe(true);
      expect(okBody.staff.id).toBe('staff_pwa');
      expect(okBody.staff.passwordHash).toBeUndefined();
      expect(okBody.staff.passwordSalt).toBeUndefined();
      expect(typeof okBody.staffSessionToken).toBe('string');

      // B. Stale sessionVersion returns 401 SESSION_REVOKED
      store.docs.set(`users/${TENANT_UID}/employees/staff_pwa`, { ...emp, sessionVersion: 3 });
      const revokedResp = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/staff-session', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${jwtSigner.idToken}`,
            'X-Staff-Session': activeToken
          },
          body: JSON.stringify({ action: 'resume' })
        }),
        params: { route: 'staff-session' },
        env
      });
      expect(revokedResp.status).toBe(401);
      expect((await revokedResp.json()).code).toBe('SESSION_REVOKED');

      // C. Disabled account returns 403 STAFF_DISABLED
      store.docs.set(`users/${TENANT_UID}/employees/staff_pwa`, { ...emp, status: 'معطل', sessionVersion: 2 });
      const disabledResp = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/staff-session', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${jwtSigner.idToken}`,
            'X-Staff-Session': activeToken
          },
          body: JSON.stringify({ action: 'resume' })
        }),
        params: { route: 'staff-session' },
        env
      });
      expect(disabledResp.status).toBe(403);
      expect((await disabledResp.json()).code).toBe('STAFF_DISABLED');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('3) client persists only token/staffId across app close, resumes online, retains offline, and clears on logout or revocation', async () => {
    const configMod = await import('../../src/firebase/config.js');
    const notifMod = await import('../../src/business/notificationService.js');
    await import('../../src/business/actions/staffActions.js');

    const prevAuthUser = configMod.auth.currentUser;
    const origFetch = globalThis.fetch;

    Object.defineProperty(configMod.auth, 'currentUser', {
      configurable: true,
      value: {
        uid: TENANT_UID,
        email: 'g@p.dz',
        stsTokenManager: { accessToken: jwtSigner.idToken },
        _startProactiveRefresh: () => {},
        _stopProactiveRefresh: () => {},
        getIdToken: async () => jwtSigner.idToken
      }
    });
    setCurrentUser({ uid: TENANT_UID, email: 'g@p.dz', role: 'gerant' });

    let mode = 'login';
    globalThis.fetch = vi.fn(async (url, init) => {
      if (String(url).includes('/api/push/staff-session')) {
        const body = JSON.parse(init.body || '{}');
        if (body.action === 'login') {
          return new Response(JSON.stringify({
            ok: true,
            staffSessionToken: 'tok.initial.v1',
            staff: { id: 'staff_1', fullName: 'مراد', role: 'employee', status: 'نشط' }
          }), { status: 200 });
        }
        if (body.action === 'resume') {
          if (mode === 'revoked') {
            return new Response(JSON.stringify({ error: 'revoked', code: 'SESSION_REVOKED' }), { status: 401 });
          }
          return new Response(JSON.stringify({
            ok: true,
            resumed: true,
            staffSessionToken: 'tok.refreshed.v2',
            staff: { id: 'staff_1', fullName: 'مراد', role: 'employee', status: 'نشط', permissions: { 'clients.view': true } }
          }), { status: 200 });
        }
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    try {
      notifMod.clearStaffNotificationRuntimeState(TENANT_UID);
      await notifMod.establishStaffSessionFromServer({ action: 'login', staffId: 'staff_1', password: '123' });

      expect(notifMod.hasPersistedStaffSession(TENANT_UID)).toBe(true);
      const rawStored = localStorage.getItem(`progilic_staff_session_v1:${TENANT_UID}`);
      expect(rawStored).not.toContain('password');
      expect(JSON.parse(rawStored)).toMatchObject({ tenantId: TENANT_UID, staffId: 'staff_1', token: 'tok.initial.v1' });

      // Simulate cold reopen (memory cleared, localStorage intact)
      notifMod.setStaffSessionToken('');
      expect(notifMod.getStaffSessionToken()).toBe('');

      const resumed = await notifMod.resumePersistedStaffSession(TENANT_UID);
      expect(resumed.ok).toBe(true);
      expect(resumed.staff.id).toBe('staff_1');
      expect(notifMod.getStaffSessionToken()).toBe('tok.refreshed.v2');

      // Explicit logoutStaff clears both memory & persisted session
      window.logoutStaff();
      expect(notifMod.getStaffSessionToken()).toBe('');
      expect(notifMod.hasPersistedStaffSession(TENANT_UID)).toBe(false);

      // Re-login then test 401 revocation clears persisted session
      await notifMod.establishStaffSessionFromServer({ action: 'login', staffId: 'staff_1', password: '123' });
      mode = 'revoked';
      const revokedRes = await notifMod.resumePersistedStaffSession(TENANT_UID);
      expect(revokedRes).toMatchObject({ ok: false, reason: 'revoked' });
      expect(notifMod.hasPersistedStaffSession(TENANT_UID)).toBe(false);
    } finally {
      await new Promise((resolve) => setTimeout(resolve, 10));
      notifMod.clearStaffNotificationRuntimeState(TENANT_UID);
      globalThis.fetch = origFetch;
      Object.defineProperty(configMod.auth, 'currentUser', { configurable: true, value: prevAuthUser });
    }
  });

  it('4) bindCurrentStaffToDevice waits for SW registration/ready, retries once on transient failure, catches up alerts, and outbox delivery uses unique tag=notif.id', async () => {
    const configMod = await import('../../src/firebase/config.js');
    const notifMod = await import('../../src/business/notificationService.js');
    const browserSub = await makeFakeSub('android-ready-test');

    const prevAuthUser = configMod.auth.currentUser;
    const prevNotif = globalThis.Notification;
    const prevPushMgr = globalThis.PushManager;
    const prevSw = navigator.serviceWorker;
    const origFetch = globalThis.fetch;

    Object.defineProperty(configMod.auth, 'currentUser', {
      configurable: true,
      value: {
        uid: TENANT_UID,
        email: 'g@p.dz',
        stsTokenManager: { accessToken: jwtSigner.idToken },
        getIdToken: async () => jwtSigner.idToken
      }
    });
    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      value: { permission: 'granted' }
    });
    Object.defineProperty(globalThis, 'PushManager', {
      configurable: true,
      value: function PushManager() {}
    });

    const swRegReady = {
      pushManager: {
        getSubscription: vi.fn(async () => ({ endpoint: browserSub.endpoint, toJSON: () => browserSub })),
        subscribe: vi.fn(async () => ({ endpoint: browserSub.endpoint, toJSON: () => browserSub }))
      }
    };
    const registerSpy = vi.fn(async () => swRegReady);
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration: vi.fn(async () => null),
        register: registerSpy,
        ready: Promise.resolve(swRegReady),
        addEventListener: vi.fn()
      }
    });

    let registerAttempts = 0;
    const notificationsCalls = [];
    globalThis.fetch = vi.fn(async (url) => {
      const u = String(url);
      if (u.includes('/api/push/vapid-public-key')) {
        return new Response(JSON.stringify({ publicKey: vapidKeys.publicKey }), { status: 200 });
      }
      if (u.includes('/api/push/register')) {
        registerAttempts++;
        if (registerAttempts === 1) {
          return new Response(JSON.stringify({ error: 'Transient 502' }), { status: 502 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (u.includes('/api/push/notifications')) {
        notificationsCalls.push(u);
        return new Response(JSON.stringify({ ok: true, notifications: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, devices: [] }), { status: 200 });
    });

    try {
      notifMod.clearStaffNotificationRuntimeState(TENANT_UID);
      const staff = { id: 'staff_mob', fullName: 'سعيد', role: 'employee', status: 'نشط', permissions: { 'clients.view': true } };
      setCurrentUser({ uid: TENANT_UID, email: 'g@p.dz', role: 'gerant' });
      setCurrentStaffUser(staff, TENANT_UID);
      notifMod.setStaffSessionToken('staff.tok.ready');

      const ok = await notifMod.bindCurrentStaffToDevice(staff);
      expect(ok).toBe(true);
      expect(registerSpy).toHaveBeenCalledWith('/sw.js', { scope: '/' });
      expect(registerAttempts).toBe(2);
      expect(S.pushCloudRegistered).toBe(true);
      // In-CRM notifications are disabled: login/device bind must NOT fetch /api/push/notifications
      expect(notificationsCalls).toHaveLength(0);

      // Verify executeOutboxDelivery assigns unique tag = notif.id rather than shared idempotencyKey
      const peerSub = await makeFakeSub('peer-android');
      const devDoc = {
        id: 'dev_peer',
        uid: TENANT_UID,
        staffId: 'staff_mob',
        active: true,
        removed: false,
        endpoint: peerSub.endpoint,
        subscription: peerSub,
        prefs: { clients: true }
      };
      devDoc.deviceAttestation = await signDeviceAttestation(devDoc, { STAFF_SESSION_SECRET: SESSION_SECRET });
      const sentPayloads = [];
      const delivery = await executeOutboxDelivery({
        uid: TENANT_UID,
        notif: {
          id: 'notif_unique_999',
          idempotencyKey: 'shared_activity_base',
          category: 'clients',
          requiredPerm: 'clients.view',
          actorStaffId: 'other_actor',
          title: 'تحديث عميل',
          body: 'تفاصيل',
          safeBody: 'تفاصيل',
          deepLinkView: 'list'
        },
        devices: [devDoc],
        staffMap: new Map([['staff_mob', staff]]),
        vapid: vapidKeys,
        firestoreClient: createMemoryFirestore([], []).client,
        sendPushNotification: async (_sub, payload) => {
          sentPayloads.push(JSON.parse(payload));
          return { ok: true, statusCode: 201 };
        },
        secretEnv: { STAFF_SESSION_SECRET: SESSION_SECRET },
        retryDelayMs: 1
      });
      expect(delivery.sentCount).toBe(1);
      expect(sentPayloads[0].tag).toBe('notif_unique_999');
    } finally {
      await new Promise((resolve) => setTimeout(resolve, 10));
      notifMod.clearStaffNotificationRuntimeState(TENANT_UID);
      globalThis.fetch = origFetch;
      Object.defineProperty(configMod.auth, 'currentUser', { configurable: true, value: prevAuthUser });
      Object.defineProperty(globalThis, 'Notification', { configurable: true, value: prevNotif });
      if (prevPushMgr === undefined) delete globalThis.PushManager;
      else Object.defineProperty(globalThis, 'PushManager', { configurable: true, value: prevPushMgr });
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: prevSw });
    }
  });
});

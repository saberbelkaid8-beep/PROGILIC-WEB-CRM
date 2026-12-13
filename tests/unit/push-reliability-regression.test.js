/**
 * Comprehensive Reliability, Wiring & Security Regression Suite
 * Covers:
 *  1. CRM operations -> activity -> notification wiring (reopened tickets, backups, credit follow-up tasks)
 *  2. All 35 ActivityType RBAC & targeted routing + view-only emit blocks
 *  3. Multi-device actor exclusion across desktop & mobile
 *  4. Offline localStorage durability across simulated reload & ordered reconnect recovery (4xx discard vs 5xx retain)
 *  5. Orphan idempotency lock healing (crash after lock or after notification write, stale lease)
 *  6. 410 Gone terminal tombstoning excluded from failedDevices so outbox completes cleanly
 *  7. Mid-loop crash checkpointing, 2-worker CAS race, progressive backoff, exhausted status (attempt 5), 24h cutoff
 *  8. Multi-device preference concurrency (409 STALE_PREFERENCES, soundEnabled locality, partialPeerSync warning)
 *  9. Cloudflare Edge parity + PWA sw.js & manifest.webmanifest integrity
 */
import fs from 'node:fs';
import path from 'node:path';
import { webcrypto } from 'node:crypto';
import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest';
import { onRequest as onPushRouteRequest } from '../../functions/api/push/[route].js';
import {
  ACTOR_EMIT_PERMS_BY_EVENT,
  canStaffEmitActivityType,
  runOutboxRecoveryForTenant
} from '../../server/pushCore.js';
import { hashStaffPasswordEdge, signDeviceAttestation, sha256HexUtf8 } from '../../server/staffSession.js';
import { ACTIVITY_RULE_MAP } from '../../src/business/notificationPolicy.js';
import { ActivityType } from '../../src/business/timelineService.js';
import { S, setClients, setCurrentStaffUser, setCurrentUser, setStaffUsers, updateState } from '../../src/state/store.js';

const TENANT_UID = 'tenant_rel_1';
const SESSION_SECRET = 'rel-test-hmac-secret-at-least-32-chars!!';

let jwtSigner;
let vapidKeys;

function bytesToBase64Url(bytes) {
  return Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function makeFakeSub(seed) {
  const privKeyPromise = webcrypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  return privKeyPromise.then(async (kp) => {
    const rawPub = new Uint8Array(await webcrypto.subtle.exportKey('raw', kp.publicKey));
    const authBytes = webcrypto.getRandomValues(new Uint8Array(16));
    return {
      endpoint: `https://push.rel.test/ep/${seed}`,
      keys: {
        p256dh: bytesToBase64Url(rawPub),
        auth: bytesToBase64Url(authBytes)
      }
    };
  });
}

async function createRsaJwt(uid) {
  const kid = `rel-kid-${Date.now()}`;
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

function createMemoryFirestore(employees = [], devices = [], extras = {}) {
  const cols = {
    employees: new Map(employees.map((d) => [String(d.id), { ...d }])),
    pushDevices: new Map(devices.map((d) => [String(d.id), { ...d }])),
    activities: new Map((extras.activities || []).map((d) => [String(d.id), { ...d }])),
    clients: new Map((extras.clients || []).map((d) => [String(d.id), { ...d }])),
    credits: new Map((extras.credits || []).map((d) => [String(d.id), { ...d }])),
    tasks: new Map((extras.tasks || []).map((d) => [String(d.id), { ...d }])),
    backups: new Map((extras.backups || []).map((d) => [String(d.id), { ...d }])),
    notifications: new Map((extras.notifications || []).map((d) => [String(d.id), { ...d }])),
    pushIdempotency: new Map((extras.idempotency || []).map((d) => [String(d.id), { ...d }])),
    pushOutbox: new Map((extras.outbox || []).map((d) => [String(d.id), { ...d }]))
  };
  const versions = new Map();
  let seq = 1;

  const resolveMap = (docPath) => {
    const parts = String(docPath).split('/');
    // users/{uid}/{col}/{id}
    if (parts.length === 4 && cols[parts[2]]) {
      return { map: cols[parts[2]], key: `${parts[2]}/${parts[3]}`, id: parts[3] };
    }
    // users/{uid}/clients/{cid}/issues/{id} -> issues stored in extras subcollections if needed
    return { map: null, key: docPath, id: parts[parts.length - 1] };
  };

  const client = {
    async listCollection(collPath) {
      const col = String(collPath).split('/').pop();
      return cols[col] ? Array.from(cols[col].values()).map((x) => structuredClone(x)) : [];
    },
    async getDocument(docPath) {
      const { map, id } = resolveMap(docPath);
      return map && map.has(id) ? structuredClone(map.get(id)) : null;
    },
    async getDocumentWithMeta(docPath) {
      const { map, key, id } = resolveMap(docPath);
      if (!map || !map.has(id)) return null;
      return {
        data: structuredClone(map.get(id)),
        updateTime: versions.get(key) || 'v0'
      };
    },
    async setDocument(docPath, data, _idToken, options = {}) {
      const { map, key, id } = resolveMap(docPath);
      if (!map) return data;
      if (options?.updateTime && versions.get(key) && versions.get(key) !== options.updateTime) {
        const err = new Error('PRECONDITION_FAILED');
        err.status = 409;
        err.code = 'PRECONDITION_FAILED';
        throw err;
      }
      versions.set(key, `v${++seq}`);
      map.set(id, structuredClone(data));
      return data;
    },
    async createDocument(collPath, docId, data) {
      const col = String(collPath).split('/').pop();
      const map = cols[col];
      if (!map) return { created: false, alreadyExists: false };
      if (map.has(docId)) return { created: false, alreadyExists: true };
      versions.set(`${col}/${docId}`, `v${++seq}`);
      map.set(docId, structuredClone(data));
      return { created: true, alreadyExists: false };
    }
  };

  return { cols, versions, client };
}

beforeAll(async () => {
  jwtSigner = await createRsaJwt(TENANT_UID);
  vapidKeys = await createVapidKeys();
});

afterEach(() => {
  vi.restoreAllMocks();
  setCurrentStaffUser(null);
  setCurrentUser(null);
  setClients([]);
  updateState({
    notifications: [],
    pushDevices: [],
    globalActivities: [],
    tasks: [],
    credits: [],
    backups: [],
    isOnline: true,
    quotaExceeded: false
  });
  localStorage.clear();
});

describe('Push Notifications & PWA Reliability Regression Suite', () => {
  it('fixes CRM action wiring: reopened ticket re-resolution unique IDs, backup Firestore mirroring & single restore log, and credit task assignee', async () => {
    const firebaseSvc = await import('../../src/firebase/service.js');
    const idbMod = await import('../../src/business/idbStorage.js');
    const storageMod = await import('../../src/business/storage.js');
    const ticketActions = await import('../../src/business/actions/ticketActions.js');
    const backupActions = await import('../../src/business/actions/backupActions.js');
    const creditActions = await import('../../src/business/actions/creditActions.js');
    const confirmUtil = await import('../../src/utils/confirm.js');

    const loggedActivities = [];
    vi.spyOn(firebaseSvc, 'saveTenantActivity').mockImplementation(async (_uid, act) => {
      loggedActivities.push(act);
      return act.id;
    });
    const mirroredBackups = [];
    vi.spyOn(firebaseSvc, 'saveTenantBackup').mockImplementation(async (_uid, bak) => {
      mirroredBackups.push(bak);
      return bak;
    });
    vi.spyOn(storageMod, 'commitOnlineMutation').mockResolvedValue({ acknowledged: true, version: 2, itemVersion: 2 });
    vi.spyOn(confirmUtil, 'showPrompt').mockResolvedValue('تم الإصلاح الثاني');
    vi.spyOn(confirmUtil, 'showConfirm').mockResolvedValue(true);

    setCurrentUser({ uid: TENANT_UID, email: 'gerant@progilic.dz', role: 'gerant', isEmployee: false });
    setCurrentStaffUser({ id: 'gerant', fullName: 'المدير', role: 'GERANT', permissions: { 'issues.resolve': true, 'backup.create': true, 'backup.restore': true } }, TENANT_UID);
    setClients([{ id: 101, fullName: 'شركة النور', version: 1, issues: [{ id: 55, title: 'عطل طابعة', status: 'مفتوحة', priority: 'عالية', version: 1 }] }]);

    // Resolve ticket #1, reopen in state, resolve #2 -> must create 2 distinct activity IDs!
    await ticketActions.markSolved(101, 55);
    setClients([{ id: 101, fullName: 'شركة النور', version: 2, issues: [{ id: 55, title: 'عطل طابعة', status: 'مفتوحة', priority: 'عالية', version: 2 }] }]);
    await ticketActions.markSolved(101, 55);

    const resolveActs = loggedActivities.filter((a) => a.type === ActivityType.ISSUE_RESOLVED);
    expect(resolveActs).toHaveLength(2);
    expect(resolveActs[0].id).not.toBe(resolveActs[1].id);
    expect(resolveActs[0].id).not.toBe('act_issue_resolved_101_55');

    // Manual backup mirrors to Firestore before BACKUP_CREATED; restore mirrors + logs BACKUP_RESTORED exactly ONCE
    const storedBackups = [];
    vi.spyOn(idbMod, 'saveBackup').mockImplementation(async (_uid, b) => { storedBackups.push(b); });
    vi.spyOn(idbMod, 'getBackups').mockImplementation(async () => storedBackups);

    await backupActions.triggerManualBackup();
    const bakCreatedActs = loggedActivities.filter((a) => a.type === ActivityType.BACKUP_CREATED);
    expect(bakCreatedActs).toHaveLength(1);
    expect(mirroredBackups.some((b) => b.id === bakCreatedActs[0].meta.backupId)).toBe(true);

    await backupActions.triggerRestore(storedBackups[0].id);
    const bakRestoredActs = loggedActivities.filter((a) => a.type === ActivityType.BACKUP_RESTORED);
    expect(bakRestoredActs).toHaveLength(1);
    expect(mirroredBackups.filter((b) => b.id === storedBackups[0].id).length).toBeGreaterThanOrEqual(2);

    // Credit follow-up task preserves assignedStaffId in activity meta
    vi.spyOn(firebaseSvc, 'saveTaskForTenant').mockImplementation(async (_u, t) => t);
    vi.spyOn(firebaseSvc, 'saveCreditForTenant').mockImplementation(async (_u, c) => c);
    updateState({
      credits: [{ id: 'cred_9', clientId: 101, clientName: 'شركة النور', serviceType: 'رخصة', serviceDate: '2026-12-01', totalAmount: 10000, paidAmount: 2000, paymentMethod: 'CCP / بريدي موب', status: 'مدفوع جزئياً' }]
    });
    await creditActions.createCreditFollowUpTask('cred_9');
    const taskAct = loggedActivities.find((a) => a.type === ActivityType.TASK_ADDED && a.meta?.creditId === 'cred_9');
    expect(taskAct).toBeTruthy();
    expect(taskAct.meta.assignedStaffId).toBe('gerant');
  });

  it('maintains 100% 35-event policy coverage and denies emit for view-only staff', () => {
    const allTypes = Object.values(ActivityType);
    expect(allTypes).toHaveLength(35);
    for (const type of allTypes) {
      expect(ACTIVITY_RULE_MAP[type]).toBeTruthy();
      expect(Array.isArray(ACTOR_EMIT_PERMS_BY_EVENT[type])).toBe(true);
      expect(ACTOR_EMIT_PERMS_BY_EVENT[type].length).toBeGreaterThan(0);
    }

    const viewOnlyEmp = { id: 'viewer', role: 'employee', status: 'نشط', permissions: { 'credits.view': true, 'clients.view': true, 'tasks.view': true, 'issues.view': true } };
    for (const type of ['CREDIT_ADDED', 'CLIENT_CREATED', 'TASK_ADDED', 'ISSUE_ADDED', 'SYSTEM_PURGE']) {
      expect(canStaffEmitActivityType(viewOnlyEmp, type)).toBe(false);
    }
  });

  it('excludes actor across ALL of actor own devices (desktop + mobile) while delivering to authorized peers', async () => {
    const desktopSub = await makeFakeSub('actor-desktop');
    const mobileSub = await makeFakeSub('actor-mobile');
    const peerSub = await makeFakeSub('peer-gerant');

    const pwCred = await hashStaffPasswordEdge('pass1234');
    const actorStaff = { id: 'staff_com', fullName: 'تجاري', role: 'employee', status: 'نشط', sessionVersion: 1, passwordHash: pwCred.hash, passwordSalt: pwCred.salt, permissions: { 'clients.create': true, 'clients.view': true } };
    const gerantStaff = { id: 'gerant', fullName: 'المدير', role: 'GERANT', status: 'نشط', sessionVersion: 1, permissions: {} };

    const devActorDesktop = { id: 'dev_act_desk', uid: TENANT_UID, staffId: 'staff_com', active: true, removed: false, platform: 'Windows', permissionState: 'granted', endpoint: desktopSub.endpoint, subscription: desktopSub, prefs: { clients: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    const devActorMobile = { id: 'dev_act_mob', uid: TENANT_UID, staffId: 'staff_com', active: true, removed: false, platform: 'Android', permissionState: 'granted', endpoint: mobileSub.endpoint, subscription: mobileSub, prefs: { clients: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    const devPeer = { id: 'dev_peer_1', uid: TENANT_UID, staffId: 'gerant', active: true, removed: false, platform: 'macOS', permissionState: 'granted', endpoint: peerSub.endpoint, subscription: peerSub, prefs: { clients: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    for (const d of [devActorDesktop, devActorMobile, devPeer]) {
      d.deviceAttestation = await signDeviceAttestation(d, { STAFF_SESSION_SECRET: SESSION_SECRET });
    }

    const actDoc = { id: 'act_actor_excl', clientId: 77, clientName: 'عميل 77', type: 'CLIENT_CREATED', category: 'clients', title: 'إضافة عميل', description: 'إضافة', timestamp: new Date().toISOString(), userName: 'تجاري', userRole: 'تجاري', userId: 'staff_com', actorUid: TENANT_UID, actorEmail: 't@p.dz', source: 'online-crm', meta: {} };
    const store = createMemoryFirestore([gerantStaff, actorStaff], [devActorDesktop, devActorMobile, devPeer], {
      activities: [actDoc],
      clients: [{ id: 77, fullName: 'عميل 77' }]
    });

    const deliveredEndpoints = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url, init) => {
      if (String(url).includes('googleapis.com/service_accounts/v1/jwk/securetoken')) {
        return new Response(JSON.stringify({ keys: [jwtSigner.pubJwk] }), { status: 200 });
      }
      if (String(url).includes('https://push.rel.test/')) {
        deliveredEndpoints.push(String(url));
        return new Response('', { status: 201 });
      }
      return origFetch(url, init);
    });

    try {
      const env = { VAPID_PUBLIC_KEY: vapidKeys.publicKey, VAPID_PRIVATE_KEY: vapidKeys.privateKey, STAFF_SESSION_SECRET: SESSION_SECRET, __firestoreClient: store.client, __retryDelayMs: 1 };
      const { staffSessionToken } = await (await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/staff-session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtSigner.idToken}` },
          body: JSON.stringify({ action: 'login', staffId: 'staff_com', password: 'pass1234' })
        }),
        params: { route: 'staff-session' },
        env
      })).json();

      const res = await (await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/dispatch', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtSigner.idToken}`, 'X-Staff-Session': staffSessionToken },
          body: JSON.stringify({
            notification: { id: 'ntf_excl_1', activityId: 'act_actor_excl', idempotencyKey: 'idem_excl_1', type: 'CLIENT_CREATED', clientId: 77, title: 'عميل جديد', body: 'إضافة' }
          })
        }),
        params: { route: 'dispatch' },
        env
      })).json();

      expect(res.ok).toBe(true);
      expect(deliveredEndpoints).toEqual([peerSub.endpoint]);
      expect(res.evaluatedRecipients.filter((r) => r.staffId === 'staff_com').every((r) => r.reason === 'actor_excluded')).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('persists offline activities & push intents in localStorage across reload and discards permanent 4xx while retaining transient 5xx', async () => {
    const configMod = await import('../../src/firebase/config.js');
    const firebaseMod = await import('../../src/firebase/service.js');
    const timelineMod = await import('../../src/business/timelineService.js');
    const notifMod = await import('../../src/business/notificationService.js');

    timelineMod.resetTimelineSyncGuards(TENANT_UID);
    setCurrentUser({ uid: TENANT_UID, email: 'g@p.dz', role: 'gerant', isEmployee: false });
    setCurrentStaffUser({ id: 'gerant', role: 'GERANT', permissions: { 'clients.create': true } }, TENANT_UID);

    const prevAuthUser = configMod.auth.currentUser;
    Object.defineProperty(configMod.auth, 'currentUser', {
      configurable: true,
      value: { uid: TENANT_UID, email: 'g@p.dz', getIdToken: async () => jwtSigner.idToken }
    });

    const onlineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    vi.spyOn(firebaseMod, 'saveTenantActivity').mockResolvedValue('saved');

    const origFetch = globalThis.fetch;
    try {
      // 1. Offline mutations write to localStorage
      const idTransient = await timelineMod.logActivity(10, ActivityType.CLIENT_CREATED, 'عميل مؤقت 5xx', 'تفاصيل', 'local', { clientName: 'ع1' });
      const idPermFail = await timelineMod.logActivity(11, ActivityType.CLIENT_CREATED, 'عميل مرفوض 403', 'تفاصيل', 'local', { clientName: 'ع2' });

      expect(localStorage.getItem(`progilic_pending_activities_v1:${TENANT_UID}`)).toContain(idTransient);
      expect(localStorage.getItem(`progilic_pending_push_intents_v1:${TENANT_UID}`)).toContain(idPermFail);

      // 2. Simulate reload: reconnect online -> upload activities -> first intent gets 503 (retained!), second intent gets 403 (discarded!)
      onlineSpy.mockReturnValue(true);
      notifMod.setStaffSessionToken('staff.tok');
      let transientCalls = 0;
      globalThis.fetch = vi.fn(async (_url, init) => {
        const body = JSON.parse(init.body);
        if (body.notification.activityId === idTransient) {
          transientCalls++;
          if (transientCalls === 1) {
            return new Response(JSON.stringify({ error: 'Upstream 503' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
          }
          return new Response(JSON.stringify({ ok: true, sentCount: 1 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response(JSON.stringify({ error: 'Entity forbidden' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
      });

      const allDone1 = await timelineMod.syncPendingActivities(TENANT_UID);
      expect(allDone1).toBe(true);
      expect(localStorage.getItem(`progilic_pending_activities_v1:${TENANT_UID}`)).toBeNull();

      // Transient 503 remains in pending intents, permanent 403 was removed!
      const rawIntentsAfterFirst = localStorage.getItem(`progilic_pending_push_intents_v1:${TENANT_UID}`);
      expect(rawIntentsAfterFirst).toContain(idTransient);
      expect(rawIntentsAfterFirst).not.toContain(idPermFail);

      // 3. Subsequent retry succeeds and clears queue completely
      const intentsDone2 = await timelineMod.syncPendingNotificationIntents(TENANT_UID);
      expect(intentsDone2).toBe(true);
      expect(localStorage.getItem(`progilic_pending_push_intents_v1:${TENANT_UID}`)).toBeNull();
    } finally {
      notifMod.clearStaffSessionToken();
      globalThis.fetch = origFetch;
      Object.defineProperty(configMod.auth, 'currentUser', { configurable: true, value: prevAuthUser });
    }
  });

  it('heals orphan idempotency locks (crash before outbox / after notification) and excludes 410 Gone from failedDevices', async () => {
    const liveSub = await makeFakeSub('live-peer');
    const goneSub = await makeFakeSub('gone-peer');

    const pwCred = await hashStaffPasswordEdge('pass1234');
    const gerant = { id: 'gerant', fullName: 'المدير', role: 'GERANT', status: 'نشط', sessionVersion: 1, passwordHash: pwCred.hash, passwordSalt: pwCred.salt, permissions: {} };
    const peer = { id: 'peer_1', fullName: 'زميل', role: 'employee', status: 'نشط', sessionVersion: 1, permissions: { 'clients.view': true } };

    const devLive = { id: 'dev_live_ok', uid: TENANT_UID, staffId: 'peer_1', active: true, removed: false, platform: 'Web', permissionState: 'granted', endpoint: liveSub.endpoint, subscription: liveSub, prefs: { clients: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    const devGone = { id: 'dev_gone_410', uid: TENANT_UID, staffId: 'peer_1', active: true, removed: false, platform: 'Android', permissionState: 'granted', endpoint: goneSub.endpoint, subscription: goneSub, prefs: { clients: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    for (const d of [devLive, devGone]) {
      d.deviceAttestation = await signDeviceAttestation(d, { STAFF_SESSION_SECRET: SESSION_SECRET });
    }

    const actDoc = { id: 'act_orphan_1', clientId: 88, clientName: 'عميل 88', type: 'CLIENT_CREATED', category: 'clients', title: 'إضافة', description: 'وصف', timestamp: new Date().toISOString(), userName: 'المدير', userRole: 'GERANT', userId: 'gerant', actorUid: TENANT_UID, actorEmail: 'g@p.dz', source: 'online-crm', meta: {} };
    const idemHash = await sha256HexUtf8(`${TENANT_UID}:idem_orphan_1`);
    const idemDocId = `idem_${idemHash.slice(0, 48)}`;
    const outboxDocId = `out_${idemHash.slice(0, 48)}`;

    // Seed an ORPHAN lock (lock + notification exist from pre-crash request, NO outbox record yet!)
    const store = createMemoryFirestore([gerant, peer], [devLive, devGone], {
      activities: [actDoc],
      clients: [{ id: 88, fullName: 'عميل 88' }],
      idempotency: [{
        id: idemDocId, uid: TENANT_UID, idempotencyKey: 'idem_orphan_1', notificationId: 'ntf_orphan_saved',
        outboxId: outboxDocId, actorStaffId: 'gerant', createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 600_000).toISOString()
      }],
      notifications: [{
        id: 'ntf_orphan_saved', uid: TENANT_UID, activityId: 'act_orphan_1', idempotencyKey: 'idem_orphan_1',
        type: 'CLIENT_CREATED', category: 'clients', requiredPerm: 'clients.view', actorStaffId: 'gerant',
        title: 'إضافة', body: 'وصف', safeBody: 'وصف', priority: 'normal', createdAt: new Date().toISOString()
      }]
    });

    const origFetch = globalThis.fetch;
    const pushHits = [];
    globalThis.fetch = vi.fn(async (url) => {
      if (String(url).includes('googleapis.com/service_accounts/v1/jwk/securetoken')) {
        return new Response(JSON.stringify({ keys: [jwtSigner.pubJwk] }), { status: 200 });
      }
      if (String(url) === liveSub.endpoint) {
        pushHits.push('live');
        return new Response('', { status: 201 });
      }
      if (String(url) === goneSub.endpoint) {
        pushHits.push('gone');
        return new Response('Gone', { status: 410 });
      }
      return origFetch(url);
    });

    try {
      const env = { VAPID_PUBLIC_KEY: vapidKeys.publicKey, VAPID_PRIVATE_KEY: vapidKeys.privateKey, STAFF_SESSION_SECRET: SESSION_SECRET, __firestoreClient: store.client, __retryDelayMs: 1 };
      const { staffSessionToken } = await (await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/staff-session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtSigner.idToken}` },
          body: JSON.stringify({ action: 'login', staffId: 'gerant', password: 'pass1234' })
        }),
        params: { route: 'staff-session' },
        env
      })).json();

      // Dispatch heals the orphan lock cleanly!
      const res1 = await (await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/dispatch', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtSigner.idToken}`, 'X-Staff-Session': staffSessionToken },
          body: JSON.stringify({
            notification: { id: 'ntf_new_attempt', activityId: 'act_orphan_1', idempotencyKey: 'idem_orphan_1', type: 'CLIENT_CREATED', clientId: 88, title: 'إضافة', body: 'وصف' }
          })
        }),
        params: { route: 'dispatch' },
        env
      })).json();

      expect(res1.ok).toBe(true);
      expect(res1.notificationId).toBe('ntf_orphan_saved');
      expect(res1.outboxId).toBe(outboxDocId);
      // 410 Gone device MUST NOT mark outbox partial/failed when live device succeeded!
      expect(res1.failedDevices).toEqual([]);
      expect(res1.outboxStatus).toBe('completed');
      expect(res1.goneDeviceIds).toEqual(['dev_gone_410']);
      expect(store.cols.pushDevices.get('dev_gone_410').removed).toBe(true);
      expect(pushHits).toEqual(['live', 'gone']);

      // Replay after completion MUST deduplicate without resending!
      const res2 = await (await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/dispatch', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtSigner.idToken}`, 'X-Staff-Session': staffSessionToken },
          body: JSON.stringify({
            notification: { id: 'ntf_new_attempt', activityId: 'act_orphan_1', idempotencyKey: 'idem_orphan_1', type: 'CLIENT_CREATED', clientId: 88, title: 'إضافة', body: 'وصف' }
          })
        }),
        params: { route: 'dispatch' },
        env
      })).json();
      expect(res2.deduplicated).toBe(true);
      expect(pushHits).toEqual(['live', 'gone']);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('checkpoints per device, enforces backoff intervals, transitions to exhausted at attempt 5, and honors 24h age cutoff', async () => {
    const devSub1 = await makeFakeSub('chk-1');
    const devSub2 = await makeFakeSub('chk-2');
    const emp = { id: 'emp_chk', fullName: 'موظف', role: 'employee', status: 'نشط', sessionVersion: 1, permissions: { 'clients.view': true } };
    const dev1 = { id: 'dev_chk_1', uid: TENANT_UID, staffId: 'emp_chk', active: true, removed: false, platform: 'Web', permissionState: 'granted', endpoint: devSub1.endpoint, subscription: devSub1, prefs: { clients: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    const dev2 = { id: 'dev_chk_2', uid: TENANT_UID, staffId: 'emp_chk', active: true, removed: false, platform: 'Android', permissionState: 'granted', endpoint: devSub2.endpoint, subscription: devSub2, prefs: { clients: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    dev1.deviceAttestation = await signDeviceAttestation(dev1, { STAFF_SESSION_SECRET: SESSION_SECRET });
    dev2.deviceAttestation = await signDeviceAttestation(dev2, { STAFF_SESSION_SECRET: SESSION_SECRET });

    const baseTime = Date.parse('2026-12-08T10:00:00.000Z');
    const store = createMemoryFirestore([emp], [dev1, dev2], {
      notifications: [
        { id: 'ntf_chk_1', uid: TENANT_UID, activityId: 'act_c1', idempotencyKey: 'idem_c1', type: 'CLIENT_CREATED', category: 'clients', requiredPerm: 'clients.view', actorStaffId: 'gerant', title: 'إضافة', body: 'نص', safeBody: 'نص', priority: 'normal', createdAt: new Date(baseTime).toISOString() },
        { id: 'ntf_old_24h', uid: TENANT_UID, activityId: 'act_old', idempotencyKey: 'idem_old', type: 'CLIENT_CREATED', category: 'clients', requiredPerm: 'clients.view', actorStaffId: 'gerant', title: 'قديم', body: 'قديم', safeBody: 'قديم', priority: 'normal', createdAt: new Date(baseTime - 30 * 3600_000).toISOString() }
      ],
      outbox: [
        { id: 'out_chk_1', uid: TENANT_UID, notificationId: 'ntf_chk_1', idempotencyKey: 'idem_c1', type: 'CLIENT_CREATED', category: 'clients', actorStaffId: 'gerant', status: 'failed', attempts: 1, maxAttempts: 5, sentCount: 0, skippedCount: 0, failedCount: 2, deliveredDeviceIds: [], goneDeviceIds: [], leaseOwner: '', leaseUntil: '', nextRetryAt: new Date(baseTime).toISOString(), createdAt: new Date(baseTime).toISOString(), updatedAt: new Date(baseTime).toISOString() },
        { id: 'out_old_24h', uid: TENANT_UID, notificationId: 'ntf_old_24h', idempotencyKey: 'idem_old', type: 'CLIENT_CREATED', category: 'clients', actorStaffId: 'gerant', status: 'failed', attempts: 1, maxAttempts: 5, sentCount: 0, skippedCount: 0, failedCount: 1, deliveredDeviceIds: [], goneDeviceIds: [], leaseOwner: '', leaseUntil: '', nextRetryAt: '', createdAt: new Date(baseTime - 30 * 3600_000).toISOString(), updatedAt: new Date(baseTime - 25 * 3600_000).toISOString() }
      ]
    });

    const checkpoints = [];
    const origSetDoc = store.client.setDocument.bind(store.client);
    store.client.setDocument = async (p, d, tok, opts) => {
      if (p.includes('out_chk_1') && d.status === 'processing' && Array.isArray(d.deliveredDeviceIds)) {
        checkpoints.push([...d.deliveredDeviceIds]);
      }
      return origSetDoc(p, d, tok, opts);
    };

    // Attempt 2: dev1 succeeds (checkpointed immediately!), dev2 fails 503 -> nextRetryAt = +15s
    const sentTo = [];
    const runRecoveryAt = async (nowMs) => runOutboxRecoveryForTenant({
      uid: TENANT_UID,
      idToken: jwtSigner.idToken,
      firestoreClient: store.client,
      getVapidConfig: () => ({ publicKey: vapidKeys.publicKey, privateKey: vapidKeys.privateKey }),
      sendPushNotification: async (sub) => {
        sentTo.push(sub.endpoint);
        if (sub.endpoint === devSub2.endpoint) {
          const e = new Error('HTTP_503');
          e.statusCode = 503;
          throw e;
        }
      },
      envSecrets: { STAFF_SESSION_SECRET: SESSION_SECRET },
      retryDelayMs: 1,
      nowMs
    });

    const r2 = await runRecoveryAt(baseTime);
    expect(r2.pendingChecked).toBe(1); // out_old_24h ignored by 24h cutoff!
    expect(checkpoints.some((arr) => arr.includes('dev_chk_1'))).toBe(true);
    let rec = store.cols.pushOutbox.get('out_chk_1');
    expect(rec.status).toBe('partial');
    expect(rec.attempts).toBe(2);
    expect(rec.lastError).toContain('dev_chk_2:503');
    expect(Date.parse(rec.nextRetryAt)).toBe(baseTime + 15_000);

    // Before backoff expires -> skipped!
    const tooEarly = await runRecoveryAt(baseTime + 5_000);
    expect(tooEarly.pendingChecked).toBe(0);

    // Attempt 3 (+15s) -> nextRetryAt = +30s
    await runRecoveryAt(baseTime + 15_000);
    rec = store.cols.pushOutbox.get('out_chk_1');
    expect(rec.attempts).toBe(3);

    // Attempt 4 (+45s) -> nextRetryAt = +60s
    await runRecoveryAt(baseTime + 45_000);
    rec = store.cols.pushOutbox.get('out_chk_1');
    expect(rec.attempts).toBe(4);

    // Attempt 5 (+105s) -> transitions to terminal 'exhausted'!
    await runRecoveryAt(baseTime + 105_000);
    rec = store.cols.pushOutbox.get('out_chk_1');
    expect(rec.attempts).toBe(5);
    expect(rec.status).toBe('exhausted');
    expect(rec.nextRetryAt).toBe('');
    expect(sentTo.filter((e) => e === devSub1.endpoint)).toHaveLength(1); // Never re-sent to dev1!

    // Exhausted record is never retried again
    const afterExhaust = await runRecoveryAt(baseTime + 900_000);
    expect(afterExhaust.pendingChecked).toBe(0);
  });

  it('guards cross-device prefs sync with monotonic prefsUpdatedAt (409 STALE_PREFERENCES) and surfaces partialPeerSync', async () => {
    const subWin = await makeFakeSub('pref-win');
    const subMob = await makeFakeSub('pref-mob');
    const pwCred = await hashStaffPasswordEdge('pass1234');
    const emp = { id: 'emp_pref', fullName: 'سالم', role: 'employee', status: 'نشط', sessionVersion: 1, passwordHash: pwCred.hash, passwordSalt: pwCred.salt, permissions: { 'clients.view': true } };
    const devWin = { id: 'dev_pref_win', uid: TENANT_UID, staffId: 'emp_pref', active: true, removed: false, platform: 'Windows', permissionState: 'granted', endpoint: subWin.endpoint, subscription: subWin, prefs: { credits: true, soundEnabled: true }, prefsUpdatedAt: 2000, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    const devMob = { id: 'dev_pref_mob', uid: TENANT_UID, staffId: 'emp_pref', active: true, removed: false, platform: 'iOS', permissionState: 'granted', endpoint: subMob.endpoint, subscription: subMob, prefs: { credits: true, soundEnabled: false }, prefsUpdatedAt: 2000, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    devWin.deviceAttestation = await signDeviceAttestation(devWin, { STAFF_SESSION_SECRET: SESSION_SECRET });
    devMob.deviceAttestation = await signDeviceAttestation(devMob, { STAFF_SESSION_SECRET: SESSION_SECRET });

    const store = createMemoryFirestore([emp], [devWin, devMob]);
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url) => {
      if (String(url).includes('googleapis.com/service_accounts/v1/jwk/securetoken')) {
        return new Response(JSON.stringify({ keys: [jwtSigner.pubJwk] }), { status: 200 });
      }
      return origFetch(url);
    });

    try {
      const env = { VAPID_PUBLIC_KEY: vapidKeys.publicKey, VAPID_PRIVATE_KEY: vapidKeys.privateKey, STAFF_SESSION_SECRET: SESSION_SECRET, __firestoreClient: store.client };
      const { staffSessionToken } = await (await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/staff-session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtSigner.idToken}` },
          body: JSON.stringify({ action: 'login', staffId: 'emp_pref', password: 'pass1234' })
        }),
        params: { route: 'staff-session' },
        env
      })).json();

      // 1. Stale overwrite (prefsUpdatedAt = 1500 < stored 2000) returns 409 STALE_PREFERENCES
      const staleRes = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/register', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtSigner.idToken}`, 'X-Staff-Session': staffSessionToken },
          body: JSON.stringify({
            deviceId: 'dev_pref_win',
            staffId: 'emp_pref',
            prefsUpdatedAt: 1500,
            prefs: { credits: false, soundEnabled: false }
          })
        }),
        params: { route: 'register' },
        env
      });
      expect(staleRes.status).toBe(409);
      const staleJson = await staleRes.json();
      expect(staleJson.code).toBe('STALE_PREFERENCES');

      // 2. Peer failure flags partialPeerSync: true + failedPeerDeviceIds while keeping current device updated
      const origSet = store.client.setDocument.bind(store.client);
      store.client.setDocument = async (docPath, data, idToken, opts) => {
        if (docPath.endsWith('dev_pref_mob')) throw new Error('Peer write transient error');
        return origSet(docPath, data, idToken, opts);
      };

      const partialRes = await (await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/register', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtSigner.idToken}`, 'X-Staff-Session': staffSessionToken },
          body: JSON.stringify({
            deviceId: 'dev_pref_win',
            staffId: 'emp_pref',
            prefsUpdatedAt: 3000,
            syncAllStaffDevices: true,
            prefs: { credits: false, soundEnabled: true }
          })
        }),
        params: { route: 'register' },
        env
      })).json();

      expect(partialRes.ok).toBe(true);
      expect(partialRes.partialPeerSync).toBe(true);
      expect(partialRes.failedPeerDeviceIds).toEqual(['dev_pref_mob']);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('verifies PWA manifest, icons, sw.js push/deep-link rules, and index.html linkage', () => {
    const html = fs.readFileSync(path.resolve('index.html'), 'utf8');
    const manifest = JSON.parse(fs.readFileSync(path.resolve('public/manifest.webmanifest'), 'utf8'));
    const sw = fs.readFileSync(path.resolve('public/sw.js'), 'utf8');

    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(html).toContain('href="/icons/icon-192.png"');
    expect(manifest.id).toBe('/');
    expect(manifest.dir).toBe('rtl');
    expect(manifest.lang).toBe('ar');
    for (const icon of manifest.icons) {
      expect(fs.existsSync(path.resolve('public', icon.src.replace(/^\//, '')))).toBe(true);
    }
    expect(fs.existsSync(path.resolve('public/icons/badge-96.png'))).toBe(true);
    expect(fs.existsSync(path.resolve('public/icons/badge.png'))).toBe(true);
    expect(fs.existsSync(path.resolve('public/icons/apple-touch-icon.png'))).toBe(true);
    expect(sw).toContain('resolveNotificationBadge(payload.badge)');
    expect(sw).toContain("const DEFAULT_NOTIFICATION_BADGE = '/icons/badge-96.png'");
    expect(sw).toContain("const DEFAULT_NOTIFICATION_ICON = '/icons/icon-192.png'");
    expect(sw).toContain("addEventListener('push'");
    expect(sw).toContain("addEventListener('notificationclick'");
    expect(sw).toContain("url.pathname.startsWith('/api/')");
    expect(sw).toContain('PROGILIC_NOTIFICATION_CLICK');
    expect(sw).toContain('PROGILIC_PUSH_RECEIVED');
  });

  it('sequences offline backup mirrors -> activities -> push dispatch and preserves queues across logout/stopRealtimeSync', async () => {
    const configMod = await import('../../src/firebase/config.js');
    const firebaseMod = await import('../../src/firebase/service.js');
    const idbMod = await import('../../src/business/idbStorage.js');
    const storageMod = await import('../../src/business/storage.js');
    const timelineMod = await import('../../src/business/timelineService.js');
    const notifMod = await import('../../src/business/notificationService.js');
    const backupActions = await import('../../src/business/actions/backupActions.js');
    const backupService = await import('../../src/business/backupService.js');
    const confirmUtil = await import('../../src/utils/confirm.js');

    timelineMod.resetTimelineSyncGuards(TENANT_UID);
    setCurrentUser({ uid: TENANT_UID, email: 'g@p.dz', role: 'gerant', isEmployee: false });
    setCurrentStaffUser({ id: 'gerant', fullName: 'المدير', role: 'GERANT', permissions: { 'backup.create': true, 'backup.restore': true } }, TENANT_UID);

    const prevAuthUser = configMod.auth.currentUser;
    Object.defineProperty(configMod.auth, 'currentUser', {
      configurable: true,
      value: { uid: TENANT_UID, email: 'g@p.dz', getIdToken: async () => jwtSigner.idToken }
    });

    const onlineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const localBackups = [];
    vi.spyOn(idbMod, 'saveBackup').mockImplementation(async (_uid, b) => { localBackups.push(b); });
    vi.spyOn(idbMod, 'getBackups').mockImplementation(async () => localBackups);
    vi.spyOn(confirmUtil, 'showPrompt').mockResolvedValue('نسخة أوفلاين');

    const callOrder = [];
    vi.spyOn(firebaseMod, 'saveTenantBackup').mockImplementation(async (_uid, bak) => {
      callOrder.push(`backup:${bak.id}`);
      return bak;
    });
    vi.spyOn(firebaseMod, 'saveTenantActivity').mockImplementation(async (_uid, act) => {
      callOrder.push(`activity:${act.id}`);
      return act.id;
    });

    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (_url, init) => {
      const parsed = JSON.parse(init.body);
      callOrder.push(`dispatch:${parsed.notification.activityId}`);
      return new Response(JSON.stringify({ ok: true, sentCount: 1 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    });

    try {
      // 1. Offline backup create queues mirror + activity + push intent without calling cloud APIs
      await backupActions.triggerManualBackup();
      expect(localBackups).toHaveLength(1);
      const bakId = localBackups[0].id;
      expect(callOrder).toEqual([]);
      expect(localStorage.getItem(`progilic_pending_backup_mirrors_v1:${TENANT_UID}`)).toContain(bakId);
      expect(localStorage.getItem(`progilic_pending_activities_v1:${TENANT_UID}`)).toContain(bakId);

      // 2. Simulating logout / stopRealtimeSync() / account switch MUST NOT wipe persisted queues!
      await storageMod.stopRealtimeSync();
      timelineMod.resetTimelineSyncGuards(TENANT_UID);
      expect(localStorage.getItem(`progilic_pending_backup_mirrors_v1:${TENANT_UID}`)).toContain(bakId);
      expect(localStorage.getItem(`progilic_pending_activities_v1:${TENANT_UID}`)).toContain(bakId);

      // 3. Reconnect & login: mirror -> activity -> push dispatch MUST execute strictly in order!
      onlineSpy.mockReturnValue(true);
      notifMod.setStaffSessionToken('staff.tok');
      await timelineMod.syncPendingActivities(TENANT_UID);

      expect(callOrder).toHaveLength(3);
      expect(callOrder[0]).toBe(`backup:${bakId}`);
      expect(callOrder[1].startsWith('activity:')).toBe(true);
      expect(callOrder[2]).toBe(`dispatch:${callOrder[1].split(':')[1]}`);
      expect(localStorage.getItem(`progilic_pending_backup_mirrors_v1:${TENANT_UID}`)).toBeNull();
      expect(localStorage.getItem(`progilic_pending_activities_v1:${TENANT_UID}`)).toBeNull();
      expect(localStorage.getItem(`progilic_pending_push_intents_v1:${TENANT_UID}`)).toBeNull();

      // 4. Permanent permission-denied backup mirror failure skips doomed BACKUP_RESTORED push notification
      callOrder.length = 0;
      vi.spyOn(firebaseMod, 'saveTenantBackup').mockRejectedValue(Object.assign(new Error('Permission denied'), { code: 'permission-denied' }));
      const restoreOk = await backupService.restoreFromBackup(TENANT_UID, bakId);
      expect(restoreOk).toBe(true);
      expect(callOrder.filter((x) => x.startsWith('dispatch:'))).toHaveLength(0);
    } finally {
      notifMod.clearStaffSessionToken();
      globalThis.fetch = origFetch;
      Object.defineProperty(configMod.auth, 'currentUser', { configurable: true, value: prevAuthUser });
    }
  });

  it('falls back to IndexedDB on localStorage QuotaExceededError and reports failure honestly when all durable stores fail', async () => {
    const durableMod = await import('../../src/business/durableQueueStorage.js');

    // In-memory fake IndexedDB mock implementing open -> transaction -> objectStore get/put/delete
    const idbStoreData = new Map();
    const origIdbDesc = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
    const makeReq = (fn) => {
      const req = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
      queueMicrotask(() => {
        try {
          req.result = fn(req);
          req.onsuccess?.();
        } catch (err) {
          req.error = err;
          req.onerror?.();
        }
      });
      return req;
    };
    let shouldFailIdb = false;
    const fakeIndexedDb = {
      open: () => makeReq((openReq) => {
        if (shouldFailIdb) throw new Error('IDB_DISK_FULL');
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => {},
          close: () => {},
          transaction: () => {
            const tx = { oncomplete: null, onerror: null, onabort: null };
            const finishTx = () => queueMicrotask(() => tx.oncomplete?.());
            return {
              ...tx,
              set oncomplete(fn) { tx.oncomplete = fn; },
              get oncomplete() { return tx.oncomplete; },
              objectStore: () => ({
                get: (k) => makeReq(() => {
                  const val = idbStoreData.get(k) || null;
                  finishTx();
                  return val;
                }),
                put: (val) => makeReq(() => {
                  if (shouldFailIdb) throw new DOMException('IDB quota', 'QuotaExceededError');
                  idbStoreData.set(val.key, val);
                  finishTx();
                  return val.key;
                }),
                delete: (k) => makeReq(() => {
                  idbStoreData.delete(k);
                  finishTx();
                  return true;
                })
              })
            };
          }
        };
        openReq.onupgradeneeded?.();
        return db;
      })
    };

    Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: fakeIndexedDb });
    const quotaSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });

    try {
      const key = `progilic_pending_push_intents_v1:${TENANT_UID}`;
      const sample = [{ activityId: 'act_idb_1', activity: { id: 'act_idb_1', type: 'CLIENT_CREATED' }, meta: {} }];

      // 1. localStorage throws QuotaExceededError -> falls back cleanly to IndexedDB
      const resFallback = await durableMod.persistQueueDurably(key, sample);
      expect(resFallback.ok).toBe(true);
      expect(resFallback.backend).toBe('indexeddb');
      expect(idbStoreData.get(key)?.items).toHaveLength(1);

      const hydrated = await durableMod.hydrateDurableQueue(key, [], (it) => it?.activityId);
      expect(hydrated).toHaveLength(1);
      expect(hydrated[0].activityId).toBe('act_idb_1');

      // 2. Both localStorage AND IndexedDB fail -> MUST return ok: false & expose error honestly
      shouldFailIdb = true;
      const resBothFail = await durableMod.persistQueueDurably(key, sample);
      expect(resBothFail.ok).toBe(false);
      expect(resBothFail.backend).toBe('memory-only');
      expect(resBothFail.quotaExceeded).toBe(true);
      expect(S.pendingQueueStorageError).toBeTruthy();
    } finally {
      quotaSpy.mockRestore();
      if (origIdbDesc) Object.defineProperty(globalThis, 'indexedDB', origIdbDesc);
      else delete globalThis.indexedDB;
    }
  });

  it('prevents duplicate pushes on simultaneous concurrent /api/push/dispatch requests with the same idempotencyKey', async () => {
    const peerSub = await makeFakeSub('race-peer');
    const pwCred = await hashStaffPasswordEdge('pass1234');
    const actorStaff = { id: 'gerant', fullName: 'المدير', role: 'GERANT', status: 'نشط', sessionVersion: 1, passwordHash: pwCred.hash, passwordSalt: pwCred.salt, permissions: {} };
    const peerStaff = { id: 'peer_race', fullName: 'زميل', role: 'employee', status: 'نشط', sessionVersion: 1, permissions: { 'clients.view': true } };
    const devPeer = { id: 'dev_race_peer', uid: TENANT_UID, staffId: 'peer_race', active: true, removed: false, platform: 'Web', permissionState: 'granted', endpoint: peerSub.endpoint, subscription: peerSub, prefs: { clients: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    devPeer.deviceAttestation = await signDeviceAttestation(devPeer, { STAFF_SESSION_SECRET: SESSION_SECRET });

    const actDoc = { id: 'act_race_1', clientId: 99, clientName: 'عميل سباق', type: 'CLIENT_CREATED', category: 'clients', title: 'إضافة عميل', description: 'سباق', timestamp: new Date().toISOString(), userName: 'المدير', userRole: 'GERANT', userId: 'gerant', actorUid: TENANT_UID, source: 'online-crm', meta: {} };
    const store = createMemoryFirestore([actorStaff, peerStaff], [devPeer], {
      activities: [actDoc],
      clients: [{ id: 99, fullName: 'عميل سباق' }]
    });

    // Inject async yield before outbox createDocument so both concurrent calls overlap cleanly
    const origCreate = store.client.createDocument.bind(store.client);
    let createDelayCount = 0;
    store.client.createDocument = async (colPath, docId, data) => {
      if (colPath.endsWith('/pushOutbox') && createDelayCount < 2) {
        createDelayCount++;
        await new Promise((r) => setTimeout(r, 15));
      }
      return origCreate(colPath, docId, data);
    };

    const deliveredEndpoints = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url, init) => {
      if (String(url).includes('googleapis.com/service_accounts/v1/jwk/securetoken')) {
        return new Response(JSON.stringify({ keys: [jwtSigner.pubJwk] }), { status: 200 });
      }
      if (String(url) === peerSub.endpoint) {
        deliveredEndpoints.push(String(url));
        await new Promise((r) => setTimeout(r, 20));
        return new Response('', { status: 201 });
      }
      return origFetch(url, init);
    });

    try {
      const env = { VAPID_PUBLIC_KEY: vapidKeys.publicKey, VAPID_PRIVATE_KEY: vapidKeys.privateKey, STAFF_SESSION_SECRET: SESSION_SECRET, __firestoreClient: store.client, __retryDelayMs: 1 };
      const { staffSessionToken } = await (await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/staff-session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtSigner.idToken}` },
          body: JSON.stringify({ action: 'login', staffId: 'gerant', password: 'pass1234' })
        }),
        params: { route: 'staff-session' },
        env
      })).json();

      const makeReq = () => onPushRouteRequest({
        request: new Request('https://crm.test/api/push/dispatch', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtSigner.idToken}`, 'X-Staff-Session': staffSessionToken },
          body: JSON.stringify({
            notification: { activityId: 'act_race_1', idempotencyKey: 'idem_race_simultaneous', type: 'CLIENT_CREATED', clientId: 99, title: 'عميل سباق', body: 'وصف' }
          })
        }),
        params: { route: 'dispatch' },
        env
      });

      const [r1, r2] = await Promise.all([makeReq(), makeReq()]);
      const [b1, b2] = await Promise.all([r1.json(), r2.json()]);

      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      expect(deliveredEndpoints).toHaveLength(1);
      expect(b1.sentCount + b2.sentCount).toBe(1);
      expect([b1, b2].some((b) => b.inProgress === true || b.deduplicated === true)).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('propagates per-device checkpoint failures and returns 502 when outbox recovery fails to persist final state', async () => {
    const devSub1 = await makeFakeSub('ckf-1');
    const devSub2 = await makeFakeSub('ckf-2');
    const emp = { id: 'emp_ckf', fullName: 'موظف', role: 'employee', status: 'نشط', sessionVersion: 1, permissions: { 'clients.view': true } };
    const dev1 = { id: 'dev_ckf_1', uid: TENANT_UID, staffId: 'emp_ckf', active: true, removed: false, platform: 'Web', permissionState: 'granted', endpoint: devSub1.endpoint, subscription: devSub1, prefs: { clients: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    const dev2 = { id: 'dev_ckf_2', uid: TENANT_UID, staffId: 'emp_ckf', active: true, removed: false, platform: 'Android', permissionState: 'granted', endpoint: devSub2.endpoint, subscription: devSub2, prefs: { clients: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    dev1.deviceAttestation = await signDeviceAttestation(dev1, { STAFF_SESSION_SECRET: SESSION_SECRET });
    dev2.deviceAttestation = await signDeviceAttestation(dev2, { STAFF_SESSION_SECRET: SESSION_SECRET });

    const store = createMemoryFirestore([emp], [dev1, dev2], {
      notifications: [{ id: 'ntf_ckf_1', uid: TENANT_UID, activityId: 'act_ckf_1', idempotencyKey: 'idem_ckf_1', type: 'CLIENT_CREATED', category: 'clients', requiredPerm: 'clients.view', actorStaffId: 'gerant', title: 'إضافة', body: 'نص', safeBody: 'نص', priority: 'normal', createdAt: new Date().toISOString() }],
      outbox: [{ id: 'out_ckf_1', uid: TENANT_UID, notificationId: 'ntf_ckf_1', idempotencyKey: 'idem_ckf_1', type: 'CLIENT_CREATED', category: 'clients', actorStaffId: 'gerant', status: 'failed', attempts: 1, maxAttempts: 5, sentCount: 0, skippedCount: 0, failedCount: 2, deliveredDeviceIds: [], goneDeviceIds: [], leaseOwner: '', leaseUntil: '', nextRetryAt: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }]
    });

    // Fail on the checkpoint write right after dev1 -> dev2 MUST NOT be pushed, and recovery MUST return ok: false / 502
    const origSetDoc = store.client.setDocument.bind(store.client);
    store.client.setDocument = async (p, d, tok, opts) => {
      if (p.includes('out_ckf_1') && d.status === 'processing' && Array.isArray(d.deliveredDeviceIds) && d.deliveredDeviceIds.includes('dev_ckf_1')) {
        throw new Error('CHECKPOINT_DISK_WRITE_FAILED');
      }
      return origSetDoc(p, d, tok, opts);
    };

    const pushedEndpoints = [];
    const recRes = await runOutboxRecoveryForTenant({
      uid: TENANT_UID,
      idToken: jwtSigner.idToken,
      firestoreClient: store.client,
      getVapidConfig: () => ({ publicKey: vapidKeys.publicKey, privateKey: vapidKeys.privateKey }),
      sendPushNotification: async (sub) => { pushedEndpoints.push(sub.endpoint); },
      envSecrets: { STAFF_SESSION_SECRET: SESSION_SECRET },
      retryDelayMs: 1
    });

    expect(pushedEndpoints).toEqual([devSub1.endpoint]);
    expect(recRes.ok).toBe(false);
    expect(recRes.status).toBe(502);
    expect(recRes.recoveredIds).toEqual([]);
    expect(recRes.failedRecoveries).toHaveLength(1);
  });

  it('rejects equal prefsUpdatedAt (===) with 409 STALE_PREFERENCES and keeps soundEnabled strictly local in client saveNotificationPreferencesForDevice', async () => {
    const configMod = await import('../../src/firebase/config.js');
    const notifMod = await import('../../src/business/notificationService.js');
    const subWin = await makeFakeSub('eq-win');
    const subMob = await makeFakeSub('eq-mob');
    const pwCred = await hashStaffPasswordEdge('pass1234');
    const emp = { id: 'emp_eq', fullName: 'نادية', role: 'employee', status: 'نشط', sessionVersion: 1, passwordHash: pwCred.hash, passwordSalt: pwCred.salt, permissions: { 'clients.view': true, 'credits.view': true } };
    const devWin = { id: 'dev_eq_win', uid: TENANT_UID, staffId: 'emp_eq', active: true, removed: false, platform: 'Windows', permissionState: 'granted', endpoint: subWin.endpoint, subscription: subWin, prefs: { credits: true, soundEnabled: true }, prefsUpdatedAt: 2000, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    const devMob = { id: 'dev_eq_mob', uid: TENANT_UID, staffId: 'emp_eq', active: true, removed: false, platform: 'iOS', permissionState: 'granted', endpoint: subMob.endpoint, subscription: subMob, prefs: { credits: true, soundEnabled: false }, prefsUpdatedAt: 1500, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    devWin.deviceAttestation = await signDeviceAttestation(devWin, { STAFF_SESSION_SECRET: SESSION_SECRET });
    devMob.deviceAttestation = await signDeviceAttestation(devMob, { STAFF_SESSION_SECRET: SESSION_SECRET });

    const store = createMemoryFirestore([emp], [devWin, devMob]);
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url) => {
      if (String(url).includes('googleapis.com/service_accounts/v1/jwk/securetoken')) {
        return new Response(JSON.stringify({ keys: [jwtSigner.pubJwk] }), { status: 200 });
      }
      return origFetch(url);
    });

    try {
      const env = { VAPID_PUBLIC_KEY: vapidKeys.publicKey, VAPID_PRIVATE_KEY: vapidKeys.privateKey, STAFF_SESSION_SECRET: SESSION_SECRET, __firestoreClient: store.client };
      const { staffSessionToken } = await (await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/staff-session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtSigner.idToken}` },
          body: JSON.stringify({ action: 'login', staffId: 'emp_eq', password: 'pass1234' })
        }),
        params: { route: 'staff-session' },
        env
      })).json();

      // 1. Equal prefsUpdatedAt (2000 === 2000) MUST return 409 STALE_PREFERENCES
      const equalRes = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/register', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtSigner.idToken}`, 'X-Staff-Session': staffSessionToken },
          body: JSON.stringify({
            deviceId: 'dev_eq_win',
            staffId: 'emp_eq',
            prefsUpdatedAt: 2000,
            prefs: { credits: false, soundEnabled: false }
          })
        }),
        params: { route: 'register' },
        env
      });
      expect(equalRes.status).toBe(409);
      expect((await equalRes.json()).code).toBe('STALE_PREFERENCES');

      // 2. Client saveNotificationPreferencesForDevice: soundEnabled-only change sets syncAllStaffDevices=false; peer soundEnabled stays false when credits synced
      const prevAuthUser = configMod.auth.currentUser;
      Object.defineProperty(configMod.auth, 'currentUser', {
        configurable: true,
        value: { uid: TENANT_UID, getIdToken: async () => jwtSigner.idToken }
      });
      localStorage.setItem('progilic_push_device_id', 'dev_eq_win');
      setCurrentUser({ uid: TENANT_UID, email: 'n@p.dz', role: 'employee', isEmployee: true });
      setCurrentStaffUser(emp, TENANT_UID);
      notifMod.setStaffSessionToken(staffSessionToken);
      updateState({ pushDevices: [devWin, devMob] });

      const capturedPayloads = [];
      globalThis.fetch = vi.fn(async (url, init) => {
        if (String(url).includes('/api/push/register')) {
          const parsedBody = JSON.parse(init.body);
          capturedPayloads.push(parsedBody);
          const resp = await onPushRouteRequest({
            request: new Request('https://crm.test/api/push/register', {
              method: 'POST',
              headers: init.headers,
              body: init.body
            }),
            params: { route: 'register' },
            env
          });
          return resp;
        }
        if (String(url).includes('/api/push/devices')) {
          return new Response(JSON.stringify({ ok: true, devices: Array.from(store.cols.pushDevices.values()) }), { status: 200 });
        }
        return origFetch(url, init);
      });

      try {
        await notifMod.saveNotificationPreferencesForDevice({ soundEnabled: false });
        expect(capturedPayloads[0].syncAllStaffDevices).toBe(false);
        expect(store.cols.pushDevices.get('dev_eq_mob').prefsUpdatedAt).toBe(1500);

        await notifMod.saveNotificationPreferencesForDevice({ credits: false });
        expect(capturedPayloads[1].syncAllStaffDevices).toBe(true);
        expect(store.cols.pushDevices.get('dev_eq_mob').prefs.credits).toBe(false);
        expect(store.cols.pushDevices.get('dev_eq_mob').prefs.soundEnabled).toBe(false);
      } finally {
        notifMod.clearStaffSessionToken();
        Object.defineProperty(configMod.auth, 'currentUser', { configurable: true, value: prevAuthUser });
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  function installFakeIndexedDbMock() {
    const idbStoreData = new Map();
    const origIdbDesc = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
    const state = {
      idbStoreData,
      failOpen: false,
      failPut: false,
      failDelete: false,
      failRead: false
    };
    const makeReq = (fn) => {
      const req = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
      queueMicrotask(() => {
        try {
          req.result = fn(req);
          req.onsuccess?.();
        } catch (err) {
          req.error = err;
          req.onerror?.();
        }
      });
      return req;
    };
    const fakeIndexedDb = {
      open: () => makeReq((openReq) => {
        if (state.failOpen) throw new Error('IDB_DISK_FULL');
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => {},
          close: () => {},
          transaction: () => {
            const tx = { oncomplete: null, onerror: null, onabort: null };
            const finishTx = () => queueMicrotask(() => tx.oncomplete?.());
            const failTx = (err) => queueMicrotask(() => {
              tx.error = err;
              tx.onerror?.();
            });
            return {
              ...tx,
              set oncomplete(fn) { tx.oncomplete = fn; },
              get oncomplete() { return tx.oncomplete; },
              set onerror(fn) { tx.onerror = fn; },
              get onerror() { return tx.onerror; },
              objectStore: () => ({
                get: (k) => makeReq(() => {
                  if (state.failRead) {
                    const err = new Error('IDB_READ_FAILED');
                    failTx(err);
                    throw err;
                  }
                  const val = idbStoreData.get(k) || null;
                  finishTx();
                  return val ? structuredClone(val) : null;
                }),
                put: (val) => makeReq(() => {
                  if (state.failPut) {
                    const err = new DOMException('IDB quota', 'QuotaExceededError');
                    failTx(err);
                    throw err;
                  }
                  idbStoreData.set(val.key, structuredClone(val));
                  finishTx();
                  return val.key;
                }),
                delete: (k) => makeReq(() => {
                  if (state.failDelete) {
                    const err = new Error('IDB_DELETE_FAILED');
                    failTx(err);
                    throw err;
                  }
                  idbStoreData.delete(k);
                  finishTx();
                  return true;
                })
              })
            };
          }
        };
        openReq.onupgradeneeded?.();
        return db;
      })
    };
    Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: fakeIndexedDb });
    return {
      state,
      restore() {
        if (origIdbDesc) Object.defineProperty(globalThis, 'indexedDB', origIdbDesc);
        else delete globalThis.indexedDB;
      }
    };
  }

  it('1) sequences offline backup mirror -> activity -> push dispatch strictly even after transient mirror retry failure', async () => {
    const configMod = await import('../../src/firebase/config.js');
    const firebaseMod = await import('../../src/firebase/service.js');
    const idbMod = await import('../../src/business/idbStorage.js');
    const timelineMod = await import('../../src/business/timelineService.js');
    const notifMod = await import('../../src/business/notificationService.js');
    const backupActions = await import('../../src/business/actions/backupActions.js');
    const confirmUtil = await import('../../src/utils/confirm.js');

    await timelineMod.clearPendingTimelineQueues(TENANT_UID);
    timelineMod.resetTimelineMemoryForReloadTests(TENANT_UID);
    setCurrentUser({ uid: TENANT_UID, email: 'g@p.dz', role: 'gerant', isEmployee: false });
    setCurrentStaffUser({ id: 'gerant', fullName: 'المدير', role: 'GERANT', permissions: { 'backup.create': true } }, TENANT_UID);

    const prevAuthUser = configMod.auth.currentUser;
    Object.defineProperty(configMod.auth, 'currentUser', {
      configurable: true,
      value: { uid: TENANT_UID, email: 'g@p.dz', getIdToken: async () => jwtSigner.idToken }
    });

    const onlineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const localBackups = [];
    vi.spyOn(idbMod, 'saveBackup').mockImplementation(async (_uid, b) => { localBackups.push(b); });
    vi.spyOn(idbMod, 'getBackups').mockImplementation(async () => localBackups);
    vi.spyOn(confirmUtil, 'showPrompt').mockResolvedValue('نسخة أوفلاين متسلسلة');

    const callOrder = [];
    let mirrorCalls = 0;
    vi.spyOn(firebaseMod, 'saveTenantBackup').mockImplementation(async (_uid, bak) => {
      mirrorCalls++;
      if (mirrorCalls === 1) {
        const transientErr = new Error('NETWORK_TIMEOUT');
        transientErr.status = 503;
        throw transientErr;
      }
      callOrder.push(`backup:${bak.id}`);
      return bak;
    });
    vi.spyOn(firebaseMod, 'saveTenantActivity').mockImplementation(async (_uid, act) => {
      callOrder.push(`activity:${act.id}`);
      return act.id;
    });

    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (_url, init) => {
      const parsed = JSON.parse(init.body);
      callOrder.push(`dispatch:${parsed.notification.activityId}`);
      return new Response(JSON.stringify({ ok: true, sentCount: 1 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    });

    try {
      await backupActions.triggerManualBackup();
      expect(localBackups).toHaveLength(1);
      const bakId = localBackups[0].id;
      expect(callOrder).toEqual([]);

      // Simulate reconnect: first attempt fails mirror transiently (503) -> MUST keep mirror queued AND NOT upload activity or dispatch push!
      onlineSpy.mockReturnValue(true);
      notifMod.setStaffSessionToken('staff.tok');
      const doneFirst = await timelineMod.syncPendingActivities(TENANT_UID);
      expect(doneFirst).toBe(false);
      expect(callOrder).toEqual([]);
      expect(localStorage.getItem(`progilic_pending_backup_mirrors_v1:${TENANT_UID}`)).toContain(bakId);

      // Next retry succeeds -> strict sequence: saveTenantBackup -> saveTenantActivity -> /api/push/dispatch
      const doneSecond = await timelineMod.syncPendingActivities(TENANT_UID);
      expect(doneSecond).toBe(true);
      expect(callOrder).toHaveLength(3);
      expect(callOrder[0]).toBe(`backup:${bakId}`);
      expect(callOrder[1].startsWith('activity:')).toBe(true);
      expect(callOrder[2]).toBe(`dispatch:${callOrder[1].split(':')[1]}`);
    } finally {
      await timelineMod.clearPendingTimelineQueues(TENANT_UID);
      notifMod.clearStaffSessionToken();
      globalThis.fetch = origFetch;
      Object.defineProperty(configMod.auth, 'currentUser', { configurable: true, value: prevAuthUser });
    }
  });

  it('2) blocks and scrubs pre-existing & retry-generated notification intents on permanent backup mirror rejection and warns the user', async () => {
    const configMod = await import('../../src/firebase/config.js');
    const firebaseMod = await import('../../src/firebase/service.js');
    const idbMod = await import('../../src/business/idbStorage.js');
    const timelineMod = await import('../../src/business/timelineService.js');
    const notifMod = await import('../../src/business/notificationService.js');
    const backupActions = await import('../../src/business/actions/backupActions.js');
    const confirmUtil = await import('../../src/utils/confirm.js');
    const toastUtil = await import('../../src/utils/toast.js');

    await timelineMod.clearPendingTimelineQueues(TENANT_UID);
    timelineMod.resetTimelineMemoryForReloadTests(TENANT_UID);
    setCurrentUser({ uid: TENANT_UID, email: 'g@p.dz', role: 'gerant', isEmployee: false });
    setCurrentStaffUser({ id: 'gerant', fullName: 'المدير', role: 'GERANT', permissions: { 'backup.create': true } }, TENANT_UID);

    const prevAuthUser = configMod.auth.currentUser;
    Object.defineProperty(configMod.auth, 'currentUser', {
      configurable: true,
      value: { uid: TENANT_UID, email: 'g@p.dz', getIdToken: async () => jwtSigner.idToken }
    });

    const onlineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const localBackups = [];
    vi.spyOn(idbMod, 'saveBackup').mockImplementation(async (_uid, b) => { localBackups.push(b); });
    vi.spyOn(idbMod, 'getBackups').mockImplementation(async () => localBackups);
    vi.spyOn(confirmUtil, 'showPrompt').mockResolvedValue('نسخة مرفوضة دائماً');
    const toastSpy = vi.spyOn(toastUtil, 'showToast').mockImplementation(() => {});

    const savedActivities = [];
    vi.spyOn(firebaseMod, 'saveTenantBackup').mockRejectedValue(Object.assign(new Error('Permission denied'), { code: 'permission-denied', status: 403 }));
    vi.spyOn(firebaseMod, 'saveTenantActivity').mockImplementation(async (_uid, act) => {
      savedActivities.push(act);
      return act.id;
    });

    const dispatchedCalls = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (_url, init) => {
      dispatchedCalls.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ ok: true, sentCount: 1 }), { status: 200 });
    });

    try {
      await backupActions.triggerManualBackup();
      const bakId = localBackups[0].id;

      // Pre-existing intent MUST exist in queue before reconnect
      const rawIntentsBefore = localStorage.getItem(`progilic_pending_push_intents_v1:${TENANT_UID}`);
      expect(rawIntentsBefore).toContain(bakId);

      // Reconnect online and run sync -> saveTenantBackup fails with permanent 403 permission-denied
      onlineSpy.mockReturnValue(true);
      notifMod.setStaffSessionToken('staff.tok');
      await timelineMod.syncPendingActivities(TENANT_UID);

      // Audit activity may stay saved locally/marked local-only, but NO notification was dispatched AND pre-existing intent was scrubbed!
      expect(dispatchedCalls).toHaveLength(0);
      expect(savedActivities.some((a) => a.type === ActivityType.BACKUP_CREATED && a.meta?.backupMirrorPermanentError === true)).toBe(true);
      expect(localStorage.getItem(`progilic_pending_push_intents_v1:${TENANT_UID}`)).toBeNull();
      expect(toastSpy).toHaveBeenCalledWith(
        expect.stringContaining('محلية فقط ولم تُرفع'),
        'error',
        expect.anything()
      );

      // Even after simulated reload and explicit intent replay, rejected backup ID must never dispatch!
      timelineMod.resetTimelineMemoryForReloadTests(TENANT_UID);
      await timelineMod.syncPendingNotificationIntents(TENANT_UID);
      expect(dispatchedCalls).toHaveLength(0);
    } finally {
      await timelineMod.clearPendingTimelineQueues(TENANT_UID);
      notifMod.clearStaffSessionToken();
      globalThis.fetch = origFetch;
      Object.defineProperty(configMod.auth, 'currentUser', { configurable: true, value: prevAuthUser });
    }
  });

  it('3) does not mark backup operation as saved or ready for sync when both localStorage and IndexedDB fail', async () => {
    const firebaseMod = await import('../../src/firebase/service.js');
    const idbMod = await import('../../src/business/idbStorage.js');
    const timelineMod = await import('../../src/business/timelineService.js');
    const backupActions = await import('../../src/business/actions/backupActions.js');
    const confirmUtil = await import('../../src/utils/confirm.js');
    const toastUtil = await import('../../src/utils/toast.js');

    await timelineMod.clearPendingTimelineQueues(TENANT_UID);
    timelineMod.resetTimelineMemoryForReloadTests(TENANT_UID);
    setCurrentUser({ uid: TENANT_UID, email: 'g@p.dz', role: 'gerant', isEmployee: false });
    setCurrentStaffUser({ id: 'gerant', fullName: 'المدير', role: 'GERANT', permissions: { 'backup.create': true } }, TENANT_UID);

    const onlineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const localBackups = [];
    vi.spyOn(idbMod, 'saveBackup').mockImplementation(async (_uid, b) => { localBackups.push(b); });
    vi.spyOn(idbMod, 'getBackups').mockImplementation(async () => localBackups);
    vi.spyOn(confirmUtil, 'showPrompt').mockResolvedValue('نسخة مع فشل كل المخازن');
    vi.spyOn(firebaseMod, 'saveTenantBackup').mockRejectedValue(new Error('OFFLINE'));
    const toastSpy = vi.spyOn(toastUtil, 'showToast').mockImplementation(() => {});

    const idbMock = installFakeIndexedDbMock();
    idbMock.state.failOpen = true;
    const quotaSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });

    try {
      await backupActions.triggerManualBackup();
      expect(S.timelineCloudStatus).toBe('storage-failed');
      expect(S.timelineCloudStatus).not.toBe('pending');
      expect(S.timelineCloudStatus).not.toBe('synced');
      expect(toastSpy).not.toHaveBeenCalledWith(expect.stringContaining('بنجاح'), 'success');
      expect(toastSpy).toHaveBeenCalledWith(expect.stringContaining('تعذر'), 'error');
      expect(localStorage.getItem(`progilic_pending_backup_mirrors_v1:${TENANT_UID}`)).toBeNull();
      expect(localStorage.getItem(`progilic_pending_activities_v1:${TENANT_UID}`)).toBeNull();
      expect(localStorage.getItem(`progilic_pending_push_intents_v1:${TENANT_UID}`)).toBeNull();
    } finally {
      onlineSpy.mockRestore();
      quotaSpy.mockRestore();
      idbMock.restore();
    }
  });

  it('4) prevents IndexedDB resurrection across reload when IDB delete fails while LS succeeds, and fails delete if no durable tombstone can be persisted', async () => {
    const configMod = await import('../../src/firebase/config.js');
    const durableMod = await import('../../src/business/durableQueueStorage.js');
    const timelineMod = await import('../../src/business/timelineService.js');
    const notifMod = await import('../../src/business/notificationService.js');

    const idbMock = installFakeIndexedDbMock();
    const key = `progilic_pending_push_intents_v1:${TENANT_UID}`;
    const sampleIntent = {
      activityId: 'act_no_resurrect_1',
      activity: {
        id: 'act_no_resurrect_1',
        type: ActivityType.CLIENT_CREATED,
        clientId: 501,
        clientName: 'عميل 501',
        title: 'إضافة',
        description: 'تفاصيل',
        timestamp: new Date().toISOString(),
        actorUid: TENANT_UID,
        source: 'local',
        meta: {}
      },
      meta: {},
      createdAt: new Date().toISOString()
    };

    const prevAuthUser = configMod.auth.currentUser;
    Object.defineProperty(configMod.auth, 'currentUser', {
      configurable: true,
      value: { uid: TENANT_UID, email: 'g@p.dz', getIdToken: async () => jwtSigner.idToken }
    });
    setCurrentUser({ uid: TENANT_UID, email: 'g@p.dz', role: 'gerant', isEmployee: false });
    setCurrentStaffUser({ id: 'gerant', fullName: 'المدير', role: 'GERANT', permissions: { 'clients.create': true } }, TENANT_UID);

    const quotaSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });

    const dispatched = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (_url, init) => {
      dispatched.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ ok: true, sentCount: 1 }), { status: 200 });
    });

    try {
      // A. Save item into IndexedDB because localStorage throws QuotaExceededError
      const saveRes = await durableMod.persistQueueDurably(key, [sampleIntent], { idSelector: (it) => it?.activityId });
      expect(saveRes.ok).toBe(true);
      expect(saveRes.backend).toBe('indexeddb');
      expect(idbMock.state.idbStoreData.get(key)?.items).toHaveLength(1);

      // B. If IndexedDB delete fails AND localStorage tombstone ALSO fails (still full), deletion MUST return ok: false
      //    and timelineService MUST NOT lose/drop the item from local state!
      idbMock.state.failDelete = true;
      idbMock.state.failPut = true;
      const unsafeRemoveRes = await timelineMod.removePendingPushIntent(TENANT_UID, 'act_no_resurrect_1');
      expect(unsafeRemoveRes.ok).toBe(false);
      expect(unsafeRemoveRes.staleIdbCopyPendingCleanup).toBe(true);
      const stillPresent = await durableMod.hydrateDurableQueue(key, [], (it) => it?.activityId);
      expect(stillPresent).toHaveLength(1);
      expect(stillPresent[0].activityId).toBe('act_no_resurrect_1');

      // C. Now allow localStorage tombstone write while IndexedDB delete STILL fails ->
      //    tombstone persists durably in LS; after simulated reload item MUST NOT resurrect or dispatch!
      quotaSpy.mockRestore();
      const tombDeleteRes = await timelineMod.removePendingPushIntent(TENANT_UID, 'act_no_resurrect_1');
      expect(tombDeleteRes.ok).toBe(true);
      expect(tombDeleteRes.tombstonePersisted).toBe(true);
      expect(tombDeleteRes.staleIdbCopyPendingCleanup).toBe(true);
      expect(idbMock.state.idbStoreData.get(key)?.items).toHaveLength(1); // Stale copy still physically inside IDB!

      // Simulate full page reload
      timelineMod.resetTimelineMemoryForReloadTests(TENANT_UID);
      const afterReload = await durableMod.hydrateDurableQueue(key, [], (it) => it?.activityId);
      expect(afterReload).toEqual([]);

      notifMod.setStaffSessionToken('staff.tok');
      await timelineMod.syncPendingNotificationIntents(TENANT_UID);
      expect(dispatched).toHaveLength(0);
    } finally {
      quotaSpy.mockRestore();
      idbMock.restore();
      notifMod.clearStaffSessionToken();
      globalThis.fetch = origFetch;
      Object.defineProperty(configMod.auth, 'currentUser', { configurable: true, value: prevAuthUser });
    }
  });

  it('5) deletes queue items cleanly from both localStorage and IndexedDB and stays empty after simulated reload', async () => {
    const durableMod = await import('../../src/business/durableQueueStorage.js');
    const timelineMod = await import('../../src/business/timelineService.js');

    const idbMock = installFakeIndexedDbMock();
    const key = `progilic_pending_push_intents_v1:${TENANT_UID}`;
    const sample = [{ activityId: 'act_clean_del_1', activity: { id: 'act_clean_del_1', type: ActivityType.CLIENT_CREATED }, meta: {} }];

    try {
      const writeBoth = await durableMod.persistQueueDurably(key, sample, {
        mirrorToIdb: true,
        idSelector: (it) => it?.activityId
      });
      expect(writeBoth.ok).toBe(true);
      expect(writeBoth.backend).toBe('both');
      expect(localStorage.getItem(key)).toContain('act_clean_del_1');
      expect(idbMock.state.idbStoreData.get(key)?.items).toHaveLength(1);

      const delBoth = await durableMod.persistQueueDurably(key, [], {
        idSelector: (it) => it?.activityId
      });
      expect(delBoth.ok).toBe(true);
      expect(delBoth.allStoresSynced).toBe(true);
      expect(localStorage.getItem(key)).toBeNull();
      expect(localStorage.getItem(`${key}:__meta_v1`)).toBeNull();
      expect(idbMock.state.idbStoreData.has(key)).toBe(false);
      expect(idbMock.state.idbStoreData.has(`${key}:__meta_v1`)).toBe(false);

      // Simulate page reload -> must remain completely empty
      timelineMod.resetTimelineMemoryForReloadTests(TENANT_UID);
      const afterReload = await durableMod.hydrateDurableQueue(key, [], (it) => it?.activityId);
      expect(afterReload).toEqual([]);
    } finally {
      idbMock.restore();
    }
  });

  it('6) sends Firebase ID token via proxy-safe X-Firebase-Auth header (avoiding Cloud Run 403 Authorization interception) and handles non-JSON 403 cleanly', async () => {
    const configMod = await import('../../src/firebase/config.js');
    const notifMod = await import('../../src/business/notificationService.js');

    const { hash, salt } = await hashStaffPasswordEdge('gerant-password-123');
    const store = createMemoryFirestore([
      { id: 'gerant', fullName: 'المدير', role: 'GERANT', status: 'نشط', passwordHash: hash, passwordSalt: salt, sessionVersion: 0 }
    ]);

    const prevAuthUser = configMod.auth.currentUser;
    Object.defineProperty(configMod.auth, 'currentUser', {
      configurable: true,
      value: { uid: TENANT_UID, email: 'g@p.dz', getIdToken: async () => jwtSigner.idToken }
    });

    const capturedHeaders = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url, init) => {
      if (String(url).includes('googleapis.com/service_accounts/v1/jwk/securetoken')) {
        return new Response(JSON.stringify({ keys: [jwtSigner.pubJwk] }), { status: 200 });
      }
      capturedHeaders.push({ url: String(url), headers: init?.headers || {} });
      return await onPushRouteRequest({
        request: new Request(`https://crm.test${url}`, {
          method: init?.method || 'POST',
          headers: init?.headers || {},
          body: init?.body
        }),
        params: { route: 'staff-session' },
        env: {
          __firestoreClient: store.client,
          __requireSecretInProd: true,
          VAPID_PUBLIC_KEY: vapidKeys.publicKey,
          VAPID_PRIVATE_KEY: vapidKeys.privateKey,
          STAFF_SESSION_SECRET: SESSION_SECRET
        }
      });
    });

    try {
      const sessionRes = await notifMod.establishStaffSessionFromServer({
        action: 'login',
        staffId: 'gerant',
        password: 'gerant-password-123'
      });
      expect(sessionRes?.ok).toBe(true);
      expect(typeof sessionRes?.staffSessionToken).toBe('string');
      expect(capturedHeaders).toHaveLength(1);
      expect(capturedHeaders[0].headers['X-Firebase-Auth']).toBe(jwtSigner.idToken);
      expect(capturedHeaders[0].headers.Authorization).toBeUndefined();

      // Verify non-JSON 403 proxy response maps to localized error + HTTP_403 code instead of raw "HTTP_403" message
      globalThis.fetch = vi.fn(async () => new Response('<html>Forbidden</html>', {
        status: 403,
        headers: { 'Content-Type': 'text/html' }
      }));
      await expect(notifMod.establishStaffSessionFromServer({
        action: 'login',
        staffId: 'gerant',
        password: 'gerant-password-123'
      })).rejects.toMatchObject({
        status: 403,
        code: 'HTTP_403',
        message: expect.stringContaining('HTTP 403')
      });
    } finally {
      notifMod.clearStaffSessionToken();
      globalThis.fetch = origFetch;
      Object.defineProperty(configMod.auth, 'currentUser', { configurable: true, value: prevAuthUser });
    }
  });

  it('7) returns structured JSON HTTP 500 (FIRESTORE_PERMISSION_ERROR) instead of 403/502 when Firestore lookup fails so upstream proxies do not intercept errors', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url) => {
      if (String(url).includes('googleapis.com/service_accounts/v1/jwk/securetoken')) {
        return new Response(JSON.stringify({ keys: [jwtSigner.pubJwk] }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    try {
      const failingFirestore = {
        async listCollection() {
          const err = new Error('Missing or insufficient permissions.');
          err.status = 403;
          throw err;
        }
      };
      const res = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/staff-session', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Firebase-Auth': jwtSigner.idToken
          },
          body: JSON.stringify({ action: 'login', staffId: 'amira', password: 'secret' })
        }),
        params: { route: 'staff-session' },
        env: {
          __firestoreClient: failingFirestore,
          __requireSecretInProd: true,
          VAPID_PUBLIC_KEY: vapidKeys.publicKey,
          VAPID_PRIVATE_KEY: vapidKeys.privateKey,
          STAFF_SESSION_SECRET: SESSION_SECRET
        }
      });

      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body.code).toBe('FIRESTORE_PERMISSION_ERROR');
      expect(body.detail).toContain('Missing or insufficient permissions');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('8) createFirestoreRestClient.listCollection queries via :runQuery (with __name__ cursor pagination & array error parsing) and falls back to GET ?showMissing=false on 404/405', async () => {
    const { createFirestoreRestClient } = await import('../../server/firestoreRest.js');

    const calls = [];
    const paginatedFetch = vi.fn(async (url, init) => {
      calls.push({ url: String(url), method: init?.method, body: init?.body ? JSON.parse(init.body) : null });
      if (calls.length === 1) {
        return new Response(JSON.stringify([
          {
            document: {
              name: 'projects/p1/databases/d1/documents/users/u1/employees/amira',
              fields: { fullName: { stringValue: 'AS AMIRA' } }
            }
          },
          {
            document: {
              name: 'projects/p1/databases/d1/documents/users/u1/employees/gerant',
              fields: { fullName: { stringValue: 'Gerant' } }
            }
          }
        ]), { status: 200 });
      }
      return new Response(JSON.stringify([
        {
          document: {
            name: 'projects/p1/databases/d1/documents/users/u1/employees/tech',
            fields: { fullName: { stringValue: 'Tech' } }
          }
        },
        { readTime: '2026-12-09T00:00:00Z' }
      ]), { status: 200 });
    });

    const client = createFirestoreRestClient({ projectId: 'p1', databaseId: 'd1', fetchImpl: paginatedFetch });
    const docs = await client.listCollection('users/u1/employees', 'tok-123', { pageSize: 2 });

    expect(docs).toHaveLength(3);
    expect(docs.map((d) => d.id)).toEqual(['amira', 'gerant', 'tech']);
    expect(calls[0].url).toBe('https://firestore.googleapis.com/v1/projects/p1/databases/d1/documents/users/u1:runQuery');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].body.structuredQuery).toMatchObject({
      from: [{ collectionId: 'employees' }],
      orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
      limit: 2
    });
    expect(calls[1].body.structuredQuery.startAt).toEqual({
      values: [{ referenceValue: 'projects/p1/databases/d1/documents/users/u1/employees/gerant' }],
      before: false
    });

    // Array error response from :runQuery must surface err.status and err.message
    const errClient = createFirestoreRestClient({
      projectId: 'p1',
      databaseId: 'd1',
      fetchImpl: vi.fn(async () => new Response(JSON.stringify([
        { error: { code: 403, message: 'Missing or insufficient permissions.', status: 'PERMISSION_DENIED' } }
      ]), { status: 403 }))
    });
    await expect(errClient.listCollection('users/u1/employees', 'tok-123')).rejects.toMatchObject({
      status: 403,
      message: 'Missing or insufficient permissions.'
    });

    // Fallback to GET ?showMissing=false if :runQuery returns 404/405
    const fallbackCalls = [];
    const fallbackClient = createFirestoreRestClient({
      projectId: 'p1',
      databaseId: 'd1',
      fetchImpl: vi.fn(async (url, init) => {
        fallbackCalls.push({ url: String(url), method: init?.method });
        if (String(url).endsWith(':runQuery')) {
          return new Response('', { status: 405 });
        }
        return new Response(JSON.stringify({
          documents: [
            { name: 'projects/p1/databases/d1/documents/users/u1/employees/amira', fields: { fullName: { stringValue: 'AS AMIRA' } } }
          ]
        }), { status: 200 });
      })
    });
    const fallbackDocs = await fallbackClient.listCollection('users/u1/employees', 'tok-123', { pageSize: 50 });
    expect(fallbackDocs).toHaveLength(1);
    expect(fallbackDocs[0].id).toBe('amira');
    expect(fallbackCalls[1].method).toBe('GET');
    expect(fallbackCalls[1].url).toContain('showMissing=false');
  });

  it('9) logoutStaff preserves X-Staff-Session header for async /api/push/unregister after clearing runtime state, and removeRegisteredDeviceForStaff skips call when token is missing', async () => {
    await import('../../src/business/actions/staffActions.js');
    const notifMod = await import('../../src/business/notificationService.js');
    const configMod = await import('../../src/firebase/config.js');
    const prevAuthUser = configMod.auth.currentUser;
    const origFetch = globalThis.fetch;

    const unregisterCalls = [];
    Object.defineProperty(configMod.auth, 'currentUser', {
      configurable: true,
      value: { uid: TENANT_UID, getIdToken: vi.fn(async () => 'fb-token-logout') }
    });
    globalThis.fetch = vi.fn(async (url, init) => {
      unregisterCalls.push({ url: String(url), headers: init?.headers || {} });
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    try {
      notifMod.setStaffSessionToken('active-staff-session-xyz');
      window.logoutStaff();
      // Runtime token is cleared immediately synchronously
      expect(notifMod.getStaffSessionToken()).toBe('');

      // Allow async getIdToken + fetch inside unbindDeviceOnStaffLogout to complete
      await vi.waitFor(() => {
        expect(unregisterCalls).toHaveLength(1);
      });
      expect(unregisterCalls[0].url).toBe('/api/push/unregister');
      expect(unregisterCalls[0].headers['X-Staff-Session']).toBe('active-staff-session-xyz');
      expect(unregisterCalls[0].headers['X-Firebase-Auth']).toBe('fb-token-logout');

      // removeRegisteredDeviceForStaff without active staffSessionToken must not call /api/push/unregister
      const removed = await notifMod.removeRegisteredDeviceForStaff('dev-1');
      expect(removed).toBe(false);
      expect(unregisterCalls).toHaveLength(1);
    } finally {
      notifMod.clearStaffSessionToken();
      globalThis.fetch = origFetch;
      Object.defineProperty(configMod.auth, 'currentUser', { configurable: true, value: prevAuthUser });
    }
  });

  it('10) enforces full real-push parity in POST /api/push/test (rejects body.subscription bypass with 409 diagnostics) and exposes safe health fields in GET /api/push/devices', async () => {
    const validSub = await makeFakeSub('android-phone-1');
    const mismatchedSub = await makeFakeSub('android-phone-stale');
    const pwCred = await hashStaffPasswordEdge('pass1234');
    const staff = {
      id: 'staff_mob',
      fullName: 'موظف ميداني',
      role: 'employee',
      status: 'نشط',
      sessionVersion: 1,
      passwordHash: pwCred.hash,
      passwordSalt: pwCred.salt,
      permissions: { 'clients.view': true }
    };

    const healthyDev = {
      id: 'dev_healthy',
      uid: TENANT_UID,
      staffId: 'staff_mob',
      active: true,
      removed: false,
      platform: 'Android',
      permissionState: 'granted',
      endpoint: validSub.endpoint,
      subscription: validSub,
      prefs: { clients: true },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    healthyDev.deviceAttestation = await signDeviceAttestation(healthyDev, { STAFF_SESSION_SECRET: SESSION_SECRET });

    const tombstonedDev = {
      ...structuredClone(healthyDev),
      id: 'dev_tombstoned',
      removed: true,
      active: false,
      staffId: ''
    };
    const inactiveDev = {
      ...structuredClone(healthyDev),
      id: 'dev_inactive',
      active: false
    };
    const badAttestDev = {
      ...structuredClone(healthyDev),
      id: 'dev_bad_attest',
      deviceAttestation: '0000badatt'
    };

    const store = createMemoryFirestore([staff], [healthyDev, tombstonedDev, inactiveDev, badAttestDev]);
    const pushDeliveries = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url, init) => {
      if (String(url).includes('googleapis.com/service_accounts/v1/jwk/securetoken')) {
        return new Response(JSON.stringify({ keys: [jwtSigner.pubJwk] }), { status: 200 });
      }
      if (String(url).includes('https://push.rel.test/')) {
        pushDeliveries.push(String(url));
        return new Response('', { status: 201 });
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
      const { staffSessionToken } = await (await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/staff-session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtSigner.idToken}` },
          body: JSON.stringify({ action: 'login', staffId: 'staff_mob', password: 'pass1234' })
        }),
        params: { route: 'staff-session' },
        env
      })).json();

      // A. GET /api/push/devices returns endpointHash, isAttested, registrationHealthy while stripping secrets
      const listResp = await onPushRouteRequest({
        request: new Request('https://crm.test/api/push/devices', {
          method: 'GET',
          headers: { Authorization: `Bearer ${jwtSigner.idToken}`, 'X-Staff-Session': staffSessionToken }
        }),
        params: { route: 'devices' },
        env
      });
      expect(listResp.status).toBe(200);
      const listBody = await listResp.json();
      const healthySummary = listBody.devices.find((d) => d.id === 'dev_healthy');
      const badAttestSummary = listBody.devices.find((d) => d.id === 'dev_bad_attest');
      expect(healthySummary.registrationHealthy).toBe(true);
      expect(healthySummary.isAttested).toBe(true);
      expect(healthySummary.endpointHash).toMatch(/^[0-9a-f]{16}$/);
      expect(healthySummary.subscription).toBeUndefined();
      expect(healthySummary.endpoint).toBeUndefined();
      expect(healthySummary.deviceAttestation).toBeUndefined();
      expect(badAttestSummary.isAttested).toBe(false);
      expect(badAttestSummary.registrationHealthy).toBe(false);

      const callTest = (deviceId, subOverride = validSub) => onPushRouteRequest({
        request: new Request('https://crm.test/api/push/test', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwtSigner.idToken}`, 'X-Staff-Session': staffSessionToken },
          body: JSON.stringify({ deviceId, subscription: subOverride })
        }),
        params: { route: 'test' },
        env
      });

      // B. Passing a valid body.subscription MUST NOT bypass missing/tombstoned/inactive/unattested/mismatched Firestore records
      const missingRes = await callTest('dev_nonexistent');
      expect(missingRes.status).toBe(409);
      expect(await missingRes.json()).toMatchObject({ code: 'DEVICE_NOT_REGISTERED_FOR_REAL_PUSH', diagnostic: 'device_not_registered', needsResync: true });

      const tombRes = await callTest('dev_tombstoned');
      expect(tombRes.status).toBe(409);
      expect(await tombRes.json()).toMatchObject({ code: 'DEVICE_NOT_REGISTERED_FOR_REAL_PUSH', diagnostic: 'device_tombstoned', needsResync: true });

      const inactiveRes = await callTest('dev_inactive');
      expect(inactiveRes.status).toBe(409);
      expect(await inactiveRes.json()).toMatchObject({ code: 'DEVICE_NOT_REGISTERED_FOR_REAL_PUSH', diagnostic: 'device_inactive', needsResync: true });

      const attestRes = await callTest('dev_bad_attest');
      expect(attestRes.status).toBe(409);
      expect(await attestRes.json()).toMatchObject({ code: 'DEVICE_NOT_REGISTERED_FOR_REAL_PUSH', diagnostic: 'invalid_device_attestation', needsResync: true });

      const mismatchRes = await callTest('dev_healthy', mismatchedSub);
      expect(mismatchRes.status).toBe(409);
      expect(await mismatchRes.json()).toMatchObject({ code: 'DEVICE_NOT_REGISTERED_FOR_REAL_PUSH', diagnostic: 'endpoint_mismatch', needsResync: true });

      // Zero push payloads were sent across all 5 failing gates
      expect(pushDeliveries).toHaveLength(0);

      // C. Healthy device succeeds using stored subscription and confirms currentDeviceDelivered=true
      const okRes = await callTest('dev_healthy', validSub);
      expect(okRes.status).toBe(200);
      expect(await okRes.json()).toMatchObject({ ok: true, sent: 1, currentDeviceDelivered: true });
      expect(pushDeliveries).toEqual([validSub.endpoint]);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('11) detects cloud device mismatch despite active browser PushManager subscription, updates UI warning, and auto-heals via /api/push/register', async () => {
    const configMod = await import('../../src/firebase/config.js');
    const notifMod = await import('../../src/business/notificationService.js');
    const renderNotifMod = await import('../../src/presentation/render-notifications.js');

    const browserSub = await makeFakeSub('android-browser-real');
    const deviceId = notifMod.getOrCreatePushDeviceId();
    const prevAuthUser = configMod.auth.currentUser;
    const prevNotif = globalThis.Notification;
    const prevPushMgr = globalThis.PushManager;
    const prevSw = navigator.serviceWorker;
    const origFetch = globalThis.fetch;

    Object.defineProperty(configMod.auth, 'currentUser', {
      configurable: true,
      value: { uid: TENANT_UID, email: 'g@p.dz', getIdToken: async () => jwtSigner.idToken }
    });
    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      value: { permission: 'granted' }
    });
    Object.defineProperty(globalThis, 'PushManager', {
      configurable: true,
      value: function PushManager() {}
    });

    const mockSwReg = {
      pushManager: {
        getSubscription: vi.fn(async () => ({
          endpoint: browserSub.endpoint,
          options: { applicationServerKey: null },
          toJSON: () => browserSub
        })),
        subscribe: vi.fn(async () => ({
          endpoint: browserSub.endpoint,
          toJSON: () => browserSub
        }))
      }
    };
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        register: vi.fn(async () => mockSwReg),
        getRegistration: vi.fn(async () => mockSwReg),
        ready: Promise.resolve(mockSwReg),
        addEventListener: vi.fn()
      }
    });

    const registerCalls = [];
    let devicesPayload = [
      { id: deviceId, staffId: 'staff_1', active: true, removed: true, hasSubscription: true, isAttested: true, registrationHealthy: false }
    ];
    globalThis.fetch = vi.fn(async (url, init) => {
      const u = String(url);
      if (u.includes('/api/push/vapid-public-key')) {
        return new Response(JSON.stringify({ publicKey: vapidKeys.publicKey }), { status: 200 });
      }
      if (u.includes('/api/push/devices')) {
        return new Response(JSON.stringify({ ok: true, devices: devicesPayload }), { status: 200 });
      }
      if (u.includes('/api/push/register')) {
        registerCalls.push(JSON.parse(init.body));
        devicesPayload = [
          {
            id: deviceId,
            staffId: 'staff_1',
            active: true,
            removed: false,
            hasSubscription: true,
            isAttested: true,
            registrationHealthy: true,
            endpointHash: await sha256HexUtf8(browserSub.endpoint).then((h) => h.slice(0, 16))
          }
        ];
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    try {
      notifMod.clearStaffNotificationRuntimeState();
      setCurrentUser({ uid: TENANT_UID, email: 'g@p.dz', role: 'gerant', isEmployee: false });
      setCurrentStaffUser({ id: 'staff_1', fullName: 'بائع', role: 'employee', status: 'نشط', permissions: { 'clients.view': true } }, TENANT_UID);
      notifMod.setStaffSessionToken('staff.valid.tok');

      // Tombstoned device in cloud -> UI & store must NOT falsely show active green state before heal
      await notifMod.fetchPushDevicesViaApi();
      // Wait for triggered refreshLocalPushSubscriptionState + autoHeal promise
      await vi.waitFor(() => {
        expect(registerCalls.length).toBe(1);
      });
      expect(registerCalls[0].deviceId).toBe(deviceId);
      expect(registerCalls[0].subscription.endpoint).toBe(browserSub.endpoint);
      expect(S.pushCloudRegistered).toBe(true);
      expect(S.pushSubscribedOnDevice).toBe(true);

      // Verify renderNotificationCenterModal renders warning CTA when pushCloudRegistered === false
      updateState({ pushCloudRegistered: false, pushSubscribedOnDevice: false, pushSyncError: 'تمت إزالة الجهاز من السحابة' });
      const warnCenterHtml = renderNotifMod.renderNotificationCenterModal();
      expect(warnCenterHtml).toContain('الجهاز بحاجة لمزامنة الإشعارات الفورية');
      expect(warnCenterHtml).toContain('تمت إزالة الجهاز من السحابة');
      expect(warnCenterHtml).not.toContain('الإشعارات الفورية مفعلة على هذا الجهاز');
    } finally {
      notifMod.clearStaffNotificationRuntimeState();
      globalThis.fetch = origFetch;
      Object.defineProperty(configMod.auth, 'currentUser', { configurable: true, value: prevAuthUser });
      Object.defineProperty(globalThis, 'Notification', { configurable: true, value: prevNotif });
      if (prevPushMgr === undefined) delete globalThis.PushManager;
      else Object.defineProperty(globalThis, 'PushManager', { configurable: true, value: prevPushMgr });
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: prevSw });
    }
  });

  it('12) invokes POST /api/push/register BEFORE offline queue drain inside bindCurrentStaffToDevice so mobile backgrounding does not lose registration', async () => {
    const configMod = await import('../../src/firebase/config.js');
    const notifMod = await import('../../src/business/notificationService.js');
    const timelineMod = await import('../../src/business/timelineService.js');

    const browserSub = await makeFakeSub('android-fast-bind');
    const prevAuthUser = configMod.auth.currentUser;
    const prevNotif = globalThis.Notification;
    const prevPushMgr = globalThis.PushManager;
    const prevSw = navigator.serviceWorker;
    const origFetch = globalThis.fetch;

    Object.defineProperty(configMod.auth, 'currentUser', {
      configurable: true,
      value: { uid: TENANT_UID, email: 'g@p.dz', getIdToken: async () => jwtSigner.idToken }
    });
    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      value: { permission: 'granted' }
    });
    Object.defineProperty(globalThis, 'PushManager', {
      configurable: true,
      value: function PushManager() {}
    });

    const mockSwReg = {
      pushManager: {
        getSubscription: vi.fn(async () => ({ endpoint: browserSub.endpoint, toJSON: () => browserSub })),
        subscribe: vi.fn(async () => ({ endpoint: browserSub.endpoint, toJSON: () => browserSub }))
      }
    };
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        register: vi.fn(async () => mockSwReg),
        getRegistration: vi.fn(async () => mockSwReg),
        ready: Promise.resolve(mockSwReg),
        addEventListener: vi.fn()
      }
    });

    const callOrder = [];
    vi.spyOn(timelineMod, 'syncPendingBackupMirrors').mockImplementation(async () => {
      callOrder.push('syncPendingBackupMirrors');
      return true;
    });
    vi.spyOn(timelineMod, 'syncPendingActivities').mockImplementation(async () => {
      callOrder.push('syncPendingActivities');
      return true;
    });
    vi.spyOn(timelineMod, 'syncPendingNotificationIntents').mockImplementation(async () => {
      callOrder.push('syncPendingNotificationIntents');
      return true;
    });

    globalThis.fetch = vi.fn(async (url) => {
      const u = String(url);
      if (u.includes('/api/push/vapid-public-key')) {
        return new Response(JSON.stringify({ publicKey: vapidKeys.publicKey }), { status: 200 });
      }
      if (u.includes('/api/push/register')) {
        callOrder.push('/api/push/register');
      } else if (u.includes('/api/push/sync-policies')) {
        callOrder.push('/api/push/sync-policies');
      }
      return new Response(JSON.stringify({ ok: true, devices: [], notifications: [] }), { status: 200 });
    });

    try {
      notifMod.clearStaffNotificationRuntimeState();
      const staff = { id: 'staff_mob', fullName: 'جوال', role: 'employee', status: 'نشط', permissions: { 'clients.view': true } };
      setCurrentUser({ uid: TENANT_UID, email: 'g@p.dz', role: 'gerant', isEmployee: false });
      setCurrentStaffUser(staff, TENANT_UID);
      notifMod.setStaffSessionToken('staff.tok.fast');

      await notifMod.bindCurrentStaffToDevice(staff);
      expect(callOrder.indexOf('/api/push/register')).toBe(0);
      expect(callOrder.indexOf('/api/push/register')).toBeLessThan(callOrder.indexOf('syncPendingBackupMirrors'));
      expect(callOrder.indexOf('/api/push/register')).toBeLessThan(callOrder.indexOf('syncPendingActivities'));
    } finally {
      notifMod.clearStaffNotificationRuntimeState();
      globalThis.fetch = origFetch;
      Object.defineProperty(configMod.auth, 'currentUser', { configurable: true, value: prevAuthUser });
      Object.defineProperty(globalThis, 'Notification', { configurable: true, value: prevNotif });
      if (prevPushMgr === undefined) delete globalThis.PushManager;
      else Object.defineProperty(globalThis, 'PushManager', { configurable: true, value: prevPushMgr });
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: prevSw });
    }
  });

  it('13) public/sw.js includes v4 cache bump, transparent icon/badge guards, VAPID public key fallback, and persistent rotation marker for closed-window healing', () => {
    const swPath = path.resolve(process.cwd(), 'public/sw.js');
    const swSource = fs.readFileSync(swPath, 'utf8');
    expect(swSource).toContain("const SW_VERSION = 'progilic-crm-sw-v4'");
    expect(swSource).toContain('resolveNotificationIcon');
    expect(swSource).toContain('resolveNotificationBadge');
    expect(swSource).toContain('/api/push/vapid-public-key');
    expect(swSource).toContain('/__progilic_pending_push_rotation');
    expect(swSource).toContain('swUrlBase64ToUint8Array');
  });
});


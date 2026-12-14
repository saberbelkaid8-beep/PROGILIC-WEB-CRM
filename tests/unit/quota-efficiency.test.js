// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const mockState = vi.hoisted(() => ({
  getClientSubcollectionsCalls: [],
  getTenantActivitiesCalls: 0,
  getTenantWeeklyReportsCalls: 0,
  snapshotCallbacks: new Map()
}));

vi.mock('../../src/firebase/service.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getClientSubcollections: vi.fn(async (uid, cid) => {
      mockState.getClientSubcollectionsCalls.push({ uid, cid });
      return { programs: [], issues: [], requirements: [], contactHistory: [] };
    }),
    getTenantActivities: vi.fn(async () => {
      mockState.getTenantActivitiesCalls++;
      return [];
    }),
    getTenantWeeklyReports: vi.fn(async () => {
      mockState.getTenantWeeklyReportsCalls++;
      return [];
    }),
    subscribeUserDoc: vi.fn(() => () => {}),
    subscribeClientsForTenant: vi.fn((_uid, cb) => {
      mockState.snapshotCallbacks.set('clients', cb);
      return () => {};
    }),
    subscribeEmployeesForTenant: vi.fn((_uid, cb) => {
      mockState.snapshotCallbacks.set('employees', cb);
      return () => {};
    }),
    subscribeTenantActivities: vi.fn((_uid, _limit, cb) => {
      mockState.snapshotCallbacks.set('activities', cb);
      return () => {};
    }),
    subscribeTasksForTenant: vi.fn(() => () => {}),
    subscribeTenantWeeklyReports: vi.fn(() => () => {}),
    subscribeCreditsForTenant: vi.fn(() => () => {})
  };
});

import { handlePushApiRequest, runOutboxRecoveryForTenant } from '../../server/pushCore.js';
import { signStaffSessionToken } from '../../server/staffSession.js';
import { S, setClients, setCurrentStaffUser, setCurrentUser, updateState } from '../../src/state/store.js';
import { auth } from '../../src/firebase/config.js';
import * as storageMod from '../../src/business/storage.js';
import * as uiActions from '../../src/business/actions/uiActions.js';
import * as notifMod from '../../src/business/notificationService.js';

const TENANT_UID = 'tenant_quota_test';
const SESSION_SECRET = 'quota-efficiency-secret-at-least-32-chars!!';

let staffToken;
let vapidKeys;

function bytesToBase64Url(bytes) {
  return Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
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

describe('Firestore Quota Efficiency & Circuit Breaker Regression Suite', () => {
  beforeAll(async () => {
    vapidKeys = await createVapidKeys();
    staffToken = await signStaffSessionToken(
      { uid: TENANT_UID, staffId: 'staff_1', role: 'employee', sessionVersion: 1 },
      { STAFF_SESSION_SECRET: SESSION_SECRET },
      { requireSecretInProd: true }
    );
  });

  beforeEach(() => {
    mockState.getClientSubcollectionsCalls.length = 0;
    mockState.getTenantActivitiesCalls = 0;
    mockState.getTenantWeeklyReportsCalls = 0;
    mockState.snapshotCallbacks.clear();
    storageMod.stopRealtimeSync();
    notifMod.clearStaffNotificationRuntimeState();
    globalThis.__progilicFirestoreQuotaExceeded = false;
    updateState({
      quotaExceeded: false,
      hasConfirmedServerSync: false,
      timelineCloudStatus: 'idle',
      globalActivities: [],
      weeklyReportHistory: [],
      notifications: [],
      pushDevices: []
    });
  });

  afterEach(() => {
    storageMod.stopRealtimeSync();
    notifMod.clearStaffNotificationRuntimeState();
    vi.restoreAllMocks();
  });

  it('1) Server uses single-doc getDocument for employee verification & bounds notifications queries', async () => {
    const getDocumentCalls = [];
    const listCollectionCalls = [];
    const empDoc = {
      id: 'staff_1',
      fullName: 'أمين',
      role: 'employee',
      status: 'نشط',
      sessionVersion: 1,
      permissions: { 'clients.view': true }
    };

    const mockFirestore = {
      async getDocument(docPath) {
        getDocumentCalls.push(docPath);
        if (docPath === `users/${TENANT_UID}/employees/staff_1`) return empDoc;
        return null;
      },
      async listCollection(colPath, _idToken, options) {
        listCollectionCalls.push({ colPath, options });
        if (colPath === `users/${TENANT_UID}/notifications`) return [];
        if (colPath === `users/${TENANT_UID}/employees`) {
          throw new Error('Should NOT list entire employees collection on single-staff route!');
        }
        return [];
      },
      async setDocument() {}
    };

    // A. Protected route GET /api/push/notifications
    const notifRes = await handlePushApiRequest({
      route: 'notifications',
      method: 'GET',
      headers: {
        'X-Firebase-Auth': 'fake-firebase-id-token',
        'X-Staff-Session': staffToken
      },
      verifyIdToken: async () => ({ uid: TENANT_UID }),
      getVapidConfig: () => vapidKeys,
      firestoreClient: mockFirestore,
      sendPushNotification: async () => {},
      envSecrets: { STAFF_SESSION_SECRET: SESSION_SECRET },
      requireSecretInProd: true
    });

    expect(notifRes.status).toBe(200);
    expect(getDocumentCalls).toEqual([`users/${TENANT_UID}/employees/staff_1`]);
    expect(listCollectionCalls).toHaveLength(1);
    expect(listCollectionCalls[0].colPath).toBe(`users/${TENANT_UID}/notifications`);
    expect(listCollectionCalls[0].options).toMatchObject({
      orderByField: 'createdAt',
      direction: 'DESCENDING',
      maxDocs: 100
    });

    // B. POST /api/push/staff-session { action: 'resume' }
    getDocumentCalls.length = 0;
    listCollectionCalls.length = 0;
    const resumeRes = await handlePushApiRequest({
      route: 'staff-session',
      method: 'POST',
      headers: {
        'X-Firebase-Auth': 'fake-firebase-id-token',
        'X-Staff-Session': staffToken
      },
      body: { action: 'resume' },
      verifyIdToken: async () => ({ uid: TENANT_UID }),
      getVapidConfig: () => vapidKeys,
      firestoreClient: mockFirestore,
      sendPushNotification: async () => {},
      envSecrets: { STAFF_SESSION_SECRET: SESSION_SECRET },
      requireSecretInProd: true
    });

    expect(resumeRes.status).toBe(200);
    expect(getDocumentCalls).toEqual([`users/${TENANT_UID}/employees/staff_1`]);
    expect(listCollectionCalls).toHaveLength(0);
  });

  it('2) runOutboxRecoveryForTenant queries pending pushOutbox first and skips employees/pushDevices when queue is empty', async () => {
    const listedCollections = [];
    const mockFirestore = {
      async listCollection(colPath, _tok, options) {
        listedCollections.push({ colPath, options });
        return [];
      }
    };

    const res = await runOutboxRecoveryForTenant({
      uid: TENANT_UID,
      idToken: 'tok',
      firestoreClient: mockFirestore,
      getVapidConfig: () => vapidKeys,
      sendPushNotification: async () => {},
      envSecrets: { STAFF_SESSION_SECRET: SESSION_SECRET }
    });

    expect(res).toMatchObject({ ok: true, status: 200, pendingChecked: 0, sentCount: 0 });
    expect(listedCollections).toHaveLength(1);
    expect(listedCollections[0].colPath).toBe(`users/${TENANT_UID}/pushOutbox`);
    expect(listedCollections[0].options?.where).toMatchObject({
      field: 'status',
      op: 'IN',
      values: ['partial', 'failed', 'processing']
    });
  });

  it('3) Server propagates upstream Firestore 429 Quota exceeded as HTTP 429 FIRESTORE_QUOTA_EXCEEDED', async () => {
    const quotaFirestore = {
      async getDocument() {
        const err = new Error('Quota exceeded.');
        err.status = 429;
        err.code = 'resource-exhausted';
        err.isQuotaExceeded = true;
        throw err;
      },
      async listCollection() {
        const err = new Error('Quota exceeded.');
        err.status = 429;
        err.code = 'resource-exhausted';
        err.isQuotaExceeded = true;
        throw err;
      }
    };

    const res = await handlePushApiRequest({
      route: 'staff-session',
      method: 'POST',
      headers: {
        'X-Firebase-Auth': 'fake-firebase-id-token',
        'X-Staff-Session': staffToken
      },
      body: { action: 'resume' },
      verifyIdToken: async () => ({ uid: TENANT_UID }),
      getVapidConfig: () => vapidKeys,
      firestoreClient: quotaFirestore,
      sendPushNotification: async () => {},
      envSecrets: { STAFF_SESSION_SECRET: SESSION_SECRET },
      requireSecretInProd: true
    });

    expect(res.status).toBe(429);
    expect(res.body.code).toBe('FIRESTORE_QUOTA_EXCEEDED');
  });

  it('4) Client trips global quota circuit breaker on 429 FIRESTORE_QUOTA_EXCEEDED and deduplicates/throttles push calls', async () => {
    const prevAuthUser = auth.currentUser;
    const origFetch = globalThis.fetch;
    const fetchCalls = [];

    Object.defineProperty(auth, 'currentUser', {
      configurable: true,
      value: { uid: TENANT_UID, getIdToken: async () => 'id-tok-123' }
    });
    setCurrentUser({ uid: TENANT_UID, email: 'g@p.dz', role: 'gerant', isEmployee: false });
    setCurrentStaffUser({ id: 'staff_1', fullName: 'أمين', role: 'employee', status: 'نشط' }, TENANT_UID);
    notifMod.setStaffSessionToken(staffToken);

    let mode = 'ok';
    globalThis.fetch = vi.fn(async (url) => {
      fetchCalls.push(String(url));
      if (mode === 'quota') {
        return new Response(JSON.stringify({
          error: 'تم تجاوز الحصة اليومية لـ Firestore مؤقتاً.',
          code: 'FIRESTORE_QUOTA_EXCEEDED'
        }), { status: 429, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ ok: true, notifications: [], devices: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    });

    try {
      // A. Cooldown deduplication: rapid repeat calls within window only hit network once
      await Promise.all([
        notifMod.fetchNotificationsViaApi({ triggerIncoming: false }),
        notifMod.fetchNotificationsViaApi({ triggerIncoming: false })
      ]);
      await notifMod.fetchNotificationsViaApi({ triggerIncoming: false });
      expect(fetchCalls.filter((u) => u.includes('/api/push/notifications'))).toHaveLength(1);

      await notifMod.syncStaffPoliciesToPushServer(TENANT_UID);
      await notifMod.syncStaffPoliciesToPushServer(TENANT_UID);
      expect(fetchCalls.filter((u) => u.includes('/api/push/sync-policies'))).toHaveLength(1);

      // B. 429 triggers quota breaker and halts subsequent calls
      mode = 'quota';
      await expect(notifMod.fetchNotificationsViaApi({ force: true })).rejects.toMatchObject({
        status: 429,
        code: 'FIRESTORE_QUOTA_EXCEEDED',
        isQuotaExceeded: true
      });
      expect(globalThis.__progilicFirestoreQuotaExceeded).toBe(true);

      const countAtTrip = fetchCalls.length;
      await notifMod.fetchNotificationsViaApi({ force: true });
      await notifMod.fetchPushDevicesViaApi({ force: true });
      await notifMod.syncStaffPoliciesToPushServer(TENANT_UID, { force: true });
      await notifMod.recoverPendingPushOutbox({ force: true });
      expect(fetchCalls.length).toBe(countAtTrip);
    } finally {
      globalThis.fetch = origFetch;
      Object.defineProperty(auth, 'currentUser', { configurable: true, value: prevAuthUser });
    }
  });

  it('5) Client avoids Nx4 subcollection hydration stampede on dashboard/geo-report and filters modal hydration', async () => {
    setCurrentUser({ uid: TENANT_UID, email: 'g@p.dz', role: 'gerant', isEmployee: false });
    setCurrentStaffUser({
      id: 'gerant',
      fullName: 'المدير العام',
      role: 'gerant',
      status: 'نشط',
      permissions: { 'dashboard.view': true, 'reports.geo': true, 'issues.view': true, 'programs.view': true }
    }, TENANT_UID);

    setClients([
      {
        id: 1,
        fullName: 'عميل بدون تذاكر أو برامج',
        programsCount: 0,
        openIssuesCount: 0,
        solvedIssuesCount: 0,
        requirementsCount: 0,
        _subcollectionsLoaded: false
      },
      {
        id: 2,
        fullName: 'عميل بتذكرة وبرنامج',
        programsCount: 1,
        openIssuesCount: 2,
        solvedIssuesCount: 0,
        requirementsCount: 0,
        _subcollectionsLoaded: false
      }
    ]);

    updateState({ hasConfirmedServerSync: true, timelineCloudStatus: 'synced' });
    await uiActions.setView('dashboard');
    uiActions.openGeoReportModal();

    expect(mockState.getClientSubcollectionsCalls).toHaveLength(0);
    expect(mockState.getTenantActivitiesCalls).toBe(0);
    expect(mockState.getTenantWeeklyReportsCalls).toBe(0);

    uiActions.openTicketsAndReqsModal('issues', 'all');
    await vi.waitFor(() => {
      expect(mockState.getClientSubcollectionsCalls.map((c) => c.cid)).toEqual(['2']);
    });
  });
});

// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as webpush from 'web-push';

const { mockSendNotification } = vi.hoisted(() => ({
  mockSendNotification: vi.fn(async () => ({ statusCode: 201 }))
}));

vi.mock('web-push', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    default: {
      ...(actual.default || actual),
      sendNotification: mockSendNotification
    },
    sendNotification: mockSendNotification
  };
});
import {
  buildNotificationFromActivity,
  evaluateStaffNotificationEligibility,
  filterNotificationsForStaff,
  getAllowedNotificationCategoriesForStaff,
  redactSensitiveNotificationText
} from '../../src/business/notificationPolicy.js';
import {
  handleNotificationDeepLink,
  parseInitialDeepLinkFromUrl,
  getOrCreatePushDeviceId,
  detectDeviceInfo,
  getCurrentDevicePrefs
} from '../../src/business/notificationService.js';
import {
  S,
  setCurrentUser,
  setCurrentStaffUser,
  setStaffUsers,
  setClients,
  updateState,
  hasPermission
} from '../../src/state/store.js';

describe('Comprehensive Notification Lifecycle & Deep-Link RBAC', () => {
  const gerant = {
    id: 'gerant',
    role: 'GERANT',
    status: 'نشط',
    fullName: 'المدير العام',
    permissions: {}
  };

  const accountant = {
    id: 'staff-acc',
    role: 'employee',
    status: 'نشط',
    fullName: 'أمين الصندوق',
    permissions: {
      'credits.view': true,
      'credits.create': true,
      'clients.view': true,
      'clients.view_sensitive': false,
      'tasks.view': false,
      'issues.view': false,
      'dashboard.view': true
    }
  };

  const techStaff = {
    id: 'staff-tech',
    role: 'employee',
    status: 'نشط',
    fullName: 'مسؤول الصيانة',
    permissions: {
      'credits.view': false,
      'clients.view': true,
      'clients.view_sensitive': true,
      'issues.view': true,
      'tasks.view': true,
      'tasks.assign': false,
      'dashboard.view': true
    }
  };

  beforeEach(() => {
    localStorage.clear();
    setCurrentUser({ uid: 'tenant-test-all', email: 'director@progilic.dz', role: 'gerant', isEmployee: false });
    setStaffUsers([gerant, accountant, techStaff], 'tenant-test-all');
    setClients([
      { id: 501, fullName: 'مؤسسة الرمال الذهبية', phone: '0550998877', status: 'مؤكد' },
      { id: 502, fullName: 'صيدلية النور', phone: '0661223344', status: 'نشط' }
    ]);
    updateState({
      view: 'dashboard',
      tab: 'overview',
      selId: null,
      notifications: [],
      pushDevices: []
    });
  });

  it('correctly categorizes all 8 domain activity types into official notification categories', () => {
    const activities = [
      { type: 'CREDIT_ADDED', expectedCat: 'credits', expectedPerm: 'credits.view' },
      { type: 'CREDIT_PAYMENT_RECORDED', expectedCat: 'credits', expectedPerm: 'credits.view' },
      { type: 'CLIENT_CREATED', expectedCat: 'clients', expectedPerm: 'clients.view' },
      { type: 'TASK_ADDED', expectedCat: 'tasks', expectedPerm: 'tasks.view' },
      { type: 'ISSUE_ADDED', expectedCat: 'issues', expectedPerm: 'issues.view' },
      { type: 'PROGRAM_ADDED', expectedCat: 'programs', expectedPerm: 'programs.view' },
      { type: 'REQUIREMENT_ADDED', expectedCat: 'requirements', expectedPerm: 'features.view' },
      { type: 'CONTACT_ADDED', expectedCat: 'contacts', expectedPerm: 'contacts.view_history' },
      { type: 'BACKUP_CREATED', expectedCat: 'admin', expectedPerm: 'backup.view' }
    ];

    for (const item of activities) {
      const notif = buildNotificationFromActivity({
        id: `act_${item.type}`,
        type: item.type,
        title: `حدث تجريبي ${item.type}`,
        description: 'وصف تفصيلي للحدث',
        source: 'online-crm',
        userId: 'gerant',
        userName: 'المدير'
      }, 'tenant-test-all');

      expect(notif).not.toBeNull();
      expect(notif.category).toBe(item.expectedCat);
      expect(notif.requiredPerm).toBe(item.expectedPerm);
    }
  });

  it('marks priority as urgent for urgent issues and backup restores', () => {
    const urgentIssue = buildNotificationFromActivity({
      id: 'act-iss-urg',
      type: 'ISSUE_ADDED',
      title: 'عطل مفاجئ',
      description: 'حالة عاجلة جدا في النظام',
      source: 'online-crm',
      userId: 'staff-tech',
      meta: { priority: 'عاجل' }
    }, 'tenant-test-all');

    expect(urgentIssue.priority).toBe('urgent');

    const backupRestore = buildNotificationFromActivity({
      id: 'act-bkp-res',
      type: 'BACKUP_RESTORED',
      title: 'استرجاع نسخة احتياطية',
      description: 'تم استرجاع النظام',
      source: 'online-crm',
      userId: 'gerant'
    }, 'tenant-test-all');

    expect(backupRestore.priority).toBe('urgent');
  });

  it('safely performs deep-link navigation to client detail view when permitted', async () => {
    setCurrentStaffUser(techStaff, 'tenant-test-all');
    expect(hasPermission('clients.view')).toBe(true);

    const handled = await handleNotificationDeepLink({
      view: 'detail',
      clientId: 501,
      tab: 'issues'
    });

    expect(handled).toBe(true);
    expect(S.selId).toBe(501);
    expect(S.view).toBe('detail');
    expect(S.tab).toBe('issues');
  });

  it('enforces RBAC on deep-link: blocks non-permitted views and falls back safely', async () => {
    // Tech staff cannot view credits
    setCurrentStaffUser(techStaff, 'tenant-test-all');
    expect(hasPermission('credits.view')).toBe(false);

    const handledCredits = await handleNotificationDeepLink({
      view: 'credits'
    });

    // Should NOT open credits screen
    expect(S.view).not.toBe('credits');
    expect(S.view).toBe('dashboard');

    // Accountant has credits.view -> succeeds
    setCurrentStaffUser(accountant, 'tenant-test-all');
    expect(hasPermission('credits.view')).toBe(true);

    const handledAccCredits = await handleNotificationDeepLink({
      view: 'credits'
    });
    expect(handledAccCredits).toBe(true);
    expect(S.view).toBe('credits');
  });

  it('parses deep-link query parameters from window location search cleanly', () => {
    delete window.location;
    window.location = new URL('https://progilic-web-crm.pages.dev/?notifView=credits&notifClientId=502&notifTab=overview&notifId=ntf_test_99');

    const parsed = parseInitialDeepLinkFromUrl();
    expect(parsed).not.toBeNull();
    expect(parsed.view).toBe('credits');
    expect(parsed.clientId).toBe(502);
    expect(parsed.tab).toBe('overview');
    expect(parsed.notifId).toBe('ntf_test_99');
  });

  it('generates consistent and valid push device IDs in localStorage', () => {
    const id1 = getOrCreatePushDeviceId();
    expect(id1).toMatch(/^dev_[a-zA-Z0-9_-]+$/);
    const id2 = getOrCreatePushDeviceId();
    expect(id2).toBe(id1);
  });

  it('detects device platform and standalone status gracefully', () => {
    const info = detectDeviceInfo();
    expect(info).toHaveProperty('platform');
    expect(info).toHaveProperty('browser');
    expect(info).toHaveProperty('deviceLabel');
    expect(typeof info.isStandalone).toBe('boolean');
  });

  it('excludes actor on secondary devices during handleIncomingRealtimeNotification while notifying eligible peers', async () => {
    const { handleIncomingRealtimeNotification } = await import('../../src/business/notificationService.js');
    const notif = buildNotificationFromActivity({
      id: 'act-rt-1',
      clientId: 501,
      clientName: 'مؤسسة الرمال الذهبية',
      type: 'CLIENT_EDITED',
      title: 'تعديل بيانات العميل',
      description: 'تم تحديث الهاتف 0550998877',
      source: 'online-crm',
      userId: 'staff-tech',
      userName: 'مسؤول الصيانة'
    }, 'tenant-test-all');

    // Actor's other tab/device must NOT trigger realtime notification
    setCurrentStaffUser(techStaff, 'tenant-test-all');
    expect(await handleIncomingRealtimeNotification(notif)).toBe(false);

    // Eligible colleague (accountant) DOES receive realtime notification
    setCurrentStaffUser(accountant, 'tenant-test-all');
    expect(await handleIncomingRealtimeNotification(notif)).toBe(true);
  });

  it('never defaults logActivity actor to gerant when currentStaffUser is missing', async () => {
    const { logActivity, ActivityType } = await import('../../src/business/timelineService.js');
    setCurrentStaffUser(null);
    setCurrentUser({ uid: 'tenant-xyz', email: 'tenant@progilic.dz', role: 'gerant', isEmployee: false });
    await logActivity(null, ActivityType.CLIENT_EDITED, 'تعديل', 'تحديث بيانات');
    expect(S.globalActivities[0].userId).toBe('uid:tenant-xyz');
    expect(S.globalActivities[0].userId).not.toBe('gerant');
  });

  it('enforces strict RBAC, actor multi-device exclusion, and rejects unknown staff devices on server & edge /api/push/dispatch', async () => {
    const nodeCrypto = await import('node:crypto');
    const { EventEmitter } = await import('node:events');
    const { Readable } = await import('node:stream');
    const { attachPushApiMiddlewares } = await import('../../server/pushEngine.js');
    const { onRequest: onPushRouteRequest } = await import('../../functions/api/push/[route].js');
    const { base64UrlEncode } = await import('../../server/webpushEdge.js');
    const { hashPassword } = await import('../../src/utils/crypto.js');
    const { encodeFirestoreFields } = await import('../../server/firestoreRest.js');
    const { clearRateLimitBucketsForTests, signDeviceAttestation } = await import('../../server/staffSession.js');
    clearRateLimitBucketsForTests();

    // Generate real RSA-2048 signing keypair to mint valid RS256 Firebase ID tokens
    const { publicKey, privateKey } = nodeCrypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const publicJwk = publicKey.export({ format: 'jwk' });
    publicJwk.kid = 'test-kid-1';
    publicJwk.alg = 'RS256';
    publicJwk.use = 'sig';
    const publicPem = publicKey.export({ type: 'spki', format: 'pem' });

    const projectId = 'gen-lang-client-0400245577';
    const databaseId = 'ai-studio-a76fe77b-fa2a-40a8-80e2-11da4bb068c7';
    const tenantId = 'tenant-dispatch-e2e';
    const nowSec = Math.floor(Date.now() / 1000);
    const encodeB64Url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
    const jwtHeader = encodeB64Url({ alg: 'RS256', kid: 'test-kid-1', typ: 'JWT' });
    const jwtPayload = encodeB64Url({
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: tenantId,
      email: 'team@progilic.dz',
      email_verified: true,
      iat: nowSec - 10,
      exp: nowSec + 3600
    });
    const signer = nodeCrypto.createSign('RSA-SHA256');
    signer.update(`${jwtHeader}.${jwtPayload}`);
    signer.end();
    const idToken = `${jwtHeader}.${jwtPayload}.${signer.sign(privateKey).toString('base64url')}`;

    const vapidKeys = webpush.generateVAPIDKeys();
    const uaKeyPair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const uaPubBytes = new Uint8Array(await crypto.subtle.exportKey('raw', uaKeyPair.publicKey));
    const authSecret = crypto.getRandomValues(new Uint8Array(16));
    const makeSub = (suffix) => ({
      endpoint: `https://fcm.googleapis.com/fcm/send/${suffix}`,
      keys: {
        p256dh: base64UrlEncode(uaPubBytes),
        auth: base64UrlEncode(authSecret)
      }
    });

    const actorPwd = hashPassword('actorSecret123');
    const actorStaff = {
      id: 'staff-actor',
      tenantId,
      role: 'GERANT',
      status: 'نشط',
      fullName: 'أحمد المدير',
      passwordHash: actorPwd.hash,
      passwordSalt: actorPwd.salt,
      permissions: {}
    };
    const peerAuthorized = {
      id: 'staff-acc',
      tenantId,
      role: 'employee',
      status: 'نشط',
      fullName: 'سارة المحاسبة',
      permissions: { 'credits.view': true, 'clients.view': true, 'clients.view_sensitive': false }
    };
    const peerUnauthorized = {
      id: 'staff-tech',
      tenantId,
      role: 'employee',
      status: 'نشط',
      fullName: 'كريم التقني',
      permissions: { 'credits.view': false, 'clients.view': true, 'issues.view': true }
    };

    const TEST_SESSION_SECRET = 'test-session-secret-0123456789abcdef';
    const staffList = [actorStaff, peerAuthorized, peerUnauthorized];
    const rawDevices = [
      { id: 'actor_pc', uid: tenantId, staffId: 'staff-actor', active: true, removed: false, platform: 'Windows', deviceLabel: 'Actor PC', permissionState: 'granted', endpoint: 'https://fcm.googleapis.com/fcm/send/actor-pc', subscription: makeSub('actor-pc'), prefs: { credits: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      { id: 'actor_mobile', uid: tenantId, staffId: 'staff-actor', active: true, removed: false, platform: 'Android', deviceLabel: 'Actor Mobile', permissionState: 'granted', endpoint: 'https://fcm.googleapis.com/fcm/send/actor-mob', subscription: makeSub('actor-mob'), prefs: { credits: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      { id: 'peer_pc', uid: tenantId, staffId: 'staff-acc', active: true, removed: false, platform: 'Windows', deviceLabel: 'Acc PC', permissionState: 'granted', endpoint: 'https://fcm.googleapis.com/fcm/send/peer-pc', subscription: makeSub('peer-pc'), prefs: { credits: true, muteSensitiveOnLockScreen: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      { id: 'peer_mobile', uid: tenantId, staffId: 'staff-acc', active: true, removed: false, platform: 'Android', deviceLabel: 'Acc Mobile', permissionState: 'granted', endpoint: 'https://fcm.googleapis.com/fcm/send/peer-mob', subscription: makeSub('peer-mob'), prefs: { credits: true, muteSensitiveOnLockScreen: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      { id: 'unauth_pc', uid: tenantId, staffId: 'staff-tech', active: true, removed: false, platform: 'Windows', deviceLabel: 'Tech PC', permissionState: 'granted', endpoint: 'https://fcm.googleapis.com/fcm/send/tech-pc', subscription: makeSub('tech-pc'), prefs: { credits: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      { id: 'ghost_pc', uid: tenantId, staffId: 'deleted-staff-999', active: true, removed: false, platform: 'Windows', deviceLabel: 'Ghost PC', permissionState: 'granted', endpoint: 'https://fcm.googleapis.com/fcm/send/ghost-pc', subscription: makeSub('ghost-pc'), prefs: { credits: true }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
    ];
    const devices = await Promise.all(rawDevices.map(async (d) => ({
      ...d,
      deviceAttestation: await signDeviceAttestation(d, { STAFF_SESSION_SECRET: TEST_SESSION_SECRET })
    })));

    // Authoritative in-memory Firestore REST simulation backed by JSON fields
    const firestoreDocs = new Map();
    for (const s of staffList) {
      firestoreDocs.set(`users/${tenantId}/employees/${s.id}`, s);
    }
    for (const d of devices) {
      firestoreDocs.set(`users/${tenantId}/pushDevices/${d.id}`, d);
    }

    const creditActivity = {
      id: 'act-push-e2e-1',
      clientId: 501,
      clientName: 'مؤسسة الرمال الذهبية',
      type: 'CREDIT_ADDED',
      category: 'credits',
      title: 'تسجيل كريدي جديد: 45,000 دج',
      description: 'المبلغ: 45,000 دج | هاتف: 0550998877',
      timestamp: new Date().toISOString(),
      source: 'online-crm',
      userId: 'staff-actor',
      actorUid: tenantId,
      userName: 'أحمد المدير',
      meta: { actorStaffId: 'staff-actor', creditId: 'cred_501_1' }
    };
    firestoreDocs.set(`users/${tenantId}/activities/act-push-e2e-1`, creditActivity);
    firestoreDocs.set(`users/${tenantId}/clients/501`, { id: 501, fullName: 'مؤسسة الرمال الذهبية', status: 'مؤكد' });
    firestoreDocs.set(`users/${tenantId}/credits/cred_501_1`, {
      id: 'cred_501_1',
      uid: tenantId,
      clientId: 501,
      clientName: 'مؤسسة الرمال الذهبية',
      totalAmount: 45000,
      paidAmount: 0,
      remainingAmount: 45000,
      status: 'غير مدفوع'
    });

    const creditNotif = buildNotificationFromActivity(creditActivity, tenantId);

    const edgePushRequests = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url, init) => {
      const urlStr = String(url);
      if (urlStr.includes('metadata/x509/securetoken')) {
        return new Response(JSON.stringify({ 'test-kid-1': publicPem }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'cache-control': 'max-age=3600' }
        });
      }
      if (urlStr.includes('service_accounts/v1/jwk/securetoken')) {
        return new Response(JSON.stringify({ keys: [publicJwk] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'cache-control': 'max-age=3600' }
        });
      }
      if (urlStr.includes(`firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents/`)) {
        const prefix = `/databases/${databaseId}/documents/`;
        const u = new URL(urlStr);
        const relPath = decodeURIComponent(u.pathname.split(prefix)[1] || '');
        const method = String(init?.method || 'GET').toUpperCase();
        const docName = `projects/${projectId}/databases/${databaseId}/documents/${relPath}`;

        if (method === 'GET') {
          if (firestoreDocs.has(relPath)) {
            return new Response(JSON.stringify({ name: docName, fields: encodeFirestoreFields(firestoreDocs.get(relPath)) }), { status: 200 });
          }
          // Check collection list
          const matched = [];
          for (const [k, v] of firestoreDocs.entries()) {
            if (k.startsWith(relPath + '/') && !k.slice(relPath.length + 1).includes('/')) {
              matched.push({ name: `projects/${projectId}/databases/${databaseId}/documents/${k}`, fields: encodeFirestoreFields(v) });
            }
          }
          if (relPath.endsWith('/employees') || relPath.endsWith('/pushDevices') || relPath.endsWith('/pushOutbox') || relPath.endsWith('/pushIdempotency') || relPath.endsWith('/notifications')) {
            return new Response(JSON.stringify({ documents: matched }), { status: 200 });
          }
          return new Response(JSON.stringify({ error: { message: 'Not found' } }), { status: 404 });
        }

        if (method === 'POST' && relPath.endsWith(':runQuery')) {
          const parsedBody = JSON.parse(String(init?.body || '{}'));
          const parentRel = relPath.slice(0, -':runQuery'.length);
          const colId = String(parsedBody?.structuredQuery?.from?.[0]?.collectionId || '');
          const colPrefix = parentRel ? `${parentRel}/${colId}/` : `${colId}/`;
          const rows = [];
          for (const [k, v] of firestoreDocs.entries()) {
            if (k.startsWith(colPrefix) && !k.slice(colPrefix.length).includes('/')) {
              rows.push({
                document: {
                  name: `projects/${projectId}/databases/${databaseId}/documents/${k}`,
                  fields: encodeFirestoreFields(v)
                }
              });
            }
          }
          if (rows.length === 0) rows.push({ readTime: new Date().toISOString() });
          return new Response(JSON.stringify(rows), { status: 200 });
        }

        if (method === 'POST') {
          const docId = u.searchParams.get('documentId') || '';
          const fullPath = `${relPath}/${docId}`;
          if (firestoreDocs.has(fullPath)) {
            return new Response(JSON.stringify({ error: { message: 'Already exists' } }), { status: 409 });
          }
          const parsedBody = JSON.parse(String(init?.body || '{}'));
          const { decodeFirestoreDocument } = await import('../../server/firestoreRest.js');
          const decoded = decodeFirestoreDocument({ name: `${docName}/${docId}`, fields: parsedBody.fields || {} });
          firestoreDocs.set(fullPath, decoded);
          return new Response(JSON.stringify({ name: `${docName}/${docId}`, fields: parsedBody.fields || {} }), { status: 200 });
        }

        if (method === 'PATCH') {
          const parsedBody = JSON.parse(String(init?.body || '{}'));
          const { decodeFirestoreDocument } = await import('../../server/firestoreRest.js');
          const decoded = decodeFirestoreDocument({ name: docName, fields: parsedBody.fields || {} });
          firestoreDocs.set(relPath, decoded);
          return new Response(JSON.stringify({ name: docName, fields: parsedBody.fields || {} }), { status: 200 });
        }

        if (method === 'DELETE') {
          firestoreDocs.delete(relPath);
          return new Response('{}', { status: 200 });
        }
      }
      if (urlStr.startsWith('https://fcm.googleapis.com/fcm/send/')) {
        edgePushRequests.push({ endpoint: urlStr, headers: init?.headers });
        return new Response('', { status: 201 });
      }
      return origFetch(url, init);
    });

    try {
      // 1. Obtain authentic server-signed X-Staff-Session token via Node /api/push/staff-session
      mockSendNotification.mockClear();
      const routes = {};
      attachPushApiMiddlewares({
        use(routePath, handler) {
          routes[routePath] = handler;
        }
      }, {
        getVapidConfig: () => ({
          publicKey: vapidKeys.publicKey,
          privateKey: vapidKeys.privateKey,
          subject: 'mailto:progilicservice@gmail.com',
          configuredFromEnv: true
        }),
        vapidPrivateKey: vapidKeys.privateKey,
        staffSessionSecret: 'test-session-secret-0123456789abcdef',
        requireSecretInProd: true
      });

      const callNodeRoute = async (routePath, payloadObj, extraHeaders = {}) => {
        const req = Readable.from([JSON.stringify(payloadObj)]);
        req.method = 'POST';
        req.headers = { authorization: `Bearer ${idToken}`, ...extraHeaders };
        const res = new EventEmitter();
        let rawBody = '';
        res.statusCode = 200;
        res.setHeader = vi.fn();
        res.end = (chunk) => {
          rawBody += chunk || '';
          res.emit('finish');
        };
        await routes[routePath](req, res);
        return { status: res.statusCode, body: JSON.parse(rawBody) };
      };

      const sessionRes = await callNodeRoute('/api/push/staff-session', {
        action: 'login',
        staffId: 'staff-actor',
        password: 'actorSecret123'
      });
      expect(sessionRes.status).toBe(200);
      expect(sessionRes.body.staffSessionToken).toBeTruthy();
      expect(sessionRes.body.staff.passwordHash).toBeUndefined();
      const staffSessionToken = sessionRes.body.staffSessionToken;

      const nodeDispatch = await callNodeRoute('/api/push/dispatch', {
        notification: { ...creditNotif, idempotencyKey: 'idem_node_1' }
      }, { 'x-staff-session': staffSessionToken });
      const nodeResult = nodeDispatch.body;

      expect(nodeDispatch.status).toBe(200);
      expect(nodeResult.ok).toBe(true);
      expect(nodeResult.sentCount).toBe(2); // Only peer_pc & peer_mobile
      expect(mockSendNotification).toHaveBeenCalledTimes(2);
      for (const call of mockSendNotification.mock.calls) {
        expect(call[2]).toEqual(expect.objectContaining({ TTL: 259200, urgency: 'high' }));
      }
      const nodeEndpoints = mockSendNotification.mock.calls.map((c) => c[0].endpoint);
      expect(nodeEndpoints).toContain('https://fcm.googleapis.com/fcm/send/peer-pc');
      expect(nodeEndpoints).toContain('https://fcm.googleapis.com/fcm/send/peer-mob');
      expect(nodeEndpoints).not.toContain('https://fcm.googleapis.com/fcm/send/actor-pc');
      expect(nodeEndpoints).not.toContain('https://fcm.googleapis.com/fcm/send/actor-mob');
      expect(nodeEndpoints).not.toContain('https://fcm.googleapis.com/fcm/send/tech-pc');
      expect(nodeEndpoints).not.toContain('https://fcm.googleapis.com/fcm/send/ghost-pc');

      // Check sensitive amount & phone redacted in delivered payload
      const deliveredPayload = JSON.parse(mockSendNotification.mock.calls[0][1]);
      expect(deliveredPayload.actorStaffId).toBe('staff-actor');
      expect(deliveredPayload.title).not.toContain('45,000');
      expect(deliveredPayload.body).not.toContain('45,000');
      expect(deliveredPayload.body).not.toContain('0550998877');

      const byDev = Object.fromEntries(nodeResult.evaluatedRecipients.map((r) => [r.deviceId, r]));
      expect(byDev.actor_pc.reason).toBe('actor_excluded');
      expect(byDev.actor_mobile.reason).toBe('actor_excluded');
      expect(byDev.unauth_pc.reason).toBe('missing_permission');
      expect(byDev.ghost_pc.reason).toBe('missing_staff_policy');

      // 2. Test Cloudflare Edge functions/api/push/[route].js /api/push/dispatch
      const edgeResp = await onPushRouteRequest({
        request: new Request('https://progilic-web-crm.pages.dev/api/push/dispatch', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
            'X-Staff-Session': staffSessionToken
          },
          body: JSON.stringify({
            notification: { ...creditNotif, idempotencyKey: 'idem_edge_1' }
          })
        }),
        params: { route: 'dispatch' },
        env: {
          VAPID_PUBLIC_KEY: vapidKeys.publicKey,
          VAPID_PRIVATE_KEY: vapidKeys.privateKey,
          VAPID_SUBJECT: 'mailto:progilicservice@gmail.com',
          STAFF_SESSION_SECRET: 'test-session-secret-0123456789abcdef'
        }
      });

      expect(edgeResp.status).toBe(200);
      const edgeResult = await edgeResp.json();
      expect(edgeResult.ok).toBe(true);
      expect(edgeResult.sentCount).toBe(2);
      const edgeEndpoints = edgePushRequests.map((r) => r.endpoint);
      expect(edgeEndpoints).toEqual(
        expect.arrayContaining([
          'https://fcm.googleapis.com/fcm/send/peer-pc',
          'https://fcm.googleapis.com/fcm/send/peer-mob'
        ])
      );
      expect(edgeEndpoints).not.toContain('https://fcm.googleapis.com/fcm/send/actor-pc');
      expect(edgeEndpoints).not.toContain('https://fcm.googleapis.com/fcm/send/ghost-pc');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('dispatches CRM action notifications via backend /api/push/dispatch without direct Firestore write or leaking staff directory', async () => {
    const { auth } = await import('../../src/firebase/config.js');
    const {
      dispatchNotificationFromActivity,
      setStaffSessionToken,
      clearStaffSessionToken
    } = await import('../../src/business/notificationService.js');

    const prevAuthUser = auth.currentUser;
    const origFetch = globalThis.fetch;

    const dispatchedRequests = [];
    Object.defineProperty(auth, 'currentUser', {
      configurable: true,
      value: {
        uid: 'tenant-pipeline-1',
        getIdToken: async () => 'fake-firebase-jwt'
      }
    });

    setStaffUsers([gerant, accountant, techStaff], 'tenant-pipeline-1');
    setCurrentStaffUser(accountant, 'tenant-pipeline-1');
    setStaffSessionToken('signed.staff.session.token');

    globalThis.fetch = vi.fn(async (url, init) => {
      if (String(url).includes('/api/push/dispatch')) {
        dispatchedRequests.push({
          headers: init.headers,
          body: JSON.parse(init.body)
        });
        return new Response(JSON.stringify({ ok: true, sentCount: 1, goneDeviceIds: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      return origFetch(url, init);
    });

    try {
      const saved = await dispatchNotificationFromActivity({
        id: 'act-pipeline-credits-1',
        clientId: 501,
        clientName: 'مؤسسة الرمال الذهبية',
        type: 'CREDIT_PAYMENT_RECORDED',
        title: 'تحصيل دفعة مالية',
        description: 'تم تحصيل 15,000 دج',
        source: 'online-crm',
        userId: 'staff-acc',
        userName: 'أمين الصندوق',
        meta: { creditId: 'cred_501_1' }
      }, { actorStaffId: 'staff-acc', creditId: 'cred_501_1' });

      expect(saved).not.toBeNull();
      expect(saved.actorStaffId).toBe('staff-acc');
      expect(saved.activityId).toBe('act-pipeline-credits-1');
      expect(saved.entityId).toBe('cred_501_1');
      expect(dispatchedRequests).toHaveLength(1);
      expect(dispatchedRequests[0].headers['X-Staff-Session']).toBe('signed.staff.session.token');
      expect(dispatchedRequests[0].body.notification.actorStaffId).toBe('staff-acc');
      expect(dispatchedRequests[0].body.notification.activityId).toBe('act-pipeline-credits-1');
      // Client no longer transmits colleague policies or endpoints to server
      expect(dispatchedRequests[0].body.staffList).toBeUndefined();
      expect(dispatchedRequests[0].body.devices).toBeUndefined();
    } finally {
      clearStaffSessionToken();
      globalThis.fetch = origFetch;
      Object.defineProperty(auth, 'currentUser', { configurable: true, value: prevAuthUser });
    }
  });

  it('catches up missed unread notifications on reconnect or reopen beyond 2 minutes via persisted watermark', async () => {
    const { auth } = await import('../../src/firebase/config.js');
    const {
      fetchNotificationsViaApi,
      setStaffSessionToken,
      clearStaffNotificationRuntimeState
    } = await import('../../src/business/notificationService.js');

    const prevAuthUser = auth.currentUser;
    const origFetch = globalThis.fetch;
    const prevVisibility = document.visibilityState;

    Object.defineProperty(auth, 'currentUser', {
      configurable: true,
      value: {
        uid: 'tenant-catchup-1',
        getIdToken: async () => 'fake-firebase-jwt'
      }
    });

    const staffAcc = {
      ...accountant,
      tenantId: 'tenant-catchup-1'
    };
    setStaffUsers([gerant, staffAcc, techStaff], 'tenant-catchup-1');
    setCurrentUser({ uid: 'tenant-catchup-1', email: 'director@progilic.dz', role: 'gerant', isEmployee: false });
    setCurrentStaffUser(staffAcc, 'tenant-catchup-1');
    clearStaffNotificationRuntimeState();
    setStaffSessionToken('signed.catchup.token');

    const nowMs = Date.now();
    // Simulate last time employee saw notifications was 30 minutes ago (app was closed or offline)
    localStorage.setItem('progilic_notif_seen_ts_tenant-catchup-1_staff-acc', String(nowMs - 30 * 60 * 1000));

    const missedCreditNotif = {
      id: 'ntf_missed_offline_1',
      uid: 'tenant-catchup-1',
      activityId: 'act_missed_1',
      type: 'CREDIT_ADDED',
      category: 'credits',
      requiredPerm: 'credits.view',
      actorStaffId: 'gerant',
      actorName: 'المدير العام',
      title: 'إضافة كريدي أثناء انقطاع الإنترنت',
      body: 'المدير العام قام بتحديث سجل مالي',
      safeBody: 'المدير العام قام بتحديث سجل مالي',
      priority: 'normal',
      readByStaffIds: [],
      dismissedByStaffIds: [],
      createdAt: new Date(nowMs - 20 * 60 * 1000).toISOString() // 20 minutes ago
    };

    const alreadyReadNotif = {
      ...missedCreditNotif,
      id: 'ntf_already_read_1',
      readByStaffIds: ['staff-acc']
    };

    const unauthorizedNotif = {
      id: 'ntf_unauth_issue_1',
      uid: 'tenant-catchup-1',
      activityId: 'act_issue_1',
      type: 'ISSUE_ADDED',
      category: 'issues',
      requiredPerm: 'issues.view', // accountant does NOT have issues.view
      actorStaffId: 'gerant',
      actorName: 'المدير العام',
      title: 'تذكرة صيانة',
      body: 'مشكلة تقنية',
      safeBody: 'مشكلة تقنية',
      priority: 'high',
      readByStaffIds: [],
      dismissedByStaffIds: [],
      createdAt: new Date(nowMs - 10 * 60 * 1000).toISOString()
    };

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });

    globalThis.fetch = vi.fn(async (url) => {
      if (String(url).includes('/api/push/notifications')) {
        return new Response(JSON.stringify({
          ok: true,
          notifications: [missedCreditNotif, alreadyReadNotif, unauthorizedNotif]
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return origFetch(url);
    });

    try {
      const list = await fetchNotificationsViaApi({ triggerIncoming: true });
      expect(list).toHaveLength(3);
      // Missed credit notification should be recorded in toast / watermark updated
      const updatedWatermark = Number(localStorage.getItem('progilic_notif_seen_ts_tenant-catchup-1_staff-acc') || 0);
      expect(updatedWatermark).toBeGreaterThanOrEqual(nowMs);
    } finally {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: prevVisibility });
      clearStaffNotificationRuntimeState();
      globalThis.fetch = origFetch;
      Object.defineProperty(auth, 'currentUser', { configurable: true, value: prevAuthUser });
    }
  });
});




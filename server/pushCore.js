/**
 * PROGILIC CRM v3 — Shared Zero-Trust Push, Server-Mediated Isolation & Outbox Recovery Core
 *
 * Executed identically by Node Express (`/server/pushEngine.js`) and
 * Cloudflare Pages Functions (`/functions/api/push/[route].js`).
 *
 * Security invariants enforced on EVERY request:
 *  - Verifies Firebase ID token (`authUser.uid`)
 *  - Verifies HMAC-signed `X-Staff-Session` token on all protected push/notification/device routes
 *  - Enforces strict actor emit permissions (view-only permissions CANNOT emit events)
 *  - Verifies referenced `activities/{activityId}` AND authoritative business entity docs in Firestore
 *  - Enforces HMAC-SHA256 `deviceAttestation` on every pushDevice before dispatch or test push
 *  - Mediates `notifications` & `devices` reads and monotonic state mutations server-side
 *  - Executes durable idempotency + `deliveredDeviceIds`-preserving Outbox recovery & 410 tombstoning
 */

import {
  evaluateStaffNotificationEligibility,
  filterNotificationsForStaff,
  getNotificationRuleForActivityType,
  isGerantStaff,
  redactSensitiveNotificationText,
  staffHasPermission
} from '../src/business/notificationPolicy.js';
import { truncateUtf8Bytes } from '../src/utils/utf8.js';
import {
  checkRateLimit,
  hashStaffPasswordEdge,
  sanitizeStaffForPublicResponse,
  sha256HexUtf8,
  signDeviceAttestation,
  signStaffSessionToken,
  verifyDeviceAttestation,
  verifyStaffPasswordAgainstDoc,
  verifyStaffSessionToken
} from './staffSession.js';

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const MAX_ACTIVITY_DISPATCH_AGE_MS = 60 * 60 * 1000; // 60 minutes
const MAX_OUTBOX_RECOVERY_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours
const STALE_PROCESSING_MS = 60 * 1000; // 60 seconds
const MAX_OUTBOX_ATTEMPTS = 5;

function computeOutboxBackoffMs(attempts) {
  const n = Number(attempts || 1);
  if (n <= 1) return 0; // Immediate first recovery eligible after attempt-1 dispatch failure
  return Math.min(15 * 60 * 1000, 15_000 * (2 ** (n - 2)));
}

async function readDocWithOptionalMeta(firestoreClient, docPath, idToken) {
  if (typeof firestoreClient.getDocumentWithMeta === 'function') {
    const metaDoc = await firestoreClient.getDocumentWithMeta(docPath, idToken);
    return metaDoc ? { data: metaDoc.data || null, updateTime: String(metaDoc.updateTime || '') } : null;
  }
  const data = await firestoreClient.getDocument(docPath, idToken);
  return data ? { data, updateTime: '' } : null;
}

async function setDocWithOptionalMeta(firestoreClient, docPath, data, idToken, options = {}) {
  const opts = options?.updateTime ? { updateTime: options.updateTime } : {};
  if (typeof firestoreClient.setDocumentWithMeta === 'function') {
    const res = await firestoreClient.setDocumentWithMeta(docPath, data, idToken, opts);
    return {
      data: res?.data ?? data,
      updateTime: String(res?.updateTime || '')
    };
  }
  const saved = await firestoreClient.setDocument(docPath, data, idToken, opts);
  return {
    data: saved ?? data,
    updateTime: ''
  };
}

function isPreconditionConflictError(err) {
  const errMsg = String(err?.message || '');
  return (
    err?.status === 409 ||
    err?.status === 412 ||
    err?.code === 'PRECONDITION_FAILED' ||
    errMsg.includes('PRECONDITION_FAILED') ||
    errMsg.includes('409')
  );
}

const inFlightReadsByClient = new WeakMap();

function withInFlightReadDedup(firestoreClient, key, fn) {
  if (!firestoreClient || typeof firestoreClient !== 'object') return fn();
  let map = inFlightReadsByClient.get(firestoreClient);
  if (!map) {
    map = new Map();
    inFlightReadsByClient.set(firestoreClient, map);
  }
  if (map.has(key)) return map.get(key);
  const promise = Promise.resolve().then(fn).finally(() => {
    map.delete(key);
  });
  map.set(key, promise);
  return promise;
}

export function isUpstreamFirestoreQuotaError(err) {
  if (!err) return false;
  if (err.isQuotaExceeded === true) return true;
  const status = Number(err.status || err.statusCode || 0);
  if (status === 429) return true;
  const code = String(err.code || '').toLowerCase();
  if (code === 'resource-exhausted' || code === 'resource_exhausted' || code === 'firestore_quota_exceeded') {
    return true;
  }
  const msg = String(err.message || err || '').toLowerCase();
  return msg.includes('quota exceeded') || msg.includes('quota limit exceeded') || msg.includes('resource_exhausted');
}

function quotaExceededApiResponse(err, fallbackMsg = 'تم تجاوز الحصة اليومية لـ Firestore مؤقتاً.') {
  return {
    status: 429,
    headers: { 'Retry-After': '300' },
    body: {
      error: fallbackMsg,
      code: 'FIRESTORE_QUOTA_EXCEEDED',
      detail: String(err?.message || '').slice(0, 200)
    }
  };
}

function handleEmployeesLookupError(err, logTag, defaultMsg) {
  if (isUpstreamFirestoreQuotaError(err)) {
    console.warn(`[PushCore] Firestore employees quota exceeded (${err?.status || 429}) for ${logTag}:`, err?.message || err);
    return quotaExceededApiResponse(err);
  }
  const upstreamStatus = Number(err?.status || 0);
  const isPermErr = upstreamStatus === 401 || upstreamStatus === 403;
  console.warn(
    `[PushCore] Firestore employees lookup failed (${upstreamStatus || 'ERR'}) for ${logTag}:`,
    err?.message || err
  );
  return {
    status: 500,
    body: {
      error: defaultMsg,
      code: isPermErr ? 'FIRESTORE_PERMISSION_ERROR' : 'FIRESTORE_UNAVAILABLE',
      detail: String(err?.message || '').slice(0, 200)
    }
  };
}

async function loadEmployeesCollection(firestoreClient, uid, idToken) {
  return withInFlightReadDedup(firestoreClient, `empList:${uid}`, () =>
    firestoreClient.listCollection(`users/${uid}/employees`, idToken)
  );
}

async function loadSingleEmployeeOrFallback({
  firestoreClient,
  uid,
  staffIdOrUsername,
  idToken,
  allowCollectionFallback = false
}) {
  const key = String(staffIdOrUsername || '').trim();
  if (!key) return null;

  if (SAFE_ID_REGEX.test(key) && typeof firestoreClient.getDocument === 'function') {
    const doc = await withInFlightReadDedup(firestoreClient, `emp:${uid}:${key}`, () =>
      firestoreClient.getDocument(`users/${uid}/employees/${key}`, idToken)
    );
    if (doc) {
      return doc.id ? doc : { ...doc, id: key };
    }
    if (!allowCollectionFallback) return null;
  }

  const employees = await loadEmployeesCollection(firestoreClient, uid, idToken);
  return (
    employees.find(
      (e) => e && (String(e.id) === key || (allowCollectionFallback && String(e.username || '') === key))
    ) || null
  );
}

/**
 * Exact write/mutate/governance permissions required to emit each CRM event.
 * View-only permissions (`*.view`, `contacts.view_history`, etc.) are NEVER sufficient.
 */
export const ACTOR_EMIT_PERMS_BY_EVENT = {
  CREDIT_ADDED: ['credits.create', 'credits.edit'],
  CREDIT_UPDATED: ['credits.edit'],
  CREDIT_PAYMENT_RECORDED: ['credits.collect'],
  CREDIT_DELETED: ['credits.delete'],

  CLIENT_CREATED: ['clients.create'],
  CLIENT_EDITED: ['clients.edit', 'clients.manage_status'],
  CLIENT_DELETED: ['clients.delete'],
  CLIENTS_STATUS_CLASSIFIED: ['clients.cleanup', 'clients.manage_status', 'clients.edit'],
  GPS_CAPTURED: ['clients.gps', 'clients.edit'],

  PROGRAM_ADDED: ['programs.create', 'programs.manage_licenses', 'clients.create'],
  PROGRAM_EDITED: ['programs.edit', 'programs.manage_licenses'],
  PROGRAM_VERSION_UPDATED: ['programs.sync_version', 'programs.edit'],
  PROGRAM_DELETED: ['programs.delete'],

  ISSUE_ADDED: ['issues.create'],
  ISSUE_EDITED: ['issues.edit', 'issues.change_type', 'issues.change_priority', 'issues.change_status', 'issues.add_notes', 'issues.reopen'],
  ISSUE_RESOLVED: ['issues.resolve', 'issues.close', 'issues.change_status', 'issues.edit'],
  ISSUE_DELETED: ['issues.delete'],

  REQUIREMENT_ADDED: ['features.create', 'backlog.create'],
  REQUIREMENT_EDITED: ['features.edit', 'features.change_status', 'features.add_notes', 'backlog.edit'],
  REQUIREMENT_DELETED: ['features.delete', 'backlog.delete'],

  CONTACT_ADDED: ['contacts.create_entry'],
  CONTACT_DELETED: ['contacts.delete_entry'],

  TASK_ADDED: ['tasks.create', 'tasks.assign'],
  TASK_UPDATED: ['tasks.edit', 'tasks.assign'],
  TASK_COMPLETED: ['tasks.edit', 'tasks.assign'],
  TASK_DELETED: ['tasks.delete'],

  BACKUP_CREATED: ['backup.create'],
  BACKUP_RESTORED: ['backup.restore'],
  BACKUP_DELETED: ['backup.delete'],
  DATA_IMPORTED: ['data.import', 'clients.create'],
  DATA_EXPORTED: ['clients.export', 'reports.export', 'credits.export', 'backup.download', 'timeline.export', 'programs.export'],

  STAFF_ADDED: ['users.create'],
  STAFF_EDITED: ['users.edit', 'users.disable', 'permissions.assign', 'permissions.revoke'],
  STAFF_DELETED: ['users.delete'],

  SYSTEM_PURGE: ['system.purge']
};

export function sanitizeDocId(raw) {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return SAFE_ID_REGEX.test(cleaned) ? cleaned : '';
}

export function isValidPushSubscription(sub) {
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
  if (sub.keys.p256dh.length < 16 || sub.keys.p256dh.length > 300) return false;
  if (sub.keys.auth.length < 8 || sub.keys.auth.length > 200) return false;
  return true;
}

export function canStaffEmitActivityType(staff, activityType) {
  if (!staff || staff.status === 'معطل' || staff.status === 'inactive') return false;
  const type = String(activityType || '').toUpperCase().trim();
  if (!type) return false;

  const allowedPerms = ACTOR_EMIT_PERMS_BY_EVENT[type];
  if (!Array.isArray(allowedPerms) || allowedPerms.length === 0) {
    return false; // Fail closed for unrecognized event types
  }

  if (isGerantStaff(staff)) return true;
  return allowedPerms.some((p) => staffHasPermission(staff, p));
}

function sanitizePrefsMap(rawPrefs) {
  const out = {};
  if (!rawPrefs || typeof rawPrefs !== 'object') return out;
  for (const [k, v] of Object.entries(rawPrefs)) {
    const cleanKey = String(k || '').replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 60);
    if (cleanKey) out[cleanKey] = Boolean(v);
  }
  return out;
}

function isTransientPushError(statusCode, errMsg) {
  if (statusCode === 429 || (statusCode >= 500 && statusCode <= 599)) return true;
  if (statusCode === 0) {
    const msg = String(errMsg || '').toLowerCase();
    return msg.includes('timeout') || msg.includes('network') || msg.includes('fetch') || msg.includes('econnreset') || msg.includes('etimedout');
  }
  return false;
}

async function sleepMs(ms) {
  if (ms <= 0) return;
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendWithBoundedRetry(sendFn, maxAttempts = 2, retryDelayMs = 200) {
  let attempt = 0;
  let lastErr = null;
  while (attempt < maxAttempts) {
    attempt++;
    try {
      await sendFn();
      return { ok: true, attempts: attempt };
    } catch (err) {
      lastErr = err;
      const statusCode = Number(err?.statusCode || err?.status || 0);
      if (statusCode === 404 || statusCode === 410) {
        return { ok: false, gone: true, statusCode, attempts: attempt, error: err };
      }
      if (!isTransientPushError(statusCode, err?.message) || attempt >= maxAttempts) {
        return { ok: false, gone: false, statusCode, attempts: attempt, error: err };
      }
      await sleepMs(retryDelayMs * attempt);
    }
  }
  return { ok: false, gone: false, statusCode: Number(lastErr?.statusCode || 0), attempts: attempt, error: lastErr };
}

function constantTimeCompare(a, b) {
  const s1 = String(a || '');
  const s2 = String(b || '');
  const len = Math.max(s1.length, s2.length);
  let diff = s1.length ^ s2.length;
  for (let i = 0; i < len; i++) {
    diff |= (i < s1.length ? s1.charCodeAt(i) : 0) ^ (i < s2.length ? s2.charCodeAt(i) : 0);
  }
  return diff === 0;
}

async function tombstonePushDevice({ firestoreClient, uid, deviceDoc, reason = 'unregistered', secretEnv, requireSecretInProd, idToken }) {
  const deviceId = sanitizeDocId(deviceDoc?.id || deviceDoc?.deviceId);
  if (!deviceId) return;
  const nowIso = new Date().toISOString();
  const deviceAttestation = await signDeviceAttestation({
    uid,
    deviceId,
    staffId: '',
    active: false,
    removed: true,
    endpoint: ''
  }, secretEnv, { requireSecretInProd });

  const tombstoned = {
    id: deviceId,
    uid: String(uid),
    staffId: '',
    staffName: '',
    active: false,
    removed: true,
    removedReason: truncateUtf8Bytes(String(reason || 'unregistered'), 60),
    platform: truncateUtf8Bytes(String(deviceDoc?.platform || 'web'), 40) || 'web',
    deviceLabel: truncateUtf8Bytes(String(deviceDoc?.deviceLabel || ''), 120),
    permissionState: ['granted', 'denied', 'default', 'unsupported'].includes(deviceDoc?.permissionState)
      ? deviceDoc.permissionState
      : 'default',
    endpoint: '',
    subscription: null,
    prefs: sanitizePrefsMap(deviceDoc?.prefs || {}),
    deviceAttestation,
    createdAt: truncateUtf8Bytes(String(deviceDoc?.createdAt || nowIso), 40),
    updatedAt: nowIso
  };

  await firestoreClient.setDocument(`users/${uid}/pushDevices/${deviceId}`, tombstoned, idToken);
}

/**
 * Verifies that `activityId` corresponds to a persisted authoritative `activities/{activityId}`
 * document in Firestore matching the tenant, event type, and caller staff identity.
 */
export async function verifyActivityForDispatch({ uid, rawNotif, callerStaff, idToken, firestoreClient, nowMs = Date.now() }) {
  const activityId = sanitizeDocId(rawNotif?.activityId);
  if (!activityId) {
    return { ok: false, status: 403, error: 'معرف سجل النشاط (activityId) مطلوب لإصدار الإشعار.' };
  }

  let activityDoc = null;
  try {
    activityDoc = await firestoreClient.getDocument(`users/${uid}/activities/${activityId}`, idToken);
  } catch (err) {
    if (isUpstreamFirestoreQuotaError(err)) {
      return { ok: false, status: 429, code: 'FIRESTORE_QUOTA_EXCEEDED', error: 'تم تجاوز الحصة اليومية لـ Firestore مؤقتاً.' };
    }
    return { ok: false, status: 502, error: err?.message || 'تعذر التحقق من سجل النشاط في Firestore.' };
  }

  if (!activityDoc) {
    return { ok: false, status: 403, error: 'سجل النشاط المرجعي غير موجود في قاعدة البيانات.' };
  }

  const source = String(activityDoc.source || '').toLowerCase();
  if (source === 'crm-sync' || source === 'migration') {
    return { ok: false, status: 403, error: 'لا يُسمح بإصدار إشعارات من عمليات المزامنة أو الترحيل.' };
  }

  if (String(activityDoc.actorUid || '') !== String(uid)) {
    return { ok: false, status: 403, error: 'عدم تطابق الحساب السحابي لسجل النشاط.' };
  }

  const notifType = String(rawNotif?.type || '').toUpperCase().trim();
  const actType = String(activityDoc.type || '').toUpperCase().trim();
  if (!actType || actType !== notifType) {
    return { ok: false, status: 403, error: 'عدم تطابق نوع الحدث مع سجل النشاط الموثق.' };
  }

  const actActorId = String(activityDoc.userId || activityDoc.meta?.actorStaffId || '').trim();
  if (!actActorId || actActorId !== String(callerStaff.id)) {
    return { ok: false, status: 403, error: 'عدم تطابق منفذ النشاط مع جلسة الموظف الحالية.' };
  }

  const maxAllowedAgeMs = source === 'local' ? MAX_OUTBOX_RECOVERY_AGE_MS : MAX_ACTIVITY_DISPATCH_AGE_MS;
  const actTsMs = Date.parse(String(activityDoc.timestamp || ''));
  if (Number.isFinite(actTsMs)) {
    if (actTsMs < (nowMs - maxAllowedAgeMs) || actTsMs > (nowMs + 5 * 60 * 1000)) {
      return { ok: false, status: 403, error: 'انتهت صلاحية النافذة الزمنية لإصدار إشعار هذا النشاط.' };
    }
  }

  return { ok: true, activityId, activityDoc };
}

/**
 * Verifies that the referenced business entity (credit, client, client sub-item, task,
 * backup, or employee) actually exists in Firestore so a forged `activities` doc alone
 * cannot trigger a push notification.
 */
export async function verifyBusinessEntityForActivity({ uid, activityDoc, rawNotif, idToken, firestoreClient }) {
  const type = String(activityDoc?.type || rawNotif?.type || '').toUpperCase().trim();
  const meta = (activityDoc?.meta && typeof activityDoc.meta === 'object') ? activityDoc.meta : {};

  const rawClientId = activityDoc?.clientId ?? rawNotif?.clientId;
  const numericClientId = rawClientId !== null && rawClientId !== undefined && Number.isFinite(Number(rawClientId))
    ? Number(rawClientId)
    : null;

  const ensureClientExists = async () => {
    if (!numericClientId || numericClientId <= 0) {
      return { ok: false, status: 403, error: 'معرف العميل المرجعي غير صالح لهذه العملية.' };
    }
    const clientDoc = await firestoreClient.getDocument(`users/${uid}/clients/${numericClientId}`, idToken);
    if (!clientDoc) {
      return { ok: false, status: 403, error: 'ملف العميل المرتبط بالعملية غير موجود في Firestore.' };
    }
    return { ok: true, clientDoc };
  };

  try {
    if (['CREDIT_ADDED', 'CREDIT_UPDATED', 'CREDIT_PAYMENT_RECORDED'].includes(type)) {
      const creditId = sanitizeDocId(meta.creditId || rawNotif?.entityId);
      if (!creditId) {
        return { ok: false, status: 403, error: 'معرف الكريدي المرجعي (creditId) مفقود.' };
      }
      const creditDoc = await firestoreClient.getDocument(`users/${uid}/credits/${creditId}`, idToken);
      if (!creditDoc) {
        return { ok: false, status: 403, error: 'سجل الكريدي المرتبط بالإشعار غير موجود في Firestore.' };
      }
      if (numericClientId && creditDoc.clientId !== undefined && Number(creditDoc.clientId) !== numericClientId) {
        return { ok: false, status: 403, error: 'عدم تطابق العميل مع سجل الكريدي.' };
      }
      return { ok: true };
    }

    if (['TASK_ADDED', 'TASK_UPDATED', 'TASK_COMPLETED'].includes(type)) {
      const taskId = sanitizeDocId(meta.taskId || rawNotif?.entityId);
      if (!taskId) {
        return { ok: false, status: 403, error: 'معرف المهمة المرجعي (taskId) مفقود.' };
      }
      const taskDoc = await firestoreClient.getDocument(`users/${uid}/tasks/${taskId}`, idToken);
      if (!taskDoc) {
        return { ok: false, status: 403, error: 'سجل المهمة المرتبط بالإشعار غير موجود في Firestore.' };
      }
      return { ok: true };
    }

    if (['CLIENT_CREATED', 'CLIENT_EDITED', 'GPS_CAPTURED'].includes(type)) {
      return await ensureClientExists();
    }

    if (['PROGRAM_ADDED', 'PROGRAM_EDITED', 'PROGRAM_VERSION_UPDATED', 'PROGRAM_DELETED'].includes(type)) {
      const clientCheck = await ensureClientExists();
      if (!clientCheck.ok) return clientCheck;
      if (type === 'PROGRAM_ADDED' || type === 'PROGRAM_EDITED') {
        const programId = sanitizeDocId(meta.programId || rawNotif?.entityId);
        if (programId) {
          const progDoc = await firestoreClient.getDocument(`users/${uid}/clients/${numericClientId}/programs/${programId}`, idToken);
          if (!progDoc) {
            return { ok: false, status: 403, error: 'سجل البرنامج المرخص غير موجود في Firestore.' };
          }
        }
      }
      return { ok: true };
    }

    if (['ISSUE_ADDED', 'ISSUE_EDITED', 'ISSUE_RESOLVED', 'ISSUE_DELETED'].includes(type)) {
      const clientCheck = await ensureClientExists();
      if (!clientCheck.ok) return clientCheck;
      if (type !== 'ISSUE_DELETED') {
        const issueId = sanitizeDocId(meta.issueId || rawNotif?.entityId);
        if (issueId) {
          const issueDoc = await firestoreClient.getDocument(`users/${uid}/clients/${numericClientId}/issues/${issueId}`, idToken);
          if (!issueDoc) {
            return { ok: false, status: 403, error: 'تذكرة الدعم الفني غير موجودة في Firestore.' };
          }
        }
      }
      return { ok: true };
    }

    if (['REQUIREMENT_ADDED', 'REQUIREMENT_EDITED', 'REQUIREMENT_DELETED'].includes(type)) {
      const clientCheck = await ensureClientExists();
      if (!clientCheck.ok) return clientCheck;
      if (type !== 'REQUIREMENT_DELETED') {
        const reqId = sanitizeDocId(meta.reqId || rawNotif?.entityId);
        if (reqId) {
          const reqDoc = await firestoreClient.getDocument(`users/${uid}/clients/${numericClientId}/requirements/${reqId}`, idToken);
          if (!reqDoc) {
            return { ok: false, status: 403, error: 'طلب الميزة غير موجود في Firestore.' };
          }
        }
      }
      return { ok: true };
    }

    if (['CONTACT_ADDED', 'CONTACT_DELETED'].includes(type)) {
      const clientCheck = await ensureClientExists();
      if (!clientCheck.ok) return clientCheck;
      if (type === 'CONTACT_ADDED') {
        const contactId = sanitizeDocId(meta.contactId || rawNotif?.entityId);
        if (contactId) {
          const contactDoc = await firestoreClient.getDocument(`users/${uid}/clients/${numericClientId}/contacts/${contactId}`, idToken);
          if (!contactDoc) {
            return { ok: false, status: 403, error: 'سجل التواصل غير موجود في Firestore.' };
          }
        }
      }
      return { ok: true };
    }

    if (['BACKUP_CREATED', 'BACKUP_RESTORED'].includes(type)) {
      const backupId = sanitizeDocId(meta.backupId || rawNotif?.entityId);
      if (!backupId) {
        return { ok: false, status: 403, error: 'معرف النسخة الاحتياطية (backupId) مفقود.' };
      }
      const backupDoc = await firestoreClient.getDocument(`users/${uid}/backups/${backupId}`, idToken);
      if (!backupDoc) {
        return { ok: false, status: 403, error: 'ملف النسخة الاحتياطية غير موجود في Firestore.' };
      }
      return { ok: true };
    }

    if (['STAFF_ADDED', 'STAFF_EDITED'].includes(type)) {
      const targetStaffId = sanitizeDocId(meta.targetStaffId || rawNotif?.entityId);
      if (!targetStaffId) {
        return { ok: false, status: 403, error: 'معرف الموظف المستهدف (targetStaffId) مفقود.' };
      }
      const empDoc = await firestoreClient.getDocument(`users/${uid}/employees/${targetStaffId}`, idToken);
      if (!empDoc) {
        return { ok: false, status: 403, error: 'ملف الموظف المرتبط بالعملية غير موجود في Firestore.' };
      }
      return { ok: true };
    }

    // Deleted records / aggregate classification / export / purge rely on write permission + authoritative activity doc
    if (['CLIENT_DELETED', 'CREDIT_DELETED', 'TASK_DELETED', 'BACKUP_DELETED', 'STAFF_DELETED', 'CLIENTS_STATUS_CLASSIFIED', 'DATA_IMPORTED', 'DATA_EXPORTED', 'SYSTEM_PURGE'].includes(type)) {
      return { ok: true };
    }

    return { ok: false, status: 403, error: 'نوع الحدث غير مدعوم لإصدار الإشعارات.' };
  } catch (err) {
    if (isUpstreamFirestoreQuotaError(err)) {
      return { ok: false, status: 429, code: 'FIRESTORE_QUOTA_EXCEEDED', error: 'تم تجاوز الحصة اليومية لـ Firestore مؤقتاً.' };
    }
    return { ok: false, status: 502, error: err?.message || 'تعذر التحقق من الكيان المرتبط بالإشعار في Firestore.' };
  }
}

function buildAuthoritativeNotification(rawNotif, activityDoc, activityId, uid, callerStaff) {
  const type = truncateUtf8Bytes(String(activityDoc?.type || rawNotif?.type || '').toUpperCase().trim(), 60);
  const rule = getNotificationRuleForActivityType(type);
  if (!rule.known) {
    const err = new Error('نوع الحدث غير مدعوم لإصدار الإشعارات.');
    err.status = 403;
    throw err;
  }
  const meta = (activityDoc?.meta && typeof activityDoc.meta === 'object') ? activityDoc.meta : {};

  const actorName = truncateUtf8Bytes(String(callerStaff.fullName || callerStaff.name || activityDoc?.userName || rawNotif.actorName || 'مستخدم CRM'), 100) || 'مستخدم CRM';
  const rawTitle = truncateUtf8Bytes(String(activityDoc?.title || rawNotif?.title || 'PROGILIC CRM').trim(), 200) || 'PROGILIC CRM';
  const rawDesc = String(activityDoc?.description || rawNotif?.body || rawTitle).trim();
  const body = (rawNotif?.body && typeof rawNotif.body === 'string' && rawNotif.body.length <= 500 && !rawDesc)
    ? truncateUtf8Bytes(rawNotif.body.trim(), 500)
    : (truncateUtf8Bytes(`${actorName}: ${rawDesc}`, 500) || 'تحديث جديد');

  const containsSensitive = Boolean(
    rule.sensitivityPerm ||
    /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(`${rawTitle} ${body}`) ||
    /(?:\+?213[\s-]?\d[\d\s-]{6,14}|\b0[235679]\d(?:[\s.-]?\d{2,3}){3,4}\b|\b\d{8,24}\b)/.test(`${rawTitle} ${body}`) ||
    /\d[\d.,\s]*\s*(?:دج|DA|DZD)/i.test(`${rawTitle} ${body}`)
  );

  const sensitivityPerm = rule.sensitivityPerm || (containsSensitive ? 'clients.view_sensitive' : '');
  const clientName = truncateUtf8Bytes(String(activityDoc?.clientName || meta.clientName || '').trim(), 100);
  const safeBody = rule.category === 'credits'
    ? truncateUtf8Bytes(`${actorName} قام بتحديث سجل مالي${clientName ? ` للعميل (${clientName})` : ''}`, 500)
    : truncateUtf8Bytes(redactSensitiveNotificationText(body, `${actorName}: ${rawTitle}`), 500);

  const rawClientId = activityDoc?.clientId ?? rawNotif?.clientId;
  const clientId = rawClientId !== null && rawClientId !== undefined && Number.isFinite(Number(rawClientId))
    ? Number(rawClientId)
    : null;

  const targetStaffIds = [];
  if (meta.assignedStaffId) targetStaffIds.push(truncateUtf8Bytes(String(meta.assignedStaffId).trim(), 128));
  if (Array.isArray(meta.targetStaffIds)) {
    for (const x of meta.targetStaffIds) {
      const s = truncateUtf8Bytes(String(x || '').trim(), 128);
      if (s && !targetStaffIds.includes(s)) targetStaffIds.push(s);
    }
  } else if (Array.isArray(rawNotif?.targetStaffIds)) {
    for (const x of rawNotif.targetStaffIds) {
      const s = truncateUtf8Bytes(String(x || '').trim(), 128);
      if (s && !targetStaffIds.includes(s)) targetStaffIds.push(s);
    }
  }

  let priority = rule.priority || 'normal';
  const rawPrio = String(meta.priority || activityDoc?.description || rawNotif?.priority || '');
  if (type === 'ISSUE_ADDED' && (rawPrio.includes('عاجل') || rawPrio.includes('عاجلة'))) {
    priority = 'urgent';
  }

  // IMPORTANT: Do NOT fall back to `activityId` for `entityId` (prevents treating `act_...` as a creditId/taskId)
  const resolvedEntityId = String(
    meta.creditId || meta.taskId || meta.issueId || meta.programId || meta.reqId || meta.contactId || meta.backupId || meta.targetStaffId || rawNotif?.entityId || ''
  ).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);

  const rawId = sanitizeDocId(rawNotif?.id) ||
    (activityId ? sanitizeDocId(`ntf_${activityId}`) : '') ||
    `ntf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  let deepLinkView = truncateUtf8Bytes(String(rawNotif?.deepLinkView || rule.deepLinkView || 'dashboard'), 40);
  if (deepLinkView === 'detail' && !clientId) {
    deepLinkView = 'list';
  }

  return {
    id: rawId,
    uid: String(uid),
    activityId: String(activityId),
    idempotencyKey: truncateUtf8Bytes(String(rawNotif?.idempotencyKey || activityId || rawId), 160),
    type,
    category: rule.category,
    requiredPerm: truncateUtf8Bytes(String(rule.requiredPerm || ''), 80),
    ...(rule.secondaryPerm ? { secondaryPerm: truncateUtf8Bytes(String(rule.secondaryPerm), 80) } : {}),
    ...(sensitivityPerm ? { sensitivityPerm: truncateUtf8Bytes(String(sensitivityPerm), 80) } : {}),
    actorStaffId: truncateUtf8Bytes(String(callerStaff.id), 128),
    actorName,
    targetStaffIds: targetStaffIds.slice(0, 50),
    targetDepartment: truncateUtf8Bytes(String(meta.department || rawNotif?.targetDepartment || ''), 60),
    title: rawTitle,
    body,
    safeBody,
    deepLinkView,
    deepLinkTab: truncateUtf8Bytes(String(rawNotif?.deepLinkTab || rule.deepLinkTab || ''), 40),
    clientId,
    entityId: resolvedEntityId,
    priority: ['normal', 'high', 'urgent'].includes(priority) ? priority : 'normal',
    readByStaffIds: [],
    dismissedByStaffIds: [],
    createdAt: truncateUtf8Bytes(String(activityDoc?.timestamp || rawNotif?.createdAt || new Date().toISOString()), 40)
  };
}

/**
 * Shared delivery executor used by BOTH `/api/push/dispatch` and Outbox Recovery.
 * Preserves `deliveredDeviceIds` so retries/recoveries never duplicate OS notifications on already-delivered devices.
 */
export async function executeOutboxDelivery({
  uid,
  notif,
  devices,
  staffMap,
  vapid,
  firestoreClient,
  sendPushNotification,
  secretEnv,
  requireSecretInProd = false,
  retryDelayMs = 200,
  idToken = '',
  previouslyDeliveredDeviceIds = [],
  previouslyGoneDeviceIds = [],
  onCheckpoint = null
}) {
  const deliveredSet = new Set((previouslyDeliveredDeviceIds || []).map(String));
  const goneSet = new Set((previouslyGoneDeviceIds || []).map(String));

  let sentCount = 0;
  let skippedCount = 0;
  let maxAttemptsUsed = 0;
  const newlySentDeviceIds = [];
  const newlyGoneDeviceIds = [];
  const failedDevices = [];
  const evaluatedRecipients = [];

  for (const dev of (devices || [])) {
    const deviceId = sanitizeDocId(dev?.id || dev?.deviceId);
    if (!deviceId || dev.removed === true || !dev.active || !isValidPushSubscription(dev.subscription)) {
      skippedCount++;
      continue;
    }

    if (deliveredSet.has(deviceId) || goneSet.has(deviceId)) {
      evaluatedRecipients.push({
        deviceId,
        staffId: String(dev.staffId || ''),
        eligible: false,
        reason: deliveredSet.has(deviceId) ? 'already_delivered' : 'already_gone'
      });
      skippedCount++;
      continue;
    }

    const attested = await verifyDeviceAttestation(dev, uid, secretEnv, { requireSecretInProd });
    if (!attested) {
      evaluatedRecipients.push({
        deviceId,
        staffId: String(dev.staffId || ''),
        eligible: false,
        reason: 'invalid_device_attestation'
      });
      skippedCount++;
      continue;
    }

    const devStaffId = String(dev.staffId || '').trim();
    const staffPolicy = devStaffId ? staffMap.get(devStaffId) : null;
    if (!staffPolicy) {
      evaluatedRecipients.push({
        deviceId,
        staffId: devStaffId,
        eligible: false,
        reason: 'missing_staff_policy'
      });
      skippedCount++;
      continue;
    }

    const evalRes = evaluateStaffNotificationEligibility(staffPolicy, notif, dev.prefs, {
      allowSelf: false,
      forLockScreen: true
    });
    evaluatedRecipients.push({
      deviceId,
      staffId: devStaffId,
      eligible: evalRes.eligible,
      reason: evalRes.reason
    });

    if (!evalRes.eligible) {
      skippedCount++;
      continue;
    }

    const pushTitle = evalRes.redactSensitive
      ? redactSensitiveNotificationText(notif.title, 'تحديث جديد في PROGILIC CRM')
      : notif.title;
    const pushBody = evalRes.redactSensitive
      ? notif.safeBody
      : notif.body;

    const pushPayload = JSON.stringify({
      id: notif.id,
      tag: notif.id || notif.idempotencyKey,
      title: truncateUtf8Bytes(String(pushTitle), 140),
      body: truncateUtf8Bytes(String(pushBody), 320),
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      category: notif.category,
      actorStaffId: notif.actorStaffId,
      deepLinkView: notif.deepLinkView,
      deepLinkTab: notif.deepLinkTab,
      clientId: notif.clientId,
      entityId: notif.entityId,
      tenantId: uid,
      targetStaffIds: [devStaffId],
      requireInteraction: notif.priority === 'urgent',
      silent: dev.prefs?.soundEnabled === false,
      timestamp: Date.now()
    });

    const sendOutcome = await sendWithBoundedRetry(
      () => sendPushNotification(dev.subscription, pushPayload, vapid, {
        TTL: 259200,
        urgency: notif.priority === 'low' ? 'low' : 'high'
      }),
      2,
      retryDelayMs
    );
    maxAttemptsUsed = Math.max(maxAttemptsUsed, sendOutcome.attempts || 1);

    if (sendOutcome.ok) {
      sentCount++;
      deliveredSet.add(deviceId);
      newlySentDeviceIds.push(deviceId);
      if (typeof onCheckpoint === 'function') {
        await onCheckpoint({
          deliveredDeviceIds: Array.from(deliveredSet).slice(0, 100),
          goneDeviceIds: Array.from(goneSet).slice(0, 50)
        });
      }
    } else if (sendOutcome.gone) {
      // 410/404 Gone subscriptions are terminal: tombstone cleanly and exclude from retryable failedDevices
      goneSet.add(deviceId);
      newlyGoneDeviceIds.push(deviceId);
      await tombstonePushDevice({
        firestoreClient,
        uid,
        deviceDoc: dev,
        reason: 'push_410_gone',
        secretEnv,
        requireSecretInProd,
        idToken
      }).catch((err) => {
        console.warn('[Push] Tombstone 410 notice:', err?.message || err);
      });
      if (typeof onCheckpoint === 'function') {
        await onCheckpoint({
          deliveredDeviceIds: Array.from(deliveredSet).slice(0, 100),
          goneDeviceIds: Array.from(goneSet).slice(0, 50)
        });
      }
    } else {
      const statusCode = Number(sendOutcome.statusCode || 0);
      failedDevices.push({
        deviceId,
        deviceLabel: truncateUtf8Bytes(String(dev.deviceLabel || deviceId), 120),
        statusCode,
        error: truncateUtf8Bytes(String(sendOutcome.error?.message || sendOutcome.error || 'Push rejected'), 160)
      });
      skippedCount++;
    }
  }

  return {
    sentCount,
    skippedCount,
    maxAttemptsUsed,
    newlySentDeviceIds,
    deliveredDeviceIds: Array.from(deliveredSet).slice(0, 100),
    goneDeviceIds: Array.from(goneSet).slice(0, 50),
    newlyGoneDeviceIds,
    failedDevices,
    evaluatedRecipients
  };
}

/**
 * Recovers incomplete (`partial`, `failed`, or stale `processing`) pushOutbox items for a tenant
 * while strictly preserving `deliveredDeviceIds`. Used by `/api/push/recover-outbox` AND the
 * autonomous background scheduler.
 */
export async function runOutboxRecoveryForTenant({
  uid,
  idToken = '',
  firestoreClient,
  getVapidConfig,
  sendPushNotification,
  envSecrets = {},
  requireSecretInProd = false,
  retryDelayMs = 150,
  maxItems = 15,
  nowMs = Date.now(),
  workerId = `wrk_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}) {
  const vapid = getVapidConfig();
  if (!vapid || !vapid.publicKey || !vapid.privateKey) {
    return { ok: false, status: 503, error: 'VAPID config unavailable', recovered: 0, sentCount: 0 };
  }

  const secretEnv = {
    STAFF_SESSION_SECRET: envSecrets.STAFF_SESSION_SECRET || '',
    VAPID_PRIVATE_KEY: envSecrets.VAPID_PRIVATE_KEY || ''
  };

  let outboxList = [];
  try {
    outboxList = await firestoreClient.listCollection(`users/${uid}/pushOutbox`, idToken, {
      where: { field: 'status', op: 'IN', values: ['partial', 'failed', 'processing'] },
      maxDocs: 50,
      pageSize: 50
    });
  } catch (err) {
    if (isUpstreamFirestoreQuotaError(err)) {
      return {
        ok: false,
        status: 429,
        code: 'FIRESTORE_QUOTA_EXCEEDED',
        error: 'تم تجاوز الحصة اليومية لـ Firestore مؤقتاً.',
        recovered: 0,
        sentCount: 0
      };
    }
    throw err;
  }

  const pendingItems = outboxList
    .filter((item) => {
      if (!item || !item.id) return false;
      const st = String(item.status || '');
      if (st === 'completed' || st === 'exhausted') return false;
      const updatedMs = Date.parse(String(item.updatedAt || item.createdAt || ''));
      if (Number.isFinite(updatedMs) && updatedMs < (nowMs - MAX_OUTBOX_RECOVERY_AGE_MS)) {
        return false;
      }
      const leaseUntilMs = Date.parse(String(item.leaseUntil || ''));
      if (st === 'processing' && Number.isFinite(leaseUntilMs) && leaseUntilMs > nowMs) {
        return false;
      }
      if (st === 'partial' || st === 'failed') {
        const nextRetryMs = Date.parse(String(item.nextRetryAt || ''));
        if (Number.isFinite(nextRetryMs) && nextRetryMs > nowMs) {
          return false;
        }
        return true;
      }
      if (st === 'processing') {
        return !Number.isFinite(updatedMs) || (nowMs - updatedMs) >= STALE_PROCESSING_MS;
      }
      return false;
    })
    .slice(0, Math.max(1, Math.min(50, maxItems)));

  if (pendingItems.length === 0) {
    return {
      ok: true,
      status: 200,
      pendingChecked: 0,
      processedCount: 0,
      sentCount: 0,
      recoveredIds: []
    };
  }

  let employees = [];
  let devices = [];
  try {
    [employees, devices] = await Promise.all([
      loadEmployeesCollection(firestoreClient, uid, idToken),
      firestoreClient.listCollection(`users/${uid}/pushDevices`, idToken)
    ]);
  } catch (err) {
    if (isUpstreamFirestoreQuotaError(err)) {
      return {
        ok: false,
        status: 429,
        code: 'FIRESTORE_QUOTA_EXCEEDED',
        error: 'تم تجاوز الحصة اليومية لـ Firestore مؤقتاً.',
        recovered: 0,
        sentCount: 0
      };
    }
    throw err;
  }

  const staffMap = new Map();
  for (const emp of employees) {
    if (emp && emp.id) staffMap.set(String(emp.id), emp);
  }

  let processedCount = 0;
  let totalSentCount = 0;
  const recoveredIds = [];
  const recoveryErrors = [];

  for (const listedItem of pendingItems) {
    const outboxPath = `users/${uid}/pushOutbox/${listedItem.id}`;
    let outboxItem = listedItem;
    let preconditionUpdateTime = '';

    try {
      const metaDoc = await readDocWithOptionalMeta(firestoreClient, outboxPath, idToken);
      if (!metaDoc?.data) continue;
      outboxItem = metaDoc.data;
      preconditionUpdateTime = metaDoc.updateTime || '';
    } catch (readErr) {
      recoveryErrors.push({ outboxId: listedItem.id, stage: 'read', error: String(readErr?.message || 'OUTBOX_READ_FAILED') });
      continue;
    }

    const freshStatus = String(outboxItem.status || '');
    const freshLeaseUntilMs = Date.parse(String(outboxItem.leaseUntil || ''));
    const freshNextRetryMs = Date.parse(String(outboxItem.nextRetryAt || ''));
    if (freshStatus === 'completed' || freshStatus === 'exhausted') continue;
    if ((freshStatus === 'partial' || freshStatus === 'failed') && Number.isFinite(freshNextRetryMs) && freshNextRetryMs > nowMs) {
      continue;
    }
    if (freshStatus === 'processing' && Number.isFinite(freshLeaseUntilMs) && freshLeaseUntilMs > nowMs) {
      continue;
    }

    const maxAttempts = Math.max(1, Number(outboxItem.maxAttempts || MAX_OUTBOX_ATTEMPTS));
    // Acquire optimistic worker lease before executing deliveries
    const leaseUntilIso = new Date(nowMs + STALE_PROCESSING_MS).toISOString();
    const claimedItem = {
      ...outboxItem,
      status: 'processing',
      maxAttempts,
      leaseOwner: String(workerId).slice(0, 128),
      leaseUntil: leaseUntilIso,
      updatedAt: new Date(nowMs).toISOString()
    };

    let currentOutboxUpdateTime = '';
    try {
      const claimRes = await setDocWithOptionalMeta(
        firestoreClient,
        outboxPath,
        claimedItem,
        idToken,
        preconditionUpdateTime ? { updateTime: preconditionUpdateTime } : {}
      );
      currentOutboxUpdateTime = claimRes.updateTime || '';
    } catch (claimErr) {
      if (!isPreconditionConflictError(claimErr)) {
        recoveryErrors.push({ outboxId: listedItem.id, stage: 'claim', error: String(claimErr?.message || 'OUTBOX_CLAIM_FAILED') });
      }
      // Another concurrent worker claimed or updated this outbox record first (409), or claim write failed
      continue;
    }

    const notificationId = sanitizeDocId(claimedItem.notificationId);
    if (!notificationId) {
      try {
        await setDocWithOptionalMeta(
          firestoreClient,
          outboxPath,
          {
            ...claimedItem,
            status: 'exhausted',
            attempts: Number(claimedItem.attempts || 0) + 1,
            maxAttempts,
            nextRetryAt: '',
            lastError: 'INVALID_NOTIFICATION_ID',
            leaseOwner: '',
            leaseUntil: '',
            updatedAt: new Date(nowMs).toISOString()
          },
          idToken,
          currentOutboxUpdateTime ? { updateTime: currentOutboxUpdateTime } : {}
        );
      } catch (invalidSaveErr) {
        recoveryErrors.push({ outboxId: claimedItem.id, stage: 'invalid_notif', error: String(invalidSaveErr?.message || 'OUTBOX_SAVE_FAILED') });
      }
      continue;
    }

    let notif = null;
    try {
      notif = await firestoreClient.getDocument(`users/${uid}/notifications/${notificationId}`, idToken);
    } catch (notifReadErr) {
      const nextAttempts = Number(claimedItem.attempts || 0) + 1;
      const errStatus = nextAttempts >= maxAttempts ? 'exhausted' : 'failed';
      const errRetryAt = errStatus === 'exhausted'
        ? ''
        : new Date(nowMs + computeOutboxBackoffMs(nextAttempts)).toISOString();
      try {
        await setDocWithOptionalMeta(
          firestoreClient,
          outboxPath,
          {
            ...claimedItem,
            status: errStatus,
            attempts: nextAttempts,
            maxAttempts,
            nextRetryAt: errRetryAt,
            lastError: String(notifReadErr?.message || 'NOTIFICATION_READ_ERROR').slice(0, 300),
            leaseOwner: '',
            leaseUntil: '',
            updatedAt: new Date(nowMs).toISOString()
          },
          idToken,
          currentOutboxUpdateTime ? { updateTime: currentOutboxUpdateTime } : {}
        );
      } catch (_) {}
      recoveryErrors.push({ outboxId: claimedItem.id, stage: 'read_notification', error: String(notifReadErr?.message || 'NOTIFICATION_READ_ERROR') });
      continue;
    }

    if (!notif) {
      const nextAttempts = Number(claimedItem.attempts || 0) + 1;
      const missingStatus = nextAttempts >= maxAttempts ? 'exhausted' : 'failed';
      const missingRetryAt = missingStatus === 'exhausted'
        ? ''
        : new Date(nowMs + computeOutboxBackoffMs(nextAttempts)).toISOString();
      try {
        await setDocWithOptionalMeta(
          firestoreClient,
          outboxPath,
          {
            ...claimedItem,
            status: missingStatus,
            attempts: nextAttempts,
            maxAttempts,
            nextRetryAt: missingRetryAt,
            lastError: 'NOTIFICATION_DOC_MISSING',
            leaseOwner: '',
            leaseUntil: '',
            updatedAt: new Date(nowMs).toISOString()
          },
          idToken,
          currentOutboxUpdateTime ? { updateTime: currentOutboxUpdateTime } : {}
        );
      } catch (missingSaveErr) {
        recoveryErrors.push({ outboxId: claimedItem.id, stage: 'missing_notification_save', error: String(missingSaveErr?.message || 'OUTBOX_SAVE_FAILED') });
      }
      continue;
    }

    let delivery;
    try {
      delivery = await executeOutboxDelivery({
        uid,
        notif,
        devices,
        staffMap,
        vapid,
        firestoreClient,
        sendPushNotification,
        secretEnv,
        requireSecretInProd,
        retryDelayMs,
        idToken,
        previouslyDeliveredDeviceIds: Array.isArray(claimedItem.deliveredDeviceIds) ? claimedItem.deliveredDeviceIds : [],
        previouslyGoneDeviceIds: Array.isArray(claimedItem.goneDeviceIds) ? claimedItem.goneDeviceIds : [],
        onCheckpoint: async ({ deliveredDeviceIds: dIds, goneDeviceIds: gIds }) => {
          const ckRes = await setDocWithOptionalMeta(
            firestoreClient,
            outboxPath,
            {
              ...claimedItem,
              deliveredDeviceIds: dIds,
              goneDeviceIds: gIds,
              sentCount: dIds.length,
              leaseUntil: new Date(Math.max(nowMs, Date.now()) + STALE_PROCESSING_MS).toISOString(),
              updatedAt: new Date().toISOString()
            },
            idToken,
            currentOutboxUpdateTime ? { updateTime: currentOutboxUpdateTime } : {}
          );
          currentOutboxUpdateTime = ckRes.updateTime || '';
        }
      });
    } catch (deliveryErr) {
      if (!isPreconditionConflictError(deliveryErr)) {
        recoveryErrors.push({ outboxId: claimedItem.id, stage: 'checkpoint', error: String(deliveryErr?.message || 'OUTBOX_CHECKPOINT_FAILED') });
      }
      continue;
    }

    const nextAttempts = Number(claimedItem.attempts || 0) + 1;
    const lastError = delivery.failedDevices.length > 0
      ? delivery.failedDevices.map((f) => `${f.deviceId}:${f.statusCode || 0}:${f.error}`).join(' | ').slice(0, 300)
      : '';
    let nextStatus = 'completed';
    let nextRetryAt = '';
    if (delivery.failedDevices.length > 0) {
      if (nextAttempts >= maxAttempts) {
        nextStatus = 'exhausted';
      } else {
        nextStatus = delivery.deliveredDeviceIds.length > 0 ? 'partial' : 'failed';
        nextRetryAt = new Date(nowMs + computeOutboxBackoffMs(nextAttempts)).toISOString();
      }
    }

    try {
      await setDocWithOptionalMeta(
        firestoreClient,
        outboxPath,
        {
          id: claimedItem.id,
          uid: String(uid),
          notificationId: notif.id,
          idempotencyKey: claimedItem.idempotencyKey || notif.idempotencyKey,
          type: claimedItem.type || notif.type,
          category: claimedItem.category || notif.category,
          actorStaffId: claimedItem.actorStaffId || notif.actorStaffId,
          status: nextStatus,
          attempts: nextAttempts,
          maxAttempts,
          sentCount: delivery.deliveredDeviceIds.length,
          skippedCount: delivery.skippedCount,
          failedCount: delivery.failedDevices.length,
          deliveredDeviceIds: delivery.deliveredDeviceIds,
          goneDeviceIds: delivery.goneDeviceIds,
          leaseOwner: '',
          leaseUntil: '',
          nextRetryAt,
          lastError,
          createdAt: String(claimedItem.createdAt || new Date().toISOString()).slice(0, 40),
          updatedAt: new Date().toISOString()
        },
        idToken,
        currentOutboxUpdateTime ? { updateTime: currentOutboxUpdateTime } : {}
      );
      processedCount++;
      totalSentCount += delivery.sentCount;
      if (delivery.sentCount > 0 || delivery.failedDevices.length === 0) {
        recoveredIds.push(claimedItem.id);
      }
    } catch (finalSaveErr) {
      if (!isPreconditionConflictError(finalSaveErr)) {
        recoveryErrors.push({ outboxId: claimedItem.id, stage: 'finalize', error: String(finalSaveErr?.message || 'FINAL_OUTBOX_SAVE_FAILED') });
      }
    }
  }

  const hasErrors = recoveryErrors.length > 0;
  return {
    ok: !hasErrors,
    status: hasErrors ? 502 : 200,
    pendingChecked: pendingItems.length,
    processedCount,
    sentCount: totalSentCount,
    recoveredIds,
    ...(hasErrors ? { failedRecoveries: recoveryErrors } : {})
  };
}

/**
 * Executes a validated `/api/push/{route}` request cleanly for Node or Cloudflare Edge.
 */
export async function handlePushApiRequest({
  route,
  method,
  headers,
  body = {},
  clientIp = 'unknown',
  getVapidConfig,
  verifyIdToken,
  firestoreClient,
  sendPushNotification,
  envSecrets = {},
  requireSecretInProd = false,
  retryDelayMs = 200
}) {
  const cleanRoute = String(route || '').trim().replace(/^\/+/, '');
  const getHeader = (name) => {
    if (!headers) return '';
    if (typeof headers.get === 'function') return String(headers.get(name) || '');
    const lower = name.toLowerCase();
    for (const [k, v] of Object.entries(headers)) {
      if (String(k).toLowerCase() === lower) return String(v || '');
    }
    return '';
  };

  // 1. Public VAPID Key endpoint (safe public key only)
  if (cleanRoute === 'vapid-public-key') {
    if (method !== 'GET') return { status: 405, body: { error: 'Method Not Allowed' } };
    const vapid = getVapidConfig();
    if (!vapid || !vapid.publicKey || !vapid.privateKey) {
      return {
        status: 503,
        body: {
          error: 'مفاتيح الإشعارات (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY) غير مضافة في إعدادات الخادم أو Cloudflare Pages.'
        }
      };
    }
    return {
      status: 200,
      body: { publicKey: vapid.publicKey, configuredFromEnv: Boolean(vapid.configuredFromEnv) }
    };
  }

  // Allowed GET endpoints vs POST endpoints
  const isGetEndpoint = cleanRoute === 'notifications' || cleanRoute === 'devices';
  if (isGetEndpoint) {
    if (method !== 'GET') return { status: 405, body: { error: 'Method Not Allowed' } };
  } else if (method !== 'POST') {
    return { status: 405, body: { error: 'Method Not Allowed' } };
  }

  // 2. Authenticate Firebase Auth ID Token (supports X-Firebase-Auth for proxy-safe transport and Authorization: Bearer)
  const firebaseAuthHeader = getHeader('x-firebase-auth');
  const authHeader = getHeader('authorization');
  let idToken = '';
  if (firebaseAuthHeader) {
    idToken = firebaseAuthHeader.startsWith('Bearer ')
      ? firebaseAuthHeader.slice(7).trim()
      : firebaseAuthHeader.trim();
  } else if (authHeader.startsWith('Bearer ')) {
    idToken = authHeader.slice(7).trim();
  }
  if (!idToken) {
    return { status: 401, body: { error: 'Missing Bearer Firebase ID token' } };
  }
  let authUser;
  try {
    authUser = await verifyIdToken(idToken);
  } catch (err) {
    return { status: 401, body: { error: err?.message || 'Invalid Firebase ID token' } };
  }
  const uid = String(authUser.uid || '').trim();
  if (!uid) {
    return { status: 401, body: { error: 'Invalid Firebase user identity' } };
  }

  // 3. Per-tenant + route rate limiting
  const rateMax = cleanRoute === 'staff-session' ? 20 : (cleanRoute === 'dispatch' ? 120 : 80);
  const rateCheck = checkRateLimit(`${cleanRoute}:${uid}:${clientIp}`, rateMax, 60_000);
  if (!rateCheck.allowed) {
    return {
      status: 429,
      headers: { 'Retry-After': String(rateCheck.retryAfterSec) },
      body: { error: 'تم تجاوز حد الطلبات المؤقت. يرجى الانتظار بضع ثوانٍ.' }
    };
  }

  const secretEnv = {
    STAFF_SESSION_SECRET: envSecrets.STAFF_SESSION_SECRET || '',
    VAPID_PRIVATE_KEY: envSecrets.VAPID_PRIVATE_KEY || ''
  };

  // Optional scheduled cron bypass ONLY for recover-outbox when CRON_SECRET header matches
  if (cleanRoute === 'recover-outbox') {
    const cronHeader = getHeader('x-cron-key');
    const configuredCron = String(envSecrets.CRON_SECRET || '').trim();
    if (configuredCron && configuredCron.length >= 16 && cronHeader && constantTimeCompare(cronHeader, configuredCron)) {
      const recovery = await runOutboxRecoveryForTenant({
        uid,
        idToken,
        firestoreClient,
        getVapidConfig,
        sendPushNotification,
        envSecrets,
        requireSecretInProd,
        retryDelayMs
      });
      return { status: recovery.status || 200, body: recovery };
    }
  }

  // 4. Staff Session Issuance & Privileged Switch Endpoint
  if (cleanRoute === 'staff-session') {
    const action = String(body?.action || 'login').trim();

    if (action === 'switch') {
      const callerToken = getHeader('x-staff-session');
      let callerClaims;
      try {
        callerClaims = await verifyStaffSessionToken(callerToken, uid, secretEnv, { requireSecretInProd });
      } catch (err) {
        return { status: 401, body: { error: err?.message || 'جلسة المسؤول العام مطلوبة لتبديل الحساب.' } };
      }

      let callerDoc = null;
      try {
        callerDoc = await loadSingleEmployeeOrFallback({
          firestoreClient,
          uid,
          staffIdOrUsername: callerClaims.staffId,
          idToken,
          allowCollectionFallback: false
        });
      } catch (err) {
        return handleEmployeesLookupError(err, 'staff-session', 'تعذر التحقق من سجل الموظفين في Firestore.');
      }

      if (!callerDoc || callerDoc.status === 'معطل' || callerDoc.status === 'inactive') {
        return { status: 403, body: { error: 'حساب المسؤول غير صالح أو معطل.' } };
      }
      const callerTokenSv = Number.isFinite(Number(callerClaims.sv)) ? Math.max(0, Math.floor(Number(callerClaims.sv))) : 0;
      const callerDocSv = Number.isFinite(Number(callerDoc.sessionVersion)) ? Math.max(0, Math.floor(Number(callerDoc.sessionVersion))) : 0;
      if (callerTokenSv !== callerDocSv) {
        return {
          status: 401,
          body: {
            error: 'تم إلغاء صلاحية الجلسة الحالية. يرجى إعادة تسجيل الدخول.',
            code: 'SESSION_REVOKED'
          }
        };
      }
      if (!isGerantStaff(callerDoc) && !staffHasPermission(callerDoc, 'account.manage_sessions')) {
        return { status: 403, body: { error: 'غير مصرح لك بتبديل حسابات الموظفين مباشرة.' } };
      }

      const targetId = String(body?.targetStaffId || body?.staffId || '').trim().slice(0, 128);
      let targetDoc = null;
      if (targetId === String(callerDoc.id)) {
        targetDoc = callerDoc;
      } else {
        try {
          targetDoc = await loadSingleEmployeeOrFallback({
            firestoreClient,
            uid,
            staffIdOrUsername: targetId,
            idToken,
            allowCollectionFallback: true
          });
        } catch (err) {
          return handleEmployeesLookupError(err, 'staff-session', 'تعذر التحقق من سجل الموظفين في Firestore.');
        }
      }
      if (!targetDoc) {
        return { status: 404, body: { error: 'الموظف المطلوب غير موجود في السحابة.' } };
      }
      if (targetDoc.status === 'معطل' || targetDoc.status === 'inactive') {
        return { status: 403, body: { error: 'لا يمكن التبديل إلى حساب معطل.' } };
      }

      try {
        const token = await signStaffSessionToken({
          uid,
          staffId: targetDoc.id,
          role: targetDoc.role || 'employee',
          sessionVersion: Number(targetDoc.sessionVersion || 0)
        }, secretEnv, { requireSecretInProd });
        return {
          status: 200,
          body: {
            ok: true,
            staffSessionToken: token,
            staff: sanitizeStaffForPublicResponse(targetDoc)
          }
        };
      } catch (err) {
        return { status: err?.status || 503, body: { error: err?.message || 'Session signing error' } };
      }
    }

    if (action === 'revoke') {
      const callerToken = getHeader('x-staff-session');
      let callerClaims;
      try {
        callerClaims = await verifyStaffSessionToken(callerToken, uid, secretEnv, { requireSecretInProd });
      } catch (err) {
        return { status: 401, body: { error: err?.message || 'جلسة الموظف مطلوبة لإلغاء الصلاحية.' } };
      }

      let callerDoc = null;
      try {
        callerDoc = await loadSingleEmployeeOrFallback({
          firestoreClient,
          uid,
          staffIdOrUsername: callerClaims.staffId,
          idToken,
          allowCollectionFallback: false
        });
      } catch (err) {
        return handleEmployeesLookupError(err, 'staff-session', 'تعذر التحقق من سجل الموظفين في Firestore.');
      }

      if (!callerDoc || callerDoc.status === 'معطل' || callerDoc.status === 'inactive') {
        return { status: 403, body: { error: 'حساب الموظف غير صالح أو معطل.' } };
      }
      const callerTokenSv = Number.isFinite(Number(callerClaims.sv)) ? Math.max(0, Math.floor(Number(callerClaims.sv))) : 0;
      const callerDocSv = Number.isFinite(Number(callerDoc.sessionVersion)) ? Math.max(0, Math.floor(Number(callerDoc.sessionVersion))) : 0;
      if (callerTokenSv !== callerDocSv) {
        return {
          status: 401,
          body: {
            error: 'تم إلغاء صلاحية الجلسة الحالية بالفعل.',
            code: 'SESSION_REVOKED'
          }
        };
      }

      const requestedTargetId = String(body?.targetStaffId || body?.staffId || callerDoc.id).trim().slice(0, 128);
      let targetDoc = null;
      if (requestedTargetId === String(callerDoc.id)) {
        targetDoc = callerDoc;
      } else {
        try {
          targetDoc = await loadSingleEmployeeOrFallback({
            firestoreClient,
            uid,
            staffIdOrUsername: requestedTargetId,
            idToken,
            allowCollectionFallback: true
          });
        } catch (err) {
          return handleEmployeesLookupError(err, 'staff-session', 'تعذر التحقق من سجل الموظفين في Firestore.');
        }
      }
      if (!targetDoc) {
        return { status: 404, body: { error: 'الموظف المطلوب غير موجود في السحابة.' } };
      }

      const isSelf = String(targetDoc.id) === String(callerDoc.id);
      const canRevokeOther =
        isGerantStaff(callerDoc) ||
        staffHasPermission(callerDoc, 'account.manage_sessions') ||
        staffHasPermission(callerDoc, 'users.disable') ||
        staffHasPermission(callerDoc, 'permissions.revoke');
      if (!isSelf && !canRevokeOther) {
        return { status: 403, body: { error: 'غير مصرح لك بإلغاء جلسات موظف آخر.' } };
      }

      const nextVersion = Math.max(0, Math.floor(Number(targetDoc.sessionVersion || 0))) + 1;
      try {
        await firestoreClient.setDocument(
          `users/${uid}/employees/${targetDoc.id}`,
          {
            ...targetDoc,
            sessionVersion: nextVersion,
            updatedAt: new Date().toISOString()
          },
          idToken
        );
        return {
          status: 200,
          body: {
            ok: true,
            revokedStaffId: String(targetDoc.id),
            sessionVersion: nextVersion
          }
        };
      } catch (err) {
        if (isUpstreamFirestoreQuotaError(err)) return quotaExceededApiResponse(err);
        return { status: 502, body: { error: err?.message || 'تعذر تحديث إصدار الجلسة في Firestore.' } };
      }
    }

    if (action === 'login') {
      const requestedStaffId = String(body?.staffId || '').trim().slice(0, 128);
      const password = typeof body?.password === 'string' ? body.password : '';
      if (!requestedStaffId || !password.trim()) {
        return { status: 400, body: { error: 'معرف الموظف وكلمة المرور مطلوبان.' } };
      }

      let targetDoc = null;
      try {
        targetDoc = await loadSingleEmployeeOrFallback({
          firestoreClient,
          uid,
          staffIdOrUsername: requestedStaffId,
          idToken,
          allowCollectionFallback: true
        });
      } catch (err) {
        return handleEmployeesLookupError(err, 'staff-session', 'تعذر التحقق من سجل الموظفين في Firestore.');
      }

      if (!targetDoc) {
        return { status: 404, body: { error: 'الموظف غير موجود في هذا الحساب.' } };
      }
      if (targetDoc.status === 'معطل' || targetDoc.status === 'inactive') {
        return { status: 403, body: { error: 'هذا الحساب معطل حالياً من طرف المسؤول العام.' } };
      }

      const pwCheck = await verifyStaffPasswordAgainstDoc(targetDoc, password);
      if (!pwCheck.valid) {
        return { status: 401, body: { error: 'كلمة المرور غير صحيحة.' } };
      }

      if (pwCheck.needsUpgrade) {
        try {
          const { hash, salt } = await hashStaffPasswordEdge(password);
          const upgraded = { ...targetDoc, passwordHash: hash, passwordSalt: salt, updatedAt: new Date().toISOString() };
          delete upgraded.password;
          delete upgraded.pwd;
          await firestoreClient.setDocument(`users/${uid}/employees/${targetDoc.id}`, upgraded, idToken);
        } catch (_) {}
      }

      try {
        const token = await signStaffSessionToken({
          uid,
          staffId: targetDoc.id,
          role: targetDoc.role || 'employee',
          sessionVersion: Number(targetDoc.sessionVersion || 0)
        }, secretEnv, { requireSecretInProd });
        return {
          status: 200,
          body: {
            ok: true,
            staffSessionToken: token,
            staff: sanitizeStaffForPublicResponse(targetDoc)
          }
        };
      } catch (err) {
        return { status: err?.status || 503, body: { error: err?.message || 'Session signing error' } };
      }
    }

    if (action === 'resume') {
      const callerToken = getHeader('x-staff-session') || String(body?.staffSessionToken || '').trim();
      let staffClaims;
      try {
        staffClaims = await verifyStaffSessionToken(callerToken, uid, secretEnv, { requireSecretInProd });
      } catch (err) {
        return {
          status: 401,
          body: {
            error: err?.message || 'انتهت صلاحية جلسة الموظف. يرجى إعادة تسجيل الدخول.',
            code: 'SESSION_REVOKED'
          }
        };
      }

      let targetDoc = null;
      try {
        targetDoc = await loadSingleEmployeeOrFallback({
          firestoreClient,
          uid,
          staffIdOrUsername: staffClaims.staffId,
          idToken,
          allowCollectionFallback: false
        });
      } catch (err) {
        return handleEmployeesLookupError(err, 'staff-session', 'تعذر التحقق من سجل الموظفين في Firestore.');
      }

      if (!targetDoc) {
        return {
          status: 404,
          body: {
            error: 'حساب الموظف غير موجود في المنصة.',
            code: 'SESSION_REVOKED'
          }
        };
      }
      if (targetDoc.status === 'معطل' || targetDoc.status === 'inactive') {
        return {
          status: 403,
          body: {
            error: 'هذا الحساب معطل حالياً من طرف المسؤول العام.',
            code: 'STAFF_DISABLED'
          }
        };
      }

      const tokenSv = Number.isFinite(Number(staffClaims.sv)) ? Math.max(0, Math.floor(Number(staffClaims.sv))) : 0;
      const docSv = Number.isFinite(Number(targetDoc.sessionVersion)) ? Math.max(0, Math.floor(Number(targetDoc.sessionVersion))) : 0;
      if (tokenSv !== docSv) {
        return {
          status: 401,
          body: {
            error: 'تم إلغاء صلاحية الجلسة بسبب تغيير كلمة المرور أو حالة الحساب. يرجى إعادة تسجيل الدخول.',
            code: 'SESSION_REVOKED'
          }
        };
      }

      try {
        const refreshedToken = await signStaffSessionToken({
          uid,
          staffId: targetDoc.id,
          role: targetDoc.role || 'employee',
          sessionVersion: docSv
        }, secretEnv, { requireSecretInProd });
        return {
          status: 200,
          body: {
            ok: true,
            resumed: true,
            staffSessionToken: refreshedToken,
            staff: sanitizeStaffForPublicResponse(targetDoc)
          }
        };
      } catch (err) {
        return { status: err?.status || 503, body: { error: err?.message || 'Session signing error' } };
      }
    }

    return { status: 400, body: { error: 'Unsupported staff-session action' } };
  }

  // 5. ALL protected push routes MUST verify signed `X-Staff-Session` + active Firestore employee
  const staffToken = getHeader('x-staff-session');
  let staffClaims;
  try {
    staffClaims = await verifyStaffSessionToken(staffToken, uid, secretEnv, { requireSecretInProd });
  } catch (err) {
    return { status: 401, body: { error: err?.message || 'جلسة الموظف مفقودة أو غير صالحة (X-Staff-Session).' } };
  }

  const needsFullStaffMap = cleanRoute === 'dispatch';
  const staffMap = new Map();
  let callerStaff = null;
  try {
    if (needsFullStaffMap) {
      const employees = await loadEmployeesCollection(firestoreClient, uid, idToken);
      for (const emp of employees) {
        if (emp && emp.id) staffMap.set(String(emp.id), emp);
      }
      callerStaff = staffMap.get(String(staffClaims.staffId)) || null;
    } else {
      callerStaff = await loadSingleEmployeeOrFallback({
        firestoreClient,
        uid,
        staffIdOrUsername: staffClaims.staffId,
        idToken,
        allowCollectionFallback: false
      });
      if (callerStaff && callerStaff.id) {
        staffMap.set(String(callerStaff.id), callerStaff);
      }
    }
  } catch (err) {
    return handleEmployeesLookupError(err, `route=${cleanRoute}`, 'تعذر قراءة صلاحيات الموظفين الموثوقة من Firestore.');
  }

  if (!callerStaff) {
    return { status: 403, body: { error: 'تم حذف حساب الموظف من المنصة (غير مصرح به).' } };
  }
  if (callerStaff.status === 'معطل' || callerStaff.status === 'inactive') {
    return { status: 403, body: { error: 'هذا الحساب معطل حالياً ولا يملك صلاحية الوصول للإشعارات.' } };
  }

  const tokenSessionVersion = Number.isFinite(Number(staffClaims.sv)) ? Math.max(0, Math.floor(Number(staffClaims.sv))) : 0;
  const docSessionVersion = Number.isFinite(Number(callerStaff.sessionVersion)) ? Math.max(0, Math.floor(Number(callerStaff.sessionVersion))) : 0;
  if (tokenSessionVersion !== docSessionVersion) {
    return {
      status: 401,
      body: {
        error: 'تم إلغاء صلاحية جلسة الموظف بسبب تحديث بيانات الحساب أو الصلاحيات. يرجى إعادة تسجيل الدخول.',
        code: 'SESSION_REVOKED'
      }
    };
  }

  const callerIsGerant = isGerantStaff(callerStaff);

  // 6. Authoritative policy refresh check
  if (cleanRoute === 'sync-policies') {
    return {
      status: 200,
      body: {
        ok: true,
        syncedCount: staffMap.size,
        source: 'firestore'
      }
    };
  }

  // 7. Server-Mediated RBAC Notifications Feed (prevents staff reading colleagues' notifications)
  if (cleanRoute === 'notifications') {
    let rawNotifs = [];
    try {
      rawNotifs = await firestoreClient.listCollection(`users/${uid}/notifications`, idToken, {
        orderByField: 'createdAt',
        direction: 'DESCENDING',
        maxDocs: 100,
        pageSize: 100
      });
    } catch (err) {
      if (isUpstreamFirestoreQuotaError(err)) return quotaExceededApiResponse(err, 'تعذر قراءة الإشعارات: تم تجاوز حصة Firestore مؤقتاً.');
      return { status: 502, body: { error: err?.message || 'تعذر قراءة الإشعارات من Firestore.' } };
    }

    const filtered = filterNotificationsForStaff(rawNotifs, callerStaff, { includeOwnActions: false });
    const sanitized = filtered.slice(0, 80).map((n) => ({
      id: n.id,
      uid: n.uid,
      activityId: n.activityId || '',
      idempotencyKey: n.idempotencyKey,
      type: n.type,
      category: n.category,
      requiredPerm: n.requiredPerm,
      ...(n.secondaryPerm ? { secondaryPerm: n.secondaryPerm } : {}),
      ...(n.sensitivityPerm ? { sensitivityPerm: n.sensitivityPerm } : {}),
      actorStaffId: n.actorStaffId,
      actorName: n.actorName || '',
      targetStaffIds: Array.isArray(n.targetStaffIds) ? n.targetStaffIds : [],
      targetDepartment: n.targetDepartment || '',
      title: n.displayTitle || n.title,
      body: n.displayBody || n.body,
      safeBody: n.safeBody,
      deepLinkView: n.deepLinkView || 'dashboard',
      deepLinkTab: n.deepLinkTab || '',
      clientId: n.clientId ?? null,
      entityId: n.entityId || '',
      priority: n.priority || 'normal',
      readByStaffIds: Array.isArray(n.readByStaffIds) ? n.readByStaffIds : [],
      dismissedByStaffIds: Array.isArray(n.dismissedByStaffIds) ? n.dismissedByStaffIds : [],
      isRead: Boolean(n.isRead),
      createdAt: n.createdAt || ''
    }));

    return {
      status: 200,
      body: { ok: true, notifications: sanitized }
    };
  }

  // 8. Server-Mediated Monotonic Notification State Update (`read` / `dismiss`)
  if (cleanRoute === 'notifications-state') {
    const action = String(body?.action || '').trim();
    if (!['read', 'read-all', 'dismiss'].includes(action)) {
      return { status: 400, body: { error: 'Unsupported notification state action' } };
    }

    const callerId = String(callerStaff.id);
    if (action === 'read-all') {
      let rawNotifs = [];
      try {
        rawNotifs = await firestoreClient.listCollection(`users/${uid}/notifications`, idToken, {
          orderByField: 'createdAt',
          direction: 'DESCENDING',
          maxDocs: 100,
          pageSize: 100
        });
      } catch (err) {
        if (isUpstreamFirestoreQuotaError(err)) return quotaExceededApiResponse(err, 'تعذر قراءة الإشعارات: تم تجاوز حصة Firestore مؤقتاً.');
        return { status: 502, body: { error: err?.message || 'تعذر قراءة الإشعارات.' } };
      }
      const visible = filterNotificationsForStaff(rawNotifs, callerStaff, { includeOwnActions: false });
      const unread = visible.filter((n) => !n.isRead).slice(0, 30);
      for (const n of unread) {
        const nextRead = [...new Set([...(Array.isArray(n.readByStaffIds) ? n.readByStaffIds.map(String) : []), callerId])].slice(0, 50);
        const orig = rawNotifs.find((x) => x && x.id === n.id) || n;
        await firestoreClient.setDocument(`users/${uid}/notifications/${n.id}`, {
          ...orig,
          readByStaffIds: nextRead
        }, idToken).catch(() => {});
      }
      return { status: 200, body: { ok: true, updatedCount: unread.length } };
    }

    const notificationId = sanitizeDocId(body?.notificationId);
    if (!notificationId) {
      return { status: 400, body: { error: 'Valid notificationId is required' } };
    }

    let targetNotif = null;
    try {
      targetNotif = await firestoreClient.getDocument(`users/${uid}/notifications/${notificationId}`, idToken);
    } catch (err) {
      if (isUpstreamFirestoreQuotaError(err)) return quotaExceededApiResponse(err, 'تعذر قراءة الإشعار: تم تجاوز حصة Firestore مؤقتاً.');
      return { status: 502, body: { error: err?.message || 'تعذر قراءة الإشعار من Firestore.' } };
    }
    if (!targetNotif) {
      return { status: 404, body: { error: 'الإشعار المطلوب غير موجود.' } };
    }

    const evalRes = evaluateStaffNotificationEligibility(callerStaff, targetNotif, null, {
      ignorePreferences: true,
      allowSelf: false,
      forLockScreen: false
    });
    if (!evalRes.eligible) {
      return { status: 403, body: { error: 'غير مصرح لك بتعديل حالة هذا الإشعار.' } };
    }

    const field = action === 'dismiss' ? 'dismissedByStaffIds' : 'readByStaffIds';
    const existingArr = Array.isArray(targetNotif[field]) ? targetNotif[field].map(String) : [];
    const nextArr = existingArr.includes(callerId)
      ? existingArr
      : [...existingArr, callerId].slice(0, 50);

    try {
      await firestoreClient.setDocument(`users/${uid}/notifications/${notificationId}`, {
        ...targetNotif,
        [field]: nextArr
      }, idToken);
    } catch (err) {
      if (isUpstreamFirestoreQuotaError(err)) return quotaExceededApiResponse(err, 'تعذر تحديث الإشعار: تم تجاوز حصة Firestore مؤقتاً.');
      return { status: 502, body: { error: err?.message || 'تعذر تحديث حالة الإشعار في Firestore.' } };
    }

    return { status: 200, body: { ok: true, notificationId, [field]: nextArr } };
  }

  // 9. Server-Mediated Scoped Devices Feed (never exposes crypto keys or colleague devices to non-Gérant)
  if (cleanRoute === 'devices') {
    let rawDevices = [];
    try {
      rawDevices = await firestoreClient.listCollection(`users/${uid}/pushDevices`, idToken);
    } catch (err) {
      if (isUpstreamFirestoreQuotaError(err)) return quotaExceededApiResponse(err, 'تعذر قراءة الأجهزة: تم تجاوز حصة Firestore مؤقتاً.');
      return { status: 502, body: { error: err?.message || 'تعذر قراءة الأجهزة المسجلة.' } };
    }

    const canManageAll = callerIsGerant || staffHasPermission(callerStaff, 'account.manage_sessions');
    const visibleDevices = rawDevices.filter((d) => {
      if (!d || d.removed === true) return false;
      if (canManageAll) return true;
      return String(d.staffId || '') === String(callerStaff.id);
    });
    const scoped = await Promise.all(visibleDevices.map(async (d) => {
      const subEndpoint = String(d.endpoint || d.subscription?.endpoint || '').trim();
      const hasSub = isValidPushSubscription(d.subscription);
      const attested = await verifyDeviceAttestation(d, uid, secretEnv, { requireSecretInProd });
      const endpointHash = subEndpoint ? (await sha256HexUtf8(subEndpoint)).slice(0, 16) : '';
      const registrationHealthy = Boolean(
        d.removed !== true &&
        d.active === true &&
        String(d.staffId || '').trim() &&
        hasSub &&
        attested
      );
      return {
        id: d.id,
        uid: d.uid,
        staffId: String(d.staffId || ''),
        staffName: String(d.staffName || ''),
        active: Boolean(d.active),
        platform: String(d.platform || 'web'),
        deviceLabel: String(d.deviceLabel || d.id || ''),
        permissionState: String(d.permissionState || 'default'),
        prefs: sanitizePrefsMap(d.prefs || {}),
        prefsUpdatedAt: Number(d.prefsUpdatedAt || 0),
        hasSubscription: Boolean(d.subscription && d.subscription.endpoint),
        endpointHash,
        isAttested: Boolean(attested),
        registrationHealthy,
        createdAt: String(d.createdAt || ''),
        updatedAt: String(d.updatedAt || '')
      };
    }));

    return {
      status: 200,
      body: { ok: true, devices: scoped }
    };
  }

  // 10. Device registration (authoritatively signed & persisted in Cloud Firestore)
  if (cleanRoute === 'register') {
    const deviceId = sanitizeDocId(body?.deviceId);
    if (!deviceId) {
      return { status: 400, body: { error: 'Valid deviceId is required' } };
    }

    const requestedStaffId = String(body?.staffId || callerStaff.id).trim().slice(0, 128);
    if (requestedStaffId !== String(callerStaff.id) && !callerIsGerant) {
      return { status: 403, body: { error: 'لا يمكنك ربط جهاز بحساب موظف آخر.' } };
    }

    let targetStaff = callerStaff;
    if (requestedStaffId !== String(callerStaff.id)) {
      try {
        targetStaff = (await loadSingleEmployeeOrFallback({
          firestoreClient,
          uid,
          staffIdOrUsername: requestedStaffId,
          idToken,
          allowCollectionFallback: true
        })) || callerStaff;
      } catch (err) {
        if (isUpstreamFirestoreQuotaError(err)) return quotaExceededApiResponse(err);
      }
    }
    if (targetStaff.status === 'معطل' || targetStaff.status === 'inactive') {
      return { status: 403, body: { error: 'لا يمكن ربط جهاز بموظف معطل.' } };
    }

    const devicePath = `users/${uid}/pushDevices/${deviceId}`;
    let existing = null;
    let existingUpdateTime = '';
    try {
      const existingMeta = await readDocWithOptionalMeta(firestoreClient, devicePath, idToken);
      existing = existingMeta?.data || null;
      existingUpdateTime = existingMeta?.updateTime || '';
    } catch (readErr) {
      if (isUpstreamFirestoreQuotaError(readErr)) return quotaExceededApiResponse(readErr);
      return { status: 502, body: { error: readErr?.message || 'Failed reading device record' } };
    }

    const validSub = isValidPushSubscription(body?.subscription)
      ? {
          endpoint: String(body.subscription.endpoint).slice(0, 1000),
          keys: {
            p256dh: String(body.subscription.keys.p256dh).slice(0, 300),
            auth: String(body.subscription.keys.auth).slice(0, 200)
          }
        }
      : (isValidPushSubscription(existing?.subscription) ? existing.subscription : null);

    const nowIso = new Date().toISOString();
    const rawPrefsTs = body?.prefsUpdatedAt;
    const parsedPrefsTs = typeof rawPrefsTs === 'number'
      ? rawPrefsTs
      : (typeof rawPrefsTs === 'string' && rawPrefsTs.trim()
          ? (Number.isFinite(Number(rawPrefsTs)) ? Number(rawPrefsTs) : Date.parse(rawPrefsTs))
          : 0);
    const hasExplicitPrefsTs = Boolean(
      body?.prefs &&
      typeof body.prefs === 'object' &&
      Number.isFinite(parsedPrefsTs) &&
      parsedPrefsTs > 0
    );
    const existingPrefsUpdatedAt = Number(existing?.prefsUpdatedAt || 0);
    const buildStalePrefsResponse = (latestDoc) => {
      const { subscription: _sub, deviceAttestation: _att, ...sanitizedExisting } = latestDoc || {};
      return {
        status: 409,
        body: {
          error: 'تم تحديث إعدادات هذا الجهاز من جلسة أحدث.',
          code: 'STALE_PREFERENCES',
          device: {
            ...sanitizedExisting,
            hasSubscription: Boolean(latestDoc?.subscription?.endpoint)
          }
        }
      };
    };

    if (hasExplicitPrefsTs && existingPrefsUpdatedAt > 0 && parsedPrefsTs <= existingPrefsUpdatedAt) {
      return buildStalePrefsResponse(existing);
    }

    const prefs = body?.prefs && typeof body.prefs === 'object'
      ? sanitizePrefsMap(body.prefs)
      : sanitizePrefsMap(existing?.prefs || {});
    const nextPrefsUpdatedAt = hasExplicitPrefsTs
      ? parsedPrefsTs
      : (body?.prefs && typeof body.prefs === 'object'
          ? Math.max(Date.now(), existingPrefsUpdatedAt + 1)
          : existingPrefsUpdatedAt);
    const isActive = body?.active !== false && Boolean(validSub);
    const endpoint = validSub ? validSub.endpoint : '';
    const permissionState = ['granted', 'denied', 'default', 'unsupported'].includes(body?.permissionState)
      ? body.permissionState
      : (existing?.permissionState || (validSub ? 'granted' : 'default'));

    const deviceAttestation = await signDeviceAttestation({
      uid,
      deviceId,
      staffId: String(targetStaff.id),
      active: isActive,
      removed: false,
      endpoint
    }, secretEnv, { requireSecretInProd });

    const deviceRecord = {
      id: deviceId,
      uid,
      staffId: String(targetStaff.id),
      staffName: String(targetStaff.fullName || targetStaff.name || '').slice(0, 100),
      active: isActive,
      removed: false,
      platform: String(body?.platform || existing?.platform || 'web').slice(0, 40) || 'web',
      deviceLabel: String(body?.deviceLabel || existing?.deviceLabel || '').slice(0, 120),
      permissionState,
      endpoint,
      subscription: validSub,
      prefs,
      ...(nextPrefsUpdatedAt > 0 ? { prefsUpdatedAt: nextPrefsUpdatedAt } : {}),
      deviceAttestation,
      createdAt: String(existing?.createdAt || nowIso).slice(0, 40),
      updatedAt: nowIso
    };

    try {
      await setDocWithOptionalMeta(
        firestoreClient,
        devicePath,
        deviceRecord,
        idToken,
        hasExplicitPrefsTs && existingUpdateTime ? { updateTime: existingUpdateTime } : {}
      );
    } catch (err) {
      if (hasExplicitPrefsTs && isPreconditionConflictError(err)) {
        const latest = await firestoreClient.getDocument(devicePath, idToken).catch(() => existing);
        return buildStalePrefsResponse(latest || existing);
      }
      if (isUpstreamFirestoreQuotaError(err)) return quotaExceededApiResponse(err);
      return { status: 502, body: { error: err?.message || 'Failed saving device to Firestore' } };
    }

    let syncedPeerDevicesCount = 0;
    const failedPeerDeviceIds = [];
    let peerListFailed = false;
    if (body?.syncAllStaffDevices === true && body?.prefs && typeof body.prefs === 'object') {
      const STAFF_SYNCED_PREF_KEYS = [
        'credits', 'clients', 'tasks', 'issues', 'programs',
        'requirements', 'contacts', 'admin', 'muteSensitiveOnLockScreen'
      ];
      try {
        const allDevices = await firestoreClient.listCollection(`users/${uid}/pushDevices`, idToken);
        for (const listedPeer of allDevices) {
          const peerId = sanitizeDocId(listedPeer?.id || listedPeer?.deviceId);
          if (!listedPeer || !peerId || peerId === deviceId || listedPeer.removed === true) continue;
          if (String(listedPeer.staffId || '') !== String(targetStaff.id)) continue;

          const peerPath = `users/${uid}/pushDevices/${peerId}`;
          let peer = listedPeer;
          let peerUpdateTime = '';
          try {
            const peerMeta = await readDocWithOptionalMeta(firestoreClient, peerPath, idToken);
            if (!peerMeta?.data || peerMeta.data.removed === true) continue;
            peer = peerMeta.data;
            peerUpdateTime = peerMeta.updateTime || '';
          } catch (_) {
            failedPeerDeviceIds.push(peerId);
            continue;
          }

          if (String(peer.staffId || '') !== String(targetStaff.id)) continue;
          if (nextPrefsUpdatedAt > 0 && Number(peer.prefsUpdatedAt || 0) >= nextPrefsUpdatedAt) continue;

          const nextPeerPrefs = sanitizePrefsMap(peer.prefs || {});
          for (const key of STAFF_SYNCED_PREF_KEYS) {
            if (key in prefs) {
              nextPeerPrefs[key] = Boolean(prefs[key]);
            }
          }
          try {
            await setDocWithOptionalMeta(
              firestoreClient,
              peerPath,
              {
                ...peer,
                id: peerId,
                uid,
                prefs: nextPeerPrefs,
                ...(nextPrefsUpdatedAt > 0 ? { prefsUpdatedAt: nextPrefsUpdatedAt } : {}),
                updatedAt: nowIso
              },
              idToken,
              peerUpdateTime ? { updateTime: peerUpdateTime } : {}
            );
            syncedPeerDevicesCount++;
          } catch {
            failedPeerDeviceIds.push(peerId);
          }
        }
      } catch {
        peerListFailed = true;
      }
    }

    return {
      status: 200,
      body: {
        ok: true,
        deviceId,
        staffId: deviceRecord.staffId,
        hasSubscription: Boolean(validSub),
        prefsUpdatedAt: nextPrefsUpdatedAt || 0,
        syncedPeerDevicesCount,
        failedPeerDeviceIds,
        partialPeerSync: peerListFailed || failedPeerDeviceIds.length > 0
      }
    };
  }

  // 11. Device unregister / tombstoned removal
  if (cleanRoute === 'unregister') {
    const deviceId = sanitizeDocId(body?.deviceId);
    if (!deviceId) {
      return { status: 400, body: { error: 'Valid deviceId is required' } };
    }

    let existing = null;
    try {
      existing = await firestoreClient.getDocument(`users/${uid}/pushDevices/${deviceId}`, idToken);
    } catch (err) {
      if (isUpstreamFirestoreQuotaError(err)) return quotaExceededApiResponse(err);
      return { status: 502, body: { error: err?.message || 'Failed reading device record' } };
    }

    if (!existing) {
      return { status: 200, body: { ok: true, deviceId } };
    }

    const ownerStaffId = String(existing.staffId || '');
    const canManageDevice =
      !ownerStaffId ||
      ownerStaffId === String(callerStaff.id) ||
      callerIsGerant ||
      staffHasPermission(callerStaff, 'account.manage_sessions');

    if (!canManageDevice) {
      return { status: 403, body: { error: 'غير مصرح لك بإلغاء تسجيل جهاز يخص موظفاً آخر.' } };
    }

    try {
      if (body?.remove === true) {
        await tombstonePushDevice({
          firestoreClient,
          uid,
          deviceDoc: existing,
          reason: 'user_removed',
          secretEnv,
          requireSecretInProd,
          idToken
        });
      } else {
        const endpoint = String(existing.endpoint || existing.subscription?.endpoint || '');
        const deviceAttestation = await signDeviceAttestation({
          uid,
          deviceId,
          staffId: '',
          active: false,
          removed: false,
          endpoint
        }, secretEnv, { requireSecretInProd });
        await firestoreClient.setDocument(
          `users/${uid}/pushDevices/${deviceId}`,
          {
            ...existing,
            id: deviceId,
            uid,
            staffId: '',
            staffName: '',
            active: false,
            removed: false,
            deviceAttestation,
            updatedAt: new Date().toISOString()
          },
          idToken
        );
      }
    } catch (err) {
      if (isUpstreamFirestoreQuotaError(err)) return quotaExceededApiResponse(err);
      return { status: 502, body: { error: err?.message || 'Failed updating device record' } };
    }

    return { status: 200, body: { ok: true, deviceId } };
  }

  // 12. Manual or Staff-Triggered Outbox Recovery
  if (cleanRoute === 'recover-outbox') {
    const recovery = await runOutboxRecoveryForTenant({
      uid,
      idToken,
      firestoreClient,
      getVapidConfig,
      sendPushNotification,
      envSecrets,
      requireSecretInProd,
      retryDelayMs
    });
    return { status: recovery.status || 200, body: recovery };
  }

  // 13. Event-Driven Authoritative Notification Dispatch
  if (cleanRoute === 'dispatch') {
    const vapid = getVapidConfig();
    if (!vapid || !vapid.publicKey || !vapid.privateKey) {
      return {
        status: 503,
        body: { error: 'مفاتيح VAPID غير مضبوطة في إعدادات الخادم.' }
      };
    }

    const rawNotif = body?.notification;
    if (!rawNotif || typeof rawNotif !== 'object' || Array.isArray(rawNotif)) {
      return { status: 400, body: { error: 'notification payload is required' } };
    }
    if (typeof rawNotif.type !== 'string' || !rawNotif.type.trim()) {
      return { status: 400, body: { error: 'notification.type is required' } };
    }

    // Enforce strict write/emit permission BEFORE touching Firestore
    if (!canStaffEmitActivityType(callerStaff, rawNotif.type)) {
      return {
        status: 403,
        body: { error: 'الموظف الحالي لا يملك صلاحية تنفيذ أو إصدار إشعارات لهذا النوع من العمليات.' }
      };
    }

    // Verify authoritative `activities/{activityId}` document
    const actCheck = await verifyActivityForDispatch({
      uid,
      rawNotif,
      callerStaff,
      idToken,
      firestoreClient
    });
    if (!actCheck.ok) {
      return {
        status: actCheck.status || 403,
        body: { error: actCheck.error, ...(actCheck.code ? { code: actCheck.code } : {}) }
      };
    }

    // Verify real underlying business entity exists in Firestore
    const entityCheck = await verifyBusinessEntityForActivity({
      uid,
      activityDoc: actCheck.activityDoc,
      rawNotif,
      idToken,
      firestoreClient
    });
    if (!entityCheck.ok) {
      return {
        status: entityCheck.status || 403,
        body: { error: entityCheck.error, ...(entityCheck.code ? { code: entityCheck.code } : {}) }
      };
    }

    const notif = buildAuthoritativeNotification(
      rawNotif,
      actCheck.activityDoc,
      actCheck.activityId,
      uid,
      callerStaff
    );

    // Durable Firestore idempotency lock with deterministic outbox linkage & orphan lock healing
    const rawIdemKey = String(notif.idempotencyKey || notif.id || '').trim();
    const idemHash = await sha256HexUtf8(`${uid}:${rawIdemKey}`);
    const idemDocId = `idem_${idemHash.slice(0, 48)}`;
    const deterministicOutboxId = `out_${idemHash.slice(0, 48)}`;
    const dispatchNowMs = Date.now();
    const nowIso = new Date(dispatchNowMs).toISOString();

    let effectiveNotif = notif;
    let effectiveOutboxId = deterministicOutboxId;
    let resumeOutbox = null;
    let leasePreconditionUpdateTime = '';
    let existingNotifAlreadyPersisted = false;
    let expiredLockReset = false;

    try {
      const lockRes = await firestoreClient.createDocument(
        `users/${uid}/pushIdempotency`,
        idemDocId,
        {
          id: idemDocId,
          uid,
          idempotencyKey: rawIdemKey.slice(0, 160),
          notificationId: notif.id,
          outboxId: deterministicOutboxId,
          actorStaffId: callerStaff.id,
          createdAt: nowIso,
          expiresAt: new Date(dispatchNowMs + 24 * 60 * 60 * 1000).toISOString()
        },
        idToken
      );

      if (lockRes.alreadyExists) {
        const existingLock = await firestoreClient.getDocument(`users/${uid}/pushIdempotency/${idemDocId}`, idToken).catch(() => null);
        const notExpired = !existingLock?.expiresAt || Date.parse(existingLock.expiresAt) > dispatchNowMs;
        if (notExpired) {
          const lockedNotifId = sanitizeDocId(existingLock?.notificationId) || notif.id;
          const lockedOutboxId = sanitizeDocId(existingLock?.outboxId) || deterministicOutboxId;
          const outboxPath = `users/${uid}/pushOutbox/${lockedOutboxId}`;
          const existingMeta = await readDocWithOptionalMeta(firestoreClient, outboxPath, idToken).catch(() => null);
          const existingOutbox = existingMeta?.data || null;
          const existingOutboxUpdateTime = existingMeta?.updateTime || '';

          if (existingOutbox && (existingOutbox.status === 'completed' || existingOutbox.status === 'exhausted')) {
            return {
              status: 200,
              body: {
                ok: true,
                deduplicated: true,
                notificationId: lockedNotifId,
                outboxId: lockedOutboxId,
                outboxStatus: existingOutbox.status,
                sentCount: 0,
                skippedCount: 0,
                goneDeviceIds: []
              }
            };
          }

          const existingLeaseUntilMs = Date.parse(String(existingOutbox?.leaseUntil || ''));
          if (existingOutbox && existingOutbox.status === 'processing' && Number.isFinite(existingLeaseUntilMs) && existingLeaseUntilMs > dispatchNowMs) {
            return {
              status: 200,
              body: {
                ok: true,
                inProgress: true,
                deduplicated: false,
                notificationId: lockedNotifId,
                outboxId: lockedOutboxId,
                outboxStatus: 'processing',
                sentCount: 0,
                skippedCount: 0,
                goneDeviceIds: []
              }
            };
          }

          // Orphan lock (crash after lock or after notification save) OR incomplete/stale outbox: heal & resume cleanly
          effectiveOutboxId = lockedOutboxId;
          resumeOutbox = existingOutbox;
          leasePreconditionUpdateTime = existingOutboxUpdateTime;
          const savedNotifDoc = await firestoreClient.getDocument(`users/${uid}/notifications/${lockedNotifId}`, idToken).catch(() => null);
          if (savedNotifDoc) {
            effectiveNotif = savedNotifDoc;
            existingNotifAlreadyPersisted = true;
          } else {
            effectiveNotif = { ...notif, id: lockedNotifId };
          }
        } else {
          expiredLockReset = true;
          await firestoreClient.setDocument(
            `users/${uid}/pushIdempotency/${idemDocId}`,
            {
              id: idemDocId,
              uid,
              idempotencyKey: rawIdemKey.slice(0, 160),
              notificationId: notif.id,
              outboxId: deterministicOutboxId,
              actorStaffId: callerStaff.id,
              createdAt: nowIso,
              expiresAt: new Date(dispatchNowMs + 24 * 60 * 60 * 1000).toISOString()
            },
            idToken
          );
        }
      }
    } catch (err) {
      if (isUpstreamFirestoreQuotaError(err)) return quotaExceededApiResponse(err);
      return { status: 502, body: { error: err?.message || 'Failed recording durable idempotency lock' } };
    }

    // Persist authoritative NotificationItem in Firestore (fail-closed)
    if (!existingNotifAlreadyPersisted) {
      try {
        await firestoreClient.setDocument(`users/${uid}/notifications/${effectiveNotif.id}`, effectiveNotif, idToken);
      } catch (err) {
        if (isUpstreamFirestoreQuotaError(err)) return quotaExceededApiResponse(err);
        return { status: 502, body: { error: err?.message || 'Failed saving authoritative notification to Firestore' } };
      }
    }

    // Load authoritative devices strictly from Firestore
    let devices = [];
    try {
      devices = await firestoreClient.listCollection(`users/${uid}/pushDevices`, idToken);
    } catch (err) {
      if (isUpstreamFirestoreQuotaError(err)) return quotaExceededApiResponse(err);
      return { status: 502, body: { error: err?.message || 'Failed reading registered devices from Firestore' } };
    }

    const outboxPath = `users/${uid}/pushOutbox/${effectiveOutboxId}`;
    let initialDelivered = Array.isArray(resumeOutbox?.deliveredDeviceIds) ? resumeOutbox.deliveredDeviceIds : [];
    let initialGone = Array.isArray(resumeOutbox?.goneDeviceIds) ? resumeOutbox.goneDeviceIds : [];
    let priorAttempts = Number(resumeOutbox?.attempts || 0);
    let maxAttempts = Math.max(1, Number(resumeOutbox?.maxAttempts || MAX_OUTBOX_ATTEMPTS));
    const leaseOwner = `disp_${dispatchNowMs.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

    const buildProcessingDoc = (createdAtOverride = '') => ({
      id: effectiveOutboxId,
      uid,
      notificationId: effectiveNotif.id,
      idempotencyKey: effectiveNotif.idempotencyKey,
      type: effectiveNotif.type,
      category: effectiveNotif.category,
      actorStaffId: effectiveNotif.actorStaffId,
      status: 'processing',
      attempts: priorAttempts,
      maxAttempts,
      sentCount: initialDelivered.length,
      skippedCount: 0,
      failedCount: 0,
      deliveredDeviceIds: initialDelivered,
      goneDeviceIds: initialGone,
      leaseOwner,
      leaseUntil: new Date(Date.now() + STALE_PROCESSING_MS).toISOString(),
      nextRetryAt: '',
      lastError: '',
      createdAt: String(createdAtOverride || resumeOutbox?.createdAt || nowIso).slice(0, 40),
      updatedAt: new Date().toISOString()
    });

    let processingDoc = buildProcessingDoc();
    let currentOutboxUpdateTime = '';

    const buildInProgressResponse = () => ({
      status: 200,
      body: {
        ok: true,
        inProgress: true,
        deduplicated: false,
        notificationId: effectiveNotif.id,
        outboxId: effectiveOutboxId,
        outboxStatus: 'processing',
        sentCount: 0,
        skippedCount: 0,
        goneDeviceIds: []
      }
    });

    try {
      if (!resumeOutbox) {
        // Atomic initial ownership: only ONE concurrent caller can create `pushOutbox/{id}`
        const outboxCreateRes = await firestoreClient.createDocument(
          `users/${uid}/pushOutbox`,
          effectiveOutboxId,
          processingDoc,
          idToken
        );
        if (outboxCreateRes?.created) {
          currentOutboxUpdateTime = String(outboxCreateRes.updateTime || '');
        } else if (outboxCreateRes?.alreadyExists) {
          const racedMeta = await readDocWithOptionalMeta(firestoreClient, outboxPath, idToken);
          const racedDoc = racedMeta?.data || null;
          const racedUpdateTime = racedMeta?.updateTime || '';
          const racedLeaseUntilMs = Date.parse(String(racedDoc?.leaseUntil || ''));
          if (racedDoc && !expiredLockReset && (racedDoc.status === 'completed' || racedDoc.status === 'exhausted')) {
            return {
              status: 200,
              body: {
                ok: true,
                deduplicated: true,
                notificationId: sanitizeDocId(racedDoc.notificationId) || effectiveNotif.id,
                outboxId: effectiveOutboxId,
                outboxStatus: racedDoc.status,
                sentCount: 0,
                skippedCount: 0,
                goneDeviceIds: []
              }
            };
          }
          if (racedDoc && racedDoc.status === 'processing' && Number.isFinite(racedLeaseUntilMs) && racedLeaseUntilMs > Date.now()) {
            return buildInProgressResponse();
          }
          // Reclaimable leftover/stale outbox: attempt CAS takeover
          if (racedDoc && !expiredLockReset) {
            initialDelivered = Array.isArray(racedDoc.deliveredDeviceIds) ? racedDoc.deliveredDeviceIds : [];
            initialGone = Array.isArray(racedDoc.goneDeviceIds) ? racedDoc.goneDeviceIds : [];
            priorAttempts = Number(racedDoc.attempts || 0);
            maxAttempts = Math.max(1, Number(racedDoc.maxAttempts || MAX_OUTBOX_ATTEMPTS));
          }
          processingDoc = buildProcessingDoc(expiredLockReset ? nowIso : (racedDoc?.createdAt || nowIso));
          const takeoverRes = await setDocWithOptionalMeta(
            firestoreClient,
            outboxPath,
            processingDoc,
            idToken,
            racedUpdateTime ? { updateTime: racedUpdateTime } : {}
          );
          currentOutboxUpdateTime = takeoverRes.updateTime || '';
        } else {
          // Fallback if a custom mock returned neither created nor alreadyExists
          const claimRes = await setDocWithOptionalMeta(firestoreClient, outboxPath, processingDoc, idToken, {});
          currentOutboxUpdateTime = claimRes.updateTime || '';
        }
      } else {
        const claimRes = await setDocWithOptionalMeta(
          firestoreClient,
          outboxPath,
          processingDoc,
          idToken,
          leasePreconditionUpdateTime ? { updateTime: leasePreconditionUpdateTime } : {}
        );
        currentOutboxUpdateTime = claimRes.updateTime || '';
      }
    } catch (err) {
      if (isPreconditionConflictError(err)) {
        return buildInProgressResponse();
      }
      if (isUpstreamFirestoreQuotaError(err)) return quotaExceededApiResponse(err);
      return { status: 502, body: { error: err?.message || 'Failed recording durable push outbox record' } };
    }

    let delivery;
    try {
      delivery = await executeOutboxDelivery({
        uid,
        notif: effectiveNotif,
        devices,
        staffMap,
        vapid,
        firestoreClient,
        sendPushNotification,
        secretEnv,
        requireSecretInProd,
        retryDelayMs,
        idToken,
        previouslyDeliveredDeviceIds: initialDelivered,
        previouslyGoneDeviceIds: initialGone,
        onCheckpoint: async ({ deliveredDeviceIds: dIds, goneDeviceIds: gIds }) => {
          const ckRes = await setDocWithOptionalMeta(
            firestoreClient,
            outboxPath,
            {
              ...processingDoc,
              deliveredDeviceIds: dIds,
              goneDeviceIds: gIds,
              sentCount: dIds.length,
              leaseUntil: new Date(Date.now() + STALE_PROCESSING_MS).toISOString(),
              updatedAt: new Date().toISOString()
            },
            idToken,
            currentOutboxUpdateTime ? { updateTime: currentOutboxUpdateTime } : {}
          );
          currentOutboxUpdateTime = ckRes.updateTime || '';
        }
      });
    } catch (err) {
      if (isPreconditionConflictError(err)) {
        return buildInProgressResponse();
      }
      if (isUpstreamFirestoreQuotaError(err)) return quotaExceededApiResponse(err);
      return { status: 502, body: { error: err?.message || 'Failed persisting push delivery checkpoint' } };
    }

    const totalAttempts = priorAttempts + 1;
    const finishNowMs = Date.now();
    const lastError = delivery.failedDevices.length > 0
      ? delivery.failedDevices.map((f) => `${f.deviceId}:${f.statusCode || 0}:${f.error}`).join(' | ').slice(0, 300)
      : '';
    let outboxStatus = 'completed';
    let nextRetryAt = '';
    if (delivery.failedDevices.length > 0) {
      if (totalAttempts >= maxAttempts) {
        outboxStatus = 'exhausted';
      } else {
        outboxStatus = delivery.deliveredDeviceIds.length > 0 ? 'partial' : 'failed';
        nextRetryAt = new Date(finishNowMs + computeOutboxBackoffMs(totalAttempts)).toISOString();
      }
    }

    try {
      await setDocWithOptionalMeta(
        firestoreClient,
        outboxPath,
        {
          id: effectiveOutboxId,
          uid,
          notificationId: effectiveNotif.id,
          idempotencyKey: effectiveNotif.idempotencyKey,
          type: effectiveNotif.type,
          category: effectiveNotif.category,
          actorStaffId: effectiveNotif.actorStaffId,
          status: outboxStatus,
          attempts: totalAttempts,
          maxAttempts,
          sentCount: delivery.deliveredDeviceIds.length,
          skippedCount: delivery.skippedCount,
          failedCount: delivery.failedDevices.length,
          deliveredDeviceIds: delivery.deliveredDeviceIds,
          goneDeviceIds: delivery.goneDeviceIds,
          leaseOwner: '',
          leaseUntil: '',
          nextRetryAt,
          lastError,
          createdAt: processingDoc.createdAt,
          updatedAt: new Date(finishNowMs).toISOString()
        },
        idToken,
        currentOutboxUpdateTime ? { updateTime: currentOutboxUpdateTime } : {}
      );
    } catch (err) {
      if (isUpstreamFirestoreQuotaError(err)) return quotaExceededApiResponse(err);
      return { status: 502, body: { error: err?.message || 'Failed finalizing durable push outbox record' } };
    }

    return {
      status: 200,
      body: {
        ok: true,
        notificationId: effectiveNotif.id,
        outboxId: effectiveOutboxId,
        outboxStatus,
        sentCount: delivery.sentCount,
        skippedCount: delivery.skippedCount,
        deliveredDeviceIds: delivery.deliveredDeviceIds,
        goneDeviceIds: delivery.goneDeviceIds,
        failedDevices: delivery.failedDevices,
        evaluatedRecipients: delivery.evaluatedRecipients
      }
    };
  }

  // 14. Test Push strictly scoped to authenticated caller's own active & validly attested devices
  if (cleanRoute === 'test') {
    const vapid = getVapidConfig();
    if (!vapid || !vapid.publicKey || !vapid.privateKey) {
      return { status: 503, body: { error: 'مفاتيح VAPID غير مضبوطة في إعدادات الخادم.' } };
    }

    const deviceId = sanitizeDocId(body?.deviceId);
    if (!deviceId) {
      return { status: 400, body: { error: 'Valid deviceId is required' } };
    }

    const targetStaffId = String(callerStaff.id);
    if (body?.staffId && String(body.staffId) !== targetStaffId) {
      return { status: 403, body: { error: 'لا يمكنك إرسال إشعار تجريبي إلى أجهزة موظف آخر.' } };
    }

    let devices = [];
    try {
      devices = await firestoreClient.listCollection(`users/${uid}/pushDevices`, idToken);
    } catch (err) {
      if (isUpstreamFirestoreQuotaError(err)) return quotaExceededApiResponse(err);
      return { status: 502, body: { error: err?.message || 'Failed loading devices from Firestore' } };
    }

    const targets = [];
    const seenIds = new Set();

    // Inspect the exact stored Firestore record for `deviceId` using the SAME prerequisites as real dispatch
    const storedCurrentDoc = devices.find(
      (d) => d && sanitizeDocId(d.id || d.deviceId) === deviceId
    ) || null;
    const storedAttested = storedCurrentDoc
      ? await verifyDeviceAttestation(storedCurrentDoc, uid, secretEnv, { requireSecretInProd })
      : false;
    const storedSubValid = isValidPushSubscription(storedCurrentDoc?.subscription);
    const clientSubValid = isValidPushSubscription(body?.subscription);
    const clientEndpoint = clientSubValid ? String(body.subscription.endpoint) : '';
    const storedEndpoint = storedSubValid ? String(storedCurrentDoc.subscription.endpoint) : '';

    let currentDeviceDiagnostic = 'ok';
    if (!storedCurrentDoc) {
      currentDeviceDiagnostic = 'device_not_registered';
    } else if (storedCurrentDoc.removed === true) {
      currentDeviceDiagnostic = 'device_tombstoned';
    } else if (String(storedCurrentDoc.staffId || '') !== targetStaffId) {
      currentDeviceDiagnostic = 'device_unbound_or_other_staff';
    } else if (storedCurrentDoc.active !== true) {
      currentDeviceDiagnostic = 'device_inactive';
    } else if (!storedSubValid) {
      currentDeviceDiagnostic = 'missing_subscription';
    } else if (!storedAttested) {
      currentDeviceDiagnostic = 'invalid_device_attestation';
    } else if (clientEndpoint && storedEndpoint !== clientEndpoint) {
      currentDeviceDiagnostic = 'endpoint_mismatch';
    }

    if (currentDeviceDiagnostic !== 'ok') {
      return {
        status: 409,
        body: {
          error: 'هذا الجهاز غير مسجل أو غير مصادق عليه حالياً في قاعدة البيانات السحابية لإشعارات CRM الحقيقية. يرجى إعادة مزامنة وتفعيل الجهاز أولاً.',
          code: 'DEVICE_NOT_REGISTERED_FOR_REAL_PUSH',
          diagnostic: currentDeviceDiagnostic,
          needsResync: true
        }
      };
    }

    seenIds.add(deviceId);
    targets.push({
      deviceId,
      deviceLabel: storedCurrentDoc.deviceLabel || deviceId,
      subscription: storedCurrentDoc.subscription,
      prefs: sanitizePrefsMap(storedCurrentDoc.prefs || {}),
      rawDoc: storedCurrentDoc
    });

    for (const d of devices) {
      const id = sanitizeDocId(d?.id || d?.deviceId);
      if (!id || seenIds.has(id)) continue;
      if (d.removed === true || !d.active || !isValidPushSubscription(d.subscription)) continue;
      if (String(d.staffId || '') !== targetStaffId) continue;
      const attested = await verifyDeviceAttestation(d, uid, secretEnv, { requireSecretInProd });
      if (!attested) continue;
      seenIds.add(id);
      targets.push({
        deviceId: id,
        deviceLabel: d.deviceLabel || id,
        subscription: d.subscription,
        prefs: sanitizePrefsMap(d.prefs || {}),
        rawDoc: d
      });
    }

    let sent = 0;
    let currentDeviceDelivered = false;
    const deliveredDeviceIds = [];
    const failedDevices = [];
    const goneDeviceIds = [];
    for (const target of targets) {
      const testPayload = JSON.stringify({
        id: `test_${Date.now()}_${target.deviceId}`,
        tag: `progilic_test_${Date.now()}`,
        title: String(body?.title || '🔔 إشعار تجريبي — PROGILIC CRM').slice(0, 140),
        body: String(body?.body || 'تم ربط هذا الجهاز بنجاح! ستصلك الإشعارات حسب صلاحياتك الفعالة حتى عند إغلاق المتصفح.').slice(0, 320),
        icon: '/icons/icon-192.png',
        badge: '/icons/badge-96.png',
        category: 'system',
        deepLinkView: 'dashboard',
        tenantId: uid,
        targetStaffIds: [targetStaffId],
        silent: Boolean(body?.silent ?? (target.prefs?.soundEnabled === false)),
        timestamp: Date.now()
      });

      const outcome = await sendWithBoundedRetry(
        () => sendPushNotification(target.subscription, testPayload, vapid, { TTL: 300, urgency: 'high' }),
        2,
        retryDelayMs
      );
      if (outcome.ok) {
        sent++;
        deliveredDeviceIds.push(target.deviceId);
        if (target.deviceId === deviceId) currentDeviceDelivered = true;
      } else {
        const statusCode = Number(outcome.statusCode || 0);
        failedDevices.push({
          deviceId: target.deviceId,
          deviceLabel: target.deviceLabel,
          statusCode,
          error: String(outcome.error?.message || outcome.error || 'Push rejected').slice(0, 160)
        });
        if (outcome.gone) {
          goneDeviceIds.push(target.deviceId);
          await tombstonePushDevice({
            firestoreClient,
            uid,
            deviceDoc: target.rawDoc,
            reason: 'push_410_gone',
            secretEnv,
            requireSecretInProd,
            idToken
          }).catch(() => {});
        }
      }
    }

    if (currentDeviceDelivered) {
      return {
        status: 200,
        body: {
          ok: true,
          delivered: true,
          currentDeviceDelivered: true,
          sent,
          deliveredDeviceIds,
          goneDeviceIds,
          failedDevices
        }
      };
    }
    return {
      status: 502,
      body: {
        error: failedDevices.find((f) => f.deviceId === deviceId)?.error || failedDevices[0]?.error || 'Push service rejected delivery',
        statusCode: failedDevices.find((f) => f.deviceId === deviceId)?.statusCode || failedDevices[0]?.statusCode || 502,
        currentDeviceDelivered: false,
        sent,
        deliveredDeviceIds,
        goneDeviceIds,
        failedDevices
      }
    };
  }

  return { status: 404, body: { error: 'Not Found' } };
}

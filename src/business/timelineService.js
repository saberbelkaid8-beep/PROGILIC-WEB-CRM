/**
 * PROGILIC CRM v3 - Comprehensive Activity Timeline & Global Audit Log Service
 * Tracks, logs, filters, and exports history events across the entire CRM
 * with authenticated user attribution, timestamps, and multi-criteria querying.
 */

import { currentUser, currentStaffUser, clients, S, hasPermission, getActiveTenantId } from '../state/store.js';
import { getTenantActivities, saveTenantActivity, saveTenantBackup } from '../firebase/service.js';
import { auth } from '../firebase/config.js';
import { dispatchNotificationFromActivity, getStaffSessionToken } from './notificationService.js';
import { showToast } from '../utils/toast.js';
import {
  hydrateDurableQueue,
  mergeQueueItemsById,
  persistQueueDurably,
  readQueueLocalSync,
  recordLocalQueueMetaSync,
  resetDurableQueueMemoryForTests,
  writeQueueLocalSync
} from './durableQueueStorage.js';

const PENDING_ACTIVITIES_PREFIX = 'progilic_pending_activities_v1:';
const PENDING_PUSH_INTENTS_PREFIX = 'progilic_pending_push_intents_v1:';
const PENDING_BACKUP_MIRRORS_PREFIX = 'progilic_pending_backup_mirrors_v1:';
const FAILED_BACKUP_MIRRORS_PREFIX = 'progilic_failed_backup_mirrors_v1:';
const inMemoryPendingActivities = new Map();
const inMemoryPendingPushIntents = new Map();
const inMemoryPendingBackupMirrors = new Map();
const inMemoryFailedBackupMirrors = new Map();
const autoSyncedServicesTenants = new Set();
const attemptedSyncActivityIdsByTenant = new Map();
const backfillBlockedByPermissionTenants = new Set();
let activitySyncPromise = null;
let intentSyncPromise = null;
let backupMirrorSyncPromise = null;

function isPermanentBackupMirrorError(err) {
  const code = String(err?.code || err?.classification || '').toLowerCase();
  const status = Number(err?.status || err?.statusCode || 0);
  if (code === 'permission-denied' || code === 'invalid-argument') return true;
  if (status === 400 || status === 403) return true;
  return false;
}

/**
 * Resets ONLY in-memory sync throttling/backfill guards.
 * Persisted offline backup mirrors, pending activities, and pending push intents MUST survive
 * reload, logout, account switching, and stopRealtimeSync().
 */
export function resetTimelineSyncGuards(uid = null) {
  if (uid) {
    autoSyncedServicesTenants.delete(uid);
    attemptedSyncActivityIdsByTenant.delete(uid);
    backfillBlockedByPermissionTenants.delete(uid);
    return;
  }
  autoSyncedServicesTenants.clear();
  attemptedSyncActivityIdsByTenant.clear();
  backfillBlockedByPermissionTenants.clear();
}

/**
 * Simulates a clean browser page reload in tests: resets ONLY in-memory caches/guards
 * WITHOUT touching `localStorage` or `IndexedDB`.
 */
export function resetTimelineMemoryForReloadTests(uid = null) {
  resetTimelineSyncGuards(uid);
  if (uid) {
    inMemoryPendingActivities.delete(uid);
    inMemoryPendingPushIntents.delete(uid);
    inMemoryPendingBackupMirrors.delete(uid);
    inMemoryFailedBackupMirrors.delete(uid);
    resetDurableQueueMemoryForTests();
    return;
  }
  inMemoryPendingActivities.clear();
  inMemoryPendingPushIntents.clear();
  inMemoryPendingBackupMirrors.clear();
  inMemoryFailedBackupMirrors.clear();
  resetDurableQueueMemoryForTests();
}

/**
 * Explicit test/maintenance helper to purge persisted offline notification queues.
 */
export async function clearPendingTimelineQueues(uid = null) {
  if (uid) {
    inMemoryPendingActivities.delete(uid);
    inMemoryPendingPushIntents.delete(uid);
    inMemoryPendingBackupMirrors.delete(uid);
    inMemoryFailedBackupMirrors.delete(uid);
    await Promise.all([
      persistQueueDurably(`${PENDING_ACTIVITIES_PREFIX}${uid}`, [], { idSelector: (it) => it?.id }),
      persistQueueDurably(`${PENDING_PUSH_INTENTS_PREFIX}${uid}`, [], { idSelector: (it) => it?.activityId }),
      persistQueueDurably(`${PENDING_BACKUP_MIRRORS_PREFIX}${uid}`, [], { idSelector: (it) => it?.backupId }),
      persistQueueDurably(`${FAILED_BACKUP_MIRRORS_PREFIX}${uid}`, [], { idSelector: (it) => it?.backupId })
    ]);
    return;
  }
  const allUids = new Set([
    ...inMemoryPendingActivities.keys(),
    ...inMemoryPendingPushIntents.keys(),
    ...inMemoryPendingBackupMirrors.keys(),
    ...inMemoryFailedBackupMirrors.keys()
  ]);
  inMemoryPendingActivities.clear();
  inMemoryPendingPushIntents.clear();
  inMemoryPendingBackupMirrors.clear();
  inMemoryFailedBackupMirrors.clear();
  await Promise.all(
    Array.from(allUids).flatMap((tenantKey) => [
      persistQueueDurably(`${PENDING_ACTIVITIES_PREFIX}${tenantKey}`, [], { idSelector: (it) => it?.id }),
      persistQueueDurably(`${PENDING_PUSH_INTENTS_PREFIX}${tenantKey}`, [], { idSelector: (it) => it?.activityId }),
      persistQueueDurably(`${PENDING_BACKUP_MIRRORS_PREFIX}${tenantKey}`, [], { idSelector: (it) => it?.backupId }),
      persistQueueDurably(`${FAILED_BACKUP_MIRRORS_PREFIX}${tenantKey}`, [], { idSelector: (it) => it?.backupId })
    ])
  );
}

function retainUndeletedMemoryItems(previousList, nextList, deletedIds, idSelector) {
  if (!Array.isArray(deletedIds) || deletedIds.length === 0) return nextList;
  const delSet = new Set(deletedIds.map((d) => String(d || '').trim()).filter(Boolean));
  const retained = [];
  for (const prevItem of Array.isArray(previousList) ? previousList : []) {
    const id = String(idSelector(prevItem) || '').trim();
    if (id && delSet.has(id) && !nextList.some((n) => String(idSelector(n) || '').trim() === id)) {
      retained.push(prevItem);
    }
  }
  return mergeQueueItemsById(nextList, retained, idSelector);
}

function readPendingBackupMirrors(uid) {
  if (!uid) return [];
  const key = `${PENDING_BACKUP_MIRRORS_PREFIX}${uid}`;
  const localRes = readQueueLocalSync(key);
  const mem = inMemoryPendingBackupMirrors.get(uid) || [];
  if (Array.isArray(localRes.items)) {
    const merged = mergeQueueItemsById(localRes.items, mem, (it) => it?.backupId);
    inMemoryPendingBackupMirrors.set(uid, merged);
    return merged;
  }
  return mem;
}

async function writePendingBackupMirrors(uid, mirrors, { deletedIds = [] } = {}) {
  if (!uid) return { ok: false, error: 'MISSING_UID' };
  const idSelector = (it) => it?.backupId;
  const prev = inMemoryPendingBackupMirrors.get(uid) || [];
  const list = Array.isArray(mirrors) ? mirrors.slice(-100) : [];
  const res = await persistQueueDurably(`${PENDING_BACKUP_MIRRORS_PREFIX}${uid}`, list, {
    idSelector,
    deletedIds
  });
  if (res.ok) {
    inMemoryPendingBackupMirrors.set(uid, list);
  } else if (deletedIds.length > 0) {
    inMemoryPendingBackupMirrors.set(uid, retainUndeletedMemoryItems(prev, list, deletedIds, idSelector));
  } else {
    inMemoryPendingBackupMirrors.set(uid, mergeQueueItemsById(list, prev, idSelector));
  }
  return res;
}


async function writeFailedBackupMirrors(uid, entries, { deletedIds = [] } = {}) {
  if (!uid) return { ok: false, error: 'MISSING_UID' };
  const idSelector = (it) => it?.backupId;
  const prev = inMemoryFailedBackupMirrors.get(uid) || [];
  const list = Array.isArray(entries) ? entries.slice(-200) : [];
  const res = await persistQueueDurably(`${FAILED_BACKUP_MIRRORS_PREFIX}${uid}`, list, {
    idSelector,
    deletedIds
  });
  if (res.ok || deletedIds.length === 0) {
    inMemoryFailedBackupMirrors.set(uid, res.ok ? list : mergeQueueItemsById(list, prev, idSelector));
  } else {
    inMemoryFailedBackupMirrors.set(uid, retainUndeletedMemoryItems(prev, list, deletedIds, idSelector));
  }
  return res;
}

async function scrubBackupNotificationIntents(uid, backupId) {
  const targetBackupId = String(backupId || '').trim();
  if (!uid || !targetBackupId) return { ok: true, scrubbedCount: 0 };
  const existing = await hydrateDurableQueue(
    `${PENDING_PUSH_INTENTS_PREFIX}${uid}`,
    inMemoryPendingPushIntents.get(uid) || [],
    (it) => it?.activityId
  );
  const deletedIds = [];
  const remaining = existing.filter((intent) => {
    const actType = String(intent?.activity?.type || '').toUpperCase();
    const refId = String(intent?.meta?.backupId || intent?.activity?.meta?.backupId || '').trim();
    const isMatch = (actType === 'BACKUP_CREATED' || actType === 'BACKUP_RESTORED') && refId === targetBackupId;
    if (isMatch) {
      if (intent?.activityId) deletedIds.push(String(intent.activityId));
      return false;
    }
    return true;
  });
  if (deletedIds.length === 0) return { ok: true, scrubbedCount: 0 };
  const writeRes = await writePendingPushIntents(uid, remaining, { deletedIds });
  return { ...writeRes, scrubbedCount: deletedIds.length };
}

async function tagPendingActivitiesBackupFailed(uid, backupId, reason) {
  const targetBackupId = String(backupId || '').trim();
  if (!uid || !targetBackupId) return { ok: true, updatedCount: 0 };
  const pending = await hydrateDurableQueue(
    `${PENDING_ACTIVITIES_PREFIX}${uid}`,
    inMemoryPendingActivities.get(uid) || [],
    (it) => it?.id
  );
  let changed = 0;
  const next = pending.map((act) => {
    const actType = String(act?.type || '').toUpperCase();
    const refId = String(act?.meta?.backupId || '').trim();
    if ((actType === 'BACKUP_CREATED' || actType === 'BACKUP_RESTORED') && refId === targetBackupId) {
      changed++;
      return {
        ...act,
        meta: {
          ...(act.meta || {}),
          backupMirrorPermanentError: true,
          backupMirrorErrorReason: String(reason || 'PERMANENT_REJECTED')
        }
      };
    }
    return act;
  });
  if (changed === 0) return { ok: true, updatedCount: 0 };
  const writeRes = await writePendingActivities(uid, next);
  return { ...writeRes, updatedCount: changed };
}

export async function markBackupMirrorPermanentlyFailed(uid, backupId, reason = 'PERMANENT_REJECTED') {
  const cleanId = String(backupId || '').trim();
  if (!uid || !cleanId) return { ok: false };
  const existing = await hydrateDurableQueue(
    `${FAILED_BACKUP_MIRRORS_PREFIX}${uid}`,
    inMemoryFailedBackupMirrors.get(uid) || [],
    (it) => it?.backupId
  );
  const filtered = existing.filter((it) => it && String(it.backupId) !== cleanId);
  filtered.push({
    backupId: cleanId,
    reason: String(reason || 'PERMANENT_REJECTED'),
    failedAt: new Date().toISOString()
  });
  const writeRes = await writeFailedBackupMirrors(uid, filtered);
  await scrubBackupNotificationIntents(uid, cleanId);
  await tagPendingActivitiesBackupFailed(uid, cleanId, reason);
  return writeRes;
}

async function clearFailedBackupMirror(uid, backupId) {
  const cleanId = String(backupId || '').trim();
  if (!uid || !cleanId) return { ok: true };
  const existing = await hydrateDurableQueue(
    `${FAILED_BACKUP_MIRRORS_PREFIX}${uid}`,
    inMemoryFailedBackupMirrors.get(uid) || [],
    (it) => it?.backupId
  );
  const filtered = existing.filter((it) => it && String(it.backupId) !== cleanId);
  if (filtered.length !== existing.length) {
    return writeFailedBackupMirrors(uid, filtered, { deletedIds: [cleanId] });
  }
  return { ok: true };
}

export async function enqueuePendingBackupMirror(uid, mirrorPayload) {
  if (!uid || uid === 'offline-tenant' || !mirrorPayload || !mirrorPayload.id) {
    return { ok: false, error: 'INVALID_BACKUP_MIRROR' };
  }
  const backupId = String(mirrorPayload.id);
  const existing = await hydrateDurableQueue(
    `${PENDING_BACKUP_MIRRORS_PREFIX}${uid}`,
    inMemoryPendingBackupMirrors.get(uid) || [],
    (it) => it?.backupId
  );
  const filtered = existing.filter((it) => it && String(it.backupId) !== backupId);
  filtered.push({
    backupId,
    payload: mirrorPayload,
    createdAt: String(mirrorPayload.timestamp || new Date().toISOString())
  });
  return writePendingBackupMirrors(uid, filtered);
}

export async function removePendingBackupMirror(uid, backupId) {
  if (!uid || !backupId) return { ok: true };
  const targetId = String(backupId);
  const existing = await hydrateDurableQueue(
    `${PENDING_BACKUP_MIRRORS_PREFIX}${uid}`,
    inMemoryPendingBackupMirrors.get(uid) || [],
    (it) => it?.backupId
  );
  const filtered = existing.filter((it) => it && String(it.backupId) !== targetId);
  if (filtered.length !== existing.length) {
    return writePendingBackupMirrors(uid, filtered, { deletedIds: [targetId] });
  }
  return { ok: true };
}

function readPendingActivities(uid) {
  if (!uid) return [];
  const key = `${PENDING_ACTIVITIES_PREFIX}${uid}`;
  const localRes = readQueueLocalSync(key);
  const mem = inMemoryPendingActivities.get(uid) || [];
  if (Array.isArray(localRes.items)) {
    const merged = mergeQueueItemsById(localRes.items, mem, (it) => it?.id);
    inMemoryPendingActivities.set(uid, merged);
    return merged;
  }
  return mem;
}

async function writePendingActivities(uid, pending, { deletedIds = [] } = {}) {
  if (!uid) return { ok: false, error: 'MISSING_UID' };
  const idSelector = (it) => it?.id;
  const prev = inMemoryPendingActivities.get(uid) || [];
  const list = Array.isArray(pending) ? pending.slice(-300) : [];
  const res = await persistQueueDurably(`${PENDING_ACTIVITIES_PREFIX}${uid}`, list, {
    idSelector,
    deletedIds
  });
  if (res.ok) {
    inMemoryPendingActivities.set(uid, list);
  } else if (deletedIds.length > 0) {
    inMemoryPendingActivities.set(uid, retainUndeletedMemoryItems(prev, list, deletedIds, idSelector));
  } else {
    inMemoryPendingActivities.set(uid, mergeQueueItemsById(list, prev, idSelector));
  }
  return res;
}

function readPendingPushIntents(uid) {
  if (!uid) return [];
  const key = `${PENDING_PUSH_INTENTS_PREFIX}${uid}`;
  const localRes = readQueueLocalSync(key);
  const mem = inMemoryPendingPushIntents.get(uid) || [];
  if (Array.isArray(localRes.items)) {
    const merged = mergeQueueItemsById(localRes.items, mem, (it) => it?.activityId);
    inMemoryPendingPushIntents.set(uid, merged);
    return merged;
  }
  return mem;
}

async function writePendingPushIntents(uid, intents, { deletedIds = [] } = {}) {
  if (!uid) return { ok: false, error: 'MISSING_UID' };
  const idSelector = (it) => it?.activityId;
  const prev = inMemoryPendingPushIntents.get(uid) || [];
  const list = Array.isArray(intents) ? intents.slice(-300) : [];
  const res = await persistQueueDurably(`${PENDING_PUSH_INTENTS_PREFIX}${uid}`, list, {
    idSelector,
    deletedIds
  });
  if (res.ok) {
    inMemoryPendingPushIntents.set(uid, list);
  } else if (deletedIds.length > 0) {
    inMemoryPendingPushIntents.set(uid, retainUndeletedMemoryItems(prev, list, deletedIds, idSelector));
  } else {
    inMemoryPendingPushIntents.set(uid, mergeQueueItemsById(list, prev, idSelector));
  }
  return res;
}

async function enqueuePendingPushIntent(uid, activity, meta = {}) {
  if (!uid || !activity || !activity.id) return { ok: false, error: 'INVALID_INTENT' };
  const actSource = String(activity.source || '').toLowerCase();
  if (actSource === 'crm-sync' || actSource === 'migration') return { ok: true, skipped: true };
  const existing = readPendingPushIntents(uid);
  const actId = String(activity.id);
  const next = existing.filter((it) => it && String(it.activityId) !== actId);
  next.push({
    activityId: actId,
    activity,
    meta: meta && typeof meta === 'object' ? meta : {},
    createdAt: String(activity.timestamp || new Date().toISOString())
  });
  const sliced = next.slice(-300);
  inMemoryPendingPushIntents.set(uid, sliced);
  const lsRes = writeQueueLocalSync(`${PENDING_PUSH_INTENTS_PREFIX}${uid}`, sliced);
  if (lsRes.ok) {
    recordLocalQueueMetaSync(`${PENDING_PUSH_INTENTS_PREFIX}${uid}`, sliced, (it) => it?.activityId);
    if (S.pendingQueueStorageError) S.pendingQueueStorageError = null;
    return { ok: true, backend: 'localStorage' };
  }
  return writePendingPushIntents(uid, sliced);
}

function enqueuePendingPushIntentFast(uid, activity, meta = {}) {
  if (!uid || !activity || !activity.id) return null;
  const actSource = String(activity.source || '').toLowerCase();
  if (actSource === 'crm-sync' || actSource === 'migration') return null;
  const existing = readPendingPushIntents(uid);
  const actId = String(activity.id);
  const next = existing.filter((it) => it && String(it.activityId) !== actId);
  next.push({
    activityId: actId,
    activity,
    meta: meta && typeof meta === 'object' ? meta : {},
    createdAt: String(activity.timestamp || new Date().toISOString())
  });
  const sliced = next.slice(-300);
  inMemoryPendingPushIntents.set(uid, sliced);
  const lsRes = writeQueueLocalSync(`${PENDING_PUSH_INTENTS_PREFIX}${uid}`, sliced);
  if (lsRes.ok) {
    recordLocalQueueMetaSync(`${PENDING_PUSH_INTENTS_PREFIX}${uid}`, sliced, (it) => it?.activityId);
    if (S.pendingQueueStorageError) S.pendingQueueStorageError = null;
    return null;
  }
  return writePendingPushIntents(uid, sliced);
}

export async function removePendingPushIntent(uid, activityId) {
  if (!uid || !activityId) return { ok: true };
  const actId = String(activityId);
  const existing = await hydrateDurableQueue(
    `${PENDING_PUSH_INTENTS_PREFIX}${uid}`,
    inMemoryPendingPushIntents.get(uid) || [],
    (it) => it?.activityId
  );
  const filtered = existing.filter((it) => it && String(it.activityId) !== actId);
  if (filtered.length !== existing.length) {
    return writePendingPushIntents(uid, filtered, { deletedIds: [actId] });
  }
  return { ok: true };
}

function mergeActivities(...lists) {
  const merged = new Map();
  lists.flat().filter(Boolean).forEach(activity => {
    const key = String(activity.id || `${activity.timestamp}-${activity.type}-${activity.clientId || ''}`);
    merged.set(key, activity);
  });
  return [...merged.values()].sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));
}

async function migrateLocalActivities(uid) {
  try {
    // Strictly online: we don't migrate from local storage anymore as we want zero local footprint.
    // However, if there are in-memory activities from this session, we might want to ensure they are synced.
    const localActivities = []; 
    const cachedActivities = [];

    const cursor = null;
    const pendingIds = new Set(readPendingActivities(uid).map(activity => String(activity.id)));
    const legacyActivities = mergeActivities(localActivities || [], cachedActivities || [])
      .filter(activity => activity.id && activity.actorUid === uid)
      .sort((a, b) => String(a.timestamp || '').localeCompare(String(b.timestamp || ''))
        || String(a.id).localeCompare(String(b.id)))
      .filter(activity => !cursor
        || String(activity.timestamp || '') > cursor.timestamp
        || (String(activity.timestamp || '') === cursor.timestamp && String(activity.id) > cursor.id));

    while (legacyActivities.length) {
      const batch = legacyActivities.splice(0, 100);
      const pending = readPendingActivities(uid);
      const queued = new Set(pending.map(activity => String(activity.id)));
      batch.forEach(activity => {
        if (!queued.has(String(activity.id)) && !pendingIds.has(String(activity.id))) pending.push(activity);
      });
      const writeRes = await writePendingActivities(uid, pending);
      if (!writeRes.ok || !(await syncPendingActivities(uid))) {
        S.timelineCloudStatus = 'pending';
        return;
      }

      const lastActivity = batch[batch.length - 1];
    }
  } catch (error) {
    S.timelineCloudStatus = 'partial';
    console.error('[Timeline] Failed to migrate local history to the shared audit log:', error);
  }
}

export async function syncPendingBackupMirrors(
  uid = (auth && auth.currentUser && auth.currentUser.uid) || currentUser?.tenantId || currentUser?.uid || getActiveTenantId(),
  { saveTenantBackupFn = saveTenantBackup } = {}
) {
  if (!uid || uid === 'offline-tenant') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if (S.quotaExceeded || (typeof globalThis !== 'undefined' && globalThis.__progilicFirestoreQuotaExceeded)) {
    return false;
  }
  if (typeof saveTenantBackupFn !== 'function') return false;
  if (backupMirrorSyncPromise) return backupMirrorSyncPromise;

  backupMirrorSyncPromise = (async () => {
    const mirrors = await hydrateDurableQueue(
      `${PENDING_BACKUP_MIRRORS_PREFIX}${uid}`,
      inMemoryPendingBackupMirrors.get(uid) || [],
      (it) => it?.backupId
    );
    if (mirrors.length === 0) return true;

    let remaining = [...mirrors];
    for (const item of mirrors) {
      const backupId = String(item?.backupId || item?.payload?.id || '').trim();
      if (!backupId || !item?.payload) {
        remaining = remaining.filter((it) => it !== item);
        await writePendingBackupMirrors(uid, remaining);
        continue;
      }
      try {
        await saveTenantBackupFn(uid, item.payload);
        const nextRemaining = remaining.filter((it) => String(it?.backupId) !== backupId);
        const writeRes = await writePendingBackupMirrors(uid, nextRemaining, { deletedIds: [backupId] });
        if (writeRes.ok) {
          remaining = nextRemaining;
        }
        await clearFailedBackupMirror(uid, backupId);
      } catch (err) {
        if (isPermanentBackupMirrorError(err)) {
          console.warn('[Backup] Permanent cloud mirror failure during retry; retaining local backup only and blocking notification:', backupId, err);
          await markBackupMirrorPermanentlyFailed(uid, backupId, err?.code || err?.message || 'PERMANENT_REJECTED');
          const nextRemaining = remaining.filter((it) => String(it?.backupId) !== backupId);
          const writeRes = await writePendingBackupMirrors(uid, nextRemaining, { deletedIds: [backupId] });
          if (writeRes.ok) {
            remaining = nextRemaining;
          }
          try {
            showToast('بقيت النسخة الاحتياطية محلية فقط ولم تُرفع إلى السحابة بسبب رفض الحفظ؛ لن يتم إرسال إشعار لها.', 'error', 7000);
          } catch {}
        } else {
          console.warn('[Backup] Pending cloud mirror replay notice (kept queued for retry):', err);
        }
      }
    }

    return remaining.length === 0;
  })().finally(() => {
    backupMirrorSyncPromise = null;
  });

  return backupMirrorSyncPromise;
}

export async function syncPendingNotificationIntents(
  uid = (auth && auth.currentUser && auth.currentUser.uid) || currentUser?.tenantId || currentUser?.uid || getActiveTenantId()
) {
  if (!uid || uid === 'offline-tenant') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if (S.quotaExceeded || (typeof globalThis !== 'undefined' && globalThis.__progilicFirestoreQuotaExceeded)) {
    return false;
  }
  if (!auth?.currentUser || !getStaffSessionToken()) {
    return false;
  }
  if (intentSyncPromise) return intentSyncPromise;

  intentSyncPromise = (async () => {
    const [intents, pendingActivities, pendingMirrors, failedMirrors] = await Promise.all([
      hydrateDurableQueue(
        `${PENDING_PUSH_INTENTS_PREFIX}${uid}`,
        inMemoryPendingPushIntents.get(uid) || [],
        (it) => it?.activityId
      ),
      hydrateDurableQueue(
        `${PENDING_ACTIVITIES_PREFIX}${uid}`,
        inMemoryPendingActivities.get(uid) || [],
        (it) => it?.id
      ),
      hydrateDurableQueue(
        `${PENDING_BACKUP_MIRRORS_PREFIX}${uid}`,
        inMemoryPendingBackupMirrors.get(uid) || [],
        (it) => it?.backupId
      ),
      hydrateDurableQueue(
        `${FAILED_BACKUP_MIRRORS_PREFIX}${uid}`,
        inMemoryFailedBackupMirrors.get(uid) || [],
        (it) => it?.backupId
      )
    ]);
    if (intents.length === 0) return true;

    const pendingActivityIds = new Set(pendingActivities.map((a) => String(a?.id || '')));
    const pendingBackupIds = new Set(pendingMirrors.map((b) => String(b?.backupId || '')));
    const failedBackupIds = new Set(failedMirrors.map((b) => String(b?.backupId || '')));
    let remaining = [...intents];

    for (const intent of intents) {
      if (!intent || !intent.activityId || !intent.activity) {
        remaining = remaining.filter((it) => it !== intent);
        await writePendingPushIntents(uid, remaining);
        continue;
      }
      const actId = String(intent.activityId);
      const actSource = String(intent.activity.source || '').toLowerCase();
      if (actSource === 'crm-sync' || actSource === 'migration') {
        const nextRemaining = remaining.filter((it) => String(it?.activityId) !== actId);
        const writeRes = await writePendingPushIntents(uid, nextRemaining, { deletedIds: [actId] });
        if (writeRes.ok) remaining = nextRemaining;
        continue;
      }

      // Block / scrub any backup notification intent whose mirror failed permanently
      const actType = String(intent.activity.type || '').toUpperCase();
      const backupId = String(intent.meta?.backupId || intent.activity.meta?.backupId || '').trim();
      const isBackupEvent = actType === 'BACKUP_CREATED' || actType === 'BACKUP_RESTORED';
      const isBackupRejected = Boolean(
        isBackupEvent && (
          intent.activity.meta?.backupMirrorPermanentError ||
          intent.meta?.backupMirrorPermanentError ||
          (backupId && failedBackupIds.has(backupId))
        )
      );
      if (isBackupRejected) {
        const nextRemaining = remaining.filter((it) => String(it?.activityId) !== actId);
        const writeRes = await writePendingPushIntents(uid, nextRemaining, { deletedIds: [actId] });
        if (writeRes.ok) remaining = nextRemaining;
        continue;
      }

      // Strict ordering invariant: activity AND any referenced backup doc must exist in Firestore before push dispatch
      if (pendingActivityIds.has(actId)) {
        continue;
      }
      if (isBackupEvent && backupId && pendingBackupIds.has(backupId)) {
        continue;
      }

      try {
        const res = await dispatchNotificationFromActivity(intent.activity, {
          ...(intent.meta || intent.activity.meta || {}),
          detailed: true
        });
        if (res && (res.ok || res.permanentFailure)) {
          const nextRemaining = remaining.filter((it) => String(it?.activityId) !== actId);
          const writeRes = await writePendingPushIntents(uid, nextRemaining, { deletedIds: [actId] });
          if (writeRes.ok) {
            remaining = nextRemaining;
          }
        }
      } catch (err) {
        console.warn('[Push] Pending notification intent replay notice:', err);
      }
    }

    return remaining.length === 0;
  })().finally(() => {
    intentSyncPromise = null;
  });

  return intentSyncPromise;
}

export async function syncPendingActivities(uid = (auth && auth.currentUser && auth.currentUser.uid) || currentUser?.tenantId || currentUser?.uid || getActiveTenantId()) {
  if (!uid || uid === 'offline-tenant') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    S.timelineCloudStatus = 'pending';
    return false;
  }
  if (activitySyncPromise) return activitySyncPromise;

  activitySyncPromise = (async () => {
    // Always flush pending backup mirrors BEFORE uploading BACKUP_CREATED / BACKUP_RESTORED activities
    await syncPendingBackupMirrors(uid).catch(() => false);
    const [pendingMirrors, failedMirrors, pending] = await Promise.all([
      hydrateDurableQueue(
        `${PENDING_BACKUP_MIRRORS_PREFIX}${uid}`,
        inMemoryPendingBackupMirrors.get(uid) || [],
        (it) => it?.backupId
      ),
      hydrateDurableQueue(
        `${FAILED_BACKUP_MIRRORS_PREFIX}${uid}`,
        inMemoryFailedBackupMirrors.get(uid) || [],
        (it) => it?.backupId
      ),
      hydrateDurableQueue(
        `${PENDING_ACTIVITIES_PREFIX}${uid}`,
        inMemoryPendingActivities.get(uid) || [],
        (it) => it?.id
      )
    ]);
    const pendingBackupIds = new Set(pendingMirrors.map((b) => String(b?.backupId || '')));
    const failedBackupIds = new Set(failedMirrors.map((b) => String(b?.backupId || '')));

    let remaining = [...pending];
    let storageWriteFailed = false;
    for (const activity of pending) {
      const actId = String(activity?.id || '');
      const actType = String(activity?.type || '').toUpperCase();
      const refBackupId = String(activity?.meta?.backupId || '').trim();
      const isBackupEvent = actType === 'BACKUP_CREATED' || actType === 'BACKUP_RESTORED';

      if (isBackupEvent && refBackupId && pendingBackupIds.has(refBackupId)) {
        continue;
      }

      const isRejectedBackup = Boolean(
        activity?.meta?.backupMirrorPermanentError ||
        (isBackupEvent && refBackupId && failedBackupIds.has(refBackupId))
      );

      try {
        const savedId = await saveTenantActivity(uid, activity);
        if (savedId) {
          const nextRemaining = remaining.filter(item => String(item.id) !== actId);
          const writeRes = await writePendingActivities(uid, nextRemaining, { deletedIds: [actId] });
          if (writeRes.ok) {
            remaining = nextRemaining;
          } else {
            storageWriteFailed = true;
          }
          const actSource = String(activity.source || '').toLowerCase();
          if (isRejectedBackup) {
            if (refBackupId) await scrubBackupNotificationIntents(uid, refBackupId);
            await removePendingPushIntent(uid, actId);
          } else if (actSource !== 'crm-sync' && actSource !== 'migration') {
            await enqueuePendingPushIntent(uid, activity, activity.meta || {});
          }
        }
      } catch (error) {
        console.error('[Timeline] Failed to sync activity to the tenant audit log:', error);
      }
    }
    S.timelineCloudStatus = remaining.length ? (storageWriteFailed ? 'storage-failed' : 'pending') : 'synced';
    await syncPendingNotificationIntents(uid).catch(() => false);
    return remaining.length === 0;
  })().finally(() => {
    activitySyncPromise = null;
  });

  return activitySyncPromise;
}

export const ActivityType = {
  // Clients
  CLIENT_CREATED: 'CLIENT_CREATED',
  CLIENT_EDITED: 'CLIENT_EDITED',
  CLIENT_DELETED: 'CLIENT_DELETED',
  CLIENTS_STATUS_CLASSIFIED: 'CLIENTS_STATUS_CLASSIFIED',
  GPS_CAPTURED: 'GPS_CAPTURED',

  // Software & Licenses
  PROGRAM_ADDED: 'PROGRAM_ADDED',
  PROGRAM_EDITED: 'PROGRAM_EDITED',
  PROGRAM_VERSION_UPDATED: 'PROGRAM_VERSION_UPDATED',
  PROGRAM_DELETED: 'PROGRAM_DELETED',

  // Issues & Tickets
  ISSUE_ADDED: 'ISSUE_ADDED',
  ISSUE_EDITED: 'ISSUE_EDITED',
  ISSUE_RESOLVED: 'ISSUE_RESOLVED',
  ISSUE_DELETED: 'ISSUE_DELETED',

  // Requirements & Features
  REQUIREMENT_ADDED: 'REQUIREMENT_ADDED',
  REQUIREMENT_EDITED: 'REQUIREMENT_EDITED',
  REQUIREMENT_DELETED: 'REQUIREMENT_DELETED',

  // Contacts & History
  CONTACT_ADDED: 'CONTACT_ADDED',
  CONTACT_DELETED: 'CONTACT_DELETED',

  // Tasks & Follow-ups
  TASK_ADDED: 'TASK_ADDED',
  TASK_UPDATED: 'TASK_UPDATED',
  TASK_COMPLETED: 'TASK_COMPLETED',
  TASK_DELETED: 'TASK_DELETED',

  // Client Credits & Receivables
  CREDIT_ADDED: 'CREDIT_ADDED',
  CREDIT_UPDATED: 'CREDIT_UPDATED',
  CREDIT_PAYMENT_RECORDED: 'CREDIT_PAYMENT_RECORDED',
  CREDIT_DELETED: 'CREDIT_DELETED',

  // Backups & Data
  BACKUP_CREATED: 'BACKUP_CREATED',
  BACKUP_RESTORED: 'BACKUP_RESTORED',
  BACKUP_DELETED: 'BACKUP_DELETED',
  DATA_IMPORTED: 'DATA_IMPORTED',
  DATA_EXPORTED: 'DATA_EXPORTED',

  // Staff & Permissions
  STAFF_ADDED: 'STAFF_ADDED',
  STAFF_EDITED: 'STAFF_EDITED',
  STAFF_DELETED: 'STAFF_DELETED',

  // System
  SYSTEM_PURGE: 'SYSTEM_PURGE'
};

/**
 * Returns Arabic metadata mapping (icon, friendly category name, badge styling class)
 * for rendering the timeline interface with crisp visual polish.
 */
export function getActivityVisuals(type) {
  switch (type) {
    case ActivityType.CLIENT_CREATED:
      return { icon: '👤', label: 'إضافة عميل جديد', category: 'clients', colorClass: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20' };
    case ActivityType.CLIENT_EDITED:
      return { icon: '📝', label: 'تعديل بيانات العميل', category: 'clients', colorClass: 'bg-blue-500/10 text-blue-500 border-blue-500/20' };
    case ActivityType.CLIENT_DELETED:
      return { icon: '🗑️', label: 'حذف العميل', category: 'clients', colorClass: 'bg-rose-500/10 text-rose-500 border-rose-500/20' };
    case ActivityType.CLIENTS_STATUS_CLASSIFIED:
      return { icon: '🧹', label: 'تصفية وتصنيف الزبائن', category: 'clients', colorClass: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20' };
    case ActivityType.GPS_CAPTURED:
      return { icon: '📍', label: 'تحديد الموقع الجغرافي', category: 'clients', colorClass: 'bg-indigo-500/10 text-indigo-500 border-indigo-500/20' };

    case ActivityType.PROGRAM_ADDED:
      return { icon: '📦', label: 'إضافة ترخيص برنامج', category: 'programs', colorClass: 'bg-teal-500/10 text-teal-500 border-teal-500/20' };
    case ActivityType.PROGRAM_EDITED:
      return { icon: '✏️', label: 'تعديل ترخيص برنامج', category: 'programs', colorClass: 'bg-cyan-500/10 text-cyan-500 border-cyan-500/20' };
    case ActivityType.PROGRAM_VERSION_UPDATED:
      return { icon: '🔄', label: 'تحديث إصدار برنامج', category: 'programs', colorClass: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20' };
    case ActivityType.PROGRAM_DELETED:
      return { icon: '🗑️', label: 'حذف ترخيص برنامج', category: 'programs', colorClass: 'bg-rose-500/10 text-rose-500 border-rose-500/20' };

    case ActivityType.ISSUE_ADDED:
      return { icon: '🐛', label: 'تسجيل مشكلة تقنية', category: 'issues', colorClass: 'bg-amber-500/10 text-amber-500 border-amber-500/20' };
    case ActivityType.ISSUE_EDITED:
      return { icon: '🔧', label: 'تعديل تذكرة مشكلة', category: 'issues', colorClass: 'bg-yellow-500/10 text-yellow-500 border-yellow-500/20' };
    case ActivityType.ISSUE_RESOLVED:
      return { icon: '✅', label: 'حل وإغلاق مشكلة', category: 'issues', colorClass: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20' };
    case ActivityType.ISSUE_DELETED:
      return { icon: '❌', label: 'حذف تذكرة مشكلة', category: 'issues', colorClass: 'bg-gray-500/10 text-gray-400 border-gray-500/20' };

    case ActivityType.REQUIREMENT_ADDED:
      return { icon: '💡', label: 'إضافة متطلب أو فكرة', category: 'requirements', colorClass: 'bg-purple-500/10 text-purple-500 border-purple-500/20' };
    case ActivityType.REQUIREMENT_EDITED:
      return { icon: '⚙️', label: 'تعديل متطلب ميزة', category: 'requirements', colorClass: 'bg-fuchsia-500/10 text-fuchsia-500 border-fuchsia-500/20' };
    case ActivityType.REQUIREMENT_DELETED:
      return { icon: '🗑️', label: 'حذف طلب متطلب', category: 'requirements', colorClass: 'bg-rose-500/10 text-rose-500 border-rose-500/20' };

    case ActivityType.CONTACT_ADDED:
      return { icon: '📞', label: 'تسجيل تواصل ومكالمة', category: 'contacts', colorClass: 'bg-sky-500/10 text-sky-500 border-sky-500/20' };
    case ActivityType.CONTACT_DELETED:
      return { icon: '🗑️', label: 'حذف سجل تواصل', category: 'contacts', colorClass: 'bg-rose-500/10 text-rose-500 border-rose-500/20' };

    case ActivityType.TASK_ADDED:
      return { icon: '📋', label: 'إنشاء مهمة متابعة', category: 'tasks', colorClass: 'bg-sky-500/10 text-sky-500 border-sky-500/20' };
    case ActivityType.TASK_UPDATED:
      return { icon: '📝', label: 'تحديث مهمة متابعة', category: 'tasks', colorClass: 'bg-amber-500/10 text-amber-500 border-amber-500/20' };
    case ActivityType.TASK_COMPLETED:
      return { icon: '✅', label: 'إنجاز مهمة متابعة', category: 'tasks', colorClass: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20' };
    case ActivityType.TASK_DELETED:
      return { icon: '🗑️', label: 'حذف مهمة متابعة', category: 'tasks', colorClass: 'bg-rose-500/10 text-rose-500 border-rose-500/20' };

    case ActivityType.CREDIT_ADDED:
      return { icon: '💳', label: 'تسجيل كريدي / مستحق مالي', category: 'credits', colorClass: 'bg-amber-500/10 text-amber-500 border-amber-500/20' };
    case ActivityType.CREDIT_UPDATED:
      return { icon: '✏️', label: 'تحديث بيانات الكريدي', category: 'credits', colorClass: 'bg-blue-500/10 text-blue-500 border-blue-500/20' };
    case ActivityType.CREDIT_PAYMENT_RECORDED:
      return { icon: '💰', label: 'تحصيل دفعة كريدي', category: 'credits', colorClass: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20' };
    case ActivityType.CREDIT_DELETED:
      return { icon: '🗑️', label: 'حذف سجل كريدي', category: 'credits', colorClass: 'bg-rose-500/10 text-rose-500 border-rose-500/20' };

    case ActivityType.BACKUP_CREATED:
      return { icon: '💾', label: 'إنشاء نسخة احتياطية', category: 'backup', colorClass: 'bg-violet-500/10 text-violet-500 border-violet-500/20' };
    case ActivityType.BACKUP_RESTORED:
      return { icon: '🔄', label: 'استرجاع نسخة احتياطية', category: 'backup', colorClass: 'bg-orange-500/10 text-orange-500 border-orange-500/20' };
    case ActivityType.BACKUP_DELETED:
      return { icon: '🗑️', label: 'حذف نسخة احتياطية', category: 'backup', colorClass: 'bg-rose-500/10 text-rose-500 border-rose-500/20' };
    case ActivityType.DATA_IMPORTED:
      return { icon: '📥', label: 'استيراد بيانات', category: 'backup', colorClass: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20' };
    case ActivityType.DATA_EXPORTED:
      return { icon: '📊', label: 'تصدير بيانات أو تقرير', category: 'backup', colorClass: 'bg-blue-500/10 text-blue-500 border-blue-500/20' };

    case ActivityType.STAFF_ADDED:
      return { icon: '👥', label: 'إضافة مستخدم جديد', category: 'staff', colorClass: 'bg-teal-500/10 text-teal-500 border-teal-500/20' };
    case ActivityType.STAFF_EDITED:
      return { icon: '🔑', label: 'تعديل مستخدم وصلاحيات', category: 'staff', colorClass: 'bg-blue-500/10 text-blue-500 border-blue-500/20' };
    case ActivityType.STAFF_DELETED:
      return { icon: '🚫', label: 'حذف حساب مستخدم', category: 'staff', colorClass: 'bg-rose-500/10 text-rose-500 border-rose-500/20' };

    case ActivityType.SYSTEM_PURGE:
      return { icon: '⚠️', label: 'تصفية أو محو بيانات', category: 'system', colorClass: 'bg-red-500/10 text-red-500 border-red-500/20' };

    default:
      return { icon: '⏱️', label: 'إجراء نظام', category: 'system', colorClass: 'bg-slate-500/10 text-slate-400 border-slate-500/20' };
  }
}

/**
 * Logs an activity locally and syncs it to the shared tenant audit log.
 * Automatically attributes the operation to the active staff user name.
 * 
 * @param {number|string|null} clientId Client ID if related
 * @param {string} type One of ActivityType constants
 * @param {string} title Arabic event brief title
 * @param {string} description Full details about what was validated/performed
 * @param {string} source Source of the event ('local' | 'firestore' | 'sync' | 'import' | 'restore')
 * @param {object} meta Optional extra metadata object (e.g. clientName, changes)
 */
export async function logActivity(clientId, type, title, description, source = 'local', meta = {}) {
  const tenantId = (auth && auth.currentUser && auth.currentUser.uid) || (currentUser && currentUser.tenantId) || (currentUser && !currentUser.isEmployee ? currentUser.uid : null) || getActiveTenantId() || 'offline-tenant';

  // Determine user identity reliably without ever assuming GERANT when staff identity is missing
  const activeStaff = currentStaffUser || S.currentStaffUser || null;
  let userName = 'مستخدم النظام';
  let userRole = 'غير محدد';
  let userId = 'unknown_actor';

  if (activeStaff && typeof activeStaff === 'object') {
    const isStaffGerant = String(activeStaff.role || '').toUpperCase() === 'GERANT' ||
      activeStaff.id === 'gerant' ||
      activeStaff.id === 'gerant-1';
    userName = activeStaff.name || activeStaff.fullName || activeStaff.username || 'موظف';
    userRole = activeStaff.department || activeStaff.position || (isStaffGerant ? 'المسؤول العام (Gérant)' : 'فريق العمل');
    userId = String(activeStaff.id || '').trim() || (isStaffGerant ? 'gerant' : 'unknown_actor');
  } else if (currentUser && typeof currentUser === 'object') {
    const explicitStaffId = String(currentUser.employeeId || currentUser.staffId || currentUser.id || '').trim();
    userName = currentUser.displayName || (currentUser.email ? currentUser.email.split('@')[0] : 'مستخدم النظام');
    userRole = currentUser.isEmployee ? (currentUser.department || currentUser.position || 'فريق العمل') : 'حساب المؤسسة';
    userId = explicitStaffId || (currentUser.uid ? `uid:${String(currentUser.uid)}` : 'unknown_actor');
  }

  // Determine target client name if linked
  let clientName = meta?.clientName || '';
  if (!clientName && clientId) {
    const c = (clients || []).find(x => x.id === Number(clientId) || String(x.id) === String(clientId));
    if (c) clientName = c.fullName || c.name || '';
  }

  // Derive category from visuals
  const visuals = getActivityVisuals(type);
  const category = visuals.category || 'system';

  const actId = meta?.activityId ? String(meta.activityId) : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const activity = {
    id: actId,
    clientId: clientId ? Number(clientId) : null,
    clientName,
    type,
    category,
    title,
    description,
    timestamp: new Date().toISOString(),
    userName,
    userRole,
    userId: String(userId),
    actorUid: tenantId,
    actorEmail: (auth && auth.currentUser && auth.currentUser.email) || currentUser?.email || '',
    source,
    meta: meta || {}
  };

  // 1. Reactive in-memory state update
  if (!Array.isArray(S.globalActivities)) {
    S.globalActivities = [];
  }
  S.globalActivities = [activity, ...S.globalActivities.filter(a => String(a.id) !== String(actId))];
  if (S.selId && Number(activity.clientId) === Number(S.selId)) {
    if (!Array.isArray(S.clientActivities)) S.clientActivities = [];
    S.clientActivities = [activity, ...S.clientActivities.filter(a => String(a.id) !== String(actId))];
  }

  // 2. Persist durable push notification intent BEFORE async cloud dispatch (for live CRM actions),
  //    EXCEPT when backup mirror permanently failed or notifications are suppressed for this entry.
  let savedId = activity.id;
  const refBackupId = String(meta?.backupId || '').trim();
  const isBackupEvent = type === ActivityType.BACKUP_CREATED || type === ActivityType.BACKUP_RESTORED;
  let hasBackupPermanentFail = Boolean(meta?.backupMirrorPermanentError);
  let hasPendingBackupMirrorHydrated = false;
  if (isBackupEvent && refBackupId && tenantId && tenantId !== 'offline-tenant') {
    const [failedMirrorsList, pendingMirrorsList] = await Promise.all([
      hydrateDurableQueue(
        `${FAILED_BACKUP_MIRRORS_PREFIX}${tenantId}`,
        inMemoryFailedBackupMirrors.get(tenantId) || [],
        (it) => it?.backupId
      ),
      hydrateDurableQueue(
        `${PENDING_BACKUP_MIRRORS_PREFIX}${tenantId}`,
        inMemoryPendingBackupMirrors.get(tenantId) || [],
        (it) => it?.backupId
      )
    ]);
    if (failedMirrorsList.some((b) => String(b?.backupId) === refBackupId)) {
      hasBackupPermanentFail = true;
    }
    hasPendingBackupMirrorHydrated = pendingMirrorsList.some((b) => b && String(b.backupId) === refBackupId);
  }
  const isNotificationEligible =
    Boolean(tenantId) &&
    tenantId !== 'offline-tenant' &&
    source !== 'crm-sync' &&
    source !== 'migration' &&
    !hasBackupPermanentFail &&
    !meta?.skipPushNotification;

  let intentPersistFailed = false;
  if (isNotificationEligible) {
    const fallbackPromise = enqueuePendingPushIntentFast(tenantId, activity, meta || {});
    if (fallbackPromise) {
      const intentRes = await fallbackPromise;
      if (!intentRes?.ok) {
        intentPersistFailed = true;
      }
    }
  }

  // 3. Direct Online Cloud Persistence to Cloud Firestore (with durable offline fallback)
  if (tenantId && tenantId !== 'offline-tenant') {
    const isBrowserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const hasPendingMirror = Boolean(
      isBackupEvent &&
      refBackupId &&
      (hasPendingBackupMirrorHydrated || readPendingBackupMirrors(tenantId).some((b) => b && String(b.backupId) === refBackupId))
    );

    if (isBrowserOffline || hasPendingMirror) {
      S.timelineCloudStatus = 'pending';
    } else {
      try {
        const saved = await saveTenantActivity(tenantId, activity);
        if (saved) {
          S.timelineCloudStatus = 'synced';
          savedId = saved;
          const memOrLs = readPendingActivities(tenantId);
          if (memOrLs.some((a) => a && String(a.id) === String(activity.id))) {
            const currentPending = await hydrateDurableQueue(
              `${PENDING_ACTIVITIES_PREFIX}${tenantId}`,
              inMemoryPendingActivities.get(tenantId) || [],
              (it) => it?.id
            );
            const remainingPending = currentPending.filter(
              (a) => a && String(a.id) !== String(activity.id)
            );
            await writePendingActivities(tenantId, remainingPending, { deletedIds: [String(activity.id)] });
          }
        } else {
          S.timelineCloudStatus = 'pending';
        }
      } catch (err) {
        console.error("[Timeline] Direct online cloud write notice:", err);
        S.timelineCloudStatus = 'pending';
      }
    }

    if (S.timelineCloudStatus === 'pending') {
      const pending = await hydrateDurableQueue(
        `${PENDING_ACTIVITIES_PREFIX}${tenantId}`,
        inMemoryPendingActivities.get(tenantId) || [],
        (it) => it?.id
      );
      if (!pending.some((a) => a && String(a.id) === String(activity.id))) {
        const actWriteRes = await writePendingActivities(tenantId, [...pending, activity]);
        if (!actWriteRes?.ok || intentPersistFailed) {
          S.timelineCloudStatus = 'storage-failed';
          await removePendingPushIntent(tenantId, activity.id).catch(() => {});
        }
      } else if (intentPersistFailed) {
        S.timelineCloudStatus = 'storage-failed';
      }
    }
  } else {
    S.timelineCloudStatus = 'local-only';
  }

  // 4. Dispatch permission-scoped In-App & OS Web Push notification ONLY after activity exists in Firestore,
  // and clear the persisted push intent ONLY on confirmed dispatch or permanent 4xx rejection.
  if (isNotificationEligible && S.timelineCloudStatus === 'synced') {
    try {
      const dispatchRes = await dispatchNotificationFromActivity(activity, {
        ...(meta || {}),
        detailed: true
      });
      if (dispatchRes && (dispatchRes.ok || dispatchRes.permanentFailure)) {
        await removePendingPushIntent(tenantId, activity.id);
      }
    } catch (err) {
      console.warn('[Push] Activity notification dispatch notice:', err);
    }
  }

  console.log(`[Timeline] Logged event #${savedId} [${type}] by ${userName} (${userId}) under tenant ${tenantId}`);
  return savedId;
}

/**
 * Fetches all timeline activities for a single client (Kept intact for client profile!).
 * 
 * @param {number|string} clientId Client ID
 * @returns {Promise<Array>} Sorted activities (newest first)
 */
export async function getTimeline(clientId) {
  if (!hasPermission('clients.view_timeline')) return [];
  const canViewCredits = hasPermission('credits.view');
  const sanitizeVisibility = (items) => (canViewCredits
    ? items
    : items.filter(a => a && a.category !== 'credits' && !String(a.type || '').startsWith('CREDIT_')));

  if (!currentUser) {
    // Check in-memory state if offline
    if (Array.isArray(S.globalActivities)) {
      const list = S.globalActivities
        .filter(a => Number(a.clientId) === Number(clientId))
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
      return sanitizeVisibility(list);
    }
    return [];
  }
  try {
    const cloudList = await getTenantActivities(currentUser.uid, clientId);
    let inMemList = [];
    const stateList = Array.isArray(S.globalActivities)
      ? S.globalActivities.filter(activity => Number(activity.clientId) === Number(clientId))
      : [];
    return sanitizeVisibility(mergeActivities(cloudList || [], inMemList || [], stateList));
  } catch (err) {
    console.error(`[Timeline] Failed to get activities for client ${clientId}:`, err);
    return [];
  }
}

/**
 * Loads all CRM-wide activities directly from Cloud Firestore for the Global Timeline view.
 */
export async function loadGlobalActivities() {
  const tenantId = (auth && auth.currentUser && auth.currentUser.uid) || (currentUser && currentUser.tenantId) || currentUser?.uid || getActiveTenantId() || 'offline-tenant';
  if (typeof globalThis !== 'undefined' && globalThis.__progilicFirestoreQuotaExceeded) {
    S.timelineCloudStatus = 'partial';
    return S.globalActivities || [];
  }
  if (tenantId && tenantId !== 'offline-tenant') await migrateLocalActivities(tenantId);
  try {
    let cloudActivities = [];
    if (tenantId && tenantId !== 'offline-tenant') {
      const fetched = await getTenantActivities(tenantId);
      if (fetched === null) {
        S.timelineCloudStatus = 'partial';
        return S.globalActivities || [];
      }
      cloudActivities = fetched;
      S.timelineCloudStatus = Array.isArray(cloudActivities) ? 'synced' : 'partial';
    }

    let inMemActivities = [];

    let merged = mergeActivities(inMemActivities || [], cloudActivities || []);
    S.globalActivities = merged;

    if (
      tenantId &&
      tenantId !== 'offline-tenant' &&
      !autoSyncedServicesTenants.has(tenantId) &&
      !backfillBlockedByPermissionTenants.has(tenantId) &&
      !(typeof globalThis !== 'undefined' && globalThis.__progilicFirestoreQuotaExceeded)
    ) {
      autoSyncedServicesTenants.add(tenantId);
      const oldestCloudTimestamp = (cloudActivities.length > 0)
        ? cloudActivities.reduce((minTs, act) => {
            const ts = String(act?.timestamp || '');
            return ts && (!minTs || ts < minTs) ? ts : minTs;
          }, '')
        : '';
      const generated = await syncCrmServicesToTimeline(tenantId, {
        cutoffTimestamp: oldestCloudTimestamp,
        syncToCloud: true,
        maxUploads: 50
      });
      if (generated && generated.length > 0) {
        merged = mergeActivities(generated, merged);
        S.globalActivities = merged;
      }
    }

    return merged;
  } catch (err) {
    console.warn("Notice loading global activities:", err);
    S.timelineCloudStatus = 'partial';
    return S.globalActivities || [];
  }
}

/**
 * Extracts and synchronizes all existing CRM services, software licenses,
 * support tickets, client registrations, and contacts into the Global Timeline.
 * Ensures services for Today, Yesterday, and Day Before Yesterday (as well as historical dates)
 * are fully populated and backed up to Cloud Firestore.
 */
export async function syncCrmServicesToTimeline(
  uid = (auth && auth.currentUser && auth.currentUser.uid) || currentUser?.tenantId || currentUser?.uid || getActiveTenantId(),
  options = {}
) {
  if (!uid) return [];
  if (backfillBlockedByPermissionTenants.has(uid)) return [];
  if (typeof globalThis !== 'undefined' && globalThis.__progilicFirestoreQuotaExceeded) return [];
  const currentClients = Array.isArray(clients) ? clients : [];
  if (currentClients.length === 0) return [];

  const cutoffTimestamp = String(options?.cutoffTimestamp || '');
  const existingActivities = Array.isArray(S.globalActivities) ? S.globalActivities : [];
  const existingIds = new Set(existingActivities.map(a => String(a.id)));
  if (!attemptedSyncActivityIdsByTenant.has(uid)) {
    attemptedSyncActivityIdsByTenant.set(uid, new Set());
  }
  const attemptedIds = attemptedSyncActivityIdsByTenant.get(uid);

  const generated = [];
  let itemCounter = 0;

  function deterministicOffset(seedVal) {
    const str = String(seedVal || '0');
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = ((hash * 31) + str.charCodeAt(i)) >>> 0;
    }
    return hash;
  }

  function toIsoTimestamp(dateVal, fallbackId) {
    if (dateVal && String(dateVal).includes('T')) {
      const d = new Date(dateVal);
      if (!Number.isNaN(d.getTime())) return d.toISOString();
    }
    if (dateVal && /^\d{4}-\d{2}-\d{2}$/.test(String(dateVal).trim())) {
      const cleanDate = String(dateVal).trim();
      const offset = deterministicOffset(fallbackId);
      const hour = 9 + (offset % 8);
      const minute = (offset * 17) % 60;
      return `${cleanDate}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00.000Z`;
    }
    const numId = Number(fallbackId);
    if (Number.isFinite(numId) && numId >= 1577836800000 && numId <= 4102444800000) {
      return new Date(numId).toISOString();
    }
    return null;
  }

  for (const c of currentClients) {
    if (!c || !c.id) continue;
    const clientName = c.fullName || c.name || `عميل #${c.id}`;

    // 1. Client Creation / Registration service
    const clientActId = `act_client_${c.id}`;
    const clientAlreadyLogged = existingIds.has(clientActId) || existingActivities.some(a =>
      a && Number(a.clientId) === Number(c.id) && a.type === ActivityType.CLIENT_CREATED
    );
    if (!clientAlreadyLogged) {
      const ts = toIsoTimestamp(c.startDate, c.id, itemCounter + 1);
      if (ts) {
        itemCounter++;
        generated.push({
          id: clientActId,
          clientId: Number(c.id),
          clientName,
          type: ActivityType.CLIENT_CREATED,
          category: 'clients',
          title: `تسجيل واعتماد العميل (${clientName})`,
          description: `تسجيل العميل في نظام PROGILIC CRM بنشاط: ${c.businessType || 'عام'} - ${c.businessField || ''}، الولاية: ${c.wilaya || 'غير محدد'}.`,
          timestamp: ts,
          userName: 'المسؤول العام',
          userRole: 'الإدارة العامة (Gérant)',
          userId: 'gerant',
          actorUid: uid,
          actorEmail: currentUser?.email || '',
          source: 'crm-sync'
        });
        existingIds.add(clientActId);
      }
    }

    // 2. Program Services (الخدمات والبرمجيات المرخصة)
    if (Array.isArray(c.programs)) {
      c.programs.forEach((p, pIdx) => {
        if (!p) return;
        const progId = p.id || `p_${pIdx}`;
        const progActId = `act_prog_${c.id}_${progId}`;
        const alreadyLogged = existingIds.has(progActId) || existingActivities.some(a =>
          a &&
          Number(a.clientId) === Number(c.id) &&
          (a.type === ActivityType.PROGRAM_ADDED || a.type === ActivityType.PROGRAM_EDITED) &&
          (
            (a.meta?.programId !== undefined && String(a.meta.programId) === String(progId)) ||
            (p.programName && String(a.description || '').includes(`"${p.programName}"`))
          )
        );
        if (!alreadyLogged) {
          const ts = toIsoTimestamp(p.startDate || c.startDate, p.id, itemCounter + 1);
          if (ts) {
            itemCounter++;
            generated.push({
              id: progActId,
              clientId: Number(c.id),
              clientName,
              type: ActivityType.PROGRAM_ADDED,
              category: 'programs',
              title: `خدمة ترخيص برنامج: ${p.programName || 'برنامج PROGILIC'}`,
              description: `تقديم وتثبيت خدمة برمجية "${p.programName || 'برنامج'}" للعميل ${clientName} - المنصة: ${p.platform || 'Desktop'} - نوع الخدمة: ${p.type || 'تجاري'} - أجهزة مرخصة: ${p.installationsCount || 1} محطة ${p.startDate ? `(البداية: ${p.startDate})` : ''}.`,
              timestamp: ts,
              userName: 'المسؤول العام',
              userRole: 'الإدارة العامة (Gérant)',
              userId: 'gerant',
              actorUid: uid,
              actorEmail: currentUser?.email || '',
              source: 'crm-sync',
              meta: {
                programId: progId,
                programName: p.programName || '',
                platform: p.platform || 'Desktop',
                type: p.type || 'تجاري',
                version: p.version || '',
                installationsCount: Number(p.installationsCount) || 1,
                startDate: p.startDate || '',
                endDate: ''
              }
            });
            existingIds.add(progActId);
          }
        }
      });
    }

    // 3. Technical Support & Issue Services (خدمات الصيانة والدعم الفني)
    if (Array.isArray(c.issues)) {
      c.issues.forEach((iss, iIdx) => {
        if (!iss) return;
        const issueId = iss.id || `iss_${iIdx}`;
        const issueActId = `act_issue_${c.id}_${issueId}`;
        const isResolved = iss.status === 'محلول' || iss.status === 'مغلق';
        const alreadyLogged = existingIds.has(issueActId) || existingActivities.some(a =>
          a &&
          Number(a.clientId) === Number(c.id) &&
          (a.type === ActivityType.ISSUE_ADDED || a.type === ActivityType.ISSUE_RESOLVED) &&
          (
            (a.meta?.issueId !== undefined && String(a.meta.issueId) === String(issueId)) ||
            (iss.title && String(a.description || a.title || '').includes(iss.title))
          )
        );
        if (!alreadyLogged) {
          const ts = toIsoTimestamp(iss.date, iss.id, itemCounter + 1);
          if (ts) {
            itemCounter++;
            generated.push({
              id: issueActId,
              clientId: Number(c.id),
              clientName,
              type: isResolved ? ActivityType.ISSUE_RESOLVED : ActivityType.ISSUE_ADDED,
              category: 'issues',
              title: `خدمة صيانة ودعم فني: ${iss.title || 'تذكرة دعم'}`,
              description: `معالجة مشكلة "${iss.title || 'دعم فني'}" للعميل ${clientName} - الأولوية: ${iss.priority || 'متوسطة'} - الحالة: ${iss.status || 'مفتوح'} ${iss.solution ? `(الحل المعتمد: ${iss.solution})` : ''}.`,
              timestamp: ts,
              userName: 'المسؤول العام',
              userRole: 'الإدارة العامة (Gérant)',
              userId: 'gerant',
              actorUid: uid,
              actorEmail: currentUser?.email || '',
              source: 'crm-sync',
              meta: { issueId }
            });
            existingIds.add(issueActId);
          }
        }
      });
    }

    // 4. Contact & Field Calls (خدمات التواصل والزيارات)
    if (Array.isArray(c.contactHistory)) {
      c.contactHistory.forEach((ch, chIdx) => {
        if (!ch) return;
        const contactId = ch.id || `ch_${chIdx}`;
        const contactActId = `act_contact_${c.id}_${contactId}`;
        const alreadyLogged = existingIds.has(contactActId) || existingActivities.some(a =>
          a &&
          Number(a.clientId) === Number(c.id) &&
          a.type === ActivityType.CONTACT_ADDED &&
          (
            (a.meta?.contactId !== undefined && String(a.meta.contactId) === String(contactId)) ||
            (ch.note && String(a.description || '').includes(ch.note) && (!ch.date || String(a.timestamp || '').startsWith(ch.date)))
          )
        );
        if (!alreadyLogged) {
          const ts = toIsoTimestamp(ch.date || c.lastContact, ch.id, itemCounter + 1);
          if (ts) {
            itemCounter++;
            generated.push({
              id: contactActId,
              clientId: Number(c.id),
              clientName,
              type: ActivityType.CONTACT_ADDED,
              category: 'contacts',
              title: `خدمة تواصل ومتابعة: ${clientName}`,
              description: `تسجيل تواصل مع العميل ${clientName}: "${ch.note || 'متابعة دورية'}" بتاريخ ${ch.date || ''}.`,
              timestamp: ts,
              userName: 'المسؤول العام',
              userRole: 'الإدارة العامة (Gérant)',
              userId: 'gerant',
              actorUid: uid,
              actorEmail: currentUser?.email || '',
              source: 'crm-sync',
              meta: { contactId }
            });
            existingIds.add(contactActId);
          }
        }
      });
    }

    // 5. Requirements & Feature Requests (طلبات التطوير والخدمات الخاصة)
    if (Array.isArray(c.requirements)) {
      c.requirements.forEach((req, rIdx) => {
        if (!req) return;
        const reqId = req.id || `r_${rIdx}`;
        const reqActId = `act_req_${c.id}_${reqId}`;
        const alreadyLogged = existingIds.has(reqActId) || existingActivities.some(a =>
          a &&
          Number(a.clientId) === Number(c.id) &&
          a.type === ActivityType.REQUIREMENT_ADDED &&
          (
            (a.meta?.reqId !== undefined && String(a.meta.reqId) === String(reqId)) ||
            (req.title && String(a.description || a.title || '').includes(req.title))
          )
        );
        if (!alreadyLogged) {
          const ts = toIsoTimestamp(req.date, req.id, itemCounter + 1);
          if (ts) {
            itemCounter++;
            generated.push({
              id: reqActId,
              clientId: Number(c.id),
              clientName,
              type: ActivityType.REQUIREMENT_ADDED,
              category: 'requirements',
              title: `طلب ميزة وخدمة تطوير: ${req.title || 'ميزة جديدة'}`,
              description: `طلب خدمة تطوير وإضافة ميزة "${req.title || 'ميزة'}" للعميل ${clientName} - الأولوية: ${req.priority || 'متوسطة'} - الحالة: ${req.status || 'مقترح'}.`,
              timestamp: ts,
              userName: 'المسؤول العام',
              userRole: 'الإدارة العامة (Gérant)',
              userId: 'gerant',
              actorUid: uid,
              actorEmail: currentUser?.email || '',
              source: 'crm-sync',
              meta: { reqId }
            });
            existingIds.add(reqActId);
          }
        }
      });
    }
  }

  const toSync = generated.filter(act => {
    const idStr = String(act.id);
    if (attemptedIds.has(idStr)) return false;
    if (cutoffTimestamp && String(act.timestamp || '') < cutoffTimestamp) return false;
    return true;
  });

  if (toSync.length > 0) {
    S.globalActivities = mergeActivities(toSync, S.globalActivities || []);

    const allowCloudSync = options?.syncToCloud !== false && !options?.inMemoryOnly;
    const maxUploads = Number(options?.maxUploads ?? 20);

    if (allowCloudSync && maxUploads > 0 && !backfillBlockedByPermissionTenants.has(uid)) {
      let uploadedCount = 0;
      for (const act of toSync) {
        if (uploadedCount >= maxUploads) break;
        attemptedIds.add(String(act.id));
        if (typeof navigator !== 'undefined' && navigator.onLine === false) break;
        if (typeof globalThis !== 'undefined' && globalThis.__progilicFirestoreQuotaExceeded) break;
        if (backfillBlockedByPermissionTenants.has(uid)) break;

        try {
          await saveTenantActivity(uid, act, { onlyIfMissing: true });
          uploadedCount++;
        } catch (err) {
          const code = String(err?.code || err?.classification || '').toLowerCase();
          if (code === 'permission-denied' || code === 'resource-exhausted' || code === 'unauthenticated') {
            if (code === 'permission-denied') {
              backfillBlockedByPermissionTenants.add(uid);
              console.warn('[Timeline] Stopping background service sync due to Firestore permission rules for existing immutable records.');
            }
            break;
          }
          console.warn("[Timeline] Cloud upload notice for generated service:", err);
          break;
        }
      }
    }

    if (typeof window !== 'undefined' && window.R) {
      window.R();
    }
  }

  return toSync;
}


/**
 * PROGILIC CRM v3 — Durable Offline Queue Storage Layer
 *
 * Persists per-tenant offline queues (`pendingBackupMirrors`, `pendingActivities`, `pendingPushIntents`)
 * using synchronous `localStorage` primary storage with automatic IndexedDB fallback when `localStorage`
 * is full (`QuotaExceededError`) or unavailable.
 *
 * Guarantees:
 *  - Never falsely reports `ok: true` when persistence fails.
 *  - Exposes explicit error/quota metadata and surfaces a throttled user warning when all durable stores fail.
 *  - Keeps data strictly keyed per tenant (`uid`) and never clears queues on logout or account switch.
 */

import { S } from '../state/store.js';
import { showToast } from '../utils/toast.js';

export const DURABLE_IDB_NAME = 'progilic_push_durable_queues_v1';
export const DURABLE_IDB_STORE = 'queues';
export const DURABLE_IDB_VERSION = 1;
const META_SUFFIX = ':__meta_v1';

let lastStorageWarningAtMs = 0;
const inMemoryMetaByKey = new Map();

function getMetaKey(storageKey) {
  return `${String(storageKey || '')}${META_SUFFIX}`;
}

export function resetDurableQueueMemoryForTests(storageKey = null) {
  if (storageKey) {
    inMemoryMetaByKey.delete(storageKey);
    return;
  }
  inMemoryMetaByKey.clear();
}

function defaultIdSelector(item) {
  if (!item || typeof item !== 'object') return '';
  return String(item.activityId || item.backupId || item.id || '').trim();
}

function getSafeLocalStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function getSafeIndexedDB() {
  try {
    return typeof indexedDB !== 'undefined' ? indexedDB : null;
  } catch {
    return null;
  }
}

export function isQuotaExceededError(err) {
  if (!err) return false;
  const name = String(err.name || '');
  const code = Number(err.code || 0);
  const msg = String(err.message || '').toLowerCase();
  return (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    code === 22 ||
    code === 1014 ||
    msg.includes('quota')
  );
}

function normalizeQueueMeta(raw) {
  if (!raw || typeof raw !== 'object') {
    return { rev: 0, itemRevs: {}, tombstones: {}, idbHasData: false, idbStateRev: 0 };
  }
  const rev = Number.isFinite(Number(raw.rev)) ? Math.max(0, Math.floor(Number(raw.rev))) : 0;
  const idbStateRev = Number.isFinite(Number(raw.idbStateRev))
    ? Math.max(0, Math.floor(Number(raw.idbStateRev)))
    : 0;
  const itemRevs = {};
  if (raw.itemRevs && typeof raw.itemRevs === 'object') {
    for (const [k, v] of Object.entries(raw.itemRevs)) {
      const cleanK = String(k || '').trim();
      const numV = Number(v);
      if (cleanK && Number.isFinite(numV) && numV > 0) {
        itemRevs[cleanK] = Math.floor(numV);
      }
    }
  }
  const tombstones = {};
  if (raw.tombstones && typeof raw.tombstones === 'object') {
    for (const [k, v] of Object.entries(raw.tombstones)) {
      const cleanK = String(k || '').trim();
      const numV = Number(v);
      if (cleanK && Number.isFinite(numV) && numV > 0) {
        tombstones[cleanK] = Math.floor(numV);
      }
    }
  }
  return {
    rev,
    itemRevs,
    tombstones,
    idbHasData: Boolean(raw.idbHasData),
    idbStateRev
  };
}

function mergeQueueMetas(...metas) {
  let rev = 0;
  const itemRevs = {};
  const tombstones = {};
  let bestIdbStateRev = -1;
  let idbHasData = false;

  for (const raw of metas) {
    if (!raw) continue;
    const m = normalizeQueueMeta(raw);
    if (m.rev > rev) rev = m.rev;
    for (const [k, v] of Object.entries(m.itemRevs)) {
      if (!itemRevs[k] || v > itemRevs[k]) itemRevs[k] = v;
    }
    for (const [k, v] of Object.entries(m.tombstones)) {
      if (!tombstones[k] || v > tombstones[k]) tombstones[k] = v;
    }
    if (m.idbStateRev > bestIdbStateRev) {
      bestIdbStateRev = m.idbStateRev;
      idbHasData = m.idbHasData;
    } else if (m.idbStateRev === bestIdbStateRev && m.idbHasData) {
      idbHasData = true;
    }
  }

  return {
    rev,
    itemRevs,
    tombstones,
    idbHasData,
    idbStateRev: Math.max(0, bestIdbStateRev)
  };
}

function isItemSuppressedByTombstone(itemId, meta) {
  const cleanId = String(itemId || '').trim();
  if (!cleanId || !meta) return false;
  const tombRev = Number(meta.tombstones?.[cleanId] || 0);
  if (tombRev <= 0) return false;
  const itemRev = Number(meta.itemRevs?.[cleanId] || 0);
  return itemRev <= tombRev;
}

function openDurableQueueDb() {
  const idb = getSafeIndexedDB();
  if (!idb) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    try {
      const req = idb.open(DURABLE_IDB_NAME, DURABLE_IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (db && !db.objectStoreNames.contains(DURABLE_IDB_STORE)) {
          db.createObjectStore(DURABLE_IDB_STORE, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IDB_OPEN_FAILED'));
      req.onblocked = () => reject(new Error('IDB_OPEN_BLOCKED'));
    } catch (err) {
      reject(err);
    }
  });
}

async function readRecordFromIdb(key) {
  let db = null;
  try {
    db = await openDurableQueueDb();
    if (!db) return { ok: false, record: null, error: 'IDB_UNAVAILABLE' };
    const result = await new Promise((resolve, reject) => {
      const tx = db.transaction(DURABLE_IDB_STORE, 'readonly');
      const store = tx.objectStore(DURABLE_IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error('IDB_READ_FAILED'));
      tx.onerror = () => reject(tx.error || new Error('IDB_READ_TX_FAILED'));
      tx.onabort = () => reject(tx.error || new Error('IDB_READ_TX_ABORTED'));
    });
    return { ok: true, record: result };
  } catch (err) {
    return { ok: false, record: null, error: err?.message || String(err || 'IDB_READ_ERROR') };
  } finally {
    try { db?.close?.(); } catch {}
  }
}

async function readFromIdb(storageKey) {
  const res = await readRecordFromIdb(storageKey);
  return {
    ok: res.ok,
    items: Array.isArray(res.record?.items) ? res.record.items : null,
    error: res.error || ''
  };
}

async function readMetaFromIdb(storageKey) {
  const res = await readRecordFromIdb(getMetaKey(storageKey));
  return {
    ok: res.ok,
    meta: res.record?.meta ? normalizeQueueMeta(res.record.meta) : null,
    error: res.error || ''
  };
}

async function writeToIdb(storageKey, items) {
  let db = null;
  try {
    db = await openDurableQueueDb();
    if (!db) return { ok: false, error: 'IDB_UNAVAILABLE' };
    await new Promise((resolve, reject) => {
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        reject(err);
      };
      const succeed = () => {
        if (settled) return;
        settled = true;
        resolve(true);
      };
      const tx = db.transaction(DURABLE_IDB_STORE, 'readwrite');
      const store = tx.objectStore(DURABLE_IDB_STORE);
      tx.oncomplete = succeed;
      tx.onerror = () => fail(tx.error || new Error('IDB_WRITE_FAILED'));
      tx.onabort = () => fail(tx.error || new Error('IDB_WRITE_ABORTED'));
      const req = (!Array.isArray(items) || items.length === 0)
        ? store.delete(storageKey)
        : store.put({
            key: storageKey,
            items,
            updatedAt: new Date().toISOString()
          });
      if (req && typeof req === 'object') {
        req.onerror = () => fail(req.error || new Error('IDB_OP_FAILED'));
      }
    });
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      quotaExceeded: isQuotaExceededError(err),
      error: err?.message || String(err || 'IDB_WRITE_ERROR')
    };
  } finally {
    try { db?.close?.(); } catch {}
  }
}

async function writeMetaToIdb(storageKey, meta) {
  const metaKey = getMetaKey(storageKey);
  let db = null;
  try {
    db = await openDurableQueueDb();
    if (!db) return { ok: false, error: 'IDB_UNAVAILABLE' };
    await new Promise((resolve, reject) => {
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        reject(err);
      };
      const succeed = () => {
        if (settled) return;
        settled = true;
        resolve(true);
      };
      const tx = db.transaction(DURABLE_IDB_STORE, 'readwrite');
      const store = tx.objectStore(DURABLE_IDB_STORE);
      tx.oncomplete = succeed;
      tx.onerror = () => fail(tx.error || new Error('IDB_META_WRITE_FAILED'));
      tx.onabort = () => fail(tx.error || new Error('IDB_META_WRITE_ABORTED'));
      const req = (!meta)
        ? store.delete(metaKey)
        : store.put({
            key: metaKey,
            meta,
            updatedAt: new Date().toISOString()
          });
      if (req && typeof req === 'object') {
        req.onerror = () => fail(req.error || new Error('IDB_META_OP_FAILED'));
      }
    });
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      quotaExceeded: isQuotaExceededError(err),
      error: err?.message || String(err || 'IDB_META_WRITE_ERROR')
    };
  } finally {
    try { db?.close?.(); } catch {}
  }
}

function readMetaLocalSync(storageKey) {
  const storage = getSafeLocalStorage();
  if (!storage) return { ok: false, meta: null };
  try {
    const raw = storage.getItem(getMetaKey(storageKey));
    if (!raw) return { ok: true, meta: null };
    return { ok: true, meta: normalizeQueueMeta(JSON.parse(raw)) };
  } catch {
    return { ok: false, meta: null };
  }
}

function writeMetaLocalSync(storageKey, meta) {
  const storage = getSafeLocalStorage();
  if (!storage) return { ok: false, quotaExceeded: false, error: 'LOCAL_STORAGE_UNAVAILABLE' };
  const metaKey = getMetaKey(storageKey);
  try {
    if (!meta) {
      storage.removeItem(metaKey);
    } else {
      storage.setItem(metaKey, JSON.stringify(meta));
    }
    return { ok: true, quotaExceeded: false, error: '' };
  } catch (err) {
    return {
      ok: false,
      quotaExceeded: isQuotaExceededError(err),
      error: err?.message || String(err || 'LOCAL_STORAGE_META_WRITE_FAILED')
    };
  }
}

export function readDurableQueueMeta(storageKey) {
  const mem = inMemoryMetaByKey.get(storageKey) || null;
  const ls = readMetaLocalSync(storageKey).meta;
  return mergeQueueMetas(mem, ls);
}

/**
 * Synchronously updates metadata revision for active items written via `writeQueueLocalSync`
 * so re-added items supersede older tombstones immediately.
 */
export function recordLocalQueueMetaSync(storageKey, list, idSelector = defaultIdSelector) {
  const normalized = Array.isArray(list) ? list : [];
  const resolveId = typeof idSelector === 'function' ? idSelector : defaultIdSelector;
  const current = mergeQueueMetas(inMemoryMetaByKey.get(storageKey), readMetaLocalSync(storageKey).meta);
  const nextRev = current.rev + 1;
  const nextItemRevs = { ...current.itemRevs };
  const nextTombstones = { ...current.tombstones };

  for (const item of normalized) {
    const id = String(resolveId(item) || '').trim();
    if (!id) continue;
    const minLiveRev = Math.max(nextItemRevs[id] || 0, (nextTombstones[id] || 0) + 1, nextRev);
    nextItemRevs[id] = minLiveRev;
  }

  const nextMeta = {
    rev: nextRev,
    itemRevs: nextItemRevs,
    tombstones: nextTombstones,
    idbHasData: current.idbHasData,
    idbStateRev: current.idbStateRev
  };
  inMemoryMetaByKey.set(storageKey, nextMeta);
  const metaRes = writeMetaLocalSync(storageKey, nextMeta);
  return { ...metaRes, meta: nextMeta };
}

export function mergeQueueItemsById(primaryList, secondaryList, idSelector) {
  const resolveId = typeof idSelector === 'function' ? idSelector : defaultIdSelector;
  const merged = new Map();
  const addList = (arr) => {
    if (!Array.isArray(arr)) return;
    for (const item of arr) {
      if (!item || typeof item !== 'object') continue;
      const key = String(resolveId(item) || '').trim();
      if (!key) continue;
      merged.set(key, item);
    }
  };
  addList(secondaryList);
  addList(primaryList);
  return Array.from(merged.values());
}

/**
 * Synchronous primary write to localStorage with explicit error diagnostics.
 * Never returns `true` when `localStorage.setItem` throws.
 */
export function writeQueueLocalSync(storageKey, list) {
  const normalized = Array.isArray(list) ? list : [];
  const storage = getSafeLocalStorage();
  if (!storage) {
    return { ok: false, quotaExceeded: false, error: 'LOCAL_STORAGE_UNAVAILABLE' };
  }
  try {
    if (normalized.length === 0) {
      storage.removeItem(storageKey);
    } else {
      storage.setItem(storageKey, JSON.stringify(normalized));
    }
    return { ok: true, quotaExceeded: false, error: '' };
  } catch (err) {
    return {
      ok: false,
      quotaExceeded: isQuotaExceededError(err),
      error: err?.message || String(err || 'LOCAL_STORAGE_WRITE_FAILED')
    };
  }
}

export function readQueueLocalSync(storageKey) {
  const storage = getSafeLocalStorage();
  if (!storage) return { ok: false, items: null };
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) return { ok: true, items: null };
    const parsed = JSON.parse(raw);
    return { ok: true, items: Array.isArray(parsed) ? parsed : null };
  } catch {
    return { ok: false, items: null };
  }
}

function surfaceQueueStorageError(errMsg, quotaExceeded) {
  S.pendingQueueStorageError = errMsg || 'DURABLE_QUEUE_PERSIST_FAILED';
  const now = Date.now();
  if (now - lastStorageWarningAtMs > 15_000) {
    lastStorageWarningAtMs = now;
    try {
      const msg = quotaExceeded
        ? 'امتلأت مساحة التخزين المحلية للمتصفح؛ تعذر حفظ بعض العمليات المعلقة على القرص. أبقِ الصفحة مفتوحة حتى تعود المزامنة.'
        : 'تعذر حفظ العمليات المعلقة في التخزين الدائم للمتصفح؛ تبقى محفوظة مؤقتاً في الذاكرة حتى تعود المزامنة.';
      showToast(msg, 'error', 6500);
    } catch {}
  }
}

/**
 * Durable write with versioned tombstones & store-residency tracking:
 *  - Detects removed IDs (via prior LS/IDB/meta IDs and optional explicit `deletedIds`) and records monotonic tombstones.
 *  - Whenever deletions occur OR IndexedDB previously held data, updates/deletes IndexedDB as well instead of skipping it.
 *  - NEVER reports `ok: true` for deletion merely because `localStorage.removeItem` succeeded if a stale IndexedDB copy
 *    may remain without a durably persisted tombstone suppressing it!
 */
export async function persistQueueDurably(
  storageKey,
  list,
  { mirrorToIdb = false, idSelector = defaultIdSelector, deletedIds = [] } = {}
) {
  const normalized = Array.isArray(list) ? list : [];
  const resolveId = typeof idSelector === 'function' ? idSelector : defaultIdSelector;

  // Snapshot existing store contents & metadata before mutating so deletion detection cannot miss stale copies
  const prevLocalItems = readQueueLocalSync(storageKey).items || [];
  const prevLocalMeta = readMetaLocalSync(storageKey).meta;
  const prevMemMeta = inMemoryMetaByKey.get(storageKey) || null;
  const [prevIdbDataRes, prevIdbMetaRes] = await Promise.all([
    readFromIdb(storageKey),
    readMetaFromIdb(storageKey)
  ]);

  const hasIdbSupport = Boolean(getSafeIndexedDB());
  const idbObservedItems = Array.isArray(prevIdbDataRes.items) ? prevIdbDataRes.items : [];
  const prevMergedMeta = mergeQueueMetas(prevMemMeta, prevLocalMeta, prevIdbMetaRes.meta);
  const idbPreviouslyHeldItems = hasIdbSupport && Boolean(
    prevMergedMeta.idbHasData ||
    idbObservedItems.length > 0 ||
    (!prevIdbDataRes.ok && prevIdbDataRes.error !== 'IDB_UNAVAILABLE')
  );

  const nextIdSet = new Set(
    normalized.map((it) => String(resolveId(it) || '').trim()).filter(Boolean)
  );
  const prevIdSet = new Set([
    ...prevLocalItems.map((it) => String(resolveId(it) || '').trim()).filter(Boolean),
    ...idbObservedItems.map((it) => String(resolveId(it) || '').trim()).filter(Boolean),
    ...Object.keys(prevMergedMeta.itemRevs || {}),
    ...(Array.isArray(deletedIds) ? deletedIds.map((d) => String(d || '').trim()).filter(Boolean) : [])
  ]);

  const detectedDeletedIds = [];
  for (const oldId of prevIdSet) {
    if (!nextIdSet.has(oldId)) {
      detectedDeletedIds.push(oldId);
    }
  }
  const hasDeletions = detectedDeletedIds.length > 0 || (normalized.length === 0 && idbPreviouslyHeldItems);

  const nextRev = prevMergedMeta.rev + 1;
  const nextItemRevs = {};
  const nextTombstones = { ...prevMergedMeta.tombstones };

  for (const id of nextIdSet) {
    nextItemRevs[id] = Math.max(
      prevMergedMeta.itemRevs[id] || 0,
      (prevMergedMeta.tombstones[id] || 0) + 1,
      nextRev
    );
  }
  for (const delId of detectedDeletedIds) {
    delete nextItemRevs[delId];
    nextTombstones[delId] = Math.max(nextTombstones[delId] || 0, nextRev);
  }

  // Write primary queue array to localStorage first
  const lsRes = writeQueueLocalSync(storageKey, normalized);

  // Sync primary queue array to IndexedDB whenever IDB exists AND:
  // - queue is emptied, OR
  // - localStorage failed, OR
  // - deletions occurred, OR
  // - IndexedDB previously held data (prevents stale copy resurrection!), OR
  // - mirrorToIdb is requested
  let idbRes = { ok: false, skipped: true };
  const mustTouchIdb = hasIdbSupport && (
    normalized.length === 0 ||
    !lsRes.ok ||
    hasDeletions ||
    idbPreviouslyHeldItems ||
    mirrorToIdb
  );

  if (mustTouchIdb) {
    idbRes = await writeToIdb(storageKey, normalized);
  }

  // Compute authoritative IDB residency state after primary writes
  const finalIdbHasData = normalized.length === 0
    ? (mustTouchIdb ? !idbRes.ok && idbPreviouslyHeldItems : idbPreviouslyHeldItems)
    : (idbRes.ok ? true : idbPreviouslyHeldItems);
  const finalIdbStateRev = (!idbRes.skipped && idbRes.ok) ? nextRev : prevMergedMeta.idbStateRev;

  // Prune tombstones cleanly ONLY once IDB is confirmed free of stale items and LS matches
  const activeTombstones = (finalIdbHasData || !lsRes.ok || (!idbRes.skipped && !idbRes.ok))
    ? nextTombstones
    : {};

  const shouldClearMetaEverywhere =
    normalized.length === 0 &&
    Object.keys(activeTombstones).length === 0 &&
    !finalIdbHasData &&
    lsRes.ok &&
    (idbRes.skipped || idbRes.ok);

  const nextMetaObj = shouldClearMetaEverywhere
    ? null
    : {
        rev: nextRev,
        itemRevs: nextItemRevs,
        tombstones: activeTombstones,
        idbHasData: finalIdbHasData,
        idbStateRev: finalIdbStateRev
      };

  let lsMetaRes = { ok: true, skipped: true };
  let idbMetaRes = { ok: true, skipped: true };
  if (nextMetaObj === null) {
    lsMetaRes = writeMetaLocalSync(storageKey, null);
    idbMetaRes = await writeMetaToIdb(storageKey, null);
  } else {
    lsMetaRes = writeMetaLocalSync(storageKey, nextMetaObj);
    if (mustTouchIdb || prevIdbMetaRes.meta) {
      idbMetaRes = await writeMetaToIdb(storageKey, nextMetaObj);
    }
  }

  // Deletion safety check:
  // If deletions occurred and a stale copy could remain in IndexedDB (`finalIdbHasData` or `!idbRes.ok`):
  //  - If IndexedDB succeeded cleaning itself (`!idbRes.skipped && idbRes.ok`) AND (`lsRes.ok || idbMetaRes.ok`): safe!
  //  - If IndexedDB failed, deletion is ONLY protected against resurrection if a durable tombstone
  //    explicitly suppressing all deleted IDs was persisted in localStorage (`lsMetaRes.ok && lsRes.ok`).
  //  - Mere `localStorage.removeItem` (`lsRes.ok`) WITHOUT updating/deleting IDB and WITHOUT persisting tombstones is NEVER valid!
  const idbSyncedCleanly = !mustTouchIdb || Boolean(idbRes.ok);
  const allStoresSynced = lsRes.ok && idbSyncedCleanly;
  const tombstonesDurablySavedInLs = Boolean(lsRes.ok && lsMetaRes.ok && Object.keys(nextTombstones).length >= detectedDeletedIds.length);
  const tombstonesDurablySavedInIdb = Boolean(!idbRes.skipped && idbRes.ok && (lsRes.ok || idbMetaRes.ok));

  const deletionSafe = !hasDeletions
    ? true
    : (idbSyncedCleanly ? Boolean(lsRes.ok || tombstonesDurablySavedInIdb) : tombstonesDurablySavedInLs);

  const persisted = hasDeletions
    ? deletionSafe
    : (lsRes.ok || Boolean(idbRes.ok));

  const quotaExceeded = Boolean(
    lsRes.quotaExceeded || idbRes.quotaExceeded || lsMetaRes.quotaExceeded || idbMetaRes.quotaExceeded
  );

  if (persisted) {
    if (nextMetaObj === null) {
      inMemoryMetaByKey.delete(storageKey);
    } else {
      inMemoryMetaByKey.set(storageKey, nextMetaObj);
    }
    if (S.pendingQueueStorageError && allStoresSynced) {
      S.pendingQueueStorageError = null;
    }
    return {
      ok: true,
      backend: lsRes.ok ? (idbRes.ok ? 'both' : 'localStorage') : 'indexeddb',
      localStorageOk: lsRes.ok,
      idbOk: Boolean(idbRes.ok),
      allStoresSynced,
      tombstonePersisted: Boolean(lsMetaRes.ok || idbMetaRes.ok),
      staleIdbCopyPendingCleanup: finalIdbHasData && !idbRes.ok,
      quotaExceeded: false,
      error: ''
    };
  }

  // Never commit un-persisted tombstones to inMemoryMetaByKey on failed deletion!
  if (prevMemMeta) {
    inMemoryMetaByKey.set(storageKey, prevMemMeta);
  } else {
    inMemoryMetaByKey.delete(storageKey);
  }

  const combinedErr =
    [lsRes.error, idbRes.error, lsMetaRes.error, idbMetaRes.error].filter(Boolean).join(' | ') ||
    'STORAGE_WRITE_FAILED';
  surfaceQueueStorageError(combinedErr, quotaExceeded);
  return {
    ok: false,
    backend: 'memory-only',
    localStorageOk: Boolean(lsRes.ok),
    idbOk: Boolean(idbRes.ok),
    allStoresSynced: false,
    tombstonePersisted: false,
    staleIdbCopyPendingCleanup: Boolean(finalIdbHasData),
    quotaExceeded,
    error: combinedErr
  };
}

/**
 * Hydrates and merges queue items across memory, localStorage, and IndexedDB while strictly enforcing
 * versioned tombstones so a stale store copy (e.g. failed IndexedDB delete) NEVER resurrects a deleted item.
 */
export async function hydrateDurableQueue(storageKey, memoryList, idSelector) {
  const resolveId = typeof idSelector === 'function' ? idSelector : defaultIdSelector;
  const localRes = readQueueLocalSync(storageKey);
  const localMetaRes = readMetaLocalSync(storageKey);
  const [idbRes, idbMetaRes] = await Promise.all([
    readFromIdb(storageKey),
    readMetaFromIdb(storageKey)
  ]);

  const memMeta = inMemoryMetaByKey.get(storageKey) || null;
  let effectiveMeta = mergeQueueMetas(memMeta, localMetaRes.meta, idbMetaRes.meta);
  if (Array.isArray(idbRes.items) && idbRes.items.length > 0 && !effectiveMeta.idbHasData) {
    effectiveMeta = { ...effectiveMeta, idbHasData: true };
  }
  if (effectiveMeta.rev > 0 || effectiveMeta.idbHasData || Object.keys(effectiveMeta.tombstones).length > 0) {
    inMemoryMetaByKey.set(storageKey, effectiveMeta);
  }

  const merged = mergeQueueItemsById(
    mergeQueueItemsById(localRes.items || [], idbRes.items || [], resolveId),
    Array.isArray(memoryList) ? memoryList : [],
    resolveId
  );

  const filtered = merged.filter((item) => {
    const id = String(resolveId(item) || '').trim();
    if (!id) return false;
    return !isItemSuppressedByTombstone(id, effectiveMeta);
  });

  // Opportunistic self-heal: if IDB still holds tombstoned/stale items while LS/tombstone suppressed them,
  // try cleaning IDB in the background now (do not block hydration if IDB still fails).
  const idbHadSuppressed =
    Array.isArray(idbRes.items) &&
    idbRes.items.some((it) => isItemSuppressedByTombstone(resolveId(it), effectiveMeta));
  if (idbHadSuppressed) {
    writeToIdb(storageKey, filtered)
      .then((healRes) => {
        if (healRes?.ok && filtered.length === 0) {
          inMemoryMetaByKey.delete(storageKey);
          writeMetaLocalSync(storageKey, null);
          writeMetaToIdb(storageKey, null).catch(() => {});
        }
      })
      .catch(() => {});
  }

  return filtered;
}


/**
 * PROGILIC CRM v3 — Client Push Notification, PWA Shell & Deep-Link Orchestrator
 *
 * Bridges Service Worker / Web Push API, Firestore tenant sync, and server VAPID dispatcher
 * while maintaining strict RBAC isolation and multi-staff shared-device safety.
 */

import { auth } from '../firebase/config.js';
import {
  S,
  currentUser,
  currentStaffUser,
  clients,
  updateState,
  hasPermission,
  isGerant,
  getActiveTenantId
} from '../state/store.js';
import {
  DEFAULT_NOTIFICATION_PREFS,
  NOTIFICATION_CATEGORIES,
  buildNotificationFromActivity,
  evaluateStaffNotificationEligibility,
  filterNotificationsForStaff,
  getAllowedNotificationCategoriesForStaff,
  redactSensitiveNotificationText
} from './notificationPolicy.js';
import { showToast } from '../utils/toast.js';

const DEVICE_ID_STORAGE_KEY = 'progilic_push_device_id';
const SW_ROTATION_MARKER_KEY = '/__progilic_pending_push_rotation';
const STAFF_SESSION_STORAGE_PREFIX = 'progilic_staff_session_v1:';
let swRegistration = null;
let deferredInstallPrompt = null;
let pwaInitialized = false;
let pendingDeepLink = null;
let cachedServerVapidKey = '';
let staffSessionToken = '';
let hasInitialServerNotifFetch = false;
let hasFetchedPushDevices = false;
let autoHealInFlightPromise = null;
let lastAutoHealAttemptAt = 0;
const seenServerNotifIds = new Set();
const recentSwPushIds = new Set();
const recentRealtimeHandledIds = new Set();
const dispatchedLocallyNotifIds = new Set();

const NOTIF_FETCH_COOLDOWN_MS = 45_000;
const DEVICES_FETCH_COOLDOWN_MS = 120_000;
const OUTBOX_RECOVER_COOLDOWN_MS = 180_000;
const SYNC_POLICIES_COOLDOWN_MS = 60_000;

let _lastNotifsFetchAt = 0;
let _lastDevicesFetchAt = 0;
let _lastOutboxRecoverAt = 0;
let _lastSyncPoliciesAt = 0;
let _inFlightNotifsPromise = null;
let _inFlightDevicesPromise = null;
let _inFlightOutboxRecoverPromise = null;
let _inFlightSyncPoliciesPromise = null;

function isClientQuotaBlocked() {
  return Boolean(S.quotaExceeded || (typeof globalThis !== 'undefined' && globalThis.__progilicFirestoreQuotaExceeded));
}

function isQuotaExceededApiResponse(status, json) {
  if (Number(status) !== 429) return false;
  const code = String(json?.code || '').toUpperCase();
  const msg = String(json?.error || json?.detail || '').toLowerCase();
  return code === 'FIRESTORE_QUOTA_EXCEEDED' || msg.includes('quota') || msg.includes('resource_exhausted');
}

function tripQuotaCircuitBreakerFromServer(sourceLabel, message = 'Quota exceeded') {
  if (typeof globalThis !== 'undefined') {
    globalThis.__progilicFirestoreQuotaExceeded = true;
  }
  import('./storage.js')
    .then((mod) => {
      if (typeof mod.handleFirestoreQuotaExceeded === 'function') {
        mod.handleFirestoreQuotaExceeded(sourceLabel, new Error(message));
      }
    })
    .catch(() => {});
}

function getStaffSessionStorageKey(tenantId) {
  const clean = String(tenantId || '').trim();
  return clean ? `${STAFF_SESSION_STORAGE_PREFIX}${clean}` : '';
}

function persistStaffSession(tenantId, staffId, token) {
  try {
    if (typeof localStorage === 'undefined') return;
    const key = getStaffSessionStorageKey(tenantId);
    const cleanToken = String(token || '').trim();
    const cleanStaffId = String(staffId || '').trim();
    if (!key || !cleanToken || !cleanStaffId) return;
    localStorage.setItem(key, JSON.stringify({
      tenantId: String(tenantId),
      staffId: cleanStaffId,
      token: cleanToken,
      savedAt: Date.now()
    }));
  } catch (_) {}
}

export function readPersistedStaffSession(tenantId) {
  try {
    if (typeof localStorage === 'undefined') return null;
    const key = getStaffSessionStorageKey(tenantId);
    if (!key) return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const token = String(parsed.token || '').trim();
    const staffId = String(parsed.staffId || '').trim();
    if (!token || !staffId) return null;
    return { tenantId: String(tenantId), staffId, token, savedAt: Number(parsed.savedAt || 0) };
  } catch (_) {
    return null;
  }
}

export function hasPersistedStaffSession(tenantId) {
  return Boolean(readPersistedStaffSession(tenantId));
}

function clearPersistedStaffSession(tenantId = '') {
  try {
    if (typeof localStorage === 'undefined') return;
    const key = getStaffSessionStorageKey(tenantId);
    if (key) {
      localStorage.removeItem(key);
      return;
    }
    const keysToDelete = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(STAFF_SESSION_STORAGE_PREFIX)) {
        keysToDelete.push(k);
      }
    }
    keysToDelete.forEach((k) => localStorage.removeItem(k));
  } catch (_) {}
}

async function getReadyServiceWorkerRegistration() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    let reg = swRegistration || (await navigator.serviceWorker.getRegistration('/'));
    if (!reg && typeof navigator.serviceWorker.register === 'function') {
      reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    }
    if (navigator.serviceWorker.ready) {
      try {
        const readyReg = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise((resolve) => setTimeout(() => resolve(null), 4000))
        ]);
        if (readyReg) reg = readyReg;
      } catch (_) {}
    }
    if (reg) swRegistration = reg;
    return reg || null;
  } catch (err) {
    console.warn('[Push] ServiceWorker readiness notice:', err);
    return swRegistration || null;
  }
}

export function setStaffSessionToken(token) {
  staffSessionToken = typeof token === 'string' ? token.trim() : '';
}

export function getStaffSessionToken() {
  return staffSessionToken;
}

export function clearStaffSessionToken(tenantId = '') {
  staffSessionToken = '';
  clearPersistedStaffSession(tenantId || resolveTenantUidSafe() || '');
}

export function clearStaffNotificationRuntimeState(tenantId = '') {
  staffSessionToken = '';
  clearPersistedStaffSession(tenantId);
  pendingDeepLink = null;
  hasInitialServerNotifFetch = false;
  hasFetchedPushDevices = false;
  autoHealInFlightPromise = null;
  lastAutoHealAttemptAt = 0;
  _lastNotifsFetchAt = 0;
  _lastDevicesFetchAt = 0;
  _lastOutboxRecoverAt = 0;
  _lastSyncPoliciesAt = 0;
  _inFlightNotifsPromise = null;
  _inFlightDevicesPromise = null;
  _inFlightOutboxRecoverPromise = null;
  _inFlightSyncPoliciesPromise = null;
  seenServerNotifIds.clear();
  recentSwPushIds.clear();
  recentRealtimeHandledIds.clear();
  dispatchedLocallyNotifIds.clear();
}

function trackBoundedSet(setObj, value, max = 200) {
  if (!value) return;
  const key = String(value);
  setObj.add(key);
  if (setObj.size > max) {
    const first = setObj.values().next().value;
    if (first !== undefined) setObj.delete(first);
  }
}

export function getOrCreatePushDeviceId() {
  try {
    if (typeof localStorage !== 'undefined') {
      const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
      if (existing && /^[a-zA-Z0-9_-]{8,120}$/.test(existing)) {
        return existing;
      }
      const created = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
      return created;
    }
  } catch (e) {
    console.warn('[Push] localStorage unavailable for deviceId:', e);
  }
  return `dev_${Date.now().toString(36)}`;
}

export function detectDeviceInfo() {
  if (typeof navigator === 'undefined') {
    return { platform: 'Web', deviceLabel: 'Web Browser', isStandalone: false, isIos: false };
  }
  const ua = String(navigator.userAgent || '');
  const isIos = /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isMac = !isIos && /Macintosh|Mac OS X/i.test(ua);
  const isWindows = /Windows/i.test(ua);
  const isLinux = !isAndroid && /Linux/i.test(ua);

  let platform = 'Web';
  if (isIos) platform = 'iOS';
  else if (isAndroid) platform = 'Android';
  else if (isMac) platform = 'macOS';
  else if (isWindows) platform = 'Windows';
  else if (isLinux) platform = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome|CriOS/i.test(ua)) browser = 'Chrome';
  else if (/Firefox|FxiOS/i.test(ua)) browser = 'Firefox';
  else if (/Safari/i.test(ua)) browser = 'Safari';

  const isStandalone = Boolean(
    (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches) ||
    (typeof navigator !== 'undefined' && navigator.standalone === true)
  );

  return {
    platform,
    browser,
    deviceLabel: `${platform} · ${browser}${isStandalone ? ' (PWA)' : ''}`,
    isStandalone,
    isIos
  };
}

export function isEmbeddedInIframe() {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch (_) {
    return true;
  }
}

export function isPushApiSupported() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return Boolean(
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

function uint8ArraysEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function getFirebaseIdTokenSafe(forceRefresh = false) {
  try {
    if (auth && auth.currentUser && typeof auth.currentUser.getIdToken === 'function') {
      return await auth.currentUser.getIdToken(forceRefresh);
    }
  } catch (e) {
    console.warn('[Push] Failed getting Firebase ID token:', e);
  }
  return null;
}

async function authedPushFetch(path, options = {}) {
  const capturedStaffToken = staffSessionToken;
  const token = await getFirebaseIdTokenSafe(Boolean(options._forceRefreshToken));
  if (!token) {
    throw new Error('UNAUTHENTICATED');
  }
  const headers = {
    'Content-Type': 'application/json',
    'X-Firebase-Auth': token,
    ...(capturedStaffToken ? { 'X-Staff-Session': capturedStaffToken } : {}),
    ...(options.headers || {})
  };
  const resp = await fetch(path, {
    credentials: options.credentials || 'same-origin',
    ...options,
    headers
  });
  const contentType = String(resp.headers?.get?.('content-type') || '').toLowerCase();
  const rawText = await resp.text();
  let json = {};
  let parsedJsonOk = false;
  if (rawText) {
    try {
      json = JSON.parse(rawText);
      parsedJsonOk = true;
    } catch {
      if (resp.ok && contentType.includes('text/html')) {
        throw new Error('خدمة الخادم للإشعارات غير متوفرة على هذا الرابط الساكن؛ افتح رابط التطبيق المباشر أو أعد نشره مع الخادم.');
      }
    }
  }
  if (!resp.ok) {
    const isQuotaResp = isQuotaExceededApiResponse(resp.status, json);
    if (isQuotaResp) {
      tripQuotaCircuitBreakerFromServer(`PushAPI(${path})`, json?.detail || json?.error || 'Quota exceeded');
      const qErr = new Error(json?.error || 'تم تجاوز الحصة اليومية لـ Firestore مؤقتاً.');
      qErr.status = 429;
      qErr.code = json?.code || 'FIRESTORE_QUOTA_EXCEEDED';
      qErr.isQuotaExceeded = true;
      qErr.payload = json;
      throw qErr;
    }

    const isStaffTokenRejected =
      resp.status === 401 &&
      !String(path).includes('/api/push/staff-session') &&
      (
        json?.code === 'SESSION_REVOKED' ||
        (Boolean(capturedStaffToken) && String(json?.error || '').includes('X-Staff-Session'))
      );

    if (
      resp.status === 401 &&
      !isStaffTokenRejected &&
      !options._retriedTokenRefresh &&
      auth?.currentUser &&
      typeof auth.currentUser.getIdToken === 'function'
    ) {
      return await authedPushFetch(path, {
        ...options,
        _retriedTokenRefresh: true,
        _forceRefreshToken: true
      });
    }
    if (isStaffTokenRejected) {
      clearStaffNotificationRuntimeState();
      try {
        const storeMod = await import('../state/store.js');
        if (storeMod.currentStaffUser) {
          storeMod.setCurrentStaffUser(null);
          storeMod.S.notifModalOpen = false;
          storeMod.S.notifSettingsModalOpen = false;
          storeMod.S.showStaffPortal = true;
          showToast(
            json?.code === 'SESSION_REVOKED'
              ? (json?.error || 'تم إنهاء الجلسة لأن صلاحيات الموظف أو بياناته تغيرت. يرجى إعادة تسجيل الدخول.')
              : 'انتهت صلاحية جلسة الموظف السحابية. يرجى إعادة تسجيل الدخول لمتابعة استلام الإشعارات.',
            'error',
            6500
          );
          const renderMod = await import('../presentation/render-core.js');
          if (typeof renderMod.R === 'function') renderMod.R();
        }
      } catch (_) {}
    }
    if (!parsedJsonOk || !json?.error) {
      const safeSnippet = rawText ? rawText.replace(/\s+/g, ' ').trim().slice(0, 140) : '';
      console.warn(`[Push] HTTP ${resp.status} non-JSON or empty error response from ${path}`, {
        contentType,
        snippet: safeSnippet
      });
    }
    const fallbackMsg = resp.status === 403
      ? 'تم رفض الطلب من الخادم أو البوابة الوسيطة (HTTP 403). يرجى تحديث الصفحة والمحاولة مجدداً.'
      : `تعذر إتمام الطلب على الخادم (HTTP ${resp.status}).`;
    const err = new Error(json?.error || fallbackMsg);
    err.status = resp.status;
    err.code = json?.code || `HTTP_${resp.status}`;
    err.payload = json;
    throw err;
  }
  return json;
}

export async function establishStaffSessionFromServer({ action = 'login', staffId = '', password = '', targetStaffId = '', callerSessionToken = '' } = {}) {
  if (!auth?.currentUser) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;

  const payload = action === 'switch'
    ? { action: 'switch', targetStaffId: String(targetStaffId || staffId || '') }
    : { action: 'login', staffId: String(staffId || ''), password: String(password || '') };

  const cleanCallerToken = String(callerSessionToken || '').trim();
  const res = await authedPushFetch('/api/push/staff-session', {
    method: 'POST',
    ...(cleanCallerToken ? { headers: { 'X-Staff-Session': cleanCallerToken } } : {}),
    body: JSON.stringify(payload)
  });

  if (res && typeof res.staffSessionToken === 'string' && res.staffSessionToken) {
    setStaffSessionToken(res.staffSessionToken);
    const tid = resolveTenantUidSafe();
    const resolvedStaffId = res.staff?.id || targetStaffId || staffId;
    if (tid && tid !== 'offline-tenant' && resolvedStaffId) {
      persistStaffSession(tid, resolvedStaffId, res.staffSessionToken);
    }
  }
  return res;
}

let _resumeSessionPromise = null;

export async function resumePersistedStaffSession(tenantId = resolveTenantUidSafe()) {
  const tid = String(tenantId || '').trim();
  if (!tid || tid === 'offline-tenant') return { ok: false, reason: 'none' };
  if (isClientQuotaBlocked()) return { ok: false, reason: 'quota-exceeded', status: 429 };
  const stored = readPersistedStaffSession(tid);
  if (!stored) return { ok: false, reason: 'none' };

  if (!auth?.currentUser) return { ok: false, reason: 'unauthenticated', staffId: stored.staffId };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, reason: 'offline', staffId: stored.staffId };
  }

  if (_resumeSessionPromise) return _resumeSessionPromise;

  _resumeSessionPromise = (async () => {
    try {
      const token = await getFirebaseIdTokenSafe(false);
      if (!token) return { ok: false, reason: 'unauthenticated', staffId: stored.staffId };

      const resp = await fetch('/api/push/staff-session', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Firebase-Auth': token,
          'X-Staff-Session': stored.token
        },
        body: JSON.stringify({ action: 'resume' })
      });
      const json = await resp.json().catch(() => ({}));
      if (isQuotaExceededApiResponse(resp.status, json)) {
        tripQuotaCircuitBreakerFromServer('StaffSession(resume)', json?.detail || json?.error || 'Quota exceeded');
        return { ok: false, reason: 'quota-exceeded', status: 429, error: json?.error || '' };
      }
      if (resp.ok && json?.staff && json?.staffSessionToken) {
        setStaffSessionToken(json.staffSessionToken);
        persistStaffSession(tid, json.staff.id, json.staffSessionToken);
        return {
          ok: true,
          staff: json.staff,
          staffSessionToken: json.staffSessionToken
        };
      }
      if (resp.status === 401 || resp.status === 403 || resp.status === 404) {
        clearPersistedStaffSession(tid);
        staffSessionToken = '';
        return { ok: false, reason: 'revoked', status: resp.status, error: json?.error || '' };
      }
      return { ok: false, reason: 'transient', status: resp.status, staffId: stored.staffId };
    } catch (err) {
      return { ok: false, reason: 'transient', staffId: stored.staffId, error: err?.message || '' };
    }
  })().finally(() => {
    _resumeSessionPromise = null;
  });

  return _resumeSessionPromise;
}

const LAST_SEEN_NOTIF_TS_PREFIX = 'progilic_notif_seen_ts_';

function getSeenNotifWatermarkKey(tid, staffId) {
  return `${LAST_SEEN_NOTIF_TS_PREFIX}${String(tid || 'default')}_${String(staffId || 'staff')}`;
}

function readSeenNotifWatermark(tid, staffId) {
  try {
    if (typeof localStorage === 'undefined' || !tid || !staffId) return 0;
    const raw = localStorage.getItem(getSeenNotifWatermarkKey(tid, staffId));
    const parsed = Number(raw || 0);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch (_) {
    return 0;
  }
}

function writeSeenNotifWatermark(tid, staffId, tsMs) {
  try {
    if (typeof localStorage === 'undefined' || !tid || !staffId) return;
    const safeTs = Math.floor(Number(tsMs || 0));
    if (safeTs > 0) {
      localStorage.setItem(getSeenNotifWatermarkKey(tid, staffId), String(safeTs));
    }
  } catch (_) {}
}

export async function fetchNotificationsViaApi({ triggerIncoming = true, force = false } = {}) {
  const tid = resolveTenantUidSafe();
  if (!tid || tid === 'offline-tenant') return S.notifications || [];
  if (!auth?.currentUser || !staffSessionToken) return S.notifications || [];
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return S.notifications || [];
  if (isClientQuotaBlocked()) return S.notifications || [];

  if (_inFlightNotifsPromise) return _inFlightNotifsPromise;
  const now = Date.now();
  if (!force && hasInitialServerNotifFetch && (now - _lastNotifsFetchAt) < NOTIF_FETCH_COOLDOWN_MS) {
    return S.notifications || [];
  }

  _inFlightNotifsPromise = (async () => {
    const res = await authedPushFetch('/api/push/notifications', { method: 'GET' });
    _lastNotifsFetchAt = Date.now();
    const list = Array.isArray(res?.notifications) ? res.notifications : [];
    const staffId = String(currentStaffUser?.id || '').trim();
    const nowMs = Date.now();
    const storedLastSeenTs = readSeenNotifWatermark(tid, staffId);
    const prefs = getCurrentDevicePrefs();
    const isFirstFetch = !hasInitialServerNotifFetch;
    hasInitialServerNotifFetch = true;

    let maxNotifTs = storedLastSeenTs;
    const unseenCandidates = [];

    for (const n of list) {
      if (!n || !n.id) continue;
      const nid = String(n.id);
      const createdMs = Date.parse(String(n.createdAt || ''));
      if (Number.isFinite(createdMs) && createdMs > maxNotifTs) {
        maxNotifTs = createdMs;
      }

      if (seenServerNotifIds.has(nid)) continue;
      seenServerNotifIds.add(nid);

      if (!triggerIncoming || !currentStaffUser) continue;

      const readBy = Array.isArray(n.readByStaffIds) ? n.readByStaffIds.map(String) : [];
      const dismissedBy = Array.isArray(n.dismissedByStaffIds) ? n.dismissedByStaffIds.map(String) : [];
      if (staffId && (readBy.includes(staffId) || dismissedBy.includes(staffId))) continue;
      if (dispatchedLocallyNotifIds.has(nid)) continue;

      const evalRes = evaluateStaffNotificationEligibility(currentStaffUser, n, prefs, {
        allowSelf: false,
        forLockScreen: false
      });
      if (!evalRes.eligible) continue;

      const isWithin24h = !Number.isFinite(createdMs) || (nowMs - createdMs) <= 86_400_000;
      if (!isWithin24h) continue;

      if (isFirstFetch) {
        const catchupThreshold = storedLastSeenTs > 0 ? storedLastSeenTs : (nowMs - 600_000);
        if (Number.isFinite(createdMs) && createdMs > catchupThreshold) {
          unseenCandidates.push(n);
        }
      } else {
        unseenCandidates.push(n);
      }
    }

    if (triggerIncoming && unseenCandidates.length > 0) {
      const sortedCandidates = [...unseenCandidates].sort(
        (a, b) => Date.parse(String(b?.createdAt || 0)) - Date.parse(String(a?.createdAt || 0))
      );
      const directItems = sortedCandidates.slice(0, 5);
      for (const item of directItems) {
        handleIncomingRealtimeNotification(item).catch(() => {});
      }
      if (sortedCandidates.length > 5 && typeof document !== 'undefined' && document.visibilityState === 'visible') {
        showToast(`لديك ${sortedCandidates.length} إشعارات جديدة وصلت أثناء عدم الاتصال أو إغلاق التطبيق.`, 'info', 6000);
      }
    }

    if (staffId) {
      writeSeenNotifWatermark(tid, staffId, Math.max(nowMs, maxNotifTs));
    }

    const prev = Array.isArray(S.notifications) ? S.notifications : [];
    if (prev.length !== list.length || JSON.stringify(prev) !== JSON.stringify(list)) {
      updateState({ notifications: list });
    }
    return list;
  })().finally(() => {
    _inFlightNotifsPromise = null;
  });

  return _inFlightNotifsPromise;
}

export async function fetchPushDevicesViaApi({ force = false } = {}) {
  const tid = resolveTenantUidSafe();
  if (!tid || tid === 'offline-tenant') return S.pushDevices || [];
  if (!auth?.currentUser || !staffSessionToken) return S.pushDevices || [];
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return S.pushDevices || [];
  if (isClientQuotaBlocked()) return S.pushDevices || [];

  if (_inFlightDevicesPromise) return _inFlightDevicesPromise;
  const now = Date.now();
  if (!force && hasFetchedPushDevices && (now - _lastDevicesFetchAt) < DEVICES_FETCH_COOLDOWN_MS) {
    return S.pushDevices || [];
  }

  _inFlightDevicesPromise = (async () => {
    const res = await authedPushFetch('/api/push/devices', { method: 'GET' });
    _lastDevicesFetchAt = Date.now();
    const list = Array.isArray(res?.devices) ? res.devices : [];
    hasFetchedPushDevices = true;
    const prev = Array.isArray(S.pushDevices) ? S.pushDevices : [];
    if (prev.length !== list.length || JSON.stringify(prev) !== JSON.stringify(list)) {
      updateState({ pushDevices: list });
    }
    if (currentStaffUser && !autoHealInFlightPromise) {
      refreshLocalPushSubscriptionState({ autoHeal: true }).catch(() => {});
    }
    return list;
  })().finally(() => {
    _inFlightDevicesPromise = null;
  });

  return _inFlightDevicesPromise;
}

export async function recoverPendingPushOutbox({ force = false } = {}) {
  const tid = resolveTenantUidSafe();
  if (!tid || tid === 'offline-tenant') return null;
  if (!auth?.currentUser || !staffSessionToken) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  if (isClientQuotaBlocked()) return null;

  if (_inFlightOutboxRecoverPromise) return _inFlightOutboxRecoverPromise;
  const now = Date.now();
  if (!force && _lastOutboxRecoverAt > 0 && (now - _lastOutboxRecoverAt) < OUTBOX_RECOVER_COOLDOWN_MS) {
    return { ok: true, skippedCooldown: true };
  }

  _inFlightOutboxRecoverPromise = (async () => {
    try {
      const res = await authedPushFetch('/api/push/recover-outbox', {
        method: 'POST',
        body: JSON.stringify({})
      });
      _lastOutboxRecoverAt = Date.now();
      return res;
    } catch (err) {
      console.warn('[Push] Outbox recovery notice:', err?.message || err);
      return null;
    }
  })().finally(() => {
    _inFlightOutboxRecoverPromise = null;
  });

  return _inFlightOutboxRecoverPromise;
}

function resolveTenantUidSafe() {
  return (
    (auth && auth.currentUser && auth.currentUser.uid) ||
    (currentUser && currentUser.tenantId) ||
    getActiveTenantId() ||
    currentUser?.uid ||
    null
  );
}

export function getCurrentDevicePrefs() {
  const deviceId = getOrCreatePushDeviceId();
  const existing = (S.pushDevices || []).find((d) => d && d.id === deviceId);
  return {
    ...DEFAULT_NOTIFICATION_PREFS,
    ...(existing?.prefs || {})
  };
}

export function getCurrentPushDeviceRecord() {
  const deviceId = getOrCreatePushDeviceId();
  return (S.pushDevices || []).find((d) => d && d.id === deviceId) || null;
}

async function fetchExpectedServerVapidKey() {
  if (cachedServerVapidKey) return cachedServerVapidKey;
  try {
    const resp = await fetch('/api/push/vapid-public-key', { method: 'GET' });
    if (!resp.ok) return '';
    const json = await resp.json().catch(() => ({}));
    const pk = String(json?.publicKey || '').replace(/^VAPID_PUBLIC_KEY\s*=\s*/i, '').trim();
    if (pk) cachedServerVapidKey = pk;
    return pk;
  } catch (_) {
    return '';
  }
}

async function ensureValidBrowserSubscription(reg, { subscribeIfMissing = false } = {}) {
  if (!reg || !reg.pushManager) return { subscription: null, rotated: false };
  let sub = await reg.pushManager.getSubscription();
  let rotated = false;

  const publicKey = await fetchExpectedServerVapidKey();
  if (publicKey) {
    const expectedAppKey = urlBase64ToUint8Array(publicKey);
    if (sub && sub.options && sub.options.applicationServerKey) {
      const currentKeyBytes = new Uint8Array(sub.options.applicationServerKey);
      if (!uint8ArraysEqual(currentKeyBytes, expectedAppKey)) {
        await sub.unsubscribe().catch(() => {});
        sub = null;
        rotated = true;
      }
    }
    if (!sub && (subscribeIfMissing || rotated)) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: expectedAppKey
      });
    }
  }
  return { subscription: sub, rotated };
}

export async function handleIncomingRealtimeNotification(notif) {
  if (!notif || !notif.id || !currentStaffUser) return false;
  const nid = String(notif.id);
  const staffDedupKey = `${nid}::${String(currentStaffUser.id || '')}`;
  if (dispatchedLocallyNotifIds.has(nid)) return false;
  if (recentRealtimeHandledIds.has(staffDedupKey)) return false;
  trackBoundedSet(recentRealtimeHandledIds, staffDedupKey);

  const prefs = getCurrentDevicePrefs();
  const evalRes = evaluateStaffNotificationEligibility(currentStaffUser, notif, prefs, {
    allowSelf: false,
    forLockScreen: false
  });
  return Boolean(evalRes.eligible);
}

async function computeEndpointHashHex(endpoint) {
  const clean = String(endpoint || '').trim();
  if (!clean || typeof crypto === 'undefined' || !crypto.subtle) return '';
  try {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(clean)));
    let hex = '';
    for (let i = 0; i < digest.length; i++) {
      hex += digest[i].toString(16).padStart(2, '0');
    }
    return hex.slice(0, 16);
  } catch {
    return '';
  }
}

async function checkAndConsumeSwRotationMarker(shouldClear = false) {
  if (typeof caches === 'undefined') return false;
  try {
    const keys = await caches.keys();
    const swCaches = keys.filter((k) => k.startsWith('progilic-crm-sw-'));
    let found = false;
    for (const cacheName of swCaches) {
      const cache = await caches.open(cacheName);
      const match = await cache.match(SW_ROTATION_MARKER_KEY);
      if (match) {
        found = true;
        if (shouldClear) {
          await cache.delete(SW_ROTATION_MARKER_KEY).catch(() => {});
        }
      }
    }
    return found;
  } catch {
    return false;
  }
}

function describeCloudMismatchReason(reason) {
  switch (reason) {
    case 'device_not_registered':
      return 'هذا الجهاز غير مسجل بعد في قاعدة بيانات الإشعارات السحابية.';
    case 'device_tombstoned':
      return 'انتهت صلاحية اشتراك المتصفح السابق وتم فصله؛ يلزم إعادة مزامنة الجهاز.';
    case 'device_unbound_or_other_staff':
      return 'هذا الجهاز غير مربوط حالياً بحساب الموظف النشط.';
    case 'device_inactive':
      return 'تم إيقاف هذا الجهاز في الخادم ويلزم إعادة تفعيله.';
    case 'invalid_device_attestation':
      return 'توقيع أمان الجهاز يحتاج إعادة مزامنة مع الخادم.';
    case 'endpoint_mismatch':
      return 'تغيّر معرف الإشعارات في المتصفح ولم يتطابق مع المسجل في السحابة.';
    default:
      return 'يلزم إعادة مزامنة الجهاز مع الخادم السحابي.';
  }
}

export async function evaluateCurrentDeviceCloudHealth(browserSub = null) {
  const activeStaff = currentStaffUser;
  if (!hasFetchedPushDevices || !activeStaff) {
    return { checked: false, healthy: false, reason: 'not_checked', record: null };
  }
  const deviceId = getOrCreatePushDeviceId();
  const rec = (S.pushDevices || []).find((d) => d && d.id === deviceId) || null;
  if (!rec) {
    return { checked: true, healthy: false, reason: 'device_not_registered', record: null };
  }
  if (rec.removed === true) {
    return { checked: true, healthy: false, reason: 'device_tombstoned', record: rec };
  }
  if (String(rec.staffId || '') !== String(activeStaff.id)) {
    return { checked: true, healthy: false, reason: 'device_unbound_or_other_staff', record: rec };
  }
  if (rec.active !== true || rec.hasSubscription !== true) {
    return { checked: true, healthy: false, reason: 'device_inactive', record: rec };
  }
  if (rec.isAttested === false || rec.registrationHealthy === false) {
    return { checked: true, healthy: false, reason: 'invalid_device_attestation', record: rec };
  }
  const browserEndpoint = String(browserSub?.endpoint || '').trim();
  if (browserEndpoint && rec.endpointHash) {
    const localHash = await computeEndpointHashHex(browserEndpoint);
    if (localHash && localHash !== rec.endpointHash) {
      return { checked: true, healthy: false, reason: 'endpoint_mismatch', record: rec };
    }
  }
  return { checked: true, healthy: true, reason: 'ok', record: rec };
}

export async function refreshLocalPushSubscriptionState({ autoHeal = true } = {}) {
  if (typeof window === 'undefined') return;
  const supported = isPushApiSupported();
  const permissionState = !supported
    ? 'unsupported'
    : (typeof Notification !== 'undefined' ? Notification.permission : 'default');

  let subscription = null;
  if (supported && navigator.serviceWorker) {
    try {
      const reg = await getReadyServiceWorkerRegistration();
      if (reg && reg.pushManager) {
        swRegistration = reg;
        const subResult = await ensureValidBrowserSubscription(reg, {
          subscribeIfMissing: permissionState === 'granted' && Boolean(currentStaffUser)
        });
        subscription = subResult.subscription;
      }
    } catch (e) {
      console.warn('[Push] Subscription check failed:', e);
    }
  }

  const browserSubscribed = Boolean(subscription && subscription.endpoint);
  const canSyncCloud = Boolean(
    currentStaffUser &&
    staffSessionToken &&
    auth?.currentUser &&
    (typeof navigator === 'undefined' || navigator.onLine !== false)
  );
  const hasSwRotation = await checkAndConsumeSwRotationMarker(canSyncCloud);
  const cloudHealth = await evaluateCurrentDeviceCloudHealth(subscription);
  const cloudRegistered = cloudHealth.checked ? cloudHealth.healthy : null;
  const effectiveSubscribed = browserSubscribed && cloudRegistered !== false;

  const nextSyncError = cloudHealth.checked
    ? (cloudHealth.healthy ? '' : describeCloudMismatchReason(cloudHealth.reason))
    : S.pushSyncError;

  updateState({
    pushPermissionState: permissionState,
    pushSubscribedOnDevice: effectiveSubscribed,
    pushCloudRegistered: cloudRegistered,
    pushSyncError: nextSyncError
  });

  if (
    autoHeal &&
    permissionState === 'granted' &&
    canSyncCloud &&
    (hasSwRotation || (cloudHealth.checked && !cloudHealth.healthy)) &&
    !autoHealInFlightPromise &&
    (Date.now() - lastAutoHealAttemptAt) >= 15_000
  ) {
    lastAutoHealAttemptAt = Date.now();
    autoHealInFlightPromise = enablePushOnCurrentDevice({}, { silent: true })
      .catch(() => false)
      .finally(() => {
        autoHealInFlightPromise = null;
      });
  }
}

export function parseInitialDeepLinkFromUrl() {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search || '');
    const notifView = params.get('notifView');
    const notifClientId = params.get('notifClientId');
    const notifTab = params.get('notifTab');
    const notifEntityId = params.get('notifEntityId');
    const notifId = params.get('notifId');
    if (!notifView && !notifClientId && !notifId) return null;

    pendingDeepLink = {
      view: notifView || (notifClientId ? 'detail' : 'dashboard'),
      clientId: notifClientId ? Number(notifClientId) : null,
      tab: notifTab || 'overview',
      entityId: notifEntityId || '',
      notifId: notifId || ''
    };
    return pendingDeepLink;
  } catch (e) {
    return null;
  }
}

export async function handleNotificationDeepLink(payload = {}) {
  if (!payload || typeof payload !== 'object') return false;
  if (!currentUser || !currentStaffUser) {
    pendingDeepLink = payload;
    return false;
  }

  const targetView = String(payload.view || payload.deepLinkView || '').trim();
  const targetClientId = payload.clientId !== undefined && payload.clientId !== null && payload.clientId !== ''
    ? Number(payload.clientId)
    : null;
  const targetTab = String(payload.tab || payload.deepLinkTab || 'overview').trim();
  const entityId = String(payload.entityId || '').trim();
  const notifId = String(payload.notifId || payload.id || '').trim();

  // Enforce live CRM RBAC gate before opening any deep-linked screen
  const allowedViewsActions = await import('./actions/uiActions.js');
  const clientActions = await import('./actions/clientActions.js');

  const fallbackToSafeView = async (toastMsg = '', toastType = 'error') => {
    if (toastMsg) showToast(toastMsg, toastType, 5500);
    if (hasPermission('dashboard.view')) {
      await allowedViewsActions.setView('dashboard');
    } else if (hasPermission('clients.view')) {
      await allowedViewsActions.setView('list');
    }
    allowedViewsActions.closeModal();
    return false;
  };

  if (targetClientId && Number.isFinite(targetClientId)) {
    if (!hasPermission('clients.view')) {
      return await fallbackToSafeView('عذراً، لا تملك صلاحية عرض ملفات العملاء حالياً.');
    }
    const exists = (clients || []).some((c) => c && Number(c.id) === targetClientId);
    if (!exists) {
      showToast('تعذر فتح ملف العميل: تم حذف هذا العميل أو أرشفته من النظام.', 'info', 5500);
      await allowedViewsActions.setView('list');
      allowedViewsActions.closeModal();
      return false;
    }
    await clientActions.selClient(targetClientId);
    if (targetTab && targetTab !== 'overview') {
      allowedViewsActions.setTab(targetTab);
    }
    allowedViewsActions.closeModal();
    return true;
  }

  if (targetView === 'credits') {
    if (!hasPermission('credits.view')) {
      return await fallbackToSafeView('تم سحب صلاحية الاطلاع على الكريدي أو حسابك غير مخول لفتح هذه الشاشة.');
    }
    if (entityId && Array.isArray(S.credits) && S.credits.length > 0 && !S.credits.some((cr) => cr && String(cr.id) === entityId)) {
      showToast('تنبيه: سجل الكريدي المرتبط بهذا الإشعار لم يعد موجوداً.', 'info', 5000);
    }
    await allowedViewsActions.setView('credits');
    allowedViewsActions.closeModal();
    return true;
  }

  if (targetView === 'tasks') {
    if (!hasPermission('tasks.view')) {
      return await fallbackToSafeView('عذراً، لا تملك صلاحية الوصول إلى المهام والمتابعات.');
    }
    if (entityId && Array.isArray(S.tasks) && S.tasks.length > 0 && !S.tasks.some((tk) => tk && String(tk.id) === entityId)) {
      showToast('تنبيه: المهمة المرتبطة بهذا الإشعار تم حذفها أو نقلها.', 'info', 5000);
    }
    await allowedViewsActions.setView('tasks');
    allowedViewsActions.closeModal();
    return true;
  }

  if (targetView === 'employees') {
    if (!isGerant() && !hasPermission('users.view') && !hasPermission('permissions.view')) {
      return await fallbackToSafeView('عذراً، لا تملك صلاحية الوصول إلى إدارة الموظفين والصلاحيات.');
    }
    await allowedViewsActions.setView('employees');
    allowedViewsActions.closeModal();
    return true;
  }

  if (targetView === 'list') {
    if (!hasPermission('clients.view')) {
      return await fallbackToSafeView('عذراً، لا تملك صلاحية عرض قائمة العملاء.');
    }
    await allowedViewsActions.setView('list');
    allowedViewsActions.closeModal();
    return true;
  }

  if (hasPermission('dashboard.view')) {
    await allowedViewsActions.setView('dashboard');
    allowedViewsActions.closeModal();
    return true;
  }

  return false;
}

export async function consumePendingDeepLink() {
  if (!pendingDeepLink) parseInitialDeepLinkFromUrl();
  if (!pendingDeepLink || !currentUser || !currentStaffUser) return false;
  const toOpen = { ...pendingDeepLink };
  pendingDeepLink = null;
  const handled = await handleNotificationDeepLink(toOpen);
  if (typeof window !== 'undefined' && window.history && typeof window.history.replaceState === 'function') {
    try {
      const url = new URL(window.location.href);
      ['notifView', 'notifClientId', 'notifTab', 'notifEntityId', 'notifId'].forEach((k) => url.searchParams.delete(k));
      window.history.replaceState({}, document.title, url.toString());
    } catch (e) {}
  }
  return handled;
}

export async function initPwaAndServiceWorker() {
  if (pwaInitialized || typeof window === 'undefined') return;
  pwaInitialized = true;
  parseInitialDeepLinkFromUrl();

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    updateState({ pwaInstallReady: true });
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    updateState({ pwaInstallReady: false });
    showToast('تم تثبيت تطبيق PROGILIC CRM على جهازك بنجاح ✓', 'success');
  });

  if (!('serviceWorker' in navigator)) {
    updateState({ pushPermissionState: 'unsupported', pushSubscribedOnDevice: false });
    return;
  }

  try {
    swRegistration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    try {
      if (swRegistration && typeof swRegistration.update === 'function') {
        swRegistration.update().catch(() => {});
      }
    } catch (_) {}
    await refreshLocalPushSubscriptionState();

    navigator.serviceWorker.addEventListener('message', (event) => {
      const msg = event.data || {};
      if (msg.type === 'PROGILIC_NOTIFICATION_CLICK' && msg.data) {
        handleNotificationDeepLink(msg.data).catch(console.warn);
      } else if (msg.type === 'PROGILIC_PUSH_SUBSCRIPTION_CHANGED') {
        if (currentStaffUser && resolveTenantUidSafe()) {
          enablePushOnCurrentDevice({}, { silent: true }).catch(console.warn);
        }
      } else if (msg.type === 'PROGILIC_PUSH_RECEIVED' && msg.payload) {
        const p = msg.payload;
        const pid = String(p.id || p.data?.notificationId || '');
        if (pid) trackBoundedSet(recentSwPushIds, pid);
      }
    });
  } catch (err) {
    console.warn('[PWA] Service Worker registration notice:', err);
  }
}

export async function promptInstallPwaApp() {
  if (!deferredInstallPrompt) {
    const info = detectDeviceInfo();
    if (info.isIos && !info.isStandalone) {
      showToast('على iPhone/iPad: اضغط زر المشاركة (Share) في Safari ثم اختر "إضافة إلى الشاشة الرئيسية".', 'info', 6500);
    } else {
      showToast('التطبيق مثبت بالفعل أو يمكن تثبيته من قائمة المتصفح (Install App).', 'info', 4500);
    }
    return false;
  }

  try {
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    updateState({ pwaInstallReady: false });
    return outcome === 'accepted';
  } catch (err) {
    console.warn('[PWA] Install prompt error:', err);
    return false;
  }
}

/**
 * Mirrors current tenant staff permissions to the server push policy cache.
 * Called when employee permissions actually change (rate/cooldown-guarded).
 */
export async function syncStaffPoliciesToPushServer(tenantId = resolveTenantUidSafe(), _unusedOrOptions = {}) {
  if (!tenantId) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if (!auth?.currentUser || !staffSessionToken) return false;
  if (isClientQuotaBlocked()) return false;

  const force = Boolean(_unusedOrOptions && typeof _unusedOrOptions === 'object' && !Array.isArray(_unusedOrOptions) && _unusedOrOptions.force);
  if (_inFlightSyncPoliciesPromise) return _inFlightSyncPoliciesPromise;
  const now = Date.now();
  if (!force && _lastSyncPoliciesAt > 0 && (now - _lastSyncPoliciesAt) < SYNC_POLICIES_COOLDOWN_MS) {
    return true;
  }

  _inFlightSyncPoliciesPromise = (async () => {
    try {
      await authedPushFetch('/api/push/sync-policies', {
        method: 'POST',
        body: JSON.stringify({})
      });
      _lastSyncPoliciesAt = Date.now();
      return true;
    } catch (err) {
      console.warn('[Push] Policy sync notice:', err?.message || err);
      return false;
    }
  })().finally(() => {
    _inFlightSyncPoliciesPromise = null;
  });

  return _inFlightSyncPoliciesPromise;
}

/**
 * Enables Web Push notifications on the current device and binds the subscription
 * to the currently signed-in staff user (with exact live RBAC + category prefs).
 */
export async function enablePushOnCurrentDevice(prefsPatch = {}, options = {}) {
  const tenantId = resolveTenantUidSafe();
  const activeStaff = currentStaffUser;
  if (!tenantId || !activeStaff) {
    if (!options.silent) showToast('يرجى تسجيل الدخول بحساب الموظف أولاً لتفعيل الإشعارات.', 'error');
    return false;
  }

  const info = detectDeviceInfo();
  if (isEmbeddedInIframe() && typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
    if (!options.silent) {
      showToast('المتصفح يحظر إذن الإشعارات داخل نافذة المعاينة (iframe). افتح المنصة في تبويب مستقل ثم فعّل الإشعارات.', 'error', 7000);
    }
    return false;
  }

  if (info.isIos && !info.isStandalone) {
    if (!options.silent) {
      showToast('لتفعيل إشعارات iOS/iPadOS: أضف المنصة أولاً إلى الشاشة الرئيسية (Add to Home Screen) ثم افتحها من الأيقونة.', 'info', 7000);
    }
    return false;
  }

  if (!isPushApiSupported()) {
    updateState({ pushPermissionState: 'unsupported', pushSubscribedOnDevice: false });
    if (!options.silent) showToast('هذا المتصفح أو الوضع الحالي لا يدعم إشعارات الدفع الفورية (Web Push).', 'error');
    return false;
  }

  updateState({ pushSyncBusy: true });
  try {
    let permission = Notification.permission;
    if (permission === 'default') {
      permission = await Notification.requestPermission();
    }
    updateState({ pushPermissionState: permission });

    if (permission !== 'granted') {
      if (!options.silent) {
        const msg = isEmbeddedInIframe()
          ? 'المتصفح رفض الإذن لأن التطبيق مفتوح داخل إطار معاينة (iframe). افتح الرابط في تبويب مستقل لتفعيل الإشعارات.'
          : 'تم رفض إذن الإشعارات في المتصفح. يمكنك إعادة تفعيله من إعدادات الموقع في المتصفح.';
        showToast(msg, 'error', 6500);
      }
      return false;
    }

    const reg = await getReadyServiceWorkerRegistration();
    if (!reg || !reg.pushManager) {
      throw new Error('تعذر تهيئة عامل الخدمة (Service Worker) على هذا المتصفح.');
    }

    const keyResp = await authedPushFetch('/api/push/vapid-public-key', { method: 'GET' });
    const publicKey = String(keyResp?.publicKey || '').replace(/^VAPID_PUBLIC_KEY\s*=\s*/i, '').trim();
    if (!publicKey) throw new Error('MISSING_VAPID_PUBLIC_KEY');
    const expectedAppKey = urlBase64ToUint8Array(publicKey);

    let sub = await reg.pushManager.getSubscription();
    if (sub && sub.options && sub.options.applicationServerKey) {
      const currentKeyBytes = new Uint8Array(sub.options.applicationServerKey);
      if (!uint8ArraysEqual(currentKeyBytes, expectedAppKey)) {
        await sub.unsubscribe().catch(() => {});
        sub = null;
      }
    }
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: expectedAppKey
      });
    }

    const subJson = typeof sub.toJSON === 'function' ? sub.toJSON() : JSON.parse(JSON.stringify(sub));
    const deviceId = getOrCreatePushDeviceId();
    const existing = getCurrentDeviceRecordSafe(deviceId);
    const mergedPrefs = { ...getCurrentDevicePrefs(), ...(prefsPatch || {}) };

    const endpointHash = await computeEndpointHashHex(subJson.endpoint);
    const devicePayload = {
      id: deviceId,
      uid: tenantId,
      staffId: String(activeStaff.id),
      staffName: String(activeStaff.fullName || activeStaff.name || ''),
      active: true,
      platform: info.platform,
      deviceLabel: info.deviceLabel,
      permissionState: 'granted',
      endpoint: subJson.endpoint,
      endpointHash,
      isAttested: true,
      registrationHealthy: true,
      hasSubscription: true,
      subscription: subJson,
      prefs: mergedPrefs,
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    if (!staffSessionToken) {
      throw new Error('جلسة الموظف غير مفعلة حالياً (X-Staff-Session). أعد تسجيل الدخول بالموظف ثم أعد المحاولة.');
    }

    await authedPushFetch('/api/push/register', {
      method: 'POST',
      body: JSON.stringify({
        deviceId,
        staffId: String(activeStaff.id),
        staffName: devicePayload.staffName,
        active: true,
        platform: info.platform,
        deviceLabel: info.deviceLabel,
        permissionState: 'granted',
        subscription: subJson,
        prefs: mergedPrefs
      })
    });

    await checkAndConsumeSwRotationMarker(true);
    hasFetchedPushDevices = true;

    const nextDevicesList = [
      devicePayload,
      ...(S.pushDevices || []).filter((d) => d && d.id !== deviceId)
    ];
    updateState({
      pushDevices: nextDevicesList,
      pushSubscribedOnDevice: true,
      pushCloudRegistered: true,
      pushSyncError: '',
      pushPermissionState: 'granted'
    });
    _lastDevicesFetchAt = Date.now();

    if (!options.silent) {
      showToast('تم تفعيل الإشعارات الفورية على هذا الجهاز بنجاح ✓', 'success');
    }
    return true;
  } catch (err) {
    console.warn('[Push] Enable push error:', err);
    updateState({
      pushCloudRegistered: false,
      pushSyncError: String(err?.message || 'REGISTER_FAILED')
    });
    if (!options.silent) {
      showToast('تعذر تفعيل إشعارات الدفع حالياً: ' + (err?.message || ''), 'error');
    }
    return false;
  } finally {
    updateState({ pushSyncBusy: false });
  }
}

export async function disablePushOnCurrentDevice({ unsubscribeBrowser = true, silent = false } = {}) {
  const tenantId = resolveTenantUidSafe();
  const deviceId = getOrCreatePushDeviceId();
  const activeToken = staffSessionToken;
  updateState({ pushSyncBusy: true });

  try {
    if (unsubscribeBrowser && isPushApiSupported()) {
      const reg = await getReadyServiceWorkerRegistration();
      if (reg && reg.pushManager) {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await sub.unsubscribe().catch(() => {});
        }
      }
    }

    if (tenantId && auth?.currentUser && activeToken && navigator.onLine !== false) {
      await authedPushFetch('/api/push/unregister', {
        method: 'POST',
        headers: { 'X-Staff-Session': activeToken },
        body: JSON.stringify({ deviceId, remove: false })
      }).catch(() => {});
    }

    updateState({
      pushSubscribedOnDevice: false,
      pushCloudRegistered: false,
      pushSyncError: '',
      pushDevices: (S.pushDevices || []).map((d) =>
        d && d.id === deviceId ? { ...d, active: false, staffId: '', staffName: '' } : d
      )
    });
    if (!silent) showToast('تم إيقاف استقبال الإشعارات الفورية على هذا الجهاز.', 'info');
    return true;
  } finally {
    updateState({ pushSyncBusy: false });
  }
}

function getCurrentDeviceRecordSafe(deviceId) {
  return (S.pushDevices || []).find((d) => d && d.id === deviceId) || null;
}

/**
 * Shared-Device Security Guard:
 * Immediately rebinds the current browser push subscription to the newly active staff user.
 * Ensures a colleague on the same PC never receives the previous user's RBAC notifications.
 */
export async function bindCurrentStaffToDevice(staffMember) {
  const tenantId = resolveTenantUidSafe();
  if (!tenantId || !staffMember || !staffMember.id) return false;

  let boundOk = false;

  // Bind this device FIRST right after login so backgrounding the mobile PWA never drops registration
  if (isPushApiSupported() && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    if (!staffSessionToken) {
      updateState({
        pushCloudRegistered: false,
        pushSubscribedOnDevice: false,
        pushSyncError: 'جلسة الموظف السحابية غير مفعلة حالياً.'
      });
    } else {
      let lastBindErr = null;
      for (let bindAttempt = 0; bindAttempt < 2; bindAttempt++) {
        try {
          const reg = await getReadyServiceWorkerRegistration();
          const { subscription: sub } = await ensureValidBrowserSubscription(reg, { subscribeIfMissing: true });
          if (!sub) {
            throw new Error('SUBSCRIPTION_UNAVAILABLE');
          }
          const subJson = typeof sub.toJSON === 'function' ? sub.toJSON() : JSON.parse(JSON.stringify(sub));
          const deviceId = getOrCreatePushDeviceId();
          const existing = getCurrentDeviceRecordSafe(deviceId);
          const info = detectDeviceInfo();
          const mergedPrefs = getCurrentDevicePrefs();
          const endpointHash = await computeEndpointHashHex(subJson.endpoint);

          const devicePayload = {
            id: deviceId,
            uid: tenantId,
            staffId: String(staffMember.id),
            staffName: String(staffMember.fullName || staffMember.name || ''),
            active: true,
            platform: info.platform,
            deviceLabel: info.deviceLabel,
            permissionState: 'granted',
            endpoint: subJson.endpoint,
            endpointHash,
            isAttested: true,
            registrationHealthy: true,
            hasSubscription: true,
            subscription: subJson,
            prefs: mergedPrefs,
            createdAt: existing?.createdAt || new Date().toISOString(),
            updatedAt: new Date().toISOString()
          };

          await authedPushFetch('/api/push/register', {
            method: 'POST',
            body: JSON.stringify({
              deviceId,
              staffId: String(staffMember.id),
              staffName: devicePayload.staffName,
              active: true,
              platform: info.platform,
              deviceLabel: info.deviceLabel,
              permissionState: 'granted',
              subscription: subJson,
              prefs: mergedPrefs
            })
          });

          await checkAndConsumeSwRotationMarker(true);
          hasFetchedPushDevices = true;
          _lastDevicesFetchAt = Date.now();
          updateState({
            pushSubscribedOnDevice: true,
            pushCloudRegistered: true,
            pushSyncError: '',
            pushDevices: [
              devicePayload,
              ...(S.pushDevices || []).filter((d) => d && d.id !== deviceId)
            ]
          });
          boundOk = true;
          lastBindErr = null;
          break;
        } catch (err) {
          lastBindErr = err;
          const st = Number(err?.status || 0);
          if (
            st === 401 ||
            st === 403 ||
            st === 404 ||
            st === 429 ||
            err?.isQuotaExceeded ||
            err?.code === 'FIRESTORE_QUOTA_EXCEEDED' ||
            isClientQuotaBlocked() ||
            bindAttempt === 1
          ) {
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 900));
        }
      }
      if (!boundOk && lastBindErr) {
        console.warn('[Push] Bind staff device notice:', lastBindErr);
        updateState({
          pushCloudRegistered: false,
          pushSubscribedOnDevice: false,
          pushSyncError: String(lastBindErr?.message || 'BIND_FAILED')
        });
      }
    }
  }

  if (isClientQuotaBlocked()) {
    return boundOk;
  }

  // After login, X-Staff-Session becomes available: drain queued backup mirrors, activities, push intents, and outbox in strict order
  try {
    const tl = await import('./timelineService.js');
    if (typeof tl.syncPendingBackupMirrors === 'function') {
      await tl.syncPendingBackupMirrors(tenantId);
    }
    if (typeof tl.syncPendingActivities === 'function') {
      await tl.syncPendingActivities(tenantId);
    }
    if (typeof tl.syncPendingNotificationIntents === 'function') {
      await tl.syncPendingNotificationIntents(tenantId);
    }
  } catch (err) {
    console.warn('[Push] Ordered offline queue drain notice:', err);
  }
  if (!isClientQuotaBlocked()) {
    await recoverPendingPushOutbox().catch(() => {});
    if (!boundOk) {
      fetchPushDevicesViaApi().catch(() => {});
    }
    await refreshLocalPushSubscriptionState({ autoHeal: false }).catch(() => {});
  }

  return boundOk;
}

export async function unbindDeviceOnStaffLogout(explicitStaffToken = '') {
  const deviceId = getOrCreatePushDeviceId();
  const activeToken = String(explicitStaffToken || staffSessionToken || '').trim();
  if (!auth?.currentUser || !activeToken) return;

  try {
    await authedPushFetch('/api/push/unregister', {
      method: 'POST',
      headers: { 'X-Staff-Session': activeToken },
      body: JSON.stringify({ deviceId, remove: false })
    }).catch(() => {});
  } catch (e) {}
}

export async function saveNotificationPreferencesForDevice(prefsPatch = {}) {
  const tenantId = resolveTenantUidSafe();
  const activeStaff = currentStaffUser;
  if (!tenantId || !activeStaff) return false;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    showToast('تعذر حفظ تفضيلات الإشعارات: الجهاز غير متصل بالإنترنت حالياً.', 'error');
    return false;
  }
  if (!staffSessionToken) {
    showToast('تعذر حفظ تفضيلات الإشعارات: جلسة الموظف غير نشطة حالياً.', 'error');
    return false;
  }

  const STAFF_SYNCED_KEYS = [
    'credits', 'clients', 'tasks', 'issues', 'programs',
    'requirements', 'contacts', 'admin', 'muteSensitiveOnLockScreen'
  ];
  const shouldSyncPeers = Object.keys(prefsPatch || {}).some((k) => STAFF_SYNCED_KEYS.includes(k));

  const deviceId = getOrCreatePushDeviceId();
  const existing = getCurrentDeviceRecordSafe(deviceId);
  const nextPrefs = { ...getCurrentDevicePrefs(), ...prefsPatch };
  const info = detectDeviceInfo();
  const prefsUpdatedAt = Math.max(Date.now(), Number(existing?.prefsUpdatedAt || 0) + 1);

  try {
    let subJson = existing?.subscription || null;
    if (isPushApiSupported() && Notification.permission === 'granted') {
      const reg = await getReadyServiceWorkerRegistration();
      const sub = reg?.pushManager ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        subJson = typeof sub.toJSON === 'function' ? sub.toJSON() : JSON.parse(JSON.stringify(sub));
      }
    }

    const updatedDevice = {
      ...(existing || {}),
      id: deviceId,
      uid: tenantId,
      staffId: String(activeStaff.id),
      staffName: String(activeStaff.fullName || activeStaff.name || ''),
      active: Boolean(subJson || existing?.hasSubscription),
      platform: existing?.platform || info.platform,
      deviceLabel: existing?.deviceLabel || info.deviceLabel,
      permissionState: S.pushPermissionState || 'default',
      prefs: nextPrefs,
      prefsUpdatedAt,
      updatedAt: new Date().toISOString()
    };

    const registerRes = await authedPushFetch('/api/push/register', {
      method: 'POST',
      body: JSON.stringify({
        deviceId,
        staffId: String(activeStaff.id),
        staffName: updatedDevice.staffName,
        active: updatedDevice.active,
        platform: updatedDevice.platform,
        deviceLabel: updatedDevice.deviceLabel,
        permissionState: updatedDevice.permissionState,
        ...(subJson ? { subscription: subJson } : {}),
        prefs: nextPrefs,
        prefsUpdatedAt,
        syncAllStaffDevices: shouldSyncPeers
      })
    });

    const failedPeerSet = new Set((registerRes?.failedPeerDeviceIds || []).map(String));
    const nextList = [
      updatedDevice,
      ...(S.pushDevices || [])
        .filter((d) => d && d.id !== deviceId)
        .map((d) => {
          if (!shouldSyncPeers) return d;
          if (failedPeerSet.has(String(d.id))) return d;
          if (String(d.staffId || '') !== String(activeStaff.id)) return d;
          if (Number(d.prefsUpdatedAt || 0) >= prefsUpdatedAt) return d;
          const mergedPeerPrefs = { ...(d.prefs || {}) };
          for (const key of STAFF_SYNCED_KEYS) {
            if (key in nextPrefs) mergedPeerPrefs[key] = Boolean(nextPrefs[key]);
          }
          return { ...d, prefs: mergedPeerPrefs, prefsUpdatedAt, updatedAt: updatedDevice.updatedAt };
        })
    ];
    updateState({ pushDevices: nextList });
    _lastDevicesFetchAt = Date.now();
    if (registerRes?.partialPeerSync) {
      showToast('تم حفظ التفضيلات على هذا الجهاز، لكن تعذرت مزامنة بعض الأجهزة الأخرى.', 'info', 6000);
    }
    return true;
  } catch (err) {
    if (err?.status === 409 || err?.code === 'STALE_PREFERENCES') {
      fetchPushDevicesViaApi({ force: true }).catch(() => {});
      showToast('تم تحديث تفضيلات الإشعارات مؤخراً من جهاز آخر. تم تحميل الإعدادات الأحدث.', 'info', 6000);
      return false;
    }
    console.warn('[Push] Save preferences failed:', err);
    showToast('تعذر حفظ تفضيلات الإشعارات: ' + (err?.message || ''), 'error');
    return false;
  }
}

export async function removeRegisteredDeviceForStaff(deviceId) {
  const tenantId = resolveTenantUidSafe();
  const activeToken = staffSessionToken;
  if (!tenantId || !deviceId) return false;
  if (!auth?.currentUser || !activeToken) {
    showToast('جلسة الموظف غير نشطة حالياً لإزالة الجهاز من الخادم.', 'error');
    return false;
  }
  try {
    await authedPushFetch('/api/push/unregister', {
      method: 'POST',
      headers: { 'X-Staff-Session': activeToken },
      body: JSON.stringify({ deviceId, remove: true })
    });
    updateState({
      pushDevices: (S.pushDevices || []).filter((d) => d && d.id !== deviceId)
    });
    if (deviceId === getOrCreatePushDeviceId()) {
      await disablePushOnCurrentDevice({ unsubscribeBrowser: true, silent: true });
    }
    showToast('تم فصل الجهاز وإزالة اشتراك الإشعارات بنجاح.', 'info');
    return true;
  } catch (err) {
    showToast('تعذر إزالة الجهاز: ' + (err?.message || ''), 'error');
    return false;
  }
}

export async function sendTestPushForCurrentDevice() {
  const activeStaff = currentStaffUser;
  if (!activeStaff) {
    showToast('يرجى تسجيل الدخول كموظف أولاً.', 'error');
    return false;
  }

  try {
    const deviceId = getOrCreatePushDeviceId();
    let subJson = null;
    if (isPushApiSupported()) {
      const reg = await getReadyServiceWorkerRegistration();
      const { subscription: sub } = await ensureValidBrowserSubscription(reg, { subscribeIfMissing: true });
      if (sub) {
        subJson = typeof sub.toJSON === 'function' ? sub.toJSON() : JSON.parse(JSON.stringify(sub));
      }
    }

    const cloudHealth = await evaluateCurrentDeviceCloudHealth(subJson);
    if (!S.pushSubscribedOnDevice || !subJson || !cloudHealth.checked || !cloudHealth.healthy) {
      const enabled = await enablePushOnCurrentDevice({}, { silent: false });
      if (!enabled) return false;
      if (isPushApiSupported()) {
        const reg = await getReadyServiceWorkerRegistration();
        const { subscription: refreshedSub } = await ensureValidBrowserSubscription(reg, { subscribeIfMissing: false });
        if (refreshedSub) {
          subJson = typeof refreshedSub.toJSON === 'function' ? refreshedSub.toJSON() : JSON.parse(JSON.stringify(refreshedSub));
        }
      }
    }

    const prefs = getCurrentDevicePrefs();
    const invokeTestApi = () => authedPushFetch('/api/push/test', {
      method: 'POST',
      body: JSON.stringify({
        staffId: String(activeStaff.id),
        deviceId,
        subscription: subJson,
        silent: prefs.soundEnabled === false,
        title: 'اختبار إشعارات PROGILIC CRM ✓',
        body: `مرحباً ${activeStaff.fullName || activeStaff.name}، الإشعارات الفورية تعمل بنجاح على كافة أجهزتك النشطة.`
      })
    });

    let res;
    try {
      res = await invokeTestApi();
    } catch (firstErr) {
      if (firstErr?.status === 409 || firstErr?.code === 'DEVICE_NOT_REGISTERED_FOR_REAL_PUSH' || firstErr?.payload?.needsResync) {
        const resynced = await enablePushOnCurrentDevice({}, { silent: true });
        if (resynced) {
          if (isPushApiSupported()) {
            const reg = await getReadyServiceWorkerRegistration();
            const { subscription: syncedSub } = await ensureValidBrowserSubscription(reg, { subscribeIfMissing: false });
            if (syncedSub) {
              subJson = typeof syncedSub.toJSON === 'function' ? syncedSub.toJSON() : JSON.parse(JSON.stringify(syncedSub));
            }
          }
          res = await invokeTestApi();
        } else {
          throw firstErr;
        }
      } else {
        throw firstErr;
      }
    }

    if (res && res.currentDeviceDelivered && res.sent > 0) {
      const failedCount = Array.isArray(res.failedDevices) ? res.failedDevices.length : 0;
      if (failedCount > 0) {
        showToast(`تم الإرسال إلى هذا الجهاز و${Math.max(0, res.sent - 1)} أجهزة أخرى ✓ (تعذر الوصول إلى ${failedCount} جهاز قديم).`, 'info', 6500);
      } else {
        showToast(`تم التحقق والإرسال الفعلي إلى هذا الجهاز (${res.sent} جهاز نشط) بنجاح ✓`, 'success');
      }
      return true;
    }
    updateState({
      pushCloudRegistered: false,
      pushSubscribedOnDevice: false,
      pushSyncError: 'تعذر تأكيد وصول الإشعار التجريبي إلى هذا الجهاز.'
    });
    showToast('تعذر تأكيد وصول الإشعار إلى هذا الجهاز من الخادم. أعد تفعيل الإشعارات.', 'error');
    return false;
  } catch (err) {
    console.warn('[Push] Test push failed:', err);
    if (err?.status === 409 || err?.code === 'DEVICE_NOT_REGISTERED_FOR_REAL_PUSH') {
      updateState({
        pushCloudRegistered: false,
        pushSubscribedOnDevice: false,
        pushSyncError: err?.message || 'الجهاز غير مسجل في السحابة.'
      });
    }
    showToast('تعذر إرسال الإشعار التجريبي: ' + (err?.message || ''), 'error');
    return false;
  }
}

/**
 * Generates and dispatches a permission-synchronized NotificationItem + Web Push
 * exclusively via the authoritative backend engine (/api/push/dispatch).
 */
export async function dispatchNotificationFromActivity(activity, meta = {}) {
  const detailed = Boolean(meta?.detailed);
  const tenantId = resolveTenantUidSafe();
  if (!tenantId || tenantId === 'offline-tenant') {
    return detailed ? { ok: false, notif: null, permanentFailure: false, status: 0, reason: 'no_tenant' } : null;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return detailed ? { ok: false, notif: null, permanentFailure: false, status: 0, reason: 'offline' } : null;
  }
  if (!auth?.currentUser || !staffSessionToken) {
    return detailed ? { ok: false, notif: null, permanentFailure: false, status: 0, reason: 'no_staff_session' } : null;
  }
  if (S.quotaExceeded || (typeof globalThis !== 'undefined' && globalThis.__progilicFirestoreQuotaExceeded)) {
    return detailed ? { ok: false, notif: null, permanentFailure: false, status: 0, reason: 'quota_exceeded' } : null;
  }

  const notif = buildNotificationFromActivity(activity, tenantId, meta || {});
  if (!notif) {
    return detailed ? { ok: false, notif: null, permanentFailure: true, status: 400, reason: 'unmapped_or_blocked_activity' } : null;
  }

  trackBoundedSet(dispatchedLocallyNotifIds, notif.id);

  try {
    const dispatchRes = await authedPushFetch('/api/push/dispatch', {
      method: 'POST',
      body: JSON.stringify({
        notification: notif
      })
    });

    if (dispatchRes && Array.isArray(dispatchRes.goneDeviceIds) && dispatchRes.goneDeviceIds.length > 0) {
      const goneSet = new Set(dispatchRes.goneDeviceIds.map(String));
      updateState({
        pushDevices: (S.pushDevices || []).filter((d) => d && !goneSet.has(String(d.id)))
      });
    }

    if (dispatchRes && (dispatchRes.outboxStatus === 'partial' || dispatchRes.outboxStatus === 'failed')) {
      setTimeout(() => {
        recoverPendingPushOutbox().catch(() => {});
      }, 3500);
    }

    const savedNotif = {
      ...notif,
      ...(dispatchRes?.notificationId ? { id: dispatchRes.notificationId } : {})
    };
    return detailed
      ? { ok: true, notif: savedNotif, permanentFailure: false, status: 200, dispatchRes }
      : savedNotif;
  } catch (err) {
    console.warn('[Push] Notification dispatch pipeline notice:', err?.message || err);
    const status = Number(err?.status || 0);
    const permanentFailure = [400, 403, 404].includes(status) && err?.code !== 'SESSION_REVOKED';
    return detailed
      ? { ok: false, notif: null, permanentFailure, status, error: err?.message || String(err || '') }
      : null;
  }
}

export async function markNotificationAsReadInCloud(notificationId) {
  const tenantId = resolveTenantUidSafe();
  const staffId = String(currentStaffUser?.id || '');
  if (!tenantId || !staffId || !notificationId) return false;

  const list = Array.isArray(S.notifications) ? S.notifications : [];
  const target = list.find((n) => n && n.id === notificationId);
  if (!target) return false;

  const currentRead = Array.isArray(target.readByStaffIds) ? target.readByStaffIds.map(String) : [];
  if (currentRead.includes(staffId)) return true;

  const nextRead = [...currentRead, staffId];
  updateState({
    notifications: list.map((n) => (n && n.id === notificationId ? { ...n, readByStaffIds: nextRead } : n))
  });

  if (navigator.onLine !== false && auth?.currentUser && staffSessionToken) {
    await authedPushFetch('/api/push/notifications-state', {
      method: 'POST',
      body: JSON.stringify({ action: 'read', notificationId })
    }).catch((err) => console.warn('[Notif] Mark read notice:', err));
  }
  return true;
}

export async function markAllVisibleNotificationsAsRead() {
  const tenantId = resolveTenantUidSafe();
  const activeStaff = currentStaffUser;
  if (!tenantId || !activeStaff) return 0;

  const staffId = String(activeStaff.id || '');
  const visible = filterNotificationsForStaff(S.notifications || [], activeStaff);
  const unread = visible.filter((n) => !n.isRead);
  if (unread.length === 0) return 0;

  const unreadIds = new Set(unread.map((u) => u.id));
  updateState({
    notifications: (S.notifications || []).map((n) => {
      if (!n || !unreadIds.has(n.id)) return n;
      const readBy = Array.isArray(n.readByStaffIds) ? n.readByStaffIds.map(String) : [];
      return readBy.includes(staffId) ? n : { ...n, readByStaffIds: [...readBy, staffId] };
    })
  });

  if (navigator.onLine !== false && auth?.currentUser && staffSessionToken) {
    await authedPushFetch('/api/push/notifications-state', {
      method: 'POST',
      body: JSON.stringify({ action: 'read-all' })
    }).catch(() => {});
  }
  return unread.length;
}

export async function dismissNotificationForCurrentStaff(notificationId) {
  const tenantId = resolveTenantUidSafe();
  const staffId = String(currentStaffUser?.id || '');
  if (!tenantId || !staffId || !notificationId) return false;

  const list = Array.isArray(S.notifications) ? S.notifications : [];
  const target = list.find((n) => n && n.id === notificationId);
  if (!target) return false;

  const currentDismissed = Array.isArray(target.dismissedByStaffIds) ? target.dismissedByStaffIds.map(String) : [];
  if (currentDismissed.includes(staffId)) return true;

  const nextDismissed = [...currentDismissed, staffId];
  updateState({
    notifications: list.map((n) => (n && n.id === notificationId ? { ...n, dismissedByStaffIds: nextDismissed } : n))
  });

  if (navigator.onLine !== false && auth?.currentUser && staffSessionToken) {
    await authedPushFetch('/api/push/notifications-state', {
      method: 'POST',
      body: JSON.stringify({ action: 'dismiss', notificationId })
    }).catch((err) => console.warn('[Notif] Dismiss notice:', err));
  }
  return true;
}

export function getVisibleNotificationsForCurrentStaff() {
  if (!currentStaffUser) return [];
  return filterNotificationsForStaff(S.notifications || [], currentStaffUser);
}

export { getAllowedNotificationCategoriesForStaff, NOTIFICATION_CATEGORIES };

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
  staffUsers,
  updateState,
  hasPermission,
  isGerant,
  getActiveTenantId
} from '../state/store.js';
import {
  savePushDeviceForTenant,
  deletePushDeviceForTenant,
  saveNotificationForTenant,
  updateNotificationStateForStaff,
  getPushDevicesForTenant,
  getNotificationsForTenant
} from '../firebase/service.js';
import {
  DEFAULT_NOTIFICATION_PREFS,
  NOTIFICATION_CATEGORIES,
  buildNotificationFromActivity,
  filterNotificationsForStaff,
  getAllowedNotificationCategoriesForStaff
} from './notificationPolicy.js';
import { showToast } from '../utils/toast.js';

const DEVICE_ID_STORAGE_KEY = 'progilic_push_device_id';
let swRegistration = null;
let deferredInstallPrompt = null;
let pwaInitialized = false;
let pendingDeepLink = null;
let lastPolicySyncHash = '';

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

async function getFirebaseIdTokenSafe() {
  try {
    if (auth && auth.currentUser && typeof auth.currentUser.getIdToken === 'function') {
      return await auth.currentUser.getIdToken();
    }
  } catch (e) {
    console.warn('[Push] Failed getting Firebase ID token:', e);
  }
  return null;
}

async function authedPushFetch(path, options = {}) {
  const token = await getFirebaseIdTokenSafe();
  if (!token) {
    throw new Error('UNAUTHENTICATED');
  }
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
    ...(options.headers || {})
  };
  const resp = await fetch(path, {
    ...options,
    headers
  });
  const contentType = String(resp.headers?.get?.('content-type') || '').toLowerCase();
  const rawText = await resp.text();
  let json = {};
  if (rawText) {
    try {
      json = JSON.parse(rawText);
    } catch {
      if (resp.ok && contentType.includes('text/html')) {
        throw new Error('خدمة الخادم للإشعارات غير متوفرة على هذا الرابط الساكن؛ افتح رابط التطبيق المباشر أو أعد نشره مع الخادم.');
      }
    }
  }
  if (!resp.ok) {
    const err = new Error(json?.error || `HTTP_${resp.status}`);
    err.status = resp.status;
    err.payload = json;
    throw err;
  }
  return json;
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

export async function refreshLocalPushSubscriptionState() {
  if (typeof window === 'undefined') return;
  const supported = isPushApiSupported();
  const permissionState = !supported
    ? 'unsupported'
    : (typeof Notification !== 'undefined' ? Notification.permission : 'default');

  let subscribed = false;
  if (supported && navigator.serviceWorker) {
    try {
      const reg = swRegistration || (await navigator.serviceWorker.getRegistration('/'));
      if (reg && reg.pushManager) {
        swRegistration = reg;
        const sub = await reg.pushManager.getSubscription();
        subscribed = Boolean(sub && sub.endpoint);
      }
    } catch (e) {
      console.warn('[Push] Subscription check failed:', e);
    }
  }

  updateState({
    pushPermissionState: permissionState,
    pushSubscribedOnDevice: subscribed
  });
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
  const notifId = String(payload.notifId || payload.id || '').trim();

  // Enforce live CRM RBAC gate before opening any deep-linked screen
  const allowedViewsActions = await import('./actions/uiActions.js');
  const clientActions = await import('./actions/clientActions.js');

  if (notifId) {
    markNotificationAsReadInCloud(notifId).catch(console.warn);
  }

  if (targetClientId && Number.isFinite(targetClientId)) {
    const exists = (clients || []).some((c) => c && Number(c.id) === targetClientId);
    if (exists && hasPermission('clients.view')) {
      await clientActions.selClient(targetClientId);
      if (targetTab && targetTab !== 'overview') {
        allowedViewsActions.setTab(targetTab);
      }
      allowedViewsActions.closeModal();
      return true;
    }
  }

  if (targetView === 'credits' && hasPermission('credits.view')) {
    await allowedViewsActions.setView('credits');
    allowedViewsActions.closeModal();
    return true;
  }
  if (targetView === 'tasks' && hasPermission('tasks.view')) {
    await allowedViewsActions.setView('tasks');
    allowedViewsActions.closeModal();
    return true;
  }
  if (targetView === 'employees' && (isGerant() || hasPermission('users.view') || hasPermission('permissions.view'))) {
    await allowedViewsActions.setView('employees');
    allowedViewsActions.closeModal();
    return true;
  }
  if (targetView === 'list' && hasPermission('clients.view')) {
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
        if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
          showToast(p.title ? `${p.title}: ${p.body}` : (p.body || 'إشعار جديد'), 'info', 5000);
        }
        const tid = resolveTenantUidSafe();
        if (tid && tid !== 'offline-tenant') {
          getNotificationsForTenant(tid, 60).then((notifs) => {
            if (Array.isArray(notifs) && notifs.length > 0) {
              updateState({ notifications: notifs });
            }
          }).catch(() => {});
          getPushDevicesForTenant(tid).then((devs) => {
            if (Array.isArray(devs) && devs.length > 0) {
              updateState({ pushDevices: devs });
            }
          }).catch(() => {});
        }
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
 * Called on staff login, permission changes, and realtime staff snapshot updates.
 */
export async function syncStaffPoliciesToPushServer(tenantId = resolveTenantUidSafe(), staffList = S.staffUsers || staffUsers || []) {
  if (!tenantId || !Array.isArray(staffList) || staffList.length === 0) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if (!auth?.currentUser) return false;

  const compact = staffList.map((s) => ({
    id: String(s.id || ''),
    role: String(s.role || ''),
    status: String(s.status || ''),
    department: String(s.department || ''),
    name: String(s.name || s.fullName || ''),
    permissions: s.permissions || {}
  }));
  const hash = `${tenantId}:${JSON.stringify(compact)}`;
  if (hash === lastPolicySyncHash) return true;

  try {
    await authedPushFetch('/api/push/sync-policies', {
      method: 'POST',
      body: JSON.stringify({ staffList: compact })
    });
    lastPolicySyncHash = hash;
    return true;
  } catch (err) {
    console.warn('[Push] Policy sync notice:', err?.message || err);
    return false;
  }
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

    const reg = swRegistration || (await navigator.serviceWorker.register('/sw.js', { scope: '/' }));
    swRegistration = reg;
    await navigator.serviceWorker.ready;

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
      subscription: subJson,
      prefs: mergedPrefs,
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    await savePushDeviceForTenant(tenantId, devicePayload);
    await syncStaffPoliciesToPushServer(tenantId, S.staffUsers || staffUsers || []);
    await authedPushFetch('/api/push/register', {
      method: 'POST',
      body: JSON.stringify({
        deviceId,
        staffId: String(activeStaff.id),
        staffName: devicePayload.staffName,
        active: true,
        platform: info.platform,
        deviceLabel: info.deviceLabel,
        subscription: subJson,
        prefs: mergedPrefs,
        staffList: (S.staffUsers || staffUsers || []).map((s) => ({
          id: s.id,
          role: s.role,
          status: s.status,
          permissions: s.permissions || {}
        }))
      })
    });

    updateState({ pushSubscribedOnDevice: true, pushPermissionState: 'granted' });
    if (!options.silent) {
      showToast('تم تفعيل الإشعارات الفورية على هذا الجهاز بنجاح ✓', 'success');
    }
    return true;
  } catch (err) {
    console.warn('[Push] Enable push error:', err);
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
  updateState({ pushSyncBusy: true });

  try {
    if (unsubscribeBrowser && isPushApiSupported()) {
      const reg = swRegistration || (await navigator.serviceWorker.getRegistration('/'));
      if (reg && reg.pushManager) {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await sub.unsubscribe().catch(() => {});
        }
      }
    }

    if (tenantId && auth?.currentUser && navigator.onLine !== false) {
      const existing = getCurrentDeviceRecordSafe(deviceId);
      if (existing) {
        await savePushDeviceForTenant(tenantId, {
          ...existing,
          active: false,
          subscription: unsubscribeBrowser ? null : existing.subscription,
          endpoint: unsubscribeBrowser ? '' : existing.endpoint,
          updatedAt: new Date().toISOString()
        }).catch(() => {});
      }
      await authedPushFetch('/api/push/unregister', {
        method: 'POST',
        body: JSON.stringify({ deviceId, remove: false })
      }).catch(() => {});
    }

    updateState({ pushSubscribedOnDevice: false });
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

  await syncStaffPoliciesToPushServer(tenantId, S.staffUsers || staffUsers || []);
  await refreshLocalPushSubscriptionState();

  if (!isPushApiSupported() || Notification.permission !== 'granted') return false;
  try {
    const reg = swRegistration || (await navigator.serviceWorker.getRegistration('/'));
    const sub = reg?.pushManager ? await reg.pushManager.getSubscription() : null;
    if (!sub) return false;

    const subJson = typeof sub.toJSON === 'function' ? sub.toJSON() : JSON.parse(JSON.stringify(sub));
    const deviceId = getOrCreatePushDeviceId();
    const existing = getCurrentDeviceRecordSafe(deviceId);
    const info = detectDeviceInfo();
    const mergedPrefs = getCurrentDevicePrefs();

    await savePushDeviceForTenant(tenantId, {
      id: deviceId,
      uid: tenantId,
      staffId: String(staffMember.id),
      staffName: String(staffMember.fullName || staffMember.name || ''),
      active: true,
      platform: info.platform,
      deviceLabel: info.deviceLabel,
      permissionState: 'granted',
      endpoint: subJson.endpoint,
      subscription: subJson,
      prefs: mergedPrefs,
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }).catch(() => {});

    await authedPushFetch('/api/push/register', {
      method: 'POST',
      body: JSON.stringify({
        deviceId,
        staffId: String(staffMember.id),
        staffName: String(staffMember.fullName || staffMember.name || ''),
        active: true,
        platform: info.platform,
        deviceLabel: info.deviceLabel,
        subscription: subJson,
        prefs: mergedPrefs,
        staffList: (S.staffUsers || staffUsers || []).map((s) => ({
          id: s.id,
          role: s.role,
          status: s.status,
          permissions: s.permissions || {}
        }))
      })
    }).catch(() => {});

    updateState({ pushSubscribedOnDevice: true });
    return true;
  } catch (err) {
    console.warn('[Push] Bind staff device notice:', err);
    return false;
  }
}

export async function unbindDeviceOnStaffLogout() {
  const tenantId = resolveTenantUidSafe();
  const deviceId = getOrCreatePushDeviceId();
  if (!auth?.currentUser) return;

  try {
    if (tenantId && navigator.onLine !== false) {
      const existing = getCurrentDeviceRecordSafe(deviceId);
      if (existing) {
        await savePushDeviceForTenant(tenantId, {
          ...existing,
          staffId: '',
          staffName: '',
          active: false,
          updatedAt: new Date().toISOString()
        }).catch(() => {});
      }
    }
    await authedPushFetch('/api/push/unregister', {
      method: 'POST',
      body: JSON.stringify({ deviceId, remove: false })
    }).catch(() => {});
  } catch (e) {}
}

export async function saveNotificationPreferencesForDevice(prefsPatch = {}) {
  const tenantId = resolveTenantUidSafe();
  const activeStaff = currentStaffUser;
  if (!tenantId || !activeStaff) return false;

  const deviceId = getOrCreatePushDeviceId();
  const existing = getCurrentDeviceRecordSafe(deviceId);
  const nextPrefs = { ...getCurrentDevicePrefs(), ...prefsPatch };
  const info = detectDeviceInfo();

  try {
    let subJson = existing?.subscription || null;
    if (isPushApiSupported() && Notification.permission === 'granted') {
      const reg = swRegistration || (await navigator.serviceWorker.getRegistration('/'));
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
      active: Boolean(subJson),
      platform: existing?.platform || info.platform,
      deviceLabel: existing?.deviceLabel || info.deviceLabel,
      permissionState: S.pushPermissionState || 'default',
      endpoint: subJson?.endpoint || existing?.endpoint || '',
      subscription: subJson,
      prefs: nextPrefs,
      updatedAt: new Date().toISOString()
    };

    const saved = await savePushDeviceForTenant(tenantId, updatedDevice);
    const nextList = [
      saved,
      ...(S.pushDevices || []).filter((d) => d && d.id !== saved.id)
    ];
    updateState({ pushDevices: nextList });

    if (subJson) {
      await authedPushFetch('/api/push/register', {
        method: 'POST',
        body: JSON.stringify({
          deviceId,
          staffId: String(activeStaff.id),
          staffName: updatedDevice.staffName,
          active: true,
          platform: updatedDevice.platform,
          deviceLabel: updatedDevice.deviceLabel,
          subscription: subJson,
          prefs: nextPrefs
        })
      }).catch(() => {});
    }
    return true;
  } catch (err) {
    console.warn('[Push] Save preferences failed:', err);
    showToast('تعذر حفظ تفضيلات الإشعارات: ' + (err?.message || ''), 'error');
    return false;
  }
}

export async function removeRegisteredDeviceForStaff(deviceId) {
  const tenantId = resolveTenantUidSafe();
  if (!tenantId || !deviceId) return false;
  try {
    await deletePushDeviceForTenant(tenantId, deviceId);
    await authedPushFetch('/api/push/unregister', {
      method: 'POST',
      body: JSON.stringify({ deviceId, remove: true })
    }).catch(() => {});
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

  if (!S.pushSubscribedOnDevice) {
    const enabled = await enablePushOnCurrentDevice({}, { silent: false });
    if (!enabled) return false;
  }

  try {
    const deviceId = getOrCreatePushDeviceId();
    const prefs = getCurrentDevicePrefs();
    let subJson = getCurrentDeviceRecordSafe(deviceId)?.subscription || null;
    if (isPushApiSupported()) {
      const reg = swRegistration || (await navigator.serviceWorker.getRegistration('/'));
      const sub = reg?.pushManager ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        subJson = typeof sub.toJSON === 'function' ? sub.toJSON() : JSON.parse(JSON.stringify(sub));
      }
    }

    const res = await authedPushFetch('/api/push/test', {
      method: 'POST',
      body: JSON.stringify({
        staffId: String(activeStaff.id),
        deviceId,
        subscription: subJson,
        silent: prefs.soundEnabled === false,
        title: 'اختبار إشعارات PROGILIC CRM ✓',
        body: `مرحباً ${activeStaff.fullName || activeStaff.name}، الإشعارات الفورية تعمل بنجاح وفق صلاحياتك الحالية.`
      })
    });
    if (res.sent > 0) {
      showToast('تم إرسال إشعار تجريبي إلى جهازك بنجاح ✓', 'success');
      return true;
    }
    showToast('تم التحقق ولكن لم يلتقط المتصفح أي جهاز نشط مسجل. أعد تفعيل الإشعارات.', 'info');
    return false;
  } catch (err) {
    console.warn('[Push] Test push failed:', err);
    showToast('تعذر إرسال الإشعار التجريبي: ' + (err?.message || ''), 'error');
    return false;
  }
}

/**
 * Generates and dispatches a permission-synchronized NotificationItem + Web Push
 * whenever a real CRM operation is logged.
 */
export async function dispatchNotificationFromActivity(activity, meta = {}) {
  const tenantId = resolveTenantUidSafe();
  if (!tenantId || tenantId === 'offline-tenant') return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  if (!auth?.currentUser) return null;
  if (S.quotaExceeded || (typeof globalThis !== 'undefined' && globalThis.__progilicFirestoreQuotaExceeded)) {
    return null;
  }

  const notif = buildNotificationFromActivity(activity, tenantId, meta || {});
  if (!notif) return null;

  try {
    // 1. Save persistent NotificationItem for In-App Notification Center
    const savedNotif = await saveNotificationForTenant(tenantId, notif);
    const prevNotifs = Array.isArray(S.notifications) ? S.notifications : [];
    updateState({
      notifications: [savedNotif, ...prevNotifs.filter((x) => x && x.id !== savedNotif.id)].slice(0, 120)
    });

    // 2. Dispatch OS Push Notifications via server VAPID engine (filtered strictly by server RBAC)
    const compactStaff = (S.staffUsers || staffUsers || []).map((s) => ({
      id: String(s.id || ''),
      role: String(s.role || ''),
      status: String(s.status || ''),
      department: String(s.department || ''),
      name: String(s.name || s.fullName || ''),
      permissions: s.permissions || {}
    }));

    let currentDevices = Array.isArray(S.pushDevices) ? S.pushDevices : [];
    try {
      const freshDevices = await getPushDevicesForTenant(tenantId);
      if (Array.isArray(freshDevices) && freshDevices.length > 0) {
        currentDevices = freshDevices;
        updateState({ pushDevices: freshDevices });
      }
    } catch (_) {}

    const dispatchRes = await authedPushFetch('/api/push/dispatch', {
      method: 'POST',
      body: JSON.stringify({
        notification: savedNotif,
        staffList: compactStaff,
        devices: currentDevices
      })
    }).catch((err) => {
      console.warn('[Push] Server dispatch notice:', err?.message || err);
      return null;
    });

    if (dispatchRes && Array.isArray(dispatchRes.goneDeviceIds) && dispatchRes.goneDeviceIds.length > 0) {
      for (const staleId of dispatchRes.goneDeviceIds) {
        deletePushDeviceForTenant(tenantId, staleId).catch(() => {});
      }
    }

    return savedNotif;
  } catch (err) {
    console.warn('[Push] Notification dispatch pipeline notice:', err?.message || err);
    return null;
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

  if (navigator.onLine !== false && auth?.currentUser) {
    await updateNotificationStateForStaff(tenantId, notificationId, {
      readByStaffIds: nextRead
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

  if (navigator.onLine !== false && auth?.currentUser) {
    await Promise.all(
      unread.slice(0, 30).map((n) => {
        const nextRead = [...new Set([...(n.readByStaffIds || []).map(String), staffId])];
        return updateNotificationStateForStaff(tenantId, n.id, { readByStaffIds: nextRead }).catch(() => {});
      })
    );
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

  if (navigator.onLine !== false && auth?.currentUser) {
    await updateNotificationStateForStaff(tenantId, notificationId, {
      dismissedByStaffIds: nextDismissed
    }).catch((err) => console.warn('[Notif] Dismiss notice:', err));
  }
  return true;
}

export function getVisibleNotificationsForCurrentStaff() {
  if (!currentStaffUser) return [];
  return filterNotificationsForStaff(S.notifications || [], currentStaffUser);
}

export { getAllowedNotificationCategoriesForStaff, NOTIFICATION_CATEGORIES };

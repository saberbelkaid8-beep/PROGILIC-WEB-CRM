/* PROGILIC CRM v3 — Service Worker for Offline App Shell & Permission-Scoped Web Push */
const SW_VERSION = 'progilic-crm-sw-v4';
const APP_SHELL_CACHE = `${SW_VERSION}-shell`;
const ROTATION_MARKER_KEY = '/__progilic_pending_push_rotation';
const DEFAULT_NOTIFICATION_ICON = '/icons/icon-192.png';
const DEFAULT_NOTIFICATION_BADGE = '/icons/badge-96.png';
const PRECACHE_URLS = [
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/badge-96.png',
  '/icons/badge-72.png',
  '/icons/badge.png',
  '/icons/apple-touch-icon.png',
  '/assets/aistudio/progilic-logo-p.png'
];

function resolveNotificationIcon(rawIcon) {
  const val = typeof rawIcon === 'string' ? rawIcon.trim() : '';
  if (!val) return DEFAULT_NOTIFICATION_ICON;
  if (val.includes('maskable') || val.includes('apple-touch-icon')) {
    return DEFAULT_NOTIFICATION_ICON;
  }
  return val;
}

function resolveNotificationBadge(rawBadge) {
  const val = typeof rawBadge === 'string' ? rawBadge.trim() : '';
  if (
    !val ||
    val.includes('icon-192') ||
    val.includes('icon-512') ||
    val.includes('maskable') ||
    val.includes('apple-touch-icon') ||
    val.includes('badge-color')
  ) {
    return DEFAULT_NOTIFICATION_BADGE;
  }
  return val;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_SHELL_CACHE)
      .then(async (cache) => {
        await Promise.all(
          PRECACHE_URLS.map(async (url) => {
            try {
              const req = typeof Request !== 'undefined' ? new Request(url, { cache: 'reload' }) : url;
              await cache.add(req);
            } catch (_) {
              try {
                await cache.add(url);
              } catch (__) {}
            }
          })
        );
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith('progilic-crm-sw-') && key !== APP_SHELL_CACHE)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

// Network-first fetch strategy strictly for static public assets; never intercept API/Firestore/Auth
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch (_) {
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/src/') || url.pathname.startsWith('/@')) return;

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const netRes = await fetch(req);
        if (netRes && netRes.ok) {
          const copy = netRes.clone();
          caches.open(APP_SHELL_CACHE).then((cache) => cache.put('/', copy)).catch(() => {});
        }
        return netRes;
      } catch (_) {
        const cached = await caches.match('/');
        return cached || Response.error();
      }
    })());
    return;
  }

  if (
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/assets/') ||
    url.pathname === '/manifest.webmanifest'
  ) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const net = fetch(req).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(APP_SHELL_CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        }).catch(() => cached);
        return cached || net;
      })
    );
  }
});

// Receive OS-Level Background Push Notification (even when browser tab is closed)
self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch (_) {
      try {
        payload = { title: 'PROGILIC CRM', body: event.data.text() };
      } catch (__) {
        payload = { title: 'PROGILIC CRM', body: 'لديك إشعار جديد في المنصة.' };
      }
    }
  }

  const title = String(payload.title || 'PROGILIC CRM').slice(0, 140);
  const body = String(payload.body || 'تم تسجيل تحديث جديد في المنصة.').slice(0, 320);
  const tag = String(payload.tag || payload.idempotencyKey || payload.id || `progilic-${Date.now()}`).slice(0, 128);
  const data = {
    notificationId: payload.id || '',
    category: payload.category || 'system',
    view: payload.deepLinkView || '',
    tab: payload.deepLinkTab || '',
    clientId: payload.clientId ?? null,
    entityId: payload.entityId || '',
    tenantId: payload.tenantId || '',
    targetStaffIds: Array.isArray(payload.targetStaffIds) ? payload.targetStaffIds : []
  };

  const options = {
    body,
    icon: resolveNotificationIcon(payload.icon),
    badge: resolveNotificationBadge(payload.badge),
    tag,
    renotify: payload.renotify !== false,
    requireInteraction: Boolean(payload.requireInteraction),
    silent: Boolean(payload.silent),
    dir: 'rtl',
    lang: 'ar',
    timestamp: payload.timestamp ? Number(payload.timestamp) : Date.now(),
    data
  };

  event.waitUntil((async () => {
    await self.registration.showNotification(title, options);
    const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windowClients) {
      try {
        client.postMessage({
          type: 'PROGILIC_PUSH_RECEIVED',
          payload: { ...payload, title, body, data }
        });
      } catch (_) {}
    }
  })());
});

// Deep-Link Navigation when user clicks OS Notification
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification?.data || {};

  const targetUrl = new URL('/', self.location.origin);
  if (data.view) targetUrl.searchParams.set('notifView', String(data.view));
  if (data.clientId !== null && data.clientId !== undefined && data.clientId !== '') {
    targetUrl.searchParams.set('notifClientId', String(data.clientId));
  }
  if (data.tab) targetUrl.searchParams.set('notifTab', String(data.tab));
  if (data.entityId) targetUrl.searchParams.set('notifEntityId', String(data.entityId));
  if (data.notificationId) targetUrl.searchParams.set('notifId', String(data.notificationId));

  event.waitUntil((async () => {
    const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windowClients) {
      if (client.url && client.url.startsWith(self.location.origin)) {
        try {
          if ('focus' in client) await client.focus();
          client.postMessage({ type: 'PROGILIC_NOTIFICATION_CLICK', data });
          return;
        } catch (_) {}
      }
    }
    if (self.clients.openWindow) {
      await self.clients.openWindow(targetUrl.toString());
    }
  })());
});

function swUrlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

// Handle automatic browser push subscription rotation (even when PWA windows are closed)
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    try {
      let applicationServerKey = event.oldSubscription?.options?.applicationServerKey || null;
      if (!applicationServerKey) {
        try {
          const keyResp = await fetch('/api/push/vapid-public-key', { cache: 'no-store' });
          if (keyResp && keyResp.ok) {
            const keyJson = await keyResp.json();
            const pk = String(keyJson?.publicKey || '').replace(/^VAPID_PUBLIC_KEY\s*=\s*/i, '').trim();
            if (pk) applicationServerKey = swUrlBase64ToUint8Array(pk);
          }
        } catch (_) {}
      }
      const subscribeOpts = applicationServerKey
        ? { userVisibleOnly: true, applicationServerKey }
        : (event.oldSubscription?.options || { userVisibleOnly: true });

      const newSub = await self.registration.pushManager.subscribe(subscribeOpts);
      const newSubJson = typeof newSub?.toJSON === 'function' ? newSub.toJSON() : null;

      try {
        const cache = await caches.open(APP_SHELL_CACHE);
        await cache.put(
          ROTATION_MARKER_KEY,
          new Response(JSON.stringify({ rotatedAt: Date.now(), endpoint: newSubJson?.endpoint || '' }), {
            headers: { 'Content-Type': 'application/json' }
          })
        );
      } catch (_) {}

      const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windowClients) {
        client.postMessage({
          type: 'PROGILIC_PUSH_SUBSCRIPTION_CHANGED',
          subscription: newSubJson
        });
      }
    } catch (_) {}
  })());
});

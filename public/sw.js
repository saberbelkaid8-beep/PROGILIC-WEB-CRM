/* PROGILIC CRM v3 — Service Worker for Offline App Shell & Permission-Scoped Web Push */
const SW_VERSION = 'progilic-crm-sw-v2';
const APP_SHELL_CACHE = `${SW_VERSION}-shell`;
const PRECACHE_URLS = [
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/assets/aistudio/progilic-logo-p.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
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
    event.respondWith(
      fetch(req).catch(() => caches.match('/') || Response.error())
    );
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
    icon: payload.icon || '/icons/icon-192.png',
    badge: payload.badge || '/icons/icon-192.png',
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

// Handle automatic browser push subscription rotation
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    try {
      const opts = event.oldSubscription?.options || { userVisibleOnly: true };
      const newSub = await self.registration.pushManager.subscribe(opts);
      const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windowClients) {
        client.postMessage({
          type: 'PROGILIC_PUSH_SUBSCRIPTION_CHANGED',
          subscription: typeof newSub.toJSON === 'function' ? newSub.toJSON() : null
        });
      }
    } catch (_) {}
  })());
});

'use strict';

const CACHE='threnyx-pwa-v33';
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
];

const GENERIC_PUSH_TITLE = 'Threnyx';
const GENERIC_PUSH_OPTIONS = Object.freeze({
  body: 'Nouvelle activité chiffrée. Ouvrez Threnyx pour consulter.',
  icon: './icon-192.png',
  badge: './icon-192.png',
  tag: 'threnyx-activity',
  renotify: true,
  lang: 'fr',
  dir: 'ltr',
});

function resolveScopeUrl() {
  if (self.registration && typeof self.registration.scope === 'string' && self.registration.scope) {
    return self.registration.scope;
  }
  try {
    return new URL('./', self.location.href).href;
  } catch (e) {
    return './';
  }
}

function isWithinScope(clientUrl, scopeUrl) {
  if (typeof clientUrl !== 'string' || !clientUrl) return false;
  const trimmed = scopeUrl.endsWith('/') ? scopeUrl.slice(0, -1) : scopeUrl;
  return clientUrl.startsWith(scopeUrl) || clientUrl === trimmed;
}

function isCacheableSameOriginResponse(res) {
  if (!res || !res.ok || res.type !== 'basic') return false;
  const cacheControl = res.headers && typeof res.headers.get === 'function'
    ? res.headers.get('Cache-Control') || ''
    : '';
  return !/\bno-store\b/i.test(cacheControl);
}

function offlineAssetError() {
  if (typeof Response !== 'undefined' && typeof Response.error === 'function') {
    return Response.error();
  }
  return new Response('', { status: 503, statusText: 'Offline' });
}

function offlineNavigateResponse() {
  return new Response(
    'Threnyx est hors ligne et le cache local doit être rafraîchi. Rouvrez l’application avec une connexion.',
    {
      status: 503,
      statusText: 'Offline',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    }
  );
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches
      .keys()
      .then(keys =>
        Promise.all(
          keys.filter(k=>k.startsWith('threnyx-pwa-')&&k!==CACHE).map(k => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  if (event.request.cache === 'only-if-cached' && event.request.mode !== 'same-origin') return;
  let reqUrl;
  try {
    reqUrl = new URL(event.request.url);
  } catch (e) {
    return;
  }
  if (reqUrl.origin !== self.location.origin) return;

  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then(res => {
          if (isCacheableSameOriginResponse(res)) {
            const copy = res.clone();
            caches.open(CACHE).then(cache => cache.put('./index.html', copy)).catch(() => {});
          }
          return res;
        })
        .catch(() =>
          caches
            .match('./index.html')
            .then(hit => hit || caches.match('./'))
            .then(hit => hit || offlineNavigateResponse())
        )
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then(
      hit =>
        hit ||
        fetch(event.request)
          .then(res => {
            if (isCacheableSameOriginResponse(res)) {
              const copy = res.clone();
              caches.open(CACHE).then(cache => cache.put(event.request, copy)).catch(() => {});
            }
            return res;
          })
          .catch(() => offlineAssetError())
    )
  );
});

self.addEventListener('push', event => {
  // Never read or expose push payload content (sender, preview, chatId, or custom tag) on lock screens.
  // Always display a generic notification to comply with Web Push userVisibleOnly rules (incl. iOS/Android).
  const target = resolveScopeUrl();
  const options = {
    ...GENERIC_PUSH_OPTIONS,
    data: { url: target },
  };
  event.waitUntil(self.registration.showNotification(GENERIC_PUSH_TITLE, options));
});

self.addEventListener('pushsubscriptionchange', event => {
  // Never store vault secrets or call external push relays directly from the Service Worker.
  // Notify open in-scope windows so the unlocked app can renew or revoke the subscription honestly.
  const target = resolveScopeUrl();
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      for (const client of list) {
        if (isWithinScope(client.url, target) && typeof client.postMessage === 'function') {
          client.postMessage({ type: 'THRENYX_PUSH_SUBSCRIPTION_CHANGED' });
        }
      }
    })
  );
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = resolveScopeUrl();
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      const inScope = list.filter(
        client => isWithinScope(client.url, target) && 'focus' in client
      );
      const preferred =
        inScope.find(client => client.focused) ||
        inScope.find(client => client.visibilityState === 'visible') ||
        inScope[0];
      if (preferred) {
        return preferred.focus();
      }
      if (typeof clients.openWindow === 'function') {
        return clients.openWindow(target);
      }
      return undefined;
    })
  );
});

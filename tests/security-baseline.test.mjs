import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../service-worker.js', import.meta.url), 'utf8');
const csp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/i)?.[1] || '';
const inlineScript = html.match(/<script>([\s\S]*?)<\/script>/i)?.[1] || '';
const scriptHash = `sha256-${createHash('sha256').update(inlineScript).digest('base64')}`;

assert.ok(csp.startsWith("default-src 'none'"), 'le CSP doit partir d’un refus par défaut');
assert.match(csp, /script-src 'sha256-[A-Za-z0-9+/=]+' 'wasm-unsafe-eval'/, 'le script principal doit être autorisé par hash CSP');
assert.ok(csp.includes(`'${scriptHash}'`), 'le hash CSP doit correspondre exactement au script inline réellement publié');
assert.ok(!csp.includes("script-src 'unsafe-inline'"), 'le CSP ne doit pas autoriser les scripts inline arbitraires');
assert.ok(!csp.includes("script-src 'unsafe-eval'"), 'le CSP ne doit pas autoriser eval pour les scripts applicatifs');
assert.match(csp, /object-src 'none'/, 'les objets embarqués doivent être interdits');
assert.match(csp, /base-uri 'none'/, 'la base URL doit être verrouillée');
assert.match(csp, /form-action 'none'/, 'les soumissions de formulaires doivent être interdites');
assert.match(csp, /frame-ancestors 'none'/, 'l’application ne doit pas être intégrable dans une frame');
assert.match(csp, /connect-src 'self' wss: blob:/, 'les connexions applicatives doivent autoriser seulement l’origine de la PWA, les relais WSS et les blobs nécessaires');
assert.ok(!/connect-src[^;]*\bhttps:/.test(csp), 'le CSP ne doit pas autoriser les requêtes HTTPS sortantes arbitraires');
assert.ok(/connect-src[^;]*'self'/.test(csp), 'le CSP doit autoriser les mises à jour et requêtes internes de la PWA sur sa propre origine');
assert.ok(!/<script[^>]+src=/i.test(html), 'aucun script externe ne doit être chargé par le HTML');
assert.ok(!/<link[^>]+href="https?:\/\//i.test(html), 'aucune feuille ou police distante ne doit être chargée par le HTML');
assert.ok(html.includes('Vault.rawArgon'), 'le coffre moderne doit conserver le chemin Argon2id');
assert.ok(html.includes('await Nostr.verifySigned(ev)'), 'un événement Nostr reçu doit être vérifié avant routage');
assert.ok(html.includes('unwrapNip17'), 'le lecteur NIP-17 doit rester présent');
assert.ok(html.includes("console.error('THRENYX_BOOT_ERROR');"), 'le démarrage doit journaliser uniquement un marqueur sans détails sensibles');
assert.ok(!html.includes("console.error('THRENYX_BOOT_ERROR',e);"), 'le démarrage ne doit pas journaliser l’objet d’erreur');
assert.ok(sw.includes("const CACHE='threnyx-pwa-v33'"), 'le cache PWA doit être explicitement versionné');
assert.ok(sw.includes("keys.filter(k=>k.startsWith('threnyx-pwa-')&&k!==CACHE)"), 'les anciens caches Threnyx doivent être nettoyés à l’activation');
assert.ok(sw.includes('GENERIC_PUSH_OPTIONS') && !sw.includes('event.data.json') && !sw.includes('data.body'), 'une notification push ne doit jamais exposer la charge utile sur l’écran verrouillé');
assert.ok(sw.includes("addEventListener('pushsubscriptionchange'") && sw.includes('THRENYX_PUSH_SUBSCRIPTION_CHANGED'), 'le SW doit signaler une rotation d’abonnement push sans appel externe ni secret');
assert.ok(sw.includes('isWithinScope(') && !sw.includes('client.navigate('), 'le clic sur notification doit focaliser l’onglet du scope sans navigation destructive');
assert.ok(sw.includes('no-store') && sw.includes('offlineNavigateResponse'), 'le cache SW doit respecter no-store et fournir un secours hors-ligne propre');

// Vérification comportementale hors ligne du service worker (push, notificationclick, activate, fetch)
{
  const listeners = new Map();
  const shown = [];
  const openWindowCalls = [];
  const deletedCaches = [];
  const cacheStore = new Map();
  let currentWindows = [];
  let claimed = false;
  let mockFetch = async () => { throw new Error('offline'); };

  const keyOf = req => (typeof req === 'string' ? req : req.url);
  const ensureCache = name => {
    if (!cacheStore.has(name)) cacheStore.set(name, new Map());
    const map = cacheStore.get(name);
    return {
      addAll: async urls => { for (const u of urls) map.set(u, new Response('cached', { status: 200 })); },
      put: async (req, res) => { map.set(keyOf(req), res); },
      match: async req => map.get(keyOf(req)),
    };
  };
  const caches = {
    open: async name => ensureCache(name),
    keys: async () => [...cacheStore.keys()],
    delete: async name => { deletedCaches.push(name); return cacheStore.delete(name); },
    match: async req => {
      const k = keyOf(req);
      for (const map of cacheStore.values()) if (map.has(k)) return map.get(k);
      return undefined;
    },
  };
  const clients = {
    claim: async () => { claimed = true; },
    matchAll: async () => currentWindows,
    openWindow: async url => { openWindowCalls.push(url); },
  };
  const selfObj = {
    location: { origin: 'https://mateorey22.github.io', href: 'https://mateorey22.github.io/threnyx/service-worker.js' },
    registration: {
      scope: 'https://mateorey22.github.io/threnyx/',
      showNotification: async (title, options) => { shown.push({ title, options }); },
    },
    skipWaiting: async () => {},
    clients,
    addEventListener: (type, fn) => listeners.set(type, fn),
  };

  vm.runInNewContext(sw, {
    self: selfObj,
    clients,
    caches,
    fetch: (...args) => mockFetch(...args),
    URL,
    Response,
    Headers,
  });

  // 1. activate : suppression des anciens caches threnyx-pwa-* uniquement
  ensureCache('threnyx-pwa-v31');
  ensureCache('threnyx-pwa-v32');
  ensureCache('threnyx-pwa-v33');
  ensureCache('autre-app-v1');
  let waitPromise = null;
  listeners.get('activate')({ waitUntil: p => { waitPromise = p; } });
  await waitPromise;
  assert.deepEqual(deletedCaches.sort(), ['threnyx-pwa-v31', 'threnyx-pwa-v32'], 'les anciens caches threnyx-pwa-* doivent être supprimés');
  assert.ok(cacheStore.has('threnyx-pwa-v33') && cacheStore.has('autre-app-v1'), 'le cache actif et les caches tiers doivent être préservés');
  assert.equal(claimed, true, 'activate doit réclamer les clients');

  // 2. push : ne jamais lire event.data ni fuiter de contenu sensible
  waitPromise = null;
  listeners.get('push')({
    data: {
      json() { throw new Error('ne jamais lire event.data.json'); },
      text() { throw new Error('ne jamais lire event.data.text'); },
    },
    waitUntil: p => { waitPromise = p; },
  });
  await waitPromise;
  assert.equal(shown.length, 1, 'un événement push doit afficher exactement une notification générique');
  assert.equal(shown[0].title, 'Threnyx');
  assert.equal(shown[0].options.body, 'Nouvelle activité chiffrée. Ouvrez Threnyx pour consulter.');
  assert.equal(shown[0].options.tag, 'threnyx-activity');
  assert.equal(shown[0].options.lang, 'fr');
  assert.equal(shown[0].options.dir, 'ltr');
  assert.equal(shown[0].options.data.url, 'https://mateorey22.github.io/threnyx/');

  // 3. notificationclick : focus uniquement dans le scope, sans navigate()
  const mkClient = (url, { focused = false, visibilityState = 'hidden' } = {}) => ({
    url,
    focused,
    visibilityState,
    focusedCount: 0,
    navigatedCount: 0,
    messages: [],
    async focus() { this.focusedCount += 1; },
    async navigate() { this.navigatedCount += 1; },
    postMessage(msg) { this.messages.push(msg); },
  });
  const landingTab = mkClient('https://mateorey22.github.io/threnyx-landing/', { focused: true, visibilityState: 'visible' });
  const appHidden = mkClient('https://mateorey22.github.io/threnyx/', { focused: false, visibilityState: 'hidden' });
  const appVisible = mkClient('https://mateorey22.github.io/threnyx/#chat', { focused: false, visibilityState: 'visible' });

  currentWindows = [landingTab, appHidden];
  let closed = false;
  waitPromise = null;
  listeners.get('notificationclick')({ notification: { close: () => { closed = true; } }, waitUntil: p => { waitPromise = p; } });
  await waitPromise;
  assert.equal(closed, true);
  assert.equal(appHidden.focusedCount, 1, 'l’onglet du scope Threnyx doit être focalisé');
  assert.equal(landingTab.focusedCount, 0, 'un onglet hors scope (/threnyx-landing/) ne doit pas être focalisé');
  assert.equal(appHidden.navigatedCount, 0, 'notificationclick ne doit jamais recharger l’onglet via navigate()');
  assert.equal(openWindowCalls.length, 0);

  currentWindows = [appHidden, appVisible];
  waitPromise = null;
  listeners.get('notificationclick')({ notification: { close: () => {} }, waitUntil: p => { waitPromise = p; } });
  await waitPromise;
  assert.equal(appVisible.focusedCount, 1, 'un onglet visible dans le scope doit être privilégié');
  assert.equal(appHidden.focusedCount, 1);

  currentWindows = [landingTab];
  waitPromise = null;
  listeners.get('notificationclick')({ notification: { close: () => {} }, waitUntil: p => { waitPromise = p; } });
  await waitPromise;
  assert.deepEqual(openWindowCalls, ['https://mateorey22.github.io/threnyx/'], 'en l’absence d’onglet dans le scope, openWindow doit ouvrir le scope exact');

  // 3b. pushsubscriptionchange : notifie uniquement les fenêtres dans le scope, sans appel réseau
  currentWindows = [landingTab, appVisible];
  waitPromise = null;
  listeners.get('pushsubscriptionchange')({ waitUntil: p => { waitPromise = p; } });
  await waitPromise;
  assert.equal(appVisible.messages.length, 1);
  assert.equal(appVisible.messages[0].type, 'THRENYX_PUSH_SUBSCRIPTION_CHANGED');
  assert.equal(landingTab.messages.length, 0, 'pushsubscriptionchange ne doit pas notifier un onglet hors scope');

  // 4. fetch : respect de Cache-Control: no-store et secours hors ligne propre
  cacheStore.get('threnyx-pwa-v33').clear();
  mockFetch = async () => ({
    ok: true,
    status: 200,
    type: 'basic',
    headers: new Headers({ 'Cache-Control': 'no-store' }),
    clone() { return this; },
  });
  let respPromise = null;
  listeners.get('fetch')({
    request: { method: 'GET', mode: 'navigate', cache: 'default', url: 'https://mateorey22.github.io/threnyx/' },
    respondWith: p => { respPromise = p; },
  });
  await respPromise;
  await Promise.resolve();
  assert.equal(cacheStore.get('threnyx-pwa-v33').size, 0, 'une réponse Cache-Control: no-store ne doit pas être mise en cache');

  mockFetch = async () => { throw new Error('offline'); };
  respPromise = null;
  listeners.get('fetch')({
    request: { method: 'GET', mode: 'navigate', cache: 'default', url: 'https://mateorey22.github.io/threnyx/' },
    respondWith: p => { respPromise = p; },
  });
  const offlineNav = await respPromise;
  assert.equal(offlineNav.status, 503, 'une navigation hors ligne sans cache doit retourner HTTP 503');
  assert.match(await offlineNav.text(), /Threnyx est hors ligne/);

  cacheStore.get('threnyx-pwa-v33').set('./index.html', new Response('<html>shell</html>', { status: 200 }));
  respPromise = null;
  listeners.get('fetch')({
    request: { method: 'GET', mode: 'no-cors', cache: 'default', url: 'https://mateorey22.github.io/threnyx/icon-192.png' },
    respondWith: p => { respPromise = p; },
  });
  const offlineAsset = await respPromise;
  assert.notEqual(offlineAsset.status, 200, 'une ressource non-navigation hors ligne ne doit jamais recevoir index.html');
}

console.log('security baseline checks: OK');

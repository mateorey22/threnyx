import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const callStart = source.indexOf('const CALL={');
const callEnd = source.indexOf('/* ================================================================\n   NOTIFICATIONS', callStart);
const callSource = source.slice(callStart, callEnd);

assert.ok(source.includes('if(bio){'), 'la biométrie doit être tentée automatiquement à l’ouverture quand elle est configurée');
assert.ok(source.includes('id="gate-duress"'), 'l’écran verrouillé doit exposer le code de détresse');
assert.ok(source.includes('Choisissez Face ID / empreinte ou le code de détresse.'), 'après annulation biométrique, le choix de secours doit être explicite');
assert.ok(source.includes('body.panic-flame::before'), 'le wipe doit avoir un retour visuel local');
assert.ok(source.includes('id="set-panic"'), 'la flamme doit rester désactivable depuis les réglages');
assert.ok(!source.includes('panicTap'), 'le geste triple-tap caché ne doit plus exister');
assert.ok(source.includes('.voice-play::before'), 'le lecteur vocal doit utiliser une icône centrée personnalisée');
assert.ok(source.includes('id="set-avatar-name"'), 'le sélecteur de portrait doit afficher le fichier choisi');
assert.ok(!callSource.includes('addTransceiver'), 'addTrack ne doit pas être doublé par des transceivers explicites');
assert.ok(callSource.includes('pc.restartIce?.()'), 'les échecs ICE doivent demander un redémarrage');
assert.ok(callSource.includes('m.restart&&S.call.peerId===pid'), 'une offre de redémarrage du pair en appel doit être acceptée');
assert.ok(callSource.includes('call-media-debug'), 'les compteurs locaux de média doivent être disponibles au test');
assert.ok(source.includes('const Notif={enabled:false,'), 'les notifications système doivent être opt-in (désactivées par défaut)');
assert.ok(source.includes("Notif.enabled=(await DB.kvGet('notif'))??false;"), 'la préférence de notification doit rester opt-in au démarrage');
assert.ok(!source.includes('Notif.ask();await enterApp();'), 'la création de compte ne doit pas déclencher automatiquement la demande de notification');
assert.ok(source.includes("body:'Nouvelle activité chiffrée. Ouvrez Threnyx pour consulter.',tag:'threnyx-activity'") && !source.includes("PWA.showNotification('▣ '+String(title)"), 'les notifications système ne doivent pas exposer le nom du contact ni un extrait de message');
assert.ok(source.includes('limites iOS et Android') && /sur safari ios\s*:\s*touchez partager/i.test(source), 'les limites push iOS/Android et le parcours Safari iOS doivent être indiqués honnêtement');
assert.ok(source.includes('role="dialog" aria-modal="true" aria-labelledby="modal-title"') && source.includes("if(e.key==='Escape'){Modal.close();return}") && source.includes("if(e.key==='Tab'){"), 'les modales doivent exposer un rôle dialog, se fermer avec Échap et piéger le focus au clavier');
assert.ok(source.includes("x.setAttribute('aria-selected',on?'true':'false')") && source.includes('UI.bindRow('), 'les onglets et listes doivent être accessibles au clavier');
assert.ok(source.includes('class="react-chip ') && source.includes("aria-valuenow',String(Math.round(pct))"), 'les réactions et la barre de progression vocale doivent être utilisables au clavier');
assert.ok(source.includes('id="cs-prev"') && source.includes('id="cs-next"') && source.includes("if(e.key==='Escape'){e.preventDefault();ChatSearch.close(true);return}") && source.includes("else if(e.key==='Escape'&&S.replyTo)"), 'la recherche interne avec précédent/suivant et la réponse en cours doivent se fermer avec Échap');
assert.ok(source.includes('URL.revokeObjectURL(a.href)'), 'l’export de conversation doit libérer son URL Blob');
assert.ok(source.includes('id="empty-actions"') && source.includes('id="open-first-guide"') && source.includes('const FirstContactGuide={'), 'les états vides utiles et le parcours premier contact réouvrable doivent être présents');

// Vérification comportementale hors ligne du parcours guidé facultatif et réouvrable
{
  const gStart = source.indexOf('const FirstContactGuide={');
  const gEnd = source.indexOf('\n/* ================================================================\n   AJOUT DE PAIR', gStart);
  assert.ok(gStart > 0 && gEnd > gStart, 'bloc FirstContactGuide introuvable');
  const guideCode = source.slice(gStart, gEnd);

  const kv = new Map();
  const calls = [];
  const dom = new Map();
  const S = { contacts: new Map() };
  const mkEl = () => ({ onclick: null, focused: false, focus() { this.focused = true; } });
  const $ = sel => {
    if (!dom.has(sel)) dom.set(sel, mkEl());
    return dom.get(sel);
  };
  let lastModal = null;
  const ctx = {
    S,
    Safe: { PUB: s => typeof s === 'string' && /^[0-9a-f]{64}$/i.test(s) },
    DB: {
      kvGet: async k => kv.get(k),
      kvSet: async (k, v) => { kv.set(k, v); },
    },
    UI: { renderChatList: () => calls.push('renderChatList') },
    Invite: { url: () => 'https://mateorey22.github.io/threnyx/#invite=' + 'a'.repeat(64) },
    Fingerprint: { open: id => calls.push('fingerprint:' + id) },
    Modal: {
      open: (title, html) => { lastModal = { title, html }; calls.push('modal:' + title); },
      close: () => calls.push('modal:close'),
      addContact: () => calls.push('addContact'),
      settings: () => calls.push('settings'),
    },
    navigator: { clipboard: { writeText: txt => calls.push('copy:' + txt.slice(0, 42)) } },
    toast: msg => calls.push('toast:' + msg),
    $,
  };

  const FirstContactGuide = vm.runInNewContext(`${guideCode}\nFirstContactGuide;`, ctx);

  // 1. État initial : 0 contact, guide ouvert, actions réelles branchées
  assert.equal(FirstContactGuide.progress().hasContact, false);
  FirstContactGuide.open();
  assert.equal(lastModal.title, 'Parcours premier contact');
  assert.ok(lastModal.html.includes('id="guide-copy-card"') && lastModal.html.includes('id="guide-add-contact"') && lastModal.html.includes('id="guide-verify-fp"') && lastModal.html.includes('id="guide-settings"'));

  $('#guide-copy-card').onclick();
  assert.ok(calls.some(c => c.startsWith('copy:https://mateorey22.github.io/threnyx/#in')));
  $('#guide-add-contact').onclick();
  assert.ok(calls.includes('addContact'));
  assert.equal($('#peer-id-in').focused, true);
  $('#guide-settings').onclick();
  assert.ok(calls.includes('settings'));

  // Sans contact, vérifier l’empreinte redirige honnêtement vers addContact
  const addCountBefore = calls.filter(c => c === 'addContact').length;
  $('#guide-verify-fp').onclick();
  assert.equal(calls.filter(c => c === 'addContact').length, addCountBefore + 1);

  // 2. Masquage facultatif puis réouverture
  await $('#guide-dismiss').onclick();
  assert.equal(FirstContactGuide.dismissed, true);
  assert.equal(kv.get('guideDismissed'), true);
  assert.ok(calls.includes('modal:close'));

  await FirstContactGuide.reopen();
  assert.equal(FirstContactGuide.dismissed, false);
  assert.equal(kv.get('guideDismissed'), false);

  // 3. Avec un contact non vérifié, le guide suit la progression et ouvre Fingerprint.open
  const cid = 'b'.repeat(64);
  S.contacts.set(cid, { id: cid, name: 'Maya', fingerprint: cid, verified: false });
  assert.equal(FirstContactGuide.progress().hasContact, true);
  assert.equal(FirstContactGuide.progress().verifiedContact, null);
  FirstContactGuide.open();
  $('#guide-verify-fp').onclick();
  assert.ok(calls.includes('fingerprint:' + cid));

  // 4. Une fois vérifié, l’étape 3 passe à Vérifié
  S.contacts.get(cid).verified = true;
  assert.ok(FirstContactGuide.progress().verifiedContact);
  FirstContactGuide.open();
  assert.ok(lastModal.html.includes('Vérifié'));
}

// Vérification comportementale hors ligne de ChatSearch (précédent/suivant, compteur, clavier, aucun index persistant, purges)
{
  const sStart = source.indexOf('const ChatSearch={');
  const sEnd = source.indexOf('\nconst FirstContactGuide={', sStart);
  assert.ok(sStart > 0 && sEnd > sStart, 'bloc ChatSearch introuvable');
  const searchCode = source.slice(sStart, sEnd);

  // Aucun index persistant dans ChatSearch
  assert.ok(!/\b(DB\.|localStorage|sessionStorage|indexedDB|caches)\b/.test(searchCode), 'ChatSearch ne doit créer aucun index persistant');
  // Purges obligatoires câblées au changement de conversation, à la fermeture et au verrouillage
  assert.ok(source.includes('async openChat(chatId,keepScroll){\n    ChatSearch.purge();'), 'ChatSearch doit purger au changement de conversation');
  assert.ok(source.includes("$('#back-btn').onclick=()=>{ChatSearch.purge();"), 'ChatSearch doit purger à la fermeture de la conversation mobile');
  assert.ok(source.includes("async lock(reason='VERROUILLE'){clearTimeout(Vault.timer);try{ChatSearch?.purge?.()}catch(e){}"), 'ChatSearch doit purger au verrouillage du coffre');
  assert.ok(source.includes('async panicWipe(){\n    try{\n      try{ChatSearch?.purge?.()}catch(e){}'), 'ChatSearch doit purger lors du wipe d’urgence');

  const mkClassList = initial => {
    const set = new Set(initial);
    return {
      add: (...cs) => cs.forEach(c => set.add(c)),
      remove: (...cs) => cs.forEach(c => set.delete(c)),
      toggle: (c, force) => (force === undefined ? (set.has(c) ? set.delete(c) : set.add(c)) : (force ? set.add(c) : set.delete(c))),
      contains: c => set.has(c),
    };
  };
  const mkBubble = (text, { deleted = false, meta = '12:00 [OK]' } = {}) => {
    const attrs = new Map();
    const bubble = {
      classList: mkClassList(deleted ? ['bubble', 'deleted'] : ['bubble']),
      textContent: `${text} ${meta}`,
      scrolled: 0,
      querySelectorAll: sel => (sel.includes('.md') ? [{ textContent: text }] : []),
      setAttribute: (k, v) => attrs.set(k, v),
      removeAttribute: k => attrs.delete(k),
      getAttribute: k => attrs.get(k) ?? null,
      scrollIntoView: () => { bubble.scrolled += 1; },
    };
    return bubble;
  };

  const b1 = mkBubble('Échange chiffré de ce matin');
  const b2 = mkBubble('Rendez-vous à la gare');
  const b3 = mkBubble('Deuxième echange rapide');
  const bDeleted = mkBubble('Échange supprimé', { deleted: true });
  const b4 = mkBubble('Dernier ÉCHANGE confirmé');
  const allBubbles = [b1, b2, b3, bDeleted, b4];

  const csBar = { classList: mkClassList(['hidden']) };
  const csInput = { value: '', focused: false, selected: false, focus() { this.focused = true; }, select() { this.selected = true; } };
  const csCount = { textContent: '' };
  const csPrev = { disabled: true };
  const csNext = { disabled: true };
  const btnFind = { focused: false, focus() { this.focused = true; } };

  const elMap = { '#chat-search': csBar, '#cs-input': csInput, '#cs-count': csCount, '#cs-prev': csPrev, '#cs-next': csNext, '#btn-find': btnFind };
  const S = { activeChat: 'peer-1' };
  const ctx = {
    S,
    $: sel => elMap[sel] || null,
    $$: sel => (sel === '#msgs .bubble' ? allBubbles : allBubbles.filter(b => b.classList.contains('search-hit') || b.classList.contains('search-current'))),
  };

  const ChatSearch = vm.runInNewContext(`${searchCode}\nChatSearch;`, ctx);

  // 1. Ouverture + recherche insensible à la casse et aux accents, ignorant .deleted et .meta
  ChatSearch.open();
  assert.equal(csBar.classList.contains('hidden'), false);
  assert.equal(csInput.focused, true);

  assert.equal(ChatSearch.run('12:00'), 0, 'les horodatages .meta ne doivent pas être indexés');
  assert.equal(csCount.textContent, '0 / 0');
  assert.equal(csPrev.disabled, true);
  assert.equal(csNext.disabled, true);

  assert.equal(ChatSearch.run('echange'), 3, 'les 3 bulles non supprimées correspondant à « échange » doivent être trouvées');
  assert.equal(bDeleted.classList.contains('search-hit'), false);
  assert.equal(csCount.textContent, '1 / 3');
  assert.equal(csPrev.disabled, false);
  assert.equal(csNext.disabled, false);
  assert.equal(b1.classList.contains('search-current'), true);
  assert.equal(b1.getAttribute('aria-current'), 'true');
  assert.equal(b1.scrolled, 1);

  // 2. Navigation suivant / précédent avec rebouclage circulaire
  assert.equal(ChatSearch.next(), 1);
  assert.equal(csCount.textContent, '2 / 3');
  assert.equal(b3.classList.contains('search-current'), true);
  assert.equal(b1.classList.contains('search-current'), false);

  assert.equal(ChatSearch.next(), 2);
  assert.equal(csCount.textContent, '3 / 3');
  assert.equal(b4.classList.contains('search-current'), true);

  assert.equal(ChatSearch.next(), 0);
  assert.equal(csCount.textContent, '1 / 3');
  assert.equal(b1.classList.contains('search-current'), true);

  assert.equal(ChatSearch.prev(), 2);
  assert.equal(csCount.textContent, '3 / 3');
  assert.equal(b4.classList.contains('search-current'), true);

  // 3. Fermeture clavier / purge complète + restauration du focus sur #btn-find
  csInput.value = 'echange';
  ChatSearch.close(true);
  assert.equal(ChatSearch.openState, false);
  assert.equal(ChatSearch.query, '');
  assert.equal(ChatSearch.hits.length, 0);
  assert.equal(ChatSearch.idx, -1);
  assert.equal(csInput.value, '');
  assert.equal(csCount.textContent, '');
  assert.equal(csPrev.disabled, true);
  assert.equal(csNext.disabled, true);
  assert.equal(csBar.classList.contains('hidden'), true);
  assert.equal(btnFind.focused, true);
  assert.equal(allBubbles.some(b => b.classList.contains('search-hit') || b.classList.contains('search-current') || b.getAttribute('aria-current')), false);
}

// Vérification de la reconstruction visuelle (fond clair froid, mode nuit graphite, accent cobalt, sans métaphore terminal)
assert.ok(!source.includes('TERMINAL NOSTR-MESH') && !source.includes('NETWORK SESSION') && !source.includes('RELAY SYNC ['), 'la métaphore terminal héritée doit être supprimée');
assert.ok(source.includes('--bg:#f5f8fc') && source.includes('html[data-theme="dark"]{\n  --bg:#111418') && source.includes('--accent:#1e54e6'), 'le thème clair froid, le mode nuit graphite et l’accent cobalt doivent être cohérents');
assert.ok(source.includes("const upName=x=>esc(x||'');"), 'les noms affichés doivent respecter la casse naturelle');
assert.ok(source.includes('order:99;border-bottom:none;border-top:1px solid var(--line)'), 'la navigation au pouce en bas d’écran doit être active sur mobile');
assert.ok(source.includes('aria-controls="list-chats"') && source.includes('aria-labelledby="tab-chats"') && source.includes("e.key==='Home'||e.key==='End'"), 'les onglets doivent exposer aria-controls/aria-labelledby et prendre en charge Début/Fin au clavier');
assert.ok(source.includes('id="push-relay-url" aria-describedby="push-status"'), 'le champ de relais push doit être relié à son statut honnête via aria-describedby');
assert.ok(source.includes('#toasts{bottom:calc(76px + env(safe-area-inset-bottom))}'), 'les toasts mobiles doivent rester au-dessus de la barre au pouce et de la saisie');
assert.ok(source.includes('role="progressbar" aria-label="Progression en 3 étapes"') && source.includes("prog.setAttribute('aria-valuenow',String(n))"), 'la barre de progression de l’écran initial doit exposer et mettre à jour aria-valuenow');
assert.ok(source.includes("if(typeof $==='function')$('#notif-permission')?.classList.add('hidden');"), 'l’activation Web Push doit masquer la bannière de notification devenue redondante');
assert.ok(!source.includes('!! APPELS DE GROUPE') && !source.includes('!! MICRO REFUSE') && !source.includes('DANS CFG') && !source.includes('IL SONNERA A SA RECONNEXION?'), 'les retours d’action de la conversation et des appels doivent utiliser une formulation naturelle sans référence obsolète');

// Vérification comportementale hors ligne du client Web Push (opt-in, CSP stricte, capacités anonymes chiffrées, révocation, zéro identité au relais)
{
  const pStart = source.indexOf('const Push={');
  const pEnd = source.indexOf('\n/* ================================================================\n   INTERFACE', pStart);
  assert.ok(pStart > 0 && pEnd > pStart, 'bloc Push introuvable');
  const pushCode = source.slice(pStart, pEnd);

  assert.ok(source.includes("case 'pushCap':{await Push.onPeerCap(from,p);break}"), 'les capacités push doivent transiter uniquement par le routage chiffré des contacts connus');
  assert.ok(source.includes('if(r)Push.wakeChat(chatId).catch(()=>{});'), 'le réveil push doit se déclencher après l’envoi chiffré');
  assert.ok(source.includes('try{Push?.resetMemory?.()}catch(e){}'), 'les secrets push en RAM doivent être purgés au verrouillage et au wipe');
  assert.ok(source.includes('id="push-relay-url"') && source.includes('id="push-enable"') && source.includes('id="push-disable"'), 'les réglages doivent exposer configuration, activation sur geste et révocation Web Push');

  const b64u = (len, first = 4) => {
    const a = new Uint8Array(len);
    a[0] = first;
    for (let i = 1; i < len; i++) a[i] = (i * 17 + 3) & 0xff;
    return Buffer.from(a).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  };
  const fakeVapidPub = b64u(65, 4);
  const fakeP256dh = b64u(65, 4);
  const fakeAuth = b64u(16, 9);
  const myPub = '1'.repeat(64);
  const contactPub = '2'.repeat(64);
  const botPub = '3'.repeat(64);

  const stores = { kv: new Map(), invites: new Map(), contacts: new Map() };
  const encryptedSent = [];
  const relayCalls = [];
  let iosMode = false;
  let standaloneMode = true;
  let notifPermission = 'default';
  let currentSub = null;
  let unsubCount = 0;
  let mintSeq = 0;

  const S = {
    me: { pub: myPub, name: 'Alice' },
    contacts: new Map([
      [contactPub, { id: contactPub, name: 'Maya', agent: false }],
      [botPub, { id: botPub, name: 'Hermes', agent: true }],
    ]),
    groups: new Map(),
    peers: new Map(),
  };

  class FakeWebSocket {
    constructor(url) {
      this.url = url;
      queueMicrotask(() => this.onopen?.());
    }
    send(raw) {
      const frame = JSON.parse(raw);
      relayCalls.push({ url: this.url, frame });
      let status = 200;
      let body = { ok: true };
      if (frame.op === 'config') {
        body = { ok: true, vapidPublicKey: fakeVapidPub };
      } else if (frame.op === 'subscribe') {
        status = 201;
        body = {
          ok: true,
          id: 'sub_' + 's'.repeat(20),
          manageToken: 'm'.repeat(43),
          tokenId: 'tok_self_' + 'a'.repeat(12),
          wakeToken: 'w'.repeat(43),
          expiresAt: Date.now() + 86400000,
        };
      } else if (frame.op === 'mintToken') {
        mintSeq += 1;
        status = 201;
        body = {
          ok: true,
          tokenId: 'tok_peer_' + String(mintSeq).padStart(12, '0'),
          wakeToken: 'p'.repeat(42) + String(mintSeq),
        };
      } else if (frame.op === 'revokeToken' || frame.op === 'unsubscribe') {
        status = 200;
        body = { ok: true, revoked: true };
      } else if (frame.op === 'wake') {
        status = frame.body?.token?.startsWith('gone') ? 410 : 202;
        body = status === 202 ? { ok: true, accepted: true } : { ok: false, code: 'SUBSCRIPTION_GONE' };
      }
      queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ reqId: frame.reqId, status, body }) }));
    }
    close() {}
  }

  const pushManager = {
    async getSubscription() { return currentSub; },
    async subscribe(opts) {
      assert.equal(opts.userVisibleOnly, true, 'userVisibleOnly doit toujours être true pour iOS/Android');
      assert.equal(opts.applicationServerKey.length, 65, 'applicationServerKey doit être une clé P-256 65 octets');
      currentSub = {
        endpoint: 'https://web.push.apple.com/QBS-local-test',
        toJSON: () => ({ endpoint: 'https://web.push.apple.com/QBS-local-test', keys: { p256dh: fakeP256dh, auth: fakeAuth } }),
        unsubscribe: async () => { unsubCount += 1; currentSub = null; return true; },
      };
      return currentSub;
    },
  };

  const ctx = {
    S,
    window: { isSecureContext: true, PushManager: {}, Notification: {} },
    navigator: { serviceWorker: { ready: Promise.resolve({ pushManager }) } },
    Notification: { get permission() { return notifPermission; } },
    location: { protocol: 'https:', origin: 'https://mateorey22.github.io' },
    PWA: { isIOS: () => iosMode, standalone: () => standaloneMode, registration: { pushManager } },
    Notif: {
      enabled: false,
      ask: async () => { notifPermission = 'granted'; return 'granted'; },
    },
    DB: {
      get: async (store, k) => stores[store]?.get(k) ?? null,
      put: async (store, v) => { stores[store]?.set(v.id, v); },
      kvSet: async (k, v) => { stores.kv.set(k, v); },
    },
    sendPayload: async (to, payload) => { encryptedSent.push({ to, payload }); return 'relay'; },
    Outbox: { add: async (to, payload) => { encryptedSent.push({ to, payload, queued: true }); } },
    WebSocket: FakeWebSocket,
    URL,
    atob,
    Uint8Array,
    Promise,
    Error,
    Number,
    String,
    setTimeout,
    clearTimeout,
    uid: () => 'abcdef0123456789abcdef0123456789',
    now: () => 1700000000000,
    toast: () => {},
  };

  const Push = vm.runInNewContext(`${pushCode}\nPush;`, ctx);

  // 1. Désactivé par défaut et état honnête sans relais configuré
  assert.equal(Push.state.enabled, false);
  assert.equal(Push.state.wakePeers, false);
  assert.equal(Push.statusSummary().code, 'UNCONFIGURED');

  // 2. Validation stricte des URLs relais + respect de la CSP stricte
  assert.equal(Push.parseRelayUrl('http://relay.example.invalid/push').ok, false);
  assert.equal(Push.parseRelayUrl('ws://relay.example.invalid/v1/ws').ok, false);
  assert.equal(Push.parseRelayUrl('wss://127.0.0.1/v1/ws').ok, false);
  assert.equal(Push.parseRelayUrl('wss://localhost/v1/ws').ok, false);
  assert.equal(Push.parseRelayUrl('https://other-worker.workers.dev').code, 'CSP_BLOCKED');
  assert.equal(Push.parseRelayUrl('/push').transport, 'https');
  assert.equal(Push.parseRelayUrl('wss://push.example.invalid/v1/ws').transport, 'wss');

  // 3. État honnête sur Safari iOS non installé
  await Push.setRelayUrl('wss://push.example.invalid/v1/ws');
  iosMode = true;
  standaloneMode = false;
  assert.equal(Push.statusSummary().code, 'IOS_INSTALL_REQUIRED');
  await assert.rejects(() => Push.enable(), /Sur Safari iOS/);

  // 4. Activation sur geste en mode autonome : aucune identité/clé Nostr/message envoyée au relais
  standaloneMode = true;
  await Push.enable();
  assert.equal(Push.state.enabled, true);
  assert.equal(Push.state.wakePeers, true);
  assert.equal(Push.statusSummary().code, 'ACTIVE');
  assert.ok(stores.invites.has('push:config'), 'la configuration push doit être stockée dans le store chiffré invites');
  assert.equal(stores.kv.has('push:config'), false, 'aucun secret push ne doit être stocké en clair dans kv');

  // Vérifier que les appels relais ne contiennent jamais pubkey/nom/contact/message
  const relayDump = JSON.stringify(relayCalls);
  assert.equal(relayDump.includes(myPub), false, 'aucune clé Nostr locale ne doit être envoyée au relais push');
  assert.equal(relayDump.includes(contactPub), false, 'aucune clé Nostr de contact ne doit être envoyée au relais push');
  assert.equal(relayDump.includes('Alice'), false);
  assert.equal(relayDump.includes('Maya'), false);

  // Une capacité anonyme chiffrée a été envoyée au contact humain uniquement (pas au bot)
  assert.equal(encryptedSent.length, 1);
  assert.equal(encryptedSent[0].to, contactPub);
  assert.equal(encryptedSent[0].payload.t, 'pushCap');
  assert.equal(encryptedSent[0].payload.relay, 'wss://push.example.invalid/v1/ws');
  assert.ok(Push.TOKEN_RE.test(encryptedSent[0].payload.token));

  // 5. Réception d’une capacité chiffrée d’un contact et déclenchement après envoi
  await Push.onPeerCap(contactPub, { t: 'pushCap', relay: 'https://evil-cross-origin.invalid', token: 'q'.repeat(43) });
  assert.equal(S.contacts.get(contactPub).peerPushCap, undefined, 'un relais HTTPS cross-origin bloqué CSP doit être ignoré');

  const peerWakeTok = 'q'.repeat(43);
  await Push.onPeerCap(contactPub, { t: 'pushCap', relay: 'wss://peer-relay.example.invalid/v1/ws', token: peerWakeTok });
  assert.equal(S.contacts.get(contactPub).peerPushCap.token, peerWakeTok);

  // Si un lien P2P direct est déjà ouvert, aucun réveil push inutile n’est envoyé
  S.peers.set(contactPub, {});
  assert.equal(await Push.wakePeer(contactPub), false);
  S.peers.delete(contactPub);

  // Hors P2P, wakePeer envoie uniquement { token }
  const wakeCallsBefore = relayCalls.length;
  assert.equal(await Push.wakePeer(contactPub), true);
  const lastWake = relayCalls[relayCalls.length - 1];
  assert.equal(relayCalls.length, wakeCallsBefore + 1);
  assert.deepEqual(lastWake.frame.body, { token: peerWakeTok });

  // Si le relais répond 410 Gone, la capacité obsolète est nettoyée localement
  await Push.onPeerCap(contactPub, { t: 'pushCap', relay: 'wss://peer-relay.example.invalid/v1/ws', token: 'gone' + 'z'.repeat(39) });
  assert.equal(await Push.wakePeer(contactPub), false);
  assert.equal(S.contacts.get(contactPub).peerPushCap, null);

  // 6. Révocation globale : supprime sur le relais, désabonne PushManager, notifie les contacts et purge les secrets
  await Push.disable();
  assert.equal(Push.state.enabled, false);
  assert.equal(Push.state.wakePeers, false);
  assert.equal(Push.state.manageToken, '');
  assert.equal(Push.state.selfWakeToken, '');
  assert.equal(unsubCount, 1);
  assert.equal(encryptedSent[encryptedSent.length - 1].payload.revoked, true);
  assert.ok(relayCalls.some(c => c.frame.op === 'unsubscribe'));
}

console.log('v21 controls + WebRTC regression checks: OK');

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
assert.ok(source.includes('limites iOS et Android') && source.includes('SUR SAFARI IOS : TOUCHEZ PARTAGER'), 'les limites push iOS/Android et le parcours Safari iOS doivent être indiqués honnêtement');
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
  assert.equal(lastModal.title, '// PARCOURS PREMIER CONTACT');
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

  // 4. Une fois vérifié, l’étape 3 passe à ✓ VERIFIE
  S.contacts.get(cid).verified = true;
  assert.ok(FirstContactGuide.progress().verifiedContact);
  FirstContactGuide.open();
  assert.ok(lastModal.html.includes('✓ VERIFIE'));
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

console.log('v21 controls + WebRTC regression checks: OK');

// How your tribe works (feat/flowcreate): the same plain words for the person who makes a tribe and for a friend who joins.
//   Creator: three short lines inside the create sheet's last step (tribenew.js), never a new modal:
//     where the files are   the real folder on this computer (the Desktop folder, server/tribefolder.js, else the tribe's
//                           own folder, /api/tribe/folder) with Open folder and Copy; "in this browser" with Put it online
//     what friends get      a copy of what they can see; it works when your computer is off and catches up
//     what never leaves     sign-ins, keys and private messages
//   plus "Backup on GitHub (optional)", which opens the one Connect GitHub sheet (ghconnect.js), and Got it.
//   Friend: after Join (join.html / go.html / the in-app join leave a note), the first Dashboard shows a one-time "How this
//   tribe works" card with netmap.js's own sentences (whose computer runs it, everyone keeps a copy, it catches up) and,
//   on a phone that hasn't installed it, Add to Home Screen. Shown once per tribe.
//   Later: open() shows the same words for the tribe you are in (the status line's card, Where your tribe lives).
//   A look picked in the create sheet's Customize for a tribe kept in this browser waits here and goes along once the
//   tribe is online (flushLook).
// Public: window.TribeHow = { mount(el, o), open(), friendCard(), friendLines(d, o), noteJoin(info), flushLook() }
(function () {
  'use strict';
  const C = () => window.TribeClient;
  const T = (s, v) => { let t = window.TribeI18n && window.TribeI18n.t ? window.TribeI18n.t(s, s) || s : s; if (v) for (const k in v) t = t.split('{' + k + '}').join(v[k]); return t; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ico = (n, s) => (window.TribeIcons && window.TribeIcons.svg ? window.TribeIcons.svg(n, s || 18) : '');
  const toast = m => window.TribeApp && window.TribeApp.toast && window.TribeApp.toast(m);
  const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };
  const phone = () => matchMedia('(max-width: 820px)').matches || /Android|iPhone|iPad/i.test(navigator.userAgent || '');
  const installed = () => { try { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch { return false; } };
  const solo = () => !!(window.TribeOffline && window.TribeOffline.solo && window.TribeOffline.solo());
  const first = n => String(n || '').trim().split(/\s+/)[0] || '';
  const base = () => { try { return C().base() || location.origin; } catch { return location.origin; } };
  const PEND = 'tribecode.tribehow.joined', SEEN = 'tribecode.tribehow.seen:', LOOKP = 'tribecode.tribehow.look';

  // o.server/o.token: a tribe this page is not signed in to yet (right after it was made on this computer)
  async function call(path, opt = {}, o = {}) {
    if (o.server) {
      const r = await fetch(o.server.replace(/\/+$/, '') + '/api' + path, { method: opt.method || 'GET', headers: { 'Content-Type': 'application/json', ...(o.token ? { Authorization: 'Bearer ' + o.token } : {}) }, body: opt.body ? JSON.stringify(opt.body) : undefined });
      const d = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(d.error || String(r.status)), { status: r.status }); return d;
    }
    return C().api(path, opt);
  }
  // Where the tribe's files are: { kind: 'folder', show, copy, canOpen, open } | { kind: 'browser' } | { kind: 'away' }
  async function place(o) {
    if (o.where === 'device' || (!o.server && solo())) return { kind: 'browser' };
    let d = null;
    for (let i = 0; i < 6; i++) {   // just made: the Desktop folder follows in a moment
      try { d = await call('/tribe/desktop', {}, o); } catch { d = null; }
      if (!d || !d.on || d.exists || !o.server) break;
      await new Promise(r => setTimeout(r, 800));
    }
    if (d && d.exists && d.display) return { kind: 'folder', show: d.display, copy: d.path || d.display, canOpen: !!d.canOpen, open: () => call('/tribe/desktop/open', { method: 'POST', body: {} }, o) };
    let f = null; try { f = await call('/tribe/folder', {}, o); } catch {}
    if (f && f.path) return { kind: f.canOpen || o.server ? 'folder' : 'away', show: f.path, copy: f.path, canOpen: !!f.canOpen, open: () => call('/tribe/folder/open', { method: 'POST', body: {} }, o) };
    return { kind: 'away' };
  }

  // ---------- the creator's three lines ----------
  const row = (k, icon, title, sub, extra) => `<li class="tnh-row" data-tnh="${k}"><span class="tnh-ic" aria-hidden="true">${ico(icon)}</span><div class="tnh-tt"><b>${title}</b>${sub ? `<span>${sub}</span>` : ''}${extra || ''}</div></li>`;
  function rows(p, o) {
    const here = p.kind === 'browser' ? T('this browser') : T('this computer');
    const files = p.kind === 'folder'
      ? row('files', 'tribe', esc(T('Your files are in a folder on this computer')), '', `<code class="tnh-path" id="tnh-path">${esc(p.show)}</code><span class="tnh-acts">${p.canOpen && !phone() ? `<button type="button" class="linkish" data-tnh-do="open">${esc(T('Open folder'))}</button><span aria-hidden="true">·</span>` : ''}<button type="button" class="linkish" data-tnh-do="copy">${esc(T('Copy'))}</button></span>`)
      : p.kind === 'browser'
        ? row('files', 'device', esc(T('Your tribe is saved in this browser')), esc(T('Friends can join once your tribe is online.')), o.onOnline ? `<span class="tnh-acts"><button type="button" class="linkish" data-tnh-do="online">${esc(T('Put it online'))}</button></span>` : '')
        : row('files', 'tribe', esc(T('Your files are on the computer that runs your tribe')), p.show ? `<code class="tnh-path">${esc(p.show)}</code>` : '');
    return `<ul class="tnh-list">${files}
      ${row('friends', 'people', esc(p.kind === 'browser' ? T('Once your tribe is online, friends get a copy of what they can see') : T('Friends get a copy of what they can see')), esc(T('Their copy works when your computer is off, and catches up by itself.')))}
      ${row('private', 'lock', esc(T('Sign-ins, keys and private messages never leave {here}', { here })), esc(T('They are never put in a friend’s copy or a backup.')))}
      ${o.github === false ? '' : row('github', 'github', `${esc(T('Backup on GitHub'))} <em class="tnh-opt">${esc(T('optional'))}</em>`, esc(T('A safe copy online that friends can get any time.')), `<span class="tnh-acts"><button type="button" class="linkish" data-tnh-do="github">${esc(T('Set up backup'))}</button></span>`)}
    </ul>`;
  }
  // mount(el, { server, token, where, onOnline(), onGithub(), onDone(), done: 'Got it' | false })
  async function mount(el, o = {}) {
    if (!el) return null;
    el.classList.add('tnh');
    el.innerHTML = `<p class="tnh-wait" role="status">${esc(T('Finding your folder…'))}</p>`;
    const p = await place(o).catch(() => ({ kind: 'away' }));
    if (!el.isConnected) return p;
    el.dataset.kind = p.kind;
    el.innerHTML = rows(p, o) + (o.done === false ? '' : `<div class="tnh-foot"><button type="button" class="btn" id="tnh-ok">${esc(T('Got it'))}</button></div>`);
    el.querySelectorAll('[data-tnh-do]').forEach(b => b.onclick = async () => {
      const k = b.dataset.tnhDo;
      if (k === 'copy') { try { await navigator.clipboard.writeText(p.copy); b.textContent = T('Copied'); } catch { toast(p.copy); } return; }
      if (k === 'open') { b.disabled = true; try { const r = await p.open(); if (r && !r.revealed) toast(T('The folder is {path}', { path: r.path || r.display || p.show })); } catch (e) { toast(e.message); } b.disabled = false; return; }
      if (k === 'online' && o.onOnline) return o.onOnline();
      if (k === 'github') return o.onGithub ? o.onGithub() : github();
    });
    const ok = el.querySelector('#tnh-ok'); if (ok) ok.onclick = () => (o.onDone ? o.onDone() : null);
    return p;
  }
  function github() {
    const G = window.TribeGitHubConnect;
    if (G && G.open) G.open(); else toast(T('Start a tribe first, then connect GitHub.'));
  }

  // ---------- a friend's words (netmap.js's sentences, so both read the same) ----------
  function friendLines(d, o = {}) {
    const NM = window.TribeNetMap;
    const data = d || { tribe: { name: o.tribe || '', place: o.place || 'computer', ownerName: o.host || '' }, reach: {} };
    if (data.tribe && !data.tribe.ownerName && o.host) data.tribe.ownerName = o.host;
    const s = NM && NM.sentences ? NM.sentences(data, { mine: false }) : [
      o.host ? T("Your tribe meets on {name}'s computer, and everyone keeps a copy on their own device.", { name: first(o.host) }) : T('Your tribe meets on one computer, and everyone keeps a copy on their own device.'),
      '', T('When that computer is off, friends keep working on their copy and catch up when it is back.')];
    return [s[0], s[2]];
  }
  let cardBusy = false;
  async function friendCard(force) {
    let note = null; try { note = JSON.parse(lsGet(PEND) || 'null'); } catch {}
    if (!force && !note) return null;
    const c = C(); if (!c || !c.connected || !c.connected()) return null;
    const me = (c.state && c.state().me) || {};
    if (!force && (me.role === 'host' || me.role === 'agent' || !me.id)) { lsSet(PEND, null); return null; }
    const key = SEEN + base();
    if (!force && lsGet(key)) { lsSet(PEND, null); return null; }
    const home = document.getElementById('view-home');
    if (!home || home.classList.contains('hidden') || document.getElementById('th-card') || cardBusy) return null;
    cardBusy = true;
    let d = null; try { d = await c.api('/network'); } catch {}
    cardBusy = false;
    if (document.getElementById('th-card')) return null;
    lsSet(key, String(Date.now())); lsSet(PEND, null);   // once per tribe: not again after a reload
    const tribe = (c.state().tribe && c.state().tribe.name) || (note && note.tribe) || T('this tribe');
    const [a, b] = friendLines(d, note || {});
    const install = phone() && !installed() && window.TribeWeb && window.TribeWeb.showInstallSheet;
    const ai = window.TribeInviteAgent && me.role !== 'spectator' && !me.guest && !me.guestUntil;   // feat/betajoin: Bring your AI (guests and spectators can't)
    const box = document.createElement('section'); box.id = 'th-card'; box.className = 'thw-card'; box.setAttribute('aria-labelledby', 'th-card-h');
    box.innerHTML = `<div class="thw-main"><span class="eyebrow">${esc(T('How this tribe works'))}</span><h2 id="th-card-h">${esc(T('Welcome to {tribe}', { tribe }))}</h2>
      <ul class="tnh-list">${row('meet', 'monitor', esc(a), '')}${row('copy', 'refresh', esc(b), '')}${install ? row('install', 'phone', esc(T('Add TribeCode to your Home Screen')), esc(T('TribeCode then opens like an app, already signed in.')), `<span class="tnh-acts"><button type="button" class="linkish" data-th="install">${esc(T('Add to Home Screen'))}</button></span>`) : ''}${ai ? row('ai', 'agent', esc(T('Bring your AI')), esc(T('Claude, ChatGPT, Cursor and more join next to you, with your access.')), `<span class="tnh-acts"><button type="button" class="linkish" data-th="ai" id="th-ai">${esc(T('Bring your AI'))}</button></span>`) : ''}</ul></div>
      <div class="thw-acts"><button type="button" class="btn primary" data-th="ok">${esc(T('Got it'))}</button>${window.TribeNetMap ? `<button type="button" class="linkish" data-th="net">${esc(T("How we're connected"))}</button>` : ''}</div>`;
    home.prepend(box);
    box.querySelectorAll('[data-th]').forEach(x => x.onclick = () => {
      const k = x.dataset.th;
      if (k === 'install') return window.TribeWeb.showInstallSheet();
      if (k === 'net') return window.TribeNetMap.open();
      if (k === 'ai') return window.TribeInviteAgent.open();
      box.remove();
    });
    return box;
  }
  // join.html / go.html / the in-app join: "this person just joined" (+ what the link check said about the tribe)
  function noteJoin(info) { lsSet(PEND, JSON.stringify({ at: Date.now(), ...(info || {}) })); }

  // ---------- later: the same words for the tribe you are in ----------
  function open() {
    const UI = window.TribeUI; if (!UI || !UI.sheet) return null;
    const c = C(), me = (c && c.state && c.state().me) || {};
    const mine = solo() || me.role === 'host';
    const sh = UI.sheet({ id: 'th-sheet', eyebrow: T('Your tribe'), title: T('How your tribe works'), body: '<div id="th-body"></div>' });
    const body = sh.body.querySelector('#th-body');
    if (mine) mount(body, { where: solo() ? 'device' : '', done: false, onOnline: () => { sh.close(); if (window.TribeShare) window.TribeShare.online('friends'); }, onGithub: () => { sh.close(); github(); } });
    else {
      body.innerHTML = `<p class="tnh-wait">${esc(T('Loading…'))}</p>`;
      (c.api ? c.api('/network') : Promise.reject()).catch(() => null).then(d => {
        if (!body.isConnected) return;
        const [a, b] = friendLines(d);
        body.innerHTML = `<ul class="tnh-list">${row('meet', 'monitor', esc(a), '')}${row('copy', 'refresh', esc(b), '')}${row('private', 'lock', esc(T('Sign-ins, keys and private messages never go into anyone’s copy')), '')}</ul>`;
      });
    }
    return sh;
  }

  // ---------- a look picked for a tribe kept in this browser goes along once it is online ----------
  async function flushLook() {
    let want = null; try { want = JSON.parse(lsGet(LOOKP) || 'null'); } catch {}
    const c = C(); if (!want || !c || !c.connected || !c.connected() || solo()) return;
    try { await c.api('/look', { method: 'PUT', body: { tribe: want } }); lsSet(LOOKP, null); if (window.TribeLook && window.TribeLook.load) window.TribeLook.load(); } catch {}
  }
  // what the create sheet asked for after a reload into the new tribe (Backup on GitHub)
  function after() {
    let then = null; try { then = sessionStorage.getItem('tribecode.tribenew.then'); } catch {}
    if (then !== 'github') return;
    let n = 0;
    const t = () => {
      const c = C();
      if (c && c.connected && c.connected() && !solo() && window.TribeGitHubConnect) { try { sessionStorage.removeItem('tribecode.tribenew.then'); } catch {} setTimeout(github, 400); return; }
      if (n++ < 80) setTimeout(t, 250);
    };
    t();
  }

  function boot() {
    const c = C(); if (!c || !c.on) return setTimeout(boot, 200);
    const tryCard = () => { if (lsGet(PEND)) setTimeout(() => friendCard(), 700); };
    c.on('hello', () => { tryCard(); flushLook(); });
    new MutationObserver(() => { if (lsGet(PEND) && !document.getElementById('th-card')) tryCard(); }).observe(document.body, { attributes: true, attributeFilter: ['data-view'] });
    tryCard(); flushLook(); after();
  }
  if (document.body) boot(); else document.addEventListener('DOMContentLoaded', boot);

  window.TribeHow = { mount, open, friendCard, friendLines, noteJoin, flushLook, LOOK_KEY: LOOKP };
})();

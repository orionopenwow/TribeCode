// Flint says hello (p15): a short, local greeting instead of an empty Flint panel, and once a day a small bubble near
// Flint's Ask box when TribeCode opens. No AI needed: the one line of context is picked from what the app already
// knows (a meeting soon, things waiting for your OK, new messages, a task due, friends online, a recent change).
//   Panel     an empty Flint panel (no conversation yet) shows Flint's face, "Good morning, Camp.", one sentence of
//             context and at most three chips (Catch me up, Plan my day, Open <project>, Invite a friend, Make
//             something new). A chip asks Flint, or does the thing directly (open, invite).
//   Bubble    once a day at most (localStorage), after any screen intro or sheet has gone, near Flint's Ask box (on a
//             phone: above the bottom bar). It fades after about 6 s, never covers the composer or a sheet. Dismissed
//             twice in a row: weekly only. Settings › Plan & AI › Flint › "Flint says hello when TribeCode opens".
//   Automated browsers see neither unless the address has ?flintgreet=1 (?flintgreet=0: never).
// Public: window.TribeFlintGreet = { on(), html(where), context(), chips(), bubble(force), hide(), enabled(), state() }
(function () {
  'use strict';
  const C = () => window.TribeClient, F = () => window.TribeFlint, App = () => window.TribeApp, PJ = () => window.TribeProjects;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const T = (s, vars) => { try { return window.TribeI18n && window.TribeI18n.t ? (vars ? window.TribeI18n.t(s, vars) : window.TribeI18n.t(s, s)) || s : s; } catch { return s; } };
  const fillv = (s, v) => String(s).replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? v[k] : m));
  const TV = (s, v) => { const o = T(s, v); return /\{\w+\}/.test(o) ? fillv(o, v) : o; };
  const KEY = 'tribecode.flint.greet.v1', DAY = 864e5;
  const phone = () => matchMedia('(max-width: 820px)').matches;
  const first = n => String(n || '').trim().split(/\s+/)[0];
  const ls = { get() { try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } }, set(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch {} } };
  const ymd = (d = new Date()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  const face = sz => `<img class="fl-face" src="assets/flint.svg" alt="" width="${sz}" height="${sz}" aria-hidden="true" style="image-rendering:pixelated">`;
  const X = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

  function flag() { try { return new URLSearchParams(location.search).get('flintgreet'); } catch { return null; } }
  // automated browsers keep the old, empty panel (every existing test) unless the address asks for the greeting
  function on() { const f = flag(); if (f === '0') return false; if (f === '1' || f === 'bubble') return true; return !navigator.webdriver; }
  function enabled() { try { const P = window.TribePrefs; return !P || P.get().flintHello !== false; } catch { return true; } }

  // ---------- what the app already knows ----------
  let tasks = [], tasksAt = 0;
  async function loadTasks() {
    const c = C(); if (!c || !c.connected || !c.connected() || Date.now() - tasksAt < 60000) return;
    tasksAt = Date.now();
    try { tasks = (await c.api('/tasks')).tasks || []; } catch {}
  }
  function facts() {
    const c = C(), st = c && c.state ? c.state() : {}, me = st.me || {}, conn = !!(c && c.connected && c.connected());
    const members = st.members || [];
    const people = members.filter(m => m.role !== 'agent' && m.role !== 'spectator');
    const online = people.filter(m => m.online && m.id !== me.id);
    const N = window.TribeNotify && window.TribeNotify.state ? window.TribeNotify.state() : {};
    let meeting = null;
    try {
      const M = window.TribeMeetings, now = Date.now();
      for (const ev of (M && M.all ? M.all() : [])) {
        const s = M.stateOf(ev, now); if (s === 'over' || s === 'cancelled') continue;
        const o = M.nextOcc(ev, now), mins = Math.round((o.start - now) / 60000);
        if (mins <= 60 && (!meeting || o.start < meeting.start)) meeting = { title: ev.title || '', start: o.start, mins, live: s === 'live' };
      }
    } catch {}
    const d0 = new Date(), iso = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}-${String(d0.getDate()).padStart(2, '0')}`;
    const today = ymd(), mineDue = tasks.filter(t => t.status !== 'done' && t.due && t.assignee === me.id && String(t.due).slice(0, 10) <= iso);
    const cur = PJ() && PJ().cur ? PJ().cur() : null;
    let change = null;
    try {
      const H = window.TribeHub, feed = (H && H.data && H.data() && H.data().feed) || [];
      const it = feed.find(x => x && x.at && (x.kind === 'commit' || x.kind === 'doc' || x.kind === 'site'));
      if (it && Date.now() - Date.parse(it.at) < 2 * DAY) change = { at: Date.parse(it.at) };
    } catch {}
    return { conn, me, name: first(me.name || (window.TribeStore && window.TribeStore.get().name) || ''), online, solo: conn && people.length <= 1, unread: N.unread || 0, pending: N.pending || 0, meeting, due: mineDue, project: cur, change, today };
  }
  function hello(f) {
    const h = new Date().getHours(), part = h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 18 ? 'afternoon' : 'evening';
    const base = { morning: 'Good morning', afternoon: 'Good afternoon', evening: 'Good evening' }[part];
    return f.name ? TV(`${base}, {name}.`, { name: f.name }) : T(base + '.');
  }
  // the single most useful thing right now, in one plain sentence
  function context(f = facts()) {
    if (!f.conn) return T('Ask me anything. I can start a project with you, no AI needed.');
    if (f.meeting) return f.meeting.live || f.meeting.mins <= 1 ? T('A meeting is starting now.') : TV('You have a meeting in {n} min.', { n: f.meeting.mins });
    if (f.pending) return f.pending === 1 ? T('One thing is waiting for your OK.') : TV('{n} things are waiting for your OK.', { n: f.pending });
    const msgs = f.unread === 1 ? T('you have a new message') : f.unread > 1 ? TV('you have {n} new messages', { n: f.unread }) : '';
    if (f.online.length && msgs) return f.online.length === 1 ? TV('{name} is online and {rest}.', { name: first(f.online[0].name), rest: msgs }) : TV('{n} friends are online and {rest}.', { n: f.online.length, rest: msgs });
    if (msgs) return f.unread === 1 ? T('You have a new message.') : TV('You have {n} new messages.', { n: f.unread });
    if (f.due.length) return f.due.length === 1 ? TV('“{title}” is due today.', { title: String(f.due[0].title || '').slice(0, 60) }) : TV('{n} of your tasks are due today.', { n: f.due.length });
    if (f.online.length) return f.online.length === 1 ? TV('{name} is online.', { name: first(f.online[0].name) }) : TV('{n} friends are online.', { n: f.online.length });
    if (f.change && f.project && f.project.name) return new Date(f.change.at).toDateString() === new Date().toDateString() ? TV('{project} changed today.', { project: f.project.name }) : TV('{project} changed yesterday.', { project: f.project.name });
    if (f.solo) return T('It’s just you so far. Invite a friend whenever you like.');
    return T('Nothing new since yesterday.');
  }
  // at most three, each one does something real
  function chips(f = facts()) {
    const out = [];
    if (f.conn && (f.unread || f.online.length || f.pending || f.change || f.meeting)) out.push({ k: 'catchup', label: T('Catch me up') });
    out.push({ k: 'plan', label: T('Plan my day') });
    const global = document.body.classList.contains('global');
    if (f.solo) out.push({ k: 'invite', label: T('Invite a friend') });
    if (f.project && f.project.name && global && !f.project.untouched) out.push({ k: 'open', label: TV('Open {project}', { project: String(f.project.name).slice(0, 24) }), arg: f.project.id });
    out.push({ k: 'make', label: T('Make something new') });
    if (!out.some(x => x.k === 'catchup') && f.conn && out.length < 3) out.unshift({ k: 'catchup', label: T('Catch me up') });
    return out.slice(0, 3);
  }
  function html(where) {
    const f = facts();
    return `<div class="flg flg-${esc(where || 'panel')}" data-flg role="group" aria-label="${esc(T('Flint'))}">
      <div class="flg-top"><span class="flg-av">${face(22)}</span><div class="flg-t"><b class="flg-hi">${esc(hello(f))}</b><p class="flg-ctx">${esc(context(f))}</p></div></div>
      <div class="flg-chips">${chips(f).map(c => `<button type="button" class="fl-chip flg-chip" data-flg-chip="${esc(c.k)}"${c.arg ? ` data-arg="${esc(c.arg)}"` : ''}>${esc(c.label)}</button>`).join('')}</div></div>`;
  }

  // ---------- chips ----------
  async function run(k, arg) {
    const fl = F(); hide();
    if (k === 'invite') return App() && App().openInvite && App().openInvite();
    if (k === 'open') { const P = PJ(); if (P && P.switchTo && P.current && P.current() !== arg) return P.switchTo(arg, 'home'); return App() && App().show && App().show('home'); }
    if (!fl) return;
    fl.focus();
    if (k === 'catchup') {
      if (fl.status && fl.status().online && fl.me && fl.think) {   // with an AI: it writes the catch-up from the room facts
        fl.me(T('Catch me up'));
        const ok = await fl.think(`Catch me up on my tribe in two short sentences. ${context()}`);
        if (!ok) fl.say(context());
        return;
      }
      return fl.ask('Catch me up');
    }
    if (k === 'plan') return fl.ask('Plan my day');
    if (k === 'make') return fl.ask('What can I make?');
  }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-flg-chip]'); if (!b) return;
    e.preventDefault(); run(b.dataset.flgChip, b.dataset.arg || '');
  });

  // ---------- the panel (desktop): the empty right panel gets the greeting at its top ----------
  function paintPanel() {
    const pane = document.getElementById('room-pane'); if (!pane) return;
    let g = document.getElementById('fl-greet');
    if (!on()) { if (g) g.remove(); return; }
    if (!g) { g = document.createElement('section'); g.id = 'fl-greet'; g.className = 'fl-greet'; g.setAttribute('aria-label', T('Flint')); const head = pane.querySelector('.room-head'); if (head) head.after(g); else pane.prepend(g); }
    g.innerHTML = html('panel');
  }
  function paintThreads() { document.querySelectorAll('.fl-empty [data-flg]').forEach(el => { const w = document.createElement('div'); w.innerHTML = html(el.classList.contains('flg-thread') ? 'thread' : 'panel'); el.replaceWith(w.firstElementChild); }); }
  async function refresh() { await loadTasks(); paintPanel(); paintThreads(); }

  // ---------- the startup bubble ----------
  const OVERLAYS = '.ui-scrim, .ui-sheet, .modal:not(.hidden), [role="dialog"], [role="alertdialog"], [aria-modal="true"], .help-menu, #help-keys, .sci, #sci';
  function vis(el) { if (!el || !el.getClientRects().length) return false; const cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05; }
  function blocked() {
    try { if (window.TribeIntro && window.TribeIntro.isOpen && window.TribeIntro.isOpen()) return true; } catch {}
    try { const W = window; if ((W.TribeDemoWatch && W.TribeDemoWatch.active && W.TribeDemoWatch.active()) || (W.TribeFlintTour && W.TribeFlintTour.running && W.TribeFlintTour.running()) || (W.TribeFlintRun && W.TribeFlintRun.active && W.TribeFlintRun.active())) return true; } catch {}
    if (document.body.classList.contains('flint-open')) return true;
    for (const el of document.querySelectorAll(OVERLAYS)) { if (el.closest('#flg-bubble') || el.closest('[hidden], .hidden')) continue; if (vis(el)) return true; }
    return false;
  }
  function due() {
    const s = ls.get(), today = ymd();
    if (s.last === today) return false;
    if ((s.dismiss || 0) >= 2 && Date.now() - (s.at || 0) < 7 * DAY) return false;
    return true;
  }
  let bub = null, fadeT = 0, watchT = 0;
  function hide(how) {
    if (!bub) return; const b = bub; bub = null; clearTimeout(fadeT); clearInterval(watchT);
    if (how === 'dismiss') { const s = ls.get(); s.dismiss = (s.dismiss || 0) + 1; ls.set(s); }
    if (how === 'open') { const s = ls.get(); s.dismiss = 0; ls.set(s); }
    b.classList.add('out'); setTimeout(() => b.remove(), 260);
  }
  // keep clear of the composer, the bottom bar and Flint's own Ask box: sit just above whichever is in the way
  function place(b) {
    const W = innerWidth, H = innerHeight, w = b.offsetWidth, ph = phone();
    const right = ph ? Math.max(12, (W - w) / 2) : 16, left = W - right - w;
    let bottom = ph ? 12 : 16;
    const sel = ['#flint .fl-bar', '.tabbar.m2-rack', '#composer-mount', '.composer-dock', '.composer', '#m2-composer'];
    // plus any small fixed banner along the bottom (Add to Home Screen, an update bar): stack above it, never on it
    const fixed = [...document.body.children].filter(el => el !== b && el.id !== 'flg-bubble' && getComputedStyle(el).position === 'fixed');
    for (const el of [...sel.flatMap(s => [...document.querySelectorAll(s)]), ...fixed]) {
      if (!vis(el)) continue; const r = el.getBoundingClientRect();
      if (r.height > H * 0.4) continue;   // a sheet or a full-screen layer is not a bar (and blocks the bubble anyway)
      if (r.top < H * 0.5 || r.bottom < H - 140 || r.right < left || r.left > left + w) continue;   // only things at the bottom, under the bubble
      bottom = Math.max(bottom, H - r.top + 8);
    }
    b.style.right = right + 'px'; b.style.bottom = bottom + 'px';
  }
  function bubble(force) {
    if (bub || (!force && (!on() || !enabled() || !due()))) return false;
    // p15: when the open Flint panel already greets you, the bubble would say the same thing twice: count it as said, skip it
    // (?flintgreet=bubble keeps the bubble for tests of its own rules)
    if (!force && flag() !== 'bubble') { const g = document.querySelector('#fl-greet .flg'); if (g && g.offsetParent && g.getBoundingClientRect().width > 0) { const s = ls.get(); s.last = ymd(); s.at = Date.now(); ls.set(s); return false; } }
    const f = facts(), b = document.createElement('div'); b.id = 'flg-bubble'; b.className = 'flg-bubble' + (phone() ? ' ph' : '');
    b.setAttribute('role', 'status'); b.setAttribute('aria-live', 'polite');
    b.innerHTML = `<span class="flg-av">${face(phone() ? 18 : 22)}</span><div class="flg-t"><b class="flg-hi">${esc(hello(f))}</b><p class="flg-ctx">${esc(context(f))}</p></div>
      <div class="flg-bacts"><button type="button" class="btn sm flg-open" data-flg-open>${esc(T('Open'))}</button><button type="button" class="flg-x" data-flg-x aria-label="${esc(T('Not now'))}" title="${esc(T('Not now'))}">${X}</button></div>`;
    document.body.appendChild(b); bub = b; place(b);
    const s = ls.get(); s.last = ymd(); s.at = Date.now(); ls.set(s);
    try { sessionStorage.setItem(KEY + '.s', '1'); } catch {}
    b.querySelector('[data-flg-open]').onclick = () => { hide('open'); const fl = F(); if (fl) fl.focus(); };
    b.querySelector('[data-flg-x]').onclick = () => hide('dismiss');
    let held = false; const arm = () => { clearTimeout(fadeT); fadeT = setTimeout(() => { if (!held) hide(); }, 6000); };
    b.addEventListener('mouseenter', () => { held = true; clearTimeout(fadeT); }); b.addEventListener('mouseleave', () => { held = false; arm(); });
    b.addEventListener('focusin', () => { held = true; clearTimeout(fadeT); }); b.addEventListener('focusout', () => { held = false; arm(); });
    arm();
    watchT = setInterval(() => { if (!bub) return; if (blocked()) hide(); else place(bub); }, 400);   // a sheet opened: step aside
    return true;
  }
  // after the app has settled: wait for any intro or sheet to finish, then say hello (give up after a minute)
  function startup() {
    if (!on() || !enabled() || !due()) return;
    try { if (sessionStorage.getItem(KEY + '.s')) return; } catch {}
    const t0 = Date.now(); let clearSince = 0;
    const tick = () => {
      if (Date.now() - t0 > 60000 || !enabled()) return;
      if (blocked() || document.visibilityState !== 'visible') { clearSince = 0; return setTimeout(tick, 600); }
      if (!clearSince) clearSince = Date.now();
      if (Date.now() - clearSince < 1200) return setTimeout(tick, 300);   // an intro may be about to open: let it go first
      refresh().then(() => { if (!blocked()) bubble(); else { clearSince = 0; setTimeout(tick, 600); } });
    };
    setTimeout(tick, 1800);
  }

  // ---------- wiring ----------
  function boot() {
    paintPanel();
    const c = C();
    if (c && c.on) { c.on('hello', () => { tasksAt = 0; refresh(); }); c.on('presence', () => paintPanel()); }
    setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 60000);
    addEventListener('tribe:stage', () => paintPanel());
    refresh(); startup();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else setTimeout(boot, 0);

  window.TribeFlintGreet = { on, html, context: () => context(), chips: () => chips(), bubble, hide, enabled, refresh, state: () => ls.get() };
})();

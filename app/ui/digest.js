// p15: the digest: what needs you, ranked, from data the app already has. Shared by the dashboard's "Right now" card
// (dashboard.js), the badge on the flame, and later Flint's greeting (one line: the first fact).
// Sources (one round, throttled, refreshed on live events): GET /api/approvals (waiting for your OK), GET /api/hub (tasks
// due or overdue, votes, people, your AI helpers, what changed), GET /api/hub/inbox (@mentions and DMs you have not read),
// GET /api/friend-invites (a friend's invite), the meetings this device knows (meetings.js), and an update that is ready
// (updater.js). Offline-safe: the last answer is kept on this device and used until the tribe is back. No AI anywhere.
// Public: window.TribeDigest = {
//   facts()          -> ranked [{ kind, id, title, detail, at, urgent, score, project, action: { label, go() }, alt? }]
//   top()            -> the first fact or null (Flint's one-line greeting)
//   urgent()         -> how many facts are urgent (approvals, @mentions, a meeting starting): the flame's badge
//   refresh(force)   -> Promise (cheap: skips when the last round is under 15 s old)
//   data()           -> the raw cached rounds { approvals, hub, rows, invites, at, offline }
//   on(fn)           -> fn() after every change
//   looked(pid)      -> when you last had that project open on this device (ISO) · changes(pid) -> "3 new messages · Maya edited Home"
//   recency(pid)     -> a number for "most recently active first" · unread(row) · away(sinceIso) -> { changes, projects, messages, names }
// }
(function () {
  'use strict';
  const C = window.TribeClient; if (!C) return;
  const PJ = () => window.TribeProjects, App = () => window.TribeApp;
  const t = s => (window.TribeI18n && window.TribeI18n.t ? window.TribeI18n.t(s, s) : s);
  const fill = (s, o) => t(s).replace(/\{(\w+)\}/g, (_, k) => (o[k] == null ? '' : String(o[k])));
  const toast = (m, k) => App() && App().toast(m, k);
  const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  const meId = () => ((C.state() || {}).me || {}).id || '';
  const KEY = () => `tribecode.digest:${C.base()}:${meId()}`;
  const LOOK = () => `tribecode.looked:${C.base()}:${meId()}`;
  const SEEN = 'tribecode.homeSeen.v1', DMREAD = 'tribecode.dmRead.v1';   // the same marks Home's Messages use (homehub.js, dm.js)
  const MIN = 60000, ts = x => Date.parse(x) || 0;
  const first = n => String(n || '').trim().split(/\s+/)[0];
  const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  const plain = s => String(s || '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/(^|\s)[*_`](\S[^*_`]*?)[*_`](?=\s|$)/g, '$1$2');

  let D = null;   // { approvals, hub, rows, invites, at, offline }
  const subs = new Set();
  function load() { if (!D || D.k !== KEY()) { const c = ls.get(KEY(), null); D = c ? { ...c, offline: true, k: KEY() } : { approvals: [], hub: null, rows: [], invites: [], at: 0, offline: true, k: KEY() }; } return D; }
  const emit = () => { cacheFacts = null; subs.forEach(fn => { try { fn(); } catch {} }); };

  // ---------- one round ----------
  let busy = null, lastAt = 0;
  async function refresh(force) {
    if (!C.hasToken()) return;
    if (busy) return busy;
    if (!force && Date.now() - lastAt < 15000) return;
    if (!C.connected()) { load(); return; }
    busy = (async () => {
      const get = p => C.api(p).catch(() => null);
      const [ap, hub, ib, fi] = await Promise.all([get('/approvals'), get('/hub'), get('/hub/inbox'), get('/friend-invites')]);
      const was = load();
      D = { k: KEY(), at: Date.now(), offline: false,
        approvals: ap ? (ap.approvals || []).filter(a => a.status === 'pending' && (a.to || []).includes(meId())) : was.approvals,
        hub: hub && !hub.error ? { hero: [...(hub.hero || []), ...(hub.more || [])], people: hub.people || [], fleet: (hub.fleet && hub.fleet.agents) || [], feed: (hub.feed || []).slice(0, 80), projects: hub.projects || [] } : was.hub,
        rows: ib ? (ib.rows || []).slice(0, 40) : was.rows,
        invites: fi ? (fi.forMe || []) : was.invites };
      const { offline, k, ...keep } = D; ls.set(KEY(), keep);
      lastAt = Date.now(); emit();
    })().finally(() => { busy = null; });
    return busy;
  }

  // ---------- reading the marks ----------
  const seenAt = ch => { const a = (ls.get(SEEN, {}) || {})[ch] || '', b = (ls.get(DMREAD, {}) || {})[ch] || ''; return a > b ? a : b; };
  const unread = r => !!r && !r.mine && !!r.last && String(r.last.at) > String(seenAt(r.channel));
  const projName = id => { const p = ((PJ() && PJ().list()) || []).find(x => x.id === id) || ((load().hub || {}).projects || []).find(x => x.id === id); return p ? p.name : ''; };

  // ---------- actions ----------
  async function openProject(pid, view, after) {
    if (!pid || !PJ()) return;
    if (C.project && C.project() !== pid) await PJ().switchTo(pid, view); else if (App()) App().show(view);
    if (after) setTimeout(after, 250);
  }
  async function approve(a) {
    try {
      await C.api(`/approvals/${encodeURIComponent(a.id)}/approve`, { method: 'POST', body: { note: '' } });
      D.approvals = D.approvals.filter(x => x.id !== a.id); emit(); toast(t('Approved'), 'ok');
      if (window.TribeNotify && window.TribeNotify.reload) window.TribeNotify.reload();
    } catch (e) { toast(e.message || String(e), 'err'); }
  }
  const look = () => window.TribeNotify && window.TribeNotify.openInbox && window.TribeNotify.openInbox();
  const openRow = r => (window.TribeHomeHub && window.TribeHomeHub.go ? window.TribeHomeHub.go(r) : null);
  function dropInvite(id) { D.invites = (D.invites || []).filter(i => i.id !== id); emit(); }

  // ---------- the facts, ranked ----------
  let cacheFacts = null, cacheAt = 0;
  function meetingsSoon(now) {
    const M = window.TribeMeetings; if (!M || !M.all) return [];
    const me = meId();
    return M.all().filter(ev => !ev.cancelled && (ev.rsvp || {})[me] !== 'no' && (!(ev.dm || ev.scope === 'people') || (ev.attendees || []).includes(me)))
      .map(ev => ({ ev, o: M.nextOcc(ev, now) })).filter(x => x.o.end > now && x.o.start - now <= 15 * MIN).sort((a, b) => a.o.start - b.o.start);
  }
  function facts() {
    if (cacheFacts && Date.now() - cacheAt < 5000) return cacheFacts;
    const d = load(), now = Date.now(), out = [];
    // approvals waiting for your OK
    for (const a of d.approvals || []) {
      const pn = projName(a.project);
      out.push({ kind: 'approval', id: 'ap:' + a.id, project: a.project || null, at: a.created, urgent: true, score: a.risk === 'high' ? 105 : 100,
        title: a.title, detail: [fill('{name} asks', { name: first(a.byName) || t('Someone') }), pn].filter(Boolean).join(' · '),
        action: { label: t('Approve'), go: () => approve(a) }, alt: { label: t('Look'), go: look } });
    }
    // a meeting starting soon (or on now)
    for (const { ev, o } of meetingsSoon(now)) {
      const mins = Math.round((o.start - now) / MIN), live = mins <= 2;
      out.push({ kind: 'meeting', id: 'mt:' + ev.id, project: ev.project || null, at: new Date(o.start).toISOString(), urgent: mins <= 10, score: live ? 98 : mins <= 10 ? 95 : 72,
        title: ev.title, detail: live ? t('On now') : fill('Starts in {n} min', { n: Math.max(1, mins) }),
        action: { label: t('Join'), go: () => window.TribeMeetings.join(ev.id) } });
    }
    // a friend's invite
    for (const i of d.invites || []) {
      out.push({ kind: 'invite', id: 'fi:' + i.id, at: i.at || i.created || '', urgent: false, score: 85,
        title: fill('{name} invited you to {where}', { name: first(i.byName), where: i.where || '' }), detail: t('You join only if you press Join.'),
        action: { label: t('Join'), go: async () => { if (window.TribeFriendInvite) await window.TribeFriendInvite.join(i.id); dropInvite(i.id); } },
        alt: { label: t('Not now'), go: async () => { if (window.TribeFriendInvite) await window.TribeFriendInvite.later(i.id); dropInvite(i.id); } } });
    }
    // @mentions and DMs you have not read
    for (const r of d.rows || []) {
      if (!unread(r) || !(r.mention || r.kind === 'dm')) continue;
      const text = r.last.enc ? t('New message') : clip(plain(r.last.text), 120);
      if (r.mention) out.push({ kind: 'mention', id: 'mn:' + r.channel, project: r.project || null, at: r.last.at, urgent: true, score: 80,
        title: fill('You were mentioned in {where}', { where: [r.projectName, r.title].filter(Boolean).join(' ') }), detail: `${first(r.last.name)}: ${text}`,
        action: { label: t('Open'), go: () => openRow(r) } });
      else out.push({ kind: 'dm', id: 'dm:' + r.channel, at: r.last.at, urgent: false, score: 75,
        title: fill('{name} wrote to you', { name: first(r.title) || t('Someone') }), detail: text,
        action: { label: t('Reply'), go: () => openRow(r) } });
    }
    // from the hub: tasks due or overdue, votes, blockers
    for (const h of ((d.hub || {}).hero || [])) {
      const pn = projName(h.project);
      if (h.kind === 'task') {
        const overdue = /^Overdue/.test(h.sub || ''), due = /^Due/.test(h.sub || '');
        if (!overdue && !due) continue;
        out.push({ kind: 'task', id: h.id, project: h.project, at: h.at, urgent: false, score: overdue ? 70 : 60, overdue,
          title: h.title, detail: [overdue ? fill('Overdue since {day}', { day: (h.sub || '').split('·')[1] ? h.sub.split('·')[1].trim() : '' }) : fill('Due {day}', { day: (h.sub || '').replace(/^Due\s*/, '').split('·')[0].trim() }), pn].filter(Boolean).join(' · '),
          action: { label: t('Open'), go: () => openProject(h.project, 'tasks', () => window.TribeTasks && window.TribeTasks.open && window.TribeTasks.open(h.task)) } });
      } else if (h.kind === 'vote') out.push({ kind: 'vote', id: h.id, project: h.project, at: h.at, urgent: false, score: 65, title: h.title, detail: [t('A vote is waiting for you'), pn].filter(Boolean).join(' · '),
        action: { label: t('Vote'), go: () => openProject(h.project, 'chat') } });
    }
    // an update that is ready
    const U = window.TribeUpdater, up = U && U.pending ? U.pending() : null;
    if (up && up.ready) out.push({ kind: 'update', id: 'up:' + up.version, at: '', urgent: false, score: 50, title: t('An update is ready'), detail: fill('Version {v}. Your work is saved first.', { v: up.version }),
      action: { label: t('Restart to update'), go: () => U.restartNow && U.restartNow() } });
    out.sort((a, b) => b.score - a.score || ts(b.at) - ts(a.at));
    cacheFacts = out; cacheAt = Date.now();
    return out;
  }
  const urgent = () => facts().filter(f => f.urgent).length;

  // ---------- what changed in a project since you last looked ----------
  const looked = pid => (ls.get(LOOK(), {}) || {})[pid] || '';
  function stampLooked() {
    if (document.body.dataset.view === 'hub' || document.body.classList.contains('global')) return;
    const pid = C.project && C.project(); if (!pid || !C.hasToken()) return;
    const m = ls.get(LOOK(), {}) || {}; const now = new Date().toISOString();
    if (m[pid] && ts(now) - ts(m[pid]) < 20000) return;
    m[pid] = now; ls.set(LOOK(), m); cacheFacts = null;
  }
  new MutationObserver(stampLooked).observe(document.body, { attributes: true, attributeFilter: ['data-view'] });
  setInterval(() => { if (!document.hidden) stampLooked(); }, 30000);
  const VERB = { Edited: '{name} edited {what}', 'New doc': '{name} added {what}', Done: '{name} finished {what}', Approved: '{name} approved {what}', Proposed: '{name} proposed {what}' };
  function changes(pid) {
    const d = load(), since = looked(pid), me = meId(), bits = [];
    const pulse = PJ() && PJ().pulses ? (PJ().pulses() || {})[pid] || 0 : 0;
    const rowsNew = (d.rows || []).filter(r => r.project === pid && unread(r)).length;
    const n = Math.max(pulse, rowsNew);
    if (n) bits.push(fill(n === 1 ? '{n} new message' : '{n} new messages', { n }));
    const f = ((d.hub || {}).feed || []).find(x => x.project === pid && x.by !== me && x.byName && x.kind !== 'join' && x.kind !== 'chat' && (!since || ts(x.at) > ts(since)));
    if (f) bits.push(VERB[f.sub] ? fill(VERB[f.sub], { name: first(f.byName), what: clip(f.title, 32) }) : `${first(f.byName)}: ${clip(f.title, 40)}`);
    return bits.join(' · ');
  }
  function recency(pid) {
    const d = load(), p = ((d.hub || {}).projects || []).find(x => x.id === pid) || {};
    const row = (d.rows || []).filter(r => r.project === pid).map(r => ts(r.last && r.last.at));
    return Math.max(ts(p.last), ts(looked(pid)), ...row, 0);
  }
  function away(since) {
    const d = load(), me = meId(), s = ts(since); if (!s) return null;
    const feed = ((d.hub || {}).feed || []).filter(x => ts(x.at) > s && x.by !== me && x.kind !== 'join');
    const names = [...new Set(feed.map(x => first(x.byName)).filter(n => n && n !== 'Plan' && n !== 'TribeCode'))].slice(0, 3);
    const messages = (d.rows || []).filter(r => unread(r) && ts(r.last.at) > s).length;
    return { changes: feed.length, projects: new Set(feed.map(x => x.project)).size, messages, names };
  }

  // ---------- live ----------
  let rt; const soon = (ms = 800) => { clearTimeout(rt); rt = setTimeout(() => refresh(true), ms); };
  C.on('approval', () => soon(300));
  C.on('chat', () => soon(1200));
  C.on('hello', () => { D = null; soon(400); });
  C.on('status', () => { if (C.connected()) soon(600); else { load(); D.offline = true; emit(); } });
  C.on('ws', m => { if (!m) return; if (m.type === 'hub' || m.type === 'friend-invite' || m.type === 'notification' || (m.type === 'event' && m.event && m.event.kind === 'meeting')) soon(m.type === 'event' ? 200 : 600); });
  setInterval(() => { if (!document.hidden) { cacheFacts = null; emit(); } }, 30000);   // a meeting comes closer: re-rank
  setInterval(() => { if (!document.hidden && C.connected()) refresh(); }, 90000);

  window.TribeDigest = { facts, top: () => facts()[0] || null, urgent, refresh, data: load, on: fn => { subs.add(fn); return () => subs.delete(fn); }, looked, changes, recency, unread, away, approve };
})();

// p15: your dashboard (the personal Home, #/hub), one calm page in order of what needs you:
//   · "Right now" (the one hero): the 1-3 things that need you most, each with its one action (TribeDigest.facts():
//     approvals, a meeting starting, @mentions and DMs, tasks due or overdue, a friend's invite, an update ready).
//     Nothing waiting: "You're all caught up" and one gentle suggestion.
//   · "While you were away": one line, what changed since your last visit on this device.
//   · Today: meetings and calendar events today and tomorrow (Join / Going · Maybe · Can't), tasks due.
//   · (homehub.js) Messages, then Your projects, most recently active first, each with what changed.
//   · Your AI helpers: working on X / waiting for your OK / resting. · Friends: online now, Message / Call.
// The flame at the top (#rail-logo on desktop, the rack's first button on phones) always opens it: "Your dashboard" on
// hover, a badge when something is urgent, and a one-time coach mark per device. Works with no AI; offline it shows
// what this device saw last.
// Public: window.TribeDashboard = { mount(el), mountMore(el), paint(), coach(force), badge() }
(function () {
  'use strict';
  const C = window.TribeClient; if (!C) return;
  const $ = s => document.querySelector(s);
  const G = () => window.TribeDigest, PJ = () => window.TribeProjects, App = () => window.TribeApp;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = (n, sz = 16) => (window.TribeIcons ? window.TribeIcons.svg(n, sz) : '');
  const t = s => (window.TribeI18n && window.TribeI18n.t ? window.TribeI18n.t(s, s) : s);
  const fill = (s, o) => t(s).replace(/\{(\w+)\}/g, (_, k) => (o[k] == null ? '' : String(o[k])));
  const phone = () => matchMedia('(max-width: 820px)').matches;
  const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  const meId = () => ((C.state() || {}).me || {}).id || '';
  const first = n => String(n || '').trim().split(/\s+/)[0];
  const MIN = 60000, DAY = 864e5;
  const ICON = { approval: 'shield', meeting: 'calendar', invite: 'users', mention: 'chat', dm: 'chat', task: 'checklist', vote: 'vote', update: 'download' };
  const KIND = { approval: 'Needs your OK', meeting: 'Meeting', invite: 'Invite', mention: '@mention', dm: 'Message', task: 'Task', vote: 'Vote', update: 'Update' };

  let root = null, more = null, open = false, cal = { at: 0, items: [], across: null };

  // ---------- Right now ----------
  function nowHtml() {
    const facts = G() ? G().facts() : [], top = facts.slice(0, 3), d = G() ? G().data() : {};
    const off = d.offline && d.at;
    const head = top.length ? (facts.length === 1 ? t('One thing needs you') : fill('{n} things need you', { n: facts.length })) : t('You’re all caught up');
    const item = (f, i) => `<li class="dn-item k-${esc(f.kind)}${f.urgent ? ' urgent' : ''}" data-dn="${i}">
        <span class="dn-ic" aria-hidden="true">${ic(ICON[f.kind] || 'bell', 18)}</span>
        <span class="dn-tx"><span class="dn-k">${esc(t(KIND[f.kind] || ''))}</span><b>${esc(f.title)}</b>${f.detail ? `<small>${esc(f.detail)}</small>` : ''}</span>
        <span class="dn-acts">${f.alt ? `<button type="button" class="btn sm" data-dn-alt="${i}">${esc(f.alt.label)}</button>` : ''}<button type="button" class="btn sm primary" data-dn-go="${i}">${esc(f.action.label)}</button></span></li>`;
    const sug = suggestion();
    const note = !!(window.TribeHub && window.TribeHub.startNote);
    const body = top.length ? `<ul class="dn-list">${top.map(item).join('')}</ul>${facts.length > 3 ? `<button type="button" class="linkish dn-more" id="dn-more">${ic('inbox', 13)}${esc(fill('{n} more waiting · open your inbox', { n: facts.length - 3 }))}</button>` : ''}`
      : `<div class="dn-calm">${sug ? `<p>${esc(sug.text)}</p>` : `<p>${esc(t('Nothing is waiting for you. New approvals, messages and meetings show up here first.'))}</p>`}<span class="dn-calm-acts">${note ? `<button type="button" class="btn sm" id="dn-note">${ic('notes', 13)}${esc(t('Start a note'))}</button>` : ''}${sug ? `<button type="button" class="btn sm primary" id="dn-sug">${esc(sug.label)}</button>` : ''}</span></div>`;
    return `<section class="hero-card dash-now${top.length ? '' : ' calm'}" id="dash-now" aria-labelledby="dash-now-t">
      <div class="dn-head"><span class="eyebrow">${esc(t('Right now'))}</span>${off ? `<span class="dn-off">${esc(t('Saved on this device'))}</span>` : ''}</div>
      <h2 id="dash-now-t">${esc(head)}</h2>${body}</section>`;
  }
  function suggestion() {
    // feat/betajoin: no AI helper of your own yet: the next step is to bring one (guests and spectators can't)
    const me = (C.state() || {}).me || {};
    if (window.TribeInviteAgent && me.id && me.role !== 'spectator' && !me.guest && !me.guestUntil && !(C.state().members || []).some(m => m.role === 'agent' && m.owner === me.id))
      return { text: t('Bring your AI: Claude, ChatGPT, Cursor and more join next to you.'), label: t('Bring your AI'), go: () => window.TribeInviteAgent.open() };
    const H = window.TribeHub, l = H && H.last ? H.last() : null;
    const pj = (PJ() && PJ().list()) || [];
    const lp = l && pj.find(p => p.id === l.project);
    if (lp) return { text: fill('Pick up where you left off: {name} · {where}.', { name: lp.name, where: t(l.label || '') }), label: t('Resume'), go: () => H.resume && H.resume() };
    if (pj[0]) return { text: fill('A good moment to make something in {name}.', { name: pj[0].name }), label: t('Open'), go: () => PJ().switchTo(pj[0].id, 'home') };
    return null;
  }
  // ---------- While you were away ----------
  const VKEY = () => `tribecode.dashVisit:${C.base()}:${meId()}`;
  let since = null;   // the visit before this one (this session)
  function awayHtml() {
    if (!G() || !since) return '';
    const a = G().away(since); if (!a || (!a.changes && !a.messages)) return '';
    const bits = [];
    if (a.changes) bits.push(a.projects > 1 ? fill('{n} changes in {p} projects', { n: a.changes, p: a.projects }) : a.changes === 1 ? t('1 change') : fill('{n} changes', { n: a.changes }));
    if (a.messages) bits.push(a.messages === 1 ? t('1 new message') : fill('{n} new messages', { n: a.messages }));
    if (a.names.length) bits.push(fill('{names} were busy', { names: a.names.join(', ') }));
    return `<p class="dash-away" id="dash-away">${ic('clock', 14)}<span><b>${esc(t('While you were away'))}</b> · ${esc(bits.join(' · '))}</span></p>`;
  }

  // ---------- Today ----------
  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dayWord = ms => { const d = new Date(ms), now = new Date(); if (ymd(d) === ymd(now)) return t('Today'); const tm = new Date(now.getTime() + DAY); if (ymd(d) === ymd(tm)) return t('Tomorrow'); return d.toLocaleDateString([], { weekday: 'short' }); };
  const hm = ms => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  async function loadCal() {
    if (!C.connected() || Date.now() - cal.at < 30000) return;
    cal.at = Date.now();
    try { const r = await C.api('/calendar/upcoming?n=10'); cal.items = r.items || []; paint(); } catch {}
    try { const r = await C.api('/meetings/across'); cal.across = Array.isArray(r.items) ? r.items : null; paint(); } catch { cal.across = null; }   // p16: every project you can see
  }
  // p16: a meeting or event from another project: its row names the project and opens it there
  const pjName = it => it.projectName || (((PJ() && PJ().list()) || []).find(p => p.id === it.project) || {}).name || '';
  function otherRow(it, now) {
    const s = Date.parse(it.start), e = Date.parse(it.end), live = s <= now && e > now, mt = it.kind === 'meeting';
    return { at: s, html: `<li class="dl-row k-${mt ? 'meeting' : 'event'} dl-other" data-dl-pj="${esc(it.project)}" data-dl-id="${esc(it.id)}" data-dl-kind="${mt ? 'meeting' : 'event'}"><span class="dl-when"><b>${esc(live ? t('Now') : it.allDay ? t('All day') : hm(s))}</b><small>${esc(dayWord(s))}</small></span>
      <button type="button" class="dl-tx" data-dl-go="1"><b>${esc(it.title)}</b><small>${esc(mt ? t('Meeting') : t('Calendar'))}${mt ? ` · ${Math.round((e - s) / MIN)} min` : ''} · ${esc(pjName(it))}</small></button><span class="dl-acts"><button type="button" class="btn sm" data-dl-go="1">${esc(t('Open'))}</button></span></li>` };
  }
  function todayRows() {
    const now = Date.now(), end = new Date(); end.setHours(0, 0, 0, 0); const cut = end.getTime() + 2 * DAY;
    const out = [], me = meId(), M = window.TribeMeetings, seen = new Set();
    if (M && M.all) for (const ev of M.all()) {
      if (ev.cancelled || (ev.rsvp || {})[me] === 'no' || (ev.dm || ev.scope === 'people') && !(ev.attendees || []).includes(me)) continue;
      const o = M.nextOcc(ev, now); if (o.end <= now || o.start >= cut) continue;
      const st = M.stateOf(ev, now), mins = (o.start - now) / MIN, mine = (ev.rsvp || {})[me];
      seen.add(ev.title + '|' + new Date(o.start).toISOString().slice(0, 16)); seen.add('id:' + ev.id);
      const act = st === 'live' || mins <= 10 ? `<button type="button" class="btn sm primary" data-mt-join="${esc(ev.id)}">${ic('phone', 13)}${esc(t('Join'))}</button>`
        : `<span class="dl-rsvp" role="group" aria-label="${esc(t('Are you going?'))}">${[['yes', 'Going'], ['maybe', 'Maybe'], ['no', "Can't"]].map(([a, l]) => `<button type="button" class="mtg-rb${mine === a ? ' on' : ''}" data-mt-rsvp="${a}" aria-pressed="${mine === a}">${esc(t(l))}</button>`).join('')}</span>`;
      out.push({ at: o.start, html: `<li class="dl-row k-meeting" data-meeting="${esc(ev.id)}"><span class="dl-when"><b>${esc(st === 'live' ? t('Now') : hm(o.start))}</b><small>${esc(dayWord(o.start))}</small></span>
        <button type="button" class="dl-tx" data-mt-open="${esc(ev.id)}"><b>${esc(ev.title)}</b><small>${esc(t('Meeting'))} · ${Math.round((o.end - o.start) / MIN)} min</small></button><span class="dl-acts">${act}</span></li>` });
    }
    if (cal.across) for (const it of cal.across) {   // p16: the other projects' meetings and events (this one's are above / below)
      const k = it.title + '|' + new Date(Date.parse(it.start)).toISOString().slice(0, 16);
      if (it.project === C.project() || seen.has('id:' + it.id) || seen.has(k) || Date.parse(it.end) <= now || !(Date.parse(it.start) < cut)) continue;
      seen.add(k); out.push(otherRow(it, now));
    }
    for (const it of cal.items) {
      if (it.kind !== 'event' || it.meeting) continue;   // meetings come from meetings.js (with your answer)
      const s = Date.parse(it.start); if (!(s < cut) || Date.parse(it.end) <= now) continue;
      if (seen.has(it.title + '|' + new Date(s).toISOString().slice(0, 16))) continue;
      out.push({ at: s, html: `<li class="dl-row k-event"><span class="dl-when"><b>${esc(hm(s))}</b><small>${esc(dayWord(s))}</small></span>
        <button type="button" class="dl-tx" data-dl-cal="${esc(it.start)}"><b>${esc(it.title)}</b><small>${esc(t('Calendar'))}</small></button><span class="dl-acts"></span></li>` });
    }
    const tasks = G() ? G().facts().filter(f => f.kind === 'task') : [];
    tasks.forEach((f, i) => out.push({ at: f.overdue ? 0 : cut - 1, html: `<li class="dl-row k-task${f.overdue ? ' overdue' : ''}"><span class="dl-when"><b>${esc(f.overdue ? t('Late') : t('Due'))}</b><small>${esc(t('Task'))}</small></span>
        <button type="button" class="dl-tx" data-dl-task="${i}"><b>${esc(f.title)}</b><small>${esc(f.detail)}</small></button><span class="dl-acts"><button type="button" class="btn sm" data-dl-task="${i}">${esc(t('Open'))}</button></span></li>` }));
    return { rows: out.sort((a, b) => a.at - b.at), tasks };
  }
  function todayHtml() {
    const { rows } = todayRows();
    const next = window.TribeMeetings && !rows.some(r => /k-meeting/.test(r.html)) ? window.TribeMeetings.nextLine() : '';
    if (!rows.length && !(next && /mtg-next-t/.test(next))) return '';
    return `<section class="sec hub-sec dash-today" id="dash-today" aria-labelledby="dash-today-t"><div class="sec-head"><span class="eyebrow">${esc(t('Today'))}</span><h2 id="dash-today-t">${esc(t('Today and tomorrow'))}</h2></div>
      ${rows.length ? `<ul class="dash-list">${rows.map(r => r.html).join('')}</ul>` : ''}${next && /mtg-next-t/.test(next) ? next : ''}</section>`;
  }

  // ---------- Your AI helpers ----------
  function aiHtml() {
    const d = G() ? G().data() : {}, fleet = ((d.hub || {}).fleet || []); if (!fleet.length) return '';
    const waits = id => (d.approvals || []).filter(a => a.by === id);
    const row = a => {
      const w = waits(a.id);
      const [k, line] = w.length ? ['wait', fill('Waiting for your OK: {what}', { what: w[0].title })] : a.online && a.doing ? ['work', fill('Working on {what}', { what: a.doing })] : a.online ? ['work', t('Working')] : ['rest', t('Resting')];
      return `<li class="da-row k-${k}"><button type="button" class="da-open" data-da="${esc(a.id)}"><span class="da-av" aria-hidden="true">${ic('sparkle', 15)}</span><span class="da-tx"><b>${esc(a.name)}</b><small>${esc(line)}${a.projectName ? ` · ${esc(a.projectName)}` : ''}</small></span><span class="da-st">${esc(k === 'wait' ? t('Needs you') : k === 'work' ? t('Working') : t('Resting'))}</span></button></li>`;
    };
    return `<section class="sec hub-sec dash-ai" id="dash-ai" aria-labelledby="dash-ai-t"><div class="sec-head"><span class="eyebrow">${esc(t('Your AI helpers'))}</span><h2 id="dash-ai-t">${esc(t('What they are doing'))}</h2></div>
      <ul class="dash-list">${fleet.slice(0, 6).map(row).join('')}</ul></section>`;
  }
  // ---------- Friends ----------
  function friendsHtml() {
    const me = meId(), live = (C.state().members || []).filter(m => m.role !== 'agent' && m.role !== 'spectator' && m.id !== me && m.online);
    const d = G() ? G().data() : {}, people = live.length ? live : ((d.hub || {}).people || []).filter(p => p.online && !d.offline);
    if (!people.length) return '';
    const where = p => { const pr = ((PJ() && PJ().list()) || []).find(x => x.id === (p.project || p.where)); return pr ? fill('In {where}', { where: pr.name }) : t('Online now'); };
    return `<section class="sec hub-sec dash-friends" id="dash-friends" aria-labelledby="dash-fr-t"><div class="sec-head"><span class="eyebrow">${esc(t('Friends'))}</span><h2 id="dash-fr-t">${esc(t('Online now'))}</h2></div>
      <ul class="dash-list dash-fr">${people.slice(0, 8).map(p => `<li class="df-row"><span class="df-av" style="background:${esc(p.color || 'var(--peer)')}">${esc(([...String(p.name || '?')][0] || '?').toUpperCase())}<i class="df-on" aria-hidden="true"></i></span>
        <span class="df-tx"><b>${esc(p.name)}</b><small>${esc(where(p))}</small></span>
        <span class="df-acts"><button type="button" class="btn sm" data-df-msg="${esc(p.id)}">${ic('chat', 13)}${esc(t('Message'))}</button><button type="button" class="btn sm" data-df-call="${esc(p.id)}" aria-label="${esc(fill('Call {name}', { name: first(p.name) }))}">${ic('phone', 13)}<span class="df-cl">${esc(t('Call'))}</span></button></span></li>`).join('')}</ul></section>`;
  }

  // ---------- paint + wire ----------
  function paint() {
    if (root && root.isConnected) {
      const html = nowHtml() + awayHtml() + todayHtml();
      if (root.__h !== html) { root.__h = html; root.innerHTML = html; wire(root); }
    }
    if (more && more.isConnected) {
      const html = aiHtml() + friendsHtml();
      if (more.__h !== html) { more.__h = html; more.innerHTML = html; wire(more); }
    }
    badge();
  }
  function wire(el) {
    const facts = G() ? G().facts() : [];
    const run = async (b, f) => { if (!f) return; b.disabled = true; try { await f.go(); } finally { if (b.isConnected) b.disabled = false; } G() && G().refresh(true); };
    el.querySelectorAll('[data-dn-go]').forEach(b => b.onclick = () => run(b, (facts[+b.dataset.dnGo] || {}).action));
    el.querySelectorAll('[data-dn-alt]').forEach(b => b.onclick = () => run(b, (facts[+b.dataset.dnAlt] || {}).alt));
    const m = el.querySelector('#dn-more'); if (m) m.onclick = () => window.TribeNotify && window.TribeNotify.openInbox();
    const nb = el.querySelector('#dn-note'); if (nb) nb.onclick = () => window.TribeHub.startNote();
    const s = el.querySelector('#dn-sug'); if (s) s.onclick = () => { const x = suggestion(); if (x) x.go(); };
    const tasks = facts.filter(f => f.kind === 'task');
    el.querySelectorAll('[data-dl-task]').forEach(b => b.onclick = () => { const f = tasks[+b.dataset.dlTask]; if (f) f.action.go(); });
    el.querySelectorAll('[data-dl-cal]').forEach(b => b.onclick = () => App() && App().show('calendar'));
    el.querySelectorAll('.dl-other [data-dl-go]').forEach(b => b.onclick = async () => {   // p16: open it in its own project
      const row = b.closest('.dl-other'), pid = row.dataset.dlPj, id = row.dataset.dlId, mt = row.dataset.dlKind === 'meeting';
      try { if (PJ() && PJ().switchTo && pid !== C.project()) await PJ().switchTo(pid, mt ? undefined : 'calendar'); } catch {}
      if (mt && window.TribeMeetings) { try { await window.TribeMeetings.load(); } catch {} window.TribeMeetings.openId(id); }
      else if (!mt && App()) App().show('calendar');
    });
    el.querySelectorAll('[data-da]').forEach(b => b.onclick = () => (window.TribePeople && window.TribePeople.open ? window.TribePeople.open(b.dataset.da) : window.TribeAgentsHub && window.TribeAgentsHub.open({ global: true })));
    el.querySelectorAll('[data-df-msg]').forEach(b => b.onclick = () => window.TribeDM && window.TribeDM.open(b.dataset.dfMsg));
    el.querySelectorAll('[data-df-call]').forEach(b => b.onclick = () => window.TribeCall && window.TribeCall.callPerson(b.dataset.dfCall));
  }
  function mount(el) {
    root = el; open = true;
    if (since === null) { since = ls.get(VKEY(), '') || ''; }
    root.__h = ''; paint();
    if (G()) G().refresh(); loadCal();
  }
  function mountMore(el) { more = el; more.__h = ''; paint(); }
  // leaving the dashboard: this visit becomes "your last visit" for next time
  new MutationObserver(() => {
    const at = document.body.dataset.view === 'hub';
    if (open && !at) { open = false; ls.set(VKEY(), new Date().toISOString()); since = null; }
  }).observe(document.body, { attributes: true, attributeFilter: ['data-view'] });
  addEventListener('pagehide', () => { if (open) ls.set(VKEY(), new Date().toISOString()); });

  // ---------- the flame: "Your dashboard", its badge, the phone rack ----------
  function dressFlame() {
    const fl = $('#rail-logo');
    if (fl && !fl.dataset.dash) {
      fl.dataset.dash = '1';
      fl.insertAdjacentHTML('beforeend', '<span class="dash-bd" hidden></span>');
      // "Your dashboard" beside the flame on hover or keyboard focus (on <body>, so no rail or title bar clips it)
      const tip = document.createElement('span'); tip.className = 'dash-tip'; tip.id = 'dash-tip'; tip.setAttribute('aria-hidden', 'true');
      document.body.appendChild(tip);
      const show = () => {
        if (fl.hasAttribute('data-off-tip') || phone()) return;
        tip.innerHTML = `${ic('flame', 12)}<span>${esc(t('Your dashboard'))}</span>`;
        const r = fl.getBoundingClientRect(); tip.style.left = Math.round(r.right + 8) + 'px'; tip.style.top = Math.round(r.top + r.height / 2) + 'px'; tip.classList.add('on');
      };
      const hide = () => tip.classList.remove('on');
      fl.addEventListener('mouseenter', show); fl.addEventListener('mouseleave', hide);
      fl.addEventListener('focus', () => { if (fl.matches(':focus-visible')) show(); }); fl.addEventListener('blur', hide); fl.addEventListener('click', hide);
    }
    if (fl) {
      const lab = t('Your dashboard');
      if (!fl.hasAttribute('data-off-tip') && fl.title) fl.removeAttribute('title');   // the label beside the flame says it (no second, native tooltip)
      fl.setAttribute('aria-label', lab);
    }
    const rb = $('#tabbar [data-m2nav="hub"]');   // phones: the rack's first button is the flame
    if (rb && !rb.dataset.dash) {
      rb.dataset.dash = '1'; rb.classList.add('dash-rack');
      const svg = rb.querySelector('svg'); if (svg) svg.outerHTML = '<img class="dash-rack-mark" src="assets/icon.svg" alt="" width="24" height="24">';
      if (!rb.querySelector('.dash-bd')) rb.insertAdjacentHTML('beforeend', '<span class="dash-bd" hidden></span>');
    }
    if (rb) { const lab = t('Your dashboard'); rb.setAttribute('aria-label', lab); rb.title = lab; const lb = rb.querySelector('.lb'); if (lb && lb.textContent !== t('Home')) lb.textContent = t('Home'); }   // board nav pass: one Home (the project's page is Overview)
  }
  function badge() {
    dressFlame();
    const n = G() ? G().urgent() : 0;
    document.querySelectorAll('#rail-logo .dash-bd, #tabbar .dash-rack .dash-bd').forEach(b => {
      b.hidden = !n; b.textContent = n > 9 ? '9+' : String(n || '');
      b.setAttribute('aria-label', n ? fill(n === 1 ? '{n} thing needs you now' : '{n} things need you now', { n }) : '');
    });
    const fl = $('#rail-logo'); if (fl) fl.classList.toggle('dash-has', !!n);
  }

  // ---------- the one-time coach mark ----------
  const CKEY = 'tribecode.dashCoach.v1';
  let coachEl = null, coachT = 0;
  function anchor() {
    const rb = $('#tabbar [data-m2nav="hub"]'), fl = $('#rail-logo');
    const vis = e => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
    return phone() ? (vis(rb) ? rb : null) : (vis(fl) ? fl : null);
  }
  function blocked() {
    if (window.TribeIntro && window.TribeIntro.isOpen && window.TribeIntro.isOpen()) return true;
    if (window.TribeFlintTour && window.TribeFlintTour.isOpen && window.TribeFlintTour.isOpen()) return true;
    if (document.querySelector('.si-wrap:not(.hidden), .modal:not(.hidden), #m2-sheet.open, .m2-sheet.open')) return true;
    return false;
  }
  function coach(force) {
    if (coachEl || (!force && ls.get(CKEY, false))) return false;
    if (!force && /[?&]skipIntro=1/.test(location.search) && !ls.get('tribecode.coach.allow', false)) return false;   // tests and demos opt in
    if (!C.hasToken() || document.body.dataset.view === 'hub' || !((PJ() && PJ().list()) || []).length) return false;
    const a = anchor(); if (!a || blocked()) return false;
    ls.set(CKEY, true);
    const ph = phone();
    coachEl = document.createElement('div'); coachEl.className = 'dash-coach' + (ph ? ' up' : ''); coachEl.id = 'dash-coach'; coachEl.setAttribute('role', 'status');
    coachEl.innerHTML = `<span class="dc-ic" aria-hidden="true">${ic('flame', 16)}</span><span class="dc-t">${esc(ph ? t('Tap the flame anytime to come back to your dashboard') : t('Click the flame anytime to come back to your dashboard'))}</span><button type="button" class="btn sm" id="dash-coach-ok">${esc(t('Got it'))}</button>`;
    document.body.appendChild(coachEl);
    const r = a.getBoundingClientRect(), w = Math.min(320, innerWidth - 24);
    coachEl.style.width = w + 'px';
    if (ph) { coachEl.style.left = Math.max(12, Math.min(innerWidth - w - 12, r.left)) + 'px'; coachEl.style.bottom = (innerHeight - r.top + 10) + 'px'; coachEl.style.setProperty('--dc-x', Math.max(14, r.left + r.width / 2 - Math.max(12, Math.min(innerWidth - w - 12, r.left))) + 'px'); }
    else { coachEl.style.left = Math.max(12, r.left) + 'px'; coachEl.style.top = (r.bottom + 10) + 'px'; coachEl.style.setProperty('--dc-x', Math.max(14, r.left + r.width / 2 - Math.max(12, r.left)) + 'px'); }
    coachEl.querySelector('#dash-coach-ok').onclick = closeCoach;
    coachT = setTimeout(closeCoach, 15000);
    return true;
  }
  function closeCoach() { clearTimeout(coachT); if (coachEl) { coachEl.remove(); coachEl = null; } }
  document.addEventListener('click', e => { if (coachEl && e.target.closest && e.target.closest('#rail-logo, #tabbar [data-m2nav="hub"]')) closeCoach(); }, true);
  let ct = 0;
  const tryCoach = () => { clearTimeout(ct); if (ls.get(CKEY, false)) return; ct = setTimeout(() => { if (!coach()) setTimeout(() => { if (!ls.get(CKEY, false)) coach(); }, 4000); }, 2500); };
  new MutationObserver(() => { if (document.body.dataset.view && document.body.dataset.view !== 'hub') tryCoach(); else closeCoach(); }).observe(document.body, { attributes: true, attributeFilter: ['data-view'] });

  // ---------- live ----------
  const hook = () => { if (!G()) return setTimeout(hook, 200); G().on(paint); paint(); };
  hook();
  C.on('hello', () => { cal.at = 0; setTimeout(() => { if (G()) G().refresh(true); }, 300); });
  C.on('ws', m => { if (m && (m.type === 'event' || m.type === 'event-removed')) { cal.at = 0; if (root && root.isConnected) loadCal(); } if (m && m.type === 'presence') { clearTimeout(hook.p); hook.p = setTimeout(paint, 400); } });
  C.on('presence', () => { clearTimeout(hook.p); hook.p = setTimeout(paint, 400); });
  addEventListener('tribe-projects-loaded', () => setTimeout(paint, 100));
  setInterval(() => { if (!document.hidden) paint(); }, 20000);
  dressFlame();

  window.TribeDashboard = { mount, mountMore, paint, coach, badge, closeCoach };
})();

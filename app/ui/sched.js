// p16: Send later, Remind me and slash commands in the composer (server/sched.js).
//   Send later   long-press (phones) or right-click the send arrow, or "+" › Send later: in 1 hour, tomorrow 9:00,
//                Monday 9:00, or a day and time of your own (your time zone). The tribe sends it at that time even if
//                you are offline. A private DM is locked on this device first; the tribe only keeps the locked copy.
//                "2 scheduled" above the box lists them: change, send now or cancel.
//   Remind me    message ⋯ › Remind me about this; or "/remind me to call Jay at 5pm", "/remind @Maya to send the tiles
//                tomorrow". At the time: an inbox item and a push (your notification settings apply) that opens it.
//   Slash        "/" at the start of the box lists the commands (arrows, Enter, Tab, Esc). Unknown: "send as text?".
// Public: window.TribeSched = { sendLater(anchor), remindMsg(m, ch, anchor), menuItems(m), menuAct(act, m, ch, anchor),
//                               plusItem(), openMsg(ch, id), parseWhen(s, now), parseTask(s, now), setStatus(o), reload() }
(function () {
  'use strict';
  const C = window.TribeClient; if (!C) return;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const T = (s, v) => (window.TribeI18n && window.TribeI18n.t ? window.TribeI18n.t(s, v) : String(s).replace(/\{(\w+)\}/g, (_, k) => (v && v[k] != null ? v[k] : '')));
  const ico = (n, s = 16) => (window.TribeIcons ? window.TribeIcons.svg(n, s, 'sch-i') : '');
  const toast = (m, k) => window.TribeApp && window.TribeApp.toast(m, k);
  const phone = () => matchMedia('(max-width: 820px)').matches;
  const me = () => (C.state() || {}).me || {};
  const members = () => (C.state() || {}).members || [];
  const input = () => $('#chat-input');
  const cur = () => { const D = window.TribeDM, v = D && D.current && D.current(); return !v || v === 'general' ? 'general' : v; };
  const DOW = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } };

  // ---------- times ----------
  const at = (d, h, m = 0) => { const x = new Date(d); x.setHours(h, m, 0, 0); return x; };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  function nextDow(now, want) { let n = (want - now.getDay() + 7) % 7; if (n === 0) n = 7; return addDays(now, n); }
  const clock = d => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  function dayWord(d, now = new Date()) {
    const a = at(now, 0), b = at(d, 0), n = Math.round((b - a) / 86_400_000);
    if (n === 0) return T('Today'); if (n === 1) return T('Tomorrow');
    if (n > 1 && n < 7) return d.toLocaleDateString([], { weekday: 'long' });
    return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  }
  const label = (d, now) => `${dayWord(d, now)} · ${clock(d)}`;
  const sendPicks = now => [
    { rel: true, k: 'h1', t: T('In 1 hour'), d: new Date(now.getTime() + 3600_000) },
    { k: 'tom', t: T('Tomorrow 9:00'), d: at(addDays(now, 1), 9) },
    { k: 'mon', t: T('Monday 9:00'), d: at(nextDow(now, 1), 9) },
  ];
  const remindPicks = now => [
    { rel: true, k: 'm20', t: T('In 20 minutes'), d: new Date(now.getTime() + 20 * 60_000) },
    { rel: true, k: 'h1', t: T('In 1 hour'), d: new Date(now.getTime() + 3600_000) },
    { rel: true, k: 'h3', t: T('In 3 hours'), d: new Date(now.getTime() + 3 * 3600_000) },
    { k: 'tom', t: T('Tomorrow 9:00'), d: at(addDays(now, 1), 9) },
  ];

  // "in 20 min", "at 5pm", "tomorrow", "friday 9am", "17:30", "noon", "2026-12-01" -> { at: Date, day: bool, text: what is left }
  function parseWhen(input, now = new Date()) {
    let s = ' ' + String(input || '') + ' ', day = null, time = null, rel = null;
    const take = (re, fn) => { const m = s.match(re); if (!m) return false; fn(m); s = s.replace(m[0], ' '); return true; };
    take(/\s(?:in\s+)(\d+|an?|half an?)\s*(m|mins?|minutes?|h|hrs?|hours?|d|days?)\b/i, m => {
      const n = /^half/i.test(m[1]) ? 0.5 : /^an?$/i.test(m[1]) ? 1 : +m[1], u = m[2][0].toLowerCase();
      rel = n * (u === 'm' ? 60_000 : u === 'h' ? 3600_000 : 86_400_000);
    });
    take(/\s(?:at\s+)?(\d{1,2})(?::([0-5]\d))?\s*(am|pm|a\.m\.|p\.m\.)(?=\s|[.,!?])/i, m => { let h = +m[1] % 12; if (/^p/i.test(m[3])) h += 12; time = [h, +(m[2] || 0)]; })
      || take(/\s(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)(?=\s|[.,!?])/, m => { time = [+m[1], +m[2]]; })
      || take(/\s(?:at\s+)?(noon|midday|midnight)\b/i, m => { time = /night/i.test(m[1]) ? [0, 0] : [12, 0]; });
    take(/\s(?:on\s+)?(today|tonight|tomorrow|tmrw|tmr)\b/i, m => { const k = m[1].toLowerCase(); day = addDays(at(now, 0), k.startsWith('to') && k !== 'tomorrow' ? 0 : 1); if (k === 'tonight' && !time) time = [19, 0]; })
      || take(/\s(?:on\s+)?(next\s+)?(mon|tue|tues|wed|weds|thu|thur|thurs|fri|sat|sun)(?:day|nesday|rsday|urday|sday)?\b/i, m => {
        const want = DOW.indexOf(m[2].slice(0, 3).toLowerCase()); let n = (want - now.getDay() + 7) % 7; if (n === 0 || m[1]) n = n || 7; day = addDays(at(now, 0), n);
      })
      || take(/\s(?:on\s+)?(\d{4})-(\d{2})-(\d{2})\b/, m => { day = new Date(+m[1], +m[2] - 1, +m[3]); });
    const text = s.replace(/\s(at|on|by)\s*$/i, ' ').replace(/\s+/g, ' ').trim();
    if (rel != null) return { at: new Date(now.getTime() + rel), day: false, text };
    if (!day && !time) return null;
    let d = at(day || now, ...(time || [9, 0]));
    if (!day && d <= now) d = addDays(d, 1);   // "5pm" after 5pm: tomorrow
    return { at: d, day: !!day && !time, text };
  }
  // "@Maya" -> the member (first name, full name without spaces, or the start of a name)
  function personOf(tok) {
    const l = String(tok || '').replace(/^@/, '').toLowerCase(); if (!l) return null;
    const ms = members().filter(m => m.role !== 'spectator');
    return ms.find(m => m.name.toLowerCase().replace(/\s+/g, '') === l) || ms.find(m => m.name.toLowerCase().split(/\s+/)[0] === l) || ms.find(m => m.name.toLowerCase().startsWith(l)) || null;
  }
  // "/task Draw tiles @Maya friday" -> { title, assignee, due }
  function parseTask(rest, now = new Date()) {
    let s = ' ' + String(rest || '') + ' ', assignee = null;
    const mm = s.match(/\s@([\p{L}\p{N}_.-]+)/u);
    if (mm) { const p = personOf(mm[1]); if (p) { assignee = p.id; s = s.replace(mm[0], ' '); } }
    const w = parseWhen(s.replace(/\sdue\s/i, ' '), now);
    const title = (w ? w.text : s).replace(/\s+/g, ' ').trim();
    return { title: title ? title[0].toUpperCase() + title.slice(1) : '', assignee, due: w ? ymd(w.at) : null };
  }

  // ---------- the picker (send later, remind me) ----------
  let pop = null, scrim = null;
  function closePop() { if (pop) pop.remove(); if (scrim) scrim.remove(); pop = scrim = null; }
  function picker({ eyebrow, title, picks, anchor, go, note }) {
    closePop();
    const now = new Date(), def = new Date(Math.ceil((now.getTime() + 3600_000) / 300_000) * 300_000);
    const local = d => `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    scrim = document.createElement('div'); scrim.className = 'sch-scrim' + (phone() ? ' on' : ''); scrim.onclick = closePop;
    pop = document.createElement('div'); pop.className = 'sch-pop' + (phone() ? ' sheet' : ''); pop.id = 'sch-pop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', title);
    pop.innerHTML = `<div class="sch-eye">${esc(eyebrow)}</div><h3>${esc(title)}</h3>${note ? `<p class="sch-note">${esc(note)}</p>` : ''}
      <div class="sch-picks" role="menu">${picks.map(p => `<button type="button" role="menuitem" class="sch-pick" data-pick="${p.k}"><b>${esc(p.t)}</b><span>${esc(p.rel ? clock(p.d) : p.d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }))}</span></button>`).join('')}
        <button type="button" role="menuitem" class="sch-pick" data-pick="custom"><b>${esc(T('Pick a day and time'))}</b><span>${ico('calendar', 14)}</span></button></div>
      <form class="sch-custom hidden" autocomplete="off"><input type="datetime-local" id="sch-dt" value="${local(def)}" min="${local(now)}" aria-label="${esc(T('Day and time'))}">
        <p class="sch-tz">${esc(T('Your time zone: {zone}', { zone: tz() || 'local' }))}</p>
        <div class="sch-foot"><button type="button" class="btn ghost" data-back>${esc(T('Back'))}</button><button type="submit" class="btn primary" id="sch-go">${esc(T('Schedule'))}</button></div></form>`;
    document.body.append(scrim, pop);
    if (!phone() && anchor) {
      const r = anchor.getBoundingClientRect(), left = r.left + r.width / 2 < innerWidth / 2 ? r.left : r.right - pop.offsetWidth;   // opens toward the middle
      pop.style.left = `${Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, left))}px`;
      pop.style.top = `${Math.max(8, r.top - pop.offsetHeight - 8)}px`;
    }
    const done = d => { closePop(); go(d); };
    pop.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => {
      if (b.dataset.pick === 'custom') { pop.querySelector('.sch-picks').classList.add('hidden'); pop.querySelector('.sch-custom').classList.remove('hidden'); pop.querySelector('#sch-dt').focus(); return; }
      done(picks.find(p => p.k === b.dataset.pick).d);
    });
    pop.querySelector('[data-back]').onclick = () => { pop.querySelector('.sch-custom').classList.add('hidden'); pop.querySelector('.sch-picks').classList.remove('hidden'); };
    pop.querySelector('.sch-custom').onsubmit = e => {
      e.preventDefault(); const v = pop.querySelector('#sch-dt').value, d = v ? new Date(v) : null;
      if (!d || Number.isNaN(d.getTime())) return toast(T('Pick a day and a time'));
      if (d.getTime() < Date.now() - 60_000) return toast(T('That time has passed'));
      done(d);
    };
    pop.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closePop(); } });
    const f = pop.querySelector('.sch-pick'); if (f) f.focus({ preventScroll: true });
  }

  // ---------- send later ----------
  let items = [], reminders = [], nextT = null;
  async function lock(ch, body) {   // a private DM is sealed here; the tribe only ever stores what comes back
    const E = window.TribeE2E;
    if (!E || !String(ch).startsWith('dm-')) return body;
    const out = await E.seal(ch, body);
    return out.enc ? { enc: out.enc } : body;
  }
  function sendLater(anchor) {
    const i = input(), text = i ? i.value.trim() : '';
    if (!text) { toast(T('Write the message first, then pick when it goes.')); if (i) i.focus(); return; }
    if (!C.hasToken()) return toast(T('Join a tribe to schedule messages.'));
    const ch = cur();
    picker({ eyebrow: T('Send later'), title: T('When should it send?'), picks: sendPicks(new Date()), anchor, note: T('It sends at that time, even if you are offline.'),
      go: async d => {
        try {
          const body = await lock(ch, { text });
          await C.api('/sched', { method: 'POST', body: { ch, at: d.toISOString(), tz: tz(), ...body } });
          i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true }));
          toast(T('Scheduled for {when}', { when: label(d) }));
          reload();
        } catch (e) { toast(e.message, 'err'); }
      } });
  }

  // ---------- the "2 scheduled" chip + list ----------
  function dock() {
    let d = $('#sch-dock'); if (d) return d;
    const mount = $('#composer-mount'); if (!mount) return null;
    d = document.createElement('div'); d.id = 'sch-dock'; d.className = 'sch-dock';
    d.innerHTML = '<div id="sch-slash" class="sch-slash hidden" role="listbox"></div><div id="sch-unknown" class="sch-unknown hidden" role="status"></div><div class="sch-chips"><button type="button" id="sch-chip" class="sch-chip hidden"></button></div>';
    mount.insertAdjacentElement('beforebegin', d);
    d.querySelector('#sch-chip').onclick = () => openList();
    return d;
  }
  function drawChip() {
    const d = dock(); if (!d) return;
    const b = d.querySelector('#sch-chip'), n = items.length;
    b.classList.toggle('hidden', !n);
    if (n) { b.innerHTML = `${ico('clock', 13)}<span>${esc(n === 1 ? T('1 scheduled') : T('{n} scheduled', { n }))}</span>`; b.setAttribute('aria-label', T('{n} scheduled messages here', { n })); }
  }
  async function reload() {
    if (!C.hasToken() || !C.connected()) { items = []; drawChip(); return; }
    try { const r = await C.api('/sched?ch=' + encodeURIComponent(cur())); items = r.items || []; reminders = r.reminders || []; } catch { items = []; }
    drawChip();
    if (pop && pop.classList.contains('sch-list')) openList();
    clearTimeout(nextT); const soon = items.map(x => Date.parse(x.at)).filter(t => t > Date.now()).sort((a, b) => a - b)[0];
    if (soon && soon - Date.now() < 86_400_000) nextT = setTimeout(reload, soon - Date.now() + 20_000);   // the chip follows when the tribe sends it
  }
  async function wordsOf(x) {
    if (!x.enc) return x.text;
    const E = window.TribeE2E; if (!E) return null;
    const v = await E.open({ id: 'sched-' + x.id, by: x.by, enc: x.enc }, x.ch).catch(() => null);
    return v && v.s === 'ok' ? v.text : null;
  }
  async function openList() {
    const keep = pop && pop.classList.contains('sch-list');
    if (!keep) closePop();
    if (!items.length) { closePop(); return; }
    if (!pop) {
      scrim = document.createElement('div'); scrim.className = 'sch-scrim' + (phone() ? ' on' : ''); scrim.onclick = closePop;
      pop = document.createElement('div'); pop.className = 'sch-pop sch-list' + (phone() ? ' sheet' : ''); pop.id = 'sch-pop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', T('Scheduled messages'));
      pop.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closePop(); } });
      document.body.append(scrim, pop);
    }
    const words = await Promise.all(items.map(wordsOf));
    pop.innerHTML = `<div class="sch-eye">${esc(T('Scheduled'))}</div><h3>${esc(items.length === 1 ? T('1 message waiting') : T('{n} messages waiting', { n: items.length }))}</h3>
      <ul class="sch-rows">${items.map((x, k) => `<li class="sch-row" data-id="${esc(x.id)}"><div class="sch-when">${ico('clock', 13)}${esc(label(new Date(x.at)))}${x.enc ? `<span class="sch-lock">${ico('lock', 12)}${esc(T('Private'))}</span>` : ''}</div>
        <p class="sch-text">${words[k] != null ? esc(words[k]) : `<i>${esc(T('A private message (this device cannot open it)'))}</i>`}</p>
        <div class="sch-acts"><button type="button" class="btn sm" data-a="edit">${esc(T('Edit'))}</button><button type="button" class="btn sm" data-a="now">${esc(T('Send now'))}</button><button type="button" class="btn sm ghost danger" data-a="cancel">${esc(T('Cancel'))}</button></div></li>`).join('')}</ul>`;
    const a = $('#sch-chip');
    if (!phone() && a) { const r = a.getBoundingClientRect(); pop.style.left = `${Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, r.left))}px`; pop.style.top = `${Math.max(8, r.top - pop.offsetHeight - 8)}px`; }
    pop.querySelectorAll('.sch-row').forEach((row, k) => row.querySelectorAll('[data-a]').forEach(b => b.onclick = () => act(b.dataset.a, items[k], words[k], row)));
    const f = pop.querySelector('[data-a]'); if (f) f.focus({ preventScroll: true });
  }
  async function act(a, x, words, row) {
    try {
      if (a === 'cancel') { await C.api('/sched/' + x.id, { method: 'DELETE' }); toast(T('Cancelled')); return reload(); }
      if (a === 'now') { await C.api(`/sched/${x.id}/now`, { method: 'POST' }); toast(T('Sent')); return reload(); }
      if (a === 'edit') {
        const d = new Date(x.at), local = `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`, canWords = words != null;
        row.innerHTML = `<form class="sch-edit" autocomplete="off">${canWords ? `<textarea rows="2" maxlength="4000" aria-label="${esc(T('Message'))}">${esc(words)}</textarea>` : `<p class="sch-note">${esc(T('This device cannot open the words. You can still change the time.'))}</p>`}
          <input type="datetime-local" value="${local}" aria-label="${esc(T('Day and time'))}"><p class="sch-tz">${esc(T('Your time zone: {zone}', { zone: tz() || 'local' }))}</p>
          <div class="sch-foot"><button type="button" class="btn ghost" data-back>${esc(T('Back'))}</button><button type="submit" class="btn primary">${esc(T('Save'))}</button></div></form>`;
        const f = row.querySelector('form'); (f.querySelector('textarea') || f.querySelector('input')).focus();
        f.querySelector('[data-back]').onclick = () => openList();
        f.onsubmit = async e => {
          e.preventDefault();
          const v = f.querySelector('input').value, nd = v ? new Date(v) : null, body = {};
          if (!nd || Number.isNaN(nd.getTime())) return toast(T('Pick a day and a time'));
          body.at = nd.toISOString();
          const ta = f.querySelector('textarea');
          if (ta && ta.value.trim() !== words) { const t = ta.value.trim(); if (!t) return toast(T('Write the message first, then pick when it goes.')); Object.assign(body, x.enc ? await lock(x.ch, { text: t }) : { text: t }); }
          try { await C.api('/sched/' + x.id, { method: 'PATCH', body }); toast(T('Saved')); reload(); } catch (err) { toast(err.message, 'err'); }
        };
      }
    } catch (e) { toast(e.message, 'err'); }
  }

  // ---------- remind me ----------
  function remindMsg(m, ch, anchor) {
    picker({ eyebrow: T('Remind me'), title: T('Remind me about this'), picks: remindPicks(new Date()), anchor,
      go: async d => {
        try { await C.api('/sched/remind', { method: 'POST', body: { at: d.toISOString(), msg: { ch, id: m.id } } }); toast(T("I'll remind you {when}", { when: label(d) })); }
        catch (e) { toast(e.message, 'err'); }
      } });
  }
  const menuItems = m => (m && m.id && !m.deleted && m.by !== 'tribecode' ? `<button role="menuitem" data-act="sch-remind">${ico('bell', 16)}${esc(T('Remind me about this'))}</button>` : '');
  function menuAct(act, m, ch, anchor) { if (act === 'sch-remind') remindMsg(m, ch, anchor); }
  // "/remind me to X at 5pm", "/remind @Maya to X tomorrow", "/remind me in 20 min to stretch"
  async function remindCmd(rest) {
    let s = String(rest || '').trim(), who = null;
    const w = s.match(/^(me|myself|@\S+)\s*/i);
    if (w) { s = s.slice(w[0].length); if (!/^(me|myself)$/i.test(w[1])) { who = personOf(w[1]); if (!who) return toast(T('No one called {name} here', { name: w[1] })); } }
    const when = parseWhen(s);
    const text = (when ? when.text : s).replace(/^(to|about|that)\s+/i, '').trim();
    const post = async d => {
      try {
        await C.api('/sched/remind', { method: 'POST', body: { at: d.toISOString(), text, ...(who && who.id !== me().id ? { for: who.id } : {}) } });
        toast(who && who.id !== me().id ? T("{name} gets a reminder {when}", { name: who.name, when: label(d) }) : T("I'll remind you {when}", { when: label(d) }));
      } catch (e) { toast(e.message, 'err'); }
    };
    if (!text) { toast(T('What should the reminder say? Like /remind me to call Jay at 5pm')); return false; }
    if (when) { await post(when.day ? at(when.at, 9) : when.at); return true; }
    picker({ eyebrow: T('Remind me'), title: text.slice(0, 80), picks: remindPicks(new Date()), anchor: $('.cx-plus') || $('#m2-send'), go: post });
    return true;
  }

  // ---------- status (/away, /back) ----------
  // One function: the channels work may bring a status API (window.TribeStatus.set); until then the profile's presence + status.
  async function setStatus({ away, text } = {}) {
    if (window.TribeStatus && typeof window.TribeStatus.setMine === 'function') return window.TribeStatus.setMine(away ? (text ? { kind: 'away', text } : { kind: 'away' }) : { kind: 'active', text: '' });   // /back also clears the away note   // p16: the channels work's status API
    if (window.TribeStatus && typeof window.TribeStatus.set === 'function') return window.TribeStatus.set({ away: !!away, text: text || '' });
    await C.api('/profile', { method: 'PATCH', body: away ? { presence: 'idle', status: { emoji: null, text: text || T('Away'), clear: 'never' } } : { presence: 'online', status: null } });
  }

  // ---------- slash commands ----------
  const CMDS = [
    { n: 'remind', a: true, d: 'Remind you or someone: /remind me to call Jay at 5pm' },
    { n: 'poll', d: 'Start a quick poll' },
    { n: 'task', a: true, d: 'Make a task: /task Draw tiles @Maya friday' },
    { n: 'meet', d: 'Schedule a meeting' },
    { n: 'flint', a: true, d: 'Ask Flint here' },
    { n: 'away', d: 'Set your status to away' },
    { n: 'back', d: 'Set your status back to here' },
    { n: 'me', a: true, d: 'Say what you are doing: /me waves' },
    { n: 'giphy', d: 'Find a GIF' },
    { n: 'shrug', d: 'Add ¯\\_(ツ)_/¯ to your message' },
  ];
  const PASS = ['vote', 'decide', 'standup', 'retro', 'weekly-review'];   // the tribe already knows these (server): they go as typed
  let sel = 0, shown = [], bypass = false;
  const slashEl = () => $('#sch-slash');
  function closeSlash() { const l = slashEl(); if (l) { l.classList.add('hidden'); l.innerHTML = ''; } shown = []; const i = input(); if (i) { i.removeAttribute('aria-activedescendant'); i.removeAttribute('aria-controls'); } }
  function drawSlash() {
    const i = input(), v = i ? i.value : '', m = v.match(/^\/([\w-]*)$/);
    if (!m) return closeSlash();
    const q = m[1].toLowerCase();
    shown = CMDS.filter(c => c.n.startsWith(q));
    if (!shown.length) return closeSlash();
    if (!dock()) return;
    sel = Math.min(sel, shown.length - 1);
    const l = slashEl();
    l.innerHTML = `<div class="sch-eye">${esc(T('Commands'))}</div>` + shown.map((c, k) => `<button type="button" role="option" id="sch-o-${c.n}" class="sch-opt ${k === sel ? 'on' : ''}" aria-selected="${k === sel}" data-cmd="${c.n}"><b>/${c.n}</b><span>${esc(T(c.d))}</span></button>`).join('');
    l.classList.remove('hidden'); l.setAttribute('aria-label', T('Commands'));
    i.setAttribute('aria-controls', 'sch-slash'); i.setAttribute('aria-activedescendant', 'sch-o-' + shown[sel].n);
    l.querySelectorAll('[data-cmd]').forEach(b => { b.onmousedown = e => e.preventDefault(); b.onclick = () => pick(CMDS.find(c => c.n === b.dataset.cmd)); });
  }
  function pick(c, run = true) {
    const i = input(); if (!i || !c) return;
    closeSlash();
    if (!c.a && run) { i.value = '/' + c.n; return submit(); }
    i.value = '/' + c.n + ' '; i.focus(); i.setSelectionRange(i.value.length, i.value.length);
    i.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function submit() { const f = $('#chat-form'); if (f) f.requestSubmit(); }
  function sendAsText(text) { const i = input(); if (!i) return; i.value = text; bypass = true; setTimeout(submit, 0); }   // not inside the submit that ran the command: the browser ignores that
  function unknown(cmd, text) {
    const u = $('#sch-unknown') || (dock() && $('#sch-unknown')); if (!u) return;
    u.innerHTML = `<span>${esc(T('No command /{cmd}', { cmd }))}</span><button type="button" class="linkish" id="sch-astext">${esc(T('Send as text?'))}</button><button type="button" class="sch-x" aria-label="${esc(T('Close'))}">${ico('x', 13)}</button>`;
    u.classList.remove('hidden');
    u.querySelector('#sch-astext').onclick = () => { u.classList.add('hidden'); sendAsText(text); };
    u.querySelector('.sch-x').onclick = () => u.classList.add('hidden');
  }
  const clear = () => { const i = input(); if (i) { i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); } };
  async function run(cmd, rest, text) {
    const R = window.TribeChatRich;
    switch (cmd) {
      case 'remind': if (!rest) { toast(T('What should the reminder say? Like /remind me to call Jay at 5pm')); return; } if (await remindCmd(rest)) clear(); return;
      case 'poll': clear(); if (window.TribeVotes) window.TribeVotes.openComposer({ question: rest.slice(0, 200), options: ['', ''], channel: cur() }); return;
      case 'meet': clear(); if (window.TribeMeetings) window.TribeMeetings.open({ channel: cur(), title: rest.slice(0, 160) }); return;
      case 'giphy': clear(); if (R && R.gifPicker) R.gifPicker($('.cx-gif') || $('.cx-plus') || $('#m2-plus')); return;
      case 'away': clear(); try { await setStatus({ away: true, text: rest }); toast(T('You are away')); } catch (e) { toast(e.message, 'err'); } return;
      case 'back': clear(); try { await setStatus({ away: false }); toast(T('Welcome back')); } catch (e) { toast(e.message, 'err'); } return;
      case 'shrug': return sendAsText(`${rest} ¯\\_(ツ)_/¯`.trim());
      case 'me': if (!rest) return toast(T('Say what you are doing: /me waves')); return sendAsText(`*${me().name || 'Someone'} ${rest.replace(/\*/g, '')}*`);
      case 'flint': if (!rest) { const i = input(); i.value = '@flint '; i.focus(); return; } return sendAsText('@flint ' + rest);
      case 'task': {
        const t = parseTask(rest); if (!t.title) return toast(T('Make a task: /task Draw tiles @Maya friday'));
        try {
          const { task } = await C.api('/tasks', { method: 'POST', body: { title: t.title.slice(0, 200), ...(t.assignee ? { assignee: t.assignee } : {}), ...(t.due ? { due: t.due } : {}) } });
          clear();
          const who = t.assignee && (members().find(m => m.id === t.assignee) || {}).name;
          toast([T('Task added: {title}', { title: task.title }), who, t.due ? dayWord(new Date(t.due + 'T12:00')) : ''].filter(Boolean).join(' · '));
        } catch (e) { toast(e.message, 'err'); }
        return;
      }
    }
  }
  // window capture: before chatx.js / app.js send it
  window.addEventListener('submit', e => {
    if (!e.target || e.target.id !== 'chat-form') return;
    const u = $('#sch-unknown'); if (u) u.classList.add('hidden');
    if (bypass) { bypass = false; return; }
    const i = input(), text = i ? i.value.trim() : '', m = text.match(/^\/([A-Za-z][\w-]*)(?:\s+([\s\S]*))?$/);
    if (!m) return;
    const cmd = m[1].toLowerCase(), rest = (m[2] || '').trim();
    if (PASS.includes(cmd)) return;
    e.preventDefault(); e.stopImmediatePropagation(); closeSlash();
    if (CMDS.some(c => c.n === cmd)) run(cmd, rest, text);
    else unknown(m[1], text);
  }, true);
  window.addEventListener('keydown', e => {
    if (!e.target || e.target.id !== 'chat-input' || !shown.length || e.isComposing) return;
    const k = e.key;
    if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); e.stopImmediatePropagation(); sel = (sel + (k === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length; drawSlash(); return; }
    if (k === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeSlash(); return; }
    if ((k === 'Enter' && !e.shiftKey) || k === 'Tab') { e.preventDefault(); e.stopImmediatePropagation(); pick(shown[sel], k === 'Enter'); }
  }, true);
  document.addEventListener('input', e => { if (e.target && e.target.id === 'chat-input') { if (!/^\/[\w-]*$/.test(e.target.value)) sel = 0; drawSlash(); } });
  document.addEventListener('focusout', e => { if (e.target && e.target.id === 'chat-input') setTimeout(() => { if (document.activeElement !== input()) closeSlash(); }, 150); });

  // ---------- the send arrow: long-press (phones) or right-click ----------
  function wireSend() {
    const b = $('#m2-send'); if (!b || b.dataset.sch) return; b.dataset.sch = '1';
    let t = null, fired = false;
    b.addEventListener('contextmenu', e => { e.preventDefault(); sendLater(b); });
    b.addEventListener('touchstart', () => { fired = false; t = setTimeout(() => { fired = true; t = null; if (navigator.vibrate) try { navigator.vibrate(10); } catch {} sendLater(b); }, 500); }, { passive: true });
    const stop = () => { if (t) clearTimeout(t); t = null; };
    b.addEventListener('touchend', e => { stop(); if (fired) { e.preventDefault(); fired = false; } });
    b.addEventListener('touchmove', stop, { passive: true }); b.addEventListener('touchcancel', stop);
    b.addEventListener('click', e => { if (fired) { e.preventDefault(); e.stopImmediatePropagation(); fired = false; } }, true);
    b.setAttribute('title', T('Send · hold for Send later'));
  }
  const plusItem = () => ({ k: 'later', html: ico('clock', 18), t: T('Send later'), s: T('Pick when your message goes, even if you are offline'), run: a => sendLater(a) });

  // ---------- open a message (from a reminder) ----------
  async function openMsg(ch, mid) {
    const D = window.TribeDM, A = window.TribeApp;
    if (A && A.show) A.show('chat');
    if (String(ch).startsWith('dm-') && D) { const o = members().find(m => m.id !== me().id && 'dm-' + [me().id, m.id].sort().join('-') === ch); if (o) await D.open(o.id); }
    else if (D && D.isChannel && D.isChannel(ch)) await D.openChannel(ch);
    else if (D && D.back) D.back();
    for (let k = 0; k < 30; k++) {
      const el = document.querySelector(`.chat:not(.hidden) .msg[data-id="${CSS.escape(mid)}"]`);
      if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1400); return true; }
      await new Promise(r => setTimeout(r, 100));
    }
    toast(T('That message is further back than what is loaded.'));
    return false;
  }

  function boot() { dock(); wireSend(); reload(); }
  C.on('hello', () => setTimeout(boot, 0));
  C.on('project', () => setTimeout(reload, 50));
  C.on('chat', ev => { if (ev && ev.message && ev.message.by === me().id && items.length) reload(); });   // one of mine just went out
  let lastCh = null;
  setInterval(() => { const c = cur(); if (c !== lastCh) { lastCh = c; if (C.hasToken()) reload(); } wireSend(); }, 700);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  window.TribeSched = { sendLater, remindMsg, menuItems, menuAct, plusItem, openMsg, parseWhen, parseTask, setStatus, reload, state: () => ({ items: items.slice(), reminders: reminders.slice() }), COMMANDS: CMDS.map(c => c.n) };
})();

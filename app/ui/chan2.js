// p16-chan: channel sections and announcements, "Seen by", the tribe's own emoji, status (active / away / do not
// disturb with a timer, a custom status, auto-away) and old-message clean-up. Server: server/chan2.js (/api/chan2).
//
// Sections draw in the "# general ▾" switcher (dm.js asks listHtml) and the phone's Talk to sheet (mobile2.js asks
// listHtml too). Leads make sections, drag channels between them (or "Move to section…" in a channel's menu) and
// mark a channel as announcements (megaphone: only leads post, everyone reacts and replies). Each person collapses
// sections for themselves; a collapsed section with something new shows the dot on its header.
// Seen by: under your latest message in a DM or a channel of 8 people or fewer. "Send read receipts" off = you neither
// send nor see them. Encrypted DMs too: only the time you read, never the words.
// Tribe emoji: :name: in messages and reactions, a section in the emoji picker under the tribe's name, ":" autocomplete.
// Status: TribeStatus.setMine({ kind: 'active'|'away'|'dnd', text?, emoji?, until?, clear? }) and TribeStatus.openMine()
// (the user menu's "Set a status"). Do not disturb mutes pop-ups and sounds (the inbox still fills), shows a moon on
// your picture and a sign at your desk in the office. Auto-away after 10 quiet minutes (Settings › Privacy & presence).
//   window.TribeChan2 = { load, state, listHtml, wire, ordered, menuHtml, menuAct, isAnnounce, emojiImg, customList,
//     render(el), manageEmoji(), seenNow() }
(function () {
  'use strict';
  const C = window.TribeClient; if (!C) return;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const T = (s, v) => { let t = window.TribeI18n && window.TribeI18n.t ? window.TribeI18n.t(s, s) || s : s; if (v) for (const k in v) t = t.split('{' + k + '}').join(v[k]); return t; };
  const toast = m => window.TribeApp && window.TribeApp.toast ? window.TribeApp.toast(m) : console.log(m);
  const ico = (n, sz = 14) => (window.TribeIcons ? window.TribeIcons.svg(n, sz) : '');
  const phone = () => matchMedia('(max-width: 820px)').matches;
  const meId = () => (C.state().me || {}).id;
  const memberOf = id => (C.state().members || []).find(m => m.id === id) || null;
  const cur = () => (window.TribeDM ? window.TribeDM.current() : 'general');
  const chList = () => (window.TribeChannels ? window.TribeChannels.list() : [{ id: 'general', name: 'general', main: true }]);
  const IDLE_MS = 10 * 60_000;

  let st = { sections: [], order: [], announce: [], retention: { tribe: 0, chans: {} }, emoji: [], prefs: { receipts: true, autoAway: true, collapsed: [] }, lead: false, status: { presence: 'online' }, days: [0, 30, 90, 365] };
  let emoMap = new Map();
  async function load() {
    if (!C.connected()) return;
    try { st = { ...st, ...(await C.api('/chan2')) }; } catch { return; }
    emoMap = new Map(st.emoji.map(e => [e.name, e]));
    document.dispatchEvent(new CustomEvent('tribe-chan2', { detail: st }));
    lockCheck(true); decorateAll(); loadSeen();
  }

  // =====================================================================
  // Sections
  // =====================================================================
  function group(list) {
    const byId = new Map(list.map(c => [c.id, c])), used = new Set();
    const secs = st.sections.map(s => ({ id: s.id, name: s.name, items: s.chans.map(id => byId.get(id)).filter(c => c && !used.has(c.id) && used.add(c.id)) }));
    const pos = id => { const i = st.order.indexOf(id); return i < 0 ? 1000 + list.findIndex(c => c.id === id) : i; };
    const top = list.filter(c => !used.has(c.id)).sort((a, b) => pos(a.id) - pos(b.id));
    return { top, secs };
  }
  const ordered = list => { const g = group(list || chList().filter(c => !c.archived)); return [...g.top, ...g.secs.flatMap(s => s.items)]; };
  const isAnnounce = id => st.announce.includes(id || 'general');
  // rowFn(channel) -> html for one row (dm.js / mobile2.js keep their own rows); unread(id) -> bool
  function listHtml(list, rowFn, unread) {
    const g = group(list), shut = new Set(st.prefs.collapsed || []), drag = st.lead ? ' draggable="true"' : '';
    const item = c => `<div class="c2-item" data-c2-ch="${esc(c.id)}"${drag}>${rowFn(c)}</div>`;
    let out = `<div class="c2-rows" data-c2-sec="">${g.top.map(item).join('')}</div>`;
    for (const s of g.secs) {
      if (!s.items.length && !st.lead) continue;   // an empty section is only an invitation for leads
      const closed = shut.has(s.id), roll = closed && s.items.some(c => unread(c.id));
      out += `<div class="c2-sec ${closed ? 'shut' : ''}" data-c2-sec="${esc(s.id)}"><button type="button" class="c2-sec-t" data-c2-tog="${esc(s.id)}" aria-expanded="${!closed}"><svg class="i c2-chev" aria-hidden="true"><use href="#i-chev"/></svg><span class="c2-sec-n">${esc(s.name)}</span>${roll ? `<span class="ch-dot c2-roll" aria-label="${esc(T('new messages'))}"></span>` : ''}</button>`
        + (st.lead ? `<button type="button" class="c2-sec-m" data-c2-secm="${esc(s.id)}" aria-label="${esc(T('Section options'))}" title="${esc(T('Section options'))}"><svg class="i"><use href="#i-more"/></svg></button>` : '') + '</div>'
        + `<div class="c2-rows ${closed ? 'hidden' : ''}" data-c2-sec="${esc(s.id)}">${closed ? '' : s.items.map(item).join('') || `<div class="c2-empty">${esc(T('Drag a channel here'))}</div>`}</div>`;
    }
    if (st.lead) out += `<button type="button" role="menuitem" class="ch-new c2-newsec" data-c2-newsec><svg class="i"><use href="#i-plus"/></svg><span>${esc(T('New section'))}</span></button>`;
    return out;
  }
  // after the menu is in the page: collapse, section menus, drag and drop, megaphones
  function wire(root, redraw) {
    if (!root) return;
    root.querySelectorAll('[data-c2-ch]').forEach(el => { if (isAnnounce(el.dataset.c2Ch)) { const i = el.querySelector('.ch-ico, .m2-mic, .hash'); if (i) { i.innerHTML = ico('megaphone', 15); i.classList.add('c2-meg'); i.title = T('Announcements'); } } });
    root.addEventListener('click', e => {
      const tg = e.target.closest('[data-c2-tog]');
      if (tg) { e.stopPropagation(); e.preventDefault(); const set = new Set(st.prefs.collapsed || []), id = tg.dataset.c2Tog; set.has(id) ? set.delete(id) : set.add(id); st.prefs.collapsed = [...set]; C.api('/chan2/prefs', { method: 'PUT', body: { collapsed: st.prefs.collapsed } }).catch(() => {}); return redraw && redraw(); }
      if (e.target.closest('[data-c2-newsec]')) { e.stopPropagation(); e.preventDefault(); return nameDialog(T('New section'), '', async name => { const L = layout(); L.sections.push({ name, chans: [] }); await saveLayout(L); redraw && redraw(); }); }
      const sm = e.target.closest('[data-c2-secm]'); if (sm) { e.stopPropagation(); e.preventDefault(); return secMenu(sm.dataset.c2Secm, sm, redraw); }
    }, true);
    if (!st.lead) return;
    let dragId = null;
    root.addEventListener('dragstart', e => { const it = e.target.closest && e.target.closest('[data-c2-ch]'); if (!it) return; dragId = it.dataset.c2Ch; it.classList.add('c2-dragging'); try { e.dataTransfer.setData('text/plain', dragId); e.dataTransfer.effectAllowed = 'move'; } catch {} });
    root.addEventListener('dragend', () => { dragId = null; root.querySelectorAll('.c2-dragging, .c2-over').forEach(x => x.classList.remove('c2-dragging', 'c2-over')); });
    root.addEventListener('dragover', e => { const t = e.target.closest && e.target.closest('[data-c2-ch], .c2-rows, .c2-sec'); if (!t || !dragId) return; e.preventDefault(); root.querySelectorAll('.c2-over').forEach(x => x.classList.remove('c2-over')); t.classList.add('c2-over'); });
    root.addEventListener('drop', async e => {
      const id = dragId || (e.dataTransfer && e.dataTransfer.getData('text/plain')); if (!id) return;
      e.preventDefault(); e.stopPropagation();
      const t = e.target.closest && e.target.closest('[data-c2-ch], .c2-rows, .c2-sec'); if (!t) return;
      const row = t.closest('[data-c2-ch]'), sec = (t.closest('[data-c2-sec]') || {}).dataset;
      await move(id, sec ? sec.c2Sec || '' : '', row && row.dataset.c2Ch !== id ? row.dataset.c2Ch : null);
      redraw && redraw();
    });
  }
  function layout() {
    const live = chList().filter(c => !c.archived), g = group(live);
    return { sections: st.sections.map(s => ({ id: s.id, name: s.name, chans: g.secs.find(x => x.id === s.id).items.map(c => c.id) })), order: g.top.map(c => c.id) };
  }
  async function saveLayout(L) {
    try { const r = await C.api('/chan2/sections', { method: 'PUT', body: L }); st = { ...st, ...r }; document.dispatchEvent(new CustomEvent('tribe-chan2', { detail: st })); return true; }
    catch (e) { toast(e.message); return false; }
  }
  // put a channel in a section ('' = no section), before another channel or at the end
  async function move(id, secId, before) {
    const L = layout();
    L.order = L.order.filter(x => x !== id); L.sections.forEach(s => { s.chans = s.chans.filter(x => x !== id); });
    const arr = secId ? (L.sections.find(s => s.id === secId) || {}).chans : L.order; if (!arr) return;
    const i = before ? arr.indexOf(before) : -1; i < 0 ? arr.push(id) : arr.splice(i, 0, id);
    return saveLayout(L);
  }
  function secMenu(id, anchor, redraw) {
    const s = st.sections.find(x => x.id === id); if (!s) return;
    const i = st.sections.indexOf(s);
    popMenu(anchor, `<div class="menu-label">${esc(s.name)}</div><button role="menuitem" data-s="rename">${esc(T('Rename'))}</button>${i > 0 ? `<button role="menuitem" data-s="up">${esc(T('Move up'))}</button>` : ''}${i < st.sections.length - 1 ? `<button role="menuitem" data-s="down">${esc(T('Move down'))}</button>` : ''}<button role="menuitem" data-s="del" class="danger">${esc(T('Delete section'))}</button>`, async a => {
      const L = layout(), k = L.sections.findIndex(x => x.id === id);
      if (a === 'rename') return nameDialog(T('Rename section'), s.name, async name => { L.sections[k].name = name; await saveLayout(L); redraw && redraw(); });
      if (a === 'up' || a === 'down') { const j = a === 'up' ? k - 1 : k + 1; [L.sections[k], L.sections[j]] = [L.sections[j], L.sections[k]]; }
      if (a === 'del') { L.order.push(...L.sections[k].chans); L.sections.splice(k, 1); }
      await saveLayout(L); redraw && redraw();
    });
  }
  function popMenu(anchor, html, onPick) {
    const old = $('#c2-pop'); if (old) old.remove();
    const m = document.createElement('div'); m.id = 'c2-pop'; m.className = 'dm-menu ch-menu c2-pop'; m.setAttribute('role', 'menu'); m.innerHTML = html;
    document.body.appendChild(m);
    const r = anchor.getBoundingClientRect();
    m.style.top = Math.max(8, Math.min(innerHeight - m.offsetHeight - 8, r.bottom + 4)) + 'px';
    m.style.left = Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, r.right - m.offsetWidth)) + 'px';
    m.addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (!b) return; e.stopPropagation(); m.remove(); onPick(b.dataset.s); });
    setTimeout(() => { const f = m.querySelector('button'); if (f) f.focus(); }, 0);
  }
  document.addEventListener('click', e => { const m = $('#c2-pop'); if (m && !(e.target.closest && e.target.closest('#c2-pop'))) m.remove(); });

  // ---------- one small dialog (a sheet on phones) ----------
  function dialog(title, body, { eyebrow = '', onReady, label } = {}) {
    closeDialog();
    const w = document.createElement('div'); w.id = 'c2-modal'; w.className = 'c2-modal' + (phone() ? ' sheet' : '');
    w.innerHTML = `<div class="c2-scrim" data-c2-x></div><div class="c2-dlg" role="dialog" aria-modal="true" aria-label="${esc(label || title)}"><header class="c2-dlg-h"><div>${eyebrow ? `<span class="eyebrow">${esc(eyebrow)}</span>` : ''}<h2>${esc(title)}</h2></div><button type="button" class="fwin-btn" data-c2-x aria-label="${esc(T('Close'))}"><svg class="i"><use href="#i-x"/></svg></button></header><div class="c2-dlg-b">${body}</div></div>`;
    document.body.appendChild(w);
    w.addEventListener('click', e => { if (e.target.closest('[data-c2-x]')) closeDialog(); });
    if (onReady) onReady(w.querySelector('.c2-dlg'));
    setTimeout(() => { const f = w.querySelector('input, select, .c2-dlg-b button'); if (f) f.focus(); }, 0);
    return w;
  }
  function closeDialog() { const w = $('#c2-modal'); if (w) w.remove(); }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#c2-modal')) { e.stopPropagation(); closeDialog(); } }, true);
  function nameDialog(title, value, onSave) {
    const old = $('#dm-menu'); if (old) old.remove();
    dialog(title, `<form class="c2-form"><label class="c2-lbl"><span>${esc(T('Name'))}</span><input class="input" id="c2-name" maxlength="32" autocomplete="off" value="${esc(value)}" placeholder="${esc(T('Design'))}"></label><div class="c2-acts"><button type="button" class="btn" data-c2-x>${esc(T('Cancel'))}</button><button type="submit" class="btn primary">${esc(T('Save'))}</button></div></form>`, {
      eyebrow: T('Sections'), onReady: d => d.querySelector('form').addEventListener('submit', e => { e.preventDefault(); const v = d.querySelector('#c2-name').value.trim(); if (!v) return; closeDialog(); onSave(v); }),
    });
  }

  // ---------- a channel's menu (channels.js asks for these rows) ----------
  function menuHtml(c) {
    if (!st.lead || !c) return '';
    const days = retFor(c.id);
    return `<button role="menuitem" data-a="c2-move">${esc(T('Move to section…'))}</button>`
      + `<button role="menuitem" data-a="c2-ann">${esc(isAnnounce(c.id) ? T('Let everyone post') : T('Make it announcements'))}</button>`
      + `<button role="menuitem" data-a="c2-ret">${esc(T('Delete old messages…'))}${days ? `<small class="c2-mi-s">${esc(T('{n} days', { n: days }))}</small>` : ''}</button>`;
  }
  const retOwn = id => (st.retention.chans || {})[id];
  const retFor = id => { const o = retOwn(id); return o === undefined || o === null ? st.retention.tribe | 0 : o | 0; };
  const chName = id => { const c = chList().find(x => x.id === id); return c ? '#' + c.name : '#general'; };
  async function menuAct(a, id) {
    if (a === 'c2-ann') {
      try { const r = await C.api('/chan2/announce', { method: 'PUT', body: { ch: id, on: !isAnnounce(id) } }); st = { ...st, ...r }; toast(isAnnounce(id) ? T('{c} is now announcements. Only leads post; everyone can react and reply.', { c: chName(id) }) : T('Everyone can post in {c} again', { c: chName(id) })); load(); }
      catch (e) { toast(e.message); }
    }
    if (a === 'c2-move') {
      const g = group(chList().filter(c => !c.archived)), inSec = (g.secs.find(s => s.items.some(c => c.id === id)) || {}).id || '';
      const opt = (sid, name) => `<button type="button" class="c2-opt ${inSec === sid ? 'on' : ''}" data-c2-to="${esc(sid)}" aria-pressed="${inSec === sid}">${esc(name)}</button>`;
      dialog(T('Move {c}', { c: chName(id) }), `<div class="c2-opts">${opt('', T('No section'))}${st.sections.map(s => opt(s.id, s.name)).join('')}</div><div class="c2-acts c2-ord"><button type="button" class="btn" data-c2-ord="up">${esc(T('Move up'))}</button><button type="button" class="btn" data-c2-ord="down">${esc(T('Move down'))}</button></div>`, {
        eyebrow: T('Sections'), onReady: d => d.addEventListener('click', async e => {
          const to = e.target.closest('[data-c2-to]'); if (to) { if (await move(id, to.dataset.c2To, null)) { closeDialog(); toast(T('Moved')); } return; }
          const o = e.target.closest('[data-c2-ord]'); if (!o) return;
          const L = layout(), arr = inSec ? L.sections.find(s => s.id === inSec).chans : L.order, i = arr.indexOf(id), j = o.dataset.c2Ord === 'up' ? i - 1 : i + 1;
          if (i < 0 || j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; await saveLayout(L); toast(T('Moved'));
        }),
      });
    }
    if (a === 'c2-ret') retentionDialog(id);
  }
  // per channel (id) or the tribe's setting (id null)
  function retentionDialog(id) {
    const tribe = st.retention.tribe | 0, own = id ? retOwn(id) : tribe;
    const label = d => (d ? T('{n} days', { n: d }) : T('Never'));
    const opts = (id ? [['', T('Same as the tribe ({d})', { d: label(tribe) })]] : []).concat(st.days.map(d => [String(d), label(d)]));
    const sel = own === undefined || own === null ? '' : String(own);
    dialog(id ? T('Old messages in {c}', { c: chName(id) }) : T('Old messages'), `<form class="c2-form">
      <label class="c2-lbl"><span>${esc(T('Delete messages older than'))}</span><select class="input" id="c2-days">${opts.map(([v, l]) => `<option value="${v}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      <p class="c2-warn hidden" id="c2-warn" role="alert"></p>
      <p class="c2-note">${esc(T('Pinned messages always stay. Direct messages are never touched.'))}</p>
      <div class="c2-acts"><button type="button" class="btn" data-c2-x>${esc(T('Cancel'))}</button><button type="submit" class="btn primary" id="c2-ret-save">${esc(T('Save'))}</button></div></form>`, {
      eyebrow: T('Clean-up'), onReady: d => {
        const s = d.querySelector('#c2-days'), w = d.querySelector('#c2-warn'), b = d.querySelector('#c2-ret-save');
        const paint = () => { const v = s.value === '' ? tribe : Number(s.value), on = v > 0 && v !== retFor(id || '__none'); w.classList.toggle('hidden', !(v > 0)); w.textContent = v > 0 ? T('Every day, messages older than {n} days in {where} are deleted for everyone. This can\'t be undone.', { n: v, where: id ? chName(id) : T('every channel') }) : ''; b.textContent = on ? T('Delete old messages') : T('Save'); b.classList.toggle('danger', on); };
        s.onchange = paint; paint();
        d.querySelector('form').addEventListener('submit', async e => {
          e.preventDefault();
          const days = s.value === '' ? null : Number(s.value);
          try { const r = await C.api('/chan2/retention', { method: 'PUT', body: id ? { ch: id, days } : { days } }); st = { ...st, ...r }; closeDialog(); toast(T('Saved')); document.dispatchEvent(new CustomEvent('tribe-chan2', { detail: st })); }
          catch (err) { toast(err.message); }
        });
      },
    });
  }

  // ---------- announcements: the composer says who posts ----------
  let lastCh = null;
  function lockCheck(force) {
    const ch = cur(), inp = $('#chat-input'), form = $('#chat-form'); if (!inp || !form) return;
    if (!force && ch === lastCh && !!$('#c2-lock') === lockedHere()) return syncLock();
    lastCh = ch;
    let bar = $('#c2-lock');
    if (!lockedHere()) { if (bar) bar.remove(); form.classList.remove('c2-locked'); if (inp.dataset.c2Lock) { inp.disabled = false; delete inp.dataset.c2Lock; } return; }
    if (!bar) { bar = document.createElement('div'); bar.id = 'c2-lock'; bar.className = 'c2-lock'; bar.setAttribute('role', 'note'); form.insertAdjacentElement('beforebegin', bar); }
    bar.innerHTML = `${ico('megaphone', 15)}<span>${esc(T('Only leads post here. You can react, or reply to a message.'))}</span>`;
    form.classList.add('c2-locked'); syncLock();
  }
  const lockedHere = () => { const ch = cur(); return !!ch && !String(ch).startsWith('dm-') && isAnnounce(ch) && !st.lead && C.connected(); };
  function syncLock() {
    const inp = $('#chat-input'); if (!inp || !lockedHere()) return;
    const rb = $('#reply-bar'), replying = !!rb && !rb.classList.contains('hidden');
    inp.dataset.c2Lock = '1'; inp.disabled = !replying;
  }

  // =====================================================================
  // Seen by
  // =====================================================================
  let seen = { ch: null, seen: [], off: false, small: true }, reported = {};
  const listEl = () => (cur() === 'general' ? $('#chat-list') : $('#dm-list'));
  async function loadSeen() {
    const ch = cur(); if (!C.connected() || !meId()) return;
    try { const r = await C.api('/chan2/seen?ch=' + encodeURIComponent(ch)); if (cur() === ch) seen = { ch, ...r }; } catch { seen = { ch, seen: [], off: false, small: false }; }
    drawSeen();
  }
  const face = m => (window.TribeProfiles ? `<span class="c2-face">${window.TribeProfiles.avatar(m, 'xs')}</span>` : `<span class="c2-face c2-ini" style="background:${esc(m.color || 'var(--surface-3)')}">${esc(([...(m.name || '?')][0] || '?').toUpperCase())}</span>`);
  const names = list => { const n = list.map(m => String(m.name || '').split(' ')[0]); return n.length <= 3 ? n.join(', ') : T('{a} and {n} more', { a: n.slice(0, 2).join(', '), n: n.length - 2 }); };
  function drawSeen() {
    document.querySelectorAll('.c2-seen').forEach(e => e.remove());
    const l = listEl(); if (!l || seen.ch !== cur() || seen.off || !seen.small) return;
    const mine = [...l.querySelectorAll('.msg.mine[data-at]')].pop(); if (!mine) return;
    const who = seen.seen.filter(x => x.at >= mine.dataset.at).map(x => memberOf(x.id)).filter(Boolean);
    if (!who.length) return;
    mine.insertAdjacentHTML('afterend', `<div class="c2-seen" role="status" title="${esc(who.map(m => m.name).join(', '))}"><span class="c2-faces" aria-hidden="true">${who.slice(0, 4).map(face).join('')}</span><span class="c2-seen-t">${esc(T('Seen by {names}', { names: names(who) }))}</span></div>`);
  }
  function report() {
    const l = listEl(), ch = cur(); if (!l || document.hidden || !meId() || !C.connected()) return;
    if (window.TribeApp && window.TribeApp.view && window.TribeApp.view() !== 'chat') return;
    const last = [...l.querySelectorAll('.msg[data-at]')].pop(); if (!last) return;
    const at = last.dataset.at; if (!/^\d{4}-\d{2}-\d{2}T/.test(at) || (reported[ch] && reported[ch] >= at)) return;
    reported[ch] = at; C.api('/chan2/read', { method: 'POST', body: { ch, at } }).catch(() => { delete reported[ch]; });
  }
  let soonT = null;
  const soon = (reload) => { clearTimeout(soonT); soonT = setTimeout(() => { report(); if (reload) loadSeen(); else drawSeen(); decorateAll(); lockCheck(); }, 250); };

  // =====================================================================
  // Tribe emoji
  // =====================================================================
  const emoUrl = e => { const u = `${C.base()}/api/chan2/emoji/${encodeURIComponent(e.file)}`; return window.TribeMedia ? window.TribeMedia.url(u) : u; };
  const emojiImg = s => { const m = /^:([a-z0-9_]{2,32}):$/.exec(String(s || '')); const e = m && emoMap.get(m[1]); return e ? `<img class="c2-emo" src="${esc(emoUrl(e))}" alt=":${esc(e.name)}:" title=":${esc(e.name)}:" loading="lazy" draggable="false">` : ''; };
  const customList = () => st.emoji.map(e => `:${e.name}:`);
  const RE = /:([a-z0-9_]{2,32}):/g, RE1 = /:([a-z0-9_]{2,32}):/;
  // swap :name: for the picture in message text and reaction chips (text nodes only, never inside code or links)
  function decorate(root) {
    if (!emoMap.size || !root) return;
    root.querySelectorAll('.msg .mb p:not([data-c2e]), .msg .rx-e:not([data-c2e])').forEach(p => {
      p.dataset.c2e = '1';
      if (!p.textContent.includes(':')) return;
      const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT, { acceptNode: n => (n.parentElement.closest('code, pre, a, time') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
      const nodes = []; while (w.nextNode()) if (RE1.test(w.currentNode.nodeValue)) nodes.push(w.currentNode);
      for (const n of nodes) {
        RE.lastIndex = 0;
        const html = esc(n.nodeValue).replace(RE, (all, name) => (emoMap.has(name) ? emojiImg(all) : all));
        const span = document.createElement('span'); span.className = 'c2-emo-run'; span.innerHTML = html; n.replaceWith(span);
      }
    });
  }
  const decorateAll = () => { decorate($('#chat-list')); decorate($('#dm-list')); };
  // ":" autocomplete in the message box
  let ac = null;
  function acClose() { if (ac) { ac.el.remove(); ac = null; } }
  function acDraw(inp) {
    const s = inp.selectionStart || 0, before = inp.value.slice(0, s), m = /(?:^|\s):([a-z0-9_]{1,32})$/.exec(before);
    if (!m || !emoMap.size) return acClose();
    const q = m[1], hits = st.emoji.filter(e => e.name.includes(q)).sort((a, b) => (b.name.startsWith(q) - a.name.startsWith(q)) || a.name.localeCompare(b.name)).slice(0, 8);
    if (!hits.length) return acClose();
    if (!ac) { const el = document.createElement('div'); el.id = 'c2-ac'; el.className = 'c2-ac'; el.setAttribute('role', 'listbox'); el.setAttribute('aria-label', T('Tribe emoji')); document.body.appendChild(el); ac = { el, i: 0 }; }
    ac.hits = hits; ac.q = q; ac.inp = inp; ac.i = Math.min(ac.i, hits.length - 1);
    ac.el.innerHTML = hits.map((e, i) => `<button type="button" role="option" class="c2-ac-o ${i === ac.i ? 'on' : ''}" aria-selected="${i === ac.i}" data-c2-ac="${i}">${emojiImg(`:${e.name}:`)}<span>:${esc(e.name)}:</span></button>`).join('');
    const r = inp.getBoundingClientRect();
    ac.el.style.left = Math.max(8, Math.min(innerWidth - ac.el.offsetWidth - 8, r.left)) + 'px';
    ac.el.style.top = Math.max(8, r.top - ac.el.offsetHeight - 6) + 'px';
  }
  function acPick(i) {
    if (!ac) return; const e = ac.hits[i], inp = ac.inp; if (!e) return;
    const s = inp.selectionStart || 0, start = s - ac.q.length - 1, ins = `:${e.name}: `;
    inp.value = inp.value.slice(0, start) + ins + inp.value.slice(s); const p = start + ins.length; inp.setSelectionRange(p, p);
    acClose(); inp.focus(); inp.dispatchEvent(new Event('input', { bubbles: true }));
    if (window.TribeEmoji && window.TribeEmoji.used) window.TribeEmoji.used(`:${e.name}:`);
  }
  document.addEventListener('input', e => { if (e.target && e.target.id === 'chat-input') acDraw(e.target); }, true);
  document.addEventListener('keydown', e => {
    if (!ac || e.target !== ac.inp) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopImmediatePropagation(); ac.i = (ac.i + (e.key === 'ArrowDown' ? 1 : -1) + ac.hits.length) % ac.hits.length; acDraw(ac.inp); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); e.stopImmediatePropagation(); acPick(ac.i); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); acClose(); }
  }, true);
  document.addEventListener('mousedown', e => { if (!ac) return; const b = e.target.closest && e.target.closest('[data-c2-ac]'); if (b) { e.preventDefault(); acPick(+b.dataset.c2Ac); } else if (!(e.target.closest && e.target.closest('#c2-ac'))) acClose(); }, true);

  // upload: static pictures are drawn at 64 px (PNG); a small GIF keeps its frames
  function fileData(f) { return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error(T('That file could not be read'))); r.readAsDataURL(f); }); }
  async function shrink(f) {
    const url = await fileData(f);
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(T('That is not a picture we can use'))); i.src = url; });
    if (f.type === 'image/gif' && img.naturalWidth <= 128 && img.naturalHeight <= 128 && f.size <= 256 * 1024) return { data: url, mime: 'image/gif' };
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const k = Math.min(64 / img.naturalWidth, 64 / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
    cv.getContext('2d').drawImage(img, (64 - w) / 2, (64 - h) / 2, w, h);
    return { data: cv.toDataURL('image/png'), mime: 'image/png' };
  }
  const nameFrom = f => String(f.name || '').replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32);
  function manageEmoji() {
    const tribe = (C.state().tribe && C.state().tribe.name) || T('Your tribe');
    const me = meId();
    const rows = () => st.emoji.length ? st.emoji.map(e => `<li class="c2-em-r">${emojiImg(`:${e.name}:`)}<code>:${esc(e.name)}:</code><small>${esc((memberOf(e.by) || {}).name || '')}</small>${e.by === me || st.lead ? `<button type="button" class="btn sm" data-c2-del="${esc(e.name)}" aria-label="${esc(T('Remove :{n}:', { n: e.name }))}">${esc(T('Remove'))}</button>` : ''}</li>`).join('') : `<li class="c2-note">${esc(T('No tribe emoji yet. Add the first one.'))}</li>`;
    dialog(T('Tribe emoji'), `<form class="c2-form" id="c2-em-form">
      <div class="c2-em-add"><button type="button" class="btn" id="c2-em-pick">${esc(T('Choose a picture'))}</button><span class="c2-em-prev" id="c2-em-prev" aria-hidden="true"></span>
      <label class="c2-lbl"><span>${esc(T('Name'))}</span><input class="input" id="c2-em-name" maxlength="32" autocomplete="off" placeholder="party_parrot" pattern="[a-z0-9_]{2,32}"></label></div>
      <p class="c2-note">${esc(T('PNG, GIF or WebP up to 256 KB. Pictures are made 64 pixels. Use it as :name: in messages and reactions.'))}</p>
      <div class="c2-acts"><button type="submit" class="btn primary" id="c2-em-save" disabled>${esc(T('Add emoji'))}</button></div></form>
      <ul class="c2-em-list" id="c2-em-list">${rows()}</ul>`, {
      eyebrow: tribe, onReady: d => {
        let picked = null;
        const nm = d.querySelector('#c2-em-name'), sv = d.querySelector('#c2-em-save');
        const ready = () => { sv.disabled = !(picked && /^[a-z0-9_]{2,32}$/.test(nm.value)); };
        nm.addEventListener('input', () => { nm.value = nm.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'); ready(); });
        d.querySelector('#c2-em-pick').onclick = () => {
          const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/png,image/gif,image/webp'; i.id = 'c2-em-file'; i.className = 'hidden'; d.appendChild(i);
          i.onchange = async () => { const f = i.files && i.files[0]; if (!f) return; try { picked = await shrink(f); d.querySelector('#c2-em-prev').innerHTML = `<img src="${esc(picked.data)}" alt="">`; if (!nm.value) nm.value = nameFrom(f); ready(); } catch (e) { toast(e.message); } };
          i.click();
        };
        d.querySelector('form').addEventListener('submit', async e => {
          e.preventDefault(); if (!picked) return;
          try { await C.api('/chan2/emoji', { method: 'POST', body: { name: nm.value, ...picked } }); toast(T('Added :{n}:', { n: nm.value })); picked = null; nm.value = ''; d.querySelector('#c2-em-prev').innerHTML = ''; ready(); await load(); d.querySelector('#c2-em-list').innerHTML = rows(); }
          catch (err) { toast(err.message); }
        });
        d.addEventListener('click', async e => {
          const b = e.target.closest('[data-c2-del]'); if (!b) return;
          try { await C.api('/chan2/emoji/' + encodeURIComponent(b.dataset.c2Del), { method: 'DELETE' }); toast(T('Removed')); await load(); d.querySelector('#c2-em-list').innerHTML = rows(); } catch (err) { toast(err.message); }
        });
      },
    });
  }

  // =====================================================================
  // Status: active / away / do not disturb, a custom status, auto-away
  // =====================================================================
  const myMember = () => memberOf(meId());
  const presence = () => (st.status && st.status.presence) || 'online';
  const dndOn = () => { const m = myMember(); return (m && m.state === 'dnd') || presence() === 'dnd'; };
  let autoSet = false, lastAct = Date.now();
  const untilOf = v => { if (v === null || v === undefined || v === '' || v === 'off') return null; if (v === '1h') return new Date(Date.now() + 3600_000).toISOString(); if (v === 'tomorrow') { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0); return d.toISOString(); } const t = v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : null; };
  async function setMine(o = {}) {
    const body = {};
    if (o.kind) { body.kind = o.kind; body.until = untilOf(o.until); if (o.auto) body.auto = true; }
    if ('text' in o || 'emoji' in o) { body.text = o.text || ''; body.emoji = o.emoji || null; body.clear = o.clear || 'never'; if (o.clear === 'today') { const d = new Date(); d.setHours(23, 59, 59, 0); body.statusUntil = d.toISOString(); } }
    const r = await C.api('/chan2/status', { method: 'PUT', body });
    st.status = r.status; if (o.kind && !o.auto) autoSet = false;
    document.dispatchEvent(new CustomEvent('tribe-status-mine', { detail: r.status }));
    return r.status;
  }
  const KIND = () => [['active', T('Active'), T('Shown when you are here'), 'online'], ['away', T('Away'), T('Shown as away'), 'idle'], ['dnd', T('Do not disturb'), T('No pop-ups, sounds or phone alerts'), 'dnd']];
  function openMine() {
    const m = myMember() || {}, p = (m.profile && m.profile.status) || {}, pr = presence(), kind = pr === 'dnd' ? 'dnd' : pr === 'idle' ? 'away' : 'active';
    const until = st.status && st.status.until;
    const fors = [['1h', T('For 1 hour')], ['tomorrow', T('Until tomorrow')], ['off', T('Until I turn it off')]];
    dialog(T('How you show up'), `<form class="c2-form c2-status">
      <div class="c2-kinds" role="radiogroup" aria-label="${esc(T('Status'))}">${KIND().map(([k, l, h, s]) => `<button type="button" role="radio" class="c2-kind ${kind === k ? 'on' : ''}" aria-checked="${kind === k}" data-c2-kind="${k}"><i class="pf-dot" data-state="${s}"></i><span><b>${esc(l)}</b><small>${esc(h)}</small></span></button>`).join('')}</div>
      <div class="c2-for ${kind === 'dnd' ? '' : 'hidden'}" id="c2-for" role="radiogroup" aria-label="${esc(T('For how long'))}">${fors.map(([v, l], i) => `<button type="button" role="radio" class="c2-chip ${(!until && v === 'off') || (until && i === 0) ? 'on' : ''}" data-c2-for="${v}" aria-checked="${(!until && v === 'off') || (until && i === 0)}">${esc(l)}</button>`).join('')}</div>
      ${until ? `<p class="c2-note" id="c2-until">${esc(T('Until {t}', { t: new Date(until).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) }))}</p>` : ''}
      <span class="eyebrow c2-eb">${esc(T('Custom status'))}</span>
      <div class="c2-strow"><input class="input c2-se" id="c2-se" maxlength="16" value="${esc(p.emoji || '')}" placeholder="🙂" aria-label="${esc(T('Status emoji'))}"><input class="input" id="c2-st" maxlength="80" value="${esc(p.text || '')}" placeholder="${esc(T('What are you up to?'))}" aria-label="${esc(T('Status text'))}"></div>
      <label class="c2-lbl"><span>${esc(T('Clear after'))}</span><select class="input" id="c2-clear">${[['never', T("Don't clear")], ['30m', T('30 minutes')], ['4h', T('4 hours')], ['today', T('Today')]].map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select></label>
      <label class="c2-check"><input type="checkbox" id="c2-auto" ${st.prefs.autoAway !== false ? 'checked' : ''}> ${esc(T('Set me away after 10 minutes without activity'))}</label>
      <div class="c2-acts">${p.text || p.emoji ? `<button type="button" class="btn" id="c2-st-clear">${esc(T('Clear status'))}</button>` : ''}<button type="submit" class="btn primary">${esc(T('Save'))}</button></div></form>`, {
      eyebrow: T('Status'), onReady: d => {
        let k = kind, f = until ? '1h' : 'off', touchedFor = false;
        d.addEventListener('click', e => {
          const kb = e.target.closest('[data-c2-kind]'); if (kb) { k = kb.dataset.c2Kind; d.querySelectorAll('[data-c2-kind]').forEach(x => { x.classList.toggle('on', x === kb); x.setAttribute('aria-checked', String(x === kb)); }); d.querySelector('#c2-for').classList.toggle('hidden', k !== 'dnd'); return; }
          const fb = e.target.closest('[data-c2-for]'); if (fb) { f = fb.dataset.c2For; touchedFor = true; d.querySelectorAll('[data-c2-for]').forEach(x => { x.classList.toggle('on', x === fb); x.setAttribute('aria-checked', String(x === fb)); }); }
        });
        const cl = d.querySelector('#c2-st-clear'); if (cl) cl.onclick = async () => { try { await setMine({ text: '', emoji: null }); closeDialog(); toast(T('Status cleared')); } catch (err) { toast(err.message); } };
        d.querySelector('form').addEventListener('submit', async e => {
          e.preventDefault();
          const text = d.querySelector('#c2-st').value.trim(), emoji = d.querySelector('#c2-se').value.trim(), auto = d.querySelector('#c2-auto').checked;
          try {
            const o = { kind: k };
            if (k === 'dnd') o.until = touchedFor || !until ? f : until;
            if (text !== (p.text || '') || emoji !== (p.emoji || '')) Object.assign(o, { text, emoji: emoji || null, clear: d.querySelector('#c2-clear').value });
            await setMine(o);
            if (auto !== (st.prefs.autoAway !== false)) { const r = await C.api('/chan2/prefs', { method: 'PUT', body: { autoAway: auto } }); st.prefs = r.prefs; }
            closeDialog(); toast(k === 'dnd' ? T('Do not disturb is on') : k === 'away' ? T('You show as away') : T('Saved'));
          } catch (err) { toast(err.message); }
        });
      },
    });
  }
  // auto-away: 10 minutes without a key, click or touch (and back to active on the next one)
  function idleCheck(nowMs = Date.now()) {
    if (!C.connected() || !meId() || st.prefs.autoAway === false) return;
    if (!autoSet && presence() === 'online' && nowMs - lastAct >= IDLE_MS) { autoSet = true; setMine({ kind: 'away', auto: true }).catch(() => { autoSet = false; }); }
  }
  function active() {
    lastAct = Date.now();
    if (autoSet && presence() === 'idle') { autoSet = false; setMine({ kind: 'active' }).catch(() => {}); }
  }
  ['keydown', 'pointerdown', 'touchstart', 'wheel'].forEach(k => addEventListener(k, active, { passive: true, capture: true }));
  let mvT = 0; addEventListener('mousemove', () => { const n = Date.now(); if (n - mvT > 5000) { mvT = n; active(); } }, { passive: true });
  setInterval(() => idleCheck(), 30_000);

  // =====================================================================
  // Settings: read receipts + auto-away (Privacy), tribe emoji (Workspace), old messages (Tribe & admin)
  // =====================================================================
  function sw(id, on, label) { return `<button type="button" class="toggle c2-sw" role="switch" id="${id}" aria-checked="${on}" aria-label="${esc(label)}"><span class="switch"></span></button>`; }
  const row = (t, h, ctl) => `<div class="set-row c2-set-row"><div class="set-l"><b>${esc(t)}</b><small>${esc(h)}</small></div><div class="set-c">${ctl}</div></div>`;
  function settingsPrivacy(el) {
    el.innerHTML = row(T('Send read receipts'), T('In private messages and small channels, people see "Seen by" under their latest message. Off: you don\'t send them and don\'t see others\'.'), sw('c2-rcpt', st.prefs.receipts !== false, T('Send read receipts')))
      + row(T('Away when idle'), T('Show as away after 10 minutes without activity'), sw('c2-autoaway', st.prefs.autoAway !== false, T('Away when idle')));
    el.querySelectorAll('.c2-sw').forEach(b => b.onclick = async () => {
      const on = b.getAttribute('aria-checked') !== 'true', key = b.id === 'c2-rcpt' ? 'receipts' : 'autoAway';
      try { const r = await C.api('/chan2/prefs', { method: 'PUT', body: { [key]: on } }); st.prefs = r.prefs; b.setAttribute('aria-checked', String(on)); loadSeen(); } catch (e) { toast(e.message); }
    });
  }
  function settingsEmoji(el) {
    el.innerHTML = row(T('Tribe emoji'), st.emoji.length ? T('{n} pictures anyone can use as :name:', { n: st.emoji.length }) : T('Add small pictures anyone can use as :name:'), `<button type="button" class="btn sm" id="c2-set-emoji">${esc(T('Manage'))}</button>`);
    el.querySelector('#c2-set-emoji').onclick = () => manageEmoji();
  }
  function settingsRetention(el) {
    if (!st.lead) { el.innerHTML = `<p class="c2-note">${esc(T('Leads choose how long messages stay.'))}</p>`; return; }
    const d = st.retention.tribe | 0;
    el.innerHTML = row(T('Delete messages older than'), d ? T('Every day, channel messages older than {n} days are deleted. Pinned messages stay.', { n: d }) : T('Off: messages stay until someone deletes them'), `<button type="button" class="btn sm" id="c2-set-ret">${esc(d ? T('{n} days', { n: d }) : T('Never'))}</button>`);
    el.querySelector('#c2-set-ret').onclick = () => retentionDialog(null);
  }
  function addSettings() {
    const S = window.TribeSettings; if (!S || !S.addSection) return;
    try {
      S.addSection('privacy', { id: 'c2-privacy', title: T('Read receipts and away'), render: settingsPrivacy });
      S.addSection('workspace', { id: 'c2-emoji', title: T('Tribe emoji'), render: settingsEmoji });
      S.addSection('admin', { id: 'c2-retention', title: T('Old messages'), render: settingsRetention });
    } catch (e) { console.error(e); }
  }

  // =====================================================================
  // live wiring
  // =====================================================================
  C.on('hello', () => { load(); addSettings(); });
  C.on('project', () => setTimeout(load, 50));
  C.on('ws', m => {
    if (!m) return;
    if (m.type === 'chan2-changed') load();
    if (m.type === 'chan2-read' && seen.ch === cur() && (m.ch === cur() || m.channel === cur())) { seen.seen = [...seen.seen.filter(x => x.id !== m.member), { id: m.member, at: m.at }]; drawSeen(); }
    if (m.type === 'chan2-status' && m.status) { st.status = m.status; document.dispatchEvent(new CustomEvent('tribe-status-mine', { detail: m.status })); }
    if (m.type === 'chat' || m.type === 'chat-update') soon(false);
    if (m.type === 'chan2-retention' && window.TribeApp && window.TribeApp.reloadChat && cur() === 'general') window.TribeApp.reloadChat();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) soon(false); });
  // a channel switch: dm.js rewrites the message box's placeholder; a reply opens or closes the reply bar
  function watchInput() {
    const inp = $('#chat-input'); if (!inp || inp.dataset.c2w) return; inp.dataset.c2w = '1';
    new MutationObserver(() => { if (cur() !== seen.ch) { lockCheck(true); soon(true); } }).observe(inp, { attributes: true, attributeFilter: ['placeholder'] });
    const form = $('#chat-form'); if (form) new MutationObserver(() => syncLock()).observe(form.parentNode, { subtree: true, attributes: true, attributeFilter: ['class'] });
  }
  const lists = new WeakSet();
  function watchLists() { for (const l of [$('#chat-list'), $('#dm-list')]) if (l && !lists.has(l)) { lists.add(l); new MutationObserver(() => soon(false)).observe(l, { childList: true }); } }
  setInterval(() => { watchInput(); watchLists(); if (cur() !== seen.ch && C.connected()) { lockCheck(true); soon(true); } }, 1000);

  window.TribeStatus = Object.assign(window.TribeStatus || {}, { setMine, openMine, dndOn, mine: () => ({ ...st.status }), _idleFor: ms => { lastAct = Date.now() - ms; idleCheck(); } });
  window.TribeChan2 = { load, state: () => st, listHtml, wire, ordered, group, menuHtml, menuAct, isAnnounce, emojiImg, customList, decorate: decorateAll, manageEmoji, retention: retentionDialog, seenNow: () => ({ ...seen }), reloadSeen: loadSeen };
})();

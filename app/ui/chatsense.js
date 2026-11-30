// Chat sensing (docs/CHAT-SENSING.md): when a new chat message implies an action, one quiet row of chips shows under
// it for readers who can act ("Report a bug", "Make a task", "Add to calendar", "Request this from Maya"…). Nothing
// posts or acts until a chip is tapped, and the host checks every tap again (server/chatsense.js). Works with no AI
// (rules in chatsense-core.js); when the tribe's AI is on and you may use it, it looks at a few unclear messages a minute.
// Quiet by design: at most one row per message, a per-channel limit, rows fade after 60 seconds, "Not like this" turns
// that chip off for you, ignored rows teach it too, and "Turn off chat suggestions" (here and in Settings) is yours.
// Public: window.TribeChatSense = { state, refresh, consider(channel, message), act(kind, msg, extra?), register(kind, { run }),
//   setMuted(on), clear() }. Each chip carries its intent kind (chip.intent, data-cs-kind on the button).
(function () {
  'use strict';
  const C = window.TribeClient, K = window.TribeChatSenseCore;
  if (!C || !K) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = (k, n = 15) => (window.TribeIcons ? window.TribeIcons.svg(k, n, 'cs-i') : '');
  const toast = (t, k) => window.TribeApp && window.TribeApp.toast(t, k);
  let FADE_MS = 60_000, GAP_MS = 20_000, WIN_MS = 10 * 60_000, WIN_MAX = 6;
  let st = null, loading = null;
  const rows = new Map();      // msgId -> { channel, chips, at, timer, touched }
  const byChan = new Map();    // channel -> [times rows were shown]
  const refineAt = [];
  const me = () => (C.state().me || {}).id;
  const members = () => (C.state().members || []).map(m => ({ id: m.id, name: m.name, role: m.role, owner: m.owner }));
  const isDm = ch => /^dm-/.test(String(ch || ''));

  function refresh() {
    if (!C.connected || !C.connected()) return Promise.resolve(st);
    if (loading) return loading;
    loading = C.api('/chatsense').then(r => { st = r; return st; }).catch(() => st).finally(() => { loading = null; });
    return loading;
  }
  C.on('hello', () => setTimeout(refresh, 300));
  C.on('project', () => { st = null; clear(); setTimeout(refresh, 200); });
  C.on('ws', m => { if (m && (m.type === 'approval' || m.type === 'groupstyle' || m.type === 'company')) { clearTimeout(refresh.t); refresh.t = setTimeout(refresh, 600); } });

  // ---------- quiet: one row per message, a limit per channel ----------
  function roomFor(ch) {
    const now = Date.now(), list = (byChan.get(ch) || []).filter(t => now - t < WIN_MS);
    byChan.set(ch, list);
    if (list.length >= WIN_MAX) return false;
    if (list.length && now - list[list.length - 1] < GAP_MS) return false;
    return true;
  }
  const textOf = m => (m && !m.deleted && !m.enc && !m.vote && !m.card && typeof m.text === 'string' ? m.text : '');
  function ctxFor(ch, mine) {
    return { reader: { id: me(), tier: st.tier, hasAI: !!st.myAI }, mine, group: st.group, aiHintsOnly: st.aiHintsOnly, waiting: st.waiting || [],
      off: (st.prefs && st.prefs.off) || [], weights: st.weights || {}, studio: { playtest: !!window.TribePreview, build: !!window.TribePublish }, dm: isDm(ch), aiOn: !!st.ai };
  }

  async function consider(ch, m) {
    if (!m || !m.id || rows.has(m.id)) return;
    if (!st) await refresh();
    if (!st || (st.prefs && st.prefs.muted) || st.tier === 'agent') return;
    const by = m.by, author = (C.state().members || []).find(x => x.id === by);
    if (!by || ['tribecode', 'flint', 'brain'].includes(by) || (author && author.role === 'agent')) return;   // people's words only
    const text = textOf(m); if (!text) return;
    const mine = by === me();
    let det = K.detect(text, { members: members() });
    let chips = K.chips(det, ctxFor(ch, mine));
    if (!chips.length && det.maybe && st.ai && !isDm(ch) && !mine) {   // unclear: the tribe's AI may look (a couple a minute from this device)
      const now = Date.now(); while (refineAt.length && now - refineAt[0] > 60_000) refineAt.shift();
      if (refineAt.length < 2) {
        refineAt.push(now);
        try { const r = await C.api('/chatsense/refine', { method: 'POST', body: { channel: ch, msgId: m.id } }); if (r && r.intents && r.intents.length) { det = { intents: r.intents, maybe: false }; chips = K.chips(det, ctxFor(ch, mine)); } } catch {}
      }
    }
    if (!chips.length || !roomFor(ch)) return;
    byChan.get(ch).push(Date.now());
    const row = { channel: ch, chips, det, text, at: Date.now(), touched: false, mine };
    rows.set(m.id, row);
    row.timer = setTimeout(() => fade(m.id, true), FADE_MS);
    attachAll(m.id);
  }

  // ---------- drawing ----------
  function html(id, row) {
    const cs = row.chips.map(c => `<button type="button" class="cs-chip" data-cs="${esc(c.id)}" data-cs-kind="${esc(c.intent)}">${ic(c.icon)}<span>${esc(c.label)}</span></button>`).join('');
    return `<div class="cs-row" role="group" aria-label="Suggestions for this message" data-cs-for="${esc(id)}">${cs}<button type="button" class="cs-more" aria-label="More about these suggestions" aria-expanded="false" title="More">${ic('more', 14)}</button></div>`;
  }
  function attach(el, id) {
    const row = rows.get(id); if (!row || !el || el.querySelector('.cs-row')) return;
    const mb = el.querySelector('.mb') || el, list = el.closest('.chat-list, #chat-list, .chat') || el.parentElement;
    const stick = list && list.scrollHeight - list.scrollTop - list.clientHeight < 120;   // reading the latest: the row stays in view
    mb.insertAdjacentHTML('beforeend', html(id, row));
    if (stick && list.scrollHeight > list.clientHeight) list.scrollTop = list.scrollHeight;
    const r = mb.querySelector('.cs-row');
    requestAnimationFrame(() => r && r.classList.add('in'));
  }
  function attachAll(id) { document.querySelectorAll(`.msg[data-id="${CSS.escape(id)}"]`).forEach(el => attach(el, id)); }
  // a message re-drawn (an edit, a reaction) keeps its row
  new MutationObserver(list => {
    if (!rows.size) return;
    for (const mu of list) for (const n of mu.addedNodes) {
      if (n.nodeType !== 1) continue;
      if (n.matches && n.matches('.msg[data-id]') && rows.has(n.dataset.id)) attach(n, n.dataset.id);
    }
  }).observe(document.body, { childList: true, subtree: true });

  function fade(id, ignored) {
    const row = rows.get(id); if (!row) return;
    clearTimeout(row.timer); rows.delete(id);
    if (ignored && !row.touched) for (const c of row.chips) C.api('/chatsense/feedback', { method: 'POST', body: { chip: c.id, verdict: 'ignored', msgId: id } }).catch(() => {});
    document.querySelectorAll(`.cs-row[data-cs-for="${CSS.escape(id)}"]`).forEach(r => { r.classList.remove('in'); r.classList.add('out'); setTimeout(() => r.remove(), 240); });
  }
  function clear() { for (const id of [...rows.keys()]) fade(id, false); }
  function done(id, say) {
    const row = rows.get(id); if (row) { clearTimeout(row.timer); rows.delete(id); }
    document.querySelectorAll(`.cs-row[data-cs-for="${CSS.escape(id)}"]`).forEach(r => {
      r.innerHTML = `<span class="cs-done" role="status">${ic('check', 14)}<span>${esc(say)}</span></span>`; r.classList.add('is-done');
      setTimeout(() => { r.classList.add('out'); setTimeout(() => r.remove(), 240); }, 4000);
    });
  }

  // ---------- taps ----------
  // ---------- the one dispatcher: every chip goes through act(kind, msg) ----------
  // kind: a chip id (bug, task, take, myai, calendar, request, assign, approve, askai, playtest, build, or one added with
  // register). msg: { id, channel, text?, intent? }. Returns { ok, say }. A later "Save to board" chip registers a
  // handler here and the row, the menu and the learning stay as they are.
  const HANDLERS = {
    playtest: async () => { if (window.TribePreview && window.TribePreview.open) window.TribePreview.open(); return { say: 'Opening the preview to try it.' }; },
    build: async () => { if (window.TribePublish) window.TribePublish.open(); return { say: 'Opening Publish to make a build.' }; },
  };
  const serverAct = (kind, msg, extra) => C.api('/chatsense/act', { method: 'POST', body: { chip: kind, channel: msg.channel, msgId: msg.id, waitingId: (st && st.waiting && st.waiting[0] && st.waiting[0].id) || '', ...extra } });
  async function act(kind, msg, extra = {}) {
    if (!msg || !msg.id) throw new Error('act(kind, { id, channel }) needs the message');
    const h = HANDLERS[kind], r = h ? await h(msg, extra) : await serverAct(kind, msg, extra);
    learn(msg.id, kind, 'used');
    if (kind === 'approve') refresh();
    return { ok: true, ...(r || {}) };
  }
  function register(kind, o) {   // o: { label, icon, run(msg, extra) -> { say } }; intents: which intent kinds offer it (later)
    if (!/^[a-z][\w-]{1,24}$/.test(kind) || !o || typeof o.run !== 'function') throw new Error('register(kind, { run })');
    HANDLERS[kind] = o.run;
  }
  async function run(id, chip, extra = {}) {
    const row = rows.get(id); if (!row) return;
    row.touched = true; clearTimeout(row.timer);
    const c = row.chips.find(x => x.id === chip); if (!c) return;
    if (chip === 'assign' && !extra.who) return pickOwner(id);
    const btns = document.querySelectorAll(`.cs-row[data-cs-for="${CSS.escape(id)}"] .cs-chip`); btns.forEach(b => { b.disabled = true; });
    try {
      const r = await act(chip, { id, channel: row.channel, text: row.text, intent: c.intent, slots: c.slots }, extra);
      done(id, r.say || 'Done.');
    } catch (e) {
      btns.forEach(b => { b.disabled = false; });
      toast(e.message || 'That did not work just now.', 'err');
    }
  }
  function learn(id, chip, verdict) { C.api('/chatsense/feedback', { method: 'POST', body: { chip, verdict, msgId: id } }).then(r => { if (r && r.off && st) st.prefs.off = r.off; }).catch(() => {}); }
  function pickOwner(id) {
    const row = rows.get(id); if (!row) return;
    const ppl = (C.state().members || []).filter(m => m.role !== 'agent' && m.role !== 'spectator').slice(0, 8);
    document.querySelectorAll(`.cs-row[data-cs-for="${CSS.escape(id)}"]`).forEach(r => {
      r.innerHTML = `<span class="cs-lbl">Give it to</span>${ppl.map(p => `<button type="button" class="cs-chip" data-cs-who="${esc(p.id)}">${esc(String(p.name || '').split(/\s+/)[0])}</button>`).join('')}<button type="button" class="cs-more" data-cs-back="1" aria-label="Back">${ic('x', 14)}</button>`;
      const b = r.querySelector('.cs-chip'); if (b) b.focus();
    });
  }
  function menu(id, btn) {
    const row = rows.get(id); if (!row) return;
    row.touched = true; clearTimeout(row.timer); row.timer = setTimeout(() => fade(id, false), FADE_MS);
    const r = btn.closest('.cs-row'), open = r.querySelector('.cs-menu');
    if (open) { open.remove(); btn.setAttribute('aria-expanded', 'false'); return; }
    btn.setAttribute('aria-expanded', 'true');
    r.insertAdjacentHTML('beforeend', `<div class="cs-menu" role="menu">${row.chips.map(c => `<button type="button" role="menuitem" data-cs-not="${esc(c.id)}">Not like this: ${esc(c.label)}</button>`).join('')}
      <button type="button" role="menuitem" data-cs-hide="1">Hide these</button><button type="button" role="menuitem" data-cs-off="1">Turn off chat suggestions</button></div>`);
    const f = r.querySelector('.cs-menu button'); if (f) f.focus();
  }
  async function setMuted(on) {
    try { const r = await C.api('/chatsense/prefs', { method: 'PUT', body: { muted: !!on } }); if (st) st.prefs = r.prefs; } catch (e) { toast(e.message, 'err'); }
    if (on) clear();
  }
  document.addEventListener('click', e => {
    const r = e.target.closest && e.target.closest('.cs-row'); if (!r) return;
    const id = r.dataset.csFor, b = e.target.closest('button'); if (!b) return;
    e.stopPropagation();
    if (b.dataset.cs) return run(id, b.dataset.cs);
    if (b.dataset.csWho) return run(id, 'assign', { who: b.dataset.csWho });
    if (b.dataset.csBack) { const row = rows.get(id); r.remove(); if (row) attachAll(id); return; }
    if (b.classList.contains('cs-more')) return menu(id, b);
    if (b.dataset.csNot) { const k = b.dataset.csNot; learn(id, k, 'notlike'); if (st) st.prefs.off = [...new Set((st.prefs.off || []).concat(k))]; toast('Got it. That one won’t come up for you again.'); fade(id, false); return; }
    if (b.dataset.csHide) return fade(id, true);
    if (b.dataset.csOff) { setMuted(true); toast('Chat suggestions are off. Turn them back on in Settings › Notifications.'); }
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const m = e.target.closest && e.target.closest('.cs-row'); if (!m) return;
    const mm = m.querySelector('.cs-menu'); if (mm) { mm.remove(); const b = m.querySelector('.cs-more'); if (b) { b.setAttribute('aria-expanded', 'false'); b.focus(); } }
  });

  // ---------- live messages only (history never grows chips) ----------
  C.on('chat', ({ channel, message }) => { setTimeout(() => consider(channel, message), 80); });

  // ---------- Settings › Notifications: your own switch ----------
  (function settingsRow(n = 0) {
    const S = window.TribeSettings; if (!S || !S.addSection) { if (n < 50) setTimeout(() => settingsRow(n + 1), 200); return; }
    try {
      S.addSection('notifications', { id: 'chatsense', title: 'Chat suggestions', render: async el => {
        await refresh();
        const on = !(st && st.prefs && st.prefs.muted), off = (st && st.prefs && st.prefs.off) || [];
        el.innerHTML = `<label class="cs-set"><input type="checkbox" id="cs-set-on" ${on ? 'checked' : ''}><span><b>Suggest actions under messages</b><small>Like “Make a task” or “Add to calendar”. Nothing happens until you tap one.</small></span></label>
          ${off.length ? `<div class="cs-set-off"><small>Turned off for you: ${off.map(k => esc((K.LABELS[k] || {}).label || k).replace('{name}', 'someone')).join(', ')}</small> <button type="button" class="btn sm" id="cs-set-reset">Bring them back</button></div>` : ''}`;
        el.querySelector('#cs-set-on').onchange = ev => setMuted(!ev.target.checked);
        const rb = el.querySelector('#cs-set-reset'); if (rb) rb.onclick = async () => { try { const r = await C.api('/chatsense/prefs', { method: 'PUT', body: { reset: true } }); st.prefs = r.prefs; rb.parentElement.remove(); } catch (e) { toast(e.message, 'err'); } };
      } });
    } catch {}
  })();

  window.TribeChatSense = { state: () => st, refresh, consider, act, register, setMuted, clear, rows: () => [...rows.keys()],
    tune: o => { if (o && o.gap != null) GAP_MS = +o.gap; if (o && o.fade != null) FADE_MS = +o.fade; if (o && o.max != null) WIN_MAX = +o.max; } };   // tests
})();

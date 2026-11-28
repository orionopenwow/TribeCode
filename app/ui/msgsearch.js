// Message search (p16). Ctrl K shows a Messages group with the top hits as you type; "See all results" opens the
// search view (full screen on phones) with filters: from, in, date, has (a link, a file, a picture) and mentions me.
// Each result shows the message with a line before and after and where it was said; clicking it opens that channel,
// loads older messages until it is there, scrolls to it and highlights it. The search button in a channel's header
// searches that channel.
//
// The server (server/msgsearch.js) searches what you can read. Private (end-to-end encrypted) DMs are only words on
// your own devices: this file opens them here, keeps their words in memory only (never stored, never sent), and
// searches them on this device. They show with a lock: "Private · found on this device".
//
// Public: window.TribeMsgSearch = { open({ q, in }), close(), jump(result), search(q, filters) }
(function () {
  'use strict';
  const C = () => window.TribeClient;
  const $ = s => document.querySelector(s);
  const T = (s, v) => (window.TribeI18n && window.TribeI18n.t ? window.TribeI18n.t(s, v) : s.replace(/\{(\w+)\}/g, (_, k) => (v && v[k] != null ? v[k] : '')));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ico = (n, s = 16) => (window.TribeIcons ? window.TribeIcons.svg(n, s) : '');
  const fold = s => String(s || '').normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase();
  const words = s => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const st = () => (C() && C().state()) || {};
  const meId = () => (st().me || {}).id || '';
  const member = id => (st().members || []).find(m => m.id === id) || null;
  const nameOf = id => (member(id) || {}).name || (id === 'tribecode' ? 'TribeCode' : T('someone'));
  const initials = n => String(n || '?').split(/\s+/).map(w => w[0] || '').join('').slice(0, 2).toUpperCase();
  const toast = m => window.TribeApp && window.TribeApp.toast && window.TribeApp.toast(m);
  const phone = () => matchMedia('(max-width: 820px)').matches;

  // ---------- private DMs: opened and searched on this device only ----------
  const local = new Map();   // channel -> { with, docs: Map(id -> { id, at, t, by, text, norm, toks }) }
  let localLoad = null;
  const docOf = (m, text) => ({ id: m.id, at: m.at, t: Date.parse(m.at) || 0, by: m.by, text, norm: fold(text).replace(/\s+/g, ' '), toks: [...new Set(words(text))] });
  async function addSealed(ch, m) {
    const E = window.TribeE2E; if (!E || !m || !m.enc || m.deleted) return;
    const v = await E.open(m, ch).catch(() => null);
    if (!v || v.s !== 'ok' || !v.text) return;
    let L = local.get(ch); if (!L) local.set(ch, L = { with: E.withOf(ch), docs: new Map() });
    L.docs.set(m.id, docOf(m, v.text));
  }
  function loadPrivate() {
    if (localLoad) return localLoad;
    if (!window.TribeE2E || !C() || !C().connected()) return Promise.resolve();
    localLoad = (async () => {
      let convs = []; try { convs = (await C().api('/dms')).conversations || []; } catch { localLoad = null; return; }
      for (const c of convs) {
        const peer = member(c.with); if (peer && peer.role === 'agent') continue;   // helper chats are never sealed
        let before = '', n = 0;
        while (n < 3000) {
          let page = []; try { page = (await C().api(`/chat/${encodeURIComponent(c.channel)}?limit=500${before ? '&before=' + encodeURIComponent(before) : ''}`)).messages || []; } catch { break; }
          for (const m of page) if (m.enc) await addSealed(c.channel, m);
          n += page.length; if (page.length < 500) break; before = page[0].id;
        }
      }
    })();
    return localLoad;
  }
  function searchLocal(f) {
    const ws = words(f.q.replace(/"/g, ' ')), phrase = fold(f.q).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (!ws.length) return [];
    const meName = fold((st().me || {}).name || ''), out = [];
    for (const [ch, L] of local) {
      if (f.in && f.in !== ch) continue;
      for (const d of L.docs.values()) {
        if (!ws.every((w, k) => d.toks.includes(w) || (k === ws.length - 1 && d.toks.some(t => t.startsWith(w))) || d.norm.includes(w))) continue;
        if (f.from && d.by !== f.from) continue;
        if ((f.after && d.t < Date.parse(f.after)) || (f.before && d.t > Date.parse(f.before))) continue;
        if (f.has && (f.has !== 'link' || !/\bhttps?:\/\/\S|\bwww\.\S/i.test(d.text))) continue;
        if (f.mentions && !(meName && d.norm.includes('@' + meName.split(' ')[0]))) continue;
        out.push({ id: d.id, ch, kind: 'dm', with: L.with, chName: nameOf(L.with), at: d.at, by: d.by, text: d.text, priv: true, tier: phrase && d.norm.includes(phrase) ? 2 : ws.every(w => d.toks.includes(w)) ? 1 : 0 });
      }
    }
    return out.sort((a, b) => b.tier - a.tier || (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0)).slice(0, 50);
  }
  function hookLive() {
    if (!C() || hookLive.done) return; hookLive.done = true;
    C().on('chat', ({ channel, message }) => { if (localLoad && message && message.enc) addSealed(channel, message); });
    C().on('ws', m => { if (m && m.type === 'chat-update' && m.message && local.has(m.channel)) { const L = local.get(m.channel); if (m.message.deleted) L.docs.delete(m.message.id); else if (m.message.enc) { L.docs.delete(m.message.id); addSealed(m.channel, m.message); } } });
    C().on('hello', () => { localLoad = null; local.clear(); });
  }

  // ---------- one search: the server's results and this device's private ones ----------
  const qs = f => Object.entries({ q: f.q, from: f.from, in: f.in, after: f.after, before: f.before, has: f.has, mentions: f.mentions ? '1' : '', offset: f.offset || '', limit: f.limit || 20, scopes: f.scopes ? '1' : '' })
    .filter(([, v]) => v !== '' && v != null).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
  async function search(f) {
    const r = C() && C().connected() ? await C().api('/msgsearch?' + qs(f)) : { results: [], total: 0, more: false };
    if (!f.offset && f.q && (!f.in || /^dm-/.test(f.in)) && !(f.has && f.has !== 'link')) {
      await Promise.race([loadPrivate(), wait(f.quick ? 250 : 4000)]);
      const mine = searchLocal(f);
      if (mine.length) { r.results = [...mine.filter(x => x.tier === 2), ...r.results, ...mine.filter(x => x.tier !== 2)].slice(0, Math.max(r.results.length, f.limit || 20) + mine.length); r.total += mine.length; }
    }
    return r;
  }

  // ---------- drawing a result ----------
  // Marks the searched words in the original text, accents and case folded ("cafe" marks "Café").
  function marked(text, ws) {
    text = String(text || '');
    if (!ws.length) return esc(text);
    let f = ''; const map = [];
    [...text].forEach((ch, i, arr) => { const k = fold(ch); for (let j = 0; j < k.length; j++) { f += k[j]; map.push(i); } });
    const chars = [...text], on = new Array(chars.length).fill(false);
    for (const w of ws) { let at = 0; while (w && (at = f.indexOf(w, at)) >= 0) { for (let j = at; j < at + w.length; j++) on[map[j]] = true; at += w.length; } }
    let out = '', open = false;
    chars.forEach((ch, i) => { if (on[i] && !open) { out += '<mark>'; open = true; } if (!on[i] && open) { out += '</mark>'; open = false; } out += esc(ch); });
    return out + (open ? '</mark>' : '');
  }
  function when(at) {
    const d = new Date(at), now = new Date();
    if (isNaN(d)) return '';
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return d.toLocaleDateString([], d.getFullYear() === now.getFullYear() ? { month: 'short', day: 'numeric' } : { year: 'numeric', month: 'short', day: 'numeric' });
  }
  const whereOf = r => (r.kind === 'dm' ? nameOf(r.with) : '#' + r.chName) + (r.kind !== 'dm' && r.projectName && (st().projects || []).length > 1 ? ' · ' + r.projectName : '');
  function rowHtml(r, i, ws) {
    const m = member(r.by), color = (m && m.color) || 'var(--peer)';
    const ctx = c => (c ? `<p class="ms-ctx"><b>${esc(nameOf(c.by))}</b> ${esc(c.text)}</p>` : '');
    return `<div class="ms-row" role="button" tabindex="0" data-i="${i}" data-id="${esc(r.id)}">
      <div class="ms-where">${ico(r.kind === 'dm' ? 'chat' : 'list', 13)}<span class="ms-ch">${esc(whereOf(r))}</span>${r.priv ? `<span class="ms-priv">${ico('lock', 12)}${esc(T('Private · found on this device'))}</span>` : ''}<time>${esc(when(r.at))}</time></div>
      ${ctx(r.prev)}
      <div class="ms-hit"><span class="ms-av" style="background:${esc(color)}" aria-hidden="true">${esc(initials(nameOf(r.by)))}</span><div class="ms-msg"><b>${esc(nameOf(r.by))}</b><p>${marked(r.text, ws)}</p></div></div>
      ${ctx(r.next)}
    </div>`;
  }

  // ---------- the search view ----------
  let view = null, F = null, results = [], total = 0, more = false, seq = 0, scopes = null;
  function people() { return (st().members || []).filter(m => m.role !== 'spectator').sort((a, b) => (a.role === 'agent') - (b.role === 'agent') || a.name.localeCompare(b.name)); }
  function inOptions() {
    const cur = C() && C().project ? C().project() : null, rows = scopes || [];
    const byP = new Map(); for (const s of rows) if (s.kind !== 'dm') { if (!byP.has(s.project)) byP.set(s.project, { name: s.projectName, list: [] }); byP.get(s.project).list.push(s); }
    let h = `<option value="">${esc(T('Everywhere'))}</option>`;
    for (const [pid, p] of byP) {
      h += `<optgroup label="${esc(p.name)}">${byP.size > 1 ? `<option value="p:${esc(pid)}">${esc(T('All of {project}', { project: p.name }))}</option>` : ''}${p.list.map(s => `<option value="${esc(s.kind === 'general' && pid === cur ? 'general' : s.ch)}">#${esc(s.name)}</option>`).join('')}</optgroup>`;
    }
    const dmsRows = rows.filter(s => s.kind === 'dm');
    if (dmsRows.length) h += `<optgroup label="${esc(T('Direct messages'))}">${dmsRows.map(s => `<option value="${esc(s.ch)}">${esc(s.name)}</option>`).join('')}</optgroup>`;
    return h;
  }
  function build() {
    const el = document.createElement('div');
    el.id = 'ms-view'; el.className = 'ms-layer'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', T('Search messages'));
    el.innerHTML = `<div class="ms-card">
      <div class="ms-top">${ico('search', 18)}<input id="ms-q" type="search" autocomplete="off" enterkeyhint="search" placeholder="${esc(T('Search messages'))}" aria-label="${esc(T('Search messages'))}"><button type="button" class="ms-x" id="ms-close" aria-label="${esc(T('Close'))}" title="${esc(T('Close'))}">${ico('x', 18)}</button></div>
      <div class="ms-filters" role="group" aria-label="${esc(T('Filters'))}">
        <label class="ms-f"><span>${esc(T('From'))}</span><select id="ms-from"><option value="">${esc(T('Anyone'))}</option>${people().map(m => `<option value="${esc(m.id)}">${esc(m.name)}${m.role === 'agent' ? ' · ' + esc(T('AI helper')) : ''}</option>`).join('')}</select></label>
        <label class="ms-f"><span>${esc(T('In'))}</span><select id="ms-in">${inOptions()}</select></label>
        <label class="ms-f"><span>${esc(T('Date'))}</span><select id="ms-date"><option value="">${esc(T('Any time'))}</option><option value="1">${esc(T('Today'))}</option><option value="7">${esc(T('Past week'))}</option><option value="30">${esc(T('Past month'))}</option><option value="custom">${esc(T('Pick dates…'))}</option></select></label>
        <span class="ms-dates" id="ms-dates" hidden><input type="date" id="ms-after" aria-label="${esc(T('From date'))}"><span aria-hidden="true">–</span><input type="date" id="ms-before" aria-label="${esc(T('To date'))}"></span>
        <label class="ms-f"><span>${esc(T('Has'))}</span><select id="ms-has"><option value="">${esc(T('Anything'))}</option><option value="link">${esc(T('A link'))}</option><option value="file">${esc(T('A file'))}</option><option value="image">${esc(T('A picture'))}</option></select></label>
        <button type="button" class="ms-chip" id="ms-mine" aria-pressed="false">@ ${esc(T('Mentions me'))}</button>
      </div>
      <div class="ms-body" id="ms-body">
        <div class="ms-head"><span class="eyebrow">${esc(T('Messages'))}</span><h2 id="ms-count"></h2></div>
        <div id="ms-list" class="ms-list" aria-live="polite"></div>
        <button type="button" class="btn ms-more" id="ms-more" hidden>${esc(T('Show more'))}</button>
      </div></div>`;
    document.body.appendChild(el);
    el.addEventListener('click', e => { if (e.target === el) close(); });
    el.querySelector('#ms-close').onclick = close;
    let tm = 0;
    el.querySelector('#ms-q').addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(run, 180); });
    el.querySelector('#ms-q').addEventListener('keydown', e => { if (e.key === 'Enter') { clearTimeout(tm); run(); } });
    for (const id of ['ms-from', 'ms-in', 'ms-has', 'ms-after', 'ms-before']) el.querySelector('#' + id).addEventListener('change', () => run());
    el.querySelector('#ms-date').addEventListener('change', e => { el.querySelector('#ms-dates').hidden = e.target.value !== 'custom'; run(); });
    el.querySelector('#ms-mine').onclick = e => { const b = e.currentTarget; b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')); run(); };
    el.querySelector('#ms-more').onclick = () => run(true);
    el.querySelector('#ms-list').addEventListener('click', e => { const r = e.target.closest('.ms-row'); if (r) jump(results[+r.dataset.i]); });
    el.querySelector('#ms-list').addEventListener('keydown', e => { const r = e.target.closest('.ms-row'); if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); jump(results[+r.dataset.i]); } });
    el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } });
    return el;
  }
  const day = (d, end) => { const x = new Date(d + 'T00:00:00'); if (end) x.setHours(23, 59, 59, 999); return isNaN(x) ? '' : x.toISOString(); };
  function filters() {
    const v = id => view.querySelector('#' + id).value, date = v('ms-date');
    let after = '', before = '';
    if (date === 'custom') { after = v('ms-after') ? day(v('ms-after')) : ''; before = v('ms-before') ? day(v('ms-before'), true) : ''; }
    else if (date) { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (+date - 1)); after = d.toISOString(); }
    return { q: v('ms-q').trim(), from: v('ms-from'), in: v('ms-in'), has: v('ms-has'), after, before, mentions: view.querySelector('#ms-mine').getAttribute('aria-pressed') === 'true' };
  }
  async function run(next) {
    if (!view) return;
    const f = filters(), my = ++seq, list = view.querySelector('#ms-list');
    const any = f.q || f.from || f.has || f.after || f.before || f.mentions || f.in;
    if (!next) { results = []; F = f; }
    if (!any) { view.querySelector('#ms-count').textContent = T('Type a word to search'); list.innerHTML = ''; view.querySelector('#ms-more').hidden = true; return; }
    if (!next) view.querySelector('#ms-count').textContent = T('Searching…');
    let r;
    try { r = await search({ ...F, offset: next ? results.filter(x => !x.priv).length : 0, limit: 20 }); } catch (e) { if (my === seq) { view.querySelector('#ms-count').textContent = e.message || T('Search is not available right now.'); } return; }
    if (my !== seq) return;
    const seen = new Set(results.map(x => x.ch + '/' + x.id));
    results = [...results, ...r.results.filter(x => !seen.has(x.ch + '/' + x.id))]; total = r.total; more = !!r.more;
    const ws = words(F.q.replace(/\b(from|in|has|mentions):\S+/gi, ''));
    view.querySelector('#ms-count').textContent = total === 1 ? T('1 result') : T('{n} results', { n: total });
    list.innerHTML = results.length ? results.map((x, i) => rowHtml(x, i, ws)).join('')
      : (window.TribeUI ? window.TribeUI.emptyHTML({ kind: 'no-results', bare: true, title: 'Nothing matches', line: 'Try another word, or fewer filters.', how: false }) : `<p class="faint">${esc(T('Nothing matches'))}</p>`);
    view.querySelector('#ms-more').hidden = !more;
  }
  async function open(o = {}) {
    hookLive();
    if (window.TribePalette) window.TribePalette.close();
    if (view) view.remove();
    view = build(); document.body.classList.add('ms-open');
    const q = view.querySelector('#ms-q'); q.value = o.q || '';
    try { scopes = (await C().api('/msgsearch?scopes=1')).scopes || []; } catch { scopes = scopes || []; }
    if (!view) return;
    const sel = view.querySelector('#ms-in'); sel.innerHTML = inOptions();
    if (o.in) { if (![...sel.options].some(x => x.value === o.in)) sel.insertAdjacentHTML('beforeend', `<option value="${esc(o.in)}">${esc(o.inName || o.in)}</option>`); sel.value = o.in; }
    q.focus(); run();
  }
  function close() { if (view) view.remove(); view = null; document.body.classList.remove('ms-open'); seq++; }

  // ---------- jump to the exact message ----------
  const listOf = r => (r.kind === 'general' ? $('#chat-list') : $('#dm-list'));
  const find = (list, id) => list && list.querySelector(`.msg[data-id="${CSS.escape(id)}"]`);
  async function until(fn, ms = 6000) { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await wait(80); } return null; }
  function flash(id) {
    let n = 0;
    const tick = () => {
      const el = document.querySelector(`.chat:not(.hidden) .msg[data-id="${CSS.escape(id)}"]`); if (!el) return;
      el.classList.add('ms-found');
      if (n === 0 || n === 3) el.scrollIntoView({ block: 'center', behavior: 'auto' });
      if (++n < 8) setTimeout(tick, 150); else setTimeout(() => { const e2 = document.querySelector(`.msg[data-id="${CSS.escape(id)}"]`); if (e2) e2.classList.remove('ms-found'); }, 4500);
    };
    tick();
  }
  async function jump(r) {
    if (!r) return;
    close(); if (window.TribePalette) window.TribePalette.close();
    const A = window.TribeApp, D = window.TribeDM, X = window.TribeChatX;
    if (r.project && C().project && C().project() !== r.project) { await C().switchProject(r.project); await wait(900); }
    if (A && A.show) A.show('chat');
    if (D) { if (r.kind === 'general') D.back(); else if (r.kind === 'channel') D.openChannel(r.ch); else if (r.with) D.open(r.with); }
    const list = await until(() => { const l = listOf(r); return l && !l.classList.contains('hidden') && !l.classList.contains('from-cache') && l.querySelector('.msg[data-id]') ? l : null; });
    if (!list) return toast(T("That message couldn't be opened."));
    for (let page = 0; page < 60 && !find(list, r.id); page++) {
      const first = list.querySelector('.msg[data-id]:not([data-id=""])'); if (!first) break;
      const firstId = first.dataset.id;
      // Older pages go in above the first message (under "Load earlier messages" when #general shows it)
      let msgs = []; try { msgs = (await C().api(`/chat/${r.kind === 'general' ? 'general' : encodeURIComponent(r.ch)}?limit=200&before=${encodeURIComponent(firstId)}`)).messages || []; } catch { break; }
      if (!msgs.length) { const mb = r.kind === 'general' && $('#chat-more'); if (mb) mb.remove(); break; }
      const ch = r.kind === 'general' ? 'general' : r.ch;
      msgs.forEach(m => X.seen && X.seen(m, ch));
      first.insertAdjacentHTML('beforebegin', msgs.map(m => X.html(m, ch)).join(''));
      if (X.regroup) X.regroup(list);
    }
    if (!find(list, r.id)) return toast(T("That message isn't there any more."));
    flash(r.id);
  }

  // ---------- Ctrl K: the Messages group ----------
  let pq = '', pres = [], ptm = 0, pseq = 0;
  function paletteItems(q) {
    q = String(q || '').trim();
    if (q.length < 2 || !C() || !C().connected()) { pq = ''; pres = []; return []; }
    if (q !== pq) {
      pq = q; clearTimeout(ptm);
      const my = ++pseq;
      ptm = setTimeout(async () => {
        hookLive();
        let r; try { r = await search({ q, limit: 4, quick: true }); } catch { return; }
        if (my !== pseq) return;
        pres = r.results.slice(0, 4); pres.total = r.total; pres.q = q;
        if (window.TribePalette && window.TribePalette.refresh && $('#palette') && !$('#palette').classList.contains('hidden')) window.TribePalette.refresh();
      }, 160);
    }
    if (!pres.q || !q.toLowerCase().startsWith(pres.q.toLowerCase())) return [];   // the last answer while the next one comes
    const items = pres.map((r, i) => ({ kind: 'Message', group: 'Messages', label: `${nameOf(r.by)}: ${String(r.text).replace(/\s+/g, ' ').slice(0, 90)}`, hint: `${whereOf(r)} · ${when(r.at)}`, icon: 'i-chat', score: 30 - i, run: () => jump(r) }));
    items.push({ kind: 'Message', group: 'Messages', label: T('See all results for “{q}”', { q }), hint: pres.total > 4 ? T('{n} results', { n: pres.total }) : '', icon: 'i-search', score: 25, run: () => open({ q }) });
    return items;
  }

  // ---------- the search button in a channel's header ----------
  function headButton() {
    const acts = document.querySelector('#chat-head .cb-acts'); if (!acts || acts.querySelector('[data-ms-chan]')) return;
    acts.insertAdjacentHTML('afterbegin', `<button type="button" class="cb-btn" data-ms-chan title="${esc(T('Search this channel'))}" aria-label="${esc(T('Search this channel'))}">${ico('search', 20)}</button>`);
  }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-ms-chan]'); if (!b) return;
    const D = window.TribeDM, ch = D ? D.current() : 'general', peer = /^dm-/.test(ch) && window.TribeE2E ? window.TribeE2E.withOf(ch) : null;
    const name = ch === 'general' ? '#general' : peer ? nameOf(peer) : '#' + (((window.TribeChannels && window.TribeChannels.get(ch)) || {}).name || ch);
    open({ in: ch, inName: name });
  });

  function boot() {
    if (window.TribePalette && window.TribePalette.register) window.TribePalette.register(paletteItems);
    (window.TribePaletteActions = window.TribePaletteActions || []).push(() => [{ kind: 'Action', label: T('Search messages'), keys: 'find search messages chat words history', icon: 'i-search', run: () => open({}) }]);
    const v = $('#view-chat'); if (v) { new MutationObserver(headButton).observe(v, { childList: true, subtree: true }); headButton(); }
    hookLive();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  window.TribeMsgSearch = { open, close, jump, search, _local: local };
})();

// What kind of group (feat/tribetype, docs/TRIBE-TYPE-RESEARCH.md). One compact row of five chips on the create sheet's
// first step (tribenew.js), Friends picked from the start so the default path is unchanged:
//   Friends · Game studio · Class · Company · Open project
// Each one sets, in one go on the server (POST /api/groupstyle/type, server/groupstyle.js): how the group decides, who
// can change the main version (server/living.js), what AI helpers do, the group's words and its starting roles. A one-line
// summary under the chips says what the choice means. Customize › Roles shows the roles that kind starts with, to rename
// or add to. The same chips sit at the top of "How we decide" (groupstyle.js), the one place to change it later.
// A tribe made in this browser keeps the choice here and sends it once the tribe is online (flush()).
//   window.TribeType = { TYPES, get(id), chips(sel, o), wire(root, onPick), rolesBox(st), wireRoles(root, st, redraw),
//                        apply(st, { server, token }), flush(), type() }
(function () {
  'use strict';
  const C = () => window.TribeClient;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const T = s => (window.TribeI18n && window.TribeI18n.t ? window.TribeI18n.t(s, s) || s : s);
  const ico = (n, s) => (window.TribeIcons && window.TribeIcons.svg ? window.TribeIcons.svg(n, s || 16) : '');
  const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };
  const solo = () => !!(window.TribeOffline && window.TribeOffline.solo && window.TribeOffline.solo());
  const PEND = 'tribecode.tribetype.pending';
  // The same five as server/groupstyle.js TYPES (the server is the truth once a tribe exists; these draw the chips first).
  const TYPES = [
    { id: 'friends', name: 'Friends', icon: 'people', line: 'Everyone can add to the main version. AI helpers ask first.', roles: [] },
    { id: 'studio', name: 'Game studio', icon: 'game', line: 'The director and programmers add to the main version. Other changes wait for an OK.', roles: ['Programmer', 'Artist', 'Designer', 'Tester'] },
    { id: 'class', name: 'Class', icon: 'academy', line: 'The teacher OKs changes to the main version. AI helpers give hints only.', roles: ['Class helper'] },
    { id: 'company', name: 'Company', icon: 'company', line: 'Leads add to the main version. Each role looks after its own part.', roles: ['Product', 'Engineering', 'Design', 'Marketing'] },
    { id: 'open', name: 'Open project', icon: 'globe', line: 'Anyone can suggest a change. Every change needs an OK first.', roles: [] },
  ];
  const get = id => TYPES.find(t => t.id === id) || TYPES[0];

  // ---------- the chips ----------
  // o.id: the radiogroup's id prefix; o.label: the visible question (false: none)
  function chips(sel, o = {}) {
    const p = o.id || 'tt', cur = get(sel);
    return `<div class="tt" id="${p}">${o.label === false ? '' : `<span class="ph-lab tt-lab" id="${p}-l">${esc(T('What kind of group?'))}</span>`}
      <div class="tt-row" role="radiogroup" aria-labelledby="${p}-l"${o.label === false ? ` aria-label="${esc(T('What kind of group?'))}"` : ''}>${TYPES.map(t => `<button type="button" class="tt-chip" role="radio" data-tt="${t.id}" aria-checked="${t.id === cur.id}"${o.disabled ? ' disabled' : ''}>${ico(t.icon, 16)}<span>${esc(T(t.name))}</span></button>`).join('')}</div>
      <p class="tt-line" id="${p}-line" aria-live="polite">${esc(T(cur.line))}</p></div>`;
  }
  function wire(root, onPick) {
    if (!root) return;
    root.querySelectorAll('[data-tt]').forEach(b => b.onclick = () => {
      root.querySelectorAll('[data-tt]').forEach(x => x.setAttribute('aria-checked', String(x === b)));
      const line = root.querySelector('.tt-line'); if (line) line.textContent = T(get(b.dataset.tt).line);
      if (onPick) onPick(b.dataset.tt);
    });
  }

  // ---------- Customize › Roles (the create sheet, before the tribe exists) ----------
  // st.type, st.roles (null: the kind's own; else [{ from, name }] as edited)
  const rolesOf = st => st.roles || get(st.type).roles.map(n => ({ from: n, name: n }));
  function rolesBox(st, dis) {
    const list = rolesOf(st);
    return `<div class="tt-roles" id="tt-roles"><span class="ph-lab" id="tt-roles-l">${esc(T('Roles'))} <span class="tn-opt">${esc(T(get(st.type).name))}</span></span>
      ${list.length ? `<ul class="tt-rl" aria-labelledby="tt-roles-l">${list.map((r, i) => `<li><input class="input" data-tt-role="${i}" maxlength="40" value="${esc(r.name)}" aria-label="${esc(T('Role name'))}"${dis ? ' disabled' : ''}></li>`).join('')}</ul>`
        : `<p class="tn-hint">${esc(T('No roles to start with. Everyone does a bit of everything.'))}</p>`}
      <button type="button" class="btn sm" id="tt-role-add"${dis || list.length >= 12 ? ' disabled' : ''}>${ico('plus', 14)}${esc(T('Add a role'))}</button></div>`;
  }
  function wireRoles(root, st, redraw) {
    const box = root && root.querySelector('#tt-roles'); if (!box) return;
    box.querySelectorAll('[data-tt-role]').forEach(i => i.oninput = () => { st.roles = rolesOf(st).map(r => ({ ...r })); st.roles[Number(i.dataset.ttRole)].name = i.value; });
    const add = box.querySelector('#tt-role-add');
    if (add) add.onclick = () => { st.roles = [...rolesOf(st).map(r => ({ ...r })), { from: '', name: '' }]; redraw(); const l = document.querySelectorAll('#tt-roles [data-tt-role]'); if (l.length) l[l.length - 1].focus(); };
  }

  // ---------- Customize › Who decides (feat/permstyles): the same ladder as "How we decide", before anyone joined ----------
  // st.ladder: null = the kind's own step (decideladder-core.js TYPE_STEP), else the one picked here
  const ladderOf = st => st.ladder || (window.TribeLadderCore ? window.TribeLadderCore.forType(st.type) : null);
  function ladderBox(st, dis) {
    const TL = window.TribeLadder, L = ladderOf(st); if (!TL || !L) return '';
    return `<div class="tt-ladder" id="tt-ladder"><span class="ph-lab">${esc(T('Who decides'))} <span class="tn-opt">${esc(T(get(st.type).name))}</span></span>${TL.html(L, { id: 'tt-dl', people: [], disabled: dis, fine: false })}</div>`;
  }
  function wireLadder(root, st) {
    const box = root && root.querySelector('#tt-ladder'); if (!box || !window.TribeLadder) return;
    const L = ladderOf(st);
    window.TribeLadder.wire(box.querySelector('#tt-dl'), L, { id: 'tt-dl', people: [], fine: false, onChange: x => { st.ladder = x; } });
  }

  // ---------- sending the choice ----------
  async function call(path, opt, o) {
    if (o && o.server) {
      const r = await fetch(o.server.replace(/\/+$/, '') + '/api' + path, { method: opt.method || 'GET', headers: { 'Content-Type': 'application/json', ...(o.token ? { Authorization: 'Bearer ' + o.token } : {}) }, body: opt.body ? JSON.stringify(opt.body) : undefined });
      const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || String(r.status)); return d;
    }
    return C().api(path, opt);
  }
  // { type, roles } -> the server in one call: the kind, then the role names as edited (renames and new ones)
  async function send(want, o) {
    const v = await call('/groupstyle/type', { method: 'POST', body: { type: want.type, ...(want.roles ? { roles: want.roles } : {}), ...(want.ladder ? { ladder: want.ladder } : {}) } }, o);
    if (window.TribeGroupStyle && window.TribeGroupStyle.load && !(o && o.server)) window.TribeGroupStyle.load();
    return v;
  }
  // Called by the create sheet once the tribe is made. Nothing touched: nothing sent (Friends is what a tribe already is).
  async function apply(st, o = {}) {
    if (!st || !st.fresh || (!st.typeTouched && !st.roles && !st.ladder)) return null;
    const want = { type: st.type, roles: st.roles ? st.roles.filter(r => r.from || String(r.name || '').trim()) : null, ladder: st.ladder || null, tribe: st.name, at: Date.now() };   // feat/permstyles: Customize › Who decides
    if (o.server && o.token) return send(want, o);
    if (o.live) return send(want);
    lsSet(PEND, JSON.stringify(want));   // kept in this browser: it goes along once the tribe is online
    return null;
  }
  let flushing = false;
  async function flush() {
    let want = null; try { want = JSON.parse(lsGet(PEND) || 'null'); } catch {}
    const c = C(); if (!want || flushing || !c || !c.connected || !c.connected() || solo()) return;
    const s = (c.state && c.state()) || {};
    if ((s.me || {}).role !== 'host') return;
    if (want.tribe && s.tribe && s.tribe.name && s.tribe.name !== want.tribe) { if (Date.now() - (want.at || 0) > 30 * 864e5) lsSet(PEND, null); return; }   // another tribe: wait for the right one
    flushing = true;
    try { await send(want); lsSet(PEND, null); } catch {} finally { flushing = false; }
  }
  const type = () => { const v = window.TribeGroupStyle && window.TribeGroupStyle.view && window.TribeGroupStyle.view(); return (v && v.type) || 'friends'; };
  // "Make it permanent" on the create sheet's last step, after the reload into the new tribe: the guide opens there.
  function after() {
    let then = null; try { then = sessionStorage.getItem('tribecode.tribenew.then'); } catch {}
    if (then !== 'permalink') return;
    let n = 0;
    const t = () => {
      const c = C();
      if (c && c.connected && c.connected() && !solo() && window.TribePermalink) { try { sessionStorage.removeItem('tribecode.tribenew.then'); } catch {} setTimeout(() => window.TribePermalink.open(), 500); return; }
      if (n++ < 80) setTimeout(t, 250);
    };
    t();
  }
  const boot = () => { const c = C(); if (!c || !c.on) return setTimeout(boot, 300); c.on('hello', () => setTimeout(flush, 400)); flush(); after(); };
  boot();
  window.TribeType = { TYPES, get, chips, wire, rolesBox, wireRoles, ladderBox, wireLadder, apply, flush, type, send };
})();

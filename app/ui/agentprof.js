// Agents in chat (feat/p15-agents-chat): Flint and each person's AI agents show up in chat as themselves, never as people.
//   * Rendering helpers chatx.js calls: avatar(id) (Flint's pixel face; an agent's uploaded picture, office character
//     or monogram on its colour), tags(id) (a flat role pill in the agent's colour and a small "AI" tag), color(id).
//   * The Agent profile sheet: open(id). Click an agent's name or avatar in chat, "Edit profile" on its desk card in
//     Agents & office, or Settings › Plan & AI › AI helpers. Its owner (or the host or an admin) edits the name, picture,
//     role label, colour (palette or a hex with a contrast check on dark and light), short bio and the channels it may
//     speak in; everyone else reads it. A bottom sheet on phones. Server: server/agentprof.js (/api/agentprofile).
//   * Live: a change redraws that agent's chat lines (and the office follows the name, colour and look).
//   window.TribeAgentProf = { avatar, tags, color, isAI, owner, open, close, handles }
(function () {
  'use strict';
  const C = window.TribeClient; if (!C) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const T = (s, v) => { let t = window.TribeI18n && window.TribeI18n.t ? window.TribeI18n.t(s, s) || s : s; if (v) for (const k in v) t = t.split('{' + k + '}').join(v[k]); return t; };
  const toast = m => window.TribeApp && window.TribeApp.toast && window.TribeApp.toast(m);
  const isPhone = () => matchMedia('(max-width: 820px)').matches;
  const members = () => C.state().members || [];
  const member = id => members().find(m => m.id === id) || null;
  const meId = () => (C.state().me || {}).id;
  const svg = (k, s = 16) => (window.TribeIcons ? window.TribeIcons.svg(k, s) : '');
  const initials = n => String(n || '?').replace(/[·•|]/g, ' ').trim().split(/\s+/).filter(w => !/^claude$/i.test(w) || String(n).trim().split(/\s+/).length === 1).map(w => [...w][0] || '').slice(0, 2).join('').toUpperCase() || '?';
  const FLINT = { id: 'flint', name: 'Flint', color: '#F26B1D', role: 'Guide', bio: 'TribeCode\'s built-in guide. Ask him anything in chat with @flint. He works with no AI and gets better with one.' };
  const DARK = '#1E242D', LIGHT = '#FFFFFF';

  // ---------- colour maths (the same 4.5:1 nudge the chat uses for names) ----------
  function rgb(h) { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '')); if (!m) return null; const n = parseInt(m[1], 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  function lum(c) { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); }
  function ratio(a, b) { const x = rgb(a), y = rgb(b); if (!x || !y) return 0; const l1 = lum(x), l2 = lum(y); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); }
  const light = () => !!(document.body && document.body.classList.contains('light'));
  const cache = new Map();
  function ink(hex) {
    const key = hex + (light() ? 'L' : 'D'); if (cache.has(key)) return cache.get(key);
    let c = rgb(hex), out = hex;
    if (c) { const bg = lum(rgb(light() ? LIGHT : DARK)), to = light() ? 18 : 255; for (let i = 0; i < 14; i++) { const l = lum(c); if ((Math.max(l, bg) + 0.05) / (Math.min(l, bg) + 0.05) >= 4.5) break; c = c.map(v => Math.round(v + (to - v) * 0.12)); } out = '#' + c.map(v => v.toString(16).padStart(2, '0')).join(''); }
    cache.set(key, out); return out;
  }
  const onColor = hex => { const c = rgb(hex); return c && lum(c) > 0.35 ? '#12151A' : '#F8FAFC'; };

  // ---------- who ----------
  const isAI = id => id === 'flint' || (member(id) || {}).role === 'agent';
  const handles = isAI;
  const prof = id => (member(id) || {}).agentProfile || {};
  const color = id => (id === 'flint' ? FLINT.color : (member(id) || {}).color || '#38C6B1');
  const roleOf = id => (id === 'flint' ? T('Guide') : prof(id).role || '');
  function owner(id) {
    if (id === 'flint') return T('Built into TribeCode');
    const m = member(id); if (!m) return '';
    const o = member(m.owner); return o ? T('{name}’s AI helper', { name: String(o.name).split(/\s+/)[0] }) : T('AI helper');
  }
  function face(id) {
    const O = window.TribeOfficeLooks; if (!O || !O.faceUrl) return null;
    try { return O.faceUrl(id); } catch { return null; }
  }
  // The inside of an avatar box: Flint's face, the office character, or a monogram. A photo is filled by profiles.js.
  function inner(id) {
    if (id === 'flint') return '<img class="ap-flint" src="assets/flint.svg" alt="" aria-hidden="true">';
    const p = prof(id), m = member(id) || {};
    if (p.avatar === 'photo' && m.profile && m.profile.avatar && window.TribeProfiles && window.TribeProfiles.avatar) return '';   // profiles.js fills it
    if (p.avatar === 'office') { const u = face(id); if (u) return `<img class="ap-face" src="${esc(u)}" alt="" aria-hidden="true">`; }
    if (p.avatar === 'icon' && p.icon) return `<span class="ap-icon" aria-hidden="true">${svg(p.icon, 18)}</span>`;   // feat/betajoin: a stroke icon on its colour (aisetup.js)
    return `<span class="ap-mono">${esc(initials(m.name))}</span>`;
  }
  function avatar(id, cls = 'avatar') {
    const c = color(id), k = id === 'flint' ? 'flint' : prof(id).avatar || 'mono';
    return `<div class="${esc(cls)} ap-av ap-k-${esc(k)}" style="--ac:${esc(c)};--ac-on:${onColor(c)}" title="${esc(owner(id))}" data-aps="${esc(sigOf(id))}">${inner(id)}</div>`;
  }
  function tags(id) {
    const r = roleOf(id), c = ink(color(id));
    return `${r ? `<span class="ap-role" style="--ac:${esc(c)}">${esc(r)}</span>` : ''}<span class="ap-ai" title="${esc(owner(id))}">${esc(T('AI'))}</span>`;
  }

  // ---------- live: redraw an agent's chat lines when its profile changes ----------
  // Each AI avatar carries the profile it was drawn with (data-aps); a row is redrawn only when that differs, so
  // repeated presence updates never redraw anything twice.
  const sigOf = id => { if (id === 'flint') return 'flint'; const m = member(id) || {}, p = m.agentProfile || {}; return [m.name, m.color, p.role, p.avatar, p.icon, JSON.stringify((m.profile || {}).avatar || null), p.avatar === 'office' && face(id) ? 1 : 0].join('|'); };
  let redrawT = 0;
  function onPresence() {
    clearTimeout(redrawT);
    redrawT = setTimeout(() => {
      const X = window.TribeChatX; if (!X || !X.rerender) return;
      document.querySelectorAll('.msg[data-by] > .ap-av[data-aps]').forEach(av => { const row = av.parentElement; if (av.dataset.aps !== sigOf(row.dataset.by)) try { X.rerender(row.dataset.id); } catch {} });
    }, 120);
  }
  C.on('presence', onPresence);
  C.on('ws', m => { if (m && m.type === 'agent-profile' && st && st.id === m.id && !st.dirty) load(m.id, true); });

  // =====================================================================
  // The Agent profile sheet
  // =====================================================================
  let st = null;   // { id, el, scrim, data, draft, dirty }
  function close() { if (!st) return; st.el.remove(); st.scrim.remove(); document.removeEventListener('keydown', onKey, true); const back = st.back; st = null; if (back && back.focus) try { back.focus(); } catch {} }
  const onKey = e => { if (e.key === 'Escape' && st) { e.preventDefault(); e.stopPropagation(); close(); } };
  function palette() {
    const P = (window.TribeProfiles && window.TribeProfiles.palette) || {};
    const list = Object.values(P); return list.length ? list : ['#38C6B1', '#6C7CFF', '#4FA8F0', '#A58BFF', '#FF6F8E', '#FF8A65', '#F2B33D', '#9AD65C', '#4CD6A0', '#D9B98C', '#E07BD0', '#9AA7B8'];
  }
  function channels() {
    const out = [{ id: 'general', name: T('general') }];
    try { for (const c of (window.TribeChannels && window.TribeChannels.list ? window.TribeChannels.list() : [])) if (!c.main && !c.archived) out.push({ id: c.id, name: c.name }); } catch {}
    return out;
  }
  async function open(id, anchor) {
    if (!id) return;
    if (!C.connected || !C.connected()) { toast(T('Connect to your tribe first.')); return; }
    close();
    const scrim = document.createElement('div'); scrim.className = 'ap-scrim'; scrim.onclick = close;
    const el = document.createElement('div'); el.className = 'ap-sheet' + (isPhone() ? ' sheet' : ''); el.id = 'ap-sheet';
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', T('Agent profile'));
    document.body.append(scrim, el);
    st = { id, el, scrim, back: anchor || document.activeElement, data: null, draft: null, dirty: false };
    document.addEventListener('keydown', onKey, true);
    el.addEventListener('click', onClick); el.addEventListener('input', onInput); el.addEventListener('change', onChange);
    await load(id);
  }
  async function load(id, quiet) {
    if (!st || st.id !== id) return;
    if (id === 'flint') { st.data = { ...FLINT, bio: T(FLINT.bio), canEdit: false, ownerName: '', channels: [], avatar: 'flint' }; draw(); return; }
    try { const r = await C.api(`/agentprofile/${encodeURIComponent(id)}`); if (!st || st.id !== id) return; st.data = r.profile; }
    catch (e) { if (!quiet) { toast(e.message); close(); } return; }
    st.draft = { name: st.data.name, role: st.data.role, color: st.data.color, bio: st.data.bio, avatar: st.data.avatar, icon: st.data.icon || '', channels: st.data.channels.slice(), only: st.data.channels.length > 0 };
    st.dirty = false; draw();
  }
  function previewHtml() {
    const d = st.draft || st.data, c = d.color || st.data.color, k = st.id === 'flint' ? 'flint' : d.avatar;
    const photo = k === 'photo' && st.data.photo && window.TribeProfiles ? window.TribeProfiles.avatar({ id: st.id, role: 'agent', name: d.name, profile: { avatar: st.data.photo } }, 'ap-pv-img') : '';
    const av = photo ? `<div class="ap-pv-av ap-av ap-k-photo">${photo}</div>`
      : `<div class="ap-pv-av ap-av ap-k-${esc(k)}" style="--ac:${esc(c)};--ac-on:${onColor(c)}">${st.id === 'flint' ? inner('flint') : k === 'office' && face(st.id) ? `<img class="ap-face" src="${esc(face(st.id))}" alt="">` : k === 'icon' && d.icon ? `<span class="ap-icon">${svg(d.icon, 22)}</span>` : `<span class="ap-mono">${esc(initials(d.name))}</span>`}</div>`;
    const r = st.id === 'flint' ? T('Guide') : d.role;
    return `${av}<div class="ap-pv-id"><div class="ap-pv-line"><b class="ap-pv-n" style="color:${esc(ink(c))}">${esc(d.name || '…')}</b>${r ? `<span class="ap-role" style="--ac:${esc(ink(c))}">${esc(r)}</span>` : ''}<span class="ap-ai">${esc(T('AI'))}</span></div>
      <small class="ap-pv-o">${esc(st.id === 'flint' ? T('Built into TribeCode') : st.data.ownerName ? T('{name}’s AI helper', { name: st.data.ownerName }) : T('AI helper'))}</small></div>`;
  }
  function draw() {
    if (!st || !st.data) return;
    const d = st.data, e = d.canEdit, dr = st.draft;
    const head = `<header class="ap-h"><span class="eyebrow">${esc(T('Agent profile'))}</span><button class="tb-icon ap-x" data-ap="close" aria-label="${esc(T('Close'))}">${svg('x', 18)}</button></header>
      <div class="ap-pv" id="ap-pv">${previewHtml()}</div>`;
    if (!e) {
      const where = st.id === 'flint' ? T('Any channel, when someone writes @flint') : d.channels.length ? d.channels.map(x => '#' + (channels().find(c => c.id === x) || { name: x }).name).join(', ') : T('Any channel it is asked in');
      st.el.innerHTML = `${head}<div class="ap-body">${d.bio ? `<p class="ap-bio">${esc(d.bio)}</p>` : `<p class="ap-bio faint">${esc(T('No bio yet.'))}</p>`}
        <dl class="ap-dl"><dt>${esc(T('Speaks in'))}</dt><dd>${esc(where)}</dd>${st.id !== 'flint' ? `<dt>${esc(T('Edited by'))}</dt><dd>${esc(T('Its owner, the host or an admin'))}</dd>` : ''}</dl>
        <div class="ap-acts">${st.id === 'flint' ? `<button class="btn primary" data-ap="askflint">${esc(T('Ask Flint in chat'))}</button>` : `<button class="btn" data-ap="mention">${esc(T('Mention in chat'))}</button>`}<button class="btn ghost" data-ap="close">${esc(T('Close'))}</button></div></div>`;
      return;
    }
    const pend = d.pending ? `<div class="ap-pend" role="status"><p><b>${esc(T('{name} suggests a change', { name: d.name }))}</b><br>${[d.pending.name && `${esc(T('Name'))}: ${esc(d.pending.name)}`, d.pending.role && `${esc(T('Role'))}: ${esc(d.pending.role)}`, d.pending.bio && `${esc(T('Bio'))}: ${esc(d.pending.bio)}`].filter(Boolean).join('<br>')}</p>
      <div class="ap-acts"><button class="btn sm primary" data-ap="accept">${esc(T('Accept'))}</button><button class="btn sm" data-ap="dismiss">${esc(T('Not now'))}</button></div></div>` : '';
    const ch = channels();
    const sw = palette().map(h => `<button type="button" class="ap-sw ${String(dr.color).toUpperCase() === h.toUpperCase() ? 'on' : ''}" data-sw="${esc(h)}" style="background:${esc(h)}" aria-label="${esc(T('Colour'))} ${esc(h)}" aria-pressed="${String(dr.color).toUpperCase() === h.toUpperCase()}"></button>`).join('');
    st.el.innerHTML = `${head}<form class="ap-body ap-form" id="ap-form" autocomplete="off" novalidate>${pend}
      <label class="ap-f"><span>${esc(T('Name'))}</span><input class="input" id="ap-name" maxlength="32" value="${esc(dr.name)}" aria-describedby="ap-name-err"><small class="ap-err" id="ap-name-err" role="alert"></small></label>
      <div class="ap-f"><span>${esc(T('Picture'))}</span><div class="ap-seg" role="radiogroup" aria-label="${esc(T('Picture'))}">
        ${[['mono', T('Monogram')], ['icon', T('Icon')], ['office', T('Pixel character')], ['photo', T('Upload')]].map(([k, l]) => `<button type="button" role="radio" class="ap-sg ${dr.avatar === k ? 'on' : ''}" aria-checked="${dr.avatar === k}" data-av="${k}">${esc(l)}</button>`).join('')}</div>
        ${dr.avatar === 'icon' ? `<div class="ap-icons" role="group" aria-label="${esc(T('Icon'))}">${(d.icons || (window.TribeAISetup ? window.TribeAISetup.ICONS : [])).map(k => `<button type="button" class="ap-sg ap-ic ${dr.icon === k ? 'on' : ''}" data-ic-i="${esc(k)}" aria-pressed="${dr.icon === k}" aria-label="${esc(k)}">${svg(k, 16)}</button>`).join('')}</div>` : ''}
        <input type="file" id="ap-file" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
        ${dr.avatar === 'office' ? `<button type="button" class="linkish ap-look" data-ap="look">${esc(T('Change its look in the office'))}</button>` : ''}${dr.avatar === 'photo' ? `<button type="button" class="linkish ap-look" data-ap="upload">${esc(st.data.photo ? T('Pick another picture') : T('Pick a picture'))}</button>` : ''}</div>
      <label class="ap-f"><span>${esc(T('Role'))}</span><input class="input" id="ap-role" maxlength="32" value="${esc(dr.role)}" placeholder="${esc(T('Level designer'))}"></label>
      <div class="ap-f"><span>${esc(T('Colour in chat'))}</span><div class="ap-sws">${sw}<input class="input ap-hex" id="ap-hex" maxlength="7" value="${esc(dr.color)}" aria-label="${esc(T('Custom colour (hex)'))}" spellcheck="false"></div><small class="ap-ct" id="ap-ct">${contrastLine(dr.color)}</small></div>
      <label class="ap-f"><span>${esc(T('Bio'))}</span><textarea class="input" id="ap-bio" maxlength="200" rows="2" placeholder="${esc(T('What it does for the tribe, in a sentence.'))}">${esc(dr.bio)}</textarea></label>
      <fieldset class="ap-f ap-chs"><legend>${esc(T('Where it may speak'))}</legend>
        <label class="ap-r"><input type="radio" name="ap-only" value="any" ${dr.only ? '' : 'checked'}> ${esc(T('Any channel it is asked in'))}</label>
        <label class="ap-r"><input type="radio" name="ap-only" value="only" ${dr.only ? 'checked' : ''}> ${esc(T('Only these channels'))}</label>
        <div class="ap-chl ${dr.only ? '' : 'hidden'}">${ch.map(c => `<label class="ap-ck"><input type="checkbox" data-ch="${esc(c.id)}" ${dr.channels.includes(c.id) ? 'checked' : ''}> #${esc(c.name)}</label>`).join('')}</div></fieldset>
      <div class="ap-acts"><button type="submit" class="btn primary" id="ap-save">${esc(T('Save'))}</button><button type="button" class="btn ghost" data-ap="close">${esc(T('Cancel'))}</button>${d.mine && window.TribeYoke ? `<button type="button" class="linkish ap-yoke" data-ap="yoke" id="ap-yoke">${esc(T('You and {name}', { name: d.name }))}</button>` : ''}</div></form>`;   // simplicity pass: Save is the one button; the private thread is a link
    st.el.querySelector('#ap-form').addEventListener('submit', ev => { ev.preventDefault(); save(); });
  }
  function contrastLine(hex) {
    if (!rgb(hex)) return esc(T('Type a colour like #38C6B1.'));
    const d = ratio(hex, DARK), l = ratio(hex, LIGHT), low = Math.min(d, l) < 3;
    return `<span class="ap-ctv ${d < 3 ? 'low' : ''}">${esc(T('Dark'))} ${d.toFixed(1)}:1</span><span class="ap-ctv ${l < 3 ? 'low' : ''}">${esc(T('Light'))} ${l.toFixed(1)}:1</span>${low ? `<span class="faint">${esc(d < 2 ? T('Too dark to read on the dark theme.') : T('Chat adjusts it a little to stay readable.'))}</span>` : ''}`;
  }
  function repaint() { const pv = st && st.el.querySelector('#ap-pv'); if (pv) pv.innerHTML = previewHtml(); }
  function onInput(e) {
    if (!st || !st.draft) return; const t = e.target, dr = st.draft;
    if (t.id === 'ap-name') { dr.name = t.value; st.el.querySelector('#ap-name-err').textContent = ''; }
    else if (t.id === 'ap-role') dr.role = t.value;
    else if (t.id === 'ap-bio') dr.bio = t.value;
    else if (t.id === 'ap-hex') { let v = t.value.trim(); if (v && v[0] !== '#') v = '#' + v; if (rgb(v)) { dr.color = v.toUpperCase(); st.el.querySelectorAll('.ap-sw').forEach(b => { const on = b.dataset.sw.toUpperCase() === dr.color; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); } st.el.querySelector('#ap-ct').innerHTML = contrastLine(v); }
    else return;
    st.dirty = true; repaint();
  }
  function onChange(e) {
    if (!st || !st.draft) return; const t = e.target, dr = st.draft;
    if (t.name === 'ap-only') { dr.only = t.value === 'only'; st.el.querySelector('.ap-chl').classList.toggle('hidden', !dr.only); st.dirty = true; }
    else if (t.dataset.ch) { const s = new Set(dr.channels); t.checked ? s.add(t.dataset.ch) : s.delete(t.dataset.ch); dr.channels = [...s]; st.dirty = true; }
    else if (t.id === 'ap-file' && t.files && t.files[0]) upload(t.files[0]);
  }
  async function onClick(e) {
    if (!st) return;
    const b = e.target.closest('[data-ap],[data-sw],[data-av],[data-ic-i]'); if (!b) return;
    if (b.dataset.icI) { capture(); st.draft.icon = b.dataset.icI; st.dirty = true; draw(); repaint(); return; }
    if (b.dataset.sw) { const dr = st.draft; dr.color = b.dataset.sw.toUpperCase(); st.dirty = true; st.el.querySelectorAll('.ap-sw').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); }); const hx = st.el.querySelector('#ap-hex'); if (hx) hx.value = dr.color; st.el.querySelector('#ap-ct').innerHTML = contrastLine(dr.color); repaint(); return; }
    if (b.dataset.av) {
      const k = b.dataset.av; capture(); st.draft.avatar = k; st.dirty = true;
      if (k === 'icon' && !st.draft.icon) st.draft.icon = (st.data.icons || ['spark'])[0];
      if (k === 'photo' && !st.data.photo) { draw(); st.el.querySelector('#ap-file').click(); return; }
      draw(); if (k === 'office' && !face(st.id)) look();
      return;
    }
    const a = b.dataset.ap;
    if (a === 'close') return close();
    if (a === 'yoke') { const id = st.id; close(); return window.TribeYoke && window.TribeYoke.open(id); }   // feat/agentyoke
    if (a === 'upload') return st.el.querySelector('#ap-file').click();
    if (a === 'look') return look();
    if (a === 'accept' || a === 'dismiss') {
      try { const r = await C.api(`/agentprofile/${encodeURIComponent(st.id)}/pending`, { method: 'POST', body: { accept: a === 'accept' } }); st.data = r.profile; st.draft = { name: r.profile.name, role: r.profile.role, color: r.profile.color, bio: r.profile.bio, avatar: r.profile.avatar, channels: r.profile.channels.slice(), only: r.profile.channels.length > 0 }; draw(); toast(a === 'accept' ? T('Saved') : T('Kept as it was')); } catch (err) { toast(err.message); }
      return;
    }
    if (a === 'askflint' || a === 'mention') { const n = st.id === 'flint' ? 'flint' : tokOf(st.data.name); close(); mention(n); }
  }
  // keep what was typed when the sheet redraws (picture switch)
  function capture() { const g = s => st.el.querySelector(s); if (!g('#ap-name')) return; Object.assign(st.draft, { name: g('#ap-name').value, role: g('#ap-role').value, bio: g('#ap-bio').value }); }
  const tokOf = n => String(n || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  function mention(tok) {
    const go = () => { const i = document.getElementById('chat-input'); if (!i) return; i.value = `@${tok} ` + i.value.replace(new RegExp('^@' + tok + '\\s*'), ''); i.dispatchEvent(new Event('input', { bubbles: true })); i.focus(); };
    if (window.TribeDM && window.TribeDM.current && window.TribeDM.current() !== 'general' && window.TribeDM.current().startsWith('dm-')) window.TribeDM.back();
    if (window.TribeApp && window.TribeApp.show) window.TribeApp.show('chat');
    setTimeout(go, 80);
  }
  function look() {
    const L = window.TribeOfficeLooks; if (!L || !L.openHelper) { toast(T('Open Agents & office once to make its character.')); return; }
    const m = member(st.id) || {}, O = window.TribeOffice, desk = (O && O.state && O.state() && (O.state().desks || []).find(x => x.id === st.id)) || { id: st.id, name: m.name, kind: 'agent', agentKind: m.agentKind || null, look: null };
    L.openHelper(desk, { onSaved: () => { if (window.TribeOffice && window.TribeOffice.refresh) window.TribeOffice.refresh(); setTimeout(repaint, 400); } });
  }
  // Resize in the browser (longest side 256 px), then send: PNG for stills, the GIF as it is when small.
  function upload(file) {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) { toast(T('Use a PNG, JPEG, WebP or GIF picture.')); return; }
    const send = async (image) => {
      try { const r = await C.api(`/agentprofile/${encodeURIComponent(st.id)}/photo`, { method: 'POST', body: { image } }); st.data.photo = r.profile.photo; st.data.avatar = 'photo'; capture(); st.draft.avatar = 'photo'; draw(); toast(T('Picture saved')); }
      catch (err) { toast(err.message); }
    };
    const rd = new FileReader();
    rd.onload = () => {
      if (file.type === 'image/gif' && file.size < 1_500_000) return send(rd.result);
      const img = new Image();
      img.onload = () => { const s = Math.min(1, 256 / Math.max(img.width, img.height)), cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(img.width * s)); cv.height = Math.max(1, Math.round(img.height * s)); const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, cv.width, cv.height); send(cv.toDataURL('image/png')); };
      img.onerror = () => toast(T('That picture could not be read.'));
      img.src = rd.result;
    };
    rd.readAsDataURL(file);
  }
  async function save() {
    if (!st || !st.draft) return; capture();
    const dr = st.draft, body = { name: dr.name.trim(), role: dr.role.trim(), bio: dr.bio.trim(), color: dr.color, avatar: dr.avatar === 'photo' && !st.data.photo ? 'mono' : dr.avatar, ...(dr.avatar === 'icon' ? { icon: dr.icon } : {}), channels: dr.only ? dr.channels : [] };
    if (dr.only && !dr.channels.length) { toast(T('Pick at least one channel, or let it speak anywhere it is asked.')); return; }
    const btn = st.el.querySelector('#ap-save'); if (btn) btn.disabled = true;
    try { const r = await C.api(`/agentprofile/${encodeURIComponent(st.id)}`, { method: 'PATCH', body }); st.data = r.profile; st.dirty = false; toast(T('Saved')); close(); }
    catch (err) {
      if (btn) btn.disabled = false;
      if (err.status === 409 || /name/i.test(err.message)) { const x = st.el.querySelector('#ap-name-err'); if (x) x.textContent = err.message; const n = st.el.querySelector('#ap-name'); if (n) n.focus(); }
      else toast(err.message);
    }
  }

  // ---------- Settings › Plan & AI › AI helpers ----------
  function settings() {
    const S = window.TribeSettings; if (!S || !S.addSection || settings.done) return; settings.done = true;
    try {
      S.addSection('ai', { id: 'aihelpers', title: T('AI helpers'), render: async el => {
        if (!C.connected || !C.connected()) { el.innerHTML = `<p class="faint">${esc(T('Start or join a tribe to give your AI helpers a profile.'))}</p>`; return; }
        el.innerHTML = `<p class="faint">${esc(T('Looking…'))}</p>`;
        let r; try { r = await C.api('/agentprofile'); } catch (e) { el.innerHTML = `<p class="faint">${esc(e.message)}</p>`; return; }
        const list = r.agents || [];
        el.innerHTML = `<p class="set-note">${esc(T('How each AI helper shows up in chat: its name, picture, role, colour and where it may speak.'))}</p>
          <ul class="ap-list">${list.map(a => `<li class="ap-li">${avatar(a.id, 'ap-li-av')}<span class="ap-li-t"><b style="color:${esc(ink(a.color))}">${esc(a.name)}</b><small>${esc([a.role, a.mine ? T('Yours') : a.ownerName ? T('{name}’s', { name: a.ownerName }) : ''].filter(Boolean).join(' · '))}</small></span>
            <button class="btn sm" data-ap-edit="${esc(a.id)}">${esc(a.canEdit ? T('Edit') : T('View'))}</button></li>`).join('') || `<li class="faint">${esc(T('No AI helpers yet. Connect one from Agents & office.'))}</li>`}</ul>`;
        el.onclick = e => { const b = e.target.closest('[data-ap-edit]'); if (b) open(b.dataset.apEdit, b); };
      } });
    } catch {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', settings); else settings();
  setTimeout(settings, 1500);

  window.TribeAgentProf = { avatar, tags, color, ink, isAI, handles, owner, open, close, roleOf };
})();

// Your AI's profile (feat/betajoin): one small block for how an AI helper shows up in chat, the same everywhere.
//   Its name (prefilled "Riley's Claude"), its picture (letters, one of a few stroke icons, or an uploaded picture
//   framed in cropper.js), its chat colour (the six token colours) and a one-line role.
//   Two modes, one look:
//     draft  before the helper exists (the invite sheet, before Copy): changes stay in the draft object, and the sheet
//            calls apply(id, draft) the moment the helper is made.
//     live   a helper you own (the invite sheet after it joins, Settings): each change saves at once.
//   Saving goes through the agent profile API (server/agentprof.js): PATCH /api/agentprofile/<id> and POST …/photo.
//   What it may do is not here: that is the invite sheet's own block (inviteagent.js), which sits right under this one.
// Public: window.TribeAISetup = { html(d, o), wire(el, o), apply(id, draft), fromMember(m, kind), ICONS, colors() }
//   d: { name, avatar: 'mono'|'icon'|'photo'|'office', icon, color, role, photo (dataURL or { file }), kind }
//   o: { id (live), draft (object to fill, draft mode), onChange(d) }
(function () {
  'use strict';
  const C = () => window.TribeClient;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = m => window.TribeApp && window.TribeApp.toast && window.TribeApp.toast(m);
  const svg = (k, s) => (window.TribeIcons ? window.TribeIcons.svg(k, s || 18) : '');
  const ICONS = ['spark', 'bolt', 'code', 'quill', 'palette', 'flame', 'globe', 'wrench'];
  const TOKENS = [['--accent-2', '#38C6B1'], ['--peer', '#6C7CFF'], ['--accent', '#F26B1D'], ['--online', '#3BD16F'], ['--ember', '#FF6F8E'], ['--amber', '#FFB86B']];
  // The six chat colours, read from the tokens (styles.css), so a theme change follows.
  function colors() {
    let cs = null; try { cs = getComputedStyle(document.documentElement); } catch {}
    return TOKENS.map(([v, d]) => { const x = cs ? cs.getPropertyValue(v).trim() : ''; return (/^#[0-9a-f]{6}$/i.test(x) ? x : d).toUpperCase(); });
  }
  const lumOf = hex => { const n = parseInt(String(hex).slice(1), 16), f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(n >> 16 & 255) + 0.7152 * f(n >> 8 & 255) + 0.0722 * f(n & 255); };
  const onColor = hex => (/^#[0-9a-f]{6}$/i.test(hex || '') && lumOf(hex) > 0.35 ? '#12151A' : '#F8FAFC');
  const initials = n => String(n || '?').trim().split(/\s+/).filter(w => !/^(claude|cursor|codex|chatgpt|gemini|agent)$/i.test(w) || String(n).trim().split(/\s+/).length === 1).map(w => [...w.replace(/'s$/i, '')][0] || '').slice(0, 2).join('').toUpperCase() || '?';
  const photoUrl = p => (!p ? '' : typeof p === 'string' ? p : p.file ? (() => { let t = ''; try { t = window.TribeStore.get().server.token; } catch {} const b = (C() && C().base && C().base()) || ''; return `${b}/api/profile/media/${encodeURIComponent(p.still || p.file)}${t ? '?token=' + encodeURIComponent(t) : ''}`; })() : '');

  // The face, as chat will draw it.
  function face(d) {
    const c = d.color || '#38C6B1';
    const inside = d.avatar === 'photo' && d.photo ? `<img src="${esc(photoUrl(d.photo))}" alt="">` : d.avatar === 'icon' && d.icon ? svg(d.icon, 22) : `<span class="ais-mono">${esc(initials(d.name))}</span>`;
    return `<span class="ais-face ais-k-${esc(d.avatar === 'photo' && d.photo ? 'photo' : d.avatar === 'icon' && d.icon ? 'icon' : 'mono')}" style="--ac:${esc(c)};--ac-on:${onColor(c)}" aria-hidden="true">${inside}</span>`;
  }
  // From an agent profile (server/agentprof.js view) or a member record.
  function fromMember(m, kind) {
    m = m || {}; const p = m.agentProfile || {};
    return { name: m.name || '', avatar: p.avatar || (typeof m.avatar === 'string' && /^(mono|icon|photo|office)$/.test(m.avatar) ? m.avatar : 'mono'), icon: p.icon || m.icon || '', color: m.color || '#38C6B1', role: p.role || (m.role && m.role !== 'agent' ? m.role : ''), photo: m.photo || ((m.profile || {}).avatar && m.profile.avatar.kind === 'photo' ? m.profile.avatar : null), kind: kind || m.agentKind || '' };
  }

  function html(d, o = {}) {
    const live = !!o.id, sw = colors(), cur = String(d.color || '').toUpperCase(), uid = esc(o.id || 'new');
    const pic = (k, label, inner, on) => `<button type="button" class="ais-pic${on ? ' on' : ''}" data-ais-pic="${esc(k)}" aria-pressed="${on}" aria-label="${esc(label)}" title="${esc(label)}">${inner}</button>`;
    return `<section class="ais" data-ais="${live ? 'live' : 'draft'}"${live ? ` data-ais-id="${esc(o.id)}"` : ''} aria-label="Its profile">
      <div class="ais-top"><button type="button" class="ais-avb" data-ais-upload aria-label="Pick a picture for it">${face(d)}<span class="ais-cam" aria-hidden="true">${svg('photo', 13)}</span></button>
        <label class="ais-namef"><span class="ais-l">Its name</span><input class="input ais-name" data-ais-name id="ais-name-${uid}" maxlength="32" value="${esc(d.name)}" autocomplete="off" spellcheck="false"></label></div>
      <div class="ais-row"><span class="ais-l">Picture</span><div class="ais-pics" role="group" aria-label="Its picture">
        ${pic('mono', 'Letters', `<span class="ais-mono">${esc(initials(d.name))}</span>`, d.avatar !== 'icon' && d.avatar !== 'photo')}
        ${ICONS.map(k => pic(k, k, svg(k, 18), d.avatar === 'icon' && d.icon === k)).join('')}
        ${pic('upload', 'Upload a picture', svg('upload', 18), d.avatar === 'photo')}</div></div>
      <div class="ais-row"><span class="ais-l">Chat color</span><div class="ais-sws" role="radiogroup" aria-label="Its chat color">${sw.map(h => `<button type="button" role="radio" class="ais-sw${h === cur ? ' on' : ''}" data-ais-color="${esc(h)}" aria-checked="${h === cur}" aria-label="Color ${esc(h)}" style="background:${esc(h)}"></button>`).join('')}</div></div>
      <label class="ais-row"><span class="ais-l">Role</span><input class="input ais-role" data-ais-role maxlength="32" value="${esc(d.role || '')}" placeholder="Level designer, reviewer, writer…" autocomplete="off"></label>
      ${live ? '<small class="ais-saved faint" data-ais-saved role="status" aria-live="polite"></small>' : '<small class="ais-saved faint">Optional. You can change all of this later.</small>'}
    </section>`;
  }

  async function api(path, opt) { return C().api(path, opt); }
  async function patch(id, body) { return (await api(`/agentprofile/${encodeURIComponent(id)}`, { method: 'PATCH', body })).profile; }
  async function photo(id, image) { return (await api(`/agentprofile/${encodeURIComponent(id)}/photo`, { method: 'POST', body: { image } })).profile; }
  async function pickPhoto() {
    if (window.TribeCropper && window.TribeCropper.pick) return window.TribeCropper.pick({ size: 256, title: 'Frame its picture' });
    return null;
  }

  // Draw into el and wire it. Returns the current d.
  function wire(el, o = {}) {
    const sec = el.querySelector('[data-ais]') || el; if (!sec) return;
    const d = o.draft || o.d || {};
    const live = !!o.id;
    const say = t => { const s = sec.querySelector('[data-ais-saved]'); if (s) s.textContent = t; };
    const repaint = () => { const av = sec.querySelector('.ais-face'); if (av) av.outerHTML = face(d); sec.querySelectorAll('.ais-pic[data-ais-pic="mono"] .ais-mono').forEach(x => { x.textContent = initials(d.name); }); };
    const mark = () => {
      sec.querySelectorAll('[data-ais-pic]').forEach(b => { const k = b.dataset.aisPic, on = k === 'mono' ? d.avatar !== 'icon' && d.avatar !== 'photo' : k === 'upload' ? d.avatar === 'photo' : d.avatar === 'icon' && d.icon === k; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      sec.querySelectorAll('[data-ais-color]').forEach(b => { const on = b.dataset.aisColor === String(d.color).toUpperCase(); b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
      repaint(); if (o.onChange) o.onChange(d);
    };
    const save = async (body, line) => {
      if (!live) return true;
      try { const p = await patch(o.id, body); Object.assign(d, { name: p.name, color: p.color, role: p.role, avatar: p.avatar, icon: p.icon || d.icon, photo: p.photo || d.photo }); say(line || 'Saved'); return true; }
      catch (e) { say(''); toast(e.message); return false; }
    };
    const upload = async () => {
      const img = await pickPhoto(); if (!img) return;
      if (live) { try { const p = await photo(o.id, img); d.photo = p.photo; d.avatar = 'photo'; say('Picture saved'); } catch (e) { toast(e.message); return; } }
      else { d.photo = img; d.avatar = 'photo'; }
      mark();
    };
    sec.querySelectorAll('[data-ais-pic]').forEach(b => b.onclick = async () => {
      const k = b.dataset.aisPic;
      if (k === 'upload') return upload();
      const was = { avatar: d.avatar, icon: d.icon };
      if (k === 'mono') d.avatar = 'mono'; else { d.avatar = 'icon'; d.icon = k; }
      mark();
      if (!(await save(k === 'mono' ? { avatar: 'mono' } : { avatar: 'icon', icon: k }))) { Object.assign(d, was); mark(); }
    });
    const up = sec.querySelector('[data-ais-upload]'); if (up) up.onclick = upload;
    sec.querySelectorAll('[data-ais-color]').forEach(b => b.onclick = async () => { const was = d.color; d.color = b.dataset.aisColor; d.colorTouched = true; mark(); if (!(await save({ color: d.color }))) { d.color = was; mark(); } });
    const nm = sec.querySelector('[data-ais-name]'), rl = sec.querySelector('[data-ais-role]');
    if (nm) { nm.oninput = () => { d.name = nm.value; d.nameTouched = true; repaint(); if (o.onChange) o.onChange(d); }; nm.onchange = async () => { const v = nm.value.trim(); if (live && v.length >= 2) { if (!(await save({ name: v }, 'Renamed'))) nm.focus(); } }; nm.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); nm.blur(); } }; }
    if (rl) { rl.oninput = () => { d.role = rl.value; d.roleTouched = true; if (o.onChange) o.onChange(d); }; rl.onchange = () => save({ role: rl.value.trim() }); rl.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); rl.blur(); } }; }
    return d;
  }

  // The helper was just made: what was picked before goes on it now. Only what was touched is sent.
  async function apply(id, d) {
    if (!id || !d) return null;
    const body = {};
    if (d.nameTouched && String(d.name || '').trim().length >= 2) body.name = d.name.trim();
    if (d.roleTouched) body.role = String(d.role || '').trim();
    if (d.colorTouched && d.color) body.color = d.color;
    if (d.avatar === 'icon' && d.icon) Object.assign(body, { avatar: 'icon', icon: d.icon });
    let out = null;
    try {
      if (d.avatar === 'photo' && typeof d.photo === 'string') out = await photo(id, d.photo);
      if (Object.keys(body).length) out = await patch(id, body);
    } catch (e) { toast(e.message); }
    return out;
  }

  window.TribeAISetup = { html, wire, apply, fromMember, face, ICONS, colors };
})();

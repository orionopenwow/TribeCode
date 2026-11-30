// Members (p16, server/team.js): the tribe's people in one place, for its leads (the owner and admins).
//   People      everyone (people and AI helpers): role, projects, last seen, joined; search and filter by role or project.
//               Tap a person: change their role, add them to or take them out of a project, remove them from the tribe,
//               or (the owner) hand the tribe over to them. Every action is checked again by the server.
//   What roles can do   one plain table (Admin · Mod · Builder) with Friends, Studio and Company presets; the same
//               privileges as Settings › Roles & privileges, so every check in the app follows it.
//   Invites     links that end after a day, a week or never, with a number of uses; the open ones, with Cancel.
//   Activity    who joined, left or was removed, role changes, ownership, invites, approved versions, settings.
// Leaving: anyone leaves a project (the project circle's menu, Settings › Account) or the tribe (Settings › Account).
// Opens from Settings › Tribe & admin › Members and from the People panel ("Manage members").
//   window.TribeMembers = { open(tab), close(), leaveProject(pid), leaveTribe(), isLead(), refresh() }
(function () {
  'use strict';
  const C = window.TribeClient; if (!C) return;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ico = (n, s = 16) => (window.TribeIcons ? window.TribeIcons.svg(n, s) : '');
  const toast = t => window.TribeApp && window.TribeApp.toast && window.TribeApp.toast(t);
  const initials = n => (String(n || '?').trim().split(/\s+/).map(w => [...w][0]).slice(0, 2).join('') || '?').toUpperCase();
  const ink = c => (['#FFB86B', '#38C6B1', '#3DD6D0', '#9AE66E', '#E7E9EE'].includes(c) ? '#0B0C10' : '#fff');
  const ROLE = { owner: 'Owner', admin: 'Admin', mod: 'Mod', builder: 'Builder', spectator: 'Spectator', ai: 'AI helper' };
  const TABS = [['people', 'People'], ['roles', 'What roles can do'], ['invites', 'Invites'], ['activity', 'Activity']];
  const KINDS = [['', 'All'], ['joined', 'Joined'], ['left', 'Left'], ['removed', 'Removed'], ['role', 'Roles'], ['owner', 'Ownership'], ['invite', 'Invites'], ['version', 'Versions'], ['settings', 'Settings']];
  const day = iso => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }) : ''; };
  function ago(iso) {
    if (iso === 'now') return 'now';
    const s = (Date.now() - Date.parse(iso)) / 1000; if (!Number.isFinite(s)) return '';
    if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    if (s < 172800) return 'yesterday';
    return day(iso);
  }
  const when = iso => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

  let me = null;            // GET /api/team/me
  let tab = 'people', data = null, grid = null, invs = null, log = null, open_ = null, fresh = null;
  const q = { text: '', role: '', project: '' }, lf = { kind: '', who: '' }, mk = { expiry: '7d', uses: '0', project: 'tribe' };
  const isLead = () => !!(me && me.lead);
  async function refresh() {
    if (!C.connected || !C.connected()) return me;
    try { me = await C.api('/team/me'); } catch { me = null; }
    addPeopleButton();
    return me;
  }

  // ---------- the window ----------
  const modal = () => $('#mb-modal');
  function ensure() {
    if (modal()) return;
    document.body.insertAdjacentHTML('beforeend', '<div class="modal hidden" id="mb-modal" role="dialog" aria-modal="true" aria-labelledby="mb-title"><div class="modal-card mb-card" id="mb-body"></div></div>');
    modal().addEventListener('click', e => { if (e.target === modal()) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && modal() && !modal().classList.contains('hidden') && !$('#mb-confirm')) close(); });
  }
  function close() { if (modal()) modal().classList.add('hidden'); }
  async function open(t) {
    ensure(); if (t && TABS.some(x => x[0] === t)) tab = t;
    modal().classList.remove('hidden');
    draw(); await load(); draw();
    const f = $('#mb-body [data-mb-tab].on'); if (f) f.focus({ preventScroll: true });
  }
  async function load() {
    try {
      if (tab === 'people') data = await C.api('/team');
      if (tab === 'roles') grid = await C.api('/team/perms');
      if (tab === 'invites') { invs = await C.api('/team/invites'); if (!data) data = await C.api('/team').catch(() => null); }
      if (tab === 'activity') { log = await C.api(`/team/activity?kind=${encodeURIComponent(lf.kind)}&who=${encodeURIComponent(lf.who)}`); if (!data) data = await C.api('/team').catch(() => null); }
    } catch (e) { toast(e.message); }
  }
  function draw() {
    const box = $('#mb-body'); if (!box || modal().classList.contains('hidden')) return;
    const keep = box.querySelector('.mb-main-scroll'), top = keep ? keep.scrollTop : 0;
    const body = tab === 'people' ? people() : tab === 'roles' ? roles() : tab === 'invites' ? invites() : activity();
    box.innerHTML = `<header class="mb-head"><div><span class="eyebrow">Tribe &amp; admin</span><h2 id="mb-title">Members</h2></div><button class="tb-icon" data-mb="close" aria-label="Close">${ico('x', 18)}</button></header>
      <nav class="mb-tabs" role="tablist" aria-label="Members">${TABS.map(([k, l]) => `<button role="tab" class="mb-tab${k === tab ? ' on' : ''}" data-mb-tab="${k}" aria-selected="${k === tab}" tabindex="${k === tab ? 0 : -1}">${l}</button>`).join('')}</nav>
      <div class="mb-main-scroll">${body}</div>`;
    const sc = box.querySelector('.mb-main-scroll'); if (sc && top) sc.scrollTop = top;
  }
  const wait = '<p class="mb-fine mb-wait">Loading…</p>';
  const avatar = (m, s = 34) => m.avatar ? `<img class="mb-av" src="${esc(m.avatar)}" alt="" width="${s}" height="${s}" style="width:${s}px;height:${s}px">`
    : `<span class="mb-av${m.kind === 'ai' ? ' is-ai' : ''}" style="width:${s}px;height:${s}px;${m.kind === 'ai' ? '' : `background:${esc(m.color)};color:${ink(m.color)}`}">${m.kind === 'ai' ? 'AI' : esc(initials(m.name))}</span>`;
  const pill = r => `<span class="mb-pill r-${r}">${ROLE[r] || r}</span>`;

  // ---------- People ----------
  function people() {
    if (!data) return wait;
    const P = data.projects || [], pn = id => (P.find(p => p.id === id) || {}).name || id;
    const t = q.text.trim().toLowerCase();
    const shown = data.members.filter(m => (!t || m.name.toLowerCase().includes(t) || (m.ownerName || '').toLowerCase().includes(t))
      && (!q.role || m.role === q.role) && (!q.project || m.projects === 'all' || m.projects.includes(q.project)));
    const order = { owner: 0, admin: 1, mod: 2, builder: 3, spectator: 4, ai: 5 };
    shown.sort((a, b) => (order[a.role] - order[b.role]) || a.name.localeCompare(b.name));
    const nP = data.members.filter(m => m.kind === 'person').length, nA = data.members.length - nP;
    const rows = shown.map(m => {
      const isOpen = open_ === m.id;
      const where = m.projects === 'all' ? 'All projects' : m.projects.length ? m.projects.map(pn).join(', ') : 'No projects';
      const sub = [m.kind === 'ai' ? `AI helper for ${esc(m.ownerName || 'someone')}` : '', esc(where), m.lastSeen ? (m.lastSeen === 'now' ? '<span class="mb-on">Online now</span>' : `Last seen ${esc(ago(m.lastSeen))}`) : '', m.joined ? `Joined ${esc(day(m.joined))}` : ''].filter(Boolean).join(' · ');
      return `<li class="mb-row${isOpen ? ' open' : ''}" data-id="${esc(m.id)}"><button class="mb-main" data-mb="open" data-id="${esc(m.id)}" aria-expanded="${isOpen}">${avatar(m)}
        <span class="mb-who"><span class="mb-nm"><b>${esc(m.name)}</b>${m.me ? '<span class="mb-you">you</span>' : ''}${pill(m.role)}${m.guest ? '<span class="mb-you">guest pass</span>' : ''}</span><small>${sub}</small></span><span class="mb-chev" aria-hidden="true">${ico('chev', 14)}</span></button>
        ${isOpen ? detail(m, P) : ''}</li>`;
    }).join('');
    return `<div class="mb-tools"><label class="mb-search">${ico('search', 15)}<input class="input" id="mb-q" type="search" placeholder="Search people" aria-label="Search people" value="${esc(q.text)}" autocomplete="off" data-nosave></label>
        <select class="input" id="mb-f-role" aria-label="Filter by role"><option value="">Every role</option>${Object.entries(ROLE).map(([k, l]) => `<option value="${k}"${q.role === k ? ' selected' : ''}>${l}</option>`).join('')}</select>
        <select class="input" id="mb-f-proj" aria-label="Filter by project"><option value="">Every project</option>${P.map(p => `<option value="${esc(p.id)}"${q.project === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
      <p class="mb-count"><span>${nP} ${nP === 1 ? 'person' : 'people'}</span> · <span>${nA} AI ${nA === 1 ? 'helper' : 'helpers'}</span></p>
      <ul class="mb-list">${rows || '<li class="mb-fine">Nobody matches.</li>'}</ul>`;
  }
  function detail(m, P) {
    const parts = [];
    if (m.can.roles.length) parts.push(`<div class="mb-field"><span class="eyebrow">Role</span><select class="input" data-mb-role="${esc(m.id)}" aria-label="Role for ${esc(m.name)}">${[...new Set([m.role, ...m.can.roles])].map(r => `<option value="${r}"${r === m.role ? ' selected' : ''}>${ROLE[r] || r}</option>`).join('')}</select></div>`);
    if (m.can.projects) {
      const inP = m.projects === 'all' ? P.map(p => p.id) : m.projects, out = P.filter(p => !inP.includes(p.id));
      const chips = m.projects === 'all' ? '<span class="mb-chip">All projects</span>' : inP.map(id => `<span class="mb-chip">${esc((P.find(p => p.id === id) || {}).name || id)}<button class="mb-chip-x" data-mb="unproject" data-id="${esc(m.id)}" data-pid="${esc(id)}" aria-label="Take ${esc(m.name)} out of ${esc((P.find(p => p.id === id) || {}).name || id)}">${ico('x', 12)}</button></span>`).join('');
      parts.push(`<div class="mb-field"><span class="eyebrow">Projects</span><div class="mb-chips">${chips || '<span class="mb-fine">None</span>'}</div>
        <div class="mb-pj-acts">${out.length ? `<select class="input" data-mb-addp="${esc(m.id)}" aria-label="Add ${esc(m.name)} to a project"><option value="">Add to a project…</option>${out.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select>` : ''}
        ${m.projects === 'all' ? `<select class="input" data-mb-rmp="${esc(m.id)}" aria-label="Take ${esc(m.name)} out of a project"><option value="">Take out of a project…</option>${P.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select>` : ''}</div></div>`);
    }
    const acts = [];
    if (m.can.remove) acts.push(`<button class="btn mb-danger" data-mb="remove" data-id="${esc(m.id)}">${ico('delete', 15)}<span>Remove from the tribe</span></button>`);
    if (data.canHandOver && m.kind === 'person' && !m.me && !m.guest) acts.push(`<button class="btn" data-mb="owner" data-id="${esc(m.id)}">${ico('swap', 15)}<span>Hand over ownership</span></button>`);
    if (acts.length) parts.push(`<div class="mb-acts">${acts.join('')}</div>`);
    if (!parts.length) parts.push(`<p class="mb-fine">${m.me ? 'This is you. Leave from Settings › Account.' : m.role === 'owner' ? 'The owner runs the tribe. Nobody changes their role or removes them.' : m.computer ? 'The tribe runs on their computer, so they stay in it.' : 'Only someone above their role can change this.'}</p>`);
    return `<div class="mb-detail">${parts.join('')}</div>`;
  }

  // ---------- What roles can do ----------
  const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
  function roles() {
    if (!grid) return wait;
    const rows = grid.rows.map(r => `<tr><th scope="row">${esc(r.label)}</th><td><span class="mb-cell on fixed" aria-label="${esc(r.label)} for Owner: always">${CHECK}</span></td>${grid.roles.map(role => {
      const c = r.cells[role];
      return `<td><button class="mb-cell${c.on ? ' on' : ''}" role="switch" aria-checked="${c.on}" data-mb-cell="${esc(r.id)}" data-role="${role}" ${c.edit && grid.canEdit ? '' : 'disabled'} aria-label="${esc(r.label)} for ${ROLE[role]}">${c.on ? CHECK : ''}</button></td>`;
    }).join('')}</tr>`).join('');
    return `<section class="mb-sec"><div class="mb-sh"><span class="eyebrow">Start from</span><h3>A preset</h3></div>
        <div class="mb-presets" role="radiogroup" aria-label="Presets">${grid.presets.map(p => `<button class="mb-preset${grid.preset === p.id ? ' on' : ''}" role="radio" aria-checked="${grid.preset === p.id}" data-mb-preset="${p.id}" ${grid.canEdit ? '' : 'disabled'}><b>${esc(p.label)}</b><small>${esc(p.note)}</small></button>`).join('')}</div>
        ${grid.preset === 'custom' ? '<p class="mb-fine">Changed by hand: none of the presets match exactly.</p>' : ''}</section>
      <section class="mb-sec"><div class="mb-sh"><span class="eyebrow">Each role</span><h3>Who can do what</h3></div>
        <div class="mb-scroll"><table class="mb-grid"><thead><tr><th scope="col"><span class="sr">What</span></th><th scope="col">Owner</th>${grid.roles.map(r => `<th scope="col">${ROLE[r]}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
        <p class="mb-fine">The owner can always do everything. Spectators only read. AI helpers act for their person and never go above Builder.</p>
        ${window.TribeRoles ? '<button class="linkish" data-mb="every">Every privilege, one by one</button>' : ''}</section>`;
  }

  // ---------- Invites ----------
  function invites() {
    if (!invs) return wait;
    const P = (data && data.projects) || [];
    const seg = (v, l) => `<button class="mb-seg${mk.expiry === v ? ' on' : ''}" data-mb-exp="${v}" aria-pressed="${mk.expiry === v}">${l}</button>`;
    const form = invs.canInvite === false ? '<p class="mb-fine">Your role can\'t invite people. Ask a lead.</p>' : `<div class="mb-make">
        <div class="mb-field"><span class="eyebrow">Ends</span><div class="mb-segs" role="group" aria-label="Link ends">${seg('1d', '1 day')}${seg('7d', '7 days')}${seg('never', 'Never')}</div></div>
        <div class="mb-field"><span class="eyebrow">Uses</span><select class="input" id="mb-uses" aria-label="How many people can use it">${[['1', 'One person'], ['5', '5 people'], ['10', '10 people'], ['25', '25 people'], ['0', 'No limit']].map(([v, l]) => `<option value="${v}"${mk.uses === v ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="mb-field"><span class="eyebrow">For</span><select class="input" id="mb-for" aria-label="What the link opens"><option value="tribe">The whole tribe</option>${P.map(p => `<option value="${esc(p.id)}"${mk.project === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
        <button class="btn primary" data-mb="make">${ico('link', 15)}<span>Make invite link</span></button></div>
      ${fresh ? `<div class="mb-newlink"><input class="input" readonly value="${esc(fresh)}" aria-label="New invite link" data-nosave><button class="btn" data-mb="copy">${ico('copy', 15)}<span>Copy</span></button></div>` : ''}`;
    const rows = invs.invites.map(i => `<li class="mb-inv"><span class="mb-inv-ico" aria-hidden="true">${ico('link', 15)}</span><span class="mb-who"><code class="mb-link" title="${esc(i.link || '')}">${esc((i.link || '').replace(/^https?:\/\//, ''))}</code>
        <small>${i.projectName ? esc(i.projectName) : 'Whole tribe'} · by ${esc(i.byName)} · ${i.usesLeft === null ? 'no limit' : `${i.usesLeft} of ${i.maxUses} ${i.maxUses === 1 ? 'use' : 'uses'} left`} · ${i.expires ? `ends ${esc(day(i.expires))}` : 'never ends'}</small></span>
        <button class="btn sm" data-mb="cancel" data-code="${esc(i.code)}">Cancel</button></li>`).join('');
    return `<section class="mb-sec"><div class="mb-sh"><span class="eyebrow">New link</span><h3>Invite people</h3></div>${form}</section>
      <section class="mb-sec"><div class="mb-sh"><span class="eyebrow">Open links</span><h3>${invs.invites.length} waiting</h3></div><ul class="mb-list">${rows || '<li class="mb-fine">No open invite links.</li>'}</ul></section>`;
  }

  // ---------- Activity ----------
  function line(e) {
    const by = esc(e.byName || 'Someone'), t = esc(e.targetName || 'someone'), p = esc(e.projectName || 'a project'), R = r => esc(ROLE[r] || r || 'Builder');
    switch (e.action) {
      case 'joined': return `${t} joined ${e.projectName ? p : 'the tribe'}`;
      case 'project-add': return `${by} added ${t} to ${p}`;
      case 'left': return `${by} left the tribe${e.agents ? ', with their AI helpers' : ''}`;
      case 'left-project': return `${by} left ${p}`;
      case 'tribe-remove': return `${by} removed ${t} from the tribe${e.agents ? ', with their AI helpers' : ''}`;
      case 'remove': return `${by} removed ${t} from ${p}`;
      case 'role': return `${by} changed ${t} from ${R(e.from)} to ${R(e.to)}${e.scope === 'project' ? ` in ${p}` : ''}`;
      case 'owner': return `${by} handed ownership to ${t}`;
      case 'invite-create': return `${by} made an invite link (${e.expiry === 'never' ? 'never ends' : e.expiry === '1d' ? 'ends in 1 day' : 'ends in 7 days'}, ${e.maxUses ? `${e.maxUses} ${e.maxUses === 1 ? 'use' : 'uses'}` : 'no limit'})`;
      case 'invite-cancel': case 'invite-revoke': return `${by} cancelled an invite link`;
      case 'version-approved': return `${by} approved ${e.author ? esc(e.author) + '’s' : 'new'} changes to the main version of ${p}`;
      case 'privilege': return `${by} turned ${e.on ? 'on' : 'off'} a privilege for ${R(e.role)}`;
      case 'privileges-reset': return `${by} put every privilege back to the defaults`;
      case 'preset': return `${by} switched to the ${esc(((grid && grid.presets) || []).find(x => x.id === e.preset)?.label || e.preset)} preset`;
      case 'settings': return `${by} changed the ${esc(e.what || 'settings')}`;
      case 'group.style': return `${by} changed how the group decides`;
      default: return `${by}: ${esc(e.action)}`;
    }
  }
  function activity() {
    if (!log) return wait;
    const ppl = ((data && data.members) || []).filter(m => m.kind === 'person');
    return `<div class="mb-tools mb-kinds" role="group" aria-label="Show">${KINDS.map(([k, l]) => `<button class="mb-seg${lf.kind === k ? ' on' : ''}" data-mb-kind="${k}" aria-pressed="${lf.kind === k}">${l}</button>`).join('')}</div>
      <div class="mb-tools"><select class="input" id="mb-who" aria-label="Filter by person"><option value="">Everyone</option>${ppl.map(m => `<option value="${esc(m.id)}"${lf.who === m.id ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
      <ol class="mb-log">${log.entries.length ? log.entries.map(e => `<li data-kind="${esc(e.kind)}"><time datetime="${esc(e.at)}">${esc(when(e.at))}</time><span>${line(e)}</span></li>`).join('') : '<li class="mb-fine">Nothing here yet.</li>'}</ol>
      <p class="mb-fine">Kept on the tribe's own computer. No message text is stored here.</p>`;
  }

  // ---------- confirm sheet (also used by Leave outside the window) ----------
  function confirmSheet({ title, lines = [], button, danger = true, typeName = '' }) {
    return new Promise(resolve => {
      const old = $('#mb-confirm'); if (old) old.remove();
      document.body.insertAdjacentHTML('beforeend', `<div class="modal" id="mb-confirm" role="alertdialog" aria-modal="true" aria-labelledby="mb-cf-t"><div class="modal-card mb-cf">
        <h3 id="mb-cf-t">${esc(title)}</h3><ul class="mb-cf-list">${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>
        ${typeName ? `<label class="mb-field"><span class="eyebrow">Type the tribe's name to confirm</span><input class="input" id="mb-cf-in" autocomplete="off" spellcheck="false" placeholder="${esc(typeName)}" data-nosave></label>` : ''}
        <div class="mb-cf-acts"><button class="btn" data-cf="no">Cancel</button><button class="btn ${danger ? 'mb-danger-solid' : 'primary'}" data-cf="yes" ${typeName ? 'disabled' : ''}>${esc(button)}</button></div></div></div>`);
      const el = $('#mb-confirm'), yes = el.querySelector('[data-cf="yes"]'), inp = el.querySelector('#mb-cf-in');
      const done = v => { el.remove(); document.removeEventListener('keydown', key, true); resolve(v); };
      const key = e => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
      document.addEventListener('keydown', key, true);
      if (inp) { inp.oninput = () => { yes.disabled = inp.value.trim().toLowerCase() !== typeName.trim().toLowerCase(); }; setTimeout(() => inp.focus(), 30); } else setTimeout(() => el.querySelector('[data-cf="no"]').focus(), 30);
      el.addEventListener('click', e => { if (e.target === el) return done(false); const b = e.target.closest('[data-cf]'); if (b) done(b.dataset.cf === 'yes' ? (inp ? inp.value.trim() : true) : false); });
    });
  }

  // ---------- actions ----------
  const memberOf = id => data && data.members.find(m => m.id === id);
  async function reloadDraw() { await load(); draw(); }
  document.addEventListener('click', async e => {
    const t = e.target.closest && e.target.closest('#mb-body [data-mb], #mb-body [data-mb-tab], #mb-body [data-mb-cell], #mb-body [data-mb-preset], #mb-body [data-mb-exp], #mb-body [data-mb-kind]'); if (!t) return;
    try {
      if (t.dataset.mbTab) { tab = t.dataset.mbTab; open_ = null; draw(); return reloadDraw(); }
      if (t.dataset.mbExp) { mk.expiry = t.dataset.mbExp; return draw(); }
      if (t.dataset.mbKind !== undefined) { lf.kind = t.dataset.mbKind; return reloadDraw(); }
      if (t.dataset.mbCell) { t.disabled = true; grid = await C.api('/team/perms', { method: 'PUT', body: { row: t.dataset.mbCell, role: t.dataset.role, on: t.getAttribute('aria-checked') !== 'true' } }); draw(); return window.TribeRoles && window.TribeRoles.refresh(); }
      if (t.dataset.mbPreset) {
        grid = await C.api('/team/preset', { method: 'POST', body: { preset: t.dataset.mbPreset } }); draw();
        toast(grid.skipped ? 'Preset set, except rows only the owner can change' : 'Preset set'); return window.TribeRoles && window.TribeRoles.refresh();
      }
      const k = t.dataset.mb, id = t.dataset.id, m = id && memberOf(id);
      if (k === 'close') return close();
      if (k === 'every') { close(); return window.TribeRoles.open(); }
      if (k === 'open') { open_ = open_ === id ? null : id; return draw(); }
      if (k === 'unproject') { const pn = (data.projects.find(p => p.id === t.dataset.pid) || {}).name; await C.api('/team/project', { method: 'POST', body: { member: id, project: t.dataset.pid, on: false } }); toast(`${m ? m.name : 'They'} left ${pn || 'the project'}`); return reloadDraw(); }
      if (k === 'remove' && m && window.TribeBeta) { window.TribeBeta.remove(m); return; }   // feat/betakit: the one remove sheet (with Also remove their messages)
      if (k === 'remove' && m) {
        const helpers = data.members.filter(x => x.kind === 'ai' && x.owner === m.id).length;
        const ok = await confirmSheet({ title: `Remove ${m.name} from ${data.tribe}?`, button: 'Remove', lines: m.kind === 'ai' ? ['This AI helper stops working here right away.', 'What it already did stays.']
          : ['Their messages and work stay.', 'Their access ends now, on every phone and computer.', helpers ? `Their AI helpers (${helpers}) are removed too.` : 'Their AI helpers are removed too.', 'Copies on their own computer stay theirs but stop getting updates.'] });
        if (!ok) return;
        await C.api('/team/remove', { method: 'POST', body: { member: m.id } }); toast(`${m.name} is no longer in the tribe`); open_ = null; return reloadDraw();
      }
      if (k === 'owner' && m) {
        const typed = await confirmSheet({ title: `Hand ${data.tribe} over to ${m.name}?`, button: 'Hand over', danger: false, typeName: data.tribe,
          lines: [`${m.name} becomes the owner and can do everything.`, 'You become an admin.', 'Only the new owner can hand it back.'] });
        if (!typed) return;
        await C.api('/team/owner', { method: 'POST', body: { member: m.id, confirm: typed } }); toast(`${m.name} owns the tribe now`); await refresh(); return reloadDraw();
      }
      if (k === 'make') {
        const r = await C.api('/team/invites', { method: 'POST', body: { expiry: mk.expiry, maxUses: Number(mk.uses), project: mk.project } });
        fresh = r.invite.link; return reloadDraw();
      }
      if (k === 'copy') { try { await navigator.clipboard.writeText(fresh); toast('Link copied'); } catch { const i = $('#mb-body .mb-newlink input'); if (i) { i.select(); document.execCommand('copy'); toast('Link copied'); } } return; }
      if (k === 'cancel') { await C.api(`/team/invites/${encodeURIComponent(t.dataset.code)}`, { method: 'DELETE' }); toast('Invite link cancelled'); return reloadDraw(); }
    } catch (err) { toast(err.message); reloadDraw(); }
  });
  document.addEventListener('input', e => {
    if (e.target.id === 'mb-q') { q.text = e.target.value; const pos = e.target.selectionStart; draw(); const i = $('#mb-q'); if (i) { i.focus(); try { i.setSelectionRange(pos, pos); } catch {} } }
  });
  document.addEventListener('change', async e => {
    const el = e.target; if (!el.closest || !el.closest('#mb-body')) return;
    try {
      if (el.id === 'mb-f-role') { q.role = el.value; return draw(); }
      if (el.id === 'mb-f-proj') { q.project = el.value; return draw(); }
      if (el.id === 'mb-uses') { mk.uses = el.value; return; }
      if (el.id === 'mb-for') { mk.project = el.value; return; }
      if (el.id === 'mb-who') { lf.who = el.value; return reloadDraw(); }
      if (el.dataset.mbRole) { await C.api('/team/role', { method: 'POST', body: { member: el.dataset.mbRole, role: el.value } }); toast(`${(memberOf(el.dataset.mbRole) || {}).name || 'They'} is now ${/^[aeiou]/i.test(ROLE[el.value]) ? 'an' : 'a'} ${ROLE[el.value]}`); return reloadDraw(); }
      if (el.dataset.mbAddp && el.value) { await C.api('/team/project', { method: 'POST', body: { member: el.dataset.mbAddp, project: el.value, on: true } }); toast('Added to the project'); return reloadDraw(); }
      if (el.dataset.mbRmp && el.value) { await C.api('/team/project', { method: 'POST', body: { member: el.dataset.mbRmp, project: el.value, on: false } }); toast('Taken out of the project'); return reloadDraw(); }
    } catch (err) { toast(err.message); reloadDraw(); }
  });

  // ---------- leaving ----------
  async function leaveProject(pid) {
    pid = pid || (C.state().project);
    await refresh();
    const p = me && me.projects.find(x => x.id === pid);
    if (!p) return toast('You are not in that project.');
    const SH = window.TribeShell;
    if (p.leave) {   // blocked: say why, and when you made it (or run the tribe), offer the way out that does work
      if (!p.del || !SH || !SH.deleteProject) return toast(p.leave);
      const del = await confirmSheet({ title: `You can’t leave ${p.name} yet`, lines: [p.leave, 'If you’re done with it, you can delete it instead.'], button: 'Delete project…' });
      if (del) SH.deleteProject(pid);
      return;
    }
    const ok = await confirmSheet({ title: `Leave ${p.name}?`, button: 'Leave project', lines: ['Your messages and work in it stay.', 'You stop seeing it, and so do your AI helpers.', 'Someone can invite you back.'] });
    if (!ok) return;
    try {
      await C.api('/team/leave', { method: 'POST', body: { project: pid } }); toast(`You left ${p.name}`);
      const other = me.projects.find(x => x.id !== pid);
      if (other && window.TribeProjects && window.TribeProjects.switchTo) try { await window.TribeProjects.switchTo(other.id); } catch {}
      refresh();
    } catch (err) { toast(err.message); }
  }
  async function leaveTribe() {
    await refresh();
    if (!me) return;
    if (me.leaveTribe) return toast(me.leaveTribe);
    const ok = await confirmSheet({ title: `Leave ${me.tribe}?`, button: 'Leave the tribe', lines: ['Your messages and work stay with the tribe.', 'You are signed out here and on every other device.', 'Your AI helpers leave with you.', 'Someone can invite you back.'] });
    if (!ok) return;
    try {
      await C.api('/team/leave', { method: 'POST', body: {} });
      gone(`You left ${me.tribe}`);
    } catch (err) { toast(err.message); }
  }
  function gone(text) {
    try { const S = window.TribeStore; if (S) S.set({ server: { url: '', token: '' } }); } catch {}
    if ($('#mb-gone')) return;
    document.body.insertAdjacentHTML('beforeend', `<div class="modal" id="mb-gone" role="alertdialog" aria-modal="true" aria-labelledby="mb-gone-t"><div class="modal-card mb-cf"><h3 id="mb-gone-t">${esc(text)}</h3><p class="mb-fine">Your access to this tribe has ended. An invite link brings you back.</p><div class="mb-cf-acts"><button class="btn primary" id="mb-gone-ok">OK</button></div></div></div>`);
    $('#mb-gone-ok').onclick = () => { location.href = location.pathname; };
  }
  document.addEventListener('tribe-member-removed', () => { open_ = null; if (modal() && !modal().classList.contains('hidden')) reloadDraw(); });
  C.on('ws', m => { if (m && m.type === 'team-removed' && !$('#mb-gone')) gone('You are no longer in this tribe'); if (m && m.type === 'perms') { refresh(); if (modal() && !modal().classList.contains('hidden')) reloadDraw(); } });

  // ---------- where it opens from ----------
  function addPeopleButton() {
    const head = $('#ppl-invite'); if (!head) return;
    let b = $('#ppl-manage');
    if (!isLead()) { if (b) b.remove(); return; }
    if (b) return;
    head.insertAdjacentHTML('afterend', '<button class="btn sm" id="ppl-manage" type="button">Manage members</button>');
    $('#ppl-manage').onclick = () => { if (window.TribePeoplePanel) window.TribePeoplePanel.close(); open('people'); };
  }
  new MutationObserver(() => { if ($('#ppl-invite') && !$('#ppl-manage') && isLead()) addPeopleButton(); }).observe(document.body, { childList: true, subtree: true });
  function settings() {
    const S = window.TribeSettings; if (!S || !S.addSection) return false;
    try {
      S.addSection('admin', { id: 'members', title: 'Members', render(el) {
        el.innerHTML = `<div class="set-row" id="set-members"><div class="set-l"><b>Members</b><small>Everyone in the tribe, what each role can do, invite links and activity.</small></div><div class="set-c"><button class="btn" id="set-members-open">Manage members</button></div></div>`;
        el.querySelector('#set-members-open').onclick = () => { S.close(); open('people'); };
      } });
      S.addSection('account', { id: 'leave', title: 'Leave', render(el) {
        el.innerHTML = '<p class="set-note">Loading…</p>';
        refresh().then(r => {
          if (!r) { el.innerHTML = '<span class="set-info">Join a tribe first.</span>'; return; }
          const pid = C.state().project, p = r.projects.find(x => x.id === pid);
          el.innerHTML = `${p ? `<div class="set-row" id="set-leave-project"><div class="set-l"><b>Leave ${esc(p.name)}</b><small>${esc(p.leave || 'You stop seeing this project. Your messages and work stay.')}</small></div><div class="set-c"><button class="btn" id="set-leave-p" ${p.leave ? 'disabled' : ''}>Leave project</button></div></div>` : ''}
            <div class="set-row" id="set-leave-tribe"><div class="set-l"><b>Leave ${esc(r.tribe)}</b><small>${esc(r.leaveTribe || 'Your access ends on every device. Your messages and work stay.')}</small></div><div class="set-c"><button class="btn mb-danger" id="set-leave-t" ${r.leaveTribe ? 'disabled' : ''}>Leave the tribe</button></div></div>`;
          const a = el.querySelector('#set-leave-p'); if (a) a.onclick = () => leaveProject(pid);
          el.querySelector('#set-leave-t').onclick = () => leaveTribe();
        });
      } });
      return true;
    } catch (e) { console.warn('members settings', e); return true; }
  }
  if (!settings()) document.addEventListener('DOMContentLoaded', settings, { once: true });

  C.on('hello', refresh);
  C.on('project', refresh);
  if (C.connected && C.connected()) refresh();
  window.TribeMembers = { open, close, leaveProject, leaveTribe, isLead, refresh, state: () => me };
})();

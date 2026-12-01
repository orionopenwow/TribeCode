// Who decides here (feat/permstyles): the one ladder, drawn the same way in "How we decide" (groupstyle.js), the create
// sheet's Customize (tribenew.js) and Settings. Five stacked choices, in order from one leader to everyone:
//   One leader · Leader + helpers · Approval group · Team vote · Everyone
// The chosen card shows its one or two settings inline (helpers, the group and how many, who votes and the pass mark).
// A plain "What this means" line follows, then a collapsed "Fine-tune" with four toggles per role and per person:
// Can add directly · Can approve · Can vote · Can suggest. The logic lives in decideladder-core.js (shared with the
// server), so this file only draws and edits a ladder object { step, helpers, approvers, need, novote, pass, fine }.
// Public: window.TribeLadder = { html(L, o), wire(root, L, o), line(L, o), core }
//   o: { id, people: [{ id, name, role, roles }], roles: [{ id, name, color }], disabled, onChange(L), fine: bool, open: bool }
(function () {
  'use strict';
  const LC = window.TribeLadderCore;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const T = x => (window.TribeI18n && window.TribeI18n.t ? window.TribeI18n.t(x, x) || x : x);
  const icon = (n, s = 16) => (window.TribeIcons && window.TribeIcons.svg && (!window.TribeIcons.has || window.TribeIcons.has(n)) ? window.TribeIcons.svg(n, s) : '');
  const ICON = { one: 'user', helpers: 'people', group: 'shield', vote: 'vote', everyone: 'globe' };
  const first = n => String(n || '').trim().split(/\s+/)[0] || '?';
  const humans = o => (o.people || []).filter(p => p.role !== 'agent' && p.role !== 'spectator');
  const agents = o => (o.people || []).filter(p => p.role === 'agent');
  const fineOpen = new Map();   // id -> the Fine-tune box was open (kept across redraws)

  const line = (L, o) => (L ? LC.line(L, (o.people && o.people.length) ? o.people : [{ id: 'you', name: 'You', role: 'host', roles: [] }]) : '');
  function chip(p, on, attr, dis, extra = '') {
    return `<button type="button" class="dl-chip" ${attr}="${esc(p.id)}" aria-pressed="${on}"${dis ? ' disabled' : ''}>${on ? icon('check', 14) : ''}<span>${esc(first(p.name))}</span>${extra}</button>`;
  }
  function seg(name, list, cur, text, dis) {
    return `<div class="dl-seg" role="radiogroup" aria-label="${esc(T(name))}">${list.map(v => `<button type="button" role="radio" class="dl-seg-b" data-dl-${name === 'How many must say yes' ? 'need' : 'pass'}="${esc(v)}" aria-checked="${String(v) === String(cur)}"${dis ? ' disabled' : ''}>${esc(T(text[v]))}</button>`).join('')}</div>`;
  }
  const later = () => `<p class="dl-later">${esc(T('You pick the people once friends join.'))}</p>`;
  // the one or two settings of the chosen step
  function settings(L, o) {
    const ps = humans(o), dis = o.disabled;
    const lead = ps.filter(LC.isLeader);
    if (L.step === 'helpers') {
      const others = ps.filter(p => !LC.isLeader(p));
      return `<div class="dl-set"><span class="dl-fl">${esc(T('Helpers'))}</span>${others.length ? `<div class="dl-chips">${lead.map(p => `<span class="dl-chip fixed">${icon('check', 14)}<span>${esc(first(p.name))}</span><small>${esc(T('leader'))}</small></span>`).join('')}${others.map(p => chip(p, L.helpers.includes(p.id), 'data-dl-helper', dis)).join('')}</div>` : later()}</div>`;
    }
    if (L.step === 'group') {
      const g = LC.groupIds(L, o.people || []);
      return `<div class="dl-set"><span class="dl-fl">${esc(T('Approvers'))}</span>${ps.length ? `<div class="dl-chips">${ps.map(p => chip(p, g.includes(p.id), 'data-dl-appr', dis)).join('')}</div>` : later()}
        <span class="dl-fl">${esc(T('How many must say yes'))}</span>${seg('How many must say yes', LC.NEEDS, L.need, LC.NEED_TEXT, dis)}</div>`;
    }
    if (L.step === 'vote') {
      return `<div class="dl-set"><span class="dl-fl">${esc(T('Who has a vote'))} <small>${esc(T('Tap to turn a vote on or off'))}</small></span>${ps.length ? `<div class="dl-chips">${ps.map(p => chip(p, !L.novote.includes(p.id), 'data-dl-vote', dis)).join('')}${agents(o).map(p => `<span class="dl-chip fixed off" title="${esc(T('AI helpers never vote'))}"><span>${esc(first(p.name))}</span><small>${esc(T('AI, suggests'))}</small></span>`).join('')}</div>` : later()}
        <span class="dl-fl">${esc(T('A change passes with'))}</span>${seg('Pass mark', LC.PASSES, L.pass, LC.PASS_TEXT, dis)}</div>`;
    }
    return '';
  }
  function fineHtml(L, o) {
    if (o.fine === false || !(o.people || []).length) return '';
    const rows = LC.rows(L, o.people || [], o.roles || []);
    const tuned = Object.keys(L.fine || {}).length;
    const open = fineOpen.has(o.id) ? fineOpen.get(o.id) : !!o.open;
    return `<details class="dl-fine" id="${esc(o.id)}-fine"${open ? ' open' : ''}><summary>${icon('sliders', 16)}<span>${esc(T('Fine-tune'))}</span>${tuned ? `<small class="dl-tuned">${esc(T('Fine-tuned'))}</small>` : ''}${icon('chev', 16)}</summary>
      <p class="dl-note">${esc(T('Change what one role or one person can do. AI helpers always suggest and never vote or approve.'))}</p>
      <div class="dl-ft" role="table" aria-label="${esc(T('Fine-tune'))}"><div class="dl-ft-r dl-ft-h" role="row"><span role="columnheader"></span>${LC.FLAGS.map(f => `<span role="columnheader">${esc(T(LC.FLAG_TEXT[f]))}</span>`).join('')}</div>
      ${rows.map(r => `<div class="dl-ft-r${r.kind === 'role' ? ' role' : ''}" role="row" data-dl-row="${esc(r.key)}"><span class="dl-ft-n" role="rowheader">${r.color ? `<i class="dl-dot" style="--sw:${esc(r.color)}"></i>` : ''}<b>${esc(r.label)}</b>${r.kind === 'role' ? `<small>${r.count} ${r.count === 1 ? 'person' : 'people'}</small>` : r.leader ? `<small>${esc(T('leader'))}</small>` : ''}</span>
        ${LC.FLAGS.map(f => `<span role="cell"><button type="button" class="dl-tg" data-dl-fine="${esc(r.key)}" data-fl="${f}" aria-pressed="${!!r.flags[f]}" aria-label="${esc(`${r.label}: ${T(LC.FLAG_TEXT[f])}`)}"${o.disabled || (r.locked && r.flags[f]) ? ' disabled' : ''}>${r.flags[f] ? icon('check', 14) : ''}</button></span>`).join('')}</div>`).join('')}</div>
      ${tuned && !o.disabled ? `<button type="button" class="linkish" id="${esc(o.id)}-fine-x">${esc(T('Back to the step’s own settings'))}</button>` : ''}</details>`;
  }
  function html(L, o = {}) {
    const id = o.id || 'dl';
    o = { ...o, id };
    const cards = LC.STEPS.map((s, i) => {
      const on = L && L.step === s, t = LC.TEXT[s];
      return `<li class="dl-card${on ? ' on' : ''}" data-dl-card="${s}"><button type="button" class="dl-pick" role="radio" aria-checked="${on}" data-dl-step="${s}"${o.disabled ? ' disabled' : ''}>
          <span class="dl-n" aria-hidden="true">${i + 1}</span><span class="dl-ic" aria-hidden="true">${icon(ICON[s], 18)}</span>
          <span class="dl-t"><b>${esc(T(t.name))}</b><small>${esc(T(t.line))}</small><small class="dl-fits">${esc(T(t.fits))}</small></span><span class="dl-radio" aria-hidden="true"></span></button>
        ${on ? settings(L, o) : ''}</li>`;
    }).join('');
    return `<div class="dl" id="${esc(id)}"><ol class="dl-steps" role="radiogroup" aria-label="${esc(T('Who decides here'))}">${cards}</ol>
      <p class="dl-means" id="${esc(id)}-means" aria-live="polite"><span class="dl-means-l">${esc(T('What this means'))}</span><span class="dl-means-t">${esc(line(L, o))}</span></p>
      ${L ? fineHtml(L, o) : ''}</div>`;
  }
  // root: the element holding html(); L is edited in place, then o.onChange(L) (the caller redraws or not)
  function wire(root, L, o = {}) {
    const box = root && (root.matches && root.matches('.dl') ? root : root.querySelector('.dl')); if (!box || !L) return;
    const id = o.id || box.id;
    const redraw = () => { const t = document.createElement('div'); t.innerHTML = html(L, { ...o, id }); const n = t.firstElementChild; box.replaceWith(n); wire(n, L, o); if (o.onChange) o.onChange(L); };
    const tog = (arr, v) => { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else arr.push(v); };
    box.querySelectorAll('[data-dl-step]').forEach(b => b.onclick = () => { if (L.step === b.dataset.dlStep) return; L.step = b.dataset.dlStep; redraw(); const f = document.querySelector(`#${id} [data-dl-step="${L.step}"]`); if (f) f.focus(); });
    box.querySelectorAll('[data-dl-helper]').forEach(b => b.onclick = () => { tog(L.helpers, b.dataset.dlHelper); redraw(); });
    box.querySelectorAll('[data-dl-appr]').forEach(b => b.onclick = () => {
      if (!L.approvers.length) L.approvers = LC.groupIds(L, o.people || []).slice();   // the leaders were the group until now
      tog(L.approvers, b.dataset.dlAppr); redraw();
    });
    box.querySelectorAll('[data-dl-vote]').forEach(b => b.onclick = () => { tog(L.novote, b.dataset.dlVote); redraw(); });
    box.querySelectorAll('[data-dl-need]').forEach(b => b.onclick = () => { const v = b.dataset.dlNeed; L.need = v === 'majority' ? v : Number(v); redraw(); });
    box.querySelectorAll('[data-dl-pass]').forEach(b => b.onclick = () => { L.pass = b.dataset.dlPass; redraw(); });
    box.querySelectorAll('[data-dl-fine]').forEach(b => b.onclick = () => {
      const k = b.dataset.dlFine, f = b.dataset.fl, now = b.getAttribute('aria-pressed') === 'true';
      L.fine = L.fine || {}; L.fine[k] = { ...(L.fine[k] || {}), [f]: !now };
      // a person's toggle that now matches what their roles give is no longer needed
      redraw();
    });
    const fd = box.querySelector('.dl-fine'); if (fd) fd.addEventListener('toggle', () => fineOpen.set(id, fd.open));
    const fx = box.querySelector(`#${id}-fine-x`); if (fx) fx.onclick = () => { L.fine = {}; redraw(); };
  }
  window.TribeLadder = { html, wire, line, core: LC };
})();

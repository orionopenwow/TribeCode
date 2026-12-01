// The Board (feat/board, docs/BOARD-RESEARCH.md, server/lanes.js): the Task Board workspace sorts everything a tribe
// keeps track of. On top, a short "Our principles" card (leads edit). Under it, one row of lane chips with counts:
// All · Tasks · Requests · Ideas · Prompts · Plan · Bugs · Decisions. Tasks is the task board as it was (#board); every
// other lane is one calm list: title, who, when, and one action for its lane (Approve, Use, Accept, I'll fix it, Make a
// task). The same single list works on phones. Anyone can flag an item "Doesn't fit our principles?"; a lead resolves it.
// Save to board: a chat chip (chatsense kind "board") and the message ••• menu guess the lane from the words and let the
// person change it in one tap. Every saved item keeps a link back to its message ("See in chat").
// Public: window.TribeLanes = { load, lane(k?), saveFrom(msg), menuItems(m, ch), menuAct(act, m, ch), data() }
(function () {
  'use strict';
  const C = window.TribeClient, K = window.TribeLanesCore;
  if (!C || !K) return;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = (n, s = 15) => (window.TribeIcons ? window.TribeIcons.svg(n, s, 'ln-i') : '');
  const toast = (m, k) => window.TribeApp && window.TribeApp.toast && window.TribeApp.toast(m, k);
  const meId = () => ((C.state() || {}).me || {}).id || '';
  const meRole = () => ((C.state() || {}).me || {}).role || '';
  const first = n => String(n || '').trim().split(/\s+/)[0] || 'Someone';
  const LKEY = 'tribecode.lane';
  const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  const LANES = [['all', 'All', 'list'], ['task', 'Tasks', 'tasks'], ['request', 'Requests', 'inbox'], ['idea', 'Ideas', 'spark'], ['prompt', 'Prompts', 'quill'], ['plan', 'Plan', 'map'], ['bug', 'Bugs', 'bug'], ['decision', 'Decisions', 'vote']];
  const ICON = Object.fromEntries(LANES.map(([k, , i]) => [k, i])); ICON.ask = 'inbox';
  const ADD = { idea: ['Add an idea', 'What if…'], prompt: ['Add a prompt', 'Name it, like “Level brief”'], plan: ['Propose a change to the plan', 'Co-op first, single player later'], decision: ['Log a decision', 'Go with the blue theme'], bug: ['Report a bug', 'What went wrong?'] };
  let cur = lsGet(LKEY) || 'task', d = null, reqs = [], loading = null, sig = '';
  if (!LANES.some(([k]) => k === cur)) cur = 'task';

  function ago(iso) {
    const t = Date.parse(iso || ''); if (!t) return String(iso || '').slice(0, 10);
    const s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 60) return 'just now'; if (s < 3600) return `${Math.floor(s / 60)}m ago`; if (s < 86400) return `${Math.floor(s / 3600)}h ago`; if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
    return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  const pid = () => (C.project && C.project()) || '';
  const on = () => C.connected && C.connected() && C.hasToken && C.hasToken();

  // ---------- data ----------
  async function load() {
    mountShell();
    if (!on()) { d = null; draw(); return; }
    if (loading) return loading;
    loading = (async () => {
      try { d = await C.api('/lanes'); } catch { d = null; }
      try { reqs = window.TribeRequests && pid() ? await window.TribeRequests.list({ project: pid() }) : []; } catch { reqs = []; }
      draw();
    })().finally(() => { loading = null; });
    return loading;
  }
  const tasks = () => { try { return (window.TribeTasks && window.TribeTasks.all ? window.TribeTasks.all() : []).filter(t => t.status !== 'done' && t.status !== 'archived'); } catch { return []; } };
  function items(lane) {
    const L = (d && d.lanes) || {};
    const map = {
      task: () => tasks().map(t => ({ id: t.id, lane: 'task', title: t.title, byName: t.assignee ? nameOf(t.assignee) : '', who: t.assignee ? `${first(nameOf(t.assignee))} has it` : 'Nobody yet', at: t.updated || t.created })),
      request: () => reqs.map(r => ({ id: r.key, lane: 'request', title: `${first(r.byName)} asks to add ${r.files || r.n || ''} change${(r.files || r.n) === 1 ? '' : 's'}`, byName: r.byName, at: r.at || r.sent || '', req: r })).concat((L.asks || []).map(x => ({ ...x, lane: 'ask' }))),
      idea: () => L.ideas || [], prompt: () => L.prompts || [], plan: () => L.plan || [], bug: () => L.bugs || [], decision: () => L.decisions || [],
    };
    if (lane === 'all') return Object.keys(map).flatMap(k => map[k]()).sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
    return map[lane] ? map[lane]() : [];
  }
  const nameOf = id => (((C.state() || {}).members || []).find(m => m.id === id) || {}).name || '';
  const count = lane => lane === 'all' ? null : lane === 'plan' ? items('plan').filter(x => x.status === 'proposed').length : items(lane).length;
  const keyOf = x => `${x.lane === 'ask' ? 'ask' : x.src === 'proposal' ? 'proposal' : x.lane}:${x.id}`;

  // ---------- the shell inside the Task Board view ----------
  function mountShell() {
    const v = $('#view-tasks'); if (!v) return;
    if (!$('#lanes-top')) { const t = document.createElement('div'); t.id = 'lanes-top'; const b = $('#board'); b ? b.before(t) : v.appendChild(t); }
    { const t = $('#lanes-top'), h = v.querySelector('.view-head'); if (h && h.nextElementSibling !== t) h.after(t); }   // first under the title (phones add their own line after it)
    if (!$('#lanes-list')) { const l = document.createElement('div'); l.id = 'lanes-list'; l.className = 'ln-list-wrap'; const b = $('#board'); b ? b.after(l) : v.appendChild(l); }
    v.dataset.lane = cur;
  }
  // board nav pass: Our principles is one quiet line ("Our principles · the first one · Show 4") that opens in place.
  // Leads edit them once they are open. The choice is remembered on this device.
  const PKEY = 'tribecode.principlesOpen';
  let prOpen = lsGet(PKEY) === '1';
  function principlesHtml() {
    if (!d) return '';
    const p = d.principles || {}, lines = String(p.text || '').split('\n').map(l => l.replace(/^[-*]\s+/, '').trim()).filter(Boolean);
    if (!lines.length && !d.canLead) return '';
    const n = lines.length, open = prOpen || !n;
    return `<section class="ln-pr${open ? ' is-open' : ''}" id="ln-principles" aria-labelledby="ln-pr-h"><div class="ln-pr-head">
      <button type="button" class="ln-pr-toggle" id="ln-pr-toggle" aria-expanded="${open}" aria-controls="ln-pr-text"${n ? '' : ' disabled'}><span class="ln-pr-k" id="ln-pr-h">${ic('flag', 14)}Our principles</span>${!open ? `<span class="ln-pr-first">${esc(lines[0])}</span><span class="ln-pr-show">Show ${n}</span>` : n ? '<span class="ln-pr-show">Hide</span>' : ''}</button>
      ${d.canLead && open ? `<button type="button" class="linkish ln-pr-edit" id="ln-pr-edit">${ic('quill', 14)}${n ? 'Edit' : 'Write them'}</button>` : ''}</div>
      <ul class="ln-pr-list" id="ln-pr-text"${open ? '' : ' hidden'}>${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul></section>`;
  }
  // board nav pass: one compact segmented row; a count shows only when the lane holds something. On a narrow desktop
  // column the last lanes fold into "More" (fitChips) instead of being clipped; phones scroll the row.
  function chipsHtml() {
    return `<div class="ln-chips ln-seg" role="tablist" aria-label="Lanes" id="ln-chips">${LANES.map(([k, l, i]) => { const n = count(k); return `<button type="button" role="tab" class="ln-chip" data-lane="${k}" aria-selected="${k === cur}">${ic(i, 14)}<span>${l}</span>${n != null ? `<b class="ln-n${n ? '' : ' is-zero'}">${n}</b>` : ''}</button>`; }).join('')}<button type="button" class="ln-chip-more" id="ln-more" aria-haspopup="menu" hidden><span>More</span>${ic('chev', 14)}</button></div>`;
  }
  const wide = () => !matchMedia('(max-width: 820px)').matches;
  function fitChips() {
    const row = $('#ln-chips'); if (!row) return;
    const chips = [...row.querySelectorAll('.ln-chip')], more = row.querySelector('#ln-more');
    chips.forEach(c => { if (c.hidden) c.hidden = false; });
    if (more) more.hidden = true;
    if (!wide() || !row.clientWidth || row.scrollWidth <= row.clientWidth + 1) return;
    if (more) more.hidden = false;
    for (let i = chips.length - 1; i > 0 && row.scrollWidth > row.clientWidth + 1; i--) if (chips[i].dataset.lane !== cur) chips[i].hidden = true;
    if (more) { const n = chips.filter(c => c.hidden).reduce((a, c) => a + (Number((c.querySelector('.ln-n:not(.is-zero)') || {}).textContent) || 0), 0); more.querySelector('span').textContent = n ? `More · ${n}` : 'More'; }
  }
  if (window.ResizeObserver) { const ro = new ResizeObserver(() => fitChips()); (function watch(n = 0) { const v = $('#view-tasks'); if (v) ro.observe(v); else if (n < 40) setTimeout(() => watch(n + 1), 250); })(); }
  function popMenu(anchor, html, onPick) {
    closePop();
    const m = document.createElement('div'); m.id = 'ln-pop'; m.className = 'ln-pop'; m.setAttribute('role', 'menu'); m.innerHTML = html;
    document.body.appendChild(m);
    const r = anchor.getBoundingClientRect();
    m.style.top = Math.max(8, Math.min(innerHeight - m.offsetHeight - 8, r.bottom + 4)) + 'px';
    m.style.left = Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, r.right - m.offsetWidth)) + 'px';
    const f = m.querySelector('button'); if (f) f.focus({ preventScroll: true });
    anchor.setAttribute('aria-expanded', 'true');
    m.onclick = e => { const b = e.target.closest('[data-pick]'); if (!b) return; closePop(); onPick(b.dataset.pick); };
    setTimeout(() => document.addEventListener('click', function off(ev) { if (!ev.target.closest('#ln-pop')) { closePop(); document.removeEventListener('click', off, true); } }, true), 0);
  }
  function lanesMore(anchor) {
    const hid = [...document.querySelectorAll('#ln-chips .ln-chip[hidden]')];
    popMenu(anchor, hid.map(c => { const k = c.dataset.lane, L = LANES.find(x => x[0] === k), n = count(k); return `<button type="button" role="menuitem" data-pick="${k}" id="ln-more-${k}">${ic(L[2], 14)}${esc(L[1])}${n ? `<b class="ln-n">${n}</b>` : ''}</button>`; }).join(''), setLane);
  }
  // New ▾: Task · Idea · Prompt · Bug · Decision · Plan update. Each opens its lane with the add line ready.
  const NEW = [['task', 'Task', 'tasks'], ['idea', 'Idea', 'spark'], ['prompt', 'Prompt', 'quill'], ['bug', 'Bug', 'bug'], ['decision', 'Decision', 'vote'], ['plan', 'Plan update', 'map']];
  function newKind(anchor) {
    popMenu(anchor, NEW.map(([k, l, i]) => `<button type="button" role="menuitem" data-pick="${k}" id="ln-new-${k}">${ic(i, 14)}${l}</button>`).join(''), addTo);
  }
  function addTo(k) {
    if (k === 'task') { setLane('task'); setTimeout(() => { const i = $('#tk-add'); if (i) i.focus(); }, 60); return; }
    setLane(k); setTimeout(() => { const i = $('#ln-add-t'); if (i) i.focus(); else if (d && !d.canAdd) toast('Your role can read the Board but not add to it.'); }, 80);
  }
  document.addEventListener('click', e => {
    const k = e.target.closest && e.target.closest('#tk-new-kind, #ln-new'); if (!k) return;
    e.preventDefault();
    if (k.id === 'ln-new' && ADD[cur]) return addTo(cur);
    newKind(k.closest('#tk-newgrp') || k);
  });
  function draw() {
    mountShell();
    const top = $('#lanes-top'), list = $('#lanes-list'); if (!top || !list) return;
    const v = $('#view-tasks'); if (v) v.dataset.lane = cur;
    const s = JSON.stringify([d, reqs.map(r => [r.key, r.status]), cur, tasks().map(t => [t.id, t.title, t.assignee, t.status])]);
    const editing = top.querySelector('#ln-pr-form');
    if (!editing) { const th = principlesHtml() + chipsHtml(); if (top.__h !== th) { top.__h = th; top.innerHTML = th; wireTop(top); } fitChips(); }
    if (s === sig && list.firstChild) return; sig = s;
    if (cur === 'task') { list.innerHTML = ''; list.hidden = true; return; }
    list.hidden = false;
    if (!d) { list.innerHTML = `<p class="faint ln-none">The Board shares what your tribe keeps track of. Start a tribe or join one to use it.</p>`; return; }
    const rows = items(cur), add = ADD[cur] && d.canAdd ? addHtml(cur) : '';
    const reqSlot = cur === 'request' ? `<div id="ln-req" class="ln-req"></div>` : '';
    const body = rows.filter(x => cur !== 'request' || x.lane === 'ask').map(rowHtml).join('');
    const empty = !rows.length ? `<p class="faint ln-none">${esc(EMPTY[cur] || 'Nothing here yet.')}</p>` : '';
    list.innerHTML = `${add}${reqSlot}<div class="ln-list" role="list">${body}</div>${cur === 'request' ? '' : empty}`;
    if (cur === 'request' && window.TribeRequests && pid()) window.TribeRequests.mount(list.querySelector('#ln-req'), { project: pid(), bare: true, onCount: () => {} });
    wireList(list);
  }
  const EMPTY = { all: 'Nothing on the Board yet. Save a chat message to it, or add something to a lane.', idea: 'No ideas yet. “What if…” in chat can be saved here.', prompt: 'No prompts yet. Save one that worked, so the tribe can use it too.', plan: 'No plan changes waiting.', bug: 'No open bugs.', decision: 'No decisions logged yet. “Let’s go with…” in chat can be saved here.' };
  function addHtml(lane) {
    const [label, ph] = ADD[lane], long = lane === 'prompt' || lane === 'plan';
    return `<form class="ln-add" id="ln-add" data-lane="${lane}"><label class="ln-add-l"><span class="eyebrow">${esc(label)}</span>
      <span class="ln-add-row"><input class="input" id="ln-add-t" maxlength="160" placeholder="${esc(ph)}" aria-label="${esc(label)}" autocomplete="off">
      <button type="submit" class="btn primary ln-add-go">${ic('plus', 14)}Add</button></span></label>
      ${long ? `<textarea class="input ln-add-x" id="ln-add-x" rows="2" maxlength="6000" placeholder="${lane === 'prompt' ? 'The prompt itself' : 'Why, in a sentence (optional)'}" aria-label="${lane === 'prompt' ? 'Prompt text' : 'Why'}"></textarea>` : ''}</form>`;
  }
  function rowHtml(x) {
    const f = d && d.flags && d.flags[keyOf(x)];
    const who = x.who || (x.byName ? first(x.byName) : '');
    const meta = [who, x.at ? ago(x.at) : '', x.lane === 'prompt' ? `used ${x.used || 0} time${x.used === 1 ? '' : 's'}` : '', x.lane === 'bug' && x.assigneeName ? `${first(x.assigneeName)} is on it` : '', x.lane === 'plan' && x.status !== 'proposed' ? `${x.status === 'accepted' ? 'Accepted' : 'Declined'} by ${first(x.decidedByName)}` : ''].filter(Boolean).join(' · ');
    return `<article class="ln-row" role="listitem" data-key="${esc(keyOf(x))}" data-ln="${esc(x.lane)}" data-id="${esc(x.id)}">
      <span class="ln-ico" aria-hidden="true">${ic(ICON[x.lane] || 'list', 16)}</span>
      <div class="ln-main"><b class="ln-t">${esc(x.title)}</b>
        <span class="ln-meta">${cur === 'all' ? `<span class="ln-lane">${esc(K.LABEL[x.lane] || '')}</span>` : ''}<span>${esc(meta)}</span>${x.link ? `<button type="button" class="linkish ln-see" data-see="${esc(x.link.channel)}/${esc(x.link.msgId)}">See in chat</button>` : ''}</span>
        ${x.lane === 'prompt' && x.text ? `<p class="ln-text">${esc(String(x.text).slice(0, 220))}</p>` : x.lane === 'plan' && x.text && x.text !== x.title ? `<p class="ln-text">${esc(String(x.text).slice(0, 220))}</p>` : ''}
        ${f ? flagHtml(f) : ''}</div>
      <div class="ln-acts">${actHtml(x)}<button type="button" class="btn sm ghost ln-more" data-more aria-label="More for ${esc(x.title)}" aria-haspopup="menu">${ic('more', 15)}</button></div></article>`;
  }
  function flagHtml(f) {
    if (f.resolved) return `<p class="ln-flag is-done">${ic('check', 13)}<span>Checked by ${esc(first(f.resolvedByName))}${f.note ? `: ${esc(f.note)}` : ''}</span></p>`;
    return `<p class="ln-flag" data-flag="1">${ic('flag', 13)}<span>${esc(first(f.byName))} asks if this fits our principles: “${esc(f.reason)}”</span>${d.canLead ? `<button type="button" class="linkish ln-resolve" data-resolve>Resolve</button>` : ''}</p>`;
  }
  function actHtml(x) {
    const b = (act, label, primary) => `<button type="button" class="btn sm${primary ? ' primary' : ''}" data-act="${act}">${esc(label)}</button>`;
    switch (x.lane) {
      case 'task': return b('open', 'Open');
      case 'request': return x.req && x.req.canDecide && x.req.status === 'waiting' ? b('approve', 'Approve', true) : `<span class="ln-state">${esc(x.req && x.req.status === 'changes' ? 'Asked for changes' : 'Waiting')}</span>`;
      case 'ask': return b('askwho', 'Ask someone');
      case 'prompt': return b('use', 'Use', true);
      case 'plan': return x.status === 'proposed' ? (d.canLead ? b('decline', 'Decline') + b('accept', 'Accept', true) : `<span class="ln-state">Waiting for a lead</span>`) : '';
      case 'bug': return x.assignee ? '' : b('fix', 'I’ll fix it', true) + (d.canLead ? b('assign', 'Assign') : '');
      case 'idea': return b('totask', 'Make a task');
      default: return '';
    }
  }

  // ---------- wiring ----------
  function setLane(k) {
    if (!LANES.some(([x]) => x === k)) return;
    cur = k; lsSet(LKEY, k); sig = '';
    const run = () => { draw(); const c = document.querySelector(`#ln-chips [data-lane="${k}"]`); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'nearest', inline: 'nearest' }); };
    window.TribeMotion && window.TribeMotion.swap ? window.TribeMotion.swap(run) : run();
    if (k === 'task' && window.TribeTasks && window.TribeTasks.render) try { window.TribeTasks.render(); } catch {}
  }
  function wireTop(top) {
    top.querySelectorAll('[data-lane]').forEach(b => b.onclick = () => setLane(b.dataset.lane));
    const tl = top.querySelector('#ln-chips');
    if (tl) tl.onkeydown = e => { if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return; const bs = [...tl.querySelectorAll('[data-lane]')], i = bs.indexOf(document.activeElement); if (i < 0) return; const n = bs[(i + (e.key === 'ArrowRight' ? 1 : -1) + bs.length) % bs.length]; n.focus(); e.preventDefault(); };
    const ed = top.querySelector('#ln-pr-edit'); if (ed) ed.onclick = () => editPrinciples(top);
    const tg = top.querySelector('#ln-pr-toggle'); if (tg) tg.onclick = () => { prOpen = !prOpen; lsSet(PKEY, prOpen ? '1' : '0'); top.__h = ''; draw(); const n = $('#ln-pr-toggle'); if (n) n.focus({ preventScroll: true }); };
    const mo = top.querySelector('#ln-more'); if (mo) mo.onclick = () => lanesMore(mo);
  }
  function editPrinciples(top) {
    const box = top.querySelector('#ln-principles'); if (!box || box.querySelector('#ln-pr-form')) return;
    const text = (d.principles && d.principles.text) || '';
    box.querySelector('#ln-pr-text').outerHTML = `<form id="ln-pr-form" class="ln-pr-form"><textarea class="input" id="ln-pr-in" rows="5" maxlength="1200" aria-label="Our principles, one per line">${esc(text)}</textarea>
      <p class="faint ln-pr-hint">One per line. Short and plain. AI helpers read these too.</p>
      <div class="ln-pr-btns"><button type="button" class="btn" id="ln-pr-no">Cancel</button><button type="submit" class="btn primary" id="ln-pr-save">Save</button></div></form>`;
    const f = box.querySelector('#ln-pr-form'), inp = f.querySelector('#ln-pr-in'); inp.focus();
    box.querySelector('#ln-pr-edit').hidden = true;
    f.querySelector('#ln-pr-no').onclick = () => { f.remove(); top.__h = ''; draw(); };
    f.onsubmit = async e => {
      e.preventDefault();
      try { const r = await C.api('/lanes/principles', { method: 'PUT', body: { text: inp.value } }); d.principles = r.principles; f.remove(); top.__h = ''; draw(); toast('Principles saved. AI helpers read them too.'); }
      catch (err) { toast(err.message, 'err'); }
    };
  }
  function wireList(list) {
    const add = list.querySelector('#ln-add');
    if (add) add.onsubmit = async e => {
      e.preventDefault();
      const t = add.querySelector('#ln-add-t'), x = add.querySelector('#ln-add-x'), lane = add.dataset.lane; if (!t.value.trim()) return t.focus();
      const body = { lane, title: t.value.trim() }; if (x) { if (lane === 'prompt') body.text = x.value; else body.why = body.text = x.value; }
      try { const r = await C.api('/lanes/items', { method: 'POST', body }); toast(r.say || 'Added.'); t.value = ''; if (x) x.value = ''; await load(); const n = $('#ln-add-t'); if (n) n.focus(); }
      catch (err) { toast(err.message, 'err'); }
    };
    list.querySelectorAll('.ln-row').forEach(row => {
      const x = items(cur).find(i => keyOf(i) === row.dataset.key) || items('all').find(i => keyOf(i) === row.dataset.key); if (!x) return;
      row.querySelectorAll('[data-act]').forEach(b => b.onclick = () => act(b.dataset.act, x, b));
      const see = row.querySelector('[data-see]'); if (see) see.onclick = () => { const [ch, id] = see.dataset.see.split('/'); jump(ch, id); };
      const more = row.querySelector('[data-more]'); if (more) more.onclick = () => moreMenu(x, more);
      const rs = row.querySelector('[data-resolve]'); if (rs) rs.onclick = () => resolve(x);
    });
  }
  async function act(a, x, btn) {
    if (btn) btn.disabled = true;
    try {
      if (a === 'open') { window.TribeTasks && window.TribeTasks.open && (setLane('task'), window.TribeTasks.open(x.id)); return; }
      if (a === 'approve') { await C.api(`/projects/${encodeURIComponent(pid())}/living/waiting/${encodeURIComponent(x.id)}/approve`, { method: 'POST', body: { note: '' } }); toast('Added to the main version.'); }
      if (a === 'askwho') { window.TribeRequests && window.TribeRequests.askChange({ pid: pid() }); if (btn) btn.disabled = false; return; }
      if (a === 'use') {
        const text = x.text || x.title;
        try { await navigator.clipboard.writeText(text); } catch { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch {} ta.remove(); }
        window.__lnCopied = text;
        await C.api(`/lanes/items/${encodeURIComponent(x.id)}/use`, { method: 'POST', body: {} });
        toast('Copied. Paste it into your AI.');
      }
      if (a === 'accept' || a === 'decline') { await C.api(`/lanes/items/${encodeURIComponent(x.id)}/${a}`, { method: 'POST', body: {} }); toast(a === 'accept' ? 'Accepted. The plan and the vision now include it.' : 'Declined.'); }
      if (a === 'fix') { await C.api(`/bugs/${encodeURIComponent(x.id)}`, { method: 'PATCH', body: { assignee: 'me', status: 'progress' } }); toast('It is yours. Good luck.'); }
      if (a === 'assign') { if (btn) btn.disabled = false; return pickPerson(x); }
      if (a === 'totask') { await C.api('/tasks', { method: 'POST', body: { title: x.title, body: x.text ? String(x.text).slice(0, 1000) : undefined } }); toast('Made it a task.'); if (window.TribeTasks && window.TribeTasks.load) window.TribeTasks.load(); }
    } catch (e) { toast(e.message, 'err'); if (btn) btn.disabled = false; return; }
    sig = ''; await load();
  }
  function pickPerson(x) {
    const ppl = ((C.state() || {}).members || []).filter(m => m.role !== 'spectator').slice(0, 12);
    const sh = window.TribeUI.sheet({ kind: 'decision', eyebrow: 'Bugs', title: `Who fixes “${x.title}”?`, id: 'ln-assign',
      body: `<div class="ln-people">${ppl.map(p => `<button type="button" class="btn ln-person" data-to="${esc(p.id)}">${esc(p.name)}</button>`).join('')}</div>` });
    sh.el.querySelectorAll('[data-to]').forEach(b => b.onclick = async () => {
      try { await C.api(`/bugs/${encodeURIComponent(x.id)}`, { method: 'PATCH', body: { assignee: b.dataset.to } }); sh.close(); toast(`Given to ${first(b.textContent)}.`); sig = ''; load(); } catch (e) { toast(e.message, 'err'); }
    });
  }
  function closePop() { const m = $('#ln-pop'); if (m) m.remove(); }
  function moreMenu(x, anchor) {
    closePop();
    const own = x.by === meId(), canRm = ['prompt', 'plan', 'ask'].includes(x.lane) && (own || (d && d.canLead));
    const f = d && d.flags && d.flags[keyOf(x)];
    const m = document.createElement('div'); m.id = 'ln-pop'; m.className = 'ln-pop'; m.setAttribute('role', 'menu');
    m.innerHTML = `${meRole() !== 'spectator' && (!f || f.resolved) ? `<button type="button" role="menuitem" data-m="flag">${ic('flag', 14)}Doesn’t fit our principles?</button>` : ''}
      ${x.link ? `<button type="button" role="menuitem" data-m="see">${ic('chat', 14)}See in chat</button>` : ''}
      ${x.lane === 'prompt' ? `<button type="button" role="menuitem" data-m="use">${ic('copy', 14)}Copy for my AI</button>` : ''}
      ${canRm ? `<button type="button" role="menuitem" data-m="rm" class="danger">${ic('delete', 14)}Remove</button>` : ''}`;
    if (!m.querySelector('button')) return;
    document.body.appendChild(m);
    const r = anchor.getBoundingClientRect();
    m.style.top = Math.max(8, Math.min(innerHeight - m.offsetHeight - 8, r.bottom + 4)) + 'px';
    m.style.left = Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, r.right - m.offsetWidth)) + 'px';
    m.querySelector('button').focus();
    m.onclick = async e => {
      const b = e.target.closest('[data-m]'); if (!b) return; closePop();
      if (b.dataset.m === 'flag') return flagIt(x);
      if (b.dataset.m === 'see') return jump(x.link.channel, x.link.msgId);
      if (b.dataset.m === 'use') return act('use', x);
      if (b.dataset.m === 'rm') { try { await C.api(`/lanes/items/${encodeURIComponent(x.id)}`, { method: 'DELETE' }); toast('Removed.'); sig = ''; load(); } catch (err) { toast(err.message, 'err'); } }
    };
    setTimeout(() => document.addEventListener('click', function off(ev) { if (!ev.target.closest('#ln-pop')) { closePop(); document.removeEventListener('click', off, true); } }, true), 0);
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#ln-pop')) closePop(); });
  function flagIt(x) {
    const sh = window.TribeUI.sheet({ kind: 'decision', eyebrow: 'Our principles', title: 'Doesn’t fit our principles?', id: 'ln-flag-sheet',
      body: `<p class="faint ln-flag-what">“${esc(x.title)}”</p><label class="ln-flag-l"><span class="faint">Why might it not fit?</span><input class="input" id="ln-flag-in" maxlength="300" placeholder="It adds a second way to do the same thing" autocomplete="off"></label>`,
      foot: '<button type="button" class="btn" id="ln-flag-no">Cancel</button><button type="button" class="btn primary" id="ln-flag-go">Flag it</button>' });
    const inp = sh.el.querySelector('#ln-flag-in');
    const go = async () => {
      if (!inp.value.trim()) return inp.focus();
      try { await C.api('/lanes/flag', { method: 'POST', body: { key: keyOf(x), reason: inp.value.trim(), title: x.title } }); sh.close(); toast('Flagged. A lead will look at it.'); sig = ''; load(); } catch (e) { toast(e.message, 'err'); }
    };
    sh.el.querySelector('#ln-flag-go').onclick = go; sh.el.querySelector('#ln-flag-no').onclick = () => sh.close();
    inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
  }
  function resolve(x) {
    const f = (d.flags || {})[keyOf(x)] || {};
    const sh = window.TribeUI.sheet({ kind: 'decision', eyebrow: 'Our principles', title: 'Resolve this flag', id: 'ln-resolve-sheet',
      body: `<p class="faint ln-flag-what">“${esc(x.title)}”: ${esc(f.reason || '')}</p><label class="ln-flag-l"><span class="faint">A note for the tribe (optional)</span><input class="input" id="ln-res-in" maxlength="300" placeholder="It fits: it replaces the old way" autocomplete="off"></label>`,
      foot: '<button type="button" class="btn" id="ln-res-no">Cancel</button><button type="button" class="btn primary" id="ln-res-go">Resolve</button>' });
    const go = async () => {
      try { await C.api('/lanes/flag/resolve', { method: 'POST', body: { key: keyOf(x), note: sh.el.querySelector('#ln-res-in').value.trim() } }); sh.close(); toast('Resolved.'); sig = ''; load(); } catch (e) { toast(e.message, 'err'); }
    };
    sh.el.querySelector('#ln-res-go').onclick = go; sh.el.querySelector('#ln-res-no').onclick = () => sh.close();
  }
  // back to the message a saved item came from
  function jump(ch, id) {
    const A = window.TribeApp; if (!A) return;
    A.show('chat');
    if (ch && ch !== 'general' && window.TribeDM && window.TribeDM.openChannel) try { window.TribeDM.openChannel(ch); } catch {}
    let n = 0;
    (function find() {
      const el = document.querySelector(`.chat:not(.hidden) .msg[data-id="${CSS.escape(id)}"], #chat-list .msg[data-id="${CSS.escape(id)}"]`);
      if (el) { el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1400); return; }
      if (++n < 20) setTimeout(find, 120); else toast('That message is further back than what is loaded.');
    })();
  }

  // ---------- Save to board ----------
  // msg: { id, channel, text }. Saves in one tap: the guessed lane is the primary button, every other lane a chip.
  function saveFrom(msg) {
    return new Promise(resolveP => {
      const g = K.guess(msg.text || '');
      let done = false;
      const others = K.SAVE.filter(l => l !== g.lane);
      const sh = window.TribeUI.sheet({ kind: 'decision', eyebrow: 'Save to board', title: 'Save this message', id: 'ln-save',
        body: `<div class="ln-save"><blockquote class="ln-quote">${esc(String(msg.text || '').slice(0, 300))}</blockquote>
          <label class="ln-save-l"><span class="faint">Title</span><input class="input" id="ln-save-t" maxlength="160" value="${esc(g.title)}" autocomplete="off"></label>
          <button type="button" class="btn primary ln-save-go" data-save="${g.lane}" id="ln-save-go">${ic(ICON[g.lane], 15)}Save to ${esc(K.LABEL[g.lane])}</button>
          <div class="ln-save-or"><span class="faint">Or save to</span><div class="ln-save-chips">${others.map(l => `<button type="button" class="ln-chip" data-save="${l}">${ic(ICON[l], 14)}<span>${esc(K.LABEL[l])}</span></button>`).join('')}</div></div></div>`,
        onClose: () => { if (!done) resolveP({ say: 'Not saved.' }); } });
      sh.el.querySelectorAll('[data-save]').forEach(b => b.onclick = async () => {
        sh.el.querySelectorAll('[data-save]').forEach(x => { x.disabled = true; });
        try {
          const r = await C.api('/lanes/save', { method: 'POST', body: { channel: msg.channel || 'general', msgId: msg.id, lane: b.dataset.save, title: sh.el.querySelector('#ln-save-t').value.trim() } });
          done = true; sh.close(); toast(r.say || 'Saved to the Board.'); sig = ''; if (document.body.dataset.view === 'tasks') load(); else d = null;
          resolveP({ say: r.say || 'Saved to the Board.', lane: r.lane });
        } catch (e) { toast(e.message, 'err'); sh.el.querySelectorAll('[data-save]').forEach(x => { x.disabled = false; }); }
      });
    });
  }
  // the message ••• menu (chatx.js)
  const menuItems = (m, ch) => m && m.text && !m.enc && !m.vote && !/^dm-/.test(String(ch || '')) && meRole() !== 'spectator' && meRole() !== 'agent' ? `<button role="menuitem" data-act="lane-save">${ic('pin', 15)}Save to board</button>` : '';
  const menuAct = (act, m, ch) => { if (act === 'lane-save') return saveFrom({ id: m.id, channel: ch, text: m.text }); };
  (function reg(n = 0) {
    if (window.TribeChatSense && window.TribeChatSense.register) { window.TribeChatSense.register('board', { run: msg => saveFrom(msg) }); return; }
    if (n < 50) setTimeout(() => reg(n + 1), 200);
  })();

  // ---------- live ----------
  const visible = () => document.body.dataset.view === 'tasks';
  if (C.on) {
    C.on('ws', m => { if (!m || !visible()) return; if (['lanes', 'bug', 'suggest', 'proposal', 'living', 'task', 'tasks'].includes(m.type)) { clearTimeout(load.t); load.t = setTimeout(load, 300); } });
    C.on('project', () => { d = null; reqs = []; sig = ''; if (visible()) setTimeout(load, 200); });
  }
  window.TribeLanes = { load, lane: k => (k ? setLane(k) : cur), saveFrom, menuItems, menuAct, data: () => d, jump };
})();

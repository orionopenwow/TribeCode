// Requests (feat/requests, docs/LIVING-REPO.md §5, docs/REQUESTS-RESEARCH.md): the one way to put your changes into
// the main version, and the one list of what others asked to add.
//
//   The bar      Files › Code and the project dashboard. One primary button: "Add to main" when the project's rule
//                lets you straight in, "Ask to add" otherwise. It shows how many of your changes are not in the main
//                version yet, and has a one-line note, prefilled in plain words. Saves are already versions: this is
//                the "these are ready" moment. Sent: "Waiting for Camp". Asked for changes: the note, then the bar again.
//   The list     "Maya asks to add 3 changes to Game": avatar, the files in plain words, +12 −3, Open (the diff in
//                History), Approve / Ask for changes / Discard for leads, the status for everyone else. It sits at the
//                top of the inbox (notify.js calls inboxHtml) and as a card on the project dashboard (#pj-req-slot).
//                Cards are approvals.js cards (kind living-merge); nothing is duplicated.
//   Ask to change  "Ask Maya to change this" from a file, a request or a person's profile: a task for Maya with the
//                file or request linked (server/requests.js). If Maya let her AI helper work on its own, it may take it
//                once Maya says yes.
//   GitHub       With Backup on GitHub, each request is also a pull request there. Opening the list checks GitHub,
//                then again every few minutes while the list is on screen.
// Public: window.TribeRequests = { mount(el, { project?, bare?, onCount? }), list({ project? | all? }) -> Promise<[request]>,
//   count({ project? | all?, mine? }) -> Promise<n>, bar(el, pid), card(el, pid), inboxHtml(approvals), askChange(o), offer(box, id), refresh() }
(function () {
  'use strict';
  const C = window.TribeClient; if (!C) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = m => window.TribeApp && window.TribeApp.toast && window.TribeApp.toast(m);
  const ic = (n, s = 15) => (window.TribeIcons ? window.TribeIcons.svg(n, s) : '');
  const meId = () => ((C.state() || {}).me || {}).id || '';
  const members = () => (C.state() || {}).members || [];
  const member = id => members().find(m => m.id === id) || null;
  const pname = pid => (((C.state() || {}).projects || []).find(p => p.id === pid) || {}).name || 'the project';
  const first = n => String(n || '').trim().split(/\s+/)[0] || 'them';
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const base = p => String(p || '').split('/').pop();
  const plainFiles = list => { const n = (list || []).map(base); return n.length <= 3 ? n.join(', ') : `${n.slice(0, 3).join(', ')} and ${n.length - 3} more`; };
  const names = list => (list || []).length <= 2 ? (list || []).join(' and ') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
  const lv = pid => `/projects/${encodeURIComponent(pid)}/living`;
  const avatar = (id, nm) => { const m = member(id) || { name: nm || '?', color: '' }; return window.TribeProfiles && window.TribeProfiles.avatar ? window.TribeProfiles.avatar(m, 'rq-av') : `<span class="rq-av">${esc((nm || '?').charAt(0).toUpperCase())}</span>`; };

  const cache = new Map();   // pid -> { at, data }
  async function load(pid, fresh) {
    const c = cache.get(pid); if (!fresh && c && Date.now() - c.at < 4000) return c.data;
    const data = await C.api(lv(pid)); cache.set(pid, { at: Date.now(), data }); return data;
  }

  // ---------- the bar: Add to main / Ask to add ----------
  function barHtml(d, pid) {
    const m = d && d.mine; if (!m) return '';
    const ask = m.mode === 'ask', n = m.unsent, lead = (m.waitingOn || []).map(first);
    const status = m.status === 'waiting' || m.status === 'conflict'
      ? `<p class="rq-status" data-rq-status="waiting">${ic('clock', 14)}<span>${m.status === 'conflict' ? `Your ${plural(m.sentFiles, 'change')} need a person to put them together` : `Your ${plural(m.sentFiles, 'change')} ${m.sentFiles === 1 ? 'is' : 'are'} waiting for ${esc(names(lead) || 'a lead')}`}</span>${m.pr && m.pr.url ? `<a class="linkish" href="${esc(m.pr.url)}" target="_blank" rel="noopener noreferrer">On GitHub</a>` : ''}<button type="button" class="linkish" data-rq-open="${esc(m.key)}">Open</button></p>`
      : m.status === 'changes' && m.note ? `<p class="rq-status rq-changes" data-rq-status="changes">${ic('chat', 14)}<span>Asked for changes: “${esc(m.note)}”</span></p>` : '';
    const gh = m.gh ? `<p class="rq-gh">${esc(m.gh)}</p>` : '';
    if (!n) return status || gh ? `<div class="rq-bar rq-quiet" data-mode="${ask ? 'ask' : 'add'}">${status}${gh}</div>` : '';
    const label = ask ? 'Ask to add' : 'Add to main';
    return `<div class="rq-bar" data-mode="${ask ? 'ask' : 'add'}">${status}
      <div class="rq-row1"><span class="rq-sum"><span><b>${plural(n, 'change')}</b> not in the main version yet</span><small>${esc(plainFiles(m.files.map(f => f.path)))} · <i class="add">+${m.add}</i> <i class="del">−${m.del}</i></small></span></div>
      <div class="rq-send"><input class="input rq-msg" maxlength="200" value="${esc(m.suggestion)}" aria-label="What you changed, in a few words" placeholder="What you changed">
        <button type="button" class="btn primary rq-go" data-rq-go="${esc(pid)}">${esc(label)}<span class="rq-n" aria-label="${plural(n, 'change')}">${n}</span></button></div>
      <p class="rq-why">${ask ? 'A lead looks at them before they join the main version.' : 'Everyone gets them straight away.'}</p>${gh}</div>`;
  }
  function wireBar(box, pid, redraw) {
    const go = box.querySelector('[data-rq-go]');
    if (go) go.onclick = async () => {
      const msg = (box.querySelector('.rq-msg') || {}).value || '';
      go.disabled = true;
      try {
        const r = await C.api(`${lv(pid)}/send`, { method: 'POST', body: { message: msg } });
        toast(r.conflict ? 'Those changes clash with the main version. Open History to pick how to put them together.' : r.added ? 'Added to the main version.' : `Sent. ${names((r.waitingOn || []).map(first)) || 'A lead'} will look at them.`);
      } catch (e) { toast(e.message); }
      cache.delete(pid); redraw();
    };
    box.querySelectorAll('[data-rq-open]').forEach(b => b.onclick = () => window.TribeVersions && window.TribeVersions.open(pid, { waiting: b.dataset.rqOpen }));
  }
  async function bar(el, pid) {
    if (!el || !pid) return;
    const draw = async fresh => {
      let d; try { d = await load(pid, fresh); } catch { el.innerHTML = ''; return; }
      if (!el.isConnected) return;
      const h = barHtml(d, pid);
      if (el.__rq === h) return; el.__rq = h;
      el.innerHTML = h; el.hidden = !h; wireBar(el, pid, () => draw(true));
    };
    el.__rqDraw = draw; mounted.add(el); el.dataset.rqPid = pid;
    return draw(true);
  }

  // ---------- the list ----------
  // r: { key, by, byName, files|n, names, add, del, message, status, note, waitingOn, pr, gh, approval, project, mine }
  function rowHtml(r, o) {
    const n = r.n != null ? r.n : r.files, files = r.names || [];
    const can = o.decide && !r.mine && !r.answered;
    const state = r.answered && r.status === 'waiting' ? 'You approved. Waiting for the others.' : r.status === 'conflict' ? 'Needs a person to put them together' : r.status === 'changes' ? `Asked for changes${r.note ? `: “${esc(r.note)}”` : ''}` : (r.waitingOn || []).length ? `Waiting for ${esc(names(r.waitingOn.map(first)))}` : 'Waiting for a lead';
    const acts = can && r.status !== 'conflict' && r.status !== 'changes'
      ? `<input class="input rq-note"${o.inbox ? ` data-cm="${esc(r.approval || '')}"` : ''} maxlength="500" placeholder="A note for ${esc(first(r.byName))} (optional)" aria-label="Note">
         <div class="rq-acts${o.inbox ? ' nf-living' : ''}"><span class="rq-sp"></span><button type="button" class="btn sm nf-discard" data-lv-discard="${esc(r.approval || '')}" data-proj="${esc(r.project)}" data-rq-act="discard">Discard</button><button type="button" class="btn sm nf-deny" data-decide="deny" data-ap="${esc(r.approval || '')}" data-rq-act="changes">Ask for changes</button><button type="button" class="btn sm primary nf-approve" data-decide="approve" data-ap="${esc(r.approval || '')}" data-rq-act="approve">Approve</button></div>`
      : `<div class="rq-acts"><span class="rq-state" data-rq-state="${esc(r.status)}">${state}</span></div>`;
    return `<article class="rq-item" data-rq="${esc(r.key)}" data-proj="${esc(r.project)}">${avatar(r.by, r.byName)}
      <div class="rq-main"><b class="rq-t">${esc(r.mine ? `You asked to add ${plural(n, 'change')}` : `${first(r.byName)} asks to add ${plural(n, 'change')}`)} to ${esc(pname(r.project))}</b>
        <span class="rq-filesrow"><small class="rq-files">${esc(plainFiles(files))}${files.length ? ' · ' : ''}<i class="add">+${r.add}</i> <i class="del">−${r.del}</i></small><button type="button" class="linkish rq-open" data-lv-see="${esc(r.approval || '')}" data-proj="${esc(r.project)}" data-rq-open="${esc(r.key)}">Open</button></span>
        ${r.message ? `<p class="rq-msgline">“${esc(r.message)}”</p>` : ''}
        ${r.progress ? progHtml(r.progress) : ''}
        ${r.pr && r.pr.url ? `<a class="linkish rq-ghl" href="${esc(r.pr.url)}" target="_blank" rel="noopener noreferrer">Also on GitHub</a>` : r.gh ? `<p class="rq-gh">${esc(r.gh)}</p>` : ''}
        ${acts}${o.askChange ? `<button type="button" class="linkish rq-askchg" data-rq-askchg="${esc(r.key)}" data-proj="${esc(r.project)}">Ask someone to change this</button>` : ''}</div></article>`;
  }
  // feat/permstyles: "1 of 2 approvals" / "3 of 5 votes · passes at 3", with a small bar
  function progHtml(p) {
    const m = /^(\d+) of (\d+)(?: votes?)?(?: · passes at (\d+))?/.exec(p) || [], yes = Number(m[1]) || 0, need = Number(m[3] || m[2]) || 1;
    return `<span class="dl-prog rq-prog" data-rq-prog><i aria-hidden="true"><b style="width:${Math.min(100, Math.round((yes / need) * 100))}%"></b></i>${esc(p)}</span>`;
  }
  // The inbox section (notify.js): pending living-merge approvals, from what the inbox already has
  function inboxHtml(aps) {
    const me = meId();
    const list = (aps || []).filter(a => a.kind === 'living-merge' && a.status === 'pending' && a.req && ((a.to || []).includes(me) || a.by === me || (member(a.by) || {}).owner === me));
    if (!list.length) return '';
    const rows = list.map(a => rowHtml({ key: a.req.key, by: a.by, byName: a.byName, n: a.req.n, names: a.req.files, add: a.req.add, del: a.req.del, message: a.req.message, status: 'waiting', waitingOn: a.toNames, pr: a.req.pr, gh: a.req.gh, approval: a.id, project: a.project, mine: a.by === me || (member(a.by) || {}).owner === me, progress: a.progress || '', answered: !!(a.answers && a.answers[me]) },
      { decide: (a.to || []).includes(me), inbox: true })).join('');
    setTimeout(() => list.forEach(a => a.project && poke(a.project)), 0);
    return `<section class="rq-inbox" id="nf-requests" aria-labelledby="nf-rq-h"><span class="eyebrow" id="nf-rq-h">Requests</span>${rows}</section>`;
  }
  // ---------- the list as a component: mount(el, opts), list(opts), count(opts) ----------
  // opts: { project (default: the open one), bare (just the rows, no card and no bar of your own: for a lane of a
  // bigger board), onCount(n) }. The dashboard card is mount(slot) with the defaults.
  const othersOf = (d, pid) => (d.waiting || []).filter(w => !w.mine && w.status !== 'draft').map(w => ({ ...w, project: pid, canDecide: !!(d.can && d.can.decide) }));
  // the requests waiting in one project (or in every project you can see): [{ key, byName, files, add, del, status, waitingOn, project, ... }]
  async function list(o = {}) {
    const pids = o.project ? [o.project] : o.all ? ((C.state() || {}).projects || []).map(p => p.id) : [C.project && C.project()].filter(Boolean);
    const out = [];
    for (const pid of pids) { try { out.push(...othersOf(await load(pid), pid)); } catch {} }
    return out;
  }
  // how many wait: by default the ones you decide (o.mine: false counts every waiting request)
  async function count(o = {}) { const l = await list(o); return l.filter(w => o.mine === false || (w.canDecide && w.status === 'waiting')).length; }
  async function mount(el, o = {}) {
    const pid = o.project || (C.project && C.project()); if (!el || !pid) return;
    const draw = async fresh => {
      let d; try { d = await load(pid, fresh); } catch { el.innerHTML = ''; return; }
      if (!el.isConnected) return;
      const others = othersOf(d, pid);
      const mineBar = o.bare ? '' : barHtml(d, pid);
      if (o.onCount) try { o.onCount(others.length); } catch {}
      const rows = others.length ? `<div class="rq-list">${others.map(w => rowHtml(w, { decide: d.can && d.can.decide, askChange: true })).join('')}</div>` : '';
      const h = o.bare ? (rows || `<p class="faint rq-none">Nothing is waiting to be added.</p>`) : !others.length && !mineBar ? '' : `<section class="card rq-card" id="rq-card" aria-labelledby="rq-card-h"><span class="eyebrow">Main version</span><h3 id="rq-card-h">Requests</h3>
        ${rows}
        ${mineBar ? `<div class="rq-mine" id="rq-mine">${mineBar}</div>` : ''}</section>`;
      if (el.__rq === h) return; el.__rq = h; el.innerHTML = h; if (!o.bare) lastCard.set(pid, h);
      const mb = el.querySelector('#rq-mine'); if (mb) wireBar(mb, pid, () => draw(true));
      wireList(el, () => draw(true));
      if (others.some(w => w.pr)) poke(pid);
    };
    el.__rqDraw = draw; mounted.add(el); el.dataset.rqPid = pid;
    if (!o.bare && !el.firstElementChild && lastCard.get(pid)) { el.__rq = lastCard.get(pid); el.innerHTML = el.__rq; const mb = el.querySelector('#rq-mine'); if (mb) wireBar(mb, pid, () => draw(true)); wireList(el, () => draw(true)); }   // the dashboard redrew: no blink
    return draw(o.bare || !lastCard.has(pid));
  }
  const card = (el, pid) => mount(el, { project: pid });
  const lastCard = new Map();
  function wireList(root, redraw) {
    root.querySelectorAll('.rq-item').forEach(it => {
      const pid = it.dataset.proj, key = it.dataset.rq;
      it.querySelectorAll('[data-rq-open]').forEach(b => b.onclick = () => window.TribeVersions && window.TribeVersions.open(pid, { waiting: key }));
      it.querySelectorAll('[data-rq-act]').forEach(b => b.onclick = async () => {
        const act = b.dataset.rqAct, note = (it.querySelector('.rq-note') || {}).value || '';
        if (act === 'discard' && !confirm('Put these changes aside? They won’t join the main version.')) return;
        b.disabled = true;
        try { const r = await C.api(`${lv(pid)}/waiting/${encodeURIComponent(key)}/${act}`, { method: 'POST', body: { note } });
          toast(act === 'approve' ? (r.counted ? `Approved. ${r.progress || 'Waiting for the others.'}` : r.conflict ? 'They changed the same lines. Open it to pick how to put them together.' : 'Added to the main version.') : act === 'changes' ? 'Asked for changes.' : 'Put aside.'); }
        catch (e) { toast(e.message); }
        cache.delete(pid); redraw();
      });
      it.querySelectorAll('[data-rq-askchg]').forEach(b => b.onclick = () => askChange({ pid, request: key }));
    });
  }

  // ---------- GitHub: check gently while requests are on screen ----------
  const poked = new Map();
  function poke(pid) {
    const t = poked.get(pid) || 0; if (Date.now() - t < 170_000) return;
    poked.set(pid, Date.now());
    C.api(`${lv(pid)}/check`, { method: 'POST', body: {} }).then(r => { if (r && r.closed) { cache.delete(pid); refresh(); } }).catch(() => {});
  }
  const mounted = new Set();
  function refresh() { for (const el of [...mounted]) { if (!el.isConnected) { mounted.delete(el); continue; } el.__rqDraw && el.__rqDraw(true); } }
  setInterval(() => { if (document.hidden) return; for (const el of mounted) if (el.isConnected && el.querySelector('.rq-item, .rq-status')) poke(el.dataset.rqPid); if (document.getElementById('nf-requests')) document.querySelectorAll('#nf-requests .rq-item').forEach(x => poke(x.dataset.proj)); }, 60_000);
  if (C.on) C.on('ws', m => { if (m && (m.type === 'living' || m.type === 'versions') && m.project) { cache.delete(m.project); clearTimeout(refresh.t); refresh.t = setTimeout(refresh, 250); } });

  // ---------- Ask someone to change this ----------
  function askChange(o) {
    o = o || {}; const pid = o.pid || (C.project && C.project());
    const me = meId();
    const people = members().filter(m => m.role !== 'agent' && m.role !== 'spectator' && m.id !== me);
    if (!people.length) return toast('Invite a friend first, then you can ask them.');
    let to = o.to && people.some(p => p.id === o.to) ? o.to : people[0].id;
    const what = o.path ? base(o.path) : o.request ? 'these changes' : 'something';
    const sh = window.TribeUI.sheet({ kind: 'decision', eyebrow: 'Ask for a change', title: o.path ? base(o.path) : `Ask someone to change ${what}`, id: 'rq-ask',
      body: `<div class="rq-ask"><span class="faint">Who</span><div class="rq-people" role="radiogroup" aria-label="Who">${people.map(p => `<button type="button" role="radio" class="rq-person" data-to="${esc(p.id)}" aria-checked="${p.id === to}">${avatar(p.id, p.name)}<span>${esc(first(p.name))}</span></button>`).join('')}</div>
        <label class="rq-ask-l"><span class="faint">What should change?</span><input class="input" id="rq-ask-note" maxlength="300" placeholder="Make the title bigger" autocomplete="off"></label>
        <p class="faint rq-ask-ai" id="rq-ask-ai" hidden></p></div>`,
      foot: '<button type="button" class="btn" id="rq-ask-no">Cancel</button><button type="button" class="btn primary" id="rq-ask-go"></button>' });
    const go = sh.el.querySelector('#rq-ask-go'), aiLine = sh.el.querySelector('#rq-ask-ai');
    let helpers = [];
    C.api('/requests/helpers').then(r => { helpers = r.helpers || []; paint(); }).catch(() => {});
    const paint = () => {
      const p = member(to) || {};
      go.textContent = `Ask ${first(p.name)} to change this`;
      sh.el.querySelectorAll('[data-to]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.to === to)));
      aiLine.hidden = !helpers.includes(to); aiLine.textContent = `${first(p.name)}’s AI helper may take it once ${first(p.name)} says yes.`;
    };
    paint();
    sh.el.querySelectorAll('[data-to]').forEach(b => b.onclick = () => { to = b.dataset.to; paint(); });
    sh.el.querySelector('#rq-ask-no').onclick = () => sh.close();
    go.onclick = async () => {
      go.disabled = true;
      try { const r = await C.api('/requests/change', { method: 'POST', body: { project: pid, to, path: o.path || '', request: o.request || '', note: sh.el.querySelector('#rq-ask-note').value.trim() } });
        sh.close(); toast(r.helper ? `Asked. ${first(r.to)} says yes, then ${r.helper} can take it.` : `Asked. ${first(r.to)} gets a task to accept.`);
        if (window.TribeTasks && window.TribeTasks.load) window.TribeTasks.load();
      } catch (e) { toast(e.message); go.disabled = false; }
    };
    sh.el.querySelector('#rq-ask-note').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); go.click(); } };
  }
  // a person's profile: "Ask Maya to change something" (profiles.js calls this after drawing the card)
  function offer(box, id) {
    if (!box || box.querySelector('[data-rq-offer]')) return;
    const m = member(id); if (!m || m.role === 'agent' || id === meId() || !C.project || !C.project()) return;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn tonal'; b.dataset.rqOffer = id;
    b.innerHTML = `${ic('quill', 15)}Ask ${esc(first(m.name))} to change something`;
    b.onclick = () => askChange({ to: id });
    box.appendChild(b);
  }

  // the dashboard slot (projects.js leaves #pj-req-slot)
  setInterval(() => { const sl = document.getElementById('pj-req-slot'); const pid = C.project && C.project(); if (sl && pid && C.connected && C.connected() && (sl.dataset.rqPid !== pid || !mounted.has(sl))) card(sl, pid); }, 500);

  window.TribeRequests = { progHtml, mount, list, count, bar, card, inboxHtml, askChange, offer, refresh, rowHtml };
})();

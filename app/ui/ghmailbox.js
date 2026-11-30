// Keep the tribe going on GitHub when everyone's offline (docs/GITHUB-MAILBOX.md). A friend's device side.
//
//   card(el, { pid, can, offline })  inside the Backup on GitHub card (ghconnect.js): the switch "Keep the tribe going on
//                                    GitHub when everyone's offline" with its three honest lines, this device's own GitHub
//                                    for writing, and Publish to GitHub Pages with the live address and Copy.
//   connect({ pid })                 the Connect GitHub sheet, device mode: a token for the backup only. It is kept on
//                                    this device (localStorage), sent only to GitHub, never to the tribe's computer,
//                                    never logged.
//   mode()                           'github' while the tribe can't be reached and this device writes through GitHub ·
//                                    'readonly' (no token here: the device's copy, as before) · 'off'
// While 'github': polls the tribe-data line every ~45 s with ETags (a 304 is free), shows others' new messages and tasks
// as if live (TribeClient.inject), and sends what waits in the outbox (project chat) plus tasks added or changed here to
// this person's own files. When the tribe is back it asks the tribe's computer to catch up at once.
// Public: window.TribeGhMailbox = { card, connect, mode, tasks, addTask, setTask, poll, info, forget }
(function (root) {
  'use strict';
  const C = () => root.TribeClient, K = () => root.TribeGhMailCore, UI = () => root.TribeUI;
  const T = (s, v) => { let t = root.TribeI18n && root.TribeI18n.t ? root.TribeI18n.t(s, s) || s : s; if (v) for (const k in v) t = t.split('{' + k + '}').join(v[k]); return t; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, k) => { const A = root.TribeApp; if (A && A.toast) A.toast(m, k); };
  const ico = (n, s = 14) => (root.TribeIcons ? root.TribeIcons.svg(n, s) : '');
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };
  const API = () => String(root.TRIBE_GITHUB_API || 'https://api.github.com').replace(/\/+$/, '');
  const POLL = () => Number(root.TRIBE_GHMB_POLL_MS) || 45000;
  const server = () => { try { return C().base(); } catch { return ''; } };
  const pidNow = () => { try { return C().project() || ''; } catch { return ''; } };
  const IKEY = pid => 'tribecode.ghmb:' + server() + '|' + pid;           // { on, repo } learnt while connected
  const TKEY = repo => 'tribecode.ghmb.token:' + repo;                    // this device's own token (never leaves but to GitHub)
  const QKEY = pid => 'tribecode.ghmb.waiting:' + server() + '|' + pid;   // task events not yet on GitHub
  const info = pid => ls.get(IKEY(pid || pidNow()), null) || {};
  const tokenFor = repo => (repo ? ls.get(TKEY(repo), '') : '') || '';
  const meId = () => { try { return (C().state().me || {}).id || ''; } catch { return ''; } };

  async function learn(pid) {   // while connected: whether the switch is on and where the backup is
    pid = pid || pidNow(); const c = C(); if (!pid || !c || !c.connected || !c.connected()) return info(pid);
    try { const r = await c.api('/ghmailbox?project=' + encodeURIComponent(pid)); ls.set(IKEY(pid), { on: !!r.on, repo: r.repo || '', pages: r.pages || null }); } catch {}
    return info(pid);
  }
  function mode() {
    const c = C(); if (!c || !c.hasToken || !c.hasToken() || (c.connected && c.connected())) return 'off';
    const O = root.TribeOffline; if (O && O.active && O.active()) return 'off';
    const i = info(); if (!i.on || !i.repo) return 'off';
    return tokenFor(i.repo) && meId() ? 'github' : 'readonly';
  }

  // ---------- reading and writing through GitHub ----------
  let cli = null, cliKey = '', last = { tasks: [], taskSig: {} }, timer = null, busy = false, wasGithub = false;
  function client() {
    const i = info(), tok = tokenFor(i.repo); if (!i.repo || !tok) return null;
    const k = i.repo + '|' + tok.length + tok.slice(-4);
    if (!cli || cliKey !== k) { cli = K().client({ api: API(), token: tok, repo: i.repo }); cliKey = k; }
    return cli;
  }
  const shown = id => !!document.querySelector(`#chat-list .msg[data-id="${CSS.escape(id)}"]`);
  function show(pid, files) {
    const c = C();
    for (const e of K().chatFrom(pid, files)) if (!shown(e.id)) c.inject({ type: 'chat', channel: 'general', message: { id: e.id, at: e.at, by: e.by, text: e.text, ...(e.cid ? { cid: e.cid } : {}), via: 'github' } });
    last.tasks = K().tasksFrom(pid, files);
    for (const t of last.tasks) { const sig = JSON.stringify(t); if (last.taskSig[t.id] !== sig) { last.taskSig[t.id] = sig; c.inject({ type: 'task', task: t }); } }
  }
  // what waits: project chat from the outbox, task events made here
  function waiting(pid) {
    const me = meId(), evs = [], items = [];
    for (const it of (C().outbox ? C().outbox() : [])) {
      if (it.method !== 'POST' || !/^\/chat\/general$/.test(it.path) || (it.project && it.project !== pid) || !it.body || it.body.enc || typeof it.body.text !== 'string') continue;
      const ev = K().cleanEvent({ t: 'chat', id: 'g' + String(it.body.cid || it.id).replace(/[^\w-]/g, '').slice(0, 30).padEnd(11, '0'), by: me, at: new Date(it.at || Date.now()).toISOString(), text: it.body.text, cid: it.body.cid });
      if (ev) { evs.push(ev); items.push(it.id); }
    }
    return { evs: evs.concat(ls.get(QKEY(pid), []) || []), items };
  }
  async function send(pid) {
    const c = client(), me = meId(); if (!c || !me) return 0;
    const { evs, items } = waiting(pid); if (!evs.length) return 0;
    const chat = evs.filter(e => e.t === 'chat'), task = evs.filter(e => e.t !== 'chat'), cut = new Date(Date.now() - 30 * 864e5).toISOString();
    const add = (now, p, list) => { const had = K().parse(now[p] || ''), ids = new Set(had.map(x => x.id)); const next = had.concat(list.filter(e => !ids.has(e.id))).filter(e => String(e.at) >= cut); return next.length === had.length && list.every(e => ids.has(e.id)) ? null : K().jsonl(next); };
    await c.commit(null, { message: `TribeCode: from ${me}`, update: now => {
      const out = {};
      if (chat.length) { const v = add(now, K().paths.chat(pid, me), chat); if (v != null) out[K().paths.chat(pid, me)] = v; }
      if (task.length) { const v = add(now, K().paths.tasks(pid, me), task); if (v != null) out[K().paths.tasks(pid, me)] = v; }
      return out;
    } });
    items.forEach(id => C().unqueue(id));
    const sentIds = new Set(task.map(e => e.id)); ls.set(QKEY(pid), (ls.get(QKEY(pid), []) || []).filter(e => !sentIds.has(e.id)));
    for (const e of chat) C().inject({ type: 'chat', channel: 'general', message: { id: e.id, at: e.at, by: e.by, text: e.text, cid: e.cid, via: 'github' } });
    return evs.length;
  }
  async function poll() {
    if (busy || mode() !== 'github') return;
    busy = true;
    const pid = pidNow();
    try {
      await send(pid).catch(e => note(e));
      const c = client(); if (!c) return;
      const h = await c.head(K().LINE);
      if (h.changed && h.sha) show(pid, (await c.read(pid + '/', K().LINE, h.sha)).files);
      ok();
    } catch (e) { note(e); }
    finally { busy = false; }
  }
  let lastErr = '';
  const ok = () => { lastErr = ''; };
  function note(e) {
    const m = e && e.status === 401 ? T('GitHub didn’t accept the token on this device. Connect GitHub again.') : e && (e.status === 403 || e.status === 404) ? T('This token can’t reach your tribe’s GitHub copy.') : T('Can’t reach GitHub right now. Trying again soon.');
    if (m !== lastErr) { lastErr = m; toast(m); }
  }
  // tasks made here while the tribe is offline
  function queueEv(pid, ev) { const q = ls.get(QKEY(pid), []) || []; q.push(ev); ls.set(QKEY(pid), q.slice(-200)); clearTimeout(queueEv.t); queueEv.t = setTimeout(poll, 1200); }
  function addTask({ title, status }) {
    const pid = pidNow(), now = new Date().toISOString();
    const task = K().cleanTask({ id: 't-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 5), title, status: status || 'backlog' });
    const t = { ...task, by: meId(), created: now, updated: now, order: Date.now(), viaGitHub: true };
    queueEv(pid, { t: 'task.add', id: K().newId(), by: meId(), at: now, task });
    last.tasks.push(t); last.taskSig[t.id] = JSON.stringify(t); return t;
  }
  function setTask(id, changes) {
    const pid = pidNow(), set = {}; if (changes.status) set.status = changes.status; if (changes.title) set.title = changes.title;
    if (!Object.keys(set).length) return;
    queueEv(pid, { t: 'task.set', id: K().newId(), by: meId(), at: new Date().toISOString(), task: id, set });
  }
  const tasks = () => last.tasks.slice();

  // ---------- the loop: start while the tribe can't be reached, catch up when it's back ----------
  function check() {
    const m = mode();
    if (m === 'github' && !timer) { timer = setInterval(poll, POLL()); setTimeout(poll, 300); }
    if (m !== 'github' && timer) { clearInterval(timer); timer = null; }
    if (m === 'github') wasGithub = true;
    const c = C();
    if (wasGithub && c && c.connected && c.connected()) {   // back: the tribe's computer catches up from GitHub now
      wasGithub = false;
      c.api('/ghmailbox/catchup', { method: 'POST', body: { project: pidNow() } }).catch(() => {});
    }
    if (root.TribeStatus && root.TribeStatus.refresh) try { root.TribeStatus.refresh(); } catch {}
  }
  (function hook(n) {
    const c = C(); if (!c || !c.on) { if (n < 60) setTimeout(() => hook(n + 1), 250); return; }
    c.on('status', () => setTimeout(check, 50));
    c.on('hello', () => learn().then(check));
    c.on('outbox', () => { if (mode() === 'github') { clearTimeout(hook.t); hook.t = setTimeout(poll, 800); } });
    c.on('ws', m => { if (m && m.type === 'ghmailbox') learn(); });
    setInterval(check, 5000);
  })(0);

  // ---------- this device's own GitHub (the Connect GitHub sheet, device mode) ----------
  function connect(o = {}) {
    const pid = o.pid || pidNow(), i = info(pid);
    if (!UI() || !UI().sheet) return null;
    const repo = i.repo || '';
    const sh = UI().sheet({ id: 'ghc-sheet', kind: 'steps', eyebrow: 'GitHub', title: T('Connect GitHub'),
      body: `<div class="ghc ghmb-dev" data-ghc="device">
        <p class="ph-lead">${esc(T('To write while the tribe is offline, this device talks to {repo} on GitHub with your own token.', { repo: repo || T('your tribe’s GitHub copy') }))}</p>
        <a class="btn" id="ghmb-make" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">${ico('key')}${esc(T('Make a token on GitHub'))}</a>
        <label class="ph-lab" for="ghmb-tok">${esc(T('Your token'))}</label>
        <input class="input" id="ghmb-tok" type="password" autocomplete="off" spellcheck="false" placeholder="github_pat_…">
        <p class="ph-note ghmb-keep" id="ghmb-keep">${ico('lock', 12)}${esc(T('Your token stays on this device. It never goes to the tribe’s computer.'))}</p>
        <details class="su-more"><summary>${esc(T('Which token'))}</summary><p class="ph-note">${esc(T('A fine-grained token for {repo} with Contents: read and write. GitHub allows that when the copy is in your account or a shared organization. Otherwise use a classic token with repo access.', { repo: repo || 'owner/name' }))}</p></details>
        <p class="ph-note ghmb-err" id="ghmb-err" role="alert" hidden></p></div>`,
      foot: `<button type="button" class="btn" id="ghmb-cancel">${esc(T('Cancel'))}</button><span style="flex:1"></span><button type="button" class="btn primary" id="ghmb-go">${esc(T('Connect'))}</button>` });
    const err = sh.el.querySelector('#ghmb-err'), go = sh.el.querySelector('#ghmb-go'), inp = sh.el.querySelector('#ghmb-tok');
    sh.el.querySelector('#ghmb-cancel').onclick = () => sh.close();
    go.onclick = async () => {
      const tok = inp.value.trim(); err.hidden = true;
      if (!/^[\w-]{20,400}$/.test(tok)) { err.textContent = T('That token doesn’t look right.'); err.hidden = false; return; }
      if (!repo) { err.textContent = T('Your tribe isn’t backed up on GitHub yet.'); err.hidden = false; return; }
      go.disabled = true;
      try {
        const r = await fetch(`${API()}/repos/${repo}`, { headers: { Authorization: 'Bearer ' + tok, Accept: 'application/vnd.github+json' } });
        if (!r.ok) throw Object.assign(new Error(''), { status: r.status });
        ls.set(TKEY(repo), tok); inp.value = '';
        sh.close(); toast(T('Connected. When the tribe is offline, this device writes through GitHub.'), 'ok');
        check(); if (o.after) o.after();
      } catch (e) {
        err.textContent = e && e.status === 401 ? T('GitHub didn’t accept that token.') : e && e.status ? T('That token can’t reach {repo}. Check it has Contents: read and write for it.', { repo }) : T('Can’t reach GitHub right now.');
        err.hidden = false; go.disabled = false;
      }
    };
    setTimeout(() => inp.focus(), 50);
    return sh;
  }
  function forget(pid) { const i = info(pid); if (i.repo) ls.set(TKEY(i.repo), null); cli = null; check(); }

  // ---------- the card part (inside Backup on GitHub) ----------
  async function card(el, o = {}) {
    if (!el) return;
    const pid = o.pid || pidNow(), c = C();
    let v = null;
    if (!o.offline) try { v = await c.api('/ghmailbox?project=' + encodeURIComponent(pid)); ls.set(IKEY(pid), { on: !!v.on, repo: v.repo || '', pages: v.pages || null }); } catch {}
    if (!el.isConnected) return;
    const i = info(pid), on = v ? v.on : !!i.on, repo = (v && v.repo) || i.repo || '', pages = (v && v.pages) || i.pages || null;
    const canSwitch = !!(v && v.can) && !o.offline, ready = !v || v.ready;
    const mine = tokenFor(repo), tribeComputer = (() => { try { return (c.state().me || {}).role === 'host'; } catch { return false; } })();   // the tribe's computer writes with the owner's sign-in
    el.className = 'ghmb'; el.dataset.on = on ? '1' : '0';
    el.innerHTML = `<div class="ghmb-row"><label class="ghmb-sw" for="ghmb-on-${esc(pid)}"><span class="ghmb-t">${esc(T('Keep the tribe going on GitHub when everyone’s offline'))}</span>
        <input type="checkbox" role="switch" id="ghmb-on-${esc(pid)}" data-ghmb="on"${on ? ' checked' : ''}${canSwitch && (ready || on) ? '' : ' disabled'}></label></div>
      <ul class="ghmb-lines" data-ghmb-lines>
        <li>${esc(T('Updates about every minute, not live.'))}</li>
        <li>${esc(T('GitHub stores these messages. The copy is private, but GitHub can read it.'))}</li>
        <li>${esc(T('Each friend needs a GitHub account to write.'))}</li></ul>
      ${v && !v.ready && canSwitch ? `<p class="ghmb-why faint" data-ghmb-why>${esc(T(v.why))}</p>` : ''}
      ${!canSwitch && v ? `<p class="ghmb-why faint">${esc(T('The owner or a lead turns this on.'))}</p>` : ''}
      ${on && !tribeComputer ? `<div class="ghmb-dev-row" data-ghmb-dev>${mine
        ? `<span class="ghmb-ok">${ico('check', 13)}${esc(T('This device can write through GitHub'))}</span><button type="button" class="linkish" data-ghmb="forget">${esc(T('Remove'))}</button>`
        : `<button type="button" class="btn sm" data-ghmb="device">${ico('github', 14)}${esc(T('Connect GitHub on this device'))}</button><span class="faint">${esc(T('To write while the tribe is offline.'))}</span>`}</div>` : ''}
      <section class="ghmb-pub" data-ghmb-pub><span class="ghb-lab">${esc(T('Website on GitHub'))}</span>
        <div class="ghmb-pub-row">${v && v.canPublish && !o.offline ? `<button type="button" class="btn sm primary" data-ghmb="publish">${esc(pages ? T('Publish again') : T('Publish'))}</button>` : ''}
        ${pages && pages.url ? `<a class="ghmb-url" data-ghmb-url href="${esc(pages.url)}" target="_blank" rel="noopener noreferrer">${esc(pages.url.replace(/^https:\/\//, ''))}</a><button type="button" class="btn sm" data-ghmb="copy">${ico('link', 13)}${esc(T('Copy'))}</button>` : `<span class="faint">${esc(T('Puts your website online at a github.io address.'))}</span>`}</div>
        <p class="ghmb-msg faint" data-ghmb-msg aria-live="polite"></p></section>`;
    const msg = el.querySelector('[data-ghmb-msg]');
    const sw = el.querySelector('[data-ghmb="on"]');
    if (sw) sw.onchange = async () => {
      const want = sw.checked; sw.disabled = true;
      try { await c.api('/ghmailbox', { method: 'PUT', body: { project: pid, on: want } }); await card(el, o); const m = el.querySelector('[data-ghmb-msg]'); if (m) m.textContent = want ? T('On. When everyone’s offline, friends keep going through GitHub.') : T('Off. Nothing new goes to GitHub for this.'); }
      catch (e) { sw.checked = !want; sw.disabled = false; msg.textContent = (e && e.message) || ''; }
    };
    const dv = el.querySelector('[data-ghmb="device"]'); if (dv) dv.onclick = () => { if (o.before) o.before(); connect({ pid, after: () => card(el, o) }); };
    const fg = el.querySelector('[data-ghmb="forget"]'); if (fg) fg.onclick = () => { forget(pid); card(el, o); };
    const pb = el.querySelector('[data-ghmb="publish"]');
    if (pb) pb.onclick = async () => {
      pb.disabled = true; msg.textContent = T('Publishing…');
      try { const r = await c.api('/ghmailbox/publish', { method: 'POST', body: { project: pid } }); await card(el, o); const m = el.querySelector('[data-ghmb-msg]'); if (m) m.textContent = r.note ? T(r.note) : T('Live. It can take a minute to show the first time.'); }
      catch (e) { pb.disabled = false; msg.textContent = (e && e.message) || T('Couldn’t publish right now.'); }
    };
    const cp = el.querySelector('[data-ghmb="copy"]');
    if (cp) cp.onclick = async () => { try { await navigator.clipboard.writeText(pages.url); msg.textContent = T('Copied.'); } catch { msg.textContent = pages.url; } };
  }

  root.TribeGhMailbox = { card, connect, mode, tasks, addTask, setTask, poll, info, learn, forget };
})(typeof window !== 'undefined' ? window : globalThis);

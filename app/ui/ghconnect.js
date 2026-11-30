// Connect GitHub: the one flow (feat/setup-github, docs/GITHUB-CONNECT.md). Every door opens this:
//   setup's "GitHub" choice (tribenew.js mounts the block inline), the Sharing and backup card and its More options
//   (livingrepo.js github(), offline.js), a project's "Connect a code repository" (projects.js), Settings and Ctrl K.
// Three steps, one sheet:
//   1. Sign in (feat/githubtap): three short lines on what GitHub does, then github.js draws the way in that fits:
//      this computer's GitHub login, "Connect GitHub" (a short code approved on github.com) when a client id exists
//      (config/github-client-id, env or Settings), or a token from GitHub's prefilled token page. The owner's own GitHub
//      app sits under "Advanced". The token is sent once to the host, kept there, and never comes back to any browser.
//   2. Pick or create where the project goes on GitHub, in one click (GET/POST /api/github/repos).
//   3. Done: connected as @name, the link, and when it was last backed up.
// A tribe that lives only in this browser has no host to keep a sign-in, so there the block asks for owner/name and an
// optional token that stays on this device (setuplocal.js github.connect does the work, as before).
// p12: backup(el, o) draws the one "Backup on GitHub" card (Agents & office, Where it lives): On/Off (backs up a moment
// after every save), "Backed up a minute ago", what is and isn't backed up, where to see it on GitHub, and "Get the latest
// from GitHub" for a friend when nobody's computer is on (copies.js fromGitHub). savedTail(pid) is the quiet words the
// designers add to "Saved" while the backup is on.
// p15 (the living repo, server/living.js, docs/LIVING-REPO.md): the card also holds "Who can change the main version"
// (Everyone · Leads and admins · Nobody without an OK; leads pick, everyone sees), "History" (versions.js) and how many
// changes are waiting for an OK. They work with no GitHub at all. "Get the latest from GitHub" brings GitHub's changes
// into the project on this computer (sync.js pull) and falls back to the friend's read-only copy when it can't.
// feat/githubtap: a friend who opens the card sees "What this means for you" (no account needed, their name stays on
// their changes) and an optional "Connect your own GitHub" (open({ self: true })).
// Public: window.TribeGitHubConnect = { open(o), mount(el, o) -> { value(), resolve() }, slug(name), status(), chip(el, o), backup(el, o), savedTail(pid) }
(function () {
  'use strict';
  const C = () => window.TribeClient, OFF = () => window.TribeOffline, L = () => window.TribeLocalSetup, UI = () => window.TribeUI;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = m => window.TribeApp && window.TribeApp.toast && window.TribeApp.toast(m);
  const T = (t, v) => { let r = window.TribeI18n && window.TribeI18n.t ? window.TribeI18n.t(t, t) || t : t; if (v) for (const k in v) r = r.split('{' + k + '}').join(v[k]); return r; };
  const solo = () => !!(OFF() && OFF().solo && OFF().solo());
  const live = () => !!(C() && C().connected && C().connected()) && !solo();
  const pidNow = () => (window.TribeProjects && window.TribeProjects.current && window.TribeProjects.current()) || (C() && C().project && C().project()) || '';
  const slug = n => String(n || '').normalize('NFKD').replace(/[^\w\s.-]+/g, '').trim().replace(/\s+/g, '-').replace(/^[.-]+|[.-]+$/g, '').toLowerCase().slice(0, 90) || 'my-project';
  const parse = v => { const m = String(v || '').trim().replace(/\.git$/, '').match(/(?:github\.com[/:])?([\w.-]+)\/([\w.-]+)\/?$/); return m ? `${m[1]}/${m[2]}` : ''; };
  const ago = iso => { const s = (Date.now() - Date.parse(iso)) / 1000; if (!Number.isFinite(s)) return ''; if (s < 60) return 'just now'; if (s < 3600) return `${Math.floor(s / 60)} min ago`; if (s < 86400) return `${Math.floor(s / 3600)} h ago`; return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' }); };
  const GH = '<svg class="gh-i" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 19c-4 1.3-4-2-6-2.5M15 21v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.3 4.3 0 0 0-.1-3.2s-1-.3-3.4 1.3a11.6 11.6 0 0 0-6 0C6.8 2.8 5.8 3.1 5.8 3.1a4.3 4.3 0 0 0-.1 3.2A4.6 4.6 0 0 0 4.4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/></svg>';

  // ---------- the block: sign in, then pick or create ----------
  // o: { name (the project's, for the suggested name), repo (already typed), local (force the this-browser form), onChange(value), onState(state) }
  function mount(el, o = {}) {
    const st = { mode: 'new', name: slug(o.name), priv: true, repo: parse(o.repo) || '', token: '', login: '', signedIn: false, repos: null, local: !!o.local || !live(), dead: false };
    const value = () => (st.local ? { repo: parse(st.repo), token: st.token.trim(), create: false }
      : !st.signedIn ? { repo: '', create: false }
      : st.mode === 'new' ? { repo: st.login && st.name ? `${st.login}/${st.name}` : '', create: true, private: st.priv }
      : { repo: parse(st.repo), create: false });
    const tell = () => { if (o.onChange) o.onChange(value()); };
    const say = t => { const e = el.querySelector('#ghc-err'); if (e) { e.textContent = t || ''; e.hidden = !t; } };

    function drawLocal() {
      el.innerHTML = `<div class="ghc" data-ghc="local">
        <p class="ph-note ghc-calm" id="ghc-local-note">In this browser GitHub works with a link and, to save changes there, a token. Sign in with one click once this tribe is on a computer.</p>
        <label class="ph-lab" for="ghc-repo">Where on GitHub</label><input class="input" id="ghc-repo" placeholder="owner/name or https://github.com/owner/name" spellcheck="false" autocomplete="off" value="${esc(st.repo)}">
        <details class="su-more"><summary>Token to save changes there <span class="su-opt">optional</span></summary><input class="input" id="ghc-tok" type="password" autocomplete="off" placeholder="github_pat_…" aria-label="GitHub token">
        <p class="ph-note">Without one it is shown read-only. A token stays on this device only.</p></details></div>`;
      const r = el.querySelector('#ghc-repo'), t = el.querySelector('#ghc-tok');
      r.oninput = () => { st.repo = r.value; tell(); }; t.oninput = () => { st.token = t.value; tell(); };
      if (o.onState) o.onState('local');
    }
    function drawSignIn(gh) {
      // feat/githubtap: the explain screen. Three short lines on what GitHub does, then the one way in that fits this
      // computer (github.js: this computer's login, Connect GitHub, or a token). The code screen replaces the lines.
      el.innerHTML = `<div class="ghc" data-ghc="signin">
        <ul class="ghc-why" id="ghc-why">
          <li>${T('A private backup of your projects.')}</li>
          <li>${T('History with everyone’s name on their changes.')}</li>
          <li>${T('Friends can get the latest even when your computer is off.')}</li></ul>
        <div id="ghc-sign"></div>
        <div class="ghc-new" id="ghc-new"><p class="ph-note">${T('No GitHub account? It’s free.')} <a id="ghc-signup" href="https://github.com/signup" target="_blank" rel="noopener noreferrer">${T('Make one')}</a>, ${T('then come back here.')}</p>
          <button type="button" class="linkish" id="ghc-back" hidden>${T('I made one. Connect now')}</button></div>
        <p class="ph-note ghc-keep">${T('Your sign-in stays on the computer that runs this tribe. Nobody else can use it.')}</p></div>`;
      // feat/agents-office: no account yet → GitHub's sign-up in a new tab; coming back to this window offers the sign-in again
      const su = el.querySelector('#ghc-signup'), back = el.querySelector('#ghc-back');
      if (su) su.onclick = () => { back.hidden = false; const again = () => { if (!el.isConnected) return; back.hidden = false; const f = el.querySelector('#ghc-sign button, #ghc-sign summary'); if (f) f.focus({ preventScroll: true }); }; addEventListener('focus', again, { once: true }); };
      if (back) back.onclick = () => { const f = el.querySelector('#ghc-sign [data-gh="start"], #ghc-sign [data-gh="cli"], #ghc-sign summary'); if (f) { f.focus(); if (f.tagName === 'SUMMARY' && !f.parentElement.open) f.click(); } };
      if (window.TribeGitHub) { window.TribeGitHub.noAuto = true; window.TribeGitHub.mount(el.querySelector('#ghc-sign')); }
      if (o.onState) o.onState('signin');
    }
    function drawPick() {
      const list = st.repos || [];
      el.innerHTML = `<div class="ghc" data-ghc="pick">
        <div class="ghc-who"><span class="ghc-av">${GH}</span><span class="ghc-who-t"><b id="ghc-login">Connected as @${esc(st.login)}</b></span><button type="button" class="linkish" id="ghc-out">Sign out</button></div>
        <span class="ph-lab" id="ghc-where-l">2 · Where it goes on GitHub</span>
        <div class="ghc-seg" role="radiogroup" aria-labelledby="ghc-where-l"><button type="button" role="radio" data-ghc-mode="new" aria-checked="${st.mode === 'new'}">Create a new one</button><button type="button" role="radio" data-ghc-mode="pick" aria-checked="${st.mode === 'pick'}">Use one I have</button></div>
        ${st.mode === 'new' ? `<label class="ph-lab" for="ghc-name">Name</label><div class="ghc-name"><span>${esc(st.login)}/</span><input class="input" id="ghc-name" maxlength="100" spellcheck="false" autocomplete="off" value="${esc(st.name)}"></div>
          <label class="lr-check ghc-check"><input type="checkbox" id="ghc-private" ${st.priv ? 'checked' : ''}> <span>Private: only people you invite on GitHub can see it</span></label>`
        : `${list.length ? `<label class="ph-lab" for="ghc-pick">Yours on GitHub</label><select class="input" id="ghc-pick"><option value="">Pick one…</option>${list.map(r => `<option value="${esc(r.name)}"${r.name === st.repo ? ' selected' : ''}>${esc(r.name)}${r.private ? ' (private)' : ''}</option>`).join('')}</select>` : st.repos ? '<p class="ph-note" id="ghc-none">Nothing on your GitHub yet. Create a new one, or type one below.</p>' : '<p class="ph-note">Looking at your GitHub…</p>'}
          <label class="ph-lab" for="ghc-repo">Or type it</label><input class="input" id="ghc-repo" placeholder="owner/name or https://github.com/owner/name" spellcheck="false" autocomplete="off" value="${esc(st.repo)}">`}
        <p class="tn-err ghc-err" id="ghc-err" role="status" hidden></p></div>`;
      el.querySelectorAll('[data-ghc-mode]').forEach(b => b.onclick = () => { st.mode = b.dataset.ghcMode; drawPick(); tell(); if (st.mode === 'pick' && !st.repos) loadRepos(); });
      el.querySelector('#ghc-out').onclick = async () => { try { await C().api('/github/signout', { method: 'POST' }); st.signedIn = false; st.repos = null; refresh(); } catch (e) { say(e.message); } };
      const n = el.querySelector('#ghc-name'); if (n) n.oninput = () => { st.name = n.value.trim(); say(''); tell(); };
      const p = el.querySelector('#ghc-private'); if (p) p.onchange = () => { st.priv = p.checked; tell(); };
      const sel = el.querySelector('#ghc-pick'), r = el.querySelector('#ghc-repo');
      if (sel) sel.onchange = () => { st.repo = sel.value; if (r) r.value = sel.value; say(''); tell(); };
      if (r) r.oninput = () => { st.repo = r.value; if (sel) sel.value = ''; say(''); tell(); };
      if (o.onState) o.onState('pick');
    }
    async function loadRepos() {
      try { st.repos = (await C().api('/github/repos')).repos || []; } catch (e) { st.repos = []; if (!st.dead && el.isConnected) { drawPick(); say(e.message); } return; }
      if (!st.dead && el.isConnected && st.signedIn && st.mode === 'pick') drawPick();
    }
    async function refresh() {
      if (st.dead || !el.isConnected) return;
      if (st.local) { drawLocal(); return tell(); }
      let gh = null; try { gh = (await C().api('/github')).github; } catch (e) { el.innerHTML = `<p class="ph-note">${esc(e.message)}</p>`; return; }
      if (st.dead || !el.isConnected) return;
      st.signedIn = !!gh.signedIn; st.login = gh.login || '';
      if (!st.signedIn) drawSignIn(gh); else { if (st.repo && st.mode === 'new' && o.repo) st.mode = 'pick'; drawPick(); if (st.mode === 'pick') loadRepos(); }
      tell();
    }
    const onIn = () => { if (!el.isConnected) { removeEventListener('tribe:github', onIn); st.dead = true; return; } refresh(); };
    addEventListener('tribe:github', onIn);
    el.innerHTML = '<p class="ph-note">Checking GitHub…</p>';
    refresh();

    // resolve(): makes the new one when "Create a new one" is chosen, and answers { repo, url, created }.
    async function resolve() {
      const v = value();
      if (st.local) { if (!v.repo) throw new Error('Type where it is on GitHub as owner/name.'); return { repo: v.repo, token: v.token, created: false }; }
      if (!st.signedIn) throw new Error('Sign in to GitHub first.');
      if (v.create) {
        if (!st.name) throw new Error('Give it a name.');
        const r = (await C().api('/github/repos', { method: 'POST', body: { name: st.name, private: st.priv, description: o.name ? `${o.name}: built together in TribeCode` : '' } })).repo;
        st.repos = null; return { repo: r.name, url: r.url, created: true, private: r.private };
      }
      if (!v.repo) throw new Error('Pick one from the list, or type it as owner/name.');
      return { repo: v.repo, url: `https://github.com/${v.repo}`, created: false };
    }
    return { value, resolve, refresh, say, stop: () => { st.dead = true; removeEventListener('tribe:github', onIn); if (window.TribeGitHub) window.TribeGitHub.noAuto = false; } };
  }

  // ---------- the sheet: connect one project, or show how it stands ----------
  // o: { pid, name, replace (pick another even when connected), after() }
  let cur = null;
  async function open(o = {}) {
    if (o.device && window.TribeGhMailbox) return window.TribeGhMailbox.connect(o);   // this device's own GitHub, for when the tribe is offline (ghmailbox.js)
    // A tribe that lives in this browser: its own guided path (a link, an optional token on this device).
    if (!live()) { if (L() && L().choose) return L().choose('github'); return toast('Start a tribe first, then connect GitHub.'); }
    if (cur) { try { cur.close(); } catch {} cur = null; }
    const pid = o.pid || pidNow();
    const P = window.TribeProjects, proj = ((P && P.list && P.list()) || []).find(x => x.id === pid) || {};
    let view = null; try { view = await C().api(`/projects/${encodeURIComponent(pid)}/sync`); } catch {}
    const s = (view && view.status) || {}, can = (view && view.can) || {};
    const sh = cur = UI().sheet({ id: 'ghc-sheet', kind: 'steps', eyebrow: 'GitHub', title: 'Connect GitHub', body: '<div id="ghc-body"></div>', foot: '<span id="ghc-foot"></span>', onClose: () => { if (ctl) ctl.stop(); if (o.self && window.TribeGitHub) window.TribeGitHub.noAuto = false; if (cur === sh) cur = null; } });
    const body = sh.body.querySelector('#ghc-body'), foot = sh.foot;
    let ctl = null;

    function done(st2, login) {
      if (ctl) { ctl.stop(); ctl = null; }
      const last = st2.lastShip;
      sh.setTitle('GitHub is connected');
      body.innerHTML = `<div class="ghc" data-ghc="done">
        <div class="ghc-who"><span class="ghc-av">${GH}</span><span class="ghc-who-t"><b id="ghc-login">${login ? `Connected as @${esc(login)}` : 'Connected'}</b><a id="ghc-link" href="${esc(st2.url || '#')}" target="_blank" rel="noopener noreferrer">${esc(st2.repo || '')}</a></span></div>
        <p class="ph-note" id="ghc-last">${last && last.at ? `Last backup ${esc(ago(last.at))}${last.by ? ` by ${esc(last.by)}` : ''}.` : 'No backup yet. Nothing leaves this computer until you back up.'}</p></div>`;
      foot.innerHTML = `${can.edit ? '<button type="button" class="btn" id="ghc-change">Use another</button>' : ''}<span style="flex:1"></span><button type="button" class="btn" id="ghc-close">Done</button><button type="button" class="btn primary" id="ghc-backup">Back up now</button>`;
      foot.hidden = false;
      foot.querySelector('#ghc-close').onclick = () => sh.close();
      foot.querySelector('#ghc-backup').onclick = () => { sh.close(); if (window.TribeHome && window.TribeHome.ship) window.TribeHome.ship(); else if (window.TribeHome && window.TribeHome.sync) window.TribeHome.sync(); };   // feat/agents-office: Back up now backs up
      const ch = foot.querySelector('#ghc-change'); if (ch) ch.onclick = () => pick();
    }
    function pick() {
      sh.setTitle('Connect GitHub');
      body.innerHTML = `<p class="ph-lead ghc-lead" id="ghc-lead" hidden>${esc(T('Pick where {name} goes on GitHub. It stays on this computer too, and you can disconnect any time.', { name: proj.name || T('this project') }))}</p><div id="ghc-mount"></div>
        ${can.edit === false ? '<p class="ph-note" id="ghc-noedit">Only the owner or the project lead connects GitHub. You can still sign in for your own backups.</p>' : ''}`;
      foot.innerHTML = '<button type="button" class="btn" id="ghc-cancel">Cancel</button><span style="flex:1"></span><button type="button" class="btn primary" id="ghc-go" disabled>Connect</button>';
      foot.hidden = false;
      const go = foot.querySelector('#ghc-go');
      foot.querySelector('#ghc-cancel').onclick = () => sh.close();
      ctl = mount(body.querySelector('#ghc-mount'), { name: o.name || proj.name, onState: k => { go.disabled = k !== 'pick' || can.edit === false; const ld = body.querySelector('#ghc-lead'); if (ld) ld.hidden = k !== 'pick'; foot.hidden = k === 'signin'; } });
      go.onclick = async () => {
        go.disabled = true; ctl.say('');
        try {
          const r = await ctl.resolve();
          const v2 = await C().api(`/projects/${encodeURIComponent(pid)}/sync`, { method: 'PUT', body: { kind: 'github', repo: r.repo, branch: 'main' } });
          let gh = null; try { gh = (await C().api('/github')).github; } catch {}
          toast(r.created ? `Made ${r.repo} on GitHub and connected it.` : `Connected ${r.repo}.`);
          try { dispatchEvent(new CustomEvent('tribe:github-connected', { detail: { pid, repo: r.repo } })); } catch {}
          if (window.TribeHome && window.TribeHome.refresh) window.TribeHome.refresh();
          if (window.TribeShare && window.TribeShare.refresh) window.TribeShare.refresh();
          done((v2 && v2.status) || { repo: r.repo, url: r.url }, gh && gh.login);
          if (o.after) o.after();
        } catch (e) { go.disabled = false; if (ctl) ctl.say(e.message); else toast(e.message); }
      };
    }
    // feat/githubtap: a friend who wants their own GitHub account on their changes (optional; the backup works without)
    function self() {
      sh.setTitle(T('Connect your own GitHub'));
      body.innerHTML = `<div class="ghc" data-ghc="self"><p class="ph-lead ghc-lead">${esc(T('Optional. Your changes then go to GitHub from your own account.'))}</p><div id="ghc-sign"></div>
        <p class="ph-note ghc-keep">${esc(T('Your sign-in stays on the computer that runs this tribe. Nobody else can use it.'))}</p></div>`;
      foot.innerHTML = '<span style="flex:1"></span><button type="button" class="btn" id="ghc-close">Done</button>'; foot.hidden = false;
      foot.querySelector('#ghc-close').onclick = () => sh.close();
      if (window.TribeGitHub) { window.TribeGitHub.noAuto = true; window.TribeGitHub.mount(body.querySelector('#ghc-sign')); }
    }
    if (o.self) self();
    else if (s.connected && s.kind === 'github' && !o.replace) { let gh = null; try { gh = (await C().api('/github')).github; } catch {} done(s, gh && gh.signedIn ? gh.login : ''); }
    else pick();
    return sh;
  }

  if (window.TribePalette && window.TribePalette.register) window.TribePalette.register(() => [
    { kind: 'Action', label: 'Connect GitHub', keys: 'github connect backup repo repository code online copy', run: () => open() },
  ]);
  // p10: the one GitHub status, the same words everywhere (Where it lives, Publish, Code, Settings): "Connected as @name"
  // or "Not connected · Connect", and Connect always opens this sheet. A tribe kept only in this browser says so.
  async function status() {
    if (!live()) { const O = OFF(), db = O && O.state && O.state(), pid = db && (db.current || ((db.projects || [])[0] || {}).id), h = ((O && O.homes && O.homes()) || {})[pid] || {}; return { on: !!h.github, login: '', text: h.github ? T('Copy on GitHub') : T('Not connected'), local: true }; }
    try { const g = (await C().api('/github')).github; return { on: !!(g && g.signedIn), login: (g && g.login) || '', text: g && g.signedIn ? T('Connected as @{name}', { name: g.login || 'you' }) : T('Not connected') }; }
    catch { return { on: false, login: '', text: T('Not connected') }; }
  }
  async function chip(el, o = {}) {
    if (!el) return;
    el.classList.add('ghc-chip'); el.innerHTML = `${GH}<span class="ghc-chip-t">${esc(T('GitHub'))}…</span>`;
    const s = await status(); if (!el.isConnected) return;
    el.dataset.on = s.on ? '1' : '0';
    el.innerHTML = `${GH}<span class="ghc-chip-t"><b>${esc(T('GitHub'))}</b> · ${esc(s.text)}</span>${s.on ? '' : `<button type="button" class="btn sm ghc-chip-go">${esc(T('Connect'))}</button>`}`;
    const b = el.querySelector('.ghc-chip-go'); if (b) b.onclick = e => { e.preventDefault(); e.stopPropagation(); if (o.before) o.before(); open({ name: o.name }); };
  }
  addEventListener('tribe:github', () => document.querySelectorAll('.ghc-chip').forEach(el => chip(el)));

  // ---------- p12: Backup on GitHub, one card ----------
  const backupOn = new Map();   // pid -> true while the backup runs by itself (for savedTail)
  const agoT = iso => { const s = (Date.now() - Date.parse(iso)) / 1000; if (!Number.isFinite(s)) return ''; if (s < 60) return T('just now'); if (s < 3600) return T('{n} min ago', { n: Math.max(1, Math.floor(s / 60)) }); if (s < 86400) return T('{n} h ago', { n: Math.floor(s / 3600) }); return T('{n} days ago', { n: Math.floor(s / 86400) }); };
  const savedTail = pid => {
    pid = pid || pidNow();
    if (pid && !backupOn.has(pid) && live()) {   // learned once in the background; the next "Saved" says it
      backupOn.set(pid, false);
      C().api(`/projects/${encodeURIComponent(pid)}/sync`).then(r => { const s = (r && r.status) || {}; backupOn.set(pid, !!(s.connected && s.kind === 'github' && s.mode === 'auto' && !s.paused)); }).catch(() => {});
    }
    return backupOn.get(pid) ? ' · ' + T('a copy goes to GitHub') : '';
  };
  async function backup(el, o = {}) {
    if (!el) return;
    const pid = o.pid || pidNow(); if (!pid) { el.innerHTML = ''; return; }
    el.classList.add('ghb'); el.dataset.state = 'loading';
    let s = {}, offline = false, lv = null, can = {}, me = null;
    try { const r = await C().api(`/projects/${encodeURIComponent(pid)}/sync`); s = (r && r.status) || {}; can = (r && r.can) || {}; offline = !!(r && r._fromCopy); } catch { offline = true; }
    if (!offline) try { lv = await C().api(`/projects/${encodeURIComponent(pid)}/living`); } catch {}
    // feat/githubtap: a friend (not the one who set the backup up) learns what it means for them, in one place
    const friend = s.connected && s.kind === 'github' && can.edit === false;
    if (friend && !offline) try { me = (await C().api('/github')).github; } catch {}
    if (!el.isConnected) return;
    const linked = s.connected && s.kind === 'github', on = linked && s.mode === 'auto' && !s.paused;
    backupOn.set(pid, on);
    const when = !linked ? T('Not set up yet.') : s.lastShip && s.lastShip.at ? T('Backed up {when}', { when: agoT(s.lastShip.at) }) : T('Not backed up yet');
    el.dataset.state = !linked ? 'none' : on ? 'on' : 'off';
    el.innerHTML = `<div class="ghb-head">${GH}<h3>${esc(T('Backup on GitHub'))}</h3>
        ${linked ? `<label class="ghb-sw"><input type="checkbox" role="switch" id="ghb-on-${esc(pid)}" data-ghb="on"${on ? ' checked' : ''}${offline ? ' disabled' : ''}><span>${esc(on ? T('On') : T('Off'))}</span></label>` : ''}</div>
      <p class="ghb-why">${esc(T('Every change is saved to your GitHub, so nothing is lost and friends can get the latest even when your computer is off.'))}</p>
      <p class="ghb-when" data-ghb-when>${esc(when)}${linked && s.url ? ` · <a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(T('See it on GitHub'))}</a>` : ''}</p>
      <details class="ghb-what"><summary>${esc(T('What is backed up'))}</summary><ul>
        <li><b>${esc(T('Backed up'))}:</b> ${esc(T('the website and app designs as real files, and the project folder’s code and docs.'))}</li>
        <li><b>${esc(T('Never'))}:</b> ${esc(T('keys, passwords and sign-ins, the tribe’s own settings, and anyone’s private messages.'))}</li></ul></details>
      <div class="ghb-acts">${linked ? '' : `<button type="button" class="btn primary" data-ghb="connect">${esc(T('Back up to GitHub'))}</button>`}
        ${linked ? `<button type="button" class="btn" data-ghb="get">${esc(T('Get the latest from GitHub'))}</button>` : ''}</div>
      ${friend ? youHtml(me, offline) : ''}
      ${linked ? '<div class="ghmb-slot" data-ghb-mailbox></div>' : ''}
      ${lv ? ruleHtml(pid, lv) : ''}
      <p class="ghb-msg faint" data-ghb-msg aria-live="polite"></p>`;
    const own = el.querySelector('[data-ghb="own"]'); if (own) own.onclick = () => { if (o.before) o.before(); open({ pid, self: true }); };
    const msg = el.querySelector('[data-ghb-msg]');
    const mbx = el.querySelector('[data-ghb-mailbox]'); if (mbx && window.TribeGhMailbox) window.TribeGhMailbox.card(mbx, { pid, can: can.edit !== false && !friend, offline, before: o.before });   // keep going on GitHub + Publish (ghmailbox.js)
    if (lv) wireRule(el, pid, lv, msg, () => backup(el, o));
    const sw = el.querySelector('[data-ghb="on"]');
    if (sw) sw.onchange = async () => {
      const want = sw.checked; sw.disabled = true;
      try { await C().api(`/projects/${encodeURIComponent(pid)}/sync`, { method: 'PUT', body: want ? { mode: 'auto', trigger: 'save' } : { mode: 'manual' } }); msg.textContent = want ? T('On: every save goes to GitHub a moment later.') : T('Off: nothing goes to GitHub by itself.'); }
      catch (e) { sw.checked = !want; msg.textContent = e && e.status === 403 ? T('Only the owner or the project lead turns the backup on or off.') : (e && e.message) || ''; }
      sw.disabled = false; backup(el, o).then(() => { const m = el.querySelector('[data-ghb-msg]'); if (m && !m.textContent) m.textContent = msg.textContent; });
    };
    const c = el.querySelector('[data-ghb="connect"]'); if (c) c.onclick = () => { if (o.before) o.before(); open({ pid }); };
    const g = el.querySelector('[data-ghb="get"]');
    if (g) g.onclick = async () => {
      const CP = window.TribeCopies; if (!CP) return;
      g.disabled = true; msg.textContent = T('Getting…');
      if (!offline) {   // p15: on the tribe's computer, GitHub's changes come into the project itself
        try { await C().api(`/projects/${encodeURIComponent(pid)}/sync/pull`, { method: 'POST', body: {} }); g.disabled = false; msg.textContent = T('Got the latest from GitHub.'); return; }
        catch (e) { if (e && e.status === 409) { g.disabled = false; msg.textContent = e.message || ''; return; } }
      }
      const r = await CP.fromGitHub(pid).catch(() => ({ ok: false, why: T('Can’t reach GitHub from here right now.') }));
      g.disabled = false;
      msg.textContent = r.ok ? T('Got the latest from GitHub. Open the website or app to see it.') : r.why;
      if (r.ok) try { dispatchEvent(new CustomEvent('tribe:copies-got', { detail: { pid, from: 'github' } })); } catch {}
    };
  }
  // What the backup means for a friend: no account needed, their name stays on their changes, and their own GitHub only
  // if they want it (open({ self: true })).
  function youHtml(me, offline) {
    const mine = me && me.signedIn;
    return `<section class="ghb-you" data-ghb-you><span class="ghb-lab">${esc(T('What this means for you'))}</span><ul>
        <li>${esc(T('You don’t need a GitHub account.'))}</li>
        <li>${esc(T('Your saves still carry your name in the history.'))}</li>
        <li>${esc(T('Even when nobody’s computer is on, you can get the latest from GitHub.'))}</li></ul>
      ${mine ? `<p class="ghb-you-in faint" data-ghb-you-in>${esc(T('Your changes go to GitHub as @{name}.', { name: me.login || '' }))}</p>`
        : offline ? '' : `<div class="ghb-you-own"><button type="button" class="btn sm" data-ghb="own">${esc(T('Connect your own GitHub'))}</button><span class="faint">${esc(T('Optional: your own account on your changes.'))}</span></div>`}</section>`;
  }
  // ---------- p15: who can change the main version, History, changes waiting for an OK ----------
  const RULES = [['everyone', 'Everyone', 'Every save goes straight into the main version.'],
    ['leads', 'Leads and admins', 'Others’ changes wait for an OK from a lead. AI helpers always wait.'],
    ['nobody', 'Nobody without an OK', 'Every change waits for a lead’s OK, even a lead’s own.']];
  function ruleHtml(pid, lv) {
    const id = 'ghb-rule-' + String(pid).replace(/[^\w-]/g, ''), cur = RULES.find(r => r[0] === lv.rule) || RULES[0], n = (lv.waiting || []).length, mine = (lv.waiting || []).filter(w => w.mine).length;
    const wait = n ? (lv.can && lv.can.decide ? T(n === 1 ? '1 change waiting for your OK' : '{n} changes waiting for your OK', { n }) : mine ? T('Your changes are waiting for an OK') : T(n === 1 ? '1 change waiting for an OK' : '{n} changes waiting for an OK', { n })) : '';
    return `<section class="ghb-rule" data-ghb-rule>
        <span class="ghb-lab" id="${id}">${esc(T('Who can change the main version'))}</span>
        <div class="ghb-seg" role="radiogroup" aria-labelledby="${id}">${RULES.map(([k, l]) => `<button type="button" role="radio" data-rule="${k}" aria-checked="${k === cur[0]}"${lv.can && lv.can.edit ? '' : ' disabled'}>${esc(T(l))}</button>`).join('')}</div>
        <p class="ghb-rule-why faint" data-ghb-why>${esc(T(cur[2]))}${lv.can && lv.can.edit ? '' : ' ' + esc(T('The owner or a lead picks this.'))}</p>
        <div class="ghb-hist"><button type="button" class="btn sm" data-ghb="history">${esc(T('History'))}</button>${n ? `<button type="button" class="linkish ghb-wait" data-ghb="waiting">${esc(wait)}</button>` : ''}</div>
      </section>`;
  }
  function wireRule(el, pid, lv, msg, redraw) {
    el.querySelectorAll('[data-rule]').forEach(b => b.onclick = async () => {
      if (b.getAttribute('aria-checked') === 'true') return;
      el.querySelectorAll('[data-rule]').forEach(x => { x.disabled = true; });
      try { await C().api(`/projects/${encodeURIComponent(pid)}/living`, { method: 'PUT', body: { rule: b.dataset.rule } }); await redraw(); const m = el.querySelector('[data-ghb-msg]'); if (m) m.textContent = T('Saved.'); }
      catch (e) { msg.textContent = (e && e.message) || ''; el.querySelectorAll('[data-rule]').forEach(x => { x.disabled = false; }); }
    });
    const h = el.querySelector('[data-ghb="history"]'); if (h) h.onclick = () => window.TribeVersions && window.TribeVersions.open(pid);
    const w = el.querySelector('[data-ghb="waiting"]'); if (w) w.onclick = () => { const first = (lv.waiting || [])[0]; if (window.TribeVersions) window.TribeVersions.open(pid, { waiting: first && first.key }); };
  }
  addEventListener('tribe:github-connected', () => document.querySelectorAll('.ghb').forEach(el => backup(el, { pid: el.dataset.pid || undefined })));
  window.TribeGitHubConnect = { open, mount, slug, parse, status, chip, backup, savedTail };
})();

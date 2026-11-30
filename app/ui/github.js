// Sign in to GitHub inside TribeCode (server/github-auth.js). Settings › GitHub, the Connect GitHub sheet, the Desktop
// folder sheet and Ctrl K all mount the same block: signed in as @you · Sign out, or (feat/githubtap)
//   "Use my GitHub login on this computer" first when the GitHub CLI is signed in here (no code, no browser),
//   "Connect GitHub" when a client id exists (TribeCode's own in config/github-client-id, or the owner's): a big code,
//     already copied, Open GitHub, a waiting line, and @name once approved,
//   "Paste a token instead": GitHub's token page opens filled in, then paste. With no client id and no CLI login this is
//     the main path, drawn as a button. The owner's own GitHub app sits under "Advanced", never up front.
// The token never reaches the browser.
// Public: window.TribeGitHub = { mount(el), signIn(), status() }.
(function () {
  const C = window.TribeClient;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = m => (window.TribeApp && window.TribeApp.toast ? window.TribeApp.toast(m) : console.log(m));
  const DOCS = 'https://github.com/orionopenwow/TribeCode/blob/main/docs/GITHUB-CONNECT.md';
  const GH = '<svg class="gh-i" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 19c-4 1.3-4-2-6-2.5M15 21v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.3 4.3 0 0 0-.1-3.2s-1-.3-3.4 1.3a11.6 11.6 0 0 0-6 0C6.8 2.8 5.8 3.1 5.8 3.1a4.3 4.3 0 0 0-.1 3.2A4.6 4.6 0 0 0 4.4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/></svg>';
  let gh = null, poller = null;
  const mounts = new Set();

  async function status() { const r = await C.api('/github'); gh = r.github; return gh; }
  async function copy(text) { try { await navigator.clipboard.writeText(text); return true; } catch { return false; } }
  function redraw() { for (const el of [...mounts]) { if (!el.isConnected) { mounts.delete(el); continue; } draw(el); } }

  // GitHub's own page for a new token, with the name, the access TribeCode needs and a year's life already filled in
  // (fine-grained token template URL, docs.github.com › Managing your personal access tokens). Nothing about the
  // person goes in it. They still pick "All repositories" there.
  const TOKEN_PAGE = 'https://github.com/settings/personal-access-tokens/new?name=TribeCode&description=Backups+from+TribeCode&expires_in=366&contents=write&administration=write&workflows=write';
  let copied = false;
  function draw(el) {
    if (!gh) { el.innerHTML = '<p class="gh-wait">Checking GitHub…</p>'; return; }
    const f = gh.flow || { state: 'none' };
    let body;
    if (gh.signedIn) {
      body = `<div class="gh-row"><span class="gh-av">${GH}</span><span class="gh-who"><b id="gh-login">@${esc(gh.login || 'signed in')}</b><small>Your saves go to GitHub from this account${gh.via === 'gh' ? ' · the login on this computer' : gh.via === 'token' ? ' · with a token' : ''}</small></span><button class="btn ghost" data-gh="signout">Sign out</button></div>`;
    } else if (f.state === 'pending') {
      body = `<div class="gh-code"><span class="eyebrow">Your code</span><code id="gh-code">${esc(f.userCode)}</code>
        <small class="gh-copied" id="gh-copied">${copied ? 'Copied. Paste it on GitHub, then tap Authorize.' : 'Type it on GitHub, then tap Authorize.'}</small>
        <div class="gh-acts"><button class="btn primary" data-gh="open">Open GitHub</button><button class="btn" data-gh="copy">${copied ? 'Copy again' : 'Copy code'}</button><button class="btn ghost" data-gh="cancel">Cancel</button></div>
        <p class="gh-hint gh-waiting" id="gh-waiting" role="status"><span class="gh-dot" aria-hidden="true"></span>Waiting for GitHub. This finishes by itself.</p></div>`;
    } else {
      const note = f.state === 'expired' ? 'The code expired. Try again.' : f.state === 'denied' ? 'GitHub sign-in was cancelled.' : f.state === 'error' ? esc(f.error || 'Something went wrong.') : '';
      const cli = !!(gh.gh && gh.gh.signedIn);
      // the login already on this computer (the GitHub CLI) comes first: no code, no browser
      const ghcli = cli ? `<button class="btn primary" data-gh="cli">${GH}<span>Use my GitHub login on this computer${gh.gh.user ? ` (@${esc(gh.gh.user)})` : ''}</span></button>` : '';
      const signIn = gh.configured ? `<button class="btn ${cli ? '' : 'primary'}" data-gh="start">${cli ? '' : GH}<span>${cli ? 'Use another account' : 'Connect GitHub'}</span></button>` : '';
      const main = !gh.configured && !cli;   // nothing quicker here: the token is the way, so it looks like a button
      const paste = `<details class="gh-paste${main ? ' gh-paste-main' : ''}">${main ? `<summary class="btn primary">${GH}<span>Paste a token instead</span></summary>` : '<summary>Paste a token instead</summary>'}
          <ol class="gh-steps"><li><a class="btn sm" id="gh-tokpage" href="${TOKEN_PAGE}" target="_blank" rel="noopener noreferrer">Make a token on GitHub</a> The page opens with everything filled in.</li>
            <li>Under Repository access, pick <b>All repositories</b>. Then tap <b>Generate token</b>.</li><li>Copy the token and paste it here.</li></ol>
          <div class="gh-line"><input class="input" id="gh-tok" type="password" placeholder="github_pat_… or ghp_…" autocomplete="off" spellcheck="false" aria-label="GitHub token"><button class="btn" data-gh="token">Save</button></div>
          <small>The token stays on the computer that runs this tribe. Nobody else can see or use it.</small></details>`;
      // the owner's own GitHub app: for people who want it, out of the way
      const adv = !gh.configured && gh.canConfigure ? `<details class="gh-adv" id="gh-adv"><summary>Advanced</summary><div class="gh-setup">
          <small>Use your own GitHub app for one-tap sign-in. Paste its client id. <a href="${DOCS}" target="_blank" rel="noopener">How</a></small>
          <div class="gh-line"><input class="input" id="gh-cid" placeholder="Client id, e.g. Ov23li…" autocomplete="off" spellcheck="false" maxlength="80" aria-label="GitHub app client id"><button class="btn" data-gh="cid">Save</button></div></div></details>` : '';
      body = `${note ? `<p class="gh-note">${note}</p>` : ''}${ghcli || signIn ? `<div class="gh-acts">${ghcli}${signIn}</div>` : ''}${paste}${adv}`;
    }
    el.innerHTML = `<div class="gh-box" data-state="${gh.signedIn ? 'in' : f.state}">${body}</div>`;
    el.querySelectorAll('[data-gh]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); act(b.dataset.gh, el); }));
  }

  async function act(what, el) {
    try {
      if (what === 'start') {   // open the tab now, while the click still counts (popup blockers), and point it at GitHub once the code is ready
        const desk = !!(window.TribeHost && window.TribeHost.isDesktop), w = desk || (gh && gh.demo) ? null : window.open('about:blank', '_blank');
        return signIn(w).catch(e => { if (w) w.close(); throw e; });
      }
      if (what === 'open') return openGitHub();
      if (what === 'copy') { const ok = await copy(gh.flow.userCode); copied = copied || ok; redraw(); return toast(ok ? 'Code copied' : gh.flow.userCode); }
      if (what === 'cancel') { await C.api('/github/device', { method: 'DELETE' }); stopPoll(); await status(); return redraw(); }
      if (what === 'signout') { gh = (await C.api('/github/signout', { method: 'POST' })).github; toast('Signed out of GitHub'); return redraw(); }
      if (what === 'cli') { const r = await C.api('/github/gh', { method: 'POST' }); gh = r.github; done(r.login); return; }
      if (what === 'token') { const v = el.querySelector('#gh-tok').value.trim(); if (!v) return; const r = await C.api('/github/token', { method: 'POST', body: { token: v } }); gh = r.github; done(r.login); return; }
      if (what === 'cid') { const v = el.querySelector('#gh-cid').value.trim(); gh = (await C.api('/github/config', { method: 'PUT', body: { clientId: v } })).github; toast(gh.configured ? 'GitHub sign-in is on' : 'Saved'); return redraw(); }
    } catch (e) { toast(e.message); }
  }
  function openGitHub(win) {
    const u = gh && gh.flow && gh.flow.verificationUri;
    if (!u || (window.TribeHost && window.TribeHost.isDesktop)) return;
    if (win && !win.closed) { try { win.opener = null; } catch {} win.location.href = u; return; }
    const w = window.open(u, '_blank', 'noopener'); if (w) try { w.opener = null; } catch {}
  }
  async function signIn(win) {
    if (!gh) await status();
    const desk = !!(window.TribeHost && window.TribeHost.isDesktop);
    const f = await C.api('/github/device', { method: 'POST', body: { open: desk } });
    copied = await copy(f.userCode);
    gh.flow = f; redraw();
    if (copied) toast(`Code ${f.userCode} copied: paste it on GitHub`);
    if (!gh.demo) openGitHub(win);   // the offline demo pretends: no tab opens
    startPoll(f.interval);
  }
  function stopPoll() { clearTimeout(poller); poller = null; }
  function startPoll(interval = 5) {
    stopPoll();
    const tick = async () => {
      let f; try { f = await C.api('/github/device'); } catch { poller = setTimeout(tick, 3000); return; }
      if (gh) gh.flow = f;
      if (f.state === 'pending') { poller = setTimeout(tick, Math.max(1000, Math.min(interval, 3) * 1000)); return; }
      poller = null;
      if (f.state === 'ok') { await status().catch(() => {}); done(f.login); } else redraw();
    };
    poller = setTimeout(tick, 1000);
  }
  // Signed in: say so, and finish this project's GitHub step if it was waiting for a login (server/flow.js).
  async function done(login) {
    toast(`Signed in to GitHub as @${login}`);
    redraw(); try { dispatchEvent(new CustomEvent('tribe:github', { detail: { login } })); } catch {}
    if (pub.noAuto) return;   // feat/setup-github: the Connect GitHub sheet picks or creates the place itself
    try {
      const fl = (await C.api('/flow')).flow;
      const s = fl && fl.steps && fl.steps.github && fl.steps.github.s;
      if (s === 'todo' || s === 'fail') { const r = await C.api('/flow/github', { method: 'POST', body: {} }); if (r.step && r.step.s === 'ok') toast('Your project is on GitHub now'); }
    } catch {}
  }

  async function mount(el) {
    if (!el) return;
    mounts.add(el); draw(el);
    try { await status(); } catch (e) { el.innerHTML = `<p class="gh-note">${esc(e.message)}</p>`; return; }
    if (gh.flow && gh.flow.state === 'pending' && !poller) startPoll(gh.flow.interval);
    redraw();
  }

  if (window.TribePalette && window.TribePalette.register) window.TribePalette.register(() => [
    { kind: 'Action', label: 'Sign in with GitHub', keys: 'github login sign in account push token oauth', run: () => window.TribeSettings ? window.TribeSettings.open('projects', 'set-github') : signIn() },
  ]);
  const pub = window.TribeGitHub = { mount, signIn, status: () => gh, noAuto: false };
})();

// Top-right profile button: your avatar with a quiet connection dot, and a menu of the things that are
// about you: profile, status, your AI, inviting friends, notifications, settings. (Your AI tools live in Agents & office,
// the website and Check for updates in the ? menu.) It replaces the old "connected" pill (the dot carries that now). When an update is downloaded the
// avatar gets a small Teal update mark and the menu leads with "Update ready · vX — Restart" (updater.js flow).
(() => {
  const C = window.TribeClient, $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const tb = $('.titlebar .tb-right'); if (!tb || !C) return;
  // the sprite first; names it lacks (i-phone, i-help, i-smile) come from icons.js, so no row shows a stand-in icon
  const ico = id => (!document.getElementById(id) && window.TribeIcons && window.TribeIcons.svg) ? window.TribeIcons.svg(id.replace(/^i-/, ''), 18, 'i') : `<svg class="i" aria-hidden="true"><use href="#${id}"/></svg>`;

  const btn = document.createElement('button');
  btn.id = 'pf-btn'; btn.className = 'pf-btn'; btn.title = 'You'; btn.setAttribute('aria-label', 'Your profile and settings');
  btn.setAttribute('aria-haspopup', 'menu'); btn.setAttribute('aria-expanded', 'false');
  btn.innerHTML = '<span class="pf-face" id="pf-face">?</span><span class="pf-dot" id="pf-dot"></span><span class="pf-up hidden" id="pf-up" aria-hidden="true"></span>';
  tb.appendChild(btn);

  const menu = document.createElement('div');
  menu.id = 'pf-menu'; menu.className = 'pf-menu hidden'; menu.setAttribute('role', 'menu');
  document.body.appendChild(menu);

  const me = () => (C.state() || {}).me || null;
  // before any tribe: you as Make it yours left you (personalize.js), so the button matches Home and the user bar
  const local = () => (!me() && window.TribePersonalize && window.TribePersonalize.localMember) ? window.TribePersonalize.localMember() : null;
  const settingsName = () => { try { return (JSON.parse(localStorage.getItem('tribecode.settings.v1') || '{}').name) || ''; } catch { return ''; } };
  const status = () => {
    const st = C.state() || {}, on = C.connected();
    const asleep = window.TribeOffline && window.TribeOffline.asleep && window.TribeOffline.asleep();   // the tour before its tribe exists
    if (!on) return { on: false, text: st.server && st.server.url && !asleep ? 'Reconnecting…' : 'Only on this device' };
    const role = (me() || {}).role;
    return { on: true, text: role === 'host' ? `${(st.tribe && st.tribe.name) || 'Your tribe'} runs on this computer` : `Connected to ${(st.tribe && st.tribe.name) || 'the tribe'}` };
  };

  function paint() {
    const m = me(), name = (m && m.name) || settingsName() || '?', s = status();
    const face = $('#pf-face');
    face.textContent = ([...name.trim()][0] || '').toUpperCase() || '?';
    face.style.background = (m && m.color) || 'var(--surface-2, #262D38)';
    const P = window.TribeProfiles, pm = m && P && (C.state().members || []).find(x => x.id === m.id); if (pm) { P.fill(face, pm); $('#pf-dot').dataset.state = pm.state || ''; }   // feat/profiles: your avatar + presence
    else { const lm = local(); if (lm && P) { face.style.background = lm.color; delete face.dataset.pfSig; face.classList.remove('pf-filled', 'pf-k-emoji', 'pf-k-pixel', 'pf-k-photo'); P.fill(face, lm); } }
    $('#pf-dot').className = 'pf-dot' + (s.on ? ' on' : '');
    const up = window.TribeUpdater && window.TribeUpdater.pending ? window.TribeUpdater.pending() : null;
    $('#pf-up').classList.toggle('hidden', !(up && up.ready));
    btn.title = `${name} · ${s.text}${up && up.ready ? ` · update v${up.version} ready` : ''}`;
  }

  const item = (act, icon, label, extra = '') => `<button role="menuitem" class="pf-item" data-act="${act}">${ico(icon)}<span>${label}</span>${extra}</button>`;
  function draw() {
    const m = me(), s = status(), name = (m && m.name) || settingsName() || 'You';
    const acs = window.TribeAccounts && window.TribeAccounts.status();
    const role = m ? (m.role === 'host' ? 'Owner' : m.role === 'spectator' ? 'Spectator' : 'Builder') : acs || 'Just you for now';
    const lm = local(), P = window.TribeProfiles;
    const capOn = !!(window.TribeCapture && window.TribeCapture.on());
    const upd = window.TribeUpdater && window.TribeUpdater.pending ? window.TribeUpdater.pending() : null;
    menu.innerHTML = `
      <div class="pf-head">${lm && P ? `<span class="pf-face lg" style="background:${esc(lm.color)}">${P.avatar(lm, '')}</span>` : `<span class="pf-face lg" style="background:${esc((m && m.color) || 'var(--surface-2, #262D38)')}">${esc(([...name][0] || '').toUpperCase())}</span>`}
        <div><b>${esc(name)}</b><small>${esc(role)}</small></div></div>
      <div class="pf-status"><span class="pf-dot ${s.on ? 'on' : ''}"></span>${esc(s.text)}</div>
      ${upd && upd.ready ? `<button role="menuitem" class="pf-item pf-update" data-act="restart"><svg class="i" aria-hidden="true"><use href="#i-refresh"/></svg><span>Update ready · v${esc(upd.version)}</span><b class="pf-restart">Restart</b></button>` : ''}
      <div class="pf-sep"></div>
      ${m && window.TribeProfiles ? item('editprofile', 'i-users', 'Edit profile') + item('status', 'i-pulse', 'Set a status') : ''}
      ${m ? item('profile', window.TribeProfiles ? 'i-list' : 'i-users', window.TribeProfiles ? 'My activity' : 'My profile and activity') : ''}
      ${window.TribePersonalize ? item('personalize', 'i-palette', 'Personalize') : ''}
      ${item('claude', 'i-sparkle', 'Connect your AI')}
      ${item('invite', 'i-link', 'Invite friends')}
      ${m && window.TribeDevLink ? item('signin-dev', 'i-phone', 'Sign in on another device') : ''}
      <div class="pf-sep"></div>
      ${window.TribeNotify ? item('notify', 'i-bell', 'Notifications') : ''}
      ${window.TribeCapture ? item('capture', 'i-mic', 'Capture to notes', `<span class="pf-sw ${capOn ? 'on' : ''}"><i></i></span>`) : ''}
      ${item('settings', 'i-gear', 'Settings')}
      ${window.TribeGuide ? item('guide', 'i-help', 'Guide') : ''}
      ${m && m.role !== 'host' && m.role !== 'agent' && window.TribeMembers ? item('leave', 'i-logout', 'Leave tribe') : ''}
      ${window.TribeAccounts ? window.TribeAccounts.menuHtml() : ''}
      ${window.TribeUi && window.TribeUi.desktop() ? (window.TribeUi.onWorking() ? item('installed', 'i-home', 'Back to the installed version') : item('working', 'i-zap', 'Open the Working version (newest)')) : ''}`;
  }

  const close = () => { menu.classList.add('hidden'); btn.setAttribute('aria-expanded', 'false'); };
  function open() {
    draw();
    const r = btn.getBoundingClientRect();
    if (r.top > innerHeight / 2) {   // in the bottom-left user bar (desktop): open upward, from the left
      menu.style.right = 'auto'; menu.style.left = `${Math.max(8, r.left)}px`; menu.style.top = 'auto'; menu.style.bottom = `${innerHeight - r.top + 8}px`;
    } else { menu.style.left = 'auto'; menu.style.bottom = 'auto'; menu.style.top = `${r.bottom + 8}px`; menu.style.right = `${Math.max(8, innerWidth - r.right)}px`; }
    menu.classList.remove('hidden'); btn.setAttribute('aria-expanded', 'true');
    const first = menu.querySelector('.pf-item'); if (first) first.focus();
  }
  btn.addEventListener('click', e => { e.stopPropagation(); menu.classList.contains('hidden') ? open() : close(); });
  document.addEventListener('click', e => { if (!menu.contains(e.target)) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });

  menu.addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const a = b.dataset.act, m = me();
    if (a === 'capture') { window.TribeCapture.toggle(); draw(); return; }
    close();
    if (window.TribeAccounts && window.TribeAccounts.menuAct(b)) return;   // switch account, Add account / Log in, Log out (accounts.js)
    const click = sel => { const el = $(sel); if (el) el.click(); };
    if (a === 'profile' && m && window.TribePeople) window.TribePeople.open(m.id);
    else if (a === 'editprofile') window.TribeProfiles.edit();   // feat/profiles
    else if (a === 'status') { if (window.TribeStatus && window.TribeStatus.openMine) window.TribeStatus.openMine(); else window.TribeProfiles.edit('status'); }   // p16-chan: active / away / do not disturb + custom status
    else if (a === 'personalize') window.TribePersonalize.open(0);
    else if (a === 'claude') click('#cc-connect');
    else if (a === 'agents') window.TribeAgentsHub.open();
    else if (a === 'invite') click('#tour-invite');
    else if (a === 'signin-dev') window.TribeDevLink.open();   // feat/devicelink
    else if (a === 'notify') (window.TribeNotify.settingsTab || window.TribeNotify.openSettings || window.TribeNotify.openInbox)();
    else if (a === 'leave') window.TribeMembers.leaveTribe();   // feat/betakit: findable here, not only in Settings
    else if (a === 'guide') window.TribeGuide.open();
    else if (a === 'website') window.TribeHelp.website();
    else if (a === 'settings') window.TribeSettings ? window.TribeSettings.open() : click('#settings-btn');
    else if (a === 'working') window.TribeUi.useUi('working');
    else if (a === 'installed') window.TribeUi.useUi('installed');
    else if (a === 'restart') window.TribeUpdater.restartNow();   // one click: save, install, reopen (updater.js)
    else if (a === 'update') { window.TribeUpdater.check(); window.TribeApp && window.TribeApp.toast('Checking for updates…'); }
  });

  addEventListener('tribe-local-profile', paint);
  C.on('hello', paint); C.on('presence', paint); C.on('ws', m => { if (m && (m.type === 'presence' || m.type === 'members')) paint(); });
  setInterval(paint, 3000); paint();
  window.TribeProfileMenu = { open, close, paint };
})();

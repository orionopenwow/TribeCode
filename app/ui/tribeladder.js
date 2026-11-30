// Where your tribe lives (p15, local-first): one memorable place that says whether your tribe is online, and the ladder
// of four optional steps for where it lives. Nothing here is required: a tribe on this computer is a real tribe.
//
//   The dot      a small ring on the tribe's circle at the top of the rail (and in the phone drawer): grey = only on this
//                computer, teal = online and friends can join, teal with a count = friends are here, hollow = offline.
//   The words    the status line under your name (userbar.js) and, on phones, a short line in the header: the same
//                words as the dot, from TribeStatus.describe() ("Just you · on this computer", "Online · friends can
//                join", "2 friends here", "Offline · saved here").
//   The sheet    clicking the dot, the words, Settings › Where your tribe runs or Ctrl K "Where my tribe lives" opens it:
//                what is true right now (TribeStatus.panel: try again, how we're connected, your copy), then the ladder,
//                the current step highlighted:
//                  a  On this computer   always on; everything works offline; the Desktop folder; save a .tribe file
//                  b  With friends       share this tribe (invite link and QR, internet link, same Wi-Fi or Tailscale);
//                                        friends keep a copy and catch up; "directly between friends" is coming later
//                  c  GitHub             the Backup on GitHub card (ghconnect.js backup, owned by its own feature)
//                  d  In the cloud       keep it online all the time: an always-on computer, your own server, a free
//                                        cloud server; "TribeCode cloud" is coming later. No prices.
// Public: window.TribeLadder = { open(step?), close(), current(), paint() }
(function () {
  'use strict';
  const C = () => window.TribeClient;
  const T = (s, v) => { let t = window.TribeI18n && window.TribeI18n.t ? window.TribeI18n.t(s, s) || s : s; if (v) for (const k in v) t = t.split('{' + k + '}').join(v[k]); return t; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ico = (n, s) => (window.TribeIcons && window.TribeIcons.has && window.TribeIcons.has(n) ? window.TribeIcons.svg(n, s || 16) : `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`);
  const ST = () => window.TribeStatus;
  const OFF = () => window.TribeOffline;
  const solo = () => !!(OFF() && OFF().solo && OFF().solo());
  const demo = () => !!(OFF() && OFF().active && OFF().active() && !solo());
  const connected = () => !!(C() && C().hasToken && C().hasToken() && C().connected && C().connected()) && !solo() && !demo();
  const pidNow = () => (C() && C().project && C().project()) || '';
  const phone = () => matchMedia('(max-width: 820px)').matches;
  const D = () => (ST() && ST().now ? ST().now() : { key: 'none', label: T('Just you · on this computer'), sub: '', tone: 'quiet', ring: 'local' });

  // which rung you are on: only here (a), shared (b) or kept online all the time (d)
  function current(d) {
    d = d || D();
    if (d.key === 'cloud' || d.key === 'server' || d.key === 'waking') return 'd';
    if (d.ring === 'local' || d.key === 'none' || d.key === 'device' || d.key === 'demo') return 'a';
    return 'b';
  }

  // ---------- the dot on the tribe's circle and the phone header line ----------
  let dot = null, line = null;
  const ringWords = d => (d.ring === 'friends' ? T('Friends are here') : d.ring === 'online' ? T('Online') : d.ring === 'off' ? T('Offline') : d.ring === 'wait' ? T('Connecting…') : T('Only on this computer'));
  function build() {
    const logo = document.getElementById('rail-logo');
    if (logo && !dot) {
      dot = document.createElement('button'); dot.type = 'button'; dot.id = 'tlv-dot'; dot.className = 'tlv-dot';
      dot.innerHTML = '<span class="tlv-ring" aria-hidden="true"></span><span class="tlv-n" aria-hidden="true"></span>';
      dot.addEventListener('click', e => { e.stopPropagation(); open(); });
      logo.insertAdjacentElement('afterend', dot);
      if ('ResizeObserver' in window) new ResizeObserver(place).observe(logo);
      addEventListener('resize', place);
    }
    const bar = document.querySelector('.titlebar');
    if (bar && !line) {
      line = document.createElement('button'); line.type = 'button'; line.id = 'tlv-line'; line.className = 'tlv-line';
      line.innerHTML = '<span class="tlv-ring" aria-hidden="true"></span><span class="tlv-n" aria-hidden="true"></span><span class="tlv-w"></span>';
      line.addEventListener('click', e => { e.stopPropagation(); open(); });
      const brand = document.getElementById('tb-brand');
      if (brand) brand.insertAdjacentElement('afterend', line); else bar.appendChild(line);
    }
  }
  // the dot sits on the bottom-right edge of the tribe's circle, whatever size the rail draws it at
  function place() {
    const logo = document.getElementById('rail-logo'); if (!dot || !logo) return;
    dot.style.top = Math.round(logo.offsetTop + logo.offsetHeight - 15) + 'px';
    dot.style.left = Math.round(logo.offsetLeft + logo.offsetWidth - 17) + 'px';
  }
  function paint() {
    build();
    const d = D(), n = d.ring === 'friends' ? (d.count | 0) : 0;
    for (const el of [dot, line]) {
      if (!el) continue;
      el.dataset.ring = d.ring || 'local'; el.dataset.key = d.key;
      el.querySelector('.tlv-n').textContent = n ? String(n > 9 ? '9+' : n) : '';
      el.title = `${d.label}. ${T('Where your tribe lives')}`;
      el.setAttribute('aria-label', `${d.label}. ${T('Where your tribe lives')}`);
    }
    chatChip(d);
    if (line) line.querySelector('.tlv-w').textContent = String(d.label).split(' · ')[0];   // phones: the lead words ("Just you", "Online", "2 friends here", "Offline"); the whole line is its label
    if (dot) { dot.dataset.words = ringWords(d); place(); }
    if (sh && sh.el && sh.el.isConnected && sh.sig !== sig(d)) draw();
  }
  const sig = d => [d.key, d.label, d.ring, d.count | 0, d.sub].join('|');
  // p16: phones in a chat: the top bar is the tabs (mobile2.css), so the status moves to the channel's title line as a
  // small dot and a short word (the count when friends are here); it never sits on the icons. dm.js redraws that line,
  // so a light observer puts it back.
  let chip = null, chipObs = null, chipRaf = 0;
  function chatChip(d) {
    d = d || D();
    if (!chip) {
      chip = document.createElement('button'); chip.type = 'button'; chip.id = 'tlv-chat'; chip.className = 'tlv-chat';
      chip.innerHTML = '<span class="tlv-ring" aria-hidden="true"></span><span class="tlv-cw"></span>';
      chip.addEventListener('click', e => { e.stopPropagation(); open(); });
    }
    const n = d.ring === 'friends' ? (d.count | 0) : 0;
    chip.dataset.ring = d.ring || 'local';
    chip.querySelector('.tlv-cw').textContent = n ? String(n > 9 ? '9+' : n) : '';   // the dot says it; the count when friends are here (the words are its label)
    chip.setAttribute('aria-label', `${d.label}. ${T('Where your tribe lives')}`); chip.title = d.label;
    const sw = document.getElementById('chan-switch');
    if (sw && chip.previousElementSibling !== sw) sw.insertAdjacentElement('afterend', chip);
    const v = document.getElementById('view-chat');
    if (v && !chipObs && 'MutationObserver' in window) { chipObs = new MutationObserver(() => { if (chipRaf) return; chipRaf = requestAnimationFrame(() => { chipRaf = 0; const s2 = document.getElementById('chan-switch'); if (s2 && chip.previousElementSibling !== s2) s2.insertAdjacentElement('afterend', chip); }); }); chipObs.observe(v, { childList: true, subtree: true }); }
  }

  // ---------- the sheet ----------
  let sh = null;
  function close() { if (sh) { const s = sh; sh = null; s.close(); } }
  function open(step) {
    if (!window.TribeUI || !window.TribeUI.sheet) return;
    if (ST() && ST().close) ST().close();
    if (sh) close();
    sh = window.TribeUI.sheet({ id: 'tlv-sheet', wide: true, eyebrow: 'Your tribe', title: 'Where your tribe lives', body: '<div class="tlv" id="tlv"></div>', onClose: () => { sh = null; } });
    sh.el.classList.add('tlv-sheet');
    sh.focus = step || '';
    draw();
    if (step) { const c = sh.el.querySelector(`[data-tlv-step="${step}"]`); if (c) setTimeout(() => c.scrollIntoView({ block: 'nearest' }), 40); }
    return sh;
  }
  const tag = (t, k) => `<span class="tlv-tag"${k ? ` data-k="${k}"` : ''}>${esc(T(t))}</span>`;
  function step(k, n, title, line1, body, state) {
    const cur = current() === k;
    return `<section class="tlv-step${cur ? ' on' : ''}" data-tlv-step="${k}"${cur ? ' aria-current="step"' : ''}>
      <div class="tlv-num" aria-hidden="true">${n}</div>
      <div class="tlv-t"><span class="eyebrow">${esc(T(cur ? 'You are here' : 'Optional'))}</span><h4>${esc(T(title))}${state || ''}</h4><p>${esc(T(line1))}</p>${body}</div></section>`;
  }
  function draw() {
    if (!sh || !sh.el) return;
    const root = sh.el.querySelector('#tlv'); if (!root) return;
    const d = D(); sh.sig = sig(d);
    const cur = current(d), shared = cur !== 'a', hasTok = connected();
    const panel = ST() && ST().panel ? ST().panel(d, { inLadder: true }) : `<p>${esc(d.label)}</p>`;
    // a: on this computer
    const TC = window.TribeCopy;
    const a = step('a', 1, phone() && solo() ? 'On this phone' : 'On this computer', 'Always on. Chat with Flint, tasks, docs, designs and your office all work here, offline too.',
      `<ul class="tlv-facts"><li>${ico('check', 14)}<span>${esc(T(solo() ? 'Saved in this browser on this device. It survives reloads.' : 'Saved on this computer. Nothing needs the internet.'))}</span></li></ul>
       ${hasTok && window.TribeDesktopFolder ? '<div class="tlv-desk" id="tlv-desk"></div>' : ''}
       ${TC ? `<div class="tlv-row"><button type="button" class="btn" data-tlv="save">${esc(T('Save as a .tribe file'))}</button><button type="button" class="btn" data-tlv="load">${esc(T('Open a saved tribe'))}</button>${TC.line && TC.line() ? `<small class="faint">${esc(TC.line())}</small>` : ''}</div>` : ''}`,
      tag('Always on', 'on'));
    // b: with friends
    const b = step('b', 2, 'With friends', 'Share this tribe and friends join with one link. Each friend keeps a copy and catches up when they are back.',
      `<div class="tlv-row">${shared ? `<button type="button" class="btn primary" data-tlv="invite">${esc(T('Invite a friend'))}</button>` : `<button type="button" class="btn primary" data-tlv-share="friends">${esc(T('Share this tribe'))}</button>`}${hasTok ? `<button type="button" class="btn" data-tlv="net">${esc(T("How we're connected"))}</button>` : ''}</div>
       ${shared && window.TribePermalink ? window.TribePermalink.card() : ''}
       <ul class="tlv-facts">
        <li>${ico('link', 14)}<span>${esc(T('An invite link or QR code: on the same Wi-Fi, over Tailscale, or an internet link for friends anywhere.'))}</span></li>
        <li>${ico('files', 14)}<span>${esc(T('The tribe folder follows along through the tribe’s computer while it is on.'))}</span></li>
        <li>${ico('people', 14)}<span>${esc(T('Directly between friends, with the tribe’s computer off'))}</span>${tag('Coming later', 'later')}</li>
       </ul>`,
      shared ? tag(d.ring === 'friends' ? d.label : 'On', 'on') : tag('Off', 'off'));
    // c: GitHub (the card is the Backup on GitHub feature's own; it is only placed here)
    const gh = hasTok && window.TribeGitHubConnect && window.TribeGitHubConnect.backup;
    const c = step('c', 3, 'GitHub', 'A backup of the code and docs on your own GitHub account, with a history of every change.',
      gh ? '<div class="tlv-gh" id="tlv-gh"></div>' : `<div class="tlv-row">${window.TribeLocalSetup && solo() ? `<button type="button" class="btn" data-tlv="github">${esc(T('Connect GitHub'))}</button>` : `<small class="faint">${esc(T('Share this tribe first, then back it up on GitHub from here.'))}</small>`}</div>`);
    // d: in the cloud
    const dd = step('d', 4, 'In the cloud', 'Keep it online all the time, so friends get in while your computer is off.',
      `<ul class="tlv-opts">
        <li><b>${esc(T('An always-on computer'))}</b><span>${esc(T('An old laptop, a home PC or a Raspberry Pi that stays on runs the tribe for everyone.'))}</span></li>
        <li><b>${esc(T('Your own server'))}</b><span>${esc(T('A small server you rent or own, set up with one command.'))}</span><button type="button" class="btn sm" data-tlv="server">${esc(T('Run your own server'))}</button></li>
        ${window.TribeCloudHome ? `<li><b>${esc(T('A free cloud server'))}</b><span>${esc(T(window.TribeCloudHome.SUB + '.'))}</span>${window.TribeLocalSetup ? `<button type="button" class="btn sm" data-tlv="cloud">${esc(T('Set up free cloud'))}</button>` : ''}</li>` : ''}
        <li><b>${esc(T('TribeCode cloud'))}</b><span>${esc(T('Online all the time with nothing to set up.'))}</span>${tag('Coming later', 'later')}</li>
       </ul>`,
      cur === 'd' ? tag('On', 'on') : '');
    root.innerHTML = `<div class="tlv-now">${panel}</div><ol class="tlv-ladder" aria-label="${esc(T('Four optional steps'))}">${[a, b, c, dd].map(x => `<li>${x}</li>`).join('')}</ol>`;
    wire(root);
  }
  function wire(root) {
    if (ST() && ST().wire) ST().wire(root.querySelector('.tlv-now'), close);
    const q = s => root.querySelector(s), go = (k, fn) => { const b = q(`[data-tlv="${k}"]`); if (b) b.addEventListener('click', e => { e.preventDefault(); close(); fn(); }); };
    if (window.TribePermalink) window.TribePermalink.wire(root, close);   // feat/stablelinks: a permanent link
    go('save', () => window.TribeCopy.save());
    go('load', () => window.TribeCopy.open());
    go('invite', () => (window.TribeInvite ? window.TribeInvite.open() : window.TribeApp && window.TribeApp.openInvite && window.TribeApp.openInvite()));
    go('net', () => window.TribeNetMap && window.TribeNetMap.open());
    go('github', () => window.TribeLocalSetup.choose('github'));
    go('server', () => window.TribeOwnServer && window.TribeOwnServer.open());
    go('cloud', () => window.TribeLocalSetup.choose('cloud'));
    const dk = q('#tlv-desk'); if (dk) window.TribeDesktopFolder.line(dk, { pid: pidNow(), before: close });
    const g = q('#tlv-gh'); if (g) window.TribeGitHubConnect.backup(g, { pid: pidNow(), before: close });
  }

  // "Share this tribe": the one action wherever something truly needs another person (a call, an invite, a friend's AI).
  // A tribe kept in this browser moves to this computer and comes back shared (sharecard.js online()); a tribe this
  // computer already runs opens the invite (link, QR, internet link).
  function share(feature) {
    close();
    if (solo() && window.TribeShare && window.TribeShare.online) return window.TribeShare.online(feature || 'friends');
    if (window.TribeInvite && window.TribeInvite.open) return window.TribeInvite.open(feature === 'agents' ? { who: 'claude' } : {});
    if (window.TribeApp && window.TribeApp.openInvite) return window.TribeApp.openInvite();
  }
  // the calm inline line a place draws instead of a pop-up: why, and the one button
  const shareLine = (why, feature) => `<div class="tlv-share" data-tlv-line="${esc(feature || 'friends')}" role="note"><span class="tlv-ring" data-ring="local" aria-hidden="true"></span><span class="tlv-share-t">${esc(why)}</span><button type="button" class="btn sm" data-tlv-share="${esc(feature || 'friends')}">${esc(T('Share this tribe'))}</button></div>`;
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-tlv-share]'); if (!b) return;
    e.preventDefault(); share(b.dataset.tlvShare);
  });

  // ---------- boot ----------
  function boot() {
    paint();
    const c = C(); if (c && c.on) ['status', 'presence', 'hello'].forEach(ev => c.on(ev, () => paint()));
    if (ST() && ST().on) ST().on(() => paint());
    addEventListener('tribe-local-home', () => paint());
    setInterval(paint, 5000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else setTimeout(boot, 0);
  window.TribeLadder = { open, close, current: () => current(), paint, share, shareLine, state: () => (sh ? { step: current() } : null) };
})();

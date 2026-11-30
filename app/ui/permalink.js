// A permanent link (feat/stablelinks). When friends reach this tribe only through a quick internet link, its address is
// new each time this computer restarts, so old invites and friends' saved links stop working. A quiet one-time note in
// the "On this computer" card (hostpill.js) and in Your network (netmap.js) offers a free, 2-minute fix: Tailscale Funnel.
// The guide has 3 steps (install, sign in, allow Funnel) and a Check button that asks this computer where it is
// (POST /api/share/permanent, server/share.js) and turns the permanent link on when it can.
//   window.TribePermalink = { needs(health), card(health), wire(el, onDone), open(), dismiss() }
(function () {
  'use strict';
  const C = () => window.TribeClient;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const T = (s, v) => { let t = window.TribeI18n && window.TribeI18n.t ? window.TribeI18n.t(s, s) || s : s; if (v) for (const k in v) t = t.split('{' + k + '}').join(v[k]); return t; };
  const icon = (n, s) => (window.TribeIcons && window.TribeIcons.svg ? window.TribeIcons.svg(n, s || 16) : '');
  const toast = m => window.TribeApp && window.TribeApp.toast && window.TribeApp.toast(m);
  const KEY = 'tribecode.permalink.v1';
  const seen = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
  const dismiss = () => { try { localStorage.setItem(KEY, 'later'); } catch {} };

  // Only a changing internet link, and no permanent one beside it.
  function needs(h) {
    const a = (h && h.addresses) || [];
    return a.some(x => x.kind === 'public' && x.changes) && !a.some(x => x.kind === 'public' && !x.changes);
  }
  // The last address list this computer reported (kept fresh while the tribe's computer is connected).
  let last = null;
  async function learn() {
    const c = C(); if (!c || !c.connected || !c.connected() || ((c.state().me || {}).role !== 'host')) return;
    try { last = await c.api('/health'); } catch {}
  }
  function card(h) {
    h = h || last;
    if (!needs(h) || seen()) return '';
    return `<div class="pl-nudge" id="pl-nudge" role="note"><span class="pl-ico" aria-hidden="true">${icon('link', 16)}</span>
      <div><p>${esc(T('Your link changes when this computer restarts.'))}</p>
      <div class="pl-nudge-acts"><button type="button" class="btn primary" data-pl="open">${esc(T('Make it permanent (free, 2 minutes)'))}</button>
      <button type="button" class="btn" data-pl="later">${esc(T('Not now'))}</button></div></div></div>`;
  }
  function wire(el, after) {
    if (!el) return;
    el.querySelectorAll('[data-pl]').forEach(b => b.onclick = e => {
      e.stopPropagation();
      if (b.dataset.pl === 'later') { dismiss(); const n = el.querySelector('#pl-nudge'); if (n) n.remove(); return; }
      if (after) after(); open();
    });
  }

  // ---------- the guide ----------
  const STEPS = [
    ['Install Tailscale', 'Free for personal use. It takes about a minute.', ['Get Tailscale', 'https://tailscale.com/download']],
    ['Sign in', 'Open Tailscale and sign in with Google, Microsoft or GitHub.', null],
    ['Allow Funnel', 'Press Check. Tailscale asks once to let this computer share a link. Say yes.', null],
  ];
  let sh = null, busy = false;
  function draw(st) {
    if (!sh) return;
    st = st || { step: 1 };
    const done = !!st.done, now = done ? 4 : st.step | 0 || 1;
    const items = STEPS.map(([t, d, link], i) => {
      const n = i + 1, state = n < now ? 'done' : n === now ? 'now' : 'todo';
      const btn = state === 'now' && link ? `<a class="btn" href="${esc(link[1])}" target="_blank" rel="noopener">${esc(T(link[0]))}</a>`
        : state === 'now' && n === 3 && st.approveUrl ? `<a class="btn" href="${esc(st.approveUrl)}" target="_blank" rel="noopener">${esc(T('Allow it in Tailscale'))}</a>` : '';
      return `<li class="pl-step" data-state="${state}" data-step="${n}"><span class="pl-num" aria-hidden="true">${state === 'done' ? icon('check', 14) : n}</span>
        <div><b>${esc(T(t))}</b><p>${esc(T(d))}</p>${btn}</div></li>`;
    }).join('');
    const msg = done ? T('Your permanent link is on. Friends’ apps move to it by themselves.')
      : st.checked ? ({ 1: T('Tailscale isn’t on this computer yet.'), 2: T('Tailscale is installed. Sign in next.'), 3: st.approveUrl ? T('Almost there. Allow it in Tailscale, then press Check again.') : T('Signed in. Press Check to turn on the permanent link.') }[now] || '') : '';
    sh.body.innerHTML = `<div class="pl-guide" id="pl-guide" data-done="${done ? 1 : 0}">
      <p class="pl-lede">${esc(T('One link that stays the same, so invites and friends’ saved links keep working.'))}</p>
      <ol class="pl-steps">${items}</ol>
      ${done && st.url ? `<p class="pl-url"><span class="eyebrow">${esc(T('Permanent link'))}</span><code>${esc(st.url.replace(/^https:\/\//, ''))}</code></p>` : ''}
      ${msg ? `<p class="pl-msg" role="status" id="pl-msg">${esc(msg)}</p>` : ''}
      <div class="pl-acts">${done ? `<button type="button" class="btn primary" data-plg="close">${esc(T('Done'))}</button>` : `<button type="button" class="btn primary" data-plg="check" id="pl-check">${esc(T('Check'))}</button>`}</div></div>`;
    sh.body.querySelectorAll('[data-plg]').forEach(b => b.onclick = () => (b.dataset.plg === 'close' ? sh.close() : check(b)));
  }
  async function check(btn) {
    if (busy) return; busy = true;
    if (btn) { btn.disabled = true; btn.textContent = T('Checking…'); }
    let st = null;
    try { st = await C().api('/share/permanent', { method: 'POST', body: {} }); } catch (e) { st = { step: 1, error: e.message }; }
    busy = false;
    if (st && st.done) { try { localStorage.setItem(KEY, 'done'); } catch {} toast(T('Your permanent link is on.')); }
    draw({ ...st, checked: true });
  }
  async function open() {
    const UI = window.TribeUI; if (!UI || !UI.sheet) return;
    if (sh) sh.close();
    sh = UI.sheet({ id: 'pl-sheet', eyebrow: 'Permanent link', title: 'Keep the same link for good', body: `<div class="pl-guide"><p class="faint">${esc(T('Loading…'))}</p></div>`, onClose: () => { sh = null; } });
    let st = { step: 1 };
    try { st = await C().api('/share/permanent'); } catch {}
    draw(st);
  }
  const hook = () => { const c = C(); if (!c || !c.on) return setTimeout(hook, 300); c.on('hello', learn); c.on('addresses', learn); learn(); };
  hook();
  window.TribePermalink = { needs, card, wire, open, dismiss, learn };
})();

// The invite link, front and center (feat/tribetype). The tribe's one lasting link (GET /api/tribe-link, the
// <address>/t/<name> link) drawn big, with Copy, QR and, on phones, Share. When the link would not survive a restart
// (a quick internet link) or only works nearby (no internet address), one quiet line offers "Make it permanent", which
// opens the Tailscale guide (permalink.js). It is the hero of the create sheet's last step (tribenew.js) and sits in the
// Dashboard's Sharing card (sharecard.js), so the person who made the tribe always finds the same link.
//   window.TribeLinkHero = { mount(el, { server, token, compact, onPermanent }) -> Promise<view|null> }
(function () {
  'use strict';
  const C = () => window.TribeClient;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const T = s => (window.TribeI18n && window.TribeI18n.t ? window.TribeI18n.t(s, s) || s : s);
  const ico = (n, s) => (window.TribeIcons && window.TribeIcons.svg ? window.TribeIcons.svg(n, s || 16) : '');
  const toast = m => window.TribeApp && window.TribeApp.toast && window.TribeApp.toast(m);
  const phone = () => matchMedia('(max-width: 820px)').matches || /Android|iPhone|iPad/i.test(navigator.userAgent || '');
  async function call(path, o) {
    if (o && o.server) {
      const r = await fetch(o.server.replace(/\/+$/, '') + '/api' + path, { headers: o.token ? { Authorization: 'Bearer ' + o.token } : {} });
      const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || String(r.status)); return d;
    }
    return C().api(path);
  }
  // why the link may not last: '' (it lasts) | 'changes' (a quick internet link) | 'near' (no internet address yet)
  const why = v => (v.lasting ? '' : v.kind === 'public' ? 'changes' : 'near');
  async function mount(el, o = {}) {
    if (!el) return null;
    el.classList.add('lh'); if (o.compact) el.classList.add('lh-compact');
    let v = null;
    try { v = await call('/tribe-link', o); } catch { v = null; }
    if (!el.isConnected) return v;
    if (!v || v.on === false || !v.short) { el.innerHTML = ''; el.hidden = true; return null; }
    el.hidden = false;
    const w = why(v), share = !!navigator.share && phone();
    const note = w === 'changes' ? T('This link changes when this computer restarts.') : w === 'near' ? T('This link works on this Wi-Fi only.') : T('This link stays the same. Friends tap it, pick a name, and they’re in.');
    el.innerHTML = `<span class="eyebrow lh-eye">${esc(T('Your invite link'))}</span>
      <div class="lh-box"><a class="lh-link" id="lh-link" href="${esc(v.short)}" target="_blank" rel="noopener" title="${esc(v.short)}">${esc(v.short.replace(/^https?:\/\//, ''))}</a></div>
      <div class="lh-acts"><button type="button" class="btn primary lh-btn" data-lh="copy" id="lh-copy">${ico('copy', 16)}<span>${esc(T('Copy'))}</span></button>
        <button type="button" class="btn lh-btn" data-lh="qr" id="lh-qrb" aria-expanded="false" aria-controls="lh-qr">${esc(T('QR'))}</button>
        ${share ? `<button type="button" class="btn lh-btn" data-lh="share" id="lh-share">${ico('external', 16)}<span>${esc(T('Share'))}</span></button>` : ''}</div>
      <div class="lh-qr" id="lh-qr" hidden></div>
      <p class="lh-note" data-why="${w || 'lasts'}">${esc(note)}${w ? ` <button type="button" class="linkish" data-lh="perm" id="lh-perm">${esc(T('Make it permanent'))}</button>` : ''}</p>`;
    el.dataset.link = v.short;
    el.querySelectorAll('[data-lh]').forEach(b => b.onclick = async e => {
      e.stopPropagation();
      const k = b.dataset.lh;
      if (k === 'copy') { try { await navigator.clipboard.writeText(v.short); b.querySelector('span').textContent = T('Copied'); setTimeout(() => { if (b.isConnected) b.querySelector('span').textContent = T('Copy'); }, 1800); } catch { toast(v.short); } return; }
      if (k === 'qr') { const q = el.querySelector('#lh-qr'); q.hidden = !q.hidden; b.setAttribute('aria-expanded', String(!q.hidden)); if (!q.hidden && !q.firstChild && window.TribeQR) q.innerHTML = window.TribeQR.svg(v.short); return; }
      if (k === 'share') { try { await navigator.share({ title: T('Join my tribe'), text: T('Join my tribe on TribeCode'), url: v.short }); } catch {} return; }
      if (k === 'perm') { if (o.onPermanent) return o.onPermanent(); if (window.TribePermalink && window.TribePermalink.open) window.TribePermalink.open(); }
    });
    return v;
  }
  window.TribeLinkHero = { mount };
})();

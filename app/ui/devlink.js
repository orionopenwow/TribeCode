// Sign in on another device (feat/devicelink, docs/SIGN-IN-ANOTHER-DEVICE.md; server/signin.js).
// One sheet: a QR code (a one-time link) and an 8-character code (K7FM-2QDA, 10 minutes, one use), "Moves all your tribes",
// and this person's devices with Remove. Like linking WhatsApp: one screen, one scan or one code, done.
//   - Scan: the new device opens <tribe>/#si=<one-time key>[.<secret>] and is signed in at once. The first device shows
//     "Signed in on iPhone · Safari" with Undo (removes that device).
//   - Code: the new device types the code ("Have a code?"); the first device asks "Sign in on Chrome on Windows?"
//     Approve / Not me. Only Approve signs the new device in.
//   - All my tribes: the first device asks each of its other tribes for a one-time key, bundles them, ENCRYPTS the bundle
//     here with AES-GCM and a random secret that only the QR link's #fragment carries, and leaves the ciphertext with the
//     current tribe for 10 minutes (deleted on first read). The new device decrypts it, checks each tribe's id and
//     redeems each key at its own tribe. Without WebCrypto (a plain http page) only the current tribe moves.
// Nothing here logs a code, a key or a secret, and none of them ever goes in a URL path or query.
//   window.TribeDevLink = { open(), close(), code(), haveCode(), landing(), pure: { fmtCode, normCode, parseSi, b64u, unb64u } }
(function () {
  'use strict';
  const C = window.TribeClient, S = window.TribeStore, A = () => window.TribeAddr;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ico = (n, size = 16) => (window.TribeIcons ? window.TribeIcons.svg(n, size) : '');
  const toast = (m, act) => window.TribeApp && window.TribeApp.toast ? window.TribeApp.toast(m, undefined, act) : null;
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  const subtle = () => (window.isSecureContext && window.crypto && window.crypto.subtle) || null;
  const POLL = 1500;

  // ---------- pure ----------
  const ALPHA = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  function normCode(v) { const s = String(v || '').toUpperCase().replace(/[\s-]+/g, '').replace(/O/g, '0').replace(/[IL]/g, '1'); return /^[0-9A-HJKMNP-TV-Z]{8}$/.test(s) ? s : ''; }
  // While typing: keep only code letters, add the dash after four.
  function fmtCode(v) { const s = String(v || '').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').split('').filter(ch => ALPHA.includes(ch)).join('').slice(0, 8); return s.length > 4 ? s.slice(0, 4) + '-' + s.slice(4) : s; }
  function parseSi(hash) { const m = String(hash || '').match(/^#si=([A-Za-z0-9_-]{32,64})(?:\.([A-Za-z0-9_-]{43}))?$/); return m ? { key: m[1], secret: m[2] || '' } : null; }
  const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64u = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4)), ch => ch.charCodeAt(0));
  const norm = u => (A() ? A().norm(u) : String(u || '').replace(/\/+$/, ''));
  const secureBase = u => /^https:/.test(u) || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(u);

  // fetch with a timeout, JSON in and out; throws Error(message) with .status
  async function j(url, { method = 'GET', body, token, ms = 8000 } = {}) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { method, cache: 'no-store', signal: ctl.signal, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(d.error || r.statusText || 'error'), { status: r.status });
      return Object.assign(d, { _status: r.status });
    } finally { clearTimeout(t); }
  }

  // ---------- WebCrypto: the bundle ----------
  async function seal(obj) {
    const sc = subtle(), raw = crypto.getRandomValues(new Uint8Array(32)), iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await sc.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
    const ct = await sc.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
    return { secret: b64u(raw), data: b64u(ct), iv: b64u(iv) };
  }
  async function open_(bundle, secret) {
    const sc = subtle(); if (!sc || !bundle || !secret) return null;
    try {
      const key = await sc.importKey('raw', unb64u(secret), 'AES-GCM', false, ['decrypt']);
      const pt = await sc.decrypt({ name: 'AES-GCM', iv: unb64u(bundle.iv) }, key, unb64u(bundle.data));
      return JSON.parse(new TextDecoder().decode(pt));
    } catch { return null; }
  }

  // ---------- this device's tribes (accounts.js keeps each tribe's address and key) ----------
  function otherTribes() {
    const cur = norm(C ? C.base() : ''), tok = ((S && S.get().server) || {}).token || '', seen = new Set([cur]), out = [];
    const list = window.TribeAccounts ? window.TribeAccounts.list() : [];
    for (const a of list) {
      const u = norm(a.server && a.server.url), t = a.server && a.server.token;
      if (!u || !t || t === tok || seen.has(u) || a.kind === 'test') continue;
      seen.add(u); out.push({ url: u, token: t, name: (a.tribes && a.tribes[0]) || '' });
    }
    return out;
  }
  // Ask each other tribe for a one-time key (unused keys turn off after 15 minutes) and its id and addresses.
  async function gather() {
    const got = await Promise.all(otherTribes().map(async t => {
      try {
        const h = await j(t.url + '/api/health', { token: t.token, ms: 5000 });
        if (!h.tribeId) return null;
        const k = await j(t.url + '/api/device-link', { method: 'POST', token: t.token, body: { label: 'Another device', once: true }, ms: 5000 });
        const e = A() && A().entry(h.tribeId, t.url);
        const addrs = [{ url: t.url, kind: 'last' }, ...((h.addresses || []).concat((e && e.addresses) || []))].filter(a => a && norm(a.url)).map(a => ({ url: norm(a.url), kind: a.kind || 'wifi' }));
        const uniq = []; for (const a of addrs) if (!uniq.some(x => x.url === a.url)) uniq.push(a);
        return { tribeId: h.tribeId, name: h.tribe || t.name, addresses: uniq.slice(0, 6), key: k.key, device: k.device && k.device.id, at: t.url, token: t.token };
      } catch { return null; }
    }));
    return got.filter(Boolean);
  }

  // ---------- the sheet (first device) ----------
  let el = null, sess = null, timers = [], watching = null, allOn = null, made = [];
  const clearTimers = () => { timers.forEach(clearInterval); timers = []; };
  function close() {
    clearTimers(); if (el) { el.remove(); el = null; } document.body.classList.remove('sgn-open');
    document.removeEventListener('keydown', onKey, true);
    // the code stays open in the background (the toast or the approve prompt can still come), until it is used or runs out
  }
  const onKey = e => { if (e.key === 'Escape' && el && !$('#sgn-ask')) { e.stopPropagation(); close(); } };
  const agentHere = () => { const ua = navigator.userAgent; return { browser: window.TribeHost && window.TribeHost.isDesktop ? 'TribeCode app' : /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\/|CriOS\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '', os: /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '' }; };

  async function openSheet() {
    if (!C || !C.hasToken()) { haveCode(); return; }
    if (el) return;
    el = document.createElement('div'); el.className = 'sgn-scrim'; el.id = 'sgn-sheet';
    el.innerHTML = `<div class="sgn-card" role="dialog" aria-modal="true" aria-labelledby="sgn-title">
      <div class="sgn-head"><div><span class="eyebrow">Your devices</span><h2 id="sgn-title">Sign in on another device</h2></div><button class="sgn-x" id="sgn-x" aria-label="Close">${ico('x', 18)}</button></div>
      <div class="sgn-hero">
        <div class="sgn-qr" id="sgn-qr" aria-label="QR code"><span class="sgn-wait"></span></div>
        <div class="sgn-hero-t">
          <b>Scan with your phone's camera</b>
          <p>It opens your tribe, signed in as you. Works once, for 10 minutes.</p>
          <div class="sgn-or"><span>Or type this code</span></div>
          <div class="sgn-code" id="sgn-code" aria-live="polite">····-····</div>
          <div class="sgn-meta"><span id="sgn-left" class="sgn-left"></span><button class="btn sm" id="sgn-new">${ico('refresh', 14)}New code</button></div>
          <p class="sgn-hint">On the new device, open your tribe and choose <b>Have a code?</b></p>
        </div>
      </div>
      <div class="sgn-state" id="sgn-state" role="status" hidden></div>
      <div class="sgn-all" id="sgn-all"></div>
      <div class="sgn-sec"><span class="eyebrow">Signed in</span><div class="sgn-devs" id="sgn-devs"><span class="faint">Looking…</span></div></div>
    </div>`;
    document.body.appendChild(el); document.body.classList.add('sgn-open');
    el.addEventListener('click', e => { if (e.target === el) close(); });
    $('#sgn-x').onclick = close;
    $('#sgn-new').onclick = () => fresh();
    document.addEventListener('keydown', onKey, true);
    const others = otherTribes();
    if (allOn === null) allOn = others.length > 0;
    drawAll(others);
    loadDevices();
    fresh();
  }
  function drawAll(others) {
    const box = $('#sgn-all'); if (!box) return;
    if (!others.length) { box.innerHTML = ''; return; }
    const can = !!subtle();
    box.innerHTML = `<button class="toggle sgn-sw" role="switch" id="sgn-allsw" aria-checked="${can && allOn}" ${can ? '' : 'disabled'}>
      <span><span class="sgn-sw-l">Moves all your tribes</span><small>${can ? `This tribe and ${others.length} more on this device. Each one gets its own sign-in.` : 'Other tribes: open this on a secure link to move them too.'}</small></span><span class="switch"></span></button>`;
    if (can) $('#sgn-allsw').onclick = () => { allOn = !allOn; $('#sgn-allsw').setAttribute('aria-checked', String(allOn)); fresh(); };
  }
  function say(text, kind) { const s = $('#sgn-state'); if (!s) return; s.hidden = !text; s.className = 'sgn-state' + (kind ? ' sgn-' + kind : ''); s.textContent = text || ''; }

  async function fresh() {
    if (!el) return;
    clearTimers(); say('');
    const old = sess; if (old && old.status !== 'used') { C.api('/signin/' + old.id, { method: 'DELETE' }).catch(() => {}); dropUnused(); }
    $('#sgn-code').textContent = '····-····'; $('#sgn-qr').innerHTML = '<span class="sgn-wait"></span>'; $('#sgn-new').disabled = true;
    let r; try { r = await C.api('/signin', { method: 'POST' }); } catch (e) { say(e.message, 'warn'); $('#sgn-new').disabled = false; return; }
    if (!el) return;
    sess = { id: r.id, status: r.status, ends: Date.now() + r.left * 1000 };
    const base = norm(r.base) || norm(C.base());
    let frag = r.key;
    const others = otherTribes();
    if (allOn && others.length && subtle() && secureBase(base)) {
      try {
        const got = await gather(); made = got.map(g => ({ at: g.at, token: g.token, device: g.device }));
        if (got.length) {
          const box = await seal({ v: 1, tribes: got.map(g => ({ tribeId: g.tribeId, name: g.name, addresses: g.addresses, key: g.key })) });
          await C.api('/signin/' + r.id + '/bundle', { method: 'PUT', body: { data: box.data, iv: box.iv } });
          frag += '.' + box.secret;
        }
      } catch { /* the current tribe still moves */ }
    } else if (allOn && others.length && !secureBase(base)) {
      const s = $('#sgn-all small'); if (s) s.textContent = 'Other tribes: open this on a secure link to move them too.';
    }
    if (!el) return;
    const link = `${base}/#si=${frag}`;
    $('#sgn-qr').innerHTML = window.TribeQR ? window.TribeQR.svg(link) : '';
    $('#sgn-qr').dataset.link = link;   // tests read the link here (it is in the QR anyway)
    $('#sgn-code').textContent = r.code;
    $('#sgn-new').disabled = false;
    tick(); timers.push(setInterval(tick, 1000));
    watch(r.id);
  }
  function tick() {
    if (!sess || !$('#sgn-left')) return;
    const left = Math.max(0, Math.round((sess.ends - Date.now()) / 1000));
    $('#sgn-left').textContent = left ? `Works for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'This code ran out';
    if (!left) { $('#sgn-code').classList.add('sgn-off'); $('#sgn-qr').classList.add('sgn-off'); }
  }
  // Remove the one-time keys the other tribes made for a bundle nobody opened (they also turn off by themselves).
  function dropUnused() { const list = made; made = []; list.forEach(m => m.device && j(m.at + '/api/devices/' + encodeURIComponent(m.device), { method: 'DELETE', token: m.token }).catch(() => {})); }

  // ---------- watching the open code: the toast, the approve prompt ----------
  function watch(id) {
    if (watching) clearInterval(watching.t);
    const w = { id, t: null };
    const stop = () => { clearInterval(w.t); if (watching === w) watching = null; };
    w.t = setInterval(async () => {
      let v; try { v = await C.api('/signin/' + id); } catch (e) { if (e.status === 404 || e.status === 401) stop(); return; }
      if (sess && sess.id === id) sess.status = v.status;
      if (v.status === 'asking' && v.ask) return ask(id, v.ask);
      if (v.status === 'used') {
        stop(); const a = $('#sgn-ask'); if (a) a.remove();
        made = [];   // the new device has the bundle now
        signedToast(v.used);
        if (el) { loadDevices(); fresh(); }
        return;
      }
      if (v.status === 'locked') { stop(); if (el && sess && sess.id === id) { say('Too many wrong tries, so this code is off. Make a new one.', 'warn'); $('#sgn-code').classList.add('sgn-off'); } return; }
      if (v.status === 'expired' || v.status === 'replaced') { stop(); if (v.status === 'expired') dropUnused(); }
    }, POLL);
    watching = w;
  }
  function signedToast(u) {
    const name = (u && u.name) || 'another device';
    toast(`Signed in on ${name}`, { label: 'Undo', run: async () => {
      try { await C.api('/devices/' + encodeURIComponent(u.device), { method: 'DELETE' }); toast(`Signed out of ${name}`); loadDevices(); } catch (e) { toast(e.message); }
    } });
  }
  function ask(id, a) {
    if ($('#sgn-ask')) return;
    const box = document.createElement('div'); box.className = 'sgn-scrim sgn-askwrap'; box.id = 'sgn-ask';
    box.innerHTML = `<div class="sgn-card sgn-askcard" role="alertdialog" aria-modal="true" aria-labelledby="sgn-ask-t" aria-describedby="sgn-ask-p">
      <span class="eyebrow">Someone typed your code</span>
      <h2 id="sgn-ask-t">Sign in on ${esc(a.name)}?</h2>
      <p id="sgn-ask-p">Say yes only if that's you, on the device in front of you now.</p>
      <div class="sgn-ask-acts"><button class="btn sgn-no" id="sgn-no">Not me</button><button class="btn sgn-yes" id="sgn-yes">${ico('check', 15)}Approve</button></div></div>`;
    document.body.appendChild(box);
    const answer = async approve => {
      box.querySelectorAll('button').forEach(b => { b.disabled = true; });
      try {
        const r = await C.api('/signin/' + id + '/answer', { method: 'POST', body: { approve, ask: a.id } });
        box.remove();
        if (approve && r.used) { signedToast(r.used); if (watching && watching.id === id) { clearInterval(watching.t); watching = null; } if (el) { loadDevices(); fresh(); } }
        else if (!approve) { toast('Refused. That device was not signed in.'); if (el) fresh(); }
      } catch (e) { box.remove(); toast(e.message); }
    };
    $('#sgn-no').onclick = () => answer(false);
    $('#sgn-yes').onclick = () => answer(true);
    setTimeout(() => { const b = $('#sgn-yes'); if (b) b.focus(); }, 30);
  }

  // ---------- devices list ----------
  const when = t => { try { return t ? new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }) : ''; } catch { return ''; } };
  async function loadDevices() {
    const box = $('#sgn-devs'); if (!box) return;
    let list = []; try { list = (await C.api('/devices')).devices || []; } catch (e) { box.innerHTML = `<span class="faint">${esc(e.message)}</span>`; return; }
    if (!$('#sgn-devs')) return;
    const here = agentHere();
    const self = list.some(d => d.current) ? '' : `<li class="sgn-dev"><span class="sgn-dev-ic">${ico(/iPhone|Android/.test(here.os) ? 'phone' : 'monitor', 18)}</span><span class="sgn-dev-t"><b>This device</b><small>${esc([here.browser, here.os].filter(Boolean).join(' on '))}</small></span></li>`;
    const live = list.filter(d => d.redeemed || d.current);
    box.innerHTML = `<ul class="sgn-devlist">${self}${live.map(d => {
      const what = [d.browser, d.os].filter(Boolean).join(' on ');
      const phone = /iPhone|Android|iPad|phone/i.test(d.os + ' ' + d.label);
      return `<li class="sgn-dev"><span class="sgn-dev-ic">${ico(phone ? 'phone' : 'monitor', 18)}</span><span class="sgn-dev-t"><b>${esc(d.current ? 'This device' : d.label || 'A device')}</b><small>${esc(what || 'Browser unknown')}${d.lastUsed ? ' · last used ' + esc(when(d.lastUsed)) : ''}</small></span>${d.current ? '' : `<button class="btn sm sgn-rm" data-sgn-rm="${esc(d.id)}">Remove</button>`}</li>`;
    }).join('')}</ul>`;
    box.querySelectorAll('[data-sgn-rm]').forEach(b => b.onclick = async () => {
      b.disabled = true;
      try { await C.api('/devices/' + encodeURIComponent(b.dataset.sgnRm), { method: 'DELETE' }); toast('Removed. That device is signed out.'); loadDevices(); } catch (e) { toast(e.message); b.disabled = false; }
    });
  }

  // ---------- the new device: "Have a code?" ----------
  const servedByTribe = () => /^https?:$/.test(location.protocol) && !/(^|\.)tauri\.localhost$/i.test(location.hostname) && !/\.github\.io$/i.test(location.hostname);
  const FALLBACK = "Open your tribe's link on this device first, or scan the QR.";
  let codeEl = null, waitT = null;
  function closeCode() { clearTimeout(waitT); if (codeEl) { codeEl.remove(); codeEl = null; } }
  function haveCode() {
    if (codeEl) return;
    codeEl = document.createElement('div'); codeEl.className = 'sgn-scrim'; codeEl.id = 'sgn-have';
    codeEl.innerHTML = `<form class="sgn-card sgn-havecard" role="dialog" aria-modal="true" aria-labelledby="sgn-have-t" autocomplete="off">
      <div class="sgn-head"><div><span class="eyebrow">Sign in</span><h2 id="sgn-have-t">Have a code?</h2></div><button type="button" class="sgn-x" id="sgn-have-x" aria-label="Close">${ico('x', 18)}</button></div>
      <p class="sgn-lead">On your signed-in device, open <b>Sign in on another device</b>. Type the code it shows.</p>
      <input class="input sgn-input" id="sgn-in" inputmode="text" autocapitalize="characters" spellcheck="false" maxlength="9" placeholder="K7FM-2QDA" aria-label="Code from your other device" enterkeyhint="go">
      <p class="sgn-msg" id="sgn-msg" role="alert" hidden></p>
      <button class="btn primary sgn-go" id="sgn-go" type="submit">Continue</button></form>`;
    document.body.appendChild(codeEl);
    const inp = $('#sgn-in'), form = codeEl.querySelector('form');
    inp.addEventListener('input', () => { const p = inp.selectionStart === inp.value.length; inp.value = fmtCode(inp.value); if (p) inp.selectionStart = inp.selectionEnd = inp.value.length; });
    $('#sgn-have-x').onclick = closeCode;
    codeEl.addEventListener('click', e => { if (e.target === codeEl) closeCode(); });
    form.onsubmit = e => { e.preventDefault(); sendCode(inp.value); };
    setTimeout(() => inp.focus(), 30);
  }
  const msg = (t, kind) => { const m = $('#sgn-msg'); if (!m) return; m.hidden = !t; m.textContent = t || ''; m.className = 'sgn-msg' + (kind ? ' sgn-' + kind : ''); };
  // Where to send the code: this page's tribe; in the desktop app, a tribe on this Wi-Fi that holds it, then the saved one.
  async function where(code) {
    if (servedByTribe()) return [location.origin];
    const out = [], saved = norm(((S && S.get().server) || {}).url) || 'http://localhost:4747';
    if (window.TribeHost && window.TribeHost.isDesktop || /^https?:\/\/(localhost|127\.0\.0\.1)/.test(saved)) {
      try { const f = await j(saved + '/api/signin/find', { method: 'POST', body: { code }, ms: 4000 }); for (const t of f.found || []) for (const a of t.addresses || []) if (!out.includes(norm(a.url))) out.push(norm(a.url)); } catch {}
    }
    if (saved && !out.includes(saved)) out.push(saved);
    return out;
  }
  async function sendCode(v) {
    const code = normCode(v);
    if (!code) return msg('A code has 8 letters and numbers, like K7FM-2QDA.', 'warn');
    const go = $('#sgn-go'); go.disabled = true; msg('');
    let hit = null, last = null;
    for (const base of await where(code)) {
      try { const r = await j(base + '/api/signin/code', { method: 'POST', body: { code } }); hit = { base, wait: r.wait, tribe: r.tribe }; break; }
      catch (e) { if (!last || e.status) last = e; if (e.status && e.status !== 404) break; }
    }
    if (!hit) { go.disabled = false; return msg(!last || !last.status ? FALLBACK : last.status === 404 && !servedByTribe() ? `${last.message} ${FALLBACK}` : last.message, 'warn'); }
    const card = codeEl.querySelector('form');
    card.innerHTML = `<span class="eyebrow">Almost there</span><h2>Check your other device</h2>
      <p class="sgn-lead">Tap <b>Approve</b> there to sign in here${hit.tribe && hit.tribe.name ? ` to ${esc(hit.tribe.name)}` : ''}.</p>
      <div class="sgn-waitrow" role="status"><span class="sgn-dot"></span><span id="sgn-waittx">Waiting for a yes…</span></div>
      <button type="button" class="btn ghost" id="sgn-cancel">Cancel</button>`;
    $('#sgn-cancel').onclick = closeCode;
    const started = Date.now();
    const poll = async () => {
      if (!codeEl) return;
      let r; try { r = await j(hit.base + '/api/signin/wait', { method: 'POST', body: { wait: hit.wait } }); }
      catch (e) { if (e.status === 410) return done("The code ran out. Make a new one on your other device."); waitT = setTimeout(poll, POLL * 2); return; }
      if (r.status === 'approved') return land(hit.base, r);
      if (r.status === 'refused') return done('Your other device said no, so nothing changed here.');
      if (Date.now() - started > 11 * 60_000) return done('The code ran out. Make a new one on your other device.');
      waitT = setTimeout(poll, POLL);
    };
    const done = t => { const tx = $('#sgn-waittx'); if (tx) { tx.textContent = t; const d = codeEl.querySelector('.sgn-dot'); if (d) d.classList.add('sgn-stop'); } };
    poll();
  }

  // ---------- the new device: signed in ----------
  // Other tribes join this device's accounts. Kept in sessionStorage too and written again when the next page starts,
  // before accounts.js reads them (the page that is leaving may still save its own copy over them).
  function remember(entries) {
    if (!entries.length) return;
    try { const p = JSON.parse(sessionStorage.getItem('tribecode.sgn.accts') || '[]'); sessionStorage.setItem('tribecode.sgn.accts', JSON.stringify([...p, ...entries])); } catch {}
    writeAccounts(entries);
  }
  function writeAccounts(entries) {
    let st = null; try { st = JSON.parse(localStorage.getItem('tribecode.accounts.v1') || 'null'); } catch {}
    st = st && typeof st === 'object' ? st : {}; if (!Array.isArray(st.accounts)) st.accounts = [];
    for (const e of entries) {
      const id = `dev:${e.url}:${e.member.id}`;
      st.accounts = st.accounts.filter(a => a.id !== id);
      st.accounts.push({ id, kind: 'device', name: e.member.name, color: e.member.color, member: e.member.id, server: { url: e.url, token: e.token }, tribes: [e.tribe.name || 'Tribe'], seen: new Date().toISOString() });
    }
    st.mode = 'signedin';
    lsSet('tribecode.accounts.v1', JSON.stringify(st));
  }
  async function redeemAt(t) {   // one tribe of the bundle, at the first of its addresses that proves to be that tribe
    const pageHttps = location.protocol === 'https:';
    for (const a of t.addresses || []) {
      const u = norm(a.url); if (!u || (pageHttps && !/^https:/.test(u))) continue;
      try {
        const h = await j(u + '/api/health', { ms: 4000 });
        if (h.tribeId !== t.tribeId) continue;   // another tribe lives there now: never send it this key
        const r = await j(u + '/api/device-link/redeem', { method: 'POST', body: { key: t.key }, ms: 6000 });
        if (!r.tribe || r.tribe.id !== t.tribeId) continue;
        if (A()) A().learn(t.tribeId, { name: t.name, addresses: t.addresses, good: u });
        return { url: u, token: r.token, member: r.member, tribe: r.tribe };
      } catch { /* next address */ }
    }
    return null;
  }
  async function land(base, r, secret) {
    const b = norm(base);
    S.set({ name: r.member.name, color: r.member.color, onboarded: true, checklist: { setup: true }, server: { url: b, token: r.token } });
    if (A() && r.tribe && r.tribe.id) A().learn(r.tribe.id, { name: r.tribe.name, addresses: r.addresses || [], good: b });
    lsSet('tribecode.intro.v1', 'seen'); lsSet('tribecode.iosHint', '1');
    let moved = 0, skipped = false;
    if (r.bundle) {
      if (!subtle()) skipped = true;
      else {
        const box = await open_(r.bundle, secret);
        const list = box && Array.isArray(box.tribes) ? box.tribes.slice(0, 12) : [];
        const got = (await Promise.all(list.map(redeemAt))).filter(Boolean);
        remember(got); moved = got.length;
      }
    }
    remember([{ url: b, token: r.token, member: r.member, tribe: r.tribe || {} }]);
    try { sessionStorage.setItem('tribecode.dl.after', JSON.stringify({ moved, skipped, tribe: (r.tribe && r.tribe.name) || '' })); } catch {}
    if (r.path && servedByTribe()) { location.replace(r.path); return; }   // phones: the /m/<key>/ address keeps a Home Screen app signed in
    if (servedByTribe()) location.replace(location.pathname.replace(/\/m\/[^/]+\/?/, '/') + '?skipIntro=1');
    else location.reload();
  }

  try { const p = JSON.parse(sessionStorage.getItem('tribecode.sgn.accts') || 'null'); if (Array.isArray(p) && p.length) { sessionStorage.removeItem('tribecode.sgn.accts'); writeAccounts(p); } } catch {}
  // The QR's link: <tribe>/#si=<key>[.<secret>]. Read it before anything else and take it out of the address bar.
  const si = parseSi(location.hash), wantCode = location.hash === '#code';
  if (si) { try { history.replaceState(null, '', location.pathname + location.search); } catch {} window.__tribeSigningIn = true; }
  async function landing() {
    if (!si) return;
    const cover = document.createElement('div'); cover.className = 'sgn-cover'; cover.id = 'sgn-cover';
    cover.innerHTML = `<div class="sgn-card sgn-covercard" role="status"><span class="eyebrow">Sign in</span><h2>Signing you in…</h2><p class="sgn-lead">One moment.</p></div>`;
    document.body.appendChild(cover);
    try {
      const r = await j(location.origin + '/api/signin/link', { method: 'POST', body: { key: si.key } });
      await land(location.origin, r, si.secret);
    } catch (e) {
      window.__tribeSigningIn = false;
      cover.querySelector('h2').textContent = e.status === 410 ? 'This code was already used' : "Couldn't sign you in";
      cover.querySelector('p').textContent = e.status === 410 ? 'Make a new one on your other device, then scan again.' : (e.message || FALLBACK);
      const b = document.createElement('button'); b.className = 'btn'; b.textContent = 'Close'; b.onclick = () => cover.remove(); cover.querySelector('.sgn-card').appendChild(b);
    }
  }
  function after() {
    let a = null; try { a = JSON.parse(sessionStorage.getItem('tribecode.dl.after') || 'null'); sessionStorage.removeItem('tribecode.dl.after'); } catch {}
    if (!a) return;
    setTimeout(() => toast(a.moved ? `Signed in here, with ${a.moved + 1} tribes` : a.skipped ? 'Signed in here. Other tribes: open this on a secure link to move them too.' : 'Signed in here'), 600);
  }

  // ---------- entry points ----------
  document.addEventListener('click', e => {
    const t = e.target.closest && e.target.closest('[data-sgn-code],[data-sgn-open]'); if (!t) return;
    e.preventDefault(); if (window.TribeAccounts && window.TribeAccounts.close) window.TribeAccounts.close();
    if (t.hasAttribute('data-sgn-code')) haveCode(); else openSheet();
  });
  (window.TribePaletteActions = window.TribePaletteActions || []).push(() => [
    C && C.hasToken() ? { kind: 'Action', label: 'Sign in on another device', keys: 'phone qr code scan devices move sign in link computer', run: openSheet }
      : { kind: 'Action', label: 'Have a code?', keys: 'sign in code phone other device', run: haveCode },
  ]);
  const boot = () => {
    if (si) landing();
    else if (wantCode) { try { if (location.hash === '#code') history.replaceState(null, '', location.pathname + location.search); } catch {} setTimeout(haveCode, 300); }
    after();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  window.TribeDevLink = { open: openSheet, close, haveCode, closeCode, landing, pure: { fmtCode, normCode, parseSi, b64u, unb64u, secureBase } };
})();

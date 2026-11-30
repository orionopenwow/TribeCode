// Address book (feat/stablelinks): a tribe can be reached at several addresses (the internet link, Tailscale, the same
// Wi-Fi, this computer), and a quick internet link gets a new address each time the tribe's computer starts.
// While connected, this device keeps { tribeId, name, addresses[], lastGood } for each tribe (the server sends the list in
// its hello and again whenever it changes). When the saved address stops answering, failover() quietly asks the other
// known addresses "are you my tribe?" and tribe.js switches to the first one that proves it.
//   - An https page can't call an http address (mixed content), so those are skipped there.
//   - The proof (GET /api/tribe/proof, server/index.js): the device sends a random n and k (a fingerprint of its key's
//     hash); only the real tribe knows that hash and can answer sha256(hash + ':' + n + ':' + tribeId). The key itself is
//     sent only after the proof matches.
// Pure helpers (also run under node, app/test/addrbook_test.js): norm, allowed, candidates, merge, changing, parseInvite,
// planInvite, sha256, kid, proofFor.
// Live: window.TribeAddr = { learn, failover, use, override, entry, moved, clearMoved, ...pure helpers }
(function (root) {
  'use strict';

  // ---------- pure ----------
  const KINDS = { public: 1, tailscale: 1, wifi: 1, here: 1 };
  function norm(u) {
    try { const x = new URL(String(u || '')); return /^https?:$/.test(x.protocol) && x.hostname ? x.origin : ''; } catch { return ''; }
  }
  const host = u => { try { return new URL(u).hostname; } catch { return ''; } };
  // An https page can only reach https addresses.
  const allowed = (u, pageHttps) => !!norm(u) && (!pageHttps || /^https:/.test(u));
  // best first: a permanent internet link, Tailscale, the same Wi-Fi, a quick internet link (it may be gone), this computer
  const rank = a => (a.kind === 'public' ? (a.changes ? 4 : 1) : a.kind === 'tailscale' ? 2 : a.kind === 'wifi' ? 3 : a.kind === 'here' ? 5 : 3);
  // Where to look next, in order: the last address that worked, then the others by rank. Never `current` (it just failed).
  function candidates(entry, o) {
    o = o || {};
    const out = [], seen = new Set([norm(o.current)]);
    const push = u => { u = norm(u); if (!u || seen.has(u) || !allowed(u, o.pageHttps)) return; seen.add(u); out.push(u); };
    if (entry && entry.lastGood) push(entry.lastGood);
    ((entry && entry.addresses) || []).slice().sort((x, y) => rank(x) - rank(y)).forEach(a => push(a.url));
    (o.extra || []).forEach(push);
    return out;
  }
  // The server's list is the truth; older addresses stay too (a home Wi-Fi address comes back), except old quick links.
  function merge(entry, d) {
    d = d || {};
    const e = entry && entry.tribeId === d.tribeId ? { ...entry } : { tribeId: d.tribeId, name: '', addresses: [], lastGood: '' };
    if (d.name) e.name = String(d.name).slice(0, 60);
    if (Array.isArray(d.addresses)) {
      const fresh = [], seen = new Set();
      for (const a of d.addresses) {
        const u = a && norm(a.url); if (!u || seen.has(u)) continue; seen.add(u);
        fresh.push({ url: u, kind: KINDS[a.kind] ? a.kind : 'wifi', ...(a.changes ? { changes: true } : {}) });
      }
      const keep = (e.addresses || []).filter(a => a && !a.changes && !seen.has(a.url));
      e.addresses = [...fresh, ...keep].slice(0, d.max || 10);
    }
    if (d.good && norm(d.good)) { e.lastGood = norm(d.good); delete e.allDead; }
    e.at = d.now || Date.now();
    return e;
  }
  // Does this address change when the tribe's computer restarts? (a quick internet link)
  function changing(entry, url) {
    const u = norm(url || (entry && entry.lastGood)); if (!u) return false;
    const a = ((entry && entry.addresses) || []).find(x => x.url === u);
    return !!(a && a.changes) || /\.trycloudflare\.com$/i.test(host(u));
  }
  // Invite links: go.html#s=<address>[&s=<address>…][&t=<tribe id>]&c=<code>. Old links have one s and no t.
  function parseInvite(hash) {
    const h = new URLSearchParams(String(hash || '').replace(/^#/, ''));
    const servers = [];
    for (const s of h.getAll('s')) { const u = String(s).replace(/\/+$/, ''); if (/^https?:\/\/[^/\s?#]+$/.test(u) && !servers.includes(u)) servers.push(u); }
    const t = h.get('t') || '', code = h.get('c') || '';
    return { servers: servers.slice(0, 3), tribeId: /^[a-z0-9]{6,40}$/i.test(t) ? t : '', code, valid: servers.length > 0 && /^[A-Za-z0-9]{3,16}$/.test(code) };
  }
  // Which addresses this page can check (in order), and which it can only open blindly (http from an https page).
  function planInvite(servers, pageHttps) {
    return { check: servers.filter(u => allowed(u, pageHttps)), blind: servers.filter(u => !allowed(u, pageHttps)) };
  }

  // SHA-256 of a UTF-8 string, hex. Plain JS: crypto.subtle is missing on http pages (a same-Wi-Fi address).
  const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
  function sha256(str) {
    const bytes = [], s = unescape(encodeURIComponent(String(str)));
    for (let i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i));
    const bits = bytes.length * 8;
    bytes.push(0x80); while (bytes.length % 64 !== 56) bytes.push(0);
    for (let i = 7; i >= 0; i--) bytes.push(i >= 4 ? 0 : (bits >>> (i * 8)) & 0xff);
    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19], W = new Array(64);
    const r = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < bytes.length; o += 64) {
      for (let i = 0; i < 16; i++) W[i] = (bytes[o + i * 4] << 24) | (bytes[o + i * 4 + 1] << 16) | (bytes[o + i * 4 + 2] << 8) | bytes[o + i * 4 + 3];
      for (let i = 16; i < 64; i++) {
        const s0 = r(W[i - 15], 7) ^ r(W[i - 15], 18) ^ (W[i - 15] >>> 3), s1 = r(W[i - 2], 17) ^ r(W[i - 2], 19) ^ (W[i - 2] >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const t1 = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
        const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0; H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    return H.map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
  }
  const kid = token => sha256('kid:' + sha256(token)).slice(0, 16);
  const proofFor = (token, n, tribeId) => sha256(sha256(token) + ':' + n + ':' + tribeId);

  const pure = { norm, allowed, candidates, merge, changing, parseInvite, planInvite, sha256, kid, proofFor };
  if (typeof module !== 'undefined' && module.exports) { module.exports = pure; return; }

  // ---------- live (this device) ----------
  const KEY = 'tribecode.addrbook.v1';
  const load = () => { try { const d = JSON.parse(localStorage.getItem(KEY) || 'null'); return d && typeof d === 'object' && d.tribes ? d : { tribes: {}, override: null }; } catch { return { tribes: {}, override: null }; } };
  const save = d => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch {} };
  // A page served by a tribe talks to its own address unless it switched (tribe.js base()). The desktop app's page is not.
  const servedByTribe = () => /^https?:$/.test(location.protocol) && !/(^|\.)tauri\.localhost$/i.test(location.hostname);
  function override() {
    const o = load().override;
    return o && o.from === location.origin && norm(o.to) ? o : null;
  }
  // The entry for the tribe this device talks to (by id when known, else by an address it has used).
  function entry(tribeId, base) {
    const d = load();
    if (tribeId && d.tribes[tribeId]) return d.tribes[tribeId];
    const b = norm(base); if (!b) return null;
    const o = override(); if (o && d.tribes[o.tribeId]) return d.tribes[o.tribeId];
    return Object.values(d.tribes).find(e => e.lastGood === b || (e.addresses || []).some(a => a.url === b)) || null;
  }
  function learn(tribeId, info) {
    if (!/^[a-z0-9]{6,40}$/i.test(String(tribeId || ''))) return null;
    const d = load();
    d.tribes[tribeId] = merge(d.tribes[tribeId], { tribeId, ...info });
    const ids = Object.keys(d.tribes); if (ids.length > 12) ids.sort((x, y) => (d.tribes[x].at || 0) - (d.tribes[y].at || 0)).slice(0, ids.length - 12).forEach(k => delete d.tribes[k]);
    save(d); return d.tribes[tribeId];
  }
  // Is the address an answer from this tribe? Resolves true only with a matching proof.
  async function probe(u, tribeId, token) {
    const n = Array.from({ length: 4 }, () => Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0')).join('');
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null, t = setTimeout(() => ctl && ctl.abort(), 4500);
    try {
      const r = await fetch(`${u}/api/tribe/proof?n=${n}&k=${kid(token)}`, { cache: 'no-store', ...(ctl ? { signal: ctl.signal } : {}) });
      if (!r.ok) return false;
      const j = await r.json();
      return !!j && j.tribeId === tribeId && j.proof === proofFor(token, n, tribeId);
    } catch { return false; } finally { clearTimeout(t); }
  }
  // Ask every other known address at once; take the first in order that proves it is this tribe.
  async function failover(current, token, tribeId) {
    const e = entry(tribeId, current); if (!e || !token) return null;
    const extra = servedByTribe() && norm(location.origin) !== norm(current) ? [location.origin] : [];   // back home when the page's own address answers again
    const list = candidates(e, { current, pageHttps: location.protocol === 'https:', extra });
    if (!list.length) { markDead(e.tribeId); return null; }
    const results = list.map(u => probe(u, e.tribeId, token));
    for (let i = 0; i < list.length; i++) if (await results[i]) return list[i];
    markDead(e.tribeId); return null;
  }
  function markDead(tribeId) { const d = load(); if (d.tribes[tribeId]) { d.tribes[tribeId].allDead = Date.now(); save(d); } }
  // Switch the saved connection to u (tribe.js reconnects there).
  function use(u, tribeId, S) {
    u = norm(u); if (!u) return;
    if (servedByTribe()) {
      const d = load();
      d.override = u === norm(location.origin) ? null : { from: location.origin, to: u, tribeId, at: Date.now() };
      save(d);
    } else if (S) S.set({ server: { url: u } });
  }
  // Every known address failed and the last good one was a quick internet link: the computer moved, it isn't only off.
  function moved(tribeId, base) {
    const e = entry(tribeId, base);
    return !!(e && e.allDead && changing(e, e.lastGood || base));
  }
  root.TribeAddr = { ...pure, learn, failover, use, override, entry, moved, probe, servedByTribe };
})(typeof window !== 'undefined' ? window : globalThis);

// Sign in on another device (docs/SIGN-IN-ANOTHER-DEVICE.md): a member moves their sign-in to a phone or a second computer
// with a QR code (a one-time link) or an 8-character code. No accounts, no passwords.
//   - The QR's link carries a long one-time key in its #fragment (never sent in a URL path or query, so never in a log).
//     Opening it signs the new device in at once; the first device then shows "Signed in on iPhone · Safari" with Undo.
//   - The code (Crockford base32, shown as K7FM-2QDA) is short, so it needs a yes: typing it makes the FIRST device ask
//     "Sign in on Chrome on Windows?" and only Approve signs the new device in.
//   - Each sign-in is a new device record (server/devices.js) with its own key, so Remove signs out only that device.
// Everything here lives in memory for 10 minutes. Codes, keys and wait tickets are kept only as SHA-256 hashes, compared
// in constant time, and never logged. Wrong codes count against every open code: after 5 wrong tries they are locked.
// A one-time bundle (PUT /api/signin/:id/bundle) holds the first device's other tribes, ENCRYPTED in its browser with a
// secret that only the QR link's #fragment carries; this server can't read it, and it is deleted on its first read.
'use strict';
const crypto = require('node:crypto');

const TTL = 10 * 60_000, MAX_WRONG = 5, MAX_BUNDLE = 24 * 1024, ALPHA = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';   // Crockford base32: no I, L, O, U
const KEY_RE = /^[A-Za-z0-9_-]{32,64}$/;
const FIND_SALT = 'tribecode-find-v1', FIND_ITER = 60_000;

// ---------- pure helpers (app/test/signin_test.js) ----------
function newCode() { const b = crypto.randomBytes(8); let s = ''; for (let i = 0; i < 8; i++) s += ALPHA[b[i] & 31]; return s; }
// What a person typed, as the code: case, spaces and dashes don't matter; O reads as 0 and I or L as 1 (they look alike).
function normCode(v) {
  const s = String(v || '').toUpperCase().replace(/[\s-]+/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return /^[0-9A-HJKMNP-TV-Z]{8}$/.test(s) ? s : '';
}
const showCode = c => c.slice(0, 4) + '-' + c.slice(4);
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const codeHash = c => sha('code:' + c);
// Constant time for equal-length hex strings (every hash here is the same length).
function same(a, b) {
  const x = Buffer.from(String(a || ''), 'utf8'), y = Buffer.from(String(b || ''), 'utf8');
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}
// The LAN question "who holds this code?" carries a slow hash of the code (PBKDF2), never the code or its quick hash.
const findHash = c => new Promise((res, rej) => crypto.pbkdf2(c, FIND_SALT, FIND_ITER, 16, 'sha256', (e, k) => (e ? rej(e) : res(k.toString('hex')))));
// A tribe that answers proves it holds the code: only it (and the asker) know codeHash.
const findProof = (ch, n, tribeId) => sha(ch + ':' + n + ':' + tribeId);

function makeSignin({ devices, publicMember, tribe, addresses, limited, getMembers, now = () => Date.now() }) {
  const sessions = new Map();   // id -> session
  const memberById = mid => getMembers().find(m => m.id === mid) || null;
  const live = s => s && now() < s.expires && !s.done;
  function sweep() { for (const [k, s] of sessions) if (now() > s.expires + 60_000) sessions.delete(k); }
  setInterval(sweep, 60_000).unref();

  // The link the QR opens: the best https address, else the best address friends can reach.
  function bestBase() {
    const list = addresses().filter(a => /^https?:\/\//.test(a.url));
    const pick = list.find(a => /^https:/.test(a.url)) || list.find(a => a.kind === 'public') || list.find(a => a.kind === 'tailscale') || list.find(a => a.kind === 'wifi') || list[0];
    return pick ? pick.url.replace(/\/+$/, '') : '';
  }
  const reachable = () => addresses().filter(a => a.kind !== 'here').map(a => ({ url: a.url, kind: a.kind, ...(a.changes ? { changes: true } : {}) }));

  // A fake request with the new device's user agent, so its device record names its browser and system.
  const asReq = ua => ({ headers: { 'user-agent': ua || '' } });
  // Sign the new device in as the member: a fresh device record and its own key.
  function signIn(s, ua) {
    const m = memberById(s.member); if (!m) return null;
    const { key, device } = devices.create(m, asReq(ua));
    const r = devices.redeem(key, asReq(ua));
    if (!r) return null;
    const phone = /iPhone|iPad|iPod|Android/.test(ua || '');
    return { token: r.token, member: publicMember(m), tribe: { id: tribe.id, name: tribe.name }, addresses: reachable(), device: { id: device.id, label: device.label, browser: device.browser || '', os: device.os || '' }, ...(phone ? { path: `/m/${key}/` } : {}) };
  }
  const named = d => [d.os || d.label, d.browser].filter(Boolean).join(' · ');

  function create(me, th) {
    for (const s of sessions.values()) if (s.member === me.id && !s.done) s.done = 'replaced';   // one open code per person
    const key = crypto.randomBytes(24).toString('base64url'), code = newCode();
    const s = { id: 's-' + crypto.randomBytes(6).toString('base64url'), member: me.id, by: th, linkHash: sha('link:' + key), codeHash: codeHash(code),
      findHash: '', expires: now() + TTL, wrong: 0, locked: false, used: null, ask: null, bundle: null, done: null };
    sessions.set(s.id, s);
    findHash(code).then(h => { s.findHash = h; }).catch(() => {});
    return { s, key, code };
  }
  const status = s => (s.used ? 'used' : s.done === 'replaced' ? 'replaced' : s.locked ? 'locked' : now() >= s.expires ? 'expired' : s.ask && s.ask.state === 'asking' ? 'asking' : 'waiting');
  function view(s) {
    return { id: s.id, status: status(s), expires: new Date(s.expires).toISOString(), left: Math.max(0, Math.round((s.expires - now()) / 1000)),
      ...(s.used ? { used: s.used } : {}), ...(s.ask && s.ask.state === 'asking' ? { ask: { id: s.ask.id, name: s.ask.name } } : {}) };
  }
  function findByLink(key) { const h = sha('link:' + key); let hit = null; for (const s of sessions.values()) if (same(s.linkHash, h)) hit = s; return hit; }
  function findByCode(c) { const h = codeHash(c); let hit = null; for (const s of sessions.values()) if (same(s.codeHash, h)) hit = s; return hit; }
  function findByWait(w) { const h = sha('wait:' + w); let hit = null; for (const s of sessions.values()) if (s.ask && same(s.ask.waitHash, h)) hit = s; return hit; }
  const gone = (res, fail) => fail(res, 410, 'This code was used or ran out. Make a new one on your other device.');

  async function route(req, res, { b, c, m, me, tokenHash, readBody, send, fail }) {
    const agentName = () => { const ag = devices.agentOf(req); return [ag.browser, ag.os].filter(Boolean).join(' on ') || 'a new device'; };
    // ---- the new device (no sign-in yet) ----
    if (b === 'link' && m === 'POST') {   // the QR's one-time link
      if (limited(req, 20, 60_000, 'signin-link')) return fail(res, 429, 'Too many tries. Wait a minute, then scan again.');
      const body = await readBody(req, 4096); const key = typeof body.key === 'string' ? body.key : '';
      const s = KEY_RE.test(key) ? findByLink(key) : null;
      if (!s || !live(s) || s.used || s.locked) return gone(res, fail);
      const ua = String(req.headers['user-agent'] || '').slice(0, 400);
      const out = signIn(s, ua); if (!out) return gone(res, fail);
      s.used = { device: out.device.id, name: named(out.device), at: new Date().toISOString() }; s.done = 'used';
      const bundle = s.bundle; s.bundle = null;   // read once
      return send(res, 200, { ...out, ...(bundle ? { bundle } : {}) });
    }
    if (b === 'code' && m === 'POST') {   // a typed code: the first device must say yes
      if (limited(req, 10, 60_000, 'signin-code')) return fail(res, 429, 'Too many tries. Wait a minute, then type the code again.');
      const body = await readBody(req, 4096); const code = normCode(body.code);
      if (!code) return fail(res, 400, 'A code has 8 letters and numbers, like K7FM-2QDA.');
      const s = findByCode(code);
      if (!s || !live(s)) {
        if (!s) for (const x of sessions.values()) if (live(x) && !x.locked && ++x.wrong >= MAX_WRONG) x.locked = true;   // a guess counts against every open code
        return s ? gone(res, fail) : fail(res, 404, "That code doesn't match. Check it on your other device.");
      }
      if (s.locked) return fail(res, 423, 'Too many wrong tries. Make a new code on your other device.');
      if (s.used || (s.ask && s.ask.state !== 'refused')) return gone(res, fail);
      const wait = crypto.randomBytes(24).toString('base64url');
      s.ask = { id: 'a-' + crypto.randomBytes(4).toString('hex'), waitHash: sha('wait:' + wait), ua: String(req.headers['user-agent'] || '').slice(0, 400), name: agentName(), state: 'asking', result: null };
      return send(res, 202, { wait, tribe: { name: tribe.name } });
    }
    if (b === 'wait' && m === 'POST') {   // the new device asks: did they say yes?
      if (limited(req, 120, 60_000, 'signin-wait')) return fail(res, 429, 'slow down');
      const body = await readBody(req, 4096); const w = typeof body.wait === 'string' && KEY_RE.test(body.wait) ? body.wait : '';
      const s = w ? findByWait(w) : null;
      if (!s) return gone(res, fail);
      const a = s.ask;
      if (a.state === 'refused') { s.ask = null; return send(res, 200, { status: 'refused' }); }
      if (a.state === 'approved' && a.result) { const r = a.result; a.result = null; a.waitHash = ''; return send(res, 200, { status: 'approved', ...r }); }
      if (!live(s)) return gone(res, fail);
      return send(res, 200, { status: 'waiting' });
    }
    // ---- the first device (signed in) ----
    if (!me) return fail(res, 401, 'not a member of this tribe');
    if (me.role === 'agent') return fail(res, 403, 'agents cannot sign in on other devices');
    if (!b && m === 'POST') {
      const { s, key, code } = create(me, tokenHash);
      return send(res, 200, { ...view(s), key, code: showCode(code), base: bestBase(), tribe: { id: tribe.id, name: tribe.name } });
    }
    const s = sessions.get(String(b || ''));
    if (!s || s.member !== me.id) return fail(res, 404, 'That code is gone. Make a new one.');
    if (!c && m === 'GET') return send(res, 200, view(s));
    if (!c && m === 'DELETE') { if (!s.used) s.done = 'cancelled'; s.bundle = null; return send(res, 200, { ok: true }); }
    if (c === 'bundle' && m === 'PUT') {
      const body = await readBody(req, MAX_BUNDLE * 2);
      const data = typeof body.data === 'string' ? body.data : '', iv = typeof body.iv === 'string' ? body.iv : '';
      if (!/^[A-Za-z0-9_-]{16,}$/.test(data) || data.length > MAX_BUNDLE || !/^[A-Za-z0-9_-]{16}$/.test(iv)) return fail(res, 400, 'bundle must be base64url ciphertext');
      if (!live(s) || s.used) return gone(res, fail);
      s.bundle = { data, iv }; return send(res, 200, { ok: true });
    }
    if (c === 'answer' && m === 'POST') {
      const body = await readBody(req, 4096);
      if (!s.ask || s.ask.state !== 'asking' || (body.ask && body.ask !== s.ask.id)) return fail(res, 409, 'Nobody is waiting on that code now.');
      if (!live(s)) { s.ask.state = 'refused'; return gone(res, fail); }
      if (!body.approve) { s.ask.state = 'refused'; s.done = 'refused'; return send(res, 200, { ok: true, status: 'refused' }); }
      const out = signIn(s, s.ask.ua); if (!out) return gone(res, fail);
      s.ask.state = 'approved'; s.ask.result = out; s.used = { device: out.device.id, name: named(out.device), at: new Date().toISOString() }; s.done = 'used';
      s.expires = Math.max(s.expires, now() + 60_000);   // the new device has a minute to pick up its key
      return send(res, 200, { ok: true, status: 'approved', used: s.used });
    }
    return fail(res, 404, 'not found');
  }

  // LAN discovery (server/lanfind.js): does a live code have this slow hash? Answers with a proof only this tribe can make.
  function holds(fh, n) {
    if (!/^[a-f0-9]{32}$/.test(String(fh || '')) || !/^[a-f0-9]{32}$/.test(String(n || ''))) return null;
    let hit = null; for (const s of sessions.values()) if (s.findHash && same(s.findHash, fh)) hit = s;
    if (!hit || !live(hit) || hit.locked || hit.used) return null;
    return { tribeId: tribe.id, name: tribe.name, addresses: reachable().filter(a => /^https?:\/\//.test(a.url)).slice(0, 6), proof: findProof(hit.codeHash, n, tribe.id) };
  }

  const expire = sid => { const s = sessions.get(sid); if (s) s.expires = now() - 1; return !!s; };   // tests only (TRIBE_TEST)
  return { route, holds, expire, _sessions: sessions };
}

module.exports = makeSignin;
Object.assign(module.exports, { newCode, normCode, showCode, codeHash, same, findHash, findProof, ALPHA, TTL, MAX_WRONG });

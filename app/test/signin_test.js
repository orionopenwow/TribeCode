// Sign in on another device (feat/devicelink): the code format, hashes, constant-time compare, the server flow with a fake
// clock (QR link, typed code + approve / Not me, 5 wrong tries lock, expiry, bundle read once), and the Wi-Fi discovery
// messages (server/lanfind.js) including one real UDP round trip on 127.0.0.1.
// Usage: node app/test/signin_test.js
'use strict';
const assert = require('node:assert');
const path = require('node:path');
process.env.TRIBE_TEST = '1';
process.env.TRIBE_FIND_PORT = String(47600 + Number(process.env.TRIBE_PORT_OFFSET || 0));
process.env.TRIBE_FIND_ADDR = '127.0.0.1';
const S = require(path.join(__dirname, '../../server/signin.js'));
const L = require(path.join(__dirname, '../../server/lanfind.js'));
const makeDevices = require(path.join(__dirname, '../../server/devices.js'));
const { id, hash } = require(path.join(__dirname, '../../server/store.js'));

(async () => {
  // ---- code format ----
  for (let i = 0; i < 200; i++) { const c = S.newCode(); assert.match(c, /^[0-9A-HJKMNP-TV-Z]{8}$/); assert.strictEqual(S.normCode(c), c); }
  assert.strictEqual(S.showCode('K7FM2QDA'), 'K7FM-2QDA');
  assert.strictEqual(S.normCode('k7fm-2qda'), 'K7FM2QDA');
  assert.strictEqual(S.normCode(' K7FM 2QDA '), 'K7FM2QDA');
  assert.strictEqual(S.normCode('O1IL-ABCD'), '0111ABCD', 'O reads as 0, I and L as 1');
  assert.strictEqual(S.normCode('K7FM-2QD'), '', 'too short');
  assert.strictEqual(S.normCode('K7FM-2QDU'), '', 'U is not a code letter');
  assert.ok(!S.ALPHA.includes('I') && !S.ALPHA.includes('L') && !S.ALPHA.includes('O') && !S.ALPHA.includes('U'), 'no look-alikes');
  assert.strictEqual(S.ALPHA.length, 32);
  // ---- hashes + constant-time compare ----
  assert.strictEqual(S.codeHash('K7FM2QDA').length, 64);
  assert.notStrictEqual(S.codeHash('K7FM2QDA'), S.codeHash('K7FM2QDB'));
  assert.ok(S.same(S.codeHash('A'), S.codeHash('A')));
  assert.ok(!S.same(S.codeHash('A'), S.codeHash('B')));
  assert.ok(!S.same('abc', 'abcd'), 'different lengths');
  assert.ok(!S.same('', ''), 'empty never matches');
  const fh = await S.findHash('K7FM2QDA'); assert.match(fh, /^[a-f0-9]{32}$/); assert.strictEqual(fh, await S.findHash('K7FM2QDA'));

  // ---- the server flow (fake clock, in-memory store) ----
  let t = 1_000_000; const now = () => t;
  const realNow = Date.now; Date.now = () => t;
  const files = {}; const store = { readJSON: (f, d) => files[f] || d, writeJSON: (f, v) => { files[f] = JSON.parse(JSON.stringify(v)); } };
  const members = [{ id: 'camp', name: 'Camp', color: '#F26B1D', role: 'host' }];
  const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  const devices = makeDevices({ store, id, hash, str, getMembers: () => members, publicMember: m => ({ id: m.id, name: m.name }), tribe: { id: 'tribe123abc', name: 'T' } });
  const tribe = { id: 'tribe123abc', name: 'T' };
  let lim = false;
  const si = S({ devices, publicMember: m => ({ id: m.id, name: m.name }), tribe, addresses: () => [{ url: 'http://192.168.1.5:4747', kind: 'wifi' }, { url: 'http://localhost:4747', kind: 'here' }], limited: () => lim, getMembers: () => members, now });
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
  const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
  async function call(b, c, m, body, { me = null, ua = WIN } = {}) {
    let out = null;
    const send = (res, status, data) => { out = { status, data }; };
    const fail = (res, status, error) => { out = { status, data: { error } }; };
    await si.route({ headers: { 'user-agent': ua } }, {}, { b, c, m, me, tokenHash: 'th', readBody: async () => body || {}, send, fail });
    return out;
  }
  const me = members[0];
  // QR link
  let r = await call(undefined, undefined, 'POST', {}, { me });
  assert.strictEqual(r.status, 200); assert.match(r.data.code, /^[0-9A-Z]{4}-[0-9A-Z]{4}$/); assert.strictEqual(r.data.base, 'http://192.168.1.5:4747');
  const s1 = r.data;
  let q = await call('link', undefined, 'POST', { key: s1.key }, { ua: IPHONE });
  assert.strictEqual(q.status, 200); assert.ok(q.data.token); assert.match(q.data.path, /^\/m\//, 'a phone gets its Home Screen address');
  assert.strictEqual(q.data.tribe.id, 'tribe123abc'); assert.ok(q.data.addresses.every(a => a.kind !== 'here'));
  assert.ok(devices.memberForToken(hash(q.data.token)), 'the new token signs in');
  let v = await call(s1.id, undefined, 'GET', null, { me }); assert.strictEqual(v.data.status, 'used'); assert.strictEqual(v.data.used.name, 'iPhone · Safari');
  assert.strictEqual((await call('link', undefined, 'POST', { key: s1.key })).status, 410, 'single use');
  assert.strictEqual((await call('code', undefined, 'POST', { code: s1.code })).status, 410, 'the code went with it');
  // bundle: read once
  r = await call(undefined, undefined, 'POST', {}, { me });
  assert.strictEqual((await call(r.data.id, 'bundle', 'PUT', { data: 'A'.repeat(40), iv: 'B'.repeat(16) }, { me })).status, 200);
  assert.strictEqual((await call(r.data.id, 'bundle', 'PUT', { data: 'not base64!', iv: 'B'.repeat(16) }, { me })).status, 400);
  q = await call('link', undefined, 'POST', { key: r.data.key }); assert.deepStrictEqual(q.data.bundle, { data: 'A'.repeat(40), iv: 'B'.repeat(16) });
  assert.strictEqual(si._sessions.get(r.data.id).bundle, null, 'deleted on first read');
  // typed code + approve
  r = await call(undefined, undefined, 'POST', {}, { me }); const s2 = r.data;
  assert.strictEqual(si._sessions.get(s1.id).done, 'used');
  let c1 = await call('code', undefined, 'POST', { code: s2.code.toLowerCase() }); assert.strictEqual(c1.status, 202);
  v = await call(s2.id, undefined, 'GET', null, { me }); assert.strictEqual(v.data.status, 'asking'); assert.strictEqual(v.data.ask.name, 'Chrome on Windows');
  assert.strictEqual((await call('wait', undefined, 'POST', { wait: c1.data.wait })).data.status, 'waiting');
  assert.strictEqual((await call('code', undefined, 'POST', { code: s2.code })).status, 410, 'one ask at a time');
  const ans = await call(s2.id, 'answer', 'POST', { approve: true, ask: v.data.ask.id }, { me }); assert.strictEqual(ans.data.status, 'approved');
  let w = await call('wait', undefined, 'POST', { wait: c1.data.wait }); assert.strictEqual(w.data.status, 'approved'); assert.ok(w.data.token); assert.ok(!w.data.path, 'a computer gets no /m/ address');
  assert.strictEqual((await call('wait', undefined, 'POST', { wait: c1.data.wait })).status, 410, 'the key is handed over once');
  // Not me
  r = await call(undefined, undefined, 'POST', {}, { me }); const s3 = r.data;
  c1 = await call('code', undefined, 'POST', { code: s3.code });
  v = await call(s3.id, undefined, 'GET', null, { me });
  await call(s3.id, 'answer', 'POST', { approve: false, ask: v.data.ask.id }, { me });
  assert.strictEqual((await call('wait', undefined, 'POST', { wait: c1.data.wait })).data.status, 'refused');
  // 5 wrong tries lock
  r = await call(undefined, undefined, 'POST', {}, { me }); const s4 = r.data;
  const wrong = S.normCode(s4.code) === 'ZZZZZZZZ' ? 'YYYYYYYY' : 'ZZZZZZZZ';
  for (let i = 0; i < 5; i++) assert.strictEqual((await call('code', undefined, 'POST', { code: wrong })).status, 404);
  assert.strictEqual((await call('code', undefined, 'POST', { code: s4.code })).status, 423, 'locked');
  assert.strictEqual((await call(s4.id, undefined, 'GET', null, { me })).data.status, 'locked');
  assert.strictEqual((await call('link', undefined, 'POST', { key: s4.key })).status, 410, 'the QR goes off with it');
  assert.strictEqual((await call('code', undefined, 'POST', { code: 'nope' })).status, 400);
  // expiry
  r = await call(undefined, undefined, 'POST', {}, { me }); const s5 = r.data;
  t += S.TTL + 1000;
  assert.strictEqual((await call('code', undefined, 'POST', { code: s5.code })).status, 410);
  assert.strictEqual((await call('link', undefined, 'POST', { key: s5.key })).status, 410);
  assert.strictEqual((await call(s5.id, undefined, 'GET', null, { me })).data.status, 'expired');
  // agents and strangers
  assert.strictEqual((await call(undefined, undefined, 'POST', {}, { me: null })).status, 401);
  assert.strictEqual((await call(undefined, undefined, 'POST', {}, { me: { id: 'x', role: 'agent' } })).status, 403);
  // rate limit
  lim = true; assert.strictEqual((await call('code', undefined, 'POST', { code: 'K7FM2QDA' })).status, 429); lim = false;
  // one-time device keys for "Moves all your tribes": unused ones turn off after 15 minutes; used once, named after the user
  const once = devices.create(me, { headers: { 'user-agent': WIN } }, 'Another device', 0, { once: true });
  const red = devices.redeem(once.key, { headers: { 'user-agent': IPHONE } }); assert.ok(red); assert.strictEqual(red.device.label, 'iPhone');
  assert.strictEqual(devices.redeem(once.key, { headers: {} }), null, 'single use');
  const stale = devices.create(me, { headers: {} }, 'x', 0, { once: true }); t += 16 * 60_000;
  assert.strictEqual(devices.redeem(stale.key, { headers: {} }), null, 'unused one-time key turned off');
  assert.ok(devices.memberForToken(hash(red.token)), 'a used one-time key keeps working');

  // ---- Wi-Fi discovery messages ----
  Date.now = realNow; t = realNow();
  r = await call(undefined, undefined, 'POST', {}, { me }); const s6 = r.data; const code6 = S.normCode(s6.code);
  for (let i = 0; i < 50 && !si._sessions.get(s6.id).findHash; i++) await new Promise(res => setTimeout(res, 20));
  const h6 = await S.findHash(code6), n = 'ab'.repeat(16);
  assert.strictEqual(L.parse(Buffer.from('{bad')), null); assert.strictEqual(L.parse(Buffer.alloc(5000, 32)), null);
  const ask = L.parse(L.askMsg(h6, n)); assert.strictEqual(ask.t, 'tribecode-find'); assert.ok(!JSON.stringify(ask).includes(code6), 'the code never goes on the network');
  assert.strictEqual(L.answer(ask, '8.8.8.8', si.holds), null, 'public senders get no answer');
  assert.strictEqual(L.answer(ask, '127.0.0.1', si.holds), null, 'loopback only in tests');
  const out = L.answer(ask, '192.168.1.20', si.holds); assert.ok(out && out.proof); assert.strictEqual(out.tribeId, 'tribe123abc');
  assert.ok(L.verify(out, code6, n), 'proof checks out with the code');
  assert.strictEqual(L.verify(out, 'ZZZZZZZZ', n), null, 'a wrong code fails the proof');
  assert.strictEqual(L.verify({ ...out, proof: 'f'.repeat(64) }, code6, n), null, 'a forged answer fails');
  assert.strictEqual(L.verify(out, code6, 'cd'.repeat(16)), null, 'another nonce fails');
  assert.strictEqual(L.answer(L.parse(L.askMsg('0'.repeat(32), n)), '10.0.0.2', si.holds), null, 'unknown code: silence');
  assert.ok(L.isPrivate('10.1.2.3') && L.isPrivate('172.20.0.1') && L.isPrivate('192.168.0.9') && !L.isPrivate('172.32.0.1') && !L.isPrivate('100.64.0.1'));
  // a real round trip on 127.0.0.1 (TRIBE_TEST lets loopback answer)
  const lis = L.listen({ holds: si.holds, cloud: false });
  await new Promise(res => setTimeout(res, 200));
  const found = await L.find(code6, { wait: 800 });
  assert.strictEqual(found.length, 1, JSON.stringify(found)); assert.strictEqual(found[0].tribeId, 'tribe123abc'); assert.strictEqual(found[0].addresses[0].url, 'http://192.168.1.5:4747');
  assert.deepStrictEqual(await L.find('ZZZZZZZZ', { wait: 400 }), [], 'nobody holds that code');
  lis.close();
  const off = L.listen({ holds: si.holds, cloud: true }); off.close();
  console.log('ok signin_test');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

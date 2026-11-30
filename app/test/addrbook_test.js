// feat/stablelinks: the address book's pure logic (app/ui/addrbook.js) and the "moved to a new address" words
// (app/ui/tribestatus.js). Usage: node app/test/addrbook_test.js
const assert = require('assert');
const crypto = require('crypto');
const A = require('../ui/addrbook.js');
const { describe } = require('../ui/tribestatus.js');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
let n = 0; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };

// sha256 matches node's (the proof depends on it)
for (const s of ['', 'abc', 'héllo ✓', 'x'.repeat(130)]) eq(A.sha256(s), sha(s));
// the proof: the same formula the server uses (server/index.js /api/tribe/proof)
const tok = 'k3y-abc', th = sha(tok);
eq(A.kid(tok), sha('kid:' + th).slice(0, 16));
eq(A.proofFor(tok, '00ff', 'tribe123'), sha(th + ':00ff:tribe123'));

// norm / allowed (mixed content: an https page can't call http)
eq(A.norm('https://a.example.com/x/y?z'), 'https://a.example.com');
eq(A.norm('ftp://x'), ''); eq(A.norm('nope'), '');
eq(A.allowed('http://192.168.1.4:4747', true), false);
eq(A.allowed('https://camp.tail1.ts.net', true), true);
eq(A.allowed('http://192.168.1.4:4747', false), true);

// merge: the server's list wins, an old Wi-Fi address stays, an old quick link goes
let e = A.merge(null, { tribeId: 'tribe123', name: 'Camp', addresses: [{ url: 'https://old-fox.trycloudflare.com', kind: 'public', changes: true }, { url: 'http://192.168.1.4:4747', kind: 'wifi' }], good: 'https://old-fox.trycloudflare.com/', now: 1 });
eq(e.lastGood, 'https://old-fox.trycloudflare.com');
eq(A.changing(e), true, 'a quick link changes on restart');
e = A.merge(e, { tribeId: 'tribe123', addresses: [{ url: 'https://new-owl.trycloudflare.com', kind: 'public', changes: true }, { url: 'http://100.101.2.3:4747', kind: 'tailscale' }] });
eq(e.addresses.map(a => a.url), ['https://new-owl.trycloudflare.com', 'http://100.101.2.3:4747', 'http://192.168.1.4:4747']);
eq(A.merge(e, { tribeId: 'other', addresses: [] }).tribeId, 'other', 'another tribe starts its own entry');

// candidates: last good first, then permanent link, Tailscale, Wi-Fi, quick link, this computer; never the one that failed
const book = { tribeId: 't', lastGood: 'http://192.168.1.4:4747', addresses: [
  { url: 'http://localhost:4747', kind: 'here' }, { url: 'https://q.trycloudflare.com', kind: 'public', changes: true },
  { url: 'http://192.168.1.4:4747', kind: 'wifi' }, { url: 'http://100.101.2.3:4747', kind: 'tailscale' }, { url: 'https://camp.tail1.ts.net', kind: 'public' }] };
eq(A.candidates(book, { current: 'https://q.trycloudflare.com' }), ['http://192.168.1.4:4747', 'https://camp.tail1.ts.net', 'http://100.101.2.3:4747', 'http://localhost:4747']);
eq(A.candidates(book, { current: 'https://q.trycloudflare.com', pageHttps: true }), ['https://camp.tail1.ts.net'], 'an https page tries only https');
eq(A.changing(book), false);

// invite links: new (several s, t) and old (one s, no t)
let inv = A.parseInvite('#s=https%3A%2F%2Fa.trycloudflare.com&s=http%3A%2F%2F192.168.1.4%3A4747&t=abc123def&c=XYZ12345');
eq(inv.servers, ['https://a.trycloudflare.com', 'http://192.168.1.4:4747']); eq(inv.tribeId, 'abc123def'); eq(inv.valid, true);
eq(A.planInvite(inv.servers, true), { check: ['https://a.trycloudflare.com'], blind: ['http://192.168.1.4:4747'] });
inv = A.parseInvite('#s=https%3A%2F%2Fa.example.com&c=XYZ12345'); eq(inv.servers, ['https://a.example.com']); eq(inv.tribeId, ''); eq(inv.valid, true);
eq(A.parseInvite('#s=javascript:alert(1)&c=XYZ').valid, false);
eq(A.parseInvite('#s=https%3A%2F%2Fa.com&s=https%3A%2F%2Fb.com&s=https%3A%2F%2Fc.com&s=https%3A%2F%2Fd.com&c=abc').servers.length, 3);

// the words: moved only when we know (input.moved), otherwise off or asleep
const off = { hasToken: true, status: 'offline', role: 'builder', hostName: 'Camp Wilkins' };
eq(describe({ ...off, moved: true }).who, "Camp's computer moved to a new address");
assert(/Ask Camp for a new link or wait — it reconnects by itself when Camp opens TribeCode\./.test(describe({ ...off, moved: true }).sub)); n++;
eq(describe(off).who, "Camp's computer is off or asleep");
eq(describe({ ...off, moved: true, role: 'host', hostName: '' }).moved, undefined, 'the tribe’s own computer never says moved');
console.log(`addrbook_test: OK (${n} checks)`);

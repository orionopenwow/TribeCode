// Find a tribe on this Wi-Fi from a typed sign-in code (docs/SIGN-IN-ANOTHER-DEVICE.md). The desktop app on a new
// computer may know no address of the tribe yet; its own server asks the home network once:
//   ask    {t:'tribecode-find', v:1, h, n}   h = PBKDF2 of the code (slow, so a listener can't try every code), n = nonce
//   answer {t:'tribecode-here', v:1, n, tribeId, name, addresses, proof}   proof = sha256(sha256('code:'+code)+':'+n+':'+tribeId)
// Only a tribe that holds that code answers, and the asker keeps only answers whose proof matches (it knows the code, so it
// can check; someone who merely heard the question can't make one). The code itself never goes on the network.
// A tribe listens only on a home network (a private IPv4 address), never in the cloud, answers only private senders, and
// answers at most 30 times a minute. TRIBE_NO_FIND=1 turns it off. Tests: TRIBE_FIND_PORT, TRIBE_FIND_ADDR (127.0.0.1).
'use strict';
const dgram = require('node:dgram');
const crypto = require('node:crypto');
const os = require('node:os');
const S = require('./signin');

const PORT = Number(process.env.TRIBE_FIND_PORT) || 47474;
const MAX_MSG = 2048;

const isPrivate = ip => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(String(ip || '').replace(/^::ffff:/, ''));
const isLoop = ip => /^(127\.|::1$|::ffff:127\.)/.test(String(ip || ''));
const homeNetwork = () => Object.values(os.networkInterfaces()).flat().some(a => a && a.family === 'IPv4' && !a.internal && isPrivate(a.address));

// ---------- pure ----------
function parse(buf) {
  if (!buf || buf.length > MAX_MSG) return null;
  try { const j = JSON.parse(buf.toString('utf8')); return j && typeof j === 'object' && j.v === 1 ? j : null; } catch { return null; }
}
const askMsg = (h, n) => Buffer.from(JSON.stringify({ t: 'tribecode-find', v: 1, h, n }));
// The answer to an ask, or null (not ours, malformed, or a sender we don't answer).
function answer(msg, from, holds, { allowLoop = false } = {}) {
  if (!msg || msg.t !== 'tribecode-find' || !(isPrivate(from) || (allowLoop && isLoop(from)))) return null;
  const hit = holds(msg.h, msg.n);
  return hit ? { t: 'tribecode-here', v: 1, n: msg.n, ...hit } : null;
}
// Keep an answer only when its proof shows it holds this code.
function verify(msg, code, n) {
  if (!msg || msg.t !== 'tribecode-here' || msg.n !== n || !/^[a-z0-9]{6,40}$/i.test(String(msg.tribeId || ''))) return null;
  if (!S.same(msg.proof, S.findProof(S.codeHash(code), n, msg.tribeId))) return null;
  const addresses = (Array.isArray(msg.addresses) ? msg.addresses : []).filter(a => a && /^https?:\/\/[^/\s]+$/.test(String(a.url || '').replace(/\/+$/, ''))).slice(0, 6)
    .map(a => ({ url: String(a.url).replace(/\/+$/, ''), kind: String(a.kind || 'wifi').slice(0, 12) }));
  return addresses.length ? { tribeId: msg.tribeId, name: String(msg.name || '').slice(0, 60), addresses } : null;
}

// ---------- live ----------
function listen({ holds, cloud, log = () => {} }) {
  const test = process.env.TRIBE_TEST === '1';
  if (process.env.TRIBE_NO_FIND === '1' || cloud || !(homeNetwork() || (test && process.env.TRIBE_FIND_PORT))) return { close() {} };
  const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  let n = 0, t0 = Date.now();
  sock.on('error', () => { try { sock.close(); } catch {} });
  sock.on('message', (buf, rinfo) => {
    if (Date.now() - t0 > 60_000) { t0 = Date.now(); n = 0; }
    if (n >= 30) return;
    const out = answer(parse(buf), rinfo.address, holds, { allowLoop: test });
    if (!out) return;
    n++; sock.send(Buffer.from(JSON.stringify(out)), rinfo.port, rinfo.address, () => {});
  });
  try { sock.bind(PORT, () => { try { sock.setBroadcast(true); } catch {} }); } catch { return { close() {} }; }
  sock.unref();
  return { close() { try { sock.close(); } catch {} } };
}

// Ask the home network who holds this code. Resolves [{ tribeId, name, addresses }] after `wait` ms.
async function find(code, { wait = 1500 } = {}) {
  code = S.normCode(code); if (!code) return [];
  const h = await S.findHash(code), n = crypto.randomBytes(16).toString('hex');
  const target = process.env.TRIBE_FIND_ADDR || '255.255.255.255';
  return new Promise(resolve => {
    const found = new Map(), sock = dgram.createSocket('udp4');
    const done = () => { try { sock.close(); } catch {} resolve([...found.values()]); };
    sock.on('error', done);
    sock.on('message', buf => { const v = verify(parse(buf), code, n); if (v && !found.has(v.tribeId)) found.set(v.tribeId, v); });
    sock.bind(0, () => {
      try { sock.setBroadcast(true); } catch {}
      sock.send(askMsg(h, n), PORT, target, () => {});
      setTimeout(done, wait);
    });
  });
}

module.exports = { listen, find, parse, askMsg, answer, verify, isPrivate, PORT };

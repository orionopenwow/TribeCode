// tribecode-mcp.js (feat/agentyoke): a tiny stdio <-> HTTP bridge so ANY MCP app that only starts a program can join a
// tribe. Zero dependencies: one file, plain Node 18+. Served at /api/agents/bridge.js and /api/agents/tribecode-mcp.js.
//
//   node tribecode-mcp.js [address]
//     The key comes from the TRIBECODE_KEY (or TRIBE_TOKEN) environment variable, or from a local file
//     (TRIBECODE_FILE, default ~/.tribecode/tribe.json: { "key": "…" }). Never from the command line or a URL: a key
//     there would show in process lists and logs, so the bridge refuses it.
//     The address (optional) is the tribe's address or its /mcp link. TRIBECODE_URL works too.
//   Reconnecting: after it reaches the tribe it remembers every address the tribe answers at (the internet link,
//   Tailscale, the same Wi-Fi, this computer) in the same file. When the address stops answering it asks the others
//   "are you my tribe?" (GET /api/tribe/proof, the address book's proof from app/ui/addrbook.js, which is inlined
//   below) and only then sends the key there.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

function bridgeMain() {
  const AB = module.exports;   // the address book's pure helpers (app/ui/addrbook.js, inlined above)
  const fsx = require('node:fs'), px = require('node:path'), os = require('node:os');
  const say = m => process.stderr.write(`[tribecode-mcp] ${key ? String(m).split(key).join('<key>') : m}\n`);
  const FILE = process.env.TRIBECODE_FILE || px.join(os.homedir(), '.tribecode', 'tribe.json');
  let saved = {}; try { saved = JSON.parse(fsx.readFileSync(FILE, 'utf8')) || {}; } catch {}
  var key = String(process.env.TRIBECODE_KEY || process.env.TRIBE_TOKEN || saved.key || '').trim();
  const looksUrl = v => /^https?:\/\//i.test(String(v || ''));
  const args = process.argv.slice(2);
  for (const a of args) if (!looksUrl(a)) { say('Only an address goes on the command line. Put the key in TRIBECODE_KEY or in ' + FILE + '.'); process.exit(2); }
  let start = args[0] || process.env.TRIBECODE_URL || '';
  if (/[?&](token|key)=/i.test(start)) { say('Keys never go in an address. Put the key in TRIBECODE_KEY or in ' + FILE + '.'); process.exit(2); }
  const origin = u => AB.norm(String(u || '').replace(/\/mcp\/?$/, ''));
  let entry = { tribeId: saved.tribeId || '', name: saved.name || '', addresses: Array.isArray(saved.addresses) ? saved.addresses : [], lastGood: saved.lastGood || '' };
  let base = origin(start) || entry.lastGood || (AB.candidates(entry, {})[0] || '');
  if (!base) { say('usage: node tribecode-mcp.js <your tribe address>   (the key in TRIBECODE_KEY or ' + FILE + ')'); process.exit(2); }
  if (!key) say('No key found: set TRIBECODE_KEY or put { "key": "…" } in ' + FILE + '. Continuing without one.');
  function remember() {   // addresses only; a key is written only if it was in the file already
    try { const out = { ...saved, tribeId: entry.tribeId, name: entry.name, addresses: entry.addresses, lastGood: entry.lastGood }; fsx.mkdirSync(px.dirname(FILE), { recursive: true }); fsx.writeFileSync(FILE, JSON.stringify(out, null, 2), { mode: 0o600 }); saved = out; } catch (e) { say('could not save addresses: ' + e.message); }
  }
  let learned = false;
  async function learn() {
    if (learned) return; learned = true;
    try {
      const r = await fetch(base + '/api/health', { headers: key ? { Authorization: 'Bearer ' + key } : {} });
      const j = await r.json();
      if (entry.tribeId && j.tribeId && j.tribeId !== entry.tribeId) { say('That address is a different tribe.'); return; }
      entry = AB.merge(entry, { tribeId: j.tribeId || entry.tribeId, name: j.tribe || '', addresses: j.addresses || [], good: base });
      remember();
    } catch {}
  }
  async function probe(u) {
    if (!entry.tribeId || !key) return false;
    const n = require('node:crypto').randomBytes(16).toString('hex');
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 4500);
    try { const r = await fetch(`${u}/api/tribe/proof?n=${n}&k=${AB.kid(key)}`, { signal: ctl.signal }); if (!r.ok) return false; const j = await r.json(); return j.tribeId === entry.tribeId && j.proof === AB.proofFor(key, n, entry.tribeId); }
    catch { return false; } finally { clearTimeout(t); }
  }
  async function failover() {
    for (const u of AB.candidates(entry, { current: base })) if (await probe(u)) { say('reconnected at ' + u); base = u; entry = AB.merge(entry, { tribeId: entry.tribeId, good: u }); remember(); return true; }
    return false;
  }
  let session = null, pending = 0, ended = false, buf = '';
  const quit = () => process.stdout.write('', () => process.exit(0));
  const out = obj => process.stdout.write(JSON.stringify(obj) + '\n');
  const errorFor = (msg, code, message) => (Array.isArray(msg) ? msg : [msg]).filter(x => x && x.id !== undefined && x.id !== null).forEach(x => out({ jsonrpc: '2.0', id: x.id, error: { code, message } }));
  async function post(msg) {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
    if (key) headers.Authorization = 'Bearer ' + key;
    if (session) headers['Mcp-Session-Id'] = session;
    return fetch(base + '/mcp', { method: 'POST', headers, body: JSON.stringify(msg) });
  }
  async function forward(line) {
    let msg; try { msg = JSON.parse(line); } catch { return out({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
    pending++;
    try {
      let res;
      try { res = await post(msg); } catch (e) { if (await failover()) res = await post(msg); else throw e; }
      const sid = res.headers.get('mcp-session-id'); if (sid) session = sid;
      await learn();   // once: remember the tribe's other addresses (before a short session ends)
      if (res.status === 202 || res.status === 204) return;
      const text = await res.text();
      if (!res.ok) { let d = ''; try { d = (JSON.parse(text).error || {}).message || ''; } catch {} return errorFor(msg, -32001, `TribeCode answered ${res.status}${d ? ': ' + d : ''}`); }
      if (/^\s*(event|data):/m.test(text) && !/^\s*[[{]/.test(text)) { for (const l of text.split('\n')) if (l.startsWith('data:')) { const d = l.slice(5).trim(); if (d) process.stdout.write(d + '\n'); } return; }
      if (text.trim()) process.stdout.write(JSON.stringify(JSON.parse(text)) + '\n');
    } catch (e) { say('could not reach the tribe: ' + e.message); errorFor(msg, -32002, 'Could not reach your tribe. Is its computer on?'); }
    finally { pending--; if (ended && !pending) quit(); }
  }
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) forward(l); } });
  process.stdin.on('end', () => { ended = true; if (buf.trim()) forward(buf.trim()); buf = ''; if (!pending) quit(); });
}

let cached = null;
function source() {
  if (cached) return cached;
  const ab = fs.readFileSync(path.join(__dirname, '..', 'app', 'ui', 'addrbook.js'), 'utf8');
  cached = `#!/usr/bin/env node\n// tribecode-mcp.js: connect any stdio MCP app to your TribeCode tribe. Zero dependencies (Node 18+).\n//   node tribecode-mcp.js <your tribe address>\n// The key: the TRIBECODE_KEY environment variable, or { "key": "…" } in ~/.tribecode/tribe.json (TRIBECODE_FILE).\n// Never on the command line or in an address. It remembers the tribe's other addresses and reconnects by itself.\n'use strict';\n// ---- the address book (app/ui/addrbook.js) ----\n${ab}\n// ---- the bridge ----\n(${bridgeMain.toString()})();\n`;
  return cached;
}
// The stdio config any MCP app takes: the key in env, the address as the one argument. Nothing secret in args.
function stdioConfig(url, key, name = 'tribecode') {
  const addr = String(url || '');   // the /mcp link or the bare address: the bridge takes either
  return { mcpServers: { [name]: { command: 'node', args: ['tribecode-mcp.js', addr], env: { TRIBECODE_KEY: key || '<key>' } } } };
}
module.exports = { source, stdioConfig, bridgeMain };

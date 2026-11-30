// Unit tests for feat/agentyoke (server/agentyoke.js, server/mcpbridge.js): tool permission gating, the learning pack,
// "new since you last looked", picture checks, and the stdio bridge never taking a key from argv or a URL.
// Usage: node app/test/agentyoke_test.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const ROOT = path.resolve(__dirname, '..', '..');
const Y = require(path.join(ROOT, 'server', 'agentyoke.js'));
const B = require(path.join(ROOT, 'server', 'mcpbridge.js'));
const IA = require(path.join(ROOT, 'server', 'inviteagent.js'));
const { Store } = require(path.join(ROOT, 'server', 'store.js'));
let n = 0; const t = (name, fn) => { fn(); n++; };

// ---------- permission gating: every new tool belongs to a scope, and the private ones are always on ----------
t('scopes', () => {
  const sc = IA.scopeOfTool || null;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yk-')), store = new Store(tmp);
  const members = [{ id: 'o', name: 'Owner', role: 'builder' }, { id: 'a', name: "Owner's Claude", role: 'agent', owner: 'o', invited: true, agentKind: 'claude', scopes: ['chat'], tokenHash: 'x', firstSeen: 'y' }];
  const ia = IA({ P: { current: () => 'p', defaultId: () => 'p', channelOf: () => 'general' }, getMembers: () => members, saveMembers() {}, pushPresence() {}, perms: { actingRole: () => 'builder', roleIn: () => 'builder', audit() {} }, hash: x => x, id: () => 'id', slug: x => x, str: x => x,
    endpoints: () => ({ url: 'http://x/mcp', urls: {} }), agentsHub: { setupFor: () => ({ steps: [], blocks: [] }), desktopConfig: () => ({ server: { command: 'node', args: [] }, files: {} }) }, postChat() {}, sendTo() {}, agentSeen: new Map(), idleMs: 1000, publicMember: x => x, docs: {}, store, chans: { listFor: () => [] }, nameOf: x => x });
  const ag = members[1];
  for (const name of ['my_inbox', 'wait_for_owner', 'reply_owner', 'learn_tribecode', 'my_profile_photo_set', 'requests_list', 'agent_profile_set']) {
    assert.equal(ia.scopeOfTool(name), 'general', name); assert.equal(ia.gateTool(ag, name, {}), null, `${name} stays on for "Just answer me"`); assert.ok(ia.listable(ag, name), name);
  }
  assert.equal(ia.scopeOfTool('submit_for_ok'), 'files'); assert.equal(ia.scopeOfTool('suggest_change'), 'tasks'); assert.equal(ia.scopeOfTool('calendar_add'), 'tasks'); assert.equal(ia.scopeOfTool('request_pick_up'), 'tasks');
  assert.match(ia.gateTool(ag, 'submit_for_ok', {}), /turned off Files/, 'a chat-only helper cannot submit code');
  assert.match(ia.gateTool(ag, 'calendar_add', {}), /turned off Tasks/);
  assert.equal(ia.listable(ag, 'submit_for_ok'), false, 'hidden from tools/list too');
  ag.scopes = ['chat', 'files', 'tasks']; assert.equal(ia.gateTool(ag, 'submit_for_ok', {}), null); assert.equal(ia.gateTool(ag, 'calendar_add', {}), null);
  ag.paused = true; assert.match(ia.gateTool(ag, 'my_inbox', {}), /Paused/, 'Pause stops even the private thread'); ag.paused = false;
  // the yoke's HTTP calls go through the app's own API as the agent, so the owner's role caps them (tribe_api's gate)
  assert.equal(ia.gatePath(ag, 'GET', 'yoke', true), null);
  assert.match(ia.gatePath(ag, 'POST', 'invite-agent', true) || '', /Not available/, 'never invites');
  void sc;
});

// ---------- "new in TribeCode since you last looked" ----------
t('changesSince', () => {
  const md = '# Changelog\n\n## v0.51.0\n- **Your AI**: a private thread with your AI. More words here.\n- **Phones**: unchanged from v0.50.0.\n\n## v0.50.1\n- **Fix**: a small thing got fixed properly.\n\n## v0.50.0\n- **Old**: should not show.\n';
  const l = Y.changesSince(md, '0.50.0', '0.51.0');
  assert.deepEqual(l, ['v0.51.0: Your AI: a private thread with your AI.', 'v0.50.1: Fix: a small thing got fixed properly.'], JSON.stringify(l));
  assert.deepEqual(Y.changesSince(md, '0.51.0', '0.51.0'), [], 'nothing new');
  assert.deepEqual(Y.changesSince(md, '', '0.51.0'), [], 'first look: no list');
  assert.equal(Y.changesSince(md, '0.50.0', '0.50.1').length, 1, 'only up to this version');
  assert.ok(Y.vcmp('0.10.0', '0.9.9') > 0 && Y.vcmp('v1.0.0', '1.0.0') === 0);
  const real = Y.changesSince(fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8'), '0.49.0', '0.50.0');
  assert.ok(real.length >= 3 && real.every(x => x.length < 170 && !/\*\*/.test(x)), real);
});

// ---------- the learning pack ----------
t('learn pack', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yk-')), base = new Store(tmp);
  const members = [{ id: 'o', name: 'Maya', role: 'builder' }, { id: 'a', name: "Maya's Claude", role: 'agent', owner: 'o' }];
  const md = path.join(tmp, 'CHANGELOG.md'); fs.writeFileSync(md, '## v0.51.0\n- **Your AI**: a private thread.\n\n## v0.50.0\n- **Old**: x.\n');
  let ver = '0.50.0';
  const mk = () => Y({ base, P: { current: () => 'p', defaultId: () => 'p', get: () => ({ name: 'Game' }) }, getMembers: () => members, nameOf: id => (members.find(m => m.id === id) || {}).name, VERSION: ver, changelog: md,
    readVision: () => '# Vision\nA cosy farming game for two.', toolNames: () => ['tribe_overview', 'learn_tribecode', 'my_inbox', 'wait_for_owner', 'reply_owner', 'submit_for_ok', 'requests_list', 'calendar_add', 'suggest_change'] });
  let y = mk(); const ag = members[1];
  for (const topic of Y.TOPICS) { const l = y.lesson(topic, ag); assert.ok(l && l.includes(`TribeCode ${ver}`), topic); }
  assert.match(y.lesson('principles', ag), /works with no AI/i); assert.match(y.lesson('principles', ag), /cosy farming game/, 'reads the tribe\'s vision');
  assert.match(y.lesson('etiquette', ag), /Ask before big changes/); assert.match(y.lesson('etiquette', ag), /Never act for other people/);
  assert.match(y.lesson('requests', ag), /submit_for_ok/); assert.match(y.lesson('owner', ag), /wait_for_owner/); assert.match(y.lesson('start', ag), /You work for Maya/);
  assert.match(y.lesson('tools', ag), /## Calendar and meetings\ncalendar_add/);
  assert.equal(y.resources.list().length, Y.TOPICS.length); assert.match(y.resources.read('tribecode://learn/etiquette', ag), /Etiquette/); assert.equal(y.resources.read('tribecode://learn/nope', ag), null);
  const p = y.prompts.get('get_to_know_tribe', {}, ag); assert.match(p.messages[0].content.text, /tribe_overview[\s\S]*learn_tribecode[\s\S]*agent_profile_set[\s\S]*reply_owner/);
  // version stamp: the first look says "learn", a later version lists what changed, once
  assert.ok(y.overview(ag).learn && !y.overview(ag).learn, 'first look, then remembered');
  ver = '0.51.0'; y = mk();
  const o = y.overview(ag); assert.match(o.newInTribeCode, /New in TribeCode since you last looked \(v0\.50\.0 → v0\.51\.0\): v0\.51\.0: Your AI: a private thread\./, JSON.stringify(o));
  assert.equal(y.overview(ag).newInTribeCode, undefined, 'said once');
  // the private thread: my_inbox returns only the owner's unread messages, and moves on
  y.add(ag, { by: 'owner', text: 'Hi Pixel' }); y.add(ag, { by: 'ai', text: 'Hi' }); y.add(ag, { by: 'act', text: 'did a thing' });
  const r = y.inbox(ag); assert.deepEqual(r.messages.map(x => x.text), ['Hi Pixel']); assert.equal(y.inbox(ag).messages.length, 0);
  assert.ok(fs.existsSync(path.join(tmp, '.tribe', 'private', 'yoke')), 'the thread lives in .tribe/private');
});

// ---------- backups and copies leave .tribe/private out ----------
t('private stays private', () => {
  const bsrc = fs.readFileSync(path.join(ROOT, 'server', 'backup.js'), 'utf8'), csrc = fs.readFileSync(path.join(ROOT, 'server', 'cloudsave.js'), 'utf8');
  assert.match(bsrc, /\.tribe\/private\//); assert.match(csrc, /private\\\/\.\*/);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yk-')); fs.mkdirSync(path.join(tmp, '.tribe', 'private', 'yoke'), { recursive: true }); fs.writeFileSync(path.join(tmp, '.tribe', 'private', 'yoke', 'a.jsonl'), '{"text":"secret plan"}\n'); fs.writeFileSync(path.join(tmp, '.tribe', 'ok.json'), '{}');
  const cs = require(path.join(ROOT, 'server', 'cloudsave.js'))({ root: tmp, key: 'k' }); const snap = cs.snapshot({ id: 'x', role: 'host' });
  assert.ok(snap.files['.tribe/ok.json'] !== undefined && !Object.keys(snap.files).some(f => f.includes('private')), Object.keys(snap.files));
});

// ---------- pictures: the cropper's rules ----------
t('photos', () => {
  const png = (w, h) => { const b = Buffer.alloc(40); Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]).copy(b); b.writeUInt32BE(13, 8); b.write('IHDR', 12); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
  assert.deepEqual(Y.imageSize(png(256, 256)), { type: 'png', w: 256, h: 256 });
  assert.ok(Y.checkPhoto(png(256, 256)).ok); assert.match(Y.checkPhoto(png(300, 200)).error, /square/); assert.match(Y.checkPhoto(png(32, 32)).error, /at least 64/);
  assert.match(Y.checkPhoto(Buffer.alloc(400 * 1024, 1)).error, /over 300 KB/); assert.match(Y.checkPhoto(Buffer.from('GIF89a......')).error, /PNG, JPEG or WebP/);
  const jpg = Buffer.from([0xFF, 0xD8, 0xFF, 0xC0, 0x00, 0x11, 0x08, 0x00, 0x80, 0x00, 0x80, 0x03, 0, 0, 0, 0, 0, 0, 0, 0]); assert.deepEqual(Y.imageSize(jpg), { type: 'jpeg', w: 128, h: 128 });
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.4', '172.20.0.1', '169.254.1.1', '100.64.0.9', '::1', 'fd00::1', '::ffff:127.0.0.1']) assert.ok(Y.privateIp(ip), ip);
  for (const ip of ['8.8.8.8', '151.101.1.69', '2606:4700::1111']) assert.ok(!Y.privateIp(ip), ip);
});

// ---------- the stdio bridge: no key in argv or a URL, ever ----------
t('bridge', () => {
  const KEY = 'tk_' + 'A'.repeat(40);
  const cfg = B.stdioConfig('http://localhost:4747/mcp', KEY), s = cfg.mcpServers.tribecode;
  assert.equal(s.command, 'node'); assert.ok(!s.args.join(' ').includes(KEY), 'key not in args'); assert.ok(s.args.every(a => !/token=|key=/.test(a)), 'no key in the address');
  assert.equal(s.env.TRIBECODE_KEY, KEY); assert.equal(s.args[1], 'http://localhost:4747/mcp');
  const src = B.source(); assert.ok(!src.includes(KEY) && /TRIBECODE_KEY/.test(src) && /AB\.proofFor/.test(src) && /function candidates/.test(src), 'the bridge inlines the address book');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ykb-')), f = path.join(dir, 'tribecode-mcp.js'); fs.writeFileSync(f, src);
  const env = { ...process.env, HOME: dir, TRIBECODE_FILE: path.join(dir, 'tribe.json'), TRIBECODE_KEY: '', TRIBE_TOKEN: '' };
  let r = spawnSync(process.execPath, [f, KEY], { env, input: '', timeout: 10000, encoding: 'utf8' });
  assert.equal(r.status, 2, 'a key on the command line is refused'); assert.ok(!r.stderr.includes(KEY) || /Only an address/.test(r.stderr));
  r = spawnSync(process.execPath, [f, 'http://localhost:9/mcp?token=' + KEY], { env, input: '', timeout: 10000, encoding: 'utf8' });
  assert.equal(r.status, 2, 'a key in the address is refused'); assert.match(r.stderr, /never go in an address/);
  // a call that can't reach anything answers JSON-RPC with an error and never prints the key
  r = spawnSync(process.execPath, [f, 'http://127.0.0.1:9'], { env: { ...env, TRIBECODE_KEY: KEY }, input: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n', timeout: 20000, encoding: 'utf8' });
  const j = JSON.parse(r.stdout.trim().split('\n')[0]); assert.equal(j.id, 1); assert.equal(j.error.code, -32002);
  assert.ok(!r.stdout.includes(KEY) && !r.stderr.includes(KEY), 'no key in output');
});

console.log(`agentyoke_test: ${n} groups passed`);

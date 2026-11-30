// The GitHub mailbox (app/ui/ghmailcore.js, server/ghmailbox.js): the layout, union/sort/dedupe, private items never
// written, and the checks when the tribe's computer folds in friends' events. A local fake stands in for GitHub.
// Usage: node app/test/ghmailbox_test.js
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const core = require('../ui/ghmailcore.js');
const fake = require('./fakegithub.js');

(async () => {
  // ---------- 1. the layout ----------
  assert.strictEqual(core.LINE, 'tribe-data');
  assert.strictEqual(core.paths.chat('p1', 'maya'), 'p1/chat/general/maya.jsonl');
  assert.strictEqual(core.paths.tasks('p1', 'maya'), 'p1/tasks/maya.jsonl');
  assert.deepStrictEqual(core.ownerOf('p1', 'p1/chat/general/maya.jsonl'), { kind: 'chat', who: 'maya' });
  assert.deepStrictEqual(core.ownerOf('p1', 'p1/tasks/maya.jsonl'), { kind: 'tasks', who: 'maya' });
  assert.strictEqual(core.ownerOf('p1', 'p1/chat/general/_tribe.jsonl'), null, 'the tribe file is nobody’s own');
  assert.strictEqual(core.ownerOf('p1', 'p2/chat/general/maya.jsonl'), null, 'another project');
  assert.strictEqual(core.ownerOf('p1', 'p1/chat/dm-a-b/maya.jsonl'), null, 'no DM files');
  console.log('ok  1. layout: one file per person, under the project');

  // ---------- 2. union, sort, dedupe ----------
  const a = { t: 'chat', id: 'gaaaaaaaaaa1', by: 'maya', at: '2026-11-30T10:00:02Z', text: 'two', cid: 'cid-xyz-1' };
  const b = { t: 'chat', id: 'gbbbbbbbbbb1', by: 'camp', at: '2026-11-30T10:00:01Z', text: 'one' };
  const again = { ...a, id: 'gzzzzzzzzzz1' };   // the same message sent twice (same person + cid)
  const u = core.union([[a, b], [b, again]]);
  assert.deepStrictEqual(u.map(x => x.text), ['one', 'two'], 'sorted by time, duplicates gone');
  const files = { 'p1/chat/general/_tribe.jsonl': core.jsonl([b]), 'p1/chat/general/maya.jsonl': core.jsonl([a, { ...b, id: 'gforgedforg1', by: 'camp', text: 'forged' }]) };
  assert.deepStrictEqual(core.chatFrom('p1', files).map(x => x.text), ['one', 'two'], 'a file speaks only for its own person');
  const tf = { 'p1/tasks/_tribe.json': JSON.stringify({ tasks: [{ id: 't-abc-1', title: 'Old', status: 'todo', updated: '2026-11-30T09:00:00Z' }] }),
    'p1/tasks/maya.jsonl': core.jsonl([{ t: 'task.add', id: 'gtask0000001', by: 'maya', at: '2026-11-30T10:00:00Z', task: { id: 't-new-1', title: 'New one', status: 'todo' } },
      { t: 'task.set', id: 'gtask0000002', by: 'maya', at: '2026-11-30T10:01:00Z', task: 't-abc-1', set: { status: 'done' } }]) };
  const ts = core.tasksFrom('p1', tf);
  assert.strictEqual(ts.find(t => t.id === 't-abc-1').status, 'done'); assert.ok(ts.find(t => t.id === 't-new-1'));
  console.log('ok  2. union by id and person+cid, sorted by time; tasks = snapshot + events');

  // ---------- 3. private items are never written ----------
  const at = '2026-11-30T10:00:00Z';
  assert.strictEqual(core.cleanEvent({ t: 'chat', id: 'gpriv0000001', by: 'maya', at, text: 'hi', ch: 'dm-maya-camp' }), null, 'DM');
  assert.strictEqual(core.cleanEvent({ t: 'chat', id: 'gpriv0000002', by: 'maya', at, text: 'hi', channel: 'dm-maya-camp' }), null, 'DM channel');
  assert.strictEqual(core.cleanEvent({ t: 'chat', id: 'gpriv0000003', by: 'maya', at, text: '', enc: { c: 'x' } }), null, 'sealed');
  assert.strictEqual(core.cleanEvent({ t: 'chat', id: 'gpriv0000004', by: 'maya', at, text: 'my key ghp_abcdefghijklmnopqrstuvwxyz0123' }), null, 'a token');
  assert.strictEqual(core.cleanEvent({ t: 'invite', id: 'gpriv0000005', by: 'maya', at, code: 'x' }), null, 'unknown kinds');
  const kept = core.cleanEvent({ t: 'chat', id: 'gok000000001', by: 'maya', at, text: 'hello', media: { url: '/x' }, token: 'nope', secret: 1 });
  assert.deepStrictEqual(Object.keys(kept).sort(), ['at', 'by', 'id', 't', 'text'], 'only whitelisted fields');
  console.log('ok  3. DMs, sealed messages, tokens and unknown kinds never leave');

  // ---------- 4. the tribe's computer: mirror and fold-in with the rules ----------
  const gh = await fake.start(0); process.env.TRIBE_GITHUB_API = `http://127.0.0.1:${gh.address().port}`; process.env.TRIBE_GHMB_TICK_MS = '3600000';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ghmb-'));
  const base = { p: (...x) => path.join(dir, ...x), readJSON: (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return d; } }, writeJSON: (f, v) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), JSON.stringify(v)); } };
  const members = [{ id: 'camp', name: 'Camp', role: 'host' }, { id: 'maya', name: 'Maya', role: 'member' }, { id: 'zed', name: 'Zed', role: 'spectator' }, { id: 'ola', name: 'Ola', role: 'member', other: true }];
  const chat = [{ id: 'm1aaaaaaaaaa', at, by: 'camp', text: 'hello from camp' }, { id: 'm2aaaaaaaaaa', at, by: 'camp', text: '', enc: { c: 'sealed' } }];
  const dmChat = [{ id: 'dm1aaaaaaaaa', at, by: 'camp', text: 'private' }];
  let tasks = [{ id: 't-camp-1', title: 'Camp’s task', status: 'todo', by: 'camp', project: 'p1' }];
  const posted = [];
  const mb = require('../../server/ghmailbox.js')({
    P: { get: id => (id === 'p1' ? { id, name: 'Pixel', members: {} } : null), canSee: (m, pid) => !m.other, channelOf: () => 'general', inProject: (pid, fn) => fn(), current: () => 'p1', defaultId: () => 'p1' },
    W: { readSecret: id => (id === 'camp' ? { githubToken: 'ghp_camp_0123456789abcdef' } : {}), hasToken: id => id === 'camp' },
    base, store: { readJSONL: f => (f === 'chat/general.jsonl' ? chat : f.includes('dm') ? dmChat : []) }, getMembers: () => members,
    perms: { can: () => false, muteBlock: () => '' }, syncLoad: () => ({ settings: { kind: 'github', repo: 'camp/pixel' } }),
    postChat: (ch, by, text, extra) => { const m = { id: extra.id, at, by, text, ...extra }; posted.push(m); chat.push(m); return m; },
    tasks: { load: () => tasks, save: t => { tasks = tasks.filter(x => x.id !== t.id).concat([t]); return t; } }, log: () => {},
  });
  const send = (res, st, v) => { res.st = st; res.v = v; }, failr = (res, st, msg) => { res.st = st; res.v = { error: msg }; };
  const call = async (me, m, b, body) => { const res = {}; await mb.route({}, res, { m, b, me, url: new URL('http://x/?project=p1'), readBody: async () => body || {}, send, fail: failr }); return res; };
  let r = await call(members[1], 'PUT', undefined, { project: 'p1', on: true }); assert.strictEqual(r.st, 403, 'a member can’t turn it on');
  r = await call(members[0], 'PUT', undefined, { project: 'p1', on: true }); assert.strictEqual(r.st, 200); assert.ok(r.v.on);
  for (let i = 0; i < 50 && !gh.fake.filesOf('tribe-data')['p1/chat/general/_tribe.jsonl']; i++) { await mb.catchup('p1', { fresh: true }); await new Promise(r => setTimeout(r, 50)); }
  let st = gh.fake.filesOf('tribe-data');
  assert.ok(st['p1/chat/general/_tribe.jsonl'].includes('hello from camp'), 'mirrored');
  assert.ok(!JSON.stringify(st).includes('sealed') && !JSON.stringify(st).includes('private'), 'no sealed messages or DMs');
  assert.ok(JSON.parse(st['p1/tasks/_tribe.json']).tasks.some(t => t.id === 't-camp-1'));
  assert.ok(!JSON.stringify(st).includes('ghp_'), 'no token in the repo');
  // friends write through GitHub: Maya (member), Zed (spectator), Ola (not in this project), an outsider, and a forgery
  const ev = (id, by, extra) => JSON.stringify({ t: 'chat', id, by, at: '2026-11-30T11:00:00Z', text: `from ${by}`, ...extra });
  const inject = (p, text, login) => fetch(process.env.TRIBE_GITHUB_API + '/_fake/inject', { method: 'POST', body: JSON.stringify({ path: p, text, login }) });
  await inject('p1/chat/general/maya.jsonl', ev('gmaya0000001', 'maya', { cid: 'cid-maya-01' }) + '\n' + ev('gforge000001', 'camp') + '\n', 'maya');
  await inject('p1/chat/general/zed.jsonl', ev('gzed00000001', 'zed') + '\n', 'zed');
  await inject('p1/chat/general/ola.jsonl', ev('gola00000001', 'ola') + '\n', 'ola');
  await inject('p1/chat/general/mallory.jsonl', ev('gmal00000001', 'mallory') + '\n', 'mallory');
  await inject('p1/tasks/maya.jsonl', JSON.stringify({ t: 'task.add', id: 'gmtask000001', by: 'maya', at, task: { id: 't-maya-1', title: 'Maya’s task', status: 'todo' } }) + '\n'
    + JSON.stringify({ t: 'task.set', id: 'gmtask000002', by: 'maya', at: '2026-11-30T11:00:00Z', task: 't-camp-1', set: { status: 'done' } }) + '\n', 'maya');
  const res1 = await mb.readIn('p1', { fresh: true });
  assert.deepStrictEqual(posted.map(m => m.text), ['from maya'], 'only the member’s own message is taken in');
  assert.strictEqual(posted[0].id, 'gmaya0000001', 'the same id, so nobody sees it twice');
  assert.ok(tasks.find(t => t.id === 't-maya-1' && t.by === 'maya'), 'Maya’s task is taken in');
  assert.strictEqual(tasks.find(t => t.id === 't-camp-1').status, 'todo', 'Maya can’t change Camp’s task without the right');
  assert.strictEqual(res1.folded, 2); assert.ok(res1.refused >= 5, res1);
  const res2 = await mb.readIn('p1', { fresh: true }); assert.strictEqual(res2.folded, 0, 'nothing twice');
  r = await call(members[0], 'GET'); assert.ok(r.v.rejected >= 5 && r.v.lastRead);
  await mb.mirror('p1'); st = gh.fake.filesOf('tribe-data');
  assert.strictEqual(core.chatFrom('p1', st).filter(x => x.text === 'from maya').length, 1, 'the mirror and Maya’s file agree on one message');
  console.log('ok  4. mirror (no DMs, sealed or tokens); fold-in takes members only, own files only, task rights apply');
  // ---------- 5. the status words ----------
  const { describe } = require('../ui/tribestatus.js');
  const d = describe({ hasToken: true, status: 'offline', role: 'member', hostName: 'Camp Fire', github: true, downFor: 60000 });
  assert.strictEqual(d.key, 'github'); assert.strictEqual(d.label, 'Through GitHub · updates every minute'); assert.ok(d.sub.startsWith("Camp's computer is off."), d.sub);
  assert.strictEqual(describe({ hasToken: true, status: 'offline', role: 'member', hostName: 'Camp', downFor: 60000 }).key, 'offline', 'without GitHub: offline, as before');
  console.log('ok  5. status: Through GitHub · updates every minute');
  gh.close();
  console.log('ghmailbox_test: all ok');
})().catch(e => { console.error(e); process.exit(1); });

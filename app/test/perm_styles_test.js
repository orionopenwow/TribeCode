// Who decides here: the ladder's mapping (feat/permstyles, app/ui/decideladder-core.js + server/groupstyle.js).
// Usage: node app/test/perm_styles_test.js
'use strict';
const assert = require('node:assert');
const L = require('../ui/decideladder-core.js');

const camp = { id: 'camp', name: 'Camp', role: 'host', roles: [] };
const maya = { id: 'maya', name: 'Maya', role: 'builder', roles: ['art'] };
const bo = { id: 'bo', name: 'Bo', role: 'builder', roles: [] };
const kit = { id: 'kit', name: 'Kit', role: 'builder', roles: [] };
const ai = { id: 'ai1', name: 'Scout', role: 'agent', roles: [], owner: 'camp' };
const people = [camp, maya, bo, kit, ai];
const ids = list => list.map(p => p.id).sort();
const f = (lad, p) => L.flags(lad, p, people);

// 1 One leader: the leader decides everything, everyone else suggests
let lad = L.fresh('one');
assert.deepStrictEqual(f(lad, camp), { add: true, approve: true, vote: true, suggest: true });
assert.deepStrictEqual(f(lad, maya), { add: false, approve: false, vote: false, suggest: true });
assert.deepStrictEqual(L.count(lad, people), { ids: ['camp'], need: 'one', kind: 'approve' });
assert.strictEqual(L.line(lad, people), 'Camp decides. Anyone can suggest.');
let pre = L.presetOf(lad, people);
assert.strictEqual(pre.style, 'lead'); assert.strictEqual(pre.main, 'leads'); assert.strictEqual(pre.ship, 'host');

// 2 Leader + helpers: a helper adds and approves
lad = L.fresh('helpers', { helpers: ['maya'] });
assert.ok(f(lad, maya).add && f(lad, maya).approve);
assert.ok(!f(lad, bo).add);
assert.deepStrictEqual(ids(L.who(lad, people, 'approve')), ['camp', 'maya']);
assert.strictEqual(L.line(lad, people), 'Camp and Maya can add and approve. Anyone can suggest.');

// 3 Approval group, N = 2
lad = L.fresh('group', { approvers: ['maya', 'bo', 'kit'], need: 2 });
assert.ok(!f(lad, camp).approve, 'the leader is not in the group');
assert.ok(f(lad, maya).approve && !f(lad, maya).add, 'approvers approve, nobody adds directly');
const c3 = L.count(lad, people);
assert.deepStrictEqual(c3.ids.sort(), ['bo', 'kit', 'maya']); assert.strictEqual(c3.need, 'two');
assert.strictEqual(L.passMark(c3.need, 3), 2);
assert.strictEqual(L.line(lad, people), 'Maya, Bo and Kit can approve. A change needs 2 of them. Anyone can suggest.');
pre = L.presetOf(lad, people);
assert.strictEqual(pre.style, 'council'); assert.strictEqual(pre.main, 'nobody'); assert.deepStrictEqual(pre.council.need, 'two');
assert.deepStrictEqual(L.groupIds(L.fresh('group'), people), ['camp'], 'no group picked: the leaders');
assert.strictEqual(L.progress({ yes: 1, needed: 2, of: 3 }, 'approve'), '1 of 2 approvals');

// 4 Team vote, Bo has no vote
lad = L.fresh('vote', { novote: ['bo'], pass: 'majority' });
assert.ok(!f(lad, bo).vote && f(lad, bo).suggest);
const c4 = L.count(lad, people);
assert.deepStrictEqual(c4.ids.sort(), ['camp', 'kit', 'maya']); assert.strictEqual(c4.kind, 'vote');
assert.strictEqual(L.passMark('majority', 3), 2);
assert.strictEqual(L.passMark('two-thirds', 5), 4);
assert.strictEqual(L.passMark('all', 4), 4);
assert.strictEqual(L.progress({ yes: 3, needed: 3, of: 5 }, 'vote'), '3 of 5 votes · passes at 3');
assert.ok(/can vote\. A change passes with 2 of 3 yes\. Others can suggest/.test(L.line(lad, people)), L.line(lad, people));

// 5 Everyone: everybody adds; no special count
lad = L.fresh('everyone');
assert.ok(f(lad, bo).add && f(lad, kit).approve);
assert.strictEqual(L.count(lad, people), null);
assert.strictEqual(L.presetOf(lad, people).main, 'everyone');

// AI helpers never vote or approve, on any step
for (const s of L.STEPS) {
  const x = L.fresh(s, { approvers: ['ai1', 'maya'], helpers: ['ai1'] });
  const fa = L.flags(x, ai, people);
  assert.ok(!fa.approve && !fa.vote && fa.suggest, s);
  const c = L.count(x, people); if (c) assert.ok(!c.ids.includes('ai1'), s);
  if (s !== 'everyone') assert.ok(!fa.add, `${s}: AI suggests`);
}
// a fine-tune can't give an AI a vote either
assert.ok(!L.flags(L.fresh('vote', { fine: { 'p:ai1': { vote: true } } }), ai, people).vote);

// Fine-tune: a role, a person, and the leader keeps the final say
lad = L.fresh('one', { fine: { 'c:art': { add: true }, 'p:camp': { approve: false }, 'r:builder': { suggest: false }, 'p:kit': { suggest: true } } });
assert.ok(f(lad, maya).add, 'role art can add directly');
assert.ok(f(lad, camp).approve, 'the leader keeps approving');
assert.ok(!f(lad, bo).suggest && f(lad, kit).suggest, 'person wins over role');
const rows = L.rows(lad, people, [{ id: 'art', name: 'Artist', color: '#FF6F8E' }]);
assert.ok(rows.find(r => r.key === 'c:art').flags.add);
assert.ok(rows.find(r => r.key === 'p:camp').locked);
assert.strictEqual(L.closest({ ladder: lad }).fineTuned, true);

// Older setups map to the closest step, with Fine-tuned shown
assert.deepStrictEqual(L.closest({ style: 'council', council: { need: 'majority' } }), { step: 'group', fineTuned: false, legacy: true });
assert.strictEqual(L.closest({ style: 'open' }).step, 'everyone');
assert.deepStrictEqual(L.closest({ style: 'custom', roles: [{ caps: ['repo.merge'], members: ['maya'] }] }), { step: 'helpers', fineTuned: true, legacy: true });
assert.strictEqual(L.closest({ style: 'lead', main: 'everyone' }).step, 'everyone');
assert.strictEqual(L.closest({ style: 'lead', main: 'leads' }).step, 'one');

// Tribe types pick the defaults
assert.strictEqual(L.forType('friends').step, 'everyone');
assert.strictEqual(L.forType('studio').step, 'helpers');
assert.strictEqual(L.forType('class').step, 'one');
assert.strictEqual(L.forType('company').step, 'helpers');
assert.deepStrictEqual([L.forType('open').step, L.forType('open').need], ['group', 2]);

// cleaning: junk never gets through
assert.strictEqual(L.clean({ step: 'boss' }), null);
const cl = L.clean({ step: 'group', need: '2', pass: 'loud', fine: { 'x:y': { add: true }, 'p:maya': { add: 'yes', vote: true } }, approvers: ['maya', 'maya', '<b>'] });
assert.strictEqual(cl.need, 2); assert.strictEqual(cl.pass, 'majority');
assert.deepStrictEqual(cl.fine, { 'p:maya': { vote: true } }); assert.deepStrictEqual(cl.approvers, ['maya']);

// No forbidden words in the plain text people read
const words = JSON.stringify([L.TEXT, L.FLAG_TEXT, L.NEED_TEXT, L.PASS_TEXT, ...L.STEPS.map(s => L.line(L.fresh(s), people))]).toLowerCase();
for (const bad of ['permission', 'capability', 'council', 'merge', 'repo']) assert.ok(!words.includes(bad), bad);

// The server side: groupstyle with a ladder answers perms the ladder's way
const perms = require('../../server/perms.js');
const mems = [{ ...camp, role: 'host' }, { id: 'maya', name: 'Maya', role: 'builder' }, { id: 'bo', name: 'Bo', role: 'builder' }, { id: 'kit', name: 'Kit', role: 'builder' }, { id: 'ai1', name: 'Scout', role: 'agent', owner: 'camp' }];
const store = { j: {}, readJSON(k, d) { return this.j[k] || d; }, writeJSON(k, v) { this.j[k] = JSON.parse(JSON.stringify(v)); }, appendJSONL() {} };
const P = { current: () => null, canSee: () => true, get: () => null, channelOf: () => 'general', defaultId: () => 'p1', inProject: (p, fn) => fn() };
const pm = perms({ P, store, getMembers: () => mems, saveMembers() {}, broadcast() {}, pushPresence() {}, str: (v, n) => String(v || '').slice(0, n) });
const gs = require('../../server/groupstyle.js')({ P, store, perms: pm, getMembers: () => mems, votes: {}, broadcast() {}, str: (v, n) => String(v || '').slice(0, n), id: n => Math.random().toString(36).slice(2, 2 + n) });
pm.setStyle(gs);
const M = id => mems.find(m => m.id === id);
assert.strictEqual(pm.counting(null), null, 'untouched tribe: the old count');
gs.set(null, M('camp'), { ladder: { step: 'one' } });
assert.ok(!pm.can(M('maya'), 'site.edit', null), 'one leader: a builder suggests');
assert.ok(!pm.can(M('maya'), 'members.invite', null), 'one leader: only the leader invites');
assert.ok(pm.can(M('camp'), 'repo.merge', null));
assert.strictEqual(gs.mainRule(null), 'leads');
gs.set(null, M('camp'), { ladder: { step: 'helpers', helpers: ['maya'] } });
assert.ok(pm.can(M('maya'), 'repo.merge', null) && pm.can(M('maya'), 'members.invite', null), 'a helper adds and invites');
assert.ok(!pm.can(M('bo'), 'site.edit', null));
gs.set(null, M('camp'), { ladder: { step: 'group', approvers: ['maya', 'bo'], need: 2 } });
assert.strictEqual(gs.get(null).style, 'council'); assert.strictEqual(gs.mainRule(null), 'nobody');
assert.deepStrictEqual(pm.counting(null).ids.sort(), ['bo', 'maya']); assert.strictEqual(pm.counting(null).need, 'two');
assert.ok(!pm.can(M('maya'), 'site.edit', null), 'approval group: nobody adds directly');
assert.ok(pm.can(M('maya'), 'approvals.approve', null) && !pm.can(M('kit'), 'approvals.approve', null));
const d3 = gs.decidersFor(null, M('kit'), 'site.edit'); assert.strictEqual(d3.rule, 'council'); assert.deepStrictEqual(d3.ids.sort(), ['bo', 'maya']);
const dec = gs.decision(null); assert.deepStrictEqual(dec.count.ids.sort(), ['bo', 'maya']);
gs.set(null, M('camp'), { ladder: { step: 'vote', novote: ['bo'], pass: 'majority' } });
assert.ok(!pm.counting(null).ids.includes('bo') && !pm.counting(null).ids.includes('ai1'));
assert.strictEqual(gs.styleOf(null).shipMode, 'majority');
gs.set(null, M('camp'), { ladder: { step: 'everyone' } });
assert.ok(pm.can(M('bo'), 'site.edit', null) && pm.can(M('kit'), 'members.invite', null));
assert.ok(!pm.can(M('ai1'), 'approvals.approve', null), 'AI never approves');
assert.strictEqual(pm.counting(null), null);
const v = gs.view(null, M('camp'));
assert.strictEqual(v.decide.step, 'everyone'); assert.ok(v.decide.line.includes('Undo'));
// picking an older style by hand clears the ladder and shows the closest step, fine-tuned
gs.set(null, M('camp'), { style: 'custom' });
assert.strictEqual(gs.get(null).ladder, null); assert.strictEqual(gs.view(null, M('camp')).decide.fineTuned, true);
// a kind of group sets its step
gs.setType(M('camp'), 'class');
assert.strictEqual(gs.get(null).ladder.step, 'one');
gs.setType(M('camp'), 'open');
assert.deepStrictEqual([gs.get(null).ladder.step, gs.get(null).ladder.need, gs.get(null).style], ['group', 2, 'council']);
gs.setType(M('camp'), 'friends', null, { step: 'vote', pass: 'two-thirds' });
assert.strictEqual(gs.get(null).ladder.step, 'vote', 'Customize › Who decides wins over the kind');
console.log('perm styles: ok');

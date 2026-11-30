// Chat sensing, the pure rules (app/ui/chatsense-core.js): message -> intents -> chips, per reader role and group type.
// Run: node app/test/chatsense_test.js
'use strict';
const S = require('../ui/chatsense-core.js');
const NOW = new Date('2026-11-30T10:00:00');   // a Monday
const members = [{ id: 'camp', name: 'Camp', role: 'host' }, { id: 'maya', name: 'Maya Lin', role: 'builder' }, { id: 'jo', name: 'Jo', role: 'builder' },
  { id: 'gia', name: 'Gia', role: 'builder', guest: true }, { id: 'riley', name: 'Riley', role: 'builder' }, { id: 'rc', name: "Riley's Claude", role: 'agent', owner: 'riley' }];
const R = { lead: { id: 'camp', tier: 'lead', hasAI: true }, builder: { id: 'jo', tier: 'builder', hasAI: true }, guest: { id: 'gia', tier: 'guest', hasAI: false }, agent: { id: 'rc', tier: 'agent', hasAI: false }, maya: { id: 'maya', tier: 'builder', hasAI: false } };
let pass = 0, fail = 0;
const types = t => S.detect(t, { members, now: NOW }).intents.filter(i => i.conf >= S.SHOW).map(i => i.type);
const chips = (t, who, extra = {}) => S.chips(S.detect(t, { members, now: NOW }), { reader: R[who], group: 'friends', studio: { playtest: true, build: true }, ...extra }).map(c => c.id);
function eq(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) pass++; else { fail++; console.log(`FAIL ${name}\n  got  ${g}\n  want ${w}`); }
}
const has = (name, list, x) => eq(name, list.includes(x), true);
const hasnt = (name, list, x) => eq(name, list.includes(x), false);

// ---------- intents ----------
eq('bug: the jump is broken', types('the jump is broken'), ['bug']);
eq('bug: crash', types('the game crashes when I press start'), ['bug']);
eq('bug: not working', types('login is not working on my phone'), ['bug']);
eq('bug: throws an error', types('the save button throws an error'), ['bug']);
eq('bug: stuck', types('the player gets stuck in the wall on level 2'), ['bug']);
eq('neg: broken heart', types('my heart is broken'), []);
eq('neg: heartbroken lol', types('heartbroken lol'), []);
eq('neg: broken leg', types('my leg is broken, out for a week'), []);
eq('neg: fixed', types('fixed the bug with the jump'), []);
eq('neg: works now', types('the menu works now, thanks'), []);
eq('neg: joke bug', types('the build is broken lol jk'), []);
eq('neg: don\'t bug me', types("don't bug me until lunch"), []);
eq('task: can someone', types('can someone fix the menu?'), ['task']);
eq('task: we need to', types('we need to add sound effects'), ['task']);
eq('task: todo', types('todo: write the readme'), ['task']);
eq('task: I\'ll', types("I'll draw the boss sprite"), ['task']);
eq('task: someone should', types('someone should test it on iPhone'), ['task']);
eq('date: finish by Friday', types("let's finish by Friday"), ['date']);
eq('date: playtest Saturday 7pm', types('playtest on saturday at 7pm'), ['date']);
eq('date slot: Friday', S.detect("let's finish by Friday", { now: NOW }).intents[0].slots.date, '2026-12-04');
eq('date slot: 7pm', S.detect('playtest on saturday at 7pm', { now: NOW }).intents[0].slots.time, '19:00');
eq('neg: story on Friday', types('I went there on Friday'), []);
eq('neg: yesterday', types('we had a call yesterday'), []);
eq('request: Maya can you', types('Maya can you change the colors'), ['request']);
eq('request: name at end', types('can you check the map, Jo?'), ['request']);
eq('request: @riley', types('@riley please look at the sound'), ['request']);
eq('request slot', S.detect('Maya can you change the colors', { members }).intents[0].slots.who.id, 'maya');
eq('neg: unknown name', types('Bob can you change the colors'), []);
eq('approve: looks good put it in', types('looks good, put it in'), ['approve']);
eq('approve: lgtm', types('lgtm'), ['approve']);
eq('neg: doesn\'t look good', types("doesn't look good, don't merge it"), []);
eq('askai: how do I', types('how do I add a jump sound?'), ['askai']);
eq('askai: ai,', types('ai, what is a sprite sheet'), ['askai']);
eq('decision: go with B', types("let's go with B"), ['decision']);
eq('neg: thanks', types('thanks everyone!'), []);
eq('neg: ok', types('ok'), []);
eq('neg: small talk', types('did you see the game last night?'), []);
eq('neg: emoji only', types('😂😂😂'), []);
eq('neg: code block', types('```js\nconst broken = true\n```'), []);

// ---------- titles ----------
eq('title: can someone', S.title('can someone fix the menu?', S.detect('can someone fix the menu?', { members })), 'Fix the menu');
eq('title: request', S.title('Maya can you change the colors', S.detect('Maya can you change the colors', { members })), 'Change the colors');
eq('event title', S.eventTitle("let's finish by Friday", S.detect("let's finish by Friday", { now: NOW })), 'Finish');

// ---------- chips per role ----------
eq('builder bug (friends: 2)', chips('the jump is broken', 'builder'), ['bug', 'take']);
eq('guest bug: only a task', chips('the jump is broken', 'guest'), ['task']);
eq('lead bug', chips('the jump is broken', 'lead'), ['bug', 'take']);
eq('agent: never', chips('the jump is broken', 'agent'), []);
eq('builder task', chips('can someone fix the menu?', 'builder'), ['take', 'myai']);
eq('builder task, no AI', chips('can someone fix the menu?', 'maya'), ['take', 'task']);
eq('request: builder', chips('Maya can you change the colors', 'builder'), ['request', 'task']);
eq('request: label', S.chips(S.detect('Maya can you change the colors', { members }), { reader: R.builder, group: 'friends' })[0].label, 'Request this from Maya');
eq('request: to Maya herself', chips('Maya can you change the colors', 'maya'), ['take']);
eq('request: guest', chips('Maya can you change the colors', 'guest'), ['task']);
eq('date: builder', chips("let's finish by Friday", 'builder'), ['calendar', 'task']);
eq('approve: lead + waiting', chips('looks good, put it in', 'lead', { waiting: [{ id: 'ap1' }] }), ['approve']);
eq('approve: lead, nothing waiting', chips('looks good, put it in', 'lead'), []);
eq('approve: builder never', chips('looks good, put it in', 'builder', { waiting: [{ id: 'ap1' }] }), []);
eq('askai: builder', chips('how do I add a jump sound?', 'builder'), ['askai']);
eq('askai: guest gets task', chips('how do I add a jump sound?', 'guest'), ['task']);
eq('someone else\'s AI: request (owner says OK)', chips("Riley's Claude can you fix the map", 'builder'), ['request']);
eq('someone else\'s AI: label', S.chips(S.detect("Riley's Claude can you fix the map", { members }), { reader: R.builder, group: 'friends' })[0].label, "Ask Riley's Claude");
eq('own AI by name: myai', chips("Riley's Claude can you fix the map", 'builder', { reader: { id: 'riley', tier: 'builder', hasAI: true } }), ['myai']);

// ---------- your own message ----------
eq('mine: plain bug, no chips', chips('the jump is broken', 'builder', { mine: true }), []);
eq('mine: date you wrote', chips("let's finish by Friday", 'builder', { mine: true }), ['calendar', 'task']);
eq('mine: task you wrote', chips("I'll draw the boss sprite", 'builder', { mine: true }), ['task']);
eq('mine: request, no chips', chips('Maya can you change the colors', 'builder', { mine: true }), []);

// ---------- group types ----------
eq('company: 3 chips, assign for lead', chips('can someone fix the menu?', 'lead', { group: 'company' }), ['task', 'assign', 'take']);
eq('company: request + assign for lead', chips('Maya can you change the colors', 'lead', { group: 'company' }), ['request', 'assign']);
eq('studio: playtest for bugs', chips('the jump is broken', 'builder', { group: 'studio' }), ['bug', 'take', 'playtest']);
eq('studio: build after approve', chips('looks good, put it in', 'lead', { group: 'studio', waiting: [{ id: 'x' }] }), ['approve', 'build']);
eq('studio: no playtest when it does not exist', chips('the jump is broken', 'builder', { group: 'studio', studio: {} }), ['bug', 'take', 'myai']);
eq('class, hints only: no "let my AI"', chips('can someone fix the menu?', 'builder', { group: 'class', aiHintsOnly: true }), ['take', 'task']);
eq('class: task waits for the teacher', S.chips(S.detect('can someone fix the menu?'), { reader: R.builder, group: 'class', aiHintsOnly: true }).find(c => c.id === 'task').confirm, true);
eq('class: hint label', S.chips(S.detect('how do I add a jump sound?'), { reader: R.builder, group: 'class', aiHintsOnly: true })[0].label, 'Ask the AI for a hint');
eq('open: task waits for an OK', S.chips(S.detect('the jump is broken'), { reader: R.guest, group: 'open' })[0].confirm, true);
eq('open: lead task does not wait', S.chips(S.detect("let's go with B"), { reader: R.lead, group: 'open' })[0].confirm, false);
eq('friends: take label', S.chips(S.detect('the jump is broken'), { reader: R.builder, group: 'friends' })[1].label, "I'll take it");

// ---------- learning ----------
eq('not like this: bug off', chips('the jump is broken', 'builder', { off: ['bug'] }), ['take', 'myai']);
eq('tribe weight low: dropped', chips('the jump is broken', 'builder', { weights: { bug: 0.2 } }), ['take', 'myai']);

// ---------- helpers ----------
eq('tier: host', S.tierOf({ role: 'host' }), 'lead');
eq('tier: guest pass', S.tierOf({ role: 'builder', guestUntil: '2030-01-01' }), 'guest');
eq('tier: spectator', S.tierOf({ role: 'spectator' }), 'guest');
eq('tier: agent', S.tierOf({ role: 'agent' }), 'agent');
eq('group: unset = friends', S.groupOf({}), 'friends');
eq('group: open style', S.groupOf({ style: 'open' }), 'open');
eq('group: teacher', S.groupOf({ words: { lead: 'Teacher' } }), 'class');
eq('group: company', S.groupOf({ company: true }), 'company');
eq('group: game', S.groupOf({ kind: 'game' }), 'studio');
eq('group: override', S.groupOf({ override: 'company', kind: 'game' }), 'company');

console.log(`chatsense: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);

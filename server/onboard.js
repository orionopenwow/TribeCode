// p16: new-member onboarding. Leads write a welcome message and up to 5 checklist items in Settings › Tribe & admin ›
// Welcome; everyone who joins after that (or in the last 30 days) sees a calm welcome card on their dashboard with the
// checklist. Some items tick themselves when TribeCode can tell: "say hi" (a message of theirs in any chat they can
// see), "connect your AI" (an AI helper of theirs), "make your character" (their office look), "read the Vision" (they
// opened it from the card). The rest they tick. They can dismiss it; leads see who finished.
//   GET  /api/welcome          -> { kit: { msg, items, by, at } | null, me: { show, done, dismissed }, people? (leads) }
//   PUT  /api/welcome          { msg, items: [{ text, auto? }] } leads only (host, admin, or settings.edit)
//   POST /api/welcome/tick     { id, done }   · POST /api/welcome/dismiss
'use strict';

const AUTOS = ['vision', 'hi', 'character', 'ai'];
const DAY = 86_400_000;

module.exports = function onboard({ P, base, getMembers, isLead, broadcast = () => {}, lookOf = () => null, str, now = () => Date.now() }) {
  const FILE = '.tribe/welcome.json';
  const db = (() => { const v = base.readJSON(FILE, null) || {}; return { kit: v.kit || null, progress: v.progress || {} }; })();
  const save = () => base.writeJSON(FILE, db);
  const human = m => m && m.role !== 'agent' && m.role !== 'spectator';
  const lead = me => !!me && (me.role === 'host' || me.role === 'admin' || !!isLead(me, P.defaultId()));
  const clean = s => String(str ? str(s, 400) : s || '').replace(/[\u0000-\u001f]/g, ' ').trim();
  // who the card is for: joined after the welcome was written or in the last 30 days, and not the one who wrote it
  const isNew = m => !!db.kit && human(m) && m.role !== 'host' && m.id !== db.kit.by && (Date.parse(m.joined || 0) >= Date.parse(db.kit.at || 0) - DAY || now() - Date.parse(m.joined || 0) < 30 * DAY);
  function saidHi(m) {
    for (const p of (P.all ? P.all() : []).filter(x => P.canSee(m, x.id)).slice(0, 20)) {
      try { if (base.readJSONL(`chat/${p.channel}.jsonl`, 400).some(x => x.by === m.id)) return true; } catch {}
    }
    return false;
  }
  function autoDone(m) {
    const out = new Set();
    if (getMembers().some(a => a.role === 'agent' && a.owner === m.id)) out.add('ai');
    if (saidHi(m)) out.add('hi');
    try { if (lookOf(m.id)) out.add('character'); } catch {}
    return out;
  }
  function stateOf(m) {
    const pr = db.progress[m.id] || {}, kit = db.kit;
    if (!kit) return { show: false, done: [], dismissed: false };
    const auto = autoDone(m), done = kit.items.filter(it => (pr.done || []).includes(it.id) || (it.auto && auto.has(it.auto))).map(it => it.id);
    return { show: isNew(m) && !pr.dismissed, done, dismissed: !!pr.dismissed, finished: done.length === kit.items.length };
  }
  function people() {
    return getMembers().filter(isNew).map(m => { const s = stateOf(m); return { id: m.id, name: m.name, joined: m.joined, done: s.done.length, total: db.kit.items.length, finished: s.finished, dismissed: s.dismissed }; });
  }

  async function route(req, res, { m, b, me, readBody, send, fail }) {
    if (!b && m === 'GET') return send(res, 200, { kit: db.kit, me: human(me) ? stateOf(me) : { show: false, done: [] }, canEdit: lead(me), ...(lead(me) && db.kit ? { people: people() } : {}) });
    if (!b && m === 'PUT') {
      if (!lead(me)) return fail(res, 403, 'only the tribe’s leads write the welcome');
      const body = await readBody(req) || {};
      const items = (Array.isArray(body.items) ? body.items : []).map(x => ({ text: clean(typeof x === 'string' ? x : x && x.text).slice(0, 80), auto: AUTOS.includes(x && x.auto) ? x.auto : null })).filter(x => x.text).slice(0, 5);
      const msg = clean(body.msg).slice(0, 400);
      if (!msg && !items.length) { db.kit = null; save(); broadcast({ type: 'welcome' }); return send(res, 200, { kit: null }); }
      const old = db.kit;
      db.kit = { msg, items: items.map((x, i) => ({ id: (old && old.items[i] && old.items[i].text === x.text ? old.items[i].id : 'w' + (now() % 1e8).toString(36) + i), ...x })), by: old ? old.by : me.id, at: old ? old.at : new Date(now()).toISOString(), edited: new Date(now()).toISOString() };
      save(); broadcast({ type: 'welcome' }); return send(res, 200, { kit: db.kit, people: people() });
    }
    if (!human(me)) return fail(res, 403, 'people only');
    if (b === 'tick' && m === 'POST') {
      const body = await readBody(req) || {}; if (!db.kit || !db.kit.items.some(x => x.id === body.id)) return fail(res, 404, 'no such item');
      const pr = db.progress[me.id] = db.progress[me.id] || { done: [] }; pr.done = (pr.done || []).filter(x => x !== body.id); if (body.done !== false) pr.done.push(body.id);
      save(); return send(res, 200, { me: stateOf(me) });
    }
    if (b === 'dismiss' && m === 'POST') { const pr = db.progress[me.id] = db.progress[me.id] || { done: [] }; pr.dismissed = true; save(); return send(res, 200, { me: stateOf(me) }); }
    return fail(res, 404, 'not found');
  }
  return { route, stateOf };
};

// Chat sensing, host side (docs/CHAT-SENSING.md). The browser notices when a message implies an action and shows one
// quiet row of chips under it (app/ui/chatsense.js, rules in app/ui/chatsense-core.js). Nothing acts until a person
// taps a chip, and every tap is checked again here: the reader's role, the group type, the message (it must exist and
// the reader must be able to read its channel) and the module that does the work (tasks, bugs, calendar, @ai, approvals).
//
//   GET  /api/chatsense                    { group, groupAuto, aiHintsOnly, tier, myAI, prefs, waiting, weights, ai, studio, canSet }
//   PUT  /api/chatsense/prefs              { muted?, off?: chip, on?: chip }           your own
//   PUT  /api/chatsense/settings           { group?: ''|friends|company|class|studio|open, aiHintsOnly? }   leads
//   POST /api/chatsense/feedback           { chip, verdict: used|notlike|ignored, msgId? }   people
//   POST /api/chatsense/refine             { channel, msgId }   the tribe's AI checks an unclear message (a few a minute)
//   POST /api/chatsense/act                { chip, channel, msgId, who?, waitingId?, title? }
//
// Two small adapters: requestFrom() asks a named person through server/requests.js ("Ask Maya to change this": a task
// she accepts, or her AI helper's when she lets it work on its own), and approveWaiting() / waitingFor() list and
// decide what waits for a lead, Requests to add to the main version first (living-merge cards in server/approvals.js).
// Stored in .tribe/chatsense.json { settings: { <pid>: {...} }, prefs: { <member>: {...} }, pending: { <approvalId>: task } }.
'use strict';
const CORE = require('../app/ui/chatsense-core.js');

module.exports = function chatSense({ P, base, getMembers, perms, dms, readChannel, createTask, saveTask, taskFlow, bugs, plan, askai = () => null,
  approvals, llm, requests = () => null, canSeeChannel = () => true, suggest = () => null, groupStyle = () => null, company = () => null, sense = () => null, bus, nameOf = x => x, str, log = () => {} }) {
  const FILE = '.tribe/chatsense.json';
  const db = Object.assign({ settings: {}, prefs: {}, pending: {} }, base.readJSON(FILE, {}) || {});
  const save = () => base.writeJSON(FILE, db);
  const err = (status, message) => Object.assign(new Error(message), { status });
  const pidNow = () => P.current() || P.defaultId();
  const member = id => getMembers().find(m => m.id === id);
  const firstName = n => String(n || 'someone').split(/\s+/)[0];
  const clip = (t, n) => String(t == null ? '' : t).replace(/\s+/g, ' ').trim().slice(0, n);
  const leadsOf = pid => getMembers().filter(m => (m.role === 'host' || m.role === 'admin') && (!P.canSee || P.canSee(m, pid))).map(m => m.id);

  // ---------- settings and the group ----------
  const settingsOf = pid => Object.assign({ group: '', aiHintsOnly: null }, db.settings[pid] || {});
  function groupFor(pid) {
    const s = settingsOf(pid); let g = null, c = null, kind = '';
    try { g = groupStyle() && groupStyle().get(pid); } catch {}
    try { const co = company() && company().get(pid); c = !!(co && co.on !== false && Array.isArray(co.seats) && co.seats.length); } catch {}
    try { kind = sense() && sense().kindFor ? sense().kindFor(pid) : ''; } catch {}
    // feat/tribetype: the kind picked when the tribe was made (server/groupstyle.js type) wins over the guess
    const picked = g && g.type && g.type !== 'friends' && CORE.GROUPS.includes(g.type) ? g.type : '';
    const auto = picked || CORE.groupOf({ style: g && g.style, words: g && g.words, company: c, kind });
    const grp = CORE.GROUPS.includes(s.group) ? s.group : auto;
    return { group: grp, auto, aiHintsOnly: s.aiHintsOnly == null ? (g && g.ai === 'hints') || grp === 'class' : !!s.aiHintsOnly };
  }
  const prefsOf = mid => { const p = db.prefs[mid] || (db.prefs[mid] = {}); p.off = Array.isArray(p.off) ? p.off : []; p.ign = p.ign || {}; p.quiet = p.quiet || {}; return p; };
  const offFor = mid => { const p = prefsOf(mid), now = Date.now(); return [...new Set(p.off.concat(Object.keys(p.quiet).filter(k => Date.parse(p.quiet[k]) > now)))]; };
  const myAgent = me => getMembers().find(m => m.role === 'agent' && m.owner === me.id && !m.paused && (!Array.isArray(m.scopes) || m.scopes.includes('tasks'))) || null;
  const aiOn = me => { try { const st = llm && llm.asCaller ? llm.asCaller(me, () => llm.status()) : null; return !!(st && st.online && st.provider !== 'none'); } catch { return false; } };
  function weights(pid) {
    try { const s = suggest() && suggest().load(pid), W = require('../app/ui/suggest-core.js'); if (!s) return {}; return Object.fromEntries(CORE.CHIPS.map(k => [k, W.weight(s.learn, 'chat', 'chat-' + k)])); } catch { return {}; }
  }

  // ---------- adapter: requests waiting for a lead (today approvals.js; feat/requests may point this elsewhere) ----------
  function waitingFor(me, pid) {
    if (!approvals || CORE.tierOf(me) !== 'lead') return [];
    const mineToDecide = a => (a.to || []).includes(me.id) || me.role === 'host' || (perms && perms.can && perms.can(me, 'approvals.approve', pid));
    return approvals.list().filter(a => a && a.status === 'pending' && (!a.project || a.project === pid) && !/^chat-/.test(a.kind || '') && mineToDecide(a))
      .slice(-5).reverse().sort((x, y) => (y.kind === 'living-merge') - (x.kind === 'living-merge')).map(a => ({ id: a.id, title: clip(a.title, 120), by: a.by, byName: nameOf(a.by), kind: a.kind }));
  }
  function approveWaiting(me, id, pid) {
    const w = waitingFor(me, pid), a = w.find(x => x.id === id) || w[0];
    if (!a) throw err(404, 'Nothing is waiting for your OK right now.');
    const r = approvals.decide(a.id, 'approve', me, 'Approved from chat');
    return { say: r && r.status === 'approved' ? `Approved: ${a.title}` : 'Your yes is counted. The others still decide.', ref: a.id };
  }
  // ---------- adapter: ask a named person (or their AI) for something ----------
  function requestFrom(me, who, title, link, pid) {
    const to = member(who.id); if (!to) throw err(404, 'That person is not in the tribe.');
    if (to.role === 'agent' && to.owner !== me.id) {   // someone else's AI: its owner says OK first, with one tap
      const ap = approvals.create({ title: `${firstName(me.name)} asks your AI: ${title}`, details: `${link}\n\nTap Approve to let ${to.name} work on it.`, risk: 'low', kind: 'chat-ai-ask', to: [to.owner] }, me);
      db.pending[ap.id] = { title, body: link, assignee: to.id, by: me.id, pid }; save();
      return { say: `Asked ${firstName(nameOf(to.owner))} first. Their AI starts once they say OK.`, ref: ap.id };
    }
    const R = requests();
    if (R && R.change && to.id !== me.id) {   // feat/board: the one way to ask someone (server/requests.js)
      const r = R.change(me, { project: pid, to: to.id, note: title });
      const t = r.task; t.body = `${t.body || ''}\n\n${link}`.trim(); t.requestedOf = to.id; t.source = 'chat'; saveTask(t);
      return { say: r.helper ? `Asked ${firstName(to.name)}. Once they say yes, ${r.helper} can take it.` : `Asked ${firstName(to.name)}. They can accept or decline.`, ref: t.id };
    }
    const t = createTask({ title, by: me.id, body: link, source: 'chat' });
    if (taskFlow && !taskFlow.canAssign(me, to.id, t)) { t.assignee = to.id; taskFlow.assigned(t, null, me); saveTask(t); return { say: `Sent to ${firstName(to.name)}. They can accept or decline.`, ref: t.id }; }
    t.requestedOf = to.id; saveTask(t);
    bus && bus.notify({ type: 'task-request', priority: 'normal', to: [to.id], from: me.id, title: `${firstName(me.name)} asks you: ${title}`, body: 'Take it from Tasks if you can.', view: 'tasks', ref: t.id, project: pid });
    return { say: `Asked ${firstName(to.name)}. The task waits on the board.`, ref: t.id };
  }
  // a task that waits for a lead (guests, a class, an open project)
  function confirmTask(me, title, body, pid, due) {
    const to = leadsOf(pid).filter(x => x !== me.id);
    const ap = approvals.create({ title: `Make a task: ${title}`, details: body, risk: 'low', kind: 'chat-task', ...(to.length ? { to } : {}) }, me);
    db.pending[ap.id] = { title, body, by: me.id, pid, due: due || null }; save();
    return { say: 'Sent to a lead to confirm.', ref: ap.id, waiting: true };
  }
  if (approvals && approvals.onDecided) approvals.onDecided(a => {
    const p = db.pending[a.id]; if (!p) return;
    delete db.pending[a.id]; save();
    if (a.status !== 'approved') return;
    try {
      const run = () => { const t = createTask({ title: p.title, by: p.by, body: p.body, source: 'chat', due: p.due || undefined }); if (p.assignee) { t.assignee = p.assignee; t.accept = 'accepted'; t.assignedBy = p.by; saveTask(t); } };
      if (P.inProject && p.pid) P.inProject(p.pid, run); else run();
    } catch (e) { log('chatsense: ' + e.message); }
  });

  // ---------- the message a chip came from ----------
  function messageFor(me, channel, msgId) {
    const ch = clip(channel, 80) || 'general', id = clip(msgId, 40);
    if (dms && dms.isDm && dms.isDm(ch) ? !dms.canRead(ch, me) : !canSeeChannel(me, ch)) throw err(404, 'message not found');   // never someone else's DM or a channel you can't read
    const m = (readChannel(ch, 400) || []).find(x => x && x.id === id);
    if (!m || m.deleted || m.by === 'tribecode') throw err(404, 'message not found');
    if (m.enc) throw err(400, 'A private message stays on your device. Copy the words into a task yourself.');
    return { m, ch, dm: !!(dms && dms.isDm && dms.isDm(ch)) };
  }
  const linkOf = (m, ch, dm) => dm ? 'From a direct message (the words stay in the message).' : `From chat, ${nameOf(m.by)}: “${clip(m.text, 400)}”\n\n[chat:${ch}/${m.id}]`;   // a DM's words never land on the shared board

  async function act(me, body, pid) {
    const tier = CORE.tierOf(me);
    if (tier === 'agent') throw err(403, 'AI helpers do not get chat suggestions. They act when their owner asks.');
    const chip = String(body.chip || ''); if (!CORE.CHIPS.includes(chip)) throw err(400, 'unknown suggestion');
    const { m, ch, dm } = messageFor(me, body.channel, body.msgId);
    const mine = m.by === me.id, members = getMembers().map(x => ({ id: x.id, name: x.name, role: x.role, owner: x.owner }));
    const det = CORE.detect(m.text, { members }), g = groupFor(pid);
    const allowed = CORE.chips({ ...det, intents: det.intents.map(i => ({ ...i, conf: Math.max(i.conf, CORE.SHOW) })) }, { reader: { id: me.id, tier, hasAI: !!myAgent(me) }, mine, group: g.group, aiHintsOnly: g.aiHintsOnly, waiting: waitingFor(me, pid), studio: { playtest: true, build: true }, dm, aiOn: true });
    const pool = new Set(allowed.map(c => c.id));
    // the AI may have read an unclear message: those chips are fine for the reader's role too
    if (!pool.has(chip)) { const cand = ['bug', 'task', 'date', 'request', 'askai', 'decision', 'idea'].flatMap(type => CORE.chips({ intents: [{ type, conf: 1, slots: (det.intents.find(i => i.type === type) || {}).slots || (type === 'date' ? CORE.whenOf(m.text) || {} : {}) }] }, { reader: { id: me.id, tier, hasAI: !!myAgent(me) }, mine, group: g.group, aiHintsOnly: g.aiHintsOnly, waiting: waitingFor(me, pid), studio: { playtest: true, build: true }, dm, aiOn: true }).map(c => c.id)); cand.forEach(x => pool.add(x)); }
    if (!pool.has(chip)) throw err(403, tier === 'guest' ? 'Guests can make a task. A lead confirms it.' : 'That suggestion is not for your role here.');
    const title = clip(body.title, 120) || CORE.title(m.text, det), link = linkOf(m, ch, dm);
    const when = (det.intents.find(i => i.type === 'date') || {}).slots || null;
    const lead = tier === 'lead';
    const record = () => { const p = prefsOf(me.id); delete p.ign[chip]; save(); };
    let out;
    switch (chip) {
      case 'bug': { const b = await bugs.report({ title, details: link }, me); out = { say: b && b.merged ? 'Added to a bug that was already there.' : 'Bug reported.', ref: (b && b.bug && b.bug.id) || null }; break; }
      case 'task': {
        if (!lead && (tier === 'guest' || g.group === 'class' || g.group === 'open')) { out = confirmTask(me, title, link, pid, when && when.date); break; }
        const t = createTask({ title, by: me.id, body: link, source: 'chat', due: g.group === 'company' && when ? when.date : undefined });
        out = { say: g.group === 'company' && !when ? 'Task made. Give it an owner and a due date on the board.' : 'Task made.', ref: t.id }; break;
      }
      case 'take': { const t = createTask({ title, by: me.id, body: link, source: 'chat', status: 'doing' }); t.assignee = me.id; t.accept = 'accepted'; saveTask(t); out = { say: 'It is yours. Find it in Tasks.', ref: t.id }; break; }
      case 'myai': {
        const ag = myAgent(me); if (!ag) throw err(400, 'Connect your AI first, with Tasks switched on.');
        if (g.group === 'class' && g.aiHintsOnly && !lead) throw err(403, 'This class uses AI for hints only.');
        const t = createTask({ title, by: me.id, body: link, source: 'chat' }); t.assignee = ag.id; taskFlow ? taskFlow.assigned(t, null, me) : (t.accept = 'accepted'); saveTask(t);
        out = { say: `${ag.name} has it. It works within the switches you gave it.`, ref: t.id }; break;
      }
      case 'calendar': {
        const w = when || CORE.whenOf(m.text); if (!w || !w.date) throw err(400, 'No date found in that message.');
        const ev = { title: CORE.eventTitle(m.text, det), ...(w.time ? (() => { const s = new Date(`${w.date}T${w.time}`); return { start: s.toISOString(), end: new Date(s.getTime() + 60 * 60_000).toISOString() }; })() : { allDay: true, day: w.date, endDay: w.date }) };
        const r = plan.create(ev, me.id); if (r.error) throw err(400, r.error);
        out = { say: `Added to the calendar: ${r.event.title}, ${w.date}${w.time ? ' ' + w.time : ''}.`, ref: r.event.id }; break;
      }
      case 'request': { const it = det.intents.find(i => i.type === 'request'); if (!it) throw err(400, 'Nobody is named in that message.'); out = requestFrom(me, it.slots.who, title, link, pid); break; }
      case 'assign': {
        if (!lead) throw err(403, 'A lead gives tasks an owner.');
        const to = member(clip(body.who, 64)); if (!to || to.role === 'spectator') throw err(400, 'Pick someone in the tribe.');
        const t = createTask({ title, by: me.id, body: link, source: 'chat', due: when ? when.date : undefined }); t.assignee = to.id; taskFlow ? taskFlow.assigned(t, null, me) : null; saveTask(t);
        out = { say: `Given to ${firstName(to.name)}${when ? `, due ${when.date}` : ''}.`, ref: t.id }; break;
      }
      case 'approve': { if (!lead) throw err(403, 'A lead approves what goes into the main version.'); out = approveWaiting(me, clip(body.waitingId, 60), pid); break; }
      case 'askai': {
        if (dm) throw err(400, 'Ask the AI in a channel, so private words stay private.');
        const q = (g.group === 'class' && g.aiHintsOnly ? 'Give a hint only, not the full answer: ' : '') + clip(m.text.replace(/^@?(ai|claude|flint)\b[,:]?\s*/i, ''), 1500);
        const A = askai(); if (!A) throw err(400, 'No AI is connected yet.');
        const r = await A.ask(ch, me, q); out = { say: r && r.approval ? 'Its owner says OK first. The answer lands in this chat.' : 'Asked. The answer lands in this chat.', ref: null }; break;
      }
      default: throw err(400, 'That one opens on your device.');
    }
    record();
    return { ok: true, chip, ...out };
  }

  // ---------- the AI, for unclear messages (when it is on and you may use it) ----------
  const refineAt = [];
  async function refine(me, body) {
    const { m, dm } = messageFor(me, body.channel, body.msgId);
    if (dm) return { intents: [], basic: true };   // private words never go to a model from here
    if (!aiOn(me)) return { intents: [], basic: true };
    const now = Date.now(); while (refineAt.length && now - refineAt[0] > 60_000) refineAt.shift();
    if (refineAt.length >= 4) return { intents: [], busy: true };
    refineAt.push(now);
    const prompt = `A chat message in a small group building a project: "${clip(m.text, 400)}"\nWhich of these does it clearly imply? bug, task, date, askai, decision, none. Answer with up to two words from that list, comma separated, nothing else.`;
    let out = ''; try { out = await llm.asCaller(me, () => llm.generate(prompt, { system: 'You label chat messages. Be strict: jokes and small talk are none.', maxTokens: 12 })); } catch { out = ''; }
    const types = String(out || '').toLowerCase().split(/[^a-z]+/).filter(x => ['bug', 'task', 'date', 'askai', 'decision'].includes(x)).slice(0, 2);
    return { intents: types.map(type => ({ type, conf: 0.7, slots: type === 'date' ? CORE.whenOf(m.text) || {} : {} })).filter(i => i.type !== 'date' || i.slots.date), ai: true };
  }

  function view(me, pid) {
    const g = groupFor(pid), p = prefsOf(me.id), ag = myAgent(me);
    return { group: g.group, groupAuto: g.auto, aiHintsOnly: g.aiHintsOnly, tier: CORE.tierOf(me), myAI: ag ? { id: ag.id, name: ag.name } : null,
      prefs: { muted: !!p.muted, off: offFor(me.id) }, waiting: waitingFor(me, pid), weights: weights(pid), ai: aiOn(me), studio: { playtest: true, build: true },
      canSet: CORE.tierOf(me) === 'lead' };
  }
  function feedback(me, body, pid) {
    const chip = String(body.chip || ''), v = String(body.verdict || ''); if (!CORE.CHIPS.includes(chip) || !/^(used|notlike|ignored)$/.test(v)) throw err(400, 'chip and verdict (used, notlike, ignored)');
    const p = prefsOf(me.id);
    if (v === 'notlike') { if (!p.off.includes(chip)) p.off.push(chip); }
    if (v === 'used') delete p.ign[chip];
    if (v === 'ignored') { p.ign[chip] = (p.ign[chip] || 0) + 1; if (p.ign[chip] >= 5) { p.quiet[chip] = new Date(Date.now() + 7 * 864e5).toISOString(); p.ign[chip] = 0; } }
    save();
    // the tribe learns too (the suggestion engine's counts): used = yes, Not like this = a strong no
    if (v !== 'ignored' && me.role !== 'spectator' && suggest()) try { suggest().feedback(pid, me, { id: `chat:${clip(body.msgId, 40) || Date.now()}:${chip}`, provider: 'chat', kind: 'chat-' + chip, verdict: v === 'used' ? 'yes' : 'notlike', title: LABEL(chip) }, true); } catch (e) { log('chatsense learn: ' + e.message); }
    return { ok: true, off: offFor(me.id) };
  }
  const LABEL = k => (CORE.LABELS[k] || {}).label || k;
  function setPrefs(me, body) {
    const p = prefsOf(me.id);
    if (typeof body.muted === 'boolean') p.muted = body.muted;
    if (CORE.CHIPS.includes(body.off) && !p.off.includes(body.off)) p.off.push(body.off);
    if (CORE.CHIPS.includes(body.on)) { p.off = p.off.filter(x => x !== body.on); delete p.quiet[body.on]; }
    if (body.reset === true) { p.off = []; p.quiet = {}; p.ign = {}; }
    save(); return { ok: true, prefs: { muted: !!p.muted, off: offFor(me.id) } };
  }
  function setSettings(me, body, pid) {
    if (CORE.tierOf(me) !== 'lead') throw err(403, 'A lead or admin changes this for the group.');
    const s = settingsOf(pid);
    if (body.group !== undefined) { if (body.group && !CORE.GROUPS.includes(body.group)) throw err(400, 'pick friends, company, class, studio or open'); s.group = body.group || ''; }
    if (body.aiHintsOnly !== undefined) s.aiHintsOnly = body.aiHintsOnly === null ? null : !!body.aiHintsOnly;
    db.settings[pid] = s; save(); return view(me, pid);
  }

  async function route(req, res, { m, b, me, readBody, send, fail }) {
    if (!me) return fail(res, 401, 'not a member');
    const pid = pidNow();
    try {
      if (!b && m === 'GET') return send(res, 200, view(me, pid));
      if (me.role === 'agent') return fail(res, 403, 'AI helpers do not get chat suggestions');
      const body = m === 'GET' ? {} : ((await readBody(req)) || {});
      if (b === 'prefs' && m === 'PUT') return send(res, 200, setPrefs(me, body));
      if (b === 'settings' && m === 'PUT') return send(res, 200, setSettings(me, body, pid));
      if (b === 'feedback' && m === 'POST') return send(res, 200, feedback(me, body, pid));
      if (b === 'refine' && m === 'POST') return send(res, 200, await refine(me, body));
      if (b === 'act' && m === 'POST') return send(res, 200, await act(me, body, pid));
      return fail(res, 404, 'not found');
    } catch (e) { if (!e.status) log('chatsense: ' + (e.stack || e.message)); return fail(res, e.status || 500, e.status ? e.message : 'That did not work just now.'); }
  }

  return { route, view, act, feedback, groupFor, waitingFor, requestFrom, approveWaiting };
};

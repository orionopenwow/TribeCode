// The office (feat/p10-office): a calm floor where every member of the tribe and every AI helper has a desk, and the
// screen at each desk says what they are doing right now, from what the tribe already shows (presence, the place
// someone has open, an agent's last tool step, its claimed files, the task board). Idea from the owner's own MIT
// project Vanilla Agents (desks with live screens, a fire to think at, a quest board), written fresh for TribeCode:
// no art, code or scene from it.
//
// The desks are always there: they are the top of Agents & office (app/ui/agentsoffice.js) as a calm desk list. "on" is
// the pixel floor (Office Space), on by default for every tribe (feat/p13-office): the host or an admin can turn it off
// (Settings › Tribe & admin › The office; stored as floorOff, so tribes from before the switch flipped are on too); each person can still hide the office for themselves (that lives on their device). The same file holds "agentsOff": with it
// on, agents' MCP tool calls are refused with a plain sentence until someone turns agents back on.
//
// Privacy: desks come from presenceFor(viewer), so "Show where I am" off and "Appear away" are respected, a DM is only
// ever "in messages", and nothing here carries message text, keys or tokens.
//
// Routes: GET /api/office -> { on, agentsOff, canSet, desks, board, at, layout, set, looks }, PUT /api/office { on?, agentsOff?,
// layout?, set? } (host/admin), PUT /api/office/look { look, for? } (each person their own look; an AI helper's owner, the host or an admin the helper's).
// Broadcasts { type: 'office' } when the switches, the layout, the set or a look change.
'use strict';
const LOOKS = require('../app/ui/officelooks-core.js');   // feat/office-looks: the look fields and their ranges

module.exports = function office({ store, getMembers, presenceFor, placesFor = () => ({}), agentSeen, claims, loadTasks, changeReqs, nameOf, broadcast, canSet, asksFor = () => [], inCallFor = () => [] }) {
  const FILE = 'office.json';
  // seats: who sits at which desk, given once and kept (a new person never moves anyone): { memberId: 0, 1, 2… }
  const read = () => { try { const v = store.readJSON(FILE, {}); return { on: !v.floorOff, floorOff: !!v.floorOff, agentsOff: !!v.agentsOff, layout: v.layout || null, set: typeof v.set === 'string' ? v.set : 'office', looks: v.looks && typeof v.looks === 'object' ? v.looks : {}, seats: v.seats && typeof v.seats === 'object' ? v.seats : {} }; } catch { return { on: true, floorOff: false, agentsOff: false, layout: null, set: 'office', looks: {}, seats: {} }; } };
  let cfg = read();
  const save = (what = 'switches') => { store.writeJSON(FILE, cfg); broadcast({ type: 'office', on: cfg.on, agentsOff: cfg.agentsOff, what }); };

  // ---------- pass 11 Office Space: a checked layout and checked looks (never trust what a page sends) ----------
  // v1 (pass 11): pieces drawn in code. v2 (pass 11b): Pixel Agents furniture ids (DESK, PC, SOFA...) and floor kinds.
  const ITEMS = new Set(['desk', 'plant', 'board', 'sofa', 'think', 'coffee', 'table', 'shelf', 'lamp', 'rug']);
  const FURN = /^[A-Z][A-Z0-9_]{1,31}$/;
  const TILES = new Set(['floor', 'wall', 'carpet', 'wood', 'tile', 'stone', 'void']);
  const short = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, '').slice(0, n);
  function cleanLayout(L) {
    if (!L || typeof L !== 'object') return null;
    const w = Math.max(10, Math.min(40, L.w | 0)), h = Math.max(8, Math.min(28, L.h | 0));
    const tiles = Array.isArray(L.tiles) ? L.tiles.slice(0, w * h).map(t => (TILES.has(t) ? t : 'floor')) : [];
    while (tiles.length < w * h) tiles.push('floor');
    const v = L.v === 2 ? 2 : 1, known = t => (v === 2 ? FURN.test(t) : ITEMS.has(t));
    const items = (Array.isArray(L.items) ? L.items : []).slice(0, 240).filter(i => i && typeof i.t === 'string' && known(i.t)).map(i => ({ t: i.t, x: Math.max(0, Math.min(w - 1, i.x | 0)), y: Math.max(0, Math.min(h - 1, i.y | 0)), r: [0, 1, 2, 3].includes(i.r | 0) ? i.r | 0 : 0, ...((v === 2 || i.t === 'desk') && i.who ? { who: short(i.who, 40) } : {}) }));
    const areas = (Array.isArray(L.areas) ? L.areas : []).slice(0, 12).map(a => ({ name: short(a && a.name, 32), x: Math.max(0, a.x | 0), y: Math.max(0, a.y | 0), w: Math.max(1, Math.min(w, a.w | 0)), h: Math.max(1, Math.min(h, a.h | 0)), ...(['work', 'lounge', 'meet', 'files', 'door', 'kitchen', 'board'].includes(a && a.k) ? { k: a.k } : {}) })).filter(a => a.name);   // ofx: a room's kind (what walking into it offers)
    return { v, w, h, tiles, items, areas };
  }
  // A look: v2 fields from app/ui/officelooks-core.js (the creator, the floor and this check share them). A v1 look (no v,
  // pass 11b's numbers) is checked against its old ranges, then read into v2.
  const OLD = { body: 2, skin: 4, hair: 14, hairColor: 18, top: 5, topColor: 17, pants: 7, pantsColor: 17, shoes: 2, shoesColor: 17,
    jacket: 6, jacketColor: 17, full: 5, fullColor: 17, beard: 6, hat: 4, hatColor: 17, acc: 8, accColor: 10 };
  const inRange = (o, ranges) => { const out = {}; for (const [k, n] of Object.entries(ranges)) if (Number.isInteger(o[k]) && o[k] >= 0 && o[k] < n) out[k] = o[k]; return out; };
  function cleanLook(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    const src = o.v === 2 ? o : LOOKS.migrate(inRange(o, OLD));
    const out = inRange(src, LOOKS.FIELDS); delete out.v;
    return Object.keys(out).length ? { v: 2, ...out } : null;
  }
  const lookOf = id => cfg.looks[id] || null;
  // A desk for everyone, given the first time they show up and kept: the lowest free number (people who left free theirs).
  let seatsDirty = false;
  function seatOf(id) {
    if (Number.isInteger(cfg.seats[id])) return cfg.seats[id];
    const known = new Set((getMembers() || []).filter(m => !m.removed).map(m => m.id));
    for (const k of Object.keys(cfg.seats)) if (!known.has(k)) delete cfg.seats[k];
    const used = new Set(Object.values(cfg.seats)); let n = 0; while (used.has(n)) n++;
    cfg.seats[id] = n; seatsDirty = true; return n;
  }

  const THINK_MS = 25_000;   // an agent online with no tool step for this long is thinking (at the fire)
  const HANDED_MS = 90_000;  // a task finished in this window: the person walks to the board
  const iso = t => (t ? new Date(t).toISOString() : null);

  // Plain words for what an agent's last step was ("using claim file" -> "Claiming a file").
  const STEP = {
    claim_file: 'Claiming a file', release_file: 'Letting a file go', my_lane: 'Checking its lane', tribe_overview: 'Reading the tribe\'s plan',
    list_tasks: 'Looking at the task board', update_task: 'Updating a task', create_task: 'Adding a task', post_chat: 'Writing in #agents',
    read_doc: 'Reading a doc', write_doc: 'Writing a doc', request_review: 'Asking for a review', request_approval: 'Asking for your OK', site_read: 'Reading the website', site_propose: 'Suggesting website changes',
    app_read: 'Reading the app', app_propose: 'Suggesting app changes', connected: 'Just connected',
  };
  const stepText = where => {
    if (!where) return '';
    const m = /^using (.+)$/.exec(where); if (!m) return String(where).slice(0, 80);
    const k = m[1].replace(/ /g, '_'); return STEP[k] || `Using ${m[1]}`;
  };

  const seen0 = id => (agentSeen && agentSeen.get ? agentSeen.get(id) : null);
  // What the character does at its desk: type (writing, claiming, updating), read (reading, listing, overview) or idle.
  const actOf = where => { const w = String(where || ''); if (/claim|update|create|write|post|propose|release/.test(w)) return 'type'; if (/read|list|overview|lane|search/.test(w)) return 'read'; return 'idle'; };
  function desks(me) {
    const now = Date.now();
    const pres = presenceFor(me) || [];
    const places = (() => { try { return placesFor(me) || {}; } catch { return {}; } })();   // the place each person has open (presence.js), as this viewer may see it
    const byId = new Map((getMembers() || []).map(m => [m.id, m]));
    const tasks = (() => { try { return loadTasks() || []; } catch { return []; } })();
    const cl = (() => { try { return claims.list() || []; } catch { return []; } })();
    const inCall = new Set((() => { try { return inCallFor(me) || []; } catch { return []; } })());
    const out = [];
    for (const p of pres) {
      const m = byId.get(p.id) || p;
      if (m.removed || p.role === 'spectator') continue;
      const agent = p.role === 'agent';
      const mine = tasks.filter(t => t.assignee === p.id);
      const doing = mine.find(t => t.status === 'doing') || null;
      const done = mine.filter(t => t.status === 'done' && t.updated && now - Date.parse(t.updated) < HANDED_MS)[0] || null;
      const files = cl.filter(c => c.by === p.id).map(c => c.path).slice(0, 3);
      const d = { id: p.id, name: p.name, color: p.color || null, kind: agent ? 'agent' : 'person', agentKind: p.agentKind || null,
        online: !!p.online, away: !!(p.away || p.idle), paused: !!p.paused, where: p.role === 'agent' ? null : (places[p.id] || null), since: p.since || null,
        task: doing ? { id: doing.id, title: String(doing.title || '').slice(0, 90) } : null, files, lines: [], spot: 'desk', state: 'off', look: lookOf(p.id), owner: agent ? (m.owner || null) : null, ownerName: agent && m.owner ? nameOf(m.owner) : null,
        seat: seatOf(p.id), inCall: !agent && !!p.online && inCall.has(p.id) };
      if (agent) { try { d.asks = (asksFor(p.id, me) || []).slice(0, 3).map(a => ({ id: a.id, title: String(a.title || '').slice(0, 90), canDecide: !!a.canDecide })); } catch { d.asks = []; } if (d.asks.length) d.bubble = 'ask'; }
      if (agent && seen0(p.id)) d.act = actOf(seen0(p.id).where);
      if (!agent && done) d.bubble = 'done';
      if (agent) {
        const seen = seen0(p.id);
        const step = seen ? stepText(seen.where) : '';
        d.lastStep = seen ? iso(seen.at) : null;
        if (!p.online) { d.state = 'off'; d.spot = 'desk'; }
        else if (p.paused) { d.state = 'away'; d.spot = 'lounge'; d.lines.push('Paused'); }
        else {
          d.state = 'active';
          if (done) { d.spot = 'board'; d.bubble = d.bubble || 'done'; d.lines.push(`Handed in: ${String(done.title || '').slice(0, 60)}`); }
          else if (seen && now - seen.at > THINK_MS) { d.spot = 'think'; d.lines.push('Thinking…'); }
          else if (!doing && !files.length && (!seen || /connected|overview|lane/.test(seen.where || ''))) d.spot = 'lounge';
          if (step && d.spot !== 'board') d.lines.push(step);
          if (doing) d.lines.push(`Task: ${d.task.title}`);
          if (files.length) d.lines.push(`Files: ${files.join(', ')}`);
          if (p.doing && !d.lines.includes(p.doing)) d.lines.push(String(p.doing).slice(0, 90));
        }
      } else {
        if (!p.online) d.state = 'off';
        else if (d.away) { d.state = 'away'; d.spot = 'lounge'; }
        else {
          d.state = 'active';
          if (d.inCall) { d.spot = 'meet'; d.lines.push('In a call'); }
          else if (done) { d.spot = 'board'; d.lines.push(`Finished: ${String(done.title || '').slice(0, 60)}`); }
          else if (!p.where) d.spot = 'lounge';
          if (doing) d.lines.push(`Task: ${d.task.title}`);
          if (files.length) d.lines.push(`Files: ${files.join(', ')}`);
        }
      }
      d.lines = d.lines.slice(0, 4);
      out.push(d);
    }
    if (seatsDirty) { seatsDirty = false; try { store.writeJSON(FILE, cfg); } catch {} }
    // people first (by name), then agents; each keeps its own desk (seat), so nobody moves when someone joins
    out.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'person' ? -1 : 1) || String(a.name).localeCompare(String(b.name)));
    return out;
  }

  function board(me) {
    const tasks = (() => { try { return loadTasks() || []; } catch { return []; } })();
    const open = tasks.filter(t => t.status !== 'done' && !t.archived);
    let waiting = 0;
    try { waiting = (changeReqs ? changeReqs(me) : []).filter(r => r.status === 'open' || r.status === 'waiting' || r.status === 'pending').length; } catch {}
    return {
      todo: open.filter(t => t.status !== 'doing').length, doing: open.filter(t => t.status === 'doing').length, requests: waiting,
      top: open.slice(0, 4).map(t => ({ id: t.id, title: String(t.title || '').slice(0, 60), who: t.assignee ? nameOf(t.assignee) : null, status: t.status || 'todo' })),
    };
  }

  // Agents off: a plain refusal for every MCP tool call (the gate in server/index.js asks this).
  const refuse = () => (cfg.agentsOff ? 'Agents are turned off in this tribe right now. Someone in the tribe can turn them back on in Agents & office.' : null);

  async function route(req, res, { m, b: sub, me, send, fail, readBody }) {
    if (!me) return fail(res, 401, 'not a member of this tribe');
    if (sub === 'look') {   // each person sets their own look; an AI helper's owner (or the host or an admin) sets the helper's
      if (m !== 'PUT' && m !== 'POST') return fail(res, 405, 'method not allowed');
      const body = (await readBody(req)) || {};
      let who = me.id;
      if (body.for && body.for !== me.id) {
        const t = (getMembers() || []).find(x => x.id === body.for);
        if (!t || t.removed || t.role !== 'agent') return fail(res, 404, 'no AI helper with that id');
        if (t.owner !== me.id && !canSet(me)) return fail(res, 403, 'only its owner can change its look');
        who = t.id;
      } else if (me.role === 'agent' || me.role === 'spectator') return fail(res, 403, 'people choose their own look');
      const look = body.look === null ? null : cleanLook(body.look);
      if (look) cfg.looks[who] = look; else delete cfg.looks[who];
      save('look');
      return send(res, 200, { look: lookOf(who), for: who });
    }
    if (sub) return fail(res, 404, 'not found');
    if (m === 'GET') {
      const allowed = !!canSet(me);
      return send(res, 200, { on: cfg.on, agentsOff: cfg.agentsOff, canSet: allowed, desks: desks(me), board: board(me), at: new Date().toISOString(),
        layout: cfg.on ? cfg.layout : null, set: cfg.set, me: me.id, myLook: lookOf(me.id) });
    }
    if (m === 'PUT' || m === 'POST') {
      if (!canSet(me)) return fail(res, 403, 'only the host or an admin can change this');
      const b = (await readBody(req)) || {};
      let what = 'switches';
      if (typeof b.on === 'boolean') { cfg.on = b.on; cfg.floorOff = !b.on; }
      if (typeof b.agentsOff === 'boolean') cfg.agentsOff = b.agentsOff;
      if ('layout' in b) { cfg.layout = b.layout === null ? null : cleanLayout(b.layout); what = 'layout'; }
      if (typeof b.set === 'string' && /^[a-z0-9-]{2,32}$/.test(b.set)) { cfg.set = b.set; what = 'set'; }
      save(what);
      return send(res, 200, { on: cfg.on, agentsOff: cfg.agentsOff, layout: cfg.layout, set: cfg.set });
    }
    return fail(res, 405, 'method not allowed');
  }

  return { route, refuse, state: () => ({ on: cfg.on, agentsOff: cfg.agentsOff, set: cfg.set }), desks, board, cleanLayout, cleanLook };
};

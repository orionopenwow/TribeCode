// Design Studio's side panel, the host's part (feat/studioai, docs/STUDIO-AI-RESEARCH.md, app/ui/studioai.js).
// The panel has one "Talk to" switch: Flint (built in, in the browser), your own AI, and Group (the tribe's chat).
// This file keeps what the browser can't know alone:
//
//   AIs here     An AI helper that reads or proposes a design over MCP (app_read, app_propose, site_read …) counts as
//                "in this design" for 5 minutes, so everyone sees it beside the people (with its picture, colour and
//                an AI tag). While it works on its person's ask it says what it is looking at ("Home screen").
//   Your AI      POST …/ask puts your message in "You and <AI>" (server/agentyoke.js) with a design field: which design,
//                the screen or page, the selected part and a short outline. Only the AI's own person can send: nobody
//                spends another person's AI. Its work comes back as a proposal (server/changereq.js) that a person applies.
//   History      one short line per change, newest last: "Pixel changed the look", "Maya added a screen". People's lines
//                come from the panel (Flint's edits); AI lines come from applied proposals (onApplied in changereq.js).
//   Group        the project's #design channel, made the first time someone opens Group. An ordinary channel, so the
//                same messages show in Messages; @flint and @<AI> work there as in any channel.
//
// HTTP (members of the project; tool = app | site | motion)
//   GET  /api/studio/<pid>/<tool>          { ais, history, mine, group }   mine: your own AI helpers with their state
//   POST /api/studio/<pid>/<tool>/event    { text }                         a history line by you (people only)
//   POST /api/studio/<pid>/<tool>/ask      { agent?, text, context }        to your own AI -> { message, running }
//   POST /api/studio/<pid>/<tool>/group    -> { channel: { id, name } }     #design, made when first needed
// Live: { type: 'studio', project, tool, ais?, history? } to everyone (the panels redraw).
// Stored: .tribe/studio/<pid>.json (the last 80 history lines). Nothing here is secret; no AI runs here.
'use strict';
const fs = require('node:fs');

const TOOLS = ['app', 'site', 'motion'];
const HERE_MS = 5 * 60_000, WORK_MS = 15 * 60_000, KEEP = 80;
const TOOL_OF = n => (/^app_/.test(n) ? 'app' : /^site_/.test(n) ? 'site' : /^motion_/.test(n) ? 'motion' : null);

module.exports = function studioAI({ base, P, getMembers, broadcast = () => {}, yoke = null, chans = null, isRunning = () => false, now = () => Date.now(), log = () => {} }) {
  const member = id => getMembers().find(m => m.id === id) || null;
  const isAgent = m => !!m && m.role === 'agent';
  const short = ag => String((ag && ag.name) || 'AI').replace(/^.+?['’]s\s+/, '').split(' · ')[0] || 'AI';
  const clip = (t, n) => String(t == null ? '' : t).replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  const err = (status, msg) => Object.assign(new Error(msg), { status });
  const safe = pid => String(pid).replace(/[^\w-]/g, '_');
  const file = pid => `.tribe/studio/${safe(pid)}.json`;

  // ---------- AIs in a design ----------
  const here = new Map();   // `${pid}|${tool}` -> Map(agentId -> { at, where, working })
  const k = (pid, tool) => `${pid}|${tool}`;
  function aisOf(pid, tool) {
    const m = here.get(k(pid, tool)); if (!m) return [];
    const t = now(), out = [];
    for (const [id, x] of m) {
      const ag = member(id);
      if (!ag || ag.removed || (t - x.at > HERE_MS && !(x.working && t - x.working < WORK_MS))) { m.delete(id); continue; }
      const o = member(ag.owner);
      out.push({ id, name: ag.name, short: short(ag), color: ag.color || null, owner: ag.owner || null, ownerName: o ? o.name : '', where: x.where || '', working: !!(x.working && t - x.working < WORK_MS), running: !!isRunning(id) });
    }
    return out;
  }
  const tell = (pid, tool, extra) => { try { broadcast({ type: 'studio', project: pid, tool, ais: aisOf(pid, tool), ...(extra || {}) }); } catch {} };
  function mark(pid, tool, ag, patch) {
    if (!pid || !TOOLS.includes(tool) || !ag) return;
    const key = k(pid, tool), m = here.get(key) || new Map(); here.set(key, m);
    m.set(ag.id, { ...(m.get(ag.id) || {}), at: now(), ...patch });
    tell(pid, tool);
  }
  // every MCP tool call (server/mcp.js, beside agentyoke's after()): reading or proposing a design puts the AI in it
  function toolCall(me, name, args, out) {
    if (!isAgent(me)) return;
    const a = args || {};
    if (name === 'reply_owner') { for (const [key, m] of here) { const x = m.get(me.id); if (x && x.working) { x.working = 0; const [pid, tool] = key.split('|'); tell(pid, tool); } } return; }
    const tool = TOOL_OF(String(name || '')); if (!tool) return;
    let pid = a.project; try { pid = pid || P.current() || P.defaultId(); } catch {}
    if (!pid || !P.get(pid)) return;
    const done = /_propose$|_write$/.test(name) && !(out && out.isError) && !a.dry_run;
    mark(pid, tool, me, done ? { working: 0 } : {});
  }

  // ---------- history ----------
  const load = pid => { const l = base.readJSON(file(pid), []); return Array.isArray(l) ? l : []; };
  function view(x) {
    const by = member(x.by), ai = x.ai ? member(x.ai) : null, o = ai ? member(ai.owner) : null;
    return { id: x.id, tool: x.tool, at: x.at, text: x.text, by: x.by, byName: by ? by.name : 'someone', ...(x.ai ? { ai: x.ai, aiName: ai ? short(ai) : 'An AI helper', ownerName: o ? o.name : '' } : {}) };
  }
  function add(pid, tool, entry) {
    if (!pid || !TOOLS.includes(tool)) return null;
    const l = load(pid), t = now();
    const last = l[l.length - 1];
    if (last && last.tool === tool && last.by === entry.by && (last.ai || null) === (entry.ai || null) && last.text === entry.text && t - Date.parse(last.at) < 10_000) return view(last);   // the same line twice: once
    const x = { id: 'h' + t.toString(36) + Math.random().toString(36).slice(2, 5), tool, at: new Date(t).toISOString(), ...entry };
    l.push(x);
    try { fs.mkdirSync(base.p('.tribe/studio'), { recursive: true }); base.writeJSON(file(pid), l.slice(-KEEP)); } catch (e) { log(`studio history: ${e.message}`); }
    try { broadcast({ type: 'studio', project: pid, tool, history: view(x) }); } catch {}
    return view(x);
  }
  const lower = s => { s = clip(s, 140).replace(/[.!]+$/, ''); return /^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s; };
  const WHAT = { app: 'the app', site: 'the website', motion: 'a motion graphic', launch: 'the store page' };
  // an applied change (server/changereq.js): a proposal someone approved, or a suggestion sent by someone who may
  function applied(x) {
    if (!x || !TOOLS.includes(x.tool)) return;
    const first = (x.summary || []).find(Boolean), n = (x.summary || []).filter(Boolean).length;
    const text = first ? lower(first) + (n > 1 ? ` (+${n - 1} more)` : '') : `changed ${WHAT[x.tool]}`;
    add(x.project, x.tool, { by: x.by, ...(x.agent ? { ai: x.agent } : {}), ...(x.approver && x.approver !== x.by ? { ok: x.approver } : {}), text });
    if (x.agent) { const m = here.get(k(x.project, x.tool)); if (m && m.get(x.agent)) { m.get(x.agent).working = 0; tell(x.project, x.tool); } }
  }

  // ---------- your own AI ----------
  const mineOf = (me, pid, tool) => getMembers().filter(m => isAgent(m) && m.owner === me.id && !m.removed && (m.tokenHash || m.invited)).map(ag => {
    const x = (here.get(k(pid, tool)) || new Map()).get(ag.id) || {};
    return { id: ag.id, name: ag.name, short: short(ag), color: ag.color || null, running: !!isRunning(ag.id), working: !!(x.working && now() - x.working < WORK_MS), where: x.where || '' };
  });
  function cleanContext(c, pid, tool) {
    c = c && typeof c === 'object' ? c : {};
    const p = P.get(pid) || {};
    return { tool, project: pid, projectName: clip(p.name, 80), name: clip(c.name, 80), where: clip(c.where, 80), selected: clip(c.selected, 120), summary: String(c.summary == null ? '' : c.summary).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').slice(0, 900),
      read: tool === 'app' ? 'app_read (detail "summary", or screen) then app_propose' : tool === 'site' ? 'site_read then site_propose' : 'motion_read then motion_write' };
  }
  function ask(me, pid, tool, body) {
    if (!me || isAgent(me)) throw err(403, 'people only');
    if (me.role === 'spectator') throw err(403, 'people who only watch can’t send work to an AI');
    const text = clip(body.text, 2000); if (!text) throw err(400, 'Type a message first.');
    const helpers = mineOf(me, pid, tool), want = body.agent ? String(body.agent) : '';
    const pick = want ? helpers.find(h => h.id === want) : helpers[0];
    if (!pick) throw err(want ? 404 : 409, want ? 'That AI is not yours. Ask its person in Group instead.' : 'You have no AI helper yet. Bring yours from the invite sheet.');
    if (!yoke || !yoke.add) throw err(503, 'Your AI’s thread is not available here.');
    const ag = member(pick.id), design = cleanContext(body.context, pid, tool);
    const message = yoke.add(ag, { by: 'owner', text, design });
    mark(pid, tool, ag, { where: design.where || design.name || '', working: now() });
    return { message, running: !!isRunning(ag.id), agent: pick.id };
  }

  // ---------- HTTP ----------
  async function route(req, res, { m, b: pid, c: tool, parts = [], me, readBody, send, fail }) {
    if (!me) return fail(res, 401, 'not a member of this tribe');
    try {
      if (!pid || !P.get(pid) || (P.canSee && !P.canSee(me, pid))) throw err(404, 'project not found');
      if (!TOOLS.includes(tool)) throw err(404, 'not found');
      const act = parts[3];
      if (!act && m === 'GET') {
        let group = null; try { const id = chans && chans.resolve ? chans.resolve(pid, 'design') : null; if (id && id !== 'general') group = { id, name: 'design' }; } catch {}
        return send(res, 200, { ais: aisOf(pid, tool), history: load(pid).filter(x => x.tool === tool).slice(-12).map(view), mine: isAgent(me) ? [] : mineOf(me, pid, tool), group });
      }
      if (act === 'event' && m === 'POST') {
        if (isAgent(me) || me.role === 'spectator') throw err(403, 'people only');
        const body = await readBody(req, 16 * 1024), text = clip(body.text, 140).replace(/[.!]+$/, '');
        if (!text) throw err(400, 'say what changed');
        return send(res, 200, { entry: add(pid, tool, { by: me.id, text: lower(text) }) });
      }
      if (act === 'ask' && m === 'POST') { const body = await readBody(req, 64 * 1024); return send(res, 200, ask(me, pid, tool, body)); }
      if (act === 'group' && m === 'POST') {
        if (!chans || !chans.ensure) throw err(503, 'channels are not available here');
        const ch = chans.ensure(pid, 'design', 'Design Studio: what to change, and why'); if (!ch) throw err(409, 'This project has too many channels for #design.');
        return send(res, 200, { channel: { id: ch.id, name: ch.name } });
      }
      throw err(404, 'not found');
    } catch (e) { return fail(res, e.status || 400, e.message); }
  }

  return { route, toolCall, applied, add, ask, aisOf, mark, TOOLS };
};

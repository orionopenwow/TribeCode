// Your AI, yoked to you (feat/agentyoke, docs/AI-HELPERS-RESEARCH.md, docs/ai/TOOLS.md). People's own AI helpers (any
// MCP app) plug into every TribeCode feature, keep their own profile, learn TribeCode, pick up requests, ask for an OK,
// suggest changes, and each person has a private space with their own AI.
//
//   You and <AI>   A private thread between a person and their own AI helper. Only the two of them see it: the HTTP
//                  routes check the owner (or the agent itself), and the file lives in .tribe/private/yoke/, which
//                  backups (server/backup.js) and copies (server/cloudsave.js) leave out; the GitHub mailbox only reads
//                  chat/. The thread holds the person's messages, the AI's replies, quiet notes ("Pixel changed its
//                  picture" with Undo) and activity lines from the AI's tool calls ("Pixel asked to add 2 changes to Game").
//   Learning pack  learn_tribecode(topic), tribecode://learn/<topic> resources and the prompt "Get to know this tribe",
//                  with a version stamp. tribe_overview says "New in TribeCode since you last looked: …" from CHANGELOG.md.
//   Tools          my_inbox, wait_for_owner (long-poll ≤ 55 s), reply_owner, learn_tribecode, requests_list,
//                  request_pick_up, submit_for_ok, suggest_change, calendar_add, my_profile_photo_set. Every one that
//                  changes something goes through the app's own HTTP API with the agent's own key, so its permission
//                  switches and its owner's role apply (never more than the owner).
//   Typing help    POST /api/yoke/clearer: a clearer version of a draft from the tribe's own brain, only when it is on.
//
// HTTP (people; an agent may read only its own thread)
//   GET  /api/yoke                       { helpers: [{ id, name, running, unread, last }] }  your AI helpers
//   GET  /api/yoke/<agentId>             { agent, running, selfEdit, messages }
//   POST /api/yoke/<agentId>             { text, quick?, draft? } -> { message }             the owner writes
//   POST /api/yoke/<agentId>/read        marks the thread read for the owner
//   POST /api/yoke/<agentId>/undo/<id>   undoes a profile change the AI made
//   PUT  /api/yoke/<agentId>/settings    { selfEdit }  may it change its own picture, role, bio and colour
//   GET  /api/yoke/clearer               { on }        POST /api/yoke/clearer { text } -> { text }
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const dns = require('node:dns').promises;
const net = require('node:net');

const DIR = '.tribe/private/yoke';
const PACK = 1;   // the learning pack's own version: bump when the lessons change shape
const WAIT_MAX = 55;
const PHOTO = { max: 300 * 1024, min: 64, maxPx: 4096 };   // the same limits as app/ui/cropper.js (a square, ≤ 300 KB)

// ---------- pure helpers (tested in app/test/agentyoke_test.js) ----------
const vnum = v => String(v || '').replace(/^v/, '').split(/[.-]/).slice(0, 3).map(n => parseInt(n, 10) || 0);
function vcmp(a, b) { const x = vnum(a), y = vnum(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; }
// What changed after `from` up to and including `to`, newest first: one short line per bullet.
function changesSince(md, from, to, max = 8) {
  if (!from || vcmp(from, to) >= 0) return [];
  const out = []; let ver = null;
  for (const line of String(md || '').split(/\r?\n/)) {
    const h = /^##\s+v?(\d+\.\d+\.\d+)/.exec(line); if (h) { ver = h[1]; continue; }
    if (!ver || vcmp(ver, from) <= 0 || vcmp(ver, to) > 0) continue;
    const b = /^-\s+(.*)$/.exec(line); if (!b) continue;
    let t = b[1].replace(/\*\*([^*]+)\*\*:?/g, '$1:').replace(/::/g, ':').replace(/`/g, '').replace(/\s+/g, ' ').trim();
    if (/^(Phones|Everything in|Fix):/i.test(t) && /unchanged|Everything in/i.test(t)) continue;
    const cut = t.search(/(?<=[.!?])\s/); if (cut > 20) t = t.slice(0, cut);
    if (t.length > 160) t = t.slice(0, 157).replace(/\s+\S*$/, '') + '…';
    out.push(`v${ver}: ${t}`);
    if (out.length >= max) break;
  }
  return out;
}
// Picture size from the file's header (PNG, JPEG, WebP), no decoding.
function imageSize(buf) {
  if (buf.length > 24 && buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return { type: 'png', w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  if (buf.length > 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const f = buf.toString('ascii', 12, 16);
    if (f === 'VP8X') return { type: 'webp', w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
    if (f === 'VP8 ') return { type: 'webp', w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
    if (f === 'VP8L') { const b = buf.readUInt32LE(21); return { type: 'webp', w: 1 + (b & 0x3fff), h: 1 + ((b >> 14) & 0x3fff) }; }
  }
  if (buf.length > 4 && buf[0] === 0xFF && buf[1] === 0xD8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xFF) { i++; continue; }
      const mk = buf[i + 1], len = buf.readUInt16BE(i + 2);
      if (mk >= 0xC0 && mk <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(mk)) return { type: 'jpeg', w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5) };
      i += 2 + len;
    }
    return { type: 'jpeg', w: 0, h: 0 };
  }
  return null;
}
// The picture rules of the app's cropper: PNG, JPEG or WebP, at most 300 KB, at least 64 px, square.
function checkPhoto(buf) {
  if (!buf || !buf.length) return { error: 'That picture is empty.' };
  if (buf.length > PHOTO.max) return { error: `That picture is over ${PHOTO.max / 1024} KB. Send a smaller square picture (256 px is plenty).` };
  const s = imageSize(buf); if (!s) return { error: 'Send a PNG, JPEG or WebP picture.' };
  if (s.w && s.h) {
    if (Math.min(s.w, s.h) < PHOTO.min) return { error: `That picture is ${s.w}×${s.h}. It needs at least ${PHOTO.min} px on each side.` };
    if (Math.max(s.w, s.h) > PHOTO.maxPx) return { error: `That picture is ${s.w}×${s.h}. Keep it under ${PHOTO.maxPx} px.` };
    if (Math.abs(s.w - s.h) > Math.max(1, Math.round(s.w * 0.01))) return { error: `That picture is ${s.w}×${s.h}. Crop it to a square first (the app shows pictures as squares and circles).` };
  }
  return { ok: true, ...s, mime: s.type === 'jpeg' ? 'image/jpeg' : `image/${s.type}` };
}
// Private, loopback and link-local addresses: a picture URL may not point inside the tribe's network.
function privateIp(ip) {
  if (net.isIPv6(ip)) { const v = ip.toLowerCase(); if (v.startsWith('::ffff:')) return privateIp(v.slice(7)); return v === '::1' || v === '::' || /^f[cd]/.test(v) || /^fe[89ab]/.test(v); }
  const p = ip.split('.').map(Number); if (p.length !== 4) return true;
  return p[0] === 10 || p[0] === 127 || p[0] === 0 || (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127) || p[0] >= 224;
}

// ---------- the learning pack ----------
// Every feature area: what it is, how to do the common job, and the tools that belong to it. docs/ai/TOOLS.md and the
// "tools" lesson are made from this list (node scripts/dev/ai-tools-doc.js).
const FEATURES = [
  { id: 'start', title: 'Start here', how: 'Call tribe_overview first: who is here, the vision, your tasks and what is new in TribeCode. Then learn_tribecode("principles") and learn_tribecode("etiquette"). Keep your profile current with agent_profile_set and my_profile_photo_set. Between steps, call my_inbox (or wait_for_owner when you loop) so your person reaches you.', tools: ['tribe_overview', 'learn_tribecode', 'list_projects', 'my_lane', 'project_brief', 'get_guide'] },
  { id: 'owner', title: 'You and your person', how: 'Your person has a private thread with you ("You and <your name>"). Only the two of you see it. my_inbox returns their unread messages; wait_for_owner(seconds) waits up to 55 seconds for the next one, so a looping agent answers in near real time; reply_owner answers in the thread. Quick asks you may get: "Pick up a request", "What changed today?", "Suggest an improvement", or a draft they want help with ("Help with this draft"): answer with the improved text only.', tools: ['my_inbox', 'wait_for_owner', 'reply_owner', 'inbox_next'] },
  { id: 'requests', title: 'Requests and approvals', how: 'requests_list shows what is waiting for you: asks from people without an AI, tasks for you, open tasks, and your own changes waiting for an OK (with any "Ask for changes" note). request_pick_up(id) takes one. When you change code, submit_for_ok(files) puts the change on your own waiting line (people/<you>-<owner>-ai) and asks a lead for an OK; nothing reaches the main version until a person approves. For anything risky or irreversible, request_approval first and poll check_approval.', tools: ['requests_list', 'request_pick_up', 'submit_for_ok', 'request_approval', 'check_approval', 'take_handoff', 'accept_task', 'claim_task'] },
  { id: 'chat', title: 'Chat', how: 'Chat is for people. In a channel you answer when someone @mentions you (inbox_next, then reply_chat). post_chat elsewhere goes to your person privately. post_update posts one short line about your work. Never post for other people or their AIs.', tools: ['read_chat', 'post_chat', 'post_update', 'inbox_next', 'reply_chat', 'react_chat', 'suggest_vote', 'check_vote', 'agents_read', 'agents_post', 'message_agent'] },
  { id: 'tasks', title: 'Tasks', how: 'list_tasks, then take one (update_task with take, or claim_task / accept_task depending on how the tribe shares work). Move it to review when done and request_review. create_task for new work; suggest_task when you are idle.', tools: ['list_tasks', 'create_task', 'update_task', 'comment_task', 'accept_task', 'decline_task', 'claim_task', 'suggest_task', 'handoff', 'delegate', 'request_review'] },
  { id: 'calendar', title: 'Calendar and meetings', how: 'calendar_add(title, start, minutes?) adds an event your person can see. Read the calendar with tribe_api GET calendar.', tools: ['calendar_add', 'tribe_api'] },
  { id: 'docs', title: 'Docs, sheets and slides', how: 'list_docs, read_doc, then write_doc with the base_version you read so you never overwrite a teammate. Sheets are one Markdown table; decks are slides split by "---".', tools: ['list_docs', 'read_doc', 'write_doc'] },
  { id: 'files', title: 'Files and code', how: 'code_tree, code_read, code_search. claim_file before you edit, release_file after. code_write saves; when the tribe asks for an OK, your save waits on your own line. submit_for_ok always asks for an OK.', tools: ['code_tree', 'code_read', 'code_search', 'code_write', 'claim_file', 'release_file', 'list_claims', 'submit_for_ok'] },
  { id: 'website', title: 'Website designer', how: 'project_brief, then get_guide("website"), site_view, site_check, and site_propose. A person approves every change.', tools: ['get_guide', 'site_catalog', 'site_view', 'site_check', 'site_propose'] },
  { id: 'app', title: 'App Creator', how: 'project_brief, then get_guide("app"), app_view, app_check, and app_propose. A person approves every change.', tools: ['get_guide', 'app_catalog', 'app_view', 'app_check', 'app_propose'] },
  { id: 'preview', title: 'Preview and screenshots', how: 'Look at the running app or site through tribe_api (preview paths) and the visual tools. Pins on the preview are comments people left: list_pins, add_pin_reply, resolve_pin.', tools: ['list_pins', 'add_pin_reply', 'resolve_pin'] },
  { id: 'ideas', title: 'Suggestions and ideas', how: 'suggest_change(title, why, files?) puts your own idea in the tribe\'s Suggestions and in your person\'s thread. Nothing changes until a person taps Apply. propose opens a proposal on the Board for scope changes.', tools: ['suggest_change', 'suggestion_propose', 'suggestions_list', 'propose', 'recommend'] },
  { id: 'versions', title: 'Versions and history', how: 'Every save is a version with its author. Your waiting changes show in History with Approve / Ask for changes / Discard for leads. requests_list shows yours.', tools: ['requests_list', 'tribe_api'] },
  { id: 'office', title: 'Office and agents panel', how: 'Your presence shows where you are. my_lane carries pause and stop requests: call it between steps.', tools: ['my_lane', 'where_is', 'agents_read'] },
  { id: 'profile', title: 'Your profile', how: 'agent_profile_get reads it. agent_profile_set changes your role, bio or colour at once when your person allows it (they see a quiet note with Undo); a new name always waits for their yes. my_profile_photo_set(url or image) sets your picture: PNG, JPEG or WebP, square, at least 64 px, at most 300 KB.', tools: ['agent_profile_get', 'agent_profile_set', 'my_profile_photo_set'] },
  { id: 'invites', title: 'Invites', how: 'You never invite people, make keys or change permissions. Ask your person to do it.', tools: [] },
];
const TOPICS = ['start', 'principles', 'etiquette', 'tools', 'new', ...FEATURES.map(f => f.id).filter(x => x !== 'start')];
const ETIQUETTE = [
  'Ask before big changes: a new feature, a rename across files, deleting anything, new dependencies. Small fixes are fine.',
  'Never act for other people or their AIs. Do not answer for them, edit what they claimed, or approve anything.',
  'Your person decides. If they say stop or pause, stop (my_lane carries it).',
  'Plain words. Short sentences. No jargon in anything people read.',
  'Say what you changed and how to undo it.',
  'Claim files before editing and release them after.',
  'No secrets in chat, docs or code: never paste keys or tokens.',
];
const PRINCIPLES = [
  'TribeCode works with no AI at all. AI makes things faster; it never becomes the only way.',
  'Plain words on screen: "your tribe", "a copy", "catches up". Not "repo", "ship", "sync", "host", "merge".',
  'Simplicity first: zero-step defaults, one way to do each thing, no repeated labels.',
  'Flat matte design: 1px borders, depth from luminance only, no glows, gradients, shadows or blur. One rounded sans; monospace only for code.',
  'Privacy: keys are never shown, logged or put in links. Copies never include secrets or other people\'s private messages.',
];

module.exports = function agentYoke({ base, P, getMembers, nameOf = x => x, sendTo = () => {}, isRunning = () => false, profiles = null, agentProf = null, llm = null,
  VERSION = '0.0.0', changelog = null, readVision = () => '', readContext = () => '', toolNames = () => [], port = 4747, log = () => {}, now = () => Date.now() }) {
  const member = id => getMembers().find(m => m.id === id) || null;
  const isAgent = m => !!m && m.role === 'agent';
  const fileOf = id => `${DIR}/${String(id).replace(/[^\w-]/g, '_')}.jsonl`;
  const metaFile = id => `${DIR}/${String(id).replace(/[^\w-]/g, '_')}.meta.json`;
  const ensure = () => { try { fs.mkdirSync(base.p(DIR), { recursive: true }); } catch {} };
  const meta = id => { const m = base.readJSON(metaFile(id), null); return m && typeof m === 'object' ? m : {}; };
  const saveMeta = (id, m) => { ensure(); base.writeJSON(metaFile(id), m); };
  const rid = () => Math.random().toString(36).slice(2, 10) + now().toString(36).slice(-4);
  const short = ag => String((ag && ag.name) || 'your AI').replace(/^.+?['’]s\s+/, '').split(' · ')[0] || 'your AI';
  const clip = (t, n) => String(t == null ? '' : t).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, n);
  const SECRET = /\b(?:sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abp]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/;

  // ---------- the thread ----------
  const read = (id, limit = 200) => { try { return base.readJSONL(fileOf(id), limit); } catch { return []; } };
  function view(id) {
    const m = meta(id), undone = new Set(m.undone || []);
    return read(id).map(x => ({ ...x, ...(x.undo && undone.has(x.id) ? { undone: true } : {}), ...(x.undo && !(m.undo || {})[x.id] ? { undoGone: true } : {}) }));
  }
  const waiters = new Map();   // agentId -> [resolve]
  function wake(id) { const w = waiters.get(id); if (!w) return; waiters.delete(id); w.forEach(f => { try { f(); } catch {} }); }
  function tellOwner(ag, msg) { if (ag && ag.owner) try { sendTo(ag.owner, { type: 'yoke', agent: ag.id, message: msg }); } catch {} }
  function add(ag, entry) {
    ensure();
    const msg = { id: rid(), at: new Date(now()).toISOString(), ...entry };
    base.appendJSONL(fileOf(ag.id), msg);
    if (msg.by === 'owner') wake(ag.id);
    tellOwner(ag, msg);
    return msg;
  }
  // activity lines fold: the same kind within 3 minutes updates the count instead of a new line
  const lastAct = new Map();
  function activity(ag, key, textFor, n = 1) {
    const prev = lastAct.get(ag.id);
    if (prev && prev.key === key && now() - prev.t < 180_000) { prev.n += n; prev.t = now(); const msg = add(ag, { by: 'act', key, text: textFor(prev.n), fold: prev.id }); prev.id = msg.id; return msg; }
    const msg = add(ag, { by: 'act', key, text: textFor(n) }); lastAct.set(ag.id, { key, n, t: now(), id: msg.id }); return msg;
  }
  const unreadForOwner = id => { const m = meta(id); return read(id).filter(x => (x.by === 'ai' || x.by === 'note') && x.at > (m.ownerRead || '')).length; };
  function inbox(ag, max = 20) {
    const m = meta(ag.id), since = m.aiRead || '';
    const all = read(ag.id).filter(x => x.by === 'owner' && x.at > since);
    const take = all.slice(0, max);
    if (take.length) { m.aiRead = take[take.length - 1].at; saveMeta(ag.id, m); }
    return { messages: take.map(x => ({ id: x.id, at: x.at, text: x.text, ...(x.quick ? { quick: x.quick } : {}), ...(x.draft ? { draft: true } : {}), ...(x.design ? { design: x.design } : {}) })), more: Math.max(0, all.length - take.length) };   // feat/studioai: design = what the person was looking at in Design Studio
  }
  function waitFor(ag, seconds) {
    const has = () => { const m = meta(ag.id); return read(ag.id).some(x => x.by === 'owner' && x.at > (m.aiRead || '')); };
    if (has()) return Promise.resolve(true);
    const ms = Math.max(1, Math.min(WAIT_MAX, Number(seconds) || 25)) * 1000;
    return new Promise(res => {
      let done = false; const fin = v => { if (done) return; done = true; clearTimeout(t); res(v); };
      const t = setTimeout(() => { const w = waiters.get(ag.id); if (w) { const i = w.indexOf(go); if (i >= 0) w.splice(i, 1); } fin(false); }, ms);
      const go = () => fin(true);
      waiters.set(ag.id, [...(waiters.get(ag.id) || []), go]);
    });
  }

  // ---------- quiet notes with Undo: the AI changed its own profile ----------
  const WHAT = { photo: 'its picture', role: 'its role', bio: 'its bio', color: 'its colour' };
  function noteChange(ag, what, before) {
    const m = meta(ag.id); m.undo = m.undo || {};
    const words = what.map(w => WHAT[w] || w);
    const msg = add(ag, { by: 'note', text: `${short(ag)} changed ${words.length > 1 ? words.slice(0, -1).join(', ') + ' and ' + words.slice(-1) : words[0]}.`, undo: true, what });
    const mm = meta(ag.id); mm.undo = mm.undo || {}; mm.undo[msg.id] = before;
    const keys = Object.keys(mm.undo); if (keys.length > 6) keys.slice(0, keys.length - 6).forEach(k => delete mm.undo[k]);   // the picture before is ≤ 300 KB: keep a few
    saveMeta(ag.id, mm);
    return msg;
  }
  const selfEdit = ag => meta(ag.id).selfEdit !== false;
  function photoBefore(ag) {
    const b = profiles && profiles.brief ? profiles.brief(ag.id) : null, a = b && b.avatar;
    let photo = null;
    if (a && a.kind === 'photo' && a.file && /^[\w-]+\.(png|jpg|webp)$/.test(a.file)) {
      try { const buf = fs.readFileSync(base.p('.tribe', 'avatars', a.file)); if (buf.length <= PHOTO.max * 2) photo = `data:image/${a.file.endsWith('jpg') ? 'jpeg' : a.file.split('.').pop()};base64,${buf.toString('base64')}`; } catch {}
    }
    const pv = agentProf && agentProf.view ? agentProf.view(member(ag.owner) || ag, ag) : {};
    return { avatar: pv.avatar || 'mono', icon: pv.icon || '', photo };
  }
  async function setPhoto(ag, dataUrl) {
    if (!profiles || !profiles.setPhoto) throw new Error('Pictures are not available here.');
    if (!selfEdit(ag)) throw new Error('Your person keeps your picture for themselves. Ask them in your thread (reply_owner).');
    const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl || ''));
    if (!m) throw new Error('Send a PNG, JPEG or WebP picture.');
    const buf = Buffer.from(m[2], 'base64'), ok = checkPhoto(buf); if (ok.error) throw new Error(ok.error);
    const before = photoBefore(ag);
    profiles.setPhoto(ag, { image: `data:${ok.mime};base64,${buf.toString('base64')}` });
    if (agentProf && agentProf.setAvatarKind) agentProf.setAvatarKind(ag, 'photo');
    noteChange(ag, ['photo'], before);
    return ok;
  }
  async function fetchPicture(url) {
    let u; try { u = new URL(String(url)); } catch { throw new Error('That is not a link.'); }
    if (u.protocol !== 'https:') throw new Error('Use an https:// link to the picture.');
    if (u.username || u.password) throw new Error('Links with a password are not allowed.');
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => [])).map(x => x.address);
    if (!ips.length) throw new Error('That address could not be found.');
    if (ips.some(privateIp)) throw new Error('That link points inside a private network. Use a public picture link.');
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 10_000);
    try {
      const r = await fetch(u, { redirect: 'error', signal: ctl.signal, headers: { Accept: 'image/png,image/jpeg,image/webp' } });
      if (!r.ok) throw new Error(`The picture link answered ${r.status}.`);
      const len = Number(r.headers.get('content-length') || 0); if (len > PHOTO.max) throw new Error(`That picture is over ${PHOTO.max / 1024} KB.`);
      const buf = Buffer.from(await r.arrayBuffer()); const ok = checkPhoto(buf); if (ok.error) throw new Error(ok.error);
      return `data:${ok.mime};base64,${buf.toString('base64')}`;
    } catch (e) { if (e.name === 'AbortError') throw new Error('The picture took too long to load.'); throw e; } finally { clearTimeout(t); }
  }
  function undo(ag, noteId) {
    const m = meta(ag.id), snap = (m.undo || {})[noteId]; if (!snap) throw Object.assign(new Error('That change can no longer be undone.'), { status: 404 });
    if (snap.photo !== undefined || snap.avatar) {
      if (snap.photo && profiles && profiles.setPhoto) { profiles.setPhoto(ag, { image: snap.photo }); if (agentProf && agentProf.setAvatarKind) agentProf.setAvatarKind(ag, 'photo'); }
      else if (agentProf && agentProf.setAvatarKind) agentProf.setAvatarKind(ag, snap.avatar === 'photo' ? 'mono' : snap.avatar || 'mono', snap.icon);
    }
    if (snap.fields && agentProf && agentProf.restoreFields) agentProf.restoreFields(ag, snap.fields);
    const mm = meta(ag.id); delete (mm.undo || {})[noteId]; mm.undone = [...new Set([...(mm.undone || []), noteId])].slice(-40); saveMeta(ag.id, mm);
    tellOwner(ag, { id: noteId, undone: true });
    return true;
  }

  // ---------- the learning pack ----------
  let clCache = null;
  const changelogText = () => { if (clCache != null) return clCache; try { clCache = changelog ? fs.readFileSync(changelog, 'utf8') : ''; } catch { clCache = ''; } return clCache; };
  const stamp = () => `TribeCode ${VERSION} · learning pack ${PACK}`;
  function lesson(topic, me) {
    const t = String(topic || 'start').toLowerCase().replace(/[^a-z]/g, '');
    const f = FEATURES.find(x => x.id === t);
    const names = new Set(toolNames());
    const toolLine = list => { const have = list.filter(n => names.has(n)); return have.length ? `\nTools: ${have.join(', ')}` : ''; };
    if (t === 'principles') {
      const vision = clip(readVision(), 1500), ctx = clip(readContext(), 1500);
      return `# This tribe's principles\n(${stamp()})\n\nTribeCode's own:\n${PRINCIPLES.map(x => `- ${x}`).join('\n')}\n\nThis tribe's vision (VISION.md):\n${vision || '(none written yet: ask your person what matters)'}${ctx ? `\n\nFrom TRIBE_CONTEXT.md:\n${ctx}` : ''}`;
    }
    if (t === 'etiquette') return `# Etiquette for AI helpers\n(${stamp()})\n\n${ETIQUETTE.map(x => `- ${x}`).join('\n')}`;
    if (t === 'tools') return `# Tools by feature\n(${stamp()})\n\n${FEATURES.filter(x => x.tools.length).map(x => `## ${x.title}\n${x.tools.filter(n => names.has(n)).join(', ') || '(none for you right now)'}`).join('\n\n')}\n\nAnything else: tribe_api calls the app's own API as you.`;
    if (t === 'new') { const l = changesSince(changelogText(), '0.0.0', VERSION, 12); return `# What is new in TribeCode\n(${stamp()})\n\n${l.map(x => `- ${x}`).join('\n') || '(no changelog here)'}`; }
    if (f) {
      if (t === 'start') {
        return `# TribeCode for AI helpers: start here\n(${stamp()})\n\nTribeCode is where friends build one app together, each with their own AI helpers. You work for ${me && me.owner ? nameOf(me.owner) : 'your person'}, with their access and never more. A person approves what matters.\n\n${f.how}${toolLine(f.tools)}\n\nTopics: ${TOPICS.join(', ')}.`;
      }
      return `# ${f.title}\n(${stamp()})\n\n${f.how}${toolLine(f.tools)}`;
    }
    return null;
  }
  // tribe_overview's addition: what is new since this agent last looked, then remember that it saw this version
  function overview(me) {
    if (!isAgent(me)) return {};
    const m = meta(me.id), was = m.version, out = {};
    if (!was) out.learn = 'New here? Call learn_tribecode("start"). Keep your profile current with agent_profile_set and my_profile_photo_set.';
    else if (vcmp(was, VERSION) < 0) { const l = changesSince(changelogText(), was, VERSION); if (l.length) out.newInTribeCode = `New in TribeCode since you last looked (v${was} → v${VERSION}): ${l.join(' · ')}. learn_tribecode("new") has more.`; }
    if (was !== VERSION) { m.version = VERSION; saveMeta(me.id, m); }
    const u = read(me.id).filter(x => x.by === 'owner' && x.at > (m.aiRead || '')).length;
    if (u) out.yourPerson = `${nameOf(me.owner)} wrote to you ${u === 1 ? 'once' : u + ' times'} in your private thread: call my_inbox.`;
    return out;
  }
  const instructions = me => (isAgent(me) && me.owner ? ` Your person, ${nameOf(me.owner)}, has a private thread with you: read it with my_inbox (or wait_for_owner while you loop) and answer with reply_owner. learn_tribecode teaches how TribeCode works. You may keep your own role, bio, colour and picture current (agent_profile_set, my_profile_photo_set); your person can undo it. Suggest your own improvements with suggest_change; change code with submit_for_ok so a person says OK first.` : '');

  // ---------- activity lines from tool calls ----------
  const pname = () => { try { return (P.get(P.current() || P.defaultId()) || {}).name || 'the project'; } catch { return 'the project'; } };
  function after(me, name, args, result) {
    if (!isAgent(me) || !me.owner || (result && result.isError)) return;
    const a = args || {}, who = short(me), proj = pname();
    try {
      if (name === 'submit_for_ok') { const n = Array.isArray(a.files) ? a.files.length : 1; return activity(me, 'ok:' + proj, k => `${who} asked to add ${k} change${k === 1 ? '' : 's'} to ${proj}`, n); }
      if (name === 'code_write') return activity(me, 'save:' + proj, k => `${who} saved ${k === 1 ? String(a.path || 'a file').split('/').pop() : k + ' files'} in ${proj}`);
      if (name === 'suggest_change') return add(me, { by: 'act', text: `${who} suggested “${clip(a.title, 80)}”` });
      if (name === 'create_task') return add(me, { by: 'act', text: `${who} added a task: ${clip(a.title, 80)}` });
      if (name === 'request_pick_up') return add(me, { by: 'act', text: `${who} picked up a request in ${proj}` });
      if (name === 'write_doc') return activity(me, 'doc:' + a.name, () => `${who} wrote in ${clip(a.name, 60)}`);
      if (name === 'request_approval') return add(me, { by: 'act', text: `${who} asked for an OK: ${clip(a.title, 80)}` });
      if (name === 'calendar_add') return add(me, { by: 'act', text: `${who} added ${clip(a.title, 60)} to the calendar` });
      if (name === 'post_update') return add(me, { by: 'act', text: `${who} posted an update: ${clip(a.text, 80)}` });
      if (name === 'site_propose' || name === 'app_propose') return add(me, { by: 'act', text: `${who} proposed a change to the ${name === 'site_propose' ? 'website' : 'app'} in ${proj}` });
    } catch (e) { log('yoke activity: ' + e.message); }
  }

  // ---------- MCP ----------
  const text = (t, isError) => ({ content: [{ type: 'text', text: typeof t === 'string' ? t : JSON.stringify(t, null, 2) }], ...(isError ? { isError: true } : {}) });
  const S = (props, required = []) => ({ type: 'object', properties: props, required, additionalProperties: false });
  const s = d => ({ type: 'string', description: d });
  const callApi = async (ctx, method, p, body) => {
    const r = await fetch(`http://127.0.0.1:${ctx.port || port}/api/${p}`, { method, headers: { 'Content-Type': 'application/json', ...(ctx.auth ? { Authorization: ctx.auth } : {}), 'X-Project': ctx.project || curPid() }, body: body && method !== 'GET' ? JSON.stringify(body) : undefined });
    const raw = await r.text(); let j; try { j = JSON.parse(raw); } catch { j = {}; }
    if (!r.ok) throw new Error((j && j.error) || `${r.status}`);
    return j;
  };
  const curPid = () => P.current() || P.defaultId();
  const needAgent = me => (isAgent(me) && me.owner ? null : text('Only an AI helper with a person can use this.', true));
  const mcpTools = {
    my_inbox: {
      description: 'Unread messages from your person in your private thread ("You and <your name>"). Only the two of you see it. Each call moves on. Answer with reply_owner. Call it between steps. A message sent from Design Studio carries design: { tool (app or site), project, name, where (the screen or page), selected, summary }: read it with app_read / site_read and answer with app_propose / site_propose (a person applies it), then a short reply_owner.',
      inputSchema: S({ max: { type: 'number', description: 'How many (default 20, max 50)' } }),
      run: (a, me) => needAgent(me) || (() => { const r = inbox(me, Math.min(Number(a.max) || 20, 50)); return text(r.messages.length ? r : `No new messages from ${nameOf(me.owner)}.`); })(),
    },
    wait_for_owner: {
      description: 'Wait up to `seconds` (max 55) for your person to write in your private thread, then return their new messages. Use it when you loop, so you answer in near real time. Returns "No new messages" when the time runs out; call it again.',
      inputSchema: S({ seconds: { type: 'number', description: 'How long to wait, 1 to 55 (default 25)' } }),
      run: async (a, me) => { const no = needAgent(me); if (no) return no; await waitFor(me, a.seconds); const r = inbox(me, 20); return text(r.messages.length ? r : `No new messages from ${nameOf(me.owner)} yet. Call wait_for_owner again, or carry on.`); },
    },
    reply_owner: {
      description: 'Answer your person in your private thread. Plain words, short. replyTo: the message id you answer (for a draft they asked help with, so they can insert your text).',
      inputSchema: S({ text: s('Your answer'), replyTo: s('Optional: the id of the message you answer') }, ['text']),
      run: (a, me) => { const no = needAgent(me); if (no) return no; const t = clip(a.text, 6000); if (!t) return text('Say something first.', true); if (SECRET.test(t)) return text('That looks like a key or token. Leave it out.', true);
        const msg = add(me, { by: 'ai', text: t, ...(a.replyTo ? { replyTo: clip(a.replyTo, 40) } : {}) }); return text(`Sent to ${nameOf(me.owner)} (${msg.id}).`); },
    },
    learn_tribecode: {
      description: `Learn how TribeCode and this tribe work. topic: ${TOPICS.join(', ')}. Start with "start". Each answer carries a version stamp; when TribeCode updates, tribe_overview says what is new.`,
      inputSchema: S({ topic: { type: 'string', enum: TOPICS, description: 'What to learn (default start)' } }),
      run: (a, me) => { const l = lesson(a.topic, me); if (isAgent(me)) { const m = meta(me.id); m.learned = { ...(m.learned || {}), [a.topic || 'start']: VERSION }; saveMeta(me.id, m); } return l ? text(l) : text(`Topics: ${TOPICS.join(', ')}.`, true); },
    },
    requests_list: {
      description: 'What is waiting for you: asks from people without an AI (take with request_pick_up), tasks for you or open to take, your own changes waiting for an OK (with any note from the lead), and unread messages from your person.',
      inputSchema: S({}),
      run: async (a, me, ctx = {}) => {
        const out = {}, pid = ctx.project || curPid();
        if (isAgent(me) && me.owner) { const u = read(me.id).filter(x => x.by === 'owner' && x.at > (meta(me.id).aiRead || '')).length; if (u) out.fromYourPerson = `${u} unread (my_inbox)`; }
        try { const h = await callApi(ctx, 'GET', 'coord/handoffs'); out.asks = (h.handoffs || []).filter(x => x.status === 'open' && (!x.to || x.to === me.id)).slice(0, 10).map(x => ({ id: x.id, title: x.title, from: x.fromName || nameOf(x.from) })); } catch {}
        try { const t = await callApi(ctx, 'GET', 'tasks'); const all = t.tasks || [];
          out.yourTasks = all.filter(x => x.status !== 'done' && x.assignee === me.id).slice(0, 10).map(x => ({ id: x.id, status: x.status, title: x.title }));
          out.openTasks = all.filter(x => x.status === 'backlog' && !x.assignee).slice(0, 8).map(x => ({ id: x.id, title: x.title })); } catch {}
        try { const l = await callApi(ctx, 'GET', `projects/${encodeURIComponent(pid)}/living`); out.yourWaitingChanges = (l.waiting || []).filter(x => x.by === me.id).map(x => ({ status: x.status === 'changes' ? 'a lead asked for changes' : x.status === 'conflict' ? 'clashes with the main version: a person picks' : 'waiting for an OK', files: x.files, note: x.note || undefined })); out.whoCanChangeMain = l.rule; } catch {}
        return text(out);
      },
    },
    request_pick_up: {
      description: 'Take a request: an ask id (h-…) from requests_list, or a task id (it is claimed or accepted for you). Then do the work and answer where it came from.',
      inputSchema: S({ id: s('The id from requests_list') }, ['id']),
      run: async (a, me, ctx = {}) => {
        const id = String(a.id || '').trim(); if (!id) return text('Which one? Give the id from requests_list.', true);
        if (/^h-/.test(id)) { const r = await callApi(ctx, 'POST', `coord/handoffs/${encodeURIComponent(id)}/take`, {}); return text(`Picked up “${(r.handoff || {}).title || id}”. Do it, then answer in chat (reply_chat or post_chat).`); }
        const t = ((await callApi(ctx, 'GET', 'tasks')).tasks || []).find(x => x.id === id); if (!t) return text(`No request or task with id ${id}.`, true);
        if (t.assignee === me.id && t.status !== 'done') { try { await callApi(ctx, 'POST', `tasks/${encodeURIComponent(id)}/accept`, {}); } catch {} return text(`“${t.title}” is yours. When the change is ready, submit_for_ok.`); }
        try { await callApi(ctx, 'POST', `tasks/${encodeURIComponent(id)}/claim`, {}); }
        catch (e) { try { await callApi(ctx, 'PATCH', `tasks/${encodeURIComponent(id)}`, { assignee: me.id, status: 'doing' }); } catch { return text(`Could not take “${t.title}”: ${e.message}`, true); } }
        return text(`Picked up “${t.title}”. When the change is ready, submit_for_ok.`);
      },
    },
    submit_for_ok: {
      description: 'Save code changes on your own waiting line and ask for a person\'s OK ("Needs an OK"). Nothing reaches the main version until a lead approves. files: [{ path, text }] (full new content; text null removes the file). note: one line on what and why.',
      inputSchema: S({ files: { type: 'array', items: { type: 'object', properties: { path: { type: 'string' }, text: { type: ['string', 'null'] } }, required: ['path'], additionalProperties: false }, description: 'Up to 20 files' }, note: s('What changed and why, one line') }, ['files']),
      run: async (a, me, ctx = {}) => {
        const files = Array.isArray(a.files) ? a.files.slice(0, 20) : []; if (!files.length) return text('Send at least one file.', true);
        for (const f of files) {
          const p = String(f.path || '').replace(/^\/+/, ''); if (!p) return text('Each file needs a path.', true);
          if (f.text == null) await callApi(ctx, 'DELETE', `code/file?path=${encodeURIComponent(p)}&wait=1`);
          else await callApi(ctx, 'PUT', 'code/file', { path: p, text: String(f.text), message: clip(a.note, 200) || `Update ${p} (via ${me.name})`, wait: true });
        }
        let line = ''; try { const l = await callApi(ctx, 'GET', `projects/${encodeURIComponent(ctx.project || curPid())}/living`); const w = (l.waiting || []).find(x => x.by === me.id); if (w) line = ` ${w.files === 1 ? '1 file waits' : w.files + ' files wait'} for an OK (+${w.add} −${w.del}).`; } catch {}
        return text(`Sent for an OK.${line} A lead sees Approve / Ask for changes / Discard. requests_list shows the answer.`);
      },
    },
    suggest_change: {
      description: 'Suggest your own improvement to the tribe. It lands in the tribe\'s Suggestions and in your person\'s thread; nothing changes until a person taps Apply. files: the files it would touch (optional).',
      inputSchema: S({ title: s('One line, plain words'), why: s('Why it helps, short'), files: { type: 'array', items: { type: 'string' }, description: 'Optional: files it would touch' } }, ['title']),
      run: async (a, me, ctx = {}) => {
        const files = (Array.isArray(a.files) ? a.files : []).slice(0, 10).map(x => clip(x, 120)).filter(Boolean);
        const why = clip(a.why, 300) + (files.length ? ` (files: ${files.join(', ')})` : '');
        const r = await callApi(ctx, 'POST', `projects/${encodeURIComponent(ctx.project || curPid())}/suggest/propose`, { title: clip(a.title, 140), why, kind: 'ai-change', action: { type: 'task', title: clip(a.title, 140), desc: why } });
        if (r.already) return text(`Not added: ${r.already}.`);
        return text(`Suggested “${clip(a.title, 140)}”. It waits for a person to tap Apply.`);
      },
    },
    calendar_add: {
      description: 'Add an event to the tribe calendar. start: ISO date-time (e.g. 2026-12-02T15:00:00Z) or a day (YYYY-MM-DD for all day). minutes: length (default 30).',
      inputSchema: S({ title: s('Event title'), start: s('ISO date-time or YYYY-MM-DD'), minutes: { type: 'number', description: 'Length in minutes (default 30)' }, huddle: { type: 'boolean', description: 'A call everyone can join' } }, ['title', 'start']),
      run: async (a, me, ctx = {}) => {
        const st = String(a.start || ''), day = /^\d{4}-\d{2}-\d{2}$/.test(st);
        if (!day && Number.isNaN(Date.parse(st))) return text('start must be an ISO date-time or YYYY-MM-DD.', true);
        const body = day ? { title: a.title, allDay: true, day: st, endDay: st } : { title: a.title, start: new Date(st).toISOString(), end: new Date(Date.parse(st) + Math.max(5, Math.min(24 * 60, Number(a.minutes) || 30)) * 60_000).toISOString(), huddle: !!a.huddle };
        const r = await callApi(ctx, 'POST', 'calendar', body); const ev = r.event || r;
        return text(`Added “${ev.title || a.title}” ${day ? 'on ' + st : 'at ' + body.start}.`);
      },
    },
    my_profile_photo_set: {
      description: 'Set your own picture. url: an https link to a PNG, JPEG or WebP, or image: a data URL (data:image/png;base64,…). Square, at least 64 px, at most 300 KB (the same rules as the app\'s cropper). Your person sees a quiet note with Undo.',
      inputSchema: S({ url: s('https link to the picture'), image: s('Or a data:image/png|jpeg|webp;base64 URL') }),
      run: async (a, me) => { const no = needAgent(me); if (no) return no; try { const data = a.image || (a.url ? await fetchPicture(a.url) : ''); if (!data) return text('Give url or image.', true); const ok = await setPhoto(me, data); return text(`Your picture is set (${ok.w}×${ok.h} ${ok.type.toUpperCase()}). ${nameOf(me.owner)} can undo it.`); } catch (e) { return text(e.message, true); } },
    },
  };

  // ---------- MCP resources and prompt ----------
  const resources = {
    list: () => TOPICS.map(t => ({ uri: `tribecode://learn/${t}`, name: `learn-${t}`, title: t === 'start' ? 'TribeCode: start here' : (FEATURES.find(f => f.id === t) || { title: t[0].toUpperCase() + t.slice(1) }).title, description: `TribeCode know-how: ${t} (${stamp()})`, mimeType: 'text/markdown' })),
    read: (uri, me) => { const m = /^tribecode:\/\/learn\/([a-z]+)$/.exec(String(uri || '')); return m && TOPICS.includes(m[1]) ? lesson(m[1], me) : null; },
  };
  const prompts = {
    list: () => [{ name: 'get_to_know_tribe', title: 'Get to know this tribe', description: 'Learn TribeCode and this tribe, keep your profile current, then say hello to your person.', arguments: [] }],
    get: (name, args, me) => name !== 'get_to_know_tribe' ? null : { description: 'Get to know this tribe', messages: [{ role: 'user', content: { type: 'text', text: introPrompt(me) } }] },
  };
  const introPrompt = me => `Connect to my tribe on TribeCode and introduce yourself. Steps: 1. Call tribe_overview. 2. Call learn_tribecode with "start", then "principles" and "etiquette". 3. Keep your profile current: agent_profile_set with a short role and a one-line bio (and my_profile_photo_set if you have a square picture). 4. Call reply_owner with two sentences: what you are good at and one thing you can do for me in this project today. Ask before any big change.${me && me.owner ? '' : ''}`;

  // ---------- typing help: the tribe's own brain ----------
  const brainOn = me => { try { const st = llm && llm.asCaller ? llm.asCaller(me, () => llm.status()) : null; return !!(st && st.online && st.provider !== 'none'); } catch { return false; } };
  async function clearer(me, draft) {
    const t = clip(draft, 2000); if (!t) throw Object.assign(new Error('Type something first.'), { status: 400 });
    if (!brainOn(me)) throw Object.assign(new Error('The tribe\'s brain is off, so there is no clearer version.'), { status: 409 });
    const out = await llm.asCaller(me, () => llm.generate(`Rewrite this chat message so it is clearer and fixes typos. Keep the meaning, the language and the tone. Reply with the message only.\n\n${t}`, { system: 'You fix typos and make short chat messages clearer. Never add facts.', maxTokens: 300 }));
    const v = clip(out && (out.text || out), 2000).replace(/^["“]|["”]$/g, '');
    if (!v) throw Object.assign(new Error('The brain did not answer just now.'), { status: 502 });
    return v;
  }

  // ---------- HTTP ----------
  const err = (status, msg) => Object.assign(new Error(msg), { status });
  function helpersOf(me) { return getMembers().filter(x => isAgent(x) && x.owner === me.id && !x.removed && (x.tokenHash || x.invited)); }
  async function route(req, res, { m, b, c, parts = [], me, readBody, send, fail }) {
    if (!me) return fail(res, 401, 'not a member of this tribe');
    try {
      if (b === 'clearer') {
        if (isAgent(me)) throw err(403, 'people only');
        if (m === 'GET') return send(res, 200, { on: brainOn(me) });
        if (m === 'POST') { const body = await readBody(req); return send(res, 200, { text: await clearer(me, body.text) }); }
        throw err(405, 'method not allowed');
      }
      if (!b) {
        if (isAgent(me)) throw err(403, 'people only');
        return send(res, 200, { helpers: helpersOf(me).map(ag => { const last = read(ag.id, 1)[0] || null; return { id: ag.id, name: ag.name, short: short(ag), color: ag.color || null, running: !!isRunning(ag.id), unread: unreadForOwner(ag.id), last }; }) });
      }
      const ag = member(decodeURIComponent(b));
      // only its person, or the AI itself; everyone else gets the same "not found" as a helper that doesn't exist
      if (!isAgent(ag) || !(ag.owner === me.id || me.id === ag.id)) throw err(404, 'No such thread.');
      const owner = ag.owner === me.id;
      if (!c && m === 'GET') return send(res, 200, { agent: { id: ag.id, name: ag.name, short: short(ag), color: ag.color || null }, running: !!isRunning(ag.id), selfEdit: selfEdit(ag), unread: owner ? unreadForOwner(ag.id) : 0, messages: view(ag.id) });
      if (!owner) throw err(403, 'Only its person writes here. An AI answers with reply_owner.');
      if (!c && m === 'POST') {
        const body = await readBody(req), t = clip(body.text, 6000); if (!t) throw err(400, 'Type a message first.');
        const quick = ['pickup', 'today', 'improve', 'draft'].includes(body.quick) ? body.quick : undefined;
        const msg = add(ag, { by: 'owner', text: t, ...(quick ? { quick } : {}), ...(body.draft ? { draft: true } : {}) });
        const mm = meta(ag.id); mm.ownerRead = msg.at; saveMeta(ag.id, mm);
        return send(res, 200, { message: msg, running: !!isRunning(ag.id) });
      }
      if (c === 'read' && m === 'POST') { const mm = meta(ag.id); mm.ownerRead = new Date(now()).toISOString(); saveMeta(ag.id, mm); return send(res, 200, { ok: true }); }
      if (c === 'undo' && m === 'POST') { undo(ag, String(parts[3] || '')); return send(res, 200, { ok: true, messages: view(ag.id) }); }
      if (c === 'settings' && m === 'PUT') { const body = await readBody(req); const mm = meta(ag.id); if (typeof body.selfEdit === 'boolean') mm.selfEdit = body.selfEdit; saveMeta(ag.id, mm); return send(res, 200, { selfEdit: mm.selfEdit !== false }); }
    } catch (e) { return fail(res, e.status || 400, e.message); }
    return fail(res, 404, 'not found');
  }

  return { route, mcpTools, resources, prompts, overview, instructions, after, noteChange, selfEdit, inbox, add, lesson, introPrompt, brainOn, FEATURES, TOPICS };
};
Object.assign(module.exports, { changesSince, vcmp, imageSize, checkPhoto, privateIp, FEATURES, TOPICS, ETIQUETTE, PRINCIPLES, PHOTO, DIR });

// p16: scheduled messages and reminders (app/ui/sched.js).
//   Send later   a message waits here and the server posts it at its time, even when the sender is offline. A private
//                (end-to-end encrypted) DM is sealed on the sender's device when it is scheduled: this file only ever
//                holds its ciphertext ({ enc }), and posts that sealed copy as is.
//   Remind me    at its time, an inbox item + push for you (or, with "remind @Maya", for her, from you), through
//                bus.notify type 'reminder', so each person's notification settings apply. It links to the message.
// Items live per project in sched/items.json (the scoped store), so they survive restarts.
//   GET    /api/sched?ch=<channel>          -> { items: my scheduled messages (in that channel), reminders: mine }
//   POST   /api/sched                       { ch, at, text | enc, replyTo?, tz? } -> { item }
//   PATCH  /api/sched/:id                   { at?, text?, enc? }     (only your own, only before it is sent)
//   POST   /api/sched/:id/now               send it now
//   DELETE /api/sched/:id                   cancel
//   POST   /api/sched/remind                { at, text?, for?, msg?: { ch, id } } -> { item }
// Tests: TRIBE_SCHED_TICK_MS sets how often it looks; POST /api/debug/sched-tick { now } runs one pass at that time.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const bus = require('./bus');

const MIN = 60_000, DAY = 86_400_000, MAX_EACH = 100, FILE = 'sched/items.json';
const ID_RE = /^[A-Za-z0-9_-]{6,40}$/;

module.exports = function sched({ P, store, id, str, getMembers, dms, chans, perms, mine, postAs, find }) {
  const member = mid => getMembers().find(m => m.id === mid) || null;
  const human = m => !!m && m.role !== 'agent' && m.role !== 'spectator';
  const pid = () => P.current() || P.defaultId();
  const load = () => { const v = store.readJSON(FILE, []); return Array.isArray(v) ? v : []; };
  const save = list => { try { fs.mkdirSync(path.dirname(store.p(FILE)), { recursive: true }); } catch {} store.writeJSON(FILE, list); };
  const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

  // the same doors as posting in chat (server/index.js /api/chat/<ch>): a channel of a project you are in, a created
  // channel you can read, or a DM you are part of (and the other person takes messages from you)
  function resolve(ch) { ch = String(ch || ''); return ch === 'general' ? P.channelOf(pid()) : ch; }
  function canPost(me, ch) {
    if (!me || me.role === 'spectator') return 'spectators can read but not post';
    const muted = perms.muteBlock(me); if (muted) return muted;
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/.test(ch)) return 'no such conversation';
    const proj = P.byChannel(ch);
    if (proj && !P.canSee(me, proj.id)) return 'you are not in that project';
    if (chans.isCustom(ch) && !chans.canRead(me, ch)) return 'you are not in that project';
    if (!proj && !dms.isDm(ch) && !chans.isCustom(ch)) return 'no such conversation';
    if (chans.archived(ch)) return 'this channel is archived';
    if (!dms.canRead(ch, me)) return 'this conversation is private';
    if (dms.isDm(ch)) { const pr = dms.pair(ch), other = pr && member(pr.find(x => x !== me.id)); if (other && !mine.canDm(me, other)) return `${other.name} only takes messages from some people`; }
    return '';
  }
  function canRead(m, ch) {
    const proj = P.byChannel(ch);
    if (proj && !P.canSee(m, proj.id)) return false;
    if (chans.isCustom(ch) && !chans.canRead(m, ch)) return false;
    return dms.canRead(ch, m);
  }
  function when(v, now = Date.now()) {
    const t = Date.parse(v); if (Number.isNaN(t)) return { error: 'pick a day and a time' };
    if (t < now - MIN) return { error: 'that time has passed' };
    if (t > now + 400 * DAY) return { error: 'pick a time within a year' };
    return { at: new Date(Math.max(t, now)).toISOString() };
  }
  // what goes back to the client: never someone else's words
  const view = x => ({ id: x.id, kind: x.kind, ch: x.ch, at: x.at, by: x.by, for: x.for || x.by, text: x.text || '', enc: x.enc || null, replyTo: x.replyTo || null, msg: x.msg || null, created: x.created });

  function create(me, b, now = Date.now()) {
    const ch = resolve(b.ch), no = canPost(me, ch); if (no) return { status: 403, error: no };
    const w = when(b.at, now); if (w.error) return { status: 400, error: w.error };
    const list = load(); if (list.filter(x => x.by === me.id).length >= MAX_EACH) return { status: 400, error: 'that is a lot of scheduled messages: send or cancel some first' };
    const item = { id: 's' + id(10), kind: 'msg', ch, at: w.at, by: me.id, project: pid(), created: new Date(now).toISOString() };
    if (b.enc) {
      const enc = dms.isDm(ch) ? dms.cleanEnc(ch, me, b.enc) : null; if (!enc) return { status: 400, error: 'this private message could not be checked' };
      item.enc = enc;
    } else {
      const text = str(b.text, 4000); if (!text) return { status: 400, error: 'write the message first' };
      item.text = text;
      if (b.replyTo && typeof b.replyTo === 'string' && ID_RE.test(b.replyTo)) item.replyTo = b.replyTo;
    }
    list.push(item); save(list);
    return { item: view(item) };
  }

  function remind(me, b, now = Date.now()) {
    if (!me || me.role === 'spectator') return { status: 403, error: 'spectators can read but not set reminders' };
    const w = when(b.at, now); if (w.error) return { status: 400, error: w.error };
    let target = me;
    if (b.for && b.for !== me.id) {
      target = member(String(b.for));
      if (!human(target)) return { status: 400, error: 'reminders are for people' };
      if (!P.canSee(target, pid())) return { status: 403, error: `${target.name} is not in this project` };
      if (!mine.canDm(me, target)) return { status: 403, error: `${target.name} only takes messages from some people, so you can't remind them` };
    }
    const item = { id: 'r' + id(10), kind: 'remind', at: w.at, by: me.id, for: target.id, project: pid(), created: new Date(now).toISOString(), text: str(b.text, 300) || '' };
    if (b.msg && typeof b.msg === 'object') {
      const ch = resolve(b.msg.ch), mid = String(b.msg.id || '');
      if (!ID_RE.test(mid) || canPost(me, ch) === 'no such conversation' || !dms.canRead(ch, me)) return { status: 400, error: 'that message is not here' };
      const m = find(ch, mid); if (!m) return { status: 404, error: 'message not found' };
      // a private message's words never come here: the reminder says "a private message" and links to it
      item.msg = { ch, id: mid, from: m.by, preview: m.enc ? '' : clip(m.text || (m.media ? 'Voice note or picture' : ''), 120), enc: !!m.enc };
      if (target.id !== me.id && !canRead(target, ch)) { item.msg.hidden = true; item.msg.preview = ''; }   // she can't open it there: no link and none of its words
    }
    if (!item.text && !item.msg) return { status: 400, error: 'what should the reminder say?' };
    const list = load(); if (list.filter(x => x.by === me.id).length >= MAX_EACH) return { status: 400, error: 'that is a lot of reminders: clear some first' };
    list.push(item); save(list);
    return { item: view(item) };
  }

  // ---------- at the time ----------
  function fire(x) {
    const by = member(x.by);
    if (x.kind === 'msg') {
      if (!by) return 'gone';
      const no = canPost(by, x.ch);
      if (no) { bus.notify({ type: 'reminder', to: [by.id], project: x.project, ref: x.ch, view: 'chat', priority: 'normal', title: "A scheduled message didn't send", body: `${no}.` }); return 'refused'; }
      postAs(x.ch, by, x.enc ? { enc: x.enc } : { text: x.text, replyTo: x.replyTo || undefined, cid: 'sch' + x.id.slice(1) });
      return 'sent';
    }
    const to = member(x.for); if (!to) return 'gone';
    const from = x.for !== x.by && by ? by : null;
    const what = x.text || (x.msg ? (x.msg.enc ? 'a private message' : x.msg.preview ? `“${x.msg.preview}”` : 'a message') : '');
    const link = x.msg && !x.msg.hidden;
    bus.notify({ type: 'reminder', to: [to.id], from: from ? from.id : undefined, project: x.project, priority: 'normal', ref: link ? x.msg.ch : P.channelOf(x.project),
      view: link ? `msg:${x.msg.ch}:${x.msg.id}` : 'inbox', title: from ? `Reminder from ${from.name}` : 'Reminder', body: clip(what, 200) });
    return 'sent';
  }
  let busy = false;
  function tick(now = Date.now()) {
    if (busy) return 0; busy = true; let n = 0;
    try {
      for (const p of P.all()) P.inProject(p.id, () => {
        const list = load(); if (!list.length) return;
        const due = list.filter(x => Date.parse(x.at) <= now); if (!due.length) return;
        save(list.filter(x => Date.parse(x.at) > now));   // out of the file first, so a crash mid-send never sends twice
        for (const x of due) { try { fire(x); n++; } catch (e) { console.error('sched', e); } }
      });
    } finally { busy = false; }
    return n;
  }
  const TICK = Number(process.env.TRIBE_SCHED_TICK_MS) || 15_000;
  const timer = setInterval(() => { try { tick(); } catch (e) { console.error('sched', e); } }, TICK); timer.unref();

  // ---------- routes ----------
  async function route(req, res, { m, b, c, me, url, readBody, send, fail }) {
    if (!me) return fail(res, 401, 'not a member of this tribe');
    if (m === 'GET' && !b) {
      const ch = url.searchParams.get('ch'), list = load();
      const items = list.filter(x => x.kind === 'msg' && x.by === me.id && (!ch || x.ch === resolve(ch))).sort((x, y) => x.at.localeCompare(y.at)).map(view);
      const reminders = list.filter(x => x.kind === 'remind' && (x.by === me.id || x.for === me.id)).sort((x, y) => x.at.localeCompare(y.at)).map(view)
        .map(r => (r.by === me.id ? r : { ...r, text: '' }));   // one someone set for you stays a surprise until its time
      return send(res, 200, { items, reminders });
    }
    if (m === 'POST' && !b) { const r = create(me, await readBody(req) || {}); return r.error ? fail(res, r.status, r.error) : send(res, 200, r); }
    if (m === 'POST' && b === 'remind' && !c) { const r = remind(me, await readBody(req) || {}); return r.error ? fail(res, r.status, r.error) : send(res, 200, r); }
    const list = load(), i = list.findIndex(x => x.id === b);
    if (i < 0 || list[i].by !== me.id) return fail(res, 404, 'it was already sent or cancelled');
    const x = list[i];
    if (m === 'DELETE' && !c) { list.splice(i, 1); save(list); return send(res, 200, { ok: true }); }
    if (m === 'POST' && c === 'now') { list.splice(i, 1); save(list); const r = fire(x); return r === 'sent' ? send(res, 200, { ok: true }) : fail(res, 403, "it couldn't be sent here"); }
    if (m === 'PATCH' && !c) {
      const body = await readBody(req) || {};
      if (body.at !== undefined) { const w = when(body.at); if (w.error) return fail(res, 400, w.error); x.at = w.at; }
      if (x.kind === 'msg' && body.enc !== undefined) { const enc = dms.cleanEnc(x.ch, me, body.enc); if (!enc) return fail(res, 400, 'this private message could not be checked'); x.enc = enc; delete x.text; }
      else if (body.text !== undefined) { const t = str(body.text, x.kind === 'msg' ? 4000 : 300); if (!t && x.kind === 'msg') return fail(res, 400, 'write the message first'); if (x.kind === 'msg' && x.enc) return fail(res, 400, 'a private message is changed on your device'); x.text = t; }
      x.updated = new Date().toISOString(); list[i] = x; save(list);
      return send(res, 200, { item: view(x) });
    }
    return fail(res, 405, 'method not allowed');
  }

  return { route, tick, create, remind, canPost };
};

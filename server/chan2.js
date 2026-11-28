// p16-chan: channel sections, announcements, "Seen by", the tribe's own emoji, status (away / do not disturb with a
// timer) and message retention. One small store next to the channel registry (server/channels.js).
//
// Who is a lead: the host, or an admin (tribe-wide or in this project). Leads arrange sections, mark announcement
// channels, remove anyone's emoji and set retention.
//
// Storage: .tribe/chan2.json = {
//   sections: { <project>: [{ id, name, chans: [channel id] }] },   channel id = 'general' or 'c-xxxxxxxx'
//   order:    { <project>: [channel id] }                            channels not in a section, in this order
//   announce: { <project>: [channel id] }                            only leads post (everyone reacts and replies)
//   retention: { tribe: days (0 = never), chans: { <chat file channel>: days } }, lastSweep: 'YYYY-MM-DD'
//   emoji: [{ name, file, by, at }]
//   prefs: { <member>: { receipts: bool, autoAway: bool, collapsed: [section id] } }
//   dnd:   { <member>: { until: iso | null, auto?: true } }          a status set here with a timer (or auto-away)
// }
// .tribe/chan2-reads.json = { <chat file channel>: { <member>: iso } }   read positions (metadata only: never the words)
// .tribe/emoji/<file>   the pictures (PNG / GIF / WebP, up to 256 KB and 128 px; the app sends 64 px)
//
// Routes (/api/chan2…, members only, in the current project):
//   GET    /api/chan2                         -> { sections, order, announce, retention, emoji, prefs, lead, status }
//   PUT    /api/chan2/sections { sections, order }      lead
//   PUT    /api/chan2/announce { ch, on }               lead
//   PUT    /api/chan2/prefs { receipts?, autoAway?, collapsed? }
//   POST   /api/chan2/read { ch, at }                   your read position (also tells the others when you send receipts)
//   GET    /api/chan2/seen?ch=                          -> { seen: [{ id, at }], small, off }
//   POST   /api/chan2/emoji { name, data, mime }        any builder; DELETE /api/chan2/emoji/<name> (yours, or a lead)
//   GET    /api/chan2/emoji/<file>                      the picture
//   PUT    /api/chan2/status { kind: active|away|dnd, until?, auto?, text?, emoji?, clear? }
//   PUT    /api/chan2/retention { days, ch? }           lead (ch: a channel's own setting; days null = follow the tribe)
//   POST   /api/chan2/retention/run                     lead: run the daily clean-up now
//   POST   /api/chan2/clock { skewMs }                  tests only (TRIBE_TEST=1)
'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');

const DAYS = [0, 30, 90, 365];
const MAX_EMOJI = 200, MAX_EMOJI_BYTES = 256 * 1024, MAX_PX = 128, SMALL = 8;
const EMO_EXT = { 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' };
const EMO_MIME = { png: 'image/png', gif: 'image/gif', webp: 'image/webp' };
const NAME_RE = /^[a-z0-9_]{2,32}$/;

// The picture's own size from its header (no decoding): PNG IHDR, GIF screen, WebP VP8 / VP8L / VP8X.
function dims(b, ext) {
  try {
    if (ext === 'png') return b.length > 24 && b[0] === 0x89 && b.toString('latin1', 12, 16) === 'IHDR' ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null;
    if (ext === 'gif') return b.length > 10 && b.toString('latin1', 0, 4) === 'GIF8' ? [b.readUInt16LE(6), b.readUInt16LE(8)] : null;
    if (ext === 'webp') {
      if (b.length < 30 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP') return null;
      const k = b.toString('latin1', 12, 16);
      if (k === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
      if (k === 'VP8L') { const v = b.readUInt32LE(21); return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1]; }
      if (k === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
    }
  } catch {}
  return null;
}

module.exports = function chan2({ store, P, chans, dms, perms, profiles, getMembers, broadcast, sendTo, pushPresence = () => {}, activity = () => {}, testClock = false, tick = true }) {
  const FILE = '.tribe/chan2.json', READS = '.tribe/chan2-reads.json';
  let skew = 0;
  const now = () => Date.now() + skew;
  const load = () => { const v = store.readJSON(FILE, {}) || {}; return { sections: v.sections || {}, order: v.order || {}, announce: v.announce || {}, retention: { tribe: 0, chans: {}, ...(v.retention || {}) }, lastSweep: v.lastSweep || '', emoji: Array.isArray(v.emoji) ? v.emoji : [], prefs: v.prefs || {}, dnd: v.dnd || {} }; };
  let db = load(), reads = store.readJSON(READS, {}) || {};
  const save = () => store.writeJSON(FILE, db);
  let readsT = null; const saveReads = () => { clearTimeout(readsT); readsT = setTimeout(() => store.writeJSON(READS, reads), 400); if (readsT.unref) readsT.unref(); };
  fs.mkdirSync(store.p('.tribe', 'emoji'), { recursive: true });

  const member = mid => getMembers().find(m => m.id === mid) || null;
  const humans = () => getMembers().filter(m => m.role !== 'agent');
  const pidNow = () => P.current() || P.defaultId();
  const isLead = (me, pid = pidNow()) => !!me && me.role !== 'agent' && (me.role === 'host' || (perms && perms.atLeast && perms.atLeast(me, 'admin', pid)));
  const prefs = mid => ({ receipts: true, autoAway: true, collapsed: [], ...(db.prefs[mid] || {}) });
  const fileOf = (ch, pid = pidNow()) => (ch === 'general' ? P.channelOf(pid) : ch);   // a channel id -> its chat file name
  const regIdOf = file => (P.byChannel(file) ? 'general' : file);                       // a chat file name -> its channel id
  const projOfFile = file => { const p = P.byChannel(file); return p ? p.id : chans.isCustom(file) ? chans.projectOf(file) : null; };
  const canRead = (me, file) => {
    if (!me || !file) return false;
    if (dms.isDm(file)) return dms.canRead(file, me) && (dms.pair(file) || []).includes(me.id);
    const pid = projOfFile(file); return !!pid && P.canSee(me, pid);
  };
  // the people in a conversation (humans): a DM's two, or everyone who can see the project
  const audience = file => {
    if (dms.isDm(file)) return (dms.pair(file) || []).map(member).filter(m => m && m.role !== 'agent');
    const pid = projOfFile(file); return pid ? humans().filter(m => P.canSee(m, pid)) : [];
  };
  const chanIds = pid => chans.listFor(pid).map(c => c.id);

  // ---------- announcements ----------
  const isAnnounce = (pid, regId) => (db.announce[pid] || []).includes(regId);
  // true when this member may not start a new message here (replies and reactions stay open)
  function locked(me, file) {
    if (!me || !file || dms.isDm(file)) return false;
    const pid = projOfFile(file); if (!pid || !isAnnounce(pid, regIdOf(file))) return false;
    return !isLead(me, pid);
  }
  const lockMsg = () => 'Only leads post here. You can react, or reply to a message.';

  // ---------- emoji ----------
  const emo = name => db.emoji.find(e => e.name === name) || null;
  const hasEmoji = e => { const m = /^:([a-z0-9_]{2,32}):$/.exec(String(e || '')); return !!(m && emo(m[1])); };
  const emojiOut = () => db.emoji.map(e => ({ name: e.name, file: e.file, by: e.by }));

  // ---------- status: away / do not disturb (with a timer) ----------
  const statusOf = mid => { const d = db.dnd[mid]; return { presence: profiles ? profiles.presenceOf(mid) : 'online', until: (d && d.until) || null, auto: !!(d && d.auto) }; };
  function setStatus(me, body) {
    const kind = ['active', 'away', 'dnd'].includes(body.kind) ? body.kind : null;
    const patch = {};
    if (kind) patch.presence = kind === 'active' ? 'online' : kind === 'away' ? 'idle' : 'dnd';
    if ('text' in body || 'emoji' in body) patch.status = (body.text || body.emoji) ? { text: String(body.text || '').slice(0, 80), emoji: body.emoji || null, clear: body.clear || 'never', until: body.statusUntil || undefined } : null;
    if (profiles && Object.keys(patch).length) profiles.patchMine(me, patch);
    if (kind) {
      const until = kind === 'active' ? null : Date.parse(body.until);
      if (kind !== 'active' && (Number.isFinite(until) && until > now() || body.auto)) db.dnd[me.id] = { until: Number.isFinite(until) && until > now() ? new Date(Math.min(until, now() + 31 * 864e5)).toISOString() : null, ...(body.auto && kind === 'away' ? { auto: true } : {}) };
      else delete db.dnd[me.id];
      save();
    }
    return statusOf(me.id);
  }
  function sweepStatus() {
    let n = 0;
    for (const [mid, d] of Object.entries(db.dnd)) {
      if (!d || !d.until || Date.parse(d.until) > now()) continue;
      delete db.dnd[mid]; n++;
      const m = member(mid); if (m && profiles) try { profiles.patchMine(m, { presence: 'online' }); } catch {}
      sendTo(mid, { type: 'chan2-status', status: statusOf(mid) });
    }
    if (n) save();
  }

  // ---------- retention ----------
  const daysFor = file => { const o = db.retention.chans[file]; return o === undefined || o === null ? db.retention.tribe | 0 : o | 0; };
  function sweepRetention() {
    let deleted = 0;
    const files = new Set();
    for (const p of P.all()) { files.add(P.channelOf(p.id)); for (const c of chans.listFor(p.id)) if (c.id !== 'general') files.add(c.id); }
    for (const file of files) {
      const days = daysFor(file); if (!days) continue;
      const cutoff = new Date(now() - days * 864e5).toISOString();
      const path = store.p('chat', file + '.jsonl'); let text; try { text = fs.readFileSync(path, 'utf8'); } catch { continue; }
      const pinned = new Set(store.readJSON(`chat/${file}.pins.json`, []) || []);
      let gone = 0;
      const keep = text.split('\n').filter(l => { if (!l) return false; let m; try { m = JSON.parse(l); } catch { return true; } if (m.at && m.at < cutoff && !pinned.has(m.id)) { gone++; return false; } return true; });
      if (!gone) continue;
      const tmp = path + '.' + process.pid + '.tmp'; fs.writeFileSync(tmp, keep.length ? keep.join('\n') + '\n' : ''); fs.renameSync(tmp, path);
      deleted += gone;
      broadcast({ type: 'chan2-retention', channel: file, deleted: gone });
    }
    db.lastSweep = new Date(now()).toISOString().slice(0, 10); save();
    if (deleted) activity(null, 'retention-run', null, { deleted });
    return deleted;
  }
  function daily() { sweepStatus(); if (new Date(now()).toISOString().slice(0, 10) !== db.lastSweep && (db.retention.tribe || Object.values(db.retention.chans).some(Boolean))) try { sweepRetention(); } catch (e) { console.error(e); } }
  if (tick) { setInterval(sweepStatus, 20_000).unref(); setInterval(daily, 3600_000).unref(); setTimeout(daily, 15_000).unref(); }

  // ---------- the view ----------
  function stateFor(me) {
    const pid = pidNow(), ids = new Set(chanIds(pid));
    const sections = (db.sections[pid] || []).map(s => ({ id: s.id, name: s.name, chans: s.chans.filter(c => ids.has(c)) }));
    return { sections, order: (db.order[pid] || []).filter(c => ids.has(c)), announce: (db.announce[pid] || []).filter(c => ids.has(c)),
      retention: { tribe: db.retention.tribe | 0, chans: Object.fromEntries(Object.entries(db.retention.chans).filter(([f]) => projOfFile(f) === pid).map(([f, d]) => [regIdOf(f), d])) },
      emoji: emojiOut(), prefs: prefs(me.id), lead: isLead(me, pid), status: statusOf(me.id), days: DAYS };
  }
  const changed = () => broadcast({ type: 'chan2-changed', project: pidNow() });

  async function route(req, res, { m, b, c, parts, me, url, readBody, send, fail }) {
    if (!me) return fail(res, 401, 'not a member of this tribe');
    const pid = pidNow();
    if (!b && m === 'GET') return send(res, 200, stateFor(me));
    if (b === 'emoji' && c && m === 'GET') {
      const f = String(c); const e = db.emoji.find(x => x.file === f);
      if (!e || !/^[a-z0-9_]+-[a-f0-9]{8}\.(png|gif|webp)$/.test(f)) return fail(res, 404, 'not found');
      let buf; try { buf = fs.readFileSync(store.p('.tribe', 'emoji', f)); } catch { return fail(res, 404, 'not found'); }
      res.writeHead(200, { 'Content-Type': EMO_MIME[f.split('.').pop()], 'Content-Length': buf.length, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=604800, immutable', 'Content-Security-Policy': "default-src 'none'; sandbox" });
      return res.end(buf);
    }
    if (b === 'seen' && m === 'GET') {
      const file = fileOf(String(url.searchParams.get('ch') || 'general'), pid);
      if (!canRead(me, file)) return fail(res, 403, 'you can\'t read that conversation');
      if (!prefs(me.id).receipts) return send(res, 200, { seen: [], off: true, small: true });
      const aud = audience(file);
      if (aud.length > SMALL) return send(res, 200, { seen: [], off: false, small: false });
      const r = reads[file] || {};
      return send(res, 200, { seen: aud.filter(x => x.id !== me.id && prefs(x.id).receipts && r[x.id]).map(x => ({ id: x.id, at: r[x.id] })), off: false, small: true });
    }
    if (b === 'clock' && m === 'POST' && testClock) { const body = await readBody(req); skew = Number(body.skewMs) || 0; daily(); sweepStatus(); return send(res, 200, { now: new Date(now()).toISOString(), skew }); }
    if (me.role === 'agent') return fail(res, 403, 'AI helpers can\'t change this');
    if (b === 'read' && m === 'POST') {
      const body = await readBody(req), file = fileOf(String(body.ch || 'general'), pid), at = String(body.at || '');
      if (!canRead(me, file)) return fail(res, 403, 'you can\'t read that conversation');
      if (!/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(at)) return fail(res, 400, 'bad time');
      const r = (reads[file] = reads[file] || {});
      if (!r[me.id] || r[me.id] < at) {
        r[me.id] = at; saveReads();
        if (prefs(me.id).receipts) { const aud = audience(file); if (aud.length <= SMALL) for (const x of aud) if (x.id !== me.id) sendTo(x.id, { type: 'chan2-read', channel: file, ch: regIdOf(file), member: me.id, at }); }
      }
      return send(res, 200, { ok: true });
    }
    if (b === 'prefs' && m === 'PUT') {
      const body = await readBody(req), p = (db.prefs[me.id] = { ...prefs(me.id) });
      if (typeof body.receipts === 'boolean') p.receipts = body.receipts;
      if (typeof body.autoAway === 'boolean') p.autoAway = body.autoAway;
      if (Array.isArray(body.collapsed)) p.collapsed = body.collapsed.filter(x => typeof x === 'string' && /^s-[a-f0-9]{6}$/.test(x)).slice(0, 60);
      save(); return send(res, 200, { prefs: prefs(me.id) });
    }
    if (b === 'status' && m === 'PUT') {
      const body = await readBody(req);
      try { const st = setStatus(me, body); return send(res, 200, { status: st }); } catch (e) { return fail(res, e.status || 400, e.message); }
    }
    if (me.role === 'spectator') return fail(res, 403, 'spectators can read but not change this');
    if (b === 'emoji' && m === 'POST' && !c) {
      const body = await readBody(req, 1024 * 1024);
      const name = String(body.name || '').toLowerCase().replace(/^:|:$/g, '');
      if (!NAME_RE.test(name)) return fail(res, 400, 'names use a-z, 0-9 and _ (2 to 32 letters)');
      if (emo(name)) return fail(res, 409, `:${name}: already exists`);
      if (db.emoji.length >= MAX_EMOJI) return fail(res, 409, `up to ${MAX_EMOJI} emoji per tribe`);
      const mime = String(body.mime || '').split(';')[0].trim().toLowerCase(), ext = EMO_EXT[mime];
      if (!ext) return fail(res, 415, 'emoji can be PNG, GIF or WebP');
      const buf = Buffer.from(String(body.data || '').replace(/^data:[^,]*,/, ''), 'base64');
      if (!buf.length) return fail(res, 400, 'empty file');
      if (buf.length > MAX_EMOJI_BYTES) return fail(res, 413, 'emoji up to 256 KB');
      const d = dims(buf, ext);
      if (!d) return fail(res, 415, 'that file is not the picture it says it is');
      if (d[0] > MAX_PX || d[1] > MAX_PX || !d[0] || !d[1]) return fail(res, 400, `emoji up to ${MAX_PX} pixels wide`);
      const file = `${name}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
      fs.writeFileSync(store.p('.tribe', 'emoji', file), buf);
      db.emoji.push({ name, file, by: me.id, at: new Date(now()).toISOString() }); save(); changed();
      activity(me, 'emoji-add', null, { name });
      return send(res, 200, { emoji: { name, file, by: me.id } });
    }
    if (b === 'emoji' && c && m === 'DELETE') {
      const e = emo(String(c).replace(/^:|:$/g, '')); if (!e) return fail(res, 404, 'no such emoji');
      if (e.by !== me.id && !isLead(me, pid)) return fail(res, 403, 'only leads remove other people\'s emoji');
      db.emoji = db.emoji.filter(x => x !== e); save(); try { fs.unlinkSync(store.p('.tribe', 'emoji', e.file)); } catch {}
      changed(); activity(me, 'emoji-remove', null, { name: e.name });
      return send(res, 200, { ok: true });
    }
    if (!isLead(me, pid)) return fail(res, 403, 'only leads change this');
    if (b === 'sections' && m === 'PUT') {
      const body = await readBody(req), ids = new Set(chanIds(pid)), used = new Set();
      const take = list => (Array.isArray(list) ? list : []).map(String).filter(c => ids.has(c) && !used.has(c) && used.add(c));
      const secs = (Array.isArray(body.sections) ? body.sections : []).slice(0, 20).map(s => ({
        id: /^s-[a-f0-9]{6}$/.test(String(s && s.id)) ? s.id : 's-' + crypto.randomBytes(3).toString('hex'),
        name: String((s && s.name) || '').replace(/\s+/g, ' ').trim().slice(0, 32), chans: take(s && s.chans) })).filter(s => s.name);
      db.sections[pid] = secs; db.order[pid] = take(body.order); save(); changed();
      return send(res, 200, stateFor(me));
    }
    if (b === 'announce' && m === 'PUT') {
      const body = await readBody(req), ch = String(body.ch || '');
      if (!chanIds(pid).includes(ch)) return fail(res, 404, 'no such channel');
      const set = new Set(db.announce[pid] || []); body.on ? set.add(ch) : set.delete(ch); db.announce[pid] = [...set]; save(); changed();
      activity(me, 'announce', null, { channel: ch, on: !!body.on });
      return send(res, 200, stateFor(me));
    }
    if (b === 'retention' && !c && m === 'PUT') {
      const body = await readBody(req);
      const days = body.days === null ? null : Number(body.days);
      if (days !== null && !DAYS.includes(days)) return fail(res, 400, 'choose never, 30, 90 or 365 days');
      if (body.ch) {
        if (!chanIds(pid).includes(String(body.ch))) return fail(res, 404, 'no such channel');
        const file = fileOf(String(body.ch), pid);
        if (days === null) delete db.retention.chans[file]; else db.retention.chans[file] = days;
      } else db.retention.tribe = days || 0;
      save(); changed();
      activity(me, 'retention', null, { channel: body.ch || null, days });
      return send(res, 200, stateFor(me));
    }
    if (b === 'retention' && c === 'run' && m === 'POST') return send(res, 200, { deleted: sweepRetention() });
    return fail(res, 405, 'not allowed');
  }

  return { route, locked, lockMsg, hasEmoji, isLead, sweepRetention, sweepStatus, dims };
};

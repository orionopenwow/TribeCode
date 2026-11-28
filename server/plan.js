// Planning: calendar events (calendar/<id>.md), task due dates, and reminders.
// Events are Markdown files with front-matter so people, agents and git all read the same thing:
//   title, start, end (ISO), attendees [memberId], huddle (bool), repeat ('weekly' | 'weekdays' | 'daily' | null),
//   remind (minutes, optional), allDay (bool) with day / endDay ('YYYY-MM-DD', endDay inclusive: the days stay the same
//   days for everyone, whatever their time zone), ritual ('standup' | 'weekly-review' | 'retro' …, optional: server/rituals.js runs it)
// The reminder loop emits bus.notify({ type: 'reminder' }) to attendees/assignees and posts a chat line with
// a "Join huddle" button when a scheduled huddle starts.
'use strict';
const bus = require('./bus');

const DAY = 86_400_000;
const isDay = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isoOk = v => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const midnight = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDay = (s, n) => { const d = midnight(s); d.setDate(d.getDate() + n); return localDay(d); };
const dayDiff = (a, b) => Math.round((midnight(b) - midnight(a)) / DAY);
const localDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Every start of an event that overlaps [from, to). Weekly series step in local time so 9am stays 9am across DST.
function occurrences(ev, from, to) {
  const s0 = Date.parse(ev.start), len = Math.max(0, Date.parse(ev.end) - s0) || 30 * 60_000;
  const out = [];
  if (!['weekly', 'weekdays', 'daily'].includes(ev.repeat)) { if (s0 < to && s0 + len > from) out.push({ start: s0, end: s0 + len }); return out; }
  const until = ev.until ? Date.parse(ev.until) + DAY : Infinity, step = ev.repeat === 'weekly' ? 7 : 1;   // weekdays/daily step a day (local time)
  const d = new Date(s0);
  if (s0 + len <= from) { const skip = Math.floor((from - len - s0) / (step * DAY)) - 1; if (skip > 0) d.setDate(d.getDate() + skip * step); }
  for (let i = 0; i < 1000; i++) {
    const t = d.getTime(); if (t >= to || t >= until) break;
    const wk = d.getDay(), weekend = wk === 0 || wk === 6;
    if (t + len > from && !(ev.repeat === 'weekdays' && weekend) && !(ev.skip || []).includes(new Date(t).toISOString())) out.push({ start: t, end: t + len });
    d.setDate(d.getDate() + step);
  }
  return out;
}

module.exports = function plan({ store, id, str, broadcast, postChat, getMembers, loadTasks, nameOf, eachProject = fn => fn(), here = () => ({}) }) {   // here(): { project, people } of the project a reminder runs in   // eachProject: run fn inside every project (reminders)
  let ritualHook = null, ritualGuard = null, ritualGuardMsg = '';
  let mt = null;   // p14 meetings (server/meetings.js): { visible(ev, me), deliver(ev, msg) -> bool, mayEdit(ev, me), patched(prev, next, me) }
  const seen = (ev, me) => !mt || !ev || ev.kind !== 'meeting' || mt.visible(ev, me);   // harden: who may put a ritual on the calendar (server/rituals.js mayStart)   // server/rituals.js: a ritual event (standup…) starting -> collect answers in chat, write the doc
  const rel = eid => `calendar/${eid}.md`;
  const okId = v => /^e-[a-z0-9-]{3,40}$/i.test(v);
  try { require('node:fs').mkdirSync(store.p('calendar'), { recursive: true }); } catch {}

  function all() {
    return store.listMd('calendar').map(f => { const r = store.readMd(f); return r && r.meta.id ? { ...r.meta, notes: r.body } : null; }).filter(Boolean);
  }
  const get = eid => { const r = okId(eid) && store.readMd(rel(eid)); return r && r.meta.id ? { ...r.meta, notes: r.body } : null; };
  function save(ev) {
    const { notes = '', ...meta } = ev;
    store.writeMd(rel(ev.id), meta, notes);
    if (!(mt && ev.kind === 'meeting' && mt.deliver(ev, { type: 'event', event: ev }))) broadcast({ type: 'event', event: ev });   // p14: a DM meeting reaches only its two people
    return ev;
  }

  // Validate and normalize a create/patch body. Returns { error } or the cleaned fields.
  function clean(b, prev = {}) {
    const out = {};
    if (b.title !== undefined) out.title = str(b.title, 160) || 'Untitled event';
    if (b.start !== undefined) { if (!isoOk(b.start)) return { error: 'bad start' }; out.start = new Date(b.start).toISOString(); }
    const start = Date.parse(out.start || prev.start);
    if (b.end !== undefined) { if (!isoOk(b.end)) return { error: 'bad end' }; out.end = new Date(b.end).toISOString(); }
    else if (b.duration !== undefined) out.end = new Date(start + Math.min(Math.max(Number(b.duration) || 30, 5), 24 * 60) * 60_000).toISOString();
    else if (out.start && prev.end) out.end = new Date(start + (Date.parse(prev.end) - Date.parse(prev.start))).toISOString();
    else if (!prev.end) out.end = new Date(start + 30 * 60_000).toISOString();
    if (out.end && Date.parse(out.end) <= start) out.end = new Date(start + 15 * 60_000).toISOString();
    if (b.attendees !== undefined) {
      const ms = getMembers(); const list = Array.isArray(b.attendees) ? b.attendees : [];
      out.attendees = [...new Set(list.map(a => { const s = String(a); const m = ms.find(x => x.id === s) || ms.find(x => x.name.toLowerCase() === s.toLowerCase()) || ms.find(x => x.name.toLowerCase().split(/\s+/)[0] === s.toLowerCase()); return m && m.id; }).filter(Boolean))];
    }
    if (b.huddle !== undefined) out.huddle = !!b.huddle;
    if (b.allDay !== undefined) out.allDay = !!b.allDay;
    if (out.allDay || (prev.allDay && b.allDay === undefined)) {   // all-day: the days are the truth; start/end follow them (this computer's midnight)
      const day = isDay(b.day) ? b.day : isDay(prev.day) && !out.start ? prev.day : localDay(new Date(out.start || prev.start));
      let endDay = isDay(b.endDay) ? b.endDay : isDay(prev.endDay) && prev.day ? addDay(day, dayDiff(prev.day, prev.endDay)) : day;
      if (endDay < day) endDay = day;
      if (dayDiff(day, endDay) > 366) endDay = addDay(day, 366);
      Object.assign(out, { allDay: true, day, endDay, start: midnight(day).toISOString(), end: midnight(addDay(endDay, 1)).toISOString() });
    } else if (b.allDay === false) { out.day = null; out.endDay = null; }
    if (b.repeat !== undefined) out.repeat = ['weekly', 'weekdays', 'daily'].includes(b.repeat) ? b.repeat : null;
    if (b.ritual !== undefined) out.ritual = /^[a-z][a-z0-9-]{1,30}$/.test(String(b.ritual || '')) ? String(b.ritual) : null;
    if (b.remind !== undefined) out.remind = b.remind === null ? null : b.remind === false || Number(b.remind) < 0 ? -1 : Math.min(Math.max(Number(b.remind) || 0, 0), 7 * 24 * 60);   // -1 (or false): no reminder
    if (b.notes !== undefined) out.notes = str(b.notes, 20000);
    if (b.skipOne !== undefined && isoOk(b.skipOne)) out.skip = [...new Set([...(prev.skip || []), new Date(b.skipOne).toISOString()])].slice(-200);   // "Delete this one" of a repeating event
    if (b.kind === 'meeting') out.kind = 'meeting';   // p14: meeting fields (server/meetings.js validates them before they get here)
    for (const k of ['scope', 'dm', 'channel', 'agenda', 'notesOn', 'cancelled', 'rsvp', 'tz', 'msg']) if (b.kind === 'meeting' || prev.kind === 'meeting') { if (b[k] !== undefined) out[k] = b[k]; }
    return out;
  }

  function create(b, by) {
    if (b && b.allDay && isDay(b.day) && !isoOk(b.start)) b = { ...b, start: midnight(b.day).toISOString() };
    if (!b || !isoOk(b.start)) return { error: 'start required' };
    const c = clean({ title: 'Untitled event', attendees: [], ...b }); if (c.error) return c;
    const now = new Date().toISOString();
    const ev = { id: `e-${Date.now().toString(36)}-${id(4).toLowerCase().replace(/[^a-z0-9]/g, 'x')}`, by, created: now, updated: now, huddle: false, repeat: null, ...c };
    if (!ev.attendees.includes(by) && getMembers().some(m => m.id === by && m.role !== 'agent')) ev.attendees.unshift(by);
    return { event: save(ev) };
  }

  function expand(from, to) {
    const out = [];
    for (const ev of all()) for (const o of occurrences(ev, from, to))
      out.push({ id: ev.id, key: `${ev.id}@${new Date(o.start).toISOString()}`, title: ev.title, start: new Date(o.start).toISOString(), end: new Date(o.end).toISOString(),
        attendees: ev.attendees || [], huddle: !!ev.huddle, repeat: ev.repeat || null, ritual: ev.ritual || null, by: ev.by, remind: ev.remind ?? null,
        ...(ev.allDay && isDay(ev.day) ? (() => { const k = Math.round((o.start - Date.parse(ev.start)) / DAY), day = addDay(ev.day, k); return { allDay: true, day, endDay: addDay(day, dayDiff(ev.day, isDay(ev.endDay) ? ev.endDay : ev.day)) }; })() : {}),
        ...(ev.kind === 'meeting' ? { kind: 'meeting', scope: ev.scope || 'project', dm: ev.dm || null, cancelled: !!ev.cancelled } : {}) });
    return out.sort((a, b) => a.start.localeCompare(b.start));
  }
  const dueTasks = (fromDay, toDay) => loadTasks().filter(t => isDay(t.due) && t.due >= fromDay && t.due <= toDay)
    .map(t => ({ id: t.id, title: t.title, due: t.due, status: t.status, assignee: t.assignee || null }));

  function upcoming(n = 3, me) {
    const now = Date.now(), today = localDay(new Date());
    const evs = expand(now, now + 60 * DAY).filter(e => Date.parse(e.end) > now && !e.cancelled && seen(e, me)).map(e => ({ ...e, kind: 'event', at: e.start, meeting: e.kind === 'meeting' }));
    const tasks = loadTasks().filter(t => isDay(t.due) && t.status !== 'done').map(t => ({ kind: 'task', at: t.due + 'T23:59:00', id: t.id, title: t.title, due: t.due, status: t.status, assignee: t.assignee || null, overdue: t.due < today }));
    // Overdue tasks first (they need attention), then everything by time.
    return [...tasks.filter(t => t.overdue), ...[...evs, ...tasks.filter(t => !t.overdue)].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))].slice(0, n);
  }

  // ---------- reminders ----------
  const SENT = '.tribe/reminders-sent.json';
  const sentBy = new Map();   // per project (store.p is the project's folder): each project keeps its own list
  const sentNow = () => { const k = store.p('.tribe'); if (!sentBy.has(k)) sentBy.set(k, store.readJSON(SENT, {})); return sentBy.get(k); };
  const mark = k => { const sent = sentNow(); sent[k] = Date.now(); const cut = Date.now() - 30 * DAY; for (const [x, t] of Object.entries(sent)) if (t < cut) delete sent[x]; store.writeJSON(SENT, sent); };
  const leadMs = ev => (ev.remind !== undefined && ev.remind !== null ? Math.max(0, Number(ev.remind)) * 60_000 : Number(process.env.TRIBE_REMINDER_LEAD_MS) || 10 * 60_000);
  const fmtTime = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });   // with the zone: friends may live elsewhere

  function tick(now = Date.now()) { eachProject(() => tickHere(now)); }   // every project, not only the first one
  function tickHere(now) {
    const evs = all(), sent = sentNow();
    for (const ev of evs) {
      if (ev.kind === 'meeting') continue;
      const quiet = Number(ev.remind) < 0 || (ev.allDay && (ev.remind === undefined || ev.remind === null));   // no reminder asked; an all-day event reminds only when asked to (huddle lines and rituals still run)
      const lead = leadMs(ev);
      for (const o of occurrences(ev, now - 5 * 60_000, now + lead + 1)) {
        const key = `${ev.id}@${new Date(o.start).toISOString()}`;
        if (!quiet && o.start - lead <= now && o.start > now - 5 * 60_000 && !sent['r:' + key]) {
          mark('r:' + key);
          const mins = Math.max(0, Math.round((o.start - now) / 60_000));
          const h = here();   // the project's own notification settings apply; "everyone" means everyone in this project
          bus.notify({ type: 'reminder', to: ev.attendees && ev.attendees.length ? ev.attendees : (h.people || 'all'), priority: 'normal', view: 'calendar', ref: ev.id, ...(h.project ? { project: h.project } : {}),
            title: ev.huddle ? `Huddle: ${ev.title}` : ev.title, body: mins ? `Starts in ${mins} min · ${fmtTime(o.start)}` : `Starting now · ${fmtTime(o.start)}`,
            ...(ev.huddle ? { actions: [{ id: 'join-huddle', label: 'Join huddle' }] } : {}) });
        }
        if (ev.huddle && o.start <= now && o.start > now - 5 * 60_000 && !sent['h:' + key]) {
          mark('h:' + key);
          const who = (ev.attendees || []).map(nameOf).join(', ');
          postChat('general', 'tribecode', `🎙️ Scheduled huddle **${ev.title}** is starting${who ? ` · ${who}` : ''}. Join the huddle.`);
        }
        if (ev.ritual && ritualHook && o.start <= now && o.start > now - 5 * 60_000 && !sent['q:' + key]) {
          mark('q:' + key);
          try { ritualHook(ev, o.start); } catch (e) { console.error(e); }
        }
      }
    }
    // Tasks due today: remind the assignee once, on the morning of.
    const d = new Date(now), today = localDay(d), hour = Number(process.env.TRIBE_MORNING_HOUR ?? 9);
    if (d.getHours() >= hour) for (const t of loadTasks()) {
      if (t.due !== today || t.status === 'done' || sent[`t:${t.id}@${today}`]) continue;
      mark(`t:${t.id}@${today}`);
      bus.notify({ type: 'reminder', to: [t.assignee || t.by].filter(Boolean), priority: 'normal', view: 'tasks', ref: t.id, title: `Due today: ${t.title}`, body: 'This task is due today.' });
    }
  }
  const TICK = Number(process.env.TRIBE_REMINDER_TICK_MS) || 30_000;
  const timer = setInterval(() => { try { tick(); } catch (e) { console.error(e); } }, TICK); timer.unref();
  setTimeout(() => { try { tick(); } catch {} }, 1500).unref();

  // ---------- routes: /api/calendar ----------
  async function route(req, res, { m, b, me, url, readBody, send, fail }) {
    if (m === 'GET' && b === 'upcoming') return send(res, 200, { items: upcoming(Math.min(Number(url.searchParams.get('n')) || 3, 20), me) });
    if (m === 'GET' && !b) {
      const from = Date.parse(url.searchParams.get('from')) || Date.now() - 7 * DAY, to = Date.parse(url.searchParams.get('to')) || from + 42 * DAY;
      if (to - from > 400 * DAY) return fail(res, 400, 'range too large');
      return send(res, 200, { events: all().filter(e => seen(e, me)), occurrences: expand(from, to).filter(e => seen(e, me)), tasks: dueTasks(localDay(new Date(from - DAY)), localDay(new Date(to + DAY))) });
    }
    if (m === 'GET' && b) { const ev = get(b); return ev && seen(ev, me) ? send(res, 200, { event: ev }) : fail(res, 404, 'event not found'); }
    if (me.role === 'spectator') return fail(res, 403, 'spectators are read-only');
    if (m === 'POST' && !b) { const body = await readBody(req); if (body && body.ritual && ritualGuard && !ritualGuard(me)) return fail(res, 403, ritualGuardMsg); const r = create(body, me.id); return r.error ? fail(res, 400, r.error) : send(res, 200, r); }
    const ev = b && get(b); if (!ev || !seen(ev, me)) return fail(res, 404, 'event not found');
    if (ev.kind === 'meeting' && mt && !mt.mayEdit(ev, me)) return fail(res, 403, 'only the organizer or a project lead changes this meeting');
    if (m === 'PATCH') {
      const pb = await readBody(req); if (pb && pb.ritual && ritualGuard && !ritualGuard(me)) return fail(res, 403, ritualGuardMsg);
      const c = clean(pb, ev); if (c.error) return fail(res, 400, c.error);
      const next = { ...ev, ...c, updated: new Date().toISOString(), updatedBy: me.id };
      if (c.start && c.start !== ev.start) { const sent = sentNow(); for (const k of Object.keys(sent)) if (k.includes(ev.id + '@')) delete sent[k]; }   // moved: remind again
      save(next); if (ev.kind === 'meeting' && mt) mt.patched(ev, next, me);
      return send(res, 200, { event: next });
    }
    if (m === 'DELETE') { store.remove(rel(ev.id)); if (!(mt && ev.kind === 'meeting' && mt.deliver(ev, { type: 'event-removed', id: ev.id }))) broadcast({ type: 'event-removed', id: ev.id }); return send(res, 200, { ok: true }); }
    return null;
  }

  return { route, all, get, create, save, clean, expand, upcoming, tick, occurrences, meetings: h => { mt = h; }, onRitual: fn => { ritualHook = fn; }, guardRitual: (fn, msg) => { ritualGuard = fn; ritualGuardMsg = msg; } };
};
module.exports.occurrences = occurrences;

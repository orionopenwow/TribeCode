// Keep the tribe going on GitHub when everyone's offline (docs/GITHUB-MAILBOX.md, docs/GITHUB-MAILBOX-RESEARCH.md).
//
// Opt-in per project, off by default, and only with Backup on GitHub connected and the owner signed in to GitHub.
//   Mirror    every TICK (~30 s) when something changed: the project's channel (the last 300 messages) and its task list
//             go to the backup's orphan line `tribe-data`, in the tribe's own files (_tribe). Never DMs, other channels,
//             sealed messages, media, sign-ins or keys (app/ui/ghmailcore.js cleanEvent).
//   Fold in   on start, every tick, and when a friend reconnects (POST /catchup): friends' own files are read and events
//             this computer hasn't seen go through the normal paths (postChat, saveTask) so the rules still apply: the
//             author must be a member who can see the project, not a spectator, AI helper or muted, the file must be
//             their own, and a task change needs the same right as in the app. Refused events are counted, never retried.
//   Publish   the website (or app) files to a `gh-pages` line of the same repository, and GitHub Pages on from it.
// The GitHub token is the owner's saved sign-in (workspace.js secrets): never sent to a browser, never logged.
//
// HTTP:
//   GET  /api/ghmailbox?project=        { on, can, ready, why, repo, line, lastMirror, lastRead, rejected, pages }
//   PUT  /api/ghmailbox                 { project, on }      the host or the project lead
//   POST /api/ghmailbox/catchup         { project }          any member who sees it: read friends' files now, then mirror
//   POST /api/ghmailbox/publish         { project }          members who can change it (not AI helpers or spectators)
// Test hooks: TRIBE_GITHUB_API (the base URL), TRIBE_GHMB_TICK_MS.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const core = require('../app/ui/ghmailcore.js');

const TICK_MS = Number(process.env.TRIBE_GHMB_TICK_MS) || 30_000;
const WINDOW = 300, SEEN_MAX = 5000, PAGES_LINE = 'gh-pages';
const MAX_PAGE_FILES = 600, MAX_PAGE_BYTES = 90 * 1024 * 1024;
const SKIP = /^(\..*|node_modules|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|.*\.(pem|key|p12|pfx|keystore|jks|kdbx)|credentials(\..*)?|secrets?)$/i;
const API = () => String(process.env.TRIBE_GITHUB_API || 'https://api.github.com').replace(/\/+$/, '');
const fail = (status, msg) => Object.assign(new Error(msg), { status });
const sha1 = s => crypto.createHash('sha1').update(s).digest('hex');

module.exports = function ghMailbox({ P, W, base, store, getMembers, perms, syncLoad, postChat, tasks, designFiles = null, broadcast = () => {}, log = () => {} }) {
  const FILE = '.tribe/ghmailbox.json';
  const all = () => { const d = base.readJSON(FILE, null) || {}; d.p = d.p || {}; return d; };
  const one = pid => { const d = all(); return d.p[pid] || {}; };
  const put = (pid, fn) => { const d = all(); d.p[pid] = d.p[pid] || {}; fn(d.p[pid]); fs.mkdirSync(base.p('.tribe'), { recursive: true }); base.writeJSON(FILE, d); return d.p[pid]; };
  const member = id => getMembers().find(m => m.id === id) || null;
  const inP = (pid, fn) => (P.inProject ? P.inProject(pid, fn) : fn());

  // ---------- where, and with whose sign-in ----------
  const backupOf = pid => { try { const s = syncLoad(pid).settings || {}; return s.kind === 'github' && s.repo ? s.repo : ''; } catch { return ''; } };
  const tokenOf = me => { try { return (me && W.readSecret(me.id).githubToken) || ''; } catch { return ''; } };
  const hostToken = () => { const h = getMembers().find(m => m.role === 'host' && W.hasToken(m.id)); return h ? tokenOf(h) : ''; };
  const clients = new Map();   // pid -> { repo, token, c }: keeps the ETags and the blob cache between ticks
  function clientFor(pid, token) {
    const repo = backupOf(pid); token = token || hostToken();
    if (!repo || !token) return null;
    const k = clients.get(pid);
    if (k && k.repo === repo && k.token === token) return k.c;
    const c = core.client({ api: API(), token, repo }); clients.set(pid, { repo, token, c }); return c;
  }
  function readiness(pid) {
    if (!backupOf(pid)) return { ready: false, why: 'Turn on Backup on GitHub first.' };
    if (!hostToken()) return { ready: false, why: 'The owner signs in to GitHub on the tribe’s computer first.' };
    return { ready: true, why: '' };
  }

  // ---------- who ----------
  const lead = (me, pid) => !!me && me.role !== 'agent' && (me.role === 'host' || ((P.get(pid) || {}).members || {})[me.id] === 'host' || !!(perms && perms.can(me, 'settings.edit', pid)));
  const writer = (me, pid) => !!me && !['spectator', 'guest', 'agent'].includes(me.role) && P.canSee(me, pid);

  // ---------- mirror: this computer's own files ----------
  function chatWindow(pid) {
    const ch = P.channelOf(pid);
    let rows = []; try { rows = inP(pid, () => store.readJSONL(`chat/${ch}.jsonl`, WINDOW)); } catch {}
    return rows.filter(m => m && !m.deleted && !m.enc && typeof m.text === 'string' && m.text.trim())
      .map(m => core.cleanEvent({ t: 'chat', id: m.id, by: m.by, at: m.at, text: m.text, cid: m.cid })).filter(Boolean);
  }
  function taskSnap(pid) {
    let list = []; try { list = inP(pid, () => tasks.load()); } catch {}
    return list.filter(t => !t.project || t.project === pid).map(core.cleanTask).filter(Boolean);
  }
  async function mirror(pid) {
    const c = clientFor(pid); if (!c) return { wrote: 0 };
    const names = {}; getMembers().forEach(m => { if (m && m.id && m.role !== 'spectator') names[m.id] = String(m.name || m.id).slice(0, 40); });
    const want = {
      [core.paths.chat(pid, core.TRIBE)]: core.jsonl(chatWindow(pid)),
      [core.paths.taskSnap(pid)]: JSON.stringify({ tasks: taskSnap(pid) }),
      [core.paths.tribe(pid)]: JSON.stringify({ v: 1, project: pid, name: (P.get(pid) || {}).name || '', names }),
    };
    const had = one(pid).hashes || {}, todo = {};
    for (const [p, text] of Object.entries(want)) if (had[p] !== sha1(text)) todo[p] = text;
    if (!Object.keys(todo).length) return { wrote: 0 };
    await c.commit(todo, { message: 'TribeCode: the tribe’s latest' });
    put(pid, s => { s.hashes = { ...(s.hashes || {}) }; for (const [p, t] of Object.entries(todo)) s.hashes[p] = sha1(t); s.lastMirror = new Date().toISOString(); });
    return { wrote: Object.keys(todo).length };
  }

  // ---------- fold in: friends' own files ----------
  const seenOf = pid => new Set((all().seen || {})[pid] || []);
  function remember(pid, ids) {
    if (!ids.length) return;
    const d = all(); d.seen = d.seen || {}; d.seen[pid] = [...new Set([...(d.seen[pid] || []), ...ids])].slice(-SEEN_MAX); base.writeJSON(FILE, d);
  }
  function why(ev, pid) {   // -> a reason this event is refused, or ''
    const m = member(ev.by);
    if (!m) return 'not a member';
    if (m.role === 'agent' || m.role === 'spectator' || m.role === 'spectator-agent') return 'cannot post';
    if (!P.canSee(m, pid)) return 'not in this project';
    if (ev.t === 'chat' && perms && perms.muteBlock && perms.muteBlock(m)) return 'muted';
    return '';
  }
  function fold(pid, ev) {
    const m = member(ev.by), ch = P.channelOf(pid);
    if (ev.t === 'chat') {
      const recent = inP(pid, () => store.readJSONL(`chat/${ch}.jsonl`, 600));
      if (recent.some(x => x.id === ev.id || (ev.cid && x.cid === ev.cid && x.by === ev.by))) return 'had';
      inP(pid, () => postChat(ch, ev.by, ev.text, { ...(ev.cid ? { cid: ev.cid } : {}), id: ev.id, via: 'github' }));
      return 'ok';
    }
    const list = inP(pid, () => tasks.load());
    if (ev.t === 'task.add') {
      if (list.some(t => t.id === ev.task.id)) return 'had';
      const now = new Date().toISOString();
      const t = { id: ev.task.id, title: ev.task.title, status: ev.task.status, assignee: null, by: m.id, created: ev.at || now, updated: now, order: Date.now(), source: 'github', body: '', due: null, project: pid };
      inP(pid, () => tasks.save(t)); return 'ok';
    }
    if (ev.t === 'task.set') {
      const t = list.find(x => x.id === ev.task); if (!t) return 'no such task';
      const own = t.by === m.id || t.assignee === m.id;
      if (!own && !(perms && perms.can(m, 'tasks.triage', pid))) return 'not allowed to change this task';
      Object.assign(t, ev.set, { updated: new Date().toISOString(), updatedBy: m.id }); inP(pid, () => tasks.save(t)); return 'ok';
    }
    return 'unknown';
  }
  async function readIn(pid, { fresh = false } = {}) {
    const c = clientFor(pid); if (!c) return { folded: 0 };
    const h = await c.head(core.LINE, fresh); if (!h.sha || (!h.changed && one(pid).readSha === h.sha)) return { folded: 0 };
    const { files } = await c.read(pid + '/', core.LINE, h.sha);
    const seen = seenOf(pid), done = [], refused = [];
    let folded = 0, failed = false;
    const evs = [];
    for (const [p, text] of Object.entries(files)) {
      const o = core.ownerOf(pid, p); if (!o) continue;
      for (const raw of core.parse(text)) {
        const id = raw && typeof raw.id === 'string' ? raw.id.slice(0, 40) : ''; if (!id || seen.has(id)) continue;
        const ev = core.cleanEvent(raw);
        if (!ev) { refused.push({ id, why: 'not allowed on GitHub' }); continue; }
        if (ev.by !== o.who) { refused.push({ id, why: 'written in someone else’s file' }); continue; }
        if ((o.kind === 'chat') !== (ev.t === 'chat')) { refused.push({ id, why: 'wrong file' }); continue; }
        evs.push(ev);
      }
    }
    for (const ev of core.union([evs])) {
      const no = why(ev, pid);
      if (no) { refused.push({ id: ev.id, why: no, by: ev.by }); continue; }
      let r; try { r = fold(pid, ev); } catch (e) { failed = true; log(`github mailbox: ${e.message}`); continue; }   // a failure is tried again next time
      if (r === 'ok') folded++; else if (r !== 'had') refused.push({ id: ev.id, why: r, by: ev.by });
      done.push(ev.id);
    }
    remember(pid, [...done, ...refused.map(x => x.id)]);
    put(pid, s => {
      if (!failed) s.readSha = h.sha; s.lastRead = new Date().toISOString();
      if (refused.length) { s.rejected = { n: ((s.rejected || {}).n || 0) + refused.length, last: [...refused.map(x => ({ ...x, at: s.lastRead })), ...((s.rejected || {}).last || [])].slice(0, 10) }; }
    });
    if (refused.length) log(`github mailbox: ${refused.length} change(s) from GitHub not taken in ${pid} (${refused.map(x => x.why).slice(0, 3).join(', ')})`);
    if (folded) { log(`github mailbox: caught up ${folded} change(s) from GitHub in ${pid}`); broadcast({ type: 'ghmailbox', project: pid, folded }); }
    return { folded, refused: refused.length };
  }

  // ---------- the tick ----------
  const busy = new Set();
  async function catchup(pid, o = {}) {
    if (busy.has(pid)) return { busy: true };
    busy.add(pid);
    try { const r = await readIn(pid, o); const w = await mirror(pid); return { ...r, wrote: w.wrote }; }
    finally { busy.delete(pid); }
  }
  async function tick() {
    const d = all();
    for (const [pid, s] of Object.entries(d.p)) {
      if (!s.on || !P.get(pid) || !readiness(pid).ready) continue;
      await catchup(pid).catch(e => log(`github mailbox ${pid}: ${String(e.message).replace(/(gh[pousr]_|github_pat_)[\w]+/g, '***')}`));
    }
  }
  const timer = setInterval(() => tick().catch(() => {}), TICK_MS); timer.unref && timer.unref();
  const first = setTimeout(() => tick().catch(() => {}), Math.min(3000, TICK_MS)); first.unref && first.unref();

  // ---------- Publish to GitHub Pages ----------
  function webFiles(dir) {
    const out = []; let bytes = 0;
    (function walk(d, rel) {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (SKIP.test(e.name) || e.isSymbolicLink()) continue;
        const full = path.join(d, e.name), r = rel ? rel + '/' + e.name : e.name;
        if (e.isDirectory()) { walk(full, r); continue; }
        if (!e.isFile()) continue;
        const buf = fs.readFileSync(full); bytes += buf.length; out.push({ path: r, b64: buf.toString('base64') });
        if (out.length > MAX_PAGE_FILES) throw fail(413, `More than ${MAX_PAGE_FILES} files. Make the website smaller first.`);
        if (bytes > MAX_PAGE_BYTES) throw fail(413, 'Over 90 MB. Make the pictures and sound smaller first.');
      }
    })(dir, '');
    return out;
  }
  async function publish(pid, me) {
    if (!readiness(pid).ready && !backupOf(pid)) throw fail(409, 'Turn on Backup on GitHub first.');
    const c = clientFor(pid, tokenOf(me) || hostToken()); if (!c) throw fail(409, 'The owner signs in to GitHub on the tribe’s computer first.');
    if (!designFiles) throw fail(404, 'Nothing to publish yet.');
    try { designFiles.flushAll && await designFiles.flushAll(); } catch {}
    const kind = designFiles.has(pid, 'site') ? 'site' : designFiles.has(pid, 'app') ? 'app' : null;
    const dir = kind && designFiles.dirOf(pid, kind);
    if (!dir || !fs.existsSync(path.join(dir, 'index.html'))) throw fail(404, 'Design a website or an app first. Then Publish puts it online.');
    const files = {}; for (const f of webFiles(dir)) files[f.path] = { b64: f.b64 };
    files['.nojekyll'] = '';
    try { await c.commit(files, { line: PAGES_LINE, replace: true, message: 'TribeCode: publish the website' }); }
    catch (e) { throw fail(e.status === 401 ? 401 : 502, e.status === 401 ? 'GitHub didn’t accept the sign-in. Sign in again.' : 'GitHub didn’t take the files: ' + String(e.message).slice(0, 120)); }
    let pg = { url: '', enabled: false };
    try { pg = await c.pages(PAGES_LINE); } catch (e) { pg = { url: '', enabled: false, error: e.status }; }
    const repo = backupOf(pid), [own, name] = repo.split('/');
    const url = pg.url || `https://${own.toLowerCase()}.github.io/${name}/`;
    const rec = put(pid, s => { s.pages = { url, enabled: !!pg.enabled, at: new Date().toISOString(), by: me.id, kind }; }).pages;
    broadcast({ type: 'ghmailbox', project: pid, pages: true });
    log(`published ${pid} to GitHub Pages (${Object.keys(files).length} files)`);
    return { ...rec, note: pg.enabled ? '' : 'GitHub has the files. Pages needs a public backup, or a paid GitHub plan for a private one: turn it on in the repository’s Settings › Pages.' };
  }

  // ---------- HTTP ----------
  function view(pid, me) {
    const s = one(pid), r = readiness(pid);
    return { project: pid, on: !!s.on, can: lead(me, pid), canPublish: writer(me, pid), ready: r.ready, why: r.why, repo: backupOf(pid) || null, line: core.LINE,
      lastMirror: s.lastMirror || null, lastRead: s.lastRead || null, rejected: (s.rejected || {}).n || 0, pages: s.pages || null };
  }
  async function route(req, res, { m, b, me, url, readBody, send, fail: f }) {
    if (!me) return f(res, 401, 'not a member of this tribe');
    const body = m === 'GET' ? {} : await readBody(req);
    const pid = String((m === 'GET' ? url.searchParams.get('project') : body.project) || P.current() || P.defaultId());
    if (!P.get(pid) || !P.canSee(me, pid)) return f(res, 404, 'project not found');
    try {
      if (!b && m === 'GET') return send(res, 200, view(pid, me));
      if (!b && m === 'PUT') {
        if (!lead(me, pid)) return f(res, 403, 'Only the owner or the project lead turns this on or off.');
        const on = !!body.on;
        if (on && !readiness(pid).ready) return f(res, 409, readiness(pid).why);
        put(pid, s => { s.on = on; });
        if (on) catchup(pid, { fresh: true }).catch(e => log(`github mailbox ${pid}: ${e.message}`));
        broadcast({ type: 'ghmailbox', project: pid });
        return send(res, 200, view(pid, me));
      }
      if (b === 'catchup' && m === 'POST') {
        if (!one(pid).on || !readiness(pid).ready) return send(res, 200, { folded: 0, off: true });
        return send(res, 200, await catchup(pid, { fresh: true }));
      }
      if (b === 'publish' && m === 'POST') {
        if (!writer(me, pid)) return f(res, 403, me.role === 'agent' ? 'AI helpers ask a person to press Publish.' : 'You can’t publish this project.');
        return send(res, 200, await publish(pid, me));
      }
      return f(res, 404, 'not found');
    } catch (e) { return f(res, e.status || 500, String(e.message || 'failed').replace(/(gh[pousr]_|github_pat_)[\w]+/g, '***')); }
  }

  return { route, tick, catchup, mirror, readIn, publish, view };
};

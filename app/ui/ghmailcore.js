// The GitHub mailbox core (docs/GITHUB-MAILBOX-RESEARCH.md): shared by the tribe's computer (server/ghmailbox.js) and a
// friend's device (app/ui/ghmailbox.js). Plain JS, no dependencies, runs in node and the browser.
//
// The layout, on one orphan line of the project's Backup on GitHub repository (LINE = 'tribe-data'), never mixed with code:
//   <pid>/tribe.json                     names for ids, when the tribe's computer last wrote
//   <pid>/chat/general/_tribe.jsonl      the tribe's computer: the last 300 messages of the project's channel
//   <pid>/chat/general/<personId>.jsonl  one person's messages written through GitHub (append-only events)
//   <pid>/tasks/_tribe.json              the tribe's computer: the task list
//   <pid>/tasks/<personId>.jsonl         one person's task events (task.add, task.set)
// Each writer writes only its own files. Readers union every file, drop duplicates by id (and person + cid), sort by time.
// Never written: DMs, other channels, sealed messages, media, or anything that looks like a key.
//
// Public: TribeGhMailCore = { LINE, TRIBE, paths, ownerOf, newId, cleanEvent, cleanTask, parse, jsonl, union, chatFrom,
//                             tasksFrom, client }
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TribeGhMailCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const LINE = 'tribe-data', TRIBE = '_tribe';
  const PID_RE = /^[\w-]{1,64}$/, WHO_RE = /^[\w-]{1,64}$/, ID_RE = /^[\w-]{6,40}$/, TASK_RE = /^t-[\w-]{3,40}$/;
  const STATUSES = ['backlog', 'todo', 'doing', 'review', 'done'];
  const SECRETISH = /(gh[pousr]_|github_pat_)[A-Za-z0-9_]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\bsk-[A-Za-z0-9_-]{16,}|\bAKIA[0-9A-Z]{16}\b/;
  const str = (v, n) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, n);
  const okPid = p => PID_RE.test(String(p || ''));

  const paths = {
    tribe: pid => `${pid}/tribe.json`,
    chat: (pid, who) => `${pid}/chat/general/${who}.jsonl`,
    tasks: (pid, who) => `${pid}/tasks/${who}.jsonl`,
    taskSnap: pid => `${pid}/tasks/${TRIBE}.json`,
  };
  // which person a file belongs to (null for anything that isn't a person's own file)
  function ownerOf(pid, path) {
    const m = new RegExp(`^${String(pid).replace(/[^\w-]/g, '')}/(chat/general|tasks)/([\\w-]{1,64})\\.jsonl$`).exec(String(path || ''));
    return m && m[2] !== TRIBE ? { kind: m[1] === 'tasks' ? 'tasks' : 'chat', who: m[2] } : null;
  }
  const newId = () => { const a = 'abcdefghijklmnopqrstuvwxyz0123456789'; let s = 'g'; for (let i = 0; i < 11; i++) s += a[Math.floor(Math.random() * a.length)]; return s; };

  // ---------- what may be written: a whitelist per kind ----------
  function cleanTask(t) {
    if (!t || typeof t !== 'object' || !TASK_RE.test(String(t.id || ''))) return null;
    const o = { id: t.id, title: str(t.title, 200) || 'Untitled task', status: STATUSES.includes(t.status) ? t.status : 'backlog' };
    for (const k of ['assignee', 'by', 'created', 'updated', 'due', 'type']) if (typeof t[k] === 'string' && t[k]) o[k] = str(t[k], 64);
    if (Array.isArray(t.labels)) o.labels = t.labels.slice(0, 6).map(x => str(x, 24));
    if (SECRETISH.test(o.title)) return null;
    return o;
  }
  // -> a clean event, or null when it must never leave (private, sealed, media-only, looks like a key, malformed)
  function cleanEvent(ev) {
    if (!ev || typeof ev !== 'object') return null;
    const id = str(ev.id, 40), by = str(ev.by, 64), at = str(ev.at, 40);
    if (!ID_RE.test(id) || !WHO_RE.test(by) || !Date.parse(at)) return null;
    if (ev.enc || ev.e2ee || (typeof ev.ch === 'string' && ev.ch !== 'general') || /^dm[-:]/.test(String(ev.channel || ''))) return null;
    if (ev.t === 'chat') {
      const text = str(ev.text, 4000).trim(); if (!text || SECRETISH.test(text)) return null;
      const o = { t: 'chat', id, by, at, text }; if (typeof ev.cid === 'string' && /^[\w-]{6,40}$/.test(ev.cid)) o.cid = ev.cid; return o;
    }
    if (ev.t === 'task.add') { const task = cleanTask(ev.task); return task ? { t: 'task.add', id, by, at, task } : null; }
    if (ev.t === 'task.set') {
      if (!TASK_RE.test(String(ev.task || ''))) return null;
      const set = {}, s = ev.set || {};
      if (STATUSES.includes(s.status)) set.status = s.status;
      if (typeof s.title === 'string' && s.title.trim() && !SECRETISH.test(s.title)) set.title = str(s.title, 200);
      return Object.keys(set).length ? { t: 'task.set', id, by, at, task: ev.task, set } : null;
    }
    return null;
  }

  // ---------- files ----------
  function parse(text) {
    const out = [];
    String(text || '').split('\n').forEach(l => { l = l.trim(); if (!l) return; try { const v = JSON.parse(l); if (v && typeof v === 'object') out.push(v); } catch {} });
    return out;
  }
  const jsonl = evs => evs.map(e => JSON.stringify(e)).join('\n') + (evs.length ? '\n' : '');
  // one list from many: duplicates by id, and by person + cid (the outbox's id), are dropped; sorted by time then id
  function union(lists) {
    const byId = new Map(), byCid = new Set();
    for (const l of lists) for (const e of l || []) {
      if (!e || !e.id || byId.has(e.id)) continue;
      if (e.cid) { const k = e.by + '|' + e.cid; if (byCid.has(k)) continue; byCid.add(k); }
      byId.set(e.id, e);
    }
    return [...byId.values()].sort((a, b) => String(a.at).localeCompare(String(b.at)) || String(a.id).localeCompare(String(b.id)));
  }
  // files: { path: text } of one project -> the chat, oldest first (the tribe's window plus each person's file)
  function chatFrom(pid, files) {
    const lists = [];
    for (const [p, text] of Object.entries(files || {})) {
      if (p === paths.chat(pid, TRIBE)) { lists.push(parse(text).map(e => cleanEvent({ ...e, t: 'chat' })).filter(Boolean)); continue; }
      const o = ownerOf(pid, p); if (!o || o.kind !== 'chat') continue;
      lists.push(parse(text).map(cleanEvent).filter(e => e && e.t === 'chat' && e.by === o.who));   // a file speaks only for its person
    }
    return union(lists);
  }
  // the task list: the tribe's snapshot, then each person's events in time order
  function tasksFrom(pid, files) {
    let snap = []; try { const s = JSON.parse((files || {})[paths.taskSnap(pid)] || '{}'); snap = Array.isArray(s.tasks) ? s.tasks : []; } catch {}
    const tasks = new Map(snap.map(cleanTask).filter(Boolean).map(t => [t.id, t]));
    const lists = [];
    for (const [p, text] of Object.entries(files || {})) { const o = ownerOf(pid, p); if (o && o.kind === 'tasks') lists.push(parse(text).map(cleanEvent).filter(e => e && e.t !== 'chat' && e.by === o.who)); }
    for (const e of union(lists)) {
      if (e.t === 'task.add' && !tasks.has(e.task.id)) tasks.set(e.task.id, { ...e.task, by: e.by, created: e.task.created || e.at, updated: e.at, viaGitHub: true });
      if (e.t === 'task.set') { const t = tasks.get(e.task); if (t && String(e.at) >= String(t.updated || '')) tasks.set(e.task, { ...t, ...e.set, updated: e.at }); }
    }
    return [...tasks.values()];
  }

  // ---------- a small GitHub client (Git data API; docs/GITHUB-MAILBOX-RESEARCH.md) ----------
  // o: { api, token, repo: 'owner/name', fetch, cache? (Map sha -> text) }. The token goes only in the Authorization header.
  function client(o) {
    const api = String(o.api || 'https://api.github.com').replace(/\/+$/, ''), f = o.fetch || fetch, repo = String(o.repo || '');
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw Object.assign(new Error('Type the GitHub place as owner/name.'), { status: 400 });
    const cache = o.cache || new Map(), etags = {};
    const scrub = s => String(s || '').replace(/(gh[pousr]_|github_pat_)[\w]+/g, '***').slice(0, 200);
    async function gh(path, { method = 'GET', body, ok = [], etag } = {}) {
      const r = await f(api + path, { method, headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(o.token ? { Authorization: 'Bearer ' + o.token } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}), ...(etag ? { 'If-None-Match': etag } : {}) }, body: body ? JSON.stringify(body) : undefined });
      if (r.status === 304) return { status: 304, d: null };
      const d = r.status === 204 ? {} : await r.json().catch(() => ({}));
      if (!r.ok && !ok.includes(r.status)) throw Object.assign(new Error(scrub(d && d.message) || `GitHub said ${r.status}`), { status: r.status });
      return { status: r.status, d, etag: r.headers && r.headers.get ? r.headers.get('ETag') : null };
    }
    const R = `/repos/${repo}`;
    // the line's head commit. { sha, changed } — changed is false on a free 304.
    async function head(line = LINE, fresh = false) {
      const r = await gh(`${R}/git/ref/heads/${line}`, { ok: [404, 409], etag: fresh ? null : etags[line] });
      if (r.status === 304) return { sha: etags[line + ':sha'] || null, changed: false };
      if (r.status !== 200) { etags[line] = null; etags[line + ':sha'] = null; return { sha: null, changed: true }; }
      if (r.etag) etags[line] = r.etag; etags[line + ':sha'] = r.d.object.sha;
      return { sha: r.d.object.sha, changed: true };
    }
    async function treeOf(commitSha) {
      const c = (await gh(`${R}/git/commits/${commitSha}`)).d;
      const t = (await gh(`${R}/git/trees/${c.tree.sha}?recursive=1`)).d;
      const files = {}; (t.tree || []).forEach(x => { if (x.type === 'blob') files[x.path] = x.sha; });
      return { tree: c.tree.sha, files };
    }
    const dec = b64 => { const bin = typeof atob === 'function' ? atob(b64.replace(/\s/g, '')) : Buffer.from(b64, 'base64').toString('binary'); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new TextDecoder().decode(u); };
    async function blob(sha) {
      if (cache.has(sha)) return cache.get(sha);
      const d = (await gh(`${R}/git/blobs/${sha}`)).d; const text = d.encoding === 'base64' ? dec(d.content || '') : String(d.content || '');
      cache.set(sha, text); return text;
    }
    // every file under a prefix -> { path: text } (only changed blobs are fetched)
    async function read(prefix, line = LINE, sha = null) {
      sha = sha || (await head(line, true)).sha; if (!sha) return { sha: null, files: {} };
      const t = await treeOf(sha), files = {};
      for (const [p, s] of Object.entries(t.files)) if (!prefix || p.startsWith(prefix)) files[p] = await blob(s);
      return { sha, files };
    }
    // one commit with these files. files: { path: text | { b64 } | null (remove) }. replace: start from an empty tree.
    // Never forced: when the line moved meanwhile, it starts again from the new head (up to 4 times).
    async function commit(files, { line = LINE, message = 'TribeCode', replace = false, update } = {}) {
      for (let i = 0; i < 4; i++) {
        const h = await head(line, true);
        let cur = files;
        if (update) { const now = h.sha ? (await read('', line, h.sha)).files : {}; cur = update(now); if (!cur || !Object.keys(cur).length) return { sha: h.sha, same: true }; }
        const base = h.sha && !replace ? (await gh(`${R}/git/commits/${h.sha}`)).d.tree.sha : null;
        const tree = [];
        for (const [p, v] of Object.entries(cur)) {
          if (v == null) { if (base) tree.push({ path: p, mode: '100644', type: 'blob', sha: null }); continue; }
          if (typeof v === 'object' && v.b64 != null) { const b = (await gh(`${R}/git/blobs`, { method: 'POST', body: { content: v.b64, encoding: 'base64' } })).d; tree.push({ path: p, mode: '100644', type: 'blob', sha: b.sha }); }
          else tree.push({ path: p, mode: '100644', type: 'blob', content: String(v) });
        }
        const t = (await gh(`${R}/git/trees`, { method: 'POST', body: base ? { base_tree: base, tree } : { tree } })).d;
        const c = (await gh(`${R}/git/commits`, { method: 'POST', body: { message, tree: t.sha, parents: h.sha ? [h.sha] : [] } })).d;
        const r = h.sha ? await gh(`${R}/git/refs/heads/${line}`, { method: 'PATCH', body: { sha: c.sha, force: false }, ok: [409, 422] })
          : await gh(`${R}/git/refs`, { method: 'POST', body: { ref: `refs/heads/${line}`, sha: c.sha }, ok: [409, 422] });
        if (r.status === 200 || r.status === 201) { etags[line] = null; return { sha: c.sha }; }
      }
      throw Object.assign(new Error('GitHub kept changing while we wrote. Try again in a moment.'), { status: 409 });
    }
    // GitHub Pages from a line: on (or already on), then its address
    async function pages(line) {
      const on = await gh(`${R}/pages`, { method: 'POST', body: { source: { branch: line, path: '/' } }, ok: [409, 422] });
      if (on.status === 409 || on.status === 422) await gh(`${R}/pages`, { method: 'PUT', body: { source: { branch: line, path: '/' } }, ok: [400, 404, 409, 422] });
      const g = await gh(`${R}/pages`, { ok: [404] });
      const [own, name] = repo.split('/');
      return { url: (g.d && g.d.html_url) || `https://${own.toLowerCase()}.github.io/${name}/`, enabled: g.status === 200 };
    }
    return { head, read, blob, commit, pages, gh };
  }

  return { LINE, TRIBE, STATUSES, paths, ownerOf, okPid, newId, cleanEvent, cleanTask, parse, jsonl, union, chatFrom, tasksFrom, client };
});

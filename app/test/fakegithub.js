// A small local stand-in for the parts of api.github.com the GitHub mailbox uses (tests only; GitHub is never called).
//   GET /user · GET/POST/PATCH git refs (ETag + 304, fast-forward check) · GET/POST git commits, trees, blobs ·
//   POST/PUT/GET pages · CORS for browsers.
// Test helpers: GET /_fake/state -> { refs, files: { line: { path: text } }, writes: [{ login, line }], pages }
//               POST /_fake/inject { line, path, text, login } writes a file as someone (an outsider, for example).
// Tokens look like ghp_<login>_<anything>; the login is the part after ghp_.
// Usage: node app/test/fakegithub.js <port>   or   require('./fakegithub').start(port) -> Promise<server>
'use strict';
const http = require('node:http');
const crypto = require('node:crypto');

function make() {
  const blobs = new Map(), trees = new Map(), commits = new Map(), refs = new Map(), writes = [], pages = new Map();
  const hash = (k, v) => crypto.createHash('sha1').update(k + JSON.stringify(v)).digest('hex');
  const putBlob = buf => { const sha = hash('blob', buf.toString('base64')); blobs.set(sha, buf); return sha; };
  const filesOf = line => { const c = commits.get(refs.get(line)); if (!c) return {}; const t = trees.get(c.tree) || {}; const o = {}; for (const [p, s] of Object.entries(t)) o[p] = blobs.get(s).toString('utf8'); return o; };
  const loginOf = req => { const m = /^Bearer\s+ghp_([A-Za-z0-9-]+)_/.exec(req.headers.authorization || ''); return m ? m[1] : null; };
  function commitFiles(line, files, login) {
    const cur = refs.get(line), base = cur ? { ...trees.get(commits.get(cur).tree) } : {};
    for (const [p, t] of Object.entries(files)) base[p] = putBlob(Buffer.from(t));
    const ts = hash('tree', base); trees.set(ts, base);
    const cs = hash('commit', [ts, cur, Date.now(), Math.random()]); commits.set(cs, { tree: ts, parents: cur ? [cur] : [], message: 'injected' });
    refs.set(line, cs); writes.push({ login, line });
  }
  async function handle(req, res) {
    const url = new URL(req.url, 'http://x'), p = url.pathname, m = req.method;
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, If-None-Match, X-GitHub-Api-Version, Accept', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS', 'Access-Control-Expose-Headers': 'ETag' };
    const send = (st, body, extra = {}) => { res.writeHead(st, { 'Content-Type': 'application/json', ...cors, ...extra }); res.end(body == null ? '' : JSON.stringify(body)); };
    if (m === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    let body = {}; if (m !== 'GET') { const ch = []; for await (const c of req) ch.push(c); try { body = JSON.parse(Buffer.concat(ch).toString() || '{}'); } catch {} }
    if (p === '/_fake/state') { const files = {}; for (const l of refs.keys()) files[l] = filesOf(l); return send(200, { refs: Object.fromEntries(refs), files, writes, pages: Object.fromEntries(pages) }); }
    if (p === '/_fake/inject' && m === 'POST') { commitFiles(body.line || 'tribe-data', { [body.path]: body.text }, body.login || 'outsider'); return send(200, { ok: true }); }
    const login = loginOf(req);
    if (p === '/user') return login ? send(200, { login }) : send(401, { message: 'Bad credentials' });
    const r = /^\/repos\/([\w.-]+)\/([\w.-]+)(\/.*)?$/.exec(p); if (!r) return send(404, { message: 'Not Found' });
    if (!login) return send(401, { message: 'Requires authentication' });
    const repo = `${r[1]}/${r[2]}`, rest = r[3] || '';
    if (!rest && m === 'GET') return send(200, { full_name: repo, private: true, default_branch: 'main' });
    let x;
    if ((x = /^\/git\/ref\/heads\/(.+)$/.exec(rest)) && m === 'GET') {
      const sha = refs.get(x[1]); if (!sha) return send(404, { message: 'Not Found' });
      const etag = `"${sha}"`; if (req.headers['if-none-match'] === etag) { res.writeHead(304, { ...cors, ETag: etag }); return res.end(); }
      return send(200, { ref: 'refs/heads/' + x[1], object: { sha, type: 'commit' } }, { ETag: etag });
    }
    if (rest === '/git/refs' && m === 'POST') {
      const line = String(body.ref || '').replace(/^refs\/heads\//, ''); if (refs.has(line)) return send(422, { message: 'Reference already exists' });
      if (!commits.has(body.sha)) return send(422, { message: 'Object does not exist' });
      refs.set(line, body.sha); writes.push({ login, line }); return send(201, { ref: body.ref, object: { sha: body.sha } });
    }
    if ((x = /^\/git\/refs\/heads\/(.+)$/.exec(rest)) && m === 'PATCH') {
      const cur = refs.get(x[1]), c = commits.get(body.sha); if (!c) return send(422, { message: 'Object does not exist' });
      if (cur && !body.force && !c.parents.includes(cur)) return send(422, { message: 'Update is not a fast forward' });
      refs.set(x[1], body.sha); writes.push({ login, line: x[1] }); return send(200, { object: { sha: body.sha } });
    }
    if ((x = /^\/git\/commits\/(\w+)$/.exec(rest)) && m === 'GET') { const c = commits.get(x[1]); return c ? send(200, { sha: x[1], tree: { sha: c.tree }, parents: c.parents.map(s => ({ sha: s })), message: c.message }) : send(404, { message: 'Not Found' }); }
    if (rest === '/git/commits' && m === 'POST') {
      if (!trees.has(body.tree)) return send(422, { message: 'Tree does not exist' });
      const sha = hash('commit', [body.tree, body.parents, body.message, Date.now(), Math.random()]); commits.set(sha, { tree: body.tree, parents: body.parents || [], message: body.message || '' });
      return send(201, { sha });
    }
    if (rest === '/git/blobs' && m === 'POST') return send(201, { sha: putBlob(Buffer.from(String(body.content || ''), body.encoding === 'base64' ? 'base64' : 'utf8')) });
    if ((x = /^\/git\/blobs\/(\w+)$/.exec(rest)) && m === 'GET') { const b = blobs.get(x[1]); return b ? send(200, { sha: x[1], content: b.toString('base64'), encoding: 'base64', size: b.length }) : send(404, { message: 'Not Found' }); }
    if (rest === '/git/trees' && m === 'POST') {
      const t = body.base_tree ? { ...(trees.get(body.base_tree) || {}) } : {};
      for (const e of body.tree || []) {
        if (e.sha === null) { delete t[e.path]; continue; }
        t[e.path] = e.content != null ? putBlob(Buffer.from(String(e.content))) : e.sha;
      }
      const sha = hash('tree', t); trees.set(sha, t); return send(201, { sha });
    }
    if ((x = /^\/git\/trees\/(\w+)$/.exec(rest)) && m === 'GET') { const t = trees.get(x[1]); return t ? send(200, { sha: x[1], tree: Object.entries(t).map(([path, sha]) => ({ path, mode: '100644', type: 'blob', sha })), truncated: false }) : send(404, { message: 'Not Found' }); }
    if (rest === '/pages') {
      if (m === 'POST') { if (pages.has(repo)) return send(409, { message: 'already enabled' }); pages.set(repo, { source: body.source, by: login }); return send(201, {}); }
      if (m === 'PUT') { pages.set(repo, { source: body.source, by: login }); return send(204, null); }
      if (m === 'GET') { const pg = pages.get(repo); const [o, n] = repo.split('/'); return pg ? send(200, { html_url: `https://${o.toLowerCase()}.github.io/${n}/`, source: pg.source }) : send(404, { message: 'Not Found' }); }
    }
    return send(404, { message: 'Not Found' });
  }
  return { handle, filesOf, writes, refs, pages };
}

function start(port = 0) {
  const f = make();
  const srv = http.createServer((q, s) => f.handle(q, s).catch(e => { s.writeHead(500); s.end(String(e.message)); }));
  return new Promise(res => srv.listen(port, '127.0.0.1', () => { srv.fake = f; res(srv); }));
}
module.exports = { start, make };
if (require.main === module) start(Number(process.argv[2]) || 0).then(s => console.log('fake github on ' + s.address().port));

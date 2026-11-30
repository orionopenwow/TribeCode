// The living repo (p15, docs/LIVING-REPO.md): every save in a project becomes a small, readable version in that
// project's own history, with the person who made it as the author, and a per-project rule for who can change the
// main version.
//
//   Auto-save as versions  A save (the code editor, an AI helper's file save, the website designer and App Creator
//                          writing their files) is one version: "Maya edited index.html · 3 changes", author Maya
//                          <maya@users.noreply.tribecode>; an AI helper is "Scout (Maya's AI)". Saves by the same person
//                          within SQUASH_MS fold into the one version (amended while it has not left this computer), so
//                          the history stays readable. Works with no GitHub (the project's git, or a private history in
//                          .tribe/history for a plain folder); when Backup on GitHub is on, sync.js takes it from there.
//   Who can change main    rule 'everyone' (default) | 'leads' (host, admins and anyone the roles grid gives "Merge into
//                          main") | 'nobody' (every change waits for a lead's OK). AI helpers always wait unless the rule is
//                          'everyone'. A change that waits is written to the person's own line, people/<name>, never the
//                          working files, and shows as one approval card per person (approvals.js: inbox, the dashboard's
//                          Right now card, phone push). The person keeps seeing and editing their own waiting version.
//   Approve                merges people/<name> into main (fast-forward or a merge commit), then backs up when Backup is
//                          on. On a conflict nothing changes: the card says it needs a person, and a lead picks
//                          Keep the main version / Use their version / Keep both.
//   Ask for changes        the card closes with a note to the person; their line stays, and their next save asks again.
//   Discard                the line is put aside under refs/tribe/discarded/ (recoverable), never thrown away.
//
// HTTP (project :id, members who can see it):
//   GET  /api/projects/:id/living                         { rule, shareMine, can: { edit, main, decide }, waiting: [...] }
//   PUT  /api/projects/:id/living                         { rule?, shareMine? }  rule: leads only; shareMine: yourself
//   GET  /api/projects/:id/living/waiting/:who            { files, diff, ... } what changed on that line vs main
//   POST /api/projects/:id/living/waiting/:who/approve    leads
//   POST /api/projects/:id/living/waiting/:who/changes    { note } leads
//   POST /api/projects/:id/living/waiting/:who/discard    leads
//   POST /api/projects/:id/living/waiting/:who/resolve    { use: 'main' | 'theirs' | 'both' } leads, after a conflict
// Test hooks: TRIBE_LIVING_SQUASH_MS.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { run } = require('./gitutil');

const SQUASH_MS = Number(process.env.TRIBE_LIVING_SQUASH_MS) || 45_000;
const RULES = ['everyone', 'leads', 'nobody'];
const fail = (status, msg) => Object.assign(new Error(msg), { status });
// keys never become versions that could leave this computer (the same list as sync.js NEVER_SHIP)
const NEVER = ['**/.env', '**/.env.*', '**/*.pem', '**/*.key', '**/id_rsa*', '**/id_ed25519*', '**/.npmrc', '**/secrets/**'];
const SECRET = /^(\.env(\..*)?|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|.*\.(pem|key|p12|pfx|keystore|jks|kdbx|asc|gpg)|credentials(\..*)?|secrets?(\..*)?|\.npmrc|\.netrc)$/i;

module.exports = function living({ P, W, base, perms, approvals, broadcast, postChat = () => {}, bus = null, getMembers, versions, sync = () => null, log = () => {}, defaultRule = () => 'everyone' }) {   // defaultRule: feat/tribetype (the group's kind, server/groupstyle.js)
  const member = id => getMembers().find(m => m.id === id) || null;
  const file = pid => `.tribe/living/${String(pid).replace(/[^\w-]/g, '_')}.json`;
  const load = pid => { const d = base.readJSON(file(pid), null) || {};
    let def = 'everyone'; try { def = RULES.includes(defaultRule(pid)) ? defaultRule(pid) : 'everyone'; } catch {}
    return { rule: RULES.includes(d.rule) ? d.rule : def, share: d.share || {}, waiting: d.waiting || {} }; };
  const save = (pid, s) => { fs.mkdirSync(base.p('.tribe/living'), { recursive: true }); base.writeJSON(file(pid), s); };
  const tell = pid => { try { broadcast({ type: 'living', project: pid }); broadcast({ type: 'versions', project: pid }); } catch {} };
  const inP = (pid, fn) => (P.inProject ? P.inProject(pid, fn) : fn());

  // ---------- who ----------
  const human = me => !!me && me.role !== 'agent';
  const isLead = (me, pid) => human(me) && !me.guestUntil && (me.role === 'host' || ['host', 'admin'].includes(((P.get(pid) || {}).members || {})[me.id]) || me.role === 'admin' || !!(perms && perms.can && perms.can(me, 'repo.merge', pid)));
  function canMain(me, pid) {
    const r = load(pid).rule;
    if (r === 'everyone') return true;
    if (!me) return true;   // TribeCode's own writes (no person behind them)
    if (r === 'nobody') return false;
    return isLead(me, pid);
  }
  const slug = v => String(v || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'someone';
  const keyOf = me => (me ? (me.role === 'agent' ? `${slug(String(me.name || '').split(' · ')[0])}-${slug((member(me.owner) || {}).name || 'ai')}-ai` : slug(me.name || me.id)) : 'tribecode');
  function who(me) {
    if (!me) return { name: 'TribeCode', email: 'bot@users.noreply.tribecode', id: '', short: 'TribeCode' };
    if (me.role === 'agent') {
      const o = me.owner ? member(me.owner) : null;
      const nm = String(me.name || 'AI helper').split(' · ')[0];   // "Claude · Maya" -> "Claude (Maya's AI)"
      return { name: `${nm}${o ? ` (${o.name}’s AI)` : ' (AI)'}`, email: `${slug(nm)}-${slug(o ? o.name : 'ai')}-ai@users.noreply.tribecode`, id: me.id, short: o ? `${nm} (${o.name}’s AI)` : nm };
    }
    const m = member(me.id) || me;
    return { name: m.name || m.id, email: W.emailOf ? W.emailOf(m) : `${slug(m.name)}@users.noreply.tribecode`, id: m.id, short: m.name || m.id };
  }
  const clean = s => String(s || '').replace(/[<>\n\r]/g, '').slice(0, 80);
  const ident = w => ['-c', `user.name=${clean(w.name)}`, '-c', `user.email=${clean(w.email)}`];
  const authorEnv = w => ({ GIT_AUTHOR_NAME: clean(w.name), GIT_AUTHOR_EMAIL: clean(w.email), GIT_COMMITTER_NAME: clean(w.name), GIT_COMMITTER_EMAIL: clean(w.email) });

  // ---------- git ----------
  function where(pid) { return versions.where(pid, { plain: true }); }
  // other parts of TribeCode read the same repo (status, the live repo); a brief index.lock of theirs is waited out
  async function git(w, args, { env = {}, input } = {}) {
    for (let i = 0; ; i++) {
      const r = await run('git', [...w.pre, ...args], { cwd: w.dir, timeout: 60_000, env: { GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', ...env }, input });
      if (!r.code || i >= 30 || !/index\.lock.*exists|Unable to create .*\.lock/i.test(r.err)) return r;
      await new Promise(res => setTimeout(res, 100));
    }
  }
  async function must(w, args, o) { const r = await git(w, args, o); if (r.code) throw fail(422, (r.err || r.out || 'git failed').split('\n')[0]); return r.out; }
  const raw = (w, args) => new Promise(res => execFile('git', [...w.pre, ...args], { cwd: w.dir, encoding: 'buffer', maxBuffer: 8 << 20, windowsHide: true }, (e, out) => res(e ? null : out)));
  const gitDir = async w => (w.gd ? w.gd : path.resolve(w.dir, await must(w, ['rev-parse', '--git-dir'])));
  const relOk = rel => { const r = String(rel || '').replace(/\\/g, '/').replace(/^\.\/+/, ''); if (!r || r.includes('\0') || r.startsWith('/') || r.split('/').some(x => x === '..' || x === '.git' || x === '.tribe')) throw fail(400, 'bad path'); return r; };
  const exclude = ['--', '.', ':(exclude).tribe', ':(exclude).tribe/**', ...NEVER.map(x => `:(exclude,glob)${x}`)];
  const chains = new Map();
  const serial = (pid, fn) => { const p = (chains.get(pid) || Promise.resolve()).then(fn, fn); chains.set(pid, p.catch(() => {})); return p; };
  const mainRef = async w => { const r = await git(w, ['symbolic-ref', '--quiet', '--short', 'HEAD']); return r.code ? 'main' : r.out; };
  async function headInfo(w, ref) {
    const r = await git(w, ['log', '-1', '--format=%H%x1f%ct%x1f%P%x1f%(trailers:key=Tribe-By,valueonly,separator=%x2c)%x1f%(trailers:key=Tribe-Changes,valueonly)%x1f%(trailers:key=Tribe-What,valueonly,separator=%x1d)', ref, '--']);
    if (r.code || !r.out) return null;
    const [sha, ct, parents, by, n, what] = r.out.split('\x1f');
    return { sha, at: Number(ct) * 1000, parents: parents ? parents.split(' ') : [], by: (by || '').trim(), n: Number(n) || 0, what: (what || '').split('\x1d').map(x => x.trim()).filter(Boolean) };
  }
  // a version may still be folded into while it has not left this computer (no remote branch has it, no name on it)
  async function foldable(w, h, key) {
    if (!h || h.by !== key || !h.n || h.parents.length > 1 || Date.now() - h.at > SQUASH_MS) return false;   // a version with the person's own words is never folded
    const r = await git(w, ['for-each-ref', '--contains', h.sha, '--format=%(refname)', 'refs/remotes', 'refs/tags']);
    return !r.out.trim();
  }
  const labelOf = what => (what.length <= 1 ? what[0] || 'the project' : what.length === 2 ? `${what[0]} and ${what[1]}` : `${what[0]} and ${what.length - 1} more`);
  const msgOf = (w, what, n) => `${w.short} edited ${labelOf(what)} · ${n} change${n === 1 ? '' : 's'}\n\nTribe-By: ${w.key}\nTribe-Changes: ${n}\n${what.slice(0, 20).map(x => `Tribe-What: ${x}`).join('\n')}\n`;

  // ---------- 1. a save becomes a version on main ----------
  // saved(pid, me, files, { label }) after the file is written. files: paths relative to the project folder ([] = all).
  function saved(pid, me, files, o = {}) { return serial(pid, () => savedNow(pid, me, files, o)); }
  async function savedNow(pid, me, files, o = {}) {
    {
      const w = where(pid); if (!w) return { committed: false };
      await versions.ensure(w);
      const rels = (files || []).map(f => { try { return relOk(f); } catch { return null; } }).filter(Boolean);
      const spec = rels.length ? ['--', ...rels.filter(r => !SECRET.test(r.split('/').pop()))] : exclude;
      if (spec.length < 2) return { committed: false };
      await git(w, ['add', '-A', ...spec]);
      const staged = (await git(w, ['diff', '--cached', '--name-only'])).out.split('\n').filter(Boolean);
      const bad = staged.filter(f => /^\.tribe(\/|$)/.test(f) || SECRET.test(f.split('/').pop())); if (bad.length) await git(w, ['rm', '-r', '--cached', '--quiet', '--', ...bad]);
      if ((await git(w, ['diff', '--cached', '--quiet'])).code === 0) return { committed: false };
      const wh = { ...who(me), key: keyOf(me) };
      const label = String(o.label || '').trim() || (staged.length === 1 ? path.basename(staged[0]) : '');
      const h = await headInfo(w, 'HEAD');
      const own = String(o.message || '').replace(/\s+/g, ' ').trim().slice(0, 200);
      const fold = !own && await foldable(w, h, wh.key);
      const what = [...new Set([...(fold ? h.what : []), ...(label ? [label] : staged.filter(f => !bad.includes(f)).map(f => path.basename(f)))])].slice(0, 20);
      const n = (fold ? h.n : 0) + 1;
      const msg = own ? `${own}\n\nTribe-By: ${wh.key}\n` : msgOf(wh, what, n);
      await must(w, [...ident(wh), 'commit', '-q', ...(fold ? ['--amend'] : []), '-m', msg], { env: authorEnv(wh) });
      const sha = await must(w, ['rev-parse', 'HEAD']);
      tell(pid);
      try { const s = sync(); if (s && s.onSave) s.onSave(pid); } catch {}
      return { committed: true, sha, folded: fold, message: msg.split('\n')[0], files: staged.length - bad.length };
    }
  }

  // ---------- 2. a change that waits: written to people/<name>, never the working files ----------
  const branchOf = me => `people/${keyOf(me)}`;
  async function tipOf(w, br) { const r = await git(w, ['rev-parse', '--verify', '--quiet', `refs/heads/${br}^{commit}`]); return r.code ? null : r.out; }
  // write(pid, me, rel, text|null, label): text null removes the file on that line
  function write(pid, me, rel, text, o = {}) {
    return serial(pid, async () => {
      const w = where(pid); if (!w) throw fail(400, 'This project has no folder or code yet.');
      await versions.ensure(w);
      rel = relOk(rel); if (SECRET.test(rel.split('/').pop())) throw fail(403, 'that file can’t be changed here');
      const br = branchOf(me), wh = { ...who(me), key: keyOf(me) };
      let head = (await git(w, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'])).out || null;
      if (!head) { await must(w, [...ident(wh), 'commit', '-q', '--allow-empty', '-m', 'Start the history'], { env: authorEnv(wh) }); head = await must(w, ['rev-parse', 'HEAD']); }
      const tip = (await tipOf(w, br)) || head;
      const idx = path.join(await gitDir(w), `tribe-living-${process.pid}.index`);
      const env = { GIT_INDEX_FILE: idx };
      try {
        await must(w, ['read-tree', tip], { env });
        if (text == null) await git(w, ['update-index', '--force-remove', '--', rel], { env });
        else { const blob = await must(w, ['hash-object', '-w', '--stdin'], { input: String(text) }); await must(w, ['update-index', '--add', '--cacheinfo', `100644,${blob},${rel}`], { env }); }
        const tree = await must(w, ['write-tree'], { env });
        const h = await headInfo(w, tip);
        if (h && tree === (await must(w, ['rev-parse', `${tip}^{tree}`]))) return { waiting: true, branch: br, same: true };
        const fold = tip !== head && await foldable(w, h, wh.key);
        const what = [...new Set([...(fold ? h.what : []), o.label || path.basename(rel)])].slice(0, 20), n = (fold ? h.n : 0) + 1;
        const parent = fold ? h.parents[0] : tip;
        const c = await must(w, ['commit-tree', tree, '-p', parent, '-m', msgOf(wh, what, n)], { env: authorEnv(wh) });
        await must(w, ['update-ref', `refs/heads/${br}`, c]);
      } finally { try { fs.unlinkSync(idx); } catch {} }
      await ask(pid, me, w, br);
      shareLine(pid, me, br).catch(() => {});
      tell(pid);
      return { waiting: true, branch: br };
    });
  }
  // the person's own waiting version of one file (null when their line doesn't change it)
  async function peek(pid, me, rel) {
    const w = where(pid); if (!w || !me) return null;
    const br = branchOf(me), tip = await tipOf(w, br); if (!tip) return null;
    const s = load(pid); if (!s.waiting[keyOf(me)]) return null;
    try { rel = relOk(rel); } catch { return null; }
    const base0 = (await git(w, ['merge-base', 'HEAD', tip])).out; if (!base0) return null;
    const ch = await git(w, ['diff', '--quiet', base0, tip, '--', rel]); if (!ch.code) return null;
    const buf = await raw(w, ['show', `${tip}:${rel}`]); return buf == null ? { removed: true } : { text: buf.toString('utf8') };
  }
  async function summary(w, br) {
    const tip = await tipOf(w, br); if (!tip) return null;
    const mb = (await git(w, ['merge-base', 'HEAD', tip])).out;
    const ns = await git(w, ['diff', '--numstat', mb || '4b825dc642cb6eb9a060e54bf8d69288fbee4904', tip, ...exclude]);
    const files = ns.out.split('\n').filter(Boolean).map(l => { const [a, d, ...p] = l.split('\t'); return { path: p.join('\t'), add: Number(a) || 0, del: Number(d) || 0 }; });
    const n = Number((await git(w, ['rev-list', '--count', mb ? `${mb}..${tip}` : tip])).out) || 0;
    return { tip, base: mb, files, versions: n, add: files.reduce((s, f) => s + f.add, 0), del: files.reduce((s, f) => s + f.del, 0) };
  }
  const plainList = files => { const names = files.map(f => path.basename(f.path)); return names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`; };
  async function ask(pid, me, w, br) {
    const s = load(pid), k = keyOf(me), rec = s.waiting[k] || {};
    const sum = await summary(w, br); if (!sum || !sum.files.length) return;
    const wh = who(me);
    const details = `${wh.name} changed ${sum.files.length} file${sum.files.length === 1 ? '' : 's'}: ${plainList(sum.files)} · +${sum.add} −${sum.del}`;
    const leads = getMembers().filter(m => isLead(m, pid) && (!me || m.id !== me.id) && (!P.canSee || P.canSee(m, pid))).map(m => m.id);
    let ap = rec.approval ? approvals.get(rec.approval) : null;
    if (ap && ap.status === 'pending') { if (approvals.update) approvals.update(ap.id, { details }); }
    else {
      ap = inP(pid, () => approvals.create({ kind: 'living-merge', risk: 'medium', title: `OK to add these changes to ${(P.get(pid) || {}).name || 'the project'}?`, details, ...(leads.length ? { to: leads } : {}) }, me || { id: 'tribecode', name: 'TribeCode', role: 'system' }));
    }
    s.waiting[k] = { key: k, branch: br, by: me ? me.id : '', byName: wh.name, agent: !!(me && me.role === 'agent'), approval: ap && ap.id, at: rec.at || new Date().toISOString(), last: new Date().toISOString(), status: 'waiting', files: sum.files.length, add: sum.add, del: sum.del, note: '', conflict: null };
    save(pid, s);
  }
  // waiting lines go to GitHub too when the person allows it and Backup is on (never forced)
  async function shareLine(pid, me, br) {
    const s = load(pid); if (!me || !s.share[me.role === 'agent' ? me.owner : me.id]) return;
    const sy = sync(); if (!sy || !sy.pushRef) return;
    await sy.pushRef(pid, br, me);
  }

  // ---------- decisions ----------
  const recByApproval = (pid, aid) => Object.values(load(pid).waiting).find(r => r.approval === aid) || null;
  async function mergeLine(pid, k, me) {
    const w = where(pid); if (!w) throw fail(400, 'no history');
    const s = load(pid), rec = s.waiting[k]; if (!rec) throw fail(404, 'Nothing is waiting from them.');
    const tip = await tipOf(w, rec.branch); if (!tip) { delete s.waiting[k]; save(pid, s); tell(pid); return { merged: false, note: 'Nothing left to add.' }; }
    // anything not yet a version is saved first, so adding their changes never touches loose files
    await savedNow(pid, null, []);
    const dw = who(me);
    const r = await git(w, [...ident(dw), 'merge', '--no-edit', '-m', `Added ${rec.byName}’s changes (OK from ${dw.short})`, tip], { env: authorEnv(dw) });
    if (r.code) {
      const files = (await git(w, ['diff', '--name-only', '--diff-filter=U'])).out.split('\n').filter(Boolean);
      if (!files.length) log(`living merge ${pid}: ${(r.err || r.out).split('\n').slice(0, 3).join(' ')}`);
      await git(w, ['merge', '--abort']);
      const ss = load(pid); if (ss.waiting[k]) { ss.waiting[k].status = 'conflict'; ss.waiting[k].conflict = { files: files.slice(0, 40), at: new Date().toISOString() }; save(pid, ss); }
      try { inP(pid, () => postChat('general', 'tribecode', `${rec.byName}’s changes and the main version changed the same lines (${files.slice(0, 3).join(', ') || 'some files'}). Nothing was changed: it needs a person to pick in History.`)); } catch {}
      tell(pid);
      return { merged: false, conflict: { files } };
    }
    await done(pid, w, k, me);
    return { merged: true, sha: await must(w, ['rev-parse', 'HEAD']) };
  }
  async function done(pid, w, k, me) {
    const ss = load(pid), rec = ss.waiting[k];
    if (rec) await git(w, ['update-ref', '-d', `refs/heads/${rec.branch}`]);
    delete ss.waiting[k]; save(pid, ss); tell(pid);
    if (rec && perms && perms.audit) try { perms.audit(me, 'version-approved', null, { project: pid, projectName: (P.get(pid) || {}).name, author: rec.byName || undefined }); } catch {}   // p16: the activity log
    // Backup on GitHub on: the main version goes there as soon as this step is done (sync.js runs in the same queue)
    const sy = sync();
    try { const st = sy && sy.load(pid).settings; if (st && st.repo && st.mode === 'auto' && !st.paused) setTimeout(() => sy.ship(pid, me, { why: 'approved' }).catch(e => log(`living backup ${pid}: ${e.message}`)), 0); } catch {}
  }
  async function resolveConflict(pid, k, use, me) {
    if (!['main', 'theirs', 'both'].includes(use)) throw fail(400, 'use: main, theirs or both');
    const w = where(pid), s = load(pid), rec = s.waiting[k]; if (!rec) throw fail(404, 'Nothing is waiting from them.');
    const tip = await tipOf(w, rec.branch); const dw = who(me);
    await savedNow(pid, null, []);
    const r = await git(w, [...ident(dw), 'merge', '--no-edit', ...(use === 'main' ? ['-X', 'ours'] : use === 'theirs' ? ['-X', 'theirs'] : []), '-m', `Added ${rec.byName}’s changes (${use === 'main' ? 'kept the main version where both changed' : use === 'theirs' ? 'used their version where both changed' : 'kept both where both changed'}, OK from ${dw.short})`, tip], { env: authorEnv(dw) });
    if (r.code) {
      if (use !== 'both') { await git(w, ['merge', '--abort']); throw fail(409, 'That still needs a person: open the files and pick by hand.'); }
      const files = (await git(w, ['diff', '--name-only', '--diff-filter=U'])).out.split('\n').filter(Boolean);
      for (const f of files) {   // keep both: each side's lines, main's first, no markers
        const full = path.join(w.dir, ...f.split('/'));
        try { const t = fs.readFileSync(full, 'utf8').replace(/^<{7}[^\n]*\n([\s\S]*?)^={7}\n([\s\S]*?)^>{7}[^\n]*\n/gm, (_, a, b) => a + b); fs.writeFileSync(full, t); await must(w, ['add', '--', f]); }
        catch { await git(w, ['merge', '--abort']); throw fail(409, `${f} needs a person: it isn’t plain text.`); }
      }
      await must(w, [...ident(dw), 'commit', '-q', '--no-edit'], { env: authorEnv(dw) });
    }
    if (rec.approval) { const a = approvals.get(rec.approval); if (a && a.status === 'pending') { s.waiting[k].deciding = true; save(pid, s); try { approvals.decide(rec.approval, 'approve', me, 'Picked how to combine'); } catch {} } }
    await done(pid, w, k, me);
    return { merged: true };
  }
  async function decideLine(pid, k, act, me, note) {
    const s = load(pid), rec = s.waiting[k]; if (!rec) throw fail(404, 'Nothing is waiting from them.');
    const a = rec.approval ? approvals.get(rec.approval) : null;
    if (act === 'approve') {
      const r = await mergeLine(pid, k, me);
      if (a && a.status === 'pending' && !r.conflict) { mark(pid, k); try { approvals.decide(a.id, 'approve', me, note || ''); } catch {} }
      return r;
    }
    if (act === 'changes') {
      mark(pid, k);
      if (a && a.status === 'pending') { try { approvals.decide(a.id, 'deny', me, `Asked for changes${note ? ': ' + note : ''}`); } catch {} }
      const ss = load(pid); if (ss.waiting[k]) { ss.waiting[k].status = 'changes'; ss.waiting[k].note = String(note || '').slice(0, 500); ss.waiting[k].deciding = false; save(pid, ss); }
      if (bus && rec.by && rec.by !== me.id) { const to = (member(rec.by) || {}).role === 'agent' ? member(rec.by).owner : rec.by; if (to) bus.notify({ type: 'approval-result', priority: 'high', to: [to], from: me.id, title: `${me.name} asked for changes`, body: note || 'Look at your waiting changes in History.', view: 'inbox', ref: a ? a.id : '' }); }
      tell(pid); return { changes: true };
    }
    if (act === 'discard') {
      const w = where(pid); mark(pid, k);
      if (a && a.status === 'pending') { try { approvals.decide(a.id, 'deny', me, 'Discarded'); } catch {} }
      const tip = await tipOf(w, rec.branch);
      if (tip) { await git(w, ['update-ref', `refs/tribe/discarded/${rec.key}-${Date.now().toString(36)}`, tip]); await git(w, ['update-ref', '-d', `refs/heads/${rec.branch}`]); }
      const ss = load(pid); delete ss.waiting[k]; save(pid, ss); tell(pid);
      return { discarded: true };
    }
    throw fail(400, 'approve, changes or discard');
  }
  function mark(pid, k) { const s = load(pid); if (s.waiting[k]) { s.waiting[k].deciding = true; save(pid, s); } }
  // the same card decided from the inbox, a phone or the dashboard: Approve adds the changes; Deny is "Ask for changes"
  function onDecided(a) {
    if (!a || a.kind !== 'living-merge') return;
    for (const p of P.all()) {
      const rec = recByApproval(p.id, a.id); if (!rec) continue;
      if (rec.deciding) { const s = load(p.id); if (s.waiting[rec.key]) { s.waiting[rec.key].deciding = false; save(p.id, s); } return; }
      const me = member(a.decidedBy) || { id: a.decidedBy, name: 'A lead', role: 'host' };
      if (a.status === 'approved') serial(p.id, () => mergeLine(p.id, rec.key, me)).catch(e => log(`living ${p.id}: ${e.message}`));
      else if (a.status === 'denied') { const s = load(p.id); if (s.waiting[rec.key]) { s.waiting[rec.key].status = 'changes'; s.waiting[rec.key].note = a.note || ''; save(p.id, s); tell(p.id); } }
      return;
    }
  }

  // ---------- reading ----------
  async function state(pid, me) {
    const s = load(pid), w = where(pid);
    const waiting = [];
    for (const r of Object.values(s.waiting)) {
      const sum = w ? await summary(w, r.branch).catch(() => null) : null;
      if (!sum) continue;
      waiting.push({ key: r.key, by: r.by, byName: r.byName, agent: r.agent, at: r.at, last: r.last, status: r.status, note: r.note, conflict: r.conflict, approval: r.approval, files: sum.files.length, add: sum.add, del: sum.del, mine: !!(me && (r.by === me.id || (member(r.by) || {}).owner === me.id)) });
    }
    return { rule: s.rule, shareMine: !!(me && s.share[me.id]), history: !!w, can: { edit: isLead(me, pid), main: canMain(me, pid), decide: isLead(me, pid) }, waiting };
  }
  async function lineView(pid, k, rel) {
    const w = where(pid), s = load(pid), rec = s.waiting[k]; if (!w || !rec) throw fail(404, 'Nothing is waiting from them.');
    const sum = await summary(w, rec.branch); if (!sum) throw fail(404, 'Nothing is waiting from them.');
    const r = await git(w, ['diff', sum.base || '4b825dc642cb6eb9a060e54bf8d69288fbee4904', sum.tip, '--', ...(rel ? [relOk(rel)] : ['.', ':(exclude).tribe'])]);
    const log0 = (await git(w, ['log', '--format=%H%x1f%an%x1f%aI%x1f%s', sum.base ? `${sum.base}..${sum.tip}` : sum.tip])).out.split('\n').filter(Boolean).map(l => { const [sha, author, at, message] = l.split('\x1f'); return { sha, author, at, message }; });
    return { key: k, byName: rec.byName, status: rec.status, note: rec.note, conflict: rec.conflict, files: sum.files, add: sum.add, del: sum.del, versions: log0, diff: r.out.length > 300_000 ? r.out.slice(0, 300_000) + '\n… (cut: too long to show)' : r.out };
  }

  async function route(req, res, { m, b, c, parts, me, readBody, send, fail: f }) {
    if (c !== 'living') return null;
    if (!me) return f(res, 401, 'not a member of this tribe');
    const p = P.get(b); if (!p || !P.canSee(me, b)) return f(res, 404, 'project not found');
    const sub = parts[3], k = parts[4], act = parts[5];
    try {
      if (!sub && m === 'GET') return send(res, 200, await state(b, me));
      if (!sub && (m === 'PUT' || m === 'PATCH')) {
        const body = await readBody(req), s = load(b);
        if (body.rule !== undefined) { if (!isLead(me, b)) return f(res, 403, 'Only the owner or a lead changes who can change the main version.'); if (!RULES.includes(body.rule)) return f(res, 400, 'rule: everyone, leads or nobody'); s.rule = body.rule; }
        if (body.shareMine !== undefined && human(me)) s.share[me.id] = !!body.shareMine;
        save(b, s); tell(b);
        return send(res, 200, await state(b, me));
      }
      if (sub === 'waiting' && k && !act && m === 'GET') return send(res, 200, await lineView(b, k, (new URL(req.url, 'http://x')).searchParams.get('path')));
      if (sub === 'waiting' && k && m === 'POST') {
        if (!isLead(me, b)) return f(res, 403, 'A lead decides this.');
        const body = await readBody(req).catch(() => ({}));
        if (act === 'resolve') return send(res, 200, await serial(b, () => resolveConflict(b, k, body.use, me)));
        return send(res, 200, await serial(b, () => decideLine(b, k, act, me, body.note)));
      }
      return f(res, 404, 'not found');
    } catch (e) { return f(res, e.status || 500, e.message); }
  }

  return { route, saved, savedNow, write, peek, serial, canMain, isLead, state, onDecided, load, keyOf };
};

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

module.exports = function living({ P, W, base, perms, approvals, broadcast, postChat = () => {}, bus = null, getMembers, versions, sync = () => null, requests = () => null, log = () => {}, defaultRule = () => 'everyone', decision = () => null }) {
  // feat/requests: the GitHub mirror (server/requests.js) hears about each request and each decision; never blocks one
  const hook = (fn, ...a) => { try { const r = requests(); if (r && r[fn]) Promise.resolve(r[fn](...a)).catch(e => log(`requests ${fn}: ${e.message}`)); } catch (e) { log(`requests ${fn}: ${e.message}`); } };
  const member = id => getMembers().find(m => m.id === id) || null;
  const file = pid => `.tribe/living/${String(pid).replace(/[^\w-]/g, '_')}.json`;
  const load = pid => { const d = base.readJSON(file(pid), null) || {};
    let def = 'everyone'; try { def = RULES.includes(defaultRule(pid)) ? defaultRule(pid) : 'everyone'; } catch {}
    return { rule: RULES.includes(d.rule) ? d.rule : def, own: RULES.includes(d.rule), share: d.share || {}, waiting: d.waiting || {} }; };
  const save = (pid, s) => { fs.mkdirSync(base.p('.tribe/living'), { recursive: true }); const { own, ...out } = s; if (!own && !s.ruleSet) delete out.rule; delete out.ruleSet; base.writeJSON(file(pid), out); };   // feat/permstyles: the group's default rule is never written down as the project's own
  const tell = pid => { try { broadcast({ type: 'living', project: pid }); broadcast({ type: 'versions', project: pid }); } catch {} };
  const inP = (pid, fn) => (P.inProject ? P.inProject(pid, fn) : fn());

  // ---------- who ----------
  const human = me => !!me && me.role !== 'agent';
  const isLead = (me, pid) => human(me) && !me.guestUntil && (me.role === 'host' || ['host', 'admin'].includes(((P.get(pid) || {}).members || {})[me.id]) || me.role === 'admin' || !!(perms && perms.can && perms.can(me, 'repo.merge', pid)));
  // feat/permstyles: the group's ladder (server/groupstyle.js decision): who adds directly, who decides, and how many
  const lad = pid => { try { return decision(pid) || null; } catch { return null; } };
  function decider(me, pid) {
    const d = human(me) && !me.guestUntil ? lad(pid) : null;
    if (!d || !d.approvers.length) return isLead(me, pid);
    return d.approvers.includes(me.id);
  }
  function canMain(me, pid) {
    const s0 = load(pid), r = s0.rule, d = !s0.own && me ? lad(pid) : null;
    if (d) return d.step === 'everyone' ? (me.role !== 'agent' || d.adds(me)) : d.adds(me);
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
      // feat/requests: a person's saves stay "not sent" until they press Ask to add; a request already sent grows
      // with each save (the same card). AI helpers have no button, so their changes ask straight away.
      const r0 = load(pid).waiting[keyOf(me)], ap0 = r0 && r0.approval ? approvals.get(r0.approval) : null;
      if ((me && me.role === 'agent') || (r0 && r0.status === 'waiting' && ap0 && ap0.status === 'pending')) await ask(pid, me, w, br);
      else await draft(pid, me, w, br);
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
  // feat/requests: "Maya asks to add 3 changes to Game", one card per person (approvals.js), with what the card shows
  const titleOf = (wh, n, pid) => `${wh.short} asks to add ${n} change${n === 1 ? '' : 's'} to ${(P.get(pid) || {}).name || 'the project'}`;
  const oneLine = v => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  async function ask(pid, me, w, br, o = {}) {
    const s = load(pid), k = keyOf(me), rec = s.waiting[k] || {};
    const sum = await summary(w, br); if (!sum || !sum.files.length) return null;
    const wh = who(me), n = sum.files.length, message = o.message !== undefined ? oneLine(o.message) : rec.message || '';
    const details = `${message ? message + ' · ' : ''}${wh.name} changed ${n} file${n === 1 ? '' : 's'}: ${plainList(sum.files)} · +${sum.add} −${sum.del}`;
    const req = { key: k, files: sum.files.map(f => f.path), n, add: sum.add, del: sum.del, message, ...(rec.pr ? { pr: rec.pr } : {}), ...(rec.gh ? { gh: rec.gh } : {}) };
    const d = lad(pid), owner = me && me.role === 'agent' ? me.owner : null;
    const leads = getMembers().filter(m => decider(m, pid) && (!me || m.id !== me.id) && (!P.canSee || P.canSee(m, pid))).map(m => m.id);
    // an approver's own change needs the others; in a team vote the asker's own vote counts as yes
    const count = d && d.count ? (d.count.kind === 'vote' ? { ids: d.count.ids.filter(x => x !== owner), need: d.count.need, kind: 'vote', selfYes: true } : { ids: d.count.ids.filter(x => x !== (me && me.id) && x !== owner), need: d.count.need, kind: d.count.kind }) : null;
    let ap = rec.approval ? approvals.get(rec.approval) : null;
    const fresh = !(ap && ap.status === 'pending');
    if (!fresh) { if (approvals.update) ap = approvals.update(ap.id, { details, title: titleOf(wh, n, pid), req }) || ap; }
    else {
      ap = inP(pid, () => approvals.create({ kind: 'living-merge', risk: 'medium', title: titleOf(wh, n, pid), details, req, ...(count && count.ids.length ? { to: count.ids, change: { council: count } } : leads.length ? { to: leads } : {}) }, me || { id: 'tribecode', name: 'TribeCode', role: 'system' }));
    }
    s.waiting[k] = { ...rec, key: k, branch: br, by: me ? me.id : '', byName: wh.name, agent: !!(me && me.role === 'agent'), approval: ap && ap.id, at: rec.at || new Date().toISOString(), last: new Date().toISOString(), status: 'waiting', files: n, add: sum.add, del: sum.del, note: '', conflict: null, message };
    save(pid, s);
    hook('asked', pid, k, me, { fresh: fresh || o.message !== undefined });
    return ap;
  }
  // saves that are not sent yet: the person's own line, nobody else sees a request
  async function draft(pid, me, w, br) {
    const s = load(pid), k = keyOf(me), rec = s.waiting[k] || {};
    const sum = await summary(w, br); if (!sum) return;
    s.waiting[k] = { ...rec, key: k, branch: br, by: me.id, byName: who(me).name, agent: false, approval: rec.approval || null, at: rec.at || new Date().toISOString(), last: new Date().toISOString(), status: 'draft', files: sum.files.length, add: sum.add, del: sum.del, conflict: null };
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
  async function mergeLine(pid, k, me, own) {
    const w = where(pid); if (!w) throw fail(400, 'no history');
    const s = load(pid), rec = s.waiting[k]; if (!rec) throw fail(404, 'Nothing is waiting from them.');
    const tip = await tipOf(w, rec.branch); if (!tip) { delete s.waiting[k]; save(pid, s); tell(pid); return { merged: false, note: 'Nothing left to add.' }; }
    // anything not yet a version is saved first, so adding their changes never touches loose files
    await savedNow(pid, null, []);
    const dw = who(me);
    const r = await git(w, [...ident(dw), 'merge', '--no-edit', '-m', own ? `${own}\n\nTribe-By: ${keyOf(me)}\n` : `Added ${rec.byName}’s changes (OK from ${dw.short})`, tip], { env: authorEnv(dw) });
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
    if (rec) hook('decided', pid, rec, 'added', me);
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
    if (rec.status === 'draft') throw fail(409, `${rec.byName} hasn’t asked to add these yet.`);
    const a = rec.approval ? approvals.get(rec.approval) : null;
    // feat/permstyles: an approval group or a team vote: this answer is counted; the change goes in when enough said yes
    const counted = a && a.status === 'pending' && a.change && a.change.council;
    if (counted && act === 'approve') {
      mark(pid, k);
      const out = approvals.decide(a.id, 'approve', me, note || '');
      if (out.status === 'approved') return await mergeLine(pid, k, me);
      const ss = load(pid); if (ss.waiting[k]) { ss.waiting[k].deciding = false; save(pid, ss); } tell(pid);
      return { counted: true, tally: out.tally || null, progress: out.progress || '' };
    }
    if (counted && approvals.close) { mark(pid, k); approvals.close(a.id, act === 'discard' ? 'Discarded' : (note || 'Asked for changes')); }
    if (act === 'approve') {
      const r = await mergeLine(pid, k, me);
      if (a && a.status === 'pending' && !r.conflict) { mark(pid, k); try { approvals.decide(a.id, 'approve', me, note || ''); } catch {} }
      return r;
    }
    if (act === 'changes') {
      mark(pid, k);
      const told = !!(a && a.status === 'pending' && (member(rec.by) || {}).role !== 'agent');   // approvals.js tells a person; an AI helper's owner hears from here
      if (a && a.status === 'pending') { try { approvals.decide(a.id, 'deny', me, note || 'Asked for changes'); } catch {} }
      const ss = load(pid); if (ss.waiting[k]) { ss.waiting[k].status = 'changes'; ss.waiting[k].note = String(note || '').slice(0, 500); ss.waiting[k].deciding = false; save(pid, ss); }
      hook('decided', pid, rec, 'changes', me, note);
      if (bus && !told && rec.by && rec.by !== me.id) { const to = (member(rec.by) || {}).role === 'agent' ? member(rec.by).owner : rec.by; if (to) bus.notify({ type: 'approval-result', priority: 'high', to: [to], from: me.id, title: `${me.name} asked for changes`, body: note || 'Look at your waiting changes in History.', view: 'inbox', ref: a ? a.id : '' }); }
      tell(pid); return { changes: true };
    }
    if (act === 'discard') {
      const w = where(pid); mark(pid, k);
      if (a && a.status === 'pending') { try { approvals.decide(a.id, 'deny', me, 'Discarded'); } catch {} }
      const tip = await tipOf(w, rec.branch);
      if (tip) { await git(w, ['update-ref', `refs/tribe/discarded/${rec.key}-${Date.now().toString(36)}`, tip]); await git(w, ['update-ref', '-d', `refs/heads/${rec.branch}`]); }
      const ss = load(pid); delete ss.waiting[k]; save(pid, ss); tell(pid);
      hook('decided', pid, rec, 'discard', me);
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
      else if (a.status === 'denied') { const s = load(p.id); if (s.waiting[rec.key]) { s.waiting[rec.key].status = 'changes'; s.waiting[rec.key].note = a.note || ''; save(p.id, s); tell(p.id); hook('decided', p.id, rec, 'changes', me, a.note || ''); } }
      return;
    }
  }

  // ---------- reading ----------
  async function state(pid, me) {
    const s = load(pid), w = where(pid);
    const waiting = [];
    for (const r of Object.values(s.waiting)) {
      const mine = !!(me && (r.by === me.id || (member(r.by) || {}).owner === me.id));
      if (r.status === 'draft' && !mine) continue;   // feat/requests: not sent yet: nobody else sees it
      const sum = w ? await summary(w, r.branch).catch(() => null) : null;
      if (!sum || !sum.files.length) continue;
      const ap = r.approval ? approvals.get(r.approval) : null;
      waiting.push({ key: r.key, by: r.by, byName: r.byName, agent: r.agent, at: r.at, last: r.last, status: r.status, note: r.note, conflict: r.conflict, approval: r.approval, files: sum.files.length, add: sum.add, del: sum.del, mine,
        names: sum.files.slice(0, 12).map(f => f.path), message: r.message || '', pr: r.pr || null, gh: r.gh || '', waitingOn: ap && ap.status === 'pending' ? ap.toNames || [] : [],
        progress: ap && ap.status === 'pending' ? ap.progress || '' : '', answered: !!(me && ap && ap.answers && ap.answers[me.id]), counted: !!(ap && ap.change && ap.change.council) });
    }
    return { rule: s.rule, shareMine: !!(me && s.share[me.id]), history: !!w, can: { edit: isLead(me, pid), main: canMain(me, pid), decide: decider(me, pid) }, waiting, mine: await mineOf(pid, me).catch(e => { log(`living mine ${pid}: ${e.message}`); return null; }) };
  }
  async function lineView(pid, k, rel) {
    const w = where(pid), s = load(pid), rec = s.waiting[k]; if (!w || !rec) throw fail(404, 'Nothing is waiting from them.');
    const sum = await summary(w, rec.branch); if (!sum) throw fail(404, 'Nothing is waiting from them.');
    const r = await git(w, ['diff', sum.base || '4b825dc642cb6eb9a060e54bf8d69288fbee4904', sum.tip, '--', ...(rel ? [relOk(rel)] : ['.', ':(exclude).tribe'])]);
    const log0 = (await git(w, ['log', '--format=%H%x1f%an%x1f%aI%x1f%s', sum.base ? `${sum.base}..${sum.tip}` : sum.tip])).out.split('\n').filter(Boolean).map(l => { const [sha, author, at, message] = l.split('\x1f'); return { sha, author, at, message }; });
    return { key: k, byName: rec.byName, status: rec.status, note: rec.note, conflict: rec.conflict, files: sum.files, add: sum.add, del: sum.del, versions: log0, diff: r.out.length > 300_000 ? r.out.slice(0, 300_000) + '\n… (cut: too long to show)' : r.out };
  }

  // ---------- feat/requests: Add to main / Ask to add, the one "these are ready" moment ----------
  const OWN = /^TRIBE_CONTEXT\.md$/;   // TribeCode keeps this one up to date by itself
  const mayLoose = (me, pid) => human(me) && (isLead(me, pid) || me.role === 'host') && canMain(me, pid);
  // files changed in the folder that are not a version yet (an AI helper or another editor wrote them)
  async function looseFiles(w) {
    if (w.kind === 'history' && !fs.existsSync(path.join(w.gd, 'HEAD'))) return [];
    const st = await git(w, ['status', '--porcelain', '--untracked-files=all', ...exclude]); if (st.code) return [];
    const files = st.out.split('\n').filter(Boolean).map(l => l.replace(/^[ MADRCUT?!]{1,2} /, '').replace(/^"|"$/g, '').split(' -> ').pop()).filter(f => f && !/^\.tribe(\/|$)/.test(f) && !OWN.test(f) && !SECRET.test(f.split('/').pop()));
    const ns = await git(w, ['diff', '--numstat', 'HEAD', ...exclude]);
    const nums = new Map(ns.code ? [] : ns.out.split('\n').filter(Boolean).map(l => { const [a, d, ...p] = l.split('\t'); return [p.join('\t'), { add: Number(a) || 0, del: Number(d) || 0 }]; }));
    return files.slice(0, 300).map(f => { const n = nums.get(f); if (n) return { path: f, ...n }; let add = 0; try { const full = path.join(w.dir, ...f.split('/')); if (fs.statSync(full).size < 1 << 20) add = fs.readFileSync(full, 'utf8').split('\n').filter(Boolean).length; } catch {} return { path: f, add, del: 0 }; });
  }
  async function mineOf(pid, me) {
    const w = where(pid); if (!w || !human(me)) return null;
    const mode = canMain(me, pid) ? 'add' : 'ask', s = load(pid), k = keyOf(me), rec = s.waiting[k] || null;
    const sum = rec ? await summary(w, rec.branch).catch(() => null) : null;
    const sent = !!rec && ['waiting', 'conflict'].includes(rec.status);
    const byPath = new Map();
    if (sum && (mode === 'add' || !sent)) for (const f of sum.files) byPath.set(f.path, { ...f });
    if (mode === 'add' && mayLoose(me, pid)) for (const f of await looseFiles(w)) { const o = byPath.get(f.path); byPath.set(f.path, o ? { path: f.path, add: o.add + f.add, del: o.del + f.del } : f); }
    const files = [...byPath.values()];
    const ap = rec && rec.approval ? approvals.get(rec.approval) : null;
    const names = files.map(f => path.basename(f.path));
    return { mode, unsent: files.length, files: files.slice(0, 20), add: files.reduce((a, f) => a + f.add, 0), del: files.reduce((a, f) => a + f.del, 0),
      suggestion: names.length ? `Changed ${names.length <= 2 ? names.join(' and ') : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`}` : '',
      status: rec && sum && sum.files.length ? rec.status : null, note: rec ? rec.note || '' : '', key: k, sentFiles: sent && sum ? sum.files.length : 0,
      waitingOn: ap && ap.status === 'pending' ? ap.toNames || [] : [], pr: rec && rec.pr || null, gh: rec && rec.gh || '' };
  }
  async function sendNow(pid, me, message) {
    if (!human(me)) throw fail(403, 'AI helpers ask by themselves.');
    const w = where(pid); if (!w) throw fail(400, 'This project has no folder or code yet.');
    await versions.ensure(w);
    const msg = oneLine(message), k = keyOf(me);
    if (canMain(me, pid)) {
      let n = 0;
      if (mayLoose(me, pid)) { const lf = await looseFiles(w); if (lf.length) { const r = await savedNow(pid, me, lf.map(f => f.path), { message: msg }); if (r.committed) n += r.files || 0; } }
      const rec = load(pid).waiting[k];
      if (rec) {
        const sum = await summary(w, rec.branch); const ap = rec.approval ? approvals.get(rec.approval) : null;
        const r = await mergeLine(pid, k, me, msg); if (r.conflict) return { conflict: r.conflict };
        if (r.merged) { n += sum ? sum.files.length : 0; if (ap && ap.status === 'pending' && approvals.close) approvals.close(ap.id, 'Added to the main version'); }
      }
      if (!n) throw fail(409, 'Everything is already in the main version.');
      tell(pid);
      return { added: true, files: n };
    }
    const rec = load(pid).waiting[k]; if (!rec) throw fail(409, 'Nothing new to send yet. Save a change first.');
    const ap = await ask(pid, me, w, rec.branch, { message: msg || rec.message || '' }); if (!ap) throw fail(409, 'Nothing new to send yet. Save a change first.');
    tell(pid);
    return { asked: true, approval: ap.id, waitingOn: ap.toNames || [] };
  }
  // feat/requests: what happened on GitHub (server/requests.js): merged there (and pulled in) or closed there
  async function external(pid, k, what, note) {
    const w = where(pid), s = load(pid), rec = s.waiting[k]; if (!w || !rec) return { done: false };
    const tip = await tipOf(w, rec.branch);
    if (what === 'merged') {
      if (tip && (await git(w, ['merge-base', '--is-ancestor', tip, 'HEAD'])).code) return { done: false, note: 'not in the main version here yet' };
      if (tip) await git(w, ['update-ref', '-d', `refs/heads/${rec.branch}`]);
    } else if (tip) { await git(w, ['update-ref', `refs/tribe/discarded/${rec.key}-${Date.now().toString(36)}`, tip]); await git(w, ['update-ref', '-d', `refs/heads/${rec.branch}`]); }
    const ss = load(pid); delete ss.waiting[k]; save(pid, ss);
    if (rec.approval && approvals.close) approvals.close(rec.approval, note || (what === 'merged' ? 'Added on GitHub' : 'Closed on GitHub'));
    if (bus && rec.by) { const to = (member(rec.by) || {}).role === 'agent' ? member(rec.by).owner : rec.by; if (to) bus.notify({ type: 'approval-result', priority: 'normal', to: [to], from: 'tribecode', title: what === 'merged' ? 'Your changes were added on GitHub' : 'Your request was closed on GitHub', body: (P.get(pid) || {}).name || '', view: 'inbox' }); }
    tell(pid);
    return { done: true };
  }
  function patchRec(pid, k, o) { const s = load(pid); if (!s.waiting[k]) return null; Object.assign(s.waiting[k], o); save(pid, s); const a = s.waiting[k].approval; if (a && approvals.update) approvals.update(a, { req: { pr: s.waiting[k].pr || null, gh: s.waiting[k].gh || '' } }); tell(pid); return s.waiting[k]; }

  async function route(req, res, { m, b, c, parts, me, readBody, send, fail: f }) {
    if (c !== 'living') return null;
    if (!me) return f(res, 401, 'not a member of this tribe');
    const p = P.get(b); if (!p || !P.canSee(me, b)) return f(res, 404, 'project not found');
    const sub = parts[3], k = parts[4], act = parts[5];
    try {
      if (!sub && m === 'GET') return send(res, 200, await state(b, me));
      if (!sub && (m === 'PUT' || m === 'PATCH')) {
        const body = await readBody(req), s = load(b);
        if (body.rule !== undefined) { if (!isLead(me, b)) return f(res, 403, 'Only the owner or a lead changes who can change the main version.'); if (!RULES.includes(body.rule)) return f(res, 400, 'rule: everyone, leads or nobody'); s.rule = body.rule; s.ruleSet = true; }
        if (body.shareMine !== undefined && human(me)) s.share[me.id] = !!body.shareMine;
        save(b, s); tell(b);
        return send(res, 200, await state(b, me));
      }
      if (sub === 'send' && m === 'POST') { const body = await readBody(req).catch(() => ({})); return send(res, 200, await serial(b, () => sendNow(b, me, body.message))); }
      if (sub === 'check' && m === 'POST') { const r = requests(); return send(res, 200, r && r.check ? await r.check(b, me) : { checked: 0 }); }
      if (sub === 'waiting' && k && !act && m === 'GET') return send(res, 200, await lineView(b, k, (new URL(req.url, 'http://x')).searchParams.get('path')));
      if (sub === 'waiting' && k && m === 'POST') {
        if (!decider(me, b)) return f(res, 403, 'A lead decides this.');
        const body = await readBody(req).catch(() => ({}));
        if (act === 'resolve') return send(res, 200, await serial(b, () => resolveConflict(b, k, body.use, me)));
        return send(res, 200, await serial(b, () => decideLine(b, k, act, me, body.note)));
      }
      return f(res, 404, 'not found');
    } catch (e) { return f(res, e.status || 500, e.message); }
  }

  return { decider, route, saved, savedNow, write, peek, serial, canMain, isLead, state, onDecided, load, keyOf, sendNow, mineOf, external, patchRec, titleOf: (me, n, pid) => titleOf(who(me), n, pid) };
};

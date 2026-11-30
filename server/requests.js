// Requests (feat/requests, docs/LIVING-REPO.md §5): the GitHub mirror of "Ask to add", and "Ask Maya to change this".
//
//   GitHub mirror   With Backup on GitHub on, each request (a person's waiting line, living.js) is pushed as
//                   people/<name> and opened as a GitHub pull request titled in plain words ("Maya asks to add 3 changes
//                   to Game"), with the asker's own GitHub sign-in, else the owner's. Approve in TribeCode closes it with
//                   a note (the main version itself goes to GitHub as usual); Ask for changes leaves a comment; Discard
//                   closes it. Merged or closed on GitHub: the next check (Get the latest, opening Requests, every few
//                   minutes while someone looks at them) pulls the main version in and closes the TribeCode request.
//                   If GitHub refuses, the request says so in one line and keeps working here.
//   Ask to change   POST /api/requests/change { project, to, path?, request?, note? }: a task for that person with the
//                   file or request linked, waiting for their Accept. When that person set their AI helper to "Work on
//                   its own on tasks I give it", the task goes to that helper instead, and the person still accepts it
//                   for the helper: nobody spends another person's AI without their OK.
'use strict';

const CHECK_MS = Number(process.env.TRIBE_REQUESTS_CHECK_MS) || 15_000;   // at most one GitHub check per project this often
const ALL_SCOPES = ['chat', 'docs', 'tasks', 'files', 'website', 'approvals'];

module.exports = function requests({ P, living, sync, getMembers, createTask, saveTask, taskFlow, bus, postChat = () => {}, str, log = () => {} }) {
  const member = id => getMembers().find(m => m.id === id) || null;
  const fail = (status, msg) => Object.assign(new Error(msg), { status });
  const S = () => sync();
  const repoOf = pid => S().load(pid).settings;

  // ---------- the GitHub mirror ----------
  async function asked(pid, k, me) {
    const sy = S(); if (!sy || !sy.backupOn(pid)) return;
    const rec = living.load(pid).waiting[k]; if (!rec || rec.status !== 'waiting') return;
    const st = repoOf(pid);
    const pushed = await sy.pushLine(pid, rec.branch, me);
    if (!pushed.pushed) { log(`requests: ${rec.branch} not sent to GitHub: ${pushed.why}`); living.patchRec(pid, k, { gh: /older copy/.test(pushed.why) ? `Not on GitHub: ${pushed.why}. It stays a request here.` : 'GitHub didn’t take these changes, so this stays a request here.' }); return; }
    if (rec.pr && rec.pr.number) {   // already open there: the push updated it
      const r = await sy.githubApi(pid, me, 'GET', `/repos/${st.repo}/pulls/${rec.pr.number}`);
      if (!r.ok || r.data.state === 'open') { if (rec.gh) living.patchRec(pid, k, { gh: '' }); return; }
    }
    const sum = living.load(pid).waiting[k] || rec;
    const title = String(living.titleOf(member(rec.by) || me, sum.files || 1, pid)).slice(0, 200);
    const body = `${sum.message ? sum.message + '\n\n' : ''}Sent from TribeCode by ${rec.byName}. Approve it in TribeCode, or merge it here: TribeCode catches up on the next “Get the latest”.`;
    const r = await sy.githubApi(pid, me, 'POST', `/repos/${st.repo}/pulls`, { title, head: rec.branch, base: st.branch || 'main', body });
    if (!r.ok) { log(`requests: GitHub refused a pull request for ${rec.branch}: ${String(r.data.message || r.status).slice(0, 120)}`); living.patchRec(pid, k, { gh: 'Your GitHub sign-in can’t put requests on GitHub, so this stays a request here.' }); return; }
    living.patchRec(pid, k, { pr: { number: r.data.number, url: r.data.html_url || '' }, gh: '' });
  }
  async function decided(pid, rec, act, me, note) {
    const sy = S(); if (!sy || !rec || !rec.pr || !rec.pr.number) return;
    const st = repoOf(pid); if (!st.repo) return;
    const who = (me && me.name) || 'A lead';
    const say = act === 'added' ? `Added to the main version in TribeCode (OK from ${who}).` : act === 'discard' ? `${who} put these changes aside in TribeCode.` : `${who} asked for changes in TribeCode${note ? `: ${note}` : '.'}`;
    await sy.githubApi(pid, me, 'POST', `/repos/${st.repo}/issues/${rec.pr.number}/comments`, { body: say });
    if (act !== 'changes') await sy.githubApi(pid, me, 'PATCH', `/repos/${st.repo}/pulls/${rec.pr.number}`, { state: 'closed' });
  }
  // merged or closed on GitHub: catch up (gently: once per CHECK_MS per project, one at a time)
  const last = new Map(), running = new Set();
  async function check(pid, me, o = {}) {
    const sy = S(); if (!sy || !repoOf(pid).repo) return { checked: 0 };
    if (running.has(pid) || (!o.force && Date.now() - (last.get(pid) || 0) < CHECK_MS)) return { checked: 0, later: true };
    running.add(pid); last.set(pid, Date.now());
    try {
      const st = repoOf(pid), recs = Object.values(living.load(pid).waiting).filter(r => r.pr && r.pr.number);
      let closed = 0, pulled = !!o.pulled;
      for (const rec of recs) {
        const r = await sy.githubApi(pid, me, 'GET', `/repos/${st.repo}/pulls/${rec.pr.number}`); if (!r.ok) continue;
        if (r.data.merged || r.data.merged_at) {
          if (!pulled) { try { await sy.pull(pid, me); } catch (e) { log(`requests pull ${pid}: ${e.message}`); } pulled = true; }
          if ((await living.external(pid, rec.key, 'merged')).done) closed++;
        } else if (r.data.state === 'closed') { if ((await living.external(pid, rec.key, 'closed')).done) closed++; }
      }
      return { checked: recs.length, closed };
    } finally { running.delete(pid); }
  }
  const onPulled = (pid, me) => check(pid, me, { pulled: true, force: true }).catch(e => log(`requests check ${pid}: ${e.message}`));

  // ---------- "Ask Maya to change this" ----------
  const ownHelper = to => getMembers().find(m => m.role === 'agent' && m.owner === to && !m.paused && Array.isArray(m.scopes) && ALL_SCOPES.every(x => m.scopes.includes(x))) || null;
  function change(me, body) {
    if (!me || me.role === 'agent' || me.role === 'spectator') throw fail(403, 'Only people in the tribe ask for changes.');
    const pid = String(body.project || P.current() || P.defaultId());
    if (!P.get(pid) || !P.canSee(me, pid)) throw fail(404, 'project not found');
    const to = member(body.to); if (!to || to.role === 'agent' || to.role === 'spectator') throw fail(400, 'Pick a person to ask.');
    if (P.canSee && !P.canSee(to, pid)) throw fail(400, `${to.name} isn’t in this project.`);
    const file = body.path ? String(body.path).replace(/\\/g, '/').replace(/^\/+/, '').slice(0, 300) : '';
    if (file.split('/').includes('..')) throw fail(400, 'bad path');
    const reqKey = body.request ? String(body.request).replace(/[^\w-]/g, '').slice(0, 60) : '';
    const note = str(body.note, 1000);
    const what = file ? file.split('/').pop() : reqKey ? `${(living.load(pid).waiting[reqKey] || {}).byName || 'their'} waiting changes` : '';
    return P.inProject(pid, () => {
      const helper = to.id !== me.id ? ownHelper(to.id) : null;
      const title = str(note ? `${what ? `${what}: ` : ''}${note}` : `Change ${what || 'something'} (asked by ${me.name})`, 200);
      const lines = [`${me.name} asked ${to.name} to change this.`, file ? `File: \`${file}\`` : '', reqKey ? `Request: ${what}` : '', note ? `\n${note}` : ''].filter(Boolean);
      const t = createTask({ title, by: me.id, body: lines.join('\n'), source: 'request', type: 'fix' });
      t.link = { kind: file ? 'file' : reqKey ? 'request' : 'person', ...(file ? { path: file } : {}), ...(reqKey ? { request: reqKey } : {}), project: pid, askedBy: me.id, for: to.id };
      t.assignee = helper ? helper.id : to.id;
      if (helper) t.doer = 'agent';
      taskFlow.assigned(t, null, me);   // waits for their Accept (an AI helper's task waits for its owner's)
      saveTask(t);
      return { task: t, to: to.name, helper: helper ? helper.name : null };
    });
  }

  async function route(req, res, { m, b, me, readBody, send, fail: f }) {
    if (!me) return f(res, 401, 'not a member of this tribe');
    try {
      if (m === 'POST' && b === 'change') return send(res, 200, change(me, await readBody(req)));
      if (m === 'GET' && b === 'helpers') return send(res, 200, { helpers: getMembers().filter(x => x.role !== 'agent' && ownHelper(x.id)).map(x => x.id) });
      return f(res, 404, 'not found');
    } catch (e) { return f(res, e.status || 500, e.message); }
  }

  return { asked, decided, check, onPulled, change, route };
};

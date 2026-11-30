// Team management (p16 members): the Members page, leaving, handing over ownership, invite controls, the plain
// "What each role can do" grid and the activity log. It sits on the one permission system in server/perms.js:
// roles, capabilities and the audit log all live there; this file only adds the tribe-level actions around them.
//
//   Members   everyone (people and AI helpers): role, projects, last seen, joined. Leads (the owner and admins)
//             change roles, add to or remove from a project, remove from the tribe, and the owner hands ownership over.
//   Remove    their messages stay; their access ends at once (keys, device links, open connections, their pending
//             invites) and their AI helpers go with them. Never the owner, never the person whose computer runs it.
//   Leave     a project (unless you're its last lead, or it's your only one) or the tribe (not the owner: hand over first).
//   Owner     .tribe/tribe.json `owner` (a member id); none = the person whose computer runs the tribe. The old owner
//             becomes an admin. Confirmed by typing the tribe's name.
//   Grid      eight plain rows, each one or more rows of the capability table, for Admin · Mod · Builder, with three
//             presets (Friends, Studio = the defaults, Company); changes are perms overrides, so every check follows.
//   Invites   expiry 1 day / 7 days / never, a number of uses (or no limit); pending list with Cancel.
//   Activity  joined, left, removed, role changes, ownership, invites, versions approved, settings: read from
//             .tribe/audit.jsonl for leads, with no message content.
//
// HTTP /api/team: GET (leads) · GET me · POST role|project|remove|leave|owner · GET|PUT perms · POST preset ·
//                 GET|POST invites · DELETE invites/<code> · GET activity?kind=&who=
'use strict';

const NEVER = '2999-12-31T00:00:00.000Z';
const UNLIMITED = 1000;
const ROWS = [
  { id: 'invite', label: 'Invite people', caps: ['members.invite'] },
  { id: 'remove', label: 'Remove people', caps: ['members.remove'] },
  { id: 'delete', label: 'Delete things', caps: ['files.delete', 'project.delete'] },
  { id: 'approve', label: 'Approve changes to the main version', caps: ['repo.merge'] },
  { id: 'calls', label: 'Start calls', caps: ['calls.start'] },
  { id: 'helpers', label: 'Add AI helpers', caps: ['agents.add'] },
  { id: 'ai', label: 'Use the tribe\'s AI', caps: ['ai.use_host_brain'] },
  { id: 'settings', label: 'Change settings', caps: ['settings.edit'] },
];
const GRID = ['admin', 'mod', 'builder'];
const ALL = ROWS.map(r => r.id);
const PRESETS = {
  friends: { label: 'Friends', note: 'Everyone builds and says yes to changes. Admins look after people and settings.',
    admin: ALL, mod: ['invite', 'remove', 'approve', 'calls', 'helpers', 'ai'], builder: ['invite', 'approve', 'calls', 'helpers', 'ai'] },
  studio: { label: 'Studio', note: 'Builders make things; admins approve changes to the main version.',
    admin: ALL, mod: ['invite', 'remove', 'calls', 'helpers', 'ai'], builder: ['invite', 'calls', 'helpers', 'ai'] },
  company: { label: 'Company', note: 'Admins invite people and add AI helpers; builders work on what they are given.',
    admin: ALL, mod: ['invite', 'remove', 'calls', 'ai'], builder: ['calls', 'ai'] },
};
const KIND = {
  joined: 'joined', 'project-add': 'joined', left: 'left', 'left-project': 'left', remove: 'removed', 'tribe-remove': 'removed',
  role: 'role', owner: 'owner', 'invite-create': 'invite', 'invite-cancel': 'invite', 'invite-revoke': 'invite',
  'version-approved': 'version', privilege: 'settings', 'privileges-reset': 'settings', preset: 'settings', settings: 'settings', 'group.style': 'settings',
};
// What an activity entry may carry: who, what, where, never message text.
const KEEP = ['at', 'action', 'by', 'byName', 'target', 'targetName', 'project', 'projectName', 'from', 'to', 'scope', 'cap', 'role', 'on', 'preset', 'expiry', 'maxUses', 'author', 'what', 'style', 'agents'];

module.exports = function team({ P, base, perms, tribe, saveTribe, getMembers, saveMembers, invites, saveInvites, code, linkFor, dropDevices = () => {}, kick = () => {},
  isOnline = () => false, pushPresence = () => {}, pushProjects = () => {}, broadcast = () => {}, postChat = () => {}, bus = null, str, revokeAgent = () => {} }) {
  const FORMER = '.tribe/former-members.json';
  const err = (status, msg) => Object.assign(new Error(msg), { status });
  const member = id => getMembers().find(m => m.id === id) || null;
  const human = m => !!m && m.role !== 'agent';
  const lead = me => human(me) && !me.guestUntil && (perms.top(me) || perms.atLeast(me, 'admin'));
  const agentsOf = id => getMembers().filter(a => a.role === 'agent' && a.owner === id);
  const projects = () => P.all();
  const pname = pid => (P.get(pid) || {}).name || 'a project';
  const now = () => Date.now();
  const notify = (to, from, title, body = '') => { try { if (bus && to && human(to)) bus.notify({ type: 'roles', priority: 'normal', to: [to.id], from: from.id, title, body, view: 'chat' }); } catch {} };
  const say = (pid, text) => { try { P.inProject(pid || P.defaultId(), () => postChat('general', 'tribecode', text)); } catch {} };
  const audit = (by, action, target, detail) => { try { return perms.audit(by, action, target, detail); } catch { return null; } };

  // ---------- roles in plain words ----------
  function roleOf(m) {
    if (!m) return 'builder';
    if (m.role === 'agent') return 'ai';
    if (perms.top(m)) return 'owner';
    const r = perms.roleIn(m, null);
    return ['admin', 'mod', 'builder', 'spectator'].includes(r) ? r : 'builder';
  }
  function seen(id) {
    try { const s = base.readJSON('.tribe/network-seen.json', {}) || {}; return s[id] && s[id].at ? new Date(s[id].at).toISOString() : null; } catch { return null; }
  }
  const projectsOf = m => {
    const src = m.role === 'agent' ? member(m.owner) || m : m;
    return P.scoped(src) ? src.projects.filter(pid => P.get(pid)) : 'all';
  };
  const canRemove = (me, t) => !!t && t.id !== me.id && !perms.top(t) && t.role !== 'host' && lead(me) && perms.can(me, 'members.remove', null)
    && (t.role === 'agent' ? !perms.top(member(t.owner)) || perms.top(me) : perms.outranks(me, t, null));

  function view(me, m) {
    const role = roleOf(m), o = m.role === 'agent' ? member(m.owner) : null;
    return { id: m.id, name: m.name, color: m.color, avatar: m.avatar || null, kind: m.role === 'agent' ? 'ai' : 'person', role,
      owner: o ? o.id : null, ownerName: o ? o.name : null, computer: m.role === 'host', guest: !!m.guestUntil,
      projects: projectsOf(m), joined: m.joined || m.created || null, lastSeen: isOnline(m.id) ? 'now' : seen(m.id), online: !!isOnline(m.id), me: m.id === me.id,
      can: { roles: lead(me) ? perms.roleOptions(me, m) : [], remove: canRemove(me, m), projects: lead(me) && human(m) && m.id !== me.id && !perms.top(m) && perms.outranks(me, m, null) } };
  }
  function list(me) {
    if (!lead(me)) throw err(403, 'only the owner and admins manage members');
    const people = getMembers().filter(m => !(m.guestUntil && Date.parse(m.guestUntil) < now()) && !(m.invited && m.removed));
    return { tribe: tribe.name, owner: perms.theOwner(), me: me.id, members: people.map(m => view(me, m)),
      projects: projects().map(p => ({ id: p.id, name: p.name, color: p.color || null })), canHandOver: perms.top(me) };
  }

  // ---------- leaving: what I can do myself ----------
  function leadsIn(pid, except) {
    return getMembers().filter(m => human(m) && m.id !== except && P.canSee(m, pid) && ['host', 'admin'].includes(perms.roleIn(m, pid)));
  }
  function whyNotLeaveProject(me, pid) {
    if (!P.get(pid) || !P.canSee(me, pid)) return 'You are not in that project.';
    const others = getMembers().filter(m => human(m) && m.id !== me.id && P.canSee(m, pid));
    const amLead = ['host', 'admin'].includes(perms.roleIn(me, pid));
    if (amLead && others.length && !leadsIn(pid, me.id).length) return 'You are the last lead here. Make someone else a lead first.';
    if (P.scoped(me) && me.projects.filter(x => P.get(x)).length <= 1) return 'This is your only project. Leave the tribe instead.';
    return '';
  }
  // Who may delete a project: the tribe's host or an admin, or the person who made it (its own host seat).
  function canDeleteProject(me, p) { return !!p && me.role !== 'agent' && (perms.can(me, 'project.delete', p.id) || (p.members || {})[me.id] === 'host'); }
  function whyNotLeaveTribe(me) {
    if (perms.top(me)) return 'You own this tribe. Hand ownership to someone first.';
    if (me.role === 'host') return 'This tribe runs on your computer, so you stay in it.';
    return '';
  }
  function meView(me) {
    return { tribe: tribe.name, owner: perms.top(me), lead: lead(me), role: roleOf(me), leaveTribe: whyNotLeaveTribe(me),
      projects: P.visibleTo(me).map(p => ({ id: p.id, name: p.name, leave: whyNotLeaveProject(me, p.id), del: canDeleteProject(me, p) })) };
  }

  // ---------- removing people from the tribe (and leaving it) ----------
  function evict(ids) {
    const arr = getMembers(), former = base.readJSON(FORMER, []) || [];
    for (let i = arr.length - 1; i >= 0; i--) {
      const m = arr[i]; if (!ids.includes(m.id)) continue;
      former.push({ id: m.id, name: m.name, color: m.color, agent: m.role === 'agent' || undefined, at: new Date(now()).toISOString() });
      arr.splice(i, 1);
    }
    base.writeJSON(FORMER, former.slice(-500));
    saveMembers();
    try { dropDevices(ids); } catch {}
    for (const p of projects()) if (p.members && ids.some(x => p.members[x])) { for (const x of ids) delete p.members[x]; P.update(p.id, {}); }
    let n = 0; for (const inv of invites()) if (ids.includes(inv.by) && !inv.revoked) { inv.revoked = true; n++; }
    if (n) saveInvites();
    for (const x of ids) try { revokeAgent(x); } catch {}
    try { kick(ids); } catch {}
    pushPresence(); pushProjects(); broadcast({ type: 'perms' });
  }
  function removeFromTribe(me, targetId) {
    const t = member(targetId); if (!t) throw err(404, 'unknown member');
    if (t.id === me.id) throw err(400, 'leave the tribe instead');
    if (perms.top(t)) throw err(403, 'nobody removes the owner');
    if (t.role === 'host') throw err(403, 'the tribe runs on their computer');
    if (!canRemove(me, t)) throw err(403, 'your role can\'t remove them');
    const helpers = t.role === 'agent' ? [] : agentsOf(t.id);
    evict([t.id, ...helpers.map(a => a.id)]);
    audit(me, 'tribe-remove', t, { agents: helpers.length || undefined });
    if (human(t)) say(null, `${t.name} is no longer in the tribe`);
    return { removed: t.id, agents: helpers.map(a => a.id) };
  }
  function leaveTribe(me) {
    const why = whyNotLeaveTribe(me); if (why) throw err(409, why);
    const helpers = agentsOf(me.id);
    audit(me, 'left', me, { agents: helpers.length || undefined });
    evict([me.id, ...helpers.map(a => a.id)]);
    say(null, `${me.name} left the tribe`);
    return { left: true };
  }
  function leaveProject(me, pid) {
    const why = whyNotLeaveProject(me, pid); if (why) throw err(409, why);
    const p = P.get(pid), others = projects().map(x => x.id).filter(x => x !== pid);
    for (const x of [me, ...agentsOf(me.id)]) {
      x.projects = (Array.isArray(x.projects) ? x.projects : others).filter(y => y !== pid);
      if (x.project === pid) x.project = x.projects[0] || null;
    }
    delete p.members[me.id]; P.update(pid, {}); saveMembers();
    audit(me, 'left-project', me, { project: pid, projectName: p.name });
    say(pid, `${me.name} left ${p.name}`);
    pushPresence(); pushProjects(); broadcast({ type: 'perms', member: me.id });
    return { left: pid };
  }

  // ---------- projects ----------
  function setProject(me, targetId, pid, on) {
    const t = member(targetId), p = P.get(pid);
    if (!t) throw err(404, 'unknown member');
    if (!p) throw err(404, 'project not found');
    if (!human(t)) throw err(400, 'AI helpers follow their owner\'s projects');
    if (!on) return perms.removeFromProject(me, t.id, pid);
    if (!lead(me) || !P.canSee(me, pid)) throw err(403, 'only the owner and admins add people to projects');
    if (!perms.outranks(me, t, null) && !perms.top(me)) throw err(403, 'you can only add someone below your own role');
    if (P.canSee(t, pid)) return { member: t.id, added: false };
    for (const x of [t, ...agentsOf(t.id)]) if (Array.isArray(x.projects) && !x.projects.includes(pid)) x.projects.push(pid);
    P.addMember(pid, t.id, 'builder'); saveMembers();
    audit(me, 'project-add', t, { project: pid, projectName: p.name });
    notify(t, me, `${me.name} added you to ${p.name}`);
    pushPresence(); pushProjects(); broadcast({ type: 'perms', member: t.id });
    return { member: t.id, added: true };
  }

  // ---------- ownership ----------
  const norm = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  function handOver(me, targetId, confirm) {
    if (!perms.top(me)) throw err(403, 'only the owner hands ownership over');
    const t = member(targetId);
    if (!t || !human(t)) throw err(404, 'pick a person in this tribe');
    if (t.id === me.id) throw err(400, 'you already own it');
    if (t.guestUntil) throw err(400, 'guests can\'t own a tribe');
    if (!norm(confirm) || norm(confirm) !== norm(tribe.name)) throw err(400, 'type the tribe\'s name to confirm');
    tribe.owner = t.id; saveTribe();
    if (me.role !== 'host') me.role = 'admin';
    if (!['admin', 'host'].includes(t.role)) t.role = 'admin';
    saveMembers();
    audit(me, 'owner', t, {});
    notify(t, me, `${me.name} handed ${tribe.name} over to you`, 'You own the tribe now.');
    say(null, `${me.name} handed the tribe over to ${t.name}`);
    pushPresence(); broadcast({ type: 'perms' });
    return { owner: t.id };
  }

  // ---------- the plain grid ----------
  function grid(me) {
    const mx = Object.fromEntries(perms.matrix(me).map(c => [c.id, c]));
    const rows = ROWS.map(r => ({ id: r.id, label: r.label, cells: Object.fromEntries(GRID.map(role => {
      const cs = r.caps.map(c => mx[c] && mx[c].cells[role]).filter(Boolean);
      return [role, { on: cs.length > 0 && cs.every(x => x.on), edit: cs.length > 0 && cs.every(x => x.edit) }];
    })) }));
    const has = (role, row) => rows.find(x => x.id === row).cells[role].on;
    const preset = Object.keys(PRESETS).find(k => GRID.every(role => ALL.every(row => has(role, row) === PRESETS[k][role].includes(row)))) || 'custom';
    return { rows, roles: GRID, preset, presets: Object.entries(PRESETS).map(([id, p]) => ({ id, label: p.label, note: p.note })), canEdit: lead(me) };
  }
  function setCell(me, rowId, role, on, quiet) {
    const r = ROWS.find(x => x.id === rowId); if (!r) throw err(400, 'unknown row');
    if (!GRID.includes(role)) throw err(400, 'role must be admin, mod or builder');
    if (!lead(me)) throw err(403, 'only the owner and admins change what roles can do');
    for (const cap of r.caps) perms.setOverride(me, cap, role, !!on, quiet);
  }
  function applyPreset(me, id) {
    const p = PRESETS[id]; if (!p) throw err(400, 'unknown preset');
    if (!lead(me)) throw err(403, 'only the owner and admins change what roles can do');
    let skipped = 0;
    for (const role of GRID) for (const row of ROWS) {
      const want = p[role].includes(row.id);
      for (const cap of row.caps) {
        if (perms.allowed(cap, role) === want) continue;
        try { perms.setOverride(me, cap, role, want, true); } catch { skipped++; }
      }
    }
    audit(me, 'preset', null, { preset: id });
    return { ...grid(me), skipped };
  }

  // ---------- invites ----------
  const live = i => !i.revoked && !i.tribeLink && Date.parse(i.expires) > now() && (i.uses || 0) < i.maxUses;
  function inviteView(i) {
    const by = member(i.by), never = i.never || Date.parse(i.expires) >= Date.parse(NEVER) - 86400_000;
    let link = null; try { link = linkFor(i.code).link; } catch {}
    return { code: i.code, link, by: i.by, byName: by ? by.name : 'someone', created: i.created, expires: never ? null : i.expires,
      uses: i.uses || 0, maxUses: i.maxUses, usesLeft: i.maxUses >= UNLIMITED ? null : Math.max(0, i.maxUses - (i.uses || 0)),
      project: i.project || null, projectName: i.project ? pname(i.project) : null, guest: !!i.guest, role: i.role || 'builder' };
  }
  function listInvites(me) {
    if (!human(me) || me.role === 'spectator') return { invites: [] };
    const all = invites().filter(live).filter(i => lead(me) || i.by === me.id);
    return { invites: all.sort((a, b) => String(b.created).localeCompare(String(a.created))).map(inviteView), canInvite: perms.can(me, 'members.invite', P.current()) };
  }
  function createInvite(me, body) {
    if (!human(me) || me.role === 'spectator') throw err(403, 'your role cannot invite people');
    let project = body.project === undefined || body.project === 'tribe' ? null : str(body.project, 40) || null;
    if (project && !P.get(project)) throw err(404, 'project not found');
    if (project && !P.canSee(me, project)) throw err(403, 'you are not in that project');
    if (!project && P.scoped(me)) throw err(403, 'you can invite people to your project only');
    if (!perms.can(me, 'members.invite', project || P.current())) throw err(403, 'your role cannot invite people');
    const expiry = ['1d', '7d', 'never'].includes(body.expiry) ? body.expiry : '7d';
    const n = Math.round(Number(body.maxUses) || 0), maxUses = n >= 1 ? Math.min(n, 100) : UNLIMITED;
    const inv = { code: code(8), by: me.id, role: body.role === 'spectator' ? 'spectator' : 'builder', maxUses, uses: 0, created: new Date(now()).toISOString(),
      expires: expiry === 'never' ? NEVER : new Date(now() + (expiry === '1d' ? 24 : 168) * 3600_000).toISOString(), ...(expiry === 'never' ? { never: true } : {}), ...(project ? { project } : {}) };
    invites().push(inv); saveInvites();
    audit(me, 'invite-create', null, { expiry, maxUses: maxUses >= UNLIMITED ? null : maxUses, project: project || null, projectName: project ? pname(project) : undefined });
    return { invite: inviteView(inv) };
  }
  function cancelInvite(me, c) {
    const inv = invites().find(i => i.code === c);
    if (!inv || inv.revoked) throw err(404, 'that invite is gone');
    if (inv.by !== me.id && !lead(me)) throw err(403, 'only the owner, an admin or whoever made the invite can cancel it');
    inv.revoked = true; saveInvites();
    audit(me, 'invite-cancel', null, { project: inv.project || null });
    return { ok: true };
  }

  // ---------- activity ----------
  function activity(me, url) {
    if (!lead(me)) throw err(403, 'only the owner and admins read the activity log');
    const kind = str(url.searchParams.get('kind') || '', 20), who = str(url.searchParams.get('who') || '', 64);
    const lim = Math.min(Number(url.searchParams.get('limit')) || 200, 500);
    const out = [];
    for (const e of base.readJSONL('.tribe/audit.jsonl', 2000).reverse()) {
      const k = KIND[e.action]; if (!k) continue;
      if (kind && kind !== k) continue;
      if (who && e.by !== who && e.target !== who) continue;
      const x = { kind: k }; for (const f of KEEP) if (e[f] !== undefined && e[f] !== null) x[f] = e[f];
      if (x.project && !x.projectName && P.get(x.project)) x.projectName = pname(x.project);
      out.push(x); if (out.length >= lim) break;
    }
    return { entries: out, kinds: ['joined', 'left', 'removed', 'role', 'owner', 'invite', 'version', 'settings'] };
  }
  const formerName = id => { const f = (base.readJSON(FORMER, []) || []).filter(x => x.id === id).pop(); return f ? f.name : null; };

  // ---------- HTTP ----------
  async function route(req, res, { m, b, c, me, url, readBody, send, fail }) {
    if (!me) return fail(res, 401, 'not a member of this tribe');
    if (me.role === 'agent') return fail(res, 403, 'AI helpers don\'t manage members');
    const body = m === 'POST' || m === 'PUT' ? await readBody(req).catch(() => ({})) : {};
    const run = fn => { try { return send(res, 200, fn()); } catch (e) { return fail(res, e.status || 400, e.message); } };
    if (m === 'GET' && !b) return run(() => list(me));
    if (m === 'GET' && b === 'me') return run(() => meView(me));
    if (m === 'POST' && b === 'role') return run(() => perms.assign(me, str(body.member, 64), body.role === null ? null : str(body.role, 20), body.project ? str(body.project, 40) : null));
    if (m === 'POST' && b === 'project') return run(() => setProject(me, str(body.member, 64), str(body.project, 40), body.on !== false));
    if (m === 'POST' && b === 'remove') return run(() => removeFromTribe(me, str(body.member, 64)));
    if (m === 'POST' && b === 'leave') return run(() => (body.project ? leaveProject(me, str(body.project, 40)) : leaveTribe(me)));
    if (m === 'POST' && b === 'owner') return run(() => handOver(me, str(body.member, 64), str(body.confirm, 80)));
    if (m === 'GET' && b === 'perms') return run(() => grid(me));
    if (m === 'PUT' && b === 'perms') return run(() => { setCell(me, str(body.row, 20), str(body.role, 20), body.on); return grid(me); });
    if (m === 'POST' && b === 'preset') return run(() => applyPreset(me, str(body.preset, 20)));
    if (m === 'GET' && b === 'invites') return run(() => listInvites(me));
    if (m === 'POST' && b === 'invites') return run(() => createInvite(me, body));
    if (m === 'DELETE' && b === 'invites' && c) return run(() => cancelInvite(me, str(c, 16)));
    if (m === 'GET' && b === 'activity') return run(() => activity(me, url));
    return fail(res, 404, 'not found');
  }

  return { route, list, meView, removeFromTribe, leaveTribe, leaveProject, setProject, handOver, grid, applyPreset, createInvite, cancelInvite, listInvites, activity, formerName, ROWS, PRESETS };
};

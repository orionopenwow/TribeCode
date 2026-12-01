// How this group decides (feat/group-styles). ONE setting per project (with a tribe default), layered on the SAME
// capability table as server/perms.js. It is not a fourth permission system: perms.can() asks this file last.
//
//   style    'lead'     one person decides (today's behaviour; nothing changes for existing tribes)
//            'council'  no single lead: the sensitive things pass when enough of the council agree
//            'open'     flat: any builder can do most things; destructive things need a second person
//            'custom'   the group names its own roles and picks the rule for each sensitive thing
//   rule     per capability: 'one' (one person who holds it) · 'second' (a holder plus one other person) ·
//            'council' (N of the council) · 'all' (everyone) · 'lead' (host or admin only)
//   roles    custom roles { id, name, color, purpose, caps, members }: a role ADDS capabilities for the people in it.
//            Never a host-only (locked) row, never for a spectator or a guest pass, and never for an AI helper
//            (helpers act for their owner and stay at builder).
//   words    the group's own words for Company / Lead / Role / Check-in (the app and Flint use them everywhere)
//   type     feat/tribetype: what kind of group it is, picked once in the create flow (docs/TRIBE-TYPE-RESEARCH.md):
//            'friends' (the default) · 'studio' · 'class' · 'company' · 'open'. Picking one sets, in one go, the style,
//            the words, starting roles, `main` (who can change the main version: 'everyone' | 'leads' | 'nobody', the
//            default for every project without its own rule in server/living.js) and `ai` ('asks': AI helpers ask a
//            person before big things, today's behaviour · 'hints': AI helpers give hints, people write the work).
//            Other features (chat suggestions) read it from GET /api/groupstyle { type, typeInfo } or groupstyle.type().
//   asks     "Ask them": a request for something you can't do alone. It is a vote in the project's chat
//            (server/votes.js) with a fixed list of deciders, so one person never counts twice. When it passes the
//            asker gets a pass for that one capability in that one project for a day, or the proposed change is made.
//
// State: .tribe/groupstyle.json { tribe, projects: { <pid>: style }, permits: [] }.
// HTTP: GET /api/groupstyle · PUT /api/groupstyle · POST|PUT|DELETE /api/groupstyle/roles[/:id]
//       POST /api/groupstyle/ask { cap, note, change } · POST /api/groupstyle/reset (the computer's owner)
//       POST /api/groupstyle/type { type, roles?: [{ from, name }] } (people who can change how the group decides; always the whole tribe)
'use strict';
// feat/permstyles: the one ordered ladder of who decides (app/ui/decideladder-core.js). A step only sets the pieces
// below in one go (style, council, rules, main) plus `ladder` { step, helpers, approvers, need, novote, pass, fine };
// while a ladder is set, hook()/counting()/deciders() read it for the things people add, approve and vote on.
const LC = require('../app/ui/decideladder-core.js');
const ADD_CAPS = new Set(['repo.merge', 'site.edit', 'app.edit', 'motion.edit', 'launch.edit', 'site.publish']);
const APPROVE_CAPS = new Set(['approvals.approve', 'approvals.approve_low', 'board.manage', 'members.invite']);
const LADDER_RULE_TEXT = { one: 'The leader', helpers: 'The leader or a helper', group: 'Enough approvers agree', vote: 'A team vote passes', everyone: 'Anyone building here' };

const STYLES = ['lead', 'council', 'open', 'custom'];
const RULES = ['one', 'second', 'council', 'all', 'lead'];
const NEED = ['majority', 'two', 'all', 'one', 'two-thirds'];   // feat/permstyles: 'one' (any 1 approver), 'two-thirds' (a team vote)
const TIE = ['fails', 'more-yes'];
const PERMIT_MS = 24 * 60 * 60_000;
const WORDS = {
  group: ['Company', 'Club', 'Studio', 'Class', 'Team', 'Collective', 'Family', 'Crew', 'Band', 'Lab'],
  lead: ['Lead', 'Captain', 'Director', 'Organizer', 'Teacher', 'Coach', 'Chair', 'Founder', 'CEO'],
  role: ['Role', 'Seat', 'Job', 'Hat'],
  checkin: ['Check-in', 'Standup', 'Meeting', 'Huddle', 'Roll call'],
};
const DEF_WORDS = { group: 'Company', lead: 'Lead', role: 'Role', checkin: 'Check-in' };
// Plain words for every row of the capability table (the "Who can do what here" page).
const PLAIN = {
  'chat.moderate': 'Delete someone else’s chat message', 'members.mute': 'Mute someone for a while', 'members.remove': 'Remove someone from a project',
  'members.invite': 'Invite people', 'roles.assign': 'Change someone’s role', 'roles.manage_admins': 'Make or unmake an admin',
  'tasks.triage': 'Move, assign and close any task', 'board.manage': 'Close any proposal', 'approvals.approve_low': 'Say yes to small, safe requests from AI helpers',
  'approvals.approve': 'Say yes to any request, including spending', 'files.delete': 'Delete someone else’s files', 'project.create': 'Start a project',
  'project.delete': 'Delete a project', 'settings.edit': 'Change project settings and the plan', 'widgets.edit': 'Change the sidebar',
  'repo.merge': 'Send work to the main copy', 'github.use_host': 'Put projects on the owner’s GitHub', 'ai.use_host_brain': 'Use the owner’s AI',
  'site.edit': 'Change the website', 'site.publish': 'Publish the website or app for everyone',
  'app.edit': 'Change the phone app design', 'motion.edit': 'Change motion graphics and clips', 'launch.edit': 'Change the store page', 'group.decide': 'Change how this group decides, its roles and its words', 'calls.start': 'Start calls', 'agents.add': 'Add AI helpers',
  'tribe.hosting': 'Sharing links and where the tribe runs', 'tribe.secrets': 'AI keys and sign-in secrets', 'tribe.launch': 'Run programs on the computer', 'tribe.owner': 'Back up, move or delete the tribe',
};
// What a council decides together, and what needs a second person when the group is open.
const COUNCIL_CAPS = ['approvals.approve', 'repo.merge', 'site.publish', 'roles.assign', 'settings.edit', 'group.decide', 'project.delete', 'files.delete', 'members.remove'];
const SECOND_CAPS = ['files.delete', 'project.delete', 'members.remove', 'roles.assign', 'group.decide'];
const OPEN_KEEP = ['roles.manage_admins', 'github.use_host'];   // stay with the host and admins even when the group is open
const LOW_RISK = ['tasks.triage', 'board.manage', 'widgets.edit', 'approvals.approve_low', 'chat.moderate', 'members.invite', 'project.create'];
const STYLE_TEXT = {
  lead: { name: 'One lead', line: 'One person has the final say. You choose what to call them.' },
  council: { name: 'A council', line: 'No single lead. Big things pass when enough of the council agree.' },
  open: { name: 'Open', line: 'Anyone building can do most things. Deleting and removing need a second person.' },
  custom: { name: 'Our own roles', line: 'You name the roles and tick what each one looks after.' },
};
// feat/tribetype: five kinds of group, each a full set of defaults (docs/TRIBE-TYPE-RESEARCH.md).
const MAINS = ['everyone', 'leads', 'nobody'];
const AIS = ['asks', 'hints'];
const role = (name, purpose, caps, color) => ({ name, purpose, caps, color });
const TYPES = {
  friends: { name: 'Friends', word: '', style: 'lead', main: 'everyone', ai: 'asks', words: { ...DEF_WORDS }, roles: [],
    line: 'Everyone can add to the main version. AI helpers ask first.' },
  studio: { name: 'Game studio', word: 'a game studio', style: 'lead', main: 'leads', ai: 'asks', words: { group: 'Studio', lead: 'Director', role: 'Role', checkin: 'Standup' },
    roles: [role('Programmer', 'Builds the game and adds work to the main version', ['repo.merge', 'tasks.triage'], '#38C6B1'), role('Artist', 'Makes the art, animation and the look', ['motion.edit', 'app.edit'], '#FF6F8E'),
      role('Designer', 'Shapes how the game plays and keeps the plan', ['tasks.triage', 'board.manage'], '#6C7CFF'), role('Tester', 'Plays every build and files bugs', ['tasks.triage'], '#FFB86B')],
    line: 'The director and programmers add to the main version. Other changes wait for an OK.' },
  class: { name: 'Class', word: 'a class', style: 'lead', main: 'leads', ai: 'hints', words: { group: 'Class', lead: 'Teacher', role: 'Role', checkin: 'Roll call' },
    roles: [role('Class helper', 'Helps classmates and keeps tasks tidy', ['tasks.triage', 'chat.moderate'], '#38C6B1')],
    line: 'The teacher OKs changes to the main version. AI helpers give hints only.' },
  company: { name: 'Company', word: 'a company', style: 'lead', main: 'leads', ai: 'asks', words: { group: 'Company', lead: 'CEO', role: 'Role', checkin: 'Standup' },
    roles: [role('Product', 'Decides what gets built next', ['tasks.triage', 'board.manage', 'settings.edit'], '#6C7CFF'), role('Engineering', 'Builds it and adds work to the main version', ['repo.merge', 'tasks.triage'], '#38C6B1'),
      role('Design', 'Owns the look of the website and app', ['site.edit', 'app.edit', 'motion.edit'], '#FF6F8E'), role('Marketing', 'Runs the website and the store page', ['site.edit', 'site.publish', 'launch.edit'], '#FFB86B')],
    line: 'Leads add to the main version. Each role looks after its own part.' },
  open: { name: 'Open project', word: 'an open project', style: 'open', main: 'nobody', ai: 'asks', words: { group: 'Project', lead: 'Maintainer', role: 'Role', checkin: 'Check-in' }, roles: [],
    line: 'Anyone can suggest a change. Every change needs an OK first.' },
};
const TYPE_IDS = Object.keys(TYPES);
const typeInfo = t => { const x = TYPES[t] || TYPES.friends; return { id: TYPES[t] ? t : 'friends', name: x.name, word: x.word, line: x.line, style: x.style, main: x.main, ai: x.ai, words: x.words, roles: x.roles.map(r => r.name) }; };
const RULE_TEXT = { one: 'One person who can', second: 'One person, and a second person agrees', council: 'The council agrees', all: 'Everyone agrees', lead: 'The lead only' };

module.exports = function groupstyle({ P, store, perms, getMembers, votes, bus, postChat, broadcast, str, id, now = () => Date.now() }) {
  const FILE = '.tribe/groupstyle.json';
  const CAPS = perms.CAPS, CAP = Object.fromEntries(CAPS.map(c => [c.id, c])), RANK = perms.RANK;
  const err = (status, msg) => Object.assign(new Error(msg), { status });
  let db = store.readJSON(FILE, null) || {};
  db.projects = db.projects && typeof db.projects === 'object' ? db.projects : {};
  db.permits = Array.isArray(db.permits) ? db.permits : [];
  const save = () => store.writeJSON(FILE, db);
  const member = mid => getMembers().find(m => m.id === mid) || null;
  const word = (v, n = 24) => String(v == null ? '' : v).replace(/[<>&"'`\\\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
  const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v) : d);
  const isPerson = m => !!m && m.role !== 'agent' && m.role !== 'spectator' && !m.guestUntil && !m.guest;
  const humans = pid => getMembers().filter(m => isPerson(m) && (!pid || P.canSee(m, pid)) && perms.actingRole(m, pid) !== 'spectator');
  const openCap = c => !!CAP[c] && !CAP[c].locked;

  // ---------- the stored style, always clean ----------
  function clean(x) {
    x = x && typeof x === 'object' ? x : {};
    const style = STYLES.includes(x.style) ? x.style : 'lead';
    const w = x.words && typeof x.words === 'object' ? x.words : {};
    const words = Object.fromEntries(Object.keys(DEF_WORDS).map(k => [k, word(w[k]) || DEF_WORDS[k]]));
    const c = x.council && typeof x.council === 'object' ? x.council : {};
    const council = { members: [...new Set((Array.isArray(c.members) ? c.members : []).map(String))].slice(0, 50), need: NEED.includes(c.need) ? c.need : 'majority',
      hours: Math.min(24 * 14, Math.max(1, Math.round(Number(c.hours) || 48))), tie: TIE.includes(c.tie) ? c.tie : 'fails' };
    const rules = {};
    if (x.rules && typeof x.rules === 'object') for (const [k, v] of Object.entries(x.rules)) if (openCap(k) && RULES.includes(v)) rules[k] = v;
    const seen = new Set();
    const roles = (Array.isArray(x.roles) ? x.roles : []).slice(0, 24).map(r => {
      r = r && typeof r === 'object' ? r : {};
      let rid = /^[a-z0-9-]{1,24}$/.test(r.id || '') ? r.id : 'r' + id(5).toLowerCase(); while (seen.has(rid)) rid = 'r' + id(5).toLowerCase(); seen.add(rid);
      return { id: rid, name: word(r.name, 40) || 'New role', color: hex(r.color, '#6C7CFF'), purpose: word(r.purpose, 160),
        caps: [...new Set((Array.isArray(r.caps) ? r.caps : []).filter(openCap))],   // a host-only row can never be ticked
        members: [...new Set((Array.isArray(r.members) ? r.members : []).map(String))].slice(0, 100) };
    });
    const type = TYPE_IDS.includes(x.type) ? x.type : 'friends';
    return { style, words, council, aiVotes: x.aiVotes === true, rules, roles, type, main: MAINS.includes(x.main) ? x.main : TYPES[type].main, ai: AIS.includes(x.ai) ? x.ai : TYPES[type].ai, ladder: LC.clean(x.ladder) };
  }
  const stored = pid => (pid && db.projects[pid]) || db.tribe || null;
  const get = pid => clean(stored(pid));
  const untouched = pid => !stored(pid);

  // ---------- the ladder (feat/permstyles) ----------
  // everyone in this project as the ladder sees them: acting role, custom roles, an AI helper's owner
  function lpeople(g, pid) {
    return getMembers().filter(m => !m.guestUntil && !m.guest && (!pid || P.canSee(m, pid))).map(m => {
      const r = m.role === 'agent' ? 'agent' : perms.actingRole(m, pid);
      return { id: m.id, name: m.name, color: m.color, role: r, roles: g.roles.filter(x => x.members.includes(m.id)).map(x => x.id), owner: m.owner || null };
    });
  }
  const ladderCap = (g, cap) => !!g.ladder && (ADD_CAPS.has(cap) || APPROVE_CAPS.has(cap));
  function lflags(g, m, pid) { const ps = lpeople(g, pid); const p = ps.find(x => x.id === m.id) || { id: m.id, name: m.name, role: m.role === 'agent' ? 'agent' : perms.actingRole(m, pid), roles: [], owner: m.owner }; return LC.flags(g.ladder, p, ps); }
  function lholds(g, m, cap, pid) {
    const f = lflags(g, m, pid);
    if (ADD_CAPS.has(cap)) return f.add;
    if (cap === 'members.invite') return f.approve || g.ladder.step === 'everyone';
    return f.approve;
  }
  // who decides a change someone can't make alone, and how many must say yes
  function lcount(g, pid) { return LC.count(g.ladder, lpeople(g, pid)); }
  // feat/permstyles: server/living.js asks this for "Ask to add": who decides, and the count when it takes more than one
  function decision(pid) {
    const g = get(pid); if (!g.ladder) return null;
    const ps = lpeople(g, pid), L = g.ladder;
    const approvers = LC.who(L, ps, L.step === 'vote' ? 'vote' : 'approve').map(p => p.id);
    const c = LC.count(L, ps);
    return { step: L.step, approvers: L.step === 'everyone' ? ps.filter(p => p.role !== 'agent' && p.role !== 'spectator').map(p => p.id) : approvers,
      count: c && (L.step === 'group' || L.step === 'vote') ? c : null, adds: me => !!me && LC.flags(L, ps.find(p => p.id === me.id) || { id: me.id, role: me.role === 'agent' ? 'agent' : perms.actingRole(me, pid), roles: [], owner: me.owner }, ps).add };
  }

  // ---------- rules ----------
  function ruleFor(g, cap) {
    if (!openCap(cap)) return 'lead';
    if (ladderCap(g, cap)) return g.ladder.step === 'group' || g.ladder.step === 'vote' ? 'council' : 'one';
    if (g.style === 'council') return COUNCIL_CAPS.includes(cap) ? 'council' : 'one';
    if (g.style === 'open') return SECOND_CAPS.includes(cap) ? 'second' : 'one';
    if (g.style === 'custom') return g.rules[cap] || 'one';
    return 'one';
  }
  const councilOf = (g, pid) => { const all = humans(pid), pick = all.filter(m => g.council.members.includes(m.id)); return pick.length ? pick : all; };
  const inRole = (g, mid, cap) => g.roles.some(r => r.members.includes(mid) && r.caps.includes(cap));
  // Does this person HOLD the capability here (before any "needs agreement" rule)?
  function holds(g, m, cap, pid, base) {
    if (ladderCap(g, cap)) return isPerson(m) && lholds(g, m, cap, pid);
    if (base) return true;
    if (!isPerson(m) || !openCap(cap)) return false;
    const r = perms.actingRole(m, pid); if (!r || r === 'spectator' || (pid && !P.canSee(m, pid))) return false;
    if (inRole(g, m.id, cap)) return true;
    if (g.style === 'open' && RANK[r] >= RANK.builder && !OPEN_KEEP.includes(cap)) return true;
    if (g.style === 'council' && cap !== 'roles.manage_admins' && councilOf(g, pid).some(x => x.id === m.id)) return true;
    return false;
  }
  const livePermits = () => { const t = now(), keep = db.permits.filter(p => p.until > t); if (keep.length !== db.permits.length) { db.permits = keep; save(); } return keep; };
  const hasPermit = (mid, cap, pid) => livePermits().some(p => p.member === mid && p.cap === cap && p.project === (pid || null));
  // perms.can() ends here. `base` is what the plain table says.
  function hook(m, cap, pid, base) {
    if (untouched(pid) && !db.permits.length) return base;   // existing tribes: exactly as before
    const g = get(pid), rule = ruleFor(g, cap);
    if (g.ladder && cap === 'group.decide' && m.role === 'host') return true;   // feat/permstyles: the computer's owner can always move the group to another step (they can reset it anyway)
    if (ladderCap(g, cap)) return (m.role === 'agent' ? lholds(g, m, cap, pid) : isPerson(m) && lholds(g, m, cap, pid)) || (isPerson(m) && hasPermit(m.id, cap, pid));
    if (m.role === 'agent') return rule === 'one' ? base : false;   // a helper never decides what the group decides together
    if (rule === 'lead') return base && RANK[perms.actingRole(m, pid)] >= RANK.admin;
    if (rule === 'one') return holds(g, m, cap, pid, base) || hasPermit(m.id, cap, pid);
    if (!isPerson(m)) return false;
    return hasPermit(m.id, cap, pid);
  }
  // ONE counting rule for everything a group votes on (chat votes, Board proposals, Ship it, high-risk approvals):
  // null = count the way each always did (every person, more than half); under a council = the council and its pass mark.
  function counting(pid) {
    if (untouched(pid)) return null;
    const g = get(pid);
    if (g.ladder) { const c = lcount(g, pid); return c ? { ids: c.ids, need: c.need, tie: 'fails', hours: g.council.hours, kind: c.kind, step: g.ladder.step } : null; }
    if (g.style !== 'council') return null;
    return { ids: councilOf(g, pid).map(m => m.id), need: g.council.need, tie: g.council.tie, hours: g.council.hours };
  }
  const styleOf = pid => { const g = get(pid); return { style: g.style, words: g.words, need: g.council.need, ...(g.ladder ? { step: g.ladder.step, shipMode: LC.PRESET[g.ladder.step].ship, decideText: LC.TEXT[g.ladder.step].name } : {}) }; };

  // ---------- who can do what here ----------
  function who(pid, me) {
    const g = get(pid), ppl = humans(pid);
    const rows = CAPS.map(c => {
      const rule = c.locked ? 'owner' : ruleFor(g, c.id);
      const holders = c.locked ? getMembers().filter(m => m.role === 'host') : ppl.filter(m => holds(g, m, c.id, pid, perms.allowed(c.id, perms.actingRole(m, pid))) && (rule !== 'lead' || RANK[perms.actingRole(m, pid)] >= RANK.admin));
      const deciders = rule === 'council' ? councilOf(g, pid) : rule === 'all' ? ppl : holders;
      return { id: c.id, group: c.group, label: PLAIN[c.id] || c.label, locked: !!c.locked, rule, ruleText: c.locked ? 'Only the computer’s owner' : ladderCap(g, c.id) ? (ADD_CAPS.has(c.id) || g.ladder.step === 'everyone' ? LADDER_RULE_TEXT[g.ladder.step] : g.ladder.step === 'vote' ? 'People with a vote' : g.ladder.step === 'group' ? 'An approver' : LADDER_RULE_TEXT[g.ladder.step]) : RULE_TEXT[rule],
        people: deciders.map(m => ({ id: m.id, name: m.name, color: m.color })), me: !!me && perms.can(me, c.id, pid), alone: rule === 'one' || rule === 'lead' || rule === 'owner' };
    });
    // Things the capability table doesn't gate today (see docs/ROLES-AND-PERMISSIONS.md).
    const every = ['Edit the website and its design', 'Write code and files in the project folder', 'Vote on proposals and chat votes', 'Ask for something to be decided'];
    return { rows, everyone: every.map(label => ({ label, ruleText: 'Anyone building here (not people who only watch)' })) };
  }
  function view(pid, me) {
    const g = get(pid);
    const mine = me ? livePermits().filter(p => p.member === me.id && p.project === (pid || null)).map(p => ({ cap: p.cap, label: PLAIN[p.cap] || p.cap, until: new Date(p.until).toISOString() })) : [];
    return { ...g, project: pid || null, channel: P.channelOf(pid || P.defaultId()), isDefault: untouched(pid), council: { ...g.council, people: councilOf(g, pid).map(m => ({ id: m.id, name: m.name, color: m.color })) },
      styles: STYLES.map(s => ({ id: s, ...STYLE_TEXT[s] })), wordChoices: WORDS, defaults: DEF_WORDS, ruleChoices: RULES.map(r => ({ id: r, text: RULE_TEXT[r] })),
      caps: CAPS.filter(c => !c.locked).map(c => ({ id: c.id, label: PLAIN[c.id] || c.label, rule: ruleFor(g, c.id), low: LOW_RISK.includes(c.id) })),
      people: humans(pid).map(m => ({ id: m.id, name: m.name, color: m.color })),
      type: get(null).type, typeInfo: typeInfo(get(null).type), types: TYPE_IDS.map(typeInfo),
      who: who(pid, me), permits: mine, can: { decide: !!me && perms.can(me, 'group.decide', pid), reset: !!me && me.role === 'host' }, decide: ladderView(g, pid) };
  }
  // feat/permstyles: what the ladder needs to draw (app/ui/decideladder.js); `step` is the closest one for an older setup
  function ladderView(g, pid) {
    const ps = lpeople(g, pid), near = LC.closest(g);
    const L = g.ladder || LC.fresh(near.step, { approvers: g.style === 'council' ? g.council.members : [], need: g.council.need === 'two' ? 2 : g.council.need === 'one' ? 1 : 'majority',
      helpers: g.roles.filter(r => r.caps.includes('repo.merge')).flatMap(r => r.members) });
    return { ladder: g.ladder, step: near.step, fineTuned: near.fineTuned, legacy: near.legacy, draft: L, line: LC.line(L, ps), people: ps.filter(p => p.role !== 'spectator').map(p => ({ id: p.id, name: p.name, color: p.color, role: p.role, roles: p.roles, owner: p.owner })),
      roles: g.roles.map(r => ({ id: r.id, name: r.name, color: r.color })), count: LC.count(L, ps) };
  }

  // ---------- changing it ----------
  // Only fields that are present change. Returns the cleaned style (not yet saved).
  function merged(pid, body) {
    const cur = get(pid), b = body && typeof body === 'object' ? body : {}, next = { ...cur };
    if (b.style !== undefined) { if (!STYLES.includes(b.style)) throw err(400, 'pick one lead, a council, open or your own roles'); next.style = b.style; }
    if (b.words && typeof b.words === 'object') next.words = { ...cur.words, ...b.words };
    if (b.council && typeof b.council === 'object') next.council = { ...cur.council, ...b.council };
    if (typeof b.aiVotes === 'boolean') next.aiVotes = b.aiVotes;
    if (b.rules && typeof b.rules === 'object') next.rules = { ...cur.rules, ...b.rules };
    if (Array.isArray(b.roles)) next.roles = b.roles;
    if (b.type !== undefined) { if (!TYPE_IDS.includes(b.type)) throw err(400, 'pick friends, studio, class, company or open'); next.type = b.type; }
    if (b.main !== undefined) { if (!MAINS.includes(b.main)) throw err(400, 'main: everyone, leads or nobody'); next.main = b.main; }
    if (b.ai !== undefined) { if (!AIS.includes(b.ai)) throw err(400, 'ai: asks or hints'); next.ai = b.ai; }
    // feat/permstyles: a ladder step sets style, council and main in one go; picking an older style by hand clears it
    if (b.ladder !== undefined) {
      const L = b.ladder === null ? null : LC.clean(b.ladder);
      if (b.ladder !== null && !L) throw err(400, 'pick one leader, leader and helpers, an approval group, a team vote or everyone');
      next.ladder = L;
      if (L) { const pre = LC.presetOf(L, lpeople({ ...cur, roles: next.roles || cur.roles }, pid)); next.style = pre.style; next.main = pre.main; if (pre.council) next.council = { ...next.council, ...pre.council }; }
    } else if (b.style !== undefined && b.style !== cur.style) next.ladder = null;
    const out = clean(next), ok = new Set(humans(pid).map(m => m.id)), anyone = new Set(getMembers().map(m => m.id));
    out.council.members = out.council.members.filter(x => ok.has(x));          // people only, in this project
    if (out.ladder) for (const k of ['helpers', 'approvers', 'novote']) out.ladder[k] = out.ladder[k].filter(x => ok.has(x));
    out.roles.forEach(r => { r.members = r.members.filter(x => anyone.has(x)); });
    return out;
  }
  function apply(pid, g, by, how) {
    if (pid) db.projects[pid] = g; else db.tribe = g;
    save();
    perms.audit(by, 'group.style', null, { style: g.style, step: g.ladder ? g.ladder.step : null, how: how || 'changed', project: pid || null });
    broadcast({ type: 'groupstyle', project: pid || null });
    return g;
  }
  function set(pid, me, body) {
    if (!me || me.role === 'agent') throw err(403, 'a person changes how the group decides');
    if (!perms.can(me, 'group.decide', pid)) throw err(403, 'changing how this group decides needs agreement here');
    return apply(pid, merged(pid, body), me);
  }
  function reset(pid, me) {
    if (!me || me.role !== 'host') throw err(403, 'only the computer’s owner can reset how the group decides');
    if (pid) delete db.projects[pid]; else delete db.tribe;
    db.permits = db.permits.filter(p => p.project !== (pid || null)); save();
    perms.audit(me, 'group.style', null, { style: 'lead', how: 'reset', project: pid || null });
    broadcast({ type: 'groupstyle', project: pid || null });
    return get(pid);
  }

  // ---------- what kind of group (feat/tribetype) ----------
  // The whole set in one go. Roles that came from the previous kind are swapped for the new kind's; roles people made stay.
  function presetOf(type, cur) {
    const t = TYPES[type]; if (!t) throw err(400, 'pick friends, studio, class, company or open');
    const old = new Set(((TYPES[cur.type] || TYPES.friends).roles).map(r => r.name));
    const keep = cur.roles.filter(r => !old.has(r.name) || r.members.length);
    const have = new Set(keep.map(r => r.name));
    return { type, style: t.style, main: t.main, ai: t.ai, words: { ...t.words }, roles: [...keep, ...t.roles.filter(r => !have.has(r.name)).map(r => ({ ...r, members: [] }))], ladder: LC.forType(type) };   // feat/permstyles: each kind picks its step
  }
  // names: optional [{ from, name }] from the create sheet's Customize › Roles: renames of the kind's roles, and new ones
  function setType(me, type, names, ladder) {
    if (!me || me.role === 'agent') throw err(403, 'a person picks what kind of group this is');
    if (!perms.can(me, 'group.decide', null)) throw err(403, 'changing what kind of group this is needs agreement here');
    const next = presetOf(String(type || ''), get(null));
    if (Array.isArray(names)) {
      for (const n of names.slice(0, 24)) {
        const name = word(n && n.name, 40), from = word(n && n.from, 40); if (!name) continue;
        const have = from && next.roles.find(r => r.name === from);
        if (have) have.name = name; else if (!next.roles.some(r => r.name === name)) next.roles.push({ name, purpose: '', caps: [], color: '#6C7CFF', members: [] });
      }
    }
    if (ladder && typeof ladder === 'object' && LC.clean(ladder)) next.ladder = ladder;   // the create sheet's Customize › Who decides
    return apply(null, merged(null, next), me, 'type ' + type);
  }
  const type = () => get(null).type;
  // One line for AI helpers (server/mcp.js instructions): a class asks them for hints, not finished work.
  const aiNote = pid => (get(pid || null).ai === 'hints' ? ` This group is ${typeInfo(get(null).type).word || 'learning'}: give hints, explanations and small examples, and let the people write the work themselves unless their ${get(null).words.lead.toLowerCase()} asks you to.` : '');

  // ---------- Ask them ----------
  function deciders(g, me, cap, pid) {
    const rule = ruleFor(g, cap), ppl = humans(pid);
    if (ladderCap(g, cap)) {
      const c = lcount(g, pid);
      if (rule === 'council' && c) return { rule, list: ppl.filter(m => c.ids.includes(m.id) && m.id !== me.id), need: c.need };
      return { rule, list: ppl.filter(m => m.id !== me.id && lholds(g, m, APPROVE_CAPS.has(cap) ? cap : 'approvals.approve', pid)), need: 'one' };
    }
    if (rule === 'council') return { rule, list: councilOf(g, pid), need: g.council.need };
    if (rule === 'all') return { rule, list: ppl, need: 'all' };
    const holders = ppl.filter(m => m.id !== me.id && holds(g, m, cap, pid, perms.allowed(cap, perms.actingRole(m, pid))) && (rule !== 'lead' || RANK[perms.actingRole(m, pid)] >= RANK.admin));
    if (rule === 'second' && holds(g, me, cap, pid, perms.allowed(cap, perms.actingRole(me, pid)))) return { rule, list: ppl.filter(m => m.id !== me.id), need: 'one' };
    return { rule, list: holders, need: 'one' };
  }
  function ask(pid, me, body) {
    const b = body && typeof body === 'object' ? body : {};
    if (!me || me.role === 'agent') throw err(403, 'AI helpers ask through approvals; a person asks here');
    if (!isPerson(me) || (pid && !P.canSee(me, pid)) || perms.actingRole(me, pid) === 'spectator') throw err(403, 'people who only watch can’t ask for this');
    const cap = b.change ? 'group.decide' : String(b.cap || '');
    if (!CAP[cap]) throw err(400, 'unknown thing to ask for');
    if (CAP[cap].locked) throw err(403, 'only the computer’s owner can do that; it can’t be handed out');
    const g = get(pid);
    const change = b.change ? merged(pid, b.change) : null;   // checked now, so a passed vote can't carry anything unclean
    if (!change && perms.can(me, cap, pid)) throw err(409, 'you can already do this');
    const d = deciders(g, me, cap, pid);
    if (!d.list.length) throw err(409, 'Nobody else here can decide this yet. Invite someone, or ask the computer’s owner.');
    const ch = P.channelOf(pid || P.defaultId());
    const dup = P.inProject(pid || P.defaultId(), () => votes.list(ch, 80)).find(v => v.status === 'open' && v.council && v.council.ask && v.council.ask.by === me.id && v.council.ask.cap === cap);
    if (dup) throw err(409, 'you already asked; it is waiting for an answer');
    const what = change ? `change how this group decides to “${change.ladder ? LC.TEXT[change.ladder.step].name : STYLE_TEXT[change.style].name}”` : (PLAIN[cap] || cap).replace(/^./, c => c.toLowerCase());
    const note = str(b.note, 300);
    const q = `${me.name} asks to ${what}${note ? `: ${note}` : ''}`.slice(0, 200);
    const ai = g.aiVotes && !change && LOW_RISK.includes(cap);
    const msg = P.inProject(pid || P.defaultId(), () => votes.create(ch, me, { question: q, minutes: g.council.hours * 60 }, {
      electorate: d.list.map(m => m.id), need: d.need, tie: d.rule === 'council' ? g.council.tie : 'fails', ai, rule: d.rule, ask: { by: me.id, cap, project: pid || null, change } }));
    if (bus) bus.notify({ type: 'ask', priority: 'normal', to: d.list.map(m => m.id).filter(x => x !== me.id), from: me.id, title: `${me.name} is asking`, body: q, view: 'chat', ref: msg.id, project: pid || undefined });
    return { message: msg, deciders: d.list.map(m => m.name), need: d.need, rule: d.rule };
  }
  // votes.js calls this when a vote with a fixed list of deciders closes.
  function decided(m) {
    const c = m && m.vote && m.vote.council, a = c && c.ask; if (!a || m.vote.status !== 'passed') return;
    const who2 = member(a.by); if (!who2 || !isPerson(who2)) return;
    const pid = a.project || null;
    if (a.change) { apply(pid, merged(pid, a.change), who2, 'vote ' + m.id); return; }
    if (!openCap(a.cap)) return;
    db.permits = livePermits().filter(p => !(p.member === a.by && p.cap === a.cap && p.project === pid));
    db.permits.push({ id: 'pm' + id(6), member: a.by, cap: a.cap, project: pid, until: now() + PERMIT_MS, vote: m.id }); save();
    perms.audit(who2, 'group.permit', who2, { cap: a.cap, vote: m.id, project: pid });
    if (bus) bus.notify({ type: 'ask', priority: 'normal', to: [a.by], from: 'tribecode', title: 'They said yes', body: `You can ${(PLAIN[a.cap] || a.cap).replace(/^./, x => x.toLowerCase())} for the next day.`, view: 'chat', ref: m.id, project: pid || undefined });
    broadcast({ type: 'groupstyle', project: pid });
  }
  // For a refusal: who could do it, so the app can offer "Ask them".
  function need(me, cap, pid) {
    if (!me || !CAP[cap]) return null;
    if (CAP[cap].locked) return { cap, label: PLAIN[cap] || cap, locked: true, who: getMembers().filter(m => m.role === 'host').map(m => m.name), rule: 'owner', ask: false };
    const g = get(pid), d = me.role === 'agent' ? { rule: ruleFor(g, cap), list: [] } : deciders(g, me, cap, pid);
    return { cap, label: PLAIN[cap] || cap, rule: d.rule, ruleText: RULE_TEXT[d.rule], who: d.list.map(m => m.name).slice(0, 8), ask: me.role !== 'agent' && isPerson(me) && d.list.length > 0 };
  }

  async function route(req, res, { m, b, c, me, readBody, send, fail }) {
    const pid = P.current() || null;
    try {
      if (!b && m === 'GET') return send(res, 200, view(pid, me));
      if (me.role === 'agent') return fail(res, 403, 'a person changes how the group decides');
      if (!b && m === 'PUT') { const body = await readBody(req, 64 * 1024); set(pid, me, body); return send(res, 200, view(pid, me)); }
      if (b === 'type' && m === 'POST') { const body = await readBody(req, 4 * 1024); setType(me, body && body.type, body && body.roles, body && body.ladder); return send(res, 200, view(pid, me)); }
      if (b === 'reset' && m === 'POST') { reset(pid, me); return send(res, 200, view(pid, me)); }
      if (b === 'ask' && m === 'POST') { const out = ask(pid, me, await readBody(req, 64 * 1024)); return send(res, 200, { ok: true, vote: out.message.id, channel: P.channelOf(pid || P.defaultId()), deciders: out.deciders, need: out.need, rule: out.rule }); }
      if (b === 'roles') {
        if (!perms.can(me, 'group.decide', pid)) return fail(res, 403, 'changing roles needs agreement here');
        const g = get(pid), body = m === 'DELETE' ? {} : await readBody(req, 16 * 1024);
        if (m === 'POST' && !c) { if (g.roles.length >= 24) return fail(res, 400, 'up to 24 roles'); if (!word(body.name, 40)) return fail(res, 400, 'give the role a name'); set(pid, me, { roles: [...g.roles, { ...body, id: undefined }] }); return send(res, 200, view(pid, me)); }
        const i = g.roles.findIndex(r => r.id === c); if (i < 0) return fail(res, 404, 'role not found');
        if (m === 'PUT') { g.roles[i] = { ...g.roles[i], ...body, id: g.roles[i].id }; set(pid, me, { roles: g.roles }); return send(res, 200, view(pid, me)); }
        if (m === 'DELETE') { g.roles.splice(i, 1); set(pid, me, { roles: g.roles }); return send(res, 200, view(pid, me)); }
      }
    } catch (e) { if (e.status) return fail(res, e.status, e.message); throw e; }
    return null;
  }

  // feat/cowork-editors (server/changereq.js): who decides a change this person can't make alone, as ids
  function decidersFor(pid, me, cap) {
    if (!me || !openCap(cap)) return { rule: 'owner', ids: getMembers().filter(m => m.role === 'host').map(m => m.id), need: 'one' };
    const d = deciders(get(pid), me, cap, pid);
    const list = d.rule === 'council' || d.rule === 'all' || !perms.gateOk ? d.list : d.list.filter(m => perms.gateOk(m, cap, pid));   // feat/studioai: under "Leads and admins", the leads decide design changes
    return { rule: d.rule, ids: list.map(m => m.id), need: d.need };
  }
  return { decision, ladderOf: pid => get(pid).ladder, type, typeInfo: () => typeInfo(type()), mainRule: pid => get(pid || null).main, aiNote, setType, TYPES: TYPE_IDS, decidersFor, counting, get, view, who, hook, styleOf, set, reset, ask, decided, need, route, ruleFor: (pid, cap) => ruleFor(get(pid), cap), PLAIN, STYLES, WORDS, DEF_WORDS };
};

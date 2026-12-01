// Who decides here: the one ordered ladder (feat/permstyles). Pure logic, shared by the server (server/groupstyle.js)
// and the browser (decideladder.js), so the "What this means" line and the counts never disagree.
//
//   1 one        One leader decides everything; everyone else suggests (their changes become "Ask to add").
//   2 helpers    The leader picks helpers; any one of them can approve or add directly.
//   3 group      A named group of approvers; a change needs N of them (1, 2 or more than half of the group).
//   4 vote       People with a vote decide by vote (more than half, two thirds or everyone). The rest suggest.
//   5 everyone   Anyone adds directly; every change has Undo and shows in History.
//
// It is not a fourth system. Each step only sets the existing pieces in one go (presetOf): groupstyle's style and
// council, the default main-version rule (living.js `main`), the go-live mode (ship.js) and who counts (counting()).
// Per-role toggles ("Fine-tune"): add · approve · vote · suggest, keyed 'r:<base role>', 'c:<custom role id>' or
// 'p:<person id>'. A person's own toggle wins over a role's; a role saying yes wins over a role saying no.
// AI helpers never vote or approve; outside Everyone they always suggest.
//
// A person here: { id, name, role (acting role: host|admin|mod|builder|spectator|agent), roles: [custom role ids] }.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TribeLadderCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const STEPS = ['one', 'helpers', 'group', 'vote', 'everyone'];
  const NEEDS = [1, 2, 'majority'];
  const PASSES = ['majority', 'two-thirds', 'all'];
  const FLAGS = ['add', 'approve', 'vote', 'suggest'];
  const TEXT = {
    one: { name: 'One leader', line: 'One person decides everything. Everyone else suggests.', fits: 'Good for a class or a solo creator.' },
    helpers: { name: 'Leader + helpers', line: 'The leader picks helpers. Any one of them can approve or add directly.', fits: 'Good for a studio.' },
    group: { name: 'Approval group', line: 'A named group of approvers. A change needs some of them to say yes.', fits: 'Good for a company or an open project.' },
    vote: { name: 'Team vote', line: 'People with a vote decide by vote. Others suggest, comment and react.', fits: 'Good for a club or a co-op.' },
    everyone: { name: 'Everyone', line: 'Anyone adds directly. Every change has Undo and shows in History.', fits: 'Good for friends.' },
  };
  const FLAG_TEXT = { add: 'Can add directly', approve: 'Can approve', vote: 'Can vote', suggest: 'Can suggest' };
  const NEED_TEXT = { 1: 'Any 1', 2: 'Any 2', majority: 'More than half' };
  const PASS_TEXT = { majority: 'More than half', 'two-thirds': 'Two thirds', all: 'Everyone' };
  // the existing pieces each step sets (server/groupstyle.js style, server/living.js main, server/ship.js mode)
  const PRESET = {
    one: { style: 'lead', main: 'leads', ship: 'host' },
    helpers: { style: 'lead', main: 'leads', ship: 'host' },
    group: { style: 'council', main: 'nobody', ship: 'majority' },
    vote: { style: 'council', main: 'nobody', ship: 'majority' },
    everyone: { style: 'open', main: 'everyone', ship: 'majority' },
  };
  // what kind of group picks which step (server/groupstyle.js TYPES)
  const TYPE_STEP = { friends: { step: 'everyone' }, studio: { step: 'helpers' }, class: { step: 'one' }, company: { step: 'helpers' }, open: { step: 'group', need: 2 } };

  const ids = v => [...new Set((Array.isArray(v) ? v : []).map(String).filter(x => /^[\w:-]{1,64}$/.test(x)))].slice(0, 100);
  function clean(x) {
    if (!x || typeof x !== 'object' || !STEPS.includes(x.step)) return null;
    const need = NEEDS.includes(x.need) ? x.need : NEEDS.includes(Number(x.need)) ? Number(x.need) : 'majority';
    const fine = {};
    if (x.fine && typeof x.fine === 'object') for (const [k, v] of Object.entries(x.fine).slice(0, 200)) {
      if (!/^(r|c|p):[\w-]{1,64}$/.test(k) || !v || typeof v !== 'object') continue;
      const f = {}; for (const fl of FLAGS) if (typeof v[fl] === 'boolean') f[fl] = v[fl];
      if (Object.keys(f).length) fine[k] = f;
    }
    return { step: x.step, helpers: ids(x.helpers), approvers: ids(x.approvers), need, novote: ids(x.novote), pass: PASSES.includes(x.pass) ? x.pass : 'majority', fine };
  }
  const fresh = (step, o = {}) => clean({ step, ...o });
  const forType = t => fresh((TYPE_STEP[t] || TYPE_STEP.friends).step, TYPE_STEP[t] || {});
  const isPerson = p => !!p && p.role !== 'agent' && p.role !== 'spectator';
  const isLeader = p => !!p && (p.role === 'host' || p.role === 'admin');
  const leaders = people => people.filter(p => isPerson(p) && isLeader(p));

  // ---------- one person's four answers ----------
  function base(L, p, people) {
    const off = { add: false, approve: false, vote: false, suggest: true };
    if (!isPerson(p)) return { ...off, suggest: p && p.role === 'agent' };
    const all = { add: true, approve: true, vote: true, suggest: true };
    switch (L.step) {
      case 'one': return isLeader(p) ? all : off;
      case 'helpers': return isLeader(p) || L.helpers.includes(p.id) ? all : off;
      case 'group': { const g = groupIds(L, people); return g.includes(p.id) ? { ...off, approve: true, vote: true } : off; }
      case 'vote': return L.novote.includes(p.id) ? off : { ...off, approve: true, vote: true };
      default: return all;
    }
  }
  // the approval group as chosen, or the leaders when nobody is picked yet
  function groupIds(L, people) {
    const here = new Set(people.filter(isPerson).map(p => p.id));
    const pick = L.approvers.filter(x => here.has(x));
    return pick.length ? pick : leaders(people).map(p => p.id);
  }
  function flags(L, p, people = []) {
    const b = base(L, p, people);
    if (!p || p.role === 'agent') return { add: L.step === 'everyone' && !!(p && p.owner), approve: false, vote: false, suggest: true };   // AI helpers never vote or approve
    if (!isPerson(p)) return b;
    const locked = (L.step === 'one' || L.step === 'helpers') && isLeader(p);   // the leader keeps the final say
    const out = { ...b };
    const keys = [`r:${p.role}`, ...(p.roles || []).map(r => `c:${r}`)];
    for (const fl of FLAGS) {
      const own = L.fine[`p:${p.id}`] && L.fine[`p:${p.id}`][fl];
      const rs = keys.map(k => L.fine[k] && L.fine[k][fl]).filter(v => typeof v === 'boolean');
      const v = typeof own === 'boolean' ? own : rs.includes(true) ? true : rs.includes(false) ? false : undefined;
      if (typeof v === 'boolean' && !(locked && !v)) out[fl] = v;
    }
    return out;
  }
  const who = (L, people, fl) => people.filter(p => isPerson(p) && flags(L, p, people)[fl]);

  // ---------- counting ----------
  const needKey = n => (n === 1 ? 'one' : n === 2 ? 'two' : 'majority');
  const passMark = (need, n) => (need === 'all' ? n : need === 'two' ? Math.min(2, n) : need === 'one' ? Math.min(1, n) : need === 'two-thirds' ? Math.ceil((2 * n) / 3) : Math.floor(n / 2) + 1);
  // who counts and how many must say yes; null under Everyone (the old count: every person, more than half)
  function count(L, people) {
    if (!L || L.step === 'everyone') return null;
    if (L.step === 'vote') return { ids: who(L, people, 'vote').map(p => p.id), need: L.pass, kind: 'vote' };
    if (L.step === 'group') return { ids: who(L, people, 'approve').map(p => p.id), need: needKey(L.need), kind: 'approve' };
    return { ids: who(L, people, 'approve').map(p => p.id), need: 'one', kind: 'approve' };
  }
  // "1 of 2 approvals" / "3 of 5 votes · passes at 3"
  function progress(t, kind) {
    if (!t) return '';
    if (kind === 'vote') return `${t.yes} of ${t.of} vote${t.of === 1 ? '' : 's'} · passes at ${t.needed}`;
    return `${t.yes} of ${t.needed} approval${t.needed === 1 ? '' : 's'}`;
  }

  // ---------- the closest step for a setup made before the ladder ----------
  // g: the stored group style { style, main, council, roles, rules }
  function closest(g) {
    g = g || {};
    if (g.ladder && STEPS.includes(g.ladder.step)) return { step: g.ladder.step, fineTuned: !!(g.ladder.fine && Object.keys(g.ladder.fine).length), legacy: false };
    const roles = Array.isArray(g.roles) ? g.roles : [];
    const merge = roles.some(r => (r.members || []).length && (r.caps || []).includes('repo.merge'));
    let step;
    if (g.style === 'council') step = 'group';
    else if (g.style === 'open') step = 'everyone';
    else if (g.style === 'custom') step = merge ? 'helpers' : 'one';
    else step = g.main === 'everyone' || !g.main ? 'everyone' : merge ? 'helpers' : 'one';
    const fineTuned = g.style === 'custom' || roles.some(r => (r.members || []).length) || (g.style === 'council' && g.council && g.council.need === 'all');
    return { step, fineTuned, legacy: true };
  }

  // ---------- "What this means" ----------
  const first = n => String(n || '').trim().split(/\s+/)[0] || 'Someone';
  function names(list) {
    const n = list.map(p => first(p.name));
    if (!n.length) return '';
    if (n.length === 1) return n[0];
    if (n.length === 2) return `${n[0]} and ${n[1]}`;
    if (n.length === 3) return `${n[0]}, ${n[1]} and ${n[2]}`;
    return `${n[0]}, ${n[1]} and ${n.length - 2} others`;
  }
  function line(L, people) {
    if (!L) return '';
    if (L.step === 'everyone') return 'Anyone adds directly. Every change has Undo and shows in History.';
    if (L.step === 'vote') {
      const v = who(L, people, 'vote'), n = v.length;
      if (!n) return 'Nobody has a vote yet. Turn on a vote for at least one person.';
      const mark = passMark(L.pass, n);
      const rest = people.filter(p => isPerson(p) && !v.includes(p)).length;
      return `${names(v)} can vote. A change passes with ${mark} of ${n} yes. ${rest ? 'Others can suggest, comment and react.' : 'Anyone can suggest.'}`;
    }
    const a = who(L, people, 'approve');
    if (!a.length) return 'Nobody can approve yet. Pick at least one person.';
    if (L.step === 'group') {
      const mark = passMark(needKey(L.need), a.length);
      return `${names(a)} can approve. A change needs ${mark} of them. Anyone can suggest.`;
    }
    if (L.step === 'one') return `${names(a)} ${a.length === 1 && a[0].name !== 'You' ? 'decides' : 'decide'}. Anyone can suggest.`;
    return `${names(a)} can add and approve. Anyone can suggest.`;
  }

  // ---------- one row per person or role for Fine-tune ----------
  function rows(L, people, customRoles = []) {
    const out = [];
    const baseRoles = [['admin', 'Admins'], ['mod', 'Mods'], ['builder', 'Builders']];
    for (const [r, label] of baseRoles) {
      const ps = people.filter(p => isPerson(p) && p.role === r);
      if (!ps.length) continue;
      out.push({ key: `r:${r}`, label, kind: 'role', count: ps.length, flags: agree(L, ps, people) });
    }
    for (const c of customRoles) {
      const ps = people.filter(p => isPerson(p) && (p.roles || []).includes(c.id));
      out.push({ key: `c:${c.id}`, label: c.name, kind: 'role', count: ps.length, color: c.color, flags: ps.length ? agree(L, ps, people) : { ...base(L, { role: 'builder', id: '' }, people) } });
    }
    for (const p of people.filter(isPerson)) out.push({ key: `p:${p.id}`, label: p.name, kind: 'person', id: p.id, leader: isLeader(p), locked: (L.step === 'one' || L.step === 'helpers') && isLeader(p), flags: flags(L, p, people) });
    return out;
  }
  const agree = (L, ps, people) => Object.fromEntries(FLAGS.map(fl => [fl, ps.every(p => flags(L, p, people)[fl])]));

  // ---------- the pieces a step sets ----------
  // returns the parts of the stored group style to change: { style, main, council: { members, need }, ship }
  function presetOf(L, people) {
    const P = PRESET[L.step];
    const c = count(L, people);
    const council = L.step === 'group' ? { members: c.ids, need: needKey(L.need) } : L.step === 'vote' ? { members: c.ids, need: L.pass } : null;
    return { style: P.style, main: P.main, ship: P.ship, council };
  }

  return { STEPS, NEEDS, PASSES, FLAGS, TEXT, FLAG_TEXT, NEED_TEXT, PASS_TEXT, PRESET, TYPE_STEP, clean, fresh, forType, flags, who, count, passMark, needKey, progress, closest, line, rows, presetOf, groupIds, isLeader, names };
});

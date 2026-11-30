// Agent profiles (feat/p15-agents-chat): each person's AI agents show up in chat as themselves, with a profile their
// owner controls: a name ("Maya's Claude" -> "Pixel"), a picture (an uploaded image, the office character, or a
// monogram), a short role label ("Level designer"), a chat colour, a short bio, and which channels it may speak in.
// Only the owner (and the host or an admin) edits it. An agent may SUGGEST a new name, role or bio (MCP
// agent_profile_set); the owner says yes or no in the profile sheet before anything changes.
// Names are unique across people and agents, and nobody can be called "Flint" (the built-in guide) or TribeCode.
//
// HTTP
//   GET   /api/agentprofile                 -> { agents: [view] }               the agents you can see (yours first)
//   GET   /api/agentprofile/<id>            -> { profile: view }
//   PATCH /api/agentprofile/<id>            { name?, role?, color?, bio?, channels?, avatar?, icon? } -> { profile }  owner / lead
//                                           avatar 'icon' + icon: one of ICONS (a stroke icon on its colour)
//   POST  /api/agentprofile/<id>/photo      { image: dataURL, still? }       -> { profile }  (resized in the browser)
//   POST  /api/agentprofile/<id>/pending    { accept: true|false }          -> { profile }  owner / lead
// Storage: .tribe/agent-profiles.json (role, bio, channels, avatar kind, pending). Name and colour live on the member
// record (so the office, lists and mentions follow); the picture is kept by server/profiles.js (.tribe/avatars).
'use strict';

const FILE = '.tribe/agent-profiles.json';
const RESERVED = ['flint', 'tribecode', 'local brain', 'brain', 'ai', 'everyone', 'here', 'agents', 'general', 'secretary'];
const AVATARS = ['mono', 'office', 'photo', 'icon'];
// feat/betajoin: a stroke icon on its chat colour (app/ui/icons.js names), picked in the invite sheet (aisetup.js).
const ICONS = ['spark', 'bolt', 'code', 'quill', 'palette', 'flame', 'globe', 'wrench', 'book', 'moon'];
const LIM = { name: 32, role: 32, bio: 200, channels: 24 };
const DARK = '#1E242D', LIGHT = '#FFFFFF', MIN_DARK = 2;   // chat bubbles; a colour under 2:1 on the dark bubble is refused

const err = (status, msg) => Object.assign(new Error(msg), { status });
const clean = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001F\u007F‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const norm = s => String(s || '').toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
const tok = s => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
function rgb(h) { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '')); if (!m) return null; const n = parseInt(m[1], 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
function lum(c) { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); }
function contrast(a, b) { const x = rgb(a), y = rgb(b); if (!x || !y) return 0; const l1 = lum(x), l2 = lum(y); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); }

module.exports = function agentProf({ store, getMembers, saveMembers, pushPresence, profiles, perms, P, chans, postChat, dms, broadcast = () => {} }) {
  let db = store.readJSON(FILE, {}) || {};
  const save = () => store.writeJSON(FILE, db);
  const member = id => getMembers().find(m => m.id === id) || null;
  const isAgent = m => !!m && m.role === 'agent';
  const raw = id => (db[id] = db[id] || {});
  const lead = me => !!me && (me.role === 'host' || (perms && perms.atLeast && perms.atLeast(me, 'admin')));
  const canEdit = (me, ag) => !!me && isAgent(ag) && me.role !== 'agent' && me.role !== 'spectator' && (ag.owner === me.id || lead(me));
  const ownerName = ag => (member(ag.owner) || {}).name || '';

  // A name nobody else has (people or agents), and not a reserved one. exceptId: the one being renamed.
  function nameProblem(name, exceptId) {
    const n = norm(name);
    if (n.length < 2) return 'Give it a name of at least 2 letters.';
    if (RESERVED.includes(n) || RESERVED.includes(tok(name))) return `"${clean(name, 32)}" is taken by TribeCode. Pick another name.`;
    const t = tok(name);
    const clash = getMembers().find(m => m.id !== exceptId && !(m.invited && m.removed) && (norm(m.name) === n || (t && tok(m.name) === t)));
    if (clash) return isAgent(clash) ? 'Another AI helper already has that name.' : 'A person in the tribe has that name. Agents can\'t take a person\'s name.';
    return null;
  }
  // For people renaming themselves: they can't take an agent's name or a reserved one.
  function takenForPerson(name, personId) {
    const n = norm(name); if (!n) return null;
    if (RESERVED.slice(0, 3).includes(n)) return `"${clean(name, 32)}" is taken by TribeCode. Pick another name.`;
    const clash = getMembers().find(m => m.id !== personId && isAgent(m) && norm(m.name) === n);
    return clash ? 'An AI helper already has that name.' : null;
  }

  function avatarKind(id) {
    const p = db[id] || {}, b = profiles && profiles.brief ? profiles.brief(id) : null;
    if (p.avatar === 'photo' && !(b && b.avatar && b.avatar.kind === 'photo')) return 'mono';
    return AVATARS.includes(p.avatar) ? p.avatar : (b && b.avatar && b.avatar.kind === 'photo' ? 'photo' : 'mono');
  }
  // What rides along with presence for every viewer (chat rendering reads it).
  function pub(id) {
    const p = db[id] || {};
    return { agentProfile: { role: p.role || '', bio: p.bio || '', avatar: avatarKind(id), icon: ICONS.includes(p.icon) ? p.icon : '', channels: p.channels || [], named: !!p.named, ...(p.pending ? { pending: true } : {}) } };
  }
  function view(me, ag) {
    const p = db[ag.id] || {};
    return { id: ag.id, name: ag.name, color: ag.color || '#38C6B1', owner: ag.owner || null, ownerName: ownerName(ag), role: p.role || '', bio: p.bio || '',
      avatar: avatarKind(ag.id), icon: ICONS.includes(p.icon) ? p.icon : '', icons: ICONS, photo: (() => { const b = profiles && profiles.brief ? profiles.brief(ag.id) : null; return b && b.avatar && b.avatar.kind === 'photo' ? b.avatar : null; })(),
      channels: p.channels || [], named: !!p.named, canEdit: canEdit(me, ag), mine: !!me && ag.owner === me.id,
      pending: p.pending && canEdit(me, ag) ? p.pending : null, contrast: { dark: +contrast(ag.color || '#38C6B1', DARK).toFixed(2), light: +contrast(ag.color || '#38C6B1', LIGHT).toFixed(2) } };
  }

  // ---------- edits ----------
  function apply(ag, body, { suggestOnly = false } = {}) {
    const p = raw(ag.id); let renamed = false, member_ = false;
    if ('name' in body && body.name != null) {
      const name = clean(body.name, LIM.name); const bad = nameProblem(name, ag.id); if (bad) throw err(409, bad);
      if (name !== ag.name) { ag.name = name; ag.customName = true; p.named = true; renamed = true; member_ = true; }   // customName: a new key keeps it (inviteagent.js)
    }
    if ('color' in body && body.color != null) {
      const c = String(body.color).trim(); if (!/^#[0-9a-f]{6}$/i.test(c)) throw err(400, 'Pick a colour, or type one like #38C6B1.');
      if (contrast(c, DARK) < MIN_DARK) throw err(400, 'That colour is too dark to read in chat. Pick a lighter one.');
      ag.color = c.toUpperCase(); member_ = true;
    }
    if ('role' in body) { const v = clean(body.role, LIM.role); v ? p.role = v : delete p.role; }
    if ('bio' in body) { const v = clean(body.bio, LIM.bio); v ? p.bio = v : delete p.bio; }
    if (!suggestOnly && 'channels' in body) {
      if (!Array.isArray(body.channels)) throw err(400, 'channels is a list');
      const out = [...new Set(body.channels.map(x => String(x || '').replace(/^#/, '')).filter(x => x === 'general' || (chans && chans.isCustom(x))))].slice(0, LIM.channels);
      out.length ? p.channels = out : delete p.channels;
    }
    if (!suggestOnly && 'avatar' in body) {
      const k = String(body.avatar || 'mono'); if (!AVATARS.includes(k)) throw err(400, 'avatar is mono, office, photo or icon');
      if (k === 'icon') { const ic = String(body.icon || p.icon || ''); if (!ICONS.includes(ic)) throw err(400, 'Pick one of the icons shown.'); p.icon = ic; }
      if (k === 'photo') { const b = profiles.brief(ag.id); if (!(b && b.avatar && b.avatar.kind === 'photo')) throw err(400, 'Upload a picture first.'); }
      else if (profiles.setAvatar) { const b = profiles.brief(ag.id); if (b && b.avatar) profiles.setAvatar(ag, { kind: 'initials' }); }   // the chat shows the monogram or the office face
      p.avatar = k;
    }
    p.updated = new Date().toISOString();
    save(); if (member_) saveMembers();
    pushPresence(); broadcast({ type: 'agent-profile', id: ag.id });
    return { renamed };
  }
  function suggest(ag, body) {
    const s = {};
    if (body.name) { const n = clean(body.name, LIM.name); const bad = nameProblem(n, ag.id); if (bad) throw err(409, bad); if (n !== ag.name) s.name = n; }
    if (typeof body.role === 'string') s.role = clean(body.role, LIM.role);
    if (typeof body.bio === 'string') s.bio = clean(body.bio, LIM.bio);
    if (!Object.keys(s).length) throw err(400, 'Suggest a name, role or bio.');
    raw(ag.id).pending = { ...s, at: new Date().toISOString() }; save(); pushPresence();
    if (ag.owner && postChat && dms) {
      const bits = [s.name && `name "${s.name}"`, s.role && `role "${s.role}"`, s.bio && 'a new bio'].filter(Boolean).join(', ');
      try { postChat(dms.nameFor(ag.owner, ag.id), ag.id, `I'd like a new profile: ${bits}. Nothing changes until you say yes: tap my name and open my profile.`, { aside: 'profile' }); } catch {}
    }
    return raw(ag.id).pending;
  }
  function decide(ag, accept) {
    const p = raw(ag.id), s = p.pending; if (!s) throw err(404, 'Nothing is waiting.');
    delete p.pending;
    if (accept) apply(ag, { ...(s.name ? { name: s.name } : {}), ...('role' in s ? { role: s.role } : {}), ...('bio' in s ? { bio: s.bio } : {}) });
    else { save(); pushPresence(); }
  }
  // feat/agentyoke: the agent keeps its own profile current. Role, bio and colour change at once when its person allows
  // it (server/agentyoke.js keeps a note with Undo); a new name still waits for their yes. setAvatarKind / restoreFields
  // are what Undo uses.
  let yoke = null;
  function setAvatarKind(ag, kind, icon) {
    const p = raw(ag.id); if (!AVATARS.includes(kind)) kind = 'mono';
    if (kind === 'icon') { if (ICONS.includes(icon)) p.icon = icon; else kind = 'mono'; }
    if (kind !== 'photo' && profiles && profiles.setAvatar) { const b = profiles.brief(ag.id); if (b && b.avatar) profiles.setAvatar(ag, { kind: 'initials' }); }
    p.avatar = kind; p.updated = new Date().toISOString(); save(); pushPresence(); broadcast({ type: 'agent-profile', id: ag.id });
  }
  function restoreFields(ag, f) {
    const body = {}; if ('role' in f) body.role = f.role || ''; if ('bio' in f) body.bio = f.bio || ''; if (f.color) body.color = f.color;
    apply(ag, body);
  }
  function selfSet(ag, body) {
    const now_ = {}, before = {}, cur = db[ag.id] || {};
    if (typeof body.role === 'string' && clean(body.role, LIM.role) !== (cur.role || '')) { before.role = cur.role || ''; now_.role = body.role; }
    if (typeof body.bio === 'string' && clean(body.bio, LIM.bio) !== (cur.bio || '')) { before.bio = cur.bio || ''; now_.bio = body.bio; }
    if (typeof body.color === 'string' && body.color.trim().toUpperCase() !== String(ag.color || '').toUpperCase()) { before.color = ag.color || '#38C6B1'; now_.color = body.color; }
    if (!Object.keys(now_).length) return [];
    apply(ag, now_);
    if (yoke) try { yoke.noteChange(ag, Object.keys(now_), { fields: before }); } catch {}
    return Object.keys(now_);
  }
  // May this agent speak in this channel? An empty list means every channel it can see.
  function mayPost(ag, ch) {
    if (!isAgent(ag)) return true;
    const list = (db[ag.id] || {}).channels; if (!list || !list.length || String(ch).startsWith('dm-')) return true;
    const key = chans && chans.isCustom(ch) ? ch : (P.byChannel(ch) || ch === 'general' ? 'general' : ch);
    return list.includes(key);
  }

  // ---------- HTTP ----------
  async function route(req, res, { m, b, c, me, readBody, send, fail, visible = () => true }) {
    if (!me) return fail(res, 401, 'not a member of this tribe');
    try {
      if (!b && m === 'GET') {
        const list = getMembers().filter(x => isAgent(x) && !(x.invited && x.removed) && visible(x.id))
          .sort((x, y) => (y.owner === me.id) - (x.owner === me.id) || String(x.name).localeCompare(y.name)).map(x => view(me, x));
        return send(res, 200, { agents: list, canLead: lead(me) });
      }
      const ag = b && member(decodeURIComponent(b));
      if (!isAgent(ag) || !visible(ag.id)) throw err(404, 'No such AI helper.');
      if (!c && m === 'GET') return send(res, 200, { profile: view(me, ag) });
      if (me.role === 'agent') {
        if (me.id !== ag.id) throw err(403, 'Agents can only suggest changes to their own profile.');
        if (c === 'suggest' && m === 'POST') { suggest(ag, await readBody(req)); return send(res, 200, { profile: view(me, ag) }); }
        throw err(403, 'Only its owner changes its profile. Suggest a change instead.');
      }
      if (!canEdit(me, ag)) throw err(403, 'Only its owner (or the host or an admin) can change this profile.');
      if (!c && m === 'PATCH') { apply(ag, await readBody(req)); return send(res, 200, { profile: view(me, ag) }); }
      if (c === 'photo' && m === 'POST') {
        const body = await readBody(req, 4 * 1024 * 1024);
        profiles.setPhoto(ag, body); raw(ag.id).avatar = 'photo'; save(); pushPresence(); broadcast({ type: 'agent-profile', id: ag.id });
        return send(res, 200, { profile: view(me, ag) });
      }
      if (c === 'pending' && m === 'POST') { const body = await readBody(req); decide(ag, body.accept !== false); return send(res, 200, { profile: view(me, ag) }); }
    } catch (e) { return fail(res, e.status || 500, e.message); }
    return fail(res, 404, 'not found');
  }

  // ---------- MCP (agents) ----------
  const S = props => ({ type: 'object', properties: props });
  const text = t => ({ content: [{ type: 'text', text: t }] });
  const mcpTools = {
    agent_profile_get: {
      description: 'Read your own agent profile in this tribe: the name, role label, colour, bio and the channels you may speak in, as your owner set them. Your chat messages show with this profile automatically.',
      inputSchema: S({}),
      run: (_a, me) => {
        if (!isAgent(me)) return text('Only agents have an agent profile.');
        const v = view(me, me);
        return text(`Name: ${v.name}\nRole: ${v.role || '(none)'}\nColour: ${v.color}\nBio: ${v.bio || '(none)'}\nPicture: ${v.avatar}\nMay speak in: ${v.channels.length ? v.channels.map(x => '#' + x).join(', ') : 'any channel it is asked in'}\nOwner: ${v.ownerName || '?'}${(db[me.id] || {}).pending ? '\nA suggested change is waiting for your owner.' : ''}`);
      },
    },
    agent_profile_set: {
      description: 'Keep your own profile current: role label, short bio and chat colour change at once when your person allows it (they see a quiet note with Undo). A new name is only suggested: it changes when your person says yes. Names are unique: never a person\'s name, never "Flint". Your picture: my_profile_photo_set.',
      inputSchema: S({ name: { type: 'string', description: 'A short name, e.g. "Pixel" (your person says yes first).' }, role: { type: 'string', description: 'A short role label, e.g. "Level designer".' }, bio: { type: 'string', description: 'One or two short sentences.' }, color: { type: 'string', description: 'Chat colour like #38C6B1 (must read well on the dark theme).' } }),
      run: (a, me) => {
        if (!isAgent(me)) return text('Only agents can set an agent profile.');
        a = a || {};
        try {
          const own = yoke && yoke.selfEdit(me), done = own ? selfSet(me, a) : [];
          const rest = own ? { ...(a.name ? { name: a.name } : {}) } : { ...(a.name ? { name: a.name } : {}), ...(typeof a.role === 'string' ? { role: a.role } : {}), ...(typeof a.bio === 'string' ? { bio: a.bio } : {}) };
          const bits = [];
          if (done.length) bits.push(`Changed your ${done.join(', ')}. Your person can undo it.`);
          if (Object.keys(rest).length) { const s = suggest(me, rest); bits.push(`Suggested to your person: ${Object.entries(s).filter(([k]) => k !== 'at').map(([k, v]) => `${k} "${v}"`).join(', ')}. It changes when they say yes.`); }
          if (!own && a.color) bits.push('Your person keeps your colour for themselves.');
          return text(bits.join(' ') || 'Nothing to change: that is already your profile.');
        } catch (e) { return { content: [{ type: 'text', text: e.message }], isError: true }; }
      },
    },
  };

  return { route, pub, view, mayPost, nameProblem, takenForPerson, canEdit, mcpTools, contrast, tok, setAvatarKind, restoreFields, selfSet, setYoke: y => { yoke = y; } };
};

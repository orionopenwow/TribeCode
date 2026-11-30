// Beta kit (feat/betakit): what a small first beta needs to run safely and learn from it (docs/BETA-KIT.md).
//   Remove    POST /api/beta/remove { member, messages?, confirm? }: team.js removes them (every device signed out, their
//             AI helpers' keys end, a quiet line in chat). messages: true also blanks their past messages in every
//             channel of every project, only with their name typed as confirm. Off by default.
//   Links     GET /api/beta/links: the tribe link (who made it, uses) and the open one-time links.
//             POST /api/beta/links/off { code } | { tribe: true }: a one-time link ends at once; the tribe link gets a
//             new code AND a new name, so both the short /t/<name> and the long link stop working at once.
//   Feedback  POST /api/beta/feedback { text, shot?, log?, view?, version?, cid }: lands in the bug list as a private
//             "feedback" entry (only the sender and the owner and admins see it), with a phone push to the owner.
//             The log is scrubbed again here: long secrets, Bearer values, key=value secrets and e-mail addresses.
//   Note      GET /api/beta: the "Note for new people" shown once at join. PUT /api/beta/note { text } (owner and admins).
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_NOTE = 'Your tribe\'s work lives on the computer that runs it, with a copy on this device. GitHub is optional. Your AI uses your own account. Something odd? Pick Send feedback in the ? menu. To leave, open your profile menu and pick Leave tribe.';
const NOTE_FILE = '.tribe/betanote.json';

// Secrets never stay in a report: the same rules as the app's own log snapshot, plus any long token-like run.
function scrub(t) {
  return String(t || '')
    .replace(/(Bearer\s+)[\w.\-~+/=]+/gi, '$1[hidden]')
    .replace(/((?:token|key|secret|password|pass|auth|cookie|code)["'\s:=]+)["']?[^\s"'&,;]{4,}/gi, '$1[hidden]')
    .replace(/\b(sk-ant-|gh[pousr]_|github_pat_|tca?_)[\w-]+/g, '$1[hidden]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/[?#&](?:s|c|t|token|code|key)=[^\s&#]+/g, '[hidden]')
    .replace(/\b[A-Za-z0-9_-]{24,}\b/g, '[hidden]');
}

module.exports = function betakit({ P, base, store, perms, team, bugs, bus, broadcast = () => {}, getMembers, invites, saveInvites, makeInvite, tribeLink, tlFile, linkFor, slug, str }) {
  const err = (status, msg) => Object.assign(new Error(msg), { status });
  const member = id => getMembers().find(m => m.id === id) || null;
  const human = m => !!m && m.role !== 'agent';
  const lead = me => human(me) && !me.guestUntil && !me.guest && (me.role === 'host' || perms.top(me) || perms.atLeast(me, 'admin'));
  const norm = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();

  // ---------- the note for new people ----------
  function note() { const n = base.readJSON(NOTE_FILE, null); return n && n.text ? String(n.text) : DEFAULT_NOTE; }
  function setNote(me, text) {
    if (!lead(me)) throw err(403, 'only the owner and admins change the note');
    const t = str(text, 600).trim();
    if (!t) base.writeJSON(NOTE_FILE, {}); else base.writeJSON(NOTE_FILE, { text: t, by: me.id, at: new Date().toISOString() });
    broadcast({ type: 'beta-note' });
    return view(me);
  }
  const view = me => ({ note: note(), noteDefault: DEFAULT_NOTE, custom: note() !== DEFAULT_NOTE, canEdit: lead(me) });

  // ---------- links ----------
  function links(me) {
    if (!human(me) || me.role === 'spectator') return { tribe: null, links: [], canTurnOffTribe: false };
    const t = tribeLink(false), inv = t && invites().find(i => i.code === t.code);
    let tribe = null;
    if (t && t.on !== false && inv && !inv.revoked) {
      const by = member(inv.by);
      let link = ''; try { link = linkFor(inv.code).link; } catch {}
      tribe = { slug: t.slug, link, by: inv.by, byName: by ? by.name : 'the tribe', created: inv.created, uses: inv.uses || 0 };
    }
    return { tribe, links: (team.listInvites(me).invites || []), canTurnOffTribe: lead(me) };
  }
  function turnOff(me, body) {
    if (body.tribe) {
      if (!lead(me)) throw err(403, 'only the owner and admins turn off the tribe link');
      const t = tribeLink(true); if (!t) throw err(409, 'this tribe has no link yet');
      const old = invites().find(i => i.code === t.code); if (old) old.revoked = true;
      const inv = makeInvite({ by: me.id, hours: 24 * 365, maxUses: 1000 }); inv.tribeLink = true;
      const stem = (String(t.slug || '').replace(/-[a-z0-9]{4}$/, '') || slug('tribe')).slice(0, 27);
      t.code = inv.code; t.slug = `${stem}-${Math.random().toString(36).slice(2, 6).padEnd(4, 'x')}`; t.on = true; t.at = new Date().toISOString();
      saveInvites(); base.writeJSON(tlFile, t);
      try { perms.audit(me, 'invite-revoke', null, { what: 'tribe link' }); } catch {}
      return { ok: true, tribe: links(me).tribe };
    }
    const c = str(body.code, 16); if (!c) throw err(400, 'which link?');
    team.cancelInvite(me, c);
    return { ok: true };
  }

  // ---------- remove someone (and, only when asked, their messages) ----------
  function blankMessages(ids, by) {
    let n = 0;
    for (const p of P.all()) {
      P.inProject(p.id, () => {
        let dir; try { dir = store.p('chat'); } catch { return; }
        let files = []; try { files = fs.readdirSync(dir).filter(f => f.endsWith('.jsonl')); } catch { return; }
        for (const f of files) {
          const full = path.join(dir, f);
          let text; try { text = fs.readFileSync(full, 'utf8'); } catch { continue; }
          let changed = false;
          const out = text.split('\n').map(l => {
            if (!l || !ids.some(x => l.includes(x))) return l;
            let m; try { m = JSON.parse(l); } catch { return l; }
            if (!ids.includes(m.by) || m.deleted) return l;
            changed = true; n++;
            return JSON.stringify({ id: m.id, at: m.at, by: m.by, text: '', deleted: new Date().toISOString(), removedBy: by });
          });
          if (changed) { const tmp = full + '.' + process.pid + '.tmp'; fs.writeFileSync(tmp, out.join('\n')); fs.renameSync(tmp, full); }
        }
      });
    }
    return n;
  }
  function remove(me, body) {
    const id = str(body.member, 64), t = member(id);
    if (!t) throw err(404, 'unknown member');
    const wantMsgs = body.messages === true;
    if (wantMsgs && norm(body.confirm) !== norm(t.name)) throw err(400, `type ${t.name} to also remove their messages`);
    const r = team.removeFromTribe(me, id);
    let messages = 0;
    if (wantMsgs) { messages = blankMessages([r.removed, ...(r.agents || [])], me.id); broadcast({ type: 'chat-reload' }); try { perms.audit(me, 'messages-removed', t, { count: messages }); } catch {} }
    return { ...r, messages };
  }

  // ---------- feedback ----------
  function feedback(me, body) {
    if (!human(me)) throw err(403, 'people send feedback');
    const text = str(body.text, 4000).trim(); if (!text) throw err(400, 'write a line first');
    const cid = str(body.cid, 40);
    const r = bugs.feedback({ text, log: scrub(str(body.log, 8000)), view: str(body.view, 60), version: str(body.version, 30), cid, shot: typeof body.shot === 'string' ? body.shot : '' }, me);
    if (!r.again) {
      const owner = perms.theOwner ? perms.theOwner() : null, leads = getMembers().filter(m => m.id === owner || (human(m) && m.role === 'host'));
      const to = [...new Set(leads.map(m => m.id))].filter(x => x !== me.id);
      if (to.length) try { bus.notify({ type: 'feedback', priority: 'normal', to, from: me.id, title: `Feedback from ${me.name}`, body: text.slice(0, 140), view: 'bugs', ref: r.bug.id }); } catch {}
    }
    return { ok: true, id: r.bug.id };
  }

  async function route(req, res, { m, b, c, me, readBody, send, fail }) {
    if (!me) return fail(res, 401, 'not a member of this tribe');
    const run = fn => { try { return send(res, 200, fn()); } catch (e) { return fail(res, e.status || 400, e.message); } };
    if (m === 'GET' && !b) return run(() => view(me));
    if (me.role === 'agent') return fail(res, 403, 'people only');
    const body = m === 'POST' || m === 'PUT' ? await readBody(req, b === 'feedback' ? 3 * 1024 * 1024 : 64 * 1024).catch(() => ({})) : {};
    if (m === 'PUT' && b === 'note') return run(() => setNote(me, body.text));
    if (m === 'GET' && b === 'links') return run(() => links(me));
    if (m === 'POST' && b === 'links' && c === 'off') return run(() => turnOff(me, body));
    if (m === 'POST' && b === 'remove') return run(() => remove(me, body));
    if (m === 'POST' && b === 'feedback') return run(() => feedback(me, body));
    return fail(res, 404, 'not found');
  }
  return { route, scrub, note, DEFAULT_NOTE };
};
module.exports.scrub = scrub;

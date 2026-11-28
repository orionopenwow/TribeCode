// Message search (p16): one index over the chat messages a member can read, kept in memory and up to date as messages
// come in, change or go away. Ctrl K's Messages group and the search view (app/ui/msgsearch.js) ask it.
//
//   What is searched  every project's #general and created channels the member can see, and their own DMs (a DM is
//                     only ever searched for its two members). Private (end-to-end encrypted) DMs reach the server as
//                     sealed boxes with no words, so they are never indexed here: the member's own device opens and
//                     searches them (app/ui/msgsearch.js), and their words never come back to the server.
//   How              per channel file: messages are split into words (lower case, accents folded: "Café" = "cafe"), a
//                     word -> messages map finds candidates (the last word also matches as a prefix while you type),
//                     then the ranking is: the exact phrase > all the words > newest first.
//   Fresh            postChat calls added(), chatx.js's edit/delete/react rewrite calls changed(); anything else that
//                     rewrites a chat file (cloud restore, retention) is noticed by its size/mtime and that channel is
//                     read again on the next search.
//
//   GET /api/msgsearch?q=&from=<member id>&in=<channel | general | p:<project id>>&after=<ISO>&before=<ISO>
//                      &has=link|file|image&mentions=1&offset=0&limit=20[&scopes=1]
//     -> { results: [{ id, ch, kind, chName, project, projectName, with, at, by, text, prev, next, has }], total, more,
//          offset, scopes? }
'use strict';
const fs = require('node:fs');

const MAX_HITS = 2000;          // ranked per query (then paginated)
const fold = s => String(s || '').normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase();
const words = s => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const LINK = /\bhttps?:\/\/\S|\bwww\.\S/i;
const CJK = /[぀-ヿ㐀-鿿가-힯]/;   // no spaces between words: match inside the text instead

// The words a message is found by (text, a file's name, a vote's question), and what it has.
function docOf(m) {
  if (!m || !m.id || m.deleted || m.enc || m.by === 'tribecode') return null;
  const media = m.media || null, imgs = Array.isArray(m.images) && m.images.length;
  const body = [m.text, media && media.name, m.vote && m.vote.q].filter(Boolean).join(' ');
  if (!body.trim()) return null;
  const norm = fold(body).replace(/\s+/g, ' ');
  return { id: m.id, at: m.at, t: Date.parse(m.at) || 0, by: m.by, text: String(m.text || (media && media.name) || (m.vote && m.vote.q) || ''), norm,
    toks: [...new Set(words(body))], has: { link: LINK.test(m.text || '') || !!m.preview, file: !!(media && media.kind === 'file'), image: !!(imgs || (media && media.kind === 'image')) } };
}

module.exports = function msgsearch({ store, P, chans, dms, getMembers }) {
  const idx = new Map();   // channel -> { stat, docs: [doc|null], at: Map(id -> i), tok: Map(word -> Set(i)) }
  const fileOf = ch => store.p('chat', ch + '.jsonl');
  const statOf = ch => { try { const s = fs.statSync(fileOf(ch)); return s.size + ':' + s.mtimeMs; } catch { return ''; } };
  const member = id => getMembers().find(m => m.id === id) || null;

  function put(I, d) {
    const i = I.docs.length; I.docs.push(d); I.at.set(d.id, i);
    for (const w of d.toks) { let s = I.tok.get(w); if (!s) I.tok.set(w, s = new Set()); s.add(i); }
  }
  function drop(I, i) { const d = I.docs[i]; if (!d) return; for (const w of d.toks) { const s = I.tok.get(w); if (s) { s.delete(i); if (!s.size) I.tok.delete(w); } } I.docs[i] = null; }
  function build(ch) {
    const I = { stat: statOf(ch), docs: [], at: new Map(), tok: new Map(), msgs: [] };
    let text = ''; try { text = fs.readFileSync(fileOf(ch), 'utf8'); } catch {}
    for (const l of text.split('\n')) {
      if (!l) continue; let m; try { m = JSON.parse(l); } catch { continue; }
      if (!m || !m.id) continue;
      const d = docOf(m);
      if (d) put(I, d); else { I.at.set(m.id, I.docs.length); I.docs.push(null); }   // keeps the order for context lines
    }
    idx.set(ch, I); if (idx.size > 400) idx.delete(idx.keys().next().value);
    return I;
  }
  const ensure = ch => { const I = idx.get(ch); return I && I.stat === statOf(ch) ? I : build(ch); };

  // ---------- kept fresh ----------
  function added(ch, msg) {
    const I = idx.get(ch); if (!I) return;   // not read yet: the first search reads it
    const d = docOf(msg);
    if (d) put(I, d); else { I.at.set(msg.id, I.docs.length); I.docs.push(null); }
    I.stat = statOf(ch);
  }
  function changed(ch, msg) {
    const I = idx.get(ch); if (!I || !msg) return;
    const i = I.at.get(msg.id);
    if (i === undefined) { build(ch); return; }
    drop(I, i);
    const d = docOf(msg);
    if (d) { I.docs[i] = d; for (const w of d.toks) { let s = I.tok.get(w); if (!s) I.tok.set(w, s = new Set()); s.add(i); } }
    I.stat = statOf(ch);
  }

  // ---------- what this member can search ----------
  function scopes(me) {
    const out = [];
    for (const p of P.all()) {
      if (!P.canSee(me, p.id)) continue;
      out.push({ ch: p.channel, kind: 'general', name: 'general', project: p.id, projectName: p.name });
      for (const c of chans.listFor(p.id)) if (!c.main) out.push({ ch: c.id, kind: 'channel', name: c.name, project: p.id, projectName: p.name });
    }
    for (const m of getMembers()) {
      if (!me || m.id === me.id) continue;
      const ch = dms.nameFor(me.id, m.id);
      if (dms.canRead(ch, me) && fs.existsSync(fileOf(ch))) out.push({ ch, kind: 'dm', name: m.name, with: m.id });
    }
    return out;
  }

  // Inline words people type: from:maya in:#design has:link mentions:me "an exact phrase"
  function parse(q) {
    const o = { phrases: [], words: [], from: '', in: '', has: [], mentions: false };
    let s = String(q || '').slice(0, 300);
    s = s.replace(/"([^"]+)"/g, (_, p) => { if (fold(p).trim()) o.phrases.push(fold(p).replace(/\s+/g, ' ').trim()); return ' '; });
    for (const t of s.split(/\s+/).filter(Boolean)) {
      const m = /^(from|in|has|mentions):(.+)$/i.exec(t);
      if (m) { const k = m[1].toLowerCase(), v = m[2]; if (k === 'from') o.from = v.replace(/^@/, ''); else if (k === 'in') o.in = v.replace(/^#/, ''); else if (k === 'has') o.has.push(v.toLowerCase()); else o.mentions = /^(me|1|yes)$/i.test(v); continue; }
      o.words.push(...words(t));
    }
    for (const p of o.phrases) o.words.push(...words(p));
    o.words = [...new Set(o.words)].slice(0, 8);
    return o;
  }

  // Candidates in one channel: every word must be there (the last one may be the start of a word).
  function candidates(I, ws, typing) {
    let set = null;
    ws.forEach((w, k) => {
      const hit = new Set(), prefix = typing && k === ws.length - 1;
      if (CJK.test(w)) { I.docs.forEach((d, i) => { if (d && d.norm.includes(w)) hit.add(i); }); }
      else {
        const ex = I.tok.get(w); if (ex) ex.forEach(i => hit.add(i));
        if (prefix || hit.size === 0) for (const [t, s] of I.tok) if (t !== w && t.startsWith(w)) s.forEach(i => hit.add(i));
      }
      set = set ? new Set([...set].filter(i => hit.has(i))) : hit;
    });
    return set || new Set();
  }

  function search(me, query) {
    const o = parse(query.q);
    const from = query.from || o.from, inn = query.in || o.in;
    const has = [...new Set([...(query.has ? String(query.has).split(',') : []), ...o.has])].filter(h => ['link', 'file', 'image'].includes(h));
    const mentions = query.mentions === '1' || query.mentions === true || o.mentions;
    const after = Date.parse(query.after || '') || 0, before = Date.parse(query.before || '') || Infinity;
    const all = scopes(me);
    let scope = all;
    if (inn) {
      const cur = P.current() || P.defaultId(), v = String(inn).toLowerCase();
      if (v.startsWith('p:')) scope = all.filter(s => s.project === inn.slice(2));
      else if (v === 'general') scope = all.filter(s => s.kind === 'general' && s.project === cur);
      else scope = all.filter(s => s.ch === inn || (s.kind === 'channel' && s.project === cur && s.name === v) || (s.kind === 'dm' && fold(s.name) === fold(v)));
    }
    let fromId = '';
    if (from) { const f = member(from) || getMembers().find(m => fold(m.name) === fold(from) || fold(m.name).split(' ')[0] === fold(from)); fromId = f ? f.id : '\u0000'; }
    const meName = me && fold(me.name), meFirst = meName && meName.split(' ')[0];
    const ws = o.words, phrase = o.phrases[0] || (ws.length > 1 ? fold(String(query.q || '').replace(/\b(from|in|has|mentions):\S+/gi, '')).replace(/[^\p{L}\p{N}]+/gu, ' ').trim() : '');
    const filtered = !!(fromId || has.length || mentions || after || before !== Infinity || inn);
    if (!ws.length && !filtered) return { results: [], total: 0, more: false, offset: 0 };
    const hits = [];
    for (const s of scope) {
      const I = ensure(s.ch);
      const cand = ws.length ? candidates(I, ws, query.typing !== '0') : new Set(I.docs.map((d, i) => (d ? i : -1)).filter(i => i >= 0));
      for (const i of cand) {
        const d = I.docs[i]; if (!d) continue;
        if (fromId && d.by !== fromId) continue;
        if (d.t < after || d.t > before) continue;
        if (has.some(h => !d.has[h])) continue;
        if (mentions && !(meName && (d.norm.includes('@' + meName) || d.norm.includes('@' + meFirst)))) continue;
        if (o.phrases.some(p => !d.norm.includes(p))) continue;
        const tier = phrase && d.norm.includes(phrase) ? 2 : ws.every(w => d.toks.includes(w) || (CJK.test(w) && d.norm.includes(w))) ? 1 : 0;
        hits.push({ s, i, d, tier, I });
      }
    }
    hits.sort((a, b) => b.tier - a.tier || b.d.t - a.d.t);
    const total = Math.min(hits.length, MAX_HITS);
    const offset = Math.max(0, Math.min(Number(query.offset) || 0, MAX_HITS)), limit = Math.max(1, Math.min(Number(query.limit) || 20, 50));
    const near = (I, i, step) => { for (let j = i + step; j >= 0 && j < I.docs.length && Math.abs(j - i) < 6; j += step) { const d = I.docs[j]; if (d) return { id: d.id, by: d.by, text: clip(d.text, 140) }; } return null; };
    const results = hits.slice(offset, offset + limit).map(({ s, i, d, I }) => ({ id: d.id, ch: s.ch, kind: s.kind, chName: s.name, project: s.project || null, projectName: s.projectName || '', with: s.with || null,
      at: d.at, by: d.by, text: clip(d.text, 500), has: d.has, prev: near(I, i, -1), next: near(I, i, 1) }));
    return { results, total, offset, more: offset + results.length < total };
  }

  function route(req, res, { url, me, send, fail }) {
    if (!me) return fail(res, 401, 'not a member of this tribe');
    const q = Object.fromEntries(url.searchParams.entries());
    const r = search(me, q);
    if (q.scopes === '1') r.scopes = scopes(me).map(s => ({ ch: s.ch, kind: s.kind, name: s.name, project: s.project || null, projectName: s.projectName || '', with: s.with || null }));
    return send(res, 200, r);
  }

  return { route, search, scopes, added, changed, _fold: fold, _words: words };
};

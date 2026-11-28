// Flint in chat (feat/p15-agents-chat): anyone can write @flint in a project channel (or in a DM they are in) and Flint
// answers there as a chat member: his own pixel face, the name Flint, a Guide pill, Ember, and an AI tag (app/ui/agentprof.js).
// He thinks with the tribe's AI when one is on (server/llm.js: a cloud key or Ollama on the host). With no AI he answers from
// what the tribe has written down (Files · What we know, tasks, meetings, the Guide) and says so: he never pretends.
// He only ever speaks to answer an @flint: one reply per mention, a typing line while he thinks, and a rate limit.
// He reads only the channel he was asked in (the last messages there), never other DMs or private (sealed) messages.
'use strict';

const RE = /(^|[\s(])@flint\b/i;
const PER_MIN = 5, CH_GAP = 1500;
const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

module.exports = function flintChat({ store, llm, kb, facts, loadTasks, plan, brainHub, postChat, sendTo, getMembers, dms, P, chans, nameOf, log = () => {} }) {
  const seen = new Set(), recent = new Map(), busy = new Map(), warned = new Map();
  const human = m => !!m && m.role !== 'agent' && m.role !== 'spectator';
  const who = id => (id === 'flint' ? 'Flint' : id === 'tribecode' ? 'TribeCode' : id === 'brain' ? 'Local Brain' : nameOf(id));

  // "Flint is typing…" to the people who can read this channel, under the name their app uses for it.
  function typing(ch, stop) {
    const out = { type: 'typing', by: 'flint', name: 'Flint', stop: !!stop };
    if (dms.isDm(ch)) { for (const id of dms.pair(ch) || []) sendTo(id, { ...out, channel: ch }); return; }
    const proj = P.byChannel(ch), pid = proj ? proj.id : chans && chans.projectOf(ch);
    for (const m of getMembers()) if (human(m) && (!pid || P.canSee(m, pid))) sendTo(m.id, { ...out, channel: proj ? 'general' : ch });
  }

  // ---------- what the tribe has written down (no AI needed) ----------
  function local(me, q) {
    const lq = q.toLowerCase(), out = [];
    if (/\b(task|tasks|todo|to-do|to do|doing|working on|board|left|next)\b/.test(lq)) {
      const ts = (loadTasks() || []).filter(t => t.status !== 'done');
      const doing = ts.filter(t => t.status === 'doing' || t.status === 'in-progress' || t.status === 'review');
      const pick = (doing.length ? doing : ts).slice(0, 5);
      out.push(ts.length ? `Open tasks: ${ts.length}${doing.length ? ` (${doing.length} in progress)` : ''}.\n` + pick.map(t => `- ${clip(t.title, 80)}${t.assignee ? ` (${who(t.assignee)})` : ''}`).join('\n') : 'There are no open tasks right now.');
    }
    if (/\b(meeting|meetings|call|calls|calendar|standup|when do we|when is)\b/.test(lq)) {
      const now = Date.now();
      const ms = (plan && plan.all ? plan.all() : []).filter(ev => ev && ev.kind === 'meeting' && !ev.dm && (ev.repeat || Date.parse(ev.end || ev.start) > now))
        .sort((a, b) => String(a.start).localeCompare(String(b.start))).slice(0, 3);
      out.push(ms.length ? 'Meetings:\n' + ms.map(ev => `- ${clip(ev.title, 70)}, ${new Date(ev.start).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}${ev.repeat ? ` (repeats ${ev.repeat})` : ''}`).join('\n') : 'No meetings are planned.');
    }
    try {
      const hits = (brainHub && brainHub.search ? brainHub.search(me, q, 6) : []).filter(h => h && h.type !== 'question' && !/@flint\b/i.test(h.title || '')).slice(0, 3);
      if (hits.length) out.push('From What we know (Files):\n' + hits.map(h => `- ${clip(h.title, 80)}${h.text ? `: ${clip(h.text, 140)}` : ''}`).join('\n'));
    } catch {}
    try {
      const fs = facts ? facts.load() : [], words = lq.split(/[^a-z0-9]+/).filter(w => w.length > 3);
      const hit = (Array.isArray(fs) ? fs : []).filter(f => f && f.key && words.some(w => `${f.key} ${f.value}`.toLowerCase().includes(w))).slice(0, 3);
      if (hit.length) out.push('What I know about this project:\n' + hit.map(f => `- ${clip(f.key, 60)}: ${clip(f.value, 140)}`).join('\n'));
    } catch {}
    if (!out.length || /\b(how|where|what is|can i|help)\b/.test(lq)) {
      try {
        const g = kb && kb.quick ? kb.quick(q) : null;
        if (g) out.push(`How to: ${g.title}\n` + (g.steps || []).slice(0, 4).map((s, i) => `${i + 1}. ${clip(typeof s === 'string' ? s : s.text || s.title || '', 120)}`).join('\n'));
        else { const a = kb && kb.ask ? kb.ask(q, 1) : []; if (a.length) out.push(`From the Guide (${a[0].title}${a[0].heading ? ' › ' + a[0].heading : ''}): ${clip(a[0].snippet, 260)}`); }
      } catch {}
    }
    return out.join('\n\n');
  }

  async function answer(ch, me, text, msg) {
    const q = clip(text.replace(/@flint\b/ig, ' '), 1500) || 'Hi';
    typing(ch); const beat = setInterval(() => typing(ch), 3000);
    let reply = '', via = '';
    const known = local(me, q);
    try {
      const ctx = store.readJSONL(`chat/${ch}.jsonl`, 20).filter(x => x && !x.deleted && !x.enc && x.text && x.id !== msg.id).map(x => `${who(x.by)}: ${clip(x.text, 300)}`).join('\n');
      const system = 'You are Flint, the friendly built-in guide of TribeCode, answering in a group chat of friends who build software together. ' +
        'Answer in 1-4 short sentences, plain words, no headings. Only use what is given; if you do not know, say so. Never claim to be a person.';
      const prompt = `Recent messages in this chat:\n${ctx || '(none)'}\n\n${known ? `What the tribe has written down:\n${known}\n\n` : ''}${who(me.id)} asks you: ${q}`;
      const run = () => llm.stream({ system, prompt, maxTokens: 320, timeoutMs: 45_000, me });
      const r = llm.asCaller ? await llm.asCaller(me, run) : await run();
      reply = (r && r.text || '').trim(); via = r && r.via || '';
    } catch (e) { reply = ''; if (e && e.status && e.status !== 503) log(`flint chat: ${String(e.message || e).slice(0, 120)}`); }
    clearInterval(beat);
    if (!reply) {
      reply = known ? `No AI is on right now, so this is from what the tribe has written down:\n\n${known}`
        : 'No AI is on right now, and I found nothing about that in Files, tasks or meetings. Ask me about tasks, meetings or something you saved, or the host can turn on an AI in Settings › Plan & AI.';
    }
    typing(ch, true);
    postChat(ch, 'flint', reply.length > 3000 ? reply.slice(0, 2999) + '…' : reply, { ai: true, ...(via ? { via: clip(via, 60) } : { basic: true }), replyTo: { id: msg.id, by: me.id, text: clip(text, 120) } });
  }

  // From chatx.onPost: true when this message was for Flint (so @ai / agent commands don't also run on it).
  function onPost(ch, me, text, msg) {
    if (!msg || msg.enc || !RE.test(String(text || '')) || !human(me)) return false;
    if (seen.has(msg.id)) return true; seen.add(msg.id); if (seen.size > 4000) seen.delete(seen.values().next().value);
    if (dms.isDm(ch) && !dms.canRead(ch, me)) return true;
    const now = Date.now(), list = (recent.get(me.id) || []).filter(t => now - t < 60_000);
    if (list.length >= PER_MIN || now - (busy.get(ch) || 0) < CH_GAP) {
      if (now - (warned.get(me.id) || 0) > 60_000) { warned.set(me.id, now); postChat(ch, 'flint', `@${String(me.name).split(/\s+/)[0]} that's a lot of questions at once. Ask me again in a minute.`, { ai: true, basic: true }); }
      return true;
    }
    list.push(now); recent.set(me.id, list); busy.set(ch, now);
    answer(ch, me, text, msg).catch(e => { log('flint chat failed: ' + String(e && e.message || e).slice(0, 120)); typing(ch, true); });
    return true;
  }
  return { onPost, local };
};

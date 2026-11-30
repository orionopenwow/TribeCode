// Chat sensing, the pure part (docs/CHAT-SENSING.md). Shared by the browser (window.TribeChatSenseCore, used by
// app/ui/chatsense.js), the host (server/chatsense.js checks every action again) and app/test/chatsense_test.js.
//   detect(text, { members, now }) -> { intents: [{ type, conf, slots }], maybe }
//       type: bug · task · date · request · approve · askai · decision · idea. No model: patterns, Flint's date reader
//       (flintnlu.js parseWhen) and the member list. `maybe` = a hint word hit but no clear pattern (the tribe's AI may
//       look at it, at most a few a minute).
//   chips(det, ctx) -> [{ id, label, icon, intent, slots }]   at most 3 (friends 2), one row, for one reader.
//       ctx: { reader: { id, tier: lead|builder|guest|agent, hasAI }, mine, group, aiHintsOnly, waiting: [], off: [],
//              weights: { chipId: 0.15..2 }, studio: { playtest, build }, dm }
//   tierOf(member) · groupOf({ override, style, words, company, kind }) · title(text, det) · GROUPS · LABELS
(function (root, factory) { const api = factory(root); if (typeof module === 'object' && module.exports) module.exports = api; else root.TribeChatSenseCore = api; })(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';
  const NLU = () => { try { return typeof module === 'object' && module.exports ? require('./flintnlu.js') : root.TribeNLU || null; } catch { return null; } };
  const GROUPS = ['friends', 'company', 'class', 'studio', 'open'];
  const SHOW = 0.6, MAYBE = 0.35;

  // ---------- patterns ----------
  const JOKE = /(\b(lol|lmao|rofl|haha+|hehe+|jk|j\/k|just kidding|kidding)\b|😂|🤣|😆|😜)/i;
  const PAST = /\b(yesterday|last (week|night|month|year|time)|ago|went|was|were|had|did)\b/i;
  const BUG_HARD = /\b(broken|broke|bug(gy|s)?|crash(es|ed|ing)?|doesn'?t work|does not work|not working|isn'?t working|won'?t (load|open|start|work|save)|stopped working|glitch(y|es|ing)?|freez(es|ing)|froze|throws?|exception|regression)\b/i;
  const BUG_SOFT = /\b(error|fails?|failing|stuck|weird|wrong|missing|laggy|lags|janky|off by)\b/i;
  const BUG_THING = /\b(jump|button|menu|page|login|sign[- ]?in|game|app|site|website|build|save|level|player|score|screen|link|form|map|sound|music|image|sprite|preview|chat|upload|deploy|test|tests|ci|server|enemy|camera|controls?|inventory|timer|it)\b/i;
  const NOT_BUG = /\b(heart ?broken|broken heart|heartbroken|my heart|broken (record|promise|english|leg|arm|bone|wrist|toe|nose)|(leg|arm|bone|wrist|phone screen|car|toe) is broken|fixed (it|the bug|that)|works now|working now|is fixed|not broken|isn'?t broken|no (more )?bugs?|bug[- ]?free|don'?t bug|stop bugging|bugs bunny|break time|on (a|my) break)\b/i;
  const TASK_RX = [
    [/^(hey\s+)?(can|could|would|will) (someone|somebody|anyone|anybody|one of you|you guys|y'?all)\b/i, 0.85],
    [/\b(someone|somebody|anyone|anybody) (should|needs? to|has to|could|can|wants? to)\b/i, 0.8],
    [/\bwe (still )?(need|have|ought|got) to\b|\bwe should\b|\bwe gotta\b/i, 0.7],
    [/^(todo|to-do|to do|task)\s*[:\-]/i, 0.9],
    [/\bneeds? (to be )?(done|fixed|added|made|changed|updated|written|tested)\b/i, 0.7],
    [/^(please\s+)?(add|make|fix|change|update|build|write|create|remove|rename|move|finish|test|draw|design|clean up)\s+(a|an|the|our|my|some|more|this|that|\w+s)\b/i, 0.65],
  ];
  const SELF_TASK = /\b(i'?ll|i will|i'?m going to|i am going to|let me|i can) (fix|add|make|do|write|build|change|update|take|draw|design|finish|handle|test|look at)\b/i;
  const DATE_WHY = /\b(by|before|until|due|deadline|finish|finished|done|ship|launch|release|demo|meet|meeting|call|playtest|session|party|event|standup|review|jam|let'?s|we'?ll|we will|on)\b/i;
  const ASK_YOU = /\b(can|could|would|will) you\b|\bplease\b|\bwhen you (can|get a (sec|chance|minute))\b/i;
  const APPROVE = /\b(looks good|look good|lgtm|ship it|put it in|merge it|add it( to main)?|approved?|good to go|go ahead and (add|merge|put)|sounds good,? (add|merge|put)|let'?s (add|merge) it)\b/i;
  const NOT_APPROVE = /\b(doesn'?t|does not|don'?t|not|never|isn'?t) (look|looks|sound|sounds|good)|\bnot approved?\b|\bdon'?t (merge|ship|add) it\b|\bnot yet\b/i;
  const ASK_AI = /^@?(ai|claude|flint)\b[,:]?\s+\S|\b(ask (the )?ai|hey ai|the ai (could|can|should) (tell|answer|explain))\b/i;
  const QUESTION = /^(does anyone know |anyone know )?(how (do|can|should) (i|we|you)|what'?s the best way to|what is the best way to|why (does|is|do|won'?t)|is there a way to|how to)\b.*\?\s*$/i;
  const IDEA = /\bwhat if\b|^\s*idea\s*[:\-]|\bhow about (we|adding|making)\b|\bwouldn'?t it be (cool|fun|nice|great)\b|\bit would be (cool|fun|nice|great) (if|to)\b|\bmaybe we (could|can)\b|\bimagine if\b/i;   // feat/board: an idea for the Board
  const DECIDE = /\blet'?s (go with|use|pick|do|choose|stick with|keep) |\bwe('ll| will)? go with\b|\b(we )?decided (to|on)\b|\b(final (answer|call)|decision)\s*:/i;

  const lower = s => String(s || '').toLowerCase();
  const first = n => lower(n).split(/\s+/)[0];
  function personAt(word, members) {
    const w = lower(word).replace(/^@/, '').replace(/[^\p{L}\p{N}'-]/gu, ''); if (!w || w.length < 2) return null;
    const ms = (members || []).filter(m => m && m.name);
    return ms.find(m => first(m.name) === w) || ms.find(m => lower(m.name) === w) || null;
  }
  function namedRequest(text, members) {
    const t = String(text || '').trim();
    // "Riley's AI can you…": that person's AI helper (its owner says OK first)
    const am = /(?:^|\s)@?([\p{L}][\p{L}-]{1,30})['’]s (ai|claude|agent|helper|codex|gemini|cursor)\b/iu.exec(t);
    if (am && (ASK_YOU.test(t) || /^@?[\p{L}-]+['’]s \w+[,:]?\s+\w/u.test(t))) {
      const owner = personAt(am[1], members), ag = owner && (members || []).find(x => x.role === 'agent' && x.owner === owner.id);
      if (ag) return { id: ag.id, name: ag.name, agent: true, owner: owner.id };
    }
    // "Maya can you…", "@maya could you…", "Maya, please…"
    let m = /^@?([\p{L}][\p{L}'-]{1,30})[,:]?\s+(can|could|would|will|please|pls|when)\b/iu.exec(t);
    let who = m && personAt(m[1], members);
    if (!who) { m = /\b(?:can|could|would|will) you\b[^?]*?,?\s+@?([\p{L}][\p{L}'-]{1,30})\s*\??\s*$/iu.exec(t); who = m && personAt(m[1], members); }   // "can you change the colors, Maya?"
    if (!who) { m = /\b(?:ask|tell|get) @?([\p{L}][\p{L}'-]{1,30}) to\b/iu.exec(t); who = m && personAt(m[1], members); }
    if (!who) { m = /(?:^|\s)@([\p{L}][\p{L}'-]{1,30})\b/u.exec(t); who = m && ASK_YOU.test(t) ? personAt(m[1], members) : null; }
    if (!who) return null;
    const ai = /'s (ai|claude|agent|helper)\b/i.test(t) || who.role === 'agent';
    return { id: who.id, name: who.name, agent: ai, owner: who.role === 'agent' ? who.owner || null : null };
  }
  function whenOf(text, now) {
    const N = NLU(); let w = null;
    try { w = N && N.parseWhen ? N.parseWhen(lower(text).replace(/'/g, ''), now || new Date()) : null; } catch { w = null; }
    if (!w) {   // a tiny fallback when Flint's reader is not loaded
      const m = /\b(today|tonight|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.exec(text); if (!m) return null;
      const d = new Date(now || Date.now()), names = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'], k = lower(m[1]);
      if (k === 'tomorrow') d.setDate(d.getDate() + 1); else if (names.includes(k)) { let n = (names.indexOf(k) - d.getDay() + 7) % 7; if (!n) n = 7; d.setDate(d.getDate() + n); }
      w = { date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, text: m[0] };
    }
    return w && w.date ? { date: w.date, time: w.time || null, text: w.text || '' } : null;
  }

  function detect(text, opts = {}) {
    const raw = String(text || '').replace(/\s+/g, ' ').trim(), out = [];
    if (!raw || raw.length < 4 || raw.length > 600 || /^\/|^```/.test(raw)) return { intents: out, maybe: false };
    const joke = JOKE.test(raw), add = (type, conf, slots = {}) => out.push({ type, conf: Math.max(0, Math.min(1, joke ? conf - 0.35 : conf)), slots });
    let maybe = false;
    // a bug report
    if (!NOT_BUG.test(raw)) {
      if (BUG_HARD.test(raw)) add('bug', BUG_THING.test(raw) ? 0.85 : 0.65);
      else if (BUG_SOFT.test(raw) && BUG_THING.test(raw)) { if (/\b(error|fails?|failing|stuck|missing)\b/i.test(raw)) add('bug', 0.62); else maybe = true; }
    }
    // a named person is asked
    const who = namedRequest(raw, opts.members);
    if (who) add('request', 0.85, { who });
    // "can someone…", "we need to…", "I'll fix…"
    let tc = 0; for (const [rx, c] of TASK_RX) if (rx.test(raw)) tc = Math.max(tc, c);
    const self = SELF_TASK.test(raw) && !PAST.test(raw.replace(SELF_TASK, ''));
    if (self) tc = Math.max(tc, 0.7);
    if (tc && !who) add('task', tc, self ? { self: true } : {});
    // a date with a reason to plan
    let when = whenOf(raw, opts.now);
    if (when && /\b(went|was|were|did|had|saw|got)\b/i.test(raw) && !/\b(will|'ll|let'?s|by|before|due|deadline|next|need|should)\b/i.test(raw)) when = null;   // a story, not a plan
    if (when && DATE_WHY.test(raw) && !/\b(yesterday|last (week|night|friday|monday|tuesday|wednesday|thursday|saturday|sunday))\b/i.test(raw) && !/\?\s*$/.test(raw.replace(/\b(can|could) (we|you)\b.*$/i, ''))) add('date', /\b(by|before|until|due|deadline)\b/i.test(raw) ? 0.85 : 0.72, when);
    else if (when && /\?\s*$/.test(raw) && DATE_WHY.test(raw)) add('date', 0.62, when);
    // "looks good, put it in"
    if (APPROVE.test(raw) && !NOT_APPROVE.test(raw)) add('approve', /\b(put it in|merge it|add it|ship it|lgtm)\b/i.test(raw) ? 0.85 : 0.65);
    // a question for the AI
    if (ASK_AI.test(raw) && !/^@ai\b/i.test(raw)) add('askai', 0.8);
    else if (QUESTION.test(raw)) add('askai', 0.65);
    // a decision
    if (DECIDE.test(raw)) add('decision', 0.75);
    // an idea (feat/board: Save to board)
    else if (IDEA.test(raw) && !out.some(i => i.type === 'bug')) add('idea', 0.7);
    if (!out.length && /\b(should|need|maybe|someone|fix|deadline|by)\b/i.test(raw) && raw.length > 12) maybe = true;
    const intents = out.filter(i => i.conf >= MAYBE).sort((a, b) => b.conf - a.conf);
    if (intents.length && intents[0].conf < SHOW) maybe = true;
    return { intents, maybe: maybe && !joke };
  }

  // A task or bug title from a message: the ask, not the chatter around it.
  function title(text, det) {
    let t = String(text || '').replace(/\s+/g, ' ').trim();
    t = t.replace(/^(hey|hi|ok|okay|so|um+|guys|team|folks)[,!.]?\s+/i, '')
      .replace(/^(can|could|would|will) (someone|somebody|anyone|anybody|one of you|you guys|y'?all|you)\s+(please\s+)?/i, '')
      .replace(/^(someone|somebody|anyone) (should|needs? to|has to|could|can)\s+/i, '')
      .replace(/^(todo|to-do|to do|task)\s*[:\-]\s*/i, '').replace(/^(we (still )?(need|have|ought|got) to|we should|we gotta)\s+/i, '')
      .replace(/^(i'?ll|i will|i'?m going to|let me)\s+/i, '');
    const w = det && det.intents && det.intents.find(i => i.type === 'request');
    if (w) t = t.replace(new RegExp(`^@?${w.slots.who.name.split(/\s+/)[0]}[,:]?\\s+((can|could|would|will) you\\s+)?(please\\s+)?`, 'i'), '').replace(new RegExp(`,?\\s*@?${w.slots.who.name.split(/\s+/)[0]}\\s*\\??$`, 'i'), '');
    t = t.replace(/\s*(please|pls|plz)\s*([?.!]*)$/i, '$2').replace(/[?!.\s]+$/, '');
    t = t.charAt(0).toUpperCase() + t.slice(1);
    return t.slice(0, 120) || 'From chat';
  }

  // An event title: the plan without its date words ("let's finish by Friday" -> "Finish").
  function eventTitle(text, det) {
    const d = det && det.intents && det.intents.find(i => i.type === 'date');
    let t = String(text || '').replace(/\s+/g, ' ').trim();
    if (d && d.slots.text) t = t.replace(new RegExp(d.slots.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ');
    t = t.replace(/\b(on|by|before|until|at|this|next|due)\s*$/i, '').replace(/^(ok|okay|so|hey)[,!]?\s+/i, '').replace(/^(let'?s|lets|we'?ll|we will|we should|we need to|i'?ll)\s+/i, '')
      .replace(/\s+(on|by|before|until|at)\s+(?=[,.!?]|$)/i, ' ').replace(/\s{2,}/g, ' ').replace(/[\s,.!?]+$/, '').trim();
    t = t.replace(/\s+(on|by|before|until|at)$/i, '');
    return (t.charAt(0).toUpperCase() + t.slice(1)).slice(0, 100) || 'From chat';
  }

  // ---------- who reads, and the group ----------
  function tierOf(m) {
    if (!m) return 'guest';
    if (m.role === 'agent') return 'agent';
    if (m.guest || m.guestUntil || m.role === 'spectator' || m.role === 'guest') return 'guest';
    if (m.role === 'host' || m.role === 'admin') return 'lead';
    return 'builder';
  }
  function groupOf(s = {}) {
    if (GROUPS.includes(s.override)) return s.override;
    if (s.style === 'open') return 'open';
    const w = s.words || {};
    if (/^(teacher|coach)$/i.test(w.lead || '') || /^class$/i.test(w.group || '')) return 'class';
    if (s.company) return 'company';
    if (s.kind === 'game') return 'studio';
    return 'friends';
  }

  // ---------- chips ----------
  const LABELS = {
    bug: { label: 'Report a bug', icon: 'bug' },
    task: { label: 'Make a task', icon: 'check' },
    take: { label: 'Take it', icon: 'hand', friends: "I'll take it" },
    myai: { label: 'Let my AI do it', icon: 'sparkle' },
    calendar: { label: 'Add to calendar', icon: 'calendar' },
    request: { label: 'Request this from {name}', icon: 'megaphone' },
    approve: { label: 'Approve and add to main', icon: 'check' },
    askai: { label: 'Ask the AI', icon: 'sparkle', hint: 'Ask the AI for a hint' },
    assign: { label: 'Assign an owner', icon: 'user' },
    playtest: { label: 'Playtest', icon: 'preview' },
    build: { label: 'Make a build', icon: 'bolt' },
    board: { label: 'Save to board', icon: 'pin' },   // feat/board: app/ui/lanes.js registers it
  };
  const CHIPS = Object.keys(LABELS);
  function plan(type, tier, slots, c) {
    const g = c.group;
    if (tier === 'guest') return ['task'];
    const lead = tier === 'lead';
    switch (type) {
      case 'bug': { const third = g === 'studio' && c.studio && c.studio.playtest ? 'playtest' : 'myai'; return lead ? ['bug', g === 'company' ? 'assign' : 'take', third] : ['bug', 'take', third]; }
      case 'task': return slots.self ? ['task'] : lead ? (g === 'company' ? ['task', 'assign', 'take'] : ['task', 'take', 'myai']) : ['take', 'myai', 'task'];
      case 'date': return ['calendar', 'task'];
      case 'request': {
        const who = slots.who || {};
        if (who.id === c.reader.id) return ['take', 'myai'];
        if (who.agent) return who.owner === c.reader.id ? ['myai'] : ['request'];   // "Ask Riley's AI": Riley says OK first
        return lead && g === 'company' ? ['request', 'assign'] : ['request', 'task'];
      }
      case 'approve': return lead && (c.waiting || []).length ? ['approve'].concat(g === 'studio' ? ['build'] : []) : [];
      case 'askai': return ['askai'];
      case 'decision': return g === 'studio' && lead && c.studio && c.studio.build ? ['board', 'task', 'build'] : ['board', 'task'];
      case 'idea': return ['board'];
    }
    return [];
  }
  function chips(det, c = {}) {
    const reader = c.reader || {}, tier = reader.tier || 'guest';
    if (tier === 'agent' || !det || !det.intents || !det.intents.length) return [];
    const strong = det.intents.filter(i => i.conf >= SHOW);
    if (!strong.length) return [];
    const off = new Set(c.off || []), w = c.weights || {}, out = [], seen = new Set();
    for (const it of strong) {
      // your own message: only a date or a task you wrote
      if (c.mine && !(it.type === 'date' || it.type === 'task' || it.type === 'decision' || it.type === 'idea')) continue;
      for (const id of plan(it.type, tier, it.slots || {}, { ...c, reader })) {
        if (c.mine && !['calendar', 'task', 'board'].includes(id)) continue;
        if (seen.has(id) || off.has(id)) continue;
        if (id === 'myai' && (!reader.hasAI || (c.group === 'class' && c.aiHintsOnly && tier !== 'lead'))) continue;
        if ((id === 'playtest' && !(c.studio && c.studio.playtest)) || (id === 'build' && !(c.studio && c.studio.build))) continue;
        if (id === 'askai' && c.dm && !reader.hasAI && !c.aiOn) continue;
        if (typeof w[id] === 'number' && w[id] < 0.35) continue;
        const L = LABELS[id];
        let label = L.label;
        if (id === 'request') label = it.slots.who && it.slots.who.agent ? `Ask ${it.slots.who.name}` : label.replace('{name}', String((it.slots.who || {}).name || 'them').split(/\s+/)[0]);
        if (id === 'take' && c.group === 'friends' && L.friends) label = L.friends;
        if (id === 'askai' && c.group === 'class' && c.aiHintsOnly) label = L.hint;
        if (id === 'task' && tier !== 'lead' && (tier === 'guest' || c.group === 'class' || c.group === 'open')) label = 'Make a task';
        seen.add(id); out.push({ id, label, icon: L.icon, intent: it.type, slots: it.slots || {}, confirm: id === 'task' && tier !== 'lead' && (tier === 'guest' || c.group === 'class' || c.group === 'open') });
      }
    }
    return out.slice(0, c.group === 'friends' ? 2 : 3);
  }

  return { detect, chips, title, eventTitle, tierOf, groupOf, whenOf, namedRequest, GROUPS, LABELS, CHIPS, SHOW, version: 1 };
});

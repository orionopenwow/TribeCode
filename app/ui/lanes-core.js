// The Board, the pure part (feat/board). Shared by the browser (window.TribeLanesCore, used by app/ui/lanes.js), the
// host (server/lanes.js) and app/test/e2e_board.py through them. No model: word rules only, so it works with no AI.
//   guess(text) -> { lane, title }   lane: bug · decision · prompt · idea · plan · ask (a request) · idea by default
//   titleOf(text, lane) · LANES · LABEL
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.TribeLanesCore = api; })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const LANES = ['task', 'request', 'idea', 'prompt', 'plan', 'bug', 'decision', 'ask'];
  // the six a chat message can be saved to (a saved ask shows in Requests)
  const SAVE = ['ask', 'idea', 'prompt', 'plan', 'bug', 'decision'];
  const LABEL = { task: 'Tasks', request: 'Requests', ask: 'Requests', idea: 'Ideas', prompt: 'Prompts', plan: 'Plan', bug: 'Bugs', decision: 'Decisions' };

  const BUG = /\b(broken|broke|bug(gy|s)?|crash(es|ed|ing)?|doesn'?t work|does not work|not working|isn'?t working|won'?t (load|open|start|work|save)|glitch(y|es)?|freez(es|ing)|froze|error)\b/i;
  const NOT_BUG = /\b(heart ?broken|works now|is fixed|fixed it|no bugs?|bug[- ]?free)\b/i;
  const DECISION = /\blet'?s (go with|use|pick|choose|stick with|keep|do) |\bwe('ll| will)? go with\b|\b(we )?decided (to|on)\b|\bagreed (to|on)\b|\b(final (answer|call)|decision)\s*:/i;
  const PROMPT = /^\s*(prompt\s*:|you are (a|an)\b|act as\b|pretend (you|to be)\b|as an? (ai|expert|senior)\b|write (me )?(a|an)\b|generate (a|an|some)?\b|draft (a|an)\b|summari[sz]e (this|the)\b|rewrite (this|the)\b)|\{\{?[a-z_ ]+\}?\}|\[(your|insert) [a-z ]+\]/i;
  const IDEA = /\bwhat if\b|^\s*idea\s*[:\-]|\bhow about (we|a|an|adding|making)\b|\bwouldn'?t it be (cool|fun|nice|great)\b|\bit would be (cool|fun|nice|great)\b|\bmaybe we (could|can)\b|\bimagine (if|a)\b|\bcould we (add|try|make)\b/i;
  const PLAN = /\b(vision|roadmap|the plan|our plan|long[- ]term|north star|our goal|the goal is|focus on|priorit(y|ies|ize)|milestone|by (the )?(end of|next) (month|week|year)|we('re| are) building)\b/i;
  const ASK = /\b(can|could|would) (you|someone|somebody|anyone)\b|\bplease\b|\bcan we get\b|\bi need\b|\bwe need\b|\brequest\b/i;

  function guess(text) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    let lane = 'idea';
    if (!t) lane = 'idea';
    else if (BUG.test(t) && !NOT_BUG.test(t)) lane = 'bug';
    else if (DECISION.test(t)) lane = 'decision';
    else if (PROMPT.test(t) || (t.length > 220 && /\b(you|your)\b/i.test(t) && /\b(write|make|create|explain|list|give)\b/i.test(t))) lane = 'prompt';
    else if (IDEA.test(t)) lane = 'idea';
    else if (PLAN.test(t)) lane = 'plan';
    else if (ASK.test(t)) lane = 'ask';
    return { lane, title: titleOf(t, lane) };
  }
  // a short title from a message: the point, not the chatter around it
  function titleOf(text, lane) {
    let t = String(text || '').replace(/\s+/g, ' ').trim();
    t = t.replace(/^(hey|hi|ok|okay|so|um+|guys|team|folks|hmm+)[,!.]?\s+/i, '');
    if (lane === 'decision') t = t.replace(/^(ok(ay)?,?\s+)?(so\s+)?(let'?s|we('ll| will)?)\s+(go with|use|pick|choose|stick with|keep|do)\s+/i, 'Go with ').replace(/^(we )?decided (to|on)\s+/i, '').replace(/^(final (answer|call)|decision)\s*:\s*/i, '');
    if (lane === 'idea') t = t.replace(/^(idea\s*[:\-]\s*)/i, '').replace(/^(what if|how about|maybe we could|imagine if)\s+/i, m => /what if/i.test(m) ? 'What if ' : '');
    if (lane === 'prompt') t = t.replace(/^prompt\s*:\s*/i, '');
    t = t.replace(/\s*(please|pls|plz)\s*([?.!]*)$/i, '$2').replace(/[.!\s]+$/, '');
    if (lane !== 'idea') t = t.replace(/\?+$/, '');
    if (lane === 'prompt' && t.length > 70) t = t.slice(0, 70).replace(/\s+\S*$/, '') + '…';
    t = t.charAt(0).toUpperCase() + t.slice(1);
    return t.slice(0, 140) || 'From chat';
  }
  return { guess, titleOf, LANES, SAVE, LABEL, version: 1 };
});

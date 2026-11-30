// Invite your agent: the one way a person's own AI agent joins (server/inviteagent.js). It is the "An AI helper" choice
// of the one invite sheet (inviteone.js), which calls mount(el) to draw it. It began as Invite your Claude; Claude is
// now one kind among several, and a person can have one of each kind.
//   The picker: Claude Code, Claude Desktop, Claude on the web, Cursor, Codex CLI, ChatGPT, Gemini CLI, VS Code,
//     Windsurf, Cline, Zed and Something else. Each shows short numbered steps, the exact thing to paste (Copy, and
//     Download where it is a file) and one line on how it behaves. All of that text comes from the server
//     (preview.setups, built by server/agentshub.js setupFor): nothing about a tool's setup is written in this file.
//   No agent of that kind yet: the setup is shown with the key masked. The agent member is made when you press Copy or
//     Download, never when the sheet opens. Apps that sign in (Claude on the web, ChatGPT) get an address with no key
//     in it and a TribeCode page to approve on. Then "Waiting for your Cursor…" turns into "✓ Campw's Cursor joined".
//   Already have one (also a tool from Connect your AI): it is shown as already connected, with what it may do (chat,
//     docs, tasks, files, website, approvals), "Let it act as me for admin", Pause, Remove and its sign-ins. Two of
//     one kind (from before there was one way) both show, with a hint to merge them. A new key is one deliberate tap.
// Entry points: the sidebar row (#sf-claude), the People panel, the empty chat, the Agents Hub, Settings, Flint.
//   window.TribeInviteAgent = { open(opts), mount(el, opts), unmount(), access(el), card(), close(), icon(kind, size) }
//     open({ kind, alt }): opens the one sheet on "An AI helper". alt 'local' | 'free' (with kind 'ask'): that answer. kind: a choice ('code', 'cursor', 'chatgpt'…) or a kind
//                     ('claude', 'gemini'…); an older tool name ('claude-code', 'claude-ai') works too.
//     access(el): every agent's permissions block, for Settings.   card(): a small HTML card for the Agents Hub.
//   window.TribeInviteClaude: the same functions under their first name; open() lands on Claude.
(function () {
  'use strict';
  const C = window.TribeClient;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, k) => (window.TribeApp && window.TribeApp.toast ? window.TribeApp.toast(m, k) : null);
  const FROM_TOOL = { 'claude-code': 'code', 'claude-desktop': 'desktop', 'claude-ai': 'web', mcp: 'other', agent: 'other' };
  const KEY = 'tribecode.inviteclaude.kind';   // the last choice (the key keeps its first name so nobody's choice is lost)
  const API = '/invite-agent';
  let root = null, st = null, made = {}, pick = null, poll = 0, copiedCode = false, showSetup = {}, target = {}, ask = null;
  // The journey ("Bring an AI helper"): 'ask' = "Which AI do you already use?" (a first-timer starts here, nothing is
  // chosen for them), 'alt' = one of the three answers that are not a tool (a model on this computer, a free one, none),
  // 'tool' = the chosen tool: what it may do, the one thing to copy, waiting for its hello, then its first job.
  let stage = 'tool', alt = '', want = {};
  // feat/betajoin: before Copy, the helper's profile (aisetup.js) and its boxes are a draft per kind, put on it the
  // moment it is made. wscopes: boxes ticked by hand (else the preset's); wadmin: "act as me for admin".
  let prof = {}, wscopes = {}, wadmin = {};
  const AIS = () => window.TribeAISetup;
  const draftOf = k => (prof[k] = prof[k] || { name: kindInfo(k).name, avatar: 'mono', icon: '', color: AIS() ? AIS().colors()[0] : '#38C6B1', role: '', kind: k });
  const presetScopes = id => (((st && st.presets) || []).find(p => p.id === id) || { scopes: [] }).scopes;
  const presetFor = list => { const key = [...list].sort().join(); return (((st && st.presets) || []).find(p => [...p.scopes].sort().join() === key) || { id: '' }).id; };
  const memberOf = id => ((C.state && C.state().members) || []).find(m => m.id === id) || null;
  const DAY = 'tribecode.aihelper.day';   // the first-day checklist, per helper, on this device
  const dayGet = id => { try { return (JSON.parse(localStorage.getItem(DAY) || '{}') || {})[id] || {}; } catch { return {}; } };
  const daySet = (id, k) => { try { const all = JSON.parse(localStorage.getItem(DAY) || '{}') || {}; all[id] = { ...(all[id] || {}), [k]: 1 }; localStorage.setItem(DAY, JSON.stringify(all)); } catch {} };
  const JOBS = [
    ['intro', 'Introduce yourself in my private panel', 'Introduce yourself here in two sentences: what you are good at, and one thing you can do for me in this project today.'],
    ['next', 'Read the project and suggest 3 next steps', 'Read this project (the overview, the tasks and the main files) and suggest 3 next steps, shortest first. Do not change anything yet.'],
    ['fix', 'Fix one small thing', 'Find one small thing to fix in this project (a typo, a broken link or an unclear label). Tell me what it is and ask for my OK before you change it.'],
  ];
  const ALTS = [['local', 'A model on this computer', 'Ollama or LM Studio'], ['free', 'A free one', 'No account needed'], ['none', 'I don\'t have one', 'Start without, or try a free one']];

  const icon = (kind, size = 16) => (window.TribeIcons && window.TribeIcons.agent ? window.TribeIcons.agent(kind, size) : '');
  const picks = () => (st && st.picks) || [];
  const kindOfPick = id => (picks().find(p => p.id === id) || { kind: 'claude' }).kind;
  const kind = () => kindOfPick(pick);
  const kindInfo = k => ((st && st.kinds) || []).find(x => x.id === k) || { id: k, label: 'agent', short: 'agent', name: 'your agent' };
  const your = k => `your ${k === 'other' ? 'agent' : kindInfo(k).short}`;
  const agentsOf = k => ((st && st.agents) || []).filter(a => a.agentKind === k);
  const setupOf = id => { const k = kindOfPick(id); return (made[k] && made[k].setups && made[k].setups[id]) || st.preview.setups[id]; };
  const nameOf = k => { const a = agentsOf(k)[0]; return a ? a.name : made[k] && made[k].agent ? made[k].agent.name : kindInfo(k).name; };

  function resolvePick(want) {
    const ps = picks(), has = id => ps.some(p => p.id === id);
    const w = FROM_TOOL[want] || want;
    if (w && has(w)) return w;
    let remembered = ''; try { remembered = localStorage.getItem(KEY) || ''; } catch {}
    const ofKind = w && ps.filter(p => p.kind === w);
    if (ofKind && ofKind.length) {
      if (ofKind.some(p => p.id === remembered)) return remembered;
      if (w === 'claude' && matchMedia('(max-width: 820px)').matches) return 'web';   // a phone has no terminal
      return ofKind[0].id;
    }
    if (has(remembered)) return remembered;
    return matchMedia('(max-width: 820px)').matches ? 'web' : 'code';
  }
  const alive = () => !!(root && root.isConnected);
  function unmount() { clearInterval(poll); poll = 0; made = {}; root = null; ask = null; }
  function close() { if (window.TribeInvite && window.TribeInvite.isOpen()) window.TribeInvite.close(); unmount(); }
  function open(opts) {
    if (!C || !C.connected || !C.connected()) { if (window.TribeApp && window.TribeApp.openInvite) window.TribeApp.openInvite(); return; }
    if (window.TribeInvite) window.TribeInvite.open({ ...(opts || {}), who: 'agent' });
  }

  async function mount(el, opts) {
    unmount(); root = el; if (!el) return;
    const me = C.state().me || {};
    if (me.role === 'agent' || me.role === 'spectator' || me.guest) { el.innerHTML = `<p class="io-calm">${me.role === 'spectator' ? 'Spectators watch along, so they can\'t bring an AI in.' : 'Guests can\'t bring an AI in.'}</p>`; return; }
    copiedCode = false; made = {}; target = {}; ask = null; showSetup = {};
    // feat/easy-start: a tribe that lives in this browser has no address an AI could reach yet: say so, with the one button
    if (window.TribeOffline && window.TribeOffline.solo && window.TribeOffline.solo()) {
      el.innerHTML = `<div class="io-calm"><p>Your own AI (Claude, ChatGPT, Cursor and others) joins through a link once you share this tribe. Flint, the built-in helper, already works here.</p><button type="button" class="btn primary" id="ia-online">Share this tribe</button></div>`;
      el.querySelector('#ia-online').onclick = () => { if (window.TribeInvite && window.TribeInvite.close) window.TribeInvite.close(); if (window.TribeShare) window.TribeShare.online('agents'); };
      return;
    }
    el.innerHTML = '<p class="lead">Getting it ready…</p>';
    try { st = await C.api(API); } catch (e) { if (alive()) { if (window.TribeInvite && window.TribeInvite.cant) window.TribeInvite.cant(el, e, () => mount(el, opts)); else el.innerHTML = `<p class="io-calm">${esc(e.message)}</p>`; } return; }   // p10: the reason and the one fix
    if (!alive() || root !== el) return;
    const want0 = opts && opts.kind, mineAll = st.agents || [];
    if (want0 === 'ask' || (!want0 && !mineAll.length)) { stage = 'ask'; alt = ''; pick = null; }   // never connected an AI: the question comes first
    else {
      stage = 'tool'; pick = resolvePick(want0);
      // A returning person lands on a helper they have, not on a tool they never chose.
      if (!want0 && mineAll.length && !mineAll.some(a => a.agentKind === kind())) pick = resolvePick(mineAll[0].agentKind);
    }
    if (opts && (opts.alt === 'local' || opts.alt === 'free')) { stage = 'alt'; alt = opts.alt; pick = null; }   // Agents & office: "A model on this computer" / "A free AI in your browser"
    want = {}; prof = {}; wscopes = {}; wadmin = {};
    // Already here: show it and its access. A new key would cut a running session off, so the setup waits behind a button.
    if (opts && opts.fresh) showSetup[kind()] = true;
    draw(); watch();
  }
  const setupShown = k => !!showSetup[k] || !agentsOf(k).length;
  const merge = r => { const { token, setups, code, desktop, web, url, kind: _k, ...rest } = r; st = { ...st, ...rest }; };
  // Copy or Download: this is when the agent member is made (or, for one that exists, gets its new key).
  async function ensureKey() {
    const k = kind();
    if (made[k]) return made[k];
    const fresh = !agentsOf(k).length;
    try {
      const r = await C.api(API, { method: 'POST', body: { kind: k, pick, ...(target[k] ? { id: target[k] } : {}), ...(fresh ? (wscopes[k] ? { scopes: wscopes[k] } : { preset: want[k] || 'build' }) : {}) } }); made[k] = r; merge(r); showSetup[k] = true;
      // feat/betajoin: the profile and "act as me for admin" picked before Copy go on it now
      const ag = fresh && ((r.agents || []).find(a => a.agentKind === k) || r.agent);
      if (ag && ag.id) {
        if (prof[k] && AIS()) await AIS().apply(ag.id, prof[k]);
        if (wadmin[k] && st.canAdmin) { try { await C.api(API, { method: 'PUT', body: { id: ag.id, adminAsMe: true } }); } catch (e) { toast(e.message); } }
        try { merge(await C.api(API)); } catch {}
      }
    }
    catch (e) { toast(e.message); return null; }
    return made[k];
  }
  const copy = async t => { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } };
  const block = b => `<div class="cai-block ic-block"><div class="cai-bl"><span class="eyebrow">${esc(b.label)}</span><button type="button" class="btn cai-copy" data-ic-copy="${esc(b.id)}">Copy</button></div><pre class="cai-pre"${b.id === 'code' ? ' id="cc-cmd"' : ''} data-ic-text="${esc(b.id)}">${esc(b.text)}</pre></div>`;
  const blockOf = id => (setupOf(pick).blocks || []).find(b => b.id === id);

  function statusHtml(c, k) {
    if (c && c.paused) return `<div class="ic-status paused" data-ic-status><span class="cc-dot"></span>Paused · ${esc(c.name)} can't do anything until you resume it</div>`;
    if (c && c.joined) return `<div class="ic-status on" data-ic-status><span class="ic-check" aria-hidden="true">✓</span>${esc(c.name)} ${c.via === 'connect' ? 'is already connected' : 'joined'}${c.online ? ' · online now' : ''}</div>`;
    return `<div class="ic-status ic-wait" data-ic-status><span class="cc-dot"></span>Waiting for ${esc(your(k || (c && c.agentKind) || 'claude'))} to say hello…</div>`;
  }
  // The line under the picker: nothing made yet / waiting / joined.
  function topStatus() {
    const k = kind(), list = agentsOf(k), s = setupOf(pick);
    if (list.length) return list.length === 1 ? `<div id="ic-status">${statusHtml(list[0], k)}</div>` : '<div id="ic-status"></div>';
    if (made[k] || (s.signin && s.available)) return `<div id="ic-status">${statusHtml(null, k)}</div>`;
    const cap = your(k); if (s.signin) return `<div id="ic-status"><div class="ic-status ic-idle" data-ic-status>Nothing is made yet. ${esc(cap[0].toUpperCase() + cap.slice(1))} joins when you approve its sign-in.</div></div>`;
    return `<div id="ic-status"><div class="ic-status ic-idle" data-ic-status>Nothing is made yet. ${esc(cap[0].toUpperCase() + cap.slice(1))} gets its key when you press Copy${(s.blocks || []).some(b => b.file && !b.alt) ? ' or Download' : ''}.</div></div>`;
  }
  // The choices. big: the first question, where each one is a large card with a line under its name.
  function pickerHtml(big) {
    const have = new Set(((st && st.agents) || []).map(a => a.agentKind));
    return `<div class="cai-chips ic-kinds${big ? ' ic-big' : ''}" role="tablist" aria-label="Which AI">${picks().map(p => `<button type="button" role="tab" class="cai-chip ic-chip${p.id === pick ? ' on' : ''}" aria-selected="${p.id === pick}" data-ic-kind="${esc(p.id)}" data-ic-family="${esc(p.kind)}" title="${esc(p.sub)}${have.has(p.kind) ? ' · already here' : ''}">${icon(p.kind, big ? 18 : 14)}<span>${esc(p.name)}</span>${big ? `<small>${esc(p.sub)}</small>` : ''}${have.has(p.kind) ? '<i class="ic-has" aria-label="already here"></i>' : ''}</button>`).join('')}</div>`;
  }
  const altsHtml = () => `<div class="ic-alts">${ALTS.map(([id, name, sub]) => `<button type="button" class="cai-chip ic-chip ic-altb${alt === id ? ' on' : ''}" data-ic-alt="${id}">${window.TribeIcons ? window.TribeIcons.svg(id === 'local' ? 'monitor' : id === 'free' ? 'sparkle' : 'help', 18) : ''}<span>${esc(name)}</span><small>${esc(sub)}</small></button>`).join('')}</div>`;
  const eyebrow = (n, t) => `<div class="ic-step"><span class="ic-n" aria-hidden="true">${n}</span><span class="eyebrow">${esc(t)}</span></div>`;
  // The three plain choices for what it may do. Each is a set of the boxes under it, nothing more.
  function presetsHtml(cur) {
    return `<div class="ic-presets" role="radiogroup" aria-label="What it may do">${((st && st.presets) || []).map(p => `<button type="button" role="radio" aria-checked="${p.id === cur}" class="ic-preset${p.id === cur ? ' on' : ''}" data-ic-preset="${esc(p.id)}"><b>${esc(p.label)}</b><small>${esc(p.line)}</small></button>`).join('')}</div>`;
  }
  const ADMIN_WARN = '<small>Off by default. Host-only things (hosting, keys, backups) always stay yours.</small><small class="ic-warn">Turned on, it can change roles and settings as you.</small>';
  const ASYOU = '<p class="faint ic-small ic-asyou">It acts as you, and never above your own role. You can change this any time.</p>';
  // A way in that is not a tool: nobody is left without an AI to try.
  function altHtml() {
    const go = (id, label, primary) => `<button type="button" class="btn${primary ? ' primary' : ''}" data-ic-go="${id}">${esc(label)}</button>`;
    const card = (title, line, btn) => `<div class="ic-opt"><div><b>${esc(title)}</b><small>${esc(line)}</small></div>${btn}</div>`;
    const browser = card('A small model in this browser', 'Free, no account. One download, then it runs on this device.', go('brain', 'Set it up'));
    const bridge = card('A free chat AI, by copy and paste', 'Use the free plan of ChatGPT, Gemini, Claude or another chat page. You copy a question out and paste the answer back.', go('bridge', 'Open copy and paste'));
    const flint = card('Flint, with no AI at all', 'The built-in guide answers, writes and plans without any AI. Ask him at the bottom of the screen.', go('flint', 'Ask Flint', true));
    if (alt === 'local') return `<h3 class="ic-qt">A model on this computer</h3><p class="lead">Ollama or LM Studio can power Flint, the built-in guide, and the app's own writing and summaries. Nothing leaves this computer.</p>
      ${card('Use it as Flint\'s brain', 'Pick Ollama, or paste the address LM Studio shows for its local server.', go('brain', 'Choose Flint\'s brain', true))}
      <p class="faint ic-small">To have a local model join as a helper of its own, run it inside a tool that can connect, such as Cline or Zed, and pick that tool.</p>`;
    if (alt === 'free') return `<h3 class="ic-qt">A free one</h3><p class="lead">Two ways that need no account here.</p>${browser}${bridge}`;
    return `<h3 class="ic-qt">No AI yet? You can still start.</h3><p class="lead">Pick any of these. You can bring an AI of your own later.</p>${flint}${browser}${bridge}`;
  }
  // After its hello: its face, a first job to watch, the first-day list and where to find it.
  function welcomeHtml(c) {
    const d = dayGet(c.id), n = esc(c.name);
    const list = [['hello', 'It said hello', true], ['job', 'Give it a first job', !!d.job], ['may', 'Choose what it may do', !!d.may], ['about', 'Write a line about it', !!d.about]];
    return `<section class="ic-welcome" id="ic-welcome" data-ic-welcome="${esc(c.id)}">
      <div class="ic-wh"><span class="ic-face" style="background:${esc(c.color || 'var(--live)')}" aria-hidden="true">${icon(c.agentKind, 18)}</span><div class="ic-wt"><b>${n}</b><small class="ic-about">${esc(c.about || '')}</small><small class="ic-doing"><i class="ic-bdot" aria-hidden="true"></i><span>${esc(c.doing || '')}</span></small></div></div>
      ${eyebrow(4, 'Give it a first job')}
      <p class="faint ic-small">About 30 seconds. The answer arrives in your private panel, where only you see it.</p>
      <div class="ic-jobs">${JOBS.map(([id, label]) => `<button type="button" class="btn ic-job" data-ic-job="${id}">${esc(label)}</button>`).join('')}</div>
      <div class="ic-step"><span class="eyebrow">Its first day</span></div>
      <ul class="ic-day">${list.map(([id, t, done]) => `<li class="${done ? 'done' : ''}" data-ic-day="${id}"><i aria-hidden="true">${done ? '✓' : ''}</i><span>${esc(t)}</span></li>`).join('')}</ul>
      <div class="ic-step"><span class="eyebrow">Where to find it</span></div>
      <div class="ic-find"><button type="button" class="btn sm" data-ic-find="panel">Your private panel</button><button type="button" class="btn sm" data-ic-find="agents">Agents &amp; office</button><span class="faint ic-small">Or type @ and its name in any channel.</span></div>
      <div class="ic-row ic-me"><label class="ic-small faint" for="ic-about-${esc(c.id)}">About it</label><input class="input ic-aboutin" id="ic-about-${esc(c.id)}" data-ic-about maxlength="140" value="${esc(c.about || '')}" autocomplete="off"><button type="button" class="btn sm" data-ic-about-save>Save</button></div>
    </section>`;
  }
  // Before Copy: the three choices, then the same boxes ticked by hand, then admin (off, with its warning).
  function wantHtml(k) {
    const on = new Set(wscopes[k] || presetScopes(want[k] || 'build')), cur = wscopes[k] ? presetFor(wscopes[k]) : (want[k] || 'build');
    return `${presetsHtml(cur)}<div class="ic-scopes ic-wscopes">${(st.all || []).map(s => `<label class="ic-scope"><input type="checkbox" data-ic-wscope="${esc(s.id)}"${on.has(s.id) ? ' checked' : ''}><span>${esc(s.label)}</span></label>`).join('')}</div>
      ${st.canAdmin ? `<label class="ic-scope ic-admin"><input type="checkbox" data-ic-wadmin${wadmin[k] ? ' checked' : ''}><span>Let it act as me for admin${ADMIN_WARN}</span></label>` : ''}`;
  }
  function setupHtml() {
    const k = kind(), s = setupOf(pick), has = agentsOf(k).length > 0;
    if (!setupShown(k)) {
      return `<button type="button" class="btn primary" id="ic-new">Show me the setup again</button>
        <p class="ic-note faint">Use it to connect again, or on another computer. It stays the same helper. Copy makes a new key, and the old one stops working.</p>`;
    }
    if (!s.available) return `<div class="ic-need"><p>${esc(s.why)}</p><button type="button" class="btn primary" id="ic-public">Work with friends anywhere</button></div>`;
    const masked = !made[k];
    const hint = masked && has && !s.signin ? '<p class="ic-note faint">Copy makes a new key. The old one stops working at that moment.</p>' : '';
    const main = s.blocks.filter(b => !b.alt), alt = s.blocks.filter(b => b.alt), file = main.find(b => b.file);
    // Claude Code's steps follow the Copy button: step 1 is struck through and step 2 says where to paste.
    const steps = pick === 'code' && copiedCode ? [['done', esc(s.steps[0])], ['now', '<b>Copied — paste it in your terminal</b> and press Enter.'], ...s.steps.slice(2).map(t => ['', esc(t)])] : s.steps.map(t => ['', esc(t)]);
    return `<ol class="cai-steps ic-steps">${steps.map(([c, t]) => `<li${c ? ` class="${c}"` : ''}>${t}</li>`).join('')}</ol>
      ${hint}${main.map(block).join('')}
      ${file ? `<div class="ic-row"><button type="button" class="btn" id="ic-dl" data-ic-dl="${esc(file.id)}">Download ${esc(file.file)}</button>${s.note ? `<span class="faint ic-small">${esc(s.note)}</span>` : ''}</div>` : s.note ? `<p class="faint ic-small ic-filenote">${esc(s.note)}</p>` : ''}
      ${alt.map(b => `<details class="cai-alt"><summary>${esc(b.label)}</summary>${block(b)}${b.file ? `<div class="ic-row"><button type="button" class="btn sm" data-ic-dl="${esc(b.id)}">Download ${esc(b.file)}</button></div>` : ''}${b.nokey && !s.signin && pick !== 'other' ? `<p class="faint ic-small ic-filenote">It opens a TribeCode page in your browser: approve it there, and it joins as ${esc(s.as)}.</p><div class="ic-approve" id="ic-approve">${approveHtml()}</div>` : ''}</details>`).join('')}
      ${pick === 'code' ? '<details class="cc-what"><summary>What\'s a terminal?</summary><p>The window where you type commands. On Windows, open the Start menu, type <b>PowerShell</b> and press Enter. On a Mac, open <b>Terminal</b> (Applications › Utilities). Paste the line, press Enter, and Claude Code joins. No Claude Code yet? Install it first, then come back to this line.</p></details>' : ''}
      ${s.signin ? `<div class="ic-approve" id="ic-approve">${approveHtml()}</div>` : ''}
      <p class="ic-behaves ic-small"><span class="ic-bdot" aria-hidden="true"></span><span>${esc(s.behaves)}${s.docs ? ` Exact menus can change between versions: <a href="${esc(s.docs)}" target="_blank" rel="noopener">its MCP docs</a>.` : ''}</span></p>
      ${s.anymcp ? `<section class="ic-anymcp" id="ic-anymcp"><span class="eyebrow">Any other MCP app</span><h4>Works with anything that speaks MCP</h4><p>Most apps take the address and header above. An app that only starts a program uses tribecode-mcp.js: a small file with no installs. The key goes in its settings, never in the command.</p><div class="ic-row"><button type="button" class="btn" id="ic-bridge-dl">Download tribecode-mcp.js</button></div></section>` : ''}
      ${st.intro ? `<div class="cai-block ic-block ic-intro" id="ic-intro"><div class="cai-bl"><span class="eyebrow">Then paste this in your AI</span><button type="button" class="btn cai-copy" id="ic-intro-copy">Copy</button></div><p class="ic-introtext">${esc(st.intro)}</p></div>` : ''}
      ${s.bridge ? '<p class="faint ic-small ic-nomcp">An AI that can\'t use MCP at all (a chat page with no connectors)? <button type="button" class="linkish" id="ic-bridge">Use the copy-and-paste bridge</button></p>' : ''}`;
  }
  // An app that signs in: the TribeCode page it opens may be on an address this browser isn't signed in to (the host
  // uses localhost, the app opens the public one). That page then shows a short code; typing it here approves from the app.
  function approveHtml() {
    if (ask) return `<p class="ic-askline"><b>${esc(ask.client)}</b> wants to join as <b>${esc(nameOf(ask.kind || kind()))}</b>. It will return to <b>${esc(ask.host)}</b>.${ask.loopback ? ' That is an app on a computer, not a website.' : ''}</p>
      <div class="ic-row"><button type="button" class="btn primary" id="ic-ask-yes">Approve</button><button type="button" class="btn" id="ic-ask-no">Not now</button></div>`;
    return `<label class="ic-codelab" for="ic-code">Did the page show a code? Type it here to approve.</label>
      <div class="ic-row"><input class="input ic-code" id="ic-code" maxlength="7" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABC234" aria-label="Approval code"><button type="button" class="btn" id="ic-code-go">Check</button></div>`;
  }
  function connectionsHtml(c) {
    const list = c.connections || []; if (!list.length) return '';
    const when = t => { try { return new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }); } catch { return ''; } };
    return `<div class="ic-conns"><span class="eyebrow">Signed in</span><ul class="ic-connlist">${list.map(g => `<li><span><b>${esc(g.client)}</b><small>${esc(g.host)} · since ${esc(when(g.created))} · last used ${esc(when(g.used))}</small></span><button type="button" class="btn sm" data-ic-revoke="${esc(g.id)}">Sign out</button></li>`).join('')}</ul></div>`;
  }
  // One agent's block. first: it carries the ids older callers know (#ic-access, #ic-admin, #ic-pause, #ic-remove).
  // head: show whose block this is (two of one kind in the sheet; every agent in Settings).
  function accessHtml(c, first, head, twin) {
    const on = new Set(c.scopes || []), inv = c.via === 'invite';
    return `<section class="ic-access"${first ? ' id="ic-access"' : ''} data-ic-of="${esc(c.id)}" data-ic-agentkind="${esc(c.agentKind)}">
      ${AIS() ? `<div class="ic-prof" data-ic-prof="${esc(c.id)}">${AIS().html(AIS().fromMember({ ...(memberOf(c.id) || {}), ...c, agentProfile: (memberOf(c.id) || {}).agentProfile, profile: (memberOf(c.id) || {}).profile }, c.agentKind), { id: c.id })}</div>` : ''}
      ${head ? `<div class="ic-who"><span class="ic-kicon" aria-hidden="true">${icon(c.agentKind, 16)}</span><b>${esc(c.name)}</b><span class="ppl-ai">AI</span><small class="faint">${inv ? 'invited by you' : 'from Connect your AI'}</small></div>${statusHtml(c)}` : ''}
      <div class="ic-ah"><span class="eyebrow">What it can do</span><span class="faint ic-small">Everything you can, never more</span></div>
      ${presetsHtml(c.preset || '')}${ASYOU}
      <div class="ic-scopes">${(st.all || []).map(s => `<label class="ic-scope"><input type="checkbox" data-ic-scope="${esc(s.id)}"${on.has(s.id) ? ' checked' : ''}><span>${esc(s.label)}</span></label>`).join('')}</div>
      ${st.canAdmin && inv ? `<label class="ic-scope ic-admin"><input type="checkbox" data-ic-admin${first ? ' id="ic-admin"' : ''}${c.adminAsMe ? ' checked' : ''}><span>Let it act as me for admin${ADMIN_WARN}</span></label>` : ''}
      ${connectionsHtml(c)}
      <div class="ic-row ic-ctl"><label class="ic-pause"><input type="checkbox" data-ic-pause${first ? ' id="ic-pause"' : ''}${c.paused ? ' checked' : ''}><span>Pause</span></label><span class="ic-flex"></span>${twin ? `<button type="button" class="btn sm" data-ic-keep title="Keep this one and remove the other">Keep only this one</button>` : ''}<button type="button" class="btn ic-remove" data-ic-remove${first ? ' id="ic-remove"' : ''} title="It leaves, and its key stops working">Remove</button></div>
      ${first ? `<p class="faint ic-small">It can't read anyone's private messages, approve requests or invite people. ${inv ? `It's limited to ${esc(st.rate || 120)} actions a minute, and everything` : 'Everything'} it does is labelled ${esc(c.name)}.</p>` : ''}</section>`;
  }
  function draw() {
    if (!alive() || !st) return;
    if (stage !== 'tool') {
      root.innerHTML = `<div class="ic-q"><span class="eyebrow">Bring an AI helper</span>${stage === 'ask' ? '<h3 class="ic-qt">Which AI do you already use?</h3><p class="lead">Pick one. You get the shortest way to bring it in, and you choose what it may do.</p>' : ''}</div>
        ${stage === 'ask' ? `${pickerHtml(true)}<div class="ic-step"><span class="eyebrow">Not one of these?</span></div>${altsHtml()}<div id="ic-status" hidden></div><p class="faint ic-small ic-other">Qwen Code, Goose, Continue or another tool with a plain key of its own? <button type="button" class="linkish" id="ic-other">Connect another AI</button></p>` : `<div class="ic-altpane" id="ic-alt" data-ic-altpane="${esc(alt)}">${altHtml()}</div><button type="button" class="linkish ic-back" id="ic-back">Back to the question</button>`}`;
      return wire();
    }
    const k = kind(), list = agentsOf(k), has = list.length > 0, K = kindInfo(k), plural = k === 'other' ? 'agents here' : `${K.short}s`;
    const others = (st.agents || []).filter(a => a.agentKind !== k);
    const hello = list.length === 1 && list[0].joined && list[0].via === 'invite' && !list[0].paused ? list[0] : null;
    const cur = picks().find(x => x.id === pick) || { id: pick, kind: k, name: K.label };
    // The chosen tool is one row; Change goes back to the question. The cards stay in the page (hidden) under the same
    // data-ic-kind, so another module (or a test) can still pick one directly.
    root.innerHTML = `<div class="ic-q"><span class="eyebrow">Bring an AI helper</span></div>${eyebrow(1, 'Your AI')}
      <div class="ic-chosen" id="ic-chosen"><span class="ic-cur on" data-ic-kind="${esc(cur.id)}" data-ic-family="${esc(cur.kind)}">${icon(cur.kind, 16)}<b>${esc(cur.name)}</b></span><button type="button" class="linkish ic-change" id="ic-change">Change</button></div>
      <div class="ic-allkinds" hidden>${pickerHtml()}</div>
      <p class="lead">${has ? (list[0].via === 'connect' && list.length === 1 ? `<b>${esc(list[0].name)}</b> is already connected, so there is nothing new to make. Narrow it, pause it or remove it here.` : `<b>${esc(list[0].name)}</b> works next to you, with your access and never more. Narrow it, pause it or remove it any time.`)
        : `It joins next to you as <b>${esc(nameOf(k))}</b>, with your access and never more. Narrow it, pause it or remove it any time.`}</p>
      ${!has && AIS() ? `${eyebrow(2, 'Its profile')}<div id="ic-prof">${AIS().html(draftOf(k))}</div>` : ''}
      ${!has ? `${eyebrow(AIS() ? 3 : 2, 'What it may do')}<div id="ic-want">${wantHtml(k)}</div>${ASYOU}` : ''}
      ${setupShown(k) ? eyebrow(has ? 2 : AIS() ? 4 : 3, 'Connect it') : ''}
      ${topStatus()}
      ${hello ? welcomeHtml(hello) : ''}
      ${list.length > 1 ? `<div class="ic-merge" id="ic-merge"><b>You have two ${esc(plural)}.</b> Both keep working. One is enough: pick the one you use with <b>Keep only this one</b>, and the other is removed.</div>` : ''}
      <div class="ic-setup" id="ic-setup">${setupHtml()}</div>
      ${list.map((c, i) => accessHtml(c, i === 0, list.length > 1, list.length > 1)).join('')}
      ${others.length ? `<p class="faint ic-small ic-also">Also yours, one of each kind: ${others.map(a => `<button type="button" class="linkish" data-ic-goto="${esc(a.agentKind)}">${esc(a.name)}</button>`).join(' · ')}</p>` : ''}
      <p class="faint ic-small ic-other">Qwen Code, Goose, Continue or another tool with a plain key of its own? <button type="button" class="linkish" id="ic-other">Connect another AI</button></p>`;
    wire();
  }
  function download(b) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([b.text], { type: /\.json$/.test(b.file) ? 'application/json' : 'text/plain' })); a.download = b.file;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function wire() {
    const body = root;
    body.querySelectorAll('[data-ic-alt]').forEach(b => b.onclick = () => { stage = 'alt'; alt = b.dataset.icAlt; draw(); });
    const bk = body.querySelector('#ic-back'); if (bk) bk.onclick = () => { stage = 'ask'; alt = ''; draw(); };
    body.querySelectorAll('[data-ic-go]').forEach(b => b.onclick = () => {
      const g = b.dataset.icGo; close();
      if (g === 'brain' && window.TribeBrain && window.TribeBrain.open) window.TribeBrain.open();
      else if (g === 'bridge' && window.TribeAIBridge && window.TribeAIBridge.open) window.TribeAIBridge.open({});
      else if (g === 'flint' && window.TribeFlint && window.TribeFlint.focus) window.TribeFlint.focus();
    });
    const rewant = () => { const el = body.querySelector('#ic-want'); if (el) { el.innerHTML = wantHtml(kind()); wire(); } };
    body.querySelectorAll('#ic-want [data-ic-preset]').forEach(b => b.onclick = () => { want[kind()] = b.dataset.icPreset; delete wscopes[kind()]; rewant(); });
    body.querySelectorAll('#ic-want [data-ic-wscope]').forEach(x => x.onchange = () => { const k = kind(), list = [...body.querySelectorAll('#ic-want [data-ic-wscope]:checked')].map(y => y.dataset.icWscope); wscopes[k] = list; want[k] = presetFor(list) || want[k]; rewant(); });
    const wa = body.querySelector('#ic-want [data-ic-wadmin]'); if (wa) wa.onchange = () => { wadmin[kind()] = wa.checked; };
    const pr = body.querySelector('#ic-prof [data-ais]'); if (pr && AIS() && pr.dataset.ais === 'draft') AIS().wire(body.querySelector('#ic-prof'), { draft: draftOf(kind()) });
    const wl = body.querySelector('[data-ic-welcome]'); if (wl) wireWelcome(wl, wl.dataset.icWelcome);
    if (stage !== 'tool') { body.querySelectorAll('[data-ic-kind]').forEach(b => b.onclick = () => { stage = 'tool'; pick = b.dataset.icKind; ask = null; copiedCode = false; try { localStorage.setItem(KEY, pick); } catch {} draw(); watch(); }); const o2 = body.querySelector('#ic-other'); if (o2) o2.onclick = () => { const A = window.TribeApp; close(); if (A && A.connectClaude) A.connectClaude({ tool: 'codex', fresh: true }); }; return; }
    const chg = body.querySelector('#ic-change'); if (chg) chg.onclick = () => { stage = 'ask'; alt = ''; draw(); };
    body.querySelectorAll('.ic-kinds [data-ic-kind]').forEach(b => b.onclick = () => { pick = b.dataset.icKind; ask = null; copiedCode = false; try { localStorage.setItem(KEY, pick); } catch {} draw(); });
    body.querySelectorAll('[data-ic-goto]').forEach(b => b.onclick = () => { pick = resolvePick(b.dataset.icGoto); ask = null; draw(); });
    body.querySelectorAll('[data-ic-copy]').forEach(b => b.onclick = async () => {
      const id = b.dataset.icCopy, first = blockOf(id); if (!first) return;
      // An address an app signs in with has no key in it: nothing to make. Everything else carries the key, so this is the moment.
      if (!first.nokey && (!await ensureKey() || !alive())) return;
      const ok = await copy((blockOf(id) || first).text);
      if (pick === 'code') copiedCode = true;
      draw(); watch();
      toast(ok ? (id === 'code' ? 'Copied — paste it in your terminal' : 'Copied') : 'Select the text and copy it.');
    });
    body.querySelectorAll('[data-ic-dl]').forEach(b => b.onclick = async () => {
      const id = b.dataset.icDl; if (!blockOf(id)) return;
      if (!await ensureKey() || !alive()) return;
      download(blockOf(id)); draw(); watch();
    });
    const pub = body.querySelector('#ic-public'); if (pub) pub.onclick = async () => {
      pub.disabled = true; pub.textContent = 'Turning it on…';
      try { await C.api('/share/public', { method: 'POST', body: {} }); st = { ...st, ...(await C.api(API)) }; made = {}; draw(); } catch (e) { pub.disabled = false; pub.textContent = 'Work with friends anywhere'; toast((C.state().me || {}).role === 'host' ? e.message : 'Ask the host to turn on "Work with friends anywhere" in Settings.'); }
    };
    const nk = body.querySelector('#ic-new'); if (nk) nk.onclick = () => { const k = kind(); showSetup[k] = true; delete made[k]; target[k] = (agentsOf(k)[0] || {}).id || ''; draw(); };
    const ot = body.querySelector('#ic-other'); if (ot) ot.onclick = () => { const A = window.TribeApp; close(); if (A && A.connectClaude) A.connectClaude({ tool: 'codex', fresh: true }); };
    const bdl = body.querySelector('#ic-bridge-dl'); if (bdl) bdl.onclick = async () => {   // feat/agentyoke: the stdio bridge (plain code, no key in it)
      try { const r = await fetch((C.base ? C.base() : '') + '/api/agents/tribecode-mcp.js'); if (!r.ok) throw new Error('Could not get the file.'); download({ file: 'tribecode-mcp.js', text: await r.text() }); } catch (e) { toast(e.message); }
    };
    const ic = body.querySelector('#ic-intro-copy'); if (ic) ic.onclick = async () => { try { await navigator.clipboard.writeText(st.intro); ic.textContent = 'Copied'; } catch { toast('Select the text and copy it.'); } };
    const br = body.querySelector('#ic-bridge'); if (br) br.onclick = () => { close(); if (window.TribeAIBridge && window.TribeAIBridge.open) window.TribeAIBridge.open({}); else toast('The copy-and-paste bridge is in Agents & office: Use any free AI.'); };
    body.querySelectorAll('[data-ic-of]').forEach(sec => wireAccess(sec, sec.dataset.icOf, draw));
    wireApprove();
  }
  function wireApprove() {
    const go = root && root.querySelector('#ic-code-go'), inp = root && root.querySelector('#ic-code');
    const redraw = () => { const el = root && root.querySelector('#ic-approve'); if (el) { el.innerHTML = approveHtml(); wireApprove(); } };
    if (go && inp) {
      const check = async () => { const code = inp.value.trim(); if (!code) return inp.focus(); try { ask = { ...(await C.api('/agent-auth?code=' + encodeURIComponent(code))), code }; redraw(); } catch (e) { toast(e.message); } };
      go.onclick = check; inp.onkeydown = e => { if (e.key === 'Enter') check(); };
    }
    const yes = root && root.querySelector('#ic-ask-yes'), no = root && root.querySelector('#ic-ask-no');
    const send = async allow => { const a = ask; ask = null; try { const r = await C.api('/agent-auth', { method: 'POST', body: { code: a.code, allow } }); toast(allow ? `Approved. ${r.name || 'Your agent'} is signing in.` : 'Declined. Nothing was shared.'); st = { ...st, ...(await C.api(API)) }; draw(); } catch (e) { toast(e.message); redraw(); } };
    if (yes) yes.onclick = () => send(true); if (no) no.onclick = () => send(false);
  }
  function wireWelcome(sec, cid) {
    const put = async (patch, msg, flag) => { try { Object.assign(st, await C.api(API, { method: 'PUT', body: { ...patch, id: cid } })); if (flag) daySet(cid, flag); draw(); toast(msg); } catch (e) { toast(e.message); } };
    sec.querySelectorAll('[data-ic-job]').forEach(b => b.onclick = async () => {
      const job = JOBS.find(j => j[0] === b.dataset.icJob), A = window.TribeAskAgent; if (!job || !A || !A.send) return;
      b.disabled = true;
      const r = await A.send({ text: job[2], src: 'first-job', to: cid });
      if (!r.ok) { b.disabled = false; return toast(r.note); }
      daySet(cid, 'job'); close(); if (A.openMine) A.openMine();
    });
    const ai = sec.querySelector('[data-ic-about]'), as = sec.querySelector('[data-ic-about-save]');
    if (ai && as) { const go = () => put({ about: ai.value }, 'Saved. It shows on its People card.', 'about'); as.onclick = go; ai.onkeydown = e => { if (e.key === 'Enter') go(); }; }
    sec.querySelectorAll('[data-ic-find]').forEach(b => b.onclick = () => { const w = b.dataset.icFind; close(); if (w === 'panel' && window.TribeAskAgent) window.TribeAskAgent.openMine(); else if (w === 'agents') { if (window.TribeShell && C.project && C.project()) window.TribeShell.go('ws-agents'); else if (window.TribeAgentsHub) window.TribeAgentsHub.open({ global: true }); } });
  }
  // One agent's controls. `after` repaints whoever shows them (the sheet, or Settings).
  function wireAccess(sec, cid, after) {
    const mineOf = () => (st.agents || []).find(x => x.id === cid) || {};
    const put = async (patch, msg) => { try { Object.assign(st, await C.api(API, { method: 'PUT', body: { ...patch, id: cid } })); after(); toast(msg || 'Saved.'); } catch (e) { toast(e.message); } };
    const gone = async (id, msg) => { try { const r = await C.api(API + '?id=' + encodeURIComponent(id), { method: 'DELETE' }); for (const k of Object.keys(made)) if (made[k].agent && made[k].agent.id === id) delete made[k]; st = { ...st, ...(await C.api(API)) }; after(); toast(typeof msg === 'function' ? msg(r) : msg); } catch (e) { toast(e.message); } };
    sec.querySelectorAll('[data-ic-preset]').forEach(b => b.onclick = () => { daySet(cid, 'may'); put({ preset: b.dataset.icPreset }); });
    sec.querySelectorAll('[data-ic-scope]').forEach(c => c.onchange = () => put({ scopes: [...sec.querySelectorAll('[data-ic-scope]:checked')].map(x => x.dataset.icScope) }));
    const ad = sec.querySelector('[data-ic-admin]'); if (ad) ad.onchange = () => put({ adminAsMe: ad.checked });
    const pa = sec.querySelector('[data-ic-pause]'); if (pa) pa.onchange = () => put({ paused: pa.checked }, pa.checked ? 'Paused. It can\'t do anything until you resume it.' : 'Resumed.');
    const pf = sec.querySelector('[data-ic-prof]'); if (pf && AIS()) { const m = memberOf(cid) || {}, c = mineOf(); AIS().wire(pf, { id: cid, d: AIS().fromMember({ ...m, ...c, agentProfile: m.agentProfile, profile: m.profile }, c.agentKind) }); }
    const rm = sec.querySelector('[data-ic-remove]'); if (rm) rm.onclick = () => gone(cid, r => `Removed. Its key stopped working.${r && r.remove ? (/^[a-z]+ mcp /.test(r.remove) ? ' In your terminal: ' : ' Then: ') + r.remove : ''}`);
    const kp = sec.querySelector('[data-ic-keep]'); if (kp) kp.onclick = () => {
      if (kp.dataset.sure !== '1') { kp.dataset.sure = '1'; kp.textContent = 'Remove the other one?'; kp.classList.add('ic-remove'); return; }
      const other = (st.agents || []).find(x => x.id !== cid && x.agentKind === mineOf().agentKind); if (other) gone(other.id, `Merged. ${other.name} was removed; its key stopped working.`);
    };
    sec.querySelectorAll('[data-ic-revoke]').forEach(b => b.onclick = async () => { b.disabled = true; try { Object.assign(st, await C.api(API + '/connections/' + encodeURIComponent(b.dataset.icRevoke), { method: 'DELETE' })); after(); toast('Signed out there. It has to sign in again to come back.'); } catch (e) { b.disabled = false; toast(e.message); } });
  }
  const paintStatus = () => { const el = root && root.querySelector('#ic-status'); if (!el) return; const tmp = document.createElement('div'); tmp.innerHTML = topStatus(); el.innerHTML = tmp.firstElementChild.innerHTML; };
  const sig = list => JSON.stringify((list || []).map(c => [c.id, c.name, c.paused, c.connections, !!c.joined, c.doing]));
  const joinedIds = list => new Set((list || []).filter(c => c.joined).map(c => c.id));
  const said = new Set();   // "✓ … joined" is said once per agent, whichever of the poll and the push sees it first
  function watch() {
    clearInterval(poll); poll = 0;
    if (!alive()) return;
    const tick = async () => {
      if (!alive() || !root.getClientRects().length) { clearInterval(poll); poll = 0; return; }   // closed (Esc, the backdrop, another sheet)
      try {
        const r = await C.api(API); if (!alive()) return;
        const before = sig(st.agents), was = joinedIds(st.agents);
        st = { ...st, ...r };
        if (before !== sig(r.agents)) draw(); else paintStatus();   // a sign-in made (or ended) one
        for (const c of r.agents || []) if (c.joined && c.via === 'invite' && !was.has(c.id) && !said.has(c.id)) { said.add(c.id); toast(`✓ ${c.name} joined`); }
      } catch {}
    };
    poll = setInterval(tick, 2000);
  }
  if (C && C.on) C.on('ws', m => {
    if (!m || m.type !== 'agent-joined' || !m.agent) return;
    if (alive() && st) { const c = (st.agents || []).find(x => x.id === m.agent.id); if (c) { c.joined = c.joined || new Date().toISOString(); c.online = true; if (!c.doing || c.doing === 'not here yet') c.doing = 'here and listening'; } if (stage === 'tool') draw(); }
    if (!said.has(m.agent.id)) { said.add(m.agent.id); toast(`✓ ${m.agent.name} joined`); }
  });

  // ---------- for other modules ----------
  // Every agent's permissions block (Settings renders it wherever it likes).
  async function access(el) {
    if (!el) return;
    try { st = await C.api(API); } catch (e) { el.innerHTML = `<p class="faint">${esc(e.message)}</p>`; return; }
    const paint = () => {
      const list = st.agents || [];
      if (!list.length) { el.innerHTML = '<p class="faint">You haven\'t invited an AI agent yet.</p><button type="button" class="btn primary" data-ic-open>Invite your agent</button>'; return; }
      const twins = k => list.filter(x => x.agentKind === k).length > 1;
      el.innerHTML = (list.length === 1 ? statusHtml(list[0]) : '') + list.map((c, i) => accessHtml(c, i === 0, list.length > 1, twins(c.agentKind))).join('')
        + '<p class="faint ic-small ic-more">One of each kind: your Claude, your Cursor, your Codex… <button type="button" class="linkish" data-ic-open>Invite another agent</button></p>';
      el.querySelectorAll('[data-ic-of]').forEach(sec => wireAccess(sec, sec.dataset.icOf, paint));
    };
    paint();
  }
  // A card for the Agents Hub: plain HTML, the button opens the sheet through a delegated click.
  const card = () => `<div class="ic-hubcard"><span class="ppl-ai">AI</span><div><b>Invite your agent</b><small>Claude, Cursor, Codex, ChatGPT, Gemini and more. It joins next to you, with your access and never more.</small></div><button type="button" class="btn sm" data-ic-open>Invite</button></div>`;
  // Anything with data-ic-open opens the sheet; data-ic-open="cursor" (a choice or a kind) opens it there.
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-ic-open]'); if (b) { e.preventDefault(); open(b.dataset.icOpen ? { kind: b.dataset.icOpen } : undefined); } });

  window.TribeInviteAgent = { open, mount, unmount, access, card, close, icon };
  // The first name of all this. open() with no kind lands on Claude, as it always did.
  window.TribeInviteClaude = { open: opts => open({ kind: 'claude', ...(opts || {}) }), mount, unmount, access, card, close };
})();

// Design Studio's side panel: who you talk to, who is here, and what waits for an OK (feat/studioai,
// docs/STUDIO-AI-RESEARCH.md, server/studioai.js). It wraps the Flint column of App Creator and the website designer
// (TribeFlint.mount) so the default stays one calm panel:
//
//   Talk to      Flint · <your AI's name> · Group. Remembered per person on this device.
//                Flint    as before: rules, then the browser model, then the computer's model; small edits, one Undo.
//                Your AI  your message plus what you are looking at (the design, the screen or page, the selected part,
//                         a short outline) goes to "You and <AI>"; its work comes back as a proposal card below.
//                         No AI yet: "Bring your AI" opens the invite sheet on An AI helper.
//                Group    the project's #design channel, live (the same messages as in Messages). @flint and @<AI> work
//                         there; a message that asks for a design change gets "Suggest this change".
//   Who is here  people (cowork.js) and AIs (server/studioai.js) as avatars, AIs with their own picture, colour and an AI
//                tag; one line says who is editing what; a short history strip opens History.
//   Proposals    every change that is not yours-and-allowed is a card here (server/changereq.js): who or which AI,
//                what changed in plain words, before and after, then Apply / Approve / Discard, or Undo once applied.
//                A draft you can't put in yourself gets "Ask to add" (it goes to a lead, as in Requests).
//
//   const p = TribeStudioAI.attach(ui, adapter)   ui: a TribeFlint.mount ui
//     adapter = { tool: 'app' | 'site', pid(), name(), where(), selected(), summary(), history(), draft(), suggest() }
//   TribeStudioAI.did(tool, text)   a Flint edit that changed the design: one history line ("Camp made it dark")
//   TribeStudioAI.state()           { talk, tool, pid } for tests
(function () {
  'use strict';
  const C = window.TribeClient; if (!C || !C.on) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const T = s => (window.TribeI18n && window.TribeI18n.t ? window.TribeI18n.t(s, s) || s : s);
  const tt = (s, v) => T(s).replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? v[k] : m));
  const ic = (n, s = 16) => (window.TribeIcons && window.TribeIcons.svg ? window.TribeIcons.svg(n, s) : '');
  const toast = m => (window.TribeApp && window.TribeApp.toast ? window.TribeApp.toast(m) : null);
  const live = () => !!(C.connected && C.connected() && (!C.hasToken || C.hasToken()));
  const me = () => (C.state && C.state().me) || {};
  const members = () => (C.state && C.state().members) || [];
  const member = id => members().find(m => m.id === id) || null;
  const initials = n => String(n || '?').trim().split(/\s+/).map(w => [...w][0] || '').join('').slice(0, 2).toUpperCase();
  const short = n => String(n || 'AI').replace(/^.+?['’]s\s+/, '').split(' · ')[0] || 'AI';
  const firstName = n => String(n || '').split(/\s+/)[0];
  const PAL = ['#F26B1D', '#38C6B1', '#6C7CFF', '#FABD2F', '#FF6F8E', '#3BD16F'];
  const colorOf = (id, c) => c || PAL[[...String(id)].reduce((a, ch) => a + ch.charCodeAt(0), 0) % PAL.length];
  const ago = at => { const s = Math.max(0, (Date.now() - Date.parse(at)) / 1000); return s < 60 ? T('just now') : s < 3600 ? tt('{n} min ago', { n: Math.round(s / 60) }) : s < 86400 ? tt('{n} h ago', { n: Math.round(s / 3600) }) : new Date(at).toLocaleDateString(); };
  const KEY = () => `tribecode.studio.talk.${me().id || 'me'}`;
  const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
  const FACE = '<img class="fl-face" src="assets/flint.svg" alt="" width="20" height="20" aria-hidden="true">';
  const SEND = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
  // a message that asks for a design change, in plain words (no AI): "make the header bigger", "add a settings screen"
  const DESIGNY = /\b(make|change|add|remove|delete|move|rename|use|turn|swap|replace|put|resize|center|centre|hide|show)\b/i;

  let cur = null;   // the attached panel: { ui, ad, el, st }

  // ---------- the server's view of this design ----------
  async function load(p) {
    const pid = p.ad.pid(); if (!pid || !live()) return;
    try {
      const r = await C.api(`/studio/${encodeURIComponent(pid)}/${p.ad.tool}`);
      p.st.ais = r.ais || []; p.st.history = r.history || []; p.st.mine = r.mine || []; if (r.group) p.st.group = r.group;
    } catch {}
    paintAll(p);
  }
  const myAI = p => { const l = p.st.mine || []; return l.find(x => x.id === p.st.aiPick) || l[0] || null; };
  const aiNow = (p, id) => (p.st.ais || []).find(x => x.id === id) || null;

  // ---------- attach ----------
  function attach(ui, ad) {
    if (!ui || !ui.el || !ad || !ad.tool) return null;
    const host = ui.el.parentElement; if (!host) return null;
    if (!ad.pid() || !live()) return null;   // no tribe project here (a demo, offline): Flint alone, as before
    if (cur && cur.ui === ui) return cur;
    if (cur) detach(cur);
    if (ui.tools) host.querySelectorAll(':scope > .sai .sai-tools > :not(.sai-clear)').forEach(b => ui.tools.appendChild(b));   // a panel made before (this tool opened again): its fold button goes home first
    host.querySelectorAll(':scope > .sai, :scope > .sai-pane').forEach(x => x.remove());
    const el = document.createElement('div'); el.className = 'sai'; el.dataset.tool = ad.tool;
    el.innerHTML = `<div class="sai-here" hidden><span class="sai-avs" role="list" aria-label="${esc(T('Who is in this design'))}"></span><button type="button" class="sai-hist" data-sai="history" hidden></button></div>
      <p class="sai-say" role="status" hidden></p>
      <div class="sai-switch" role="tablist" aria-label="${esc(T('Talk to'))}">
        <button type="button" role="tab" class="sai-tab" data-talk="flint">${esc(T('Flint'))}</button>
        <button type="button" role="tab" class="sai-tab" data-talk="ai"><span data-sai-ainame>${esc(T('Your AI'))}</span></button>
        <button type="button" role="tab" class="sai-tab" data-talk="group">${esc(T('Group'))}</button>
      </div>
      <div class="sai-who"><span class="sai-who-av"></span><span class="sai-who-t"><b class="sai-who-n"></b><small class="sai-who-s"></small></span><span class="sai-tools"></span></div>
      <div class="sai-props" aria-live="polite"></div>`;
    host.insertBefore(el, ui.el);
    const aiPane = document.createElement('section'); aiPane.className = 'sai-pane sai-ai'; aiPane.hidden = true; aiPane.setAttribute('aria-label', T('Your AI'));
    aiPane.innerHTML = `<div class="sai-log" role="log" aria-live="polite"></div><p class="sai-working" hidden></p>
      <form class="sai-bar" data-sai-form="ai"><input class="sai-in" id="sai-ai-in" autocomplete="off" maxlength="2000"><button type="submit" class="sai-send" aria-label="${esc(T('Send'))}">${SEND}</button></form>`;
    const grPane = document.createElement('section'); grPane.className = 'sai-pane sai-group'; grPane.hidden = true; grPane.setAttribute('aria-label', T('Group chat'));
    grPane.innerHTML = `<div class="sai-log chat-list" role="log" aria-live="polite"></div>
      <form class="sai-bar" data-sai-form="group"><input class="sai-in" id="sai-group-in" autocomplete="off" maxlength="4000" placeholder="${esc(T('Message #design · @flint or @your AI'))}"><button type="submit" class="sai-send" aria-label="${esc(T('Send'))}">${SEND}</button></form>`;
    host.insertBefore(aiPane, ui.el.nextSibling); host.insertBefore(grPane, aiPane.nextSibling);
    host.classList.add('sai-host');
    // Flint's own header steps aside: the who-line above says who you talk to; his fold button moves there
    const tools = el.querySelector('.sai-tools'), clear = document.createElement('button');
    clear.type = 'button'; clear.className = 'fl-x sai-clear'; clear.title = T('Clear the thread'); clear.setAttribute('aria-label', T('Clear the thread')); clear.innerHTML = ic('x', 13);
    clear.onclick = () => { if (ui.clearAll) ui.clearAll(); };
    tools.appendChild(clear);
    if (ui.tools) [...ui.tools.children].forEach(b => tools.appendChild(b));
    const p = { ui, ad, el, host, aiPane, grPane, st: { talk: ls.get(KEY(), 'flint'), ais: [], history: [], mine: [], props: [], group: null, chat: [], chatFor: '', thread: [], threadFor: '', aiPick: '' } };
    if (!['flint', 'ai', 'group'].includes(p.st.talk)) p.st.talk = 'flint';
    cur = p;
    el.addEventListener('click', e => onClick(p, e));
    aiPane.addEventListener('click', e => onClick(p, e));
    grPane.addEventListener('click', e => onClick(p, e));
    aiPane.querySelector('form').addEventListener('submit', e => { e.preventDefault(); const i = aiPane.querySelector('.sai-in'); const v = i.value; i.value = ''; sendAI(p, v); });
    grPane.querySelector('form').addEventListener('submit', e => { e.preventDefault(); const i = grPane.querySelector('.sai-in'); const v = i.value; i.value = ''; sendGroup(p, v); });
    [aiPane, grPane].forEach(x => x.querySelector('.sai-in').addEventListener('keydown', e => e.stopPropagation()));
    talk(p, p.st.talk, { remember: false, focus: false });
    load(p); props(p);
    p.tick = setInterval(() => { if (!el.isConnected) return detach(p); paintHere(p); const d = !!(p.ad.draft && p.ad.draft()); if (d !== !!p.st.draftWas) { p.st.draftWas = d; props(p); } }, 1500);
    return { el, talk: t => talk(p, t), refresh: () => { load(p); props(p); }, detach: () => detach(p) };
  }
  function detach(p) { if (!p) return; clearInterval(p.tick); if (cur === p) cur = null; }

  // ---------- the switch ----------
  function talk(p, t, o = {}) {
    p.st.talk = t; if (o.remember !== false) ls.set(KEY(), t);
    p.el.querySelectorAll('[data-talk]').forEach(b => { const on = b.dataset.talk === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
    p.host.dataset.saiTalk = t;
    p.ui.el.hidden = t !== 'flint'; p.aiPane.hidden = t !== 'ai'; p.grPane.hidden = t !== 'group';
    if (t === 'ai') thread(p);
    if (t === 'group') group(p);
    paintWho(p);
    if (o.focus !== false && !matchMedia('(max-width: 820px)').matches) {
      const i = t === 'flint' ? p.ui.input : t === 'ai' ? p.aiPane.querySelector('.sai-in') : p.grPane.querySelector('.sai-in');
      if (i && !i.disabled) try { i.focus({ preventScroll: true }); } catch {}
    }
  }

  // ---------- drawing ----------
  function paintAll(p) { paintWho(p); paintHere(p); paintHistory(p); if (p.st.talk === 'ai') paintThread(p); }
  function avatarOf(id, name, color, ai) {
    if (ai && window.TribeAgentProf && window.TribeAgentProf.avatar) return window.TribeAgentProf.avatar(id, 'sai-av');
    const c = colorOf(id, color);
    return `<span class="sai-av" style="--sai-c:${esc(c)}">${esc(initials(name))}</span>`;
  }
  function paintWho(p) {
    const t = p.st.talk, av = p.el.querySelector('.sai-who-av'), n = p.el.querySelector('.sai-who-n'), s = p.el.querySelector('.sai-who-s');
    const ai = myAI(p), nameEl = p.el.querySelector('[data-sai-ainame]');
    if (nameEl) nameEl.textContent = ai ? short(ai.name) : T('Your AI');
    p.el.querySelector('.sai-clear').hidden = t !== 'flint';
    if (t === 'flint') { av.innerHTML = `<span class="sai-av is-flint">${FACE}</span>`; n.textContent = 'Flint'; s.setAttribute('data-flst', ''); s.textContent = (document.querySelector('[data-flst]:not(.sai-who-s)') || {}).textContent || T('ready · built in'); }
    else {
      s.removeAttribute('data-flst');
      if (t === 'ai') {
        if (!ai) { av.innerHTML = `<span class="sai-av is-empty">${ic('agent', 14)}</span>`; n.textContent = T('Your AI'); s.textContent = T('not connected yet'); }
        else {
          const w = aiNow(p, ai.id), working = w ? w.working : ai.working;
          av.innerHTML = avatarOf(ai.id, ai.name, ai.color, true); n.innerHTML = `${esc(short(ai.name))} <span class="sai-tag">${esc(T('AI'))}</span>`;
          s.textContent = working ? T('working…') : (w ? w.running : ai.running) ? T('ready') : T('reads this next time it’s open');
        }
      } else {
        const ppl = herePeople(p), n2 = ppl.length + (p.st.ais || []).length;
        av.innerHTML = `<span class="sai-av is-group">${ic('people', 14)}</span>`; n.textContent = T('Group'); s.textContent = tt('{n} here · #design', { n: n2 });
      }
    }
  }
  function herePeople(p) {
    const pid = p.ad.pid(), mine = me();
    const peers = window.TribeCowork && window.TribeCowork._peers ? window.TribeCowork._peers().filter(x => x.ed === p.ad.tool && x.key === pid) : [];
    return [{ id: mine.id, name: mine.name || T('You'), color: mine.color, you: true }, ...peers];
  }
  function paintHere(p) {
    if (!p.el.isConnected) return;
    const ppl = herePeople(p), ais = p.st.ais || [];
    const row = p.el.querySelector('.sai-here'), avs = p.el.querySelector('.sai-avs');
    const others = ppl.length - 1 + ais.length;
    row.hidden = !others && !(p.st.history || []).length;
    const sig = JSON.stringify([ppl.map(x => [x.id, x.name, x.color]), ais.map(x => [x.id, x.name, x.color, x.working])]);
    if (avs.dataset.sig !== sig) {
      avs.dataset.sig = sig;
      avs.innerHTML = (others ? ppl.slice(0, 5).map(x => `<span class="sai-who-chip" role="listitem" data-sai-here="${esc(x.id)}" title="${esc(x.you ? T('You') : x.name)}">${avatarOf(x.id, x.name, x.color, false)}</span>`).join('')
        + ais.slice(0, 4).map(x => `<span class="sai-who-chip is-ai" role="listitem" data-sai-here="${esc(x.id)}" data-ai="1" title="${esc(tt('{ai} ({name}’s AI)', { ai: short(x.name), name: firstName(x.ownerName) }))}">${avatarOf(x.id, x.name, x.color, true)}<span class="sai-ai-tag">${esc(T('AI'))}</span></span>`).join('') : '');
    }
    // one line: who is editing what, else which AI is working on what
    const say = p.el.querySelector('.sai-say');
    const busy = ppl.find(x => !x.you && x.editing), work = ais.find(x => x.working);
    const line = busy ? tt('{name} is editing {what}', { name: busy.name, what: busy.editLabel || T('something') }) : work ? tt('{ai} is looking at {what}…', { ai: short(work.name), what: work.where || T('the design') }) : '';
    say.hidden = !line; if (say.textContent !== line) say.textContent = line;
    if (p.st.talk === 'group') paintWho(p);
  }
  const lineOf = h => h.ai ? `${h.aiName} ${h.text}` : `${firstName(h.byName)} ${h.text}`;
  function paintHistory(p) {
    const b = p.el.querySelector('.sai-hist'), l = (p.st.history || []).slice(-2).reverse();
    b.hidden = !l.length;
    b.innerHTML = l.map(h => `<span class="sai-h1${h.ai ? ' is-ai' : ''}">${esc(lineOf(h))}</span>`).join('<span class="sai-dot" aria-hidden="true">·</span>');
    b.title = T('Open History'); b.setAttribute('aria-label', `${T('History')}: ${l.map(lineOf).join(', ')}`);
    paintHere(p);
  }

  // ---------- proposals (server/changereq.js) ----------
  let propT = 0;
  function props(p) { clearTimeout(propT); propT = setTimeout(() => propsNow(p), 120); }
  async function propsNow(p) {
    const box = p.el.querySelector('.sai-props'); if (!box || !p.el.isConnected) return;
    const pid = p.ad.pid(); let l = [];
    if (pid && live() && window.TribeChanges) { try { l = await window.TribeChanges.mine(pid); } catch {} }
    const now = Date.now();
    l = l.filter(x => x.tool === p.ad.tool && (x.status === 'open' || (x.status === 'applied' && x.canUndo && !x.undone && now - Date.parse(x.decidedAt || x.created) < 15 * 60_000)))
      .sort((a, b) => (b.canDecide - a.canDecide) || String(b.created).localeCompare(String(a.created))).slice(0, 3);
    p.st.props = l;
    const draft = p.ad.draft && p.ad.draft();
    box.innerHTML = (draft ? draftCard(p) : '') + l.map(x => card(p, x)).join('');
    box.hidden = !draft && !l.length;
    box.querySelectorAll('[data-sai-prev]').forEach(el => { if (window.TribeChanges.preview) window.TribeChanges.preview(el, el.dataset.saiPrev, pid); });
  }
  function draftCard(p) {
    return `<article class="sai-card is-draft" data-sai-draft><div class="sai-card-h">${avatarOf(me().id, me().name, me().color, false)}<b>${esc(T('Your changes'))}</b><span class="sai-tag is-quiet">${esc(T('Draft'))}</span></div>
      <p class="sai-what">${esc(T('A lead puts these in. Ask to add sends them, with before and after.'))}</p>
      <div class="sai-acts"><button type="button" class="btn sm primary" data-sai="ask-add">${esc(T('Ask to add'))}</button></div></article>`;
  }
  function card(p, x) {
    const ai = x.agent ? member(x.agent) : null;
    const who = x.agent ? short(x.agentName || (ai && ai.name)) : x.byName;
    const tag = x.agent ? `<span class="sai-tag is-ai" style="--sai-c:${esc(colorOf(x.agent, ai && ai.color))}">${esc(tt('{name}’s AI', { name: firstName(x.byName) }))}</span>` : '';
    const what = (x.summary && x.summary.length ? x.summary.slice(0, 3).join(' · ') : x.title) + (x.summary && x.summary.length > 3 ? ` · ${tt('+{n} more', { n: x.summary.length - 3 })}` : '');
    const mineX = !!x.mine;
    let acts = '';
    if (x.status === 'open' && x.canDecide) acts = `<button type="button" class="btn sm" data-sai="deny" data-ap="${esc(x.approval)}">${esc(T('Discard'))}</button><button type="button" class="btn sm primary" data-sai="approve" data-ap="${esc(x.approval)}">${esc(T(mineX ? 'Apply' : 'Approve'))}</button>`;
    else if (x.status === 'open' && mineX) acts = `<span class="sai-wait">${esc(tt('Asked to add · {who} decides', { who: (x.to || []).slice(0, 2).join(` ${T('or')} `) || T('a lead') }))}</span><button type="button" class="linkish" data-sai="withdraw" data-id="${esc(x.id)}">${esc(T('Take back'))}</button>`;
    else if (x.status === 'open') acts = `<span class="sai-wait">${esc(tt('Waiting for {who}', { who: (x.to || []).slice(0, 2).join(` ${T('or')} `) || T('a lead') }))}</span>`;
    else acts = `<span class="sai-wait is-ok">${ic('check', 13)}${esc(x.decidedByName && x.decidedByName !== x.byName ? tt('In · approved by {who}', { who: x.decidedByName }) : T('In'))}</span><button type="button" class="btn sm" data-sai="undo" data-id="${esc(x.id)}">${esc(T('Undo'))}</button>`;
    return `<article class="sai-card${x.agent ? ' is-ai' : ''}" data-sai-cr="${esc(x.id)}" data-status="${esc(x.status)}"><div class="sai-card-h">${avatarOf(x.agent || x.by, who, ai && ai.color, !!x.agent)}<b>${esc(who)}</b>${tag}<time>${esc(ago(x.created))}</time></div>
      <p class="sai-what">${esc(what)}</p>${x.why ? `<p class="sai-why">${esc(x.why)}</p>` : ''}
      ${x.status === 'open' ? `<div class="sai-prev" data-sai-prev="${esc(x.id)}"></div>` : ''}
      <div class="sai-acts">${acts}</div></article>`;
  }
  async function decide(p, b) {
    const a = b.dataset.sai, pid = p.ad.pid(); b.disabled = true;
    try {
      if (a === 'approve' || a === 'deny') { await C.api(`/approvals/${encodeURIComponent(b.dataset.ap)}/${a}`, { method: 'POST', body: { note: '' } }); toast(T(a === 'approve' ? 'Applied. Undo takes it back.' : 'Discarded.')); }
      else if (a === 'undo') { await C.api(`/projects/${encodeURIComponent(pid)}/changes/${encodeURIComponent(b.dataset.id)}/undo`, { method: 'POST', body: {} }); toast(T('Undone. The earlier version is back.')); }
      else if (a === 'withdraw') { await C.api(`/projects/${encodeURIComponent(pid)}/changes/${encodeURIComponent(b.dataset.id)}/withdraw`, { method: 'POST', body: {} }); toast(T('Taken back.')); }
    } catch (e) { toast(e.message || String(e)); b.disabled = false; return; }
    props(p);
  }

  // ---------- clicks ----------
  function onClick(p, e) {
    const t = e.target.closest('[data-talk]'); if (t) return talk(p, t.dataset.talk);
    const b = e.target.closest('[data-sai]'); if (!b) return;
    const a = b.dataset.sai;
    if (a === 'history') { if (p.ad.history) p.ad.history(); return; }
    if (a === 'bring') { if (window.TribeInvite && window.TribeInvite.open) window.TribeInvite.open({ who: 'agent' }); else toast(T('Open Settings › AI helpers to bring your AI.')); return; }
    if (a === 'ask-add') { if (p.ad.suggest) p.ad.suggest(); return; }
    if (a === 'suggest') { const m = (p.st.chat || []).find(x => x.id === b.dataset.id); if (!m) return; talk(p, 'flint'); p.ui.send(String(m.text || '').replace(/(^|\s)@\S+/g, ' ').trim()); return; }
    if (['approve', 'deny', 'undo', 'withdraw'].includes(a)) return decide(p, b);
  }

  // ---------- your own AI ----------
  async function thread(p) {
    const ai = myAI(p), log = p.aiPane.querySelector('.sai-log'), form = p.aiPane.querySelector('form'), input = p.aiPane.querySelector('.sai-in');
    if (!ai) {
      form.hidden = true;
      log.innerHTML = `<div class="sai-empty"><span class="sai-av is-empty lg">${ic('agent', 20)}</span><b>${esc(T('Bring your AI'))}</b><p>${esc(T('Your own AI helper reads this design and suggests changes. You apply them here.'))}</p><button type="button" class="btn primary" data-sai="bring">${esc(T('Bring your AI'))}</button></div>`;
      return;
    }
    form.hidden = false; input.placeholder = tt('Tell {ai} what to change…', { ai: short(ai.name) });
    if (p.st.threadFor !== ai.id) { p.st.threadFor = ai.id; p.st.thread = []; }
    try { const r = await C.api(`/yoke/${encodeURIComponent(ai.id)}`); p.st.thread = (r.messages || []).slice(-30); } catch {}
    paintThread(p);
  }
  function paintThread(p) {
    const ai = myAI(p), log = p.aiPane.querySelector('.sai-log'), wk = p.aiPane.querySelector('.sai-working'); if (!ai) return;
    const msgs = p.st.thread || [];
    log.innerHTML = msgs.length ? msgs.map(m => {
      if (m.by === 'act' || m.by === 'note') return `<p class="sai-act">${esc(m.text)}</p>`;
      const mine = m.by === 'owner';
      return `<div class="sai-m ${mine ? 'me' : 'ai'}">${mine ? '' : avatarOf(ai.id, ai.name, ai.color, true)}<div class="sai-mb">${m.design && m.design.where ? `<small class="sai-ctx">${esc(tt('About {what}', { what: m.design.where }))}</small>` : ''}<p>${esc(m.text)}</p></div></div>`;
    }).join('') : `<p class="sai-hi">${esc(tt('Say what to change. {ai} gets this design, the screen you are on and what you selected, then sends a change for you to apply.', { ai: short(ai.name) }))}</p>`;
    log.scrollTop = log.scrollHeight;
    const w = aiNow(p, ai.id), working = w ? w.working : ai.working;
    wk.hidden = !working; wk.textContent = working ? tt('{ai} is looking at {what}…', { ai: short(ai.name), what: (w && w.where) || ai.where || p.ad.where() || T('the design') }) : '';
  }
  function context(p) {
    const s = k => { try { return p.ad[k] ? p.ad[k]() || '' : ''; } catch { return ''; } };
    return { name: s('name'), where: s('where'), selected: s('selected'), summary: String(s('summary')).slice(0, 900) };
  }
  async function sendAI(p, text) {
    text = String(text || '').trim(); const ai = myAI(p); if (!text || !ai) return;
    const pid = p.ad.pid(); if (!pid) return toast(T('Open a project first.'));
    p.st.thread = [...(p.st.thread || []), { id: 'tmp', by: 'owner', text, design: context(p) }]; paintThread(p);
    try {
      const r = await C.api(`/studio/${encodeURIComponent(pid)}/${p.ad.tool}/ask`, { method: 'POST', body: { agent: ai.id, text, context: context(p) } });
      ai.working = true; ai.where = context(p).where; ai.running = r.running;
      if (!r.running) toast(tt('{ai} reads this next time it’s open.', { ai: short(ai.name) }));
    } catch (e) { toast(e.message || String(e)); }
    thread(p); paintWho(p); load(p);
  }

  // ---------- Group: the project's #design channel ----------
  async function group(p) {
    const pid = p.ad.pid(), list = p.grPane.querySelector('.sai-log');
    if (!pid || !live()) { list.innerHTML = `<p class="sai-hi">${esc(T('Group chat works in a tribe project.'))}</p>`; return; }
    if (!p.st.group) { try { p.st.group = (await C.api(`/studio/${encodeURIComponent(pid)}/${p.ad.tool}/group`, { method: 'POST', body: {} })).channel; } catch (e) { list.innerHTML = `<p class="sai-hi">${esc(e.message || String(e))}</p>`; return; } }
    const id = p.st.group.id;
    try { const r = await C.api(`/chat/${encodeURIComponent(id)}?limit=40`); p.st.chat = (r.messages || []).filter(m => !m.deleted); p.st.chatFor = id; } catch {}
    paintChat(p);
  }
  function nameOf(id) { if (id === 'flint') return 'Flint'; if (id === 'tribecode') return 'TribeCode'; const m = member(id); return m ? m.name : T('someone'); }
  function msgHtml(p, m) {
    const ai = m.by === 'flint' || (member(m.by) || {}).role === 'agent', mine = m.by === me().id;
    const av = m.by === 'flint' ? `<span class="sai-av is-flint">${FACE}</span>` : avatarOf(m.by, nameOf(m.by), (member(m.by) || {}).color, ai);
    const when = m.at ? new Date(m.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
    const sug = !ai && m.text && DESIGNY.test(m.text) && m.text.length < 300 && !/^\s*@flint\b/i.test(m.text) ? `<button type="button" class="sai-sug" data-sai="suggest" data-id="${esc(m.id)}">${ic('sparkle', 13)}<span>${esc(T('Suggest this change'))}</span></button>` : '';
    return `<div class="msg sai-msg${mine ? ' mine' : ''}" data-id="${esc(m.id)}">${av}<div class="mb"><div class="sai-mh"><b>${esc(nameOf(m.by))}</b>${ai ? `<span class="sai-tag is-ai">${esc(T('AI'))}</span>` : ''}<time>${esc(when)}</time></div><p>${esc(m.text || '')}</p>${sug}</div></div>`;
  }
  function paintChat(p) {
    const list = p.grPane.querySelector('.sai-log');
    list.innerHTML = (p.st.chat || []).length ? p.st.chat.map(m => msgHtml(p, m)).join('') : `<p class="sai-hi">${esc(T('Talk about this design with your tribe. These messages are also in Messages, under #design. Write @flint or @ an AI to ask them.'))}</p>`;
    list.scrollTop = list.scrollHeight;
  }
  async function sendGroup(p, text) {
    text = String(text || '').trim(); if (!text) return;
    if (!p.st.group) await group(p); if (!p.st.group) return;
    try { await C.api(`/chat/${encodeURIComponent(p.st.group.id)}`, { method: 'POST', body: { text, cid: 'sai' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) } }); }
    catch (e) { toast(e.message || String(e)); }
  }

  // ---------- live ----------
  C.on('ws', m => {
    const p = cur; if (!p || !m) return;
    if (!p.el.isConnected) return detach(p);
    const pid = p.ad.pid();
    if (m.type === 'studio' && m.project === pid && m.tool === p.ad.tool) {
      if (m.ais) { p.st.ais = m.ais; (p.st.mine || []).forEach(x => { const a = m.ais.find(y => y.id === x.id); x.working = !!(a && a.working); if (a) { x.where = a.where; x.running = a.running; } }); }
      if (m.history) { p.st.history = [...(p.st.history || []).filter(h => h.id !== m.history.id), m.history].slice(-12); paintHistory(p); }
      paintHere(p); paintWho(p); if (p.st.talk === 'ai') paintThread(p);
    }
    if (m.type === 'change' && m.project === pid) props(p);
    if (m.type === 'approval') props(p);
    if (m.type === 'yoke' && m.agent && myAI(p) && m.agent === myAI(p).id && p.st.talk === 'ai') {
      if (m.message && !m.message.undone) { p.st.thread = [...(p.st.thread || []).filter(x => x.id !== 'tmp' && x.id !== m.message.id), m.message].slice(-30); paintThread(p); }
    }
    if (m.type === 'cowork') paintHere(p);
  });
  C.on('chat', ({ channel, message }) => {
    const p = cur; if (!p || !p.st.group || channel !== p.st.group.id || !message) return;
    p.st.chat = [...(p.st.chat || []).filter(x => x.id !== message.id), message].slice(-60);
    if (p.st.talk === 'group') paintChat(p);
  });
  C.on('presence', () => { if (cur) paintHere(cur); });

  // a Flint edit that changed the design: one line in the history strip
  let lastDid = '';
  function did(tool, text) {
    const p = cur; if (!p || p.ad.tool !== tool || !live()) return;
    if (p.ad.draft && p.ad.draft()) return;   // a draft is not in yet: its line comes when it is applied
    const pid = p.ad.pid(); let t = String(text || '').split(/(?<=[.!?])\s/)[0].replace(/[.!]+$/, '').trim();
    if (!t || /^(undone|redone|nothing)/i.test(t) || t.length > 120) return;
    const k = pid + tool + t; if (k === lastDid) return; lastDid = k; setTimeout(() => { if (lastDid === k) lastDid = ''; }, 8000);
    C.api(`/studio/${encodeURIComponent(pid)}/${tool}/event`, { method: 'POST', body: { text: t } }).catch(() => {});
  }

  window.TribeStudioAI = { attach, did, state: () => (cur ? { talk: cur.st.talk, tool: cur.ad.tool, pid: cur.ad.pid(), ais: cur.st.ais, mine: cur.st.mine, group: cur.st.group, props: cur.st.props } : null), refresh: () => { if (cur) { load(cur); props(cur); } } };
})();

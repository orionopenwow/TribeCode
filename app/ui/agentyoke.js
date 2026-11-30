// You and your AI (feat/agentyoke, server/agentyoke.js): a private thread between a person and their own AI helper,
// "You and Pixel". Only the two of them see it. The AI reads it over MCP (my_inbox, wait_for_owner) and answers with
// reply_owner; the thread also shows what the AI did in the tribe and quiet notes ("Pixel changed its picture" · Undo).
// Reached from the DM list (dm.js), the AI's profile (agentprof.js) and the composer's "Ask Pixel" (plusmenu.js).
// Typing help: "Ask <AI>" sends the draft here and its answer can be inserted; "Clearer" uses the tribe's own brain,
// only when it is on.
//   window.TribeYoke = { open(agentId), close(), rowsHtml(), wireRows(el, after), askDraft(text), clearer(text), brainOn(), mine() }
(function () {
  'use strict';
  const C = window.TribeClient;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, k, a) => window.TribeApp && window.TribeApp.toast && window.TribeApp.toast(m, k, a);
  const svg = (n, z = 16) => (window.TribeIcons ? window.TribeIcons.svg(n, z) : '');
  const phone = () => matchMedia('(max-width: 820px)').matches;
  const meId = () => ((C && C.state && C.state().me) || {}).id;
  const mine = () => ((C && C.state && C.state().members) || []).filter(m => m.role === 'agent' && m.owner === meId() && !m.removed);
  const short = n => String(n || '').replace(/^.+?['’]s\s+/, '').split(' · ')[0] || 'your AI';
  const QUICK = [['pickup', 'Pick up a request', 'Pick up a request from requests_list and tell me which one you took.'], ['today', 'What changed today?', 'What changed in the tribe today? Three short lines.'], ['improve', 'Suggest an improvement', 'Suggest one improvement for this project with suggest_change, and tell me why here.']];
  let st = null;   // { id, data, el, pendingDraft, brain }
  let brain = null;
  const unread = new Map();

  let brainAt = 0, brainLast = false;
  async function brainOn() {
    if (brain != null && Date.now() - brainAt < 60_000) return brain;
    try { brain = !!(await C.api('/yoke/clearer')).on; } catch { brain = false; }
    brainAt = Date.now(); brainLast = brain; return brain;
  }
  const brainNow = () => { if (Date.now() - brainAt > 60_000) brainOn().catch(() => {}); return brainLast; };

  // ---------- the DM list rows ("You and Pixel") ----------
  function rowsHtml() {
    return mine().map(a => { const n = unread.get(a.id) || 0; return `<button role="menuitem" class="yk-row" data-yoke="${esc(a.id)}"><span class="yk-ri" aria-hidden="true">${svg('sparkle', 15)}</span><span>${esc('You and ' + short(a.name))}</span>${n ? `<span class="dm-badge">${n}</span>` : ''}</button>`; }).join('');
  }
  function wireRows(el, after) { el.querySelectorAll('[data-yoke]').forEach(b => b.onclick = () => { if (after) after(); open(b.dataset.yoke); }); }

  // ---------- the thread ----------
  function close() { if (st && st.el) { st.el.remove(); const s = document.querySelector('.yk-scrim'); if (s) s.remove(); } st = null; document.removeEventListener('keydown', onKey); }
  const onKey = e => { if (e.key === 'Escape' && st) close(); };
  async function open(id, opts = {}) {
    if (!id) { const a = mine()[0]; if (!a) { toast('Bring your AI first: Invite your agent.'); return null; } id = a.id; }
    if (!st || st.id !== id) {
      close();
      const scrim = document.createElement('div'); scrim.className = 'yk-scrim'; scrim.onclick = close;
      const el = document.createElement('section'); el.className = 'yk-sheet' + (phone() ? ' phone' : ''); el.id = 'yk-sheet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Your AI');
      document.body.append(scrim, el);
      st = { id, el, data: null };
      el.innerHTML = '<p class="faint yk-load">Loading…</p>';
      document.addEventListener('keydown', onKey);
    }
    await load();
    if (opts.draft != null) await send(opts.draft, { quick: 'draft', draft: true });
    return st;
  }
  async function load() {
    if (!st) return;
    try { st.data = await C.api(`/yoke/${encodeURIComponent(st.id)}`); } catch (e) { st.el.innerHTML = `<p class="faint yk-load">${esc(e.message)}</p>`; return; }
    unread.set(st.id, 0);
    C.api(`/yoke/${encodeURIComponent(st.id)}/read`, { method: 'POST', body: {} }).catch(() => {});
    st.brain = await brainOn();
    draw();
  }
  const when = t => { try { const d = new Date(t); return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' }); } catch { return ''; } };
  function msgHtml(x, name) {
    if (x.by === 'act') return `<li class="yk-act" data-id="${esc(x.id)}"><span class="yk-ai" aria-hidden="true">${svg('pulse', 13)}</span><span>${esc(x.text)}</span><time>${esc(when(x.at))}</time></li>`;
    if (x.by === 'note') return `<li class="yk-note${x.undone ? ' undone' : ''}" data-id="${esc(x.id)}"><span class="yk-ai" aria-hidden="true">${svg('user', 13)}</span><span>${esc(x.text)}${x.undone ? ' Undone.' : ''}</span>${!x.undone && !x.undoGone ? `<button type="button" class="btn sm yk-undo" data-undo="${esc(x.id)}">Undo</button>` : ''}<time>${esc(when(x.at))}</time></li>`;
    const own = x.by === 'owner';
    const ins = !own && x.replyTo && (st.data.messages || []).some(m => m.id === x.replyTo && m.draft) ? `<button type="button" class="btn sm yk-ins" data-ins="${esc(x.id)}">Insert in chat</button>` : '';
    return `<li class="yk-msg ${own ? 'me' : 'ai'}" data-id="${esc(x.id)}"><div class="yk-b"><span class="yk-who">${esc(own ? 'You' : name)}${x.draft ? ' · draft' : ''}</span><p>${esc(x.text)}</p>${ins}</div><time>${esc(when(x.at))}</time></li>`;
  }
  function draw() {
    if (!st || !st.data) return;
    const d = st.data, name = d.agent.short, msgs = (d.messages || []);
    const folded = new Set(msgs.filter(x => x.fold).map(x => x.fold));
    const list = msgs.filter(x => !folded.has(x.id));
    const status = d.running ? `<span class="yk-on" aria-hidden="true"></span>${esc(name)} is here now` : `${esc(name)} reads this next time it's open`;
    st.el.innerHTML = `<header class="yk-h"><div class="yk-ht"><span class="eyebrow">Your AI</span><h2 class="yk-title">You and ${esc(name)}</h2><p class="yk-st" id="yk-status">${status}</p></div>
        <details class="yk-more"><summary class="tb-icon yk-x" aria-label="Options for ${esc(name)}" title="Options">${svg('more', 18)}</summary>
          <div class="yk-pop"><label class="yk-self"><input type="checkbox" id="yk-self"${d.selfEdit ? ' checked' : ''}><span>${esc(name)} may change its own picture, role and color</span></label></div></details>
        <button type="button" class="tb-icon yk-x" id="yk-close" aria-label="Close">${svg('x', 18)}</button></header>
      <ol class="yk-list" id="yk-list" aria-live="polite">${list.length ? list.map(x => msgHtml(x, name)).join('') : `<li class="yk-empty"><p>Only you and ${esc(name)} see this. Ask anything, or tap a quick ask.</p></li>`}</ol>
      <div class="yk-quick" role="group" aria-label="Quick asks">${QUICK.map(([k, t]) => `<button type="button" class="yk-chip" data-quick="${k}">${esc(t)}</button>`).join('')}</div>
      <form class="yk-comp" id="yk-form" autocomplete="off"><textarea class="input" id="yk-input" rows="1" maxlength="6000" placeholder="Message ${esc(name)}" aria-label="Message ${esc(name)}"></textarea><button type="submit" class="btn primary yk-send" aria-label="Send" title="Send"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button></form>`;   // simplicity pass: one round send, like the chat composer; the self-edit switch sits in ••• above
    const l = st.el.querySelector('#yk-list'); l.scrollTop = l.scrollHeight;
    st.el.querySelector('#yk-close').onclick = close;
    st.el.querySelector('#yk-form').onsubmit = e => { e.preventDefault(); const i = st.el.querySelector('#yk-input'); const t = i.value.trim(); if (!t) return; i.value = ''; send(t); };
    st.el.querySelector('#yk-input').addEventListener('input', e => { const i = e.target; i.style.height = 'auto'; i.style.height = Math.min(160, Math.max(44, i.scrollHeight + 2)) + 'px'; });
    st.el.querySelector('#yk-input').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !phone()) { e.preventDefault(); st.el.querySelector('#yk-form').requestSubmit(); } });
    st.el.querySelectorAll('[data-quick]').forEach(b => b.onclick = () => { const q = QUICK.find(x => x[0] === b.dataset.quick); send(q[1], { quick: q[0] }); });
    st.el.querySelectorAll('[data-undo]').forEach(b => b.onclick = async () => { try { const r = await C.api(`/yoke/${encodeURIComponent(st.id)}/undo/${encodeURIComponent(b.dataset.undo)}`, { method: 'POST', body: {} }); st.data.messages = r.messages; draw(); toast('Undone'); } catch (e) { toast(e.message); } });
    st.el.querySelectorAll('[data-ins]').forEach(b => b.onclick = () => { const m = st.data.messages.find(x => x.id === b.dataset.ins); if (m) insert(m.text); });
    st.el.querySelector('#yk-self').onchange = async e => { try { const r = await C.api(`/yoke/${encodeURIComponent(st.id)}/settings`, { method: 'PUT', body: { selfEdit: e.target.checked } }); st.data.selfEdit = r.selfEdit; } catch (er) { toast(er.message); } };
    if (!phone()) setTimeout(() => { const i = st && st.el.querySelector('#yk-input'); if (i) i.focus({ preventScroll: true }); }, 0);
  }
  async function send(text, o = {}) {
    if (!st) return;
    try {
      const r = await C.api(`/yoke/${encodeURIComponent(st.id)}`, { method: 'POST', body: { text, ...(o.quick ? { quick: o.quick } : {}), ...(o.draft ? { draft: true } : {}) } });
      if (!st.data.messages.some(x => x.id === r.message.id)) st.data.messages.push(r.message);
      st.data.running = r.running; draw();
    } catch (e) { toast(e.message); }
  }
  function insert(text) {
    const i = document.getElementById('chat-input'); if (!i) return;
    i.value = text; i.dispatchEvent(new Event('input', { bubbles: true }));
    close(); if (window.TribeApp && window.TribeApp.show && window.TribeApp.view && window.TribeApp.view() !== 'chat') window.TribeApp.show('chat');
    setTimeout(() => i.focus(), 0); toast('Inserted. Edit it, then send.');
  }

  // ---------- typing help ----------
  async function askDraft(text) {
    const a = mine()[0]; if (!a) { toast('Bring your AI first: Invite your agent.'); return; }
    const t = String(text || '').trim();
    await open(a.id, t ? { draft: `Help with this draft. Make it clearer and answer with the new text only:\n\n${t}` } : {});
  }
  async function clearer(text) {
    const t = String(text || '').trim(); if (!t) { toast('Type a message first.'); return; }
    let r; try { r = await C.api('/yoke/clearer', { method: 'POST', body: { text: t } }); } catch (e) { toast(e.message); return; }
    const form = document.getElementById('chat-form'); if (!form) return;
    let card = document.getElementById('yk-clearer'); if (card) card.remove();
    card = document.createElement('div'); card.id = 'yk-clearer'; card.className = 'yk-clearer'; card.setAttribute('role', 'status');
    card.innerHTML = `<span class="eyebrow">Clearer version</span><p>${esc(r.text)}</p><div class="yk-cr"><button type="button" class="btn sm primary" data-yk="use">Use this</button><button type="button" class="btn sm" data-yk="keep">Keep mine</button></div>`;
    form.parentNode.insertBefore(card, form);
    card.querySelector('[data-yk="use"]').onclick = () => { const i = document.getElementById('chat-input'); if (i) { i.value = r.text; i.dispatchEvent(new Event('input', { bubbles: true })); i.focus(); } card.remove(); };
    card.querySelector('[data-yk="keep"]').onclick = () => card.remove();
  }

  // ---------- live ----------
  function onWs(m) {
    if (!m || m.type !== 'yoke') return;
    const msg = m.message || {};
    if (st && st.id === m.agent && st.data) {
      if (msg.undone) { const x = st.data.messages.find(y => y.id === msg.id); if (x) x.undone = true; }
      else if (!st.data.messages.some(x => x.id === msg.id)) st.data.messages.push(msg);
      if (msg.by === 'ai') st.data.running = true;
      draw(); C.api(`/yoke/${encodeURIComponent(st.id)}/read`, { method: 'POST', body: {} }).catch(() => {});
      return;
    }
    if (msg.by === 'ai' || msg.by === 'note') unread.set(m.agent, (unread.get(m.agent) || 0) + 1);
    if (msg.by === 'note' && msg.undo) toast(msg.text, 'info', { label: 'Undo', run: async () => { try { await C.api(`/yoke/${encodeURIComponent(m.agent)}/undo/${encodeURIComponent(msg.id)}`, { method: 'POST', body: {} }); toast('Undone'); } catch (e) { toast(e.message); } } });
    else if (msg.by === 'ai') { const a = mine().find(x => x.id === m.agent); toast(`${short(a && a.name)} answered you`, 'info', { label: 'Open', run: () => open(m.agent) }); }
  }
  if (C && C.on) { C.on('ws', onWs); C.on('hello', () => setTimeout(() => { brainOn().catch(() => {}); }, 2000)); }
  // the AI's profile and other places: any [data-yoke-open] opens the thread
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-yoke-open]'); if (b) { e.preventDefault(); open(b.dataset.yokeOpen); } });

  window.TribeYoke = { open, close, rowsHtml, wireRows, askDraft, clearer, brainOn, brainNow, mine, state: () => st };
})();

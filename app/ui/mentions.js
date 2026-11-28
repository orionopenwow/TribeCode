// @ in the chat box (v0.20): a small picker for people, agents and @ai. Picking an agent ("@maya's-claude",
// "@my-claude") gives it a public command: it answers, and posts what it makes, in this channel for everyone
// (server/askai.js command). The right panel stays the private way to talk to your own agent.
(function () {
  const C = () => window.TribeClient;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slug = n => String(n || '').toLowerCase().replace(/\s+/g, '-');
  const first = n => String(n || '').split(/\s+/)[0];
  const tok = n => String(n || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const T = s => (window.TribeI18n && window.TribeI18n.t ? window.TribeI18n.t(s, s) || s : s);
  let pop = null, items = [], sel = 0, input = null, start = -1;

  function candidates(q) {
    const st = C() && C().state(); if (!st || !st.me) return [];
    const me = st.me, ms = st.members || [], out = [];
    const agents = ms.filter(m => m.role === 'agent' && m.owner);
    // feat/p15-agents-chat: Flint first, then each agent under the name its owner gave it (with its picture and role)
    out.push({ tok: 'flint', t: 'Flint', s: T('Guide · answers here'), kind: 'agent', id: 'flint', on: true });
    const named = a => !!(a.agentProfile && a.agentProfile.named), role = a => (a.agentProfile && a.agentProfile.role) || '';
    const mine = agents.find(a => a.owner === me.id);
    if (mine) out.push({ tok: named(mine) ? tok(mine.name) : 'my-claude', t: named(mine) ? mine.name : 'My Claude', s: role(mine) || 'Public: answers here for everyone', kind: 'agent', id: mine.id, on: !!mine.online });
    for (const a of agents.filter(a => a.owner !== me.id)) {
      const o = ms.find(m => m.id === a.owner); if (!o) continue;
      out.push({ tok: named(a) ? tok(a.name) : `${slug(first(o.name))}s-claude`, t: named(a) ? a.name : `${first(o.name)}'s Claude`, s: role(a) || 'Public command, their rules apply', kind: 'agent', id: a.id, on: !!a.online });
    }
    out.push({ tok: 'ai', t: 'Tribe AI', s: 'Whichever AI is free right now', kind: 'ai', on: true });
    for (const m of ms.filter(m => m.role !== 'agent' && m.id !== me.id)) out.push({ tok: slug(first(m.name)), t: m.name, s: 'Mention', kind: 'person', id: m.id, on: !!m.online });
    const lq = q.toLowerCase();
    return out.filter(x => !lq || x.tok.includes(lq) || x.t.toLowerCase().includes(lq)).slice(0, 8);
  }
  function icon(x) {
    const AP = window.TribeAgentProf, IC = window.TribeIcons;
    if (x.kind === 'agent' && x.id && AP) return AP.avatar(x.id, 'mn-av');
    if (x.kind === 'person' && x.id && window.TribeProfiles && window.TribeProfiles.avatar) { const m = (C().state().members || []).find(y => y.id === x.id); if (m) return window.TribeProfiles.avatar(m, 'mn-av'); }
    return IC ? IC.svg(x.kind === 'ai' ? 'sparkle' : 'user', 16) : '';
  }
  function close() { if (pop) pop.remove(); pop = null; items = []; start = -1; }
  function draw() {
    if (!items.length) return close();
    if (!pop) { pop = document.createElement('div'); pop.className = 'mn-pop'; pop.setAttribute('role', 'listbox'); pop.id = 'mention-pop'; document.body.appendChild(pop); }
    pop.innerHTML = items.map((x, i) => `<button type="button" role="option" class="mn-opt${i === sel ? ' on' : ''}" aria-selected="${i === sel}" data-i="${i}">
      <span class="mn-ic" aria-hidden="true">${icon(x)}</span><span class="mn-t"><b>@${esc(x.tok)}</b><small>${esc(x.t)} · ${esc(x.s)}${x.kind !== 'ai' && !x.on ? ' · offline' : ''}</small></span></button>`).join('');
    const r = input.getBoundingClientRect();
    pop.style.left = Math.max(8, r.left) + 'px'; pop.style.width = Math.min(360, r.width) + 'px';
    pop.style.bottom = (window.innerHeight - r.top + 6) + 'px';
    pop.querySelectorAll('[data-i]').forEach(b => b.onmousedown = e => { e.preventDefault(); pick(+b.dataset.i); });
  }
  function pick(i) {
    const x = items[i]; if (!x || !input) return;
    const v = input.value, caret = input.selectionStart;
    input.value = v.slice(0, start) + '@' + x.tok + ' ' + v.slice(caret);
    const at = start + x.tok.length + 2; input.setSelectionRange(at, at); close(); input.focus();
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function onInput(e) {
    input = e.target; const v = input.value, caret = input.selectionStart || 0;
    const m = v.slice(0, caret).match(/(^|\s)@([^\s@]{0,30})$/);
    if (!m) return close();
    start = caret - m[2].length - 1; items = candidates(m[2]); sel = 0; draw();
  }
  function onKey(e) {
    if (!pop) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; draw(); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); e.stopImmediatePropagation(); pick(sel); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  }
  function wire(el) { if (!el || el.dataset.mentions) return; el.dataset.mentions = '1'; el.addEventListener('input', onInput); el.addEventListener('keydown', onKey, true); el.addEventListener('blur', () => setTimeout(close, 120)); }
  function boot() { wire(document.getElementById('chat-input')); new MutationObserver(() => wire(document.getElementById('chat-input'))).observe(document.body, { childList: true, subtree: true }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  // Settings › Agents in chat (host and admins)
  async function settingsRow(el) {
    if (!el) return;
    let p; try { p = await C().api('/ask/public'); } catch { el.textContent = ''; return; }
    if (!p.canEdit) { el.innerHTML = `<span class="faint">${p.on ? 'On' : 'Off'}${p.on ? ` · ${p.who === 'admins' ? 'admins' : p.who === 'builders' ? 'builders' : 'members'} can command agents` : ''}</span>`; return; }
    el.innerHTML = `<div class="pa-ctl">
      <label class="pa-line"><input type="checkbox" id="pa-on" ${p.on ? 'checked' : ''}> Agents take @commands in public chat</label>
      <label class="pa-line">Who can command <select class="input set-select" id="pa-who"><option value="members">Everyone but spectators</option><option value="builders">Builders and up (no guests)</option><option value="admins">Admins only</option></select></label>
      <label class="pa-line">Channels <input class="input" id="pa-ch" placeholder="every channel" value="${esc((p.channels || []).join(', '))}"></label>
      <div class="pa-line pa-cards" id="pa-cards"><span>AI updates shown in channels, one line each</span>
        ${(p.kinds || ['finished', 'approval', 'failed', 'started']).map(k => `<label><input type="checkbox" data-card="${k}" ${(p.cards || []).includes(k) ? 'checked' : ''}> ${({ finished: 'Finished', approval: 'Needs an OK', failed: 'Build failed', started: 'Started' })[k] || k}</label>`).join('')}
        <small class="faint">Everything else an AI agent says goes privately to its owner. An agent still answers in a channel when someone @mentions it.</small></div>
      <label class="pa-line">Limit per person per hour <input class="input" id="pa-rate" type="number" min="1" max="200" value="${p.perHour}" style="width:80px"></label></div>`;
    el.querySelector('#pa-who').value = p.who;
    const save = async () => {
      const body = { on: el.querySelector('#pa-on').checked, who: el.querySelector('#pa-who').value, channels: el.querySelector('#pa-ch').value.split(',').map(s => s.trim()).filter(Boolean), cards: [...el.querySelectorAll('#pa-cards [data-card]')].filter(x => x.checked).map(x => x.dataset.card), perHour: +el.querySelector('#pa-rate').value };
      try { await C().api('/ask/public', { method: 'PUT', body }); if (window.TribeApp && window.TribeApp.toast) window.TribeApp.toast('Saved'); } catch (e) { if (window.TribeApp && window.TribeApp.toast) window.TribeApp.toast(e.message); }
    };
    el.querySelectorAll('input, select').forEach(x => x.onchange = save);
  }
  window.TribeMentions = { settingsRow, candidates, close, wire };   // wire(input): the @ picker on another box (the office's, officefull.js)
})();

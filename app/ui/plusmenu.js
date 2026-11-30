// The composer "+" (desktop pill and phone composer): one menu for everything you can add to a conversation.
//   Add:      Photo or file
//   Decide:   Propose to the tribe (title + pitch → a vote; if approved it goes to the Board with its checklist as tasks)
//             Quick poll
//   Do:       Task · Ask my Claude · Reminder · Note · Report a bug
// Desktop: a flat popover above the button. Phone: a bottom sheet. Public: window.TribePlus = { open(anchor), propose(prefill) }.
(() => {
  const C = window.TribeClient, $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = m => window.TribeApp && window.TribeApp.toast(m);
  const ico = id => `<svg class="i" aria-hidden="true"><use href="#${id}"/></svg>`;
  const phone = () => matchMedia('(max-width: 820px)').matches;
  const me = () => (C.state() || {}).me || {};
  const input = () => $('#chat-input');
  const draft = () => (input() ? input().value.trim() : '');
  const clearDraft = () => { const i = input(); if (i) { i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); } };
  // The conversation the composer is in: #general (this project) or a DM.
  const chan = () => { const D = window.TribeDM, v = D && D.current(); return !v || v === 'general' ? 'general' : v; };   // feat/chat2: current() is already the channel (a DM or a created channel)
  const inDm = () => chan() !== 'general';
  const myAgent = () => (C.state().members || []).find(m => m.role === 'agent' && m.owner === me().id);
  const toB64 = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(f); });

  const ITEMS = () => [
    { group: 'Add' },
    { k: 'attach', icon: 'i-clip', t: 'Photo or file', s: 'Photos and files go in the chat, notes go to Files' },
    { k: 'gif', icon: 'i-gif', t: 'GIF', s: 'Search, your GIFs, or paste a link', hide: !window.TribeChatRich || me().role === 'spectator' },   // feat/chat2
    { group: 'Decide together' },
    { k: 'propose', icon: 'i-flag', t: 'Propose to the tribe', s: 'Everyone votes; approved ideas go to the Board', hide: me().role === 'spectator' },
    { k: 'poll', icon: 'i-vote', t: 'Quick poll', s: 'Ask everyone to pick', hide: !window.TribeVotes || inDm() },
    { group: 'Get it done' },
    window.TribeSched && me().role !== 'spectator' ? window.TribeSched.plusItem() : { hide: true },   // p16: Send later (sched.js)
    { k: 'task', icon: 'i-check', t: 'Task', s: draft() ? `“${draft().slice(0, 40)}”` : 'Add it to the board' },
    { k: 'askagent', icon: 'i-robot', t: 'Ask an agent', s: 'The next connected agent picks it up, no AI of your own needed', hide: inDm() || me().role === 'spectator' || !window.TribeAskAgent },   // feat/any-llm
    myAgent() ? { k: 'claude', icon: 'i-sparkle', t: window.TribeYoke ? `Ask ${String(myAgent().name).replace(/^.+?['’]s\s+/, '')}` : 'Ask my AI', s: window.TribeYoke ? (draft() ? 'Sends your draft to your private thread; insert its answer' : 'Opens your private thread with it') : 'Opens your private chat with it' }
      : { k: 'ai', icon: 'i-sparkle', t: 'Ask AI', s: draft() ? `“${draft().slice(0, 40)}”` : 'The tribe\'s AI answers here, no AI of your own needed', hide: inDm() || me().role === 'spectator' },
    { k: 'clearer', icon: 'i-sparkle', t: 'Clearer version', s: 'The tribe\'s brain rewrites your draft. You pick', hide: !draft() || !window.TribeYoke || !window.TribeYoke.brainNow() },   // feat/agentyoke: only when the brain is on
    { k: 'meet', icon: 'i-calendar', t: inDm() ? 'Schedule a call' : 'Schedule a meeting', s: inDm() ? 'Just you two, with a reminder and Join' : 'A time, who, an agenda; everyone can say if they\'re going', hide: !window.TribeMeetings || me().role === 'spectator' },   // p14
    { k: 'remind', icon: 'i-sun', t: 'Reminder or event', s: 'Like “playtest friday 7pm”', hide: !window.TribePlan },
    { k: 'note', icon: 'i-doc', t: 'Note', s: 'Into the living notes' },
    { k: 'newdoc', icon: 'i-doc', t: 'Doc, sheet or slides', s: 'Start one in Files. Export to Word, Excel, PowerPoint or Google', hide: !window.TribeDocs || me().role === 'spectator' },
    { k: 'capture', icon: 'i-link', t: 'Read a link', s: draft() && /^https?:\/\//.test(draft()) ? 'Summarize the link you typed' : 'Short notes from an article or video', hide: !window.TribeCaptures || me().role === 'spectator' },   // feat/captures
    { k: 'voicenote', icon: 'i-mic', t: 'Voice note to notes', s: 'Record, get a summary and action items', hide: !window.TribeCaptures || me().role === 'spectator' },   // feat/captures
    { k: 'studios', icon: 'i-sparkle', t: 'Creative tools', s: 'ArtCraft, Blender, Krita and more, free to download', hide: !window.TribeStudios },   // v0.27 Studios
    { k: 'bug', icon: 'i-bug', t: 'Report a bug', s: 'With the recent logs attached', hide: !window.TribeBugs },
  ].filter(x => !x.hide);

  let el = null, scrim = null, anchorBtn = null;
  function close() {
    if (el) el.remove(); if (scrim) scrim.remove(); el = scrim = null;
    if (anchorBtn) { anchorBtn.classList.remove('open'); anchorBtn.setAttribute('aria-expanded', 'false'); }
  }
  function frame(html, cls) {
    close();
    scrim = document.createElement('div'); scrim.className = 'pl-scrim' + (phone() ? ' on' : ''); scrim.onclick = close;
    el = document.createElement('div'); el.className = `pl-pop ${phone() ? 'sheet' : ''} ${cls || ''}`; el.setAttribute('role', 'dialog');
    el.innerHTML = html; document.body.append(scrim, el);
    return el;
  }
  function place(anchor) {
    if (phone() || !anchor) return;
    const r = anchor.getBoundingClientRect();
    el.style.left = `${Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, r.right - el.offsetWidth))}px`;
    el.style.top = `${Math.max(8, r.top - el.offsetHeight - 8)}px`;
  }

  function open(anchor) {
    anchorBtn = anchor || null;
    const rows = ITEMS().map(x => x.group ? `<div class="pl-group">${esc(x.group)}</div>`
      : `<button class="pl-item" data-pl="${x.k}" role="menuitem"><span class="pl-ic">${x.html || ico(x.icon)}</span><span class="pl-t"><b>${esc(x.t)}</b><small>${esc(x.s)}</small></span></button>`).join('');
    frame(`<div class="pl-menu" role="menu" aria-label="Add to the conversation">${rows}</div>`);
    if (anchor) { anchor.classList.add('open'); anchor.setAttribute('aria-expanded', 'true'); }
    place(anchor);
    el.querySelector('.pl-item').focus({ preventScroll: true });
    el.addEventListener('click', e => { const b = e.target.closest('[data-pl]'); if (b) run(b.dataset.pl); });
  }

  async function run(k) {
    const text = draft();
    if (k === 'propose') return propose({ title: text });
    const a0 = anchorBtn; close();
    if (k === 'later' && window.TribeSched) return window.TribeSched.sendLater(a0);   // p16
    if (k === 'attach') return pick();
    if (k === 'capture') { close(); const u = /^https?:\/\/\S+$/.test(text) ? text : ''; if (u) clearDraft(); return window.TribeCaptures.addLink({ channel: chan(), url: u }); }   // feat/captures
    if (k === 'voicenote') { close(); return window.TribeCaptures.recorder({ channel: chan() }); }   // feat/captures
    if (k === 'gif') return window.TribeChatRich.gifPicker(anchorBtn);   // feat/chat2
    if (k === 'meet') { close(); return window.TribeMeetings.open({ channel: chan(), title: text.slice(0, 160) }); }   // p14
    if (k === 'poll') return window.TribeVotes.openComposer({ question: text.slice(0, 200), channel: 'general' });
    if (k === 'task') {
      const title = text || prompt('Task');
      if (!title) return;
      try { const { task } = await C.api('/tasks', { method: 'POST', body: { title: title.slice(0, 200) } }); if (text) clearDraft(); toast(`Task added: ${task.title}`); } catch (e) { toast(e.message); }
      return;
    }
    if (k === 'askagent') return window.TribeAskAgent.open({ text });   // feat/any-llm
    if (k === 'ai') {   // @ai (server/askai.js): a teammate's Claude, the local model, or the board
      const i = input(); if (i) { i.value = '@ai ' + text.replace(/^@ai\s*/i, ''); i.dispatchEvent(new Event('input', { bubbles: true })); i.focus(); }   // they press send; the question shows in chat
      return;
    }
    if (k === 'clearer' && window.TribeYoke) return window.TribeYoke.clearer(text);   // feat/agentyoke
    if (k === 'claude' && window.TribeYoke && myAgent()) return window.TribeYoke.askDraft(text);   // feat/agentyoke: "You and Pixel"
    if (k === 'claude') {
      const ag = myAgent();
      if (!ag) { const b = $('#cc-connect'); if (b) b.click(); return; }
      if (window.TribeDM) window.TribeDM.open(ag.id);
      return;
    }
    if (k === 'remind') {
      const t = text || prompt('What and when? (e.g. "playtest friday 7pm")'); if (!t) return;
      try { await window.TribePlan.quickAdd(window.TribePlan.parse(t)); if (text) clearDraft(); toast('Scheduled'); } catch (e) { toast(e.message); }
      return;
    }
    if (k === 'newdoc') {   // three quick starts; each exports from its own menu (app/ui/exporter.js)
      const D = window.TribeDocs, A = window.TribeApp;
      const m = document.createElement('div'); m.className = 'ex-pop'; m.id = 'pl-new'; m.setAttribute('role', 'menu');
      m.innerHTML = '<p class="ex-h">Start a…</p><button type="button" class="ex-i" data-n="doc">📝 Doc</button><button type="button" class="ex-i" data-n="sheet">📊 Sheet</button><button type="button" class="ex-i" data-n="deck">🎞 Slides</button>';
      document.body.appendChild(m); m.style.left = '50%'; m.style.top = '30%'; m.style.transform = 'translateX(-50%)';
      m.querySelectorAll('[data-n]').forEach(b => b.onclick = () => { m.remove(); A.show('docs'); const n = b.dataset.n; if (n === 'sheet') D.newSheet(); else if (n === 'deck') D.newDeck(); else D.create('Untitled doc', ''); });
      setTimeout(() => document.addEventListener('click', function off(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('click', off, true); } }, true), 0);
      return;
    }
    if (k === 'note') {
      const t = text || prompt('Note'); if (!t) return;
      try {
        if (window.TribeNotes && window.TribeNotes.add) await window.TribeNotes.add(t);
        else await C.api('/chat/general', { method: 'POST', body: { text: `@secretary note ${t}` } });
        if (text) clearDraft(); toast('Noted');
      } catch (e) { toast(e.message); }
      return;
    }
    if (k === 'studios') return window.TribeStudios.open();
    if (k === 'bug') return window.TribeBugs.capture();
  }

  const TEXTY = /\.(md|markdown|txt|text|csv|json|ya?ml|js|ts|py|css|html?)$/i;
  function pick() {
    const i = document.createElement('input'); i.type = 'file'; i.multiple = true;
    i.onchange = async () => {
      const pics = [...(i.files || [])].filter(f => /^image\/(png|jpeg|gif|webp)$/.test(f.type) && f.size <= 6 * 1024 * 1024);   // feat/chat2: pictures go together as one grid
      if (pics.length && window.TribeChatRich) { await window.TribeChatRich.sendImages(pics, chan()); }
      for (const f of i.files || []) {
        if (pics.includes(f) && window.TribeChatRich) continue;
        try {
          if (/^image\/(png|jpeg|gif|webp)$/.test(f.type) && f.size <= 3 * 1024 * 1024) {
            await C.api(`/chat/${chan()}/image`, { method: 'POST', body: { data: await toB64(f), mime: f.type, text: draft() } }); clearDraft();
          } else if (TEXTY.test(f.name) && f.size < 2_000_000 && window.TribeDocs) {   // text stays editable: it becomes a doc
            await window.TribeDocs.importFiles([f]);
            await C.api(`/chat/${chan()}`, { method: 'POST', body: { text: `📎 Shared **${f.name}** in Files` } });
          } else if (f.size <= 8 * 1024 * 1024) {   // anything else (PDF, zip, big photo…) is kept as a file to download
            await C.api(`/chat/${chan()}/file`, { method: 'POST', body: { data: await toB64(f), name: f.name, mime: f.type, text: draft() } }); clearDraft();
          } else toast(`${f.name} is over 8 MB: put it in the code repository instead`);
        } catch (e) { toast(e.message); }
      }
    };
    i.click();
  }

  // Propose to the tribe: a title, a pitch (a "- [ ]" checklist becomes tasks), and when voting closes.
  function propose(prefill = {}) {
    frame(`<form class="pl-form" id="pl-prop">
        <div class="pl-eye">Proposal to the tribe</div>
        <h3>What should we do?</h3>
        <input id="pl-title" maxlength="120" placeholder="Add a double jump to Pixel Quest" value="${esc(prefill.title || '')}" required>
        <textarea id="pl-body" rows="5" placeholder="Why it matters, and what it takes.&#10;- [ ] Checklist items become tasks if it passes">${esc(prefill.body || '')}</textarea>
        <label class="pl-row">Voting closes
          <select id="pl-dl"><option value="0">when decided</option><option value="60">in 1 hour</option><option value="1440" selected>in 24 hours</option><option value="4320">in 3 days</option></select></label>
        <p class="pl-hint">Everyone in this project votes. If it's approved it goes to the Board: a milestone, a decision record, and tasks from the checklist.</p>
        <div class="pl-foot"><button type="button" class="btn" data-x>Cancel</button><button class="btn primary" type="submit">Propose</button></div>
      </form>`, 'form');
    place(anchorBtn);
    const f = $('#pl-prop'); $('#pl-title').focus();
    f.querySelector('[data-x]').onclick = close;
    f.onsubmit = async e => {
      e.preventDefault();
      const title = $('#pl-title').value.trim(); if (!title) return;
      const btn = f.querySelector('[type=submit]'); btn.disabled = true;
      try {
        await C.api('/chat/general/vote', { method: 'POST', body: { pitch: { title, body: $('#pl-body').value.trim() }, minutes: Number($('#pl-dl').value) || 0 } });
        if (draft() === title || draft() === (prefill.title || '')) clearDraft();
        close(); toast('Proposed. Everyone can vote in the chat.');
      } catch (err) { btn.disabled = false; toast(err.message); }
    };
  }

  document.addEventListener('keydown', e => { if (e.key === 'Escape' && el) close(); });
  addEventListener('resize', () => { if (el && !phone()) place(anchorBtn); });
  window.TribePlus = { open, close, propose };
})();

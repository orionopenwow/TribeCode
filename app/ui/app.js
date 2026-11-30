// App shell: theme, profile, Home checklist, drop zone, and hooks used by onboarding/tour/updater.
(function () {
  const $ = s => document.querySelector(s);
  const S = window.TribeStore;
  const params = new URLSearchParams(location.search);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const initials = n => (n || '?').trim().split(/\s+/).map(w => [...w][0]).slice(0, 2).join('').toUpperCase() || '?';
  const ink = c => (['#FFB86B', '#38C6B1', '#3DD6D0', '#9AE66E', '#E7E9EE'].includes(c) ? '#0B0C10' : '#fff');
  const drops = [];
  let serverBrain = null;     // brain status reported by the tribe host          // files dropped this session (unsaved until saveAll)
  const mq = matchMedia('(prefers-color-scheme: light)');

  // Optional demo room so the hand-off flow has someone to hand off to (?demo=1)
  const demo = params.has('demo') ? {
    peers: [{ id: 'maya', name: 'Maya' }, { id: 'jay', name: 'Jay' }],
    agentRuns: [{ id: 'run-fishing', task: 'Fishing mini-game' }],
    claims: [{ id: 'claim-1', path: 'src/world/campfire.ts' }],
  } : { peers: [], agentRuns: [], claims: [] };

  // Themes live in themes.js / themes.css: a base mode (body.dark / body.light) plus data-theme on <body>.
  function applyTheme(t) {
    if (window.TribeThemes) return window.TribeThemes.apply(typeof t === 'string' && t !== S.get().theme ? t : S.get());
    const mode = t === 'system' ? (mq.matches ? 'light' : 'dark') : t;
    document.body.classList.toggle('dark', mode !== 'light');
    document.body.classList.toggle('light', mode === 'light');
  }

  const CHECKS = [
    { key: 'setup', label: 'Set up this computer', go: 'Open', run: () => window.TribeOnboarding.open({ fromSettings: true }) },
    { key: 'tour', label: 'Take the 60-second tour', go: 'Start', run: () => window.TribeFlintTour && window.TribeFlintTour.start() },
    { key: 'drop', label: 'Drop your first file into the drop zone', go: 'Show me', run: () => { const d = $('#dropzone'); d.classList.add('over'); d.scrollIntoView({ block: 'center' }); setTimeout(() => d.classList.remove('over'), 1400); } },
    { key: 'brain', label: 'Connect a local brain (Ollama + Qwen)', go: 'Connect', run: async () => { await window.TribeOnboarding.open({ fromSettings: true }); window.TribeOnboarding.goTo(4); } },
    { key: 'invite', label: 'Invite a friend', go: 'Invite', run: () => openInvite() },
  ];

  function refresh() {
    const st = S.get();
    applyTheme(st.theme);
    document.body.classList.toggle('compact', st.density === 'compact');
    const first = st.name && st.name !== 'Me' ? st.name.split(' ')[0] : '';   // 'Me' is the placeholder name, not a real one
    const tribeName = window.TribeClient && window.TribeClient.state().tribe && window.TribeClient.state().tribe.name;
    $('#ws-name').textContent = tribeName || (first ? `${first}'s Tribe` : 'My Tribe');
    for (const id of ['#me-avatar', '#room-me']) { const a = $(id); if (!a) continue; a.textContent = initials(st.name); a.style.background = st.color; a.style.color = ink(st.color); }
    if ($('#room-name')) $('#room-name').textContent = st.name || 'You';
    if ($('#folder-label')) $('#folder-label').textContent = st.folder || 'Not set';
    $('#brain-label').textContent = serverBrain && serverBrain.online ? `${serverBrain.model} · host` : st.brain.enabled ? `${st.brain.model} · local` : 'brain off';

    if (!$('#checklist')) return;
    const done = CHECKS.filter(c => st.checklist[c.key]).length;
    $('#check-count').textContent = `${done} of ${CHECKS.length}`;
    $('#check-bar').style.width = (done / CHECKS.length * 100) + '%';
    $('#checklist').innerHTML = CHECKS.map(c => `
      <button class="check ${st.checklist[c.key] ? 'done' : ''}" data-check="${c.key}">
        <span class="box">${st.checklist[c.key] ? '<svg class="i" style="width:13px;height:13px;stroke-width:2.4"><use href="#i-tick"/></svg>' : ''}</span>
        <span class="label">${c.label}</span><span class="go">${c.go} →</span></button>`).join('');
    document.querySelectorAll('[data-check]').forEach(b => b.addEventListener('click', () => CHECKS.find(c => c.key === b.dataset.check).run()));
  }

  let toastTimer;
  // color-coded toasts: good news green, problems rose, heads-ups amber, everything else teal. Pass a kind, or it's guessed.
  const TOAST_ICON = { ok: '✓', err: '!', warn: '⚠', info: 'i' };
  function toastKind(msg) {
    const m = String(msg).toLowerCase();
    if (/(could not|couldn't|can't|cannot|failed|error|not saved|refused|denied|offline|didn't|did not|no access|not allowed|too big|is over)/.test(m)) return 'err';
    if (/(only the host|needs|first\b|waiting|paused|retrying|heads up|careful|expires|ending)/.test(m)) return 'warn';
    if (/(saved|done|added|approved|shipped|sent|copied|joined|connected|ready|merged|created|deleted|thanks|on\b|published|✓|✅|🎉)/.test(m)) return 'ok';
    return 'info';
  }
  // p13: act = { label, run } adds one button (Undo after a delete); the toast then stays a little longer
  function toast(msg, kind, act) {
    // p15 (local-first): your own tribe never gets a floating "needs a host / online" note; the place says it inline
    try { const N = window.TribeNextOpts, O = window.TribeOffline; if (N && O && O.solo && O.solo() && N.WHY.some(f => N.why(f) === String(msg || ''))) return; } catch {}
    let t = $('.toast'); if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.setAttribute('aria-live', 'polite'); document.body.appendChild(t); }
    const k = TOAST_ICON[kind] ? kind : toastKind(msg);
    t.className = `toast t-${k}`; t.innerHTML = '';
    const ic = document.createElement('span'); ic.className = 'toast-ic'; ic.setAttribute('aria-hidden', 'true'); ic.textContent = TOAST_ICON[k];
    const tx = document.createElement('span'); tx.className = 'toast-tx'; tx.textContent = msg;
    t.append(ic, tx);
    if (act && act.label && typeof act.run === 'function') {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'toast-act'; b.textContent = act.label;
      b.onclick = () => { t.classList.add('hidden'); clearTimeout(toastTimer); try { act.run(); } catch (e) { console.error(e); } };
      t.append(b);
    }
    t.classList.remove('hidden');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), act ? 7000 : k === 'err' ? 5200 : 3600);
  }

  // drop zone
  const dz = $('#dropzone');
  dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('over'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('over'));
  dz.addEventListener('drop', e => {
    e.preventDefault(); dz.classList.remove('over');
    const files = [...e.dataTransfer.files];
    const url = e.dataTransfer.getData('text/uri-list');
    if (url) files.push({ name: url, size: 0 });
    const real = [...e.dataTransfer.files];
    if (url && !real.length) {
      window.TribeDocs.create(url.replace(/^https?:\/\//, '').slice(0, 60), `Link: ${url}\n\n> Google Docs import arrives with the Drive connector. Paste the text below for now.\n`, url).then(() => show('docs'));
      S.set({ checklist: { drop: true } }); refresh(); return;
    }
    if (!real.length) return;
    real.forEach(f => drops.push({ name: f.name, size: f.size, saved: true }));
    renderDrops();
    // Text becomes docs; anything else (PDF, zip, images…) is shared in the chat as a file, so its bytes are kept
    // (Docs import alone keeps only a stub for binary files).
    const texty = f => /\.(md|markdown|txt|text|csv|json|ya?ml|js|ts|py|css|html?)$/i.test(f.name) && f.size < 2_000_000;
    const bin = C.connected() ? real.filter(f => !texty(f)) : [];
    const txt = real.filter(f => !bin.includes(f));
    const toB64 = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(f); });
    (async () => {
      for (const f of bin) {
        if (f.size > 8 * 1024 * 1024) { toast(`${f.name} is over 8 MB: put it in the code repository instead`); continue; }
        try { await C.api('/chat/general/file', { method: 'POST', body: { data: await toB64(f), name: f.name, mime: f.type } }); toast(`${f.name} shared in the chat`); } catch (err) { toast(err.message); }
      }
      if (txt.length) { await window.TribeDocs.importFiles(txt); show('docs'); } else if (bin.length) show('chat');
    })();
  });
  function renderDrops() {
    $('#drops').innerHTML = drops.slice(-4).map(d => `<div><svg class="i" style="width:15px;height:15px;color:var(--accent-2)"><use href="#i-doc"/></svg><span>${esc(d.name)}</span><span class="faint" style="margin-left:auto">${d.saved ? 'saved' : 'queued'}</span></div>`).join('');
  }

  // nav + views (the shell: app/ui/shell.js renders the nest, breadcrumbs and menus around these)
  const VIEWS = { hub: 'Home', home: 'Dashboard', chat: 'Messages', requests: 'Requests', docs: 'Files', tasks: 'Board', board: 'Proposals', bugs: 'Bugs', repo: 'Code repository', calendar: 'Calendar', visuals: 'Visuals', coord: 'Coordinate' };
  const ALIAS = { overview: 'home', inbox: 'home' };
  let current = 'home';
  function show(view) {
    view = ALIAS[view] || view;
    if (!VIEWS[view]) return;
    // Chat needs a tribe: with none yet, the Global Hub (quick launch, scratchpad, host or join) instead of a dead box.
    if (view === 'chat' && !C.hasToken()) { view = 'hub'; setTimeout(() => toast('Chat lives in a tribe. Start one or join with a link, right here.'), 0); }
    const leaving = current;
    document.body.classList.remove('mobile-chat', 'drawer-open');
    Object.keys(VIEWS).forEach(v => { const el = $('#view-' + v); if (el) el.classList.toggle('hidden', v !== view); });
    document.querySelectorAll('[data-nav]').forEach(b => b.classList.toggle('on', b.dataset.nav === view));
    document.querySelectorAll('[data-go]').forEach(b => b.classList.toggle('on', b.dataset.go === view && !b.textContent.includes('Milestones')));
    const crumb = $('#crumb-label'); if (crumb) crumb.textContent = VIEWS[view];
    document.body.dataset.view = view;
    if (view === 'tasks') { window.TribeTasks.load(); if (window.TribeLanes) window.TribeLanes.load(); }   // feat/board: the lanes over the tasks
    if (view === 'board') window.TribeBoard.load();
    if (view === 'docs') window.TribeDocs.load();
    if (view === 'bugs') window.TribeBugs.load();
    if (view === 'repo') window.TribeRepo.load();
    if (view === 'calendar') window.TribePlan.show();
    if (view === 'visuals') window.TribeVisuals.show();
    if (view === 'chat') { const l = $('#chat-list'); if (l) l.scrollTop = 1e9; if (!isPhone()) setTimeout(() => { const i = $('#chat-input'); if (i && !document.activeElement.closest('.modal')) i.focus({ preventScroll: true }); }, 0); }
    current = view;
    if (window.TribeHub) { if (view === 'hub') window.TribeHub.onShow(); else { if (leaving === 'hub') window.TribeHub.onHide(); window.TribeHub.remember(view); } }
    if (window.TribeProjects) window.TribeProjects.onShow(view);   // overview, requests, cascade highlight
    if (window.TribeShell) window.TribeShell.onShow(view);
    if (window.TribeCoord && view === 'coord') window.TribeCoord.show();
    window.TribeClient.sendActivity(VIEWS[view]);
    try { sessionStorage.setItem('tribecode.view', view); } catch {}
  }
  // One delegated handler for every [data-nav] button (nest rows, tab bar, cards, menus).
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-nav]'); if (!b || b.disabled) return;
    const v = ALIAS[b.dataset.nav] || b.dataset.nav;
    if (v === 'hub' && window.TribeHub) window.TribeHub.open('home');
    else if (VIEWS[v]) show(v);
    else if (v === 'brain') { show('home'); document.querySelector('#standup-card').scrollIntoView({ block: 'center' }); }
  });

  const isPhone = () => matchMedia('(max-width: 820px)').matches;
  $('#menu-btn').addEventListener('click', e => { e.stopPropagation(); document.body.classList.toggle('drawer-open'); });
  document.addEventListener('click', e => { if (document.body.classList.contains('drawer-open') && !e.target.closest('.side') && !e.target.closest('#menu-btn') && !e.target.closest('.tf-pop')) document.body.classList.remove('drawer-open'); });
  document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => {
    if (VIEWS[b.dataset.go]) show(b.dataset.go);
  }));

  // ---- live room + chat ----
  const C = window.TribeClient;
  const nameOf = id => { if (id === 'tribecode') return 'TribeCode'; const m = (C.state().members || []).find(x => x.id === id); return m ? m.name : 'someone'; };
  const colorOf = id => { const m = (C.state().members || []).find(x => x.id === id); return m ? m.color : '#6C7CFF'; };
  const md = t => window.TribeMD.inline(t).replace(/\n/g, '<br>');
  function renderRoom(list) {
    const st = S.get();
    if (!C.hasToken() || !list || !list.length) return;
    const on = list.filter(m => m.online).length;
    $('#room-count').textContent = `${on} online`;
    const meId = (C.state().me || {}).id;
    // Connect your Claude Code: one clear card, only while your own agent isn't connected (feat/sidebar-widgets)
    const cc = $('#cc-connect'); if (cc) cc.classList.toggle('hidden', list.some(m => m.role === 'agent' && m.owner === meId && m.online));
    const shown = list.filter(m => m.role !== 'agent');   // agents have their own list below (coord.js #room-agents)
    const roomRow = m => `
      <div class="person ${m.online ? 'on' : ''} ${m.role === 'agent' ? 'agent' : ''}" data-follow="${esc(m.id)}" title="${m.online && m.id !== meId && m.role !== 'agent' ? 'Click to follow ' + esc(m.name) : ''}">
      <div class="avatar" style="background:${m.role === 'agent' ? 'var(--surface-3)' : esc(m.color)};color:${ink(m.color)}">${m.role === 'agent' ? (window.TribeIcons ? window.TribeIcons.svg('agent', 15) : '') : esc(initials(m.name))}<span class="st"></span></div>
      <div><span>${esc(m.name)}${meId === m.id ? ' <span class="faint">(you)</span>' : ''}${(C.state().huddle || []).some(h => h.id === m.id) ? ` <span title="In the huddle" class="rm-mic">${window.TribeIcons ? window.TribeIcons.svg('mic', 12) : ''}</span>` : ''}${window.TribeRoles ? window.TribeRoles.badge(m, { quiet: true }) : m.role === 'host' ? ' <span class="rm-pill">host</span>' : ''}</span><div class="what">${m.online ? (window.TribeProjects ? window.TribeProjects.whereLabel(m) : '') + esc(m.where || 'Home') : m.role === 'agent' ? 'idle' : 'offline'}</div></div></div>`;   // online: the avatar's dot; host: a small pill
    $('#room-list').innerHTML = window.TribeProfiles ? window.TribeProfiles.grouped(shown, roomRow)   // feat/profiles: grouped by presence (Online / Idle / Do not disturb / Offline)
      : shown.slice().sort((a, b) => b.online - a.online || (a.role === 'agent') - (b.role === 'agent')).map(roomRow).join('');
    $('#room-list').querySelectorAll('[data-follow]').forEach(el => el.onclick = () => follow(el.dataset.follow));
    const rh = $('#room-hint'); if (rh) rh.classList.toggle('hidden', shown.length > 1);
    $('#room-hint').textContent = 'Invite friends to see them here.';
  }
  function follow(mid) {
    const m = (C.state().members || []).find(x => x.id === mid);
    if (!m || !m.online || m.role === 'agent' || m.id === (C.state().me || {}).id) return;
    const w = m.where || 'Home', view = Object.keys(VIEWS).find(k => w.startsWith(VIEWS[k])) || 'home';
    show(view);
    const doc = w.match(/^Docs · (.+)$/);
    if (doc) C.api('/docs').then(({ docs }) => { const d = docs.find(x => x.title === doc[1]); if (d) window.TribeDocs.open(d.slug); }).catch(() => {});
    toast(`Following ${m.name} to ${w}`);
  }
  function renderClaims(list) {
    const meId = (C.state().me || {}).id;
    const cbx = $('#claims-box'); if (cbx) cbx.classList.toggle('hidden', !list || !list.length);
    $('#claims-list').innerHTML = (list || []).map(c => `<div class="claim"><svg class="i" style="width:14px;height:14px;color:var(--amber)"><use href="#i-folder"/></svg>
      <code title="${esc(c.note || '')}">${esc(c.path)}</code><span class="faint">${esc(c.name)}</span>${c.by === meId ? `<button class="linkish" data-unclaim="${esc(c.id)}">release</button>` : ''}</div>`).join('');
    $('#claims-list').querySelectorAll('[data-unclaim]').forEach(b => b.onclick = () => C.api('/claims/' + b.dataset.unclaim, { method: 'DELETE' }).catch(e => toast(e.message)));
  }
  // Connect your AI (feat/any-llm): Claude Code, Codex CLI, Gemini CLI, Qwen Code, Cursor or any MCP client, from
  // anywhere (this computer, same Wi-Fi, or a remote session at home via the public link); see whether it's connected,
  // and disconnect in one click. Claude Code keeps its one-line flow; the other tools get their exact setup (connectai.js).
  const CAI = () => window.TribeConnectAI;
  const aiChips = (sel) => (CAI() ? CAI().chipsHtml(sel) : '');
  function wireChips(opts) { $('#invite-body').querySelectorAll('[data-cai-tool]').forEach(b => b.onclick = () => connectClaude({ ...(opts || {}), tool: b.dataset.caiTool })); }
  async function connectTool(kind, opts) {
    const body = $('#invite-body'), T = CAI().tool(kind);
    body.innerHTML = `<h2><span class="emo" aria-hidden="true">🔌</span>Connect your AI</h2>${aiChips(kind)}<p class="lead">Creating a key for ${esc(T[1])}…</p>`; wireChips(opts);
    let r, where, stop = null;
    try { r = await C.api('/agents', { method: 'POST', body: { kind } }); } catch (e) { body.innerHTML = `<h2>Couldn't create a key</h2><p class="lead">${esc(e.message)}</p><div class="modal-foot"><button class="btn" data-close>Close</button></div>`; body.querySelector('[data-close]').onclick = closeInvite; return; }
    const tabs = [['anywhere', 'Anywhere'], ['wifi', 'Same Wi-Fi'], ['here', 'This computer']].filter(([k]) => r.setup && r.setup[k]);
    where = r.setup.anywhere ? 'anywhere' : (location.hostname === 'localhost' || location.hostname === '127.0.0.1') ? 'here' : (r.setup.wifi ? 'wifi' : 'here');
    const draw = () => {
      const s = r.setup[where] || {};
      body.innerHTML = `${opts && opts.welcome ? '<span class="eyebrow">You\'re in</span>' : ''}<h2><span class="emo" aria-hidden="true">🔌</span>Connect your AI</h2>${aiChips(kind)}
        <p class="lead">${esc(T[1])} joins as <b>${esc(r.agent.name)}</b>: it sees the board, docs and chat, claims files before editing and posts gists, like any agent here.</p>
        ${tabs.length > 1 ? `<div class="cc-tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" class="cc-tab ${k === where ? 'on' : ''}" aria-selected="${k === where}" data-where="${k}">${l}</button>`).join('')}</div>` : ''}
        <div id="cc-setup" data-kind="${esc(kind)}">${CAI().setupHtml(s)}</div>
        <div class="cc-status" id="cc-status"><span class="cc-dot"></span>Waiting for it to connect…</div>
        <p class="faint" style="font-size:13px;line-height:1.5">TribeCode works with ${esc(T[1])}; it isn't made by its vendor. A new key replaces the old one. Agents can't vote, approve or invite people.</p>
        <div class="modal-foot"><span style="flex:1"></span><button class="btn" data-close>${opts && opts.welcome ? 'Later' : 'Done'}</button></div>`;
      wireChips(opts); CAI().wire($('#cc-setup'), s, toast);
      body.querySelectorAll('[data-where]').forEach(b => b.onclick = () => { where = b.dataset.where; draw(); });
      body.querySelector('[data-close]').onclick = () => { if (stop) stop(); closeInvite(); };
      if (stop) stop(); stop = CAI().watch(r.agent.id, $('#cc-status'), () => !$('#invite-modal').classList.contains('hidden'));
    };
    draw();
  }
  // A person's own agent joins one way, Invite your agent, in the one invite sheet (inviteagent.js). Asked for by
  // tool, the Claudes open there; the other tools keep this sheet (a plain key per tool: the TribeCode MCP page, the
  // Agents Hub and the invite sheet's "Connect another AI").
  const CLAUDE_TOOLS = ['claude-code', 'claude-desktop', 'claude-ai'];
  async function connectClaude(opts) {
    if (!C.connected()) return openInvite();
    const tool = opts && opts.tool;
    if ((!tool || CLAUDE_TOOLS.includes(tool) || !CAI()) && window.TribeInvite) return window.TribeInvite.open({ who: 'agent', kind: tool || undefined, fresh: !!(opts && opts.fresh && tool), welcome: !!(opts && opts.welcome) });
    if (window.TribeInvite) window.TribeInvite.close();
    $('#invite-modal').classList.remove('hidden');
    return connectTool(tool, opts);
  }
  $('#cc-connect').addEventListener('click', () => connectClaude());
  C.on('claims', renderClaims);
  C.on('hello', () => C.api('/claims').then(r => { C.state().claims = r.claims; renderClaims(r.claims); }).catch(() => {}));

  function chatHtml(m) {
    const sys = m.by === 'tribecode', when = new Date(m.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (window.TribeChatX) window.TribeChatX.seen(m, 'general');   // chatx.js upgrades it (replies, reactions, voice notes…)
    return `<div class="msg ${sys ? 'sys' : ''}" data-id="${esc(m.id || '')}"><div class="avatar" style="background:${sys ? 'var(--surface-3)' : esc(colorOf(m.by))};color:${sys ? 'var(--accent-2)' : ink(colorOf(m.by))}">${sys ? (window.TribeIcons ? window.TribeIcons.svg('flame', 15) : '') : esc(initials(nameOf(m.by)))}</div>
      <div><b>${esc(nameOf(m.by))}</b><time>${when}</time><p>${md(m.text)}</p></div></div>`;
  }
  // Chat sticks to the newest message unless you've scrolled up to read history.
  let readingHistory = false;
  $('#chat-list').addEventListener('scroll', () => { const l = $('#chat-list'); readingHistory = l.scrollTop + l.clientHeight < l.scrollHeight - 60; }, { passive: true });
  new ResizeObserver(() => { if (!readingHistory) $('#chat-list').scrollTop = 1e9; }).observe($('#chat-list'));
  const PAGE = 100;
  const moreBtn = () => '<button class="chat-more" id="chat-more" type="button">Load earlier messages</button>';
  // Instant first paint: the last messages this device saw draw at once (faded slightly), then the server's copy replaces them.
  const chatCacheKey = () => `tribecode.chatcache:${C.base ? C.base() : ''}:${C.project ? C.project() : ''}`;
  const chatCache = { get() { try { return JSON.parse(localStorage.getItem(chatCacheKey()) || 'null'); } catch { return null; } }, set(m) { try { localStorage.setItem(chatCacheKey(), JSON.stringify(m.slice(-60))); } catch {} } };
  function paintCachedChat() {
    const list = $('#chat-list'); if (!list || list.querySelector('.msg')) return;
    const m = chatCache.get(); if (!m || !m.length) return;
    list.innerHTML = m.map(chatHtml).join(''); list.classList.add('from-cache'); list.scrollTop = 1e9;
  }
  async function loadChat() {
    paintCachedChat();
    try {
      const { messages } = await C.api(`/chat/general?limit=${PAGE}`);
      $('#chat-list').classList.remove('from-cache'); chatCache.set(messages);
      $('#chat-list').innerHTML = messages.length ? (messages.length >= PAGE ? moreBtn() : '') + messages.map(chatHtml).join('') : '<div class="empty-room">Say hi 👋<button type="button" class="btn sm ic-empty" data-ic-open>Invite your agent</button></div>';
      $('#chat-list').scrollTop = 1e9;
      for (const it of (C.outbox ? C.outbox() : [])) if (it.kind === 'chat' && it.ch === 'general' && !messages.some(x => x.cid === it.body.cid)) pendingBubble(it.body.text, it.body.cid, C.connected() ? 'sending' : 'waiting');
    } catch {}
  }
  // Older history, a page at a time, keeping your place in the list.
  async function loadEarlier() {
    const list = $('#chat-list'), btn = $('#chat-more'), first = list.querySelector('.msg[data-id]');
    if (!btn || !first) return;
    btn.disabled = true; btn.textContent = 'Loading…';
    try {
      const { messages } = await C.api(`/chat/general?limit=${PAGE}&before=${encodeURIComponent(first.dataset.id)}`);
      // Keep the message you were looking at in the same spot, also after chatx.js upgrades the new bubbles.
      const id = first.dataset.id, offset = el => el.getBoundingClientRect().top - list.getBoundingClientRect().top, was = offset(first);
      const keep = () => { const el = list.querySelector(`.msg[data-id="${CSS.escape(id)}"]`); if (el) list.scrollTop += offset(el) - was; };
      readingHistory = true;
      btn.remove();
      list.insertAdjacentHTML('afterbegin', (messages.length >= PAGE ? moreBtn() : '') + messages.map(chatHtml).join(''));
      keep(); await Promise.resolve(); keep(); requestAnimationFrame(keep);
      if (!messages.length) toast("That's the start of the chat.");
    } catch (e) { btn.disabled = false; btn.textContent = 'Load earlier messages'; toast(e.message); }
  }
  $('#chat-list').addEventListener('click', e => { if (e.target.closest && e.target.closest('#chat-more')) loadEarlier(); });
  async function refreshBrain() {
    if (!C.connected()) return;
    try {
      const { brain } = await C.api('/brain');
      serverBrain = brain; refresh();
      $('#brain-status').title = brain.online ? 'Local brain running on the tribe host' : brain.error;
    } catch {}
  }
  $('#standup-go').addEventListener('click', async () => {
    const b = $('#standup-go'), out = $('#standup-text');
    if (!C.connected()) { toast('Standups use the tribe\'s AI. Start or join a tribe first.'); return; }
    b.disabled = true; b.textContent = 'Writing…'; out.innerHTML = '';
    try { const { text } = await C.api('/brain/standup', { method: 'POST' }); out.innerHTML = window.TribeMD.render(text); b.textContent = 'Rewrite standup'; }
    catch (e) { out.innerHTML = `<p class="faint">${esc(e.status === 503 ? 'No AI is on for the tribe. The host can pick one in Settings › Flint\'s brain (Ollama or a cloud key).' : e.message)}</p>`; b.textContent = "Write today's standup"; }
    b.disabled = false;
  });
  C.on('presence', renderRoom);
  C.on('hello', refreshBrain);
  C.on('hello', () => { loadChat(); refresh(); });
  // Just joined from an invite on a computer: offer the one line that connects their Claude Code (once).
  // Just joined from an invite: land on the project's dashboard, with a friendly "Say hi" and (on a computer) Connect my AI.
  C.on('hello', () => {
    let fresh = false; try { fresh = localStorage.getItem('tribecode.afterJoin') === '1'; localStorage.removeItem('tribecode.afterJoin'); } catch {}
    if (!fresh) return;
    if (window.TribeHub && window.TribeHub.close) try { window.TribeHub.close(); } catch {}
    show('home');
    setTimeout(joinWelcome, 500);
  });
  function joinWelcome() {
    if (document.getElementById('jw-card')) return;
    const me = C.state().me || {}, p = window.TribeProjects && window.TribeProjects.cur ? window.TribeProjects.cur() : null;
    const where = (p && p.name) || (C.state().tribe && C.state().tribe.name) || 'the tribe';
    let by = ''; try { by = localStorage.getItem('tribecode.invitedBy') || ''; localStorage.removeItem('tribecode.invitedBy'); } catch {}   // p13: name who invited you
    const phone = matchMedia('(max-width: 820px)').matches;
    const el = document.createElement('div'); el.id = 'jw-card'; el.className = 'jw-card'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', "You're in");
    el.innerHTML = `<button class="jw-x" id="jw-x" aria-label="Close">${(window.TribeIcons ? TribeIcons.svg('x') : '')}</button><div class="jw-e" aria-hidden="true">${(window.TribeIcons ? TribeIcons.svg('sparkle') : '')}</div>
      <div class="jw-t"><b>You're in ${esc(where)}!</b><span>${by ? `<em class="jw-by" id="jw-by">${esc(by.split(' ')[0])} invited you.</em> ` : ''}Say hi so everyone knows you're here.</span></div>
      <div class="jw-acts"><button class="btn primary" id="jw-hi">${(window.TribeIcons ? TribeIcons.svg('hand') : '')} Say hi</button>${phone ? '' : `<button class="btn" id="jw-ai">${window.TribeIcons ? TribeIcons.svg('plug') : ''} Connect my AI</button>`}</div>`;
    document.body.appendChild(el);
    const close = () => el.remove();
    el.querySelector('#jw-x').onclick = close;
    el.querySelector('#jw-hi').onclick = async () => {
      const b = el.querySelector('#jw-hi'); b.disabled = true;
      try { await C.api('/chat/general', { method: 'POST', body: { text: `👋 Hi everyone! ${String(me.name || '').split(' ')[0] || 'I'} just joined.` } }); toast('Said hi 👋', 'ok'); close(); show('chat'); }
      catch (err) { b.disabled = false; toast(err.message, 'err'); }
    };
    const ai = el.querySelector('#jw-ai'); if (ai) ai.onclick = () => { close(); connectClaude({ welcome: true }); };
  }
  // Unread count in the tab / window title while you're away: "(3) TribeCode".
  let unseen = 0, baseTitle = document.title;
  const paintTitle = () => { document.title = unseen ? `(${unseen > 99 ? '99+' : unseen}) ${baseTitle}` : baseTitle; };
  document.addEventListener('visibilitychange', () => { if (!document.hidden && unseen) { unseen = 0; paintTitle(); } });
  C.on('chat', ({ channel: tChan, message }) => {
    if (!document.hidden || !message || message.by === 'tribecode' || message.by === (C.state().me || {}).id) return;
    if (window.TribeNotifGroups && !window.TribeNotifGroups.countsChat(tChan, message)) return;   // p14: muted / "Only @mentions" / "Nothing" don't count
    if (!/^\(\d+\+?\) /.test(document.title)) baseTitle = document.title;
    unseen++; paintTitle();
  });
  C.on('chat', ({ channel, message }) => {
    if (channel !== 'general') return;
    const list = $('#chat-list'); if (list.querySelector('.empty-room')) list.innerHTML = '';
    if (message && message.id && list.querySelector(`.msg[data-id="${CSS.escape(message.id)}"]`)) return;   // already here (read through GitHub, then caught up)
    list.insertAdjacentHTML('beforeend', chatHtml(message));
    if (!readingHistory) list.scrollTop = 1e9;
    const cm = chatCache.get() || []; cm.push(message); chatCache.set(cm);
  });
  C.on('status', s => {
    const label = { online: 'connected', connecting: 'connecting…', reconnecting: 'reconnecting…', offline: 'local only' }[s.status];
    const dot = { online: 'var(--accent-2)', connecting: 'var(--amber)', reconnecting: 'var(--amber)', offline: 'var(--faint)' }[s.status];
    $('#sync-status').innerHTML = `<span class="dot" style="background:${dot}"></span>${label}`;
    // p7: a member of a tribe can always write: offline, the message waits in the outbox and sends when the tribe is back.
    // Only someone with no tribe at all sees the composer off.
    const member = C.hasToken();
    $('#chat-form').classList.toggle('disabled', !member && s.status !== 'online');
    const inp = $('#chat-input'); if (!inp.dataset.dmPh) inp.placeholder = member ? 'Message the tribe…' : 'Connect to a tribe to chat';
  });
  $('#chat-form').addEventListener('submit', async e => {
    e.preventDefault();
    const inp = $('#chat-input'), text = inp.value.trim(); if (!text) return;
    if (!C.hasToken()) return openInvite();
    inp.value = '';
    sendQueued('general', '/chat/general', { text });
  });
  // ---------- instant messages (the outbox, tribe.js): your message shows at once, faint until the server has it ----------
  // Offline or while the tribe wakes up, it waits in the outbox and sends by itself; a refusal marks it with Retry.
  const obTr = t => (window.TribeI18n && window.TribeI18n.t ? window.TribeI18n.t(t, t) || t : t);
  const obIco = n => (window.TribeIcons ? window.TribeIcons.svg(n, 12, 'msg-ico') : '');
  function pendingBubble(text, cid, state = 'sending', ch) {
    // p7: a DM or another channel draws in #dm-list (dm.js); #general in #chat-list. Before, a DM's bubble went into the hidden
    // #general list, so a DM written offline looked lost.
    if (!ch) ch = (window.TribeDM && window.TribeDM.current && window.TribeDM.current()) || 'general';
    const list = (ch !== 'general' && $('#dm-list')) || $('#chat-list'); if (!list) return;
    if (list.querySelector('.empty-room')) list.innerHTML = '';
    const me = C.state().me || {}, when = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const old = list.querySelector(`.msg.pending[data-cid="${CSS.escape(cid)}"]`); if (old) old.remove();
    list.insertAdjacentHTML('beforeend', `<div class="msg mine pending ${state === 'failed' ? 'failed' : ''}" data-cid="${esc(cid)}"><div class="avatar" style="background:${esc(me.color || '#F26B1D')};color:${ink(me.color || '#F26B1D')}">${esc(initials(me.name || 'Me'))}</div>
      <div><b>${esc(me.name || 'You')}</b><time>${when}</time><p>${md(text)}</p><span class="msg-state">${state === 'failed' ? `${obIco('x')}${obTr("Didn't send")} · <button class="linkish" data-retry>${obTr('Try again')}</button> · <button class="linkish" data-drop>${obTr('Delete')}</button>` : state === 'waiting' ? `${obIco('clock')}${obTr('Waiting to send')}` : 'Sending…'}</span></div></div>`);
    readingHistory = false; list.scrollTop = 1e9;
  }
  function sendQueued(ch, path, body) {
    const cid = C.newId(); pendingBubble(body.text, cid, C.connected() ? 'sending' : 'waiting', ch);
    if (C.send) C.send({ type: 'typing', channel: ch, stop: true });
    const E = window.TribeE2E;
    if (E && String(ch).startsWith('dm-')) {   // feat/p12-e2ee: a private message is sealed here, so the outbox and the server only see ciphertext
      E.seal(ch, { ...body, cid }).then(b => C.queue(path, b, { kind: 'chat', ch }))
        .catch(err => { pendingBubble(body.text, cid, 'failed', ch); toast(`Message not sent: ${err.message}`, 'err'); });
      return cid;
    }
    C.queue(path, { ...body, cid }, { kind: 'chat', ch });
    return cid;
  }
  C.on('outbox-failed', ({ item, error }) => {
    if (item.kind !== 'chat') return toast(`Couldn't finish that: ${error}`, 'err');
    const said = item.body.enc ? ((window.TribeE2E && window.TribeE2E.peekPlain(item.body.cid)) || obTr('Private message')) : item.body.text;   // feat/p12-e2ee: the queue holds only the sealed copy
    pendingBubble(said, item.body.cid, 'failed', item.ch); toast(`Message not sent: ${error}`, 'err');
    const el = document.querySelector(`.msg.pending[data-cid="${CSS.escape(item.body.cid)}"]`); if (!el) return;
    el.querySelector('[data-retry]').onclick = () => { pendingBubble(said, item.body.cid, 'sending', item.ch); C.queue(item.path, item.body, { kind: 'chat', ch: item.ch }); };
    el.querySelector('[data-drop]').onclick = () => el.remove();
  });
  C.on('status', st => { if (st.status === 'online') document.querySelectorAll('.msg.pending:not(.failed) .msg-state').forEach(x => { x.textContent = obTr('Sending…'); }); });
  C.on('outbox-sent', ({ item }) => {   // p7: pictures and voice notes echo back without our bubble's text: drop the bubble once the server has it
    const cid = item && item.body && item.body.cid; if (!cid || item.kind !== 'chat-media') return;
    setTimeout(() => document.querySelectorAll(`.msg.pending[data-cid="${CSS.escape(cid)}"]`).forEach(el => el.remove()), 400);
  });

  // ---- invites ----
  // Every way to invite opens the one sheet (inviteone.js): opts { who: 'friend' | 'guest' | 'claude', project }.
  function openInvite(opts) {
    if (!C.connected()) return joinOrHost();
    return window.TribeInvite.open(opts && typeof opts === 'object' && !(opts instanceof Event) ? opts : {});
  }
  // No tribe on this device yet: join one with a link, or (the desktop app) host one here.
  function joinOrHost() {
    const body = $('#invite-body');
    if (window.TribeInvite) window.TribeInvite.close();
    $('#invite-modal').classList.remove('hidden');
    {
      const desktop = window.TribeHost.isDesktop;
      body.innerHTML = desktop ? `<h2>${window.__hostError ? 'Your tribe did not start' : 'Starting your tribe…'}</h2>
          ${window.__hostError ? `<pre class="host-err">${esc(window.__hostError)}</pre>` : ''}
          <div class="modal-foot"><button class="btn ghost" id="join-instead">Join a friend instead</button><span style="flex:1"></span><button class="btn" data-close>Close</button><button class="btn primary" id="host-here">${window.__hostError ? 'Try again' : 'Host on this computer'}</button></div>`
        : `<h2>Join a tribe</h2>
          <div class="field"><label for="join-link">Invite link</label><div class="folder"><input class="input" id="join-link" placeholder="https://…/join/k7Qx2"><button class="btn primary" id="join-go">Join</button></div></div>
          <p class="faint" style="font-size:12.5px">To host your own tribe, open the TribeCode desktop app (developers can also run <span class="code" style="display:inline;padding:2px 6px">npm start</span>).</p>
          <div class="modal-foot"><button class="btn" data-close>Close</button></div>`;
      if (desktop) { $('#host-here').onclick = hostHere; $('#join-instead').onclick = () => window.TribeSettings.joinPrompt(); }
      else { $('#join-go').onclick = () => joinLink($('#join-link').value); $('#join-link').onkeydown = e => { if (e.key === 'Enter') joinLink($('#join-link').value); }; }
    }
    body.querySelectorAll('[data-close]').forEach(b => b.onclick = closeInvite);
  }
  const closeInvite = () => { if (window.TribeInvite && window.TribeInvite.isOpen()) return window.TribeInvite.close(); $('#invite-modal').classList.add('hidden'); $('#invite-body').classList.remove('np-setup', 'ii', 'io'); };   // sheets that restyle the card drop their class too

  // ---- join from a link (pasted, or a tribecode:// deep link) without leaving the app ----
  function parseInvite(raw) {
    const v = String(raw || '').trim();
    let m = v.match(/^(https?:\/\/[^/\s]+)\/join\/([A-Za-z0-9]{3,16})\/?$/);
    if (m) return { server: m[1], code: m[2] };
    try {
      const u = new URL(v);
      if (/\/go\.html$/.test(u.pathname) && u.hash) {   // GitHub Pages friend link: go.html#s=<host>&c=<code>
        const h = new URLSearchParams(u.hash.slice(1)), server = (h.get('s') || '').replace(/\/+$/, ''), code = h.get('c') || '';
        if (/^https?:\/\/[^/\s]+$/.test(server) && /^[A-Za-z0-9]{3,16}$/.test(code)) return { server, code };
      }
      if (u.protocol === 'tribecode:') {
        const code = u.searchParams.get('code') || u.pathname.replace(/^\/+/, '').split('/').pop();
        const server = u.searchParams.get('server');
        if (server && /^https?:\/\//.test(server) && /^[A-Za-z0-9]{3,16}$/.test(code)) return { server: server.replace(/\/$/, ''), code };
      }
    } catch {}
    return null;
  }
  async function joinLink(raw) {
    const inv = parseInvite(raw);
    if (!inv) return toast('Paste the full invite link, e.g. http://host:4747/join/abc12');
    if (location.protocol.startsWith('http') && !/(^|\.)tauri\.localhost$/i.test(location.hostname) && inv.server !== location.origin) { location.href = `${inv.server}/join/${inv.code}`; return; }
    const body = $('#invite-body'); $('#invite-modal').classList.remove('hidden');
    body.innerHTML = '<h2>Checking the link…</h2>';
    let info;
    try { const r = await fetch(`${inv.server}/api/invites/${inv.code}`); info = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(info.error || ''), { status: r.status }); }
    catch (e) {   // p13: say which it is (expired, turned off, or the tribe's computer is off), in the same words as the join page
      const off = !e.status || e.status >= 500;
      body.innerHTML = `<h2>${esc(off ? "This tribe's computer is off right now" : e.status === 410 ? 'This link has expired' : e.status === 429 ? 'Too many tries' : "This link doesn't work")}</h2><p class="lead">${esc(off ? "Try again when it's back. If your friend is somewhere else, they may need to turn on the internet link." : e.status === 429 ? 'Wait a minute, then try again.' : 'Ask your friend for a new one.')}</p><div class="modal-foot"><button class="btn" data-close>Close</button></div>`; body.querySelector('[data-close]').onclick = closeInvite; return; }
    const st = S.get(), current = C.state().tribe;
    body.innerHTML = `<h2>Join ${esc(info.tribe)}</h2><p class="lead">${esc(info.invitedBy)} invited you${info.role === 'spectator' ? ' to watch' : ''}. No account needed.</p>
      ${current && current.name !== info.tribe ? `<p class="faint" style="font-size:12.5px;margin-bottom:12px">You'll switch from ${esc(current.name)}. You can rejoin it later with its link.</p>` : ''}
      <div class="field"><label for="jn-name">Your name</label><input class="input" id="jn-name" maxlength="32" value="${esc(st.name || '')}"></div>
      <div class="modal-foot"><button class="btn" data-close>Cancel</button><button class="btn primary" id="jn-go">Join the tribe</button></div>`;
    body.querySelector('[data-close]').onclick = closeInvite;
    $('#jn-name').focus();
    $('#jn-go').onclick = async () => {
      const name = $('#jn-name').value.trim(); if (!name) return $('#jn-name').focus();
      $('#jn-go').disabled = true;
      try {
        const r = await fetch(`${inv.server}/api/join`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: inv.code, name, color: st.color }) });
        const d = await r.json(); if (!r.ok) throw new Error(d.error);
        S.set({ name, server: { url: inv.server, token: d.token }, hosting: false });
        try { localStorage.setItem('tribecode.afterJoin', '1'); localStorage.setItem('tribecode.tribehow.joined', JSON.stringify({ at: Date.now() })); if (d.invitedBy) localStorage.setItem('tribecode.invitedBy', d.invitedBy); if (d.project) localStorage.setItem('tribecode.project:' + inv.server, d.project); } catch {}   // p13: land on the dashboard with the welcome that names who invited you
        closeInvite(); C.connect(); refresh();
      } catch (e) { toast(e.message); $('#jn-go').disabled = false; }
    };
  }

  // ---- fresh open: no tribe yet. The Dashboard stands in until "Start your first project" ----
  function announceFresh() {
    // (Re)draw Home: it can now offer Start your first project. The answer can arrive late (a slow network): someone who
    // has already moved to another page of their dashboard (Work, Files, Agent fleet…) stays there.
    let w = null; try { w = window.TribeRouter && window.TribeRouter.where(); } catch {}
    const elsewhere = w && (w.place === 'workshop' || (w.place === 'global' && w.section && w.section !== 'home'));
    if (window.TribeHub && !elsewhere) { try { window.TribeHub.open('home'); } catch {} }
    window.dispatchEvent(new CustomEvent('tribe-fresh'));
  }
  // The one way to make your first tribe: the desktop app starts its server; a local server page claims it (host).
  async function startFirst() {
    if (window.TribeHost.isDesktop && window.__TAURI__) return hostHere();
    const st = S.get();
    const r = await C.ensureMember({ name: st.name, color: st.color });
    if (r) window.__tribeFresh = false;   // ensureMember connects on success
    else if (window.__authError) toast(window.__authError, 'err');
    return r;
  }

  // ---- desktop: host the tribe server on this computer (bundled sidecar) ----
  // opts.silent (feat/setup-local, setuplocal.js "This computer"): no toast, no invite and no Home error card; the caller
  // shows the result. Returns { ok: true, url, role } or { ok: false, error }.
  async function hostHere(opts) {
    const quiet = !!(opts && (opts.quiet === true || opts.silent)), silent = !!(opts && opts.silent);
    const before = S.get().server;
    const st = S.get(), inv = window.__TAURI__ && window.__TAURI__.core;
    if (!inv) return;
    const btn = $('#host-here'); if (btn) { btn.disabled = true; btn.textContent = 'Starting…'; }
    const reset = () => { if (btn) { btn.disabled = false; btn.textContent = 'Host a tribe on this computer'; } };
    const say = t => { try { if (opts && opts.step) opts.step(t); } catch {} };
    // Each check gives up after 1.5 s, so this never hangs on "Starting…".
    const healthy = async url => { const c = new AbortController(); const t = setTimeout(() => c.abort(), 1500);
      try { const r = await fetch(url + '/api/health', { signal: c.signal, cache: 'no-store' }); return r.ok; } catch { return false; } finally { clearTimeout(t); } };
    const logNow = async () => (await inv.invoke('host_log').catch(() => []) || []).filter(Boolean);
    // feat/easy-start: wait for the server to answer. It ends early when the server stopped (its last lines say why) or
    // when nothing of ours is running and nothing answers (another program holds that spot). A first start can be slow
    // while the computer checks the new program, so the wait is long and says so.
    const waitUp = async (url, ms) => {
      const t0 = Date.now(); let told = false;
      for (;;) {
        if (await healthy(url)) return { ok: true };
        const log = await logNow();
        if (log.some(l => l.startsWith('[server stopped'))) return { ok: false, stopped: true, log };
        const el = Date.now() - t0;
        if (el > 2500 && !log.length) { const run = await inv.invoke('host_status').catch(() => undefined); if (run === null) return { ok: false, nobody: true, log }; }
        if (el > ms) return { ok: false, slow: true, log };
        if (el > 6000 && !told) { told = true; say('Still starting. The first time can take a minute while your computer checks the app…'); }
        await new Promise(r => setTimeout(r, 400));
      }
    };
    try {
      // No folder chosen yet: TribeCode's usual one (an empty value used to stop the server at once).
      let folder = st.folder || '';
      const usual = async () => { try { const h = await window.TribeHost.homeDir(); return h ? h.replace(/[\\/]$/, '') + (h.includes('\\') ? '\\TribeCode' : '/TribeCode') : ''; } catch { return ''; } };
      if (!folder) { folder = await usual(); if (folder) S.set({ folder }); }
      const tribeName = st.name && st.name !== 'Me' ? `${st.name.split(' ')[0]}'s Tribe` : 'My Tribe';
      // Its usual spot first, then spare ones: another program (or a copy that hangs) on the first is no reason to fail.
      const PORTS = (opts && opts.ports) || [4747, 4748, 4749, 4757];
      let url = '', ok = false, last = null, folderRetried = false;
      for (let i = 0; i < PORTS.length && !ok; i++) {
        if (i) { say('That spot on this computer is taken. Trying another one…'); await inv.invoke('host_stop').catch(() => {}); }
        try { url = await inv.invoke('host_start', { port: PORTS[i], dir: folder, name: tribeName }); }
        catch (e) { last = { launch: true, log: [String((e && e.message) || e)] }; break; }   // the helper program itself would not launch: another spot does not help
        last = await waitUp(url, i ? 25000 : 60000);
        if ((ok = last.ok)) break;
        const text = (last.log || []).join('\n');
        if (last.stopped && /tribe folder|EPERM|EACCES|EROFS|ENOTDIR/i.test(text) && !folderRetried) {   // its folder can't be used: the usual one, once
          folderRetried = true; const u = await usual();
          if (u && u !== folder) { folder = u; say('That folder can’t be used. Using TribeCode’s usual folder…'); i--; continue; }
        }
        if (last.stopped && !/already in use|EADDRINUSE/i.test(text)) break;   // it stopped for a reason another spot won't fix
        if (last.slow) break;   // ours is running but not answering yet: Try again keeps waiting for the same one
      }
      // Sense a stale server: an older copy of TribeCode left running on this port serves old code and blocks
      // updates. If its version differs from this app's, stop it and start ours.
      if (ok && !(opts && opts.noStaleCheck)) {
        const mine = await (window.__TAURI__.app ? window.__TAURI__.app.getVersion().catch(() => '') : '');
        const hh = await fetch(url + '/api/health', { cache: 'no-store' }).then(r => r.json()).catch(() => ({})), theirs = hh.version || '';
        const myBuild = ((document.querySelector('meta[name="tribe-build"]') || {}).content) || '';   // fix/p15-updates: same version, other build is stale too
        if ((mine && theirs && mine !== theirs) || (myBuild && hh.build && myBuild !== hh.build)) {
          toast(`An older TribeCode server (v${theirs}) was still running. Restarting it as v${mine}…`);
          // fix/p15-updates: ask it to stop cleanly first (server/admin.js, works for `npm start` too), then the old sidecar by name
          await inv.invoke('host_shutdown', { port: Number(new URL(url).port) || 4747 }).catch(() => {});
          for (const until = Date.now() + 3000; Date.now() < until;) { if (!(await healthy(url))) break; await new Promise(r => setTimeout(r, 300)); }
          if (await healthy(url)) await inv.invoke('host_kill_stale').catch(() => {});
          for (const until = Date.now() + 8000; Date.now() < until;) { if (!(await healthy(url))) break; await new Promise(r => setTimeout(r, 300)); }
          if (await healthy(url)) throw new Error(`Another TribeCode (v${theirs}) is already running on this computer and isn't this app's server. Close it (for example a terminal running npm start), then reopen TribeCode.`);
          return hostHere({ ...(opts || {}), noStaleCheck: true });
        }
      }
      if (!ok) {
        const log = ((last && last.log) || []).slice(-8).join('\n');
        const head = last && last.launch ? 'The tribe server could not be launched.' : last && last.slow ? 'The tribe server took too long to start.' : last && last.nobody ? 'The tribe server did not start: no free spot answered.' : 'The tribe server did not start.';
        throw new Error(head + (log ? '\n\n' + log : last && (last.slow || last.nobody) ? '' : ' It printed nothing. Your antivirus may have blocked tribecode-server.exe.'));
      }
      // The OS user name is only known once the server runs: replace the placeholder name with it.
      if (!st.name || st.name === 'Me') {
        const u = await fetch(url + '/api/health', { cache: 'no-store' }).then(r => r.json()).then(h => h.user || '').catch(() => '');
        const nice = u.replace(/[._-]+/g, ' ').trim().replace(/\b\w/g, c => c.toUpperCase());
        if (nice) { S.set({ name: nice }); st.name = nice; }
      }
      const keep = st.server && st.server.url === url ? st.server.token : '';
      window.__hostError = null; dispatchEvent(new CustomEvent('tribe-host-error'));
      S.set({ server: { url, token: keep }, hosting: true, hostOff: false });
      const role = await C.ensureMember({ name: st.name, color: st.color, reclaim: true });
      C.connect(); refresh();
      if (!role && !keep) { const m = `TribeCode started on this computer, but this window could not sign in to it.\n${window.__authError || ''}`.trim(); if (silent) { S.set({ server: before, hosting: false }); return { ok: false, error: m }; } showHostError(m); return { ok: false, error: m }; }
      S.set({ tribeHere: true });   // a tribe exists on this computer: the next launch may start it (when Host is on)
      if (silent) return { ok: true, url, role: role || 'member' };
      if (role === 'reclaimed') toast('Welcome back. Your tribe runs on this computer again.');
      else if (!quiet) { closeInvite(); toast(role === 'host' ? "Your tribe is online. Now invite your friends." : 'Online again on this computer.'); setTimeout(openInvite, 600); }
      return { ok: true, url, role };
    } catch (e) {
      reset();
      if (silent) { if (S.get().server !== before && !S.get().tribeHere) S.set({ server: before, hosting: false }); return { ok: false, error: String(e && e.message || e) }; }
      if (!quiet || !(e && e.message)) toast(hostProblem(e && e.message || e).what + ' ' + hostProblem(e && e.message || e).tryThis); else showHostError(e.message);
      return { ok: false, error: String(e && e.message || e) };
    }
  }
  // feat/easy-start: why the tribe did not start on this computer, in plain words, with the one thing to try. The raw
  // text (the server's last lines) stays available under Details. { kind, what, tryThis, details }
  function hostProblem(raw) {
    const t = String(raw || ''), P = (kind, what, tryThis) => ({ kind, what, tryThis, details: t });
    if (/isn't this app's server|Another TribeCode/i.test(t)) return P('other', 'Another copy of TribeCode is already running on this computer.', 'Close the other TribeCode window, then press Try again.');
    if (/could not sign in/i.test(t)) return P('signin', 'TribeCode started on this computer, but this window could not sign in to it.', 'Close TribeCode completely, open it again, then press Try again.');
    if (/could not be launched|could not start the tribe server|os error (2|5|193|225|1260)\b|Access is denied|virus|printed nothing/i.test(t)) return P('blocked', 'Your computer blocked TribeCode’s background service.', 'This is usually antivirus. Allow TribeCode in it (the file is called tribecode-server), then press Try again. If that doesn’t help, install TribeCode again.');
    if (/already in use|EADDRINUSE|no free (port|spot)/i.test(t)) return P('busy', 'Other programs on this computer are using the spots TribeCode needs.', 'Restart your computer, then press Try again.');
    if (/tribe folder|EPERM|EACCES|EROFS|ENOSPC|ENOTDIR/i.test(t)) return P('folder', 'TribeCode could not save into its folder on this computer.', /ENOSPC/.test(t) ? 'The disk is full. Free some space, then press Try again.' : 'Pick another folder in Settings › Storage, then press Try again.');
    if (/took too long/i.test(t)) return P('slow', 'TribeCode is taking longer than usual to start on this computer.', 'The first start can be slow while your computer checks the app. Press Try again; it keeps waiting where it left off.');
    if (/did not load/i.test(t)) return P('load', 'The app did not finish loading.', 'Close TribeCode and open it again.');
    return P('crash', 'TribeCode couldn’t start its background service on this computer.', 'Press Try again. If it keeps happening, copy the details below and send them to us.');
  }
  // Stop this computer's tribe server (and any older copy left on the port).
  async function stopHost() {
    const inv = window.__TAURI__ && window.__TAURI__.core; if (!inv) return;
    try { await inv.invoke('host_stop'); } catch {}
    try { await inv.invoke('host_kill_stale'); } catch {}
  }
  async function setHosting(on) {
    if (on) { S.set({ hostOff: false }); return hostHere(); }
    S.set({ hostOff: true, server: { url: (S.get().server || {}).url || '', token: (S.get().server || {}).token || '' } });
    await stopHost(); refresh(); toast('Your tribe is offline now. It stays in its folder; switch it back on to bring it back.');
  }
  function showHostError(msg) {
    toast(hostProblem(msg).what + ' Home says what to try.');
    window.__hostError = msg;
    dispatchEvent(new CustomEvent('tribe-host-error'));   // Home shows it with Try again, instead of a quiet "not in a tribe yet"
  }

  // Frameless desktop window: our own quiet buttons; the top bar drags (data-tauri-drag-region).
  if (window.__TAURI__ && window.__TAURI__.window) {
    document.body.classList.add('tauri');
    const w = window.__TAURI__.window.getCurrentWindow();
    document.querySelectorAll('#win-ctl [data-w]').forEach(b => b.addEventListener('click', () => {
      const a = b.dataset.w;
      if (a === 'close') return (async () => { try { if (window.TribeUpdater && window.TribeUpdater.beforeClose) await window.TribeUpdater.beforeClose(); } catch {} w.close().catch(() => {}); })();
      (a === 'min' ? w.minimize() : w.toggleMaximize()).catch(() => {});
    }));
  }

  else document.querySelectorAll('#win-ctl [data-w]').forEach(b => b.addEventListener('click', () => {
    const a = b.dataset.w, fs = document.fullscreenElement;
    if (a === 'close') window.close();
    else if (a === 'max') (fs ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
    else if (fs) document.exitFullscreen().catch(() => {});
  }));

  // ---- desktop app: switch between the installed UI and the Working version (dev, live on :4848) ----
  // No exe rebuild to try new UI: the frameless desktop window simply shows the Working server's page.
  const WORKING = 'http://localhost:4848/';
  const INSTALLED = /Windows/.test(navigator.userAgent) ? 'http://tauri.localhost/' : 'tauri://localhost/';
  const onWorking = () => location.origin === 'http://localhost:4848' || location.origin === 'http://127.0.0.1:4848';
  async function workingUp() { try { const c = new AbortController(); setTimeout(() => c.abort(), 1500); return (await fetch(WORKING + 'api/health', { signal: c.signal, cache: 'no-store' })).ok; } catch { return false; } }
  async function useUi(which, { quiet = false } = {}) {
    if (!window.TribeHost.isDesktop) return;
    if (which === 'working') {
      if (!(await workingUp())) { if (!quiet) toast('The Working version isn\'t running. Double-click "Try New Work" in your TribeCode folder first.'); return; }
      try { localStorage.setItem('tribecode.ui', 'working'); } catch {}
      location.href = WORKING + '?skipIntro=1';
    } else {
      location.href = INSTALLED + '?ui=installed';
    }
  }
  window.TribeUi = { useUi, onWorking, desktop: () => !!window.TribeHost.isDesktop };
  if (window.TribeHost.isDesktop && !onWorking()) {
    if (params.get('ui') === 'installed') { try { localStorage.removeItem('tribecode.ui'); } catch {} }
    else { let pref = null; try { pref = localStorage.getItem('tribecode.ui'); } catch {} if (pref === 'working') useUi('working', { quiet: true }); }
  }
  if (onWorking()) document.body.classList.add('ui-working');
  // The window buttons also show in an app window without the desktop API: the Working version (Try New Work opens it
  // in an Edge app window when the desktop app can't show it) and an installed web app window.
  // Our window buttons only where nothing else draws them: the desktop app (frameless) and an installed app window whose
  // title bar is ours (window-controls-overlay). A browser or Edge --app window has its own buttons, so ours stay hidden.
  if (!document.body.classList.contains('tauri') && matchMedia('(display-mode: window-controls-overlay)').matches && !matchMedia('(max-width: 820px)').matches) document.body.classList.add('app-window');

  // tribecode:// links: on launch and while running (single-instance forwards them here)
  const deepLink = u => {
    const m = /^tribecode:\/\/(working|dev|installed|stable)\b/i.exec(String(u || ''));
    if (m) return useUi(/working|dev/i.test(m[1]) ? 'working' : 'installed');
    if (/^tribecode:\/\/invite\b/i.test(String(u || ''))) return instantWhenReady();
    if (/^tribecode:\/\/auth\b/i.test(String(u || ''))) return window.TribeAuth2 ? window.TribeAuth2.deepLink(u) : null;   // feat/auth2: the desktop sign-in handoff (a one-time code, PKCE)
    joinLink(u);
  };
  // tribecode://invite (Invite-A-Friend.bat) or ?invite=1: a fresh project and its link, copied, as soon as hosting is up.
  async function instantWhenReady() {
    for (let i = 0; i < 120 && !(C.connected() && window.TribeFlow); i++) await new Promise(r => setTimeout(r, 250));
    if (!C.connected()) { if (window.TribeHost && window.TribeHost.isDesktop) await hostHere().catch(() => {}); for (let i = 0; i < 60 && !C.connected(); i++) await new Promise(r => setTimeout(r, 250)); }
    if (C.connected() && window.TribeFlow) window.TribeFlow.instant(); else toast('Start or join a tribe first');
  }
  if (params.get('invite') === '1') setTimeout(instantWhenReady, 0);
  (async () => {
    const dl = window.__TAURI__ && window.__TAURI__.deepLink;
    if (!dl) return;
    try { const urls = await dl.getCurrent(); if (urls && urls[0]) deepLink(urls[0]); } catch {}
    try { await dl.onOpenUrl(urls => urls && urls[0] && deepLink(urls[0])); } catch {}
  })();
  $('#invite-modal').addEventListener('click', e => { if (e.target.id === 'invite-modal') closeInvite(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeInvite(); });
  // Settings lives at the bottom of the nest (shell.js), the profile at the top right (profilemenu.js).
  $('#rail-logo').addEventListener('click', () => (window.TribeHub ? window.TribeHub.open('home') : show('hub')));   // the Global Hub (app/ui/hub.js)
  $('#tour-invite').addEventListener('click', () => { document.body.classList.remove('drawer-open'); openInvite(); });
  $('#tour-search').addEventListener('click', () => window.TribePalette.open());
  if ($('#folder-item')) $('#folder-item').addEventListener('click', () => window.TribeOnboarding.open({ fromSettings: true }).then(() => window.TribeOnboarding.goTo(3)));
  document.addEventListener('keydown', e => {
    if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'l') {
      const st = S.get(), next = document.body.classList.contains('dark') ? (st.themeLight || 'light') : (st.themePicked && st.themeDark ? st.themeDark : (st.themeDark && st.themeDark !== 'dark' ? st.themeDark : 'campfire'));   // flips between your light and dark theme
      S.set(window.TribeThemes ? { ...window.TribeThemes.pick(next), themeSystem: false } : { theme: next }); refresh(); e.preventDefault();
    }
  });

  // hooks for the updater's save + hand-off flow
  window.TribeApp = {
    applyTheme, refresh, toast,
    session: () => {
      const me = C.state().me;
      const live = (C.state().members || []).filter(m => m.online && m.role !== 'agent' && (!me || m.id !== me.id)).map(m => ({ id: m.id, name: m.name }));
      return { openDocs: Math.max(1, drops.length), unsaved: drops.filter(d => !d.saved).length + (window.TribeDocs && window.TribeDocs.isDirty() ? 1 : 0) + (demo.peers.length ? 2 : 0),
        peers: live.length ? live : demo.peers, agentRuns: demo.agentRuns,
        claims: C.connected() ? (C.state().claims || []).filter(c => me && c.by === me.id).map(c => ({ id: c.id, path: c.path })) : demo.claims };
    },
    async afterSetup() { const st = S.get(); await C.ensureMember({ name: st.name, color: st.color }); },
    async saveAll() {
      if (window.TribeDocs && window.TribeDocs.isDirty()) await window.TribeDocs.saveNow();
      drops.forEach(d => { d.saved = true; });
      try { localStorage.setItem('tribecode.drafts', JSON.stringify(drops)); } catch {}
      renderDrops();
      await new Promise(r => setTimeout(r, 500));
    },
    async handOff(id, to) {
      if (C.connected() && String(id).startsWith('c-') && to !== 'pause') { try { await C.api('/claims/' + id, { method: 'PATCH', body: { to } }); } catch (e) { toast(e.message); } return; }
      await new Promise(r => setTimeout(r, 300));
    },
    async announce(msg) { C.announce(msg); },
  };

  // iPhone/iPad Safari: offer "Add to Home Screen" so it opens like an app
  function iosHint() {
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (!ios || navigator.standalone || localStorage.getItem('tribecode.iosHint') || !S.get().onboarded) return;
    const d = document.createElement('div'); d.className = 'ios-hint';
    d.innerHTML = `<img src="assets/apple-touch-icon.png" alt=""><div><b>Get the TribeCode app</b><br>Tap <b>Share</b> <span aria-hidden="true">⬆︎</span> then <b>Add to Home Screen</b>.</div><button aria-label="Dismiss">✕</button>`;
    d.querySelector('button').onclick = () => { d.remove(); try { localStorage.setItem('tribecode.iosHint', '1'); } catch {} };
    document.body.appendChild(d);
  }
  // The offline cache (sw.js) is for phones and browsers only. Inside the desktop app its network requests can't
  // reach the app's bundled files, so it served old cached pages after every update (old layout + new scripts).
  // In the app: never register it, remove any old one and its caches, and reload once so the real files load.
  if (window.__TAURI__ && 'serviceWorker' in navigator) {
    (async () => {
      try {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map(r => r.unregister()));
        if (window.caches) await Promise.all((await caches.keys()).map(k => caches.delete(k)));
        let done = false; try { done = sessionStorage.getItem('tribecode.swCleared') === '1'; } catch {}
        if ((regs.length || navigator.serviceWorker.controller) && !done) { try { sessionStorage.setItem('tribecode.swCleared', '1'); } catch {} location.reload(); }
      } catch {}
    })();
  } else if ('serviceWorker' in navigator && window.isSecureContext && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});

  // boot
  if (params.has('reset')) {
    S.reset();
    params.delete('reset');
    history.replaceState(null, '', location.pathname + (params.toString() ? '?' + params : '') + location.hash);
  }
  refresh();
  // Zero-step setup (settings.js): name, folder and color fill themselves in; the desktop app hosts on its own.
  (async () => {
    await window.TribeSettings.autoSetup(); refresh();
    // qa-pass: connect only once every module below has loaded, or the first "hello" can land before flow.js, gists.js…
    // have subscribed (the friend's "You're in" card and gist cards then never showed after a reload).
    if (document.readyState === 'loading') await new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true }));
    // Every launch starts at your Home (the hub), apart from any tribe. Deep links (#/…) and automated tests keep their own start.
    let joinedNow = false; try { joinedNow = localStorage.getItem('tribecode.afterJoin') === '1'; } catch {}   // a friend who just joined lands in the project, not the hub
    if ((params.has('home') || !navigator.webdriver) && !joinedNow && !location.hash && !window.__tribeRestoredView && window.TribeHub) setTimeout(() => window.TribeHub.open('home'), 0);
    const st = S.get(), remote = st.server && st.server.url && !/\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(st.server.url);
    // The desktop app showing a page served by a TribeCode server (the Working version) talks to that server; it doesn't host its own.
    const served = /^https?:$/.test(location.protocol) && !/(^|\.)tauri\.localhost$/.test(location.hostname);
    // The desktop server runs only when you've made a tribe here (hosting) and the Host switch is on. A fresh install,
    // or Host switched off, starts no server; Create your first project starts it.
    // Fresh open (no tribe yet): nothing is created and no demo starts. The Dashboard shows, Make it yours and Flint's
    // tour follow (personalize.js, flinttour.js), and "Start your first project" makes the tribe (startFirst below).
    // Automated tests keep the old auto-claim unless ?freshopen=1.
    const freshOpen = !navigator.webdriver || params.has('freshopen');
    // feat/setup-local, the decided rule: start the server only if a tribe exists here (hosting with a tribe made on this
    // computer) and Host is on. A fresh profile, or a leftover sign-in to a local server that never became a tribe here,
    // starts nothing and shows no "didn't start" card: setup happens on this device first (setuplocal.js).
    const tribeHere = !!(st.hosting && (st.tribeHere || (st.server && st.server.token)));
    if (window.TribeHost.isDesktop && !served && !remote && tribeHere && !st.hostOff) hostHere({ quiet: true });
    else if (window.TribeHost.isDesktop && !served && !remote) {
      stopHost();
      if (!tribeHere && C.hasToken()) S.set({ staleServer: st.server, server: { url: '', token: '' }, hosting: false });   // kept aside, never deleted
      if (!tribeHere) { window.__tribeFresh = true; window.__hostError = null; announceFresh(); }
    }
    else {
      const r = await C.ensureMember({ name: st.name, color: st.color, defer: freshOpen && !C.hasToken() });
      if (r === 'fresh') announceFresh();
      else if (r !== 'host') C.connect();
    }
  })();
  window.TribeUpdater.init();
  let autoHub = false;   // the hub was shown only because there was no tribe yet
  // Start screen: the view you were on in this tab, else the project home, else (no tribe yet) the Global Hub.
  { let v = null; try { v = sessionStorage.getItem('tribecode.view'); } catch {}
    if (/^#\/hub/.test(location.hash) && window.TribeHub) window.TribeHub.open((location.hash.split('/')[2]) || 'home');
    else { autoHub = !(v && VIEWS[v]) && !C.hasToken(); show(v && VIEWS[v] ? v : C.hasToken() ? 'home' : 'hub'); } }
  // Nothing to connect to (no tribe yet): the project home has nothing to show, the hub does.
  C.on('status', s => { if (s.status === 'offline' && !C.hasToken() && ['home', 'chat'].includes(current)) { autoHub = true; show('hub'); } });
  // audit 2026-11-13: this device's key was ended (Sign out other devices, or removed from the tribe). One calm line
  // instead of "Reconnecting…" for ever; logging in again or opening the invite link brings you back.
  // feat/invite-one: the notice stays until it is answered and has the way back in it. Log in again opens sign-in and,
  // once this device is in again (also after a reload), returns to the project and place the person was in.
  const RETURN = 'tribecode.return';
  function signedOutNote() {
    if ($('#so-note')) return;
    const n = document.createElement('div'); n.id = 'so-note'; n.className = 'so-note'; n.setAttribute('role', 'alert');
    n.innerHTML = '<span><b>This device was signed out of the tribe.</b><small>Log in again, or open your invite link, to come back where you were.</small></span><button type="button" class="btn primary sm" id="so-login">Log in again</button><button type="button" class="btn ghost sm" id="so-x" aria-label="Dismiss">Not now</button>';
    document.body.appendChild(n);
    n.querySelector('#so-x').onclick = () => n.remove();
    n.querySelector('#so-login').onclick = () => {
      const w = (window.TribeRouter && window.TribeRouter.where()) || {};
      try { sessionStorage.setItem(RETURN, JSON.stringify({ at: Date.now(), project: w.project || (C.project && C.project()) || null, key: w.key || current, hash: location.hash || '' })); } catch {}
      if (window.TribeAccounts && window.TribeAccounts.login) window.TribeAccounts.login(); else joinOrHost();
    };
  }
  async function returnAfterLogin() {
    let r = null; try { r = JSON.parse(sessionStorage.getItem(RETURN) || 'null'); sessionStorage.removeItem(RETURN); } catch {}
    const n = $('#so-note'); if (n) n.remove();
    if (!r || Date.now() - (r.at || 0) > 30 * 60_000) return;
    if (window.TribeAccounts && window.TribeAccounts.close) window.TribeAccounts.close();
    try {
      const PJ = window.TribeProjects;
      if (r.project && PJ && PJ.switchTo && PJ.current && PJ.current() !== r.project && (PJ.list() || []).some(p => p.id === r.project)) await PJ.switchTo(r.project);
      if (r.key && window.TribeRouter) window.TribeRouter.go(r.key);
      if (r.hash && /^#\/settings/.test(r.hash)) location.hash = r.hash;
      toast('Welcome back. You\'re where you left off.', 'ok');
    } catch {}
  }
  addEventListener('tribe-signed-out', signedOutNote);
  C.on('hello', () => setTimeout(returnAfterLogin, 150));
  // The hub was only standing in for "no tribe yet": once connected (hosting or joined), open the project as usual.
  // feat/newcomer-start: unless the only project is the server's own blank first one (newcomer.js); then Home with the sentence stays
  C.on('hello', () => { if (autoHub && current === 'hub') { const N = window.TribeNewcomer; if (N && N.live()) N.whenKnown(b => { if (!b && current === 'hub') show('home'); }); else show('home'); } autoHub = false; });
  setTimeout(iosHint, 1500);
  Object.assign(window.TribeApp, { sendQueued, pendingBubble, show, hostHere, hostProblem, startFirst, fresh: () => !!window.__tribeFresh && !C.hasToken(), setHosting, stopHost, view: () => current, reloadChat: loadChat, openInvite, joinOrHost, joinLink, parseInvite, joinWelcome, connectClaude, refreshRoom: () => renderRoom(C.state().members) });
})();

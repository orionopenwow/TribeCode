// Beta kit (feat/betakit, server/betakit.js, docs/BETA-KIT.md): what a small first beta needs to run safely and learn.
//   Remove from tribe   the profile card's "…" menu, a person's panel in People and Members: one confirm sheet naming
//                       them. "Also remove their messages" is off; turning it on asks for their name, typed.
//   Turn off a link     the invite sheet and Settings › Tribe & admin › Invites list the active links (who made it, uses,
//                       when it ends), each with "Turn off this link". The tribe link gets a new one at once.
//   Send feedback       the ? menu and Ctrl K: a text box, an optional picture of this screen (drawn from the app's own
//                       page, no outside library; a picture from the clipboard or a file works too), "Include a short
//                       log" (version, device, which screen, recent errors; never keys, tokens or messages) and Send.
//                       It waits in the outbox while the tribe is away.
//   Note for new people the last lines of the one-time "How this tribe works" card; the owner edits it in Settings.
//   Start fresh         Settings › Storage & data › This device (and ?fresh=1): signs this device out of every tribe and
//                       clears what this device keeps. Nothing on any tribe's computer changes.
//   window.TribeBeta = { remove(m), profileItems(d), peopleActions(m), links(el), feedback(), capture(), shortLog(),
//                        startFresh(), note() }
(function () {
  'use strict';
  const C = window.TribeClient; if (!C) return;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ico = (n, s = 16) => (window.TribeIcons ? window.TribeIcons.svg(n, s) : '');
  const toast = t => (window.TribeApp && window.TribeApp.toast ? window.TribeApp.toast(t) : null);
  const T = t => (window.TribeI18n && window.TribeI18n.t ? window.TribeI18n.t(t, t) || t : t);
  const me = () => (C.state && C.state().me) || {};
  const tribeName = () => ((C.state && C.state().tribe) || {}).name || T('this tribe');
  const isLead = () => !!(window.TribeMembers && window.TribeMembers.isLead && window.TribeMembers.isLead());
  const norm = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const sheet = o => window.TribeUI.sheet(o);
  const day = iso => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }) : ''; };
  const sw = (id, on, title, sub) => `<button type="button" class="bk-sw" role="switch" id="${id}" aria-checked="${!!on}"><span class="bk-swt"><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span><span class="bk-knob" aria-hidden="true"></span></button>`;

  // ---------- remove someone ----------
  function remove(m) {
    if (!m || !m.id) return;
    const name = m.name || T('them'), ai = m.kind === 'ai' || m.agent || m.role === 'agent';
    const lines = ai ? [T('This AI helper stops working here right away.'), T('What it already did stays.')]
      : [T('They are signed out on every phone and computer, right now.'), T('Their AI helpers lose access too.'), T('Their messages and work stay, unless you choose below.'), T('An invite link can bring them back.')];
    const sh = sheet({ kind: 'decision', id: 'bk-remove', eyebrow: T('Remove from tribe'), title: `${T('Remove')} ${name} ${T('from')} ${tribeName()}?`,
      body: `<ul class="bk-lines">${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>
        ${ai ? '' : `${sw('bk-msgs', false, T('Also remove their messages'), T('Blanks every message they wrote. This can’t be undone.'))}
        <label class="bk-field" id="bk-type" hidden><span>${esc(T('Type their name to confirm'))}</span><input class="input" id="bk-type-in" autocomplete="off" spellcheck="false" placeholder="${esc(name)}" data-nosave></label>`}`,
      foot: `<button type="button" class="btn" data-bk="no">${esc(T('Cancel'))}</button><button type="button" class="btn bk-danger" id="bk-remove-go">${esc(T('Remove'))} ${esc(name)}</button>` });
    const el = sh.el, go = el.querySelector('#bk-remove-go'), msgs = el.querySelector('#bk-msgs'), inp = el.querySelector('#bk-type-in');
    const ready = () => { const on = msgs && msgs.getAttribute('aria-checked') === 'true'; go.disabled = !!on && norm(inp.value) !== norm(name); };
    if (msgs) msgs.onclick = () => { const on = msgs.getAttribute('aria-checked') !== 'true'; msgs.setAttribute('aria-checked', String(on)); el.querySelector('#bk-type').hidden = !on; if (on) inp.focus(); ready(); };
    if (inp) inp.oninput = ready;
    el.querySelector('[data-bk="no"]').onclick = sh.close;
    go.onclick = async () => {
      const withMsgs = !!msgs && msgs.getAttribute('aria-checked') === 'true';
      go.disabled = true;
      try {
        const r = await C.api('/beta/remove', { method: 'POST', body: { member: m.id, messages: withMsgs, confirm: inp ? inp.value : '' } });
        sh.close();
        toast(withMsgs ? `${name} ${T('is no longer in the tribe')}. ${r.messages} ${T(r.messages === 1 ? 'message removed' : 'messages removed')}.` : `${name} ${T('is no longer in the tribe')}`);
        if (window.TribeProfiles && window.TribeProfiles.close) window.TribeProfiles.close();
        if (window.TribePeople && window.TribePeople.close) try { window.TribePeople.close(); } catch {}
        if (window.TribeMembers && window.TribeMembers.refresh) window.TribeMembers.refresh();
        document.dispatchEvent(new CustomEvent('tribe-member-removed', { detail: { id: m.id } }));
      } catch (e) { toast(e.message); go.disabled = false; }
    };
    return sh;
  }
  const removable = m => !!m && isLead() && m.id !== me().id && m.role !== 'host' && m.id !== 'tribecode';
  // profiles.js "…" menu and people.js actions call these (one line each there)
  function profileItems(d) {
    const m = d && d.member; if (!m || d.you || !removable(m)) return '';
    return `<button role="menuitem" class="bk-danger-item" data-bkx="remove" data-id="${esc(m.id)}">${esc(T('Remove from tribe…'))}</button>`;
  }
  function peopleActions(m) {
    if (!m || m.you || !removable(m)) return '';
    return `<div class="pp-acts bk-pp"><button type="button" class="btn bk-danger-line" data-bkx="remove" data-id="${esc(m.id)}">${ico('delete', 15)}<span>${esc(T('Remove from tribe'))}</span></button></div>`;
  }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-bkx="remove"]'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const id = b.dataset.id, m = (C.state().members || []).find(x => x.id === id) || { id, name: id };
    const pm = document.getElementById('pf-menu2'); if (pm) pm.remove();
    remove(m);
  }, true);

  // ---------- active links ----------
  async function links(el) {
    if (!el) return;
    el.classList.add('bk-links');
    el.innerHTML = `<p class="bk-fine">${esc(T('Loading…'))}</p>`;
    let d; try { d = await C.api('/beta/links'); } catch (e) { el.innerHTML = `<p class="bk-fine">${esc(e.message)}</p>`; return; }
    if (!el.isConnected) return;
    const row = (k, code, title, sub, can) => `<li class="bk-link" data-link="${esc(k)}"><span class="bk-link-ic" aria-hidden="true">${ico('link', 16)}</span><span class="bk-link-t"><b>${esc(title)}</b><small>${esc(sub)}</small></span>${can ? `<button type="button" class="btn sm bk-off" data-bk-off="${esc(code)}">${esc(T('Turn off this link'))}</button>` : ''}</li>`;
    const uses = n => `${n} ${T(n === 1 ? 'use' : 'uses')}`;
    const rows = [];
    if (d.tribe) rows.push(row('tribe', 'tribe', T('Tribe link'), `${T('by')} ${d.tribe.byName} · ${uses(d.tribe.uses)} · ${T('never ends')}`, d.canTurnOffTribe));
    for (const i of d.links || []) rows.push(row(i.code, i.code, i.guest ? T('Guest pass') : i.projectName ? `${T('One-time link')} · ${i.projectName}` : T('One-time link'),
      `${T('by')} ${i.byName} · ${uses(i.uses)}${i.usesLeft === null ? '' : ` ${T('of')} ${i.maxUses}`} · ${i.expires ? `${T('ends')} ${day(i.expires)}` : T('never ends')}`, true));
    el.innerHTML = rows.length ? `<ul class="bk-link-list">${rows.join('')}</ul>` : `<p class="bk-fine">${esc(T('No active links.'))}</p>`;
    el.querySelectorAll('[data-bk-off]').forEach(b => b.onclick = async () => {
      const tribe = b.dataset.bkOff === 'tribe';
      b.disabled = true;
      try {
        await C.api('/beta/links/off', { method: 'POST', body: tribe ? { tribe: true } : { code: b.dataset.bkOff } });
        toast(tribe ? T('The old tribe link stopped working. A new one is ready.') : T('That link stopped working.'));
        if (tribe && window.TribeInvite && window.TribeInvite.isOpen && window.TribeInvite.isOpen()) { const st = window.TribeInvite.state(); window.TribeInvite.close(); window.TribeInvite.open({ who: st ? st.who : 'friend' }); return; }
        links(el);
      } catch (e) { toast(e.message); b.disabled = false; }
    });
  }
  // the invite sheet (inviteone.js) gets a fold under A friend, without changing its file
  function inviteFold() {
    const pane = document.querySelector('#io-pane[data-who="friend"]');
    if (!pane || pane.querySelector('#bk-io-links') || !pane.querySelector('#tl-box')) return;
    const r = me().role; if (r === 'spectator' || r === 'agent') return;
    const d = document.createElement('details'); d.className = 'io-manage bk-io'; d.id = 'bk-io-links';
    d.innerHTML = `<summary>${esc(T('Active links'))}</summary><div id="bk-io-body"></div>`;
    pane.appendChild(d);
    d.addEventListener('toggle', () => { if (d.open) links(d.querySelector('#bk-io-body')); });
  }

  // ---------- a short log: never keys, tokens, messages or other people ----------
  const errs = [];
  const push = s => { errs.push(`${new Date().toISOString().slice(11, 19)} ${String(s).slice(0, 220)}`); if (errs.length > 20) errs.shift(); };
  addEventListener('error', e => push(`${e.message || 'error'}${e.filename ? ` @ ${String(e.filename).split('/').pop()}:${e.lineno}` : ''}`));
  addEventListener('unhandledrejection', e => { const r = e.reason || {}; push(`unhandled: ${r.message || r}`); });
  { const orig = console.error; console.error = function (...a) { try { push(a.map(x => (x && x.message) || (typeof x === 'string' ? x : '')).filter(Boolean).join(' ')); } catch {} return orig.apply(this, a); }; }
  function scrub(t) {
    let s = String(t || '');
    try { const tok = C.token ? C.token() : (window.TribeStore && window.TribeStore.get().server || {}).token; if (tok && tok.length > 6) s = s.split(tok).join('[hidden]'); } catch {}
    return s.replace(/(Bearer\s+)[\w.\-~+/=]+/gi, '$1[hidden]')
      .replace(/((?:token|key|secret|password|pass|auth|cookie|code)["'\s:=]+)["']?[^\s"'&,;]{4,}/gi, '$1[hidden]')
      .replace(/\b(sk-ant-|gh[pousr]_|github_pat_|tca?_)[\w-]+/g, '$1[hidden]')
      .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]').replace(/[?#&](?:s|c|t|token|code|key)=[^\s&#]+/g, '[hidden]')
      .replace(/"[^"]{60,}"/g, '"[text]"').replace(/\b[A-Za-z0-9_-]{24,}\b/g, '[hidden]');
  }
  function device() {
    const ua = navigator.userAgent || '';
    const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Other';
    const br = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Other';
    const v = (ua.match(new RegExp((br === 'Edge' ? 'Edg' : br) + '\\/(\\d+)')) || [])[1] || '';
    return `${matchMedia('(max-width: 820px)').matches ? 'Phone' : 'Computer'} · ${os} · ${br}${v ? ' ' + v : ''}${window.__TAURI__ ? ' · desktop app' : ''}`;
  }
  const view = () => (String(location.hash || '#/home').split(/[/?]/).slice(0, 2).join('/') || '#/home').slice(0, 40);
  const version = () => (window.TribeUpdater && window.TribeUpdater.current && window.TribeUpdater.current()) || '';
  function shortLog() {
    const ob = C.outbox ? C.outbox().length : 0, st = (C.state && C.state().status) || '';
    return scrub([`TribeCode ${version() || '?'}`, `Device: ${device()}`, `Screen: ${innerWidth}x${innerHeight}`, `View: ${view()}`,
      `Tribe: ${C.connected && C.connected() ? 'connected' : st || 'not connected'}${ob ? ` · ${ob} waiting to send` : ''}`,
      `Recent errors (${errs.length}):`, ...(errs.length ? errs : ['none'])].join('\n'));
  }

  // ---------- a picture of this screen, from the app's own page ----------
  // The page is copied into an SVG <foreignObject> with the app's styles and drawn onto a canvas. Pictures from other
  // sites and custom fonts may be missing; when the browser refuses, a picture from the clipboard or a file works.
  async function capture() {
    const w = innerWidth, h = innerHeight;
    let css = '';
    for (const s of document.styleSheets) { try { for (const r of s.cssRules) css += r.cssText + '\n'; } catch {} }
    css = css.replace(/@font-face\s*{[^}]*}/g, '').replace(/:root/g, 'html');
    const clone = document.documentElement.cloneNode(true);
    clone.querySelectorAll('head, script, noscript, iframe, video, audio, object, embed, #bk-fb, .ui-scrim, .toast, #toast').forEach(n => n.remove());
    const fb = clone.querySelector('.ui-card#bk-fb'); if (fb) fb.remove();
    const live = [...document.querySelectorAll('canvas')], copies = [...clone.querySelectorAll('canvas')];
    live.forEach((c, i) => { const d = copies[i]; if (!d) return; try { const img = document.createElement('img'); img.src = c.toDataURL('image/png'); img.setAttribute('style', d.getAttribute('style') || ''); img.width = c.clientWidth; img.height = c.clientHeight; img.className = d.className; d.replaceWith(img); } catch { d.remove(); } });
    const ins = [...document.querySelectorAll('input, textarea')], cins = [...clone.querySelectorAll('input, textarea')];
    ins.forEach((x, i) => { const y = cins[i]; if (!y) return; if (/password/i.test(x.type)) y.setAttribute('value', ''); else if (x.tagName === 'TEXTAREA') y.textContent = x.value; else y.setAttribute('value', x.value); });
    clone.querySelectorAll('img').forEach(im => { const src = im.getAttribute('src') || ''; if (!/^data:/.test(src)) im.removeAttribute('src'); });
    const body = clone.querySelector('body'); if (body) body.setAttribute('style', `${body.getAttribute('style') || ''};width:${w}px;height:${h}px;overflow:hidden;margin:0`);
    clone.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
    const head = `<head><style>${css.replace(/<\/style/gi, '')}
*, *::before, *::after { animation: none !important; transition: none !important; }</style></head>`;
    const xhtml = new XMLSerializer().serializeToString(clone).replace(/^(<html[^>]*>)/, '$1' + head);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject x="0" y="0" width="100%" height="100%">${xhtml}</foreignObject></svg>`;
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('capture')); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });
    const scale = Math.min(1, 1000 / w), cv = document.createElement('canvas');
    cv.width = Math.round(w * scale); cv.height = Math.round(h * scale);
    const g = cv.getContext('2d'); g.fillStyle = getComputedStyle(document.body).backgroundColor || '#12151A'; g.fillRect(0, 0, cv.width, cv.height);
    g.drawImage(img, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/jpeg', 0.72);   // throws if the browser marked the canvas unsafe
  }
  const fileToData = f => new Promise((ok, no) => {
    const r = new FileReader(); r.onload = () => {
      const im = new Image(); im.onload = () => { const s = Math.min(1, 1000 / im.width), cv = document.createElement('canvas'); cv.width = Math.round(im.width * s); cv.height = Math.round(im.height * s); cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); ok(cv.toDataURL('image/jpeg', 0.75)); };
      im.onerror = no; im.src = r.result;
    }; r.onerror = no; r.readAsDataURL(f);
  });

  // ---------- Send feedback ----------
  let fbOpen = null;
  function feedback() {
    if (fbOpen) return fbOpen;
    const inTribe = C.hasToken && C.hasToken();
    let shot = '', shotTried = false;
    const sh = sheet({ id: 'bk-fb', eyebrow: T('Send feedback'), title: T('What should we know?'),
      body: `<textarea class="input bk-text" id="bk-fb-text" rows="4" maxlength="4000" placeholder="${esc(T('What happened, or what would make it better?'))}" aria-label="${esc(T('Your feedback'))}"></textarea>
        ${sw('bk-fb-shot', false, T('Add a picture of this screen'), T('Check it below before you send. You can paste or pick a picture instead.'))}
        <div class="bk-shot" id="bk-fb-pic" hidden></div>
        ${sw('bk-fb-log', true, T('Include a short log'), T('Version, device, which screen and recent errors. Never keys, tokens or messages.'))}
        <button type="button" class="linkish bk-see" id="bk-fb-see">${esc(T('See what the log says'))}</button><pre class="bk-pre" id="bk-fb-pre" hidden></pre>
        <p class="bk-fine">${esc(inTribe ? T('It goes to the owner of this tribe. Only they and the admins see it.') : T('Join a tribe to send feedback. Until then, Report a bug saves a file.'))}</p>`,
      foot: `<button type="button" class="btn" data-bk="no">${esc(T('Cancel'))}</button><button type="button" class="btn primary" id="bk-fb-go" disabled>${esc(T('Send'))}</button>`,
      onClose: () => { fbOpen = null; } });
    fbOpen = sh;
    const el = sh.el, q = s => el.querySelector(s), go = q('#bk-fb-go'), txt = q('#bk-fb-text'), pic = q('#bk-fb-pic'), ss = q('#bk-fb-shot'), lg = q('#bk-fb-log');
    const ready = () => { go.disabled = !inTribe || txt.value.trim().length < 2; };
    txt.oninput = ready;
    const showPic = () => {
      pic.hidden = !shot && !shotTried;
      pic.innerHTML = shot ? `<img alt="${esc(T('Picture of this screen'))}" src="${shot}"><button type="button" class="btn sm" id="bk-fb-nopic">${esc(T('Remove picture'))}</button>`
        : shotTried ? `<p class="bk-fine">${esc(T('This browser couldn’t draw the screen. Paste a picture here with Ctrl V, or pick one.'))}</p><button type="button" class="btn sm" id="bk-fb-pick">${esc(T('Pick a picture'))}</button>` : '';
      const n = q('#bk-fb-nopic'); if (n) n.onclick = () => { shot = ''; shotTried = false; ss.setAttribute('aria-checked', 'false'); showPic(); };
      const p = q('#bk-fb-pick'); if (p) p.onclick = pick;
    };
    const pick = () => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.onchange = async () => { if (i.files[0]) { try { shot = await fileToData(i.files[0]); ss.setAttribute('aria-checked', 'true'); } catch {} showPic(); } }; i.click(); };
    ss.onclick = async () => {
      const on = ss.getAttribute('aria-checked') !== 'true';
      ss.setAttribute('aria-checked', String(on));
      if (!on) { shot = ''; shotTried = false; return showPic(); }
      el.style.visibility = 'hidden'; sh.scrim.style.visibility = 'hidden';
      try { await new Promise(r => requestAnimationFrame(() => setTimeout(r, 30))); shot = await capture(); } catch { shot = ''; }
      el.style.visibility = ''; sh.scrim.style.visibility = '';
      shotTried = true; showPic();
    };
    el.addEventListener('paste', async e => { const f = [...((e.clipboardData && e.clipboardData.files) || [])].find(x => /^image\//.test(x.type)); if (!f) return; e.preventDefault(); try { shot = await fileToData(f); ss.setAttribute('aria-checked', 'true'); shotTried = true; showPic(); } catch {} });
    lg.onclick = () => lg.setAttribute('aria-checked', String(lg.getAttribute('aria-checked') !== 'true'));
    q('#bk-fb-see').onclick = () => { const pre = q('#bk-fb-pre'); pre.textContent = shortLog(); pre.hidden = !pre.hidden; };
    q('[data-bk="no"]').onclick = sh.close;
    go.onclick = () => {
      const text = txt.value.trim(); if (!text || !inTribe) return;
      const body = { text, view: view(), version: version(), cid: 'fb-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) };
      if (lg.getAttribute('aria-checked') === 'true') body.log = shortLog();
      if (shot && shot.length < 1_400_000) body.shot = shot;
      const online = C.connected && C.connected() && (C.state().status || 'online') === 'online';
      if (C.queue) C.queue('/beta/feedback', body, { kind: 'feedback', label: T('Feedback') });
      else C.api('/beta/feedback', { method: 'POST', body }).catch(e => toast(e.message));
      sh.close();
      toast(online ? T('Thanks. Your feedback went to the owner.') : T('Saved. Your feedback sends when your tribe is back.'));
    };
    setTimeout(() => txt.focus(), 40);
    return sh;
  }

  // ---------- the note for new people: the last lines of "How this tribe works" ----------
  async function note() { try { return await C.api('/beta'); } catch { return null; } }
  async function decorateCard(card) {
    if (!card || card.querySelector('.bk-tester') || card.dataset.bk) return;
    card.dataset.bk = '1';
    const d = await note(); if (!d || !d.note || !card.isConnected) return;
    const box = document.createElement('div'); box.className = 'bk-tester'; box.id = 'bk-tester';
    box.innerHTML = `<span class="eyebrow">${esc(T('What testers should know'))}</span><p>${esc(d.note)}</p>`;
    const acts = card.querySelector('.thw-acts'); if (acts) acts.before(box); else card.appendChild(box);
  }

  // ---------- Start fresh on this device ----------
  async function startFresh() {
    const sh = sheet({ kind: 'decision', id: 'bk-fresh', eyebrow: T('This device'), title: T('Start fresh on this device?'),
      body: `<ul class="bk-lines"><li>${esc(T('This device signs out of every tribe.'))}</li><li>${esc(T('Its copies, unsent messages, address book and first-time tips are cleared.'))}</li><li>${esc(T('Every tribe and everything in it stays on its own computer.'))}</li><li>${esc(T('You start again from the very first screen.'))}</li></ul>`,
      foot: `<button type="button" class="btn" data-bk="no">${esc(T('Cancel'))}</button><button type="button" class="btn bk-danger" id="bk-fresh-go">${esc(T('Start fresh'))}</button>` });
    sh.el.querySelector('[data-bk="no"]').onclick = sh.close;
    sh.el.querySelector('#bk-fresh-go').onclick = async e => {
      e.currentTarget.disabled = true;
      try { if (C.hasToken && C.hasToken()) await C.api('/session', { method: 'DELETE' }); } catch {}
      try { for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (/^tribecode/i.test(k)) localStorage.removeItem(k); } } catch {}
      try { sessionStorage.clear(); } catch {}
      try { if (indexedDB.databases) for (const d of await indexedDB.databases()) if (/^tribecode/i.test(d.name || '')) indexedDB.deleteDatabase(d.name); } catch {}
      try { const nop = function () {}; Storage.prototype.setItem = nop; } catch {}   // nothing writes back while the page leaves
      location.replace(location.pathname);
    };
    return sh;
  }

  // ---------- Settings ----------
  function settings() {
    const S = window.TribeSettings; if (!S || !S.addSection) return false;
    try {
      S.addSection('admin', { id: 'bk-invites', title: 'Invites', render(el) {
        el.innerHTML = `<div class="set-row"><div class="set-l"><b>${esc(T('Active links'))}</b><small>${esc(T('Who made each link, how often it was used and when it ends. Turning one off stops it at once.'))}</small></div></div><div id="bk-set-links"></div>`;
        links(el.querySelector('#bk-set-links'));
      } });
      S.addSection('admin', { id: 'bk-note', title: 'Note for new people', render(el) {
        el.innerHTML = `<p class="set-note">${esc(T('Loading…'))}</p>`;
        note().then(d => {
          if (!d) { el.innerHTML = `<span class="set-info">${esc(T('Join a tribe first.'))}</span>`; return; }
          el.innerHTML = `<div class="set-row bk-note-row"><div class="set-l"><b>${esc(T('Note for new people'))}</b><small>${esc(T('Shown once to each new person, at the end of How this tribe works. Under 60 words is best.'))}</small></div></div>
            <textarea class="input bk-note-in" id="bk-note-in" rows="4" maxlength="600" ${d.canEdit ? '' : 'disabled'} aria-label="${esc(T('Note for new people'))}">${esc(d.note)}</textarea>
            ${d.canEdit ? `<div class="bk-row-acts"><span class="bk-fine" id="bk-note-n"></span><button type="button" class="btn sm" id="bk-note-def">${esc(T('Use the default'))}</button><button type="button" class="btn sm primary" id="bk-note-save">${esc(T('Save'))}</button></div>` : ''}`;
          const ta = el.querySelector('#bk-note-in'), n = el.querySelector('#bk-note-n');
          const count = () => { if (n) { const w = ta.value.trim().split(/\s+/).filter(Boolean).length; n.textContent = `${w} ${T('words')}`; } };
          ta.oninput = count; count();
          const save = async text => { try { const r = await C.api('/beta/note', { method: 'PUT', body: { text } }); ta.value = r.note; count(); toast(T('Note saved')); } catch (e) { toast(e.message); } };
          const sv = el.querySelector('#bk-note-save'); if (sv) sv.onclick = () => save(ta.value);
          const df = el.querySelector('#bk-note-def'); if (df) df.onclick = () => save('');
        });
      } });
      S.addSection('storage', { id: 'bk-device', title: 'This device', render(el) {
        el.innerHTML = `<div class="set-row" id="bk-set-fresh"><div class="set-l"><b>${esc(T('Start fresh on this device'))}</b><small>${esc(T('Signs this device out of every tribe and clears what it keeps here. Nothing on any tribe’s computer changes.'))}</small></div><div class="set-c"><button type="button" class="btn bk-danger-line" id="bk-fresh-open">${esc(T('Start fresh…'))}</button></div></div>`;
        el.querySelector('#bk-fresh-open').onclick = () => { if (S.close) S.close(); startFresh(); };
      } });
      return true;
    } catch (e) { console.warn('betakit settings', e); return true; }
  }

  // ---------- where it opens from ----------
  function boot() {
    if (!settings()) document.addEventListener('DOMContentLoaded', settings, { once: true });
    if (window.TribePalette && window.TribePalette.register) window.TribePalette.register(() => [
      { kind: 'Action', label: T('Send feedback'), keys: 'send feedback report problem tester beta idea suggestion', icon: 'i-flag', run: () => feedback() },
      { kind: 'Action', label: T('Start fresh on this device'), keys: 'start fresh reset this device sign out clear tester', icon: 'i-refresh', run: () => startFresh() }]);
    new MutationObserver(() => {
      const card = document.getElementById('th-card'); if (card && !card.dataset.bk) decorateCard(card);
      inviteFold();
    }).observe(document.body, { childList: true, subtree: true });
    let fresh = ''; try { fresh = new URLSearchParams(location.search).get('fresh') || ''; } catch {}
    if (fresh === '1') setTimeout(startFresh, 600);   // ?fresh=1: the owner's own testing (selfheal's ?fresh=<time> is a cache-buster, not this)
  }
  if (document.body) boot(); else document.addEventListener('DOMContentLoaded', boot);

  window.TribeBeta = { remove, profileItems, peopleActions, links, feedback, capture, shortLog, startFresh, note };
})();

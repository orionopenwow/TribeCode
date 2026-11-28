// p16: new-member onboarding (server/onboard.js). Leads write a welcome message and up to 5 checklist items in
// Settings › Tribe & admin › Welcome (four ready-made ones: Read the Vision, Say hi in #general, Make your character,
// Connect your AI). A new member sees a calm welcome card at the top of their dashboard with the checklist: each item
// has its one action, some tick themselves (a message in chat, an AI helper, an office look, the Vision opened from
// the card), the others are ticked by hand; "Hide" dismisses it. Leads see who finished, under the same settings.
//   window.TribeOnboard = { mountHome(el), mountSettings(el), refresh() }
(function () {
  'use strict';
  const C = window.TribeClient; if (!C) return;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const t = s => (window.TribeI18n && window.TribeI18n.t ? window.TribeI18n.t(s, s) : s);
  const ic = (n, z = 16) => (window.TribeIcons ? window.TribeIcons.svg(n, z) : '');
  const toast = m => window.TribeApp && window.TribeApp.toast && window.TribeApp.toast(m);
  const App = () => window.TribeApp;
  const SUGGEST = [['vision', 'Read the Vision'], ['hi', 'Say hi in #general'], ['character', 'Make your character'], ['ai', 'Connect your AI']];
  const ACT = { vision: ['Open', 'book'], hi: ['Say hi', 'chat'], character: ['Make it', 'user'], ai: ['Connect', 'plug'] };
  let data = null, at = 0, slot = null;

  async function load(force) {
    if (!C.connected() || !C.hasToken()) return null;
    if (!force && data && Date.now() - at < 15000) return data;
    try { data = await C.api('/welcome'); at = Date.now(); } catch { data = null; }
    return data;
  }
  const firstProject = () => { const l = (window.TribeProjects && window.TribeProjects.list()) || []; return (l[0] || {}).id || C.project(); };
  async function go(auto, id) {
    const P = window.TribeProjects;
    if (auto === 'vision') { const pid = C.project() || firstProject(); if (P && pid && pid !== C.project()) await P.switchTo(pid, 'home'); else if (App()) App().show('home'); tick(id, true); return; }
    if (auto === 'hi') { const pid = C.project() || firstProject(); if (P && pid && pid !== C.project()) await P.switchTo(pid, 'chat'); else if (App()) App().show('chat'); return; }
    if (auto === 'character') { if (window.TribeOfficeLooks && window.TribeOfficeLooks.openMine) window.TribeOfficeLooks.openMine(); return; }
    if (auto === 'ai') { if (App() && App().openInvite) App().openInvite({ who: 'agent' }); }
  }
  async function tick(id, done) {
    try { const r = await C.api('/welcome/tick', { method: 'POST', body: { id, done } }); if (data) data.me = r.me; paint(); } catch (e) { toast(e.message); }
  }

  // ---------- the dashboard card ----------
  function cardHtml(d) {
    const k = d.kit, done = new Set(d.me.done || []), n = done.size, all = k.items.length;
    const who = ((C.state().members || []).find(m => m.id === k.by) || {}).name || '';
    return `<section class="sec hub-sec ob-card" id="ob-card" aria-labelledby="ob-t"><div class="ob-top"><div class="sec-head"><span class="eyebrow">${esc(t('Welcome'))}</span><h2 id="ob-t">${esc(t('Glad you are here'))}</h2></div><button type="button" class="btn sm ghost" id="ob-hide">${esc(t('Hide'))}</button></div>
      ${k.msg ? `<p class="ob-msg">${esc(k.msg)}${who ? `<small class="faint"> · ${esc(who)}</small>` : ''}</p>` : ''}
      ${all ? `<p class="ob-n faint" id="ob-n">${n === all ? esc(t('All done. Nice.')) : esc(`${n} / ${all}`)}</p><ul class="ob-list">${k.items.map(it => { const on = done.has(it.id), a = it.auto && ACT[it.auto]; return `<li class="ob-row${on ? ' on' : ''}" data-ob="${esc(it.id)}"><button type="button" class="ob-ck" role="checkbox" aria-checked="${on}" data-ob-ck="${esc(it.id)}" aria-label="${esc(it.text)}">${on ? ic('check', 14) : ''}</button><span class="ob-tx">${esc(it.text)}</span>${a && !on ? `<button type="button" class="btn sm" data-ob-go="${esc(it.auto)}" data-ob-id="${esc(it.id)}">${ic(a[1], 13)}${esc(t(a[0]))}</button>` : ''}</li>`; }).join('')}</ul>` : ''}</section>`;
  }
  function paint() {
    if (!slot || !slot.isConnected) return;
    const d = data; if (!d || !d.kit || !d.me || !d.me.show) { slot.innerHTML = ''; return; }
    slot.innerHTML = cardHtml(d);
    slot.querySelector('#ob-hide').onclick = async () => { slot.innerHTML = ''; try { await C.api('/welcome/dismiss', { method: 'POST' }); if (data) data.me.show = false; } catch {} };
    slot.querySelectorAll('[data-ob-ck]').forEach(b => b.onclick = () => tick(b.dataset.obCk, b.getAttribute('aria-checked') !== 'true'));
    slot.querySelectorAll('[data-ob-go]').forEach(b => b.onclick = () => go(b.dataset.obGo, b.dataset.obId));
  }
  async function mountHome(el) { slot = el; if (!el) return; paint(); await load(); paint(); }
  async function refresh() { await load(true); paint(); }
  if (C.on) C.on('ws', m => { if (m && (m.type === 'welcome' || m.type === 'office' || m.type === 'members')) { at = 0; if (slot && slot.isConnected) refresh(); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && slot && slot.isConnected) { at = 0; refresh(); } });

  // ---------- Settings › Tribe & admin › Welcome ----------
  async function mountSettings(el) {
    if (!el) return;
    const d = await load(true);
    if (!d || !d.canEdit) { el.innerHTML = `<p class="set-note">${esc(t('The tribe’s leads write the welcome new members see.'))}</p>`; return; }
    let msgNow = d.kit ? d.kit.msg : '';
    let items = (d.kit ? d.kit.items : SUGGEST.map(([auto, text]) => ({ auto, text }))).map(x => ({ text: x.text, auto: x.auto || null }));
    const draw = () => {
      const left = SUGGEST.filter(([a]) => !items.some(x => x.auto === a));
      el.innerHTML = `<div class="ob-set">
        <label class="ob-f"><span>${esc(t('Welcome message'))}</span><textarea class="input" id="ob-msg" rows="3" maxlength="400" placeholder="${esc(t('Hi! We make small games together. Start with the checklist below.'))}">${esc(msgNow)}</textarea></label>
        <span class="ob-lab">${esc(t('Checklist'))} <small class="faint">${items.length} / 5</small></span>
        <ol class="ob-items">${items.map((x, i) => `<li><input class="input" data-ob-i="${i}" maxlength="80" value="${esc(x.text)}" aria-label="${esc(t('Checklist item'))} ${i + 1}">${x.auto ? `<small class="faint ob-auto">${esc(t('Ticks itself'))}</small>` : ''}<button type="button" class="btn sm icon ghost" data-ob-rm="${i}" aria-label="${esc(t('Remove'))}">${ic('x', 14)}</button></li>`).join('')}</ol>
        <div class="ob-adds">${items.length < 5 ? `${left.map(([a, txt]) => `<button type="button" class="btn sm" data-ob-add="${a}">${ic('plus', 13)}${esc(t(txt))}</button>`).join('')}<button type="button" class="btn sm ghost" data-ob-add="">${ic('plus', 13)}${esc(t('Your own'))}</button>` : ''}</div>
        <div class="ob-save"><button type="button" class="btn primary" id="ob-save">${esc(t('Save the welcome'))}</button>${d.kit ? `<button type="button" class="btn ghost" id="ob-off">${esc(t('Turn it off'))}</button>` : ''}</div>
        ${d.people && d.people.length ? `<span class="ob-lab">${esc(t('New members'))}</span><ul class="ob-people" id="ob-people">${d.people.map(p => `<li><b>${esc(p.name)}</b><span class="faint">${p.finished ? esc(t('Finished')) : esc(`${p.done} / ${p.total}`)}${p.dismissed && !p.finished ? ' · ' + esc(t('hid it')) : ''}</span></li>`).join('')}</ul>` : d.kit ? `<p class="set-note">${esc(t('Nobody new yet. Members who join from now on see the card.'))}</p>` : ''}
      </div>`;
      const sync = () => { el.querySelectorAll('[data-ob-i]').forEach(i => { items[+i.dataset.obI].text = i.value; }); msgNow = el.querySelector('#ob-msg').value; };
      el.querySelectorAll('[data-ob-rm]').forEach(b => b.onclick = () => { sync(); items.splice(+b.dataset.obRm, 1); draw(); });
      el.querySelectorAll('[data-ob-add]').forEach(b => b.onclick = () => { sync(); const a = b.dataset.obAdd; items.push({ text: a ? t((SUGGEST.find(s => s[0] === a) || [])[1]) : '', auto: a || null }); draw(); const ins = el.querySelectorAll('[data-ob-i]'); if (!a && ins.length) ins[ins.length - 1].focus(); });
      el.querySelector('#ob-save').onclick = async () => {
        sync(); const msg = msgNow;
        try { const r = await C.api('/welcome', { method: 'PUT', body: { msg, items: items.filter(x => x.text.trim()) } }); data = { ...d, kit: r.kit, people: r.people }; d.kit = r.kit; d.people = r.people; toast(t('Saved. New members see it on their dashboard.')); draw(); } catch (e) { toast(e.message); }
      };
      const off = el.querySelector('#ob-off'); if (off) off.onclick = async () => { try { await C.api('/welcome', { method: 'PUT', body: { msg: '', items: [] } }); d.kit = null; d.people = []; msgNow = ''; items = SUGGEST.map(([auto, text]) => ({ auto, text })); draw(); } catch (e) { toast(e.message); } };
    };
    draw();
  }
  function register() {
    if (window.TribeSettings && window.TribeSettings.addSection) { try { window.TribeSettings.addSection('admin', { id: 'welcome', title: t('Welcome'), render: mountSettings }); } catch {} return; }
    setTimeout(register, 300);
  }
  register();

  window.TribeOnboard = { mountHome, mountSettings, refresh, data: () => data };
})();

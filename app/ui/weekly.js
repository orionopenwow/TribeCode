// p16: the weekly digest (server/weekly.js). Every Monday at 9:00 in your own time zone an inbox item "Your week in
// <tribe>" arrives; opening it shows the week as a page (a calm reading layout): per project what shipped, what was
// decided, what's open and who joined. When an AI is connected the page leads with its plain-words version and keeps
// the facts one tap away. Settings › Notifications › Weekly digest turns it on or off (on by default). This device's
// time zone is sent to the tribe so 9:00 is your 9:00.
//   window.TribeWeekly = { open(id), preview(), mountSetting(el) }
(function () {
  'use strict';
  const C = window.TribeClient; if (!C) return;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const t = s => (window.TribeI18n && window.TribeI18n.t ? window.TribeI18n.t(s, s) : s);
  const ic = (n, z = 16) => (window.TribeIcons ? window.TribeIcons.svg(n, z) : '');
  const toast = m => window.TribeApp && window.TribeApp.toast && window.TribeApp.toast(m);
  const human = () => { const me = (C.state() || {}).me || {}; return me.role && me.role !== 'agent' && me.role !== 'spectator'; };

  // your clock: the tribe needs your zone to send it at your 9:00
  let tzSent = '';
  async function sendTz() {
    if (!C.connected() || !C.hasToken || !human()) return;
    let tz = 'UTC'; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch {}
    if (tzSent === C.base() + tz) return;
    try { const r = await C.api('/weekly'); if (r.tz !== tz) await C.api('/weekly', { method: 'PUT', body: { tz } }); tzSent = C.base() + tz; } catch {}
  }

  // the facts text: "## Project" headings and "- " lines, shown as plain text (escaped)
  function facts(text) {
    const out = []; let list = [];
    const flush = () => { if (list.length) { out.push(`<ul class="wk-ul">${list.map(l => `<li>${esc(l)}</li>`).join('')}</ul>`); list = []; } };
    for (const line of String(text || '').split('\n')) {
      if (/^##\s+/.test(line)) { flush(); out.push(`<h3 class="wk-h3">${esc(line.replace(/^##\s+/, ''))}</h3>`); }
      else if (/^-\s+/.test(line)) list.push(line.replace(/^-\s+/, ''));
      else if (line.trim()) { flush(); out.push(`<p>${esc(line)}</p>`); }
    }
    flush(); return out.join('');
  }
  const when = at => { try { return new Date(at).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }); } catch { return ''; } };

  function page(d, o = {}) {
    close();
    const el = document.createElement('div'); el.id = 'wk-page'; el.className = 'wk-scrim'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'wk-title');
    el.innerHTML = `<article class="wk-card"><header class="wk-head"><div><span class="eyebrow">${esc(o.preview ? t('This week so far') : t('Your week'))}</span><h2 id="wk-title">${esc(d.title)}</h2><small class="faint">${esc(when(d.at))}</small></div><button type="button" class="btn sm icon" id="wk-x" aria-label="${esc(t('Close'))}">${ic('x', 16)}</button></header>
      <div class="wk-body">${d.ai ? `<div class="wk-ai">${facts(d.ai)}<p class="wk-via faint">${ic('sparkle', 13)}${esc(t('Rewritten by'))} ${esc(d.aiVia || 'AI')} · <button type="button" class="linkish" id="wk-facts-t">${esc(t('Show the facts'))}</button></p></div><div class="wk-facts" id="wk-facts" hidden>${facts(d.text)}</div>` : `<div class="wk-facts">${facts(d.text)}</div>`}</div>
      <footer class="wk-foot"><span class="faint">${esc(t('Every Monday at 9:00, your time. Change it in Settings › Notifications.'))}</span>${o.preview ? '' : `<button type="button" class="btn sm" id="wk-now">${esc(t('This week so far'))}</button>`}</footer></article>`;
    document.body.appendChild(el);
    const back = document.activeElement;
    el._back = back;
    el.addEventListener('click', e => { if (e.target === el) close(); });
    el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
    el.querySelector('#wk-x').onclick = close;
    const ft = el.querySelector('#wk-facts-t'); if (ft) ft.onclick = () => { const f = el.querySelector('#wk-facts'); f.hidden = !f.hidden; ft.textContent = t(f.hidden ? 'Show the facts' : 'Hide the facts'); };
    const nw = el.querySelector('#wk-now'); if (nw) nw.onclick = preview;
    el.querySelector('#wk-x').focus({ preventScroll: true });
  }
  function close() { const el = document.getElementById('wk-page'); if (!el) return; const b = el._back; el.remove(); if (b && b.isConnected) try { b.focus({ preventScroll: true }); } catch {} }
  async function open(id) {
    try { const r = await C.api('/weekly/' + encodeURIComponent(id)); page(r.digest); } catch (e) { toast(e.message); }
  }
  async function preview() {
    try { const r = await C.api('/weekly/preview', { method: 'POST' }); page(r.digest, { preview: true }); } catch (e) { toast(e.message); }
  }

  // the inbox item opens the page
  document.addEventListener('click', e => {
    const it = e.target.closest && e.target.closest('.nf-item[data-view^="weekly:"]'); if (!it || e.target.closest('[data-more]')) return;
    e.preventDefault(); e.stopPropagation();
    if (window.TribeNotify) { try { window.TribeNotify.markRead(it.dataset.id); window.TribeNotify.closeInbox(); } catch {} }
    open(it.dataset.view.slice(7));
  }, true);
  // a push or an email link: ?open=weekly:<id>
  try { const q = new URLSearchParams(location.search).get('open'); if (q && /^weekly:wk-[\w-]+$/.test(q)) { const go = () => (C.connected() ? open(q.slice(7)) : setTimeout(go, 500)); setTimeout(go, 800); } } catch {}

  // Settings › Notifications › Weekly digest
  async function mountSetting(el) {
    if (!el) return;
    if (!C.connected() || !human()) { el.innerHTML = `<p class="set-note">${esc(t('Join or start a tribe to get a weekly digest.'))}</p>`; return; }
    let r; try { r = await C.api('/weekly'); } catch { el.innerHTML = ''; return; }
    el.innerHTML = `<div class="set-row" id="set-weekly-row" data-keys="weekly digest monday summary week"><div class="set-l"><b>${esc(t('Weekly digest'))}</b><small>${esc(t('Every Monday at 9:00 your time: what shipped, what was decided, what is open and who joined, in each project.'))}</small></div><div class="set-c"><span class="set-upd"><button class="toggle set-toggle" role="switch" id="set-weekly" aria-label="${esc(t('Weekly digest'))}" aria-checked="${!!r.on}"><span class="switch"></span></button><button type="button" class="btn sm" id="set-weekly-now">${esc(t('This week so far'))}</button></span></div></div>
      ${r.last && r.last.length ? `<div class="set-row" id="set-weekly-last"><div class="set-l"><b>${esc(t('Past weeks'))}</b></div><div class="set-c wk-past">${r.last.slice(0, 4).map(x => `<button type="button" class="btn sm ghost" data-wk="${esc(x.id)}">${esc(x.week)}</button>`).join('')}</div></div>` : ''}`;
    const b = el.querySelector('#set-weekly');
    b.onclick = async () => { const v = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(v)); try { await C.api('/weekly', { method: 'PUT', body: { on: v } }); } catch (e) { b.setAttribute('aria-checked', String(!v)); toast(e.message); } };
    el.querySelector('#set-weekly-now').onclick = preview;
    el.querySelectorAll('[data-wk]').forEach(x => x.onclick = () => open(x.dataset.wk));
  }
  function register() {
    if (window.TribeSettings && window.TribeSettings.addSection) { try { window.TribeSettings.addSection('notifications', { id: 'weekly', title: t('Weekly digest'), render: mountSetting }); } catch {} return; }
    setTimeout(register, 300);
  }
  register();
  C.on && C.on('hello', () => setTimeout(sendTz, 500));
  setTimeout(sendTz, 2500);

  window.TribeWeekly = { open, preview, mountSetting, close };
})();

// Versions, in one place (feat/folder-sync; server/versions.js). A timeline of the project's saves and ships (who,
// when, the message, the files), with the website designer's saved versions in the same list. Pick one to see what
// changed and to: view a file's diff, restore that file, restore the whole project (as a new version: nothing is
// thrown away), name it ("v1 demo"), compare it with another, or download it as a zip.
// Ways in: the home pill's popover, the project's right-click menu and switcher, Ctrl K "Versions", the Backup on GitHub
// card's History, and a file's History in Files › Code (open(pid, { path })).
// p15 (the living repo, server/living.js): each version shows who made it with their avatar, a person filter, one file's
// history, and "Changes waiting for your OK" on top: who, what changed, the diff, and Approve / Ask for changes /
// Discard for leads (Keep the main version / Use theirs / Keep both after a clash).
// Public: window.TribeVersions = { open(pid, o), close(), isOpen() }
(function () {
  'use strict';
  const C = () => window.TribeClient, S = () => window.TribeStore, A = () => window.TribeApp;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = (n, s = 16) => `<svg class="i" width="${s}" height="${s}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const toast = m => A() && A().toast && A().toast(m);
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const when = t => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); };
  const plural = (n, a) => `${n} ${a}${n === 1 ? '' : 's'}`;
  const api = (path, o) => C().api(path, o);

  let el = null, scrim = null, st = null;
  function close(now) {
    if (!el) return; const a = el, b = scrim; el = scrim = null; st = null;
    if (now) { a.remove(); b.remove(); return; }
    window.TribeUI.dismiss([a, b], () => { a.remove(); b.remove(); });   // the shared way out (uikit.js)
  }
  async function open(pid, o = {}) {
    if (pid && typeof pid === 'object') { o = pid; pid = o.pid; }
    pid = pid || (C() && C().project && C().project());
    if (!pid || !(C() && C().connected && C().connected())) return toast('History belongs to a project in a tribe.');
    close(true);
    const name = ((C().state().projects || []).find(x => x.id === pid) || {}).name || 'This project';
    scrim = document.createElement('div'); scrim.className = 'ph-scrim vr-scrim'; scrim.onclick = () => close();
    el = document.createElement('div'); el.className = 'ph-sheet vr-sheet'; el.id = 'vr'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'vr-h');
    el.innerHTML = `<header class="ph-h vr-head"><div><span class="eyebrow">History</span><h3 id="vr-h">${esc(name)}’s history</h3></div>
        <span class="vr-sp"></span><button type="button" class="btn sm" id="vr-save">Save a version now</button><button type="button" class="su-x lr-x" id="vr-x" aria-label="Close">${ic('x')}</button></header>
      <p class="vr-sub ph-note" id="vr-sub">Loading…</p>
      <div class="vr-tools" id="vr-tools"><label class="vr-who"><span class="faint">Show</span><select class="input" id="vr-who" aria-label="Show versions by"><option value="">Everyone</option></select></label>
        <span class="vr-path" id="vr-path" hidden><span class="faint">Only</span> <code id="vr-path-t"></code><button type="button" class="linkish" id="vr-path-x">All files</button></span></div>
      <section class="vr-wait" id="vr-wait" hidden aria-label="Changes waiting for an OK"></section>
      <nav class="vr-also" id="vr-also" aria-label="Kept elsewhere"><span class="faint">Kept separately:</span><button type="button" class="linkish" id="vr-designs" title="Designs of the website saved in the website designer">Saved designs</button><span class="faint" aria-hidden="true">·</span><button type="button" class="linkish" id="vr-shots" title="Earlier screenshots of each screen, in Visuals">Earlier shots</button></nav>
      <div class="vr-body"><ol class="vr-list" id="vr-list" aria-label="Versions"></ol><section class="vr-detail" id="vr-detail" aria-live="polite"><p class="faint">Pick a version to see what changed.</p></section></div>`;
    document.body.append(scrim, el);
    window.TribeUI.adopt(el, { scrim, kind: 'steps', onClose: () => close() });   // shared scrim, way in, Esc, focus trap
    el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
    $('#vr-x', el).onclick = () => close();
    st = { pid, cmp: [], data: null, site: [], path: o.path || '', who: '', living: null, open: o.waiting || '' };
    $('#vr-who', el).onchange = e => { st.who = e.target.value; load(true); };
    $('#vr-path-x', el).onclick = () => { st.path = ''; load(); };
    $('#vr-designs', el).onclick = () => { close(); savedDesigns(pid); };
    $('#vr-shots', el).onclick = () => { close(); A().show('visuals'); };
    $('#vr-save', el).onclick = async () => { try { const r = await api(`/projects/${encodeURIComponent(pid)}/versions`, { method: 'POST', body: {} }); toast(r.version ? 'Saved a version.' : r.note); load(); } catch (e) { toast(e.message); } };
    await load();
    return el;
  }
  // Saved designs live with the website: Files › Website on a host (the preview's Saved button shows the same list),
  // the designer on this device
  function savedDesigns(pid) {
    if ((window.TribeDevice && window.TribeDevice.on()) || !A().show) return window.TribeSiteDesigner ? window.TribeSiteDesigner.open({ pid }) : null;
    location.hash = '#/docs/website';   // Files › Website (router.js)
    let n = 0; const go = () => { const sec = document.querySelector('#wb-versions-sec'); if (sec && sec.offsetParent) sec.scrollIntoView({ block: 'start' }); else if (++n < 25) setTimeout(go, 200); }; setTimeout(go, 150);
  }
  async function load(keep) {
    if (!el) return; const pid = st.pid;
    const only = st.path;
    let d; try { d = await api(`/projects/${encodeURIComponent(pid)}/versions${only ? `?path=${encodeURIComponent(only)}` : ''}`); } catch (e) { if (el) $('#vr-sub', el).textContent = e.message; return; }
    let site = []; if (!only) try { site = ((await api(`/projects/${encodeURIComponent(pid)}/website/versions`)).versions || []); } catch {}
    let lv = null; try { lv = await api(`/projects/${encodeURIComponent(pid)}/living`); } catch {}
    if (!el || !st || st.pid !== pid) return;
    st.data = d; st.site = site; st.living = lv;
    $('#vr-path', el).hidden = !st.path; $('#vr-path-t', el).textContent = st.path;
    drawWaiting();
    const people = [...new Set(d.list.map(v => v.author).filter(Boolean))];
    if (st.who && !people.includes(st.who)) st.who = '';
    $('#vr-who', el).innerHTML = `<option value="">Everyone</option>${people.map(n => `<option value="${esc(n)}"${n === st.who ? ' selected' : ''}>${esc(n)}</option>`).join('')}`;
    $('#vr-sub', el).textContent = d.kind === 'device' ? `Kept on this device: the vision, docs and website, saved a few seconds after you stop editing. The newest ${d.cap || 40} are kept.${d.dirty ? ` ${plural(d.dirty, 'file')} changed since the last version.` : ''} Pick two with Compare to see what changed between them.` : !d.kind ? 'No folder or code repository yet: choose where it lives and its history starts.' : `${d.kind === 'history' ? 'A plain folder: TribeCode keeps its history in .tribe/history, your folder isn’t touched.' : 'From this project’s saved versions.'}${d.dirty ? ` ${plural(d.dirty, 'file')} changed since the last version.` : ''} Pick two with Compare to see what changed between them.`;
    $('#vr-save', el).hidden = !d.kind || !!(lv && lv.can && !lv.can.main);
    const items = [...d.list.filter(v => !st.who || v.author === st.who).map(v => ({ ...v, k: 'code' })), ...(st.who ? [] : site).map(v => ({ k: 'site', id: v.id, at: v.at || v.created, message: v.note || 'Saved design', author: v.byName || v.by || '' }))].sort((a, b) => String(b.at).localeCompare(String(a.at)));
    $('#vr-list', el).innerHTML = items.length ? items.map(v => v.k === 'site' ? `<li class="vr-item vr-site"><button type="button" class="vr-row" data-site="${esc(v.id)}"><span class="vr-dot" aria-hidden="true"></span><span class="vr-t"><b>${esc(v.message)}</b><small>Saved design · ${esc(v.author)} · ${when(v.at)}</small></span></button></li>`
      : `<li class="vr-item${st.cmp.includes(v.sha) ? ' cmp' : ''}"><button type="button" class="vr-row" data-sha="${esc(v.sha)}">${avatar(v.author)}
        <span class="vr-t"><b>${esc(v.message)}</b><small>${esc(v.author)} · ${when(v.at)} · ${plural(v.files, 'file')}</small>
        <span class="vr-badges">${v.tags.map(t => `<em class="vr-tag">${esc(t)}</em>`).join('')}${v.shipped ? `<em class="vr-ship" title="${v.shipped.pr ? 'Sent to GitHub as a pull request' : 'Backed up on GitHub'}">${v.shipped.pr ? 'on GitHub for review' : 'backed up'}</em>` : ''}</span></span></button>
        <label class="vr-cmp" title="Compare"><input type="checkbox" data-cmp="${esc(v.sha)}" ${st.cmp.includes(v.sha) ? 'checked' : ''}> Compare</label></li>`).join('') : '<li class="faint vr-none">No versions yet.</li>';
    el.querySelectorAll('[data-sha]').forEach(b => b.onclick = () => show(b.dataset.sha));
    el.querySelectorAll('[data-site]').forEach(b => b.onclick = () => { close(); savedDesigns(st.pid); });
    el.querySelectorAll('[data-cmp]').forEach(x => x.onchange = () => {
      const s = x.dataset.cmp; st.cmp = x.checked ? [...st.cmp.filter(y => y !== s), s].slice(-2) : st.cmp.filter(y => y !== s);
      el.querySelectorAll('[data-cmp]').forEach(y => { y.checked = st.cmp.includes(y.dataset.cmp); y.closest('.vr-item').classList.toggle('cmp', y.checked); });
      if (st.cmp.length === 2) compare();
    });
    if (st.open) { const k = st.open; st.open = ''; showWaiting(k); }
    else if (!keep && d.list[0]) show(d.list[0].sha);
  }
  // p15: a person's face on each version (the member's color and initial)
  function avatar(name) {
    const n = String(name || '').replace(/\s*\(.*\)$/, ''), m = (C().state().members || []).find(x => x.name === n) || null;
    const ai = /\(.*AI\)$/.test(String(name || ''));
    return `<span class="vr-av${ai ? ' ai' : ''}" aria-hidden="true"${m && m.color ? ` style="--av:${esc(m.color)}"` : ''}>${esc((n || '?').trim().charAt(0).toUpperCase() || '?')}</span>`;
  }
  // ---------- p15: changes waiting for an OK ----------
  const lsub = () => `/projects/${encodeURIComponent(st.pid)}/living`;
  function drawWaiting() {
    const box = $('#vr-wait', el), lv = st.living; if (!box) return;
    const list = (lv && lv.waiting) || [];
    box.hidden = !list.length;
    if (!list.length) { box.innerHTML = ''; return; }
    const can = lv.can && lv.can.decide;
    box.innerHTML = `<span class="eyebrow">${can ? 'Changes waiting for your OK' : 'Waiting for an OK'}</span>
      <ul class="vr-wl">${list.map(w => `<li><button type="button" class="vr-wrow" data-wait="${esc(w.key)}">${avatar(w.byName)}<span class="vr-t"><b>${esc(w.byName)}</b><small>${w.files} file${w.files === 1 ? '' : 's'} · <i class="add">+${w.add}</i> <i class="del">−${w.del}</i> · ${w.status === 'conflict' ? 'needs a person' : w.status === 'changes' ? 'asked for changes' : w.status === 'draft' ? 'not sent yet' : 'waiting for OK'}</small></span></button></li>`).join('')}</ul>`;
    box.querySelectorAll('[data-wait]').forEach(b => b.onclick = () => showWaiting(b.dataset.wait));
    if (list.some(w => w.mine)) {   // your own waiting changes can go to GitHub too, when you allow it (and Backup is on)
      box.insertAdjacentHTML('beforeend', `<label class="vr-share"><input type="checkbox" id="vr-share"${lv.shareMine ? ' checked' : ''}> <span>Also back up my waiting changes on GitHub</span></label>`);
      $('#vr-share', box).onchange = async e => { try { await api(lsub(), { method: 'PUT', body: { shareMine: e.target.checked } }); } catch (x) { toast(x.message); e.target.checked = !e.target.checked; } };
    }
  }
  async function showWaiting(k) {
    if (!el) return; const box = $('#vr-detail', el);
    el.querySelectorAll('.vr-row, .vr-wrow').forEach(r => r.setAttribute('aria-current', String(r.dataset.wait === k)));
    let v; try { v = await api(`${lsub()}/waiting/${encodeURIComponent(k)}`); } catch (e) { box.innerHTML = `<p class="faint">${esc(e.message)}</p>`; return; }
    if (!el || !box.isConnected) return;
    const can = st.living && st.living.can && st.living.can.decide;
    const clash = v.status === 'conflict' && v.conflict;
    const paint = () => {
      box.innerHTML = `<div class="vr-dh" id="vr-wd"><span class="eyebrow">${clash ? 'Needs a person' : 'Waiting for OK'}</span><h4>${esc(v.byName)}’s changes</h4>
          <p class="faint">${v.files.length} file${v.files.length === 1 ? '' : 's'} changed · <i class="add">+${v.add}</i> <i class="del">−${v.del}</i>${v.note ? ` · “${esc(v.note)}”` : ''}</p></div>
        ${clash ? `<p class="vr-clash" id="vr-clash">${esc(v.byName)} and the main version changed the same lines in ${esc(v.conflict.files.join(', ') || 'some files')}. Nothing was changed yet. Pick how to put them together:</p>` : ''}
        <ul class="vr-files">${v.files.map(f => `<li><code>${esc(f.path)}</code><span class="vr-n"><i class="add">+${f.add}</i> <i class="del">−${f.del}</i></span></li>`).join('')}</ul>
        ${can ? (clash ? `<div class="vr-acts vr-wacts"><button type="button" class="btn sm" data-res="main">Keep the main version</button><button type="button" class="btn sm" data-res="theirs">Use their version</button><button type="button" class="btn sm primary" data-res="both">Keep both</button></div>`
          : `<div class="vr-acts vr-wacts"><input class="input" id="vr-wnote" maxlength="500" placeholder="A note for them (optional)" aria-label="Note"><span class="vr-sp"></span>
            <button type="button" class="btn sm" data-wact="discard" title="Puts their changes aside; they can still be found">Discard</button><button type="button" class="btn sm" data-wact="changes">Ask for changes</button><button type="button" class="btn sm primary" data-wact="approve">Approve</button></div>`)
          : `<p class="faint vr-wwho">A lead says OK before these join the main version.</p>`}
        ${diffHtml(v.diff)}`;
      box.querySelectorAll('[data-wact]').forEach(b => b.onclick = async () => {
        const act = b.dataset.wact, note = ($('#vr-wnote', box) || {}).value || '';
        if (act === 'discard' && !confirm('Put these changes aside? They won’t join the main version.')) return;
        b.disabled = true;
        try { const r = await api(`${lsub()}/waiting/${encodeURIComponent(k)}/${act}`, { method: 'POST', body: { note } });
          toast(act === 'approve' ? (r.conflict ? 'They changed the same lines. Pick how to put them together.' : 'Added to the main version.') : act === 'changes' ? 'Asked for changes.' : 'Put aside.');
          await load(true); if (r.conflict) showWaiting(k); else if (el) $('#vr-detail', el).innerHTML = '<p class="faint">Pick a version to see what changed.</p>';
        } catch (e) { toast(e.message); b.disabled = false; }
      });
      box.querySelectorAll('[data-res]').forEach(b => b.onclick = async () => {
        b.disabled = true;
        try { await api(`${lsub()}/waiting/${encodeURIComponent(k)}/resolve`, { method: 'POST', body: { use: b.dataset.res } }); toast('Added to the main version.'); await load(); }
        catch (e) { toast(e.message); b.disabled = false; }
      });
    };
    window.TribeMotion && window.TribeMotion.swap ? window.TribeMotion.swap(paint) : paint();
  }
  const diffHtml = t => `<pre class="vr-diff">${esc(t || 'No changes.').split('\n').map(l => `<span class="${/^\+(?!\+\+)/.test(l) ? 'add' : /^-(?!--)/.test(l) ? 'del' : /^@@/.test(l) ? 'hunk' : /^(diff |index |\+\+\+|---)/.test(l) ? 'meta' : ''}">${l}</span>`).join('\n')}</pre>`;
  const sub = () => `/projects/${encodeURIComponent(st.pid)}/versions`;
  async function show(sha) {
    if (!el) return; const box = $('#vr-detail', el);
    el.querySelectorAll('.vr-row').forEach(r => r.setAttribute('aria-current', String(r.dataset.sha === sha)));
    let v; try { v = await api(`${sub()}/${sha}`); } catch (e) { box.innerHTML = `<p class="faint">${esc(e.message)}</p>`; return; }
    if (!el || !st || !st.data || !box.isConnected) return;   // the sheet was closed while this version was loading
    const meta = (st.data.list || []).find(x => x.sha === sha) || {};
    const paint = () => {
      box.innerHTML = `<div class="vr-dh"><span class="eyebrow">${esc(sha.slice(0, 7))}${meta.tags && meta.tags.length ? ' · ' + esc(meta.tags.join(', ')) : ''}</span><h4>${esc(v.message)}</h4><p class="faint">${esc(v.author)} · ${when(v.at)}</p></div>
        <ul class="vr-files">${v.files.map(f => `<li><code>${esc(f.path)}</code><span class="vr-n"><i class="add">+${f.add}</i> <i class="del">−${f.del}</i></span><button type="button" class="linkish" data-diff="${esc(f.path)}">Diff</button>${st.living && st.living.can && !st.living.can.main ? '' : `<button type="button" class="linkish" data-restore-file="${esc(f.path)}">Restore this file</button>`}</li>`).join('') || '<li class="faint">No file changes.</li>'}</ul>
        <div class="vr-acts"><button type="button" class="btn sm" id="vr-diff-all">Show the whole diff</button><button type="button" class="btn sm" id="vr-zip">${ic('box', 14)}Download zip</button>
          <form class="vr-tagf" id="vr-tagf"><input class="input" id="vr-tag" maxlength="60" placeholder="Name it, like v1 demo" value="${esc((meta.tags || [])[0] || '')}" aria-label="Name this version"><button class="btn sm" type="submit">Name</button></form>
          ${st.living && st.living.can && !st.living.can.main ? '' : '<button type="button" class="btn sm primary" id="vr-restore" title="Brings back how everything was then, as a new version. Nothing after it is lost.">Restore this version</button>'}</div>
        <div id="vr-diff-box"></div>`;
      const diffBox = $('#vr-diff-box', box);
      box.querySelectorAll('[data-diff]').forEach(b => b.onclick = async () => { try { diffBox.innerHTML = diffHtml((await api(`${sub()}/${sha}/diff?path=${encodeURIComponent(b.dataset.diff)}`)).diff); } catch (e) { toast(e.message); } });
      $('#vr-diff-all', box).onclick = async () => { try { diffBox.innerHTML = diffHtml((await api(`${sub()}/${sha}/diff`)).diff); } catch (e) { toast(e.message); } };
      box.querySelectorAll('[data-restore-file]').forEach(b => b.onclick = async () => {
        if (!confirm(`Put ${b.dataset.restoreFile} back as it was in this version? What's there now stays in the history.`)) return;
        try { await api(`${sub()}/${sha}/restore-file`, { method: 'POST', body: { path: b.dataset.restoreFile } }); toast(`${b.dataset.restoreFile} is back as it was.`); load(true); } catch (e) { toast(e.message); }
      });
      if ($('#vr-restore', box)) $('#vr-restore', box).onclick = async () => {
        if (!confirm('Restore the whole project to this version? It becomes a new version on top; everything after it stays in the history.')) return;
        try { await api(`${sub()}/${sha}/restore`, { method: 'POST' }); toast('Restored, as a new version.'); load(); } catch (e) { toast(e.message); }
      };
      $('#vr-tagf', box).onsubmit = async e => { e.preventDefault(); try { await api(`${sub()}/${sha}/tag`, { method: 'POST', body: { name: $('#vr-tag', box).value } }); toast('Named.'); await load(true); show(sha); } catch (x) { toast(x.message); } };
      $('#vr-zip', box).onclick = () => download(sha);
    };
    window.TribeMotion && window.TribeMotion.swap ? window.TribeMotion.swap(paint) : paint();
  }
  async function compare() {
    const box = $('#vr-detail', el), [x, y] = st.cmp;
    const order = (st.data.list || []).map(v => v.sha), a = order.indexOf(x) > order.indexOf(y) ? x : y, b = a === x ? y : x;   // older → newer
    try {
      const r = await api(`${sub()}/compare?a=${a}&b=${b}`);
      box.innerHTML = `<div class="vr-dh"><span class="eyebrow">Compare</span><h4>${esc(a.slice(0, 7))} → ${esc(b.slice(0, 7))}</h4><p class="faint">${plural(r.files.length, 'file')} changed between them.</p></div>
        <ul class="vr-files">${r.files.map(f => `<li><code>${esc(f.path)}</code><span class="vr-n"><i class="add">+${f.add}</i> <i class="del">−${f.del}</i></span></li>`).join('')}</ul>${diffHtml(r.diff)}`;
    } catch (e) { toast(e.message); }
  }
  async function download(sha) {
    try {
      const base = String(((S().get() || {}).server || {}).url || location.origin).replace(/\/+$/, ''), tok = ((S().get() || {}).server || {}).token;
      const r = await fetch(`${base}/api${sub()}/${sha}/zip`, { headers: tok ? { Authorization: 'Bearer ' + tok } : {} });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `The host said ${r.status}.`);
      const blob = await r.blob(), a = document.createElement('a'), name = (r.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/);
      a.href = URL.createObjectURL(blob); a.download = name ? name[1] : `version-${sha.slice(0, 7)}.zip`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    } catch (e) { toast(e.message); }
  }
  const hook = () => { const c = C(); if (!c || !c.on) return setTimeout(hook, 300); c.on('ws', m => { if (el && m && (m.type === 'versions' || m.type === 'living') && m.project === st.pid) load(true); }); };
  hook();
  // Esc closes it wherever focus is (opened from the palette or Ctrl K, focus is still outside the sheet)
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && el && !e.defaultPrevented && !el.contains(e.target)) close(); });
  window.TribeVersions = { open, close, isOpen: () => !!el };
})();

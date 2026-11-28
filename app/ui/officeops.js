// Local operations in the office (p15, local-first): what you and Flint do on this computer shows on the office floor,
// with no tribe, offline or shared. This file only notices; officespace.js draws.
//   save      a doc, a design, a website or a note saved           a small paper puff at your desk
//   task      a task marked done                                    a tick on your desk
//   flint     Flint replies, makes something, summarises a link    Flint walks to your desk and works there
//   send      a backup, a copy sent to friends, GitHub              a courier walk to the shelf ("Mailroom")
//   download  a model or a file coming down                         the same courier, carrying it in
// Sources: the app's own API calls (window.fetch, which offline.js answers for a tribe kept in this browser), Flint's
// chat thread (read, never changed) and flintmodel.js's download progress. Nothing is sent anywhere.
// Public: window.TribeOfficeOps = { on(fn) -> off, emit(kind, label), recent(ms), classify(method, path, body) }
(function () {
  'use strict';
  const T = s => (window.TribeI18n && window.TribeI18n.t ? window.TribeI18n.t(s, s) || s : s);
  let fns = [], log = [];
  function emit(kind, label, extra) {
    const op = { kind, label: label || '', at: Date.now(), ...(extra || {}) };
    log.push(op); log = log.filter(o => Date.now() - o.at < 120000).slice(-30);
    fns.forEach(f => { try { f(op); } catch {} });
    try { document.dispatchEvent(new CustomEvent('tribe:office-op', { detail: op })); } catch {}
    return op;
  }
  const on = fn => { fns.push(fn); watch(); return () => { fns = fns.filter(f => f !== fn); }; };
  const recent = (ms = 20000) => log.filter(o => Date.now() - o.at < ms);

  // which API calls are which operation (paths without /api; the body as sent)
  function classify(method, path, body) {
    const M = String(method || 'GET').toUpperCase(); if (M === 'GET' || M === 'HEAD') return null;
    const p = String(path || '').split('?')[0];
    if (/^\/flint\/(make|ask|summar|link)|^\/ai\/refine|^\/links?\/(summar|read)|^\/link-reader/.test(p)) return ['flint', /make/.test(p) ? 'Making it' : /summar|link/.test(p) ? 'Reading the link' : 'Thinking'];
    if (/^\/tasks\/[^/]+$/.test(p) && (M === 'PATCH' || M === 'PUT') && body && body.status === 'done') return ['task', 'Task done'];
    if (/^\/tasks\/?$/.test(p) && M === 'POST') return ['save', 'New task'];
    if (/^\/docs(\/[^/]+)?\/?$/.test(p) && M !== 'DELETE') return ['save', 'Doc saved'];
    if (/\/(site-config|app-config|designs?|canvas|whiteboard)(\/|$)/.test(p) && M !== 'DELETE') return ['save', 'Design saved'];
    if (/^\/scratch|^\/notes/.test(p) && M !== 'DELETE') return ['save', 'Note saved'];
    if (/^\/(backup|copies\/send|tribe\/copy|tribecopy)|\/sync\/(push|now|backup)|^\/github\/(push|backup|sync)/.test(p)) return ['send', 'Backing up'];
    if (/^\/(models?\/pull|flint\/model|download)/.test(p)) return ['download', 'Downloading'];
    return null;
  }
  const pathOf = u => { try { const x = new URL(u, location.href); return /^\/api\//.test(x.pathname) ? x.pathname.replace(/^\/api/, '') : null; } catch { return null; } };
  const f0 = window.fetch;
  if (typeof f0 === 'function') {
    window.fetch = function (input, init) {
      const out = f0.apply(this, arguments);
      try {
        const url = typeof input === 'string' || input instanceof URL ? String(input) : input && input.url, p = url && pathOf(url);
        if (p) {
          const o = init || {}, method = o.method || (input && input.method) || 'GET';
          let body = null; if (typeof o.body === 'string') { try { body = JSON.parse(o.body); } catch {} }
          const k = classify(method, p, body);
          if (k) {
            if (k[0] === 'flint') { emit('flint', T(k[1]), { phase: 'start' }); out.then(() => emit('flint', '', { phase: 'end' }), () => emit('flint', '', { phase: 'end' })); }
            else out.then(r => { if (r && r.ok) emit(k[0], T(k[1])); }, () => {});
          }
        }
      } catch {}
      return out;
    };
  }

  // Flint's chat on this device (flint.js thread): a question you asked = Flint at work; his answer = done
  let seen = 0, timer = 0;
  function watch() {
    if (timer || !fns.length) return;
    timer = setInterval(() => {
      if (!fns.length) { clearInterval(timer); timer = 0; return; }
      const F = window.TribeFlint; if (!F || !F.thread) return;
      let th; try { th = F.thread(); } catch { return; }
      const last = th[th.length - 1]; if (!last) return;
      const at = Date.parse(last.at) || 0;
      if (!seen) { seen = at; return; }
      if (at <= seen) return;
      seen = at;
      if (last.who === 'me') emit('flint', T('Thinking'), { phase: 'start' });
      else if (last.who === 'flint') emit('flint', T('Answered'), { phase: 'end' });
    }, 1200);
  }
  document.addEventListener('flintmodel-progress', e => {
    const d = (e && e.detail) || {};
    if (d.done) emit('download', '', { phase: 'end' });
    else if (!emit.dl || Date.now() - emit.dl > 4000) { emit.dl = Date.now(); emit('download', d.total ? `${T('Downloading')} ${Math.min(99, Math.round(100 * (d.got || 0) / d.total))}%` : T('Downloading'), { phase: 'start' }); }
  });

  window.TribeOfficeOps = { on, emit, recent, classify };
})();

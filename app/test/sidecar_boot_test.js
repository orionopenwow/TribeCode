#!/usr/bin/env node
// The desktop app runs the server as a standalone executable (Node SEA), where the script's own require() can only load
// Node's built-in modules. This builds the same bundle, lays it out like an installed app (ui/, templates/, guide/ next to
// each other) and starts it with that rule enforced: the server must answer /api/health and serve the app.
'use strict';
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const root = path.resolve(__dirname, '..', '..');
execFileSync(process.execPath, [path.join(root, 'scripts', 'bundle-server.js')], { stdio: 'ignore' });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tribe-sidecar-'));
const res = path.join(dir, 'resources'); fs.mkdirSync(res);
fs.cpSync(path.join(root, 'app', 'ui'), path.join(res, 'ui'), { recursive: true });
fs.cpSync(path.join(root, 'templates'), path.join(res, 'templates'), { recursive: true });
const bin = path.join(dir, 'bin'); fs.mkdirSync(bin);
fs.copyFileSync(path.join(root, 'dist', 'tribecode-server.js'), path.join(bin, 'tribecode-server.js'));
fs.writeFileSync(path.join(bin, 'sea.js'), `const Module = require('module'); const core = new Set(Module.builtinModules); const orig = Module._load;
Module._load = function (req, parent, isMain) { if (!isMain && parent && /tribecode-server\\.js$/.test(parent.filename || '') && !core.has(String(req).replace(/^node:/, ''))) throw new Error('standalone server cannot require ' + req); return orig.apply(this, arguments); };
process.argv.splice(1, 1); orig.call(Module, require('path').join(__dirname, 'tribecode-server.js'), module, false);`);
const port = 5790 + Math.floor(Math.random() * 100);
const p = spawn(process.execPath, [path.join(bin, 'sea.js'), 'x', '--port', String(port), '--dir', path.join(dir, 'tribe'), '--ui', path.join(res, 'ui')], { env: { ...process.env, HOME: path.join(dir, 'home'), TRIBECODE_HOME: path.join(dir, 'home', '.tribecode'), TRIBE_DESKTOP_FOLDER: '0', TRIBE_NO_DOWNLOAD: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d);
const get = u => new Promise((ok, no) => http.get(u, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => ok({ code: r.statusCode, body: b })); }).on('error', no));
const done = (code, msg) => { try { p.kill(); } catch {} try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} console.log(msg); process.exit(code); };
p.on('exit', c => done(1, 'FAIL sidecar_boot: the standalone server stopped (exit ' + c + ')\n' + out.slice(-2000)));
(async () => {
  for (let i = 0; i < 60; i++) {
    await new Promise(r => setTimeout(r, 500));
    try { const h = await get(`http://127.0.0.1:${port}/api/health`); if (h.code === 200 && JSON.parse(h.body).ok) { const ui = await get(`http://127.0.0.1:${port}/`); if (ui.code !== 200) return done(1, 'FAIL sidecar_boot: the app page answered ' + ui.code); p.removeAllListeners('exit'); return done(0, 'ok  sidecar_boot: the standalone server starts and serves the app'); } } catch {}
  }
  p.removeAllListeners('exit'); done(1, 'FAIL sidecar_boot: no answer within 30 s\n' + out.slice(-2000));
})();

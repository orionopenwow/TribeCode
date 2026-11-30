#!/usr/bin/env node
// Bundles server/*.js into one CommonJS file (dist/tribecode-server.js) so it can be turned into a
// standalone executable with Node's Single Executable Applications (SEA). Zero dependencies.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const srv = path.join(root, 'server');
const out = path.join(root, 'dist', 'tribecode-server.js');
const version = require(path.join(root, 'app', 'package.json')).version;
const build = require(path.join(root, 'app', 'package.json')).tribeBuild || '';   // fix/p15-updates: the release's build id

const modules = fs.readdirSync(srv).filter(f => f.endsWith('.js'));
// TribeCode's GitHub OAuth App client id (config/github-client-id, public): the standalone server can't read the repo's
// files, so it is baked in here and server/github-auth.js picks it up.
let ghClient = ''; try { ghClient = fs.readFileSync(path.join(root, 'config', 'github-client-id'), 'utf8'); } catch {}
let code = `'use strict';\n// TribeCode server ${version} (bundled)\nprocess.env.TRIBE_VERSION = process.env.TRIBE_VERSION || ${JSON.stringify(version)};\nglobalThis.__TRIBE_BUILD = ${JSON.stringify(build)};\nglobalThis.__TRIBE_GH_CLIENT_ID = ${JSON.stringify(ghClient)};\nconst __mods = {}, __cache = {};\n`;
code += `function __req(name) { if (__cache[name]) return __cache[name].exports; const m = { exports: {} }; __cache[name] = m; __mods[name](m, m.exports, __req2(name)); return m.exports; }\n`;
// Shared code the server takes from app/ui (require('../app/ui/x.js')) and app/package.json goes into the bundle too, as
// 'ui/<name>' and 'app/package.json': inside the desktop app's standalone server, require() can only load Node's own
// modules, so a file outside the bundle made the whole server stop right after starting (fix/p16-sidecar).
code += `function __key(from, n) { if (/^\\.\\.\\/app\\/ui\\//.test(n)) return 'ui/' + n.slice(10).replace(/\\.js$/, ''); if (n === '../app/package.json') return 'app/package.json'; if (/^\\.\\//.test(n)) return (from.startsWith('ui/') ? 'ui/' : '') + n.slice(2).replace(/\\.js$/, ''); return n.replace(/\\.js$/, ''); }\n`;
// anything else: Node's own modules as usual, files on disk (the --ui folder the app ships, the person's own folders)
// through createRequire, which a standalone server is allowed to use
code += `const __disk = (() => { try { return require('node:module').createRequire(process.execPath); } catch { return require; } })();\n`;
code += `const __isCore = n => { try { return require('node:module').isBuiltin(n); } catch { return /^node:/.test(n); } };\n`;
code += `function __req2(from) { return n => { const k = __key(from || '', n); return __mods[k] ? __req(k) : __isCore(n) ? require(n) : __disk(n); }; }\n`;
for (const f of modules) {
  const name = f.replace(/\.js$/, '');
  // Windows checkouts have CRLF line endings: strip the shebang whatever the line ending (a leftover '#!' inside
  // the wrapper function is a syntax error, and the desktop app's server would not start).
  const src = fs.readFileSync(path.join(srv, f), 'utf8').replace(/^\uFEFF?#![^\n]*\n/, '');
  code += `__mods[${JSON.stringify(name)}] = function (module, exports, require) {\n${src}\n};\n`;
}
// the app/ui files the server (and those files) require, found by following the requires
const uiDir = path.join(root, 'app', 'ui'), seen = new Set();
const reqsOf = src => [...src.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)].map(m => m[1]);
const queue = [];
for (const f of modules) for (const r of reqsOf(fs.readFileSync(path.join(srv, f), 'utf8'))) if (/^\.\.\/app\/ui\/[\w.-]+\.js$/.test(r)) queue.push(r.slice(10));
while (queue.length) {
  const f = queue.shift(); if (seen.has(f)) continue; const fp = path.join(uiDir, f); if (!fs.existsSync(fp)) continue; seen.add(f);
  const src = fs.readFileSync(fp, 'utf8').replace(/^\uFEFF?#![^\n]*\n/, '');
  code += `__mods[${JSON.stringify('ui/' + f.replace(/\.js$/, ''))}] = function (module, exports, require) {\n${src}\n};\n`;
  for (const r of reqsOf(src)) if (/^\.\/[\w.-]+\.js$/.test(r)) queue.push(r.slice(2));
}
code += `__mods['app/package.json'] = function (module) { module.exports = ${JSON.stringify(require(path.join(root, 'app', 'package.json')))}; };\n`;
code += `const __main = __req('index');\nif (__main && __main.start) __main.start();\n`;
// Refuse to ship a bundle that doesn't even parse.
try { new (require('node:vm').Script)(code, { filename: 'tribecode-server.js' }); }
catch (e) { console.error('bundle-server: the bundle does not parse:', e.message); process.exit(1); }
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, code);
fs.writeFileSync(path.join(root, 'dist', 'sea-config.json'), JSON.stringify({ main: 'dist/tribecode-server.js', output: 'dist/sea-prep.blob', disableExperimentalSEAWarning: true }, null, 2));
console.log(`bundled ${modules.length} modules + ${seen.size} shared app/ui files -> ${path.relative(root, out)}`);

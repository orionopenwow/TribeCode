#!/usr/bin/env node
// Writes docs/ai/TOOLS.md: every MCP tool an AI helper gets, by feature (feat/agentyoke). It starts a throwaway tribe,
// invites an AI helper with every scope on, reads tools/list and groups the tools with server/agentyoke.js FEATURES;
// the rest go under the scope that gates them (server/inviteagent.js scopeOfTool).
//   node scripts/dev/ai-tools-doc.js
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const ROOT = path.resolve(__dirname, '..', '..');
const { FEATURES } = require(path.join(ROOT, 'server', 'agentyoke.js'));
const IA = require(path.join(ROOT, 'server', 'inviteagent.js'));
const PORT = 7400 + Math.floor(Math.random() * 400);
const B = `http://127.0.0.1:${PORT}`;

const api = async (p, method = 'GET', body, token) => { const r = await fetch(B + '/api' + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }); return r.json(); };
const mcp = async (token, method, params = {}) => (await (await fetch(B + '/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json()).result;

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tribe-tools-'));
  const srv = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js'), '--port', String(PORT), '--dir', path.join(dir, 'tribe'), '--ollama', 'http://localhost:9'], { env: { ...process.env, HOME: dir, TRIBE_TEST: '1', TRIBE_NO_GH: '1', TRIBE_NO_DOWNLOAD: '1' }, stdio: 'ignore' });
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(B + '/api/health'); break; } catch { await new Promise(r => setTimeout(r, 150)); } }
    const host = (await api('/bootstrap', 'POST', { name: 'Doc' })).token;
    const key = (await api('/invite-agent', 'POST', { kind: 'claude', preset: 'own' }, host)).token;
    await mcp(key, 'initialize', { protocolVersion: '2025-06-18' });
    const tools = (await mcp(key, 'tools/list')).tools;
    const desc = Object.fromEntries(tools.map(t => [t.name, String(t.description || '').replace(/\s+/g, ' ').split(/(?<=[.!?])\s/)[0].slice(0, 180)]));
    const LABEL = { general: 'always on', chat: 'Chat', docs: 'Docs and notes', tasks: 'Tasks', files: 'Files and code', website: 'Website, app and motion', approvals: 'Ask for approvals', api: 'any feature, by path' };
    const used = new Set(); const out = [];
    out.push('# Tools for AI helpers, by feature', '', 'Every MCP tool an AI helper gets in a tribe, grouped by what it is for. Made by `node scripts/dev/ai-tools-doc.js`',
      '(do not edit by hand). Each tool runs as the helper, with its person\'s access and never more, and its person\'s switches',
      '(Chat, Docs and notes, Tasks, Files and code, Website, Ask for approvals) turn groups off. Every tool also takes an optional',
      '`project`. The same list, shorter, is `learn_tribecode("tools")`. Why it is built this way: docs/AI-HELPERS-RESEARCH.md.', '');
    for (const f of FEATURES) {
      const have = f.tools.filter(n => desc[n]);
      out.push(`## ${f.title}`, '', f.how, '');
      if (have.length) { have.forEach(n => { out.push(`- \`${n}\` (${LABEL[scope(n)]}): ${desc[n]}`); used.add(n); }); out.push(''); }
    }
    const rest = tools.map(t => t.name).filter(n => !used.has(n));
    const groups = {}; rest.forEach(n => (groups[scope(n)] = groups[scope(n)] || []).push(n));
    out.push('## Everything else, by switch', '');
    for (const k of Object.keys(LABEL)) if (groups[k]) { out.push(`### ${LABEL[k][0].toUpperCase() + LABEL[k].slice(1)}`, ''); groups[k].sort().forEach(n => out.push(`- \`${n}\`: ${desc[n]}`)); out.push(''); }
    out.push(`${tools.length} tools in all.`, '');
    fs.writeFileSync(path.join(ROOT, 'docs', 'ai', 'TOOLS.md'), out.join('\n'));
    console.log(`docs/ai/TOOLS.md: ${tools.length} tools`);
  } finally { srv.kill(); }
})().catch(e => { console.error(e); process.exit(1); });

let ia0 = null;
function scope(n) { if (n === 'tribe_api') return 'api'; const ia = ia0 || (ia0 = IA({ P: { current: () => 'p', defaultId: () => 'p' }, getMembers: () => [], saveMembers() {}, pushPresence() {}, perms: {}, hash: x => x, id: () => '', slug: x => x, str: x => x, endpoints: () => ({}), agentsHub: {}, postChat() {}, sendTo() {}, agentSeen: new Map(), idleMs: 1, publicMember: x => x, docs: {}, store: { readJSON: () => ({}) }, chans: {}, nameOf: x => x })); return ia.scopeOfTool(n) || 'general'; }

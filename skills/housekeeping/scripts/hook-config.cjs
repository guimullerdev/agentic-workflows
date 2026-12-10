#!/usr/bin/env node
// hook-config.cjs: add, remove or show the SessionStart hook that runs git-tidy.sh on new sessions.
//   node hook-config.cjs status|install|uninstall [--settings <file>] [--timeout 45]
// Default settings file: ~/.claude/settings.json (user scope, every project). Keeps every other hook,
// writes a backup next to it before changing anything, and is idempotent.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

const args = process.argv.slice(2);
const cmd = args[0] || 'status';
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 && i + 1 < args.length ? args[i + 1] : d; };
const SETTINGS = opt('--settings', path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json'));
const TIMEOUT = Number(opt('--timeout', '45'));
const MARK = 'housekeeping/scripts/git-tidy.sh';

// Prefer the installed symlink (stable across clones), else this file's own folder.
const installed = path.join(os.homedir(), '.claude', 'skills', 'housekeeping', 'scripts', 'git-tidy.sh');
const script = fs.existsSync(installed) ? installed : path.join(__dirname, 'git-tidy.sh');
const command = `bash '${script.replace(/'/g, "'\\''")}' --hook`;

let settings = {};
if (fs.existsSync(SETTINGS)) {
  try { settings = JSON.parse(fs.readFileSync(SETTINGS, 'utf8')); } catch (e) {
    console.error(`${SETTINGS} is not valid JSON (${e.message}); fix it first, nothing changed`);
    process.exit(1);
  }
}
const groups = (settings.hooks && settings.hooks.SessionStart) || [];
const ours = (g) => (g.hooks || []).some((h) => typeof h.command === 'string' && h.command.includes(MARK));
const present = groups.filter(ours);

if (cmd === 'status') {
  console.log(present.length ? `installed in ${SETTINGS}:\n${JSON.stringify(present, null, 2)}` : `not installed in ${SETTINGS}`);
  process.exit(0);
}
if (cmd !== 'install' && cmd !== 'uninstall') { console.error('usage: hook-config.cjs status|install|uninstall [--settings <file>]'); process.exit(2); }

const rest = groups.filter((g) => !ours(g));
const next = cmd === 'install'
  ? [...rest, { matcher: 'startup', hooks: [{ type: 'command', command, timeout: TIMEOUT }] }]
  : rest;
if (JSON.stringify(next) === JSON.stringify(groups)) { console.log(`nothing to change (${cmd === 'install' ? 'already installed' : 'not installed'})`); process.exit(0); }

settings.hooks = settings.hooks || {};
if (next.length) settings.hooks.SessionStart = next; else delete settings.hooks.SessionStart;
if (!Object.keys(settings.hooks).length) delete settings.hooks;
if (fs.existsSync(SETTINGS)) fs.copyFileSync(SETTINGS, `${SETTINGS}.bak-housekeeping`);
fs.mkdirSync(path.dirname(SETTINGS), { recursive: true });
const tmp = `${SETTINGS}.tmp-housekeeping`;
fs.writeFileSync(tmp, JSON.stringify(settings, null, 2) + '\n');
fs.renameSync(tmp, SETTINGS);
console.log(`${cmd === 'install' ? 'installed' : 'removed'} the SessionStart hook in ${SETTINGS}` +
  (fs.existsSync(`${SETTINGS}.bak-housekeeping`) ? ` (backup: ${SETTINGS}.bak-housekeeping)` : '') +
  (cmd === 'install' ? `\ncommand: ${command}\nIt runs on the next new session.` : ''));

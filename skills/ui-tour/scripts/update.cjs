#!/usr/bin/env node
/*
 * Brings an existing ui-tour/ up to the skill's current template. Overwrites the runtime files only
 * (the previous version of a changed one goes to out/backup-<time>/ as .bak) and adds the missing npm scripts.
 * Never touches ui-tour.config.json, screens.json, routes.json, .env, .auth/ or out/runs/.
 * Usage: node update.cjs --dir <repo>/ui-tour [--dry-run]
 */
'use strict';
const fs = require('fs');
const path = require('path');

const at = process.argv.indexOf('--dir');
const dir = at >= 0 && process.argv[at + 1] ? path.resolve(process.argv[at + 1]) : null;
const dry = process.argv.indexOf('--dry-run') >= 0;
if (!dir || !fs.existsSync(path.join(dir, 'lib.cjs')) || !fs.existsSync(path.join(dir, 'capture.tour.ts'))) {
  console.error('usage: node update.cjs --dir <repo>/ui-tour [--dry-run]   (a folder created by ui-tour setup)');
  process.exit(2);
}
const template = path.join(__dirname, '..', 'template');
const backup = path.join(dir, 'out', 'backup-' + new Date().toISOString().replace(/\D/g, '').slice(0, 14));
const changed = [];
const added = [];

list(template, '').filter(function (f) { return f !== 'package.json'; }).forEach(function (f) {
  const next = fs.readFileSync(path.join(template, f));
  const file = path.join(dir, f);
  const old = fs.existsSync(file) ? fs.readFileSync(file) : null;
  if (old && old.equals(next)) return;
  (old ? changed : added).push(f);
  if (old) write(path.join(backup, f + '.bak'), old);
  write(file, next);
});

const pkgFile = path.join(dir, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
const scripts = JSON.parse(fs.readFileSync(path.join(template, 'package.json'), 'utf8')).scripts;
const missing = Object.keys(scripts).filter(function (k) { return !(pkg.scripts || {})[k]; });
if (missing.length) {
  pkg.scripts = Object.assign({}, pkg.scripts);
  missing.forEach(function (k) { pkg.scripts[k] = scripts[k]; });
  write(pkgFile, JSON.stringify(pkg, null, 2) + '\n');
}

console.log((dry ? 'would update' : 'updated') + ': ' + (changed.join(', ') || 'none') + '\nadded: ' + (added.join(', ') || 'none') +
  '\nnpm scripts added: ' + (missing.join(', ') || 'none') + (changed.length && !dry ? '\nprevious versions: ' + backup : ''));

function write(file, data) { if (dry) return; fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data); }
function list(root, rel) {
  return fs.readdirSync(path.join(root, rel), { withFileTypes: true }).reduce(function (out, e) {
    const f = path.join(rel, e.name);
    if (e.name === 'node_modules' || e.name === 'out' || e.name === '.auth' || e.name === '.env') return out;
    return out.concat(e.isDirectory() ? list(root, f) : [f]);
  }, []);
}

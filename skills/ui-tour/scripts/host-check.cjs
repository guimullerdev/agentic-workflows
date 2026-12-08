#!/usr/bin/env node
/*
 * Reads the repo that will host ui-tour/ (normally the front end) and says, without changing it:
 * how its dev server starts (command, port) and where its proxy sends the API, and whether its
 * TypeScript, ESLint, Jest/Vitest or git would see the ui-tour/ folder. Never reads .env files.
 *
 * Usage: node host-check.cjs --app <repo dir> [--tour ui-tour]
 * Plain CommonJS / ES2018 so it runs on old Node versions.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const args = {};
process.argv.slice(2).forEach(function (a, i, all) { if (/^--/.test(a)) args[a.slice(2)] = all[i + 1] && !/^--/.test(all[i + 1]) ? all[i + 1] : true; });
if (!args.app || args.app === true) { console.error('usage: node host-check.cjs --app <repo dir> [--tour ui-tour]'); process.exit(2); }
const APP = path.resolve(String(args.app));
const TOUR = typeof args.tour === 'string' ? args.tour : 'ui-tour';
const pkg = readJson(path.join(APP, 'package.json')) || {};
const deps = Object.assign({}, pkg.dependencies, pkg.devDependencies);
const scripts = pkg.scripts || {};
const out = [];
const fix = [];

// --- the app ----------------------------------------------------------------------------------
const kind = deps.next ? 'next' : deps.vite ? 'vite' : deps['react-scripts'] ? 'react-scripts' : deps['@angular/core'] ? 'angular'
  : deps['@vue/cli-service'] ? 'vue-cli' : deps['webpack-dev-server'] ? 'webpack' : null;
const ui = ['react', 'vue', '@angular/core', 'svelte', 'solid-js', 'preact'].filter(function (d) { return deps[d]; })
  .map(function (d) { return d + ' ' + String(deps[d]).replace(/^[^\d]*/, ''); });
out.push('app: ' + (pkg.name || path.basename(APP)) + ' · ' + (ui.join(', ') || 'no UI framework in package.json') +
  (kind ? ' · ' + kind : '') + (pkg.type === 'module' ? ' · type: module' : ''));
const major = Number(process.versions.node.split('.')[0]);
out.push('node: ' + process.version + (major >= 18 ? ' (ok for Playwright)' : ' → Playwright needs Node 18 or newer'));

const devName = ['dev', 'start', 'serve'].filter(function (n) { return scripts[n]; })[0];
if (devName) {
  const cmd = scripts[devName];
  const fileText = ['vite.config.ts', 'vite.config.js', 'vite.config.mjs', 'angular.json', 'vue.config.js'].map(function (f) { return readText(path.join(APP, f)) || ''; }).join('\n');
  const m = cmd.match(/(?:--port[= ]|-p\s+|PORT=)(\d{2,5})/) || fileText.match(/\bport\s*:\s*(\d{2,5})/);
  const port = m ? m[1] : { vite: '5173', next: '3000', 'react-scripts': '3000', angular: '4200', 'vue-cli': '8080', webpack: '8080' }[kind] || '3000';
  out.push('dev server: npm run ' + devName + ' (' + cmd + ') · port ' + port + (m ? '' : ' (default, check)'));
  out.push('  local target: { "baseURL": "http://localhost:' + port + '", "webServer": { "command": "npm run ' + devName +
    '", "cwd": "..", "url": "http://localhost:' + port + '" } }');
}
const proxies = [];
if (typeof pkg.proxy === 'string') proxies.push(pkg.proxy + ' (package.json proxy)');
['vite.config.ts', 'vite.config.js', 'vite.config.mjs', 'src/setupProxy.js', 'proxy.conf.json', 'proxy.conf.js', 'next.config.js', 'next.config.mjs', 'vue.config.js', 'webpack.config.js']
  .forEach(function (f) {
    const t = readText(path.join(APP, f));
    if (!t) return;
    const re = /\b(?:target|destination)\s*["']?\s*:\s*["'`]([^"'`]+)["'`]/g;
    let m;
    while ((m = re.exec(t))) proxies.push(m[1] + ' (' + f + ')');
  });
if (proxies.length) out.push('api proxy: ' + proxies.slice(0, 5).join(' · '));

// --- would the host's tools see ui-tour/? ------------------------------------------------------
const tourRe = new RegExp('(^|[/"\'*])' + TOUR.replace(/[-.]/g, '\\$&') + '(/|$|["\'*])');
fs.readdirSync(APP).filter(function (f) { return /^tsconfig.*\.json$/.test(f); }).forEach(function (f) {
  const ts = readJson(path.join(APP, f), true);
  if (!ts) { out.push(f + ': not readable as JSON, check it by hand'); return; }
  const inc = ts.include;
  const sees = inc ? inc.some(function (p) { return /^(\.\/)?(\*\*|\*|\.)($|\/)/.test(p) || tourRe.test(p); }) : !ts.files && !ts.references;
  const excluded = (ts.exclude || []).some(function (p) { return tourRe.test(p); });
  if (!sees || excluded) out.push(f + ': does not see ' + TOUR + '/ (ok)');
  else { out.push(f + ': sees ' + TOUR + '/*.ts' + (inc ? ' (include ' + JSON.stringify(inc) + ')' : ' (no include)') + (ts.extends && !inc ? ', extends ' + ts.extends : ''));
    fix.push('add "' + TOUR + '" to "exclude" in ' + f + ' (else tsc / next build type-checks the tour)'); }
});
const eslintFiles = fs.readdirSync(APP).filter(function (f) { return /^(eslint\.config\.[cm]?[jt]s|\.eslintrc(\.\w+)?)$/.test(f); });
if (eslintFiles.length || pkg.eslintConfig) {
  const lint = Object.keys(scripts).filter(function (n) { return /\beslint\b/.test(scripts[n]); });
  const broad = lint.filter(function (n) { return /\beslint\b[^&|;]*?(\s\.(\s|$)|\s["']?\.\/?["']?(\s|$)|\*\*)/.test(scripts[n]); });
  const ignored = eslintFiles.concat(['.eslintignore']).some(function (f) { return tourRe.test(readText(path.join(APP, f)) || ''); }) ||
    (pkg.eslintIgnore || []).some(function (p) { return tourRe.test(p); });
  if (ignored) out.push('eslint: ignores ' + TOUR + '/ (ok)');
  else if (broad.length) { out.push('eslint: npm run ' + broad[0] + ' (' + scripts[broad[0]] + ') lints ' + TOUR + '/');
    fix.push('add "' + TOUR + '/" to the ESLint ignores (' + (eslintFiles[0] || 'package.json') + ')'); }
  else out.push('eslint: lint scripts point at specific folders, not ' + TOUR + '/ (ok)');
}
const runners = [];
if (pkg.jest || fs.readdirSync(APP).some(function (f) { return /^jest\.config\./.test(f); }) || deps.jest) runners.push('jest');
if (deps.vitest) runners.push('vitest');
if (runners.length) out.push(runners.join(' + ') + ': default patterns (*.test.*, *.spec.*, __tests__/) skip the tour specs (*.tour.ts)' +
  (custom() ? ' · custom pattern in ' + custom() + ': check it does not match ' + TOUR + '/*.tour.ts' : ''));

const top = git(['rev-parse', '--show-toplevel']);
if (top) {
  const rel = path.relative(top, path.join(APP, TOUR, 'x')).split(path.sep).join('/');
  const ignored = git(['check-ignore', '-q', rel], true);
  if (ignored) out.push('git: ' + TOUR + '/ is ignored (ok)');
  else { out.push('git: ' + TOUR + '/ would show up in git status');
    fix.push('keep it local to this clone: add "' + TOUR + '/" to ' + path.join(path.relative(APP, top) || '.', '.git/info/exclude').split(path.sep).join('/') + ' (not committed), or commit it on purpose'); }
}

console.log(out.join('\n'));
console.log(fix.length ? '\nto change in the host (ask the user; this script edits nothing):\n- ' + fix.join('\n- ') : '\nnothing to change in the host');

function custom() {
  const files = ['jest.config.js', 'jest.config.ts', 'jest.config.cjs', 'jest.config.mjs', 'vitest.config.ts', 'vitest.config.js', 'vitest.config.mts', 'vite.config.ts', 'vite.config.js'];
  for (const f of files) { const t = readText(path.join(APP, f)); if (t && /\b(testMatch|testRegex)\b|\btest\s*:\s*\{[\s\S]*?\binclude\s*:/.test(t)) return f; }
  if (pkg.jest && (pkg.jest.testMatch || pkg.jest.testRegex)) return 'package.json';
  return '';
}
function git(a, quiet) {
  try { const r = cp.execFileSync('git', ['-C', APP].concat(a), { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); return quiet ? true : r; }
  catch (e) { return quiet ? false : ''; }
}
function readText(p) { try { return fs.readFileSync(p, 'utf8'); } catch (e) { return null; } }
// tsconfig is JSON with comments and trailing commas.
function readJson(p, loose) {
  const t = readText(p);
  if (t === null) return null;
  try {
    return JSON.parse(loose ? t.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, function (m, s) { return s || ''; }).replace(/,(\s*[}\]])/g, '$1') : t);
  } catch (e) { return null; }
}

#!/usr/bin/env node
/*
 * Static route list of a React front end, for ui-tour: react-router <Route path>, route objects
 * (`path: '...'` in files that import a router), route constants in route/path/url/nav/menu files,
 * and Next.js pages/ and app/ folders. Read-only; facts with file:line, the crawl confirms them.
 *
 * Usage: node routes.cjs --app <front dir> [--out <file.json>]   (prints the JSON without --out)
 * Plain CommonJS / ES2018 so it runs on old Node versions (legacy React 16 projects).
 */
'use strict';
const fs = require('fs');
const path = require('path');

const args = parseArgs(process.argv.slice(2));
if (!args.app || args.app === true) {
  console.error('usage: node routes.cjs --app <front dir> [--out <file.json>]');
  process.exit(2);
}
const APP = path.resolve(String(args.app));
if (!isDir(APP)) { console.error('routes.cjs: not a folder: ' + APP); process.exit(2); }

const SKIP_DIRS = new Set(['node_modules', 'build', 'dist', 'out', 'coverage', '.next', 'storybook-static',
  'public', '__tests__', '__mocks__', 'e2e', 'cypress', 'playwright', 'ui-tour']);
const CODE = /\.(jsx?|tsx?|mjs|cjs)$/;
const TEST = /\.(test|spec|stories)\.[cm]?[jt]sx?$/;
const NOT_SCREEN = /^\/(api|v\d+|graphql|rest|static|assets|img|images|fonts)(\/|$)/;

const found = {};
const counts = { jsx: 0, object: 0, constant: 0, 'next-pages': 0, 'next-app': 0 };

const pkg = readJson(path.join(APP, 'package.json')) || {};
const deps = Object.assign({}, pkg.dependencies, pkg.devDependencies);

walk(APP).forEach(function (abs) {
  const rel = toPosix(path.relative(APP, abs));
  if (TEST.test(rel)) return;
  const text = readText(abs);
  if (text === null) return;
  const importsRouter = /react-router|@reach\/router|wouter|@tanstack\/react-router/.test(text);
  const routeFile = /(route|path|url|nav|menu|link)/i.test(path.basename(rel));
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) continue;
    const at = rel + ':' + (i + 1);
    let m = line.match(/<\w*Route\b[^>]*\bpath\s*=\s*\{?\s*["'`]([^"'`]+)["'`]/);
    if (m) { add(m[1], at, 'jsx', /<(?:Private|Protected|Auth|Guarded)\w*Route\b/.test(line)); continue; }
    if (importsRouter) {
      m = line.match(/^\s*path\s*:\s*["'`]([^"'`]+)["'`]/);
      if (m) { add(m[1], at, 'object', false); continue; }
    }
    if (routeFile) {
      const re = /\b[A-Za-z_$][\w$]*\s*[:=]\s*["'`](\/[^"'`\s]*)["'`]/g;
      let e;
      while ((e = re.exec(line))) {
        if (!NOT_SCREEN.test(e[1]) && e[1].indexOf('${') < 0) add(e[1], at, 'constant', false);
      }
    }
  }
});

if (deps.next) {
  ['pages', 'src/pages'].forEach(function (d) {
    const root = path.join(APP, d);
    if (!isDir(root)) return;
    walk(root).forEach(function (abs) {
      const rel = toPosix(path.relative(root, abs));
      if (!/\.(jsx?|tsx?)$/.test(rel) || /^api\//.test(rel) || /^_/.test(path.basename(rel)) || TEST.test(rel)) return;
      const r = rel.replace(/\.(jsx?|tsx?)$/, '').replace(/(^|\/)index$/, '');
      add('/' + r, d + '/' + rel + ':1', 'next-pages', false);
    });
  });
  ['app', 'src/app'].forEach(function (d) {
    const root = path.join(APP, d);
    if (!isDir(root)) return;
    walk(root).forEach(function (abs) {
      const rel = toPosix(path.relative(root, abs));
      if (!/(^|\/)page\.(jsx?|tsx?)$/.test(rel)) return;
      const segs = rel.split('/').slice(0, -1).filter(function (s) { return !/^\(.*\)$/.test(s) && s.charAt(0) !== '@'; });
      add('/' + segs.join('/'), d + '/' + rel + ':1', 'next-app', false);
    });
  });
}

const routes = Object.keys(found).sort().map(function (k) { return found[k]; });
const result = { app: APP, generatedAt: new Date().toISOString(), count: routes.length, routes: routes };

if (args.out && args.out !== true) {
  const out = path.resolve(String(args.out));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
  const rel = routes.filter(function (r) { return r.relative; }).length;
  const params = routes.filter(function (r) { return !r.relative && /(^|\/)(:|\*|\[)/.test(r.path); }).length;
  console.log('routes: ' + routes.length + ' (' + Object.keys(counts).filter(function (k) { return counts[k]; })
    .map(function (k) { return k + ' ' + counts[k]; }).join(', ') + ') · with params ' + params +
    ' · relative (nested, resolved by the crawl) ' + rel + ' → ' + out);
} else {
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}

function add(p, at, kind, guarded) {
  p = String(p).trim();
  if (!p || /^[a-z]+:/i.test(p) || /\s/.test(p)) return;
  const relative = p.charAt(0) !== '/';
  const norm = relative ? p : (p.length > 1 ? p.replace(/\/+$/, '') : p);
  if (found[norm]) return;
  const r = { path: norm, at: at, kind: kind };
  if (relative) r.relative = true;
  if (guarded) r.guarded = true;
  found[norm] = r;
  counts[kind]++;
}
function walk(dir) {
  const out = [];
  (function rec(d, depth) {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    entries.forEach(function (e) {
      const abs = path.join(d, e.name);
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && e.name.charAt(0) !== '.' && depth < 25) rec(abs, depth + 1); return; }
      if (!e.isFile() || !CODE.test(e.name) || /\.min\.js$/.test(e.name)) return;
      try { if (fs.statSync(abs).size > 1024 * 1024) return; } catch (err) { return; }
      out.push(abs);
    });
  })(dir, 0);
  return out;
}
function toPosix(p) { return p.split(path.sep).join('/'); }
function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } }
function readText(p) { try { return fs.readFileSync(p, 'utf8'); } catch (e) { return null; } }
function readJson(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; } }
function parseArgs(a) {
  const o = {};
  for (let i = 0; i < a.length; i++) {
    if (!/^--/.test(a[i])) continue;
    const k = a[i].slice(2);
    if (i + 1 < a.length && !/^--/.test(a[i + 1])) { o[k] = a[i + 1]; i++; } else o[k] = true;
  }
  return o;
}

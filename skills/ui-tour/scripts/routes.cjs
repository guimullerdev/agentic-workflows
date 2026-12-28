#!/usr/bin/env node
/*
 * Static route list of a React front end, for ui-tour: react-router <Route path> and route objects
 * (`path: '...'` in files that import a router), nested ones joined to their parents, route constants in route/path/url/nav/menu files,
 * and Next.js pages/ and app/ folders. Then the unit tests and stories: the URLs a screen is
 * rendered at (initialEntries, history.push, { route: '/x' }), its headings and the API calls they
 * mock (msw, axios-mock-adapter, fetch-mock, nock), linked to a route by URL or by the page
 * component they import. Read-only; facts with file:line, the crawl confirms them.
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
// Tests live in __tests__ too; e2e suites are another project's business.
const TEST_SKIP_DIRS = new Set(['node_modules', 'build', 'dist', 'out', 'coverage', '.next', 'storybook-static',
  'public', 'e2e', 'cypress', 'playwright', 'ui-tour']);
const IN_TESTS = /(^|\/)__tests__\//;
const WRAPPER = /(Require|Private|Protected|Guard|Auth|Suspense|Boundary|Provider|Layout|Outlet|Navigate)/;

const found = {};
const counts = { jsx: 0, object: 0, constant: 0, 'next-pages': 0, 'next-app': 0 };

const pkg = readJson(path.join(APP, 'package.json')) || {};
const deps = Object.assign({}, pkg.dependencies, pkg.devDependencies);

walk(APP, SKIP_DIRS).forEach(function (abs) {
  const rel = toPosix(path.relative(APP, abs));
  if (TEST.test(rel)) return;
  const text = readText(abs);
  if (text === null) return;
  const importsRouter = /react-router|@reach\/router|wouter|@tanstack\/react-router/.test(text);
  const routeFile = /(route|path|url|nav|menu|link)/i.test(path.basename(rel));
  const lines = text.split(/\r?\n/);
  jsxRoutes(text).forEach(function (n) { add(n.path, rel + ':' + n.line, 'jsx', n.guarded, componentIn(n.attrs)); });
  if (importsRouter) objectRoutes(text).forEach(function (n) { add(n.path, rel + ':' + n.line, 'object', false, componentIn(n.attrs)); });
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) continue;
    const at = rel + ':' + (i + 1);
    if (/<\w*Route\b/.test(line) || (importsRouter && /\bpath\s*:\s*["'`]/.test(line))) continue;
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
    walk(root, SKIP_DIRS).forEach(function (abs) {
      const rel = toPosix(path.relative(root, abs));
      if (!/\.(jsx?|tsx?)$/.test(rel) || /^api\//.test(rel) || /^_/.test(path.basename(rel)) || TEST.test(rel)) return;
      const r = rel.replace(/\.(jsx?|tsx?)$/, '').replace(/(^|\/)index$/, '');
      add('/' + r, d + '/' + rel + ':1', 'next-pages', false);
      if (found[norm('/' + r)]) found[norm('/' + r)].file = (d + '/' + rel).replace(/\.(jsx?|tsx?)$/, '');
    });
  });
  ['app', 'src/app'].forEach(function (d) {
    const root = path.join(APP, d);
    if (!isDir(root)) return;
    walk(root, SKIP_DIRS).forEach(function (abs) {
      const rel = toPosix(path.relative(root, abs));
      if (!/(^|\/)page\.(jsx?|tsx?)$/.test(rel)) return;
      const segs = rel.split('/').slice(0, -1).filter(function (s) { return !/^\(.*\)$/.test(s) && s.charAt(0) !== '@'; });
      add('/' + segs.join('/'), d + '/' + rel + ':1', 'next-app', false);
      if (found[norm('/' + segs.join('/'))]) found[norm('/' + segs.join('/'))].file = (d + '/' + rel).replace(/\.(jsx?|tsx?)$/, '');
    });
  });
}

const tests = readTests();

const routes = Object.keys(found).sort().map(function (k) { return found[k]; });
const result = { app: APP, generatedAt: new Date().toISOString(), count: routes.length, tests: tests, routes: routes };

if (args.out && args.out !== true) {
  const out = path.resolve(String(args.out));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
  const rel = routes.filter(function (r) { return r.relative; }).length;
  const params = routes.filter(function (r) { return !r.relative && /(^|\/)(:|\*|\[)/.test(r.path); }).length;
  console.log('routes: ' + routes.length + ' (' + Object.keys(counts).filter(function (k) { return counts[k]; })
    .map(function (k) { return k + ' ' + counts[k]; }).join(', ') + ') · with params ' + params +
    ' · relative (nested, resolved by the crawl) ' + rel + ' · unit tests: ' + tests.files + ' files, ' + tests.linked +
    ' linked to a route, ' + tests.examples + ' example URLs, ' + tests.api + ' mocked API calls → ' + out);
} else {
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}

function norm(p) { return p.charAt(0) !== '/' ? p : (p.length > 1 ? p.replace(/\/+$/, '') : p); }
function add(p, at, kind, guarded, component) {
  p = String(p).trim();
  if (!p || /^[a-z]+:/i.test(p) || /\s/.test(p)) return;
  const relative = p.charAt(0) !== '/';
  const key = norm(p);
  if (found[key]) { if (component && !found[key].component) found[key].component = component; return; }
  const r = { path: key, at: at, kind: kind };
  if (relative) r.relative = true;
  if (guarded) r.guarded = true;
  if (component) r.component = component;
  found[key] = r;
  counts[kind] = (counts[kind] || 0) + 1;
}
// <Route> tags as a tree, so a tag split over several lines counts and a nested path gets its parents'.
function jsxRoutes(source) {
  const blank = function (c) { return c.replace(/[^\n]/g, ' '); };
  const text = source.replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, blank).replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, blank).replace(/^[ \t]*\/\/.*$/gm, blank);
  const nodes = [];
  const stack = [];
  const re = /<(\/?)(\w*Route)\b/g;
  let m;
  while ((m = re.exec(text))) {
    if (m[1]) {
      const at = stack.map(function (n) { return n.tag; }).lastIndexOf(m[2]);
      if (at >= 0) stack.length = at;
      continue;
    }
    // End of the tag: the first ">" outside braces and strings.
    const from = re.lastIndex;
    let i = from;
    let depth = 0;
    let quote = '';
    let top = ''; // the attributes, with whatever is inside braces blanked unless it belongs to path=
    let keep = false;
    for (; i < text.length; i++) {
      const ch = text[i];
      if (quote) { if (ch === quote || (ch === '\n' && quote !== '`')) quote = ''; }
      else if (ch === '"' || ch === '`' || ch === "'") quote = ch;
      else if (ch === '{') { if (!depth) keep = /\bpath\s*=\s*$/.test(top); depth++; }
      else if (ch === '}') depth--;
      else if (ch === '>' && !depth) break;
      top += depth && !keep ? ' ' : ch;
    }
    const node = { tag: m[2], parent: stack[stack.length - 1] || null, paths: [], attrs: text.slice(from, i),
      line: text.slice(0, m.index).split('\n').length, guarded: /^(Private|Protected|Auth|Guarded)/.test(m[2]) };
    const p = top.match(/(?:^|\s)path\s*=\s*(?:(["'])(.*?)\1|\{([^}]*)\})/);
    if (p) node.paths = p[1] ? [p[2]] : (p[3].match(/(["'`])[^"'`]*\1/g) || []).map(function (x) { return x.slice(1, -1); });
    nodes.push(node);
    if (text[i - 1] !== '/') stack.push(node);
  }
  return fullPaths(nodes);
}
// Route objects ({ path, children: [{ path }] }) as a tree of braces.
function objectRoutes(text) {
  const nodes = [];
  const stack = [];
  const key = /path\s*:\s*(["'`])([^"'`\n]*)\1/y;
  let line = 1;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\n') line++;
    else if (ch === '/' && text[i + 1] === '/') { while (i + 1 < text.length && text[i + 1] !== '\n') i++; }
    else if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end < 0 ? text.length : end + 1;
      line += text.slice(i, stop).split('\n').length - 1;
      i = stop;
    }
    else if (ch === '{') { const n = { parent: stack[stack.length - 1] || null, paths: [], line: line }; nodes.push(n); stack.push(n); }
    else if (ch === '}') stack.pop();
    else if (ch === 'p' && stack.length && !/[\w$.]/.test(text[i - 1] || '')) {
      key.lastIndex = i;
      const m = key.exec(text);
      if (m) { const n = stack[stack.length - 1]; n.paths = [m[2]]; n.line = line; n.attrs = text.slice(key.lastIndex, key.lastIndex + 300).split(/\bpath\s*:/)[0]; i = key.lastIndex - 1; }
    } else if (ch === '"' || ch === "'" || ch === '`') {
      for (i++; i < text.length && text[i] !== ch; i++) {
        if (text[i] === '\\') i++;
        else if (text[i] === '\n') { line++; if (ch !== '`') break; }
      }
    }
  }
  return fullPaths(nodes);
}
function fullPaths(nodes) {
  const out = [];
  nodes.forEach(function (n) {
    n.paths.forEach(function (own) {
      if (!own || own.indexOf('${') >= 0) return;
      let p = own;
      let up = n.parent;
      if (own === '*' && up) return; // the "not found" child of a layout
      while (up && p.charAt(0) !== '/') {
        const base = (up.paths[0] || '').replace(/\/?\*?$/, '');
        if (up.paths[0] === '/') p = '/' + p;
        else if (base) p = base + '/' + p;
        up = up.parent;
      }
      out.push({ path: p, line: n.line, guarded: n.guarded, attrs: n.attrs || '' });
    });
  });
  return out;
}
// The page component of a route: element={<Users />}, component={Users}, element: <Users />.
// Guards and layouts around it are skipped.
function componentIn(window) {
  const el = window.match(/\belement\s*[=:]\s*\{?([\s\S]*)/);
  if (el) {
    const tags = (el[1].match(/<\s*([A-Z][\w.]*)/g) || []).map(function (t) { return t.replace(/<\s*/, ''); });
    const page = tags.filter(function (t) { return !WRAPPER.test(t); })[0] || tags[0];
    if (page) return page;
  }
  const c = window.match(/\b(?:component|Component)\s*[=:]\s*\{?\s*([A-Z][\w.]*)/);
  return c ? c[1] : null;
}

// --- unit tests and stories ----------------------------------------------------------------------

function readTests() {
  const stats = { files: 0, linked: 0, examples: 0, api: 0 };
  const files = [];
  walk(APP, TEST_SKIP_DIRS).forEach(function (abs) {
    const rel = toPosix(path.relative(APP, abs));
    if (!TEST.test(rel) && !IN_TESTS.test(rel)) return;
    const text = readText(abs);
    if (text === null) return;
    stats.files++;
    files.push(readTest(rel, text));
  });
  const patterns = Object.keys(found).map(function (k) { return found[k]; }).filter(function (r) { return !r.relative; });
  const linked = {};
  files.forEach(function (f) {
    const hit = {};
    f.examples.forEach(function (e) {
      let r = bestRoute(e.path.replace(/[?#].*$/, ''), patterns);
      if (!r) {
        add(generalize(e.path.replace(/[?#].*$/, '')), e.at, 'test', false);
        r = found[norm(generalize(e.path.replace(/[?#].*$/, '')))];
        if (r) patterns.push(r);
      }
      if (!r) return;
      push(r, 'examples', e, 5, function (x) { return x.path === e.path; });
      hit[r.path] = r;
    });
    patterns.forEach(function (r) {
      if (r.component && f.components.indexOf(r.component) >= 0) hit[r.path] = r;
      if (r.file && f.modules.indexOf(r.file) >= 0) hit[r.path] = r;
    });
    Object.keys(hit).forEach(function (k) {
      const r = hit[k];
      push(r, 'tests', f.file, 10);
      f.api.forEach(function (a) { push(r, 'api', a, 30); });
      f.headings.forEach(function (h) { push(r, 'headings', h, 3); });
      linked[f.file] = true;
    });
    stats.examples += f.examples.length;
    stats.api += f.api.length;
  });
  stats.linked = Object.keys(linked).length;
  return stats;
}

function readTest(rel, text) {
  const f = { file: rel, examples: [], api: [], headings: [], components: [], modules: [] };
  const lineAt = function (index) { return rel + ':' + (text.slice(0, index).split('\n').length); };
  const example = function (p, index) {
    p = String(p).replace(/\$\{[^}]*\}/g, '');
    if (p.charAt(0) !== '/' || /[:*[\]]/.test(p.replace(/[?#].*$/, '')) || NOT_SCREEN.test(p)) return;
    if (!f.examples.some(function (e) { return e.path === p; })) f.examples.push({ path: p, at: lineAt(index) });
  };
  let m;
  // <MemoryRouter initialEntries={['/users/1']}>, createMemoryRouter(routes, { initialEntries: [...] })
  const entries = /initialEntries\s*[=:]\s*\{?\s*\[([\s\S]*?)\]/g;
  while ((m = entries.exec(text))) {
    const strs = /["'`](\/[^"'`\s]*)["'`]/g;
    let s;
    while ((s = strs.exec(m[1]))) example(s[1], m.index);
  }
  // render helpers and mocked routers: { route: '/x' }, location="/x", pathname/asPath: '/x'
  const keyed = /\b(?:route|initialRoute|initialPath|initialUrl|initialEntry|pathname|asPath|location|url|path)\s*[:=]\s*\{?\s*["'`](\/[^"'`\s]*)["'`]/g;
  while ((m = keyed.exec(text))) example(m[1], m.index);
  // history.push('/x'), router.push('/x'), navigate('/x'), pushState(..., '/x') before the render.
  // Not expect(navigate).toHaveBeenCalledWith('/x'): that is where the screen leads, not where it is.
  const calls = /\b(?:push|replace|navigate|redirect|setCurrentUrl)\s*\(\s*["'`](\/[^"'`\s]*)["'`]/g;
  while ((m = calls.exec(text))) example(m[1], m.index);
  const state = /\b(?:push|replace)State\s*\([^)]*?["'`](\/[^"'`\s]*)["'`]\s*\)/g;
  while ((m = state.exec(text))) example(m[1], m.index);

  const api = function (method, url) {
    url = String(url).replace(/^\*/, '').replace(/^https?:\/\/[^/]+/, '').replace(/\$\{[^}]*\}/g, '');
    if (!url) return;
    const a = method.toUpperCase() + ' ' + url;
    if (f.api.indexOf(a) < 0) f.api.push(a);
  };
  const msw = /\b(?:rest|http)\.(get|post|put|patch|delete|all|head|options)\s*\(\s*["'`]([^"'`]+)["'`]/g;
  while ((m = msw.exec(text))) api(m[1], m[2]);
  const gql = /\bgraphql\.(query|mutation)\s*\(\s*["'`]([^"'`]+)["'`]/g;
  while ((m = gql.exec(text))) api('GQL ' + m[1], m[2]);
  const adapter = /\bon(Get|Post|Put|Patch|Delete|Any)\s*\(\s*["'`]([^"'`]+)["'`]/g;
  while ((m = adapter.exec(text))) api(m[1], m[2]);
  const fm = /\bfetchMock\.(get|post|put|patch|delete|mock)\w*\s*\(\s*["'`]([^"'`]+)["'`]/g;
  while ((m = fm.exec(text))) api(m[1] === 'mock' ? 'ANY' : m[1], m[2]);
  if (/\bnock\s*\(/.test(text)) {
    const nk = /\.(get|post|put|patch|delete)\s*\(\s*["'`](\/[^"'`]*)["'`]/g;
    while ((m = nk.exec(text))) api(m[1], m[2]);
  }

  const heading = /\b(?:get|find|query)(?:All)?ByRole\(\s*["'`]heading["'`]\s*,\s*\{[^}]*?\bname\s*:\s*(?:["'`]([^"'`]+)["'`]|\/([^/\n]+)\/[a-z]*)/g;
  while ((m = heading.exec(text))) {
    const h = m[1] || (m[2] && !/[\\^$*+?()[\]{}|]/.test(m[2]) ? m[2] : ''); // a regex with operators is no name
    if (h && f.headings.indexOf(h) < 0) f.headings.push(h);
  }

  // Page components the test imports (relative or aliased paths), for routes without an example URL.
  const dir = path.posix.dirname(rel);
  const imp = /import\s+(?:([A-Z][\w$]*)\s*,?\s*)?(?:\{([^}]*)\})?\s*from\s*["']([^"']+)["']/g;
  while ((m = imp.exec(text))) {
    const mod = m[3];
    if (!/^(\.|@\/|~\/|src\/)/.test(mod)) continue;
    if (m[1]) f.components.push(m[1]);
    (m[2] || '').split(',').forEach(function (n) { n = n.trim().split(/\s+as\s+/).pop(); if (/^[A-Z]/.test(n)) f.components.push(n); });
    const base = mod.charAt(0) === '.' ? path.posix.normalize(dir + '/' + mod) : mod.replace(/^(@|~)\//, 'src/');
    f.modules.push(base.replace(/\.(jsx?|tsx?)$/, ''), base.replace(/\.(jsx?|tsx?)$/, '') + '/index');
  }
  return f;
}

function push(r, key, value, max, same) {
  const list = r[key] || (r[key] = []);
  if (list.length >= max) return;
  if (list.some(function (x) { return same ? same(x) : x === value; })) return;
  list.push(value);
}
// Most specific route whose pattern matches the URL; catch-alls and all-param patterns are skipped.
function bestRoute(url, routes) {
  let best = null;
  let score = -1;
  routes.forEach(function (r) {
    const segs = r.path.split('/').filter(Boolean);
    const lit = segs.filter(function (s) { return !/^(:|\*|\[)/.test(s); }).length;
    if (!lit && r.path !== '/') return;
    if (!toRegex(r.path).test(url)) return;
    const sc = lit * 100 + segs.length;
    if (sc > score) { best = r; score = sc; }
  });
  return best;
}
function toRegex(p) {
  const body = p.split('/').filter(Boolean).map(function (s) {
    if (s.charAt(0) === ':') return s.slice(-1) === '?' ? '(?:/[^/]+)?' : '/[^/]+';
    if (s === '*' || /^\[\[?\.{3}/.test(s)) return '(?:/.*)?';
    if (/^\[.+\]$/.test(s)) return '/[^/]+';
    return '/' + s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('');
  return new RegExp('^' + (body || '/') + '/?$');
}
function generalize(route) {
  return '/' + route.split('/').filter(Boolean).map(function (s) {
    if (/^\d+$/.test(s) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s) ||
      /^[0-9a-f]{16,}$/i.test(s) || (/\d/.test(s) && /^[\w-]{12,}$/.test(s))) return ':id';
    return s;
  }).join('/');
}

function walk(dir, skip) {
  const out = [];
  (function rec(d, depth) {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    entries.forEach(function (e) {
      const abs = path.join(d, e.name);
      if (e.isDirectory()) { if (!skip.has(e.name) && e.name.charAt(0) !== '.' && depth < 25) rec(abs, depth + 1); return; }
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

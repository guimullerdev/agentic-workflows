/*
 * ui-tour runtime: config, login helpers, routes, readiness and output paths.
 * Plain CommonJS so playwright.config.ts and the specs can import it in CommonJS and ESM projects
 * alike, and so __dirname always points at this folder.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const DIR = __dirname;
const OUT = path.join(DIR, 'out');

const DEFAULTS = {
  targets: {},
  defaultTarget: null,
  auth: { mode: 'none' },
  viewports: [{ name: 'desktop', width: 1440, height: 900 }],
  crawl: { start: ['/'], viewport: null, maxPages: 80, maxDepth: 4, perPattern: 1, include: [], exclude: [] },
  ready: { networkIdleMs: 8000, selector: null, hidden: ["[aria-busy='true']"], hiddenTimeoutMs: 15000, settleMs: 500, timeoutMs: 30000 },
  devices: {},
  mask: [],
  fullPage: true,
  freezeTime: null,
  workers: 2,
  keepRuns: 5,
  channel: null,
  lang: 'en',
  name: '',
  maxShotHeight: 4096,
  figma: {}
};

// Never followed by the crawl: session-ending or destructive-looking links and file downloads.
const SAFE_EXCLUDE = [
  '(^|[/#?&=_.-])(logout|log-out|signout|sign-out|sair|delete|excluir|remove|remover|destroy|apagar)([/?#&=_.-]|$)',
  '\\.(pdf|zip|csv|xlsx?|docx?|pptx?|png|jpe?g|gif|svg|mp4)([?#]|$)'
];

let cached = null;

function config() {
  if (cached) return cached;
  loadEnv();
  const file = path.join(DIR, 'ui-tour.config.json');
  const raw = readJson(file, null);
  if (!raw) throw new Error('ui-tour: ' + file + ' is missing or not valid JSON');
  const c = Object.assign({}, DEFAULTS, raw);
  ['auth', 'crawl', 'ready'].forEach(function (k) { c[k] = Object.assign({}, DEFAULTS[k], raw[k]); });
  const names = Object.keys(c.targets || {});
  const name = process.env.UI_TOUR_TARGET || c.defaultTarget || names[0] || 'default';
  let t = c.targets ? c.targets[name] : null;
  if (typeof t === 'string') t = { baseURL: t };
  t = Object.assign({}, t);
  if (process.env.UI_TOUR_BASE_URL) t.baseURL = process.env.UI_TOUR_BASE_URL;
  if (!t.baseURL) throw new Error('ui-tour: target "' + name + '" has no baseURL (targets: ' + (names.join(', ') || 'none') + ')');
  c.target = { name: name, baseURL: String(t.baseURL).replace(/\/+$/, ''), webServer: t.webServer || null };
  c.origin = new URL(c.target.baseURL).origin;
  c.channel = process.env.UI_TOUR_CHANNEL || c.channel || null;
  cached = c;
  return c;
}

// Minimal .env reader (no dependency, old Node): KEY=value, quotes, comments. The shell wins.
function loadEnv() {
  const text = readText(path.join(DIR, '.env'));
  if (text === null) return;
  text.split(/\r?\n/).forEach(function (line) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m || process.env[m[1]] !== undefined) return;
    let v = m[2].trim();
    if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1); else v = v.replace(/\s+#.*$/, '');
    process.env[m[1]] = v;
  });
}

// UI_TOUR_<TARGET>_<KEY> wins over UI_TOUR_<KEY>. Values are never logged.
function secret(key) {
  const t = config().target.name.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  return process.env['UI_TOUR_' + t + '_' + key] || process.env['UI_TOUR_' + key] || '';
}

function statePath() { return path.join(DIR, '.auth', slug(config().target.name) + '.json'); }
// sessionStorage is not part of Playwright's storageState: kept next to it, for apps with the token there.
function sessionPath() { return statePath().replace(/\.json$/, '.session.json'); }

async function saveSession(context, page) {
  fs.mkdirSync(path.dirname(statePath()), { recursive: true });
  await context.storageState({ path: statePath() });
  const s = await page.evaluate(function () { return { origin: location.origin, items: Object.assign({}, sessionStorage) }; }).catch(function () { return null; });
  if (s && s.origin === config().origin && Object.keys(s.items).length) writeJson(sessionPath(), s);
  else fs.rmSync(sessionPath(), { force: true });
}
async function restoreSession(context) {
  const s = readJson(sessionPath(), null);
  if (!s) return;
  await context.addInitScript(function (saved) {
    if (location.origin !== saved.origin) return;
    Object.keys(saved.items).forEach(function (k) { if (sessionStorage.getItem(k) === null) sessionStorage.setItem(k, saved.items[k]); });
  }, s);
}

// --- devices ----------------------------------------------------------------------------------
// Which devices a screen exists on: its own `device` in screens.json, else the `devices` rules of the
// config (regexes on the route), else both.

const DEVICES = ['auto', 'both', 'desktop', 'mobile'];
function viewportDevice(v) { return v.device || (v.mobile ? 'mobile' : 'desktop'); }
function deviceOf(s, cfg) {
  if (s.device && s.device !== 'auto' && DEVICES.indexOf(s.device) >= 0) return s.device;
  const rules = (cfg || config()).devices || {};
  const hit = ['desktop', 'mobile'].filter(function (d) {
    return (rules[d] || []).some(function (r) { return new RegExp(r, 'i').test(s.pattern || s.path || ''); });
  });
  return hit.length === 1 ? hit[0] : 'both';
}
function deviceMap(list, cfg) {
  const out = {};
  (list || []).forEach(function (s) { out[s.id] = deviceOf(s, cfg); });
  return out;
}
function onDevice(device, v) { return device === 'both' || device === viewportDevice(v); }

function webServer() {
  const ws = config().target.webServer;
  if (!ws) return undefined;
  const out = {
    command: ws.command,
    cwd: ws.cwd ? path.resolve(DIR, ws.cwd) : undefined,
    reuseExistingServer: ws.reuseExistingServer !== false,
    timeout: ws.timeoutMs || 180000,
    env: ws.env,
    stdout: 'ignore',
    stderr: 'pipe'
  };
  if (ws.port && !ws.url) out.port = ws.port; else out.url = ws.url || config().target.baseURL;
  return out;
}

// Playwright selector, or the shortcuts label=…, placeholder=…, testid=…
function locate(page, spec) {
  const s = String(spec);
  const m = s.match(/^(label|placeholder|testid)=(.+)$/);
  if (!m) return page.locator(s);
  if (m[1] === 'label') return page.getByLabel(m[2]);
  if (m[1] === 'placeholder') return page.getByPlaceholder(m[2]);
  return page.getByTestId(m[2]);
}

function parseCookieHeader(raw) {
  return String(raw).split(';').map(function (p) { return p.trim(); }).filter(Boolean).map(function (p) {
    const i = p.indexOf('=');
    return i < 0 ? null : { name: p.slice(0, i).trim(), value: p.slice(i + 1).trim() };
  }).filter(Boolean);
}

function fillSecrets(value, user, password) {
  if (typeof value === 'string') return value === '$USER' ? user : value === '$PASSWORD' ? password : value;
  if (Array.isArray(value)) return value.map(function (v) { return fillSecrets(v, user, password); });
  if (value && typeof value === 'object') {
    const o = {};
    Object.keys(value).forEach(function (k) { o[k] = fillSecrets(value[k], user, password); });
    return o;
  }
  return value;
}

// --- routes ---------------------------------------------------------------------------------

function trimSlash(p) { return p.length > 1 ? p.replace(/\/+$/, '') : p; }

// route = what the router sees (hash routers: the part after #/); path = what goto() needs.
function parseUrl(href) {
  const u = new URL(href);
  const h = u.hash.match(/^#!?(\/[^?]*)(\?.*)?$/);
  if (h) {
    const route = trimSlash(h[1]);
    const p = u.pathname + u.search + '#' + route + (h[2] || '');
    return { origin: u.origin, route: route, path: p, key: p, hash: true };
  }
  const route = trimSlash(u.pathname);
  return { origin: u.origin, route: route, path: u.pathname + u.search, key: route + u.search, hash: false };
}

function whereAmI(href) {
  const c = config();
  const p = parseUrl(href);
  const offApp = p.origin !== c.origin;
  const lp = c.auth.loginPath ? trimSlash(String(c.auth.loginPath)) : null;
  const onLogin = !offApp && !!lp && (p.route === lp || p.route.indexOf(lp + '/') === 0);
  return { route: p.route, path: p.path, offApp: offApp, onLogin: onLogin, display: offApp ? p.origin + new URL(href).pathname : p.route };
}

function isLoginRoute(route) {
  const lp = config().auth.loginPath;
  return !!lp && trimSlash(route) === trimSlash(String(lp));
}

function excluded(p) {
  return SAFE_EXCLUDE.concat(config().crawl.exclude || []).some(function (s) { return new RegExp(s, 'i').test(p); });
}

function included(p) {
  const inc = config().crawl.include || [];
  return !inc.length || inc.some(function (s) { return new RegExp(s, 'i').test(p); });
}

function hasParams(pattern) { return /(^|\/)(:|\*|\[)/.test(pattern); }

function literalCount(pattern) {
  return pattern.split('/').filter(function (s) { return s && !/^[:*[]/.test(s); }).length;
}

function patternRegex(pattern) {
  let re = '^';
  pattern.split('/').filter(Boolean).forEach(function (s) {
    if (s === '*' || /^\[\[?\.\.\./.test(s) || /^:\w+\*$/.test(s)) { re += '(?:/.*)?'; return; }
    if (/^:\w+\?$/.test(s) || /^\[\[\w+\]\]$/.test(s)) { re += '(?:/[^/]+)?'; return; }
    if (/^:\w+$/.test(s) || /^\[\w+\]$/.test(s)) { re += '/[^/]+'; return; }
    re += '/' + s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  });
  return new RegExp(re + '/?$', 'i');
}

// Numeric, UUID, long hex and long id-like segments become :id.
function generalize(route) {
  const segs = route.split('/').filter(Boolean).map(function (s) {
    if (/^\d+$/.test(s) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s) ||
      /^[0-9a-f]{16,}$/i.test(s) || (/\d/.test(s) && /^[\w-]{12,}$/.test(s))) return ':id';
    return s;
  });
  return '/' + segs.join('/');
}

function staticRoutes() {
  const r = readJson(path.join(DIR, 'routes.json'), null);
  return r && Array.isArray(r.routes) ? r.routes : [];
}

// Most specific static pattern that matches; catch-alls and all-param patterns are ignored.
function patternOf(route, statics) {
  let best = null;
  let bestScore = -1;
  (statics || []).forEach(function (r) {
    if (r.relative) return;
    const lit = literalCount(r.path);
    if (!lit && r.path !== '/') return;
    if (!patternRegex(r.path).test(route)) return;
    const score = lit * 100 + r.path.split('/').filter(Boolean).length;
    if (score > bestScore) { best = r.path; bestScore = score; }
  });
  return best || generalize(route);
}

function slug(p) {
  const s = String(p).toLowerCase().replace(/\[\[?\.{3}(\w+)\]?\]/g, '$1').replace(/[:[\]*?]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return s || 'home';
}

function screens() {
  const s = readJson(path.join(DIR, 'screens.json'), null);
  if (Array.isArray(s)) return s;
  return s && Array.isArray(s.screens) ? s.screens : null;
}

// Existing entries stay as they are (your edits win); new patterns are appended.
// Route hints from routes.json: a heading a unit test looks for, else the page component's name.
function humanize(component) {
  const base = String(component).split('.').pop().replace(/(Page|Screen|View|Container|Route)$/, '') || String(component);
  return base.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(' ').map(function (w, i) { return i ? w.toLowerCase() : w; }).join(' ');
}

function mergeScreens(existing, visited, statics, hashMode, lost) {
  const hints = {};
  (statics || []).forEach(function (r) { hints[r.path] = r; });
  function nameHint(pattern) {
    const r = hints[pattern];
    if (!r) return '';
    if (r.headings && r.headings.length) return r.headings[0];
    return r.component ? humanize(r.component) : '';
  }
  const out = (existing || []).map(function (s) { return Object.assign({}, s); });
  const byPattern = {};
  const ids = {};
  out.forEach(function (s) { byPattern[s.pattern] = s; ids[s.id] = true; });
  function uniqueId(base) { let id = base; let n = 2; while (ids[id]) id = base + '-' + n++; ids[id] = true; return id; }
  const added = [];
  const staticOnly = [];
  const needsParam = [];
  const fromTests = [];
  const seen = {};
  visited.forEach(function (v) {
    seen[v.pattern] = true;
    if (byPattern[v.pattern]) return;
    const s = { id: uniqueId(slug(v.pattern)), name: v.heading || nameHint(v.pattern), path: v.path, pattern: v.pattern, device: 'auto', source: 'crawl', skip: false, note: '' };
    out.push(s); byPattern[v.pattern] = s; added.push(s);
  });
  // Linked, but ended on the login page: captured too, so the gallery shows it.
  (lost || []).forEach(function (l) {
    seen[l.pattern] = true;
    if (byPattern[l.pattern]) return;
    const s = { id: uniqueId(slug(l.pattern)), name: nameHint(l.pattern), path: l.path, pattern: l.pattern, device: 'auto', source: 'crawl', skip: false,
      note: 'redirected to ' + l.display + ' during discover (no permission for the test user?)' };
    out.push(s); byPattern[l.pattern] = s; added.push(s);
  });
  (statics || []).forEach(function (r) {
    if (r.relative) return;
    const prev = byPattern[r.path];
    if (prev) {
      // A needs-param entry nobody has filled yet takes a URL from the unit tests.
      const e = r.examples && r.examples[0];
      if (e && prev.source === 'static' && !prev.path && /^needs param/.test(prev.note || '')) {
        prev.path = hashMode ? '/#' + e.path : e.path;
        prev.skip = false;
        prev.note = 'path from a unit test (' + e.at + '): its data may not exist on this target';
        fromTests.push(prev);
      }
      return;
    }
    if (!literalCount(r.path) && r.path !== '/') return;
    // "/admin/*" only says it has nested routes: the screen itself is /admin.
    const bare = r.path.replace(/(.)\/\*$/, '$1');
    const params = hasParams(bare);
    const excl = !params && excluded(r.path);
    const login = isLoginRoute(r.path);
    // A URL a unit test renders the screen at fills the params; its ids are test data.
    const ex = params && r.examples && r.examples[0];
    const note = ex ? 'path from a unit test (' + ex.at + '): its data may not exist on this target'
      : params ? 'needs param: put a real URL in path, then skip: false'
        : login ? 'login page (the tour runs logged in)'
          : excl ? 'excluded by crawl.exclude'
            : r.kind === 'test' ? 'only in a unit test or story, not linked from any page the crawl reached'
              : 'in the source, not linked from any page the crawl reached';
    const p = ex ? ex.path : params ? '' : bare;
    const s = { id: uniqueId(slug(r.path)), name: nameHint(r.path), path: p && hashMode ? '/#' + p : p, pattern: r.path, device: 'auto',
      source: r.kind === 'test' ? 'test' : 'static', skip: (params && !ex) || excl || login, note: note, at: r.at };
    out.push(s); byPattern[r.path] = s;
    if (ex) fromTests.push(s); else if (params) needsParam.push(s); else staticOnly.push(s);
  });
  // A nested route whose parent path could not be read: listed, so it is not lost, unless a full path covers it.
  (statics || []).filter(function (r) { return r.relative && literalCount(r.path); }).forEach(function (r) {
    if (out.some(function (s) { return s.pattern === r.path || s.pattern.slice(-r.path.length - 1) === '/' + r.path; })) return;
    const s = { id: uniqueId(slug(r.path)), name: nameHint(r.path), path: '', pattern: r.path, device: 'auto', source: 'static', skip: true,
      note: 'nested route, parent unknown: put the full URL in path, then skip: false', at: r.at };
    out.push(s); byPattern[r.path] = s; needsParam.push(s);
  });
  const unseen = out.filter(function (s) { return s.source === 'crawl' && !seen[s.pattern]; });
  return { screens: out, added: added, staticOnly: staticOnly, needsParam: needsParam, fromTests: fromTests, unseen: unseen };
}

function discoverReport(d) {
  const c = config();
  const m = d.merge;
  const L = ['# ui-tour discover — ' + c.target.name, '',
    c.target.baseURL + ' · ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + ' · ' + d.visited.length +
    ' pages visited · ' + d.statics.length + ' static routes (routes.json)', ''];
  L.push('Screens in screens.json: ' + m.screens.length + ' (to capture ' + m.screens.filter(function (s) { return !s.skip && s.path; }).length +
    ') · new ' + m.added.length + ' · static only ' + m.staticOnly.length + ' · path from a unit test ' + (m.fromTests || []).length +
    ' · needs param ' + m.needsParam.length +
    ' · not seen this run ' + m.unseen.length, '');
  section('Redirected to login or out of the app (no permission, or the session expired)', d.lost, function (x) {
    return '`' + x.path + '` → ' + x.display + (x.from ? ' · linked from `' + x.from + '`' : '');
  });
  section('New screens', m.added, function (s) { return '`' + s.pattern + '` — ' + (s.name || s.note || 'no heading') + ' — `' + s.path + '`'; });
  section('Path from a unit test (test data: check the screen exists on this target, else put a real URL)', m.fromTests,
    function (s) { return '`' + s.pattern + '` → `' + s.path + '` — ' + s.note.replace(/^path from a unit test \((.*?)\).*$/, '$1'); });
  section('Needs param (fill path, then skip: false)', m.needsParam, function (s) { return '`' + s.pattern + '` — ' + s.at; });
  section('Static only (in the source, not reached by links)', m.staticOnly, function (s) { return '`' + s.pattern + '` — ' + s.note + ' — ' + s.at; });
  section('Not seen this run (kept)', m.unseen, function (s) { return '`' + s.pattern + '` (' + s.id + ')'; });
  section('Pages visited', d.visited, function (v) { return '`' + v.path + '` → `' + v.pattern + '` · depth ' + v.depth + (v.from ? ' · from `' + v.from + '`' : '') + (v.heading ? ' · ' + v.heading : ''); });
  section('Links not followed (exclude rules or login)', d.skipped, function (p) { return '`' + p + '`'; });
  section('Errors', d.errors, function (e) { return e; });
  return L.join('\n') + '\n';
  function section(title, list, fmt) {
    if (!list || !list.length) return;
    L.push('## ' + title, '');
    list.slice(0, 200).forEach(function (x) { L.push('- ' + fmt(x)); });
    if (list.length > 200) L.push('- … ' + (list.length - 200) + ' more');
    L.push('');
  }
}

// --- readiness and logging -------------------------------------------------------------------

async function waitReady(page) {
  const r = config().ready;
  const notes = [];
  await page.waitForLoadState('networkidle', { timeout: r.networkIdleMs }).catch(function () { notes.push('network busy after ' + r.networkIdleMs + 'ms'); });
  if (r.selector) {
    await locate(page, r.selector).first().waitFor({ state: 'visible', timeout: r.timeoutMs })
      .catch(function () { notes.push('ready selector not visible: ' + r.selector); });
  }
  for (const h of r.hidden || []) {
    await page.locator(h).first().waitFor({ state: 'hidden', timeout: r.hiddenTimeoutMs })
      .catch(function () { notes.push('still loading: ' + h); });
  }
  if (r.settleMs) await page.waitForTimeout(r.settleMs);
  return notes;
}

// Path plus query keys only: query values may carry tokens.
function cleanUrl(href, generalizeIds) {
  let u;
  try { u = new URL(href); } catch (e) { return String(href).slice(0, 120); }
  const keys = [];
  u.searchParams.forEach(function (v, k) { if (keys.indexOf(k) < 0) keys.push(k); });
  return (u.origin === config().origin ? '' : u.host) + (generalizeIds ? generalize(u.pathname) : u.pathname) + (keys.length ? '?' + keys.join('&') : '');
}

// --- output ----------------------------------------------------------------------------------

function runId() {
  if (!process.env.UI_TOUR_RUN) {
    const d = new Date();
    const z = function (n) { return String(n).padStart(2, '0'); };
    process.env.UI_TOUR_RUN = d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()) + '-' + z(d.getHours()) + z(d.getMinutes()) + z(d.getSeconds());
  }
  return process.env.UI_TOUR_RUN;
}
function runDir() { return path.join(OUT, 'runs', runId()); }
function shotPath(id, vp) { const rel = 'shots/' + id + '@' + vp + '.png'; return { rel: rel, abs: path.join(runDir(), rel) }; }
function resultPath(id, vp) { return path.join(runDir(), 'results', id + '@' + vp + '.json'); }

function finishRun() {
  const dir = runDir();
  if (!fs.existsSync(path.join(dir, 'results'))) return null;
  const skipped = (screens() || []).filter(function (s) { return s.skip || !s.path; });
  const file = require('./gallery.cjs').build(dir, { skipped: skipped, name: config().name, lang: config().lang, viewports: config().viewports, devices: deviceMap(screens()), auth: config().auth.mode });
  const runs = listRuns();
  const keep = Math.max(1, config().keepRuns || 5);
  runs.slice(0, Math.max(0, runs.length - keep)).forEach(function (r) { fs.rmSync(path.join(OUT, 'runs', r), { recursive: true, force: true }); });
  const latest = path.basename(dir);
  writeText(path.join(OUT, 'index.html'), '<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=runs/' + latest +
    '/index.html"><title>ui-tour</title><p>Latest run: <a href="runs/' + latest + '/index.html">' + latest + '</a></p>' +
    '<ul>' + listRuns().reverse().map(function (r) { return '<li><a href="runs/' + r + '/index.html">' + r + '</a></li>'; }).join('') + '</ul>\n');
  return file;
}
function listRuns() {
  try { return fs.readdirSync(path.join(OUT, 'runs')).filter(function (n) { return /^\d{8}-\d{6}/.test(n); }).sort(); } catch (e) { return []; }
}

function readJson(p, fallback) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return fallback; } }
function readText(p) { try { return fs.readFileSync(p, 'utf8'); } catch (e) { return null; } }
function writeText(p, s) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); }
function writeJson(p, data) { writeText(p, JSON.stringify(data, null, 2) + '\n'); }

module.exports = {
  DIR: DIR, OUT: OUT, listRuns: listRuns, config: config, secret: secret, statePath: statePath, sessionPath: sessionPath, saveSession: saveSession, restoreSession: restoreSession,
  DEVICES: DEVICES, viewportDevice: viewportDevice, deviceOf: deviceOf, deviceMap: deviceMap, onDevice: onDevice, webServer: webServer,
  locate: locate, parseCookieHeader: parseCookieHeader, fillSecrets: fillSecrets,
  parseUrl: parseUrl, whereAmI: whereAmI, isLoginRoute: isLoginRoute, excluded: excluded, included: included,
  hasParams: hasParams, patternRegex: patternRegex, generalize: generalize, staticRoutes: staticRoutes,
  patternOf: patternOf, slug: slug, screens: screens, mergeScreens: mergeScreens, discoverReport: discoverReport,
  waitReady: waitReady, cleanUrl: cleanUrl, runId: runId, runDir: runDir, shotPath: shotPath,
  resultPath: resultPath, finishRun: finishRun, readJson: readJson, writeJson: writeJson, writeText: writeText
};

#!/usr/bin/env node
/*
 * Builds index.html (gallery) and summary.md for one ui-tour run from its results/*.json.
 * Called by the teardown after a capture; by hand: node gallery.cjs [runDir]  (default: latest run)
 * Plain CommonJS, no dependencies, no external assets (the gallery opens from disk).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const tour = require('./lib.cjs');

const T = {
  en: {
    screens: 'screens', viewports: 'viewports', shots: 'screenshots', withProblems: 'with problems', ok: 'OK', Screens: 'Screens',
    all: 'All', problems: 'Problems', search: 'Search screen or route', open: 'open', leadsTo: 'Leads to',
    api: 'API calls', errors: 'Errors', failed: 'Failed requests', skipped: 'Not captured', none: 'None.',
    failedOpen: 'failed to open', toLogin: 'redirected to login', leftApp: 'left the app', jsErrors: 'JS errors',
    uncaught: 'uncaught exceptions', failedReq: 'failed requests', menu: 'Global navigation', noShot: 'no screenshot', http: 'HTTP',
    stillLoading: 'still loading', notReady: 'ready selector not visible', noProblems: 'No problems found.',
    screen: 'Screen', route: 'Route', viewport: 'Viewport', problem: 'Problem', call: 'Call', statuses: 'Statuses', usedBy: 'Screens',
    device: 'Screens for', both: 'Desktop + mobile', desktop: 'Desktop only', mobile: 'Mobile only', prints: 'Screenshots', openLogged: 'Open logged in: copy the command and run it in ui-tour/', copied: 'copied'
  },
  pt: {
    screens: 'telas', viewports: 'viewports', shots: 'prints', withProblems: 'com problemas', ok: 'OK', Screens: 'Telas',
    all: 'Todas', problems: 'Com problemas', search: 'Buscar tela ou rota', open: 'abrir', leadsTo: 'Leva para',
    api: 'Chamadas de API', errors: 'Erros', failed: 'Requisições com falha', skipped: 'Não capturadas', none: 'Nenhuma.',
    failedOpen: 'não abriu', toLogin: 'redirecionou para o login', leftApp: 'saiu do app', jsErrors: 'erros de JS',
    uncaught: 'exceções não tratadas', failedReq: 'requisições com falha', menu: 'Navegação global', noShot: 'sem print', http: 'HTTP',
    stillLoading: 'ainda carregando', notReady: 'seletor de pronto não apareceu', noProblems: 'Nenhum problema encontrado.',
    screen: 'Tela', route: 'Rota', viewport: 'Viewport', problem: 'Problema', call: 'Chamada', statuses: 'Status', usedBy: 'Telas',
    device: 'Telas de', both: 'Desktop + mobile', desktop: 'Só desktop', mobile: 'Só mobile', prints: 'Prints', openLogged: 'Abrir logado: copie o comando e rode em ui-tour/', copied: 'copiado'
  }
};

function build(runDir, extra) {
  extra = extra || {};
  const d = collect(runDir, extra);
  if (!d) return null;
  fs.writeFileSync(path.join(runDir, 'index.html'), html(d.screens, d.meta, d.leads, d.byId, extra.skipped || [], d.t));
  fs.writeFileSync(path.join(runDir, 'summary.md'), summary(d.screens, d.meta, extra.skipped || [], d.t));
  return path.join(runDir, 'index.html');
}

// Screens of one run with merged problems and API calls per screen (also used by figma.cjs).
function collect(runDir, extra) {
  extra = extra || {};
  const t = T[String(extra.lang || 'en').slice(0, 2)] || T.en;
  const resDir = path.join(runDir, 'results');
  const results = fs.readdirSync(resDir).filter(function (n) { return /\.json$/.test(n); })
    .map(function (n) { return readJson(path.join(resDir, n)); }).filter(Boolean);
  if (!results.length) return null;

  const vps = [];
  results.slice().sort(function (a, b) { return (a.vpIndex || 0) - (b.vpIndex || 0); })
    .forEach(function (r) { if (vps.indexOf(r.viewport) < 0) vps.push(r.viewport); });
  const widths = {};
  (extra.viewports || []).forEach(function (v) { widths[v.name] = v.width; });

  // A device set after the capture hides the screenshots of the other one, unless nothing would be left.
  const kind = {};
  (extra.viewports || []).forEach(function (v) { kind[v.name] = v; });
  const deviceFor = function (r) { return (extra.devices || {})[r.id] || r.device || 'both'; };
  const fits = function (r) { return !kind[r.viewport] || tour.onDevice(deviceFor(r), kind[r.viewport]); };
  const kept = {};
  results.forEach(function (r) { if (fits(r)) kept[r.id] = true; });

  const byId = {};
  results.forEach(function (r) {
    if (kept[r.id] && !fits(r)) return;
    const s = byId[r.id] || (byId[r.id] = { id: r.id, name: r.name, path: r.path, pattern: r.pattern, order: r.order, device: deviceFor(r), shots: {} });
    s.shots[r.viewport] = r;
  });
  const screens = Object.keys(byId).map(function (k) { return byId[k]; }).sort(function (a, b) { return a.order - b.order; });
  screens.forEach(function (s) {
    const here = vps.filter(function (v) { return s.shots[v]; });
    const merged = {};
    here.forEach(function (v) {
      problems(s.shots[v], t).forEach(function (p) {
        const m = merged[p.text] || (merged[p.text] = { level: p.level, text: p.text, vps: [] });
        m.vps.push(v);
      });
    });
    s.problems = Object.keys(merged).map(function (k) {
      const m = merged[k];
      return { level: m.level, text: m.text + (m.vps.length < here.length ? ' (' + m.vps.join(', ') + ')' : ''), vps: m.vps };
    }).sort(function (a, b) { return rank(b.level) - rank(a.level); });
    s.level = s.problems.length ? s.problems[0].level : 'ok';
    const api = {};
    here.forEach(function (v) {
      (s.shots[v].api || []).forEach(function (a) {
        const e = api[a.call] || (api[a.call] = { call: a.call, statuses: [] });
        a.statuses.forEach(function (st) { if (e.statuses.indexOf(st) < 0) e.statuses.push(st); });
      });
    });
    s.api = Object.keys(api).sort().map(function (k) { return api[k]; });
    s.group = groupOf(s.pattern || s.path);
    s.title = s.name || s.id;
  });

  const first = results[0];
  const meta = { name: extra.name || '', target: first.target, baseURL: first.baseURL, run: path.basename(runDir), vps: vps, widths: widths, auth: extra.auth || 'none' };
  const nav = readJson(path.join(runDir, '..', '..', 'navigation.json')) || { edges: [] };
  const leads = {};
  (nav.edges || []).forEach(function (e) { if (byId[e.from] && byId[e.to]) (leads[e.from] = leads[e.from] || []).push(e.to); });

  meta.menu = screens.filter(function (s) { return (nav.menu || []).indexOf(s.id) >= 0; }).map(function (s) { return s.id; });
  return { t: t, screens: screens, meta: meta, leads: leads, byId: byId };
}

function problems(r, t) {
  const p = [];
  if (r.error) p.push({ level: 'bad', text: t.failedOpen + ': ' + r.error });
  if (r.onLogin) p.push({ level: 'bad', text: t.toLogin });
  if (r.offApp) p.push({ level: 'bad', text: t.leftApp + ' → ' + r.finalRoute });
  if (r.httpStatus && r.httpStatus >= 400) p.push({ level: 'bad', text: t.http + ' ' + r.httpStatus });
  if (r.shotError) p.push({ level: 'bad', text: t.noShot });
  if ((r.pageErrors || []).length) p.push({ level: 'bad', text: t.uncaught + ': ' + r.pageErrors.length });
  if ((r.console || []).length) p.push({ level: 'warn', text: t.jsErrors + ': ' + r.console.length });
  if ((r.failed || []).length) p.push({ level: 'warn', text: t.failedReq + ': ' + r.failed.length });
  (r.ready || []).forEach(function (n) {
    if (/^still loading/.test(n)) p.push({ level: 'warn', text: t.stillLoading + ': ' + n.replace(/^still loading:\s*/, '') });
    else if (/^ready selector/.test(n)) p.push({ level: 'warn', text: t.notReady });
  });
  return p;
}
function rank(l) { return l === 'bad' ? 2 : l === 'warn' ? 1 : 0; }
function groupOf(p) {
  const seg = String(p || '/').replace(/^\/?#?/, '').split('/').filter(function (s) { return s && !/^[:*[]/.test(s); })[0];
  return seg ? seg.replace(/[-_]+/g, ' ').replace(/^./, function (c) { return c.toUpperCase(); }) : 'Home';
}

function html(screens, meta, leads, byId, skipped, t) {
  const bad = screens.filter(function (s) { return s.level !== 'ok'; }).length;
  const nShots = screens.reduce(function (n, s) { return n + Object.keys(s.shots).length; }, 0);
  const groups = [];
  const byGroup = {};
  screens.forEach(function (s) { if (!byGroup[s.group]) { byGroup[s.group] = []; groups.push(s.group); } byGroup[s.group].push(s); });

  const cards = groups.map(function (g) {
    return '<section class="group" data-group><h2>' + esc(g) + ' <span>' + byGroup[g].length + '</span></h2><div class="grid">' +
      byGroup[g].map(function (s) { return card(s, meta, leads, byId, t); }).join('') + '</div></section>';
  }).join('');

  const skippedHtml = skipped.length ? '<section class="group skipped"><h2>' + esc(t.skipped) + ' <span>' + skipped.length + '</span></h2><ul>' +
    skipped.map(function (s) { return '<li><code>' + esc(s.pattern || s.path || s.id) + '</code> ' + esc(s.note || '') + '</li>'; }).join('') + '</ul></section>' : '';

  const vpButtons = meta.vps.length > 1 ? '<div class="seg" id="vp" role="group" aria-label="' + esc(t.prints) + '"><span>' + esc(t.prints) + '</span><button class="on" data-vp="">' + esc(t.all) + '</button>' +
    meta.vps.map(function (v) { return '<button data-vp="' + esc(v) + '">' + esc(v) + '</button>'; }).join('') + '</div>' : '';

  const nDev = {};
  screens.forEach(function (s) { nDev[s.device] = (nDev[s.device] || 0) + 1; });
  const devButtons = Object.keys(nDev).length > 1 ? '<div class="seg" id="dev" role="group" aria-label="' + esc(t.device) + '"><button class="on" data-d="">' + esc(t.all) + '</button>' +
    ['both', 'desktop', 'mobile'].filter(function (k) { return nDev[k]; }).map(function (k) {
      return '<button data-d="' + k + '">' + esc(t[k]) + ' (' + nDev[k] + ')</button>'; }).join('') + '</div>' : '';

  return '<!doctype html>\n<html lang="' + (t === T.pt ? 'pt-BR' : 'en') + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' + esc(meta.name || 'ui-tour') + ' · ' + esc(meta.target) + ' · ' + esc(meta.run) + '</title><style>' + CSS + '</style></head><body>' +
    '<header><div class="top"><div><div class="eyebrow">ui-tour · ' + esc(meta.name ? meta.target + ' · ' : '') + esc(meta.run) + '</div><h1>' + esc(meta.name || meta.target) +
    '</h1><a class="base" href="' + esc(meta.baseURL) + '" target="_blank" rel="noopener">' + esc(meta.baseURL) + '</a></div>' +
    '<div class="stats">' + stat(screens.length, t.screens) + stat(meta.vps.length, t.viewports) + stat(nShots, t.shots) +
    stat(bad, t.withProblems, bad ? 'bad' : 'ok') + '</div></div>' +
    '<div class="bar"><input id="q" type="search" placeholder="' + esc(t.search) + '">' +
    '<div class="seg" id="lvl"><button class="on" data-l="">' + esc(t.all) + '</button><button data-l="problem">' + esc(t.problems) +
    ' (' + bad + ')</button><button data-l="ok">' + esc(t.ok) + ' (' + (screens.length - bad) + ')</button></div>' + devButtons + vpButtons + '</div>' +
    (meta.menu.length ? '<div class="menu"><span>' + esc(t.menu) + '</span>' + meta.menu.map(function (id) {
      return '<a href="#s-' + esc(id) + '">' + esc(byId[id].title) + '</a>'; }).join('') + '</div>' : '') + '</header>' +
    '<main>' + cards + skippedHtml + '</main>' +
    '<div id="lb" hidden><button class="x" aria-label="close">×</button><button class="nav prev" aria-label="previous">‹</button>' +
    '<figure><img alt=""><figcaption></figcaption></figure><button class="nav next" aria-label="next">›</button></div>' +
    '<script>' + JS + '</script></body></html>\n';
}

function card(s, meta, leads, byId, t) {
  const shots = meta.vps.filter(function (v) { return s.shots[v] && s.shots[v].shot; }).map(function (v) {
    const cap = s.title + ' · ' + v;
    return '<a class="shot" data-vp="' + esc(v) + '" style="flex:' + (meta.widths[v] || 1) + '" href="' + esc(s.shots[v].shot) +
      '" data-cap="' + esc(cap) + '"><img loading="lazy" src="' + esc(s.shots[v].shot) + '" alt="' + esc(cap) + '"><span class="vp">' + esc(v) + '</span></a>';
  }).join('');
  const badges = s.problems.map(function (p) { return '<span class="b ' + p.level + '">' + esc(p.text) + '</span>'; }).join('');
  const to = (leads[s.id] || []).map(function (id) { return '<a href="#s-' + esc(id) + '">' + esc(byId[id].title) + '</a>'; }).join('');
  const details = [];
  const errs = [];
  const fails = [];
  meta.vps.forEach(function (v) {
    const r = s.shots[v];
    if (!r) return;
    (r.pageErrors || []).concat(r.console || []).forEach(function (e) { if (errs.indexOf(e) < 0) errs.push(e); });
    (r.failed || []).forEach(function (f) { const k = f.method + ' ' + f.url + ' → ' + (f.status || f.error); if (fails.indexOf(k) < 0) fails.push(k); });
  });
  if (errs.length) details.push('<h4>' + esc(t.errors) + '</h4><ul>' + errs.slice(0, 10).map(function (e) { return '<li><code>' + esc(e) + '</code></li>'; }).join('') + '</ul>');
  if (fails.length) details.push('<h4>' + esc(t.failed) + '</h4><ul>' + fails.slice(0, 15).map(function (e) { return '<li><code>' + esc(e) + '</code></li>'; }).join('') + '</ul>');
  if (s.api.length) details.push('<h4>' + esc(t.api) + '</h4><ul>' + s.api.map(function (a) { return '<li><code>' + esc(a.call) + '</code> <span class="st">' + a.statuses.join(' ') + '</span></li>'; }).join('') + '</ul>');
  const summaryLine = esc(t.api) + ' ' + s.api.length + (errs.length + fails.length ? ' · ' + esc(t.errors) + ' ' + (errs.length + fails.length) : '');
  return '<article class="card ' + s.level + '" id="s-' + esc(s.id) + '" data-level="' + (s.level === 'ok' ? 'ok' : 'problem') + '" data-device="' + s.device + '" data-vps="' + esc(Object.keys(s.shots).join('|')) + '" data-text="' +
    esc((s.title + ' ' + s.id + ' ' + s.path + ' ' + s.pattern).toLowerCase()) + '"><div class="shots">' + shots + '</div><div class="body">' +
    '<h3><span class="dot ' + s.level + '"></span>' + esc(s.title) + (s.device !== 'both' ? '<span class="dev">' + esc(t[s.device]) + '</span>' : '') + '</h3><div class="route"><code>' + esc(s.pattern || s.path) + '</code>' +
    '<a href="' + esc(meta.baseURL + s.path) + '" target="_blank" rel="noopener">' + esc(t.open) + ' ↗</a></div>' +
    (meta.auth !== 'none' ? '<button class="cmd" title="' + esc(t.openLogged) + '" data-done="' + esc(t.copied) + '">npm run open -- ' + esc(s.id) + '</button>' : '') +
    (badges ? '<div class="badges">' + badges + '</div>' : '') +
    (to ? '<div class="leads"><span>' + esc(t.leadsTo) + '</span>' + to + '</div>' : '') +
    (details.length ? '<details><summary>' + summaryLine + '</summary>' + details.join('') + '</details>' : '') + '</div></article>';
}
function stat(n, label, cls) { return '<div class="stat ' + (cls || '') + '"><b>' + n + '</b><span>' + esc(label) + '</span></div>'; }

function summary(screens, meta, skipped, t) {
  const L = ['# ' + (meta.name ? meta.name + ' — ' : 'ui-tour — ') + meta.target + ' — ' + meta.run, ''];
  const bad = screens.filter(function (s) { return s.level !== 'ok'; });
  L.push(meta.baseURL + ' · ' + screens.length + ' ' + t.screens + ' × ' + meta.vps.length + ' ' + t.viewports + ' (' + meta.vps.join(', ') + ') · ' +
    bad.length + ' ' + t.withProblems, '');
  L.push('## ' + t.problems, '');
  if (!bad.length) L.push(t.noProblems, '');
  else {
    L.push('| ' + t.screen + ' | ' + t.route + ' | ' + t.problem + ' | shot |', '|---|---|---|---|');
    bad.slice().sort(function (a, b) { return rank(b.level) - rank(a.level); }).forEach(function (s) {
      const v = s.problems[0].vps[0];
      L.push('| ' + cell(s.title) + ' (`' + s.id + '`) | `' + cell(s.pattern || s.path) + '` | ' + s.problems.map(function (p) { return cell(p.text); }).join('; ') +
        ' | ' + (s.shots[v] && s.shots[v].shot ? s.shots[v].shot : '—') + ' |');
    });
    L.push('');
    bad.forEach(function (s) {
      const lines = [];
      meta.vps.forEach(function (v) {
        const r = s.shots[v];
        if (!r) return;
        (r.pageErrors || []).concat(r.console || []).slice(0, 3).forEach(function (e) { lines.push('- ' + v + ' · JS: `' + e.replace(/`/g, "'") + '`'); });
        (r.failed || []).slice(0, 5).forEach(function (f) { lines.push('- ' + v + ' · ' + f.method + ' `' + f.url + '` → ' + (f.status || f.error)); });
        if (r.onLogin || r.offApp) lines.push('- ' + v + ' · ' + 'ended at `' + r.finalRoute + '`');
      });
      if (!lines.length) return;
      L.push('### ' + s.title + ' (`' + s.id + '`)', '');
      lines.forEach(function (x) { L.push(x); });
      L.push('');
    });
  }
  L.push('## ' + t.Screens, '', '| # | ' + t.screen + ' | ' + t.route + ' | ' + meta.vps.join(' | ') + ' |', '|---|---|---|' + meta.vps.map(function () { return '---'; }).join('|') + '|');
  screens.forEach(function (s, i) {
    L.push('| ' + (i + 1) + ' | ' + cell(s.title) + ' | `' + cell(s.path) + '` | ' + meta.vps.map(function (v) {
      const r = s.shots[v];
      if (!r) return '—';
      const p = problems(r, t);
      return p.length ? cell(p.map(function (x) { return x.text; }).join('; ')) : 'ok';
    }).join(' | ') + ' |');
  });
  L.push('');
  const api = {};
  screens.forEach(function (s) {
    s.api.forEach(function (a) {
      const e = api[a.call] || (api[a.call] = { statuses: [], ids: [] });
      a.statuses.forEach(function (st) { if (e.statuses.indexOf(st) < 0) e.statuses.push(st); });
      if (e.ids.indexOf(s.id) < 0) e.ids.push(s.id);
    });
  });
  const calls = Object.keys(api).sort();
  L.push('## ' + t.api + ' (' + calls.length + ')', '');
  if (calls.length) {
    L.push('| ' + t.call + ' | ' + t.statuses + ' | ' + t.usedBy + ' |', '|---|---|---|');
    calls.forEach(function (k) { L.push('| `' + cell(k) + '` | ' + api[k].statuses.join(' ') + ' | ' + api[k].ids.join(', ') + ' |'); });
  } else L.push(t.none);
  L.push('');
  if (skipped.length) {
    L.push('## ' + t.skipped + ' (' + skipped.length + ')', '');
    skipped.forEach(function (s) { L.push('- `' + (s.pattern || s.path || s.id) + '` — ' + (s.note || '')); });
    L.push('');
  }
  return L.join('\n');
}
function cell(s) { return String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\n/g, ' '); }
function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function readJson(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; } }

const CSS = [
  ':root{--bg:#f4f5f7;--card:#fff;--ink:#16181d;--muted:#6b7280;--line:#e4e6eb;--accent:#2563eb;--bad:#c62828;--bad-bg:#fde8e8;--warn:#a15c00;--warn-bg:#fdf1d8;--ok:#1b7a3d;--ok-bg:#e1f5e8;--shadow:0 1px 2px rgba(16,24,40,.06),0 1px 3px rgba(16,24,40,.08)}',
  '@media (prefers-color-scheme:dark){:root{--bg:#0f1115;--card:#171a21;--ink:#e6e8ec;--muted:#9aa3af;--line:#262a33;--accent:#7aa7ff;--bad:#ff8a80;--bad-bg:#3a1616;--warn:#ffc65c;--warn-bg:#382a0e;--ok:#6fdc95;--ok-bg:#0f2e1a;--shadow:none}}',
  '*{box-sizing:border-box}body{margin:0;font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--ink)}',
  'header{position:sticky;top:0;z-index:5;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(8px);border-bottom:1px solid var(--line);padding:18px 28px 12px}',
  '.top{display:flex;justify-content:space-between;align-items:flex-end;gap:24px;flex-wrap:wrap}.eyebrow{font-size:12px;color:var(--muted);letter-spacing:.04em;text-transform:uppercase}',
  'h1{margin:2px 0;font-size:26px;letter-spacing:-.01em}.base{color:var(--muted);text-decoration:none;font-size:13px}.base:hover{color:var(--accent)}',
  '.stats{display:flex;gap:10px}.stat{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:8px 14px;min-width:92px;box-shadow:var(--shadow)}',
  '.stat b{display:block;font-size:20px}.stat span{color:var(--muted);font-size:12px}.stat.bad b{color:var(--bad)}.stat.ok b{color:var(--ok)}',
  '.bar{display:flex;gap:10px;margin-top:14px;flex-wrap:wrap}.bar input{flex:1;min-width:220px;padding:8px 12px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--ink);font:inherit}',
  '.seg{display:flex;border:1px solid var(--line);border-radius:8px;overflow:hidden;background:var(--card)}.seg button{border:0;background:none;padding:8px 12px;font:inherit;color:var(--muted);cursor:pointer}',
  '.seg span{padding:8px 4px 8px 12px;color:var(--muted);font-size:12px;align-self:center}.dev{font-size:11px;font-weight:500;color:var(--accent);border:1px solid var(--line);border-radius:999px;padding:1px 8px}',
  '.cmd{align-self:flex-start;max-width:100%;font:12px ui-monospace,Menlo,monospace;color:var(--muted);background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:4px 8px;cursor:copy;text-align:left;overflow-wrap:anywhere}.cmd:hover{color:var(--accent)}',
  '.seg button+button{border-left:1px solid var(--line)}.seg button.on{background:var(--accent);color:#fff}',
  'main{padding:8px 28px 60px}.group h2{font-size:15px;margin:26px 0 12px;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.05em}',
  '.group h2 span{font-weight:400;margin-left:4px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(380px,100%),1fr));gap:16px}',
  '.card{background:var(--card);border:1px solid var(--line);border-radius:12px;overflow:hidden;box-shadow:var(--shadow);display:flex;flex-direction:column}',
  '.card.bad{border-color:color-mix(in srgb,var(--bad) 45%,var(--line))}.shots{display:flex;gap:1px;background:var(--line);height:250px}',
  '.shot{position:relative;display:block;min-width:0;background:var(--bg);overflow:hidden}.shot img{width:100%;height:100%;object-fit:cover;object-position:top;display:block;transition:transform .2s}',
  '.shot:hover img{transform:scale(1.02)}.vp{position:absolute;left:8px;bottom:8px;background:rgba(0,0,0,.6);color:#fff;font-size:11px;padding:2px 7px;border-radius:999px}',
  '.body{padding:12px 14px 14px;display:flex;flex-direction:column;gap:8px}h3{margin:0;font-size:15px;display:flex;align-items:center;gap:8px}',
  '.dot{width:8px;height:8px;border-radius:50%;background:var(--ok);flex:none}.dot.warn{background:var(--warn)}.dot.bad{background:var(--bad)}',
  '.route{display:flex;justify-content:space-between;gap:8px;align-items:center}.route code{color:var(--muted);font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  '.route a,.leads a{color:var(--accent);text-decoration:none;font-size:12.5px;white-space:nowrap}.badges{display:flex;flex-wrap:wrap;gap:6px}',
  '.b{font-size:12px;padding:2px 8px;border-radius:999px}.b.bad{background:var(--bad-bg);color:var(--bad)}.b.warn{background:var(--warn-bg);color:var(--warn)}',
  '.menu{display:flex;flex-wrap:wrap;gap:4px 12px;margin-top:10px;font-size:12.5px}.menu span{color:var(--muted)}.menu a{color:var(--accent);text-decoration:none}',
  '.leads{display:flex;flex-wrap:wrap;gap:4px 10px;font-size:12.5px}.leads span{color:var(--muted)}details{font-size:12.5px}summary{cursor:pointer;color:var(--muted)}',
  'details h4{margin:10px 0 4px;font-size:12px;text-transform:uppercase;color:var(--muted)}details ul{margin:0;padding-left:18px}details code{font-size:12px;word-break:break-all}.st{color:var(--muted)}',
  '.skipped ul{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px 12px 12px 32px;margin:0}.skipped li{margin:3px 0;color:var(--muted)}',
  '[hidden]{display:none!important}#lb{position:fixed;inset:0;background:rgba(8,10,14,.92);z-index:10;display:flex;align-items:center;justify-content:center}',
  '#lb figure{margin:0;max-width:90vw;max-height:92vh;overflow:auto;text-align:center}#lb img{max-width:90vw;display:block;margin:0 auto}',
  '#lb figcaption{color:#e6e8ec;padding:10px;font-size:14px;position:sticky;bottom:0;background:rgba(8,10,14,.8)}',
  '#lb button{position:absolute;background:rgba(255,255,255,.12);color:#fff;border:0;border-radius:50%;width:44px;height:44px;font-size:26px;cursor:pointer}',
  '#lb .x{top:16px;right:16px}#lb .prev{left:16px}#lb .next{right:16px}',
  '@media (max-width:640px){header{position:static;padding:14px}main{padding:4px 14px 40px}.stats{flex-wrap:wrap}.stat{min-width:0;flex:1}.shots{height:200px}}'
].join('');

const JS = [
  'var q=document.getElementById("q"),lvl="",vp="",dev="";',
  'function apply(){var t=q.value.trim().toLowerCase();document.querySelectorAll(".card").forEach(function(c){',
  'var ok=(!t||c.dataset.text.indexOf(t)>=0)&&(!lvl||c.dataset.level===lvl)&&(!dev||c.dataset.device===dev)&&(!vp||c.dataset.vps.split("|").indexOf(vp)>=0);c.hidden=!ok;});',
  'document.querySelectorAll(".shot").forEach(function(s){s.hidden=!!vp&&s.dataset.vp!==vp;});',
  'document.querySelectorAll("[data-group]").forEach(function(g){g.hidden=!g.querySelector(".card:not([hidden])");});}',
  'q.addEventListener("input",apply);',
  'function seg(id,attr,set){var el=document.getElementById(id);if(!el)return;el.addEventListener("click",function(e){var b=e.target.closest("button");if(!b)return;',
  'el.querySelectorAll("button").forEach(function(x){x.classList.toggle("on",x===b);});set(b.dataset[attr]);apply();});}',
  'seg("lvl","l",function(v){lvl=v;});seg("vp","vp",function(v){vp=v;});seg("dev","d",function(v){dev=v;});',
  'document.addEventListener("click",function(e){var b=e.target.closest(".cmd");if(!b||b.dataset.busy)return;var s=b.textContent,ta=document.createElement("textarea");ta.value=s;document.body.appendChild(ta);ta.select();',
  'var ok=document.execCommand("copy");ta.remove();if(!ok)return;b.dataset.busy=1;b.textContent=b.dataset.done;setTimeout(function(){b.textContent=s;delete b.dataset.busy;},1200);});',
  'var lb=document.getElementById("lb"),img=lb.querySelector("img"),cap=lb.querySelector("figcaption"),list=[],i=0;',
  'function show(n){i=(n+list.length)%list.length;img.src=list[i].getAttribute("href");cap.textContent=list[i].dataset.cap+"  ("+(i+1)+"/"+list.length+")";lb.querySelector("figure").scrollTop=0;}',
  'document.addEventListener("click",function(e){var a=e.target.closest(".shot");if(!a)return;e.preventDefault();',
  'list=Array.prototype.filter.call(document.querySelectorAll(".shot"),function(s){return s.offsetParent!==null;});lb.hidden=false;show(list.indexOf(a));});',
  'lb.querySelector(".x").onclick=function(){lb.hidden=true;};lb.querySelector(".prev").onclick=function(){show(i-1);};lb.querySelector(".next").onclick=function(){show(i+1);};',
  'lb.addEventListener("click",function(e){if(e.target===lb)lb.hidden=true;});',
  'document.addEventListener("keydown",function(e){if(lb.hidden)return;if(e.key==="Escape")lb.hidden=true;if(e.key==="ArrowRight")show(i+1);if(e.key==="ArrowLeft")show(i-1);});'
].join('\n');

module.exports = { build: build, collect: collect, T: T };

if (require.main === module) {
  const runs = path.join(__dirname, 'out', 'runs');
  let dir = process.argv[2];
  if (!dir) {
    let names = [];
    try { names = fs.readdirSync(runs).filter(function (n) { return /^\d{8}-\d{6}/.test(n); }).sort(); } catch (e) { /* none */ }
    if (!names.length) { console.error('gallery.cjs: no run in ' + runs); process.exit(1); }
    dir = path.join(runs, names[names.length - 1]);
  }
  const cfg = readJson(path.join(__dirname, 'ui-tour.config.json')) || {};
  const scr = readJson(path.join(__dirname, 'screens.json'));
  const list = Array.isArray(scr) ? scr : (scr && scr.screens) || [];
  const file = build(path.resolve(dir), { name: cfg.name, lang: cfg.lang, viewports: cfg.viewports, devices: tour.deviceMap(list, cfg), auth: (cfg.auth || {}).mode, skipped: list.filter(function (s) { return s.skip || !s.path; }) });
  console.log(file ? 'gallery: ' + file : 'gallery.cjs: no results in ' + dir);
}

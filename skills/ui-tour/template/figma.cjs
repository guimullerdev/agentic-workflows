#!/usr/bin/env node
/*
 * Builds the Figma package of one ui-tour run in <run>/figma/ (nothing is sent anywhere):
 *   images/            the screenshots, renamed "01 Dashboard - desktop.png", in screen order
 *   manifest.json      project, groups, screens (route, URL, problems, links), image per viewport + size
 *   use_figma-N.js     Plugin API code for the Figma MCP tool use_figma: page, summary, a section per
 *                      route group and a card per screen with an empty rectangle per screenshot
 *   use_figma-links.js prototype links between the cards (after the uploads)
 *   upload-plan.json   which image goes into which rectangle, in batches for upload_assets
 *   README.md          the steps, for an agent or a human
 * Usage: node ui-tour/figma.cjs [runDir]   (default: the latest run)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const tour = require('./lib.cjs');
const gallery = require('./gallery.cjs');

const UPLOAD_MAX_BYTES = 10 * 1024 * 1024; // upload_assets: up to 10 MB per file
const UPLOAD_BATCH = 60; // upload_assets: up to 60 files per call
const FIGMA_MAX_PX = 4096; // larger image fills are downsampled by Figma

const L = {
  en: { problems: 'Problems', leadsTo: 'Leads to', menu: 'Menu', skipped: 'Not captured', cropped: 'cut at ' + FIGMA_MAX_PX + ' px', page: 'UI tour', flow: 'UI tour' },
  pt: { problems: 'Problemas', leadsTo: 'Leva para', menu: 'Menu', skipped: 'Não capturadas', cropped: 'cortado em ' + FIGMA_MAX_PX + ' px', page: 'UI tour', flow: 'UI tour' }
};

try { main(); } catch (e) { console.error('figma.cjs: ' + ((e && e.message) || e)); process.exit(1); }

function main() {
  const c = tour.config();
  const f = Object.assign({ columns: 3, scale: 0.5, screensPerScript: 12, fileUrl: '' }, c.figma || {});
  const runArg = process.argv.slice(2).filter(function (a) { return !/^--/.test(a); })[0];
  const runDir = runArg ? path.resolve(runArg) : latestRun();
  const d = gallery.collect(runDir, { name: c.name, lang: c.lang, viewports: c.viewports, devices: tour.deviceMap(tour.screens()) });
  if (!d) throw new Error('no results in ' + runDir + ': run the capture first');
  const lang = L[String(c.lang || 'en').slice(0, 2)] || L.en;
  const t = d.t;
  const scaleOf = {};
  (c.viewports || []).forEach(function (v) { scaleOf[v.name] = v.scale || 1; });

  const out = path.join(runDir, 'figma');
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(out, 'images'), { recursive: true });

  const width = Math.max(2, String(d.screens.length).length);
  const warnings = [];
  const screens = d.screens.map(function (s, i) {
    const n = String(i + 1).padStart(width, '0');
    const images = [];
    d.meta.vps.forEach(function (v) {
      const r = s.shots[v];
      const src = r && r.shot ? path.join(runDir, r.shot) : null;
      if (!src || !fs.existsSync(src)) return;
      const file = n + ' ' + safe(s.title) + ' - ' + v + '.png';
      fs.copyFileSync(src, path.join(out, 'images', file));
      const size = pngSize(src);
      const bytes = fs.statSync(src).size;
      const scale = scaleOf[v] || 1;
      if (bytes > UPLOAD_MAX_BYTES) warnings.push(file + ': ' + (bytes / 1048576).toFixed(1) + ' MB, over the 10 MB upload limit (lower maxShotHeight or set fullPage: false)');
      if (size.height > FIGMA_MAX_PX || size.width > FIGMA_MAX_PX) warnings.push(file + ': ' + size.width + '×' + size.height + ' px, Figma will downsample it (lower maxShotHeight)');
      images.push({ viewport: v, file: file, width: size.width, height: size.height, cssWidth: Math.round(size.width / scale),
        cssHeight: Math.round(size.height / scale), bytes: bytes, cropped: !!r.cropped });
    });
    return {
      id: s.id, n: i + 1, title: s.title, route: s.pattern || s.path, path: s.path, url: d.meta.baseURL + s.path,
      group: s.group, level: s.level, problems: s.problems.map(function (p) { return p.text; }),
      leadsTo: (d.leads[s.id] || []).slice(), images: images
    };
  });

  const groups = [];
  screens.forEach(function (s) {
    let g = groups.find(function (x) { return x.name === s.group; });
    if (!g) { g = { name: s.group, screens: [] }; groups.push(g); }
    g.screens.push(s.id);
  });
  const titles = {};
  screens.forEach(function (s) { titles[s.id] = s.title; });
  const date = runDate(d.meta.run);
  const pageName = lang.page + ' · ' + (d.meta.name || d.meta.target) + ' · ' + d.meta.target + ' · ' + date;
  const bad = screens.filter(function (s) { return s.level !== 'ok'; });
  const skipped = (tour.screens() || []).filter(function (s) { return s.skip || !s.path; });
  const shots = screens.reduce(function (n, s) { return n + s.images.length; }, 0);
  const summary = {
    title: d.meta.name || d.meta.target,
    subtitle: d.meta.baseURL + '  ·  ' + screens.length + ' ' + t.screens + ' × ' + d.meta.vps.length + ' ' + t.viewports + ' (' + d.meta.vps.join(', ') +
      ')  ·  ' + bad.length + ' ' + t.withProblems + '  ·  ' + d.meta.target + '  ·  ' + date,
    problemsTitle: lang.problems,
    problems: bad.map(function (s) { return s.n + ' · ' + s.title + ' — ' + s.problems.join('; '); }),
    menu: d.meta.menu.length ? lang.menu + ': ' + d.meta.menu.map(function (id) { return titles[id]; }).join(' · ') : '',
    skipped: skipped.length ? lang.skipped + ': ' + skipped.map(function (s) { return s.pattern || s.id; }).join(', ') : ''
  };

  const manifest = {
    project: d.meta.name || '', target: d.meta.target, baseURL: d.meta.baseURL, run: d.meta.run, date: date, page: pageName,
    viewports: d.meta.vps, stats: { screens: screens.length, shots: shots, withProblems: bad.length },
    menu: d.meta.menu, groups: groups, screens: screens, skipped: skipped.map(function (s) { return { pattern: s.pattern, note: s.note }; }),
    fileUrl: f.fileUrl || '', warnings: warnings
  };
  tour.writeJson(path.join(out, 'manifest.json'), manifest);

  // use_figma code, in chunks so one call stays small; every chunk adds to the same page.
  const layout = fs.readFileSync(path.join(__dirname, 'figma-code', 'layout.js'), 'utf8');
  const links = fs.readFileSync(path.join(__dirname, 'figma-code', 'links.js'), 'utf8');
  // Chunks hold whole route groups when they fit, so a section is built in one call.
  const per = Math.max(1, f.screensPerScript);
  const byId = {};
  screens.forEach(function (s) { byId[s.id] = s; });
  const chunks = [];
  let cur = [];
  groups.forEach(function (g) {
    const list = g.screens.map(function (id) { return byId[id]; });
    if (cur.length && cur.length + list.length > per) { chunks.push(cur); cur = []; }
    if (list.length > per) { for (let k = 0; k < list.length; k += per) chunks.push(list.slice(k, k + per)); }
    else cur = cur.concat(list);
  });
  if (cur.length) chunks.push(cur);
  const scripts = [];
  chunks.forEach(function (chunk, i) {
    const ids = chunk.map(function (s) { return s.id; });
    const data = {
      page: pageName, run: d.meta.run, scale: f.scale, columns: f.columns, labels: lang, titles: titles,
      summary: i === 0 ? summary : null,
      groups: groups.map(function (g) { return { name: g.name, screens: g.screens.filter(function (id) { return ids.indexOf(id) >= 0; }) }; })
        .filter(function (g) { return g.screens.length; }),
      screens: chunk.map(function (s) {
        return { id: s.id, n: s.n, title: s.title, route: s.route, path: s.path, url: s.url, level: s.level, problems: s.problems, leadsTo: s.leadsTo,
          images: s.images.map(function (im) { return { viewport: im.viewport, file: im.file, cssWidth: im.cssWidth, cssHeight: im.cssHeight, cropped: im.cropped }; }) };
      })
    };
    const name = 'use_figma-' + (scripts.length + 1) + '.js';
    fs.writeFileSync(path.join(out, name), 'const DATA = ' + JSON.stringify(data) + ';\n\n' + layout);
    scripts.push(name);
  });
  const start = d.meta.menu[0] || (screens[0] && screens[0].id) || '';
  fs.writeFileSync(path.join(out, 'use_figma-links.js'),
    'const LINKS = ' + JSON.stringify({ page: pageName, start: start, flowName: lang.flow + ' · ' + (d.meta.name || d.meta.target) }) + ';\n\n' + links);

  const files = [];
  screens.forEach(function (s) { s.images.forEach(function (im) { if (im.bytes <= UPLOAD_MAX_BYTES) files.push(im.file); }); });
  const batches = [];
  for (let i = 0; i < files.length; i += UPLOAD_BATCH) batches.push(files.slice(i, i + UPLOAD_BATCH));
  tour.writeJson(path.join(out, 'upload-plan.json'), {
    about: 'After the use_figma-N.js calls: map each file to the rectangle id they returned (result.layers) and call upload_assets with the file and a link to that layer, so the image becomes its fill.',
    folder: 'images', batches: batches
  });
  fs.writeFileSync(path.join(out, 'README.md'), readme(manifest, scripts, batches));

  console.log('figma package: ' + out);
  console.log(screens.length + ' screens · ' + shots + ' images · ' + scripts.length + ' layout script(s) + links · ' + batches.length + ' upload batch(es)' +
    ' · page "' + pageName + '"');
  if (warnings.length) console.log('warnings:\n- ' + warnings.join('\n- '));
}

function readme(m, scripts, batches) {
  return [
    '# ' + (m.project || m.target) + ' — UI tour for Figma (' + m.run + ')', '',
    m.baseURL + ' · ' + m.stats.screens + ' screens × ' + m.viewports.length + ' viewports · ' + m.stats.withProblems + ' with problems', '',
    'Figma page: **' + m.page + '**' + (m.fileUrl ? ' in ' + m.fileUrl : ''), '',
    '## Send it with the Figma MCP (remote server, edit access to the file)', '',
    '1. Pick the Figma Design file (`figma.fileUrl` in ui-tour.config.json, or a new file in your drafts).',
    '2. Run each layout script with `use_figma`, in order: ' + scripts.map(function (s) { return '`' + s + '`'; }).join(', ') + '.',
    '   Each returns `{ layers: { "<image file>": "<layer id>" }, cards: {...} }`: keep the layers (a script run',
    '   again after a failed call replaces its own cards: use the layers of its latest result).',
    '3. `upload_assets`: for each batch in `upload-plan.json` (' + batches.length + ' batch(es), max 60 files), send the files from `images/`,',
    '   each with a link to its layer (`…?node-id=<layer id with - instead of :>`), so the image fills that rectangle.',
    '4. Run `use_figma-links.js` with `use_figma`: the "leads to" chips navigate between screens in prototype mode.', '',
    'The MCP has no tool to create comments: problems are written in red on each card and in the summary card.', '',
    '## Screens', '',
    m.screens.map(function (s) { return '- ' + s.n + '. **' + s.title + '** `' + s.route + '`' + (s.problems.length ? ' — ' + s.problems.join('; ') : ''); }).join('\n'), '',
    m.warnings.length ? '## Warnings\n\n- ' + m.warnings.join('\n- ') + '\n' : ''
  ].join('\n');
}

// Width and height from the PNG header (IHDR), no dependency.
function pngSize(file) {
  const fd = fs.openSync(file, 'r');
  const b = Buffer.alloc(24);
  fs.readSync(fd, b, 0, 24, 0);
  fs.closeSync(fd);
  if (b.toString('ascii', 12, 16) !== 'IHDR') return { width: 0, height: 0 };
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}
function safe(s) { return String(s).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'screen'; }
function runDate(run) { const m = String(run).match(/^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/); return m ? m[1] + '-' + m[2] + '-' + m[3] + ' ' + m[4] + ':' + m[5] : run; }
function latestRun() {
  const runs = tour.listRuns();
  if (!runs.length) throw new Error('no run in ' + path.join(tour.OUT, 'runs') + ': run the capture first');
  return path.join(tour.OUT, 'runs', runs[runs.length - 1]);
}

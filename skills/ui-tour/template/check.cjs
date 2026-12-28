#!/usr/bin/env node
/*
 * Validates ui-tour.config.json, screens.json, routes.json, the saved session and the latest run,
 * without opening a browser. Prints errors, warnings and the screens per device; exit 1 on errors.
 * Never prints a credential, only the name of a missing variable.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const tour = require('./lib.cjs');

const errors = [];
const warnings = [];
const info = [];
const MODES = ['form', 'api', 'cookie', 'manual', 'state', 'none'];

let c = null;
try { c = tour.config(); } catch (e) { errors.push(e.message.replace(/^ui-tour: /, '')); }
if (c) { checkConfig(); checkSession(); }
checkScreens();
checkRun();

print('ERRORS', errors);
print('WARNINGS', warnings);
print('INFO', info);
console.log(errors.length ? 'check: ' + errors.length + ' error(s), ' + warnings.length + ' warning(s)' : 'check: ok, ' + warnings.length + ' warning(s)');
process.exit(errors.length ? 1 : 0);

function checkConfig() {
  if (/example\.com/.test(c.target.baseURL)) errors.push('targets.' + c.target.name + '.baseURL is still the example');
  const names = {};
  if (!Array.isArray(c.viewports) || !c.viewports.length) errors.push('viewports is empty');
  else c.viewports.forEach(function (v) {
    if (!v.name || !v.width || !v.height) errors.push('viewport without name, width or height: ' + JSON.stringify(v));
    if (names[v.name]) errors.push('two viewports named "' + v.name + '"');
    names[v.name] = true;
    if (['desktop', 'mobile'].indexOf(tour.viewportDevice(v)) < 0) errors.push('viewport ' + v.name + ': device must be desktop or mobile');
    if (/mobile|phone/i.test(v.name) && !v.mobile && !v.device) warnings.push('viewport ' + v.name + ' has no "mobile": true, so it counts as desktop');
  });
  if (c.crawl.viewport && !names[c.crawl.viewport]) errors.push('crawl.viewport "' + c.crawl.viewport + '" is not one of the viewports');
  Object.keys(c.devices || {}).forEach(function (d) {
    if (d !== 'desktop' && d !== 'mobile') { errors.push('devices.' + d + ': only desktop and mobile'); return; }
    if (!Array.isArray(c.devices[d])) { errors.push('devices.' + d + ' must be a list of regexes'); return; }
    c.devices[d].forEach(function (r) { try { new RegExp(r); } catch (e) { errors.push('devices.' + d + ': invalid regex ' + r); } });
  });
}

function checkSession() {
  const a = c.auth;
  const mode = a.mode || 'none';
  if (MODES.indexOf(mode) < 0) { errors.push('auth.mode "' + mode + '" (use ' + MODES.join(' | ') + ')'); return; }
  if (mode === 'none') { warnings.push('auth.mode is "none": every screen is opened logged out'); return; }
  if (!a.loginPath) warnings.push('auth.loginPath is empty: a screen that lands on the login page is not detected');
  if (mode === 'form' || mode === 'api') ['USER', 'PASSWORD'].forEach(function (k) { if (!tour.secret(k)) errors.push('UI_TOUR_' + k + ' is missing in ui-tour/.env'); });
  if (mode === 'cookie' && !tour.secret('COOKIE')) errors.push('UI_TOUR_COOKIE is missing in ui-tour/.env');
  if (mode === 'api' && !a.url) errors.push('auth.url is required for auth.mode "api"');
  if (mode === 'state' && !(a.statePath && fs.existsSync(path.resolve(tour.DIR, a.statePath)))) errors.push('auth.statePath does not point to a file');
  if (!fs.existsSync(tour.statePath())) {
    (mode === 'manual' ? errors : warnings).push('no saved session for ' + c.target.name + ': run npm run ' + (mode === 'manual' ? 'login:manual' : 'login'));
    return;
  }
  const h = Math.round((Date.now() - fs.statSync(tour.statePath()).mtimeMs) / 3600000);
  info.push('session for ' + c.target.name + ' saved ' + h + 'h ago (npm run login tells whether it still works)');
}

function checkScreens() {
  const list = tour.screens();
  if (!list) { errors.push('screens.json is missing or not valid: run npm run discover'); return; }
  const ids = {};
  const patterns = {};
  const cfg = c || { devices: {} };
  const badRules = errors.some(function (e) { return /^devices\./.test(e); });
  const n = { both: 0, desktop: 0, mobile: 0 };
  list.forEach(function (s, i) {
    const who = 'screen ' + (s.id || '#' + (i + 1));
    if (!s.id) errors.push(who + ': no id');
    else if (!/^[\w-]+$/.test(s.id)) errors.push(who + ': the id names files, use letters, digits, - and _');
    if (s.id && ids[s.id]) errors.push(who + ': repeated id');
    if (s.pattern && patterns[s.pattern]) warnings.push(who + ': same route as ' + patterns[s.pattern] + ' (' + s.pattern + ')');
    ids[s.id] = true;
    if (s.pattern) patterns[s.pattern] = s.id;
    if (s.device && tour.DEVICES.indexOf(s.device) < 0) errors.push(who + ': device "' + s.device + '" (use ' + tour.DEVICES.join(' | ') + ')');
    if (s.path && s.path.charAt(0) !== '/') errors.push(who + ': path must start with / (' + s.path + ')');
    if (!s.skip && !s.path) errors.push(who + ': no path, it will not be captured');
    if (!s.skip && s.path && tour.hasParams(s.path.replace(/^\/#/, ''))) errors.push(who + ': path still has a parameter (' + s.path + ')');
    if (s.skip || !s.path || badRules) return;
    const d = tour.deviceOf(s, cfg);
    n[d]++;
    if (c && !c.viewports.some(function (v) { return tour.onDevice(d, v); })) errors.push(who + ': ' + d + ' only, but no viewport is ' + d);
  });
  info.push('screens: ' + list.length + ' · to capture ' + (n.both + n.desktop + n.mobile) + ' (desktop + mobile ' + n.both + ', desktop only ' + n.desktop + ', mobile only ' + n.mobile + ')');
  const off = list.filter(function (s) { return s.skip || !s.path; });
  if (off.length) info.push('not captured: ' + off.map(function (s) { return (s.pattern || s.id) + (s.note ? ' (' + s.note + ')' : ''); }).join('; '));

  const routes = tour.staticRoutes();
  if (!routes.length) { warnings.push('routes.json is missing or empty: only linked screens are known (ui-tour setup or update writes it)'); return; }
  const lost = routes.filter(function (r) {
    return !patterns[r.path] && r.path !== '*' && r.path !== '/*' && !(r.relative && Object.keys(patterns).some(function (p) { return p.slice(-r.path.length - 1) === '/' + r.path; }));
  });
  info.push('routes in the source: ' + routes.length);
  if (lost.length) warnings.push(lost.length + ' route(s) of the source not in screens.json, run npm run discover: ' + lost.map(function (r) { return r.path; }).join(', '));
}

function checkRun() {
  const runs = tour.listRuns();
  if (!runs.length) { info.push('no capture yet'); return; }
  const dir = path.join(tour.OUT, 'runs', runs[runs.length - 1]);
  let files = [];
  try { files = fs.readdirSync(path.join(dir, 'results')); } catch (e) { /* reported below */ }
  const res = files.filter(function (f) { return /\.json$/.test(f); }).map(function (f) { return tour.readJson(path.join(dir, 'results', f), null); }).filter(Boolean);
  const onLogin = res.filter(function (r) { return r.onLogin; });
  const noShot = res.filter(function (r) { return !r.shot; });
  info.push('latest run ' + path.basename(dir) + ': ' + res.length + ' screenshots');
  if (onLogin.length) warnings.push('latest run: ended on the login page: ' + onLogin.map(function (r) { return r.id + '@' + r.viewport; }).join(', '));
  if (noShot.length) warnings.push('latest run: no screenshot: ' + noShot.map(function (r) { return r.id + '@' + r.viewport; }).join(', '));
}

function print(title, list) { if (list.length) console.log(title + '\n- ' + list.join('\n- ') + '\n'); }

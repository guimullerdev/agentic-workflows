#!/usr/bin/env node
/*
 * Opens a real browser window that is already logged in, for a person to use.
 *   npm run open -- users-id                     a screen of screens.json, by id (or a path: /users/42)
 *   npm run open -- users-id --viewport mobile   in one of the config's viewports
 *   npm run login:manual                         log in by hand (SSO, MFA, captcha): the session is saved
 * No session yet, or an expired one: logs in again first (by hand when auth.mode is "manual").
 */
'use strict';
const fs = require('fs');
const path = require('path');
const spawn = require('child_process').spawnSync;
const chromium = require('@playwright/test').chromium;
const tour = require('./lib.cjs');

const LOGIN_MINUTES = 10;

main().catch(function (e) { console.error('ui-tour: ' + String((e && e.message) || e).split('\n')[0]); process.exit(1); });

async function main() {
  const args = process.argv.slice(2);
  const c = tour.config();
  const at = args.indexOf('--viewport');
  const vpName = at >= 0 ? args.splice(at, 2)[1] : null;
  if (args.indexOf('--login') >= 0) return manualLogin(c);

  const wanted = args.filter(function (a) { return !/^--/.test(a); })[0] || c.auth.check || c.crawl.start[0] || '/';
  const list = tour.screens() || [];
  const screen = list.find(function (s) { return s.id === wanted; });
  if (!screen && wanted.charAt(0) !== '/') throw new Error('no screen "' + wanted + '" in screens.json (use an id or a path that starts with /)');
  if (screen && !screen.path) throw new Error('screen "' + wanted + '" has no path in screens.json: ' + (screen.note || 'fill it in'));
  const target = screen ? screen.path : wanted;
  const device = screen ? tour.deviceOf(screen) : 'both';
  const vp = vpName ? c.viewports.find(function (v) { return v.name === vpName; })
    : c.viewports.find(function (v) { return tour.onDevice(device, v); }) || c.viewports[0];
  if (!vp) throw new Error('no viewport "' + vpName + '" (viewports: ' + c.viewports.map(function (v) { return v.name; }).join(', ') + ')');

  const auth = c.auth.mode || 'none';
  let fresh = false;
  if (auth !== 'none' && !fs.existsSync(tour.statePath())) { await login(c, auth); fresh = true; }
  let w = await visit(c, vp, target);
  if (w.where.onLogin || w.where.offApp) {
    if (auth !== 'none' && !fresh) {
      console.log('The session expired, logging in again.');
      await w.browser.close();
      await login(c, auth);
      w = await visit(c, vp, target);
    }
    if (w.where.onLogin || w.where.offApp) console.log('Logged in, but ' + target + ' ended at ' + w.where.display + ': the user may not have access to it.');
  }
  console.log('Open: ' + target + ' · ' + vp.name + ' · ' + c.target.name + '. Close the window to finish.');
  await closed(w.browser, w.context);
}

function launch(c) { return chromium.launch({ headless: process.env.UI_TOUR_HEADLESS === '1', channel: c.channel || undefined }); }
function contextOptions(c, vp) {
  return {
    baseURL: c.target.baseURL, viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.mobile, hasTouch: !!vp.mobile,
    ignoreHTTPSErrors: !!c.ignoreHTTPSErrors, locale: c.locale || undefined, timezoneId: c.timezoneId || undefined
  };
}

async function visit(c, vp, target) {
  const browser = await launch(c);
  try {
    const context = await browser.newContext(Object.assign(contextOptions(c, vp), {
      storageState: c.auth.mode !== 'none' && fs.existsSync(tour.statePath()) ? tour.statePath() : undefined
    }));
    if (c.auth.mode !== 'none') await tour.restoreSession(context);
    const page = await context.newPage();
    await page.goto(target, { waitUntil: 'domcontentloaded', timeout: c.ready.timeoutMs });
    await tour.waitReady(page);
    return { browser: browser, context: context, where: tour.whereAmI(page.url()) };
  } catch (e) { await browser.close(); throw e; }
}

async function login(c, mode) {
  if (mode === 'manual') return manualLogin(c);
  const cli = path.join(path.dirname(require.resolve('@playwright/test/package.json')), 'cli.js');
  const r = spawn(process.execPath, [cli, 'test', '--project=setup'], { cwd: tour.DIR, stdio: 'inherit' });
  if (r.status !== 0) throw new Error('login failed (see above)');
}

// The person types the credentials in the window; nothing is read from the form, only the session is saved.
async function manualLogin(c) {
  const browser = await launch(c);
  const context = await browser.newContext(contextOptions(c, c.viewports[0]));
  const page = await context.newPage();
  const check = c.auth.check || c.crawl.start[0] || '/';
  await page.goto(check, { waitUntil: 'domcontentloaded', timeout: c.ready.timeoutMs });
  await tour.waitReady(page);
  console.log('Log in in the window that opened (up to ' + LOGIN_MINUTES + ' minutes). It closes by itself when done.');
  const until = Date.now() + LOGIN_MINUTES * 60000;
  let steady = 0;
  while (steady < 3) {
    if (Date.now() > until) { await browser.close(); throw new Error('no login in ' + LOGIN_MINUTES + ' minutes'); }
    if (page.isClosed()) { await browser.close(); throw new Error('the window was closed before the login finished'); }
    steady = (await loggedIn(c, context, page)) ? steady + 1 : 0;
    await new Promise(function (r) { setTimeout(r, 700); });
  }
  await tour.waitReady(page);
  await tour.saveSession(context, page);
  await browser.close();
  console.log('Session saved for ' + c.target.name + ' in ' + path.relative(process.cwd(), tour.statePath()) + ' (git-ignored).');
}
async function loggedIn(c, context, page) {
  let where;
  try { where = tour.whereAmI(page.url()); } catch (e) { return false; }
  if (where.onLogin || where.offApp) return false;
  if (!c.auth.cookieName) return true;
  return (await context.cookies().catch(function () { return []; })).some(function (k) { return k.name === c.auth.cookieName; });
}

function closed(browser, context) {
  return new Promise(function (resolve) {
    browser.on('disconnected', resolve);
    context.pages().concat([]).forEach(watch);
    context.on('page', watch);
    function watch(p) { p.on('close', function () { if (!context.pages().length) browser.close().then(resolve, resolve); }); }
  });
}

// Logs in once per run and saves the session (cookies + localStorage) for discover and capture.
// Credentials come from ui-tour/.env and are never printed.
import { test as setup } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import tour from './lib.cjs';

const c = tour.config();

setup('login', async ({ browser, baseURL }) => {
  const a = c.auth;
  const mode = a.mode || 'none';
  // manual: the session a person left with `npm run login:manual`. state: the storageState file of
  // another Playwright project (a QA repo, for example). Both are only checked and refreshed here.
  const saved = mode === 'manual' ? tour.statePath() : mode === 'state' ? path.resolve(tour.DIR, a.statePath || '') : null;
  if (saved && !(fs.existsSync(saved) && fs.statSync(saved).isFile())) {
    throw new Error(mode === 'manual' ? 'ui-tour: no saved session. Run: npm run login:manual'
      : 'ui-tour: auth.statePath does not point to a file: ' + saved);
  }
  const context = await browser.newContext({
    baseURL, storageState: saved || undefined, ignoreHTTPSErrors: !!c.ignoreHTTPSErrors,
    locale: c.locale || undefined, timezoneId: c.timezoneId || undefined,
  });
  if (mode === 'manual') await tour.restoreSession(context);
  const page = await context.newPage();

  if (mode === 'cookie') {
    const raw = tour.secret('COOKIE');
    if (!raw) throw new Error('ui-tour: set UI_TOUR_COOKIE (or UI_TOUR_<TARGET>_COOKIE) in ui-tour/.env');
    const url = a.cookieUrl || c.target.baseURL;
    await context.addCookies(
      tour.parseCookieHeader(raw).map((k: any) => (a.domain ? { ...k, domain: a.domain, path: '/' } : { ...k, url })),
    );
  } else if (mode === 'form' || mode === 'api') {
    const user = tour.secret('USER');
    const password = tour.secret('PASSWORD');
    if (!user || !password) {
      throw new Error('ui-tour: set UI_TOUR_USER and UI_TOUR_PASSWORD (or UI_TOUR_<TARGET>_USER / _PASSWORD) in ui-tour/.env');
    }
    if (mode === 'api') {
      if (!a.url) throw new Error('ui-tour: auth.url is required for auth.mode "api"');
      const body = tour.fillSecrets(a.body || { username: '$USER', password: '$PASSWORD' }, user, password);
      const res = await page.request.post(a.url, a.format === 'form' ? { form: body } : { data: body });
      if (!res.ok()) throw new Error('ui-tour: login API answered HTTP ' + res.status() + ' at ' + a.url);
    } else {
      await page.goto(a.loginPath || '/login');
      await tour.waitReady(page);
      const step = async (name: string, spec: string, act: (l: any) => Promise<void>) => {
        try { await act(tour.locate(page, spec).first()); }
        catch (e: any) { throw new Error('ui-tour: login step "' + name + '" failed with selector ' + spec + ' — ' + String(e.message).split('\n')[0]); }
      };
      await step('user', a.user || 'input[type=email], input[name*=user i], input[name*=login i], input[name*=mail i], input[type=text]', (l) => l.fill(user));
      await step('password', a.password || 'input[type=password]', (l) => l.fill(password));
      await step('submit', a.submit || 'button[type=submit], input[type=submit]', (l) => l.click());
      await page.waitForURL((u: URL) => !tour.whereAmI(u.toString()).onLogin, { timeout: c.ready.timeoutMs }).catch(() => {});
    }
  } else if (mode !== 'none' && !saved) {
    throw new Error('ui-tour: unknown auth.mode "' + mode + '" (form | api | cookie | manual | state | none)');
  }

  if (mode !== 'none') {
    const check = a.check || c.crawl.start[0] || '/';
    await page.goto(check);
    await tour.waitReady(page);
    const where = tour.whereAmI(page.url());
    if (where.onLogin || where.offApp) {
      throw new Error('ui-tour: login did not stick: opening ' + check + ' ended at ' + where.display +
        (mode === 'manual' ? '. The session expired: run npm run login:manual again.' : mode === 'state' ? '. The session in auth.statePath expired (log in again in that project), or the app keeps its token in sessionStorage, which that file does not have (use auth.mode "manual").' :
        '. Check auth in ui-tour.config.json and the variables in ui-tour/.env (values are never printed).'));
    }
    if (a.cookieName) {
      const names = (await context.cookies()).map((k) => k.name);
      if (names.indexOf(a.cookieName) < 0) {
        throw new Error('ui-tour: cookie ' + a.cookieName + ' was not set after login (cookies present: ' + (names.join(', ') || 'none') + ')');
      }
    }
  }
  await tour.saveSession(context, page);
  await context.close();
});

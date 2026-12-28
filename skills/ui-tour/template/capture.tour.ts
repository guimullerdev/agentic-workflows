// One screenshot per screen of screens.json (skip: false, with a path) × viewport project.
// Records what the page did: final URL, HTTP status, JS errors, failed requests, API calls.
import { test } from '@playwright/test';
import tour from './lib.cjs';

const c = tour.config();
const all = tour.screens();

if (!all) {
  test('screens.json', () => {
    throw new Error('ui-tour: screens.json is missing. Run: npm run discover');
  });
} else {
  all.forEach((s: any, order: number) => {
    if (s.skip || !s.path) return;
    const device = tour.deviceOf(s);
    test(s.id, async ({ page, context }, info) => {
      const viewport = info.project.name.replace(/^capture-/, '');
      const vpIndex = c.viewports.findIndex((v: any) => v.name === viewport);
      test.skip(!tour.onDevice(device, c.viewports[vpIndex]), device + ' only');
      await tour.restoreSession(context);
      const log = { console: [] as string[], pageErrors: [] as string[], failed: [] as any[], api: {} as Record<string, any> };

      page.on('console', (m) => {
        // "Failed to load resource" repeats a network failure (already in `failed`) or a browser-only one (favicon)
        if (m.type() !== 'error' || /^Failed to load resource\b/.test(m.text())) return;
        if (log.console.length < 20) log.console.push(m.text().slice(0, 300));
      });
      page.on('pageerror', (e) => { if (log.pageErrors.length < 20) log.pageErrors.push(String((e && e.message) || e).slice(0, 300)); });
      page.on('requestfailed', (r) => {
        const err = (r.failure() || { errorText: '' }).errorText;
        if (/ERR_ABORTED|NS_BINDING_ABORTED/.test(err)) return; // navigation cancelled it, not a failure
        if (log.failed.length < 30) log.failed.push({ method: r.method(), url: tour.cleanUrl(r.url()), status: 0, error: err.slice(0, 100) });
      });
      page.on('response', (r) => {
        const req = r.request();
        const type = req.resourceType();
        const status = r.status();
        if (type === 'xhr' || type === 'fetch') {
          const key = req.method() + ' ' + tour.cleanUrl(r.url(), true);
          const e = log.api[key] || (log.api[key] = { call: key, statuses: [], count: 0 });
          e.count++;
          if (e.statuses.indexOf(status) < 0) e.statuses.push(status);
        }
        if (status >= 400 && log.failed.length < 30) log.failed.push({ method: req.method(), url: tour.cleanUrl(r.url()), status, type });
      });

      if (c.freezeTime && (page as any).clock) await (page as any).clock.setFixedTime(new Date(c.freezeTime));
      const started = Date.now();
      let httpStatus: number | null = null;
      let error: string | null = null;
      try {
        const res = await page.goto(s.path, { waitUntil: 'domcontentloaded', timeout: c.ready.timeoutMs });
        httpStatus = res ? res.status() : null;
      } catch (e: any) {
        error = String(e.message).split('\n')[0].slice(0, 200);
      }
      const ready = error ? [] : await tour.waitReady(page);
      const where = tour.whereAmI(page.url());
      const shot = tour.shotPath(s.id, viewport);
      let shotError: string | null = null;
      // Very long pages are cut at maxShotHeight pixels (Figma downsamples images above 4096 px).
      let clip: any;
      let cropped = false;
      if (c.fullPage !== false && c.maxShotHeight && !error) {
        const size = await page.evaluate(() => {
          const d = document.documentElement;
          const b = document.body || d;
          return { w: Math.max(d.scrollWidth, b.scrollWidth, d.clientWidth), h: Math.max(d.scrollHeight, b.scrollHeight) };
        }).catch(() => ({ w: 0, h: 0 }));
        const scale = (info.project.use as any).deviceScaleFactor || 1;
        const max = Math.floor(c.maxShotHeight / scale);
        // width from the page, not the viewport: without <meta viewport> a mobile page lays out at 980 px
        if (size.h > max) { clip = { x: 0, y: 0, width: Math.max(size.w, page.viewportSize()!.width), height: max }; cropped = true; }
      }
      try {
        await page.screenshot({
          path: shot.abs,
          clip,
          fullPage: c.fullPage !== false,
          animations: 'disabled',
          caret: 'hide',
          mask: (c.mask || []).map((m: string) => tour.locate(page, m)),
          timeout: 30_000,
        });
      } catch (e: any) {
        shotError = String(e.message).split('\n')[0].slice(0, 200);
      }

      tour.writeJson(tour.resultPath(s.id, viewport), {
        id: s.id, name: s.name || '', path: s.path, pattern: s.pattern, order, viewport, vpIndex, device,
        target: c.target.name, baseURL: c.target.baseURL,
        finalRoute: where.display, onLogin: where.onLogin && !tour.isLoginRoute(s.pattern || ''), offApp: where.offApp,
        httpStatus, error, shotError, ready, cropped,
        title: await page.title().catch(() => ''),
        console: log.console, pageErrors: log.pageErrors, failed: log.failed, api: Object.values(log.api),
        shot: shotError ? null : shot.rel, ms: Date.now() - started, at: new Date().toISOString(),
      });
      if (error) throw new Error(error);
      if (shotError) throw new Error(shotError);
    });
  });
}

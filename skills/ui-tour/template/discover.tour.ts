// Crawls the app logged in, following <a href> links only (never clicks), one page per route pattern.
// Writes screens.json (merged, your edits win), out/navigation.json and out/discover.md.
import { test } from '@playwright/test';
import path from 'path';
import tour from './lib.cjs';

const c = tour.config();

test('discover', async ({ page, context }) => {
  await tour.restoreSession(context);
  const cr = c.crawl;
  test.setTimeout(Math.max(180_000, cr.maxPages * 40_000));
  const statics = tour.staticRoutes();
  const base = c.target.baseURL + '/';
  const queue: { path: string; depth: number; from: string | null }[] = [];
  const queued = new Set<string>();
  const perPattern: Record<string, number> = {};
  const visited: any[] = [];
  const errors: string[] = [];
  const lost: any[] = [];
  const skipped = new Set<string>();
  const edges = new Set<string>(); // links inside the page content: from \0 to
  const menu = new Set<string>(); // links inside nav / header / aside: global navigation
  let lostInARow = 0;
  let hashSeen = false;

  for (const p of cr.start) {
    const u = tour.parseUrl(new URL(p, base).href);
    queued.add(u.key);
    queue.push({ path: u.path, depth: 0, from: null });
  }

  while (queue.length && visited.length < cr.maxPages) {
    const item = queue.shift()!;
    try {
      await page.goto(item.path, { waitUntil: 'domcontentloaded', timeout: c.ready.timeoutMs });
    } catch (e: any) {
      errors.push('`' + item.path + '` — ' + String(e.message).split('\n')[0]);
      continue;
    }
    await tour.waitReady(page);
    const where = tour.whereAmI(page.url());
    if (where.onLogin || where.offApp) {
      const asked = tour.parseUrl(new URL(item.path, base).href);
      lost.push({ path: asked.path, pattern: tour.patternOf(asked.route, statics), from: item.from, display: where.display });
      if (++lostInARow >= 5 || (lost.length >= 3 && !visited.length)) {
        errors.push('stopped: ' + lostInARow + ' pages in a row ended on the login page, the session looks lost (a logout-like link not in crawl.exclude?)');
        break;
      }
      continue;
    }
    lostInARow = 0;
    const here = tour.parseUrl(page.url());
    if (here.hash) hashSeen = true;
    const pattern = tour.patternOf(here.route, statics);
    if (!queued.has(here.key)) { queued.add(here.key); perPattern[pattern] = (perPattern[pattern] || 0) + 1; }
    if (visited.some((v) => v.pattern === pattern)) continue; // a redirect landed on a known screen

    const info = await page.evaluate(() => {
      const h = document.querySelector('main h1, h1, main h2, h2, [role="heading"]');
      return {
        title: document.title,
        heading: h ? (h.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80) : '',
        links: Array.from(document.querySelectorAll('a[href]'))
          .filter((a) => !a.hasAttribute('download'))
          .map((a) => ({
            href: (a as HTMLAnchorElement).href,
            menu: !!a.closest('nav, header, aside, [role="navigation"], [role="banner"], [role="menubar"]'),
          })),
      };
    });
    visited.push({ path: here.path, route: here.route, pattern, depth: item.depth, from: item.from, heading: info.heading, title: info.title });

    for (const link of info.links) {
      const href = link.href;
      let p: any;
      try { p = tour.parseUrl(href); } catch { continue; }
      if (p.origin !== c.origin || p.key === here.key) continue;
      if (tour.excluded(p.path) || !tour.included(p.path) || tour.whereAmI(href).onLogin) { skipped.add(p.path); continue; }
      const pat = tour.patternOf(p.route, statics);
      if (link.menu) menu.add(pat);
      else if (pat !== pattern) edges.add(pattern + '\u0000' + pat);
      if (queued.has(p.key) || item.depth >= cr.maxDepth) continue;
      if ((perPattern[pat] || 0) >= cr.perPattern) continue;
      queued.add(p.key);
      perPattern[pat] = (perPattern[pat] || 0) + 1;
      queue.push({ path: p.path, depth: item.depth + 1, from: here.path });
    }
  }

  const merge = tour.mergeScreens(tour.screens() || [], visited, statics, hashSeen, lost);
  tour.writeJson(path.join(tour.DIR, 'screens.json'), {
    about: 'ui-tour screens, one per route pattern. Edit name / path / device (auto | both | desktop | mobile) / skip / note freely: discover keeps existing entries and only appends.',
    screens: merge.screens,
  });
  // A content link that most pages share is global navigation too (apps without nav landmarks).
  const pairs = [...edges].map((e) => e.split('\u0000'));
  const sources: Record<string, number> = {};
  pairs.forEach(([, b]) => { sources[b] = (sources[b] || 0) + 1; });
  const shared = Math.max(3, Math.ceil(visited.length * 0.6));
  Object.keys(sources).forEach((b) => { if (sources[b] >= shared) menu.add(b); });
  const idOf: Record<string, string> = {};
  merge.screens.forEach((s: any) => { idOf[s.pattern] = s.id; });
  tour.writeJson(path.join(tour.OUT, 'navigation.json'), {
    target: c.target.name,
    generatedAt: new Date().toISOString(),
    about: 'menu: screens linked from nav/header/aside (or from most pages). edges: links inside the page content.',
    menu: [...menu].filter((p) => idOf[p]).map((p) => idOf[p]),
    edges: pairs.filter(([a, b]) => idOf[a] && idOf[b] && !menu.has(b)).map(([a, b]) => ({ from: idOf[a], to: idOf[b] })),
  });
  tour.writeText(path.join(tour.OUT, 'discover.md'), tour.discoverReport({ visited, errors, lost, skipped: [...skipped], merge, statics }));

  if (!visited.length) {
    throw new Error('ui-tour: no page could be opened logged in. ' + (lost[0] ? lost[0].path + ' ended at ' + lost[0].display : errors[0] || 'Check crawl.start.'));
  }
});

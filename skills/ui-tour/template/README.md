# ui-tour

Screenshots of every screen of the app, logged in, per viewport, plus a gallery, a summary of what
broke and a package for Figma. Created by the `ui-tour` skill; runs without it.

Its own Playwright project, with its own `package.json` and `node_modules`: it lives inside the
front-end repo (or any folder) without touching the host's dependencies, lockfile or test runner.
Run everything from this folder:

```bash
npm install                                  # once: Playwright for the tour only
npx playwright install chromium              # once, or set "channel": "chrome" in the config
cp .env.example .env                         # fill in the test user (never committed)
npm run login                                # login only
npm run discover                             # crawl → screens.json, out/discover.md
npm run capture                              # screenshots → out/index.html
UI_TOUR_TARGET=stage npm run capture
npx playwright test --project=capture-desktop --grep users   # one screen, one viewport
npm run open -- users-id                     # that screen in a real browser, already logged in
npm run login:manual                         # auth.mode manual: log in by hand (SSO, MFA)
npm run check                                # validate config and screens.json, no browser
npm run gallery                              # refresh the gallery after editing devices or names
npm run figma                                # report package for Figma → out/runs/<run>/figma/
```

- `ui-tour.config.json`: targets (demo, stage, local), login, viewports, crawl limits, readiness.
- `routes.json`: routes read from the front source and its unit tests (example URLs, headings,
  mocked API calls), written by the skill's `scripts/routes.cjs`.
- `screens.json`: the screens to capture. Edit `name`, `path`, `skip`, `note` and `device`
  (`auto`, `both`, `desktop`, `mobile`) freely; `devices` in the config does it for many routes.
- `out/` (git-ignored): `discover.md`, `navigation.json`, and `runs/<run>/` with `index.html`
  (gallery), `summary.md`, `shots/`, `results/` and `figma/`.

Specs end in `.tour.ts`, so the host's Jest or Vitest never runs them. Run discover and capture as
separate commands: capture reads `screens.json` when it starts.

The tour only navigates (no clicks besides the login form) and skips logout/delete-like links.

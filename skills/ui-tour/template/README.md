# ui-tour

Screenshots of every screen of the app, logged in, per viewport, plus a gallery and a summary of what
broke. Created by the `ui-tour` skill; runs without it.

```bash
cp ui-tour/.env.example ui-tour/.env                    # fill in the test user (never committed)
npx playwright test -c ui-tour --project=setup          # login only
npx playwright test -c ui-tour --project=discover       # crawl → screens.json, out/discover.md
npx playwright test -c ui-tour --project='capture-*'    # screenshots → out/index.html
UI_TOUR_TARGET=stage npx playwright test -c ui-tour --project='capture-*'
npx playwright test -c ui-tour --project=capture-desktop --grep users   # one screen, one viewport
node ui-tour/figma.cjs                                  # report package for Figma → out/runs/<run>/figma/
```

- `ui-tour.config.json`: targets (demo, stage, local), login, viewports, crawl limits, readiness.
- `screens.json`: the screens to capture. Commit it; edit `name`, `path`, `skip`, `note` freely.
- `out/` (git-ignored): `discover.md`, `navigation.json`, and `runs/<run>/` with `index.html`
  (gallery), `summary.md`, `shots/` and `results/`.

Run discover and capture as separate commands: capture reads `screens.json` when it starts.

The tour only navigates (no clicks besides the login form) and skips logout/delete-like links.

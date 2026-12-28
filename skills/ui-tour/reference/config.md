# ui-tour.config.json

Lives in `ui-tour/` next to the specs. `ui-tour/` is its own Playwright project (own `package.json`,
`node_modules`, `tsconfig.json`), normally at the root of the front-end repo; run `npm run …` inside
it. Only `targets` and `auth` are required; everything else has a default. Secrets never go here:
they go in `ui-tour/.env` (see the end).

```json
{
  "name": "XPTO",
  "targets": {
    "demo":  { "baseURL": "https://demo.example.com" },
    "stage": { "baseURL": "https://stage.example.com" },
    "local": {
      "baseURL": "http://localhost:3000",
      "webServer": { "command": "npm run dev", "cwd": "..", "url": "http://localhost:3000" }
    }
  },
  "defaultTarget": "demo",
  "auth": { "mode": "form", "loginPath": "/login", "user": "label=E-mail", "password": "label=Senha",
            "submit": "button[type=submit]", "cookieName": "SESSION", "check": "/" },
  "viewports": [
    { "name": "desktop", "width": 1440, "height": 900 },
    { "name": "mobile", "width": 390, "height": 844, "mobile": true }
  ],
  "devices": { "desktop": ["^/admin"], "mobile": ["^/m/"] },
  "crawl": { "start": ["/"], "viewport": null, "maxPages": 80, "maxDepth": 4, "perPattern": 1, "include": [], "exclude": [] },
  "ready": { "networkIdleMs": 8000, "selector": null, "hidden": ["[aria-busy='true']"],
             "hiddenTimeoutMs": 15000, "settleMs": 500, "timeoutMs": 30000 },
  "mask": [],
  "fullPage": true,
  "maxShotHeight": 4096,
  "freezeTime": null,
  "workers": 2,
  "keepRuns": 5,
  "lang": "en",
  "figma": { "fileUrl": "", "columns": 3, "scale": 0.5, "screensPerScript": 12 }
}
```

## targets
- One entry per environment. A string is a shortcut for `{ "baseURL": "..." }`.
- Pick one with `UI_TOUR_TARGET=stage`, otherwise `defaultTarget`, otherwise the first.
  `UI_TOUR_BASE_URL` overrides the URL of the chosen target for one run.
- `webServer` (optional) starts a local front before the run: `command`, `cwd` (relative to
  `ui-tour/`: `..` is the front repo that hosts it), `url` or `port`, `timeoutMs` (180000),
  `reuseExistingServer` (true), `env`. Leave it out for demo/stage: nothing is started.
  `scripts/host-check.cjs` prints the line for the host's dev script and port.
- Local front against a demo/stage back end: the session cookie must reach the API. That works when
  the dev server proxies the API (`proxy` in CRA, `server.proxy` in Vite) so the cookie is set on
  `localhost`. If the front calls the demo API directly, the cookie belongs to the demo domain: log in
  with `auth.mode: api` against that domain or use `mode: cookie` with `cookieUrl`.

## auth
The setup project logs in once per run and saves the session (cookies + localStorage) to
`ui-tour/.auth/<target>.json`; discover and capture start from it.

| mode | what it does | fields |
|------|--------------|--------|
| `form` | opens `loginPath`, fills user and password, clicks submit | `loginPath`, `user`, `password`, `submit` (selectors, see below) |
| `api` | POSTs the credentials; the response sets the cookie | `url`, `format` (`json` \| `form`), `body` with `$USER` / `$PASSWORD` placeholders (default `{ "username": "$USER", "password": "$PASSWORD" }`) |
| `cookie` | adds the cookies from `UI_TOUR_COOKIE` (a `Cookie:` header value copied from a logged-in browser) | `cookieUrl` (default `baseURL`) or `domain` |
| `manual` | you log in by hand in a window (`npm run login:manual`), for SSO, MFA or captcha; the session is reused until it expires | — |
| `state` | reuses the session file (Playwright `storageState`) of another project, such as a QA repo | `statePath`, relative to `ui-tour/` (`../../qa/.auth/user.json`) |
| `none` | public app | — |

Common fields:
- `loginPath`: where the app sends logged-out users. A screen that lands there is reported as
  "redirected to login" (expired session or missing permission).
- `cookieName`: after login, setup fails if this cookie was not created (lists the names it saw,
  never values).
- `check`: page opened after login to prove the session works (default: first `crawl.start`). Must be a
  page that needs login: `manual` takes staying on it as logged in.

The session covers cookies, localStorage and sessionStorage. The file used by `state` has no
sessionStorage: an app that keeps its token there needs `form` or `manual`.

Selectors (`user`, `password`, `submit`, `ready.selector`, `mask`): any Playwright selector (`#id`,
CSS, `text=Entrar`, `role=button[name="Entrar"]`) or the shortcuts `label=<text>`,
`placeholder=<text>`, `testid=<id>`. Without `user`/`password`/`submit`, setup tries the usual email,
password and submit inputs.

SSO with a redirect to another host (Keycloak, Azure AD): `form` still works when the test user
logs in with a plain form there; set `loginPath` to the app's own entry route. With MFA, use `manual`.

## viewports
One capture project per viewport (`capture-desktop`, `capture-mobile`). `mobile: true` turns on
touch and the mobile viewport meta; `scale` sets the device scale factor (default 1). A viewport
counts as mobile when `mobile` is true, else as desktop; `device` overrides that (a tablet:
`"mobile": true, "device": "desktop"`).

## devices
Which screens exist on one device only. Each list has regexes tested on the route (`pattern`):
`"mobile": ["^/m/"]` captures those only on mobile viewports. In `screens.json`, `device` decides for
one screen: `both`, `desktop`, `mobile`, or `auto` (follow these rules; no rule → both).
The gallery shows a badge and a filter (all, desktop + mobile, desktop only, mobile only) when there is
more than one kind, next to the filter of which screenshots to show. After a change, `npm run gallery`
refreshes it without capturing again.

## crawl
- `start`: first pages (paths from the origin, e.g. `["/app/"]` for an app under `/app`). Hash
  routers (`/#/users`) are detected from the links.
- `viewport`: name of the viewport the crawl uses (default: the first). Set it to the mobile one when
  the mobile menu links to screens the desktop does not; a second discover only adds to the first.
- `maxPages` / `maxDepth`: limits of the crawl. `perPattern`: pages visited per route pattern
  (`/users/1` and `/users/2` are both `/users/:id`), so a list with 500 rows costs one visit.
- `include`: regexes; when set, only matching paths are followed. `exclude`: extra regexes to skip.
  Always skipped: logout/sign-out/sair, delete/excluir/remove/remover/destroy/apagar, file downloads
  and the login page.
- Route patterns come from `ui-tour/routes.json` (written by `scripts/routes.cjs` from the source)
  when it matches; otherwise numeric, UUID and long hex segments become `:id`.
- `routes.json` also carries what the unit tests and stories say about each route: `component`
  (the page in `element={<Users />}`), `examples` (URLs a test renders it at: `initialEntries`,
  `{ route: '/x' }`, `history.push`), `headings` (`getByRole('heading', { name })`), `api` (calls the
  test mocks: msw, axios-mock-adapter, fetch-mock, nock) and `tests` (the files). A test is linked to
  a route by one of its URLs or by the page component it imports. A route with params the crawl did
  not reach takes its first example as `path` (`source: static`, note "path from a unit test").
- The crawl follows `<a href>` only. Screens opened by a button `onClick` show up from the static
  routes (`source: static`) or as a manual entry in `screens.json`.

## ready
Before each screenshot: wait for network idle (up to `networkIdleMs`; apps that poll never get there,
which is reported as info only), then `selector` visible (optional), then every `hidden` selector
gone (spinners, skeletons: add your design system's, e.g. `.MuiSkeleton-root`, `.ant-spin-spinning`),
then `settleMs`. A spinner still visible after `hiddenTimeoutMs` is reported as "still loading".

## Other
- `mask`: selectors painted over in every screenshot (clocks, avatars, random data).
- `name`: project name in the gallery title and the Figma page.
- `fullPage`: whole page (default) or the viewport only.
- `maxShotHeight`: a full page taller than this many image pixels is cut there (default 4096, the
  size above which Figma scales an image down; `0` turns it off). The result says `cropped: true`.
- `freezeTime`: ISO date to freeze `Date` (stable "today" texts). Needs Playwright ≥ 1.45.
- `workers`: parallel pages (default 2, gentle on a shared environment).
- `keepRuns`: runs kept in `out/runs/` (older ones are deleted at the end of a capture).
- `channel`: `chrome` or `msedge` to use the installed browser instead of Playwright's (also
  `UI_TOUR_CHANNEL`). Useful where `npx playwright install` is blocked.
- `lang`: `en` (default) or `pt`, for the gallery and summary labels.
- `ignoreHTTPSErrors`, `locale`, `timezoneId`: passed to Playwright.

## figma (for `figma.cjs` and the `figma` step)

- `fileUrl`: the Figma Design file that receives the runs (empty: asked each time, or a new file).
- `columns`: cards per row in a section (default 3).
- `scale`: screenshot size on the canvas, 0.5 = half its CSS size (default). The image keeps its
  full resolution.
- `screensPerScript`: screens per `use_figma-N.js` (default 12). Chunks keep a route group together
  when it fits; lower it if a `use_figma` call times out.
- Page per run: `UI tour · <name> · <target> · <date time>`. A summary card on top, then one section
  per route group (`/users/...` → Users), one card per screen: status dot, number and title, route,
  one image per viewport, problems in red, "leads to" chips (prototype links) and the URL.
- `upload_assets` limits: PNG up to 10 MB per file (bigger ones are left out, with a warning), up to
  60 files per call (`upload-plan.json` makes the batches).

## screens.json
Written by discover, edited by you. One entry per route pattern:

```json
{ "id": "users-id", "name": "User detail", "path": "/users/42", "pattern": "/users/:id",
  "device": "auto", "source": "crawl", "skip": false, "note": "" }
```

- `device`: `auto`, `both`, `desktop` or `mobile` (see devices).
- A nested route whose parent path could not be read from the source comes as `skip: true` with only its
  own part in `pattern`: put the full URL in `path`.
- `id` names the files (`shots/users-id@desktop.png`) and the test (`--grep users-id`).
- `source`: `crawl` (reached by a link), `static` (only in the source), `test` (only in a unit test
  or story), or anything you like for entries you add by hand.
- `name`: the page heading seen by the crawl, else a heading the unit tests look for, else the page
  component (`EditUserPage` → "Edit user"). Yours wins once set.
- A re-run of discover keeps every existing entry as it is and only appends new patterns.

## ui-tour/.env (git-ignored)

```
UI_TOUR_USER=            # test user (form / api)
UI_TOUR_PASSWORD=
UI_TOUR_STAGE_USER=      # per target, wins over the generic one (target name in upper case)
UI_TOUR_COOKIE=          # mode cookie: "SESSION=...; XSRF-TOKEN=..."
UI_TOUR_TARGET=          # optional default target for this machine
```

Variables already set in the shell win over the file.

## Output
```
ui-tour/
  package.json                 its own Playwright project: npm run login | login:manual | discover | capture | open | check | figma | gallery
  tsconfig.json                keeps the host's TypeScript settings away from the tour files
  node_modules/                Playwright for the tour only (git-ignored)
  .auth/<target>.json          session (git-ignored); <target>.session.json holds the sessionStorage, if any
  routes.json                  routes from the source and its unit tests (scripts/routes.cjs)
  screens.json                 screens to capture (commit it)
  out/discover.md              last crawl report
  out/navigation.json          menu (links in nav/header/aside or on most pages) and content links between screens
  out/index.html               opens the latest run
  out/runs/<run>/index.html    gallery: screens × viewports, problem filter, lightbox (← → Esc)
  out/runs/<run>/summary.md    problems, screens table, API calls per screen
  out/runs/<run>/shots/*.png   <id>@<viewport>.png
  out/runs/<run>/results/*.json  one per screenshot: final URL, HTTP status, JS errors, failed and API calls
  out/runs/<run>/figma/        npm run figma: package for the Figma MCP
    images/                    "01 Dashboard - desktop.png", one per screen × viewport
    manifest.json              project, groups, screens (route, URL, problems, links), image sizes
    use_figma-N.js             layout code for use_figma (page, summary, sections, cards, empty image layers)
    use_figma-links.js         prototype links between cards, flow start
    upload-plan.json           upload_assets batches
    README.md                  the steps, the screens and the warnings
    sent.json                  file, page and images once sent (written by the figma step)
```

Rebuild a gallery by hand, inside `ui-tour/`: `npm run gallery` (latest run) or `node gallery.cjs out/runs/<run>`.

If the host project type-checks or lints everything, exclude `ui-tour/` there (or keep
`lib.d.cts`, which quiets `tsc` about the `.cjs` import).

---
name: ui-tour
description: >-
  Run from the front-end repo: reads its routes and unit tests, creates `ui-tour/` there as its own
  Playwright project (own package.json; the host's dependencies and test runner stay untouched),
  logs into the front (deployed demo/stage, or the local dev server) with a test user, crawls the
  links and takes a screenshot of each screen per viewport. Builds an HTML gallery and a summary of
  what broke (redirect to login, HTTP errors, JS errors, failed API calls, endless loading) with the
  API calls of each screen. `setup` creates the folder, `discover` writes screens.json, `capture`
  takes the screenshots, `figma` sends a run to Figma through the Figma MCP: one page per run with a
  summary card, a section per route group and a card per screen (screenshot per viewport, route,
  problems, prototype links between screens). Use when the user wants screenshots of every screen, a
  visual tour of the app, to map routes or API calls per screen, to check the UI on demo/stage, to
  present the screens in Figma, or types /ui-tour.
argument-hint: "setup [--dir <repo>] [--app <front source>] | discover [--target name] | capture [--target name] [--only id,id] | figma [--run <dir>] [--file <figma url>]"
---

# ui-tour

`SKILL_DIR` = this folder. `R` = the repo that hosts the tour: `--dir`, else the root of the current
repo (`git rev-parse --show-toplevel`), normally the front end. `T` = `$R/ui-tour/`, its own
Playwright project: own `package.json`, `node_modules` and `tsconfig.json`, specs named `*.tour.ts`
so the host's Jest/Vitest never runs them. `A` = the front source: `--app`, else `R` when its
`package.json` has a UI framework (react, vue, angular, svelte, next), else ask once. Every command
runs inside `T`: `npm run login | discover | capture | figma`. Target = one entry of `targets` in
`T/ui-tour.config.json`; `--target stage` becomes `UI_TOUR_TARGET=stage` before the command.

## Rules
- Never read, print or ask for credentials or cookies in chat, and never read `.env` files (the
  host's or `T/.env`). The user writes them in `T/.env` (git-ignored). Report only which variable
  is missing, never a value.
- The tour only navigates (`goto` and `<a href>` links). Besides the login form it never clicks,
  types or submits, so it is safe on a shared demo/stage. Logout/delete-like links are excluded.
- Write only inside `T`; outside it, only `R/.git/info/exclude` after the user's yes. Never edit the
  host's files (package.json, lockfile, tsconfig, ESLint, test config): say what to change.
- Install only inside `T` (`npm install` of its own package.json, the Playwright browser), after
  the user's yes. Never install in the host. Never commit or push.
- Screenshots show the environment's data: they stay in `T/out/` (git-ignored). They leave the
  machine only through `figma`, after the user approves the file and what is sent.
- Answer in the user's language. Config fields: `reference/config.md`.

## setup [--dir R] [--app A]
1. Find `R` and `A`; `node -v` (Playwright needs 18 or newer). `T/package.json` already there → a
   re-run: keep its files and fill only what is missing.
2. `node $SKILL_DIR/scripts/host-check.cjs --app $R`: dev command and port, API proxy, and whether
   the host's tsconfig, ESLint, Jest/Vitest or git would see `ui-tour/`. Keep it for steps 5 and 7.
3. `cp -Rn $SKILL_DIR/template/ $T/` (never overwrites). No `T/ui-tour.config.json` yet → copy
   `T/ui-tour.config.example.json` to it.
4. `node $SKILL_DIR/scripts/routes.cjs --app $A --out $T/routes.json`: routes in the source, plus
   what the unit tests and stories show per route (URLs they render it at, headings, mocked API
   calls). No unit tests is fine: the crawl finds the screens anyway.
5. Fill the config: `name`, `targets` (demo/stage `baseURL`; `local` from host-check's "local
   target", with `cwd: ".."`), `defaultTarget` (demo/stage over local), `auth`, and `lang: "pt"`
   when the user writes in Portuguese. Ask for what is missing in one message. For `auth.mode:
   form`, open the login page in the built-in browser (read only, type nothing) and take
   `user`/`password`/`submit` from its labels. Session in a cookie → set `auth.cookieName` so setup
   verifies it was created.
6. Ask once, then on a yes, inside `T`: `npm install` (Playwright for the tour only) and
   `npx playwright install chromium` (a browser download of over 100 MB). Downloads blocked, or
   Chrome already installed → skip the second and set `"channel": "chrome"`.
7. Show host-check's "to change in the host" list. On a yes, add `ui-tour/` to `R/.git/info/exclude`
   (local to this clone), unless the user wants to commit the folder. tsconfig/ESLint lines are the
   user's to make.
8. Ask the user to copy `T/.env.example` to `T/.env` and fill in the test user, then wait.
9. `npm run login`. A failure names the step and never a value: adjust the config and run it again
   (at most 2 times, then report).

Return: `status · target · auth mode · routes: N (unit tests: X linked, Y example URLs) · host: ok | <changes left> · login: ok | <reason> · next: /ui-tour discover`.

## discover [--target name]
1. `npm run discover`: logs in and crawls from `crawl.start`, one page per route pattern, up to
   `crawl.maxPages`. Merges into `T/screens.json` (your edits survive a re-run) and writes
   `T/out/discover.md`. A route with params the crawl did not reach takes the URL a unit test
   renders it at; a screen's name comes from its heading, else from the unit tests or its component.
2. Read `discover.md`, then edit `screens.json`: a short `name` for each new screen without one;
   `path from a unit test` entries → keep them when that screen exists on the target (its ids are
   test data), else put a real URL; `needs param` entries → a real URL in `path` (from the crawl, or
   ask) and `skip: false`; `skip: true` plus a `note` for anything that must not be captured.

Return: `pages visited · screens: N (new X, static only Y, from unit tests U, needs param Z, not seen W) · session lost? · next: /ui-tour capture`.

## capture [--target name] [--only id,id]
1. `npm run capture` (`--only a,b` → `npm run capture -- --grep "^(a|b)$"`).
   One screenshot per screen × viewport in `T/out/runs/<run>/shots/`. The teardown writes the
   gallery (`index.html`) and `summary.md` there; `T/out/index.html` opens the latest run.
2. Read `summary.md`. For each screen with a problem, tell a real issue from noise (e.g. a 401 from
   a tracking script, a console warning logged as error) using its `results/<id>@<viewport>.json`;
   look at the screenshot too when your tools can read images (full pages can be large: skip it then).
3. Return only:
```
status: ok | blocked
run: <target> · <N> screens × <V> viewports · <run id>
problems: <screen> — <what> (worst first, max 10)
api: <N> distinct calls (table in summary.md)
gallery: ui-tour/out/runs/<run>/index.html
```
Offer to open the gallery (`open <path>` on macOS).

## figma [--run <dir>] [--file <figma url>]
Sends a run to a Figma Design file as images laid out for presenting; it does not rebuild components.
1. `npm run figma` (or `node figma.cjs <run dir>`; default: latest run) writes `<run>/figma/`: `images/`,
   `manifest.json`, `use_figma-N.js` (layout, in chunks), `use_figma-links.js`, `upload-plan.json`,
   `README.md`. Read its warnings: an image over 10 MB is left out, a page taller than
   `maxShotHeight` was cut and its card says so.
2. Needs the remote Figma MCP (`https://mcp.figma.com/mcp`) with `use_figma` and `upload_assets`,
   and edit access to the file. Not in the session → stop: connect it (a connector in the Claude
   app, or `claude mcp add --transport http figma https://mcp.figma.com/mcp` in Claude Code), sign
   in, then run `figma` again. Load the `figma-use` skill first when the session has it.
3. File: `--file`, else `figma.fileUrl`, else ask: an existing Figma Design file, or a new one in
   the drafts with `create_new_file`. Then show the file, the page name, the number of images and
   their total size, and ask once: this sends the screenshots (the environment's data) to Figma.
   Go on only on a clear yes. `<run>/figma/sent.json` exists → it was sent already: ask first.
4. Run each `use_figma-N.js` with `use_figma` on that file, in order, with the file's content as the
   code, unchanged. Each returns `{ layers: { "<image file>": "<layer id>" }, cards }`; merge the
   `layers`, a later result wins (a script run again after a failed call replaces its own cards).
5. `upload_assets`, one call per batch of `upload-plan.json` (max 60 files): each file from
   `<run>/figma/images/` with a link to its layer, `<file url>?node-id=<layer id, ":" → "-">`, so the
   image becomes that rectangle's fill. A failed file: retry once, then list it.
6. Run `use_figma-links.js` with `use_figma`: the "leads to" chips navigate to their screen in
   prototype mode and the first menu screen is the flow start. Returns `{ links, missing }`.
7. Write `<run>/figma/sent.json`: file URL, page, date, images sent and failed.

The MCP has no tool to create comments: problems are written in red on each card and in the summary.
Editable layers instead of images: `generate_figma_design` captures a live page, one screen per call,
with its capture script added to the page through Playwright (reuse `T/.auth/<target>.json` for the
session). Slower and heavier; only when the user asks for editable layers.

Return: `status · <file url> · page "<name>" · screens N · images X/Y · links L (failures, if any)`.

## Next phases (not built yet)
- Figma comments on the cards with the problems, once the Figma MCP can write comments.
- States per screen: `routeFromHAR` recorded on demo, edited into fixtures (empty, error, long text,
  no permission); forms filled; tooltips on hover; modals open.
- Checks: computed colors vs theme tokens, texts vs i18n files, axe, `toHaveScreenshot()` baseline.

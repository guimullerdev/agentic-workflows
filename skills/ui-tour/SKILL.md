---
name: ui-tour
description: >-
  Logs into a front end (deployed demo/stage, or a local dev server) with a test user, maps every
  route (static scan of the source + a crawl that follows links) and takes a screenshot of each
  screen per viewport with Playwright. Builds an HTML gallery and a summary of what broke (redirect
  to login, HTTP errors, JS errors, failed API calls, endless loading) and lists the API calls each
  screen makes. `setup` creates a self-contained `ui-tour/` folder inside an existing Playwright
  project, `discover` writes screens.json, `capture` takes the screenshots, `figma` sends a run to
  Figma through the Figma MCP: one page per run with a summary card, a section per route group and a
  card per screen (screenshot per viewport, route, problems, prototype links between screens). Use
  when the user wants screenshots of every screen, a visual tour of the app, to map routes or API
  calls per screen, to check the UI on demo/stage, to present the screens in Figma, or types /ui-tour.
argument-hint: "setup [--dir <playwright project>] [--app <front source>] | discover [--target name] | capture [--target name] [--only id,id] | figma [--run <dir>] [--file <figma url>]"
---

# ui-tour

`SKILL_DIR` = this folder. `P` = the Playwright project that hosts the tour: `--dir`, else the current
repo when its `package.json` has `@playwright/test`. `T` = `$P/ui-tour/`. Every command runs from `P`:
`npx playwright test -c ui-tour --project=<name>`. Target = one entry of `targets` in
`T/ui-tour.config.json`; `--target stage` becomes `UI_TOUR_TARGET=stage` before the command.

## Rules
- Never read, print or ask for credentials or cookies in chat. The user writes them in `T/.env`
  (git-ignored). Report only which variable is missing, never a value.
- The tour only navigates (`goto` and `<a href>` links). Besides the login form it never clicks,
  types or submits, so it is safe on a shared demo/stage. Logout/delete-like links are excluded.
- Write only inside `T`. Never commit or push, never edit the host project's config, never install
  packages: without `@playwright/test` (≥ 1.45), stop with the install command.
- Screenshots show the environment's data: they stay in `T/out/` (git-ignored). They leave the
  machine only through `figma`, after the user approves the file and what is sent.
- Answer in the user's language. Config fields: `reference/config.md`.

## setup [--dir P] [--app <front source>]
1. Find `P`; check `npx playwright --version` ≥ 1.45.
2. `cp -Rn $SKILL_DIR/template/ $T/` (never overwrites). No `T/ui-tour.config.json` yet → copy
   `T/ui-tour.config.example.json` to it.
3. Fill the config: `targets` (`baseURL`; `webServer` only for a local front), `defaultTarget`,
   `auth`, and `lang: "pt"` when the user writes in Portuguese (gallery and summary labels). Ask for
   what is missing in one message. For `auth.mode: form`, open the login page in the
   built-in browser (read only, type nothing) and take `user`/`password`/`submit` from its labels.
   Session in a cookie → set `auth.cookieName` so setup verifies it was created.
4. Front source reachable (`--app`, or ask once): `node $SKILL_DIR/scripts/routes.cjs --app <dir> --out $T/routes.json`.
5. Ask the user to copy `T/.env.example` to `T/.env` and fill in the test user, then wait.
6. `npx playwright test -c ui-tour --project=setup`. A failure names the step and never a value:
   adjust the config and run it again (at most 2 times, then report).

Return: `status · target · auth mode · static routes: N · login: ok | <reason> · next: /ui-tour discover`.

## discover [--target name]
1. `npx playwright test -c ui-tour --project=discover`: logs in and crawls from `crawl.start`, one
   page per route pattern, up to `crawl.maxPages`. Merges into `T/screens.json` (your edits survive
   a re-run) and writes `T/out/discover.md`.
2. Read `discover.md`, then edit `screens.json`: a short `name` for each new screen; `needs param`
   entries → put a real URL in `path` (from the crawl, or ask) and `skip: false`; `skip: true` plus a
   `note` for anything that must not be captured.

Return: `pages visited · screens: N (new X, static only Y, needs param Z, not seen W) · session lost? · next: /ui-tour capture`.

## capture [--target name] [--only id,id]
1. `npx playwright test -c ui-tour --project='capture-*'` (`--only a,b` → add `--grep "^(a|b)$"`).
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
1. `node ui-tour/figma.cjs [<run dir>]` (default: latest run) writes `<run>/figma/`: `images/`,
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

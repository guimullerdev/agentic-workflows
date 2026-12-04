# Ecosystem: libraries, tooling, Node, package managers

The registry facts below were checked with `npm view` on 2026-12-03. `deps-inventory.cjs` asks the
registry again on every run, so its output wins over this file when they differ.

## Resolution ladder (minimal change)
For each package that blocks React 17, stop at the first rung that works and is proven by tests:

0. **Keep.** The peer range already accepts 17. No change.
1. **Patch or minor in the same major** (`Min for 17 (same major)` in the inventory).
2. **Next major**, only if D3 shows that no breaking change in the changelog hits this code (cite file:line).
3. **Peer override, same version.** Use it when the package is unmaintained, or its next major is a rewrite,
   and it only uses public React APIs. The tests that exercise it are the proof. How to override depends on
   the manager (see "Commands"). With yarn classic and npm 6 a peer mismatch is only a warning, so there is
   nothing to override.
4. **`patch-package`** for a small fix in an unmaintained package (one file, a few lines).
5. **Replace the library.** Last resort, when rungs 0–4 failed. Choose the closest API, estimate the effort
   and list the files to change.

Prefer a **bridge version**, one that accepts both 16 and 17, so the library upgrade can be tested while
still on React 16. That separates library regressions from React regressions.

## Must match react exactly
`react-dom`, `react-test-renderer`, `@hot-loader/react-dom` → `17.0.2`. `react-is` → 17.x when it is a
direct dependency. `@types/react` and `@types/react-dom` → `^17` when TypeScript or JS type-checking is used.
`react-shallow-renderer` accepts 16 and 17 from 16.14.0.

## Testing stack
- **Enzyme.** There is no official adapter for 17. Swap `enzyme-adapter-react-16` for
  `@wojtekmaj/enzyme-adapter-react-17` (unofficial, latest 0.8.0, peer `react ^17`) in the setup file:
  ```js
  import Enzyme from 'enzyme';
  import Adapter from '@wojtekmaj/enzyme-adapter-react-17';
  Enzyme.configure({ adapter: new Adapter() });
  ```
  Enzyme is effectively unmaintained. Recommend React Testing Library for new tests; both can coexist.
  Do not rewrite tests as part of this migration.
- **Enzyme + a fresh resolution.** `enzyme@3.11` asks for `cheerio@^1.0.0-rc.3`, which now resolves to
  cheerio 1.x. That version imports `node:` built-ins, and jest before 28 fails with
  `Cannot find module 'node:stream'`. Any lockfile regeneration can trigger this, including the migration's.
  Pin `cheerio` to `1.0.0-rc.12` (npm `overrides`, yarn `resolutions`, pnpm `overrides`); verified on jest 24.
- **React Testing Library.** `@testing-library/react` 13+ requires React 18. Stay at or below **12.1.5**.
  `@testing-library/react-hooks` accepts 16.9–17 up to 8.0.1. `jest-dom` and `user-event` have no React peer.
- **jsdom ≥ 16.3** for `onFocus`/`onBlur` in tests (see breaking change 3). jest 24 bundles jsdom 11, and
  CRA 3 uses jsdom 14 through `jest-environment-jsdom-fourteen`. jest 25 bundles jsdom 15 and jest 26 bundles
  jsdom 16.4. The minimal fix is `jest-environment-jsdom-sixteen` (jsdom ^16.2.1, resolves to 16.3+): set it
  with `--env=jest-environment-jsdom-sixteen` or `testEnvironment`.
- **Unmount timing.** Tests that unmount and assert right away may need `act()` / `await`, because effect
  cleanup is asynchronous now.

## Build tooling
| Tool | Facts | Advice |
|------|-------|--------|
| react-scripts 3.4.x | jest 24.9 + jsdom 14, webpack 4.42, eslint 6, Babel 7.9, Node ≥ 8.10 | Runs React 17. Focus tests need jsdom 16 (env above). No automatic new JSX transform. |
| react-scripts 4.0.3 | jest 26.6 (jsdom 16.4), webpack 4.44, eslint 7, Babel 7.12, Node ^10.12 or ≥ 12 | Only needed for the new JSX transform or if the jsdom env swap fails. Brings eslint 7 and jest 26 changes: treat it as a separate, larger step. |
| react-scripts 5.0.1 | webpack 5, jest 27, eslint 8, Node ≥ 14 | Not needed for React 17. |
| craco / react-app-rewired | no React peer | Follow the react-scripts version they wrap. |
| Custom webpack + Babel 7 | React 17 needs nothing from Babel with the classic runtime | Leave as is. |
| Babel 6 (`babel-core` 6) | classic runtime only | React 17 works; the new JSX transform does not. |
| eslint-plugin-react | `settings.react.version` | If pinned to `16.x`, set `"detect"` or `"17.0"`, otherwise rules check against the wrong version. `plugin:react/jsx-runtime` exists from 7.23.0 (new JSX transform only). |
| TypeScript | `@types/react@17` | Move types with react. New JSX transform needs TS 4.1+. |
| Storybook | 5.3+ declares peer `*`; 6.x fine | Usually no change. |
| Next.js | 9.x declares `^16.6` | 10.0.0 is the first to accept 17 (10.2.3 is the last 10.x). |
| Gatsby | 2.31.0 first to accept 17 | Same major. |
| react-native-web | removed private exports | 0.13+: 0.12 and older import `react-dom/unstable-native-dependencies`, removed in 17 (verified in the tarballs). Its peer range `>=16.5.1` hides this. |

## Libraries (smallest version accepting 17 / last accepting both 16 and 17)
| Package | Min for 17 | Last for 16+17 | Note |
|---------|-----------|----------------|------|
| react-redux | 7.2.2 | 8.1.3 | v9 needs 18. Stay on 7.2.x. |
| redux-form | 8.3.8 | 8.3.10 | |
| react-router-dom | 5.x (peer `>=15`) | 6.30.6 | Stay on 5: v6 is a rewrite. |
| connected-react-router | 6.9.0 | 6.9.3 | |
| @material-ui/core | 4.11.2 | 4.12.4 | v4 final. MUI v5 (`@mui/*`) is a migration, not needed. |
| @material-ui/lab | 4.0.0-alpha.57 | 4.0.0-alpha.61 | |
| @material-ui/pickers | 3.3.10 | 3.3.11 | |
| antd | 3.x (peer `>=16`) | 5.29.3 | Stay on the current major. |
| react-bootstrap | 1.0.0 | 2.10.10 | |
| reactstrap | 8.7.0 | 9.2.3 | |
| semantic-ui-react | 2.0.2 | 2.1.5 | |
| styled-components | 4.x (`>=16.3`) | 6.7.0 | Stay. |
| mobx-react | 7.0.1 | 9.2.2 | 6.x peers `^16.8` only. |
| mobx-react-lite | 3.1.1 | 4.1.1 | |
| react-beautiful-dnd | 13.1.0 | 13.1.1 | Deprecated upstream. |
| react-dnd | 9.x (`>=16.8`) | 16.0.1 | |
| react-select | 3.2.0 | 5.10.2 | |
| formik | 2.0.8 | 2.4.9 | |
| react-final-form | 6.5.2 | 7.0.1 | |
| react-hook-form | 6.10.0 | 7.x | |
| react-intl | 5.10.0 | 8.1.2 | |
| react-i18next | 11.x (`>=16.8`) | 17.x | |
| react-datepicker | 3.6.0 | 9.1.0 | |
| draft-js | 0.11.7 | 0.11.7 | |
| react-modal | 3.12.1 | 3.16.3 | |
| react-toastify | 5.x (`>=15`) | 10.0.4 | |
| react-table | 7.6.2 | 7.8.0 | 6.x peers stop at 16 and v7 is a rewrite (hooks): prefer a peer override on 6.x. |
| react-virtualized | 9.22.4 | 9.22.6 | |
| recharts | 2.0.1 | 3.x | 1.x peers stop at 16 and 2.0 has breaking changes: compare a peer override on 1.8.x with 2.x. |
| react-chartjs-2 | 2.11.0 | 6.0.0 | |
| react-hot-loader | 4.13.0 | 4.13.1 | With `@hot-loader/react-dom@17.0.2`, or drop the alias. |
| @storybook/react | 5.3 (peer `*`) | 10.x | |
| react-query | 2.26.2 | 4.0.0 | |
| react-transition-group | 4.x (`>=16.6`) | 4.4.5 | |
| react-sortable-hoc | 2.0.0 | 2.0.0 | 1.x peers stop at 16. |
| @loadable/component | 5.10 (`>=16.3`) | 5.16.7 | |
| react-loadable | 5.5.0 (peer `*`) | 5.5.0 | Unmaintained but accepts 17. |
| @apollo/client | 3.x (`>=16.8`) | 3.14.1 | |
| notistack | 1.0.3 | 3.0.1 | |
| react-quill | 2.0.0 | 2.0.0 | |
| react-number-format | 4.4.2 | 5.4.5 | |
| react-copy-to-clipboard | 5.0.3 | 5.1.1 | |
| react-big-calendar | 0.33.2 | 1.20.0 | |
| react-slick | 0.27.13 | 0.31.0 | |
| react-pdf | 5.1.0 | 10.5.0 | |
| react-leaflet | 2.8.0 | 2.8.0 | v3 is a rewrite. |
| react-popper | 1.3.9 | 2.3.0 | |
| @fortawesome/react-fontawesome | 0.1.12 | 0.2.6 | |
| react-markdown | 5.0.3 | 8.0.7 | |
| react-onclickoutside | 6.10.0 | 6.13.2 | Uses document listeners: test click-outside. |
| react-day-picker | 7.4.9 | 10.0.2 | |
| framer-motion | 2.9.5 | 6.5.1 | |
| swr | 0.3.7 | 2.5.1 | |
| react-redux-toastr | 7.6.8 | 8.0.0 | |
| **recompose** | none (0.30.0 final) | — | Peers stop at 16, only public APIs: peer override + tests. |
| **react-dates** | none (21.8.0 final) | — | Peers stop at ^16.1.1: override + tests, replace only if tests fail. |
| **@reach/router** | none (1.3.4 final) | — | Peers stop at 16: override + tests. |
| **react-apollo** | none (3.1.5 final) | — | Deprecated: override + tests. Moving to @apollo/client 3 changes imports. |
| **enzyme-adapter-react-16** | none | — | Swap for `@wojtekmaj/enzyme-adapter-react-17`. |

Packages without a React peer (`react-color`, `react-grid-layout`, `rc-slider`, `enzyme-to-json`…) need
evidence from tests, not from peer ranges. D3 checks their changelog and issues for "React 17".

## Node and Docker
- **React 17 does not require a Node change.** The toolchain decides what Node can run it. Validate with the
  Node that builds production and leave any Node upgrade as a separate recommendation.
- **Which Node to validate with:** Dockerfile build stage, then CI, then `.nvmrc` / `.node-version` /
  `.tool-versions` / Volta, then `engines`. If they disagree, report the mismatch.
- **How to run that Node** (`NODE_CMD`, the `--node-cmd` prefix of `run-checks.sh`; never name it `PREFIX`, which breaks nvm): `fnm exec --using=<v> --`, `volta run --node <v> --`,
  `mise exec node@<v> --`, `source ~/.nvm/nvm.sh >/dev/null && nvm exec <v>`, or
  `docker run --rm -e CI=true -v "$APP":/app -w /app node:<v>`. If the version is missing, adding it with the
  user's manager (`fnm install <v>`, `nvm install <v>`) is fine; never change the default alias. With Docker,
  run every step in the container, because node_modules built on Linux do not run on macOS.
- **Apple Silicon:** Node 15 and older have no darwin-arm64 build (nvm compiles from source or needs Rosetta).
  Prefer the `node:<v>` image. Old native modules (node-sass 4) may need `--platform linux/amd64`.
- **webpack 4 on Node ≥ 17** fails with `ERR_OSSL_EVP_UNSUPPORTED` / `error:0308010C:digital envelope routines::unsupported`
  (OpenSSL 3 dropped MD4). Options: stay on Node 16, `NODE_OPTIONS=--openssl-legacy-provider` as a stopgap, or webpack 5
  (CRA 5). This blocks a Node upgrade, not the React upgrade.
- **node-sass** is deprecated ("Node Sass is no longer supported", per npm) and each major supports specific
  Node versions. If Node changes, move to `sass` (dart-sass) with a sass-loader that supports it.
- **Node end of life:** check at run time with `curl -s https://endoflife.date/api/nodejs.json` and report the
  status of the pinned version.
- **Docker image:** report the base image of each stage (`FROM node:<v>-alpine AS build`, `nginx` for serving).
  Alpine plus native modules (node-gyp) need `python3 make g++`; changing the base image is out of scope.

## Package managers
- **npm 6 vs 7+.** Node 14 and older bundle npm 6, which only warns on peers and ignores `overrides`. On npm 7+
  the same manifest can fail with `ERESOLVE`. The report must say what happens on both. `peer-check.sh` uses the
  local, modern npm to show the npm 7+ view.
- **npm `overrides`** (npm ≥ 8.3; `$react` points to the root's own `react` version, so `react` must be a
  direct dependency). Verified: with `"overrides": { "<pkg>": { "react": "$react" } }` a plain `npm install`
  resolves, but `--strict-peer-deps` still fails, because the peer range itself does not change. Say which of
  the two the team's CI uses.
- **yarn classic** prints `incorrect peer dependency` warnings and never fails on peers.
- **yarn berry** (2–4) also only warns (`YN0060` in 4.x; list them with `yarn explain peer-requirements`); the
  install exits 0. `packageExtensions` in `.yarnrc.yml` can **add** a missing peer or dependency but **cannot
  widen an existing peer range** (verified on 4.5.3: the warning stays). Nothing to override; record the warning.
- **pnpm**: pnpm 8 links a mismatched peer without failing; pnpm 10+ warns, `pnpm peers check` lists the issues,
  and `strict-peer-dependencies=true` fails. To accept a range use `peerDependencyRules.allowedVersions`: in
  `pnpm-workspace.yaml` on pnpm 10+ (pnpm 12 ignores the `pnpm` field of package.json, verified), in the
  package.json `pnpm` field on older versions. `overrides` moved the same way.

### Commands
| Action | npm | yarn classic | yarn berry | pnpm |
|--------|-----|--------------|------------|------|
| Add exact | `npm install --save-exact react@17.0.2 react-dom@17.0.2` | `yarn add --exact react@17.0.2 react-dom@17.0.2` | `yarn add -E react@17.0.2 react-dom@17.0.2` | `pnpm add -E react@17.0.2 react-dom@17.0.2` |
| Add dev exact | `npm install -D -E react-test-renderer@17.0.2` | `yarn add -D -E react-test-renderer@17.0.2` | `yarn add -D -E …` | `pnpm add -D -E …` |
| Remove | `npm uninstall <pkg>` | `yarn remove <pkg>` | `yarn remove <pkg>` | `pnpm remove <pkg>` |
| Why installed | `npm explain <pkg>` / `npm ls <pkg> --all` | `yarn why <pkg>` | `yarn why <pkg>` | `pnpm why <pkg>` |
| Peers per version | `npm view "<pkg>@>=<v>" version peerDependencies --json` | `yarn info <pkg>@<v> peerDependencies` | `yarn npm info <pkg>@<v> --fields peerDependencies` | `pnpm view …` |
| Outdated | `npm outdated` | `yarn outdated` | `yarn upgrade-interactive` (interactive: avoid) | `pnpm outdated` |
| Peer override (rung 3) | `"overrides": { "<pkg>": { "react": "$react", "react-dom": "$react-dom" } }` (npm ≥ 8.3; strict mode still fails) | not needed (warning only) | not needed (warning only; `packageExtensions` cannot widen an existing range) | `peerDependencyRules: { allowedVersions: { "<pkg>>react": "17" } }` in `pnpm-workspace.yaml` (pnpm 10+) or the package.json `pnpm` field (older) |
| Force one React copy | `overrides` | `"resolutions": { "**/react": "17.0.2" }` | `resolutions` | `overrides` (pnpm-workspace.yaml on 10+, `pnpm.overrides` before) |
| Last resort | `.npmrc` `legacy-peer-deps=true` (project-level; affects every package) | — | — | already the default (`strict-peer-dependencies=false`) |

Never mix managers in the worktree: use the one the lockfile says. The other one runs only in
`peer-check.sh` scratch folders.

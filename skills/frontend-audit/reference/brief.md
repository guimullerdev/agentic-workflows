# Writing the brief

## 1. Does the task need UI?

**yes** when at least one holds (cite which in the `ui:` reason):
- An acceptance criterion describes something a user **sees or does**: sees, lists, filters, clicks,
  fills, submits, uploads, downloads, is redirected, gets a message or error; or names a screen, page,
  modal, button, field, menu, table or email rendered by the app.
- The backend adds an endpoint or field a criterion says the user will use.
- The backend **changes** something the front end already consumes: renamed/removed field, new
  required request field, new enum value, changed pagination or error format, new status code or
  validation. Find consumers: `api.endpoints` in `$W/scan/fe-scan.json`, then grep the API client
  files for the path and the resource name (paths are often built from variables).
- A permission or role changes (guard, menu entry, hidden or disabled action), a new error reaches the
  user (message, i18n key), or a feature flag gates the behavior.

**no** (`ui: no — <reason>`): batch job, internal service call, migration, infrastructure, logging,
**and** no consumer found. **unclear**: vague criterion, mockup mentioned but missing, screen in another
product → open question. **other-repo**: no front-end app in this repository → list the points
without `files:` so the caller can plan them in the right repo.

## 2. Points per layer

One point per layer and screen, at most ~10. Take files and examples from the map's recipes, else from
the scan. Reuse beats creation: an existing function goes in `like:`, not in `files:`.

| Layer | Question |
|---|---|
| `route` / `nav` | new path or param? menu entry, link from another screen? |
| `screen` / `component` | new page or a section of one? a shared component (blast radius)? |
| `state` / `data` | where the data lives; new or changed client function and mapping? |
| `form` / `states` | fields and validation matching the backend; loading, empty, error, no permission |
| `permissions` / `texts` | guard, hidden action; i18n keys and error messages |
| `test` / `manual` | unit test with the API mocked like the project does; what a person checks in the browser |

Constraints line: language, component style, test library, state/data pattern, "no new
dependencies", React version limits (no hooks below 16.8).

## 3. Format of `$W/brief.md`

`fe-check.cjs` parses three things, so keep them exact: the `ui:` line, the ``app-dir: `<folder>` ``
line (`.` for the root), and each point as ``- [ ] P<n> <layer>: <what> — files: `a`, `b` — like: `c` ``.
`files:` are paths relative to `app-dir` that the task must **create or change**; `like:` is not checked.
A point without `files:` (manual QA, reuse, a decision) is reported as `manual`.

```markdown
# Front-end brief — PROJ-124 rental details

ui: yes — AC2 "user sees the rental details"; GET /api/rentals/:id has no consumer yet
app-dir: `apps/web`

## Points
- [ ] P1 route: register `/rentals/:id` behind `PrivateRoute` — files: `src/App.js` — like: `src/App.js:6`
- [ ] P2 screen: loading, not found, error and data states — files: `src/pages/Rentals/RentalDetails.jsx` — like: `src/pages/Customers/CustomerDetails.jsx`
- [ ] P3 data: reuse `getRental(id)` — like: `src/services/api.js:3`
- [ ] P4 test: the four states, API mocked — files: `src/pages/Rentals/__tests__/RentalDetails.test.js`
- [ ] P5 manual: `/rentals/1` shows data, `/rentals/999` shows not found

## Acceptance criteria → points
- AC2 → P1, P2, P3, P4

## Constraints
- JavaScript, function components with hooks (React 16.13); enzyme tests; antd 3; no new dependencies.

## Verify
- test: `CI=true yarn test src/pages/Rentals --watchAll=false` · lint: `yarn lint` · manual: P5

## Open questions
- Text of the not-found message (AC2 does not say).
```

## 4. Migration task (React 16 → 17 report)

The task links `docs/react-17-migration-report-<date>.md` and its patch: the report is the source.
- `ui: yes — React 16 → 17 migration, report <path> (<decision>)`; `NO-GO` → `unclear`, the open
  question is the blocking item.
- `files:` = `git apply --stat <patch>` (relative to `app-dir`), so `check` proves every file was touched.
- Points: `P1 deps` (report §4 steps A–C; `package.json`, lockfile) · `P2 test setup` (§7 fixes) ·
  `P3 code` (§6 items needing a change) · `P4 checks` (install, lint, tests, build on the §2 Node; counts
  match §3 "after") · `P5 manual` (every §10 line, plus e2e suites §12 marks as not run).
- Constraints: no Node, package-manager, bundler or test-runner change; no refactors; §5.3/§5.5 packages
  stay; overrides only where the report records them; JSX transform only if Step E was applied.
- `git apply --check` fails (base moved): redo §4 with the report's commands, never hand-edit the lockfile.
- In `check`, `deps-changed` and lockfile warnings are expected: compare with §5.1.

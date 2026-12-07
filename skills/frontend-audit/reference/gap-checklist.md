# Front-end gap checklist

## 1. Does this phase or acceptance criterion need UI?

**Yes** when at least one holds (cite which):
- The criterion describes something a user **sees or does**: sees, shows, displays, lists, filters,
  sorts, searches, clicks, selects, fills, submits, uploads, downloads, exports, navigates, is
  redirected, is notified, gets a message / error / confirmation; or names a screen, page, tab,
  modal, button, field, menu, table, badge or email template rendered by the app.
- The backend scope **adds** an endpoint or field that a criterion says the user will use.
- The backend scope **changes** something the front end already consumes (F2 found a consumer):
  renamed or removed field, new required request field, new enum value, changed pagination or
  error format, new status code, new validation. The front end must adapt or it breaks.
- A **permission or role** changes → route guard, menu entry, hidden or disabled action.
- A new **error code or validation** reaches the user → message and i18n key.
- A **feature flag** gates the behavior → the UI reads it.

**No** (`UI: none — <reason>`) when the work is a batch job, internal service-to-service call,
migration, infrastructure, logging or metrics with no visible effect, **and** F2 found no consumer.

**Unclear** → open question with the source key: vague criterion ("support X", "improve Y"), a
design or mockup mentioned but not attached, or the screen exists in another product.

**Other repo** → the front end is not in this repository (K1). List it; do not plan it here.

## 2. Layers (each `yes` becomes a Scope bullet and a likely file from the map's recipes)

| Layer | Question | Where (map section) |
|---|---|---|
| Route | New path, or a param/query on an existing one? | §4 routing file |
| Navigation | Menu, breadcrumb, link from another screen? | §4 menu file |
| Screen | New page, or a section on an existing one? | §3 / §8 add a screen |
| Component | New reusable piece, or a change to a shared one (blast radius)? | §6 examples |
| State | Where the data lives: store slice, query cache, context, local? | §5 store |
| Data | New or changed client function, request/response mapping? | §5 API client |
| Form | Fields, validation rules matching the backend's, submit + server errors? | §6 form example |
| States | Loading, empty, error, success, no permission? | §6 list example |
| Permissions | Guard, hidden action, disabled button? | §4 guards |
| Texts | i18n keys, error messages? | §1 i18n |
| Tests | Unit test per screen/component; mocked API? | §7 |
| Manual QA | What a person checks in the browser (e2e if the project has it)? | §1 E2E |

## 3. Writing the amendment (mode `plan`)

- **Contract first.** If backend and front end are in the same plan, the phase that creates the
  endpoint states the contract in its Scope (method, path, request and response fields, error
  codes). The front-end task can then run against a mock in parallel instead of waiting.
- **One PR per task** (default): small UI change (≤ 2 front-end files) → add bullets to the
  same phase. Bigger → a new phase `Phase N — <screen> (UI)`, `Depends on: Phase <backend>` (or no
  dependency if the contract is fixed and the UI mocks it), same `Jira` key.
- **One PR per ticket** (the project says so, e.g. `PR granularity: ticket` in `CLAUDE.md`): the UI work goes into the **same phase** as the ticket (same key, same
  PR). Never create a phase with a new or invented key. Too big → split the ticket into two phases
  with the same key (they share the branch).
- Fill, in the phase: `**UI:**` (screens/routes, e.g. `/rentals/:id details page — new`), Scope
  bullets prefixed `UI:`, Likely files from the recipes, and **verifiable** done criteria:
  `<one-test command> <path>` green; the screen shows loading, empty, error and data states;
  a manual QA line with the route and the action to try.
- Out of scope stays explicit (e.g. "visual redesign", "mobile layout") so the agent does not expand.

Example amendment (task granularity, backend phase 2 adds `GET /api/rentals/:id`):

```markdown
## Phase 3 — Rental details screen (UI)

- **Goal:** the user opens a rental from the list and sees its details.
- **Jira:** `PROJ-124`
- **Depends on:** Phase 2
- **Scope:**
  - UI: route `/rentals/:id` (guarded) in `src/App.js`, link from `RentalList`.
  - UI: `src/pages/Rentals/RentalDetails.jsx` with loading, not-found and error states.
  - UI: `getRental(id)` in `src/services/api.js`.
- **UI:** `/rentals/:id` details page — new.
- **Out of scope:** editing a rental.
- **Likely files:** `src/App.js`, `src/pages/Rentals/RentalDetails.jsx`, `src/services/api.js`, `src/pages/Rentals/__tests__/RentalDetails.test.js`
- **Done criteria:** `CI=true yarn test src/pages/Rentals` green; manual QA: `/rentals/1` shows the
  rental, `/rentals/999` shows "not found".
- **Risk:** the 404 message text is not specified (open question).
- [ ] done
```

## 4. React upgrade interplay

- React 16 with a `/react-17-migration` report:
  - `GO` / `GO WITH CONDITIONS` → the patch can become a phase: "Apply React 17 migration" with
    Scope `git apply docs/react-17-migration-<date>.patch` + the report's conditions, Done criteria
    = the report's final checks (install, lint, test, build) green. It touches `package.json`, the
    lockfile and the test setup: it runs **alone in its batch**, never in parallel with UI phases.
    Put it before the UI phases when the UI work depends on its fixes (e.g. the enzyme adapter),
    otherwise after them, never in the middle of a ticket.
  - `NO-GO` → UI phases proceed on 16; note the blocking items in the map §10.
- React 16 without a report → recommend `/react-17-migration --assess-only`; do not block the plan.
- React 17 has no new APIs, so UI tasks never *require* it. They only conflict with it on shared files.

## 5. Brief for a migration task (React 16 → 17 report)

The task links a `react-17-migration` report (`docs/react-17-migration-report-<date>.md`) and its patch.
The report is the source of the points; do not re-derive them from the scan.
- `ui: yes — React 16 → 17 migration, report <path> (<decision>)`. Decision `NO-GO` → `ui: unclear` and
  the open question is the report's blocking item.
- `files:` come from `git apply --stat <patch>` (relative to `app-dir`), so `check` proves every file of
  the patch was touched.
- Points, one per report section:
  - `P1 deps`: Steps A–C (§4) — files: `package.json`, the lockfile — like: the report's commands (§4, §11).
  - `P2 test setup`: the fixes in §7 that touch test config (e.g. enzyme adapter) — files: from the patch.
  - `P3 code`: each §6 item marked as needing a change — files: from the patch.
  - `P4 checks`: install, lint, typecheck, tests, build on the Node in §2; the counts must match the
    report's "after" column (§3), and a failure that also fails on the base is pre-existing (§3).
  - `P5 manual`: every line of §10, plus the e2e suites listed in §12 as not run.
- Constraints: the report's rules hold — no Node, package manager, bundler or test-runner change; no
  refactors; unused (§5.3) and deprecated (§5.5) packages stay; overrides, resolutions or
  `--legacy-peer-deps` only where the report records them; the new JSX transform only if Step E was applied.
- Base moved since the report (`git apply --check <patch>` fails): never force or hand-edit the lockfile;
  redo §4 step by step with the report's commands on the current base, re-run P4, and say so in the PR.
- In `check`, `deps-changed` and lockfile warnings are expected: compare the list with §5.1 and put each
  change and its reason in the PR. Any FAIL still blocks.

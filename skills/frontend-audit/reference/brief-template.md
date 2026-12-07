# Brief template

`brief` writes `.frontend-audit/brief.md` in this format. `scripts/fe-check.cjs` parses three things,
so keep them exact:
- the line `ui: yes | no | unclear | other-repo` (a reason may follow after ` — `);
- the line ``app-dir: `<folder relative to the repo>` `` (`.` for the root);
- each point: ``- [ ] P<n> <layer>: <what> — files: `a`, `b` — like: `c` ``.
  `files:` are paths relative to `app-dir` that the task must **create or change**. `like:` is an
  example to copy and is not checked. A point without `files:` (manual QA, reuse, a decision) is
  reported as `manual` and verified by reading.

Layers: `route`, `nav`, `screen`, `component`, `state`, `data`, `form`, `states`, `permissions`,
`texts`, `test`, `manual`. One point per layer and screen; at most ~10 points. `ui: no` → no points,
only the reason; `ui: other-repo` → the points the other repository needs, without `files:`.

---

```markdown
# Front-end brief — PROJ-124 rental details

ui: yes — AC2 "user sees the rental details"; GET /api/rentals/:id has no front-end consumer yet
app-dir: `apps/web`
task: PROJ-124 · base: origin/develop · generated: <YYYY-MM-DD> at <short sha>

## Points
- [ ] P1 route: register `/rentals/:id` behind `PrivateRoute` — files: `src/App.js` — like: `src/App.js:6`
- [ ] P2 nav: link each row of the list to its details — files: `src/containers/RentalList.js`
- [ ] P3 screen: details page with loading, not found, error and data states — files: `src/pages/Rentals/RentalDetails.jsx` — like: `src/pages/Customers/CustomerDetails.jsx`
- [ ] P4 data: reuse `getRental(id)` — like: `src/services/api.js:3`
- [ ] P5 texts: keys `rental.details.*` — files: `src/i18n/en.json`, `src/i18n/pt.json`
- [ ] P6 test: renders the four states with the API mocked — files: `src/pages/Rentals/__tests__/RentalDetails.test.js` — like: `src/pages/Customers/__tests__/CustomerDetails.test.js`
- [ ] P7 manual: open `/rentals/1` (data) and `/rentals/999` (not found)

## Acceptance criteria → points
- AC1 "the list links to the details" → P1, P2
- AC2 "user sees the rental details" → P3, P4, P5, P6

## Constraints
- JavaScript, function components with hooks (React 16.13); no TypeScript files.
- Tests with enzyme (`@testing-library/react` is not installed); API mocked with `jest.mock('../../services/api')`.
- antd 3 components only; texts through `react-intl`; no new dependencies.

## Verify
- test: `CI=true yarn test src/pages/Rentals --watchAll=false`
- lint: `yarn lint`
- manual: P7

## Open questions
- Text of the not-found message (AC2 does not say).

## Readiness
- Map missing: built from the scan for this brief; `map --write` saves it for the next tasks.
```

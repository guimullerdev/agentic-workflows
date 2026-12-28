---
name: amplitude-migration
description: >-
  Assesses a project's move from Heap Analytics and Optimizely to Amplitude (Analytics, Experiment,
  Session Replay) and designs the target, without touching application code. It inventories what is
  tracked today (events, properties, identity, experiments, wrappers, snippets, server calls), which
  personal data leaves in each call, the pages and forms, Node and package versions, CSP and consent.
  It writes a markdown report with Mermaid diagrams, risks and a list of fields for the user to
  allow, mask or drop, and then turns those answers into a tracking plan, a generic wrapper with
  personal-data filtering and a phased plan. Use when the user says "migrate Heap to Amplitude",
  "replace Optimizely with Amplitude", "assess the Amplitude migration", "what are we tracking
  today?", "create an Amplitude wrapper", answers what may be captured ("CPF can be sent, CNPJ
  cannot") after an assessment, or types /amplitude-migration.
argument-hint: "[assess | decide <what may be captured>] [--package <dir>] [--region US|EU] [--lang <code>]"
---

# amplitude-migration

Two modes, run in this order:

| Mode | Does | Writes in `docs/amplitude-migration/` |
|---|---|---|
| `assess` (default) | reads the project, compares it with Amplitude, lists the risks and the open decisions | `assessment.md`, `decisions.md` |
| `decide <answers>` | records what the user allows or forbids and designs the target from it | updates `decisions.md`; `tracking-plan.md`, `architecture.md` |

No mode given: `decisions.md` exists and the message says what may or may not be captured → `decide`. Otherwise `assess`.

## Non-negotiable rules
- **Read-only on the application.** Write only in `docs/amplitude-migration/` and a temp folder. No dependency
  install in the project, no code change, no commit. Implementation is a later task (step D5).
- **The user decides what is captured.** Recommend, never decide. A field with no answer is `pending`, and
  `pending` means **not sent**. Existing tracking is not permission: "Heap already gets the CPF" is a finding.
- **Secrets are not a choice.** Passwords, tokens, one-time codes, CVV and full card numbers are always `drop`.
  If the user asks to send one, say why not and keep `drop`.
- **Never copy real data or keys** into the report: no `.env` values, API keys, tokens, or personal data found in
  fixtures or logs. Names and `file:line` only.
- **Every claim has evidence:** `file:line`, a line of the inventory, or a documentation URL. What the code cannot
  show (events defined in the Heap UI, running experiments, tag-manager tags) goes under "Not visible in the code",
  never as "does not exist".
- **Check versions and docs live.** Facts in `reference/` carry a date. Confirm the ones the recommendation depends
  on: any page of `https://amplitude.com/docs/` returns markdown with `.md` appended; the index is `/docs/llms.txt`.
- Reports in `--lang` (default: the language the user writes in). Event names and code follow the project.

## assess

### A1. Scope
`SKILL_DIR` = this skill's folder. `R` = repository root, `APP` = `$R/<--package or .>`, `ART` = `mktemp -d`.
Monorepo with several apps that track and no `--package` → list them and ask which. Existing `assessment.md` → update
it and keep every decision already taken. Read `CLAUDE.md`, `README` and any tracking or privacy document.

### A2. Inventory (both in parallel)
```bash
node $SKILL_DIR/scripts/scan.cjs --project $APP --out $ART
node $SKILL_DIR/scripts/versions.cjs --project $APP --out $ART --probe @amplitude/analytics-browser,@amplitude/experiment-js-client
```
Read `$ART/inventory.md` and `$ART/versions.md`. For a mobile or server project, probe that SDK instead.

### A3. Read what the scan cannot resolve
The scan reads text. Open the code for each of these, and correct the inventory:
1. **Wrappers** with 0 calls or listed under "import not confirmed": find the real callers and rerun with
   `--wrappers a,b`.
2. **Dynamic events** and **open payloads** (`...form`, `props`): follow the variable to its source and list the
   real values. An open payload that reaches a form or an API response is a high risk.
3. **Personal data by value**, not by name: `value`, `label`, `query`, search terms, free text, error messages,
   URLs, page titles, and `identify()` arguments.
4. **Load order:** where each tool starts, whether consent comes first, who else reads `window.heap` or
   `window.optimizely`.
5. **Data sent to our own servers:** Heap or Optimizely ids, variants or session ids put in API calls, headers,
   cookies, hidden fields or the `dataLayer`. Search for `getUserId`, `getSessionId`, `getIdentity`, `get('state')`,
   `optimizelyEndUserId`, `_hp2_`. Something downstream depends on them.
6. **Autocapture gap:** Heap records clicks, page views and form changes with no code. Zero `heap.track` calls does
   not mean nothing is captured. List the pages and what Heap collects there.

More than ~40 events or ~300 routes: group by area and read each area in turn. Use subagents only if the user asks.

### A4. Compare with Amplitude
Read `reference/mapping.md` (API by API, plus the risk checklist: go through **every** line and record hit, not
applicable, or unknown) and `reference/amplitude.md` (packages, versions, limits, autocapture, consent, CSP).
Decide and justify: which package, Web Experiment or Feature Experiment for each experiment, Node and bundler
compatibility, region, and whether a wrapper is needed (`reference/architecture.md` → "Do we need a wrapper").

### A5. What should be measured
From routes, forms and current events, list the critical journeys (sign-up, login, search, purchase, the main task
of the product). For each: the business question, events that exist, gaps, events to retire. Propose names as
`[Noun] [Past-Tense Verb]` in Title Case unless the project already has a convention. Mark proposals as proposals.

### A6. Personal data
Read `reference/privacy.md`. Give each field one row in `decisions.md`, whether it is sent today, sits in a form, or
shows in a URL or title. Group identical fields across screens. Recommend; leave the decision `pending`.

### A7. Write and hand over
Fill `reference/report-template.md`: `assessment.md` with the Mermaid diagrams (today, target, sign-in sequence) and
`decisions.md`. Check before finishing:
- every event, flag and identity call of the inventory is in the report, or its exclusion is explained;
- every risk has evidence, impact, and an action;
- Mermaid: labels with punctuation are in double quotes, no `end` as a node id; render it if a renderer is at hand;
- no secret or personal value: search both files for `@`, long digit runs and the names in `.env*`.

Tell the user, in this order: verdict and effort, the 3–5 risks that matter, what is sent today that should not be,
then the pending decisions as a short numbered list to answer in one message ("D-001 allow, D-002 mask…" or free
text). List what you need from the tools' own screens (A3.6 and "Not visible in the code").

## decide

### D1. Read the answers
Needs `decisions.md`; missing → run `assess` first. Accept ids or free text ("CPF can go, CNPJ cannot, e-mail only
hashed"). Map each answer to its rows and set `decision`, `scope` (which events) and the date. Ask only when an
answer fits two rows with different outcomes. What was not answered stays `pending` = not sent.
For a decision against the recommendation, record it as the user's and state the consequence in one line.

### D2. Check that the repository still matches
Rerun `scan.cjs`. New events or fields since the assessment become new `pending` rows. Say so.

### D3. Tracking plan
`tracking-plan.md`, from the template: one row per event (new name, trigger, properties with type and example that is
not real data, source `file:line`, old Heap or Optimizely name, action: keep, rename, merge, drop, new), user
properties, identity rules, experiments. No `pending` or `drop` field appears as a property.

### D4. Architecture
`architecture.md`, from `reference/architecture.md`: folder and files in the project's own structure and language,
adapted from `template/` (typed catalog, allowlist, personal-data filter, consent, no-op without a key), autocapture
settings, environment variables, CSP changes, tests, coexistence with the old tools, rollout and rollback.
Show the parts of `template/` that change for this project; do not paste it whole.

### D5. Phases
End `architecture.md` with phases that each fit a PR and can be reverted: wrapper with the old tools behind it →
Amplitude in parallel → parity check → experiments → removal of Heap and Optimizely (packages, snippets, CSP, env,
cookies, types, mocks). Then offer `/plan-create` to turn them into `docs/PLAN.md`. Do not start implementing.

## References (read when the step needs them)
- `reference/amplitude.md`: packages, versions, autocapture, consent, CSP, limits, experiments, with sources.
- `reference/mapping.md`: Heap and Optimizely calls → Amplitude, and the risk checklist.
- `reference/privacy.md`: field classes, the possible decisions, where each one is enforced.
- `reference/architecture.md`: when a wrapper pays off, its contract, autocapture that does not leak, tests, rollout.
- `reference/report-template.md`: structure of the four files.
- `template/`: reference wrapper in TypeScript (`events.ts`, `privacy.ts`, `client.ts`).

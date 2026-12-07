# Handing the migration to an agent

This skill never commits. To turn its result into a PR, give an agent (or a teammate) a task with the
inputs below. The report is the spec; the patch is the reference implementation the skill validated.

## What to give the agent

| Input | Why | Required |
|---|---|---|
| Report `docs/react-17-migration-report-<date>.md` | verdict, ordered steps with commands, incompatibilities, manual QA | yes |
| Patch `docs/react-17-migration-<date>.patch` | the exact diff the skill validated | yes |
| `BASE_SHA` (report §11) | the patch applies cleanly only on that commit | yes |
| Node version (report §2) | the lockfile format and the results depend on it | yes |
| Answers to the open decisions (report §1) | the conditions of a GO WITH CONDITIONS | if any |

Never give it the artifacts folder, the logs, or `.env` / `.npmrc` contents.

Where to put the report and the patch: attached to the ticket, or committed on a branch the agent can
fetch (an agent on another machine cannot read your local `docs/`). The final PR may keep the report in
`docs/` if the team wants it; it never keeps the `.patch` file.

## Task text (copy and fill)

```markdown
# Migrate <app> from React 16 to 17.0.2

## Context
- Assessed with `react-17-migration` on <date> against `<base>` at `<BASE_SHA>`: **<GO | GO WITH CONDITIONS>**.
- Report: <link or path>. Patch: <link or path>.
- Decisions already taken: <answers to the report's open decisions, or "none">.

## Do
1. If you have `frontend-audit`: run `/frontend-audit brief "<this task>"` first; it turns the report into points.
2. Branch from `origin/<base>`. Run `git apply --check <patch>`; if it passes, `git apply <patch>`.
   If it fails (the base moved), redo report §4 step by step with its commands on the current base.
   Never hand-edit the lockfile and never add `--force` / `--legacy-peer-deps` the report does not record.
3. On Node <version>: install, lint, typecheck, tests and build with the commands in report Appendix A.
4. Walk every line of the manual QA checklist (report §10) on the dev server; note the result of each.
5. If you have `frontend-audit`: run `/frontend-audit check` and fix every FAIL before the PR.

## Done when
- Results match the report's "after" column (§3): tests <passed>/<total> (or the base's current count
  with no new failures), build green, no new lint errors, no new React warnings.
- Dependency changes equal report §5.1; every override or resolution carries the report's reason.
- Every §10 line is checked; the e2e suites in §12 are run or listed as not run.

## Out of scope
- Node, package manager, bundler or test-runner changes; refactors; removing unused (§5.3) or replacing
  deprecated (§5.5) packages; the new JSX transform (unless the report applied Step E); React 18.

## PR
- Title: `<KEY> chore: migrate React 16 to 17.0.2` (or the project's PR title pattern).
- Description: verdict and report link, baseline vs after table (§3), dependency changes (§5.1),
  manual QA results, what was not verified (§12).
```

## Notes
- Run it alone: it touches `package.json`, the lockfile and the test setup, so other front-end tasks on
  the same base conflict with it. Before or after them, never in parallel.
- Model: when the patch applies cleanly the task is mechanical (small model is enough); when the base
  moved it needs judgment (a stronger model with high effort), because each step must be redone and verified.

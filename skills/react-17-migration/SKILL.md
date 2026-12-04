---
name: react-17-migration
description: >-
  Assesses and test-migrates a legacy React 16 (JS/JSX) project to React 17 in a worktree
  created from the up-to-date develop branch, without committing. It inventories dependencies
  (used and unused, React peer ranges, deprecated packages), reads the docs, CLAUDE.md, CI,
  Docker and Node pins, and runs a baseline of install, lint, tests and build. Then it upgrades
  the blocking libraries and React to the latest 17.x, applies the code changes and re-runs
  everything, cross-checking peers with npm and yarn. It ends with a markdown report in docs/
  listing versions, breaking changes, incompatibilities and fixes. Use when the user says
  "migrate React 16 to 17", "upgrade React to 17", "is this project ready for React 17",
  "assess the React upgrade", or types /react-17-migration.
argument-hint: "[--base develop] [--package <dir>] [--target 17.x] [--node <major>] [--assess-only] [--jsx-transform] [--lang <code>]"
---

# react-17-migration

The session model (Sonnet 5.5) orchestrates and is the **only** writer in the migration worktree.
Haiku and Sonnet subagents read, research and experiment in parallel (see "Agents"). Built to run
unattended in **Auto** permission mode: every action is local and reversible.

## Non-negotiable rules
- **Never commit, push, merge, rebase or open a PR.** Never switch the user's checkout to another branch.
  The only git writes allowed are `git fetch`, a fast-forward of local `develop`, and
  `git worktree add` (plus `git add -N` inside the migration worktree, to build the patch).
- Everything runs in a **detached worktree at the tip of `origin/<base>`**. Files outside the worktree,
  the artifacts folder and the scratch folders are only read, except the report and patch copied to
  `<repo>/docs/` at the end (left untracked).
- **Minimal change.** For each package, try in this order: keep it → patch/minor in the same major →
  next major → peer override with tests as proof → replace the library (last resort, with a reason).
  See the ladder in `reference/ecosystem.md`.
- **One variable at a time.** Do not change Node, package manager, bundler or test runner as part of
  the React migration. Those go in the report as separate recommendations.
- **Baseline first.** A failure that already exists on `develop` is pre-existing, not a regression. Do
  not fix unrelated problems (no `eslint --fix` on the whole codebase, no refactors). Record them.
- Never hand-edit a lockfile, run `npm audit fix --force`, install globally (`-g`), use `sudo`, or
  change user-level config (`npm config set`, `git config`, the nvm default alias).
- Every `--legacy-peer-deps`, `overrides`/`resolutions`, `patch-package` or `--force` is a recorded
  decision in the report, with the reason and the test that proves it safe. Never use one silently.
- Never print `.npmrc` contents (it may hold tokens). No AI attribution in the report.
- **Auto mode:** if a command is blocked, do not look for a variant that gets around it. Mark the step
  `not verified (blocked)` in the report and continue. Run installs, tests and builds in the background
  and wait for the completion notice; do not poll.

## Arguments
`--base` (default `develop`) · `--package <dir>` (app folder in a monorepo; default the repo root) ·
`--target` (default: latest 17.x from `npm view react@17 version`, today 17.0.2) · `--node <major>`
(override the detected Node) · `--assess-only` (stop after step 5: plan validated, nothing migrated) ·
`--jsx-transform` (also try the new JSX transform as a last, separate step) · `--lang` (report language;
default: the language the user is writing in).

## Steps
Keep a call log as in `run-phase`: before each Agent call print
`▶ <id> <task> → <agent> · <model>` and on return `✔/✖ <id> — <one line>`. Keep every line for the report.

### 0. Variables
`SKILL_DIR` = this skill's base directory (shown when the skill loads). `R` = `git rev-parse --show-toplevel`.
`STAMP` = `date +%Y%m%d-%H%M`. `WT` = `$(dirname $R)/$(basename $R)-react17-$STAMP`. `ART` = `$WT.artifacts`.
`APP` = `$WT/<--package or .>`. `TARGET` = `--target` or `npm view react@17 version`.

### 1. Preflight: base branch and worktree
1. `git -C $R fetch origin <base>`. No `origin/<base>` → stop and ask for `--base`.
2. Bring local `<base>` up to date without touching the user's work: if it is checked out and clean,
   `git -C $R merge --ff-only origin/<base>`; if it is not checked out, `git -C $R fetch origin <base>:<base>`;
   if it is checked out with uncommitted changes, or has commits not on origin, leave it and note it in the report.
3. `git -C $R worktree add --detach $WT origin/<base>`; record `BASE_SHA` (`git -C $WT rev-parse HEAD`). `mkdir -p $ART`.
4. Stop and ask when: React in `APP/package.json` is not 16.x (already 17+ → say so and stop), or the repo is a
   monorepo with several React apps and no `--package`.

### 2. Discovery (in parallel, one message)
- Main session: `bash $SKILL_DIR/scripts/detect-env.sh $APP > $ART/env.md` and
  `node $SKILL_DIR/scripts/code-scan.cjs --project $APP --out $ART`.
- Subagent **D1 discovery** (Explore · haiku): project facts from docs, CLAUDE.md, CI, Docker and configs.
  Prompt and return format in `reference/subagents.md`.
- **Pick the Node to validate with** (`reference/ecosystem.md` → "Node and Docker"): the version that builds
  production (Dockerfile build stage), else CI, else `.nvmrc`/`.node-version`/Volta, else `engines`.
  Build `NODE_CMD` for `run-checks.sh` with the user's version manager (fnm, nvm, volta, mise, asdf), or Docker
  when none has it. If neither works, use the local Node and flag every result as "validated on Node X, not Y".
  Record mismatches between local, pins, Docker and CI.

### 3. Baseline on develop (main session, background)
`bash $SKILL_DIR/scripts/run-checks.sh $APP baseline --out $ART --node-cmd "$NODE_CMD"` (frozen-lockfile install,
lint, test, build). Read `summary.tsv` and the `*.metrics.txt` files: exit codes, test counts, lint counts,
React warnings, peer warnings, bundle size. If the baseline install fails, diagnose (wrong Node is the usual
cause) up to 2 tries; still failing → continue with static analysis only and say so in the report.

### 4. Inventory and research (in parallel)
1. `node $SKILL_DIR/scripts/deps-inventory.cjs --project $APP --out $ART --target $TARGET` (needs the
   baseline `node_modules`). It writes `deps-inventory.md/json`: usage, React peer, `blocks`/`upgrade`/`ok`,
   smallest version for 17, bridge version (16 and 17), latest, deprecated, known gotchas.
2. In one message, start:
   - **D2 unused check** (Explore · haiku) on the `unused?` candidates.
   - **D3 library research** (general-purpose · sonnet · effort medium), one agent per group of related
     blocking packages (testing; UI kit; routing/state; build/tooling; others), **at most 4 at once**. Each
     gets the inventory rows, the files that use the package, and `reference/ecosystem.md`.
3. Merge results into one table: package, current → target, change type, breaking changes that hit this code
   (file:line), companions, fallback. Check `code-scan.md` against `reference/breaking-changes.md`.

### 5. Plan and peer validation
1. Write the ordered plan (`reference/report-template.md` §4):
   **Step A** bridge versions that accept React 16 and 17 (still on 16) · **Step B** React 16.14.0 if older
   (collect deprecation warnings) · **Step C** react, react-dom, react-test-renderer, @types and companions to
   `TARGET` plus non-bridge upgrades and adapter swaps · **Step D** code changes · **Step E** (only with
   `--jsx-transform`) new JSX transform.
2. Build the final candidate `package.json` in `$ART/candidate/` and run
   `bash $SKILL_DIR/scripts/peer-check.sh $APP $ART/peer-check-plan --package-json $ART/candidate/package.json`
   (npm default and strict, plus yarn classic; run in the background). Each conflict goes back to D3 for that
   package, at most 2 rounds. A conflict that remains becomes an incompatibility with options.
3. Two candidate paths with no clear winner (e.g. enzyme adapter vs. React Testing Library, jest env vs.
   react-scripts 4)? Start up to 2 **D4 experiments** (general-purpose · sonnet), each in its own throwaway
   worktree.
4. `--assess-only` → skip to step 8.

### 6. Migrate in the worktree (main session only, step by step)
For each plan step: change deps with the project's package manager (exact commands in
`reference/ecosystem.md` → "Commands"), e.g. `npm install --save-exact react@17.0.2 react-dom@17.0.2`.
Run those commands through `$NODE_CMD` as well, so the lockfile keeps the team's format: npm 6 writes
lockfileVersion 1, and a newer npm would rewrite the whole file. Then run
`run-checks.sh $APP step-<X> --out $ART --node-cmd "$NODE_CMD" --steps lint,test,build`. Compare with the baseline:
- **New failure** → fix the cause (code from `code-scan.md`, test setup, config) with the smallest change.
  After 2 failed tries, start **D5 diagnosis** (general-purpose · sonnet · effort high, read-only, returns a
  proposed diff). Apply it yourself. After 3 attempts in total, stop on that item: record it as an
  incompatibility with the error, the options and the recommendation, and move on.
- **Green** → note the commands and go to the next step.
- Keep a list of every file changed and why: it feeds report §6 and §7.

### 7. Final validation
1. Clean install from the new lockfile: delete `$APP/node_modules`, then
   `run-checks.sh $APP final --out $ART --node-cmd "$NODE_CMD"` (frozen install, lint, test, build).
2. `peer-check.sh $APP $ART/peer-check-final` on the migrated manifest (npm and yarn).
3. If there is a Dockerfile and Docker is running, `docker build` it (tag `react17-check:$STAMP`, no push) and
   record the result. On failure, check whether the baseline image builds too before calling it a regression.
4. Render smoke: start the dev server in the background (`BROWSER=none`, port 3999 if configurable), wait
   for "compiled", fetch `/` and look for an error overlay or console errors (built-in browser if
   available), then stop it. If there is no dev server, serve the build folder instead.
5. Diff, without generated folders: `X=(':!build' ':!dist' ':!coverage' ':!node_modules')`,
   `git -C $WT add -N -- . "${X[@]}"`, `git -C $WT diff --binary -- . "${X[@]}" > $ART/react-17-migration.patch`,
   and the same with `--stat` for the report. Check that the stat lists only manifest, lockfile, code and config changes.

### 8. Report
Fill `reference/report-template.md` in `--lang` and write it to `$WT/docs/react-17-migration-report-<YYYY-MM-DD>.md`.
Every claim cites evidence: a log in `$ART`, a `file:line`, or a URL. Copy the report and the patch to `$R/docs/`;
before writing there, check the file names are free (add `-2` if not). Do not commit.

### 9. Tell the user
Verdict (GO / GO WITH CONDITIONS / NO-GO), baseline vs. final table, packages that changed, open
incompatibilities, and paths: report, patch, worktree, artifacts. Give the cleanup commands
(`git worktree remove $WT`, `rm -rf $ART`) but do not run them.

## Agents
| Id | Work | `subagent_type` | Model | Parallel |
|----|------|-----------------|-------|----------|
| D1 | Project facts: docs, CLAUDE.md, CI, Docker, configs | Explore | haiku | with step 2 scripts |
| D2 | Verify `unused?` dependencies | Explore | haiku | with D3 |
| D3 | Research a group of blocking packages: changelogs, breaking changes, usage in code | general-purpose | sonnet (effort medium) | up to 4 |
| D4 | Try one alternative path in its own throwaway worktree | general-purpose | sonnet | up to 2 |
| D5 | Diagnose a regression the main session could not fix in 2 tries | general-purpose | sonnet (effort high) | one at a time |

Subagents never edit `$WT`. They read it, or work in their own scratch folder or worktree under `$ART`,
which they remove at the end. Pass each one only what it needs (paths, rows, log excerpts), never the
conversation. Prompts and return formats are in `reference/subagents.md`. If the account lacks a model,
use the session model and say so in the call log.

## References (read when the step needs them)
- `reference/breaking-changes.md`: every React 17 change, how to detect it, fix it and test it.
- `reference/ecosystem.md`: resolution ladder, library and tooling facts, Node/Docker, package-manager commands.
- `reference/subagents.md`: prompts and return blocks for D1–D5.
- `reference/report-template.md`: the report structure.

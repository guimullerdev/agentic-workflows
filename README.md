# agentic-workflows

Personal library of **skills, subagents, workflows and best practices** for Claude Code,
reusable in personal and work projects.

The idea: you think through the project and approve the decisions; the agents break the phases into
tasks, choose the model for each one, implement in parallel and open the PRs. The merge
is always yours.

## Installation

```bash
./scripts/install.sh            # global: ~/.claude/skills and ~/.claude/agents
./scripts/install.sh ../my-app  # in a project: ../my-app/.claude/
```

Symlinks: edit here, it applies everywhere.

- **Prefer the global install.** A per-project install creates absolute symlinks for this machine;
  if the app's `.claude/` is committed, they break for other people and in CI.
- **A new skill or agent requires running the script again.** The link is only created when the script
  runs; editing something that already exists does not require it.

## Quick start

**New project**, in the app folder:

```text
/project-start "<idea in one sentence>"   # interview, stack, skeleton, CLAUDE.md, review-rules.md, docs/WORKFLOW.md
/plan-create "<goal>" --dry-run           # see the phases without writing
/plan-create "<goal>"                     # writes docs/PLAN.md
/run-phase 1 --dry-run                    # see tasks, model and effort of each one
/run-phase 1                              # runs: 1 worktree and 1 PR per task (or per ticket, see below)
```

**Project that already has code:** replace the first step with `/project-skill-bootstrap`
(generates `CLAUDE.md` and `review-rules.md` from the repository).

**From a Jira task:** replace `/plan-create` with `/jira-plan`. It reads the
task and its subtasks and writes the same `docs/PLAN.md`, with the Jira key on each phase:

```text
/jira-plan PROJ-123 --dry-run   # see the subtask → phase mapping without writing
/jira-plan PROJ-123             # writes docs/PLAN.md
/run-phase 1 --dry-run          # from here on, same as above
/run-phase 1                    # branch feat/PROJ-124-<slug>, PR with the key in the title
```

Requires the Atlassian MCP connected (or an authenticated `acli`/`jira` CLI). The skill only
**reads** Jira; writing there (comment, transition) only on your request and with confirmation.

**Team conventions (one PR per ticket, branch pattern):** declare them in the project's
`CLAUDE.md`, and `jira-plan`, `run-phase` and `pr-create` follow them:

```markdown
## Git conventions
- PR granularity: ticket          # task (default) | ticket
- Branch: {key}/{slug}            # → PROJ-123/add-login-form
- PR title: {key} {type}: {summary}
- Plan: local                     # commit (default) | local: docs/PLAN.md never goes into a PR
```

With `ticket`, an epic becomes one PR per child issue, and any other type (story, task, bug)
becomes a single PR with its subtasks inside, one commit per task. Fields, placeholders and
defaults: [`git-conventions.md`](skills/pr-create/reference/git-conventions.md).

**Cleaning up after sessions:** sessions pile up in the desktop app and worktrees outlive their
tasks. `/housekeeping` takes care of both and changes nothing without your yes:

```text
/housekeeping                  # overview: git state here, sessions not yet in the history, hook status
/housekeeping git              # what it would do in this repo; add --apply to do it, --all ~/code for every repo
/housekeeping history          # one entry per finished session in ~/Documents/claude-history/<project>.md
/housekeeping archive          # history first, then archives the sessions that are done (merged/closed PR or 7 days idle)
/housekeeping hook install     # on every new session: fetch, fast-forward develop, tidy worktrees
```

The hook (`scripts/git-tidy.sh --hook`) runs only when a session starts, not on resume. It
fast-forwards the base branch (`develop`, else the default). It moves the main checkout there only
when the current branch is merged, squash-merged or deleted on origin, the tree is clean and no other
Claude session has that folder open. It removes linked worktrees that are clean, idle and unused.
It never stashes, resets, deletes a branch or pushes, it logs to `.git/housekeeping.log`, and
`git config housekeeping.enabled false` turns it off per repo. Archiving uses the app's own reversible
archive, and a session is archived only after its history entry is written.

**No hooks at work?** The hook only triggers the script; nothing else depends on it. Run
`/housekeeping git --apply` at the start of a session, or the script yourself with an alias
(`alias gtidy='bash ~/.claude/skills/housekeeping/scripts/git-tidy.sh'`, then `gtidy --apply`).
History and archive never use hooks. Other options are in the skill's `hook` section.

**Legacy React 16 → 17:** in the app's repository, run `/react-17-migration` (best on Sonnet, in
Auto permission mode). It works in a detached worktree at the tip of `origin/develop` and never
commits. It records a baseline (install, lint, tests, build), inventories the dependencies and
upgrades the blocking ones with the smallest change. Then it moves React to the latest 17.x, re-runs
everything, and writes `docs/react-17-migration-report-<date>.md` plus a patch. Use
`--assess-only` for the report without migrating, and `--base`/`--package` for other branches and monorepos.

**Heap + Optimizely → Amplitude:** in the app's repository, run `/amplitude-migration`. It never changes
application code. It works in two rounds, and what may be captured is your decision:

```text
/amplitude-migration                                       # assessment.md (what is tracked, diagrams, versions, risks) + decisions.md (fields to decide)
/amplitude-migration decide "CPF can be sent, CNPJ cannot" # records it → tracking-plan.md + architecture.md (wrapper, privacy filter, phases)
```

Everything goes to `docs/amplitude-migration/`. A field with no answer is not sent. Events defined only in the
Heap UI and running Optimizely experiments are not in the code, so the report lists what to export.

**Front-end tasks with any agent:** `frontend-audit` is self-contained (Markdown + two Node scripts),
so an agent on another machine can use it. Copy `skills/frontend-audit/` into the app repository
(`.claude/skills/frontend-audit/`, committed) and paste the snippet from
[`agent-instructions.md`](skills/frontend-audit/reference/agent-instructions.md) into the agent's
instructions (or preload it in a subagent with `skills:`). The agent then calls it twice per task:

```text
/frontend-audit brief "<task or KEY-123>"   # before coding: does it need UI? points, files, examples, constraints, how to verify
/frontend-audit check                       # before the PR: validates the diff against the brief and runs the tests; fix every FAIL
```

`brief` and `check` never stop to ask and write only to `.frontend-audit/` (git-ignored locally). A
human can also run `/frontend-audit map --write` (writes `docs/frontend-architecture.md`),
`/frontend-audit plan <KEY>` (UI gaps in a plan or ticket) or `/frontend-audit --agent <agent file>`
(is this repo, and this agent, ready for front-end work?). Flow: [docs/frontend-audit-flow.svg](docs/frontend-audit-flow.svg). In this kit, `phase-planner` also tags tasks `FE:`/`BE:` and `implementer`
follows the map with `frontend-component` preloaded. On React 16 it points to `/react-17-migration`.

**Screenshots of every screen:** open a session in the front-end repo and run `/ui-tour setup`. It
reads the routes and the unit tests (URLs each screen is rendered at, headings, mocked API calls),
creates `ui-tour/` at the repo root as its own Playwright project (own `package.json`; the front's
dependencies, lockfile and test runner stay untouched; Playwright installed there after your yes),
asks for the targets (demo, stage, or the local dev server it found) and the login (form, API or
pasted cookie), and checks the login with the test user you put in `ui-tour/.env`. It also tells
you whether the front's tsconfig, ESLint or git would see the folder. Then:

```text
/ui-tour discover            # crawls the links logged in (never clicks) → ui-tour/screens.json (edit names, skip)
/ui-tour capture             # one screenshot per screen × viewport → gallery + summary.md (problems, API calls)
/ui-tour capture --target stage
/ui-tour open users-id       # that screen in a real browser, already logged in
/ui-tour check               # validates the config and screens.json (desktop/mobile per screen, missing routes)
/ui-tour update              # brings an existing ui-tour/ up to the current skill version
/ui-tour figma               # after your yes: a Figma page with a card per screen (screenshots, route, problems, links)
```

`figma` needs the remote Figma MCP connected and edit access to the file: `figma.cjs` builds the
package (images, layout code, upload batches) and the skill sends it with `use_figma` and `upload_assets`.
The folder runs without the skill too: `cd ui-tour && npm run capture`.
Config fields: [`config.md`](skills/ui-tour/reference/config.md). Flow: [docs/ui-tour-flow.svg](docs/ui-tour-flow.svg).

**Same rules in every project's memory:** for rules you follow without a skill (commit format, branch
names, no AI attribution), write each one once in `skills/memory-sync/rules/` and sync it:

```text
/memory-sync learn                                    # read-only: measures your commits and branch names, proposes rules
/memory-sync scan                                     # read-only: what each project under ~/Documents/Github would get
/memory-sync add "PR titles start with the Jira key"  # writes the rule file, after your yes
/memory-sync apply --skip '*-playground'              # after your yes to the plan
/memory-sync restore <run>                            # undo a run
```

Each project gets a managed copy in `~/.claude/projects/<project>/memory/` and a line at the top of its
`MEMORY.md`, which every session in that repo loads. The skill also finds older memories that say the
same thing and replaces them, skips copies edited by hand, and backs up everything it touches in
`~/.claude/memory-sync/`. Nothing is written to the repos. Rule fields (scope with
`include`/`exclude`, `status: retired`): [`rule-format.md`](skills/memory-sync/reference/rule-format.md).

`learn` takes the rules from how you already work: it reads your own commits and branch names in each
repo's git history (last two years by default) and reports Conventional Commits use, line length
percentiles, scopes, ticket keys, branch prefixes and slug length, per repo and in total. The skill
compares that with the current rules and asks which changes or new rules to adopt; nothing is written
until you pick.

**Same conventions across repos:** open a session anywhere (the folder that holds the repos is
handy) and pass two or more repos, as paths or git URLs:

```text
/repo-consistency ../front-a ../front-b ../front-c
/repo-consistency ../front-a ../front-b --internal acme.com.br,acme.com   # company domains, when the guess is wrong
/repo-consistency ../front-a ../front-b --exclude 'reports,*.generated.ts'
```

`scripts/collect.cjs` reads each repo (tracked files, `git log`, refs and, with `gh`, the last merged
PRs) and writes a side-by-side matrix to `.repo-consistency/matrix.md`: links (company and external
sites opening in the same or a new tab, `rel`, router link vs `<a>`), HTML (`alt`, button `type`),
colors (hex case and length, literals vs tokens, near-duplicate brand colors), file and folder names,
folder vocabulary (utils vs helpers), tests and styling layout, observed formatting, commits, branches,
merge strategy, PR titles and bodies, and tooling. The skill opens the examples behind each
divergence, picks the standard (safety, then your words, then a rule a repo wrote down, then the
majority; otherwise it asks) and writes `.repo-consistency/report.md` with the fix per repo. It changes
nothing; configs, templates and fixes come after your yes. What each row means:
[`dimensions.md`](skills/repo-consistency/reference/dimensions.md). Flow:
[docs/repo-consistency-flow.svg](docs/repo-consistency-flow.svg).

**Service map in 3D:** `/highway-docs` turns loose Markdown (which page calls which service) into the
`js/data.js` of a loan-highway site, a separate Three.js page that must already exist. A script rejects
anything that is not in the source text, and nothing is written before your yes:

```text
/highway-docs services.md --site ../loan-highway                                    # draft, checks, preview, then writes
/highway-docs services-v2.md --site ../loan-highway --version v2 --name "Version 2" # a second version, with its own button
```

**Lost?** `/project-start` without an argument reads `docs/WORKFLOW.md` and tells you which stage
you are in and what the next command is. Run each stage in a new session so you don't carry over context.

### Migrating from older versions

Projects that still have `docs/PLANO.md` must rename it to `docs/PLAN.md` and use English phase
headers (`## Phase N — <title>`), since `run-phase` only reads `docs/PLAN.md`.

## Full flow

![Flow from idea to merge, and the skills around it](docs/flow.svg)

| # | Stage | Command | Who runs it |
|---|-------|---------|-------------|
| 1 | Start: context, stack, review rules | `/project-start` (from scratch), `/project-skill-bootstrap` (existing code) or `/jira-plan <KEY>` (goes straight to the plan) | skill |
| 2 | Plan: review the phases with `--dry-run`, then write `docs/PLAN.md` | `/plan-create "<goal>"` | `architect` (opus\*) |
| 3 | Run the phase: tasks, model and effort (`--dry-run` stops at the table), then parallel batches, 1 worktree per task (per ticket with `PR granularity: ticket`) | `/run-phase <phase>` | `phase-planner` (opus\*), then `implementer-fast` / `implementer` / `architect` |
| 4 | Open one PR per task, or per ticket (see Git conventions) | `/pr-create` | skill (called by `run-phase`) |
| 5 | Review against `.claude/review-rules.md` and hunt for bugs | `/pr-review <n>`, `/code-review high --comment` | `pr-reviewer` (called by the skill) + native review |
| 6 | Merge and close the phase | `gh pr merge` | always human |

The skills in the bottom half of the diagram are not steps: run them on their own when the work asks for them.

Before running a phase, resolve the **open questions** in the plan that affect it;
otherwise the agent gets stuck or decides on its own.

### What `--dry-run` does

Shows the result **with no side effects**, so you can review it before spending tokens:

- **`/plan-create --dry-run`**: shows the phases and the open questions; **does not write**
  the `PLAN.md`.
- **`/run-phase <phase> --dry-run`**: shows the task table and the parallel batches;
  **does not create** a worktree, write code or open a PR.

```text
| # | Task | Files | Depends on | V | R | Model | Effort | Done criteria |
```

Don't like a model or effort? Ask for a change and run without the flag.

Without the flag, `run-phase` shows each agent call while it runs and ends with a
report of all of them (including planner, architect and retries), with the total
per model:

```text
▶ T2 login form → implementer · sonnet · effort high · worktree feat/PROJ-124-login-form
✔ T2 implementer (sonnet) — form + tests passing

| # | Task | Agent | Model | Effort | Attempt | Result | PR |
haiku 3 · sonnet 5 · opus 1
```

### Where each task's model is set

**It is not in `PLAN.md`**, on purpose. The plan describes only phases (goal, scope,
done criteria). The model depends on how the phase is broken into tasks, and that is done by
`run-phase`, at run time, via `phase-planner`. The same phase can have one task for haiku and another for opus.

The scoring uses two axes:

- **Volume (V)** chooses the model: 0–2 haiku → `implementer-fast`; 3–5 sonnet →
  `implementer`; 6+ opus → `architect` writes the spec and `implementer` implements it.
- **Reasoning (R)** chooses the effort: `medium` → `xhigh`.

Details in [docs/best-practices/model-selection.md](docs/best-practices/model-selection.md).
Return format of the agents (what each one returns, with a line cap) in
[docs/best-practices/output-contract.md](docs/best-practices/output-contract.md).

\* `architect` and `phase-planner` use `model: inherit`: they ask for opus when the account has it and
fall back to `sonnet` + `effort: xhigh` when it doesn't, always warning which task was downgraded.

## Review per project

The `pr-review` skill is a single one; what changes is `<project>/.claude/review-rules.md`.
Start by copying the model for the stack (`templates/review-rules/`) or run
`/project-skill-bootstrap` in the project. The review is static: it reads rules + diff,
and never starts the app, Docker or the database.

## Structure

```
skills/                  # global skills (installable in ~/.claude/skills)
  project-start/         # starts an app from scratch with the flow; without an argument says "where am I"
  plan-create/           # creates docs/PLAN.md in phases, in the format run-phase consumes
  jira-plan/             # same, from a Jira task + subtasks
  run-phase/             # runs phase(s) of a plan, choosing model and effort per task
  pr-create/             # opens a standardized PR (branch, conventional commits, description)
  pr-review/             # reviews a PR against the project's standards
  housekeeping/          # session history + archive in the app; worktree cleanup, up-to-date develop (SessionStart hook)
  frontend-component/    # creates a React component with a test, a11y and standards
  threejs-design/        # visual design + UX of Three.js/R3F screens: screenshots → direction (your OK) → passes → check
  project-skill-bootstrap/  # generates CLAUDE.md, review-rules.md and a project's own skills
  react-17-migration/    # assesses + test-migrates React 16 → 17 in a worktree, report in docs/
  amplitude-migration/   # Heap + Optimizely → Amplitude: inventory, risks, personal data to decide → tracking plan, wrapper, phases
  frontend-audit/        # brief before / check after a front-end task, for any agent; architecture map; UI gaps
  ui-tour/               # logs into the app, maps the routes, screenshots every screen per viewport + gallery + Figma page
  memory-sync/           # writes rules/ (commit, branch, attribution…) into the Claude memory of every project under a folder
  repo-consistency/      # compares 2+ repos: links, HTML, colors, naming, commits, branches, PRs, tooling → report with the standard to adopt
  highway-docs/          # loose Markdown about pages and services → data file of the loan-highway 3D documentation
agents/                  # subagents (installable in ~/.claude/agents)
  phase-planner.md       # opus*  — breaks a phase into tasks + assigns model/effort
  implementer-fast.md    # haiku  — mechanical tasks
  implementer.md         # sonnet — standard feature
  architect.md           # opus*  — design, data, hard decisions
  pr-reviewer.md         # sonnet — read-only review, called by pr-review
templates/project/       # .claude/ skeleton + docs/WORKFLOW.md (state and cycle) for a new project
templates/review-rules/  # PR rules per stack: nestjs.md, spring.md, react.md
docs/flow.svg            # map of the kit: the flow and the skills around it (used above)
docs/frontend-audit-flow.svg  # how an agent uses frontend-audit (brief → implement → check → PR)
docs/ui-tour-flow.svg   # how to use ui-tour (setup → discover → capture → figma)
docs/repo-consistency-flow.svg  # how repo-consistency works (repos → collect → check → standard → report → your yes)
docs/best-practices/     # guides: skills, subagents, worktrees, model selection, workflows
notes/                   # project evaluations (e.g. notebook-monitor)
scripts/install.sh       # symlinks skills/agents into ~/.claude
```

## State and known gaps

As of 2026-12-28. "Used" means real work outside this repo, as far as the sessions on one machine show;
use on other machines is not counted.

| Skill | State | Last change that came from feedback |
|---|---|---|
| `plan-create`, `run-phase`, `pr-create` | used the most, on several multi-phase plans up to the merge | one PR per ticket and branch patterns (#27) |
| `threejs-design` | used on one 3D page | — |
| `ui-tour` | used, then reworked twice | runs from the front repo (#33); device filters, logged-in `open`, `check`, `update` (#41) |
| `react-17-migration` | used on a legacy app | task template to hand the result to an agent (#29) |
| `housekeeping` | `history` used on every project folder; the `SessionStart` hook is not installed here | — |
| `memory-sync` | reworked after review, not yet run on this machine | `learn` mode (#37), squash suffix fix (#38) |
| `frontend-audit` | reworked before wide use | loads only `brief` and `check` in an agent (#30) |
| `amplitude-migration`, `highway-docs` | new, not yet used on a real project | — |
| `project-start`, `project-skill-bootstrap`, `jira-plan`, `pr-review`, `frontend-component`, `repo-consistency` | no recorded use yet | — |

**Flow gaps**

- **Nothing closes a phase after the merge.** `run-phase` marks tasks done when the PR is opened. After
  merging, you still have to ask whether the phase is finished and what comes next.
- **The `--dry-run` decision is not persisted.** The model table exists only in the chat;
  a `--annotate` flag should write the model and batches inside the phase in `PLAN.md`.
- **The review has two commands with no defined order.** `/pr-review` (project standards) and
  `/code-review` (correctness bugs) are complementary, but the order is not documented inside the skill.

**Best-practice gaps** (checked against the [official guidance](docs/best-practices/skills.md#limits-from-the-official-docs))

- **No evals and no CI.** Only `highway-docs` has an automated test, and it covers the script, not the trigger.
- **Nine `reference/` files over 100 lines have no table of contents.**
- **`highway-docs` has Portuguese data keys** (the site's own format) that are not listed in
  [language-exceptions.md](docs/language-exceptions.md).

# Repository structure

This repository is a kit of **skills + subagents for Claude Code**. It organizes the work like this: idea → phased plan → execution by agents → PRs. Each task goes to the cheapest model that can handle it.

## Root
- **[README.md](README.md)**: overview of the kit, how to install it and how to use it. It also explains the dry-run and the call log of `run-phase`.
- **[.gitignore](.gitignore)**: ignores `.DS_Store` and the symlink `skills/run-phase/reference/model-selection.md`, which `install.sh` creates.

## `agents/` (subagents, each with a fixed model)
- **[phase-planner.md](agents/phase-planner.md)** (inherit): reads the phases of the plan and returns atomic tasks. Each task comes with dependencies, files, model and effort.
- **[architect.md](agents/architect.md)** (inherit, read-only): level 3 tasks, such as data model, global state, security or new architecture. Produces a spec that can be implemented.
- **[implementer.md](agents/implementer.md)** (sonnet): level 2. Standard features with TDD, or execution of a spec from the architect. Preloads the `frontend-component` skill and follows `docs/frontend-architecture.md` on `FE:` tasks.
- **[implementer-fast.md](agents/implementer-fast.md)** (haiku): level 1. Mechanical tasks, such as boilerplate, renaming or obvious CRUD.
- **[pr-reviewer.md](agents/pr-reviewer.md)** (sonnet, read-only): reviews a diff and returns blockers, suggestions and questions with `file:line`. Called by `pr-review`, whose steps it preloads.

## `skills/` (`/…` commands)
- **[project-start](skills/project-start/SKILL.md)**: starts a project from scratch, going through idea, stack, skeleton and plan. Without an argument, it reads `docs/WORKFLOW.md` and tells you which step you are on and the next command.
- **[plan-create](skills/plan-create/SKILL.md)**: creates or revises `docs/PLAN.md` in phases, each with a done criterion. Uses the [plan-template.md](skills/plan-create/reference/plan-template.md) as a model.
- **[jira-plan](skills/jira-plan/SKILL.md)**: same as `plan-create`, but starts from a Jira task and its subtasks. Puts the Jira key on each phase.
- **[run-phase](skills/run-phase/SKILL.md)**: the heart of the kit. It does the following:
  - breaks the phase into tasks with the `phase-planner`;
  - chooses the model and effort for each task;
  - runs in parallel, each task in a worktree;
  - opens one PR per task, or one per ticket when the project's `CLAUDE.md` sets `PR granularity: ticket`;
  - logs each agent call.
  Its [output-contract.md](skills/run-phase/reference/output-contract.md) limits the size of what the agents return.
- **[pr-create](skills/pr-create/SKILL.md)**: creates the branch, makes commits in Conventional Commits, pushes and opens the PR with a structured description.
- **[pr-review](skills/pr-review/SKILL.md)**: reviews a PR against the project rules. Delegates the review to the `pr-reviewer` agent, which does not see the conversation, and posts only with your yes. Uses the [generic-checklist.md](skills/pr-review/reference/generic-checklist.md) and `reference/stacks/`, which is a symlink to `templates/review-rules`.
- **[housekeeping](skills/housekeeping/SKILL.md)**: cleans up after Claude Code work, without deleting anything on its own. It does the following:
  - `git`: `scripts/git-tidy.sh` (bash 3.2, no dependencies) fetches with a time limit and fast-forwards the base branch (`develop`, else the default). It moves the main checkout there when its branch is merged, squash-merged or deleted on origin, the tree is clean and no other `claude` process has that folder open. It removes linked worktrees that are clean, unlocked, unused and idle (2 h on a finished branch, 7 days otherwise), and it keeps the app's session worktrees and any worktree with changes, local env files or orphan commits. Report-only unless `--apply`;
  - `hook`: `scripts/hook-config.cjs` adds `git-tidy.sh --hook` as a `SessionStart` hook (`startup` only) in `~/.claude/settings.json`. It is silent unless it changed something and logs to `.git/housekeeping.log`; per-repo `git config housekeeping.*` turns it off, keeps the branch or sets the base;
  - `history`: `scripts/session-digest.cjs` reads the desktop app's session records and transcripts (read-only) into compact digests: prompts, last answer, files, commits, PRs, branches, with common secret shapes masked. The skill writes one entry per session to `~/Documents/claude-history/<project>.md` following [history-template.md](skills/housekeeping/reference/history-template.md), and marks it in `.sessions.json`;
  - `archive`: archives (reversible) the recorded sessions that are idle, unpinned and done (merged or closed PR, or 7 days idle), never one with an open PR or waiting for the user.
- **[project-skill-bootstrap](skills/project-skill-bootstrap/SKILL.md)**: analyzes a repository and generates its `.claude/` (`CLAUDE.md`, `review-rules.md` and its own skills, if you ask for them). Also uses the `stacks` symlink.
- **[frontend-component](skills/frontend-component/SKILL.md)**: creates a React component following the project patterns, with tests, accessibility and UI states.
- **[threejs-design](skills/threejs-design/SKILL.md)**: designs or improves the look and UX of Three.js / React Three Fiber screens. Looks at the running app (desktop and mobile screenshots), lists the worst problems, proposes a direction and waits for approval, then implements in passes and checks against [visual.md](skills/threejs-design/reference/visual.md) and [ux.md](skills/threejs-design/reference/ux.md). `review` only diagnoses; `new` starts a screen from scratch.
- **[react-17-migration](skills/react-17-migration/SKILL.md)**: assesses and test-migrates a legacy React 16 project to React 17 in a detached worktree from an up-to-date `develop`, without committing. It does the following:
  - records a baseline (install, lint, tests, build) on the project's own Node;
  - inventories dependencies (used or unused, React peer ranges, smallest compatible version) and scans the code for React 17 breaking changes;
  - researches and validates the upgrade with haiku/sonnet subagents in parallel, cross-checking peers with npm and yarn;
  - migrates step by step, re-runs everything, and writes a report plus a patch to `docs/`.
  Its scripts live in `scripts/` (`detect-env.sh`, `copy-local-files.sh`, `run-checks.sh`, `deps-inventory.cjs`, `code-scan.cjs`, `peer-check.sh`, `smoke-render.sh`) and its knowledge in `reference/` (breaking changes, library and tooling matrix, subagent prompts, report template, and the task template to hand the report and patch to an agent).
- **[amplitude-migration](skills/amplitude-migration/SKILL.md)**: assesses the move from Heap Analytics and Optimizely to Amplitude and designs the target, without touching application code. It does the following:
  - `assess`: `scripts/scan.cjs` inventories events, properties, wrappers, identity, experiments, routes, form fields and personal data by name; `scripts/versions.cjs` reads the Node pins and the current Amplitude packages. The skill then writes `assessment.md` (Mermaid diagrams, risks) and `decisions.md` (one row per field, for the user to decide);
  - `decide`: turns the answers into `tracking-plan.md` and `architecture.md` (wrapper, privacy layers, tests, phases).
  Its knowledge is in `reference/` (Amplitude facts with sources, Heap/Optimizely mapping and risk checklist, privacy, architecture, templates) and `template/` holds a reference wrapper in TypeScript.
- **[frontend-audit](skills/frontend-audit/SKILL.md)**: guides and validates the front-end part of a task, for any agent (self-contained, so an agent on another machine can use it). `SKILL.md` holds only what an agent runs, to keep its context small:
  - `brief` (before coding): decides whether the task needs UI and writes the points (route, screen, data, states, texts, tests) with files, examples, constraints and verify commands to `.frontend-audit/brief.md`, following [brief.md](skills/frontend-audit/reference/brief.md) (also turns a `react-17-migration` report into points);
  - `check` (before the PR): `scripts/fe-check.cjs` validates the diff against the brief, then behavior and tests; a QA subagent can run the script without loading the skill.
  Human modes live in [human-modes.md](skills/frontend-audit/reference/human-modes.md): `map` (`scripts/fe-scan.cjs` + [architecture-template.md](skills/frontend-audit/reference/architecture-template.md) → `docs/frontend-architecture.md`), `plan` (UI gaps in a plan or ticket) and readiness / `--agent` (R1–R9). [agent-instructions.md](skills/frontend-audit/reference/agent-instructions.md) has the snippet for an agent, the subagent example, the role split for an orchestrator with implementer/QA/reviewer subagents, and installation on another machine. Never edits app code and never commits.
- **[ui-tour](skills/ui-tour/SKILL.md)**: screenshots of every screen of a running front end (demo/stage, or a local dev server), logged in with a test user, per viewport. Run from the front-end repo, it lives in `ui-tour/` at its root as its own Playwright project (own `package.json`, specs named `*.tour.ts` so the front's Jest/Vitest skip them) and runs without the skill:
  - `setup`: copies [template/](skills/ui-tour/template/) (Playwright config, login setup, specs, `lib.cjs`, `gallery.cjs`, `figma.cjs`), fills `ui-tour.config.json` (targets, login by form, API or pasted cookie), lists the routes with `scripts/routes.cjs` (source, plus the unit tests and stories: example URLs, headings, mocked API calls) and checks the host with `scripts/host-check.cjs` (dev command and port, API proxy, whether its tsconfig, ESLint, Jest/Vitest or git see the folder; edits nothing);
  - `discover`: crawls `<a href>` links only (never clicks; logout/delete-like links skipped), one page per route pattern, and writes `screens.json` (human edits survive re-runs) and `navigation.json` (global menu + content links);
  - `capture`: one screenshot per screen × viewport, plus the gallery (`index.html`) and `summary.md` (redirect to login, HTTP and JS errors, failed requests, endless loading, API calls per screen);
  - `open`, `check`, `update`: opens a screen in a visible browser already logged in; validates the config and `screens.json` without a browser; upgrades an existing `ui-tour/` to the current template, keeping config, screens and sessions;
  - `figma`: `figma.cjs` packs a run for the Figma MCP (images, `use_figma` layout code in chunks, `upload_assets` batches); after the user's yes the skill builds one page per run with a summary card, a section per route group and a card per screen (screenshot per viewport, route, problems, prototype links between screens). No comments: the MCP cannot create them, so problems are written on the cards.
  Fields and output in [config.md](skills/ui-tour/reference/config.md). Secrets stay in `ui-tour/.env`; screenshots stay in `ui-tour/out/` until the `figma` step.
- **[memory-sync](skills/memory-sync/SKILL.md)**: keeps standing rules (commit format, branch names, no AI attribution) in the Claude auto memory of every project under a folder such as `~/Documents/Github`, for the work done without a skill. Writes only to `~/.claude/projects/*/memory/`, never to the repos. It does the following:
  - `rules/` holds one file per rule ([rule-format.md](skills/memory-sync/reference/rule-format.md): `description` is the line loaded every session, `include`/`exclude` scope it, `status: retired` removes it everywhere);
  - `scripts/sync.cjs` (no dependencies) finds the projects (git repos up to two levels deep, plus folders Claude already has memory for), and `scan` shows per project and rule what `apply` would do: add, update, remove, or skip a copy edited by hand or a memory of the same name not written by it;
  - the skill reads the project's other memories, supersedes the ones that repeat a rule and trims the ones that only partly do, after the user's yes; `apply` backs up every file it replaces or removes in `~/.claude/memory-sync/backups/<run>/` and `restore <run>` undoes a run;
  - `learn` (read-only) measures the user's own commits and branch names in each repo's git history (author matched by the repo's git identity; branch names also from merge subjects, so deleted branches count): Conventional Commits use, types, scopes, line length percentiles, ticket keys, body, AI trailers, branch shapes, prefixes and slug length, plus repos whose format is set by commitlint or a `## Git conventions` section; the skill sorts each finding against the rules (confirms, adjust, new, mixed, no pattern) and asks which to adopt before any rule file changes.
- **[repo-consistency](skills/repo-consistency/SKILL.md)**: compares two or more repositories and reports where their conventions drift apart. Read-only; works on local paths or git URLs (cloned blob-less into `.repo-consistency/repos/`). It does the following:
  - `scripts/collect.cjs` (no dependencies) reads tracked files, `git log`, refs and the last merged PRs (`gh`), guesses the company domains (env examples, configs, `mailto:`, hosts linked from several repos; `--internal` overrides) and writes `.repo-consistency/matrix.md` and `facts.json`: one row per convention with the dominant value per repo, flags, and `file:line`/commit/PR examples;
  - rows: links (app routes, company sites and external sites opening in the same or a new tab, `rel`, router link vs `<a>`), HTML (`alt`, button `type`), colors (format, hex case and length, literals vs tokens, near-duplicate colors across and inside repos), naming (components, code, styles, folders), tests and styling layout, folder vocabulary, observed formatting, commits (format, scope, case, language, verb form, ticket, body), merge strategy, branches, PRs (title, body vs template, checklist, reference, language, base branch) and a tooling table;
  - the skill opens the examples behind each flagged row, decides the standard with [dimensions.md](skills/repo-consistency/reference/dimensions.md) (safety, then the user's words, then a written rule, then the majority; otherwise an open question) and writes `.repo-consistency/report.md` following [report-template.md](skills/repo-consistency/reference/report-template.md), including a shared standard ready to paste and the `## Git conventions` block for `pr-create`/`run-phase`.
- **[highway-docs](skills/highway-docs/SKILL.md)**: turns loose Markdown about a system (lists, tables, matrices of pages versus services) into the `js/data.js` of the loan-highway 3D documentation, a separate site. Claude writes small draft files ([draft-format.md](skills/highway-docs/reference/draft-format.md), [types.md](skills/highway-docs/reference/types.md)); `scripts/highway.cjs` proves every item against the source text, lists the lines left out, keeps hand edits and writes the file after the user's yes. Supports several versions of the same map. Its script has tests in `tests/`.

## `templates/`
- **`project/`**: skeleton that goes into a new project:
  - [CLAUDE.md](templates/project/CLAUDE.md): project commands and architecture;
  - [.claude/review-rules.md](templates/project/.claude/review-rules.md): review rules;
  - [docs/WORKFLOW.md](templates/project/docs/WORKFLOW.md): workflow state, which `project-start` reads.
- **`review-rules/`**: ready-made review rules per stack: [nestjs](templates/review-rules/nestjs.md), [react](templates/review-rules/react.md) and [spring](templates/review-rules/spring.md).

## `docs/`
- **[flow.svg](docs/flow.svg)**: map of the kit. Top: start → plan → run the phase → PR → review → merge, with the subagents and where you decide. Bottom: the skills used outside that flow, by purpose.
- **[frontend-audit-flow.svg](docs/frontend-audit-flow.svg)**: how an agent uses `frontend-audit`: setup with `--agent`, the triggers, `brief` → implement → `check` (loop on FAIL) → PR.
- **[ui-tour-flow.svg](docs/ui-tour-flow.svg)**: how to use `ui-tour`: setup and login check → discover → review `screens.json` → capture → gallery → `figma` (package, your yes, page with a card per screen and prototype links).
- **[repo-consistency-flow.svg](docs/repo-consistency-flow.svg)**: how `repo-consistency` works: you pass the repos (and `--internal`/`--exclude`) → resolve → `collect.cjs` writes the matrix → check the flagged rows → decide the standard (safety, your words, a written rule, the majority, else a question) → report → after your yes, the standard, configs and fixes per repo on new branches.
- **`best-practices/`**:
  - [model-selection.md](docs/best-practices/model-selection.md): table of level → model, with the rule "the cheapest one that gets it right the first time". `run-phase` uses this table.
  - [output-contract.md](docs/best-practices/output-contract.md): what agents and skills return, so as not to inflate the context of the caller.
  - [skills.md](docs/best-practices/skills.md) and [subagents.md](docs/best-practices/subagents.md): what they are and how to write them.
  - [workflows.md](docs/best-practices/workflows.md): the recommended workflows. The main one is plan → phases → PRs.
  - [worktrees.md](docs/best-practices/worktrees.md): how to use git worktree so several agents can work in parallel.

## Other
- **[scripts/install.sh](scripts/install.sh)**: creates symlinks of the skills and agents in `~/.claude`, or in `<project>/.claude` if you pass the path. It does not overwrite files that already exist and are not symlinks. It also links `model-selection.md` inside `run-phase`.
- **[notes/notebook-monitor.md](notes/notebook-monitor.md)**: evaluation of the notebook-monitor project for adopting this flow. Lists what is already good and the gaps, for example the lack of a `CLAUDE.md`.
- **[notes/sdlc-agent-frontend.md](notes/sdlc-agent-frontend.md)**: front-end support in a team SDLC agent (orchestrator with SWE, QA and reviewer subagents): why it delivers backend only, the role split, the edits to its definition and the runbook steps still to write.

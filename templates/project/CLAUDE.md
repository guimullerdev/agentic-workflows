# <Project>

<1 sentence: what it is.>

## Commands
- Test: `...`
- Lint/typecheck: `...`

## Architecture
- `<folder>/` — <role>
- Data flow: <source> → <layer> → <UI>

## Frontend
<!-- delete if the project has no UI; generate with /frontend-audit --map-only -->
- App: `<folder>` — React <version>, <JS|TS>, <router>, <state>, <test lib>.
- Architecture, recipes and example files: `docs/frontend-architecture.md` (read before any UI task).
- One test file: `...`. Lint/build: `...`.

## Rules
- Every change goes through a PR; Conventional Commits.
- TDD: test first.
- Plan and phases: `docs/PLAN.md`. Review rules: `.claude/review-rules.md`.
- Workflow: `docs/WORKFLOW.md`. Read the **State** at the start of the session and
  update State + History when you finish a stage.

## Git conventions
- PR granularity: task
- Branch: {type}/{slug}
- PR title: {type}: {summary}
- Plan: commit
<!-- options: skills/pr-create/reference/git-conventions.md (in agentic-workflows) -->

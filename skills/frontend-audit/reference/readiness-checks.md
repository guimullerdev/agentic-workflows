# Readiness checks

Can an agent do front-end work in this repository? Each check gives `ok | missing | weak`, the
evidence and the fix. Show only the ones that are not `ok`. `brief` reports only those that affect
the task at hand.

| Id | Check | How to verify | Fix |
|----|-------|---------------|-----|
| R1 | The UI is in this repository | `fe-scan --find-apps $R` finds an app | `other repo` → install the skill in the UI repository too; here, briefs mark UI items `other-repo` so the agent reports them instead of skipping them |
| R2 | The agent is told to use this skill | `grep -l 'frontend-audit' CLAUDE.md AGENTS.md .github/copilot-instructions.md 2>/dev/null` (and the agent's system prompt, if the user can show it) | Paste the snippet from `agent-instructions.md` |
| R3 | Front-end commands are known | the instructions file or the map §2 has the one-file test, lint and build commands for `APP` | `map --write`; in a monorepo, the snippet names the `APP` folder |
| R4 | Tests exist and can run | `fe-scan`: test files > 0, a runner in the dependencies, `node_modules` present (installed versions shown) | No tests → `weak`: the first brief asks for the example test; no `node_modules` → `check` cannot run tests until the agent installs dependencies (by its own rules) |
| R5 | Node can run the scripts | `node -v` works | Install Node or use the project's version manager (`.nvmrc`, Volta, asdf) |
| R6 | React version is workable | `fe-scan` → React major; `docs/react-17-migration-report-*.md` decision line | `< 16.8` → points must not use hooks; `16.x` → run `/react-17-migration --assess-only` if that skill is available (planning its patch: `gap-checklist.md` §4) |
| R7 | The map exists and is fresh | `docs/frontend-architecture.md` exists and `git log --oneline <map sha>..HEAD -- package.json <route files>` is empty | `map --write` |
| R8 | Review rules cover React (optional) | `.claude/review-rules.md`, `CONTRIBUTING.md` or the lint config shows React rules | Info only: the map §9 constraints cover the minimum |
| R9 | The agent definition allows front-end work (`--agent <file>` only) | Read the file: **a)** it preloads or calls the skill (`skills:` lists `frontend-audit`, or the body has the snippet); **b)** it can edit files and run commands (`tools` includes Edit/Write/Bash or equivalents, or is omitted); **c)** its `description`/role covers UI work, not only "backend", "API" or "service" (an orchestrator delegates by description, so a backend-only description never receives UI tasks); **d)** no rule confines it to backend folders or forbids UI files; **e)** `model: haiku` on screen work → note | a) add `skills:\n  - frontend-audit` (a subagent does not inherit skills from the conversation) and the snippet; b) add the tools; c) rewrite the description as end to end (`agent-instructions.md` → example); d) remove or widen the rule; e) sonnet or better for screens |

## `## Frontend` section for the instructions file

Printed by `map --write`, written only by a human. At most 6 lines; together with the snippet in
`agent-instructions.md` it is all the agent needs to read.

```markdown
## Frontend
- App: `<APP folder>` — React <version>, <JS|TS>, <router>, <state>, <test lib>.
- Architecture, recipes and example files: `docs/frontend-architecture.md` (read before any UI task).
- One test file: `<command>`. Lint/build: `<commands>`.
```

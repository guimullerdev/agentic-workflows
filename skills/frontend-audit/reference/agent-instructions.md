# Using this skill from an agent

An agent that "cannot do front end" can usually write React already. What it lacks is:
1. **the decision**: nothing makes it ask "does this task change a screen?";
2. **the map**: it does not know where routes, screens, the API client and tests live;
3. **the proof**: nothing checks, before the PR, that the UI part was done.

`brief` gives 1 and 2, `check` gives 3. The skill does nothing on its own: the agent has to call it.
Diagram: `docs/frontend-audit-flow.svg` in agentic-workflows.

## Step 0: diagnose the agent (human, once)

In the app repository, with the skill installed (see "Installing" below):

```text
/frontend-audit --agent <path to the agent definition>
```

The agent definition is a Claude Code subagent (`.claude/agents/<name>.md`), a system prompt file or
`AGENTS.md`. You get the readiness checks R1–R9 (UI in this repo? tests? map? React version?) and,
for the agent itself (R9), what blocks front-end work: the skill is not preloaded, it cannot edit or
run commands, its description says "backend" so it never receives UI tasks, or a rule confines it to
backend folders. It proposes the change to the agent file and writes it only if you approve.
Then `/frontend-audit map --write` saves `docs/frontend-architecture.md` for every later task.

## How the skill gets called

Use **A** always; add **B** when the agent is a subagent; **E** when it orchestrates subagents. **C** and **D** are extras.

| | Trigger | Who decides | Reliability |
|---|---|---|---|
| A | Standing rule in the agent's instructions: `brief` on **every** task, `check` before every PR | the brief's checklist decides `ui: yes/no` | high: the call does not depend on the model noticing UI |
| B | Skill preloaded in a subagent (`skills:` in its frontmatter) | same as A, plus the full skill is already in its context | high; required for subagents, which do not inherit skills from the conversation |
| C | Automatic: the model picks the skill from its `description` when a task mentions screens, forms, routes | the model | medium: it may not fire on a task that looks backend-only |
| D | You say it: start the request with `UI:` or put a `frontend` label/component on the ticket | you | high, but only when you remember |

### A. Snippet for the agent's instructions

Paste it where the agent reads its standing instructions: `CLAUDE.md` or `AGENTS.md` in the app
repository, the agent's system prompt, or the body of its subagent file.

```markdown
## Front-end work
- At the start of every task, run `/frontend-audit brief "<task text or ticket key>"`, even when the
  task looks backend-only: the brief says whether the UI must change (`ui: yes | no | unclear | other-repo`).
  A request starting with `UI:`, or a ticket with a frontend label or component, is never `ui: no` without a reason.
- `ui: yes` → implement every point in `.frontend-audit/brief.md`, copying its `like:` examples and
  following its constraints. `unclear` or `other-repo` → report the open question; do not guess.
- Before opening the PR, run `/frontend-audit check` and fix every FAIL; run it again until the
  verdict is PASS or PASS WITH NOTES. Put the verdict and the notes in the PR description.
- Never commit `.frontend-audit/`.
```

Runtime without slash commands or skills: write "read `<path>/frontend-audit/SKILL.md` and run mode
`brief` with the task text" instead of `/frontend-audit brief …`.

### B. Subagent that preloads the skill (Claude Code)

`.claude/agents/<name>.md` in the app repository (or `~/.claude/agents/` on the agent's machine):

```markdown
---
name: fullstack-dev
description: Implements a ticket end to end — API, database, screens, forms, routes, API clients — with tests. Use for any feature, bug or ticket, including UI work.
tools: Read, Edit, Write, Bash, Grep, Glob
skills:
  - frontend-audit
---

<the agent's own instructions>

<snippet A>
```

- `skills:` injects the whole skill at startup. Without it, a subagent whose `tools` list omits
  `Skill` cannot load it, and none inherits skills from the session that called it.
- The `description` is what the caller reads to decide whom to delegate to: "backend developer"
  there means UI tasks never reach this agent.
- `tools` must allow editing and running commands, or the agent can plan the UI but not build it.

### C. Automatic trigger

With the skill installed, Claude Code can also pick it on its own from the `description`
("screens, forms, routes or an API the UI consumes"). Useful as a bonus, not as the only trigger:
the tasks that go wrong are exactly the ones that look backend-only.

### D. Your keyword

Snippet A already makes `UI:` and a frontend label count. On Claude Code you can also add a
`UserPromptSubmit` hook on the agent's machine that adds "run `/frontend-audit brief` first" to
any prompt matching your keywords; a hook runs every time, without depending on the model.

### E. Inside an orchestrator with implementer, QA and reviewer subagents

Keep one pipeline: the UI work goes through the same roles as the backend work, no separate
front-end agent. Each role gets only what it needs.

| Role | Does | Loads |
|---|---|---|
| Orchestrator (plans) | runs `/frontend-audit brief "<ticket>"` once per ticket in each UI repo it may touch; `ui: yes` adds that repo to the plan (after the API it consumes, or in parallel when the contract is fixed); `unclear` is a requirement question | `SKILL.md` + `reference/brief.md` (≈ 2.5k tokens) |
| Implementer | implements every point of `.frontend-audit/brief.md` with the backend work, copying the `like:` examples | the brief file |
| QA | runs `node <SKILL_DIR>/scripts/fe-check.cjs --repo <repo> --out <tmp>` and the brief's verify commands; every FAIL and every missing point is a finding routed back to the implementer; manual points are "not verified" without a browser | nothing: a script and the brief |
| Reviewer | gets the brief's points with the requirements, and the diff | the brief file |
| PR / report | `UI: <ui line>` and the check verdict in the testing section | — |

### Optional gate in CI

`node <skill>/scripts/fe-check.cjs --out /tmp/fe-check --base origin/<main branch>` runs on any CI
runner. Without the agent's brief it applies the generic rules only (screen without route, code
without test, `.only`, `debugger`, new deps…); the verdict is in the first line of the output.

## Installing it where the agent runs

Requirements on that machine: `git`, Node ≥ 8 (the app's own Node is fine) and the app repository.
Pick one:

1. **Inside the app repository (recommended).** Copy this folder to
   `<app repo>/.claude/skills/frontend-audit/` and commit it. It travels with the code, so it works on
   any machine, container or CI runner where the agent clones the repo. Claude Code finds project
   skills there.
2. **Per machine.** Copy it to `~/.claude/skills/frontend-audit/` on that machine, or clone
   agentic-workflows there and run `./scripts/install.sh`.
3. **Claude Agent SDK.** The SDK only loads skills from the file system when its settings sources
   include the project (or user) folder, and the `Skill` tool must be allowed. Check the skills page
   of the SDK version in use.
4. **Another agent framework.** Keep the folder where the agent can read it and use the "runtime
   without skills" line above. The scripts are plain `node <path>/scripts/<name>.cjs`.

Copy, never symlink, into the app repository: a symlink points to a path on one machine.

## Smoke test on that machine

From the app repository:

```bash
node .claude/skills/frontend-audit/scripts/fe-scan.cjs --find-apps .
```

It must list the React app. Then run `/frontend-audit --agent <agent file>` (step 0): it prints the
readiness checks (R1–R9) and what to fix before the first front-end task.

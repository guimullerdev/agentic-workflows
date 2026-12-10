# Assessment — front-end support in a team SDLC agent (Dec/2026)

The agent is a Claude Code main agent that takes a Jira ticket, follows a runbook skill, and delegates
to three subagents: a SWE agent that writes code and tests, a QA agent that runs the build and tests
and verifies API changes with curl, and a second SWE agent that reviews the PR. It opens PRs, updates
Jira and asks for review. Its recent tickets came back backend-only. Its definition lives in the team's
plugin repository, not here: this note carries the planned edits until they are applied there.

## Why it delivers backend only
1. **Verification is API-only.** QA proves API changes by running the server; the PR description and
   the final report have no UI line, so a missing screen is never noticed.
2. **It only touches repos in the team config.** A front-end repo that is not listed there, with its
   build and test commands, is out of reach whatever the instructions say.
3. **Repo preparation looks Java-oriented** (it checks for a JDK). A Node repo needs the project's Node
   version and a frozen-lockfile install.
4. **It follows its runbook strictly** ("do not improvise a different pipeline"). A front-end step only
   in the agent's behavior section may read as improvising: it must also be a runbook step.

## Design
No new agent and no new subagent: the UI work goes through the roles the agent already has
(`skills/frontend-audit/reference/agent-instructions.md` §E).

| Role | Front-end work | Context cost |
|---|---|---|
| Orchestrator (plans) | runs `frontend-audit brief` once per ticket in each front-end repo of the team config; `ui: yes` adds that repo to the plan | ≈ 2.3k tokens |
| SWE agent | implements the brief's points with the backend work | the brief file |
| QA agent | runs `fe-check.cjs` and the brief's verify commands; each FAIL is a finding for the SWE agent | none (a script) |
| Reviewer | gets the brief's points with the requirements | the brief file |

## Edits to the agent definition ("How you behave")
If the skill ships inside the plugin, its name becomes `<plugin>:frontend-audit`: use that name below.

- [ ] **1. New bullet after "Act like an engineer":**
  ```markdown
  - **The UI is part of the ticket.** Never decide by intuition that a ticket is backend-only. While planning, run `/frontend-audit brief "<ticket>"` in each front-end repo of the team config: it answers `ui: yes | no | unclear | other-repo` with evidence and writes the points to `.frontend-audit/brief.md`. `yes` → that repo joins the plan, after the API it consumes (or in parallel when the contract is fixed); `unclear` → a requirement question, handled like any other. A ticket with UI and no front-end repo in the team config is a blocker: say so.
  ```
- [ ] **2. At the end of the "Delegate the hands-on work…" bullet:**
  ```markdown
  Front-end work uses the same three subagents: the SWE brief includes the points of `.frontend-audit/brief.md`; the QA agent also runs `node <frontend-audit dir>/scripts/fe-check.cjs` and the brief's verify commands, and each FAIL is a finding; the reviewer gets the brief's points with the requirements.
  ```
- [ ] **3. In "Own the result", replace** "API changes verified by actually running them" **with:**
  ```markdown
  API changes verified by actually running them, UI changes checked with `fe-check` and their tests (manual UI checks stated as verified or not verified)
  ```
- [ ] **4. In "Report plainly", add to the list:** `the UI verdict (the brief's ui: line and the fe-check verdict)`.

## Still to do (needs the runbook text)
- [ ] Planning phase: run `brief` in each front-end repo before the plan gate; order the repos (API first, or in parallel when the contract is fixed).
- [ ] SWE brief: include the points of `.frontend-audit/brief.md` and `docs/frontend-architecture.md` when it exists.
- [ ] QA brief: the absolute path of `fe-check.cjs`, the brief's verify commands; manual points are "not verified" without a browser.
- [ ] Reviewer brief: the brief's points next to the requirements.
- [ ] PR description, Testing section: a `UI:` line with the brief's verdict and the `fe-check` verdict.
- [ ] Final report: the UI verdict per repo.
- [ ] Repo preparation: Node repos (project's Node version, frozen-lockfile install).
- [ ] Team config: list the front-end repo(s) with their test, lint and build commands.
- [ ] Ship `skills/frontend-audit/` in the plugin's `skills/` folder, and run `map --write` once per front-end repo.
- [ ] Before the first ticket: `frontend-audit --agent <agent file>` (R1–R9) to confirm nothing else blocks UI work.

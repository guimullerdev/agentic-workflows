# Best practices — Skills

## What it is
A folder with a `SKILL.md` (frontmatter + instructions) and optional support files
(scripts, templates, references). It lives in `~/.claude/skills/` (global) or
`<project>/.claude/skills/` (project — versioned with the code).

## Frontmatter
```yaml
---
name: pr-review                 # = folder name, kebab-case
description: >-                 # THE MOST IMPORTANT: decides when the skill triggers
  Reviews a PR against this project's standards. Use when the user asks for
  review, PR evaluation, "look at this PR", or types /pr-review.
argument-hint: "<pr-number>"
model: sonnet                   # optional: forces model
allowed-tools: Bash(gh pr view:*), Read, Grep   # optional: PRE-APPROVES these tools; does not block the others
disable-model-invocation: false # true = only you can start it, with /command
---
```

## Rules
1. **Description = trigger.** List the verbs and phrases the user actually says.
   Include the `/command`. Put them early: a long description may be cut in the listing.
   In this repo descriptions are in English only.
2. **One skill, one job.** `pr-create` and `pr-review` stay separate.
3. **Numbered, verifiable steps.** Each step with a command and a done criterion.
4. **Non-negotiable rules at the top** (e.g. "never commit to main").
5. **Progressive disclosure:** SKILL.md stays short (< ~200 lines); details go in
   `reference/*.md` that the skill tells it to read only when needed.
6. **Scripts > prose** for deterministic things (checklists, lint, generation).
7. **Global vs project:** generic logic stays global; what is specific
   (architecture, standards, test commands) goes in a project skill or in a
   `reference/project.md` read by the global skill.
8. **Test the skill:** ask for the task in 3 different ways and see if it triggers.
   Use `/skill-creator` for evals.
9. **Keep `allowed-tools` narrow.** `Bash(git:*)` also pre-approves `git push`. List the exact
   commands (`Bash(git diff:*)`) and leave out what should still ask: `pr-create` leaves out
   `git push` and `gh pr create`, `pr-review` leaves out `gh pr review`.
10. **`disable-model-invocation: true`** for side effects whose timing you control. Do not set it on a
    skill that another skill calls (`run-phase` calls `pr-create`): Claude could no longer start it.

## Limits from the official docs
Checked on 2026-12-28 in [Skills](https://code.claude.com/docs/en/skills) and
[Skill authoring best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices).

| Item | Limit or advice | This kit |
|---|---|---|
| `name` | up to 64 characters, lowercase letters, numbers, hyphens | ok |
| `description` | up to 1,024 characters, third person | ok, longest is 328 |
| All descriptions together | listing budget is 1% of the context window; on overflow, the least used skills lose theirs first | about 4,400 characters for 17 skills; keep each under ~330 |
| `SKILL.md` body | under 500 lines | ok, longest is 195 |
| `reference/` file over 100 lines | table of contents at the top | missing in 9 files |
| Evals | at least three per skill, written first | none |

## Global + project override (recommended pattern)
The global `pr-review` skill looks, in this order, for:
1. `.claude/review-rules.md` in the project
2. `CLAUDE.md` / `CONTRIBUTING.md`
3. a built-in generic checklist

That way you don't duplicate the skill: each project only writes its own rules.

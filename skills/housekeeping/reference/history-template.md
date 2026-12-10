# History file format

One Markdown file per project in `HIST` (`$CLAUDE_HISTORY_DIR`, default `~/Documents/claude-history/`),
named after the project (`agentic-workflows.md`), plus `README.md` (the index) and `.sessions.json`
(which sessions are already recorded; written only by `session-digest.cjs --mark`).

## Project file

```markdown
# <project>: Claude session history

Path: `<repo or folder path>` · one entry per session, newest month first.

## 2026-11

### 2026-11-11 · <session title>
- **Asked:** <what the user wanted, one line, in their words when short>
- **Done:** <what changed or was concluded, 1–3 lines; name the skill/feature/bug, not the steps>
- **Outcome:** <merged · PR open · answered (no code) · abandoned · unfinished: what is left>
- **PRs:** [#27](https://github.com/owner/repo/pull/27) merged → main
- **Branches:** `feat/pr-per-ticket`
- **Files:** `skills/pr-create/SKILL.md`, `skills/run-phase/SKILL.md` (+3)
- **Decisions / follow-ups:** <only when the session settled something or left work behind>
- Session: `local_3cb08637` · 6 turns · last active 2026-11-11 · [open](claude://claude.ai/epitaxy/local_3cb08637-…)
```

Rules:
- Months as `## YYYY-MM`, newest first; entries inside a month newest first (by last activity).
  Insert into an existing month; never rewrite older entries.
- Leave out a bullet that would be empty (no PRs, no branches, no files, no decisions).
- **Asked/Done** come from the digest: prompts, last answer, commits, files, `status`. A question-only
  session gets **Asked** and **Done** (the answer in one line) and `Outcome: answered`.
- PR state as the digest gives it (`MERGED` → merged); `unknown` → write the link only.
- Files: up to 5, paths relative to the project, then `(+N)` for the rest of `filesTotal`.
- Session link: the `link` field from `list_sessions` when it has one; otherwise only the id.
- No secrets: the digest masks common token shapes; drop anything else that looks like a key,
  password, cookie or personal data.
- Language: the user's language in this conversation; titles stay as the app wrote them.

## Index (`README.md`)

```markdown
# Claude session history

| Project | Sessions | First | Last | File |
| --- | --- | --- | --- | --- |
| agentic-workflows | 13 | 2026-10-29 | 2026-12-10 | [agentic-workflows.md](agentic-workflows.md) |
```

Rebuild the table from the project files each run (count `### ` entries, first and last dates).

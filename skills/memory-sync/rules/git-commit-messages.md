---
name: git-commit-messages
description: "Commits: Conventional Commits in English, type(scope): summary, imperative, max 40 chars, no body, no amend, never push unasked"
metadata:
  type: feedback
  title: Commit messages
---

Every commit follows this pattern, with or without the `/commit` skill:

- Format: Conventional Commits, `type(scope): summary` (`fix(auth): fix token refresh`). Types: `feat`, `fix`, `chore`, `refactor`, `docs`, `test`, `style`, `perf`, `build`, `ci`. The scope is optional: drop it when there is no single natural scope or it pushes the line over the limit.
- Language: English, whatever language the conversation is in.
- Summary: imperative ("add", not "added"), at most 40 characters counting the `type(scope):` prefix, no trailing period.
- No body unless the user asks for one.
- Stage files by name after reading `git status`; never `.env` or credentials.
- Always a new commit: no `--amend` and no `--no-verify` unless the user asks. Committing is not pushing: push only when asked.
- Unrelated changes go in separate commits.

**Why:** the user usually commits without a skill, and every repo's history should read the same.

**How to apply:** check the message against these lines before every `git commit`. A project whose `CLAUDE.md` sets another commit format uses that one.

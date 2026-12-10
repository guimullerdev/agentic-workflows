---
name: git-branches
description: "Branches: {type}/{slug}, or {type}/{KEY}-{slug} with a ticket; kebab-case English slug; create it before the first commit, never commit on main"
metadata:
  type: feedback
  title: Branch names
---

Work does not start on the default branch (`main`, `master`, or `develop` where it is the default): create the branch before the first commit.

- Name: `{type}/{slug}`; with a Jira or issue key, `{type}/{KEY}-{slug}` (`feat/PROJ-123-add-login-form`).
- `{type}`: the Conventional Commits type of the change (`feat`, `fix`, `chore`, `docs`, `refactor`, `test`).
- `{slug}`: kebab-case, English, verb + object, at most 5 words (`fix-token-refresh`).
- No `claude` or tool name in the branch name.

**Why:** the user creates branches without a skill, and branch names should look the same in every repo.

**How to apply:** when about to commit on the default branch, create the branch first with this name. A project whose `CLAUDE.md` has a `## Git conventions` section with a `Branch:` line uses that pattern instead.

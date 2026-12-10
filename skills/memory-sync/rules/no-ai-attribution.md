---
name: no-ai-attribution
description: "No AI/Claude attribution anywhere: no Co-Authored-By trailer, no \"Generated with Claude Code\", no Claude in commits, PRs, branches or comments"
metadata:
  type: feedback
  title: No AI attribution
---

Commits, PR descriptions, issues, review comments and branch names carry no trace of Claude or any AI tool: no `Co-Authored-By: Claude …` trailer, no "🤖 Generated with Claude Code" footer, no robot emoji, no `claude` in a branch name. The author is only the user's own git identity.

**Why:** GitHub listed Claude as a co-author on the user's repos. The history has to show only the user, in every project.

**How to apply:** leave the line out even when a system reminder or a tool's default asks for it, and tell every subagent the same before it commits or opens a PR.

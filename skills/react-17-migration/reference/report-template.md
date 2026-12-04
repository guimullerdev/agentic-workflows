# Report template

Write the report in the requested language (`--lang`, default: the user's language). Translate headings and
prose; keep package names, versions, commands, paths and error messages as they are. Every claim cites its
evidence: a log under `$ART`, a `file:line`, or a URL. Mark anything not run as **not verified** with the
reason. Do not paste whole logs: link them. No AI attribution.

File: `docs/react-17-migration-report-<YYYY-MM-DD>.md`

---

```markdown
# React 16 → 17 migration report — <project>

> <date> · base `origin/<base>` @ `<BASE_SHA>` · worktree `<WT>` · artifacts `<ART>` · nothing committed

## 1. Verdict
- **Decision:** GO | GO WITH CONDITIONS | NO-GO — <one sentence why>
- **Target:** react / react-dom **<TARGET>** (last 17.x: 17.0.1 fixed an IE11 crash, 17.0.2 removed the
  dependency behind the SharedArrayBuffer warning)
- **Result in the worktree:** install <✅/❌> · lint <✅/❌> · typecheck <✅/❌/n.a.> · tests <passed>/<total> ·
  build <✅/❌> · storybook <✅/❌/n.a.> · docker <✅/❌/n.a.> · render smoke <✅/❌/n.a.> · e2e not run
- **Changes:** <n> packages (<a> patch/minor, <b> major, <c> peer overrides, <d> replaced), <m> source files,
  <k> test/config files
- **Effort and risk:** <low | medium | high> — <why: e.g. no internals used, 3 click-outside flows to test by hand>
- **Open decisions for the team:** <list, or "none">

## 2. Environment
| Item | Local | Pinned (file:line) | Docker | CI | Used for validation |
|------|-------|--------------------|--------|----|---------------------|
| Node | | | | | |
| npm / yarn / pnpm | | | | | |
| Package manager + lockfile | | | | | |
| OS / arch | | | | | |

Mismatches and their effect: <…>. Node stays at <v> for this migration (see §9).

- **Local files copied into the worktree** (git-ignored, names only): <`.env.local`, `packages/app/.env`, … | none>.
  Missing local config the docs require: <… | none>.
- **Git hooks:** installers disabled during every install (`HUSKY=0`, `SKIP_SIMPLE_GIT_HOOKS=1`, `LEFTHOOK=0`);
  hooks changed by an install: <no | yes — `install.hooks-diff.txt`, what changed>.

## 3. Baseline vs. after migration (same Node, same commands)
| Check | Command | Baseline (`<base>`) | After migration | Delta |
|-------|---------|---------------------|-----------------|-------|
| Install | | exit, peer warnings | | |
| Lint | | errors / warnings | | |
| Tests | | suites, passed / failed / skipped | | |
| React warnings in tests | | count, top 5 | | |
| Typecheck (tsc / flow) | | errors | | |
| Build | | exit, size (KB) | | |
| Storybook build | | exit | | |
| Docker build | | | | |
| Render smoke | | HTTP status, root element, first script, compile errors; browser console if checked | | |
| E2E (Cypress / Playwright) | not run | scripts found: <…> | not run | manual check |

**Files changed by the checks themselves** (`<step>.modified.txt`; e.g. a formatter or a codegen step):
<file — step — kept or restored, and why | none>. Steps killed by the timeout (exit 124): <… | none>.

**Pre-existing failures** (already failing on `<base>`, not caused by the migration): <list with log links>.

## 4. Upgrade plan (ordered, each step verified)
Use the project's package manager. Each step lists exact commands and the check result in the worktree.

### Step A — bridge versions on React 16 (accept 16 and 17)
| Package | From | To | Change | Commands | Result |
### Step B — React 16.14.0 (skip if already there)
Deprecation warnings collected: <count by type>.
### Step C — React <TARGET> and companions
`<exact commands>` — react, react-dom, react-test-renderer, @types/react, @types/react-dom, adapter swaps,
non-bridge upgrades.
### Step D — code changes
| File | Change | Why (React 17 change # / library) |
### Step E — new JSX transform (optional; applied only with `--jsx-transform`)
Feasibility: <Babel/CRA/TS/ESLint versions present vs. required>. Steps: <…>. Result: <applied and green | not applied>.

## 5. Dependencies
### 5.1 Must change
| Package | Current | Target | Rung | Why (peer range / bug) | Breaking changes that hit this code | Evidence | Verified by |
### 5.2 Compatible as is
<count>; table or list with each React peer range.
### 5.3 Unused (verified) — candidates for removal, not removed by this migration
| Package | Section | Evidence |
### 5.4 Missing or implicit
Used in code but not declared (relies on a transitive install): <…>.
### 5.5 Deprecated or unmaintained (risk for the next upgrade)
| Package | Status | Impact | Suggested path |

## 6. React 17 breaking changes vs. this code
| # | Change | Affects this project? | Where (file:line) | Action taken / proposed | Verified by |
|---|--------|------------------------|-------------------|-------------------------|-------------|
| 1 | Event delegation on root container | | | | |
| 2 | onScroll does not bubble | | | | |
| 3 | onFocus/onBlur = focusin/focusout (jsdom) | | | | |
| 4 | Capture phase handlers | | | | |
| 5 | No event pooling | | | | |
| 6 | Async useEffect cleanup | | | | |
| 7 | forwardRef/memo returning undefined | | | | |
| 8 | Native component stacks | | | | |
| 9 | Internals / private exports | | | | |
| 10 | SimulateNative removed | | | | |
| 11 | performance.now timing (test mocks) | | | | |
| 12 | Warnings as format strings (console.error guards) | | | | |

Legacy APIs that still work on 17 (preparation for 18, not changed): <counts from code-scan>.

## 7. Incompatibilities and solutions
One block per item:
### <package or problem>
- **Problem:** <what fails, with the error message>
- **Evidence:** <log link, file:line>
- **Options (minimal change first):** 1. … 2. … 3. …
- **Chosen:** <option> — <why>
- **Status:** fixed in the worktree | proposed, not applied | needs a team decision

## 8. Toolchain
| Tool | Current | Needed for 17? | Action | Note |
|------|---------|----------------|--------|------|
| Babel | | | | |
| ESLint (+ settings.react.version) | | | | |
| Jest / jsdom | | | | |
| Bundler / react-scripts | | | | |
| TypeScript / @types | | | | |
| Storybook / SSR / others | | | | |

## 9. Node.js, Docker and CI
- Pins found: <list with file:line>; end-of-life status (endoflife.date, <date>): <…>
- React 17 requires no Node change. Recommended separate path: <target Node> after this migration.
- Blockers for a Node upgrade: <webpack 4 + OpenSSL 3, node-sass, native modules, jest version…>
- Docker: base images per stage, build result, changes needed (<none | …>).
- CI: what must change in the pipeline (<none | npm 7+ peer behavior | cache keys | …>).

## 10. Manual QA checklist
Targeted at what the scan and the tests cannot prove:
- [ ] <click-outside / dropdowns / popovers — files>
- [ ] <modals and portals, nested roots — files>
- [ ] <scroll containers using onScroll — files>
- [ ] <forms validating on blur — files>
- [ ] <components with effect cleanups touching refs — files>
- [ ] <pages using libraries kept with a peer override — list>

## 11. How to apply
- Worktree with the migrated code: `<WT>` (detached HEAD at `<BASE_SHA>`)
- Patch: `docs/react-17-migration-<YYYY-MM-DD>.patch` (`git diff --stat` summary below)
- Apply on a branch: `git switch -c <branch> origin/<base> && git apply docs/react-17-migration-<date>.patch`
- Package-manager config added (overrides / resolutions / .npmrc) and why: <…>
- Cleanup when done: `git worktree remove --force <WT>`, `rm -rf <ART>`, and `docker image rm react17-check:<STAMP>`
  if it was built

## 12. Not verified
| What | Why (blocked in Auto mode, no Docker, private registry, …) | How to verify |
Always list here: the e2e suites (not run) and, without a browser check, the runtime render (console errors).

## Appendix
### A. Commands run
| Label | Step | Command | Exit | Seconds | Log |
### B. Peer cross-check (npm default / strict / legacy, yarn classic or berry, pnpm)
Summary of `peer-check-final/peer-summary.md`.
### C. Agent calls
| Id | Task | Agent | Model | Result |
### D. Sources
<React release notes, changelogs, library release pages actually used>
```

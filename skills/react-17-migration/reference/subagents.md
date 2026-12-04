# Subagent prompts and return blocks

The returns follow the repo output contract (`docs/best-practices/output-contract.md`):

- **Detail goes to a file, the return points to it.** Each agent writes its full findings to
  `<ART>/agents/<id>-<slug>.md` (`mkdir -p` first) and returns a block of **~20 lines at most**, with that path.
- **First line:** `status: ok | failed | blocked`. Blockers and doubts come right after it.
- **References, not content:** `file:line`, URLs and log paths. No pasted code, diffs or logs in the return.
  Empty fields are left out, not filled with "none".

Fill the `<…>` placeholders. Pass paths and short excerpts only: never the conversation, raw JSON dumps or
whole logs. Subagents never edit `$WT`. If a return goes over the cap, use it anyway and read the file for the
rest; do not ask again. Every prompt ends with the "Write … Return only …" lines shown.

## D1 · discovery · `Explore` · haiku
```
Read-only. Repository: <APP> (inside worktree <WT>). Do not run installs, builds or tests.
Collect facts for a React 16 → 17 migration from: CLAUDE.md, .claude/, README*, CONTRIBUTING*, docs/,
package.json, Dockerfile*, docker-compose*, CI config (.github/workflows, .gitlab-ci.yml, Jenkinsfile,
.circleci, bitbucket-pipelines.yml, azure-pipelines.yml), Babel, ESLint, Jest, webpack/craco/rewired
configs, browserslist, tsconfig/jsconfig, .storybook, SSR entry points, .nvmrc/.node-version/.tool-versions.
Cite file:line for every fact. Never print the contents of .env or .npmrc files.
Write the full facts to <ART>/agents/D1-discovery.md with these headings:
  stack (CRA x | custom webpack x | vite | next | gatsby | other, config files) · entry (ReactDOM.render/hydrate)
  · test (runner + version, environment, setup files, enzyme / RTL / snapshots) · lint (eslint version, config,
  settings.react.version) · babel (presets/plugins, classic or automatic runtime) · typescript / flow
  · node (each pin, file:line) · docker (each FROM with stage, install/build commands) · ci (node version,
  commands) · package manager (lockfile, workspaces) · local files the docs require (.env.local, config.local.js…)
  · documented constraints (browsers, IE11, "do not upgrade X") · CLAUDE.md rules on deps, tests, commands · risks.
Return only this block, at most 20 lines:

status: ok | blocked (<why>)
details: <ART>/agents/D1-discovery.md
stack: <one line>
node: <pins that disagree, or the single version>
test / lint / babel: <one line each>
local files required: <names, or omit>
constraints: <one line each, at most 3>
risks: <one line each, at most 3>
```

## D2 · unused check · `Explore` · haiku
```
Read-only. Repository: <APP>. The dependency inventory flags these packages as unused candidates:
<list: name, section, declared range>.
For each, search for usage the static scan misses: dynamic require/import with variables, webpack
resolve.alias and ProvidePlugin, Babel/ESLint/Jest/PostCSS/Stylelint config shorthands, jest
moduleNameMapper/setupFiles/transform, Storybook main.js addons, CSS/SCSS @import/@use, HTML <script>/<link>,
package.json fields, CI and Docker commands, npx calls, peer requirements of other dependencies
(node_modules/*/package.json peerDependencies), types (@types/*).
Write the table | package | verdict (unused / used-indirect / unsure) | evidence file:line or reason |
to <ART>/agents/D2-unused.md.
Return only this block, at most 20 lines:

status: ok
details: <ART>/agents/D2-unused.md
unused: <names>
used-indirect: <name — file:line, one per line>
unsure: <name — reason, one per line>
```

## D3 · library research · `general-purpose` · sonnet · effort medium
```
Research only. Do not edit <WT>. You may read <WT>, run `npm view`, use WebSearch/WebFetch, and download
tarballs into your own scratch dir <ART>/research-<group> (`npm pack <pkg>@<v>`) to read CHANGELOGs.
Goal: for each package below, the smallest version change that runs on React <TARGET> without breaking this
project. Follow the resolution ladder in <SKILL_DIR>/reference/ecosystem.md (keep → same major → next major →
peer override → patch-package → replace).
Packages (inventory rows): <name | installed | react peer | min for 17 (same major) | bridge | latest | notes>
Files that use them: <list from deps-inventory.json usedIn>
For each package: read the changelog/release notes between the installed and the candidate version, list the
breaking changes, and grep <APP> for the APIs they touch. Check open/closed issues mentioning "React 17" when
the peer range says nothing (no React peer, or `*`).
Write one section per package to <ART>/agents/D3-<group>.md:
  LIB <name> <installed> → <recommended> · rung (0 keep … 5 replace) · why · breaking changes that hit this
  code (change → file:line → fix) · breaking changes that do not apply · companions with versions · fallback
  (next rung, concrete) · confidence (high | medium | low, reason) · sources (URLs or tarball paths).
Return only this block, at most 20 lines (one line per package):

status: ok | blocked (<why>)
details: <ART>/agents/D3-<group>.md
<name> <installed> → <recommended> · rung <n> · <k> code changes · companions: <…> · confidence <h|m|l>
doubts: <one line each, or omit>
```

## D4 · experiment · `general-purpose` · sonnet
```
Try one alternative in isolation. Never touch <WT> or the user's checkout.
1. git -C <R> worktree add --detach <ART>/exp-<slug> <BASE_SHA>
2. bash <SKILL_DIR>/scripts/copy-local-files.sh <R> <ART>/exp-<slug> [--package <package-dir>]
3. In <ART>/exp-<slug>/<package-dir>: apply exactly these changes: <dependency commands and/or file edits>
   using <package manager>, with Node command prefix: <NODE_CMD>, and with
   HUSKY=0 HUSKY_SKIP_INSTALL=1 SKIP_SIMPLE_GIT_HOOKS=1 LEFTHOOK=0 exported.
4. Run: bash <SKILL_DIR>/scripts/run-checks.sh <exp app dir> exp-<slug> --out <ART>/exp-<slug>.artifacts --node-cmd "<NODE_CMD>" --steps install,test,build --install plain
5. Read summary.tsv and the metrics files. Write what you applied, the results and the new failures vs the
   baseline (<ART>/logs/baseline) to <ART>/agents/D4-<slug>.md.
6. Remove only your worktree: git -C <R> worktree remove --force <ART>/exp-<slug>
Return only this block, at most 20 lines:

status: ok | failed (<step>) | blocked (<why>)
details: <ART>/agents/D4-<slug>.md · logs: <ART>/exp-<slug>.artifacts
results: install <exit> | test <passed/failed/total> | build <exit>
new failures vs baseline: <test name — file:line — one line of reason, at most 5>
conclusion: <works | fails because … | inconclusive because …>
```

## D5 · diagnosis · `general-purpose` · sonnet · effort high
```
Read-only diagnosis. Edit no file except your own output file. Worktree: <WT> (React <TARGET> migration in progress).
Failure after step <X>, not present in the baseline:
<command> → exit <code> · log: <path to the step log>
<error excerpt, at most 30 lines>
Changes made so far: run `git -C <WT> diff --stat` and read the hunks you need.
Relevant React 17 changes: <SKILL_DIR>/reference/breaking-changes.md
Find the root cause and propose the smallest fix that keeps the old behavior.
Write the root cause (with file:line) and the fix as a unified diff, not applied, to
<ART>/agents/D5-<slug>.patch, and the explanation to <ART>/agents/D5-<slug>.md.
Return only this block, at most 20 lines:

status: ok | blocked (<why>)
root cause: <two lines at most, with file:line>
react 17 change involved: <# from breaking-changes.md, or "none (library/tooling)">
fix: <ART>/agents/D5-<slug>.patch — files: <paths>
verify: <command and expected result>
confidence: <high | medium | low>
```

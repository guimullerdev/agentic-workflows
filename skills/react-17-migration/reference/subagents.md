# Subagent prompts and return blocks

Fill the `<…>` placeholders. Every prompt ends with "Return only the block below, at most N lines".
Do not pass the conversation, raw JSON dumps or whole logs: pass paths and short excerpts. Subagents
never edit `$WT`. Replace any block that comes back over its line cap by asking for a shorter one.

## D1 · discovery · `Explore` · haiku
```
Read-only. Repository: <APP> (inside worktree <WT>). Do not run installs, builds or tests.
Collect facts for a React 16 → 17 migration from: CLAUDE.md, .claude/, README*, CONTRIBUTING*, docs/,
package.json, Dockerfile*, docker-compose*, CI config (.github/workflows, .gitlab-ci.yml, Jenkinsfile,
.circleci, bitbucket-pipelines.yml, azure-pipelines.yml), Babel, ESLint, Jest, webpack/craco/rewired
configs, browserslist, tsconfig/jsconfig, .storybook, SSR entry points, .nvmrc/.node-version/.tool-versions.
Cite file:line for every fact. Return only this block, at most 60 lines:

PROJECT FACTS
stack: <CRA x | custom webpack x | vite | next | gatsby | other> — <config files>
entry: <files that call ReactDOM.render/hydrate>
test: <runner + version, environment, setup files, enzyme? RTL? snapshot?>
lint: <eslint version, config file, extends, settings.react.version>
babel: <config file, presets/plugins, classic or automatic runtime>
typescript: <no | version, type-check script>
node: <each pin with file:line>
docker: <each FROM with stage and file:line; install/build commands inside>
ci: <file:line node version; commands run (lint/test/build)>
package manager: <npm | yarn classic | yarn berry | pnpm>, lockfile, .npmrc present?
documented constraints: <browser support (IE11?), "do not upgrade X", known issues — file:line>
CLAUDE.md rules that affect deps, tests or commands: <…>
risks noticed: <…>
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
Return only this table, at most 40 lines:

| package | verdict (unused / used-indirect / unsure) | evidence file:line or reason |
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
Return only these blocks, at most 40 lines per package:

LIB <name> <installed> → <recommended>
rung: <0 keep | 1 same major | 2 next major | 3 peer override | 4 patch-package | 5 replace>
why: <one or two lines>
breaking changes that hit this code: <change> → <file:line> → <fix>  (or "none found")
breaking changes that do not apply: <short list>
companions: <packages that must move with it, with versions>
fallback if the recommendation fails: <next rung, concrete>
confidence: <high | medium | low> — <reason>
sources: <urls or tarball paths>
```

## D4 · experiment · `general-purpose` · sonnet
```
Try one alternative in isolation. Never touch <WT> or the user's checkout.
1. git -C <R> worktree add --detach <ART>/exp-<slug> <BASE_SHA>
2. In <ART>/exp-<slug>/<package-dir>: apply exactly these changes: <dependency commands and/or file edits>
   using <package manager>, with Node command prefix: <NODE_CMD>.
3. Run: bash <SKILL_DIR>/scripts/run-checks.sh <exp app dir> exp-<slug> --out <ART>/exp-<slug>.artifacts --node-cmd "<NODE_CMD>" --steps install,test,build --install plain
4. Read summary.tsv and the metrics files.
5. Remove only your worktree: git -C <R> worktree remove --force <ART>/exp-<slug>
Return only this block, at most 30 lines:

EXPERIMENT <slug>
changes: <what was applied>
results: install <exit> | test <passed/failed/total> | build <exit>
new failures vs baseline: <test names or errors, or none>
conclusion: <works | fails because … | inconclusive because …>
artifacts: <ART>/exp-<slug>.artifacts
```

## D5 · diagnosis · `general-purpose` · sonnet · effort high
```
Read-only diagnosis. Do not edit any file. Worktree: <WT> (React <TARGET> migration in progress).
Failure after step <X>, not present in the baseline:
<command> → exit <code>
<error excerpt, at most 60 lines>
Changes made so far: <git -C WT diff --stat, plus the relevant hunks>
Relevant React 17 changes: <SKILL_DIR>/reference/breaking-changes.md
Find the root cause and propose the smallest fix that keeps the old behavior.
Return only this block, at most 50 lines:

DIAGNOSIS
root cause: <one paragraph, with file:line>
react 17 change involved: <# from breaking-changes.md, or "none (library/tooling)">
fix (unified diff, not applied):
<diff>
how to verify: <command and expected result>
confidence: <high | medium | low>
```

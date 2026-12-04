#!/usr/bin/env bash
# Prints the facts the migration depends on: local tooling, package manager, Node pins
# (.nvmrc, engines, Volta, Dockerfile, CI), version managers, Docker and React versions.
# Read-only. Usage: detect-env.sh <project-dir>
set -uo pipefail

PROJECT="$(cd "${1:-.}" && pwd)"
cd "$PROJECT" || exit 2

v() { command -v "$1" >/dev/null 2>&1 && "$@" 2>/dev/null | head -1 || echo "absent"; }
pkg_field() { node -e 'const p=require(process.argv[1]);const k=process.argv[2].split(".");let v=p;for(const x of k){v=v&&v[x]}process.stdout.write(v==null?"":(typeof v==="string"?v:JSON.stringify(v)))' "$PROJECT/package.json" "$1" 2>/dev/null; }
installed() { node -e 'try{process.stdout.write(require(process.argv[1]+"/node_modules/"+process.argv[2]+"/package.json").version)}catch(e){process.stdout.write("not installed")}' "$PROJECT" "$1"; }

echo "## Local tooling"
echo "platform: $(uname -s) $(uname -m)"
echo "node_local: $(v node -v)"
echo "npm_local: $(v npm -v)"
echo "yarn_local: $(v yarn -v)"
echo "pnpm_local: $(v pnpm -v)"
echo "corepack: $(v corepack --version)"
managers=""
for m in fnm volta mise asdf n; do command -v "$m" >/dev/null 2>&1 && managers="$managers $m"; done
[ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ] && managers="$managers nvm"
echo "version_managers:${managers:- none}"
if command -v docker >/dev/null 2>&1; then
  if docker info >/dev/null 2>&1; then echo "docker: running"; else echo "docker: installed, daemon not reachable"; fi
else echo "docker: absent"; fi

echo
echo "## Package manager"
lock=""
[ -f package-lock.json ] && lock="$lock package-lock.json"
[ -f npm-shrinkwrap.json ] && lock="$lock npm-shrinkwrap.json"
[ -f yarn.lock ] && lock="$lock yarn.lock"
[ -f pnpm-lock.yaml ] && lock="$lock pnpm-lock.yaml"
echo "lockfiles:${lock:- none}"
pm="npm"
if [ -f pnpm-lock.yaml ]; then pm="pnpm"
elif [ -f yarn.lock ]; then if [ -f .yarnrc.yml ]; then pm="yarn-berry"; else pm="yarn-classic"; fi
fi
echo "package_manager: $pm"
echo "packageManager_field: $(pkg_field packageManager)"
[ -n "$(pkg_field workspaces)" ] && echo "workspaces: $(pkg_field workspaces)"
[ -f pnpm-workspace.yaml ] && echo "workspaces: pnpm-workspace.yaml"
[ -f lerna.json ] && echo "workspaces: lerna.json"
[ -f .yarnrc.yml ] && grep -qE '^nodeLinker:\s*pnp' .yarnrc.yml 2>/dev/null && echo "yarn_pnp: true (no node_modules; inventory reads fewer facts)"
[ -f .yarnrc.yml ] && ! grep -qE '^nodeLinker:' .yarnrc.yml 2>/dev/null && echo "yarn_pnp: probably (berry default when nodeLinker is unset)"
[ -f .npmrc ] && echo "npmrc: present (registry/auth config; never print it) keys: $(grep -oE '^[a-zA-Z@:/._-]+' .npmrc | grep -vE '_auth|token|password' | tr '\n' ' ')"

echo
echo "## Node pins"
for f in .nvmrc .node-version; do [ -f "$f" ] && echo "$f: $(head -1 "$f" | tr -d '[:space:]')"; done
[ -f .tool-versions ] && grep -nE '^(node|nodejs) ' .tool-versions | sed 's/^/.tool-versions:/'
[ -n "$(pkg_field engines.node)" ] && echo "package.json engines.node: $(pkg_field engines.node)"
[ -n "$(pkg_field engines.npm)" ] && echo "package.json engines.npm: $(pkg_field engines.npm)"
[ -n "$(pkg_field engines.yarn)" ] && echo "package.json engines.yarn: $(pkg_field engines.yarn)"
[ -n "$(pkg_field volta.node)" ] && echo "package.json volta.node: $(pkg_field volta.node)"
for f in $(find . -maxdepth 3 \( -name node_modules -o -name .git \) -prune -o -type f \( -name 'Dockerfile*' -o -name '*.Dockerfile' \) -print 2>/dev/null); do
  grep -nE '^\s*(FROM|ARG\s+NODE)' "$f" | sed "s|^|$f:|"
done
for f in $(find . -maxdepth 2 \( -name node_modules -o -name .git \) -prune -o -type f \( -name 'docker-compose*.yml' -o -name 'docker-compose*.yaml' -o -name 'compose*.yml' -o -name 'compose*.yaml' \) -print 2>/dev/null); do
  grep -nE 'image:\s*["'\'']?node:' "$f" | sed "s|^|$f:|"
done
ci_files=""
for f in .gitlab-ci.yml .travis.yml bitbucket-pipelines.yml azure-pipelines.yml Jenkinsfile buildspec.yml .circleci/config.yml; do [ -f "$f" ] && ci_files="$ci_files $f"; done
[ -d .github/workflows ] && ci_files="$ci_files $(ls .github/workflows/*.y*ml 2>/dev/null | tr '\n' ' ')"
if [ -n "$ci_files" ]; then
  # shellcheck disable=SC2086
  grep -nHE 'node-version|node_version|NODE_VERSION|image:\s*["'\'']?node:|nodejs|nvm (use|install)|setup-node' $ci_files 2>/dev/null | head -30
else
  echo "ci: no CI config found"
fi

echo
echo "## React"
for p in react react-dom react-test-renderer @types/react @types/react-dom react-scripts jest jsdom @babel/core @babel/preset-react eslint eslint-plugin-react typescript webpack enzyme enzyme-adapter-react-16 @testing-library/react node-sass sass; do
  d="$(node -e 'const p=require(process.argv[1]);const n=process.argv[2];const s=["dependencies","devDependencies","peerDependencies","optionalDependencies"];for(const k of s){if(p[k]&&p[k][n]){process.stdout.write(p[k][n]+" ("+k+")");break}}' "$PROJECT/package.json" "$p" 2>/dev/null)"
  i="$(installed "$p")"
  if [ -n "$d" ] || [ "$i" != "not installed" ]; then echo "$p: declared ${d:-transitive} | installed $i"; fi
done

echo
echo "## Scripts"
node -e 'const s=require(process.argv[1]).scripts||{};for(const k of Object.keys(s))console.log(k+": "+s[k])' "$PROJECT/package.json" 2>/dev/null

#!/usr/bin/env node
/*
 * Dependency inventory for a React 16 -> 17 migration. Read-only on the project.
 *
 * For every declared dependency it reports: installed version, where it is used (code imports,
 * config references, package.json scripts, peer of another dependency) or "unused?", its React
 * peer range and whether it accepts the target React version. For the ones that do not, it asks
 * the registry (one `npm view` per package) for the smallest version that does, the last version
 * that accepts both the current and the target React (a "bridge" for staged upgrades), and the
 * latest version.
 *
 * Usage:
 *   node deps-inventory.cjs --project <dir> --out <dir> [--target 17.0.2] [--from 16.14.0]
 *                           [--root <dir>] [--no-registry] [--semver <path-to-semver-module>]
 * --root: folder with the lockfile and the hoisted node_modules in a monorepo; default: walk up from
 * --project to the first lockfile (stops at the git top level).
 * Writes <out>/deps-inventory.json and <out>/deps-inventory.md. Needs node_modules installed
 * (run after the baseline install). Plain CommonJS / ES2018 so it runs on old Node versions.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const args = parseArgs(process.argv.slice(2));
const ROOT = path.resolve(args.project || '.');
const OUT = args.out ? path.resolve(args.out) : null;
if (!OUT) fail('--out <dir> is required');
const LOCK_ROOT = args.root ? path.resolve(args.root) : findLockRoot(ROOT);
const NM_DIRS = LOCK_ROOT === ROOT ? [path.join(ROOT, 'node_modules')] : [path.join(ROOT, 'node_modules'), path.join(LOCK_ROOT, 'node_modules')];
const semver = loadSemver();
const pkg = readJson(path.join(ROOT, 'package.json'));
if (!pkg) fail('no package.json in ' + ROOT);

const SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
const SKIP_DIRS = new Set(['node_modules', '.git', 'build', 'dist', 'coverage', '.next', 'out', '.cache',
  'storybook-static', '.yarn', '.pnpm-store', 'bower_components', '.turbo', '.parcel-cache', 'tmp']);
const CODE_EXT = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.vue', '.svelte']);
const STYLE_EXT = new Set(['.css', '.scss', '.sass', '.less', '.styl']);
const HTML_EXT = new Set(['.html', '.ejs', '.hbs']);
const CONFIG_RE = /^(\.babelrc|babel\.config|\.eslintrc|eslint\.config|jest\.config|jest\.setup|webpack|craco\.config|config-overrides|postcss\.config|\.postcssrc|tsconfig|jsconfig|vite\.config|rollup\.config|gulpfile|gruntfile|karma\.conf|\.mocharc|\.stylelintrc|stylelint\.config|\.prettierrc|prettier\.config|commitlint|\.commitlintrc|\.lintstagedrc|lint-staged|\.huskyrc|nodemon|\.browserslistrc|\.swcrc|metro\.config|next\.config|gatsby-|\.size-limit|setupTests)/i;
const SCRIPT_FILE_RE = /(^Dockerfile|\.Dockerfile$|^Makefile$|\.sh$|\.ya?ml$|^Jenkinsfile$|^Procfile$)/;

// Packages whose version must equal react's, and known gotchas the peer range does not reveal.
const EXACT_WITH_REACT = new Set(['react-dom', 'react-test-renderer', '@hot-loader/react-dom', 'react-is']);
const KNOWN = {
  'enzyme-adapter-react-16': 'No official enzyme adapter for 17. Swap for @wojtekmaj/enzyme-adapter-react-17 (unofficial, peer react ^17) and update the enzyme setup file.',
  'enzyme': 'Works on 17 only through the unofficial adapter. Long term: React Testing Library (both can coexist).',
  'react-test-renderer': 'Must be the exact react version.',
  '@hot-loader/react-dom': 'Must be the exact react version, or removed.',
  'react-hot-loader': 'React 17 support from 4.13.0.',
  '@testing-library/react': '13+ requires React 18; the last line for React 17 is 12.1.5.',
  'react-scripts': '3.x runs jest 24 + jsdom 14: React 17 onFocus/onBlur tests can fail (jsdom < 16.3 lacks focusin/focusout). Minimal fix: jest-environment-jsdom-sixteen. react-scripts 4.0.3 only needed for the new JSX transform.',
  'jest': 'jsdom must be >= 16.3 for React 17 focus events in tests (jest 26 ships jsdom 16.4; on jest 24/25 use jest-environment-jsdom-sixteen).',
  'jsdom': 'Needs >= 16.3 for React 17 onFocus/onBlur in tests.',
  'recompose': 'Unmaintained; peer stops at 16 but it only uses public APIs. Usually fine on 17 with a peer override; prove it with tests.',
  'react-dates': 'Unmaintained; peer stops at ^16.1.1. Usually fine on 17 with a peer override; replace only if tests fail.',
  '@reach/router': 'Unmaintained; peer stops at 16.x. Works on 17 in practice; successor (react-router 6) is a large change. Prefer override + tests.',
  'react-apollo': 'Deprecated; peer stops at ^16.8. Successor @apollo/client 3 changes imports. Prefer override + tests first.',
  'react-native-web': 'Versions up to 0.12 import react-dom/unstable-native-dependencies, removed in React 17; needs 0.13+.',
  'node-sass': 'Deprecated and bound to the Node version. Irrelevant to React 17 unless Node changes; then move to sass.',
  'eslint-plugin-react': 'Matters only for the optional new JSX transform: plugin:react/jsx-runtime exists from 7.23.0.',
  '@babel/preset-react': 'Matters only for the optional new JSX transform: runtime "automatic" needs 7.9.0+.',
  '@types/react': 'Move to ^17 with react when the project uses TypeScript or type-checks JS.',
  '@types/react-dom': 'Move to ^17 with react-dom.',
  'react-dom': 'Must move together with react, same exact version.'
};
// Used without an import: the key is used when the value's package is declared (or the config mentions it).
const IMPLICIT = {
  'babel-jest': 'jest', 'jest-environment-jsdom': 'jest', 'webpack-cli': 'webpack', '@babel/runtime': '@babel/plugin-transform-runtime',
  'core-js': '@babel/preset-env', 'regenerator-runtime': '@babel/preset-env', 'react-dom': 'react', 'scheduler': 'react-dom',
  'eslint-config-react-app': 'react-scripts', 'babel-preset-react-app': 'react-scripts', 'sass': 'sass-loader', 'node-sass': 'sass-loader',
  'postcss': 'postcss-loader', 'ts-loader': 'webpack', 'babel-loader': 'webpack', 'style-loader': 'webpack', 'css-loader': 'webpack'
};
const TOOLCHAIN = ['react', 'react-dom', 'react-scripts', '@craco/craco', 'react-app-rewired', 'webpack', 'webpack-dev-server',
  '@babel/core', '@babel/preset-react', 'babel-core', 'babel-preset-react', 'eslint', 'eslint-plugin-react',
  'eslint-plugin-react-hooks', 'babel-eslint', '@babel/eslint-parser', 'jest', 'jsdom', 'enzyme', 'typescript',
  '@types/react', 'node-sass', 'sass', 'sass-loader', '@storybook/react', 'next', 'gatsby', 'vite', 'parcel', 'parcel-bundler'];

main().catch(function (e) { fail(e && e.stack || String(e)); });

async function main() {
  const reactInstalled = installedVersion('react');
  const FROM = args.from || reactInstalled || cleanRange(depRange('react')) || '16.14.0';
  const TARGET = args.target || '17.0.2';

  // 1. Declared dependencies.
  const deps = [];
  SECTIONS.forEach(function (section) {
    Object.keys(pkg[section] || {}).forEach(function (name) {
      if (section === 'peerDependencies' && deps.some(function (d) { return d.name === name; })) return;
      deps.push({ name: name, section: section, declared: pkg[section][name] });
    });
  });

  // 2. Read the project once.
  const files = walk(ROOT);
  const usage = scanUsage(files, deps);

  // 3. Installed facts, usage classification and React peer check.
  const installedPkgs = {};
  deps.forEach(function (d) { installedPkgs[d.name] = readInstalled(d.name); });
  const peerOf = {};
  deps.forEach(function (d) {
    const p = installedPkgs[d.name];
    Object.keys((p && p.peerDependencies) || {}).forEach(function (peer) { (peerOf[peer] = peerOf[peer] || []).push(d.name); });
  });
  const declared = new Set(deps.map(function (d) { return d.name; }));
  const depOf = {};
  deps.forEach(function (d) {
    const p = installedPkgs[d.name];
    Object.keys((p && p.dependencies) || {}).forEach(function (dep) { if (declared.has(dep)) (depOf[dep] = depOf[dep] || []).push(d.name); });
  });
  const usesTs = files.some(function (f) { return /\.tsx?$/.test(f) || /tsconfig\.json$/.test(f); });

  deps.forEach(function (d) {
    const p = installedPkgs[d.name];
    d.installed = p ? p.version : null;
    const u = usage[d.name];
    const kinds = [];
    if (u.code.length) kinds.push('code ' + u.code.length + ' files (e.g. ' + u.code[0] + ')');
    if (u.scripts.length) kinds.push('script (' + u.scripts[0] + ')');
    if (u.config.length) kinds.push('config (' + u.config[0] + ')');
    if (!kinds.length && peerOf[d.name]) kinds.push('peer of ' + peerOf[d.name].slice(0, 3).join(', '));
    if (!kinds.length && IMPLICIT[d.name] && declared.has(IMPLICIT[d.name])) kinds.push('implicit (used by ' + IMPLICIT[d.name] + ')');
    if (!kinds.length && /^@types\//.test(d.name)) {
      const base = typesBase(d.name);
      const baseUsed = usage[base] && (usage[base].code.length || usage[base].config.length);
      if (baseUsed || usesTs || ['node', 'jest'].indexOf(base) >= 0) kinds.push('types' + (baseUsed ? ' of ' + base : ''));
    }
    if (!kinds.length && d.name === 'typescript' && usesTs) kinds.push('config (tsconfig.json)');
    d.usage = kinds.length ? kinds.join('; ') : 'unused?';
    if (!kinds.length && depOf[d.name]) d.usageHint = 'also a dependency of ' + depOf[d.name].slice(0, 3).join(', ') + ' (direct declaration may be redundant)';
    d.usedIn = u.code.slice(0, 20);

    const peers = (p && p.peerDependencies) || {};
    d.reactPeer = peers.react || null;
    d.reactDomPeer = peers['react-dom'] || null;
    d.bundlesReact = !!(p && p.dependencies && (p.dependencies.react || p.dependencies['react-dom']));
    if (d.name === 'react' || EXACT_WITH_REACT.has(d.name)) d.status = 'upgrade';
    else if (d.reactPeer || d.reactDomPeer) {
      const okReact = !d.reactPeer || safeSatisfies(TARGET, d.reactPeer);
      const okDom = !d.reactDomPeer || safeSatisfies(TARGET, d.reactDomPeer);
      d.status = okReact && okDom ? 'ok' : 'blocks';
    } else d.status = p ? 'no-react-peer' : 'not-installed';
    if (d.bundlesReact) d.status = 'blocks';
    d.note = [KNOWN[d.name] || (d.bundlesReact ? 'Lists react/react-dom in dependencies: risk of two React copies.' : ''), d.usageHint || ''].filter(Boolean).join(' ');
  });

  // 4. Registry lookups: what blocks, exact companions, and anything not installed (failed install or
  //    Yarn PnP), whose React peer then comes from the registry entry of the declared version.
  const toQuery = deps.filter(function (d) {
    return !args['no-registry'] && d.name !== 'react' && (d.status === 'blocks' || EXACT_WITH_REACT.has(d.name) || !d.installed);
  });
  await mapLimit(toQuery, 6, async function (d) {
    const base = d.installed || cleanRange(d.declared) || '0.0.0';
    const versions = await npmViewVersions(d.name, base);
    if (!versions || !versions.length) { d.registry = { error: 'npm view failed' }; return; }
    const ok = function (v, r) {
      const pr = (v.peerDependencies || {}).react; const pd = (v.peerDependencies || {})['react-dom'];
      if (!pr && !pd) return null;
      return (!pr || safeSatisfies(r, pr)) && (!pd || safeSatisfies(r, pd));
    };
    if (!d.installed) {
      // Current version = highest published version matching the declared range (what an install would pick).
      const matching = versions.filter(function (v) { return safeSatisfies(v.version, d.declared); });
      const cur = matching.length ? matching[matching.length - 1] : versions[0];
      d.resolvedFromRegistry = cur.version;
      d.reactPeer = (cur.peerDependencies || {}).react || null;
      d.reactDomPeer = (cur.peerDependencies || {})['react-dom'] || null;
      if (!EXACT_WITH_REACT.has(d.name)) {
        const r = ok(cur, TARGET);
        d.status = r === null ? 'no-react-peer' : (r ? 'ok' : 'blocks');
      }
      d.note = [d.note, 'Not installed: peer read from the registry for ' + cur.version + '.'].filter(Boolean).join(' ');
      if (d.status !== 'blocks' && !EXACT_WITH_REACT.has(d.name)) return;
    }
    const current = d.installed || d.resolvedFromRegistry;
    const exactOk = function (v) { return v.version === TARGET; };
    const supports = EXACT_WITH_REACT.has(d.name) ? exactOk : function (v) { return ok(v, TARGET) === true; };
    const first = versions.find(supports);
    const sameMajor = versions.find(function (v) { return supports(v) && current && semver.major(v.version) === semver.major(current); });
    const bridge = EXACT_WITH_REACT.has(d.name) ? null : versions.find(function (v) { return ok(v, TARGET) === true && ok(v, FROM) === true; });
    const latest = versions[versions.length - 1];
    d.registry = {
      minFor17: first ? first.version : null,
      minFor17SameMajor: sameMajor ? sameMajor.version : null,
      bridge: bridge ? bridge.version : null,
      latest: latest ? latest.version : null,
      latestReactPeer: latest && latest.peerDependencies ? latest.peerDependencies.react || null : null,
      deprecated: latest && latest.deprecated ? String(latest.deprecated).slice(0, 160) : null
    };
    const target = sameMajor || first;
    d.changeType = target && current ? changeType(current, target.version) : (target ? 'unknown' : 'no version supports ' + TARGET);
  });

  // 5. Toolchain snapshot (including nested jsdom copies, which decide the focus-event issue).
  const toolchain = {};
  TOOLCHAIN.forEach(function (n) { const v = installedVersion(n); if (v) toolchain[n] = v; });
  const jsdoms = findNested('jsdom');
  if (jsdoms.length) toolchain['jsdom (all copies)'] = jsdoms.join(', ');

  const result = {
    generatedAt: new Date().toISOString(), project: ROOT, lockRoot: LOCK_ROOT, from: FROM, target: TARGET,
    react: { declared: depRange('react'), installed: reactInstalled },
    toolchain: toolchain, deps: deps,
    summary: {
      total: deps.length,
      blocking: deps.filter(function (d) { return d.status === 'blocks'; }).map(function (d) { return d.name; }),
      mustMoveWithReact: deps.filter(function (d) { return d.status === 'upgrade'; }).map(function (d) { return d.name; }),
      unusedCandidates: deps.filter(function (d) { return d.usage === 'unused?'; }).map(function (d) { return d.name; }),
      notInstalled: deps.filter(function (d) { return !d.installed; }).map(function (d) { return d.name; }),
      deprecated: deps.filter(function (d) { return d.registry && d.registry.deprecated; }).map(function (d) { return d.name; }),
      jsdomBelow163: jsdoms.filter(function (v) { return semver.valid(v) && semver.lt(v, '16.3.0'); })
    }
  };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'deps-inventory.json'), JSON.stringify(result, null, 2));
  fs.writeFileSync(path.join(OUT, 'deps-inventory.md'), toMarkdown(result));
  const s = result.summary;
  console.log('deps: ' + s.total + ' | blocking 17: ' + s.blocking.length + ' | move with react: ' + s.mustMoveWithReact.length +
    ' | unused?: ' + s.unusedCandidates.length + ' | not installed: ' + s.notInstalled.length + ' | deprecated: ' + s.deprecated.length);
  if (s.blocking.length) console.log('blocking: ' + s.blocking.join(', '));
  if (s.unusedCandidates.length) console.log('unused?: ' + s.unusedCandidates.join(', '));
  if (s.jsdomBelow163.length) console.log('WARNING jsdom ' + s.jsdomBelow163.join(', ') + ' < 16.3: React 17 onFocus/onBlur will not fire in tests (see reference/ecosystem.md, Testing stack).');
  console.log('written: ' + path.join(OUT, 'deps-inventory.md'));
}

// ---------- usage scan ----------
function scanUsage(files, deps) {
  const names = new Set(deps.map(function (d) { return d.name; }));
  const usage = {};
  deps.forEach(function (d) { usage[d.name] = { code: [], config: [], scripts: [] }; });
  const aliases = {}; // short token used in babel/eslint/jest configs -> package
  deps.forEach(function (d) { configAliases(d.name).forEach(function (a) { (aliases[a] = aliases[a] || []).push(d.name); }); });
  const bins = {};
  deps.forEach(function (d) {
    const p = readInstalled(d.name);
    let b = p && p.bin;
    if (typeof b === 'string') b = { [d.name.replace(/^@[^/]+\//, '')]: b };
    Object.keys(b || {}).forEach(function (k) { (bins[k] = bins[k] || []).push(d.name); });
  });

  const add = function (kind, name, rel) { if (usage[name] && usage[name][kind].indexOf(rel) < 0) usage[name][kind].push(rel); };
  const specRe = /(?:\bfrom\s*|\brequire\s*\(\s*|\bimport\s*\(\s*|\bimport\s+|require\.resolve\s*\(\s*|jest\.(?:mock|requireActual|doMock|unmock)\s*\(\s*)['"`]([^'"`\s]+)['"`]/g;
  const styleRe = /@(?:import|use|forward)\s+(?:url\()?\s*['"]~?([^'")]+)['"]|url\(\s*['"]?~([^'")]+)/g;
  const htmlRe = /node_modules\/((?:@[^/'"]+\/)?[^/'"]+)/g;
  const quotedRe = /['"`]([^'"`\s]{1,120})['"`]/g;

  files.forEach(function (abs) {
    const rel = path.relative(ROOT, abs);
    const base = path.basename(abs);
    const ext = path.extname(abs).toLowerCase();
    let text;
    try { text = fs.readFileSync(abs, 'utf8'); } catch (e) { return; }
    const isConfig = CONFIG_RE.test(base) || /^\.storybook\//.test(rel) || /^config\//.test(rel);
    let m;
    if (CODE_EXT.has(ext)) {
      specRe.lastIndex = 0;
      while ((m = specRe.exec(text))) { const n = pkgName(m[1]); if (n && names.has(n)) add(isConfig ? 'config' : 'code', n, rel); }
    }
    if (STYLE_EXT.has(ext)) {
      styleRe.lastIndex = 0;
      while ((m = styleRe.exec(text))) { const n = pkgName(m[1] || m[2]); if (n && names.has(n)) add('code', n, rel); }
    }
    if (HTML_EXT.has(ext)) {
      htmlRe.lastIndex = 0;
      while ((m = htmlRe.exec(text))) { if (names.has(m[1])) add('code', m[1], rel); }
    }
    if (isConfig || (rel === base && /^\..*rc(\.\w+)?$/.test(base)) || (rel === base && /\.json$/.test(base) && base !== 'package.json' && !/lock/.test(base))) {
      quotedRe.lastIndex = 0;
      while ((m = quotedRe.exec(text))) {
        const tok = m[1];
        const t2 = tok.replace(/^plugin:/, '').replace(/\/.*$/, '');
        [tok, t2, pkgName(tok)].forEach(function (t) {
          if (!t) return;
          if (names.has(t)) add('config', t, rel);
          (aliases[t] || []).forEach(function (n) { add('config', n, rel); });
        });
      }
    }
    if (SCRIPT_FILE_RE.test(base) || /^\.github\//.test(rel)) {
      Object.keys(bins).forEach(function (b) {
        if (new RegExp('(^|[\\s/"\'`(;&|])' + esc(b) + '($|[\\s"\'`);&|])', 'm').test(text)) bins[b].forEach(function (n) { add('scripts', n, rel); });
      });
      names.forEach(function (n) { if (new RegExp('(npx|yarn|pnpm (dlx|exec))\\s+' + esc(n) + '\\b').test(text)) add('scripts', n, rel); });
    }
  });

  // package.json: scripts (bins) and tool config fields.
  const scriptsText = Object.keys(pkg.scripts || {}).map(function (k) { return pkg.scripts[k]; }).join('\n');
  Object.keys(bins).forEach(function (b) {
    if (new RegExp('(^|[\\s/"\'`(;&|])' + esc(b) + '($|[\\s"\'`);&|])', 'm').test(scriptsText)) bins[b].forEach(function (n) { add('scripts', n, 'package.json#scripts'); });
  });
  names.forEach(function (n) { if (new RegExp('(^|[\\s/;&|])' + esc(n) + '([\\s/;&|]|$)', 'm').test(scriptsText)) add('scripts', n, 'package.json#scripts'); });
  ['babel', 'eslintConfig', 'jest', 'prettier', 'stylelint', 'husky', 'lint-staged', 'commitlint', 'browserslist', 'postcss', 'config'].forEach(function (field) {
    if (!pkg[field]) return;
    const text = JSON.stringify(pkg[field]);
    let m; quotedRe.lastIndex = 0;
    while ((m = quotedRe.exec(text))) {
      const tok = m[1]; const t2 = tok.replace(/^plugin:/, '').replace(/\/.*$/, '');
      [tok, t2, pkgName(tok)].forEach(function (t) {
        if (!t) return;
        if (names.has(t)) add('config', t, 'package.json#' + field);
        (aliases[t] || []).forEach(function (n) { add('config', n, 'package.json#' + field); });
      });
    }
  });
  return usage;
}

function configAliases(name) {
  const out = [];
  let m;
  if ((m = name.match(/^@babel\/(preset|plugin)-(.+)$/))) out.push('@babel/' + m[2]);
  if ((m = name.match(/^babel-(preset|plugin)-(.+)$/))) out.push(m[2]);
  if ((m = name.match(/^(@[^/]+)\/babel-(preset|plugin)(?:-(.+))?$/))) out.push(m[3] ? m[1] + '/' + m[3] : m[1]);
  if ((m = name.match(/^eslint-(plugin|config)-(.+)$/))) out.push(m[2]);
  if ((m = name.match(/^(@[^/]+)\/eslint-(plugin|config)(?:-(.+))?$/))) out.push(m[3] ? m[1] + '/' + m[3] : m[1]);
  if ((m = name.match(/^jest-(environment|watch|runner|preset)-(.+)$/))) out.push(m[2]);
  if ((m = name.match(/^(stylelint|prettier)-(config|plugin)-(.+)$/))) out.push(m[3]);
  if ((m = name.match(/^postcss-(.+)$/))) out.push(m[1]);
  return out;
}

// ---------- registry ----------
function npmViewVersions(name, from) {
  return new Promise(function (resolve) {
    const range = semver.valid(from) ? '>=' + from : '*';
    cp.execFile('npm', ['view', name + '@' + range, 'version', 'peerDependencies', 'deprecated', '--json'],
      { cwd: ROOT, maxBuffer: 64 * 1024 * 1024, timeout: 120000 }, function (err, stdout) {
        if (err && !stdout) return resolve(null);
        let data;
        try { data = JSON.parse(stdout); } catch (e) { return resolve(null); }
        if (!Array.isArray(data)) data = [data];
        data = data.map(function (v) { return typeof v === 'string' ? { version: v } : v; })
          .filter(function (v) { return v && v.version && semver.valid(v.version); });
        const stable = data.filter(function (v) { return !semver.prerelease(v.version); });
        const list = (stable.length ? stable : data).sort(function (a, b) { return semver.compare(a.version, b.version); });
        resolve(list);
      });
  });
}

// ---------- markdown ----------
function toMarkdown(r) {
  const L = [];
  L.push('# Dependency inventory — React ' + r.from + ' → ' + r.target, '');
  L.push('Generated ' + r.generatedAt + ' from `' + r.project + '`.', '');
  L.push('## Summary', '');
  L.push('- Declared dependencies: ' + r.summary.total);
  L.push('- Block React ' + r.target + ' (peer range or bundled React): ' + (r.summary.blocking.join(', ') || 'none'));
  L.push('- Must move with react (exact version): ' + (r.summary.mustMoveWithReact.join(', ') || 'none'));
  L.push('- Unused candidates (verify before removing): ' + (r.summary.unusedCandidates.join(', ') || 'none'));
  L.push('- Declared but not installed: ' + (r.summary.notInstalled.join(', ') || 'none'));
  L.push('- Deprecated on the registry: ' + (r.summary.deprecated.join(', ') || 'none'));
  L.push('- jsdom below 16.3 (React 17 focus events will not fire in tests): ' + (r.summary.jsdomBelow163.join(', ') || 'none'), '');
  L.push('## Toolchain (installed)', '');
  Object.keys(r.toolchain).forEach(function (k) { L.push('- ' + k + ': ' + r.toolchain[k]); });
  L.push('', '## Packages', '');
  L.push('| Package | Section | Declared | Installed | Usage | React peer | Status | Min for ' + r.target + ' (same major) | Bridge 16+17 | Latest (react peer) | Notes |');
  L.push('|---|---|---|---|---|---|---|---|---|---|---|');
  const order = { blocks: 0, upgrade: 1, ok: 2, 'no-react-peer': 3, 'not-installed': 4 };
  r.deps.slice().sort(function (a, b) {
    return (order[a.status] - order[b.status]) || (a.usage === 'unused?' ? -1 : 0) - (b.usage === 'unused?' ? -1 : 0) || a.name.localeCompare(b.name);
  }).forEach(function (d) {
    const g = d.registry || {};
    const min = g.error ? g.error : (g.minFor17 ? g.minFor17 + (g.minFor17SameMajor && g.minFor17SameMajor !== g.minFor17 ? ' (' + g.minFor17SameMajor + ')' : (g.minFor17SameMajor ? ' (same)' : '')) : (d.registry ? 'none' : ''));
    const latest = g.latest ? g.latest + (g.latestReactPeer ? ' (' + g.latestReactPeer + ')' : '') : '';
    const notes = [d.note, g.deprecated ? 'DEPRECATED: ' + g.deprecated : '', d.changeType ? 'change: ' + d.changeType : ''].filter(Boolean).join(' ');
    L.push('| ' + [d.name, short(d.section), d.declared, d.installed || '—', d.usage, d.reactPeer || '—', d.status, min, g.bridge || '', latest, notes]
      .map(function (c) { return String(c).replace(/\|/g, '\\|'); }).join(' | ') + ' |');
  });
  L.push('', 'Status: `blocks` = installed peer range (or bundled React) rejects ' + r.target + '; `upgrade` = moves with react; `ok` = peer accepts ' + r.target + '; `no-react-peer` = no React peer declared (check notes).');
  L.push('Usage `unused?` is a candidate only: dynamic requires, webpack aliases and CLI-only tools can hide real usage.');
  return L.join('\n') + '\n';
}

// ---------- helpers ----------
function walk(dir) {
  const out = [];
  (function rec(d, depth) {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    entries.forEach(function (e) {
      const abs = path.join(d, e.name);
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && depth < 25) rec(abs, depth + 1); return; }
      if (!e.isFile()) return;
      try { if (fs.statSync(abs).size > 1024 * 1024) return; } catch (err) { return; }
      const ext = path.extname(e.name).toLowerCase();
      if (CODE_EXT.has(ext) || STYLE_EXT.has(ext) || HTML_EXT.has(ext) || CONFIG_RE.test(e.name) || SCRIPT_FILE_RE.test(e.name) ||
          /^\..*rc(\.\w+)?$/.test(e.name) || ext === '.json') out.push(abs);
    });
  })(dir, 0);
  return out.filter(function (f) { return !/\.min\.js$/.test(f) && !/(package-lock|npm-shrinkwrap)\.json$/.test(f); });
}
function pkgName(spec) {
  if (!spec || /^[./]/.test(spec) || /^(https?:|data:|#)/.test(spec)) return null;
  spec = spec.replace(/^~/, '').replace(/^node:/, '');
  const parts = spec.split('/');
  return spec[0] === '@' ? (parts.length > 1 ? parts[0] + '/' + parts[1] : null) : parts[0];
}
function typesBase(name) {
  const b = name.replace(/^@types\//, '');
  return b.indexOf('__') > 0 ? '@' + b.replace('__', '/') : b;
}
function depRange(name) { for (const s of SECTIONS) if (pkg[s] && pkg[s][name]) return pkg[s][name]; return null; }
function readInstalled(name) {
  for (const dir of NM_DIRS) { const p = readJson(path.join(dir, name, 'package.json')); if (p) return p; }
  return null;
}
function installedVersion(name) { const p = readInstalled(name); return p ? p.version : null; }
function findLockRoot(start) {
  let top = '/';
  try { top = cp.execFileSync('git', ['-C', start, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch (e) { /* not a repo */ }
  let d = start;
  for (;;) {
    if (['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml'].some(function (f) { return fs.existsSync(path.join(d, f)); })) return d;
    if (d === top || path.dirname(d) === d) return start;
    d = path.dirname(d);
  }
}
function findNested(name) {
  const found = new Set();
  function rec(d, depth) {
    if (depth > 6) return;
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    entries.forEach(function (e) {
      if (!e.isDirectory()) return;
      const abs = path.join(d, e.name);
      if (e.name === name) { const p = readJson(path.join(abs, 'package.json')); if (p && p.name === name) found.add(p.version); return; }
      if (e.name === 'node_modules' || e.name[0] === '@' || d.endsWith('node_modules')) rec(abs, depth + 1);
    });
  }
  NM_DIRS.forEach(function (dir) { rec(dir, 0); });
  return Array.from(found);
}
function cleanRange(r) {
  if (!r) return null;
  const m = String(r).match(/(\d+)\.(\d+|x|\*)?(?:\.(\d+|x|\*))?/);
  if (!m) return null;
  const v = m[1] + '.' + (/\d/.test(m[2] || '') ? m[2] : '0') + '.' + (/\d/.test(m[3] || '') ? m[3] : '0');
  return semver.valid(v) ? v : null;
}
function changeType(a, b) {
  if (!semver.valid(a) || !semver.valid(b)) return 'unknown';
  if (semver.major(a) !== semver.major(b)) return 'major';
  if (semver.minor(a) !== semver.minor(b)) return semver.major(a) === 0 ? 'minor (0.x: may break)' : 'minor';
  return a === b ? 'none' : 'patch';
}
function safeSatisfies(v, range) { try { return semver.satisfies(v, range, { includePrerelease: true }); } catch (e) { return false; } }
function short(s) { return { dependencies: 'dep', devDependencies: 'dev', peerDependencies: 'peer', optionalDependencies: 'opt' }[s] || s; }
function esc(s) { return s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'); }
function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } }
async function mapLimit(items, limit, fn) {
  let i = 0;
  const workers = new Array(Math.min(limit, items.length)).fill(0).map(async function () { while (i < items.length) { const item = items[i++]; await fn(item); } });
  await Promise.all(workers);
}
function loadSemver() {
  const tries = [args.semver].concat(NM_DIRS.map(function (d) { return path.join(d, 'semver'); }), ['semver']);
  try { tries.push(path.join(cp.execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim(), 'npm', 'node_modules', 'semver')); } catch (e) { /* ignore */ }
  for (const t of tries) {
    if (!t) continue;
    try { const s = require(t); if (s && s.satisfies && s.valid) return s; } catch (e) { /* next */ }
  }
  fail('semver module not found. Install the project first, or run `npm i --no-save --prefix <scratch> semver@7` and pass --semver <scratch>/node_modules/semver');
}
function parseArgs(a) {
  const o = {};
  for (let i = 0; i < a.length; i++) {
    if (!/^--/.test(a[i])) continue;
    const k = a[i].slice(2);
    if (i + 1 < a.length && !/^--/.test(a[i + 1])) { o[k] = a[i + 1]; i++; } else o[k] = true;
  }
  return o;
}
function fail(msg) { console.error('deps-inventory: ' + msg); process.exit(2); }

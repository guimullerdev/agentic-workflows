#!/usr/bin/env node
/*
 * Static scan of a React front end: stack, scripts, folders, component style, routes, API layer,
 * env var names, tests and existing docs. Read-only. Facts with file:line, never verdicts.
 *
 * Usage:
 *   node fe-scan.cjs --find-apps <repo>                      list folders whose package.json depends on react
 *   node fe-scan.cjs --project <app> --out <dir> [--repo <repo>] [--max 40]
 * Writes <out>/fe-scan.json and <out>/fe-scan.md. Env var VALUES are never read or printed, only names.
 * Plain CommonJS / ES2018 so it runs on old Node versions (legacy React 16 projects).
 */
'use strict';
const fs = require('fs');
const path = require('path');

const args = parseArgs(process.argv.slice(2));
const SKIP_DIRS = new Set(['node_modules', '.git', 'build', 'dist', 'coverage', '.next', 'out', '.cache',
  'storybook-static', '.yarn', 'bower_components', 'vendor', '.turbo', 'tmp', '.idea', '.vscode']);
const EXT = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']);
const TEST_RE = /(__tests__|__mocks__|\.test\.|\.spec\.|setupTests|test-utils|testUtils|jest\.setup|\/tests?\/|\/e2e\/|\/cypress\/)/;

if (args['find-apps']) { findApps(path.resolve(args['find-apps'])); process.exit(0); }

const APP = path.resolve(args.project || '.');
const OUT = args.out ? path.resolve(args.out) : null;
const MAX = parseInt(args.max || '40', 10);
if (!OUT) { console.error('fe-scan: --out <dir> is required'); process.exit(2); }
const pkg = readJson(path.join(APP, 'package.json'));
if (!pkg) { console.error('fe-scan: no package.json in ' + APP); process.exit(2); }
const REPO = path.resolve(args.repo || findUp(APP, '.git') || APP);

// ---------- dependencies by area ----------
const AREAS = [
  ['build', ['react-scripts', '@craco/craco', 'react-app-rewired', 'customize-cra', 'vite', '@vitejs/plugin-react', 'webpack', 'next', 'gatsby', 'parcel', 'parcel-bundler', '@remix-run/react', 'razzle', 'nx', 'turbo']],
  ['language', ['typescript', 'flow-bin', 'prop-types']],
  ['routing', ['react-router', 'react-router-dom', 'connected-react-router', 'react-router-redux', '@reach/router', 'wouter', '@tanstack/react-router', 'history']],
  ['state', ['redux', 'react-redux', '@reduxjs/toolkit', 'redux-thunk', 'redux-saga', 'redux-observable', 'redux-persist', 'reselect', 'mobx', 'mobx-react', 'mobx-state-tree', 'zustand', 'recoil', 'jotai', 'xstate', '@xstate/react', 'immer', 'immutable']],
  ['data', ['axios', '@tanstack/react-query', 'react-query', 'swr', '@apollo/client', 'apollo-client', 'react-apollo', 'graphql', 'urql', 'relay-runtime', 'ky', 'superagent', 'isomorphic-fetch', 'whatwg-fetch', 'socket.io-client']],
  ['ui-kit', ['@mui/material', '@material-ui/core', 'antd', 'react-bootstrap', 'bootstrap', 'reactstrap', 'semantic-ui-react', '@chakra-ui/react', '@blueprintjs/core', 'primereact', '@headlessui/react', '@fluentui/react', 'office-ui-fabric-react', '@mantine/core', 'evergreen-ui', 'grommet', 'rsuite', '@progress/kendo-react-common', 'devextreme-react']],
  ['styling', ['styled-components', '@emotion/react', '@emotion/styled', '@emotion/core', 'sass', 'node-sass', 'less', 'tailwindcss', 'jss', 'react-jss', '@vanilla-extract/css', 'classnames', 'clsx']],
  ['forms', ['formik', 'react-hook-form', 'redux-form', 'final-form', 'react-final-form', 'yup', 'zod', 'joi', 'validator']],
  ['i18n', ['react-i18next', 'i18next', 'react-intl', '@lingui/react', 'react-i18nify', 'react-intl-universal']],
  ['auth', ['keycloak-js', '@react-keycloak/web', '@auth0/auth0-react', 'oidc-client', 'oidc-client-ts', 'react-oidc-context', '@azure/msal-react', '@azure/msal-browser', 'firebase', 'jwt-decode']],
  ['unit-tests', ['jest', 'vitest', '@testing-library/react', '@testing-library/user-event', '@testing-library/jest-dom', 'enzyme', 'react-test-renderer', 'mocha', 'chai', 'karma', 'jasmine', 'sinon', 'msw', 'nock', 'jest-fetch-mock', 'axios-mock-adapter']],
  ['e2e', ['cypress', '@playwright/test', 'playwright', 'puppeteer', 'testcafe', 'nightwatch', 'webdriverio']],
  ['storybook', ['@storybook/react', 'storybook']],
  ['other', ['moment', 'date-fns', 'dayjs', 'lodash', 'ramda', 'react-helmet', 'react-hot-loader']]
];
const deps = Object.assign({}, pkg.peerDependencies || {}, pkg.devDependencies || {}, pkg.dependencies || {});
const stack = {};
AREAS.forEach(function (a) {
  const hits = [];
  Object.keys(deps).forEach(function (name) {
    const match = a[1].indexOf(name) >= 0 || (a[0] === 'ui-kit' && /^@radix-ui\//.test(name)) ||
      (a[0] === 'storybook' && /^@storybook\//.test(name) && name !== '@storybook/react') ||
      (a[0] === 'unit-tests' && /enzyme-adapter-react-\d+$/.test(name));
    if (match) hits.push(name + '@' + deps[name] + installed(name));
  });
  if (hits.length) stack[a[0]] = hits;
});
const reactDeclared = deps.react || null;
const reactInstalled = installedVersion('react');
const reactMajor = majorOf(reactInstalled || reactDeclared);

// ---------- files ----------
const files = walk(APP);
const byExt = {};
let testFiles = 0;
const folders = {};
const comp = { classFiles: 0, hookFiles: 0, connectFiles: 0, contextFiles: 0, hocFiles: 0 };
const examples = { class: [], hooks: [], connect: [], context: [], test: [], story: [] };
const routes = [];
const routerSyntax = {};
const apiClients = [];
const endpoints = {};
const envNames = {};
const entries = [];
let fetchCalls = 0;
let cssModules = 0;
const testLibs = { rtl: 0, enzyme: 0, renderer: 0 };

files.forEach(function (abs) {
  const rel = path.relative(APP, abs).split(path.sep).join('/');
  const ext = path.extname(abs).toLowerCase();
  if (/\.module\.(css|scss|sass|less)$/.test(rel)) { cssModules++; return; }
  if (!EXT.has(ext)) return;
  byExt[ext] = (byExt[ext] || 0) + 1;
  const isTest = TEST_RE.test('/' + rel);
  const isStory = /\.stories\./.test(rel);
  const parts = rel.split('/');
  const key = parts.length > 2 ? parts[0] + '/' + parts[1] : (parts.length === 2 ? parts[0] : '.');
  folders[key] = (folders[key] || 0) + 1;
  let text;
  try { text = fs.readFileSync(abs, 'utf8'); } catch (e) { return; }
  if (isTest) {
    testFiles++;
    if (examples.test.length < 3) examples.test.push(rel);
    if (/@testing-library\/react/.test(text)) testLibs.rtl++;
    if (/from\s+['"]enzyme['"]|require\(\s*['"]enzyme['"]/.test(text)) testLibs.enzyme++;
    if (/react-test-renderer/.test(text)) testLibs.renderer++;
    return;
  }
  if (isStory) { if (examples.story.length < 3) examples.story.push(rel); return; }
  if (/\bextends\s+(?:React\.)?(?:Pure)?Component\b/.test(text)) { comp.classFiles++; push(examples.class, rel); }
  if (/\buse(?:State|Effect|Reducer|Context|Memo|Callback|Ref|Selector|Dispatch|Query|Navigate|History|Params|Location)\s*\(/.test(text)) { comp.hookFiles++; push(examples.hooks, rel); }
  if (/\bconnect\s*\(\s*(?:map|null|state|\(|function)/.test(text)) { comp.connectFiles++; push(examples.connect, rel); }
  if (/\bcreateContext\s*\(/.test(text)) { comp.contextFiles++; push(examples.context, rel); }
  if (/\bwith[A-Z]\w*\s*\(\s*[A-Z]\w*\s*\)/.test(text)) comp.hocFiles++;
  const lines = text.split(/\r?\n/);
  const importsRouter = /react-router|@reach\/router|wouter|@tanstack\/react-router/.test(text);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) continue;
    const at = rel + ':' + (i + 1);
    if (/<Switch\b/.test(line)) routerSyntax['<Switch> (react-router v4/v5)'] = at;
    if (/<Routes\b/.test(line)) routerSyntax['<Routes> (react-router v6+)'] = at;
    if (/\bcreate(?:Browser|Hash|Memory)Router\s*\(/.test(line)) routerSyntax['createBrowserRouter (v6.4+ data router)'] = at;
    if (/\buseRoutes\s*\(/.test(line)) routerSyntax['useRoutes (v6 route objects)'] = at;
    let m = line.match(/<(?:Private|Protected|Auth|Public)?Route\b[^>]*\bpath\s*=\s*\{?\s*["'`]([^"'`]+)["'`]/);
    if (!m && importsRouter) m = line.match(/^\s*path\s*:\s*["'`]([^"'`]+)["'`]/);
    if (m) routes.push({ path: m[1], at: at, guarded: /<(?:Private|Protected|Auth)Route\b/.test(line) });
    if (/\baxios\.create\s*\(|\bnew\s+ApolloClient\s*\(|\bky\.create\s*\(|\bcreateApi\s*\(/.test(line)) apiClients.push(at + ' — ' + line.trim().slice(0, 120));
    if (/\bfetch\s*\(/.test(line)) fetchCalls++;
    const re = /["'`](\/(?:api|v\d+|graphql|rest)\b[^"'`\s?]*)/g;
    let e;
    while ((e = re.exec(line))) { const p = e[1].replace(/\$\{[^}]*\}/g, ':param'); if (!endpoints[p]) endpoints[p] = at; }
    const envRe = /\b(?:process\.env|import\.meta\.env)\.([A-Z][A-Z0-9_]*)/g;
    while ((e = envRe.exec(line))) { if (!envNames[e[1]]) envNames[e[1]] = at; }
    if (/\bReactDOM\.(?:render|hydrate)\s*\(|\bcreateRoot\s*\(|\bhydrateRoot\s*\(/.test(line)) entries.push(at);
  }
});
const nextRouting = (deps.next && (exists(path.join(APP, 'pages')) || exists(path.join(APP, 'src/pages')) || exists(path.join(APP, 'app')) || exists(path.join(APP, 'src/app')))) ? 'Next.js file-based routing' : null;

const CONVENTIONS = ['pages', 'views', 'screens', 'routes', 'router', 'features', 'modules', 'domains', 'components', 'containers', 'layouts', 'hooks', 'services', 'api', 'apis', 'clients', 'store', 'redux', 'reducers', 'actions', 'sagas', 'slices', 'context', 'contexts', 'providers', 'utils', 'helpers', 'lib', 'styles', 'theme', 'i18n', 'locales', 'translations', 'assets', 'types', 'models', 'constants', 'config', 'shared', 'common', 'ui'];
const conventions = {};
Object.keys(folders).forEach(function (k) {
  k.split('/').forEach(function (seg) { if (CONVENTIONS.indexOf(seg) >= 0) conventions[seg] = (conventions[seg] || 0) + folders[k]; });
});

// ---------- tooling and docs ----------
const scripts = pkg.scripts || {};
const tooling = {
  typescript: exists(path.join(APP, 'tsconfig.json')) || !!deps.typescript,
  eslint: anyExists(APP, ['.eslintrc', '.eslintrc.js', '.eslintrc.cjs', '.eslintrc.json', '.eslintrc.yml', '.eslintrc.yaml', 'eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs']) || !!pkg.eslintConfig,
  prettier: anyExists(APP, ['.prettierrc', '.prettierrc.js', '.prettierrc.json', 'prettier.config.js']) || !!pkg.prettier,
  storybook: exists(path.join(APP, '.storybook')),
  cypress: anyExists(APP, ['cypress.json', 'cypress.config.js', 'cypress.config.ts', 'cypress']),
  playwright: anyExists(APP, ['playwright.config.js', 'playwright.config.ts']),
  monorepo: !!(readJson(path.join(REPO, 'package.json')) || {}).workspaces || anyExists(REPO, ['lerna.json', 'pnpm-workspace.yaml', 'nx.json', 'turbo.json'])
};
const docsDir = path.join(REPO, 'docs');
const docs = { architecture: null, react17Reports: [] };
if (exists(path.join(docsDir, 'frontend-architecture.md'))) docs.architecture = 'docs/frontend-architecture.md';
try {
  fs.readdirSync(docsDir).filter(function (n) { return /^react-17-migration-report-.*\.md$/.test(n); }).sort().forEach(function (n) {
    const t = fs.readFileSync(path.join(docsDir, n), 'utf8');
    const d = t.match(/\*\*Decision:\*\*\s*([^\n]+)/);
    docs.react17Reports.push({ file: 'docs/' + n, decision: d ? d[1].trim().slice(0, 160) : 'decision line not found' });
  });
} catch (e) { /* no docs folder */ }
const claudeMd = readText(path.join(REPO, 'CLAUDE.md'));
const reviewRules = readText(path.join(REPO, '.claude/review-rules.md'));
docs.claudeMdFrontend = claudeMd ? /^##\s+Frontend\b/m.test(claudeMd) || /frontend-architecture\.md/.test(claudeMd) : null;
docs.reviewRulesReact = reviewRules ? /\b(React|component|useEffect|Testing Library)\b/.test(reviewRules) : null;

const result = {
  generatedAt: new Date().toISOString(), app: APP, repo: REPO, appRelative: path.relative(REPO, APP) || '.',
  name: pkg.name || null, react: { declared: reactDeclared, installed: reactInstalled, major: reactMajor, hooksAvailable: hooksOk(reactInstalled || reactDeclared) },
  language: tooling.typescript ? 'TypeScript' + (byExt['.js'] || byExt['.jsx'] ? ' (with JS files)' : '') : (deps['flow-bin'] ? 'JavaScript + Flow' : 'JavaScript'),
  packageManager: packageManager(), engines: pkg.engines || null, scripts: scripts, stack: stack,
  files: { total: files.length, byExt: byExt, tests: testFiles, cssModules: cssModules }, folders: topFolders(), conventions: conventions,
  components: comp, examples: examples, testLibs: testLibs,
  routing: { syntax: routerSyntax, next: nextRouting, count: routes.length, routes: routes.slice(0, 200) },
  api: { clients: apiClients.slice(0, 20), fetchCalls: fetchCalls, endpoints: endpoints },
  envNames: envNames, entries: entries, tooling: tooling, docs: docs
};
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'fe-scan.json'), JSON.stringify(result, null, 2));
fs.writeFileSync(path.join(OUT, 'fe-scan.md'), md(result));
console.log('app ' + result.appRelative + ' | react ' + (reactInstalled || reactDeclared || 'none') + ' | files ' + files.length +
  ' (tests ' + testFiles + ') | class ' + comp.classFiles + ' · hooks ' + comp.hookFiles + ' | routes ' + routes.length +
  ' | endpoints ' + Object.keys(endpoints).length + ' | ts ' + tooling.typescript);
console.log('written: ' + path.join(OUT, 'fe-scan.md'));

// ---------- output ----------
function md(r) {
  const L = ['# Front-end scan — ' + (r.name || r.appRelative), '',
    'Generated ' + r.generatedAt + ' from `' + r.appRelative + '` (repo `' + r.repo + '`). Facts only; `—` means not found.', ''];
  L.push('## Stack', '', '| Area | Packages (declared → installed) |', '|---|---|');
  L.push('| react | ' + (r.react.declared || '—') + (r.react.installed ? ' → ' + r.react.installed : '') + (r.react.hooksAvailable === false ? ' (no hooks: < 16.8)' : '') + ' |');
  AREAS.forEach(function (a) { L.push('| ' + a[0] + ' | ' + (r.stack[a[0]] ? r.stack[a[0]].join(', ') : '—') + ' |'); });
  L.push('', 'Language: ' + r.language + '. Package manager: ' + r.packageManager + '. Engines: ' + (r.engines ? JSON.stringify(r.engines) : '—') + '.', '');
  L.push('## Scripts', '');
  Object.keys(r.scripts).forEach(function (k) { L.push('- `' + k + '`: `' + String(r.scripts[k]).slice(0, 140) + '`'); });
  if (!Object.keys(r.scripts).length) L.push('- —');
  L.push('', '## Files', '', 'Total ' + r.files.total + ', tests ' + r.files.tests + ', CSS modules ' + r.files.cssModules + '. By extension: ' +
    Object.keys(r.files.byExt).map(function (k) { return k + ' ' + r.files.byExt[k]; }).join(', ') + '.', '');
  L.push('Folder conventions found: ' + (Object.keys(r.conventions).map(function (k) { return k + ' (' + r.conventions[k] + ')'; }).join(', ') || '—') + '.', '');
  L.push('| Folder | Files |', '|---|---|');
  r.folders.forEach(function (f) { L.push('| `' + f[0] + '` | ' + f[1] + ' |'); });
  L.push('', '## Components', '', '- Class components: ' + r.components.classFiles + ' files' + ex(r.examples.class),
    '- Function components with hooks: ' + r.components.hookFiles + ' files' + ex(r.examples.hooks),
    '- Redux `connect`: ' + r.components.connectFiles + ' files' + ex(r.examples.connect),
    '- `createContext`: ' + r.components.contextFiles + ' files' + ex(r.examples.context),
    '- HOC wrappers (`withX(Component)`): ' + r.components.hocFiles + ' files',
    '- Stories: ' + (r.examples.story.length ? r.examples.story.map(code).join(', ') : '—'), '');
  L.push('## Routing', '');
  Object.keys(r.routing.syntax).forEach(function (k) { L.push('- ' + k + ' — `' + r.routing.syntax[k] + '`'); });
  if (r.routing.next) L.push('- ' + r.routing.next);
  L.push('- Routes found: ' + r.routing.count, '');
  if (r.routing.routes.length) {
    L.push('| Path | Guarded | Where |', '|---|---|---|');
    r.routing.routes.slice(0, MAX).forEach(function (x) { L.push('| `' + x.path + '` | ' + (x.guarded ? 'yes' : '') + ' | `' + x.at + '` |'); });
    if (r.routing.routes.length > MAX) L.push('', '… ' + (r.routing.routes.length - MAX) + ' more in fe-scan.json');
    L.push('');
  }
  L.push('## API layer', '', '- Clients: ' + (r.api.clients.length ? '' : '—'));
  r.api.clients.forEach(function (c) { L.push('  - `' + c + '`'); });
  L.push('- `fetch(` calls: ' + r.api.fetchCalls);
  const eps = Object.keys(r.api.endpoints);
  L.push('- Endpoint literals: ' + eps.length + (eps.length ? '' : ' — paths may be built from variables; grep the client files'));
  eps.slice(0, MAX).forEach(function (p) { L.push('  - `' + p + '` — `' + r.api.endpoints[p] + '`'); });
  if (eps.length > MAX) L.push('  - … ' + (eps.length - MAX) + ' more in fe-scan.json');
  L.push('- Env var names (values never read): ' + (Object.keys(r.envNames).join(', ') || '—'), '');
  L.push('## Entry and tests', '', '- Root render: ' + (r.entries.length ? r.entries.map(code).join(', ') : '—'),
    '- Test files: ' + r.files.tests + ' (Testing Library ' + r.testLibs.rtl + ', enzyme ' + r.testLibs.enzyme + ', test-renderer ' + r.testLibs.renderer + ')' + ex(r.examples.test), '');
  L.push('## Tooling and docs', '');
  Object.keys(r.tooling).forEach(function (k) { L.push('- ' + k + ': ' + (r.tooling[k] ? 'yes' : 'no')); });
  L.push('- docs/frontend-architecture.md: ' + (r.docs.architecture ? 'exists' : 'missing'),
    '- CLAUDE.md points to the front end: ' + label(r.docs.claudeMdFrontend),
    '- .claude/review-rules.md covers React: ' + label(r.docs.reviewRulesReact));
  if (r.docs.react17Reports.length) r.docs.react17Reports.forEach(function (x) { L.push('- React 17 report: `' + x.file + '` — ' + x.decision); });
  else L.push('- React 17 report: none');
  return L.join('\n') + '\n';
}
function ex(list) { return list.length ? ' — e.g. ' + list.map(code).join(', ') : ''; }
function code(s) { return '`' + s + '`'; }
function label(v) { return v === null ? 'file missing' : (v ? 'yes' : 'no'); }
function push(list, rel) { if (list.length < 3) list.push(rel); }
function topFolders() { return Object.keys(folders).map(function (k) { return [k, folders[k]]; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 30); }

// ---------- helpers ----------
function findApps(repo) {
  const found = [];
  (function rec(d, depth) {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    entries.forEach(function (e) {
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && depth < 6) rec(path.join(d, e.name), depth + 1); return; }
      if (e.name !== 'package.json') return;
      const p = readJson(path.join(d, e.name));
      if (!p) return;
      const all = Object.assign({}, p.peerDependencies || {}, p.devDependencies || {}, p.dependencies || {});
      if (all.react && (all['react-dom'] || all.next || all['react-scripts'] || all.vite)) found.push((path.relative(repo, d) || '.') + '  react@' + all.react + (p.name ? '  (' + p.name + ')' : ''));
    });
  })(repo, 0);
  console.log(found.length ? found.join('\n') : 'no React app found under ' + repo);
}
function installedVersion(name) { const p = readJson(path.join(APP, 'node_modules', name, 'package.json')) || readJson(path.join(REPO, 'node_modules', name, 'package.json')); return p ? p.version : null; }
function installed(name) { const v = installedVersion(name); return v ? ' → ' + v : ''; }
function majorOf(v) { const m = String(v || '').match(/(\d+)/); return m ? parseInt(m[1], 10) : null; }
function hooksOk(v) { const m = String(v || '').match(/(\d+)\.(\d+)/); if (!m) return null; const a = +m[1], b = +m[2]; return a > 16 || (a === 16 && b >= 8); }
function packageManager() {
  if (pkg.packageManager) return pkg.packageManager;
  const dirs = [APP, REPO];
  for (let i = 0; i < dirs.length; i++) {
    if (exists(path.join(dirs[i], 'pnpm-lock.yaml'))) return 'pnpm';
    if (exists(path.join(dirs[i], 'yarn.lock'))) return 'yarn';
    if (exists(path.join(dirs[i], 'package-lock.json'))) return 'npm';
    if (exists(path.join(dirs[i], 'bun.lockb')) || exists(path.join(dirs[i], 'bun.lock'))) return 'bun';
  }
  return 'unknown (no lockfile)';
}
function findUp(start, name) { let d = start; for (let i = 0; i < 12; i++) { if (exists(path.join(d, name))) return d; const up = path.dirname(d); if (up === d) break; d = up; } return null; }
function exists(p) { try { fs.statSync(p); return true; } catch (e) { return false; } }
function anyExists(dir, names) { return names.some(function (n) { return exists(path.join(dir, n)); }); }
function readJson(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; } }
function readText(p) { try { return fs.readFileSync(p, 'utf8'); } catch (e) { return null; } }
function walk(dir) {
  const out = [];
  (function rec(d, depth) {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    entries.forEach(function (e) {
      const abs = path.join(d, e.name);
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && e.name.charAt(0) !== '.' && depth < 25) rec(abs, depth + 1); return; }
      if (!e.isFile() || /\.min\.js$/.test(e.name)) return;
      const ext = path.extname(e.name).toLowerCase();
      if (!EXT.has(ext) && !/\.module\.(css|scss|sass|less)$/.test(e.name)) return;
      try { if (fs.statSync(abs).size > 1024 * 1024) return; } catch (err) { return; }
      out.push(abs);
    });
  })(dir, 0);
  return out;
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

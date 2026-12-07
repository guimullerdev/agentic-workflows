#!/usr/bin/env node
/*
 * Validates a branch's front-end changes against a brief written by `frontend-audit brief`.
 * Read-only: runs git read commands and reads files. Never edits code.
 *
 * Usage: node fe-check.cjs --out <dir> [--repo <repo>] [--app <dir>] [--base <ref>] [--brief <file>]
 *   --repo   default: git toplevel of the current folder
 *   --app    front-end folder; default: `app-dir:` line of the brief, else the repo
 *   --base   default: merge-base of HEAD with origin/HEAD, origin/develop, origin/main or origin/master
 *   --brief  default: <repo>/.frontend-audit/brief.md (optional; without it only generic rules run)
 * Compares the working tree (committed + uncommitted + untracked files) with the merge-base.
 * Writes <out>/check.json and <out>/check.md; prints the verdict. Exit code 0 unless the inputs are wrong.
 * Plain CommonJS / ES2018 so it runs on old Node versions.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const args = parseArgs(process.argv.slice(2));
const OUT = args.out ? path.resolve(args.out) : null;
if (!OUT) { console.error('fe-check: --out <dir> is required'); process.exit(2); }
const REPO = path.resolve(args.repo || git(['rev-parse', '--show-toplevel'], process.cwd()) || '.');
const BRIEF_PATH = path.resolve(args.brief || path.join(REPO, '.frontend-audit/brief.md'));
const brief = parseBrief(readText(BRIEF_PATH));
const APP = path.resolve(REPO, args.app || (brief && brief.appDir) || detectApp());
const APP_REL = norm(path.relative(REPO, APP));
const pkg = readJson(path.join(APP, 'package.json'));
if (!pkg) { console.error('fe-check: no package.json in ' + APP + ' (pass --app)'); process.exit(2); }

function detectApp() {
  const found = [];
  (function rec(d, depth) {
    const p = readJson(path.join(d, 'package.json'));
    if (p) {
      const all = Object.assign({}, p.peerDependencies || {}, p.devDependencies || {}, p.dependencies || {});
      if (all.react && (all['react-dom'] || all.next || all['react-scripts'] || all.vite)) found.push(d);
    }
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    entries.forEach(function (e) {
      if (e.isDirectory() && depth < 6 && e.name.charAt(0) !== '.' && ['node_modules', 'build', 'dist', 'coverage', 'vendor'].indexOf(e.name) < 0) rec(path.join(d, e.name), depth + 1);
    });
  })(REPO, 0);
  if (found.length === 1) return found[0];
  if (!found.length) { console.error('fe-check: no React app found in ' + REPO + ' (pass --app)'); process.exit(2); }
  console.error('fe-check: several React apps, pass --app: ' + found.map(function (d) { return path.relative(REPO, d) || '.'; }).join(', '));
  process.exit(2);
}

const EXT = /\.(jsx?|tsx?|mjs|cjs)$/;
const TEST_RE = /(__tests__|__mocks__|\.test\.|\.spec\.|setupTests|test-utils|\/tests?\/|\/e2e\/|\/cypress\/)/;
const STYLE_RE = /\.(css|scss|sass|less|styl)$/;
const SCREEN_RE = /(^|\/)(pages|views|screens|routes)\//;
const API_DIR_RE = /(^|\/)(api|apis|services|service|clients|client|http|requests|data)\//;
const deps = Object.assign({}, pkg.peerDependencies || {}, pkg.devDependencies || {}, pkg.dependencies || {});

// ---------- base and changed files ----------
const base = resolveBase();
if (!base.sha) { console.error('fe-check: could not resolve a base (' + base.tried.join(', ') + '); pass --base'); process.exit(2); }
const changed = [];
(git(['diff', '--name-status', '-M', base.sha], REPO) || '').split('\n').forEach(function (l) {
  if (!l.trim()) return;
  const p = l.split('\t');
  const st = p[0].charAt(0);
  changed.push({ status: st, file: norm(p[p.length - 1]) });
});
(git(['ls-files', '--others', '--exclude-standard'], REPO) || '').split('\n').forEach(function (f) {
  if (f.trim()) changed.push({ status: 'A', file: norm(f.trim()), untracked: true });
});
const files = changed.filter(function (c) { return !/^\.frontend-audit\//.test(c.file); }).map(function (c) {
  c.kind = kindOf(c.file);
  return c;
});
const fe = files.filter(function (c) { return /^fe-/.test(c.kind); });
const feCode = fe.filter(function (c) { return c.kind === 'fe-code' && c.status !== 'D'; });
const feTests = fe.filter(function (c) { return c.kind === 'fe-test' && c.status !== 'D'; });
const outside = files.filter(function (c) { return c.kind === 'outside'; });

// ---------- project facts (light scan) ----------
const appFiles = walk(APP);
const routeFiles = [];
let apiClient = null;
let tsCount = 0, jsCount = 0;
appFiles.forEach(function (abs) {
  const rel = norm(path.relative(REPO, abs));
  if (/\.tsx?$/.test(abs)) tsCount++; else jsCount++;
  if (TEST_RE.test('/' + rel)) return;
  const t = readText(abs) || '';
  if (/<Switch\b|<Routes\b|<Route\b[^>]*\bpath\s*=|\bcreate(?:Browser|Hash|Memory)Router\s*\(|\buseRoutes\s*\(/.test(t) ||
      (/react-router/.test(t) && /^\s*path\s*:\s*["'`]/m.test(t))) routeFiles.push(rel);
  if (!apiClient && /\baxios\.create\s*\(|\bnew\s+ApolloClient\s*\(|\bky\.create\s*\(|\bcreateApi\s*\(/.test(t)) apiClient = rel;
});
const isTs = exists(path.join(APP, 'tsconfig.json')) || !!deps.typescript;
const tsMostly = tsCount > jsCount;
const nextRouting = !!deps.next;
const i18n = ['react-intl', 'react-i18next', 'i18next', '@lingui/react', 'react-i18nify', 'react-intl-universal'].filter(function (d) { return deps[d]; })[0] || null;
const reactVersion = installedVersion('react') || deps.react || '';
const hooksOk = (function () { const m = String(reactVersion).match(/(\d+)\.(\d+)/); return !m || +m[1] > 16 || (+m[1] === 16 && +m[2] >= 8); })();

// ---------- findings ----------
const findings = [];
function add(level, id, msg, where) { findings.push({ level: level, id: id, msg: msg, where: where || [] }); }

if (!files.length) add('note', 'no-diff', 'No changes against ' + base.ref + '.');
// a lockfile alone does not prove front-end work (in a monorepo the root lockfile is shared with the backend)
const feChanged = fe.filter(function (c) { return !/(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/.test(c.file); });
if (brief && brief.ui === 'yes' && !feChanged.length) add('fail', 'ui-missing', 'The brief says the task needs UI, but nothing in the front end changed' + (outside.length ? ' (only ' + outside.length + ' files outside the app)' : '') + '.');
if (brief && brief.ui === 'other-repo') add('note', 'other-repo', 'The brief says the UI lives in another repository: this check cannot verify it.');

const newScreens = feCode.filter(function (c) { return c.status === 'A' && SCREEN_RE.test(c.file); });
const routeChanged = files.some(function (c) { return routeFiles.indexOf(c.file) >= 0; });
if (newScreens.length && !routeChanged && !nextRouting) {
  add('fail', 'screen-not-routed', 'New screen file(s) but no route file changed' + (routeFiles.length ? ' (route files: ' + routeFiles.slice(0, 3).join(', ') + ')' : '') + '.', newScreens.map(function (c) { return c.file; }));
}
if (feCode.length && !feTests.length) {
  add(brief && brief.ui === 'yes' ? 'fail' : 'warn', 'no-test', 'Front-end code changed but no test file was added or changed.', feCode.slice(0, 8).map(function (c) { return c.file; }));
}

const basePkg = parseJsonSafe(git(['show', base.sha + ':' + (APP_REL ? APP_REL + '/' : '') + 'package.json'], REPO));
if (basePkg) {
  const before = Object.assign({}, basePkg.devDependencies || {}, basePkg.dependencies || {});
  const now = Object.assign({}, pkg.devDependencies || {}, pkg.dependencies || {});
  const diffs = [];
  Object.keys(now).forEach(function (k) { if (!(k in before)) diffs.push('+ ' + k + '@' + now[k]); else if (before[k] !== now[k]) diffs.push('~ ' + k + ' ' + before[k] + ' → ' + now[k]); });
  Object.keys(before).forEach(function (k) { if (!(k in now)) diffs.push('- ' + k); });
  if (diffs.length) add('warn', 'deps-changed', 'Dependencies changed: each one needs a reason in the PR (prefer what the project already has).', diffs);
}
const lockChanged = files.some(function (c) { return /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/.test(c.file); });
const pkgChanged = files.some(function (c) {
  if (!/(^|\/)package\.json$/.test(c.file)) return false;
  const dir = c.file.replace(/\/?package\.json$/, '');
  return dir === APP_REL || !dir || APP_REL.indexOf(dir + '/') === 0;   // the app's or a workspace root's manifest
});
if (lockChanged && !pkgChanged) add('warn', 'lockfile-only', 'Lockfile changed without a package.json change: likely an accidental reinstall with another package-manager version.');

feCode.concat(feTests).filter(function (c) { return c.status === 'A'; }).forEach(function (c) {
  if (/\.tsx?$/.test(c.file) && !isTs) add('warn', 'lang-mismatch', 'TypeScript file in a JavaScript project.', [c.file]);
  if (/\.jsx?$/.test(c.file) && isTs && tsMostly && !/config|setup/i.test(c.file)) add('warn', 'lang-mismatch', 'JavaScript file in a TypeScript project.', [c.file]);
});

// added lines
const lineRules = [
  { id: 'debugger', level: 'fail', re: /\bdebugger\s*;?/, msg: '`debugger` left in the code.' },
  { id: 'test-only', level: 'fail', re: /\b(?:it|test|describe)\.only\s*\(|\bfit\s*\(|\bfdescribe\s*\(/, tests: true, msg: '`.only` left in a test: the rest of the suite does not run.' },
  { id: 'test-skip', level: 'warn', re: /\b(?:it|test|describe)\.skip\s*\(|\bxit\s*\(|\bxdescribe\s*\(/, tests: true, msg: 'Skipped test added.' },
  { id: 'console', level: 'warn', re: /\bconsole\.(?:log|debug|info)\s*\(/, code: true, msg: 'console.log left in app code.' },
  { id: 'hardcoded-url', level: 'warn', re: /["'`]https?:\/\/(?!localhost\b|127\.0\.0\.1|www\.w3\.org)[^"'`\s]+/, code: true, msg: 'Hardcoded URL: use the API client / env var.' },
  { id: 'lint-disabled', level: 'warn', re: /eslint-disable/, msg: 'Lint rule disabled.' },
  { id: 'inner-html', level: 'warn', re: /dangerouslySetInnerHTML/, code: true, msg: 'dangerouslySetInnerHTML: content must be sanitized.' },
  { id: 'ts-any', level: 'warn', re: /:\s*any\b|\bas\s+any\b|<any>/, ts: true, msg: '`any` added.' },
  { id: 'todo', level: 'note', re: /\b(?:TODO|FIXME|XXX)\b/, msg: 'TODO/FIXME added.' }
];
const testLibChecks = [
  { re: /@testing-library\/react/, dep: '@testing-library/react' },
  { re: /from\s+['"]enzyme['"]|require\(\s*['"]enzyme['"]/, dep: 'enzyme' },
  { re: /from\s+['"]vitest['"]/, dep: 'vitest' },
  { re: /@testing-library\/user-event/, dep: '@testing-library/user-event' },
  { re: /from\s+['"]msw['"]|from\s+['"]msw\//, dep: 'msw' }
];
const perFile = {};
fe.filter(function (c) { return c.status !== 'D' && EXT.test(c.file); }).forEach(function (c) {
  const added = addedLines(c);
  const isTest = c.kind === 'fe-test';
  added.forEach(function (a) {
    if (/^\s*(\/\/|\*|\/\*)/.test(a.text) && !/eslint-disable|TODO|FIXME|XXX/.test(a.text)) return;
    lineRules.forEach(function (r) {
      if (r.tests && !isTest) return;
      if (r.code && isTest) return;
      if (r.ts && !/\.tsx?$/.test(c.file)) return;
      if (r.re.test(a.text)) (perFile[r.id] = perFile[r.id] || []).push(c.file + ':' + a.line);
    });
    if (!hooksOk && /\buse(?:State|Effect|Reducer|Context|Memo|Callback|Ref)\s*\(/.test(a.text)) (perFile.hooks = perFile.hooks || []).push(c.file + ':' + a.line);
    if (isTest) testLibChecks.forEach(function (t) { if (t.re.test(a.text) && !deps[t.dep]) (perFile['lib:' + t.dep] = perFile['lib:' + t.dep] || []).push(c.file + ':' + a.line); });
    if (!isTest && apiClient && c.file !== apiClient && !API_DIR_RE.test(c.file) && /\bfetch\s*\(|\baxios\.(?:get|post|put|patch|delete|request)\s*\(/.test(a.text)) (perFile.directHttp = perFile.directHttp || []).push(c.file + ':' + a.line);
    if (!isTest && i18n && /\.(jsx|tsx|js)$/.test(c.file) && />\s*[A-Za-zÀ-ſ][^<>{}]{2,}\s*</.test(a.text)) (perFile.text = perFile.text || []).push(c.file + ':' + a.line);
  });
});
lineRules.forEach(function (r) { if (perFile[r.id]) add(r.level, r.id, r.msg, perFile[r.id]); });
if (perFile.hooks) add('fail', 'hooks-unavailable', 'Hooks used, but React ' + reactVersion + ' has no hooks (needs 16.8+).', perFile.hooks);
Object.keys(perFile).filter(function (k) { return /^lib:/.test(k); }).forEach(function (k) { add('fail', 'test-lib-missing', 'Test uses ' + k.slice(4) + ', which is not a dependency of the app.', perFile[k]); });
if (perFile.directHttp) add('warn', 'direct-http', 'HTTP call outside the API layer; the project has a client in ' + apiClient + '.', perFile.directHttp);
if (perFile.text) add('warn', 'untranslated-text', 'Literal UI text while the project uses ' + i18n + '.', perFile.text);

feCode.filter(function (c) { return SCREEN_RE.test(c.file) || /\.(jsx|tsx)$/.test(c.file); }).forEach(function (c) {
  const t = readText(path.join(REPO, c.file)) || '';
  const loadsData = /\buse(?:Query|SWR|Selector|Effect)\s*\(|\bdispatch\s*\(|\bfetch\s*\(|\baxios\b|componentDidMount/.test(t) && /\b(?:get|fetch|load|list|query)[A-Z]\w*\s*\(|\bfetch\s*\(|\buseQuery\s*\(|\buseSWR\s*\(/.test(t);
  if (loadsData && !/loading|isLoading|pending|isFetching|Spinner|Spin\b|Skeleton|Loader/i.test(t)) (perFile.noLoading = perFile.noLoading || []).push(c.file);
  if (loadsData && !/error|isError|catch|Alert|Empty|notFound|NotFound/i.test(t)) (perFile.noError = perFile.noError || []).push(c.file);
});
if (perFile.noLoading) add('warn', 'no-loading-state', 'Loads data but shows no loading state.', perFile.noLoading);
if (perFile.noError) add('warn', 'no-error-state', 'Loads data but handles no error/empty state.', perFile.noError);

// brief points
const points = brief ? brief.points.map(function (p) {
  if (!p.files.length) return { id: p.id, layer: p.layer, status: 'manual', text: p.text, files: [] };
  const hit = p.files.filter(function (f) { return files.some(function (c) { return c.file === norm(path.join(APP_REL, f)) || c.file === norm(f) || c.file.slice(-f.length) === f; }); });
  return { id: p.id, layer: p.layer, status: hit.length === p.files.length ? 'touched' : (hit.length ? 'partial' : 'missing'), text: p.text, files: p.files, hit: hit };
}) : [];
points.filter(function (p) { return p.status === 'missing' || p.status === 'partial'; }).forEach(function (p) {
  const left = p.files.filter(function (f) { return (p.hit || []).indexOf(f) < 0; });
  const absent = left.filter(function (f) { return !exists(path.join(APP, f)) && !exists(path.join(REPO, f)); });
  if (absent.length) add('fail', 'point-not-created', p.id + ' ' + p.layer + ': file(s) the brief says to create do not exist.', absent);
  const unchanged = left.filter(function (f) { return absent.indexOf(f) < 0; });
  if (unchanged.length) add('warn', 'point-unchanged', p.id + ' ' + p.layer + ': existing file(s) not changed; confirm the point needed no change there.', unchanged);
});

// ---------- verdict and output ----------
const nFail = findings.filter(function (f) { return f.level === 'fail'; }).length;
const nWarn = findings.filter(function (f) { return f.level === 'warn'; }).length;
const verdict = nFail ? 'FAIL' : (nWarn ? 'PASS WITH NOTES' : 'PASS');
const result = { generatedAt: new Date().toISOString(), repo: REPO, app: APP_REL || '.', base: base, brief: brief ? BRIEF_PATH : null, ui: brief ? brief.ui : null,
  verdict: verdict, counts: { fail: nFail, warn: nWarn, files: files.length, frontEnd: fe.length, frontEndTests: feTests.length, outside: outside.length },
  findings: findings, points: points, files: files };
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'check.json'), JSON.stringify(result, null, 2));
fs.writeFileSync(path.join(OUT, 'check.md'), md(result));
console.log('verdict: ' + verdict + ' | fail ' + nFail + ' · warn ' + nWarn + ' | files ' + files.length + ' (front end ' + fe.length + ', tests ' + feTests.length + ', outside app ' + outside.length + ') | base ' + base.ref + (brief ? ' | brief ui: ' + brief.ui : ' | no brief'));
findings.filter(function (f) { return f.level !== 'note'; }).forEach(function (f) { console.log('  ' + f.level + ' ' + f.id + ': ' + f.msg + (f.where.length ? ' — ' + f.where.slice(0, 3).join(', ') + (f.where.length > 3 ? ' …' : '') : '')); });
console.log('written: ' + path.join(OUT, 'check.md'));

function md(r) {
  const L = ['# Front-end check — ' + r.verdict, '', 'Generated ' + r.generatedAt + '. App `' + r.app + '`, base `' + r.base.ref + '` (' + r.base.sha.slice(0, 10) + '), brief ' + (r.brief ? '`' + path.relative(REPO, r.brief) + '` (ui: ' + r.ui + ')' : 'none: generic rules only') + '.', '',
    'Files changed: ' + r.counts.files + ' — front end ' + r.counts.frontEnd + ' (tests ' + r.counts.frontEndTests + '), outside the app ' + r.counts.outside + '.', ''];
  ['fail', 'warn', 'note'].forEach(function (lv) {
    const list = r.findings.filter(function (f) { return f.level === lv; });
    if (!list.length) return;
    L.push('## ' + lv, '');
    list.forEach(function (f) { L.push('- **' + f.id + '** — ' + f.msg); f.where.slice(0, 15).forEach(function (w) { L.push('  - `' + w + '`'); }); if (f.where.length > 15) L.push('  - … ' + (f.where.length - 15) + ' more in check.json'); });
    L.push('');
  });
  if (r.points.length) {
    L.push('## Brief points (file level; the agent still checks the behavior)', '', '| Point | Layer | Status | Files |', '|---|---|---|---|');
    r.points.forEach(function (p) { L.push('| ' + p.id + ' | ' + p.layer + ' | ' + p.status + ' | ' + (p.files.map(function (f) { return '`' + f + '`'; }).join(', ') || '—') + ' |'); });
    L.push('');
  }
  L.push('## Changed files', '');
  r.files.forEach(function (c) { L.push('- ' + c.status + ' `' + c.file + '` (' + c.kind + ')'); });
  return L.join('\n') + '\n';
}

// ---------- helpers ----------
function parseBrief(text) {
  if (!text) return null;
  const ui = (text.match(/^ui:\s*(yes|no|unclear|other-repo)\b/m) || [])[1] || 'unclear';
  const appDir = ((text.match(/^app-dir:\s*`?([^`\s]+)`?/m) || [])[1]) || null;
  const pts = [];
  text.split(/\r?\n/).forEach(function (l) {
    const m = l.match(/^\s*-\s*\[[ xX]\]\s*(P\d+)\s+([a-z-]+):\s*(.*)$/);
    if (!m) return;
    const seg = (m[3].match(/files:\s*(.*?)(?:\s+—\s+|$)/) || [])[1] || '';
    const fl = [];
    seg.replace(/`([^`]+)`/g, function (_, f) { fl.push(f.trim()); return ''; });
    pts.push({ id: m[1], layer: m[2], text: m[3].slice(0, 200), files: fl });
  });
  return { ui: ui, appDir: appDir === '.' ? null : appDir, points: pts };
}
function kindOf(file) {
  const inApp = !APP_REL || file === APP_REL || file.indexOf(APP_REL + '/') === 0;
  if (!inApp) {
    // a lockfile in a folder above the app (monorepo root) belongs to the app's install
    const m = file.match(/^(.*?)(?:^|\/)?(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/);
    if (m) { const dir = file.slice(0, file.length - m[2].length).replace(/\/$/, ''); if (!dir || APP_REL.indexOf(dir + '/') === 0) return 'fe-config'; }
    return 'outside';
  }
  if (/(^|\/)(package\.json|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|tsconfig.*\.json|\.eslintrc.*|vite\.config\..*|webpack\.config\..*|craco\.config\..*|babel\.config\..*|jest\.config\..*)$/.test(file)) return 'fe-config';
  if (TEST_RE.test('/' + file) || /\.stories\./.test(file)) return 'fe-test';
  if (STYLE_RE.test(file)) return 'fe-style';
  if (EXT.test(file)) return 'fe-code';
  if (/\.(json|ya?ml|po|properties)$/.test(file) && /(i18n|locale|lang|translations|messages)/i.test(file)) return 'fe-texts';
  return 'fe-other';
}
function addedLines(c) {
  if (c.untracked) return (readText(path.join(REPO, c.file)) || '').split(/\r?\n/).map(function (t, i) { return { line: i + 1, text: t }; });
  const out = [];
  let ln = 0;
  (git(['diff', '-U0', base.sha, '--', c.file], REPO) || '').split('\n').forEach(function (l) {
    const h = l.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (h) { ln = parseInt(h[1], 10); return; }
    if (/^\+\+\+|^---/.test(l)) return;
    if (l.charAt(0) === '+') { out.push({ line: ln, text: l.slice(1) }); ln++; }
  });
  return out;
}
function resolveBase() {
  const tried = [];
  const cands = args.base ? [args.base] : [(git(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], REPO) || '').trim(), 'origin/develop', 'origin/main', 'origin/master', 'develop', 'main', 'master'].filter(Boolean);
  for (let i = 0; i < cands.length; i++) {
    tried.push(cands[i]);
    if (!git(['rev-parse', '--verify', '--quiet', cands[i] + '^{commit}'], REPO)) continue;
    const mb = (git(['merge-base', 'HEAD', cands[i]], REPO) || '').trim();
    if (mb) return { ref: cands[i], sha: mb, tried: tried };
  }
  return { ref: null, sha: null, tried: tried };
}
function git(a, cwd) { try { return cp.execFileSync('git', a, { cwd: cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }); } catch (e) { return null; } }
function installedVersion(name) { const p = readJson(path.join(APP, 'node_modules', name, 'package.json')) || readJson(path.join(REPO, 'node_modules', name, 'package.json')); return p ? p.version : null; }
function norm(p) { return String(p || '').split(path.sep).join('/').replace(/^\.\//, '').replace(/^\.$/, ''); }
function exists(p) { try { fs.statSync(p); return true; } catch (e) { return false; } }
function readJson(p) { return parseJsonSafe(readText(p)); }
function parseJsonSafe(t) { try { return t ? JSON.parse(t) : null; } catch (e) { return null; } }
function readText(p) { try { return fs.readFileSync(p, 'utf8'); } catch (e) { return null; } }
function walk(dir) {
  const SKIP = new Set(['node_modules', '.git', 'build', 'dist', 'coverage', '.next', 'out', '.cache', 'storybook-static', '.yarn', 'vendor', '.turbo', 'tmp', '.frontend-audit']);
  const out = [];
  (function rec(d, depth) {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    entries.forEach(function (e) {
      const abs = path.join(d, e.name);
      if (e.isDirectory()) { if (!SKIP.has(e.name) && e.name.charAt(0) !== '.' && depth < 25) rec(abs, depth + 1); return; }
      if (e.isFile() && EXT.test(e.name) && !/\.min\.js$/.test(e.name)) { try { if (fs.statSync(abs).size <= 1024 * 1024) out.push(abs); } catch (err) { /* skip */ } }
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

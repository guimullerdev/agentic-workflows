#!/usr/bin/env node
/*
 * Static scan for React 17 breaking changes, behavior changes and legacy APIs. Read-only.
 *
 * Usage: node code-scan.cjs --project <dir> --out <dir> [--max-per-rule 25]
 * Writes <out>/code-scan.json and <out>/code-scan.md. Findings are leads, not verdicts: each
 * one says what to check. Severity: breaking (fails or misbehaves on 17), behavior (works but
 * may act differently: review and test), deprecated (works on 17 with warnings), info.
 * Plain CommonJS / ES2018 so it runs on old Node versions.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const args = parseArgs(process.argv.slice(2));
const ROOT = path.resolve(args.project || '.');
const OUT = args.out ? path.resolve(args.out) : null;
const MAX = parseInt(args['max-per-rule'] || '25', 10);
if (!OUT) { console.error('code-scan: --out <dir> is required'); process.exit(2); }

const SKIP_DIRS = new Set(['node_modules', '.git', 'build', 'dist', 'coverage', '.next', 'out', '.cache',
  'storybook-static', '.yarn', 'bower_components', 'vendor', '.turbo', 'tmp']);
const EXT = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']);
const TEST_RE = /(__tests__|__mocks__|\.test\.|\.spec\.|setupTests|test-utils|testUtils|jest\.setup|\/tests?\/)/;

const RULES = [
  // breaking
  { id: 'react-internals', sev: 'breaking', re: /__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED|_reactInternalFiber|_reactInternalInstance|__reactInternalInstance\$|__reactEventHandlers\$|['"]react-dom\/lib\/|['"]react\/lib\//,
    msg: 'Reads React internals. Field names changed in 17 (e.g. __reactEventHandlers$ became __reactProps$, _reactInternalFiber became _reactInternals). Replace with public APIs or refs.' },
  { id: 'simulate-native', sev: 'breaking', re: /SimulateNative/,
    msg: 'ReactTestUtils.SimulateNative was removed. Dispatch real DOM events (element.dispatchEvent / fireEvent).' },
  { id: 'react-proptypes', sev: 'breaking', re: /React\.PropTypes\b/,
    msg: 'React.PropTypes was removed in 16 already: this path is dead or crashing. Use the prop-types package.' },
  { id: 'enzyme-adapter-16', sev: 'breaking', re: /enzyme-adapter-react-16/,
    msg: 'No enzyme adapter for 17. Use @wojtekmaj/enzyme-adapter-react-17 in the enzyme setup file.' },
  { id: 'hot-loader-react-dom', sev: 'breaking', re: /@hot-loader\/react-dom/,
    msg: 'Alias/package must be the exact react version (17.0.2) or removed.' },
  // behavior
  { id: 'document-listener', sev: 'behavior', re: /\b(?:document(?:\.body|\.documentElement)?|window)\.addEventListener\s*\(/,
    msg: 'React 17 listens on the root container, not on document. A React handler calling e.stopPropagation() now stops document/window listeners (click-outside, global shortcuts), and document listeners run after React handlers. Test each flow.' },
  { id: 'native-stop-immediate', sev: 'behavior', re: /nativeEvent\.stopImmediatePropagation|stopImmediatePropagation\s*\(/,
    msg: 'React 16 workaround to stop document listeners. With 17 it may be unnecessary or block more than before.' },
  { id: 'multiple-roots', sev: 'behavior', re: /\bReactDOM\.(?:render|hydrate)\s*\(|\bimport\s*\{[^}]*\b(?:render|hydrate)\b[^}]*\}\s*from\s*['"]react-dom['"]/,
    msg: 'Each root now has its own event listeners. More than one root (widgets, modals rendered with ReactDOM.render) changes propagation between them. Portals are fine.' },
  { id: 'on-scroll', sev: 'behavior', re: /\bonScroll(?:Capture)?\s*=/,
    msg: 'onScroll no longer bubbles: a parent onScroll does not fire when a child scrolls.' },
  { id: 'focus-blur-handlers', sev: 'behavior', re: /\bon(?:Focus|Blur)(?:Capture)?\s*=/,
    msg: 'onFocus/onBlur now use focusin/focusout. Same semantics in browsers; tests need jsdom >= 16.3.' },
  { id: 'focus-blur-tests', sev: 'behavior', re: /(?:fireEvent|userEvent)\.(?:focus|blur)\s*\(|\.simulate\(\s*['"](?:focus|blur)['"]|\.(?:focus|blur)\(\s*\)/, testOnly: true,
    msg: 'Focus/blur in tests: with jsdom < 16.3 (jest < 26) React 17 handlers do not fire. Check the jsdom version.' },
  { id: 'capture-handlers', sev: 'behavior', re: /\bon(?!Focus|Blur|Scroll)[A-Z][a-zA-Z]+Capture\s*=/,
    msg: 'Capture handlers now use the real browser capture phase.' },
  { id: 'warning-text-match', sev: 'behavior', re: /Failed prop type|Invalid prop\b|['"`]Warning: /,
    msg: 'React 17 logs warnings as format strings (console.error("Warning: Failed %s type: %s%s", …)). Code or test setup that matches the text of the first argument misses them: format all arguments (util.format) or also match "Failed %s type".' },
  { id: 'console-error-assert', sev: 'info', re: /console\.error\s*=|spyOn\(\s*(?:global\.|window\.)?console\s*,\s*['"]error['"]/, testOnly: true,
    msg: 'Tests that intercept console.error: React 17 changes warning formats and adds native component stacks; assertions on the text may need updating.' },
  { id: 'performance-now-mock', sev: 'behavior', re: /performance\.now\s*=|spyOn\(\s*(?:window\.|global\.)?performance\s*,\s*['"]now['"]/,
    msg: 'React 17 calls performance.now internally; mocks that return a fixed sequence break.' },
  // deprecated (work on 17 with warnings)
  { id: 'unsafe-lifecycles', sev: 'deprecated', re: /\bcomponentWill(?:Mount|ReceiveProps|Update)\s*\(|\bcomponentWill(?:Mount|ReceiveProps|Update)\s*=/,
    msg: 'Still works on 17 with a warning. Optional: rename with `npx react-codemod rename-unsafe-lifecycles` or refactor. Not required for 17.' },
  { id: 'string-refs', sev: 'deprecated', re: /\bref\s*=\s*["'][^"']+["']|\bthis\.refs\b/,
    msg: 'String refs: legacy, warn in StrictMode. Not required for 17.' },
  { id: 'find-dom-node', sev: 'deprecated', re: /\bfindDOMNode\b/,
    msg: 'findDOMNode: deprecated in StrictMode. Not required for 17.' },
  { id: 'legacy-context', sev: 'deprecated', re: /\b(?:childContextTypes|getChildContext)\b|static\s+contextTypes\b|\.contextTypes\s*=/,
    msg: 'Legacy context API: works on 17 with a warning. Not required for 17.' },
  { id: 'create-class', sev: 'deprecated', re: /\bReact\.createClass\b|create-react-class|\bcreateReactClass\b/,
    msg: 'createClass via create-react-class still works; React.createClass does not exist since 16.' },
  { id: 'render-subtree', sev: 'deprecated', re: /unstable_renderSubtreeIntoContainer|unstable_createPortal/,
    msg: 'Unstable APIs: check they still exist in react-dom 17; prefer createPortal.' },
  // info
  { id: 'effect-cleanup-ref', sev: 'behavior', special: 'effectCleanup',
    msg: 'useEffect cleanup now runs asynchronously (after the screen updates): ref.current may already be null or point elsewhere. Copy ref.current into a variable inside the effect and use that in the cleanup.' },
  { id: 'event-persist', sev: 'info', re: /\.persist\s*\(\s*\)/,
    msg: 'No event pooling in 17: e.persist() is a no-op. Safe to keep.' },
  { id: 'forward-ref-memo', sev: 'info', re: /\b(?:React\.)?(?:forwardRef|memo)\s*\(/,
    msg: 'A forwardRef/memo component that returns undefined now throws (return null instead). Tests and render smoke catch it.' },
  { id: 'react-test-utils', sev: 'info', re: /['"]react-dom\/test-utils['"]/,
    msg: 'react-dom/test-utils still exists in 17 (act, Simulate). Only SimulateNative was removed.' },
  { id: 'enzyme-usage', sev: 'info', re: /from\s+['"]enzyme['"]|require\(\s*['"]enzyme['"]\s*\)/, testOnly: true,
    msg: 'Enzyme test file: needs the React 17 adapter.' },
  { id: 'shallow-renderer', sev: 'info', re: /react-test-renderer\/shallow/,
    msg: 'Still available in 17 (re-exports react-shallow-renderer).' },
  { id: 'hot-loader', sev: 'info', re: /react-hot-loader/,
    msg: 'react-hot-loader needs 4.13.0+ for React 17.' },
  { id: 'classic-jsx-import', sev: 'info', re: /^\s*import\s+(?:\*\s+as\s+)?React\b|^\s*(?:const|var|let)\s+React\s*=\s*require\(\s*['"]react['"]\s*\)/m, perFile: true,
    msg: 'Files importing React for JSX. Only relevant for the optional new JSX transform (`npx react-codemod update-react-imports`).' }
];

const files = walk(ROOT);
const findings = [];
const fileCount = { total: files.length, test: 0 };
files.forEach(function (abs) {
  const rel = path.relative(ROOT, abs);
  const isTest = TEST_RE.test(rel);
  if (isTest) fileCount.test++;
  let text;
  try { text = fs.readFileSync(abs, 'utf8'); } catch (e) { return; }
  const lines = text.split(/\r?\n/);
  RULES.forEach(function (rule) {
    if (rule.testOnly && !isTest) return;
    if (rule.special === 'effectCleanup') return effectCleanup(rule, rel, lines, isTest);
    if (rule.perFile) { if (rule.re.test(text)) findings.push(f(rule, rel, firstLine(lines, rule.re), '', isTest)); return; }
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) continue;
      if (rule.re.test(line)) findings.push(f(rule, rel, i + 1, line.trim().slice(0, 160), isTest));
    }
  });
});

function effectCleanup(rule, rel, lines, isTest) {
  for (let i = 0; i < lines.length; i++) {
    if (!/return\s*(?:\(\s*\)\s*=>|function\s*\w*\s*\(\s*\))/.test(lines[i])) continue;
    // Find the closest hook above: only useEffect (not useLayoutEffect) changed timing.
    let hook = null;
    for (let j = i; j >= Math.max(0, i - 40); j--) {
      const m = lines[j].match(/\buse(Layout)?Effect\s*\(/);
      if (m) { hook = m[1] ? 'layout' : 'effect'; break; }
    }
    if (hook !== 'effect') continue;
    for (let k = i; k < Math.min(lines.length, i + 10); k++) {
      if (/\.current\b/.test(lines[k])) { findings.push(f(rule, rel, k + 1, lines[k].trim().slice(0, 160), isTest)); break; }
    }
  }
}

const bySev = { breaking: [], behavior: [], deprecated: [], info: [] };
RULES.forEach(function (rule) {
  const hits = findings.filter(function (x) { return x.rule === rule.id; });
  if (hits.length) bySev[rule.sev].push({ rule: rule, hits: hits });
});
const counts = {};
Object.keys(bySev).forEach(function (s) { counts[s] = bySev[s].reduce(function (n, g) { return n + g.hits.length; }, 0); });
const rootRenders = findings.filter(function (x) { return x.rule === 'multiple-roots' && !x.test; }).length;

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'code-scan.json'), JSON.stringify({ generatedAt: new Date().toISOString(), project: ROOT, files: fileCount, counts: counts, findings: findings }, null, 2));
fs.writeFileSync(path.join(OUT, 'code-scan.md'), md());
console.log('files scanned: ' + fileCount.total + ' (tests ' + fileCount.test + ') | breaking ' + counts.breaking + ' | behavior ' + counts.behavior +
  ' | deprecated ' + counts.deprecated + ' | info ' + counts.info + ' | ReactDOM.render/hydrate calls outside tests: ' + rootRenders);
Object.keys(bySev).forEach(function (s) {
  bySev[s].forEach(function (g) { console.log('  ' + s + ' ' + g.rule.id + ': ' + g.hits.length); });
});
console.log('written: ' + path.join(OUT, 'code-scan.md'));

function md() {
  const L = ['# React 17 code scan', '', 'Generated ' + new Date().toISOString() + ' from `' + ROOT + '`. Files: ' + fileCount.total + ' (tests ' + fileCount.test + ').', ''];
  L.push('| Severity | Findings |', '|---|---|');
  Object.keys(counts).forEach(function (s) { L.push('| ' + s + ' | ' + counts[s] + ' |'); });
  L.push('', 'Root renders outside tests (ReactDOM.render/hydrate): ' + rootRenders + (rootRenders > 1 ? ' — more than one root: check event propagation between them.' : ''), '');
  Object.keys(bySev).forEach(function (s) {
    if (!bySev[s].length) return;
    L.push('## ' + s, '');
    bySev[s].forEach(function (g) {
      const prod = g.hits.filter(function (h) { return !h.test; }).length;
      L.push('### ' + g.rule.id + ' — ' + g.hits.length + ' (' + prod + ' in app code, ' + (g.hits.length - prod) + ' in tests)', '', g.rule.msg, '');
      g.hits.slice(0, MAX).forEach(function (h) { L.push('- `' + h.file + ':' + h.line + '`' + (h.text ? ' — `' + h.text.replace(/`/g, "'") + '`' : '')); });
      if (g.hits.length > MAX) L.push('- … ' + (g.hits.length - MAX) + ' more in code-scan.json');
      L.push('');
    });
  });
  return L.join('\n') + '\n';
}
function f(rule, file, line, text, isTest) { return { rule: rule.id, sev: rule.sev, file: file, line: line, text: text, test: isTest }; }
function firstLine(lines, re) { for (let i = 0; i < lines.length; i++) if (re.test(lines[i])) return i + 1; return 1; }
function walk(dir) {
  const out = [];
  (function rec(d, depth) {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    entries.forEach(function (e) {
      const abs = path.join(d, e.name);
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && depth < 25) rec(abs, depth + 1); return; }
      if (!e.isFile() || !EXT.has(path.extname(e.name).toLowerCase()) || /\.min\.js$/.test(e.name)) return;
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

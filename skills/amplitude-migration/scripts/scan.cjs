#!/usr/bin/env node
'use strict';
/*
 * scan.cjs — inventory of Heap / Optimizely usage (and what surrounds it) in a repository.
 * No dependencies. Read-only on the project; writes <out>/inventory.md and <out>/inventory.json.
 *
 *   node scan.cjs --project <dir> --out <dir>
 *        [--wrappers trackEvent,logClick]  extra functions known to forward to Heap/Optimizely
 *        [--sensitive matricula,apolice]   extra field names to treat as personal data
 *        [--max-files 20000]
 *
 * It is a text scan, not a type checker. Dynamic names, re-exports and values built elsewhere are
 * reported as "dynamic" for a person or an agent to read. Environment values are never printed.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

// ---------------------------------------------------------------- args
const opt = { project: null, out: null, wrappers: [], sensitive: [], maxFiles: 20000 };
{
  const list = (s) => (s || '').split(',').map((x) => x.trim()).filter(Boolean);
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--project') opt.project = a[++i];
    else if (a[i] === '--out') opt.out = a[++i];
    else if (a[i] === '--wrappers') opt.wrappers = list(a[++i]);
    else if (a[i] === '--sensitive') opt.sensitive = list(a[++i]);
    else if (a[i] === '--max-files') opt.maxFiles = Number(a[++i]) || 20000;
    else usage(a[i]);
  }
  if (!opt.project || !opt.out) usage();
}
function usage(bad) {
  if (bad) console.error(`unknown option ${bad}`);
  console.error('usage: node scan.cjs --project <dir> --out <dir> [--wrappers a,b] [--sensitive a,b] [--max-files n]');
  process.exit(1);
}
const ROOT = path.resolve(opt.project);

// ---------------------------------------------------------------- constants
const CODE = /\.(jsx?|tsx?|mjs|cjs|mts|cts|vue|svelte|astro|html?|ejs|hbs|pug|njk|liquid|php|erb|cshtml|razor|jsp|py|rb|java|kt|kts|swift|go|cs|dart|scala)$/i;
const CONFIG = /(^|\/)(nginx[^/]*\.conf|vercel\.json|netlify\.toml|_headers|firebase\.json|staticwebapp\.config\.json|[^/]*\.(ya?ml|tf|conf|toml))$/i;
const SKIP = /(^|\/)(node_modules|dist|build|out|coverage|vendor|\.next|\.nuxt|\.git|\.yarn|storybook-static)\/|\.min\.js$|\.map$|\.d\.ts$/;
const TEST = /(^|\/)(__tests__|__mocks__|tests?|e2e|cypress|playwright)\/|\.(test|spec|cy|stories)\.[a-z]+$/i;

const VENDOR_PACKAGES = {
  heap: /^(@heap\/|heap-api$|react-heap|heap-analytics|@types\/heap|@contentsquare\/)/,
  optimizely: /optimizely/,
  amplitude: /^(@amplitude\/|amplitude-js$|react-amplitude)/,
  other: /^(@segment\/|analytics-node$|react-ga|react-gtm|@next\/third-parties|mixpanel|posthog|@fullstory\/|@hotjar\/|@datadog\/browser-rum|@sentry\/|logrocket|rudder|@rudderstack\/|@mparticle\/|launchdarkly|@splitsoftware\/|@growthbook\/|vue-gtag)/,
};
const HEAP_API = ['track', 'identify', 'resetIdentity', 'addUserProperties', 'addEventProperties', 'removeEventProperty',
  'clearEventProperties', 'trackPageview', 'addPageviewProperties', 'removePageviewProperty', 'clearPageviewProperties',
  'addAccountProperties', 'getIdentity', 'getUserId', 'getSessionId', 'getPageviewMetadata', 'onReady', 'load',
  'addTransformer', 'addTransformerFn', 'addAdapter', 'startTracking', 'stopTracking', 'setLogLevel'];
const OPT_API = ['activate', 'track', 'decide', 'decideAll', 'decideForKeys', 'trackEvent', 'getVariation', 'getForcedVariation',
  'setForcedVariation', 'isFeatureEnabled', 'getEnabledFeatures', 'getFeatureVariable\\w*', 'getAllFeatureVariables',
  'createUserContext', 'createInstance', 'setAttribute', 'setUser', 'getOptimizelyConfig', 'onReady',
  'addNotificationListener', 'setForcedDecision'];
// calls whose arguments leave the browser/server: these feed the "what is captured" tables
const SENDS = /^(track|trackEvent|identify|addUserProperties|addEventProperties|trackPageview|addPageviewProperties|addAccountProperties|activate|createUserContext|setAttribute|setUser|push|http|wrapper)$/;

// class -> words. Names are normalized (lower case, no accents or separators) before matching.
const SENSITIVE = {
  secret: 'password passwd senha token accesstoken refreshtoken secret apikey otp pin cvv cvc securitycode jwt',
  financial: 'creditcard cardnumber numerocartao cartao iban account accountnumber contabancaria agencia chavepix pix salary salario renda income',
  government_id: 'cpf cnpj cpfcnpj cpfoucnpj rg cnh pis ssn passport passaporte taxid document documento documentnumber numerodocumento titulodeeleitor',
  contact: 'email mail phone phonenumber mobile telefone celular whatsapp address endereco street rua cep zipcode postalcode',
  identity: 'name fullname firstname lastname surname nome nomecompleto sobrenome razaosocial username birthdate birthday dob datanascimento nascimento mothername nomemae',
  special_category: 'health saude disease doenca religion religiao race raca ethnicity etnia gender genero sexualorientation biometric biometria politicalparty union sindicato',
  location: 'latitude longitude lat lng geolocation ip ipaddress',
};
const WORDS = new Map();
for (const [cls, w] of Object.entries(SENSITIVE)) for (const x of w.split(' ')) WORDS.set(x, cls);
for (const w of opt.sensitive) WORDS.set(norm(w), 'project_defined');

function norm(s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
function classify(name) {
  const whole = norm(name);
  if (WORDS.has(whole)) return WORDS.get(whole);
  const parts = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9\u00c0-\u024f]+/).filter(Boolean).map(norm);
  // "name" alone inside a compound (eventName, buttonName) says nothing, so it needs a personal prefix
  const weak = new Set(['name', 'nome', 'account', 'document', 'address', 'ip', 'pin', 'token', 'lat', 'lng', 'union', 'mail']);
  for (let i = 0; i < parts.length; i++) {
    const two = parts[i] + (parts[i + 1] || '');
    if (parts[i + 1] && WORDS.has(two)) return WORDS.get(two);
    if (WORDS.has(parts[i]) && !weak.has(parts[i])) return WORDS.get(parts[i]);
  }
  if (parts.length > 1 && /^(name|nome)$/.test(parts[parts.length - 1]) && parts.some((p) => /^(user|customer|client|cliente|usuario|person|pessoa|holder|titular)$/.test(p))) return 'identity';
  if (parts.length > 1 && parts[parts.length - 1] === 'token') return 'secret';
  return null;
}

// ---------------------------------------------------------------- files
function listFiles() {
  try {
    return execFileSync('git', ['-C', ROOT, 'ls-files', '-co', '--exclude-standard', '-z'], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString().split('\0').filter(Boolean);
  } catch {
    const out = [];
    (function walk(d) {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const rel = path.relative(ROOT, path.join(d, e.name));
        if (SKIP.test(rel + (e.isDirectory() ? '/' : ''))) continue;
        if (e.isDirectory()) walk(path.join(d, e.name)); else if (e.isFile()) out.push(rel);
      }
    })(ROOT);
    return out;
  }
}
const all = listFiles().map((f) => f.split(path.sep).join('/')).filter((f) => !SKIP.test(f));
const scanned = all.filter((f) => CODE.test(f) || CONFIG.test(f));
const skipped = { overLimit: Math.max(0, scanned.length - opt.maxFiles), large: [] };
const files = [];
for (const f of scanned.slice(0, opt.maxFiles)) {
  let st; try { st = fs.lstatSync(path.join(ROOT, f)); } catch { continue; }
  if (!st.isFile()) continue;
  if (st.size > 1.5e6) { skipped.large.push(f); continue; }
  const raw = fs.readFileSync(path.join(ROOT, f), 'utf8');
  files.push({ f, raw, src: CODE.test(f) ? blankComments(raw, f) : raw, test: TEST.test(f) });
}

// Replaces comments by spaces (same length, so offsets and lines stay right). Quotes end at the
// line break: an apostrophe in JSX or HTML text cannot swallow the rest of the file.
function blankComments(s, f) {
  const hash = /\.(py|rb)$/.test(f);
  const out = s.split('');
  const blank = (a, b) => { for (let k = a; k < b; k++) if (out[k] !== '\n') out[k] = ' '; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'") { for (i++; i < s.length && s[i] !== c && s[i] !== '\n'; i++) if (s[i] === '\\') i++; }
    else if (c === '`') { for (i++; i < s.length && s[i] !== '`'; i++) if (s[i] === '\\') i++; }
    else if (c === '/' && s[i + 1] === '*' && !hash) { const e = s.indexOf('*/', i + 2); const end = e < 0 ? s.length : e + 2; blank(i, end); i = end - 1; }
    else if (c === '/' && s[i + 1] === '/' && s[i - 1] !== ':' && !hash) { const e = s.indexOf('\n', i); const end = e < 0 ? s.length : e; blank(i, end); i = end - 1; }
    else if (c === '#' && hash) { const e = s.indexOf('\n', i); const end = e < 0 ? s.length : e; blank(i, end); i = end - 1; }
    else if (s.startsWith('<!--', i)) { const e = s.indexOf('-->', i + 4); const end = e < 0 ? s.length : e + 3; blank(i, end); i = end - 1; }
  }
  return out.join('');
}
const lineOf = (s, i) => { let n = 1; for (let k = s.indexOf('\n'); k >= 0 && k < i; k = s.indexOf('\n', k + 1)) n++; return n; };
const at = (file, i) => `${file.f}:${lineOf(file.src, i)}`;

// ---------------------------------------------------------------- argument reading
function skipString(s, i) {
  const q = s[i];
  for (i++; i < s.length; i++) {
    if (s[i] === '\\') { i++; continue; }
    if (q === '`' && s[i] === '$' && s[i + 1] === '{') { i = closeOf(s, i + 1); if (i < 0) return s.length; continue; }
    if (s[i] === q) return i;
  }
  return s.length;
}
function closeOf(s, open) { // index of the bracket matching s[open], or -1
  let d = 0;
  for (let i = open; i < s.length && i < open + 20000; i++) {
    const c = s[i];
    if (c === '"' || c === "'" || c === '`') i = skipString(s, i);
    else if ('([{'.includes(c)) d++;
    else if (')]}'.includes(c) && --d === 0) return i;
  }
  return -1;
}
function split(s) { // top-level commas
  const out = []; let d = 0, from = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'" || c === '`') i = skipString(s, i);
    else if ('([{'.includes(c)) d++;
    else if (')]}'.includes(c)) d--;
    else if (c === ',' && d === 0) { out.push(s.slice(from, i)); from = i + 1; }
  }
  out.push(s.slice(from));
  return out.map((x) => x.trim()).filter(Boolean);
}
function args(src, open) { const e = closeOf(src, open); return e < 0 ? [] : split(src.slice(open + 1, e)); }
function objectEntries(expr) { // {a, b: x, ...rest} -> [{key, value, spread}]
  if (!expr || expr[0] !== '{') return null;
  const e = closeOf(expr, 0);
  if (e < 0) return null;
  return split(expr.slice(1, e)).map((p) => {
    if (p.startsWith('...')) return { key: p, value: p, spread: true };
    const m = p.match(/^(?:(['"])(.*?)\1|([\w$]+)|(\[.*?\]))\s*(?::\s*([\s\S]*)|\([\s\S]*)?$/);
    if (!m) return { key: short(p), value: p, dynamic: true };
    const key = m[2] ?? m[3] ?? m[4];
    return { key, value: (m[5] ?? key).trim(), dynamic: !!m[4] };
  });
}
const short = (s, n = 70) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

// string constants (EVENTS.SIGN_UP, SIGN_UP) with a single value in the whole project
const constants = new Map();
for (const { src, test } of files) {
  if (test) continue;
  for (const m of src.matchAll(/(?:\bconst\s+|[{,\n]\s*|static\s+(?:readonly\s+)?)([A-Za-z_$][\w$]*)\s*[:=]\s*(['"`])([^'"`\n$]{1,120})\2/g)) {
    if (!constants.has(m[1])) constants.set(m[1], new Set());
    constants.get(m[1]).add(m[3]);
  }
}
function eventName(expr) {
  if (!expr) return { name: null, dynamic: true, expr: '' };
  const lit = expr.match(/^(['"`])([^$]*?)\1$/);
  if (lit) return { name: lit[2], dynamic: false };
  const last = (expr.match(/^[\w$.]+$/) ? expr.split('.').pop() : '');
  // a plain lower-case identifier is most likely a parameter, not a constant
  if (last && (expr.includes('.') || /^[A-Z]/.test(last))) {
    const v = constants.get(last);
    if (v && v.size === 1) return { name: [...v][0], dynamic: false, via: expr };
  }
  return { name: null, dynamic: true, expr: short(expr) };
}
function payload(exprs) {
  const keys = []; let open = [];
  for (const x of exprs) {
    if (!x || /^(['"`]).*\1$|^(null|undefined|true|false|\d+)$/.test(x)) continue;
    const o = objectEntries(x);
    if (!o) { if (!/^(async\s*)?(\(|function\b|\w+\s*=>)/.test(x)) open.push(short(x)); continue; }
    for (const e of o) {
      if (e.spread || e.dynamic) { open.push(short(e.key)); continue; }
      const nested = objectEntries(e.value);
      if (nested && nested.length) for (const n of nested) (n.spread || n.dynamic) ? open.push(short(`${e.key}.${n.key}`)) : keys.push({ key: `${e.key}.${n.key}`, value: short(n.value) });
      else keys.push({ key: e.key, value: short(e.value) });
    }
  }
  return { keys, open };
}
function sensitiveIn(pl, extra = []) {
  const hits = new Map();
  const test = (label, text) => {
    for (const id of text.match(/[A-Za-z_$\u00c0-\u024f][\w$\u00c0-\u024f-]*/g) || []) { const c = classify(id); if (c && !hits.has(label)) hits.set(label, c); }
  };
  for (const k of pl.keys) {
    const c = classify(k.key.split('.').pop());
    if (c) hits.set(k.key, c);
    else if (!/^(['"`]).*\1$/.test(k.value)) test(k.key, k.value.replace(/(['"])(?:(?!\1).)*\1/g, ''));
  }
  for (const x of [...pl.open, ...extra]) if (x && !/^(['"]).*\1$/.test(x)) test(x, x);
  return [...hits].map(([field, cls]) => ({ field, class: cls }));
}

// ---------------------------------------------------------------- vendor calls
const calls = [];
function addCall(file, i, vendor, api, a, extra = {}) {
  const byName = /^(track|trackEvent|activate|decide|getVariation|isFeatureEnabled|getFeatureVariable\w*|setForcedVariation|wrapper)$/.test(api);
  const ev = byName ? eventName(a[0]) : null;
  const pl = payload(byName ? a.slice(1) : a);
  const sends = SENDS.test(api) || extra.sends;
  calls.push({
    vendor, api, at: at(file, i), file: file.f, index: i, test: file.test, sends: !!sends,
    event: ev && ev.name, eventExpr: ev && (ev.via || ev.expr) || undefined, dynamicEvent: !!(ev && ev.dynamic),
    keys: pl.keys, open: pl.open, sensitive: sends ? sensitiveIn(pl, api === 'identify' || (ev && ev.dynamic) ? [a[0] || ''] : []) : [], ...extra,
  });
}
const heapRe = new RegExp(`\\bheap(?:\\?\\.|!?\\.)(${HEAP_API.join('|')})\\s*(?:\\?\\.)?\\(`, 'g');
const optRe = new RegExp(`(\\b[\\w$]+)?(?:\\)|\\])?(?:\\?\\.|!?\\.)(${OPT_API.join('|')})\\s*(?:\\?\\.)?\\(`, 'g');
const optHookRe = /\b(useDecision|useDecideAll|useDecideForKeys|useDecideAsync|useExperiment|useFeature|useTrackEvent|useOptimizelyUserContext|useOptimizelyClient|withOptimizely|createInstance|createBatchEventProcessor|createPollingProjectConfigManager)\s*\(/g;
const optJsxRe = /<(OptimizelyProvider|OptimizelyExperiment|OptimizelyFeature|OptimizelyDecision|OptimizelyVariation)\b([^>]*)/g;
const heapHttpRe = /heapanalytics\.com\/api\/(?:\w+\/)*(track|identify|add_user_properties|add_account_properties|user_deletion|auth_token)\b/g;

for (const file of files) {
  const { src } = file;
  for (const m of src.matchAll(heapRe)) addCall(file, m.index, 'heap', m[1], args(src, m.index + m[0].length - 1));
  for (const m of src.matchAll(heapHttpRe)) {
    calls.push({ vendor: 'heap', api: 'http', at: at(file, m.index), file: file.f, index: m.index, test: file.test, sends: true, event: null, eventExpr: `server API: ${m[1]}`, dynamicEvent: true, keys: [], open: ['read the request body'], sensitive: [] });
  }
  if (!/optimizely/i.test(src)) continue;
  // window.optimizely.push({type: 'event', eventName, tags})
  for (const m of src.matchAll(/optimizely(?:['"]\])?(?:\s*\|\|\s*\[\]\s*\))?\s*(?:\?\.|\.)push\s*\(/g)) {
    const a = args(src, m.index + m[0].length - 1);
    const o = objectEntries(a[0] || '') || [];
    const get = (k) => (o.find((e) => e.key === k) || {}).value;
    const type = eventName(get('type')).name || 'dynamic';
    const ev = type === 'event' ? eventName(get('eventName')) : type === 'page' ? eventName(get('pageName')) : null;
    const pl = payload([get('tags'), get('attributes')].filter(Boolean));
    if (!o.length) pl.open.push(short(a[0] || ''));
    calls.push({ vendor: 'optimizely', api: 'push', type, at: at(file, m.index), file: file.f, index: m.index, test: file.test, sends: !/^(addListener|removeListener|activate|optOut|bucketVisitor|holdEvents|sendEvents|disable|log)$/.test(type), event: ev && ev.name, eventExpr: ev && (ev.via || ev.expr) || undefined, dynamicEvent: !!(ev && ev.dynamic), keys: pl.keys, open: pl.open, sensitive: sensitiveIn(pl) });
  }
  for (const m of src.matchAll(/optimizely(?:['"]\])?\s*(?:\?\.|\.)get\s*\(\s*['"](\w+)['"]/g)) addCall(file, m.index, 'optimizely', `get:${m[1]}`, []);
  for (const m of src.matchAll(optRe)) {
    if (m[1] === 'heap' || (/^(track|activate|onReady|setUser|setAttribute)$/.test(m[2]) && !/optim|client|user|context|ctx/i.test(m[1] || ''))) continue;
    addCall(file, m.index, 'optimizely', m[2], args(src, m.index + m[0].length - 1));
  }
  for (const m of src.matchAll(optHookRe)) {
    const before = src.slice(Math.max(0, m.index - 12), m.index);
    if (/function\s+$|\.$/.test(before)) continue;
    const a = args(src, m.index + m[0].length - 1);
    const flag = /^use(Decision|Experiment|Feature)$/.test(m[1]) ? eventName(a[0]) : null;
    calls.push({ vendor: 'optimizely', api: m[1], at: at(file, m.index), file: file.f, index: m.index, test: file.test, sends: false, event: flag && flag.name, eventExpr: flag && (flag.via || flag.expr) || undefined, dynamicEvent: !!(flag && flag.dynamic), keys: [], open: [], sensitive: [] });
  }
  for (const m of src.matchAll(optJsxRe)) {
    const k = m[2].match(/\b(?:experiment|feature|flagKey|variation)=\{?\s*(?:(['"])(.*?)\1|([\w.$]+))/);
    const ev = k ? (k[2] ? { name: k[2] } : eventName(k[3])) : null;
    const user = m[2].match(/\buser=\{(\{[\s\S]*)/);
    const pl = user ? payload([user[1].endsWith('}}') ? user[1].slice(0, -1) : user[1] + '}']) : { keys: [], open: [] };
    calls.push({ vendor: 'optimizely', api: `<${m[1]}>`, at: at(file, m.index), file: file.f, index: m.index, test: file.test, sends: m[1] === 'OptimizelyProvider', event: ev && ev.name, eventExpr: ev && (ev.via || ev.expr) || undefined, dynamicEvent: !!(ev && !ev.name), keys: pl.keys, open: pl.open, sensitive: sensitiveIn(pl) });
  }
}

// ---------------------------------------------------------------- wrappers
// A send with a dynamic name or an open payload usually sits in a wrapper: name the function around
// it, then look for calls to that function in the files that import it. Repeats for wrappers of wrappers.
const KEYWORD = /^(if|for|while|switch|catch|return|function|constructor|then|useEffect|useCallback|useMemo|describe|it|test)$/;
function enclosing(src, index) {
  const re = /(?:function\s*\*?\s*([\w$]+)\s*(?:<[^>()]*>)?\s*\(|(?:const|let|var)\s+([\w$]+)\s*(?::[^=\n]+)?=\s*(?:useCallback\s*\(\s*)?(?:async\s*)?(?:function\b[^(]*)?(?:<[^>()]*>)?(?:\([^()]*(?:\([^()]*\)[^()]*)*\)|[\w$]+)\s*(?::\s*[^={]+)?(?:=>|\{)|(?:^|[\n,{;])\s*(?:(?:public|private|protected|static|async|override)\s+)*([\w$]+)\s*(?:<[^>()]*>)?\s*(?::\s*(?:async\s*)?(?:function\s*)?)?\([^()]*(?:\([^()]*\)[^()]*)*\)\s*(?::\s*[^={;\n]+)?(?:=>\s*)?\{)/g;
  let best = null;
  for (const m of src.slice(0, index).matchAll(re)) {
    const name = m[1] || m[2] || m[3];
    if (KEYWORD.test(name)) continue;
    const from = m.index + m[0].length;
    const brace = m[0].endsWith('{') ? from - 1 : src.slice(from).match(/^\s*(?:=>\s*)?\{/) ? src.indexOf('{', from) : m[1] ? src.indexOf('{', closeOf(src, from - 1)) : -1;
    const end = brace < 0 ? src.indexOf(';', from) : closeOf(src, brace);
    if (end < 0 || end > index) best = name;
  }
  return best;
}
const wrappers = new Map(); // "file#name" -> info
for (const w of opt.wrappers) wrappers.set(`*#${w}`, { name: w, file: '*', forwards: 'given with --wrappers', calls: 0, done: false });
// forwarding = the event name or the whole payload arrives in a variable; `Signup ${step}` is just a dynamic event
function forwards(c) {
  const bare = (x) => /^[\w$.?!]+$/.test(x || '');
  if (c.api === 'http') return false;
  return c.dynamicEvent ? bare(c.eventExpr) : !c.event && c.open.some((x) => bare(x.replace(/^\.\.\./, '')));
}
function register(list) {
  for (const c of list) {
    if (c.test || !c.sends || !forwards(c)) continue;
    const file = files.find((x) => x.f === c.file);
    const name = enclosing(file.src, c.index);
    const known = wrappers.get(`${c.file}#${name}`);
    const to = c.api === 'wrapper' ? c.wrapper : `${c.vendor}.${c.api}`;
    if (known) { if (!known.forwards.split(' + ').includes(to)) known.forwards += ` + ${to}`; }
    else if (name && !wrappers.has(`*#${name}`)) wrappers.set(`${c.file}#${name}`, { name, file: c.file, forwards: to, calls: 0, done: false });
  }
}
const importsFrom = (src, target) => {
  const stem = target.replace(/\.[a-z]+$/i, '');
  const base = path.posix.basename(stem) === 'index' ? path.posix.basename(path.posix.dirname(stem)) : path.posix.basename(stem);
  const dir = path.posix.basename(path.posix.dirname(stem));
  for (const m of src.matchAll(/(?:from|require\s*\(|import\s*\(?)\s*['"]([^'"]+)['"]/g)) {
    const last = m[1].replace(/\.[jt]sx?$/, '').split('/').pop();
    if (last === base || last === dir) return true; // the folder covers index barrels
  }
  return false;
};
register(calls);
const possible = [];
for (let round = 0; round < 4; round++) {
  const todo = [...wrappers.values()].filter((w) => !w.done);
  if (!todo.length) break;
  const found = [];
  for (const w of todo) {
    w.done = true;
    const re = new RegExp(`(?<![\\w$])${w.name.replace(/\$/g, '\\$')}\\s*(?:\\?\\.)?\\(`, 'g');
    for (const file of files) {
      const known = w.file === '*' || file.f === w.file || importsFrom(file.src, w.file);
      for (const m of file.src.matchAll(re)) {
        const before = file.src.slice(Math.max(0, m.index - 24), m.index);
        const open = m.index + m[0].length - 1;
        const close = closeOf(file.src, open);
        if (/(function|heap\??\.|async)\s*$/.test(before) || /^\s*(?::[^;={]+)?\{/.test(file.src.slice(close + 1, close + 60))) continue; // definition
        if (calls.some((c) => c.file === file.f && Math.abs(c.index - m.index) < 30 && c.api !== 'wrapper')) continue;
        if (!known) { if (!file.test) possible.push({ name: w.name, at: at(file, m.index) }); continue; }
        const n = calls.length;
        addCall(file, m.index, 'wrapper', 'wrapper', args(file.src, open), { wrapper: w.name, forwards: w.forwards });
        found.push(calls[n]); w.calls++;
      }
    }
  }
  register(found);
}

// ---------------------------------------------------------------- everything around the calls
const pkgs = [], loads = [], attrs = {}, consent = {}, csp = [], envs = new Map(), routes = [], fields = [], urls = [], frameworks = [], globals = {};
for (const f of all.filter((x) => /(^|\/)package\.json$/.test(x))) {
  let j; try { j = JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')); } catch { continue; }
  const deps = { ...j.peerDependencies, ...j.devDependencies, ...j.dependencies };
  for (const [name, version] of Object.entries(deps)) for (const [v, re] of Object.entries(VENDOR_PACKAGES)) if (re.test(name)) { pkgs.push({ vendor: v, name, version, file: f }); break; }
  for (const n of ['react', 'next', 'vue', 'nuxt', '@angular/core', 'zone.js', 'svelte', 'react-native', 'expo', 'react-scripts', 'webpack', 'vite', 'typescript', 'gatsby', '@remix-run/react', 'astro', 'jest', 'vitest']) if (deps[n]) frameworks.push({ name: n, version: deps[n], file: f });
}
const LOADS = [
  ['heap', /heap\.load\s*\(|cdn(?:\.us|\.eu)?\.heap(?:analytics|-api)\.com|heap_config\.js/g],
  ['optimizely', /cdn\.optimizely\.com|optimizely-edge|OptimizelyProvider|datafile/g],
  ['tag manager', /googletagmanager\.com\/gtm|GTM-[A-Z0-9]{5,}|assets\.adobedtm\.com|tags\.tiqcdn\.com/g],
  ['segment', /cdn\.segment\.com|analytics\.load\s*\(/g],
  ['amplitude', /cdn(?:\.eu)?\.amplitude\.com|amplitude\.init(?:All)?\s*\(/g],
];
const ATTRS = /\b(data-heap-redact-text|data-heap-redact-attributes|heap-ignore|heap-no-capture|data-amp-mask(?:-attributes)?|data-amp-track-[\w-]+|data-optly-[\w-]+)\b/g;
const CONSENT = /\b(OneTrust|Optanon\w*|Cookiebot|cookieyes|usercentrics|TrustArc|truste|didomi|klaro|adopt(?:-injector)?|__tcfapi|cookie[-_ ]?consent|consentimento|lgpd|gdpr)\b/gi;
for (const file of files) {
  const { src, f, test } = file;
  if (!test) for (const [v, re] of LOADS) { const seen = new Set(); for (const m of src.matchAll(re)) { if (seen.has(m[0])) continue; seen.add(m[0]); loads.push({ vendor: v, what: m[0].replace(/GTM-\w+/, 'GTM container'), at: at(file, m.index) }); } }
  for (const m of src.matchAll(ATTRS)) (attrs[m[1]] = attrs[m[1]] || []).push(at(file, m.index));
  if (!test) for (const m of src.matchAll(CONSENT)) (consent[m[1].toLowerCase()] = consent[m[1].toLowerCase()] || []).push(at(file, m.index));
  for (const m of src.matchAll(/Content-Security-Policy|script-src|connect-src/gi)) { const l = at(file, m.index); if (csp[csp.length - 1] !== l) csp.push(l); }
  for (const m of src.matchAll(/\b((?:[A-Z][A-Z0-9]*_)*(?:HEAP|OPTIMIZELY|AMPLITUDE)(?:_[A-Z0-9]+)*)\b/g)) { if (m[1].includes('_')) { if (!envs.has(m[1])) envs.set(m[1], new Set()); envs.get(m[1]).add(at(file, m.index)); } }
  for (const m of src.matchAll(/window(?:\.|\[['"])(heap|optimizely|dataLayer|amplitude|analytics|gtag|fbq)\b/g)) (globals[m[1]] = globals[m[1]] || new Set()).add(f);
  if (test || CONFIG.test(f)) continue;
  // routes
  if (/\.(jsx?|tsx?|vue|mjs)$/.test(f)) {
    const nx = f.match(/(?:^|\/)(?:src\/)?(app|pages)\/(.*)\.(?:[jt]sx?|vue)$/);
    if (nx && nx[1] === 'app' && /(^|\/)page$/.test(nx[2])) routes.push({ route: '/' + nx[2].replace(/\/?page$/, '').replace(/\([^)]*\)\/?/g, ''), at: f });
    else if (nx && nx[1] === 'pages' && !/^(_app|_document|_error|api\/)/.test(nx[2]) && frameworks.some((x) => /^(next|nuxt|gatsby)$/.test(x.name))) routes.push({ route: '/' + nx[2].replace(/(^|\/)index$/, ''), at: f });
    if (/router|Route\b|routes/i.test(src)) {
      for (const m of src.matchAll(/<(?:[A-Z]\w*)?Route\b[^>]*?\bpath=\{?\s*['"`]([^'"`]+)['"`]/g)) routes.push({ route: m[1], at: at(file, m.index) });
      for (const m of src.matchAll(/[{,\s]path\s*:\s*['"`]([^'"`]*)['"`]/g)) if (/component|element|children|loadChildren|lazy|redirectTo|Component/.test(src.slice(m.index, m.index + 400))) routes.push({ route: m[1] || '/', at: at(file, m.index) });
    }
  }
  // form fields
  for (const m of src.matchAll(/<(input|select|textarea|[A-Z]\w*(?:Input|Field|Select|Textarea|Mask\w*|Picker|Password))\b((?:[^>"'{]|"[^"]*"|'[^']*'|\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\})*)>?/g)) {
    const n = m[2].match(/(?:^|\s)(?:name|formControlName|v-model|id|field)=\{?\s*['"`]([^'"`]+)['"`]/) || m[2].match(/register\(\s*['"`]([^'"`]+)['"`]/);
    const type = (m[2].match(/\btype=\{?['"]([\w-]+)['"]/) || [])[1];
    if (/^(hidden|submit|button)$/.test(type || '')) continue;
    if (n || type === 'password') fields.push({ field: n ? n[1] : 'password', type: type || m[1], class: classify((n ? n[1] : 'password').split('.').pop()) || (type === 'password' ? 'secret' : null), at: at(file, m.index) });
  }
  for (const m of src.matchAll(/[?&]([A-Za-z_]\w*)=/g)) { const c = classify(m[1]); if (c && /['"`\w]/.test(src[m.index - 1] || '')) urls.push({ param: m[1], class: c, at: at(file, m.index) }); }
}
for (const r of routes) for (const m of r.route.matchAll(/[:[]\.{0,3}([A-Za-z_]\w*)/g)) { const c = classify(m[1]); if (c) urls.push({ param: `${r.route} (${m[1]})`, class: c, at: r.at }); }
// names of env files' variables only
for (const f of fs.readdirSync(ROOT).filter((x) => /^\.env/.test(x))) {
  let t = ''; try { t = fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch { continue; }
  for (const m of t.matchAll(/^\s*(?:export\s+)?([A-Z0-9_]*(?:HEAP|OPTIMIZELY|AMPLITUDE)[A-Z0-9_]*)\s*=/gm)) { if (!envs.has(m[1])) envs.set(m[1], new Set()); envs.get(m[1]).add(f); }
}

// ---------------------------------------------------------------- summary
const prod = calls.filter((c) => !c.test);
const isFlag = (c) => c.vendor === 'optimizely' && /^(activate|decide|getVariation|isFeatureEnabled|getFeatureVariable\w*|setForcedVariation|useDecision|useExperiment|useFeature|<Optimizely(Experiment|Feature|Decision)>)$/.test(c.api);
const events = new Map();
for (const c of prod) {
  if (isFlag(c) || !/^(track|trackEvent|wrapper|push|trackPageview|http)$/.test(c.api) || (c.api === 'push' && !/^(event|page|dynamic)$/.test(c.type))) continue;
  const around = forwards(c) && wrappers.get(`${c.file}#${enclosing(files.find((x) => x.f === c.file).src, c.index)}`);
  if (around && around.calls) continue; // the wrapper's own body; its callers are listed instead
  const name = c.api === 'trackPageview' ? '(pageview)' : c.event || `(dynamic) ${c.eventExpr || c.open[0] || ''}`;
  if (!events.has(name)) events.set(name, { event: name, via: new Set(), keys: new Set(), open: new Set(), sensitive: new Map(), at: [] });
  const e = events.get(name);
  e.via.add(c.wrapper ? `${c.wrapper} → ${c.forwards}` : `${c.vendor}.${c.api}${c.type ? ':' + c.type : ''}`);
  c.keys.forEach((k) => e.keys.add(k.key)); c.open.forEach((o) => e.open.add(o)); c.sensitive.forEach((s) => e.sensitive.set(s.field, s.class)); e.at.push(c.at);
}
const flags = new Map();
for (const c of prod.filter(isFlag)) { const k = c.event || `(dynamic) ${c.eventExpr || ''}`; if (!flags.has(k)) flags.set(k, { flag: k, apis: new Set(), at: [] }); flags.get(k).apis.add(c.api); flags.get(k).at.push(c.at); }
const identity = prod.filter((c) => /^(identify|resetIdentity|addUserProperties|addEventProperties|addAccountProperties|createUserContext|setUser|setAttribute|<OptimizelyProvider>)$/.test(c.api) || (c.api === 'push' && c.type === 'user'));
const dedupe = (l, k) => [...new Map(l.map((x) => [k(x), x])).values()];
const result = {
  project: path.basename(ROOT), files: files.length, skipped,
  packages: pkgs, frameworks, loads, calls: calls.map(({ index, ...c }) => c),
  events: [...events.values()].map((e) => ({ ...e, via: [...e.via], keys: [...e.keys], open: [...e.open], sensitive: Object.fromEntries(e.sensitive) })),
  flags: [...flags.values()].map((e) => ({ ...e, apis: [...e.apis] })),
  wrappers: [...wrappers.values()].map(({ done, ...w }) => w), possibleWrapperCalls: possible,
  routes: dedupe(routes, (r) => r.route + r.at), fields: dedupe(fields, (r) => r.field + r.at), sensitiveUrls: dedupe(urls, (r) => r.param + r.at),
  privacyAttributes: attrs, consent, csp, envVars: Object.fromEntries([...envs].map(([k, v]) => [k, [...v]])),
  globals: Object.fromEntries(Object.entries(globals).map(([k, v]) => [k, [...v]])),
};

// ---------------------------------------------------------------- output
const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const code = (s) => (s ? '`' + esc(s).replace(/`/g, "'") + '`' : '');
const some = (l, n = 3) => l.slice(0, n).map(code).join(', ') + (l.length > n ? ` +${l.length - n}` : '');
const table = (head, rows) => rows.length ? `| ${head.join(' | ')} |\n|${head.map(() => '---').join('|')}|\n${rows.map((r) => `| ${r.join(' | ')} |`).join('\n')}\n` : '_none found_\n';
const personal = (o) => Object.entries(o).map(([k, c]) => `${code(k)} (${c})`).join(', ');
const count = {}; for (const c of prod) { const k = c.api === 'wrapper' ? `wrapper:${c.wrapper}` : `${c.vendor}.${c.api}${c.type ? ':' + c.type : ''}`; count[k] = (count[k] || 0) + 1; }
const md = [
  `# Tracking inventory — ${result.project}`,
  `${files.length} files scanned${skipped.overLimit ? `, **${skipped.overLimit} left out by --max-files**` : ''}${skipped.large.length ? `, ${skipped.large.length} over 1.5 MB skipped: ${some(skipped.large)}` : ''}. ${prod.length} calls in the app, ${calls.length - prod.length} in tests. Text scan: read the "dynamic" rows in the code.`,
  '## Packages', table(['Vendor', 'Package', 'Version', 'File'], pkgs.map((p) => [p.vendor, code(p.name), esc(p.version), code(p.file)])),
  `Stack: ${dedupe(frameworks, (x) => x.name + x.version).map((x) => `${x.name} ${x.version}`).join(' · ') || 'no package.json facts'}\n`,
  '## Where the tools are loaded', table(['Vendor', 'What', 'Where'], loads.map((l) => [l.vendor, code(l.what), code(l.at)])),
  '## Calls by API', table(['API', 'Calls'], Object.entries(count).sort((a, b) => b[1] - a[1]).map(([k, n]) => [code(k), n])),
  '## Wrappers', table(['Function', 'File', 'Forwards to', 'Calls found'], result.wrappers.map((w) => [code(w.name), code(w.file), esc(w.forwards), w.calls])),
  possible.length ? `Same name, import not confirmed (check; rerun with --wrappers if they are real): ${some(possible.map((p) => `${p.name} ${p.at}`), 12)}\n` : '',
  '## Events sent today', table(['Event', 'Via', 'Properties', 'Open payload', 'Personal data (by name)', 'Where'], result.events.map((e) => [code(e.event), esc(e.via.join(', ')), e.keys.map(code).join(', '), e.open.map(code).join(', '), personal(e.sensitive), some(e.at)])),
  '## Identity and user data', table(['API', 'Fields', 'Open payload', 'Personal data (by name)', 'Where'], identity.map((c) => [code(`${c.vendor}.${c.api}`), c.keys.map((k) => code(k.key)).join(', '), c.open.map(code).join(', '), personal(Object.fromEntries(c.sensitive.map((s) => [s.field, s.class]))), code(c.at)])),
  '## Experiments and flags', table(['Key', 'APIs', 'Where'], result.flags.map((f) => [code(f.flag), esc(f.apis.join(', ')), some(f.at)])),
  '## Routes', table(['Route', 'Where'], result.routes.map((r) => [code(r.route), code(r.at)])),
  '## Form fields that look personal', table(['Field', 'Class', 'Type', 'Where'], result.fields.filter((x) => x.class).map((x) => [code(x.field), x.class, esc(x.type), code(x.at)])),
  `${result.fields.filter((x) => !x.class).length} other fields are in inventory.json.\n`,
  '## Personal data in URLs', table(['Parameter', 'Class', 'Where'], result.sensitiveUrls.map((u) => [code(u.param), u.class, code(u.at)])),
  '## Privacy attributes in the markup', table(['Attribute', 'Uses', 'Where'], Object.entries(attrs).map(([k, v]) => [code(k), v.length, some(v)])),
  '## Consent, CSP, environment, globals',
  `- Consent signals: ${Object.entries(consent).map(([k, v]) => `${k} (${some(v, 2)})`).join('; ') || 'none found'}`,
  `- CSP: ${some(csp, 6) || 'none found in the repository'}`,
  `- Environment variables (names only): ${Object.entries(result.envVars).map(([k, v]) => `${code(k)} (${some(v, 2)})`).join('; ') || 'none found'}`,
  `- Globals: ${Object.entries(result.globals).map(([k, v]) => `window.${k} in ${v.length} file(s)`).join('; ') || 'none found'}`,
  `- Tests that touch the vendors: ${some([...new Set(calls.filter((c) => c.test).map((c) => c.file))], 8) || 'none found'}`, '',
].join('\n');
fs.mkdirSync(opt.out, { recursive: true });
fs.writeFileSync(path.join(opt.out, 'inventory.json'), JSON.stringify(result, null, 1));
fs.writeFileSync(path.join(opt.out, 'inventory.md'), md);
console.log(`${path.join(opt.out, 'inventory.md')}: ${result.events.length} events, ${result.flags.length} flags, ${identity.length} identity calls, ${result.wrappers.length} wrappers, ${result.routes.length} routes, ${result.fields.filter((x) => x.class).length} personal fields, ${prod.filter((c) => c.sensitive.length).length} sends with personal data`);

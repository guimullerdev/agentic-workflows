#!/usr/bin/env node
'use strict';
/*
 * collect.cjs — facts about the writing conventions of 2+ repositories, side by side.
 * No dependencies. Read-only on the repos: it reads tracked files, `git log`, refs and
 * (when origin is on GitHub) `gh pr list`. Never fetches, checks out or writes inside a repo.
 *
 *   node collect.cjs --out <dir> <repo> <repo> [<repo>...]
 *        [--internal a.com,b.com]   company domains: links to them are "company site" links
 *                                   (default: guessed from env examples, configs, mailto, homepage)
 *        [--commits 300]            commits read per repo (messages and first-parent history)
 *        [--prs 30]                 merged PRs read per repo with gh (0 = skip)
 *        [--exclude 'glob,glob']     paths to leave out (generated reports, vendored code), gitignore-like:
 *                                   no slash = any folder or file name (k6-report*.html), with slash = from the root
 *        [--max-files 20000]
 *
 * Writes <out>/matrix.md (what the skill reads) and <out>/facts.json (everything, with examples).
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

// ---------------------------------------------------------------- args
const opt = { out: null, internal: null, commits: 300, prs: 30, maxFiles: 20000, exclude: [], repos: [] };
{
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i++) {
    const k = a[i];
    if (k === '--out') opt.out = a[++i];
    else if (k === '--internal') opt.internal = (a[++i] || '').split(',').map(normHost).filter(Boolean);
    else if (k === '--commits') opt.commits = Number(a[++i]) || 300;
    else if (k === '--prs') opt.prs = Number(a[++i]) || 0;
    else if (k === '--max-files') opt.maxFiles = Number(a[++i]) || 20000;
    else if (k === '--exclude') opt.exclude.push(...(a[++i] || '').split(',').map((g) => g.trim()).filter(Boolean).map(globRe));
    else if (k === '-h' || k === '--help') usage(0);
    else if (k.startsWith('--')) { console.error(`unknown option ${k}`); usage(1); }
    else opt.repos.push(k);
  }
  if (!opt.out || opt.repos.length < 2) usage(1);
}
function globRe(g) {
  g = g.replace(/\/+$/, '');
  const anchored = g.includes('/');
  g = g.replace(/^\//, '');
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*' && g[i + 1] === '*') { const dir = g[i + 2] === '/'; re += dir ? '(?:.*/)?' : '.*'; i += dir ? 2 : 1; }
    else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(anchored ? `^${re}(/|$)` : `(^|/)${re}(/|$)`);
}
function usage(code) {
  console.error('usage: node collect.cjs --out <dir> <repo> <repo> [...] [--internal a.com,b.com] [--commits 300] [--prs 30] [--exclude glob,glob]');
  process.exit(code);
}

// ---------------------------------------------------------------- constants
const IGNORE_DIRS = new Set(['node_modules', 'dist', 'build', 'out', '.next', '.nuxt', '.output', '.svelte-kit',
  'coverage', 'vendor', '.git', 'storybook-static', '__snapshots__', '.cache', 'target', 'bin', 'obj', '.turbo',
  '.vercel', '.idea', '.vscode', 'bower_components', 'jspm_packages', '.yarn', 'tmp', '.tmp']);
const SKIP_FILE = /(\.min\.(js|css)|\.map|\.snap|\.lock|-lock\.json|\.svg|\.png|\.jpe?g|\.gif|\.webp|\.ico|\.woff2?|\.ttf|\.eot|\.pdf|\.zip)$/i;
const JS_EXT = new Set(['js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs']);
const COMP_EXT = new Set(['jsx', 'tsx', 'vue', 'svelte', 'astro']);
const STYLE_EXT = new Set(['css', 'scss', 'sass', 'less', 'styl', 'pcss']);
const MARKUP_EXT = new Set(['html', 'htm', 'jsx', 'tsx', 'js', 'vue', 'svelte', 'astro', 'hbs', 'ejs', 'njk', 'erb', 'twig', 'cshtml', 'php', 'mdx']);
const COLOR_EXT = new Set([...JS_EXT, ...STYLE_EXT, 'html', 'htm', 'vue', 'svelte', 'astro', 'mdx']);
const NON_PRODUCT = /^(docs?|examples?)\/|(^|\/)(fixtures?|__fixtures__|__mocks__|mocks?|e2e|cypress|playwright|__tests__|tests?|\.storybook|stories)\/|\.(test|spec|stories)\.\w+$/i;
const ROUTER_ELEMENTS = new Set(['Link', 'NavLink', 'RouterLink', 'router-link', 'NuxtLink', 'nuxt-link']);
const ROUTE_ATTRS = /^(to|:to|v-bind:to|routerLink|\[routerLink\])$/;
const MIN = 5; // fewer samples than this: shown, never used to flag
const MAIN_BRANCHES = /^(HEAD|main|master|develop|development|dev|staging|stage|homolog|homologacao|hml|qa|uat|prod|production|gh-pages|trunk|next|beta|alpha|canary)$/i;
const KEY_RE = /\b([A-Z][A-Z0-9]{1,9})-(\d{1,6})\b/g;
const NOT_KEYS = new Set(['UTF', 'ISO', 'ES', 'HTTP', 'SHA', 'MD', 'RFC', 'COVID', 'CVE', 'GPT', 'TLS', 'SSL', 'IE', 'WCAG',
  'PEP', 'JSR', 'JEP', 'A11Y', 'I18N', 'L10N', 'UTC', 'GMT', 'RGB', 'RGBA', 'HSL', 'OAUTH', 'UX', 'UI', 'API', 'CSS',
  'HTML', 'NODE', 'V8', 'ES5', 'ES6', 'H2', 'IPV4', 'IPV6', 'X11', 'WIN', 'MAC', 'GPT4', 'B2B', 'B2C']);
const PUBLIC_ROOTS = new Set(('github.com gitlab.com bitbucket.org google.com youtube.com youtu.be twitter.com x.com ' +
  'facebook.com instagram.com linkedin.com medium.com npmjs.com npmjs.org reactjs.org react.dev vuejs.org angular.io ' +
  'angular.dev nextjs.org vercel.com mozilla.org w3.org w3schools.com stackoverflow.com wikipedia.org apple.com ' +
  'microsoft.com amazon.com amazonaws.com cloudfront.net googleapis.com gstatic.com cloudflare.com unpkg.com ' +
  'jsdelivr.net shields.io creativecommons.org schema.org example.com example.org gravatar.com figma.com notion.so ' +
  'slack.com discord.com discord.gg whatsapp.com wa.me t.me tiktok.com pinterest.com reddit.com spotify.com ' +
  'mailchimp.com typeform.com calendly.com tailwindcss.com mui.com js.org nodejs.org typescriptlang.org ' +
  'unsplash.com picsum.photos placeholder.com placehold.co fontawesome.com icons8.com flaticon.com stripe.com ' +
  'sentry.io segment.com mixpanel.com hotjar.com google-analytics.com googletagmanager.com auth0.com okta.com ' +
  'firebaseio.com supabase.co openai.com anthropic.com algolia.net contentful.com sanity.io cloudinary.com ' +
  'mapbox.com twilio.com sendgrid.net intercom.io zendesk.com hubspot.com datadoghq.com newrelic.com posthog.com ' +
  'clerk.com gmail.com hotmail.com outlook.com yahoo.com icloud.com live.com uol.com.br bol.com.br ' +
  'reactrouter.com redux.js.org jestjs.io vitest.dev vitejs.dev vite.dev webpack.js.org babeljs.io eslint.org ' +
  'prettier.io storybook.js.org testing-library.com playwright.dev cypress.io docker.com heroku.com').split(' '));
const HOSTING_ROOTS = new Set(['vercel.app', 'netlify.app', 'github.io', 'herokuapp.com', 'firebaseapp.com', 'web.app',
  'pages.dev', 'onrender.com', 'fly.dev', 'azurewebsites.net', 'cloudfront.net', 'amplifyapp.com', 'gitlab.io']);
const TOKEN_PATH = /(^|\/)(themes?|tokens?|design-tokens|colou?rs?|palettes?|variables|vars)(\/|\.|$)|tailwind\.config|(^|\/)_?(variables|colors|theme|tokens|palette)\.(s?css|less|sass|styl|[jt]s|json)$/i;
const SYNONYMS = {
  'helpers': ['utils', 'util', 'helpers', 'helper', 'lib', 'libs'],
  'API layer': ['services', 'service', 'api', 'apis', 'http', 'requests', 'clients', 'gateways'],
  'screens': ['pages', 'views', 'screens', 'containers', 'scenes'],
  'state': ['store', 'stores', 'redux', 'state', 'reducers', 'slices', 'context', 'contexts'],
  'hooks': ['hooks', 'composables'],
  'types': ['types', 'interfaces', 'models', 'typings', '@types', 'dtos', 'entities'],
  'styles': ['styles', 'style', 'css', 'scss', 'sass', 'theme', 'themes'],
  'assets': ['assets', 'static', 'images', 'img', 'imgs', 'icons', 'media'],
  'constants': ['constants', 'consts', 'constant', 'enums', 'config', 'configs', 'settings'],
  'tests': ['__tests__', 'tests', 'test', 'spec', 'specs', 'e2e'],
  'mocks': ['mocks', '__mocks__', 'mock', 'fixtures', 'stubs'],
  'i18n': ['i18n', 'locales', 'locale', 'lang', 'langs', 'translations', 'messages'],
  'shared code': ['shared', 'common', 'core'],
};
const PT_WORDS = new Set(('adiciona adicionado adicionar adicionando adicionei corrige corrigido corrigir corrigindo ' +
  'corrigi ajusta ajustado ajustar ajustes ajuste atualiza atualizado atualizar atualizacao cria criado criar criacao ' +
  'removido remover removendo implementa implementado implementar implementacao altera alterado alterar alteracao ' +
  'inclui incluido incluir melhora melhoria melhorias melhorar refatora refatorado refatorar refatoracao configura ' +
  'configurado configurar configuracao muda mudanca mudar troca trocar exclui excluir coloca colocar arruma arrumar ' +
  'conserta consertar novo nova novos novas nao para com sem dos das da de na nos nas em uma um ao aos pela ' +
  'pelo que tela pagina botao usuario arquivo arquivos teste testes versao ajustando criando').split(' '));
const EN_WORDS = new Set(('add adds added adding fix fixes fixed fixing update updates updated updating removes ' +
  'remove removed removing create creates created implemented refactored improve improved improves change changes changed ' +
  'the to for with of and in on from into use uses make makes set sets move moved rename renamed bump initial new ' +
  'support allow handle when by an is are not page screen button user file test tests version').split(' '));
const EN_VERBS = new Set(('add fix update remove create implement refactor improve change use make set move rename ' +
  'bump support allow handle delete drop clean replace adjust upgrade migrate enable disable introduce extract merge ' +
  'revert show hide prevent ensure display convert simplify split render configure install init initialize setup ' +
  'integrate rework reorganize document test correct apply format optimize avoid restore expose wrap unify validate ' +
  'load save send return call get build release deploy prepare include exclude reduce increase limit tweak polish ' +
  'finish start stop pass skip mark check verify align style rewrite redesign translate generate track log handle ' +
  'resolve address cleanup bootstrap scaffold wire connect disconnect patch lint sort group open close reset').split(' '));
const PT_STEMS = ('adicion corrig ajust atualiz cri remov implement alter inclu melhor refator configur mud troc exclu ' +
  'coloc arrum consert apag delet inser mov renome ger valid trat exib mostr escond integr migr padroniz organiz ' +
  'document test format ajud finaliz inici prepar separ unific simplific otimiz evit garant permit habilit desabilit ' +
  'substitu limp revert instal corrij traduz cadastr list busc carreg salv envi edit').split(' ');

// ---------------------------------------------------------------- helpers
function sh(cmd, args, cwd) {
  try { return execFileSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 256 << 20, stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { const err = new Error(String(e.stderr || e.message).split('\n')[0].slice(0, 160)); err.failed = true; throw err; }
}
function git(root, ...args) { try { return sh('git', ['-C', root, ...args]); } catch { return ''; } }
function normHost(h) { return String(h || '').trim().toLowerCase().replace(/^\*\./, '').replace(/^www\./, ''); }
function hostOf(url) {
  const m = /^(?:[a-z][\w+.-]*:)?\/\/(?:[^@/]*@)?([^/?#:]+)/i.exec(url) || /^[^@\s]+@([^:/\s]+):/.exec(url);
  return m ? normHost(m[1]) : '';
}
function rootOf(host) {
  const p = host.split('.');
  if (p.length <= 2) return host;
  const sld = p[p.length - 2], tld = p[p.length - 1];
  const n = tld.length === 2 && /^(com|net|org|gov|edu|co|ac|nom|art|blog|app|dev)$/.test(sld) ? 3 : 2;
  let r = p.slice(-n).join('.');
  if (HOSTING_ROOTS.has(r) && p.length > n) r = p.slice(-(n + 1)).join('.');
  return r;
}
function isLocalHost(h) { return !h || h === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(h) || h.endsWith('.local') || h.endsWith('.localhost') || h.endsWith('.test'); }
function inc(obj, k, n = 1) { obj[k] = (obj[k] || 0) + n; }
function add(R, id, value, ex) {
  const d = R.dims[id] || (R.dims[id] = { counts: {}, examples: {} });
  inc(d.counts, value);
  if (ex) { const e = d.examples[value] || (d.examples[value] = []); if (e.length < 3) e.push(ex); }
}
function count(text, re) { let n = 0; re.lastIndex = 0; while (re.exec(text)) n++; return n; }
function lineIndex(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return (idx) => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= idx) lo = mid; else hi = mid - 1; } return lo + 1; };
}
function extOf(f) { const b = f.split('/').pop(); const i = b.lastIndexOf('.'); return i > 0 ? b.slice(i + 1).toLowerCase() : ''; }
function readText(file) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size > 400000) return null;
    const t = fs.readFileSync(file, 'utf8');
    if (t.indexOf('\0') !== -1) return null;
    const nl = count(t, /\n/g) + 1;
    if (t.length > 5000 && t.length / nl > 400) return null; // minified
    if (/@generated|do not edit|auto-?generated|<meta\s+name=["']generator["']/i.test(t.slice(0, 2000))) return null;
    return t;
  } catch { return null; }
}
function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }
function caseOf(name) {
  if (/^[A-Z][a-zA-Z0-9]*$/.test(name) && /[a-z]/.test(name)) return 'PascalCase';
  if (/^[a-z][a-z0-9]*(?:[A-Z][a-z0-9]*)+$/.test(name)) return 'camelCase';
  if (/^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/.test(name)) return 'kebab-case';
  if (/^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/.test(name)) return 'snake_case';
  if (/^[a-z][a-z0-9]*$/.test(name)) return null; // one lower-case word: says nothing
  if (/^[A-Z0-9_]+$/.test(name)) return null;
  return 'mixed/other';
}
function median(a) { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; }
function top(obj, n) { return Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, n); }
function esc(s) { return String(s).replace(/\|/g, '\\|').replace(/\n/g, ' '); }

// ---------------------------------------------------------------- markup: links, img, button
function readTag(text, i) {
  let depth = 0, q = null;
  const start = i;
  for (; i < text.length && i - start < 4000; i++) {
    const c = text[i];
    if (q) { if (c === '\\') { i++; continue; } if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth <= 0) break;
  }
  return text.slice(start, i);
}
function readBraces(s, i) {
  let depth = 0, q = null;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (q) { if (c === '\\') { j++; continue; } if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; continue; }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return s.slice(i + 1, j);
  }
  return s.slice(i + 1);
}
function evalExpr(raw) {
  const s = raw.trim();
  let m;
  if ((m = /^(['"])([^'"]*)\1$/.exec(s))) return { kind: 'lit', value: m[2] };
  if ((m = /^`([^`$]*)`$/.exec(s))) return { kind: 'lit', value: m[1] };
  if ((m = /^`((?:https?:)?\/\/[^`$/]+)/.exec(s))) return { kind: 'lit', value: m[1] };
  if ((m = /^`(\/[^`$]*)/.exec(s))) return { kind: 'lit', value: m[1] || '/' };
  if ((m = /^(['"])((?:https?:)?\/\/[^'"/]+|\/[^'"]*)\1\s*\+/.exec(s))) return { kind: 'lit', value: m[2] };
  return { kind: 'dyn', value: s.slice(0, 80) };
}
function getAttr(body, names) {
  for (const n of names) {
    const re = new RegExp('(?:^|\\s)' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*=\\s*', 'g');
    const m = re.exec(body);
    if (!m) continue;
    const i = re.lastIndex, c = body[i];
    const bound = /^(:|v-bind:|\[)/.test(n);
    let raw, kind;
    if (c === '"' || c === "'") { const j = body.indexOf(c, i + 1); raw = body.slice(i + 1, j < 0 ? body.length : j); kind = bound ? 'expr' : 'lit'; }
    else if (c === '{') { raw = readBraces(body, i); kind = 'expr'; }
    else { raw = (/^[^\s>]+/.exec(body.slice(i)) || [''])[0]; kind = 'lit'; }
    return kind === 'expr' ? { name: n, ...evalExpr(raw) } : { name: n, kind: 'lit', value: raw };
  }
  return null;
}
function hasAttr(body, n) { return new RegExp('(?:^|\\s)' + n + '(?=[\\s=/>]|$)').test(body); }
function targetOf(body) {
  const t = getAttr(body, ['target', ':target', 'v-bind:target']);
  if (!t) return 'none';
  if (t.kind === 'lit') {
    const v = t.value.trim();
    if (/^_blank$/i.test(v)) return 'new tab';
    if (!v || /^_(self|top|parent)$/i.test(v)) return 'same tab';
    return 'new tab';
  }
  return /_blank/.test(t.value) ? 'decided per link (conditional)' : 'dynamic';
}
function classifyHref(h) {
  if (ROUTE_ATTRS.test(h.name)) return { kind: 'app' };
  if (h.kind === 'dyn') return { kind: 'dynamic' };
  const s = h.value.trim();
  if (!s || /^#!?$/.test(s) || /^javascript:/i.test(s)) return { kind: 'placeholder' };
  if (/^mailto:/i.test(s)) return { kind: 'contact', domain: normHost((s.split('@')[1] || '').split(/[?&>]/)[0]) };
  if (/^(tel|sms):/i.test(s)) return { kind: 'contact' };
  if (/^(https?:)?\/\//i.test(s)) { const host = hostOf(s.startsWith('//') ? 'http:' + s : s); return isLocalHost(host) ? { kind: 'local' } : { kind: 'abs', domain: host }; }
  if (/^[a-z][\w+.-]*:/i.test(s)) return { kind: 'other' };
  if (s.startsWith('#')) return { kind: 'anchor' };
  if (/^(\{\{|\$\{|<%|\{%)/.test(s)) return { kind: 'dynamic' };
  return { kind: 'app' };
}
function relLabel(rel) {
  if (rel === 'none' || rel === 'dynamic') return rel;
  const has = (w) => rel.split(' ').includes(w);
  if (has('noopener') && has('noreferrer')) return 'noopener noreferrer';
  if (has('noreferrer')) return 'noreferrer';
  if (has('noopener')) return 'noopener';
  return 'other';
}
function scanMarkup(rel, text, R) {
  const lineAt = lineIndex(text);
  const re = /<([A-Za-z][\w.:-]*)(?=[\s/>])/g;
  let m;
  while ((m = re.exec(text))) {
    const name = m[1];
    const isA = name === 'a', isImg = name === 'img' || name === 'Image', isBtn = name === 'button';
    const isLinkComp = !isA && name !== 'link' && /link$/i.test(name.split('.').pop());
    if (!isA && !isImg && !isBtn && !isLinkComp) continue;
    const body = readTag(text, re.lastIndex);
    const where = `${rel}:${lineAt(m.index)}`;
    if (isImg) {
      const alt = getAttr(body, ['alt', ':alt', 'v-bind:alt']);
      add(R, 'html.img.alt', !alt && !hasAttr(body, 'alt') ? 'no alt' : alt && alt.kind === 'lit' && !alt.value.trim() ? 'empty alt (decorative)' : 'with alt', where);
      continue;
    }
    if (isBtn) { add(R, 'html.button.type', hasAttr(body, 'type') || hasAttr(body, ':type') ? 'with type' : 'no type', where); continue; }
    const href = getAttr(body, ['href', ':href', 'v-bind:href', 'to', ':to', 'v-bind:to', 'routerLink', '[routerLink]']);
    if (!href) continue;
    const custom = isLinkComp && !ROUTER_ELEMENTS.has(name) ? name : null;
    const relv = getAttr(body, ['rel', ':rel']);
    R.links.push({
      ...classifyHref(href), target: targetOf(body), comp: custom, where,
      rel: !relv ? 'none' : relv.kind === 'lit' ? relv.value.trim().toLowerCase().split(/\s+/).sort().join(' ') : 'dynamic',
      el: isA ? (/routerLink/i.test(href.name) ? '<a routerLink>' : '<a>') : `<${name}>`,
    });
    if (custom) { const c = R.linkComps[custom] || (R.linkComps[custom] = { uses: 0, where }); c.uses++; }
  }
  R.info['window.open() calls'] += count(text, /\bwindow\.open\s*\(/g);
  R.info['inline style attributes'] += count(text, /\sstyle\s*=\s*(\{\{|["'])/g);
  // definitions of custom *Link components, to learn whether they open a new tab
  const def = /(?:function|const|let|class)\s+([A-Z]\w*Link)\b/g;
  let d;
  while ((d = def.exec(text))) if (!R.linkDefs[d[1]]) R.linkDefs[d[1]] = { where: `${rel}:${lineAt(d.index)}`, blank: /_blank/.test(text) };
}

// ---------------------------------------------------------------- colors
function expandHex(h) { return h.length <= 4 ? h.split('').map((c) => c + c).join('') : h; }
function canShorten(h) { return (h.length === 6 || h.length === 8) && h.match(/../g).every((p) => p[0] === p[1]); }
function recordColor(R, key, format, where, isToken, raw) {
  add(R, 'colors.format', format, where);
  add(R, 'colors.where', isToken ? 'token/variable definition' : 'inline literal', where);
  if (raw && /[a-f]/i.test(raw)) add(R, 'colors.hex.case', raw === raw.toLowerCase() ? 'lowercase' : raw === raw.toUpperCase() ? 'UPPERCASE' : 'mixed', where);
  if (raw && raw.length <= 4) add(R, 'colors.hex.length', 'short (#fff)', where);
  else if (raw && canShorten(raw.toLowerCase())) add(R, 'colors.hex.length', 'long (#ffffff)', where);
  if (key) { const p = R.palette[key] || (R.palette[key] = { n: 0, where }); p.n++; }
}
function scanColors(rel, text, R, ext) {
  const lineAt = lineIndex(text);
  const tokenFile = TOKEN_PATH.test(rel);
  const style = STYLE_EXT.has(ext);
  const re = /#([0-9a-fA-F]{3,8})(?![\w-])/g;
  let m;
  while ((m = re.exec(text))) {
    const raw = m[1];
    if (![3, 4, 6, 8].includes(raw.length)) continue;
    const p = m.index, prev = text[p - 1] || '';
    if (/[\w&.$#/\\]/.test(prev)) continue;
    const before = text.slice(text.lastIndexOf('\n', p - 1) + 1, p);
    const t = before.trimStart();
    if (/^(\/\/|\/\*|\*|<!--)/.test(t)) continue;
    if (/url\(\s*['"]?$/.test(before) || /(href|id|for|to|xlink:href|name)\s*=\s*['"{]?$/.test(before)) continue;
    const quoted = /['"`]/.test(prev) && text[re.lastIndex] === prev;
    const ok = quoted || /[:(,[=]\s*$/.test(before) || (/\s$/.test(before) && before.includes(':'));
    if (!ok) continue;
    if (!quoted && /^\s*[=(]/.test(text.slice(re.lastIndex, re.lastIndex + 3))) continue;
    const full = expandHex(raw.toLowerCase());
    const key = full.length === 8 && !full.endsWith('ff') ? full : full.slice(0, 6);
    const isToken = tokenFile || /(--[\w-]+|\$[\w-]+|@[\w-]+)\s*:\s*$/.test(before);
    recordColor(R, key, 'hex', `${rel}:${lineAt(p)}`, isToken, raw);
  }
  const fn = /\b(rgba?|hsla?)\(\s*([^()]{1,60})\)/g;
  while ((m = fn.exec(text))) {
    const before = text.slice(text.lastIndexOf('\n', m.index - 1) + 1, m.index);
    if (/^\s*(\/\/|\*)/.test(before)) continue;
    const nums = m[2].split(/[\s,/]+/).filter(Boolean);
    if (!nums.length || !nums.every((x) => /^-?[\d.]+(%|deg|turn)?$/.test(x))) continue;
    let key = null;
    if (/^rgb/.test(m[1]) && nums.length >= 3 && nums.slice(0, 3).every((x) => /^\d+$/.test(x)) && (nums.length === 3 || Number(nums[3]) === 1)) {
      key = nums.slice(0, 3).map((x) => Math.min(255, Number(x)).toString(16).padStart(2, '0')).join('');
    }
    const isToken = tokenFile || /(--[\w-]+|\$[\w-]+|@[\w-]+)\s*:\s*$/.test(before);
    recordColor(R, key, m[1].replace(/a$/, '') === 'rgb' ? (m[1] === 'rgba' ? 'rgba()' : 'rgb()') : (m[1] === 'hsla' ? 'hsla()' : 'hsl()'), `${rel}:${lineAt(m.index)}`, isToken, null);
  }
  R.info['var(--…) uses'] += count(text, /var\(--/g);
  if (style) R.info['!important'] += count(text, /!important/g);
}

// ---------------------------------------------------------------- naming, layout, formatting
function scanPath(f, R) {
  const parts = f.split('/');
  let acc = '';
  for (let i = 0; i < parts.length - 1; i++) {
    acc += parts[i] + '/';
    if (R.seenDirs.has(acc)) continue;
    R.seenDirs.add(acc);
    const seg = parts[i];
    inc(R.dirNames, seg.toLowerCase());
    if (/^[._@[(+]/.test(seg)) continue;
    const c = caseOf(seg);
    if (c) add(R, 'naming.dirs', c, acc.slice(0, -1));
  }
  const file = parts[parts.length - 1];
  const ext = extOf(file);
  const isTest = /\.(test|spec)\.\w+$/.test(file) || /(^|\/)__tests__\//.test(f);
  if (isTest && (JS_EXT.has(ext) || COMP_EXT.has(ext))) {
    add(R, 'naming.tests.suffix', /\.spec\.\w+$/.test(file) ? '.spec' : /\.test\.\w+$/.test(file) ? '.test' : 'no suffix (in __tests__)', f);
    add(R, 'naming.tests.place', /(^|\/)__tests__\//.test(f) ? '__tests__ folder' : /^(tests?|spec|e2e|cypress|playwright)\//.test(f) || /\/(tests?|e2e)\//.test(f) ? 'separate tests folder' : 'next to the code', f);
    return;
  }
  if (/\.stories\.\w+$/.test(file)) { R.info['story files']++; return; }
  if (/^[+[(]/.test(file) || file.endsWith('.d.ts')) return;
  const base = file.replace(/^_/, '').split('.')[0];
  if (!base || base === 'index') { if (base === 'index' && JS_EXT.has(ext)) R.info['index (barrel) files']++; return; }
  if (STYLE_EXT.has(ext)) {
    add(R, 'styles.approach', /\.module\.\w+$/.test(file) ? 'CSS modules' : ext === 'scss' || ext === 'sass' ? 'Sass files' : ext === 'less' ? 'Less files' : ext === 'styl' ? 'Stylus files' : 'plain CSS files', f);
    const c = caseOf(base); if (c) add(R, 'naming.styles', c, f);
    return;
  }
  if (/\.config\.|rc\.\w+$|^\./.test(file)) return;
  if (COMP_EXT.has(ext) || (JS_EXT.has(ext) && /(^|\/)components?\//i.test(f))) {
    const c = caseOf(base); if (c) add(R, 'naming.components', c, f);
  } else if (JS_EXT.has(ext)) {
    const c = caseOf(base); if (c) add(R, 'naming.code', c, f);
  }
}
function scanFormat(rel, text, R) {
  let tab = 0, s2 = 0, s4 = 0, single = 0, dbl = 0, semi = 0, nosemi = 0;
  for (const L of text.split('\n')) {
    if (/^\t+\S/.test(L)) tab++; else if (/^ {2}\S/.test(L)) s2++; else if (/^ {4}\S/.test(L)) s4++;
    const t = L.trim();
    const m = /^import\s(?:.*\sfrom\s+)?(['"])[^'"]+\1(;?)$/.exec(t) || /^(?:const|let|var)\s.*=\s*require\((['"])[^'"]+\1\)(;?)$/.exec(t);
    if (m) { if (m[1] === "'") single++; else dbl++; if (m[2]) semi++; else nosemi++; }
  }
  if (tab + s2 + s4 >= 5) add(R, 'format.indent', tab > s2 + s4 ? 'tabs' : s2 >= 3 && s2 >= s4 * 0.1 ? '2 spaces' : s4 ? '4 spaces' : '2 spaces', rel);
  if (single + dbl) add(R, 'format.quotes', single >= dbl ? 'single' : 'double', rel);
  if (semi + nosemi) add(R, 'format.semicolons', semi >= nosemi ? 'semicolons' : 'no semicolons', rel);
  if (/from\s+['"](styled-components|@emotion\/(styled|react|css))['"]/.test(text)) add(R, 'styles.approach', 'CSS-in-JS', rel);
  if (R.hasTailwind && /class(Name)?=["'{`][^"'`]*\b(flex|grid|items-center|justify-\w+|p[xytrbl]?-\d|m[xytrbl]?-\d|text-(xs|sm|lg|xl)|bg-\w+-\d{2,3})\b/.test(text)) add(R, 'styles.approach', 'Tailwind classes', rel);
}

// ---------------------------------------------------------------- commits, branches
function ticketKeys(text) { const out = []; let m; KEY_RE.lastIndex = 0; while ((m = KEY_RE.exec(text))) if (!NOT_KEYS.has(m[1])) out.push(m[1]); return out; }
function ticketRef(text) {
  if (ticketKeys(text).length || /atlassian\.net\/browse\//.test(text)) return 'ticket key (ABC-123)';
  if (/(^|[\s(])#\d+\b/.test(text) || /\b(close[sd]?|fix(e[sd])?|resolve[sd]?)\s+#?\d+/i.test(text) || /\/issues\/\d+/.test(text)) return 'issue (#12)';
  return 'none';
}
const CC_TYPES = /^(feat|fix|chore|docs|refactor|test|tests|ci|build|perf|style|revert|deps|release|hotfix|security|i18n|a11y)$/i;
function msgFormat(s) {
  s = s.trim();
  const pre = /^([A-Za-z][\w-]*)(\([^)]*\))?!?: \S/.exec(s);
  if (/^(:\w+:|\p{Extended_Pictographic})/u.test(s)) return 'gitmoji';
  const k = /^\[?([A-Z][A-Z0-9]{1,9}-\d+)\]?\s*[:\-–]?\s+(.*)$/.exec(s);
  if (k && !NOT_KEYS.has(k[1].split('-')[0])) { const t = /^([a-z]+)(\([^)]*\))?!?: \S/.exec(k[2]); return t && CC_TYPES.test(t[1]) ? 'ticket + conventional' : 'ticket first, free text'; }
  if (pre && CC_TYPES.test(pre[1])) return pre[1] === pre[1].toLowerCase() ? 'conventional' : 'conventional, capitalized type';
  if (pre) return 'area: prefix (webserver: …)';
  if (/^\[[^\]]+\]\s/.test(s)) return '[tag] prefix';
  return 'free text';
}
function langOf(text) {
  const plain = text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const words = plain.match(/[a-z]+/g) || [];
  let pt = 0, en = 0;
  for (const w of words) { if (PT_WORDS.has(w)) pt++; if (EN_WORDS.has(w)) en++; }
  if (/[ãõçáéíóúâêô]/i.test(text)) pt += 2;
  return pt > en ? 'Portuguese' : en > pt ? 'English' : 'unknown';
}
function verbForm(desc, lang) {
  const w = ((desc.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')).match(/^[a-z]+/) || [])[0];
  if (!w || w.length < 3) return null;
  if (lang === 'English') {
    const c = [w, w.replace(/ed$/, ''), w.replace(/d$/, ''), w.replace(/(.)\1ed$/, '$1'), w.replace(/ied$/, 'y'),
      w.replace(/ing$/, ''), w.replace(/ing$/, 'e'), w.replace(/(.)\1ing$/, '$1'), w.replace(/es$/, ''), w.replace(/s$/, ''), w.replace(/ies$/, 'y')];
    if (!c.some((x) => EN_VERBS.has(x))) return null;
    if (EN_VERBS.has(w)) return 'imperative (add)';
    if (/ed$/.test(w)) return 'past (added)';
    if (/ing$/.test(w)) return 'gerund (adding)';
    if (/s$/.test(w)) return 'third person (adds)';
    return null;
  }
  if (lang === 'Portuguese') {
    if (!PT_STEMS.some((s) => w.startsWith(s))) return null;
    if (/(ado|ada|ados|adas|ido|ida|idos|idas)$/.test(w)) return 'pt participle (adicionado)';
    if (/(ando|endo|indo)$/.test(w)) return 'pt gerund (adicionando)';
    if (/(ar|er|ir)$/.test(w)) return 'pt infinitive (adicionar)';
    if (/(ei|ou|amos|emos|imos)$/.test(w)) return 'pt past (adicionei)';
    if (/(a|e)$/.test(w)) return 'pt present (adiciona)';
  }
  return null;
}
function defaultBranch(root) {
  const h = git(root, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD').trim();
  if (h) return h;
  for (const b of ['origin/main', 'origin/master', 'origin/develop', 'main', 'master', 'develop']) if (git(root, 'rev-parse', '--verify', '--quiet', b).trim()) return b;
  return 'HEAD';
}
function commitFacts(root, R) {
  const def = defaultBranch(root);
  R.defaultBranch = def;
  const raw = git(root, 'log', def, '--no-merges', `-n${opt.commits}`, '--date=short', '--format=%h%x1f%ad%x1f%s%x1f%b%x1e');
  const commits = raw.split('\x1e').map((s) => s.replace(/^\n/, '')).filter((s) => s.trim()).map((s) => { const [h, d, subj, body] = s.split('\x1f'); return { h, d, subj: subj || '', body: (body || '').trim() }; });
  R.git.commitsRead = commits.length;
  R.git.lastCommit = commits[0] ? commits[0].d : null;
  R.git.oldestRead = commits.length ? commits[commits.length - 1].d : null;
  for (const c of commits) {
    if (/^(Initial commit|Revert ")|^Bump \S+ from \S+ to \S+/i.test(c.subj)) continue;
    const ex = `${c.h} "${c.subj.slice(0, 72)}"`;
    const subj = c.subj.replace(/\s*\(#\d+\)\s*$/, '');
    const fmt = msgFormat(subj);
    add(R, 'commits.format', fmt, ex);
    let desc = subj;
    const cc = /^(?:\[?[A-Z][A-Z0-9]+-\d+\]?\s*[:\-–]?\s+)?([A-Za-z]+)(\(([^)]*)\))?(!)?:\s*(.*)$/.exec(subj);
    if (cc && fmt.includes('conventional')) {
      inc(R.git.types, cc[1].toLowerCase());
      add(R, 'commits.scope', cc[2] ? 'with scope' : 'no scope', ex);
      if (cc[3]) inc(R.git.scopes, cc[3]);
      desc = cc[5];
    } else {
      desc = desc.replace(/^\[?[A-Z][A-Z0-9]+-\d+\]?\s*[:\-–]?\s*/, '').replace(/^\[[^\]]+\]\s*/, '').replace(/^(:\w+:|\p{Extended_Pictographic}️?)\s*/u, '');
    }
    const first = desc.trim()[0];
    if (first && /\p{L}/u.test(first)) add(R, 'commits.case', first === first.toLowerCase() ? 'lowercase' : 'Capitalized', ex);
    add(R, 'commits.period', /[^.]\.\s*$/.test(subj) ? 'ends with "."' : 'no period', ex);
    add(R, 'commits.length', c.subj.length <= 72 ? '≤ 72 chars' : '> 72 chars', ex);
    const lang = langOf(desc);
    add(R, 'commits.language', lang, ex);
    const vf = verbForm(desc, lang);
    if (vf) add(R, 'commits.verb', vf, ex);
    add(R, 'commits.ticket', ticketRef(subj + '\n' + c.body.replace(/\(#\d+\)/g, '')), ex);
    add(R, 'commits.body', c.body.replace(/^[\w-]+: .+$/gm, '').trim() ? 'with body' : 'subject only', ex);
    if (/^Co-authored-by:/mi.test(c.body)) R.info['Co-authored-by trailers']++;
    if (/^Signed-off-by:/mi.test(c.body)) R.info['Signed-off-by trailers']++;
    const fw = (desc.trim().toLowerCase().match(/^[\p{L}]+/u) || [])[0];
    if (fw) inc(R.git.firstWords, fw);
    R.git.lengths.push(c.subj.length);
    for (const k of ticketKeys(c.subj + ' ' + c.body)) inc(R.git.keyProjects, k);
  }
  const fp = git(root, 'log', def, '--first-parent', `-n${opt.commits}`, '--format=%h%x1f%P%x1f%s%x1f%b%x1e');
  for (const s of fp.split('\x1e').map((x) => x.replace(/^\n/, '')).filter((x) => x.trim())) {
    const [h, parents, subj = '', body = ''] = s.split('\x1f');
    const n = (parents || '').split(' ').filter(Boolean).length;
    let v;
    if (n > 1) {
      if (/^Merge pull request #\d+/.test(subj) || /See merge request/.test(body) || /\(pull request #\d+\)/.test(subj)) v = 'merge commit (PR)';
      else if (/^Merge (remote-tracking )?branch/.test(subj)) v = 'merge commit (branch, no PR)';
      else v = 'merge commit (other)';
    } else if (n === 0) continue;
    else v = /\(#\d+\)\s*$/.test(subj) ? 'squash/rebase with PR number' : 'direct commit (or rebase)';
    add(R, 'merge.strategy', v, `${h} "${subj.slice(0, 60)}"`);
    let b = /^Merge pull request #\d+ from [^/\s]+\/(\S+)/.exec(subj);
    if (b) R.branchNames.add(b[1]);
    b = /^Merge branch '([^']+)'(?: into '?([^'\s]+)'?)?/.exec(subj);
    if (b) R.branchNames.add(b[1]);
  }
  for (const ref of git(root, 'for-each-ref', '--format=%(refname:short)', 'refs/remotes', 'refs/heads').split('\n')) {
    const name = ref.trim().replace(/^(origin|upstream)\//, '');
    if (name && name !== 'origin' && name !== 'upstream') R.branchNames.add(name);
  }
}
function branchFacts(R) {
  const projects = new Set(Object.keys(R.git.keyProjects));
  const CC = /^(feat|fix|chore|docs|refactor|test|tests|ci|build|perf|style|revert)$/i;
  const GF = /^(feature|features|bugfix|bug|hotfix)$/i;
  for (const name of R.branchNames) {
    if (MAIN_BRANCHES.test(name) || /^(release|releases|dependabot|renovate|snyk-)\b/i.test(name) || /^(claude|cursor|copilot|codex)\//i.test(name)) continue;
    const ex = name;
    const key = /[A-Z][A-Z0-9]{1,9}-\d+/.test(name) || (() => { const m = /(?:^|[/_-])([a-z][a-z0-9]{1,9})-\d+/i.exec(name); return !!(m && projects.has(m[1].toUpperCase())); })();
    add(R, 'branches.ticket', key ? 'with ticket key' : 'no ticket key', ex);
    const seg = name.split('/');
    let v;
    if (seg.length === 1) v = key && /^[A-Za-z][A-Za-z0-9]+-\d+/.test(name) ? 'ticket first, no prefix' : 'no prefix';
    else if (CC.test(seg[0])) v = 'type/ (feat, fix…)';
    else if (GF.test(seg[0])) v = 'feature/ bugfix/ hotfix/';
    else if (/^[A-Za-z][A-Za-z0-9]+-\d+$/.test(seg[0])) v = 'ticket/ (ABC-123/…)';
    else v = 'other prefix (name, area)';
    add(R, 'branches.prefix', v, ex);
    if (seg.length > 1) inc(R.git.branchPrefixes, seg[0].toLowerCase());
    const slug = seg[seg.length - 1].replace(/[A-Za-z][A-Za-z0-9]{1,9}-\d+/g, '').replace(/^[-_]+|[-_]+$/g, '');
    const c = slug && caseOf(slug);
    if (c) add(R, 'branches.case', c, ex);
  }
}

// ---------------------------------------------------------------- pull requests
function headingsOf(text) {
  const out = new Set();
  for (const L of text.split('\n')) {
    const m = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(L) || /^\*\*([^*]{2,60}?)\*\*:?\s*$/.exec(L.trim());
    if (m) { const h = m[1].toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim(); if (h) out.add(h); }
  }
  return [...out];
}
function prFacts(root, R) {
  if (!opt.prs) { R.notes.push('PRs not read (--prs 0)'); return; }
  const url = git(root, 'remote', 'get-url', 'origin').trim();
  const m = /github\.com[:/]([^/]+)\/(.+?)(?:\.git)?\/?$/.exec(url);
  if (!m) { R.notes.push(`PRs not read: origin is ${url ? hostOf(url) || 'not GitHub' : 'missing'} (only GitHub is read, with gh)`); return; }
  const slug = `${m[1]}/${m[2]}`;
  let prs;
  try {
    const fields = 'number,title,body,headRefName,baseRefName,labels,mergedAt,createdAt';
    prs = JSON.parse(sh('gh', ['pr', 'list', '-R', slug, '--state', 'merged', '--limit', String(opt.prs), '--json', fields]));
    if (!prs.length) prs = JSON.parse(sh('gh', ['pr', 'list', '-R', slug, '--state', 'all', '--limit', String(opt.prs), '--json', fields]));
  } catch (e) { R.notes.push(`PRs not read: gh failed (${e.message})`); return; }
  R.pr.source = `${slug}: ${prs.length} PRs`;
  const tpl = R.pr.templateHeadings;
  for (const p of prs) {
    const ex = `#${p.number} "${(p.title || '').slice(0, 60)}"`;
    add(R, 'prs.title', msgFormat(p.title || ''), ex);
    const body = (p.body || '').replace(/<!--[\s\S]*?-->/g, '').trim();
    add(R, 'prs.body', body.length < 5 ? 'empty' : 'with text', ex);
    const hs = headingsOf(body);
    for (const h of hs) inc(R.pr.headings, h);
    const opened = String(p.mergedAt || p.createdAt || '').slice(0, 10);
    if (tpl.length && R.pr.templateSince && opened && opened < R.pr.templateSince) add(R, 'prs.template', 'before the template existed', ex);
    else if (tpl.length) {
      const hit = tpl.filter((h) => hs.includes(h)).length / tpl.length;
      add(R, 'prs.template', hit >= 0.8 ? 'follows the template' : hit > 0 ? 'partly' : 'ignores the template', ex);
    }
    add(R, 'prs.checklist', /^\s*[-*]\s\[[ xX]\]/m.test(body) ? 'has checklist' : 'no checklist', ex);
    add(R, 'prs.ref', ticketRef(`${p.title}\n${body}`), ex);
    add(R, 'prs.images', /!\[[^\]]*\]\([^)]+\)|<img\s|user-attachments\/assets|<video\s/.test(body) ? 'has screenshots/video' : 'none', ex);
    add(R, 'prs.language', langOf(`${p.title} ${body.slice(0, 2000)}`), ex);
    add(R, 'prs.base', p.baseRefName || '?', ex);
    for (const l of p.labels || []) inc(R.pr.labels, l.name);
    R.pr.bodyLengths.push(body.length);
    if (p.headRefName) R.branchNames.add(p.headRefName);
  }
}

// ---------------------------------------------------------------- tooling
function tooling(root, files, R) {
  const set = new Set(files);
  const lower = new Map(files.map((f) => [f.toLowerCase(), f]));
  const find = (re) => files.filter((f) => re.test(f.split('/').pop())).sort((a, b) => a.split('/').length - b.split('/').length || a.length - b.length)[0];
  const read = (f) => (f ? readText(path.join(root, f)) || '' : '');
  const pkgs = files.filter((f) => f.split('/').pop() === 'package.json').sort((a, b) => a.split('/').length - b.split('/').length);
  const pkgJson = pkgs.map((f) => readJson(path.join(root, f))).filter(Boolean);
  const pkg = pkgJson[0] || {};
  const deps = {};
  for (const p of pkgJson) Object.assign(deps, p.devDependencies, p.peerDependencies, p.dependencies);
  const dep = (n) => deps[n] ? `${n} ${String(deps[n]).replace(/^[\^~]/, '')}` : null;
  const depList = (names) => names.map(dep).filter(Boolean).join(', ') || 'none';
  R.hasTailwind = !!deps.tailwindcss;
  const T = {};
  const stack = [];
  if (pkgJson.length) stack.push(depList(['next', 'expo', 'react-native', 'react', 'vue', 'nuxt', '@angular/core', 'svelte', '@sveltejs/kit', 'solid-js', '@builder.io/qwik', 'astro', 'express', '@nestjs/core', 'fastify']).replace(/^none$/, 'Node'));
  if (find(/^pom\.xml$/)) stack.push('Java (Maven)');
  if (find(/^build\.gradle(\.kts)?$/)) stack.push('JVM (Gradle)');
  if (find(/^(pyproject\.toml|requirements\.txt)$/)) stack.push('Python');
  if (find(/^go\.mod$/)) stack.push('Go');
  T['stack'] = stack.join(' · ') || 'unknown';
  const js = files.filter((f) => /\.(jsx?|mjs|cjs)$/.test(f)).length, ts = files.filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.d.ts')).length;
  T['TypeScript share'] = js + ts ? `${Math.round((100 * ts) / (js + ts))}% (${ts} ts / ${js} js)` : 'n/a';
  const locks = [['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['package-lock.json', 'npm'], ['bun.lockb', 'bun'], ['bun.lock', 'bun']].filter(([f]) => files.some((x) => x.split('/').pop() === f)).map(([, n]) => n);
  T['package manager'] = [...new Set(locks)].join(' + ') || (pkgJson.length ? 'no lockfile' : 'n/a');
  const nvm = find(/^\.(nvmrc|node-version)$/);
  T['node version'] = (nvm && read(nvm).trim().split('\n')[0]) || (pkg.engines && pkg.engines.node) || (pkg.volta && pkg.volta.node) || 'not pinned';
  const pr = find(/^(\.prettierrc(\.(json5?|ya?ml|toml|[cm]?js))?|prettier\.config\.[cm]?js)$/);
  if (pr || pkg.prettier) {
    const text = pr ? read(pr) : JSON.stringify(pkg.prettier);
    const vals = ['semi', 'singleQuote', 'tabWidth', 'useTabs', 'printWidth', 'trailingComma'].map((k) => { const mm = new RegExp(`["']?${k}["']?\\s*[:=]\\s*["']?([\\w-]+)`).exec(text); return mm ? `${k}=${mm[1]}` : null; }).filter(Boolean);
    T['prettier'] = `${pr || 'package.json'}${typeof pkg.prettier === 'string' ? ` → ${pkg.prettier}` : ''}${vals.length ? ': ' + vals.join(' ') : ' (defaults/shared)'}`;
  } else T['prettier'] = 'none';
  const es = find(/^(eslint\.config\.[cm]?[jt]s|\.eslintrc(\.(json|ya?ml|[cm]?js))?)$/);
  if (es || pkg.eslintConfig) {
    const text = es ? read(es) : JSON.stringify(pkg.eslintConfig);
    const known = ['airbnb', 'standard', 'next', 'react-app', 'prettier', '@typescript-eslint', 'plugin:react', 'jsx-a11y', 'unicorn', 'sonarjs', 'vue', 'svelte', '@angular-eslint', 'import'].filter((k) => text.includes(k));
    T['eslint'] = `${es ? (/^eslint\.config/.test(es.split('/').pop()) ? 'flat' : 'legacy') + ' ' + es : 'legacy package.json'}${known.length ? ' — ' + known.join(', ') : ''}`;
    if (/jsx-no-target-blank/.test(text)) T['eslint'] += ' — react/jsx-no-target-blank set';
  } else T['eslint'] = 'none';
  T['stylelint'] = find(/^(\.stylelintrc(\.\w+)?|stylelint\.config\.[cm]?js)$/) || (pkg.stylelint ? 'package.json' : 'none');
  const ec = find(/^\.editorconfig$/);
  if (ec) { const t = read(ec); const st = (/indent_style\s*=\s*(\w+)/.exec(t) || [])[1]; const sz = (/indent_size\s*=\s*(\w+)/.exec(t) || [])[1]; T['editorconfig'] = `${ec}${st || sz ? `: ${st || ''} ${sz || ''}`.trimEnd() : ''}`; } else T['editorconfig'] = 'none';
  T['commitlint'] = find(/^(commitlint\.config\.[cm]?[jt]s|\.commitlintrc(\.\w+)?)$/) || (pkg.commitlint ? 'package.json' : 'none');
  const husky = files.filter((f) => /^\.husky\/[^_/][^/]*$/.test(f)).map((f) => f.split('/').pop());
  T['git hooks'] = husky.length ? `husky: ${husky.join(', ')}` : (pkg.husky ? 'husky (package.json)' : find(/^lefthook\.ya?ml$/) ? 'lefthook' : find(/^\.pre-commit-config\.yaml$/) ? 'pre-commit' : 'none');
  T['lint-staged'] = find(/^\.lintstagedrc(\.\w+)?$|^lint-staged\.config\.[cm]?js$/) || (pkg['lint-staged'] ? 'package.json' : 'none');
  T['tests'] = depList(['jest', 'vitest', 'mocha', '@testing-library/react', 'enzyme', 'cypress', '@playwright/test']);
  T['styling deps'] = depList(['tailwindcss', 'styled-components', '@emotion/react', '@emotion/styled', 'sass', 'less', '@mui/material', '@material-ui/core', '@chakra-ui/react', 'antd', 'bootstrap', 'react-bootstrap', '@vanilla-extract/css', '@stitches/react', '@headlessui/react', '@radix-ui/react-slot']);
  const wf = files.filter((f) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f)).map((f) => f.split('/').pop());
  T['CI'] = [wf.length ? `GitHub Actions: ${wf.join(', ')}` : '', set.has('.gitlab-ci.yml') ? 'GitLab CI' : '', set.has('azure-pipelines.yml') ? 'Azure' : '', set.has('Jenkinsfile') ? 'Jenkins' : '', set.has('bitbucket-pipelines.yml') ? 'Bitbucket' : ''].filter(Boolean).join(' · ') || 'none';
  const tplFile = ['.github/pull_request_template.md', 'pull_request_template.md', 'docs/pull_request_template.md'].map((p) => lower.get(p)).find(Boolean)
    || files.find((f) => /^(\.github\/pull_request_template|\.gitlab\/merge_request_templates)\/[^/]+\.md$/i.test(f));
  T['PR template'] = tplFile || 'none';
  R.pr.templateHeadings = tplFile ? headingsOf(read(tplFile)) : [];
  R.pr.templateSince = tplFile ? git(root, 'log', '--diff-filter=A', '--format=%ad', '--date=short', '--', tplFile).trim().split('\n').pop() || null : null;
  if (R.pr.templateSince) T['PR template'] += ` (added ${R.pr.templateSince})`;
  if (R.pr.templateHeadings.length) T['PR template'] += ` — sections: ${R.pr.templateHeadings.join(' · ')}`;
  T['issue templates'] = String(files.filter((f) => /^\.github\/ISSUE_TEMPLATE\//i.test(f)).length || 'none');
  T['CODEOWNERS'] = ['.github/codeowners', 'codeowners', 'docs/codeowners'].map((p) => lower.get(p)).find(Boolean) || 'none';
  for (const [label, re] of [['CONTRIBUTING', /^contributing(\.md)?$/i], ['CHANGELOG', /^changelog(\.md)?$/i], ['LICENSE', /^licen[sc]e(\.\w+)?$/i], ['CLAUDE.md / AGENTS.md', /^(claude|agents)\.md$/i]]) {
    T[label] = files.find((f) => !f.includes('/') && re.test(f)) || files.find((f) => /^(\.github|\.claude|docs)\/[^/]+$/.test(f) && re.test(f.split('/').pop())) || 'none';
  }
  T['.env example'] = find(/^(\.env\.(example|sample|template|dist)|example\.env)$/) || 'none';
  const readme = lower.get('readme.md');
  T['README sections'] = readme ? (read(readme).match(/^##\s+.+$/gm) || []).map((h) => h.replace(/^##\s+/, '').trim()).slice(0, 10).join(' · ') || '(no ## sections)' : 'no README';
  // sources of company domains (hosts only)
  const hosts = [];
  if (pkg.homepage) hosts.push([hostOf(pkg.homepage), 'package.json homepage']);
  if (typeof pkg.proxy === 'string') hosts.push([hostOf(pkg.proxy), 'package.json proxy']);
  if (set.has('CNAME')) hosts.push([normHost(read('CNAME').split('\n')[0]), 'CNAME']);
  const cfg = files.filter((f) => /(^|\/)(\.env\.(example|sample|template|dist)|example\.env|vite\.config\.[cm]?[jt]s|next\.config\.[cm]?[jt]s|nuxt\.config\.[jt]s|proxy\.conf\.json|setupProxy\.js|environment[\w.]*\.ts|angular\.json)$/.test(f) || /(^|\/)src\/config[^/]*\.(json|[jt]s)$/.test(f)).slice(0, 30);
  for (const f of cfg) for (const mm of read(f).matchAll(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)) hosts.push([normHost(mm[1]), `${f.split('/').pop()}`]);
  const origin = git(root, 'remote', 'get-url', 'origin').trim();
  if (origin) hosts.push([hostOf(origin), 'git remote']);
  R.hostHints = hosts.filter(([h]) => h && !isLocalHost(h));
  return T;
}

// ---------------------------------------------------------------- per repo
function listFiles(root) {
  const out = git(root, 'ls-files', '-z');
  const files = out ? out.split('\0').filter(Boolean) : walk(root, '');
  return files.filter((f) => !f.split('/').some((s) => IGNORE_DIRS.has(s)) && !opt.exclude.some((re) => re.test(f)));
}
function walk(root, rel, acc = []) {
  for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
    if (IGNORE_DIRS.has(e.name)) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) walk(root, r, acc); else if (e.isFile()) acc.push(r);
    if (acc.length > opt.maxFiles * 2) break;
  }
  return acc;
}
function scanRepo(input) {
  const abs = path.resolve(input);
  if (!fs.existsSync(abs)) { console.error(`not found: ${input}`); process.exit(1); }
  const root = git(abs, 'rev-parse', '--show-toplevel').trim() || abs;
  const R = {
    name: path.basename(root), path: root, dims: {}, links: [], linkComps: {}, linkDefs: {}, palette: {}, seenDirs: new Set(),
    dirNames: {}, branchNames: new Set(), notes: [], hostHints: [], hasTailwind: false,
    info: { 'files outside the product (docs, tests, examples): links and colors not read': 0, 'window.open() calls': 0, 'inline style attributes': 0, 'var(--…) uses': 0, '!important': 0, 'story files': 0, 'index (barrel) files': 0, 'Co-authored-by trailers': 0, 'Signed-off-by trailers': 0 },
    git: { types: {}, scopes: {}, firstWords: {}, lengths: [], keyProjects: {}, branchPrefixes: {} },
    pr: { headings: {}, labels: {}, bodyLengths: [], templateHeadings: [], source: null },
  };
  const all = listFiles(root);
  R.tooling = tooling(root, all, R);
  let files = all.filter((f) => !SKIP_FILE.test(f));
  R.filesTotal = files.length;
  if (files.length > opt.maxFiles) { R.notes.push(`only the first ${opt.maxFiles} of ${files.length} files were scanned (--max-files)`); files = files.slice(0, opt.maxFiles); }
  let scanned = 0;
  for (const f of files) {
    scanPath(f, R);
    const ext = extOf(f);
    const tokenJson = ext === 'json' && TOKEN_PATH.test(f);
    if (!COLOR_EXT.has(ext) && !MARKUP_EXT.has(ext) && !tokenJson) continue;
    const text = readText(path.join(root, f));
    if (text == null) continue;
    scanned++;
    const product = !NON_PRODUCT.test(f);
    if (!product) R.info['files outside the product (docs, tests, examples): links and colors not read']++;
    if (product && MARKUP_EXT.has(ext)) scanMarkup(f, text, R);
    if (product && (COLOR_EXT.has(ext) || tokenJson)) scanColors(f, text, R, ext);
    if (JS_EXT.has(ext) || ext === 'vue' || ext === 'svelte') scanFormat(f, text, R);
  }
  R.filesScanned = scanned;
  commitFacts(root, R);
  prFacts(root, R);
  branchFacts(R);
  return R;
}

// ---------------------------------------------------------------- cross-repo
function internalDomains(repos) {
  if (opt.internal) return { list: opt.internal, sources: Object.fromEntries(opt.internal.map((d) => [d, ['--internal']])) };
  const sources = {};
  const note = (host, src) => { const r = rootOf(host); if (!r || PUBLIC_ROOTS.has(r) || PUBLIC_ROOTS.has(host) || isLocalHost(host)) return; (sources[r] = sources[r] || new Set()).add(src); };
  for (const R of repos) {
    for (const [h, src] of R.hostHints) note(h, `${R.name}: ${src}`);
    for (const l of R.links) if (l.kind === 'contact' && l.domain) note(l.domain, `${R.name}: mailto`);
  }
  const seen = {};
  for (const R of repos) for (const r of new Set(R.links.filter((l) => l.kind === 'abs').map((l) => rootOf(l.domain)))) (seen[r] = seen[r] || []).push(R.name);
  for (const [r, names] of Object.entries(seen)) if (names.length >= 2) note(r, `linked from ${names.join(', ')}`);
  return { list: Object.keys(sources), sources: Object.fromEntries(Object.entries(sources).map(([k, v]) => [k, [...v]])), guessed: true };
}
function classifyLinks(R, internal) {
  const isInt = (d) => internal.some((x) => d === x || d.endsWith('.' + x));
  R.domains = {};
  R.linkOther = {};
  for (const l of R.links) {
    let cls;
    if (l.kind === 'app') cls = 'app';
    else if (l.kind === 'abs') cls = isInt(l.domain) ? 'site' : 'external';
    else { inc(R.linkOther, l.kind); continue; }
    let target = l.target, via = '';
    if (target === 'none') {
      if (l.comp) { const d = R.linkDefs[l.comp]; target = d ? (d.blank ? 'new tab' : 'same tab') : 'unknown'; via = ` via <${l.comp}>`; }
      else target = 'same tab';
    }
    add(R, `links.${cls}.target`, target, l.where + via);
    if (target === 'new tab' && !via) add(R, 'links.blank.rel', relLabel(l.rel), l.where);
    if (cls === 'app') add(R, 'links.app.element', l.el, l.where);
    if (l.domain) { const d = R.domains[l.domain] || (R.domains[l.domain] = { n: 0, blank: 0, cls }); d.n++; if (target === 'new tab') d.blank++; }
  }
}
function rgb(h) { return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); }
function neutral(h) { const c = rgb(h); return Math.max(...c) - Math.min(...c) < 16; }
function dist(a, b) { const x = rgb(a), y = rgb(b); return Math.sqrt((x[0] - y[0]) ** 2 + (x[1] - y[1]) ** 2 + (x[2] - y[2]) ** 2); }
function colorFacts(repos) {
  const per = repos.map((R) => ({ R, top: top(Object.fromEntries(Object.entries(R.palette).filter(([k]) => k.length === 6).map(([k, v]) => [k, v.n])), 60) }));
  const cross = [], within = [];
  for (let i = 0; i < per.length; i++) {
    const A = per[i];
    for (let a = 0; a < A.top.length; a++) {
      for (let b = a + 1; b < A.top.length; b++) {
        const [h1, n1] = A.top[a], [h2, n2] = A.top[b];
        const dd = dist(h1, h2);
        if (dd <= 10 && ((n1 >= 2 && n2 >= 2) || dd <= 4)) within.push({ repo: A.R.name, a: h1, na: n1, b: h2, nb: n2, wa: A.R.palette[h1].where, wb: A.R.palette[h2].where });
      }
      for (let j = i + 1; j < per.length; j++) {
        const B = per[j];
        for (const [h2, n2] of B.top) {
          const [h1, n1] = A.top[a];
          if (h1 === h2 || B.R.palette[h1] || A.R.palette[h2]) continue;
          const dd = dist(h1, h2);
          if (!(neutral(h1) && neutral(h2)) && dd <= 10 && ((n1 >= 2 && n2 >= 2) || dd <= 4)) cross.push({ ra: A.R.name, a: h1, na: n1, wa: A.R.palette[h1].where, rb: B.R.name, b: h2, nb: n2, wb: B.R.palette[h2].where });
        }
      }
    }
  }
  const shared = Object.keys(repos[0].palette).filter((k) => k.length === 6 && repos.every((R) => R.palette[k] && R.palette[k].n >= 2));
  const byN = (x) => -(x.na + x.nb);
  return { cross: cross.sort((x, y) => byN(x) - byN(y)).slice(0, 15), within: within.sort((x, y) => byN(x) - byN(y)).slice(0, 15), shared };
}
function vocabulary(repos) {
  const rows = [];
  for (const [concept, words] of Object.entries(SYNONYMS)) {
    const cells = repos.map((R) => words.filter((w) => R.dirNames[w]).map((w) => `${w} (${R.dirNames[w]})`));
    const used = cells.filter((c) => c.length);
    if (!used.length) continue;
    const firsts = new Set(used.map((c) => c.map((x) => x.split(' ')[0]).sort().join('+')));
    rows.push({ concept, cells, flag: firsts.size > 1 ? '≠' : '' });
  }
  return rows;
}

// ---------------------------------------------------------------- render
const DIMS = [
  ['links', 'links.app.target', 'App routes (relative / router): open in'],
  ['links', 'links.site.target', 'Company sites (internal domains): open in'],
  ['links', 'links.external.target', 'External sites: open in'],
  ['links', 'links.blank.rel', 'New-tab links: rel'],
  ['links', 'links.app.element', 'Element for app routes'],
  ['html', 'html.img.alt', '<img>/<Image> alt'],
  ['html', 'html.button.type', '<button> type'],
  ['colors', 'colors.format', 'Color literal format'],
  ['colors', 'colors.hex.case', 'Hex case'],
  ['colors', 'colors.hex.length', 'Hex length (shortenable)'],
  ['colors', 'colors.where', 'Where color literals live'],
  ['naming', 'naming.components', 'Component file names'],
  ['naming', 'naming.code', 'Other JS/TS file names'],
  ['naming', 'naming.styles', 'Style file names'],
  ['naming', 'naming.dirs', 'Folder names'],
  ['naming', 'naming.tests.suffix', 'Test file suffix'],
  ['naming', 'naming.tests.place', 'Test file location'],
  ['naming', 'styles.approach', 'Styling'],
  ['format', 'format.indent', 'Indentation (per file)'],
  ['format', 'format.quotes', 'Import quotes (per file)'],
  ['format', 'format.semicolons', 'Semicolons (per file)'],
  ['commits', 'commits.format', 'Subject format'],
  ['commits', 'commits.scope', 'Conventional scope'],
  ['commits', 'commits.case', 'First letter of the description'],
  ['commits', 'commits.period', 'Trailing period'],
  ['commits', 'commits.length', 'Subject length'],
  ['commits', 'commits.language', 'Language'],
  ['commits', 'commits.verb', 'Verb form'],
  ['commits', 'commits.ticket', 'Ticket reference'],
  ['commits', 'commits.body', 'Body'],
  ['commits', 'merge.strategy', 'How changes land on the default branch'],
  ['branches', 'branches.prefix', 'Prefix'],
  ['branches', 'branches.ticket', 'Ticket key'],
  ['branches', 'branches.case', 'Slug case'],
  ['prs', 'prs.title', 'Title format'],
  ['prs', 'prs.body', 'Body'],
  ['prs', 'prs.template', 'Body vs template'],
  ['prs', 'prs.checklist', 'Checklist'],
  ['prs', 'prs.ref', 'Ticket/issue reference'],
  ['prs', 'prs.images', 'Screenshots'],
  ['prs', 'prs.language', 'Language'],
  ['prs', 'prs.base', 'Base branch'],
];
const GROUPS = { links: 'Links', html: 'HTML', colors: 'Colors', naming: 'Naming and layout', format: 'Formatting (observed)', commits: 'Commits', branches: 'Branches', prs: 'Pull requests' };
const NEUTRAL = new Set(['unknown', 'dynamic', 'before the template existed']);
function summary(d) {
  if (!d) return null;
  const e = Object.entries(d.counts).filter(([v]) => !NEUTRAL.has(v)).sort((a, b) => b[1] - a[1]);
  const n = e.reduce((s, [, c]) => s + c, 0);
  if (!n) return null;
  return { v: e[0][0], share: Math.round((100 * e[0][1]) / n), n };
}
function render(repos, internal, colors, vocab) {
  const names = repos.map((R) => R.name);
  const L = [];
  const head = `| | ${names.map(esc).join(' | ')} | flag |\n|---|${names.map(() => '---').join('|')}|---|`;
  L.push(`# Repo consistency — facts`, '');
  L.push(`Generated ${new Date().toISOString().slice(0, 10)} by collect.cjs. Read-only: local clones as they are (not fetched).`, '');
  for (const R of repos) {
    L.push(`- **${R.name}** — \`${R.path}\` · ${R.filesScanned}/${R.filesTotal} files scanned · default branch \`${R.defaultBranch}\` · ${R.git.commitsRead} commits read (${R.git.oldestRead || '?'} → ${R.git.lastCommit || '?'}) · PRs: ${R.pr.source || 'not read'}`);
    for (const n of R.notes) L.push(`  - note: ${n}`);
  }
  L.push('', `**Company domains** ${internal.guessed ? '(guessed — confirm, or re-run with `--internal`)' : '(given)'}: ${internal.list.length ? internal.list.map((d) => `${d} [${internal.sources[d].join('; ')}]`).join(' · ') : 'none found'}`, '');
  L.push('Legend: cell = dominant value, its share and the sample size. **≠** repos disagree · **~** a repo is mixed (dominant < 80%) · **·** fewer than 5 samples (never flagged) · — nothing found.', '');
  const flagged = [];
  for (const [g, title] of Object.entries(GROUPS)) {
    const rows = DIMS.filter(([gg]) => gg === g);
    if (!rows.some(([, id]) => repos.some((R) => R.dims[id]))) continue;
    L.push(`## ${title}`, '', head);
    for (const [, id, label] of rows) {
      const S = repos.map((R) => summary(R.dims[id]));
      if (S.every((s) => !s)) continue;
      const solid = S.filter((s) => s && s.n >= MIN);
      const flag = [new Set(solid.map((s) => s.v)).size > 1 ? '≠' : '', solid.some((s) => s.share < 80) ? '~' : ''].filter(Boolean).join(' ');
      L.push(`| ${esc(label)} | ${S.map((s) => (s ? `${esc(s.v)} ${s.share}% (n=${s.n})${s.n < MIN ? ' ·' : ''}` : '—')).join(' | ')} | ${flag} |`);
      if (flag) flagged.push([id, label]);
    }
    L.push('');
  }
  if (flagged.length) {
    L.push('## Details of flagged rows', '', 'All values per repo; examples (`file:line`, commit, PR or branch) for every value except the most common one overall.', '');
    for (const [id, label] of flagged) {
      const total = {};
      for (const R of repos) { const d = R.dims[id]; if (d) for (const [v, c] of Object.entries(d.counts)) inc(total, v, c); }
      const ref = top(total, 1)[0][0];
      L.push(`### ${label} \`${id}\``);
      for (const R of repos) {
        const d = R.dims[id];
        if (!d) { L.push(`- **${R.name}**: —`); continue; }
        const parts = top(d.counts, 20).map(([v, c]) => `${v} ${c}${v !== ref && d.examples[v] ? ` (${d.examples[v].map((x) => `\`${x}\``).join(', ')})` : ''}`);
        L.push(`- **${R.name}**: ${parts.join(' · ')}`);
      }
      L.push('');
    }
  }
  // links detail
  L.push('## Link details', '');
  L.push(`| domain | class | ${names.map(esc).join(' | ')} |\n|---|---|${names.map(() => '---').join('|')}|`);
  const doms = {};
  for (const R of repos) for (const [d, v] of Object.entries(R.domains || {})) { const x = doms[d] || (doms[d] = { cls: v.cls, n: 0 }); x.n += v.n; }
  for (const [d, x] of Object.entries(doms).sort((a, b) => (a[1].cls === b[1].cls ? b[1].n - a[1].n : a[1].cls === 'site' ? -1 : 1)).slice(0, 25)) {
    L.push(`| ${esc(d)} | ${x.cls === 'site' ? 'company' : 'external'} | ${repos.map((R) => { const v = (R.domains || {})[d]; return v ? `${v.n} (new tab ${v.blank})` : '—'; }).join(' | ')} |`);
  }
  L.push('');
  for (const R of repos) {
    const comps = Object.entries(R.linkComps).map(([n, c]) => `<${n}> ×${c.uses} (def: ${R.linkDefs[n] ? `\`${R.linkDefs[n].where}\`, ${R.linkDefs[n].blank ? 'sets _blank' : 'no _blank'}` : 'not found in repo'})`);
    const other = Object.entries(R.linkOther || {}).map(([k, v]) => `${k} ${v}`).join(', ');
    L.push(`- **${R.name}**: custom link components: ${comps.join(', ') || 'none'} · other hrefs: ${other || 'none'}`);
  }
  L.push('');
  // colors detail
  L.push('## Palette', '');
  for (const R of repos) L.push(`- **${R.name}** top colors: ${top(Object.fromEntries(Object.entries(R.palette).map(([k, v]) => [k, v.n])), 12).map(([k, n]) => `#${k}×${n}`).join(' ') || 'none'}`);
  L.push(`- shared by all (≥2 uses each): ${colors.shared.slice(0, 20).map((k) => '#' + k).join(' ') || 'none'}`);
  if (colors.cross.length) { L.push('', '**Near-duplicates across repos** (RGB distance ≤ 10, grays left out; ≥ 2 uses each unless almost equal — likely the same brand color drifting):'); for (const c of colors.cross) L.push(`- ${c.ra} #${c.a}×${c.na} (\`${c.wa}\`) ↔ ${c.rb} #${c.b}×${c.nb} (\`${c.wb}\`)`); }
  if (colors.within.length) { L.push('', '**Near-duplicates inside a repo** (≥ 2 uses each unless almost equal):'); for (const c of colors.within) L.push(`- ${c.repo}: #${c.a}×${c.na} (\`${c.wa}\`) ↔ #${c.b}×${c.nb} (\`${c.wb}\`)`); }
  L.push('');
  // vocabulary
  if (vocab.length) {
    L.push('## Folder vocabulary', '', `| concept | ${names.map(esc).join(' | ')} | flag |\n|---|${names.map(() => '---').join('|')}|---|`);
    for (const r of vocab) L.push(`| ${r.concept} | ${r.cells.map((c) => c.join(', ') || '—').join(' | ')} | ${r.flag} |`);
    L.push('');
  }
  // git detail
  L.push('## Git details', '');
  for (const R of repos) {
    L.push(`- **${R.name}**: types ${top(R.git.types, 10).map(([k, v]) => `${k} ${v}`).join(', ') || '—'} · scopes ${top(R.git.scopes, 6).map(([k, v]) => `${k} ${v}`).join(', ') || '—'} · first words ${top(R.git.firstWords, 8).map(([k, v]) => `${k} ${v}`).join(', ') || '—'} · median subject ${median(R.git.lengths)} chars · branch prefixes ${top(R.git.branchPrefixes, 6).map(([k, v]) => `${k}/ ${v}`).join(', ') || '—'} · ticket projects ${top(R.git.keyProjects, 4).map(([k]) => k).join(', ') || '—'}`);
  }
  L.push('');
  if (repos.some((R) => R.pr.source)) {
    L.push('## PR details', '');
    for (const R of repos) {
      if (!R.pr.source) { L.push(`- **${R.name}**: not read`); continue; }
      L.push(`- **${R.name}**: headings used (PRs) ${top(R.pr.headings, 8).map(([k, v]) => `"${k}" ${v}`).join(', ') || 'none'} · template sections ${R.pr.templateHeadings.map((h) => `"${h}"`).join(', ') || 'no template'} · labels ${top(R.pr.labels, 6).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'} · median body ${median(R.pr.bodyLengths)} chars`);
    }
    L.push('');
  }
  // tooling
  L.push('## Tooling and repo files', '', head);
  const keys = [...new Set(repos.flatMap((R) => Object.keys(R.tooling)))];
  for (const k of keys) {
    const vals = repos.map((R) => R.tooling[k] || '—');
    const norm = vals.map((v) => v.replace(/\b\d+(\.\d+)*\b/g, '#').replace(/[^\s:]*\//g, ''));
    L.push(`| ${esc(k)} | ${vals.map(esc).join(' | ')} | ${new Set(norm).size > 1 ? '≠' : ''} |`);
  }
  L.push('');
  L.push('## Counts', '', head);
  for (const k of Object.keys(repos[0].info)) L.push(`| ${esc(k)} | ${repos.map((R) => R.info[k]).join(' | ')} | |`);
  L.push('');
  return L.join('\n');
}

// ---------------------------------------------------------------- main
const repos = opt.repos.map((r) => { process.stderr.write(`scanning ${r}…\n`); return scanRepo(r); });
const seen = {};
for (const R of repos) { if (seen[R.name]) R.name = `${path.basename(path.dirname(R.path))}/${R.name}`; seen[R.name] = true; }
const internal = internalDomains(repos);
for (const R of repos) classifyLinks(R, internal.list);
const colors = colorFacts(repos);
const vocab = vocabulary(repos);
fs.mkdirSync(opt.out, { recursive: true });
fs.writeFileSync(path.join(opt.out, 'matrix.md'), render(repos, internal, colors, vocab));
const facts = repos.map((R) => ({ name: R.name, path: R.path, defaultBranch: R.defaultBranch, files: { total: R.filesTotal, scanned: R.filesScanned }, notes: R.notes, dims: R.dims, tooling: R.tooling, info: R.info, git: { ...R.git, lengths: undefined, medianSubject: median(R.git.lengths) }, pr: { ...R.pr, bodyLengths: undefined }, linkComponents: R.linkComps, linkDefinitions: R.linkDefs, domains: R.domains, palette: R.palette, dirNames: R.dirNames }));
fs.writeFileSync(path.join(opt.out, 'facts.json'), JSON.stringify({ generated: new Date().toISOString(), internal, colors, vocabulary: vocab, repos: facts }, null, 1));
console.log(`matrix: ${path.join(opt.out, 'matrix.md')}`);
console.log(`facts:  ${path.join(opt.out, 'facts.json')}`);

#!/usr/bin/env node
'use strict';
/*
 * versions.cjs — Node/toolchain facts of the project and the current Amplitude packages.
 * Reads the registry with the project's own npm config (`npm view`), so a private registry works.
 *
 *   node versions.cjs --project <dir> --out <dir> [--packages a,b]
 *        [--probe a,b]   also install these packages in a temp folder (never in the project, scripts
 *                        off) and read what `npm view` cannot tell: the `engines` of the whole tree and
 *                        whether the shipped code uses syntax that old bundlers cannot parse
 *
 * Writes <out>/versions.md.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const opt = { packages: ['@amplitude/analytics-browser', '@amplitude/unified', '@amplitude/experiment-js-client', '@amplitude/analytics-node', '@amplitude/experiment-node-server', '@amplitude/plugin-session-replay-browser', '@amplitude/analytics-react-native', '@amplitude/experiment-react-native-client'], probe: [] };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--project') opt.project = argv[++i];
  else if (argv[i] === '--out') opt.out = argv[++i];
  else if (argv[i] === '--packages') opt.packages = argv[++i].split(',').filter(Boolean);
  else if (argv[i] === '--probe') opt.probe = argv[++i].split(',').filter(Boolean);
  else { console.error(`unknown option ${argv[i]}`); process.exit(1); }
}
if (!opt.project || !opt.out) { console.error('usage: node versions.cjs --project <dir> --out <dir> [--packages a,b] [--probe a,b]'); process.exit(1); }
const ROOT = path.resolve(opt.project);
const read = (f) => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch { return null; } };
const run = (cmd, args, cwd, timeout) => new Promise((ok) => execFile(cmd, args, { cwd, timeout, maxBuffer: 1 << 26 }, (e, out, err) => ok({ ok: !e, out: String(out), err: String(err || (e && e.message) || '') })));

// ---------------------------------------------------------------- Node pins
const pins = [['this shell', process.version]];
for (const f of ['.nvmrc', '.node-version']) { const t = read(f); if (t) pins.push([f, t.trim()]); }
const tools = read('.tool-versions'); if (tools) { const m = tools.match(/^nodejs?\s+(\S+)/m); if (m) pins.push(['.tool-versions', m[1]]); }
let pkg = {}; try { pkg = JSON.parse(read('package.json')) || {}; } catch { /* no root package.json */ }
if (pkg.engines && pkg.engines.node) pins.push(['package.json engines', pkg.engines.node]);
if (pkg.volta && pkg.volta.node) pins.push(['package.json volta', pkg.volta.node]);
for (const f of fs.readdirSync(ROOT).filter((x) => /^Dockerfile|\.dockerfile$/i.test(x))) for (const m of (read(f) || '').matchAll(/^FROM\s+\S*node:(\S+)/gim)) pins.push([f, m[1]]);
const ciFiles = ['.gitlab-ci.yml', 'azure-pipelines.yml', 'bitbucket-pipelines.yml', '.circleci/config.yml'];
try { ciFiles.push(...fs.readdirSync(path.join(ROOT, '.github/workflows')).map((x) => `.github/workflows/${x}`)); } catch { /* no workflows */ }
for (const f of ciFiles) for (const m of (read(f) || '').matchAll(/(?:node-version|versionSpec)\s*:\s*(\[[^\]]*\]|[^\s#]+)|image:\s*\S*node:(\S+)/g)) pins.push([f, m[1] || m[2]]);
const lock = ['pnpm-lock.yaml', 'yarn.lock', 'package-lock.json', 'bun.lockb', 'bun.lock'].filter((f) => fs.existsSync(path.join(ROOT, f)));

(async () => {
  const view = await Promise.all(opt.packages.map(async (name) => {
    const r = await run('npm', ['view', name, 'name', 'version', 'engines', 'peerDependencies', 'deprecated', '--json'], ROOT, 25000);
    try { const j = JSON.parse(r.out); return { name, ...(Array.isArray(j) ? j[j.length - 1] : j) }; } catch { return { name, error: r.err.split('\n')[0] || 'no answer' }; }
  }));

  let probe = '';
  if (opt.probe.length) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amplitude-probe-'));
    try {
      fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"probe","private":true}');
      const rc = path.join(ROOT, '.npmrc'); // private registry settings; removed with the folder
      if (fs.existsSync(rc)) fs.copyFileSync(rc, path.join(dir, '.npmrc'));
      const r = await run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', ...opt.probe], dir, 50000);
      if (!r.ok) probe = `Probe install failed: ${r.err.split('\n').slice(0, 2).join(' ')}\n`;
      else {
        const engines = [], modern = {};
        (function walk(d) {
          for (const e of fs.readdirSync(d)) {
            if (e.startsWith('.')) continue;
            const p = path.join(d, e);
            if (e[0] === '@') { walk(p); continue; }
            const j = path.join(p, 'package.json');
            if (!fs.existsSync(j)) continue;
            const k = JSON.parse(fs.readFileSync(j, 'utf8'));
            if (k.engines && k.engines.node) engines.push(`${k.name}@${k.version} → ${k.engines.node}`);
            const entry = [k.module, k.main].find((x) => typeof x === 'string' && fs.existsSync(path.join(p, x)));
            if (entry) {
              const base = path.join(p, path.dirname(entry));
              (function js(x) {
                for (const n of fs.readdirSync(x, { withFileTypes: true })) {
                  const y = path.join(x, n.name);
                  if (n.isDirectory()) { if (n.name !== 'node_modules' && n.name !== 'scripts') js(y); }
                  else if (/\.m?js$/.test(n.name) && !/\.min\.js$/.test(n.name)) {
                    // strings and comments are dropped so that text about the syntax does not count
                    const t = fs.readFileSync(y, 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '').replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, "''");
                    if (/[\w)\]]\?\.[A-Za-z_$[(]|[\w)\]]\s*\?\?=?\s*[\w('"[{]/.test(t)) modern[k.name] = (modern[k.name] || 0) + 1;
                  }
                }
              })(base);
            }
            if (fs.existsSync(path.join(p, 'node_modules'))) walk(path.join(p, 'node_modules'));
          }
        })(path.join(dir, 'node_modules'));
        probe = `Installed in a temp folder: ${opt.probe.join(', ')}\n\n- \`engines.node\` in the tree: ${engines.join('; ') || 'none declared'}\n- Packages whose entry folder has files with \`?.\` or \`??\` (webpack 4 cannot parse them untranspiled): ${Object.entries(modern).map(([k, n]) => `${k} (${n} files)`).join(', ') || 'none'}. A hit is a hint: confirm it with a real build.\n`;
      }
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }

  const md = `# Versions — ${path.basename(ROOT)}

## Node in the project
| Source | Version |
|---|---|
${pins.map((p) => `| ${p[0]} | ${p[1]} |`).join('\n')}

Lockfile: ${lock.join(', ') || 'none at the root'} · packageManager: ${pkg.packageManager || 'not set'}

## Amplitude packages today
| Package | Latest | engines.node | Peers | Note |
|---|---|---|---|---|
${view.map((v) => `| ${v.name} | ${v.version || '—'} | ${(v.engines && v.engines.node) || 'not declared'} | ${v.peerDependencies ? Object.entries(v.peerDependencies).map(([k, x]) => `${k} ${x}`).join(', ') : 'none'} | ${v.deprecated ? `DEPRECATED: ${v.deprecated}` : v.error ? `registry: ${v.error}` : ''} |`).join('\n')}

${probe ? `## Probe\n${probe}` : ''}`;
  fs.mkdirSync(opt.out, { recursive: true });
  fs.writeFileSync(path.join(opt.out, 'versions.md'), md);
  console.log(`${path.join(opt.out, 'versions.md')}: ${view.filter((v) => v.version).length}/${view.length} packages read, Node pins: ${pins.map((p) => p.join(' ')).join(' · ')}`);
})();

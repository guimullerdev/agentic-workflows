#!/usr/bin/env node
// session-digest.cjs: compact digests of the Claude desktop app's Code sessions, for the history file.
// Read-only on the app's data. No dependencies.
//
//   node session-digest.cjs [--index <history>/.sessions.json] [--project <name>] [--cwd <path>]
//                           [--inactive-days N] [--include-archived] [--all] [--limit N] [--out <file>]
//   node session-digest.cjs --list-projects [--index …] [same filters]
//   node session-digest.cjs --mark <id,id,…> --file <project.md> --index <history>/.sessions.json
//
// Sources (best effort; the app's own layout, not a public API):
//   session records  <app data>/claude-code-sessions/**/local_*.json  (title, cwd, PRs, branches, status)
//   transcripts      ~/.claude/projects/*/<cliSessionId>.jsonl         (prompts, last answer, files, commits)
// A session whose transcript is gone (Claude Code deletes old ones, see cleanupPeriodDays) still gets
// a digest from its record.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : def;
};
const flag = (name) => args.includes(name);
if (flag('-h') || flag('--help')) {
  console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 16).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
  process.exit(0);
}

const HOME = os.homedir();
function appDataDir() {
  if (opt('--sessions-dir')) return opt('--sessions-dir');
  const base =
    process.platform === 'darwin' ? path.join(HOME, 'Library', 'Application Support', 'Claude')
    : process.platform === 'win32' ? path.join(process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming'), 'Claude')
    : path.join(process.env.XDG_CONFIG_HOME || path.join(HOME, '.config'), 'Claude');
  return path.join(base, 'claude-code-sessions');
}
const SESSIONS_DIR = appDataDir();
const PROJECTS_DIR = opt('--projects-dir', path.join(process.env.CLAUDE_CONFIG_DIR || path.join(HOME, '.claude'), 'projects'));
const INDEX = opt('--index', path.join(process.env.CLAUDE_HISTORY_DIR || path.join(HOME, 'Documents', 'claude-history'), '.sessions.json'));

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function walk(dir, test, out = [], depth = 0) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() && depth < 6) walk(p, test, out, depth + 1);
    else if (e.isFile() && test(e.name)) out.push(p);
  }
  return out;
}

// --- mark mode: record sessions as written to the history ----------------------------------------
if (opt('--mark')) {
  const file = opt('--file');
  if (!file) { console.error('--mark needs --file <project.md>'); process.exit(2); }
  const index = readJson(INDEX, { sessions: {} });
  index.sessions = index.sessions || {};
  const now = new Date().toISOString();
  const ids = opt('--mark').split(',').map((s) => s.trim()).filter(Boolean);
  for (const id of ids) index.sessions[id] = { file: path.basename(file), recordedAt: now };
  fs.mkdirSync(path.dirname(INDEX), { recursive: true });
  const tmp = INDEX + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(index, null, 2) + '\n');
  fs.renameSync(tmp, INDEX);
  console.log(`marked ${ids.length} session(s) in ${INDEX}`);
  process.exit(0);
}

// --- helpers -------------------------------------------------------------------------------------
const SECRET_PATTERNS = [
  /\b(sk-(?:ant-)?[A-Za-z0-9_-]{16,})/g, /\b(gh[pousr]_[A-Za-z0-9]{20,})/g, /\b(github_pat_[A-Za-z0-9_]{20,})/g,
  /\b(xox[abprs]-[A-Za-z0-9-]{10,})/g, /\b(AKIA[0-9A-Z]{16})\b/g, /\b(AIza[0-9A-Za-z_-]{30,})/g,
  /\b(eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/g,
  /((?:password|passwd|secret|token|api[_-]?key)\s*[=:]\s*)("[^"]+"|'[^']+'|\S+)/gi,
];
function redact(s) {
  let out = s;
  for (const re of SECRET_PATTERNS) out = out.replace(re, (m, a, b) => (b !== undefined && /[=:]\s*$/.test(a) ? a + '[redacted]' : '[redacted]'));
  return out;
}
function clip(s, n) {
  const t = redact(String(s || '').replace(/\s+/g, ' ').trim());
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}
const iso = (ms) => (typeof ms === 'number' && ms > 0 ? new Date(ms).toISOString() : null);

function projectOf(rec) {
  const a = (rec.gitAnchors || [])[0];
  if (a && a.commonDir && /[\\/]\.git[\\/]?$/.test(a.commonDir)) return path.basename(path.dirname(a.commonDir));
  if (a && a.gitRoot) return path.basename(a.gitRoot);
  return path.basename(rec.originCwd || rec.cwd || 'unknown');
}

// What a user prompt says, minus wrappers the app adds (shell runs, command outputs, reminders).
function promptText(content) {
  let text = '';
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content)) {
    if (content.some((b) => b && b.type === 'tool_result')) return '';
    text = content.filter((b) => b && b.type === 'text').map((b) => b.text).join(' ');
  }
  text = text.trim();
  if (!text) return '';
  const cmd = text.match(/<command-name>([^<]+)<\/command-name>/);
  if (cmd) {
    const a = text.match(/<command-args>([\s\S]*?)<\/command-args>/);
    return `${cmd[1].trim()} ${a ? a[1].trim() : ''}`.trim();
  }
  if (/^<(bash-input|bash-stdout|bash-stderr|local-command-stdout|local-command-caveat|system-reminder|task-notification|side-sessions-event|ci-monitor-event)/.test(text)) return '';
  const wrapped = text.match(/^<([a-z-]+-command)>/);
  if (wrapped) return `[${wrapped[1]}]`;
  if (/^\[Request interrupted by user/.test(text)) return '';
  return text
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
    .replace(/<pasted_content[^>]*>/g, '[pasted] ')
    .replace(/<\/pasted_content[^>]*>/g, '')
    .trim();
}

function digestTranscript(file, cwd) {
  const d = { prompts: [], lastAnswer: '', files: [], commits: [], prLinks: [] };
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const files = new Set();
  const prLinks = new Set();
  for (const line of raw.split('\n')) {
    if (!line || line[0] !== '{') continue;
    let r;
    try { r = JSON.parse(line); } catch { continue; }
    if (r.isSidechain) continue;
    if (r.type === 'pr-link' && r.prUrl) prLinks.add(r.prUrl);
    if (r.type === 'user' && !r.isMeta && r.message) {
      const t = promptText(r.message.content);
      if (t) d.prompts.push(t);
    }
    if (r.type === 'assistant' && r.message && Array.isArray(r.message.content)) {
      const text = r.message.content.filter((b) => b.type === 'text').map((b) => b.text).join(' ').trim();
      if (text) d.lastAnswer = text;
      for (const b of r.message.content) {
        if (b.type !== 'tool_use' || !b.input) continue;
        if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(b.name) && b.input.file_path) {
          const fp = String(b.input.file_path);
          files.add(cwd && fp.startsWith(cwd + path.sep) ? fp.slice(cwd.length + 1) : fp);
        }
        if (b.name === 'Bash' && typeof b.input.command === 'string' && /\bgit\s+commit\b/.test(b.input.command)) {
          const m = b.input.command.match(/-m\s+(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|\$\(cat <<'?EOF'?\n([^\n]*))/);
          if (m) d.commits.push(clip(m[1] || m[2] || m[3], 100));
        }
      }
    }
  }
  const p = d.prompts;
  d.promptCount = p.length;
  d.prompts = (p.length <= 5 ? p : [...p.slice(0, 3), '…', ...p.slice(-2)]).map((t) => (t === '…' ? t : clip(t, 300)));
  d.lastAnswer = clip(d.lastAnswer, 600);
  d.files = [...files].slice(0, 12);
  d.filesTotal = files.size;
  d.commits = [...new Set(d.commits)].slice(0, 8);
  d.prLinks = [...prLinks];
  return d;
}

// --- collect -------------------------------------------------------------------------------------
if (!fs.existsSync(SESSIONS_DIR)) {
  console.error(`no session records at ${SESSIONS_DIR} (not the desktop app, or its layout changed): use list_sessions/list_events instead`);
  process.exit(3);
}
const transcripts = new Map();
for (const f of walk(PROJECTS_DIR, (n) => n.endsWith('.jsonl'))) {
  if (f.includes(`${path.sep}subagents${path.sep}`)) continue;
  transcripts.set(path.basename(f, '.jsonl'), f);
}
const index = readJson(INDEX, { sessions: {} });
const recorded = (index && index.sessions) || {};
const inactiveDays = Number(opt('--inactive-days', '0'));
const cutoff = Date.now() - inactiveDays * 86400000;
const onlyProject = opt('--project');
const onlyCwd = opt('--cwd') ? path.resolve(opt('--cwd')) : null;

let rows = [];
for (const f of walk(SESSIONS_DIR, (n) => /^local_.*\.json$/.test(n))) {
  const rec = readJson(f, null);
  if (!rec || !rec.sessionId) continue;
  if (rec.isArchived && !flag('--include-archived')) continue;
  if (recorded[rec.sessionId] && !flag('--all')) continue;
  if ((rec.lastActivityAt || 0) > cutoff) continue;
  const project = projectOf(rec);
  if (onlyProject && project !== onlyProject) continue;
  const cwd = rec.originCwd || rec.cwd || '';
  if (onlyCwd && !(cwd === onlyCwd || cwd.startsWith(onlyCwd + path.sep))) continue;
  rows.push({ rec, project, cwd });
}
rows.sort((a, b) => (a.rec.lastActivityAt || 0) - (b.rec.lastActivityAt || 0));

if (flag('--list-projects')) {
  const by = {};
  for (const { project, rec } of rows) {
    by[project] = by[project] || { project, sessions: 0, first: rec.createdAt, last: rec.lastActivityAt };
    by[project].sessions++;
    by[project].first = Math.min(by[project].first || Infinity, rec.createdAt || Infinity);
    by[project].last = Math.max(by[project].last || 0, rec.lastActivityAt || 0);
  }
  const list = Object.values(by).sort((a, b) => b.sessions - a.sessions)
    .map((p) => ({ ...p, first: iso(p.first), last: iso(p.last) }));
  console.log(JSON.stringify({ sessionsDir: SESSIONS_DIR, index: INDEX, pending: rows.length, projects: list }, null, 2));
  process.exit(0);
}

const limit = Number(opt('--limit', '0'));
if (limit > 0) rows = rows.slice(0, limit);
const out = rows.map(({ rec, project, cwd }) => {
  const ids = [...new Set([rec.cliSessionId, rec.lastAssistantCliSessionId].filter(Boolean))];
  const tFiles = ids.map((id) => transcripts.get(id)).filter(Boolean);
  const t = tFiles.length ? digestTranscript(tFiles[tFiles.length - 1], cwd) : null;
  const pts = rec.postTurnSummary || {};
  const prs = (rec.prs || []).map((p) => ({ number: p.prNumber, url: p.url, state: p.state, branch: p.branch, base: p.baseRef, own: p.own }));
  for (const url of (t && t.prLinks) || []) if (!prs.some((p) => p.url === url)) prs.push({ url, state: 'unknown' });
  return {
    sessionId: rec.sessionId,
    title: rec.title || '(untitled)',
    project,
    cwd,
    createdAt: iso(rec.createdAt),
    lastActivityAt: iso(rec.lastActivityAt),
    archived: !!rec.isArchived,
    turns: rec.completedTurns || 0,
    status: clip(pts.status_detail || '', 200),
    statusCategory: pts.status_category || '',
    needsAction: clip(pts.needs_action || '', 200),
    prs,
    branches: (rec.writtenBranches || []).map((b) => String(b).split('\u0000').pop()),
    transcript: tFiles[tFiles.length - 1] || null,
    ...(t ? { prompts: t.prompts, promptCount: t.promptCount, lastAnswer: t.lastAnswer, files: t.files, filesTotal: t.filesTotal, commits: t.commits }
      : { prompts: [], note: 'transcript not found (deleted or moved); digest from the session record only' }),
  };
});

const json = JSON.stringify(out, null, 1);
if (opt('--out')) {
  fs.mkdirSync(path.dirname(path.resolve(opt('--out'))), { recursive: true });
  fs.writeFileSync(opt('--out'), json + '\n');
  console.log(`${out.length} digest(s) → ${opt('--out')}`);
} else console.log(json);

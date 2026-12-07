# Subagents

Optional: use them when the runtime offers read-only subagents on a small, cheap model; otherwise
do the same work inline. Both are read-only. Pass paths, never the conversation. Each writes its
full findings to `.frontend-audit/agents/<id>.md` and returns the block below (≤ ~20 lines,
blockers first).

## F1 — patterns (read-only, small model)

```text
Read-only. Front-end app: <APP>. Scan summary: <W>/scan/fe-scan.md (read it first).
Find, citing one real file each (path, plus line where useful):
1. A representative screen (route-level component) and where it is registered (routes file:line,
   menu/navigation file).
2. A list or detail screen that handles loading, empty and error states (or say none does).
3. A form with validation and how server errors are shown.
4. The API client: where the base URL and auth header are set, one client function, and how a
   screen reaches it (direct call, thunk/saga, hook, query).
5. Where shared state lives and one example of reading/writing it.
6. A test that renders a screen or component with the API mocked; the one-file test command
   (from package.json scripts and the runner).
7. Where UI texts live (i18n messages) and the theme/tokens file, if any.
8. The path of the last screen added: `git -C <APP> log --diff-filter=A --name-only --format= -n 40 -- '*.js' '*.jsx' '*.ts' '*.tsx'`
   and pick the newest route-level file; list the files that came in the same commit.
9. Conflicts: two libraries or styles for the same job (state, tests, styling, forms) and which one
   the newest files use.
Do not read node_modules, build output or lockfiles. Do not print .env or .npmrc contents.
Write details to <W>/agents/F1.md. Return only the block below.
```

Return block:

```text
status: ok | failed | blocked
screen: <file> (route <file:line>, menu <file>)
states-example: <file | none>
form: <file>
api: client <file:line> · auth <file:line> · call path <screen → … → client fn>
state: <file> (<lib>)
test: <file> · one-file command: <cmd>
texts/theme: <file> / <file>
last-screen-commit: <files>
conflicts: <lib A vs lib B — newest files use X>   (omit if none)
details: <W>/agents/F1.md
```

## F2 — consumers (read-only, small model)

```text
Read-only. Front-end app: <APP>. Endpoint literals already found: <W>/scan/fe-scan.json → api.endpoints.
For each item below, find where the front end uses it today: client function (file:line), the
screens that call that function, and the tests that cover them. Paths may be built from
variables: grep the API client files and the resource name too, not only the literal path.
Items (from the task, plan or ticket): <list: METHOD /path, field names, enum values, error codes, permissions>
Write details to <W>/agents/F2.md. Return only the block below.
```

Return block:

```text
status: ok | failed | blocked
<item>: used | not used | unclear — <client file:line> → <screens> · tests <files | none>
... one line per item
details: <W>/agents/F2.md
```

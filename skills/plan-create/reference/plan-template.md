# Plan — <project name>

> Goal: <one sentence with the observable result>
> Out of scope: <what is explicitly not included>

## Phase 1 — <short title>

- **Goal:** what this phase delivers.
- **Jira:** `PROJ-124` (optional; filled in by `jira-plan`)
- **Depends on:** — (or `Phase N`)
- **Scope:** 2 to 5 bullets of what will be done.
- **UI:** screens/routes this phase adds or changes (e.g. `/rentals/:id` details page — new),
  or `none — <reason>` (e.g. `none — batch job, no screen consumes it`). Never left out: a done
  criterion the user can see means a front-end task.
- **Out of scope:** what is left for another phase (prevents the agent from expanding on its own).
- **Likely files:** `src/...`, `src/...`
- **Done criteria:** verifiable command or behavior. E.g.: `pnpm test
  src/auth` green and `POST /login` returns 401 with a wrong password.
- **Risk:** what can go wrong / needs a human decision.
- [ ] done

## Phase 2 — <short title>

...

## Open questions

- <decision that depends on the user and blocks some phase>

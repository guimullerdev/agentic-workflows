# Templates

Write in the user's language. Drop sections that do not apply, and say why in one line. Tables over prose.

## `assessment.md`
````markdown
# Heap + Optimizely → Amplitude: <project>
<date> · commit <sha> · docs and versions checked on <date>

## 1. Summary
Verdict: ready | ready with conditions | blocked. Effort: S/M/L per area, with the reason.
3–5 lines: what exists today, what changes, the main risk, what is needed from the user.

## 2. How it works today
```mermaid
flowchart LR
  subgraph app["Application"]
    ui["Pages and forms"] --> w["trackEvent()<br/>src/lib/analytics.ts"]
    ui -. "direct calls (3)" .-> heap
  end
  w --> heap["Heap"]
  w --> opt["Optimizely"]
  heap -. "autocapture: clicks, pages, forms" .- ui
```
Tools and versions · where each is loaded · wrappers · consent · who else reads them.

## 3. What is captured
### 3.1 Events — | Event | Trigger | Properties | Personal data | Where |
### 3.2 Autocapture — what Heap collects with no code, per page group
### 3.3 Identity and user properties — | Call | Value | Problem | Where |
### 3.4 Experiments and flags — | Key | Type | State in code | Where |
### 3.5 Sent to our own servers — ids, variants, headers, `dataLayer`
### 3.6 Not visible in the code — what to export or ask, and from whom

## 4. Pages and journeys
| Journey | Pages | Business question | Today | Gap | Proposed events |

## 5. Versions and compatibility
| Item | Project | Amplitude needs | Status | Evidence |
(Node local/CI/Docker, bundler, TypeScript, framework, browsers, CSP, registry.) Package chosen, and why.

## 6. Risks
| # | Risk | Evidence | Impact | Likelihood | Action | When |
Then: checklist items that are unknown, with who can answer.

## 7. Recommended target
```mermaid
flowchart LR
  ui["Pages and forms"] --> track["track() / identifyUser()"]
  consent["Consent"] --> init["initAnalytics()"]
  subgraph wrapper["Analytics wrapper"]
    track --> catalog["Catalog<br/>allowlist"] --> filter["Personal-data filter"]
    init --> filter
  end
  filter --> amp["Amplitude Analytics"]
  exp["getVariant()"] --> ampexp["Amplitude Experiment"]
  ampexp -- "exposure" --> filter
```
```mermaid
sequenceDiagram
  participant U as User
  participant A as App
  participant W as Wrapper
  participant P as Amplitude
  U->>A: accepts cookies
  A->>W: initAnalytics()
  U->>A: signs in
  A->>W: identifyUser(internalId)
  W->>P: allowed properties only
  U->>A: signs out
  A->>W: resetUser()
```
Wrapper: needed or not, and why. Adapt every diagram to what was found.

## 8. Next step
Pending decisions (`decisions.md`) and what to export from Heap and Optimizely.
````

## `decisions.md`
````markdown
# What may be captured
`pending` = not sent. Answer here or in the chat: `allow`, `mask`, `derive`, `pseudonymize`, `drop`.

| Id | Field | Class | Where it appears | Sent today to | Recommendation (alternative) | Decision | Scope | Date / who |
|---|---|---|---|---|---|---|---|---|
| D-001 | CPF | government_id | sign-up form, `/customer/:cpf` | Heap (user property) | drop (`documentProvided`) | pending | | |

## Other decisions
| Id | Question | Recommendation | Decision |
|---|---|---|---|
| Q-01 | US or EU region? | | pending |
| Q-02 | Click autocapture, as in Heap? | | pending |
| Q-03 | Session Replay? Which masking level? | | pending |
| Q-04 | Heap history: import, keep read-only, or leave? | | pending |
| Q-05 | Days running in parallel, and tolerance | | pending |
````

## `tracking-plan.md`
```markdown
## Conventions — name format, language, who approves a new event
## Events — | Event | When it fires | Properties (type, example) | Replaces | Action | Source |
## User properties — | Property | Type | Source | Decision |
## Identity — which id, when it is set, when it is reset
## Experiments — | Key | Web or Feature | Fallback | Exposure when | Replaces |
## Not captured — field and decision id
```

## `architecture.md`
```markdown
## Files and responsibilities (with a Mermaid diagram)
## Public API of the wrapper
## SDK settings, and why
## Privacy layers for this project
## Environment variables, CSP, consent
## Tests
## Coexistence, parity, rollback
## Phases — scope, files, done criteria, how to revert
```

# Report template

Write `$W/report.md` like this, in the language the user asked in. Keep it scannable: tables,
one-line items, examples as `repo: file:line` (or a commit hash, PR number or branch name). No pasted
code.

````markdown
# Consistency across <A> · <B> · <C>

<date> · local clones, last commit: A <date> · B <date> · C <date> · PRs: last <n> merged per repo
(or: not read, <reason>) · company domains: <list> (given | guessed)

## Summary
- <N> divergences: <X> high · <Y> medium · <Z> low.
- Biggest: <D1 in one line> · <D2> · <D3>.
- Already aligned: <areas, comma-separated>.

## Divergences

### D1. <short title> · high
| | A | B | C |
|---|---|---|---|
| today | same tab 100% (12) | new tab 67% (3) | new tab 100% (4) |

**Standard:** <the rule in one sentence>.
**Why:** <safety | user's choice | written in B's CONTRIBUTING | majority, 2 of 3>.
**Fix:** A: 12 links (`src/Footer.jsx:4`, `src/Nav.jsx:9`, …) · B: 1 link (`src/ui/Nav.tsx:6`) · C: nothing.
**Enforce:** <helper or component, lint rule, config, template>. (Omit when nothing enforces it.)

### D2. …
(High first, then medium, then low. Put the low formatting items together in one divergence,
"Formatting", one table row each.)

## Open questions
- **Q1. <decision>** — (a) <option>: changes A n files, B n · (b) <option>: changes C n files.
  Recommendation, if any, and why.

## Proposed shared standard
Ready to paste as `STANDARDS.md`, or as a `## Conventions` section in each repo's CONTRIBUTING or CLAUDE.md:
- Links: …
- HTML: …
- Colors: …
- Naming and layout: …
- Formatting: …
- Commits: …
- Branches: …
- Pull requests: … (sections of the shared template, its language)
- Tooling: …

For repos that use this kit's `pr-create` and `run-phase`, the matching block (fields as in
`pr-create`'s git-conventions reference):
```markdown
## Git conventions
- Branch: {type}/{key}-{slug}
- PR title: {key} {type}: {summary}
```

## Already aligned
- <area>: <what every repo already does the same way>.

## Limits
- <PRs not read and why · clones not fetched · company domains guessed · paths excluded · rows
  dropped as false positives, and why · areas not compared because the repos differ>.
````

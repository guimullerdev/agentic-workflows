# Dimensions

What each matrix row measures, where it misleads, its impact and how to enforce a standard.

Impact:
- **high**: users see it, it is a security or accessibility gap, or it breaks a rule a repo wrote down;
- **medium**: it costs whoever reads, reviews or navigates the code (commits, PRs, branches, names, folders);
- **low**: a formatter or linter fixes it in one command.

Cells show the dominant value, its share and the sample size. `≠` = repos disagree, `~` = a repo is
mixed (dominant under 80%), `·` = fewer than 5 samples (shown, never flagged).

## Links (high)
Scope: `<a>`, router links and `*Link` components in product files. Root `docs/` and `examples/`,
tests, stories, mocks and fixtures are skipped.

Classes:
- app route: relative path, or a router `to` / `routerLink`;
- company site: absolute URL on a company domain (guessed, or given with `--internal`);
- external: any other absolute URL.

`mailto:`, `tel:`, `#`, `javascript:` and dynamic `href={url}` go to "other hrefs" and never into the
tab rows.

- **Open in.** `target="_blank"` or a named window = new tab; no target or `_self` = same tab;
  `target={cond ? '_blank' : …}` = decided per link (usually a helper that checks the host: read it).
  A custom `*Link` with no `target` is resolved from its definition in the repo (`sets _blank` or
  `no _blank`); if no definition is found it counts as unknown and is left out.
- False positives: create-x-app starter pages (links to Vercel, Next, Vite docs), generated HTML
  reports, email templates. Many dynamic hrefs hide links: open the components that build them.
- Typical standard: app routes in the same tab, external sites in a new tab. Company sites are the
  usual open question. Same tab fits a site that is part of the same journey (SSO portal, same app
  family); a new tab fits a different tool. Keep the rule in one place (`<ExternalLink>` or an
  `isExternal(url)` helper), so a later change touches one file.
- **rel on new tabs**: recommend `noopener noreferrer`. Current browsers imply `noopener` for
  `_blank`, but older browsers and some webviews do not, and `noreferrer` also hides the referrer.
  Enforce with `react/jsx-no-target-blank` (eslint-plugin-react).
- **Element for app routes**: `<a href="/x">` in an app with a client router reloads the page and
  drops state. Mixed use inside one repo that has a router is a bug, not a style.

## HTML (high: accessibility)
- **alt**: `alt=""` is right for decorative images; a missing alt is the gap. Enforce with
  `jsx-a11y/alt-text`.
- **button type**: a `<button>` without `type` submits the form around it. It only bites inside forms,
  but the habit costs nothing. Enforce with `react/button-has-type`.
- The counts at the end of the matrix (inline styles, `window.open`, `!important`) are context for the
  report, not divergences by themselves.

## Colors (high for brand drift, low for notation)
Scope: hex, `rgb()`/`rgba()` and `hsl()` in style files, style blocks, CSS-in-JS and quoted strings.
Selectors (`#id`), anchors, `url(#…)` and comments are skipped.

- **Format, hex case, hex length**: notation (low). Standard: whatever a tool enforces. Use
  `color-hex-length` (stylelint) for length; for case, the formatter or a stylelint plugin.
- **Where literals live**: "token/variable definition" = CSS custom property, Sass or Less variable,
  or a theme/tokens file; "inline literal" = anywhere else. A repo that has tokens but many inline
  literals is drifting (medium). Enforce with stylelint `color-no-hex` outside the token files.
- **Palette**: near-duplicates across repos (chromatic, RGB distance ≤ 10) are the strongest sign of
  brand drift (high). Open both examples and confirm they play the same role (primary, link, error).
  Then pick the one from the design system or token file, or the most used, and list where the other
  appears. Near-duplicates inside one repo (`#333` and `#343434`) are cleanup (low to medium).
- False positives: chart palettes, third-party themes copied into the repo, test fixtures.

## Naming and layout (medium)
- **File and folder case**: a single lower-case word says nothing and is not counted. Component files
  in PascalCase vs kebab-case is the usual split; with no majority, follow the framework's own docs or
  generator. PascalCase folders under `components/` (one folder per component) are a pattern, not noise.
- **Test suffix and location**: `.test` vs `.spec`; next to the code vs `__tests__` vs a tests folder.
  End-to-end suites usually live apart: compare unit tests with unit tests.
- **Styling**: CSS modules, Sass, plain CSS, CSS-in-JS, Tailwind classes. A different approach is a
  stack decision, not a quick fix: report it, and recommend a change only when one repo mixes several.
- **Folder vocabulary**: one concept, different words (utils vs helpers vs lib, services vs api,
  pages vs views). An IDE renames them cheaply, but imports move: medium.

## Formatting (low)
Observed per JS/TS file: indentation, and quotes and semicolons on import lines. A Prettier config
shared by every repo ends the discussion: recommend the settings the majority already follows, plus an
`.editorconfig`.

## Commits (medium)
- **Format**: conventional (`type(scope): description` with a known type), ticket first
  (`ABC-123 description`), area prefix (`webserver: description`), gitmoji, `[tag]`, free text. With
  squash merges, the PR title becomes the commit: standard PR titles give a standard default branch.
- **Case, period, length, language, verb form**: the verb form is guessed from the first word
  (`add` imperative, `added` past, Portuguese `adiciona`, `adicionado`, `adicionar`). Check the
  "first words" line in Git details before you trust it.
- **Ticket**: Jira-style keys or `#12`. When one repo links tickets and another does not, ask whether
  the other has a tracker at all.
- Enforce: commitlint with `@commitlint/config-conventional` and a commit-msg hook, or only a PR title
  check when the repo squashes.
- **How changes land**: merge commit with a PR, squash with `(#n)`, or direct commits. Rebase merges
  look like direct commits in history. Direct commits on the default branch in one repo while the
  others go through PRs is a process divergence.

## Branches (medium)
Prefix family (`feat/` vs `feature/` vs `ABC-123/` vs none), ticket key, slug case. Sources: local and
remote refs, merge-commit subjects, PR head branches. Old local refs may be stale: say so. Agent
branches (`claude/`, `cursor/`, `codex/`, `copilot/`) and release or dependency-bot branches are skipped.

## Pull requests (medium)
- **Title**: same classifier as commits.
- **Body**: empty vs text. With a template: follows (80% of its sections or more), partly, ignores.
  PRs merged before the template was added are shown but not counted.
- **Checklist, ticket reference, screenshots, language, base branch.** Screenshots matter for UI PRs
  only. Different base branches (`main` vs `develop`) mean different branching models (trunk vs
  gitflow): a process decision for the user, not a fix.
- Enforce: one PR template for every repo (same sections, same language), a PR title check in CI, and
  for repos that use this kit, a `## Git conventions` section in `CLAUDE.md`.

## Tooling and repo files (medium)
Facts, not distributions: framework, TypeScript share, package manager, node version, prettier,
eslint, stylelint, editorconfig, commitlint, git hooks, test runner, styling libraries, CI, templates,
CODEOWNERS, CONTRIBUTING, README sections. Report what some repos have and others lack (a PR template
in two of three, commitlint in one), not minor version differences.

## Choosing
1. Safety and accessibility.
2. What the user said in the chat.
3. A rule written in one of the repos.
4. Majority: the value that dominates in most repos wins; on a tie, the one with more uses, and a repo
   under 60% consistent counts as half. A close result (no value ahead by at least 1.5×) is an open
   question.
5. Open question: list the options with the cost of each per repo (files to change, from the counts,
   or habits to change) so the cheaper option is visible.

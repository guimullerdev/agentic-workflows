# Target architecture

## Do we need a wrapper
Recommend one when any of these holds, and say which: more than one place calls the tool, personal data must be
filtered, consent gates the start, two tools run side by side during the switch, or tests mock the vendor.
In practice that is almost every project. Not worth it: a static page with a snippet and only page views.
**A wrapper already exists** → keep its signature and replace the inside. Do not add a second one.

It is thin on purpose: only what the project uses. No plugin system, no abstraction for a third vendor.

## Contract
| Part | Responsibility |
|---|---|
| `events.ts` | catalog from `tracking-plan.md`: event names, allowed properties, user properties, approved exceptions |
| `privacy.ts` | pure functions: `scrubText`, `scrub`. Easy to test |
| `client.ts` | the **only** file that imports `@amplitude/*`: `initAnalytics`, `track`, `identifyUser`, `resetUser`, `setOptOut` |
| `experiments.ts` | only with experiments: start, `getVariant(key, fallback)`, exposure when the variant is **shown** |
| framework layer | provider, hook, composable or service, if the project already works that way |

Rules: an error in analytics never reaches the user · no key or no consent = silent no-op · no other file imports the
vendor (enforce with ESLint `no-restricted-imports` and `no-restricted-globals` for `heap`, `optimizely`) · keys from
environment variables, one Amplitude project per environment.

`template/` implements the first three (TypeScript, type-checked and run against `@amplitude/analytics-browser` 2.55.3).
Adapt: names and folder to the project; JS with JSDoc if there is no TypeScript; `import.meta.env.DEV` instead of
`process.env.NODE_ENV` on Vite; example events out; patterns of the project's own identifiers in.

## Autocapture that does not leak
An enrichment plugin does not see what page URL enrichment and event-property attribution add (`amplitude.md` →
"Plugins and leaks"). So:
- keep `pageUrlEnrichment: false` and `attribution: { trackingMethod: 'userProperty' }` while any URL, title or referrer
  can carry personal data. Cost: custom events lose the automatic page properties; add a normalized
  `route` (`/customer/:id`, never the real path) in the wrapper instead;
- start with page views and sessions. Turn on form and element interactions per page after the masks are in place;
- `fetchRemoteConfig: false`, or someone can turn it back on in the UI.

If the project must keep Heap-like click capture: `elementInteractions` with `pageUrlExcludelist` for pages with
personal data and `maskTextRegex` for CPF and CNPJ. Say that this raises event volume.

## Consent
```
banner answers "yes" → initAnalytics() → identifyUser() if signed in
banner answers "no"  → never call initAnalytics()
"yes" becomes "no"   → setOptOut(true), delete AMP_* cookies
```

## Tests
- **Unit:** `scrubText` with formatted and bare CPF, numeric and alphanumeric CNPJ, encoded e-mail in a URL, and
  numbers that must stay (order id, phone).
- **Contract (the one that matters):** start the real SDK with a CPF in the URL, title, referrer and an event property,
  intercept the request to `api2.amplitude.com/2/httpapi` and assert that it is absent from the **whole** body. The SDK
  can gzip the body: remove `CompressionStream` from the page in the test, or decompress. Run it on every SDK upgrade.
- **e2e:** go through the forms with fake data and check each request the same way.

## Coexistence and rollout
1. **Wrapper over the old tools.** Callers move to it; Heap and Optimizely still get the same data. No visible change.
2. **Amplitude in parallel**, in a test project first, then in production for part of the traffic, behind a flag. Only
   the new catalog goes to Amplitude: do not copy personal data over for parity.
3. **Parity:** compare per event for 2–4 weeks. Agree on a tolerance before looking (ad blockers and session rules
   differ). Compare trends and funnel conversion, not absolute sessions.
4. **Experiments:** let the running ones finish in Optimizely. New ones in Amplitude. Flags move one by one, with fallback.
5. **Removal:** packages, snippets, tag-manager tags, CSP hosts, env variables, types, mocks, cookies, markup
   attributes. Search for `heap` and `optimizely` returns nothing.

Rollback at each step: turn the flag off. Heap stays on until step 5.

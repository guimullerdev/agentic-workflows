# Amplitude facts

Read from the official docs and the npm registry on 2026-12-28. Versions move weekly: `scripts/versions.cjs` gives the
current ones. `D` = `https://amplitude.com/docs`; append `.md` to a page for markdown.

## Which package
| Need | Package | Notes |
|---|---|---|
| Analytics only, or smallest bundle | `@amplitude/analytics-browser` (2.55.3) | `init()`. Add other products one by one. `/lite` entry (2.49.0+) has no autocapture and is ~30% of the size |
| Two or more products, one call | `@amplitude/unified` (1.3.8) | `initAll()`, not `init()`. Brings Session Replay, Feature Experiment, Guides and Surveys. `serverZone` goes at the top level |
| Flags and experiments in code | `@amplitude/experiment-js-client` (1.25.1) | `Experiment.initializeWithAmplitudeAnalytics(DEPLOYMENT_KEY)`: the deployment key is not the API key, but must belong to the same project |
| Visual A/B tests, no code | Web Experiment script | synchronous tag at the top of `<head>`; not included in Unified npm |
| Node server | `@amplitude/analytics-node` (1.6.5), `@amplitude/experiment-node-server` (1.13.6) | flush before the process or function ends |
| React Native | `@amplitude/analytics-react-native`, `@amplitude/experiment-react-native-client` | peers: react, react-native |

One entry point per page: npm plus snippet, or Unified plus Browser SDK, creates two instances and duplicate events.
Source: `D/sdks/analytics/browser/choose-a-browser-installation`, `D/sdks/experiment-sdks/experiment-javascript`.

## Node, bundler, framework
- None of these packages declares `engines.node`, so npm will not block an old Node. The limit comes from transitive
  packages and from the project's bundler. Read the "Probe" part of `versions.md`; never state a minimum Node as if
  Amplitude documented it.
- `web-vitals` (a dependency of the Browser SDK) and the `rrweb` packages (Session Replay, in Unified) ship `?.`/`??`.
  webpack 4 cannot parse that unless `node_modules` is transpiled. Projects on webpack 4 must prove it with a build in
  a throwaway copy; options: transpile those packages, the `/lite` entry, or a bundler upgrade as its own task.
- SSR (Next.js, Nuxt, Remix, SvelteKit): start only in browser code. Angular: outside the zone or before
  `bootstrapApplication`, otherwise clicks or inputs can stop working.

## Autocapture
- `autocapture` omitted ≠ off. The default set is attribution, page views, sessions, form interactions, file downloads
  and page URL enrichment. `true` adds element interactions, frustration, network tracking and web vitals. An object
  changes the default set. `false` turns it off.
- **Remote configuration overrides the code**, even `false`. For a final local setting:
  `remoteConfig: { fetchRemoteConfig: false }`.
- Page URL enrichment adds URL, path, title and previous page to **every** event, custom ones included.
- Element interactions never read typed text, but do read the text shown on the page. Built-in masking covers credit
  card, SSN and e-mail patterns: **not CPF, CNPJ or phone**. Use `maskTextRegex`, `data-amp-mask`,
  `data-amp-mask-attributes`, `pageUrlExcludelist`. `id` and `class` cannot be masked.
- Network tracking is off by default, captures status 500–599 when on, and no bodies unless allowlisted.
- Autocapture events count toward event volume, so turning everything on changes the bill.

Source: `D/sdks/analytics/browser/browser-sdk-2/autocapture`, `D/data/autocapture`.

## Plugins and leaks (tested, not in the docs)
Checked on `@amplitude/analytics-browser` 2.55.3 by reading the outgoing request: an enrichment plugin that removes
personal data (the pattern in `D/sdks/sdk-plugins`) **does not see** what page URL enrichment and the `eventProperty`
attribution method add. CPF in the URL or title, and e-mail in the referrer, were still sent, with the plugin added
before or after `init()`. With `pageUrlEnrichment: false` and `attribution: { trackingMethod: 'userProperty' }` nothing
leaked. Repeat the check on the version the project installs (`architecture.md` → "Tests").

## Identity
- `setUserId(id)` at sign-in, `reset()` at sign-out. Use a stable internal id; the docs advise against e-mails that
  can change. All projects of the organization must use the same kind of id.
- Ids under 5 characters are removed from the event (`min_id_length` changes it). Values such as `anonymous`, `none`,
  `null`, `n/a` are rejected. Check numeric ids of small customers.
- User properties: `identify(new Identify().set(k, v))`. Source: `D/sdks/analytics/browser/browser-sdk-2/identity-and-sessions`, `D/apis/analytics/http-v2`.

## Consent and storage
- `init()` can create `AMP_<key>` and `AMP_MKTG_<key>` cookies (365 days) even when opted out. Consent required → call
  `init()` only after it. Calls to `track()` made before are queued and sent after `init()`: with refused consent,
  never call `init()`; decide whether pre-consent events may be sent at all.
- `setOptOut(true)` stops collection. `identityStorage`: `cookie`, `localStorage`, `sessionStorage`, `none`.
- Web Experiment and Session Replay have their own consent gates. Source: `D/sdks/analytics/browser/cookies-and-consent-management`, `D/web-experiment/cookies-and-consent-management`.
- Session Replay masking: Light, Medium (default: inputs), Conservative (all text). HTML attribute values are not masked.

## CSP and network
- `connect-src` and `script-src`: `https://*.amplitude.com`. Hosts: `api2.amplitude.com`, `sr-client-cfg.amplitude.com`,
  `api.lab.amplitude.com`, `flag.lab.amplitude.com`, `cdn.amplitude.com`, and their EU versions.
- Web Experiment also asks for `unsafe-inline` or a nonce, and its visual editor for `Cross-Origin-Opener-Policy: unsafe-none`.
- EU project: `serverZone: 'EU'` with a key from the EU project. The region cannot be fixed later by a flag: choose first.
- Ad blockers drop part of the events. Do not expect the same totals as Heap; a proxy (`serverUrl`) is an option.

## Limits
- Strings: 1024 characters. HTTP V2: 2,000 events per request, 30 events/s per user or device, `insert_id`
  deduplicates for 7 days. Source: `D/apis/analytics/http-v2`.
- `[Experiment] Exposure` and `[Experiment] Assignment` events do not count toward event volume or MTU; custom exposure events do.

## History
The Migrations panel imports from Mixpanel, PostHog and other Amplitude projects. **Heap is not on the list**
(`D/data/self-service-data-migrations`): moving Heap history needs an export and the Batch or HTTP API, or keeping
Heap read-only for a while. Backfilled events count toward volume.

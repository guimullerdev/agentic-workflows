# From Heap and Optimizely to Amplitude

## Heap
| Heap | Amplitude | Watch out |
|---|---|---|
| `heap.load(id, config)` / snippet | `init(key, options)` | Translate the config too (`disableTextCapture`, `disablePageviewAutocapture`, `disableInteractionEvents`…) |
| `track(name, props)` | `track(name, props)` | Names are case-sensitive: `Song Played` ≠ `song played` |
| `identify(identity)` | `setUserId(id)` | Heap projects often pass an e-mail. That puts personal data in the main key |
| `resetIdentity()` | `reset()` | `reset()` also creates a new device id. Missing on sign-out = users merged on shared machines |
| `addUserProperties(o)` | `identify(new Identify().set(k, v))` | One `set` per key |
| `addEventProperties(o)` | no direct call: enrichment plugin, or the wrapper adds them | Persistent in Heap: list every place that sets, removes or clears them |
| `trackPageview()` | `track()` with your own event, or autocapture page views | Not both, or views double |
| `addAccountProperties` | groups (`setGroup`, `groupIdentify`) | Depends on the plan (Accounts add-on): confirm |
| `getUserId`, `getSessionId`, `getIdentity` | `getDeviceId`, `getSessionId`, `getUserId` | Different values and meaning. Who stores the old ones? |
| Server API `/api/track`, `/api/add_user_properties` | HTTP V2 or the server SDK | Needs `user_id` or `device_id` equal to the browser's, plus `insert_id` |
| `data-heap-redact-text` | `data-amp-mask` | Add the new attribute **before** turning element interactions on |
| `data-heap-redact-attributes="a,b"` | `data-amp-mask-attributes="a,b"` | `id` and `class` are not masked |
| `heap-ignore` | no attribute found in the docs: `pageUrlExcludelist`, `cssSelectorAllowlist` or `shouldTrackEventResolver` | An ignored area becomes captured if this is forgotten |
| Events defined in the UI on top of autocapture | visual labeling, or a `track()` call | Not in the code. Needs an export of the definitions from Heap |

## Optimizely
| Optimizely | Amplitude | Watch out |
|---|---|---|
| Web snippet, visual editor changes | Web Experiment script | Rebuild each variation. Custom code depends on the DOM and on CSP |
| `push({type:'event', eventName, tags})` | `track(name, props)` | Revenue in `tags` is in cents: convert |
| `push({type:'user', attributes})` | user properties | Audiences that use them must be rebuilt |
| `push({type:'page'})`, `activate` | page targeting; `variant()` | SPAs: who fires the activation on navigation? |
| `get('state')`, listeners | `variant()` / `all()`, exposure listener | Other tools may read the variant through it |
| `createInstance`, `createUserContext`, `decide`, `useDecision`, `<OptimizelyExperiment>`… | `Experiment.initializeWithAmplitudeAnalytics()`, `start()` or `fetch()`, `variant(key)` | No official React component to copy one for one: a small provider and hook in the wrapper |
| `isFeatureEnabled`, `getFeatureVariable*` | `variant(key).value` and `.payload` | Typed variables become one JSON payload |
| Datafile on server or edge | server SDK, local evaluation | Decide local or remote per flag |
| Forced variations, QA lists | testers or individual inclusions per flag | |
| Impression | `[Experiment] Exposure`, sent by `variant()` | Reading a variant early (prefetch, SSR) counts as exposure: set `automaticExposureTracking: false` and call `exposure()` |

## Risk checklist
Go through all of them. Each answer is hit (with evidence), not applicable, or unknown (with who can tell).

**Data**
1. Personal data in events, user properties, `identify`, URLs, titles, referrers, search terms, error messages.
2. Open payloads (`...form`, whole API objects).
3. Region: does the contract or legal require EU or another country? International transfer in the privacy notice?
4. Heap history: who needs it, for how long? No Heap importer in Amplitude.
5. Autocapture is retroactive in Heap. In Amplitude, what was not collected does not exist: list the reports that rely on it.
6. Old data: deletion of Heap and Optimizely data after the switch, and who asks for it.

**Behavior**
7. Running experiments: users are bucketed again in another tool. Finish them in Optimizely; start new ones in Amplitude.
8. Flicker: synchronous script, anti-flicker snippet and its timeout. Is the Optimizely snippet blocking today?
9. Flags as kill switches: what shows when `fetch()` fails or takes 10 s (default timeout)? Fallback per flag, shorter timeout.
10. Consent: what runs before the banner answers? Is an existing refusal carried over to Amplitude?
11. SPA navigation: page views, campaign data, experiment activation.
12. Iframes, subdomains, web views, cross-domain sign-in: identity continuity.
13. Double counting while both tools run; double instances.

**Technical**
14. Node: local, CI and Docker differ? Transitive `engines`? 15. Bundler and target browsers (webpack 4, IE11).
16. CSP, SRI, proxy or corporate firewall, `Cross-Origin-Opener-Policy`. 17. Bundle size and Web Vitals.
18. SSR or static export. 19. Angular `zone.js`. 20. TypeScript version against the shipped types.
21. Tests that mock `window.heap` or `optimizely`; e2e that wait for their requests.
22. Private npm registry: are the `@amplitude/*` packages mirrored?

**Organization**
23. Tag manager: Heap or Optimizely tags, or triggers based on their events. 24. Other tools fed by them (warehouse,
CRM, Segment, dashboards). 25. Event volume and plan limits with autocapture on. 26. Who owns the tracking plan.
27. Dashboards and funnels to rebuild. 28. One Amplitude project per environment, so tests do not reach production.

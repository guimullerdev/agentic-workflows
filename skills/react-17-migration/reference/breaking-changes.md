# React 16 → 17: changes, detection, fix, test

React 17 has no new features. Its breaking changes are few but they change runtime behavior,
so most of them show up only in tests or in the browser. React said fewer than twenty of its
100,000+ components needed changes. Each row names the `code-scan.cjs` rule that finds candidates.

Sources: [React v17.0 release notes](https://legacy.reactjs.org/blog/2020/10/20/react-v17.html),
[React CHANGELOG](https://github.com/facebook/react/blob/main/CHANGELOG.md),
[New JSX transform](https://legacy.reactjs.org/blog/2020/09/22/introducing-the-new-jsx-transform.html),
[Wealthfront: upgrading to React 17](https://eng.wealthfront.com/?p=2608).

## Which 17.x
Only three exist: 17.0.0, 17.0.1 and 17.0.2. Use **17.0.2**, the last one. 17.0.1 fixed a crash in IE11.
17.0.2 removed an unused dependency that caused the `SharedArrayBuffer` cross-origin isolation warning.
`react`, `react-dom` and `react-test-renderer` must be the same exact version. Pin them with `--save-exact`
(or `-E`) so the lockfile and manifest agree.

Upgrade to **16.14.0** first if the project is on an older 16.x. It is the last 16 release, has the new JSX
transform backported, and shows every deprecation warning before the jump.

## Changes

| # | Change | Risk | Detect (rule) | Fix | Test |
|---|--------|------|---------------|-----|------|
| 1 | **Event delegation moved from `document` to the root container.** React 17 calls `rootNode.addEventListener()` instead of `document.addEventListener()`. | High where native listeners mix with React handlers | `document-listener`, `native-stop-immediate`, `multiple-roots` | A React handler's `e.stopPropagation()` now really stops the native event, so `document`/`window` listeners (click-outside, global key handlers) no longer see it. Native `document` listeners now run after React handlers. Remove the old `e.nativeEvent.stopImmediatePropagation()` workarounds where they now over-block. For click-outside, compare against `ref.current.contains(e.target)` instead of relying on propagation. | Click-outside to close (dropdowns, popovers, modals), nested modals, global shortcuts, widgets with their own `ReactDOM.render` root. |
| 2 | **`onScroll` no longer bubbles.** | Medium | `on-scroll` | Put `onScroll` on the element that scrolls, or use a native `scroll` listener with `capture: true` on the ancestor. | Infinite scroll, sticky headers, scroll-spy. |
| 3 | **`onFocus`/`onBlur` use native `focusin`/`focusout`.** Browser semantics stay the same. | Low in browsers, **high in tests** | `focus-blur-handlers`, `focus-blur-tests` | jsdom below 16.3 fires only `focus`/`blur` on `element.focus()`, so React 17 handlers never run in tests. Fix in tests, not in code: jest 26+ (jsdom 16.4), or `jest-environment-jsdom-sixteen` on jest 24/25 (CRA 3: `react-scripts test --env=jest-environment-jsdom-sixteen`). | Forms with validation on blur, comboboxes, focus traps. |
| 4 | **Capture handlers (`onClickCapture`…) use the real browser capture phase.** | Low | `capture-handlers` | Usually nothing. Check ordering assumptions between capture handlers and native listeners. | Flows with capture handlers. |
| 5 | **No event pooling.** Event fields can be read at any time; `e.persist()` is a no-op. | None (it removes bugs) | `event-persist` | Nothing required. `e.persist()` can stay. | — |
| 6 | **`useEffect` cleanup runs asynchronously** (after the screen updates). All cleanups of a commit also run before any new effect. | Medium | `effect-cleanup-ref` | A cleanup reading `ref.current` can now see `null` or another node. Copy `const node = ref.current` inside the effect and use `node` in the cleanup. A cleanup that must run before paint goes in `useLayoutEffect`, whose timing did not change. | Unmount flows: subscriptions, timers, observers, third-party widgets destroyed on unmount. Tests that unmount and assert at once may need `await` / `act`. |
| 7 | **`forwardRef` and `memo` components that return `undefined` throw** (class and function components already did). | Low | `forward-ref-memo` (info) | Return `null` for "render nothing". | Test suite and render smoke. |
| 8 | **Native component stacks in errors and warnings.** | None | — | Snapshot tests that assert on warning text may need an update. | Tests that assert `console.error` text. |
| 9 | **Private exports and internals removed or renamed.** Fields such as `__reactEventHandlers$` became `__reactProps$` and `_reactInternalFiber` became `_reactInternals` (both verified in the react-dom 16.14.0 and 17.0.2 tarballs). `react-dom/unstable-native-dependencies`, used only by React Native Web, is gone. | High where used | `react-internals` | Replace with public APIs (refs, context). Libraries that read internals need a newer version (e.g. `react-native-web` 0.13+; 0.12 and older import the removed entry point). | Whatever used them. |
| 10 | **`ReactTestUtils.SimulateNative` removed.** | High where used | `simulate-native` | Dispatch real DOM events (`fireEvent`, `element.dispatchEvent`). | Those tests. |
| 11 | **Scheduler/internal calls such as `performance.now()` happen at different times.** | Low | `performance-now-mock` | Tests that mock `performance.now` with a fixed sequence of values break. Mock your own time helper instead. | Those tests. |
| 12 | **Warnings are logged as format strings.** PropTypes and other warnings now call `console.error("Warning: Failed %s type: %s%s", …)`, so the first argument no longer holds the message text. | Medium where tests turn warnings into failures | `warning-text-match`, `console-error-assert` (info) | Code or test setup that inspects only the first argument (e.g. throws on `/Failed prop type/`) silently stops matching. Format every argument first (`util.format(...args)`) or also match `"Failed %s type"`. Reported by Wealthfront: https://eng.wealthfront.com/?p=2608 | Run a component with a wrong prop type and check the guard still fires. |

## Not required for 17 (record, do not change)
These keep working on 17 with the same warnings as on 16.14. Changing them widens the diff for no
gain. List them in the report as preparation for 18:
- `componentWillMount` / `componentWillReceiveProps` / `componentWillUpdate` (`unsafe-lifecycles`).
  Codemod when wanted: `npx react-codemod rename-unsafe-lifecycles`.
- String refs, `findDOMNode`, the legacy context API (`string-refs`, `find-dom-node`, `legacy-context`).
- `ReactDOM.render` / `hydrate` (become `createRoot` / `hydrateRoot` in 18).
- `create-react-class` (works through the package).

## Optional: new JSX transform
Supported by React 17 and backported to 16.14.0, so it is independent of the upgrade. Apply it only with
`--jsx-transform`, as its own step after the React 17 step is green.
- Babel: `@babel/preset-react` or `@babel/plugin-transform-react-jsx` **7.9.0+** with `{ "runtime": "automatic" }`.
- Create React App **4.0.0+** enables it automatically; Next.js 9.5.3+ and Gatsby 2.24.5+ too.
- TypeScript **4.1+**: `"jsx": "react-jsx"`.
- ESLint: turn off `react/jsx-uses-react` and `react/react-in-jsx-scope`, or extend
  `plugin:react/jsx-runtime` (eslint-plugin-react **7.23.0+**).
- Codemod for the now-unused imports: `npx react-codemod update-react-imports`. If it fails to parse, choose
  the "JavaScript with Flow" dialect when it asks.
- Babel 6 (`babel-core` 6) cannot use it. Keep the classic runtime, which React 17 still supports.

## Gradual upgrades
Because events no longer go through `document`, React 17 allows two React versions on one page, one tree
rendered inside the other. If a part of the app cannot move, mention this as a strategy in the report.

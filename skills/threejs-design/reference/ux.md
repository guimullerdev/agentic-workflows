# UX for 3D interfaces

## Purpose
- One main action per screen, always visible, in HTML. The 3D supports it and never hides it.
- If the user needs to compare, read or fill in something, use normal UI and let the scene respond.
- Key information and actions must not exist only inside the canvas.

## Discovery
- Nobody knows a canvas is interactive. Show it: cursor (`grab`, `pointer`), a short movement
  at the start, or a hint such as "Drag to rotate" that disappears after the first use.
- Adapt the hint to the input: "drag" and "pinch" on touch, not "scroll" or "click".
- Hotspots: numbered or labeled, hidden or faded when behind the object, with an equivalent
  list in HTML.

## Camera and controls
- Limit it: `minDistance`/`maxDistance`, `minPolarAngle`/`maxPolarAngle`, pan off unless
  needed. The user must never get under the floor, inside the object or lost.
- Provide a reset, and preset views when specific angles matter.
- `enableDamping` needs `controls.update()` every frame.
- User input always wins: it stops auto-rotation and any running camera animation.
- Do not trap the page. `OrbitControls` captures the wheel and sets `touch-action: none`. In a
  page that scrolls, turn off wheel zoom (or require a modifier or a button) and leave room to
  scroll on touch.
- Scroll-driven scenes: keep native scrolling, make progress visible, let people skip, and keep
  each section readable when stopped halfway.

## Feedback
- Every interactive object has hover, pressed and selected states, plus a focus state through its
  HTML equivalent. Hover does not exist on touch: do not hide information in it.
- Separate click from drag with a movement threshold (about 5px), so rotating does not select.
- Make small targets easier with an invisible larger hit area; at least 44×44px on touch.
- Selecting something changes the scene **and** the UI, and there is an obvious way back.

## Loading and failure
- Show the page's text and main action at once; never block it behind the 3D.
- Placeholder that matches the final framing (poster or silhouette), then a short fade. Use real
  progress when the wait passes about 1 s; no fake percentages.
- Compile before revealing (`renderer.compileAsync`) to avoid a freeze on the first frame.
- States to design: loading, ready, model failed (with retry), WebGL unavailable or context lost
  (static image + the same action).

## Mobile and performance
- Recompose for portrait instead of shrinking: subject on top, controls within thumb reach, safe
  areas respected, `dvh`/`svh` instead of `100vh`.
- Target 60 fps on desktop and at least 30 on a mid-range phone. Pixel ratio up to 2, lower on
  weak devices.
- Render on demand when nothing moves (`frameloop="demand"` in R3F) and pause when off-screen
  or in a hidden tab.
- Read `renderer.info` before optimizing. Usual wins: instancing, fewer shadow casters,
  compressed geometry (Meshopt/Draco) and textures (KTX2), fewer full-screen passes.
- In R3F, animate through refs in `useFrame`, not with `setState` every frame.
- Dispose geometries, materials and textures when leaving the screen.

## Accessibility
- `prefers-reduced-motion`: no auto-rotation, parallax or camera flights; cut or fade instead.
- The whole main flow works with the keyboard, with visible focus, using real buttons.
- The canvas has a text alternative when it carries meaning, and `aria-hidden="true"` when it is
  decorative. Announce important changes with a live region.
- Never rely on color alone. No sound without a user action.

## Checklist
- [ ] Purpose and main action clear within 5 seconds
- [ ] Interaction discoverable without instructions elsewhere
- [ ] Camera cannot get lost; reset available
- [ ] Page scroll works over the canvas, with wheel and touch
- [ ] Click and drag do not conflict
- [ ] Loading, error and no-WebGL states exist
- [ ] Main flow works by touch and by keyboard
- [ ] Reduced motion respected
- [ ] No console errors; smooth in the main interaction

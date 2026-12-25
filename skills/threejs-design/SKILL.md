---
name: threejs-design
description: >-
  Designs or improves the visual design and UX of interfaces built with Three.js or
  React Three Fiber: art direction, light, materials, color, camera, motion, the HTML
  UI around the canvas, controls, loading, mobile and accessibility. Looks at the
  running screen first, proposes a direction for approval, implements it and checks it
  with screenshots. Use when the user says "the 3D works but looks weak", "improve the
  design/UX of this Three.js scene", "make this 3D site look better", "review the UX of
  my scene", asks for a new 3D page, hero, viewer or configurator, or types
  /threejs-design. Not for shader or rendering bugs with no design question, nor for
  interfaces without 3D.
argument-hint: "[review | new] [screen or description]"
---

# threejs-design

The usual failure: a technically fine scene with default light, no focal point, and
generic UI floating on top. Fix it in this order: **purpose → composition → light and
color → UI → interaction → motion → effects**. Effects never rescue the earlier steps.

Modes: no argument = improve what exists; `review` = steps 1–2 only, no edits; `new` =
skip the screenshots in step 1.

## 1. Look before changing
- Read the project: three / R3F / drei versions, the scene setup (renderer, lights, camera,
  controls, post-processing), the UI layer, existing tokens, fonts and components.
- Run the app and take screenshots with the browser tool available: desktop (1440×900) and
  mobile (390×844), at first load, after loading, and during the main interaction.
  **Open and look at them.** Try the interaction yourself, not only the still image.
- If the app cannot run or no browser is available, say so and ask for screenshots.
  Never judge the look from code alone.
- Answer in one line each: who uses it, the **one** main action, what the 3D adds that an
  image would not, and the feeling it should give. Infer from the project; ask only for
  what you cannot infer. Ask for a visual reference once, but do not block on it.

## 2. Diagnose
Read [visual.md](reference/visual.md) and [ux.md](reference/ux.md). List at most 7
problems, worst first: what is seen on screen → why it hurts → the change, with
`file:line`. Mark each as UX or visual. A user who cannot tell what to do comes before
any visual problem. In `review` mode, stop here.

## 3. Propose a direction and wait for the OK
Short enough to read in a minute:
- **Idea**: one sentence tied to the subject of the product, not a style label
  ("a watchmaker's bench at dusk", not "modern and futuristic").
- **Palette**: 4–6 hex values with roles (background, surface, text, accent, and the key
  and fill light colors). Scene and UI share it.
- **Type**: 1–2 families and a scale.
- **Composition**: a small ASCII wireframe for desktop and for mobile, showing the subject,
  the UI and the empty space.
- **Light, materials, camera**: key light direction, environment, focal length, framing.
- **Interaction and motion**: main action, how it is discovered, the one memorable moment.
- **Kept / cut**: what already works and stays; what is removed.

Then reread it: if it would fit any other product with the name swapped, redo it. Keep an
existing design system or brand; do not replace it. Wait for approval before editing, unless
the user already said to go ahead without asking.

## 4. Implement in passes
Take a screenshot after each pass and compare it with the previous one:
1. **Composition**: camera, framing, scale, background. It must already read well in gray.
2. **Light and color**: color management, tone mapping, environment, key light, shadows,
   materials.
3. **UI**: tokens as CSS variables, hierarchy, real text, every state.
4. **Interaction**: feedback, camera limits, loading, touch, keyboard.
5. **Motion**: only what explains or responds.
6. **Effects**: last, one at a time; remove any whose absence goes unnoticed.

Rules:
- Put the look in one place (palette, lights, camera, timing) instead of scattered numbers.
- Text and controls are HTML over the canvas, not meshes, unless the text is part of the scene.
- Do not rewrite working scene logic or change stack to get a new look.
- Ask before adding a dependency or downloading models, textures, HDRIs or fonts; check
  the license.

## 5. Critique and verify
Take the desktop and mobile screenshots again and go through the checklists at the end of
both reference files. Then answer honestly:
- With the image blurred, is the subject still the first thing seen?
- Does a newcomer know what to do within 5 seconds?
- Does it look like a Three.js example, or like this product?

Fix what fails and look again, up to 3 rounds. Check the console and run the project's
tests, lint and typecheck.

## 6. Wrap up
Report the before and after screenshots, what changed and why, the changed files, and what
was not verified (for example real phones or the frame rate on weak GPUs). Do not commit
unless asked.

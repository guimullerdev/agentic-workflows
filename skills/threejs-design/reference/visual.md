# Visual direction for Three.js

Numbers are starting points: set them, look at the screenshot, adjust. Check APIs against
the installed three version.

## Signs of a default scene
| Seen on screen | Do instead |
|---|---|
| Flat, plastic objects | Environment map for reflections + one clear key light; vary roughness |
| Strong `AmbientLight` washing out form | Lower or remove it; let the environment fill |
| Pure black background with stars or particles | A background from the palette, with a tonal gradient or a real setting |
| Purple/blue neon, bloom on everything | One accent; bloom only on things that emit light |
| Object floating in the void | Contact shadow, ground or horizon, or a deliberate graphic backdrop |
| Object small and dead center | Let it take 50–70% of the free area; offset it when text shares the screen |
| Constant spin | Rest in the best angle; move in response to the user |
| Glass cards everywhere | Solid surfaces or text directly on calm areas of the scene |
| Wide-angle distortion on a product | Longer lens: smaller `fov`, camera further back |

## Composition
- One focal point, made by contrast in light, color, detail or scale. Everything else is quieter.
- `fov` (vertical): products 20–35, general scenes 35–50, immersive spaces 50–75.
- Reserve the UI area before framing. `camera.setViewOffset` moves the subject aside without
  distorting it or changing its orbit target.
- Frame from the object's bounding box and the aspect ratio, not with a fixed distance: on
  portrait screens a fixed vertical `fov` crops the sides.
- Depth: foreground, subject, background. Fog in the background color joins them.

## Light
- Start from black. Add the **key** (side and above, 30–60° from the camera), then the
  environment as **fill**, then a **rim** light only if the silhouette gets lost.
- Contrast between the lit and shaded side is what shows form. If both look alike, reduce fill.
- Slightly different temperatures for key and fill look richer than white on white.
- Environment without downloads: `RoomEnvironment` through `PMREMGenerator`. drei's
  `<Environment preset>` loads from a CDN and is not meant for production; self-host the file.
- Shadows: fit the shadow camera tightly to the subject, then tune `mapSize`, `bias` and
  `normalBias`. For a single object, a soft contact shadow is often better and cheaper.

## Color and materials
- Color textures (`map`, `emissiveMap`) use `SRGBColorSpace`; normal, roughness, metalness
  and AO maps stay without a color space. Renderer output is sRGB.
- Choose tone mapping on purpose. `NeutralToneMapping` keeps brand and product colors closest;
  `AgXToneMapping` handles strong highlights softly; `ACESFilmicToneMapping` adds contrast and
  shifts hues. Set exposure after the lights.
- With post-processing, tone mapping and color conversion must happen **once**, at the end
  (`OutputPass` in three's composer, a `ToneMapping` effect in `postprocessing`). A washed-out
  or too dark image usually means twice or never.
- The CSS background and a tone-mapped scene background do not match by default: use a
  transparent canvas over the CSS color, or compare them in the screenshot.
- `metalness` is 0 or 1 for real materials. Roughness carries the character: avoid the same
  value on everything, and avoid exactly 0.
- Sharp CG edges look fake: a small bevel catches light.
- A stylized look (toon, flat, line, low-poly) is valid if applied to the whole scene.

## UI over the scene
- UI and scene share the palette; the accent marks the main action and little else.
- Use the project's fonts, or choose for the subject. Set a scale (for example 14/16/20/32/56),
  body at least 16px, lines under 75 characters.
- Text needs 4.5:1 contrast (3:1 when large) on the **worst** frame behind it, including while
  the camera moves. Fix it by composing a calm area first, then a local gradient or a solid surface.
- Align everything to one grid and margin; spacing in multiples of 4 or 8.
- Avoid template marks: small uppercase labels above every title, a gradient on one word,
  three equal cards, pills for everything, decorative fake data.

## Motion
- UI feedback 100–200 ms; panels 200–350 ms; camera moves 600–1200 ms, eased and interruptible.
- Frame-rate independent smoothing: `MathUtils.damp(current, target, lambda, delta)`, never
  `lerp(a, b, 0.1)` per frame.
- One rehearsed moment (the entrance or the main transition) is worth more than ten small loops.

## Checklist
- [ ] One focal point, visible even when blurred
- [ ] Form readable through light; object grounded or deliberately graphic
- [ ] Tone mapping chosen; colors match the palette on screen
- [ ] UI and scene look like the same product
- [ ] Text readable on every camera position
- [ ] Framing works at 1440×900 and 390×844
- [ ] No effect that could be removed unnoticed

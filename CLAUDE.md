# PASS

## Goal

PASS is a real-time WebGL2 tool for designing, stacking, tuning and exporting
post-processing and transition effects for the web. Effects chain together as a
stack of render passes, which is where the name comes from. It is a portfolio
centerpiece for WebGL developer roles, so it is built and maintained like a
shipping product: code quality, performance and clarity matter as much as the
visuals.

## Rules

- **Naming.** The product name is always written `PASS`, in all capitals, in
  UI copy, docs, comments and commit messages. The only lowercase forms are
  technical identifiers: the npm package names, the `pass.` storage prefix,
  the `<pass-effect>` and `<pass-player>` elements and the `pass-player` file
  format.
- **Design.** Clean, calm, professional, nothing cheesy. The effects are the
  star and the interface stays quiet. No neon, UI gradients, glassmorphism,
  heavy shadows, emojis, novelty styling or playful copy. One neutral accent
  (white) for focus and controls in use, and five step colours, the only
  hues in the chrome, that code the
  interface by the steps of the render pipeline (Load, Upload, Fit, Effects,
  Output), used only as small markers: a dot, a thin rule, a letter, a wire,
  never a fill. Colours, type, spacing and motion come from
  `src/styles/tokens.css`; do not hard-code them elsewhere.
- **Renderer.** Raw WebGL2 only in the core. Three.js appears solely as an
  export target in `src/export/`.
- **Nothing hidden.** Whatever PASS sends to the GPU is visible in the Compiled
  view. Never rewrite a user's shader silently.
- **Shaders.** Every shader is commented line by line in plain English, and
  starts with a header that includes its one-sentence "interview line".
- **Exports.** Every export must run with zero edits.
- **Code.** Strict TypeScript, no dead code, no `console.*`, consistent naming.
  `npm run check` must pass before every commit.

## Skills

Project skills live in `.claude/skills/`. Load the matching one before working
in its area:

- `pass-dev`: the staged workflow, the end-of-stage report, commit rules and
  the TypeScript and WebGL2 conventions.
- `pass-ui`: interface design rules for the chrome, and the screenshot review
  checklist.
- `pass-glsl`: the shader header, `@ui` uniform annotations, built-in uniforms,
  the injected prelude and the commenting rule.

Eight discipline skills sit on top of those three, one for each role the
emergent systems need. Load the ones that match the work:

- `pass-shader-engineering`: choosing the kind of pass, state layout,
  portability and the shader review checklist.
- `pass-computational-math`: integrators, stability limits, operators,
  hashing, geometry and half-float precision.
- `pass-simulation`: building, seeding, balancing and long-run testing of
  simulations and particle systems.
- `pass-optics`: refraction, dispersion, interference, caustics, schlieren,
  scattering and lensing in linear light.
- `pass-generative-art`: turning state into a picture, palettes, scale of
  detail, seeds and the four preset roles.
- `pass-art-direction`: the house aesthetic, reviewing renders, naming and
  composing stacks that interact.
- `pass-gpu-performance`: honest timing, the cost model, quality levels and
  memory budgets.
- `pass-qa`: the validation suite, the manual test pass and honest reports.

## Structure

```
public/            static assets (sample images and models, video, favicon)
src/
  main.ts          app entry point
  service-worker.js  the installed app's offline copy of every built file
  renderer/        WebGL2 context, programs, textures, ping-pong framebuffers, pass graph, 3D model pass, render loop
  shaders/
    common/        shared GLSL (noise, color, math helpers)
    presets/       one folder per effect: shader.frag + meta.json
  stack/           effect stack model: layers, wires, opacity, blend mode, bypass
  graph/           node graph view: nodes, sockets, wires, layout
  editor/          CodeMirror setup, GLSL error markers, compiled view
  controls/        uniform parser + auto-generated UI controls
  media/           image, vector, video, sequence, text, colour field, 3D model, webcam, screen and sound inputs
  export/          Three.js, plain WebGL, web component and GLSL exporters
  presets/         preset loading, saving, JSON import/export
  perf/            frame timing and per-pass cost estimates
  ui/              layout, panels, stack list, preset browser, info panel
  assist/          Claude writing effects: prompt, write-and-try loop, trial renderer (dev server only)
  styles/          design tokens (CSS variables) and base styles
player/            the PASS Player package: plays Player files exported from PASS
gallery/           the gallery: pieces made in PASS, played by the PASS Player
.github/           the workflow that publishes the gallery and the studio with GitHub Pages
scripts/           the validation suite: draws every effect and composition and checks it
docs/              architecture notes + screenshots of each effect
```

Keep this structure. If something needs a new folder, explain why before
adding it.

## Commands

- `npm run dev`: start the dev server.
- `npm run build`: typecheck, then build to `dist/`.
- `npm run check`: typecheck, lint and format check.
- `npm run format`: format with Prettier.
- `npm run validate`: with the dev server running, draw and check every effect,
  preset and composition, and write the docs pictures.

## Process

Work in stages. Plan each stage before writing code, commit at the end of it
with a small, clearly named commit, and record it in `CHANGELOG.md`.

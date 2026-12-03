# PASS

A real-time WebGL2 tool for designing, stacking, tuning and exporting
post-processing and transition effects for the web.

Effects chain together as a stack of render passes: the output of one becomes
the input of the next. PASS lets you build that stack, edit each shader live,
tune it with controls generated from its uniforms, and export the result as
Three.js, plain WebGL, a web component or raw GLSL.

> PASS is under active development. This README grows with each stage; see
> [CHANGELOG.md](CHANGELOG.md) for what exists today.

## Requirements

- Node.js 20 or newer
- A browser with WebGL2

## Getting started

```sh
npm install
npm run dev
```

Then open the URL Vite prints (http://localhost:5173 by default).

## Scripts

| Script              | What it does                               |
| ------------------- | ------------------------------------------ |
| `npm run dev`       | Start the dev server with hot reload       |
| `npm run build`     | Typecheck, then build to `dist/`           |
| `npm run preview`   | Serve the production build locally         |
| `npm run typecheck` | Run the TypeScript compiler without output |
| `npm run lint`      | Lint with ESLint                           |
| `npm run format`    | Format with Prettier                       |
| `npm run check`     | Typecheck, lint and format check together  |

## How rendering works

PASS draws with raw WebGL2. Every pass is one oversized triangle that covers
the frame, so the fragment shader runs once per pixel
([fullscreen.vert](src/renderer/fullscreen.vert)).

A frame has three parts ([renderer.ts](src/renderer/renderer.ts)):

1. **Fit.** Each media input (image, video or webcam) is uploaded to a texture
   at its own size, then an internal pass crops it to the frame and stores the
   result in a render target, a texture that can be drawn into
   ([fit.frag](src/renderer/fit.frag)). Effects therefore never deal with media
   aspect ratio. Stills are fitted once; video is fitted every frame.
2. **Layers.** Every layer of the stack runs in order. Its effect reads the
   picture so far and draws a new one into a render target.
3. **Present.** The finished picture is copied to the screen.

### The effect stack

The stack is plain data ([src/stack/](src/stack/)): an ordered list of layers,
each with a shader, a bypass switch, an opacity, a blend mode and the values
its controls have been set to. The first layer in the list runs first. The
interface asks the stack to change, the stack reports what changed, and the
renderer and the panels follow.

- **Ping-pong.** A pass cannot read the texture it is drawing into. So the
  renderer keeps two render targets: each pass reads the picture so far from
  one and draws into the other, then they swap roles. A chain of any length
  needs only those two.
- **Blending is a separate, visible pass.** Effects never blend themselves.
  When a layer's opacity is below 100% or its blend mode is not Normal, the
  effect draws into a third target and [blend.frag](src/renderer/blend.frag)
  mixes that over the picture beneath it (Normal, Add, Multiply, Screen or
  Overlay). At full opacity in Normal mode the pass is skipped, because it
  would only copy. The Code tab shows this shader under Blend.
- **Feedback.** A shader that mentions `uFeedback` gets its own pair of
  targets ([effect-pass.ts](src/renderer/effect-pass.ts)). It reads its own
  output from the last frame from one, draws into the other, and they swap
  every frame. That is what lets Trails leave a fading history.
- **Planned ahead.** When the stack changes, the renderer works out the list
  of passes a frame will run. Bypassed layers and layers that have never
  compiled are left out, so the render loop only walks that list.
- **One shader failing does not stop the rest.** Each layer keeps its own last
  good program, and its own code, cursor, undo history, errors and control
  values.
- **Particles are a pass that draws points.** An effect whose header carries
  `@particles 60000` is a vertex shader, not a fragment shader. It runs once
  per particle and sets where the point goes, how big it is and its colour.
  PASS links it with [point.frag](src/renderer/point.frag), which turns each
  point into a soft dot, and draws the points onto black with additive
  blending. The layer's blend mode then decides how they sit over the picture
  beneath. The Code tab shows the dot shader under Point.

### What PASS adds to a shader

PASS never rewrites an effect's source. It adds two things, both visible in
the Compiled view ([prelude.ts](src/renderer/prelude.ts)). The first is a
fixed prelude in front, which declares the version, the precision, the quality
define and the built-in uniforms:

| Uniform       | Type        | Meaning                                    |
| ------------- | ----------- | ------------------------------------------ |
| `uInput`      | `sampler2D` | Output of the previous pass                |
| `uInputB`     | `sampler2D` | Second media input, for transitions        |
| `uFeedback`   | `sampler2D` | This pass's own output from the last frame |
| `uResolution` | `vec2`      | Render target size in pixels               |
| `uTime`       | `float`     | Seconds since the stack started            |
| `uMouse`      | `vec2`      | Pointer position, 0-1, origin bottom-left  |
| `uProgress`   | `float`     | Transition progress, 0-1                   |

The prelude ends with `#line 1`, so compiler error line numbers match the
author's source. If a shader fails to compile, the previous one keeps running.

The second is shared code. A line such as `#include "noise.glsl"` is replaced
by that file from [src/shaders/common/](src/shaders/common/), wrapped in
`#line` directives so the lines after it keep their numbers. An error inside
an included file is reported as such, since it has no line in the editor.

A particle effect gets the same prelude without `uFeedback`, `vUv` and
`fragColor`, and with `uParticleCount` and the output `vColor` instead.

## The effect library

PASS ships with 17 effects. Each is a folder in
[src/shaders/presets/](src/shaders/presets/) holding one shader, commented line
by line, and a `meta.json` with its category and presets. Adding a folder adds
an effect; nothing else has to be registered.

| Category   | Effects                                      |
| ---------- | -------------------------------------------- |
| Post       | Bloom, Colour Grade, Film Grain, Light Leaks |
| Distort    | Mouse Displacement, RGB Split, Ripple        |
| Generative | Gradient Mesh, Noise Flow                    |
| Transition | Dissolve, Liquid, Reveal                     |
| Particles  | Particles                                    |
| Stylize    | CRT, Dither, Halftone                        |
| Feedback   | Trails                                       |

- **Transitions** blend input A into input B as the Progress slider under the
  preview moves from 0 to 1. Reveal is built to be driven by scroll position.
- **Generative effects and Particles** draw their own picture and ignore the
  layer beneath. Set the layer's blend mode to Add or Screen to lay them over
  it.
- **Particles** gather into the bright areas of input B as progress rises. Pick
  the Wordmark sample for B to see them form the word PASS.
- **Presets** are named sets of control values. The menu at the top of the
  Controls tab applies one, and reads Custom once a control has been moved
  away from it. A preset lists only the values that differ from the defaults
  written in the shader.

### Saving a stack

The stack is saved in the browser half a second after it last changed, so a
reload continues where you left off. Save stack (`Ctrl` `S`) downloads it as a
JSON file and Open stack (`Ctrl` `O`) reads one back; dropping the file on the
preview works too. Opening a stack replaces the current one.

A saved stack carries each layer's full shader source along with its bypass,
opacity, blend mode and control values ([stack-file.ts](src/presets/stack-file.ts)).
It therefore keeps your edits, and still opens after the library changes. The
file is validated when it is read: anything that is not a PASS stack is turned
away, and a malformed layer or value falls back to its default.

## Live editing

The Code tab is a CodeMirror 6 editor ([src/editor/](src/editor/)). Edits are
compiled 300ms after typing pauses.

- **A broken shader never blanks the preview.** The renderer links the new
  program before it lets go of the old one, so a failed compile leaves the last
  good version running.
- **Errors point at the right line.** The driver reports problems as
  `ERROR: 0:12: message`: a source number, then a line.
  [shader-errors.ts](src/editor/shader-errors.ts) reads both, and because of
  the `#line` directives the line already refers to the author's source. The line gets a gutter marker and a
  tint, and the errors are listed under the editor; click one to jump to it.
- **The Compiled view hides nothing.** It shows the exact string the renderer
  passed to the GPU, returned by the renderer itself, with every line PASS
  added (the prelude and any included file) shaded.
- **Overlay mode** moves the editor over the preview on a translucent backing,
  so code and result are visible together.

## How uniforms become controls

A shader declares its own settings as uniforms, and a trailing `@ui` comment
on each one says how it should be controlled:

```glsl
uniform float uRippleStrength; // @ui label="Strength" group="Rings" min=0 max=0.05 step=0.001 default=0.01
uniform int uWipeBands;        // @ui label="Bands" group="Wipe" min=1 max=12 default=1
uniform bool uFollowPointer;   // @ui label="Follow pointer" group="Source" default=true
uniform vec3 uEdgeColor;       // @ui label="Colour" group="Edge" default=#ffffff
uniform vec2 uWipeDirection;   // @ui label="Direction" group="Wipe" min=-1 max=1 default=0,1
```

| GLSL type | Control         | Keys                                 |
| --------- | --------------- | ------------------------------------ |
| `float`   | Slider          | `min` `max` `step` `default`         |
| `int`     | Integer stepper | `min` `max` `default`                |
| `bool`    | Switch          | `default` (`true` or `false`)        |
| `vec3`    | Colour swatch   | `default` (`#rrggbb`)                |
| `vec2`    | X and Y sliders | `min` `max` `step` `default` (`x,y`) |

Every type also accepts `label`, `group` and the flag `hidden`.

- **The shader is the only source of truth.**
  [uniform-parser.ts](src/controls/uniform-parser.ts) reads the declarations
  after every successful compile and the Controls tab is rebuilt from them.
  There is no separate schema to keep in step, and the annotation is an
  ordinary comment, so the GPU never sees it.
- **A half-typed line still works.** Anything the annotation leaves out is
  filled in: a label from the uniform's name, a 0–1 range and a default in the
  middle.
- **Your settings survive an edit.**
  [uniform-values.ts](src/controls/uniform-values.ts) keeps a value you have
  set for as long as the uniform keeps its name and type, pulling it back
  inside the range if the range moves. A control you have not touched follows
  the `default=` in the code.
- **Values reach the GPU without work in the frame.** GLSL ES 3.00 has no
  default values for uniforms, so PASS sets every one itself. The renderer
  looks up each uniform's location when the program or the set of uniforms
  changes ([uniforms.ts](src/renderer/uniforms.ts)); a frame only replays the
  stored numbers.

Drag a slider to set it, hold `Shift` while dragging for fine adjustment, and
double-click to reset. Arrow keys step a focused slider or stepper, and
`Shift` makes the step ten times larger.

## The interface

The interface is plain TypeScript and CSS with no UI framework. Each piece in
`src/ui/` is a small function that builds DOM and returns the few handles the
rest of the app needs.

- **Shell** ([app-shell.ts](src/ui/app-shell.ts)): a CSS grid with the top bar,
  two side panels and the preview. It owns the layout (panel widths, open
  panels and sections, the active tab) and saves it to `localStorage`, so the
  arrangement is remembered between visits. Stored data is validated on load.
- **Left panel**: the media inputs A and B, then the effect stack, then the
  library, which lists every effect by category. Click an effect to add it
  after the selected layer. Drag the line above the library to give it more or
  less of the panel; the stack and the library scroll separately.
- **Right panel**: Controls, Code and Info for the selected layer. The Info tab
  is read from the header comment of the shader itself
  ([shader-header.ts](src/shaders/shader-header.ts)).
- **Preview**: the canvas, with a strip beneath it for messages, the progress
  slider and the frame size.

Every colour, size and duration comes from
[tokens.css](src/styles/tokens.css). The rules behind them are in the
`pass-ui` skill.

### Keyboard shortcuts

| Key         | Action                      |
| ----------- | --------------------------- |
| `[`         | Toggle left panel           |
| `]`         | Toggle right panel          |
| `1` `2` `3` | Show Controls, Code or Info |
| `Ctrl` `.`  | Toggle overlay mode         |
| `H`         | Bypass the selected layer   |
| `Shift` `D` | Duplicate it                |
| `X`         | Delete it                   |
| `Ctrl` `O`  | Open a saved stack          |
| `Ctrl` `S`  | Save the stack as a file    |
| `?`         | Show the shortcut sheet     |

Sliders and the opacity number: drag to set, hold Shift for fine adjustment,
double-click to reset. Drag a layer by the handle at its left edge to reorder
it, and right-click a layer for Duplicate and Delete.

## Project structure

```
public/            static assets (sample images, video, favicon)
src/
  main.ts          app entry point
  renderer/        WebGL2 context, programs, textures, ping-pong framebuffers, pass graph, render loop
  shaders/
    common/        shared GLSL (noise, color, math helpers)
    presets/       one folder per effect: shader.frag (or shader.vert) + meta.json
  stack/           effect stack model: order, opacity, blend mode, bypass
  editor/          CodeMirror setup, GLSL error markers, compiled view
  controls/        uniform parser + auto-generated UI controls
  media/           image, video and webcam input
  export/          Three.js, plain WebGL, web component and GLSL exporters
  presets/         preset loading, saving, JSON import/export
  perf/            frame timing and per-pass cost estimates
  ui/              layout, panels, stack list, preset browser, info panel
  styles/          design tokens (CSS variables) and base styles
docs/              architecture notes + screenshots of each effect
```

## Technology

- Vite and strict TypeScript
- Raw WebGL2 for the renderer, with no rendering library in the core
- Three.js only as an export target

## License

[MIT](LICENSE)

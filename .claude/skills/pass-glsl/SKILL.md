---
name: pass-glsl
description: Shader conventions for PASS, the WebGL2 effects tool - the header block with its "interview line", the `@ui` uniform annotations that become controls, the built-in uniforms, the injected prelude, the line-by-line commenting rule, and the effect folder format (shader.frag + meta.json). Use this whenever you write, edit, review or explain any GLSL in PASS, add or change an effect or preset, or touch code that reads shader source (the uniform parser, the Compiled view, error markers, the exporters), even for a one-line shader tweak.
---

# PASS shader conventions

One shader file in PASS has five readers: the GPU, the controls parser, the
info panel, the exporters, and the author, who has to explain the effect out
loud in an interview. These conventions exist so a single file satisfies all
five with no second source of truth to drift out of step.

## Effect folder

Each effect lives in `src/shaders/presets/<effect-id>/`:

- `shader.frag`: the fragment shader. Owns the prose (name, what, how,
  interview line) and the controls (uniform annotations). A particle effect
  has a `shader.vert` instead (see "Particle effects").
- `meta.json`: the data that is not GLSL (category, tier and named presets).

The library is built from these folders at build time
(`src/shaders/effects.ts`), so adding a folder adds an effect. A folder whose
`meta.json` is missing or names an unknown category or tier stops PASS from starting,
with a message naming the effect.

`<effect-id>` is kebab-case and is the effect's stable identifier in saved
stacks, so do not rename a folder once it has shipped.

## Nothing hidden: the prelude

PASS never rewrites the author's source. It only prepends a fixed prelude and
expands `#include` lines, and the Compiled view shows the exact result. The
prelude is:

```glsl
#version 300 es
precision highp float;
#define PASS_QUALITY 1          // 0 = low, 1 = medium, high or ultra
#define PASS_LEVEL 2            // 0 = low, 1 = medium, 2 = high, 3 = ultra
uniform sampler2D uInput;       // the picture wired to the node's Image input
uniform sampler2D uInputB;      // the picture wired to its B input, for transitions
uniform sampler2D uDepth;       // the depth map wired to its Depth input: 0 nearest, 1 farthest
uniform sampler2D uFeedback;    // this pass's own output from the last frame
uniform sampler2D uPyramid;     // pyramid effects: the picture from the draw before this one
uniform sampler2D uPyramidDown; // pyramid effects: what this level held on the way down
uniform int uStage;             // pyramid effects: 1 going down, 2 coming back up, 0 the full-size draw
uniform int uLevel;             // pyramid effects: how many times the frame has been halved, from 0
uniform sampler2D uIterated;    // iterate effects: the picture the draw before this one made
uniform int uIteration;         // iterate effects: which draw this is, from 0, and uIterations for the result
uniform int uIterations;        // iterate effects: how many draws come before the result
uniform highp sampler2DArray uHistory; // history effects: the Image input's past frames, one a layer
uniform int uHistoryHead;       // history effects: the layer that holds this frame's picture
uniform int uHistoryFrames;     // history effects: how many layers hold a picture so far
uniform vec2 uResolution;       // render target size in pixels
uniform float uTime;            // seconds since the stack started
uniform float uDelta;           // seconds since the frame before this one
uniform vec2 uMouse;            // pointer position, 0-1, origin bottom-left
uniform float uProgress;        // transition progress, 0-1
uniform vec4 uSound;            // the sound input: level, bass, mid and treble, 0-1, all 0 without one
uniform int uOutput;            // which of the node's outputs is being drawn, from 0
in vec2 vUv;                    // 0-1 across the frame, origin bottom-left
out vec4 fragColor;             // the colour this pass writes, or the next state in a step
#line 1
```

A shader with a `@simulate` tag gets three more lines after the history
ones (see "Simulations"):

```glsl
uniform sampler2D uState;       // simulations: the state after the last step, at the state's own size
uniform sampler2D uState2;      // simulations: the second state, for a shader that keeps two
uniform int uStep;              // simulations: which step this draw is, from 0, or -1 for the picture
```

and one that also mentions `uState2` declares its two outputs with
locations instead of the last `out` line:

```glsl
layout(location = 0) out vec4 fragColor;  // the colour this pass writes, or the next state in a step
layout(location = 1) out vec4 fragState2; // simulations: the next second state, in a step
```

Quality has four levels. `PASS_QUALITY` is 0 only at Low, so the many
shaders written for two levels keep working; `PASS_LEVEL` counts all four,
for a shader whose cost can scale in more steps (ray steps, octaves, the
size of a neighbourhood).

`#line 1` resets the compiler's line counter so error line numbers match the
editor. When changing the prelude, change it in one place in the renderer
(`src/renderer/prelude.ts`) and update this file, the Compiled view and every
exporter together, because an export that omits a prelude line will not
compile.

An `#include "file.glsl"` line is replaced by the file's text between two
directives: `#line 1 N` before it, where N counts includes from 1, and
`#line <next> 0` after it, which returns to the author's file at the line
after the include. The compiler therefore reports an error in the author's
code as source 0 with the editor's line number, and an error inside an include
as source N. The Compiled view shades the prelude and every included line.

Because the prelude declares them, a shader must not redeclare the built-ins,
`vUv`, `fragColor`, the version or the precision. The built-in list is closed:
do not invent new ones inside a shader.

PASS detects what a pass needs from its source. A feedback buffer is allocated
only if the shader mentions `uFeedback`, the second input is bound only if it
mentions `uInputB`, and the depth input only if it mentions `uDepth`. Nothing
has to be declared in `meta.json`.

`uSound` is the sound input (a file, the microphone or a tab) measured into
four bands, the same four a slider can be driven by: level, bass, mid and
treble, each 0-1 and smoothed. Without a sound it is all 0, so an effect
that listens must look right in silence, usually by falling back to an
oscillator of its own while `dot(uSound, vec4(1.0))` is near 0.

## Pyramid effects

A blur wide enough to matter is too many texture reads for one pass. An effect
that needs one adds a tag to its header after `@interview`:

```glsl
 * @pyramid 6
```

PASS then draws the shader several times a frame, into a chain of textures
that halve in size (at most 8 levels):

| Draws         | `uStage` | `uLevel`      | `uResolution` | `uPyramid`                                      | `uPyramidDown`                  |
| ------------- | -------- | ------------- | ------------- | ----------------------------------------------- | ------------------------------- |
| N, going down | 1        | 1 up to N     | that level's  | the level above (level 1 reads the Image input) | not set                         |
| N-1, back up  | 2        | N-1 down to 1 | that level's  | the smaller level beneath                       | this level's going-down picture |
| 1, full size  | 0        | 0             | the frame's   | the top of the chain                            | not set                         |

`main` branches on `uStage`. Only the full-size draw is the effect's result,
and only it is blended, so the other draws may store whatever the effect
needs. The chain's textures are half floats like every other where the
browser allows, but 8 bits on the rare browser that cannot draw into half
floats, so store light as its square root (`storeLight` in `pyramid.glsl`)
or dark gradients will band there.

`pyramid.glsl` has the filters: `shrink(uv)` for the way down, `enlarge(uv)`
and `readHeld(uv)` for the way up, and `storeLight(light)` to write a level.
The effect must define `vec3 firstLevelLight(vec3 picture)`, which the include
calls for every tap of the Image input at level 1: Bloom keeps only the
highlights there and Blur keeps everything. Include `color.glsl` before it.

A pyramid effect always has the Image input, cannot be a particle effect, and
costs 2N-1 small draws that together shade about two thirds of a frame.

## Iterate effects

Some work is a loop over the whole picture: a jump flood, a relaxation
solve, a sort. An effect that needs one adds a tag to its header after
`@interview`:

```glsl
 * @iterate 13
```

PASS then draws the shader N times a frame (at most 32) into a pair of
textures of the pass's own, in turn, and once more for the result:

| Draws        | `uIteration` | `uIterated`                                    | Draws into                  |
| ------------ | ------------ | ---------------------------------------------- | --------------------------- |
| N iterations | 0 up to N-1  | the draw before; the Image input for the first | the pair, in turn           |
| 1 result     | N            | the last iteration                             | the node's output, as usual |

`uIterations` is N on every draw, so `main` branches on `uIteration <
uIterations`. Only the result draw leaves the node, and only it is blended.
Every wired input (`uInput`, `uInputB`, `uDepth`, the effect's own samplers)
is bound on every draw, so any draw can read the original pictures.

The pair is the frame's size at high quality and half of it each way at low
quality, where each iteration shades a quarter of the pixels; the result draw
is always the frame's size. `uResolution` is the size of the texture being
drawn into, so it is the pair's size in the iterations and the frame's in
the result. Never assume the two match: read the pair's size with
`textureSize(uIterated, 0)`, and in the result draw convert a frame pixel to
the pair's pixels by that size over `uResolution`.

The pair holds half floats (`RGBA16F`) where the browser can draw into them,
as every picture in the chain does (see "Precision"), so an iteration can
store numbers such as pixel positions or values outside 0-1. Read it with
`texelFetch` when it holds positions, so neighbouring values are not blended
into a third.

`jump-flood.glsl` has a jump flood: `jumpFloodSeed(insideShape)` for draw 0,
`jumpFloodStep()` for the draws after it, which jump from 2048 pixels down to
1 when the effect asks for 13 draws, and `floodSignedDistance(uIterated,
position)` in the result draw, where `position` is a point in the field's
pixels, not necessarily a pixel's centre. It answers in the field's pixels;
divide by the same scale to get frame pixels. Shape Wipe shows the whole
pattern, including the conversion.

An iterate effect always has the Image input, cannot be a particle effect or
a pyramid (a shader with both tags is a pyramid), and costs N draws more
than an ordinary effect: N full frames at high quality, N quarter frames at
low.

## Simulations

An effect whose picture grows over time (an ecosystem, a fluid, a crack
spreading) keeps a state of its own and steps it at a fixed rate. Its
header carries, after `@interview`:

```glsl
 * @simulate 4 0.5
```

The first number is how many steps the state takes for each sixtieth of a
second (at most 16), the second, optional, is the state's size as a share of
the frame each way (0.125 to 1, default 1). At Low and Medium quality the
state is halved again each way. The state is half floats (`RGBA16F`) where
the browser allows, so it holds signed values and values above 1.

PASS then draws the shader in two kinds of draw:

| Draw        | `uStep`   | Draws into        | `uState`            | `uResolution` | `uTime`             | `uDelta`       |
| ----------- | --------- | ----------------- | ------------------- | ------------- | ------------------- | -------------- |
| A step      | 0, 1, 2 … | the next state    | the state before it | the state's   | steps × step length | step length    |
| The picture | -1        | the node's output | the latest state    | the frame's   | the stack's time    | frame's length |

So `main` branches three ways:

```glsl
if (uStep == 0) { fragColor = /* the starting state */; return; }
if (uStep > 0)  { fragColor = /* the next state, from uState */; return; }
fragColor = /* the picture, drawn from the latest state */;
```

- **Time is fixed ticks.** A frame runs as many ticks of 1/60 s as the time
  that passed holds, at most four, so a simulation behaves the same at 30,
  60 and 144 frames a second and slows down rather than exploding on a slow
  machine. Integrate with `uDelta` in a step: it is the step's length,
  1/(60 × N) seconds, every time. Never use the frame's delta for state.
- **Step 0 is the starting state** and is drawn on the first frame, after a
  restart (the R key, or Restart under the preview) and on a new seed. It
  is drawn even while time is held, so a restart always shows where the
  system starts. Seed it from `uInput`, a hash of the position and the
  effect's seed: never from `uState`, which holds whatever came before.
- **Steps do not see the frame's pixels.** `uResolution` in a step is the
  state's size. Read a neighbour with `texelFetch(uState, pixel + offset, 0)`
  or with `texture(uState, vUv + offset / uResolution)`; the edges clamp.
  Write the step in frame units (frame heights, seconds), so the system
  looks the same at any state size and quality.
- **The picture is pure.** The picture draw only reads the state, so a node
  that simulates can have several outputs: each is a picture draw with its
  own `uOutput`, and the steps run once a frame whatever their number.
- **Wired inputs are bound in every draw**, so a step can read `uInput` (food,
  obstacles, a target), a field from a layer before it, `uMouse` and
  `uSound`.
- **Two states** if four channels are not enough: mention `uState2` and write
  `fragState2` beside `fragColor` in every step. Both are drawn by the same
  draw, so they cost one draw a step.
- **The state survives a resize** and a change to the shader: it is stretched
  into the new size, so tuning a constant does not start the system again.
  The R key does.
- **Guard against NaN and infinity.** One bad value spreads through a whole
  state in a few hundred steps. Keep divisors away from 0 and clamp what can
  grow (`clamp(next, -limit, limit)`).

A simulation that also mentions `uFeedback` keeps that too, but then has a
single output; use the state instead where you can.

## Particle simulations

A particle effect (`shader.vert`, `@particles N`) can carry `@simulate K`
too. Each point then has a state of its own, a `vec4`, kept in a buffer on
the GPU and stepped with transform feedback: no picture is drawn in a step,
the vertex shader runs once per point and what it writes to `vState` becomes
that point's state for the next step. The prelude adds:

```glsl
uniform int uStep;              // simulations: which step this draw is, from 0, or -1 to draw the points
in vec4 aState;                 // simulations: this point's state after the last step
out vec4 vState;                // simulations: this point's next state, written in a step draw
```

`main` branches the same three ways: at `uStep == 0` write the starting
state from `gl_VertexID` and a hash; at `uStep > 0` integrate `aState` by
`uDelta` and write `vState`; at `uStep == -1` place the point from `aState`
and set `gl_Position`, `gl_PointSize` and `vColor`. This is how a chaotic
system is drawn honestly: each point integrates its own trajectory rather
than being placed by a formula of the time. Keep the state bounded (wrap or
respawn points that leave) and finite. The three.js export cannot run
transform feedback, so a stack with a particle simulation exports to the
other formats only; the Export dialog says so.

## Kept frames

An effect that reads the past (echoes, slit scans, time offsets) asks for
the Image input's last frames:

```glsl
 * @history 16
```

PASS then keeps that many frames (at most 32) in `uHistory`, a texture
array used as a ring, at half the frame's size each way (a quarter at Low
and Medium) in 8 bits. A frame is kept only when time moves on, so a held
preview does not fill the ring with copies. `#include "history.glsl"` gives
`pastFrame(uv, framesAgo)`, which reads the input as it was that many frames
ago, blending between frames for a fractional number and never reading
further back than has been kept. A history pass always has the Image input.

## Sockets

Every effect is a node in the graph view, and its sockets are read from the
shader too (`src/stack/sockets.ts`), so there is still one source of truth.

- **Image.** Every node has the main input, `uInput`, even if the shader never
  reads it: it is what the layer's opacity and blend mode mix over, and what a
  bypassed node passes on.
- **Mask.** Every node also ends with a Mask input, `uLayerMask`, which no
  shader reads: the blend step lays the layer over its Image input only where
  the mask is bright, or opaque, as the layer's Mask group says (a Mask field
  always by its red channel), after the mask's invert and levels. So an
  effect never needs a mask of its own to be limited to part of the frame.
  `uLayerMask` is reserved: a shader must not declare it. An effect still
  declares a sampler of its own when the mask changes what it computes, as
  Mix's does.
- **B.** A shader that mentions `uInputB` gets a second input. It starts wired
  to media input B, which is what a transition wants.
- **Depth.** A shader that mentions `uDepth` gets a Depth input. Read its red
  channel: 0 is the nearest point of the scene and 1 the farthest, whichever
  way the file was drawn, because PASS turns a white-is-near map over before
  any effect sees it. It starts wired to the depth map that goes with the
  layer's picture: the Depth output of the nearest layer before it that has
  one, or media input D. With no depth map it reads 0, nearest, everywhere,
  so make sure the effect does something harmless then.
- **More inputs.** A sampler the shader declares for itself is one more input,
  labelled by its annotation:

  ```glsl
  uniform sampler2D uMask; // @ui label="Mask"
  ```

  One declaration per line, as for any uniform. A sampler has no control, so
  `label` is the only key that applies.

- **An input with no wire reads black.** If black would break the effect, add
  a `bool` uniform that turns the input on, as Mix does with its mask.
- **Fields.** A sampler can read a field, a picture that carries a quantity
  instead of a colour, by naming its kind:

  ```glsl
  uniform sampler2D uFlow; // @ui field="velocity" required
  ```

  The kinds and their contracts are in `src/stack/fields.ts`: Velocity (rg
  in frame heights a second), Density, Temperature (0 room, 0.25 melts, 0.5
  boils, 0.75 ionises), Pressure (signed), Nutrients (1 untouched, 0 used),
  Stress (1 breaks), Depth, Age (seconds), Mask, Energy, and Memory (rgb a
  picture, alpha its strength). The socket is labelled with the field's
  name unless `label` says otherwise. A field input is wired like Depth: to
  the nearest output of the same kind before the layer, or left unwired,
  when it reads 0, which every contract makes mean "none". `required` says
  the effect needs it to do its work, and the Info tab says so when it is
  not wired. A wire from an output of one kind to an input of another is
  refused; a picture output can be wired into a field input by hand.

- **Field outputs** are named after the field: `@outputs Image, Density,
Velocity` makes output 1 the Density field and output 2 the Velocity
  field. Write each to its contract, in red (and green for Velocity), so
  any later layer can read it; the field view under the preview draws them
  so a person can check. When the node is bypassed, a field output passes
  on the input of the same kind, or nothing.
- **Outputs.** A node has one output, Image, unless the header names several
  after `@interview`:

  ```glsl
   * @outputs Red, Green, Blue
  ```

  PASS draws the node once for each output that has a wire and sets `uOutput`
  to its number, counted from 0 in the order the tag lists them. `main`
  branches on `uOutput` and writes that output's picture. A feedback effect
  has a single output, because it can only be drawn once a frame.

- **An output named after an input stands for it.** When a node is bypassed
  or deleted, each of its outputs passes on the input with the same label,
  and the main input if there is none. An effect that moves the picture and
  reads depth, as Parallax does, therefore declares `@outputs Image, Depth`
  and writes the depth map moved the same way on output 1. The stack wires
  the depth effects after it to that output.

## Precision

Every picture a pass writes for the next, and every texture a pass keeps of
its own (`uFeedback`, pyramid levels, the iterate pair), is a half float,
`RGBA16F`, where the browser can draw into one (`EXT_color_buffer_float` or
`EXT_color_buffer_half_float`, which nearly every browser has). So:

- **A node may write values below 0 and above 1.** The next node reads them
  as they are: light brighter than white survives until something darkens
  it, and a Math node that multiplies by 4 can be undone by one that divides
  by 4. Only the copy to the screen, which is 8 bits, clips. Clamp to 0-1
  only where the effect itself needs it, such as before a formula that
  inverts a colour; Math and Mix leave it to their Clamp switch.
- **NaN and infinity travel too.** An 8-bit texture used to turn them into
  ordinary values; a half float keeps them, and a blur after the node spreads
  them into black squares. Keep a divisor away from zero, and never take
  `pow` or `sqrt` of a value that can go negative. Half floats also top out
  at 65504, so a feedback effect must not let its history grow without end.
- **Assume 8 bits still might happen.** On a browser without either
  extension the whole chain falls back to 8 bits and clips to 0-1. An effect
  should still look right there, which is why pyramids store light as its
  square root and Trails rounds its history to 255 levels.

## File anatomy

Write every `shader.frag` in this order:

1. Header block
2. `#include` lines
3. Annotated uniforms, grouped
4. Constants and helper functions
5. `void main()`

### 1. Header block

```glsl
/**
 * @name Film Grain
 * @what Adds fine animated noise, darkened corners and a slight colour
 *       fringe, so clean digital footage reads as shot on film.
 * @how  A hash function turns each pixel position and the time into a random
 *       brightness offset. A smooth falloff from the centre darkens the
 *       corners, and the red and blue channels are sampled slightly apart.
 * @interview Film grain is per-pixel noise re-seeded every frame, layered
 *            with a radial vignette and a small channel offset.
 */
```

- `@name` is the display name in the library and stack.
- `@what` is one or two sentences in plain language on the visible result.
- `@how` is two to four sentences on the technique, in the order the shader
  does it.
- `@interview` is one sentence the author could say out loud to explain the
  effect: name the technique and the one idea that makes it work. No hedging,
  no jargon that the `@how` text has not already explained.

The info panel reads all four tags from here, so keep them current when the
shader changes.

### 2. Includes

```glsl
#include "noise.glsl"
```

Paths resolve against `src/shaders/common/`. PASS expands the include in place
and restores line numbering with a `#line` directive. Put a helper in
`common/` only when at least two effects use it; otherwise keep it in the
shader, because a self-contained file is easier to read and to export. Files
in `common/` follow the same commenting rule as effects.

`noise.glsl` provides `hash(vec2)` (a random number 0-1 for a position),
`valueNoise(vec2)` (smooth noise, 0-1), `fbm(vec2)` (fractal noise, mostly
0.2-0.75, with fewer layers at low quality) and `dither(vec3 display, vec2
pixel)`, which adds about one level of noise to a display colour. Call
`dither` on the last line of any effect that makes smooth gradients of its
own, with `gl_FragCoord.xy` as the pixel. Use this `hash` for anything
random. Do not write the `fract(sin(dot(...)) * 43758.5453)` hash: it shows
grid patterns on some GPUs once its input gets large, which a particle index
or a frame counter soon does.

### 3. Annotated uniforms

Every uniform that is not a built-in becomes a control. The annotation is a
trailing comment that starts with `@ui`:

```glsl
uniform float uGrainAmount; // @ui label="Amount" group="Grain" min=0 max=1 step=0.01 default=0.18
uniform int uOctaves;       // @ui label="Detail" group="Noise" min=1 max=8 default=4
uniform bool uAnimate;      // @ui label="Animate" group="Grain" default=true
uniform vec3 uTint;         // @ui label="Tint" group="Leak" default=#ffd9a0
uniform vec2 uCenter;       // @ui label="Centre" group="Vignette" min=0 max=1 default=0.5,0.5
uniform float uSeed;        // @ui hidden default=1
```

| GLSL type | Control         | Keys                                 |
| --------- | --------------- | ------------------------------------ |
| `float`   | Slider          | `min` `max` `step` `default`         |
| `int`     | Integer stepper | `min` `max` `default`                |
| `int`     | Menu            | `options` `default`                  |
| `bool`    | Toggle          | `default` (`true` or `false`)        |
| `vec3`    | Colour swatch   | `default` (`#rrggbb`)                |
| `vec2`    | X and Y sliders | `min` `max` `step` `default` (`x,y`) |

All types accept `label`, `group` and the bare flag `hidden`. Values with
spaces are double-quoted.

An `int` that picks between a few named things takes `options`, a
comma-separated list in double quotes, and becomes a menu:

```glsl
uniform int uMode; // @ui label="Mode" options="Mix,Add,Multiply" default=0
```

The value is the option's place in the list, counted from 0, and `default` is
one of those numbers. `min` and `max` are ignored. One uniform per line, with the annotation on the same
line, because the parser works line by line.

GLSL ES 3.00 has no uniform initialisers, so `default` in the annotation is the
only place a default lives. Shipped effects annotate every uniform fully. A
uniform with a missing or partial annotation still gets a working control
(label from the name, range 0-1, default at the midpoint) so that a half-typed
line in the live editor never breaks the panel.

Any `float` control can be set to follow the sound input from the Controls
tab. That needs nothing in the shader: PASS sends the uniform a different
number each frame, kept inside `min` and `max`, so give a slider the range in
which the effect still looks right at both ends.

Each control maps 1:1 to one exported property, and the names are derived, not
configured:

| Where                   | Form          | Example        |
| ----------------------- | ------------- | -------------- |
| GLSL, Three.js, presets | uniform name  | `uGrainAmount` |
| Web component attribute | kebab, no `u` | `grain-amount` |

So name uniforms as you would want the public property to read: `u` followed
by PascalCase, a noun, no abbreviations (`uGrainAmount`, not `uGrAmt`).

When two layers of a stack declare the same uniform, an export works the
layer's name into both (`uBloomIntensity`, and `uBloom2Intensity` for a second
Bloom), so a name particular to the effect (`uGrainAmount` rather than
`uAmount`) keeps its exported name short.

### 4 and 5. Helpers and `main`

`main` writes the finished colour of the effect to `fragColor`. Do not
implement layer opacity or blend modes in a shader: PASS composites each layer
over its input in a separate, visible step, so an effect that also blended
would apply it twice.

## Particle effects

A particle effect is a vertex shader, `shader.vert`, whose header carries one
extra tag after `@interview`:

```glsl
 * @particles 60000
```

The number is how many points PASS draws. The shader runs once per point, with
`gl_VertexID` as the point's index, and sets three things: `gl_Position` (the
0-1 frame position stretched to -1..1), `gl_PointSize` (in real pixels, so
scale it by `uResolution.y`) and `vColor` (rgb is the colour, a is the
brightness).

Its prelude differs from the one above: there is no `uFeedback`, no pyramid
or iterate built-in, no `vUv` or `fragColor`, and it adds `uniform int uParticleCount;`
and `out vec4 vColor;`.
PASS links the shader with its own `src/renderer/point.frag`, which draws each
point as a soft round dot, clears the target to black and adds the points
together. The layer's blend mode composites the result, so the shader never
reads `uInput` to do that itself.

Without `@simulate` particles are stateless: nothing is stored between
frames, so a particle's position must be computed from its index, the time
and the uniforms alone (see "Particle simulations" for points that keep a
state).
Read textures with `textureLod(sampler, uv, 0.0)`, because a vertex shader has
no automatic choice of texture size. Everything else in this file (header,
annotations, comments, quality define, naming) applies unchanged.

`color.glsl` provides `LUMA_WEIGHTS` and `luminance(vec3)`, `toLinear` and
`toDisplay` (display values to amounts of light and back, the sRGB curve), and
`displayToOklab` and `oklabToDisplay` with their `lightToOklab` and
`oklabToLight` halves. Two rules follow from it:

- **Light adds in linear.** Anything that behaves like light, such as a blur,
  a glow or an exposure change, is worked out on `toLinear` values and bent
  back with `toDisplay` at the end.
- **Colours blend in OKLab.** A mix between two colours the user picked goes
  through `displayToOklab` and back, or its middle turns dull.

## Comment every line

The author is a visual designer growing into WebGL and must be able to explain
every effect in an interview, so the comments are part of the product, not
decoration. Every statement gets a plain-English comment, either on the line
above or trailing it.

- Say what the line achieves visually and why, not what the syntax does.
  `// push the sample point outward so the edges bend like a lens`, not
  `// multiply uv by 1.2`.
- Explain every constant: where the number comes from or what changing it does.
- Define a term the first time it appears (`// luminance: perceived brightness`).
- Keep the comment true. When the code changes, the comment changes with it.

```glsl
void main() {
  // Read the picture as it arrives from the previous pass.
  vec3 color = texture(uInput, vUv).rgb;

  // Measure how far this pixel is from the centre of the frame (0 at centre).
  float distanceFromCenter = distance(vUv, uCenter);

  // Fade from 1 inside the radius to 0 at the corners; smoothstep avoids a
  // visible ring where the darkening begins.
  float vignette = smoothstep(uRadius, uRadius - uSoftness, distanceFromCenter);

  // Darken the picture toward the corners by the chosen amount.
  color *= mix(1.0 - uStrength, 1.0, vignette);

  // Write the result, fully opaque.
  fragColor = vec4(color, 1.0);
}
```

## Conventions inside the shader

- **Coordinates.** `vUv` and `uMouse` run 0-1 with the origin at the bottom
  left. For anything that must stay round or square on screen, correct for
  aspect with `uResolution.x / uResolution.y`.
- **Inputs are already fitted.** `uInput`, `uInputB`, `uDepth` and `uFeedback`
  are the same size as the render target. Media is fitted to the frame before
  the first effect, so a shader never handles media aspect ratio.
- **Alpha.** Write `1.0` unless the effect is specifically about transparency.
- **Naming.** Uniforms `uPascalCase`, functions and locals `camelCase`,
  constants `UPPER_SNAKE_CASE`. Use whole words: `distanceFromCenter`, not `d`.
- **Quality.** Guard the expensive path with the quality define, and make the
  low path a cheaper version of the same look, not a different effect:

  ```glsl
  #if PASS_QUALITY == 1
  const int BLUR_TAPS = 13; // high: smoother blur
  #else
  const int BLUR_TAPS = 5; // low: fewer texture reads, slightly blockier
  #endif
  ```

- **Time.** Anything that builds up from one frame to the next, which means
  every feedback effect, moves by `uDelta` and not by a fixed amount each
  frame, or it runs twice as fast on a screen that draws twice as often. A
  share kept per frame becomes `pow(share, uDelta * 60.0)`, so the controls
  still read as "per frame at 60 a second". The history may be 8 bits a
  channel (see "Precision"): when a frame may change it by less than half a
  level, round it up or down at random (`floor(levels + hash(...))`) so the
  change is right on average, as Trails does. `uDelta` is 0 when a frame is drawn twice for the same
  moment and never more than a tenth of a second.
- **Cost.** Texture reads dominate the cost of a pass, so count them. Prefer
  constant loop bounds, avoid branches that depend on per-pixel data where a
  `mix` or `step` does the job, and never read `uFeedback` unless the effect
  needs it, since mentioning it allocates a buffer.
- **Defaults are tasteful.** An effect dropped onto the stack with default
  values should look restrained and usable. Dramatic settings belong in a
  preset.

## meta.json

```json
{
  "category": "Post",
  "tier": "essential",
  "presets": [
    { "name": "Fine 35mm", "values": { "uGrainAmount": 0.12, "uVignetteStrength": 0.25 } },
    { "name": "Pushed 16mm", "values": { "uGrainAmount": 0.4, "uVignetteStrength": 0.5 } }
  ]
}
```

- `category` is one of `Post`, `Distort`, `Generative`, `Biological`,
  `Mathematical`, `Optical`, `Fluid Systems`, `Image & Environment`,
  `Living Systems`, `Optical Phenomena`, `Time & Memory`, `Mathematical
Anomalies`, `Physical Transformations`, `Transition`, `Particles`,
  `Stylize`, `Feedback`, `Utility`. The five after Image & Environment hold
  the emergent systems (see "Emergent systems"). Utility is for
  nodes made to be wired to other nodes in the graph view, such as Mix and
  Math. The five after Generative hold the visuals: whole pictures made by
  one shader, grouped by subject (see "Visuals").
- `tier` is `essential`, `common` or `specialist`: how much the effect
  matters, which orders it within its category in the library and colours its
  dot. Essential is where most work starts, specialist a narrow job. Keep
  essential to a few effects, or the ranking says nothing.
- Ship two or three presets per effect. An effect with no controls has an
  empty `presets` list. A preset lists only the values that
  differ from the annotation defaults, keyed by uniform name.
- Values are written by type: a number for `float` and `int`, `true` or
  `false` for `bool`, `"#rrggbb"` for `vec3` and `[x, y]` for `vec2`. A value
  of the wrong kind, or for a uniform the shader does not have, is ignored.
- The first preset may have empty `values`. It then names the default look,
  and the preset menu lists it in place of a generic "Default".
- Name presets for the look they give (`Fine 35mm`), not their settings
  (`Low grain`), and keep the names plain: no jokes, no exclamation marks.

## Visuals

A visual is an effect that draws a whole, art-directed picture by itself: a
ferrofluid, a Chladni plate, a thin section under polarisers. It follows
every rule above, and a few of its own:

- **Four presets, named the same way.** The first names the default look and
  has empty `values`; then `Minimal` (restrained, with room around it),
  `Complex` (layered and dense) and `Experimental` (a reading that pushes
  the shader somewhere unexpected). The three variations are settings of one
  shader, never a second copy of it.
- **Uniform names carry the effect's word** (`uGyroidThickness`), since a
  stack may hold several visuals and an export names a property after its
  uniform.
- **A seed where the picture has an arrangement.** `uniform int uXxxSeed;`
  with `label="Seed"` picks another arrangement of the same look, and the
  same seed always gives the same picture.
- **Ray steps are a control.** A ray-marched visual has
  `uniform int uXxxSteps;` in a `Quality` group as its loop limit, lowered
  again at low quality, so its cost can be set to the machine.
- **The pointer rests at the centre.** `uMouse` is (0.5, 0.5) until the
  pointer enters the preview, and in a still or an export it stays there, so
  that must be the resting look. A response to the pointer is gentle and
  scaled by a `Pointer` control that 0 switches off.
- **A scene that is filtered afterwards is two draws.** Brutalist
  Architecture and Human Portrait use `@iterate 1`: the first draw renders
  the scene into the pass's own texture, with whatever the second draw
  needs in its four channels, and the result draw reads it as often as its
  filter requires. Marching the scene again for every tap of a filter would
  cost many times more. Neon Cityscape uses `@iterate 2`, with the wet
  ground's reflection as a draw of its own between the city and the tape.
- **A simulation keeps its state in the picture.** Ink Diffusion and Orbital
  Patterns read `uFeedback`. What a feedback effect writes is both what is
  shown and what it remembers, so the state has to be the picture itself.
  PASS starts the memory with an alpha of 0; writing 1 marks a pixel as
  known.
- **The docs picture is the library's still.** `docs/screenshots/<id>.webp`
  is what the library shows beside the effect's row, so it is drawn at the
  moment the visual looks like itself. Say under it in `docs/effects.md`
  when that is not two seconds in.

## Emergent systems

The emergent systems are visuals (every rule of "Visuals" applies) that
keep state, read the past or hand fields on. On top of those rules:

- **Simulate with `@simulate`, not `uFeedback`.** A state stepped at a fixed
  tick is frame-rate independent, restarts cleanly and can have several
  outputs; a feedback picture is none of those.
- **Hand on what you compute.** A system that has a density, a velocity or a
  temperature declares it as an output (`@outputs Image, Density`) so a
  later layer can read it, and a system that responds to one declares a
  field input for it, so systems wire together in the graph.
- **Name the science honestly.** `@how` says which model is used and where
  it is a simplification: a lattice Physarum, a single-scattering sky, a
  wave packet that is not a solution of the full Schrödinger equation.
- **Calm, legible, recognisable when held.** Hold the preview (Space) at any
  moment: the frame must read as the system it is, with structure and not
  noise. No rainbow ramps, no neon, no bloom-for-the-sake-of-it, no
  flickering faster than a slow breath.
- **Every control does something visible** within a few seconds, at the
  default values of the others, and its range stays stable at both ends.
- **A seed** (`uXxxSeed`, an `int`) changes the arrangement and is read only
  in step 0, so the New seed button grows a new system.

## Building on someone else's shader

Copy or adapt code only from sources under MIT, BSD, ISC, Apache-2.0, zlib,
CC0 or the public domain. Never from GPL code, from anything marked
non-commercial (the Shadertoy default), or from code with no licence. Then:

- Rewrite it to these conventions: PASS's uniform names, whole-word
  identifiers and a comment on every statement. The author has to be able to
  explain it.
- Credit it in a plain comment under the header block: the work, its author,
  where it came from and its licence. The credit travels with the shader into
  every export.
- Add it to `THIRD-PARTY-NOTICES.md`, with the licence text if the licence
  asks for that.

## Before you finish a shader

- The header has `@name`, `@what`, `@how` and `@interview`, and all four still
  describe the code.
- Every non-built-in uniform has a full `@ui` annotation with a sensible range
  and a restrained default, and every sampler it declares has a `label`.
- Added to a chain from the library, with all its inputs on the same picture,
  the node still shows something sensible.
- Every statement has a plain-English comment and every constant is explained.
- It compiles at all four quality levels, and the Compiled view shows nothing
  the editor and the prelude do not account for.
- A simulation starts again cleanly on Restart, holds still while time is
  held, and stays finite after minutes of running.
- `meta.json` has a valid category and two or three presets whose keys match
  real uniforms.

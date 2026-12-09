# How PASS is built

This page is the map of the code: which folder owns what, how a change travels
from the interface to the screen, and what happens inside one frame. The
[README](../README.md) explains each feature in more depth; this page is for
finding your way around.

## The idea in one paragraph

PASS draws a picture by running a list of render passes. A pass is one shader
drawn over the whole frame into a texture, and the next pass reads that
texture as its input. The stack you build in the interface is plain data that
describes those passes and the wires between them. A function with no GPU in
it turns that data into a plan, the ordered list of draws a frame needs. The
renderer follows the plan sixty times a second, and the exporters write the
same plan out as code.

## The modules

```
src/ui   src/graph   src/controls   src/editor     the interface
               |   ^
          asks |   | reports what changed
               v   |
           src/stack                               the stack, as plain data
               |
               v
   src/renderer/frame-plan.ts                      data in, a list of draws out
         |             |
         v             v
   src/renderer    src/export                      draw the plan, or write it as code
```

`src/shaders/` and `src/presets/` supply what goes into the stack (effects,
presets and saved files), and `src/media/` supplies the pictures the renderer
reads and the sound that controls can follow.

| Folder          | Owns                                                                | Start reading at                                       |
| --------------- | ------------------------------------------------------------------- | ------------------------------------------------------ |
| `src/renderer/` | Everything that touches WebGL: programs, textures, targets, a frame | [renderer.ts](../src/renderer/renderer.ts)             |
| `src/stack/`    | The stack as data: layers, wires, sockets and the order layers run  | [stack.ts](../src/stack/stack.ts)                      |
| `src/graph/`    | The node graph view. It draws the stack and keeps no copy of it     | [graph-view.ts](../src/graph/graph-view.ts)            |
| `src/shaders/`  | The effect library and the shared GLSL the effects include          | [effects.ts](../src/shaders/effects.ts)                |
| `src/controls/` | Reading `@ui` annotations and building controls from them           | [uniform-parser.ts](../src/controls/uniform-parser.ts) |
| `src/editor/`   | The CodeMirror editor, error markers and the Compiled view          | [source-editor.ts](../src/editor/source-editor.ts)     |
| `src/media/`    | Every kind of media input, the sound input, file drops, the pointer | [media-input.ts](../src/media/media-input.ts)          |
| `src/export/`   | Turning a stack into a web page, a web component, three.js or GLSL  | [export-model.ts](../src/export/export-model.ts)       |
| `src/presets/`  | Effect presets, and saving, opening and validating stack files      | [stack-file.ts](../src/presets/stack-file.ts)          |
| `src/perf/`     | Frame timing and the quality and render scale settings              | [frame-timer.ts](../src/perf/frame-timer.ts)           |
| `src/ui/`       | The shell, panels, menus, dialogs and shortcuts                     | [app-shell.ts](../src/ui/app-shell.ts)                 |
| `src/styles/`   | Design tokens and the CSS built on them                             | [tokens.css](../src/styles/tokens.css)                 |

[main.ts](../src/main.ts) is the only file that knows about all of them. It
creates the stack, the renderer and the panels, and connects them: a change in
the stack is passed to the renderer and to whichever panels show it.

Three boundaries keep the rest simple.

- **Only `src/renderer/` calls WebGL.** Every other module describes what it
  wants (a stack, a shader source, a uniform value) and the renderer does it.
- **`src/stack/` is data.** It knows nothing about the page or the GPU. The
  interface asks it to change, it reports what changed, and everything else
  follows.
- **Views keep no copies.** The stack list and the graph view are drawn from
  the stack each time it changes. There is one document, so the two views
  cannot disagree.

## The stack

A stack ([layer.ts](../src/stack/layer.ts)) is a list of layers and one wire
that says what the output reads. Each layer holds:

- its shader source, in full, as the user last left it
- a bypass switch, an opacity and a blend mode
- the values its controls have been set to, by uniform name
- a wire for each of its inputs, saying which picture feeds it: a media input
  or an output of another layer
- its place in the graph view

The inputs a layer has are not stored. They are read from its shader
([sockets.ts](../src/stack/sockets.ts)): `uInput`, `uInputB` if the shader
mentions it, and any `sampler2D` it declares for itself.
[topology.ts](../src/stack/topology.ts) refuses a wire that would make a layer
depend on itself, and sorts the layers into an order they can run in.

A stack also holds a timeline ([timeline.ts](../src/stack/timeline.ts)): an
ordered list of shots, each a picture source and how long it holds, a
transition after each shot but the last (a layer, a duration and an easing
curve, or no layer for a cut), and whether to loop. A transition names its
layer by id, so removing the layer turns it into a cut and loading a file
renames it with the layers. `sampleTimeline` turns a moment into what shows:
the shot in A, the shot in B, which transition runs and its eased progress.
It is a pure function, like `planFrame`, and allocates nothing. The
timeline also holds tracks of keys, one per animated slider, named by layer
id and uniform; `sampleKeys` gives a track's value at a moment, eased by the
same curves. Removing a layer removes its tracks, and duplicating one copies
them.

## From an edit to the screen

What happens when you type in the Code tab:

1. The editor reports the new text and [main.ts](../src/main.ts) stores it on
   the layer with `stack.setSource`. 300 ms after typing pauses, the layer is
   compiled.
2. [prelude.ts](../src/renderer/prelude.ts) builds the text that goes to the
   GPU: a fixed prelude, then the shader with each `#include` replaced by the
   shared file. `#line` directives keep the compiler's line numbers equal to
   the editor's. This text is what the Compiled view shows.
3. [effect-pass.ts](../src/renderer/effect-pass.ts) compiles and links it. If
   that fails, the layer keeps the program it had, and the compiler's log goes
   back to the editor, where [shader-errors.ts](../src/editor/shader-errors.ts)
   turns it into line markers.
4. If it succeeds, [uniform-parser.ts](../src/controls/uniform-parser.ts)
   reads the `@ui` annotations, the Controls tab is rebuilt, and the values
   are handed to the renderer, which looks up each uniform's location once.
5. The inputs or outputs the shader has may have changed, so the renderer
   plans the frame again.

Moving a slider is shorter: the control stores the value on the layer, and the
renderer copies the number into the array the next frame sends.

## Planning a frame

[frame-plan.ts](../src/renderer/frame-plan.ts) holds `planFrame`, a function
that takes the layers and the output wire and returns a list of steps. It
calls nothing on the GPU, so it can be read, tested and reused without one.

- **It works backward from the output.** It follows the output's wire to a
  layer, then that layer's wires to the layers that feed it, and so on. A
  layer the output does not depend on never appears in the plan, and every
  layer comes after the ones it reads.
- **It skips what cannot or need not run.** A bypassed layer, or one whose
  shader has never compiled, is replaced by whatever feeds its main input. A
  node with several outputs passes on, for each, the input of the same name,
  so a bypassed Parallax hands its depth map on as the depth map.
- **It decides whether a blend is needed.** At full opacity in Normal mode,
  with nothing wired to the layer's Mask input, the effect's result is
  already the layer's result. Otherwise the step is marked as blended, and
  the renderer draws the effect to one side and mixes it over the layer's
  main input in a second draw, through the mask when there is one. The step
  records which picture the mask is, whether to read its brightness, its
  alpha or, for a Mask field, its red channel, and the layer's invert and
  levels. The renderer's mask view draws that same reading to the screen in
  grey, through `blend.frag` itself, so what it shows cannot drift from what
  the blend does.
- **It hands out textures.** A pass cannot draw into a texture that something
  still has to read. Each step is given a texture from a pool that is free at
  that moment, and a texture is free again after its last reader has run. A
  straight chain needs two, which is the classic ping-pong. A graph with
  branches needs one more for each picture it has to keep.

The plan is rebuilt when the stack's shape changes, never during a frame.

## The life of a frame

`requestAnimationFrame` calls [render-loop.ts](../src/renderer/render-loop.ts)
once per display refresh. It passes the time to
[main.ts](../src/main.ts), which adds the pointer position and the progress
value and calls `Renderer.render`
([renderer.ts](../src/renderer/renderer.ts)). The frame has three parts.

1. **Fit the media.** For each media input the plan reads, the picture is
   uploaded to a texture at its own size. An internal pass
   ([fit.frag](../src/renderer/fit.frag)) then places it in the frame, cropped
   to fill it or shrunk to show all of it, and stores it in a render target.
   A video or a live source is uploaded and fitted every frame. Anything else
   is done again only when the source's `revision` number has moved, which is
   how text, vector art and image sequences say that their canvas changed.
   Effects therefore never deal with aspect ratio. The depth input goes
   through the same pass, which also turns a white-is-near depth map over, so
   that `uDepth` is 0 at the nearest point whichever way the file was drawn.
   A media input nothing reads is not uploaded, and an empty one reads black.
   A 3D model skips the upload and the fit. Its source
   ([model-input.ts](../src/media/model-input.ts)) works out the camera's
   matrix before the frame, and [model-pass.ts](../src/renderer/model-pass.ts)
   draws the meshes with it into buffers of its own, which have a depth
   buffer and four samples a pixel, then averages those into the same render
   target a picture would be fitted into. It is the only draw in PASS that is
   not a full-screen triangle or a set of points, so it puts back every piece
   of state it changes (the depth test, face culling, blending) before the
   steps run. A model whose camera is still is not drawn again. The same
   draw writes a second picture, the distance of each pixel from the camera
   as a grey, through a second colour attachment. When the depth input is
   set to the model's own depth, that picture is averaged into the depth
   input's render target, so no depth file is needed and the two cannot
   drift apart. A model with an animation is posed before the frame too
   ([model-animation.ts](../src/media/model-animation.ts)): each animated
   node's position, turn and size are read from the clip at the moment the
   clock has reached, and the matrices are multiplied down the node tree
   into arrays made when the model was loaded. A skin adds one matrix for
   each bone, which the model pass sends as a row of a float texture, and
   [model.vert](../src/renderer/model.vert) moves each corner by the bones it
   is tied to. A mesh's morph targets sit in a second float texture, sent
   once, and the same shader adds them in by the weights of the moment.
2. **Run the steps.** For each step in the plan, the renderer binds the
   step's program and its framebuffer, sets the viewport, binds the input
   textures, sends the uniforms and draws one triangle that covers the frame
   ([fullscreen.vert](../src/renderer/fullscreen.vert)). A blended step is
   followed by [blend.frag](../src/renderer/blend.frag). A feedback effect
   reads its own last result and swaps its two textures afterwards. A particle
   effect draws points with additive blending, not a triangle. A pyramid
   effect, one whose header carries `@pyramid`, is drawn several times within
   its step ([effect-pass.ts](../src/renderer/effect-pass.ts)): down a chain
   of textures that halve in size, back up it, and once more at full size. The
   chain belongs to the pass and is made when the shader compiles, so the plan
   and the texture pool see a pyramid effect as one step like any other. An
   iterate effect, one whose header carries `@iterate`, works the same way
   with a pair of half-float textures of its own, the frame's size at high
   quality and half of it each way at low: it is drawn
   into them in turn, each draw reading the last, and then once more into
   the step's target. Shape Wipe uses this for a jump flood, which needs
   pixel positions kept between draws at more than 8 bits.
3. **Present.** The picture the output is wired to is copied to the canvas.
   Until this copy every picture is a half float where the browser allows
   (`chainFormat` in [render-target.ts](../src/renderer/render-target.ts)),
   so values outside 0 to 1, and steps finer than 8 bits can hold, pass from
   step to step. The canvas holds 8 bits, so this copy is the one place the
   picture is clipped and rounded. The fitted media are kept in 8 bits,
   which is what they arrive in, and a browser that cannot draw into half
   floats gets 8 bits throughout.

Before the frame is drawn, the sound is measured.
[audio-bands.ts](../src/media/audio-bands.ts) reads the spectrum from a Web
Audio analyser, sums it into four bands and lets each value rise fast and fall
back slowly, by the time since the last frame. For every slider that follows a
band, [main.ts](../src/main.ts) works out the value for this frame
([audio-drive.ts](../src/media/audio-drive.ts)) and hands it to the renderer with
`driveUniform`, which changes the number the pass sends and leaves the value
the user set where it is. A model's shape key that follows a band is moved
the same way, with the input's `driveShape`, before the inputs are brought up
to date, so the model is posed with this frame's weight. So is a slider of
its camera, with `driveCamera`: the sliders and their ranges are one list
([model-camera.ts](../src/media/model-camera.ts)) that the panel builds its
controls from and the frame reads its limits from. The list of driven sliders is rebuilt when the stack
changes, never in the frame. The meter in the sound's row and the marks on the
driven sliders are drawn by a separate `requestAnimationFrame` loop that runs
only while there is a sound, so the render loop still never touches the page.

While a timeline plays, [timeline-player.ts](../src/media/timeline-player.ts)
moves its clock by the time since the last frame, at most a tenth of a
second, and samples the timeline. When the shots on show change, main.ts
hands them to the renderer as inputs A and B, which uploads and fits them
like any picture. Then every layer gets a progress of its own with
`driveProgress`: the running transition's layer the eased progress, and every
other layer 0, so the transitions that are not running pass input A through.
It is the same kind of override as `driveUniform`, a number the pass sends
in place of the frame's, and it changes nothing in the stack or the plan.
A slider with keys is in the same list as the sliders the sound drives,
built outside the frame: the frame samples its keys at the clock's time,
holds the value inside the slider's range, lets the sound move it if it is
driven, and sends it with `driveUniform`. The value set in the stack stays
as it was, and returns when the keys go.

Nothing in the frame allocates memory, looks up a uniform location or touches
the page. Each step sets all the state it needs and relies on nothing the step
before it left behind.

If the browser takes the WebGL context away, the renderer stops drawing. When
the context comes back, everything on the GPU has gone with it, so the
renderer makes its textures again and each pass compiles the last source that
worked for it. That is why a pass keeps its source and not only the program.
A model's meshes, pictures, morph targets and bone textures are sent again
from the data its source holds.

## Measuring

[frame-timer.ts](../src/perf/frame-timer.ts) averages the time between frames.
That shows whether PASS keeps up with the display. How long the GPU itself
spends is measured with a timer query
([gpu-timer.ts](../src/renderer/gpu-timer.ts)), whose answer arrives a few
frames later. Only one query can run at a time, so in the Frame and passes
mode each frame times one step in turn.

## Exporting

An export is the plan, written down.
[export-model.ts](../src/export/export-model.ts) calls the same `planFrame`
the preview uses and stores the result as plain data: each step, each shader
as the text the Compiled view shows, and each control with its value. It also
lists the controls that follow the sound, each with its band, its amount and
the range it is held inside, and the preview's Sensitivity and Smoothing.

The code that draws that data outside PASS is kept as ordinary files:
[runtime-player.js](../src/export/runtime-player.js) for plain WebGL2, with
[runtime-page.js](../src/export/runtime-page.js) and
[runtime-component.js](../src/export/runtime-component.js) around it, and
[runtime-three.js](../src/export/runtime-three.js) for a three.js renderer.
[runtime-audio.js](../src/export/runtime-audio.js) is inlined into all of
them: it measures a sound the way `audio-bands.ts` does, number for number,
and wires up whatever `setAudio` is given.
[runtime-timeline.js](../src/export/runtime-timeline.js) is inlined only when
the stack has a timeline: it times and eases it the way `timeline.ts` does,
number for number, and the player hands each layer its progress from it and
sets each keyed control from `valueOf(track)` before the sound moves it. The
export model writes the timeline as holds, and for each transition the place
of its layer in the plan, its length and its curve.
[runtime-values.js](../src/export/runtime-values.js) reads a control's value
from an attribute, for the element and the package below. An exporter reads
these files as text and fills in the data.

The Player file ([player-file.ts](../src/export/player-file.ts)) is the same
data with no code at all, and the PASS Player package in
[player/](../player/README.md) plays it. Its build joins the runtime files
into one module, `virtual:pass-runtime`, with the plugin in
[player/vite-runtime.ts](../player/vite-runtime.ts), so the package and the
exports draw with the very same code and cannot drift apart. The package adds
only what a site needs around it: reading and checking the file, a frame loop
that keeps the canvas sharp, and the `<pass-player>` element. The file says
which version it is ([player-format.ts](../player/src/player-format.ts)), and
a player refuses a file newer than it reads rather than drawing it wrong.
The gallery in [gallery/](../gallery/) plays its pieces with the package's
source through the same plugin, and links each piece back into the studio
with `?stack=` ([stack-link.ts](../src/presets/stack-link.ts)). The export
code is loaded the first time the Export dialog is opened, so it costs nothing at
start-up.

Because the preview and the exports share one plan, an export cannot wire or
blend a stack differently from the preview. That is checked by drawing the
same stack with the renderer, the exported player and the three.js module and
comparing the pixels.

## Where things are saved

| What                                    | Where                                    | Code                                                |
| --------------------------------------- | ---------------------------------------- | --------------------------------------------------- |
| The stack you are working on            | `localStorage`, key `pass.stack`         | [stack-storage.ts](../src/presets/stack-storage.ts) |
| Which saved stack it is, and if edited  | `localStorage`, key `pass.stack-session` | [stack-storage.ts](../src/presets/stack-storage.ts) |
| Saved stacks (Chrome and Edge)          | A folder on disk, one folder a stack     | [stack-folder.ts](../src/presets/stack-folder.ts)   |
| The stacks folder, between visits       | IndexedDB `pass`, store `handles`        | [stack-folder.ts](../src/presets/stack-folder.ts)   |
| A stack you import or export            | A JSON file, validated when it is read   | [stack-file.ts](../src/presets/stack-file.ts)       |
| Panel sizes, open sections, the tab     | `localStorage`, key `pass.layout`        | [layout-store.ts](../src/ui/layout-store.ts)        |
| Quality, render scale, the readout mode | `localStorage`, key `pass.perf`          | [perf-settings.ts](../src/perf/perf-settings.ts)    |

Everything read back from storage or from a file is checked before it is
used. Settings that belong to the machine, such as quality, are never written
into a stack file. Which sliders follow the sound is part of the stack and is
saved with it. So are the inputs ([saved-inputs.ts](../src/presets/saved-inputs.ts)):
a sample by its address, which must be one of PASS's own, text with its
settings, a model's camera, fits, which end of the depth map is near, and
the sound with its Sensitivity and Smoothing. A stack's folder keeps copies
of the user's own pictures, models and fonts, by a name that cannot reach
outside the folder; a video, a sound file and the live sources are kept by
name and asked for again. The timeline is part of the stack. A sample shot is saved by its address, which
must be one of PASS's own samples when it is read back; a shot from a file
keeps only its name, and waits for the file to be chosen again.

## The screenshots

The pictures in [effects.md](effects.md) are drawn by PASS's own renderer,
one stack per effect, and the interface pictures in the README are the app in
a headless browser at 1440 by 900. Both are taken by scripts kept outside the
repository.

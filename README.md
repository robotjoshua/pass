# PASS

A real-time WebGL2 tool for designing, stacking, tuning and exporting
post-processing and transition effects for the web.

**[Open PASS](https://robotjoshua.github.io/pass/studio/)** ·
**[See the gallery](https://robotjoshua.github.io/pass/)**

![PASS with a four-layer stack: a gradient, particles gathering into the word PASS, trails and film grain, with the node graph open under the preview](docs/screenshots/interface.webp)

Effects chain together as a stack of render passes: the output of one becomes
the input of the next. PASS lets you build that stack, rewire it as a node
graph, edit each shader live, tune it with controls generated from its
uniforms, and export the result as Three.js, plain WebGL, a web component or
raw GLSL.

- **A stack and a graph.** Layers with bypass, opacity, blend modes and
  masks, and the same layers as nodes with wires for branching and merging.
- **83 effects**, each one shader commented line by line: post-processing,
  distortion, transitions, generative backgrounds, particles, feedback,
  utility nodes, eighteen visuals that draw a whole picture of their own,
  from a ferrofluid to a city at night, and thirty emergent systems that
  grow, remember and act on the picture, from a slime mould foraging over it
  to a black hole bending it. See them all in
  [docs/effects.md](docs/effects.md).
- **Simulations, memory and fields.** An effect can keep a state from frame
  to frame, read the frames before this one, and hand a field such as
  Velocity or Nutrients to the layers after it. Seventeen compositions show
  layers acting on each other.
- **A live editor.** Shaders recompile as you type, errors land on the right
  line, and a failed compile never blanks the preview.
- **Controls from code.** A comment on a uniform turns it into a slider, a
  switch, a colour or a menu.
- **Nothing hidden.** The Compiled view shows the exact text sent to the GPU.
- **Exports that run as they are**: a web page, a web component, a three.js
  module, GLSL, a PNG or a WebM.
- **A raw WebGL2 renderer** with no rendering library, and GPU timings for
  the frame and for each pass.
- **A player and a gallery.** The PASS Player package plays an exported
  stack on any site, and the gallery in `gallery/` shows pieces made in PASS
  playing live, each one a link back into the studio.

## Documentation

- This README explains how each part of PASS works and where its code is.
- [docs/architecture.md](docs/architecture.md) is the map: the modules, how an
  edit reaches the screen and what happens inside a frame.
- [docs/effects.md](docs/effects.md) shows every effect with a picture and the
  idea behind it in one sentence.
- [docs/compositions.md](docs/compositions.md) shows the compositions and
  how their layers act on each other.
- [CHANGELOG.md](CHANGELOG.md) lists what each version added.

## Requirements

- Node.js 20 or newer
- A browser with WebGL2

## Using PASS online

PASS runs in the browser at
[robotjoshua.github.io/pass/studio](https://robotjoshua.github.io/pass/studio/),
with nothing to install. It is also an app: in Chrome or Edge, click the
install icon at the right of the address bar, or find Install in the
browser's menu. It then opens in a
window of its own, with an icon in the Start menu or the Dock, and works
offline after its first visit.

The online studio is the whole tool except the parts that write into this
repository, which need the dev server: the Claude tab, Save to library and
the scratch's file.

## Getting started

```sh
npm install
npm run dev
```

Then open the URL Vite prints (http://localhost:5173 by default).

## Scripts

| Script                 | What it does                                                    |
| ---------------------- | --------------------------------------------------------------- |
| `npm run dev`          | Start the dev server with hot reload                            |
| `npm run build`        | Typecheck, then build to `dist/`                                |
| `npm run preview`      | Serve the production build locally                              |
| `npm run typecheck`    | Run the TypeScript compiler without output                      |
| `npm run lint`         | Lint with ESLint                                                |
| `npm run format`       | Format with Prettier                                            |
| `npm run check`        | Typecheck, lint and format check together                       |
| `npm run build:player` | Build the PASS Player package to `player/dist/`                 |
| `npm run dev:gallery`  | Start the gallery's dev server                                  |
| `npm run build:site`   | Build the gallery and the studio to `site/`                     |
| `npm run validate`     | Draw and check every effect, preset and composition (see below) |

## How rendering works

PASS draws with raw WebGL2. Every pass is one oversized triangle that covers
the frame, so the fragment shader runs once per pixel
([fullscreen.vert](src/renderer/fullscreen.vert)). The one exception is a 3D
model used as an input, which is drawn as real geometry before the effects
run ([model-pass.ts](src/renderer/model-pass.ts)).

A frame has three parts ([renderer.ts](src/renderer/renderer.ts)):

1. **Fit.** Each media input is uploaded to a texture at its own size, then an
   internal pass places it in the frame and stores the result in a render
   target, a texture that can be drawn into
   ([fit.frag](src/renderer/fit.frag)). Effects therefore never deal with media
   aspect ratio. Stills are fitted once; video is fitted every frame.
2. **Layers.** Every layer the output depends on runs, each after the layers
   that feed it. Its effect reads its inputs and draws a new picture into a
   render target.
3. **Present.** The picture wired to the output is copied to the screen.

### Media inputs

A stack reads up to two pictures, input A and input B, and a depth map, input
D. Each row at the top of the left panel opens a menu of what the input can
be, and files can also be dropped on a row or on the preview.

| Source           | What it is                                                         |
| ---------------- | ------------------------------------------------------------------ |
| Image            | PNG, JPEG, WebP, AVIF and other stills the browser reads           |
| Vector image     | An SVG, redrawn at the frame's size so its edges stay sharp        |
| Video            | A looping, muted video file                                        |
| Animation        | An animated GIF, WebP or PNG, played at the timing in the file     |
| Image sequence   | Several stills chosen together, played in the order of their names |
| Text             | Words you type, set in a font you pick                             |
| Colour field     | One flat colour, or a linear or radial gradient between two        |
| 3D model         | A glTF file (`.glb` or `.gltf`), drawn live and turned by a camera |
| Webcam           | The camera, live                                                   |
| Screen or window | A screen, a window or a browser tab, live                          |

- **Fill frame or show the whole picture.** A picture whose shape differs from
  the frame's is cropped to fill it. "Show whole picture" in the same menu
  shrinks it to fit, with black on the sides it does not reach. Exports place
  the picture the same way.
- **Image sequences.** Choose or drop several images at once. They are sorted
  by the numbers in their names, so `shot_2.png` comes before `shot_10.png`,
  and play at the Frame rate set under the row, 24 a second to begin with.
  This is the way in for frames rendered out of Blender.
- **Text.** The row grows a text field and controls for font, weight, size,
  tracking, line height, alignment and the two colours. "Load font file" in
  the Font menu reads a TTF, OTF, WOFF or WOFF2 from disk. Size is the height
  of the letters as a share of the frame; a line too long for the frame
  shrinks the text until it fits.
- **Colour fields.** A Style menu picks Solid, Linear or Radial. Solid has one
  colour. Linear blends from Start to End, along the Angle (0 runs left to
  right, 90 bottom to top), and its two ends meet the corners of the frame.
  Radial blends from the Centre out to the Edge at the corners. The blend is
  worked out in OKLab, so the middle of a gradient does not turn grey and
  dull. A colour field is drawn at the frame's size, so it has nothing to fit,
  and the depth input does not offer it.
- **3D models.** Inputs A and B take a glTF 2.0 model: a `.glb`, or a `.gltf`
  chosen together with the `.bin` and picture files beside it. This is the
  way in for a model exported from Blender. The model is drawn at the frame's
  size under a fixed studio light, and the row grows a camera: Spin (degrees
  a second), Rotate, Tilt, Distance, Lens (the angle of view), Light (where
  the lamp stands, relative to the camera) and Background. "Drive the
  camera" under those sliders makes Rotate, Tilt, Distance, Lens or Light
  follow the sound, by a band and an amount, the way an effect's slider
  does: a camera that pushes in on the bass, or a light that swings with the
  treble. Spin is left out, because it is a speed and a change in it would
  jump the camera. A model that is
  animated also gets an Animation menu, which lists the file's clips and
  None, and a Speed slider. A clip can move whole parts, bend a mesh with
  bones (an armature in Blender) and blend its shape keys. One clip plays at
  a time, round and round, and the camera stands back far enough to hold the
  whole movement.
  A model with shape keys also gets a Shape keys row, which says how many it
  has and folds a slider for each, under the name the file gives it. Keys
  with the same name on several meshes, as on a face and its lashes, share
  one slider. A slider is dimmed while the playing clip animates its key,
  because the clip sets it every frame; choose a clip that leaves the key
  alone, or None, to set it by hand. "Drive a shape key" makes a key follow
  the sound, by a band and an amount, the way an effect's slider does.
  Blender writes one clip for each animated object as it comes, and another
  for an object's shape keys. For one clip that moves everything, set its
  glTF exporter's Animation mode to Scene and turn off Split Animation by
  Object.
  The Knot, Gyro and Anemone samples are models to try. Gyro has material
  pictures and moving parts; Anemone is bent by bones and swollen by a shape
  key. Its Sway clip moves both, and its Drift clip moves only the bones, so
  the Swell key is free to set or to follow a sound. See
  [What PASS reads from a model](#what-pass-reads-from-a-model).

- **Depth.** Input D takes a depth map: a grey picture, the same shape as
  input A, in which brightness says how far away each pixel is. Fog, Focus
  Blur and Parallax read it. A mist pass rendered out of Blender is one, and
  so is the output of a depth estimator run on a photograph. Most depth maps
  are white where the scene is near; "White is far" in the row's menu is for
  the ones drawn the other way. The Landscape sample has a matching Landscape
  depth sample. With no depth map every pixel counts as nearest.

  A 3D model brings its own depth. Loading one into A or B while D is empty
  sets D to "Depth of A" or "Depth of B": the model's distance from the
  camera, black at its nearest point and white at its farthest and behind
  it, drawn in the same draw as the model so the two always match. It is
  there in D's menu ("Depth of model A") whenever a model is loaded, and D
  empties when that model is replaced.

Every source is, to the renderer, an element it can upload as a texture: an
`<img>`, a `<video>` or a `<canvas>` ([media-input.ts](src/media/media-input.ts)).
Vector art, sequences and text draw themselves onto a canvas and raise a
revision number when the canvas changes, and the renderer uploads a still
source again only when that number moves. Video and live sources upload every
frame. An exported page or component carries one still frame of each input;
call `setInput` with your own `<img>` or `<video>` to replace it.

A 3D model is the one source that is not an element. It has no pixels to
upload, so the renderer draws it straight into the texture a picture would be
fitted into, and draws it again only when its camera moves, its animation
moves it or the frame changes size. The same draw writes the model's depth
map, which goes to input D's texture when D asks for it.

#### What PASS reads from a model

[gltf.ts](src/media/gltf.ts) is a glTF reader written for PASS, with no
library behind it.

| Read                                                                | Not read                                           |
| ------------------------------------------------------------------- | -------------------------------------------------- |
| Meshes of triangles, strips and fans, with or without an index list | The file's own cameras and lights                  |
| The node tree: every mesh where the scene places it                 | Stored tangents: they are worked out in the shader |
| Skins: a mesh bent by bones, any number of them, four to a corner   | A second set of four bones for a corner            |
| Morph targets (shape keys): positions and normals, any number       | A morph target's tangents and colours              |
| Base colour: the factor, the texture and a colour for each corner   | A second set of UVs, and texture transforms        |
| The metallic, roughness and emissive factors, and emissive strength | Points and lines                                   |
| Normal, metallic-roughness, occlusion and emissive textures         | Animations of anything else, such as a colour      |
| Animations of nodes and of morph weights: linear, stepped or curved |                                                    |
| Opaque, cut-out and see-through materials, one-sided or two-sided   |                                                    |
| Whole-number (quantized) attributes, and sparse accessors           |                                                    |
| PNG, JPEG, WebP and AVIF pictures                                   |                                                    |

A mesh without normals is given flat ones. A file that uses Draco or meshopt
compression or Basis textures is refused with a message that says which,
because drawing it wrongly would be worse. A model with a picture missing is
drawn without it, and the line under the preview names the file. A clip that
moves nothing PASS draws, such as one that only moves a camera, is left out
of the Animation menu. A mesh can have any number of morph targets, and the
32 strongest at each moment are the ones mixed in. glTF has no field for a
target's name; PASS reads the names where Blender and most other programs
write them (`extras.targetNames` on the mesh), and calls a target without
one "Shape 1", "Shape 2" and so on.

The model is lit in [model.frag](src/renderer/model.frag): one main light, a
soft sky above and a dim ground below, worked out in amounts of light with
the standard metallic-roughness sums (a GGX highlight over an even matt
part) and converted to screen values at the end. A normal map tilts the
surface from pixel to pixel; the axes it is measured against are found in
the shader, from how the position and the picture coordinate change between
neighbouring pixels, so a file needs no tangents. An occlusion map dims the
light from the sky and ground and leaves the main light alone. The model is
drawn into buffers with a depth buffer and four samples a pixel, which are
then averaged into the input's texture, so its edges are smooth before any
effect reads them. A second buffer takes its distance from the camera in the
same draw, and that is the depth map input D can show.

Before each frame [model-animation.ts](src/media/model-animation.ts) poses
the model for the moment the clock has reached: it reads each animated
node's position, turn and size from the clip's keys, then works down the
tree so every part carries the parts that hang from it. For a mesh with a
skin it then works out one matrix for each bone: where the bone is now,
undone by where it was when the mesh was tied to it.

The bending itself happens on the GPU, in
[model.vert](src/renderer/model.vert). Each corner of a skinned mesh names
up to four bones and how much it follows each, and the shader moves it by
those bones' matrices, mixed in those shares. The matrices reach the shader
in a small texture of floats, one row for each bone, so a rig can have any
number of bones where a list of uniforms would cap it. Morph targets travel
the same way: how far each target moves each corner sits in one texture for
the mesh, and the shader adds the targets in, each by its weight, before the
bones move the corner. Nothing is sent again for a new pose but the bone
matrices and a few weights, so a bending mesh costs little more than a
still one.

A shape key set by its slider goes into the same pose, before the clip is
read, so a clip that animates the key has the last word
([model-shapes.ts](src/media/model-shapes.ts)). The camera keeps its aim and
steps back only by as much as the keys, where they are set now, can push the
surface out past the file's own shape. A key that follows the sound counts
its whole swing, so the camera does not move with the beat.

### Sound

The fourth row of the Input section is a sound, and any slider can follow it.
The sound is never a picture: it is measured, and the measurements move
controls.

| Source     | What it is                                                    |
| ---------- | ------------------------------------------------------------- |
| Beat       | A built-in drum loop, made in the browser from oscillators    |
| File       | An audio file, or the sound of a video file, played on a loop |
| Microphone | The microphone, live. It is measured and never played back    |

- **Four measurements.** Every frame PASS reads the sound's spectrum and adds
  it up into Level (all of it), Bass (20 to 250 Hz), Mid (250 Hz to 4 kHz)
  and Treble (4 to 16 kHz), each a number from 0 to 1
  ([audio-bands.ts](src/media/audio-bands.ts)). The small meter in the row
  shows Level.
- **Driving a control.** The Audio group at the foot of the Controls tab
  lists the sliders that follow the sound. "Drive a control" adds one; its
  row picks the band and the amount, from -1 to +1. The slider keeps the
  value you set and moves from there: at an amount of +0.50 a band at its
  loudest pushes it up by half its range, and a negative amount pulls it
  down. A light mark on the slider's track shows where it is now. A 3D
  model's camera sliders and shape keys can follow the sound in the same
  way, from the rows under them. Those drives are saved with the stack, with
  the rest of the model's camera. An export shows a model as a still, so
  they do not travel in one.
- **Sensitivity and Smoothing** sit under the row. Sensitivity scales every
  measurement, for quiet or loud material. Smoothing sets how slowly a
  measurement falls back after a peak, from a flicker to a slow swell; it
  always rises fast, so a drum hit is caught on the beat. Mute silences the
  speakers and leaves the measuring alone.
- **Only the numbers reach the shader.** A driven slider sends its uniform a
  different value each frame and nothing else changes: the shader is the one
  in the Code tab, with no audio uniform added to it.

The spectrum comes from a Web Audio `AnalyserNode`. It reports each slice in
decibels, which are logarithms, so each is turned back into power, the powers
of a band are summed, and the square root of the sum is the band's amplitude.
The fall-back is an envelope follower whose step is worked out from the time
since the last frame, so a control moves the same at 60 frames a second as at 144.

### The effect stack

The stack is plain data ([src/stack/](src/stack/)): a set of layers, each
with a shader, a bypass switch, an opacity, a blend mode, the values its
controls have been set to, and a wire for each of its inputs. The Stack panel
lists the layers in the order they run. The interface asks the stack to
change, the stack reports what changed, and the renderer and the panels
follow.

- **Ping-pong, generalised.** A pass cannot read the texture it is drawing
  into. For a straight chain the renderer needs two render targets: each pass
  reads the picture so far from one and draws into the other, then they swap
  roles. A graph with branches has to keep some pictures for longer, so the
  targets come from a small pool. Each pass takes one that nothing still needs
  to read, and a target goes back to the pool after its last reader has run.
  A chain still uses exactly two.
- **Blending is a separate, visible pass.** Effects never blend themselves.
  When a layer's opacity is below 100%, its blend mode is not Normal or its
  Mask input is wired, the effect draws into a spare target and
  [blend.frag](src/renderer/blend.frag) mixes that over the layer's main input
  (Normal, Add, Multiply, Screen or Overlay). At full opacity in Normal mode
  with no mask the pass is skipped, because it would only copy. Normal, Add and Multiply keep light brighter than white
  for the passes after them; Screen and Overlay, whose formulas assume
  pictures between black and white, clip both to that range first. The Code
  tab shows this shader under Blend.
- **Feedback.** A shader that mentions `uFeedback` gets its own pair of
  targets ([effect-pass.ts](src/renderer/effect-pass.ts)). It reads its own
  output from the last frame from one, draws into the other, and they swap
  every frame. That is what lets Trails leave a fading history. Trails
  fades it by `uDelta`, the time the frame lasted, so a trail is the same
  length on a 60 Hz screen and a 144 Hz one.
- **Pyramid passes.** A wide blur done in one pass has to read hundreds of
  pixels for each one it writes. A shader whose header carries `@pyramid 6`
  is instead drawn several times a frame into a chain of textures, each half
  the size of the one before ([effect-pass.ts](src/renderer/effect-pass.ts)).
  Going down, each draw shrinks the picture from the draw before. Coming back
  up, each draw enlarges the smaller picture and combines it with what its own
  level held on the way down. A last draw at full size reads the top of the
  chain. The shader is one file and the built-ins `uStage` and `uLevel` tell
  it which draw it is in. Six levels reach a blur as wide as the frame for
  about two thirds of a frame's worth of extra pixels. Bloom and Blur are
  built this way, and the helpers they share are in
  [pyramid.glsl](src/shaders/common/pyramid.glsl).
- **Iterate passes.** Some work is a loop: each step needs the whole picture
  the step before made. A shader whose header carries `@iterate 13` is drawn
  13 times a frame into its own pair of textures in turn, each draw reading
  the last through `uIterated`, and then once more for its result
  ([effect-pass.ts](src/renderer/effect-pass.ts)). The pair is the frame's
  size at high quality and half of it each way at low, where each draw
  shades a quarter of the pixels; the result is always full size. The first
  draw reads the Image input in `uIterated`, and every wired input stays
  bound on every draw. `uIteration` counts the draws from 0 and equals
  `uIterations` on the result draw, the only one that leaves the node. Like
  every picture in the chain, the pair holds 16-bit floats where the browser
  allows (see below), so a draw can keep numbers such as pixel positions
  that 8 bits cannot hold. Iterations are capped at 32. Shape Wipe is built
  this way: twelve draws of a jump flood turn a mask into a distance field.
- **16-bit pictures between passes.** Every picture a pass hands to the
  next, and every texture a pass keeps of its own (feedback, pyramid levels,
  an iterate pair), is a half float, 16 bits a channel (`RGBA16F`), where
  the browser can draw into one (`EXT_color_buffer_float` or
  `EXT_color_buffer_half_float`, which nearly every browser has). An 8-bit
  texture rounds every value to one of 256 steps between 0 and 1 and clips
  the rest, and it does so again at every pass: a dark gradient brightened
  by a later pass shows bands, and light brighter than white is lost before
  a later pass can tone it down. A half float keeps values below 0 and above
  1, and its steps are finer everywhere and finest near black. The screen
  still shows 8 bits, so the picture is clipped and rounded once, when it is
  copied to the canvas. The fitted media stay 8 bits, because that is what
  media brings. A browser without either extension falls back to 8 bits
  throughout. On an RTX 3060 at 1080p a three-effect stack costs about half
  a millisecond more a frame than in 8 bits.
- **Planned ahead.** When the stack changes, the renderer works out the list
  of passes a frame will run, backward from the output. A layer nothing reads
  is not drawn at all. A bypassed layer, or one that has never compiled, is
  skipped by reading its main input in its place. The render loop only walks
  that list and allocates nothing.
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

### The node graph

The stack is a graph, and the list is one way of looking at it. Press `N` for
the other: the graph view under the preview ([src/graph/](src/graph/)), where
every layer is a node, in the manner of Blender's compositor.

- **Every node is a pass.** A node is an ordinary PASS shader with a header,
  controls and a Code tab, and a wire carries a whole picture from one node to
  an input of another. Input A, Input B, Depth and Output are always there.
- **Sockets come from the shader**
  ([sockets.ts](src/stack/sockets.ts)). Every node has the Image input,
  `uInput`, which is also what its opacity and blend mode mix over and what a
  bypassed node passes on. A shader that mentions `uInputB` gets a B input,
  and one that mentions `uDepth` gets a Depth input. Each sampler it declares
  for itself, such as
  `uniform sampler2D uMask; // @ui label="Mask"`, becomes one more input. An
  input with no wire reads black.
- **A mask on any node.** Every node ends with a Mask input, which the
  shader never reads: the blend pass does. Wire a picture to it and the layer
  shows where the picture is bright and leaves the picture beneath where it
  is dark, on top of its opacity and blend mode, as a layer mask does in an
  image editor. A Mask field, such as the one Negative Life hands on, is read
  by its red channel, as its contract says. Unwired, the layer shows
  everywhere. The Mask group in the Controls tab picks the mask without the
  graph, reads a picture by its brightness or its alpha (so a cut-out
  masks by its shape), inverts it, and sets a black point and a white point:
  brought together, they turn a soft mask into a hard edge. View mask shows
  the mask itself in the preview, as the blend reads it. A masked layer's
  row carries a small mark that opens the same choices. The mask works in
  every export and in the PASS Player, which reads such a stack from Player
  file version 3.
- **More than one output.** A header tag such as `@outputs Red, Green, Blue`
  gives a node several outputs. PASS draws the node once for each output that
  has a wire, and sets the built-in `uOutput` to say which. An output named
  after one of the node's inputs stands for that input when the node is
  bypassed or deleted: Parallax has Image and Depth outputs, and switched off
  it passes its picture and its depth map straight through.
- **The list and the graph edit the same thing.** Adding, deleting, moving or
  duplicating a layer in the list rewires its neighbours around it, so a stack
  built only from the list is a straight chain from Input A to Output.
- **Depth follows the chain.** A layer that reads depth is wired to the
  nearest layer before it with a Depth output, or to the Depth node when there
  is none. Parallax moves the picture, so the effects after it read the depth
  map Parallax moved the same way, and their fog and focus stay on the things
  they belong to. A depth wire you place by hand is left alone.
- **No loops.** A wire that would make a node depend on itself is refused,
  because neither pass could run first
  ([topology.ts](src/stack/topology.ts)). The same file puts the layers in an
  order they can run in, which is a topological sort.

Drag from one socket to another to wire them. Pull a wire off an input to
remove it, or drop it on another input to move it. Drag a node by its title,
drag the background or scroll to pan, and hold Ctrl while scrolling, or
pinch, to zoom. `Home` or a double-click on the background fits the whole
graph in view. `Shift+A`, or a right-click on the background, opens a
searchable menu of effects that adds one where the pointer is. Hovering or
selecting a node draws its wires over the other nodes, so a long wire can be
followed to its end. Until you edit the graph the view lays the nodes out
itself; after your first move or wire, nodes stay where you put them.

Every node is a pass, so each node costs one full-screen draw, where a tool
that fuses nodes into one shader would pay once. The pictures between nodes
are 16-bit floats where the browser allows, so a node can hand on a value
below 0 or above 1 and a later node can bring it back: Math multiplying by 4
and another dividing by 4 give back the picture they started from. Math and
Mix clip their result to black and white only when their Clamp switch is
on, as in Blender.

### The timeline

The timeline chains transitions over time. It is a list of shots, each a
picture, a video or an image sequence held for a number of seconds, and
between each two shots a transition: one of the stack's transition layers (a
layer that reads input B), how long it takes and how it eases. While shot N
holds it is in input A and shot N + 1 waits in input B; then transition N
runs its layer's progress from 0 to 1, B becomes A, and the next shot loads
into B. Every other layer stays at 0, so a stack can hold several transitions
and the timeline picks which one each cut uses. A gap set to Cut, or whose
layer has left the stack, swaps the shots at once.

`T` or the button in the top bar opens the strip under the preview
([timeline-strip.ts](src/ui/timeline-strip.ts)). Its top row has Play (`K`),
Loop, the time, and a track with a block for each shot and each transition,
as wide as the time it takes, under a playhead. Press the track to move the
playhead, drag to scrub, and press a block to edit it in the row beneath:
a shot's picture, hold, place and removal, or a transition's layer, duration
and easing. The easings are Linear, Ease in, Ease out, Ease in and out, and
Custom curve, a cubic Bézier whose two handles are set by four scrubbers, as
in CSS.

The timeline plays once it has a shot; one shot is a clock for keys, and a
second brings the first transition. Until then, and in every stack saved
before it, PASS works exactly as it did, with the Progress slider
under the preview; while it plays that slider is hidden, because the timeline
sets progress. Shots are the timeline's own media
([timeline-player.ts](src/media/timeline-player.ts)). While the timeline
plays, rows A and B name the shot each one shows, as "Shot 2", and follow
the playhead; their menus offer only the fit, because the strip is where
shots change. The media each row held is kept, and comes back when the
timeline stops playing. A video or an image sequence in a shot plays from its
start when its shot comes into view, at the start of the transition that
brings it in, and loops if the shot outlasts it. It follows the timeline:
it pauses when the timeline pauses, and scrubbing or seeking shows its frame
for that moment. While it plays, a video runs by its own clock, which is
smooth, and is sent back only if it drifts more than a quarter of a second.
The timeline's clock moves
by the frame's time while playing and is separate from the time effects
animate by, so pausing the timeline does not stop a noise from drifting.

How a share of the time becomes a share of the progress is a cubic Bézier
from (0, 0) to (1, 1) whose x is time and y is progress. PASS finds the
point on the curve whose x is the time asked for by Newton's method, falling
back to halving the range, then reads its y
([timeline.ts](src/stack/timeline.ts)).

#### Keys

The timeline also moves sliders. The Keys group at the foot of the Controls
tab animates one: "Animate a control" picks a slider and sets its first key,
its value at the playhead. From then on, moving that slider sets a key at the
playhead, to the nearest twentieth of a second, and between keys the value
eases along the earlier key's curve, as a CSS keyframe's timing function
does. Before the first key a slider holds the first key's value, and after
the last the last's. Each row of the group shows how many keys a slider has,
a button that sets one at the playhead, and one that stops animating it,
which takes its keys away and gives it back the value set in the stack.

The selected layer's keys sit as small diamonds on the track's lower edge.
Press one to set its time, value and easing in the row beneath, or remove
it, and drag it to move it in time. Keys are floats only, as sound drives
are, and a slider that has both follows its keys and the sound moves it
around them. A key sits at a time on the timeline, not on a shot, so
changing a hold does not move it. The scratch is not on the timeline and has
no keys.

### What PASS adds to a shader

PASS never rewrites an effect's source. It adds two things, both visible in
the Compiled view ([prelude.ts](src/renderer/prelude.ts)). The first is a
fixed prelude in front, which declares the version, the precision, the quality
define and the built-in uniforms:

| Uniform          | Type             | Meaning                                                                        |
| ---------------- | ---------------- | ------------------------------------------------------------------------------ |
| `uInput`         | `sampler2D`      | The picture wired to the Image input                                           |
| `uInputB`        | `sampler2D`      | The picture wired to the B input                                               |
| `uDepth`         | `sampler2D`      | The depth map wired to the Depth input: 0 nearest, 1 farthest                  |
| `uFeedback`      | `sampler2D`      | This pass's own output from the last frame                                     |
| `uPyramid`       | `sampler2D`      | Pyramid effects: the picture from the draw before this one                     |
| `uPyramidDown`   | `sampler2D`      | Pyramid effects: what this level held on the way down                          |
| `uStage`         | `int`            | Pyramid effects: 1 going down, 2 coming back up, 0 the full-size draw          |
| `uLevel`         | `int`            | Pyramid effects: how many times the frame has been halved                      |
| `uIterated`      | `sampler2D`      | Iterate effects: the picture the draw before this one made                     |
| `uIteration`     | `int`            | Iterate effects: which draw this is, from 0; `uIterations` for the result      |
| `uIterations`    | `int`            | Iterate effects: how many draws come before the result                         |
| `uHistory`       | `sampler2DArray` | History effects: the Image input's past frames, one a layer                    |
| `uHistoryHead`   | `int`            | History effects: the layer that holds this frame's picture                     |
| `uHistoryFrames` | `int`            | History effects: how many layers hold a picture so far                         |
| `uState`         | `sampler2D`      | Simulations: the state after the last step                                     |
| `uState2`        | `sampler2D`      | Simulations: the second state, for a shader that keeps two                     |
| `uStep`          | `int`            | Simulations: 0 to seed the state, then each step from 1, or -1 for the picture |
| `uResolution`    | `vec2`           | Render target size in pixels                                                   |
| `uTime`          | `float`          | Seconds since the stack started                                                |
| `uDelta`         | `float`          | Seconds since the frame before this one                                        |
| `uMouse`         | `vec2`           | Pointer position, 0-1, origin bottom-left                                      |
| `uProgress`      | `float`          | Transition progress, 0-1                                                       |
| `uSound`         | `vec4`           | The sound input's level, bass, mid and treble, 0-1; all 0 without one          |
| `uOutput`        | `int`            | Which of the node's outputs is being drawn                                     |

The prelude ends with `#line 1`, so compiler error line numbers match the
author's source. If a shader fails to compile, the previous one keeps running.

The second is shared code. A line such as `#include "noise.glsl"` is replaced
by that file from [src/shaders/common/](src/shaders/common/), wrapped in
`#line` directives so the lines after it keep their numbers. An error inside
an included file is reported as such, since it has no line in the editor.
There are six such files. [noise.glsl](src/shaders/common/noise.glsl) has
the hash, smooth and fractal noise, and a dither for the last line of a
shader. [color.glsl](src/shaders/common/color.glsl) has luminance, the
conversion between display values and amounts of light, and OKLab, a colour
space in which blends stay vivid. [pyramid.glsl](src/shaders/common/pyramid.glsl)
has the shrink and enlarge filters of a pyramid effect, and
[jump-flood.glsl](src/shaders/common/jump-flood.glsl) the seed and jump
draws of a jump flood, with the signed distance that comes out of it.
[history.glsl](src/shaders/common/history.glsl) has `pastFrame`, which reads
the Image input as it was some frames ago, and
[half-float.glsl](src/shaders/common/half-float.glsl) has `halfRound`, which
keeps a simulation's slow changes from being lost when its state is stored.

A particle effect gets the same prelude without `uFeedback`, the pyramid
and iterate built-ins, `vUv` and `fragColor`, and with `uParticleCount` and the output
`vColor` instead.

### Simulations, kept frames and fields

Three header tags let an effect go beyond a picture of this moment. All three
are visible in the Compiled view, like everything else PASS adds.

- **`@simulate N`** gives the effect a state of its own: one texture, or two
  when the shader writes `fragState2`, of half floats that survive from frame
  to frame ([simulation-state.ts](src/renderer/simulation-state.ts)). PASS
  draws the shader N times every sixtieth of a second into the state, with
  `uStep` counting the steps, and once more for the picture, with `uStep` at
  -1. The clock is fixed, so a simulation runs the same at 30 frames a second
  as at 144, and a held or stepped stack moves by exact ticks. A second
  number, as in `@simulate 4 0.5`, keeps the state at half the frame's size
  each way, and Low and Medium quality halve it again. A particle
  effect with `@simulate` keeps each point's state in transform-feedback
  buffers ([particle-state.ts](src/renderer/particle-state.ts)).
- **`@history N`** keeps the last N frames of the Image input, at most 32, in
  a texture array used as a ring
  ([frame-history.ts](src/renderer/frame-history.ts)). `pastFrame(uv, 12.5)`
  reads the input as it was twelve and a half frames ago. The frames are kept
  at half or a quarter of the frame's size, in 8 bits, because the past is
  only ever seen through an effect.
- **Fields** are pictures that carry a quantity rather than a colour:
  Velocity, Density, Temperature, Pressure, Nutrients, Stress, Depth, Age,
  Mask, Energy and Memory, each with a contract that says what its channels
  hold ([fields.ts](src/stack/fields.ts)). An effect declares a field input
  with `@ui field="nutrients"` on a sampler and a field output by naming it
  in `@outputs`. Like depth, a field input is wired to the nearest layer
  before it that writes one, and the graph refuses a wire that would close a
  loop or carry the wrong kind. The field view in the strip under the preview
  draws any field in place of the picture, as arrows, heat or amounts.

The strip under the preview also holds time, steps it one tick, restarts
every simulation, gives every layer with a seed a new one, and compares the
result with the picture going in by a divider dragged across the preview.
The Info tab lists what each layer reads, writes and keeps.

The quality menu has four levels, Low, Medium, High and Ultra. The prelude
defines `PASS_LEVEL` from 0 to 3, and `PASS_QUALITY`, 0 at Low and 1 above,
so a shader can spend less where a frame must be cheap.

### Measuring a frame

The readout in the corner of the preview shows three figures.

- **Frames per second and frame time** come from the time between frames,
  averaged over the last 60 ([frame-timer.ts](src/perf/frame-timer.ts)). The
  browser draws in step with the display, so these say whether PASS keeps up
  with the screen, not how much room is left.
- **GPU time** is how long the graphics card spends drawing the frame. A clock
  in JavaScript cannot measure that, because a draw call only queues work and
  returns. PASS asks the GPU to time itself with a timer query
  ([gpu-timer.ts](src/renderer/gpu-timer.ts)), and the answer arrives a few
  frames later. This is the figure to compare with the 16.7 ms a 60 Hz display
  allows. It needs the `EXT_disjoint_timer_query_webgl2` extension, which
  Chrome and Edge have. Without it the readout leaves GPU times out and says
  so.

The **Frame and passes** mode adds the GPU time of each layer, the number of
draws in the frame and the megapixels shaded per frame. Most draws fill the
whole frame, but the levels of a pyramid effect are small: Bloom is 12 draws
that together shade two thirds of a frame more than a plain effect does. So
the megapixels say more about cost than the count of draws. Only one timer query can run at a time, so
each frame times one layer in turn. A GPU overlaps the work of one draw with
the next, and a layer timed as it stands leaks part of its cost into the
layers after it. PASS therefore makes the GPU finish its queue before and
after the layer being timed. That slows the frame slightly, so it happens only
in this mode. Each figure is the median of the last five measurements, which
ignores the odd one that another program interrupted. The layer times add up
to a little more than the frame, because the layers are no longer overlapped.

Two controls in the top bar trade picture quality for speed. Both belong to
the machine, not the work, so they are saved in the browser
([perf-settings.ts](src/perf/perf-settings.ts)) and never in a stack file.

- **Quality** sets `PASS_QUALITY` in the prelude to 1 (High) or 0 (Low).
  Effects branch on it with `#if`, for example to take fewer blur samples.
  It is a compile-time switch, so changing it recompiles every layer and
  nothing is decided per pixel.
- **Scale** draws the frame at 25%, 50%, 75% or 100% of the preview's real
  pixel size along each side, and the browser stretches the result. Half the
  scale is a quarter of the pixels. `uResolution` follows the smaller frame,
  so an effect that works in pixels, such as a blur radius, looks coarser.
  **Auto**, at the top of the menu, lets PASS choose: twice a second it reads
  the GPU's time for a frame and steps the scale down when a frame costs more
  than 12 milliseconds, and back up once the larger frame would fit with room
  to spare ([auto-scale.ts](src/perf/auto-scale.ts)). The button shows the
  scale in use, as in "Auto 75%".

## The effect library

PASS ships with 83 effects. Each is a folder in
[src/shaders/presets/](src/shaders/presets/) holding one shader, commented line
by line, and a `meta.json` with its category, tier and presets. Adding a folder adds
an effect; nothing else has to be registered.

| Dissolve                                    | Halftone                                    | Noise Flow                                      |
| ------------------------------------------- | ------------------------------------------- | ----------------------------------------------- |
| ![Dissolve](docs/screenshots/dissolve.webp) | ![Halftone](docs/screenshots/halftone.webp) | ![Noise Flow](docs/screenshots/noise-flow.webp) |

Every effect is pictured in [docs/effects.md](docs/effects.md).

| Category                 | Effects                                                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Post                     | Bloom, Blur, Colour Grade, Film Grain, Focus Blur, Fog, Light Leaks                                                 |
| Distort                  | Aberration Rings, Mouse Displacement, Parallax, RGB Split, Ripple                                                   |
| Generative               | Gradient Mesh, Mercury Pool Wave, Microscope Slide, Noise Flow, Wet Slate                                           |
| Biological               | Botanical Fractals, Deep-Sea Organisms, Microscopic Organisms, Radiolaria                                           |
| Mathematical             | Cymatics, Fingerprints, Gyroid Structures, Orbital Patterns                                                         |
| Optical                  | Crystal Formations, Liquid Interference, Optical Geometry                                                           |
| Fluid Systems            | Ferrofluid, Ink Diffusion, River Systems                                                                            |
| Image & Environment      | Brutalist Architecture, Hidden Line, Human Portrait, Neon Cityscape                                                 |
| Living Systems           | Mycelium Intelligence, Cellular Metamorphosis, Entropy Garden, Pixel Ecology, Negative Life, Optical Parasite       |
| Optical Phenomena        | Gravitational Canvas, Spectral Anatomy, Invisible Atmosphere, Vacuum Collapse, Quantum Interference, Photonic Fluid |
| Time & Memory            | Memory Decay, Chronological Fracture, Digital Archaeology, Digital Sediment, Recursive Observer, Temporal Fossils   |
| Mathematical Anomalies   | Attractor Engine, Aperiodic Reality, Dimensional Slicing, Impossible Space, Magnetic Typography, Visual Resonance   |
| Physical Transformations | Acoustic Matter, Chromatic Evolution, Granular World, Phase Transition, Structural Fatigue, Synthetic Weather       |
| Transition               | Dissolve, Liquid, Morph, Pixelate, Reveal, Shape Wipe, Warp                                                         |
| Particles                | Particles                                                                                                           |
| Stylize                  | CRT, Dither, Halftone                                                                                               |
| Feedback                 | Trails                                                                                                              |

The six utility nodes are plain effects too, made for wiring in the graph view:

| Utility node    | What it does                                               |
| --------------- | ---------------------------------------------------------- |
| Mix             | Blends two pictures, optionally through a mask             |
| Math            | Arithmetic on a picture, with a number or a second picture |
| Colour Ramp     | Maps brightness onto a gradient of three colours           |
| Noise Texture   | Makes drifting fractal noise                               |
| Separate Colour | Splits a picture into red, green and blue outputs          |
| Combine Colour  | Builds a picture from three channel inputs                 |

- **Transitions** blend input A into input B as the Progress slider under the
  preview moves from 0 to 1. Reveal is built to be driven by scroll position.
  Shape Wipe grows B out of a shape: put a title in input A with the Text
  source, or an SVG logo, and B fills the letters and spreads outward along
  their outline. Its Mask input starts on the same picture as the Image
  input; in the graph view it can be wired to any picture. A 3D model on a
  dark background works too, with Level turned down until the whole
  silhouette counts.
- **Generative effects and Particles** draw their own picture and ignore the
  layer beneath. Set the layer's blend mode to Add or Screen to lay them over
  it.
- **The visuals** are the eighteen effects in the Biological, Mathematical,
  Optical, Fluid Systems and Image & Environment categories. Each draws a
  whole picture of its own and has four presets: one named for its look,
  which is its default settings, then Minimal, Complex and Experimental, the
  same shader with other values. A Seed control picks which of the random
  pictures is drawn, and the same seed always draws the same one. The ones
  that march rays have a Ray steps control. Ink Diffusion and Orbital
  Patterns keep their picture from frame to frame, so they build up over the
  first seconds. Human Portrait prints a bust it sculpts itself, or, with
  Source set to Picture, whatever its Image input holds: a photograph, the
  camera, or the layer before it.
- **The emergent systems** are the thirty effects in the Living Systems,
  Optical Phenomena, Time & Memory, Mathematical Anomalies and Physical
  Transformations categories. Most are simulations that grow from a seed
  and use the picture beneath as food, terrain, heat or light, so they
  change over the first seconds and keep changing; the strip under the
  preview holds, steps and restarts them, and New seed grows them again
  from another seed. Each has four presets like the visuals, and
  [docs/effects.md](docs/effects.md) lists what each one approximates.
- **Hovering a library row**, or reaching it with the keyboard, shows a still
  of the effect, what it does and its presets. The still is the effect's
  picture in [docs/screenshots/](docs/screenshots/), so the library and the
  docs cannot disagree.
- **Particles** gather into the bright areas of input B as progress rises. Pick
  the Wordmark sample for B to see them form the word PASS. Until then they
  drift on a flow of swirls: Drift sets how far it carries them, Swirl size
  how wide the swirls are, and Wisps how much it gathers them into strands.
- **Halftone** prints with one ink or, with Inks set to CMYK, with the four
  inks of colour printing. **Dither** has a Pattern menu with three sizes of
  Bayer checker, clustered dots, noise and blue noise, which spreads its
  dots as evenly as a checker with no grid to see. Its table of 32 by 32
  thresholds was made for PASS with the void-and-cluster method.
- **Fog, Focus Blur and Parallax** read the depth map in input D. Fog fades
  far things into a colour, Focus Blur keeps one distance sharp, and Parallax
  slides near things further than far ones as the pointer moves. Pick the
  Landscape sample for A and Landscape depth for D to try them, or the Gyro
  sample for A, which brings its own depth. Put a blur
  after Parallax and not before it: a blurred edge no longer matches the
  depth map, and Parallax would leave it behind.
- **Presets** are named sets of control values. The menu at the top of the
  Controls tab applies one, and reads Custom once a control has been moved
  away from it. A preset lists only the values that differ from the defaults
  written in the shader.

### Compositions

A composition is a small stack art-directed so its layers act on each other:
a slime mould that reads the nutrients grazing herds leave behind, sand on a
ringing plate fed to the slime mould as food, frost growing under refracting
water. Compositions… in the Stack menu lists the seventeen with a still of
each, and opening one replaces the stack, asking first if it has unsaved
changes. They are defined in
[compositions.ts](src/presets/compositions.ts) and built into an ordinary
saved stack by [composition-stack.ts](src/presets/composition-stack.ts), so
once open they save, export and play like any other stack.
[docs/compositions.md](docs/compositions.md) shows each.

### The validation suite

`npm run validate` checks the whole library the way a person would look at
it, with PASS's own renderer. With the dev server running, it opens PASS in a
headless Edge or Chrome at `http://[::1]:5173/` (or 5180), a different
origin with a fresh profile, so nothing saved in a browser is touched. For
every effect it checks that the shader compiles at all four quality levels,
that the presets fit the controls, that the picture has structure and is not
black, that a simulation changes over time and starts the same after a
restart, that the presets of a visual look different from each other, and
that WebGL reports no error. Every composition is built and drawn too, and
masked layers are compared with the blend worked out from their parts, with
their mask view, and with the exports' own runtime, which must match to the
level. An
effect that reads the past is checked after Noise Flow, so it has movement
to remember.

| Option                        | What it does                                          |
| ----------------------------- | ----------------------------------------------------- |
| `--only id,id`                | Check only these effects and compositions             |
| `--thumbs missing\|all\|none` | Draw the docs pictures that are missing, all, or none |
| `--compositions-only`         | Check only the compositions                           |
| `--bench`                     | Time each effect at 1920 by 1080, at High and at Low  |
| `--url http://[::1]:5173/`    | Look for the dev server here                          |

The GPU timings come from timer queries and are the median of the frames
measured. The CPU time `render` takes to return is kept apart from them and
is a mean, because the browser rounds its clock to about a tenth of a
millisecond. The
suite's code is in [scripts/](scripts/), and
[pass-qa](.claude/skills/pass-qa/SKILL.md) explains each check.

### Saving a stack

The stack's name sits in the top bar after the wordmark, with a muted
"Edited" while it has changes that are not saved. A click on the name opens
the Stack menu: New stack, Save (`Ctrl` `S`), Save as… (`Ctrl` `Shift` `S`),
Rename…, Duplicate, Open… (`Ctrl` `O`), and Import file… and Export file… for
a single JSON file. Saving is always something you do: nothing is written to
the folder on its own, and New, Open or a dropped stack file asks first when
the stack has unsaved changes.

In Chrome and Edge, stacks are kept in a folder on your disk, which PASS asks
for the first time you save or open one
([stack-folder.ts](src/presets/stack-folder.ts)). Each stack is a folder of
its own, named after it:

```
Glow title/
  stack.pass.json   the stack and its inputs
  preview.webp      a still of the preview when it was saved
  media/a/…         copies of the pictures and models its inputs use
  media/fonts/…     copies of the font files its text is set in
```

so a stack can be copied, sent or put under version control as it is. Open…
lists the stacks, most recently saved first, each with its still, its name,
and how many layers it has and when it was saved. Type to narrow the list;
a click or `Enter` opens one. Rename, Duplicate and Delete show on the row
under the pointer, and Delete asks once more in the row. The browser
remembers the folder but asks again after a visit ends before PASS may use
it; until then the Stack menu offers Reconnect, which loads the pictures the
stack keeps there. In other browsers Save and Open work with a single file
through a download and a file picker.

A stack is saved with its inputs
([saved-inputs.ts](src/presets/saved-inputs.ts)): the samples and text in A,
B and D, with every text setting, a model's camera and the sliders and shape
keys that follow the sound, a sequence's frame rate, how each picture is
fitted, which end of the depth map is near, and the sound with its
Sensitivity and Smoothing. Your own pictures, models and font files are
copied into the stack's folder, up to 25 MB each. A video, a sound file, the
camera, the screen and the microphone are not copied: when the stack opens,
the line under the preview names each one to choose again, and saving
before you do keeps them in the stack as they were.

The stack you are working on is also kept in the browser half a second
after it last changed, with which saved stack it is and whether it had been
edited, so a reload continues where you left off.

A saved stack carries each layer's full shader source along with its bypass,
opacity, blend mode, control values, the controls that follow the sound,
wires and place in the graph view, and the timeline
([stack-file.ts](src/presets/stack-file.ts)). It therefore keeps your edits,
and still opens after the library changes. The file is validated when it is
read: anything that is not a PASS stack is turned away, a malformed layer,
wire or value falls back to its default, and a wire that would close a loop is
cut. Files from before the graph (version 1) still open, wired as a chain,
and files from before the timeline open with an empty one.

A sample shot is saved by its address, which must be one of PASS's samples,
so a stack file cannot make PASS fetch from elsewhere. A shot from your own
file keeps only its name, since the file is not saved: after a reload its
block reads faint and its picture menu offers to choose the file again.

A link can open a stack: `?stack=` names a stack file on the same site, as
`studio/?stack=../pieces/haze.pass.json`, and PASS opens it once the last
visit's stack is back, asking first if that has unsaved changes
([stack-link.ts](src/presets/stack-link.ts)). The address loses the
parameter at once, so a reload keeps the work since. A stack on another site
is refused, with a line under the preview saying so: a link from elsewhere
could otherwise put any shader in front of whoever follows it.

## Exporting

Export (`E`, or the button in the top bar) writes the stack as it stands. Code
can be copied or downloaded, and every export runs as it is, with no edits.

![The Export dialog, with a row for each kind of code and capture](docs/screenshots/interface-export.webp)

| Export        | File                       | What it is                                                       |
| ------------- | -------------------------- | ---------------------------------------------------------------- |
| Web page      | `pass-effect.html`         | One file that plays the stack with plain WebGL2 and no libraries |
| Web component | `pass-effect.js`           | A script that defines the `<pass-effect>` element                |
| Player file   | `effect.pass-player.json`  | The stack and its pictures, for the PASS Player package          |
| Three.js      | `pass-effect.three.js`     | An ES module with a `PassEffect` class for a three.js renderer   |
| GLSL          | `<effect>.frag` or `.vert` | The selected layer's shader, exactly as it is sent to the GPU    |
| PNG           | `pass-frame.png`           | The current frame at the preview's pixel size                    |
| WebM          | `pass-recording.webm`      | 3, 5 or 10 seconds of the preview, or the whole timeline         |

```html
<script src="pass-effect.js"></script>
<pass-effect src="photo.jpg" grain-amount="0.2" progress="0.5"></pass-effect>
```

```js
import { PassEffect } from './pass-effect.three.js';

const effect = new PassEffect(renderer);
effect.set('uGrainAmount', 0.2);
effect.render({ input: texture, time: clock.getElapsedTime() });
```

A stack that reads a second picture or a depth map takes them the same way in
each export: `src-b` and `src-depth` on the element, `setInput('b', image)`
and `setInput('depth', image)` on the page's player, and `inputB` and `depth`
in the three.js `render()` call.

A stack with controls that follow a sound is given one with `setAudio`, on the
page's player, the element and the three.js class alike. It takes an `<audio>`
or `<video>` element, a `MediaStream` such as a microphone, or an
`AnalyserNode` of your own:

```js
const music = document.querySelector('audio');
player.setAudio(music);
```

Until then the controls stay where they were set, so the export shows the
stack at rest. The sound itself is not written into the file.

The page, the element and the PASS Player start the clock only once the
stack's own pictures have loaded, so a simulation that starts from the
picture sees it on its first step. A simulation's patterns are measured in
its own pixels, so on a canvas much smaller than the preview it was made in
it looks coarser; the Player's `setMinimumWidth(pixels)` draws it at least
that wide and lets the browser scale it down, as the gallery does with each
card.

A stack with a timeline plays it in every export, from the start, with the
same holds, transitions, keys and easing, and loops if the timeline does. A
control with keys follows them, and `set()` leaves it to them. The page
and the element carry each shot as a PNG inside the file; the three.js class
is given a texture for each shot. Each can be steered:

```js
player.pause(); // the page: also player.play(), player.seek(seconds)
document.querySelector('pass-effect').seek(2.5); // the element
effect.setShots([first, second, third]); // three.js, then render() as before
```

The element also has `currentTime` and `duration`, and the page's player and
the three.js class `time`, `duration` and `setLoop(loop)`. A video shot
travels as the frame the preview showed when you exported. Give a shot a
video again with `player.setShot(index, video)` (or `setShots` with a
`THREE.VideoTexture`) and it follows the timeline as it does in PASS. WebM
records the whole timeline from its start, however long it is.

A Player file is played by the PASS Player, a package in
[player/](player/README.md) that is built from the same runtime as the page
and the element, so all three draw the same pixels. The file holds data and no
code, so the player on a site can be updated apart from the effects it plays:

```html
<script type="module">
  import '@robotjoshua/pass-player';
</script>
<pass-player src="effect.pass-player.json" grain-amount="0.2"></pass-player>
```

`npm run build:player` builds it into `player/dist`. The file also holds a
poster, a WebP still of the preview at the moment of export, at most 960
pixels wide, for a page to show where the stack is not playing.

### The gallery

The gallery in [gallery/](gallery/) is a page of pieces made in PASS, each
one playing live in the PASS Player. It is built from the package's source,
so it is also the package's first real user. A piece is two files in
`gallery/public/pieces/`, both written by PASS: its Player file, which the
card plays, and its stack file, which Open in PASS loads into the studio
through a `?stack=` link. To add one, export the Player file, save the stack
with Export file…, name both after the piece and add it to its group in
[pieces.ts](gallery/src/pieces.ts) with a title and a line on how it works.
The gallery shows its pieces in groups, each under a heading with a line
on what its pieces share: the compositions of the emergent systems first,
then the effects.

A card shows the poster until it is in view and plays only then
([playback.ts](gallery/src/playback.ts)). A browser keeps about sixteen
WebGL contexts and drops the oldest when another is made, so no more than
six cards play at once, first come first served; a card that leaves the view
gives its context back and shows its poster again. Opening a piece stops the
grid and plays the piece large, beside its layers, each of which unfolds the
shader exactly as the GPU runs it, with the Player file and the stack file
to download. With reduced motion asked for, the grid stays on its posters.

`npm run build:site` builds the gallery into `site/` and the studio into
`site/studio/`, for GitHub Pages at `/pass/`. The workflow in
[.github/workflows/pages.yml](.github/workflows/pages.yml) runs the checks,
builds the site and publishes it on every push to `main`, once Pages is set
to GitHub Actions in the repository's settings. The site is live at
[robotjoshua.github.io/pass](https://robotjoshua.github.io/pass/). The
studio finds its samples through Vite's base address, so it runs under any
path.

A build of the studio is an installable app
([vite-app.ts](vite-app.ts)). After the build the plugin writes
`manifest.webmanifest`, with the colour read from the design tokens and the
icons in `public/` (drawn from `favicon.svg`), and `sw.js`, the service
worker in [src/service-worker.js](src/service-worker.js) with the list of
every built file filled in. The studio starts the worker only once it has opened,
with a linked stack and its pictures, so on a slow connection the download
never holds up what a first visit came to see. On install the worker copies
all of them, about 8 MB, and serves those copies first, so the app opens without a network and
each launch shows one whole version. A new release is copied in the
background and takes over the next time PASS is opened, so a running
session never mixes two versions. The dev server has no worker. The gallery's dev
server (`npm run dev:gallery`) serves the gallery alone, so Open in PASS
works only in the built site.

A 3D model travels as a still: the page and the element carry the frame the
preview is showing when you export, at the preview's size, and it stands
where the camera and its animation left it. The model's depth, when input D
shows it, travels the same way, as a still that matches. The exports do not
carry the model or draw it. In three.js, render your own scene to a texture
and pass that as `input`, and its depth as `depth`.

- **One plan, drawn three ways.** The list of steps a frame runs is worked out
  by [frame-plan.ts](src/renderer/frame-plan.ts), a function with no GPU in
  it. The preview follows that list, and so does every export:
  [export-model.ts](src/export/export-model.ts) turns it into plain data, with
  each shader as the text the Compiled view shows. An export cannot wire or
  blend a stack differently from the preview, because it never decides how.
- **The exported code is real code.** The player that draws a stack
  ([runtime-player.js](src/export/runtime-player.js)), the page, the element
  and the three.js class are ordinary files in `src/export/`, linted and
  formatted like the rest. An exporter fills in the stack and nothing else, so
  what you read in the repository is what you get in the file.
- **The timeline is timed the same way.** The timing and the easing live
  twice, in [timeline.ts](src/stack/timeline.ts) for the preview and in
  [runtime-timeline.js](src/export/runtime-timeline.js) for the exports,
  with the same steps and constants, and give the same shots, the same
  progress and the same keyed values for every moment, to the last digit. The runtime is written into
  an export only when the stack has a timeline.
- **Sound is measured the same way.** The measuring lives twice, in
  [audio-bands.ts](src/media/audio-bands.ts) for the preview and in
  [runtime-audio.js](src/export/runtime-audio.js) for the exports, with the
  same bands, gains and timing, and the Sensitivity and Smoothing of the
  preview written in. Given the same sound, a control moves in the export as
  it did in PASS.
- **Nothing to add afterwards.** Control values, blend modes and the quality
  setting are written in. The page and the element carry the pictures the
  stack reads as PNGs inside the file (scaled down only above 2048 pixels), so
  they show the same frame the preview does when opened from disk.
- **Controls keep their names.** A control is set by its uniform's name
  (`uGrainAmount`), and by the same name in kebab case without the `u` as an
  attribute (`grain-amount`). Where two layers declare the same uniform, the
  layer's name goes in: `uBloomIntensity`, and `uBloom2Intensity` for a second
  Bloom. Each file opens with a table of its controls, grouped by layer.
- **Three.js is a target, not a dependency.** The module imports `three` from
  the project it is dropped into. It uses `RawShaderMaterial` so the shaders
  run as written, draws into its own render targets and restores the
  renderer's target, clear colour and auto-clear when it is done. PASS works
  on colour as a screen shows it, so give it textures with `NoColorSpace`, or
  pass `{ linearInput: true }` for a scene drawn into a render target.
- **Code is not exported while a shader has an error.** The preview keeps
  running the last version that compiled, but an export holds the code as it
  is written now, so the dialog names the layer to fix instead.
- **PNG and WebM come from the canvas.** A WebGL canvas forgets its picture
  once it is shown, so the PNG is taken in the same turn as a draw
  ([capture.ts](src/export/capture.ts)). The recording is the canvas's own
  stream through `MediaRecorder`, at the size set by the render scale.

The exports are checked against the preview pixel by pixel: the same stack is
drawn at the same times by the renderer, by the exported player and by the
three.js module, and the frames are compared. Stacks with driven controls are
checked the same way, with all three listening to the same spectrum.

## Live editing

The Code tab is a CodeMirror 6 editor ([src/editor/](src/editor/)). Edits are
compiled 300ms after typing pauses.

![The Code tab beside the preview, showing a shader's header comment](docs/screenshots/interface-code.webp)

- **A broken shader never blanks the preview.** The renderer links the new
  program before it lets go of the old one, so a failed compile leaves the last
  good version running.
- **Errors point at the right line.** The driver reports problems as
  `ERROR: 0:12: message`: a source number, then a line.
  [shader-errors.ts](src/editor/shader-errors.ts) reads both, and because of
  the `#line` directives the line already refers to the author's source. The
  line gets a gutter marker and a tint, and the errors are listed under the
  editor; click one to jump to it.
- **The Compiled view hides nothing.** It shows the exact string the renderer
  passed to the GPU, returned by the renderer itself, with every line PASS
  added (the prelude and any included file) shaded.
- **Overlay mode** moves the editor over the preview on a translucent backing,
  so code and result are visible together.

### The scratch

The switch under the preview, or `S`, swaps the stack for the scratch: one
shader written away from the stack ([scratch.ts](src/ui/scratch.ts)). It is
the same kind of file as a library effect, with the prelude, `#include` and
`@ui` controls, and the Controls, Code and Info tabs work on it as they do on
a layer.

- **The stack is not touched.** The scratch has a `Renderer` and a canvas of
  its own over the preview's, fed the same inputs. Only the one on show is
  drawn, so the stack keeps its feedback history while you try something.
- **Work goes both ways.** Right-click a layer for "Open in scratch" to work
  on its code there. Save to layer writes it back, as one edit in the Code
  tab that undo takes back, and Add to stack puts the scratch in the stack as
  a new layer. Neither runs while the scratch has an error.
- **It stays.** The scratch, and the layer it came from, are kept in the
  browser between visits (`pass.scratch`).
- **It is a file too.** Under `npm run dev`, the dev server
  ([vite-scratch.ts](vite-scratch.ts)) keeps the scratch in
  `.pass/scratch.frag`, which git ignores, and what its last compile said in
  `.pass/scratch-errors.txt`. Change the file in any editor, or ask Claude
  Code to, and the scratch shows it at once, as one edit undo takes back;
  read the errors file to see whether it compiled. This needs no API key.
  Every PASS window open on the dev server shares the one scratch: a change
  made in any of them, by typing or by Claude, shows in all the others.

### Writing with Claude

On the author's machine, a Claude tab sits beside Controls, Code and Info
([src/assist/](src/assist/)). Describe an effect, or a change to the selected
layer, and Claude (Opus 5.5) writes it to the same conventions the library
follows: the shader rules it is given are the `pass-glsl` skill itself, with
the shared GLSL and two library effects as examples.

- **Claude sees what it made.** Each version goes through a `submit_effect`
  tool. A hidden second renderer ([trial-render.ts](src/assist/trial-render.ts))
  compiles it at both quality levels and draws it over copies of the inputs,
  so the live stack is never touched. Compiler errors, or two pictures one
  second apart, go back to Claude, which fixes or refines the shader, up to
  six versions.
- **Nothing changes behind your back.** A new effect is added after the
  selected layer. A change, to a layer or to the scratch (the tab's third
  choice), is made in the editor as one edit, which undo takes back, and
  every shader carries a credit line with the request.
- **The key stays on the server.** Put `ANTHROPIC_API_KEY=...` in
  `.env.local`, which git ignores, and for a key that is not tied to a
  workspace, `ANTHROPIC_WORKSPACE_ID=...` as well. PASS reads both from that
  file alone, so an `ANTHROPIC_API_KEY` set in the shell for another tool
  cannot replace them. Only `npm run dev` reads them: the dev server
  adds it to requests on their way to the API, behind a path that is made new
  each time the server starts, so no other page can use it. Without a key, or
  in a build, the tab and the API client are left out altogether.
- **Save what you like.** A layer that is not from the library, whether
  Claude wrote it or you typed it, can be saved into it from the same tab.
  Claude proposes the folder name, category, tier and presets; PASS draws its
  picture for the docs; and the dev server ([vite-library.ts](vite-library.ts))
  writes the folder, the picture, the entry in [docs/effects.md](docs/effects.md)
  and the counts. It only ever adds: a folder that exists is refused.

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
| `int`     | Menu            | `options` (`"Mix,Add"`) `default`    |
| `bool`    | Switch          | `default` (`true` or `false`)        |
| `vec3`    | Colour swatch   | `default` (`#rrggbb`)                |
| `vec2`    | X and Y sliders | `min` `max` `step` `default` (`x,y`) |

Every type also accepts `label`, `group` and the flag `hidden`. An `int` with
`options` is a choice between named values, numbered from 0 in the order
given.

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
- **A slider can follow a sound.** Any `float` control can be driven by one
  of the four measurements of the sound input, from the Audio group under the
  controls. The value you set stays the control's value; the frame sends that
  value moved by the sound, held inside the control's range
  ([audio-drive.ts](src/media/audio-drive.ts)).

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
- **Left panel**: the media inputs A, B and D and the sound, then the effect
  stack, then the library, which lists every effect by category, essential
  effects first, with a dot in coral, green or magenta for its tier
  (essential, common or specialist). An input set
  to text, an image sequence or a 3D model shows its controls under its row,
  which a chevron in the row's gutter folds away
  ([model-options.ts](src/ui/model-options.ts), with [camera-options.ts](src/ui/camera-options.ts) for its camera and [shape-options.ts](src/ui/shape-options.ts) for its shape keys), and so does the sound ([audio-row.ts](src/ui/audio-row.ts)). Click an effect to add it
  after the selected layer. Drag the line above the library to give it more or
  less of the panel; the stack and the library scroll separately.
- **Right panel**: Controls, Code and Info for the selected layer, or for the
  scratch while the preview shows it. The Info tab
  is read from the header comment of the shader itself
  ([shader-header.ts](src/shaders/shader-header.ts)).
- **Top bar**: the quality switch, the render scale menu and the readout
  button ([perf-controls.ts](src/ui/perf-controls.ts)), then opening and
  saving a stack, Export ([export-dialog.ts](src/ui/export-dialog.ts)), the
  shortcut sheet and the panel toggles.
- **Preview**: the canvas, with the performance readout in its top-left corner
  ([perf-readout.ts](src/ui/perf-readout.ts)) and a strip beneath it for
  the Stack and Scratch switch with the scratch's actions, messages, the
  progress slider and the frame size. The timeline strip sits above it when
  open. The readout's figures sit
  straight on the picture with a thin outline, so they stay readable over
  light and dark frames alike. It is hidden while the editor is over the
  preview.
- **Graph view** ([graph-view.ts](src/graph/graph-view.ts)): docked between
  the preview and that strip, opened with `N` or the button in the top bar,
  with a draggable top edge. It is plain DOM for the nodes and two SVG layers
  for the wires, one under the nodes and one over them for the wires of the
  node in hand, and it draws from the stack without keeping a copy of it.

The chrome is grey, with white as the accent for focus and controls in use.
Its only hues are five step colours, one for each step a picture takes to the screen: Load,
Upload, Fit, Effects and Output. They are small markers only
([pipeline-step.ts](src/ui/pipeline-step.ts)). Load marks the Input section
and the letters A, B and D; Fit marks the current fit in an input's menu;
Effects marks the Stack section and the selected layer; Output marks the frame
size under the preview and the Export dialog. In the graph each node carries
a rule in its step's colour, and each wire the colour of the node it leaves.
Upload has no control of its own, so it has no marker in the app.

Every colour, size and duration comes from
[tokens.css](src/styles/tokens.css). The rules behind them are in the
`pass-ui` skill.

### Keyboard shortcuts

| Key                | Action                      |
| ------------------ | --------------------------- |
| `[`                | Toggle left panel           |
| `]`                | Toggle right panel          |
| `N`                | Toggle the graph view       |
| `Home`             | Fit the graph in view       |
| `Shift` `A`        | Add a node in the graph     |
| `T`                | Toggle the timeline         |
| `K`                | Play or pause the timeline  |
| `S`                | Show the stack or scratch   |
| `P`                | Change the readout          |
| `1` `2` `3`        | Show Controls, Code or Info |
| `Ctrl` `.`         | Toggle overlay mode         |
| `H`                | Bypass the selected layer   |
| `Shift` `D`        | Duplicate it                |
| `X`                | Delete it (`Delete` also)   |
| `Ctrl` `O`         | Open a saved stack          |
| `Ctrl` `S`         | Save the stack              |
| `Ctrl` `Shift` `S` | Save the stack as a new one |
| `E`                | Export                      |
| `?`                | Show the shortcut sheet     |

Sliders and the opacity number: drag to set, hold Shift for fine adjustment,
double-click to reset. Drag a layer by the handle at its left edge to reorder
it, and right-click a layer for Duplicate, Open in scratch and Delete.

## Project structure

```
public/            static assets (sample images and models, video, favicon)
src/
  main.ts          app entry point
  service-worker.js  the installed app's offline copy of every built file
  renderer/        WebGL2 context, programs, textures, ping-pong framebuffers, pass graph, 3D model pass, render loop
  shaders/
    common/        shared GLSL (noise, color, math helpers)
    presets/       one folder per effect: shader.frag (or shader.vert) + meta.json
  stack/           effect stack model: layers, wires, opacity, blend mode, bypass
  graph/           node graph view: nodes, sockets, wires, layout
  editor/          CodeMirror setup, GLSL error markers, compiled view
  controls/        uniform parser + auto-generated UI controls
  media/           image, vector, video, sequence, text, colour field, 3D model, webcam, screen and sound inputs
  export/          Three.js, plain WebGL, web component and GLSL exporters, PNG and WebM capture
  presets/         preset loading, saving, JSON import/export
  perf/            frame timing and per-pass cost estimates
  ui/              layout, panels, stack list, preset browser, info panel
  assist/          Claude writing effects: the prompt, the write-and-try loop, the trial renderer
  styles/          design tokens (CSS variables) and base styles
player/            the PASS Player package: plays Player files exported from PASS
gallery/           the gallery: pieces made in PASS, played by the PASS Player
.github/           the workflow that publishes the gallery and the studio with GitHub Pages
docs/              architecture notes + screenshots of each effect
```

## Technology

- Vite and strict TypeScript, with no UI framework
- Raw WebGL2 for the renderer, with no rendering library in the core
- CodeMirror 6 for the editor, Lucide for icons, Inter and JetBrains Mono for
  type
- Three.js only as an export target: it is never installed or imported by PASS
- The Anthropic TypeScript SDK for the Claude tab, loaded only under the dev
  server

The production build is split so that the editor library is cached apart from
PASS's own code, and the export code is fetched the first time the Export
dialog is opened.

## Browser support

PASS needs WebGL2. It is developed and tested in Chromium browsers (Chrome
and Edge); Firefox and Safari have not been tested. GPU timings need the
`EXT_disjoint_timer_query_webgl2` extension, which Chrome and Edge provide.
Without it the readout shows frame times only. WebM recording uses whichever of
VP9 or VP8 the browser's `MediaRecorder` offers. Animated GIF, WebP and PNG
files play through the browser's `ImageDecoder`; where that is missing they
load as a still.

## License

[MIT](LICENSE). A few shaders are based on other people's published work.
Each says so in its header, and
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) lists them with their
licences.

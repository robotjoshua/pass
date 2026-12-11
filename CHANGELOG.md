# Changelog

All notable changes to PASS are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- PASS installs as an app. The built studio has a web app manifest, icons
  drawn from the favicon, and a service worker that keeps a copy of every
  built file, so Chrome and Edge offer to install it, it opens in a window
  of its own and it works offline after its first visit. A new release takes
  over the next time PASS is opened. The README links to the live studio and
  gallery at the top.

- Pyramid passes. A shader whose header carries `@pyramid N` is drawn down a
  chain of N textures that halve in size, back up it, and once at full size,
  which makes a very wide blur cheap. The built-in uniforms `uPyramid`,
  `uPyramidDown`, `uStage` and `uLevel` tell the shader which draw it is in.
  Every exporter draws the same chain.
- Blur, the 24th effect: a blur from slight to frame-wide, built on a pyramid.
- `color.glsl`, shared colour helpers: luminance, the conversion between
  display values and amounts of light, and the OKLab colour space.
- `pyramid.glsl`, the shrink and enlarge filters pyramid effects share.
- `dither()` in `noise.glsl`, which hides banding in smooth gradients.
- Three transitions, which makes 27 effects. Warp is a sweep whose edge zooms
  both pictures, Morph bends each picture toward the other as they cross-fade,
  and Pixelate breaks both into squares and swaps them at the coarsest point.
  They are rewritten from gl-transitions (MIT).
- Colour Grade has Lift, Gamma and Vibrance controls.
- CRT has a Pattern menu with an aperture grille, a slot mask and a shadow
  mask, and a Corners control.
- `THIRD-PARTY-NOTICES.md`, which credits the sources some shaders build on.
- Text as a media input: type a title, pick a font or load a font file, and
  set weight, size, tracking, line height, alignment and colours. The letters
  are drawn at the frame's size, and a line too long for the frame shrinks to
  fit.
- Image sequences. Several images chosen or dropped together play in the
  order of their names at a frame rate set under the input's row.
- Animated GIF, WebP and PNG files play at the timing in the file.
- Screen capture as a media input: a screen, a window or a browser tab.
- "Show whole picture" on each input, which shrinks a picture to fit the
  frame where "Fill frame" crops it. Every exporter places it the same way.
- A depth input, D, beside inputs A and B. It takes a grey picture in which
  brightness is distance, and "White is near" or "White is far" in its menu
  says which way round the file is drawn. A shader reads it through the new
  built-in `uDepth`, where 0 is always the nearest point and 1 the farthest.
- Three depth effects, which makes 30. Fog fades the distance into a colour
  by the Beer-Lambert law, and can lie low and drift. Focus Blur is a depth
  of field that keeps one distance sharp. Parallax turns a flat picture into
  a shallow 3D scene that follows the pointer.
- A Landscape sample and its depth map, to try the depth effects on.
- Depth follows the chain. A layer that reads depth is wired to the nearest
  layer before it that has a Depth output, such as Parallax, so effects after
  one that moves the picture read a depth map moved the same way.
- The page, web component and three.js exports carry the depth map:
  `setInput('depth', image)`, a `src-depth` attribute, and `depth` in the
  three.js `render()` call.
- A sound input, the fourth row of the Input section: a built-in Beat, an
  audio or video file, or the microphone. Each frame it is measured into
  Level, Bass, Mid and Treble, with Sensitivity and Smoothing controls and a
  small level meter in the row.
- Sound can drive any slider. The Audio group at the foot of the Controls tab
  picks the band a slider follows and how far it moves, and a mark on the
  slider's track shows the live value. Drives are saved with the stack.
- `setAudio(source)` on the page's player, the `<pass-effect>` element and the
  three.js class, which takes an `<audio>` or `<video>` element, a
  `MediaStream` or an `AnalyserNode`. An export measures sound exactly as the
  preview does, so a driven control moves the same way outside PASS.

- 3D models as a media input. Inputs A and B take a glTF 2.0 file, a `.glb`
  or a `.gltf` with the files beside it, read by a loader written for PASS:
  meshes, the node tree, base colour (factor, texture and corner colours),
  the metallic, roughness and emissive factors, and opaque, cut-out,
  see-through and two-sided materials. Draco, meshopt and Basis textures
  are refused with a message that names them.
- A model is drawn with real geometry, a depth buffer and four samples a
  pixel, under a fixed studio light worked out in linear light, straight
  into the texture the effects read.
- A camera under a model's row: Spin, Rotate, Tilt, Distance, Lens, Light and
  Background.
- A Knot sample model.
- The page and web component exports carry a still of a model input, the
  frame the preview shows at its size.
- A model's own depth map for input D. The draw that makes the model's
  picture also writes how far each pixel is from the camera, so Fog, Focus
  Blur and Parallax work on a model with no depth file. D links to a model
  when one is loaded and D is empty, and its menu offers "Depth of model A"
  and "Depth of model B". Exports carry it as a still beside the model's.
- Material pictures on a model: normal maps, metallic-roughness maps,
  occlusion maps and emissive maps, and the emissive strength extension.
  Normal maps need no tangents in the file.
- Model animation. Clips that move, turn or scale nodes play in a loop, with
  linear, stepped and cubic-spline keys, picked from an Animation menu under
  the model's row with a Speed slider. The camera frames the whole movement.
- A Gyro sample model, with material pictures and an animation.
- Skins on a model. A mesh tied to bones bends with them, on the GPU: the
  vertex shader reads one matrix for each bone from a float texture, so a rig
  can have any number of bones, four to a corner.
- Morph targets on a model (shape keys in Blender), for positions and
  normals. A mesh can have any number, read from a texture in the vertex
  shader, and a clip can animate their weights with linear, stepped or
  cubic-spline keys. The 32 strongest at each moment are mixed.
- Sparse accessors in a glTF file are read, which is how Blender stores a
  shape key that moves part of a mesh.
- An Anemone sample model, bent by 72 bones and swollen by a shape key.
- Shape key sliders. A model with morph targets gets a Shape keys row under
  its input, with a slider for each key under the name the file gives it.
  Keys that share a name on several meshes share a slider, a key the playing
  clip animates is shown dimmed, and more than eight keys start folded.
- A shape key can follow the sound, by a band and an amount, with the same
  mark on its slider that a driven effect control has.
- The Anemone sample has a second clip, Drift, which moves its bones and
  leaves its shape key free.
- `uDelta`, a built-in uniform: the seconds since the frame before. The
  preview and every export work it out the same way from the frame times, so
  an effect that moves by it looks the same in both.
- Halftone has an Inks menu. CMYK prints the picture with four inks, each on
  its own grid of dots at the angles print uses, where One keeps the single
  ink it always had. The Magazine preset shows it.
- Dither has a Pattern menu: Bayer matrices 2, 4 and 8 blocks wide, clustered
  Dots and Noise. The Bayer matrix is now built from the bits of the pixel's
  position, so one function gives every size.
- Particles has Swirl size and Wisps controls for the flow the loose dust
  rides on.
- A 3D model's camera can follow the sound. "Drive the camera" under its
  sliders makes Rotate, Tilt, Distance, Lens or Light follow a band by an
  amount, with the same mark on the slider that any driven control has.
- Dither has a sixth pattern, Blue noise: a 32 by 32 threshold matrix made
  with the void-and-cluster method, which spreads its dots evenly with no
  grid to see.
- A Claude tab, for the author's own machine. Describe an effect, with a
  reference picture if you like, and Claude writes it as a PASS shader; or
  describe a change to the selected layer. Each version is compiled at both
  quality levels and drawn over the inputs in a hidden second renderer, and
  the errors or the pictures go back to Claude, which fixes and refines it up
  to six times. A new effect is added after the selected layer; a change is
  made in the editor as one edit that undo takes back. The shader carries a
  credit line with the request. The tab exists only under `npm run dev` with
  `ANTHROPIC_API_KEY` in `.env.local`: the dev server adds the key on its way
  to the API, behind a path made new each start, and a build leaves the
  feature out entirely.
- Save to library, in the Claude tab, for a layer that compiles and is not
  yet a library effect. Claude proposes the folder name, category, tier and
  two or three presets, each checked against the shader and the library;
  PASS draws the docs picture over the Chart sample; and the dev server
  writes the effect's folder, its picture, its entry in `docs/effects.md`,
  its place in the README's table and the new effect count. It never
  overwrites anything, and the layer becomes the library effect it was saved
  as.
- The scratch: a shader written away from the stack. The switch under the
  preview (or `S`) shows it in place of the stack, drawn over the same inputs
  by a renderer and a canvas of its own, so the stack and its feedback
  history are left alone. Controls, Code and Info work on it as they do on a
  layer, with the Compiled view and the error list, and it is kept in the
  browser between visits. It starts as a short shader that shows input A.
  "Open in scratch" in a layer's right-click menu copies the layer in; Save
  to layer writes it back as one edit that undo takes back, and Add to stack
  puts it in the stack as a new layer, values and drives included. A shader
  with an error stays in the scratch.
- The scratch's file. Under `npm run dev` the scratch is also
  `.pass/scratch.frag`, which git ignores: PASS writes it on each compile,
  with what the compile said in `.pass/scratch-errors.txt`, and a change to
  the file from an editor or from Claude Code shows in the scratch at once,
  as one edit undo takes back. No key is needed. The dev server carries the
  messages over its own HMR connection, so a build has none of it.
- The Claude tab can write into the scratch: a third choice, Scratch, beside
  New effect and Change layer, changes the scratch's shader the same way.
- Wet Slate, the 31st effect and the first saved through PASS itself: a dark
  slate with pale veins and a slow film of water that catches soft
  highlights, written with Claude.
- The library ranks its effects as essential, common or specialist. Each row
  has a dot in its tier's colour (coral, green or magenta), essential effects come first
  in each category, and a key above the list names the three. The tier is a
  new required `tier` field in each effect's `meta.json`.
- An input's settings, such as a text input's font and size or a model's
  camera, and the sound's settings fold away with a chevron in the row's
  gutter, so a tall input no longer crowds the stack. The fold is remembered.
- Iterate passes. A shader whose header carries `@iterate N` (at most 32) is
  drawn N times a frame into a pair of textures of its own, each draw reading
  the last through the new built-in `uIterated`, then once more for its
  result. `uIteration` and `uIterations` tell it which draw it is in. The pair
  is the frame's size at high quality and half of it each way at low, where
  Shape Wipe takes about 3.3 ms at 1080p on an RTX 3060 rather than 5.5. The
  pair holds 16-bit floats where the browser can draw into them, so an
  iteration can keep pixel positions. Every exporter draws the same
  iterations.
- `jump-flood.glsl`, a jump flood: seed draws, jumps that halve from 2048
  pixels to 1, and the signed distance to a shape's outline.
- Shape Wipe, the 35th effect: a transition in which the second picture fills
  a shape held in a mask, such as a title from the Text input or an SVG
  logo, and grows out of it as a widening outline, with a lit edge. A jump
  flood of twelve draws builds the distance field it follows.
- The timeline (stage 29): shots played through inputs A and B in turn, each
  held for a set time, with a transition between each two. A transition is
  one of the stack's transition layers, a duration and an easing (Linear,
  Ease in, Ease out, Ease in and out, or a custom cubic Bézier), or a cut.
  While one runs, its layer's progress goes from 0 to 1 along the curve and
  every other layer stays at 0. A strip under the preview (`T`) has Play
  (`K`), Loop, the time and a track to scrub, with a block for each shot and
  transition to edit. With no shots PASS works as before, with the Progress
  slider.
- The timeline is saved with the stack. Sample shots are saved by address
  and must be PASS's own samples; a shot from a file keeps its name and asks
  for the file again. Stacks saved before the timeline open with none.
- Every export plays the timeline with no edits, timed and eased number for
  number as in PASS: the page and the element carry each shot inside the
  file, and the three.js class takes a texture for each with `setShots`. All
  three have `play()`, `pause()` and `seek(seconds)`. WebM records the whole
  timeline.
- Keys on controls (stage 30). The Keys group in the Controls tab animates a
  slider on the timeline: each key is a value at a time, eased toward the
  next along a curve of its own, and moving an animated slider sets a key at
  the playhead. The selected layer's keys show as diamonds on the strip's
  track, to select, edit, drag in time or remove. A slider can follow its
  keys and the sound at once. Keys are saved with the stack, renamed with
  its layers, copied with a duplicated layer and dropped with a removed one,
  and every export plays them, number for number as in PASS.
- The timeline plays from its first shot, so one shot is enough to animate
  controls over its hold.
- While the timeline plays, input rows A and B name the shot each one shows,
  as "Shot 2", following the playhead, and their menus offer only the fit.
  The media each row held comes back when the timeline stops.
- A video or image sequence in a shot follows the timeline. It plays from its
  start as its shot comes into view, loops if the shot outlasts it, pauses
  with the timeline and shows the right frame while scrubbing or seeking.
  Videos off screen are paused. In every export, a video given as a shot
  with `setShot` or as a `THREE.VideoTexture` does the same.
- The graph view zooms. Ctrl+wheel or a trackpad pinch zooms around the
  pointer, from 40% to 150%; the wheel alone still pans. The graph fits
  itself in view when it is first shown, on `Home` and on a double-click of
  the background, and fits again when the dock changes size until it is
  panned or zoomed by hand.
- An add menu in the graph view: `Shift+A`, or a right-click on the
  background, opens a searchable list of the library's effects at the
  pointer. The effect is added after the selected layer, as from the
  library, and its node goes where the menu opened.
- A faint dot grid behind the graph, which pans and zooms with it.
- With no layers, the graph says how to start.
- 16-bit pictures between passes (stage 31). Every picture a pass hands to
  the next, and every texture a pass keeps of its own (feedback, pyramid
  levels, an iterate pair), is a half float where the browser can draw into
  one, which is nearly everywhere. Values below 0 and above 1 survive from
  pass to pass, and steps are fine enough that a dark gradient brightened
  later in the chain no longer bands: lowering a picture to a twentieth and
  raising it back over three passes used to leave 14 grey levels and now
  leaves all 256. The screen still clips and rounds once, at the end, so an
  effect on its own looks as before. A browser that cannot draw into half
  floats gets 8 bits throughout, as before. Every export does the same. At
  1080p on an RTX 3060 a three-effect stack costs about half a millisecond
  more a frame.
- A Clamp switch on Math and Mix, as in Blender: on, the node clips its
  result to black and white.
- Saved stacks (stage 32). The stack's name sits in the top bar after the
  wordmark, with a muted "Edited" while it has unsaved changes, and opens
  the Stack menu: New stack, Save, Save as, Rename, Duplicate, Open, and
  Import and Export of a single file. In Chrome and Edge stacks are kept in
  a folder on disk that you choose, one folder for each stack with its
  file, a still of the preview and copies of its own pictures, models and
  fonts. The Open dialog lists them with their stills and can search,
  rename, duplicate and delete. Saving is explicit, and New or Open asks
  before unsaved changes are lost. Other browsers save and open one file.
- A stack is saved with its inputs: samples, text and its settings, a
  model's camera and the drives on it, a sequence's frame rate, fits,
  white-is-near, and the sound with its Sensitivity and Smoothing. A video,
  a sound file and the live sources are named to choose again when the
  stack opens, and kept in it until they are.
- Ctrl+Shift+S saves the stack under a new name.
- Colour fields as a media input (stage 33). Inputs A and B can be one flat
  colour, or a linear or radial gradient between two colours, with an Angle
  for the linear one. Gradients blend in OKLab so their middle stays clear.
  The field is drawn at the frame's size and saved with the stack.
- The PASS Player (stage 34). Export has a Player file row, which writes the
  stack and its pictures as `effect.pass-player.json`, and the new package in
  `player/` plays it: `<pass-player src>` with an attribute for every
  control, or `createPlayer(canvas, file)`. It is built from the same runtime
  files as the Web page and Web component exports and draws the same pixels.
  `npm run build:player` builds it.
- The gallery (stage 35). `gallery/` is a page of pieces made in PASS,
  playing live in the PASS Player: at most six at once, only while in view,
  each with its poster until then. Opening a piece plays it large beside its
  layers, whose shaders unfold exactly as the GPU runs them, with its Player
  file and stack file to download and an Open in PASS link. Eight stand-in
  pieces are made from library effects. A Player file now carries a poster,
  a still of the preview. The studio opens a stack named by a `?stack=` link
  on its own site and refuses one from anywhere else. `npm run build:site`
  builds the gallery and the studio into `site/`, and a GitHub Actions
  workflow publishes it with GitHub Pages.
- The visuals (stage 36): seventeen effects that draw a whole picture of
  their own, which makes 52 effects, in five new library categories.
  Biological has Microscopic Organisms, Deep-Sea Organisms, Botanical
  Fractals and Radiolaria. Mathematical has Gyroid Structures, Cymatics,
  Fingerprints and Orbital Patterns. Optical has Liquid Interference, Optical
  Geometry and Crystal Formations. Fluid Systems has Ferrofluid, Ink
  Diffusion and River Systems. Image & Environment has Brutalist
  Architecture, Human Portrait and Neon Cityscape. Each has four presets: one
  named for its look, then Minimal, Complex and Experimental, the same shader
  with other values, which makes 68 configurations. A Seed control makes each
  repeatable, and the ray-marched ones have a Ray steps control.
  `docs/effects.md` lists every preset and control, and what each visual
  costs as measured.
- Simulations (stage 37). A shader whose header carries `@simulate N` keeps
  a state of its own between frames, in one or two half-float textures
  (`uState`, `uState2`, written with `fragColor` and `fragState2`), stepped N
  times every sixtieth of a second at a fixed tick, so a simulation runs the
  same at any frame rate. `uStep` says which draw is which: 0 seeds the
  state, a positive number is a step, -1 draws the picture. A second number,
  `@simulate 4 0.5`, keeps the state at a share of the frame's size. A
  particle effect with `@simulate` keeps each point's state in
  transform-feedback buffers instead. Both export runtimes step the same.
- Kept frames. `@history N` keeps the last N frames (at most 32) of the
  Image input in a texture array, and `pastFrame(uv, framesAgo)` in the new
  `history.glsl` reads any of them, blending between two for a fraction.
- Fields: pictures that carry a quantity instead of a colour, such as
  Velocity, Density, Temperature, Nutrients, Stress or Age, each with a
  contract for what its channels hold. A layer names its field inputs with
  `@ui field="..."` and its field outputs by label, and a field input is
  wired, like depth, to the nearest layer before it that writes that kind.
  A wire that would close a loop or carry the wrong kind is refused.
- Four quality levels, Low, Medium, High and Ultra, with `PASS_LEVEL` beside
  `PASS_QUALITY` in the prelude. A simulation's state and kept frames shrink
  with the level.
- Time controls in the strip under the preview: hold, step one tick,
  restart, a new seed for every layer that has one, a view of any field
  instead of the picture, a before-and-after comparison and full screen. The
  Info tab lists what each layer reads, writes and keeps.
- `uSound`, the sound input's level, bass, mid and treble as a built-in
  uniform, so a shader can listen without a driven control. Player files are
  version 2 because of it.
- The emergent systems: thirty effects that keep state, read the past or
  hand fields on, which makes 82 effects, in five new library categories.
  Living Systems has Mycelium Intelligence, Cellular Metamorphosis, Entropy
  Garden, Pixel Ecology, Negative Life and Optical Parasite. Optical
  Phenomena has Gravitational Canvas, Spectral Anatomy, Invisible
  Atmosphere, Vacuum Collapse, Quantum Interference and Photonic Fluid. Time
  & Memory has Temporal Fossils, Chronological Fracture, Memory Decay,
  Digital Sediment, Recursive Observer and Digital Archaeology. Mathematical
  Anomalies has Impossible Space, Attractor Engine, Aperiodic Reality,
  Dimensional Slicing, Visual Resonance and Magnetic Typography. Physical
  Transformations has Granular World, Phase Transition, Structural Fatigue,
  Acoustic Matter, Synthetic Weather and Chromatic Evolution. Each has four
  presets, which makes 120 configurations. `docs/effects.md` lists every
  preset and control, what each costs as measured, and what each
  approximates.
- `half-float.glsl`: `halfRound`, which rounds a simulation's value to the
  half-float grid up or down at random, so a change smaller than the grid's
  spacing still adds up.
- Compositions: sixteen stacks of the new systems in which the layers act on
  each other, through a field, a picture used as food or terrain, or motion
  remembered. Compositions… in the Stack menu opens one in place of the
  stack, asking first if it has unsaved changes. `docs/compositions.md`
  shows each.
- The validation suite. `npm run validate`, with the dev server running,
  opens PASS in a headless Edge or Chrome on its own origin and profile,
  draws every effect, preset and composition with PASS's own renderer, and
  fails what does not compile at every quality, is flat or black, does not
  change over time when it should, starts differently after a restart, or
  has presets that look the same. It also draws the docs pictures and, with
  `--bench`, times each effect on the GPU with timer queries.
- Eight discipline skills in `.claude/skills/`: shader engineering,
  computational mathematics, simulation, optics, generative art, art
  direction, GPU performance and QA.
- A still of each effect beside its library row. Hovering a row, or reaching
  it with the keyboard, shows the effect's picture from `docs/screenshots/`
  with what it does and its presets.
- Auto in the Scale menu. PASS reads the GPU's time for a frame twice a
  second, steps the render scale down when a frame costs more than 12
  milliseconds, and back up when the larger frame would fit with room to
  spare. Without a GPU timer it goes by the frame rate.
- The gallery in groups: Emergent systems, sixteen pieces made from the
  compositions, then the eight Effects pieces, each group under a heading
  with a line on what its pieces share.
- `setMinimumWidth(pixels)` on the PASS Player draws a stack at least that
  wide on a smaller canvas, so a simulation keeps the scale of detail it was
  made at. The gallery gives each card its poster's width.
- Hidden Line, an eighteenth visual in Image & Environment: a city of striped
  towers drawn as a pen plotter would, with the lines a nearer tower hides
  left out. Each pixel's ray walks the city's grid to the nearest tower, and
  ray differentials measure its distance from the stripes and edges in
  pixels, so every line keeps one width. Its Experimental preset draws the
  towers behind as dashes. The look follows ln, Michael Fogleman's 3D line
  art engine (MIT); no code is taken from it.
- A mask on every layer. Each node in the graph ends with a Mask input that
  no shader reads: the blend step lays the layer over the picture beneath
  only where the mask is bright, on top of its opacity and blend mode, so any
  effect can be limited to part of the frame without changing its shader. A
  Mask field is read by its red channel. Every export and the PASS Player
  draw it; a Player file with a masked layer is version 3, so an older
  player refuses it rather than drawing it unmasked.
- Mask settings. A Mask group in the Controls tab chooses what the selected
  layer is masked by (the inputs, or any output of a layer that does not
  depend on it), reads a picture by its brightness or its alpha, inverts
  it, and sets a black point and a white point that stretch a soft mask
  into a hard edge. View mask shows the mask itself in the preview, in
  grey, as the blend reads it. A masked layer's row in the Stack panel
  shows a mark that opens the same choices, which its right-click menu
  lists too. The settings are saved with the stack and drawn by every
  export.
- The validation suite checks masked layers: each is compared with the blend
  worked out from its parts, with its mask view, and with the runtime every
  export and the PASS Player draw with, which must match it exactly.
- Negative Type, the seventeenth composition: Hidden Line drawn twice, the
  second with ink and paper swapped and shown only through a word in input
  B.

### Changed

- The Open and Save buttons in the top bar are gone: the stack's name opens
  the Stack menu, and Ctrl+O and Ctrl+S still work.
- A reload brings back the inputs as they were, not only the stack.

- Math and Mix no longer clip their result unless Clamp is on, so a value
  outside 0 to 1 reaches the next node, which can bring it back. Mix's
  Screen clips both pictures to 0 to 1 before its formula.
- The Add blend mode keeps light that passes white for the layers after it,
  and a layer's opacity fades the light its effect made rather than the
  light clipped to white. A Particles layer at half opacity therefore
  shows its brightest clusters brighter than before. Screen and Overlay
  clip both pictures to 0 to 1 first, as their formulas assume.

- The wires of the node under the pointer, the node being dragged and the
  selected node are drawn over the other nodes, a little wider, so a wire
  that runs behind other nodes can be followed. A long wire that passed
  under a node used to look plugged into one of its sockets.
- A bypassed node dims its labels as well as its title, and a line across it
  shows the input it passes on to each output.
- A node's border brightens on hover, its title shows a grab cursor, the
  selected or dragged node has a stronger outline, and the socket a dragged
  wire would plug into grows.
- With no layers, the Output node waits beside Input A instead of under the
  Depth node.

- Every fold's chevron turns in 120ms rather than jumping.
- A folded library keeps its place in the left panel. Its title used to drop
  to the foot of the panel, far from where it was clicked, so the library
  seemed to disappear; now it stays put and the stack keeps its size.

- The interface is colour-coded by the five steps of the render pipeline,
  Load, Upload, Fit, Effects and Output, with the hues the tutorial deck uses.
  Each step colour is a small marker: a dot after the Input and Stack section
  titles, the frame size and the Export title, the letters A, B and D of the
  inputs, the check on the current fit in an input's menu, a rule on the left
  of every graph node, and the wires and wired sockets, which take the colour
  of the node they leave. The selected layer's edge marker is the Effects
  colour where it was the accent. The colours are tokens in `tokens.css`, set
  through `data-step` (`src/ui/pipeline-step.ts`), and the `pass-ui` skill
  says where each may appear.
- The accent is white instead of blue, so it no longer reads as the Load
  step. It still marks focus, the slider in use, a switch that is on and the
  active tab. Numbers in the editor keep their accent and are set in medium
  weight, which now sets them apart from keywords.
- Particles drift on a flow made from curl noise, walked a few steps each
  frame, where they used to follow a noise direction. The flow stirs the dust
  without squeezing it into hard lines, stays inside the frame, and a second
  flow, set by Wisps, gathers it into soft strands. The drift looks different
  from before; Drift and Speed keep their meaning.
- Trails fades, zooms and tints by the time that passed, so a trail is as
  long at 144 frames a second as at 60, where it used to be far shorter. Its history is rounded up or down at random, which lets a slow
  fade on a fast screen still reach black.
- Dither's Pattern slider is named Amount, and its Newsprint blue preset uses
  the Dots pattern.
- Halftone's Fine screen preset gives way to Magazine.
- The Input section gives way and scrolls inside itself when it holds more
  than the left panel has room for, where it used to push the library off
  the foot of the panel.
- A bypassed or deleted node with several outputs passes on, for each output,
  the input of the same name, where it used to pass its main input on all of
  them. A new layer takes over only the wires that carried the picture.
- Bloom is rebuilt on a six-level pyramid and works on amounts of light. Its
  glow is now both tight and wide at once, where the old one stopped at a
  fixed radius. The Radius control is replaced by Spread, and the glow is
  laid over the picture so that it cannot clip to flat white.
- A saved stack keeps the Bloom, CRT and Colour Grade it was saved with,
  because a stack file holds each layer's shader.
- CRT draws each scanline as a beam of light, summed from the three nearest
  rows in linear light. The lines merge in the highlights and stand apart in
  the midtones, as on a real tube, and neither they nor the mask darken the
  picture. Rows too fine for the pixel grid fade out, which stops moire.
- Colour Grade works on amounts of light. A stop of exposure is a true
  doubling, white balance keeps a grey's brightness, and contrast pivots on
  18% grey. When a grade pushes white past what a screen can show, the
  highlights are compressed to fit and no longer clip flat. With neutral
  settings the picture passes through unchanged.
- Smooth noise eases with a fifth-degree curve and each layer of fractal noise
  is turned against the last, which removes the faint grid creases in Noise
  Flow, Noise Texture, Liquid, Dissolve, Light Leaks and Particles.
- Gradient Mesh, Colour Ramp and Noise Flow blend their colours in OKLab, so
  the colours between two swatches stay vivid.
- Noise Flow dithers its output, as Gradient Mesh does.
- Film Grain is strongest in the midtones and fades toward black and white.
- The megapixels in the performance readout count the real size of every
  draw, now that some draws are smaller than the frame.
- An SVG input is redrawn at the frame's size, so its edges stay sharp
  however small the file says it is. It was stretched from its own size.
- The input menu's "Choose file" is "Choose files", and a drop takes several
  files at once.
- The Pages workflow builds on Node 24 with the current versions of its
  actions (checkout 7, setup-node 7, configure-pages 6,
  upload-pages-artifact 5, deploy-pages 5), which run on Node 24 rather
  than the deprecated Node 20.
- Video, webcam and screen inputs are uploaded to the GPU only when they
  show a new frame, counted with `requestVideoFrameCallback`, and not on
  every frame PASS draws. A 30 fps video on a 120 Hz display is now copied
  a quarter as often. An upload of the same size writes into the texture
  it already has (`texSubImage2D`) instead of allocating a new one. The
  exported page, the web component and the PASS Player do the same with a
  `<video>` given to `setInput`; in a browser without
  `requestVideoFrameCallback` they still read the video every frame.

### Fixed

- An example opened from the gallery on a first visit showed its layers
  over empty inputs. The service worker started with the page, and its
  download of every file of PASS held up the example's own picture on a slow
  connection. The studio now starts the worker once it has opened, linked
  stack and pictures included.

- A shader saved with Windows line endings no longer reads every control as 0. The uniform parser and the socket reader split lines on `\r\n` as well
  as `\n`.
- The page, the element and the PASS Player started their clock before the
  stack's own pictures had loaded, so a simulation that starts from the
  picture, such as Cellular Metamorphosis or Acoustic Matter, started from
  an empty input and grew from noise. Each now waits for its pictures, or
  for them to fail, before the first frame.
- The exports and the PASS Player stepped a particle simulation with the
  framebuffer of the draw before still bound. When that framebuffer held the
  picture the simulation reads, WebGL refused the step as a feedback loop, so
  Magnetic Typography lost its starting state and its filings never formed
  the lettering. The step now binds the layer's own target first, as the
  studio does.
- New seed in the strip under the preview found no seed to change, because
  it looked for a control named `uSeed` and every effect names its own
  (`uFerrofluidSeed`, `uMemorySeed`). It now takes the control whose name
  ends in `Seed`, so it works for the 46 effects that have one.
- Ink Diffusion's first drop falls 0.3 seconds in, so a long interval, as in
  its Minimal preset, no longer leaves the picture empty until then.
- New stack empties the scratch too. It kept the last stack's shader, so
  the Claude tab's Scratch mode went on changing that shader rather than
  writing a new one. Opening a stack keeps the scratch's shader but forgets
  the layer it came from, since a layer of the new stack can have the same
  id and Save to layer would have written over it.
- The Claude tab used an `ANTHROPIC_API_KEY` set in the shell, such as one
  meant for a local model server, in place of the key in `.env.local`. The
  key is now read from that file alone, with an optional
  `ANTHROPIC_WORKSPACE_ID` for a key that is not tied to a workspace.
- Microscope Slide no longer shimmers in a small preview. Granules, hairs,
  ribs, stripes and chloroplasts finer than a few pixels fade to their
  average, and ciliates rock half as far as they swim.
- Bacteria at the rim of a Microscope Slide clump no longer blink in and out
  as they jiggle: whether a cell belongs to the clump is decided from where
  it rests, not from where it has wobbled to.
- Microscope Slide's bacteria no longer jump as they jiggle. The distance to
  each cell was rounded to steps of several pixels by a lost float
  precision, which gave every cell a hard edge that snapped from place to
  place. Cells now have the soft edge and membrane ring the other organisms
  have.
- Microscope Slide's organisms no longer jump to another place and back,
  which showed in the preview and in an exported page, most of all with both
  open. Each organism's random numbers come from hashing the exact bits of
  its seed, and the seed was worked out with a multiply and an add that a
  GPU may fuse into one step or round twice, so one compiled copy of the
  shader could get a seed one bit apart and deal that organism out
  somewhere else. Seeds and the offsets added before a hash are now whole
  numbers and eighths, which need no rounding, so every copy gets the same
  bits. The organisms each Slide number deals out have changed as a result.
- Dither averages each block instead of reading the pixel at its middle, so
  a thin line moving through the picture shifts a block's shade a little at
  a time instead of making whole rows of blocks flip at once.
- Trails no longer leaves a faint ghost that never fades at high persistence.
- Disposing a renderer gives its WebGL context back to the browser, rather
  than leaving it for the garbage collector.

## [1.0.0] - 2026-12-03

### Added

- Project setup: Vite, strict TypeScript, ESLint, Prettier and the MIT license.
- Folder structure for the renderer, shaders, stack, editor, controls, media,
  exporters, presets, performance tools, interface and styles.
- `CLAUDE.md` with the project goal, the PASS naming rule and the design rule.
- Minimal entry point that opens a WebGL2 context on the preview canvas.
- Single-pass WebGL2 renderer: full-screen triangle, shader compile and link
  that keeps the last good program, render targets, a render loop and recovery
  from a lost context.
- The shader prelude with the built-in uniforms `uInput`, `uInputB`,
  `uFeedback`, `uResolution`, `uTime`, `uMouse` and `uProgress`.
- Media input from images, video files and the webcam, with drag-and-drop and
  an internal pass that crops media to the frame.
- A fully commented starter shader and two sample images.
- Project skills: `pass-dev`, `pass-ui` and `pass-glsl`.
- Interface shell: top bar, collapsible and resizable side panels, the preview
  with its progress slider, and Controls, Code and Info tabs. The layout is
  remembered between visits.
- Design tokens for colour, type, spacing, sizes and motion, with Inter and
  JetBrains Mono.
- Shared components: icon button, slider, menu, tooltip, tabs, collapsible
  section and a keyboard shortcut sheet.
- Media input rows for A and B with a menu for samples, files and the webcam.
- Info tab populated from the shader's header comment.

- Live GLSL editor with debounced recompiling. A shader that fails to compile
  leaves the last good one running.
- Compile errors marked on the offending line and listed under the editor.
- Read-only Compiled view showing the exact text sent to the GPU, with the
  injected prelude shaded.
- Overlay mode, which places the editor over the preview (`Ctrl` + `.`).
- The stack row and Info tab follow the shader's header comment as it is
  edited.

- Controls generated from `@ui` uniform annotations: sliders for `float`,
  steppers for `int`, switches for `bool`, colour swatches for `vec3` and X/Y
  sliders for `vec2`, arranged in collapsible groups.
- Controls follow the code as it is edited. A value the user has set is kept,
  and everything else tracks the `default=` in the annotation.
- Custom uniform values in the renderer, with locations resolved when the
  program or the uniform set changes rather than every frame.
- The Starter shader exposes its ripple and wipe settings as controls.

- The effect stack: any number of layers run as a chain of passes over a
  ping-pong pair of render targets, each layer with its own compiled program.
- Per-layer bypass, opacity and blend mode (Normal, Add, Multiply, Screen,
  Overlay), applied by a separate blend pass that the Code tab shows.
- Feedback buffers for shaders that read `uFeedback`.
- Stack rows with a bypass switch, blend menu, opacity scrubber, drag to
  reorder, an Add effect menu, and Duplicate and Delete (`Shift`+`D`, `X`, or
  right-click).
- The Controls, Code and Info tabs follow the selected layer. Each layer keeps
  its own code, cursor, undo history, errors and control values.
- Two effects to stack with the Starter: Trails and RGB Split.

- The effect library: 17 effects in seven categories, each with a line-by-line
  commented shader, an info panel and two or three presets. New in this stage:
  Bloom, Colour Grade, Film Grain, Light Leaks, Mouse Displacement, Ripple,
  Gradient Mesh, Noise Flow, Dissolve, Liquid, Reveal, Particles, CRT, Dither
  and Halftone.
- The Library section lists effects by category and adds one to the stack with
  a click. A draggable divider sets how the left panel is shared between the
  stack and the library.
- A preset menu at the top of the Controls tab, which reads Custom once a
  control has been moved.
- `#include "file.glsl"` for shared GLSL in `src/shaders/common/`, expanded in
  place with `#line` directives so error lines still match the editor. The
  first shared file is `noise.glsl` (hash, value noise and fractal noise).
- Particle effects: a vertex shader marked `@particles <count>` places points,
  which PASS draws as soft dots with additive blending. The Code tab shows the
  dot shader under Point.
- Stacks are saved in the browser as they change and restored on reload. Save
  stack and Open stack (`Ctrl`+`S`, `Ctrl`+`O`, or drop the file on the
  preview) write and read a validated JSON file.
- A third sample image, the PASS wordmark, for particles and transitions.

- The node graph. The stack is now a graph: each layer stores a wire for each
  of its inputs, and the Stack panel lists the layers in the order they run.
- A graph view docked under the preview (`N`), in the manner of Blender's
  compositor: drag nodes, drag wires between sockets, pull a wire off to
  remove it, pan the background. Loops are refused.
- Sockets read from the shader: `uInput`, `uInputB`, any `sampler2D` the
  shader declares for itself, and several outputs through an `@outputs` header
  tag with the new built-in uniform `uOutput`.
- Six utility nodes, written for PASS: Mix, Math, Colour Ramp, Noise Texture,
  Separate Colour and Combine Colour.
- `options="A,B,C"` on an `int` uniform turns its control into a menu.
- Saved stacks (file version 2) keep wires and node positions. Version 1
  files still open, wired as a chain.

- A performance readout in the corner of the preview: frames per second,
  frame time and, where the browser can time the GPU, the GPU time of the
  frame. `P` steps it through Frame, Frame and passes, and Off.
- Per-layer GPU times, measured with a timer query around one layer per frame,
  with the number of full-screen draws and megapixels shaded per frame.
- A global quality switch, High or Low, in the top bar. It sets the
  `PASS_QUALITY` define, so every layer is recompiled and the Compiled view
  follows.
- Render scale (25%, 50%, 75% or 100%) in the top bar, which draws the frame
  with fewer pixels and lets the browser stretch it.
- Quality, render scale and the readout mode are remembered between visits.

- Export (`E`, or the button in the top bar): a dialog with one row for each
  thing PASS can write. Code can be copied or downloaded.
- Web page export: one HTML file that plays the stack with plain WebGL2 and no
  libraries, with the pictures it was designed on inside it.
- Web component export: a script that defines `<pass-effect>`, with every
  control as an attribute, plus `src`, `src-b` and `progress`.
- Three.js export: an ES module with a `PassEffect` class that runs the stack
  on a three.js renderer and puts the renderer's state back afterwards.
- GLSL export of the selected layer's shader, exactly as it is sent to the GPU.
- PNG of the current frame and WebM recordings of 3, 5 or 10 seconds, with an
  optional sweep of the transition progress from 0 to 1.
- Code export is refused, with the layer named, while a shader has an error.

- Documentation: `docs/effects.md`, a gallery with a picture of every effect
  and the idea behind it in one sentence, and `docs/architecture.md`, the map
  of the modules and the life of a frame.
- Screenshots of the interface and of all 23 effects in `docs/screenshots/`,
  the effects drawn by PASS's own renderer.
- A page description for search engines and link previews.

### Changed

- The list of steps a frame draws is now worked out by a function with no GPU
  in it (`planFrame`), which the preview and every exporter share.

- The production build is split in three: PASS's own code, the editor
  library, which changes only when it is upgraded, and the export code, which
  is fetched the first time the Export dialog is opened.
- The left panel starts wider, so the longest effect name fits beside its
  blend mode and opacity at 1280 pixels.
- The performance readout's figures have a thin outline, which keeps them
  readable over a light picture.
- The shortcut sheet shows two keys for one action on a single row.
- The README is in its final form, with pictures and links to the new
  documents.

- The finished frame is drawn into a texture and then copied to the screen,
  instead of the effect drawing to the screen directly.

- A slider's fill is neutral at rest and takes the accent only while the
  slider is in use.

- The temporary stage 2 controls (drop halves, scroll for progress, `C` for the
  webcam) are replaced by the interface.

- The Starter shader is retired. Its ripple is now the Ripple effect and its
  wipe is the Reveal transition; a new stack starts with Ripple.
- The Add effect row in the stack is replaced by the Library section.
- RGB Split uses the shared hash from `noise.glsl`, which works on the bits of
  its input and does not degrade as time grows, unlike a sine-based hash.
- The Compiled view shades every line PASS added, including included files,
  and not only the prelude.

- The renderer plans a frame backward from the output, draws only the layers
  the output depends on, and takes render targets from a pool that reuses one
  as soon as nothing reads it. A straight chain still needs two.
- `uInputB` is a wire, which starts on input B, instead of always being the
  second media input. An input with no wire reads black.
- A new source folder, `src/graph/`, for the graph view.

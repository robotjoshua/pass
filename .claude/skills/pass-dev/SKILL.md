---
name: pass-dev
description: Development workflow and code conventions for PASS, the WebGL2 effects tool - the staged build process, what "done" means for a stage, the end-of-stage report, commit and changelog rules, the folder structure rule, and the TypeScript and WebGL2 conventions for the renderer, stack, editor, controls, media, perf and export code. Use this whenever you plan, write, refactor, review or commit any code in the PASS repository, start or finish a build stage, add a dependency or a folder, or prepare a hand-off report, even for a small fix.
---

# PASS development workflow

PASS is a portfolio centerpiece for WebGL developer roles. A reviewer at an
agency will read the code as closely as they look at the effects, and the
author will be asked to explain it. So the standard is a shipping product that
its author fully understands: small modules, honest names, no leftovers, and a
record of how it was built.

Use `pass-ui` for anything visible and `pass-glsl` for anything GLSL. This
skill covers how the work is organised and how the TypeScript is written.

## Stages

PASS was built in eleven stages, and later work continues the numbering.
Finish one before starting the next, because each ends in something the
author tests by hand.

1. Project setup and CLAUDE.md
2. Renderer: single pass, media input, built-in uniforms
3. UI shell and design tokens
4. Live editor, error markers, Compiled view, overlay mode
5. Auto-controls from annotations
6. Effect stack: multi-pass, blend modes, reorder, feedback buffers
7. Effect library with presets and info panels
8. Node editor: a Blender-style graph view of the passes
9. Performance readouts, quality and render scale
10. All exporters
11. Polish pass, README and docs screenshots
12. Pyramid passes, Bloom and Blur on them, and shared colour and noise GLSL
13. CRT and Colour Grade rebuilt in linear light, and three more transitions
14. More media inputs: sharp SVG, text, image sequences, animations, screen
    capture, and a fill or whole-picture fit
15. A depth input and `uDepth`, with Fog, Focus Blur and Parallax
16. A sound input measured into four bands, which can drive any slider
17. 3D models as a media input: a glTF reader and a model pass with depth
18. A model's own depth map in input D, material textures, and node animation
19. Skins and morph targets on a model, animated, and sparse accessors
20. Shape key sliders on a model, which can follow the sound
21. Shader follow-ups: CMYK Halftone, Dither patterns, curl-noise Particles,
    and `uDelta`, which makes Trails independent of the frame rate
22. A model's camera sliders can follow the sound, and blue noise for Dither
23. The interface colour-coded by the five steps of the render pipeline
24. A Claude tab that writes and changes effects, trying each version in a
    hidden second renderer
25. Save to library: a layer written by Claude or by hand becomes a library
    effect, with its folder, docs picture and docs entry written by the dev
    server
26. The scratch: a shader written away from the stack, drawn by its own
    renderer, which can come from a layer, be saved back to it or join the
    stack
27. The scratch's file: under the dev server the scratch is also
    `.pass/scratch.frag`, which an editor or Claude Code can change, and the
    Claude tab can write into the scratch
28. Iterate passes (`@iterate N` and `uIterated`), a shared jump flood, and
    Shape Wipe built on it
29. The timeline: shots played through inputs A and B, with a transition
    between each two, saved with the stack and played by every export
30. Keys on controls: sliders animated along the timeline, eased key to key
31. 16-bit pictures between passes, where the browser can draw into half
    floats, and a Clamp switch on Math and Mix
32. Saved stacks: the Stack menu and the stack's name in the top bar, a
    folder of stacks on disk with an Open dialog, explicit saving with an
    Edited marker, and the inputs saved with the stack
33. Colour fields: a solid colour, or a linear or radial gradient blended in
    OKLab, as input A or B
34. The PASS Player: a Player file export, and a package in `player/` that
    plays it with the exports' own runtime, as `<pass-player>` or on a canvas
35. The gallery: pieces in `gallery/` played by the PASS Player, a poster in
    the Player file, `?stack=` links into the studio, and a GitHub Pages
    site built from both
36. The visuals: seventeen procedural pictures in five new library
    categories, each with Minimal, Complex and Experimental presets; a still
    of every effect beside its library row; and an automatic render scale

Stage 8 was added on 2026-12-03 at the author's request. The decisions behind
it:

- The stack stays. It is the quick, linear way to work, and a stack is a graph
  wired in a straight line. The node editor is a second view that also allows
  branching and merging.
- Nodes look and behave the way a Blender user expects: familiar names (Mix,
  Color Ramp, Math, Noise Texture, Separate and Combine), input sockets on the
  left, outputs on the right, wires dragged between them.
- There is no import from Blender. Blender cannot export node trees as GLSL,
  and its node shaders are GPL, so nothing is copied from it. Every node is
  written for PASS.
- The renderer already separates describing a frame (`plan`) from running it
  (`render`), so the graph changes the description and not the render loop.
- The graph view has its own folder, `src/graph/`, approved when the stage
  started. The graph itself is the stack: wires, sockets and run order live in
  `src/stack/`.
- Every node is a pass. Fusing several nodes into one shader was left out, so
  a graph costs one full-screen draw per node, and pictures between nodes were
  8 bits per channel. Stage 31 made them half floats where the browser
  allows; fusing is still left out.

`CHANGELOG.md` shows which stages have landed.

### Working a stage

1. **Plan first and show the plan.** Before writing code, list the modules
   you will add or change, what each one is responsible for, and any decision
   that has more than one reasonable answer. Keep it short enough to read in a
   minute.
2. **Build.** Stay inside the stage. If you notice something that belongs to a
   later stage, leave it and mention it in the report.
3. **Verify.** Run `npm run check` and `npm run build`. Then run the app and
   use the feature in a browser: load media, drag the control, trigger the
   error path. Confirm the console is clean. A stage is not done because it
   compiles.
4. **Record.** Add the stage to `CHANGELOG.md` under Unreleased and update the
   README where the stage changes how PASS works.
5. **Commit.**
6. **Report**, using the format below.

After stage 3 and again at the end of stage 11, take screenshots and run the
review checklist in `pass-ui`, fixing what fails before reporting.

### End-of-stage report

Close every stage with these three parts, in this order:

- **What exists now**: what was built, in plain terms, and anything that was
  deliberately left for a later stage.
- **What to test**: concrete steps the author can follow in the browser, each
  with the result to expect.
- **Concept to learn**: the one WebGL or graphics idea this stage rests on,
  explained in a short paragraph and tied to the file where it lives. Choose
  the idea an interviewer is most likely to ask about.

The author is a visual designer growing into WebGL. Write the concept so it
teaches, and prefer one idea explained properly over three mentioned.

## Commits

- Small commits with a clear subject in the form `type: summary`, using
  `feat`, `fix`, `refactor`, `docs`, `style`, `perf`, `test` or `chore`.
  Lower-case summary, imperative mood, no trailing full stop.
- One concern per commit. A stage is usually several commits, with the last
  one completing it.
- Write `PASS` in capitals in messages.
- `npm run check` passes at every commit.

## Structure

The folder layout in `CLAUDE.md` is fixed. Put code where a newcomer would
look for it:

| Folder      | Owns                                                       |
| ----------- | ---------------------------------------------------------- |
| `renderer/` | Everything that touches `gl`                               |
| `stack/`    | The stack as plain data: layers, wires, sockets, run order |
| `graph/`    | The graph view: nodes, wires, layout; draws from the stack |
| `controls/` | Parsing uniforms and building controls from them           |
| `editor/`   | CodeMirror, error markers, the Compiled view               |
| `media/`    | Media sources: stills, video, sequences, text, live, sound |
| `export/`   | Turning a stack into code other projects can run           |
| `presets/`  | Loading, saving and validating presets                     |
| `perf/`     | Timing and cost estimates                                  |
| `ui/`       | Layout and panels; composes the modules above              |
| `assist/`   | Claude writing effects: prompt, loop, trial renderer       |
| `styles/`   | Tokens and base CSS                                        |

`player/`, beside `src/`, is the PASS Player package. It has its own
`tsconfig.json` and Vite build, and imports nothing from the app except the
runtime files in `src/export/`, which its build joins into one module. A change
to a `runtime-*.js` file changes the exports and the package together, so test
both. The Player file format lives in `player/src/player-format.ts`; raise
`PLAYER_VERSION` when a file written now would not play on an older player.

Two boundaries keep the codebase explainable:

- Only `renderer/` calls WebGL. Other modules describe what they want (a
  stack, a source, a uniform value) and the renderer does it.
- `stack/` holds data and emits changes; it knows nothing about the DOM or the
  GPU. The UI and the renderer both read from it.
- `graph/` is a view. It is handed a description of the stack to draw and
  reports what the user did; it never keeps a second copy of the document.

If a feature seems to need a new folder, stop and explain why before creating
it. When the first real file lands in a folder, delete its `.gitkeep`.

## TypeScript

- Strict mode with no escape hatches: no `any`, no `as` casts that silence the
  checker, no non-null `!`. Narrow with a check, and throw a clear error when
  something that must exist does not.
- Named exports only. One clear responsibility per file. File names are
  kebab-case (`ping-pong.ts`); types and classes are PascalCase; functions and
  variables are camelCase; constants are UPPER_SNAKE_CASE.
- Prefer plain functions and typed data. Use a class when an object owns a
  GPU or DOM resource and needs a lifetime (`dispose()`).
- Model variants with string-literal unions and discriminated unions, not
  booleans that multiply (`blendMode: 'normal' | 'add' | ...`).
- No dead code, no commented-out code, no `console.*`, no TODOs without an
  owner stage. If code is not used yet, it is not written yet.
- Comment the why: a short doc comment on each exported function or type, and
  a line where a decision is not obvious. The code says what; do not repeat it.
- Validate data that crosses the boundary into PASS (imported preset JSON,
  dropped files, stored layout) before trusting it.

## WebGL2

- **Own what you create.** Every texture, framebuffer, program, buffer and
  vertex array has an owner that deletes it. Recompiling a shader deletes the
  old program; resizing deletes or reallocates the old targets.
- **Keep the last good program.** A compile or link failure returns the error
  log to the caller and leaves the working program running. Never show a black
  frame because of a typo.
- **Check completeness once.** Read shader and program logs after compiling,
  and check framebuffer status after allocating, not every frame.
- **No work in the frame that can be done before it.** The render loop does
  not allocate objects, look up uniform locations, query parameters or touch
  the DOM. Cache locations per program and reuse typed arrays.
- **Set state where it is used.** Each pass binds what it needs (program,
  framebuffer, viewport, textures) rather than relying on what the previous
  pass left behind, since hidden state dependencies are the usual source of
  WebGL bugs.
- **One draw per pass.** A pass is a full-screen triangle drawn into a
  framebuffer. The stack is a chain of such passes reading from one texture
  and writing to another (ping-pong). The model pass is the one exception
  (see "3D models").
- **Handle context loss.** Listen for `webglcontextlost` and
  `webglcontextrestored`, and rebuild GPU resources from the stack data.
- **Time the GPU on the GPU.** A draw call only queues work, so a JavaScript
  clock around it measures nothing useful. Use the timer query in
  `renderer/gpu-timer.ts`. One query runs at a time, a single pass must be
  bracketed with `gl.finish()` or its cost leaks into the passes after it,
  and that isolation runs only while pass timing is on. Report the median of
  several measurements, never a single one.
- **Performance budget.** A typical three-effect stack holds 60fps at high
  quality on a mid-range laptop. Measure before and after any change to the
  render path, and say in the report if a stage cost frame time.
- **The automatic render scale changes the frame's size by itself.**
  `perf/auto-scale.ts` moves the scale a step when the GPU's time for a
  frame leaves the budget, and a resize clears what feedback effects
  remember. It waits between moves for that reason; keep any change to it
  slow to act, and test it with made-up timings as well as a real stack.

## Media sources

A media input is an element the renderer can upload (`<img>`, `<video>` or
`<canvas>`) with a few facts about it (`media/media-input.ts`). To add a kind
of source, add a file in `media/` that returns one, and keep to these rules:

- **A source that draws itself uses a canvas and a revision.** Raise
  `revision` each time the canvas changes. The renderer uploads a source that
  is not `dynamic` only when the number moves, so forgetting it shows a stale
  picture and raising it every frame wastes an upload.
- **`update(seconds, frameWidth, frameHeight)` is the only clock.** The render
  loop calls it before each frame. A source picks its frame from `seconds` and
  never runs a timer of its own, so everything stays in step with `uTime`.
  A source in a timeline shot is given the shot's own time instead, from
  when the shot came into view. A video has a clock of its own that cannot
  be handed a time, so the timeline player keeps it in step: playing while
  the timeline plays, sent back when it drifts, and paused on the exact
  frame while the timeline is held. `runtime-timeline.js` does the same.
- **`dynamic` is for sources that change on their own**, a video or a camera.
  Those upload every frame and need no revision.
- **Draw at the frame's size when the source has no size of its own.** Text
  and vector art are drawn again when the frame size changes, which is what
  keeps them sharp.
- **`dispose()` releases everything**: object URLs, decoders, bitmaps, camera
  and screen tracks.
- **The renderer and the exports fit a picture the same way.** A change to
  `fit.frag` or to the fit scale is made in `renderer.ts`,
  `runtime-player.js` and `runtime-three.js` together. The same goes for the
  list of pictures every frame starts with (black, A, B, depth) and for the
  turning over of a white-is-near depth map, which the fit pass does.
- **Depth travels down the chain.** `stack.ts` wires a layer's Depth input to
  the nearest Depth output before it, and puts those wires right again when a
  layer is added, moved, duplicated or removed. A wire someone placed by hand
  is never touched. Keep that true when changing how the list rewires.

## 3D models

A model is a media input with no element. `media/gltf.ts` reads the file into
plain data (`media/model.ts`), `media/model-input.ts` keeps the camera, and
`renderer/model-pass.ts` draws it. Nothing is borrowed from a glTF library.

- **The maths stays in `media/`, the GPU in `renderer/`.** The source hands
  the renderer finished matrices and directions each frame
  (`media/matrix.ts`), written into arrays made once. The model pass does no
  matrix work and the source never sees `gl`.
- **Raise `revision` only when the view changes.** A still camera in a frame
  of the same size must leave it alone, so a model that does not spin costs
  nothing after its first frame.
- **Put back what you change.** Every other pass assumes the depth test, face
  culling and blending are off, the depth mask on, and the full-screen
  triangle's vertex array bound. The model pass sets them back before it
  returns, and the renderer binds the triangle again after it.
- **Solid first, see-through last.** Opaque and cut-out meshes are drawn in
  any order with depth writes on. Blended ones follow, far to near, tested
  against depth but not written to it. The sorting list is built when the
  model is set, and sorted in place in the frame.
- **Refuse what cannot be read.** A file that needs Draco, meshopt or Basis
  textures throws an error that names the feature. Check
  every index and byte range against the data before using it: a model file
  comes from outside PASS. A missing picture is not an error; the model is
  drawn without it and the user is told.
- **The file's numbers are amounts of light.** Colour factors and corner
  colours are linear, and a base colour picture is uploaded as sRGB so the
  GPU converts it on reading. `model.frag` adds light in linear and converts
  to screen values once, at the end. The background colour is a screen value
  and is written as it is.
- **The model's shaders follow the commenting rule** in `pass-glsl`, though
  they are internal and take no `@ui` annotations.
- **Depth comes from the same draw.** The model's depth map is a second
  colour attachment written by `model.frag`, never a second pass over the
  meshes, so it cannot disagree with the picture. See-through meshes do not
  write it. The depth input holds a `model-depth` source that only names the
  slot whose model it follows; `main.ts` links and clears it.
- **Colour pictures and number pictures are uploaded differently.** Base
  colour and emissive pictures are sRGB. Normal, metallic-roughness and
  occlusion pictures hold numbers and are uploaded as they are; converting
  them would bend every normal. `ModelTexture.color` says which.
- **Pose without allocating.** `media/model-animation.ts` writes each
  frame's pose into arrays made at load, and raises `revision` only when the
  clip or the moment in it changes. Clips and channels that move nothing
  drawn are dropped by the loader, so the Animation menu never lists a clip
  that would do nothing.
- **Skin and morph on the GPU, from textures.** `model.vert` reads bone
  matrices and morph offsets with `texelFetch` from float textures
  (`RGBA32F`, a row for each bone; `RGB32F`, a run of pixels for each
  target), so neither has a limit a uniform array would set. The pose writes
  each skin's matrices into one array made at load and the model pass sends
  it with one `texSubImage2D`; a mesh's morph texture is sent once. Only the
  `MORPH_LIMIT` strongest targets are mixed, and the constant is in
  `model.vert` and `model-pass.ts` both: change them together.
- **A skinned mesh is placed by its bones alone.** Its own node's matrix is
  ignored, as glTF says. Joints are checked at load: a corner tied to a joint
  the skin does not have is an error, and a skin whose joints are outside the
  scene is dropped and its mesh drawn unbent.
- **Frame what moves.** `media/model-bounds.ts` measures a still model corner
  by corner, morphed and skinned on the CPU, and a moving one by a ball round
  each bone's corners at several moments of each clip, widened by how far
  the morph targets can reach. The second is a little generous by design.
- **Shape keys are part of the pose.** A model's settings hold a weight for
  each key (`media/model-shapes.ts` groups targets into keys by name) and
  the pose writes them before it samples the clip, so a clip that animates a
  key wins and its slider is shown disabled. The sound moves a key through
  `ModelInput.driveShape`, which changes the frame's weight and not the
  setting, and raises `revision` only when the rounded weight differs.
- **The frame grows with the keys, and only then.** `model.radius` is for the
  file as it is. The input adds `shapeAllowance`: what the keys as set, or as
  far as their drives can take them, add beyond the file's weights. With the
  sliders untouched a model is framed exactly as before.
- **Exports carry a still.** `Renderer.readInput` reads the slot's picture
  back and `export/media-snapshot.ts` writes it as a PNG. The exported
  players have no model code, so a change to how a model is drawn needs no
  change to them.
- **Test with files, not only the sample.** Build small glTF files in the
  test (a quad is enough) for each feature and each refusal, export one scene
  from Blender run from the command line, and check pixels: which colour is
  where, that near hides far in either file order, and that the picture is
  the same after a lost context. For animation, check a pose at chosen
  moments for each kind of key, and that a child follows its parent. For a
  skin, the strongest check is that a mesh carried rigidly by one bone draws
  exactly the picture the same mesh draws when a plain node carries it. For
  Blender, export a shape key that moves part of a mesh: that is what turns
  sparse accessors on.

## Sound

The sound input is not a media input: it has no picture, and the renderer
never sees it. It is measured into four numbers, and those move controls.

- **The measuring lives twice and must stay the same.**
  `media/audio-bands.ts` measures for the preview and
  `export/runtime-audio.js` for the exports. The band edges, the gains, the
  attack and release times and the largest step are the same numbers in both.
  Change one and change the other, then check that the two give identical
  values for the same spectra and the same times.
- **Time comes from the frame.** `AudioBands.update(seconds)` is called by the
  render loop with the frame's time, and the follower's step is worked out
  from the time that passed, so the result does not depend on the frame rate.
  The analyser's own smoothing is switched off for that reason.
- **A drive changes what is sent, not what is set.** `Renderer.driveUniform`
  overwrites the number a pass sends for one float. The value in the stack is
  the value the user set, and `setUniforms` puts it back when a drive is
  removed. Only `float` controls can be driven.
- **The list of driven controls is built outside the frame**, when the stack,
  a value or a drive changes. The frame only walks it. The same holds for
  the list of a model's driven shape keys, which is rebuilt when an input or
  a key changes.
- **Drives on media stay with the media.** A drive on an effect's control is
  part of the stack and is saved with it. A drive on a model's shape key is
  part of that input's settings and goes when the model does.
- **The meter and the marks have their own loop.** They are DOM, so they are
  drawn by a `requestAnimationFrame` loop in `main.ts` that runs only while a
  sound is in use or still falling back. The render loop still never touches
  the page.
- **A sound owns what it opens.** `dispose()` stops the element or the
  microphone tracks and takes its nodes out of the audio graph. PASS has one
  `AudioContext`, made the first time a sound is chosen, which is always from
  a click.

## The Claude tab

`src/assist/` lets Claude write and change effects. It is a tool for the
author's own machine, and these rules keep it that way:

- **Behind the flag, imported late.** `__PASS_ASSIST__` is true only under
  the dev server with `ANTHROPIC_API_KEY` in `.env.local`. Code that uses the
  SDK is reached only through a dynamic `import()` inside that check, so a
  build carries none of it. Confirm with a search of `dist/` after a change.
- **The key never reaches the page.** The dev server's proxy adds it, behind
  `__PASS_ASSIST_PATH__`, a path made new each start. The page sends a
  placeholder. `vite.config.ts` reads the key, and the optional
  `ANTHROPIC_WORKSPACE_ID`, from `.env.local` alone, never through
  `loadEnv`, which lets the shell's environment win.
- **One source of rules.** The system prompt is the `pass-glsl` skill, read as
  text, with the shared GLSL and two library effects. Change the conventions
  there, never in a second copy in the prompt.
- **Try, never touch.** Each version is tried in `TrialRenderer`, a second
  `Renderer` on its own canvas, over still copies of the live inputs. The
  live stack changes once, at the end: a new layer, or one undoable edit in
  the editor.
- **Saving only adds.** `vite-library.ts` writes a new effect into the
  repository on `__PASS_LIBRARY_PATH__`, another path made new each start. It
  checks the folder name, refuses a folder that exists, validates `meta.json`
  with the app's own `parseEffectMeta`, and writes the folder last, because
  the new folder is what reloads the page. Claude's proposal is checked in
  the page first: presets keep only values that fit a control and differ from
  its default.
- **Test with real requests, sparingly.** Each costs the author a few cents.
  Cover a new effect, a change, a compile error fixed by the loop and Stop.
  Saving can be tested without the API by setting `fetch` on the page's
  `client`; test it on a throwaway layer, since a save adds a real effect.

## The scratch

`src/ui/scratch.ts` is a shader written away from the stack. It is a layer
with the id `scratch`, drawn as a stack of one (`stack/single-layer.ts`) by
a second `Renderer` on a canvas of its own over the preview's.

- **Two renderers, told the same things.** Whatever the preview's renderer
  is told about the frame (an input, its fit, which end of depth is near,
  quality, pass timing, size) the scratch's is told too, in `main.ts`. Only
  the one on show draws a frame.
- **The right panel follows the preview.** While the scratch shows, the
  Controls, Code and Info tabs work on it, and the actions on the selected
  layer (Bypass, Duplicate, Delete) do nothing. Selecting, adding or wiring
  a layer, Export and a request to Claude bring the stack back first.
- **It leaves through the editor.** Save to layer writes the code with
  `replaceSource`, one edit undo takes back, never with `setSource` behind
  the editor's back. Nothing that does not compile leaves the scratch.

## Dependencies

PASS has few dependencies on purpose: the renderer is hand-written to show
real WebGL skill. Approved runtime dependencies are CodeMirror 6 (editor),
Lucide (icons), the Inter and JetBrains Mono font packages, and the
Anthropic SDK, which only the Claude tab loads, only under the dev server. Three.js is
referenced only by generated export code, never imported by the app. Propose
anything else, with the reason and the alternative, before installing it.

## Exports are tested, not assumed

"Runs with zero edits" is the most important promise PASS makes. When export
code changes, generate each affected export from a real stack, open it outside
the app, and confirm it renders the same picture with a clean console.

How the exporters are built, and what that asks of a change:

- `planFrame` in `renderer/frame-plan.ts` decides what a frame draws, for the
  preview and for every export. Change how a frame is planned there and
  nowhere else.
- The code an export contains lives in real files, `src/export/runtime-*.js`:
  the WebGL player, the page, the element and the three.js class. They are
  imported as text and filled in at the `__PASS_NAME__` placeholders. Edit
  them as code, never as strings inside TypeScript.
- The player and the three.js class each draw a frame the way
  `Renderer.render` does. A change to how the renderer draws (a new built-in
  uniform, a new kind of pass) is made in all three. The length of a frame,
  `uDelta`, is one such thing: each of the three works it out from the times
  it is given, by the rule in `frameDelta` (`renderer/frame-inputs.ts`), so a
  feedback effect comes out the same in all of them.
- Three.js is never installed in PASS. To test that export, install `three` in
  a temporary folder outside the repository.

How to test: load the modules through Vite, build a few stacks (a blended
chain, particles with feedback, a transition, a branching graph), and draw
each at the same fixed times with `Renderer`, with the exported player and
with the three.js module, comparing `readPixels` of each. The difference
should be zero. Run such tests at `http://[::1]:5180`, which is a different
origin from `http://localhost:5180`, so the author's saved stack is left
alone.

## Docs and screenshots

`docs/effects.md` and the pictures in `docs/screenshots/` describe the effects
as they are, so they move with the code:

- The text under each picture in `docs/effects.md` is the `@what` and
  `@interview` of the shader's header. When a header changes, change the page
  to match; when an effect is added, add its picture and its entry, and update
  the counts in the README.
- Effect pictures are 960 by 540 WebP files named after the effect's folder,
  drawn by PASS's own `Renderer` on the sample pictures, not cropped from the
  interface. Load the modules through the dev server in a headless browser,
  build a one-effect stack, draw 60 frames at fixed times and save the canvas
  in the same task as the last draw. Fixed times make a picture repeatable.
- Interface pictures are the app at 1440 by 900 at twice the pixel density.
- Say under a picture how it was made whenever it is not the effect alone at
  its defaults on the Chart sample.
- The scripts that take the pictures are not part of the repository. A
  `scripts/` folder would be a new folder, so propose it first if they are to
  be kept.
- Screenshots and tests run in a separate browser profile or origin, never in
  the one that holds the author's saved stack.

## Checklist before reporting a stage

- `npm run check` and `npm run build` pass.
- The feature was used in the browser, including its error path.
- No `console.*`, dead code, stray files or leftover `.gitkeep` beside real
  files.
- `PASS` is capitalised everywhere it is a name.
- CHANGELOG and README reflect the stage.
- The work is committed and the report has all three parts.

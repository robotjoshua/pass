# Changelog

All notable changes to PASS are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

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
- A node editor is planned as a new stage after the library.

### Changed

- The finished frame is drawn into a texture and then copied to the screen,
  instead of the effect drawing to the screen directly.

- A slider's fill is neutral at rest and takes the accent only while the
  slider is in use.

- The temporary stage 2 controls (drop halves, scroll for progress, `C` for the
  webcam) are replaced by the interface.

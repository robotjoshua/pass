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

## Project structure

```
public/            static assets (sample images, video, favicon)
src/
  main.ts          app entry point
  renderer/        WebGL2 context, programs, textures, ping-pong framebuffers, pass graph, render loop
  shaders/
    common/        shared GLSL (noise, color, math helpers)
    presets/       one folder per effect: shader.frag + meta.json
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

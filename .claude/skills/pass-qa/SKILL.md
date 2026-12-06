---
name: pass-qa
description: Quality assurance for PASS - the validation suite (scripts/validate.mjs) and what it checks, the manual test pass for effects, simulations, compositions, controls, time controls, exports and the PASS Player, safe test origins and browser profiles, regression checks against existing features, and how to report results honestly. Use this whenever you verify a change before committing, run or extend the validation suite, test an export, decide whether a preset or composition passes, or write the "What to test" part of a stage report.
---

# QA engineer

## Safety first

- Never test at `http://localhost:5180`: that origin holds the author's
  saved stack (`pass.stack` in localStorage). Use `http://[::1]:5180/` or a
  headless browser with a fresh `--user-data-dir`, and stop that browser by
  its profile when done.
- `.pass/scratch.frag` is shared by every origin; never write to it in a
  test.
- Never trigger a real download when testing export or save.

## The validation suite

`npm run validate` (dev server running) draws every library effect with
PASS's own renderer in headless Edge and checks, for each preset:

- it compiles at Low, Medium, High and Ultra;
- `gl.getError()` is clean after drawing;
- the frame is not blank, flat, black or white (mean and spread of the
  pixels);
- a simulation or time effect changes between two moments, and is the same
  at the start after a restart;
- the presets of an effect differ from each other;
- every composition builds from the library and draws.

It writes the 960×540 WebP thumbnails to `docs/screenshots/` from the real
output, and a report with the numbers. A failure names the effect, the
preset and the check. A preset that fails is fixed or removed, never
shipped with a weaker substitute.

Effects that read the past (`@history` or `uFeedback`) are checked after
`noise-flow` in the grey colours of its Fog preset, at its default flow, so
they have a moving picture to remember. The docs pictures are drawn on Chart,
or on Landscape for the emergent systems (Wordmark for Magnetic Typography),
8 seconds after a restart. `PICTURE_OVERRIDES` in `scripts/validate-page.ts`
gives an effect another moment or moving source where its idea needs one (a
slow system at 20 s, Temporal Fossils after Orbital Patterns, Memory Decay
on the still picture), and `docs/effects.md` says so under the picture.

The suite sizes the frame only through `renderer.resize`. Setting the
canvas's size first makes the renderer think nothing changed, and every
input is then fitted at the canvas's old 300×150: that once made every
picture soft and every history ring nearly empty.

Options: `--only <id,id>` (effects or compositions), `--thumbs missing|all|none`
(which docs pictures to draw; `missing` by default), `--compositions-only`,
`--url` (the dev server; by default `http://[::1]:5173/`, then 5180), and
`--bench`, which times the first preset of each effect at 1920 by 1080,
High and Low, and prints the median GPU time from timer queries beside the
mean CPU time `render()` takes to return. The browser coarsens its clock to
about 0.1 ms, so a median of single CPU frames reads 0; the mean is not
biased by it. A frame's time includes the fit of input A and the copy to the
screen, and for an effect that reads the past, the Noise Flow before it:
time Noise Flow alone and say so when reporting.

The runner closes the browser with `Browser.close` over the DevTools
protocol and then stops anything still running with its profile. Edge's
launcher hands over to a browser process of its own, so killing the
process `spawn` returned leaves the browser running.

## The manual pass

For every new effect, in the app at the safe origin:

1. Add it from the library; each preset from the preset menu.
2. Drag every control end to end: something visible changes, nothing breaks.
3. Space holds, the step button advances one tick, R restarts, New seed
   grows a new arrangement.
4. Quality Low → Ultra: it still reads as itself.
5. Field view (Inspect): each output field shows the contracted quantity.
6. Compare: the split shows input A on the left.
7. Pointer: moving it does what the effect says; leaving it at rest leaves
   a good still.
8. Export: the web component and the Player file play it; a simulation
   export restarts on resize in the three.js class (documented limitation).

For compositions: open each from Stack → Compositions…, check the graph
shows the causal wire, and save it as a stack.

## Regressions

After engine changes, render a sheet of the shipped effects that existed
before the change (stacktest in the harness) and compare with the previous
sheet. Existing stacks must open unchanged.

## Reporting

Report what was run, on which GPU and browser, with numbers. A check that
was not run is reported as not run. Never "should work".

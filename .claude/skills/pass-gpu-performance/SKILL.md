---
name: pass-gpu-performance
description: GPU optimisation for PASS - measuring honestly with timer queries (GPU time separate from CPU time, medians, gl.finish isolation), the cost model of passes, simulations, history rings and particles, quality levels Low/Medium/High/Ultra and render scale, memory budgeting of render targets, texture reads and bandwidth, loop bounds, and what to change when an effect is too slow. Use this whenever you measure or report frame time, choose a simulation's scale or step count, add a quality branch, or an effect, stack or export runs below 60 fps.
---

# GPU optimisation engineer

## Measure, don't guess

- A draw call only queues work; a JavaScript clock around it measures the
  CPU. GPU time comes from `EXT_disjoint_timer_query_webgl2`
  (`renderer/gpu-timer.ts`). Report GPU and CPU time separately.
- One query at a time. Per-pass timing brackets each pass with
  `gl.finish()`, which only runs while pass timing is on.
- Report the median of at least 30 frames after a warm-up of 30, at a
  stated resolution, quality and GPU. Never a single frame.
- Never report a number you did not measure. If the timer extension is
  missing (Safari, some mobile), say "not measured" and give CPU time only.
- Measure on an idle GPU: close other tabs that render, and do not run
  benchmarks while other renders run.

## The cost model

| Work                           | Cost                                             |
| ------------------------------ | ------------------------------------------------ |
| A plain pass                   | one full frame of fragments                      |
| A pyramid of N levels          | about ⅔ of a frame, in 2N−1 draws                |
| An iterate of N                | N frames (N quarter frames at Low)               |
| A simulation, N steps, scale s | N × s² × ticks per frame, plus the picture draw  |
| Two states                     | the same draws, twice the bandwidth              |
| History of K frames            | one blit per frame + K × share² × 4 bytes memory |
| Particles, P points            | P vertices; fill = P × point area                |

Ticks per frame are 1 at 60 fps, up to 4 when frames are slow: a heavy
simulation gets heavier as the frame rate falls. Budget for 2 ticks.

## Quality levels

| Level  | `PASS_QUALITY` | `PASS_LEVEL` | State share | History share |
| ------ | -------------- | ------------ | ----------- | ------------- |
| Low    | 0              | 0            | ½ again     | ¼             |
| Medium | 1              | 1            | ½ again     | ¼             |
| High   | 1              | 2            | as tagged   | ½             |
| Ultra  | 1              | 3            | as tagged   | ½             |

Scale loop counts with `PASS_LEVEL` (`const int RAYS = 24 + 16 * PASS_LEVEL;`)
and keep a constant upper bound.

## Memory budget

Each RGBA16F target is 8 bytes a pixel: a 1920×1080 target is 16.6 MB. A
simulation keeps two (ping-pong), four with a second state. A history of 32
frames at ½ share in RGBA8 is 66 MB. The perf readout shows bytes per pass
(`FrameCost.bytes`); keep a stack under 256 MB at High on 1080p.

## When it is too slow

1. Lower the simulation scale (0.5 quarters the work) before the steps.
2. Fewer sub-steps with a more stable integrator.
3. Fewer texture reads: `texelFetch` a 3×3 once into locals; share samples
   between outputs.
4. Shorter ray marches: better bounds, early exit, step count as a control.
5. Particles: smaller points, fewer of them; additive blending is
   fill-bound.
6. Never branch per pixel on something that varies wildly between
   neighbours in a hot loop.

## Report

For each effect: GPU ms (median) at 1920×1080 High and Low, the GPU name,
the number of draws, and the memory. Say which numbers were measured and
which were not.

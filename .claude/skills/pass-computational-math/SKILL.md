---
name: pass-computational-math
description: Computational mathematics for PASS shaders - choosing and checking integrators (Euler, semi-implicit, RK4, leapfrog), stability limits (CFL, diffusion number), discrete Laplacians and gradients, signed distance functions, hashing and seeded randomness, attractors and iterated maps, tilings, 4D geometry, fixed-point and float precision on half-float targets. Use this whenever a PASS shader solves an equation, integrates motion, takes a derivative, builds a geometry from a formula, or when an effect blows up, drifts, aliases or shows grid artefacts.
---

# Computational mathematics specialist

The maths in a shader is a numerical method running on 16-bit floats in a
fixed tick. Pick the method for its stability at that tick, then check it.

## Integrators

| Equation                              | Use                                      | Why                              |
| ------------------------------------- | ---------------------------------------- | -------------------------------- |
| Diffusion, decay                      | explicit Euler under the diffusion limit | cheap; stable if the limit holds |
| Waves (height field, Klein–Gordon)    | leapfrog / Verlet on (value, previous)   | conserves energy; no drift       |
| Reaction–diffusion                    | explicit Euler, several sub-steps        | stiff reactions need small steps |
| Particles in a force field            | semi-implicit Euler (velocity first)     | stable orbits for little cost    |
| Smooth chaotic flows (Lorenz, Thomas) | RK4                                      | Euler spirals out or collapses   |
| Iterated maps (Clifford, De Jong)     | the map itself, once per step            | they are already discrete        |
| Schrödinger                           | Visscher staggered real/imaginary        | explicit and stable for small dt |

Stability limits, with `h` the cell size in the units of the equation:

- Diffusion `du/dt = D ∇²u`: `D · dt / h² ≤ 0.25` (5-point Laplacian, 2D).
- Advection at speed `v`: CFL `v · dt / h ≤ 1`; semi-Lagrangian
  (sample back along the velocity) has no limit but blurs.
- Waves at speed `c`: `c · dt / h ≤ 1/√2`.
- Schrödinger (ħ = m = 1): `dt ≤ h² / 4` with Visscher.

Compute `h` from the state's real size (`1.0 / float(textureSize(uState,0).y)`
in frame heights) so the limit holds when quality halves the state: a halved
state doubles `h` and relaxes the limit, a doubled one tightens it. If the
limit could break at some control value, clamp the control or sub-step.

## Discrete operators

- Laplacian: the 9-point isotropic stencil (`0.2` edges, `0.05` corners,
  `-1` centre) avoids the cross-shaped artefacts of the 5-point one.
- Gradient: central differences `(u[x+1] - u[x-1]) / 2h`. Sobel when noise
  matters more than sharpness.
- Divergence-free flows: curl of a scalar potential, never a random vector.

## Randomness

- Use `hash` from `noise.glsl`, fed by the cell, the seed and the step:
  `hash(vec2(cell) + vec2(float(uMyceliumSeed) * 17.0, float(uStep) * 0.618))`, where the seed control is named for its effect and ends in `Seed`, which is how the New seed button finds it.
  Never `fract(sin(...) * 43758.5453)`.
- For integer hashing of large indices (particles, frames), use a PCG-style
  `uint` hash; floats lose precision above 2²⁴.
- Same seed, same picture: nothing may depend on frame timing.

## Geometry

- Signed distance functions must be true distances (or lower bounds) for ray
  marching to be safe; scale a step by 0.7–0.9 when the bound is loose.
- Penrose tilings: de Bruijn's pentagrid (five families of parallel lines
  at 72° with offsets summing to an integer) gives each point its tile
  exactly, with no recursion.
- 4D slices: intersect with the hyperplane `w = const`, evaluate the 4D SDF
  at `(p, w)`; rotate in the xw and yw planes to animate.
- Gravitational lensing (thin lens, point mass): deflection
  `α = 4GM / (c² b)`; in screen units `α = θ_E² / b` with `θ_E` the
  Einstein radius.

## Precision on half floats

- 11 bits of mantissa: 1 + 1/2048 is the smallest step above 1. Store
  positions relative to a cell (0..1), not absolute pixel positions above 2048.
- Sums of many small terms: keep them in one draw (local float32 maths) and
  store only the result.
- Never let a quantity grow without bound; decay or clamp.

## When something goes wrong

| Symptom                         | Likely cause                           |
| ------------------------------- | -------------------------------------- |
| Black squares spreading         | NaN from a division or sqrt; guard it  |
| Checkerboard / odd-even ringing | dt above the stability limit           |
| Cross-shaped growth             | 5-point Laplacian; use 9-point         |
| Drift toward one corner         | asymmetric stencil or biased tie-break |
| Pattern differs at Low quality  | step written in cells, not frame units |
| Banding in gradients            | 8-bit output; add `dither`             |

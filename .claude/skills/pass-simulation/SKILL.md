---
name: pass-simulation
description: Simulation engineering for PASS - building emergent systems on @simulate states and particle simulations: agent models on a lattice (Physarum), reaction-diffusion and continuous cellular automata, falling-sand Margolus automata, Ising and Kuramoto lattices, grid fluids, wave equations, predator-prey dynamics; initial conditions, seeding, boundaries, conservation, restart and hold behaviour, fields between systems, long-run stability. Use this whenever you write or tune a PASS effect whose picture evolves over time, wire one system's field into another, or debug a simulation that dies out, saturates, explodes or behaves differently at another quality.
---

# Simulation engineer

Read "Simulations", "Particle simulations" and "Kept frames" in `pass-glsl`
first, and `pass-computational-math` for integrators and limits.

## The life of a system

A good PASS system has three phases a viewer can see:

1. **A start worth seeing.** Step 0 draws a complete picture: seeds placed
   with intent (from the input's bright or dark places, a ring, a scatter
   chosen by the seed), never a blank frame waiting for growth.
2. **Growth.** In the first 5–20 seconds structure forms: the defining
   behaviour must appear by then at default settings.
3. **A living steady state.** After a minute it neither dies out nor fills
   the frame. Build in the balance: decay against deposit, feed against
   kill, growth against erosion, mutation against selection. Check at
   @60 s and @300 s.

## Recipes

- **Agents on a lattice (Physarum, ants).** One agent per cell at most.
  State: occupancy, heading, sub-cell offset, trail. Each step: sense the
  trail at three points ahead, turn, then move by gather: a cell looks at
  its 8 neighbours for agents heading into it and takes the one with the
  highest hash priority; the source cell clears only if its agent was taken
  (it must run the same test). Alternate the evaluation order between even
  and odd steps to avoid drift. Trail: deposit, diffuse (3×3 mean), decay.
- **Reaction–diffusion.** Gray–Scott with per-pixel feed/kill from the
  input gives the picture's tones different patterns. 8 sub-steps at
  scale 0.5 is a good start.
- **Continuous CA (Lenia, SmoothLife).** Ring kernel convolution in one
  step (radius ≤ 6 cells at High; loop bounds constant), growth function a
  Gaussian bump, dt 0.1–0.2.
- **Falling sand.** Margolus neighbourhood: 2×2 blocks whose offset
  alternates each step; each block rearranges by a table (grain above empty
  falls, a pile topples sideways by a hash coin). Conserves grains exactly.
- **Ising.** Checkerboard Metropolis: on even steps update one colour of the
  board, on odd steps the other, so no two neighbours change together.
  Critical temperature `Tc = 2 / ln(1 + √2) ≈ 2.269`.
- **Kuramoto lattice.** Phase per cell, `dθ/dt = ω + K Σ sin(θⱼ − θ)`;
  store θ as turns, wrap with `fract`.
- **Grid fluid.** Two states: velocity and pressure (+ dye). Semi-Lagrangian
  advection, a few Jacobi pressure iterations as sub-steps, vorticity
  confinement sparingly.
- **Waves.** Store (height, previous height); leapfrog; damp a little; an
  absorbing border of a few cells stops reflections where they would look
  wrong.
- **Predator–prey.** Spatial Lotka–Volterra with diffusion makes travelling
  waves; keep every population ≥ 0 and add a tiny floor so species return.

## Interaction

- The pointer rests at (0.5, 0.5): it must not distort a still or an export.
  Make pointer forces act only when it moves (compare with a position held
  in state) or design the centre to be a natural place.
- `uSound` is 0 in silence: fall back to an internal oscillator.
- A field input (Velocity, Density...) makes systems interact in a stack:
  advect by an incoming Velocity, feed on an incoming Nutrients.

## Restart, hold, step

- R restarts: step 0 again. Space holds: no steps, the picture still draws.
  The step button advances one tick. Test all three.
- The seed is read only at step 0.

## Long-run checks

Render each preset at @0, @2, @10, @60 and @300 and at `!low`; the
validation suite does the same. Look for: dying out, saturation, NaN
squares, drift to one side, edges that behave differently from the middle,
and a different pattern at Low quality (a sign the step is written in cells
rather than frame units).

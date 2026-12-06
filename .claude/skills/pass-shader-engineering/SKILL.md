---
name: pass-shader-engineering
description: Principal shader engineer's procedure for PASS - how to design, structure, write and land a new GLSL effect or emergent system end to end (choosing frag, particle, pyramid, iterate, simulate or history; state layout; channel packing; fields; branching on uStep/uOutput; precision; portability to ANGLE, Metal and mobile; review checklist). Use this whenever you design a new effect, restructure an existing shader, choose how a system stores its state, or review shader code for correctness and portability, together with pass-glsl for the file conventions.
---

# Principal shader engineer

`pass-glsl` says how a PASS shader file is written. This skill says how to
engineer one: the decisions before the first line, and the review before it
lands. Load `pass-glsl` too.

## 1. Choose the kind of pass first

Pick the cheapest kind that can express the idea, in this order:

| Need                                                        | Kind                                       |
| ----------------------------------------------------------- | ------------------------------------------ |
| Each pixel is a function of inputs, time and controls       | plain `shader.frag`                        |
| A wide blur or a multi-scale filter                         | `@pyramid N`                               |
| A loop over the whole picture inside one frame (JFA, solve) | `@iterate N`                               |
| The picture evolves and must restart, be held and stepped   | `@simulate N [scale]`                      |
| More than four numbers per cell                             | `@simulate` + `uState2`                    |
| Moving points whose motion is a pure function of time       | `shader.vert` + `@particles`               |
| Points that integrate a velocity                            | `shader.vert` + `@particles` + `@simulate` |
| Effects that read the picture's past                        | `@history N` + `history.glsl`              |

Never use `uFeedback` for a new system: it cannot restart cleanly, depends on
frame rate and allows a single output.

## 2. Design the state on paper

Before writing, write the state table into the header comment of `main`:

```
// State (RGBA16F, state size):  r trail 0..4   g agent 0|1   b heading 0..1 turns   a sub-cell 0..1
// State2:                        r age seconds  g nutrients    b unused        a unused
```

- Every channel has a unit and a range. Clamp to that range in every step.
- Half floats keep about 3 significant digits and top out at 65504. Store
  angles as turns (0..1), positions relative to the cell, ages as minutes if
  they can exceed 2000 s, and never accumulate a sum that grows with time.
- Booleans are 0/1 tested with `> 0.5`, never `== 1.0`.
- If the 8-bit fallback would break the system (signed velocity, values
  above 1), say so in `@how` and keep it legible there at least.

## 3. Structure of `main`

```glsl
void main() {
  if (uStep == 0) { fragColor = initialState(); return; }   // seed from uInput, position and seed only
  if (uStep > 0)  { fragColor = nextState();    return; }   // read uState with texelFetch, write one cell
  fragColor = picture();                                     // pure: reads state, writes the output uOutput asks for
}
```

- A step writes exactly one cell from a gather of its neighbours. Scatter is
  impossible in a fragment shader: an agent that moves is pulled by the
  destination cell, with a deterministic tie-break (hash priority) so two
  agents never merge.
- Read neighbours with `texelFetch(uState, clamp(cell + offset, ivec2(0), size - 1), 0)`
  where `size = textureSize(uState, 0)`. Decide the boundary (clamp, wrap,
  absorb) explicitly and say which in a comment.
- Write in frame units: speeds in frame heights per second times `uDelta`,
  radii as a share of the frame height times the state height. Then the
  system looks the same at every quality and state scale.
- `uOutput` branches only in the picture draw.

## 4. Fields

Declare outputs named exactly after a field label (`@outputs Image, Density`)
and write them in the units `src/stack/fields.ts` gives. Read fields with
`uniform sampler2D uXxx; // @ui label="Velocity" field="velocity"`. An unwired
field reads 0, so 0 must mean "nothing" in your use of it.

## 5. Portability

- ANGLE on D3D11 (Windows), Metal (macOS/iOS) and mobile GPUs all run PASS.
  No dynamic indexing of local arrays by non-constant expressions inside hot
  loops, no `for` loops with non-constant bounds that cannot be unrolled
  without a constant upper bound: write `for (int i = 0; i < MAX; i++) { if (i >= count) break; }`.
- Avoid `precision mediump`; the prelude sets `highp`.
- `textureSize`, `texelFetch` and integer maths are fine in WebGL2; bit
  operations on `uint` are fine for hashes.
- No derivatives (`dFdx`) inside non-uniform control flow.

## 6. Review checklist (run before handing a shader on)

- [ ] Header tags complete and true; `@how` names the model and its
      simplifications.
- [ ] Every line commented in plain English.
- [ ] Every uniform annotated, named after the effect, full words.
- [ ] Seed read only in step 0 (simulations) or as a hash offset.
- [ ] Every division, `sqrt`, `pow`, `log`, `normalize` guarded.
- [ ] State clamped every step; stable 60 s at all four qualities.
- [ ] Compiles at Low, Medium, High, Ultra (the harness does all four).
- [ ] Picture draw is pure; outputs obey field contracts.
- [ ] Looks right on Chart, Shapes, Wordmark and Landscape, and still reads
      as its system when held.
- [ ] Cost measured (see `pass-gpu-performance`).

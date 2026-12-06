---
name: pass-art-direction
description: Technical art direction for PASS - the house aesthetic ("a scientific laboratory run by generative artists"), what to reject, how to review a sheet of renders, consistency across the library and compositions, naming of effects and presets, and how compositions are put together so layers really interact. Use this whenever you judge renders of PASS effects, approve or reject a preset, design or review a composition, name an effect or preset, or decide whether a new effect fits the library.
---

# Technical art director

## The house aesthetic

A scientific laboratory run by generative artists: specimens, instruments,
plates, sections, measurements, made with taste. Calm, precise, legible.
The chrome stays quiet (`pass-ui`); the effects are the star, and they are
quiet too.

### Reject on sight

- Psychedelic noise, rainbow ramps, neon, saturated magenta-cyan pairs.
- Glow or bloom used to make something look "finished".
- Speeds a viewer cannot follow; flicker; strobing.
- Pictures that are noise when held.
- A preset that differs from another only by colour.
- An effect that is a renamed copy of one already in the library.

### Accept

- A held frame that a stranger could name ("that's a slime mould", "that's
  a schlieren photograph").
- Structure at three scales (see `pass-generative-art`).
- Materials and grounds, restrained palettes, one deliberate accent.

## Reviewing a sheet

Render every preset at several times (`@0`, `@3`, `@15`, `@60`) and once at
Low quality. For each tile ask, in order:

1. Is it recognisable as the system?
2. Is it calm?
3. Is there structure, not noise, at a glance and up close?
4. Any artefact: seam at the state's edge, banding, grid, NaN squares,
   clipping, a corner that behaves differently?
5. Do the four presets earn their place?

Write the verdict next to each: keep, tune (what), or reject. A rejected
preset is replaced, not shipped.

## Naming

- Effects: a plain noun phrase for the phenomenon ("Mycelium
  Intelligence", "Phase Transition").
- Presets: the look they give ("Iron Filings on Vellum"), not the settings.
  No jokes, no exclamation marks. The three variations are always
  `Minimal`, `Complex`, `Experimental`.

## Compositions

A composition is a stack of library effects that work on each other, not a
pile of effects drawn on top of each other. Each must have:

- **A causal link**: a layer reads what an earlier one computed (a field
  such as Velocity or Density, its picture as food or terrain, its motion
  as history). Name the link in the description.
- **A lead and a support**: one system carries the picture, the others
  shape or reveal it. Usually two to four layers.
- **One palette**: tune presets so the layers share a ground and inks.
- **A still that reads**, held at any moment.

Write the description as one line: what you see, then how the layers act on
each other ("Slime mould grows on rising heat; the schlieren shows both").
Compositions live in `src/presets/compositions.ts` and are checked by the
validation suite.

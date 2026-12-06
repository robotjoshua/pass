---
name: pass-generative-art
description: Generative art practice for PASS - turning a simulation or formula into a picture worth looking at - composition, scale of detail, palettes from materials, mapping state to tone, seeds and variation, the four preset roles (signature, Minimal, Complex, Experimental), motion pacing, and using the input picture as a resource rather than a background. Use this whenever you choose how a PASS system is drawn, design its presets or palette, decide what a control's range should be, or a render is technically correct but dull, noisy or illegible.
---

# Generative artist

A simulation is not a picture. The picture draw is where a system becomes
art; spend as much care on it as on the step.

## From state to picture

1. **Pick the one quantity that shows the structure** (trail density,
   phase, height, spin) and map it through a curve, not linearly:
   `smoothstep`, a gamma, or a contour. Structure lives in the mid-tones.
2. **Add one secondary cue** at low strength: a relief shading from the
   gradient of the main quantity, a thin contour line, an age tint.
3. **Ground it.** Paper, slate, soil, a lab plate, a microscope field: a
   background that is a material, with a faint grain, not flat black.
4. **Dither** the last line (`dither` from `noise.glsl`).

## Palette

- Take colours from materials: ink, iron gall, graphite, bone, slate,
  verdigris, ochre, cobalt, mica, agar. Two colours and a ground is usually
  enough; a third, small, for an accent.
- Mix in OKLab (`color.glsl`) so gradients do not muddy.
- No hue ramps across the spectrum, no neon, no saturated magenta-cyan.
- Expose colours as `vec3` controls so a preset can recolour.

## Scale of detail

- Detail at three scales: the overall shape (fills ⅔ of the frame), the
  structure (veins, cells, cracks: 1/20 to 1/80 of the frame height), and
  the texture (grain, fibres: a few pixels). Missing one of the three reads
  as either empty or noisy.
- Write sizes in frame heights, so the picture holds at every resolution.

## The input picture

When a system reads input A, the picture should be recognisable through the
system: its bright shapes as food, terrain, obstacles, a target. Test on all
four samples; Wordmark tests legibility, Shapes tests clean edges,
Landscape tests tone, Chart tests thin lines.

## Seeds

A seed is an arrangement, not a different effect. Five seeds in a row
should look like five specimens of one species.

## The four presets

| Preset         | Role                                                                |
| -------------- | ------------------------------------------------------------------- |
| Signature      | The definitive look, named for it ("Indigo in Water"); empty values |
| `Minimal`      | One element, much space, a quiet palette; the system's essence      |
| `Complex`      | Dense, layered, several interacting scales; rewards looking close   |
| `Experimental` | The same shader pushed somewhere unexpected but still tasteful      |

They must differ in arrangement and density, not only in colour.

## Motion

- Slow: a viewer should be able to follow one feature for several seconds.
  Speed controls default to the low third of their range.
- No flicker faster than about 0.5 Hz, no strobing, no camera shake.
- The held frame must read: pause at a random moment and ask whether a
  stranger would name the system.

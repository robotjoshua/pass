# The effects of PASS

PASS ships with 83 effects. Each one is a single shader, commented line by
line, in its own folder under [src/shaders/presets/](../src/shaders/presets/).
The description and the interview line under each picture are read from the
header comment at the top of that shader, which is also what the app's Info
tab shows.

Every picture here was drawn by PASS's own renderer at 960 by 540 pixels, on
the sample pictures that come with it. Unless a note says otherwise, it is the
effect alone, with its default settings, on the Chart sample.

Eighteen of them are visuals: effects in the Biological, Mathematical,
Optical, Fluid Systems and Image & Environment categories that draw a whole
picture of their own, from nothing but the shader. Each visual has four
presets: one named for its look, which is its default settings, then Minimal,
Complex and Experimental, which are the same shader with other values. That
makes 72 configurations from 18 shaders. Where a visual has something random
in it, a Seed control picks which one, so the same seed always draws the same
picture. A visual that marches rays has a Ray steps control, its largest cost,
and one that follows the pointer has a Pointer control that sets how far.
Under each visual here are its presets and its controls by group.

What each visual costs, measured with PASS's own renderer: the milliseconds
one layer takes to draw a whole frame of 1920 by 1080 pixels on an NVIDIA
GeForce RTX 3060, as the median of 40 frames that were each made to finish
before the clock was read. A frame at 60 a second has 16.7.

| Visual                 | Default | Complex | Low quality |
| ---------------------- | ------- | ------- | ----------- |
| Botanical Fractals     | 2.1     | 3.9     | 1.9         |
| Brutalist Architecture | 3.4     | 3.3     | 1.2         |
| Crystal Formations     | 2.0     | 2.0     | 1.1         |
| Cymatics               | 0.6     | 0.6     | 0.6         |
| Deep-Sea Organisms     | 0.7     | 1.0     | 0.6         |
| Ferrofluid             | 4.7     | 4.7     | 3.6         |
| Fingerprints           | 1.3     | 1.7     | 1.0         |
| Gyroid Structures      | 1.8     | 1.6     | 1.5         |
| Hidden Line            | 1.1     | 1.1     | 0.2         |
| Human Portrait         | 3.6     | 3.6     | 2.2         |
| Ink Diffusion          | 1.3     | 1.5     | 1.1         |
| Liquid Interference    | 1.1     | 1.1     | 0.9         |
| Microscopic Organisms  | 2.0     | 1.3     | 1.1         |
| Neon Cityscape         | 2.7     | 2.5     | 1.0         |
| Optical Geometry       | 1.9     | 2.0     | 1.4         |
| Orbital Patterns       | 0.6     | 0.8     | 0.5         |
| Radiolaria             | 2.2     | 3.6     | 1.5         |
| River Systems          | 3.0     | 3.0     | 1.8         |

Hidden Line came later and was timed with `npm run validate -- --bench`,
which reads the GPU's timer for the whole frame on the same card, so its row
includes fitting the picture and the copy to the screen.

Thirty are emergent systems, in the Living Systems, Optical Phenomena, Time &
Memory, Mathematical Anomalies and Physical Transformations categories. Most
keep a state from frame to frame (`@simulate`), some read the frames before
this one (`@history`), and several hand a field such as Density or Nutrients
to the layers after them, which is how the
[compositions](compositions.md) work. They act on the picture beneath, as
food, terrain, heat or light, so their pictures here are drawn on the
Landscape sample, and Magnetic Typography on Wordmark. Four of the six that
remember the past are drawn after Noise Flow in the grey colours of its Fog
preset, so there is movement to remember; Temporal Fossils is drawn after
Orbital Patterns, whose rings it keeps, and Memory Decay on the still
picture, which it slowly forgets. The note under each picture says what it was
drawn after and at what moment, since a simulation's picture depends on
both. Each has four presets in the same pattern as the visuals.

What each system costs, measured by `npm run validate -- --bench`
(see the README): the median GPU time of the whole frame in milliseconds at
1920 by 1080 on the same RTX 3060, through ANGLE on Direct3D 11, with the
signature preset at High and Low quality. The frame includes fitting the
picture and the copy to the screen. CPU is the mean time `render()` takes to
return: the JavaScript and the driver queueing the work, not the GPU doing
it; the browser rounds its clock, so this is a mean of 90 frames. Draws
counts every draw of the frame, a simulation's steps included, and MB is
what the frame keeps on the GPU, worked out from its textures' sizes, before
what the driver adds. The systems marked \* are measured after Noise Flow,
which gives them movement to remember and on its own takes 0.68 ms at High
and 0.42 at Low, in 55 MB.

Every system leaves most of a 60 fps frame free; the dearest, Aperiodic
Reality, takes 2.4 ms. Low quality saves most on the simulations, whose state
it halves each way. Aperiodic Reality, Impossible Space and Attractor Engine
cost about the same at both: the first two work out a formula at every pixel
of the frame, which Low does not shrink, and most of Attractor Engine's cost
is drawing its particles, whose number Low keeps.

| System                    | High | Low  | CPU  | Draws | High MB | Low MB |
| ------------------------- | ---- | ---- | ---- | ----- | ------- | ------ |
| Acoustic Matter           | 0.39 | 0.22 | 0.03 | 6     | 63      | 57     |
| Aperiodic Reality         | 2.43 | 2.44 | 0.02 | 2     | 55      | 55     |
| Attractor Engine          | 1.40 | 1.40 | 0.03 | 4     | 71      | 71     |
| Cellular Metamorphosis    | 0.42 | 0.31 | 0.03 | 14    | 63      | 57     |
| Chromatic Evolution       | 0.16 | 0.12 | 0.04 | 4     | 56      | 56     |
| Chronological Fracture \* | 1.28 | 0.96 | 0.04 | 4     | 142     | 89     |
| Digital Archaeology \*    | 1.47 | 0.94 | 0.03 | 4     | 150     | 91     |
| Digital Sediment \*       | 1.14 | 0.73 | 0.05 | 4     | 142     | 89     |
| Dimensional Slicing       | 0.68 | 0.60 | 0.02 | 2     | 55      | 55     |
| Entropy Garden            | 0.53 | 0.26 | 0.03 | 10    | 63      | 57     |
| Granular World            | 0.30 | 0.18 | 0.03 | 10    | 59      | 56     |
| Gravitational Canvas      | 0.54 | 0.26 | 0.02 | 2     | 55      | 55     |
| Impossible Space          | 1.36 | 1.24 | 0.02 | 2     | 55      | 55     |
| Invisible Atmosphere      | 0.60 | 0.28 | 0.03 | 10    | 64      | 58     |
| Magnetic Typography       | 1.13 | 0.98 | 0.03 | 3     | 67      | 67     |
| Memory Decay \*           | 0.87 | 0.56 | 0.03 | 4     | 95      | 77     |
| Mycelium Intelligence     | 0.30 | 0.18 | 0.02 | 6     | 63      | 57     |
| Negative Life             | 0.31 | 0.27 | 0.02 | 3     | 57      | 56     |
| Optical Parasite          | 0.42 | 0.35 | 0.02 | 6     | 63      | 57     |
| Phase Transition          | 0.25 | 0.22 | 0.02 | 6     | 63      | 57     |
| Photonic Fluid            | 0.33 | 0.24 | 0.02 | 10    | 63      | 57     |
| Pixel Ecology             | 0.36 | 0.26 | 0.02 | 10    | 63      | 57     |
| Quantum Interference      | 0.41 | 0.26 | 0.03 | 18    | 60      | 56     |
| Recursive Observer \*     | 0.94 | 0.60 | 0.02 | 3     | 134     | 87     |
| Spectral Anatomy          | 1.08 | 0.59 | 0.02 | 2     | 55      | 55     |
| Structural Fatigue        | 0.34 | 0.20 | 0.02 | 10    | 63      | 57     |
| Synthetic Weather         | 0.35 | 0.24 | 0.02 | 4     | 59      | 56     |
| Temporal Fossils \*       | 1.46 | 1.02 | 0.02 | 4     | 95      | 77     |
| Vacuum Collapse           | 0.33 | 0.26 | 0.02 | 10    | 63      | 57     |
| Visual Resonance          | 0.42 | 0.26 | 0.03 | 10    | 63      | 57     |

What the emergent systems approximate, so nothing here is mistaken for more
than it is:

- **Kept frames reach half a second.** `@history` keeps at most 32 frames,
  so Temporal Fossils, Digital Sediment and the other effects that remember
  longer keep running averages in their state rather than old frames.
- **Particles are light on black.** Attractor Engine and Magnetic Typography
  add their points over black, so they cannot draw dark marks on a pale
  ground. Lay them over a picture with the Add or Screen blend mode.
- **Attractor Engine** draws its flows with Lorenz's, Rössler's and the other
  equations as written, but Lorenz and Rössler ignore the d parameter, and
  Clifford's map is in the menu but in no preset, because with drift it
  collapses to a few points. Its shader takes about 13 seconds to compile on
  Windows' ANGLE the first time.
- **Gravitational Canvas** is a thin lens with an analytic shadow and photon
  ring, not a ray trace of curved space.
- **Spectral Anatomy** rebuilds each colour's spectrum from three smooth
  curves, which is enough for dispersion to look right but is not a measured
  spectrum.
- **Photonic Fluid**'s caustics do not conserve light exactly, and the field
  it hands on is Pressure, not Velocity.
- **Vacuum Collapse** plants its bubbles where a field crosses a threshold
  rather than forming them by tunnelling.
- **Negative Life** is Conway's Life on a lattice, not a continuous automaton
  such as Lenia.
- **Synthetic Weather** forms clouds from the picture's brightness as
  terrain, so on a picture without high ground it has little to work with.
- **Granular World**'s Experimental towers are stepped, and **Structural
  Fatigue**'s cracks follow the lattice at Low quality, where the state is
  coarser.
- **Chromatic Evolution** converges slowly on a dark picture, over about
  thirty seconds.
- **Memory Decay** is blocky at Low quality on a small frame, and
  **Recursive Observer** covers the middle of the picture with its nested
  screens.
- **Digital Sediment**'s bedding lines can read as ruled lines, and
  **Invisible Atmosphere**'s Complex preset smears at the base of its
  burners.
- **Optical Parasite** at Low quality counts the soft glow round a bright
  light as an edge, and runs along it.
- **Slow changes are kept by rounding at random.** A simulation's state is
  half floats, which drop a change smaller than half their step. Thirteen
  systems round with `halfRound` from `half-float.glsl`, which keeps such a
  change on average at the cost of a grain far below one display level.
  Entropy Garden's ash and Visual Resonance's eased order still round to
  nearest, so a very slow setting of either can stall.
- **Structural Fatigue**'s first cracks open at a moment that changes with
  the smallest differences between runs, so two runs of a preset break at
  different times and in different places.
- **The three.js export restarts a simulation when the canvas changes size**,
  where the studio and the Web page export resample it.

## Post

Finishing touches laid over a picture.

### Bloom

![Bloom](screenshots/bloom.webp)

Makes the brightest parts of the picture glow, spilling soft light into their
surroundings, as a real lens does with strong highlights.

> Bloom is a bright-pass filter and a blur, added back over the image. I do
> the blur as a pyramid: shrink the highlights by half six times, then enlarge
> and combine the levels, which gives a very wide glow for a few cheap, small
> passes.

Source: [bloom/shader.frag](../src/shaders/presets/bloom/shader.frag).
Shown: the Dreamy preset.

### Blur

![Blur](screenshots/blur.webp)

Softens the whole picture, from a slight loss of focus to a wash of colour
with no detail left, like a view through frosted glass.

> A wide blur is cheap if you shrink the picture first. I halve it six times,
> then enlarge it again, and choose the blur's strength by picking which level
> of that pyramid to show.

Source: [blur/shader.frag](../src/shaders/presets/blur/shader.frag).
Shown: default settings, on the Shapes sample.

### Colour Grade

![Colour Grade](screenshots/color-grade.webp)

Adjusts exposure, contrast, saturation and white balance, shapes the shadows
and midtones, and tints the dark and bright areas separately, to give footage
a look.

> A colour grade is a chain of per-pixel maths with one texture read. I do the
> photographic steps in linear light, where a stop of exposure is a plain
> multiply by two, roll the highlights off so they never clip, then shape the
> tones in display space.

Source: [color-grade/shader.frag](../src/shaders/presets/color-grade/shader.frag).
Shown: the Teal and orange preset, on the Shapes sample.

### Film Grain

![Film Grain](screenshots/film-grain.webp)

Adds fine animated grain, darkened corners and a slight colour fringe toward
the edges, so clean digital footage reads as shot on film.

> Film grain is per-pixel noise re-seeded every frame and scaled by how bright
> the pixel is, so it sits in the midtones, layered with a radial vignette and
> a small per-channel offset for chromatic aberration.

Source: [film-grain/shader.frag](../src/shaders/presets/film-grain/shader.frag).
Shown: the Pushed 16mm preset, on the Shapes sample.

### Focus Blur

![Focus Blur](screenshots/focus-blur.webp)

Keeps one distance sharp and blurs what is nearer and farther, the way a
camera lens with a wide aperture does.

> Depth of field is a blur whose radius, the circle of confusion, comes from
> each pixel's distance from the focal plane. I gather samples on a
> golden-angle spiral and weight each one by whether its own circle reaches
> the pixel, which stops sharp edges bleeding into the blur.

Source: [focus-blur/shader.frag](../src/shaders/presets/focus-blur/shader.frag).
Shown: default settings, on the Landscape sample with its depth map.

### Fog

![Fog](screenshots/fog.webp)

Fills the scene with fog that thickens with distance, so far things fade into
it and near things stay clear. It can lie low and drift.

> Depth fog is the Beer-Lambert law: the light that survives is e to the power
> of minus density times distance. I read the distance from a depth map and
> mix toward the fog colour by what was lost.

Source: [fog/shader.frag](../src/shaders/presets/fog/shader.frag).
Shown: the Ground fog preset, on the Landscape sample with its depth map.

### Light Leaks

![Light Leaks](screenshots/light-leaks.webp)

Washes soft, slowly drifting patches of warm light in from one side of the
frame, like light getting into a film camera.

> A light leak is animated fractal noise, masked toward one edge and
> screen-blended over the image in a warm colour.

Source: [light-leaks/shader.frag](../src/shaders/presets/light-leaks/shader.frag).
Shown: default settings, on the Shapes sample.

## Distort

Effects that move where each pixel reads the picture from.

### Aberration Rings

![Aberration Rings](screenshots/aberration-rings.webp)

Rings of rainbow colour fringing ripple outward from the pointer, as if the
picture were seen through a pond of glass with waves on it. Between the rings
the picture stays sharp.

> Chromatic aberration is reading red, green and blue from slightly different
> places; here the amount of that split comes from a travelling cosine wave of
> distance from the pointer, so it forms rings that radiate outward.

Source: [aberration-rings/shader.frag](../src/shaders/presets/aberration-rings/shader.frag).
Written with Claude.

### Mouse Displacement

![Mouse Displacement](screenshots/mouse-displacement.webp)

Bends the picture around the pointer like a lens held over it: the area under
the pointer swells, pinches or twists, with a slight colour fringe where the
bend is strongest.

> Mouse displacement is a UV offset with a falloff: I move where each pixel
> samples toward the pointer, scaled by a smooth function of its distance, so
> the effect stays local.

Source: [mouse-displacement/shader.frag](../src/shaders/presets/mouse-displacement/shader.frag).

### Parallax

![Parallax](screenshots/parallax.webp)

Turns a flat picture into a shallow 3D scene. As the viewpoint moves, near
things slide further than far ones and pass in front of them.

> This is parallax occlusion mapping. I treat the depth map as a height field,
> march the view ray through it in layers until it passes below the surface,
> then binary-search the last step so the hit is exact and edges do not break
> into stripes.

Source: [parallax/shader.frag](../src/shaders/presets/parallax/shader.frag).
Shown: the Deep scene preset, on the Landscape sample with its depth map.

### RGB Split

![RGB Split](screenshots/rgb-split.webp)

Pulls the red and blue channels apart and tears random bands of the picture
sideways, like a video signal breaking up.

> An RGB split samples the texture once per colour channel at slightly
> different positions, and the glitch comes from offsetting whole rows by a
> hash of the row and the time.

Source: [rgb-split/shader.frag](../src/shaders/presets/rgb-split/shader.frag).

### Ripple

![Ripple](screenshots/ripple.webp)

Sends soft rings out across the picture from the pointer or from a fixed
point, bending it like the surface of water.

> A ripple is a UV displacement: I offset where each pixel samples the texture
> by a sine of its distance from a point, animated with time.

Source: [ripple/shader.frag](../src/shaders/presets/ripple/shader.frag).

## Generative

Effects that draw their own picture and ignore the layer beneath.

### Gradient Mesh

![Gradient Mesh](screenshots/gradient-mesh.webp)

Fills the frame with a soft blend of four colours that drift slowly, the kind
of background used behind a hero heading. It makes its own picture and ignores
the layer beneath.

> A gradient mesh is a distance-weighted average of a few moving colour
> points. I average them in OKLab so the blends stay vivid, and dither the
> result so the smooth gradients do not show bands.

Source: [gradient-mesh/shader.frag](../src/shaders/presets/gradient-mesh/shader.frag).

### Mercury Pool Wave

![Mercury Pool Wave](screenshots/mercury-pool-wave.webp)

Makes a pool of liquid chrome seen at a low angle, its surface folded into
slow swirls and rolling waves, with hard white and black reflections and small
warm glints along the edges.

> Liquid metal is a domain-warped noise height field shaded as a perfect
> mirror: each pixel's reflected ray reads a high-contrast environment, so
> gentle changes in slope become hard black and white swirls.

Source: [mercury-pool-wave/shader.frag](../src/shaders/presets/mercury-pool-wave/shader.frag).
Written with Claude.

### Microscope Slide

![Microscope Slide](screenshots/microscope-slide.webp)

Paints a living drop of pond water under a brightfield microscope: pale
amoebae flow and reach toward their neighbours, slipper-shaped ciliates swim
with beating hairs and flinch when crowded, green euglenas squirm and whip a
single flagellum, glassy boat-shaped diatoms glide back and forth, clumps of
bacteria jiggle, and specks of debris drift in a slow current, some of it soft
with shallow focus.

> It is a brightfield microscope image built from signed distance shapes: each
> organism is an outline bent by noise and its own clock, and the lamp light
> passing through it is dimmed by its thickness, darkened at its membrane and
> blurred by its distance from the focal plane.

Source: [microscope-slide/shader.frag](../src/shaders/presets/microscope-slide/shader.frag).
Written with Claude.

### Noise Flow

![Noise Flow](screenshots/noise-flow.webp)

Draws a slow, flowing field of colour, like ink moving through water. It makes
its own picture and ignores the layer beneath.

> The flow comes from domain warping: I feed noise into the coordinates of
> another noise lookup, so the pattern bends along itself, and animate the
> inner noise with time.

Source: [noise-flow/shader.frag](../src/shaders/presets/noise-flow/shader.frag).

### Wet Slate

![Wet Slate](screenshots/wet-slate.webp)

Makes a dark slate surface with fine grain, faint layers and thin pale mineral
veins, with a thin film of water drifting slowly across it that darkens the
stone and catches soft highlights.

> Wet slate is layered fractal noise for the stone plus a drifting height
> field for the water, whose slope, found by comparing nearby heights, is lit
> like a shiny surface so the highlights slide along as the film moves.

Source: [wet-slate/shader.frag](../src/shaders/presets/wet-slate/shader.frag).
Written with Claude.

## Biological

Living things drawn from nothing: cells, jellies, plants and glass skeletons.

### Botanical Fractals

![Botanical Fractals](screenshots/botanical-fractals.webp)

Grows branching plants from a single rule and prints them like a cyanotype,
the blue sun-print of early botany: pale stems and half-transparent leaves on
a deep blue sheet. The plants can fork like a tree or carry side shoots like a
fern, unfold generation by generation, and sway.

> The plant is an L-system walked depth-first for every pixel with an explicit
> stack, pruned by a circle that bounds each branch's descendants, so
> thousands of branches cost only the few dozen near the pixel.

Source: [botanical-fractals/shader.frag](../src/shaders/presets/botanical-fractals/shader.frag).
Shown: the Cyanotype Sprig preset, which is the default settings.

Presets: **Cyanotype Sprig** is one alternate-branched sprig with leaves,
white on blue. **Minimal** is a bare forked tree of six generations.
**Complex** is three specimens on one sheet, each more irregular.
**Experimental** is an opposite-branched plant at 80 degrees and nine
generations with no irregularity, in dark ink on cream paper.

Controls: Form (Habit, Generations, Angle, Taper, Irregularity, Leaf size,
Specimens, Seed); Motion (Growth, Sway, Pointer); Colour (Sheet, Specimen);
View (Scale).

### Deep-Sea Organisms

![Deep-Sea Organisms](screenshots/deep-sea-organisms.webp)

Shows jellyfish and comb jellies drifting in black water far below the reach
of daylight: clear bells whose edges catch a faint light, thin canals inside
them, trailing tentacles that sway, and points of living light that travel
along them, with specks of marine snow sinking past at several depths.

> Each bell is an analytic ellipsoid shaded by a Fresnel-style edge term, with
> canals as lines of longitude and tentacles as swaying curves, layered
> nearest first so a bell's surface normal can offset the lookup for
> everything behind it, which fakes refraction without a ray march.

Source: [deep-sea-organisms/shader.frag](../src/shaders/presets/deep-sea-organisms/shader.frag).
Shown: the Abyssal Drift preset, which is the default settings.

Presets: **Abyssal Drift** is two medusae pulsing in the dark. **Minimal** is
one medusa with short tentacles, four canals and little light of its own.
**Complex** is five animals of both species in heavy marine snow.
**Experimental** is four comb jellies in red with pale blue light, larger in
the frame and bending the light more.

Controls: Form (Animals, Species, Tentacles, Canals, Seed); Motion (Speed,
Pulse, Pointer); Light (Luminescence, Marine snow, Refraction); Colour (Body,
Light); View (Scale).

### Microscopic Organisms

![Microscopic Organisms](screenshots/microscopic-organisms.webp)

Shows a living cell culture as an interference-contrast microscope does: a
sheet of clear cells that looks carved in relief and lit from one side, each
with a raised nucleus and grainy contents, the cells slowly shifting against
their neighbours while a ciliate, a diatom and a few bacteria swim over them.

> Interference contrast displays the directional derivative of optical
> thickness, so I build a height field from Voronoi cells and signed distance
> swimmers and shade it by its slope along the shear axis, which gives
> transparent cells their embossed look.

Source: [microscopic-organisms/shader.frag](../src/shaders/presets/microscopic-organisms/shader.frag).
Shown: the Interference Contrast preset, which is the default settings.

Presets: **Interference Contrast** is a half-grown colony in grey relief, with
three swimmers crossing it. **Minimal** is a few large cells at higher
magnification, unstained, with no swimmers. **Complex** is a nearly confluent
sheet at low magnification, with six swimmers, dense granules and a light
stain. **Experimental** is the same culture under fluorescence: blue nuclei
and green membranes on black.

Controls: Form (Magnification, Confluence, Granules, Swimmers, Seed); Motion
(Speed, Pointer); Light (Contrast, Relief, Light angle); Colour (Field,
Nucleus stain, Membrane stain, Stain).

### Radiolaria

![Radiolaria](screenshots/radiolaria.webp)

Draws the glassy skeleton of a radiolarian, a single-celled sea animal, as a
scanning electron microscope shows it: a hollow ball of silica pierced by a
honeycomb of holes, with shells nested inside it and long spines, turning
slowly against a dark ground in grey tones with bright edges.

> The skeleton is a ray-marched distance field in which mirror folds reduce
> the whole sphere to one wedge of an icosahedron, so a single triangular grid
> of holes becomes a seamless geodesic lattice, shaded bright at grazing
> angles like an electron micrograph.

Source: [radiolaria/shader.frag](../src/shaders/presets/radiolaria/shader.frag).
Shown: the Silica Lattice preset, which is the default settings.

Presets: **Silica Lattice** is two nested icosahedral shells with a spine at
each corner. **Minimal** is one coarse shell with wide holes and no spines.
**Complex** is three specimens, each of three fine shells with a spine on
every node. **Experimental** is a tetrahedral skeleton with wide holes and
long spines, in a warm tint, seen close.

Controls: Form (Lattice, Hole size, Shells, Symmetry, Spines, Spine length,
Specimens, Seed); Motion (Tumble, Pointer); Light (Edge light); Colour (Tint);
View (Distance); Quality (Ray steps).

## Mathematical

Pictures of a formula: an endless surface, standing waves, ridge fields and orbits.

### Cymatics

![Cymatics](screenshots/cymatics.webp)

A vibrating metal plate seen from above, strewn with fine sand that gathers
into the geometric figures of the plate's resonances and regroups as the
frequency climbs from one figure to the next.

> Chladni figures are the zero lines of a standing wave, so I evaluate the
> plate's mode shape per pixel and keep a hashed grain of sand only where its
> amplitude is near zero.

Source: [cymatics/shader.frag](../src/shaders/presets/cymatics/shader.frag).
Shown: the Anodised Plate preset, which is the default settings.

Presets: **Anodised Plate** is a square black plate at the seventh resonance.
**Minimal** is the second resonance on a small white plate with dark sand,
held still. **Complex** is the fourteenth resonance across a larger plate, in
finer sand. **Experimental** is a round copper plate with a lopsided figure,
sweeping through its frequencies.

Controls: Form (Plate, Frequency, Symmetry, Plate size, Seed); Sand (Amount,
Grain size, Gather); Motion (Sweep, Agitation, Pointer); Colour (Sand, Plate,
Ground).

### Fingerprints

![Fingerprints](screenshots/fingerprints.webp)

Inked fingerprints on a record card: ridges that sweep around a core as a
loop, a whorl or an arch, with the forks, dead ends and uneven pressure of a
real print, slowly rearranging themselves.

> The ridges are Gabor noise steered by an orientation field: small striped
> kernels aligned to a direction map built from the print's cores and deltas,
> summed and thresholded, so the forks and endings appear wherever the kernels
> disagree.

Source: [fingerprints/shader.frag](../src/shaders/presets/fingerprints/shader.frag).
Shown: the Record Card preset, which is the default settings.

Presets: **Record Card** is one loop, inked on a record card. **Minimal** is a
faint grey arch with few minutiae, on plain paper. **Complex** is a card of
ten heavily inked whorls. **Experimental** is a whorl at 2.6 times the size,
pale green on black, its ridges slowly changing.

Controls: Form (Pattern, Prints, Ridges, Minutiae, Distortion, Seed); Ink
(Weight, Pressure); Motion (Evolve); View (Zoom, Pointer, Card lines); Colour
(Ink, Paper).

### Gyroid Structures

![Gyroid Structures](screenshots/gyroid-structures.webp)

Flies slowly along a passage of a gyroid, an endless curved wall that divides
space into two tangled networks of tunnels, shown as a lattice of bone-like
struts or as a thin sheet, lit and fogged like a material-science render of
printed ceramic.

> A gyroid is one line of trigonometry, so I ray march it as a distance
> estimate: the formula's value over the largest slope it can have is a safe
> step, and the same formula gives the normal, the shadow, the ambient
> occlusion and the pores.

Source: [gyroid-structures/shader.frag](../src/shaders/presets/gyroid-structures/shader.frag).
Shown: the Sintered Lattice preset, which is the default settings.

Presets: **Sintered Lattice** is thin walls lit warm in dark fog. **Minimal**
is thinner walls in pale plaster and light fog, with no layer lines.
**Complex** is thick walls with a second, finer gyroid cut through them as a
lattice. **Experimental** is the surface morphed all the way to Schwarz P, in
red with strong layer lines.

Controls: Form (Wall, Opening, Morph, Lattice); Motion (Speed); View (Lens,
Pointer); Light (Fog, Shade, Layer lines); Colour (Surface, Fog, Light);
Quality (Ray steps).

### Orbital Patterns

![Orbital Patterns](screenshots/orbital-patterns.webp)

Bodies circle a centre on Kepler's ellipses and leave hairline trails that
build up into rosettes, like a long exposure on an astronomical plate; lines
strung between neighbouring bodies weave the figures their periods make
together.

> Orbit trails are temporal accumulation: each frame adds one line segment per
> body to a feedback buffer that decays by a half-life scaled with the frame
> time, so the picture is the same at any frame rate.

Source: [orbital-patterns/shader.frag](../src/shaders/presets/orbital-patterns/shader.frag).
Shown: the Plate Exposure preset, 30 seconds after the stack starts, because
the trails build up over time.

Presets: **Plate Exposure** is four bodies leaving their trails, as on a long
exposure. **Minimal** is two circular orbits joined by faint chords.
**Complex** is five eccentric, precessing orbits with chords between them.
**Experimental** is five bodies seen from the first of them, which turns their
paths into loops, on long warm trails.

Controls: Form (Bodies, Period ratio, Eccentricity, Precession, Seed); View
(Seen from, Tilt); Motion (Speed, Trail life); Lines (Chords, Weight); Colour
(Trails, Chords, Background).

## Optical

What light does in a thin film, in glass and in a crystal.

### Crystal Formations

![Crystal Formations](screenshots/crystal-formations.webp)

Makes a slice of rock seen through a polarising microscope: a mosaic of
angular crystal grains in greys, straw yellows, purples and blues, striped and
fanned inside, each going dark in turn as the stage rotates.

> Interference colour in a crystal is the retardation between its two rays:
> thickness times birefringence sets a phase per wavelength, the crossed
> polarisers pass sin squared of half that phase, and the grain's angle to
> them scales it, which is why each grain goes dark four times a turn.

Source: [crystal-formations/shader.frag](../src/shaders/presets/crystal-formations/shader.frag).
Shown: the Thin Section preset, which is the default settings.

Presets: **Thin Section** is grains between crossed polarisers on a slowly
turning stage. **Minimal** is large grains in a thin section, which shows
greys and pale first-order colours. **Complex** is small grains in a thick
section, with fans, twinning and strong zoning. **Experimental** is radiating
fans with the tint plate in, the stage turning twice as fast.

Controls: Form (Grain size, Elongation, Fans, Twinning, Zoning, Imperfections,
Seed); Light (Thickness, Stage turn, Uncross, Tint plate); Colour (Lamp);
Motion (Stage speed, Pointer).

### Liquid Interference

![Liquid Interference](screenshots/liquid-interference.webp)

Makes a soap film photographed against black: bands of colour that drain
downward, fold into slow swirls and thin out to a true black at the top, lit
by one soft lamp.

> Thin-film colour is two reflections interfering: the path difference 2 n d
> cos(theta) sets a phase per wavelength, and averaging the fringe over each
> colour band gives Newton's series, from black film through silver to fading
> pinks and greens.

Source: [liquid-interference/shader.frag](../src/shaders/presets/liquid-interference/shader.frag).
Shown: the Soap Film preset, which is the default settings.

Presets: **Soap Film** is a draining soap film under a wide lamp. **Minimal**
is a thin, calm film with a few broad bands. **Complex** is a finer, turbulent
film seen at a steeper angle. **Experimental** is a film on a dense backing
with an index of 1.9, where the thinnest film is bright and the colours are
the opposite ones.

Controls: Form (Scale, Thickness, Drainage, Turbulence, Streaks, Seed); Motion
(Flow, Pointer); Light (Index, View angle, Backing, Lamp spread, Exposure);
Colour (Lamp, Backdrop).

### Optical Geometry

![Optical Geometry](screenshots/optical-geometry.webp)

Makes a studio still life of glass and chrome solids that hover over a dark
polished floor, lit by one soft box and one thin strip light, with coloured
fringes where the glass bends the light.

> Sphere tracing a signed distance field, with Snell's law at both faces of
> the glass, a different refractive index per colour channel on the way out
> for dispersion, Schlick's Fresnel term to split reflection from refraction,
> and Beer-Lambert absorption along the path inside.

Source: [optical-geometry/shader.frag](../src/shaders/presets/optical-geometry/shader.frag).
Shown: the Studio Glass preset, which is the default settings.

Presets: **Studio Glass** is three solids of different shapes, glass with some
chrome, over a faint grid. **Minimal** is one glass sphere on a pale backdrop.
**Complex** is four solids, half of them chrome, with strong dispersion.
**Experimental** is four octahedra with the index of diamond and full
dispersion over a bright grid, with the camera orbiting fast.

Controls: Form (Shape, Solids, Seed); Motion (Speed, Orbit, Pointer); Light
(Index, Dispersion, Chrome, Floor lines); Colour (Glass, Lamp, Backdrop); View
(Distance); Quality (Ray steps).

## Fluid Systems

Liquids, and the shapes they take and cut.

### Ferrofluid

![Ferrofluid](screenshots/ferrofluid.webp)

A pool of black magnetic liquid under studio lamps. Where a magnet sits
beneath it the surface rises into a tight cluster of glossy spikes, which
swell, sink and move with the field and the pointer.

> Ferrofluid is a ray-marched height field of cones on a hexagonal grid, their
> heights set by a magnetic field's falloff, shaded as a black mirror whose
> only colour is the lamps it reflects.

Source: [ferrofluid/shader.frag](../src/shaders/presets/ferrofluid/shader.frag).
Shown: the Single Pole preset, which is the default settings.

Presets: **Single Pole** is spikes over one pole of a magnet. **Minimal** is a
small, tidy mound of rounded spikes with no disorder. **Complex** is fine,
sharp spikes over two poles, swirled and rippling. **Experimental** is a ring
magnet under a liquid as bright as chrome, lit by warm lamps.

Controls: Form (Magnet, Strength, Reach, Spacing, Sharpness, Tip, Disorder,
Seed); Motion (Speed, Pulse, Swirl, Ripple, Pointer); Light (Gloss, Liquid,
Lamps); View (Elevation, Distance); Quality (Ray steps).

### Ink Diffusion

![Ink Diffusion](screenshots/ink-diffusion.webp)

Drops of ink fall into still water, seen from the side. Each one sinks as a
plume that rolls into a mushroom head, and the slow currents then pull it out
into fine folded veils before it thins away.

> Ink diffusion carries last frame's picture backward along a flow that is the
> curl of a stream function, so the flow has no sources or sinks and the ink
> folds into thin sheets the way real dye does.

Source: [ink-diffusion/shader.frag](../src/shaders/presets/ink-diffusion/shader.frag).
Shown: the Indigo in Water preset, 25 seconds after the stack starts, because
the ink builds up over time.

Presets: **Indigo in Water** is three droppers of indigo in still water.
**Minimal** is one dropper of black ink in calm water. **Complex** is six
droppers of two inks, indigo and rust, in turbulent water. **Experimental** is
luminous green and blue ink on black, which does not sink.

Controls: Ink (Droppers, Interval, Amount, Drop size, Lifetime, Seed); Flow
(Speed, Plume, Sink, Turbulence, Eddy size, Softness, Pointer); Colour (First
ink, Second ink, Water, Luminous).

### River Systems

![River Systems](screenshots/river-systems.webp)

Makes an aerial survey of a river valley: a main river winding along the
frame, trees of tributaries joining it from ridged, gullied hills, drawn as a
shaded relief map with muted tints, contour lines and one colour of water.

> The drainage network is a random forest: every point of a jittered grid
> links to one lower neighbour, so paths can only merge downhill, and the
> terrain is the distance field of that network, which makes each stream a
> valley by construction.

Source: [river-systems/shader.frag](../src/shaders/presets/river-systems/shader.frag).
Shown: the Valley Survey preset, which is the default settings.

Presets: **Valley Survey** is a valley with one main river and its
tributaries. **Minimal** is low relief and one meandering river, drawn pale
with contour lines. **Complex** is a finer, deeply eroded country with a dense
network, braided channels and high water. **Experimental** is fully braided
rivers in strong relief, lit from the other side, in red earth.

Controls: Form (Scale, Relief, Erosion, Branching, Meander, Braiding, Water
level, Seed); Light (Sun, Contours); Motion (Drift, Pointer); Colour (Lowland,
Upland, Water).

## Image & Environment

A building, a face and two cities, built in the shader and then photographed, printed, broadcast or plotted.

### Brutalist Architecture

![Brutalist Architecture](screenshots/brutalist-architecture.webp)

Draws a monumental concrete building under a hard low sun: a long podium, a
slab of deep window recesses hanging over it, a finned tower, a broad stair
and one small figure for scale, as a black-and-white photograph that can turn
into an architect's line drawing or a blueprint.

> The building is a signed distance field of carved boxes, ray marched once
> into a small G-buffer of tone, normal and depth, so a second draw can find
> edges by comparing neighbouring pixels and turn the photograph into a line
> drawing.

Source: [brutalist-architecture/shader.frag](../src/shaders/presets/brutalist-architecture/shader.frag).
Shown: the Low Sun preset, which is the default settings.

Presets: **Low Sun** is a block under a low sun, with deep shadows.
**Minimal** is fewer bays and shallow recesses under a high sun, in heavy
haze. **Complex** is dense repetition and deep recesses in raking light, with
ink linework over the photograph. **Experimental** is the same building as a
hatched line drawing, in pale ink on blue.

Controls: Form (Repetition, Recess depth, Seed); Light (Sun direction, Sun
height, Shadow depth, Haze); Style (Linework, Line weight, Drawing); Colour
(Ink, Paper); View (Camera drift); Quality (Ray steps).

### Hidden Line

![Hidden Line](screenshots/hidden-line.webp)

Draws a city of striped towers the way a pen plotter would: dark lines on
bare paper, with every stripe and edge that a nearer tower hides left out, as
the camera slowly circles the city.

> Hidden-line removal falls out of ray casting: a grid walk finds the nearest
> tower for each pixel, and ray differentials measure its distance from each
> stripe and edge in pixels, so every line keeps one width at any distance.

Source: [hidden-line/shader.frag](../src/shaders/presets/hidden-line/shader.frag).
Shown: the Plotter preset, which is the default settings. The look follows
ln, Michael Fogleman's 3D line art engine, and its striped skyscrapers; no
code is taken from it.

Presets: **Plotter** is a square city in a three-quarter view, in black ink on
white. **Minimal** is a few towers with wide streets, seen from low with a
long lens. **Complex** is a dense city of finely striped towers from higher
up. **Experimental** looks nearly straight down through a wide lens, in pale
ink on black, with the towers behind drawn through as dashes.

Controls: Form (Towers across, Height, Footprint, Seed); Pen (Stripes, Line
weight, Hidden lines); Colour (Ink, Paper); View (Orbit speed, Camera height,
Field of view, Pointer).

### Human Portrait

![Human Portrait](screenshots/human-portrait.webp)

Turns a portrait into computational print: a dot screen, a one-bit dither,
rows of typed characters or dabs of paint. The sitter is a sculpted head and
shoulders that turns slowly under studio light, or any picture or camera wired
to the input.

> The portrait is rendered once into a texture and a second draw resamples it
> at cell centres, so every print style is the same idea: quantise position
> into cells, then spend each cell's ink in proportion to its tone.

Source: [human-portrait/shader.frag](../src/shaders/presets/human-portrait/shader.frag).
Shown: the Newsprint preset, which is the default settings.

Presets: **Newsprint** is the bust printed as a halftone. **Minimal** is a
hard one-bit dither. **Complex** is colour pointillism of another face, lit
from the other side. **Experimental** is ASCII characters, light on black, of
a third face.

Controls: Form (Source, Seed); Style (Style, Cell size); Colour (Colour, Ink,
Paper); Light (Exposure, Contrast, Light direction); Motion (Turn speed,
Pointer); Quality (Ray steps).

### Neon Cityscape

![Neon Cityscape](screenshots/neon-cityscape.webp)

Draws a dense city at night across wet ground: layers of dark buildings with
lit windows, neon signs glowing in the haze and their stretched reflections in
the street, seen through an old camera and a worn tape, with colour fringes,
scanlines and tracking noise.

> The city is procedural layers of hashed cells with distance field signs,
> rendered once to a texture, so the wet ground and the tape can each be a
> cheap second draw that reads that texture many times instead of drawing the
> city again.

Source: [neon-cityscape/shader.frag](../src/shaders/presets/neon-cityscape/shader.frag).
Shown: the Late Broadcast preset, which is the default settings.

Presets: **Late Broadcast** is a wet street at night, as if taped off air.
**Minimal** is a sparse skyline with few signs in heavy haze, with no rain and
a clean picture. **Complex** is a dense city with many signs, rain and a
street fully wet. **Experimental** is pink, blue and white signs through
strong colour separation, a screen pattern and tape wear.

Controls: Form (Density, Signs, Seed); Colour (Sign A, Sign B, Sign C); Light
(Haze, Wet ground, Rain); Motion (Camera drift, Pointer); Style (Separation,
Screen, Tape wear).

## Living Systems

Populations that grow, compete and die on the picture: agents, cells and
epidemics that keep their state from frame to frame.

### Mycelium Intelligence

![Mycelium Intelligence](screenshots/mycelium-intelligence.webp)

A slime mould forages across the picture. Thousands of tiny agents wander,
follow each other's trails and settle into a transport network of pale veins
that links the bright places of the picture, which it treats as food, and lets
the dark places go.

> Mycelium Intelligence is Jones's Physarum model run as a lattice automaton:
> each agent smells its trail at three points ahead and turns toward the
> strongest, every empty cell pulls in one of the agents heading for it by a
> random priority, and bright pixels act as food, so the agents' trails
> reinforce into veins that join the picture's highlights.

Source: [mycelium-intelligence/shader.frag](../src/shaders/presets/mycelium-intelligence/shader.frag).
Shown: the Pale Veins on Soil preset, which is the default settings, on the
Landscape sample, 8 seconds after a restart.

Presets: **Pale Veins on Soil** is a pale vein network on dark soil, gathering
on the picture's bright parts. **Minimal** is a sparse, slow network of a few
broad veins. **Complex** is a dense fine mesh with more of the picture showing
through. **Experimental** is wide-sensing dark ink veins on pale paper.

Controls: Agents (Sensor angle, Sensor distance, Turn angle, Speed,
Population, Lifespan, Seed); Trail (Deposit, Trail life, Spread); Food (Food
pull, Threshold, Pointer); Colour (Veins, Ground, Vein weight, Picture).

### Cellular Metamorphosis

![Cellular Metamorphosis](screenshots/cellular-metamorphosis.webp)

The picture turns into living tissue. Its tones become a skin of cells: pale
areas break into scattered spots, middle tones into worm-like stripes and dark
areas into a dense labyrinth with holes, so the picture still reads, as a
halftone that grows. A slow tide moves every tone along that scale, and the
tissue changes form.

> Cellular Metamorphosis is Gray-Scott reaction-diffusion whose kill rate is
> read from the picture's tone, so each tone settles into a different pattern
> from Pearson's map, and a slow drift of that rate makes the tissue morph from
> spots to stripes to labyrinths.

Source: [cellular-metamorphosis/shader.frag](../src/shaders/presets/cellular-metamorphosis/shader.frag).
Shown: the Tissue from Tone preset, which is the default settings, on the
Landscape sample, 8 seconds after a restart.

Presets: **Tissue from Tone** is spots and stripes of tissue whose pattern
follows the picture's tones. **Minimal** is coarse, flat cells that hold
still. **Complex** is fine, relief-lit tissue in full colour, drifting between
spots and labyrinths. **Experimental** is light tissue on dark, from inverted
tones.

Controls: Tissue (Cell size, Form, Drift, Cycle); Picture (Contrast, Invert,
Seed); Colour (Tissue, Ground, Picture colour, Relief).

### Entropy Garden

![Entropy Garden](screenshots/entropy-garden.webp)

Frost-like crystals grow out of the bright places of the picture, branch into
the dark, grey with age and crumble to ash, and new seeds take their place.
Balance tips the garden between growth and entropy.

> Entropy Garden is diffusion-limited growth with a lifespan: solute diffuses
> from the picture's bright places, sticks where it meets young crystal so tips
> outrun the gaps and branch, and every crystal crumbles to ash at the end of
> its life, so growth and entropy hold the garden in balance.

Source: [entropy-garden/shader.frag](../src/shaders/presets/entropy-garden/shader.frag).
Shown: the Frost Ferns preset, which is the default settings, on the Landscape
sample, 8 seconds after a restart.

Presets: **Frost Ferns** is fern-like frost crystals that grow from bright
places, age, crumble to ash and grow back. **Minimal** is a few slow, sparse
needles over a faint picture. **Complex** is dense, short-lived branching from
many seeds. **Experimental** is heavy dark branching crystal on pale ground
with no picture.

Controls: Garden (Balance, Growth speed, Branching, Crystal, Seeds, Pointer,
Seed); Entropy (Old age); Colour (Crystal, Old growth, Ground, Picture).

### Pixel Ecology

![Pixel Ecology](screenshots/pixel-ecology.webp)

A food chain lives on the picture. The picture is grass; herds of herbivores
sweep across it in waves and spirals, grazing its colour away to grey,
predators follow the herds and thin them, and behind them the colour grows
back. Dark places grow less grass.

> Pixel Ecology is a grass–herbivore–predator food chain solved as
> reaction–diffusion on the picture: herbivores breed with an Allee threshold,
> which makes the medium excitable, so herds travel as grazing fronts and
> spirals, predators trail them, and the picture's colour grows back behind.

Source: [pixel-ecology/shader.frag](../src/shaders/presets/pixel-ecology/shader.frag).
Shown: the Grazing Herds preset, which is the default settings, on the
Landscape sample, 8 seconds after a restart.

Presets: **Grazing Herds** is herds of halftone dots that bleach the picture
as they graze, colour returning as grass regrows, with predator dots
following. **Minimal** is rarer herds in lighter ink. **Complex** is many
fast-breeding herds chased by hunters. **Experimental** is light dots on cool
grey grazed ground, where dark areas stay barren.

Controls: Grass (Regrowth, Barren dark); Herbivores (Grazing, Breeding,
Hunger, Roaming, Pointer, Seed); Predators (Hunting, Die-off); Colour (Grazed
ground, Herbivores, Predators, Ink).

### Negative Life

![Negative Life](screenshots/negative-life.webp)

Game of Life colonies live only in the picture's empty space. They start along
the outlines of its forms, never enter them, roam the background as gliders
and swarms, and wherever they pass the picture turns to its negative for a
while. The ground's dominant tone counts as empty, so on a light picture they
live in the light.

> Negative Life is Conway's Game of Life confined to the picture's empty space:
> forms are cells that can never live, random soups are sown along their
> outlines, colonies age out so they keep moving, and every cell they pass
> reveals the picture's negative.

Source: [negative-life/shader.frag](../src/shaders/presets/negative-life/shader.frag).
Shown: the Life in the Margins preset, which is the default settings, on the
Landscape sample, 8 seconds after a restart.

Presets: **Life in the Margins** is Life cells living in the empty space
around forms, over a faint negative. **Minimal** is sparse, slow life with
short trails. **Complex** is busy colonies with long trails. **Experimental**
is fast, strongly repelled life on a full negative.

Controls: Life (Generations, Shyness, Spawning, Reach, Lifespan, Pointer,
Seed); Trace (Trail, Negative); Colour (Cells on dark, Cells on light).

### Optical Parasite

![Optical Parasite](screenshots/optical-parasite.webp)

An infection creeps along the edges of the picture. Glassy colonies take hold
on its outlines and run along them; the infected tissue is a mass of small
lens-like cells that bend and re-sample the picture beneath, and where it
heals it leaves pale scars until the immunity wanes and it is caught again. A
moved pointer seeds a new colony.

> Optical Parasite is an SIRS epidemic whose conductivity is the picture's Sobel
> edge strength, so infection fronts run along outlines, heal into immunity that
> wanes, and the infected tissue refracts the picture through its slope and a
> sheet of Voronoi lens cells.

Source: [optical-parasite/shader.frag](../src/shaders/presets/optical-parasite/shader.frag).
Shown: the Edge Colonies preset, which is the default settings, on the
Landscape sample, 8 seconds after a restart.

Presets: **Edge Colonies** is pale glassy fronts that run along every outline
from a few blots, healing and returning, with the picture lightly bent
beneath. **Minimal** is a handful of small colonies creeping slowly along a
few outlines, leaving faint scars, with most of the picture clean. **Complex**
is a dense infection that spreads from the outlines into the flats in patches,
its tissue a visible mesh of lens cells that bend the picture heavily, then
heal into scars. **Experimental** is outlines gnawed rough and the flats swept
in a warm bone tint, with only faint cells.

Controls: Infection (Spread, Growth, Edge pull, Healing, Immunity, Colonies,
Spores, Pointer, Seed); Look (Refraction, Tissue, Scars, Tint, Tint amount).

## Optical Phenomena

Light bent, split, scattered and interfered with, computed in linear light
from the physics of the effect.

### Gravitational Canvas

![Gravitational Canvas](screenshots/gravitational-canvas.webp)

The picture seen past a black hole and its companions. Light bends round each
mass into arcs and Einstein rings, the companions swing through slow
elliptical orbits and drag the rings into new shapes, and the heaviest mass
follows the pointer.

> Gravitational lensing is the thin-lens equation: every pixel samples the
> picture at its position minus the sum of the masses' deflections, Einstein
> radius squared over distance, and Einstein rings and arcs fall out of it with
> nothing drawn by hand.

Source: [gravitational-canvas/shader.frag](../src/shaders/presets/gravitational-canvas/shader.frag).
Shown: the Black Hole and Companions preset, which is the default settings, on
the Landscape sample, 8 seconds after a restart.

Presets: **Black Hole and Companions** is a dark mass ringed by light, with
two small companions tugging the scene as they orbit. **Minimal** is a single
mass bending the picture into one clean Einstein ring. **Complex** is four
heavy companions on eccentric orbits, folding the picture into multiple images
with a bright ring. **Experimental** is a faded picture under a graticule,
with the critical curves drawn as lines.

Controls: Lens (Mass, Companions, Companion mass); Orbits (Orbit size,
Eccentricity, Orbit speed, Pointer, Seed); Horizon (Shadow, Photon ring,
Magnification); Overlay (Picture, Graticule, Critical curves, Lines); Quality
(Samples).

### Invisible Atmosphere

![Invisible Atmosphere](screenshots/invisible-atmosphere.webp)

Makes air visible. Warm air rises in plumes from the bright parts of the
picture, from burners along the bottom and from the pointer, and the picture
is seen through it the way a laboratory schlieren or shadowgraph system sees
it: every shimmer of heat becomes light and shade in relief.

> Schlieren imaging turns the slope of air's refractive index into brightness,
> so I simulate buoyant warm air as a grid fluid and shade the picture by the
> temperature gradient across a virtual knife edge.

Source: [invisible-atmosphere/shader.frag](../src/shaders/presets/invisible-atmosphere/shader.frag).
Shown: the Heat over the Scene preset, which is the default settings, on the
Landscape sample, 8 seconds after a restart.

Presets: **Heat over the Scene** is warm plumes rising off the picture's
bright parts, shown as knife-edge relief. **Minimal** is one burner's plume on
plain grey. **Complex** is five burners in a turbulent shadowgraph.
**Experimental** is drifting plumes seen through warm and cool filters.

Controls: Heat (Heat from, Threshold, Heat, Burners, Pointer, Seed); Air
(Buoyancy, Cooling, Swirl, Unrest, Draught); Optics (Imaging, Sensitivity,
Knife angle, Refraction, Picture, Warm filter, Cool filter).

### Photonic Fluid

![Photonic Fluid](screenshots/photonic-fluid.webp)

The picture lies at the bottom of a shallow pool in sunlight. Wind ripples and
raindrops move the water, and the surface gathers the sun into the bright,
shifting net of caustics on the picture below, which is itself seen wavering
through the water. The pointer drops stones in.

> Caustics are refracted light changing area: the floor's brightness is one over
> the Jacobian determinant of the refraction map, which the curvature of the
> simulated waves gives directly.

Source: [photonic-fluid/shader.frag](../src/shaders/presets/photonic-fluid/shader.frag).
Shown: the Pool in Sunlight preset, which is the default settings, on the
Landscape sample, 8 seconds after a restart.

Presets: **Pool in Sunlight** is a soft net of moving caustics with raindrop
rings over the wavering picture. **Minimal** is still water with only
raindrops and their rings. **Complex** is sharp, fully formed pool caustic
nets. **Experimental** is deep water with long waves and strong lensing, its
caustic edges faintly coloured.

Controls: Water (Rain, Drop size, Drop strength, Swell, Ripple length, Wave
speed, Damping, Pointer, Seed); Light (Depth, Refractive index, Dispersion,
Sunlight, Sun size, Water colour, Sun).

### Quantum Interference

![Quantum Interference](screenshots/quantum-interference.webp)

A quantum wave packet sent at a wall with slits in it. The packet spreads
through the slits into fans that cross and interfere, and a detector strip on
the right slowly builds up the familiar bands one point of light at a time.
The wall can be two or more slits or the dark parts of the picture.

> Quantum interference here is a Schrödinger equation solved on the GPU with
> Visscher's staggered real and imaginary parts, so the fringes behind the slits
> are not drawn from a formula: they appear because the wave really goes through
> both slits.

Source: [quantum-interference/shader.frag](../src/shaders/presets/quantum-interference/shader.frag).
Shown: the Double Slit preset, which is the default settings, on the Landscape
sample, 8 seconds after a restart.

Presets: **Double Slit** is wave packets fanning through two slits into
fringes, with dots building up on the screen. **Minimal** is one slit's
diffraction fan. **Complex** is a steady beam through four slits.
**Experimental** is a beam scattering off the picture's light parts.

Controls: Barrier (Barrier, Slits, Slit width, Slit spacing, Wall height);
Wave (Source, Interval, Wavelength, Speed, Source height, Pointer, Seed); Look
(Exposure, Phase, Detector, Picture, Density, Crest, Trough, Ground).

### Spectral Anatomy

![Spectral Anatomy](screenshots/spectral-anatomy.webp)

The picture taken apart into its wavelengths, as a prism or a simple lens
would: edges grow fringes whose colours come from how the eye sees each
wavelength, white areas stay white, and an analysis mode spreads one slit of
the picture into a calibrated spectrogram.

> Spectral dispersion resamples the picture once per wavelength, offset by the
> Cauchy equation and weighted by the CIE colour matching functions, so fringes
> get their real colours and white still adds up to white.

Source: [spectral-anatomy/shader.frag](../src/shaders/presets/spectral-anatomy/shader.frag).
Shown: the Flint Prism preset, which is the default settings, on the Landscape
sample, 8 seconds after a restart.

Presets: **Flint Prism** is the picture sheared by a prism, with soft spectral
fringes on every edge. **Minimal** is crown glass, giving faint fringes only
on strong edges. **Complex** is a spectrograph: the slit's light spread into a
band of real spectra. **Experimental** is a strongly dispersive lens that rims
everything in spectra.

Controls: Glass (Mode, Deviation, Abbe number, Prism angle, Pointer);
Spectrograph (Slit, Band height, True colour); Quality (Wavelengths, Seed).

### Vacuum Collapse

![Vacuum Collapse](screenshots/vacuum-collapse.webp)

False vacuum decay over the picture. Bubbles of a lower-energy vacuum appear
at random and at the pointer, swell at close to the speed of light with thin
ringing walls, and inside them the picture collapses into another state; where
bubbles meet, their walls collide and ring.

> False vacuum decay is a phi-four field stepped by the wave equation: plant a
> bubble past its critical radius and the energy difference drives its wall
> outward at nearly light speed, and the picture inside is redrawn in the new
> vacuum.

Source: [vacuum-collapse/shader.frag](../src/shaders/presets/vacuum-collapse/shader.frag).
Shown: the Bubbles of True Vacuum preset, which is the default settings, on
the Landscape sample, 8 seconds after a restart.

Presets: **Bubbles of True Vacuum** is bubbles swelling over the picture and
flattening it inside their glowing walls. **Minimal** is rare, thin-walled
bubbles. **Complex** is frequent, fast bubbles whose collisions ring,
inverting the picture inside. **Experimental** is a dark field with bright
walls.

Controls: Field (Energy gap, Nucleation rate, Light speed, Wall width,
Friction, Cycle, Picture tilt, Pointer, Seed); Look (Inside, Walls,
Refraction, Ink, Paper, Wall colour).

## Time & Memory

Effects that remember: the picture keeps what moved through it, in kept frames
or in a state that ages.

### Memory Decay

![Memory Decay](screenshots/memory-decay.webp)

The picture is remembered rather than seen. Where attention falls, at the
pointer, where the picture changes and in brief recollections, the memory is
vivid; everywhere else it fades the way a memory does: fine detail goes first,
colours drift toward sepia and paper, and edges wander and dissolve into
grain.

> Memory decay is a diffusion simulation on a remembered copy of the picture:
> attention writes the present in, and everywhere else blur, drift and toning
> run unchecked, so detail is lost before shape and shape before colour.

Source: [memory-decay/shader.frag](../src/shaders/presets/memory-decay/shader.frag).
Shown: the Fading Recollection preset, which is the default settings, on the
Landscape sample, 30 seconds after a restart.

Presets: **Fading Recollection** is a vivid centre, with detail blurring and
colour turning sepia around it. **Minimal** is slow, gentle forgetting with no
recollections. **Complex** is fast decay with wandering edges, heavy grain and
frequent recollections. **Experimental** is memories sinking into cold dark
rather than paper.

Controls: Attention (Focus size, Motion, Recollection, Refresh, Seed); Decay
(Half-life, Blur, Drift, Toning, Fade); Colour (Tone, Paper, Grain).

### Chronological Fracture

![Chronological Fracture](screenshots/chronological-fracture.webp)

The frame cracks into shards, and each shard holds a different moment. Some
show the picture a few frames behind, some are frozen at the moment they broke
away and only now and then catch a new one. Fine cracks run between them,
widening as they age, and new cracks keep spreading slowly across the frame.

> Chronological fracture is a growing Voronoi diagram where every cell is a
> window onto its own time: a delay into the kept frames, or a snapshot taken by
> a simulation at the moment the cell cracked off.

Source: [chronological-fracture/shader.frag](../src/shaders/presets/chronological-fracture/shader.frag).
Shown: the Broken Plate preset, which is the default settings, after Noise
Flow in the grey colours of its Fog preset, so there is movement to remember,
20 seconds after a restart.

Presets: **Broken Plate** is cracked glass, shards slightly offset, some held
at earlier moments. **Minimal** is a few long fine cracks. **Complex** is up
to 48 shards over 90 s, more displaced. **Experimental** is a mosaic of mostly
frozen instants set in pale grout.

Controls: Fracture (Shards, Spread, Raggedness, Displacement, Seed); Time
(Reach, Frozen, Recapture); Look (Crack width, Crack colour, Edge light,
Tone).

### Digital Archaeology

![Digital Archaeology](screenshots/digital-archaeology.webp)

An excavation through time. The present lies under a crust of dust; slow
brushes, and the pointer when it moves, dig down through it in stepped
trenches, and every step down uncovers an older picture: a few frames ago,
half a second ago, the long past and, at the bottom, the oldest picture the
dig remembers. Dust slowly settles back into the trenches.

> Digital archaeology maps a dug depth to time: a simulation accumulates
> excavation under moving brushes, the depth is cut into terraces, and each
> terrace reads the picture from further back, from kept frames down to slow
> running averages.

Source: [digital-archaeology/shader.frag](../src/shaders/presets/digital-archaeology/shader.frag).
Shown: the Open Trench preset, which is the default settings, after Noise Flow
in the grey colours of its Fog preset, so there is movement to remember, 8
seconds after a restart.

Presets: **Open Trench** is a winding stepped trench through pale dust.
**Minimal** is one slow brush and no survey grid. **Complex** is four brushes,
a survey grid and slow refill. **Experimental** is digging through dark ash.

Controls: Dig (Brushes, Brush size, Dig speed, Wander, Pointer, Settling,
Seed); Time (Recent, Deep time); Surface (Dust, Dust colour, Soil colour,
Relief, Survey grid).

### Digital Sediment

![Digital Sediment](screenshots/digital-sediment.webp)

Time laid down as rock. The picture is cut into strata, and each stratum shows
it from a moment further in the past than the one above it, so movement is
sheared across the layers. Older layers are pressed thinner, weathered toward
mineral tones and shifted a little, with fine grain and sharp bedding lines
between them. The layers slowly sink as new ones are laid on top.

> Digital sediment is a slit scan on a compacting stack of layers: depth picks a
> stratum, the stratum picks how far back to read, and below the reach of the
> kept frames a running average stands in for the deep past.

Source: [digital-sediment/shader.frag](../src/shaders/presets/digital-sediment/shader.frag).
Shown: the Sandstone Strata preset, which is the default settings, after Noise
Flow in the grey colours of its Fog preset, so there is movement to remember,
20 seconds after a restart.

Presets: **Sandstone Strata** is folded rows of the picture, each a little
older and more weathered. **Minimal** is six calm, even beds. **Complex** is
32 tightly compacted, strongly folded and shifted layers. **Experimental** is
rings, oldest at the centre, like an agate.

Controls: Strata (Direction, Layers, Compaction, Folding, Shift, Seed); Time
(Frames a layer, Deposition); Look (Weathering, Mineral, Bedding, Grain).

### Recursive Observer

![Recursive Observer](screenshots/recursive-observer.webp)

A camera filming its own monitor. The picture holds a screen that shows the
picture a moment ago, which holds a smaller screen showing it a moment before
that, and so on down a tunnel in time, each copy a little softer, greyer and
darker than the one around it.

> A camera filming its own monitor is unrolled per pixel: walk inward through
> the nested screens by the inverse camera transform, and the number of screens
> crossed is both the depth of the tunnel and how many frames back in the
> history to read.

Source: [recursive-observer/shader.frag](../src/shaders/presets/recursive-observer/shader.frag).
Shown: the Studio Monitor preset, which is the default settings, after Noise
Flow in the grey colours of its Fog preset, so there is movement to remember,
8 seconds after a restart.

Presets: **Studio Monitor** is a centred tunnel of screens, gently twisting.
**Minimal** is four square-on screens. **Complex** is twelve sharply twisting,
swaying screens with visible scan lines. **Experimental** is a Droste spiral
of the picture with no casings.

Controls: Camera (Screen size, Turn, Offset, Pointer, Sway, Seed); Time
(Generations, Delay); Optics (Loss, Reflection, Screen tint, Scan lines);
Monitor (Casing, Casing colour).

### Temporal Fossils

![Temporal Fossils](screenshots/temporal-fossils.webp)

Motion turns to stone. Wherever the picture changes, the moving shapes are
pressed into a slab of pale limestone and stay there as trace fossils, slowly
weathering away, with the present laid faintly over the stone. A still picture
is pressed in slowly by its outlines, like an engraving.

> Temporal fossils integrate the difference between now and a few frames ago
> into a height map that weathers slowly, then light that height map as carved
> stone, so every movement leaves a trackway.

Source: [temporal-fossils/shader.frag](../src/shaders/presets/temporal-fossils/shader.frag).
Shown: the Limestone Trackways preset, which is the default settings, after
Orbital Patterns, whose moving bodies leave tracks to remember, 20 seconds
after a restart.

Presets: **Limestone Trackways** is pale limestone carved with shallow
trackways left by everything that moved. **Minimal** is a plain slab with
soft, long-lasting prints and no plates or stain. **Complex** is deep prints
in a slab split into plates, stained by what made them. **Experimental** is
dark shale with prints filled with pale ochre mineral, like a cast fossil.

Controls: Fossil (Pressure, Engraving, Lag); Stone (Weathering, Erosion,
Relief, Plates, Seed); Colour (Stone, Mineral, Stain, Present).

## Mathematical Anomalies

Geometry and dynamics that cannot exist in the room: attractors, aperiodic
tilings, four dimensions and coupled oscillators.

### Attractor Engine

![Attractor Engine](screenshots/attractor-engine.webp)

Half a million points of silver dust, each following its own path through a
strange attractor, so the attractor's folded shape appears as a slowly turning
cloud: Lorenz's butterfly, Rössler's band, the Aizawa sphere and the other
classics. Ignores input A.

> Each of half a million particles integrates the attractor's equations with RK4
> on the GPU through transform feedback, so the cloud's density is the
> attractor's own invariant measure, drawn as additive points and turned slowly
> in 3D.

Source: [attractor-engine/shader.vert](../src/shaders/presets/attractor-engine/shader.vert).
Shown: the Lorenz Butterfly preset, which is the default settings, on the
Landscape sample, 8 seconds after a restart.

Presets: **Lorenz Butterfly** is fine silver strands tracing the Lorenz
butterfly as it turns slowly. **Minimal** is the Rössler band, a flat spiral
with one fold rising out of it. **Complex** is the Aizawa sphere, a dense
woven shell around a central tube. **Experimental** is a De Jong map as a fine
dust of curved veils.

Controls: System (Attractor, Seed); Parameters (a, b, c, d, Drift); Motion
(Speed, Trail); View (Turn, Elevation, Size, Pointer); Look (Exposure,
Evenness, Depth, Grain, Ink).

### Aperiodic Reality

![Aperiodic Reality](screenshots/aperiodic-reality.webp)

Lays a tiling that never repeats over input A: Penrose's rhombs, or the
square-and-rhomb tiling of Ammann and Beenker, each tile filled with the
picture beneath it and outlined with a fine line. The tiling drifts and
breathes slowly, and its tiles flip one at a time as the pattern shifts.

> Each pixel works out its Penrose tile directly with de Bruijn's pentagrid: the
> crossing of two grid lines that owns the pixel gives the rhomb, and the rhomb
> samples the picture at its centre, so the tiling is exact, infinite and costs
> no recursion.

Source: [aperiodic-reality/shader.frag](../src/shaders/presets/aperiodic-reality/shader.frag).
Shown: the Penrose Mosaic preset, which is the default settings, on the
Landscape sample, 8 seconds after a restart.

Presets: **Penrose Mosaic** is input A as a Penrose mosaic of thick and thin
rhombs with fine dark joints. **Minimal** is large tiles glazed over the
picture, almost invisible joints. **Complex** is a fine Ammann–Beenker tiling
with eight-pointed stars and inlaid squares. **Experimental** is large
Ammann–Beenker tiles as a lit relief, breathing and drifting.

Controls: Tiling (Tiling, Tile size, Rotation, Seed); Look (Fill, Tile
contrast, Inlay, Line width, Line colour); Motion (Drift, Breath, Pan,
Pointer).

### Dimensional Slicing

![Dimensional Slicing](screenshots/dimensional-slicing.webp)

A four-dimensional object passing slowly through our three dimensions: we only
ever see the slice where it crosses, a plaster form that swells, splits and
changes shape as the slice moves along the fourth axis. A tesseract, a
Clifford torus or a quaternion Julia set. Ignores input A.

> The shader ray-marches a 3D cross-section of a 4D distance field: every point
> is placed on a moving hyperplane, rotated in four dimensions and measured, so
> a tesseract or a quaternion Julia set morphs as the slice sweeps through it.

Source: [dimensional-slicing/shader.frag](../src/shaders/presets/dimensional-slicing/shader.frag).
Shown: the Tesseract Frame preset, which is the default settings, on the
Landscape sample, 8 seconds after a restart.

Presets: **Tesseract Frame** is a plaster wire cube that morphs as the slice
sweeps through the hypercube. **Minimal** is the solid tesseract's slice, a
slowly changing polyhedron. **Complex** is a quaternion Julia slice with
layered shells. **Experimental** is a thick Clifford torus that splits and
rejoins, tinted ochre where it grows and slate where it shrinks.

Controls: Object (Object, Solid tesseract, Thickness, Julia c); Slice (Slice,
Sweep, Speed, 4D turn, Seed); Look (Plaster, Ground, Growth tint, Pointer);
Quality (Ray steps).

### Impossible Space

![Impossible Space](screenshots/impossible-space.webp)

Calm architecture that cannot exist. A small plaster pavilion whose doorway
opens onto a hall far larger than the pavilion itself, with input A hung on
its back wall and the same pavilion standing inside, room within room; or
Penrose's impossible triangle, which closes only from the one view the camera
rests at, while its shadow on the wall shows the truth.

> The doorway is a portal in a ray marcher: a ray that crosses it is moved into
> a larger coordinate frame and marched on, so the room inside is bigger than
> the building, and the Penrose triangle is a real open 3D path that only closes
> along one orthographic line of sight.

Source: [impossible-space/shader.frag](../src/shaders/presets/impossible-space/shader.frag).
Shown: the Larger Inside preset, which is the default settings, on the
Landscape sample, 8 seconds after a restart.

Presets: **Larger Inside** is a small plaster pavilion whose doorway shows a
big skylit hall with columns, the picture on the back wall and the same
pavilion inside. **Minimal** is one bare hall, no picture, a gentle sway.
**Complex** is four rooms, each inside the last, with a lower sun.
**Experimental** is the impossible triangle swaying in and out of its one
closing view, its shadow showing the gap.

Controls: Space (Scene, Inside scale, Rooms within, Picture); View (Sway,
Period, Pointer); Look (Stone, Ground, Sun, Mottle, Seed); Quality (Ray
steps).

### Magnetic Typography

![Magnetic Typography](screenshots/magnetic-typography.webp)

Iron filings sprinkled over a dark card above a magnet shaped like input A:
they turn to follow the field, crowd onto the edges of the letters and comb
out along the field lines between them. The pointer is a second magnet that
drags filings away; they settle back when it leaves. Made for a Text source.

> Each filing is a particle that samples a blurred copy of the word as a
> magnetic potential, turns along its gradient and creeps toward a stronger
> field, so the letters' field lines appear the way they do on paper over a
> magnet.

Source: [magnetic-typography/shader.vert](../src/shaders/presets/magnetic-typography/shader.vert).
Shown: the Iron Filings preset, which is the default settings, on the Wordmark
sample, 8 seconds after a restart.

Presets: **Iron Filings** is graphite filings bunched along the letter edges,
with a short bristling halo. **Minimal** is a sparse sprinkle outlining the
word. **Complex** is bar magnets laid across the word, a wider and fuller
halo. **Experimental** is long filings with no friction and strong tapping,
clumping heavily on the letters.

Controls: Field (Magnet, Direction, Reach, Pull, Friction, Alignment, Tapping,
Pointer); Filings (Amount, Length, Brightness, Colour, Seed).

### Visual Resonance

![Visual Resonance](screenshots/visual-resonance.webp)

Turns input A into a sheet of tiny coupled clocks. Each ticks at a rate set by
the picture's brightness and pulls on its neighbours, so patches fall into
step and send slow rings and spirals across the picture, drawn as fine contour
lines over it. Bright shapes become pacemakers whose rings outline them.

> It is a Kuramoto model on a grid, where each pixel is an oscillator whose
> natural frequency comes from the image's brightness, so when the coupling
> crosses its threshold the picture organises itself into phase waves that trace
> its shapes.

Source: [visual-resonance/shader.frag](../src/shaders/presets/visual-resonance/shader.frag).
Shown: the Kuramoto Contours preset, which is the default settings, on the
Landscape sample, 8 seconds after a restart.

Presets: **Kuramoto Contours** is phase contours ringing out from the bright
parts of the picture as target waves, in light ink on dark ground. **Minimal**
is a few wide contour lines. **Complex** is fine banded moiré-like waves
across the whole picture. **Experimental** is phase only, as an engraving of
contour lines on paper.

Controls: Oscillators (Coupling, Frequency, Picture, Scatter, Start twists,
Seed); Look (View, Lines per cycle, Strength, Line width, Ink, Light ink,
Pointer).

## Physical Transformations

Matter changing state: sand that falls, metal that magnetises, varnish that
cracks, plates that ring and weather that forms.

### Granular World

![Granular World](screenshots/granular-world.webp)

The picture is a wall of loosely packed coloured sand. It crumbles a grain at
a time, from the bottom up or wherever the pointer touches, and the grains
pour down and heap into a striped pile that keeps the picture's colours in
layers.

> Falling sand on a Margolus neighbourhood updates two-by-two blocks that shift
> every other step, so a fragment shader can move grains without two cells ever
> claiming the same one.

Source: [granular-world/shader.frag](../src/shaders/presets/granular-world/shader.frag).
Shown: the Sand Painting Crumbling preset, which is the default settings, on
the Landscape sample, 8 seconds after a restart.

Presets: **Sand Painting Crumbling** is the picture crumbling from the bottom
up into shaded grains that heap on the floor. **Minimal** is scattered single
grains dropping away slowly into sparse piles. **Complex** is dense,
high-friction sand slumping into steep heaps. **Experimental** is the dark
parts falling slowly from the top onto a paper ground and stacking into
column-like towers.

Controls: Crumble (Release, Rate, Hold, Raggedness); Sand (Packing, Matter,
Friction, Scatter, Fall speed, Seed, Pointer); Colour (Behind, Ghost, Relief).

### Acoustic Matter

![Acoustic Matter](screenshots/acoustic-matter.webp)

The picture is a layer of coloured sand poured on a metal plate. The plate is
set ringing by the sound, and the sand slides off the moving metal and heaps
into ridges along the still lines, carrying the picture's colours with it,
then flows on to a new figure when the note changes. Without a sound the plate
sweeps slowly through its resonances by itself.

> The sand is a conserved density that drifts down the gradient of a Chladni
> mode's vibration energy and diffuses where the plate shakes, so it migrates
> into ridges on the nodal lines and flows to a new figure whenever the sound
> picks a new mode.

Source: [acoustic-matter/shader.frag](../src/shaders/presets/acoustic-matter/shader.frag).
Shown: the Sand on a Ringing Plate preset, which is the default settings, on
the Landscape sample, 8 seconds after a restart.

Presets: **Sand on a Ringing Plate** is the picture's coloured sand gathering
into shaded ridges on dark metal, re-forming with each new figure. **Minimal**
is plain pale sand settling into one clean figure. **Complex** is busier
figures held longer, with soft, restless ridges. **Experimental** is dark sand
on a pale plate, very agitated, so the lattice stays loose and grainy.

Controls: Plate (Amplitude, Hold, First figure, Figures, Pointer); Sand
(Drift, Agitation, Slump, Amount, Seed); Colour (Picture colour, Sand, Plate,
Relief).

### Chromatic Evolution

![Chromatic Evolution](screenshots/chromatic-evolution.webp)

A mosaic of tiny organisms, each a tile of one colour crossed by a soft
stripe, that starts as random noise and slowly evolves into the picture: tiles
that match the picture where they live breed into their neighbours, with small
copying errors, until the image emerges over a minute or two, and adapts again
when it changes.

> Each tile carries a colour and a stripe as genes, and mutated offspring of its
> neighbours replace it with a probability that grows with how much closer they
> match the picture in OKLab, so the image evolves out of noise by selection
> alone.

Source: [chromatic-evolution/shader.frag](../src/shaders/presets/chromatic-evolution/shader.frag).
Shown: the Mosaic by Selection preset, which is the default settings, on the
Landscape sample, 8 seconds after a restart.

Presets: **Mosaic by Selection** is random tiles evolving into a striped
mosaic of the picture. **Minimal** is flat, gapless tiles. **Complex** is
rounded tiles on a dark joint, with migration. **Experimental** is weak
pressure and high mutation, giving round, lively cells on paper.

Controls: Selection (Generations, Mutation, Pressure, Migration, Range,
Pattern gene, Starting colour, Seed, Pointer); Picture (Gap, Roundness);
Colour (Ground, Ground amount).

### Phase Transition

![Phase Transition](screenshots/phase-transition.webp)

The picture as a magnet cooling through its critical point. Tiny magnetic
spins, at first random, line up into two-tone domains that grow, merge and
smooth out, and the picture's light and dark places steer which way they
point, so the image condenses out of the noise and melts back as the
temperature slowly rises and falls.

> The Ising model is a lattice of up or down spins updated by a checkerboard
> heat bath, and near the critical temperature of about 2.27 the picture's
> brightness, used as an outside field, decides which way the growing domains
> settle.

Source: [phase-transition/shader.frag](../src/shaders/presets/phase-transition/shader.frag).
Shown: the Magnetic Domains preset, which is the default settings, on the
Landscape sample, 8 seconds after a restart.

Presets: **Magnetic Domains** is the picture's light and dark settling into
ragged magnetic domains with moving walls. **Minimal** is cold and quiet: a
few solid ink domains on a plain ground. **Complex** is near the critical
point, with fractal domain edges over the full-colour picture.
**Experimental** is above the critical temperature, which cycles: a speckled
sepia field that keeps boiling.

Controls: Lattice (Temperature, Cycle, Cycle length, Field, Sweeps, Seed,
Pointer); Picture (Exposure, Picture colour, Walls); Colour (Up, Down).

### Structural Fatigue

![Structural Fatigue](screenshots/structural-fatigue.webp)

The picture as a thin brittle coat on a backing that is slowly being strained.
Cracks start at the picture's edges and other weak places, run across it,
branch and join into a network, and the pieces between them pull slightly
apart.

> A spring lattice on an elastic backing is relaxed by Jacobi iterations while
> its rest length shrinks, and any cell whose principal stress beats its
> strength breaks, so stress gathers at crack tips and the cracks run across the
> pull.

Source: [structural-fatigue/shader.frag](../src/shaders/presets/structural-fatigue/shader.frag).
Shown: the Crazed Varnish preset, which is the default settings, on the
Landscape sample, 20 seconds after a restart.

Presets: **Crazed Varnish** is a fine craquelure spreading over the picture
like aged varnish. **Minimal** is long, thin parallel cracks pulled open
across the frame. **Complex** is dense, fine crazing with small plates.
**Experimental** is a vertical load opening wide light cracks, the plates
visibly sliding apart.

Controls: Load (Load rate, Max load, Direction, Pulse, Pointer); Material
(Flaws, Edge weakness, Reach, Crack speed, Wear, Seed); Picture (Gap, Crack
width); Colour (Crack, Relief).

### Synthetic Weather

![Synthetic Weather](screenshots/synthetic-weather.webp)

Weather seen from above, over the picture read as a landscape: its light
places are high ground. Moist air blows across it, rises over the high ground
and cools into clouds, which drift downwind, cast soft shadows and let fall
rain, or snow where it is cold enough, and clear again as the air sinks beyond
the hills.

> Air is advected over the picture as terrain, cooling 9.8 degrees for every
> kilometre it is lifted, so water condenses into clouds over the bright high
> ground, releases latent heat and rains out, and the clouds clear on the lee
> side.

Source: [synthetic-weather/shader.frag](../src/shaders/presets/synthetic-weather/shader.frag).
Shown: the Orographic Clouds preset, which is the default settings, on the
Landscape sample, 8 seconds after a restart.

Presets: **Orographic Clouds** is clouds forming over the picture's high
ground and drifting with soft shadows. **Minimal** is a few small clouds
forming over the peaks and drifting slowly east, with the sky and valley left
clear. **Complex** is humid and swirling, with valley fog and an upper deck.
**Experimental** is a snow regime at −6 °C, with dark-shaded clouds and
settling snow.

Controls: Wind (Direction, Speed, Swirl, Pointer); Ground (Relief); Air
(Temperature, Humidity, Rain onset, Seed); Picture (Cloud density, Shadow,
Rain and snow); Colour (Cloud, Cloud shade).

## Transition

Effects that go from input A to input B as progress moves from 0 to 1.

### Dissolve

![Dissolve](screenshots/dissolve.webp)

Eats the picture away in ragged patches to reveal the second input, with a
glowing line along the edge of the patches, like paper burning.

> A dissolve compares a noise texture against a threshold that rises with
> progress; pixels just crossing the threshold form the edge, which I light
> up.

Source: [dissolve/shader.frag](../src/shaders/presets/dissolve/shader.frag).
Shown: progress at 0.5, from the Chart sample to the Shapes sample.

### Liquid

![Liquid](screenshots/liquid.webp)

Melts the picture into the second input: the first swims and stretches as it
fades, and the second settles into place out of the same movement.

> A liquid transition displaces both images with the same noise in opposite
> directions and cross-fades them, so one distorts away exactly as the other
> resolves.

Source: [liquid/shader.frag](../src/shaders/presets/liquid/shader.frag).
Shown: progress at 0.5, from the Chart sample to the Shapes sample.

### Morph

![Morph](screenshots/morph.webp)

Cross-fades from the picture to the second input while each one bends toward
the other, so shapes seem to flow from one picture into the next.

> A morph is a cross-fade with displacement, where the displacement map is
> built from the two images' own colours. Each image is offset in the opposite
> direction, so one distorts away exactly as the other resolves.

Source: [morph/shader.frag](../src/shaders/presets/morph/shader.frag).
Shown: the Molten preset with progress at 0.5, from the Chart sample to the
Shapes sample.

### Pixelate

![Pixelate](screenshots/pixelate.webp)

Breaks the picture into larger and larger squares, swaps to the second input
while the squares are at their biggest, and sharpens again.

> Pixelation is snapping the UVs to a grid: floor the coordinate to a cell and
> sample the cell's centre. I animate the cell size up and back down, and
> cross-fade at the peak, when neither image is recognisable.

Source: [pixelate/shader.frag](../src/shaders/presets/pixelate/shader.frag).
Shown: progress at 0.62, from the Chart sample to the Shapes sample.

### Reveal

![Reveal](screenshots/reveal.webp)

Wipes from the picture to the second input along a chosen direction, with both
pictures drifting slightly as it passes. Made to be driven by scroll position,
so a section uncovers itself as it enters view.

> A reveal is a threshold on a directional gradient: I project each pixel onto
> the wipe direction and compare it with progress, then offset both images at
> a slower rate for parallax.

Source: [reveal/shader.frag](../src/shaders/presets/reveal/shader.frag).
Shown: progress at 0.5, from the Chart sample to the Shapes sample.

### Shape Wipe

![Shape Wipe](screenshots/shape-wipe.webp)

The second picture fills a shape, such as a title, a logo or a model's
silhouette, and then grows out of it across the frame as a widening outline
of that shape, with a lit edge.

> A shape wipe thresholds a distance field that a jump flood builds on the GPU
> in about log2 of the frame size passes, so the wipe's edge is always a
> contour of the shape.

Source: [shape-wipe/shader.frag](../src/shaders/presets/shape-wipe/shader.frag).
Shown: progress at 0.12, from the Wordmark sample to the Landscape sample. The
mask is the Wordmark itself, which is how a new layer starts: its Mask input
reads the same picture as its Image input.

### Warp

![Warp](screenshots/warp.webp)

Sweeps from the picture to the second input. Where the sweep passes, the first
picture rushes toward the viewer and fades, and the second shrinks into place
behind it.

> A warp transition is a wipe whose edge also drives a zoom: one number per
> pixel scales the UVs of both images in opposite directions and cross-fades
> them, so the cut reads as movement and not as a line.

Source: [warp/shader.frag](../src/shaders/presets/warp/shader.frag).
Shown: progress at 0.5, from the Chart sample to the Shapes sample.

## Particles

A vertex shader that places points, where every other effect shades pixels.

### Particles

![Particles](screenshots/particles.webp)

Draws thousands of drifting points of light that gather to spell out the
bright parts of the second input, so a logo or a word forms out of dust as
progress rises.

> The particles are stateless: every frame the vertex shader recomputes each
> point's position from its index alone, using hashes for randomness, a few
> steps along curl noise for the drift, and rejection sampling of a texture to
> find a spot inside the logo.

Source: [particles/shader.vert](../src/shaders/presets/particles/shader.vert).
Shown: the Wordmark sample as input B, progress at 0.85.

## Feedback

An effect that reads its own output from the frame before.

### Trails

![Trails](screenshots/trails.webp)

Leaves a fading trail behind anything that moves, so motion smears into
streaks and echoes instead of vanishing from one frame to the next.

> Trails are a feedback loop: I blend each new frame with a faded copy of the
> pass's own previous output, so old frames decay instead of disappearing. The
> fade is raised to the power of the frame's length, which makes the trail's
> length a matter of time and not of frame rate.

Source: [trails/shader.frag](../src/shaders/presets/trails/shader.frag).
Shown: Particles feeding Trails while progress rises from 0.15 to 0.9.

## Stylize

Effects that redraw the picture in the manner of an older medium.

### CRT

![CRT](screenshots/crt.webp)

Makes the picture look as if it is shown on an old glass television: a
slightly bulging screen with rounded corners, glowing rows with dark gaps
between them, a fine pattern of red, green and blue phosphor, and dim corners.

> A CRT effect is a barrel distortion of the UVs, then scanlines and a
> phosphor mask. I draw each scanline as a Gaussian beam in linear light and
> keep its total energy constant, so the lines fade out in the highlights the
> way they do on a real tube.

Source: [crt/shader.frag](../src/shaders/presets/crt/shader.frag).
Shown: the Arcade cabinet preset, on the Shapes sample.

### Dither

![Dither](screenshots/dither.webp)

Reduces the picture to a few shades and fakes the missing ones with a pattern
of dots, the look of early computer graphics and one-colour print. The pattern
can be a fine checker, clusters of dots, plain noise or blue noise, which is
as even as a checker without its grid.

> Ordered dithering adds a threshold from a repeating matrix to each pixel
> before quantising, which trades colour depth for a spatial pattern the eye
> averages back out. The Bayer matrix is built from the bits of the pixel's
> position, so one function gives every size.

Source: [dither/shader.frag](../src/shaders/presets/dither/shader.frag).
Shown: default settings, on the Shapes sample.

### Halftone

![Halftone](screenshots/halftone.webp)

Redraws the picture as a grid of ink dots that are larger where it is dark and
smaller where it is light, the way newspapers print photographs with a single
ink. In CMYK mode it prints in colour the way magazines do, with four inks.

> Halftone maps brightness to dot size: I rotate the pixel grid, sample the
> image once per cell, and threshold the distance to the cell centre against a
> radius derived from luminance. CMYK repeats that per ink at the print angles
> and multiplies the inks together, because ink subtracts light.

Source: [halftone/shader.frag](../src/shaders/presets/halftone/shader.frag).
Shown: default settings, on the Shapes sample.

## Utility

Small nodes made for wiring in the graph view.

### Colour Ramp

![Colour Ramp](screenshots/color-ramp.webp)

Recolours a picture by brightness: dark areas take one colour, bright areas
another, and a third sits between them. It turns any grey picture, such as
noise or a mask, into a coloured one.

> A colour ramp is a lookup: luminance becomes a position along a gradient,
> and the gradient's colour at that position replaces the pixel. I blend the
> gradient in OKLab so it has no muddy stretch in the middle.

Source: [color-ramp/shader.frag](../src/shaders/presets/color-ramp/shader.frag).

### Combine Colour

![Combine Colour](screenshots/combine-color.webp)

Builds one picture from three: the first supplies the red channel, the second
the green and the third the blue. It is the partner of Separate Colour.

> Combining colour is three texture reads and one write: each input
> contributes a single channel of the output pixel.

Source: [combine-color/shader.frag](../src/shaders/presets/combine-color/shader.frag).
Shown: Separate Colour feeding Combine Colour, with red and blue swapped.

### Math

![Math](screenshots/math.webp)

Does arithmetic on a picture, channel by channel: add to it, multiply it,
raise it to a power and so on. The other number is a slider, or a second
picture when one is wired in.

> A math node treats a picture as numbers: the same arithmetic runs on every
> channel of every pixel, with the second operand coming from a uniform or
> another texture.

Source: [math/shader.frag](../src/shaders/presets/math/shader.frag).
Shown: the Deeper midtones preset, on the Shapes sample.

### Mix

![Mix](screenshots/mix.webp)

Combines two pictures into one: a plain crossfade, or one of the standard
blend formulas. A third picture can act as a mask that says where the second
picture shows.

> A mix node is one lerp: combine the two inputs with a blend formula, then
> fade from the first input to that result by a factor that comes from a
> slider or from a mask texture.

Source: [mix/shader.frag](../src/shaders/presets/mix/shader.frag).
Shown: the Chart sample mixed with the Shapes sample.

### Noise Texture

![Noise Texture](screenshots/noise-texture.webp)

Makes a grey, cloud-like pattern that drifts slowly. It makes its own picture,
and is most useful wired into another node: as a mask for Mix, or through
Colour Ramp for colour.

> A noise texture is fractal noise read at a position that has itself been
> offset by noise, a trick called domain warping, which turns even blobs into
> flowing shapes.

Source: [noise-texture/shader.frag](../src/shaders/presets/noise-texture/shader.frag).

### Separate Colour

![Separate Colour](screenshots/separate-color.webp)

Splits a picture into its red, green and blue channels. Each one comes out as
a grey picture on an output of its own, ready to be changed separately and put
back together with Combine Colour.

> Separating colour is reading one component of the pixel and writing it to
> all three channels; the node runs once per wired output with a uniform that
> says which component.

Source: [separate-color/shader.frag](../src/shaders/presets/separate-color/shader.frag).

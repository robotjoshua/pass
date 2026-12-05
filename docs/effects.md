# The effects of PASS

PASS ships with 52 effects. Each one is a single shader, commented line by
line, in its own folder under [src/shaders/presets/](../src/shaders/presets/).
The description and the interview line under each picture are read from the
header comment at the top of that shader, which is also what the app's Info
tab shows.

Every picture here was drawn by PASS's own renderer at 960 by 540 pixels, on
the sample pictures that come with it. Unless a note says otherwise, it is the
effect alone, with its default settings, on the Chart sample.

Seventeen of them are visuals: effects in the Biological, Mathematical,
Optical, Fluid Systems and Image & Environment categories that draw a whole
picture of their own, from nothing but the shader. Each visual has four
presets: one named for its look, which is its default settings, then Minimal,
Complex and Experimental, which are the same shader with other values. That
makes 68 configurations from 17 shaders. Where a visual has something random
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
| Human Portrait         | 3.6     | 3.6     | 2.2         |
| Ink Diffusion          | 1.3     | 1.5     | 1.1         |
| Liquid Interference    | 1.1     | 1.1     | 0.9         |
| Microscopic Organisms  | 2.0     | 1.3     | 1.1         |
| Neon Cityscape         | 2.7     | 2.5     | 1.0         |
| Optical Geometry       | 1.9     | 2.0     | 1.4         |
| Orbital Patterns       | 0.6     | 0.8     | 0.5         |
| Radiolaria             | 2.2     | 3.6     | 1.5         |
| River Systems          | 3.0     | 3.0     | 1.8         |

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

A building, a face and a city, built in the shader and then photographed, printed or broadcast.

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

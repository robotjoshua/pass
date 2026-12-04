# The effects of PASS

PASS ships with 35 effects. Each one is a single shader, commented line by
line, in its own folder under [src/shaders/presets/](../src/shaders/presets/).
The description and the interview line under each picture are read from the
header comment at the top of that shader, which is also what the app's Info
tab shows.

Every picture here was drawn by PASS's own renderer at 960 by 540 pixels, on
the sample pictures that come with it. Unless a note says otherwise, it is the
effect alone, with its default settings, on the Chart sample.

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

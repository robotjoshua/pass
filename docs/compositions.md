# Compositions

A composition is a small stack of library effects, art-directed so that the
layers act on each other rather than sit on top of each other. A layer reads
what one before it computed: a field such as Nutrients, Depth or Density, its
picture as food or terrain, or its motion as something to remember. Open one
from the Stack menu with Compositions…; it replaces the stack like opening a
saved one, and asks first if the stack has unsaved changes.

They live in [src/presets/compositions.ts](../src/presets/compositions.ts),
are built by [src/presets/composition-stack.ts](../src/presets/composition-stack.ts),
and every one is built, rendered and checked by the validation suite
(`npm run validate`), which also draws the pictures here: 960 by 540 pixels,
8 seconds after the composition opens.

## Nutrient Cycle

![Nutrient Cycle](screenshots/compositions/nutrient-cycle.webp)

Herds graze the picture and leave nutrients behind; a slime mould reads that
field and threads its veins between the richest ground.

Layers: **Pixel Ecology** (Grazing Herds), then **Mycelium Intelligence**
(Pale Veins on Soil). Input A holds the Landscape sample.

## Heat over the Network

![Heat over the Network](screenshots/compositions/heat-over-the-network.webp)

A slime mould's bright veins become burners; the air above them rises in
plumes that the schlieren optics make visible.

Layers: **Mycelium Intelligence** (Minimal), then **Invisible Atmosphere**
(Heat over the Scene). Input A holds the Landscape sample.

## Sand as Food

![Sand as Food](screenshots/compositions/sand-as-food.webp)

A ringing plate sorts sand into a Chladni figure; the sand's density, wired in
as food, draws a slime mould along the nodal lines.

Layers: **Acoustic Matter** (Minimal), then **Mycelium Intelligence**
(Experimental), its Image input wired to layer 1's Density output. Input A
holds the Landscape sample.

## Excavated Focus

![Excavated Focus](screenshots/compositions/excavated-focus.webp)

A dig cuts terraces through dust into the picture's past; the dig's depth map,
handed on, sets a lens's focus, so the deep strata blur.

Layers: **Digital Archaeology** (Open Trench), then **Focus Blur** (Portrait
lens). Input A holds the Landscape sample.

## Lensed Interference

![Lensed Interference](screenshots/compositions/lensed-interference.webp)

A beam diffracts through four slits; a black hole and its companions lens the
fringes into rings and arcs.

Layers: **Quantum Interference** (Complex), then **Gravitational Canvas**
(Black Hole and Companions). Input A holds the Landscape sample.

## Fossil Attractor

![Fossil Attractor](screenshots/compositions/fossil-attractor.webp)

The Lorenz attractor turns in silver strands; its motion is pressed into
limestone as trackways that weather slowly.

Layers: **Attractor Engine** (Lorenz Butterfly), then **Temporal Fossils**
(Limestone Trackways). Input A holds the Landscape sample.

## Shattered Filings

![Shattered Filings](screenshots/compositions/shattered-filings.webp)

Iron filings gather on a magnetised word; the frame cracks into shards, each
holding a moment of the filings settling.

Layers: **Magnetic Typography** (Iron Filings), then **Chronological
Fracture** (Broken Plate). Input A holds the word FIELD as text.

## Spectral Domains

![Spectral Domains](screenshots/compositions/spectral-domains.webp)

Magnetic domains coarsen across the picture; crown glass splits the light at
every domain wall into a faint true spectrum.

Layers: **Phase Transition** (Magnetic Domains), then **Spectral Anatomy**
(Minimal). Input A holds the Shapes sample.

## Frost under Water

![Frost under Water](screenshots/compositions/frost-under-water.webp)

Frost ferns grow and crumble on the floor of a pool; the moving surface above
lenses them and draws caustics across the crystals.

Layers: **Entropy Garden** (Frost Ferns), then **Photonic Fluid** (Pool in
Sunlight). Input A holds the Landscape sample.

## Margins Remembered

![Margins Remembered](screenshots/compositions/margins-remembered.webp)

Colonies of Life live in the empty space around the forms; what they do is
remembered, then fades to sepia and paper.

Layers: **Negative Life** (Complex), then **Memory Decay** (Fading
Recollection). Input A holds the Shapes sample.

## Resonant Strata

![Resonant Strata](screenshots/compositions/resonant-strata.webp)

Coupled oscillators ring out as engraved contours; each moment of them is laid
down as a stratum that folds and compacts.

Layers: **Visual Resonance** (Experimental), then **Digital Sediment**
(Sandstone Strata). Input A holds the Landscape sample.

## Sand on a Cracked Plate

![Sand on a Cracked Plate](screenshots/compositions/sand-on-a-cracked-plate.webp)

Varnish crazes under load; the cracked picture's colours become sand that a
ringing plate gathers into a figure.

Layers: **Structural Fatigue** (Crazed Varnish), then **Acoustic Matter**
(Sand on a Ringing Plate). Input A holds the Landscape sample.

## Weather over Sand

![Weather over Sand](screenshots/compositions/weather-over-sand.webp)

The picture crumbles into heaps of sand; the heaps are terrain, and clouds
form over them and cast their shadows.

Layers: **Granular World** (Sand Painting Crumbling), then **Synthetic
Weather** (Orographic Clouds). Input A holds the Landscape sample.

## Observed Slice

![Observed Slice](screenshots/compositions/observed-slice.webp)

A plaster cube morphs as a hyperplane sweeps through a tesseract; a camera
films its own monitor, each screen a moment further back.

Layers: **Dimensional Slicing** (Tesseract Frame), then **Recursive Observer**
(Minimal). Input A holds the Landscape sample.

## Parasite on a Quasicrystal

![Parasite on a Quasicrystal](screenshots/compositions/parasite-on-a-quasicrystal.webp)

The picture is laid as a Penrose mosaic; a parasite colonises the tile joints,
which are the strongest edges it can find.

Layers: **Aperiodic Reality** (Penrose Mosaic), then **Optical Parasite**
(Edge Colonies). Input A holds the Landscape sample.

## Remembered Tissue

![Remembered Tissue](screenshots/compositions/remembered-tissue.webp)

Tissue grows from the picture's tones in spots and labyrinths; a memory of it
holds the centre and lets the rest blur and fade.

Layers: **Cellular Metamorphosis** (Tissue from Tone), then **Memory Decay**
(Fading Recollection). Input A holds the Shapes sample.

## Negative Type

![Negative Type](screenshots/compositions/negative-type.webp)

A plotter drawing of a city is drawn again with ink and paper swapped and
shown only through a word in input B, so the lettering reads as a negative
cut into it.

Layers: **Hidden Line** (Plotter), then **Hidden Line** with ink and paper
swapped, masked by input B with its black and white points at 0.45 and 0.55
for a clean edge. Input B holds the text PASS.

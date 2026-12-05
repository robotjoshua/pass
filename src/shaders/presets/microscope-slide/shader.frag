/**
 * @name Microscope Slide
 * @what Paints a living drop of pond water under a brightfield microscope:
 *       pale amoebae flow and reach toward their neighbours, slipper-shaped
 *       ciliates swim with beating hairs and flinch when crowded, green
 *       euglenas squirm and whip a single flagellum, glassy boat-shaped
 *       diatoms glide back and forth, clumps of bacteria jiggle, and specks
 *       of debris drift in a slow current, some of it soft with shallow focus.
 * @how  Each organism is a shape measured as a signed distance (how far a
 *       pixel is outside its edge), built from its own random seed, path and
 *       pulse: a noise-bent outline for amoebae, a stretched ellipse with a
 *       groove and waving cilia for ciliates, a tapered spindle with a
 *       travelling bulge, red eyespot and wave-shaped flagellum for euglenas,
 *       the overlap of two circles ribbed with fine lines and golden plates
 *       for diatoms, and a grid of jiggling rods for bacteria. The lamp's
 *       light is dimmed through each body by its thickness, its membrane is
 *       drawn as a dark line tinted like a soap film, and light scattered
 *       just inside the edge, a bright halo just outside it and a soft
 *       fluorescent glow are added back. Edges and detail soften with each
 *       organism's distance from the focal plane, fine patterns fade to their
 *       average when they are smaller than a few pixels so nothing flickers,
 *       and the whole view wobbles slightly with a noise current.
 * @interview It is a brightfield microscope image built from signed distance
 *            shapes: each organism is an outline bent by noise and its own
 *            clock, and the lamp light passing through it is dimmed by its
 *            thickness, darkened at its membrane and blurred by its distance
 *            from the focal plane.
 */
// Written with Claude from: "Create a procedural shader simulating a living microscopic ecosystem. Multiple translucent microorganisms drift, rotate, contract, and interact within a fluid medium. Include amoeboid forms, ciliated protozoa, bacterial clusters, and intricate cellular membranes. Use organic deformation, layered procedural noise, subsurface scattering approximations, iridescent refraction, and soft fluorescence. Each organism should exhibit independent, biologically inspired movement. Incorporate shallow depth of field, suspended particles, and subtle fluid currents. Prioritize photorealistic microscopy, seamless animation, and GPU-efficient rendering. Avoid repetitive patterns and artificial-looking geometry."
// Changed with Claude: "lets add some more organisms. more realistic"

#include "noise.glsl"
#include "color.glsl"

// How many organisms share the slide. They take turns being amoeba, ciliate,
// bacterial clump, diatom and euglena.
uniform int uOrganismCount; // @ui label="Organisms" group="Life" min=1 max=14 default=10

// How large everything looks, like turning the objective of the microscope.
uniform float uMagnification; // @ui label="Magnification" group="Life" min=0.5 max=2 step=0.01 default=1

// How fast everything lives: swimming, flowing, beating and pulsing.
uniform float uLifeSpeed; // @ui label="Speed" group="Life" min=0 max=3 step=0.01 default=1

// Which slide you are looking at: each whole number deals out new organisms.
uniform float uVariation; // @ui label="Slide" group="Life" min=0 max=100 step=1 default=7

// How strongly the water flows across the slide and wobbles the view.
uniform float uCurrentStrength; // @ui label="Current" group="Fluid" min=0 max=1 step=0.01 default=0.3

// How much floating debris there is.
uniform float uParticleDensity; // @ui label="Particles" group="Fluid" min=0 max=1 step=0.01 default=0.4

// Which depth of the drop is sharp: 0 is the top, 1 the bottom.
uniform float uFocusDepth; // @ui label="Focus" group="Optics" min=0 max=1 step=0.01 default=0.5

// How quickly things blur away from the focal plane. 0 keeps all sharp.
uniform float uDepthOfField; // @ui label="Shallow focus" group="Optics" min=0 max=1 step=0.01 default=0.5

// The colour of the microscope lamp behind the slide.
uniform vec3 uLampColor; // @ui label="Lamp" group="Optics" default=#ebe3cf

// How much light glows just inside each cell's edge, as in a soft translucent body.
uniform float uScatterAmount; // @ui label="Inner glow" group="Light" min=0 max=1 step=0.01 default=0.4

// How strongly membranes and halos show rainbow colours, like a soap film.
// Kept low by default, as a real brightfield view shows only a hint of it.
uniform float uIridescence; // @ui label="Iridescence" group="Light" min=0 max=1 step=0.01 default=0.15

// How brightly nuclei and algae glow, as if lightly stained with a dye.
uniform float uFluorescence; // @ui label="Fluorescence" group="Light" min=0 max=1 step=0.01 default=0.1

// The colour of that glow.
uniform vec3 uFluorescenceColor; // @ui label="Glow colour" group="Light" default=#7dffb4

#if PASS_QUALITY == 1
// High: three depths of floating debris.
const int PARTICLE_LAYERS = 3;
#else
// Low: two depths of debris, for fewer hashes per pixel.
const int PARTICLE_LAYERS = 2;
#endif

// The most organisms the slide can hold; the Organisms control picks how many.
const int MAX_ORGANISMS = 14;

// How many kinds of organism there are: amoeba, ciliate, bacteria, diatom, euglena.
const int KIND_COUNT = 5;

// A full turn in radians.
const float TAU = 6.28318530718;

// How far beyond the frame an organism travels before it wraps to the other
// side, in frame heights. Larger than the largest organism, so the jump is
// never seen.
const float WRAP_MARGIN = 0.5;

// The thickness of a cell membrane in frame heights: about one and a half
// pixels of a 900-pixel-tall frame.
const float MEMBRANE_WIDTH = 0.0016;

// How much light a membrane lets through: a dark, slightly warm grey.
const vec3 MEMBRANE_SHADE = vec3(0.36, 0.34, 0.31);

// How much light cytoplasm granules let through: a dusty brown-grey.
const vec3 GRANULE_TINT = vec3(0.58, 0.54, 0.46);

// How much light green algae and chloroplasts let through.
const vec3 CHLOROPLAST_TINT = vec3(0.50, 0.78, 0.40);

// How much light a diatom's golden-brown chloroplast plates let through.
const vec3 DIATOM_PLASTID_TINT = vec3(0.82, 0.64, 0.32);

// How much light a euglena's eyespot lets through: an orange-red pigment.
const vec3 EYESPOT_TINT = vec3(0.95, 0.42, 0.22);

// How bright the halo just outside an edge is, as a share of the lamp.
// Brightfield microscopes show this pale ring around anything that bends light.
const float HALO_BRIGHTNESS = 0.1;

// Which way the water flows: mostly right, a little up.
const vec2 CURRENT_DIRECTION = vec2(0.92, 0.38);

// How many hairs a ciliate has around its outline.
const float CILIA_COUNT = 96.0;

// A random number 0-1 for an organism's seed and a "salt" that picks which
// of its properties it decides.
float random(float seed, float salt) {
  // The shared hash reads the exact bits of the seed, so the same seed gives
  // the same number every frame, but a seed one rounding step out gives a
  // completely different one. Every seed and salt is therefore a number the
  // GPU holds exactly (see organismSeed), so no rounding can creep in.
  return hash(vec2(seed, salt));
}

// An organism's seed, from the slide number and its place in the list. The
// hash reads its exact bits, so it must come out the same however the GPU
// works it out: a GPU may fuse the multiply and the add into one step, or
// round them separately, and the two disagree in the last bit for most
// numbers, which made organisms jump to a new random place on some frames.
// Whole numbers and eighths this small are held exactly, so nothing is
// rounded and every way gives the same bits. The slide's whole number times
// 16, plus 1.625 (13 eighths) per organism, never gives two organisms the
// same seed, and its eighths keep two bacterial clumps from sharing a grid.
float organismSeed(int slide, int index) {
  // Exact whole and eighth numbers in, exact seed out.
  return float(slide) * 16.0 + float(index) * 1.625;
}

// Turn a vector around by an angle in radians, anticlockwise.
vec2 turn(vec2 vector, float angle) {
  // The cosine and sine of the angle are the rotation's two ingredients.
  float cosine = cos(angle);
  float sine = sin(angle);
  // The standard rotation of a 2D vector.
  return vec2(cosine * vector.x - sine * vector.y, sine * vector.x + cosine * vector.y);
}

// A bell curve: 1 at 0, falling smoothly to nothing either side.
float bell(float value) {
  // exp of minus the square is the Gaussian shape.
  return exp(-value * value);
}

// Signed distance to an ellipse with these half-sizes, approximated by
// dividing how far the stretched point is from 1 by how steeply that changes.
float ellipseDistance(vec2 point, vec2 radii) {
  // 1 on the outline, less inside, more outside.
  float stretched = length(point / radii);
  // How fast that number changes across the outline here.
  float steepness = length(point / (radii * radii));
  // Turn the stretched number into a distance in frame heights.
  return stretched * (stretched - 1.0) / max(steepness, 1e-5);
}

// How cleanly a pattern whose features are `size` across (in frame heights)
// can be drawn: 0 when they are under two pixels, where moving detail would
// flicker as it slips between pixels, rising to 1 from four pixels up.
float resolvable(float size) {
  // The height of one pixel in frame heights.
  float pixel = 1.0 / uResolution.y;
  // Fade in between two and four pixels.
  return smoothstep(2.0 * pixel, 4.0 * pixel, size);
}

// Grainy cytoplasm: two sizes of smooth noise, so granules are not all alike.
float granules(vec2 position, float seed) {
  // Coarse grains, about a hundredth of the frame across.
  float coarse = valueNoise(position * 90.0 + seed);
#if PASS_QUALITY == 1
  // Fine grains, two and a half times smaller.
  float fine = valueNoise(position * 230.0 - seed);
  // Blend the two sizes, with the fine ones a little stronger, but only where
  // the fine grains are big enough on screen to draw; smaller, the coarse ones
  // stand alone, as at low quality.
  return mix(coarse, coarse * 0.45 + fine * 0.55, resolvable(uMagnification / 230.0));
#else
  // Low quality keeps only the coarse grains.
  return coarse;
#endif
}

// Shade one translucent cell into the running light.
// distanceToEdge: how far outside its edge this pixel is, negative inside.
// size: roughly its radius, which sets how thick its middle is.
// softness: how blurred its edge is by focus. clarity: 1 sharp, toward 0 blurred.
// absorption: how strongly each colour is soaked up through its thickest part.
// film: a number that picks the soap-film colour of its membrane here.
// glowShare: how strongly it fluoresces.
void shadeCell(float distanceToEdge, float size, float softness, float clarity, vec3 absorption,
               float film, float glowShare, inout vec3 transmission, inout vec3 lampGain,
               inout vec3 emission) {
  // 1 inside the cell, 0 outside, with an edge as soft as the focus.
  float inside = 1.0 - smoothstep(-softness, softness, distanceToEdge);

  // Thickness: 0 at the edge, rising to 1 in the middle with a domed profile,
  // because a soft cell is a rounded blob, not a flat disc.
  float thickness = sqrt(clamp(-distanceToEdge / size, 0.0, 1.0));

  // Light fades exponentially with how much body it passes through
  // (Beer-Lambert absorption), so the middle is more strongly tinted.
  vec3 body = exp(-absorption * thickness);

  // Dim the lamp's light by the body where the pixel is inside.
  transmission *= mix(vec3(1.0), body, inside);

  // The membrane line widens as the cell drifts out of focus.
  float membraneWidth = MEMBRANE_WIDTH * uMagnification + softness;

  // The outer membrane: a thin dark line right on the edge.
  float outerLine = bell(distanceToEdge / membraneWidth);

  // A fainter inner line just inside it, which reads as a double membrane.
  float innerLine = bell((distanceToEdge + membraneWidth * 2.6) / membraneWidth);

  // Soap-film colour: three cosine waves offset by a third of a turn give a
  // rainbow that changes with the film number, as a thin layer does.
  vec3 filmColour = 0.5 + 0.5 * cos(TAU * (film + vec3(0.0, 0.33, 0.67)));

  // The membrane stays dark grey; Iridescence shifts its hue toward the film
  // colour without making it lighter.
  vec3 membraneTint = MEMBRANE_SHADE * mix(vec3(1.0), 0.6 + 0.8 * filmColour, uIridescence);

  // Sharp membranes read crisp and dark; blurred ones spread and fade.
  float membrane = (outerLine + innerLine * 0.45) * mix(0.35, 0.95, clarity);

  // Darken the light where the membrane is.
  transmission *= mix(vec3(1.0), membraneTint, min(membrane, 1.0));

  // The halo is a little wider for big cells and for blurred ones, and never
  // narrower than about two pixels.
  float haloWidth = max(size * 0.08, 0.002) + softness * 2.0;

  // A bright ring just outside the edge, fading outward.
  float halo = (1.0 - inside) * exp(-max(distanceToEdge, 0.0) / haloWidth);

  // Add the halo, tinted a little by the film colour so it shimmers.
  lampGain += halo * HALO_BRIGHTNESS * mix(vec3(1.0), 0.5 + filmColour, uIridescence * 0.5);

  // Subsurface scattering, approximated: light that enters near the edge
  // bounces around inside and comes out nearby, so the rim glows.
  float rim = inside * exp(-max(-distanceToEdge, 0.0) / (size * 0.3 + softness));

  // That glow takes on a light version of the body's own colour.
  lampGain += rim * uScatterAmount * 0.3 * exp(-absorption * 0.3);

  // A soft fluorescent bloom that also spills a little past the edge.
  float bloom = exp(-max(distanceToEdge, 0.0) / (size * 0.4 + softness * 3.0));

  // Add the fluorescence as light of its own, independent of the lamp.
  emission += toLinear(uFluorescenceColor) * uFluorescence * glowShare * (inside * 0.35 + bloom * 0.15);
}

// A clear water bubble that fills slowly then squeezes empty: a contractile
// vacuole, which pumps water out of the cell.
// offset: from its centre to the pixel. largest: its full radius.
// phase: where it is in its cycle, 0-1. canals: 1 shows the feeding canals.
void drawVacuole(vec2 offset, float largest, float phase, float canals, float softness,
                 float clarity, inout vec3 transmission, inout vec3 lampGain) {
  // Fill over most of the cycle, then empty quickly near the end.
  float fill = smoothstep(0.0, 0.85, phase) * (1.0 - smoothstep(0.88, 0.96, phase));

  // Never shrink fully to nothing: a small bubble always remains.
  float radius = largest * (0.15 + 0.85 * fill);

  // How far this pixel is from the bubble's centre.
  float reach = length(offset);

  // Signed distance to the bubble's edge.
  float distanceToEdge = reach - radius;

  // 1 inside the bubble, softened by focus.
  float inside = 1.0 - smoothstep(-softness, softness, distanceToEdge);

  // Its thin outline.
  float ring = bell(distanceToEdge / (MEMBRANE_WIDTH * uMagnification + softness));

  // Clear water is brighter than the grainy cytoplasm around it.
  lampGain += inside * 0.07;

  // Draw the outline.
  transmission *= 1.0 - ring * 0.4 * clarity;

  // Seven radiating canals around the bubble, thin spokes from its angle.
  float spokes = smoothstep(0.85, 1.0, cos(atan(offset.y, offset.x) * 7.0));

  // The canals start at the bubble's edge and fade out further away.
  float spokeLength = smoothstep(radius, radius + softness + 0.002, reach) *
                      (1.0 - smoothstep(largest * 1.1, largest * 2.4, reach));

  // They swell while the bubble is small, as they refill it.
  float canal = spokes * spokeLength * (1.0 - fill) * canals;

  // Canals are clear and faintly outlined.
  lampGain += canal * 0.05;
  // A slight darkening gives them a visible edge.
  transmission *= 1.0 - canal * 0.15 * clarity;
}

// An amoeba: a pale blob whose outline flows into lobes (pseudopods), with
// one reaching toward its nearest neighbours.
void drawAmoeba(vec2 local, float size, float seed, float time, float softness, float clarity,
                vec2 reach, inout vec3 transmission, inout vec3 lampGain, inout vec3 emission) {
  // How far this pixel is from the amoeba's middle, and in which direction.
  float radius = length(local);
  vec2 direction = local / max(radius, 1e-5);

  // Big slow lobes: noise read around a circle, so the outline wraps with no
  // seam, sliding through the noise with time so lobes grow and retract.
  float lobes = valueNoise(direction * 1.7 + vec2(time * 0.11, seed * 3.1));

  // Smaller ripples on top, moving the other way.
  float ripples = valueNoise(direction * 3.4 + vec2(seed * 5.3, -time * 0.19));

  // The outline's radius in this direction. Squaring the lobes turns even
  // bumps into a few long pseudopods.
  float edge = size * (0.6 + 0.95 * lobes * lobes + 0.28 * ripples);

  // How strongly neighbours attract it, at most 1.
  float reachStrength = min(length(reach), 1.0);

  // How closely this direction points at them, 0 if away.
  float toward = max(dot(direction, reach / max(length(reach), 1e-5)), 0.0);

  // Push out a narrow pseudopod toward them that slowly stretches and draws back.
  edge += size * 0.75 * reachStrength * pow(toward, 10.0) * (0.6 + 0.4 * sin(time * 0.3 + seed));

  // A fine ruffle along the membrane.
  edge += size * 0.012 * valueNoise(direction * 12.0 + vec2(time * 0.7, seed));

  // Signed distance to the outline. The 0.8 corrects for the outline being
  // steeper than a circle, so the membrane line keeps an even width.
  float distanceToEdge = (radius - edge) * 0.8;

  // The film colour follows the lobes and drifts slowly.
  float film = lobes * 1.4 + ripples * 0.6 + time * 0.04;

  // Shade the body: nearly colourless, slightly warm grey.
  shadeCell(distanceToEdge, size, softness, clarity, vec3(0.42, 0.36, 0.3), film, 0.25,
            transmission, lampGain, emission);

  // The grainy inner cytoplasm, leaving a clear band just inside the membrane.
  float endoplasm = 1.0 - smoothstep(-size * 0.2, -size * 0.07, distanceToEdge);

  // Cytoplasm streams: the granules circle, faster near the middle.
  vec2 streamed = turn(local, time * 0.1 * (1.0 - clamp(radius / edge, 0.0, 1.0))) / uMagnification;

  // Dark specks where the granule noise is high; when out of focus, or too
  // small on screen to draw, they blur into an even haze instead.
  float speck = mix(endoplasm * 0.25, smoothstep(0.52, 0.8, granules(streamed, seed)) * endoplasm,
                    clarity * resolvable(uMagnification / 90.0));

  // Darken the light by the granules.
  transmission *= mix(vec3(1.0), GRANULE_TINT, speck * 0.6);

  // The nucleus wanders slowly around the middle.
  vec2 nucleusCentre = size * 0.22 * vec2(sin(time * 0.13 + seed), cos(time * 0.1 + seed * 2.0));

  // Shade the nucleus as a smaller cell inside, glowing most under fluorescence.
  shadeCell(length(local - nucleusCentre) - size * 0.19, size * 0.19, softness, clarity,
            vec3(0.35, 0.35, 0.26), film + 0.4, 0.9, transmission, lampGain, emission);

  // A small dense nucleolus, slightly off the nucleus's centre.
  float nucleolus = 1.0 - smoothstep(-softness, softness, length(local - nucleusCentre - size * 0.04) - size * 0.05);

  // Darken it, and only when sharp enough to resolve.
  transmission *= mix(vec3(1.0), vec3(0.6, 0.58, 0.52), nucleolus * clarity);

  // A food vacuole: a swallowed yellow-brown morsel carried around by streaming.
  vec2 foodCentre = turn(vec2(size * 0.38, 0.0), seed * 2.0 + time * 0.05);

  // Shade it with a strong yellow-brown absorption.
  shadeCell(length(local - foodCentre) - size * 0.13, size * 0.13, softness, clarity,
            vec3(0.45, 0.8, 1.5), film + 0.8, 0.5, transmission, lampGain, emission);

  // The contractile vacuole sits on the far side and creeps the other way.
  vec2 vacuoleCentre = turn(vec2(size * 0.4, 0.0), seed * 5.0 - time * 0.03);

  // Pump water out on a cycle of about twelve seconds.
  drawVacuole(local - vacuoleCentre, size * 0.16, fract(time * 0.08 + seed), 0.0, softness, clarity,
              transmission, lampGain);
}

// A ciliate: a slipper-shaped swimmer covered in beating hairs, with an
// oral groove, a large nucleus and two pulsing vacuoles.
void drawCiliate(vec2 local, float size, float seed, float time, float softness, float clarity,
                 float crowding, inout vec3 transmission, inout vec3 lampGain, inout vec3 emission) {
  // Now and then the body twitches shorter: a quick contraction every ~14 seconds.
  float twitch = smoothstep(0.9, 1.0, sin(time * 0.45 + seed * 4.0));

  // When another organism is close it also flinches, as a real ciliate backs
  // away from an obstacle.
  float squeeze = max(twitch, crowding * 0.6);

  // Contracting makes it shorter and a little fatter, keeping its volume.
  float bodyLength = size * 1.5 * (1.0 - 0.2 * squeeze);
  float bodyWidth = size * 0.52 * (1.0 + 0.18 * squeeze);

  // Where along the body this pixel is: -1 at the tail, 1 at the front.
  float along = clamp(local.x / bodyLength, -1.2, 1.2);

  // Flex the body gently side to side as it swims, more toward the ends.
  vec2 bent = local;
  bent.y -= size * 0.1 * sin(time * 1.4 + seed) * along * along;

  // Taper: the front is broader than the tail, giving the slipper shape.
  float taper = 1.0 + 0.16 * clamp(along, -1.0, 1.0);

  // The ellipse's half-length and half-width here.
  vec2 radii = vec2(bodyLength, bodyWidth * taper);

  // Signed distance to the slipper's outline.
  float distanceToEdge = ellipseDistance(bent, radii);

  // It rolls as it swims, so the oral groove swings from one side to the other.
  float roll = sin(time * 0.9 + seed * 3.0);

  // The groove: a dent a little in front of the middle, on the side facing us.
  float groove = size * 0.1 * bell((along - 0.15) / 0.3) * smoothstep(0.0, bodyWidth * 0.9, bent.y * roll);

  // Push the outline inward along the groove.
  distanceToEdge += groove;

  // Some ciliates carry green algae inside; this one has its own amount.
  float greenness = random(seed, 12.0);

  // Pale grey body, turning green the more algae it carries.
  vec3 absorption = mix(vec3(0.38, 0.32, 0.27), vec3(0.6, 0.25, 0.65), greenness);

  // The film colour runs around the outline and drifts.
  float film = atan(bent.y, bent.x) * 0.25 + along * 0.6 + time * 0.06;

  // Shade the body.
  shadeCell(distanceToEdge, bodyWidth, softness, clarity, absorption, film, 0.2,
            transmission, lampGain, emission);

  // The angle around the ellipse, which numbers the hairs.
  float around = atan(bent.y / radii.y, bent.x / radii.x);

  // How long the hairs are.
  float ciliaLength = size * 0.15;

  // The band just outside the membrane where hairs are, fading toward their tips.
  float band = smoothstep(-softness, 0.0, distanceToEdge) * (1.0 - smoothstep(0.0, ciliaLength, distanceToEdge));

  // Each hair beats a little after its neighbour, so waves run around the
  // body (a metachronal wave).
  float beat = sin(around * 9.0 - time * 8.0 + seed);

  // Which hair this pixel is on, bent sideways more toward the tip by the beat.
  float hairPosition = around * CILIA_COUNT / TAU + (distanceToEdge / ciliaLength) * 1.3 * beat;

  // A thin line at the middle of each hair's slot.
  float hair = smoothstep(0.7, 1.0, cos(TAU * hairPosition));

  // How far apart the hairs are along the outline: the ellipse's perimeter,
  // roughly a circle of the radii's average size, shared among the hairs.
  float hairSpacing = TAU * length(radii) * 0.7071 / CILIA_COUNT;

  // Hairs closer than a few pixels would flicker as they beat, so they fade
  // to an even fringe: 0.1 is how much of each slot a hair darkens on average.
  hair = mix(0.1, hair, resolvable(hairSpacing));

  // Hairs are too fine to see at all once out of focus.
  transmission *= 1.0 - hair * band * 0.45 * clarity * clarity;

  // The grainy inner cytoplasm, clear just under the membrane.
  float endoplasm = 1.0 - smoothstep(-bodyWidth * 0.3, -bodyWidth * 0.1, distanceToEdge);

  // Cytoplasm slowly circles inside the body.
  vec2 streamed = turn(bent, time * 0.07) / uMagnification;

  // Granule specks, blurring into haze when out of focus or too small to draw.
  float speck = mix(endoplasm * 0.25, smoothstep(0.55, 0.8, granules(streamed, seed)) * endoplasm,
                    clarity * resolvable(uMagnification / 90.0));

  // Darken the light by the granules.
  transmission *= mix(vec3(1.0), GRANULE_TINT, speck * 0.5);

  // Green algae: larger blobs where a coarser noise is high. Blobs too small
  // to draw become an even green, 0.2 being about the share they cover.
  float algae = mix(0.2, smoothstep(0.6, 0.78, valueNoise(streamed * 130.0 + seed * 3.0)),
                    resolvable(uMagnification / 130.0)) * endoplasm * greenness;

  // Tint the light green through them.
  transmission *= mix(vec3(1.0), CHLOROPLAST_TINT, mix(0.3, 0.9, clarity) * algae);

  // Algae fluoresce softly.
  emission += toLinear(uFluorescenceColor) * uFluorescence * algae * 0.35;

  // The large nucleus: a smaller ellipse just behind the middle.
  vec2 nucleusOffset = bent - vec2(bodyLength * 0.05, -bodyWidth * 0.1);

  // Shade the nucleus, which glows most under fluorescence.
  shadeCell(ellipseDistance(nucleusOffset, vec2(size * 0.3, size * 0.16)), size * 0.16,
            softness, clarity, vec3(0.32, 0.3, 0.34), film + 0.5, 0.9, transmission, lampGain, emission);

  // A star-shaped vacuole near the front, pumping on an eight-second cycle.
  drawVacuole(bent - vec2(bodyLength * 0.55, bodyWidth * 0.15), size * 0.11, fract(time * 0.12 + seed),
              1.0, softness, clarity, transmission, lampGain);

  // Its twin near the tail, half a cycle behind.
  drawVacuole(bent - vec2(-bodyLength * 0.55, bodyWidth * 0.15), size * 0.11, fract(time * 0.12 + seed + 0.5),
              1.0, softness, clarity, transmission, lampGain);
}

// A clump of bacteria: round or rod-shaped cells scattered in a lumpy patch
// of slime, each jiggling on its own.
void drawBacteria(vec2 local, float size, float seed, float time, float softness, float clarity,
                  inout vec3 transmission, inout vec3 lampGain, inout vec3 emission) {
  // Cells sit roughly on a grid this far apart.
  float spacing = size * 0.24;

  // Each cell's radius, a third of the spacing.
  float cellRadius = spacing * 0.32;

  // 0 makes round cocci, 1 makes long rods; each clump picks its own.
  float rodness = random(seed, 11.0);

  // The pixel's place on the grid.
  vec2 grid = local / spacing;

  // The grid square it is in.
  vec2 base = floor(grid);

  // The distance to the nearest cell found so far, and that cell's random number.
  float nearest = 1e5;
  float nearestPick = 0.0;

  // Check this square and its eight neighbours, since a cell can lean over.
  for (int row = -1; row <= 1; row++) {
    for (int column = -1; column <= 1; column++) {
      // Which grid square is being checked.
      vec2 square = base + vec2(float(column), float(row));

      // Two random numbers for the cell that lives there. The offsets are in
      // eighths, which add to the square and seed exactly, so the hash sees
      // the same bits whichever sum the GPU works out first.
      float pick = hash(square + seed);
      float pickTwo = hash(square + seed + 31.75);

      // Brownian jiggle: each cell wobbles at its own rates.
      vec2 jiggle = 0.07 * vec2(sin(time * (1.3 + pick * 2.1) + pick * 40.0),
                                cos(time * (1.7 + pickTwo * 1.6) + pickTwo * 23.0));

      // Where the cell rests, scattered within its square so no grid shows.
      vec2 rest = square + 0.5 + (vec2(pick, pickTwo) - 0.5) * 0.5;

      // Where it is now, wobbling around that resting place.
      vec2 site = rest + jiggle;

      // The resting place in the clump's own coordinates. Whether a cell
      // belongs to the clump is decided from here and not from where it has
      // jiggled to, or cells near the rim would blink in and out as they
      // wobble across the edge.
      vec2 siteLocal = rest * spacing;

      // Which way it lies from the clump's middle.
      float siteAngle = atan(siteLocal.y, siteLocal.x);

      // A lumpy outline for the clump, made of two slow waves around it.
      float outline = size * (0.85 + 0.2 * sin(siteAngle * 3.0 + seed * 5.0) + 0.1 * sin(siteAngle * 5.0 - seed * 3.0));

      // Keep cells inside the outline, packed densely in the middle and
      // thinning out toward the rim.
      float keep = step(length(siteLocal), outline * (0.45 + 0.55 * hash(square + seed + 63.125)));

      // Measure along the cell's own axis, each turned its own way and slowly tumbling.
      vec2 alongCell = turn((grid - site) * spacing, -pick * TAU - time * 0.1 * (pickTwo - 0.5));

      // Half the length of the rod's straight part.
      float halfLength = spacing * 0.28 * rodness * (0.5 + 0.5 * pickTwo);

      // Capsule distance: squash the straight part to a point, then measure as a circle.
      alongCell.x -= clamp(alongCell.x, -halfLength, halfLength);

      // Distance to this cell's edge, or far away if no cell lives here. The
      // far-away amount is added rather than mixed in: mix(1e5, d, 1.0) works
      // out 1e5 + (d - 1e5), and a 32-bit float near 100,000 only has steps
      // of about 0.008, so the distance would come back rounded to those
      // steps. Every cell would then have a hard edge that jumps several
      // pixels at a time as it jiggles. Adding 0 when it is kept leaves the
      // distance exact.
      float cellDistance = length(alongCell) - cellRadius + (1.0 - keep) * 1e5;

      // Remember the nearest cell and its random number.
      if (cellDistance < nearest) {
        nearest = cellDistance;
        nearestPick = pick;
      }
    }
  }

  // The same lumpy outline, now in this pixel's direction.
  float angle = atan(local.y, local.x);
  float outline = size * (0.85 + 0.2 * sin(angle * 3.0 + seed * 5.0) + 0.1 * sin(angle * 5.0 - seed * 3.0));

  // A faint slime around the clump, soft at its edge.
  float slime = 1.0 - smoothstep(outline * 0.6, outline * 1.15, length(local));

  // The slime barely dims the light.
  transmission *= mix(vec3(1.0), vec3(0.94, 0.93, 0.88), slime);

  // Pale cells or golden ones, depending on the clump.
  vec3 absorption = mix(vec3(0.3, 0.38, 0.55), vec3(0.35, 0.8, 2.0), random(seed, 13.0));

  // Shade the nearest cell, its film colour picked per cell.
  shadeCell(nearest, cellRadius, softness, clarity, absorption, nearestPick * 2.0 + time * 0.05, 0.6,
            transmission, lampGain, emission);
}

// A pennate diatom: a single alga inside a glass (silica) shell shaped like a
// boat, with fine ribs across it, a slit down its middle and two golden-brown
// chloroplast plates along its sides.
void drawDiatom(vec2 local, float size, float seed, float time, float softness, float clarity,
                inout vec3 transmission, inout vec3 lampGain, inout vec3 emission) {
  // Half its length is the size; its half-width is a sixth to a quarter of that.
  float halfLength = size;
  float halfWidth = size * mix(0.17, 0.25, random(seed, 14.0));

  // How much the pointed tips are rounded off, as on real shells.
  float rounding = halfWidth * 0.3;

  // The lens before rounding, shrunk by that amount so rounding restores its size.
  float lensLength = halfLength - rounding;
  float lensWidth = halfWidth - rounding;

  // The lens is the overlap of two large circles, one centred above the long
  // axis and one below. This radius makes the overlap exactly this long and wide.
  float circleRadius = 0.5 * (lensLength * lensLength / lensWidth + lensWidth);

  // How far each circle's centre sits from the axis.
  float circleOffset = circleRadius - lensWidth;

  // Signed distance to the overlap (outside either circle is outside the
  // shell), then grown by the rounding to soften the tips.
  float distanceToEdge = max(length(local - vec2(0.0, circleOffset)),
                             length(local + vec2(0.0, circleOffset))) - circleRadius - rounding;

  // The film colour runs along the shell and drifts slowly.
  float film = local.x / size * 0.8 + time * 0.03 + seed;

  // Shade the glassy shell: it absorbs very little, with a faint gold tint.
  shadeCell(distanceToEdge, halfWidth, softness, clarity, vec3(0.12, 0.16, 0.28), film, 0.3,
            transmission, lampGain, emission);

  // Where along the shell this pixel is: -1 at one tip, 1 at the other.
  float along = local.x / halfLength;

  // 1 inside the shell, softened by focus.
  float shell = 1.0 - smoothstep(-softness, softness, distanceToEdge);

  // The chloroplast plates: set back from the shell wall, kept off the clear
  // middle line, and stopping short of the tips.
  float plates = (1.0 - smoothstep(-halfWidth * 0.3 - softness, -halfWidth * 0.12 + softness, distanceToEdge)) *
                 smoothstep(halfWidth * 0.1 - softness, halfWidth * 0.28 + softness, abs(local.y)) *
                 (1.0 - smoothstep(0.6, 0.8, abs(along)));

  // Make the plates a little lumpy, so they look like living pigment. Lumps
  // too small to draw settle to the noise's average, 0.5, so they cannot flicker.
  plates *= mix(0.65, 1.0, mix(0.5, valueNoise(local / uMagnification * 140.0 + seed),
                               resolvable(uMagnification / 140.0)));

  // Tint the light golden-brown through them, faintly when out of focus.
  transmission *= mix(vec3(1.0), DIATOM_PLASTID_TINT, plates * mix(0.45, 0.85, clarity));

  // The plates fluoresce softly.
  emission += toLinear(uFluorescenceColor) * uFluorescence * plates * 0.3;

  // The ribs (striae) across the shell are this far apart: about five pixels
  // of a 900-pixel frame at the usual size.
  float striaSpacing = halfLength * 0.07;

  // Thin lines across the shell, one per rib.
  float stria = smoothstep(0.55, 1.0, cos(TAU * local.x / striaSpacing));

  // Ribs vanish when they are finer than a few blurred pixels or a few screen
  // pixels, rather than turning into a shimmering pattern.
  float striaVisible = smoothstep(softness * 3.0, softness * 6.0, striaSpacing) * resolvable(striaSpacing);

  // Darken along the ribs, leaving the middle line clear.
  transmission *= 1.0 - stria * striaVisible * shell * smoothstep(halfWidth * 0.08, halfWidth * 0.2, abs(local.y)) * 0.14;

  // The width of a fine line, wider when blurred.
  float lineWidth = MEMBRANE_WIDTH * uMagnification * 0.7 + softness;

  // The raphe: the slit down the middle the diatom glides on, broken at the centre.
  float raphe = bell(local.y / lineWidth) * smoothstep(0.05, 0.12, abs(along)) * (1.0 - smoothstep(0.82, 0.9, abs(along)));

  // Draw it as a thin dark line, only when sharp.
  transmission *= 1.0 - raphe * 0.35 * clarity;

  // The central nodule: a thickened ring of glass where the slit breaks.
  float nodule = bell((length(local) - halfWidth * 0.14) / lineWidth);

  // Draw its ring faintly.
  transmission *= 1.0 - nodule * 0.2 * clarity;

  // Two oil droplets, one each side of the middle, slightly different in place.
  vec2 dropletLeft = vec2(-halfLength * mix(0.3, 0.45, random(seed, 15.0)), 0.0);
  vec2 dropletRight = vec2(halfLength * mix(0.3, 0.45, random(seed, 16.0)), 0.0);

  // Their radius: a small fraction of the width.
  float dropletRadius = halfWidth * 0.16;

  // Shade each as a tiny, nearly clear sphere with its own halo.
  shadeCell(length(local - dropletLeft) - dropletRadius, dropletRadius, softness, clarity,
            vec3(0.05, 0.08, 0.16), film + 0.3, 0.1, transmission, lampGain, emission);
  shadeCell(length(local - dropletRight) - dropletRadius, dropletRadius, softness, clarity,
            vec3(0.05, 0.08, 0.16), film + 0.6, 0.1, transmission, lampGain, emission);

  // Oil bends light strongly, so the droplets' centres shine brighter than the lamp.
  lampGain += (bell(length(local - dropletLeft) / (dropletRadius * 0.6 + softness)) +
               bell(length(local - dropletRight) / (dropletRadius * 0.6 + softness))) * 0.12 * clarity;
}

// A euglena: a green spindle-shaped swimmer packed with chloroplasts, with a
// red eyespot near its front and one long whip (flagellum) that pulls it
// along. Now and then it squirms, a bulge rolling down its body.
void drawEuglena(vec2 local, float size, float seed, float time, float softness, float clarity,
                 inout vec3 transmission, inout vec3 lampGain, inout vec3 emission) {
  // Half its length is the size; it is a little over a quarter as wide.
  float bodyLength = size;
  float bodyWidth = size * 0.27;

  // How strongly it squirms right now: euglenas switch between swimming
  // straight and slow shape-changing (metaboly) every half minute or so.
  float squirm = smoothstep(0.2, 0.9, sin(time * 0.17 + seed * 2.0));

  // Where along the body this pixel is: -1 at the tail, 1 at the front.
  float along = clamp(local.x / bodyLength, -1.2, 1.2);

  // The body wobbles slightly as it spirals forward, more toward the ends.
  vec2 bent = local;
  bent.y -= size * 0.05 * sin(time * 2.2 + seed) * along * along;

  // The squirm: a bulge that rolls from front to tail.
  float bulge = 1.0 + 0.45 * squirm * sin(along * 3.5 + time * 1.6 + seed);

  // The tail narrows to a point, the front stays round.
  float taper = mix(0.3, 1.0, smoothstep(-1.0, 0.15, along));

  // Signed distance to the spindle outline, with the width changing along it.
  float distanceToEdge = ellipseDistance(bent, vec2(bodyLength, bodyWidth * taper * bulge));

  // The film colour runs along the body and drifts.
  float film = along * 0.7 + time * 0.05 + seed;

  // Shade the body: a clear green, since it is full of chloroplasts.
  shadeCell(distanceToEdge, bodyWidth, softness, clarity, vec3(0.55, 0.22, 0.6), film, 0.4,
            transmission, lampGain, emission);

  // 1 inside the body, softened by focus.
  float body = 1.0 - smoothstep(-softness, softness, distanceToEdge);

  // The pellicle: the flexible skin has fine spiral stripes, running at a slant.
  float stripeSpacing = bodyWidth * 0.2;

  // Thin slanted lines, sliding as the body rotates while it swims.
  float stripe = smoothstep(0.6, 1.0, cos(TAU * (bent.x * 0.6 + bent.y) / stripeSpacing + time * 2.0));

  // Draw them faintly, and only when sharp enough and large enough on screen
  // to resolve. Measured across the slant, the lines are a little closer than
  // stripeSpacing, by the length of the slant's direction (0.6, 1).
  transmission *= 1.0 - stripe * body * smoothstep(softness * 3.0, softness * 6.0, stripeSpacing) *
                        resolvable(stripeSpacing / length(vec2(0.6, 1.0))) * 0.08;

  // The clear nucleus sits a little behind the middle.
  vec2 nucleusOffset = bent - vec2(-bodyLength * 0.12, 0.0);

  // Its radius: a little under half the body's width.
  float nucleusRadius = bodyWidth * 0.42;

  // How far outside the nucleus this pixel is.
  float nucleusDistance = length(nucleusOffset) - nucleusRadius;

  // The inner cytoplasm, clear just under the skin.
  float endoplasm = 1.0 - smoothstep(-bodyWidth * 0.35, -bodyWidth * 0.12, distanceToEdge);

  // The body's own coordinates, scaled so detail keeps its size on screen.
  vec2 cellPoint = bent / uMagnification;

  // Many small disc-shaped chloroplasts where a fine noise is high, but not
  // over the nucleus. Discs too small to draw become an even green, 0.3
  // being about the share of the cytoplasm they cover.
  float plastids = mix(0.3, smoothstep(0.5, 0.72, valueNoise(cellPoint * 170.0 + seed * 3.0)),
                       resolvable(uMagnification / 170.0)) * endoplasm *
                   smoothstep(-softness, softness + nucleusRadius * 0.15, nucleusDistance);

  // Tint the light deep green through them, softer when blurred.
  transmission *= mix(vec3(1.0), CHLOROPLAST_TINT, mix(0.35, 0.9, clarity) * plastids);

  // Chloroplasts fluoresce softly.
  emission += toLinear(uFluorescenceColor) * uFluorescence * plastids * 0.35;

  // Paramylon: pale starch grains that catch the light between the
  // chloroplasts, left out when too small to draw, as they would sparkle.
  lampGain += smoothstep(0.78, 0.92, valueNoise(cellPoint * 260.0 - seed)) * endoplasm * 0.05 * clarity *
              resolvable(uMagnification / 260.0);

  // Shade the nucleus as a nearly clear disc that glows under fluorescence.
  shadeCell(nucleusDistance, nucleusRadius, softness, clarity, vec3(0.16, 0.14, 0.2), film + 0.5, 0.9,
            transmission, lampGain, emission);

  // The contractile vacuole beside the front reservoir, pumping every seven seconds or so.
  drawVacuole(bent - vec2(bodyLength * 0.72, 0.0), bodyWidth * 0.3, fract(time * 0.15 + seed), 0.0,
              softness, clarity, transmission, lampGain);

  // It rolls as it swims, so the eyespot swings from side to side.
  float roll = sin(time * 1.8 + seed);

  // The eyespot sits just behind the front, off the middle line.
  vec2 eyespotCentre = vec2(bodyLength * 0.66, bodyWidth * 0.4 * roll);

  // A small soft dot.
  float eyespot = 1.0 - smoothstep(-softness, softness, length(bent - eyespotCentre) - bodyWidth * 0.16);

  // Tint the light orange-red through it.
  transmission *= mix(vec3(1.0), EYESPOT_TINT, eyespot * mix(0.5, 0.95, clarity));

  // The flagellum starts at the front and is about as long as half the body.
  float flagellumLength = bodyLength;

  // How far past its root this pixel is, along the body's axis.
  float past = bent.x - bodyLength * 0.95;

  // The same as a share of the flagellum's length: 0 at the root, 1 at the tip.
  float progress = past / flagellumLength;

  // One and a half waves fit along the whip.
  float waveNumber = TAU * 1.5 / flagellumLength;

  // The wave grows from nothing at the root to its full swing at the tip.
  float amplitude = bodyWidth * 0.55 * clamp(progress, 0.0, 1.0);

  // Where in the wave this point is; the wave runs out toward the tip, fast.
  float wavePhase = past * waveNumber - time * 9.0 + seed;

  // The whip's sideways position here, and how steeply it runs.
  float curve = amplitude * sin(wavePhase);
  float slope = amplitude * waveNumber * cos(wavePhase);

  // Distance to the whip, corrected for its slope so the line keeps an even width.
  float flagellumDistance = abs(bent.y - curve) / sqrt(1.0 + slope * slope);

  // A thin line from root to tip, fading out toward the tip.
  float flagellum = bell(flagellumDistance / (MEMBRANE_WIDTH * uMagnification * 0.6 + softness)) *
                    smoothstep(-0.05, 0.05, progress) * (1.0 - smoothstep(0.7, 1.0, progress));

  // The whip is so fine it disappears entirely out of focus.
  transmission *= 1.0 - flagellum * 0.4 * clarity * clarity;
}

// Where an organism is now and which way it faces, from its seed and the time
// alone, so the animation never needs to remember anything.
void organismPose(int index, int kind, float seed, float time, float aspect, vec2 drift,
                  out vec2 centre, out float heading) {
  // How far past the frame it may wander before wrapping round.
  float margin = WRAP_MARGIN * uMagnification;

  // The area it wraps inside: the frame plus that margin all round.
  vec2 domain = vec2(aspect, 1.0) + 2.0 * margin;

  // Where it starts, inside the visible frame: spread across by the golden
  // ratio so organisms do not bunch up, and kept away from the top and bottom.
  vec2 start = vec2(fract(float(index) * 0.618 + random(seed, 1.0) * 0.12) * aspect,
                    0.15 + 0.7 * random(seed, 2.0));

  // The direction it heads in.
  float baseAngle = random(seed, 3.0) * TAU;
  vec2 forward = vec2(cos(baseAngle), sin(baseAngle));

  // Sideways from that direction.
  vec2 side = vec2(-forward.y, forward.x);

  // Ciliates swim fastest, euglenas a little slower, amoebae crawl very
  // slowly; bacteria and diatoms do not swim.
  float swimSpeed = kind == 1 ? mix(0.015, 0.03, random(seed, 6.0)) :
                   (kind == 4 ? mix(0.01, 0.02, random(seed, 6.0)) : (kind == 0 ? 0.004 : 0.0));

  // Ciliates sway widely from side to side as they swim, euglenas a little.
  float sway = kind == 1 ? 0.03 : (kind == 4 ? 0.012 : 0.0);

  // How fast and from where in its cycle it sways.
  float swayRate = 0.6 + random(seed, 4.0) * 0.6;
  float swayPhase = random(seed, 5.0) * TAU;

  // Diatoms glide slowly back and forth along their own length, pushing
  // slime out of the slit down their middle, over a minute or so.
  float glide = kind == 3 ? 0.035 * sin(time * (0.12 + random(seed, 10.0) * 0.1) + swayPhase) : 0.0;

  // A slow random wander, different for everyone.
  vec2 wander = (vec2(valueNoise(vec2(time * 0.04, seed)), valueNoise(vec2(seed + 9.0, time * 0.04))) - 0.5) * 0.14;

  // Add it all up: start, swimming, gliding, swaying, wandering and the water's current.
  vec2 travelled = start + forward * (swimSpeed * time + glide) + side * sway * sin(time * swayRate + swayPhase) +
                   wander + drift;

  // Wrap back into the area, so it leaves one side and returns from the other.
  centre = mod(travelled + margin, domain) - margin;

  // How fast it is swaying sideways right now.
  float swayVelocity = sway * swayRate * cos(time * swayRate + swayPhase);

  // Amoebae and bacterial clumps also turn slowly on the spot; swimmers and
  // gliding diatoms keep pointing along their path.
  float spin = (kind == 0 || kind == 2) ? (random(seed, 7.0) - 0.5) * 0.1 : 0.0;

  // Face along the path, turning halfway into the sway: a swimmer points
  // roughly where it goes without rocking hard from side to side.
  heading = baseAngle + atan(swayVelocity, max(swimSpeed, 1e-4)) * 0.5 + spin * time;
}

// Debris floating at a few depths, each layer drifting with the current and
// jiggling, sharp or soft depending on the focus.
void drawParticles(vec2 point, vec2 drift, float time, float pixel, inout vec3 transmission,
                   inout vec3 lampGain) {
  for (int layer = 0; layer < PARTICLE_LAYERS; layer++) {
    // The layer's number as a float.
    float layerIndex = float(layer);

    // Its depth in the drop: 0.2, 0.57 and 0.94.
    float depth = fract(0.2 + layerIndex * 0.37);

    // How far it is from the focal plane, and so how sharp it is.
    float defocus = abs(depth - uFocusDepth) * uDepthOfField;
    float clarity = 1.0 / (1.0 + defocus * 10.0);

    // How many grid squares per frame height; each layer differs so they
    // never line up.
    float scale = (16.0 + layerIndex * 9.0) / uMagnification;

    // Move against the current (so specks move with it), deeper layers a
    // little faster, and offset each layer's grid.
    vec2 moved = (point - drift * (0.7 + 0.3 * layerIndex)) * scale + layerIndex * 17.3;

    // The grid square and where in it this pixel is.
    vec2 cell = floor(moved);
    vec2 within = fract(moved);

    // Only a few squares hold a speck: more with higher density.
    float present = step(hash(cell + layerIndex * 57.0), uParticleDensity * 0.25);

    // A random number for this speck's jiggle. This offset and the ones
    // below are in eighths, so they add to the whole-numbered square exactly
    // and the hash always sees the same bits.
    float jitterSeed = hash(cell + 5.125 + layerIndex);

    // Where the speck sits, plus a tiny Brownian jiggle.
    vec2 site = 0.5 + (vec2(hash(cell + 11.25 + layerIndex), hash(cell + 23.875 + layerIndex)) - 0.5) * 0.3 +
                0.04 * vec2(sin(time * (2.0 + jitterSeed * 3.0) + jitterSeed * 60.0),
                            cos(time * (2.5 + jitterSeed * 2.0) + jitterSeed * 31.0));

    // Its size, in grid squares: mostly tiny, a few larger flecks.
    float sizePick = hash(cell + 41.625 + layerIndex);
    float radius = 0.025 + 0.07 * sizePick * sizePick;

    // Its edge blur, capped so it never reaches the edge of its square.
    float softness = min(pixel * scale + defocus * 0.035 * uMagnification * scale, 0.16);

    // Signed distance to the speck's edge.
    float distanceToSpeck = length(within - site) - radius;

    // 1 on the speck.
    float speck = (1.0 - smoothstep(-softness, softness, distanceToSpeck)) * present;

    // Darken through it, slightly brown, and faint when out of focus.
    transmission *= 1.0 - speck * mix(0.15, 0.6, clarity) * vec3(0.85, 0.95, 1.1);

    // A small bright halo around it, fading out before the square's edge.
    float halo = smoothstep(-softness, softness, distanceToSpeck) * exp(-max(distanceToSpeck, 0.0) / (softness + 0.04)) *
                 (1.0 - smoothstep(0.1, 0.2, distanceToSpeck));

    // Add the halo, only for specks that are sharp.
    lampGain += halo * present * 0.08 * clarity;
  }
}

void main() {
  // The frame's width over its height, to keep organisms round.
  float aspect = uResolution.x / uResolution.y;

  // This pixel in frame heights, so 1 unit is the same distance both ways.
  vec2 point = vec2(vUv.x * aspect, vUv.y);

  // The size of one pixel in those units.
  float pixel = 1.0 / uResolution.y;

  // The organisms' own clock, sped up or slowed by Speed.
  float time = uTime * uLifeSpeed;

  // The slide number as a whole number, even if a key or the sound input
  // sends it something in between.
  int slide = int(floor(uVariation + 0.5));

  // The seed of the first organism, which also shifts the water's shimmer
  // and haze, so each slide has its own.
  float seedBase = organismSeed(slide, 0);

  // How far the water has carried everything by now.
  vec2 drift = CURRENT_DIRECTION * uCurrentStrength * time * 0.025;

  // The moving water bends the view slightly: two noise readings make a
  // gentle sideways shimmer.
  vec2 shimmer = vec2(valueNoise(point * 3.0 + vec2(time * 0.08, seedBase)),
                      valueNoise(point * 3.0 + vec2(seedBase, -time * 0.08) + 7.0)) - 0.5;

  // The point we actually look at, refracted by the current.
  vec2 view = point + shimmer * 0.008 * uCurrentStrength;

  // Uneven illumination and faint haze in the water: slow fractal noise.
  float haze = fbm(point * 1.6 + seedBase + drift * 0.6);

  // How far from the middle of the frame, for the lamp's falloff.
  float centreDistance = length((vUv - 0.5) * vec2(aspect, 1.0));

  // The lamp is a little uneven and dims toward the corners.
  float illumination = (1.0 + (haze - 0.47) * 0.3) * (1.0 - 0.2 * smoothstep(0.35, 1.0, centreDistance));

  // The lamp's light, as an amount of light rather than a display value.
  vec3 lamp = toLinear(uLampColor) * illumination;

  // Each organism's position and facing, worked out first so they can react
  // to one another.
  vec2 centres[MAX_ORGANISMS];
  float headings[MAX_ORGANISMS];

  for (int index = 0; index < MAX_ORGANISMS; index++) {
    // Organisms take turns being amoeba (0), ciliate (1), bacteria (2),
    // diatom (3) and euglena (4), the first kind shuffled by the slide number.
    int kind = (index + slide) % KIND_COUNT;

    // Each organism's own seed.
    float seed = organismSeed(slide, index);

    // Where it is and where it faces.
    vec2 centre;
    float heading;
    organismPose(index, kind, seed, time, aspect, drift, centre, heading);

    // Store them for the drawing loop.
    centres[index] = centre;
    headings[index] = heading;
  }

  // How much of the lamp gets through: 1 is all of it.
  vec3 transmission = vec3(1.0);

  // Extra lamp light added by halos and inner glow.
  vec3 lampGain = vec3(0.0);

  // Fluorescent light, which does not come from the lamp.
  vec3 emission = vec3(0.0);

  for (int index = 0; index < MAX_ORGANISMS; index++) {
    // Stop at the chosen number of organisms.
    if (index >= uOrganismCount) break;

    // The same kind and seed as in the first loop.
    int kind = (index + slide) % KIND_COUNT;
    float seed = organismSeed(slide, index);

    // A random number for its size.
    float sizePick = random(seed, 9.0);

    // Amoebae are largest, ciliates and clumps mid-sized, diatoms and
    // euglenas (measured as half their length) smaller; all scaled by
    // Magnification.
    float size = uMagnification * (kind == 0 ? mix(0.11, 0.16, sizePick) :
                                  (kind == 1 ? mix(0.085, 0.11, sizePick) :
                                  (kind == 2 ? mix(0.09, 0.13, sizePick) :
                                  (kind == 3 ? mix(0.06, 0.09, sizePick) : mix(0.065, 0.09, sizePick)))));

    // Its depth in the drop, spread around the middle.
    float depth = 0.5 + (random(seed, 8.0) - 0.5) * 0.9;

    // How far from the focal plane, scaled by how shallow the focus is.
    float defocus = abs(depth - uFocusDepth) * uDepthOfField;

    // Its edge blur: about a pixel when sharp, wider when out of focus.
    float softness = pixel * 0.8 + defocus * 0.035 * uMagnification;

    // 1 when sharp, falling as it blurs, to fade fine detail.
    float clarity = 1.0 / (1.0 + defocus * 10.0);

    // From the organism's centre to this pixel.
    vec2 offset = view - centres[index];

    // Skip it when this pixel is clearly beyond its reach, which saves most of the work.
    if (length(offset) > size * 2.6 + softness * 4.0 + 0.02) continue;

    // The pull of nearby organisms, and how crowded it is.
    vec2 pull = vec2(0.0);
    float crowding = 0.0;

    for (int other = 0; other < MAX_ORGANISMS; other++) {
      // Only organisms that are on the slide.
      if (other >= uOrganismCount) break;
      // Not itself.
      if (other == index) continue;

      // The gap to the other one, and its length.
      vec2 gap = centres[other] - centres[index];
      float gapLength = max(length(gap), 1e-4);

      // 1 when very close, fading to 0 at about half a frame away.
      float nearness = 1.0 - smoothstep(0.15 * uMagnification, 0.5 * uMagnification, gapLength);

      // Add a pull toward it by its nearness.
      pull += gap / gapLength * nearness;

      // Crowding is set by the closest neighbour.
      crowding = max(crowding, nearness);
    }

    // The pixel in the organism's own coordinates: x points the way it faces.
    vec2 local = turn(offset, -headings[index]);

    // The pull, turned the same way.
    vec2 localPull = turn(pull, -headings[index]);

    // Draw the right kind of organism.
    if (kind == 0) {
      drawAmoeba(local, size, seed, time, softness, clarity, localPull, transmission, lampGain, emission);
    } else if (kind == 1) {
      drawCiliate(local, size, seed, time, softness, clarity, crowding, transmission, lampGain, emission);
    } else if (kind == 2) {
      drawBacteria(local, size, seed, time, softness, clarity, transmission, lampGain, emission);
    } else if (kind == 3) {
      drawDiatom(local, size, seed, time, softness, clarity, transmission, lampGain, emission);
    } else {
      drawEuglena(local, size, seed, time, softness, clarity, transmission, lampGain, emission);
    }
  }

  // The floating debris on top.
  drawParticles(view, drift, time, pixel, transmission, lampGain);

  // The light that reaches the eye: the lamp through everything, plus halos
  // and glows, plus fluorescence.
  vec3 light = lamp * (transmission + lampGain) + emission;

  // Back to display values, dithered so the soft lamp gradient does not band.
  fragColor = vec4(dither(toDisplay(light), gl_FragCoord.xy), 1.0);
}

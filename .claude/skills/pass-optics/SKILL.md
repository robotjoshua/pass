---
name: pass-optics
description: Optical physics for PASS shaders - light transport in linear light, refraction and Snell's law, dispersion with the Cauchy equation and CIE colour matching, thin-film and diffraction interference, caustics from refracting surfaces, schlieren and shadowgraph imaging, gravitational lensing, scattering (Rayleigh, Mie, Henyey-Greenstein), Fresnel, tone mapping and exposure. Use this whenever a PASS effect bends, splits, scatters, focuses or interferes light, renders a lens, a prism, water, air, a sky or a black hole, or when colours from a physical model come out wrong (rainbow ramps, grey whites, clipped highlights).
---

# Optical physics specialist

Light adds in linear; the screen shows display values. Convert in at the
first read (`toLinear`) and out at the last write (`toDisplay`), from
`color.glsl`. Everything below happens in between.

## Refraction

- Snell: `refract(direction, normal, n1 / n2)` returns zero on total
  internal reflection; test for it.
- Refracting a picture through a height field `h`: offset the lookup by
  `-k ∇h`, with `k` the depth of the picture below the surface times
  `(1 − 1/n)`. Water `n = 1.333`, glass 1.5.
- Fresnel: Schlick `F = F0 + (1 − F0)(1 − cos θ)⁵`, `F0 = ((n−1)/(n+1))²`.

## Caustics

The brightness of light after a refracting surface is the area of a patch of
surface over the area of the patch of floor it lands on. On a grid: map each
cell's corners through the refraction to the floor, and the intensity is
`area_before / area_after` (clamped). Shading a light-gathering
approximation by `1 / (1 + k ∇²h)` is acceptable if `@how` says so.

## Dispersion and spectra

- Cauchy: `n(λ) = A + B / λ²` (λ in µm). An Abbe number `V` fixes `B` for
  a given `A`.
- Sample 8–16 wavelengths from 400 to 700 nm. For each, weight by the CIE
  1931 colour-matching functions (the multi-lobe Gaussian fit of Wyman,
  Sloan and Shirley 2013), sum to XYZ, normalise so a flat spectrum is
  white, and convert XYZ → linear sRGB. Never colour by a hue ramp: the
  result must be white where no dispersion happens.

## Interference and diffraction

- Two-beam: intensity `I1 + I2 + 2√(I1 I2) cos Δφ`.
- Thin film: `Δφ = 4π n d cos θt / λ` plus π at the denser interface;
  integrate over wavelengths as above for real colours.
- Slits: in a simulation, just let the wave equation do it; analytically,
  `sinc²` envelope times `cos²` fringes.

## Imaging the invisible

- **Schlieren:** brightness ∝ the component of the refractive-index
  gradient across the knife edge: `0.5 + k (∇n · edgeDirection)`, clamped.
- **Shadowgraph:** brightness ∝ `1 − k ∇²n` (second derivative).
- Air's index varies with temperature: `n − 1 ∝ 1 / T`.

## Scattering

- Rayleigh ∝ λ⁻⁴ (blue sky), phase `3/4 (1 + cos² θ)`.
- Mie / haze: Henyey–Greenstein phase with `g ≈ 0.7–0.9`.
- Single scattering only, unless stated otherwise in `@how`.

## Gravitational lensing

Thin lens, point masses: the deflection of a ray passing at impact vector
`b` is `θ_E² b / |b|²` per mass; sum over masses; sample the picture at
`p − α`. Inside the photon sphere (≈ 2.6 Schwarzschild radii in impact
parameter) draw the shadow; brighten near the Einstein ring by the
magnification `1 / |det J|`, clamped.

## Exposure

Physical models give unbounded values. Tone map once at the end
(`x / (1 + x)` or ACES-like), with exposure as a control. No bloom unless
the effect is about bloom.

## Review

- [ ] White stays white, black stays black, with the effect at zero.
- [ ] No hue ramps; colours come from the physics.
- [ ] Energy conserved where it should be (caustics brighten some places
      and darken others, on average equal).
- [ ] `@how` names the model and where it is simplified.

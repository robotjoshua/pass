import { MAIN_INPUT } from '../stack/layer';
import type { Quality } from './prelude';
import { DEPTH_INPUT, SECOND_INPUT, parseSamplers } from '../stack/sockets';

/** What a shader's text says about how its pass has to be run. */
export interface ShaderTraits {
  /**
   * The names of the pictures the shader reads: `uInput`, `uInputB` and
   * `uDepth` if it mentions them, then each sampler it declares for itself.
   * A pass is given one texture for each, in this order.
   */
  readonly inputNames: readonly string[];
  /**
   * Whether the pass keeps last frame's picture for `uFeedback`. Such a pass
   * can be drawn only once a frame, so it has a single output.
   */
  readonly keepsFeedback: boolean;
  /**
   * How many half-size levels the pass draws through before its full-size
   * draw, from an `@pyramid` tag in the header, or 0 for an ordinary effect.
   */
  readonly pyramidLevels: number;
  /**
   * How many times the pass draws into its own pair of textures before the
   * draw that makes its result, from an `@iterate` tag in the header, or 0
   * for an ordinary effect.
   */
  readonly iterations: number;
  /**
   * How many steps a simulation takes for each sixtieth of a second, from a
   * `@simulate` tag in the header, or 0 for an effect that keeps no state.
   */
  readonly simulationSteps: number;
  /**
   * The size of a simulation's state against the frame's, from the tag's
   * second number: `@simulate 4 0.5` keeps it at half the frame each way.
   */
  readonly simulationScale: number;
  /**
   * How many of the Image input's past frames the pass keeps for
   * `uHistory`, from a `@history` tag in the header, or 0.
   */
  readonly historyFrames: number;
}

/** The header tag that makes an effect a pyramid: `@pyramid 6`. */
const PYRAMID_TAG = /@pyramid[ \t]+(\d+)/;

/**
 * The most levels a pyramid can have. Each is half the size of the last, so
 * the eighth is 1/256 of the frame, a handful of pixels, and a ninth would
 * add nothing.
 */
export const MAX_PYRAMID_LEVELS = 8;

/** The header tag that makes an effect draw itself again and again: `@iterate 13`. */
const ITERATE_TAG = /@iterate[ \t]+(\d+)/;

/**
 * The most times an iterate pass can draw before its result. Every draw
 * fills the whole frame, so 32 of them cost about as much as 32 effects:
 * enough for a jump flood on any frame WebGL can make (13 draws reach 4096
 * pixels) or a few dozen relaxation steps, and not so many that a typo in the
 * header stalls the GPU.
 */
export const MAX_ITERATIONS = 32;

/**
 * How many times an iterate pass's own textures halve the frame: once at Low
 * and Medium quality, where each draw then shades a quarter of the pixels,
 * and not at all at High and Ultra. The result draw is always the frame's
 * size. The preview and every exporter follow this one rule, so an iterate
 * shader has to read the size of what it draws into from `uResolution` and
 * the size of `uIterated` from `textureSize`, never assume either is the
 * frame's. A simulation's state follows the same rule (see `simulationSize`).
 */
export function iterateLevel(quality: Quality): number {
  return quality === 'low' || quality === 'medium' ? 1 : 0;
}

/**
 * The share of the frame, each way, a simulation's state takes: the scale in
 * its `@simulate` tag, halved again at Low and Medium quality, the same rule
 * as an iterate pass's textures. The preview and every exporter size the
 * state by this, rounding to the nearest pixel and never below one.
 */
export function stateShare(scale: number, quality: Quality): number {
  return scale / 2 ** iterateLevel(quality);
}

/**
 * The share of the frame, each way, the kept frames of a `@history` pass
 * take: half at High and Ultra, a quarter at Low and Medium, rounding down.
 */
export function historyShare(quality: Quality): number {
  return 1 / 2 ** (iterateLevel(quality) + 1);
}

/**
 * The header tag that makes an effect a simulation: `@simulate 4`, or
 * `@simulate 4 0.5` for a state at half the frame's size each way.
 */
const SIMULATE_TAG = /@simulate[ \t]+(\d+)(?:[ \t]+([\d.]+))?/;

/**
 * The most steps a simulation takes for each sixtieth of a second. Each step
 * draws the whole state, so this many cost about as much as sixteen effects.
 */
export const MAX_SIMULATION_STEPS = 16;

/** The smallest share of the frame a simulation's state can be, each way. */
const MIN_SIMULATION_SCALE = 0.125;

/** The header tag that keeps past frames: `@history 16`. */
const HISTORY_TAG = /@history[ \t]+(\d+)/;

/**
 * The most past frames a pass can keep. They are kept at half the frame's
 * size each way in 8 bits a channel, so 32 frames of a 1920 by 1080 frame
 * take 66 MB.
 */
export const MAX_HISTORY_FRAMES = 32;

/** Whether a shader's text uses a name as a whole word. */
function mentions(source: string, name: string): boolean {
  return new RegExp(String.raw`\b${name}\b`).test(source);
}

/**
 * Read a shader's traits from its source. The preview and the exporters both
 * go through here, so an exported stack is wired exactly as the preview is.
 * Particle effects have no feedback, no pyramid, no iterations and no
 * history, though they can simulate. A shader that carries `@pyramid` is a
 * pyramid whatever else it carries, and one that carries `@simulate` does
 * not iterate.
 */
export function readShaderTraits(source: string, particles: boolean): ShaderTraits {
  const levels = Number(PYRAMID_TAG.exec(source)?.[1] ?? 0);
  const pyramidLevels = particles ? 0 : Math.min(MAX_PYRAMID_LEVELS, levels);
  const simulate = SIMULATE_TAG.exec(source);
  const simulationSteps =
    pyramidLevels > 0 ? 0 : Math.min(MAX_SIMULATION_STEPS, Number(simulate?.[1] ?? 0));
  const simulationScale = Math.min(
    1,
    Math.max(MIN_SIMULATION_SCALE, Number(simulate?.[2] ?? 1) || 1),
  );
  const draws = Number(ITERATE_TAG.exec(source)?.[1] ?? 0);
  const iterations =
    particles || pyramidLevels > 0 || simulationSteps > 0 ? 0 : Math.min(MAX_ITERATIONS, draws);
  const historyFrames = particles
    ? 0
    : Math.min(MAX_HISTORY_FRAMES, Number(HISTORY_TAG.exec(source)?.[1] ?? 0));
  return {
    inputNames: [
      // A pyramid or an iterate pass starts from the Image input whether or
      // not the shader reads it by name, so it is always among the inputs.
      ...[MAIN_INPUT, SECOND_INPUT, DEPTH_INPUT].filter(
        (name) =>
          mentions(source, name) ||
          (name === MAIN_INPUT && (pyramidLevels > 0 || iterations > 0 || historyFrames > 0)),
      ),
      ...parseSamplers(source).map((sampler) => sampler.name),
    ],
    keepsFeedback: !particles && mentions(source, 'uFeedback'),
    pyramidLevels,
    iterations,
    simulationSteps,
    simulationScale,
    historyFrames,
  };
}

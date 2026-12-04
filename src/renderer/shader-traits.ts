import { MAIN_INPUT } from '../stack/layer';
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
}

/** The header tag that makes an effect a pyramid: `@pyramid 6`. */
const PYRAMID_TAG = /@pyramid[ \t]+(\d+)/;

/**
 * The most levels a pyramid can have. Each is half the size of the last, so
 * the eighth is 1/256 of the frame, a handful of pixels, and a ninth would
 * add nothing.
 */
export const MAX_PYRAMID_LEVELS = 8;

/** Whether a shader's text uses a name as a whole word. */
function mentions(source: string, name: string): boolean {
  return new RegExp(String.raw`\b${name}\b`).test(source);
}

/**
 * Read a shader's traits from its source. The preview and the exporters both
 * go through here, so an exported stack is wired exactly as the preview is.
 * Particle effects have no feedback and no pyramid.
 */
export function readShaderTraits(source: string, particles: boolean): ShaderTraits {
  const levels = Number(PYRAMID_TAG.exec(source)?.[1] ?? 0);
  const pyramidLevels = particles ? 0 : Math.min(MAX_PYRAMID_LEVELS, levels);
  return {
    inputNames: [
      // A pyramid starts from the Image input whether or not the shader
      // reads it by name, so it is always among the pass's inputs.
      ...[MAIN_INPUT, SECOND_INPUT, DEPTH_INPUT].filter(
        (name) => mentions(source, name) || (name === MAIN_INPUT && pyramidLevels > 0),
      ),
      ...parseSamplers(source).map((sampler) => sampler.name),
    ],
    keepsFeedback: !particles && mentions(source, 'uFeedback'),
    pyramidLevels,
  };
}

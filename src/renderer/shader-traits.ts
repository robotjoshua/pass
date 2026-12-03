import { MAIN_INPUT } from '../stack/layer';
import { SECOND_INPUT, parseSamplers } from '../stack/sockets';

/** What a shader's text says about how its pass has to be run. */
export interface ShaderTraits {
  /**
   * The names of the pictures the shader reads: `uInput` and `uInputB` if it
   * mentions them, then each sampler it declares for itself. A pass is given
   * one texture for each, in this order.
   */
  readonly inputNames: readonly string[];
  /**
   * Whether the pass keeps last frame's picture for `uFeedback`. Such a pass
   * can be drawn only once a frame, so it has a single output.
   */
  readonly keepsFeedback: boolean;
}

/** Whether a shader's text uses a name as a whole word. */
function mentions(source: string, name: string): boolean {
  return new RegExp(String.raw`\b${name}\b`).test(source);
}

/**
 * Read a shader's traits from its source. The preview and the exporters both
 * go through here, so an exported stack is wired exactly as the preview is.
 * Particle effects have no feedback.
 */
export function readShaderTraits(source: string, particles: boolean): ShaderTraits {
  return {
    inputNames: [
      ...[MAIN_INPUT, SECOND_INPUT].filter((name) => mentions(source, name)),
      ...parseSamplers(source).map((sampler) => sampler.name),
    ],
    keepsFeedback: !particles && mentions(source, 'uFeedback'),
  };
}

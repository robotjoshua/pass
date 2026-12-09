import type { InputSlot } from '../media/media-input';
import type { BlendMode, Layer, Source } from '../stack/layer';
import { LAYER_MASK, MAIN_INPUT } from '../stack/layer';
import { outputField, parseSockets, passedInput } from '../stack/sockets';
import type { ShaderTraits } from './shader-traits';

/**
 * Where a step reads a picture from: a place in the frame's list of pictures.
 * The list starts with the four pictures every frame has, and the result of
 * each step follows in the order the steps run.
 */
export type PictureRef = number;
export const BLACK: PictureRef = 0;
export const MEDIA_A: PictureRef = 1;
export const MEDIA_B: PictureRef = 2;
export const MEDIA_DEPTH: PictureRef = 3;
export const FIRST_STEP: PictureRef = 4;

/** Where each media input sits in the frame's list of pictures. */
const MEDIA_REFS: Readonly<Record<InputSlot, PictureRef>> = {
  a: MEDIA_A,
  b: MEDIA_B,
  depth: MEDIA_DEPTH,
};

/** The number each blend mode goes by in `blend.frag`. */
const BLEND_MODE_INDEX: Readonly<Record<BlendMode, number>> = {
  normal: 0,
  add: 1,
  multiply: 2,
  screen: 3,
  overlay: 4,
};

/**
 * How the blend pass reads a layer's mask, as `blend.frag` numbers them: not
 * at all, by a picture's brightness, by a Mask field's red channel, which
 * holds the amount by that field's contract, or by a picture's alpha.
 */
export const MASK_NONE = 0;
export const MASK_BRIGHTNESS = 1;
export const MASK_FIELD = 2;
export const MASK_ALPHA = 3;

/** One draw of one node in a frame, worked out ahead of time. */
export interface PlannedStep {
  /** The layer the step draws. */
  readonly layerId: string;
  /** Where each of the pass's inputs comes from, in the order the pass lists them. */
  readonly inputs: readonly PictureRef[];
  /** Which of the node's outputs this step draws. */
  readonly output: number;
  /**
   * The pooled texture that holds the step's result, or -1 for a feedback
   * effect drawn without a blend, whose result stays in its own texture.
   */
  readonly target: number;
  /** Whether the blend pass must run after the effect. */
  readonly blended: boolean;
  /** What the blend pass mixes the effect over: the node's main input. */
  readonly base: PictureRef;
  readonly opacity: number;
  /** The blend mode as a number, for `blend.frag`. */
  readonly mode: number;
  /** The picture wired to the layer's Mask input, or black with no mask. */
  readonly mask: PictureRef;
  /** How the blend pass reads the mask: one of the `MASK_` numbers. */
  readonly maskRead: number;
  /** Whether the mask is turned over, so the layer shows where it is dark. */
  readonly maskInvert: boolean;
  /** The mask's levels: what counts as none of the layer and what as all of it. */
  readonly maskLow: number;
  readonly maskHigh: number;
}

/** What a frame draws. */
export interface PlannedFrame {
  readonly steps: readonly PlannedStep[];
  /** The picture that goes to the screen. */
  readonly output: PictureRef;
  /** Whether anything in the frame reads each media input. */
  readonly reads: Readonly<Record<InputSlot, boolean>>;
  /**
   * How many pooled textures the steps draw into between them. A pass cannot
   * draw into a texture that is still waiting to be read, so each step is
   * given one that is free, and a texture goes back to being free once its
   * last reader has run. A straight chain of any length needs only two, which
   * is the classic ping-pong; a graph with branches needs one more for each
   * picture that has to be kept.
   */
  readonly targets: number;
}

/**
 * Work out what a frame has to do, so that drawing it is only a matter of
 * doing it. This is plain data in and plain data out: the preview and every
 * exporter draw from the same plan.
 *
 * The plan is built backward from the output: a node is drawn only if the
 * output depends on it, and always after the nodes that feed it. A bypassed
 * layer, or one `traitsOf` returns null for because its shader cannot run, is
 * skipped: each of its outputs carries the input of the same name, which for
 * most nodes is the main input.
 */
export function planFrame(
  layers: readonly Layer[],
  output: Source | null,
  traitsOf: (layer: Layer) => ShaderTraits | null,
): PlannedFrame {
  const steps: PlannedStep[] = [];
  /**
   * How a layer's mask wire is read: a Mask field by its red channel, as its
   * contract says, and anything else, a picture, by the channel the layer
   * asks for.
   */
  const maskReadOf = (layer: Layer, wire: Source | undefined): number => {
    if (!wire) {
      return MASK_NONE;
    }
    if (wire.kind === 'layer') {
      const from = layers.find((each) => each.id === wire.id);
      if (from && outputField(parseSockets(from.source), wire.output) === 'mask') {
        return MASK_FIELD;
      }
    }
    return layer.mask.channel === 'alpha' ? MASK_ALPHA : MASK_BRIGHTNESS;
  };
  /** Whether each step keeps feedback, in step order. */
  const keeps: boolean[] = [];
  const reads = { a: false, b: false, depth: false };
  /** The step that draws each output of each node, by "id:output". */
  const drawn = new Map<string, PictureRef>();

  /** Find the picture a wire carries, planning the steps that make it. */
  const follow = (source: Source | undefined | null): PictureRef => {
    if (!source) {
      return BLACK;
    }
    if (source.kind === 'media') {
      reads[source.slot] = true;
      return MEDIA_REFS[source.slot];
    }
    const layer = layers.find((candidate) => candidate.id === source.id);
    if (!layer) {
      return BLACK;
    }
    const traits = layer.bypass ? null : traitsOf(layer);
    if (!traits) {
      const passed = passedInput(parseSockets(layer.source), source.output);
      return follow(passed === null ? null : layer.inputs.get(passed));
    }
    // A feedback effect can be drawn only once a frame, so every wire from
    // it carries the same picture.
    const wanted = traits.keepsFeedback ? 0 : source.output;
    const key = `${layer.id}:${wanted}`;
    const existing = drawn.get(key);
    if (existing !== undefined) {
      return existing;
    }

    // At full opacity in Normal mode with no mask the effect's output is
    // already the result, so the blend pass would only copy it. Skipping it
    // saves a full-screen draw per layer.
    const maskWire = layer.inputs.get(LAYER_MASK);
    const blended = layer.opacity < 1 || layer.blend !== 'normal' || maskWire !== undefined;
    // The inputs are planned first, which puts their steps ahead of this
    // one in the frame.
    const inputs = traits.inputNames.map((name) => follow(layer.inputs.get(name)));
    const base = blended ? follow(layer.inputs.get(MAIN_INPUT)) : BLACK;
    const mask = maskWire ? follow(maskWire) : BLACK;
    const ref = FIRST_STEP + steps.length;
    steps.push({
      layerId: layer.id,
      inputs,
      output: wanted,
      // Decided below, once it is known how long each result is needed.
      target: -1,
      blended,
      base,
      opacity: layer.opacity,
      mode: BLEND_MODE_INDEX[layer.blend],
      mask,
      maskRead: maskReadOf(layer, maskWire),
      maskInvert: layer.mask.invert,
      maskLow: layer.mask.low,
      maskHigh: layer.mask.high,
    });
    keeps.push(traits.keepsFeedback);
    drawn.set(key, ref);
    return ref;
  };
  const shown = follow(output);

  // The last step that reads each step's result. The picture on its way to
  // the screen is needed to the very end.
  const lastRead = steps.map((_, index) => (FIRST_STEP + index === shown ? steps.length : index));
  steps.forEach((step, index) => {
    for (const ref of [...step.inputs, step.base, step.mask]) {
      const made = ref - FIRST_STEP;
      if (made >= 0) {
        lastRead[made] = Math.max(lastRead[made] ?? 0, index);
      }
    }
  });

  // Give each step a pooled texture nothing still needs: one that is unused,
  // or whose picture was last read by an earlier step.
  /** The step each pooled texture is free after, by its place in the pool. */
  const freeAfter: number[] = [];
  const placed = steps.map((step, index): PlannedStep => {
    if (keeps[index] === true && !step.blended) {
      return step;
    }
    let target = freeAfter.findIndex((last) => last < index);
    if (target === -1) {
      target = freeAfter.length;
    }
    freeAfter[target] = lastRead[index] ?? index;
    return { ...step, target };
  });

  return { steps: placed, output: shown, reads, targets: freeAfter.length };
}

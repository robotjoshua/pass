import type { Drive } from '../media/audio-drive';
import type { InputSlot } from '../media/media-input';
import type { UniformBinding } from '../renderer/uniforms';
import type { Timeline } from './timeline';

/** How a layer's picture is combined with the picture beneath it. */
export type BlendMode = 'normal' | 'add' | 'multiply' | 'screen' | 'overlay';

/** The blend modes in the order menus list them, with their display names. */
export const BLEND_MODES: readonly { readonly id: BlendMode; readonly label: string }[] = [
  { id: 'normal', label: 'Normal' },
  { id: 'add', label: 'Add' },
  { id: 'multiply', label: 'Multiply' },
  { id: 'screen', label: 'Screen' },
  { id: 'overlay', label: 'Overlay' },
];

/**
 * Where a picture comes from: one of the media inputs, or one of the
 * outputs of a layer. This is the far end of a wire in the graph view.
 */
export type Source =
  | { readonly kind: 'media'; readonly slot: InputSlot }
  | {
      readonly kind: 'layer';
      readonly id: string;
      /** Which of the layer's outputs, counting from 0. Most layers have one. */
      readonly output: number;
    };

/** Whether two wires come from the same place. */
export function sameSource(one: Source, other: Source): boolean {
  return one.kind === 'media'
    ? other.kind === 'media' && other.slot === one.slot
    : other.kind === 'layer' && other.id === one.id && other.output === one.output;
}

/** A place in the graph view, in CSS pixels. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * The name of the input every layer treats as "the picture so far". Bypass,
 * opacity and blend modes all work against whatever is wired to it.
 */
export const MAIN_INPUT = 'uInput';

/**
 * The name of the input every layer has for its mask: a picture whose
 * brightness says where the layer shows, applied with its opacity and blend
 * mode. No shader reads it; the blend step does. Unwired, the layer shows
 * everywhere.
 */
export const LAYER_MASK = 'uLayerMask';

/**
 * Which part of a picture wired to a mask says how much of the layer shows.
 * A Mask field always counts by its amount, whatever this says.
 */
export type MaskChannel = 'brightness' | 'alpha';

/** The mask channels in the order menus list them, with their display names. */
export const MASK_CHANNELS: readonly { readonly id: MaskChannel; readonly label: string }[] = [
  { id: 'brightness', label: 'Brightness' },
  { id: 'alpha', label: 'Alpha' },
];

/** How a layer reads the picture wired to its mask. */
export interface MaskSettings {
  readonly channel: MaskChannel;
  /** Turn the mask over, so the layer shows where the mask is dark. */
  readonly invert: boolean;
  /**
   * The mask's levels, 0–1: at or below `low` the layer does not show, at
   * or above `high` it shows fully, and in between it is stretched evenly.
   * Bringing the two together turns a soft mask into a hard edge.
   */
  readonly low: number;
  readonly high: number;
}

/** A mask read as it comes: by brightness, the right way up, with nothing stretched. */
export const DEFAULT_MASK: MaskSettings = { channel: 'brightness', invert: false, low: 0, high: 1 };

/** The least room between a mask's two levels, so stretching never divides by nothing. */
export const MASK_LEVEL_GAP = 0.01;

/**
 * Keep a mask's levels between 0 and 1 and at least `MASK_LEVEL_GAP` apart,
 * moving the high one when they meet.
 */
export function settleMask(mask: MaskSettings): MaskSettings {
  const low = Math.min(1 - MASK_LEVEL_GAP, Math.max(0, mask.low));
  const high = Math.min(1, Math.max(low + MASK_LEVEL_GAP, mask.high));
  return { ...mask, low, high };
}

/** One effect in the stack. Each layer is one node in the graph view. */
export interface Layer {
  /** Stable for the life of the layer; never shown to the user. */
  readonly id: string;
  /**
   * The library effect the layer was made from, which is where its presets
   * come from, or null if it did not come from the library.
   */
  readonly effectId: string | null;
  /** The shader as it stands in the editor, which may not compile. */
  readonly source: string;
  /**
   * A bypassed layer is skipped: whatever reads one of its outputs gets the
   * input of the same name instead, which for most layers is the main input.
   */
  readonly bypass: boolean;
  /** How much of the layer shows over its main input, 0–1. */
  readonly opacity: number;
  readonly blend: BlendMode;
  /** How the picture wired to the Mask input is read. Unwired, it does nothing. */
  readonly mask: MaskSettings;
  /**
   * The uniform values the user has moved away from their defaults, by
   * uniform name. Every other uniform follows the default in the shader.
   */
  readonly values: ReadonlyMap<string, UniformBinding>;
  /** The controls that follow the sound, by uniform name. */
  readonly drives: ReadonlyMap<string, Drive>;
  /**
   * The wires into the layer: what feeds each input, by the name of the
   * sampler uniform that reads it. An input with no wire reads black.
   */
  readonly inputs: ReadonlyMap<string, Source>;
  /** Where the node sits in the graph view, or null to be placed in line. */
  readonly position: Point | null;
}

/** Everything that describes a layer apart from the id the stack gives it. */
export type LayerData = Omit<Layer, 'id'>;

/** The nodes of the graph that are not layers: the media inputs and the result. */
export type FixedNode = InputSlot | 'output';

/**
 * A whole stack as plain data: what is saved to a file and read back. Wires
 * name layers by the ids used inside the document itself.
 */
export interface StackDocument {
  /** The layers in the order they run. */
  readonly layers: readonly Layer[];
  /** What the finished picture is read from, or null for nothing. */
  readonly output: Source | null;
  /** Where the fixed nodes sit in the graph view, or null to be placed in line. */
  readonly fixed: Readonly<Record<FixedNode, Point | null>>;
  /** Shots played through inputs A and B, and the transitions between them. */
  readonly timeline: Timeline;
}

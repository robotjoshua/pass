import type { UniformBinding } from '../renderer/uniforms';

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

/** One effect in the stack. Each layer becomes one render pass. */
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
  /** A bypassed layer is skipped, as if it were not in the stack. */
  readonly bypass: boolean;
  /** How much of the layer shows over the picture beneath it, 0–1. */
  readonly opacity: number;
  readonly blend: BlendMode;
  /**
   * The uniform values the user has moved away from their defaults, by
   * uniform name. Every other uniform follows the default in the shader.
   */
  readonly values: ReadonlyMap<string, UniformBinding>;
}

/** Everything that describes a layer apart from the id the stack gives it. */
export type LayerData = Omit<Layer, 'id'>;

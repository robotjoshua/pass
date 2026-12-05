import type { InputSlot, MediaInput } from './media-input';
import type { Sample } from './samples';

/**
 * Where an input's media came from, which is what a saved stack records to
 * bring it back: a sample PASS ships with, files the user chose, text typed
 * into PASS, a live source, or the depth of a model in another input.
 */
export type InputOrigin =
  | { readonly kind: 'sample'; readonly sample: Sample }
  | { readonly kind: 'files'; readonly files: readonly File[] }
  | { readonly kind: 'text' }
  | { readonly kind: 'color-field' }
  | { readonly kind: 'webcam' }
  | { readonly kind: 'screen' }
  | { readonly kind: 'model-depth'; readonly of: 'a' | 'b' };

/**
 * Holds the media currently assigned to inputs A and B. It owns the inputs:
 * when one is replaced, the old one is disposed here.
 */
export class MediaInputs {
  private readonly current: Record<InputSlot, MediaInput | null> = {
    a: null,
    b: null,
    depth: null,
  };
  private readonly origins: Record<InputSlot, InputOrigin | null> = {
    a: null,
    b: null,
    depth: null,
  };
  /** Counts loads per slot, so a slow earlier load cannot overwrite a later choice. */
  private readonly requests: Record<InputSlot, number> = { a: 0, b: 0, depth: 0 };

  constructor(
    private readonly onChange: (slot: InputSlot, input: MediaInput | null) => void,
    private readonly onError: (message: string) => void,
  ) {}

  /**
   * Bring both inputs up to date before a frame is drawn: the frame of a
   * sequence for this moment, or text and vector art at this frame size.
   */
  update(seconds: number, frameWidth: number, frameHeight: number): void {
    this.current.a?.update?.(seconds, frameWidth, frameHeight);
    this.current.b?.update?.(seconds, frameWidth, frameHeight);
    this.current.depth?.update?.(seconds, frameWidth, frameHeight);
  }

  /** The media in a slot now, or null while it is empty. */
  get(slot: InputSlot): MediaInput | null {
    return this.current[slot];
  }

  /** Where the media in a slot came from, or null while it is empty. */
  origin(slot: InputSlot): InputOrigin | null {
    return this.origins[slot];
  }

  /** Empty a slot, and drop any load for it that is still on its way. */
  clear(slot: InputSlot): void {
    this.requests[slot] += 1;
    this.current[slot]?.dispose();
    this.current[slot] = null;
    this.origins[slot] = null;
    this.onChange(slot, null);
  }

  /**
   * Assign media to a slot once it has finished loading, and remember where
   * it came from. Resolves once the slot holds it, or once the load has
   * failed or been overtaken by a later one.
   */
  async load(slot: InputSlot, pending: Promise<MediaInput>, origin: InputOrigin): Promise<void> {
    const request = ++this.requests[slot];
    try {
      const input = await pending;
      if (request !== this.requests[slot]) {
        input.dispose();
        return;
      }
      this.current[slot]?.dispose();
      this.current[slot] = input;
      this.origins[slot] = origin;
      this.onChange(slot, input);
    } catch (error) {
      if (request === this.requests[slot]) {
        this.onError(error instanceof Error ? error.message : 'The media could not be loaded.');
      }
    }
  }
}

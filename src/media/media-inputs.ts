import type { InputSlot, MediaInput } from './media-input';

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

  /** Empty a slot, and drop any load for it that is still on its way. */
  clear(slot: InputSlot): void {
    this.requests[slot] += 1;
    this.current[slot]?.dispose();
    this.current[slot] = null;
    this.onChange(slot, null);
  }

  /** Assign media to a slot once it has finished loading. */
  async load(slot: InputSlot, pending: Promise<MediaInput>): Promise<void> {
    const request = ++this.requests[slot];
    try {
      const input = await pending;
      if (request !== this.requests[slot]) {
        input.dispose();
        return;
      }
      this.current[slot]?.dispose();
      this.current[slot] = input;
      this.onChange(slot, input);
    } catch (error) {
      if (request === this.requests[slot]) {
        this.onError(error instanceof Error ? error.message : 'The media could not be loaded.');
      }
    }
  }
}

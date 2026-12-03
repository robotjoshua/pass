import type { InputSlot, MediaInput } from './media-input';

/**
 * Holds the media currently assigned to inputs A and B. It owns the inputs:
 * when one is replaced, the old one is disposed here.
 */
export class MediaInputs {
  private readonly current: Record<InputSlot, MediaInput | null> = { a: null, b: null };
  /** Counts loads per slot, so a slow earlier load cannot overwrite a later choice. */
  private readonly requests: Record<InputSlot, number> = { a: 0, b: 0 };

  constructor(
    private readonly onChange: (slot: InputSlot, input: MediaInput) => void,
    private readonly onError: (message: string) => void,
  ) {}

  /** The media in a slot now, or null while it is empty. */
  get(slot: InputSlot): MediaInput | null {
    return this.current[slot];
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

import type { AudioInput } from './audio-input';

/**
 * Holds the sound PASS is listening to. It owns the input: when one is
 * replaced or cleared, the old one is stopped here.
 */
export class AudioSource {
  private current: AudioInput | null = null;
  private muted = false;
  /** Counts loads, so a slow earlier load cannot overwrite a later choice. */
  private requests = 0;

  constructor(
    private readonly onChange: (input: AudioInput | null) => void,
    private readonly onError: (message: string) => void,
  ) {}

  /** The sound in use now, or null while there is none. */
  get input(): AudioInput | null {
    return this.current;
  }

  /** Silence the speakers, for this sound and any chosen after it. */
  setMuted(muted: boolean): void {
    this.muted = muted;
    this.current?.setMuted(muted);
  }

  /** Stop listening, and drop any load that is still on its way. */
  clear(): void {
    this.requests += 1;
    this.current?.dispose();
    this.current = null;
    this.onChange(null);
  }

  /** Listen to a sound once it has finished loading. */
  async load(pending: Promise<AudioInput>): Promise<void> {
    const request = ++this.requests;
    try {
      const input = await pending;
      if (request !== this.requests) {
        input.dispose();
        return;
      }
      this.current?.dispose();
      this.current = input;
      input.setMuted(this.muted);
      this.onChange(input);
    } catch (error) {
      if (request === this.requests) {
        this.onError(error instanceof Error ? error.message : 'The sound could not be loaded.');
      }
    }
  }
}

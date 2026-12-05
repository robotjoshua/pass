import { parseValue } from 'virtual:pass-runtime';
import { createPlayer } from './create-player';
import { fetchPlayerFile } from './player-file';
import type {
  ControlValue,
  InputName,
  PassPlayer,
  PictureElement,
  PlayerFile,
  SoundSource,
} from './types';

/** The attribute that sets each media input, in place of the file's picture. */
const INPUT_ATTRIBUTES: Readonly<Record<string, InputName>> = {
  'input-a': 'a',
  'input-b': 'b',
  'input-depth': 'depth',
};

/**
 * `<pass-player src="effect.pass-player.json">`: a Player file playing on the
 * page. The element is a block 16:9 in shape until it is sized with CSS.
 *
 * `progress` sets a transition's progress, `input-a`, `input-b` and
 * `input-depth` show a picture of your own by its URL, and every control has
 * an attribute named in the file, such as `grain-amount`. Taking an
 * attribute away returns to what the file holds. The element fires `load`
 * once the stack plays, and `error` with a message if it cannot.
 */
export class PassPlayerElement extends HTMLElement {
  static readonly observedAttributes = ['src', 'progress', ...Object.keys(INPUT_ATTRIBUTES)];

  readonly #root = this.attachShadow({ mode: 'open' });
  #file: PlayerFile | null = null;
  #player: PassPlayer | null = null;
  /** Counts loads, so a file that arrives after a newer one was asked for is dropped. */
  #loads = 0;
  /**
   * The controls' attributes are named by the file, so they cannot be listed
   * in `observedAttributes`; every attribute change is watched instead.
   */
  readonly #watcher = new MutationObserver((changes) => {
    for (const { attributeName } of changes) {
      if (attributeName && attributeName in (this.#file?.controls ?? {})) {
        this.#apply(attributeName);
      }
    }
  });

  connectedCallback(): void {
    this.#watcher.observe(this, { attributes: true });
    void this.#load();
  }

  disconnectedCallback(): void {
    this.#watcher.disconnect();
    this.#stop();
  }

  attributeChangedCallback(name: string): void {
    if (!this.isConnected) {
      return;
    }
    if (name === 'src') {
      void this.#load();
    } else {
      this.#apply(name);
    }
  }

  /** The Player file playing, once it has loaded. */
  get file(): PlayerFile | null {
    return this.#file;
  }

  /** Change a control by its key, such as `uGrainAmount`. */
  set(key: string, value: ControlValue): void {
    this.#player?.set(key, value);
  }

  /** Show an `<img>` or `<video>` element in input `a`, `b` or `depth`. */
  setInput(name: InputName, element: PictureElement): void {
    this.#player?.setInput(name, element);
  }

  /** Show an `<img>` or `<video>` element as one of the timeline's shots, counted from 0. */
  setShot(index: number, element: PictureElement): void {
    this.#player?.setShot(index, element);
  }

  /** Play the timeline. A finished one starts again from the beginning. */
  play(): void {
    this.#player?.play();
  }

  /** Pause the timeline where it is. */
  pause(): void {
    this.#player?.pause();
  }

  /** Go to a moment of the timeline, in seconds from its start. */
  seek(seconds: number): void {
    this.#player?.seek(seconds);
  }

  /** Seconds from the start of the timeline. */
  get currentTime(): number {
    return this.#player?.currentTime ?? 0;
  }

  /** The timeline's length in seconds. */
  get duration(): number {
    return this.#player?.duration ?? 0;
  }

  /** Choose the sound the driven controls follow, or null for none. */
  setAudio(source: SoundSource | null): void {
    this.#player?.setAudio(source);
  }

  /** Load the file `src` names and start playing it, in place of what played before. */
  async #load(): Promise<void> {
    this.#loads += 1;
    const load = this.#loads;
    this.#stop();
    const src = this.getAttribute('src');
    if (!src) {
      return;
    }
    let file: PlayerFile;
    try {
      file = await fetchPlayerFile(new URL(src, document.baseURI).href);
    } catch (error) {
      if (load === this.#loads) {
        this.#fail(error);
      }
      return;
    }
    if (load !== this.#loads || !this.isConnected) {
      return;
    }
    // A fresh canvas each time: the last one's WebGL context was given back.
    const canvas = document.createElement('canvas');
    const style = document.createElement('style');
    style.textContent =
      ':host { display: block; aspect-ratio: 16 / 9; }' +
      'canvas { display: block; width: 100%; height: 100%; }';
    this.#root.replaceChildren(style, canvas);
    try {
      this.#player = createPlayer(canvas, file);
    } catch (error) {
      this.#fail(error);
      return;
    }
    this.#file = file;
    for (const name of [...PassPlayerElement.observedAttributes, ...Object.keys(file.controls)]) {
      if (name !== 'src' && this.hasAttribute(name)) {
        this.#apply(name);
      }
    }
    this.dispatchEvent(new Event('load'));
  }

  /** Stop playing and give the WebGL context back. */
  #stop(): void {
    this.#player?.dispose();
    this.#player = null;
    this.#file = null;
  }

  #fail(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.dispatchEvent(new ErrorEvent('error', { message }));
  }

  /** Bring the player in line with one attribute, or with the file where the attribute is absent. */
  #apply(name: string): void {
    const player = this.#player;
    const file = this.#file;
    if (!player || !file) {
      return;
    }
    const text = this.getAttribute(name);
    const input = INPUT_ATTRIBUTES[name];
    const control = file.controls[name];
    if (input) {
      const url = text ?? file.media[input];
      if (url) {
        const image = new Image();
        // Lets a picture from another site be read, if that site allows it.
        image.crossOrigin = 'anonymous';
        image.addEventListener('load', () => {
          if (this.#player === player) {
            player.setInput(input, image);
          }
        });
        image.src = url;
      }
    } else if (name === 'progress') {
      player.setProgress(text === null ? file.stack.progress : Number(text) || 0);
    } else if (control) {
      const value = text === null ? control.value : parseValue(control.type, text);
      if (value !== null) {
        player.set(control.key, value);
      }
    }
  }
}

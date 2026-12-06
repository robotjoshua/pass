import type { PLAYER_FORMAT } from './player-format';

/** A control's value: a number, a switch, or a pair or a colour as numbers 0-1. */
export type ControlValue = number | boolean | readonly number[];

/** The GLSL type of a control, which says how its attribute is read. */
export type ControlType = 'float' | 'int' | 'bool' | 'vec2' | 'vec3';

/** A stack's media inputs: the main picture, the transition target and the depth map. */
export type InputName = 'a' | 'b' | 'depth';

/** What a media input or a shot can show. */
export type PictureElement = HTMLImageElement | HTMLVideoElement;

/**
 * A sound the controls that follow the sound can listen to: an `<audio>` or
 * `<video>` element, a stream such as a microphone, or an analyser of your own.
 */
export type SoundSource = HTMLMediaElement | MediaStream | AnalyserNode;

/** One control as an element's attribute sets it. */
export interface PlayerControl {
  /** The name `set()` changes it by, such as `uGrainAmount`. */
  readonly key: string;
  readonly type: ControlType;
  /** The value the stack was saved with, which taking the attribute away returns to. */
  readonly value: ControlValue;
}

/**
 * The stack in a Player file, as PASS planned it: every shader exactly as it
 * is sent to the GPU and the draws of a frame in order. The player follows
 * it as it is; only the progress it starts at is read here.
 */
export type PlayerStack = Readonly<Record<string, unknown>> & {
  /** The transition progress the stack starts at, 0-1. */
  readonly progress: number;
};

/** A file PASS exports for this package: a stack and what it needs to play. */
export interface PlayerFile {
  readonly format: typeof PLAYER_FORMAT;
  readonly version: number;
  readonly stack: PlayerStack;
  /** The pictures the stack was designed on, as URLs, or null for none. */
  readonly media: Readonly<Record<InputName, string | null>>;
  /** The pictures of a timeline's shots in order, or null where a shot has none. */
  readonly shots: readonly (string | null)[];
  /** Each control by the attribute that sets it on `<pass-player>`, such as `grain-amount`. */
  readonly controls: Readonly<Record<string, PlayerControl>>;
  /**
   * A still of the stack as PASS showed it when it was exported, as an
   * image's URL, for a page to show where the stack is not playing. Null in
   * a file written without one.
   */
  readonly poster: string | null;
}

/** A stack playing on a canvas. */
export interface PassPlayer {
  /** Change a control by its key, such as `uGrainAmount`. */
  set(key: string, value: ControlValue): void;
  /** Show your own picture in input `a`, `b` or `depth` in place of the file's. */
  setInput(name: InputName, element: PictureElement): void;
  /** Show your own picture as one of the timeline's shots, counted from 0. */
  setShot(index: number, element: PictureElement): void;
  /** Set the transition progress, 0-1. A stack with a timeline takes it from the timeline. */
  setProgress(value: number): void;
  /** Play the timeline. A finished one starts again from the beginning. */
  play(): void;
  /** Pause the timeline where it is. */
  pause(): void;
  /** Go to a moment of the timeline, in seconds from its start. */
  seek(seconds: number): void;
  /** Seconds from the start of the timeline, or 0 without one. */
  readonly currentTime: number;
  /** The timeline's length in seconds, or 0 without one. */
  readonly duration: number;
  /** Choose the sound the driven controls follow, or null for none. */
  setAudio(source: SoundSource | null): void;
  /**
   * Draw at least this many pixels wide however small the canvas is on the
   * page, the height following the canvas's shape. A simulation's patterns
   * are measured in its own pixels, so one drawn much smaller than it was
   * made looks coarser and runs differently; give it the width it was made
   * at, such as its poster's. 0, the default, draws at the canvas's size.
   */
  setMinimumWidth(pixels: number): void;
  /** Stop drawing and give the canvas's WebGL context back to the browser. */
  dispose(): void;
}

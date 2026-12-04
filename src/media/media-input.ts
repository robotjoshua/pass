/**
 * The media inputs: A is the main picture, B is the transition target, and
 * depth is a grey picture that says how far away each part of a scene is.
 */
export type InputSlot = 'a' | 'b' | 'depth';

/**
 * Which end of a depth map is close to the camera. Depth maps from phones
 * and from depth-estimating software draw near things white. A mist or Z
 * pass rendered in Blender draws far things white.
 */
export type DepthWhite = 'near' | 'far';

/**
 * How a picture that is not the frame's shape is placed in it. `fill` crops
 * it so no part of the frame is empty; `whole` shrinks it until all of it
 * shows, with black around it.
 */
export type FitMode = 'fill' | 'whole';

/** What every picture source gives the renderer, whatever kind it is. */
interface MediaBase {
  /** Short name shown in the interface, such as a file name. */
  readonly label: string;
  /** The element WebGL reads pixels from. */
  readonly element: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement;
  /** True when the pixels change all the time and are re-read every frame. */
  readonly dynamic: boolean;
  /**
   * A count that goes up each time the pixels change. The renderer reads the
   * element again when it sees a new number, so a source that changes now
   * and then, such as text being typed, costs nothing in between.
   */
  readonly revision: number;
  /** Current pixel width, or 0 while there is no picture yet. */
  readonly width: number;
  /** Current pixel height, or 0 while there is no picture yet. */
  readonly height: number;
  /**
   * Bring the picture up to date for a moment in time and a frame size,
   * before the frame is drawn. Sources that never change leave this out.
   */
  update?(seconds: number, frameWidth: number, frameHeight: number): void;
  /** Release everything the input holds: object URLs, playback, camera tracks. */
  dispose(): void;
}

/** A still image, a video file, or a live picture from a camera or the screen. */
export interface PictureInput extends MediaBase {
  readonly kind: 'image' | 'video' | 'webcam' | 'screen';
}

/** Frames shown one after another: an animated image or a set of files. */
export interface SequenceInput extends MediaBase {
  readonly kind: 'sequence';
  readonly frameCount: number;
  /**
   * Frames per second, or null for an animated image, which carries a
   * duration for each of its frames.
   */
  readonly frameRate: number | null;
  setFrameRate(framesPerSecond: number): void;
}

/** How a line of text is set. Sizes are fractions of the frame's height. */
export interface TextSettings {
  readonly text: string;
  /** A CSS font family name. */
  readonly family: string;
  /** 100 (thin) to 900 (black). Fonts with one weight ignore it. */
  readonly weight: number;
  /** The height of the letters, as a fraction of the frame's height. */
  readonly size: number;
  /** Extra space between letters, as a fraction of the letter size. */
  readonly tracking: number;
  /** The distance from one line to the next, as a multiple of the letter size. */
  readonly leading: number;
  readonly align: 'left' | 'center' | 'right';
  /** The colour of the letters, as `#rrggbb`. */
  readonly color: string;
  /** The colour behind them, as `#rrggbb`. */
  readonly background: string;
}

/** Text typed into PASS and drawn at the size of the frame. */
export interface TextInput extends MediaBase {
  readonly kind: 'text';
  readonly settings: TextSettings;
  setSettings(settings: TextSettings): void;
}

/**
 * A picture source the renderer can read. The renderer only needs to know how
 * to get pixels out of it and when those pixels change.
 */
export type MediaInput = PictureInput | SequenceInput | TextInput;

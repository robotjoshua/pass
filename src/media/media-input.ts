import type { Drive } from './audio-drive';
import type { Model } from './model';
import type { CameraControl } from './model-camera';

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

/** What every source gives the renderer, whatever kind it is. */
interface SourceBase {
  /** Short name shown in the interface, such as a file name. */
  readonly label: string;
  /**
   * True when the pixels change all the time on their own, as a video or a
   * camera does. Such a picture gets no mipmaps, which would cost more to
   * build on every new frame than they gain.
   */
  readonly dynamic: boolean;
  /**
   * A count that goes up each time the picture changes. The renderer reads
   * the source again only when it sees a new number, so text being typed
   * costs nothing in between, and a 30 fps video is read 30 times a second
   * however fast PASS draws.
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

/** A source whose picture is an element the renderer copies pixels from. */
interface MediaBase extends SourceBase {
  /** The element WebGL reads pixels from. */
  readonly element: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement;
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
 * How a colour field is painted: one flat colour, a blend along a straight
 * line, or a blend outward from the middle of the frame.
 */
export type ColorFieldStyle = 'solid' | 'linear' | 'radial';

/** The settings of a colour field. */
export interface ColorFieldSettings {
  readonly style: ColorFieldStyle;
  /** The solid colour, or where a gradient starts, as `#rrggbb`. */
  readonly from: string;
  /** Where a gradient ends, as `#rrggbb`. A solid field does not use it. */
  readonly to: string;
  /**
   * Which way a linear gradient runs, in degrees counted anticlockwise from
   * pointing right: 0 runs left to right, 90 bottom to top.
   */
  readonly angle: number;
}

/** A flat colour or a gradient, drawn at the size of the frame. */
export interface ColorFieldInput extends MediaBase {
  readonly kind: 'color-field';
  readonly settings: ColorFieldSettings;
  setSettings(settings: ColorFieldSettings): void;
}

/** How a 3D model is looked at. Angles are in degrees. */
export interface ModelSettings {
  /** How fast the camera circles the model, in degrees a second. 0 holds it still. */
  readonly spin: number;
  /** How far round the model the camera starts, to the right. */
  readonly rotate: number;
  /** How far the camera is raised above the model, or lowered below it. */
  readonly tilt: number;
  /** How far back the camera stands. At 1 the model just fills the frame. */
  readonly distance: number;
  /** The angle the lens takes in from top to bottom. Small is a long lens. */
  readonly lens: number;
  /** Where the main light stands, as an angle round the model from the camera. */
  readonly light: number;
  /** The colour behind the model, as red, green and blue from 0 to 1. */
  readonly background: readonly [number, number, number];
  /**
   * Which of the model's animations plays, as a place in its list, or -1 to
   * hold it in its rest pose. A model with none ignores this.
   */
  readonly animation: number;
  /** How fast the animation plays. 1 is as it was made, 0 holds it still. */
  readonly speed: number;
  /**
   * The weight of each of the model's shape keys, by its place in the
   * model's list. A key that is left out, or null, keeps the weight the file
   * gives it.
   */
  readonly shapes: readonly (number | null)[];
  /** The shape keys that follow the sound, by their place in the model's list. */
  readonly shapeDrives: ReadonlyMap<number, Drive>;
  /** The sliders of the view that follow the sound. */
  readonly cameraDrives: ReadonlyMap<CameraControl, Drive>;
}

/** What the renderer needs to draw a model from where the camera is now. */
export interface ModelView {
  /** The camera's place and lens as one matrix, world space to the screen. */
  readonly viewProjection: Float32Array;
  /** Where the camera is, x, y, z. */
  readonly eye: Float32Array;
  /** The direction the main light comes from, x, y, z, one unit long. */
  readonly light: Float32Array;
  /**
   * The nearest and the farthest distance from the camera that the model
   * reaches. Its depth map runs from black at the first to white at the second.
   */
  readonly range: Float32Array;
}

/**
 * A 3D model. It has no element to copy pixels from: the renderer draws its
 * meshes straight into the input's texture, from the view worked out here.
 */
export interface ModelInput extends SourceBase {
  readonly kind: 'model';
  readonly model: Model;
  readonly settings: ModelSettings;
  readonly view: ModelView;
  setSettings(settings: ModelSettings): void;
  /**
   * Hold a shape key at a weight for the coming frame, leaving the settings
   * as they are. This is how the sound moves a key that follows it.
   */
  driveShape(index: number, weight: number): void;
  /**
   * Hold a slider of the view at a value for the coming frame, leaving the
   * settings as they are, for a slider that follows the sound.
   */
  driveCamera(control: CameraControl, value: number): void;
}

/** A source with an element the renderer copies pixels from. */
export type PixelInput = PictureInput | SequenceInput | TextInput | ColorFieldInput;

/**
 * The depth map of the 3D model in input A or B, for the depth input. It
 * holds nothing itself: the renderer writes the model's depth as it draws the
 * model, so the two always match.
 */
export interface ModelDepthInput extends SourceBase {
  readonly kind: 'model-depth';
  /** The input whose model this is the depth of. */
  readonly of: 'a' | 'b';
}

/**
 * A source the renderer can show. For most it only needs to know how to get
 * pixels out of an element and when those pixels change; a model it draws.
 */
export type MediaInput = PixelInput | ModelInput | ModelDepthInput;

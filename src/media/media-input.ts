/** The two media inputs: A is the main picture, B is the transition target. */
export type InputSlot = 'a' | 'b';

/**
 * A picture source the renderer can read: a still image, a video file or the
 * webcam. The renderer only needs to know how to get pixels out of it and
 * whether those pixels change from frame to frame.
 */
export interface MediaInput {
  readonly kind: 'image' | 'video' | 'webcam';
  /** Short name shown in the interface, such as a file name. */
  readonly label: string;
  /** The element WebGL reads pixels from. */
  readonly element: HTMLImageElement | HTMLVideoElement;
  /** True when the pixels change over time and must be re-read every frame. */
  readonly dynamic: boolean;
  /** Current pixel width, or 0 while a video has not produced a frame yet. */
  readonly width: number;
  /** Current pixel height, or 0 while a video has not produced a frame yet. */
  readonly height: number;
  /** Release everything the input holds: object URLs, playback, camera tracks. */
  dispose(): void;
}

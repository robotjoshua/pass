/**
 * The sliders of a model's view that the sound can move, by the name each
 * has in the model's settings. Spin is left out: it is a speed, and the
 * camera's angle is that speed times the time, so a change in it would jump
 * the camera rather than swing it. Rotate is the one to drive for a swing.
 */
export type CameraControl = 'rotate' | 'tilt' | 'distance' | 'lens' | 'light';

/** One slider of a model's view: what it is called and how far it reaches. */
export interface CameraSlider {
  readonly id: CameraControl;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

/** How far the camera can be raised or lowered, short of straight up or down. */
const TILT_LIMIT = 85;

/**
 * The sliders, in the order the panel shows them. The panel builds its
 * controls from this list and the render loop reads the ranges from it, so
 * the sound can never push a slider past where a hand could put it.
 */
export const CAMERA_SLIDERS: readonly CameraSlider[] = [
  { id: 'rotate', label: 'Rotate', min: -180, max: 180, step: 1 },
  { id: 'tilt', label: 'Tilt', min: -TILT_LIMIT, max: TILT_LIMIT, step: 1 },
  { id: 'distance', label: 'Distance', min: 0.5, max: 3, step: 0.01 },
  { id: 'lens', label: 'Lens', min: 10, max: 90, step: 1 },
  { id: 'light', label: 'Light', min: -180, max: 180, step: 1 },
];

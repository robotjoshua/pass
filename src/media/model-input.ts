import type { FindFile } from './gltf-buffers';
import { fileName } from './gltf-buffers';
import { readGltf } from './gltf';
import { identity, lookAt, multiply, perspective } from './matrix';
import type { ModelDepthInput, ModelInput, ModelSettings } from './media-input';
import type { Model, ModelAnimation } from './model';
import type { CameraControl } from './model-camera';
import { CAMERA_SLIDERS } from './model-camera';
import { createPose } from './model-animation';
import { shapeAllowance } from './model-shapes';

/** How a model is looked at when it is first loaded. */
export const DEFAULT_MODEL: ModelSettings = {
  spin: 20,
  rotate: 30,
  tilt: 15,
  distance: 1,
  lens: 35,
  light: -40,
  background: [0, 0, 0],
  animation: 0,
  speed: 1,
  shapes: [],
  shapeDrives: new Map(),
  cameraDrives: new Map(),
};

/** How high the main light stands above the model, in degrees. */
const LIGHT_HEIGHT = 40;

/** The frame size assumed until the first frame says otherwise. */
const START_WIDTH = 1280;
const START_HEIGHT = 720;

const MODEL_FILE = /\.(glb|gltf)$/i;

function radians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * What to tell the user when a model was loaded without some of its
 * pictures, or null when it has them all.
 */
export function describeMissingTextures(input: ModelInput): string | null {
  const missing = input.model.missingTextures;
  const [first] = missing;
  if (first === undefined) {
    return null;
  }
  const what = missing.length === 1 ? first : `${String(missing.length)} of its textures`;
  // Only a `.gltf` keeps pictures in files of their own.
  const advice = /\.gltf$/i.test(input.label)
    ? ' Choose the files beside a .gltf together with it.'
    : '';
  return `${input.label} is shown without ${what}.${advice}`;
}

/** True for a file that holds a glTF model, going by its name. */
export function isModelFile(file: File): boolean {
  // Browsers give these files no type, or one of several, so the name decides.
  return MODEL_FILE.test(file.name);
}

/**
 * Load a model the user dropped or picked. A `.glb` is one file. A `.gltf`
 * may keep its numbers and pictures in files beside it, which have to be
 * chosen together with it.
 */
export async function loadModelFromFiles(files: readonly File[]): Promise<ModelInput> {
  const main = files.find(isModelFile);
  if (!main) {
    throw new Error('No model file was chosen.');
  }
  const find: FindFile = (uri) => files.find((file) => file.name === fileName(uri)) ?? null;
  return createModelInput(main.name, await readGltf(main.name, await main.arrayBuffer(), find));
}

/** Load a model that ships with PASS, such as a sample from `public/`. */
export async function loadModelFromUrl(url: string, label: string): Promise<ModelInput> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${label} could not be loaded.`);
  }
  return createModelInput(label, await readGltf(label, await response.arrayBuffer(), () => null));
}

/**
 * The depth of the model in input A or B, as a source for the depth input.
 * The renderer fills it in from that model's own draw.
 */
export function createModelDepthInput(of: 'a' | 'b'): ModelDepthInput {
  return {
    kind: 'model-depth',
    label: `Depth of ${of.toUpperCase()}`,
    of,
    dynamic: false,
    revision: 0,
    width: 0,
    height: 0,
    dispose: () => {
      // It holds nothing of its own to release.
    },
  };
}

/**
 * A model as a media source. It keeps the camera: each frame it works out
 * where the camera stands and the matrix that takes the model's points to
 * the screen, and the renderer draws from that. It also keeps the clock of
 * the model's animation and the weights of its shape keys, and poses the
 * model for each frame's moment. A slider of the view or a shape key that
 * follows the sound is held where the sound puts it, frame by frame.
 */
export function createModelInput(
  label: string,
  model: Model,
  initial: ModelSettings = DEFAULT_MODEL,
): ModelInput {
  let settings = initial;
  let revision = 0;
  let width = START_WIDTH;
  let height = START_HEIGHT;
  // What the view was last worked out for, so a still camera costs nothing.
  let shownAngle = Number.NaN;
  let changed = true;
  // The clip and the moment in it the model was last posed for.
  const pose = createPose(model);
  // No moment to begin with, so the first frame poses the model whatever
  // pose it was left in.
  let shownClip: ModelAnimation | null = null;
  let shownMoment = Number.NaN;
  // The weight each shape key has this frame, or not-a-number for a key that
  // is left as the file has it, and whether any has changed since the pose.
  const weights = new Float32Array(model.shapes.length);
  let reshaped = false;
  // The ball the camera frames. It grows past the model's own when the
  // shape keys are set to push the surface farther out than the file does.
  let radius = model.radius;
  /** Take the shape keys from the settings, which lets go of any the sound was holding. */
  const takeShapes = (): void => {
    for (let index = 0; index < weights.length; index += 1) {
      weights[index] = settings.shapes[index] ?? Number.NaN;
    }
    reshaped = true;
    const clip = model.animations[settings.animation] ?? null;
    radius =
      model.radius + shapeAllowance(model.shapes, settings.shapes, settings.shapeDrives, clip);
  };
  takeShapes();
  // Where each slider of the view stands this frame: where the settings put
  // it, unless the sound is holding it somewhere else.
  const live: Record<CameraControl, number> = {
    rotate: settings.rotate,
    tilt: settings.tilt,
    distance: settings.distance,
    lens: settings.lens,
    light: settings.light,
  };

  // Made once and written into every frame, so a frame creates nothing.
  const view = {
    viewProjection: identity(),
    eye: new Float32Array(3),
    light: new Float32Array(3),
    range: new Float32Array(2),
  };
  const camera = identity();
  const lens = identity();

  /** Point `out` along a direction given as an angle round the model and a height. */
  const aim = (out: Float32Array, round: number, up: number): void => {
    out[0] = Math.cos(up) * Math.sin(round);
    out[1] = Math.sin(up);
    out[2] = Math.cos(up) * Math.cos(round);
  };

  return {
    kind: 'model',
    label,
    model,
    dynamic: false,
    view,
    get settings() {
      return settings;
    },
    get revision() {
      return revision;
    },
    get width() {
      return width;
    },
    get height() {
      return height;
    },
    setSettings: (next) => {
      // The clip counts too: the keys it animates are its to set.
      const sameShapes =
        next.shapes === settings.shapes &&
        next.shapeDrives === settings.shapeDrives &&
        next.animation === settings.animation;
      settings = next;
      changed = true;
      // Back to where the settings put them, which lets go of any slider the
      // sound was holding. One that still follows it is set again before the
      // next frame.
      for (const { id } of CAMERA_SLIDERS) {
        live[id] = settings[id];
      }
      if (!sameShapes) {
        takeShapes();
      }
    },
    driveCamera: (control, value) => {
      // A sound that has gone quiet sets the same value every frame, and
      // the view is then not worked out again.
      if (live[control] !== value) {
        live[control] = value;
        changed = true;
      }
    },
    driveShape: (index, weight) => {
      // The weights are kept as 32-bit floats, so the new one is rounded the
      // same way before the two are compared. A sound that has gone quiet
      // then leaves the model alone.
      const rounded = Math.fround(weight);
      if (index < weights.length && weights[index] !== rounded) {
        weights[index] = rounded;
        reshaped = true;
      }
    },
    update: (seconds, frameWidth, frameHeight) => {
      const angle = radians(live.rotate + settings.spin * seconds);
      // The clip plays round and round: the moment is the time, at the
      // chosen speed, with whole plays of the clip taken off.
      const clip = model.animations[settings.animation] ?? null;
      const length = clip?.duration ?? 0;
      const moment = length > 0 ? (seconds * settings.speed) % length : 0;
      const moved = clip !== shownClip || moment !== shownMoment || reshaped;
      if (
        !changed &&
        !moved &&
        angle === shownAngle &&
        frameWidth === width &&
        frameHeight === height
      ) {
        return;
      }
      if (moved) {
        pose.update(clip, moment, weights);
        shownClip = clip;
        shownMoment = moment;
        reshaped = false;
      }
      changed = false;
      shownAngle = angle;
      width = frameWidth;
      height = frameHeight;

      // The lens angle is measured from top to bottom. In a frame taller
      // than it is wide the angle from side to side is the smaller one, and
      // the model has to fit inside whichever is smaller.
      const aspect = width / height;
      const half = radians(live.lens) / 2;
      const narrow = Math.min(half, Math.atan(Math.tan(half) * aspect));
      // Stand back far enough for the ball that holds the model to touch
      // the edges of what the lens sees.
      const distance = (radius / Math.sin(narrow)) * live.distance;

      aim(view.eye, angle, radians(live.tilt));
      for (let axis = 0; axis < 3; axis += 1) {
        view.eye[axis] = (model.center[axis] ?? 0) + (view.eye[axis] ?? 0) * distance;
      }
      // The light keeps its place beside the camera as the camera circles,
      // which is how a turntable looks under studio lights.
      aim(view.light, angle + radians(live.light), radians(LIGHT_HEIGHT));

      // Draw only the slab of space the model is in. The tighter the slab,
      // the more exactly the depth buffer can tell near from far.
      const near = Math.max(distance - radius, radius * 0.01);
      const far = distance + radius;
      view.range[0] = near;
      view.range[1] = far;
      lookAt(camera, view.eye, model.center);
      perspective(lens, half * 2, aspect, near, far);
      multiply(view.viewProjection, lens, camera);
      revision += 1;
    },
    dispose: () => {
      model.dispose();
    },
  };
}

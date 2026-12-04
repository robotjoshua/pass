import type { FindFile } from './gltf-buffers';
import { fileName } from './gltf-buffers';
import { readGltf } from './gltf';
import { identity, lookAt, multiply, perspective } from './matrix';
import type { ModelInput, ModelSettings } from './media-input';
import type { Model } from './model';

/** How a model is looked at when it is first loaded. */
export const DEFAULT_MODEL: ModelSettings = {
  spin: 20,
  rotate: 30,
  tilt: 15,
  distance: 1,
  lens: 35,
  light: -40,
  background: [0, 0, 0],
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
 * A model as a media source. It keeps the camera: each frame it works out
 * where the camera stands and the matrix that takes the model's points to
 * the screen, and the renderer draws from that.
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

  // Made once and written into every frame, so a frame creates nothing.
  const view = { viewProjection: identity(), eye: new Float32Array(3), light: new Float32Array(3) };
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
      settings = next;
      changed = true;
    },
    update: (seconds, frameWidth, frameHeight) => {
      const angle = radians(settings.rotate + settings.spin * seconds);
      if (!changed && angle === shownAngle && frameWidth === width && frameHeight === height) {
        return;
      }
      changed = false;
      shownAngle = angle;
      width = frameWidth;
      height = frameHeight;

      // The lens angle is measured from top to bottom. In a frame taller
      // than it is wide the angle from side to side is the smaller one, and
      // the model has to fit inside whichever is smaller.
      const aspect = width / height;
      const half = radians(settings.lens) / 2;
      const narrow = Math.min(half, Math.atan(Math.tan(half) * aspect));
      // Stand back far enough for the ball that holds the model to touch
      // the edges of what the lens sees.
      const distance = (model.radius / Math.sin(narrow)) * settings.distance;

      aim(view.eye, angle, radians(settings.tilt));
      for (let axis = 0; axis < 3; axis += 1) {
        view.eye[axis] = (model.center[axis] ?? 0) + (view.eye[axis] ?? 0) * distance;
      }
      // The light keeps its place beside the camera as the camera circles,
      // which is how a turntable looks under studio lights.
      aim(view.light, angle + radians(settings.light), radians(LIGHT_HEIGHT));

      // Draw only the slab of space the model is in. The tighter the slab,
      // the more exactly the depth buffer can tell near from far.
      const near = Math.max(distance - model.radius, model.radius * 0.01);
      const far = distance + model.radius;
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

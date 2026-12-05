import { debounce } from '../editor/debounce';
import type { Drive } from '../media/audio-drive';
import { recallScratch, rememberScratch } from '../presets/scratch-storage';
import { Renderer } from '../renderer/renderer';
import type { UniformBinding } from '../renderer/uniforms';
import scratchTemplate from '../shaders/scratch.frag?raw';
import type { Layer } from '../stack/layer';
import { singleLayer, singleOutput } from '../stack/single-layer';
import { el } from './dom';

/** The id the scratch has wherever a layer id is expected: its renderer, the editor, the readout. */
export const SCRATCH_ID = 'scratch';

/** How long the scratch must be left alone before it is saved in the browser. */
const REMEMBER_DELAY_MS = 500;

/**
 * The scratch: one shader written away from the stack, drawn on a canvas and
 * by a renderer of its own, so trying something there never touches the
 * stack or its feedback history. It is kept in the browser between visits.
 */
export interface Scratch {
  /** The canvas the scratch draws into, laid over the preview's own. */
  readonly canvas: HTMLCanvasElement;
  readonly renderer: Renderer;
  /** The shader as a layer of its own, with the values and drives set on it. */
  readonly layer: Layer;
  /**
   * The layer the shader was opened from, which Save to layer writes back
   * to, or null for a scratch that was written here.
   */
  readonly origin: string | null;
  /** Take over a layer's shader, values and drives, remembering where they came from. */
  openLayer(layer: Layer): void;
  /** Forget the layer the shader was opened from, as when it is removed. */
  forgetOrigin(): void;
  /** Start again from the starting shader, with no values, drives or origin, as for a new stack. */
  reset(): void;
  setSource(source: string): void;
  /** Remember a value the user set, or pass null to return it to the shader's default. */
  setValue(name: string, binding: UniformBinding | null): void;
  setValues(values: ReadonlyMap<string, UniformBinding>): void;
  setDrive(name: string, drive: Drive | null): void;
}

/**
 * Make the scratch from the last visit's, or from the starting shader, or
 * return null if the browser will not give PASS a second WebGL2 context.
 */
export function createScratch(): Scratch | null {
  const canvas = el('canvas', {
    class: 'preview__canvas',
    attrs: { 'aria-label': 'Scratch preview' },
  });
  // The preview shows the stack until the scratch is asked for.
  canvas.hidden = true;
  const renderer = Renderer.create(canvas);
  if (!renderer) {
    return null;
  }

  const recalled = recallScratch();
  let layer = singleLayer(SCRATCH_ID, recalled?.layer.source ?? scratchTemplate, recalled?.layer);
  let origin = recalled?.origin ?? null;
  renderer.setStack([layer], singleOutput(SCRATCH_ID));

  const remember = debounce(() => {
    rememberScratch({ layer, origin });
  }, REMEMBER_DELAY_MS);
  /** Keep a changed scratch. The renderer's values are set by whoever changed them. */
  const keep = (next: Layer): void => {
    layer = next;
    remember();
  };
  /**
   * Keep a scratch whose shader changed. The shader decides which inputs
   * there are, so the renderer is given the layer again to wire them.
   */
  const rewire = (next: Layer): void => {
    keep(next);
    renderer.setStack([layer], singleOutput(SCRATCH_ID));
  };

  return {
    canvas,
    renderer,
    get layer() {
      return layer;
    },
    get origin() {
      return origin;
    },
    openLayer: (from) => {
      origin = from.id;
      rewire(singleLayer(SCRATCH_ID, from.source, from));
    },
    forgetOrigin: () => {
      origin = null;
      remember();
    },
    reset: () => {
      origin = null;
      rewire(singleLayer(SCRATCH_ID, scratchTemplate));
    },
    setSource: (source) => {
      rewire(singleLayer(SCRATCH_ID, source, layer));
    },
    setValue: (name, binding) => {
      const values = new Map(layer.values);
      if (binding) {
        values.set(name, binding);
      } else {
        values.delete(name);
      }
      keep({ ...layer, values });
    },
    setValues: (values) => {
      keep({ ...layer, values: new Map(values) });
    },
    setDrive: (name, drive) => {
      const drives = new Map(layer.drives);
      if (drive) {
        drives.set(name, drive);
      } else {
        drives.delete(name);
      }
      keep({ ...layer, drives });
    },
  };
}

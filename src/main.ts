import { FileOutput, Keyboard } from 'lucide';
import { createControlsPanel } from './controls/controls-panel';
import { parseUniforms } from './controls/uniform-parser';
import type { FloatSpec, IntSpec, UniformSpec } from './controls/uniform-spec';
import { isDefault, resolveBindings } from './controls/uniform-values';
import { debounce } from './editor/debounce';
import type { ShaderError } from './editor/shader-errors';
import { parseShaderErrors } from './editor/shader-errors';
import { buildGraph, sourceOf, targetOf } from './graph/graph-model';
import { createGraphView } from './graph/graph-view';
import { AudioBands } from './media/audio-bands';
import type { Drive } from './media/audio-drive';
import { drivenValue } from './media/audio-drive';
import { loadAudioFile, loadBeat, loadMicrophone } from './media/audio-input';
import { AudioSource } from './media/audio-source';
import { createColorFieldInput, DEFAULT_COLOR_FIELD } from './media/color-field-input';
import { watchFileDrops } from './media/drop-target';
import { loadMediaFromFiles, loadSample, loadScreen, loadWebcam } from './media/load-media';
import type {
  ColorFieldSettings,
  DepthWhite,
  FitMode,
  InputSlot,
  MediaInput,
  ModelInput,
  TextSettings,
} from './media/media-input';
import { MediaInputs } from './media/media-inputs';
import { watchPointer } from './media/pointer';
import { createModelDepthInput, describeMissingTextures, isModelFile } from './media/model-input';
import type { CameraControl } from './media/model-camera';
import { CAMERA_SLIDERS } from './media/model-camera';
import { shapeRange } from './media/model-shapes';
import { DEPTH_SAMPLES, MODEL_SAMPLES, SAMPLES } from './media/samples';
import { createTextInput, DEFAULT_TEXT, loadFontFile } from './media/text-input';
import { TimelinePlayer } from './media/timeline-player';
import { AutoScale } from './perf/auto-scale';
import { FrameTimer } from './perf/frame-timer';
import type { ReadoutMode } from './perf/perf-settings';
import { READOUT_MODES, loadPerfSettings, savePerfSettings } from './perf/perf-settings';
import type { SavedInputs, SlotRecord, SoundRecord } from './presets/saved-inputs';
import {
  STARTING_INPUTS,
  fontPath,
  inputFiles,
  mediaPath,
  recordSlot,
  recordSound,
} from './presets/saved-inputs';
import { fetchLinkedStack } from './presets/stack-link';
import { buildComposition } from './presets/composition-stack';
import { COMPOSITIONS, compositionStill } from './presets/compositions';
import { isStackFile, recallSession, recallStack, rememberStack } from './presets/stack-storage';
import type { FrameInputs } from './renderer/frame-inputs';
import { TICK } from './renderer/frame-inputs';
import type { Quality } from './renderer/prelude';
import { assembleSource } from './renderer/prelude';
import { readShaderTraits } from './renderer/shader-traits';
import { startRenderLoop } from './renderer/render-loop';
import { Renderer } from './renderer/renderer';
import type { Effect } from './shaders/effects';
import { EFFECTS, FIRST_EFFECT_ID, findEffect } from './shaders/effects';
import type { ShaderHeader } from './shaders/shader-header';
import { parseShaderHeader } from './shaders/shader-header';
import type { MaskChoice, MaskView } from './controls/mask-group';
import type { Layer, Point, Source } from './stack/layer';
import { LAYER_MASK, sameSource } from './stack/layer';
import { dependsOn } from './stack/topology';
import { fieldByKind } from './stack/fields';
import { DEPTH_INPUT, SECOND_INPUT, outputField, parseSockets } from './stack/sockets';
import { createStack } from './stack/stack';
import type { Key, Shot, ShotSource, Timeline } from './stack/timeline';
import {
  DURATION,
  EASINGS,
  HOLD,
  KEY_TIME,
  addShot,
  changeKey,
  changeShot,
  changeTransition,
  moveShot,
  removeKey,
  removeShot,
  removeTrack,
  sampleKeys,
  setKey,
  trackOf,
  transitionLength,
} from './stack/timeline';
import { createShell } from './ui/app-shell';
import type { ScratchLink } from './assist/scratch-link';
import type { AssistPanel } from './ui/assist-panel';
import { createAudioRow } from './ui/audio-row';
import { createCodePanel } from './ui/code-panel';
import { emptyState, iconButton } from './ui/dom';
import type { ExportDialog } from './ui/export-dialog';
import type { InfoPasses, InfoSocket } from './ui/info-panel';
import { renderInfoPanel } from './ui/info-panel';
import type { ShotOnShow } from './ui/input-panel';
import { createInputPanel } from './ui/input-panel';
import type { PreviewView, RightTab } from './ui/layout-store';
import { createLibraryPanel, groupEffects } from './ui/library-panel';
import { createPerfControls } from './ui/perf-controls';
import { createPerfReadout } from './ui/perf-readout';
import type { FieldChoice } from './ui/preview-bar';
import { createPreviewBar } from './ui/preview-bar';
import { createCompareOverlay } from './ui/compare-overlay';
import type { Scratch } from './ui/scratch';
import { SCRATCH_ID, createScratch } from './ui/scratch';
import { createShortcutSheet } from './ui/shortcut-sheet';
import type { Shortcut } from './ui/shortcuts';
import { formatModifier, installShortcuts } from './ui/shortcuts';
import { createStackPanel } from './ui/stack-panel';
import type { KeptFiles, MissingInputs, WorkingStack } from './ui/stack-menu';
import { createStackMenu } from './ui/stack-menu';
import { openCompositionsDialog } from './ui/compositions-dialog';
import { capturePreviewStill } from './ui/preview-still';
import type { KeyView, ShotChoice } from './ui/timeline-strip';
import { createTimelineStrip } from './ui/timeline-strip';
import { installTooltips } from './ui/tooltip';

/** The files a shot can be made from: pictures, videos and the frames of a sequence. */
const SHOT_FILE_TYPES = 'image/*,video/*';

/** The inputs that can hold a 3D model. */
const MODEL_SLOTS = ['a', 'b'] as const;

/** Every media input, and the letter each is known by in a message. */
const INPUT_SLOTS = ['a', 'b', 'depth'] as const;
const SLOT_LETTERS: Readonly<Record<InputSlot, string>> = { a: 'A', b: 'B', depth: 'D' };

/** Why there is no scratch, when the browser will not give PASS a second WebGL2 context. */
const SCRATCH_REFUSED = 'The scratch needs a second WebGL2 context, which the browser refused.';

/** How long typing must pause before the shader is recompiled. */
const COMPILE_DELAY_MS = 300;

/** How long the stack must be left alone before it is saved in the browser. */
const REMEMBER_DELAY_MS = 500;

/**
 * How long changes must pause before the stack is compared with its saved
 * copy, which writes it out in full, so dragging a slider does not do that
 * every frame.
 */
const CHECK_DELAY_MS = 150;

/**
 * How often the performance readout is brought up to date. Figures that
 * change every frame cannot be read, and the render loop never touches the
 * page.
 */
const READOUT_INTERVAL_MS = 250;

/**
 * How often the automatic render scale looks at the frame's cost. Twice a
 * second is often enough to follow a stack that got heavier, and seldom
 * enough that each look sees fresh timings.
 */
const AUTO_SCALE_INTERVAL_MS = 500;

/**
 * A slider that something moves each frame, the sound, the timeline's keys
 * or both, with what is needed to move it.
 */
interface DrivenControl {
  /** The renderer that draws the layer: the stack's, or the scratch's. */
  readonly renderer: Renderer;
  readonly layerId: string;
  /** The uniform the slider sets. */
  readonly name: string;
  /** The value the user set, which the slider keeps when no key moves it. */
  readonly base: number;
  readonly min: number;
  readonly max: number;
  /** How it follows the sound, around its value of the moment, or null. */
  readonly drive: Drive | null;
  /** Its keys on the timeline, which set its value while the timeline plays, or null. */
  readonly keys: readonly Key[] | null;
}

/** A moment of the timeline rounded to the step keys sit on. */
function keyMoment(seconds: number): number {
  const stepped = Math.round(seconds / KEY_TIME.step) * KEY_TIME.step;
  return Number(Math.min(KEY_TIME.max, Math.max(KEY_TIME.min, stepped)).toFixed(2));
}

/** A model's shape key that follows the sound, with what is needed to move it each frame. */
interface DrivenShape {
  readonly input: ModelInput;
  /** The key, as a place in the model's list. */
  readonly index: number;
  /** The weight the user set, which the sound moves the key away from. */
  readonly base: number;
  readonly min: number;
  readonly max: number;
  readonly drive: Drive;
}

/** A slider of a model's view that follows the sound, with what is needed to move it each frame. */
interface DrivenCamera {
  readonly input: ModelInput;
  readonly control: CameraControl;
  /** The value the user set, which the sound moves the slider away from. */
  readonly base: number;
  readonly min: number;
  readonly max: number;
  readonly drive: Drive;
}

/** What the last compile of a layer produced. */
interface LayerCompile {
  /** The exact text sent to the GPU. */
  readonly compiled: string;
  /** The lines of that text PASS added, counted from 1. */
  readonly addedLines: readonly number[];
  readonly errors: readonly ShaderError[];
  /** The controls and description of the last version that compiled. */
  readonly specs: readonly UniformSpec[];
  readonly header: ShaderHeader;
}

/**
 * Start the service worker that makes a build of PASS an app that installs
 * and works offline (see `vite-app.ts`). It is started once the studio has
 * opened, with a linked stack and its pictures: on a first visit it copies
 * every file of PASS, several megabytes, and on a slow connection that
 * download would hold up what the visitor came to see. The dev server has
 * no worker.
 */
function keepOfflineCopy(): void {
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    // PASS works the same without the worker, only not offline, so a
    // browser that refuses it is left to carry on.
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined);
  }
}

/**
 * Application entry point: builds the interface, starts the renderer and
 * connects the two through the stack.
 *
 * Changes flow one way. The interface asks the stack to change, the stack
 * reports what changed, and the listener below brings the renderer and the
 * panels up to date.
 */
function start(): void {
  const root = document.querySelector('#app');
  if (!(root instanceof HTMLElement)) {
    throw new Error('Missing required element: #app');
  }

  const shell = createShell(root);
  installTooltips();

  // One object reused every frame, so the render loop allocates nothing.
  const frame: FrameInputs = {
    time: 0,
    mouseX: 0.5,
    mouseY: 0.5,
    progress: 0,
    sound: new Float32Array(4),
  };
  /** Where the Progress slider is, which transitions follow while no timeline plays. */
  let sliderProgress = 0;
  /**
   * The stack's own clock, which `uTime` and the simulations follow: the
   * loop's time less any time spent held. Holding stops it, and a step moves
   * it on by exactly one tick while held.
   */
  let stackTime = 0;
  /** The loop's time at the last frame, or null before the first. */
  let loopTime: number | null = null;
  let held = false;
  /** Whether the next frame moves held time on by one tick. */
  let stepping = false;
  /** The field shown in place of the result, as `layerId:output`, or null. */
  let inspected: string | null = null;
  const previewBar = createPreviewBar(shell.previewBar, {
    onView: (next) => {
      setView(next);
    },
    onProgress: (progress) => {
      sliderProgress = progress;
      if (!timelineActive) {
        frame.progress = progress;
      }
    },
    onAddToStack: () => {
      addScratchToStack();
    },
    onSaveToLayer: () => {
      saveScratchToLayer();
    },
    onHold: (next) => {
      setHeld(next);
    },
    onStep: () => {
      stepTime();
    },
    onRestart: () => {
      restartTime();
    },
    onReseed: () => {
      reseed();
    },
    onCompare: (next) => {
      setCompare(next ? 0.5 : null);
    },
    onFullscreen: () => {
      toggleFullscreen();
    },
    fields: () => fieldChoices(),
    onField: (id) => {
      showField(id);
    },
  });

  const renderer = Renderer.create(shell.canvas);
  if (!renderer) {
    previewBar.setStatus('WebGL2 is not available in this browser.');
    return;
  }

  const perf = loadPerfSettings();
  renderer.setQuality(perf.quality);

  // The scratch draws on a canvas of its own over the preview's, so trying
  // a shader there never touches the stack. Only one of the two is drawn.
  const scratch = createScratch();
  scratch?.renderer.setQuality(perf.quality);
  if (scratch) {
    shell.canvas.after(scratch.canvas);
  }
  /** What the preview shows now. */
  let view: PreviewView = 'stack';
  /** The renderer whose picture is on screen. */
  const shown = (): Renderer => (view === 'scratch' && scratch ? scratch.renderer : renderer);
  /** The scratch, while the preview and the right panel are showing it. */
  const scratchShown = (): Scratch | null => (view === 'scratch' ? scratch : null);
  const frameTimer = new FrameTimer();
  const autoScale = new AutoScale();
  /**
   * The share of the preview's real pixels the frame is drawn at: the scale
   * chosen by hand, or the one automatic scaling has arrived at, which
   * starts from full size.
   */
  let renderScale = perf.autoScale ? 1 : perf.scale;

  const stack = createStack();
  const compiles = new Map<string, LayerCompile>();

  /** Hold the stack's time where it is, or let it run again. */
  const setHeld = (next: boolean): void => {
    held = next;
    previewBar.setHeld(next);
  };
  /** Move time on by exactly one tick, holding it first if it runs. */
  const stepTime = (): void => {
    setHeld(true);
    stepping = true;
  };
  /** Start time again at 0, and every simulation, history and feedback with it. */
  const restartTime = (): void => {
    stackTime = 0;
    renderer.restart();
    scratch?.renderer.restart();
  };

  /**
   * The seed control of a layer, if it has one that a number can set: the
   * uniform whose name ends in `Seed`, since each effect names its own
   * (`uMemorySeed`, `uLensSeed`) so an export can tell them apart.
   */
  const seedOf = (layer: Layer): FloatSpec | IntSpec | null => {
    const spec = compiles.get(layer.id)?.specs.find((each) => /^u[A-Za-z]*Seed$/.test(each.name));
    return spec?.type === 'float' || spec?.type === 'int' ? spec : null;
  };
  /**
   * Give every layer that has a seed a new one, within its range and on its
   * steps, and start again, so each simulation grows from the new seed.
   */
  const reseed = (): void => {
    for (const layer of stack.layers) {
      const spec = seedOf(layer);
      if (!spec) {
        continue;
      }
      const step = spec.type === 'float' ? spec.step : 1;
      const choices = Math.floor((spec.max - spec.min) / step) + 1;
      const value = spec.min + Math.floor(Math.random() * choices) * step;
      stack.setValues(
        layer.id,
        new Map([...layer.values, [spec.name, { name: spec.name, type: spec.type, value }]]),
      );
    }
    restartTime();
  };
  const showSeedable = (): void => {
    previewBar.setSeedable(stack.layers.some((layer) => seedOf(layer) !== null));
  };

  const compareOverlay = createCompareOverlay(
    shell.stage,
    scratch?.canvas ?? shell.canvas,
    (split) => {
      renderer.setCompare(split);
      scratch?.renderer.setCompare(split);
    },
  );
  /** Show input A to the left of a split and the result to its right, or stop with null. */
  let comparing = false;
  const setCompare = (split: number | null): void => {
    comparing = split !== null;
    renderer.setCompare(split);
    scratch?.renderer.setCompare(split);
    compareOverlay.show(split);
    previewBar.setCompare(split !== null);
  };

  /** Show the preview on the whole screen, or leave full screen. */
  const toggleFullscreen = (): void => {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void shell.stage.requestFullscreen();
    }
  };
  document.addEventListener('fullscreenchange', () => {
    previewBar.setFullscreen(document.fullscreenElement !== null);
  });

  /** Every node output in the stack that carries a field, for the field view. */
  const fieldChoices = (): FieldChoice[] =>
    stack.layers.flatMap((layer) => {
      if (layer.bypass) {
        return [];
      }
      const sockets = parseSockets(layer.source);
      const name = compiles.get(layer.id)?.header.name ?? 'Layer';
      return sockets.outputs.flatMap((label, output) =>
        outputField(sockets, output) === null
          ? []
          : [{ id: `${layer.id}:${String(output)}`, label: `${name} · ${label}` }],
      );
    });
  /**
   * Show a field in place of the result, drawn the way its kind is read, or
   * the result again for null or a field that is no longer there.
   */
  const showField = (id: string | null): void => {
    const choice = fieldChoices().find((each) => each.id === id);
    const at = choice ? choice.id.lastIndexOf(':') : -1;
    const layerId = choice ? choice.id.slice(0, at) : '';
    const output = choice ? Number(choice.id.slice(at + 1)) : 0;
    const layer = stack.layers.find((each) => each.id === layerId);
    const field = layer ? fieldByKind(outputField(parseSockets(layer.source), output) ?? '') : null;
    if (!choice || !field) {
      inspected = null;
      renderer.setInspection(null);
      previewBar.setField(null);
      return;
    }
    inspected = choice.id;
    renderer.setInspection({
      source: { kind: 'layer', id: layerId, output },
      view: field.view,
      scale: field.scale,
    });
    previewBar.setField(choice.label);
  };
  /** Show the next field in the stack, after the last one, the result again. */
  const nextField = (): void => {
    const choices = fieldChoices();
    const at = choices.findIndex((each) => each.id === inspected);
    showField(choices[at + 1]?.id ?? null);
  };

  /** Layers whose source has been edited since they were last compiled. */
  const edited = new Set<string>();

  // Left panel
  /** How each input is placed in the frame, which an export has to match. */
  const fits: Record<InputSlot, FitMode> = { a: 'fill', b: 'fill', depth: 'fill' };
  /** Which end of the depth map is near, which an export has to match too. */
  let depthWhite: DepthWhite = 'near';
  /** The last text typed into each input, so choosing Text again brings it back. */
  const texts: Partial<Record<InputSlot, TextSettings>> = {};
  /** The last colour field of each input, so choosing Colour field again brings it back. */
  const fields: Partial<Record<InputSlot, ColorFieldSettings>> = {};
  /** Give both renderers a picture for an input. */
  const showPicture = (slot: InputSlot, input: MediaInput | null): void => {
    renderer.setInput(slot, input);
    scratch?.renderer.setInput(slot, input);
  };
  // Timeline
  /** Plays the timeline's shots through inputs A and B, and keeps its clock. */
  const timelinePlayer = new TimelinePlayer(
    () => {
      showTimeline();
    },
    (message) => {
      previewBar.setStatus(message);
    },
  );
  /** Whether the timeline has the inputs and the transitions' progress. */
  let timelineActive = false;
  /**
   * An input an opened stack used that could not be brought back, such as a
   * video or the camera, kept as it was saved until something else fills
   * its slot, so saving the stack again does not lose it.
   */
  const missing: Record<InputSlot, SlotRecord | null> = { a: null, b: null, depth: null };
  /** The sound an opened stack used that could not be started, kept the same way. */
  let missingSound: SoundRecord | null = null;
  /** Set while an opened stack's inputs load, which must not lend a model's depth on their own. */
  let restoring = false;
  const inputs = new MediaInputs(
    (slot, input) => {
      missing[slot] = null;
      // While a timeline plays, A and B show its shots, and what is chosen
      // for them waits until it stops.
      if (slot === 'depth' || !timelineActive) {
        showPicture(slot, input);
      }
      inputPanel.setInput(slot, input);
      previewBar.setStatus((input?.kind === 'model' ? describeMissingTextures(input) : null) ?? '');
      if (slot !== 'depth') {
        followModelDepth(slot, input);
      }
      collectModelDrives();
      inputsChanged();
    },
    (message) => {
      previewBar.setStatus(message);
    },
  );
  /**
   * Keep the depth input in step with the models. A model that arrives while
   * the depth input is empty lends it its own depth, so depth effects work on
   * it at once. When that model goes, its depth goes with it.
   */
  const followModelDepth = (slot: 'a' | 'b', input: MediaInput | null): void => {
    if (restoring) {
      return;
    }
    const depth = inputs.get('depth');
    if (input?.kind === 'model' && depth === null) {
      void inputs.load('depth', Promise.resolve(createModelDepthInput(slot)), {
        kind: 'model-depth',
        of: slot,
      });
    } else if (input?.kind !== 'model' && depth?.kind === 'model-depth' && depth.of === slot) {
      inputs.clear('depth');
    }
  };
  const inputSection = shell.addSection('input', 'Input', 'content', 'load').body;
  const inputPanel = createInputPanel(inputSection, {
    samples: SAMPLES,
    modelSamples: MODEL_SAMPLES,
    depthSamples: DEPTH_SAMPLES,
    onPickSample: (slot, sample) => {
      void inputs.load(slot, loadSample(sample.url, sample.label), {
        kind: 'sample',
        sample,
      });
    },
    onPickFiles: (slot, files) => {
      if (slot === 'depth' && files.some(isModelFile)) {
        previewBar.setStatus('A 3D model cannot be a depth map.');
        return;
      }
      void inputs.load(slot, loadMediaFromFiles(files), { kind: 'files', files });
    },
    onPickText: (slot) => {
      void inputs.load(slot, Promise.resolve(createTextInput(texts[slot] ?? DEFAULT_TEXT)), {
        kind: 'text',
      });
    },
    onPickColorField: (slot) => {
      void inputs.load(
        slot,
        Promise.resolve(createColorFieldInput(fields[slot] ?? DEFAULT_COLOR_FIELD)),
        { kind: 'color-field' },
      );
    },
    onPickWebcam: (slot) => {
      void inputs.load(slot, loadWebcam(), { kind: 'webcam' });
    },
    onPickScreen: (slot) => {
      void inputs.load(slot, loadScreen(), { kind: 'screen' });
    },
    onFit: (slot, fit) => {
      setFit(slot, fit);
      inputsChanged();
    },
    onPickModelDepth: (of) => {
      void inputs.load('depth', Promise.resolve(createModelDepthInput(of)), {
        kind: 'model-depth',
        of,
      });
    },
    onClear: (slot) => {
      inputs.clear(slot);
    },
    onDepthWhite: (white) => {
      setDepthWhite(white);
      inputsChanged();
    },
    onTextChange: (slot, settings) => {
      texts[slot] = settings;
      inputsChanged();
    },
    onColorFieldChange: (slot, settings) => {
      fields[slot] = settings;
      inputsChanged();
    },
    onModelDrivable: (driveSet) => {
      collectModelDrives();
      if (driveSet && sound.input === null) {
        previewBar.setStatus('Drives need a sound. Choose one under Input.');
      }
    },
    onError: (message) => {
      previewBar.setStatus(message);
    },
    folds: shell.folds,
  });

  // Sound
  /** The loudness of the sound in each band, brought up to date every frame. */
  const bands = new AudioBands();
  // The meter beside the sound and the marks on the driven sliders are drawn
  // in frames of their own, apart from the render loop, which never touches
  // the page. They run only while there is something to show.
  let soundFrame = 0;
  const drawSound = (): void => {
    const { level, bass, mid, treble } = bands.values;
    audioRow.setLevel(level);
    controlsPanel.showBands(bands.values);
    inputPanel.showBands(bands.values);
    // After the sound stops the values take a moment to fall back, and the
    // meter and marks follow them down before the frames end.
    const moving = sound.input !== null || level + bass + mid + treble > 0.001;
    soundFrame = moving ? requestAnimationFrame(drawSound) : 0;
  };
  const showSound = (): void => {
    if (soundFrame === 0) {
      soundFrame = requestAnimationFrame(drawSound);
    }
  };
  const sound = new AudioSource(
    (input) => {
      missingSound = null;
      bands.connect(input?.analyser ?? null);
      audioRow.setInput(input);
      previewBar.setStatus('');
      showSound();
      inputsChanged();
    },
    (message) => {
      previewBar.setStatus(message);
    },
  );
  const audioRow = createAudioRow(inputSection, {
    onPickBeat: () => {
      void sound.load(loadBeat());
    },
    onPickFile: (file) => {
      void sound.load(loadAudioFile(file));
    },
    onPickMicrophone: () => {
      void sound.load(loadMicrophone());
    },
    onClear: () => {
      sound.clear();
    },
    onSettings: (settings) => {
      bands.settings = settings;
      inputsChanged();
    },
    onMuted: (muted) => {
      sound.setMuted(muted);
    },
    folds: shell.folds,
  });
  const setFit = (slot: InputSlot, fit: FitMode): void => {
    fits[slot] = fit;
    renderer.setInputFit(slot, fit);
    scratch?.renderer.setInputFit(slot, fit);
  };
  const setDepthWhite = (white: DepthWhite): void => {
    depthWhite = white;
    renderer.setDepthWhite(white);
    scratch?.renderer.setDepthWhite(white);
  };
  /** Something under Input changed, which the saved stack may differ by. */
  const inputsChanged = (): void => {
    rememberSoon();
    checkSoon();
  };
  // A model's camera, a sequence's frame rate and the like are changed in
  // controls under their rows, which tell no one; any change in the section
  // is checked instead.
  for (const type of ['input', 'change']) {
    inputSection.addEventListener(type, inputsChanged);
  }

  // Saved stacks
  /** Everything under Input as a stack saves it. */
  const savedInputs = (): SavedInputs => {
    const slot = (each: InputSlot): SlotRecord => {
      const origin = inputs.origin(each);
      const kept = missing[each];
      return origin === null && kept
        ? { ...kept, fit: fits[each] }
        : recordSlot(origin, inputs.get(each), fits[each]);
    };
    return {
      slots: { a: slot('a'), b: slot('b'), depth: slot('depth') },
      white: depthWhite,
      sound: recordSound(sound.input) ?? missingSound,
      audio: bands.settings,
    };
  };
  const workingStack = (): WorkingStack => {
    const textOf = (slot: InputSlot): TextSettings | null => {
      const input = inputs.get(slot);
      return input?.kind === 'text' ? input.settings : null;
    };
    return {
      stack,
      inputs: savedInputs(),
      files: inputFiles(
        { a: inputs.origin('a'), b: inputs.origin('b'), depth: inputs.origin('depth') },
        { a: textOf('a'), b: textOf('b'), depth: textOf('depth') },
      ),
    };
  };
  /**
   * Fill one input as a saved stack has it. Resolves with what could not be
   * brought back, to be asked for again, or null when it all came back.
   */
  const restoreSlot = async (
    slot: InputSlot,
    record: SlotRecord,
    kept: KeptFiles | null,
  ): Promise<{ readonly name: string; readonly kept: boolean } | null> => {
    const { source } = record;
    const letter = SLOT_LETTERS[slot];
    // The settings of a model or a sequence go on before it reaches the
    // panel, so its controls show them from the start.
    const settle = (input: MediaInput): MediaInput => {
      if (input.kind === 'model' && record.model) {
        input.setSettings(record.model);
      } else if (input.kind === 'sequence' && record.frameRate !== null) {
        input.setFrameRate(record.frameRate);
      }
      return input;
    };
    switch (source?.kind) {
      case undefined:
        return null;
      case 'sample':
        await inputs.load(
          slot,
          loadSample(source.sample.url, source.sample.label).then(settle),
          source,
        );
        return null;
      case 'files': {
        const found =
          source.stored && kept
            ? await Promise.all(source.names.map((name) => kept(mediaPath(slot, name))))
            : [];
        const files = found.filter((file): file is File => file !== null);
        if (files.length === source.names.length) {
          await inputs.load(slot, loadMediaFromFiles(files).then(settle), { kind: 'files', files });
          return null;
        }
        missing[slot] = record;
        const [first] = source.names;
        const named =
          source.names.length === 1 && first !== undefined
            ? first
            : `${String(source.names.length)} files`;
        return { name: `${named} for ${letter}`, kept: source.stored };
      }
      case 'text': {
        const fontFile = source.font !== null && kept ? await kept(fontPath(source.font)) : null;
        const font = fontFile && (await loadFontFile(fontFile).catch(() => null));
        const settings = font ? { ...source.settings, family: font.family } : source.settings;
        texts[slot] = settings;
        await inputs.load(slot, Promise.resolve(createTextInput(settings)), { kind: 'text' });
        return source.font !== null && !font
          ? { name: `the font ${source.font} for ${letter}`, kept: true }
          : null;
      }
      case 'color-field':
        fields[slot] = source.settings;
        await inputs.load(slot, Promise.resolve(createColorFieldInput(source.settings)), {
          kind: 'color-field',
        });
        return null;
      case 'webcam':
      case 'screen':
        missing[slot] = record;
        return {
          name: `the ${source.kind === 'webcam' ? 'camera' : 'screen'} for ${letter}`,
          kept: false,
        };
      case 'model-depth':
        await inputs.load(slot, Promise.resolve(createModelDepthInput(source.of)), source);
        return null;
    }
  };
  /**
   * Put the inputs back as a saved stack has them, and resolve once they
   * have loaded with what could not be brought back. The camera, the screen
   * and the microphone ask the user each time, and a sound may play only
   * after a click, so those are asked for again.
   */
  const applyInputs = async (
    saved: SavedInputs,
    kept: KeptFiles | null,
    fromClick: boolean,
  ): Promise<MissingInputs> => {
    for (const slot of INPUT_SLOTS) {
      setFit(slot, saved.slots[slot].fit);
      inputPanel.setFit(slot, saved.slots[slot].fit);
    }
    setDepthWhite(saved.white);
    inputPanel.setDepthWhite(saved.white);
    bands.settings = saved.audio;
    audioRow.setSettings(saved.audio);
    restoring = true;
    try {
      for (const slot of INPUT_SLOTS) {
        inputs.clear(slot);
      }
      sound.clear();
      const record = saved.sound;
      const listening =
        record?.kind === 'beat' && fromClick ? sound.load(loadBeat()) : Promise.resolve();
      if (record && !(record.kind === 'beat' && fromClick)) {
        missingSound = record;
      }
      const results = await Promise.all(
        INPUT_SLOTS.map((slot) => restoreSlot(slot, saved.slots[slot], kept)),
      );
      await listening;
      const names = results.flatMap((result) => (result ? [result.name] : []));
      if (missingSound) {
        names.push(
          missingSound.kind === 'file'
            ? `${missingSound.name} for the sound`
            : `the ${missingSound.kind === 'beat' ? 'Beat' : 'microphone'} for the sound`,
        );
      }
      return { names, kept: results.some((result) => result?.kept === true) };
    } finally {
      restoring = false;
    }
  };
  /** Load the files an opened stack keeps that could not be read before. */
  const loadMissing = async (kept: KeptFiles): Promise<MissingInputs> => {
    const results = await Promise.all(
      INPUT_SLOTS.map((slot) => {
        const record = missing[slot];
        return record?.source?.kind === 'files' && record.source.stored
          ? restoreSlot(slot, record, kept)
          : Promise.resolve(null);
      }),
    );
    const names = results.flatMap((result) => (result ? [result.name] : []));
    return { names, kept: results.some((result) => result?.kept === true) };
  };

  /** Every slider in the stack that follows the sound. Rebuilt when one changes, never in a frame. */
  let driven: DrivenControl[] = [];
  /**
   * Every shape key of a model input that follows the sound, and every
   * slider of its view that does, rebuilt the same way.
   */
  let drivenShapes: DrivenShape[] = [];
  let drivenCameras: DrivenCamera[] = [];
  const collectModelDrives = (): void => {
    const models = MODEL_SLOTS.flatMap((slot) => {
      const input = inputs.get(slot);
      return input?.kind === 'model' ? [input] : [];
    });
    drivenShapes = models.flatMap((input) =>
      [...input.settings.shapeDrives].flatMap(([index, drive]): DrivenShape[] => {
        const shape = input.model.shapes[index];
        const base = input.settings.shapes[index] ?? shape?.rest ?? 0;
        return shape ? [{ input, index, base, drive, ...shapeRange(shape) }] : [];
      }),
    );
    drivenCameras = models.flatMap((input) =>
      CAMERA_SLIDERS.flatMap(({ id, min, max }): DrivenCamera[] => {
        const drive = input.settings.cameraDrives.get(id);
        return drive ? [{ input, control: id, base: input.settings[id], min, max, drive }] : [];
      }),
    );
  };

  /** Show a layer in the right panel, which brings the preview back to the stack. */
  const selectLayer = (id: string): void => {
    setView('stack');
    stack.select(id);
  };
  /** The layer whose mask the preview shows in place of the result, or null. */
  let maskViewed: string | null = null;
  /** Show a layer's mask in the preview, or pass null to show the result again. */
  const viewMask = (id: string | null): void => {
    if (id === maskViewed) {
      return;
    }
    maskViewed = id;
    renderer.setMaskView(id);
    if (id !== null) {
      // The mask takes the field view's place on the screen.
      showField(null);
    }
    previewBar.setStatus(
      id === null ? '' : `Showing the mask of ${compiles.get(id)?.header.name ?? 'the layer'}.`,
    );
  };
  /** The media inputs a mask can be wired to, which every layer may use. */
  const maskMedia: readonly MaskChoice[] = [
    { label: 'Input A', source: { kind: 'media', slot: 'a' } },
    { label: 'Input B', source: { kind: 'media', slot: 'b' } },
    { label: 'Depth', source: { kind: 'media', slot: 'depth' } },
  ];
  /**
   * What a layer's Mask group and mask menu show: the pictures it can be
   * masked by, which are the inputs and every output of every layer that
   * does not depend on it, and how the mask is read.
   */
  const maskViewOf = (layer: Layer): MaskView => {
    const names = stack.layers.map((each) => compiles.get(each.id)?.header.name ?? 'Untitled');
    const outputs = stack.layers.flatMap((other, index): MaskChoice[] => {
      if (other.id === layer.id || dependsOn(stack.layers, other.id, layer.id)) {
        return [];
      }
      const name = names[index] ?? 'Untitled';
      // Two layers of one effect are told apart by their place in the stack.
      const named =
        names.filter((each) => each === name).length > 1 ? `${name} ${String(index + 1)}` : name;
      const labels = parseSockets(other.source).outputs;
      return labels.map((label, output) => ({
        label: labels.length > 1 ? `${named} · ${label}` : named,
        source: { kind: 'layer', id: other.id, output },
      }));
    });
    const choices: MaskChoice[] = [{ label: 'None', source: null }, ...maskMedia, ...outputs];
    const wire = layer.inputs.get(LAYER_MASK);
    const current = wire
      ? choices.findIndex((choice) => choice.source !== null && sameSource(choice.source, wire))
      : 0;
    let field = false;
    if (wire?.kind === 'layer') {
      const from = stack.layers.find((each) => each.id === wire.id);
      field = from !== undefined && outputField(parseSockets(from.source), wire.output) === 'mask';
    }
    return {
      choices,
      current: Math.max(0, current),
      field,
      settings: layer.mask,
      viewing: maskViewed === layer.id,
    };
  };
  /** Wire a layer's mask to a picture, or with null take it away. */
  const setMaskSource = (id: string, source: Source | null): void => {
    stack.connect({ kind: 'layer', id, input: LAYER_MASK }, source);
  };
  /** Show or stop showing a layer's mask, and mark it so on its row and in its group. */
  const toggleMaskView = (id: string, viewing: boolean): void => {
    viewMask(viewing ? id : null);
    showStack();
  };

  const stackPanel = createStackPanel(shell.addSection('stack', 'Stack', 'fill', 'effects').body, {
    onSelect: selectLayer,
    onBypass: stack.setBypass,
    onOpacity: stack.setOpacity,
    onBlend: stack.setBlend,
    onMove: stack.move,
    onDuplicate: stack.duplicate,
    onOpenInScratch: (id) => {
      openInScratch(id);
    },
    onRemove: stack.remove,
    onMaskSource: setMaskSource,
    onMaskSettings: stack.setMask,
    onMaskView: toggleMaskView,
  });
  /**
   * Add an effect from the library or the graph's add menu, at a point in the
   * graph if one is given.
   */
  const addEffect = (effect: Effect, position?: Point): void => {
    stack.add(effect.id, effect.source, position);
    // A depth effect shows next to nothing without a depth map, so say why.
    const readsDepth = parseSockets(effect.source).inputs.some(
      (input) => input.name === DEPTH_INPUT,
    );
    if (readsDepth && inputs.get('depth') === null) {
      previewBar.setStatus(`${effect.name} needs a depth map in input D.`);
    }
  };
  const effectGroups = groupEffects(EFFECTS);
  createLibraryPanel(shell.addSection('library', 'Library', 'sized').body, {
    effects: EFFECTS,
    onAdd: (effect) => {
      addEffect(effect);
    },
  });

  // Under the preview
  const graphView = createGraphView(shell.graph, {
    addable: effectGroups.map(({ category, effects }) => ({
      title: category,
      choices: effects.map(({ id, name }) => ({ id, name })),
    })),
    onAdd: (id, position) => {
      const effect = findEffect(id);
      if (effect) {
        addEffect(effect, position);
      }
    },
    onSelect: selectLayer,
    onMove: stack.setPositions,
    onConnect: (to, from) => {
      const connected = stack.connect(targetOf(to), from && sourceOf(from));
      previewBar.setStatus(connected ? '' : 'That wire would make a loop.');
      return connected;
    },
  });

  // Right panel
  const controlsPanel = createControlsPanel(shell.tabs.panel('controls'), {
    onChange: (spec, binding) => {
      const working = scratchShown();
      if (working) {
        working.setValue(spec.name, isDefault(spec, binding) ? null : binding);
        working.renderer.setUniform(SCRATCH_ID, binding);
        if (working.layer.drives.has(spec.name)) {
          collectDriven();
        }
        return;
      }
      const layer = stack.selected;
      if (!layer) {
        return;
      }
      // An animated slider sets its key at the playhead, while the timeline
      // plays, and the value in the stack stays as it was.
      if (
        binding.type === 'float' &&
        timelineActive &&
        trackOf(stack.timeline, layer.id, spec.name)
      ) {
        editTimeline((timeline) =>
          setKey(timeline, layer.id, spec.name, keyMoment(timelinePlayer.time), binding.value),
        );
        return;
      }
      // Only values moved away from their defaults are stored. Everything
      // else follows the `default=` written in the shader.
      stack.setValue(layer.id, spec.name, isDefault(spec, binding) ? null : binding);
      renderer.setUniform(layer.id, binding);
      // A driven slider moves around the value just set.
      if (layer.drives.has(spec.name)) {
        collectDriven();
      }
      rememberSoon();
    },
    onPreset: (values) => {
      const working = scratchShown();
      if (working) {
        working.setValues(values);
        refreshScratchValues(working);
        return;
      }
      const layer = stack.selected;
      if (layer) {
        stack.setValues(layer.id, values);
      }
    },
    onDrive: (name, drive) => {
      const working = scratchShown();
      const layer = stack.selected;
      if (working) {
        working.setDrive(name, drive);
        refreshScratchValues(working);
      } else if (layer) {
        stack.setDrive(layer.id, name, drive);
      } else {
        return;
      }
      if (drive && sound.input === null) {
        previewBar.setStatus('Drives need a sound. Choose one under Input.');
      }
    },
    onSetKey: (name) => {
      const layer = stack.selected;
      if (layer && !scratchShown()) {
        const value = sliderValueNow(layer, name);
        if (value !== null) {
          editTimeline((timeline) =>
            setKey(timeline, layer.id, name, keyMoment(timelinePlayer.time), value),
          );
        }
      }
    },
    onStopAnimating: (name) => {
      const layer = stack.selected;
      if (layer) {
        editTimeline((timeline) => removeTrack(timeline, layer.id, name));
      }
    },
    onMaskSource: (source) => {
      const layer = stack.selected;
      if (layer) {
        setMaskSource(layer.id, source);
      }
    },
    onMaskSettings: (settings) => {
      const layer = stack.selected;
      if (layer) {
        stack.setMask(layer.id, settings);
      }
    },
    onMaskView: (viewing) => {
      const layer = stack.selected;
      if (layer) {
        toggleMaskView(layer.id, viewing);
      }
    },
  });
  const codePanel = createCodePanel({
    container: shell.tabs.panel('code'),
    stage: shell.stage,
    blendSource: Renderer.blendSource,
    pointSource: Renderer.pointSource,
    overlay: shell.overlay,
    onChange: (source) => {
      const working = scratchShown();
      const layer = stack.selected;
      if (working) {
        working.setSource(source);
        scratchEdited = true;
        compileEdited();
      } else if (layer) {
        stack.setSource(layer.id, source);
      }
    },
    onOverlayChange: shell.setOverlay,
  });

  /** The Claude tab, once its code has loaded, on the author's machine only. */
  let assistPanel: AssistPanel | null = null;
  if (__PASS_ASSIST__) {
    // Claude's code is imported only behind the flag, so a build carries
    // none of it and the API client is fetched only where it can be used.
    void Promise.all([
      import('./ui/assist-panel'),
      import('./assist/assist-loop'),
      import('./assist/library-entry'),
      import('./assist/trial-render'),
    ]).then(
      ([
        { createAssistPanel },
        { runAssist },
        { proposeEntry, writeToLibrary },
        { drawDocsPicture },
      ]) => {
        assistPanel = createAssistPanel({
          container: shell.tabs.panel('claude'),
          selectedName: () => {
            const layer = stack.selected;
            return layer ? (compiles.get(layer.id)?.header.name ?? 'Untitled') : null;
          },
          onWrite: async ({ description, image, mode }, onStatus, signal) => {
            const working = mode === 'scratch' ? scratch : null;
            if (mode === 'scratch' && !working) {
              throw new Error(SCRATCH_REFUSED);
            }
            const target = mode === 'change' ? stack.selected : null;
            // Claude works on what it was asked to change, so the preview
            // shows that while it works.
            setView(working ? 'scratch' : 'stack');
            const current = working
              ? {
                  name: scratchCompile?.header.name ?? 'Untitled',
                  source: working.layer.source,
                }
              : target && {
                  name: compiles.get(target.id)?.header.name ?? 'Untitled',
                  source: target.source,
                };
            const result = await runAssist(
              { description, image, current },
              {
                pictures: {
                  a: renderer.readInput('a'),
                  b: renderer.readInput('b'),
                  depth: renderer.readInput('depth'),
                },
                aspect: shell.canvas.width / Math.max(1, shell.canvas.height),
                onStatus,
                signal,
              },
            );
            const note = result.note === '' ? 'Done.' : result.note;
            if (working) {
              // Into the scratch's editor, as one edit undo takes back.
              setView('scratch');
              codePanel.replaceSource(result.source);
              return `${note} ${formatModifier()}+Z in the Code tab undoes it.`;
            }
            if (!target) {
              // A new effect goes in after the selected layer, as one from
              // the library does.
              stack.add(null, result.source);
              return note;
            }
            if (!stack.layers.some((layer) => layer.id === target.id)) {
              return 'The layer was removed while Claude worked, so the change was not applied.';
            }
            // The change is made in the editor, as one edit the author can
            // see in the Code tab and undo, never behind their back.
            stack.select(target.id);
            codePanel.replaceSource(result.source);
            return `${note} ${formatModifier()}+Z in the Code tab undoes it.`;
          },
          savable: () => {
            const layer = stack.selected;
            const compile = layer ? compiles.get(layer.id) : undefined;
            return layer?.effectId === null && compile?.errors.length === 0
              ? compile.header.name || 'Untitled'
              : null;
          },
          onSave: async (onStatus, signal) => {
            const layer = stack.selected;
            if (layer?.effectId !== null) {
              throw new Error('Select a layer that is not in the library.');
            }
            const { source } = layer;
            const header = parseShaderHeader(source);
            if (header.name === '' || header.what === '' || header.interview === '') {
              throw new Error('The shader’s header needs @name, @what and @interview first.');
            }
            onStatus('Choosing a folder name, a category and presets');
            const entry = await proposeEntry(
              { name: header.name, source, specs: parseUniforms(source) },
              new Set(EFFECTS.map((effect) => effect.id)),
              signal,
            );
            onStatus('Drawing its picture for the docs');
            const picture = await drawDocsPicture(source);
            signal.throwIfAborted();
            // Writing the files makes the dev server reload the page, so the
            // layer is recorded as the library effect, and the stack stored,
            // before they are written. A save that fails takes it back.
            stack.link(layer.id, entry.id);
            rememberNow();
            onStatus(`Saving ${entry.id}`);
            try {
              const notes = await writeToLibrary({
                entry,
                source,
                picture,
                name: header.name,
                what: header.what,
                interview: header.interview,
              });
              return [
                `Saved to ${entry.category} as ${entry.id}.`,
                ...notes,
                'PASS reloads to list it.',
              ].join(' ');
            } catch (error) {
              stack.link(layer.id, null);
              rememberNow();
              throw error;
            }
          },
        });
      },
    );
  }

  /**
   * Send a layer's shader to the renderer and record the outcome. If it fails
   * to compile, the renderer keeps drawing the last version that worked, and
   * the layer keeps that version's controls and description.
   */
  const compileWith = (
    target: Renderer,
    layer: Layer,
    previous: LayerCompile | undefined,
  ): LayerCompile => {
    const result = target.compileLayer(layer.id, layer.source);
    let specs = previous?.specs ?? [];
    let header = previous?.header ?? parseShaderHeader(layer.source);
    if (result.ok) {
      // The controls are read from the uniforms the shader declares, and the
      // name and description from its header comment, so all of them follow
      // the code as it is edited.
      specs = parseUniforms(layer.source);
      header = parseShaderHeader(layer.source);
      target.setUniforms(layer.id, resolveBindings(specs, layer.values));
    }
    return {
      compiled: result.compiled,
      addedLines: result.addedLines,
      errors: result.ok ? [] : parseShaderErrors(result.log),
      specs,
      header,
    };
  };
  const compileLayer = (layer: Layer): void => {
    compiles.set(layer.id, compileWith(renderer, layer, compiles.get(layer.id)));
    showSeedable();
  };

  /** The scratch's last compile, kept apart from the stack's layers. */
  let scratchCompile: LayerCompile | undefined;
  /** Whether the scratch's source has been edited since it was last compiled. */
  let scratchEdited = false;
  /** The scratch's file, under the dev server, which other tools can write the scratch through. */
  let scratchLink: ScratchLink | null = null;
  const compileScratch = (): void => {
    if (scratch) {
      scratchCompile = compileWith(scratch.renderer, scratch.layer, scratchCompile);
      scratchLink?.write(scratch.layer.source, scratchCompile.errors);
    }
  };
  compileScratch();
  /** Send all of the scratch's values to its renderer again and show them, as after a preset. */
  const refreshScratchValues = (working: Scratch): void => {
    working.renderer.setUniforms(
      SCRATCH_ID,
      resolveBindings(scratchCompile?.specs ?? [], working.layer.values),
    );
    collectDriven();
    controlsPanel.clear();
    showSelected();
  };

  /**
   * List the sliders that follow the sound or the timeline's keys, with the
   * value each one keeps otherwise. A drive or a track on a uniform the
   * shader no longer has, or that is no longer a slider, is passed over. The
   * scratch is not on the timeline, so only its drives count.
   */
  const collectDriven = (): void => {
    const drivenOf = (
      target: Renderer,
      layer: Layer,
      specs: readonly UniformSpec[],
      onTimeline: boolean,
    ): DrivenControl[] => {
      const bindings = resolveBindings(specs, layer.values);
      return specs.flatMap((spec): DrivenControl[] => {
        const drive = layer.drives.get(spec.name) ?? null;
        const keys = onTimeline
          ? (trackOf(stack.timeline, layer.id, spec.name)?.keys ?? null)
          : null;
        const binding = bindings.find((each) => each.name === spec.name);
        return spec.type === 'float' && binding?.type === 'float' && (drive || keys)
          ? [
              {
                renderer: target,
                layerId: layer.id,
                name: spec.name,
                base: binding.value,
                min: spec.min,
                max: spec.max,
                drive,
                keys,
              },
            ]
          : [];
      });
    };
    driven = [
      ...stack.layers.flatMap((layer) =>
        drivenOf(renderer, layer, compiles.get(layer.id)?.specs ?? [], true),
      ),
      ...(scratch
        ? drivenOf(scratch.renderer, scratch.layer, scratchCompile?.specs ?? [], false)
        : []),
    ];
    showSound();
  };

  /**
   * A slider's value at this moment: its keys' at the playhead while the
   * timeline plays, otherwise the value set in the stack. Null for a uniform
   * that is not a slider.
   */
  const sliderValueNow = (layer: Layer, name: string): number | null => {
    const specs = compiles.get(layer.id)?.specs ?? [];
    const spec = specs.find((each) => each.name === name);
    if (spec?.type !== 'float') {
      return null;
    }
    const keys = trackOf(stack.timeline, layer.id, name)?.keys;
    if (keys && timelineActive) {
      return Math.min(spec.max, Math.max(spec.min, sampleKeys(keys, timelinePlayer.time)));
    }
    const binding = resolveBindings(specs, layer.values).find((each) => each.name === name);
    return binding?.type === 'float' ? binding.value : spec.defaultValue;
  };

  /** Draw the graph view from the stack. The sockets come from each layer's shader. */
  const showGraph = (): void => {
    graphView.setGraph(
      buildGraph(stack, stack.selected?.id ?? null, (layer) => ({
        name: compiles.get(layer.id)?.header.name ?? '',
        sockets: parseSockets(layer.source),
      })),
    );
  };

  /**
   * Name the layer the scratch was opened from beside Save to layer, and
   * forget it once that layer has gone.
   */
  const showOrigin = (): void => {
    const origin = scratch?.origin ?? null;
    if (origin !== null && !stack.layers.some((layer) => layer.id === origin)) {
      scratch?.forgetOrigin();
      previewBar.setOrigin(null);
      return;
    }
    previewBar.setOrigin(
      origin === null ? null : (compiles.get(origin)?.header.name ?? 'Untitled'),
    );
  };

  const showStack = (): void => {
    showGraph();
    showOrigin();
    showTimeline();
    stackPanel.setLayers(
      stack.layers.map((layer) => ({
        id: layer.id,
        name: compiles.get(layer.id)?.header.name ?? '',
        bypass: layer.bypass,
        opacity: layer.opacity,
        blend: layer.blend,
        mask: maskViewOf(layer),
      })),
      stack.selected?.id ?? null,
    );
    // The scratch is never masked, so its controls have no Mask group.
    const { selected } = stack;
    controlsPanel.showMask(selected && !scratchShown() ? maskViewOf(selected) : null);
  };

  /**
   * Fill the right panel from the selected layer and its last compile, or
   * from the scratch while the preview shows it.
   */
  const showSelected = (): void => {
    const working = scratchShown();
    const layer = working ? working.layer : stack.selected;
    const compile = working ? scratchCompile : layer ? compiles.get(layer.id) : undefined;
    codePanel.showLayer(layer);
    assistPanel?.refresh();
    if (!layer || !compile) {
      controlsPanel.clear();
      shell.tabs.panel('info').replaceChildren(emptyState('Add an effect to the stack.'));
      return;
    }
    codePanel.setCompiled(compile.compiled, compile.addedLines);
    codePanel.setErrors(compile.errors);
    // An animated slider shows its value at the playhead.
    const bindings = resolveBindings(compile.specs, layer.values).map((binding) => {
      const keyed = !working && trackOf(stack.timeline, layer.id, binding.name);
      const now = keyed ? sliderValueNow(layer, binding.name) : null;
      return now === null || binding.type !== 'float' ? binding : { ...binding, value: now };
    });
    controlsPanel.render(
      layer.id,
      compile.specs,
      bindings,
      working ? [] : (findEffect(layer.effectId)?.presets ?? []),
      layer.drives,
      working
        ? null
        : {
            counts: new Map(
              stack.timeline.tracks
                .filter((track) => track.layerId === layer.id)
                .map((track) => [track.uniform, track.keys.length]),
            ),
            playable: timelineActive,
          },
    );
    controlsPanel.showMask(working ? null : maskViewOf(layer));
    followKeys();
    renderInfoPanel(shell.tabs.panel('info'), compile.header, describePasses(layer, !working));
  };

  /**
   * What a layer reads, writes and keeps, for the Info tab: each input with
   * what it carries and whether a wire feeds it, each output with its field's
   * contract, and the state, history or feedback it keeps between frames.
   * The scratch has no wires, so its inputs are not judged.
   */
  const describePasses = (layer: Layer, wired: boolean): InfoPasses => {
    const sockets = parseSockets(layer.source);
    const assembled = assembleSource(layer.source, perf.quality);
    const traits = readShaderTraits(layer.source, assembled.particleCount !== null);
    const reads = sockets.inputs.map((socket): InfoSocket => {
      const field = socket.field ? fieldByKind(socket.field) : undefined;
      const carries = field ? `${field.label} field.` : 'Picture.';
      const plugged = layer.inputs.get(socket.name) !== undefined;
      const state = !wired
        ? ''
        : plugged
          ? ' Wired.'
          : socket.required
            ? ' Needed, and not wired: it reads 0.'
            : ' Not wired: it reads 0.';
      return { label: socket.label, detail: carries + state };
    });
    const writes = sockets.outputs.map((label, output): InfoSocket => {
      const field = fieldByKind(outputField(sockets, output) ?? '');
      return { label, detail: field ? field.contract : 'Picture.' };
    });
    const share = Math.round(traits.simulationScale * 100);
    const keeps = [
      ...(traits.simulationSteps > 0
        ? [
            assembled.particleCount === null
              ? `A simulation's state at ${String(share)}% of the frame each way, ${String(traits.simulationSteps)} steps each sixtieth of a second${assembled.secondState ? ', in two textures' : ''}.`
              : `The state of ${assembled.particleCount.toLocaleString('en')} points, ${String(traits.simulationSteps)} steps each sixtieth of a second.`,
          ]
        : []),
      ...(traits.historyFrames > 0
        ? [`The last ${String(traits.historyFrames)} frames of its Image input.`]
        : []),
      ...(traits.keepsFeedback ? ['Its own last frame.'] : []),
    ];
    return { reads, writes, keeps };
  };

  /** Compile every layer whose source has been edited since its last compile. */
  const compilePending = (): void => {
    if (edited.size === 0 && !scratchEdited) {
      return;
    }
    if (scratchEdited) {
      compileScratch();
      scratchEdited = false;
    }
    for (const layer of stack.layers) {
      if (edited.has(layer.id)) {
        compileLayer(layer);
      }
    }
    edited.clear();
    // An edit can add, remove or change the range of a driven slider.
    collectDriven();
    showStack();
    showSelected();
  };
  const compileEdited = debounce(compilePending, COMPILE_DELAY_MS);

  // The stack is kept in the browser as it changes, so a reload continues
  // where the last visit left off.
  const rememberNow = (): void => {
    rememberStack(stack, savedInputs(), stackMenu.session());
  };
  const rememberSoon = debounce(rememberNow, REMEMBER_DELAY_MS);
  const checkSoon = debounce(() => {
    stackMenu.check();
  }, CHECK_DELAY_MS);

  stack.subscribe((change) => {
    rememberSoon();
    checkSoon();
    // A change to which layers there are, or which one is selected, is
    // work on the stack, so the preview shows the stack again.
    if (change.kind === 'layers' || change.kind === 'selection') {
      setView('stack');
      // The mask on show belongs to the selected layer, and goes when that
      // layer, or its mask, does.
      const viewed = stack.layers.find((layer) => layer.id === maskViewed);
      if (viewed !== stack.selected || !viewed.inputs.has(LAYER_MASK)) {
        viewMask(null);
      }
    }
    switch (change.kind) {
      case 'layers':
        for (const layer of stack.layers) {
          if (!compiles.has(layer.id)) {
            compileLayer(layer);
          }
        }
        for (const id of compiles.keys()) {
          if (!stack.layers.some((layer) => layer.id === id)) {
            compiles.delete(id);
            codePanel.forgetLayer(id);
          }
        }
        renderer.setStack(stack.layers, stack.output);
        // The field on show may have gone with its layer.
        showField(inspected);
        showSeedable();
        collectDriven();
        // A layer that came or went can turn a transition into a cut or back.
        applyTimeline();
        showStack();
        showSelected();
        break;
      case 'timeline':
        applyTimeline();
        // A slider whose keys were all taken away returns to its value.
        for (const layer of stack.layers) {
          const specs = compiles.get(layer.id)?.specs;
          if (specs) {
            renderer.setUniforms(layer.id, resolveBindings(specs, layer.values));
          }
        }
        collectDriven();
        showSelected();
        break;
      case 'selection':
        showStack();
        showSelected();
        break;
      case 'settings':
        renderer.setStack(stack.layers, stack.output);
        showStack();
        break;
      case 'layout':
        showGraph();
        break;
      case 'values': {
        const layer = stack.layers.find((candidate) => candidate.id === change.id);
        const specs = compiles.get(change.id)?.specs;
        if (layer && specs) {
          renderer.setUniforms(layer.id, resolveBindings(specs, layer.values));
        }
        collectDriven();
        if (change.id === stack.selected?.id) {
          // Emptying the tab first makes it build its controls again, this
          // time from the new values.
          controlsPanel.clear();
          showSelected();
        }
        break;
      }
      case 'drives': {
        const layer = stack.layers.find((candidate) => candidate.id === change.id);
        const specs = compiles.get(change.id)?.specs;
        if (layer && specs) {
          // A slider that was let go returns to the value that was set.
          renderer.setUniforms(layer.id, resolveBindings(specs, layer.values));
        }
        collectDriven();
        if (change.id === stack.selected?.id) {
          showSelected();
        }
        break;
      }
      case 'source':
        edited.add(change.id);
        compileEdited();
        break;
    }
  });

  // Scratch
  /** Show the stack or the scratch in the preview, and in the right panel. */
  const setView = (next: PreviewView): void => {
    if (next === view) {
      return;
    }
    if (next === 'scratch' && !scratch) {
      previewBar.setStatus(SCRATCH_REFUSED);
      previewBar.setView(view);
      return;
    }
    view = next;
    shell.setView(next);
    previewBar.setView(next);
    shell.canvas.hidden = next === 'scratch';
    if (scratch) {
      scratch.canvas.hidden = next !== 'scratch';
    }
    // The scratch is worked on in the editor, so it opens with the code.
    if (next === 'scratch') {
      shell.tabs.select('code');
    }
    showSelected();
  };

  /**
   * Fold any edit still waiting into the scratch, and say so if it does not
   * compile, as nothing that does not compile leaves the scratch.
   */
  const scratchCompiles = (action: string): boolean => {
    compilePending();
    if ((scratchCompile?.errors.length ?? 0) > 0) {
      previewBar.setStatus(`The scratch has a shader error. Fix it to ${action}.`);
      return false;
    }
    return true;
  };

  /** Put the scratch in the stack as a new layer after the selected one, with its values and drives. */
  const addScratchToStack = (): void => {
    if (!scratch || !scratchCompiles('add it to the stack')) {
      return;
    }
    const { source, values, drives } = scratch.layer;
    previewBar.setStatus('');
    stack.add(null, source);
    const added = stack.selected;
    if (added) {
      stack.setValues(added.id, values);
      for (const [name, drive] of drives) {
        stack.setDrive(added.id, name, drive);
      }
    }
  };

  /**
   * Write the scratch back to the layer it was opened from. The code goes in
   * through the editor, as one edit the author can undo there.
   */
  const saveScratchToLayer = (): void => {
    const origin = scratch?.origin ?? null;
    const target = stack.layers.find((layer) => layer.id === origin);
    if (!scratch || !target || !scratchCompiles('save it to the layer')) {
      return;
    }
    const { source, values, drives } = scratch.layer;
    const layerName = compiles.get(target.id)?.header.name ?? 'Untitled';
    stack.select(target.id);
    setView('stack');
    codePanel.replaceSource(source);
    stack.setValues(target.id, values);
    for (const name of [...target.drives.keys()]) {
      if (!drives.has(name)) {
        stack.setDrive(target.id, name, null);
      }
    }
    for (const [name, drive] of drives) {
      stack.setDrive(target.id, name, drive);
    }
    previewBar.setStatus(
      `Saved to ${layerName}. ${formatModifier()}+Z in the Code tab undoes the code.`,
    );
  };

  /** Copy a layer's shader, values and drives into the scratch, and show the scratch. */
  const openInScratch = (id: string): void => {
    const layer = stack.layers.find((candidate) => candidate.id === id);
    if (!layer) {
      return;
    }
    if (!scratch) {
      previewBar.setStatus(SCRATCH_REFUSED);
      return;
    }
    previewBar.setStatus('');
    scratch.openLayer(layer);
    compileScratch();
    collectDriven();
    showOrigin();
    setView('scratch');
    // The editor keeps the scratch's history, so the copy goes in as one
    // edit and undo brings back what the scratch held before.
    codePanel.replaceSource(layer.source);
    controlsPanel.clear();
    showSelected();
  };

  /** Put the starting shader back in the scratch, as a new stack begins with nothing. */
  const resetScratch = (): void => {
    if (!scratch) {
      return;
    }
    scratch.reset();
    compileScratch();
    collectDriven();
    showOrigin();
    // Loading the new stack has already brought the preview back to the
    // stack, so the editor's copy of the old shader is dropped and the
    // scratch opens on the starting one.
    codePanel.forgetLayer(SCRATCH_ID);
    controlsPanel.clear();
    showSelected();
  };

  // Timeline
  /** The ids of the stack's layers, which a transition must name to take time. */
  let layerIds = new Set<string>();
  const hasLayer = (id: string): boolean => layerIds.has(id);
  /** The same ids in a list, which the render loop walks without making anything. */
  let progressLayers: readonly string[] = [];
  /** The shots each renderer was last given for A and B, while the timeline plays. */
  let shownA: MediaInput | null | undefined;
  let shownB: MediaInput | null | undefined;
  /** Counts shots added in this visit, which gives each an id of its own. */
  let shotsAdded = 0;

  /** A layer's name as its shader's header gives it, or "Untitled" when it gives none. */
  const layerName = (id: string): string => {
    const name = compiles.get(id)?.header.name ?? '';
    return name === '' ? 'Untitled' : name;
  };

  /** The layers that can play a transition: those that read input B. */
  const transitionLayers = (): { id: string; name: string }[] =>
    stack.layers
      .filter((layer) =>
        parseSockets(layer.source).inputs.some((input) => input.name === SECOND_INPUT),
      )
      .map((layer) => ({ id: layer.id, name: layerName(layer.id) }));

  /** Draw the timeline strip from the stack's timeline. */
  const showTimeline = (): void => {
    const { timeline } = stack;
    const layers = transitionLayers();
    timelineStrip.setTimeline({
      shots: timeline.shots.map((shot) => ({
        label: shot.source.label,
        hold: shot.hold,
        missing: timelinePlayer.isMissing(shot),
      })),
      transitions: timeline.transitions.map((transition) => {
        const length = transitionLength(transition, hasLayer);
        return {
          ...transition,
          name: length === 0 ? 'Cut' : layerName(transition.layerId ?? ''),
          length,
        };
      }),
      loop: timeline.loop,
      layers,
      keys: selectedKeys(),
    });
  };

  /** The keys on the selected layer's sliders, for the strip to mark. */
  const selectedKeys = (): KeyView[] => {
    const layer = stack.selected;
    const specs = layer ? (compiles.get(layer.id)?.specs ?? []) : [];
    return stack.timeline.tracks.flatMap((track) => {
      const spec = specs.find((each) => each.name === track.uniform);
      return track.layerId === layer?.id && spec?.type === 'float'
        ? track.keys.map((key) => ({
            ...key,
            uniform: track.uniform,
            label: spec.label,
            min: spec.min,
            max: spec.max,
            step: spec.step,
          }))
        : [];
    });
  };

  // An animated slider of the selected layer shows its value at the
  // playhead, in frames of its own, apart from the render loop, while the
  // timeline plays and the layer has keys.
  let keysFrame = 0;
  const keyValues = new Map<string, number>();
  const followKeys = (): void => {
    if (keysFrame !== 0) {
      return;
    }
    const step = (): void => {
      const layer = scratchShown() ? null : stack.selected;
      const tracks = layer
        ? stack.timeline.tracks.filter((track) => track.layerId === layer.id)
        : [];
      if (!layer || !timelineActive || tracks.length === 0) {
        keysFrame = 0;
        return;
      }
      keyValues.clear();
      for (const track of tracks) {
        const value = sliderValueNow(layer, track.uniform);
        if (value !== null) {
          keyValues.set(track.uniform, value);
        }
      }
      controlsPanel.showKeyValues(keyValues);
      keysFrame = requestAnimationFrame(step);
    };
    keysFrame = requestAnimationFrame(step);
  };

  // Rows A and B name the shots on show, in frames of their own while the
  // timeline plays, and their own media again once it stops. The panel
  // writes a row only when its shot changes.
  let shotsFrame = 0;
  const shotOnShow = (index: number): ShotOnShow | null => {
    const shot = stack.timeline.shots[index];
    return shot ? { label: shot.source.label, place: index + 1 } : null;
  };
  const followShots = (): void => {
    if (shotsFrame !== 0) {
      return;
    }
    const step = (): void => {
      if (!timelineActive) {
        inputPanel.setShot('a', null);
        inputPanel.setShot('b', null);
        shotsFrame = 0;
        return;
      }
      inputPanel.setShot('a', shotOnShow(timelinePlayer.moment.a));
      inputPanel.setShot('b', shotOnShow(timelinePlayer.moment.b));
      shotsFrame = requestAnimationFrame(step);
    };
    shotsFrame = requestAnimationFrame(step);
  };

  /**
   * Follow the stack's timeline. When it starts to play, A and B and every
   * layer's progress are its; when it stops, they go back to the inputs and
   * the Progress slider.
   */
  const applyTimeline = (): void => {
    layerIds = new Set(stack.layers.map((layer) => layer.id));
    progressLayers = [...layerIds];
    timelinePlayer.setTimeline(stack.timeline, hasLayer);
    const active = timelinePlayer.active;
    if (active !== timelineActive) {
      timelineActive = active;
      previewBar.setProgressShown(!active);
      // The next frame gives the renderers the shots on show.
      shownA = undefined;
      shownB = undefined;
      if (!active) {
        for (const id of progressLayers) {
          renderer.driveProgress(id, null);
        }
        frame.progress = sliderProgress;
        showPicture('a', inputs.get('a'));
        showPicture('b', inputs.get('b'));
      }
    }
    followShots();
    showTimeline();
  };

  /** Change the timeline, which the stack saves and reports. */
  const editTimeline = (edit: (timeline: Timeline) => Timeline): void => {
    stack.setTimeline(edit(stack.timeline));
  };

  /** Where a shot chosen in the strip comes from. Several files are a sequence, named by the first. */
  const shotSource = (choice: ShotChoice): ShotSource =>
    choice.kind === 'sample'
      ? { kind: 'sample', url: choice.sample.url, label: choice.sample.label }
      : { kind: 'file', label: choice.files[0]?.name ?? 'File' };

  const togglePlay = (): void => {
    if (timelinePlayer.isPlaying) {
      timelinePlayer.pause();
    } else {
      timelinePlayer.play();
    }
  };

  const timelineStrip = createTimelineStrip(shell.timeline, {
    clock: timelinePlayer,
    samples: SAMPLES,
    fileTypes: SHOT_FILE_TYPES,
    onPlay: togglePlay,
    onLoop: (loop) => {
      editTimeline((timeline) => ({ ...timeline, loop }));
    },
    onSeek: (seconds) => {
      timelinePlayer.seek(seconds);
    },
    onAddShot: (choice) => {
      shotsAdded += 1;
      const shot: Shot = {
        id: `added-shot-${shotsAdded}`,
        source: shotSource(choice),
        hold: HOLD.initial,
      };
      // A file is loaded before the shot joins, so it never reads as missing.
      if (choice.kind === 'files') {
        timelinePlayer.loadFiles(shot, choice.files);
      }
      // A new transition plays the layer the one before it played, or the
      // first transition in the stack, or is a cut when there is none.
      const previous = stack.timeline.transitions.at(-1)?.layerId ?? null;
      const layerId =
        previous !== null && hasLayer(previous) ? previous : (transitionLayers()[0]?.id ?? null);
      const custom = EASINGS.find((easing) => easing.id === 'custom')?.curve ?? [0, 0, 1, 1];
      editTimeline((timeline) =>
        addShot(timeline, shot, {
          layerId,
          duration: DURATION.initial,
          easing: 'ease-in-out',
          curve: custom,
        }),
      );
      previewBar.setStatus('');
    },
    onShotSource: (index, choice) => {
      const shot = stack.timeline.shots[index];
      if (!shot) {
        return;
      }
      const changed: Shot = { ...shot, source: shotSource(choice) };
      if (choice.kind === 'files') {
        timelinePlayer.loadFiles(changed, choice.files);
      }
      editTimeline((timeline) => changeShot(timeline, index, { source: changed.source }));
    },
    onHold: (index, hold) => {
      editTimeline((timeline) => changeShot(timeline, index, { hold }));
    },
    onMoveShot: (index, by) => {
      editTimeline((timeline) => moveShot(timeline, index, by));
    },
    onRemoveShot: (index) => {
      editTimeline((timeline) => removeShot(timeline, index));
    },
    onTransition: (index, change) => {
      editTimeline((timeline) => changeTransition(timeline, index, change));
    },
    onKey: (uniform, time, change) => {
      const layer = stack.selected;
      const index = layer
        ? (trackOf(stack.timeline, layer.id, uniform)?.keys.findIndex((key) => key.time === time) ??
          -1)
        : -1;
      if (layer && index >= 0) {
        editTimeline((timeline) => changeKey(timeline, layer.id, uniform, index, change));
      }
    },
    onRemoveKey: (uniform, time) => {
      const layer = stack.selected;
      const index = layer
        ? (trackOf(stack.timeline, layer.id, uniform)?.keys.findIndex((key) => key.time === time) ??
          -1)
        : -1;
      if (layer && index >= 0) {
        editTimeline((timeline) => removeKey(timeline, layer.id, uniform, index));
      }
    },
  });
  timelineStrip.setShown(shell.timelineOpen());
  shell.watchTimeline((open) => {
    timelineStrip.setShown(open);
  });

  // The stack's name in the top bar, and the Stack menu it opens.
  const stackMenu = createStackMenu({
    container: shell.start,
    current: workingStack,
    load: (saved, kept, fromClick) => {
      // The scratch's layer belonged to the stack being replaced, and a
      // layer of the new one may have the same id.
      scratch?.forgetOrigin();
      stack.load(saved.stack);
      // A stack saved without its inputs opens over what they hold.
      return saved.inputs
        ? applyInputs(saved.inputs, kept, fromClick)
        : Promise.resolve({ names: [], kept: false });
    },
    loadMissing,
    onNew: resetScratch,
    still: () =>
      capturePreviewStill(shell.canvas, () => {
        renderer.render(frame);
      }),
    onSession: rememberSoon,
    onStatus: (message) => {
      previewBar.setStatus(message);
    },
    onCompositions: () => {
      openCompositionsDialog({
        compositions: COMPOSITIONS,
        still: compositionStill,
        onOpen: (composition) => {
          // A composition names library effects, so one the library has
          // lost is reported rather than opened half-built.
          try {
            stackMenu.openBuilt(buildComposition(composition, EFFECTS), composition.name);
          } catch (error) {
            previewBar.setStatus(error instanceof Error ? error.message : String(error));
          }
        },
      });
    },
  });

  // Start from the last visit's stack, or from one effect on a first visit.
  const recalled = recallStack();
  const firstEffect = findEffect(FIRST_EFFECT_ID);
  if (recalled) {
    stack.load(recalled.stack);
  } else if (firstEffect) {
    stack.add(firstEffect.id, firstEffect.source);
  }

  // Export
  /**
   * Build the Export dialog. The dialog, the exporters and the code they
   * write are fetched here, the first time Export is opened, so a visit that
   * never exports does not pay for them.
   */
  const loadExportDialog = async (): Promise<ExportDialog> => {
    const [
      { createExportDialog },
      { exportCode },
      { captureFrame, recordCanvas, recordingType },
      { snapshotFrame },
    ] = await Promise.all([
      import('./ui/export-dialog'),
      import('./export/export-code'),
      import('./export/capture'),
      import('./export/media-snapshot'),
    ]);
    return createExportDialog({
      status: () => {
        const broken = stack.layers.find(
          (layer) => (compiles.get(layer.id)?.errors.length ?? 0) > 0,
        );
        const passes = renderer.measure().passes.length;
        const size = `${shell.canvas.width} × ${shell.canvas.height}`;
        const pointSimulation = stack.layers.find((layer) => {
          const assembled = assembleSource(layer.source, perf.quality);
          return assembled.particleCount !== null && assembled.simulates;
        });
        const selected = stack.selected;
        return {
          summary: `${passes} ${passes === 1 ? 'pass' : 'passes'} · ${perf.quality.charAt(0).toUpperCase()}${perf.quality.slice(1)} quality · ${size}`,
          // Exported code holds each shader as it is written now, so a shader
          // that does not compile would give an export that does not run.
          problem: broken
            ? `${compiles.get(broken.id)?.header.name ?? 'A layer'} has a shader error. Fix it to export code.`
            : null,
          // three.js has no transform feedback, which a particle simulation
          // keeps its points' state with.
          threeProblem: pointSimulation
            ? `${compiles.get(pointSimulation.id)?.header.name ?? 'A layer'} keeps its points' state with transform feedback, which three.js cannot run. The other formats can.`
            : null,
          layerName: selected ? (compiles.get(selected.id)?.header.name ?? '') : null,
          size,
          canRecord: recordingType() !== null,
          timeline: timelineActive ? timelinePlayer.duration : null,
        };
      },
      code: (format) =>
        exportCode(format, {
          stack,
          layer: stack.selected,
          quality: perf.quality,
          progress: frame.progress,
          fit: fits,
          depthWhite,
          audio: bands.settings,
          media: { a: inputs.get('a'), b: inputs.get('b'), depth: inputs.get('depth') },
          shots: stack.timeline.shots.map((_, index) => timelinePlayer.inputOf(index)),
          readInput: (slot) => renderer.readInput(slot),
          readFrame: () =>
            snapshotFrame(shell.canvas, () => {
              renderer.render(frame);
            }),
        }),
      frame: () =>
        captureFrame(shell.canvas, () => {
          renderer.render(frame);
        }),
      record: ({ seconds, sweep, signal, onProgress }) => {
        if (timelineActive) {
          // The whole timeline is recorded from its start, and then left
          // where it was.
          const { time, isPlaying } = timelinePlayer;
          timelinePlayer.seek(0);
          timelinePlayer.play();
          return recordCanvas(shell.canvas, {
            seconds: timelinePlayer.duration,
            signal,
            onProgress,
          }).finally(() => {
            timelinePlayer.seek(time);
            if (!isPlaying) {
              timelinePlayer.pause();
            }
          });
        }
        const progress = frame.progress;
        return recordCanvas(shell.canvas, {
          seconds,
          signal,
          onProgress: (fraction) => {
            if (sweep) {
              frame.progress = fraction;
            }
            onProgress(fraction);
          },
        }).finally(() => {
          frame.progress = progress;
        });
      },
    });
  };
  let exportDialog: Promise<ExportDialog> | null = null;
  const openExport = (): void => {
    // The export is written from the code as it reads now, so an edit still
    // waiting to be compiled is compiled first. What is exported is the
    // stack, so the preview shows it.
    compilePending();
    setView('stack');
    exportDialog ??= loadExportDialog();
    exportDialog.then(
      (dialog) => {
        dialog.open();
      },
      () => {
        exportDialog = null;
        previewBar.setStatus('Export could not be loaded.');
      },
    );
  };

  // Performance
  const readout = createPerfReadout();
  readout.setMode(perf.readout);
  renderer.setPassTiming(perf.readout === 'passes');
  scratch?.renderer.setPassTiming(perf.readout === 'passes');
  // The readout goes straight after the canvases, under the editor overlay.
  (scratch?.canvas ?? shell.canvas).after(readout.element);
  const showReadout = (): void => {
    if (perf.readout === 'off') {
      return;
    }
    readout.show({
      framesPerSecond: frameTimer.framesPerSecond,
      frameTime: frameTimer.frameTime,
      width: shell.canvas.width,
      height: shell.canvas.height,
      cost: shown().measure(),
      nameOf: (layerId) =>
        (layerId === SCRATCH_ID ? scratchCompile : compiles.get(layerId))?.header.name ?? '',
    });
  };
  window.setInterval(showReadout, READOUT_INTERVAL_MS);

  const setReadout = (mode: ReadoutMode): void => {
    perf.readout = mode;
    savePerfSettings(perf);
    readout.setMode(mode);
    // Layers are timed one by one only while their times are on show.
    renderer.setPassTiming(mode === 'passes');
    scratch?.renderer.setPassTiming(mode === 'passes');
    showReadout();
  };
  const setQuality = (quality: Quality): void => {
    perf.quality = quality;
    savePerfSettings(perf);
    renderer.setQuality(quality);
    scratch?.renderer.setQuality(quality);
    // The Compiled view shows the text sent to the GPU, and the quality level
    // is written into that text, so every layer's record is brought up to date.
    for (const layer of stack.layers) {
      compileLayer(layer);
    }
    compileScratch();
    showSelected();
  };

  /**
   * Match the canvas's size in memory (real pixels) to its size on the page
   * (CSS pixels) times the display's pixel ratio, which keeps the picture
   * sharp on high-density screens, and then times the render scale. Below
   * 100% there are fewer pixels to shade, and the browser stretches the
   * picture to fill the same space on the page.
   */
  const fitCanvas = (): void => {
    // The two canvases cover the same place, and the hidden one measures
    // nothing, so the one on show gives the size for both.
    const canvas = view === 'scratch' && scratch ? scratch.canvas : shell.canvas;
    const scale = window.devicePixelRatio * renderScale;
    const width = Math.max(1, Math.round(canvas.clientWidth * scale));
    const height = Math.max(1, Math.round(canvas.clientHeight * scale));
    renderer.resize(width, height);
    scratch?.renderer.resize(width, height);
    previewBar.setSize(width, height);
  };
  const setScale = (scale: number | 'auto'): void => {
    perf.autoScale = scale === 'auto';
    if (scale !== 'auto') {
      perf.scale = scale;
      renderScale = scale;
    }
    // Automatic scaling starts from the scale in use and waits for fresh
    // timings before it moves.
    autoScale.reset();
    savePerfSettings(perf);
    fitCanvas();
    perfControls.showScale(renderScale);
  };
  // While the scale is automatic, move it a step when the frame's cost says
  // to. A hidden tab draws no frames, so there is nothing to judge.
  window.setInterval(() => {
    if (!perf.autoScale || document.hidden) {
      return;
    }
    const next = autoScale.next(renderScale, shown().measure().milliseconds, frameTimer.frameTime);
    if (next !== renderScale) {
      renderScale = next;
      fitCanvas();
      perfControls.showScale(next);
    }
  }, AUTO_SCALE_INTERVAL_MS);
  const perfControls = createPerfControls({
    settings: perf,
    scale: renderScale,
    onQuality: setQuality,
    onScale: setScale,
    onReadout: setReadout,
  });

  // Shortcuts
  const showTab =
    (tab: RightTab): (() => void) =>
    () => {
      shell.tabs.select(tab);
    };
  /** Run an action on the selected layer, if there is one and the stack is on show. */
  const onSelected =
    (action: (layer: Layer) => void): (() => void) =>
    () => {
      const layer = stack.selected;
      if (layer && view === 'stack') {
        action(layer);
      }
    };
  const removeSelected = onSelected((layer) => {
    stack.remove(layer.id);
  });
  const shortcuts: Shortcut[] = [
    { key: '[', group: 'Layout', description: 'Toggle left panel', run: shell.toggleLeft },
    { key: ']', group: 'Layout', description: 'Toggle right panel', run: shell.toggleRight },
    { key: 'n', group: 'Layout', description: 'Toggle graph', run: shell.toggleGraph },
    {
      key: 'Home',
      group: 'Graph',
      description: 'Fit the graph in view',
      run: graphView.frame,
    },
    {
      key: 'a',
      shift: true,
      group: 'Graph',
      description: 'Add a node',
      run: () => {
        // The menu opens over the graph, so the graph opens first.
        if (!shell.graphOpen()) {
          shell.toggleGraph();
        }
        graphView.openAddMenu();
      },
    },
    { key: 't', group: 'Layout', description: 'Toggle timeline', run: shell.toggleTimeline },
    {
      key: 's',
      group: 'Layout',
      description: 'Switch between stack and scratch',
      run: () => {
        setView(view === 'stack' ? 'scratch' : 'stack');
      },
    },
    {
      key: 'p',
      group: 'Layout',
      description: 'Change performance readout',
      run: () => {
        const at = READOUT_MODES.findIndex((mode) => mode.id === perf.readout);
        const next = READOUT_MODES[(at + 1) % READOUT_MODES.length];
        if (next) {
          setReadout(next.id);
        }
      },
    },
    {
      key: '.',
      modifier: true,
      group: 'Layout',
      description: 'Toggle overlay mode',
      run: codePanel.toggleOverlay,
    },
    { key: '1', group: 'Selected layer', description: 'Show controls', run: showTab('controls') },
    { key: '2', group: 'Selected layer', description: 'Show code', run: showTab('code') },
    { key: '3', group: 'Selected layer', description: 'Show info', run: showTab('info') },
    {
      key: 'h',
      group: 'Selected layer',
      description: 'Bypass',
      run: onSelected((layer) => {
        stack.setBypass(layer.id, !layer.bypass);
      }),
    },
    {
      key: 'd',
      shift: true,
      group: 'Selected layer',
      description: 'Duplicate',
      run: onSelected((layer) => {
        stack.duplicate(layer.id);
      }),
    },
    { key: 'x', group: 'Selected layer', description: 'Delete', run: removeSelected },
    { key: 'Delete', group: 'Selected layer', description: 'Delete', run: removeSelected },
    { key: 'o', modifier: true, group: 'Stack', description: 'Open stack', run: stackMenu.open },
    { key: 's', modifier: true, group: 'Stack', description: 'Save stack', run: stackMenu.save },
    {
      key: 's',
      modifier: true,
      shift: true,
      group: 'Stack',
      description: 'Save stack as',
      run: stackMenu.saveAs,
    },
    { key: 'e', group: 'Stack', description: 'Export', run: openExport },
    { key: 'k', group: 'Timeline', description: 'Play or pause', run: togglePlay },
    {
      key: ' ',
      group: 'Time',
      description: 'Hold or run time',
      run: () => {
        setHeld(!held);
      },
    },
    { key: '.', group: 'Time', description: 'Step one tick', run: stepTime },
    { key: 'r', group: 'Time', description: 'Restart', run: restartTime },
    { key: 'r', shift: true, group: 'Time', description: 'New seed', run: reseed },
    { key: 'v', group: 'View', description: 'Next field', run: nextField },
    {
      key: 'c',
      group: 'View',
      description: 'Compare with input A',
      run: () => {
        setCompare(comparing ? null : 0.5);
      },
    },
    { key: 'f', group: 'View', description: 'Full screen', run: toggleFullscreen },
  ];
  const sheet = createShortcutSheet(shortcuts);
  // Added after the sheet exists, because this shortcut opens the sheet itself.
  shortcuts.push({ key: '?', group: 'Help', description: 'Keyboard shortcuts', run: sheet.open });
  installShortcuts(shortcuts);
  shell.actions.prepend(
    perfControls.element,
    iconButton({ icon: FileOutput, label: 'Export', shortcut: 'E', onClick: openExport }),
    iconButton({ icon: Keyboard, label: 'Keyboard shortcuts', shortcut: '?', onClick: sheet.open }),
  );

  // Preview. The inputs come back as the last visit left them, or the first
  // two samples on a first visit. A link that names a stack, as the
  // gallery's Open in PASS does, opens it once that is back, asking first if
  // the stack has unsaved changes. Only then does the offline copy start.
  void stackMenu
    .resume(
      (kept) => applyInputs(recalled?.inputs ?? STARTING_INPUTS, kept, false),
      recallSession(),
    )
    .then(fetchLinkedStack)
    .then(async (linked) => {
      if (linked.kind === 'file') {
        await stackMenu.openFile(linked.file);
      } else if (linked.kind === 'refused') {
        previewBar.setStatus(linked.message);
      }
    })
    .finally(keepOfflineCopy);

  const resizes = new ResizeObserver(fitCanvas);
  resizes.observe(shell.canvas);
  if (scratch) {
    resizes.observe(scratch.canvas);
  }
  setView(shell.view);

  // Under the dev server the scratch is kept in `.pass/scratch.frag` as well,
  // and a change made to that file outside PASS, by hand or by Claude Code,
  // comes into the scratch. A build has no `import.meta.hot`, and none of it.
  const hot = import.meta.hot;
  if (hot && scratch) {
    void import('./assist/scratch-link').then(({ linkScratchFile }) => {
      scratchLink = linkScratchFile(hot, scratch.layer.source, (source) => {
        if (source === scratch.layer.source) {
          return;
        }
        // The file goes into the editor as one edit, which undo takes back.
        setView('scratch');
        codePanel.replaceSource(source);
        previewBar.setStatus(
          `The scratch was changed in its file or another PASS window. ${formatModifier()}+Z in the Code tab undoes it.`,
        );
      });
    });
  }

  // Watch the stage, not the canvas, so the pointer still drives the effect
  // when the editor is laid over the preview.
  watchPointer(shell.stage, (x, y) => {
    frame.mouseX = x;
    frame.mouseY = y;
  });

  // A dropped stack file is opened and a sound is listened to; anything else
  // becomes input A.
  watchFileDrops(shell.stage, (files) => {
    const [file] = files;
    if (files.length === 1 && file && isStackFile(file)) {
      void stackMenu.openFile(file);
    } else if (files.length === 1 && file?.type.startsWith('audio/')) {
      void sound.load(loadAudioFile(file));
    } else {
      void inputs.load('a', loadMediaFromFiles(files), { kind: 'files', files });
    }
  });

  startRenderLoop((seconds, now) => {
    frameTimer.tick(now);
    // The stack's clock moves on by the time that passed, unless held, when
    // only a step moves it, by exactly one tick.
    const passed = loopTime === null ? 0 : Math.min(Math.max(seconds - loopTime, 0), 0.1);
    loopTime = seconds;
    if (!held) {
      stackTime += passed;
    } else if (stepping) {
      stackTime += TICK;
      stepping = false;
    }
    frame.time = stackTime;
    bands.update(seconds);
    // Every shader hears the sound through `uSound`, in the bands' order.
    frame.sound[0] = bands.values.level;
    frame.sound[1] = bands.values.bass;
    frame.sound[2] = bands.values.mid;
    frame.sound[3] = bands.values.treble;
    // A shape key that follows the sound is set before its model is posed.
    for (const shape of drivenShapes) {
      shape.input.driveShape(
        shape.index,
        drivenValue(shape.base, shape.min, shape.max, shape.drive, bands.values),
      );
    }
    // So is a slider of its view, before the view is worked out.
    for (const camera of drivenCameras) {
      camera.input.driveCamera(
        camera.control,
        drivenValue(camera.base, camera.min, camera.max, camera.drive, bands.values),
      );
    }
    inputs.update(stackTime, shell.canvas.width, shell.canvas.height);
    timelinePlayer.update(seconds, shell.canvas.width, shell.canvas.height);
    if (timelineActive) {
      // The shots on show go to A and B, handed over only when they change.
      const { moment } = timelinePlayer;
      const a = timelinePlayer.inputOf(moment.a);
      const b = timelinePlayer.inputOf(moment.b);
      if (a !== shownA) {
        shownA = a;
        showPicture('a', a);
      }
      if (b !== shownB) {
        shownB = b;
        showPicture('b', b);
      }
      // The running transition's layer gets its progress, and every other
      // layer 0, where a transition shows its main input unchanged. The
      // scratch follows the running transition, so one can be written
      // against the timeline.
      const running =
        moment.transition < 0
          ? null
          : (stack.timeline.transitions[moment.transition]?.layerId ?? null);
      for (const id of progressLayers) {
        renderer.driveProgress(id, id === running ? moment.progress : 0);
      }
      frame.progress = moment.progress;
    }
    // A slider with keys takes its value from them while the timeline
    // plays, held inside its range, and the sound moves it around that.
    for (const control of driven) {
      const base =
        control.keys && timelineActive
          ? Math.min(
              control.max,
              Math.max(control.min, sampleKeys(control.keys, timelinePlayer.time)),
            )
          : control.base;
      control.renderer.driveUniform(
        control.layerId,
        control.name,
        control.drive
          ? drivenValue(base, control.min, control.max, control.drive, bands.values)
          : base,
      );
    }
    shown().render(frame);
  });
}

start();

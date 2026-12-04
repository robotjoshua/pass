import { FileOutput, FolderOpen, Keyboard, Save } from 'lucide';
import { createControlsPanel } from './controls/controls-panel';
import { parseUniforms } from './controls/uniform-parser';
import type { UniformSpec } from './controls/uniform-spec';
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
import { watchFileDrops } from './media/drop-target';
import { loadMediaFromUrl, loadMediaFromFiles, loadScreen, loadWebcam } from './media/load-media';
import type {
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
import { createTextInput, DEFAULT_TEXT } from './media/text-input';
import { FrameTimer } from './perf/frame-timer';
import type { ReadoutMode } from './perf/perf-settings';
import { READOUT_MODES, loadPerfSettings, savePerfSettings } from './perf/perf-settings';
import {
  STACK_FILE_TYPES,
  downloadStack,
  isStackFile,
  readStackFile,
  recallStack,
  rememberStack,
} from './presets/stack-storage';
import type { FrameInputs } from './renderer/frame-inputs';
import type { Quality } from './renderer/prelude';
import { startRenderLoop } from './renderer/render-loop';
import { Renderer } from './renderer/renderer';
import { EFFECTS, FIRST_EFFECT_ID, findEffect } from './shaders/effects';
import type { ShaderHeader } from './shaders/shader-header';
import { parseShaderHeader } from './shaders/shader-header';
import type { Layer } from './stack/layer';
import { DEPTH_INPUT, parseSockets } from './stack/sockets';
import { createStack } from './stack/stack';
import { createShell } from './ui/app-shell';
import type { ScratchLink } from './assist/scratch-link';
import type { AssistPanel } from './ui/assist-panel';
import { createAudioRow } from './ui/audio-row';
import { createCodePanel } from './ui/code-panel';
import { emptyState, iconButton } from './ui/dom';
import type { ExportDialog } from './ui/export-dialog';
import { chooseFile } from './ui/file-picker';
import { renderInfoPanel } from './ui/info-panel';
import { createInputPanel } from './ui/input-panel';
import type { PreviewView, RightTab } from './ui/layout-store';
import { createLibraryPanel } from './ui/library-panel';
import { createPerfControls } from './ui/perf-controls';
import { createPerfReadout } from './ui/perf-readout';
import { createPreviewBar } from './ui/preview-bar';
import type { Scratch } from './ui/scratch';
import { SCRATCH_ID, createScratch } from './ui/scratch';
import { createShortcutSheet } from './ui/shortcut-sheet';
import type { Shortcut } from './ui/shortcuts';
import { formatModifier, installShortcuts } from './ui/shortcuts';
import { createStackPanel } from './ui/stack-panel';
import { installTooltips } from './ui/tooltip';

/** The inputs that can hold a 3D model. */
const MODEL_SLOTS = ['a', 'b'] as const;

/** Why there is no scratch, when the browser will not give PASS a second WebGL2 context. */
const SCRATCH_REFUSED = 'The scratch needs a second WebGL2 context, which the browser refused.';

/** How long typing must pause before the shader is recompiled. */
const COMPILE_DELAY_MS = 300;

/** How long the stack must be left alone before it is saved in the browser. */
const REMEMBER_DELAY_MS = 500;

/**
 * How often the performance readout is brought up to date. Figures that
 * change every frame cannot be read, and the render loop never touches the
 * page.
 */
const READOUT_INTERVAL_MS = 250;

/** A slider that follows the sound, with what is needed to move it each frame. */
interface DrivenControl {
  /** The renderer that draws the layer: the stack's, or the scratch's. */
  readonly renderer: Renderer;
  readonly layerId: string;
  /** The uniform the slider sets. */
  readonly name: string;
  /** The value the user set, which the sound moves the slider away from. */
  readonly base: number;
  readonly min: number;
  readonly max: number;
  readonly drive: Drive;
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
  const frame: FrameInputs = { time: 0, mouseX: 0.5, mouseY: 0.5, progress: 0 };
  const previewBar = createPreviewBar(shell.previewBar, {
    onView: (next) => {
      setView(next);
    },
    onProgress: (progress) => {
      frame.progress = progress;
    },
    onAddToStack: () => {
      addScratchToStack();
    },
    onSaveToLayer: () => {
      saveScratchToLayer();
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

  const stack = createStack();
  const compiles = new Map<string, LayerCompile>();
  /** Layers whose source has been edited since they were last compiled. */
  const edited = new Set<string>();

  // Left panel
  /** How each input is placed in the frame, which an export has to match. */
  const fits: Record<InputSlot, FitMode> = { a: 'fill', b: 'fill', depth: 'fill' };
  /** Which end of the depth map is near, which an export has to match too. */
  let depthWhite: DepthWhite = 'near';
  /** The last text typed into each input, so choosing Text again brings it back. */
  const texts: Partial<Record<InputSlot, TextSettings>> = {};
  const inputs = new MediaInputs(
    (slot, input) => {
      renderer.setInput(slot, input);
      scratch?.renderer.setInput(slot, input);
      inputPanel.setInput(slot, input);
      previewBar.setStatus((input?.kind === 'model' ? describeMissingTextures(input) : null) ?? '');
      if (slot !== 'depth') {
        followModelDepth(slot, input);
      }
      collectModelDrives();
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
    const depth = inputs.get('depth');
    if (input?.kind === 'model' && depth === null) {
      void inputs.load('depth', Promise.resolve(createModelDepthInput(slot)));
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
      void inputs.load(slot, loadMediaFromUrl(sample.url, sample.label));
    },
    onPickFiles: (slot, files) => {
      if (slot === 'depth' && files.some(isModelFile)) {
        previewBar.setStatus('A 3D model cannot be a depth map.');
        return;
      }
      void inputs.load(slot, loadMediaFromFiles(files));
    },
    onPickText: (slot) => {
      void inputs.load(slot, Promise.resolve(createTextInput(texts[slot] ?? DEFAULT_TEXT)));
    },
    onPickWebcam: (slot) => {
      void inputs.load(slot, loadWebcam());
    },
    onPickScreen: (slot) => {
      void inputs.load(slot, loadScreen());
    },
    onFit: (slot, fit) => {
      fits[slot] = fit;
      renderer.setInputFit(slot, fit);
      scratch?.renderer.setInputFit(slot, fit);
    },
    onPickModelDepth: (of) => {
      void inputs.load('depth', Promise.resolve(createModelDepthInput(of)));
    },
    onClear: (slot) => {
      inputs.clear(slot);
    },
    onDepthWhite: (white) => {
      depthWhite = white;
      renderer.setDepthWhite(white);
      scratch?.renderer.setDepthWhite(white);
    },
    onTextChange: (slot, settings) => {
      texts[slot] = settings;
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
      bands.connect(input?.analyser ?? null);
      audioRow.setInput(input);
      previewBar.setStatus('');
      showSound();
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
    },
    onMuted: (muted) => {
      sound.setMuted(muted);
    },
    folds: shell.folds,
  });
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
  });
  createLibraryPanel(shell.addSection('library', 'Library', 'sized').body, {
    effects: EFFECTS,
    onAdd: (effect) => {
      stack.add(effect.id, effect.source);
      // A depth effect shows next to nothing without a depth map, so say why.
      const readsDepth = parseSockets(effect.source).inputs.some(
        (input) => input.name === DEPTH_INPUT,
      );
      if (readsDepth && inputs.get('depth') === null) {
        previewBar.setStatus(`${effect.name} needs a depth map in input D.`);
      }
    },
  });

  // Under the preview
  const graphView = createGraphView(shell.graph, {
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
            rememberStack(stack);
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
              rememberStack(stack);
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
   * List the sliders that follow the sound, with the value each one moves
   * around. A drive on a uniform the shader no longer has, or that is no
   * longer a slider, is passed over.
   */
  const collectDriven = (): void => {
    const drivenOf = (
      target: Renderer,
      layer: Layer,
      specs: readonly UniformSpec[],
    ): DrivenControl[] => {
      const bindings = resolveBindings(specs, layer.values);
      return [...layer.drives].flatMap(([name, drive]): DrivenControl[] => {
        const spec = specs.find((each) => each.name === name);
        const binding = bindings.find((each) => each.name === name);
        return spec?.type === 'float' && binding?.type === 'float'
          ? [
              {
                renderer: target,
                layerId: layer.id,
                name,
                base: binding.value,
                min: spec.min,
                max: spec.max,
                drive,
              },
            ]
          : [];
      });
    };
    driven = [
      ...stack.layers.flatMap((layer) =>
        drivenOf(renderer, layer, compiles.get(layer.id)?.specs ?? []),
      ),
      ...(scratch ? drivenOf(scratch.renderer, scratch.layer, scratchCompile?.specs ?? []) : []),
    ];
    showSound();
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
    stackPanel.setLayers(
      stack.layers.map(({ id, bypass, opacity, blend }) => ({
        id,
        name: compiles.get(id)?.header.name ?? '',
        bypass,
        opacity,
        blend,
      })),
      stack.selected?.id ?? null,
    );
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
    controlsPanel.render(
      layer.id,
      compile.specs,
      resolveBindings(compile.specs, layer.values),
      working ? [] : (findEffect(layer.effectId)?.presets ?? []),
      layer.drives,
    );
    renderInfoPanel(shell.tabs.panel('info'), compile.header);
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
  const rememberSoon = debounce(() => {
    rememberStack(stack);
  }, REMEMBER_DELAY_MS);

  stack.subscribe((change) => {
    rememberSoon();
    // A change to which layers there are, or which one is selected, is
    // work on the stack, so the preview shows the stack again.
    if (change.kind === 'layers' || change.kind === 'selection') {
      setView('stack');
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
        collectDriven();
        showStack();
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

  // Start from the last visit's stack, or from one effect on a first visit.
  const recalled = recallStack();
  const firstEffect = findEffect(FIRST_EFFECT_ID);
  if (recalled) {
    stack.load(recalled);
  } else if (firstEffect) {
    stack.add(firstEffect.id, firstEffect.source);
  }

  /** Replace the stack with one read from a file, if the file holds one. */
  const openStack = async (file: File): Promise<void> => {
    const saved = await readStackFile(file);
    if (saved) {
      stack.load(saved);
      previewBar.setStatus('');
    } else {
      previewBar.setStatus(`${file.name} is not a PASS stack.`);
    }
  };
  const chooseStack = (): void => {
    chooseFile(STACK_FILE_TYPES, (file) => {
      void openStack(file);
    });
  };
  const saveStack = (): void => {
    downloadStack(stack);
  };

  // Export
  /**
   * Build the Export dialog. The dialog, the exporters and the code they
   * write are fetched here, the first time Export is opened, so a visit that
   * never exports does not pay for them.
   */
  const loadExportDialog = async (): Promise<ExportDialog> => {
    const [{ createExportDialog }, { exportCode }, { captureFrame, recordCanvas, recordingType }] =
      await Promise.all([
        import('./ui/export-dialog'),
        import('./export/export-code'),
        import('./export/capture'),
      ]);
    return createExportDialog({
      status: () => {
        const broken = stack.layers.find(
          (layer) => (compiles.get(layer.id)?.errors.length ?? 0) > 0,
        );
        const passes = renderer.measure().passes.length;
        const size = `${shell.canvas.width} × ${shell.canvas.height}`;
        const selected = stack.selected;
        return {
          summary: `${passes} ${passes === 1 ? 'pass' : 'passes'} · ${perf.quality === 'high' ? 'High' : 'Low'} quality · ${size}`,
          // Exported code holds each shader as it is written now, so a shader
          // that does not compile would give an export that does not run.
          problem: broken
            ? `${compiles.get(broken.id)?.header.name ?? 'A layer'} has a shader error. Fix it to export code.`
            : null,
          layerName: selected ? (compiles.get(selected.id)?.header.name ?? '') : null,
          size,
          canRecord: recordingType() !== null,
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
          readInput: (slot) => renderer.readInput(slot),
        }),
      frame: () =>
        captureFrame(shell.canvas, () => {
          renderer.render(frame);
        }),
      record: ({ seconds, sweep, signal, onProgress }) => {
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
    const scale = window.devicePixelRatio * perf.scale;
    const width = Math.max(1, Math.round(canvas.clientWidth * scale));
    const height = Math.max(1, Math.round(canvas.clientHeight * scale));
    renderer.resize(width, height);
    scratch?.renderer.resize(width, height);
    previewBar.setSize(width, height);
  };
  const setScale = (scale: number): void => {
    perf.scale = scale;
    savePerfSettings(perf);
    fitCanvas();
  };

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
    { key: 'o', modifier: true, group: 'Stack', description: 'Open stack', run: chooseStack },
    { key: 's', modifier: true, group: 'Stack', description: 'Save stack', run: saveStack },
    { key: 'e', group: 'Stack', description: 'Export', run: openExport },
  ];
  const sheet = createShortcutSheet(shortcuts);
  // Added after the sheet exists, because this shortcut opens the sheet itself.
  shortcuts.push({ key: '?', group: 'Help', description: 'Keyboard shortcuts', run: sheet.open });
  installShortcuts(shortcuts);
  const modifier = formatModifier();
  shell.actions.prepend(
    createPerfControls({
      settings: perf,
      onQuality: setQuality,
      onScale: setScale,
      onReadout: setReadout,
    }),
    iconButton({
      icon: FolderOpen,
      label: 'Open stack',
      shortcut: `${modifier}+O`,
      onClick: chooseStack,
    }),
    iconButton({ icon: Save, label: 'Save stack', shortcut: `${modifier}+S`, onClick: saveStack }),
    iconButton({ icon: FileOutput, label: 'Export', shortcut: 'E', onClick: openExport }),
    iconButton({ icon: Keyboard, label: 'Keyboard shortcuts', shortcut: '?', onClick: sheet.open }),
  );

  // Preview
  const [sampleA, sampleB] = SAMPLES;
  if (sampleA && sampleB) {
    void inputs.load('a', loadMediaFromUrl(sampleA.url, sampleA.label));
    void inputs.load('b', loadMediaFromUrl(sampleB.url, sampleB.label));
  }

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
      void openStack(file);
    } else if (files.length === 1 && file?.type.startsWith('audio/')) {
      void sound.load(loadAudioFile(file));
    } else {
      void inputs.load('a', loadMediaFromFiles(files));
    }
  });

  startRenderLoop((seconds, now) => {
    frameTimer.tick(now);
    frame.time = seconds;
    bands.update(seconds);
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
    inputs.update(seconds, shell.canvas.width, shell.canvas.height);
    for (const control of driven) {
      control.renderer.driveUniform(
        control.layerId,
        control.name,
        drivenValue(control.base, control.min, control.max, control.drive, bands.values),
      );
    }
    shown().render(frame);
  });
}

start();

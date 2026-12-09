import { parseUniforms } from '../controls/uniform-parser';
import { resolveBindings } from '../controls/uniform-values';
import type { AudioBand, AudioSettings } from '../media/audio-bands';
import type { DepthWhite, FitMode, InputSlot } from '../media/media-input';
import blendShader from '../renderer/blend.frag?raw';
import fitShader from '../renderer/fit.frag?raw';
import { planFrame } from '../renderer/frame-plan';
import vertexShader from '../renderer/fullscreen.vert?raw';
import pointShader from '../renderer/point.frag?raw';
import type { Quality } from '../renderer/prelude';
import { assembleSource } from '../renderer/prelude';
import type { ShaderTraits } from '../renderer/shader-traits';
import {
  historyShare,
  iterateLevel,
  readShaderTraits,
  stateShare,
} from '../renderer/shader-traits';
import type { UniformType } from '../renderer/uniforms';
import { parseShaderHeader } from '../shaders/shader-header';
import type { Layer, StackDocument } from '../stack/layer';
import type { Curve } from '../stack/timeline';
import { curveOf, isPlayable, transitionLength } from '../stack/timeline';

/** One control of an exported stack: a uniform and the value it starts at. */
export interface ExportUniform {
  /** The uniform's name in its shader. */
  readonly name: string;
  /**
   * The name the control is set by from outside. It is the uniform's name
   * where that is unique in the stack, and has the layer's name worked into
   * it where two layers declare the same one.
   */
  readonly key: string;
  readonly type: UniformType;
  readonly value: number | boolean | readonly number[];
}

/** One control of an exported stack that follows the sound. */
export interface ExportDrive {
  /** The key of the control that is moved. */
  readonly key: string;
  /** The measurement of the sound it follows. */
  readonly band: AudioBand;
  /** How far it moves when the band is at its loudest, as a share of its range, -1 to 1. */
  readonly amount: number;
  /** The control's range, which the moved value is held inside. */
  readonly min: number;
  readonly max: number;
}

/** One layer of an exported stack: a shader and what it needs to run. */
export interface ExportLayer {
  /** The effect's display name. */
  readonly name: string;
  /** The shader exactly as PASS sends it to the GPU, prelude included. */
  readonly shader: string;
  /** How many points a particle effect draws, or 0 for an ordinary effect. */
  readonly particles: number;
  /** Whether the layer keeps its last frame for `uFeedback`. */
  readonly feedback: boolean;
  /** How many half-size levels a pyramid effect draws through, or 0. */
  readonly pyramid: number;
  /** How many draws an iterate effect makes before its result, or 0. */
  readonly iterate: number;
  /**
   * How many times an iterate effect's own textures halve the frame: 1 when
   * exported at low quality, 0 at high, by the same `iterateLevel` rule the
   * preview follows.
   */
  readonly iterateLevel: number;
  /**
   * How many steps a simulation draws for each sixtieth of a second, or 0
   * for a layer that keeps no state. Its steps write `uState`, or a particle
   * effect's `vState`.
   */
  readonly simulate: number;
  /** The share of the frame, each way, a simulation's state takes (see `stateShare`). */
  readonly stateShare: number;
  /** How many state textures a simulation of pixels keeps: 2 if it reads `uState2`. */
  readonly states: number;
  /** How many past frames of the Image input the layer keeps for `uHistory`, or 0. */
  readonly history: number;
  /** The share of the frame, each way, a kept frame takes (see `historyShare`). */
  readonly historyShare: number;
  /** The sampler uniforms the shader reads its pictures through, in order. */
  readonly inputs: readonly string[];
  readonly uniforms: readonly ExportUniform[];
}

/** One draw of one layer in a frame. */
export interface ExportStep {
  /** The layer drawn, as a place in the list of layers. */
  readonly layer: number;
  /**
   * The picture each of the layer's inputs reads, in the order the layer
   * lists them: 0 is black, 1 and 2 are media A and B, and 3 onward are the
   * results of the steps, in order.
   */
  readonly inputs: readonly number[];
  /** Which of the layer's outputs is drawn, for `uOutput`. */
  readonly output: number;
  /** The pooled texture drawn into, or -1 for the layer's own feedback texture. */
  readonly target: number;
  /** How the result is laid over the layer's main input, or null to use it as it is. */
  readonly blend: {
    readonly base: number;
    readonly opacity: number;
    readonly mode: number;
    /** The picture wired to the layer's Mask input, numbered as `inputs` are; 0, black, with none. */
    readonly mask: number;
    /**
     * How the mask is read: 0 not at all, 1 by brightness, 2 by a Mask
     * field's red, 3 by alpha.
     */
    readonly maskRead: number;
    /** Whether the mask is turned over. */
    readonly maskInvert: boolean;
    /** The mask's low and high levels, 0–1. */
    readonly maskLevels: readonly [number, number];
  } | null;
}

/** How one shot of an exported timeline gives way to the next. */
export interface ExportTransition {
  /** The layer whose progress runs, as a place in the list of layers, or -1 if it draws nothing. */
  readonly layer: number;
  /** Seconds it takes, or 0 for a cut. */
  readonly length: number;
  /** The easing curve, as CSS `cubic-bezier` writes it. */
  readonly curve: Curve;
}

/** A slider's value at one moment of an exported timeline. */
export interface ExportKey {
  /** Seconds from the start of the timeline. */
  readonly time: number;
  readonly value: number;
  /** The easing toward the next key, as CSS `cubic-bezier` writes it. */
  readonly curve: Curve;
}

/** The keys of one control of an exported stack. */
export interface ExportTrack {
  /** The key of the control they move. */
  readonly key: string;
  /** The control's range, which the value is held inside. */
  readonly min: number;
  readonly max: number;
  /** In order of time, at least one. */
  readonly keys: readonly ExportKey[];
}

/** A timeline as the export runtimes play it. */
export interface ExportTimeline {
  /** How long each shot holds the screen alone, in seconds, in order. */
  readonly holds: readonly number[];
  /** One fewer than the shots: transition N leads from shot N to shot N + 1. */
  readonly transitions: readonly ExportTransition[];
  /** The controls the timeline moves. */
  readonly tracks: readonly ExportTrack[];
  readonly loop: boolean;
}

/**
 * A stack as an exporter needs it: every shader as text, and the frame
 * already planned, so the code that plays it only has to follow the list.
 */
export interface ExportModel {
  /** The shaders PASS itself adds to every stack. */
  readonly shaders: {
    readonly vertex: string;
    readonly point: string;
    readonly fit: string;
    readonly blend: string;
  };
  readonly layers: readonly ExportLayer[];
  readonly steps: readonly ExportStep[];
  /** How many pooled textures the steps draw into. */
  readonly targets: number;
  /** The picture that is shown, numbered as a step's inputs are. */
  readonly output: number;
  /** Whether anything reads each media input. */
  readonly reads: Readonly<Record<InputSlot, boolean>>;
  /** Whether each media input fills the frame or shows whole. */
  readonly fit: Readonly<Record<InputSlot, FitMode>>;
  /** Which end of the depth map is close to the camera. */
  readonly depthWhite: DepthWhite;
  /** The transition progress the stack starts at, 0–1. */
  readonly progress: number;
  /** How the sound is measured: the preview's Sensitivity and Smoothing. */
  readonly audio: AudioSettings;
  /** The controls that follow the sound. */
  readonly drives: readonly ExportDrive[];
  /** Whether a layer's shader reads the sound itself, through `uSound`. */
  readonly hearsSound: boolean;
  /** The shots and transitions to play, or null for a stack whose transitions follow `progress`. */
  readonly timeline: ExportTimeline | null;
}

export interface ExportSettings {
  readonly quality: Quality;
  /** The preview's transition progress, which the export starts from. */
  readonly progress: number;
  /** How the preview places each media input in the frame. */
  readonly fit: Readonly<Record<InputSlot, FitMode>>;
  /** Which end of the preview's depth map is close to the camera. */
  readonly depthWhite: DepthWhite;
  /** How the preview measures its sound. */
  readonly audio: AudioSettings;
}

/** A name with everything but letters and digits removed, each word capitalised. */
function pascalCase(name: string): string {
  return name
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word !== '')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join('');
}

/**
 * Give every control a name of its own. A uniform only one layer declares
 * keeps its name. Where several layers declare the same one, each gets its
 * layer's name after the `u`, as in `uBloomStrength`, and a second layer of
 * the same effect is numbered, as in `uBloom2Strength`.
 */
function nameControls(
  layers: readonly { name: string; uniforms: readonly string[] }[],
): string[][] {
  const uses = new Map<string, number>();
  for (const uniform of layers.flatMap((layer) => layer.uniforms)) {
    uses.set(uniform, (uses.get(uniform) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  const taken = new Set<string>();
  return layers.map((layer) => {
    const title = pascalCase(layer.name) || 'Layer';
    const count = (seen.get(title) ?? 0) + 1;
    seen.set(title, count);
    const prefix = count === 1 ? title : `${title}${count}`;
    return layer.uniforms.map((uniform) => {
      const rest = /^u[A-Z]/.test(uniform) ? uniform.slice(1) : pascalCase(uniform);
      let key = uses.get(uniform) === 1 ? uniform : `u${prefix}${rest}`;
      // A layer's own name can still produce a name that is in use.
      while (taken.has(key)) {
        key += '_';
      }
      taken.add(key);
      return key;
    });
  });
}

/**
 * Describe a stack for export. Only the layers the output depends on are
 * included, in the order they run, wired and blended exactly as the preview
 * draws them. Every layer's shader must compile; the caller checks that first.
 */
export function buildExportModel(stack: StackDocument, settings: ExportSettings): ExportModel {
  const assembled = new Map(
    stack.layers.map((layer) => [layer.id, assembleSource(layer.source, settings.quality)]),
  );
  const particlesOf = (layer: Layer): number | null =>
    assembled.get(layer.id)?.particleCount ?? null;
  const traitsOf = (layer: Layer): ShaderTraits =>
    readShaderTraits(layer.source, particlesOf(layer) !== null);
  const plan = planFrame(stack.layers, stack.output, traitsOf);

  // The layers the frame draws, each once, in the order they first run.
  const used = [...new Set(plan.steps.map((step) => step.layerId))].flatMap((id) =>
    stack.layers.filter((layer) => layer.id === id),
  );
  const specs = used.map((layer) => parseUniforms(layer.source));
  const bindings = used.map((layer, index) => resolveBindings(specs[index] ?? [], layer.values));
  const names = used.map((layer) => parseShaderHeader(layer.source).name);
  const keys = nameControls(
    used.map((_, index) => ({
      name: names[index] ?? '',
      uniforms: (bindings[index] ?? []).map((binding) => binding.name),
    })),
  );

  /** A slider of a drawn layer, with the key it is set by, or null if it is not one. */
  const sliderOf = (
    layerId: string,
    uniform: string,
  ): { readonly key: string; readonly min: number; readonly max: number } | null => {
    const index = used.findIndex((layer) => layer.id === layerId);
    const at = (specs[index] ?? []).findIndex((spec) => spec.name === uniform);
    const spec = specs[index]?.[at];
    return spec?.type === 'float'
      ? { key: keys[index]?.[at] ?? spec.name, min: spec.min, max: spec.max }
      : null;
  };

  // A drive on a uniform the shader no longer has, or that is no longer a
  // slider, is left out, as the preview leaves it out.
  const drives = used.flatMap((layer, index) =>
    (specs[index] ?? []).flatMap((spec, at): ExportDrive[] => {
      const drive = layer.drives.get(spec.name);
      return drive && spec.type === 'float'
        ? [
            {
              key: keys[index]?.[at] ?? spec.name,
              band: drive.band,
              amount: drive.amount,
              min: spec.min,
              max: spec.max,
            },
          ]
        : [];
    }),
  );

  return {
    shaders: { vertex: vertexShader, point: pointShader, fit: fitShader, blend: blendShader },
    layers: used.map((layer, index): ExportLayer => {
      const traits = traitsOf(layer);
      return {
        name: names[index] ?? '',
        shader: assembled.get(layer.id)?.text ?? '',
        particles: particlesOf(layer) ?? 0,
        feedback: traits.keepsFeedback,
        pyramid: traits.pyramidLevels,
        iterate: traits.iterations,
        iterateLevel: iterateLevel(settings.quality),
        simulate: traits.simulationSteps,
        stateShare: stateShare(traits.simulationScale, settings.quality),
        states: assembled.get(layer.id)?.secondState === true ? 2 : 1,
        history: traits.historyFrames,
        historyShare: historyShare(settings.quality),
        inputs: traits.inputNames,
        uniforms: (bindings[index] ?? []).map((binding, at) => ({
          name: binding.name,
          key: keys[index]?.[at] ?? binding.name,
          type: binding.type,
          value: binding.value,
        })),
      };
    }),
    steps: plan.steps.map((step) => ({
      layer: used.findIndex((layer) => layer.id === step.layerId),
      inputs: step.inputs,
      output: step.output,
      target: step.target,
      blend: step.blended
        ? {
            base: step.base,
            opacity: step.opacity,
            mode: step.mode,
            mask: step.mask,
            maskRead: step.maskRead,
            maskInvert: step.maskInvert,
            maskLevels: [step.maskLow, step.maskHigh],
          }
        : null,
    })),
    targets: plan.targets,
    output: plan.output,
    reads: plan.reads,
    fit: { a: settings.fit.a, b: settings.fit.b, depth: settings.fit.depth },
    depthWhite: settings.depthWhite,
    progress: settings.progress,
    audio: { sensitivity: settings.audio.sensitivity, smoothing: settings.audio.smoothing },
    drives,
    hearsSound: used.some((layer) => /\buSound\b/.test(layer.source)),
    timeline: exportTimeline(stack, used, sliderOf),
  };
}

/**
 * Write the stack's timeline for export, or null if it has no shot to
 * play. A transition takes as long as it does in the preview, whose layer is
 * in the stack, even when the layer does not reach the output and so has
 * no place in the exported list.
 */
function exportTimeline(
  stack: StackDocument,
  used: readonly Layer[],
  sliderOf: (
    layerId: string,
    uniform: string,
  ) => { readonly key: string; readonly min: number; readonly max: number } | null,
): ExportTimeline | null {
  const { timeline } = stack;
  if (!isPlayable(timeline)) {
    return null;
  }
  const has = (id: string): boolean => stack.layers.some((layer) => layer.id === id);
  return {
    holds: timeline.shots.map((shot) => shot.hold),
    transitions: timeline.transitions.map((transition) => ({
      layer: used.findIndex((layer) => layer.id === transition.layerId),
      length: transitionLength(transition, has),
      curve: curveOf(transition),
    })),
    // Keys on a layer the frame does not draw, or on what is no longer a
    // slider, move nothing, and are left out.
    tracks: timeline.tracks.flatMap((track): ExportTrack[] => {
      const slider = sliderOf(track.layerId, track.uniform);
      return slider
        ? [
            {
              ...slider,
              keys: track.keys.map((key) => ({
                time: key.time,
                value: key.value,
                curve: curveOf(key),
              })),
            },
          ]
        : [];
    }),
    loop: timeline.loop,
  };
}

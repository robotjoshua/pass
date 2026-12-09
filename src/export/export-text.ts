import { AUDIO_BANDS } from '../media/audio-bands';
import type { ExportDrive, ExportModel, ExportTransition, ExportUniform } from './export-model';
import { printLiteral } from './js-literal';

/** A finished export: text ready to be saved or copied. */
export interface ExportFile {
  /** The file name suggested when saving. */
  readonly name: string;
  /** The MIME type the file is saved as. */
  readonly type: string;
  readonly text: string;
}

/** What goes where a template says `__PASS_NAME__`: a value or a block of code. */
export type TemplatePart = { readonly literal: unknown } | { readonly code: string };

/** A line holding a placeholder, split into its indent, what is before it and its name. */
const PLACEHOLDER_LINE = /^(\s*)(.*)__PASS_([A-Z]+)__(.*)$/;

/**
 * Fill in an export template. The templates are the `runtime-*.js` files:
 * real, formatted JavaScript with a placeholder where the stack goes. A value
 * is written as a literal in place of its placeholder. A block of code
 * replaces the whole line the placeholder is on, indented to match it.
 */
export function fillTemplate(
  template: string,
  parts: Readonly<Record<string, TemplatePart>>,
): string {
  return template
    .split('\n')
    .map((line) => {
      const [, indent = '', before = '', name = '', after = ''] = PLACEHOLDER_LINE.exec(line) ?? [];
      const part = parts[name];
      if (!part) {
        return line;
      }
      if ('literal' in part) {
        return `${indent}${before}${printLiteral(part.literal, indent)}${after}`;
      }
      return part.code
        .trimEnd()
        .split('\n')
        .map((codeLine) => (codeLine === '' ? '' : indent + codeLine))
        .join('\n');
    })
    .join('\n');
}

/** A number as it is written in notes, without the noise of float rounding. */
function printNumber(value: number): string {
  return String(Number(value.toFixed(4)));
}

/** A control's value as it is written in notes. */
export function printValue(value: ExportUniform['value']): string {
  if (typeof value === 'number') {
    return printNumber(value);
  }
  return typeof value === 'boolean' ? String(value) : `[${value.map(printNumber).join(', ')}]`;
}

/** A colour as `#rrggbb`, which is how an attribute spells it. */
export function printHexColor(value: readonly number[]): string {
  const channel = (amount: number): string =>
    Math.round(Math.min(1, Math.max(0, amount)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${value.map(channel).join('')}`;
}

const BLEND_NAMES = ['Normal', 'Add', 'Multiply', 'Screen', 'Overlay'];

/**
 * The lines every export's opening comment starts with: where the code came
 * from, and the layers it draws in the order they run.
 */
export function describeLayers(model: ExportModel): string[] {
  const lines = ['Exported from PASS.', ''];
  if (model.steps.length === 0) {
    return [...lines, 'The stack has no layers that reach the output.'];
  }
  lines.push('Layers, in the order they run:');
  model.steps.forEach((step, index) => {
    const name = model.layers[step.layer]?.name ?? '';
    // A masked layer says so, since the picture it shows depends on the mask.
    const masked = step.blend !== null && step.blend.maskRead !== 0 ? ', masked' : '';
    const blend = step.blend
      ? ` (${BLEND_NAMES[step.blend.mode] ?? ''}, ${Math.round(step.blend.opacity * 100)}%${masked})`
      : '';
    lines.push(`  ${index + 1}. ${name}${blend}`);
  });
  return lines;
}

/** A drive as a note beside its control, such as "follows Bass by +0.5". */
function printDrive(drive: ExportDrive): string {
  const band = AUDIO_BANDS.find((each) => each.id === drive.band)?.label ?? '';
  return `follows ${band} by ${drive.amount < 0 ? '' : '+'}${printNumber(drive.amount)}`;
}

/**
 * What an opening comment says about sound, for a stack with controls that
 * follow it. `call` is how the export is handed a sound, such as
 * `player.setAudio(source)`. A stack with no such control gets no lines.
 */
export function describeAudio(model: ExportModel, call: string): string[] {
  if (model.drives.length === 0 && !model.hearsSound) {
    return [];
  }
  const what =
    model.drives.length === 0
      ? 'the layers that listen'
      : model.hearsSound
        ? 'the controls marked "follows", and the layers that listen,'
        : 'the controls marked "follows"';
  return [
    '',
    `Sound: ${call} gives ${what} a sound to`,
    'move with. It takes an <audio> or <video> element, a MediaStream such as a',
    'microphone, or an AnalyserNode. Until then they hear silence.',
  ];
}

/** A number of seconds as notes write it, such as "2.5 s". */
function printSeconds(seconds: number): string {
  return `${printNumber(seconds)} s`;
}

/** A transition as a line of notes: its layer, length and curve, or a cut. */
function printTransition(model: ExportModel, transition: ExportTransition): string {
  if (transition.length === 0) {
    return 'Cut';
  }
  const name = model.layers[transition.layer]?.name ?? 'A layer that does not reach the output';
  const curve = transition.curve.map(printNumber).join(', ');
  return `${name}, ${printSeconds(transition.length)}, cubic-bezier(${curve})`;
}

/**
 * What an opening comment says about the timeline: the shots and the
 * transitions in the order they play, the controls its keys move, and how
 * to steer it. `subject` is
 * what the calls are made on, such as `player`. A stack with no timeline
 * gets no lines.
 */
export function describeTimeline(model: ExportModel, subject: string): string[] {
  const { timeline } = model;
  if (!timeline) {
    return [];
  }
  const lines = [
    '',
    timeline.holds.length === 1
      ? 'Timeline: 1 shot plays in input A,'
      : `Timeline: ${timeline.holds.length} shots play through inputs A and B in turn,`,
    `${timeline.loop ? 'looping' : 'once'}, from the start:`,
  ];
  timeline.holds.forEach((hold, index) => {
    lines.push(`  Shot ${index + 1}, held ${printSeconds(hold)}`);
    const transition = timeline.transitions[index];
    if (transition) {
      lines.push(`    ${printTransition(model, transition)}`);
    }
  });
  if (timeline.tracks.length > 0) {
    lines.push('Keys move these controls as it plays, each eased to the next,');
    lines.push('and set() leaves them to the keys:');
    for (const track of timeline.tracks) {
      const keys = track.keys.map(
        (key) => `${printNumber(key.value)} at ${printSeconds(key.time)}`,
      );
      lines.push(`  ${track.key}: ${keys.join(', ')}`);
    }
  }
  lines.push(`${subject}.play(), ${subject}.pause() and ${subject}.seek(seconds) steer it.`);
  return lines;
}

/**
 * A table of the stack's controls for an opening comment, grouped under the
 * layer each belongs to: one line for each control, with the name it is set
 * by, its type and the value it starts at, and what it follows if the sound
 * moves it.
 */
export function describeControls(
  model: ExportModel,
  nameOf: (uniform: ExportUniform) => string,
  valueOf: (uniform: ExportUniform) => string = (uniform) => printValue(uniform.value),
): string[] {
  const controls = model.layers.flatMap((layer) => layer.uniforms);
  if (controls.length === 0) {
    return ['  (none)'];
  }
  const width = Math.max(0, ...controls.map((uniform) => nameOf(uniform).length));
  const line = (uniform: ExportUniform): string => {
    const drive = model.drives.find((each) => each.key === uniform.key);
    const text = `    ${nameOf(uniform).padEnd(width)}  ${uniform.type.padEnd(5)}  ${valueOf(uniform)}`;
    return drive ? `${text}  (${printDrive(drive)})` : text;
  };
  return model.layers
    .filter((layer) => layer.uniforms.length > 0)
    .flatMap((layer) => [`  ${layer.name}`, ...layer.uniforms.map(line)]);
}

/** Wrap lines in a block comment. */
export function blockComment(lines: readonly string[]): string {
  return ['/*', ...lines.map((line) => (line === '' ? ' *' : ` * ${line}`)), ' */'].join('\n');
}

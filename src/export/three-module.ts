import type { ExportModel } from './export-model';
import type { ExportFile } from './export-text';
import {
  blockComment,
  describeAudio,
  describeControls,
  describeLayers,
  describeTimeline,
  fillTemplate,
} from './export-text';
import audioSource from './runtime-audio.js?raw';
import threeTemplate from './runtime-three.js?raw';
import timelineSource from './runtime-timeline.js?raw';

/**
 * Export a stack as an ES module for three.js. The module imports `three` as
 * any three.js project does and exports one class, `PassEffect`, which runs
 * the stack on a renderer the project already has.
 */
export function exportThreeModule(model: ExportModel): ExportFile {
  const notes = blockComment([
    ...describeLayers(model),
    '',
    'This module runs the stack on a three.js renderer:',
    '',
    "  import { PassEffect } from './pass-effect.three.js';",
    '',
    '  const effect = new PassEffect(renderer);',
    '  effect.render({ input: texture, time: clock.getElapsedTime() });',
    '',
    'A stack that reads a depth map also takes { depth: texture }.',
    '',
    'PASS works on colour as a screen shows it. Give it textures whose',
    'colorSpace is NoColorSpace, or pass { linearInput: true } when the input',
    'is a scene drawn into a render target.',
    '',
    'Controls, set with effect.set(key, value):',
    ...describeControls(model, (uniform) => uniform.key),
    '',
    'Also: effect.progress (0 to 1) for transitions, effect.mouse (a Vector2,',
    '0 to 1, origin bottom left) and effect.setSize(width, height).',
    ...describeAudio(model, 'effect.setAudio(source)'),
    ...describeTimeline(model, 'effect'),
    ...(model.timeline
      ? [
          'Give it the shots first, a texture for each, in order:',
          '  effect.setShots([textureA, textureB, textureC]);',
          'They then take the place of input and inputB in effect.render().',
        ]
      : []),
  ]);
  // three.js has its own fit shader in the template, which can also convert
  // linear colour, so PASS's is left out.
  const { vertex, point, blend } = model.shaders;
  const script = fillTemplate(threeTemplate, {
    STACK: { literal: { ...model, shaders: { vertex, point, blend } } },
    AUDIO: { code: audioSource },
    // The timeline's code goes in only for a stack that has one.
    TIMELINE: { code: model.timeline ? timelineSource : '' },
  });
  return { name: 'pass-effect.three.js', type: 'text/javascript', text: `${notes}\n${script}` };
}

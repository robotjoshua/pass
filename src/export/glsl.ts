import { parseUniforms } from '../controls/uniform-parser';
import { resolveBindings } from '../controls/uniform-values';
import type { Quality } from '../renderer/prelude';
import { assembleSource } from '../renderer/prelude';
import { iterateLevel, readShaderTraits } from '../renderer/shader-traits';
import { parseShaderHeader } from '../shaders/shader-header';
import type { Layer } from '../stack/layer';
import type { ExportFile } from './export-text';
import { printValue } from './export-text';

/**
 * Export one layer's shader as GLSL: the text PASS sends to the GPU, prelude
 * and includes in place, so it compiles as it is. A short note is added under
 * the `#version` line, which has to stay first, saying how to draw it and
 * what each control was set to.
 */
export function exportGlsl(layer: Layer, quality: Quality): ExportFile {
  const { text, particleCount } = assembleSource(layer.source, quality);
  const { iterations } = readShaderTraits(layer.source, particleCount !== null);
  const { name } = parseShaderHeader(layer.source);
  const values = resolveBindings(parseUniforms(layer.source), layer.values);

  const howToDraw =
    particleCount === null
      ? [
          'This is a whole fragment shader, as PASS sends it to the GPU. Draw it',
          'over the full frame with a vertex shader that passes `vUv`, running 0-1',
          'across the frame from the bottom left, and set the uniforms below.',
          ...(iterations > 0
            ? [
                '',
                `It is an iterate effect. Set \`uIterations\` to ${iterations} and draw it that many`,
                `times into two RGBA16F targets ${iterateLevel(quality) === 0 ? 'the size of the frame' : "half the frame's size each way"} in turn, with`,
                '`uIteration` counting from 0, `uIterated` reading the target the draw',
                'before wrote (the Image input for the first draw) and `uResolution`',
                'the size of the targets. Then draw it once more, into your output, with',
                '`uIteration` set to the same number, reading the last target.',
              ]
            : []),
        ]
      : [
          'This is a whole vertex shader, as PASS sends it to the GPU. Draw',
          `${particleCount} points with it, with additive blending, and a fragment`,
          'shader that reads `vColor`. Set `uParticleCount` to the same number.',
        ];
  const note = [
    `Exported from PASS: ${name}.`,
    '',
    ...howToDraw,
    ...(values.length > 0 ? ['', 'Control values when exported:'] : []),
    ...values.map((binding) => `  ${binding.name} = ${printValue(binding.value)}`),
  ].map((line) => (line === '' ? '//' : `// ${line}`));

  const [version = '', ...rest] = text.split('\n');
  const file = name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'shader';
  return {
    name: `${file}.${particleCount === null ? 'frag' : 'vert'}`,
    type: 'text/plain',
    text: [version, ...note, ...rest].join('\n'),
  };
}

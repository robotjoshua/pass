import type { ExportModel, ExportUniform } from './export-model';
import type { ExportFile } from './export-text';
import {
  blockComment,
  describeAudio,
  describeControls,
  describeLayers,
  describeTimeline,
  fillTemplate,
  printHexColor,
  printValue,
} from './export-text';
import audioSource from './runtime-audio.js?raw';
import componentTemplate from './runtime-component.js?raw';
import playerSource from './runtime-player.js?raw';
import timelineSource from './runtime-timeline.js?raw';
import type { ExportMedia } from './web-page';

/** Attribute names the element or HTML itself already gives a meaning. */
const RESERVED = [
  'src',
  'src-b',
  'src-depth',
  'progress',
  'id',
  'class',
  'style',
  'title',
  'hidden',
  'slot',
];

/**
 * The attribute a control is set by: its key without the leading `u`, in
 * kebab case, so `uGrainAmount` becomes `grain-amount`.
 */
function attributeFor(key: string, taken: ReadonlySet<string>): string {
  const bare = /^u[A-Z]/.test(key) ? key.slice(1) : key;
  let name = bare
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase();
  if (RESERVED.includes(name)) {
    name = `effect-${name}`;
  }
  while (taken.has(name)) {
    name += '-';
  }
  return name;
}

/**
 * Export a stack as a script that defines the `<pass-effect>` element. The
 * script has no dependencies and carries its own pictures, so the element
 * shows the stack as soon as it is on a page; attributes then change it.
 */
export function exportWebComponent(model: ExportModel, media: ExportMedia): ExportFile {
  const attributes = new Map<ExportUniform, string>();
  const taken = new Set<string>();
  for (const uniform of model.layers.flatMap((layer) => layer.uniforms)) {
    const attribute = attributeFor(uniform.key, taken);
    taken.add(attribute);
    attributes.set(uniform, attribute);
  }
  const controls: Record<string, unknown> = {};
  for (const [uniform, attribute] of attributes) {
    controls[attribute] = { key: uniform.key, type: uniform.type, value: uniform.value };
  }

  const notes = blockComment([
    ...describeLayers(model),
    '',
    'This script defines the <pass-effect> element. It uses plain WebGL2 and',
    'no libraries. Load it with a script tag and put the element on the page:',
    '',
    '  <script src="pass-effect.js"></script>',
    '  <pass-effect src="photo.jpg" progress="0.5"></pass-effect>',
    '',
    'The element is a block 16:9 in shape until you size it with CSS.',
    '',
    'Attributes:',
    '  src       the picture for input A (an image URL)',
    '  src-b     the picture for input B',
    '  src-depth the depth map, for a stack that reads one',
    '  progress  transition progress, 0 to 1',
    ...describeControls(
      model,
      (uniform) => attributes.get(uniform) ?? '',
      (uniform) =>
        uniform.type === 'vec3' && typeof uniform.value === 'object'
          ? printHexColor(uniform.value)
          : printValue(uniform.value).replace(/[[\] ]/g, ''),
    ),
    '',
    'From script: element.set(key, value) changes a control by its key, the',
    'attribute in camel case after a u, so grain-amount is uGrainAmount, and',
    "element.setInput('a', 'b' or 'depth', element) takes an <img> or <video>.",
    ...describeAudio(model, 'element.setAudio(source)'),
    ...describeTimeline(model, 'element'),
  ]);
  const script = fillTemplate(componentTemplate, {
    STACK: { literal: model },
    MEDIA: { literal: { a: media.a, b: media.b, depth: media.depth } },
    SHOTS: { literal: media.shots },
    CONTROLS: { literal: controls },
    AUDIO: { code: audioSource },
    // The timeline's code goes in only for a stack that has one.
    TIMELINE: { code: model.timeline ? timelineSource : '' },
    PLAYER: { code: playerSource },
  });
  return { name: 'pass-effect.js', type: 'text/javascript', text: `${notes}\n${script}` };
}

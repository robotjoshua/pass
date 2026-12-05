import type { ExportModel, ExportUniform } from './export-model';

/**
 * Attribute names an element already gives a meaning: the pictures and the
 * progress of `<pass-effect>` and `<pass-player>`, and those HTML gives every
 * element.
 */
const RESERVED = [
  'src',
  'src-b',
  'src-depth',
  'input-a',
  'input-b',
  'input-depth',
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

/** The attribute each of a stack's controls is set by on an element, each one different. */
export function controlAttributes(model: ExportModel): Map<ExportUniform, string> {
  const attributes = new Map<ExportUniform, string>();
  const taken = new Set<string>();
  for (const uniform of model.layers.flatMap((layer) => layer.uniforms)) {
    const attribute = attributeFor(uniform.key, taken);
    taken.add(attribute);
    attributes.set(uniform, attribute);
  }
  return attributes;
}

/** Each control by its attribute, with what an element needs to read it: its key, type and first value. */
export function controlTable(
  attributes: ReadonlyMap<ExportUniform, string>,
): Record<string, Pick<ExportUniform, 'key' | 'type' | 'value'>> {
  const table: Record<string, Pick<ExportUniform, 'key' | 'type' | 'value'>> = {};
  for (const [uniform, attribute] of attributes) {
    table[attribute] = { key: uniform.key, type: uniform.type, value: uniform.value };
  }
  return table;
}

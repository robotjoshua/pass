/**
 * Read a control's value from attribute text, or return null if it is not
 * one. `type` is the control's GLSL type: a colour may be written `#rrggbb`,
 * a pair or a colour as numbers with commas between them.
 */
function parseValue(type, text) {
  if (type === 'bool') {
    // A bare attribute means on; only the word "false" means off.
    return text !== 'false';
  }
  const hex = /^#([0-9a-f]{6})$/i.exec(text.trim())?.[1];
  if (type === 'vec3' && hex) {
    return [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
  }
  const numbers = text.split(',').map(Number);
  const expected = { float: 1, int: 1, vec2: 2, vec3: 3 }[type];
  if (numbers.length !== expected || numbers.some(Number.isNaN)) {
    return null;
  }
  return expected === 1 ? numbers[0] : numbers;
}

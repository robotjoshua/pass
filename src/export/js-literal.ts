import { isRecord } from '../presets/json-values';

/** A property name that needs no quotes. */
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

const INDENT = '  ';

function printString(text: string): string {
  const escaped = text.replace(/\\/g, '\\\\');
  if (text.includes('\n')) {
    // Text of several lines, such as a shader, is written between backticks
    // so it reads in the exported file as it does in the editor. A backslash,
    // a backtick and `${` are the only things with a meaning there.
    return '`' + escaped.replace(/`/g, '\\`').replace(/\$\{/g, '\\${') + '`';
  }
  return `'${escaped.replace(/'/g, "\\'")}'`;
}

/**
 * Write plain data as JavaScript source, laid out the way a person would:
 * short lists of numbers on one line, everything else one entry per line.
 * The data may hold text, numbers, booleans, null, lists and records.
 */
export function printLiteral(value: unknown, indent = ''): string {
  if (typeof value === 'string') {
    return printString(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
    return String(value);
  }
  const inner = indent + INDENT;
  if (Array.isArray(value)) {
    const items: readonly unknown[] = value;
    const parts = items.map((item) => printLiteral(item, inner));
    const long =
      items.some((item) => typeof item === 'object') || parts.some((part) => part.includes('\n'));
    return long
      ? `[\n${parts.map((part) => `${inner}${part},\n`).join('')}${indent}]`
      : `[${parts.join(', ')}]`;
  }
  if (isRecord(value)) {
    const entries = Object.entries(value).map(([key, entry]) => {
      const name = IDENTIFIER.test(key) ? key : printString(key);
      return `${inner}${name}: ${printLiteral(entry, inner)},\n`;
    });
    return `{\n${entries.join('')}${indent}}`;
  }
  throw new Error(`A ${typeof value} cannot be written into exported code.`);
}

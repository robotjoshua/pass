/** One problem reported by the shader compiler. */
export interface ShaderError {
  /** Line in the author's source, counted from 1, or null if the log gives none. */
  readonly line: number | null;
  readonly message: string;
}

/**
 * Turn the driver's compile log into a list of errors with line numbers.
 *
 * WebGL reports each problem as `ERROR: 0:12: message`, where 0 is the source
 * string index and 12 is the line. Because the prelude ends with `#line 1`,
 * that line number already refers to the author's own source.
 */
export function parseShaderErrors(log: string): ShaderError[] {
  const errors: ShaderError[] = [];

  for (const rawLine of log.split('\n')) {
    // Drivers pad the log with null characters and blank lines.
    const text = rawLine.replaceAll('\0', '').trim();
    if (text === '') {
      continue;
    }
    const located = /^ERROR:\s*\d+:(\d+):\s*(.*)$/.exec(text);
    if (located) {
      errors.push({ line: Number(located[1]), message: located[2] ?? '' });
    } else {
      // Link errors and driver notes carry no position.
      errors.push({ line: null, message: text.replace(/^ERROR:\s*/, '') });
    }
  }
  return errors;
}

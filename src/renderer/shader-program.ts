export type ShaderCompileResult =
  | { readonly ok: true; readonly shader: WebGLShader }
  | { readonly ok: false; readonly log: string };

export type ProgramLinkResult =
  | { readonly ok: true; readonly program: WebGLProgram }
  | { readonly ok: false; readonly log: string };

/**
 * Compile one shader stage. On failure the shader is deleted and the driver's
 * error log is returned, so the caller can show it and keep what it had.
 */
export function compileShader(
  gl: WebGL2RenderingContext,
  type: GLenum,
  source: string,
): ShaderCompileResult {
  const shader = gl.createShader(type);
  if (!shader) {
    return { ok: false, log: 'The WebGL context is lost.' };
  }

  gl.shaderSource(shader, source);
  gl.compileShader(shader);

  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS) !== true) {
    const log = gl.getShaderInfoLog(shader) ?? 'Unknown compile error.';
    gl.deleteShader(shader);
    return { ok: false, log };
  }
  return { ok: true, shader };
}

/**
 * What a program that keeps state in a buffer needs settled before it is
 * linked: the vertex input that reads the state, at attribute 0, and the
 * output transform feedback writes the next state from.
 */
export interface StateLink {
  readonly input: string;
  readonly output: string;
}

/**
 * Compile one shader stage from source and link it with an already compiled
 * partner for the other stage. A program needs a vertex and a fragment
 * shader, but an effect only ever writes one of them: ordinary effects share
 * PASS's full-screen vertex shader, and particle effects share PASS's point
 * fragment shader. So only the effect's own stage is compiled when it changes.
 * A particle effect that simulates its points passes `state`, which has to be
 * fixed before linking, because WebGL cannot change it afterwards.
 */
export function linkProgram(
  gl: WebGL2RenderingContext,
  type: GLenum,
  source: string,
  partner: WebGLShader,
  state: StateLink | null = null,
): ProgramLinkResult {
  const compiled = compileShader(gl, type, source);
  if (!compiled.ok) {
    return compiled;
  }

  const program = gl.createProgram();
  gl.attachShader(program, compiled.shader);
  gl.attachShader(program, partner);
  if (state) {
    gl.bindAttribLocation(program, 0, state.input);
    gl.transformFeedbackVaryings(program, [state.output], gl.SEPARATE_ATTRIBS);
  }
  gl.linkProgram(program);

  // Once linked, the program keeps its own copy of the compiled code, so the
  // shader object that was just compiled can be released straight away.
  gl.detachShader(program, compiled.shader);
  gl.deleteShader(compiled.shader);

  if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true) {
    const log = gl.getProgramInfoLog(program) ?? 'Unknown link error.';
    gl.deleteProgram(program);
    return { ok: false, log };
  }
  return { ok: true, program };
}

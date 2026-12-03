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
 * Compile a fragment shader and link it with an already compiled vertex
 * shader. Every pass shares the same vertex shader, so only the fragment
 * stage is compiled each time an effect changes.
 */
export function linkProgram(
  gl: WebGL2RenderingContext,
  vertexShader: WebGLShader,
  fragmentSource: string,
): ProgramLinkResult {
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  if (!fragment.ok) {
    return fragment;
  }

  const program = gl.createProgram();
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragment.shader);
  gl.linkProgram(program);

  // Once linked, the program keeps its own copy of the compiled code, so the
  // fragment shader object can be released straight away.
  gl.detachShader(program, fragment.shader);
  gl.deleteShader(fragment.shader);

  if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true) {
    const log = gl.getProgramInfoLog(program) ?? 'Unknown link error.';
    gl.deleteProgram(program);
    return { ok: false, log };
  }
  return { ok: true, program };
}

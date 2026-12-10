/**
 * Plays a PASS stack on a canvas with plain WebGL2 and nothing else.
 *
 * `stack` holds every shader as text and a list of steps worked out in
 * advance. A frame has three parts. First each media input is cropped to the
 * frame. Then each step draws one layer into a texture, reading the pictures
 * earlier steps made. Last, the finished picture is copied to the canvas.
 *
 * Pictures are numbered: 0 is black, 1 and 2 are media A and B, 3 is the
 * depth map, and 4 onward are the results of the steps, in the order they run.
 *
 * A stack with a timeline plays its shots through media A and B, and gives
 * each transition layer its progress in turn (see runtime-timeline.js).
 */
function createPassPlayer(canvas, stack) {
  const gl = canvas.getContext('webgl2', {
    // Every draw covers the whole frame, so there are no edges to smooth and
    // no depth to test.
    antialias: false,
    depth: false,
    stencil: false,
    alpha: false,
  });
  if (!gl) {
    throw new Error('PASS needs WebGL2, which this browser does not provide.');
  }

  const BLACK = 0;
  const MEDIA_A = 1;
  const MEDIA_B = 2;
  const MEDIA_DEPTH = 3;
  const FIRST_STEP = 4;

  /** The current value of every control, by its key. */
  const values = new Map();
  for (const layer of stack.layers) {
    for (const uniform of layer.uniforms) {
      values.set(uniform.key, uniform.value);
    }
  }

  /** The sound the driven controls follow, measured once a frame. */
  const audio = createPassAudio(stack.audio);
  /** How each driven control follows the sound, by the control's key. */
  const drives = new Map(stack.drives.map((drive) => [drive.key, drive]));

  /** The image or video element each media input reads from. */
  const media = { a: null, b: null, depth: null };
  /** The frames each video has shown, by its element, while the player runs. */
  const videoFrames = new Map();
  let progress = stack.progress;
  /** Plays the shots and the transitions between them, or null for a stack without. */
  const timeline = stack.timeline ? createPassTimeline(stack.timeline) : null;
  /** Each shot's image or video element, in the timeline's order. */
  const shots = [];
  let mouseX = 0.5;
  let mouseY = 0.5;
  /** The time of the frame drawn last, or null before the first. */
  let shownSeconds = null;
  /**
   * Simulations advance in fixed ticks of a sixtieth of a second, as many as
   * the time that passed holds and at most four a frame, whatever the
   * display's frame rate, exactly as in PASS. This is the time left over
   * that did not make a whole tick, and `serial` counts frames, so a layer
   * drawn for two outputs steps once.
   */
  const TICK = 1 / 60;
  let carried = 0;
  let serial = 0;
  /** Everything that lives on the GPU, or null while the context is lost. */
  let gpu = build();

  const listeners = new AbortController();
  canvas.addEventListener(
    'pointermove',
    (event) => {
      const bounds = canvas.getBoundingClientRect();
      mouseX = Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width));
      // The page measures y downward from the top; shaders measure it upward.
      mouseY = Math.min(1, Math.max(0, 1 - (event.clientY - bounds.top) / bounds.height));
    },
    { signal: listeners.signal },
  );
  canvas.addEventListener(
    'webglcontextlost',
    (event) => {
      // Cancelling the event tells the browser the page will rebuild itself.
      event.preventDefault();
      gpu = null;
    },
    { signal: listeners.signal },
  );
  canvas.addEventListener(
    'webglcontextrestored',
    () => {
      gpu = build();
    },
    { signal: listeners.signal },
  );

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      throw new Error(`A PASS shader failed to compile: ${gl.getShaderInfoLog(shader)}`);
    }
    return shader;
  }

  function link(vertexShader, fragmentShader, simulates = false) {
    const program = gl.createProgram();
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    if (simulates) {
      // A particle simulation reads each point's state as attribute 0 and
      // writes the next one through transform feedback. Both are fixed
      // before linking.
      gl.bindAttribLocation(program, 0, 'aState');
      gl.transformFeedbackVaryings(program, ['vState'], gl.SEPARATE_ATTRIBS);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(`A PASS program failed to link: ${gl.getProgramInfoLog(program)}`);
    }
    return program;
  }

  /** A texture that is sampled smoothly and does not repeat at its edges. */
  function createTexture() {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  /**
   * A texture that can be drawn into, so a later step can read the result.
   * It holds a 16-bit float a channel when `half` is set, which keeps values
   * below 0 and above 1 and fine steps in the darks, and 8 bits otherwise.
   */
  function createTarget(width, height, half) {
    const target = {
      texture: createTexture(),
      framebuffer: gl.createFramebuffer(),
      width: 0,
      height: 0,
      half,
    };
    sizeTarget(target, width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.texture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return target;
  }

  /** Give a target a new size. Its picture is lost. */
  function sizeTarget(target, width, height) {
    gl.bindTexture(gl.TEXTURE_2D, target.texture);
    if (target.half) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    target.width = width;
    target.height = height;
  }

  /**
   * The size of a pyramid level, or of an iterate effect's textures: the
   * frame halved `level` times, never below one pixel.
   */
  function levelSize(size, level) {
    return Math.max(1, Math.floor(size / 2 ** level));
  }

  /**
   * The textures a pyramid effect draws through. `down[0]` is half the
   * frame's size and each one after it is half the one before. `up` is the
   * way back and has one fewer, because the smallest level is where it starts.
   */
  function createPyramid(levels, width, height, half) {
    const level = (_, index) =>
      createTarget(levelSize(width, index + 1), levelSize(height, index + 1), half);
    return {
      down: Array.from({ length: levels }, level),
      up: Array.from({ length: levels - 1 }, level),
    };
  }

  /** A frame size scaled by a share, rounded, never below one pixel. */
  function shareSize(size, share) {
    return Math.max(1, Math.round(size * share));
  }

  /**
   * One copy of a simulation's state: `count` textures drawn together, each
   * a colour attachment of one framebuffer.
   */
  function createStateCopy(width, height, half, count) {
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    const buffers = Array.from({ length: count }, (_, index) => gl.COLOR_ATTACHMENT0 + index);
    const textures = buffers.map((attachment) => {
      const texture = createTexture();
      if (half) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
      } else {
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA8,
          width,
          height,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          null,
        );
      }
      gl.framebufferTexture2D(gl.FRAMEBUFFER, attachment, gl.TEXTURE_2D, texture, 0);
      return texture;
    });
    gl.drawBuffers(buffers);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { framebuffer, textures };
  }

  /**
   * The state a simulation keeps from step to step, in two copies: each step
   * reads one and draws the other, and then they swap.
   */
  function createState(layer, width, height, half) {
    const stateWidth = shareSize(width, layer.stateShare);
    const stateHeight = shareSize(height, layer.stateShare);
    return {
      read: createStateCopy(stateWidth, stateHeight, half, layer.states),
      write: createStateCopy(stateWidth, stateHeight, half, layer.states),
      width: stateWidth,
      height: stateHeight,
      count: layer.states,
      half,
      steps: 0,
    };
  }

  /** Resize a simulation's state, stretching what it holds into the new size. */
  function sizeState(state, share, width, height) {
    const stateWidth = shareSize(width, share);
    const stateHeight = shareSize(height, share);
    if (stateWidth === state.width && stateHeight === state.height) {
      return;
    }
    const resized = createStateCopy(stateWidth, stateHeight, state.half, state.count);
    const buffers = Array.from({ length: state.count }, (_, index) => gl.COLOR_ATTACHMENT0 + index);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, state.read.framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, resized.framebuffer);
    buffers.forEach((attachment, index) => {
      gl.readBuffer(attachment);
      gl.drawBuffers(buffers.map((other, at) => (at === index ? other : gl.NONE)));
      gl.blitFramebuffer(
        0,
        0,
        state.width,
        state.height,
        0,
        0,
        stateWidth,
        stateHeight,
        gl.COLOR_BUFFER_BIT,
        gl.LINEAR,
      );
    });
    gl.drawBuffers(buffers);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    for (const copy of [state.read, state.write]) {
      gl.deleteFramebuffer(copy.framebuffer);
      copy.textures.forEach((texture) => gl.deleteTexture(texture));
    }
    state.read = resized;
    state.write = createStateCopy(stateWidth, stateHeight, state.half, state.count);
    state.width = stateWidth;
    state.height = stateHeight;
  }

  /**
   * The state of a particle simulation's points: a vec4 each, in two
   * buffers, with a vertex array to read each as attribute 0. A step reads
   * one and transform feedback writes the other.
   */
  function createPoints(count) {
    const copies = [0, 1].map(() => {
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, count * 16, gl.DYNAMIC_COPY);
      const array = gl.createVertexArray();
      gl.bindVertexArray(array);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      return { buffer, array };
    });
    return { copies, latest: 0, feedback: gl.createTransformFeedback(), steps: 0 };
  }

  /**
   * The last frames of a layer's Image input, kept small in a texture array
   * used as a ring: each frame overwrites the oldest layer.
   */
  function createHistory(layer, width, height) {
    const history = {
      texture: gl.createTexture(),
      source: gl.createFramebuffer(),
      layer: gl.createFramebuffer(),
      length: layer.history,
      share: layer.historyShare,
      width: 0,
      height: 0,
      head: 0,
      frames: 0,
    };
    sizeHistory(history, width, height);
    return history;
  }

  /** Reallocate a history at a new frame size. The kept frames are forgotten. */
  function sizeHistory(history, width, height) {
    history.width = shareSize(width, history.share);
    history.height = shareSize(height, history.share);
    history.frames = 0;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, history.texture);
    gl.texImage3D(
      gl.TEXTURE_2D_ARRAY,
      0,
      gl.RGBA8,
      history.width,
      history.height,
      history.length,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
  }

  /** Copy a frame into the oldest layer of a history, shrinking it on the way. */
  function record(history, picture) {
    history.head = (history.head + 1) % history.length;
    history.frames = Math.min(history.length, history.frames + 1);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, history.source);
    gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, picture, 0);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, history.layer);
    gl.framebufferTextureLayer(
      gl.DRAW_FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      history.texture,
      0,
      history.head,
    );
    gl.blitFramebuffer(
      0,
      0,
      canvas.width,
      canvas.height,
      0,
      0,
      history.width,
      history.height,
      gl.COLOR_BUFFER_BIT,
      gl.LINEAR,
    );
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  }

  /** GPU state for one media input. */
  function createSlot(width, height) {
    return {
      // The media at its own pixel size.
      texture: createTexture(),
      // The media cropped to the frame, which is what the layers read. Media
      // arrives in 8 bits, so it is kept in 8 bits.
      fitted: createTarget(width, height, false),
      uploaded: false,
      // The size the texture was allocated at, so a picture of that size
      // can be written into it without allocating again.
      width: 0,
      height: 0,
      // How many frames the video had shown when it was last uploaded.
      frames: 0,
      stale: true,
    };
  }

  /** Create everything on the GPU. Runs at the start and after a lost context. */
  function build() {
    const { width, height } = canvas;
    const vertex = compile(gl.VERTEX_SHADER, stack.shaders.vertex);
    const point = compile(gl.FRAGMENT_SHADER, stack.shaders.point);
    const fit = link(vertex, compile(gl.FRAGMENT_SHADER, stack.shaders.fit));
    const blend = link(vertex, compile(gl.FRAGMENT_SHADER, stack.shaders.blend));
    // The pictures passed between steps, and the textures an effect keeps of
    // its own, are half floats where the browser can draw into them. That
    // needs one of these two extensions, which nearly every browser has.
    // Without them they are 8 bits, as in PASS's preview on the same machine.
    const half =
      gl.getExtension('EXT_color_buffer_float') !== null ||
      gl.getExtension('EXT_color_buffer_half_float') !== null;

    const black = createTexture();
    const pixel = new Uint8Array([0, 0, 0, 255]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixel);

    return {
      // The full-screen triangle's corners come from the vertex number, so
      // this vertex array has no buffers. WebGL2 still needs one bound to draw.
      triangle: gl.createVertexArray(),
      black,
      fit: {
        program: fit,
        uMedia: gl.getUniformLocation(fit, 'uMedia'),
        uScale: gl.getUniformLocation(fit, 'uScale'),
        uInvert: gl.getUniformLocation(fit, 'uInvert'),
      },
      blend: {
        program: blend,
        uBase: gl.getUniformLocation(blend, 'uBase'),
        uLayer: gl.getUniformLocation(blend, 'uLayer'),
        uOpacity: gl.getUniformLocation(blend, 'uOpacity'),
        uMode: gl.getUniformLocation(blend, 'uMode'),
        uMask: gl.getUniformLocation(blend, 'uMask'),
        uMaskRead: gl.getUniformLocation(blend, 'uMaskRead'),
        uMaskInvert: gl.getUniformLocation(blend, 'uMaskInvert'),
        uMaskLevels: gl.getUniformLocation(blend, 'uMaskLevels'),
      },
      layers: stack.layers.map((layer) => {
        // An ordinary effect is a fragment shader on the full-screen triangle.
        // A particle effect is a vertex shader feeding the soft-dot shader.
        const program =
          layer.particles > 0
            ? link(compile(gl.VERTEX_SHADER, layer.shader), point, layer.simulate > 0)
            : link(vertex, compile(gl.FRAGMENT_SHADER, layer.shader));
        // Locations are looked up once here, never while drawing a frame.
        const locate = (name) => gl.getUniformLocation(program, name);
        return {
          program,
          particles: layer.particles,
          inputs: layer.inputs.map(locate),
          // Where the Image input is among them, which is where a pyramid starts.
          mainInput: layer.inputs.indexOf('uInput'),
          uniforms: layer.uniforms.map((uniform) => ({
            key: uniform.key,
            type: uniform.type,
            location: locate(uniform.name),
            drive: drives.get(uniform.key) ?? null,
          })),
          uFeedback: locate('uFeedback'),
          uPyramid: locate('uPyramid'),
          uPyramidDown: locate('uPyramidDown'),
          uStage: locate('uStage'),
          uLevel: locate('uLevel'),
          uResolution: locate('uResolution'),
          uTime: locate('uTime'),
          uDelta: locate('uDelta'),
          uMouse: locate('uMouse'),
          uProgress: locate('uProgress'),
          uSound: locate('uSound'),
          uOutput: locate('uOutput'),
          uParticleCount: locate('uParticleCount'),
          uState: locate('uState'),
          uState2: locate('uState2'),
          uStep: locate('uStep'),
          uHistory: locate('uHistory'),
          uHistoryHead: locate('uHistoryHead'),
          uHistoryFrames: locate('uHistoryFrames'),
          // A simulation keeps its state from step to step: textures for one
          // of pixels, buffers of points for one of particles.
          simulate: layer.simulate,
          stateShare: layer.stateShare,
          state:
            layer.simulate > 0 && layer.particles === 0
              ? createState(layer, width, height, half)
              : null,
          points: layer.simulate > 0 && layer.particles > 0 ? createPoints(layer.particles) : null,
          // A history layer keeps the last frames of its Image input.
          history: layer.history > 0 ? createHistory(layer, width, height) : null,
          // The last frame the layer stepped in, and kept a frame in.
          stepped: -1,
          recorded: -1,
          // A feedback effect reads its own last frame. A pass cannot read
          // the texture it is drawing into, so it has two and swaps them.
          feedback: layer.feedback
            ? {
                previous: createTarget(width, height, half),
                next: createTarget(width, height, half),
              }
            : null,
          pyramid: layer.pyramid > 0 ? createPyramid(layer.pyramid, width, height, half) : null,
          uIterated: locate('uIterated'),
          uIteration: locate('uIteration'),
          uIterations: locate('uIterations'),
          // An iterate effect draws into these two in turn before its
          // result. They are the frame's size, or half of it each way when
          // the stack was exported at low quality.
          iterate:
            layer.iterate > 0
              ? {
                  count: layer.iterate,
                  level: layer.iterateLevel,
                  first: createTarget(
                    levelSize(width, layer.iterateLevel),
                    levelSize(height, layer.iterateLevel),
                    half,
                  ),
                  second: createTarget(
                    levelSize(width, layer.iterateLevel),
                    levelSize(height, layer.iterateLevel),
                    half,
                  ),
                }
              : null,
        };
      }),
      slots: {
        a: createSlot(width, height),
        b: createSlot(width, height),
        depth: createSlot(width, height),
      },
      // The textures steps draw into. Each step was given one that nothing
      // still needs, so a straight chain of any length uses only two.
      pool: Array.from({ length: stack.targets }, () => createTarget(width, height, half)),
      // Holds a layer's raw output while the blend pass mixes it over its input.
      scratch: createTarget(width, height, half),
      // Every picture of the frame being drawn, by number.
      pictures: [],
    };
  }

  /** Bring a media input up to date and return it cropped to the frame, or null. */
  function prepare(name) {
    const element = media[name];
    const slot = gpu.slots[name];
    if (!element) {
      return null;
    }
    const isVideo = element instanceof HTMLVideoElement;
    const ready = isVideo ? element.readyState >= 2 : element.complete && element.naturalWidth > 0;
    const mediaWidth = isVideo ? element.videoWidth : element.naturalWidth;
    const mediaHeight = isVideo ? element.videoHeight : element.naturalHeight;

    // A still is uploaded once; a video each time it shows a new frame, not
    // each time the player draws.
    const frames = isVideo ? framesShown(element) : 0;
    if (ready && (!slot.uploaded || frames === null || frames !== slot.frames)) {
      gl.bindTexture(gl.TEXTURE_2D, slot.texture);
      // Browsers store pictures top row first and WebGL expects the bottom
      // row first. Flipping on upload keeps (0, 0) at the bottom left.
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      if (slot.uploaded && mediaWidth === slot.width && mediaHeight === slot.height) {
        // Same size as before: write into the texture rather than allocate again.
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, element);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, element);
      }
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      if (isVideo) {
        // Video changes many times a second, so smaller copies are not worth building.
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      } else {
        // Smaller copies of a still stop it shimmering when drawn small.
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      }
      slot.uploaded = true;
      slot.width = mediaWidth;
      slot.height = mediaHeight;
      slot.frames = frames;
      slot.stale = true;
    }
    if (!slot.uploaded) {
      return null;
    }

    if (slot.stale) {
      const frameAspect = slot.fitted.width / slot.fitted.height;
      const mediaAspect = mediaWidth / mediaHeight;

      gl.bindFramebuffer(gl.FRAMEBUFFER, slot.fitted.framebuffer);
      gl.viewport(0, 0, slot.fitted.width, slot.fitted.height);
      gl.useProgram(gpu.fit.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, slot.texture);
      gl.uniform1i(gpu.fit.uMedia, 0);
      // The layers read depth as distance, 0 nearest and 1 farthest, so a
      // depth map that draws near things white is turned into its negative.
      gl.uniform1i(gpu.fit.uInvert, name === 'depth' && stack.depthWhite === 'near' ? 1 : 0);
      // 'fill' shows the full picture along the axis that fits and crops the
      // other, like CSS `object-fit: cover`. 'whole' does the reverse: the
      // other axis reads past the picture's edge, where the fit shader gives
      // black, so all of the picture shows, like `object-fit: contain`.
      const limit = stack.fit[name] === 'whole' ? Math.max : Math.min;
      gl.uniform2f(
        gpu.fit.uScale,
        limit(1, frameAspect / mediaAspect),
        limit(1, mediaAspect / frameAspect),
      );
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      slot.stale = false;
    }
    return slot.fitted.texture;
  }

  /**
   * A driven control's value for this frame: the value it was set to, moved
   * by the band's loudness times the drive's share of the control's range,
   * and held inside that range.
   */
  function follow(value, drive) {
    const moved = value + drive.amount * audio.values[drive.band] * (drive.max - drive.min);
    return Math.min(drive.max, Math.max(drive.min, moved));
  }

  /** Send one control's value to the program in use. */
  function applyUniform(uniform) {
    const value = values.get(uniform.key);
    switch (uniform.type) {
      case 'float':
        gl.uniform1f(uniform.location, uniform.drive ? follow(value, uniform.drive) : value);
        break;
      case 'int':
        gl.uniform1i(uniform.location, value);
        break;
      case 'bool':
        gl.uniform1i(uniform.location, value ? 1 : 0);
        break;
      case 'vec2':
        gl.uniform2f(uniform.location, value[0], value[1]);
        break;
      case 'vec3':
        gl.uniform3f(uniform.location, value[0], value[1], value[2]);
        break;
    }
  }

  /**
   * Draw one level of a pyramid with the layer's program already in use.
   * `previous` is the picture from the draw before, and `held` is what this
   * level drew on the way down, which only the way up has.
   */
  function drawLevel(layer, target, stage, level, unit, previous, held) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.viewport(0, 0, target.width, target.height);
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, previous);
    gl.activeTexture(gl.TEXTURE0 + unit + 1);
    gl.bindTexture(gl.TEXTURE_2D, held);
    gl.uniform2f(layer.uResolution, target.width, target.height);
    gl.uniform1i(layer.uStage, stage);
    gl.uniform1i(layer.uLevel, level);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /**
   * Run one layer into `shared`, or into its own feedback texture, and return
   * the result. A pyramid effect is first drawn down a chain of half-size
   * textures and back up, and an iterate effect into its own two textures
   * in turn, and the shader is told which draw it is in.
   */
  function drawLayer(step, shared, seconds, clock) {
    const layer = gpu.layers[step.layer];
    const { delta } = clock;
    const target = layer.feedback ? layer.feedback.next : shared;

    gl.useProgram(layer.program);

    // Each picture gets a texture unit of its own, and the sampler uniform is
    // told which unit to read.
    let unit = 0;
    for (const location of layer.inputs) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, gpu.pictures[step.inputs[unit]]);
      gl.uniform1i(location, unit);
      unit += 1;
    }
    if (layer.feedback) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, layer.feedback.previous.texture);
      gl.uniform1i(layer.uFeedback, unit);
      unit += 1;
    }

    gl.uniform2f(layer.uMouse, mouseX, mouseY);
    gl.uniform1f(layer.uProgress, progressOf(step.layer));
    // The sound as every shader hears it: level, bass, mid and treble.
    const sound = audio.values;
    gl.uniform4f(layer.uSound, sound.level, sound.bass, sound.mid, sound.treble);
    gl.uniform1i(layer.uOutput, step.output);
    layer.uniforms.forEach(applyUniform);

    if (layer.history) {
      // The frame is kept once a frame, when time has moved on, and always
      // the first time, so there is something to read.
      const { history } = layer;
      if (layer.recorded !== clock.serial) {
        layer.recorded = clock.serial;
        if (delta > 0 || history.frames === 0) {
          record(history, gpu.pictures[step.inputs[layer.mainInput]]);
        }
      }
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, history.texture);
      gl.uniform1i(layer.uHistory, unit);
      gl.uniform1i(layer.uHistoryHead, history.head);
      gl.uniform1i(layer.uHistoryFrames, history.frames);
      unit += 1;
    }

    if (layer.state) {
      // A simulation takes this frame's steps first, each drawn into its own
      // state at the state's size, reading the state the step before drew.
      // Step 0 draws the starting state, even while time is held.
      const { state } = layer;
      gl.uniform1i(layer.uState, unit);
      gl.uniform1i(layer.uState2, unit + 1);
      if (layer.stepped !== clock.serial) {
        layer.stepped = clock.serial;
        const steps = clock.ticks * layer.simulate || (state.steps === 0 ? 1 : 0);
        gl.uniform2f(layer.uResolution, state.width, state.height);
        gl.uniform1f(layer.uDelta, TICK / layer.simulate);
        for (let index = 0; index < steps; index += 1) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, state.write.framebuffer);
          gl.viewport(0, 0, state.width, state.height);
          state.read.textures.forEach((texture, at) => {
            gl.activeTexture(gl.TEXTURE0 + unit + at);
            gl.bindTexture(gl.TEXTURE_2D, texture);
          });
          gl.uniform1i(layer.uStep, state.steps);
          gl.uniform1f(layer.uTime, (state.steps * TICK) / layer.simulate);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          const drawn = state.write;
          state.write = state.read;
          state.read = drawn;
          state.steps += 1;
        }
      }
      // The picture reads the latest state.
      state.read.textures.forEach((texture, at) => {
        gl.activeTexture(gl.TEXTURE0 + unit + at);
        gl.bindTexture(gl.TEXTURE_2D, texture);
      });
      gl.uniform1i(layer.uStep, -1);
    }

    if (layer.points && layer.stepped !== clock.serial) {
      // A particle simulation's steps capture each point's next state with
      // transform feedback, with the rasteriser off so nothing is drawn.
      const { points } = layer;
      layer.stepped = clock.serial;
      // Nothing is drawn, but the layer's own target is bound all the same:
      // the framebuffer left bound before may hold a picture this shader
      // reads, and WebGL refuses a draw that could write what it reads.
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
      const steps = clock.ticks * layer.simulate || (points.steps === 0 ? 1 : 0);
      gl.uniform2f(layer.uResolution, shared.width, shared.height);
      gl.uniform1f(layer.uDelta, TICK / layer.simulate);
      for (let index = 0; index < steps; index += 1) {
        const next = 1 - points.latest;
        gl.uniform1i(layer.uStep, points.steps);
        gl.uniform1f(layer.uTime, (points.steps * TICK) / layer.simulate);
        gl.bindVertexArray(points.copies[points.latest].array);
        gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, points.feedback);
        gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, points.copies[next].buffer);
        gl.enable(gl.RASTERIZER_DISCARD);
        gl.beginTransformFeedback(gl.POINTS);
        gl.drawArrays(gl.POINTS, 0, layer.particles);
        gl.endTransformFeedback();
        gl.disable(gl.RASTERIZER_DISCARD);
        gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
        gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
        points.latest = next;
        points.steps += 1;
      }
      gl.bindVertexArray(gpu.triangle);
    }

    gl.uniform1f(layer.uTime, seconds);
    gl.uniform1f(layer.uDelta, delta);

    if (layer.pyramid) {
      const { down, up } = layer.pyramid;
      // The two pyramid samplers take the next two texture units.
      gl.uniform1i(layer.uPyramid, unit);
      gl.uniform1i(layer.uPyramidDown, unit + 1);

      // Going down, each level reads the one before it, starting from the
      // Image input.
      let previous = gpu.pictures[step.inputs[layer.mainInput]];
      down.forEach((level, index) => {
        drawLevel(layer, level, 1, index + 1, unit, previous, previous);
        previous = level.texture;
      });
      // Coming back up, each level reads the smaller one beneath it together
      // with what it held on the way down.
      for (let index = up.length - 1; index >= 0; index -= 1) {
        drawLevel(layer, up[index], 2, index + 1, unit, previous, down[index].texture);
        previous = up[index].texture;
      }
      // The full-size draw below reads the last picture of the way up.
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, previous);
      gl.activeTexture(gl.TEXTURE0 + unit + 1);
      gl.bindTexture(gl.TEXTURE_2D, previous);
    }

    if (layer.iterate) {
      const { count, first, second } = layer.iterate;
      // `uIterated` takes the next texture unit.
      gl.uniform1i(layer.uIterated, unit);
      gl.uniform1i(layer.uIterations, count);
      gl.activeTexture(gl.TEXTURE0 + unit);
      // The first draw reads the Image input, and each one after it the
      // texture the draw before it wrote, while it writes the other one.
      let previous = gpu.pictures[step.inputs[layer.mainInput]];
      for (let index = 0; index < count; index += 1) {
        const into = index % 2 === 0 ? first : second;
        gl.bindFramebuffer(gl.FRAMEBUFFER, into.framebuffer);
        gl.viewport(0, 0, into.width, into.height);
        gl.bindTexture(gl.TEXTURE_2D, previous);
        gl.uniform2f(layer.uResolution, into.width, into.height);
        gl.uniform1i(layer.uIteration, index);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        previous = into.texture;
      }
      // The result draw below reads the last of them, and is told it is the
      // result by uIteration equal to uIterations.
      gl.bindTexture(gl.TEXTURE_2D, previous);
      gl.uniform1i(layer.uIteration, count);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.viewport(0, 0, target.width, target.height);
    gl.uniform2f(layer.uResolution, target.width, target.height);
    gl.uniform1i(layer.uStage, 0);
    gl.uniform1i(layer.uLevel, 0);

    if (layer.particles === 0) {
      // One triangle that covers the frame, so the shader runs for every pixel.
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else {
      // Particles start from black and add their light to it, so they get
      // brighter where they overlap.
      gl.uniform1i(layer.uParticleCount, layer.particles);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      if (layer.points) {
        // The points are drawn from their latest state.
        gl.uniform1i(layer.uStep, -1);
        gl.bindVertexArray(layer.points.copies[layer.points.latest].array);
      }
      gl.drawArrays(gl.POINTS, 0, layer.particles);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(gpu.triangle);
    }

    if (layer.feedback) {
      // What was just drawn is "last frame" for the next one.
      layer.feedback.next = layer.feedback.previous;
      layer.feedback.previous = target;
    }
    return target.texture;
  }

  /**
   * A layer's transition progress. With a timeline, the layer of the running
   * transition has its eased progress and every other layer 0, where a
   * transition shows its main input unchanged.
   */
  function progressOf(layerIndex) {
    if (!timeline) {
      return progress;
    }
    return layerIndex === timeline.moment.layer ? timeline.moment.progress : 0;
  }

  /**
   * How many frames a video has shown, counted with requestVideoFrameCallback
   * from the first time it is asked about, or null in a browser without it,
   * where the video is read again on every frame drawn. A seek counts too,
   * because the timeline holds a paused video on its frame that way.
   */
  function framesShown(video) {
    if (!('requestVideoFrameCallback' in video)) {
      return null;
    }
    let watch = videoFrames.get(video);
    if (!watch) {
      const counter = { count: 0, request: 0 };
      const onFrame = () => {
        counter.count += 1;
        counter.request = video.requestVideoFrameCallback(onFrame);
      };
      counter.request = video.requestVideoFrameCallback(onFrame);
      video.addEventListener(
        'seeked',
        () => {
          counter.count += 1;
        },
        { signal: listeners.signal },
      );
      videoFrames.set(video, counter);
      watch = counter;
    }
    return watch.count;
  }

  /** Point a media input at an element, uploading it afresh if it is a new one. */
  function show(name, element) {
    if (media[name] !== element) {
      media[name] = element;
      if (gpu) {
        gpu.slots[name].uploaded = false;
      }
    }
  }

  /** Lay a layer's output over the picture beneath it through its mask, into `target`. */
  function drawBlend(target, base, layer, mask, blend) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.viewport(0, 0, target.width, target.height);
    gl.useProgram(gpu.blend.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, base);
    gl.uniform1i(gpu.blend.uBase, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, layer);
    gl.uniform1i(gpu.blend.uLayer, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, mask);
    gl.uniform1i(gpu.blend.uMask, 2);
    gl.uniform1f(gpu.blend.uOpacity, blend.opacity);
    gl.uniform1i(gpu.blend.uMode, blend.mode);
    gl.uniform1i(gpu.blend.uMaskRead, blend.maskRead);
    gl.uniform1i(gpu.blend.uMaskInvert, blend.maskInvert ? 1 : 0);
    gl.uniform2f(gpu.blend.uMaskLevels, blend.maskLevels[0], blend.maskLevels[1]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  return {
    /** Draw one frame. `seconds` is the time the effects animate by. */
    render(seconds) {
      if (!gpu) {
        return;
      }
      const { pictures } = gpu;
      gl.bindVertexArray(gpu.triangle);
      // Measure the sound once, so every layer sees the same moment of it.
      audio.update(seconds);
      // How long this frame lasted, which effects read as uDelta: a sixtieth
      // of a second for the first frame, and after that the time since the
      // frame before, held between nothing and a tenth of a second so that a
      // page left in the background does not come back with a jump.
      const delta =
        shownSeconds === null ? 1 / 60 : Math.min(Math.max(seconds - shownSeconds, 0), 0.1);
      shownSeconds = seconds;
      // Whole ticks for the simulations: the time that passed, with what was
      // left over before, held to four a frame so a slow frame does not ask
      // for more work and get slower still.
      const total = carried + delta;
      const whole = Math.floor(total / TICK + 1e-4);
      const ticks = Math.min(4, whole);
      carried = ticks === whole ? Math.max(0, total - whole * TICK) : 0;
      serial += 1;
      const clock = { serial, delta, ticks };
      // A timeline moves its clock, puts the shots on show into A and B,
      // and sets each control it has keys for, which a drive then moves.
      if (timeline) {
        timeline.update(seconds);
        show('a', shots[timeline.moment.a] ?? null);
        show('b', shots[timeline.moment.b] ?? null);
        shots.forEach((element, index) => {
          timeline.followVideo(index, element);
        });
        for (const track of stack.timeline.tracks) {
          values.set(track.key, timeline.valueOf(track));
        }
      }

      // Part 1: the media. With nothing in it, input A is black, input B
      // shows input A, and the depth map is black, which reads as nearest.
      const mediaA = (stack.reads.a || stack.reads.b ? prepare('a') : null) ?? gpu.black;
      pictures[BLACK] = gpu.black;
      pictures[MEDIA_A] = mediaA;
      pictures[MEDIA_B] = (stack.reads.b ? prepare('b') : null) ?? mediaA;
      pictures[MEDIA_DEPTH] = (stack.reads.depth ? prepare('depth') : null) ?? gpu.black;

      // Part 2: the steps.
      stack.steps.forEach((step, index) => {
        const target = gpu.pool[step.target] ?? gpu.scratch;
        // A blended step draws its effect to one side first, so the blend
        // pass can read it together with the picture it goes over.
        const drawn = drawLayer(step, step.blend ? gpu.scratch : target, seconds, clock);
        if (step.blend) {
          drawBlend(
            target,
            pictures[step.blend.base],
            drawn,
            pictures[step.blend.mask],
            step.blend,
          );
          pictures[FIRST_STEP + index] = target.texture;
        } else {
          pictures[FIRST_STEP + index] = drawn;
        }
      });

      // Part 3: copy the finished picture to the canvas. Binding no
      // framebuffer sends the draw there, and the fit program with nothing
      // cropped is a plain copy.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(gpu.fit.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, pictures[stack.output]);
      gl.uniform1i(gpu.fit.uMedia, 0);
      gl.uniform2f(gpu.fit.uScale, 1, 1);
      gl.uniform1i(gpu.fit.uInvert, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },

    /** Set the size of the frame in real pixels. */
    resize(width, height) {
      if (!gpu || (width === canvas.width && height === canvas.height)) {
        return;
      }
      canvas.width = width;
      canvas.height = height;
      for (const slot of Object.values(gpu.slots)) {
        sizeTarget(slot.fitted, width, height);
        slot.stale = true;
      }
      for (const target of [...gpu.pool, gpu.scratch]) {
        sizeTarget(target, width, height);
      }
      for (const layer of gpu.layers) {
        if (layer.feedback) {
          sizeTarget(layer.feedback.previous, width, height);
          sizeTarget(layer.feedback.next, width, height);
        }
        for (const levels of layer.pyramid ? [layer.pyramid.down, layer.pyramid.up] : []) {
          levels.forEach((level, index) => {
            sizeTarget(level, levelSize(width, index + 1), levelSize(height, index + 1));
          });
        }
        if (layer.iterate) {
          const { level, first, second } = layer.iterate;
          sizeTarget(first, levelSize(width, level), levelSize(height, level));
          sizeTarget(second, levelSize(width, level), levelSize(height, level));
        }
        if (layer.state) {
          sizeState(layer.state, layer.stateShare, width, height);
        }
        if (layer.history) {
          sizeHistory(layer.history, width, height);
        }
      }
    },

    /**
     * Start time again: every simulation draws its starting state on the
     * next frame, and kept frames and feedback are forgotten. Pass 0 as the
     * next frame's time to start the clock again too.
     */
    restart() {
      shownSeconds = null;
      carried = 0;
      if (!gpu) {
        return;
      }
      gl.clearColor(0, 0, 0, 0);
      for (const layer of gpu.layers) {
        if (layer.state) {
          layer.state.steps = 0;
        }
        if (layer.points) {
          layer.points.steps = 0;
        }
        if (layer.history) {
          layer.history.frames = 0;
        }
        for (const target of layer.feedback ? [layer.feedback.previous, layer.feedback.next] : []) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
          gl.clear(gl.COLOR_BUFFER_BIT);
        }
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    },

    /** Change a control. Colours and pairs are arrays of numbers. */
    set(key, value) {
      if (values.has(key)) {
        values.set(key, value);
      }
    },

    /** Use an image or video element as media input 'a', 'b' or 'depth'. */
    setInput(name, element) {
      media[name] = element;
      if (gpu) {
        gpu.slots[name].uploaded = false;
      }
    },

    /** Set the transition progress, 0-1. A stack with a timeline takes it from the timeline. */
    setProgress(value) {
      progress = value;
    },

    /** Use an image or video element as one of the timeline's shots, counted from 0. */
    setShot(index, element) {
      shots[index] = element;
    },

    /** Play the timeline. A finished one starts again from the beginning. */
    play() {
      timeline?.play();
    },

    /** Pause the timeline where it is. */
    pause() {
      timeline?.pause();
    },

    /** Go to a moment of the timeline, in seconds from its start. */
    seek(seconds) {
      timeline?.seek(seconds);
    },

    /** Choose whether the timeline starts again when it reaches its end. */
    setLoop(loop) {
      timeline?.setLoop(loop);
    },

    /** Seconds from the start of the timeline, or 0 without one. */
    get time() {
      return timeline ? timeline.time : 0;
    },

    /** The timeline's length in seconds, or 0 without one. */
    get duration() {
      return timeline ? timeline.duration : 0;
    },

    /**
     * Choose the sound the driven controls follow: an <audio> or <video>
     * element, a MediaStream such as a microphone, an AnalyserNode, or null
     * for none. Without a sound the controls stay where they are set.
     */
    setAudio(source) {
      audio.connect(source);
    },

    /** Stop listening and release everything on the GPU. */
    dispose() {
      listeners.abort();
      for (const [video, watch] of videoFrames) {
        video.cancelVideoFrameCallback(watch.request);
      }
      audio.connect(null);
      gpu = null;
      // Losing the context on purpose frees every texture and program at once.
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

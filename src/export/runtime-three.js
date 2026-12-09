import * as THREE from 'three';

// The stack: every shader as text, and the list of steps a frame runs.
const STACK = __PASS_STACK__;

// Places a texture in the frame without stretching it: cropped to fill the
// frame, like CSS `object-fit: cover`, or shrunk so all of it shows, like
// `contain`. It also copies a finished picture to where it is going.
const FIT_SHADER = `precision highp float;

// The picture at its own pixel size.
uniform sampler2D uMedia;

// How much of the picture the frame spans on each axis: below 1 crops the
// picture, above 1 shrinks it.
uniform vec2 uScale;

// Whether the picture holds linear colour, as a three.js render target does.
uniform bool uLinear;

// Whether to turn the picture into its negative. Set for a depth map that
// draws near things white, so that layers read 0 as nearest and 1 as farthest.
uniform bool uInvert;

// Position of this pixel across the frame, 0-1.
in vec2 vUv;

// The colour this pass writes.
out vec4 fragColor;

void main() {
  // Scale the area being read around the centre of the picture.
  vec2 uv = (vUv - 0.5) * uScale + 0.5;

  // 1 where that position is on the picture and 0 where it is past an edge.
  vec2 within = step(vec2(0.0), uv) * step(uv, vec2(1.0));

  // The picture at that position, or its negative where asked for.
  vec4 picture = texture(uMedia, uv);
  if (uInvert) {
    picture.rgb = 1.0 - picture.rgb;
  }

  // The picture where there is some, and opaque black around it.
  vec4 color = mix(vec4(0.0, 0.0, 0.0, 1.0), picture, within.x * within.y);

  if (uLinear) {
    // PASS effects work on colour as a screen shows it. This is the standard
    // sRGB curve, which turns linear light into those values: a straight
    // line near black and a power curve above it.
    vec3 low = color.rgb * 12.92;
    vec3 high = 1.055 * pow(color.rgb, vec3(1.0 / 2.4)) - 0.055;
    color.rgb = mix(low, high, step(0.0031308, color.rgb));
  }
  fragColor = color;
}
`;

// The fixed step a simulation advances by: a sixtieth of a second.
const TICK = 1 / 60;

const BLACK = 0;
const MEDIA_A = 1;
const MEDIA_B = 2;
const MEDIA_DEPTH = 3;
const FIRST_STEP = 4;

/** three.js writes the `#version` line itself, so the one PASS wrote is taken off. */
function withoutVersion(source) {
  return source.replace(/^#version 300 es\n/, '');
}

/** A material that runs a shader as it is written, with nothing added by three.js. */
function createMaterial(vertexShader, fragmentShader, uniforms, settings = {}) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: withoutVersion(vertexShader),
    fragmentShader: withoutVersion(fragmentShader),
    uniforms,
    depthTest: false,
    depthWrite: false,
    ...settings,
  });
}

/**
 * A texture that can be drawn into, so a later step can read the result. It
 * holds a 16-bit float a channel when `half` is set, which keeps values below
 * 0 and above 1 and fine steps in the darks, and 8 bits otherwise.
 */
function createTarget(width, height, half) {
  return new THREE.WebGLRenderTarget(width, height, {
    depthBuffer: false,
    type: half ? THREE.HalfFloatType : THREE.UnsignedByteType,
  });
}

/**
 * The state a simulation keeps from step to step: one target, or one
 * holding two textures for a shader that reads uState2, which needs three.js
 * r163 or later. Each step reads one copy and draws the other.
 */
function createState(layer, width, height, half) {
  const size = (frame) => Math.max(1, Math.round(frame * layer.stateShare));
  const copy = () =>
    new THREE.WebGLRenderTarget(size(width), size(height), {
      depthBuffer: false,
      type: half ? THREE.HalfFloatType : THREE.UnsignedByteType,
      count: layer.states,
    });
  return { read: copy(), write: copy(), steps: 0, share: layer.stateShare };
}

/** The textures of a state copy, one for each state the shader keeps. */
function stateTextures(target) {
  return target.textures ?? [target.texture];
}

/**
 * The size of a pyramid level, or of an iterate effect's targets: the frame
 * halved `level` times, never below one pixel.
 */
function levelSize(size, level) {
  return Math.max(1, Math.floor(size / 2 ** level));
}

/**
 * The targets a pyramid effect draws through. `down[0]` is half the frame's
 * size and each one after it is half the one before. `up` is the way back and
 * has one fewer, because the smallest level is where it starts.
 */
function createPyramid(levels, width, height, half) {
  const level = (_, index) =>
    createTarget(levelSize(width, index + 1), levelSize(height, index + 1), half);
  return {
    down: Array.from({ length: levels }, level),
    up: Array.from({ length: levels - 1 }, level),
  };
}

// __PASS_AUDIO__

// __PASS_TIMELINE__

/**
 * Runs a PASS stack on a three.js renderer.
 *
 * A frame has three parts. First each input texture is cropped to the frame.
 * Then each step draws one layer into a render target, reading the pictures
 * earlier steps made. Last, the finished picture is copied to the screen or
 * to a render target of yours.
 *
 * Pictures are numbered: 0 is black, 1 and 2 are inputs A and B, 3 is the
 * depth map, and 4 onward are the results of the steps, in the order they run.
 *
 * A stack with a timeline plays the textures given to `setShots` through
 * inputs A and B in turn, and gives each transition layer its progress in
 * turn (see createPassTimeline).
 */
export class PassEffect {
  /**
   * `width` and `height` are the frame size in real pixels, and default to
   * the renderer's drawing buffer. Set `linearInput` when the inputs hold
   * linear colour, as a scene drawn into a render target does.
   */
  constructor(renderer, { width, height, linearInput = false } = {}) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.renderer = renderer;
    this.width = width ?? size.x;
    this.height = height ?? size.y;
    this.linearInput = linearInput;
    /** The transition progress, 0-1. */
    this.progress = STACK.progress;
    /** Plays the shots and the transitions between them, or null for a stack without. */
    this.timeline = STACK.timeline ? createPassTimeline(STACK.timeline) : null;
    /** The timeline's shots, in order, as textures. */
    this.shots = [];
    /** The pointer position, 0-1 on both axes with the origin at the bottom left. */
    this.mouse = new THREE.Vector2(0.5, 0.5);
    // The time of the frame drawn last, or null before the first.
    this.shownTime = null;
    // Simulations advance in fixed ticks of a sixtieth of a second, as many
    // as the time that passed holds and at most four a frame, exactly as in
    // PASS. This is what was left over, and `serial` counts frames so a
    // layer drawn for two outputs steps once.
    this.carried = 0;
    this.serial = 0;

    this.camera = new THREE.Camera();
    this.clearColor = new THREE.Color();
    // One triangle. The vertex shader places its corners by vertex number, so
    // the positions stored here are never read; three.js only counts them.
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    this.screen = new THREE.Mesh(triangle);
    this.screen.frustumCulled = false;

    this.black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this.black.needsUpdate = true;

    this.fit = createMaterial(STACK.shaders.vertex, FIT_SHADER, {
      uMedia: { value: null },
      uScale: { value: new THREE.Vector2(1, 1) },
      uLinear: { value: false },
      uInvert: { value: false },
    });
    this.blend = createMaterial(STACK.shaders.vertex, STACK.shaders.blend, {
      uBase: { value: null },
      uLayer: { value: null },
      uOpacity: { value: 1 },
      uMode: { value: 0 },
      uMask: { value: null },
      uMaskRead: { value: 0 },
      uMaskInvert: { value: false },
      uMaskLevels: { value: new THREE.Vector2(0, 1) },
    });

    // The pictures passed between steps, and the targets an effect keeps of
    // its own, are half floats where the browser can draw into them. That
    // needs one of these two extensions, which nearly every browser has.
    // Without them they are 8 bits, as in PASS's preview on the same machine.
    const half =
      renderer.extensions.has('EXT_color_buffer_float') ||
      renderer.extensions.has('EXT_color_buffer_half_float');

    /** The sound the driven controls follow, measured once a frame. */
    this.audio = createPassAudio(STACK.audio);
    /** Each control's uniform, by the control's key. */
    this.controls = new Map();
    this.layers = STACK.layers.map((layer) => {
      const uniforms = {
        uFeedback: { value: null },
        uPyramid: { value: null },
        uPyramidDown: { value: null },
        uStage: { value: 0 },
        uLevel: { value: 0 },
        uIterated: { value: null },
        uIteration: { value: 0 },
        uIterations: { value: layer.iterate },
        uResolution: { value: new THREE.Vector2() },
        uTime: { value: 0 },
        uDelta: { value: 0 },
        uMouse: { value: this.mouse },
        uProgress: { value: 0 },
        uSound: { value: new THREE.Vector4() },
        uOutput: { value: 0 },
        uParticleCount: { value: layer.particles },
        uState: { value: null },
        uState2: { value: null },
        uStep: { value: -1 },
        uHistory: { value: null },
        uHistoryHead: { value: 0 },
        uHistoryFrames: { value: 0 },
      };
      for (const name of layer.inputs) {
        uniforms[name] = { value: null };
      }
      for (const uniform of layer.uniforms) {
        uniforms[uniform.name] = { value: uniform.value };
        this.controls.set(uniform.key, uniforms[uniform.name]);
      }

      let points = null;
      let material;
      if (layer.particles > 0) {
        // A particle effect is a vertex shader that places one point per
        // vertex, feeding the soft-dot shader. Their light is added together.
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute(
          'position',
          new THREE.BufferAttribute(new Float32Array(layer.particles * 3), 3),
        );
        material = createMaterial(layer.shader, STACK.shaders.point, uniforms, {
          blending: THREE.CustomBlending,
          blendEquation: THREE.AddEquation,
          blendSrc: THREE.OneFactor,
          blendDst: THREE.OneFactor,
        });
        points = new THREE.Points(geometry, material);
        points.frustumCulled = false;
      } else {
        // An ordinary effect is a fragment shader on the full-screen triangle.
        material = createMaterial(STACK.shaders.vertex, layer.shader, uniforms);
      }

      return {
        material,
        points,
        inputs: layer.inputs,
        simulate: layer.simulate,
        // A simulation keeps its state from step to step.
        state: layer.simulate > 0 ? createState(layer, this.width, this.height, half) : null,
        // A history layer keeps the last frames of its Image input, small,
        // in a ring of layers of one array target.
        history:
          layer.history > 0
            ? {
                target: new THREE.WebGLArrayRenderTarget(
                  Math.max(1, Math.round(this.width * layer.historyShare)),
                  Math.max(1, Math.round(this.height * layer.historyShare)),
                  layer.history,
                  { depthBuffer: false },
                ),
                share: layer.historyShare,
                head: 0,
                frames: 0,
              }
            : null,
        stepped: -1,
        recorded: -1,
        // A feedback effect reads its own last frame. A pass cannot read the
        // texture it is drawing into, so it has two and swaps them.
        feedback: layer.feedback
          ? {
              previous: createTarget(this.width, this.height, half),
              next: createTarget(this.width, this.height, half),
            }
          : null,
        pyramid:
          layer.pyramid > 0 ? createPyramid(layer.pyramid, this.width, this.height, half) : null,
        // An iterate effect draws into these two in turn before its result.
        // They are the frame's size, or half of it each way when the stack
        // was exported at low quality.
        iterate:
          layer.iterate > 0
            ? {
                count: layer.iterate,
                level: layer.iterateLevel,
                first: createTarget(
                  levelSize(this.width, layer.iterateLevel),
                  levelSize(this.height, layer.iterateLevel),
                  half,
                ),
                second: createTarget(
                  levelSize(this.width, layer.iterateLevel),
                  levelSize(this.height, layer.iterateLevel),
                  half,
                ),
              }
            : null,
      };
    });

    // The inputs cropped to the frame, which is what the layers read. Media
    // arrives in 8 bits, so it is kept in 8 bits.
    this.fitted = {
      a: createTarget(this.width, this.height, false),
      b: createTarget(this.width, this.height, false),
      depth: createTarget(this.width, this.height, false),
    };
    // The targets steps draw into. Each step was given one that nothing still
    // needs, so a straight chain of any length uses only two.
    this.pool = Array.from({ length: STACK.targets }, () =>
      createTarget(this.width, this.height, half),
    );
    // Holds a layer's raw output while the blend pass mixes it over its input.
    this.scratch = createTarget(this.width, this.height, half);
    // Every picture of the frame being drawn, by number.
    this.pictures = [];
    // The controls that follow the sound, each with its uniform and the
    // value it was set to, which is what the sound moves it away from.
    this.driven = STACK.drives.map((drive) => {
      const uniform = this.controls.get(drive.key);
      return { drive, uniform, base: uniform.value };
    });
  }

  /** Change a control by its key. Colours and pairs are arrays of numbers. */
  set(key, value) {
    const uniform = this.controls.get(key);
    if (uniform) {
      uniform.value = value;
      // A driven control moves around the value set here.
      const driven = this.driven.find((each) => each.uniform === uniform);
      if (driven) {
        driven.base = value;
      }
    }
  }

  /**
   * Choose the sound the driven controls follow: an <audio> or <video>
   * element, a MediaStream such as a microphone, an AnalyserNode, or null
   * for none. Without a sound the controls stay where they are set.
   */
  setAudio(source) {
    this.audio.connect(source);
  }

  /** Give the timeline its shots: a texture for each, in order. */
  setShots(textures) {
    this.shots = [...textures];
  }

  /** Play the timeline. A finished one starts again from the beginning. */
  play() {
    this.timeline?.play();
  }

  /** Pause the timeline where it is. */
  pause() {
    this.timeline?.pause();
  }

  /** Go to a moment of the timeline, in seconds from its start. */
  seek(seconds) {
    this.timeline?.seek(seconds);
  }

  /** Choose whether the timeline starts again when it reaches its end. */
  setLoop(loop) {
    this.timeline?.setLoop(loop);
  }

  /**
   * Start time again: every simulation draws its starting state on the next
   * frame, and kept frames are forgotten. Pass 0 as the next frame's time to
   * start the clock again too.
   */
  restart() {
    this.shownTime = null;
    this.carried = 0;
    for (const layer of this.layers) {
      if (layer.state) {
        layer.state.steps = 0;
      }
      if (layer.history) {
        layer.history.frames = 0;
      }
    }
  }

  /**
   * Set the size of the frame in real pixels. Feedback effects and
   * simulations start again.
   */
  setSize(width, height) {
    this.width = width;
    this.height = height;
    for (const target of this.targets()) {
      target.setSize(width, height);
    }
    // A pyramid's levels are fractions of the frame, not the frame itself,
    // and so are an iterate effect's targets at low quality.
    for (const layer of this.layers) {
      for (const levels of layer.pyramid ? [layer.pyramid.down, layer.pyramid.up] : []) {
        levels.forEach((level, index) => {
          level.setSize(levelSize(width, index + 1), levelSize(height, index + 1));
        });
      }
      if (layer.iterate) {
        const { level, first, second } = layer.iterate;
        first.setSize(levelSize(width, level), levelSize(height, level));
        second.setSize(levelSize(width, level), levelSize(height, level));
      }
      if (layer.state) {
        const { state } = layer;
        const size = (frame) => Math.max(1, Math.round(frame * state.share));
        state.read.setSize(size(width), size(height));
        state.write.setSize(size(width), size(height));
        state.steps = 0;
      }
      if (layer.history) {
        const { history } = layer;
        const size = (frame) => Math.max(1, Math.round(frame * history.share));
        history.target.setSize(size(width), size(height), history.target.depth);
        history.frames = 0;
      }
    }
  }

  /**
   * Draw one frame. `input` and `inputB` are the textures for inputs A and B,
   * `depth` is the depth map, `time` is the time in seconds the effects
   * animate by, and `target` is the render target to draw into, or null for
   * the screen. With a timeline, the shots on show take the place of
   * `input` and `inputB`, and its clock moves by the time that has passed.
   */
  render({ input = null, inputB = null, depth = null, time = 0, target = null } = {}) {
    const { renderer, pictures } = this;
    // The renderer is borrowed, so what this changes is put back at the end.
    const previousTarget = renderer.getRenderTarget();
    const previousAutoClear = renderer.autoClear;
    const previousAlpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clearColor);
    renderer.autoClear = false;

    // Measure the sound once, then move each driven control: the value it
    // was set to, plus the band's loudness times the drive's share of the
    // control's range, held inside that range.
    this.audio.update(time);
    // How long this frame lasted, which effects read as uDelta: a sixtieth
    // of a second for the first frame, and after that the time since the
    // frame before, held between nothing and a tenth of a second so that a
    // page left in the background does not come back with a jump.
    const delta =
      this.shownTime === null ? 1 / 60 : Math.min(Math.max(time - this.shownTime, 0), 0.1);
    this.shownTime = time;
    // Whole ticks for the simulations, held to four a frame so a slow frame
    // does not ask for more work and get slower still.
    const total = this.carried + delta;
    const whole = Math.floor(total / TICK + 1e-4);
    const ticks = Math.min(4, whole);
    this.carried = ticks === whole ? Math.max(0, total - whole * TICK) : 0;
    this.serial += 1;
    const clock = { serial: this.serial, delta, ticks };
    // A timeline moves its clock, swaps the shots on show into A and B, and
    // sets each control it has keys for, which a drive then moves.
    if (this.timeline) {
      this.timeline.update(time);
      input = this.shots[this.timeline.moment.a] ?? input;
      inputB = this.shots[this.timeline.moment.b] ?? inputB;
      // A VideoTexture's image is its video, which follows the timeline.
      this.shots.forEach((texture, index) => {
        this.timeline.followVideo(index, texture?.image);
      });
      for (const track of STACK.timeline.tracks) {
        this.set(track.key, this.timeline.valueOf(track));
      }
    }
    for (const { drive, uniform, base } of this.driven) {
      const moved = base + drive.amount * this.audio.values[drive.band] * (drive.max - drive.min);
      uniform.value = Math.min(drive.max, Math.max(drive.min, moved));
    }

    // Part 1: the inputs. With nothing given, input A is black, input B
    // shows input A, and the depth map is black, which reads as nearest.
    const mediaA = input ? this.crop(input, this.fitted.a, STACK.fit.a) : this.black;
    pictures[BLACK] = this.black;
    pictures[MEDIA_A] = mediaA;
    pictures[MEDIA_B] = inputB ? this.crop(inputB, this.fitted.b, STACK.fit.b) : mediaA;
    pictures[MEDIA_DEPTH] = depth
      ? this.crop(depth, this.fitted.depth, STACK.fit.depth, true)
      : this.black;

    // Part 2: the steps.
    STACK.steps.forEach((step, index) => {
      const pooled = this.pool[step.target] ?? this.scratch;
      // A blended step draws its effect to one side first, so the blend pass
      // can read it together with the picture it goes over.
      const drawn = this.drawLayer(step, step.blend ? this.scratch : pooled, time, clock);
      if (step.blend) {
        const { uniforms } = this.blend;
        uniforms.uBase.value = pictures[step.blend.base];
        uniforms.uLayer.value = drawn;
        uniforms.uOpacity.value = step.blend.opacity;
        uniforms.uMode.value = step.blend.mode;
        uniforms.uMask.value = pictures[step.blend.mask];
        uniforms.uMaskRead.value = step.blend.maskRead;
        uniforms.uMaskInvert.value = step.blend.maskInvert;
        uniforms.uMaskLevels.value.fromArray(step.blend.maskLevels);
        this.draw(this.blend, pooled);
        pictures[FIRST_STEP + index] = pooled.texture;
      } else {
        pictures[FIRST_STEP + index] = drawn;
      }
    });

    // Part 3: copy the finished picture to where it is going. The fit shader
    // with nothing cropped is a plain copy.
    this.fit.uniforms.uMedia.value = pictures[STACK.output];
    this.fit.uniforms.uScale.value.set(1, 1);
    this.fit.uniforms.uLinear.value = false;
    this.fit.uniforms.uInvert.value = false;
    this.draw(this.fit, target);

    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(this.clearColor, previousAlpha);
    renderer.autoClear = previousAutoClear;
  }

  /** Release every render target, material and geometry. */
  dispose() {
    this.audio.connect(null);
    for (const target of this.targets()) {
      target.dispose();
    }
    for (const layer of this.layers) {
      layer.material.dispose();
      layer.points?.geometry.dispose();
      layer.state?.read.dispose();
      layer.state?.write.dispose();
      layer.history?.target.dispose();
    }
    this.fit.dispose();
    this.blend.dispose();
    this.screen.geometry.dispose();
    this.black.dispose();
  }

  /** Every render target this owns. */
  targets() {
    return [
      this.fitted.a,
      this.fitted.b,
      this.fitted.depth,
      ...this.pool,
      this.scratch,
      ...this.layers.flatMap((layer) =>
        layer.feedback ? [layer.feedback.previous, layer.feedback.next] : [],
      ),
      ...this.layers.flatMap((layer) =>
        layer.iterate ? [layer.iterate.first, layer.iterate.second] : [],
      ),
      ...this.layers.flatMap((layer) =>
        layer.pyramid ? [...layer.pyramid.down, ...layer.pyramid.up] : [],
      ),
    ];
  }

  /** Fill a target, or the screen for null, with the full-screen triangle. */
  draw(material, target) {
    this.screen.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.screen, this.camera);
  }

  /**
   * Place a texture in the frame, filling it or showing whole, and return the
   * result. A depth map holds distances and not colours, so it is never
   * converted from linear colour, and it is turned into its negative if it
   * draws near things white.
   */
  crop(texture, target, fit, isDepth = false) {
    const image = texture.image ?? {};
    const mediaWidth = image.videoWidth || image.naturalWidth || image.width || 1;
    const mediaHeight = image.videoHeight || image.naturalHeight || image.height || 1;
    const frameAspect = this.width / this.height;
    const mediaAspect = mediaWidth / mediaHeight;
    this.fit.uniforms.uMedia.value = texture;
    // 'fill' shows the full picture along the axis that fits and crops the
    // other. 'whole' shrinks the picture until all of it shows.
    const limit = fit === 'whole' ? Math.max : Math.min;
    this.fit.uniforms.uScale.value.set(
      limit(1, frameAspect / mediaAspect),
      limit(1, mediaAspect / frameAspect),
    );
    this.fit.uniforms.uLinear.value = this.linearInput && !isDepth;
    this.fit.uniforms.uInvert.value = isDepth && STACK.depthWhite === 'near';
    this.draw(this.fit, target);
    return target.texture;
  }

  /**
   * Run one layer into `shared`, or into its own feedback target, and return
   * the result. A pyramid effect is first drawn down a chain of half-size
   * targets and back up, and an iterate effect into its own two targets in
   * turn, and the shader is told which draw it is in.
   */
  drawLayer(step, shared, time, clock) {
    const layer = this.layers[step.layer];
    const target = layer.feedback ? layer.feedback.next : shared;
    const { uniforms } = layer.material;
    const { delta } = clock;

    if (layer.history) {
      // The Image input is kept once a frame, when time has moved on, and
      // always the first time. The fit shader with nothing cropped copies it
      // into the oldest layer of the ring.
      const { history } = layer;
      if (layer.recorded !== clock.serial) {
        layer.recorded = clock.serial;
        if (delta > 0 || history.frames === 0) {
          history.head = (history.head + 1) % history.target.depth;
          history.frames = Math.min(history.target.depth, history.frames + 1);
          this.fit.uniforms.uMedia.value =
            this.pictures[step.inputs[layer.inputs.indexOf('uInput')]];
          this.fit.uniforms.uScale.value.set(1, 1);
          this.fit.uniforms.uLinear.value = false;
          this.fit.uniforms.uInvert.value = false;
          this.screen.material = this.fit;
          this.renderer.setRenderTarget(history.target, history.head);
          this.renderer.render(this.screen, this.camera);
        }
      }
      uniforms.uHistory.value = history.target.texture;
      uniforms.uHistoryHead.value = history.head;
      uniforms.uHistoryFrames.value = history.frames;
    }

    layer.inputs.forEach((name, index) => {
      uniforms[name].value = this.pictures[step.inputs[index]];
    });
    if (layer.feedback) {
      uniforms.uFeedback.value = layer.feedback.previous.texture;
    }
    uniforms.uTime.value = time;
    uniforms.uDelta.value = delta;
    // With a timeline, the layer of the running transition has its eased
    // progress and every other layer 0, where it shows its main input.
    const { timeline } = this;
    uniforms.uProgress.value = !timeline
      ? this.progress
      : step.layer === timeline.moment.layer
        ? timeline.moment.progress
        : 0;
    uniforms.uOutput.value = step.output;
    // The sound as every shader hears it: level, bass, mid and treble.
    const sound = this.audio.values;
    uniforms.uSound.value.set(sound.level, sound.bass, sound.mid, sound.treble);

    if (layer.pyramid) {
      const { down, up } = layer.pyramid;
      /** Draw one level: `previous` is the draw before, `held` this level's way down. */
      const drawLevel = (target, stage, level, previous, held) => {
        uniforms.uPyramid.value = previous;
        uniforms.uPyramidDown.value = held;
        uniforms.uStage.value = stage;
        uniforms.uLevel.value = level;
        uniforms.uResolution.value.set(target.width, target.height);
        this.draw(layer.material, target);
      };
      // Going down, each level reads the one before it, starting from the
      // Image input.
      let previous = this.pictures[step.inputs[layer.inputs.indexOf('uInput')]];
      down.forEach((level, index) => {
        drawLevel(level, 1, index + 1, previous, previous);
        previous = level.texture;
      });
      // Coming back up, each level reads the smaller one beneath it together
      // with what it held on the way down.
      for (let index = up.length - 1; index >= 0; index -= 1) {
        drawLevel(up[index], 2, index + 1, previous, down[index].texture);
        previous = up[index].texture;
      }
      // The full-size draw below reads the last picture of the way up.
      uniforms.uPyramid.value = previous;
      uniforms.uPyramidDown.value = previous;
    }
    if (layer.iterate) {
      const { count, first, second } = layer.iterate;
      // The first draw reads the Image input, and each one after it the
      // target the draw before it wrote, while it writes the other one.
      let previous = this.pictures[step.inputs[layer.inputs.indexOf('uInput')]];
      uniforms.uResolution.value.set(first.width, first.height);
      for (let index = 0; index < count; index += 1) {
        const into = index % 2 === 0 ? first : second;
        uniforms.uIterated.value = previous;
        uniforms.uIteration.value = index;
        this.draw(layer.material, into);
        previous = into.texture;
      }
      // The result draw below reads the last of them, and is told it is the
      // result by uIteration equal to uIterations.
      uniforms.uIterated.value = previous;
      uniforms.uIteration.value = count;
    }
    if (layer.state) {
      // A simulation takes this frame's steps first, each drawn into its own
      // state, reading the state the step before drew. Step 0 draws the
      // starting state, even while time is held.
      const { state } = layer;
      if (layer.stepped !== clock.serial) {
        layer.stepped = clock.serial;
        const steps = clock.ticks * layer.simulate || (state.steps === 0 ? 1 : 0);
        uniforms.uResolution.value.set(state.write.width, state.write.height);
        uniforms.uDelta.value = TICK / layer.simulate;
        for (let index = 0; index < steps; index += 1) {
          const [first, second] = stateTextures(state.read);
          uniforms.uState.value = first;
          uniforms.uState2.value = second ?? null;
          uniforms.uStep.value = state.steps;
          uniforms.uTime.value = (state.steps * TICK) / layer.simulate;
          this.draw(layer.material, state.write);
          const drawn = state.write;
          state.write = state.read;
          state.read = drawn;
          state.steps += 1;
        }
      }
      // The picture reads the latest state.
      const [first, second] = stateTextures(state.read);
      uniforms.uState.value = first;
      uniforms.uState2.value = second ?? null;
      uniforms.uStep.value = -1;
      uniforms.uTime.value = time;
      uniforms.uDelta.value = delta;
    }
    uniforms.uStage.value = 0;
    uniforms.uLevel.value = 0;
    uniforms.uResolution.value.set(this.width, this.height);

    if (layer.points) {
      // Particles start from black and add their light to it.
      this.renderer.setRenderTarget(target);
      this.renderer.setClearColor(0x000000, 1);
      this.renderer.clear(true, false, false);
      this.renderer.render(layer.points, this.camera);
    } else {
      this.draw(layer.material, target);
    }

    if (layer.feedback) {
      // What was just drawn is "last frame" for the next one.
      layer.feedback.next = layer.feedback.previous;
      layer.feedback.previous = target;
    }
    return target.texture;
  }
}

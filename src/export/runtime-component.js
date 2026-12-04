(() => {
  // The stack: every shader as text, and the list of steps a frame runs.
  const STACK = __PASS_STACK__;

  // The pictures the stack was designed on, each shown until its attribute
  // is set.
  const MEDIA = __PASS_MEDIA__;

  // The timeline's shots, in order, for a stack that has one. They play
  // through inputs A and B in turn, in place of src and src-b.
  const SHOTS = __PASS_SHOTS__;

  // The attribute that sets each media input.
  const MEDIA_ATTRIBUTES = { src: 'a', 'src-b': 'b', 'src-depth': 'depth' };

  // The attribute each control is set by, with the control's key, its type
  // and the value it starts at.
  const CONTROLS = __PASS_CONTROLS__;

  // __PASS_AUDIO__

  // __PASS_TIMELINE__

  // __PASS_PLAYER__

  /** Read a control's value from attribute text, or return null if it is not one. */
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

  /**
   * The custom element. It draws the stack on a canvas of its own, inside a
   * shadow root so the page's styles cannot reach it, for as long as it is on
   * the page.
   */
  class PassEffect extends HTMLElement {
    static observedAttributes = [
      ...Object.keys(MEDIA_ATTRIBUTES),
      'progress',
      ...Object.keys(CONTROLS),
    ];

    #root = this.attachShadow({ mode: 'open' });
    #player = null;
    #frame = 0;

    connectedCallback() {
      // A fresh canvas each time: the last one's WebGL context was released
      // when the element left the page.
      const canvas = document.createElement('canvas');
      const style = document.createElement('style');
      style.textContent =
        ':host { display: block; aspect-ratio: 16 / 9; }' +
        'canvas { display: block; width: 100%; height: 100%; }';
      this.#root.replaceChildren(style, canvas);

      const player = createPassPlayer(canvas, STACK);
      this.#player = player;
      SHOTS.forEach((url, index) => {
        if (url) {
          const image = new Image();
          image.addEventListener('load', () => {
            player.setShot(index, image);
          });
          image.src = url;
        }
      });
      for (const name of PassEffect.observedAttributes) {
        this.#apply(name, this.getAttribute(name));
      }

      let startedAt = null;
      const frame = (now) => {
        startedAt ??= now;
        // Match the canvas's size in memory to its size on the page times the
        // display's pixel ratio, which keeps the picture sharp.
        const scale = window.devicePixelRatio;
        player.resize(
          Math.max(1, Math.round(canvas.clientWidth * scale)),
          Math.max(1, Math.round(canvas.clientHeight * scale)),
        );
        player.render((now - startedAt) / 1000);
        this.#frame = requestAnimationFrame(frame);
      };
      this.#frame = requestAnimationFrame(frame);
    }

    disconnectedCallback() {
      cancelAnimationFrame(this.#frame);
      this.#player?.dispose();
      this.#player = null;
    }

    attributeChangedCallback(name, _previous, text) {
      this.#apply(name, text);
    }

    /** Change a control by its key, such as `uGrainAmount`. */
    set(key, value) {
      this.#player?.set(key, value);
    }

    /** Use an <img> or <video> element as media input 'a', 'b' or 'depth'. */
    setInput(name, element) {
      this.#player?.setInput(name, element);
    }

    /** Use an <img> or <video> element as one of the timeline's shots, counted from 0. */
    setShot(index, element) {
      this.#player?.setShot(index, element);
    }

    /** Play the timeline. A finished one starts again from the beginning. */
    play() {
      this.#player?.play();
    }

    /** Pause the timeline where it is. */
    pause() {
      this.#player?.pause();
    }

    /** Go to a moment of the timeline, in seconds from its start. */
    seek(seconds) {
      this.#player?.seek(seconds);
    }

    /** Seconds from the start of the timeline. */
    get currentTime() {
      return this.#player?.time ?? 0;
    }

    /** The timeline's length in seconds. */
    get duration() {
      return this.#player?.duration ?? 0;
    }

    /**
     * Choose the sound the driven controls follow: an <audio> or <video>
     * element, a MediaStream such as a microphone, an AnalyserNode, or null.
     */
    setAudio(source) {
      this.#player?.setAudio(source);
    }

    /** Bring the player in line with one attribute. `text` is null when it is absent. */
    #apply(name, text) {
      const player = this.#player;
      if (!player) {
        return;
      }
      if (name in MEDIA_ATTRIBUTES) {
        const slot = MEDIA_ATTRIBUTES[name];
        const url = text ?? MEDIA[slot];
        if (url) {
          const image = new Image();
          // Lets a picture from another site be read, if that site allows it.
          image.crossOrigin = 'anonymous';
          image.addEventListener('load', () => {
            player.setInput(slot, image);
          });
          image.src = url;
        }
      } else if (name === 'progress') {
        player.setProgress(text === null ? STACK.progress : Number(text) || 0);
      } else {
        const control = CONTROLS[name];
        // Taking an attribute away puts the control back where it started.
        const value = text === null ? control.value : parseValue(control.type, text);
        if (value !== null) {
          player.set(control.key, value);
        }
      }
    }
  }

  if (!customElements.get('pass-effect')) {
    customElements.define('pass-effect', PassEffect);
  }
})();

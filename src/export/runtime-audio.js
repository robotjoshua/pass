/** The one audio context the exported code uses, made when a sound is first given. */
let passAudioContext = null;

/** The node that carries each media element's sound. A page may only make one for an element. */
const passElementSources = new WeakMap();

/**
 * Measures a sound for the controls that follow it. It keeps four numbers
 * from 0 to 1 up to date: `level` is how loud the sound is as a whole, and
 * `bass`, `mid` and `treble` are how loud its low, middle and high notes are.
 *
 * `settings` holds the Sensitivity and Smoothing the stack was designed with.
 * The measuring itself is the same as in PASS, number for number, so a
 * control moves in the export as it did in the preview.
 */
function createPassAudio(settings) {
  const BANDS = ['level', 'bass', 'mid', 'treble'];
  // Where each band starts, in hertz. Below 20 Hz there is only rumble and
  // above 16 kHz next to nothing, so both are left out.
  const BASS_FROM = 20;
  const MID_FROM = 250;
  const TREBLE_FROM = 4000;
  const TREBLE_TO = 16000;
  // What turns the summed power of a band into 0-1. Music is far quieter
  // than a full-volume tone, and its high notes quieter than its low ones,
  // so each band has a gain of its own.
  const GAINS = { level: 6.5, bass: 7, mid: 12, treble: 36 };
  // A measurement rises to a louder sound in a hundredth of a second, and
  // falls back in 0.03 to 0.8 seconds, as Smoothing goes from 0 to 1.
  const ATTACK_SECONDS = 0.01;
  const RELEASE_MIN_SECONDS = 0.03;
  const RELEASE_MAX_SECONDS = 0.8;
  // The longest gap between two frames that is treated as time passing, so a
  // tab that was in the background does not make the numbers leap.
  const MAX_STEP_SECONDS = 0.1;

  const values = { level: 0, bass: 0, mid: 0, treble: 0 };
  const measured = { level: 0, bass: 0, mid: 0, treble: 0 };
  let analyser = null;
  let decibels = new Float32Array(0);
  let lastSeconds = null;
  /** Undoes the wiring made for the current sound, or null when there is none to undo. */
  let release = null;

  /** Listen to a node through an analyser made here. */
  function listen(context, node) {
    const made = context.createAnalyser();
    // 2048 samples is about a twentieth of a second: short enough to catch a
    // drum hit, long enough to tell a bass note from the one beside it.
    made.fftSize = 2048;
    // The smoothing is done in `update`, by the clock, so it is switched off here.
    made.smoothingTimeConstant = 0;
    node.connect(made);
    release = () => {
      node.disconnect(made);
    };
    return made;
  }

  return {
    /** The band values for the current frame, 0-1. All 0 with no sound. */
    values,

    /**
     * Choose the sound to measure: an <audio> or <video> element, a
     * MediaStream such as a microphone, an AnalyserNode of your own, or null
     * for none. An element goes on playing through the speakers; a stream is
     * only measured, so a microphone is not heard back.
     */
    connect(source) {
      release?.();
      release = null;
      if (source instanceof HTMLMediaElement) {
        passAudioContext ??= new AudioContext();
        const context = passAudioContext;
        let node = passElementSources.get(source);
        if (!node) {
          // From here on the element plays through the context, so it is
          // wired to the speakers once and left that way.
          node = context.createMediaElementSource(source);
          node.connect(context.destination);
          passElementSources.set(source, node);
          // A browser keeps a context paused until the user has clicked
          // something. Playing the element is, or follows, such a click.
          source.addEventListener('play', () => {
            void context.resume();
          });
        }
        void context.resume();
        analyser = listen(context, node);
      } else if (source instanceof MediaStream) {
        passAudioContext ??= new AudioContext();
        void passAudioContext.resume();
        const node = passAudioContext.createMediaStreamSource(source);
        analyser = listen(passAudioContext, node);
      } else {
        analyser = source;
      }
      decibels = new Float32Array(analyser ? analyser.frequencyBinCount : 0);
    },

    /** Bring the values up to date for a frame at this time, in seconds. */
    update(seconds) {
      const elapsed =
        lastSeconds === null ? 0 : Math.min(MAX_STEP_SECONDS, Math.max(0, seconds - lastSeconds));
      lastSeconds = seconds;

      let bass = 0;
      let mid = 0;
      let treble = 0;
      if (analyser) {
        // The analyser gives the loudness of each slice of the spectrum, in
        // decibels, from 0 Hz up to half the sample rate.
        analyser.getFloatFrequencyData(decibels);
        // Each slice is this many hertz wide.
        const width = analyser.context.sampleRate / (2 * decibels.length);
        const first = Math.max(1, Math.ceil(BASS_FROM / width));
        const last = Math.min(decibels.length, Math.ceil(TREBLE_TO / width));
        for (let index = first; index < last; index += 1) {
          // A decibel value is a logarithm, so it is turned back into power,
          // which is what can be added up. Ten decibels is a factor of ten.
          const power = 10 ** (decibels[index] / 10);
          const frequency = index * width;
          if (frequency < MID_FROM) {
            bass += power;
          } else if (frequency < TREBLE_FROM) {
            mid += power;
          } else {
            treble += power;
          }
        }
      }
      // The square root of summed power is amplitude, the kind of number a
      // volume meter shows.
      measured.level = Math.sqrt(bass + mid + treble) * GAINS.level;
      measured.bass = Math.sqrt(bass) * GAINS.bass;
      measured.mid = Math.sqrt(mid) * GAINS.mid;
      measured.treble = Math.sqrt(treble) * GAINS.treble;

      const releaseSeconds =
        RELEASE_MIN_SECONDS * (RELEASE_MAX_SECONDS / RELEASE_MIN_SECONDS) ** settings.smoothing;
      for (const band of BANDS) {
        const target = Math.min(1, measured[band] * settings.sensitivity);
        // Rise fast, so a drum hit is caught at once, and fall back slowly,
        // so the control does not flicker. After `seconds` have passed, about
        // 63% of the gap is closed, whatever the frame rate.
        const time = target > values[band] ? ATTACK_SECONDS : releaseSeconds;
        values[band] += (target - values[band]) * (1 - Math.exp(-elapsed / time));
      }
    },
  };
}

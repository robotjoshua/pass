/** How long one beat lasts, in seconds: 120 beats a minute. */
const BEAT_SECONDS = 0.5;

/** How many beats the loop holds: two bars of four. */
const BEATS = 8;

/** How loud the whole loop is, which leaves room for the parts to add up. */
const MASTER_VOLUME = 0.8;

/** The notes of the chord on the backbeat, in hertz: A, C sharp and E. */
const CHORD: readonly number[] = [440, 554.37, 659.25];

/** The low note under each bar, in hertz: A, then C. */
const BASS_NOTES: readonly number[] = [55, 65.41];

/**
 * A volume that starts at `peak` and dies away over `seconds`. Fading to a
 * tiny number, not to 0, is what an exponential ramp needs.
 */
function fade(context: BaseAudioContext, start: number, peak: number, seconds: number): GainNode {
  const gain = context.createGain();
  gain.gain.setValueAtTime(peak, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + seconds);
  return gain;
}

/** A kick drum: a sine wave that drops quickly in pitch and dies away. */
function kick(context: BaseAudioContext, out: AudioNode, start: number): void {
  const tone = context.createOscillator();
  tone.frequency.setValueAtTime(150, start);
  tone.frequency.exponentialRampToValueAtTime(45, start + 0.12);
  tone.connect(fade(context, start, 0.9, 0.3)).connect(out);
  tone.start(start);
  tone.stop(start + 0.3);
}

/** A hi-hat: a very short burst of hiss with everything low filtered out. */
function hat(context: BaseAudioContext, out: AudioNode, start: number, hiss: AudioBuffer): void {
  const burst = context.createBufferSource();
  burst.buffer = hiss;
  const filter = context.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.value = 7000;
  burst
    .connect(filter)
    .connect(fade(context, start, 0.3, 0.05))
    .connect(out);
  burst.start(start);
}

/** A plucked bass note: a buzzy wave with its edge filtered off. */
function pluck(context: BaseAudioContext, out: AudioNode, start: number, hertz: number): void {
  const tone = context.createOscillator();
  tone.type = 'sawtooth';
  tone.frequency.value = hertz;
  const filter = context.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 300;
  tone
    .connect(filter)
    .connect(fade(context, start, 0.25, 0.2))
    .connect(out);
  tone.start(start);
  tone.stop(start + 0.2);
}

/** A chord stab: three soft notes sounded together. */
function stab(context: BaseAudioContext, out: AudioNode, start: number): void {
  const volume = fade(context, start, 0.12, 0.35);
  volume.connect(out);
  for (const hertz of CHORD) {
    const tone = context.createOscillator();
    tone.type = 'triangle';
    tone.frequency.value = hertz;
    tone.connect(volume);
    tone.start(start);
    tone.stop(start + 0.35);
  }
}

/** A short stretch of hiss. The numbers are seeded, so every render is the same. */
function createHiss(context: BaseAudioContext): AudioBuffer {
  const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * 0.05), context.sampleRate);
  const samples = buffer.getChannelData(0);
  let seed = 1;
  for (let index = 0; index < samples.length; index += 1) {
    // A linear congruential generator: a small, repeatable source of noise.
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    samples[index] = (seed / 4294967296) * 2 - 1;
  }
  return buffer;
}

/**
 * Make the Beat sample: four seconds of drums, bass and a chord that loop
 * without a seam. It is built from oscillators and noise, so PASS ships no
 * audio file, and each part sits in a band of its own: the kick in the bass
 * on every beat, the hi-hat in the treble between beats, and the chord in
 * the middle on the second and fourth.
 */
export function renderBeat(sampleRate: number): Promise<AudioBuffer> {
  const length = Math.round(BEAT_SECONDS * BEATS * sampleRate);
  const context = new OfflineAudioContext(1, length, sampleRate);
  const master = context.createGain();
  master.gain.value = MASTER_VOLUME;
  master.connect(context.destination);
  const hiss = createHiss(context);

  for (let beat = 0; beat < BEATS; beat += 1) {
    const start = beat * BEAT_SECONDS;
    const between = start + BEAT_SECONDS / 2;
    kick(context, master, start);
    hat(context, master, between, hiss);
    pluck(context, master, between, BASS_NOTES[Math.floor(beat / 4)] ?? 55);
    if (beat % 2 === 1) {
      stab(context, master, start);
    }
  }
  return context.startRendering();
}

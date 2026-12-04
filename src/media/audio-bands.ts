/**
 * The four measurements of a sound that a control can follow: how loud it is
 * as a whole, and how loud its low, middle and high notes are.
 */
export type AudioBand = 'level' | 'bass' | 'mid' | 'treble';

/** The bands in the order menus list them, with their display names. */
export const AUDIO_BANDS: readonly { readonly id: AudioBand; readonly label: string }[] = [
  { id: 'level', label: 'Level' },
  { id: 'bass', label: 'Bass' },
  { id: 'mid', label: 'Mid' },
  { id: 'treble', label: 'Treble' },
];

/** How the measurements are tuned. An export has to use the same numbers. */
export interface AudioSettings {
  /** What every measurement is multiplied by before it is held to 0–1. */
  readonly sensitivity: number;
  /** How slowly a measurement falls back after a peak, 0–1. */
  readonly smoothing: number;
}

export const DEFAULT_AUDIO: AudioSettings = { sensitivity: 1, smoothing: 0.3 };

/** A value for each band, 0–1. */
export type BandValues = Record<AudioBand, number>;

/**
 * Where each band starts, in hertz. Bass runs up to Mid, Mid up to Treble and
 * Treble up to the top. Below 20 Hz there is only rumble and above 16 kHz
 * next to nothing, so both are left out.
 */
const BASS_FROM = 20;
const MID_FROM = 250;
const TREBLE_FROM = 4000;
const TREBLE_TO = 16000;

/**
 * What turns the summed power of a band into 0–1. A sine wave at full volume
 * comes out of the analyser with a summed power whose square root is about
 * 0.276, so 3.62 would make that sine read exactly 1. Music is far quieter
 * than a full-volume sine, and its high notes quieter than its low ones, so
 * each band has a larger gain of its own. They were set on the built-in Beat,
 * so that each of its parts peaks in the upper part of the range, and the
 * Sensitivity control scales them all for louder or quieter material.
 */
const GAINS: Readonly<BandValues> = { level: 6.5, bass: 7, mid: 12, treble: 36 };

/** How fast a measurement rises to a louder sound, as a time in seconds. */
const ATTACK_SECONDS = 0.01;

/** How long a measurement takes to fall back, with Smoothing at 0 and at 1. */
const RELEASE_MIN_SECONDS = 0.03;
const RELEASE_MAX_SECONDS = 0.8;

/**
 * The longest gap between two frames that is treated as time passing. A tab
 * left in the background comes back after minutes, and the measurements
 * should not leap because of it.
 */
const MAX_STEP_SECONDS = 0.1;

/**
 * Measure the bands of one moment of sound. `decibels` is what an analyser's
 * `getFloatFrequencyData` fills in: the loudness of each slice of the
 * spectrum, from 0 Hz up to half the sample rate. The results are written
 * into `out`, so the render loop creates nothing.
 *
 * A decibel value is a logarithm, so each one is first turned back into
 * power, which is what can be added up. The square root of the sum is the
 * band's amplitude, the same kind of number a volume meter shows.
 */
export function measureBands(decibels: Float32Array, sampleRate: number, out: BandValues): void {
  // Each slice of the spectrum is this many hertz wide.
  const width = sampleRate / (2 * decibels.length);
  let bass = 0;
  let mid = 0;
  let treble = 0;
  const first = Math.max(1, Math.ceil(BASS_FROM / width));
  const last = Math.min(decibels.length, Math.ceil(TREBLE_TO / width));
  for (let index = first; index < last; index += 1) {
    // Ten decibels is a factor of ten in power. Silence is minus infinity,
    // which comes out as 0.
    const power = 10 ** ((decibels[index] ?? -Infinity) / 10);
    const frequency = index * width;
    if (frequency < MID_FROM) {
      bass += power;
    } else if (frequency < TREBLE_FROM) {
      mid += power;
    } else {
      treble += power;
    }
  }
  out.level = Math.sqrt(bass + mid + treble) * GAINS.level;
  out.bass = Math.sqrt(bass) * GAINS.bass;
  out.mid = Math.sqrt(mid) * GAINS.mid;
  out.treble = Math.sqrt(treble) * GAINS.treble;
}

/**
 * Move a measurement toward where the sound is now. It rises fast, so a drum
 * hit is caught at once, and falls back slowly, so the control it drives does
 * not flicker. The step is worked out from the time that has passed, so the
 * result is the same at 60 frames a second as at 144.
 */
export function followBand(
  value: number,
  target: number,
  elapsed: number,
  smoothing: number,
): number {
  const release = RELEASE_MIN_SECONDS * (RELEASE_MAX_SECONDS / RELEASE_MIN_SECONDS) ** smoothing;
  const seconds = target > value ? ATTACK_SECONDS : release;
  // After `seconds` have passed, about 63% of the gap has been closed.
  return value + (target - value) * (1 - Math.exp(-elapsed / seconds));
}

/**
 * Listens to a sound through an analyser and keeps the four band values up
 * to date, once per frame.
 */
export class AudioBands {
  /** The band values for the current frame, 0–1. All 0 with no sound. */
  readonly values: BandValues = { level: 0, bass: 0, mid: 0, treble: 0 };
  settings: AudioSettings = DEFAULT_AUDIO;

  private readonly measured: BandValues = { level: 0, bass: 0, mid: 0, treble: 0 };
  private analyser: AnalyserNode | null = null;
  private decibels = new Float32Array(0);
  private lastSeconds: number | null = null;

  /** Listen to an analyser, or to nothing. */
  connect(analyser: AnalyserNode | null): void {
    this.analyser = analyser;
    this.decibels = new Float32Array(analyser?.frequencyBinCount ?? 0);
  }

  /** Bring the values up to date for a frame at this time. */
  update(seconds: number): void {
    const elapsed =
      this.lastSeconds === null
        ? 0
        : Math.min(MAX_STEP_SECONDS, Math.max(0, seconds - this.lastSeconds));
    this.lastSeconds = seconds;

    const { analyser, measured, values, settings } = this;
    if (analyser) {
      analyser.getFloatFrequencyData(this.decibels);
      measureBands(this.decibels, analyser.context.sampleRate, measured);
    } else {
      measured.level = 0;
      measured.bass = 0;
      measured.mid = 0;
      measured.treble = 0;
    }
    for (const { id } of AUDIO_BANDS) {
      const target = Math.min(1, measured[id] * settings.sensitivity);
      values[id] = followBand(values[id], target, elapsed, settings.smoothing);
    }
  }
}

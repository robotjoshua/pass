import { renderBeat } from './beat';

/** A sound PASS is listening to. */
export interface AudioInput {
  readonly kind: 'beat' | 'file' | 'microphone';
  /** Short name shown in the interface, such as a file name. */
  readonly label: string;
  /** Where the sound can be measured. */
  readonly analyser: AnalyserNode;
  /**
   * Whether the sound is played through the speakers, and so can be muted.
   * The microphone never is, because it would be heard twice.
   */
  readonly audible: boolean;
  /** Silence the speakers. The sound is still measured. */
  setMuted(muted: boolean): void;
  /** Stop the sound and release what it holds. */
  dispose(): void;
}

/**
 * How many samples the analyser looks at for each measurement. 2048 is about
 * a twentieth of a second, short enough to catch a drum hit and long enough
 * to tell a bass note from the one beside it.
 */
const ANALYSER_SIZE = 2048;

let shared: AudioContext | null = null;

/**
 * The one audio context PASS uses. A browser starts it paused until the user
 * has clicked something, so it is made, and woken, only when a sound is
 * chosen, which is always from a click.
 */
function audioContext(): AudioContext {
  shared ??= new AudioContext();
  void shared.resume();
  return shared;
}

/** The chain every source plays through: an analyser, then a volume. */
interface Chain {
  readonly analyser: AnalyserNode;
  readonly volume: GainNode;
  release(): void;
}

/** Wire a source to an analyser, and on to the speakers if it should be heard. */
function listen(context: AudioContext, source: AudioNode, audible: boolean): Chain {
  const analyser = context.createAnalyser();
  analyser.fftSize = ANALYSER_SIZE;
  // PASS smooths the measurements itself, by the clock, so that an export
  // can smooth them the same way.
  analyser.smoothingTimeConstant = 0;
  const volume = context.createGain();
  source.connect(analyser);
  if (audible) {
    analyser.connect(volume).connect(context.destination);
  }
  return {
    analyser,
    volume,
    release: () => {
      source.disconnect();
      analyser.disconnect();
      volume.disconnect();
    },
  };
}

/** Play the built-in Beat on a loop. */
export async function loadBeat(): Promise<AudioInput> {
  const context = audioContext();
  const source = context.createBufferSource();
  source.buffer = await renderBeat(context.sampleRate);
  source.loop = true;
  const chain = listen(context, source, true);
  source.start();
  return {
    kind: 'beat',
    label: 'Beat',
    analyser: chain.analyser,
    audible: true,
    setMuted: (muted) => {
      chain.volume.gain.value = muted ? 0 : 1;
    },
    dispose: () => {
      source.stop();
      chain.release();
    },
  };
}

/** Play an audio file, or the sound of a video file, on a loop. */
export async function loadAudioFile(file: File): Promise<AudioInput> {
  if (!file.type.startsWith('audio/') && !file.type.startsWith('video/')) {
    throw new Error(`${file.name} is not an audio or video file.`);
  }
  const url = URL.createObjectURL(file);
  const element = new Audio();
  element.loop = true;
  element.src = url;
  const stop = (): void => {
    element.pause();
    element.removeAttribute('src');
    element.load();
    URL.revokeObjectURL(url);
  };
  try {
    await element.play();
  } catch {
    stop();
    throw new Error(`${file.name} could not be played.`);
  }

  const context = audioContext();
  const chain = listen(context, context.createMediaElementSource(element), true);
  return {
    kind: 'file',
    label: file.name,
    analyser: chain.analyser,
    audible: true,
    setMuted: (muted) => {
      chain.volume.gain.value = muted ? 0 : 1;
    },
    dispose: () => {
      stop();
      chain.release();
    },
  };
}

/** Ask for the microphone and listen to it. Rejects if access is refused. */
export async function loadMicrophone(): Promise<AudioInput> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  } catch {
    // The browser's own wording for a refusal reads as a fault.
    throw new Error('The microphone was not shared.');
  }
  const context = audioContext();
  const chain = listen(context, context.createMediaStreamSource(stream), false);
  return {
    kind: 'microphone',
    label: 'Microphone',
    analyser: chain.analyser,
    audible: false,
    setMuted: () => {
      // Never played, so there is nothing to mute.
    },
    dispose: () => {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      chain.release();
    },
  };
}

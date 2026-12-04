import type { Shot, ShotSource, Timeline, TimelineMoment } from '../stack/timeline';
import {
  EMPTY_TIMELINE,
  isPlayable,
  sampleTimeline,
  shotStarts,
  timelineLength,
} from '../stack/timeline';
import { loadMediaFromFiles, loadMediaFromUrl } from './load-media';
import type { MediaInput } from './media-input';

/**
 * The longest step the clock takes in one frame, in seconds. A tab that was
 * hidden comes back as one long frame, and the timeline would jump ahead.
 */
const LONGEST_STEP = 0.1;

/**
 * How far a playing video may drift from the timeline before it is sent
 * back to its moment, in seconds. A video plays by its own clock, and every
 * seek costs a stutter while it finds the frame, so a small drift is left.
 */
const PLAYING_DRIFT = 0.25;

/**
 * How close a held video must be to its moment, in seconds: less than one
 * frame of 30 frames a second, so a paused timeline shows the right frame.
 */
const HELD_DRIFT = 0.02;

/**
 * Keep a video at its moment in a shot. While it should play it plays by its
 * own clock, which is smooth, and is sent back only if it drifts too far;
 * while it is held it is paused and sent to the exact moment, which is what
 * scrubbing and seeking the timeline show. The export runtimes do the same.
 */
function followVideo(video: HTMLVideoElement, seconds: number, playing: boolean): void {
  const { duration } = video;
  // A video shorter than its shot loops, as it does in an input.
  const loops = Number.isFinite(duration) && duration > 0;
  const moment = loops ? seconds % duration : seconds;
  if (playing && video.paused) {
    // A pause before playback begins rejects the promise, and the next
    // frame asks again, so there is nothing to do with the refusal.
    video.play().catch(() => undefined);
  } else if (!playing && !video.paused) {
    video.pause();
  }
  // A seek already under way is let finish; the next frame checks again.
  if (video.seeking) {
    return;
  }
  const apart = Math.abs(video.currentTime - moment);
  // Near the loop point, 0.1 and the end are close, not a whole video apart.
  const drift = loops ? Math.min(apart, duration - apart) : apart;
  if (drift > (playing ? PLAYING_DRIFT : HELD_DRIFT)) {
    video.currentTime = moment;
  }
}

/** What has been loaded for one shot. */
interface ShotMedia {
  /** Names the source the media was loaded from, so a new source loads again. */
  readonly key: string;
  input: MediaInput | null;
  /** Counts loads, so a slow earlier load cannot overwrite a later choice. */
  request: number;
  loading: boolean;
}

/** Names a shot's source, so two shots that show the same thing compare equal. */
function sourceKey(source: ShotSource): string {
  return source.kind === 'sample' ? `sample:${source.url}` : `file:${source.label}`;
}

/**
 * Plays a timeline: loads and owns each shot's media, and keeps the clock.
 * The clock moves only while playing, by the time the render loop says has
 * passed, so it pauses, loops and seeks without touching the time effects
 * animate by.
 *
 * It decides what inputs A and B show and how far the running transition
 * has got. Telling the renderer is left to whoever holds both.
 */
export class TimelinePlayer {
  private timeline: Timeline = EMPTY_TIMELINE;
  /** Whether a layer is in the stack. A transition whose layer is not is a cut. */
  private has: (layerId: string) => boolean = () => false;
  private readonly media = new Map<string, ShotMedia>();
  /** The render loop's time when the clock last moved, or null before it has. */
  private lastSeconds: number | null = null;
  private playing = false;
  private position = 0;
  /** The timeline's length in seconds, worked out when it changes. */
  private length = 0;
  /** When each shot comes into view, in seconds, worked out when the timeline changes. */
  private starts: readonly number[] = [0];
  /** What the timeline shows now. Written in place each frame. */
  readonly moment: TimelineMoment = { a: 0, b: 0, transition: -1, progress: 0 };

  constructor(
    /** Told when a shot's media arrives or fails, so its name can be shown. */
    private readonly onMedia: () => void,
    private readonly onError: (message: string) => void,
  ) {}

  /** Whether the timeline has a shot, and so drives inputs A and B and its keys. */
  get active(): boolean {
    return isPlayable(this.timeline);
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  /** Seconds from the start of the timeline. */
  get time(): number {
    return this.position;
  }

  /** The timeline's length in seconds. */
  get duration(): number {
    return this.length;
  }

  /**
   * Follow a new timeline. Media for a shot that has gone is released, and
   * each sample shot without media starts to load. A shot from a file waits
   * for `loadFiles`.
   */
  setTimeline(timeline: Timeline, has: (layerId: string) => boolean): void {
    this.timeline = timeline;
    this.has = has;
    this.length = timelineLength(timeline, has);
    this.starts = shotStarts(timeline, has);
    for (const [id, media] of this.media) {
      const shot = timeline.shots.find((each) => each.id === id);
      if (!shot || sourceKey(shot.source) !== media.key) {
        media.input?.dispose();
        this.media.delete(id);
      }
    }
    for (const shot of timeline.shots) {
      if (!this.media.has(shot.id) && shot.source.kind === 'sample') {
        this.load(shot, loadMediaFromUrl(shot.source.url, shot.source.label));
      }
    }
    this.position = Math.min(this.position, this.length);
    if (!this.active) {
      this.playing = false;
    }
    this.sample();
  }

  /** Load the files the user chose for a shot. */
  loadFiles(shot: Shot, files: readonly File[]): void {
    this.load(shot, loadMediaFromFiles(files));
  }

  /** The media of the shot at a place in the list, or null while it has none. */
  inputOf(index: number): MediaInput | null {
    const shot = this.timeline.shots[index];
    return (shot && this.media.get(shot.id)?.input) ?? null;
  }

  /** Whether a shot is waiting for its file to be chosen again, as after a reload. */
  isMissing(shot: Shot): boolean {
    const media = this.media.get(shot.id);
    return !media || (media.input === null && !media.loading);
  }

  play(): void {
    if (!this.active) {
      return;
    }
    // Playing from the end starts again from the beginning.
    if (this.position >= this.length) {
      this.position = 0;
    }
    this.playing = true;
  }

  pause(): void {
    this.playing = false;
  }

  /** Go to a moment of the timeline, in seconds from its start. */
  seek(seconds: number): void {
    this.position = Math.min(this.length, Math.max(0, seconds));
    this.sample();
  }

  /**
   * Move the clock by the time since the last frame, if playing, and bring
   * the two shots on show up to date. Called by the render loop with its time.
   */
  update(seconds: number, frameWidth: number, frameHeight: number): void {
    const step =
      this.lastSeconds === null
        ? 0
        : Math.min(Math.max(seconds - this.lastSeconds, 0), LONGEST_STEP);
    this.lastSeconds = seconds;
    if (this.playing) {
      this.position += step;
      if (this.position >= this.length) {
        if (this.timeline.loop && this.length > 0) {
          this.position %= this.length;
        } else {
          this.position = this.length;
          this.playing = false;
        }
      }
    }
    this.sample();
    const { a, b } = this.moment;
    // Text and vector art are drawn at the frame's size, and a sequence
    // picks its frame by the shot's own time, so it follows the timeline.
    this.inputOf(a)?.update?.(this.shotTime(a), frameWidth, frameHeight);
    if (b !== a) {
      this.inputOf(b)?.update?.(this.shotTime(b), frameWidth, frameHeight);
    }
    // A video in a shot on show plays while the timeline does, from the
    // moment its shot comes into view, and holds its frame while it is
    // paused or scrubbed. One that is off screen is paused, to save decoding.
    for (let index = 0; index < this.timeline.shots.length; index += 1) {
      const input = this.inputOf(index);
      if (input?.kind !== 'video' || !(input.element instanceof HTMLVideoElement)) {
        continue;
      }
      if (index === a || index === b) {
        const started = this.position >= (this.starts[index] ?? 0);
        followVideo(input.element, this.shotTime(index), this.playing && started);
      } else if (!input.element.paused) {
        input.element.pause();
      }
    }
  }

  /**
   * How far into a shot the timeline is, in seconds from when the shot came
   * into view, and 0 before it has. A video or sequence in it is at this moment.
   */
  private shotTime(index: number): number {
    return Math.max(0, this.position - (this.starts[index] ?? 0));
  }

  /** Release every shot's media. */
  dispose(): void {
    for (const media of this.media.values()) {
      media.input?.dispose();
    }
    this.media.clear();
  }

  private sample(): void {
    sampleTimeline(this.timeline, this.position, this.has, this.moment);
  }

  /** Load a shot's media, replacing what it had once the new media is in. */
  private load(shot: Shot, pending: Promise<MediaInput>): void {
    const key = sourceKey(shot.source);
    const media = this.media.get(shot.id) ?? { key, input: null, request: 0, loading: false };
    media.request += 1;
    media.loading = true;
    this.media.set(shot.id, media);
    const request = media.request;
    const current = (): boolean => this.media.get(shot.id) === media && media.request === request;
    pending.then(
      (input) => {
        if (!current()) {
          input.dispose();
          return;
        }
        media.loading = false;
        if (input.kind === 'model' || input.kind === 'model-depth') {
          // A model is drawn by a pass made for its input slot, which would
          // be built again at every cut. Shots are pictures.
          input.dispose();
          this.onError(
            'A shot is a picture, a video or an image sequence. 3D models stay in A and B.',
          );
        } else {
          media.input?.dispose();
          media.input = input;
        }
        this.onMedia();
      },
      (error: unknown) => {
        if (current()) {
          media.loading = false;
          this.onError(error instanceof Error ? error.message : 'The shot could not be loaded.');
          this.onMedia();
        }
      },
    );
  }
}

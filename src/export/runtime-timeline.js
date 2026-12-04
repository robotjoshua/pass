/**
 * Plays a PASS timeline: shots shown one after another through inputs A and
 * B, with a transition layer blending each into the next.
 *
 * `timeline` holds each shot's hold, each transition's layer (as a place in
 * the stack's list of layers, or -1 for one that draws nothing), its length
 * in seconds (0 for a cut) and its easing curve, and whether to loop. While
 * shot N holds, it is in A and shot N + 1 waits in B. Transition N then
 * takes its layer's progress from 0 to 1, along the curve, and every other
 * layer is held at 0. The timing and the easing are the same as in PASS,
 * number for number, so the export plays as the preview did.
 *
 * Each of `timeline.tracks` moves one control by its keys: a value at a
 * time, eased toward the next key along that key's curve, and held inside
 * the control's range. `valueOf` gives a track's value at the clock's
 * position, the same as PASS gives it.
 *
 * The clock moves only while playing, by the time `update` is given, so it
 * pauses, loops and seeks without touching the time effects animate by.
 * `followVideo` keeps a shot's video at the clock's moment, so a video
 * pauses, scrubs and loops with the timeline.
 */
function createPassTimeline(timeline) {
  // The longest step the clock takes in one frame, so a page that was in the
  // background does not come back further on.
  const LONGEST_STEP = 0.1;
  // Newton's method refines a guess this many times before bisection takes over.
  const NEWTON_STEPS = 8;
  // How close is close enough when solving a curve for time.
  const EPSILON = 1e-6;

  // Each shot's hold and the transition after it are added together first,
  // as PASS does, so the sum comes out the same to the last digit.
  const length = timeline.holds.reduce(
    (sum, hold, index) => sum + (hold + (timeline.transitions[index]?.length ?? 0)),
    0,
  );
  // When each shot comes into view: 0 for the first, and for each later one
  // the moment the transition before it begins, added up as PASS does.
  const starts = [0];
  let elapsed = 0;
  for (let index = 0; index < timeline.holds.length - 1; index += 1) {
    elapsed += timeline.holds[index];
    starts.push(elapsed);
    elapsed += timeline.transitions[index]?.length ?? 0;
  }
  // How far a playing video may drift from the timeline before it is sent
  // back, in seconds: every seek costs a stutter, so a small drift is left.
  const PLAYING_DRIFT = 0.25;
  // How close a held video must be to its moment: under a frame at 30 a second.
  const HELD_DRIFT = 0.02;

  /** What the timeline shows now: the shots in A and B, and which layer runs how far. */
  const moment = { a: 0, b: 0, layer: -1, progress: 0 };
  let position = 0;
  let playing = true;
  let loop = timeline.loop;
  /** The time `update` was last given, or null before the first. */
  let lastSeconds = null;

  /**
   * Ease a share of time, 0-1, along a cubic Bezier curve [x1, y1, x2, y2]
   * and return the share of progress. The curve gives x (time) and y
   * (progress) for a parameter t, so the t whose x is the time asked for is
   * found first: by Newton's method, which is fast, falling back to
   * bisection, which always finishes.
   */
  function ease(curve, time) {
    const [x1, y1, x2, y2] = curve;
    if (time <= 0 || time >= 1) {
      return time <= 0 ? 0 : 1;
    }
    // The curve's polynomial coefficients for x and y, from the handles.
    const cx = 3 * x1;
    const bx = 3 * (x2 - x1) - cx;
    const ax = 1 - cx - bx;
    const cy = 3 * y1;
    const by = 3 * (y2 - y1) - cy;
    const ay = 1 - cy - by;
    const xAt = (t) => ((ax * t + bx) * t + cx) * t;
    const slopeAt = (t) => (3 * ax * t + 2 * bx) * t + cx;

    let t = time;
    for (let step = 0; step < NEWTON_STEPS; step += 1) {
      const error = xAt(t) - time;
      if (Math.abs(error) < EPSILON) {
        return ((ay * t + by) * t + cy) * t;
      }
      const slope = slopeAt(t);
      if (Math.abs(slope) < EPSILON) {
        break;
      }
      t -= error / slope;
    }
    // x rises from 0 to 1 as t does, so halving the range always closes in.
    let low = 0;
    let high = 1;
    t = time;
    while (high - low > EPSILON) {
      if (xAt(t) < time) {
        low = t;
      } else {
        high = t;
      }
      t = (low + high) / 2;
    }
    return ((ay * t + by) * t + cy) * t;
  }

  /** Work out what the timeline shows at the clock's position. */
  function sample() {
    const last = Math.max(0, timeline.holds.length - 1);
    let start = 0;
    for (let index = 0; index < timeline.holds.length; index += 1) {
      moment.a = index;
      moment.b = Math.min(index + 1, last);
      moment.layer = -1;
      moment.progress = 0;
      start += timeline.holds[index];
      if (position < start) {
        return;
      }
      const transition = timeline.transitions[index];
      if (transition && position < start + transition.length) {
        moment.layer = transition.layer;
        moment.progress = ease(transition.curve, (position - start) / transition.length);
        return;
      }
      start += transition ? transition.length : 0;
    }
    // Past the end: the last shot, alone.
    moment.a = last;
    moment.b = last;
  }

  sample();

  return {
    moment,
    /** The timeline's length in seconds. */
    duration: length,
    get time() {
      return position;
    },
    get playing() {
      return playing;
    },
    play() {
      // Playing from the end starts again from the beginning.
      if (position >= length) {
        position = 0;
      }
      playing = true;
    },
    pause() {
      playing = false;
    },
    /**
     * A control's value at the clock's position: the first key's before it,
     * the last key's after it, and between two keys the way from one to the
     * other, eased by the earlier key's curve, held inside the control's range.
     */
    valueOf(track) {
      const held = (value) => Math.min(track.max, Math.max(track.min, value));
      let previous = null;
      for (const key of track.keys) {
        if (position < key.time) {
          if (!previous) {
            return held(key.value);
          }
          const share = (position - previous.time) / (key.time - previous.time);
          return held(previous.value + (key.value - previous.value) * ease(previous.curve, share));
        }
        previous = key;
      }
      return held(previous ? previous.value : 0);
    },
    /**
     * Keep a shot's video at the timeline's moment; anything else is left
     * alone. Call once a frame for each shot, after `update`. A video on show
     * plays from when its shot comes into view while the timeline plays, by
     * its own clock, and is sent back only if it drifts too far; paused or
     * seeking, it holds the exact frame. One off screen is paused.
     */
    followVideo(index, element) {
      if (!(element instanceof HTMLVideoElement)) {
        return;
      }
      if (index !== moment.a && index !== moment.b) {
        if (!element.paused) {
          element.pause();
        }
        return;
      }
      const start = starts[index] ?? 0;
      const seconds = Math.max(0, position - start);
      const shouldPlay = playing && position >= start;
      const duration = element.duration;
      // A video shorter than its shot loops.
      const loops = Number.isFinite(duration) && duration > 0;
      const target = loops ? seconds % duration : seconds;
      if (shouldPlay && element.paused) {
        // A pause before playback begins refuses the promise; the next
        // frame asks again.
        element.play().catch(() => undefined);
      } else if (!shouldPlay && !element.paused) {
        element.pause();
      }
      // A seek under way is let finish; the next frame checks again.
      if (element.seeking) {
        return;
      }
      const apart = Math.abs(element.currentTime - target);
      // Near the loop point, the start and the end are close, not a video apart.
      const drift = loops ? Math.min(apart, duration - apart) : apart;
      if (drift > (shouldPlay ? PLAYING_DRIFT : HELD_DRIFT)) {
        element.currentTime = target;
      }
    },
    /** Go to a moment of the timeline, in seconds from its start. */
    seek(seconds) {
      position = Math.min(length, Math.max(0, Number(seconds) || 0));
      sample();
    },
    setLoop(value) {
      loop = Boolean(value);
    },
    /** Move the clock by the time since the last call, if playing. Call once a frame. */
    update(seconds) {
      const step =
        lastSeconds === null ? 0 : Math.min(Math.max(seconds - lastSeconds, 0), LONGEST_STEP);
      lastSeconds = seconds;
      if (playing) {
        position += step;
        if (position >= length) {
          if (loop && length > 0) {
            position %= length;
          } else {
            position = length;
            playing = false;
          }
        }
      }
      sample();
    },
  };
}

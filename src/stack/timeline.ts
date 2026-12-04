/**
 * Where a shot's picture comes from. A sample is named by its address and
 * comes back by itself when a stack is opened. A file the user chose lives
 * only as long as the visit, so a saved stack keeps its name and asks for it
 * again.
 */
export type ShotSource =
  | { readonly kind: 'sample'; readonly url: string; readonly label: string }
  | { readonly kind: 'file'; readonly label: string };

/** One picture in the timeline, and how long it holds the screen by itself. */
export interface Shot {
  /** Stable for the life of the shot; names its loaded media. Never shown. */
  readonly id: string;
  readonly source: ShotSource;
  /** Seconds the shot is shown alone, before the transition out of it starts. */
  readonly hold: number;
}

/** The named easing curves, and `custom` for a curve set by hand. */
export type EasingName = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'custom';

/**
 * A cubic Bézier easing curve as CSS writes it, `cubic-bezier(x1, y1, x2,
 * y2)`: the two handles of a curve that runs from (0, 0) to (1, 1), where x
 * is time and y is progress.
 */
export type Curve = readonly [number, number, number, number];

/** Progress that keeps step with time. */
const LINEAR: Curve = [0, 0, 1, 1];

/** The easings menus list, in order, with the curve each one stands for. */
export const EASINGS: readonly {
  readonly id: EasingName;
  readonly label: string;
  readonly curve: Curve;
}[] = [
  { id: 'linear', label: 'Linear', curve: LINEAR },
  { id: 'ease-in', label: 'Ease in', curve: [0.42, 0, 1, 1] },
  { id: 'ease-out', label: 'Ease out', curve: [0, 0, 0.58, 1] },
  { id: 'ease-in-out', label: 'Ease in and out', curve: [0.42, 0, 0.58, 1] },
  { id: 'custom', label: 'Custom curve', curve: [0.25, 0.1, 0.25, 1] },
];

/**
 * How one shot gives way to the next: the transition layer that blends them,
 * over how long and along which curve. A transition with no layer is a cut,
 * which takes no time.
 */
export interface Transition {
  /** The layer whose `uProgress` runs from 0 to 1, or null for a cut. */
  readonly layerId: string | null;
  /** Seconds the transition takes. */
  readonly duration: number;
  readonly easing: EasingName;
  /** The curve a `custom` easing follows. The named ones keep their own. */
  readonly curve: Curve;
}

/**
 * Shots played one after another through inputs A and B. While shot N holds,
 * it is in A and shot N + 1 waits in B. Transition N then takes its layer's
 * progress from 0 to 1, and at 1 shot N + 1 becomes A and the next shot
 * comes into B, which a transition at progress 0 does not show.
 *
 * Keyframes on controls are meant to join this as tracks sampled by the same
 * clock and eased by the same curves.
 */
export interface Timeline {
  readonly shots: readonly Shot[];
  /** One fewer than the shots: transition N leads from shot N to shot N + 1. */
  readonly transitions: readonly Transition[];
  /** Whether playback starts again from the beginning when it reaches the end. */
  readonly loop: boolean;
}

/** What the timeline shows at one moment. Written in place, so a frame allocates nothing. */
export interface TimelineMoment {
  /** The shot in input A, as a place in the list. */
  a: number;
  /** The shot in input B. The last shot has no next one, so it is in both. */
  b: number;
  /** The transition that is running, or -1 while a shot holds. */
  transition: number;
  /** The running transition's progress, eased, 0–1. */
  progress: number;
}

export const EMPTY_TIMELINE: Timeline = { shots: [], transitions: [], loop: true };

/** Limits, steps and starting values of a shot's hold and a transition's duration, in seconds. */
export const HOLD = { min: 0.1, max: 60, step: 0.1, initial: 2 } as const;
export const DURATION = { min: 0.1, max: 10, step: 0.05, initial: 1 } as const;

/** Where a custom curve's handles may go: x is time and must stay in 0–1, y may overshoot. */
export const CURVE_LIMITS = { x: { min: 0, max: 1 }, y: { min: -1, max: 2 } } as const;

/** Whether a timeline has enough shots to play, which is when it takes over inputs A and B. */
export function isPlayable(timeline: Timeline): boolean {
  return timeline.shots.length >= 2;
}

/** The curve a transition follows. */
export function curveOf(transition: Transition): Curve {
  return transition.easing === 'custom'
    ? transition.curve
    : (EASINGS.find((easing) => easing.id === transition.easing)?.curve ?? LINEAR);
}

/**
 * How long a transition takes on the timeline. A cut, or a transition whose
 * layer is not in the stack, `has` says, takes none.
 */
export function transitionLength(
  transition: Transition,
  has: (layerId: string) => boolean,
): number {
  return transition.layerId !== null && has(transition.layerId) ? transition.duration : 0;
}

/** The length of the whole timeline in seconds. */
export function timelineLength(timeline: Timeline, has: (layerId: string) => boolean): number {
  let length = 0;
  timeline.shots.forEach((shot, index) => {
    const transition = timeline.transitions[index];
    length += shot.hold + (transition ? transitionLength(transition, has) : 0);
  });
  return length;
}

/** How many times Newton's method refines a guess before bisection takes over. */
const NEWTON_STEPS = 8;
/** How close is close enough when solving a curve for time, as a share of the transition. */
const EPSILON = 1e-6;

/**
 * Ease a share of time, 0–1, along a cubic Bézier curve and return the
 * share of progress. The curve gives x (time) and y (progress) for a
 * parameter t, so the t whose x is the time asked for is found first, by
 * Newton's method, which is fast, falling back to bisection, which always
 * finishes. The export runtimes do exactly the same.
 */
export function ease(curve: Curve, time: number): number {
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
  const xAt = (t: number): number => ((ax * t + bx) * t + cx) * t;
  const slopeAt = (t: number): number => (3 * ax * t + 2 * bx) * t + cx;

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
  // Newton's method can stall where the curve is flat. x rises from 0 to 1
  // as t does, so halving the range always closes in on the answer.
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

/**
 * Work out what the timeline shows `seconds` from its start and write it into
 * `moment`. Before the start it shows the first shot, after the end the last.
 */
export function sampleTimeline(
  timeline: Timeline,
  seconds: number,
  has: (layerId: string) => boolean,
  moment: TimelineMoment,
): void {
  const last = Math.max(0, timeline.shots.length - 1);
  let start = 0;
  for (let index = 0; index < timeline.shots.length; index += 1) {
    moment.a = index;
    moment.b = Math.min(index + 1, last);
    moment.transition = -1;
    moment.progress = 0;
    start += timeline.shots[index]?.hold ?? 0;
    if (seconds < start) {
      return;
    }
    const transition = timeline.transitions[index];
    const length = transition ? transitionLength(transition, has) : 0;
    if (transition && seconds < start + length) {
      moment.transition = index;
      moment.progress = ease(curveOf(transition), (seconds - start) / length);
      return;
    }
    start += length;
  }
  // Past the end: the last shot, alone.
  moment.a = last;
  moment.b = last;
}

/**
 * Add a shot at the end. From the second shot on, it comes with the
 * transition that leads into it.
 */
export function addShot(timeline: Timeline, shot: Shot, transition: Transition): Timeline {
  return {
    ...timeline,
    shots: [...timeline.shots, shot],
    transitions:
      timeline.shots.length === 0 ? timeline.transitions : [...timeline.transitions, transition],
  };
}

/**
 * Take a shot out, with the transition that led out of it, or for the last
 * shot the one that led into it.
 */
export function removeShot(timeline: Timeline, index: number): Timeline {
  const gap = Math.min(index, timeline.transitions.length - 1);
  return {
    ...timeline,
    shots: timeline.shots.filter((_, at) => at !== index),
    transitions: timeline.transitions.filter((_, at) => at !== gap),
  };
}

/** Swap a shot with its neighbour, one place earlier or later. The transitions stay where they are. */
export function moveShot(timeline: Timeline, index: number, by: -1 | 1): Timeline {
  const other = index + by;
  const shot = timeline.shots[index];
  const neighbour = timeline.shots[other];
  if (!shot || !neighbour) {
    return timeline;
  }
  const shots = [...timeline.shots];
  shots[index] = neighbour;
  shots[other] = shot;
  return { ...timeline, shots };
}

/** Change one shot's source or hold. */
export function changeShot(
  timeline: Timeline,
  index: number,
  change: Partial<Omit<Shot, 'id'>>,
): Timeline {
  return {
    ...timeline,
    shots: timeline.shots.map((shot, at) => (at === index ? { ...shot, ...change } : shot)),
  };
}

/** Change one transition's layer, duration or easing. */
export function changeTransition(
  timeline: Timeline,
  index: number,
  change: Partial<Transition>,
): Timeline {
  return {
    ...timeline,
    transitions: timeline.transitions.map((transition, at) =>
      at === index ? { ...transition, ...change } : transition,
    ),
  };
}

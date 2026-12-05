/** Something that can play on a WebGL context of its own and give it back. */
export interface Playable {
  start(): void;
  stop(): void;
}

/** Decides which of the pieces in view are playing. */
export interface Playback {
  /** A piece has come into view. */
  show(item: Playable): void;
  /** A piece has left the view. */
  hide(item: Playable): void;
  /** Stop every piece while `held`, as while the detail of one is open, and start them again after. */
  hold(held: boolean): void;
}

/**
 * Play the pieces in view, at most `limit` at once, first come first served.
 * A browser keeps only about sixteen WebGL contexts alive and drops the
 * oldest when another is made, so a long page cannot play everything; a
 * piece that is not playing shows its poster instead. A limit of 0 plays
 * nothing, for someone who has asked for less motion.
 */
export function createPlayback(limit: number): Playback {
  // Sets keep the order things were added in, which is the order they came into view.
  const visible = new Set<Playable>();
  const playing = new Set<Playable>();
  let held = false;

  const settle = (): void => {
    const wanted = new Set(held ? [] : [...visible].slice(0, limit));
    for (const item of playing) {
      if (!wanted.has(item)) {
        playing.delete(item);
        item.stop();
      }
    }
    for (const item of wanted) {
      if (!playing.has(item)) {
        playing.add(item);
        item.start();
      }
    }
  };

  return {
    show: (item) => {
      visible.add(item);
      settle();
    },
    hide: (item) => {
      visible.delete(item);
      settle();
    },
    hold: (value) => {
      held = value;
      settle();
    },
  };
}

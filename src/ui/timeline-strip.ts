import { ChevronDown, ChevronLeft, ChevronRight, Pause, Play, Plus, Repeat, Trash } from 'lucide';
import { createScrubber } from '../controls/scrubber';
import type { Sample } from '../media/samples';
import type { Curve, Eased, EasingName, Key, Transition } from '../stack/timeline';
import { CURVE_LIMITS, DURATION, EASINGS, HOLD, KEY_TIME } from '../stack/timeline';
import { el, icon, iconButton } from './dom';
import { chooseFiles } from './file-picker';
import type { MenuItem } from './menu';
import { openMenu } from './menu';
import { markStep } from './pipeline-step';

/** Where a new or changed shot comes from: a sample, or files the user chose. */
export type ShotChoice =
  | { readonly kind: 'sample'; readonly sample: Sample }
  | { readonly kind: 'files'; readonly files: readonly File[] };

/** A shot as the strip shows it. */
export interface ShotView {
  readonly label: string;
  readonly hold: number;
  /** Whether its file has to be chosen again, as after a reload. */
  readonly missing: boolean;
}

/** A transition as the strip shows it. */
export interface TransitionView extends Transition {
  /** The layer's name, or "Cut". */
  readonly name: string;
  /** Seconds it takes on the timeline: its duration, or 0 for a cut. */
  readonly length: number;
}

/** A key on one of the selected layer's sliders, as the strip shows it. */
export interface KeyView extends Key {
  /** The uniform the slider sets. */
  readonly uniform: string;
  /** The slider's label. */
  readonly label: string;
  /** The slider's range and step, which the key's value keeps to. */
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

/** Everything the strip draws, worked out from the stack when it changes. */
export interface TimelineView {
  readonly shots: readonly ShotView[];
  readonly transitions: readonly TransitionView[];
  readonly loop: boolean;
  /** The layers that can play a transition, which are those that read input B. */
  readonly layers: readonly { readonly id: string; readonly name: string }[];
  /** The keys of the selected layer's sliders. */
  readonly keys: readonly KeyView[];
}

/** The playback state the strip reads while it is on show. */
export interface TimelineClock {
  readonly time: number;
  readonly duration: number;
  readonly isPlaying: boolean;
  /** Whether there are enough shots to play. */
  readonly active: boolean;
}

export interface TimelineStripOptions {
  readonly clock: TimelineClock;
  readonly samples: readonly Sample[];
  /** File types offered when choosing a shot's file. */
  readonly fileTypes: string;
  /** Play, or pause while playing. */
  readonly onPlay: () => void;
  readonly onLoop: (loop: boolean) => void;
  readonly onSeek: (seconds: number) => void;
  readonly onAddShot: (choice: ShotChoice) => void;
  readonly onShotSource: (index: number, choice: ShotChoice) => void;
  readonly onHold: (index: number, hold: number) => void;
  readonly onMoveShot: (index: number, by: -1 | 1) => void;
  readonly onRemoveShot: (index: number) => void;
  readonly onTransition: (index: number, change: Partial<Transition>) => void;
  /** Change the key a slider has at a time: its time, value or easing. */
  readonly onKey: (uniform: string, time: number, change: Partial<Key>) => void;
  readonly onRemoveKey: (uniform: string, time: number) => void;
}

export interface TimelineStrip {
  /** Draw the shots and transitions afresh. */
  readonly setTimeline: (view: TimelineView) => void;
  /** Start or stop following the clock, as the strip is shown or hidden. */
  readonly setShown: (shown: boolean) => void;
}

/**
 * What is selected in the track: a shot or a transition, by its place, or a
 * key, by its slider and its time, since its place changes as it is moved.
 */
type Selection =
  | { readonly kind: 'shot' | 'transition'; readonly index: number }
  | { readonly kind: 'key'; readonly uniform: string; readonly time: number }
  | null;

/** A key's time held to its limits and rounded to its step, as a dragged key moves. */
function keyTime(seconds: number): number {
  const stepped = Math.round(seconds / KEY_TIME.step) * KEY_TIME.step;
  return Number(Math.min(KEY_TIME.max, Math.max(KEY_TIME.min, stepped)).toFixed(2));
}

/** A time as minutes, seconds and tenths, such as `0:03.2`. */
function formatTime(seconds: number): string {
  const tenths = Math.floor(Math.max(0, seconds) * 10);
  const minutes = Math.floor(tenths / 600);
  const rest = (tenths % 600) / 10;
  return `${minutes}:${rest.toFixed(1).padStart(4, '0')}`;
}

const formatSeconds = (seconds: number): string => `${seconds.toFixed(2)} s`;
/** A key's value at the precision of its slider's step. */
const formatValue = (step: number) => {
  const [, fraction = ''] = String(step).split('.');
  return (value: number): string => value.toFixed(fraction.length);
};
const formatHandle = (value: number): string => value.toFixed(2);

/** A small caption before a control in the inspector. */
function caption(text: string): HTMLElement {
  return el('span', { class: 'timeline__caption', text });
}

/** A quiet button that shows a value and opens a menu of the others. */
function menuButton(text: string, label: string, items: () => readonly MenuItem[]): HTMLElement {
  const chevron = icon(ChevronDown, 'small');
  chevron.classList.add('row__chevron');
  const button = el(
    'button',
    {
      class: 'menu-button timeline__menu',
      attrs: {
        type: 'button',
        'aria-label': `${label}: ${text}`,
        'aria-haspopup': 'menu',
        'aria-expanded': 'false',
      },
    },
    [el('span', { text }), chevron],
  );
  button.addEventListener('click', () => {
    openMenu(button, items());
  });
  return button;
}

/**
 * The timeline strip under the preview: play, loop and the time on the left,
 * then a track of the shots and the transitions between them, each as wide
 * as the time it takes, with the playhead over them. Pressing on the track
 * moves the playhead there, and dragging scrubs. Under the track sit the
 * settings of whatever was pressed: a shot's picture and hold, a
 * transition's layer, duration and easing, or a key's time, value and
 * easing. The selected layer's keys sit as small marks on the track's lower
 * edge, and are dragged to move them in time.
 *
 * Shots carry the Load step's rule and transitions the Effects step's,
 * because a shot is a picture loaded into an input and a transition is a
 * layer of the stack.
 */
export function createTimelineStrip(
  container: HTMLElement,
  options: TimelineStripOptions,
): TimelineStrip {
  const { clock } = options;
  let view: TimelineView = { shots: [], transitions: [], loop: true, layers: [], keys: [] };
  let selection: Selection = null;
  /**
   * Counts selections made by pressing, so the inspector is built again for
   * another key, but not for the same key moved in time.
   */
  let picked = 0;
  /** The inspector's content is kept while this stays the same, so a scrubber can be dragged. */
  let inspected = '';

  const play = iconButton({ icon: Play, label: 'Play', shortcut: 'K', onClick: options.onPlay });
  const pause = iconButton({ icon: Pause, label: 'Pause', shortcut: 'K', onClick: options.onPlay });
  const loop = iconButton({
    icon: Repeat,
    label: 'Loop',
    onClick: () => {
      options.onLoop(!view.loop);
    },
  });
  const time = el('span', { class: 'timeline__time' });
  const blocks = el('div', { class: 'timeline__blocks' });
  const playhead = el('div', { class: 'timeline__playhead', attrs: { 'aria-hidden': 'true' } });
  const keyMarks = el('div', { class: 'timeline__keys' });
  const track = el('div', { class: 'timeline__track' }, [blocks, keyMarks, playhead]);
  const add = iconButton({
    icon: Plus,
    label: 'Add shot',
    onClick: () => {
      openMenu(add, shotItems(null, options.onAddShot));
    },
  });
  add.setAttribute('aria-haspopup', 'menu');
  add.setAttribute('aria-expanded', 'false');
  const inspector = el('div', { class: 'timeline__inspector' });
  container.append(
    el('div', { class: 'timeline__bar' }, [play, pause, loop, time, track, add]),
    inspector,
  );

  /** The samples, then a file, as menu items; the current one checked. */
  function shotItems(
    current: string | null,
    onChoose: (choice: ShotChoice) => void,
  ): readonly MenuItem[] {
    return [
      ...options.samples.map((sample) => ({
        label: sample.label,
        checked: sample.label === current,
        step: 'load' as const,
        onSelect: () => {
          onChoose({ kind: 'sample', sample });
        },
      })),
      { separator: true },
      {
        label: 'Choose files…',
        onSelect: () => {
          chooseFiles(options.fileTypes, (files) => {
            onChoose({ kind: 'files', files });
          });
        },
      },
    ];
  }

  /** The time each block takes, in order: hold 0, transition 0, hold 1, and so on. */
  const segments = (): { readonly block: Element | null; readonly length: number }[] =>
    view.shots.flatMap((shot, index) => {
      const transition = view.transitions[index];
      const shotBlock = blocks.children[index * 2] ?? null;
      return transition
        ? [
            { block: shotBlock, length: shot.hold },
            { block: blocks.children[index * 2 + 1] ?? null, length: transition.length },
          ]
        : [{ block: shotBlock, length: shot.hold }];
    });

  /** Where a moment of the timeline is across the track, in CSS pixels. */
  const xOf = (seconds: number): number => {
    let start = 0;
    for (const { block, length } of segments()) {
      if (block instanceof HTMLElement && length > 0 && seconds <= start + length) {
        return block.offsetLeft + ((seconds - start) / length) * block.offsetWidth;
      }
      start += length;
    }
    return blocks.offsetWidth;
  };

  /** The moment of the timeline under a point across the track, and the block there. */
  const pick = (x: number): { seconds: number; selection: Selection } => {
    let start = 0;
    let found: { seconds: number; selection: Selection } = { seconds: 0, selection: null };
    segments().forEach(({ block, length }, at) => {
      if (block instanceof HTMLElement && x >= block.offsetLeft) {
        const share = Math.min(1, (x - block.offsetLeft) / Math.max(1, block.offsetWidth));
        found = {
          seconds: start + share * length,
          selection: { kind: at % 2 === 0 ? 'shot' : 'transition', index: Math.floor(at / 2) },
        };
      }
      start += length;
    });
    return found;
  };

  const select = (next: Selection): void => {
    selection = next;
    for (const [index, block] of [...blocks.children].entries()) {
      const kind = index % 2 === 0 ? 'shot' : 'transition';
      const selected =
        next?.kind === kind && 'index' in next && next.index === Math.floor(index / 2);
      block.classList.toggle('is-selected', selected);
      block.setAttribute('aria-pressed', String(selected));
    }
    view.keys.forEach((key, index) => {
      const mark = keyMarks.children[index];
      const selected =
        next?.kind === 'key' && next.uniform === key.uniform && next.time === key.time;
      mark?.classList.toggle('is-selected', selected);
      mark?.setAttribute('aria-pressed', String(selected));
    });
    showInspector();
  };

  /** Select something by pressing it, which shows its settings afresh. */
  const press = (next: Selection): void => {
    picked += 1;
    select(next);
  };

  // Pressing on the track moves the playhead there and selects what is
  // under it; dragging on scrubs.
  const scrubTo = (event: PointerEvent): Selection => {
    const picked = pick(event.clientX - blocks.getBoundingClientRect().left);
    options.onSeek(picked.seconds);
    return picked.selection;
  };
  track.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || view.shots.length === 0) {
      return;
    }
    track.setPointerCapture(event.pointerId);
    const under = scrubTo(event);
    if (under) {
      press(under);
    }
  });
  track.addEventListener('pointermove', (event) => {
    if (track.hasPointerCapture(event.pointerId)) {
      scrubTo(event);
    }
  });

  /** Draw a block for each shot and each transition, as wide as the time it takes. */
  const drawTrack = (): void => {
    blocks.replaceChildren(
      ...view.shots.flatMap((shot, index) => {
        const shotBlock = el('button', {
          class: shot.missing ? 'timeline__block is-missing' : 'timeline__block',
          text: shot.label,
          attrs: { type: 'button', 'aria-label': `Shot ${index + 1}: ${shot.label}` },
        });
        shotBlock.style.flexGrow = String(shot.hold);
        markStep(shotBlock, 'load');
        shotBlock.addEventListener('click', () => {
          press({ kind: 'shot', index });
        });
        const transition = view.transitions[index];
        if (!transition) {
          return [shotBlock];
        }
        const cut = transition.length === 0;
        const transitionBlock = el('button', {
          class: cut ? 'timeline__block timeline__block--cut' : 'timeline__block',
          text: cut ? '' : transition.name,
          attrs: { type: 'button', 'aria-label': `Transition ${index + 1}: ${transition.name}` },
        });
        transitionBlock.style.flexGrow = String(transition.length);
        if (!cut) {
          markStep(transitionBlock, 'effects');
        }
        transitionBlock.addEventListener('click', () => {
          press({ kind: 'transition', index });
        });
        return [shotBlock, transitionBlock];
      }),
    );
    if (view.shots.length === 0) {
      blocks.append(
        el('span', {
          class: 'timeline__empty',
          text: 'Add shots to play them through inputs A and B in turn.',
        }),
      );
    }
  };

  // A key is pressed to select it and dragged to move it in time. The marks
  // are drawn again as the key moves, so the pointer is followed by the
  // row that holds them, which stays.
  /** The selected key, as the view now has it. */
  const selectedKey = (): KeyView | undefined => {
    const current = selection;
    return current?.kind === 'key'
      ? view.keys.find((key) => key.uniform === current.uniform && key.time === current.time)
      : undefined;
  };
  /** Change the selected key, and follow it to its new time. */
  const changeSelectedKey = (change: Partial<Key>): void => {
    const key = selectedKey();
    if (!key) {
      return;
    }
    options.onKey(key.uniform, key.time, change);
    if (change.time !== undefined) {
      select({ kind: 'key', uniform: key.uniform, time: change.time });
    }
  };
  keyMarks.addEventListener('pointerdown', (event) => {
    const mark = event.target instanceof Element ? event.target.closest('.timeline__key') : null;
    const key = mark ? view.keys[[...keyMarks.children].indexOf(mark)] : undefined;
    if (event.button !== 0 || !key) {
      return;
    }
    // The track under it would move the playhead instead.
    event.stopPropagation();
    keyMarks.setPointerCapture(event.pointerId);
    press({ kind: 'key', uniform: key.uniform, time: key.time });
  });
  keyMarks.addEventListener('pointermove', (event) => {
    const key = selectedKey();
    if (!keyMarks.hasPointerCapture(event.pointerId) || !key) {
      return;
    }
    const time = keyTime(pick(event.clientX - blocks.getBoundingClientRect().left).seconds);
    // A key cannot land on another key of the same slider.
    const taken = view.keys.some(
      (other) => other !== key && other.uniform === key.uniform && other.time === time,
    );
    if (time !== key.time && !taken) {
      changeSelectedKey({ time });
    }
  });

  /** Draw a mark for each key, placed later, once the blocks are laid out. */
  const drawKeys = (): void => {
    keyMarks.replaceChildren(
      ...view.keys.map((key) =>
        el('button', {
          class: 'timeline__key',
          attrs: {
            type: 'button',
            'aria-label': `${key.label} key at ${formatSeconds(key.time)}`,
            'data-tooltip': `${key.label}, ${formatSeconds(key.time)}`,
          },
        }),
      ),
    );
    keysPlaced = '';
  };
  /** What the marks were last placed for: the track's width and the keys. */
  let keysPlaced = '';
  const placeKeys = (): void => {
    const signature = `${blocks.offsetWidth}:${keyMarks.children.length}:${view.keys.map((key) => key.time).join()}`;
    if (signature === keysPlaced) {
      return;
    }
    keysPlaced = signature;
    view.keys.forEach((key, index) => {
      const mark = keyMarks.children[index];
      if (mark instanceof HTMLElement) {
        mark.style.translate = `${Math.round(xOf(key.time))}px 0`;
      }
    });
  };

  /** The easing menu, and for a custom curve its four handles, for a transition or a key. */
  const easingControls = (eased: Eased, change: (patch: Partial<Eased>) => void): HTMLElement[] => {
    const easingName = EASINGS.find((easing) => easing.id === eased.easing)?.label ?? '';
    const controls: HTMLElement[] = [
      menuButton(easingName, 'Easing', () =>
        EASINGS.map((easing) => ({
          label: easing.label,
          checked: easing.id === eased.easing,
          onSelect: () => {
            change({ easing: easing.id satisfies EasingName });
          },
        })),
      ),
    ];
    if (eased.easing === 'custom') {
      const names = ['x1', 'y1', 'x2', 'y2'] as const;
      const curve: number[] = [...eased.curve];
      controls.push(
        caption('Curve'),
        ...names.map((name, at) => {
          const limits = at % 2 === 0 ? CURVE_LIMITS.x : CURVE_LIMITS.y;
          const fallback = EASINGS.find((easing) => easing.id === 'custom')?.curve[at] ?? 0;
          return createScrubber({
            label: `Curve ${name}`,
            ...limits,
            step: 0.01,
            value: curve[at] ?? 0,
            defaultValue: fallback,
            format: formatHandle,
            onInput: (value) => {
              curve[at] = value;
              const [x1 = 0, y1 = 0, x2 = 1, y2 = 1] = curve;
              const next: Curve = [x1, y1, x2, y2];
              change({ curve: next });
            },
          });
        }),
      );
    }
    return controls;
  };

  const keyInspector = (key: KeyView): HTMLElement[] => [
    caption(`${key.label} key`),
    caption('Time'),
    createScrubber({
      label: 'Key time',
      ...KEY_TIME,
      value: key.time,
      defaultValue: key.time,
      format: formatSeconds,
      onInput: (value) => {
        const time = keyTime(value);
        const current = selectedKey();
        const taken = view.keys.some(
          (other) => other !== current && other.uniform === key.uniform && other.time === time,
        );
        if (!taken) {
          changeSelectedKey({ time });
        }
      },
    }),
    caption('Value'),
    createScrubber({
      label: `${key.label} value`,
      min: key.min,
      max: key.max,
      step: key.step,
      value: key.value,
      defaultValue: key.value,
      format: formatValue(key.step),
      onInput: (value) => {
        changeSelectedKey({ value });
      },
    }),
    caption('Easing to next'),
    ...easingControls(key, changeSelectedKey),
    el('span', { class: 'timeline__spacer' }),
    iconButton({
      icon: Trash,
      label: 'Remove key',
      onClick: () => {
        const current = selectedKey();
        selection = null;
        if (current) {
          options.onRemoveKey(current.uniform, current.time);
        }
      },
    }),
  ];

  const shotInspector = (index: number): HTMLElement[] => {
    const shot = view.shots[index];
    if (!shot) {
      return [];
    }
    return [
      caption(`Shot ${index + 1}`),
      menuButton(shot.missing ? `Choose ${shot.label} again` : shot.label, 'Picture', () =>
        shotItems(shot.label, (choice) => {
          options.onShotSource(index, choice);
        }),
      ),
      caption('Hold'),
      createScrubber({
        label: 'Hold',
        ...HOLD,
        value: shot.hold,
        defaultValue: HOLD.initial,
        format: formatSeconds,
        onInput: (hold) => {
          options.onHold(index, hold);
        },
      }),
      el('span', { class: 'timeline__spacer' }),
      Object.assign(
        iconButton({
          icon: ChevronLeft,
          label: 'Move earlier',
          onClick: () => {
            options.onMoveShot(index, -1);
            press({ kind: 'shot', index: index - 1 });
          },
        }),
        { disabled: index === 0 },
      ),
      Object.assign(
        iconButton({
          icon: ChevronRight,
          label: 'Move later',
          onClick: () => {
            options.onMoveShot(index, 1);
            press({ kind: 'shot', index: index + 1 });
          },
        }),
        { disabled: index === view.shots.length - 1 },
      ),
      iconButton({
        icon: Trash,
        label: 'Remove shot',
        onClick: () => {
          selection = null;
          options.onRemoveShot(index);
        },
      }),
    ];
  };

  const transitionInspector = (index: number): HTMLElement[] => {
    const transition = view.transitions[index];
    if (!transition) {
      return [];
    }
    const change = (patch: Partial<Transition>): void => {
      options.onTransition(index, patch);
    };
    const controls: HTMLElement[] = [
      caption(`Transition ${index + 1}`),
      menuButton(transition.name, 'Layer', () => [
        ...view.layers.map((layer) => ({
          label: layer.name,
          checked: layer.id === transition.layerId,
          step: 'effects' as const,
          onSelect: () => {
            change({ layerId: layer.id });
          },
        })),
        ...(view.layers.length > 0 ? [{ separator: true } as const] : []),
        {
          label: 'Cut',
          checked: transition.layerId === null,
          onSelect: () => {
            change({ layerId: null });
          },
        },
      ]),
    ];
    if (transition.length === 0) {
      controls.push(
        caption(
          view.layers.length === 0
            ? 'A cut. Add a transition from the library to blend the two shots.'
            : 'A cut.',
        ),
      );
      return controls;
    }
    controls.push(
      caption('Duration'),
      createScrubber({
        label: 'Duration',
        ...DURATION,
        value: transition.duration,
        defaultValue: DURATION.initial,
        format: formatSeconds,
        onInput: (duration) => {
          change({ duration });
        },
      }),
      caption('Easing'),
      ...easingControls(transition, change),
    );
    return controls;
  };

  /**
   * Fill the row under the track for the selection. It is left alone while
   * what it would show is the same, so a scrubber in it keeps its drag.
   */
  function showInspector(): void {
    const shots = view.shots.length;
    const index = selection && 'index' in selection ? selection.index : -1;
    const shot = selection?.kind === 'shot' ? view.shots[index] : undefined;
    const transition = selection?.kind === 'transition' ? view.transitions[index] : undefined;
    const key = selectedKey();
    // A key's time and value are left out, so its scrubbers keep their drag.
    const signature = JSON.stringify([
      key ? ['key', key.uniform, picked] : selection,
      shots,
      shot && [shot.label, shot.missing],
      transition && [transition.name, transition.length === 0, transition.easing],
      key && [key.easing, key.min, key.max],
      view.layers,
    ]);
    if (signature === inspected) {
      return;
    }
    inspected = signature;
    if (shot) {
      inspector.replaceChildren(...shotInspector(index));
    } else if (transition) {
      inspector.replaceChildren(...transitionInspector(index));
    } else if (key) {
      inspector.replaceChildren(...keyInspector(key));
    } else {
      inspector.replaceChildren(
        caption(
          shots === 0
            ? 'Shots play through inputs A and B, and each transition layer blends one into the next.'
            : shots === 1
              ? 'Add a second shot to play a transition, or animate a control under Keys.'
              : 'Select a shot, a transition or a key on the track.',
        ),
      );
    }
  }

  // The time, the playhead and the play button follow the clock in frames of
  // their own while the strip is on show, apart from the render loop, which
  // never touches the page. Each is written only when it has changed.
  let frame = 0;
  let shownTime = '';
  let shownX = Number.NaN;
  let shownPlaying: boolean | null = null;
  const follow = (): void => {
    const text = clock.active
      ? `${formatTime(clock.time)} / ${formatTime(clock.duration)}`
      : formatTime(0);
    if (text !== shownTime) {
      shownTime = text;
      time.textContent = text;
    }
    const x = clock.active ? Math.round(xOf(clock.time)) : 0;
    if (x !== shownX) {
      shownX = x;
      playhead.style.transform = `translateX(${x}px)`;
    }
    placeKeys();
    if (clock.isPlaying !== shownPlaying) {
      shownPlaying = clock.isPlaying;
      play.hidden = clock.isPlaying;
      pause.hidden = !clock.isPlaying;
    }
    frame = requestAnimationFrame(follow);
  };

  drawTrack();
  showInspector();
  return {
    setTimeline: (next) => {
      view = next;
      const gone =
        selection?.kind === 'key'
          ? !selectedKey()
          : selection &&
            selection.index >= (selection.kind === 'shot' ? next.shots : next.transitions).length;
      if (gone) {
        selection = null;
      }
      loop.setAttribute('aria-pressed', String(next.loop));
      play.disabled = next.shots.length === 0;
      playhead.hidden = next.shots.length === 0;
      keyMarks.hidden = next.shots.length === 0;
      drawTrack();
      drawKeys();
      // The blocks were made anew, so the selection is marked on them again.
      select(selection);
      shownX = Number.NaN;
    },
    setShown: (shown) => {
      cancelAnimationFrame(frame);
      frame = shown ? requestAnimationFrame(follow) : 0;
    },
  };
}

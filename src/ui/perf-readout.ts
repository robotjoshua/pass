import type { ReadoutMode } from '../perf/perf-settings';
import type { FrameCost } from '../renderer/renderer';
import { el } from './dom';

/** What the readout shows at one moment. */
export interface ReadoutStats {
  readonly framesPerSecond: number;
  /** The time from one frame to the next, in milliseconds. */
  readonly frameTime: number;
  /** The size of the rendered frame in real pixels. */
  readonly width: number;
  readonly height: number;
  readonly cost: FrameCost;
  /** The display name of a layer. */
  readonly nameOf: (layerId: string) => string;
}

export interface PerfReadout {
  readonly element: HTMLElement;
  setMode(mode: ReadoutMode): void;
  show(stats: ReadoutStats): void;
}

/** Stands in for a figure that has not been measured. */
const UNKNOWN = '–';

function formatGpuTime(milliseconds: number | null): string {
  return milliseconds === null ? UNKNOWN : `${milliseconds.toFixed(2)} ms`;
}

/**
 * The performance figures in the corner of the preview. The first line is the
 * frame as a whole: how often it is drawn, how long each one lasts and, where
 * the browser can time it, how much of that the GPU spends on the effects. The
 * `passes` mode adds how much there is to draw and the GPU time of each layer.
 */
export function createPerfReadout(): PerfReadout {
  const rate = el('span');
  const frame = el('span');
  const gpu = el('span');
  const load = el('div', { class: 'readout__line' });
  const passes = el('div', { class: 'readout__passes' });
  const element = el(
    'div',
    { class: 'readout', attrs: { role: 'group', 'aria-label': 'Performance' } },
    [el('div', { class: 'readout__line' }, [rate, frame, gpu]), load, passes],
  );
  let mode: ReadoutMode = 'frame';
  /** The layers the list has a row for, and the place each one's time is written. */
  let listed = '';
  let times: HTMLElement[] = [];

  return {
    element,
    setMode: (next) => {
      mode = next;
      element.hidden = mode === 'off';
      load.hidden = mode !== 'passes';
      passes.hidden = mode !== 'passes';
    },
    show: ({ framesPerSecond, frameTime, width, height, cost, nameOf }) => {
      // Both are zero until two frames have been drawn.
      const running = frameTime > 0;
      rate.textContent = running ? `${Math.round(framesPerSecond)} fps` : UNKNOWN;
      frame.textContent = running ? `${frameTime.toFixed(1)} ms` : UNKNOWN;

      gpu.hidden = !cost.timed;
      gpu.textContent = `GPU ${formatGpuTime(cost.milliseconds)}`;
      if (mode !== 'passes') {
        return;
      }

      // The pixels shaded each frame: the frame's pixels times how many
      // frames' worth the draws fill between them. Most draws fill the whole
      // frame; the levels of a pyramid effect fill a fraction of it.
      const megapixels = (cost.coverage * width * height) / 1e6;
      load.textContent = `${cost.draws} draws · ${megapixels.toFixed(1)} MP`;
      if (!cost.timed) {
        passes.textContent = 'This browser does not report GPU time.';
        return;
      }
      // The rows are built again only when the layers or their names change.
      // Between those times only the figures are rewritten.
      const listing = cost.passes.map((pass) => `${pass.layerId} ${nameOf(pass.layerId)}`).join();
      if (listing !== listed) {
        listed = listing;
        times = cost.passes.map(() => el('span', { class: 'readout__value' }));
        passes.replaceChildren(
          ...cost.passes.flatMap((pass, index) => [
            el('span', { text: nameOf(pass.layerId) }),
            times[index] ?? '',
          ]),
        );
      }
      cost.passes.forEach((pass, index) => {
        const time = times[index];
        if (time) {
          time.textContent = formatGpuTime(pass.milliseconds);
        }
      });
    },
  };
}

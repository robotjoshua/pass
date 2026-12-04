/** Media that ships with PASS, for trying effects without your own. */
export interface Sample {
  readonly label: string;
  readonly url: string;
}

export const SAMPLES: readonly Sample[] = [
  { label: 'Chart', url: '/samples/chart.svg' },
  { label: 'Shapes', url: '/samples/shapes.svg' },
  { label: 'Wordmark', url: '/samples/wordmark.svg' },
  { label: 'Landscape', url: '/samples/landscape.svg' },
];

/** 3D models that ship with PASS. */
export const MODEL_SAMPLES: readonly Sample[] = [
  { label: 'Knot', url: '/samples/knot.glb' },
  { label: 'Gyro', url: '/samples/gyro.glb' },
  { label: 'Anemone', url: '/samples/anemone.glb' },
];

/** Depth maps that ship with PASS. Each matches the sample it is named after. */
export const DEPTH_SAMPLES: readonly Sample[] = [
  { label: 'Landscape depth', url: '/samples/landscape-depth.svg' },
];

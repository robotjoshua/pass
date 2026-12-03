/** A picture that ships with PASS, for trying effects without your own media. */
export interface Sample {
  readonly label: string;
  readonly url: string;
}

export const SAMPLES: readonly Sample[] = [
  { label: 'Chart', url: '/samples/chart.svg' },
  { label: 'Shapes', url: '/samples/shapes.svg' },
  { label: 'Wordmark', url: '/samples/wordmark.svg' },
];

import type { Vec3 } from '../renderer/uniforms';

const HEX_COLOR = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;

/** The largest value of one colour channel in a hex colour. */
const CHANNEL_MAX = 255;

/** Read a `#rrggbb` colour as three 0–1 channels, or null if it is not one. */
export function parseHexColor(text: string): Vec3 | null {
  const match = HEX_COLOR.exec(text);
  if (!match) {
    return null;
  }
  const [, red = '', green = '', blue = ''] = match;
  return [
    Number.parseInt(red, 16) / CHANNEL_MAX,
    Number.parseInt(green, 16) / CHANNEL_MAX,
    Number.parseInt(blue, 16) / CHANNEL_MAX,
  ];
}

/** Write three 0–1 channels as a `#rrggbb` colour. */
export function formatHexColor(color: Vec3): string {
  const channels = color.map((channel) =>
    Math.round(Math.min(1, Math.max(0, channel)) * CHANNEL_MAX)
      .toString(16)
      .padStart(2, '0'),
  );
  return `#${channels.join('')}`;
}

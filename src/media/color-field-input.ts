import { parseHexColor } from '../controls/hex-color';
import type { ColorFieldInput, ColorFieldSettings } from './media-input';

/** The colour field a new one starts with, and the values a double-click returns to. */
export const DEFAULT_COLOR_FIELD: ColorFieldSettings = {
  style: 'solid',
  from: '#1f4e8c',
  to: '#f2c14e',
  angle: 90,
};

/** The frame size assumed until the first frame says otherwise. */
const START_WIDTH = 1280;
const START_HEIGHT = 720;

/**
 * How many colours a gradient is worked out at. The canvas blends in screen
 * values between them, which strays from an OKLab blend by far less than
 * one level at this many.
 */
const STOPS = 32;

type Rgb = readonly [number, number, number];

/** A screen value, 0-1, as an amount of light: the sRGB curve undone. */
function toLight(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/** An amount of light as a screen value, 0-1: the sRGB curve applied. */
function toScreen(light: number): number {
  const value = light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055;
  return Math.min(1, Math.max(0, value));
}

/**
 * A screen colour in OKLab, where equal steps look equal: lightness first,
 * then how green-red and how blue-yellow it is. The numbers are Björn
 * Ottosson's, the same as in `color.glsl`.
 */
function toOklab([red, green, blue]: Rgb): Rgb {
  const r = toLight(red);
  const g = toLight(green);
  const b = toLight(blue);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** An OKLab colour back on the screen, held inside what the screen can show. */
function fromOklab([lightness, a, b]: Rgb): Rgb {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    toScreen(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    toScreen(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    toScreen(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/** A colour the canvas understands. */
function cssColor([red, green, blue]: Rgb): string {
  const channel = (value: number): string => String(Math.round(value * 255));
  return `rgb(${channel(red)} ${channel(green)} ${channel(blue)})`;
}

/**
 * A flat colour or a gradient as a picture source. It is drawn on a canvas
 * the size of the frame, again only when a setting or the frame size
 * changes, so a still field costs nothing from frame to frame. A gradient
 * blends its two colours in OKLab, so its middle does not turn dull.
 */
export function createColorFieldInput(initial: ColorFieldSettings): ColorFieldInput {
  const canvas = document.createElement('canvas');
  canvas.width = START_WIDTH;
  canvas.height = START_HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('This browser could not make a canvas for the colour field.');
  }
  let settings = initial;
  let revision = 0;

  const draw = (): void => {
    const { width, height } = canvas;
    const from = parseHexColor(settings.from) ?? [0, 0, 0];
    if (settings.style === 'solid') {
      context.fillStyle = cssColor(from);
      context.fillRect(0, 0, width, height);
      revision += 1;
      return;
    }

    const middleX = width / 2;
    const middleY = height / 2;
    let gradient: CanvasGradient;
    if (settings.style === 'linear') {
      // The canvas counts y downward, so the angle's y is turned over to
      // count it upward, as the frame's own coordinates do.
      const radians = (settings.angle * Math.PI) / 180;
      const dx = Math.cos(radians);
      const dy = -Math.sin(radians);
      // Half the gradient's length: far enough that the line through the
      // middle reaches the corners at its two ends, so they are exactly the
      // start and end colours, whatever the angle and the frame's shape.
      const reach = Math.abs(middleX * dx) + Math.abs(middleY * dy);
      gradient = context.createLinearGradient(
        middleX - dx * reach,
        middleY - dy * reach,
        middleX + dx * reach,
        middleY + dy * reach,
      );
    } else {
      // From the middle of the frame out to its corners.
      gradient = context.createRadialGradient(
        middleX,
        middleY,
        0,
        middleX,
        middleY,
        Math.hypot(middleX, middleY),
      );
    }

    // Blend in OKLab, at enough points that the canvas's own blend between
    // them cannot be told apart from it. The two ends are the colours as
    // picked, since the trip to OKLab and back can land a level off.
    const to = parseHexColor(settings.to) ?? [0, 0, 0];
    const start = toOklab(from);
    const end = toOklab(to);
    gradient.addColorStop(0, cssColor(from));
    for (let index = 1; index < STOPS; index += 1) {
      const t = index / STOPS;
      const mixed: Rgb = [
        start[0] + (end[0] - start[0]) * t,
        start[1] + (end[1] - start[1]) * t,
        start[2] + (end[2] - start[2]) * t,
      ];
      gradient.addColorStop(t, cssColor(fromOklab(mixed)));
    }
    gradient.addColorStop(1, cssColor(to));
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
    revision += 1;
  };
  draw();

  return {
    kind: 'color-field',
    label: 'Colour field',
    element: canvas,
    dynamic: false,
    get settings() {
      return settings;
    },
    setSettings: (next) => {
      settings = next;
      draw();
    },
    get revision() {
      return revision;
    },
    get width() {
      return canvas.width;
    },
    get height() {
      return canvas.height;
    },
    update: (_seconds, frameWidth, frameHeight) => {
      if (frameWidth !== canvas.width || frameHeight !== canvas.height) {
        canvas.width = frameWidth;
        canvas.height = frameHeight;
        draw();
      }
    },
    dispose: () => {
      // The canvas holds nothing the garbage collector cannot take back.
    },
  };
}

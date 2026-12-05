import type { TextInput, TextSettings } from './media-input';

/** A font the text input can be set in. */
export interface TextFont {
  readonly label: string;
  /** The CSS `font-family` value that selects it. */
  readonly family: string;
  /** The file it was loaded from, or null for a font PASS ships with. */
  readonly file: File | null;
}

/** The fonts PASS ships with, followed by any the user has loaded. */
const fonts: TextFont[] = [
  { label: 'Inter', family: "'Inter Variable', sans-serif", file: null },
  { label: 'JetBrains Mono', family: "'JetBrains Mono Variable', monospace", file: null },
  { label: 'Serif', family: "Georgia, 'Times New Roman', serif", file: null },
];

/** Every font on offer, in menu order. */
export function textFonts(): readonly TextFont[] {
  return fonts;
}

/**
 * Load a font file (TTF, OTF, WOFF or WOFF2) the user picked and add it to
 * the list. Rejects if the file is not a font the browser can read.
 */
export async function loadFontFile(file: File): Promise<TextFont> {
  const label = file.name.replace(/\.[^.]+$/, '');
  // A family name of PASS's own, so it cannot collide with a font installed
  // on the machine under the same name.
  const name = `PASS Font ${String(fonts.length)}`;
  const face = new FontFace(name, await file.arrayBuffer());
  await face.load();
  document.fonts.add(face);
  const font = { label, family: `'${name}'`, file };
  fonts.push(font);
  return font;
}

/** The file a font family was loaded from, or null for one PASS ships with or does not know. */
export function fontFile(family: string): File | null {
  return fonts.find((font) => font.family === family)?.file ?? null;
}

/** The text a new text input starts with. */
export const DEFAULT_TEXT: TextSettings = {
  text: 'PASS',
  family: "'Inter Variable', sans-serif",
  weight: 600,
  size: 0.3,
  tracking: 0.04,
  leading: 1.1,
  align: 'center',
  color: '#ffffff',
  background: '#000000',
};

/** The frame size assumed until the first frame says otherwise. */
const START_WIDTH = 1280;
const START_HEIGHT = 720;

/** The gap kept between the text and the left and right edges of the frame. */
const MARGIN = 0.06;

/**
 * Text as a picture source. The letters are drawn with the browser's own
 * text engine onto a canvas the size of the frame, so they are sharp at any
 * size, and the canvas is redrawn only when the text, its settings or the
 * frame size change.
 */
export function createTextInput(initial: TextSettings): TextInput {
  const canvas = document.createElement('canvas');
  canvas.width = START_WIDTH;
  canvas.height = START_HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('This browser could not make a canvas for the text.');
  }
  let settings = initial;
  let revision = 0;
  let disposed = false;

  /**
   * Draw the text. `awaitFont` is false for the second attempt after a font
   * was asked for, so a font that cannot be had is not asked for forever.
   */
  const draw = (awaitFont: boolean): void => {
    const { width, height } = canvas;
    const lines = settings.text.split('\n');

    // Set the letter size and tracking on the canvas, and return the font.
    const setType = (letterSize: number): string => {
      const font = `${String(settings.weight)} ${String(letterSize)}px ${settings.family}`;
      context.font = font;
      context.letterSpacing = `${String(settings.tracking * letterSize)}px`;
      return font;
    };

    // Size is the height of the letters as a share of the frame's height. A
    // line too long for the frame at that size shrinks all of the text until
    // it fits between the margins, so a title never runs off the picture.
    let letterSize = settings.size * height;
    setType(letterSize);
    const widest = Math.max(...lines.map((line) => context.measureText(line).width));
    const room = (1 - 2 * MARGIN) * width;
    if (widest > room) {
      letterSize *= room / widest;
    }
    const font = setType(letterSize);
    const spacing = settings.tracking * letterSize;

    context.fillStyle = settings.background;
    context.fillRect(0, 0, width, height);

    context.fillStyle = settings.color;
    context.textAlign = settings.align;
    context.textBaseline = 'middle';

    // Where each line is anchored across the frame. Tracking adds a space
    // after the last letter too, which would push centred text off centre by
    // half of it, so that half is taken back.
    const anchors = {
      left: MARGIN * width,
      center: width / 2 + spacing / 2,
      right: (1 - MARGIN) * width + spacing,
    };
    const x = anchors[settings.align];

    // Stack the lines around the middle of the frame.
    const pitch = settings.leading * letterSize;
    const top = height / 2 - ((lines.length - 1) * pitch) / 2;
    lines.forEach((line, index) => {
      context.fillText(line, x, top + index * pitch);
    });
    revision += 1;

    // A font that has not been used on the page yet is not loaded, and the
    // browser draws a stand-in. Ask for it, and draw again when it arrives.
    if (awaitFont && !document.fonts.check(font, settings.text)) {
      const requested = settings;
      void document.fonts.load(font, settings.text).then(() => {
        if (!disposed && settings === requested) {
          draw(false);
        }
      });
    }
  };
  draw(true);

  return {
    kind: 'text',
    label: 'Text',
    element: canvas,
    dynamic: false,
    get settings() {
      return settings;
    },
    setSettings: (next) => {
      settings = next;
      draw(true);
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
        draw(true);
      }
    },
    dispose: () => {
      disposed = true;
    },
  };
}

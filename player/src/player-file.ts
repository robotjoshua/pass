import { PLAYER_FORMAT, PLAYER_VERSION } from './player-format';
import type { ControlType, PlayerControl, PlayerFile } from './types';

const CONTROL_TYPES: readonly ControlType[] = ['float', 'int', 'bool', 'vec2', 'vec3'];

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A picture's URL, or null for none. Anything else is a broken file. */
function readUrl(value: unknown, what: string): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new Error(`The Player file's ${what} is not a picture's address.`);
  }
  return value;
}

function readControl(attribute: string, value: unknown): PlayerControl {
  const type = isRecord(value) ? CONTROL_TYPES.find((each) => each === value.type) : undefined;
  const start = isRecord(value) ? value.value : undefined;
  const isValue =
    typeof start === 'number' ||
    typeof start === 'boolean' ||
    (Array.isArray(start) && start.every((part) => typeof part === 'number'));
  if (!isRecord(value) || typeof value.key !== 'string' || !type || !isValue) {
    throw new Error(`The Player file's control "${attribute}" cannot be read.`);
  }
  return { key: value.key, type, value: Array.isArray(start) ? [...start] : start };
}

/**
 * Check that a parsed JSON value is a Player file this package can play, and
 * return it. Throws an error that says what is wrong with it otherwise.
 */
export function readPlayerFile(value: unknown): PlayerFile {
  if (!isRecord(value) || value.format !== PLAYER_FORMAT) {
    throw new Error('This is not a PASS Player file.');
  }
  const { version } = value;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new Error('This Player file does not say which version it is.');
  }
  if (version > PLAYER_VERSION) {
    throw new Error(
      `This Player file is version ${version}, and this player reads up to version ${PLAYER_VERSION}. Update the player.`,
    );
  }
  const { stack, media, shots, controls, poster } = value;
  if (
    !isRecord(stack) ||
    typeof stack.progress !== 'number' ||
    !Array.isArray(stack.layers) ||
    !Array.isArray(stack.steps)
  ) {
    throw new Error("The Player file's stack cannot be read.");
  }
  const pictures = isRecord(media) ? media : {};
  const shotList: readonly unknown[] = Array.isArray(shots) ? shots : [];
  const table = isRecord(controls) ? controls : {};
  return {
    format: PLAYER_FORMAT,
    version,
    stack: { ...stack, progress: stack.progress },
    media: {
      a: readUrl(pictures.a, 'picture for input A'),
      b: readUrl(pictures.b, 'picture for input B'),
      depth: readUrl(pictures.depth, 'depth map'),
    },
    shots: shotList.map((shot, index) => readUrl(shot, `shot ${index + 1}`)),
    controls: Object.fromEntries(
      Object.entries(table).map(([attribute, control]) => [
        attribute,
        readControl(attribute, control),
      ]),
    ),
    poster: readUrl(poster, 'poster'),
  };
}

/** Fetch a Player file from a URL and check it. Rejects with a message that says what went wrong. */
export async function fetchPlayerFile(url: string): Promise<PlayerFile> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not load ${url}: the server answered ${response.status}.`);
  }
  const value: unknown = await response.json();
  return readPlayerFile(value);
}

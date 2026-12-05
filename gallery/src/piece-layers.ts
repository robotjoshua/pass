import type { PlayerFile } from '../../player/src/pass-player';

/** One layer of a piece as the gallery shows it: its name and the shader the GPU runs. */
export interface PieceLayer {
  readonly name: string;
  /** The shader exactly as PASS sends it to the GPU, prelude included. */
  readonly shader: string;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

/**
 * The layers of a Player file's stack, in the order they run. The Player
 * reads the stack as it plays it and gives the page only its progress, so
 * the gallery reads the names and shaders here, skipping anything that is
 * not a layer it can show.
 */
export function layersOf(file: PlayerFile): readonly PieceLayer[] {
  const { layers } = file.stack;
  if (!Array.isArray(layers)) {
    return [];
  }
  const list: readonly unknown[] = layers;
  return list.flatMap((layer) =>
    isRecord(layer) && typeof layer.name === 'string' && typeof layer.shader === 'string'
      ? [{ name: layer.name, shader: layer.shader }]
      : [],
  );
}

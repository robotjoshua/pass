import { PLAYER_FILE_SUFFIX, PLAYER_FORMAT, PLAYER_VERSION } from '../../player/src/player-format';
import { controlAttributes, controlTable } from './control-attributes';
import type { ExportModel } from './export-model';
import type { ExportFile } from './export-text';
import type { ExportMedia } from './web-page';

/**
 * Export a stack as a Player file: the stack as the other exports carry it,
 * every shader exactly as PASS sends it to the GPU, with its pictures and
 * the attribute each control is set by. The PASS Player package in
 * `player/` plays it as it is. `poster` is a still of the preview, which a
 * page can show where the stack is not playing.
 */
export function exportPlayerFile(
  model: ExportModel,
  media: ExportMedia,
  poster: string | null,
): ExportFile {
  const file = {
    format: PLAYER_FORMAT,
    version: PLAYER_VERSION,
    stack: model,
    media: { a: media.a, b: media.b, depth: media.depth },
    shots: media.shots,
    controls: controlTable(controlAttributes(model)),
    poster,
  };
  return {
    name: `effect${PLAYER_FILE_SUFFIX}`,
    type: 'application/json',
    // Laid out with indents, so the shaders inside can be read.
    text: `${JSON.stringify(file, null, 2)}\n`,
  };
}

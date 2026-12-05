import type { AudioSettings } from '../media/audio-bands';
import type { DepthWhite, FitMode, InputSlot, MediaInput } from '../media/media-input';
import type { Quality } from '../renderer/prelude';
import type { InputPixels } from '../renderer/renderer';
import type { Layer, StackDocument } from '../stack/layer';
import { buildExportModel } from './export-model';
import type { ExportFile } from './export-text';
import { exportGlsl } from './glsl';
import { snapshotMedia, snapshotPixels } from './media-snapshot';
import { exportPlayerFile } from './player-file';
import { exportThreeModule } from './three-module';
import { exportWebComponent } from './web-component';
import type { ExportMedia } from './web-page';
import { exportWebPage } from './web-page';

const SLOTS: readonly InputSlot[] = ['a', 'b', 'depth'];

/** The kinds of code PASS writes. */
export type CodeFormat = 'page' | 'component' | 'player' | 'three' | 'glsl';

/** Everything an export is made from, as the preview has it now. */
export interface ExportSource {
  readonly stack: StackDocument;
  /** The layer whose shader the GLSL export writes. */
  readonly layer: Layer | null;
  readonly quality: Quality;
  /** The preview's transition progress, which the export starts from. */
  readonly progress: number;
  readonly fit: Readonly<Record<InputSlot, FitMode>>;
  readonly depthWhite: DepthWhite;
  /** How the preview measures its sound, which the export does the same way. */
  readonly audio: AudioSettings;
  readonly media: Readonly<Record<InputSlot, MediaInput | null>>;
  /** The media of each of the timeline's shots, in order, or null where a shot has none. */
  readonly shots: readonly (MediaInput | null)[];
  /**
   * Reads back the picture the renderer has for a slot. A 3D model is drawn
   * on the GPU and has no picture of its own, so this is where its still
   * comes from.
   */
  readonly readInput: (slot: InputSlot) => InputPixels | null;
  /** The frame the preview shows, as an image's data URL, for a Player file's poster. */
  readonly readFrame: () => string | null;
}

/**
 * Write the stack as code in one format. The caller checks first that every
 * layer compiles, and that a layer is given for GLSL.
 */
export function exportCode(format: CodeFormat, source: ExportSource): ExportFile {
  if (format === 'glsl') {
    if (!source.layer) {
      throw new Error('Select a layer to export its shader.');
    }
    return exportGlsl(source.layer, source.quality);
  }
  // A model's still is already the size and shape of the frame, so it is
  // never fitted a second time by whatever its slot was last set to.
  const drawn = (slot: InputSlot): boolean => {
    const kind = source.media[slot]?.kind;
    return kind === 'model' || kind === 'model-depth';
  };
  const fit: Record<InputSlot, FitMode> = { ...source.fit };
  for (const slot of SLOTS) {
    if (drawn(slot)) {
      fit[slot] = 'fill';
    }
  }
  // A model's depth map is always drawn with far things white.
  const depthWhite = drawn('depth') ? 'far' : source.depthWhite;
  const model = buildExportModel(source.stack, { ...source, fit, depthWhite });
  if (format === 'three') {
    // A three.js project brings its own textures, so no pictures go with it.
    return exportThreeModule(model);
  }
  // Only the pictures the stack reads travel with it. Input B falls back to
  // input A when it is empty, so then A is needed in its place.
  const snapshot = (slot: InputSlot): string | null => {
    const input = source.media[slot];
    return input?.kind === 'model' || input?.kind === 'model-depth'
      ? snapshotPixels(source.readInput(slot))
      : snapshotMedia(input);
  };
  // A timeline puts its shots into A and B, so then they carry no pictures
  // of their own.
  const timed = model.timeline !== null;
  const b = model.reads.b && !timed ? snapshot('b') : null;
  const needsA = !timed && (model.reads.a || (model.reads.b && b === null));
  const media: ExportMedia = {
    a: needsA ? snapshot('a') : null,
    b,
    depth: model.reads.depth ? snapshot('depth') : null,
    shots: timed
      ? source.shots.map((input) =>
          input && input.kind !== 'model' && input.kind !== 'model-depth'
            ? snapshotMedia(input)
            : null,
        )
      : [],
  };
  switch (format) {
    case 'page':
      return exportWebPage(model, media);
    case 'component':
      return exportWebComponent(model, media);
    case 'player':
      return exportPlayerFile(model, media, source.readFrame());
  }
}

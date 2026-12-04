import type { AudioSettings } from '../media/audio-bands';
import type { DepthWhite, FitMode, InputSlot, MediaInput } from '../media/media-input';
import type { Quality } from '../renderer/prelude';
import type { Layer, StackDocument } from '../stack/layer';
import { buildExportModel } from './export-model';
import type { ExportFile } from './export-text';
import { exportGlsl } from './glsl';
import { snapshotMedia } from './media-snapshot';
import { exportThreeModule } from './three-module';
import { exportWebComponent } from './web-component';
import type { ExportMedia } from './web-page';
import { exportWebPage } from './web-page';

/** The kinds of code PASS writes. */
export type CodeFormat = 'page' | 'component' | 'three' | 'glsl';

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
  const model = buildExportModel(source.stack, source);
  if (format === 'three') {
    // A three.js project brings its own textures, so no pictures go with it.
    return exportThreeModule(model);
  }
  // Only the pictures the stack reads travel with it. Input B falls back to
  // input A when it is empty, so then A is needed in its place.
  const b = model.reads.b ? snapshotMedia(source.media.b) : null;
  const needsA = model.reads.a || (model.reads.b && b === null);
  const media: ExportMedia = {
    a: needsA ? snapshotMedia(source.media.a) : null,
    b,
    depth: model.reads.depth ? snapshotMedia(source.media.depth) : null,
  };
  return format === 'page' ? exportWebPage(model, media) : exportWebComponent(model, media);
}

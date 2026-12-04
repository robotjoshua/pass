import type { ExportModel } from './export-model';
import type { ExportFile } from './export-text';
import {
  blockComment,
  describeAudio,
  describeControls,
  describeLayers,
  describeTimeline,
  fillTemplate,
} from './export-text';
import audioSource from './runtime-audio.js?raw';
import pageTemplate from './runtime-page.js?raw';
import playerSource from './runtime-player.js?raw';
import timelineSource from './runtime-timeline.js?raw';

/** A picture for each media input, as a URL, or null where the stack reads none. */
export interface ExportMedia {
  readonly a: string | null;
  readonly b: string | null;
  readonly depth: string | null;
  /** A picture for each of the timeline's shots, in order, or none without a timeline. */
  readonly shots: readonly (string | null)[];
}

/**
 * Export a stack as one HTML file that plays it with plain WebGL2. The file
 * has no dependencies and carries its own pictures, so it runs as it is, from
 * a server or straight from disk.
 */
export function exportWebPage(model: ExportModel, media: ExportMedia): ExportFile {
  const notes = blockComment([
    ...describeLayers(model),
    '',
    'This page plays the stack with plain WebGL2 and no libraries.',
    '',
    'Controls, set with player.set(key, value):',
    ...describeControls(model, (uniform) => uniform.key),
    '',
    'Also: player.setProgress(0 to 1) for transitions, and',
    "player.setInput('a', 'b' or 'depth', element) for your own <img> or <video>.",
    ...describeAudio(model, 'player.setAudio(source)'),
    ...describeTimeline(model, 'player'),
  ]);
  const script = fillTemplate(pageTemplate, {
    STACK: { literal: model },
    MEDIA: { literal: { a: media.a, b: media.b, depth: media.depth } },
    SHOTS: { literal: media.shots },
    AUDIO: { code: audioSource },
    // The timeline's code goes in only for a stack that has one.
    TIMELINE: { code: model.timeline ? timelineSource : '' },
    PLAYER: { code: playerSource },
  })
    // Text that looks like a closing script tag would end the script early.
    .replace(/<\/script/gi, '<\\/script');

  const text = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>PASS export</title>
    <style>
      html,
      body {
        height: 100%;
        margin: 0;
        background: #000;
      }
      canvas {
        display: block;
        width: 100%;
        height: 100%;
      }
    </style>
  </head>
  <body>
    <canvas></canvas>
    <script>
${notes}

${script.trimEnd()}
    </script>
  </body>
</html>
`;
  return { name: 'pass-effect.html', type: 'text/html', text };
}

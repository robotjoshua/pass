/** A running count of the frames a video element has shown. */
export interface FrameCounter {
  /** Goes up by one each time the video shows a new frame. */
  readonly count: number;
  /** Stop counting and remove the listeners. */
  stop(): void;
}

/**
 * Count the frames a video shows, so a video can be uploaded when its picture
 * changes and not on every frame PASS draws. A 30 fps video on a 120 Hz
 * display shows a new frame once in every four that PASS draws.
 *
 * `requestVideoFrameCallback` runs once for each frame the browser presents,
 * whatever the video's frame rate. A seek while paused is counted as well,
 * because the timeline holds a video on an exact frame that way.
 */
export function countFrames(video: HTMLVideoElement): FrameCounter {
  let count = 0;
  let request = 0;

  const onFrame = (): void => {
    count += 1;
    request = video.requestVideoFrameCallback(onFrame);
  };
  const onSeeked = (): void => {
    count += 1;
  };

  request = video.requestVideoFrameCallback(onFrame);
  video.addEventListener('seeked', onSeeked);

  return {
    get count() {
      return count;
    },
    stop: () => {
      video.cancelVideoFrameCallback(request);
      video.removeEventListener('seeked', onSeeked);
    },
  };
}

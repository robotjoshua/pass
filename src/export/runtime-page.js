// The stack: every shader as text, and the list of steps a frame runs.
const STACK = __PASS_STACK__;

// The pictures the stack was designed on, one for each media input it reads.
// To use your own, put a URL here, or call `player.setInput('a', element)`
// with an <img> or a <video> element. The inputs are 'a', 'b' and 'depth'.
const MEDIA = __PASS_MEDIA__;

// The timeline's shots, in order, for a stack that has one. They play
// through inputs A and B in turn. `player.setShot(index, element)` swaps one.
const SHOTS = __PASS_SHOTS__;

// __PASS_AUDIO__

// __PASS_TIMELINE__

// __PASS_PLAYER__

const canvas = document.querySelector('canvas');
const player = createPassPlayer(canvas, STACK);

SHOTS.forEach((url, index) => {
  if (url) {
    const image = new Image();
    image.addEventListener('load', () => {
      player.setShot(index, image);
    });
    image.src = url;
  }
});

for (const [name, url] of Object.entries(MEDIA)) {
  if (url) {
    const image = new Image();
    // Lets a picture from another site be read, if that site allows it.
    image.crossOrigin = 'anonymous';
    image.addEventListener('load', () => {
      player.setInput(name, image);
    });
    image.src = url;
  }
}

let startedAt = null;

function frame(now) {
  startedAt ??= now;
  // The canvas has a size on the page (CSS pixels) and a size in memory (real
  // pixels). Matching the second to the first times the display's pixel ratio
  // keeps the picture sharp on high-density screens.
  const scale = window.devicePixelRatio;
  player.resize(
    Math.max(1, Math.round(canvas.clientWidth * scale)),
    Math.max(1, Math.round(canvas.clientHeight * scale)),
  );
  player.render((now - startedAt) / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

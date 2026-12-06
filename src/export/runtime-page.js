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

// How many of the stack's pictures are still on their way. The clock starts
// once none are, so a simulation that starts from the picture sees it on its
// first step rather than an empty input. A picture that fails counts as come.
let waiting = 0;

/** Load a picture, hand it over with `use`, and count it until it has come. */
function load(url, use) {
  waiting += 1;
  const image = new Image();
  // Lets a picture from another site be read, if that site allows it.
  image.crossOrigin = 'anonymous';
  image.addEventListener('load', () => {
    use(image);
    waiting -= 1;
  });
  image.addEventListener('error', () => {
    waiting -= 1;
  });
  image.src = url;
}

SHOTS.forEach((url, index) => {
  if (url) {
    load(url, (image) => {
      player.setShot(index, image);
    });
  }
});

for (const [name, url] of Object.entries(MEDIA)) {
  if (url) {
    load(url, (image) => {
      player.setInput(name, image);
    });
  }
}

let startedAt = null;

function frame(now) {
  if (startedAt === null && waiting > 0) {
    requestAnimationFrame(frame);
    return;
  }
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

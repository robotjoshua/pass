# PASS Player

Plays effects made in [PASS](https://github.com/robotjoshua/pass), the WebGL2
tool for designing, stacking and exporting post-processing and transition
effects. It uses plain WebGL2 and has no dependencies.

In PASS, open Export and download a **Player file**
(`effect.pass-player.json`). It holds the stack exactly as PASS plans it,
every shader as it is sent to the GPU, and the pictures it was designed on.
The player follows it as it is, so what plays on your page matches the PASS
preview pixel for pixel.

## The element

```html
<script type="module">
  import '@robotjoshua/pass-player';
</script>

<pass-player src="effect.pass-player.json"></pass-player>
```

The element is a block 16:9 in shape until you size it with CSS.

| Attribute                               | What it does                                                |
| --------------------------------------- | ----------------------------------------------------------- |
| `src`                                   | The Player file to play                                     |
| `progress`                              | A transition's progress, 0 to 1                             |
| `input-a`, `input-b`, `input-depth`     | A picture of your own, by URL, in place of the file's       |
| one for each control, as `grain-amount` | The control's value: a number, `true`/`false`, or `#rrggbb` |

Taking an attribute away returns to what the file holds. Each control's
attribute is listed under `controls` in the Player file. The element fires
`load` once the stack plays, and `error` with a message if it cannot, such as
for a file of a newer version than the player reads.

From script:

```js
const player = document.querySelector('pass-player');
player.set('uGrainAmount', 0.2); // a control by its key
player.setInput('a', video); // an <img> or <video> element
player.setAudio(audioElement); // for controls that follow a sound
player.play(); // a timeline: also pause(), seek(seconds), currentTime, duration
```

## On a canvas of your own

```js
import { createPlayer, fetchPlayerFile } from '@robotjoshua/pass-player';

const player = createPlayer(canvas, await fetchPlayerFile('effect.pass-player.json'));
// The same methods as above. When you are done:
player.dispose();
```

`createPlayer` draws every frame until `dispose()`, at the canvas's size on
the page times the display's pixel ratio. A simulation's patterns are
measured in its own pixels, so a stack that simulates looks coarser on a
small canvas than it did in PASS; `player.setMinimumWidth(pixels)` draws it
at least that wide, the height following the canvas's shape, and the
browser scales the picture down to fit. `dispose()` gives the WebGL context
back to the browser, which matters on a page with many players: browsers keep
only about 16 contexts at once.

## Browser support

WebGL2, which every current browser has. A stack that follows a sound needs
the Web Audio API, and the browser starts sound only after a click on the page.

MIT licence.

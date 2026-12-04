# Third-party notices

PASS is released under the MIT licence in [LICENSE](LICENSE). Some of its
shaders are based on other people's work, which is credited here and in the
header of each shader.

## gl-transitions

Three transitions are rewritten from transitions in
[gl-transitions](https://github.com/gl-transitions/gl-transitions):

| PASS effect                                          | Based on                   | Author               |
| ---------------------------------------------------- | -------------------------- | -------------------- |
| [Warp](src/shaders/presets/warp/shader.frag)         | CrossWarp, DirectionalWarp | Eke Péter, pschroen  |
| [Morph](src/shaders/presets/morph/shader.frag)       | Morph                      | paniq                |
| [Pixelate](src/shaders/presets/pixelate/shader.frag) | Pixelize                   | gre, after benraziel |

Each of those files is marked `License: MIT` by its author, and the collection
is distributed under this licence:

```
MIT License

Copyright (c) 2017-present gl-transitions contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

Note: Individual transitions in the transitions/ directory may have their own
license specified in their file header comments. When no license is specified,
the transition is covered by this MIT license.
```

## Public domain sources

These are in the public domain and need no notice. They are credited because
the credit is due.

- The colour mask and scanline beam of the CRT effect follow the approach of
  Timothy Lottes' public domain CRT shader.
- The OKLab matrices in `color.glsl` are from Björn Ottosson's definition of
  OKLab.
- The integer hash in `noise.glsl` uses the constants of Chris Wellons'
  `lowbias32`.

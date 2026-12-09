---
name: pass-ui
description: Interface design rules for PASS, the WebGL2 effects tool - palette with its neutral accent and five pipeline step colours, type, the 4px/8px grid, component sizes, states, motion, copy, layout and the screenshot review checklist. Use this whenever you build, restyle or review anything a person sees or clicks in PASS (panels, the top bar, stack rows, controls, tabs, menus, dialogs, the editor chrome, tooltips, empty states, wording), and before judging a screenshot of the app, even for a small CSS tweak or a single new button.
---

# PASS interface rules

PASS should feel like a high-end professional tool in the family of Figma,
Linear and modern Blender. The preview is colourful and moving; everything
around it is quiet, so the effect is the only thing asking for attention.
When a choice is unclear, pick the option that draws less attention to the
chrome.

## Tokens

Every colour, size and duration comes from `src/styles/tokens.css`. Add a
token before using a new value, and never hard-code a hex, pixel size or
duration in a component, because one stray value is how an interface starts to
look inconsistent.

### Colour

| Token                | Value     | Use                                     |
| -------------------- | --------- | --------------------------------------- |
| `--color-bg`         | `#0B0B0C` | App background, preview surround        |
| `--color-panel`      | `#141416` | Panels, top bar, menus                  |
| `--color-hover`      | `#1A1A1D` | Hovered row or button                   |
| `--color-active`     | `#202023` | Pressed control, selected row           |
| `--color-border`     | `#232326` | All hairlines, 1px                      |
| `--color-text`       | `#EDEDED` | Primary text and icons                  |
| `--color-text-soft`  | `#C4C4C8` | Code at rest in the editor              |
| `--color-text-muted` | `#8A8A8E` | Secondary text, labels, inactive icons  |
| `--color-text-faint` | `#5A5A5E` | Disabled text, placeholder              |
| `--color-selection`  | `#2C2C31` | Selected text in the editor             |
| `--color-scrim`      | 72% of bg | Editor backing in overlay, text outline |
| `--color-accent`     | `#FFFFFF` | Focus and controls in use               |

The neutrals are steps of one grey ramp, not extra colours. PASS has a single
dark theme by design.

**The accent is neutral.** It is white, the one step brighter than
`--color-text`, so it never competes with the step colours: a blue accent
read as Load. It works by brightness against the greys around it, which is
why it stays rationed.

**The accent is rationed.** It marks exactly these things: the keyboard focus
ring, the filled part of the slider in use, a switch that is on, the selected
tab's underline, a selected row in a list that belongs to no step, and the one
primary action in a dialog. It is never used for body text, large fills,
borders in general, icons at rest or decoration. If a screen shows the accent
in more than three places at once, remove some.

### Pipeline step colours

A picture goes through five steps on its way to the screen, and the chrome is
colour-coded by them, so a person can see which step a part of the interface
belongs to. The tutorial deck that explains the pipeline uses the same five
hues; keep the two in step.

| Step    | Token                  | Value     | Deck on white | What it covers                                        |
| ------- | ---------------------- | --------- | ------------- | ----------------------------------------------------- |
| Load    | `--color-step-load`    | `#7FA6DB` | `#3E6FB0`     | A file, sample, camera, text or model fills A, B or D |
| Upload  | `--color-step-upload`  | `#6CC2B4` | `#2E8C7E`     | Its pixels are copied to a GPU texture                |
| Fit     | `--color-step-fit`     | `#E0B567` | `#B7832A`     | The fit pass crops or shrinks it to the frame         |
| Effects | `--color-step-effects` | `#AC93DA` | `#7B5BB0`     | The stack's layers and the graph's nodes run          |
| Output  | `--color-step-output`  | `#DE8FA0` | `#B5546A`     | The picture wired to the output reaches the screen    |

PASS is dark only, so the app uses the first value; the deck's values are
listed so the two can be checked against each other. Every step colour is at
least 6:1 against `--color-bg`, `--color-panel`, `--color-hover` and
`--color-active`, so it may colour small text as well as marks.

How they are used:

- **Mark, never fill.** A step colour is a 6px dot (`.step-dot`) after a
  title, a 2px rule on a left edge, an input's letter, a menu check, a wire
  or a wired socket. Never a background, a border all round, a button, body
  text or an icon at rest.
- **Mark with `data-step`.** `markStep` and `stepDot` in
  `src/ui/pipeline-step.ts` set it; the element and everything in it then
  have `var(--step)`. A component uses `var(--step)`, never a step token by
  name, so the same rule serves every step.
- **Where each step appears.** Load: the Input section's dot, and the letters
  A, B and D of the input rows (the sound row stays grey: it is not a
  picture). Fit: the check beside the current fit and white-is-near choice in
  an input's menu. Effects: the Stack section's dot, and the edge marker of
  the selected layer, which replaces the accent there. Output: the dot before
  the frame size in the bar under the preview and after the Export dialog's
  title. In the graph, each node has a 2px rule in its step (inputs Load,
  layers Effects, the output Output) and a wire and the sockets at its ends
  take the step of the node it leaves. Upload has no part of the chrome of
  its own and so no marker; its colour is defined so the palette matches
  the deck.
- **One step per place.** Do not put two step colours side by side on one
  control, and do not mark something that does not belong to a step (the
  library, the Controls tab, the top bar).

### Library tier colours

The library ranks its effects in three tiers, and a 6px dot in each row's
gutter shows the tier. Each tier has a hue of its own, one of the three the
step colours leave free (coral, green, magenta), so a tier is
never mistaken for a step, and a key at the top of the library names them.
Each is also a little darker than the one above it, so the order still reads
for someone who cannot tell the hues apart.

| Tier       | Token                     | Value     | Meaning                               |
| ---------- | ------------------------- | --------- | ------------------------------------- |
| Essential  | `--color-tier-essential`  | `#F0875F` | Where most work starts                |
| Common     | `--color-tier-common`     | `#6FA352` | Often useful                          |
| Specialist | `--color-tier-specialist` | `#B46DB4` | A narrow job, often a node in a graph |

They are dots only (`.tier-dot` with `data-tier`), and only in the library
and its key: never a fill, text or a mark anywhere else. Each is at least
5:1 against `--color-panel`. An effect's tier is the `tier` in its `meta.json`.

**No other hue in the chrome.** Besides the step colours and the library's
tier dots, nothing in the chrome has a hue. Errors and warnings do not get red or amber.
They are carried by an icon, primary-weight text and position (an error marker
in the editor gutter, a message row under the editor). Colours inside the
preview and inside colour swatches are content, not chrome.

**Syntax highlighting** in the editor is content too, but stays restrained:
neutral greys for most tokens, `--color-text` for identifiers, and the accent
in medium weight for at most one token class (numbers), since the accent alone
is barely brighter than `--color-text`.

### Type

- Interface: Inter, 13px for content and controls, 12px for secondary text.
  Weights 400 and 500 only.
- Code and all numbers (values, FPS, timings, sizes): JetBrains Mono, 12px,
  with tabular figures so digits do not shift as values change.
- Section labels: 11px Inter, weight 500, uppercase, `letter-spacing: 0.06em`,
  `--color-text-muted`.
- No type larger than 13px in the chrome except the shortcut sheet title.

### Space and size

Everything sits on a 4px grid; prefer 8px steps and use 4px only inside a
control.

| Thing                        | Size                        |
| ---------------------------- | --------------------------- |
| Top bar height               | 40px                        |
| Row height (stack, library)  | 28px                        |
| Control height               | 24px                        |
| Panel padding                | 12px                        |
| Gap between related controls | 8px                         |
| Gap between groups           | 16px                        |
| Icon                         | 14px, 1.5px stroke (Lucide) |
| Corner radius                | 4px controls, 6px menus     |
| Border                       | 1px, `--color-border`       |

Left edges align. Labels in a panel share one column and values share another,
so the eye can run down either. Give groups room rather than adding dividers:
use a hairline only between regions (panel edges, top bar), not between every
row.

### Motion

Transitions run 120-180ms with `--ease-out`, on colour, opacity and small
transforms only. Nothing bounces, springs, pulses or loops. Value changes from
dragging apply instantly with no easing, because lag on a slider reads as a
slow tool. Respect `prefers-reduced-motion` by dropping transitions.

## Components

- **Buttons.** Default is a ghost button: no fill and no border at rest,
  `--color-hover` on hover, `--color-active` when pressed. A bordered button
  is for a secondary action in a dialog. A filled accent button is the single
  primary action of a dialog and appears at most once per view. Icon-only
  buttons are 24px square with a tooltip and an `aria-label`.
- **Dialogs.** A dialog that offers several equal actions, such as Export,
  lists them as rows: the name with one muted line beneath it at the left,
  bordered buttons at the right, groups under section labels. No row is the
  primary one, so none takes the accent. A button confirms in place ("Copied")
  rather than with a toast. What cannot be done is disabled and explained in
  one line at the top, with an icon and medium weight, not colour.
  A dialog that asks one thing (a name, what to do with unsaved changes)
  ends in a row of buttons at the right: bordered ones, then the one action
  it exists for, filled with the accent (`.button--primary`, dark text),
  last. A choice that throws work away ("Don't save") stands apart at the
  left. A name field is a one-line text field; the reason a name cannot be
  used shows in one muted line under it, and the main button stays disabled
  until it can.
- **Open dialog.** 560px wide: a search field, then the saved stacks, most
  recent first, each a row with a 64 by 36 still of its preview in a
  hairline frame, its name, and a muted line ("3 layers · saved 14:05").
  Rename, Duplicate and Delete are icon buttons that show on the row under
  the pointer or in focus. Delete asks in the row itself, in medium weight
  ("Delete for good?") with Cancel and Delete, never with colour. The folder
  is named in a muted line at the foot, beside Change folder….
- **Sliders.** A 2px track in `--color-border`, filled to the value. The fill
  is `--color-text-muted` at rest and takes the accent only while the slider
  is hovered, focused or dragged, so a panel of ten sliders does not spend the
  accent ten times. A small thumb appears on hover or focus. The label sits
  left and the value sits right in mono. Dragging the row scrubs the value,
  shift-drag is ten times finer, and double-click resets to the default. A
  slider that follows the sound shows a `--color-text` segment on its track
  from the value set to the value now. The number stays the value set. A
  slider whose value something else sets, such as a shape key the playing
  animation moves, is disabled: label, value and fill in
  `--color-text-faint`, no thumb, no focus, and a tooltip that says what
  sets it.
- **Number fields and steppers.** Mono, right-aligned, no spinner arrows from
  the browser. Arrow keys step, shift steps by ten.
- **Toggles.** A small switch, not a checkbox. Off is `--color-border`, on is
  the accent thumb on `--color-active`.
- **Colour swatches.** A 16px square with a hairline border, opening the
  picker in a popover.
- **Tabs.** Text only, muted when inactive, `--color-text` with a 1px accent
  underline when active. No pill backgrounds.
- **Stack rows.** Drag handle, bypass toggle, name, blend mode, opacity. The
  first layer to run is at the top, like a modifier stack. The selected row
  uses `--color-active` and a 2px Effects step marker on its left edge. A bypassed
  layer dims its name to `--color-text-faint`. The handle shows on hover, and
  a 1px `--color-text` line marks where a dragged row will land. A masked
  layer shows one more icon button after its name, the mask mark, which
  opens its mask menu: the mask choices with a check on the current one,
  then Invert mask and View mask. An unmasked row shows nothing extra, so a
  plain stack stays as quiet as before; the row's right-click menu lists
  the same mask items under its actions.
- **Input rows.** One row for each media input: its letter, the source's
  name, and its kind ("Image", "12 frames", "Text") with a chevron, which
  opens a menu. The menu lists the samples, then the other sources, then how
  the picture is fitted, with a hairline between the groups and a check on
  the current choice. A source with settings shows them directly under its
  row as ordinary control rows, on the panel's left edge; there is no dialog.
  A 12px chevron in the row's gutter, exactly under the section's chevron,
  folds the settings away and turns sideways when they are shut; it shows
  only on a row with settings, and the fold is remembered with the layout.
  A text row is named by its first line. A colour field row is named by
  its style ("Solid colour", "Linear gradient", "Radial gradient"), reads
  "Colour", and shows a Style choice row, then its colours as swatches named
  for where they go (Colour; Start and End; Centre and Edge), then an Angle
  slider for a linear gradient. Like text, it has no fit items. A 3D model
  row reads "Model" and shows its camera: Spin, Rotate, Tilt, Distance, Lens
  and Light as sliders, then a Background swatch, and for a model with
  animations an Animation choice row (the clips, with "None" first) and a
  Speed slider. The model samples sit in a
  group of their own under the picture samples, and a model, like text, has
  no fit items. The depth
  input is the third row, lettered D. Its menu has the depth samples, "Choose
  files…" and "None", the two fits, and "White is near" or "White is far".
  While A or B holds a 3D model the menu also lists "Depth of model A" or
  "Depth of model B". A depth row linked to a model is named "Depth of A",
  reads "Model", and has no fit or white-is-near items, because that depth
  is always the frame's shape and always drawn the same way round.
  While a timeline plays, rows A and B show its shots instead: the shot's
  name, its kind as "Shot 3", and a tooltip saying the timeline fills the
  input. Their menus list only the two fits and their settings fold away;
  the strip is where shots change.
- **Sound row.** The fourth input row. It has an icon where the others have a
  letter, the sound's name, and a 24px meter before the chevron: a 2px track
  in `--color-border` filled in `--color-text-muted` to the sound's level.
  The meter is the only thing in the chrome that moves on its own, and it is
  allowed to because it is a reading, not decoration. Sensitivity, Smoothing
  and Mute sit under the row while a sound is in use, and fold away the same
  way as an input's settings.
- **Text fields.** A multi-line field on `--color-bg` with a hairline border,
  4px radius and 13px Inter, two lines tall and not resizable. The border
  brightens to `--color-text-faint` on hover and takes the focus ring.
- **Library rows.** Effects listed under category headings in the section
  label style, `--color-text-faint`, essential effects first, then common,
  then specialist, by name within each. Each row has its tier's dot in the
  gutter, and a one-line key of the three tiers in 12px muted text sits above
  the first category. A click adds the effect after the
  selected layer; a small plus appears at the right of the row in use. The
  library and the stack scroll separately.
- **Effect preview.** Resting the pointer on a library row for 400ms, or
  reaching it with the keyboard, shows a card beside the row on a menu's
  surface: a 240 by 135 still of the effect (its picture from
  `docs/screenshots/`), its name in medium weight, its `@what` text in 12px
  muted, and its presets' names in 12px faint, joined by middle dots. It
  takes no clicks, hides on a press, a key or a scroll, and an effect with
  no picture yet shows the text alone. The still is content, like the
  preview; the rows themselves carry no pictures, so the list stays quiet.
- **Preset menu.** The first row of the Controls tab: the label "Preset" at
  the left and the current preset's name with a chevron at the right. It reads
  "Custom" when the controls match no preset.
- **Choice rows.** An `int` uniform with named options uses the same row as
  the preset menu: label at the left, the current option and a chevron at the
  right, opening a menu.
- **Fold rows.** A list that belongs to one input, such as a model's shape
  keys, is folded by a row of the same build as a choice row: the name at the
  left, how many there are in mono at the right, and a chevron that turns
  sideways when the list is shut. It is not a section heading, which would
  read as a sibling of Input and Stack. A list of more than eight starts
  shut.
- **Nodes.** A node in the graph view is a 160px panel-coloured box with a
  hairline border: a 28px title in 12px medium, then a 24px row for each
  output (label right) and each input (label left), in `--color-text-muted`.
  A node's border brightens to `--color-text-faint` on hover, and its title
  shows a grab cursor. The selected node, and a node being dragged, take
  `--color-active` and a `--color-text-muted` border.
  A 2px rule on its left edge is the colour of its step: Load for an input,
  Effects for a layer, Output for the output. The selected node does not take
  the accent and its rule does not change; the selected layer is marked
  once, on its row in the stack. A bypassed node dims its title and rows to
  `--color-text-faint`, and a `--color-text-faint` line crosses it from the
  input to each output that passes that input on.
- **Sockets and wires.** A socket is an 8px circle astride the node's edge,
  hollow when empty and filled `--color-text-muted` when wired. Wires are
  1.5px curves in `--color-text-faint`, drawn under the nodes; the one being
  dragged is `--color-text-muted`. A wire in place, and a wired socket at
  either end of it, takes the step colour of the node it leaves: Load from
  an input, Effects from a layer. Nothing else in the graph is colour-coded.
  The row a dragged wire would plug into shows the hover fill, and its
  socket grows a quarter.
  A wire keeps its width at any zoom. The wires of the node under the
  pointer, the node being dragged and the selected node are drawn again over
  the nodes, 2px wide, so a wire that runs behind other nodes can be
  followed to its end.
- **Scrubbers.** Where a slider will not fit, a mono number that is dragged
  sideways to change it, muted at rest. Shift-drag is ten times finer and
  double-click resets, the same as a slider.
- **Drive rows.** The Audio group is the last group of the Controls tab,
  and is there whenever the effect has a slider. A row is one driven control:
  its label, the band as a menu button, the amount as a signed scrubber
  ("+0.50") and a remove button. "Drive a control" with a plus at the right
  adds one from a menu of the sliders not yet driven. Controls are driven
  from this one group and carry no icon of their own, which keeps a panel of
  sliders quiet.
- **Collapsible groups.** A section label with a 12px chevron. Collapsing is
  instant or a 120ms height change, never a flourish. The chevron turns in
  120ms with `--ease-out`, the same in every fold.
- **Menus and popovers.** `--color-panel`, a hairline border, 6px radius, and
  one soft shadow (`0 8px 24px rgb(0 0 0 / 0.4)`). This is the only shadow in
  the app, and it exists so a floating surface separates from the panel behind.
  An item that is an action, not a choice, has no check; its shortcut sits
  at the right in 12px mono `--color-text-muted`. An action that cannot be
  taken now is shown in `--color-text-faint` and skipped by the keyboard,
  rather than hidden, so the menu keeps its shape.
- **Tooltips.** 12px text on `--color-active`, shown after a 400ms delay, with
  the shortcut in mono where one exists.
- **Shortcut sheet.** One row per action. An action with two keys shows both
  on its row, joined by a muted "or", and is never listed twice.
- **Resize handles.** Invisible 4px hit areas on panel edges, on the line
  between the stack and the library, and on the top edge of the graph view; the hairline brightens to
  `--color-text-faint` on hover.

Every interactive element has five visible states: rest, hover, pressed,
keyboard focus (a 1px accent ring, inset) and disabled. Hide scrollbars
everywhere; content still scrolls.

## Layout

- **Top bar** (40px): the PASS wordmark at the left, then 12px on the
  stack's name; quality, render scale, export and settings at the right. The
  wordmark is text in Inter, weight 600, with slight letter-spacing. No logo
  mark beside it. The stack's name is a ghost button in 13px `--color-text`,
  at most 240px wide with an ellipsis, followed by a muted 12px "Edited"
  while the stack has unsaved changes, and a 12px chevron. It opens the
  Stack menu; saving and opening have no icon buttons of their own. Quality is a text switch
  (High, Low) and render scale a mono value that opens a menu, each after its
  name in the section label style; these sit in a group, 12px clear of the
  icon buttons. The scale menu lists Auto above a hairline and the fixed
  scales; while Auto is on the value reads "Auto 75%", with the scale PASS
  has arrived at.
- **Left panel**: the inputs, then the stack list, then the effect library,
  the last two split by a draggable divider. An Input section too tall for
  the panel scrolls inside itself, so the stack and the library stay in view. The panel collapses to nothing. It opens 272px wide,
  which is what the longest effect name needs beside a blend mode and an
  opacity; a new, longer name has to fit that row or the width moves with it.
- **Centre**: the preview canvas, edge to edge in its area, with the FPS and
  frame-time readout in a corner in mono `--color-text-muted`, never over a
  background plate. Its letters carry a thin outline in `--color-scrim`
  (`--size-outline`, drawn under the fill), which is what keeps them readable
  over a light picture; text set on the picture anywhere else gets the same
  outline and still no plate. The readout takes no clicks, lists layer times beneath
  the frame line when asked to, shows a dash for a figure it does not have,
  and is hidden while the editor is over the preview. The graph view docks under it on `--color-bg`, closed by
  default, with no title bar or toolbar of its own.
- **Graph canvas**: a 1px dot grid in `--color-border` every
  `--size-graph-grid`, which pans and zooms with the nodes (the dots are the
  one radial gradient in the chrome, and read as dots, not a gradient). The
  wheel pans; Ctrl+wheel or a pinch zooms around the pointer, from 40% to
  150%. The graph fits itself in view when first shown, on `Home` and on a
  double-click of the background, gliding there in 180ms, and fits again
  when the dock changes size until it is panned or zoomed by hand. With no
  layers, one line in 12px `--color-text-faint` at the bottom left says how
  to start.
- **Add menu**: `Shift+A`, or a right-click on the graph's background,
  opens a menu at the pointer: a search field over the library's effects,
  under their categories in the section label style, in the library's
  order. Typing narrows it by name; the arrow keys move a hover fill through
  it, Enter adds, Escape closes. The effect is added the way the library adds
  it, after the selected layer, and its node goes where the menu opened.
- **Strip under the preview**: a Stack and Scratch text switch at the left;
  while the scratch shows, two icon buttons follow it, Add to stack and
  Save to the layer it was opened from (named in the tooltip, and absent
  when there is none); then the message line, Progress and the frame size.
  The scratch takes no step colour of its own.
- **Timeline strip**: above that strip while open (`T`), two rows of 32px.
  The top row: Play, Loop (pressed when on), the time in mono, a track of
  ghost blocks as wide as the time each takes, and Add shot. A shot block
  has a Load step rule on its left edge, a transition block an Effects rule,
  and a cut is a narrow block with no text. The playhead is a 1px
  `--color-text` line. The selected block takes `--color-active`, as a stack
  row does. The selected layer's keys are 6px diamonds astride the track's
  lower edge, hollow in `--color-text-muted` and filled `--color-text` when
  selected, with no step colour. The row beneath edits the selected block
  or key with menus and scrubbers, and holds a one-line muted hint when
  nothing is selected.
- **Mask group**: in the Controls tab of a stack layer, after the effect's
  own groups and before Audio. A Mask choice row lists None, the inputs and
  every layer output that would not close a loop. Once a mask is chosen:
  Channel (Brightness or Alpha; absent for a Mask field, which is always
  read by its amount), an Invert switch, Black point and White point
  sliders, and a View mask switch, which shows the mask in grey in the
  preview and says so in the message line. With no mask, a faint line says
  what a mask does. The scratch has no Mask group.
- **Keys group**: the last group of the Controls tab for a stack layer with
  a slider, built like the Audio group. A row is one animated slider: its
  label, its key count in mono, a diamond button that sets a key at the
  playhead and a remove button. "Animate a control" adds one. A faint line
  beneath, on the labels' edge, says what a key needs or how to add more.
  An animated slider carries no mark of its own; it shows its value at the
  playhead.
- **Right panel**: tabs for Controls, Code and Info for the selected layer,
  or for the scratch while the preview shows it.
  The Code tab holds the editor and the read-only Compiled view. Under the
  dev server with a key, a fourth tab, Claude, holds a New effect or Change
  layer switch, a five-line text field, Add picture at the left and Write
  (Stop while running) at the right as bordered buttons, then one muted
  status line and Claude's note in plain text. It takes no step colour.
- **Overlay mode**: the editor floats over the preview at reduced opacity with
  no blur behind it.

Panels are resizable and the layout persists between sessions. The whole app
must work at 1280px wide: at that width both side panels still fit and no
label truncates in the default layout.

## Copy

- The product name is always `PASS` in capitals.
- Sentence case for everything except section labels. No exclamation marks, no
  emojis, no jokes, no "Oops".
- Name things by what they are: "Export", "Render scale", "Bypass". A button
  says what it does ("Copy code", not "Go").
- Error text states what happened and where: "Line 42: undeclared identifier
  uRadius". Empty states say what to do in one line: "Drop an image or video
  here".

## Avoid

Neon, gradients in the chrome, glassmorphism and backdrop blur, heavy or
multiple shadows, glows, bubbly or pill-shaped buttons, oversized icons, icon
and label both shouting, sci-fi or retro-terminal styling, decorative
dividers, coloured badges, and animation that plays without the user causing
it.

## Reviewing a screenshot

Take a screenshot at 1280px wide and at a large size, then check it against
this list before calling UI work done. Fix what fails rather than noting it.

1. Squint: is the preview the first thing you see? If a panel wins, quiet it.
2. Count accent uses. More than three on screen means some must go.
3. Is there any hue in the chrome other than the step colours, and is every step colour a small marker on something that
   belongs to that step?
4. Do left edges, label columns and value columns line up across groups?
5. Is every gap a multiple of 4px, and do like things share the same gap?
6. Are numbers in mono with tabular figures, and is nothing larger than 13px?
7. Are there borders or dividers that spacing alone could replace?
8. Does anything look like a default browser control (select arrows, focus
   outlines, scrollbars, number spinners)?
9. Is any text truncated, wrapped awkwardly or below 11px?
10. Would any element look at home in a game HUD or a landing page? Remove it.

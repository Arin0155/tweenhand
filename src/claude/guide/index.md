# Working in Tweenhand

A project is a folder with `project.json`, `assets/` and `effects/`. You change it only through these tools; the user edits the same project by hand, so leave it tidy: clear layer names, one idea per layer, no leftovers.

Topics: `type` (kinetic type), `styles` (three complete looks), `timing` (easing, rhythm, holds), `effects` (light, blur, masks, camera, writing your own), `product` (screens, cursor, zoom, numbers), `scenes` (transitions, layers across all scenes), `physics` (falling, collisions, confetti), `sound` (music, effects, markers).

Before you build something by hand with many keyframes, ask `catalog`: there are moves for text, for layers and for the camera, effects, and transitions.

## What belongs to the user
- `read_project` lists settings after `yours:`. The user set those by hand. Build around them; do not change them.
- An edit that touches one changes nothing. The user is asked, and sees your `reason`. Go on with the rest of your work without that edit.
- When you are refused, do not try another route to the same change. Layers and scenes marked LOCKED never change.

## The loop
1. Decide the idea in one sentence per scene, then the style. Read `styles` and `type` before the first edit, and `product` when a screen is shown.
2. `edit` one scene at a time.
3. `look` at a sheet of 8 to 12 frames across it. Then look at single frames, and crop into anything small. Look with `blur: true` at the fastest moment.
4. `check`, and fix what it finds unless you meant it.
5. Improve the weakest second. Three honest rounds beat one long one.

## Numbers
- **Position:** x and y are pixels from the **centre of the frame**; y grows downward. In 1920x1080 the left edge is -960 and the bottom is 540. A child layer counts from its parent's anchor point.
- **Anchor:** the point of the layer that sits at x, y, and that it scales and turns about: 0,0 is its top left, 0.5,0.5 (default) its middle.
- **Text box:** from the top of the first line's capitals to the last baseline, so centred text looks centred. Letters such as g hang below it. `read_project` prints every layer's box, so you can line things up with words exactly.
- **Path shapes:** the path starts at the box's top left corner, 0,0. Always give `width` and `height` to match it; they do not follow from the path, and the anchor and gradients depend on them.
- **Text size** is the font size in pixels. **Tracking** is in thousandths of the size: -20 to -40 for large titles, 0 for body, +80 or more for small capitals.
- **Time** is in seconds. Layer `start` and `end` count from the scene start. Keys and move times count from the **layer's** start.
- **Angles** are degrees, clockwise. Scale 1 is full size. Opacity is 0 to 1. Colours are `#rrggbb` or `#rrggbbaa`.
- **z:** larger is further away. The camera stands about 2670 px from z = 0 in a 1920 wide frame.
- **Gradients:** `from` and `to` are fractions of the layer's own box. A radial one starts at `from` and ends at the distance of `to`.
- **Letters:** a text can hold one entry per visible character in `letters`, with x, y, scaleX, scaleY, rotation, skewX, opacity, blur, outline, weight and color, each a value or keyframes. `convert` makes them from a move, for changes that its settings do not reach.
- **Masks:** an SVG path measured from the layer's own top left corner.

## Animated values
Almost every number and colour can be `{"keys": [{"t": 0, "v": 0, "ease": …}, {"t": 0.6, "v": 1}]}`. The ease on a key shapes the way **to the next key**: `"linear"`, `"hold"`, `{"bezier": [x1, y1, x2, y2]}` or `{"spring": {"stiffness": 320, "damping": 15, "mass": 1}}`. Left out, it is a smooth start and stop.

## Layers
- The list runs from back to front.
- `text`: text, font, size, weight, tracking, leading, align, width (wraps when set), fill, stroke, moves.
- `shape`: rect (with radius), ellipse or SVG path; fill, stroke, trimStart and trimEnd to draw a line on.
- `image`: asset, width, height. Bring files in with `import_asset`. An svg becomes a group of shapes that you can animate one by one, for example with `drawOn`.
- `recording`: a screen recording, with `from` and `speed`. Its own sound is not played.
- `particles`: many small things, as a `burst` or a `stream`; see `physics`.
- `adjustment`: its effects, masks and opacity work on everything under it.
- `group`: its children are drawn together, then its masks, effects, opacity and blend apply to all of them at once. Any layer can be a `parent`; children follow its movement, but only a group passes on its opacity. A child is never shown while its parent is not, so let a parent last as long as its children.
- `matte`: `{"layer": "title", "mode": "alpha"}` shows this layer only through another one, which is then not drawn itself. Use it to put a moving gradient or picture inside type. With `"show": true` the other layer is drawn as well: use that for light that passes over words, instead of a second copy of the words that somebody has to change too.
- `is3D: true` lets a layer turn (rotateX, rotateY), sit at a depth (z) and answer to the scene's camera. Other layers stay fixed to the frame, which is what you want for captions.
- Motion blur is always on in exports. Set `motionBlur: false` where a layer must stay crisp, such as a caret.

## Example
```json
{"dir": "/full/path", "revision": 0, "label": "Opening", "commands": [
  {"op": "addScene", "scene": {"id": "open", "name": "Opening", "duration": 2.4,
    "background": {"kind": "solid", "color": "#0b0b0f"},
    "layers": [
      {"type": "text", "id": "title", "name": "Title", "text": "Meetings end.", "size": 190, "weight": 650, "tracking": -30,
       "transform": {"scaleX": {"keys": [{"t": 0, "v": 1}, {"t": 2.4, "v": 1.04}]}, "scaleY": {"keys": [{"t": 0, "v": 1}, {"t": 2.4, "v": 1.04}]}},
       "moves": [{"id": "in", "move": "lineReveal", "duration": 0.9, "params": {"unit": "word"}}]}]}}]}
```
`export` writes .mp4, .mov (see-through if you like), .gif or .png, by the ending of the name.

Change it later with `{"op": "setLayer", "layer": "title", "set": {"size": 220}}`. To change one move, send the whole `moves` list.

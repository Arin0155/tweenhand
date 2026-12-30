# Showing a product

Rebuild the screen instead of filming it. Shapes and text stay sharp at any zoom, every part can move on its own, and you decide what is on it. Use a recording only when the real thing has to be seen.

## Rebuild it
- **One group for the window,** `is3D: true`, with everything in it. Turn and move the group; its parts stay flat on it. A window is a rect with radius 20 to 28, a hairline stroke and a `shadow` with blur 80 and y 40.
- **Leave most of it out.** Keep what the sentence is about. Everything else becomes grey bars and quiet shapes; three rows say "a list" as well as twelve.
- **Bigger than real.** Text on a screen in a video is 28 px or more in the frame at the moment it matters. Get there with the camera.
- **True numbers and names.** "Launch plan, due Friday" works; "Lorem ipsum" and "User 1" do not.

## Tools for it
| To show | Use |
|---|---|
| A click | `cursor` on an arrow shape, `to` the button. The click comes at 80 % of its length and the button goes down by itself. What it causes starts right then |
| Typing | `typing` on the text, about 0.06 s a character |
| A number going up | `counter`. It counts to the number that is written, and keeps its format |
| A detail | `zoomTo` in `camera.moves`, `to` the layer, `fill` 0.5 to 0.8. A second one with `"back": true` returns. Only 3D layers are seen through the camera |
| A chart | bars that grow with scaleY and anchorY 1, or a line with `drawOn` |
| Several features | `cardStack` on a group of cards; its layers spread to their own places |
| A panel over a picture | `glass` on a rect, the words in layers above it |
| What matters now | `camera.focus` and `aperture` with things at several depths, or `blur` on the rest |
| A real recording | `import_asset`, then a `recording` layer: `from` skips the start, `speed` 1.5 to 3 for the dull parts |

An arrow for the cursor: a path `M0 0V40L11 31L18 47L25 44L18 28H32Z`, width 32, height 47, anchorX 0, anchorY 0, white with a dark stroke of 2. Put it last in the list, and give it `is3D` when the window is 3D.

## Order of a product shot
1. The whole window, turned a little, already moving. 1 s.
2. The camera goes to the place that matters while the cursor is on its way.
3. The click. Half a second later the answer is there: a number, a card, a tick.
4. Hold the answer for a second, then leave through it.

## Example
A window arrives, the cursor clicks, and the number it changes counts up while the camera goes in.
```json
{"commands": [
  {"op": "addScene", "scene": {"id": "app", "name": "The app", "duration": 4.5,
    "background": {"kind": "linear", "from": [0, 0], "to": [1, 1], "stops": [{"at": 0, "color": "#14131f"}, {"at": 1, "color": "#2a2550"}]},
    "camera": {"x": {"keys": [{"t": 0, "v": -40, "ease": "linear"}, {"t": 4.5, "v": 40}]}, "moves": [{"id": "in", "move": "zoomTo", "at": 1.6, "duration": 1.4, "params": {"to": "card", "fill": 0.5}}]},
    "layers": [
      {"type": "group", "id": "window", "name": "Window", "is3D": true, "transform": {"rotateY": {"keys": [{"t": 0, "v": -16}, {"t": 4.5, "v": -4}]}},
       "effects": [{"id": "sh", "effect": "shadow", "params": {"blur": 80, "y": 40}}],
       "moves": [{"id": "in", "move": "slide", "duration": 0.9, "params": {"distance": 200}}]},
      {"type": "shape", "id": "back", "name": "Window back", "parent": "window", "is3D": true, "width": 1200, "height": 700, "radius": 26, "fill": {"kind": "solid", "color": "#f7f6fb"}},
      {"type": "shape", "id": "side", "name": "Sidebar", "parent": "window", "is3D": true, "width": 220, "height": 700, "radius": 26, "fill": {"kind": "solid", "color": "#e9e6f5"}, "transform": {"x": -490}},
      {"type": "shape", "id": "card", "name": "Card", "parent": "window", "is3D": true, "width": 420, "height": 260, "radius": 20, "fill": {"kind": "solid", "color": "#ffffff"}, "stroke": {"width": 2, "color": "#dcd7f0"}, "transform": {"x": -80, "y": -90}},
      {"type": "text", "id": "label", "name": "Label", "parent": "card", "is3D": true, "text": "Hours saved", "size": 30, "weight": 500, "fill": {"kind": "solid", "color": "#5d5876"}, "transform": {"y": -70}},
      {"type": "text", "id": "number", "name": "Number", "parent": "card", "is3D": true, "text": "1,284", "size": 110, "fill": {"kind": "solid", "color": "#17142b"}, "transform": {"y": 30},
       "moves": [{"id": "up", "move": "counter", "at": 1.9, "duration": 1.2, "params": {"from": 312}}]},
      {"type": "shape", "id": "button", "name": "Button", "parent": "window", "is3D": true, "width": 220, "height": 70, "radius": 35, "fill": {"kind": "solid", "color": "#5b3df5"}, "transform": {"x": 380, "y": 230}},
      {"type": "text", "id": "run", "name": "Button text", "parent": "button", "is3D": true, "text": "Run it", "size": 32, "weight": 600},
      {"type": "shape", "id": "hand", "name": "Cursor", "is3D": true, "shape": "path", "path": "M0 0V40L11 31L18 47L25 44L18 28H32Z", "width": 32, "height": 47, "fill": {"kind": "solid", "color": "#ffffff"}, "stroke": {"width": 2, "color": "#17142b"},
       "transform": {"x": 760, "y": 480, "anchorX": 0, "anchorY": 0},
       "moves": [{"id": "go", "move": "cursor", "at": 0.7, "duration": 1.5, "params": {"to": "button"}}]}
    ]}}
]}
```

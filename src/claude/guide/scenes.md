# Scenes, transitions and what stays

A video is a row of scenes. Each has its own layers, camera, physics and background. What should not start again at every cut lives across all scenes.

## Transitions
Set on the scene that ends: `{"op": "setScene", "scene": "one", "set": {"transition": {"type": "push", "duration": 0.6}}}`. It runs half before and half after the cut, so nothing gets longer. Both scenes go on moving during it: a layer whose entrance starts at 0 is already half way when the cut comes.

| Type | For |
|---|---|
| `push` | the next step of the same story; keep one direction throughout |
| `zoomThrough` | going deeper: put `x`, `y` on the button or word that leads on |
| `matchMove` | the same thing again, in another place or size. The strongest one |
| `maskWipe` | a brand moment, from a line, a circle or your own shape such as the logo |
| `blur` | calm; a change of mood |
| `lightSweep` | once, before the name |

- A hard cut is a choice too, and the right one for most beats. Two or three transitions in 20 seconds are enough.
- 0.4 to 0.8 s. The scene still needs time to stand between two of them.
- **Match move:** `"pairs": [{"from": "card", "to": "hero"}]`, a layer of this scene and one of the next. They may differ in size, colour, words and even in kind. The pair moves; everything else fades. Give the two the same shape at the cut, and the eye believes that it is one thing. Take `pairs` from things that hold still around the cut: no entrance on the second one.

## Across all scenes
The scene `overlay` is always there. Its layers run in project time over every scene and every transition: a logo in the corner, a progress line, a frame, captions. `{"op": "addLayer", "scene": "overlay", "layer": {…}}`.
- `"behind": true` puts a layer under the scenes instead. It shows where a scene has no background of its own: `"background": null`. One living background under the whole video joins it better than any transition.
- Add the scenes first: these layers last as long as the video.
- They have no camera of the scenes, and other layers cannot point at them.
- Let it leave: end the logo in the corner when the large one comes.

## Looks for everything
An `adjustment` layer has effects that work on all layers under it. In `overlay` it covers the whole video: `adjust` for one grade, `grain` at 0.05. Keep to one.

## Example
A small card grows into the next scene, over one background that never stops.
```json
{"commands": [
  {"op": "addScene", "scene": {"id": "one", "name": "The card", "duration": 2.6, "background": null,
    "transition": {"type": "matchMove", "duration": 0.7, "pairs": [{"from": "card", "to": "hero"}]},
    "layers": [
      {"type": "text", "id": "say", "name": "Line", "text": "Every plan starts small.", "size": 96, "weight": 600, "tracking": -20, "transform": {"y": -200}, "moves": [{"id": "in", "move": "wordCascade", "duration": 0.8}]},
      {"type": "shape", "id": "card", "name": "Card", "width": 300, "height": 180, "radius": 24, "fill": {"kind": "solid", "color": "#ffb454"}, "transform": {"y": {"keys": [{"t": 0, "v": 170}, {"t": 2.6, "v": 130}]}},
       "moves": [{"id": "in", "move": "pop", "at": 0.5, "duration": 0.7}]}
    ]}},
  {"op": "addScene", "scene": {"id": "two", "name": "The plan", "duration": 2.6, "background": null,
    "layers": [
      {"type": "shape", "id": "hero", "name": "Card, large", "width": 1300, "height": 640, "radius": 48, "fill": {"kind": "solid", "color": "#ffb454"}, "transform": {"scaleX": {"keys": [{"t": 0.4, "v": 1}, {"t": 2.6, "v": 1.06}]}, "scaleY": {"keys": [{"t": 0.4, "v": 1}, {"t": 2.6, "v": 1.06}]}}},
      {"type": "text", "id": "big", "name": "Line two", "text": "Yours ships Friday.", "size": 130, "weight": 700, "tracking": -30, "fill": {"kind": "solid", "color": "#1a1230"}, "moves": [{"id": "in", "move": "lineReveal", "at": 0.3, "duration": 0.7, "params": {"unit": "word"}}]}
    ]}},
  {"op": "addLayer", "scene": "overlay", "layer": {"type": "shape", "id": "sky", "name": "Background", "behind": true, "width": 1920, "height": 1080,
    "effects": [{"id": "f", "effect": "flowGradient", "params": {"color1": "#0b0d1c", "color2": "#1b1f4b", "color3": "#3a1f5c", "color4": "#0e2a47", "speed": 0.5}}]}}
]}
```

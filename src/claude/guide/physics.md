# Physics and particles

Weight sells a joke, a win and a number. Use it for one moment; when everything falls, nothing does.

## Letters or things
- `physicsDrop` is a move on one text: its letters fall, bounce and spring into place. Nothing to set up. It knows only its own letters.
- For everything else the scene has `physics`, and each layer that takes part has a `body`.

## The scene
`{"op": "setScene", "scene": "s", "set": {"physics": {"at": 0.4, "duration": 3, "gravityY": 2400, "walls": "floor"}}}`
- `at` and `duration` (up to 20 s) say when it runs. Before, everything stands where its own keys have it; afterwards it stays where it ended.
- `floor` is a y from the frame's centre; left out, it is the bottom of the frame. `walls` `box` closes the sides as well.
- `bursts` push everything away from a point: `{"id": "b", "at": 1.2, "x": 0, "y": 200, "force": 1800, "radius": 700}`.

## A body
- `loose` falls and is pushed. `fixed` follows its own keyframes and moves and pushes what it meets: a ball that you animate, a bar, the card that the letters land on.
- `shape`: `box`, `circle`, or `letters` for a text whose letters each are a body.
- `bounce` 0.2 to 0.5. `weight` only counts between two things that meet.
- `spring` 60 to 300 pulls a layer back to where its own keys have it, and takes gravity away: a word that is hit and comes back. More `damping`, less swinging.
- `attract` on a layer pulls loose ones towards it; below 0 it pushes.
- `pushX`, `pushY` and `spin` are the speed at the start.
- Only flat layers: not in 3D.

Squash and stretch, sounds and flashes need the moment of contact. `look` at a sheet around it with 12 frames in 0.5 s, and set the key where it touches.

## Particles
A layer of type `particles`: many small things that start in an area of `width` by `height`.
- `burst` sends out `amount` at once, at the layer's `start`. `stream` sends out `amount` a second; `"warm": true` as if it had always run.
- `angle` -90 is up. `spread` is the fan in degrees, 360 for all around.
- **Confetti:** burst, `confetti`, amount 160, speed 1500, angle -90, spread 70, gravity 1500, drag 1.4, life 3, size 22, spin 400, four brand colours. Start it on the hit, from behind what is being cheered.
- **Dust in light:** stream, `dot`, amount 14, speed 12, spread 360, life 8, size 4, opacityIn 0.4, opacityOut 0.4, warm, blend `screen`.
- **Sparks on a click:** burst, `streak`, amount 14, speed 600, spread 360, drag 5, life 0.5, size 10, sizeEnd 0.
- Stay under 3,000 at a time.

## Example
A word is knocked about by a ball, springs back, and confetti goes off.
```json
{"commands": [
  {"op": "addScene", "scene": {"id": "win", "name": "The win", "duration": 4, "background": {"kind": "solid", "color": "#ffd84d"},
    "physics": {"at": 0, "duration": 4, "walls": "none"},
    "layers": [
      {"type": "particles", "id": "confetti", "name": "Confetti", "start": 1.4, "mode": "burst", "shape": "confetti", "amount": 160, "width": 700, "height": 40, "speed": 1500, "angle": -90, "spread": 70, "gravity": 1500, "drag": 1.4, "life": 2.6, "size": 24, "sizeEnd": 24, "spin": 400, "colors": ["#ff6b4a", "#3d5afe", "#17c3a6", "#ffffff"], "transform": {"y": 200}},
      {"type": "text", "id": "done", "name": "Word", "text": "Done!", "size": 380, "weight": 900, "tracking": 20, "fill": {"kind": "solid", "color": "#1d1a2b"},
       "body": {"type": "loose", "shape": "letters", "spring": 90, "damping": 5, "bounce": 0.4}},
      {"type": "shape", "id": "ball", "name": "Ball", "shape": "ellipse", "width": 190, "height": 190, "fill": {"kind": "solid", "color": "#ff6b4a"},
       "transform": {"x": {"keys": [{"t": 0.2, "v": -1200, "ease": "linear"}, {"t": 2, "v": 1300, "ease": "linear"}]}, "y": {"keys": [{"t": 0.2, "v": -260, "ease": {"bezier": [0.5, 0, 1, 1]}}, {"t": 1.1, "v": 60, "ease": {"bezier": [0, 0, 0.5, 1]}}, {"t": 2, "v": -300}]}},
       "body": {"type": "fixed", "shape": "circle"}}
    ]}}
]}
```

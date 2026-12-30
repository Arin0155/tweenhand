# Sound and markers

Half of what feels like good motion is heard. Cut to the music, and give the two or three strongest moments a sound of their own.

## Bring it in
`import_asset` with a wav, mp3 or m4a up to 200 MB gives the path and the length. Then `setProject`:
- `audio.music`: one track, from `at` in the video, starting `from` seconds into the file. It is cut to the length of the video, so give it a `fadeOut` of about 1 s.
- `audio.sounds`: effects, each with its own `at`, in **project time**, not in the time of a scene.
- `volume` 1 is as it is in the file, 2 is twice as loud. Music at 0.5 to 0.7 under effects at 0.8 to 1. The export holds loud moments back so that nothing cracks.
- Send one sound as `{"audio": {"sounds": {"tick": {"id": "tick", "asset": "assets/tick.wav", "at": 1.7}}}}`: that adds it, or changes it, and leaves the others alone. A list replaces all of them.

You cannot hear it. Ask the user for the beats, or for the tempo: at 120 beats a minute one comes every 0.5 s, a bar is 2 s. Say plainly that you set the timing by numbers.

## Markers
A marker is a named time in the video. The user sets them with M while listening, and `read_project` prints them.
- When there are markers, the user has told you where the beats are. Put cuts, landings and bursts on them before anything else.
- A layer's times count from its scene: marker time minus the start of the scene. A move that lands (`scalePunch`, `pop`) starts so that it **arrives** on the marker, about 40 % of its length earlier. A cut sits exactly on it.
- `check` names markers at which nothing happens.
- Set your own for the moments you build around: `{"markers": {"drop": {"id": "drop", "t": 6, "name": "Drop"}}}`.

## Where sounds go
- **A click** exactly when the cursor clicks: `at` of the move plus 80 % of its length, plus the start of the scene.
- **A whoosh** peaks in the middle of the fast move, so it starts before it.
- **A hit** on the frame where the thing lands, never late. If in doubt, one frame early.
- Three to six effects in 20 seconds. The same move twice gets the same sound twice, a little quieter.
- Leave a moment without music before the name: end the music there, or lower it.

## Example
Two scenes cut on the bar, a click where the cursor clicks, and a marker on the cut.
```json
{"commands": [
  {"op": "setProject", "set": {
    "audio": {"music": {"id": "music", "name": "Beat", "asset": "assets/music.wav", "volume": 0.6, "fadeOut": 1},
      "sounds": [{"id": "click", "name": "Click", "asset": "assets/click.wav", "at": 1.2}]},
    "markers": [{"id": "bar2", "t": 2, "name": "Bar 2"}]}},
  {"op": "addScene", "scene": {"id": "ask", "name": "The click", "duration": 2, "background": {"kind": "solid", "color": "#f4f1ea"},
    "layers": [
      {"type": "shape", "id": "button", "name": "Button", "width": 560, "height": 170, "radius": 85, "fill": {"kind": "solid", "color": "#1c5cff"}, "moves": [{"id": "in", "move": "pop", "duration": 0.5}]},
      {"type": "text", "id": "go", "name": "Button text", "parent": "button", "text": "Start", "size": 84, "weight": 650},
      {"type": "shape", "id": "hand", "name": "Cursor", "shape": "path", "path": "M0 0V40L11 31L18 47L25 44L18 28H32Z", "width": 32, "height": 47, "fill": {"kind": "solid", "color": "#ffffff"}, "stroke": {"width": 2, "color": "#111111"},
       "transform": {"x": 700, "y": 460, "anchorX": 0, "anchorY": 0, "scaleX": 2, "scaleY": 2}, "moves": [{"id": "to", "move": "cursor", "at": 0.2, "duration": 1.25, "params": {"to": "button", "pointX": 0.75, "pointY": 0.6}}]}
    ]}},
  {"op": "addScene", "scene": {"id": "go2", "name": "The answer", "duration": 2, "background": {"kind": "solid", "color": "#1c5cff"},
    "layers": [
      {"type": "text", "id": "word", "name": "Word", "text": "Go.", "size": 460, "weight": 850, "tracking": -30, "transform": {"scaleX": {"keys": [{"t": 0, "v": 1.1, "ease": {"bezier": [0.16, 1, 0.3, 1]}}, {"t": 2, "v": 1.2}]}, "scaleY": {"keys": [{"t": 0, "v": 1.1, "ease": {"bezier": [0.16, 1, 0.3, 1]}}, {"t": 2, "v": 1.2}]}}, "moves": [{"id": "in", "move": "scalePunch", "duration": 0.5}]}
    ]}}
]}
```

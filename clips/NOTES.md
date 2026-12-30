# Clips

## The launch clip (stage 3)
`launch` is 20 s for the same made-up product, 1920x1080, 60 fps, made only with Claude's tools. It is there to use the whole toolkit once: a rebuilt dashboard, typing, two cursor clicks, a glass note, a counter, a zoom to a detail, a match move, a card stack with a focus pull, letters that a ball hits, confetti on a marker, a wipe in the shape of the logo, and an SVG logo with grain across all scenes. Its music and effects are plain tones made with ffmpeg, there to show timing, not to be listened to.

- In the app at half size it plays at 60 pictures a second (99.9 % of them within 33 ms); at full size 91 % are, and the people scene with its focus blur is the slow part.
- **Export it with the app** (`clips/out/relay-launch-app.mp4`, just under 4 min). Claude's own export has no graphics chip and would need over an hour: grain over the whole frame alone takes 0.7 s, 16 times a frame.

What it brought to light, fixed with a test each: `check` measured words on a card together with the card, and called a card stack and a camera on its way to a detail mistakes; a word with physics that came in large kept its letters pushed apart.

## Stage 1 clips

Same words in all three: *Meetings end. Work doesn't. Relay turns talk into done. Relay.* Relay is a made-up product. Each clip is 10 s, 1920x1080, 60 fps, made only with the tools in `src/claude`. Render one with:

`node scripts/call.ts export '{"dir":"<full path>/clips/clean","out":"<full path>/clips/out/relay-clean.mp4"}'`

| Clip | Idea | Shows |
|---|---|---|
| `clean` | One light writes each line and becomes its full stop, then the name's | 3D camera, light through text mattes, blur, weight and wave moves, grain |
| `bold` | Hard cuts, type edge to edge, a baton that turns every colour over | Two custom effects (`slice`, `halftone`), masks, colour split, fast motion blur |
| `playful` | A ball knocks the words down, runs along them, turns talk into done | Letter physics, springs, squash and stretch, groups |

## Fonts
All three are under the SIL Open Font License 1.1 (read from the font files), which allows use in videos: Manrope (`clean`), Anton (`bold`), Rubik (`playful`). The macOS system font is the app's default but was not used here: Apple's licence limits it to designing for Apple platforms.

## Where the tools got in the way
Fixed while making the clips, each with a test:
- There was no way to line things up with words. `read_project` now prints every layer's box.
- `check` raised false alarms on text with light laid over it, on copies used as mattes, and on text the camera had left behind.

Fixed in stage 2:
- **Export was slow when large blurs or glows moved.** The app draws on the graphics chip. On this Mac, from the tools and from the app (`clips/out/relay-<clip>-app.mp4`):

  | Clip | Tools | App |
  |---|---|---|
  | `playful` | 46 s | 21 s |
  | `bold` | 10 min 25 s | 30 s |
  | `clean` | 35 min | 1 min 14 s |

- **`slice` in `bold` came out different in the app.** Its random numbers used `fract(sin(…))`, which the chip and the processor round differently. It has another random function now, so its cuts sit in other places than in the stage 1 video, and `write_effect` refuses the old trick.
- **Light on words needed a hidden second copy of the words,** and whoever changed the words had to change both. A layer that lends its shape can be shown too now (`matte` with `show`), and `clean` has five layers less with the same pictures.
- **A click on words under a glow took the glow.** Light, glows and see-through fills let a click through to something smaller now.
- **Scenes that begin between two frames** (the last one of `playful`) opened on the last frame of the scene before.

Solved in stage 3: particles instead of 150 drawn specks, balls that hit letters (`body`), and the order of 3D layers under a tilted camera.

Still open:
- **Moves cannot start before the scene does** (`at` is 0 or more), so a scene cannot open with letters already arriving. `bold` starts on one empty red frame because of it.
- **There is no repeater.** Rows of a list or bars of a chart are still written one by one.
- **Contact times are guesswork.** Squash and landing need the same moment typed in four places.
- **`check` does not know style.** It reports the bleeding rows and half-second words in `bold`, which are meant.

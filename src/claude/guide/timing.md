# Timing

## Named easings (settings called `ease`)
| Name | Feels | Bezier for keys |
|---|---|---|
| `glide` | quick arrival, long soft landing: most entrances | 0.16, 1, 0.3, 1 |
| `snappy` | nearly instant, still soft | 0.2, 0.9, 0.1, 1 |
| `smooth` | leaves and lands evenly: camera, position changes | 0.65, 0, 0.35, 1 |
| `accelerate` | exits | 0.7, 0, 0.84, 0 |
| `overshoot` | passes the mark once | 0.34, 1.56, 0.64, 1 |
| `bouncy` | spring 320 / 15 / 1 | use a spring |
| `soft` | spring 120 / 18 / 1 | use a spring |
| `linear` | endless drifts, typing, turning | |

Things that enter slow down. Things that leave speed up. Things that travel do both. Linear is only for motion with no beginning or end in view.

## Durations
- UI-size elements 0.25 to 0.5 s; titles 0.6 to 1.0 s; full-frame changes 0.5 to 0.8 s; camera moves for as long as the scene.
- Exits take about 60% of the entrance.
- Fast moves need distance: 600 px in 0.3 s is lively, 40 px in 0.3 s is a twitch.

## Rhythm
- Vary it. Three beats of equal length feel like a slideshow: try long, short, short, long.
- Leave 0.2 to 0.5 s of near stillness before the most important moment. The pause is what makes it land.
- Overlap: the next thing starts while the last one is still settling, 0.1 to 0.2 s before it is done.
- Follow through: attached things arrive 0.05 to 0.1 s after what carries them.
- Start scenes already moving. An empty first frame is a mistake unless it is a held breath.
- The last frame is a poster. Hold the finished name for at least 1.2 s.

## Cuts and hand-overs
A cut is hidden by motion: cut in the middle of a fast move, and carry on in the same direction and speed on the other side. Otherwise carry one thing across (a colour, a shape, a word in the same place). `matchMove` does that for you, and `zoomThrough` flies through the thing that leads on; see `scenes`. Two scenes joined by a fade alone is the weakest choice.

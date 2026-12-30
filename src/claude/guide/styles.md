# Three styles

Pick one for the whole piece and take it all the way. Mixing them makes all three look like accidents. If the user gives brand colours or fonts, those replace the ones here.

## Clean and premium
A keynote. Confidence through restraint: one idea on screen at a time.
- **Type:** a neutral grotesque (System, Inter, Manrope), weight 500 to 650, size 120 to 220, tracking -25 to -40. Sentence case.
- **Palette:** near-black `#08080c` or warm white `#f6f5f2`, one text colour, one light source of colour that glows instead of filling. No pure `#000000` with `#ffffff`.
- **Easing:** `glide` and `smooth`; no springs and no overshoot.
- **Durations:** entrances 0.8 to 1.2 s, scenes 2 to 3.5 s.
- **Camera:** always drifting: zoom 1 to 1.05 over the scene, or a slow tilt of 4 to 8 degrees over layers at several depths.
- **Moves:** `lineReveal`, `blurIn`, `wordCascade`, `weightShift`, `trackingExpand`; `lightSweep` once, on the name.
- **Light:** a large, very soft radial gradient or `flowGradient` behind, `grain` at 0.04 to 0.08, `glow` low. Light should seem to come from somewhere and to move.
- **Avoid:** `scalePunch`, `physicsDrop`, `colorSplit`, strokes, more than one accent, everything in the exact centre at one size.

## Bold and fast
A trailer. Every cut is a decision.
- **Type:** one heavy or condensed face (Anton, Archivo Black, System 900), capitals, so large that it bleeds off the frame or fills it edge to edge. Then suddenly tiny. Leading 0.85 to 0.95.
- **Palette:** two or three flat colours at full strength; swap background and text colour on cuts. No gradients.
- **Easing:** `snappy`, `accelerate` into cuts, `overshoot` on hits. Holds between.
- **Durations:** moves of 4 to 12 frames, scenes 0.4 to 1.4 s, then one that dares to wait.
- **Camera:** whip pans, crash zooms with `zoomBlur`, a 2 or 3 degree roll. It moves on hits, not all the time.
- **Moves:** `scalePunch`, `lineReveal` with a rotate, hard cuts with no move at all, `explode` for one moment.
- **Extras:** blocks of colour that wipe the frame, repeated lines of the same word sliding opposite ways, `directionalBlur` along the travel, `colorSplit` for 3 to 6 frames on impacts.
- **Avoid:** fades, soft shadows, glow, long eases, centred medium type, equal scene lengths.

## Playful and physical
Things have weight, and they enjoy it.
- **Type:** round or characterful and heavy (Fredoka, Baloo 2, Rubik, System 800), lower case is welcome, size 160 to 320.
- **Palette:** a bright flat background and three friends to it, such as `#ffd84d`, `#ff6b4a`, `#3d5afe`, `#17c3a6`, with a dark ink `#1d1a2b` for the words. Change the background with the scene.
- **Easing:** springs everywhere (`bouncy`, `soft`), `accelerate` for falls.
- **Durations:** entrances 0.5 to 0.9 s, physics 2 s or more, scenes 1.8 to 3 s.
- **Camera:** mostly still, so that the things move against it. A small bump on a heavy landing.
- **Moves:** `physicsDrop`, `scalePunch`, `wave`, `explode`; `pop` for things, `physics` with springs for words that get hit, confetti once.
- **Extras:** circles, pills and arcs that roll, squash and push the words. Squash and stretch: scaleY 0.8 with scaleX 1.15 for 3 frames on landing. Overlap everything; nothing arrives alone.
- **Avoid:** blur, glow, thin weights, perfect symmetry, anything that stops dead without a settle.

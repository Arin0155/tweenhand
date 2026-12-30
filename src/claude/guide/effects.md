# Effects, masks and camera

Effects run in list order on the layer's finished picture. Put one on a group to treat everything in it as one image. Most settings can be animated with keys. `catalog` lists them all.

## Recipes
- **Living background:** a frame-sized shape with `flowGradient` in near-dark colours, then `grain` 0.05. Slow it to 0.1 to 0.2.
- **Light behind words:** an ellipse 1200 px wide, radial fill from the colour to the same colour with `00` at its end, blend `screen`, drifting slowly.
- **Glass panel:** `glass` on a rect with radius 28 over something colourful that moves. Words go in layers above it.
- **Product card:** rect with radius 28, stroke 1.5 `#ffffff30`, `shadow` with blur 80 and y 40, on a 3D group turned rotateY -18.
- **Focus pull:** 3D layers at several depths, `camera.aperture` 80 to 200 (the blur in pixels at one camera distance from the focus), and `camera.focus` with keys from the z of one to the z of the other. For flat layers: `blur` from 24 to 0 on the one that matters while the other goes from 0 to 24.
- **Hit:** scale lands, and for 4 frames `colorSplit` 24 to 0 and the camera zoom 1.06 to 1.
- **Whip:** move the group a frame width in 0.35 s with `directionalBlur` 0, 400, 0 along the way; cut in the middle.
- **Name shine:** `lightSweep` with position from -0.2 to 1.2 over 0.9 s, once, after it has settled.
- **Colour inside type:** make the gradient or picture a layer with `matte` set to the text.
- **One look for everything:** an `adjustment` layer in front with `adjust`.
- **Wipe:** one mask on a group, a rect path much larger than the frame, its x keyed across. An ellipse mask with `scale` from 0 opens like an iris.
- **Line drawn on:** a path with only a stroke, trimEnd from 0 to 1.

## Camera
`setScene` with `camera`: x, y, zoom, rotation, tiltX, tiltY. Only 3D layers answer to it. Spread layers in depth (z from -400 to 800) and even a 60 px camera move looks rich. Tilt turns the view about the point it looks at.

## Cost
Full-frame `zoomBlur`, `directionalBlur` and large `blur` are the slow ones, above all on layers that also move. Use them for moments. Layers that hold still are drawn once per frame, whatever the motion blur, so a screen of still cards with shadows stays fast.

## Writing your own
Use `write_effect` when no built-in has the look: a halftone, liquid edge, scan, dissolve, kaleidoscope. It is Skia shader language, close to GLSL:
```glsl
uniform shader image;      // the layer's picture; sample with image.eval(p)
uniform float2 size;       // frame size in project pixels
uniform float time;        // seconds into the layer
uniform float amount;      // one uniform per setting you declare; colours are float4
half4 main(float2 p) {     // p is in project pixels from the frame's top left
  half4 c = image.eval(p + float2(sin(p.y / 40 + time * 4) * amount, 0));
  return c;                // colours are premultiplied: never return rgb larger than a
}
```
- `progress` (0 to 1 through the layer) is there too. There is no other input: no files, no second picture.
- Keep loops short and of constant length. A full HD frame must take under 2.5 s; aim for a tenth of that.
- Give `reach`: 0 when the effect never draws outside the picture, otherwise how far in pixels. It saves most of the time.
- Random numbers: `fract(sin(…))` is refused, because the graphics chip and the processor round it differently. Use `float random(float2 p) { float3 q = fract(p.xyx * float3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }`, with whole numbers such as a band or a cell and a seed.
- Smooth every edge over about 1.5 pixels with `smoothstep`, or it will flicker.

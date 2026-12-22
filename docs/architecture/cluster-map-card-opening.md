# Opening the cluster map for the car's card

Applies to the Android Auto and CarPlay maps on display 3, while a warning or card 0 is up.
Status: prototype, installed on the car 2026-12-21, **the opening not seen there yet** (no live map). The pictures made for it are mock-ups.

## The three layers

1. Display 1 (`local:1`, layer stack 1): wallpaper, `InstrumentProjector`. Bottom.
2. The car's own cluster: gauges, energy card, warning popup. Not an Android layer: no such layer is in
   `dumpsys SurfaceFlinger`, where displays 1 and 3 are separate outputs, each with only Impulse's window.
3. Display 3 (`local:4`, layer stack 3): theme, masks, map. Over 1 and 2. The car's lamps still light above it.

SurfaceFlinger cannot show the order between displays, only that Android does not mix them. The order comes from
the car: the masks on display 3 exist to hide the car's gauges, and those gauges show over the wallpaper where
display 3 is transparent. So a map on display 1 does show behind the card. How transparent the car draws the
card's own background is to be confirmed on the car.

## What it does

- `ClusterMapRenderer.setCard(edge)`: the map fades out in the shader (300 ms), on an S-curve over 1274..1498 and
  transparent right of it. 1274 is where the car's middle panel ends. The SurfaceView keeps its size. Before, it was resized to 1498 px, which reallocated its buffers and
  cut in one frame.
- `ClusterMapUnderlay`: a half-size surface on display 1 (323x360 for a full-panel map), over the map window from x 1274. The same renderer draws the
  1/8 frame into it, blurred, at most about 16 times a second and only while the card is up. Light parts of a day map get a soft shade
  around the card (`UNDER_SHADE`), never a flat ceiling (owner, 2026-12-21).
- `MapInsetFade` now copies the masks for the whole opening, not only the fade band, and again when they change.
- One stream, one decoder. Android Auto and CarPlay keep their own renderer. The TextureView fallback is unchanged.
- Debug builds: `setprop debug.impulse.underlay 0` turns the display 1 part off from the next time a map goes live.

## Theme side (VectorGT)

With a map, `.g20-lens` paints a black column, opaque over x 1240..1380, across the band where the map fades. Until
it goes, the new fade is mostly hidden. In `src/vector.css`, drop `:not(.is-projecting)` from:

```css
#g20.card-native .g20-lens,
#g20.is-warning .g20-lens{background:none}
```

The owner approved removing the column (2026-12-21). On card 0 the same element also covers the area around the
card, so check on the car whether the car's blue ring shows there.

## To check on the car

- Fade in and out, a second warning during the fade, card 0 to warning, map ending while a card is up.
- White text over a day map: `UNDER_SHADE`.
- Frame rate with the underlay on and off. Battery and drive type of the car stay hidden at the bottom.

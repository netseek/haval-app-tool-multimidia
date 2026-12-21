# R&R (trial)

A quiet night theme: the speed is a moon over the road, with a wing of light on each side: speed on the left, battery
power on the right in percent (100 % = 140 kW used, or 50 kW recovered, as in G20). Used power has the colour of the
light and turns red at the end of the scale; recovered power is green with a green halo. Inspired by the mood of the "Automotive HMI – Rolls-Royce Car Cluster" concept by AmazingUI on Dribbble; every
picture and shape here is drawn by this repository, and the theme uses no Rolls-Royce name or mark. Contract v1.0, bridge 1.0.2.

| File | Job |
|---|---|
| `src/rr-route.js` | Turn-by-turn: the theme's own arrows, lanes and layout. The shared card still reads the data and is kept off the page |
| `src/rr-stars.js` | The stars: they fly out of the orb, faster and in longer lines as the speed grows. One 1920x340 canvas. Below 50 km/h, parked included, they only float up slowly and twinkle (15 fps, still over a map); from 50 to 200 km/h the warp builds, each streak fading towards its tail over a faint wide glow (motion blur) |
| `src/rr-aurora.js` | Aurora curtains and rising motes streaming out along each wing's lit part towards the tip, in the wing's colour; a fast climb of the needle rushes and spreads them like smoke. Painted on the stars' canvas (no canvas of its own: extra canvases inside the moving wings measured as the cost on the car) |
| `src/rr-gauges.js` | The wings, the breathing light of the orb, and the one loop behind all motion: 30 fps at most, stopped at a standstill. Over a map only the stars and the wings move |
| `src/rr.js` | P R N D, and the orb that moves aside for a map or a route (`is-docked`) |
| `src/rr-colors.js` | The four lights. Names must match `theme.xml` (checked) |
| `src/rr*.css` | Sky, orb, readings; menu; turn-by-turn card |
| `src/rr-menu.js` | The one-line menu. Same interface and same commands to the car as `../G20/src/g20-menu.js` |
| `../G20/src/g20.js` | Car data, warnings, projection, shared with G20 and VectorGT |
| `scripts/bake-sky.py` | Draws `car-bg.png` (wallpaper: a night valley), `assets/sky.webp` (same picture without stars, for the page), and in `assets/mist.css` the light of the wings and of the orb and the edge of the map |
| `scripts/bake-fonts.py` | Draws the three typefaces (`assets/fonts.css`): slim for the speed, scale for the wings, wide for the rest. Menu text is Khand |

```
npm run build   # dist/app.html and Themes/v1.0/RR
npm run check   # needs python + playwright + Chrome
```

## Layouts

- **Card 1, settings**: one line under the right wing, the lines before and after small and faint. UP/DOWN moves, OK
  changes: Condução, Propulsão, Direção, Regeneração, ESP, Luz. Holding OK on Regeneração turns One-Pedal on, on
  Propulsão (HEV) switches the battery reserve.
- **Card 3, climate**: the same line: Temperatura, Ventilação, Automático, Recirculação. OK opens it, UP/DOWN changes the
  value (the next ones show above and below), BACK or OK returns.
- The middle opens in a pool of light, where the car draws its
  own car and lanes.
- **Card 0**: the wing stays whole and passes over the car's own card, which shows inside a round opening lit like the
  orb, dimmed where the two cross. The dark band around it covers the car's blue ring.
- **Turn-by-turn**: no box; it floats on the stars between the wings. Distance, arrow, arrival and trip in one row, street and
  lanes below. Stars are faint behind the text. A street without a manoeuvre (CarPlay) gets no arrow.
- **Notches** (option "Notch na base" in the app, off by default): black shapes behind fuel, odometer and battery, and the
  map runs down to the edge between them. SPORT and HEV have only a shadow.
- **Speed on a route**: the round speed leaves (it is on the head-up display and on the left wing). The option "Velocidade
  com navegação" (Ocultar by default, or Mostrar) keeps it on the left, under the wing. A speed camera alone keeps it.
- **Map**: it lies below the wings like the ground, from side to side (on card 0 and in a warning the app ends it before the car's card), fading out slowly up to the numbers, a little darker behind the menu and at the foot; the sky and its stars stay above.
- **Map without a route**: the orb and the wings stay in their usual places. **Route**: the orb travels to the left, under the wing, the wings start further out and the turn-by-turn card
  takes the top of the middle.
- **Warning**: nothing of the theme is painted from x 1402 on, except the battery line at the foot. The right wing shortens, or goes when a map is up too.

Try it: open `index.html` in a browser (`?card=0`, `?map=1&route=Faixas`, `?lamps`, `?warning=1`, `?rrNotch=Ligado`, `?rrRouteSpeed=Mostrar`).

A confirmar no carro: the pool of light against the car's real blue ground, the size of the opening on card 0, contrast
in daylight, smoothness with the stars and the masked light moving, and that the car ahead and the lanes stay clear of the orb.

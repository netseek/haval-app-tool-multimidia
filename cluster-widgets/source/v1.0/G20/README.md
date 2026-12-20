# G20

Cluster theme with two angular dials, the map in the centre and its own menu inside the right dial.
Contract v1.0, bridge 1.0.2, published over the air from `cluster-widgets/Themes/v1.0/G20`.

| File | Job |
|---|---|
| `src/g20-geometry.js` | Dial shape (`DIAL_OUTER`), scales, needles. Traced from a head-on photo of the real cluster, and `check-geometry.mjs` holds it there. The inner edge, the right dial and the menu rows' curve (`menuItem`) are computed from it |
| `src/g20-gauges.js` | Draws the dials and moves the needles (30 fps at most, stops when settled) |
| `src/g20-menu.js` | Pages, vehicle settings, A/C page, wheel keys |
| `src/g20-colors.js` | The seven colours. Names must match `theme.xml` (checked) |
| `src/g20-status.js` | Settings and their readings: odometer, temperatures, regeneration bars, driven wheels. Options must match `theme.xml` (checked) |
| `src/g20.js` | Car data, projection and warning state, cleanup |
| `car-bg.png` | Wallpaper, drawn by `scripts/bake-background.py`. Impulse also covers the car's clock, fuel and battery with it (`<nativeMasks>`), so there are no black bars. With the wallpaper off, the black strips in `g20.css` do it |
| `src/g20-demo.js` | Opening `index.html` in a browser: sample data, speed limit sign, READY, ESP and a test panel. Never packaged |
| `src/shared-runtime.js` | Generated from `../shared` by the build |

```
npm run build   # dist/app.html and Themes/v1.0/G20
npm run check   # geometry, runtime, package
```

## Settings

In the app: Telas, G20's settings. Colour is also on the theme's own Aparência page.

| Setting | Options (first is the default) |
|---|---|
| Cor | Vermelho Sport, Vermelho GT, Azul Oceano, Azul Escuro, Verde, Âmbar, Roxo |
| Hodômetro | on, off (the gear, clock and mode then move down) |
| Temperatura | Externa, Interna, Externa e Interna, Nenhuma (`EXT` / `INT` before the value) |
| Indicador de Regen | Barras e Texto, Barras, Nenhum. One bar low, two normal, three high and One-Pedal; brighter while power is recovered |
| Indicador de Tração | Rodas e Texto, Rodas, Texto, Nenhum. `4x4` when both axles drive, `4x2` when one does. Wheels around the gear, front axle on top: white drives, green recovers, grey rests. Hidden when `haval.power.flow` has no reading |

Nothing readable sits at the top: the steering wheel hides the corners.

A map also fills the inside of the dials: black only outside their curve, a soft shadow along it, and a shade behind the
digits, the menu and the car's READY and ESP, which a light day map would swallow ("Mapa claro" in the demo).

## Test

1. Browser: open `index.html?map=1`. The panel below the cluster has the wheel keys, the cards, the map, a car
   warning, a car that does not answer, the colours, the settings and the readings. It also shows the car's own graphics below the
   page, the wallpaper, and what the steering wheel hides (grey) with its margin (yellow). Keyboard: arrows, Enter, Esc, Shift for a
   long press; 0, 1 and 3 change the card. Any state can be opened directly:
   `index.html?map=1&speed=72&kw=46&color=Roxo&card=1&keys=DOWN,ENTER`.
2. Theme Lab: `npm run dev` in `cluster-widgets`, then pick G20.
3. Car, debug build of the app: `scripts/Deploy-Theme-To-Car.ps1`.

Menu: UP/DOWN change page. Potência (OK: graph), Viagem (OK: A/B, hold on B: reset), Pneus,
Veículo (OK: list), Aparência (OK: colours; moving previews, OK keeps it and closes, BACK cancels). BACK goes up one level. Card 3 is the A/C page.
On card 0 the right dial frames the car's card: the white edge stays, the rest dissolves around a round opening
(`g20-yields`, `g20-lens`), and power and engine speed move to its left. A warning gets the same without the
opening: nothing dark is drawn from x 1402 on, because the car may use all of it.

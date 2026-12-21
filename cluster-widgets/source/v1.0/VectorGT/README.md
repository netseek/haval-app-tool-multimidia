# VectorGT 1.0.40

A BMW-inspired v1.0 instrument theme for the 1920 × 720 cluster. Minimum bridge 1.0.2.
The centre holds the instrument menu below the navigation card. During projection the menu moves to the right and the gear moves up. The host owns card selection.
With a map the speed unit sits below the digits. The compact gear sits inside the right dial at x=1368, below the lamp strip. Auxiliary power remains at x=1440. The menu sits at x=1498. Auxiliary power sits above the menu to leave the
climate controls and steering hints unobstructed. Card 0 retains its own aperture.
The right dial reports battery electrical power (voltage × current / 1000), not engine output.
The right gauge uses G20 reference limits of 140 kW for 100% discharge and
50 kW for 100% recovery. Recovery is negative. The percentage saturates at
either limit. The smaller kW reading and history graph retain physical units.
The speed scale spans 0 to 200 km/h. Digits continue beyond the scale. Missing data clears the pointer and shows dashes.

Open index.html locally for sample data. Use the drive selector below the display
and move the speed and kW sliders. Try ?mode=eco&speed=64&kw=-32 or ?mode=sport&speed=100&kw=92.
Use ?noback to hide the simulated host wallpaper. The theme also paints the
same artwork inside its opaque centre card only. Entorno, card 0, warnings
and the projected map keep this window transparent. Run
`python bake-background.py` with NumPy and Pillow to regenerate the static
1920 x 720 car-bg.png before building. The blue gradient is a single indexed PNG.
The opaque Sport card tints it red. The host wallpaper stays blue behind OEM content.
SVG highlights reuse the existing fill paths. Horizontal dial caps stop before the black navigation notch.
 The host uses the v1 native masks.
In the standalone demo select Prisma, Fluxo or Matriz in Fundo VectorGT
or use ?fundo=prisma, ?fundo=fluxo or ?fundo=matriz. The three WebP files are rendered offline
by python bake-studies.py. The package embeds them for the WebView and also
ships them for the native theme wallpaper via setThemeBackground.
Use ?lamps&mode=eco&keys=DOWN to preview Entorno with the known OEM lamps.
 Try ?map=1&speed=72&kw=-24&keys=DOWN,DOWN,DOWN for a
trip over the sample map. The signs, READY, ESP and map in this demo are stand-ins only.
For Theme Lab run npm run dev in cluster-widgets and open /?theme=VectorGT.
For standalone testing open index.html, select Mapa, then Mapa claro to change
the background. The VectorGT row holds route, drive mode, propulsion and odometer.
The 1920 x 720 layout reserves a centred 1440 x 540 app window (240, 90).
Android Auto uses the vertical bounds unless overridden by custom settings.
Its video crop is host-controlled. The side fades expose the map beneath the gauges
with soft shading behind speed and menu text, peaking at 16% opacity.

- Card 1 opens on 01 Velocidade, with central speed, two illuminated blades
  and a triangular backdrop. Down selects 02 Entorno, 03 Power, 06 Trip,
  08 Configurações. Back while paging returns to speed.
- Home or Back at rest opens the category picker. Up/Down changes category,
  Enter or three seconds confirms. Content reopens the list. Layout offers
  Normal and Lateral. Lateral uses one speed rail and a larger right widget.
  The layout is session-only and suspended during projection, warnings and
  other cards. A second Home selects Entorno inside card 1. Only the vehicle
  can enter actual OEM or AC via Left/Right. Browser keys 0/1/3 simulate cards.
  Try ?mode=normal&keys=HOME,DOWN,ENTER,DOWN,ENTER,DOWN,DOWN,DOWN for Lateral Trip.
  Trip is trip A. OK switches between Trip and Trip B.
  Navigation, dynamics and media are dimmed previews skipped by the wheel.
  After 2.6 seconds or confirmation, regular menu labels and upper bars fade.
  Lower bars light up at 95 ms intervals. The selected number and name stay
  at the last slot except in the clean central speed view. Further wheel input cancels the transition. With a map,
  the compact title remains above the card and all bars remain in place.
  Try `?map=1&keys=DOWN,DOWN,DOWN&regen=1` to see the compact selector.
  REGEN bars show the setting independently of the moving power fill.
  Low (2), normal (0) and high (1) light one, two and three green bars.
  One-Pedal uses three blue bars. Missing levels leave all bars dark.
  Try `?mode=sport&regen=1&keys=DOWN,DOWN&route=Faixas`. Lane arrows
  occupy a separate tab below the navigation frame.
  Entorno (Up from Power) clears the centre for the OEM lane and vehicle view.
  The host controls which detections are available. Active projection takes
  precedence. Card 0 retains its distinct right-side aperture.
  Try `?ev&mode=eco&route=Faixas`.
  Enter opens the graph, switches trips or selects a list entry. Escape goes back.
- In Configurações press Enter, then choose Cor or Fundo and press Enter.
  Up/Down previews locally. Enter saves and Back cancels. Both return to the same row. The same
  vectorGTProfile and vectorGTWallpaper preferences are available in Telas.
  Cor and Fundo follow the five vehicle settings. Adaptativo uses
  blue by default, red in Sport and emerald green in Eco. Three fixed colours are available.
- 0 and 3 simulate the host's native and climate cards in the standalone demo.
  Card 3 places temperature and fan side by side above the OEM lane view.
  With projection active, the controls move inside the right dial.
  AUTO and RECIRCULAR flank MAX-AUTO, which appears only on the host's
  maxauto signal. The shortcut hint fades after four seconds. Command
  feedback stays visible independently of the hint.
  Vehicle commands in this demo are simulated.

## Projection and directions

Map changes stagger the existing mirrored facets by 45 ms per station, with the
outer row offset by 22 ms. Each fades for 300 ms. The sweep ends within 840 ms.
The centre mask reveals the map on entry. The host controls the map surface.
On exit the theme covers the original lane immediately and restores its horizon.
The menu and gear move with transforms. No per-frame JavaScript or layout reads
are added. A single replaceable 920 ms deadline clears the temporary state.
Reduced motion and OEM takeovers skip the sweep.

The v1.0 theme requests TurnByTurn owner="theme". G20 uses the existing host
ownership check. Host and disabled selections mount no theme card. The shared
logic retains text-only directions, radar priority, lanes and roundabout exits.
VectorGT supplies the borderless black notch and directional SVGs. Try
`?ev&mode=eco&route=Faixas&map=1` or `?card=0&route=Faixas`.
When the native card or a warning owns the centre without a map, the lower
window stays clear through y=666 and the odometer or clock starts at y=670.
Custom cards retain their opaque backing.

## Development

Keep the sibling G20, ApexGT and shared sources available. VectorGT uses G20's
styles, telemetry controller, steering menu, browser demo and shared-runtime generator.
The G20-prefixed DOM and globals are intentional. The preference is vectorGTProfile.
The package runs independently once built.

The scale folds outward near 118 km/h and 41%. The outer track, needle and fill
share the same rounded C in src/rails.js. The lower and upper slopes are
128/275 and 240/191 horizontal pixels per vertical pixel. The fuel and EV bars follow
the lower tangent. Their percentages and remaining distances are stacked on that same
slope, with horizontal text. During a warning the battery values share the bottom row.
The amber lamp area (x 0–62, y 396–474) and upper lamp margins in check.py are
photo estimates for 1920 × 720. Verify these limits on the vehicle.

Normal has a single glass panel, Sport has two stepped blades and
Eco has a narrow panel with separated recovery segments. These are adaptations for
the Haval's fixed foreground. Main gauge fills still respect the selected palette.

The lower metal frame follows the same tangent to y=706. The driving mode and
propulsion sit at y=669 under the gold sill. The gold notch is 46 px high.
The black OEM variant starts at y=670. The white rims end before these labels. Hodômetro in the theme settings defaults to
on. The notch uses the existing clock when vectorGTOdometer is off, the host sends
enableOdometer=false or the distance is unavailable. A zero reading is valid.
The standalone demo has the same checkbox and accepts ?mode=eco&odo=0.

Card 0 and the lateral layout share a single diagonal rail and centre
the speed and unit beside it at x=700, clear of the factory lane marker. Projection keeps the left C to clear the map. Both
variants release the right dial immediately, retaining battery, gear and power.
The lateral rail has gold trim above and below, clear of the centre lane window.
It opens over 810 ms and retracts in 380 ms. Both dials start fading in at
240 ms. SVG stroke offsets and CSS clips reveal the rail without scaling it. The selected card 1 layout survives card changes. The native aperture is centred at (1633,420)
and fades to black at radii 185 and 196. Warnings take priority and release the
original area. Check ?card=0, ?card=0&map=1 and ?card=0&warning=1 on the demo.

The status render hook supplies raw vehicle speed, electrical power, engine RPM
and drive mode to both insets. Normal uses the left highlight for positive
acceleration and the right for electrical load. Speed changes are sampled at least
100 ms apart and less than 1.5 s apart. A pulse expires after 480 ms. Below
−3 kW above 2 km/h the right highlight returns down the blade in cyan (mint in Eco). Charging
can include energy supplied by the engine.

Sport blends 80% of normalized battery draw and 45% of normalized RPM, capped
at full brightness. The 4–124 kW and 0–5000 RPM ranges are visual tuning values.
The left blade keeps its acceleration pulse above a lower sustained glow.
Eco shifts to brighter green below 20 kWh/100 km (34 usable kWh over 170 km). The estimate
is 100 × battery kW / raw km/h for nonnegative power at 10 km/h or faster.
Only Eco in EV (propulsion 3) shows the consumption leaf.
The cue sits under Power, moving beside the odometer or clock when the map or another card occupies the centre.
The green leaf fades into a dry red leaf at 20 kWh/100 km. Its glow pulses twice.
It returns to green below 19.5 to limit flicker. These are
theme targets. Charging, missing readings, warnings and speeds below 10 km/h
suppress the cue. Preview with `?ev&mode=eco&speed=80&kw=12` or set kW to 24.
It excludes fuel use and does not predict range in hybrid operation.

Normal keeps gear in the right dial. Sport and Eco shrink it below the top edge of the right dial.
The power card centres power at zero or missing RPM. When the engine
starts the RPM fades in and power shifts right (down in projection).
Sport keeps percent in the dial and kW on the power card. Eco uses
the same instantaneous draw estimate as the lighting, with dashes below
10 km/h or for missing telemetry. During battery charging it shows zero
draw above that speed and a separate REGEN reading below −3 kW while moving.
Power flowing into the battery can include engine charging. The projected
menu, native card and warnings retain priority over the mode readout.

In the speed view each side reuses ten main and six secondary facets, clipped
to the two glass outlines. Fixed SVG clips reveal the sheets from outside in,
starting at 460 and 820 ms, with mirrored transforms. No additional animation loop or filters.
Reduced motion skips the slide. The inset gradients are static.

The original lower blades end at y=624 and share their SVG paths with the CSS masks.
The facing edges follow the main C at horizontal offsets of 144 px below the
fold and 182 px above it, mirrored on the right. The glass runs behind the
OEM speed sign and ESP. Both sides keep the same continuous outline and ambient light. Scale labels and ticks stay outside both zones. The inner ends stay anchored at the top and bottom.
The panels narrow toward the fold. Their edge functions position the animated
facets, trim and ticks without per-frame geometry work. Tapered walls and bevels
give both upper and lower glass sections depth. The SVG grain uses multiply.
Each side blends its lights into the glass with screen. A shared static
opacity mask softens the ends of the glass and lighting layers together.
The upper fade follows the cap length for each drive mode. A second mask
fades both lateral edges in local coordinates before mirroring. Each facet has a soft
alpha edge, a randomized pulse and a separate halo with six active levels.
Mirrored facets share their pulse timing and peak. Only the halo responds to each side independently.
The halo expands up to 2.8 times the short axis. The edge gradient is fixed.
Only transform and opacity animate. The twelve telemetry steps select the
brightest facets, in reverse order for recovery. Normal, Sport and Eco take
280, 165 and 420 ms to transition, with 11, 18 and 19 facets per side.
There is one cancellable speed timeout and no JS frame loop.
Reduced motion and cleanup hide the facets.
Projection and reduced mode hide the reflections and perspective lines. The clock and outside temperature
sit beside the range readings. The indicators in the standalone demo belong to the OEM
on Display 3. Check their clearance again after any gauge edits.

The local src/plex-regular.woff2 is based on
app/src/main/res/font/ibm_plex_sans_regular.ttf. Keep it local for the Vite preview.
The build inlines this file in app.html.

Run npm run build here to regenerate src/shared-runtime.js, dist/app.html and the
Themes/v1.0/VectorGT package. Run npm run check with Python, Playwright for Python
and locally installed Google Chrome. Run npm run check in cluster-widgets for the
shared regression suite. Verify overlay clearance and frame pacing in the car before release.

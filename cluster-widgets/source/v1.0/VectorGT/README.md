# VectorGT 1.0.25

A BMW-inspired v1.0 instrument theme for the 1920 × 720 cluster. Minimum bridge 1.0.2.
The centre holds the instrument menu below the navigation card. During projection the menu moves to the right and the gear moves up. The host owns card selection.
With a map the speed unit sits below the digits. Gear and auxiliary power share x=1440 to clear the parking lamp. The menu sits at x=1498. Auxiliary power sits above the menu to leave the
climate controls and steering hints unobstructed. Card 0 retains its own aperture.
The right dial reports battery electrical power (voltage × current / 1000), not engine output.
The right gauge uses G20 reference limits of 140 kW for 100% discharge and
50 kW for 100% recovery. Recovery is negative. The percentage saturates at
either limit. The smaller kW reading and history graph retain physical units.
The speed scale spans 0 to 200 km/h. Digits continue beyond the scale. Missing data clears the pointer and shows dashes.

Open index.html locally for sample data. Use the drive selector below the display
and move the speed and kW sliders. Try ?mode=eco&speed=64&kw=-32 or ?mode=sport&speed=100&kw=92.
Use ?noback for a transparent background. Try ?map=1&speed=72&kw=-24&keys=DOWN for a
trip over the sample map. The signs, READY, ESP and map in this demo are stand-ins only.
For Theme Lab run npm run dev in cluster-widgets and open /?theme=VectorGT.
For standalone testing open index.html, select Mapa, then Mapa claro to change
the background. The VectorGT row holds route, drive mode, propulsion and odometer.
The 1920 x 720 layout reserves a centred 1440 x 540 app window (240, 90).
Android Auto uses the vertical bounds unless overridden by custom settings.
Its video crop is host-controlled. The side fades expose the map beneath the gauges
with soft shading behind speed and menu text, peaking at 16% opacity.

- 1 opens the instrument card. Up/down cycles power, trip, tires, vehicle, appearance and Entorno.
  Two neighbours on each side of the selected page appear for 2.6 seconds.
  The horizontal list fades in and out and wraps at both ends. With guidance
  active the compact selector sits inside the upper right gauge. Lane arrows
  occupy a separate tab below the navigation frame.
  Entorno (Up from Power) clears the centre for the OEM lane and vehicle view.
  The host controls which detections are available. Active projection takes
  precedence. Card 0 retains its distinct right-side aperture.
  Try `?ev&mode=eco&route=Faixas&keys=UP`.
  The tyre page uses G20's
  H6 or H6 GT image at 74% opacity. Try ?keys=DOWN,DOWN&car=gt in the demo.
  Enter opens the graph, switches trips or selects a list entry. Escape goes back.
- Under Aparência press Enter, choose a profile, then Enter to apply. Adaptativo uses
  blue by default, red in Sport and emerald green in Eco. Reduzido keeps pointers and hides
  tick marks and scale numbers. Three fixed colours are available.
- 0 and 3 simulate the host's native and climate cards in the standalone demo.
  Vehicle commands in this demo are simulated.

## Projection and directions

Map changes stagger the existing mirrored facets by 45 ms per station, with the
outer row offset by 22 ms. Each fades for 300 ms. The sweep ends within 840 ms.
The centre mask reveals the map on entry. The host controls the map surface.
On exit the theme covers the original lane immediately and restores its horizon.
The menu and gear move with transforms. No per-frame JavaScript or layout reads
are added. A single replaceable 920 ms deadline clears the temporary state.
Reduced motion, OEM takeovers and the Reduzido profile skip the sweep.

The v1.0 theme requests TurnByTurn owner="theme". G20 uses the existing host
ownership check. Host and disabled selections mount no theme card. The shared
logic retains text-only directions, radar priority, lanes and roundabout exits.
VectorGT supplies the diagonal black frame and directional SVGs. Try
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
propulsion sit beside the central notch. Hodômetro in the theme settings defaults to
on. The notch uses the existing clock when vectorGTOdometer is off, the host sends
enableOdometer=false or the distance is unavailable. A zero reading is valid.
The standalone demo has the same checkbox and accepts ?mode=eco&odo=0.

On card 0 the existing G20 lens covers the stock ring. VectorGT narrows the glass
lip to leave the energy diagram visible, retains the right rim and battery gauge and
moves the power value under the gear. The native aperture is centred at (1633,420)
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

Normal keeps gear in the right dial. Sport and Eco move it to the top.
Sport displays percent and positive RPM with kW on the power card. Eco uses
the same instantaneous draw estimate as the lighting, with dashes below
10 km/h or for missing telemetry. During battery charging it shows zero
draw above that speed and a separate REGEN reading below −3 kW while moving.
Power flowing into the battery can include engine charging. The projected
menu, native card and warnings retain priority over the mode readout.

The lower blades end at y=624 and share their SVG paths with the CSS masks.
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

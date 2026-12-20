# VectorGT 1.0.0

A BMW-inspired v1.0 instrument theme for the 1920 × 720 cluster. Minimum bridge 1.0.2.
The centre remains available for host guidance and projection. The host owns card selection.
The right dial reports battery electrical power (voltage × current / 1000), not engine output.
Its scale spans −60 to 140 kW. The speed scale spans 0 to 200 km/h. Digits continue beyond
the scales. Missing data clears the pointer and shows dashes.

Open index.html locally for sample data. Try ?map=1&speed=72&kw=-24&keys=DOWN for a
trip over the sample map. The signs, READY, ESP and map in this demo are stand-ins only.
For Theme Lab run npm run dev in cluster-widgets and open /?theme=VectorGT.

- 1 opens the instrument card. Up/down cycles power, trip, tires, vehicle and appearance.
  Enter opens the graph, switches trips or selects a list entry. Escape goes back.
- Under Aparência press Enter, choose a profile, then Enter to apply. Adaptativo uses
  blue by default, red in Sport and mint in Eco. Reduzido keeps pointers and hides
  tick marks and scale numbers. Three fixed colours are available.
- 0 and 3 simulate the host's native and climate cards in the standalone demo.
  Vehicle commands in this demo are simulated.

## Development

Keep the sibling G20, ApexGT and shared sources available. VectorGT uses G20's fonts,
styles, telemetry controller, steering menu, browser demo and shared-runtime generator.
The G20-prefixed DOM and globals are intentional. The preference is vectorGTProfile.
The package runs independently once built.

Run npm run build here to regenerate src/shared-runtime.js, dist/app.html and the
Themes/v1.0/VectorGT package. Run npm run check with Python, Playwright for Python
and locally installed Google Chrome. Run npm run check in cluster-widgets for the
shared regression suite. Verify overlay clearance and frame pacing in the car before release.

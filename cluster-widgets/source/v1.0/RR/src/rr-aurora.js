(function () {
    "use strict";

    // The aurora of the wings: soft curtains of light and rising motes that stream out towards the tips of both
    // gauges; when the needle climbs fast they rush and spread like smoke (owner, 2026-12-20, after the reference
    // video). Drawn into the stars' own canvas (rr-stars.js calls paint() after the stars), not a canvas of its own:
    // measured on the car, two more canvases inside the moving wings doubled the slow frames, while the drawing
    // itself cost nothing. Only the lit part of each wing shows it.
    var NEAR = 170, W = 720, H = 260, TOP = 120, CENTRE = 960;     // the wing's light (rr-gauges.js, rr.css)
    var MOTES = 46, CURTAINS = 3, SCALE = 0.5, REDRAW = 0.066;    // drawn at half size 15 times a second, scaled up

    function clamp(value) { return Math.max(0, Math.min(1, value)); }
    // Floor and height of the light at x along the wing, as scripts/bake-sky.py draws them.
    function foot(x) { return 120 + 98 * x / W; }
    function rise(x) { return 46 + 86 * x / W; }
    function rgba(colour, alpha) {
        var hex = /^#([0-9a-f]{6})$/i.exec(colour);
        if (hex) { var n = parseInt(hex[1], 16); return "rgba(" + (n >> 16) + "," + (n >> 8 & 255) + "," + (n & 255) + "," + alpha.toFixed(3) + ")"; }
        var rgb = /^rgba?\(([^,]+),([^,]+),([^,)]+)/.exec(colour);
        return rgb ? "rgba(" + rgb[1] + "," + rgb[2] + "," + rgb[3] + "," + alpha.toFixed(3) + ")" : "rgba(128,151,189," + alpha.toFixed(3) + ")";
    }

    function wing(side, light, seed) {
        function random() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
        var motes = [], curtains = [], time = 0, tint = null, tintAge = 99;
        var state = { open: 0, energy: 0, surge: 0 };
        // The light is soft, so it is painted small and seldom into its own buffer, and each frame only that buffer
        // is laid on the stars: on the car, gradients redrawn at full size every frame cost the frames.
        var buffer = document.createElement("canvas"), owed = REDRAW;
        buffer.width = W * SCALE; buffer.height = H * SCALE;
        var small = buffer.getContext("2d");
        function spawnMote(mote, anywhere) {
            mote.x = anywhere ? random() * W : random() * W * 0.25;
            mote.up = anywhere ? random() : random() * 0.3;
            mote.speed = 0.10 + 0.22 * random();
            mote.size = 1.2 + 1.6 * random() * random();
            mote.light = 0.45 + 0.55 * random();
            mote.phase = random() * 6.3;
        }
        for (var i = 0; i < MOTES; i++) { var m = {}; spawnMote(m, true); motes.push(m); }
        for (var c = 0; c < CURTAINS; c++) curtains.push({ at: (c + random() * 0.6) / CURTAINS, width: 50 + 46 * random(), phase: random() * 6.3, pace: 0.2 + 0.2 * random() });

        function colours() {
            if (tint && tintAge++ < 30) return tint;
            tintAge = 0;
            var style = window.getComputedStyle(light);
            tint = { glow: style.getPropertyValue("--c-primary").trim() || "#8097bd", mote: style.getPropertyValue("--c-light").trim() || "#e9eef7" };
            return tint;
        }

        var api = {
            // open: px of the wing that are lit (0..720); energy 0..1: share of the scale; surge 0..1: how fast it climbs.
            set: function (open, energy, surge) { state.open = open; state.energy = energy; state.surge = surge; },
            recolour: function () { tint = null; },
            fly: function (seconds) {
                time += seconds;
                owed += seconds;
                // Out towards the tip; a fast climb pushes it out like smoke.
                var flow = (0.035 + 0.04 * state.energy) * (1 + 5 * state.surge);
                curtains.forEach(function (curtain) {
                    curtain.at += seconds * flow;
                    if (curtain.at > 1.08) { curtain.at -= 1.16; curtain.width = 50 + 46 * random(); }
                });
                var lift = 0.7 + 0.9 * state.energy;
                motes.forEach(function (mote) {
                    mote.x += seconds * flow * W * (0.8 + 0.6 * mote.light);
                    mote.up += seconds * mote.speed * lift;
                    if (mote.up >= 1 || mote.x > W) spawnMote(mote, false);
                });
            },
            paint: function (target) {
                if (state.open < 8) return;
                if (owed >= REDRAW) { owed = 0; render(); }
                target.save();
                // The wing's own pixels: x along it from the orb, mirrored on the left; only the lit part.
                target.setTransform(side, 0, 0, 1, CENTRE + side * NEAR, TOP);
                target.globalCompositeOperation = "lighter";
                var shown = Math.min(W, state.open);
                target.drawImage(buffer, 0, 0, shown * SCALE, H * SCALE, 0, 0, shown, H);
                target.restore();
            }
        };

        function render() {
                var pen = small, colour = colours(), energy = state.energy, surge = state.surge;
                pen.setTransform(1, 0, 0, 1, 0, 0);
                pen.globalCompositeOperation = "source-over";
                pen.globalAlpha = 1;
                pen.clearRect(0, 0, buffer.width, buffer.height);
                pen.save();
                pen.setTransform(SCALE, 0, 0, SCALE, 0, 0);
                pen.globalCompositeOperation = "lighter";
                curtains.forEach(function (curtain) {
                    var x = W * curtain.at, base = foot(x), spread = 1 + 0.9 * surge;
                    var top = base - rise(x) * (1.4 + 0.4 * surge), half = curtain.width * spread / 2;
                    var strength = (0.11 + 0.17 * energy + 0.12 * surge) * (0.6 + 0.4 * Math.sin(time * curtain.pace * 2.3 + curtain.phase * 2));
                    if (strength <= 0.01) return;
                    var lean = (14 + 30 * surge) * Math.sin(time * curtain.pace * 1.7 + curtain.phase) + 26 * surge;   // leans outward in a rush
                    var shade = pen.createLinearGradient(0, top, 0, base);
                    shade.addColorStop(0, rgba(colour.glow, 0));
                    shade.addColorStop(0.5, rgba(colour.glow, strength));
                    shade.addColorStop(0.85, rgba(colour.glow, strength * 0.8));
                    shade.addColorStop(1, rgba(colour.glow, 0));
                    pen.fillStyle = shade;
                    [1, 0.45].forEach(function (scale) {
                        var w = half * scale, l = lean * (1 - scale * 0.3);
                        pen.beginPath();
                        pen.moveTo(x - w, base);
                        pen.bezierCurveTo(x - w, base - 40, x - w * 0.6 + l, top + 30, x + l - w * 0.45, top);
                        pen.lineTo(x + l + w * 0.45, top);
                        pen.bezierCurveTo(x + w * 0.6 + l, top + 30, x + w, base - 40, x + w, base);
                        pen.closePath();
                        pen.fill();
                    });
                });
                pen.fillStyle = colour.mote;
                motes.forEach(function (mote) {
                    if (mote.x > state.open) return;
                    var base = foot(mote.x), y = base - rise(mote.x) * 1.35 * mote.up;
                    var alpha = mote.light * (0.6 + 0.4 * Math.sin(time * 3.1 + mote.phase)) * Math.sin(Math.PI * clamp(mote.up)) * (0.55 + 0.45 * energy);
                    if (alpha < 0.04) return;
                    pen.globalAlpha = alpha;
                    pen.fillRect(mote.x - mote.size, y - mote.size, mote.size * 2, mote.size * 2);
                });
                pen.restore();
        }
        return api;
    }

    window.RRAurora = { wing: wing };
})();

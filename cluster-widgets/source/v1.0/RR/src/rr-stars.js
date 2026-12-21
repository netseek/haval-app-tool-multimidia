(function () {
    "use strict";

    // The stars come out of the orb and pass the driver. The faster the car, the faster they fly and the longer the
    // line each one draws. One small canvas, a few strokes a frame; rr-gauges.js calls it, at most 30 times a second.
    var WIDTH = 1920, HEIGHT = 340, CX = 960, CY = 222, COUNT = 230, NEAR = 0.1;
    var SHADES = 5;         // strokes are gathered by brightness, two widths each

    function clamp(value) { return Math.max(0, Math.min(1, value)); }

    function create(canvas, root, after) {      // after(pen): drawn over the stars each frame (the aurora)
        var pen = canvas.getContext("2d"), seed = 7, stars = [], pace = 0, time = 0;
        // Always the same sky.
        function random() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }

        // Anywhere on the sky at that depth; x and y are kept as seen from depth 1.
        function place(star, depth) {
            var angle = random() * 2 * Math.PI, reach = 40 + 1000 * Math.pow(random(), 0.8);
            star.x = Math.cos(angle) * reach * depth;
            star.y = (Math.sin(angle) * reach * 0.3 - 40) * depth;
            star.z = depth;
            star.age = 0;
            star.light = 0.35 + 0.65 * random() * random();
            star.float = 0;                         // px risen while the car is slow (owner, 2026-12-20)
            star.phase = random() * 6.2832;
        }
        for (var i = 0; i < COUNT; i++) {
            var star = {};
            place(star, 0.25 + 0.75 * random());
            star.age = 1;
            stars.push(star);
        }

        function draw() {
            var list = root.classList, warning = list.contains("is-warning");
            var guided = list.contains("has-route"), native = list.contains("card-native") && !warning, paths = [];
            // How much of a star shows at a place: none behind the title line, the numbers of the wings (and so
            // none over a map, which starts below them), the car's own card or a warning.
            function shows(x, y) {
                if (warning && x > 1395) return 0;
                if (native && (x - 1633) * (x - 1633) + (y - 421) * (y - 421) < 49729) return 0;
                var floor = 186 + 0.07 * Math.max(0, Math.abs(x - CX) - 170);
                // Behind the turn-by-turn glass card the stars pass dimmed, fading in towards its edges.
                var calm = guided ? 0.35 + 0.65 * clamp((Math.pow((x - CX) / 400, 2) + Math.pow((y - 135) / 95, 2) - 0.6) / 0.8) : 1;
                return calm * clamp((y - 46) / 40) * clamp((floor - y) / 45);
            }
            var trail = 0.32 * Math.pow(pace, 1.3), dots = 1 - clamp(pace * 3);       // standing still, points need more light than lines
            stars.forEach(function (star) {
                var x = CX + star.x / star.z, y = CY + star.y / star.z - star.float;
                // Slow: each star breathes on its own beat; the beat fades out as the warp starts.
                var twinkle = 1 - 0.38 * dots * (0.5 + 0.5 * Math.sin(time * (0.9 + 1.4 * star.light) + star.phase));
                var alpha = shows(x, y) * clamp(star.light * clamp(star.age * 1.6) * clamp(0.45 + (1 - star.z) * 0.9) * (1.2 + dots) * twinkle);
                if (alpha < 0.05) return;
                var tail = star.z * (1 + trail), tx = CX + star.x / tail, ty = CY + star.y / tail - star.float;
                if (native && !shows(tx, ty)) { tx = x; ty = y; }
                var wide = star.z < 0.5 && star.light > 0.5 ? 1 : 0, bucket = wide * SHADES + Math.min(SHADES - 1, Math.floor(alpha * SHADES));
                if (Math.abs(tx - x) + Math.abs(ty - y) < 1) tx = x - 0.5;      // a round dot
                // At warp speed the streak fades towards its tail: the far half goes in a dimmer bucket.
                var dim = wide * SHADES + Math.max(0, Math.min(SHADES - 1, Math.floor(alpha * SHADES * 0.45)));
                if (trail > 0.04 && dim !== bucket) {
                    var mx = (x + tx) / 2, my = (y + ty) / 2;
                    (paths[bucket] = paths[bucket] || []).push(x, y, mx, my);
                    (paths[dim] = paths[dim] || []).push(mx, my, tx, ty);
                } else (paths[bucket] = paths[bucket] || []).push(x, y, tx, ty);
            });
            pen.clearRect(0, 0, WIDTH, HEIGHT);
            pen.lineCap = "round";
            // Motion blur: with speed, each stroke first lays a wide, faint glow under itself.
            // One stroke for the whole glow, only under the brighter streaks: a glow per shade doubled the strokes,
            // measured on the car (2026-12-21).
            var blur = clamp((pace - 0.08) * 2.2);
            if (blur > 0) {
                pen.beginPath();
                paths.forEach(function (points, bucket) {
                    if (bucket % SHADES < SHADES / 2) return;
                    for (var at = 0; at < points.length; at += 4) { pen.moveTo(points[at + 2], points[at + 3]); pen.lineTo(points[at], points[at + 1]); }
                });
                pen.lineWidth = 6 * (1 + blur);
                pen.strokeStyle = "rgba(200,214,240," + (0.11 * blur).toFixed(3) + ")";
                pen.stroke();
            }
            paths.forEach(function (points, bucket) {
                pen.beginPath();
                for (var at = 0; at < points.length; at += 4) { pen.moveTo(points[at + 2], points[at + 3]); pen.lineTo(points[at], points[at + 1]); }
                pen.lineWidth = (bucket < SHADES ? 1.6 : 2.8) * (1 + 0.35 * dots);
                pen.strokeStyle = "rgba(232,238,250," + ((bucket % SHADES + 0.7) / SHADES).toFixed(2) + ")";
                pen.stroke();
            });
            if (after) after(pen);
        }
        draw();

        return {
            draw: draw,
            fly: function (seconds, speed) {
                // Below 50 km/h the stars only float up and twinkle; the warp builds from 50 to 200 km/h.
                pace = clamp(((speed || 0) - 50) / 150);
                time += seconds;
                var floating = 1 - clamp(pace * 4);
                var step = seconds * (0.02 + 0.75 * Math.pow(pace, 1.6));
                stars.forEach(function (star) {
                    star.z -= step * star.z * 1.6;
                    star.age += seconds;
                    star.float += seconds * floating * (3 + 9 * (1 - star.z)) * (0.6 + star.light);
                    var x = star.x / star.z, y = CY + star.y / star.z - star.float;
                    if (star.z < NEAR || Math.abs(x) > 1000 || y < -10 || y > HEIGHT) place(star, 0.8 + 0.2 * random());
                });
                draw();
            }
        };
    }

    window.RRStars = { create: create };
})();

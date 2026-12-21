(function () {
    "use strict";

    // The stars come out of the orb and pass the driver. The faster the car, the faster they fly and the longer the
    // line each one draws. One small canvas, a few strokes a frame; rr-gauges.js calls it, at most 30 times a second.
    var WIDTH = 1920, HEIGHT = 340, CX = 960, CY = 222, COUNT = 230, NEAR = 0.1;
    var SHADES = 5;         // strokes are gathered by brightness, two widths each

    function clamp(value) { return Math.max(0, Math.min(1, value)); }

    function create(canvas, root) {
        var pen = canvas.getContext("2d"), seed = 7, stars = [], pace = 0;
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
                // Behind the turn-by-turn text the stars pass quietly.
                var calm = guided ? 0.1 + 0.9 * clamp((Math.pow((x - CX) / 400, 2) + Math.pow((y - 135) / 95, 2) - 0.6) / 0.8) : 1;
                return calm * clamp((y - 46) / 40) * clamp((floor - y) / 45);
            }
            var trail = 0.32 * Math.pow(pace, 1.3), dots = 1 - clamp(pace * 3);       // standing still, points need more light than lines
            stars.forEach(function (star) {
                var x = CX + star.x / star.z, y = CY + star.y / star.z;
                var alpha = shows(x, y) * clamp(star.light * clamp(star.age * 1.6) * clamp(0.45 + (1 - star.z) * 0.9) * (1.2 + dots));
                if (alpha < 0.05) return;
                var tail = star.z * (1 + trail), tx = CX + star.x / tail, ty = CY + star.y / tail;
                if (native && !shows(tx, ty)) { tx = x; ty = y; }
                var wide = star.z < 0.5 && star.light > 0.5 ? 1 : 0, bucket = wide * SHADES + Math.min(SHADES - 1, Math.floor(alpha * SHADES));
                if (Math.abs(tx - x) + Math.abs(ty - y) < 1) tx = x - 0.5;      // a round dot
                (paths[bucket] = paths[bucket] || []).push(x, y, tx, ty);
            });
            pen.clearRect(0, 0, WIDTH, HEIGHT);
            pen.lineCap = "round";
            paths.forEach(function (points, bucket) {
                pen.beginPath();
                for (var at = 0; at < points.length; at += 4) { pen.moveTo(points[at + 2], points[at + 3]); pen.lineTo(points[at], points[at + 1]); }
                pen.lineWidth = (bucket < SHADES ? 1.6 : 2.8) * (1 + 0.35 * dots);
                pen.strokeStyle = "rgba(232,238,250," + ((bucket % SHADES + 0.7) / SHADES).toFixed(2) + ")";
                pen.stroke();
            });
        }
        draw();

        return {
            draw: draw,
            fly: function (seconds, speed) {
                pace = clamp((speed || 0) / 200);
                var step = seconds * (0.02 + 0.75 * Math.pow(pace, 1.6));
                stars.forEach(function (star) {
                    star.z -= step * star.z * 1.6;
                    star.age += seconds;
                    var x = star.x / star.z, y = CY + star.y / star.z;
                    if (star.z < NEAR || Math.abs(x) > 1000 || y < -10 || y > HEIGHT) place(star, 0.8 + 0.2 * random());
                });
                draw();
            }
        };
    }

    window.RRStars = { create: create };
})();

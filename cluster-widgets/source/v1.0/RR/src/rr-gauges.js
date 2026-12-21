(function () {
    "use strict";

    // Two wings of light, one each side of the orb: speed on the left, battery power in percent on the right.
    // Everything lies on lines that leave the orb and open towards the edge, so the numbers grow with
    // the distance as they would in perspective. Distances are measured from the middle of the panel.
    var SVG = "http://www.w3.org/2000/svg";
    var CENTRE = 960, NEAR = 170, FAR = 890, MIST = FAR - NEAR;
    // Clear of the car's own lamps (docs/architecture/display-system.md): READY starts at y 344, the driver
    // assistance lamp ends at y 226 and the EV lamp starts at x 1867.
    var LAST = 868;
    var OPEN = 200, DOCKED = 405;       // docked: the middle belongs to the turn-by-turn
    var LIMIT = 406;                    // beside a warning (x 1402 on)
    var SPEED = { max: 200, step: 20, docked: 40 }, POWER = { max: 100, step: 20, docked: 20 };
    var MAX_POWER = 140, MAX_REGEN = 50;    // kW at 100 %, as in ../G20/src/g20-geometry.js
    var FRAME_MS = 33, EASE = 0.22;

    function lerp(from, to, t) { return from + (to - from) * t; }
    function depth(distance) { return (distance - NEAR) / (FAR - NEAR); }
    function middle(distance) { return lerp(196, 246, depth(distance)); }
    function rail(distance) { return middle(distance) + lerp(20, 38, depth(distance)); }
    // Also drawn into assets/mist-*.webp by scripts/bake-sky.py.
    function foot(distance) { return lerp(240, 338, depth(distance)); }
    // Steps widen towards the edge.
    function place(ratio, from, to) {
        var t = Math.max(0, Math.min(1, ratio));
        return from + (to - from) * (0.74 * t + 0.26 * t * t);
    }

    function node(name, attributes, parent) {
        var element = document.createElementNS(SVG, name);
        Object.keys(attributes).forEach(function (key) { element.setAttribute(key, attributes[key]); });
        if (parent) parent.appendChild(element);
        return element;
    }

    function box(name, parent) {
        var element = document.createElement("div");
        element.className = name;
        parent.appendChild(element);
        return element;
    }

    function transform(element, value) { if (element.style.transform !== value) element.style.transform = value; }

    function wing(mount, svg, side, scale, name) {
        // The light is a finished picture behind a window that opens with the value: only transforms change.
        // It is drawn for the right side; CSS mirrors the left one.
        var light = box("c-light c-light-" + name, mount);
        var halo = side > 0 ? box("c-halo", light) : null;
        var view = box("c-window", light), mist = box("c-mist", view);
        box("c-cloud is-a", mist);
        var second = box("c-cloud is-b", mist);
        box("c-edge", mist);
        var glow = box("c-glow", view), blade = box("c-blade", light);

        var group = node("g", { "class": "c-wing c-wing-" + name }, svg);
        function x(distance) { return (CENTRE + side * distance).toFixed(1); }
        function line(height, from, to) { return "M" + x(from) + " " + height(from).toFixed(1) + "L" + x(to) + " " + height(to).toFixed(1); }

        if (side > 0) {
            // Card 0: dims the car's own card where the wing crosses its round opening (rr.css, .c-ring).
            var clip = node("clipPath", { id: "c-opening" }, group);
            node("circle", { cx: 1633, cy: 421, r: 214 }, clip);
            var veil = node("linearGradient", { id: "c-veil-fade", gradientUnits: "userSpaceOnUse", x1: 1633, y1: 262, x2: 1622, y2: 342 }, group);
            node("stop", { offset: 0, "stop-color": "#010204", "stop-opacity": 0.66 }, veil);
            node("stop", { offset: 1, "stop-color": "#010204", "stop-opacity": 0 }, veil);
            node("path", { "class": "c-veil", "clip-path": "url(#c-opening)", fill: "url(#c-veil-fade)", d: "M1400 160H1870V380H1400Z" }, group);
        }

        function labels(kind, from, to, step) {
            var set = node("g", { "class": "c-scale is-" + kind }, group), end = to === LAST ? FAR + 70 : to;
            node("path", { "class": "c-line", d: line(rail, from, end) }, set);
            node("path", { "class": "c-floor", d: line(foot, from, end) }, set);
            // The end of the scale, as the red line of a rev counter.
            if (to === LAST) node("path", { "class": "c-limit", d: line(rail, place(0.86, from, to), end) }, set);
            for (var value = 0; value <= scale.max; value += step) {
                var at = place(value / scale.max, from, to), t = depth(at);
                node("text", {
                    x: x(at), y: middle(at).toFixed(1), "font-size": lerp(22, 41, t).toFixed(1), "fill-opacity": Math.min(1, lerp(0.62, 1.15, t)).toFixed(2),
                    "class": "c-number" + (value === scale.max ? " is-last" : "")
                }, set).textContent = value;
            }
        }
        labels("open", OPEN, LAST, scale.step);
        labels("docked", DOCKED, LAST, scale.docked);
        if (side > 0) labels("limited", OPEN, LIMIT, 50);

        return {
            group: group,
            light: light,
            draw: function (value, from, to) {
                var at = value === null ? from : place(Math.abs(value) / scale.max, from, to);
                light.classList.toggle("is-empty", at - from < 1.5);
                var open = at - NEAR, high = middle(at) - 62, low = foot(at) + 12;
                transform(view, "translate3d(" + (open - MIST).toFixed(1) + "px,0,0)");
                transform(mist, "translate3d(" + (MIST - open).toFixed(1) + "px,0,0)");
                if (halo) transform(halo, "translate3d(" + (from - NEAR - 70) + "px,0,0) scaleX(" + ((at - from + 140) / MIST).toFixed(3) + ")");
                transform(glow, "translate3d(0," + (foot(at) - 240).toFixed(1) + "px,0) scaleY(" + lerp(0.7, 1.3, depth(at)).toFixed(3) + ")");
                transform(blade, "translate3d(" + open.toFixed(1) + "px," + (high - 100).toFixed(1) + "px,0) scaleY(" + ((low - high) / 100).toFixed(3) + ")");
            },
            stir: function (amount) { second.style.opacity = amount.toFixed(2); }
        };
    }

    function create(options) {
        var root = document.getElementById("g20"), page = document.documentElement;
        var svg = node("svg", { width: 1920, height: 720, viewBox: "0 0 1920 720", "aria-hidden": "true" });
        var left = wing(options.mount, svg, -1, SPEED, "speed"), right = wing(options.mount, svg, 1, POWER, "power");
        options.mount.appendChild(svg);
        var orbGlow = document.getElementById("c-orb-glow"), orbCrest = document.getElementById("c-orb-crest");
        var stars = window.RRStars.create(document.getElementById("c-stars"), root);
        var target = { speed: null, power: null }, now = { speed: null, power: null };
        var levels = { fuel: document.getElementById("c-fuel-bar"), battery: document.getElementById("c-battery-bar") };
        var frame = null, last = 0, disposed = false, breath = 0;

        function draw() {
            var docked = root.classList.contains("is-docked");
            var limited = root.classList.contains("is-warning");
            var from = docked ? DOCKED : OPEN, regen = now.power !== null && now.power < -0.5;
            left.draw(now.speed, from, LAST);
            right.light.classList.toggle("is-regen", regen);
            // A docked scale has no room left beside a warning.
            right.group.classList.toggle("is-hidden", limited && docked);
            right.light.classList.toggle("is-hidden", limited && docked);
            if (!(limited && docked)) right.draw(now.power, from, limited ? LIMIT : LAST);
        }

        // The sky moves only while the car does. Over a map the stars go on alone.
        function drifts() { return target.speed > 0 && !page.classList.contains("cluster-disabled"); }

        function step(time) {
            frame = null;
            if (disposed) return;
            if (time - last < FRAME_MS - 2) { wake(); return; }
            var seconds = Math.min(0.1, (time - last) / 1000);
            last = time;
            var moving = false;
            ["speed", "power"].forEach(function (name) {
                if (target[name] === null || now[name] === null) { now[name] = target[name]; return; }
                var gap = target[name] - now[name];
                if (Math.abs(gap) < 0.15) now[name] = target[name];
                else { now[name] += gap * EASE; moving = true; }
            });
            draw();
            var drifting = drifts();
            if (drifting) {
                stars.fly(seconds, now.speed);
            }
            if (drifting && !root.classList.contains("is-projecting")) {
                breath += seconds;
                left.stir(0.5 - 0.5 * Math.cos(breath * 1.5));
                // One breath of the orb takes about seven seconds.
                orbGlow.style.opacity = (0.8 + 0.2 * Math.sin(breath * 0.9)).toFixed(2);
                transform(orbCrest, "rotate(" + (7 * Math.sin(breath * 0.55)).toFixed(2) + "deg)");
                right.stir(0.5 - 0.5 * Math.cos(breath * 1.5 + 1));
            }
            if (moving || drifting) wake();
        }

        function wake() { if (!disposed && frame === null) frame = window.requestAnimationFrame(step); }

        return {
            set: function (speed, kilowatts) {
                var power = kilowatts === null ? null : 100 * Math.max(-1, Math.min(1, kilowatts / (kilowatts < 0 ? MAX_REGEN : MAX_POWER)));
                if (speed !== target.speed || power !== target.power || drifts()) {
                    target.speed = speed;
                    target.power = power;
                    wake();
                }
            },
            setLevels: function (fuel, battery) {
                [["fuel", fuel], ["battery", battery]].forEach(function (item) {
                    transform(levels[item[0]], "scaleX(" + (item[1] === null ? 0 : item[1] / 100).toFixed(3) + ")");
                });
            },
            layout: function () { draw(); stars.draw(); wake(); },
            cleanup: function () {
                disposed = true;
                if (frame !== null) window.cancelAnimationFrame(frame);
                frame = null;
            }
        };
    }

    // g20.js creates the gauges; rr.js needs the same ones when the layout changes.
    window.G20Gauges = { create: function (options) { return (window.G20Gauges.current = create(options)); }, current: null };
})();

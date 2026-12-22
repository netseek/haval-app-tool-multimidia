(function () {
    "use strict";

    // Two wings of light, one each side of the orb: speed on the left, battery power in percent on the right.
    // Everything lies on lines that leave the orb and open towards the edge, so the numbers grow with
    // the distance as they would in perspective. Distances are measured from the middle of the panel.
    var SVG = "http://www.w3.org/2000/svg";
    var CENTRE = 960, NEAR = 170, FAR = 890, MIST = FAR - NEAR;
    // Clear of the car's own lamps (docs/architecture/display-system.md): the EV lamp (x 1813..1859) ends at y 244, so
    // the last number stands below it, and the floor passes under READY (x 248..329, y 344..362). Owner, 2026-12-22.
    var LAST = 868;
    var OPEN = 200, DOCKED = 405;       // docked: the middle belongs to the turn-by-turn
    var LIMIT = 406;                    // beside a warning (x 1402 on)
    var SPEED = { max: 200, step: 20, docked: 40 }, POWER = { max: 100, step: 20, docked: 20 };
    var MAX_POWER = 140, MAX_REGEN = 50;    // kW at 100 %, as in ../G20/src/g20-geometry.js
    var FRAME_MS = 33, IDLE_MS = 66, SPRING = 11, GLIDE = 9;      // idle: the stars of a slow car only float

    function lerp(from, to, t) { return from + (to - from) * t; }
    function depth(distance) { return (distance - NEAR) / (FAR - NEAR); }
    function middle(distance) { return lerp(196, 290, depth(distance)); }
    function rail(distance) { return middle(distance) + lerp(20, 42, depth(distance)); }
    // Also drawn into assets/light.js by scripts/bake-light.py.
    function foot(distance) { return lerp(240, 446, depth(distance)); }
    // Beside the car's own card both wings are lower: their floors rise to 240..360, or the right one would cover half of
    // the card. Floor, light and needle all scale from y 240, so one number moves them (owner, 2026-12-22).
    var LOW = (360 - 240) / (446 - 240);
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
        // The light is a set of finished pictures behind a window that opens with the value (rr-light.js).
        // It is drawn for the right side; CSS mirrors the left one.
        var light = box("c-light c-light-" + name, mount);
        var halo = side > 0 ? box("c-halo", light) : null;
        var view = box("c-window", light), mist = box("c-mist", view), blade = box("c-blade", light);
        var glow = window.RRLight.wing(mist, blade, side > 0 ? 11 : 29, side > 0);
        var grownLast = -1;      // last opacity given to the needle and its light

        var group = node("g", { "class": "c-wing c-wing-" + name }, svg);
        function x(distance) { return (CENTRE + side * distance).toFixed(1); }
        function line(height, from, to) { return "M" + x(from) + " " + height(from).toFixed(1) + "L" + x(to) + " " + height(to).toFixed(1); }

        if (side > 0) {
            // Card 0: dims the car's own card where the wing crosses its soft opening (rr.css, .c-sky-right).
            var veil = node("radialGradient", { id: "c-veil-fade", gradientUnits: "userSpaceOnUse", cx: 1633, cy: 0, r: 200, gradientTransform: "translate(0 250) scale(1 .56)" }, group);
            node("stop", { offset: 0.45, "stop-color": "#010204", "stop-opacity": 0.66 }, veil);
            node("stop", { offset: 1, "stop-color": "#010204", "stop-opacity": 0 }, veil);
            node("path", { "class": "c-veil", fill: "url(#c-veil-fade)", d: "M1400 160H1870V410H1400Z" }, group);
        }

        function labels(kind, from, to, step) {
            var set = node("g", { "class": "c-scale is-" + kind }, group), end = to === LAST ? FAR + 70 : to;
            node("path", { "class": "c-line", d: line(rail, from, end) }, set);
            // The floor ends before the Auto Hold lamp (x 8..55, y 423..456).
            floors.push(node("path", { "class": "c-floor", d: line(foot, from, Math.min(end, FAR + 6)) }, set));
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
        var floors = [], height = null;
        labels("open", OPEN, LAST, scale.step);
        labels("docked", DOCKED, LAST, scale.docked);
        if (side > 0) labels("limited", OPEN, LIMIT, 50);

        return {
            group: group,
            light: light,
            // 1: the whole height, LOW: beside the car's card. The light is moved by the compositor alone.
            rise: function (next) {
                if (next === height) return;
                height = next;
                light.style.transform = "scale(" + side + "," + next.toFixed(4) + ")";
                floors.forEach(function (floor) { floor.setAttribute("transform", "translate(0 " + (240 * (1 - next)).toFixed(2) + ") scale(1 " + next.toFixed(4) + ")"); });
            },
            draw: function (value, from, to) {
                var at = value === null ? from : place(Math.abs(value) / scale.max, from, to);
                light.classList.toggle("is-empty", at - from < 1.5);
                var open = at - NEAR;
                transform(view, "translate3d(" + (open - MIST).toFixed(1) + "px,0,0)");
                transform(mist, "translate3d(" + (MIST - open).toFixed(1) + "px,0,0)");
                if (halo) transform(halo, "translate3d(" + (from - NEAR - 70) + "px,0,0) scaleX(" + ((at - from + 140) / MIST).toFixed(3) + ")");
                // The needle grows in over the first 90 px of light: near zero it stood alone beside the orb as a white
                // patch (owner, 2026-12-20). The light behind it comes up with it, or it would end in a hard edge. It leans a little outwards, as an upright post seen from the road does.
                var grown = Math.max(0, Math.min(1, (at - from - 6) / 90)), t = depth(at);
                if (grown !== grownLast) { grownLast = grown; view.style.opacity = blade.style.opacity = grown.toFixed(2); }
                transform(blade, "translate3d(" + open.toFixed(1) + "px," + (foot(at) - 120).toFixed(1) + "px,0) skewX(" + lerp(-0.4, -1.4, t).toFixed(2) + "deg) scaleY(" + lerp(0.74, 1.40, t).toFixed(3) + ")");
            },
            paint: glow.paint,
            fly: glow.fly,
            hidden: function () { return light.classList.contains("is-empty"); }
        };
    }

    function create(options) {
        var root = document.getElementById("g20"), page = document.documentElement;
        var svg = node("svg", { width: 1920, height: 720, viewBox: "0 0 1920 720", "aria-hidden": "true" });
        var left = wing(options.mount, svg, -1, SPEED, "speed"), right = wing(options.mount, svg, 1, POWER, "power");
        options.mount.appendChild(svg);
        var orb = window.RRLight.orb(document.getElementById("c-glass"));
        var stars = window.RRStars.create(document.getElementById("c-stars"), root);
        var surge = { speed: 0, power: 0 }, before = { speed: null, power: null };
        var target = { speed: null, power: null }, now = { speed: null, power: null };
        var levels = { fuel: document.getElementById("c-fuel-bar"), battery: document.getElementById("c-battery-bar") };
        var frame = null, last = 0, disposed = false, owed = 0;
        var pace = { speed: 0, power: 0 }, start = OPEN;     // px per second of each needle; where the scales begin now
        var height = null, lift = 0;    // of both wings: 1 or LOW, and between the two while they change; its speed

        // Low beside the car's card, and beside its warning when a route is up: there the whole scale stays too.
        function wanted() {
            var list = root.classList;
            return (list.contains("is-warning") ? list.contains("is-docked") : list.contains("card-native")) ? LOW : 1;
        }

        paint();
        orb.fly(0, 0, 0);

        function draw() {
            var docked = root.classList.contains("is-docked");
            var limited = root.classList.contains("is-warning");
            var from = start, regen = now.power !== null && now.power < -0.5;
            if (height === null) height = wanted();         // no movement when the theme loads
            left.rise(height);
            right.rise(height);
            left.draw(now.speed, from, LAST);
            right.light.classList.toggle("is-regen", regen);
            // Beside a route there is no room for the short scale of a warning: the whole one stays, low as on card 0, so the power can still be read (owner, 2026-12-22).
            right.draw(now.power, from, limited && !docked ? LIMIT : LAST);
        }

        // The sky is alive even when parked (the stars float and twinkle, owner 2026-12-20), but over a map it moves
        // only while the car does, and until the needle is down: stopping at once left the stars frozen as streaks.
        function drifts() {
            if (page.classList.contains("cluster-disabled")) return false;
            return target.speed > 0 || now.speed > 0 || !root.classList.contains("is-projecting");
        }
        // Where the colour of a wing begins, 0..1 (rr-light.js).
        function paint() {
            var range = root.classList.contains("is-docked") ? { from: 0.326, soft: 0.40 } : { from: 0, soft: 0 };
            left.paint(range);
            right.paint(range);
            orb.paint();
        }

        function step(time) {
            frame = null;
            if (disposed) return;
            if (time - last < FRAME_MS - 2) { wake(); return; }
            var seconds = Math.min(0.1, (time - last) / 1000);
            last = time;
            var moving = false, projecting = root.classList.contains("is-projecting");
            // Each needle is a weight on a spring that never overshoots: it gathers speed and settles instead of jumping.
            ["speed", "power"].forEach(function (name) {
                if (target[name] === null) { now[name] = null; pace[name] = 0; return; }
                if (now[name] === null) now[name] = 0;          // the first reading unfolds the wing from zero
                var gap = now[name] - target[name];
                if (Math.abs(gap) < 0.08 && Math.abs(pace[name]) < 0.6) { now[name] = target[name]; pace[name] = 0; return; }
                var push = (pace[name] + SPRING * gap) * seconds, rest = Math.exp(-SPRING * seconds);
                now[name] = target[name] + (gap + push) * rest;
                pace[name] = (pace[name] - SPRING * push) * rest;
                moving = true;
            });
            // The scales make room for a route; the light follows instead of jumping there.
            var edge = root.classList.contains("is-docked") ? DOCKED : OPEN;
            if (Math.abs(edge - start) < 0.5) start = edge;
            else { start += (edge - start) * (1 - Math.exp(-7 * seconds)); moving = true; }
            // The floors glide to their new height on a softer spring than the needles'; the map's edge fades along (rr.css).
            var goal = wanted();
            if (height !== null && height !== goal) {
                var off = height - goal, pull = (lift + GLIDE * off) * seconds, decay = Math.exp(-GLIDE * seconds);
                height = goal + (off + pull) * decay;
                lift = (lift - GLIDE * pull) * decay;
                if (Math.abs(height - goal) < 0.002) { height = goal; lift = 0; }
                else moving = true;
            }
            draw();
            var drifting = drifts(), regen = now.power !== null && now.power < -0.5, power = 0;
            // How much of each scale is lit, and how fast it climbs: a fast climb rushes out like smoke.
            [["speed", left, SPEED.max], ["power", right, POWER.max]].forEach(function (item) {
                var name = item[0], value = now[name] === null ? 0 : Math.abs(now[name]);
                var climb = before[name] === null || seconds <= 0 ? 0 : Math.max(0, (value - before[name]) / seconds / item[2]);
                before[name] = value;
                surge[name] += (Math.min(1, climb / 0.5) - surge[name]) * (1 - Math.exp(-seconds * (climb > 0 ? 8 : 1.8)));
                power = Math.min(1, value / item[2]);           // the last one, battery power, feeds the orb
                if (!item[1].hidden()) item[1].fly(drifting && !projecting ? seconds : 0, power, surge[name], regen);    // at rest over a map
            });
            if (drifting) {
                // The stars are the only thing still drawn anew: half as often while the car is slow.
                owed += seconds;
                if ((now.speed || 0) > 50 || owed * 1000 >= IDLE_MS - 8) { stars.fly(owed, now.speed); owed = 0; }
                if (!projecting) orb.fly(seconds, regen ? 0 : power, surge.power);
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
            layout: function () {
                paint(); draw(); stars.draw();
                wake();
            },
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

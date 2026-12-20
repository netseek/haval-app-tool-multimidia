(function () {
    "use strict";

    // A sample is a horizontal slice of a folded ribbon. Keep the scale, fill and
    // cursor on the same piecewise linear function, including at the fold.
    function x(t) { return t < 0.4 ? 476 + 355 * t : 618 - 254 * (t - 0.4); }
    function y(t) { return 596 - 480 * t; }
    function point(t, offset) { return (x(t) + offset).toFixed(1) + "," + y(t).toFixed(1); }
    function ribbon(a, b, left, right) {
        if (a === b) return "";
        var fold = a < 0.4 && b > 0.4;
        return "M" + point(a, left) + (fold ? " L" + point(0.4, left) : "") + " L" + point(b, left)
            + " L" + point(b, right) + (fold ? " L" + point(0.4, right) : "") + " L" + point(a, right) + " Z";
    }

    function face(right) {
        var html = '<g class="' + (right ? 'power' : 'velocity') + '"' + (right ? ' transform="translate(1920 0) scale(-1 1)"' : '') + '>';
        html += '<path class="wing" fill="url(#wing)" d="M0 116 H466 L618 404 476 596 H0Z"/>'
            + '<path class="facet" d="M47 116 H466 L618 404Z M70 596 H476 L618 404Z"/>'
            + '<path class="edge" d="M36 116 H466 L618 404 476 596 H36"/>'
            + '<path class="track" d="' + ribbon(0, 1, 0, 36) + '"/>'
            + '<path fill="url(#metal)" d="' + ribbon(0, 1, 36, 40) + '"/>'
            + '<path class="detail" fill="url(#wash)" d="' + ribbon(0, 1, -54, 0) + '"/>';
        if (right) html += '<path fill="#075644" d="' + ribbon(0, 0.3, 1, 35) + '"/>';
        html += '<path class="live" fill="url(#signal)"/><path class="cursor" fill="#fff"/>';
        for (var i = 0; i <= 40; i++) {
            var t = i / 40, major = i % 4 === 0;
            html += '<path class="detail tick' + (major ? ' major' : '') + '" d="M' + point(t, 44) + 'h' + (major ? 19 : 8) + '"/>';
            if (major) {
                var value = i * 5 - (right ? 60 : 0);
                html += '<text class="detail number" transform="translate(' + point(t, 71) + ')' + (right ? ' scale(-1 1)' : '')
                    + '" text-anchor="' + (right ? 'end' : 'start') + '" y="10">' + value + '</text>';
            }
        }
        html += '<path class="meter" d="M48 641 H470 l-5 8 H43Z"/><path class="level"/>';
        return html + '</g>';
    }

    function create(options) {
        var mount = options.mount;
        mount.innerHTML = '<svg viewBox="0 0 1920 720" width="1920" height="720" aria-hidden="true"><defs>'
            + '<linearGradient id="metal" x2="0" y2="1"><stop stop-color="#fff"/><stop offset=".55" stop-color="#697b93"/><stop offset=".6" stop-color="#fff"/><stop offset="1" stop-color="#8799ad"/></linearGradient>'
            + '<linearGradient id="wing"><stop stop-color="#041024" stop-opacity="0"/><stop offset="1" stop-color="#132438"/></linearGradient>'
            + '<linearGradient id="wash"><stop stop-color="var(--g20-primary)" stop-opacity="0"/><stop offset="1" stop-color="var(--g20-primary)" stop-opacity=".4"/></linearGradient>'
            + '<linearGradient id="signal" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="596" y2="116"><stop stop-color="var(--g20-deep)"/><stop offset=".4" stop-color="var(--g20-primary)"/><stop offset="1" stop-color="var(--g20-light)"/></linearGradient></defs>'
            + face(false) + face(true) + '</svg>';
        function gauge(selector, zero) {
            var group = mount.querySelector(selector);
            var live = group.querySelector(".live"), cursor = group.querySelector(".cursor"), level = group.querySelector(".level");
            var previous, percent;
            return {
                draw: function (value) {
                    if (previous === value) return;
                    previous = value;
                    var t = Math.max(0, Math.min(1, zero + value / 200));
                    live.setAttribute("d", value === null ? "" : ribbon(Math.min(t, zero), Math.max(t, zero), 1, 35));
                    live.classList.toggle("charging", t < zero);
                    cursor.setAttribute("d", value === null ? "" : "M" + point(t, -35) + "l76 -4v8Z");
                },
                level: function (value) {
                    if (percent === value) return;
                    percent = value;
                    var width = Math.min(100, Math.max(0, value)) * 4.22;
                    level.setAttribute("d", width ? "M48 641h" + width + "l-5 8h-" + width + "Z" : "");
                }
            };
        }
        var reading = document.getElementById("vector-power");
        var speed = gauge(".velocity", 0), power = gauge(".power", 0.3);
        // The host already coalesces telemetry into one render per frame.
        return {
            set: function (kmh, kw) {
                speed.draw(kmh);
                power.draw(kw);
                var label = (kw === null ? "--" : Math.round(kw)) + " kW";
                if (reading.textContent !== label) {
                    reading.textContent = label;
                    reading.classList.toggle("regen", kw < 0);
                }
            },
            setLevels: function (fuel, battery) { speed.level(fuel); power.level(battery); },
            cleanup: function () {}
        };
    }
    window.G20Gauges = { create: create };
})();

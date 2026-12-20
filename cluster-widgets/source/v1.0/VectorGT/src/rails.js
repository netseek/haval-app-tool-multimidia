(function () {
    "use strict";

    // The 120 km/h and 60 kW marks share the outer vertex. Offsets are
    // horizontal, so ticks and pointers stay level on both inclines.
    var fold = 0.6;
    function x(t) { return t < fold ? 151 - 215 * t : 22 + 420 * (t - fold); }
    function y(t) { return 610 - 510 * t; }
    function point(t, offset) { return (x(t) + offset).toFixed(1) + "," + y(t).toFixed(1); }
    function ribbon(a, b, left, right) {
        if (a === b) return "";
        var crosses = a < fold && b > fold;
        return "M" + point(a, left) + (crosses ? " L" + point(fold, left) : "") + " L" + point(b, left)
            + " L" + point(b, right) + (crosses ? " L" + point(fold, right) : "") + " L" + point(a, right) + " Z";
    }

    function face(right) {
        var html = '<g class="' + (right ? 'power' : 'velocity') + '"' + (right ? ' transform="translate(1920 0) scale(-1 1)"' : '') + '>';
        html += '<g class="wing">'
            + '<path fill="url(#glass)" d="' + ribbon(0, 1, 0, 64) + '"/>'
            + '<path class="edge" d="M414 100 H190 L27 298 Q20 306 25 317 L151 610 H405"/>'
            + '<path fill="url(#metal)" d="M414 98 H188 L22 296 Q14 305 20 319 L148 612 H405 V608 H156 L31 315 Q27 307 34 299 L197 102 H414Z"/>'
            + '<path fill="none" stroke="#758ba3" stroke-width="2" d="M255 102 L87 304 216 608"/>'
            + '<path class="live" fill="url(#signal)"/>'
            + '<path class="detail" fill="url(#prism)" d="M255 104 H403 L226 298 H101Z"/>'
            + '<path class="detail" fill="url(#prism)" d="M221 605 L201 569 H389 L414 605Z"/>';
        html += '<path class="detail sheen" fill="url(#sheen)" d="M395 404 L474 404 604 582 525 582Z"/>';
        if (right) html += '<path fill="#12384a" fill-opacity=".18" d="' + ribbon(0, 0.3, 6, 61) + '"/>'
            + '<text class="detail regen-label" transform="translate(236 534) rotate(-67) scale(-1 1)" text-anchor="middle">REGEN</text>';
        var marks = right ? [0, 35, 70, 105, 140] : [0, 40, 80, 120, 160, 200];
        marks.forEach(function (value) {
            var t = (value + (right ? 60 : 0)) / 200;
            var baseline = t === 1 ? 137 : t === 0 ? 595 : y(t) + 10;
            html += '<path class="detail tick" d="M' + point(t, 5) + 'h' + (right && !value ? 73 : 30) + '"/>'
                + '<text class="detail number" transform="translate(' + (x(t) + 76) + ' ' + baseline + ')' +
                (right ? ' scale(-.88 1)' : ' scale(.88 1)') + '" text-anchor="' + (right ? 'end' : 'start') + '">' + value + '</text>';
        });
        html += '<path class="cursor" fill="#fff"/></g>';
        html += '<path class="meter" d="M40 640h360v4H40Z"/><path class="level"/>';
        return html + '</g>';
    }

    function create(options) {
        var mount = options.mount;
        mount.innerHTML = '<svg viewBox="0 0 1920 720" width="1920" height="720" aria-hidden="true"><defs>'
            + '<linearGradient id="metal" x2="0" y2="1"><stop stop-color="#d8edfb"/><stop offset=".4" stop-color="#fff"/><stop offset=".75" stop-color="#7891a6"/><stop offset="1" stop-color="#f0f9ff"/></linearGradient>'
            + '<linearGradient id="glass" x2="0" y2="1"><stop stop-color="#203e58"/><stop offset=".4" stop-color="#061423"/><stop offset=".8" stop-color="#143957"/><stop offset="1" stop-color="#07101a"/></linearGradient>'
            + '<linearGradient id="prism" x2=".7" y2=".5"><stop stop-color="#0f344e"/><stop offset="1" stop-color="#06101f" stop-opacity="0"/></linearGradient>'
            + '<linearGradient id="sheen" x1=".33" y1="0" x2=".77" y2="1"><stop stop-color="#152d52" stop-opacity="0"/><stop offset=".45" stop-color="#27508c" stop-opacity=".18"/><stop offset=".78" stop-color="var(--g20-primary)" stop-opacity=".52"/><stop offset=".92" stop-color="var(--g20-light)" stop-opacity=".9"/><stop offset="1" stop-color="#f9ead7" stop-opacity=".3"/></linearGradient>'
            + '<linearGradient id="signal" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="610" y2="100"><stop stop-color="var(--g20-light)"/><stop offset=".25" stop-color="var(--g20-primary)"/><stop offset="1" stop-color="var(--g20-deep)"/></linearGradient></defs>'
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
                    live.setAttribute("d", value === null ? "" : ribbon(Math.min(t, zero), Math.max(t, zero), 5, 60));
                    live.classList.toggle("charging", t < zero);
                    cursor.setAttribute("d", value === null ? "" : "M" + point(t, -8) + "l72 -4v8Z");
                },
                level: function (value) {
                    if (percent === value) return;
                    percent = value;
                    var width = Math.min(100, Math.max(0, value)) * 3.6;
                    level.setAttribute("d", width ? "M40 640h" + width + "v4h-" + width + "Z" : "");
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


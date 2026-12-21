// Optional status hook of the shared G20 controller. It schedules render()
// and owns the existing clock, subscriptions and cleanup.
(function () {
    "use strict";
    var preference = "vectorGTOdometer";
    var key = "app.preferences." + preference;

    function enabled(value, fallback) {
        if (value === false || value === "false" || value === 0 || value === "0") return false;
        if (value === true || value === "true" || value === 1 || value === "1") return true;
        return fallback;
    }

    function text(node, value) {
        if (node.textContent !== value) node.textContent = value;
    }

    // Observe the resolved projection flag, not the individual host sessions.
    // No layout reads or frame callbacks. A reversal replaces the one deadline.
    function projectionMotion(root) {
        var previous, timer;
        var reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
        function finish() {
            window.clearTimeout(timer);
            timer = null;
            root.removeAttribute("data-sweep");
        }
        window.addEventListener("g20-cleanup", function () {
            finish();
            root.classList.add("motion-off");
        }, { once: true });
        return function () {
            var active = root.classList.contains("is-projecting");
            var changed = previous !== undefined && previous !== active;
            previous = active;
            if (!changed && !timer) return;
            if (reduced.matches || root.matches(".card-native,.is-warning") ||
                    document.documentElement.classList.contains("cluster-disabled")) {
                if (timer) finish();
                return;
            }
            if (!changed) return;
            window.clearTimeout(timer);
            root.setAttribute("data-sweep", active ? "open" : "close");
            timer = window.setTimeout(finish, 920);
        };
    }

    function create(options) {
        // The controller retains the instance. Do not advertise G20-only
        // temperature and traction controls to the standalone G20 demo.
        delete window.G20Status;
        var updateMotion = projectionMotion(options.root);
        // InstrumentProjector2 pushes maxauto directly, outside the subscription list.
        var maxAuto = document.createElement("span");
        maxAuto.className = "vector-max-auto";
        maxAuto.textContent = "MAX-AUTO";
        maxAuto.hidden = true;
        options.root.querySelector(".g20-ac-flags").appendChild(maxAuto);
        var visible = true, hostEnabled = true;
        var dial = options.root.querySelector("#drive-reading");
        var main = dial.querySelector("strong"), unit = dial.querySelector("span");
        var detail = dial.querySelector("small");
        var recovery = options.root.querySelector(".regen-setting"), lastLevel;
        var hint = options.root.querySelector("#ev-hint"), currentHint = "";
        function updateHint(draw) {
            var next = "";
            if (options.state.propulsion === 3 && draw !== null) {
                next = draw < (currentHint === "lift" ? 19.5 : 20) ? "leaf" : "lift";
            }
            if (next === currentHint) return;
            currentHint = next;
            hint.setAttribute("aria-label", next === "lift" ? "Alivie o acelerador" : "Consumo econômico");
            if (next) hint.setAttribute("data-hint", next);
            else hint.removeAttribute("data-hint");
        }
        // Keep the shared menu's live kW field as the secondary line.
        var metric = options.root.querySelector(".g20-metric-kw");
        var percent = document.createElement("b");
        metric.insertBefore(percent, metric.firstChild);
        try {
            if (window.Android && typeof window.Android.getPreference === "function") {
                visible = enabled(window.Android.getPreference(preference, "true"), true);
            }
        } catch (error) {}
        return {
            keys: [key],
            update: function (name, value) {
                if (name === "maxauto") maxAuto.hidden = !enabled(value, !maxAuto.hidden);
                else if (name === "enableOdometer") hostEnabled = enabled(value, hostEnabled);
                else if (name === key || name === preference || name === "app.preferences.vector_gt_odometer" || name === "vector_gt_odometer") {
                    visible = enabled(value, visible);
                } else return false;
                return true;
            },
            render: function () {
                updateMotion();
                var level = options.state.onePedal === 1 ? "pedal" : [2, 3, 1][options.state.regen] || 0;
                if (level !== lastLevel) {
                    recovery.setAttribute("data-level", level);
                    lastLevel = level;
                }
                var kw = options.power(), value = window.G20Gauges.percent(kw);
                var label = (value === null ? "--" : Math.round(value)) + "%";
                text(percent, label);
                var mode = options.root.getAttribute("data-drive");
                var speed = options.state.speed, rpm = options.state.rpm;
                // Instantaneous battery draw per distance. Avoid division at
                // manoeuvring speed and separate charging from consumption.
                var consumption = speed >= 10 && kw !== null
                    ? Math.round(Math.max(0, kw) * 1000 / speed) / 10 : null;
                updateHint(mode !== "ECO" || kw < 0 ? null : consumption);
                if (mode === "SPORT") {
                    text(main, value === null ? "--" : String(Math.round(value)));
                    text(unit, "%");
                    text(detail, rpm > 0 ? Math.round(rpm) + " rpm" : "");
                } else if (mode === "ECO") {
                    text(main, consumption === null ? "--" : consumption.toFixed(1).replace(".", ","));
                    text(unit, "kWh/100 km");
                    text(detail, speed > 2 && kw < -3 ? "REGEN  " + Math.round(-kw) + " kW" : "");
                }
                window.G20Gauges.renderLoad(speed, kw, rpm, mode, mode === "ECO" ? consumption : null);
                options.root.classList.toggle("no-odometer", !visible || !hostEnabled || options.state.odometer === null);
            }
        };
    }
    // Keep the number and position of future entries stable without adding
    // inactive destinations to the steering wheel's page rotation.
    function createSelector(mount, pages) {
        var items = ["speed", "oem", "power", "navigation", "dynamics", "trip", "media", "vehicle"];
        var labels = { navigation: "Navegação", dynamics: "Dinâmica", media: "Mídia" };
        var enabled = Object.create(null);
        pages.forEach(function (page) {
            labels[page.id] = page.id === "trip" ? "Trip" : page.title;
            enabled[page.id] = true;
        });
        var list = document.createElement("div");
        list.className = "vector-pager";
        var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 300 390");
        svg.setAttribute("aria-hidden", "true");
        list.appendChild(svg);
        var rows = Object.create(null), bars = Object.create(null), previous, projected;
        items.forEach(function (id, i) {
            var row = document.createElement("div");
            row.className = "vector-choice";
            var segment = window.G20Gauges.selectorSegment(i, false);
            var bar = document.createElementNS(svg.namespaceURI, "path");
            if (i === items.length - 1) {
                list.style.setProperty("--last-x", (segment.x - 1550) + "px");
                list.style.setProperty("--last-y", (segment.y - 201) + "px");
            }
            bar.setAttribute("transform", "translate(420 -180) scale(-1 1)");
            svg.appendChild(bar);
            bars[id] = bar;
            row.style.setProperty("--dx", (segment.x - 1550) + "px");
            row.style.setProperty("--dy", (segment.y - 201) + "px");
            if (!enabled[id]) {
                row.setAttribute("aria-disabled", "true");
                bar.setAttribute("class", "pending");
            }
            var number = document.createElement("b");
            number.textContent = ("0" + (i + 1)).slice(-2);
            var name = document.createElement("span");
            name.textContent = labels[id];
            row.appendChild(number);
            row.appendChild(name);
            list.appendChild(row);
            rows[id] = row;
        });
        // Keep the destination label separate so the list can fade in place.
        var dock = document.createElement("div");
        dock.className = "vector-docked";
        dock.appendChild(document.createElement("b"));
        dock.appendChild(document.createElement("span"));
        list.appendChild(dock);
        mount.appendChild(list);
        // Redraw only on layout switches. CSS owns the closing sequence and
        // cancels it immediately if the user scrolls again.
        return function (id, title, compact) {
            if (compact !== projected) {
                projected = compact;
                items.forEach(function (key, i) {
                    bars[key].setAttribute("d", window.G20Gauges.selectorSegment(i, compact).path);
                });
            }
            if (id === "graph") { id = "power"; title = labels.power; }
            if (id !== previous) {
                if (rows[previous]) {
                    rows[previous].removeAttribute("aria-current");
                    bars[previous].removeAttribute("class");
                }
                if (rows[id]) {
                    rows[id].setAttribute("aria-current", "page");
                    bars[id].setAttribute("class", "selected");
                    text(dock.firstChild, rows[id].firstChild.textContent);
                    var start = items.indexOf(id);
                    items.forEach(function (key, i) {
                        bars[key].style.setProperty("--step", Math.max(0, i - start) * 95 + "ms");
                    });
                    list.style.setProperty("--arrival", (items.length - 1 - start) * 95 + 165 + "ms");
                }
                previous = id;
            }
            if (rows[id]) {
                text(rows[id].lastChild, title);
                text(dock.lastChild, title);
            }
        };
    }
    window.G20Status = { create: create, createSelector: createSelector };
})();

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
            if (reduced.matches || root.matches(".card-native,.is-warning,[data-color='Reduzido']") ||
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
        var carKey = "app.preferences.vectorGTCar";
        function setCar(value) {
            options.root.classList.toggle("is-gt", value === "H6 GT");
        }
        var updateMotion = projectionMotion(options.root);
        var visible = true, hostEnabled = true;
        var dial = options.root.querySelector("#drive-reading");
        var main = dial.querySelector("strong"), unit = dial.querySelector("span");
        var detail = dial.querySelector("small");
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
                setCar(window.Android.getPreference("vectorGTCar", "H6"));
                visible = enabled(window.Android.getPreference(preference, "true"), true);
            }
        } catch (error) {}
        return {
            keys: [key, carKey],
            update: function (name, value) {
                if (name === carKey || name === "vectorGTCar" || name === "vector_gt_car" || name === "app.preferences.vector_gt_car") setCar(value);
                else if (name === "enableOdometer") hostEnabled = enabled(value, hostEnabled);
                else if (name === key || name === preference || name === "app.preferences.vector_gt_odometer" || name === "vector_gt_odometer") {
                    visible = enabled(value, visible);
                } else return false;
                return true;
            },
            render: function () {
                updateMotion();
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
    window.G20Status = { create: create };
})();

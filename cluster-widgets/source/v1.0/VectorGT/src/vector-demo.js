// Standalone preview only. Reuse the G20 browser harness, with VectorGT controls.
(function () {
    "use strict";
    window.addEventListener("keydown", function (event) {
        if (event.key === "Home" && !event.repeat) {
            event.preventDefault();
            window.onKeyEvent("HOME");
        }
    });
    var panel = document.querySelector(".g20-demo-panel");
    if (!panel) return;
    // The shared preview simulates the factory blue wallpaper with an opaque rect.
    var stock = document.querySelector('.g20-demo-item rect[fill="url(#g20-demo-blue)"]');
    if (stock) stock.style.display = "none";
    // VectorGT uses the native wallpaper behind the OEM card.
    document.querySelectorAll(".g20-demo-ring").forEach(function (ring) { ring.remove(); });
    // Size the sample inside the full-panel layer so the OEM card cutout
    // still uses panel coordinates.
    var map = document.querySelector(".g20-demo-map");
    var bounds = window.G20Gauges.appBounds;
    map.style.backgroundSize = bounds[2] + "px " + bounds[3] + "px";
    map.style.backgroundPosition = bounds[0] + "px " + bounds[1] + "px";
    map.style.backgroundRepeat = "no-repeat";
    var controls = document.createElement("div");
    controls.innerHTML = "<b>VectorGT</b>";
    panel.insertBefore(controls, panel.querySelector("[data-check=map]").closest("div"));
    var route = panel.querySelector("[data-route]");
    if (route) controls.appendChild(route.closest("label"));
    var select = document.createElement("select");
    select.setAttribute("data-send", "car.drive_setting.drive_mode");
    select.setAttribute("aria-label", "Modo de condução");
    select.innerHTML = '<option value="0">Normal</option><option value="1">Sport</option><option value="2">Eco</option>';
    controls.appendChild(select);
    var params = new URLSearchParams(window.location.search);
    var propulsion = document.createElement("select");
    propulsion.setAttribute("data-send", "car.ev_setting.power_model_config");
    propulsion.setAttribute("aria-label", "Propulsão");
    propulsion.innerHTML = '<option value="0">HEV</option><option value="3">EV</option><option value="1">EVP</option>';
    select.parentNode.appendChild(propulsion);
    if (params.has("ev")) {
        propulsion.value = "3";
        window.onDataChanged("car.ev_setting.power_model_config", 3);
    }
    var odometer = document.createElement("label");
    odometer.innerHTML = '<input type="checkbox"> Hodômetro';
    var toggle = odometer.firstChild;
    toggle.checked = params.get("odo") !== "0";
    function showOdometer(event) {
        if (event) event.stopPropagation();
        window.control("vectorGTOdometer", toggle.checked);
    }
    select.parentNode.appendChild(odometer);
    toggle.addEventListener("input", showOdometer);
    showOdometer();
    var mode = params.get("mode");
    select.value = mode === "eco" ? "2" : mode === "normal" ? "0" : "1";
    window.onDataChanged("car.drive_setting.drive_mode", Number(select.value));
    var profile = panel.querySelector("[data-color]");
    function change() { window.control("vectorGTProfile", profile.value); }
    profile.addEventListener("input", change);
    change();
    window.addEventListener("g20-cleanup", function () {
        profile.removeEventListener("input", change);
        toggle.removeEventListener("input", showOdometer);
    }, { once: true });
})();

// Use the same preference path as the theme configuration panel.
(function () {
    "use strict";
    var controls = document.querySelector('.g20-demo-panel [aria-label="Modo de condução"]');
    if (!controls) return;
    var menu = document.createElement("select");
    menu.setAttribute("aria-label", "Fundo VectorGT");
    var query = new URLSearchParams(location.search).get("fundo");
    window.G20Colors.WALLPAPERS.forEach(function (name) {
        menu.add(new Option(name, name));
        if (name.toLowerCase() === query) menu.value = name;
    });
    controls.parentNode.appendChild(menu);
    function change(event) {
        if (event) event.stopPropagation();
        window.control("vectorGTWallpaper", menu.value);
    }
    var root = document.getElementById("g20");
    function sync() {
        menu.value = root.getAttribute("data-wall");
        var image = window.G20Colors.backgroundFile(menu.value, root.getAttribute("data-drive"));
        document.querySelectorAll(".g20-demo-back,.g20-demo-mask").forEach(function (el) {
            el.style.backgroundImage = 'url("' + image + '")';
        });
        controls.parentNode.closest(".g20-demo-panel").querySelector("[data-color]").value = root.getAttribute("data-color");
    }
    var observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["data-wall", "data-color", "data-drive"] });
    menu.addEventListener("input", change);
    change();
    sync();
    window.addEventListener("g20-cleanup",function () {
        observer.disconnect();
        menu.removeEventListener("input", change);
        menu.remove();
    },{once:true});
})();

// Explicit simulator fixture only. Never substitute demo content in the package.
(function () {
    var query = new URLSearchParams(location.search);
    if (!query.get("track")) return;
    var sample = { title: query.get("track"), artist: query.get("artist"), state: "playing",
        duration: 243000, position: 125000 };
    Object.keys(sample).forEach(function (key) { window.onDataChanged("app.media." + key, sample[key]); });
})();

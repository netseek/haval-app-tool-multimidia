// Standalone preview only. Reuse the G20 browser harness, with VectorGT controls.
(function () {
    "use strict";
    var panel = document.querySelector(".g20-demo-panel");
    if (!panel) return;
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
    var car = document.createElement("select");
    car.setAttribute("aria-label", "Carro na tela de pneus");
    car.setAttribute("data-send", "app.preferences.vectorGTCar");
    car.innerHTML = "<option>H6</option><option>H6 GT</option>";
    controls.appendChild(car);
    if (params.get("car") === "gt") {
        car.value = "H6 GT";
        window.control("vectorGTCar", car.value);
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

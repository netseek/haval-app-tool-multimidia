// Standalone preview only. Reuse the G20 browser harness, with VectorGT controls.
(function () {
    "use strict";
    var panel = document.querySelector(".g20-demo-panel");
    if (!panel) return;
    var select = document.createElement("select");
    select.setAttribute("data-send", "car.drive_setting.drive_mode");
    select.setAttribute("aria-label", "Modo de conduÃ§Ã£o");
    select.innerHTML = '<option value="0">Normal</option><option value="1">Sport</option><option value="2">Eco</option>';
    panel.querySelector("[data-range=speed]").parentNode.parentNode.appendChild(select);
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

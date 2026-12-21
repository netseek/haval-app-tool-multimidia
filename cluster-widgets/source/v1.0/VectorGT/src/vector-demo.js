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
    if (stock) {
        // Transparent OEM foreground only. Local origin is (720,64) on D1.
        stock.ownerSVGElement.innerHTML = `
          <defs>
            <linearGradient id="lanePaint" x2="0" y2="1">
              <stop stop-color="#fff" stop-opacity="0"/><stop offset=".45" stop-color="#e5efff" stop-opacity=".65"/>
              <stop offset="1" stop-color="#fff" stop-opacity=".94"/>
            </linearGradient>
            <linearGradient id="pearl">
              <stop stop-color="#777f89"/><stop offset=".09" stop-color="#fff"/>
              <stop offset=".22" stop-color="#cbd2da"/><stop offset=".38" stop-color="#fff"/>
              <stop offset=".7" stop-color="#f8f8f5"/><stop offset=".91" stop-color="#bcc5ce"/>
              <stop offset="1" stop-color="#fff"/>
            </linearGradient>
            <linearGradient id="rearGlass" x2=".25" y2="1">
              <stop stop-color="#748697"/><stop offset="1" stop-color="#111923"/>
            </linearGradient>
            <radialGradient id="tireShadow"><stop stop-opacity=".95"/><stop offset="1" stop-opacity="0"/></radialGradient>
          </defs>
          <path fill="url(#lanePaint)" d="M222 180L93 600H88L221 180ZM258 180L387 600H392L259 180Z"/>
          <g stroke="#f2f5ff" stroke-width="4" fill="none" stroke-linecap="round">
            <path d="M10 199a24 24 0 0 1 48 0M34 195l-11-14M16 184l4 3M49 184l-4 3M34 175v5"/>
            <circle cx="34" cy="195" r="3"/>
            <circle cx="446" cy="202" r="24"/>
            <path d="M424 198Q446 190 468 198M425 201Q443 202 443 224M467 201Q449 202 449 224" stroke-width="5"/>
          </g>
          <text x="34" y="229" fill="white" font-family="Arial" font-weight="bold" font-size="29" text-anchor="middle">30</text>
          <g transform="translate(240 446)">
            <ellipse cy="116" rx="91" ry="64" fill="url(#tireShadow)"/>
            <path fill="#11161c" d="M-53 40H53V148H32V143H-32V148H-53Z"/>
            <path fill="url(#pearl)" stroke="#929dab" d="M-42 5Q0 -5 42 5L51 22L57 97L55 135Q53 147 0 147Q-53 147 -55 135L-57 97L-51 22Z"/>
            <path fill="url(#rearGlass)" d="M-41 15Q0 6 41 15L37 58H-37ZM-48 28L-42 78L-52 99ZM48 28L42 78L52 99Z"/>
            <path stroke="#fcfcff" stroke-width="4" d="M-41 13L-43 74M41 13L43 74M-49 39L-61 34M49 39L61 34"/>
            <path fill="url(#rearGlass)" d="M-39 77Q0 73 39 77L46 104H-46Z"/>
            <path stroke="#fff" stroke-width="5" d="M-44 76H44"/>
            <path fill="#781522" d="M-54 106L-30 109H30L54 106L51 116H35L29 112H-29L-35 116H-51Z"/>
            <path stroke="#ff5041" stroke-width="3" d="M-51 110L-34 112M34 112L51 110"/>
            <path fill="#485361" d="M-15 121H15V130H-15ZM-52 134Q0 144 52 134L46 143Q0 149 -46 143Z"/>
            <path stroke="#cad2d9" stroke-width="2" d="M-40 140H40"/>
          </g>`;
    }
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
    // Use the installed thresholds unless previewing a fixed palette.
    var alertColor = document.createElement("select");
    alertColor.setAttribute("aria-label", "Cor de consumo alto no Eco");
    var colors = {
        auto: ["Automático"],
        orange: ["Laranja", "#cd640e", "#ff9b26", "#ffda83"],
        yellow: ["Amarelo", "#c09d00", "#ffe123", "#fffbb0"],
        white: ["Branco", "#9baab6", "#edf6ff", "#ffffff"],
        purple: ["Roxo", "#7536c2", "#ad62ff", "#e5beff"],
        red: ["Vermelho", "#a8200a", "#ff3918", "#ff9870"]
    };
    Object.keys(colors).forEach(function (key) {
        alertColor.add(new Option("Eco: " + colors[key][0], key));
    });
    alertColor.value = Object.prototype.hasOwnProperty.call(colors, params.get("ecoColor")) ? params.get("ecoColor") : "auto";
    var palette = document.createElement("style");
    document.head.appendChild(palette);
    function previewColor() {
        if (alertColor.value === "auto") {
            palette.textContent = "";
            return;
        }
        var c = colors[alertColor.value];
        palette.textContent = '#g20[data-drive="ECO"].high-draw{--glass-mid:' + c[1] +
            ';--glass-hot:' + c[2] + ';--glass-gold:' + c[3] + '}';
    }
    controls.appendChild(alertColor);
    alertColor.addEventListener("change", previewColor);
    previewColor();
    var propulsion = document.createElement("select");
    propulsion.setAttribute("data-send", "car.ev_setting.power_model_config");
    propulsion.setAttribute("aria-label", "Propulsão");
    propulsion.innerHTML = '<option value="0">HEV</option><option value="3">EV</option><option value="1">EVP</option>';
    select.parentNode.appendChild(propulsion);
    if (params.has("ev")) {
        propulsion.value = "3";
        window.onDataChanged("car.ev_setting.power_model_config", 3);
    }
    [["vectorGTClock", "clock", "24h", "12h"], ["vectorGTTemperatures", "temps", "Externa", "Interna e externa"]].forEach(function (entry) {
        var choice = document.createElement("select");
        choice.setAttribute("data-send", "app.preferences." + entry[0]);
        choice.setAttribute("aria-label", entry[1] === "clock" ? "Formato da hora" : "Temperaturas");
        choice.add(new Option(entry[2], entry[2]));
        choice.add(new Option(entry[3], entry[3]));
        choice.selectedIndex = params.get(entry[1]) === (entry[1] === "clock" ? "12" : "both") ? 1 : 0;
        controls.appendChild(choice);
        window.control(entry[0], choice.value);
    });
    // Visual fixtures only. The theme contract carries temperatures but no weather feed.
    var ambient = document.getElementById("vector-ambient");
    var weather = document.createElement("select");
    weather.setAttribute("aria-label", "Tempo simulado");
    var cloud = '<path d="M8 21A6 6 0 0 1 8 9A8 8 0 0 1 23 11A5 5 0 1 1 24 21Z"/>';
    var skies = {
        none: ["Indisponível", ambient.innerHTML],
        sun: ["Sol", '<circle cx="16" cy="16" r="7"/><path d="M16 2V5M16 27V30M2 16H5M27 16H30M6 6L8 8M24 24L26 26M6 26L8 24M24 8L26 6"/>'],
        cloud: ["Nublado", '<g transform="translate(0 3)">' + cloud + '</g>'],
        rain: ["Chuva", cloud + '<path d="M10 25L8 29M17 25L15 29M24 25L22 29"/>']
    };
    Object.keys(skies).forEach(function (key) { weather.add(new Option("Tempo: " + skies[key][0], key)); });
    var sky = params.get("weather");
    weather.value = Object.prototype.hasOwnProperty.call(skies, sky) ? sky : "none";
    function showWeather() { ambient.innerHTML = skies[weather.value][1]; }
    controls.appendChild(weather);
    weather.addEventListener("change", showWeather);
    showWeather();
    window.addEventListener("g20-cleanup", function () { weather.removeEventListener("change", showWeather); }, { once: true });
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
        alertColor.removeEventListener("change", previewColor);
        palette.remove();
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

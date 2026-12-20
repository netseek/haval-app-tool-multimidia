(function () {
    "use strict";

    // The colour is a theme setting (<stateVariable>vectorGTProfile</stateVariable> in theme.xml), changed
    // in Telas or on the theme's own Aparência page. Names must match the <options> there.
    var PREFERENCE = "vectorGTProfile";
    var CANONICAL = "app.preferences." + PREFERENCE;
    var SNAKE = "vectorGT_profile";
    var PALETTES = [
        { name: "Adaptativo", primary: "#298cff", light: "#7deaff", deep: "#123788" },
        { name: "Reduzido", primary: "#84b5d4", light: "#dbf5ff", deep: "#27445a" },
        { name: "Azul Polar", primary: "#008dff", light: "#83faff", deep: "#0038a6" },
        { name: "Vermelho Sport", primary: "#e33149", light: "#ff766f", deep: "#7b1424" },
        { name: "Violeta", primary: "#9b5cff", light: "#c7a0ff", deep: "#4b218a" }
    ];

    function find(name) {
        var wanted = typeof name === "string" ? name.trim().toLowerCase() : "";
        return PALETTES.filter(function (palette) { return palette.name.toLowerCase() === wanted; })[0] || null;
    }

    function create(options) {
        var root = options.root;
        var current = null;
        var canonicalSeen = false;
        var disposed = false;

        function apply(palette) {
            if (disposed || !palette || palette === current) return;
            current = palette;
            ["primary", "light", "deep"].forEach(function (tone) { root.style.setProperty("--g20-" + tone, palette[tone]); });
            root.setAttribute("data-color", palette.name);
            if (options.onChange) options.onChange();
        }

        var saved = null;
        try {
            if (window.Android && typeof window.Android.getPreference === "function") {
                saved = find(window.Android.getPreference(PREFERENCE, PALETTES[0].name));
            }
        } catch (error) {}
        apply(saved || PALETTES[0]);

        return {
            keys: [CANONICAL],
            names: PALETTES.map(function (palette) { return palette.name; }),
            palettes: PALETTES,
            current: function () { return current.name; },
            update: function (key, value, allowAliases) {
                if (key === CANONICAL) canonicalSeen = true;
                else if (canonicalSeen || !(key === "app.preferences." + SNAKE || (allowAliases && (key === PREFERENCE || key === SNAKE)))) return;
                apply(find(value));
            },
            select: function (name) {
                var palette = find(name);
                if (disposed || !palette || palette === current) return;
                apply(palette);
                try {
                    if (window.Android && typeof window.Android.savePreference === "function") window.Android.savePreference(PREFERENCE, palette.name);
                } catch (error) {}
            },
            cleanup: function () { disposed = true; }
        };
    }

    window.G20Colors = { create: create, PALETTES: PALETTES };
})();
